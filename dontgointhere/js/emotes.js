// emotes.js — the emotes: everybody can do every one, at any time the player has control; how they start, change and end (CONTRACT9 1, 2.6).
//
//   initEmotes()                        makes G.emotes; loads no tune (main.js wantEmotes fetches this file)
//   G.emotes = { self, why(), whyText(), play(id), stop(reason), pending, noise, preload(ch), small, still, update(dt) }      the local player
//     why()      null, or 'scene' | 'seat' | 'hide' | 'read' | 'state': asked again on every frame of a dance
//     play(id)   'on', 'wait' (refused just now, but kept for four seconds: `pending`), or false
//     self       { id, t0, tune, run }: never null between two emotes that follow each other
//     riding     it goes along with the player just now (emotedata.js `go`): the view is the camera's, heading is where the body looks (else null),
//                pace how fast it may go (share of the normal walk, 0 = stands: player.js asks), roll how far it leans into a curve
//     noise      it can be heard; small: 1 = there is room for all of it; still: held movement does not count yet, the player stands
//   startEmote(character, id, { t0, local, preview, music, room }) → run                        anybody's body: friends, the chooser
//     run = { id, character, t0, beat, tune, done, small, retime(t0), update(dt), stop(fade) }  the caller owns the body and its place.
//     On a body that is dancing already it takes over: the pose in 0.15 s, the tune in 0.25 s, a puff for the old props.
//   freeAt(x, z, space) → how much room there is (m): a pure function of walls and furniture, so friends find the same
//   events: 'emote:start' { id, t0, local }, 'emote:switch' { from, id, t0, local }, 'emote:stop' { id, reason, local }, 'emote:refused' { id, why }
//
// One clock for all of it: performance.now() / 1000. t0 is when beat 1 was. A pose is a pure function of (now − t0), so
// two machines that agree on t0 dance in step; the local one follows its own loudspeaker (tune.phase()).
// Moves: emotemoves.js. Props: emoteprops.js. Tunes: tunes.js. Shadow and marble: avatars.js.

import { THREE, G, events } from './core.js';
import { input, pressed } from './input.js';
import { registerAnims } from './characters.js';
import { CURL, FACES } from './people.js';
import { emoteById, emoteIndex, loopSeconds, placesOf } from './emotedata.js';
import { MOVES, makeMoves, beatOf, track, J, shrug, ss, kindOf, sizeFor, blessShade } from './emotemoves.js';
import { takeProps, freeProps, readyProps } from './emoteprops.js';
import * as avatars from './avatars.js';
import { step as footstep } from './audio.js';

let clock = () => performance.now() / 1000;
/** Tests: another clock (null = the real one). */
export function setEmoteClock(fn) { clock = fn || (() => performance.now() / 1000); }

registerAnims(makeMoves);

/* What they need beyond the everyday hands and faces of people.js. */
Object.assign(CURL, {
  snap: [0.50, 0.95, 0.72, 1.05, 1.20, 1.42, 1.28, 1.45, -0.42, -0.55, 0.62],
  gun: [0.02, 0.04, 1.30, 1.42, 1.35, 1.45, 1.38, 1.45, 0.30, 0.10, -0.45], two: [0.12, 0.16, 0.10, 0.18, 1.32, 1.42, 1.36, 1.45, -0.50, -0.70, 0.40],
  thumb: [1.35, 1.5, 1.4, 1.5, 1.42, 1.5, 1.45, 1.5, 0.42, 0.10, -0.55], heart: [0.55, 0.62, 1.10, 1.30, 1.20, 1.38, 1.24, 1.42, -0.25, 0.10, -0.20],
});
for (const [n, f] of Object.entries({
  calm: { browUp: 0.12, smile: 0.12 }, bored: { blink: 0.42, sad: 0.12, browDown: 0.10 }, smug: { smile: 0.55, squint: 0.42, browUp: 0.30, blink: 0.14 }, brow: { browUp: 1.25, smile: 0.25 },
  proud: { browDown: 0.45, smile: 0.30, blink: 0.20 }, grin: { smile: 1.15, open: 0.26, squint: 0.35, browUp: 0.55 }, strain: { browDown: 0.95, squint: 0.65, open: 0.12 }, sorryish: { sad: 0.65, browUp: 0.95, smile: 0.28 },
  bliss: { blink: 1, smile: 0.62, browUp: 0.42 }, ooh: { open: 0.36, browUp: 1.15 }, kiss: { browUp: 0.55, smile: -0.35, squint: 0.20, blink: 0.35 }, worry: { sad: 0.72, browUp: 1.05, open: 0.06 },
  dizzy: { blink: 0.55, open: 0.30, browUp: 0.75, slack: 0.25 }, yell: { open: 0.85, browDown: 0.35, squint: 0.35, smile: 0.35 }, shush: { smile: -0.30, browUp: 0.75, squint: 0.12 },
  cheese: { smile: 1.25, open: 0.14, squint: 0.22, browUp: 0.70 }, puff: { oo: 1.0, browUp: 0.45, squint: 0.30 },
  // ANGELINA: she never looks cross, she looks busy
  sweet: { smile: 0.72, squint: 0.24, browUp: 0.52, sad: 0.16 }, beam: { smile: 1.10, squint: 0.42, browUp: 0.75, open: 0.14 }, sideeye: { smile: 0.60, browUp: 0.55, squint: 0.10 }, wink: { smile: 0.95, wink: 1, squint: 0.18, browUp: 0.55, open: 0.10 }, smooch: { oo: 0.95, smile: 0.30, browUp: 0.60, squint: 0.20, blink: 0.30 },
  toowide: { smile: 1.70, browUp: 1.25, open: 0.20, blink: -0.25 }, focus: { smile: 0.18, browDown: 0.35, browUp: 0.20, squint: 0.20 }, effort: { browDown: 0.80, squint: 0.55, smile: 0.35, open: 0.10 }, wince: { smile: 0.45, squint: 0.90, blink: 0.45, sad: 0.35, browUp: 0.40 },
  stiff: { smile: 1.05, browUp: 1.05, sad: 0.25 }, secret: { smile: 0.62, squint: 0.35, browUp: 0.60 }, hope: { smile: 0.40, browUp: 1.10, sad: 0.35 }, frown: { browDown: 0.60, sad: 0.45, smile: -0.15 },
})) if (!FACES[n]) FACES[n] = f;

let tunes = null;                                  // tunes.js, when it is in
const tunesIn = import('./tunes.js').then((m) => { tunes = m; }, () => { /* silent, then */ });
const quietly = (fn, d) => { try { return fn(); } catch (err) { if (!quietly.said) { quietly.said = true; console.warn('[emotes]', err); } return d; } };
const runs = new Set(), _v = new THREE.Vector3(), _g = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3();
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), turnTo = (a, b) => { const d = (b - a) % (Math.PI * 2); return d > Math.PI ? d - Math.PI * 2 : d < -Math.PI ? d + Math.PI * 2 : d; }, ease = (rate, dt) => 1 - Math.exp(-rate * dt);

/* ==================================================================================================== one run */

const SHADE = {}, BLESS = { yaw: Math.PI - 0.66, length: 1.30 };
const TUNE_OUT = 0.35, TUNE_SWAP = 0.25, SWAP = 0.15, IN = 0.15, PUFF = 0.45, FLOOR = [0.8, 0.6, 0.45, 0.35], NOSE = 1.4, UP = new THREE.Vector3(0, 1, 0), FAR = { sight: false };
class Run {
  constructor(character, id, o) {
    const e = emoteById(id), m = MOVES[id];
    this.id = id; this.soft = o.fade === SWAP; this.character = character; this.e = e; this.m = m; this.local = !!o.local; this.preview = !!o.preview; this.music = o.music !== false;
    this.t0 = o.t0 ?? clock(); this.began = clock(); this.beat = 1; this.done = false; this.tune = null; this.kit = null; this.shade = null; this.out = 0; this.outT = 0;
    this.faces = (m.faceOf && m.faceOf[kindOf(character)]) || m.face;
    this.face = this.hl = this.hr = null; this.old = null; this.puffT = PUFF; this.gazing = false; this.gaze = new THREE.Vector3(); this.sync = 0; this.last = clock(); this.stone = 0;
    this.base = [character.bones.shoulderL.position.y, character.bones.shoulderR.position.y];
    const p = character.group.position;
    this.room = o.room ?? (this.preview || !G.world ? e.space : freeAt(p.x, p.z, e.space)); this.roomTo = this.room; this.asked = [p.x, p.z, 0]; this.arms = o.arms || 0;
    this.go = e.go && m.go ? { w: 0, on: false, v: 0, x: 0, z: 0, turn: 0, lean: 0, free: NOSE, h: 0, t: 0, push: 0, side: 2, top: 9, tight: false, flip: true, px: p.x, pz: p.z, py: character.group.rotation.y } : null; this.roll = 0; character.go = this.go;
    this.sm = {}; this.s = { ch: character, dt: 0, spb: m.spb, age: 0, sm: null, go: this.go }; this.fit();
    character.emoting = true;
    character.setAnim('em_' + id, { fade: o.fade ?? 0.2, speed: 0, restart: true });
    character.lookAt(null); character.setGaze(null);
    this.kit = quietly(() => takeProps(id), null);
    if (this.kit) character.group.add(this.kit.group);
    if (m.shade) quietly(() => this.makeShade());
    if (this.music) this.playTune();
    runs.add(this);
  }
  get small() { return Math.min(1, this.room / this.e.space); }
  /** How much of the dance there is room for: emotemoves.js reads it from the body, the props from `s`. */
  fit() { this.character.emo = this.s.sm = sizeFor(this.id, this.room, this.e.space, this.arms, this.sm, this.go ? ss(0, 1, this.go.w) : 0); }
  /** Friends: where they stand is only known roughly when they start, so it is looked at again. */
  roomy(dt) {
    if ((!this.local || (this.go && this.go.w)) && !this.preview && G.world) {
      const a = this.asked, p = this.character.group.position; a[2] -= dt;
      if (a[2] <= 0) { a[2] = 0.5; if (Math.abs(a[0] - p.x) + Math.abs(a[1] - p.z) > 0.08) { a[0] = p.x; a[1] = p.z; this.roomTo = freeAt(p.x, p.z, this.e.space); } }
    }
    if (this.room !== this.roomTo) { const d = this.roomTo - this.room, m = dt * (d > 0 && this.go && this.go.w ? 0.5 : 1.6); this.room = Math.abs(d) <= m ? this.roomTo : this.room + Math.sign(d) * m; this.fit(); }
  }
  /**
   * Its dancer is on the way (or a friend is: nothing about it is sent, his place says it all). How fast, which way, how the body comes round, what is in
   * front of it: `go` for the pose (emotemoves.js) and the props. w: 0 on the spot … 1 under way.
   */
  travel(h) {
    const o = this.go, g = this.character.group, p = g.position; o.h = h; if (!(h > 0)) return;
    let x = p.x - o.px, z = p.z - o.pz; const by = turnTo(o.py, g.rotation.y); o.px = p.x; o.pz = p.z; o.py = g.rotation.y;
    if (x * x + z * z > 1) x = z = 0;                                              // (put somewhere else)
    { const v = Math.hypot(x, z) / h; if (v > 3.2) { x *= 3.2 / v; z *= 3.2 / v; } }      // (a friend on a bad line catches up: the legs need not)
    const k = ease(18, h), s = Math.sin(o.py), c = Math.cos(o.py);
    o.x += ((x * c - z * s) / h - o.x) * k; o.z += ((x * s + z * c) / h - o.z) * k; o.v = Math.hypot(o.x, o.z);      // in the dancer's own frame, front = −z
    o.turn += (clamp(by / h, -9, 9) - o.turn) * ease(7, h);
    const w0 = o.w, trolley = this.id === 'surf'; o.on = o.v > (o.on ? 0.22 : 0.40); o.w = o.on ? Math.min(1, o.w + h / 0.24) : Math.max(0, o.w - h / 0.30);
    if (trolley) this.rolls(o, p, -s, -c, h);
    if (o.w !== w0 && this.s.sm) this.fit();
    this.roll += (clamp(o.v * o.turn * 0.045, -0.16, 0.16) * (this.e.go.lean ?? 1) * o.w - this.roll) * ease(8, h); if (!o.w && Math.abs(this.roll) < 1e-3) this.roll = 0;
    g.rotation.z = o.lean = this.roll;
    if (o.w) { const f = this.ahead(p, -s, -c); o.free += (f - o.free) * ease(f < o.free ? 16 : 5, h); } else o.free = NOSE;
  }
  /** The trolley: it comes round to the way as it sets off (and stays so), what is at its sides and over it, and how hard it starts and stops. */
  rolls(o, p, fx, fz, h) {
    if (o.w) o.t = Math.min(1, o.t + h / 0.45);
    o.push += ((o.v - (o.v0 ?? o.v)) / h - o.push) * ease(6, h); o.v0 = o.v;
    const w = G.world; if (!o.w || !w || !w.raycast) { o.top = 9; return; }
    let f = 2; _a.set(p.x, 0.9, p.z); for (const s of [1, -1]) { const q = w.raycast(_a, _b.set(-fz * s, 0, fx * s), 2, FAR); if (q) f = Math.min(f, q.dist); }
    let top = 9; for (const d of [0, 0.45, 0.95]) { if (d > o.free) break; const q = w.raycast(_a.set(p.x + fx * d, 1.3, p.z + fz * d), UP, 2, FAR); if (q) top = Math.min(top, 1.3 + q.dist); }
    const L = G.level; if (L && L.signOver) for (const d of [-0.2, 0.3, 0.8]) if (d < o.free) top = Math.min(top, L.signOver(p.x + fx * d, p.z + fz * d));
    o.side = f; top = Math.min(3, top); o.top = o.top > 3 ? 3 : o.top; o.top += (top - o.top) * ease(top < o.top ? 9 : 4, h);
  }
  /** Free way in front of the chest, m: walls and doors, and whoever stands there. */
  ahead(p, fx, fz) {
    let f = NOSE; const w = G.world; if (!w || !w.raycast) return f;
    const hit = w.raycast(_a.set(p.x, this.id === 'surf' ? 0.55 : 1.2, p.z), _b.set(fx, 0, fz), NOSE, FAR); if (hit) f = hit.dist;
    const look = (q) => { if (!q || !q.pos || q.visible === false || q.pos === p) return; const x = q.pos.x - p.x, z = q.pos.z - p.z, a = x * fx + z * fz; if (a > 0.2 && a < f + 0.25 && Math.abs(x * fz - z * fx) < 0.38) f = Math.max(0.3, a - 0.25); };
    if (G.actors && G.actors.all) for (const a of G.actors.all()) look(a);
    for (const q of G.players || []) if (Math.hypot(q.pos.x - p.x, q.pos.z - p.z) > 0.15) look(q);
    return f;
  }
  /** Its feet are heard, on the beat and quietly. */
  hooves(b) {
    const was = this.stepB ?? b; this.stepB = b; if (this.go.w < 0.6 || !this.m.steps || (Math.abs(b - was) > 1 && Math.abs(b - was) < this.e.beats - 1)) return;
    const k = this.m.steps(was, b); if (!k) return;
    const p = this.character.group.position, me = G.player; if (!this.local && me && Math.hypot(me.pos.x - p.x, me.pos.z - p.z) > 22) return;
    quietly(() => footstep(this.local ? 'player' : 'peer', { pos: _v.set(p.x, 0.05, p.z), foot: k > 0 ? 'R' : 'L', gait: 'walk', volume: 0.26 * Math.abs(k) * Math.min(1, 0.4 + this.go.v / 3) }));
  }
  playTune() {
    if (!tunes) { tunesIn.then(() => { if (tunes && !this.out && !this.done) this.playTune(); }); return; }
    this.tune = quietly(() => tunes.playTune(this.id, { pos: this.local || this.preview ? null : this.where(new THREE.Vector3()), t0: this.t0, volume: 1, fade: this.soft ? TUNE_SWAP : undefined }), null);      // (after another one it comes in as that one goes out)
  }
  where(v) { const p = this.character.group.position; return v.set(p.x, p.y + 0.72 * this.character.height, p.z); }
  makeShade() {
    if (!avatars.makeShade || !this.character.body) return;
    const s = avatars.makeShade(this.character), g = this.character.group;
    s.character.isShade = true; s.character.setAnim(this.m.shade, { fade: 0, speed: 0 });
    s.object.position.copy(g.position); s.object.quaternion.copy(g.quaternion); s.object.visible = false; (g.parent || G.scene).add(s.object);
    this.shade = s;
  }
  stepShade(t, sink, dt) {
    const s = this.shade, g = this.character.group; if (!s) return;
    if (this.id === 'bless') return this.stepBless(t, sink, dt);
    s.object.position.copy(g.position); s.object.quaternion.copy(g.quaternion);
    const b = beatOf('shadow', t), deep = b > 15.95 && b < 17 ? 0.10 * ss(15.95, 16.3, b) * (1 - ss(16.55, 16.95, b)) : 0;
    s.character.emo = this.s.sm; s.character.setAnimTime(t);
    if (this.upK) s.character.bones.head.rotation.x += this.upK * 0.9;                 // (once in a long while: it looks up)
    const mat = s.character.body; if (mat) quietly(() => mat.tick(dt));
    s.lay({ yaw: g.rotation.y, length: (0.82 - deep) * Math.max(0.42, this.small), floor: g.position.y, sink, wide: 1.0 });
  }
  /** Hers falls behind her and to one side, where whoever stands in front can see it. */
  stepBless(t, sink, dt) {
    const s = this.shade, g = this.character.group, o = blessShade(beatOf('bless', t), SHADE), k = Math.max(o.sink, sink), ch = s.character;
    s.object.position.copy(g.position); s.object.quaternion.copy(g.quaternion); ch.emo = this.s.sm; ch.setAnimTime(t);
    const h = o.beck > 0.5 ? (Math.sin((o.b - 9.75) * Math.PI * 4) > 0 ? 'point' : 'claw') : null; if (h !== this.beck) { this.beck = h; ch.setHand('R', h); }
    if (ch.body) quietly(() => ch.body.tick(dt));
    s.horns(o.horns); s.lay({ yaw: g.rotation.y + BLESS.yaw, length: this.small < 1 ? 0.70 : BLESS.length, floor: g.position.y, sink: k, wide: 1.10 });
  }
  /** The tune has its own idea of when beat 1 was, or a friend's message has: a small step is taken, a big one (from the top) is faded. */
  retime(t0) {
    const len = loopSeconds(this.e); let d = Math.abs(t0 - this.t0) % len; d = Math.min(d, len - d);
    this.t0 = t0; if (this.tune) quietly(() => this.tune.retime(t0));
    if (d > 0.15 && !this.out && !this.done) this.character.setAnim('em_' + this.id, { fade: SWAP, speed: 0, restart: true });
  }
  /** The same one, from the top. */
  again(t0) {
    if (this.tune) { quietly(() => this.tune.stop(TUNE_SWAP)); this.tune = null; }
    this.retime(t0); this.began = clock() - IN; this.sync = 0; this.soft = true;
    if (this.music) this.playTune();
  }
  update(dt) {
    if (this.done) return;
    const now = clock(), h = dt; dt = Math.min(0.1, Math.max(0, now - this.last || dt || 0)); this.last = now;
    if (this.out) return this.leave(dt);
    if (this.old) { this.old.update(dt); if (this.old.done) this.old = null; }
    const ch = this.character, m = this.m, s = this.s;
    this.roomy(dt);
    if (this.tune) this.listen(now, dt);
    const t = Math.max(0, now - this.t0), b = this.beat = beatOf(this.id, t), age = now - this.began;
    s.dt = dt; s.age = age;
    if (this.go && !this.preview) { this.travel(h); this.hooves(b); }
    if (this.shade) this.shade.object.visible = ch.group.visible;                  // (no shadow of somebody who is not drawn)
    if (ch.group.visible) {
      ch.emo = s.sm; ch.setAnimTime(t);                                                          // (the owner's ch.update(dt) after this moves the fade, the fingers and the face on)
      if (ch._fade > 0 || Math.abs(ch.lookYaw) > 0.005) fromBones(ch);            // (a look over the shoulder turns the chest, and the hands with it: what they hold has to come along)
      const k = age < 0.2 ? age / 0.2 : 1;
      ch.bones.shoulderL.position.y = this.base[0] + shrug(0) * k; ch.bones.shoulderR.position.y = this.base[1] + shrug(1) * k;
      const f = track(this.faces, b), l = track(m.HL, b), r = track(m.HR, b);
      if (f !== this.face) { this.face = f; ch.setFace(f, 1, 0.12); }
      if (l !== this.hl) { this.hl = l; ch.setHand('L', l); }
      if (r !== this.hr) { this.hr = r; ch.setHand('R', r); }
      const z = m.gaze ? m.gaze(b) : null;
      if (z) { ch.group.updateMatrixWorld(); this.gaze.set(z[0], z[1], z[2]).applyMatrix4(ch.group.matrixWorld); if (!this.gazing) { this.gazing = true; ch.setGaze(this.gaze); } } else if (this.gazing) { this.gazing = false; ch.setGaze(null); }
      const eye = !this.preview && G.view && G.view.shot;                          // (whoever watches: not the player's own eyes)
      if (eye) ch.lookAt(eye); else if (G.camera) { G.camera.getWorldPosition(_g); ch.lookAt(_g); }
      if (this.id === 'statue') this.marble(b);
      if (this.kit) quietly(() => this.kit.step(b, s, ss(0, IN, age)));
      this.stepShade(t, 1 - ss(0, 0.35, age), dt);
    }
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
  /** Another emote takes this body now: nothing more is written to it, the props go up in a small puff. */
  handOver() {
    if (this.done) return;
    const o = this.old; this.old = null; if (o) o.finish();                      // one leaving thing for each body, not a queue of them
    if (this.tune) { quietly(() => this.tune.stop(TUNE_SWAP)); this.tune = null; }
    this.quick = true; if (this.out) return;                                     // (it is on its way out already)
    this.outAt = clock() - this.t0; this.outT = 0; this.out = 0.001; this.puffT = SWAP; this.release(true);
  }
  /** Pose and props go in `fade` seconds, the tune in 0.35, a breath of dust and the shadow a little later. */
  stop(fade = 0.25) {
    if (this.done || this.out) return;
    this.out = Math.max(0.001, fade); this.outT = 0; this.outAt = clock() - this.t0;
    const ch = this.character; if (this.old) { this.old.finish(); this.old = null; }
    if (this.tune) { quietly(() => this.tune.stop(TUNE_OUT)); this.tune = null; }
    this.release();
    if (!fade) { this.finish(); return; }
    ch.setAnim('idle', { fade });
  }
  /** The body belongs to its owner again. */
  release(swap = false) {
    if (this.free) return; this.free = true;
    const ch = this.character;
    ch.setGaze(null);
    if (!swap) {
      ch.emoting = false; ch.go = null; ch.group.rotation.z = 0; ch.lookAt(null); ch.setHand('L', null); ch.setHand('R', null);
      ch.setFace(this.local || !ch.spec || !ch.spec.meta ? 'neutral' : ch.spec.meta.face || 'neutral', 1, 0.25);
    }
    ch.bones.shoulderL.position.y = this.base[0]; ch.bones.shoulderR.position.y = this.base[1];
    if (this.stone) { this.stone = 0; quietly(() => avatars.setStone(ch, 0)); }
    if (this.kit && this.kit.rest) quietly(() => this.kit.rest());
  }
  leave(dt) {
    this.outT += dt; const u = this.outT;
    if (this.kit) { if (u < this.out * 0.5) this.kit.shrink(1 - 0.5 * u / this.out); else this.kit.puff(Math.min(1, (u - this.out * 0.5) / this.puffT)); }
    let more = u < this.out * 0.5 + this.puffT;
    if (this.shade) {
      // it always wants two beats more
      const two = this.quick ? 0 : 2 * this.m.spb, long = this.quick ? 0.3 : 0.5, k = ss(two, two + long, u); if (this.upK !== undefined) this.upK = ss(0.1, 0.5, u);
      this.stepShade(this.outAt + u, k, dt); if (u < two + long) more = true;
    }
    if (!more) this.finish();
  }
  finish() {
    if (this.done) return; this.done = true; this.release();
    if (this.old) { this.old.finish(); this.old = null; }
    if (this.kit) { freeProps(this.kit); this.kit = null; }
    if (this.shade) { this.shade.object.removeFromParent(); quietly(() => this.shade.dispose()); this.shade = null; }
    runs.delete(this);
  }
}
/** While the pose is still coming in, the props hang on where the hands are, not on where they will be. */
const _qt = new THREE.Quaternion(), _i = new THREE.Matrix4(), _w = new THREE.Matrix4(), _pp = new THREE.Vector3(), _qq = new THREE.Quaternion(), _ss = new THREE.Vector3();
function fromBones(ch) {
  ch.group.updateMatrixWorld(true); _i.copy(ch.group.matrixWorld).invert();
  for (const [o, b] of [[J.hL, ch.sockets.handL], [J.hR, ch.sockets.handR], [J.head, ch.bones.head], [J.chest, ch.bones.chest], [J.hips, ch.bones.hips]]) { _w.multiplyMatrices(_i, b.matrixWorld).decompose(_pp, _qq, _ss); _pp.x -= J.ox; _pp.z -= J.oz; if (J.turn) { _qt.setFromAxisAngle(UP, -J.turn); _pp.applyQuaternion(_qt); _qq.premultiply(_qt); } _pp.multiplyScalar(1 / J.s).toArray(o.p); _qq.toArray(o.q); }
}
const c16 = (v) => Math.round(v * 16) / 16;

/** Floor free round a place, in metres: all of `space`, or the largest step below it. Walls and furniture only: every screen finds the same. */
export function freeAt(x, z, space) {
  const w = G.world; if (!w || !w.circleFree || w.circleFree(x, z, space)) return space;
  for (const r of FLOOR) if (r < space && w.circleFree(x, z, r)) return r;
  return FLOOR[FLOOR.length - 1];
}

export function startEmote(character, id, o = {}) {
  if (!character || !MOVES[id] || !emoteById(id)) return null;
  let from = null, old = null;
  for (const r of runs) if (r.character === character && !r.isOld) {
    if (r.id === id && !r.out && !r.done) { r.again(o.t0 ?? clock()); events.emit('emote:switch', { from: id, id, t0: r.t0, local: r.local }); return r; }
    if (old) old.finish();
    if (!r.out) from = r.id;
    old = r; r.handOver(); r.isOld = true;
  }
  for (const r of runs) if (r !== old && r.character === character) r.finish();              // (one leaving kit, one leaving shadow; what is older goes at once)
  const run = new Run(character, id, from ? { ...o, fade: SWAP } : o);
  if (run.go && old && old.go && from) { const { w, on, v, x, z, turn, lean, free } = old.go; Object.assign(run.go, { w, on, v, x, z, turn, lean, free, t: w ? 1 : 0 }); run.roll = old.roll; } else if (from) character.group.rotation.z = 0;      // (from one that goes along straight into another)
  if (from && old && !old.done) run.old = old;                                    // (one that was stopped before is still in its owner's hands)
  events.emit(from ? 'emote:switch' : 'emote:start', from ? { from, id, t0: run.t0, local: run.local } : { id, t0: run.t0, local: run.local });
  return run;
}
/** What is still about (tests). */
export const emoteRuns = () => runs;

/* ================================================================================================== the player */

const WAIT = 4, HOLD = 0.25, SLIDE = 0.35, ROOMY = 0.6, APART = 1.2, FAST = 0.125, MOVED = 0.04;
const TEXT = { scene: 'Not now.', seat: 'Stand up first.', hide: 'Not in here.', read: 'Put that down first.', state: '' };
export function initEmotes() {
  let run = null, tail = [], focus = null, focusT = 0, noisy = 0;
  let held = false, heldT = 0, usable = false, last = -9, next = null;          // held: the stick was already pushed when it began
  const pin = { on: false, x: 0, z: 0 }, slide = { t: -1, x: 0, z: 0, x0: 0, z0: 0 }, out = {}, line = { sight: false, radius: 0.27 };
  const pending = { id: null, t: 0, held: false };
  const ride = { on: false, yaw: 0, spin: 0, near: 1, look: 9, was: 0, run: false };      // an emote that goes along: where the body looks; run: the run key was down before it began
  const settle = { t: 0, all: 0, off: 0, roll: 0 };      // it is over: the body comes round to where the player looks and out of its lean, not in one frame

  /** null, or why not. Cheap flags only: it is asked on every frame of a dance. */
  function why() {
    const p = G.player, st = G.story, h = G.hud;
    if (G.state !== 'playing' || !p || !st || !st.running || !st.ctx || st.ctx.skipping) return 'state';
    if (h && ((h.isModalOpen && h.isModalOpen()) || h.noteOpen || h.terminalOpen || h.clippingOpen || h.phoneOpen)) return 'read';
    if (p.hidden) return 'hide';
    if (p.seated) return 'seat';
    if (p.frozen || p.fallen || p.walking || p.canInteract === false || p.speedMul <= 0.05 || (p.hands && p.hands.scripted)) return 'scene';      // (slowed down is no reason, held on the spot is)
    if (((G.render && G.render.fx && G.render.fx.fade) || 0) > 0.05) return 'scene';
    return null;
  }
  /** Who stands within d metres of a place (not behind a wall)? → how far, or d */
  function person(x, z, d) {
    let best = d;
    const look = (a) => { if (!a || !a.pos || a.visible === false || a.bedPose) return; const e = Math.hypot(a.pos.x - x, a.pos.z - z); if (e < best && (!G.world || G.world.segmentClear(a.pos.x, a.pos.z, x, z))) best = e; };
    if (G.actors && G.actors.all) for (const a of quietly(() => G.actors.all(), [])) look(a);
    const me = G.player && G.player.pos; for (const q of G.players || []) if (q && q.pos && q.pos !== me && q !== G.player && !q.local) look(q);
    return best;
  }
  /** The nearest friend, up to APART metres. */
  const friend = (x, z) => { let d = APART; for (const q of G.players || []) if (q && !q.local && q !== G.player && q.pos && !q.hidden) d = Math.min(d, Math.hypot(q.pos.x - x, q.pos.z - z)); return d; };
  const sameZones = (ax, az, bx, bz) => { const l = G.level, Z = l && l.zones; if (!Z || !l.zoneContains) return true; for (const id of Z.keys ? Z.keys() : Object.keys(Z)) if (l.zoneContains(id, ax, az) !== l.zoneContains(id, bx, bz)) return false; return true; };
  /** Where to dance: here, or up to half a metre from here if that gives more room → { x, z, room, arms } */
  function place(space) {
    const p = G.player, w = G.world, x0 = p.pos.x, z0 = p.pos.z, o = { x: x0, z: z0, room: freeAt(x0, z0, space), arms: 0 }, d0 = person(x0, z0, ROOMY), f0 = friend(x0, z0);
    if (!w || !w.circleFree || (o.room >= space && d0 >= ROOMY)) return o;
    const room = G.level && G.level.roomAt ? G.level.roomAt(x0, z0) : p.room;
    let best = o.room - (d0 < ROOMY ? 0.35 : 0), kind = d0;
    for (const r of [0.25, 0.5]) for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4, x = x0 + Math.cos(a) * r, z = z0 + Math.sin(a) * r;
      if (!w.circleFree(x, z, 0.35) || !w.segmentClear(x0, z0, x, z, line)) continue;
      if (G.level && G.level.roomAt && G.level.roomAt(x, z) !== room) continue;
      if (!sameZones(x0, z0, x, z) || friend(x, z) < f0 - 0.01) continue;             // (never into a friend: two who danced on either side of a corridor ended up in each other)
      const f = freeAt(x, z, space), d = person(x, z, ROOMY), v = f - (d < ROOMY ? 0.35 : 0) - r * 0.02;
      if (v > best + 0.03) { best = v; o.x = x; o.z = z; o.room = f; kind = d; }
    }
    if (kind < ROOMY) o.arms = 0.45;                                             // somebody is that close all the same: elbows in
    return o;
  }

  const pushed = () => input.moveX ** 2 + input.moveY ** 2 > 0.04;
  const hunted = () => { const t = G.actors && G.actors.threat ? quietly(() => G.actors.threat(), null) : null; return !!t && t.state === 'pursue'; };
  const goes = (r) => !!(r && r.go);
  const settled = () => ss(0, settle.all, settle.t);
  /** It sets off. From now on the player looks where the camera looks, and walks by that; the body comes round to the way it goes by itself. */
  function mount() {
    const p = G.player, l = G.view && G.view.look ? G.view.look() : null;
    ride.on = true; ride.yaw = run.character.group.rotation.y; ride.spin = 0; ride.near = 1; ride.look = 9;
    if (l) { p.yaw = l.yaw; p.pitch = Math.min(0, l.pitch); }
    ride.was = p.yaw; slide.t = -1; settle.t = 0; held = pin.on = false;
  }
  /** The body comes round to where it goes (along a wall where it slides along one), and less of the way is made until it has. */
  function steer(p, dt) {
    const mx = input.moveX, my = input.moveY, m = Math.hypot(mx, my), sy = Math.sin(p.yaw), cy = Math.cos(p.yaw); let by = 0; ride.near = 1;
    if (m > 0.05) {
      const x = (cy * mx - sy * my) / m, z = (-sy * mx - cy * my) / m, v = p.vel ? Math.hypot(p.vel.x, p.vel.z) : 0, k = v > 0.4 ? ss(0.4, 1.3, v) : 0;
      by = turnTo(ride.yaw, Math.atan2(-(x * (1 - k) + (k ? p.vel.x / v * k : 0)), -(z * (1 - k) + (k ? p.vel.z / v * k : 0))));
      ride.near = 0.3 + 0.7 * Math.max(0, Math.cos(turnTo(ride.yaw, Math.atan2(-x, -z))));
    }
    const most = run.e.go.spin || 7; ride.spin += (clamp(by * (run.e.go.turn || 8), -most, most) - ride.spin) * ease(22, dt); ride.yaw += ride.spin * dt;
    // nobody steers the camera: it comes round a little by itself when the way goes off to a side (one thumb is enough for a corner)
    ride.look = Math.abs(turnTo(ride.was, p.yaw)) > 1e-4 || input.grab ? 0 : ride.look + dt;
    if (m > 0.3 && ride.look > 0.6 && G.settings.headBob !== false && G.view && G.view.mode === 'emote') p.yaw -= 0.85 * mx * ss(-0.95, -0.1, my) * Math.min(1, (p.speed || 0) / 2) * ss(0.6, 1.4, ride.look) * dt;
    ride.was = p.yaw;
  }
  /** The one who dances wants to be somewhere else: 'move', 'use', or null. */
  function away(dt) {
    if (pressed('crouch')) return 'move';
    if (pressed('interact') && (usable || G.player.prompting)) return 'use';
    if (goes(run)) {                                                             // this one comes along: only running ends it, and a hunt (nobody is caught because he sat on a mop)
      if (!input.runKey) ride.run = false; else if (!ride.run && pushed()) return 'move';
      if (!pushed()) return null;
      heldT += dt; if (heldT > HOLD && hunted()) return 'move';
      if (!ride.on) mount();
      return null;
    }
    if (!pushed()) { held = false; return null; }
    if (!held) return 'move';
    heldT += dt; return heldT > HOLD && hunted() ? 'move' : null;
  }

  const api = {
    self: null, why, noise: false, small: 1, still: false,
    get riding() { return ride.on; }, get heading() { return ride.on ? ride.yaw : settle.t > 0 && G.player ? G.player.yaw + settle.off * settled() : null; }, get roll() { return settle.t > 0 ? settle.roll * settled() : run ? run.roll : 0; },
    get pace() { return ride.on && run ? run.e.go.speed * ride.near * (run.m.flow ? run.m.flow(run.beat) : 1) : 0; },
    get pending() { return pending.id; },
    /** What the player reads when it cannot be done just now ('' = nothing to say). */
    whyText() { const w = why(); return w ? TEXT[w] : ''; },
    /** The props of the first five places, one at a time, and the marble if a statue is among them. */
    preload(ch) {
      const mine = placesOf(ch, G.settings.emotePlaces && G.settings.emotePlaces[ch]).slice(0, 5); let i = 0;
      const one = () => { if (i >= mine.length || run) return; quietly(() => readyProps(mine[i])); if (mine[i] === 'statue' && G.view && G.view.body && avatars.prepareStone) quietly(() => avatars.prepareStone(G.view.body)); i++; setTimeout(one, 100); };
      one();
    },
    play(id) {
      const e = emoteById(id); if (!e || !MOVES[id]) return false;
      next = null;
      const w = why();
      if (w) {
        events.emit('emote:refused', { id, why: w });
        if (w === 'state') { pending.id = null; return false; }
        pending.id = id; pending.t = clock() + WAIT; pending.held = pushed(); return 'wait';
      }
      pending.id = null;
      if (run && clock() - last < FAST) { next = id; return 'on'; }               // faster than eight a second: the last one wins
      return begin(id, e);
    },
    stop(reason = 'stop') { pending.id = next = null; if (run) end(reason, 0.25); },
    update(dt) {
      for (let i = tail.length; i--;) { tail[i].update(dt); if (tail[i].done) tail.splice(i, 1); }
      focusT -= dt; if (focusT <= 0) { focusT = 0.25; hear(); }
      if (settle.t > 0) settle.t = Math.max(0, settle.t - dt);
      const p = G.player;
      if (pending.id) {
        if (!pushed()) pending.held = false;
        if (clock() > pending.t || (pushed() && !pending.held)) pending.id = null;
        else if (!why()) api.play(pending.id);
      }
      if (!run) { usable = false; return; }
      const w = why(); if (w) return end(w, 0);                                    // in this very frame: nobody dances into a scene
      if (G.view && G.view.body && G.view.body !== run.character) return end('character', 0);
      const go = away(dt); if (go) return end(go, 0.25);
      usable = !!p.prompting;
      if (next && clock() - last >= FAST) { const id = next; next = null; begin(id, emoteById(id)); if (!run) return; }
      if (ride.on) steer(p, dt); else step(p, dt);
      noisy -= dt; if (noisy <= 0) { noisy = 0.1; api.noise = !(tunes && tunes.tuneHushed && quietly(() => tunes.tuneHushed() || tunes.tuneDanger(), false)); }
      const b = run.character.group; b.position.set(p.pos.x, p.pos.y || 0, p.pos.z); b.rotation.y = ride.on ? ride.yaw : p.yaw;
      run.update(dt); api.small = run.small;
    },
  };
  /** A held stick does not carry the dancer away; and the half metre to where there is room. */
  function step(p, dt) {
    if (slide.t >= 0) {
      slide.t += dt; const u = ss(0, SLIDE, slide.t), x = slide.x0 + (slide.x - slide.x0) * u, z = slide.z0 + (slide.z - slide.z0) * u;
      if (G.world && G.world.moveCircle) { G.world.moveCircle(p.pos.x, p.pos.z, x - p.pos.x, z - p.pos.z, p.radius || 0.3, out); p.pos.x = out.x; p.pos.z = out.z; }
      if (p.vel) p.vel.set(0, 0, 0);
      pin.on = true; pin.x = p.pos.x; pin.z = p.pos.z;
      if (slide.t >= SLIDE) { slide.t = -1; if (Math.hypot(p.pos.x - slide.x, p.pos.z - slide.z) > MOVED) run.roomTo = freeAt(p.pos.x, p.pos.z, run.e.space); }
    } else if (held) {
      if (!pin.on) { pin.on = true; pin.x = p.pos.x; pin.z = p.pos.z; }
      if (Math.hypot(p.pos.x - pin.x, p.pos.z - pin.z) < 0.4) { p.pos.x = pin.x; p.pos.z = pin.z; } else pin.on = false;      // (somebody has put the player elsewhere: that counts)
      if (p.vel) p.vel.set(0, 0, 0);
    } else pin.on = false;
    api.still = held || slide.t >= 0;
  }
  function begin(id, e) {
    const body = G.view && (G.view.ensureBody ? G.view.ensureBody() : G.view.body); if (!body) return false;
    // a friend is at it already, close by: fall in with them
    let t0 = clock() + 0.05; const P = G.player, p = P.pos, i = emoteIndex(id), was = run;
    for (const q of G.players || []) if (q && q.em === i && q.emT0 && q.pos && q.pos !== p && Math.hypot(q.pos.x - p.x, q.pos.z - p.z) < 6) { t0 = q.emT0; break; }
    if (tunes && tunes.loadTune) quietly(() => tunes.loadTune(id));
    const along = !!(e.go && MOVES[id].go), off = along && (pushed() || ride.on), at = off ? { x: p.x, z: p.z, room: freeAt(p.x, p.z, e.space), arms: 0 } : place(e.space);      // (on the way: no looking for a better place)
    if (ride.on && !along) { P.yaw = ride.yaw; ride.on = false; held = pushed(); heldT = 0; pin.on = false; }      // from one that goes along to one that stands
    slide.t = -1; if (Math.hypot(at.x - p.x, at.z - p.z) > MOVED) { slide.t = 0; slide.x0 = p.x; slide.z0 = p.z; slide.x = at.x; slide.z = at.z; }
    body.group.position.set(p.x, p.y || 0, p.z); body.group.rotation.set(0, ride.on ? ride.yaw : P.yaw, ride.on && was ? was.roll : 0);
    const r = startEmote(body, id, { t0, local: true, room: at.room, arms: at.arms }); if (!r) return false;
    if (r === was) { r.arms = at.arms; r.roomTo = at.room; r.fit(); }
    run = r; last = clock();
    if (!was) { held = !along && pushed(); heldT = 0; pin.on = false; ride.run = input.runKey; ride.on = false; }
    if (along) { held = false; if (off && !ride.on) mount(); }
    api.self = { id, get t0() { return r.t0; }, get tune() { return r.tune; }, run: r }; api.small = r.small; api.still = held || slide.t >= 0;
    if (!was) { noisy = 0; api.noise = true; quietly(() => P.hideCarried && P.hideCarried(true)); quietly(() => G.view.emote(true)); }
    return 'on';
  }
  function end(reason, fade) {
    const r = run; if (!r) return; run = null;
    if (ride.on && fade > 0) { settle.off = turnTo(G.player.yaw, ride.yaw); settle.roll = r.roll; settle.t = settle.all = 0.2 + 0.08 * Math.abs(settle.off); } else settle.t = 0;
    api.self = null; api.noise = api.still = false; api.small = 1; next = null; slide.t = -1; pin.on = held = ride.on = false;
    // [B] It looked up: once a night at most, after two rounds, and never with the jumpscares off
    const js = G.settings.jumpscares; if (r.id === 'shadow' && reason === 'move' && js !== 'off' && G.night >= 2 && (!G.wheel || G.wheel.mayHaunt()) && clock() - r.began > 2 * loopSeconds(r.e) && Math.random() < (G.wheel && G.wheel.odds != null ? G.wheel.odds : js === 'more' ? 0.20 : 0.12)) { r.upK = 0; events.emit('emote:surprise', { id: 'looked' }); }
    r.stop(fade); if (!r.done) { while (tail.length) tail.pop().finish(); tail.push(r); }
    quietly(() => G.player.hideCarried && G.player.hideCarried(false));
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
  const drop = (why2) => () => { pending.id = next = null; if (run) end(why2, 0); for (const r of tail) r.finish(); tail = []; };
  events.on('state', ({ state } = {}) => { if (state !== 'playing') pending.id = next = null; if (state !== 'playing' && run) end('state', state === 'paused' ? 0.25 : 0); if (state !== 'playing' && state !== 'paused') drop('state')(); });
  events.on('night:stop', drop('night')); events.on('night:start', drop('night')); events.on('character', drop('character'));
  G.emotes = api;
  return api;
}
