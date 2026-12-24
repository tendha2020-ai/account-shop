// emotes.js — the ten emotes: who does them, when they may be done, and how they end (CONTRACT7 §1, §6, §9.3).
//
//   initEmotes()                        makes G.emotes; puts the three prop materials into the warm-up; loads nothing
//   G.emotes = { self, why(space), play(id), stop(reason), update(dt), preload(ch) }            the local player
//   startEmote(character, id, { t0, local, preview, music }) → run                              anybody's body: friends, the chooser
//     run = { id, character, t0, beat, tune, done, retime(t0), update(dt), stop(fade) }         the caller owns the body and its place
//   events: 'emote:start' { id, t0, local }, 'emote:stop' { id, reason, local }
//
// One clock for all of it: performance.now() / 1000. t0 is when beat 1 was. A pose is a pure function of (now − t0), so
// two machines that agree on t0 dance in step; the local one follows its own loudspeaker (tune.phase()).
// Moves: emotemoves.js. Props: emoteprops.js. Tunes: tunes.js. Shadow and marble: avatars.js.

import { THREE, G, events } from './core.js';
import { input, pressed } from './input.js';
import { registerAnims } from './characters.js';
import { CURL, FACES } from './people.js';
import { emoteById, emotesOf, loopSeconds } from './emotedata.js';
import { MOVES, makeMoves, beatOf, track, J, shrug, ss } from './emotemoves.js';
import { takeProps, freeProps, warmProps } from './emoteprops.js';
import * as avatars from './avatars.js';

let clock = () => performance.now() / 1000;
/** Tests: another clock (null = the real one). */
export function setEmoteClock(fn) { clock = fn || (() => performance.now() / 1000); }

registerAnims(makeMoves);

/* What the ten need beyond the everyday hands and faces of people.js. */
Object.assign(CURL, {
  snap: [0.50, 0.95, 0.72, 1.05, 1.20, 1.42, 1.28, 1.45, -0.42, -0.55, 0.62],
  thumb: [1.35, 1.5, 1.4, 1.5, 1.42, 1.5, 1.45, 1.5, 0.42, 0.10, -0.55],
});
for (const [n, f] of Object.entries({
  calm: { browUp: 0.12, smile: 0.12 }, bored: { blink: 0.42, sad: 0.12, browDown: 0.10 }, smug: { smile: 0.55, squint: 0.42, browUp: 0.30, blink: 0.14 }, brow: { browUp: 1.25, smile: 0.25 },
  proud: { browDown: 0.45, smile: 0.30, blink: 0.20 }, grin: { smile: 1.15, open: 0.26, squint: 0.35, browUp: 0.55 }, strain: { browDown: 0.95, squint: 0.65, open: 0.12 }, sorryish: { sad: 0.65, browUp: 0.95, smile: 0.28 },
  bliss: { blink: 1, smile: 0.62, browUp: 0.42 }, ooh: { open: 0.36, browUp: 1.15 }, kiss: { browUp: 0.55, smile: -0.35, squint: 0.20, blink: 0.35 }, worry: { sad: 0.72, browUp: 1.05, open: 0.06 },
  dizzy: { blink: 0.55, open: 0.30, browUp: 0.75, slack: 0.25 }, yell: { open: 0.85, browDown: 0.35, squint: 0.35, smile: 0.35 }, shush: { smile: -0.30, browUp: 0.75, squint: 0.12 },
})) if (!FACES[n]) FACES[n] = f;

let tunes = null;                                  // tunes.js, when it is in
const quietly = (fn, d) => { try { return fn(); } catch (err) { if (!quietly.said) { quietly.said = true; console.warn('[emotes]', err); } return d; } };
const runs = new Set(), _v = new THREE.Vector3(), _g = new THREE.Vector3();

/* ==================================================================================================== one run */

const TUNE_OUT = 0.35, IN = 0.15, PUFF = 0.45;
class Run {
  constructor(character, id, o) {
    const e = emoteById(id), m = MOVES[id];
    this.id = id; this.character = character; this.e = e; this.m = m; this.local = !!o.local; this.preview = !!o.preview; this.music = o.music !== false;
    this.t0 = o.t0 ?? clock(); this.began = clock(); this.beat = 1; this.done = false; this.tune = null; this.kit = null; this.shade = null; this.out = 0; this.outT = 0;
    this.face = this.hl = this.hr = null; this.gazing = false; this.gaze = new THREE.Vector3(); this.sync = 0; this.last = clock(); this.stone = 0;
    this.base = [character.bones.shoulderL.position.y, character.bones.shoulderR.position.y];
    this.s = { ch: character, dt: 0, spb: m.spb, age: 0 };
    character.emoting = true;
    character.setAnim('em_' + id, { fade: 0.2, speed: 0 });
    character.lookAt(null); character.setGaze(null);
    if (id === 'quiet' && character.body && character.body.wear.has('phones')) { this.phones = true; quietly(() => character.body.setPart('phones', false)); }
    this.kit = quietly(() => takeProps(id), null);
    if (this.kit) character.group.add(this.kit.group);
    if (id === 'shadow') quietly(() => this.makeShade());
    if (this.music) this.playTune();
    runs.add(this);
  }
  playTune() {
    if (!tunes || !tunes.playTune) return;
    this.tune = quietly(() => tunes.playTune(this.id, { pos: this.local || this.preview ? null : this.where(new THREE.Vector3()), t0: this.t0, volume: 1 }), null);
  }
  where(v) { const p = this.character.group.position; return v.set(p.x, p.y + 0.72 * this.character.height, p.z); }
  makeShade() {
    if (!avatars.makeShade || !this.character.body) return;
    const s = avatars.makeShade(this.character), g = this.character.group;
    s.character.isShade = true; s.character.setAnim('em_shade', { fade: 0, speed: 0 });
    s.object.position.copy(g.position); s.object.quaternion.copy(g.quaternion); (g.parent || G.scene).add(s.object);
    this.shade = s;
  }
  stepShade(t, sink, dt) {
    const s = this.shade, g = this.character.group; if (!s) return;
    s.object.position.copy(g.position); s.object.quaternion.copy(g.quaternion);
    const b = beatOf('shadow', t), deep = b > 15.95 && b < 17 ? 0.10 * ss(15.95, 16.3, b) * (1 - ss(16.55, 16.95, b)) : 0;
    s.character.setAnimTime(t);
    if (this.upK) s.character.bones.head.rotation.x += this.upK * 0.9;                 // (once in a long while: it looks up)
    const mat = s.character.body; if (mat) quietly(() => mat.tick(dt));
    s.lay({ yaw: g.rotation.y, length: 0.82 - deep, floor: g.position.y, sink, wide: 1.0 });
  }
  /** The tune has its own idea of when beat 1 was, or a friend's message has. */
  retime(t0) { this.t0 = t0; if (this.tune) quietly(() => this.tune.retime(t0)); }
  update(dt) {
    if (this.done) return;
    const now = clock(); dt = Math.min(0.1, Math.max(0, now - this.last || dt || 0)); this.last = now;
    if (this.out) return this.leave(dt);
    const ch = this.character, m = this.m, s = this.s;
    if (this.tune) this.listen(now, dt);
    const t = Math.max(0, now - this.t0), b = this.beat = beatOf(this.id, t), age = now - this.began;
    s.dt = dt; s.age = age;
    if (ch.group.visible) {
      ch.setAnimTime(t);                                                          // (the owner's ch.update(dt) after this moves the fade, the fingers and the face on)
      if (ch._fade > 0 || Math.abs(ch.lookYaw) > 0.005) fromBones(ch);            // (a look over the shoulder turns the chest, and the hands with it: what they hold has to come along)
      const k = age < 0.2 ? age / 0.2 : 1;
      ch.bones.shoulderL.position.y = this.base[0] + shrug(0) * k; ch.bones.shoulderR.position.y = this.base[1] + shrug(1) * k;
      const f = track(m.face, b), l = track(m.HL, b), r = track(m.HR, b);
      if (f !== this.face) { this.face = f; ch.setFace(f, 1, 0.12); }
      if (l !== this.hl) { this.hl = l; ch.setHand('L', l); }
      if (r !== this.hr) { this.hr = r; ch.setHand('R', r); }
      const z = m.gaze ? m.gaze(b) : null;
      if (z) { ch.group.updateMatrixWorld(); this.gaze.set(z[0], z[1], z[2]).applyMatrix4(ch.group.matrixWorld); if (!this.gazing) { this.gazing = true; ch.setGaze(this.gaze); } } else if (this.gazing) { this.gazing = false; ch.setGaze(null); }
      const eye = !this.preview && G.view && G.view.shot;                          // (whoever watches: not the player's own eyes)
      if (eye) ch.lookAt(eye); else if (G.camera) { G.camera.getWorldPosition(_g); ch.lookAt(_g); }
      if (this.id === 'statue') this.marble(b);
      if (this.id === 'sharp') this.square(b < 12.72 || b > 15.5);
      if (this.kit) quietly(() => this.kit.step(b, s, ss(0, IN, age)));
      this.stepShade(t, 1 - ss(0, 0.35, age), dt);
    }
  }
  /** The pocket square is in the pocket or in his hand, never both. */
  square(on) {
    if (on === (this.pocket !== false)) return; this.pocket = on;
    const B = this.character.body; if (B) quietly(() => B.setPart('square', on));
  }
  /** Marble from the shoes up on beat 6, off in chips on beat 14. */
  marble(b) {
    const k = b < 6 || b >= 14.03 ? 0 : c16(ss(6.0, 6.55, b));
    if (k !== this.stone) { this.stone = k; if (avatars.setStone) quietly(() => { if (k === 1) avatars.setStone(this.character, 0); avatars.setStone(this.character, k); }); }      // (from nothing to 1 it is painted whole, seams and all)
  }
  listen(now, dt) {
    const T = this.tune;
    if (!this.local && !this.preview) quietly(() => T.setPos(this.where(_v)));
    this.sync -= dt; if (this.sync > 0) return;
    this.sync = 2;
    const ph = quietly(() => T.phase(), -1); if (!(ph >= 0)) { this.sync = 0.4; return; }
    const len = loopSeconds(this.e) * this.e.loops; let d = (now - this.t0 - ph) % len; if (d > len / 2) d -= len; if (d < -len / 2) d += len;
    if (Math.abs(d) > 0.06 && (this.local || this.preview)) this.t0 += d;
  }
  /** Pose and props go in `fade` seconds, the tune in 0.35, a breath of dust and the shadow a little later. */
  stop(fade = 0.25) {
    if (this.done || this.out) return;
    this.out = Math.max(0.001, fade); this.outT = 0; this.outAt = clock() - this.t0;
    const ch = this.character;
    if (this.tune) { quietly(() => this.tune.stop(TUNE_OUT)); this.tune = null; }
    this.release();
    if (!fade) { this.finish(); return; }
    ch.setAnim('idle', { fade });
  }
  /** The body belongs to its owner again. */
  release() {
    if (this.free) return; this.free = true;
    const ch = this.character;
    ch.emoting = false; ch.lookAt(null); ch.setGaze(null); ch.setHand('L', null); ch.setHand('R', null);
    ch.setFace(this.local || !ch.spec || !ch.spec.meta ? 'neutral' : ch.spec.meta.face || 'neutral', 1, 0.25);
    ch.bones.shoulderL.position.y = this.base[0]; ch.bones.shoulderR.position.y = this.base[1];
    if (this.stone) { this.stone = 0; quietly(() => avatars.setStone(ch, 0)); }
    this.square(true);
    if (this.kit && this.kit.rest) quietly(() => this.kit.rest());
    if (this.phones && ch.body) quietly(() => ch.body.setPart('phones', true));
  }
  leave(dt) {
    this.outT += dt; const u = this.outT;
    if (this.kit) { if (u < this.out * 0.5) this.kit.group.scale.setScalar(1 - 0.5 * u / this.out); else this.kit.puff(Math.min(1, (u - this.out * 0.5) / PUFF)); }
    let more = u < this.out * 0.5 + PUFF;
    if (this.shade) {
      // it always wants two beats more
      const two = 2 * this.m.spb, k = ss(two, two + 0.5, u); if (this.upK !== undefined) this.upK = ss(0.1, 0.5, u);
      this.stepShade(this.outAt + u, k, dt); if (u < two + 0.5) more = true;
    }
    if (!more) this.finish();
  }
  finish() {
    if (this.done) return; this.done = true; this.release();
    if (this.kit) { freeProps(this.kit); this.kit = null; }
    if (this.shade) { this.shade.object.removeFromParent(); quietly(() => this.shade.dispose()); this.shade = null; }
    runs.delete(this);
  }
}
/** While the pose is still coming in, the props hang on where the hands are, not on where they will be. */
const _i = new THREE.Matrix4(), _w = new THREE.Matrix4(), _pp = new THREE.Vector3(), _qq = new THREE.Quaternion(), _ss = new THREE.Vector3();
function fromBones(ch) {
  ch.group.updateMatrixWorld(true); _i.copy(ch.group.matrixWorld).invert();
  for (const [o, b] of [[J.hL, ch.sockets.handL], [J.hR, ch.sockets.handR], [J.head, ch.bones.head], [J.chest, ch.bones.chest], [J.hips, ch.bones.hips]]) { _w.multiplyMatrices(_i, b.matrixWorld).decompose(_pp, _qq, _ss); _pp.toArray(o.p); _qq.toArray(o.q); }
}
const c16 = (v) => Math.round(v * 16) / 16;

export function startEmote(character, id, o = {}) {
  if (!character || !MOVES[id] || !emoteById(id)) return null;
  for (const r of runs) if (r.character === character) { r.stop(0); if (!r.done) r.finish(); }
  const run = new Run(character, id, o);
  events.emit('emote:start', { id, t0: run.t0, local: run.local });
  return run;
}
/** What is still about (tests). */
export const emoteRuns = () => runs;

/* ================================================================================================== the player */

const NO_ROOMS = new Set(['side_room_9', 'room9_lobby', 'lift_car', 'b_lift_car']);
export function initEmotes() {
  events.on('warmup', ({ set } = {}) => { if (set) quietly(() => warmProps(set)); });
  import('./tunes.js').then((m) => { tunes = m; }, () => { /* silent, then */ });

  let run = null, tail = [], poll = 0, focus = null, focusT = 0, close = false, talk = false;
  const near = (d) => {
    const all = G.actors && G.actors.all ? quietly(() => G.actors.all(), []) : [], p = G.player.pos;
    for (const a of all) if (a && a.visible !== false && !a.bedPose && a.pos && (a.pos.x - p.x) ** 2 + (a.pos.z - p.z) ** 2 < d * d && (!G.world || G.world.segmentClear(a.pos.x, a.pos.z, p.x, p.z))) return a;      // (behind a wall is not close)
    return null;
  };
  /** null, or why not: 'busy' | 'room'. The same questions scares.js asks before a scare. */
  function why(space = 0) {
    close = talk = false;
    const p = G.player, st = G.story, h = G.hud;
    if (G.state !== 'playing' || !p || !st || !st.running || !st.ctx || st.ctx.skipping) return 'busy';
    if (p.frozen || p.seated || p.hidden || p.fallen || p.walking || p.speedMul < 0.9 || p.canInteract === false) return 'busy';
    if (h && ((h.isModalOpen && h.isModalOpen()) || h.noteOpen || h.terminalOpen || h.clippingOpen || h.phoneOpen)) return 'busy';
    if (((G.render && G.render.fx && G.render.fx.fade) || 0) > 0.05) return 'busy';
    if (G.actors && G.actors.chaser && G.actors.chaser()) return 'busy';
    if (p.carrying || (p.hands && p.hands.scripted)) return 'busy';
    if (NO_ROOMS.has(p.room) || (G.level && G.level.zoneContains && G.level.zoneContains('airlock', p.pos.x, p.pos.z))) return 'busy';
    const sc = G.scares && G.scares.state ? quietly(() => G.scares.state(), null) : null;
    if (sc && (sc.running || (G.scares.talking && G.scares.talking(3)))) { talk = !sc.running; return 'busy'; }
    if (G.night === 5 && st.debugState) { const m = quietly(() => st.debugState().marks, []) || []; for (const x of m) if (/n5:(walk|inside|chase)|find/i.test(x)) return 'busy'; }
    if (near(5)) { close = true; return 'busy'; }
    if (space > 0 && !free(space)) return 'room';
    return null;
  }
  /** Floor free for `space` metres round the player (walls and furniture; the props stand inside it). */
  function free(space) {
    const w = G.world, p = G.player.pos; if (!w || !w.circleFree) return true;
    if (w.circleFree(p.x, p.z, space)) return true;
    // a chair leg at the very edge is no reason: most of the ring free will do
    if (!w.circleFree(p.x, p.z, Math.min(0.45, space * 0.6))) return false;
    let bad = 0;
    for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; if (!w.circleFree(p.x + Math.cos(a) * space * 0.8, p.z + Math.sin(a) * space * 0.8, 0.16)) bad++; }
    return bad <= 1;
  }
  const nobody = () => { const p = G.player; return input.moveX ** 2 + input.moveY ** 2 > 0.04 || pressed('interact') || pressed('flashlight') || pressed('crouch') || !p; };

  const api = {
    self: null, why,
    /** What the player reads when it cannot be done just now. */
    whyText(space = 0) { const w = why(space); return w === 'room' ? 'Not enough room.' : w ? (close ? 'Not with somebody this close.' : talk ? 'Not while somebody is talking.' : 'Not now.') : 'Not now. Listen.'; },
    preload(ch) { for (const e of emotesOf(ch)) { quietly(() => freeProps(takeProps(e.id))); } if (ch === 'tendha' && G.view && G.view.body && avatars.prepareStone) quietly(() => avatars.prepareStone(G.view.body)); },
    play(id) {
      const e = emoteById(id); if (!e || why(e.space) || (tunes && tunes.tuneDanger && quietly(() => tunes.tuneDanger(), false))) return false;      // not while he can be heard
      const body = G.view && (G.view.ensureBody ? G.view.ensureBody() : G.view.body); if (!body) return false;
      if (run) end('again', 0);
      // a friend is at it already, close by: fall in with them
      let t0 = clock() + 0.05; const p = G.player.pos, i = emoteIndex(id);
      for (const q of G.players || []) if (q && q.em === i && q.emT0 && q.pos && q.pos !== p && Math.hypot(q.pos.x - p.x, q.pos.z - p.z) < 6) { t0 = q.emT0; break; }
      if (tunes && tunes.loadTune) quietly(() => tunes.loadTune(id));
      body.group.position.set(p.x, p.y || 0, p.z); body.group.rotation.set(0, G.player.yaw, 0);
      run = startEmote(body, id, { t0, local: true }); if (!run) return false;
      api.self = { id, get t0() { return run ? run.t0 : t0; }, get tune() { return run ? run.tune : null; }, run };
      poll = 0; quietly(() => G.view.emote(true));
      return true;
    },
    stop(reason = 'stop') { if (run) end(reason, 0.25); },
    update(dt) {
      for (let i = tail.length; i--;) { tail[i].update(dt); if (tail[i].done) tail.splice(i, 1); }
      focusT -= dt; if (focusT <= 0) { focusT = 0.25; hear(); }
      if (!run) return;
      if (G.state !== 'playing') return end('state', 0.25);
      if (nobody()) return end('move', 0.25);
      poll -= dt; if (poll <= 0) { poll = 0.12; if (why(0)) return end('busy', 0.25); if (tunes && tunes.tuneDanger && quietly(() => tunes.tuneDanger(), false)) return end('danger', 0.25); }
      const b = run.character.group, p = G.player.pos; b.position.set(p.x, p.y || 0, p.z); b.rotation.y = G.player.yaw;
      run.update(dt);
    },
  };
  function end(reason, fade) {
    const r = run; if (!r) return; run = null; api.self = null;
    // [B] It looked up: once a night at most, after two rounds, and never with the jumpscares off
    const js = G.settings.jumpscares; if (r.id === 'shadow' && reason === 'move' && js !== 'off' && G.night >= 2 && (!G.wheel || G.wheel.mayHaunt()) && clock() - r.began > 2 * loopSeconds(r.e) && Math.random() < (G.wheel && G.wheel.odds != null ? G.wheel.odds : js === 'more' ? 0.20 : 0.12)) { r.upK = 0; events.emit('emote:surprise', { id: 'looked' }); }
    r.stop(fade); if (!r.done) tail.push(r);
    quietly(() => G.view.emote(false));
    events.emit('emote:stop', { id: r.id, reason, local: true });
  }
  /** One tune at a time: your own, else the nearest friend's. */
  function hear() {
    if (!tunes || !tunes.focusTune) return;
    let best = null, d = 1e9;
    for (const r of runs) if (r.tune && !r.out) { if (r.local || r.preview) { best = r; break; } const p = r.character.group.position, q = G.player && G.player.pos; const e = q ? (p.x - q.x) ** 2 + (p.z - q.z) ** 2 : 0; if (e < d) { d = e; best = r; } }
    const h = best ? best.tune : null; if (h !== focus) { focus = h; quietly(() => tunes.focusTune(h)); }
  }
  const drop = (why2) => () => { if (run) end(why2, 0); for (const r of tail) r.finish(); tail = []; };
  events.on('state', ({ state } = {}) => { if (state !== 'playing' && run) end('state', state === 'paused' ? 0.25 : 0); if (state !== 'playing' && state !== 'paused') drop('state')(); });
  events.on('night:stop', drop('night')); events.on('night:start', drop('night'));
  for (const ev of ['scare', 'scare:start', 'scare:fired']) events.on(ev, () => { if (run) end('scare', 0.25); });
  G.emotes = api;
  return api;
}
const emoteIndex = (id) => { const l = emoteIndex.l || (emoteIndex.l = [...emotesOf('tendha'), ...emotesOf('lala')].map((e) => e.id)); return l.indexOf(id) + 1; };
