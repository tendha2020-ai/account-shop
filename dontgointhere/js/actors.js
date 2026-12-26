// actors.js — NPC registry and brains for "Dont Go In There".
//
// An actor wraps a characters.js character and moves it through the ward: nav paths with smooth turning,
// corner braking, door handling, stride-synced gaits, footsteps, a pushed / pulled wheeled prop, a follow
// brain (Dani, Edie) and the chase brain of design spec E3 (Gideon).
//
// EXPORTS
//   initActors() → actors            (also sets G.actors)
//   CHASE                            the E3 numbers (defaults of startChase)
//
// actors
//   spawn(id, characterSpec | character, anchorOrPos) → actor      get(id)   remove(id)   all()   clear()
//   update(dt)                       once per frame, after player.update
//   chaser() → actor | null          the actor whose chase brain is running
//   threat() → { d, state } | null   can he see you, or is he after you: he pursues, or he is within 14 m with nothing between
//   threat(out) → { dir: 'left'|'right'|'behind'|'ahead'|null, strength 0..1, dist }   for hud.setThreat
//   occlusion = true                 skip posing / drawing actors that are wholly behind walls
//
// actor
//   id, character, pos (Vector3, feet), yaw, speed (current m/s), visible, moving, room
//   teleport(anchorOrVec3, yaw?)     place(anchorOrVec3, { yaw, y = 0 })      setVisible(bool)
//   goTo(anchorOrVec3, { speed = 1.25, anim = 'walk', run, openDoors = true, closeDoors = false, arriveYaw,
//                         stopDist = 0.05, backwards, unlock, waitForPlayer, teleportOnFail = true }) → Promise<bool>
//   followPath([vec3…], opts) → Promise<bool>      stop()
//   face(vec3 | yaw | 'player', seconds = 0.4) → Promise      lookAt(vec3 | Object3D | 'player' | null)
//   setAnim(name, opts)              say(text, opts) → Promise
//   attachProp(group, { offset: { x: 0, z: -0.9 }, sound: 'wheel_loaded'|'wheel_empty'|null, rot = 0 })   detachProp()
//   follow(target = 'player', { distance = 3.5, speed = 1.6, maxSpeed = speed, side = 0,
//                               haltWhenTargetHalts = true, waitBeyond = 6 }) → stop()
//   hum(on)                          keys = 'gideon' | 'dani' | null          limp = bool
//   distToPlayer()                   canSeePlayer(maxDist = 18, fov = 1.9)
//   onUpdate = null | (dt) => void   postPose = null | (character, dt, t) => void   (bone tweaks after the animation)
//   solid = true                     the player cannot walk through a standing actor; a pushed actor steps aside
//   farLight = false                 true → beyond ~10 m the actor (and the prop it pushes) carries the light of the
//                                    lamps it stands under (level.lightAt) as emissive, so it reads at 30–46 m (cast.js turns it on)
//   walkSpeed, walkAnim              per-actor defaults used by goTo when the call gives none (cast.js sets them)
//   -- chase brain (design spec E3) --
//   startChase({ speedFar = 2.6, speedNear = 3.4, nearDist = 8, searchSpeed = 2.2, catchDist = 1.0, loseTime = 4,
//                lookTime = 6, sightLit = 40, sightDark = 12, mercy = true, freeCatches = 0, fov, hearing = 0 })
//   stopChase()                      chaseState → 'idle' | 'pursue' | 'investigate' | 'sweep' | 'hold'
//   hold(anchor | null, { teleport = 'auto', awayFrom = [{x,z}…] })     release()
//   setRelentless(bool)              position always known, no mercy window (the 150 s cap)
//   flushPlayer()                    walk straight to the player's hide spot and open it (the PA call)
//   stagger(seconds = 4)             he loses his grip and stands bent for a while (after the free catch)
//
// EVENTS
//   'step'         { who: actorId, run, pos }
//   'actor:arrive' { id, at }
//   'actor:blocked'{ id }                         the player has stood in the actor's way for a while
//   'chase'        { state: 'start' | 'pursue' | 'investigate' | 'sweep' | 'hold' | 'end', prev, by, legacy }
//   'caught'       { by, count, final, hidden, spot }
//
// Everything is driven from actors.update(dt): promises settle on game time, nothing uses setTimeout, and every
// use of G.level / G.player / G.nav / G.world is optional.

import { THREE, G, events, clamp, clamp01, lerp, damp, smoothstep, angleDelta, dampAngle } from './core.js';
import { makeCharacter } from './characters.js';
import { initPeople, stepContacts } from './people.js';
import * as audio from './audio.js';
import { ANCHORS } from './leveldata.js';

const PI = Math.PI, TAU = PI * 2;

/** The chase numbers of design spec E3. */
export const CHASE = {
  speedFar: 2.6,        // line of sight, beyond nearDist
  speedNear: 3.4,       // line of sight, within nearDist — he never runs
  nearDist: 8,
  searchSpeed: 2.2,     // investigate / sweep
  catchDist: 1.0,       // with line of sight
  loseTime: 4,          // seconds without line of sight before PURSUE becomes INVESTIGATE
  lookTime: 6,          // seconds spent looking round at the last known spot
  sightLit: 40, sightDark: 12,    // unlimited when the player's torch is on
  mercy: true, mercyDist: 3, mercyTime: 3, mercyEvery: 20, mercyFactor: 0.95,
  hideMemory: 2,        // he opens a hide spot only if he saw the player this recently before they went in
  freeCatches: 0,       // catches that resolve themselves (grab 1.5 s, then he staggers) before the final one
  grabTime: 1.5, staggerTime: 4,
  fov: 3.8,             // field of view (rad) while he is NOT pursuing; inside `sense` metres he notices anyway
  sense: 2.5,
  hearing: 0,           // > 0: a running player this close is heard (he investigates the spot)
  relentlessMax: 4.4, relentlessRamp: 0.05,   // after setRelentless(true) his speed climbs from speedNear to this
};

/** The ring he sweeps (anchor names, clockwise from the staff-room end of the hall). */
const RING = ['h0', 'h_kit', 'h_treat', 'h_day', 'h_a', 'h_b', 'h_rel', 'h_c', 'h_store', 'h_8', 'sl_n', 'sl_s',
  's_store', 's_slu', 's_day', 's_w', 'wl_s', 'wl_n'];
/** Nodes he may be sent to hold at (far from the player, out of sight). */
const HOLD_NODES = ['s_store', 's_slu', 's_day', 'sl_s', 'h_8', 'h_c', 'h_b', 'h_a', 'h_day', 'h0', 'wl_s', 'bayC', 'bayB', 'sto', 'day'];

const R_MOVE = 0.30;          // radius used against walls while walking (nav paths keep 0.34 clear)
const R_SOLID = 0.22;         // half-size of the box that keeps the player out of a standing actor
const MIN_SEP = 0.68;         // an actor never ends a step closer to the player than this
const EYE = 1.5;
const GAITS = { walk: 1, run: 1, creep: 1, push: 1, carry: 1, drag: 1 };
const YIELD_ANIMS = { idle: 1, still: 1, stand_stare: 1, wave: 1, beckon: 1, point: 1, head_tilt: 1, phone: 1, twitch: 1, reach: 1 };
const WHEEL_NOMINAL = 1.1;    // m/s at which the wheel loops squeak at their written period

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _q = new THREE.Quaternion(), _ax = new THREE.Vector3(1, 0, 0);
const _mv = { x: 0, z: 0, hit: false, hitBox: null };
const _pt = { x: 0, z: 0, yaw: undefined };
const warned = new Set();
function warnOnce(msg) { if (!warned.has(msg)) { warned.add(msg); console.warn('[actors] ' + msg); } }

const yawTo = (ax, az, bx, bz) => Math.atan2(-(bx - ax), -(bz - az));
const moveToward = (v, t, d) => (v < t ? Math.min(t, v + d) : Math.max(t, v - d));
/** Turn an actor toward a yaw at no more than `rate` rad/s, easing out at the end. Returns the error left. */
function turnToward(a, yaw, rate, dt) {
  const e = angleDelta(a.yaw, yaw), ae = Math.abs(e);
  const s = Math.min(ae, rate * dt * clamp(ae * 2 + 0.15, 0.15, 1));
  a.yaw += Math.sign(e) * s;
  return ae - s;
}

/* ------------------------------------------------------------------ world */

/** Anchor name | Vector3 | {x, z} | {pos} | Object3D → { x, z, yaw } (a shared object) or null. */
function resolvePoint(p, out = _pt) {
  out.yaw = undefined;
  if (p == null) return null;
  if (typeof p === 'string') {
    const la = G.level && G.level.anchors && G.level.anchors.get && G.level.anchors.get(p);
    if (la && la.pos) { out.x = la.pos.x; out.z = la.pos.z; out.yaw = la.yaw; return out; }
    const a = ANCHORS[p];
    if (a) { out.x = a.x; out.z = a.z; out.yaw = a.yaw; return out; }
    const other = registry && registry.get(p);
    if (other) { out.x = other.pos.x; out.z = other.pos.z; out.yaw = other.yaw; return out; }
    warnOnce('unknown anchor "' + p + '"');
    return null;
  }
  if (p.isObject3D) { p.getWorldPosition(_v2); out.x = _v2.x; out.z = _v2.z; return out; }
  if (p.pos && typeof p.pos.x === 'number') { out.x = p.pos.x; out.z = p.pos.z; out.yaw = p.yaw; return out; }
  if (typeof p.x === 'number' && typeof p.z === 'number') { out.x = p.x; out.z = p.z; out.yaw = typeof p.yaw === 'number' ? p.yaw : undefined; return out; }
  return null;
}

function sightClear(ax, az, bx, bz) {
  const w = G.world;
  return !w || !w.segmentClear || w.segmentClear(ax, az, bx, bz);
}
/** Only real walls occlude (doors may have glass in them, furniture is low). */
const wallsOnly = (b) => b.tag !== 'wall';
function wallClear(ax, az, bx, bz) {
  const w = G.world;
  return !w || !w.segmentClear || w.segmentClear(ax, az, bx, bz, { ignore: wallsOnly });
}
function lightAt(x, z) {
  const l = G.level;
  if (l && typeof l.lightAt === 'function') { const v = l.lightAt(x, z); if (typeof v === 'number' && v === v) return v; }
  return 1;
}
function navPath(ax, az, bx, bz, allowLocked) {
  const nav = G.nav;
  if (!nav || !nav.findPath) return [{ x: ax, z: az }, { x: bx, z: bz }];
  let p = null;
  try { p = nav.findPath({ x: ax, z: az }, { x: bx, z: bz }, { allowLocked: !!allowLocked }); } catch (err) { if (G.debug) console.warn('[actors] findPath', err); }
  return p && p.length >= 2 ? p : null;
}
function navLine(ax, az, bx, bz) {
  const nav = G.nav;
  if (!nav || !nav.clearLine) return !G.world || !G.world.segmentClear || G.world.segmentClear(ax, az, bx, bz, { sight: false, radius: 0.33 });
  return nav.clearLine({ x: ax, z: az }, { x: bx, z: bz });
}
function navFree(x, z, out) {
  const nav = G.nav;
  if (nav && nav.nearestFree) { const p = nav.nearestFree(x, z); if (p) { out.x = p.x; out.z = p.z; return true; } return false; }
  out.x = x; out.z = z;
  return true;
}
function spotFree(x, z, r = 0.33) {
  const w = G.world;
  return !w || !w.circleFree || w.circleFree(x, z, r);
}

/* ------------------------------------------------------------------ doors */

function resolveDoor(entry) {
  const o = entry.owner;
  if (o && typeof o.open === 'function') return o;
  const doors = G.level && G.level.doors;
  if (!doors || !doors.get) return null;
  if (o && o.id && doors.get(o.id)) return doors.get(o.id);
  const iid = entry.box && entry.box.interactId;
  if (typeof iid === 'string' && iid.startsWith('door:')) { const d = doors.get(iid.slice(5)); if (d) return d; }
  let best = null, bd = 1.3 * 1.3;
  for (const d of doors.values()) {
    if (!d || !d.pos) continue;
    const dd = (d.pos.x - entry.x) ** 2 + (d.pos.z - entry.z) ** 2;
    if (dd < bd) { bd = dd; best = d; }
  }
  return best;
}

/** The doors a path goes through, in walking order: [{ door, box, x, z, seg, state }]. */
function collectDoors(path) {
  const out = [];
  const nav = G.nav;
  if (nav && nav.doorsOnPath) {
    let list = null;
    try { list = nav.doorsOnPath(path); } catch (err) { list = null; }
    if (list) {
      for (const e of list) {
        const door = resolveDoor(e);
        // a door owns several boxes (the closed leaf, the swung-open leaf): only the doorway itself counts, once
        if (door && door.box && e.box && e.box !== door.box) continue;
        if (door && out.some((q) => q.door === door)) continue;
        out.push({ door, box: e.box || null, x: e.x, z: e.z, seg: e.index, state: 0, t: 0, wasLocked: false });
      }
    }
    return out;
  }
  const doors = G.level && G.level.doors;
  if (!doors || !doors.values) return out;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], ux = b.x - a.x, uz = b.z - a.z, l2 = ux * ux + uz * uz;
    const found = [];
    for (const d of doors.values()) {
      if (!d || !d.pos || out.some((e) => e.door === d)) continue;
      let t = l2 > 0 ? ((d.pos.x - a.x) * ux + (d.pos.z - a.z) * uz) / l2 : 0;
      t = clamp01(t);
      const px = a.x + ux * t, pz = a.z + uz * t;
      if ((px - d.pos.x) ** 2 + (pz - d.pos.z) ** 2 < 0.55 * 0.55) found.push({ door: d, box: null, x: px, z: pz, seg: i - 1, state: 0, t, wasLocked: false });
    }
    found.sort((p, q) => p.t - q.t);
    for (const e of found) { e.t = 0; out.push(e); }
  }
  return out;
}

function doorPassable(e) {
  const d = e.door;
  if (e.box && e.box.enabled === false) return !d || typeof d.amount !== 'number' || d.amount >= 0.55;
  if (!d) return !e.box || e.box.enabled === false;
  if (typeof d.amount === 'number') return d.amount >= 0.8 && !(e.box && e.box.enabled);
  return !!d.isOpen && !(e.box && e.box.enabled);
}

/* ---------------------------------------------------------------- trackers */

function makeTracker() {
  return { init: false, noise: false, x: 0, z: 0, vx: 0, vz: 0, speed: 0, moving: false, stillT: 0, moveT: 0, trail: [], head: 0, count: 0 };
}
const TRAIL_MAX = 72, TRAIL_STEP = 0.35;
function trackerReset(T, x, z) {
  T.init = true; T.x = x; T.z = z; T.vx = T.vz = 0; T.speed = 0; T.moving = false; T.stillT = 1; T.moveT = 0;
  T.count = 0; T.head = 0;
}
function trackerPush(T, x, z) {
  let p = T.trail[T.head];
  if (!p) p = T.trail[T.head] = { x: 0, z: 0 };
  p.x = x; p.z = z;
  T.head = (T.head + 1) % TRAIL_MAX;
  if (T.count < TRAIL_MAX) T.count++;
}
function trackerUpdate(T, x, z, dt) {
  if (!T.init) { trackerReset(T, x, z); trackerPush(T, x, z); return; }
  const dx = x - T.x, dz = z - T.z, d = Math.hypot(dx, dz);
  if (d > 4) { trackerReset(T, x, z); trackerPush(T, x, z); return; }      // teleported
  if (dt > 0) {
    const inst = d / dt;
    T.speed = damp(T.speed, inst, 14, dt);
    T.vx = damp(T.vx, dx / dt, 10, dt); T.vz = damp(T.vz, dz / dt, 10, dt);
    if (inst > 0.3) { T.moveT += dt; T.stillT = 0; if (T.moveT > 0.08) T.moving = true; }
    else { T.stillT += dt; T.moveT = 0; if (T.stillT > 0.14) T.moving = false; }
  }
  T.x = x; T.z = z;
  const li = (T.head - 1 + TRAIL_MAX) % TRAIL_MAX, l = T.trail[li];
  if (!T.count || (l.x - x) ** 2 + (l.z - z) ** 2 > TRAIL_STEP * TRAIL_STEP) trackerPush(T, x, z);
}
/** The point `dist` metres back along the tracked trail (out.dx/dz = direction of travel there). False if the trail is too short. */
function trailBehind(T, dist, out) {
  let px = T.x, pz = T.z, acc = 0;
  for (let n = 0; n < T.count; n++) {
    const p = T.trail[(T.head - 1 - n + TRAIL_MAX * 2) % TRAIL_MAX];
    const seg = Math.hypot(p.x - px, p.z - pz);
    if (acc + seg >= dist && seg > 1e-6) {
      const t = (dist - acc) / seg;
      out.x = px + (p.x - px) * t; out.z = pz + (p.z - pz) * t;
      out.dx = (px - p.x) / seg; out.dz = (pz - p.z) / seg;
      return true;
    }
    acc += seg; px = p.x; pz = p.z;
  }
  out.x = px; out.z = pz; out.dx = 0; out.dz = 0;
  return false;
}

/* --------------------------------------------------------------- the module */

let registry = null;          // Map id → actor (the live one, for resolvePoint)

/** Create the actor registry. Sets G.actors. */
export function initActors() {
  try { initPeople(); } catch (err) { console.warn('[people]', err); }      // the real bodies and their files (people.js)
  const list = [];
  let listCopy = null;
  const byId = new Map();
  registry = byId;
  let PT = makeTracker();                 // the player (duo: swapped for the partner's while a brain targets them)
  const LT = PT;                          // the local player's own tracker
  let now = 0;
  let playerHiddenWas = false;
  let cullT = 0, cullX = 0, cullZ = 0;
  const player = { x: 0, z: 0, yaw: 0, has: false, hidden: false, torch: false };
  const eyePoint = new THREE.Vector3();
  const tb = { x: 0, z: 0, dx: 0, dz: 0 };
  const tmp = { x: 0, z: 0 };

  function readPlayer(dt) {
    const p = G.player;
    player.has = !!(p && p.pos);
    if (!player.has) return;
    player.x = p.pos.x; player.z = p.pos.z; player.yaw = p.yaw || 0;
    player.hidden = !!p.hidden; player.torch = !!p.flashlight;
    trackerUpdate(PT, player.x, player.z, dt);
    PT.noise = !!(G.emotes && G.emotes.self && G.emotes.noise);
    if (G.view) G.view.eye(eyePoint, null);
    else if (G.camera && G.camera.isObject3D) G.camera.getWorldPosition(eyePoint);
    else eyePoint.set(player.x, (p.pos.y || 0) + 1.62, player.z);
    readRemote(dt);
  }

  /* ---- co-op (CONTRACT3 duo, CONTRACT5 ward of 2-4; js/remote.js): the other players as more targets. Solo:
     remotes stays empty, nothing below runs and every brain sees exactly the one player it always saw. ---- */
  const MAX_REMOTES = 3;
  const remotes = [];                     // the live remote targets this frame, slot order: { x, z, yaw, has, hidden, torch, id, T, hidWas }
  const remoteById = new Map();           // id → target (its tracker survives a frame without samples)
  const danger = { d: 0, state: null, on: false, at: -1 };      // threat(): asked by several in one step, worked out once
  const localP = { x: 0, z: 0, yaw: 0, has: false, hidden: false, torch: false };
  let targetRemote = null;                // the remote target a brain is running against right now (null = the local player)
  const realNow = () => performance.now() / 1000;
  const NPC_HZ = 10;
  let npcAcc = 0;
  const npcSent = new Set();
  const anyRemote = () => remotes.length > 0;
  function readRemote(dt) {
    const net = G.net;
    remotes.length = 0;
    const list = net && net.duo && Array.isArray(G.players) ? G.players : null;
    if (list) {
      for (let i = 0; i < list.length && remotes.length < MAX_REMOTES; i++) {
        const r = list[i];
        if (!r || r.local || !r.pos || !(r.age < 6)) continue;
        const id = r.id || (i === 1 && net.peer && net.peer.id) || ('peer' + i);
        let t = remoteById.get(id);
        if (!t) { t = { x: 0, z: 0, yaw: 0, has: true, hidden: false, torch: false, id, T: makeTracker(), hidWas: false, seen: 0 }; remoteById.set(id, t); }
        t.x = r.pos.x; t.z = r.pos.z; t.yaw = r.yaw || 0; t.hidden = !!r.hidden; t.torch = !!r.torch; t.has = true; t.seen = now;
        trackerUpdate(t.T, t.x, t.z, dt);
        t.T.noise = r.em > 0;
        remotes.push(t);
      }
    }
    // a target that has gone quiet (or left) loses its tracker history after a while
    if (remoteById.size > remotes.length) for (const [id, t] of remoteById) if (!remotes.includes(t)) { t.has = false; t.T.init = false; if (now - t.seen > 30) remoteById.delete(id); }
  }
  /** The remote target by id (`'remote'` = the first, for old callers), or null. */
  function remoteTarget(id) {
    if (!id || id === 'local') return null;
    if (id === 'remote') return remotes[0] || null;
    return remotes.find((t) => t.id === id) || null;
  }
  /** Run fn with `player` / PT pointing at a remote target (or at the local player when it is null / false). */
  function asTarget(tgt, fn) {
    if (tgt === true) tgt = remotes[0] || null;            // old callers: "the partner"
    if (!tgt || !tgt.has) return fn();
    localP.x = player.x; localP.z = player.z; localP.yaw = player.yaw; localP.has = player.has; localP.hidden = player.hidden; localP.torch = player.torch;
    player.x = tgt.x; player.z = tgt.z; player.yaw = tgt.yaw; player.has = true; player.hidden = tgt.hidden; player.torch = tgt.torch;
    const savePT = PT, saveT = targetRemote; PT = tgt.T; targetRemote = tgt;
    try { return fn(); } finally {
      player.x = localP.x; player.z = localP.z; player.yaw = localP.yaw; player.has = localP.has; player.hidden = localP.hidden; player.torch = localP.torch;
      PT = savePT; targetRemote = saveT;
    }
  }
  const distTo = (a, P) => Math.hypot(P.x - a.pos.x, P.z - a.pos.z);
  /**
   * Host chase: who he hunts among everyone — the nearest player he can see (2 m stickiness for the current one), a
   * flushed hiding place first, else whoever he last had. Returns the remote target, or null for the local player.
   */
  function pickChaseTarget(a, c) {
    if (!anyRemote() || !player.has) return null;
    if (c.flush && c.flush.who) {
      if (c.flush.who === 'local') return null;
      const f = remoteTarget(c.flush.who);
      if (f) { c.tgtId = f.id; return f; }
    }
    const curId = c.tgtId || 'local';
    const cands = [{ t: null, key: 'local', hidden: player.hidden, d: distTo(a, player) }];
    for (const t of remotes) cands.push({ t, key: t.id, hidden: t.hidden, d: distTo(a, t) });
    let cur = cands.find((q) => q.key === curId);
    if (!cur) cur = cands[0];
    let pick = cur;
    if (c.relentless) {
      let best = Infinity;
      for (const q of cands) { const sc = (q.hidden ? 1e9 : q.d) - (q === cur ? 1.5 : 0); if (sc < best) { best = sc; pick = q; } }
    } else {
      let near = null;
      for (const q of cands) {
        q.sees = !q.hidden && (q.t ? asTarget(q.t, () => chaseSees(a, c, false)) : chaseSees(a, c, false));
        if (q.sees && (!near || q.d < near.d)) near = q;
      }
      if (near) pick = cur.sees && !(near.d < cur.d - 2) ? cur : near;
    }
    if (pick.key !== curId) { c.tgtId = pick.key; c.m = null; c.repathT = 0; }
    else if (!c.tgtId) c.tgtId = pick.key;
    return pick.t;
  }
  /** Follow / lead: the nearest player (a remote one only when clearly nearer). Returns the remote target or null. */
  function nearestTarget(a) {
    if (!anyRemote() || !player.has) return null;
    let best = null, bd = distTo(a, player) - 0.3;
    for (const t of remotes) { const d = distTo(a, t); if (d < bd) { bd = d; best = t; } }
    return best;
  }
  /** "Wait for them": the one furthest behind — leaving out anyone more than 25 m away (clearly elsewhere). */
  function farthest(x, z) {
    if (!anyRemote() || !player.has) return null;
    const all = [player, ...remotes];
    let far = null, fd = -1, near = null, nd = Infinity;
    for (const q of all) {
      const d = Math.hypot(q.x - x, q.z - z);
      if (d < nd) { nd = d; near = q; }
      if (d <= 25 && d > fd) { fd = d; far = q; }
    }
    return far || near;
  }
  /** CONTRACT5 §4: a script's free catches are pooled for the ward — f + (size − 2) with 2+ players; 0 stays 0. */
  function wardFree(f) {
    if (!(f > 0) || !anyRemote()) return f;
    const net = G.net;
    const size = Math.max(2, (net && Number.isFinite(net.size) && net.size) || (1 + remotes.length));
    return f + Math.max(0, size - 2);
  }
  /** Guest: is this actor's body driven by the host's messages right now? */
  function netDriving(a) {
    const net = G.net;
    if (!net || !net.isGuest) return false;
    if (a._netBlock && realNow() < a._netBlock) return false;
    if (a._net && realNow() - a._net.at < 1.5) return true;
    return !!a._chase;                    // the guest's own chase brain never runs in duo: the host decides
  }
  function stepNet(a, dt) {
    const n = a._net;
    a._activeMove = null;
    if (a._move) finishMove(a, false);
    if (!n || realNow() - n.at > 1.5) { a.speed = moveToward(a.speed, 0, 6 * dt); return; }
    // ease toward the host's latest sample (10 Hz) — a jump means a teleport
    const dx = n.x - a.pos.x, dz = n.z - a.pos.z, d = Math.hypot(dx, dz);
    if (d > 4) { a.pos.x = n.x; a.pos.z = n.z; a.speed = 0; }
    else {
      const k = Math.min(1, dt * 9);
      a.pos.x += dx * k; a.pos.z += dz * k;
      a.speed = damp(a.speed, Math.min(5, d * 9), 8, dt);
    }
    a.yaw += angleDelta(a.yaw, n.yaw) * Math.min(1, dt * 10);
    const ch = a.character;
    const gait = GAITS[n.anim] ? n.anim : null;
    if (gait && a.speed > 0.1) ch.setAnim(gait, { speed: Math.max(0.25, a.speed) / ((ch.strideSpeed && ch.strideSpeed[gait]) || 1.25), fade: 0.25 });
    else if (!gait && n.anim && ch.anim !== n.anim) ch.setAnim(n.anim, { fade: 0.3 });
    else if (gait && a.speed <= 0.1 && ch.anim !== 'idle') ch.setAnim('idle', { fade: 0.3 });
    a._animHold = 0.2;                    // the update's own gait logic stays out of it
    const pursue = n.state === 'pursue';
    if (a._humOn !== pursue) a.hum(pursue);
    const off = n.state === 'stagger';      // (the state carries no time: this screen counts for itself, as the host does)
    a._offT = off ? (a._offT || 0) + dt : 0;
    a.stoop = off ? (a._offT < 1.7 ? 0.10 : a._offT < CHASE.staggerTime - 0.5 ? 0.40 : 0) : 0; a._headUp = off;
    if (n.state !== a._netState) {
      const prev = a._netState || 'idle';
      a._netState = n.state;
      if (n.state && n.state !== 'end') events.emit('chase', { state: n.state, prev, by: a.id, net: true });
    }
  }
  /** Host: the chaser's body to the guest, 10 Hz (only while a chase brain runs; one last 'end' after it stops). */
  function netBroadcast(dt) {
    const net = G.net;
    npcAcc += dt;
    if (npcAcc < 1 / NPC_HZ) return;
    npcAcc %= 1 / NPC_HZ;
    for (const a of list) {
      if (a._chase && a.netDriven !== false) {
        const c = a._chase;
        const st = c.state === 'hold' && c.staggerT > 0 && c.grabT <= 0 ? 'stagger' : c.state;
        net.send('npc', { id: a.id, x: +a.pos.x.toFixed(3), z: +a.pos.z.toFixed(3), yaw: +a.yaw.toFixed(3), anim: a.character.anim, state: st });
        npcSent.add(a.id);
      } else if (npcSent.has(a.id)) {
        npcSent.delete(a.id);
        net.send('npc', { id: a.id, x: +a.pos.x.toFixed(3), z: +a.pos.z.toFixed(3), yaw: +a.yaw.toFixed(3), anim: a.character.anim, state: 'end' });
      }
    }
    for (const id of [...npcSent]) if (!byId.has(id)) npcSent.delete(id);
  }

  /** Can the player's camera plausibly see the point (in front, not behind a wall, within fog range)? */
  function playerSees(x, z, maxDist = 42) {
    if (!player.has) return false;
    if (G.view && G.view.away && G.view.cameraSees && G.view.cameraSees(_v3.set(x, 1.2, z), maxDist)) return true;      // (the camera is not in your head: its picture counts, too)
    const cx = eyePoint.x, cz = eyePoint.z;
    const dx = x - cx, dz = z - cz, d = Math.hypot(dx, dz);
    if (d > maxDist) return false;
    if (d > 1.2) {
      let yaw = player.yaw;
      if (G.camera && G.camera.isObject3D) { (G.view ? G.view.eye(null, _v2) : G.camera.getWorldDirection(_v2)); yaw = Math.atan2(-_v2.x, -_v2.z); }
      if (Math.abs(angleDelta(yaw, Math.atan2(-dx, -dz))) > 1.15) return false;
    }
    return wallClear(cx, cz, x, z);
  }

  /* ============================================================ movement */

  function makeMove(a, path, o) {
    const cum = new Array(path.length);
    cum[0] = 0;
    for (let i = 1; i < path.length; i++) cum[i] = cum[i - 1] + Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z);
    return {
      path, cum, i: 1, o,
      doors: o.openDoors === false ? [] : collectDoors(path),
      best: Infinity, bestT: 0, repaths: 0, ghost: !!o.ghost, intent: 0,
      blockedT: 0, blockedSaid: 0, sideT: 0, failT: -1,
      resolve: null, done: false, paused: false, arriving: false, past: 0, heldT: 0,
    };
  }

  function finishMove(a, ok) {
    const m = a._move;
    if (!m) return;
    a._move = null;
    m.done = true;
    if (m.resolve) m.resolve(ok);
  }

  function setGait(a, m, v) {
    const ch = a.character;
    const o = m.o;
    let gait = o.anim || (a._prop ? (o.backwards ? 'drag' : 'push') : (o.backwards ? 'drag' : a.walkAnim || 'walk'));
    if (!GAITS[gait]) gait = 'walk';
    const ss = ch.strideSpeed ? (ch.strideSpeed[gait] || 1.25) : 1.25;
    const stretch = a.stride > 0 ? a.stride : 1;
    ch.setAnim(gait, { speed: (v / (ss * stretch)) * a._warp, fade: o.fade ?? 0.3 });
    a._gait = gait;
  }

  /**
   * Walk the move record one frame. vmax = speed limit this frame. Returns 'moving' | 'waiting' | 'arrived' | 'failed'.
   */
  function advance(a, m, dt, vmax) {
    const path = m.path, last = path.length - 1, o = m.o;
    let x = a.pos.x, z = a.pos.z;
    if (m.failT >= 0) { a.speed = moveToward(a.speed, 0, 6 * dt); m.failT += dt; return 'failed'; }

    // which segment are we on
    while (m.i < last) {
      const A = path[m.i - 1], B = path[m.i];
      const sx = B.x - A.x, sz = B.z - A.z, l2 = sx * sx + sz * sz;
      const t = l2 > 1e-8 ? ((x - A.x) * sx + (z - A.z) * sz) / l2 : 1;
      if (t >= 1 || (B.x - x) ** 2 + (B.z - z) ** 2 < 0.14 * 0.14) m.i++; else break;
    }
    const T = path[m.i];
    const d0 = Math.hypot(T.x - x, T.z - z);
    const rem = d0 + (m.cum[last] - m.cum[m.i]);
    const stopDist = o.stopDist ?? 0.05;

    if (rem <= stopDist + 0.02) { a.speed = moveToward(a.speed, 0, 6 * dt); return 'arrived'; }

    // carrot: `look` metres ahead along the path, so corners are rounded instead of pivoted on
    const look = clamp(a.speed * 0.3 + 0.22, 0.25, 0.6);
    let cx = T.x, cz = T.z;
    if (d0 < look && m.i < last) {
      let need = look - d0, k = m.i;
      while (k < last && need > 0) {
        const A = path[k], B = path[k + 1], sl = Math.hypot(B.x - A.x, B.z - A.z);
        if (sl >= need) { cx = A.x + (B.x - A.x) * need / sl; cz = A.z + (B.z - A.z) * need / sl; need = 0; } else { need -= sl; cx = B.x; cz = B.z; k++; }
      }
    }
    const travelYaw = Math.hypot(cx - x, cz - z) > 1e-4 ? yawTo(x, z, cx, cz) : (o.backwards ? a.yaw + PI : a.yaw);
    const faceYaw = o.backwards ? travelYaw + PI : travelYaw;
    const err = angleDelta(a.yaw, faceYaw);

    let vT = vmax;
    let waiting = false;
    let steer = true;

    // slow into corners
    if (m.i < last) {
      const N = path[m.i + 1];
      const turn = Math.abs(angleDelta(yawTo(x, z, T.x, T.z), yawTo(T.x, T.z, N.x, N.z)));
      if (turn > 0.3) {
        const cs = clamp(1 - turn / 2.6, 0.36, 1) * vmax, brake = vmax * 0.45 + 0.3;
        if (d0 < brake) vT = Math.min(vT, lerp(cs, vmax, d0 / brake));
      }
    }
    // ease to a stop at the end (not when the end of the path is somebody we are walking down)
    if (!o.noBrake) vT = Math.min(vT, Math.sqrt(2 * 2.6 * Math.max(0, rem - stopDist)) + 0.12);

    // doors (with a trolley in front of him he stops that much further back)
    const reach = a._prop && !o.backwards ? Math.max(0, -a._prop.off.z) + a._prop.half : 0;
    for (let n = 0; n < m.doors.length; n++) {
      const e = m.doors[n];
      if (e.state >= 5) continue;
      const dd = Math.hypot(e.x - x, e.z - z);
      if (e.state === 0) {
        if (m.i - 1 > e.seg + 1) { e.state = 5; continue; }                 // already behind us
        if (doorPassable(e)) { if (dd < 0.5) e.state = 3; else if (dd > 2.2 + reach) break; continue; }
        if (dd > 2.2 + reach) break;                                         // not there yet (doors are in order)
        const gap = dd - 0.92 - reach;                                       // stand this far from the leaf
        vT = Math.min(vT, Math.sqrt(2 * 3.2 * Math.max(0, gap)));
        if (gap < 0.06 && a.speed < 0.12) {
          const d = e.door;
          if (!d) { e.state = 3; break; }
          if (d.locked) {
            if (!o.unlock) { m.failT = Math.max(m.failT, 0); waiting = true; vT = 0; break; }
            e.wasLocked = true;
            try { d.setLocked && d.setLocked(false); } catch (err2) { /* ignore */ }
            sound(a, a.keys === 'dani' ? 'keys_dani' : 'keys_gideon', 0.9);
            e.t = -0.7;                                                      // the key takes a moment
          } else e.t = 0;
          e.state = 1;
          a.character.setAnim('reach', { fade: 0.18 });
          a._animHold = 0.5;
        }
        break;
      }
      if (e.state === 1) {                                                   // hand on the door
        vT = 0; waiting = true;
        e.t += dt;
        if (e.t >= 0.22) {
          try { e.door.open && e.door.open(a.id, { speed: o.doorSpeed }); } catch (err2) { if (G.debug) console.warn(err2); }
          e.state = 2; e.t = 0;
        }
        break;
      }
      if (e.state === 2) {                                                   // waiting for the swing
        e.t += dt;
        if (doorPassable(e) || e.t > 2.6) { e.state = 3; e.t = 0; } else { vT = 0; waiting = true; }
        break;
      }
      if (e.state === 3) {                                                   // going through
        const pastSeg = m.i - 1 > e.seg;
        if (dd > (a._prop && !o.backwards ? 1.9 : 1.15) && (pastSeg || dd > 2.4 || beyond(path, e, x, z))) {
          if ((o.closeDoors || e.wasLocked) && e.door && e.door.close) { e.state = 4; e.t = 0; } else e.state = 5;
        }
        continue;
      }
      if (e.state === 4) {                                                   // stop, turn, pull it shut
        vT = 0; waiting = true; steer = false;
        if (a.speed < 0.1) {
          e.t += dt;
          if (!a._prop && !o.backwards && e.t < 0.45) {
            turnToward(a, yawTo(x, z, e.x, e.z), 5.5, dt);
          }
          if (e.t >= 0.45 && e.t - dt < 0.45) {
            try { e.door.close(a.id, {}); } catch (err2) { if (G.debug) console.warn(err2); }
          }
          if (e.t >= 1.0) {
            if (e.wasLocked) { try { e.door.setLocked && e.door.setLocked(true); } catch (err2) { /* ignore */ } sound(a, a.keys === 'dani' ? 'keys_dani' : 'keys_gideon', 0.9); }
            e.state = 5;
          }
        }
        break;
      }
    }

    // wait for the player we are leading
    if (o.waitForPlayer > 0 && player.has) {
      const W8 = (anyRemote() && farthest(x, z)) || player;     // co-op: wait for the one furthest behind
      const dp = Math.hypot(W8.x - x, W8.z - z);
      if (m.paused ? dp > o.waitForPlayer * 0.7 : dp > o.waitForPlayer) {
        if (!m.paused) { m.paused = true; a._lookSaved = a._lookMode; a.lookAt('player'); }
        vT = 0; waiting = true;
        if (a.speed < 0.1) turnToward(a, yawTo(x, z, W8.x, W8.z), 2.6, dt);
      } else if (m.paused) { m.paused = false; a.lookAt(a._lookSaved === 'player' ? 'player' : null); }
    }

    // the player in the way
    if (player.has && !player.hidden && !o.ignorePlayer && !m.past) {
      const px = player.x - x, pz = player.z - z, dp = Math.hypot(px, pz);
      if (dp < 1.9) {
        const mvYaw = travelYaw;
        const ahead = dp > 1e-4 ? (-Math.sin(mvYaw) * px - Math.cos(mvYaw) * pz) / dp : 1;
        const lateral = dp * Math.sqrt(Math.max(0, 1 - ahead * ahead));
        if (ahead > 0.3 && lateral < (m.sideT > 0 ? 0.6 : 0.78)) {
          vT = Math.min(vT, Math.max(0, dp - 1.0) * 2.4);
          if (dp < 1.15) {
            waiting = true;
            m.blockedT += dt; m.heldT += dt;
            if (m.blockedT > 0.9 && m.sideT <= 0) trySidestep(a, m, mvYaw);
            if (m.blockedT > 2.5 && now - m.blockedSaid > 4) { m.blockedSaid = now; events.emit('actor:blocked', { id: a.id }); }
          }
        } else m.blockedT = Math.max(0, m.blockedT - dt);
      } else m.blockedT = 0;
    }
    if (m.sideT > 0) m.sideT -= dt;

    // turn, then walk the way we face
    const pushing = a._prop ? 0.62 : 1;
    const maxW = lerp(6.5, 3.3, clamp01(a.speed / 2.4)) * pushing;
    const w = clamp(err * 7, -maxW, maxW) * dt;
    if (steer) a.yaw += Math.abs(w) > Math.abs(err) ? err : w;
    const align = clamp01((1.3 - Math.abs(err)) / 0.9);
    vT *= align;

    a.speed = moveToward(a.speed, Math.max(0, vT), (vT > a.speed ? (o.accel ?? 3.2) : 6) * dt);
    let v = a.speed * a._warp;
    if (v > 1e-4) {
      let mx, mz;
      if (m.i === last && d0 < 0.32) {                                       // final approach: straight onto the mark
        const step = Math.min(Math.max(v, 0.25) * dt, Math.max(0, d0 - stopDist * 0.5));
        mx = (T.x - x) / (d0 || 1) * step; mz = (T.z - z) / (d0 || 1) * step;
      } else {
        const my = o.backwards ? a.yaw + PI : a.yaw;
        mx = -Math.sin(my) * v * dt; mz = -Math.cos(my) * v * dt;
      }
      const w0 = G.world;
      if (w0 && w0.moveCircle && !m.ghost) { w0.moveCircle(x, z, mx, mz, R_MOVE, _mv); x = _mv.x; z = _mv.z; } else { x += mx; z += mz; }
      // never into the player
      if (player.has && !player.hidden && !m.past) {
        const px = x - player.x, pz = z - player.z, dp = Math.hypot(px, pz);
        const sep = o.ignorePlayer ? 0.5 : MIN_SEP;
        if (dp < sep && dp > 1e-4) {
          const ox = player.x + px / dp * sep, oz = player.z + pz / dp * sep;
          if (spotFree(ox, oz, R_MOVE - 0.02)) { x = ox; z = oz; } else { x = a.pos.x; z = a.pos.z; }
        }
      }
      a.pos.x = x; a.pos.z = z;
    }

    // progress watchdog
    if (waiting || vT < 0.2) m.bestT = 0;
    else if (rem < m.best - 0.04) { m.best = rem; m.bestT = 0; }
    else {
      m.bestT += dt;
      if (m.bestT > 1.3) { m.bestT = 0; m.best = Infinity; m.repaths++; return 'stuck'; }
    }
    return waiting && a.speed < 0.06 ? 'waiting' : 'moving';
  }

  /** Has the actor passed the door point, measured along the path direction there? */
  function beyond(path, e, x, z) {
    const A = path[Math.min(e.seg, path.length - 2)], B = path[Math.min(e.seg + 1, path.length - 1)];
    const ux = B.x - A.x, uz = B.z - A.z, l = Math.hypot(ux, uz) || 1;
    return ((x - e.x) * ux + (z - e.z) * uz) / l > 1.0;
  }

  function trySidestep(a, m, mvYaw) {
    m.sideT = 1.2;
    const rx = Math.cos(mvYaw), rz = -Math.sin(mvYaw);                         // right of travel
    const fx = -Math.sin(mvYaw), fz = -Math.cos(mvYaw);
    for (let n = 0; n < 4; n++) {
      const s = (n & 1 ? -1 : 1) * (n < 2 ? 0.95 : 1.25);
      const sx = player.x + rx * s + fx * 0.1, sz = player.z + rz * s + fz * 0.1;
      if (!spotFree(sx, sz, 0.34)) continue;
      if (!navLine(a.pos.x, a.pos.z, sx, sz)) continue;
      const ex = sx + fx * 0.9, ez = sz + fz * 0.9;
      if (!spotFree(ex, ez, 0.34) || !navLine(sx, sz, ex, ez)) continue;
      const rest = navPath(ex, ez, m.path[m.path.length - 1].x, m.path[m.path.length - 1].z, m.o.unlock);
      if (!rest) continue;
      const np = [{ x: a.pos.x, z: a.pos.z }, { x: sx, z: sz }, ...rest];
      replacePath(a, m, np);
      m.sideT = 3;
      m.blockedT = 0;
      return true;
    }
    return false;
  }

  function replacePath(a, m, path) {
    const nm = makeMove(a, path, m.o);
    m.path = nm.path; m.cum = nm.cum; m.i = 1; m.doors = nm.doors; m.best = Infinity; m.bestT = 0;
  }

  /** You stand on the very place he is going to. */
  function taken(m) {
    const e = m.path[m.path.length - 1];
    return player.has && !player.hidden && !m.o.ignorePlayer && Math.hypot(e.x - player.x, e.z - player.z) < MIN_SEP + 0.1;
  }
  /** Then next to you will do: in the same room, and out of the swing of its doors (one may be about to shut behind him). */
  function nearEnough(a, m) {
    const e = m.path[m.path.length - 1], L = G.level, x = a.pos.x, z = a.pos.z;
    if (!(m.heldT > 0.6 || m.past) || a._prop || !taken(m) || Math.hypot(e.x - x, e.z - z) > 1.8 || !L || !L.doors || L.roomAt(x, z) !== L.roomAt(e.x, e.z)) return false;
    for (const d of L.doors.values()) if (d.pos && Math.hypot(d.pos.x - x, d.pos.z - z) < 1.1) return false;
    return true;
  }

  /** You stand (or dance) in the only way there is, and have for three seconds: he squeezes past you, as close to a wall as it takes. (He used to wait until the story put him at his goal, in plain view.) */
  function squeeze(a, m, dt) {
    if (m.past) {
      a._ghostT = Math.max(a._ghostT, 0.3); m.past += dt;
      if (Math.hypot(a.pos.x - player.x, a.pos.z - player.z) > 1.35 || m.past > 6) { m.past = 0; m.ghost = m.was; }
      return;
    }
    if (a.speed > 0.4 && !taken(m)) m.heldT = 0;                              // (heldT: all of it, whatever steps aside were tried and led nowhere; round a goal you stand on he would circle for ever)
    if (m.heldT < 3.5) return;
    const at = m.path[m.path.length - 1], T = m.path[m.i] || at, yaw = yawTo(a.pos.x, a.pos.z, T.x, T.z), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    for (const s of [0.6, -0.6, 0.45, -0.45, 0.3, -0.3, 0]) {
      const x = player.x + rx * s, z = player.z + rz * s, rest = spotFree(x, z, 0.2) && (!G.world || !G.world.segmentClear || G.world.segmentClear(a.pos.x, a.pos.z, x, z, { sight: false, radius: 0.15 })) ? navPath(x, z, at.x, at.z, m.o.unlock) : null;
      if (rest) { replacePath(a, m, [{ x: a.pos.x, z: a.pos.z }, { x, z }, ...rest]); break; }
    }
    m.was = m.ghost; m.ghost = true; m.past = 1e-3; m.blockedT = m.heldT = 0;
  }

  /** Common driver for goTo / followPath. */
  function stepScripted(a, dt) {
    const m = a._move;
    const o = m.o;
    squeeze(a, m, dt);
    const vmax = o.speed;
    let r = advance(a, m, dt, vmax);
    if (r !== 'arrived' && nearEnough(a, m)) { const h = { x: a.pos.x, z: a.pos.z }; replacePath(a, m, [h, h]); r = 'arrived'; }
    if (r === 'arrived') {
      const dest = m.path[m.path.length - 1];
      if (o.arriveYaw != null && !m.arriving) {
        m.arriving = true;
        a._face = { yaw: o.arriveYaw, rate: 5.5, resolve: null, t: 0, max: 1.2 };
      }
      if (m.arriving && a._face) return;                                     // turning onto the mark
      a.speed = 0;
      events.emit('actor:arrive', { id: a.id, at: o.name || { x: dest.x, z: dest.z } });
      finishMove(a, true);
      return;
    }
    if (r === 'stuck') {
      const dest = m.path[m.path.length - 1];
      if (m.repaths > 2) { m.ghost = true; return; }
      const np = navPath(a.pos.x, a.pos.z, dest.x, dest.z, o.unlock);
      if (np) replacePath(a, m, np); else m.failT = Math.max(m.failT, 0);
      return;
    }
    if (r === 'failed') {
      // design rule: if an NPC path fails, teleport the NPC to its destination while off-screen
      const dest = m.path[m.path.length - 1];
      if (o.teleportOnFail === false) { finishMove(a, false); return; }
      const seen = playerSees(a.pos.x, a.pos.z) || playerSees(dest.x, dest.z);
      if (!seen || m.failT > 3) {
        if (!seen) {
          a.pos.x = dest.x; a.pos.z = dest.z; a.speed = 0;
          if (o.arriveYaw != null) a.yaw = o.arriveYaw;
          events.emit('actor:arrive', { id: a.id, at: o.name || { x: dest.x, z: dest.z } });
          finishMove(a, true);
        } else { m.ghost = true; m.failT = -1; for (const e of m.doors) if (e.state < 3) e.state = 3; }
      }
    }
  }

  /* ============================================================== actors */

  function sound(a, name, volume = 1, rate = 1) {
    if (!a.visible) return;
    try { audio.play(name, { pos: a.pos, volume, rate }); } catch (err) { /* silent */ }
  }

  function makeActor(id, character, at) {
    const pos = new THREE.Vector3();
    const a = {
      id, character, pos, yaw: 0, y: 0,
      speed: 0, visible: true, solid: true, moving: false,
      keys: null, limp: false, stride: 1, walkSpeed: 0, walkAnim: null, speaker: null,
      onUpdate: null, postPose: null, stoop: 0, farLight: false, farFrom: 9, farGain: 0.27, _far: null,
      _move: null, _face: null, _follow: null, _chase: null, _prop: null, _hum: null, _humOn: false,
      _lookMode: null, _lookSaved: null, _baseAnim: 'idle', _gait: null, _animHold: 0, _idleT: 0, _warp: 1,
      _stepIdx: null, _dragDone: false, _box: null, _ghostT: 0, _pushT: 0, _aside: null, _culled: false, _hiddenT: 0,
      _placed: false, _stoopNow: 0, _roll: 0, _nod: 0,
    };
    Object.defineProperty(a, 'chaseState', { get() { return a._chase ? a._chase.state : 'idle'; }, enumerable: true });
    Object.defineProperty(a, 'room', { get() { return G.level && G.level.roomAt ? G.level.roomAt(pos.x, pos.z) : null; } });
    character.group.rotation.order = 'YXZ';
    character.group.userData.actor = a;

    /** Put the actor at an anchor / point instantly (standing). Cancels a walk in progress. */
    a.teleport = (where, yaw) => {
      const p = resolvePoint(where);
      if (!p) return a;
      if (a._move) finishMove(a, false);
      a._face = null; a._aside = null;
      pos.set(p.x, 0, p.z); a.y = 0; a._placed = false;
      if (yaw != null) a.yaw = yaw; else if (p.yaw != null) a.yaw = p.yaw;
      a.speed = 0;
      if (where && where.isVector3 && where.y) a.y = where.y;
      syncGroup(a);
      return a;
    };
    /** Pose the actor on furniture: lying on a bed at y = 0.6, sitting at y = 0. Not solid, never steps aside. */
    a.place = (where, { yaw, y = 0 } = {}) => {
      const p = resolvePoint(where);
      if (!p) return a;
      if (a._move) finishMove(a, false);
      a._face = null; a._aside = null;
      pos.set(p.x, 0, p.z); a.y = y; a._placed = true;
      if (yaw != null) a.yaw = yaw; else if (p.yaw != null) a.yaw = p.yaw;
      a.speed = 0;
      syncGroup(a);
      return a;
    };
    a.setVisible = (b) => {
      a.visible = !!b;
      character.setVisible(a.visible && !a._culled);
      if (!a.visible) { stopLoops(a); }
      return a;
    };

    a.followPath = (points, opts = {}) => {
      const path = [{ x: pos.x, z: pos.z }];
      for (const p of points || []) { const r = resolvePoint(p, tmp); if (r) path.push({ x: r.x, z: r.z }); }
      return startMove(a, path, opts);
    };
    a.goTo = (where, opts = {}) => {
      const p = resolvePoint(where);
      if (!p) return Promise.resolve(false);
      const tx = p.x, tz = p.z;
      const o = { ...opts };
      if (typeof where === 'string') o.name = where;
      let path = navPath(pos.x, pos.z, tx, tz, o.unlock);
      if (!path) {
        if (o.teleportOnFail === false) return Promise.resolve(false);
        path = [{ x: pos.x, z: pos.z }, { x: tx, z: tz }];
        o._noPath = true;
      }
      return startMove(a, path, o);
    };
    a.stop = () => {
      if (a._move) finishMove(a, false);
      if (a._face) { const f = a._face; a._face = null; if (f.resolve) f.resolve(false); }
      a._aside = null;
      return a;
    };
    /** Turn on the spot toward a point, a yaw (radians) or 'player'. */
    a.face = (target, seconds = 0.4) => new Promise((resolve) => {
      let yaw;
      if (typeof target === 'number') yaw = target;
      else if (target === 'player') yaw = player.has ? yawTo(pos.x, pos.z, player.x, player.z) : a.yaw;
      else { const p = resolvePoint(target, tmp); yaw = p ? yawTo(pos.x, pos.z, p.x, p.z) : a.yaw; }
      if (a._face && a._face.resolve) a._face.resolve(false);
      if (!(seconds > 0)) { a.yaw = yaw; a._face = null; syncGroup(a); resolve(true); return; }
      const d = Math.abs(angleDelta(a.yaw, yaw));
      a._face = { yaw, rate: Math.max(1.2, d / seconds * 1.6), resolve, t: 0, max: seconds * 2.5 + 0.5 };
    });
    /** Head tracking: a point (copied), an Object3D (followed), 'player' (the camera) or null. */
    a.lookAt = (target) => {
      if (target === 'player') {
        a._lookMode = 'player';
        if (G.camera && G.camera.isObject3D) character.lookAt(G.view ? G.view.head : G.camera); else character.lookAt(eyePoint, { live: true });
      } else if (!target) { a._lookMode = null; character.lookAt(null); }
      else { a._lookMode = 'point'; character.lookAt(target); }
      return a;
    };
    a.setAnim = (name, opts) => {
      a._baseAnim = name;
      a._animHold = 0;
      a._gait = null;
      character.setAnim(name, opts);
      return a;
    };
    /** Subtitle + the recorded voice from where the actor stands. */
    a.say = (text, opts = {}) => {
      const who = a.speaker || a.id;
      try {
        if (G.story && typeof G.story.sayText === 'function') return Promise.resolve(G.story.sayText(who, text, { actor: a, ...opts }));
        const flat = opts.mode === 'pa' || opts.mode === 'phone';
        const v = G.voices ? G.voices.say(who, text, { mode: opts.mode, actorId: a.id, pos: flat ? undefined : character.headWorldPos(_v).clone() }) : null;
        if (G.hud && G.hud.subtitle) return Promise.resolve(G.hud.subtitle(who, text, opts.seconds || (v && v.d ? v.d + 0.35 : undefined)));
      } catch (err) { if (G.debug) console.warn('[actors] say', err); }
      return Promise.resolve(null);
    };

    /** A wheeled thing pushed ahead of the actor (offset.z < 0) — or trailing in front of his face when he walks backwards. */
    a.attachProp = (group, { offset = null, sound: snd = null, rot = 0 } = {}) => {
      if (!group) return a;
      if (a._prop) a.detachProp();
      const off = { x: (offset && offset.x) || 0, z: (offset && offset.z != null) ? offset.z : -0.9 };
      const parent0 = group.parent || null;
      if (G.scene && group.parent !== G.scene && G.scene.attach) {
        // out of its room / holder: room culling cannot hide it, and level.js drops its collider while it is "attached"
        if (group.parent) G.scene.attach(group); else G.scene.add(group);
      }
      const box = group.userData && (group.userData.box || group.userData.colliderBox);
      const col = group.userData && group.userData.collider;
      const P = { group, off, sound: snd, rot, yaw: a.yaw, loop: null, quiet: 0, parent0, box: box && typeof box === 'object' && 'enabled' in box ? box : null, boxWas: true, lx: 0, lz: 0, v: 0, first: true,
        half: col ? clamp(Math.min(col.w || 0.8, col.d || 0.8) / 2, 0.2, 0.6) : 0.4 };
      if (P.box) { P.boxWas = P.box.enabled; P.box.enabled = false; }
      a._prop = P;
      placeProp(a, 0);
      if (a.farLight) farCollect(group, farEnable(a));
      return a;
    };
    a.detachProp = () => {
      const P = a._prop;
      if (!P) return null;
      if (P.loop) { P.loop.stop(0.3); P.loop = null; }
      if (a._far) farRestore(a._far, P.group);
      if (P.parent0 && P.parent0 !== P.group.parent && P.parent0.attach) P.parent0.attach(P.group);   // back where level.js keeps it (collider returns)
      if (P.box) {
        const c = P.group.userData.collider, w = G.world;
        if (c && w && w.updateBox) {
          const s = Math.abs(Math.sin(P.group.rotation.y)), co = Math.abs(Math.cos(P.group.rotation.y));
          const hw = (c.w * co + c.d * s) / 2, hd = (c.w * s + c.d * co) / 2;
          P.group.getWorldPosition(_v);
          w.updateBox(P.box, { minX: _v.x - hw, maxX: _v.x + hw, minZ: _v.z - hd, maxZ: _v.z + hd });
        }
        P.box.enabled = P.boxWas;
      }
      a._prop = null;
      return P.group;
    };

    a.follow = (target = 'player', opts = {}) => {
      const f = {
        target, distance: opts.distance ?? 3.5, speed: opts.speed ?? 1.6, maxSpeed: 0, side: opts.side ?? 0,
        halt: opts.haltWhenTargetHalts ?? true, waitBeyond: opts.waitBeyond ?? 6, anim: opts.anim || null,
        state: 'follow', T: target === 'player' ? PT : makeTracker(), react: 0, repathT: 0, gx: pos.x, gz: pos.z, m: null, looked: false,
        openDoors: opts.openDoors ?? true, closeDoors: !!opts.closeDoors,
      };
      f.maxSpeed = Math.max(f.speed, opts.maxSpeed ?? f.speed);
      if (a._move) finishMove(a, false);
      a._aside = null;                 // a pending "step back to where I stood" (stepPushed) must not pull her away from you
      a._follow = f;
      return () => { if (a._follow === f) { a._follow = null; if (f.looked) a.lookAt(null); } };
    };

    /** Gideon's waltz, following him. */
    a.hum = (on) => {
      on = !!on;
      if (on === a._humOn) return a;
      a._humOn = on;
      if (!on && a._hum) { a._hum.stop(0.35); a._hum = null; a._humQuiet = false; }
      return a;
    };

    a.distToPlayer = () => (player.has ? Math.hypot(player.x - pos.x, player.z - pos.z) : (G.player && G.player.pos ? Math.hypot(G.player.pos.x - pos.x, G.player.pos.z - pos.z) : Infinity));
    a.canSeePlayer = (maxDist = 18, fov = 1.9) => {
      const p = G.player;
      if (!p || !p.pos || p.hidden) return false;
      const dx = p.pos.x - pos.x, dz = p.pos.z - pos.z, d = Math.hypot(dx, dz);
      if (d > maxDist) return false;
      if (d > 0.6 && Math.abs(angleDelta(a.yaw, Math.atan2(-dx, -dz))) > fov / 2) return false;
      return sightClear(pos.x, pos.z, p.pos.x, p.pos.z);
    };

    /* ---- chase brain ---- */
    a.startChase = (opts = {}) => {
      const o = { ...CHASE, ...opts };
      if (opts.speed != null && opts.speedNear == null) o.speedNear = opts.speed;            // wave-1 names
      if (opts.walkSpeed != null && opts.searchSpeed == null) o.searchSpeed = opts.walkSpeed;
      if (opts.searchTime != null && opts.lookTime == null) o.lookTime = opts.searchTime;
      const prev = a._chase;
      if (a._move) finishMove(a, false);
      a._follow = null;
      const c = a._chase = {
        o, state: 'investigate', sees: false, seenT: -1e9, losT: 0, near: false,
        lx: pos.x, lz: pos.z, lvx: 0, lvz: 0, known: false,
        m: null, repathT: 0, tx: pos.x, tz: pos.z,
        mercyT: 0, mercyCool: 0, catches: prev ? prev.catches : (G.net && G.net.duo && a._netCatches) || 0,
        lookT: 0, baseYaw: a.yaw, arrived: false,
        ringI: -1, ringDir: 1, pauseT: 0,
        holdAt: null, holdArrived: false, relentless: false, relentT: 0, flush: null,
        grabT: 0, staggerT: 0, done: false, startedAt: now,
      };
      events.emit('chase', { state: 'start', prev: 'idle', by: a.id, legacy: 'start' });
      // he starts by knowing roughly where the player is: go and look
      if (player.has) { c.lx = player.x; c.lz = player.z; c.known = true; }
      c.state = 'idle';
      setChaseState(a, c, chaseSees(a, c, true) ? 'pursue' : 'investigate');
      return a;
    };
    a.stopChase = () => {
      if (G.net && G.net.isGuest) { a._netBlock = realNow() + 4; a._net = null; }   // duo guest: a local catch owns him now
      const c = a._chase;
      if (!c) return a;
      a._chase = null;
      a.hum(false);
      a.stoop = 0; a._headUp = false;
      a.stride = 1;
      if (a._lookMode === 'chase') a.lookAt(null);
      events.emit('chase', { state: 'end', prev: c.state, by: a.id, legacy: 'end' });
      return a;
    };
    /** Scripted: stand at a node. With no anchor, a node at least 15 m from the player and out of their sight. */
    a.hold = (where = null, { teleport = 'auto', awayFrom = null } = {}) => {
      let hx, hz, hyaw;
      const p = where != null ? resolvePoint(where, tmp) : null;
      if (p) { hx = p.x; hz = p.z; hyaw = p.yaw; } else {
        let best = null, bs = Infinity, bestLocal = null, bsLocal = Infinity;
        for (const n of HOLD_NODES) {
          const q = resolvePoint(n, tmp);
          if (!q) continue;
          const dpl = player.has ? Math.hypot(q.x - player.x, q.z - player.z) : 99;
          if (dpl < 15) continue;
          if (player.has && wallClear(player.x, player.z, q.x, q.z)) continue;
          const s = Math.hypot(q.x - pos.x, q.z - pos.z);
          // duo: also 15 m from, and out of the line of sight of, these points (the partner) — additive, optional;
          // when no node is far from everyone, the nearest node far from the local player is used, as before
          if (awayFrom && awayFrom.some((o) => o && (Math.hypot(q.x - o.x, q.z - o.z) < 15 || wallClear(o.x, o.z, q.x, q.z)))) {
            if (s < bsLocal) { bsLocal = s; bestLocal = { x: q.x, z: q.z }; }
            continue;
          }
          if (s < bs) { bs = s; best = { x: q.x, z: q.z }; }
        }
        if (!best) best = bestLocal || { x: pos.x, z: pos.z };
        hx = best.x; hz = best.z;
      }
      const h = { x: hx, z: hz, yaw: hyaw };
      const unseen = !playerSees(pos.x, pos.z) && !playerSees(hx, hz);
      if (teleport === true || (teleport === 'auto' && unseen && Math.hypot(hx - pos.x, hz - pos.z) > 3)) {
        if (a._move) finishMove(a, false);
        pos.x = hx; pos.z = hz; a.speed = 0;
        if (hyaw != null) a.yaw = hyaw;
      }
      if (a._chase) {
        const c = a._chase;
        c.holdAt = h; c.holdArrived = false; c.m = null; c.flush = null;
        setChaseState(a, c, 'hold');
      } else {
        a.goTo(h, { speed: CHASE.searchSpeed, arriveYaw: hyaw });
      }
      return a;
    };
    /** Leave HOLD: back to looking for the player. */
    a.release = () => {
      const c = a._chase;
      if (!c || c.state !== 'hold') return a;
      c.holdAt = null; c.grabT = 0; c.staggerT = 0; c.done = false;
      a.stoop = 0; a._headUp = false;
      setChaseState(a, c, chaseSees(a, c, true) ? 'pursue' : 'sweep');
      return a;
    };
    a.setRelentless = (on = true) => { if (a._chase) { a._chase.relentless = !!on; if (on && a._chase.state !== 'pursue') { a._chase.holdAt = null; a._chase.done = false; setChaseState(a, a._chase, 'pursue'); } } return a; };
    a.flushPlayer = (spot = null) => {
      const c = a._chase;
      if (!c) return a;
      if (G.net && G.net.isGuest && !spot) { try { G.net.send('fx', { k: 'flush', e: a.id }); } catch (err) { /* ignore */ } return a; }   // duo: the host's Gideon does it
      const s = spot || (G.player && G.player.hideSpot) || null;
      c.flush = s || { pos: { x: player.x, z: player.z }, id: null };
      if (anyRemote()) c.flush = { ...c.flush, who: 'local' };
      c.holdAt = null; c.done = false;
      if (c.state !== 'pursue') setChaseState(a, c, 'pursue');
      return a;
    };
    a.checkHideSpot = a.flushPlayer;
    a.stagger = (seconds = CHASE.staggerTime) => {
      const c = a._chase;
      if (!c) return a;
      c.grabT = 0; c.staggerT = Math.max(0.1, seconds); c.done = false; c.m = null;
      if (c.state !== 'hold') setChaseState(a, c, 'hold');
      return a;
    };

    if (at != null) a.teleport(at);
    syncGroup(a);
    return a;
  }

  function startMove(a, path, opts) {
    // a scripted walk during a chase is only possible while he is held (the chase brain owns his legs otherwise)
    if (a._chase && a._chase.state !== 'hold') { warnOnce('goTo() on "' + a.id + '" while it is chasing: hold() or stopChase() first'); return Promise.resolve(false); }
    if (a._move) finishMove(a, false);
    a._aside = null;
    const o = { openDoors: true, closeDoors: false, ...opts };
    if (o.speed == null) o.speed = o.run ? 3.3 : (a.walkSpeed > 0 ? a.walkSpeed : 1.25);
    if (o.run && !o.anim) o.anim = 'run';
    if (path.length < 2) path = [{ x: a.pos.x, z: a.pos.z }, { x: a.pos.x, z: a.pos.z }];
    const m = makeMove(a, path, o);
    if (o._noPath) m.failT = 0;
    a._move = m;
    a._placed = false; a.y = 0;
    return new Promise((resolve) => { m.resolve = resolve; });
  }

  function syncGroup(a) {
    const g = a.character.group;
    g.position.set(a.pos.x, a.y, a.pos.z);
    g.rotation.y = a.yaw;
  }

  function stopLoops(a) {
    if (a._hum) { a._hum.stop(0.3); a._hum = null; }
    if (a._prop && a._prop.loop) { a._prop.loop.stop(0.3); a._prop.loop = null; }
  }

  /* ---- pushed / pulled prop ---- */

  function placeProp(a, dt) {
    const P = a._prop, g = P.group;
    P.yaw = P.first ? a.yaw : dampAngle(P.yaw, a.yaw, 8, dt);
    const f = -P.off.z;                                   // forward distance of the prop's centre
    const hd = Math.sign(f || 1) * Math.min(0.45, Math.abs(f));     // where the hands are
    const hx = a.pos.x - Math.sin(a.yaw) * hd, hz = a.pos.z - Math.cos(a.yaw) * hd;
    const r = f - hd;
    const wx = hx - Math.sin(P.yaw) * r + Math.cos(P.yaw) * P.off.x;
    const wz = hz - Math.cos(P.yaw) * r - Math.sin(P.yaw) * P.off.x;
    if (!P.first && dt > 0) P.v = damp(P.v, Math.hypot(wx - P.lx, wz - P.lz) / dt, 10, dt);
    P.lx = wx; P.lz = wz; P.first = false;
    if (g.parent && g.parent !== G.scene) {
      g.parent.updateWorldMatrix(true, false);
      _v.set(wx, 0, wz); g.parent.worldToLocal(_v);
      g.position.x = _v.x; g.position.z = _v.z;
    } else { g.position.x = wx; g.position.z = wz; }
    g.rotation.y = P.yaw + P.rot;
    // the wheel: one squeak per revolution, so its rate follows the speed
    if (P.sound && a.visible) {
      if (P.v > 0.12) {
        P.quiet = 0;
        if (!P.loop) { try { P.loop = audio.loop(P.sound, { pos: g.position, volume: 1, maxDist: 36, rate: clamp(P.v / WHEEL_NOMINAL, 0.3, 3) }); } catch (err) { P.loop = null; } }
        if (P.loop) { P.loop.setPos(_v.set(wx, 0.2, wz)); P.loop.setRate(clamp(P.v / WHEEL_NOMINAL, 0.3, 3)); }
      } else if (P.loop) {
        P.quiet += dt;
        if (P.quiet > 0.3) { P.loop.stop(0.25); P.loop = null; }
      }
    }
  }

  /* ---- follow brain ---- */

  function stepFollow(a, f, dt) {
    let tx, tz;
    const T = f.target === 'player' ? PT : f.T;          // (duo: PT is whichever player is nearest — see asTarget)
    if (f.target === 'player') { if (!player.has) return; tx = player.x; tz = player.z; }
    else {
      const p = resolvePoint(typeof f.target === 'string' ? f.target : f.target, tmp);
      if (!p) return;
      tx = p.x; tz = p.z;
      trackerUpdate(T, tx, tz, dt);
    }
    const gap = Math.hypot(tx - a.pos.x, tz - a.pos.z);
    // state
    let st = 'follow';
    if (f.waitBeyond > 0 && (f.state === 'wait' ? gap > f.waitBeyond - 0.7 : gap > f.waitBeyond)) st = 'wait';
    else if (f.halt && !T.moving) st = 'halt';
    // the target coming back toward us: stand and let them come (and step aside if they push through)
    else if (T.moving && gap > 0.05 && gap < f.distance + 2.5 && (T.vx * (a.pos.x - tx) + T.vz * (a.pos.z - tz)) / (gap * Math.max(T.speed, 0.1)) > 0.5) st = 'halt';
    if (st === 'follow' && f.state !== 'follow') { f.react = 0.22; }
    if (st !== f.state) {
      if (st === 'wait' && a._lookMode == null) { a.lookAt(f.target === 'player' ? 'player' : null); f.looked = true; }
      if (f.state === 'wait' && f.looked) { a.lookAt(null); f.looked = false; }
      f.state = st;
    }
    if (f.react > 0) f.react -= dt;

    let vmax = 0;
    const err = gap - f.distance;
    const want = (T.moving ? T.speed : 0) + err * 1.8;       // match the target's pace, plus whatever closes the gap
    if (st === 'follow' && f.react <= 0 && (f.going ? want > 0.12 : want > 0.4)) {
      // steer along the way the target came (so doors and corners are taken as they took them); the gap is
      // held by speed, not by where the path ends
      const lead = Math.min(f.distance, 1.1);
      const ok = trailBehind(T, lead, tb);
      let gx = tb.x, gz = tb.z;
      if (!ok) { gx = tx; gz = tz; }
      if (f.side && (tb.dx || tb.dz)) {
        const sx = gx - tb.dz * f.side, sz = gz + tb.dx * f.side;          // + side = the target's right
        if (spotFree(sx, sz, 0.36)) { gx = sx; gz = sz; }
      }
      if (navFree(gx, gz, tmp)) { gx = tmp.x; gz = tmp.z; }
      f.repathT -= dt;
      const moved = (gx - f.gx) ** 2 + (gz - f.gz) ** 2;
      if (!f.m || (f.repathT <= 0 && moved > 0.05 * 0.05) || moved > 0.6 * 0.6) {
        f.gx = gx; f.gz = gz; f.repathT = 0.35;
        const path = navLine(a.pos.x, a.pos.z, gx, gz) ? [{ x: a.pos.x, z: a.pos.z }, { x: gx, z: gz }] : navPath(a.pos.x, a.pos.z, gx, gz, false);
        if (path) {
          const old = f.m;
          f.m = makeMove(a, path, { speed: f.speed, anim: f.anim, openDoors: f.openDoors, closeDoors: f.closeDoors, stopDist: 0.08, fade: 0.3, noBrake: true });
          if (old) for (const e of f.m.doors) { const p = old.doors.find((q) => q.door && q.door === e.door); if (p && p.state > 0 && p.state < 5) { e.state = p.state; e.t = p.t; } }
        }
      }
      vmax = clamp(want, 0.12, err > 1.2 ? f.maxSpeed : f.speed);
      f.going = true;
    } else f.going = false;
    if (f.m && vmax > 0) {
      const r = advance(a, f.m, dt, vmax);
      if (r === 'arrived') f.m = null;
      else if (r === 'stuck') {
        if (f.m.repaths > 2) f.m.ghost = true;
        else { const d = f.m.path[f.m.path.length - 1]; const np = navPath(a.pos.x, a.pos.z, d.x, d.z, false); if (np) replacePath(a, f.m, np); }
      } else if (r === 'failed') f.m = null;
      a._activeMove = f.m;
    } else {
      a.speed = moveToward(a.speed, 0, 5 * dt);
      if (a.speed > 0.02 && f.m) {                          // coast to a stop along the facing
        const w0 = G.world, mx = -Math.sin(a.yaw) * a.speed * dt, mz = -Math.cos(a.yaw) * a.speed * dt;
        if (w0 && w0.moveCircle) { w0.moveCircle(a.pos.x, a.pos.z, mx, mz, R_MOVE, _mv); a.pos.x = _mv.x; a.pos.z = _mv.z; } else { a.pos.x += mx; a.pos.z += mz; }
      } else if (st !== 'follow' && gap > 0.9 && a.speed < 0.05) {
        turnToward(a, yawTo(a.pos.x, a.pos.z, tx, tz), st === 'wait' ? 2.4 : 1.6, dt);
      }
      if (st !== 'follow') f.m = null;
      a._activeMove = f.m;
    }
  }

  /* ---- chase brain (design spec E3) ---- */

  const LEGACY = { pursue: 'start', investigate: 'lost', sweep: 'search', hold: 'hold' };
  function setChaseState(a, c, state) {
    if (c.state === state) return;
    const prev = c.state;
    c.state = state;
    c.m = null; c.repathT = 0;
    if (state === 'investigate') { c.arrived = false; c.lookT = 0; }
    if (state === 'sweep') { c.ringI = -1; c.pauseT = 0; }
    if (state === 'pursue') { c.losT = 0; }
    a.hum(state === 'pursue');                 // the audio rule: humming means he sees you
    if (a._lookMode === 'chase' && state !== 'pursue') a.lookAt(null);
    if (a._lookMode === 'scan' && state !== 'investigate') a.lookAt(null);
    if (state !== 'hold' && a._move) finishMove(a, false);
    events.emit('chase', { state, prev, by: a.id, legacy: LEGACY[state] });
  }

  function sightRange(c) {
    if (player.torch) return Infinity;
    const l = lightAt(player.x, player.z);
    return lerp(c.o.sightDark, c.o.sightLit, smoothstep(0.06, 0.32, l));
  }

  /** Line of sight to the player under the E3 rules. `anyDir`: ignore his field of view. */
  function chaseSees(a, c, anyDir) {
    if (!player.has || player.hidden) return false;
    const dx = player.x - a.pos.x, dz = player.z - a.pos.z, d = Math.hypot(dx, dz);
    if (d > sightRange(c)) return false;
    if (!anyDir && c.state !== 'pursue' && d > c.o.sense) {
      if (Math.abs(angleDelta(a.yaw + (c.scan || 0), Math.atan2(-dx, -dz))) > c.o.fov / 2) return false;
    }
    return sightClear(a.pos.x, a.pos.z, player.x, player.z);
  }

  function chaseMoveTo(a, c, x, z, dt, vmax, repathEvery, direct, gait = 'walk') {
    c.repathT -= dt;
    const moved = (x - c.tx) ** 2 + (z - c.tz) ** 2;
    if (!c.m || (c.repathT <= 0 && moved > 0.15 * 0.15) || moved > 1.0) {
      c.tx = x; c.tz = z; c.repathT = repathEvery;
      let path = null;
      if (direct && navLine(a.pos.x, a.pos.z, x, z)) path = [{ x: a.pos.x, z: a.pos.z }, { x, z }];
      else {
        path = navPath(a.pos.x, a.pos.z, x, z, false);
        if (!path && G.nav && G.nav.findPath) { try { path = G.nav.findPath({ x: a.pos.x, z: a.pos.z }, { x, z }, { partial: true }); } catch (err) { path = null; } }
      }
      if (path && path.length >= 2) {
        const old = c.m;
        c.m = makeMove(a, path, { speed: vmax, anim: gait, openDoors: true, closeDoors: false, stopDist: 0.25, ignorePlayer: true, accel: 4, fade: 0.25, noBrake: direct });
        if (old) {                                        // keep door progress when the path still goes through the same door
          for (const e of c.m.doors) { const p = old.doors.find((q) => q.door && q.door === e.door); if (p && p.state > 0 && p.state < 5) { e.state = p.state; e.t = p.t; } }
        }
      } else if (!c.m) return 'failed';
    }
    c.m.o.anim = gait;
    const r = advance(a, c.m, dt, vmax);
    if (r === 'stuck') {
      if (c.m.repaths > 2) c.m.ghost = true;
      c.repathT = 0; c.tx = 1e9;
    } else if (r === 'failed') { c.m = null; }
    a._activeMove = c.m;
    return r;
  }

  function caught(a, c, hiddenSpot) {
    c.catches++;
    a._catchesSeen = c.catches;                 // debug / tests (coopDebug)
    const final = c.catches > wardFree(c.o.freeCatches);
    a.speed = 0;
    c.m = null;
    a.hum(false);
    c.flush = null;
    const net = G.net;
    if (net && net.isHost && anyRemote()) {
      // co-op, host-authoritative (CONTRACT3 / CONTRACT5): the catch is decided here and told to every guest. Free
      // catches are pooled for the ward (wardFree); the last one ends the night for everyone (each in their own view).
      const who = targetRemote ? targetRemote.id : (net.me && net.me.id) || 'host';
      try { net.send('caught', { who, final, count: c.catches }); } catch (err) { /* ignore */ }
      if (targetRemote && !final) {
        events.emit('caught:remote', { by: a.id, count: c.catches, final, who });
        c.grabT = c.o.grabTime; c.staggerT = c.o.staggerTime; c.holdAt = null; setChaseState(a, c, 'hold');
        return;
      }
      events.emit('caught', { by: a.id, count: c.catches, final, hidden: !targetRemote && !!hiddenSpot, spot: targetRemote ? null : hiddenSpot || null, who, remote: !!targetRemote });
    } else
    events.emit('caught', { by: a.id, count: c.catches, final, hidden: !!hiddenSpot, spot: hiddenSpot || null });
    if (a._chase !== c) return;                 // a listener stopped the chase
    if (final) { c.done = true; c.holdAt = null; setChaseState(a, c, 'hold'); a.lookAt('player'); a._lookMode = 'chase'; }
    else { c.grabT = c.o.grabTime; c.staggerT = c.o.staggerTime; c.holdAt = null; setChaseState(a, c, 'hold'); }
  }

  function ringPoint(i, out) {
    const n = RING.length;
    return resolvePoint(RING[((i % n) + n) % n], out);
  }

  function stepChase(a, c, dt) {
    const o = c.o;
    a._activeMove = null;
    if (c.mercyCool > 0) c.mercyCool -= dt;

    // the player going into a hide spot: he opens it only if he saw them within the last 2 s
    if (player.hidden && !(targetRemote ? targetRemote.hidWas : playerHiddenWas) && c.state !== 'hold') {
      if (c.sees || now - c.seenT <= o.hideMemory) {
        c.flush = (!targetRemote && G.player && G.player.hideSpot) || { pos: { x: player.x, z: player.z }, id: null };
        if (anyRemote()) c.flush = { ...c.flush, who: targetRemote ? targetRemote.id : 'local' };    // co-op: whose hiding place
      }
    }
    if (c.flush && !player.hidden && !c.relentless) c.flush = null;

    if (c.state === 'hold') {
      c.sees = false;
      if (c.grabT > 0) {                                   // holding the sleeve
        c.grabT -= dt;
        a.speed = 0;
        if (player.has) turnToward(a, yawTo(a.pos.x, a.pos.z, player.x, player.z), 9, dt);
        return;
      }
      if (c.staggerT > 0) {                                // lost his grip: bent over, getting his breath
        c.staggerT -= dt;
        a.speed = 0;
        a.stoop = c.staggerT > 0.5 ? (c.staggerT > c.o.staggerTime - 1.7 ? 0.10 : 0.40) : 0;      // first he only stands there and looks at you
        a._headUp = true;
        if (c.staggerT <= 0) {
          a.stoop = 0; a._headUp = false;
          c.lx = player.x; c.lz = player.z; c.known = true;
          setChaseState(a, c, chaseSees(a, c, true) ? 'pursue' : 'investigate');
        }
        return;
      }
      if (c.done) { a.speed = moveToward(a.speed, 0, 6 * dt); if (player.has) turnToward(a, yawTo(a.pos.x, a.pos.z, player.x, player.z), 3, dt); return; }
      const h = c.holdAt;
      if (h && !c.holdArrived) {
        if (Math.hypot(h.x - a.pos.x, h.z - a.pos.z) < 0.3) c.holdArrived = true;
        else {
          const r = chaseMoveTo(a, c, h.x, h.z, dt, o.searchSpeed, 1.5, false);
          if (r === 'arrived' || r === 'failed') c.holdArrived = true;
        }
      } else {
        a.speed = moveToward(a.speed, 0, 6 * dt);
        if (h && h.yaw != null) turnToward(a, h.yaw, 3, dt);
      }
      return;
    }

    const sees = c.sees = chaseSees(a, c, false);
    const dist = player.has ? Math.hypot(player.x - a.pos.x, player.z - a.pos.z) : Infinity;
    if (sees) { c.seenT = now; c.lx = player.x; c.lz = player.z; c.lvx = PT.vx; c.lvz = PT.vz; c.known = true; }

    // relentless (the 150 s cap) and flushing a hide spot: the position is simply known
    const knows = c.relentless || !!c.flush;
    if (knows && c.state !== 'pursue') setChaseState(a, c, 'pursue');
    if (!knows && sees && c.state !== 'pursue') setChaseState(a, c, 'pursue');

    if (c.state === 'pursue') {
      // catch
      if (player.has) {
        if (sees && dist <= o.catchDist) { caught(a, c, null); return; }
        if (knows && player.hidden && dist <= 1.35) { caught(a, c, (G.player && G.player.hideSpot) || c.flush); return; }
        if (c.relentless && !player.hidden && dist <= o.catchDist && sightClear(a.pos.x, a.pos.z, player.x, player.z)) { caught(a, c, null); return; }
      }
      let tx, tz, v;
      if (sees || knows) {
        c.losT = 0;
        tx = player.x; tz = player.z;
        if (c.flush && c.flush.pos && player.hidden) { tx = c.flush.pos.x; tz = c.flush.pos.z; }
        c.near = c.near ? dist < o.nearDist + 0.5 : dist < o.nearDist - 0.2;
        v = c.near ? o.speedNear : o.speedFar;
        if (c.relentless) {                                  // the hard cap: "Don't make him run. His knees." — he runs
          c.relentT += dt;
          v = Math.min(o.relentlessMax, o.speedNear + o.relentlessRamp * c.relentT);
        }
        // mercy window: within 3 m he holds at 95 % of the player's speed for up to 3 s, once per 20 s
        if (o.mercy && !c.relentless && !c.flush) {
          if (c.mercyT <= 0 && c.mercyCool <= 0 && dist <= o.mercyDist) { c.mercyT = o.mercyTime; c.mercyCool = o.mercyEvery; }
          if (c.mercyT > 0) {
            c.mercyT -= dt;
            if (dist > o.mercyDist + 1.2) c.mercyT = 0;
            else v = Math.min(v, Math.max(0.5, o.mercyFactor * PT.speed));
          }
        }
        if (a._lookMode == null || a._lookMode === 'chase') { a.lookAt('player'); a._lookMode = 'chase'; }
      } else {
        c.losT += dt;
        if (c.losT < 0.6) { tx = player.x; tz = player.z; c.lx = tx; c.lz = tz; }      // he saw which way you went
        else { tx = c.lx; tz = c.lz; }
        v = o.speedFar;
        if (c.losT >= o.loseTime) { setChaseState(a, c, 'investigate'); return; }
      }
      const running = c.relentless && a.speed > 3.7;
      a.stride = running ? 1 : clamp(1 + (a.speed - 1.5) * 0.17, 1, 1.32);
      const r = chaseMoveTo(a, c, tx, tz, dt, v, sees ? 0.25 : 0.6, sees || knows, running ? 'run' : 'walk');
      if (knows && player.hidden && (r === 'arrived' || r === 'failed') && dist < 4) { caught(a, c, (G.player && G.player.hideSpot) || c.flush); return; }
      if (!sees && !knows && (r === 'arrived' || r === 'failed')) setChaseState(a, c, 'investigate');
      return;
    }

    a.stride = clamp(1 + (a.speed - 1.5) * 0.17, 1, 1.32);

    // hearing (off by default): a player close by who runs, or dances to a tune, gives the spot away
    if (o.hearing > 0 && player.has && !player.hidden && dist < o.hearing && (PT.speed > 3.2 || PT.noise)) {
      c.lx = player.x; c.lz = player.z; c.known = true;
      if (c.state !== 'investigate' || c.arrived) setChaseState(a, c, 'investigate');
    }

    if (c.state === 'investigate') {
      if (!c.arrived) {
        const r = chaseMoveTo(a, c, c.lx, c.lz, dt, o.searchSpeed, 2, false);
        if (r === 'arrived' || r === 'failed' || Math.hypot(c.lx - a.pos.x, c.lz - a.pos.z) < 0.45) { c.arrived = true; c.lookT = 0; c.baseYaw = a.yaw; c.m = null; }
        return;
      }
      // look round for 6 s: the body swings left and right, the head leads
      c.lookT += dt;
      a.speed = moveToward(a.speed, 0, 6 * dt);
      const ph = c.lookT / o.lookTime;
      const sw = Math.sin(ph * TAU * 1.5) * 1.35 * Math.min(1, c.lookT * 1.5);
      turnToward(a, c.baseYaw + sw, 2.3, dt);
      c.scan = Math.sin(ph * TAU * 1.5 + 0.7) * 0.5;
      if (a._lookMode == null || a._lookMode === 'scan') {
        const ly = c.baseYaw + sw * 1.35;
        a.character.lookAt(_v.set(a.pos.x - Math.sin(ly) * 4, EYE, a.pos.z - Math.cos(ly) * 4));
        a._lookMode = 'scan';
      }
      if (c.lookT >= o.lookTime) {
        c.scan = 0;
        if (a._lookMode === 'scan') a.lookAt(null);
        setChaseState(a, c, 'sweep');
      }
      return;
    }

    if (c.state === 'sweep') {
      c.scan = 0;
      if (a._lookMode === 'scan') a.lookAt(null);
      if (c.ringI < 0) {
        // nearest ring node, then the direction the player was last seen heading
        let bi = 0, bd = Infinity;
        for (let i = 0; i < RING.length; i++) { const p = ringPoint(i, tmp); if (!p) continue; const d = (p.x - a.pos.x) ** 2 + (p.z - a.pos.z) ** 2; if (d < bd) { bd = d; bi = i; } }
        const p0 = ringPoint(bi, tmp), x0 = p0 ? p0.x : a.pos.x, z0 = p0 ? p0.z : a.pos.z;
        const p1 = ringPoint(bi + 1, tmp), x1 = p1 ? p1.x : x0, z1 = p1 ? p1.z : z0;
        let dir = (x1 - x0) * c.lvx + (z1 - z0) * c.lvz;
        if (Math.abs(dir) < 0.05) dir = (x1 - x0) * (c.lx - a.pos.x) + (z1 - z0) * (c.lz - a.pos.z);
        if (Math.abs(dir) < 0.05) dir = c.ringDir;
        c.ringDir = dir >= 0 ? 1 : -1;
        c.ringI = bi + (bd < 1.5 * 1.5 ? c.ringDir : 0);
      }
      if (c.pauseT > 0) {                                  // a moment's listening at a junction
        c.pauseT -= dt;
        a.speed = moveToward(a.speed, 0, 6 * dt);
        return;
      }
      const p = ringPoint(c.ringI, tmp);
      if (!p) { c.ringI += c.ringDir; return; }
      const gx = p.x, gz = p.z;
      const r = chaseMoveTo(a, c, gx, gz, dt, o.searchSpeed, 2.5, false);
      if (r === 'arrived' || r === 'failed' || Math.hypot(gx - a.pos.x, gz - a.pos.z) < 0.6) {
        c.ringI += c.ringDir; c.m = null;
        if (((c.ringI * 7 + a.id.length) % 5) === 0) c.pauseT = 0.9;
      }
    }
  }

  /* ---- being pushed by the player ---- */

  function stepPushed(a, dt) {
    if (a._ghostT > 0) a._ghostT -= dt;
    if (!player.has || player.hidden || a._chase || !a.solid || a._placed) { a._pushT = 0; return; }
    const dx = a.pos.x - player.x, dz = a.pos.z - player.z, d = Math.hypot(dx, dz);
    if (a._aside) {
      const s = a._aside;
      if (s.phase === 1 && !a._move) {                     // stood aside: wait for the player to go, then return
        if (a._follow) { a._aside = null; return; }      // following someone now: nothing to go back to
        if (d > 2.2) { s.t += dt; if (s.t > 1.2 && s.back) { const b = s.back; a._aside = null; startMove(a, navPath(a.pos.x, a.pos.z, b.x, b.z) || [{ x: a.pos.x, z: a.pos.z }, { x: b.x, z: b.z }], { speed: 0.9, arriveYaw: b.yaw }); } else if (!s.back) a._aside = null; }
        else s.t = 0;
        if (s.t > 12) a._aside = null;
      }
      return;
    }
    if (a._move || a._follow && a._follow.state === 'follow' && a.speed > 0.2) { a._pushT = 0; return; }
    const ey = G.emotes && G.emotes.riding && !targetRemote ? G.emotes.heading : player.yaw;                     // (in a dance that goes along: where the dancer goes, not where the camera looks)
    const facing = d > 1e-3 ? (-Math.sin(ey) * dx - Math.cos(ey) * dz) / d : 0;
    if (d < 0.86 && facing > 0.55) a._pushT += dt; else a._pushT = Math.max(0, a._pushT - dt * 2);
    if (a._pushT < 1.0) return;
    a._pushT = 0;
    const canWalk = !!YIELD_ANIMS[a.character.anim];
    if (canWalk) {
      const fx = -Math.sin(ey), fz = -Math.cos(ey), rx = Math.cos(ey), rz = -Math.sin(ey);
      const side0 = (dx * rx + dz * rz) >= 0 ? 1 : -1;
      for (let n = 0; n < 6; n++) {
        const s = (n & 1 ? -side0 : side0), lat = n < 2 ? 0.95 : n < 4 ? 1.3 : 0.8, fw = n < 4 ? 0.15 : 1.3;
        const sx = a.pos.x + rx * s * lat + fx * fw, sz = a.pos.z + rz * s * lat + fz * fw;
        if (!spotFree(sx, sz, 0.36) || !navLine(a.pos.x, a.pos.z, sx, sz)) continue;
        // clear of the line the player is walking
        const rel = (sx - player.x) * rx + (sz - player.z) * rz;
        if (Math.abs(rel) < 0.72) continue;
        const back = a._follow ? null : { x: a.pos.x, z: a.pos.z, yaw: a.yaw };
        const yawKeep = a.yaw;
        startMove(a, [{ x: a.pos.x, z: a.pos.z }, { x: sx, z: sz }], { speed: 1.0, ignorePlayer: true, arriveYaw: a._follow ? undefined : yawKeep, fade: 0.2 });
        a._aside = { phase: 1, t: 0, back };
        return;
      }
    }
    a._ghostT = 2.5;                                       // nowhere to go: let the player squeeze past
  }

  /* ---- footsteps, limp, hum ---- */

  function stepSounds(a, dt) {
    const ch = a.character;
    const gaitOn = !!GAITS[ch.anim] && a.speed > 0.15;
    // limp: one leg is hurried off, the other carries him while the bad one drags through
    if (a.limp && gaitOn) {
      const fr = ch.phase - Math.floor(ch.phase);
      const A = 0.4;
      a._warp = (1 + A * Math.sin(TAU * fr)) / Math.sqrt(1 - A * A);
      const s = Math.sin(TAU * fr);
      a._roll = damp(a._roll, 0.05 * Math.max(0, s) - 0.018 * Math.max(0, -s), 14, dt);
      a._nod = damp(a._nod, -0.035 * Math.max(0, s), 14, dt);
    } else {
      a._warp = 1;
      a._roll = damp(a._roll, 0, 8, dt); a._nod = damp(a._nod, 0, 8, dt);
    }
    if (!gaitOn) { a._stepIdx = null; return; }
    const idx = Math.floor(ch.phase * 2);
    if (a._stepIdx === null) { a._stepIdx = idx; return; }
    const fr = ch.phase - Math.floor(ch.phase);
    if (a.limp && !a._dragDone && fr > 0.7 && fr < 0.95) {
      a._dragDone = true;
      if (a.visible && ch.anim !== 'drag') audio.step(a.id, { pos: a.pos, gait: 'drag', volume: a.softSteps ? 0.25 : 0.55 });            // the sole scuffing through
    }
    if (idx !== a._stepIdx) {
      a._stepIdx = idx;
      const left = (idx & 1) === 0;                                               // even = left foot down (the bad one)
      if (left) a._dragDone = false;
      if (!a.visible) return;
      const run = ch.anim === 'run';
      const soft = a.softSteps ? 0.45 : 1;
      audio.step(a.id, { pos: a.pos, foot: left ? 'L' : 'R', gait: a.limp ? 'limp' : run ? 'run' : 'walk', volume: (a.limp || run ? 1 : 0.8) * soft, rate: a.stepRate });
      if (a.keys) sound(a, a.keys === 'dani' ? 'keys_dani' : 'keys_gideon', a.limp && left ? 0.35 : 0.6, 0.94 + ((idx * 37) % 13) / 100);
      events.emit('step', { who: a.id, run, pos: a.pos });
    }
  }

  function stepHum(a) {
    if (a._humOn && a.visible) {
      if (!a._hum) { try { a._hum = audio.loop('hum_waltz', { pos: a.pos, volume: 1, maxDist: 34, bubble: true, ceil: 0.58 }); } catch (err) { a._hum = null; } }
      if (a._hum) {
        a.character.headWorldPos(_v); a._hum.setPos(_v);
        // one mouth: the tune breaks off while he speaks and comes back a breath later
        if (G.voices && G.voices.speaking && G.voices.speaking(a.id)) a._humBack = G.time + 0.9;
        const quiet = G.time < (a._humBack || 0);
        if (quiet !== !!a._humQuiet) { a._humQuiet = quiet; a._hum.setVolume(quiet ? 0 : 1, quiet ? 0.18 : 0.8); }
      }
    } else if (a._hum) { a._hum.stop(0.35); a._hum = null; a._humQuiet = false; }
  }

  /* ---- far light ----
   * The renderer's few real lights sit round the camera, so a figure 30 m down the hall would be black on black
   * and fogged away. Beyond ~10 m an actor is given the light of the lamps it stands under as emissive, boosted to
   * cancel most of the fog, so a silhouette under a far panel still reads (design spec J: readable at 30 m).
   * In the dark it stays dark. Uses per-actor clones of the materials; nothing changes up close. */

  const FAR_TINT = new THREE.Color(0.87, 1.0, 0.91);
  function farCollect(root, F) {
    root.traverse((o) => {
      if (!o.isMesh || !o.material || Array.isArray(o.material)) return;
      const m = o.material;
      if (!m.emissive || m.userData.farClone || m.transparent) return;
      let c = F.map.get(m);
      if (!c) {
        c = m.clone();
        c.userData = { farClone: true, base: m.emissive.clone().multiplyScalar(m.emissiveIntensity ?? 1), albedo: m.map ? m.color.clone() : m.vertexColors ? new THREE.Color(0.12, 0.12, 0.11) : m.color.clone() };
        if (m.map && !m.emissiveMap) c.emissiveMap = m.map;
        c.emissiveIntensity = 1;
        c.emissive.copy(c.userData.base);
        F.map.set(m, c); F.mats.push(c);
      }
      F.swaps.push([o, m]);
      o.material = c;
    });
  }
  function farEnable(a) {
    if (a._far) return a._far;
    const F = a._far = { map: new Map(), mats: [], swaps: [], k: 0, L: 0, t: 0, applied: 0, body: a.character.body };
    farCollect(a.character.group, F);
    return F;
  }
  function farRestore(F, root) {
    for (let i = F.swaps.length - 1; i >= 0; i--) {
      const [o, m] = F.swaps[i];
      let inside = false;
      for (let p = o; p; p = p.parent) if (p === root) { inside = true; break; }
      if (inside) { o.material = m; F.swaps.splice(i, 1); }
    }
  }
  function stepFar(a, dt) {
    if (!a.farLight || a._culled || !a.visible) return;
    if (a._far && a._far.body !== a.character.body) { farRestore(a._far, a.character.group); for (const m of a._far.mats) m.dispose(); a._far = null; if (a.character.body) a.character.body.ownMaterials(); }
    const F = farEnable(a);
    const d = Math.hypot(a.pos.x - eyePoint.x, a.pos.z - eyePoint.z);
    const w = smoothstep(a.farFrom ?? 9, (a.farFrom ?? 9) + 8, d);
    F.t -= dt;
    if (F.t <= 0) { F.t = 0.15; F.L = w > 0 && G.level && typeof G.level.lightAt === 'function' ? clamp01(lightAt(a.pos.x, a.pos.z)) : 0; }
    let k = 0;
    if (w > 0 && F.L > 0) {
      const dens = (G.scene && G.scene.fog && G.scene.fog.density) || 0.045;
      const tf = Math.exp(-((dens * d) ** 2)), ts = Math.exp(-((0.017 * d) ** 2));
      k = w * F.L * (a.farGain ?? 0.27) * Math.min(70, ts / Math.max(tf, 1e-6));
    }
    F.k = damp(F.k, k, 6, dt);
    if (Math.abs(F.k - F.applied) < 0.004 && !(F.k === 0 && F.applied !== 0)) return;
    F.applied = F.k < 0.002 ? 0 : F.k;
    for (const m of F.mats) {
      const u = m.userData;
      m.emissive.copy(u.albedo).multiply(FAR_TINT).multiplyScalar(F.applied).add(u.base);
    }
  }

  /* ---- per-frame ---- */

  function updateActor(a, dt) {
    const ch = a.character;
    if (a.onUpdate) { try { a.onUpdate(dt); } catch (err) { console.error('[actors] onUpdate', a.id, err); } }
    a._activeMove = null;

    if (netDriving(a)) stepNet(a, dt);
    else if (a._chase && !(a._move && a._chase.state === 'hold')) {
      if (anyRemote() && G.net && G.net.isHost) { const c = a._chase; const r = pickChaseTarget(a, c); asTarget(r, () => stepChase(a, c, dt)); }
      else stepChase(a, a._chase, dt);
    }
    else if (a._move) { a._activeMove = a._move; stepScripted(a, dt); }
    else if (a._follow) { const f = a._follow; if (f.target === 'player' && anyRemote()) asTarget(nearestTarget(a), () => stepFollow(a, f, dt)); else stepFollow(a, f, dt); }
    else a.speed = moveToward(a.speed, 0, 6 * dt);

    if (a._face && !(a._move && !a._move.arriving)) {
      const f = a._face;
      f.t += dt;
      const err = angleDelta(a.yaw, f.yaw);
      const step = Math.min(Math.abs(err), f.rate * dt * clamp(Math.abs(err) * 2.5 + 0.25, 0.25, 1));
      a.yaw += Math.sign(err) * step;
      if (Math.abs(angleDelta(a.yaw, f.yaw)) < 0.01 || f.t > f.max) { a.yaw = f.yaw; a._face = null; if (f.resolve) f.resolve(true); }
    }
    stepPushed(a, dt);
    if (a.yaw > PI || a.yaw <= -PI) a.yaw = angleDelta(0, a.yaw);

    // animation: gait while moving, the scripted pose otherwise
    const m = a._activeMove;
    if (a._animHold > 0) a._animHold -= dt;
    if (m && a.speed > 0.07 && a._animHold <= 0) { setGait(a, m, a.speed); a._idleT = 0; }
    else if (GAITS[ch.anim] && a._animHold <= 0 && (a._chase || a._follow || a._move || a._gait)) {
      a._idleT += dt;
      if (a._idleT > 0.12) {
        const back = GAITS[a._baseAnim] ? 'idle' : a._baseAnim;
        ch.setAnim(back, { fade: 0.35 });
        a._gait = null;
      } else if (a._gait) ch.setAnim(a._gait, { speed: Math.max(0.25, a.speed) / ((ch.strideSpeed && ch.strideSpeed[a._gait]) || 1.25) });
    } else if (a._animHold <= 0 && ch.anim === 'reach' && a._baseAnim !== 'reach' && (m || a._chase || a._follow)) {
      ch.setAnim(GAITS[a._baseAnim] ? 'idle' : a._baseAnim, { fade: 0.3 });
    }
    a.moving = a.speed > 0.07;

    stepSounds(a, dt);

    const g = ch.group;
    g.position.set(a.pos.x, a.y, a.pos.z);
    g.rotation.y = a.yaw;
    g.rotation.z = a._roll;
    g.rotation.x = a._nod;

    if (a._prop) placeProp(a, dt);
    stepHum(a);

    if (ch.body) ch.setMouth(G.voices && G.voices.mouth ? G.voices.mouth(a.id) || 0 : 0);
    ch.update(dt);
    // bone tweaks layered on the animation
    a._stoopNow = damp(a._stoopNow, a.stoop, 5, dt);
    if (a._stoopNow > 0.004 && ch.bones && !a._culled) {
      const s = a._stoopNow;
      ch.bones.spine.quaternion.multiply(_q.setFromAxisAngle(_ax, -s * 0.9));
      ch.bones.chest.quaternion.multiply(_q.setFromAxisAngle(_ax, -s * 0.7));
      ch.bones.head.quaternion.multiply(_q.setFromAxisAngle(_ax, s * (a._headUp ? 1.35 : -0.5)));      // (bent double, his face still turned up to you)
    }
    if (a.postPose && !a._culled && a.visible) { try { a.postPose(ch, dt, now); } catch (err) { console.error('[actors] postPose', a.id, err); a.postPose = null; } }
    stepFar(a, dt);
  }

  function updateBox(a) {
    const w = G.world;
    if (!w || !w.addBox) return;
    const want = a.solid && a.visible && !a._placed && a._ghostT <= 0 && !(a._chase && a._chase.state !== 'hold');
    if (!a._box) {
      if (!want) return;
      if (player.has && Math.max(Math.abs(player.x - a.pos.x), Math.abs(player.z - a.pos.z)) < R_SOLID + 0.31) return;
      a._box = w.addBox({ minX: a.pos.x - R_SOLID, maxX: a.pos.x + R_SOLID, minZ: a.pos.z - R_SOLID, maxZ: a.pos.z + R_SOLID, minY: 0, maxY: 1.7, tag: 'actor', sight: false, dynamic: true, owner: a, enabled: true });
      if (a._box) a._box.nav = false;
      a._boxOn = true;
      return;
    }
    const b = a._box;
    b.minX = a.pos.x - R_SOLID; b.maxX = a.pos.x + R_SOLID; b.minZ = a.pos.z - R_SOLID; b.maxZ = a.pos.z + R_SOLID;
    // never switch on while overlapping the player (it would shove them)
    if (want && !a._boxOn && player.has && Math.max(Math.abs(player.x - a.pos.x), Math.abs(player.z - a.pos.z)) < R_SOLID + 0.31) return;
    b.enabled = a._boxOn = want;
  }

  function updateCulling() {
    if (!player.has && !(G.camera && G.camera.isObject3D)) return;
    if (G.camera && G.camera.isObject3D) G.camera.getWorldPosition(eyePoint);
    const cx = eyePoint.x, cz = eyePoint.z;
    for (const a of list) {
      if (!a.visible) continue;
      const dx = a.pos.x - cx, dz = a.pos.z - cz, d = Math.hypot(dx, dz);
      let hide = d > 64;
      if (!hide && actors.occlusion && d > 5 && G.world && G.world.segmentClear) {
        const s = a.y > 0.2 ? 0.85 : 0.45;                 // a body lying down is long
        const sn = Math.sin(a.yaw) * s, cs = Math.cos(a.yaw) * s;
        hide = !wallClear(cx, cz, a.pos.x, a.pos.z) && !wallClear(cx, cz, a.pos.x + sn, a.pos.z + cs) && !wallClear(cx, cz, a.pos.x - sn, a.pos.z - cs) &&
          !wallClear(cx, cz, a.pos.x + cs, a.pos.z - sn) && !wallClear(cx, cz, a.pos.x - cs, a.pos.z + sn);
        if (hide && a._prop) { const p = a._prop.group.position; hide = !wallClear(cx, cz, p.x, p.z); }
      }
      if (hide) { a._hiddenT += 0.2; if (a._hiddenT < 0.45) hide = false; } else a._hiddenT = 0;
      if (hide !== a._culled) { a._culled = hide; a.character.setVisible(!hide); }
    }
  }

  const actors = {
    occlusion: true,
    /** spawn(id, characterSpec | character, anchorOrPos) → actor. Replaces an actor with the same id. */
    spawn(id, spec, at) {
      id = String(id);
      if (byId.has(id)) actors.remove(id);
      const character = spec && spec.group && typeof spec.update === 'function' ? spec : makeCharacter({ id, ...(spec || {}) });
      const a = makeActor(id, character, at);
      list.push(a); byId.set(id, a); listCopy = null;
      if (G.scene && character.group.parent !== G.scene) G.scene.add(character.group);
      return a;
    },
    get(id) { return byId.get(String(id)) || null; },
    /** Every actor. The array is rebuilt only when actors come or go — do not mutate it. */
    all() { if (!listCopy) listCopy = list.slice(); return listCopy; },
    remove(idOrActor) {
      const a = typeof idOrActor === 'string' ? byId.get(idOrActor) : idOrActor;
      if (!a || byId.get(a.id) !== a) return false;
      if (a._chase) a.stopChase();
      if (a._move) finishMove(a, false);
      if (a._face && a._face.resolve) a._face.resolve(false);
      a._follow = null; a._face = null;
      a.hum(false); stopLoops(a);
      if (a._prop) a.detachProp();
      if (a._box && G.world && G.world.removeBox) G.world.removeBox(a._box);
      a._box = null;
      a.character.lookAt(null);
      if (a._far) { for (const m of a._far.mats) m.dispose(); a._far = null; }
      if (a.character.dispose) a.character.dispose(); else if (a.character.group.parent) a.character.group.parent.remove(a.character.group);
      byId.delete(a.id);
      const i = list.indexOf(a);
      if (i >= 0) list.splice(i, 1);
      listCopy = null;
      return true;
    },
    clear() { for (const a of list.slice()) actors.remove(a); },
    chaser() { for (const a of list) if (a._chase || (a._net && G.net && G.net.isGuest && realNow() - a._net.at < 1.5)) return a; return null; },
    /** Duo guest (remote.js): a body sample of a host-driven actor ({ id, x, z, yaw, anim, state } from 'npc'). */
    applyNet(d) {
      const a = d && byId.get(String(d.id));
      if (!a || !(G.net && G.net.isGuest)) return false;
      if (a._netBlock && realNow() < a._netBlock) return false;
      if (d.state === 'end') { a._net = null; a._netState = null; a.hum(false); a.stoop = 0; return true; }
      a._net = { x: d.x, z: d.z, yaw: d.yaw, anim: d.anim || null, state: d.state || null, at: realNow() };
      return true;
    },
    /** Co-op host (remote.js): a guest's copy asked for the PA flush of that guest's hiding place (`who` = their id;
     *  none = the first hidden remote player, as in duo). */
    flushRemote(id, who = null) {
      const a = byId.get(String(id || 'gideon'));
      const c = a && a._chase;
      const t = who ? remoteTarget(who) : remotes.find((q) => q.hidden) || null;
      if (!c || !t || !t.hidden) return false;
      c.flush = { pos: { x: t.x, z: t.z }, id: null, who: t.id };
      c.tgtId = t.id;
      c.holdAt = null; c.done = false;
      if (c.state !== 'pursue') setChaseState(a, c, 'pursue');
      return true;
    },
    /** Co-op guest (remote.js): the ward's catch count from the host's 'caught' — so a guest that becomes the host
     *  (migration) carries on from it and never hands out a free catch twice. */
    netCatches(id, count) {
      const a = byId.get(String(id || 'gideon'));
      if (!a || !(count >= 0)) return false;
      a._netCatches = Math.max(a._netCatches || 0, count | 0);
      if (a._chase) a._chase.catches = Math.max(a._chase.catches || 0, count | 0);
      return true;
    },
    /** Tests / debug: the brain's current target and the remote targets it knows. */
    coopDebug(id = 'gideon') {
      const a = byId.get(String(id));
      const c = a && a._chase;
      return { remotes: remotes.map((t) => ({ id: t.id, x: +t.x.toFixed(2), z: +t.z.toFixed(2), hidden: t.hidden })), target: c ? c.tgtId || 'local' : null, catches: c ? c.catches : (a && Math.max(a._netCatches || 0, a._catchesSeen || 0)) || 0, free: c ? wardFree(c.o.freeCatches) : null, state: c ? c.state : null };
    },
    /** Duo guest: the host decided a catch — the actor stops being driven for a moment (the catch scene owns him). */
    netRelease(id, seconds = 4) {
      const a = byId.get(String(id || 'gideon'));
      if (!a) return false;
      if (a._chase) a.stopChase();
      a._net = null; a._netState = null; a._netBlock = realNow() + seconds;
      return true;
    },
    /**
     * Without an argument: is he after you, or could he be in a moment? { d, state } (one shared object) or null.
     * With one: where the chaser is relative to the view, for the screen-edge pulse (strength rises inside 20 m).
     */
    threat(out) {
      if (!out) {
        if (danger.at === now) return danger.on ? danger : null;
        danger.at = now; danger.on = false;
        const a = actors.chaser(), p = G.player;
        if (!a || !p || !p.pos) return null;
        danger.state = (a._chase && !(a._net && G.net && G.net.isGuest) ? a._chase.state : a._net && a._net.state) || null;
        danger.d = Math.hypot(a.pos.x - p.pos.x, a.pos.z - p.pos.z);
        danger.on = danger.state === 'pursue' || (a.visible && danger.d < 14 && sightClear(a.pos.x, a.pos.z, p.pos.x, p.pos.z));
        return danger.on ? danger : null;
      }
      out.dir = null; out.strength = 0; out.dist = Infinity;
      const a = actors.chaser();
      if (!a || !player.has) return out;
      const dx = a.pos.x - player.x, dz = a.pos.z - player.z, d = Math.hypot(dx, dz);
      out.dist = d;
      const cst = a._chase && !(a._net && G.net && G.net.isGuest) ? a._chase.state : (a._net && a._net.state);
      if (d > 20 || (cst === 'hold' && !(a._chase && a._chase.done)) || cst === 'stagger') return out;
      let yaw = player.yaw;
      if (G.camera && G.camera.isObject3D) { (G.view ? G.view.eye(null, _v2) : G.camera.getWorldDirection(_v2)); yaw = Math.atan2(-_v2.x, -_v2.z); }
      const rel = angleDelta(yaw, Math.atan2(-dx, -dz));           // + = to the left
      out.dir = Math.abs(rel) < 0.6 ? 'ahead' : Math.abs(rel) > 2.2 ? 'behind' : rel > 0 ? 'left' : 'right';
      out.strength = clamp01(1 - d / 20);
      return out;
    },
    /** Does the player's camera have a line to this point (used for off-screen teleports)? */
    playerSees,
    update(dt) {
      if (!(dt > 0)) return;
      now += dt;
      readPlayer(dt);
      // actors do not collide with each other's boxes (or their own) while they walk
      for (const a of list) if (a._box) a._box.enabled = false;
      for (const a of list) updateActor(a, dt);
      for (const a of list) updateBox(a);
      stepContacts(list);
      playerHiddenWas = player.hidden;
      for (const t of remotes) t.hidWas = t.hidden;
      if (G.net && G.net.isHost && anyRemote()) netBroadcast(dt);
      cullT -= dt;
      const cp = G.camera && G.camera.position, cut = !!cp && Math.hypot(cp.x - cullX, cp.z - cullZ) > 1.2;      // the camera has jumped: whoever is there is there at once
      if (cullT <= 0 || cut) { cullT = 0.2; if (cp) { cullX = cp.x; cullZ = cp.z; } updateCulling(); }
    },
  };
  G.actors = actors;
  return actors;
}
