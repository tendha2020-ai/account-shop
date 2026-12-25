// story.js — the night director of "Dont Go In There".
//
// Owns: the per-night scope and its clean-up, the clock (snaps, creep, gates, the 03:06 hold, wall clocks), the
// objective + waypoint + call lamps, held-item icons, the dread value (→ fx.fear, heartbeat, drone, breath, FOV),
// the Room 9 silence bubble and "Listen", the hall-light schedule, patients' idle re-posing, the wandering
// wheelchair, the night card, saving at night start, the fade to the next night and the ending hand-off.
// The nights themselves are async scripts in js/nights/nightN.js (`export async function run(ctx)`), written
// on top of js/nights/common.js. This file builds the `ctx` they are handed.
//
// EXPORTS
//   initStory() → story (also G.story)
//     start(night, { skipIntro, skipTo })   stop()   restartNight()   update(dt)
//     clock { h, m }   dread (0..1, after the night's cap)   night   running
//     skipTo(label)        restart the night fast-forwarded to ctx.mark(label)
//     debugState()         { clock, objective, mark, marks, skipping, tasks, dreadParts, hall }
//     debugRun(fn, night?) run an ad-hoc async (ctx) => … script as if it were a night (tests)
//     sayText(who, text, opts)   used by actor.say()
//     ctx                  the running night's context (null between nights)
//
// THE CONTEXT (ctx) — everything a night script may await is cancelled with the night.
//   ctx.night  ctx.scope  ctx.text (text.js)  ctx.level  ctx.player  ctx.skipping
//   time      sleep(s)  until(fn, timeout)  after(s, fn)  every(s, fn)  event(name, filter)  on(name, fn)
//             wait(promise, timeout?)   ← wrap EVERY promise that does not come from ctx (actor.goTo, hud.*, audio.*)
//   speech    say(id | [ids] | { who, text }, { actor, mode, wait = true, seconds, now })   think(id)   pa(id)   look(text)
//   goals     objective(text | null, target?)   waypoint(place | null, label?)   waypoints([places], label?) (nearest wins)
//             tap({ id, at, prompt, hold, radius, priority = 5, lamp, once = true, enabled, y, angle, los, onUse })
//                → Promise (with .handle, .cancel(), .done)        lamp(id, 'off' | 'amber' | 'red')
//             near(at, dist, { timeout })   inRoom(id, { timeout })   inZone(id, { timeout })   when(fn, timeout)
//             lookAt(target, { angle = 0.35, dist = 30, fallback = 8 }) → Promise<bool>
//   clock     clock('HH:MM', { tick, gate })   gates(['HH:MM', …])   atClock('HH:MM', fn)   clockText()
//   things    item(id, on, count?)   hasItem(id)   flag(name, value?)   prop(type, { at, id, rot, y, opts })   removeProp(group)
//             hold(group | null)  (carry a prop in the hand, lower right)   place(group, x, y, z, yaw)   stand(at) → { x, z, yaw }
//             api(propId) → the prop's userData.api or null     propGroup(id)     touch(group) (remember its place)
//             pos(at, y?) → Vector3 | null (prop id, then anchor)     anchor(name) → { pos, yaw } | null
//             door(id, { locked, open, ajar, prompt, canOpen, onUse, enabled, instant })   light(id, on, opts)
//             sound(name, opts)   loop(name, opts) (stopped with the night)   wheelchair(at | null, { yaw, blanket })
//   people    cast.dani / .gideon / .pym / .edie / .okoro / .aggie / .unknown      spawn(id, variant?, anchor?)
//             despawn(id)    walk(actor, to, opts) → Promise<bool> (goTo with a fallback teleport)
//   staging   cutscene(async fn)   seat(anchor, opts) → spot   unseat()   fade(to, seconds)   card(text, opts)
//             terminal(night | lines, opts)   doc(id)   tutorial(key)   toast(text)   ending(id, { variant })   checkpoint(tag?)
//             cardDone (promise: the night card has gone)   skipIntro
//   systems   dread(v)   dreadSetup({ floor, cap, gideon })   bubble(force | null)   weather(kind)   ambience(mood)
//             lights.setHall(deadFromEast, flickerIndex)   lights.day()   lights.night()   lights.eve()
//   debug     mark(label, { at, yaw })   onCleanup(fn)
//
// Robustness rules this file enforces (design spec I, "Soft-lock audit"): every helper that waits takes a timeout
// or is an objective the player can always complete; nothing awaited survives stop(); stop() puts doors, lights,
// lamps, moved props, the player and the mix back to the level's defaults.

import { THREE, G, events, setState, createScope, writeSave, clamp, clamp01, lerp } from './core.js';
import * as audio from './audio.js';
import { fx, lights as fixtureApi } from './render.js';
import { addInteractable, removeInteractable, listInteractables, isEnabled } from './interact.js';
import { vibrate } from './input.js';
import { spawnCast, CAST } from './cast.js';
import * as TEXT from './text.js';
import { coldOpen, wantsCold } from './nights/cold.js';
import { LIGHTS } from './leveldata.js';

/** Co-op (CONTRACT5 §4): the other games' toast when one player goes into Room 9 early. */
const TEXT_WENT_IN = (name) => (String(name || '').trim() || 'Someone') + ' went in there.';

const NIGHT_FILES = {
  1: './nights/night1.js', 2: './nights/night2.js', 3: './nights/night3.js', 4: './nights/night4.js',
  5: './nights/night5.js', room9: './nights/night5_room.js', ending: './nights/ending.js',
};

const T_START = 20 * 60 + 47;                 // every shift begins at 20:47
const T_0306 = 24 * 60 + 3 * 60 + 6;
const T_0307 = T_0306 + 1;
const T_2200 = 22 * 60;
const CREEP = 1 / 4;                          // game minutes per second between tasks
const R9_DOOR = { x: 48, z: 13.5 };
const HALL_PANELS = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9', 'P10'];
const CORRIDOR_PANELS = ['S1', 'S2', 'S3', 'S4', 'W1'];
const BAY_PANELS = ['BA1', 'BA2', 'BB1', 'BB2', 'BC1', 'BC2', 'R8'];
const WALL_CLOCKS = [['hall_clock', 'hall_clock'], ['staff_clock', 'staff_clock']];   // [prop id, anchor]
const DREAD_FLOOR = { 1: 0, 2: 0.1, 3: 0.2, 4: 0.35, 5: 0.5 };
// from here up you hear your own heart (and a little further up your breath): above the night's floor, or it never stops and says nothing
const HEART_FROM = { 1: 0.25, 2: 0.25, 3: 0.25, 4: 0.6, 5: 0.7 };
const REPOSE = {
  pym: ['sit_up', 'hand_out', 'sleep', 'face_wall'],
  edie: ['sleep', 'hand_out', 'face_wall', 'sit_up'],
  aggie: ['read', 'sit_up', 'hand_out'],
};

const pad2 = (n) => String(n | 0).padStart(2, '0');
/** 'HH:MM' → minutes on the shift's own line (after midnight keeps counting: 03:07 → 1627). */
export function clockMinutes(hhmm) {
  if (typeof hhmm === 'number') return hhmm;
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm));
  if (!m) return T_START;
  const h = +m[1];
  return (h < 12 ? h + 24 : h) * 60 + +m[2];
}
const clockString = (t) => pad2(Math.floor(t / 60) % 24) + ':' + pad2(Math.floor(t) % 60);

/** How long a line stays up (seconds of game time). The HUD is given the same number. */
export function lineSeconds(text) {
  const n = String(text || '').length;
  const cards = Math.max(1, Math.ceil(n / 90));
  return clamp(0.75 * cards + n * 0.048, 1.5, 10);
}

const warned = new Set();
function warnOnce(msg) { if (!warned.has(msg)) { warned.add(msg); console.warn('[story] ' + msg); } }
const safe = (fn, fallback) => { try { return fn(); } catch (err) { if (G.debug) console.warn('[story]', err); return fallback; } };

const _v = new THREE.Vector3(), _box = new THREE.Box3();

let story = null;

export function initStory() {
  if (story) return story;

  const mods = new Map(), tried = {};
  /** The script of a night, 'room9' or 'ending' → module | null. A dropped line is not the end of the night: about fifteen
   *  tries in 45 s, sooner when the line is back. (Browsers remember a failed address, so every retry has a new one.) */
  function loadNight(key) {
    if (!mods.has(key)) {
      mods.set(key, (async () => {
        const url = NIGHT_FILES[key];
        for (let i = 0; ; i++) {
          const n = tried[key] || 0;
          try { return await import(n ? url + '?try=' + n : url); } catch (err) {
            tried[key] = n + 1;
            if (i >= 14 || err instanceof SyntaxError) { console.error('[story] could not load ' + url, err); mods.delete(key); return null; }
            console.warn('[story] ' + url + ' did not come (' + (i + 1) + '), trying again');
            await new Promise((next) => {
              const go = () => { clearTimeout(t); window.removeEventListener('online', go); next(); };
              const t = setTimeout(go, Math.min(4000, 500 * Math.pow(1.6, i)));
              window.addEventListener('online', go);
            });
          }
        }
      })());
    }
    return mods.get(key);
  }
  /** The same, for a moment that cannot go on without it: after two seconds it says why nothing is happening. */
  async function needNight(key) {
    let there = false;
    const early = mods.has(key);                        // fetched ahead: its tries may be nearly used up, so it gets a second round
    const p = loadNight(key).then((m) => m || (early ? loadNight(key) : m)).then((m) => { there = true; return m; });
    const t = setInterval(() => { const h = hud(); if (!there && h && h.toast) safe(() => h.toast('Slow connection. Still loading\u2026', 3)); }, 2500);
    try { return await p; } finally { clearInterval(t); }
  }

  /* ------------------------------------------------------------- state */

  const S = {
    gen: 0, running: false, scope: null, ctx: null, cleanup: [],
    t: T_START, shown: -1, gates: [], gate: null, lastSnap: T_START, triggers: [],
    objective: null, wpTargets: null, wpLabel: '', wpT: 0, wpBest: null, wpShown: false, held: null,
    items: [],
    dread: 0, dreadOut: 0, floor: 0, cap: 1, gideonBonus: 0, parts: { floor: 0, door: 0, dark: 0, red: 0, gideon: 0 }, senseT: 0,
    bubble: 0, bubbleForce: null, listenLoop: null,
    hall: { dead: 0, flicker: 0, mode: 'eve' },
    fade: null,
    marks: [], mark: null, skipTarget: null, skipping: false, mute: 0,
    sayChain: Promise.resolve(), sayEpoch: 0,
    startFlags: null, touched: new Map(), lamps: new Map(), loops: new Set(), props: new Set(), actors: new Set(), taps: new Set(),
    chair: null, poseT: 0, okoroLook: false,
    baseFov: 0, fovOn: false,
  };

  const hud = () => G.hud || null;
  /** Nothing said or shown: fast-forwarding, or a timer that was scheduled during the fast-forward (ctx.after). */
  const quiet = () => S.skipping || S.mute > 0;
  const level = () => G.level || null;
  const player = () => G.player || null;

  /* ---------------------------------------------------------- positions */

  function anchorOf(name) {
    const l = level();
    const a = l && l.anchors && l.anchors.get ? l.anchors.get(name) : null;
    return a || null;
  }
  function propOf(id) {
    const l = level();
    return (l && l.props && l.props.get && l.props.get(id)) || null;
  }
  function apiOf(id) {
    const g = typeof id === 'string' ? propOf(id) : id;
    return (g && g.userData && g.userData.api) || null;
  }
  /** World position of a prop, aimed at a comfortable height near its top. */
  function propAim(g, y) {
    g.updateWorldMatrix(true, true);
    g.getWorldPosition(_v);
    const out = new THREE.Vector3(_v.x, 1.2, _v.z);
    if (y != null) { out.y = y; return out; }
    _box.setFromObject(g);
    if (Number.isFinite(_box.max.y)) {
      out.y = clamp(_box.max.y - 0.1, 1.0, 1.5);
      // a wall prop's origin is on the wall: aim at the middle of what sticks out
      out.x = clamp(out.x, _box.min.x, _box.max.x); out.z = clamp(out.z, _box.min.z, _box.max.z);
    }
    return out;
  }
  /**
   * Resolve "where": a prop id (wins), an anchor name, [candidates…], a Vector3, { x, z }, an actor or an Object3D.
   * Returns a new Vector3 (y = aim height) or null.
   */
  function posOf(at, y) {
    if (at == null) return null;
    if (Array.isArray(at)) {
      for (const c of at) { if (typeof c === 'string' && propOf(c)) return posOf(c, y); }
      for (const c of at) { const p = posOf(c, y); if (p) return p; }
      return null;
    }
    if (typeof at === 'string') {
      const g = propOf(at);
      if (g) return propAim(g, y);
      const a = anchorOf(at);
      if (a) return new THREE.Vector3(a.pos.x, y ?? 1.2, a.pos.z);
      warnOnce('unknown place "' + at + '"');
      return null;
    }
    if (at.isVector3) return new THREE.Vector3(at.x, y ?? (at.y > 0.05 ? at.y : 1.2), at.z);
    if (at.isObject3D) return propAim(at, y);
    if (at.pos && at.pos.isVector3) return new THREE.Vector3(at.pos.x, y ?? 1.2, at.pos.z);     // an actor / anchor
    if (typeof at.x === 'number' && typeof at.z === 'number') return new THREE.Vector3(at.x, y ?? (at.y > 0.05 ? at.y : 1.2), at.z);
    return null;
  }
  /** A standing place: anchor first (a prop of the same name is the thing, not where you stand). → { x, z, yaw } | null */
  function standOf(at) {
    if (at == null) return null;
    if (typeof at === 'string') {
      const a = anchorOf(at);
      if (a) return { x: a.pos.x, z: a.pos.z, yaw: a.yaw };
      const g = propOf(at);
      if (g) { g.getWorldPosition(_v); return { x: _v.x, z: _v.z, yaw: undefined }; }
      warnOnce('unknown place "' + at + '"');
      return null;
    }
    if (at.pos && at.pos.isVector3) return { x: at.pos.x, z: at.pos.z, yaw: at.yaw };
    if (at.isObject3D) { at.getWorldPosition(_v); return { x: _v.x, z: _v.z, yaw: undefined }; }
    if (typeof at.x === 'number' && typeof at.z === 'number') return { x: at.x, z: at.z, yaw: typeof at.yaw === 'number' ? at.yaw : undefined };
    return null;
  }
  const distToPlayer = (p) => { const pl = player(); return pl && p ? Math.hypot(pl.pos.x - p.x, pl.pos.z - p.z) : Infinity; };

  /* ------------------------------------------------- co-op (js/remote.js; CONTRACT3 duo, CONTRACT5 2-4 players) */
  // Solo never takes these paths: every helper checks duoOn() first and otherwise runs exactly as before.
  // duoOn: co-op with at least one other player in view (G.players[0] is always the local view)
  const duoOn = () => !!(G.net && G.net.duo && Array.isArray(G.players) && G.players.length > 1 && G.players.some((q, i) => i > 0 && q && q.pos));
  const _v2s = new THREE.Vector3();
  /** My slot on the ward (CONTRACT5: host 0 at start, guests 1-3). Older net.js: guest 1, host 0. */
  function mySlot() {
    const n = G.net;
    if (!n) return 0;
    const s = n.me && n.me.slot;
    return Number.isInteger(s) && s >= 0 && s <= 3 ? s : (n.isGuest ? 1 : 0);
  }
  // seats (CONTRACT5 §4): the offset along the seat's right hand depends on your own slot, not your role. Slot 0 sits
  // on the spot; slot 1 tries today's guest list; slot 2 the other side first; slot 3 the outer places, then any.
  // Every game resolves the slots in order 1, 2, 3 the same way (the world is the same), so no two land together.
  const SEAT_TRY = [null, [0.7, -0.7, 0.55, -0.55], [-0.7, -0.55, 0.7, 0.55], [1.4, -1.4, 1.1, -1.1, 0.7, -0.7, 0.55, -0.55]];
  function seatOffsets(spot) {
    const w = G.world, yaw = spot.yaw || 0;
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);                   // the seat's right hand
    const pos = spot.pos;
    const taken = [0], out = [0];
    for (let slot = 1; slot <= 3; slot++) {
      let got = null;
      for (const k of SEAT_TRY[slot]) {
        if (taken.some((t) => Math.abs(t - k) < 0.45)) continue;
        const x = pos.x + rx * k, z = pos.z + rz * k;
        const free = !w || ((!w.circleFree || w.circleFree(x, z, 0.22)) && (!w.segmentClear || w.segmentClear(pos.x, pos.z, x, z)));
        if (free) { got = k; break; }
      }
      out.push(got);                                                // null: no free place (slot 3 then sits on the spot)
      if (got != null) taken.push(got);
    }
    return { out, rx, rz };
  }
  /** Co-op: move a seat to this player's place beside it (CONTRACT5 "Seats"); Bed 9 is the same bed for everyone. */
  function slotSeat(spot, slot) {
    const pos = spot.pos && spot.pos.isVector3 ? spot.pos : null;
    if (!pos || !(slot > 0)) return;
    const { out, rx, rz } = seatOffsets(spot);
    const k = out[slot];
    if (k == null) { spot.guestOffset = 0; return; }                 // nothing free: on the spot (the avatar is hidden there)
    spot.pos = new THREE.Vector3(pos.x + rx * k, pos.y || 0, pos.z + rz * k);
    if (spot.exitTo && spot.exitTo.isVector3) spot.exitTo = spot.exitTo.clone().add(new THREE.Vector3(rx * k, 0, rz * k));
    spot.guestOffset = k;
  }
  // landing (skipTo / catch-up / spawn, CONTRACT5 §4): each game puts its own player at spot + OFFSET[slot]; a
  // blocked offset (circleFree 0.3 / segmentClear) gives way to the next one. Replaces "beside the host".
  // Like seats, every game resolves slots 1, 2, 3 in order the same way (the world is the same), so a place one slot
  // took is never taken again, and nobody falls back onto the host's spot while a place is open: slot 1 tries 1, 2, 3
  // (today's duo guest), slot 2 tries 2, 3, 1, slot 3 tries 3, 1, 2; then rings round the spot (a narrow corridor).
  const LAND_OFFSET = [[0, 0], [0.6, 0.9], [0.6, -0.9], [1.0, 0]];
  const LAND_MORE = [];
  for (const r of [0.7, 1.0, 1.4, 1.8]) for (let i = 0; i < 12; i++) LAND_MORE.push([+(r * Math.cos(i * Math.PI / 6)).toFixed(3), +(r * Math.sin(i * Math.PI / 6)).toFixed(3)]);
  function landSpots(x, z) {
    const w = G.world;
    const open = ([dx, dz]) => !w || ((!w.circleFree || w.circleFree(x + dx, z + dz, 0.3)) && (!w.segmentClear || w.segmentClear(x, z, x + dx, z + dz)));
    const out = [[0, 0]];
    for (let slot = 1; slot <= 3; slot++) {
      const apart = ([dx, dz]) => out.every((o) => o && Math.hypot(dx - o[0], dz - o[1]) >= 0.6);
      const order = [0, 1, 2].map((i) => LAND_OFFSET[1 + (slot - 1 + i) % 3]).concat(LAND_MORE);
      out.push(order.find((o) => apart(o) && open(o)) || null);    // null: nowhere open (on the spot, as before)
    }
    return out;
  }
  function landFor(x, z, slot = mySlot()) {
    if (!(slot > 0)) return { x, z };
    const o = landSpots(x, z)[Math.min(slot, 3)];
    return o ? { x: x + o[0], z: z + o[1] } : { x, z };
  }
  /** A position test over everyone: any player — or, with all, every player (or any one of them for 20 s). */
  function allTest(all, test) {
    const views = () => G.players.filter((q) => q && q.pos);
    if (!all) return () => views().some((q) => safe(() => test(q), false));
    let since = -1;
    return () => {
      const v = views();
      if (v.every((q) => safe(() => test(q), false))) return true;
      if (v.some((q) => safe(() => test(q), false))) { if (since < 0) since = G.time; return G.time - since >= 20; }
      since = -1;
      return false;
    };
  }

  /* -------------------------------------------------------------- clock */

  function showClock(force) {
    const minute = Math.floor(S.t + 1e-6);
    if (minute === S.shown && !force) return;
    S.shown = minute;
    story.clock.h = Math.floor(minute / 60) % 24;
    story.clock.m = minute % 60;
    const h = hud();
    if (h && h.setClock) h.setClock(S.running ? clockString(minute) : null);
    for (const [id] of WALL_CLOCKS) { const api = apiOf(id); if (api && api.setTime) safe(() => api.setTime(story.clock.h, story.clock.m)); }
    if (S.running) {
      for (const tr of S.triggers) {
        if (!tr.fired && minute >= tr.t) { tr.fired = true; safe(() => tr.fn()); }
      }
      if (S.hall.mode === 'eve' && minute >= T_2200 && minute < T_2200 + 600) lightsApi.night();
    }
  }
  function creepLimit() {
    let lim = S.gate != null ? S.gate - 1 : null;
    if (lim == null) {
      for (const g of S.gates) if (g > S.lastSnap + 0.5) { lim = g - 1; break; }
    }
    if (lim == null) lim = S.lastSnap + 9;
    if (S.t < T_0307) lim = Math.min(lim, T_0306);     // it holds at 03:06 until the night's event flips it
    return lim;
  }
  function setClockTo(hhmm, { tick = false, gate = null } = {}) {
    const t = clockMinutes(hhmm);
    S.t = t; S.lastSnap = t;
    S.gate = gate != null ? clockMinutes(gate) : null;
    showClock(true);
    if (tick && !S.skipping) {
      let best = null, bd = 14;
      for (const [id, an] of WALL_CLOCKS) { const p = posOf([id, an], 2.0); const d = distToPlayer(p); if (p && d < bd) { bd = d; best = p; } }
      safe(() => audio.play('clock_tick_loud', best ? { pos: best, volume: 1 } : { volume: 0.7 }));
    }
  }
  function updateClock(dt) {
    const lim = creepLimit();
    if (S.t < lim) { S.t = Math.min(lim, S.t + dt * CREEP); showClock(false); }
  }

  /* ------------------------------------------------------------- lights */

  function setFixture(id, on, opts) {
    const l = level();
    if (!l || !l.lights || !l.lights.get(id)) return null;
    return safe(() => l.setLight(id, on, opts), null);
  }
  function applyHall(instant) {
    const l = level();
    if (!l || !l.lights) return;
    const H = S.hall, night = H.mode === 'night', day = H.mode === 'day';
    const soft = G.settings && G.settings.reduceFlashes;
    for (let i = 1; i <= 10; i++) {
      const id = 'P' + i, f = l.lights.get(id);
      if (!f) continue;
      const dead = i > 10 - H.dead;
      setFixture(id, !dead, { flicker: !dead && i === H.flicker ? (soft ? 0.25 : 0.7) : 0, broken: false, instant: !!instant });
      f.intensity = (f.base ?? 1) * (night ? 0.45 : 1);
    }
    for (const id of CORRIDOR_PANELS) { const f = l.lights.get(id); if (f) f.intensity = (f.base ?? 1) * (night ? 0.6 : 1); }
    for (const id of BAY_PANELS) { const f = l.lights.get(id); if (f) f.intensity = (f.base ?? 0.55) * (day ? 1.7 : 1); }
  }
  const lightsApi = {
    /** deadFromEast: how many hall panels are dead, counted from P10 westward; flickerIndex: the panel (1..10) that flickers, 0 = none. */
    setHall(deadFromEast = 0, flickerIndex = 0, { instant = false } = {}) {
      S.hall.dead = clamp(deadFromEast | 0, 0, 10); S.hall.flicker = flickerIndex | 0;
      applyHall(instant);
    },
    /** Evening: every live panel at 100% (20:47 → 22:00). */
    eve(opts) { S.hall.mode = 'eve'; applyHall(opts && opts.instant); },
    /** Night mode: hall panels at 45% (automatic when the clock passes 22:00). */
    night(opts) { if (S.hall.mode === 'day') return; S.hall.mode = 'night'; applyHall(opts && opts.instant); },
    /** "Days like it bright": every live panel to 100%, bays up. */
    day(opts) { S.hall.mode = 'day'; applyHall(opts && opts.instant); },
    get mode() { return S.hall.mode; },
  };
  function resetLights() {
    const l = level();
    if (!l || !l.lights) return;
    safe(() => fixtureApi.blackout(false, { instant: true }));
    for (const d of LIGHTS) {
      const f = l.lights.get(d.id);
      if (!f) continue;
      safe(() => l.setLight(d.id, d.on !== false, { flicker: 0, broken: !!d.broken, instant: true }));
      if (f.base != null) f.intensity = f.base;
    }
    S.hall.dead = 0; S.hall.flicker = 0; S.hall.mode = 'eve';
  }

  /* -------------------------------------------------------------- doors */

  function resetDoors() {
    const l = level();
    if (!l || !l.doors) return;
    for (const d of l.doors.values()) {
      d.promptOverride = null; d.canPlayerOpen = null; d.onPlayerUse = null;
      if (d.interact) d.interact.enabled = true;
      safe(() => d.setLocked(!!(d.data && d.data.locked)));
      const want = !!(d.data && d.data.startOpen) && !d.exterior;
      safe(() => { if (want) d.open('script', { instant: true, silent: true }); else if (d.amount > 0.001 || d.isOpen) d.close('script', { instant: true, silent: true }); });
    }
  }

  /* ------------------------------------------------------- props, lamps */

  /** Remember where a level prop was before the night moves / hides it (put back on stop). */
  function touch(g) {
    if (!g || S.touched.has(g)) return g;
    S.touched.set(g, { parent: g.parent, pos: g.position.clone(), quat: g.quaternion.clone(), scale: g.scale.clone(), visible: g.visible });
    return g;
  }
  function restoreTouched() {
    for (const [g, s] of S.touched) {
      safe(() => {
        if (s.parent && g.parent !== s.parent) s.parent.add(g);
        g.position.copy(s.pos); g.quaternion.copy(s.quat); g.scale.copy(s.scale); g.visible = s.visible;
      });
    }
    S.touched.clear();
  }
  /** Put an object at a world position / yaw whatever its parent is. */
  function placeWorld(g, x, y, z, yaw) {
    touch(g);
    const p = g.parent;
    _v.set(x, y, z);
    if (p) { p.updateWorldMatrix(true, false); p.worldToLocal(_v); }
    g.position.copy(_v);
    if (yaw != null) g.rotation.set(0, yaw, 0);
  }

  function lampApi(id) {
    const l = level();
    if (!l) return null;
    const key = String(id).replace(/^lamp_/, '');
    return (l.lampFor && l.lampFor(key)) || apiOf(id) || null;
  }
  function setLamp(id, state) {
    const key = String(id).replace(/^lamp_/, '');
    const api = lampApi(key);
    const rec = S.lamps.get(key) || { buzz: null };
    if (rec.buzz && state !== 'red') { rec.buzz.stop(0.3); rec.buzz = null; }
    if (api && api.setState) safe(() => api.setState(state || 'off'));
    if (state === 'red' && !rec.buzz && !S.skipping) {
      const p = posOf(['lamp_' + key, key], 2.3);
      if (p) rec.buzz = safe(() => audio.loop('call_buzz', { pos: p, volume: 0.5 }), null);
    }
    if (!state || state === 'off') S.lamps.delete(key); else S.lamps.set(key, rec);
    return !!api;
  }
  function lampsOff() {
    for (const [key, rec] of S.lamps) {
      if (rec.buzz) rec.buzz.stop(0.2);
      const api = lampApi(key);
      if (api && api.setState) safe(() => api.setState('off'));
    }
    S.lamps.clear();
  }

  /* ------------------------------------------------------ objective, HUD */

  function setObjective(text, target) {
    S.objective = text == null || text === '' ? null : String(text);
    const h = hud();
    if (h && h.setObjective) h.setObjective(S.objective);
    if (target !== undefined) setWaypoint(target);
    else if (S.objective == null) setWaypoint(null);
    if (S.objective) {
      events.emit('objective', { id: S.mark, text: S.objective });
      if (!S.skipping) safe(() => audio.play('chime', { volume: 0.3 }));
    }
  }
  /** One place (prop id / anchor / [prop, anchor] / Vector3 / actor / Object3D), or null. */
  function setWaypoint(target, label = '') { setWaypoints(target == null ? null : [target], label); }
  /** Several places: the diamond sits on the nearest one (the obs round). */
  function setWaypoints(list, label = '') {
    S.wpLabel = label || '';
    S.wpTargets = list && list.length
      ? list.map((t) => (t && (t.isObject3D || (t.character && t.character.group)) ? t : posOf(t, 1.35))).filter(Boolean)
      : null;
    S.wpBest = null; S.wpT = 0;
    pickWaypoint();
  }
  function wpPos(t, out) {
    if (t.character && t.character.group) { out.set(t.pos.x, 1.25, t.pos.z); return out; }
    if (t.isObject3D) { t.getWorldPosition(out); if (out.y < 0.5) out.y = 1.25; return out; }
    return out.copy(t);
  }
  const _wp = new THREE.Vector3(), _wp2 = new THREE.Vector3(), wpVec = new THREE.Vector3();
  function pickWaypoint() {
    const h = hud();
    if (!h || !h.setWaypoint) return;
    const list = S.wpTargets;
    if (!list || !list.length) { if (S.wpBest !== null || S.wpShown) { S.wpShown = false; h.setWaypoint(null); } S.wpBest = null; return; }
    let best = null, bd = Infinity;
    for (const t of list) {
      const d = distToPlayer(wpPos(t, _wp2));
      if (d < bd) { bd = d; best = t; }
    }
    wpPos(best, wpVec);
    if (best !== S.wpBest || !S.wpShown) { S.wpBest = best; S.wpShown = true; h.setWaypoint(wpVec, S.wpLabel); }
  }

  function paintItems() {
    const h = hud();
    if (h && h.setItems) h.setItems(S.items.map((i) => ({ id: i.id, count: i.count })));
  }
  function setItem(id, on, count) {
    const i = S.items.findIndex((it) => it.id === id);
    if (on === false || on === 0) { if (i >= 0) S.items.splice(i, 1); }
    else if (i >= 0) S.items[i].count = count ?? S.items[i].count;
    else S.items.push({ id, count });
    paintItems();
  }

  /* -------------------------------------------------------------- dread */

  function redLampOn() {
    const l = level();
    const f = l && l.lights && l.lights.get('R9_in_use');
    return !!(f && f.on);
  }
  function senseDread() {
    const p = player(), l = level(), P = S.parts;
    P.floor = S.floor; P.door = 0; P.dark = 0; P.red = 0; P.gideon = 0;
    if (!p || !l) return;
    if (p.pos.x < 90) {
      const d = Math.hypot(p.pos.x - R9_DOOR.x, p.pos.z - R9_DOOR.z);
      if (d < 12) P.door = 0.4 * (1 - d / 12);
    }
    if (!p.torchLit && l.lightAt && safe(() => l.lightAt(p.pos.x, p.pos.z), 1) < 0.1) P.dark = 0.15;
    if (redLampOn()) P.red = 0.15;
    if (S.gideonBonus > 0) {
      const g = G.actors && G.actors.get && G.actors.get('gideon');
      if (g && g.visible !== false && p.canSee) {
        _v.set(g.pos.x, 1.5, g.pos.z);
        if (safe(() => p.canSee(_v, 40), false)) P.gideon = S.gideonBonus;
      }
    }
  }
  const HEART = { from: 0.25, breathFrom: 0.6 };
  function updateDread(dt) {
    if (S.dreadOwn) return;
    S.senseT -= dt;
    if (S.senseT <= 0) { S.senseT = 0.25; senseDread(); }
    const P = S.parts;
    const target = Math.min(S.cap, P.floor + P.door + P.dark + P.red + P.gideon);
    if (target > S.dread) S.dread = Math.min(target, S.dread + dt * 0.5);
    else S.dread = Math.max(target, S.dread - dt * 0.05);
    const v = S.dreadOut = clamp01(Math.min(S.dread, S.cap));
    story.dread = v;
    HEART.from = S.heartOff ? 2 : HEART_FROM[G.night] || 0.25;
    HEART.breathFrom = S.heartOff ? 2 : Math.max(0.6, HEART.from + 0.05);
    safe(() => audio.setDread(v, HEART));
    fx.fear = v * 0.85;
    fx.vignette = 1 + 0.35 * v;
    const cam = G.camera;
    if (cam && cam.isPerspectiveCamera) {
      if (!S.baseFov) S.baseFov = cam.fov;
      if (v > 0.02) {
        cam.fov = S.baseFov + 1.5 * v * Math.sin(G.time * 0.9);
        cam.updateProjectionMatrix(); S.fovOn = true;
      } else if (S.fovOn) { cam.fov = S.baseFov; cam.updateProjectionMatrix(); S.fovOn = false; }
    }
  }
  function resetDread() {
    S.dread = 0; S.dreadOut = 0; story.dread = 0;
    safe(() => audio.setDread(0));
    fx.fear = 0; fx.vignette = 1;
    const cam = G.camera;
    if (cam && S.baseFov && S.fovOn) { cam.fov = S.baseFov; cam.updateProjectionMatrix(); }
    S.fovOn = false;
  }

  /* ------------------------------------------------ the silence bubble */

  function updateBubble() {
    const p = player();
    let want = 0;
    if (S.bubbleForce != null) want = clamp01(S.bubbleForce);
    else if (p) {
      if (p.room === 'room9_lobby') want = 1;
      else if (p.room === 'corr_main') want = clamp01(4 - Math.hypot(p.pos.x - R9_DOOR.x, p.pos.z - R9_DOOR.z));
    }
    if (Math.abs(want - S.bubble) > 0.02 || (want === 0) !== (S.bubble === 0)) {
      S.bubble = want;
      safe(() => audio.duck(want, 0.5));
    }
  }

  /* --------------------------------------------- patients, the wheelchair */

  function updatePatients(dt) {
    S.poseT -= dt;
    if (S.poseT > 0 || !S.ctx) return;
    S.poseT = 1;
    const p = player();
    if (!p) return;
    for (const id in S.ctx.cast) {
      const a = S.ctx.cast[id];
      if (!a || !a.bedPose || a.visible === false) continue;
      if (id === 'okoro') {
        const inBay = p.room === 'bay_b';
        if (inBay !== S.okoroLook) { S.okoroLook = inBay; safe(() => a.lookAt(inBay ? 'player' : null)); }
        continue;
      }
      const poses = a.poses || REPOSE[id];
      if (!poses || a.repose === false) continue;
      _v.set(a.pos.x, 1.0, a.pos.z);
      const seen = Math.hypot(p.pos.x - a.pos.x, p.pos.z - a.pos.z) < 30 && safe(() => p.canSee(_v, 30), false);
      a._unseen = seen ? 0 : (a._unseen || 0) + 1;
      if (a._unseen > 20) {
        a._unseen = 0;
        const options = poses.filter((n) => n !== a.bedPose);
        if (options.length) safe(() => a.setBedPose(options[(Math.random() * options.length) | 0]));
      }
    }
  }

  function chairGroup(create) {
    if (S.chair && S.chair.group && S.chair.group.parent) return S.chair.group;
    let g = propOf('wheelchair_main');
    if (!g && create && level()) {
      g = safe(() => level().spawnProp('wheelchair', { id: 'wheelchair_story', room: 'store', x: 40.2, z: 19.6 }), null);
      if (g) S.props.add(g);
    }
    if (!g) return null;
    S.chair = { group: g, turned: S.chair ? S.chair.turned : false, away: 0, extras: S.chair ? S.chair.extras : [] };
    return g;
  }
  /** Park the ward's wheelchair somewhere (null hides it). opts { yaw, blanket: true (folded on the seat) }. */
  function setWheelchair(at, { yaw, blanket = false } = {}) {
    const g = chairGroup(at != null);
    if (!g) return null;
    for (const e of S.chair.extras) removeProp(e);
    S.chair.extras = [];
    touch(g);
    if (at == null) { g.visible = false; return g; }
    const p = standOf(at);
    if (!p) return g;
    g.visible = true;
    const rot = yaw != null ? yaw : (p.yaw != null ? p.yaw : g.rotation.y);
    placeWorld(g, p.x, 0, p.z, rot);
    if (blanket && level()) {
      const b = safe(() => level().spawnProp('blanket_folded', { room: level().roomAt(p.x, p.z) || undefined, x: p.x, z: p.z, y: 0.5, rot }), null);
      if (b) { S.props.add(b); S.chair.extras.push(b); }
    }
    return g;
  }
  function updateChair(dt) {
    const c = S.chair, p = player(), l = level();
    if (!c || c.turned || !c.group || !c.group.visible || !p || !l || G.night < 2) return;      // Monday is left alone
    c.group.getWorldPosition(_v);
    if (l.roomAt(_v.x, _v.z) !== 'corr_main') return;
    const room = p.room && l.rooms ? l.rooms.get(p.room) : null;
    if (!room || p.room === 'corr_main') { c.away = 0; return; }
    c.away += dt;
    if (c.away < 8) return;
    _v.y = 0.8;
    if (safe(() => p.canSee(_v, 40), false)) return;
    c.turned = true;
    touch(c.group);
    c.group.rotation.y = Math.atan2(-(room.cx - _v.x), -(room.cz - _v.z));      // never seen moving
  }

  /* ------------------------------------------------------- spawned things */

  function removeProp(g) {
    if (!g) return;
    S.props.delete(g);
    if (S.held === g) holdItem(null);
    safe(() => { if (!(level() && level().removeProp(g))) g.removeFromParent(); });
    g.removeFromParent();
  }
  /** Carry a prop in the lower right of the view (null puts it away). */
  function holdItem(g) {
    S.held = g || null;
    const p = player();
    if (p && p.holdItem) safe(() => p.holdItem(g || null));
  }

  /* --------------------------------------------------------------- fade */

  function fadeTo(to, seconds) {
    to = clamp01(to);
    if (S.fade && S.fade.resolve) { const r = S.fade.resolve; S.fade = null; r(); }
    if (!(seconds > 0) || S.skipping || Math.abs(fx.fade - to) < 0.002) { fx.fade = to; S.fade = null; return Promise.resolve(); }
    return new Promise((resolve) => { S.fade = { from: fx.fade, to, t: 0, dur: seconds, resolve }; });
  }
  function updateFade(dt) {
    const f = S.fade;
    if (!f) return;
    f.t += dt;
    const k = clamp01(f.t / f.dur);
    fx.fade = lerp(f.from, f.to, k * k * (3 - 2 * k));
    if (k >= 1) { S.fade = null; fx.fade = f.to; const r = f.resolve; f.resolve = null; if (r) r(); }
  }

  /* ------------------------------------------------------------- speech */

  const voiceIdOf = (who) => TEXT.SPEAKER_IDS[who] || String(who || '').toLowerCase();

  /**
   * One line: subtitle + the recorded voice (js/voices.js). Resolves after the line's time (game seconds). A spoken line
   * lasts as long as its clip: the length comes from the table, never from whether the file is here, so co-op stays in step.
   */
  function speak(who, text, { actor = null, mode = null, seconds = 0, gap = 0.18, thought = false, pad = false, style = null } = {}) {
    if (!text || quiet()) return Promise.resolve();
    const scope = S.scope;
    const c = thought || pad || !G.voices ? null : G.voices.clip(who, text);
    const secs = seconds > 0 ? seconds : c ? Math.max(c.d + 0.35, text.length / 24, 1.2) : Math.max(lineSeconds(text), pad ? 3.0 : 0);
    const h = hud();
    if (thought) {
      if (h && h.thought) h.thought(text, { seconds: secs });
    } else {
      const id = voiceIdOf(who);
      const a = actor || (S.ctx && S.ctx.cast[id]) || null;
      let pos = null;
      if (a && a.character && a.visible !== false) {
        pos = safe(() => a.character.headWorldPos(new THREE.Vector3()), null);
        if (!mode && distToPlayer(a.pos) > 11) mode = 'distant';
        if (!mode && a.variant === 'gideon_r9') mode = 'masked';      // Room 9: he speaks through the mask
      }
      const st = style || (mode === 'distant' ? { distant: true } : mode === 'muffled' ? { small: true, grey: true } : null);
      if (h && h.subtitle) h.subtitle(pad ? who + ' (pad)' : who, text, st ? { seconds: secs, ...st } : { seconds: secs });
      if (pad) safe(() => audio.play('paper', pos ? { pos, volume: 0.8 } : { volume: 0.6 }));
      else {
        const flat = mode === 'pa' || mode === 'phone' || who === 'CASEY';
        safe(() => G.voices.say(who, text, { mode: mode || 'near', pos: flat ? undefined : pos || undefined, actorId: a ? a.id : id }));
      }
      if (a && a.lookAt && who !== 'CASEY' && !a.bedPose && a.autoLook !== false) safe(() => a.lookAt('player'));
    }
    return scope ? scope.sleep(secs + gap) : Promise.resolve();
  }
  function sayOne(entry, opts) {
    let e = entry;
    if (typeof entry === 'string') {
      e = TEXT.line(entry);
      if (!e) { warnOnce('unknown line "' + entry + '"'); return Promise.resolve(); }
    }
    if (!e || !e.text) return Promise.resolve();
    const note = e.note || null;
    const mode = opts.mode || (note === 'pa' || note === 'phone' || note === 'distant' || note === 'muffled' || note === 'whisper' ? note : null);
    return speak(e.who || opts.who || '', e.text, { actor: opts.actor, mode, seconds: opts.seconds, gap: opts.gap, thought: note === 'thought' || opts.thought, pad: note === 'pad', style: opts.style });
  }
  function say(ids, opts = {}) {
    if (quiet()) return Promise.resolve();
    const list = Array.isArray(ids) ? ids : [ids];
    const scope = S.scope;
    if (G.voices) safe(() => G.voices.prefetch(list.slice(0, 3)));
    // { cut: true }: what is being said stops and what is waiting to be said is dropped; this comes next, now.
    // { unless: fn }: asked when its turn comes; true = the moment has gone, it is not said
    // { drop: true }: whoever is speaking finishes the sentence; what was still waiting behind it is not said
    if (opts.cut) cutSpeech(); else if (opts.drop) S.sayEpoch++;
    const epoch = S.sayEpoch;
    const run = async () => {
      for (let i = 0; i < list.length; i++) {
        if (scope && scope.cancelled) return;
        if (epoch !== S.sayEpoch || (opts.unless && safe(opts.unless, false))) return;
        if (i > 0 && G.voices) safe(() => G.voices.prefetch(list.slice(i + 1, i + 3)));
        await sayOne(list[i], opts);
      }
    };
    // { now: true }: barge in at once instead of queuing behind the lines/PA already waiting (a grab, a scream)
    if (opts.now) { const q = run(); S.sayChain = Promise.all([S.sayChain, q]); return opts.wait === false ? Promise.resolve() : guard(q); }   // (what comes next waits for it too)
    const p = (S.sayChain = S.sayChain.then(run, run));
    return opts.wait === false ? Promise.resolve() : guard(p);
  }
  /** Whoever is speaking stops; every line and announcement still waiting its turn is dropped. */
  function cutSpeech() {
    S.sayEpoch++;
    S.sayChain = Promise.resolve();
    if (G.voices && G.voices.stop) safe(() => G.voices.stop(0.08));
  }
  /** opts: wait, seconds, cut and unless (as say()), onStart (called as the words begin, after the chime). */
  async function announce(id, opts = {}) {
    const e = typeof id === 'string' ? TEXT.line(id) : id;
    if (!e || quiet()) return;
    if (G.voices && e.voice !== false) safe(() => G.voices.prefetch([e]));
    if (opts.cut) cutSpeech();
    const epoch = S.sayEpoch;
    const gone = () => epoch !== S.sayEpoch || !!(opts.unless && safe(opts.unless, false));
    const run = async () => {
      if (gone()) return;
      safe(() => audio.play('pa_chime', { volume: 0.7 }));
      await S.scope.sleep(1.3);
      if (epoch !== S.sayEpoch) return;
      if (opts.onStart) safe(opts.onStart);
      const c = e.voice !== false && G.voices ? G.voices.clip(e.who, e.text) : null;
      const secs = opts.seconds || (c ? Math.max(c.d + 0.6, e.text.length / 24) : lineSeconds(e.text) + 0.6);
      const h = hud();
      if (h && h.subtitle) h.subtitle('PA', e.text, { seconds: secs });
      if (e.voice !== false) safe(() => G.voices.say(e.who, e.text, { mode: 'pa', actorId: voiceIdOf(e.who) }));
      else safe(() => audio.play('pa_open', { volume: 0.7 }));
      await S.scope.sleep(secs + 0.2);
    };
    const p = (S.sayChain = S.sayChain.then(run, run));
    return opts.wait === false ? undefined : guard(p);
  }

  /** A promise that only settles while the night that awaited it is still running. */
  function guard(p, timeout) {
    const scope = S.scope;
    return new Promise((resolve) => {
      let done = false;
      const finish = (v) => { if (done || !scope || scope.cancelled) return; done = true; resolve(v); };
      Promise.resolve(p).then(finish, (err) => { console.error('[story]', err); finish(undefined); });
      if (timeout > 0 && scope) scope.after(timeout, () => finish(false));
    });
  }

  /* ------------------------------------------------- Room 9's outer door */

  /** The default for every night: "Locked. (Good.)", then "Listen" — a faint waltz and nothing else. */
  function armRoom9Door(ctx) {
    const l = level();
    const door = l && l.doors && l.doors.get('d_9_outer');
    if (!door) return;
    let listenUntil = -1, busy = false;
    door.setLocked(true);
    door.promptOverride = () => (busy || G.time < listenUntil ? TEXT.SPECIAL.r9Listen : TEXT.SPECIAL.r9OuterLocked);
    door.onPlayerUse = () => {
      if (busy) return true;
      if (G.time >= listenUntil) { listenUntil = G.time + 9; safe(() => door.rattle('player')); return true; }
      busy = true; listenUntil = -1;
      const p = new THREE.Vector3(49.6, 1.3, 13.5);
      const lp = safe(() => audio.loop('radio_waltz', { pos: p, volume: 0.55, muffled: true, bubble: true }), null);
      if (lp) S.loops.add(lp);
      S.listenLoop = lp;
      events.emit('story:listen', { night: ctx.night });
      ctx.after(7.5, () => { if (lp) { lp.stop(1.5); S.loops.delete(lp); } S.listenLoop = null; busy = false; });
      return true;
    };
    const back = l.doors.get('d_9_back');
    if (back && back.interact) back.interact.enabled = false;      // no handle on the lobby side
  }

  /* ---------------------------------------------------------------- ctx */

  function makeCtx(night, scope) {
    const skipNow = () => S.skipping && !scope.cancelled;
    const ctx = {
      night, scope, text: TEXT, cast: {},
      get level() { return level(); },
      get player() { return player(); },
      get hud() { return hud(); },
      get skipping() { return S.skipping; },
      audio,

      /* ---- time ---- */
      sleep(s) { return skipNow() ? Promise.resolve() : scope.sleep(s); },
      until(fn, timeout) { return skipNow() ? Promise.resolve(safe(fn, false) || true) : scope.until(fn, timeout); },
      // fast-forward: the time has already passed — the callback runs on the next tick (the world changes it makes
      // still happen) but quietly: no lines, PA, cards, toasts, tutorials or sounds after the skip has landed
      after(s, fn) {
        if (!skipNow()) return scope.after(s, fn);
        return scope.after(0, () => { S.mute++; try { return fn(); } finally { S.mute--; } });
      },
      every(s, fn) { return scope.every(s, fn); },
      event(name, filter) { return skipNow() ? Promise.resolve(null) : scope.event(name, filter); },
      on(name, fn) { return scope.on(name, fn); },
      /** Await a promise from outside ctx (actors, hud, audio) safely; optional timeout in game seconds → false. */
      wait(p, timeout) { return skipNow() ? Promise.resolve(true) : guard(p, timeout); },
      when(fn, timeout) { return ctx.until(fn, timeout); },

      /* ---- speech ---- */
      say,
      think(id) { return say(typeof id === 'string' && TEXT.line(id) ? id : { who: 'CASEY', text: String(id), note: 'thought' }, { thought: true }); },
      pa(id, opts) { return announce(id, opts); },
      /** Look text: a small centred thought. */
      look(text, seconds) {
        if (!text || quiet()) return Promise.resolve();
        const secs = seconds || lineSeconds(text);
        const h = hud();
        if (h && h.thought) h.thought(text, { seconds: secs });
        return scope.sleep(secs);
      },

      /* ---- goals ---- */
      objective: setObjective,
      waypoint: setWaypoint,
      /** The diamond follows the nearest of several places. */
      waypoints: setWaypoints,
      lamp: setLamp,
      /**
       * A task interactable. Resolves when used (true) — or false on `timeout`. The returned promise also has
       * .handle (the interactable), .done (bool) and .cancel(). `at` is a prop id, an anchor name, [prop, anchor],
       * a Vector3, an actor or an Object3D (followed live). `lamp`: a call lamp lit amber while the task is open.
       */
      tap({ id = 'task', at, prompt = 'Use', hold = 0, radius = 2.5, priority = 5, lamp = null, once = true, enabled = true,
            y, angle = 0.6, los = true, onUse = null, timeout = 0, remoteOk = null } = {}) {
        let handle = null, finished = false, resolveFn = null;
        const live = at && (at.isObject3D || (at.character && at.character.group)) ? at : null;
        const fixed = live ? null : posOf(at, y);
        if (!live && !fixed) { warnOnce('tap "' + id + '" has no place: completing it'); const done = scope.sleep(0.5).then(() => true); done.done = true; done.cancel = () => {}; done.handle = null; return done; }
        const pos = live
          ? () => (live.character ? _wp.set(live.pos.x, y ?? 1.15, live.pos.z) : wpPos(live, _wp))
          : fixed || new THREE.Vector3(0, -99, 0);
        const _t = new THREE.Vector3();
        const visible = () => {
          if (finished) return false;
          if (typeof enabled === 'function' ? !enabled() : !enabled) return false;
          if (!los) return true;
          const pl = player(), w = G.world;
          if (!pl || !w || !w.segmentClear) return true;
          const t = typeof pos === 'function' ? _t.copy(pos()) : pos;
          const dx = pl.pos.x - t.x, dz = pl.pos.z - t.z, d = Math.hypot(dx, dz);
          if (d < 0.75) return true;
          const k = 0.45 / d;                                       // step off the wall / out of the prop itself
          const sx = t.x + dx * k, sz = t.z + dz * k;
          // …but never through the wall: a clipboard on the far side of a thin one is not in reach from this side
          // (hung on that wall, its middle may lie a little inside it: then it belongs to the side it is nearer to)
          const mySide = (b) => {
            if (b.tag !== 'wall') return true;
            if (t.x < b.minX || t.x > b.maxX || t.z < b.minZ || t.z > b.maxZ) return false;
            const ax = b.maxX - b.minX < b.maxZ - b.minZ, off = ax ? t.x - (b.minX + b.maxX) / 2 : t.z - (b.minZ + b.maxZ) / 2;
            return Math.abs(off) < 0.01 || off * (ax ? dx : dz) > 0;
          };
          return w.segmentClear(pl.pos.x, pl.pos.z, sx, sz) && w.segmentClear(sx, sz, t.x, t.z, { ignore: mySide });
        };
        const end = (value) => {
          if (finished) return;
          finished = true; promise.done = true;
          if (handle) { removeInteractable(handle); S.taps.delete(handle); }
          if (lamp) setLamp(lamp, 'off');
          if (resolveFn) resolveFn(value);
        };
        const promise = new Promise((resolve) => { resolveFn = resolve; });
        promise.done = false;
        promise.cancel = () => end(false);
        // fast-forward: a task completes itself; a standing prompt (once: false — look texts, readables) is still put up
        if (skipNow() && once) { finished = true; promise.done = true; resolveFn(true); promise.handle = null; return promise; }
        handle = addInteractable({
          id, pos, prompt, hold, radius, angle, priority, needsLOS: false, enabled: visible,
          onInteract: (h) => {
            if (onUse && safe(() => onUse(h), undefined) === false) return;
            if (once) end(true);
          },
        });
        // duo (remote.js): a task is shared by its id — the partner completing it completes it here, whatever the
        // local player's distance / line of sight (standing prompts, once: false, are never shared)
        handle.share = !!once;
        // remoteOk (optional fn): when the partner's completion may land here — for a task whose `enabled` holds a
        // local-only step (Room 9: "you pressed the door once"), so the partner's use applies now, not at your press
        handle.canRemote = () => !finished && (typeof remoteOk === 'function' ? !!safe(remoteOk, false)
          : typeof enabled === 'function' ? !!safe(enabled, false) : !!enabled);
        S.taps.add(handle);
        promise.handle = handle;
        if (lamp) setLamp(lamp, 'amber');
        if (timeout > 0) scope.after(timeout, () => end(false));
        return promise;
      },
      /** Either player within dist (duo); { all: true }: every player — or one of them for 20 s (CONTRACT3). */
      near(at, dist = 2, { timeout, all = false } = {}) {
        if (skipNow()) return Promise.resolve(true);
        const live = at && at.pos && at.pos.isVector3 ? at : null;
        const p = live ? null : standOf(at) || posOf(at);
        if (!live && !p) return Promise.resolve(false);
        if (!duoOn()) return scope.until(() => distToPlayer(live ? live.pos : p) <= dist, timeout);
        return scope.until(allTest(all, (q) => Math.hypot(q.pos.x - (live ? live.pos : p).x, q.pos.z - (live ? live.pos : p).z) <= dist), timeout);
      },
      inRoom(id, { timeout, all = false } = {}) {
        if (skipNow()) return Promise.resolve(true);
        const ids = Array.isArray(id) ? id : [id];
        if (!duoOn()) return scope.until(() => { const p = player(); return !!p && ids.includes(p.room); }, timeout);
        return scope.until(allTest(all, (q) => ids.includes(q.room)), timeout);
      },
      inZone(id, { timeout, all = false } = {}) {
        if (skipNow()) return Promise.resolve(true);
        if (!duoOn()) return scope.until(() => { const p = player(), l = level(); return !!(p && l && l.zoneContains(id, p.pos.x, p.pos.z)); }, timeout);
        return scope.until(allTest(all, (q) => { const l = level(); return !!(l && l.zoneContains(id, q.pos.x, q.pos.z)); }), timeout);
      },
      /** LOOK(target): true once the player (duo: either player) looks at it, false when `fallback` seconds pass first. */
      lookAt(target, { angle = 0.35, dist = 30, fallback = 8 } = {}) {
        if (skipNow()) return Promise.resolve(false);
        const live = target && target.character ? target : null;
        const t = live ? null : (target && target.isObject3D ? target : posOf(target, 1.4));
        if (!live && !t) return scope.sleep(fallback).then(() => false);
        return scope.until(() => {
          const p = player();
          if (!p || !p.isLookingAt) return false;
          const aim = live ? _v.set(live.pos.x, 1.3, live.pos.z) : t;
          if (safe(() => p.isLookingAt(aim, angle, dist), false)) return true;
          if (!duoOn() || !G.remote || !G.remote.remoteLooksAt) return false;
          const v = aim.isVector3 ? aim : aim.getWorldPosition(_v2s);
          return G.players.some((r, i) => i > 0 && r && r.pos && r.local !== true && safe(() => G.remote.remoteLooksAt(r, v, angle, dist), false));
        }, fallback).then((v) => !!v);
      },
      /** Co-op: true while two to four people are on the shift (CONTRACT3 / CONTRACT5). Solo: false. */
      get duo() { return duoOn(); },
      /** How many are on the shift, me included (solo 1). */
      get size() { return duoOn() ? Math.max(2, (G.net && G.net.size) | 0 || G.players.filter((q) => q && q.pos).length) : 1; },
      /** My own view in ctx.players (solo: the player). */
      get me() { const l = this.players; return l.find((q) => q && q.local !== false) || l[0] || player(); },
      /** The host's view (by net.hostId; solo: the player). Whoever the host is now: it follows a migration. */
      get host() {
        const l = this.players, n = G.net;
        if (!duoOn() || !n) return l[0] || player();
        const hid = n.hostId || (n.isHost ? n.me && n.me.id : n.peer && n.peer.id);
        return l.find((q) => q && hid != null && q.id === hid) || (n.isHost ? l.find((q) => q && q.local !== false) : l.find((q) => q && q.local === false)) || l[0] || player();
      },
      /** My slot on the ward (0-3; solo 0). */
      get slot() { return duoOn() ? mySlot() : 0; },
      /** Co-op landing: (x, z) moved by this player's slot offset (solo / slot 0: unchanged). */
      landing(x, z) { return duoOn() ? landFor(x, z) : { x, z }; },
      /** Everyone on the shift: solo [G.player]; duo [{ local, pos, yaw, room, name, torch, hidden, seated, canSee … }, …]. */
      get players() { return G.remote && G.remote.players ? G.remote.players() : (player() ? [player()] : []); },

      /* ---- clock ---- */
      /** Snap the clock (digits roll). tick: one loud tick. gate: the time the creep must not reach before the next snap. */
      clock(hhmm, opts) { setClockTo(hhmm, opts || {}); },
      /** The night's task times in order: between snaps the clock creeps toward the next one and stops a minute short. */
      gates(list) { S.gates = (list || []).map(clockMinutes).sort((a, b) => a - b); },
      /** Run fn when the clock reaches hhmm (snap or creep). */
      atClock(hhmm, fn) { S.triggers.push({ t: clockMinutes(hhmm), fn, fired: false }); },
      clockText() { return clockString(S.t); },
      get minutes() { return S.t; },

      /* ---- things ---- */
      item: setItem,
      hasItem(id) { return S.items.some((i) => i.id === id); },
      flag(name, value) { if (value !== undefined) G.flags[name] = value; return G.flags[name]; },
      /** A night-scoped prop (removed when the night ends). `at`: anchor / prop id / Vector3 / { x, z }. */
      prop(type, { at, id = null, rot, y = 0, opts, room, wall, snap } = {}) {
        const l = level();
        const p = standOf(at) || { x: 0, z: 0 };
        if (!l) return null;
        const g = safe(() => l.spawnProp(type, { id, room: room || l.roomAt(p.x, p.z) || undefined, x: p.x, z: p.z, rot: rot ?? p.yaw ?? 0, y, opts, wall, snap }), null);
        if (g) S.props.add(g);
        return g;
      },
      removeProp,
      /** Show a prop in the player's hand (lower right); null puts it away. It goes back where it was. */
      hold: holdItem,
      api: apiOf,
      propGroup: propOf,
      touch,
      place: placeWorld,
      pos: posOf,
      stand: standOf,
      anchor: anchorOf,
      /**
       * Change a door for the night (everything is put back when the night ends).
       * { locked, open: true|false, ajar: 0..1, prompt: string | fn | null, canOpen: fn | null, onUse: fn | null, enabled, instant, by }
       */
      door(id, o = {}) {
        const l = level();
        const d = l && l.doors && l.doors.get(id);
        if (!d) { warnOnce('unknown door "' + id + '"'); return null; }
        if (!o) return d;
        if ('locked' in o) safe(() => d.setLocked(!!o.locked));
        if ('prompt' in o) d.promptOverride = o.prompt || null;
        if ('canOpen' in o) d.canPlayerOpen = o.canOpen || null;
        if ('onUse' in o) d.onPlayerUse = o.onUse || null;
        if ('enabled' in o && d.interact) d.interact.enabled = o.enabled;
        const how = { instant: !!o.instant || S.skipping, silent: !!o.silent || S.skipping, slam: !!o.slam, side: o.side };
        if (o.ajar != null) safe(() => d.setAjar(o.ajar, how));
        else if (o.open === true) safe(() => d.open(o.by || 'script', how));
        else if (o.open === false) safe(() => d.close(o.by || 'script', how));
        return d;
      },
      /** Switch one fixture for the night: light('BA1', false, { instant, flicker, broken, intensity (× base) }). */
      light(id, on, o = {}) {
        const f = setFixture(id, on, { instant: o.instant || S.skipping, flicker: o.flicker, broken: o.broken });
        if (f && o.intensity != null && f.base != null) f.intensity = f.base * o.intensity;
        if (f && o.color != null && f.color && f.color.set) f.color.set(o.color);
        return f;
      },
      /** One-shot sound; `at` (or opts.pos) makes it spatial. Silent while fast-forwarding. */
      sound(name, o = {}) {
        if (quiet()) return null;
        const { at, ...rest } = o;
        if (at != null && !rest.pos) rest.pos = posOf(at, o.y ?? 1.2) || undefined;
        return safe(() => audio.play(name, rest), null);
      },
      /** A loop that is stopped when the night ends. Returns the audio handle (stop() it yourself earlier if you like). */
      loop(name, o = {}) {
        const { at, ...rest } = o;
        if (at != null && !rest.pos) rest.pos = posOf(at, o.y ?? 1.2) || undefined;
        const h = safe(() => audio.loop(name, rest), null);
        const w = {
          stop(fade) { S.loops.delete(w); if (h) safe(() => h.stop(fade)); },
          setVolume(v, ramp) { if (h) safe(() => h.setVolume(v, ramp)); },
          setPos(v) { if (h && h.setPos) safe(() => h.setPos(v)); },
          setRate(r) { if (h && h.setRate) safe(() => h.setRate(r)); },
          ctl: () => (h && h.ctl ? h.ctl() : null),            // (so that another loop can keep step with this one: { sync })
        };
        if (h) S.loops.add(w);
        return w;
      },
      wheelchair: setWheelchair,

      /* ---- people ---- */
      /** Spawn a cast member for tonight (removed when the night ends); also ctx.cast[id]. */
      spawn(id, variant = null, anchor = null) {
        const a = safe(() => spawnCast(id, variant, anchor), null);
        if (!a) { warnOnce('could not spawn "' + id + '"'); return null; }
        ctx.cast[a.id] = a;
        S.actors.add(a.id);
        return a;
      },
      despawn(id) {
        const key = typeof id === 'string' ? id : id && id.id;
        if (!key) return;
        const a = ctx.cast[key];
        if (a) safe(() => { a.hum && a.hum(false); a.detachProp && a.detachProp(); a.stop && a.stop(); });
        delete ctx.cast[key];
        S.actors.delete(key);
        safe(() => G.actors.remove(key));
      },
      /**
       * Walk an actor somewhere and wait for it. Never hangs: after the time the walk should take (× 2 + 6 s) the
       * actor is put at the destination (spec I rule 11); while somebody sees him or that place he gets as long again to walk it. Fast-forward teleports. opts as actor.goTo, plus { timeout }.
       */
      walk(actor, to, o = {}) {
        if (!actor) return Promise.resolve(false);
        const p = standOf(to);
        if (!p) return Promise.resolve(false);
        const yaw = o.arriveYaw != null ? o.arriveYaw : p.yaw;
        const land = () => { safe(() => { actor.stop(); actor.teleport({ x: p.x, z: p.z }, yaw != null ? yaw : actor.yaw); }); };
        if (skipNow()) { land(); return Promise.resolve(true); }
        const speed = o.speed || actor.walkSpeed || 1.25;
        const limit = o.timeout || (Math.hypot(actor.pos.x - p.x, actor.pos.z - p.z) * 1.6 / speed) * 2 + 6;
        const target = typeof to === 'string' && anchorOf(to) ? to : { x: p.x, z: p.z };
        const { timeout: _t, ...opts } = o;
        if (actor.lookAt && o.keepLook !== true) safe(() => actor.lookAt(null));
        if (yaw != null && opts.arriveYaw == null) opts.arriveYaw = yaw;
        const tok = actor._walkTok = (actor._walkTok || 0) + 1;
        const way = actor.goTo(target, opts), seen = (x, z) => ctx.players.some((q) => safe(() => q.canSee(new THREE.Vector3(x, 1.2, z), 40), false));
        return guard(way, limit).then((ok) => {
          if (ok !== false || actor._walkTok !== tok || !actor._move || skipNow() || ((G.render && G.render.fx && G.render.fx.fade) || 0) > 0.9 || !(seen(actor.pos.x, actor.pos.z) || seen(p.x, p.z))) return ok;
          return guard(way, clamp(Math.hypot(actor.pos.x - p.x, actor.pos.z - p.z) * 2 / speed, 6, 24));
        }).then((ok) => {
          if (actor._walkTok !== tok) return false;                 // a newer walk took over: leave him be
          if (ok === false && (actor._follow || actor._chase)) return false;      // she goes with somebody now (you took her arm on the way), or he is after somebody: not put at the old goal
          if (ok === false && Math.hypot(actor.pos.x - p.x, actor.pos.z - p.z) > 0.6) { land(); return false; }
          return true;
        });
      },

      /* ---- staging ---- */
      /** Freeze the player for a scripted moment (state 'cutscene'; pause still works). */
      async cutscene(fn) {
        const p = player();
        const was = G.state;
        if (p) p.frozen = true;
        if (was === 'playing') setState('cutscene');
        const undo = () => { if (p) p.frozen = false; if (G.state === 'cutscene') setState('playing'); };
        S.cleanup.push(undo);
        try { return await fn(ctx); } finally {
          const i = S.cleanup.indexOf(undo);
          if (i >= 0) S.cleanup.splice(i, 1);
          if (!scope.cancelled) undo();
        }
      },
      /** Sit the player down. Returns the live spot: set spot.canExit = true to let them stand ("Stand up"). */
      seat(anchor, o = {}) {
        const p = player(), a = standOf(anchor);
        if (!p || !a || !p.sit) return null;
        const spot = {
          id: typeof anchor === 'string' ? anchor : 'seat', pos: new THREE.Vector3(a.x, 0, a.z), yaw: o.yaw ?? a.yaw ?? p.yaw,
          eyeY: 1.2, lookLimit: { yaw: 1.2, pitch: 0.6 }, canExit: false, ...o,
        };
        if (o.exitTo && !o.exitTo.isVector3) { const e = standOf(o.exitTo); spot.exitTo = e ? new THREE.Vector3(e.x, 0, e.z) : undefined; }
        if (G.net && G.net.duo && spot.id !== 'bed9' && !o.shared) slotSeat(spot, mySlot());
        p.sit(spot);
        return spot;
      },
      unseat() { const p = player(); if (p && p.seated && p.stand) p.stand(); },
      /** Fade the picture (0 = clear, 1 = black) over game seconds. */
      fade(to, seconds = 1) { return fadeTo(to, seconds); },
      /** A title card on black ("MONDAY"). Resolves when it has gone. */
      card(text, { small = '', seconds = 3.2, style = 'night' } = {}) {
        if (quiet()) return Promise.resolve();
        const h = hud();
        if (h && h.titleCard) h.titleCard({ big: text, small, seconds, style });
        return scope.sleep(seconds + 0.35);
      },
      /** The TIMEKEEPER overlay: a night number (clock-in text) or a line array. Stays until tapped (or opts.seconds). */
      terminal(nightOrLines, o = {}) {
        if (S.skipping) return Promise.resolve();
        const lines = Array.isArray(nightOrLines) ? nightOrLines : TEXT.TERMINAL.clockIn(nightOrLines || night);
        const h = hud();
        if (!h || !h.showTerminal) return Promise.resolve();
        return guard(h.showTerminal(lines, o));
      },
      /** Open a document from text.js (DOC-01 …) in the reader; resolves when it is closed. */
      doc(id, forNight = night) {
        if (S.skipping) return Promise.resolve();
        const d = typeof id === 'string' ? TEXT.doc(id, forNight) : id;
        const h = hud();
        if (!d || !h || !h.showNote) return Promise.resolve();
        return guard(h.showNote(d));
      },
      /** First-time tutorial card: 'move' | 'torch' | 'lamps' | 'run' (once per save). */
      tutorial(key, seconds) {
        if (quiet() || G.flags['tut_' + key]) return;
        G.flags['tut_' + key] = true;
        const h = hud();
        if (h && h.tutorial && TEXT.TUTORIAL[key]) h.tutorial(TEXT.TUTORIAL[key], seconds);
      },
      toast(text, seconds) { const h = hud(); if (h && h.toast && !quiet()) h.toast(text, seconds); },
      ending(id, opts) { return runEnding(id, opts || {}); },
      checkpoint(tag) { if (tag !== undefined) G.flags.checkpoint = tag; if (!(G.net && G.net.isGuest)) safe(() => writeSave()); },   // duo: only the host saves

      /* ---- systems ---- */
      /** A scripted spike: dread jumps to at least v, then decays at 0.05/s (still under the night's cap). */
      dread(v) { S.dread = Math.max(S.dread, clamp01(v)); },
      /** own: true — the script has the heart and the fear from here (endings); nothing is worked out from the ward. */
      dreadSetup({ floor, cap, gideon, own, heart } = {}) {
        if (own != null) { S.dreadOwn = !!own; if (own) resetDread(); }
        if (floor != null) S.floor = floor;
        if (cap != null) S.cap = cap;
        if (gideon != null) S.gideonBonus = gideon;
        if (heart != null) S.heartOff = !heart;          // heart: 0 — your heart and breath keep out of it until heart: 1
      },
      /** Force the silence bubble (0..1) or hand it back to the door (null). */
      bubble(force) { S.bubbleForce = force == null ? null : force; },
      weather(kind, o) { safe(() => audio.setWeather(kind, o)); },
      ambience(mood, seconds) { safe(() => audio.setAmbience(mood, seconds)); },
      lights: lightsApi,

      /* ---- debug ---- */
      /** A named beat. __dgit.skipTo(label) restarts the night and fast-forwards to here (player put at `at`). */
      mark(label, { at = null, yaw } = {}) {
        S.marks.push(label); S.mark = label;
        events.emit('story:mark', { night, label, clock: clockString(S.t) });
        if (S.skipping && S.skipTarget === label) {
          S.skipping = false; S.skipTarget = null;
          const p = player();
          if (at != null && p) { const s = standOf(at); if (s) { const g = duoOn() ? landFor(s.x, s.z) : s; p.teleport({ x: g.x, z: g.z }, yaw ?? s.yaw); } }
          fx.fade = 0;
          safe(() => fixtureApi.snap && fixtureApi.snap());
          showClock(true); paintItems();
          if (hud() && hud().setObjective) hud().setObjective(S.objective);
        }
        // duo: the host's beats keep the guest's night with it (remote.js; a guest that falls behind catches up)
        if (!S.skipping && G.net && G.net.isHost && G.remote && G.remote.mark) safe(() => G.remote.mark(label, night, S.marks.length));
      },
      onCleanup(fn) { S.cleanup.push(fn); },
      /** The Scare Director's window (js/scares.js): false before an authored set-piece, true after. Open by default. */
      scares(open = true) { if (G.scares && G.scares.setWindow) safe(() => G.scares.setWindow(open !== false)); },
    };
    return ctx;
  }

  /* -------------------------------------------------------- night flow */

  function cleanupNight() {
    const p = player(), h = hud();
    for (const fn of S.cleanup.splice(0).reverse()) safe(fn);
    for (const hnd of S.taps) removeInteractable(hnd);
    S.taps.clear();
    lampsOff();
    for (const lp of [...S.loops]) safe(() => lp.stop(0.4));
    S.loops.clear(); S.listenLoop = null;
    if (p) {
      safe(() => { if (p.seated || p.hidden) p.stand(); });
      S.held = null; safe(() => p.holdItem && p.holdItem(null));
      safe(() => p.lookTrack && p.lookTrack(null));
      safe(() => p.stopWalk && p.stopWalk());
      p.frozen = false; p.speedMul = 1; p.canRun = true; p.canInteract = true; p.autoOpenDoors = false;
    }
    for (const id of S.actors) {
      const a = G.actors && G.actors.get && G.actors.get(id);
      if (a) safe(() => { a.hum && a.hum(false); a.stopChase && a.stopChase(); a.detachProp && a.detachProp(); a.stop && a.stop(); });
      safe(() => G.actors.remove(id));
    }
    S.actors.clear();
    for (const g of [...S.props]) removeProp(g);
    S.props.clear();
    restoreTouched();
    S.chair = null;
    resetDoors();
    resetLights();
    resetDread();
    S.bubble = 0; S.bubbleForce = null;
    safe(() => audio.duck(0, 0.3));
    safe(() => audio.setWeather('dry', { seconds: 0.6 }));
    safe(() => audio.setMuffle(0, 0.3));
    for (const id of ['call_panel']) { const api = apiOf(id); if (api && api.cancel) safe(() => api.cancel()); }
    { const k = apiOf('kiosk'); if (k && k.setScreen) safe(() => k.setScreen(undefined)); }
    { const sw = apiOf('switch_panel'); if (sw && sw.setDay) safe(() => sw.setDay(false)); }
    if (h) {
      safe(() => h.reset && h.reset());
      safe(() => { h.setObjective(null); h.setChecklist && h.setChecklist(null); h.setClock(null); h.setItems([]); h.setWaypoint(null); });
    }
    if (S.fade && S.fade.resolve) S.fade = null;
    S.objective = null; S.wpTargets = null; S.items = []; S.triggers = []; S.gates = []; S.gate = null;
    S.marks = []; S.mark = null; S.okoroLook = false;
    S.sayChain = Promise.resolve();
    if (G.state === 'cutscene') setState('playing');
  }

  function stop() {
    S.gen++;
    S.endingId = null;
    const was = S.running;
    S.running = false;
    if (S.scope) { S.scope.cancel(); S.scope = null; }
    S.ctx = null; story.ctx = null;
    S.skipping = false; S.skipTarget = null;
    cleanupNight();
    fx.fade = 0;
    if (was) events.emit('night:stop', { night: G.night });
  }

  function begin(night, script, opts = {}) {
    stop();
    const gen = S.gen;
    night = clamp(night | 0 || 1, 1, 5);
    G.night = night;
    S.running = true; story.night = night;
    const scope = S.scope = createScope();
    const ctx = S.ctx = story.ctx = makeCtx(night, scope);
    S.t = T_START; S.lastSnap = T_START; S.shown = -1;
    S.dreadOwn = false;
    S.heartOff = false;
    S.floor = DREAD_FLOOR[night] || 0; S.cap = night === 1 ? 0.3 : 1; S.gideonBonus = night === 3 || night === 4 ? 0.2 : 0;
    S.skipTarget = opts.skipTo || null;
    S.skipping = !!S.skipTarget;
    ctx.skipIntro = !!opts.skipIntro || S.skipping;
    if (!opts.adhoc) S.startFlags = { night, flags: { ...G.flags } };
    if (opts.save !== false && !opts.adhoc && !(G.net && G.net.isGuest)) safe(() => writeSave({ night }));   // duo: the guest's save is never touched
    fx.fade = 1;
    lightsApi.eve({ instant: true });
    armRoom9Door(ctx);
    showClock(true);
    // what Casey walks in with: nothing on Monday; from Tuesday the badge, the mint(s) and the torch
    const p = player();
    const kit = night > 1 || !!G.flags.torch;
    if (night > 1 || G.flags.badge) setItem('badge', true);
    if (night > 1 || G.flags.mints) setItem('mint', true, G.flags.mints > 1 ? G.flags.mints : undefined);
    if (kit) setItem('torch', true);
    if (p) { safe(() => p.setFlashlight && p.setFlashlight(false, { silent: true })); p.hasFlashlight = kit; }
    events.emit('night:start', { night });

    // the night card runs while the script dresses the ward behind it
    // … and stays up until what the night cannot start without has come (six seconds at most, then it starts without)
    const as = G.assets, grp = 'n' + night;
    if (as && as.want) {
      safe(() => { for (let n = 1; n <= 5; n++) if (n !== night && n !== night + 1) as.release('n' + n); if (night < 5) as.release('f'); });
      safe(() => { as.want('core'); as.want(grp, 1); });
    }
    S.nextWanted = false; S.nightClock = 0;
    const gate = !ctx.skipIntro && as && as.gate ? safe(() => as.gate(grp, 6), null) : null;
    // the very first time, before the first card: twelve seconds from somebody else's pillow
    const cold = night === 1 && !script && !ctx.skipIntro && safe(wantsCold, false) ? (async () => {
      try { await coldOpen(ctx); } catch (err) { if (G.debug) console.warn('[story] cold open', err); }
      if (gen !== S.gen) return;
      fx.fade = 1; lightsApi.eve({ instant: true }); showClock(true);
    })() : null;
    ctx.cardDone = ctx.skipIntro ? Promise.resolve() : (async () => {
      if (cold) await cold;
      if (gen !== S.gen) return;
      const h = hud();
      if (h && h.titleCard) h.titleCard({ big: TEXT.CARDS[night] || '', seconds: 3.0, style: 'night', until: gate, progress: () => (as && as.progress ? as.progress(grp) : 1) });
      await scope.sleep(3.35);
      if (gate) { let open = false; gate.then(() => { open = true; }, () => { open = true; }); await scope.until(() => open, 8); }
    })();
    // whose sleeves these are, and clean hands
    if (p && p.hands) safe(() => {
      const slot = ctx.duo ? ctx.slot || 0 : 0, c = CAST[slot > 0 ? 'casey_' + slot : 'casey'] || CAST.casey;
      p.hands.sleeve(c ? c.scrubs ?? null : null); if (G.who) G.who.dress(slot); p.hands.blood(0); p.hands.tremble(0); p.hands.pose('L', null); p.hands.pose('R', null);
    });

    (async () => {
      let run = script;
      if (!run) {
        const mod = await needNight(night);
        if (gen !== S.gen) return;
        run = mod && mod.run;
        // the next scripts now, while there is all the time in the world (small files; Room 9 and the end on Friday)
        for (const k of night < 5 ? [night + 1, 'ending'] : ['room9', 'ending']) loadNight(k);
      }
      if (cold) { await cold; if (gen !== S.gen) return; }
      if (typeof run !== 'function') { await toBeContinued(ctx, 'Night ' + night + ' is missing.'); return; }
      try { await run(ctx); } catch (err) {
        console.error('[story] night ' + night + ' script failed', err);
        if (gen !== S.gen) return;
        await toBeContinued(ctx, 'Something went wrong on the ward.');
        return;
      }
      if (gen !== S.gen || scope.cancelled) return;
      if (S.skipping) { warnOnce('skipTo: no mark "' + S.skipTarget + '" on night ' + night); S.skipping = false; }
      if (opts.adhoc) return;
      events.emit('night:end', { night });
      await fadeTo(1, 1.2);
      if (gen !== S.gen) return;
      if (night < 5 && G.net && G.net.duo) {
        // duo: the host starts the next night for both; the guest waits for it (alone again → on by itself)
        if (G.net.isHost) G.net.startNight(night + 1, { ...G.flags });
        else {
          await scope.until(() => !(G.net && G.net.isGuest), 45);
          if (gen !== S.gen) return;
        }
      }
      if (night < 5) begin(night + 1); else runEnding('bed9', {});
    })();
  }

  /** Shown when a night file is missing or threw: a quiet card, then the title. Never a dead end. */
  async function toBeContinued(ctx, small) {
    fx.fade = 1;
    const h = hud();
    if (h && h.titleCard) h.titleCard({ big: 'TO BE CONTINUED', small: small || '', seconds: 3.5, style: 'quiet' });
    await ctx.scope.sleep(4);
    events.emit('ui', { action: 'title' });
  }

  /** Co-op, the early ending: who went in there → { id, name, me } | null. The sender's `by` when the message has it;
   *  else the one in the airlock / Room 9 (nearest the inner door). The local player unless the inner door was just
   *  held by someone else (the shared 'use' arrives as a remote interact a moment before its onInner runs here). */
  function earlyBy(opts, fromRemote) {
    const n = G.net, views = (Array.isArray(G.players) ? G.players : []).filter((q) => q && q.pos);
    const meId = n && n.me && n.me.id;
    const nameOf = (id) => {
      const pr = n && n.peerById ? safe(() => n.peerById(id), null) : null;
      const v = views.find((q) => q.id === id);
      return (pr && pr.name) || (v && v.name) || (n && n.peer && n.peer.id === id && n.peer.name) || 'Someone';
    };
    if (opts && opts.by != null) return { id: opts.by, name: opts.by === meId ? (n.me && n.me.name) : nameOf(opts.by), me: opts.by === meId };
    const R9 = ['room9_lobby', 'side_room_9'];
    const d = (q) => Math.hypot(q.pos.x - 50.86, q.pos.z - 13.5) - (R9.includes(q.room) ? 100 : 0);
    const local = views.find((q) => q.local !== false);
    const remoteHeld = S.lastRemoteUse && S.lastRemoteUse.id === 'r9_inner' && performance.now() - S.lastRemoteUse.t < 1500;
    if (!fromRemote && !remoteHeld && local && (R9.includes(local.room) || d(local) < 2.5)) return { id: meId, name: n && n.me && n.me.name, me: true };
    let best = null;
    for (const q of views) if (q.local === false && (!best || d(q) < d(best))) best = q;
    if (!best) return fromRemote ? null : { id: meId, name: n && n.me && n.me.name, me: true };
    return { id: best.id, name: (best.name) || nameOf(best.id), me: false };
  }
  events.on('interact', (e) => { if (e && e.remote && e.id) S.lastRemoteUse = { id: e.id, t: performance.now() }; });

  /** Hand over to nights/ending.js: the night's script stops, the world stays as it is. */
  async function runEnding(id, opts, fromRemote = false) {
    // co-op: endings are shared — whoever reaches one first tells the others (remote.js), who run the same one once
    if (G.net && G.net.duo) {
      if (fromRemote && S.endingId === id && S.running) return;
      // Room 9 early (CONTRACT5 §4): one player going in sends everyone into it. The other games first show
      // "<name> went in there." for 2.5 s. (A second call while that toast is up — the shared 'use', the 'ending'
      // message, Night 4's own "followed him in" — is the same ending: ignored.)
      if (id === 'early' && S.earlyHold && S.earlyHold.gen === S.gen) return;
      const by = id === 'early' ? earlyBy(opts, fromRemote) : null;
      if (by) opts = { ...opts, by: by.id };
      if (!fromRemote && G.remote && G.remote.sendEnding) safe(() => G.remote.sendEnding(id, { night: G.night, ...opts }));
      if (by && !by.me && S.running && !S.skipping && G.state !== 'ending' && G.state !== 'menu') {
        const hold = S.earlyHold = { gen: S.gen };
        S.endingId = id;
        const h = hud();
        if (h && h.toast) safe(() => h.toast(TEXT_WENT_IN(by.name), 2.5));
        if (G.scares && G.scares.setWindow) safe(() => G.scares.setWindow(false));
        await new Promise((r) => setTimeout(r, 2500));              // real time: the ward never pauses in co-op
        if (S.earlyHold !== hold) return;
        S.earlyHold = null;
        if (hold.gen !== S.gen || !S.running || G.state === 'menu') return;   // the night went away meanwhile
      }
    }
    S.earlyHold = null;
    if (id === 'bed9' && G.assets && G.assets.want) safe(() => G.assets.want('f', 2));      // its voices and the waltz, now
    S.endingId = id;
    if (G.scares && G.scares.setWindow) safe(() => G.scares.setWindow(false));      // endings are authored: no random scares
    const old = S.scope;
    const gen = ++S.gen;
    if (old) old.cancel();
    const scope = S.scope = createScope();
    const ctx = S.ctx = story.ctx = Object.assign(makeCtx(G.night, scope), { cast: (story.ctx && story.ctx.cast) || {} });
    S.sayChain = Promise.resolve(); S.sayEpoch++;
    S.running = true;
    S.skipping = false; S.skipTarget = null;
    S.dreadOwn = false; S.floor = 0; S.gideonBonus = 0;              // the night's own fear stops being fed: from here it only sinks
    // endings: put the ward back to the level's defaults (the night's actors, props, loops, doors, lights, HUD) mid-ending
    ctx.resetWorld = () => { cleanupNight(); ctx.cast = {}; };
    const mod = await needNight('ending');
    if (gen !== S.gen) return;
    if (!mod || typeof mod.run !== 'function') { await toBeContinued(ctx, ''); return; }
    try { await mod.run(ctx, { id, ...opts }); } catch (err) {
      console.error('[story] ending failed', err);
      if (gen === S.gen) events.emit('ui', { action: 'title' });
    }
  }

  /**
   * Put G.flags back to how the night started (restart / skipTo / duo catch-up) — except the first-time tutorial
   * cards (tut_*): a card the player has seen stays seen, whatever happens to the night.
   */
  function restoreStartFlags(night) {
    if (!S.startFlags || S.startFlags.night !== night) return;
    const seen = {};
    for (const k of Object.keys(G.flags)) if (k.startsWith('tut_') && G.flags[k]) seen[k] = G.flags[k];
    for (const k of Object.keys(G.flags)) delete G.flags[k];
    Object.assign(G.flags, S.startFlags.flags, seen);
  }

  /* ------------------------------------------------------------- update */

  function update(dt) {
    if (!S.running || !(dt > 0)) return;
    updateFade(dt);
    if (S.skipping) return;
    updateClock(dt);
    updateDread(dt);
    updateBubble();
    updatePatients(dt);
    updateChair(dt);
    // two minutes in: tomorrow's files, quietly (tonight's end, on Friday)
    if (!S.nextWanted && (S.nightClock = (S.nightClock || 0) + dt) > 120) {
      S.nextWanted = true;
      const as = G.assets;
      if (as && as.want && !(typeof navigator !== 'undefined' && navigator.connection && navigator.connection.saveData)) safe(() => as.want(story.night < 5 ? 'n' + (story.night + 1) : 'f', 0.1));
    }
    S.wpT -= dt;
    if (S.wpTargets) {
      if (S.wpT <= 0) { S.wpT = 0.4; pickWaypoint(); } else if (S.wpBest) wpPos(S.wpBest, wpVec);
    }
  }

  events.on('heartbeat', () => {
    if (S.running && S.dreadOut > 0.8 && G.isTouch && G.settings.vibration !== false) safe(() => vibrate(18));
  });

  /* ---------------------------------------------------------------- api */

  story = {
    clock: { h: 20, m: 47 },
    dread: 0,
    night: 0,
    get running() { return S.running; },
    ctx: null,
    /** Begin a night: 1..5. opts { skipIntro (no card), skipTo (a ctx.mark label), save = true }. */
    start(night = 1, opts = {}) { begin(night, null, opts); },
    stop,
    /** The night again from its card, with the flags it started with (what the night granted is taken back). */
    restartNight() {
      const n = G.night || 1;
      restoreStartFlags(n);
      begin(n, null, {});
    },
    update,
    /** A story script by name (1..5, 'room9', 'ending') → module | null, with patience for a bad line. */
    load: needNight,
    /** Restart the current night fast-forwarded to a mark. Returns false when no night was ever started. */
    skipTo(label, night) {
      if (!label) return false;
      // co-op: the guest's catch-up (remote.js passes the night) never restarts a game whose shared ending is running
      // (or about to: the 2.5 s "went in there" hold) — the early ending clears the marks, so a host mark sent just
      // before it would otherwise look missed and pull this game back into the night
      if (night != null && S.endingId && G.net && G.net.duo) return false;
      night = night || G.night || 1;
      restoreStartFlags(night);
      begin(night, null, { skipTo: String(label) });
      return true;
    },
    /** Run an ad-hoc script with a real ctx (tests of common.js helpers): debugRun(async (ctx) => { … }, night). */
    debugRun(fn, night = G.night || 1) { begin(night, fn, { adhoc: true, skipIntro: true, save: false }); return true; },
    debugState() {
      return {
        clock: S.running ? clockString(S.t) : null,
        objective: S.objective,
        mark: S.mark, marks: S.marks.slice(), skipping: S.skipping,
        tasks: listInteractables().filter((h) => S.taps.has(h) && isEnabled(h)).map((h) => h.id),
        taskIds: [...S.taps].map((h) => h.id),
        dreadParts: { ...S.parts, cap: S.cap, raw: +S.dread.toFixed(3) },
        hall: { ...S.hall }, bubble: +S.bubble.toFixed(2), storyItems: S.items.map((i) => i.id + (i.count > 1 ? ' x' + i.count : '')),
      };
    },
    sayText(who, text, opts = {}) { return say({ who: String(who || '').toUpperCase(), text }, opts); },
    lineSeconds,
    /* ---- duo (js/remote.js) ---- */
    /** The partner reached an ending: run the same one here (once). */
    remoteEnding(id, opts = {}) {
      if (S.endingId === id && S.running) return false;
      if (!S.running && G.state === 'menu') return false;
      runEnding(id, opts, true);
      return true;
    },
    /** The ending running now ('bed9', 'early', …) or null. */
    get endingId() { return S.endingId || null; },
    /** The clock on the shift's own minute line (03:07 → 1627). */
    get clockMinutes() { return S.running ? S.t : null; },
    /** Guest: snap to the host's clock when it is 2 or more minutes off. */
    syncClock(m) {
      if (!S.running || S.skipping || !(m > 0) || Math.abs(m - S.t) < 2) return false;
      S.t = m; if (m > S.lastSnap) S.lastSnap = m;
      showClock(true);
      return true;
    },
  };
  G.story = story;
  // warm the module cache so the first night does not wait on the network
  loadNight(1);
  return story;
}
