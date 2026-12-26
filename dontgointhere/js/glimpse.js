// glimpse.js — small things between friends on one ward (CONTRACT9 8.3, 8.4). Show only: nothing here touches the story, the scares or
// the save, nothing is sent, and nobody is told. Every screen decides for itself from what it knows anyway.
//
//   makeGlimpse() → { step(dt, avatars, views) }     remote.js fetches this file while ANGELINA is among the players, never alone
//     on a friend's screen   once in a night or so: her eyes for a blink, or the shape of her shadow. Never on her own.
//     her and LALA           a look, a dance-off, and one very small clap. Two of a kind: the nearest pair.
//   G.glimpse (?debug only)  { force('eyes' | 'horns' | 'look' | 'duel' | 'clap', id?), state, count, log }

import { THREE, G, events, clamp01, angleDelta } from './core.js';
import { registerAnims } from './characters.js';
import { LOOKS, makeHorns, emoteMats } from './avatars.js';
import { EMOTES } from './emotedata.js';
import * as audio from './audio.js';

const EVERY = 20, HOLD = 0.4, ODDS = 1 / 6, OFF_SCARE = 60, APART = 90;
const EYES = [0.04, 0.16, 0.28], HORNS = [0.2, 0.7, 0.9];                      // s: there, going, gone
const LOOK = { near: 2.5, still: 4, on: 1.2, off: 1.8, rest: 45, most: 8, turn: 35 * Math.PI / 180 };
const DUEL = { near: 6, turn: 0.6, long: 20, rest: 30 };
const CLAP = { after: 1.2, long: 0.9, hit: 0.40 };
const LIVE = { live: true }, CORNER = [[1, -1], [-1, -1], [-1, 1], [1, 1]];

registerAnims((P) => ({
  // fingertips on the back of the other hand (it may hold a torch), high in front of the chest
  clap_tiny: { fn: (t) => {
    const k = P.C.k, up = ss(0, 0.24, t) * (1 - ss(0.62, 0.9, t)), open = ss(0.12, 0.28, t) * (1 - ss(0.32, CLAP.hit, t));
    P.stand(); P.chest(0.02 * up, 0, 0); P.neck(-0.06 - 0.03 * up, 0, 0); P.head(0.07 + 0.05 * up, 0, 0.06 * up);
    P.armIK(1, (0.17 - 0.115 * up) * k, (-0.30 + 0.37 * up) * k, (-0.10 - 0.13 * up) * k, 0.8, -0.8, 0.3, 0.35 * up, 0.1);
    P.armIK(-1, (-0.17 + 0.150 * up - 0.085 * open) * k, (-0.30 + 0.405 * up + 0.03 * open) * k, (-0.10 - 0.145 * up) * k, -0.8, -0.8, 0.3, 0.35 * up, 0.1 - 0.25 * open);
    P.W[P.at.LOOK] = 0.6;
  } },
}));
function ss(a, b, t) { t = clamp01((t - a) / (b - a)); return t * t * (3 - 2 * t); }
const yawTo = (a, b) => Math.atan2(a.x - b.x, a.z - b.z);

export function makeGlimpse() {
  const C = new THREE.Vector3(), D = new THREE.Vector3(), H = new THREE.Vector3(), V = new THREE.Vector3();
  const folk = [0, 1, 2, 3].map(() => ({ eye: new THREE.Vector3(), at: new THREE.Vector3(), id: '', since: 0, em: 0, eyes: 0, horns: 0 })), pair = [];
  let n = 0, clock = 0, scareAt = -1e9, lastAt = -1e9, show = null;
  const tonight = {}, tryAt = { eyes: 0, horns: 0 };
  let look = null, lookAt = -1e9, still = 0, duel = null, duelAt = -1e9, ready = 0, clap = null;
  const count = { looks: 0, duels: 0, claps: 0, tries: 0 };
  const rest = () => { endShow(); endLook(); endClap(); endDuel(); clap = null; still = 0; };
  const night = () => { rest(); tonight.eyes = tonight.horns = tonight.looks = tonight.claps = 0; };
  for (const e of ['scare', 'emote:surprise']) events.on(e, () => { scareAt = G.time; });
  let nightNo = G.night;
  events.on('night:stop', rest);
  events.on('night:start', () => { const c = G.story && G.story.ctx; if (c && c.skipping && nightNo === G.night) return rest(); nightNo = G.night; night(); });      // (a guest catching up: the same night still)
  night();
  for (const e of ['caught', 'caught:remote']) events.on(e, (d) => { if (d && d.who && !d.final && !tonight.claps) { endClap(); clap = { who: d.who, t: CLAP.after }; } });

  /* ------------------------------------------------------------------------------------------------ who is where */

  /** Everybody whose place is known, in `folk`; the local player first. */
  function gather(avatars, views) {
    n = 0;
    for (const v of views) {
      if (n > 3 || !v.pos) continue;
      const f = folk[n], av = v.local ? null : avatars.find((a) => a.id === v.id), p = G.player;
      if (!v.local && (!av || !av.has || !av.character)) continue;
      if (f.id !== v.id) { f.id = v.id; f.em = f.eyes = f.horns = 0; }
      if (v.em && !f.em) f.since = clock;
      f.em = v.em; f.t0 = v.emT0; f.v = v; f.av = av; f.me = !!v.local; f.ch = v.ch || 'casey';
      f.x = av ? av.x : v.pos.x; f.z = av ? av.z : v.pos.z; f.yaw = av ? av.yaw : v.yaw; f.speed = av ? av.speed : p.speed || 0;
      f.body = av ? (av.group.visible ? av.character : null) : G.view && G.view.mode === 'third' ? G.view.body : null;
      f.free = !v.hidden && !v.seated && (av ? !av.hide && /^(idle|walk|run)$/.test(v.anim || 'idle') : !p.frozen && !p.fallen && !p.walking && p.canInteract !== false);
      n++;
    }
  }
  const sees = (a, b) => !G.world || G.world.segmentClear(a.x, a.z, b.x, b.z);
  const nearest = (d, ok) => {
    pair.length = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const a = folk[i], b = folk[j]; if (a.ch !== 'angelina' || b.ch !== 'lala' || !ok(a) || !ok(b)) continue;
      const e = Math.hypot(a.x - b.x, a.z - b.z); if (e < d) { d = e; pair[0] = a; pair[1] = b; }
    }
    return pair.length === 2 && sees(pair[0], pair[1]);
  };
  const why = () => (G.scares && G.scares.blockedWhy()) || '';                    // (where the scares keep still, so do these)
  const quiet = () => !audio.giving() && !(G.scares && G.scares.talking(1));
  const danger = () => !G.actors || !!G.actors.chaser() || !!G.actors.threat();

  /* ---------------------------------------------------------------------------- on a friend's screen, once in a while */

  function may(kind) {
    const js = G.settings.jumpscares, S = G.scares, g = G.actors.get('gideon');
    if (js === 'off' || G.night < 2 || tonight[kind] >= (js === 'more' ? 2 : 1) || G.time - scareAt < OFF_SCARE || G.time - lastAt < APART) return false;
    if (!S || S.runningId || why() || (G.emotes && G.emotes.self) || !quiet() || danger()) return false;
    if (!(G.net && G.net.isGuest)) { const s = S.state(); if (s.budget > s.fired && s.next < 6) return false; }      // (one is due: it has the stage; a guest cannot know)
    return !g || g.visible === false || Math.min(Math.hypot(g.pos.x - C.x, g.pos.z - C.z), Math.hypot(g.pos.x - H.x, g.pos.z - H.z)) > 15;
  }
  /** Could it be seen just now? C, D: the picture; H: her head. */
  function fits(kind, f) {
    f.av.character.headWorldPos(H); V.copy(H).sub(C); const d = V.length(); V.divideScalar(d);
    if (V.dot(D) < 0.906 || !sees(C, f)) return false;
    if (kind === 'eyes') return d > 4 && d < 10 && G.level.lightAt(f.x, f.z) < 0.10 && Math.abs(angleDelta(f.yaw, yawTo(f, C))) < 0.55;
    const T = G.player.torch; if (d < 2 || d > 7 || !G.player.flashlight || !T || !T.castShadow || !(T.intensity > 1)) return false;
    V.copy(T.target.position).sub(T.position).normalize(); H.sub(T.position).normalize();
    if (V.dot(H) < Math.cos(T.angle * 0.8)) return false;
    H.y = 0; H.normalize(); V.set(f.x, 1.7, f.z);
    return !!G.world.raycast(V, H, 3, { sight: true });
  }
  const hers = (ch) => !!ch.body && ch.body.data.file === 'angelina';               // (dressed, not the plain figure)
  function glance(dt) {
    if (show) return stepShow(dt);
    for (let i = 0; i < n; i++) {
      const f = folk[i]; if (f.me || f.ch !== 'angelina') continue;
      for (const kind of ['eyes', 'horns']) {
        if (clock < tryAt[kind] || tonight[kind] > 1) continue;
        if (!f.body || !hers(f.body) || !f.free || f.em || !fits(kind, f)) { f[kind] = 0; continue; }           // (each of them for herself: there may be two of her)
        if ((f[kind] += dt) < HOLD) continue;
        f[kind] = 0; f.av.character.headWorldPos(H);
        if (!may(kind)) { tryAt[kind] = clock + 1; continue; }
        tryAt[kind] = clock + EVERY; count.tries++;
        if (Math.random() < ODDS) return begin(kind, f);
      }
    }
  }
  function begin(kind, f) {
    endShow(); tonight[kind]++; lastAt = G.time;
    show = { kind, ch: f.av.character, t: 0, horns: kind === 'horns' ? makeHorns(f.av.character) : null };
    if (kind === 'eyes') { f.av.character.headWorldPos(H); show.ch.bones.head.add(points(H.distanceTo(C))); }
    log.push({ kind, night: G.night, t: G.time, scare: G.time - scareAt });
  }
  function stepShow(dt) {
    const s = show, T = s.horns ? HORNS : EYES; s.t += dt;
    if (s.t >= T[2] || G.settings.jumpscares === 'off') return endShow();
    const k = Math.min(1, s.t / T[0], (T[2] - s.t) / (T[2] - T[1]));
    if (s.horns) s.horns.set(k); else { const c = dots.geometry.attributes.color; for (let i = 0; i < 8; i++) c.setW(i, k); c.needsUpdate = true; }
  }
  function endShow() { if (!show) return; if (show.horns) show.horns.dispose(); else dots.removeFromParent(); show = null; }
  let dots = null;
  /** Two small points of light, just in front of the lashes; from d metres never smaller than the picture can show. */
  function points(d) {
    if (!dots) {
      const g = new THREE.BufferGeometry(), set = (name, a, k) => g.setAttribute(name, new THREE.Float32BufferAttribute(a, k)), c = [], uv = [];
      for (let i = 0; i < 8; i++) { c.push(1, 0.05, 0.02, 0); uv.push(0.25 + CORNER[i % 4][0] * 0.24, 0.25 + CORNER[i % 4][1] * 0.24); }
      set('position', new Array(24).fill(0), 3); set('uv', uv, 2); set('color', c, 4); g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
      dots = new THREE.Mesh(g, emoteMats().fx); dots.name = 'points'; dots.raycast = () => {}; dots.renderOrder = 6; dots.frustumCulled = false;
    }
    const q = G.render.qualityInfo(), px = 2 * d * Math.tan(G.camera.fov * Math.PI / 360) / (innerHeight * q.pixelRatio * q.scale);      // metres in one of its pixels
    const p = dots.geometry.attributes.position, R = Math.min(0.022, Math.max(0.0075, px * 1.1));
    for (let i = 0; i < 8; i++) { const e = LOOKS.angelina.eyes[i >> 2], o = CORNER[i % 4]; p.setXYZ(i, e[0] + o[0] * R, e[1] + o[1] * R, e[2] - 0.022); }
    p.needsUpdate = true;
    return dots;
  }

  /* -------------------------------------------------------------------------------------------------- her and LALA */

  /** Standing about together with nothing to do: both look, both have never looked. */
  function stepLook(dt) {
    if (look) return stare(dt);
    if (tonight.looks >= LOOK.most || clock - lookAt < LOOK.rest) return;
    if (!nearest(LOOK.near, idle) || danger() || !quiet() || !/^(company|window)?$/.test(why())) { still = 0; return; }
    if ((still += dt) < LOOK.still) return;
    still = 0; startLook();
  }
  const idle = (f) => f.free && !f.em && f.speed < 0.3 && !(f.av && f.av.act);
  function startLook() {
    const [a, b] = pair, far = (f, o) => Math.abs(angleDelta(f.yaw, yawTo(f, o))) > 2.3;
    lookAt = clock; if (far(a, b) || far(b, a)) return;                            // (back to back: nothing to see here)
    tonight.looks++; count.looks++; look = { t: 0, a, b, ida: a.id, idb: b.id };
  }
  function stare(dt) {
    const L = look; L.t += dt;
    if (L.t >= LOOK.off || L.a.id !== L.ida || L.b.id !== L.idb || !idle(L.a) || !idle(L.b)) return endLook();
    head(L.a, L.b, L.t < LOOK.on, L); head(L.b, L.a, L.t < LOOK.on, L);
  }
  function head(f, o, at, L) {
    const ch = f.body; if (!ch) return;
    const rel = angleDelta(f.yaw, yawTo(f, o)), side = rel < 0 ? -1 : 1, y = f.yaw + (at ? side * Math.min(Math.abs(rel), LOOK.turn) : -side * 0.5);
    const top = ch.height * 0.93; o.eye.set(o.x, (o.body ? o.body.height : 1.7) * 0.93, o.z);
    f.at.set(f.x - Math.sin(y) * 2, top + (at ? (o.eye.y - top) : 0.45), f.z - Math.cos(y) * 2);      // (away, and the nose goes up)
    if (f.ch0 === ch && f.was === at) return;
    f.ch0 = ch; f.was = at; ch.glance = true; ch.lookAt(f.at, LIVE); ch.setGaze(at ? o.eye : null); ch.setFace('sideeye', 1, 0.2);
  }
  function endLook() {
    if (!look) return;
    for (const f of [look.a, look.b]) { const ch = f.ch0; f.ch0 = null; if (!ch) continue; ch.glance = false; if (ch.emoting) continue; ch.lookAt(null); ch.setGaze(null); face(ch); }
    look = null;
  }
  const face = (ch) => ch.setFace((ch.spec && ch.spec.meta && ch.spec.meta.face) || 'neutral', 1, 0.3);

  /** Both dance: each turns to the other, once, and the lamps of the room keep the time of the one who began. */
  function stepDuel(dt) {
    const on = nearest(DUEL.near, (f) => f.em && !f.v.hidden) && !danger();
    if (!duel) {
      if (!on) { ready = 0; return; }
      if ((ready += dt) < 0.3 || clock - duelAt < DUEL.rest) return;
      ready = 0; startDuel();
    }
    const d = duel; d.t += dt; duelAt = clock;
    if (!on) { if ((d.gone += dt) > 0.3 || !pair.length) return endDuel(); } else d.gone = 0;
    if (d.t > DUEL.long) return endDuel();
    if (d.turn && !mayTurn()) d.turn = 0;                                          // (something wants to be seen through your own eyes: they stay where they look)
    if (d.turn) { G.player.yaw = d.from + d.turn * ss(0, DUEL.turn, d.t); if (d.t >= DUEL.turn) d.turn = 0; }
    const first = pair[0].since <= pair[1].since ? pair[0] : pair[1], e = EMOTES[first.em - 1];
    if (d.lamps && e) { d.lamps = G.render.lights.pulseRoom(d.room, 120 / e.bpm, 0.25, first.t0, !d.lit); d.lit = true; }
    const me = pair[0].me ? pair[0] : pair[1].me ? pair[1] : null;
    if (G.view) G.view.mate = me && G.settings.headBob !== false ? (me === pair[0] ? pair[1] : pair[0]) : null;      // both in my picture
  }
  /** Only while my dance is seen from outside: in my own eyes a turn would take them off a scare, or fight a script that leads them. */
  const mayTurn = () => !!(G.emotes && G.emotes.self && G.view && G.view.mode === 'emote' && !G.emotes.riding && !G.view.whyEyes());
  function endDuel() { if (duel && G.view) G.view.mate = null; duel = null; }
  function startDuel() {
    const [a, b] = pair, me = a.me ? a : b.me ? b : null, first = a.since <= b.since ? a : b;
    count.duels++; duel = { t: 0, gone: 0, room: G.level.roomAt(first.x, first.z), lamps: !/room9|n5|day|chase/.test(why()), lit: false, turn: 0, from: 0 };
    if (me && mayTurn() && G.emotes.small >= 1 && G.settings.headBob !== false) { duel.from = G.player.yaw; duel.turn = angleDelta(me.yaw, yawTo(me, me === a ? b : a)); }
  }

  /** One of them was caught, and got up again: the other one is sorry, of course. */
  function stepClap(dt) {
    if (!clap) return;
    if (clap.f) {
      const { f, ch } = clap; clap.t += dt;
      if (f.body !== ch || !f.free || f.em || f.speed > 0.5 || clap.t >= CLAP.long) { endClap(); return; }
      if (!clap.shut && clap.t > CLAP.hit) { clap.shut = true; ch.setFace('bliss', 1, 0.12); audio.play('clap_tiny', { pos: V.set(f.x, 1.25, f.z), volume: 0.25 }); }
      else if (clap.shut && !clap.open && clap.t > 0.72) { clap.open = true; face(ch); }
      return;
    }
    if ((clap.t -= dt) > 0) return;
    const who = folk.find((f, i) => i < n && f.id === clap.who), other = who && { angelina: 'lala', lala: 'angelina' }[who.ch]; clap = null;
    let f = null, d = 1e9; if (other) for (let i = 0; i < n; i++) if (folk[i].ch === other) { const e = Math.hypot(folk[i].x - who.x, folk[i].z - who.z); if (e < d) { d = e; f = folk[i]; } }
    const g = G.actors.chaser();
    if (!f || f.me || !f.body || !idle(f) || f.speed > 0.2 || (g && Math.hypot(g.pos.x - f.x, g.pos.z - f.z) < 10)) return;      // (whoever claps does not know it)
    startClap(f);
  }
  function startClap(f) { endClap(); tonight.claps++; count.claps++; f.av.act = 'clap_tiny'; clap = { f, av: f.av, ch: f.body, t: 0 }; }
  function endClap() { if (clap && clap.f) { clap.av.act = null; if (!clap.ch.emoting) face(clap.ch); } clap = null; }

  /* -------------------------------------------------------------------------------------------------------- frame */

  const log = [];
  function step(dt, avatars, views) {
    if (G.state !== 'playing') { rest(); return; }
    clock += dt; gather(avatars, views);
    G.camera.getWorldPosition(C); G.camera.getWorldDirection(D);
    glance(dt); stepLook(dt); stepDuel(dt); stepClap(dt);
  }
  if (G.debug) G.glimpse = {
    force(what, id) {
      const her = folk.find((f, i) => i < n && !f.me && f.ch === 'angelina'), two = nearest(30, () => true), f = two && pair.find((q) => (id ? q.id === id : !q.me) && q.av && q.body);
      if ((what === 'eyes' || what === 'horns') && her && hers(her.av.character)) begin(what, her);
      if (two && what === 'look') { endLook(); startLook(); }
      if (two && what === 'duel') startDuel();
      if (f && what === 'clap') startClap(f);
      return !!(show || look || duel || clap);
    },
    log, count, get state() { return { show: show && show.kind, look: look && look.t, duel, clap: clap && clap.t, tonight, folk: folk.slice(0, n) }; },
  };
  return { step };
}
