// scares.js — the Scare Director: random jumpscares between the authored beats (contract addendum 3,
// "Random jumpscares"; addendum 4, "Scare Director").
//
// The authored story stays exactly as written. In the free-roam stretches between beats the director waits for a
// moment that fits — the player alone, free, in the right room, facing the right way, in the right darkness — and
// then plays one scare drawn at random from a pool of 18. Everything is something a frightened person on a night
// ward could see or hear: the porter, the patients, the building, or a one-frame "did I see that".
//
// EXPORTS
//   initScares() → scares (also G.scares; a second call returns the same object)
//
// scares
//   update(dt)                    main.js calls it after story.update (game dt, sub-stepped)
//   enabled                       the story's window (ctx.scares(true|false)); opens by itself at night start
//   setWindow(open) / setOpen     what ctx.scares() calls
//   fire(id, { target, seed }) → Promise<'fired' | 'aborted' | 'nofit' | 'busy' | 'unknown'>   force one (debug)
//   list                          [{ id, tier, nights, where }]
//   budget(night)                 how many tonight (the rolled number for the running night, else the mid value)
//   state()                       debug: { night, budget, fired, tried, next, blocked, running, log }
//   log                           [{ id, night, t, clock, result, witness }]  (last 60)
//   cancel()                      stop the running scare now and put the world back
//
// RULES (enforced here, not by the nights)
//   * only while G.state === 'playing', a night is running (not fast-forwarding), the window is open, the local player
//     is free (not frozen / seated / hidden / fallen / walked by script / escorting), no modal is open, no subtitle,
//     thought or title card has shown for 5 s, the picture is not faded, the hall is not in day mode, no chase, not in
//     or at Room 9, and nobody (Dani, Edie walking…) is standing within 7 m in sight;
//   * per night: N1 1–2 (tier ≤ 1), N2 2–3 (≤ 2), N3 3–4 (≤ 3), N4 4–5 (≤ 3), N5 2 (≤ 3, before "Find Dani");
//     settings.jumpscares 'off' | 'normal' | 'more' (≈ +60 % and shorter gaps); 03:07 (G.legacy.threeAm) +1 on the
//     first night played; first no earlier than 45 s into the night, then 40–110 s apart (jittered). Changing the
//     setting mid-night (pause menu) applies at once: the budget is re-derived from the night's roll for the new mode;
//   * never the same twice a night; ones from the last two nights only after 45 s / 90 s with nothing fresh fitting;
//     the two that fit almost anywhere (`anywhere`: pa_scream, light_pop) are weighted ×0.4, one a night, and only
//     once a scare has been due for 20 s (the ones that need a place go first);
//     `lunge` never on N1;
//   * scares that show the figure spawn their own actor 'gideon_scare' (cast.js) and never while the story's Gideon
//     is on the ward; it is removed afterwards. Every change a scare makes is undone when it ends or is cancelled,
//     except the few that stay as evidence (a slammed door stays shut, a fallen tile stays until the night ends);
//   * settings.reduceFlashes softens flashes, blinks and strobes (the scare still plays); the phone vibrates through
//     input.vibrate (which honours settings.vibration).
//
// DUO ("only you saw that"): with G.net?.duo the host's director picks the scare and its witness — 'both' (40 %) or
// exactly one player (60 %) — and sends `scare { id, target, seed }` (target 'both' | a player id). A private scare
// plays only on the witness's machine. The guest never picks; it plays what it is sent (re-checking the situation
// locally for up to 4 s). Positional preconditions are evaluated for the witness (G.players). Door changes are made
// with by: 'scare' so they are not shared.

import { THREE, G, events, createScope, makeRng, clamp, clamp01, lerp, angleDelta } from './core.js';
import * as audio from './audio.js';
import { fx, lights as fixtureApi, screenShake, getQuality } from './render.js';
import { vibrate } from './input.js';
import { spawnCast } from './cast.js';
import { DOORS, BEDS, CEIL } from './leveldata.js';
import { mat as texMat } from './textures.js';
import { bloodScares } from './blood.js';

const PI = Math.PI;
const E = -PI / 2, W = PI / 2;

/** [min, max, tier ceiling] per night. */
const BUDGET = { 1: [1, 2, 1], 2: [2, 3, 2], 3: [3, 4, 3], 4: [4, 5, 3], 5: [2, 2, 3] };
const FIRST_AT = 45;
const GAP = { normal: [40, 110], more: [24, 68] };
const MORE_MUL = 1.6;
const LINE_QUIET = 5;                      // seconds after a subtitle / thought / title card
const STORE_KEY = 'dgit.scares.v1';
const ACTOR_ID = 'gideon_scare';
const CORRIDORS = ['corr_main', 'corr_south', 'corr_west', 'b_corridor'];
const NO_SCARE_ROOMS = new Set(['side_room_9', 'room9_lobby', 'lift_car', 'b_lift_car']);

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();

let scares = null;

/* ================================================================== small helpers */

const safe = (fn, fb) => { try { return fn(); } catch (err) { if (G.debug) console.warn('[scares]', err); return fb; } };
const P = () => G.player;
const L = () => G.level;
const fwdOf = (yaw) => ({ x: -Math.sin(yaw), z: -Math.cos(yaw) });
const yawTo = (ax, az, bx, bz) => Math.atan2(-(bx - ax), -(bz - az));
const dist2 = (ax, az, bx, bz) => Math.hypot(bx - ax, bz - az);
const reduce = () => !!(G.settings && G.settings.reduceFlashes);
function clear(ax, az, bx, bz) { const w = G.world; return !w || !w.segmentClear ? true : !!safe(() => w.segmentClear(ax, az, bx, bz), true); }
function lightAt(x, z) { const l = L(); return l && l.lightAt ? safe(() => l.lightAt(x, z), 0.5) : 0.5; }
function roomAt(x, z) { const l = L(); return l && l.roomAt ? safe(() => l.roomAt(x, z), null) : null; }
function propApi(id) { const l = L(); const g = l && l.props && l.props.get(id); return (g && g.userData && g.userData.api) || null; }
function propGroup(id) { const l = L(); return (l && l.props && l.props.get(id)) || null; }
function snd(name, o = {}) { return safe(() => audio.play(name, o), null); }
function flash(v) { fx.flash = Math.max(fx.flash || 0, reduce() ? v * 0.22 : v); }
// render.js decays only `flash`: the red wash we add is faded out here (and only while nobody else has changed it)
const OWN = { red: 0 };
function redFlash(v) { fx.red = Math.max(fx.red || 0, reduce() ? v * 0.4 : v); OWN.red = fx.red; }
function decayFx(dt) {
  if (OWN.red <= 0) return;
  if (Math.abs((fx.red || 0) - OWN.red) > 1e-4) { OWN.red = 0; return; }   // someone else owns it now
  OWN.red = Math.max(0, OWN.red - dt * 0.9);
  fx.red = OWN.red;
}
function shake(a, s) { safe(() => screenShake(a, s)); }
function kick(pitch, s) { const p = P(); if (p && p.cameraKick) safe(() => p.cameraKick(pitch, s)); }
function buzz(pattern) { safe(() => vibrate(pattern)); }
function addDread(amt) {
  const st = G.story;
  if (st && st.ctx && st.ctx.dread) safe(() => st.ctx.dread(clamp01((st.dread || 0) + amt)));
}
/** Angle (rad) between the local camera's view and the point. */
function aimAngle(x, y, z) {
  const p = P();
  if (!p || !p.eye || !p.dir) return PI;
  _v.set(x - p.eye.x, y - p.eye.y, z - p.eye.z);
  const d = _v.length();
  if (d < 1e-4) return 0;
  return Math.acos(clamp(_v.dot(p.dir) / d, -1, 1));
}
/** Horizontal angle between a view's facing and the direction to a point. */
function flatAngle(view, x, z) { return Math.abs(angleDelta(view.yaw, yawTo(view.pos.x, view.pos.z, x, z))); }
function storyActorNear(view, maxD = 7) {
  const acts = G.actors && G.actors.all ? safe(() => G.actors.all(), []) : [];
  for (const a of acts) {
    if (!a || a.id === ACTOR_ID || a.visible === false || a.bedPose) continue;
    const d = dist2(view.pos.x, view.pos.z, a.pos.x, a.pos.z);
    if (d < maxD && clear(view.pos.x, view.pos.z, a.pos.x, a.pos.z)) return a;
  }
  return null;
}
function gideonOnWard() { const g = G.actors && G.actors.get && G.actors.get('gideon'); return !!(g && g.visible !== false); }
function patientInBed(n) {
  const b = BEDS[n];
  if (!b) return null;
  const acts = G.actors && G.actors.all ? safe(() => G.actors.all(), []) : [];
  for (const a of acts) if (a && a.bedPose && dist2(a.pos.x, a.pos.z, b.x, b.z) < 0.9) return a;
  return null;
}
function doorObj(id) { const l = L(); return (l && l.doors && l.doors.get(id)) || null; }
function doorNormal(d) { return d.axis === 'x' ? { x: 0, z: 1 } : { x: 1, z: 0 }; }   // wall along x → normal ±z
/** Inside point of a doorway on the side away from (px, pz), `depth` metres from the wall line. */
function doorBeyond(dd, px, pz, depth) {
  const n = doorNormal(dd);
  const s = (px - dd.x) * n.x + (pz - dd.z) * n.z >= 0 ? -1 : 1;
  return { x: dd.x + n.x * s * depth, z: dd.z + n.z * s * depth, s };
}

/** The view a scare is planned for: the local player, or (duo, host) the remote one. */
function localView() {
  const p = P();
  if (!p) return null;
  return {
    local: true, pos: p.pos, yaw: p.yaw, room: p.room, torch: !!(p.flashlight && p.torchLit),
    speed: p.speed || 0, hidden: !!p.hidden, id: (G.net && G.net.me && G.net.me.id) || 'me',
  };
}
/** Co-op: the scare-planning view of a remote player (a G.players view), with its id. */
function asRemoteView(r) {
  if (!r || !r.pos) return null;
  return {
    local: false, pos: r.pos, yaw: r.yaw || 0, room: r.room || roomAt(r.pos.x, r.pos.z), torch: !!r.torch,
    speed: 1.0, hidden: !!r.hidden, id: r.id != null ? r.id : (G.net && G.net.peer && G.net.peer.id) || 'peer',
  };
}
/** Co-op: every remote player's view, in slot order (CONTRACT5: G.players = [local, ...remotes]). */
function remoteViews() {
  const list = Array.isArray(G.players) ? G.players : [];
  const out = [];
  for (let i = 1; i < list.length; i++) { const r = list[i]; if (r && r.local !== true && r.pos) { const v = asRemoteView(r); if (v) out.push(v); } }
  return out;
}
/** Co-op: the ward's size (me included; 1 in solo). */
function wardSize() {
  const n = G.net;
  if (!n || !n.duo) return 1;
  const s = n.size | 0;
  return s >= 2 ? s : 1 + remoteViews().length;
}

/* ================================================================== shared one-off meshes */

const PARTS = { ready: false };
const HIDE_Y = -100;

function initParts() {
  if (PARTS.ready || !G.scene) return;
  PARTS.ready = true;
  const scene = G.scene;
  // sparks (additive) and dust (normal): fixed-size point buffers, drawn only while something is alive.
  // A soft round sprite, or points draw as hard squares.
  let dot = null;
  safe(() => {
    const c = document.createElement('canvas'); c.width = c.height = 32;
    const g2 = c.getContext('2d'); const gr = g2.createRadialGradient(16, 16, 0, 16, 16, 16);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.75)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g2.fillStyle = gr; g2.fillRect(0, 0, 32, 32);
    dot = new THREE.CanvasTexture(c);
  });
  const mk = (n, color, size, additive) => {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(n * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setDrawRange(0, 0);
    const m = new THREE.PointsMaterial({
      color, size, sizeAttenuation: true, transparent: true, opacity: additive ? 1 : 0.55, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, fog: true, map: dot || null,
    });
    const pts = new THREE.Points(geo, m);
    pts.frustumCulled = false;
    pts.name = 'scare_points';
    pts.renderOrder = 5;
    scene.add(pts);
    const sys = { pts, pos, vel: new Float32Array(n * 3), life: new Float32Array(n), n, alive: 0, grav: additive ? 7.5 : 0.35, drag: additive ? 0.6 : 2.2 };
    // Visible (and so compiled by render.warmup) until it has been drawn once; from then on it is drawn only while a
    // particle is alive (see updateParticles) — otherwise an empty system still costs a draw call every frame.
    pts.onAfterRender = () => { if (!sys.alive) pts.visible = false; };
    return sys;
  };
  PARTS.sparks = mk(64, 0xffd38a, 0.035, true);
  PARTS.dust = mk(90, 0x9a9a92, 0.05, false);

  const low = safe(() => getQuality(), 'medium') === 'low';
  // dead grey skin, mottled darker (a canvas blotch texture), so it never reads as a pale stick in the torch light
  let mottle = null;
  safe(() => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g2 = c.getContext('2d');
    g2.fillStyle = '#d4d8cc'; g2.fillRect(0, 0, 64, 64);
    let s = 7;
    const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (let i = 0; i < 70; i++) {
      const x = rnd() * 64, y = rnd() * 64, r = 2 + rnd() * 7;
      const gr = g2.createRadialGradient(x, y, 0, x, y, r);
      const dark = rnd() < 0.7;
      gr.addColorStop(0, dark ? 'rgba(52,56,60,0.6)' : 'rgba(150,110,128,0.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g2.fillStyle = gr; g2.fillRect(x - r, y - r, r * 2, r * 2);
    }
    mottle = new THREE.CanvasTexture(c);
    mottle.wrapS = mottle.wrapT = THREE.RepeatWrapping;
    mottle.colorSpace = THREE.SRGBColorSpace;
  });
  const skinO = { color: mottle ? 0x8a9083 : 0x6c7266, map: mottle };
  const skinMat = low ? new THREE.MeshLambertMaterial(skinO) : new THREE.MeshStandardMaterial({ ...skinO, roughness: 0.8 });
  skinMat.name = 'scare_skin';
  // the grey hand (grab): long forearm, a broad palm, four long fingers and a thumb closed round a 6 cm ankle, built
  // along +Z (wrist at the origin). It takes the ankle from behind — the palm on the bed side, the fingers round one
  // side, the thumb round the other — so from your eyes (above and behind the shin) the hand is on the far side of the
  // leg, in plain view, not hidden under it.
  {
    const g = new THREE.Group();
    const add = (geo, x, y, z, rx = 0, ry = 0, rz = 0) => { const m = new THREE.Mesh(geo, skinMat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = false; g.add(m); return m; };
    add(new THREE.CylinderGeometry(0.03, 0.04, 0.62, 9), 0, 0, -0.31, PI / 2, 0, 0);            // forearm, back under the bed
    add(new THREE.SphereGeometry(0.036, 8, 6), 0, 0, -0.005);                                  // wrist knob
    add(new THREE.BoxGeometry(0.1, 0.085, 0.032), 0, 0, 0.05);                                 // palm, facing +Z
    // the ankle: a vertical cylinder at (0, z = AZ), radius ≈ R - finger; positions round it: centre + R(sin a, 0, -cos a)
    const AZ = 0.115, R = 0.058;
    PARTS.handGrip = { x: 0, z: AZ };             // where the ankle goes, in the hand's own (unscaled) frame
    const seg = (a, y, len, r0) => {
      const m = add(new THREE.CylinderGeometry(r0 * 0.88, r0, len, 6), Math.sin(a) * R, y, AZ - Math.cos(a) * R);
      m.rotation.set(PI / 2, PI / 2 - a, 0, 'YXZ');                 // lying along the tangent of the ankle
      m.userData.finger = true;
      return m;
    };
    for (let i = 0; i < 4; i++) {
      const y = 0.03 - i * 0.02, len = i === 3 ? 0.034 : 0.044;
      for (let k = 0; k < 3; k++) seg(0.75 + k * 0.66, y, len, 0.012 - k * 0.0018);   // round the +X side to the front
    }
    for (let k = 0; k < 2; k++) seg(-0.75 - k * 0.7, 0.012, 0.046, 0.014 - k * 0.002);  // the thumb, round the -X side
    g.scale.setScalar(1.4);
    g.position.y = HIDE_Y;
    g.name = 'scare_hand';
    scene.add(g);
    PARTS.hand = g;
  }
  // your own leg for the grab (there is no first-person body): dark trouser and a pale clog, from the hip under the
  // camera to the ankle the hand takes. Only shown while the hand holds it.
  {
    const g = new THREE.Group();
    const trouserO = { color: 0x2c3438 };
    const trouser = low ? new THREE.MeshLambertMaterial(trouserO) : new THREE.MeshStandardMaterial({ ...trouserO, roughness: 0.9 });
    const clogO = { color: 0xb9bbb3 };
    const clog = low ? new THREE.MeshLambertMaterial(clogO) : new THREE.MeshStandardMaterial({ ...clogO, roughness: 0.6 });
    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.062, 1, 9), trouser);
    shin.name = 'shin';
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.075, 0.26), clog);
    foot.name = 'foot';
    for (const m of [shin, foot]) { m.castShadow = false; g.add(m); }
    g.visible = false;
    g.name = 'scare_leg';
    scene.add(g);
    PARTS.leg = { g, shin, foot };
  }
  // the ceiling tile and the black hole it leaves
  {
    const tileMat = safe(() => texMat('ceiling'), null) || new THREE.MeshLambertMaterial({ color: 0xc9cbc2 });
    const tile = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.02, 0.6), tileMat);
    tile.castShadow = false;
    tile.position.y = HIDE_Y;
    tile.name = 'scare_tile';
    scene.add(tile);
    PARTS.tile = tile;
    const hole = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.6), new THREE.MeshBasicMaterial({ color: 0x030403 }));
    hole.rotation.x = PI / 2;                       // faces down
    hole.position.y = HIDE_Y;
    hole.name = 'scare_hole';
    scene.add(hole);
    PARTS.hole = hole;
  }
}

function burst(sys, x, y, z, count, { speed = 2.4, up = 0.5, life = 0.9, spread = 1 } = {}) {
  if (!sys) return;
  for (let k = 0; k < count; k++) {
    let i = -1;
    for (let j = 0; j < sys.n; j++) if (sys.life[j] <= 0) { i = j; break; }
    if (i < 0) break;
    const a = Math.random() * PI * 2, s = speed * (0.35 + Math.random() * 0.65);
    sys.pos[i * 3] = x + (Math.random() - 0.5) * 0.1 * spread; sys.pos[i * 3 + 1] = y; sys.pos[i * 3 + 2] = z + (Math.random() - 0.5) * 0.1 * spread;
    sys.vel[i * 3] = Math.cos(a) * s * spread; sys.vel[i * 3 + 1] = (Math.random() - 0.5 + up) * s; sys.vel[i * 3 + 2] = Math.sin(a) * s * spread;
    sys.life[i] = life * (0.5 + Math.random() * 0.5);
    if (i + 1 > sys.alive) { sys.alive = i + 1; sys.pts.geometry.setDrawRange(0, sys.alive); }
  }
  sys.pts.geometry.attributes.position.needsUpdate = true;
  sys.pts.visible = sys.alive > 0;
}
function updateParticles(dt) {
  for (const sys of [PARTS.sparks, PARTS.dust]) {
    if (!sys) continue;
    let top = 0;
    for (let i = 0; i < sys.n; i++) {
      if (sys.life[i] <= 0) continue;
      sys.life[i] -= dt;
      if (sys.life[i] <= 0) { sys.pos[i * 3 + 1] = HIDE_Y; continue; }
      top = i + 1;
      const k = Math.exp(-sys.drag * dt);
      sys.vel[i * 3] *= k; sys.vel[i * 3 + 2] *= k;
      sys.vel[i * 3 + 1] = sys.vel[i * 3 + 1] * k - sys.grav * dt;
      sys.pos[i * 3] += sys.vel[i * 3] * dt; sys.pos[i * 3 + 1] += sys.vel[i * 3 + 1] * dt; sys.pos[i * 3 + 2] += sys.vel[i * 3 + 2] * dt;
      if (sys.pos[i * 3 + 1] < 0.01) { sys.pos[i * 3 + 1] = 0.01; sys.vel[i * 3 + 1] *= -0.25; sys.vel[i * 3] *= 0.5; sys.vel[i * 3 + 2] *= 0.5; }
    }
    if (top !== sys.alive || top > 0) {
      sys.alive = top;
      sys.pts.geometry.setDrawRange(0, top);
      if (top > 0) sys.pts.geometry.attributes.position.needsUpdate = true;
    }
    if (sys.pts.visible !== top > 0) sys.pts.visible = top > 0;     // nothing alive → not drawn at all
  }
}

/* ================================================================== the pool */

/**
 * Each scare: { id, tier, nights, where, fits(view, opts) → plan | null, run(r, plan) → 'fired' | 'aborted' }.
 * fits() is pure (no side effects) and is evaluated for the witness's view. run() gets the run context `r`.
 * r.fired() must be called at the payoff moment (from then on the scare counts against the budget).
 */
const DEFS = [];
const def = (d) => { DEFS.push(d); return d; };

/* ---------------------------------------------------------------- 1. light_pop */
def({
  id: 'light_pop', tier: 1, nights: [1, 2, 3, 4, 5], where: 'under a lit ceiling panel',
  anywhere: true,                 // fits under almost any lit panel: weighted down in pick()
  fits(v, o) {
    const l = L();
    if (!l || !l.lights) return null;
    let best = null, bd = o.force ? 40 : 1.9;
    for (const [id, f] of l.lights) {
      if (!f || f.kind !== 'panel' || !f.on || f.broken || !(f.level > 0.5)) continue;
      if (/^R9/.test(id)) continue;
      const d = dist2(v.pos.x, v.pos.z, f.pos.x, f.pos.z);
      if (d >= bd) continue;
      if (!o.force && f.room && v.room && f.room !== v.room) continue;
      best = { id, f }; bd = d;
    }
    return best;
  },
  async run(r, { f }) {
    const at = _v2.set(f.pos.x, 2.74, f.pos.z).clone();
    await r.sleep(0.05);
    r.fired();
    snd('light_pop', { pos: at, volume: 1.5 });
    burst(PARTS.sparks, at.x, at.y, at.z, 46, { speed: 2.6, up: 0.15, life: 1.1 });
    flash(0.22);
    shake(0.18, 0.3);
    kick(-0.05, 0.35);
    buzz([30, 30, 55]);
    safe(() => f.setOn(false, { instant: true }));
    f._scarePopped = true;
    addDread(0.28);
    await r.sleep(0.35);
    snd('light_tick', { pos: at, volume: 0.8 });
    await r.sleep(0.5);
    burst(PARTS.sparks, at.x, at.y, at.z, 6, { speed: 0.8, up: 0, life: 0.8 });
    snd('light_tick', { pos: at, volume: 0.4 });
    // the tube is left dead; it strikes again once nobody is under it (or when the night ends)
    r.leftover(() => { if (f._scarePopped && !f.on) safe(() => f.setOn(true)); f._scarePopped = false; },
      () => { const p = P(); return p && dist2(p.pos.x, p.pos.z, f.pos.x, f.pos.z) > 10 && aimAngle(f.pos.x, 2.7, f.pos.z) > 1.2; }, 25,
      () => { f._scarePopped = false; });          // at night end story.js has already put every fixture back
    return 'fired';
  },
});

/* ---------------------------------------------------------------- 2. door_slam */
const passed = [];   // { id, t }  doors the local player walked through (3–8 s ago is the window)
def({
  id: 'door_slam', tier: 1, nights: [1, 2, 3, 4, 5], where: 'a door you walked through 3–8 s ago',
  fits(v, o) {
    if (!v.local) return null;                     // the passage history is only known for the local player
    const now = G.time;
    for (let i = passed.length - 1; i >= 0; i--) {
      const rec = passed[i];
      const age = now - rec.t;
      if (!o.force && (age < 3 || age > 8)) continue;
      const d = doorObj(rec.id);
      if (!d || d.locked || d.exterior || d.moving || !(d.amount > 0.55)) continue;
      if (d.kind === 'room9' || d.kind === 'elevator' || d.kind === 'fire' || /^d_9|^d_ward$|^d_lift/.test(d.id)) continue;
      if (d.onPlayerUse || d.canPlayerOpen || d.promptOverride) continue;
      const dd = dist2(v.pos.x, v.pos.z, d.x, d.z);
      if (dd < 2.2 || (!o.force && dd > 9)) continue;
      if (!o.force && flatAngle(v, d.x, d.z) < 1.3) continue;       // behind you
      const acts = G.actors && G.actors.all ? G.actors.all() : [];
      if (acts.some((a) => a && a.id !== ACTOR_ID && dist2(a.pos.x, a.pos.z, d.x, d.z) < 2.2)) continue;
      return { door: d };
    }
    return null;
  },
  async run(r, { door }) {
    r.fired();
    safe(() => door.close('scare', { slam: true }));
    await r.sleep(0.32);
    shake(0.3, 0.35);
    kick(0.04, 0.3);
    buzz([45, 25, 35]);
    addDread(0.3);
    await r.sleep(0.9);
    return 'fired';
  },
});

/* ---------------------------------------------------------------- 3. phone_shriek */
def({
  id: 'phone_shriek', tier: 1, nights: [1, 2, 3, 4, 5], where: 'within earshot of the station phone, back to it',
  fits(v, o) {
    const api = propApi('station_phone');
    const g = propGroup('station_phone');
    if (!api || !g || api.ringing) return null;
    const pp = g.getWorldPosition(new THREE.Vector3());
    const d = dist2(v.pos.x, v.pos.z, pp.x, pp.z);
    if (!o.force && (d < 2.5 || d > 15)) return null;
    if (!o.force && flatAngle(v, pp.x, pp.z) < 1.4) return null;
    if (v.room && /^b_|mortuary/.test(v.room)) return null;
    return { api, pos: pp.setY(1.0) };
  },
  async run(r, { api, pos }) {
    r.fired();
    safe(() => api.setRinging(true));
    const ring = safe(() => audio.loop('phone_ring', { pos, volume: 2.0, bubble: true }), null);
    r.undo(() => { safe(() => api.setRinging(false)); if (ring) safe(() => ring.stop(0.03)); });
    shake(0.06, 0.2);
    buzz([60, 60, 60]);
    addDread(0.22);
    // it stops the moment you turn to it (never before the first ring has landed)
    await r.sleep(0.55);
    await r.until(() => aimAngle(pos.x, pos.y, pos.z) < 0.75, 2.2);
    safe(() => api.setRinging(false));
    if (ring) safe(() => ring.stop(0.02));
    await r.sleep(1.2);
    return 'fired';
  },
});

/* ---------------------------------------------------------------- 4. tv_burst */
def({
  id: 'tv_burst', tier: 1, nights: [1, 2, 3, 4, 5], where: 'within earshot of the day-room TV',
  fits(v, o) {
    const api = propApi('tv');
    const g = propGroup('tv');
    if (!api || !g || (api.state && api.state !== 'off')) return null;
    const tp = g.getWorldPosition(new THREE.Vector3());
    const d = dist2(v.pos.x, v.pos.z, tp.x, tp.z);
    if (o.force) return { api, pos: tp };
    if (d < 2 || d > 13) return null;
    const open = (id) => { const dd = doorObj(id); return dd && dd.amount > 0.3; };
    const ok = v.room === 'day_room' || (v.room === 'corr_main' && open('d_day_n')) || (v.room === 'corr_south' && open('d_day_s')) || (v.room === 'kitchen' && open('d_hatch'));
    return ok ? { api, pos: tp } : null;
  },
  async run(r, { api, pos }) {
    const was = api.state || 'off';
    r.fired();
    safe(() => api.setState('static'));
    const at = pos.clone().setY(1.3);
    const loop = safe(() => audio.loop('tv_static', { pos: at, volume: 2.6, bubble: true }), null);
    snd('static_burst', { pos: at, volume: 1.6, duration: 0.5 });
    r.undo(() => { safe(() => api.setState(was)); if (loop) safe(() => loop.stop(0.04)); });
    if (P().room === 'day_room' && aimAngle(at.x, at.y, at.z) < 0.9) flash(0.1);
    shake(0.08, 0.2);
    buzz([40, 20, 40]);
    addDread(0.22);
    await r.sleep(1.15);
    safe(() => api.setState(was));
    if (loop) safe(() => loop.stop(0.03));
    snd('click', { pos: at, volume: 0.5 });
    await r.sleep(0.6);
    return 'fired';
  },
});

/* ---------------------------------------------------------------- 5. locker_bang */
const LOCKERS = ['locker_1', 'locker_2', 'locker_3', 'locker_4', 'locker_5', 'locker_6', 'store_cupboard'];
def({
  id: 'locker_bang', tier: 1, nights: [1, 2, 3, 4, 5], where: 'passing a staff locker or the store cupboard',
  fits(v, o) {
    let best = null, bd = o.force ? 60 : 2.7;
    for (const id of LOCKERS) {
      const g = propGroup(id);
      if (!g) continue;
      const lp = g.getWorldPosition(new THREE.Vector3());
      const d = dist2(v.pos.x, v.pos.z, lp.x, lp.z);
      if (d >= bd || (!o.force && d < 0.7)) continue;
      if (!o.force && roomAt(lp.x, lp.z) !== v.room) continue;
      best = { id, pos: lp, api: (g.userData && g.userData.api) || null }; bd = d;
    }
    return best;
  },
  async run(r, { pos, api }) {
    const at = pos.clone().setY(1.25);
    r.fired();
    snd('bang', { pos: at, volume: 1.6 });
    snd('metal_clatter', { pos: at, volume: 0.35 });
    if (api && api.setOpen && api.setOpen.length < 3) { safe(() => api.setOpen(0.2, true)); r.undo(() => safe(() => api.setOpen(0, false))); }
    shake(0.2, 0.3);
    kick(-0.035, 0.3);
    buzz([50, 30, 70]);
    addDread(0.26);
    await r.sleep(0.14);
    if (api && api.setOpen && api.setOpen.length < 3) safe(() => api.setOpen(0, false));
    await r.sleep(1.3);
    snd('scrape', { pos: at, volume: 0.25 });     // something shifting inside, once
    await r.sleep(1.0);
    return 'fired';
  },
});

/* ---------------------------------------------------------------- 6. call_bell_9 */
def({
  id: 'call_bell_9', tier: 1, nights: [1, 2, 3, 4, 5], where: 'near the station, call panel quiet',
  fits(v, o) {
    const api = propApi('call_panel');
    const g = propGroup('call_panel');
    if (!api || !g || !api.setLamp) return null;
    if (api.lit && api.lit.length) return null;              // the story is using the panel
    const cp = g.getWorldPosition(new THREE.Vector3());
    const d = dist2(v.pos.x, v.pos.z, cp.x, cp.z);
    if (o.force) return { api, pos: cp };
    if (d < 2 || d > 13) return null;
    if (!['nurses_station', 'corr_main', 'staff_room', 'kitchen', 'corr_west'].includes(v.room)) return null;
    return { api, pos: cp };
  },
  async run(r, { api, pos }) {
    const at = pos.clone().setY(1.45);
    r.fired();
    safe(() => api.setLamp(9, true));
    const bz = safe(() => audio.loop('call_buzz', { pos: at, volume: 1.6, bubble: true }), null);
    r.undo(() => { safe(() => api.setLamp(9, false)); if (bz) safe(() => bz.stop(0.03)); });
    buzz([80]);
    addDread(0.3);
    await r.sleep(1.0);
    safe(() => api.setLamp(9, false));
    if (bz) safe(() => bz.stop(0.02));
    await r.sleep(1.0);
    return 'fired';
  },
});

/* ---------------------------------------------------------------- 7. wheelchair_roll */
const ROLL_DOORS = {
  corr_main: ['o_bay_a', 'o_bay_b', 'o_bay_c', 'd_day_n', 'd_rel', 'd_store_n', 'd_bath', 'd_kitchen', 'd_room8'],
  corr_south: ['d_day_s', 'd_sluice', 'd_store_s'],
};
def({
  id: 'wheelchair_roll', tier: 2, nights: [2, 3, 4, 5], where: 'a dark doorway ahead in a corridor',
  fits(v, o) {
    const list = ROLL_DOORS[v.room];
    if (!list || (!o.force && v.speed < 0.5)) return null;
    const f = fwdOf(v.yaw);
    let best = null;
    for (const id of list) {
      const dd = DOORS.find((d) => d.id === id);
      if (!dd) continue;
      if (dd.kind !== 'open') { const d = doorObj(id); if (!d || !(d.amount > 0.8)) continue; }
      const along = (dd.x - v.pos.x) * f.x + (dd.z - v.pos.z) * f.z;
      if (!o.force && (along < 4 || along > 10)) continue;
      if (!o.force && flatAngle(v, dd.x, dd.z) > 0.75) continue;
      const room = dd.a === v.room ? dd.b : dd.a;
      const n = doorNormal(dd);
      const s = (v.pos.x - dd.x) * n.x + (v.pos.z - dd.z) * n.z;        // which side is the corridor
      const side = s >= 0 ? 1 : -1;
      const from = { x: dd.x - n.x * side * 1.5, z: dd.z - n.z * side * 1.5 };
      const to = { x: dd.x + n.x * side * 2.5, z: dd.z + n.z * side * 2.5 };   // the far wall of a 3 m corridor
      if (roomAt(from.x, from.z) !== room) continue;
      if (!o.force && lightAt(from.x, from.z) > 0.35) continue;
      if (!clear(from.x, from.z, to.x, to.z)) continue;
      if (storyActorNear({ pos: new THREE.Vector3(dd.x, 0, dd.z) }, 3.5)) continue;
      const c = { from, to, yaw: yawTo(from.x, from.z, to.x, to.z), door: dd };
      if (!o.force || (along >= 2.5 && flatAngle(v, dd.x, dd.z) < 0.9)) return c;
      best = best || c;                  // forced: only if no doorway in front fits
    }
    return best;
  },
  async run(r, { from, to, yaw }) {
    const l = L();
    const g = l && safe(() => l.spawnProp('wheelchair', { x: from.x, z: from.z, rot: yaw, snap: false }), null);
    if (!g) return 'aborted';
    const remove = () => safe(() => l.removeProp(g));
    let kept = false;
    r.undo(() => { if (!kept) remove(); });
    // it waits in the dark for a moment, then rolls: fast, decelerating, and kisses the far wall
    await r.sleep(0.25);
    r.fired();
    const at = new THREE.Vector3(from.x, 0.35, from.z);
    const roll = safe(() => audio.loop('wheel_empty', { pos: at, volume: 1.3, rate: 1.8, bubble: true }), null);
    r.undo(() => { if (roll) safe(() => roll.stop(0.1)); });
    snd('wheel_squeak', { pos: at, volume: 1.0 });
    addDread(0.35);
    const D = dist2(from.x, from.z, to.x, to.z) - 0.55;
    const T = 1.55;
    let t = 0;
    await r.until(() => {
      t += G.dt;
      const k = clamp01(t / T), e = 1 - (1 - k) * (1 - k);
      const x = from.x + (to.x - from.x) / (D + 0.55) * D * e;
      const z = from.z + (to.z - from.z) / (D + 0.55) * D * e;
      g.position.x = x; g.position.z = z;
      g.rotation.y = yaw + Math.sin(t * 3.1) * 0.05 * (1 - k);
      at.set(x, 0.35, z);
      if (roll) safe(() => { roll.setPos(at); roll.setRate(1.8 * (1 - e) + 0.2); });
      return k >= 1;
    }, T + 0.5);
    if (roll) safe(() => roll.stop(0.08));
    snd('thud', { pos: at, volume: 0.9 });
    snd('metal_clatter', { pos: at, volume: 0.3 });
    shake(0.08, 0.2);
    buzz([35]);
    g.rotation.y += 0.12;
    // it stays where it stopped until nobody is near it (or the night ends)
    kept = true;
    r.leftover(remove, () => { const p = P(); return p && dist2(p.pos.x, p.pos.z, g.position.x, g.position.z) > 14 && aimAngle(g.position.x, 0.5, g.position.z) > 1.0; }, 20);
    await r.sleep(0.8);
    return 'fired';
  },
});

/* ---------------------------------------------------------------- the figure (shared by 8, 9, 10, 13, 14) */
function spawnFigure(r, x, z, yaw, { visible = true, anim = 'stand_stare', glint = 2.2, y = 0 } = {}) {
  const a = safe(() => spawnCast(ACTOR_ID, null, { x, z }), null);
  if (!a) return null;
  r.undo(() => safe(() => G.actors && G.actors.remove(ACTOR_ID)));
  safe(() => {
    a.solid = false;
    a.autoLook = false;
    a.repose = false;
    a.glint = glint;
    a.place({ x, z }, { yaw, y });
    a.setAnim(anim, { fade: 0 });
    a.setVisible(visible);
    if (a.character && a.character.update) a.character.update(1e-3);
  });
  return a;
}
function figureHeadY(a) { return a ? safe(() => a.character.headWorldPos(new THREE.Vector3()).y, 1.75) : 1.75; }
/** All lit fixtures within `radius` of the player off for `seconds` (the torch too), then back. Returns when back. */
async function blink(r, seconds, radius = 26, onDark = null) {
  const p = P();
  const secs = reduce() ? Math.max(0.3, seconds * 1.6) : seconds;
  const fxs = [];
  for (const f of fixtureApi.fixtures) {
    if (!f || !f.on || f.level < 0.05) continue;
    if (dist2(p.pos.x, p.pos.z, f.pos.x, f.pos.z) > radius) continue;
    fxs.push(f);
  }
  const back = () => { for (const f of fxs) if (!f.on) safe(() => f.setOn(true, { instant: true })); fxs.length = 0; };
  r.undo(back);
  if (p.torchLit) { safe(() => p.killFlashlight(secs + 0.05)); await r.until(() => !p.torchLit, 0.5); }
  for (const f of fxs) safe(() => f.setOn(false, { instant: true }));
  if (onDark) safe(onDark);
  await r.sleep(secs);
  back();
}

/* ---------------------------------------------------------------- 8. far_figure */
const CORR_AXIS = {
  corr_main: { z: 13.5, x0: 8.6, x1: 47.4 },
  corr_south: { z: 22.5, x0: 11.6, x1: 44.4 },
  b_corridor: { z: 13.5, x0: 100.6, x1: 119.4 },
};
def({
  id: 'far_figure', tier: 2, nights: [2, 3, 4, 5], where: 'looking down a corridor with a dark far end',
  fits(v, o) {
    const ax = CORR_AXIS[v.room];
    if (!ax || gideonOnWard()) return null;
    const dirE = Math.abs(angleDelta(v.yaw, E)) < 0.4, dirW = Math.abs(angleDelta(v.yaw, W)) < 0.4;
    if (!dirE && !dirW) return o.force ? { x: v.pos.x + fwdOf(v.yaw).x * 15, z: v.pos.z + fwdOf(v.yaw).z * 15, sgn: 1, z0: v.pos.z } : null;
    const sgn = dirE ? 1 : -1;
    // 12–18 m reads as a person on a phone screen (≈ 40–60 px tall at 450 px); further only if nothing nearer is dark.
    // He stands a little off the centre line, against one wall, so the crosshair dot never sits on him.
    for (const d of [16, 15, 17, 14, 18, 13, 12, 19, 20, 21, 22]) {
      const x = v.pos.x + sgn * d;
      if (x < ax.x0 || x > ax.x1) continue;
      for (const side of (v.pos.z <= ax.z ? [0.7, -0.7] : [-0.7, 0.7])) {
        const z = ax.z + side;
        if (!o.force && lightAt(x, z) > 0.16) continue;
        if (!clear(v.pos.x, v.pos.z, x, z) || !clear(x, ax.z, x, z + Math.sign(side) * 0.3)) continue;
        return { x, z, sgn, z0: ax.z };
      }
    }
    return null;
  },
  async run(r, plan) {
    const p = P();
    const yawFace = yawTo(plan.x, plan.z, p.pos.x, p.pos.z);
    const a = spawnFigure(r, plan.x, plan.z, yawFace, { glint: 3.2 });
    if (!a) return 'aborted';
    // the first sighting: the glasses catch what light there is — bigger glints, so two pale points read at 15 m
    const gl = a.items && a.items.glints;
    const glintBig = (k) => safe(() => { if (gl) { gl.scale.copy(gl.userData.scale0 || (gl.userData.scale0 = gl.scale.clone())).multiplyScalar(k); gl.updateMatrix(); } });
    glintBig(1.7);
    // he is simply there; once you have looked at him for a beat, the lights stutter
    const seen = await r.until(() => aimAngle(a.pos.x, 1.6, a.pos.z) < 0.3 && clear(p.pos.x, p.pos.z, a.pos.x, a.pos.z), 7);
    if (!seen) return 'aborted';
    r.fired();
    addDread(0.2);
    await r.sleep(1.1);
    safe(() => fixtureApi.flickerRoom(p.room, 0.4, reduce() ? 0.35 : 1));
    await r.sleep(0.3);
    // the lights blink and he is suddenly about 6 m away (along the same wall)
    const dx = p.pos.x - a.pos.x, dz = p.pos.z - a.pos.z, d = Math.hypot(dx, dz) || 1;
    const step = Math.max(0, d - 6);
    await blink(r, 0.16, 30, () => {
      const nx = a.pos.x + dx / d * step, nz = a.pos.z + dz / d * step;
      glintBig(1.15);
      safe(() => { a.place({ x: nx, z: nz }, { yaw: yawTo(nx, nz, p.pos.x, p.pos.z) }); a.lookAt('player'); });
      snd('step_limp', { pos: new THREE.Vector3(nx, 0.2, nz), volume: 0.6 });
    });
    addDread(0.15);
    buzz([30]);
    await r.sleep(1.25);
    safe(() => fixtureApi.flickerRoom(p.room, 0.3, reduce() ? 0.35 : 1));
    await r.sleep(0.2);
    await blink(r, 0.22, 30, () => {
      safe(() => a.setVisible(false));
      snd('stinger_hard', { volume: 0.9 });
      shake(0.25, 0.4);
      buzz([70, 40, 90]);
    });
    addDread(0.25);
    safe(() => G.actors.remove(ACTOR_ID));
    await r.sleep(1.5);
    return 'fired';
  },
});

/* ---------------------------------------------------------------- 9. window_face */
const GLASS_DOORS = ['d_staff', 'd_room8', 'd_rel', 'd_day_s', 'd_day_n', 'd_ward'];
function glassCentre(d, px, pz) {
  // nearest leaf's glass, along the wall
  const leaves = d._leaves || d.leaves || [];
  const lw0 = (lv) => lv.lw || 1;
  let best = null, bd = Infinity;
  for (const lv of leaves) {
    if (lv.hingeA == null || lv.dir == null) continue;
    const lw = lw0(lv);
    const c = d.glass === 'panel' ? lw - 0.19 : lw / 2;
    const along = lv.hingeA + lv.dir * c;
    const x = d.axis === 'x' ? along : d.x, z = d.axis === 'x' ? d.z : along;
    const dd = dist2(px, pz, x, z);
    if (dd < bd) { bd = dd; best = { x, z }; }
  }
  if (!best) best = { x: d.x, z: d.z };
  best.y = d.glass === 'panel' ? 1.62 : d.glass === 'window' ? 1.5 : 1.5;
  return best;
}
def({
  id: 'window_face', tier: 2, nights: [2, 3, 4, 5], where: 'passing a closed door with glass',
  fits(v, o) {
    if (gideonOnWard()) return null;
    for (const id of GLASS_DOORS) {
      const d = doorObj(id);
      if (!d || !d.glass || d.amount > 0.03 || d.moving) continue;
      const gc = glassCentre(d, v.pos.x, v.pos.z);
      const dd = dist2(v.pos.x, v.pos.z, gc.x, gc.z);
      if (!o.force && (dd < 1.4 || dd > 4.6)) continue;
      if (!o.force && flatAngle(v, gc.x, gc.z) < 0.7) continue;        // the face is already there when you look
      const n = doorNormal(d);
      const s = (v.pos.x - d.x) * n.x + (v.pos.z - d.z) * n.z >= 0 ? 1 : -1;
      const fx2 = gc.x - n.x * s * 0.36, fz2 = gc.z - n.z * s * 0.36;
      const back = roomAt(fx2, fz2);
      if (!back || back === v.room || NO_SCARE_ROOMS.has(back)) continue;
      const nearSide = { x: gc.x + n.x * s * 0.12, z: gc.z + n.z * s * 0.12 };
      if (!clear(v.pos.x, v.pos.z, nearSide.x, nearSide.z)) continue;
      return { door: d, gc, x: fx2, z: fz2, yaw: yawTo(fx2, fz2, gc.x + n.x * s, gc.z + n.z * s) };
    }
    return null;
  },
  async run(r, plan) {
    const p = P();
    const a = spawnFigure(r, plan.x, plan.z, plan.yaw, { glint: 2.4, anim: 'stand_stare' });
    if (!a) return 'aborted';
    // line the eyes up with the glass
    const hy = figureHeadY(a);
    const y = clamp(plan.gc.y + 0.02 - hy, -0.6, 0.15);
    safe(() => a.place({ x: plan.x, z: plan.z }, { yaw: plan.yaw, y }));
    safe(() => a.lookAt(p.eye));
    // a cold spill from his side so the face reads through the pane
    const lt = r.light(new THREE.Vector3(plan.x - (plan.gc.x - plan.x) * 1.2, 1.2, plan.z - (plan.gc.z - plan.z) * 1.2), { color: 0xcfe2ff, intensity: 0.0, distance: 2.4 });
    lt.intensity = 0.55;
    const seen = await r.until(() => aimAngle(plan.gc.x, plan.gc.y, plan.gc.z) < 0.33, 8);
    if (!seen) return 'aborted';
    await r.sleep(0.22);
    r.fired();
    // the slap
    snd('glass_slap', { pos: new THREE.Vector3(plan.gc.x, plan.gc.y, plan.gc.z), volume: 1.5 });
    snd('stinger_soft', { volume: 0.9 });
    safe(() => a.place({ x: plan.x + (plan.gc.x - plan.x) * 0.35, z: plan.z + (plan.gc.z - plan.z) * 0.35 }, { yaw: plan.yaw, y }));
    shake(0.22, 0.3);
    kick(0.05, 0.3);
    buzz([60, 30, 60]);
    addDread(0.4);
    // gone the moment you look away (or after a held second and a half)
    const t0 = G.time;
    await r.until(() => aimAngle(plan.gc.x, plan.gc.y, plan.gc.z) > 0.55 || G.time - t0 > 1.6, 2);
    safe(() => G.actors.remove(ACTOR_ID));
    lt.intensity = 0;
    await r.sleep(0.8);
    return 'fired';
  },
});

/* ---------------------------------------------------------------- 10. behind_you */
const trail = [];   // the local player's recent path: { x, z } every 0.1 s, newest last
let trailT = 0;
function trailPoint(back) {
  let acc = 0;
  for (let i = trail.length - 1; i > 0; i--) {
    const a = trail[i], b = trail[i - 1];
    const s = dist2(a.x, a.z, b.x, b.z);
    if (acc + s >= back) { const k = (back - acc) / (s || 1); return { x: lerp(a.x, b.x, k), z: lerp(a.z, b.z, k) }; }
    acc += s;
  }
  return null;
}
def({
  id: 'behind_you', tier: 2, nights: [2, 3, 4, 5], where: 'walking a corridor with dark behind you',
  fits(v, o) {
    if (!v.local || gideonOnWard()) return null;
    if (!o.force && (!CORRIDORS.includes(v.room) || v.speed < 0.8)) return null;
    const f = fwdOf(v.yaw);
    const bx = v.pos.x - f.x * 4.2, bz = v.pos.z - f.z * 4.2;
    if (!o.force && (!clear(v.pos.x, v.pos.z, bx, bz) || lightAt(bx, bz) > 0.6)) return null;
    if (!o.force && storyActorNear(v, 12)) return null;
    return {};
  },
  async run(r) {
    const p = P();
    const BACK = 3.4;
    r.interruptible();
    let steps = 0, turns = 0, stopped = false, lastStep = 0;
    const follower = () => {
      const t = trailPoint(BACK);
      if (t) return t;
      const f = fwdOf(p.yaw);
      return { x: p.pos.x - f.x * BACK, z: p.pos.z - f.z * BACK };
    };
    const off = r.on('step', (e) => {
      if (!e || e.who !== 'player' || stopped) return;
      const fp = follower();
      r.after(0.16 + Math.random() * 0.05, () => {
        if (stopped) return;
        snd('step_limp', { pos: new THREE.Vector3(fp.x, 0.1, fp.z), volume: 0.75 });
        if (++steps === 1) r.fired();
        if (steps % 5 === 3) snd('wheel_squeak', { pos: new THREE.Vector3(fp.x, 0.5, fp.z), volume: 0.35 });
        lastStep = G.time;
      });
    });
    const facing = () => { const fp = follower(); return flatAngle({ pos: p.pos, yaw: p.yaw }, fp.x, fp.z) < 0.75; };
    const t0 = G.time;
    // turn 1: nothing there, and the steps stop
    const t1 = await r.until(() => (steps >= 3 && facing()) || G.time - t0 > 22, 23);
    if (!steps) { off(); return 'aborted'; }
    if (!facing()) { stopped = true; off(); r.note('steps=' + steps + ' no turn'); return 'fired'; }
    turns = 1;
    r.note('turns=1');
    stopped = true;
    addDread(0.25);
    // you turn back and walk on: they start again
    const away = await r.until(() => !facing() && p.speed > 0.6, 14);
    if (!away) { off(); return 'fired'; }
    await r.sleep(1.0);
    stopped = false;
    const steps1 = steps;
    const t2 = await r.until(() => steps >= steps1 + 2 && facing(), 18);
    stopped = true;
    off();
    if (!t2) return 'fired';
    turns = 2;
    r.note('turns=2 figure');
    // the second time, he is three metres away — for four frames
    const f = fwdOf(p.yaw);
    let d = 3.0;
    while (d > 1.4 && !clear(p.pos.x, p.pos.z, p.pos.x + f.x * d, p.pos.z + f.z * d)) d -= 0.4;
    const x = p.pos.x + f.x * d, z = p.pos.z + f.z * d;
    const a = spawnFigure(r, x, z, yawTo(x, z, p.pos.x, p.pos.z), { glint: 3, anim: 'reach' });
    const lt = (!p.torchLit && lightAt(x, z) < 0.3) ? r.light(new THREE.Vector3(x + (p.pos.x - x) * 0.4, 1.9, z + (p.pos.z - z) * 0.4), { color: 0xd8e4ff, intensity: 0.9, distance: 3.2 }) : null;
    const f0 = G.frame;
    snd('stinger_hard', { volume: 1.0 });
    kick(0.09, 0.4);
    shake(0.28, 0.4);
    buzz([90, 30, 120]);
    await r.until(() => G.frame >= f0 + 4, 1);
    if (a) safe(() => G.actors.remove(ACTOR_ID));
    if (lt) lt.intensity = 0;
    addDread(0.35);
    await r.sleep(1.2);
    return 'fired';
  },
});

/* ---------------------------------------------------------------- 11. patient_sits */
const ARCH = { bay_a: { x: 24, z: 12 }, bay_b: { x: 32, z: 12 }, bay_c: { x: 40, z: 12 } };
def({
  id: 'patient_sits', tier: 2, nights: [2, 3, 4, 5], where: 'passing a bay archway with a sleeping patient',
  fits(v, o) {
    for (const n of [1, 2, 3, 4, 5, 6]) {
      const b = BEDS[n];
      const a = patientInBed(n);
      if (!a || !['sleep', 'face_wall', 'hand_out'].includes(a.bedPose)) continue;
      const arch = ARCH[b.room];
      const nearArch = dist2(v.pos.x, v.pos.z, arch.x, arch.z + 1.2) < 3.6;
      const inBay = v.room === b.room && dist2(v.pos.x, v.pos.z, b.x, b.z) > 2.4;
      if (!o.force && !nearArch && !inBay) continue;
      if (!o.force && flatAngle(v, b.x, b.z) < 0.9) continue;           // not looking at the bed right now
      if (!clear(v.pos.x, v.pos.z, b.x, b.z + 1.2)) continue;
      return { n, actor: a, pose: a.bedPose, b };
    }
    return null;
  },
  async run(r, { actor, pose, b }) {
    const p = P();
    const repose = actor.repose, headTurn = actor.headTurn;
    actor.repose = false;
    const restore = () => safe(() => { actor.setBedPose(pose); actor.headTurn = headTurn; actor.lookAt && actor.lookAt(null); actor.repose = repose; });
    r.undo(restore);
    safe(() => { actor.setBedPose('sit_up'); actor.headTurn = 0; actor.lookAt && actor.lookAt('player'); });
    const head = () => _v3.set(actor.pos.x, 1.35, actor.pos.z);
    const seen = await r.until(() => { const h = head(); return aimAngle(h.x, h.y, h.z) < 0.3 && clear(p.pos.x, p.pos.z, b.x, b.z + 1.0); }, 9);
    if (!seen) { restore(); return 'aborted'; }
    r.fired();
    snd('stinger_soft', { volume: 0.85 });
    snd('gasp', { pos: head().clone(), volume: 0.5 });
    kick(0.03, 0.3);
    buzz([50]);
    addDread(0.35);
    const t0 = G.time;
    await r.until(() => { const h = head(); return aimAngle(h.x, h.y, h.z) > 0.6 || G.time - t0 > 2.3; }, 3);
    if (G.time - t0 > 2.2) {
      // still staring at him: the bay's lights stutter and he is lying down again
      await blink(r, 0.14, 12, restore);
    } else restore();
    await r.sleep(0.8);
    return 'fired';
  },
});

/* ---------------------------------------------------------------- 12. curtain_yank */
def({
  id: 'curtain_yank', tier: 2, nights: [2, 3, 4, 5], where: 'near a drawn curtain round an empty bed',
  fits(v, o) {
    for (const n of [1, 2, 3, 4, 5, 6, 8]) {
      const api = propApi('curtain_bed' + n);
      const g = propGroup('curtain_bed' + n);
      if (!api || !g || !(api.open < 0.35) || patientInBed(n)) continue;
      const b = BEDS[n];
      const d = dist2(v.pos.x, v.pos.z, b.x, b.z);
      if (!o.force && (d < 1.6 || d > 5.5)) continue;
      if (!o.force && flatAngle(v, b.x, b.z) > 1.0) continue;
      return { n, api, b, was: api.open };
    }
    return null;
  },
  async run(r, { api, b, was }) {
    r.fired();
    const at = new THREE.Vector3(b.x, 1.6, b.z);
    snd('curtain', { pos: at, volume: 2.0, rate: 1.5 });
    snd('stinger_soft', { volume: 0.8 });
    safe(() => api.rustle(1));
    let t = 0;
    await r.until(() => { t += G.dt; safe(() => api.setOpen(lerp(was, 1, clamp01(t / 0.2)), true)); return t >= 0.2; }, 1);
    shake(0.16, 0.3);
    kick(0.035, 0.3);
    buzz([45, 25, 45]);
    addDread(0.35);
    await r.sleep(1.5);
    return 'fired';
  },
});

/* ---------------------------------------------------------------- 13. torch_gone */
def({
  id: 'torch_gone', tier: 3, nights: [3, 4, 5], where: 'torch on, in the dark, room ahead',
  fits(v, o) {
    if (!v.torch || gideonOnWard()) return null;
    if (!o.force && lightAt(v.pos.x, v.pos.z) > 0.18) return null;
    const f = fwdOf(v.yaw);
    if (!clear(v.pos.x, v.pos.z, v.pos.x + f.x * 1.3, v.pos.z + f.z * 1.3)) return null;
    return {};
  },
  async run(r) {
    const p = P();
    r.fired();
    const DARK = 1.6;
    safe(() => p.killFlashlight(DARK));
    snd('riser', { volume: 0.9, duration: DARK + 0.25 });
    snd('heartbeat', { volume: 0.7, delay: 0.5 });
    snd('heartbeat', { volume: 0.85, delay: 1.2 });
    addDread(0.2);
    await r.until(() => !p.torchLit, 0.6);
    // in the dark, he steps up in front of wherever you are looking
    let a = null;
    await r.sleep(DARK * 0.75);
    const place = () => {
      const f = fwdOf(p.yaw);
      let d = 0.78;
      if (!clear(p.pos.x, p.pos.z, p.pos.x + f.x * (d + 0.3), p.pos.z + f.z * (d + 0.3))) d = 0.55;
      const x = p.pos.x + f.x * d, z = p.pos.z + f.z * d;
      if (!a) a = spawnFigure(r, x, z, yawTo(x, z, p.pos.x, p.pos.z), { glint: 3.2, anim: 'stand_stare' });
      else safe(() => a.place({ x, z }, { yaw: yawTo(x, z, p.pos.x, p.pos.z) }));
      if (a) safe(() => a.lookAt(p.eye));
    };
    place();
    const keep = r.every(0.05, () => { if (!p.torchLit) place(); });
    const lit = await r.until(() => p.torchLit, DARK + 1.2);
    keep();
    if (!a) return 'fired';
    // the snap back: face to face
    snd('stinger_hard', { volume: 1.15 });
    flash(0.18);
    kick(0.13, 0.45);
    shake(0.4, 0.5);
    buzz([100, 40, 160]);
    addDread(0.45);
    await r.sleep(lit ? 0.55 : 0.2);
    safe(() => p.flickerFlashlight(0.45));
    await r.sleep(0.12);
    safe(() => G.actors.remove(ACTOR_ID));
    await r.sleep(1.2);
    return 'fired';
  },
});

/* ---------------------------------------------------------------- 14. lunge */
const LUNGE_DOORS = {
  corr_main: ['o_bay_a', 'o_bay_b', 'o_bay_c', 'd_rel', 'd_store_n', 'd_bath', 'd_kitchen', 'd_room8', 'd_day_n', 'o_hall_service'],
  corr_south: ['d_day_s', 'd_sluice', 'd_store_s', 'o_south_service'],
  corr_west: ['o_west_south'],
};
def({
  id: 'lunge', tier: 3, nights: [2, 3, 4, 5], where: 'passing right by a dark doorway',
  fits(v, o) {
    if (gideonOnWard()) return null;
    const list = LUNGE_DOORS[v.room];
    if (!list && !o.force) return null;
    const f = fwdOf(v.yaw);
    for (const id of (list || [...LUNGE_DOORS.corr_main, ...LUNGE_DOORS.corr_south])) {
      const dd = DOORS.find((d) => d.id === id);
      if (!dd) continue;
      if (dd.kind !== 'open') { const d = doorObj(id); if (!d || !(d.amount > 0.75)) continue; }
      const dx = dd.x - v.pos.x, dz = dd.z - v.pos.z;
      const along = dx * f.x + dz * f.z, lat = Math.abs(dx * f.z - dz * f.x);
      if (!o.force && (Math.abs(along) > 1.3 || lat < 0.6 || lat > 2.4)) continue;
      const ins = doorBeyond(dd, v.pos.x, v.pos.z, 0.7);
      const room = roomAt(ins.x, ins.z);
      if (!room || room === v.room || NO_SCARE_ROOMS.has(room)) continue;
      if (!o.force && lightAt(ins.x, ins.z) > 0.3) continue;
      if (!clear(v.pos.x, v.pos.z, ins.x, ins.z)) continue;
      return { x: ins.x, z: ins.z, door: dd };
    }
    return null;
  },
  async run(r, plan) {
    const p = P();
    // Where he ends: ~0.8 m from your eye, so head and shoulders fill the frame (closer, and the face is just a pale
    // blur past the edges of the screen). The light that shows him comes from low and to one side (a torch-under-the-
    // chin light), never from the camera: from the camera every surface is equally lit and the face goes flat.
    const END = 0.78;
    const dirV = new THREE.Vector3();
    const toward = () => dirV.set(plan.x - p.eye.x, 0, plan.z - p.eye.z).normalize();
    const lightPos = (out) => {
      const f = toward();
      return out.set(p.eye.x + f.x * (END - 0.32) + f.z * 0.32, 0.95, p.eye.z + f.z * (END - 0.32) - f.x * 0.32);
    };
    // parked where it will shine, with nothing in it yet (the light pool needs a moment to hand it over)
    const lt = r.light(lightPos(new THREE.Vector3()), { color: 0xcfdcff, intensity: 0, distance: 1.9 });
    await r.sleep(0.2);
    const a = spawnFigure(r, plan.x, plan.z, yawTo(plan.x, plan.z, p.pos.x, p.pos.z), { glint: 3.4, anim: 'reach' });
    if (!a) return 'aborted';
    r.fired();
    // no prompts or reticle text on top of his face while it plays
    const couldInteract = p.canInteract;
    p.canInteract = false;
    r.undo(() => { if (p.canInteract === false) p.canInteract = couldInteract !== false; });
    safe(() => { a.lookAt('player'); a.headRoll = 0.32 * (r.rng() < 0.5 ? -1 : 1); });   // the head cocked to one side
    const headY = Math.max(1.55, figureHeadY(a) - 0.02);
    const head = new THREE.Vector3(plan.x, headY, plan.z);
    safe(() => p.lookAt(head, 0.09));           // you flinch toward it
    snd('scare_scream', { volume: 1.35 });
    // the hit is noise, shake and a short glitch — the picture stays readable so you SEE him (no white-out)
    redFlash(0.16);
    fx.glitch = Math.max(fx.glitch || 0, reduce() ? 0.08 : 0.3);
    shake(0.55, 0.55);
    buzz([160, 40, 220]);
    addDread(0.6);
    // he closes the distance in a tenth of a second
    const sx = plan.x, sz = plan.z;
    let t = 0;
    await r.until(() => {
      t += G.dt;
      const k = clamp01(t / 0.11);
      const f = toward();
      const ex = p.eye.x + f.x * END, ez = p.eye.z + f.z * END;
      const x = lerp(sx, ex, k), z = lerp(sz, ez, k);
      safe(() => a.place({ x, z }, { yaw: yawTo(x, z, p.pos.x, p.pos.z) }));
      lightPos(lt.pos);
      lt.intensity = 0.55 * k;
      return k >= 1;
    }, 0.5);
    fx.glitch = 0;
    kick(0.06, 0.4);
    // face to face for a long half second: he stays in your face (you cannot back out of it)
    t = 0;
    await r.until(() => {
      t += G.dt;
      const f = toward();
      const x = p.eye.x + f.x * END, z = p.eye.z + f.z * END;
      safe(() => a.place({ x, z }, { yaw: yawTo(x, z, p.pos.x, p.pos.z) }));
      lightPos(lt.pos);
      lt.intensity = 0.55 * (0.85 + 0.15 * Math.sin(t * 47));   // the light shakes a little
      return t > 0.55;
    }, 1.2);
    // and the cut: a burst of glitch and flash, and he is gone
    fx.glitch = Math.max(fx.glitch || 0, reduce() ? 0.1 : 0.5);
    flash(0.28);
    redFlash(0.3);
    shake(0.35, 0.3);
    safe(() => G.actors.remove(ACTOR_ID));
    lt.intensity = 0;
    p.canInteract = couldInteract !== false;
    snd('heartbeat', { volume: 1.0, delay: 0.25 });
    snd('heartbeat', { volume: 0.85, delay: 0.75 });
    snd('gasp', { volume: 0.7, delay: 0.15 });
    await r.sleep(0.25);
    fx.glitch = 0;
    await r.sleep(1.4);
    return 'fired';
  },
});

/* ---------------------------------------------------------------- 15. sheet_sits */
function findSheet() {
  const scene = G.scene, l = L();
  if (!scene) return null;
  let found = null;
  if (l && l.props) for (const g of l.props.values()) {
    if (found || !g || !g.userData || g.userData.type !== 'sheet_body' || !g.parent) continue;
    const w = g.getWorldPosition(new THREE.Vector3());
    if (roomAt(w.x, w.z) === 'mortuary') found = { group: g, pos: w };
  }
  if (!found) scene.traverse((o) => {
    if (found || !o.isObject3D) return;
    const t = o.userData && (o.userData.type || o.userData.propType);
    if (t === 'sheet_body' && o.visible !== false) {
      const w = o.getWorldPosition(new THREE.Vector3());
      if (roomAt(w.x, w.z) === 'mortuary') found = { group: o, pos: w };
    }
  });
  return found;
}
let sheetMesh = null;
function sittingSheet(sheetGroup) {
  if (sheetMesh) return sheetMesh;
  // the sheet's own cloth material, so the figure under it is the same cloth
  let m = null;
  sheetGroup.traverse((o) => { if (!m && o.isMesh && o.material && !Array.isArray(o.material)) m = o.material; });
  m = m || new THREE.MeshLambertMaterial({ color: 0xd9dcd4 });
  const prof = [[0, 0.98], [0.06, 0.975], [0.1, 0.95], [0.12, 0.9], [0.115, 0.83], [0.095, 0.77], [0.12, 0.73], [0.22, 0.69],
    [0.25, 0.62], [0.24, 0.45], [0.25, 0.25], [0.3, 0.08], [0.36, 0.0]].map(([x, y]) => new THREE.Vector2(x, y));
  const geo = new THREE.LatheGeometry(prof, 14);
  geo.scale(1, 1, 0.72);
  sheetMesh = new THREE.Mesh(geo, m);
  sheetMesh.castShadow = false;
  sheetMesh.name = 'scare_sheet_sit';
  return sheetMesh;
}
def({
  id: 'sheet_sits', tier: 3, nights: [2, 3, 4, 5], where: 'the mortuary, back to the sheeted body',
  fits(v, o) {
    if (v.room !== 'mortuary' && !o.force) return null;
    const s = findSheet();
    if (!s) return null;
    if (!o.force && (dist2(v.pos.x, v.pos.z, s.pos.x, s.pos.z) < 1.8 || flatAngle(v, s.pos.x, s.pos.z) < 1.7)) return null;
    return s;
  },
  async run(r, { group, pos }) {
    const p = P();
    const mesh = sittingSheet(group);
    // head end is local +Z of the prop
    const hd = new THREE.Vector3(0, 0, 0.45).applyQuaternion(group.getWorldQuaternion(new THREE.Quaternion()));
    const box = new THREE.Box3().setFromObject(group);
    const mid = box.getCenter(new THREE.Vector3());
    mesh.position.set(mid.x + hd.x, box.max.y - 0.12, mid.z + hd.z);
    mesh.rotation.set(0, yawTo(mesh.position.x, mesh.position.z, p.pos.x, p.pos.z), 0);
    mesh.scale.set(1, 1, 1);
    G.scene.add(mesh);
    // the body is not lying there any more while it sits (it is back when you look again)
    const wasVis = group.visible;
    group.visible = false;
    r.undo(() => { mesh.removeFromParent(); group.visible = wasVis; });
    snd('cloth', { pos: mesh.position.clone().setY(1.2), volume: 0.35 });
    const seen = await r.until(() => aimAngle(mesh.position.x, mesh.position.y + 0.6, mesh.position.z) < 0.35, 15);
    if (!seen) return 'aborted';
    r.fired();
    snd('stinger_hard', { volume: 0.9 });
    kick(0.06, 0.4);
    shake(0.25, 0.4);
    buzz([80, 30, 100]);
    addDread(0.5);
    await r.sleep(1.1);
    safe(() => fixtureApi.flickerRoom('mortuary', 0.35, reduce() ? 0.35 : 1));
    await r.sleep(0.15);
    await blink(r, 0.16, 12, () => { mesh.removeFromParent(); group.visible = wasVis; snd('cloth', { pos: pos.clone().setY(1.1), volume: 0.5 }); });
    await r.sleep(1.0);
    return 'fired';
  },
});

/* ---------------------------------------------------------------- 16. grab */
def({
  id: 'grab', tier: 3, nights: [3, 4, 5], where: 'standing by an empty bed',
  fits(v, o) {
    if (!v.local) return null;
    for (const n of [1, 2, 3, 4, 5, 6]) {
      const b = BEDS[n];
      if (patientInBed(n)) continue;
      // nearest point of the bed's footprint (0.95 x 2.1, head north) to the player
      const cx = clamp(v.pos.x, b.x - 0.48, b.x + 0.48), cz = clamp(v.pos.z, b.z - 1.05, b.z + 1.05);
      const d = dist2(v.pos.x, v.pos.z, cx, cz);
      if (!o.force && (d < 0.45 || d > 1.35)) continue;
      if (!o.force && v.room !== b.room) continue;
      return { n, edge: { x: cx, z: cz }, b };
    }
    return null;
  },
  async run(r, { edge, b }) {
    const p = P();
    const hand = PARTS.hand, leg = PARTS.leg, grip = PARTS.handGrip || { x: 0.065, z: 0.125 };
    if (!hand) return 'aborted';
    // toward the bed (flat); your foot has stepped toward it — that ankle is the one the hand takes
    const d0 = Math.hypot(edge.x - p.pos.x, edge.z - p.pos.z) || 1;
    const fx0 = (edge.x - p.pos.x) / d0, fz0 = (edge.z - p.pos.z) / d0;
    const reach = clamp(d0 - 0.12, 0.3, 0.55);
    const ankle = { x: p.pos.x + fx0 * reach, z: p.pos.z + fz0 * reach };
    // it comes from under the bed at a slant (from along the bed), so the arm crosses the picture instead of pointing
    // straight away from the camera (end-on it is just a thin stick)
    const inBed = (x, z) => Math.abs(x - b.x) < 0.42 && Math.abs(z - b.z) < 1.0;
    let start = null;
    for (const side of (r.rng() < 0.5 ? [1, -1] : [-1, 1])) {
      const sx = edge.x + fx0 * 0.4 + fz0 * 0.5 * side, sz = edge.z + fz0 * 0.4 - fx0 * 0.5 * side;
      if (inBed(sx, sz)) { start = { x: sx, z: sz }; break; }
    }
    if (!start) start = { x: edge.x + fx0 * 0.4, z: edge.z + fz0 * 0.4 };                             // under the bed
    const yaw = Math.atan2(ankle.x - start.x, ankle.z - start.z);                                     // +Z toward the ankle
    // the hand's origin when its fingers are round the ankle (the grip point is off to its +X side)
    const S = hand.scale.x, c = Math.cos(yaw), s = Math.sin(yaw);
    const held = { x: ankle.x - (grip.x * c + grip.z * s) * S, z: ankle.z - (grip.z * c - grip.x * s) * S };
    const from = { x: start.x + (held.x - ankle.x), z: start.z + (held.z - ankle.z) };
    const HY0 = 0.1;                                                                                  // ankle height
    const hide = () => { hand.position.set(0, HIDE_Y, 0); if (leg) leg.g.visible = false; };
    r.undo(hide);
    const speedMul = p.speedMul, canRun = p.canRun;
    r.undo(() => { p.speedMul = speedMul; p.canRun = canRun; });
    // the leg: hip just behind and under the camera, down to the ankle; the clog pointing at the bed
    const placeLeg = () => {
      if (!leg) return;
      const hip = _v.set(p.pos.x - fx0 * 0.08, 0.95, p.pos.z - fz0 * 0.08);
      const ank = _v2.set(ankle.x, HY0 + 0.02, ankle.z);
      const dir = _v3.subVectors(hip, ank);
      const len = dir.length();
      leg.shin.position.addVectors(hip, ank).multiplyScalar(0.5);
      leg.shin.scale.set(1, len, 1);
      leg.shin.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      leg.foot.position.set(ankle.x + fx0 * 0.07, 0.04, ankle.z + fz0 * 0.07);
      leg.foot.rotation.set(0, Math.atan2(fx0, fz0), 0);
      leg.g.visible = true;
    };
    // in the dark with no torch, a faint cold light at floor level so the hand is seen at all
    const lt = (!p.torchLit && lightAt(ankle.x, ankle.z) < 0.3) ? r.light(new THREE.Vector3(ankle.x + fx0 * 0.4, 0.45, ankle.z + fz0 * 0.4), { color: 0xcad8ff, intensity: 0, distance: 1.8 }) : null;
    await r.sleep(0.15);
    r.fired();
    hand.rotation.set(0, yaw, 0);
    placeLeg();
    let t = 0;
    snd('grab', { pos: new THREE.Vector3(ankle.x, 0.2, ankle.z), volume: 1.4 });
    snd('stinger_hard', { volume: 0.85 });
    if (lt) lt.intensity = 0.7;
    // the camera is yanked down — not straight down (that is just floor in the torch hotspot): about -1 rad toward
    // the bed (the least that still shows your own ankle), so the hand comes out from under the bed and takes the
    // ankle below the middle of the picture, at the near edge of the torch pool
    const look = new THREE.Vector3(p.eye.x + fx0, p.eye.y - Math.tan(0.97), p.eye.z + fz0);
    safe(() => p.lookAt(look, 0.1));
    await r.until(() => {
      t += G.dt;
      const k = clamp01(t / 0.12);
      const e = 1 - (1 - k) * (1 - k);
      hand.position.set(lerp(from.x, held.x, e), HY0, lerp(from.z, held.z, e));
      return k >= 1;
    }, 0.4);
    // held: you cannot move
    p.speedMul = 0; p.canRun = false;
    kick(-0.04, 0.35);                          // a jolt downward, as if the leg was pulled
    shake(0.35, 0.6);
    buzz([120, 40, 120, 40, 160]);
    addDread(0.55);
    for (const dly of [0.0, 0.33, 0.62, 0.9]) snd('heartbeat', { volume: 1.0, delay: dly });
    // the grip tightens and tugs toward the bed
    t = 0;
    await r.until(() => {
      t += G.dt;
      const tug = Math.max(0, Math.sin(t * 9)) * 0.012;
      hand.position.set(held.x - fx0 * tug, HY0 + Math.sin(t * 40) * 0.003, held.z - fz0 * tug);
      hand.rotation.z = Math.sin(t * 31) * 0.03;
      return t > 1.0;
    }, 1.6);
    p.speedMul = speedMul; p.canRun = canRun;
    // and lets go: back under the bed
    snd('cloth', { pos: new THREE.Vector3(edge.x, 0.2, edge.z), volume: 0.6 });
    if (leg) leg.g.visible = false;
    t = 0;
    await r.until(() => {
      t += G.dt;
      const k = clamp01(t / 0.22);
      hand.position.set(lerp(held.x, from.x, k), HY0, lerp(held.z, from.z, k));
      return k >= 1;
    }, 0.6);
    hide();
    if (lt) lt.intensity = 0;
    await r.sleep(1.2);
    return 'fired';
  },
});

/* ---------------------------------------------------------------- 17. ceiling_drop */
def({
  id: 'ceiling_drop', tier: 1, nights: [1, 2, 3, 4, 5], where: 'walking, open floor ahead',
  fits(v, o) {
    if (!v.local) return null;
    if (!o.force && v.speed < 0.9) return null;
    if (!v.room || NO_SCARE_ROOMS.has(v.room) || v.room === 'lift_lobby') return null;
    const f = fwdOf(v.yaw);
    if (PARTS.tile && PARTS.tile.position.y > HIDE_Y + 1) return null;      // one hole a night is plenty
    // it takes ~0.75 s to fall: aim far enough ahead that it lands in view, a step or two in front of you
    // (not under a light fitting, inside this room, nothing in the way)
    const want = clamp(2.0 + v.speed * 0.9, 2.6, 4.2);
    for (const ahead of [want, want + 0.5, want - 0.4, want + 1.0, want - 0.8]) {
      if (ahead < 2.0) continue;
      const x = v.pos.x + f.x * ahead, z = v.pos.z + f.z * ahead;
      if (roomAt(x, z) !== v.room) continue;
      if (!clear(v.pos.x, v.pos.z, x + f.x * 0.5, z + f.z * 0.5)) continue;
      let ok = true;
      for (const [dx, dz] of [[0.55, 0], [-0.55, 0], [0, 0.55], [0, -0.55]]) if (!clear(x, z, x + dx, z + dz)) { ok = false; break; }
      if (!ok) continue;
      for (const fx2 of fixtureApi.fixtures) if (fx2 && fx2.pos.y > 2.2 && dist2(fx2.pos.x, fx2.pos.z, x, z) < 0.95) { ok = false; break; }
      if (ok) return { x, z };
    }
    return null;
  },
  async run(r, { x, z }) {
    const tile = PARTS.tile, hole = PARTS.hole;
    if (!tile || !hole) return 'aborted';
    const cy = CEIL - 0.015;
    const yaw = Math.round(Math.random() * 4) * (PI / 2);
    hole.position.set(x, cy + 0.006, z);
    hole.rotation.set(PI / 2, 0, yaw);
    tile.position.set(x, cy - 0.012, z);
    tile.rotation.set(0, yaw, 0);
    r.fired();
    snd('scrape', { pos: new THREE.Vector3(x, 2.7, z), volume: 0.35 });
    burst(PARTS.dust, x, cy - 0.04, z, 14, { speed: 0.4, up: -0.3, life: 1.4, spread: 2.5 });
    let t = 0, vy = 0;
    const tumbleX = (Math.random() - 0.5) * 2.4, tumbleZ = (Math.random() - 0.5) * 2.4;
    await r.until(() => {
      const dt = G.dt;
      t += dt; vy -= 9.8 * dt;
      tile.position.y = Math.max(0.012, tile.position.y + vy * dt);
      tile.rotation.x = tumbleX * t * 0.5; tile.rotation.z = tumbleZ * t * 0.5;
      return tile.position.y <= 0.012;
    }, 2);
    tile.rotation.set(0, yaw + 0.3, 0);
    tile.position.y = 0.012;
    snd('tile_smash', { pos: new THREE.Vector3(x, 0.1, z), volume: 1.6 });
    burst(PARTS.dust, x, 0.06, z, 46, { speed: 1.6, up: 0.4, life: 1.8, spread: 1 });
    shake(0.16, 0.3);
    kick(-0.03, 0.3);
    buzz([40, 20, 50]);
    addDread(0.25);
    await r.sleep(0.6);
    burst(PARTS.dust, x, cy - 0.05, z, 8, { speed: 0.25, up: -0.4, life: 1.6, spread: 2 });
    // the tile stays on the floor and the hole in the ceiling until the night ends
    r.leftover(() => { tile.position.set(0, HIDE_Y, 0); hole.position.set(0, HIDE_Y, 0); }, null, 0);
    await r.sleep(1.0);
    return 'fired';
  },
});

/* ---------------------------------------------------------------- 18. pa_scream */
def({
  id: 'pa_scream', tier: 2, nights: [2, 3, 4, 5], where: 'anywhere on the ward under the PA',
  anywhere: true,                 // fits in every ward room: weighted down in pick(), one a night
  fits(v, o) {
    if (!v.room || /^b_|mortuary/.test(v.room) || NO_SCARE_ROOMS.has(v.room)) return null;
    if (!o.force && L() && L().zoneContains && L().zoneContains('r9_bubble', v.pos.x, v.pos.z)) return null;
    return {};
  },
  async run(r) {
    r.fired();
    snd('pa_chime', { volume: 0.75 });
    await r.sleep(1.4);
    snd('pa_open', { volume: 0.8 });
    const br = safe(() => audio.loop('breath_dread', { volume: 0.55, bubble: true, rate: 0.85 }), null);
    r.undo(() => { if (br) safe(() => br.stop(0.1)); });
    addDread(0.15);
    await r.sleep(2.3);
    if (br) safe(() => br.stop(0.05));
    snd('pa_scream', { volume: 1.5 });
    const h = G.hud;
    if (h && h.subtitle) safe(() => h.subtitle('PA', 'BIRD\u2014', { seconds: 1.4 }));
    shake(0.22, 0.35);
    buzz([90, 40, 90]);
    addDread(0.35);
    await r.sleep(1.8);
    return 'fired';
  },
});

/* ---------------------------------------------------------------- 19–21. handprint_glass, ceiling_drip, bed_stain (blood.js) */
for (const d of safe(() => bloodScares({ P, aimAngle, flatAngle, glassCentre, doorObj, doorNormal, clear, lightAt, roomAt, snd, shake, kick, buzz, addDread, patientInBed, NO_SCARE_ROOMS, GLASS_DOORS, safe }), [])) def(d);

const BY_ID = new Map(DEFS.map((d) => [d.id, d]));

/* ================================================================== the director */

export function initScares() {
  if (scares) return scares;
  if (typeof location !== 'undefined' && /[?&]noscares\b/.test(location.search)) return null;    // debug: the game without the director

  const S = {
    night: 0, budget: 0, fired: 0, tried: new Set(), firedIds: new Set(), lastFireT: -1e9, gap: FIRST_AT, nightT: 0,
    open: true, running: null, evalT: 0, lineUntil: -1e9, lastNightIds: [], prevNightIds: [], firstNightDone: false, rng: makeRng((Date.now() ^ 0x5ca7e) >>> 0),
    leftovers: [], log: [], blocked: null, scope: createScope(), duoOff: null,
    roll: 0, bonus: 0, mode: 'normal',
  };
  // dgit.scares.v1 = { last: ids of the last night played, prev: the night before } (prev added later; old saves lack it)
  try {
    const st = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    if (st && Array.isArray(st.last)) S.lastNightIds = st.last.filter((id) => BY_ID.has(id));
    if (st && Array.isArray(st.prev)) S.prevNightIds = st.prev.filter((id) => BY_ID.has(id));
  } catch (e) { /* no storage */ }
  const curMode = () => { const m = G.settings && G.settings.jumpscares; return m === 'off' || m === 'more' ? m : 'normal'; };
  S.mode = curMode();

  initParts();

  /* ---- what the HUD says: the 5-second quiet after any line ---- */
  const wrapHud = () => {
    const h = G.hud;
    if (!h || h.__scaresWrapped) return;
    h.__scaresWrapped = true;
    const note = (secs) => { S.lineUntil = Math.max(S.lineUntil, G.time + (+secs > 0 ? +secs : 4)); };
    for (const k of ['subtitle', 'thought', 'titleCard']) {
      const raw = h[k];
      if (typeof raw !== 'function') continue;
      h[k] = function (...a) {
        try {
          if (k === 'subtitle') note(a[2] && a[2].seconds);
          else if (k === 'thought') note(a[1] && a[1].seconds);
          else note((a[0] && a[0].seconds) || 3);
        } catch (e) { /* never break the HUD */ }
        return raw.apply(this, a);
      };
    }
  };
  wrapHud();

  /* ---- the doors you walk through (door_slam) ---- */
  events.on('room', (e) => {
    if (!e || !e.id || !e.prev) return;
    const d = DOORS.find((dd) => dd.kind !== 'open' && ((dd.a === e.id && dd.b === e.prev) || (dd.b === e.id && dd.a === e.prev)));
    if (!d) return;
    passed.push({ id: d.id, t: G.time });
    if (passed.length > 6) passed.shift();
  });

  /* ---- night lifecycle ---- */
  /** Tonight's budget for a mode. `roll` is the night's base roll (fixed at night:start, so flipping the setting back
   *  and forth cannot fish for a bigger number); without one, the middle of the range. */
  const budgetFor = (night, roll = null, mode = curMode()) => {
    const b = BUDGET[night] || BUDGET[1];
    let n = roll != null ? roll : Math.round((b[0] + b[1]) / 2);
    if (mode === 'more') n = Math.round(n * MORE_MUL);
    if (mode === 'off') n = 0;
    return n;
  };
  function newNight(night) {
    endNight(false);
    S.night = night;
    S.rng = makeRng(((Date.now() & 0xffffff) * 31 + night * 977) >>> 0);
    const b = BUDGET[night] || BUDGET[1];
    S.roll = S.rng.int(b[0], b[1]);
    S.mode = curMode();
    // 03:07: one extra on the first night played this session — whatever the mode is now, if it is ever turned on
    S.bonus = !S.firstNightDone && G.legacy && G.legacy.threeAm ? 1 : 0;
    // co-op (CONTRACT5): one more a night with three or four on the ward (fixed at night start: nobody joins mid-night)
    S.wardBonus = wardSize() >= 3 ? 1 : 0;
    S.budget = budgetFor(night, S.roll, S.mode);
    if (S.budget > 0) S.budget += S.bonus + S.wardBonus;
    S.firstNightDone = true;
    S.fired = 0; S.tried.clear(); S.firedIds.clear();
    S.nightT = 0; S.lastFireT = -1e9; S.gap = FIRST_AT; S.open = true; S.evalT = 0;
    passed.length = 0; trail.length = 0;
  }
  function endNight(remember = true) {
    cancelRunning();
    for (const lo of S.leftovers.splice(0)) safe(lo.atEnd || lo.fn);
    if (remember && S.firedIds.size) {
      S.prevNightIds = S.lastNightIds;
      S.lastNightIds = [...S.firedIds];
      S.firedIds.clear();                 // remembered once (night:stop and the menu can both end the same night)
      try { localStorage.setItem(STORE_KEY, JSON.stringify({ last: S.lastNightIds, prev: S.prevNightIds })); } catch (e) { /* no storage */ }
    }
  }
  events.on('night:start', (e) => newNight((e && e.night) || G.night || 1));
  events.on('night:stop', () => endNight(true));
  events.on('state', (e) => { if (e && e.state === 'menu') endNight(true); });

  /* ---- Settings → Jumpscares changed mid-night (pause menu): tonight follows the new mode at once ---- */
  events.on('settings', () => {
    const mode = curMode();
    if (mode === S.mode) return;
    const was = S.mode;
    S.mode = mode;
    if (!S.night) return;                                  // no night yet: newNight() reads the mode
    if (mode === 'off') return;                            // update() stops at once; the budget is kept for 'on' again
    let nb = budgetFor(S.night, S.roll, mode);
    if (nb > 0) nb += S.bonus + (S.wardBonus || 0);
    const grew = nb > S.budget;
    S.budget = Math.max(S.fired, nb);
    if (mode === 'more') S.gap = Math.min(S.gap, gapNext());   // shorter gaps from now on
    // turned on (or up) mid-night: the next one comes soon, but not the moment the menu closes
    if (grew || was === 'off') S.lastFireT = Math.max(S.lastFireT, S.nightT - S.gap + 20);
  });

  /* ---- the run context ---- */
  function cancelRunning() {
    const run = S.running;
    if (!run) return;
    S.running = null;
    run.scope.cancel();
    for (const fn of run.undos.splice(0).reverse()) safe(fn);
    if (run.settle) run.settle('aborted');
  }
  function makeRun(d, plan, seed, witness) {
    const scope = S.scope.child();
    const run = {
      id: d.id, def: d, plan, seed, witness, scope, undos: [], didFire: false, t0: G.time,
      rng: makeRng(seed >>> 0),
    };
    const r = {
      id: d.id, rng: run.rng,
      sleep: (s) => scope.sleep(s),
      until: (fn, t) => scope.until(() => { try { return fn(); } catch (e) { return true; } }, t),
      after: (s, fn) => scope.after(s, fn),
      every: (s, fn) => scope.every(s, fn),
      on: (name, fn) => scope.on(name, fn),
      undo: (fn) => { run.undos.push(fn); },
      /** A long scare (the footsteps): it stops whenever the story needs the moment back, even after its payoff. */
      interruptible: () => { run.interruptible = true; },
      /** A word for the debug log about how it played out (e.g. 'turns=2'). */
      note: (text) => { if (run.rec) run.rec.note = String(text); },
      fired: () => {
        if (run.didFire) return;
        run.didFire = true;
        if (run.counts) { S.fired++; S.firedIds.add(d.id); S.lastFireT = S.nightT; S.gap = gapNext(); }
        events.emit('scare', { id: d.id, tier: d.tier, night: S.night, witness });
      },
      /** Something that stays after the scare (a dead tube, a parked chair): undone by `test` + `minAge`, or at night end. */
      leftover: (fn, test, minAge = 0, atEnd = null) => { S.leftovers.push({ fn, test, t: G.time, minAge, atEnd }); },
      /** A temporary light from the shared pool (removed with the scare). */
      light: (pos, { color = 0xdfe8ff, intensity = 0, distance = 3 } = {}) => {
        const f = fixtureApi.addFixture({ pos, color, intensity: Math.max(0.0005, intensity), distance, room: roomAt(pos.x, pos.z), on: true, kind: 'led' });
        run.undos.push(() => fixtureApi.removeFixture(f));
        return f;
      },
    };
    run.r = r;
    return run;
  }
  function gapNext() {
    const mode = (G.settings && G.settings.jumpscares) || 'normal';
    const g = GAP[mode === 'more' ? 'more' : 'normal'];
    return S.rng.range(g[0], g[1]);
  }
  function start(d, plan, { seed = (Math.random() * 2 ** 31) | 0, witness = 'me', counts = true, forced = false } = {}) {
    cancelRunning();
    const run = makeRun(d, plan, seed, witness);
    run.counts = counts;
    run.forced = forced;
    S.running = run;
    S.tried.add(d.id);
    const rec = { id: d.id, night: S.night, t: +S.nightT.toFixed(1), clock: G.story && G.story.ctx && G.story.ctx.clockText ? safe(() => G.story.ctx.clockText(), null) : null, result: 'running', witness };
    run.rec = rec;
    S.log.push(rec);
    if (S.log.length > 60) S.log.shift();
    return new Promise((resolve) => {
      // settles once: when the scare finishes, or when it is cancelled (a cancelled scope never resumes the script)
      run.settle = (res) => {
        if (run.settled) return;
        run.settled = true;
        rec.result = run.didFire ? 'fired' : res;
        if (!run.didFire && counts) S.lastFireT = Math.max(S.lastFireT, S.nightT - S.gap + 12);   // a fizzled try: wait 12 s
        resolve(rec.result);
      };
      (async () => {
        let res = 'aborted';
        try { res = await d.run(run.r, plan); } catch (err) { console.error('[scares] ' + d.id + ' failed', err); res = 'aborted'; }
        if (S.running !== run) return;
        S.running = null;
        for (const fn of run.undos.splice(0).reverse()) safe(fn);
        run.settle(res);
      })();
    });
  }

  /* ---- gating ---- */
  function storyMarks() { const st = G.story; return st && st.debugState ? safe(() => st.debugState().marks, []) : []; }
  function blockedWhy() {
    const p = P(), st = G.story, h = G.hud;
    if (G.state !== 'playing') return 'state';
    if (!st || !st.running || !st.ctx) return 'story';
    if (st.ctx.skipping) return 'skipping';
    if (!S.open) return 'window';
    if (!p || p.frozen || p.seated || p.hidden || p.fallen || p.walking) return 'player';
    if (p.speedMul < 0.9 || p.canInteract === false) return 'escort';
    if (h && ((h.isModalOpen && h.isModalOpen()) || h.noteOpen || h.terminalOpen || h.clippingOpen)) return 'modal';
    if (G.time < S.lineUntil + LINE_QUIET) return 'line';
    if ((fx.fade || 0) > 0.05) return 'fade';
    if (st.ctx.lights && st.ctx.lights.mode === 'day') return 'day';
    if (G.actors && G.actors.chaser && G.actors.chaser()) return 'chase';
    if (NO_SCARE_ROOMS.has(p.room)) return 'room9';
    if (L() && L().zoneContains && L().zoneContains('airlock', p.pos.x, p.pos.z)) return 'room9';
    if (S.night === 5) {
      const m = storyMarks();
      if (m.some((x) => /n5:(walk|inside|chase)|find/i.test(x))) return 'n5';
    }
    const v = localView();
    if (storyActorNear(v, 7)) return 'company';
    return null;
  }

  /** strict 2: not in the last two nights, and at most one "fits anywhere" scare a night (and not in the first 20 s
   *  it could fire); 1: not last night; 0: any. */
  function candidates(view, ceiling, strict, waited = 1e9) {
    const out = [];
    // an "anywhere" one waits 20 s past due, so the ones that need a place get their chance as the player moves on
    const anyDone = strict >= 2 && (waited < 20 || [...S.firedIds].some((id) => BY_ID.get(id) && BY_ID.get(id).anywhere));
    for (const d of DEFS) {
      if (d.tier > ceiling || !d.nights.includes(S.night) || S.tried.has(d.id)) continue;
      if (strict >= 1 && S.lastNightIds.includes(d.id)) continue;
      if (strict >= 2 && (S.prevNightIds.includes(d.id) || (d.anywhere && anyDone))) continue;
      const plan = safe(() => d.fits(view, {}), null);
      if (plan) out.push({ d, plan });
    }
    return out;
  }
  function pick(list) {
    if (!list.length) return null;
    // later in the night the heavier ones are a little likelier; the ones that fit almost anywhere (the PA, a tube
    // popping) are in nearly every list, so they are weighted down or they would turn up every night
    const w = list.map((c) => (1 + (c.d.tier - 1) * 0.35 * S.fired) * (c.d.anywhere ? 0.4 : 1));
    let sum = w.reduce((a, b) => a + b, 0), x = S.rng() * sum;
    for (let i = 0; i < list.length; i++) { x -= w[i]; if (x <= 0) return list[i]; }
    return list[list.length - 1];
  }

  function tryFire() {
    const nightCeil = (BUDGET[S.night] || BUDGET[1])[2];
    const ceiling = S.fired === 0 ? Math.max(1, nightCeil - 1) : nightCeil;   // the first of a night is a step lighter
    const net = G.net;
    const duo = !!(net && net.duo);
    if (duo && !net.isHost) return;                                         // the guest only plays what it is sent
    const lv = localView();
    let witness = 'both';
    let view = lv;
    let peerView = null;
    if (duo) {
      // CONTRACT5: everyone ('both', the wire value kept) 40 % of the time, otherwise one player chosen uniformly —
      // me first, then the others in slot order (with one partner this is today's 50/50 me / peer, same rolls)
      const rvs = remoteViews();
      const roll = S.rng();
      if (rvs.length && roll >= 0.4) {
        const i = Math.min(rvs.length, Math.floor(S.rng() * (rvs.length + 1)));
        witness = i === 0 ? 'me' : 'peer';
        if (i > 0) peerView = rvs[i - 1];
      } else witness = 'both';
      if (witness === 'peer') view = peerView;
    }
    // fresh ones first; the rules relax only after a while with nothing fresh fitting (otherwise the scare that fits
    // anywhere would simply win whenever the player stands somewhere plain)
    const waited = S.nightT - Math.max(FIRST_AT, S.lastFireT + S.gap);
    let list = candidates(view, ceiling, 2, waited);
    if (!list.length && waited > 45) list = candidates(view, ceiling, 1);
    if (!list.length && waited > 90) list = candidates(view, ceiling, 0);
    const c = pick(list);
    if (!c) return;
    const seed = (S.rng() * 2 ** 31) | 0;
    if (duo) {
      const target = witness === 'both' ? 'both' : witness === 'me' ? (net.me && net.me.id) || 'host' : (peerView && peerView.id) || (net.peer && net.peer.id) || 'guest';
      if (witness !== 'me') safe(() => net.send('scare', { id: c.d.id, target, seed }));
      if (witness === 'peer') {
        // counts here, plays there
        S.tried.add(c.d.id); S.fired++; S.firedIds.add(c.d.id); S.lastFireT = S.nightT; S.gap = gapNext();
        S.log.push({ id: c.d.id, night: S.night, t: +S.nightT.toFixed(1), result: 'sent', witness: target });
        return;
      }
    }
    start(c.d, c.plan, { seed, witness: duo ? witness : 'solo' });
  }

  /* ---- duo: the guest plays what the host sends ---- */
  let netBound = null;
  function bindNet() {
    const net = G.net;
    if (!net || !net.on || netBound === net) return;
    netBound = net;
    safe(() => net.on('scare', (m) => {
      if (!m || typeof m.id !== 'string' || !BY_ID.has(m.id) || typeof m.target !== 'string') return;
      const me = (net.me && net.me.id) || '';
      if (m.target !== 'both' && m.target !== me) return;
      if (!net.isGuest || S.running) return;
      const d = BY_ID.get(m.id);
      const seed = (m.seed | 0) >>> 0;
      // re-check locally for up to 4 s (positions differ a little between the two machines)
      const sc = S.scope.child();
      sc.until(() => !blockedWhy() && safe(() => d.fits(localView(), {}), null), 4).then((plan) => {
        sc.cancel();
        if (plan && !S.running) start(d, plan, { seed, witness: m.target, counts: false });
      });
    }));
  }

  /* ---- per frame ---- */
  function update(dt) {
    if (!(dt > 0)) return;
    updateParticles(dt);
    decayFx(dt);
    wrapHud();
    bindNet();
    const p = P();
    if (p) {
      trailT -= dt;
      if (trailT <= 0) {
        trailT = 0.1;
        const last = trail[trail.length - 1];
        if (!last || dist2(last.x, last.z, p.pos.x, p.pos.z) > 0.15) { trail.push({ x: p.pos.x, z: p.pos.z }); if (trail.length > 80) trail.shift(); }
      }
    }
    // leftovers that can now be put back
    for (let i = S.leftovers.length - 1; i >= 0; i--) {
      const lo = S.leftovers[i];
      if (!lo.test || G.time - lo.t < lo.minAge) continue;
      if (safe(lo.test, false)) { S.leftovers.splice(i, 1); safe(lo.fn); }
    }
    const st = G.story;
    if (!st || !st.running) return;
    if (G.state === 'playing' && !(st.ctx && st.ctx.skipping)) S.nightT += dt;

    const why = blockedWhy();
    S.blocked = why;
    // a scare still setting up gives way to the story (lines, cutscenes, the window closing)
    if (S.running) {
      const run = S.running;
      const hard = why === 'story' || why === 'skipping' || (why === 'state' && (G.state === 'menu' || G.state === 'ending'));
      // before its payoff (or while it is a long one, like the footsteps) a scare gives way to almost anything;
      // after the payoff a short scare plays out its last second unless the night itself went away
      const paused = why === 'state' && G.state === 'paused';
      const soft = !run.forced && why && why !== 'company' && !paused && (!run.didFire || run.interruptible);
      if (hard || soft) cancelRunning();
      return;
    }
    const mode = (G.settings && G.settings.jumpscares) || 'normal';
    if (mode === 'off' || why) return;
    if (S.fired >= S.budget) return;
    if (S.nightT < FIRST_AT || S.nightT - S.lastFireT < S.gap) return;
    S.evalT -= dt;
    if (S.evalT > 0) return;
    S.evalT = 0.25;
    tryFire();
  }

  scares = {
    update,
    get enabled() { return S.open; },
    set enabled(v) { S.open = !!v; },
    setWindow(open) { S.open = open !== false; if (!S.open && S.running && !S.running.didFire) cancelRunning(); },
    /** Alias of setWindow (nights/ending.js calls it by this name). */
    setOpen(open) { return scares.setWindow(open); },
    /** Force one now (debug / scripted). Ignores budget, gap and the quiet rules, but not the situation unless { force: true }. */
    fire(id, { target = 'solo', seed, force = true } = {}) {
      const d = BY_ID.get(id);
      if (!d) return Promise.resolve('unknown');
      const v = localView();
      if (!v) return Promise.resolve('nofit');
      const plan = safe(() => d.fits(v, {}), null) || (force ? safe(() => d.fits(v, { force: true }), null) : null);
      if (!plan) return Promise.resolve('nofit');
      if (G.net && G.net.duo && G.net.isHost && target !== 'solo' && target !== 'me') safe(() => G.net.send('scare', { id, target, seed: seed ?? 1 }));
      return start(d, plan, { seed: seed ?? ((Math.random() * 2 ** 31) | 0), witness: target, counts: false, forced: true });
    },
    get list() { return DEFS.map((d) => ({ id: d.id, tier: d.tier, nights: d.nights.slice(), where: d.where })); },
    budget(night = S.night) { return night === S.night && S.night ? S.budget : budgetFor(night, null); },
    cancel: cancelRunning,
    get log() { return S.log; },
    state() {
      return {
        night: S.night, budget: S.budget, fired: S.fired, tried: [...S.tried], firedIds: [...S.firedIds], lastNight: S.lastNightIds.slice(),
        nightT: +S.nightT.toFixed(1), next: +Math.max(0, Math.max(FIRST_AT, S.lastFireT + S.gap) - S.nightT).toFixed(1),
        open: S.open, blocked: S.blocked, running: S.running ? S.running.id : null, leftovers: S.leftovers.length,
        mode: (G.settings && G.settings.jumpscares) || 'normal', log: S.log.slice(-12),
        roll: S.roll, wardBonus: S.wardBonus || 0,
      };
    },
    /** For tests: which scares fit the local player right now (ignores budget / gap / quiet rules). */
    fitting() { const v = localView(); return v ? DEFS.filter((d) => safe(() => d.fits(v, {}), null)).map((d) => d.id) : []; },
  };
  G.scares = scares;
  return scares;
}
