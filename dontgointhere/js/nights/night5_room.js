// nights/night5_room.js — FRIDAY, 03:05: "we walk in". Design spec E (E1 the walk, E2 inside, E3 the chase), then
// the hand-off to the ending (ctx.ending('bed9', …), spec F1). night5.js runs the shift and then:
//
//     const room = await import('./night5_room.js');  await room.walkIn(ctx);
//
// walkIn(ctx, { from = 'walk' | 'inside' | 'chase' }) owns everything from the moment the walk to Room 9 starts.
// Marks (for __dgit.skipTo): 'n5:walk' (the staff room, Dani behind you), 'n5:inside' (through Room 9's inner door),
// 'n5:chase' (out of the back door into the service lobby). `from` starts straight at a phase (tests, debugRun):
// every phase first ENSURES its own world (who is where, which doors, which lights), so it can be entered cold.
//
// Every path ends in Bed 9 (spec F1): the second catch, standing still in Room 9, the mint, the 150 s cap (then
// he runs), or refusing to walk (E5-14). The first catch is free. Nothing here can soft-lock: every wait is either
// the objective the player can always complete or has a timer that moves the night on.
//
// Works with keyboard + mouse and with touch: holds keep their progress, the chase turns RUN into a toggle on
// phones, doors in the player's way open by themselves in the chase, and a dark pulse on the screen edge nearest
// Gideon (hud.setThreat) means you never have to look back to know where he is.
//
// The ending gets: ctx.ending('bed9', { variant, line, cause, called, catches, night: 5 })
//   variant  'beforeCall' | 'afterCall' | 'stoodStill' | 'refused'      (text.js CATCH_LINES keys)
//   line     'F-02a' | 'F-02b' | 'F-02c' | 'F-02d'                       (the one line Dani says at the catch)
//   cause    'catch' | 'stood' | 'mint' | 'cap' | 'refused'
// At that moment the player is frozen where they were caught, looking at Gideon (who stands in front of them, chase
// stopped); Dani is wherever she was; Room 9's set-piece props (the hand on the rail, the patient, the second drip
// stand) have been cleared so the bed is free for Casey.

import { THREE, G, events, clamp, clamp01 } from '../core.js';
import * as TEXT from '../text.js';
import * as audio from '../audio.js';
import { fx, screenShake } from '../render.js';
import { setRunToggle, vibrate } from '../input.js';
import { makeHeldItem } from '../characters.js';
import { makeProp2 } from '../props2.js';
import { LIGHTS } from '../leveldata.js';
import { applyNightState, refuse } from './common.js';

const { OBJ, PROMPTS, SPECIAL, LOOKS, READERS, CATCH_LINES } = TEXT;
const N = 0, W = Math.PI / 2, E = -Math.PI / 2, SOUTH = Math.PI;
const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** Every number of the walk-in in one place (seconds of game time, metres). */
export const ROOM9 = {
  // E1
  daniGap: 3.5, daniSpeed: 1.15, daniCatchUp: 2.6,
  haltLine: 3,              // the player halts / turns to her for this long → N5-16 ("Go on. I'm right behind you.")
  refuseWarn: 60, refuse: 120,  // no progress toward the room for this long → N5-45, then the refusal branch (E5-14)
  doorDist: 3.2,            // within this of Room 9's outer door Dani reaches past and taps her badge
  airlockNag: 45, airlockSelf: 90,     // N5-22, then N5-23 and she opens it herself
  innerHold: 1.5,
  // E2
  roomSpeed: 1.5,           // m/s cap inside until "RUN."
  standStill: 10,           // after "RUN." standing still this long → he walks over (F-02c)
  // E3
  gideonDelay: 4,           // he follows this long after the player is out of the back door
  hideSafe: 15,             // a spot entered unseen is safe this long, then Dani names it on the PA
  stuck: 60,                // no progress in a phase this long → N5-33 again, the diamond pulses
  cap: 150,                 // since the lights died: N5-37, he runs (setRelentless)
  capSafety: 45,            // after the cap: whatever happens, the ending this much later
  mintStand: 10,            // standing still in front of him with the mint → he steps in
  callWalkAway: 3,          // walking further than this from the phone ends the call
};

// places (spec C; leveldata anchors where they exist)
const R9_DOOR_AIM = V(47.75, 1.45, 13.5);
const R9_READER = V(47.88, 1.25, 12.75);
const DANI_READER = { x: 47.4, z: 12.85 };          // reaching past the player to the reader
const DANI_AIRLOCK = { x: 49.05, z: 12.55 };        // in the airlock, by the coat, the outer door at her back
// co-op (CONTRACT5 §4): where a laggard is brought in as the inner door opens, by slot. Inside room9_lobby
// (x 48..51, z 12..15), ≥ 0.6 m apart, each clear by circleFree 0.3 (probed: harness/story4-probe.js), ≥ 0.75 m from
// Dani's spot, west of the inner door's swing. Slot 0 is the duo landing (49.6, 14.1) moved 0.15 m west: that point
// itself is only 0.15 m clear of the airlock's fittings.
const AIRLOCK = [{ x: 49.45, z: 14.15 }, { x: 49.8, z: 13.35 }, { x: 48.85, z: 13.95 }, { x: 49.05, z: 13.3 }];
const AIRLOCK_SPARE = [{ x: 48.7, z: 13.4 }, { x: 50.15, z: 13.1 }];   // (also clear by 0.3 m) when a slot's point is stood on
const DANI_R9 = { x: 51.62, z: 13.05 };             // against the inner door (room side)
const INNER_AIM = V(50.86, 1.25, 13.5);
const BACK_AIM = V(51.15, 1.3, 16.5);
const GIDEON_WORK = { x: 56.75, z: 12.2 };          // north of the bed, side-on to the curtain, lamp behind him
const GIDEON_ROUND = { x: 54.55, z: 14.35 };        // round the curtain's south edge
const STAND_N = { x: 57.3, z: 12.15 };              // the drip stand he hangs the bag on (north of the bed head)
const LAMP_BULB = V(58.42, 1.12, 12.02);
const PROJECTOR = V(67, 1.1, 13.6);
const SHOULDER = V(58.36, 0.98, 12.98);             // the patient's right shoulder (backrest at 40°)
const STAIR_B_AIM = V(48, 1.25, 23.85);
const WARD_READER = { x: 8.12, z: 21.75 };          // a reader on the ward side of the ward doors (chase)
const WARD_AIM = V(8.25, 1.25, 21.5);
const CHASE_MARK = { x: 49.7, z: 16.9, yaw: 2.4 };
const R9_OUT = { x: 47.2, z: 13.5 };                 // spec nav node `r9_out`, just west of the outer door (E5-14)

/** Lights that stay on when the ward goes dark (E5-20): P1–P4 (by setHall), the station, the exits, Room 9. */
const KEEP_LIT = new Set(['NS1', 'NS2', 'NS_lamp', 'R9_lamp', 'R9_in_use', 'R9_exit', 'SV_exit', 'LC1']);

/** Hiding places (spec E3): where the prompt is, where the eye goes, where you come out. */
const HIDES = {
  locker6: { aim: ['locker_6', 'locker6'], y: 1.2, prop: 'locker_6', pos: V(7.2, 0, 16.52), yaw: N, eyeY: 1.58, slats: true, exitTo: V(7.15, 0, 15.7), look: { yaw: 0.5, pitch: 0.3 }, sound: 'locker_open' },
  store_cupboard: { aim: ['store_cupboard'], y: 1.2, prop: 'store_cupboard', pos: V(44.66, 0, 16.0), yaw: W, eyeY: 1.56, slats: true, exitTo: V(43.75, 0, 16.0), look: { yaw: 0.5, pitch: 0.3 }, sound: 'locker_open' },
  bath_curtain_hide: { aim: V(33.0, 1.3, 19.95), pos: V(33.0, 0, 20.45), yaw: N, eyeY: 1.5, slats: false, exitTo: V(33.6, 0, 19.0), look: { yaw: 0.9, pitch: 0.5 }, sound: 'curtain', prop: 'bath_curtain' },
  bed3: { aim: V(30.0, 0.55, 9.25), pos: V(30.0, 0, 8.2), yaw: SOUTH, eyeY: 0.26, slats: false, exitTo: V(30.0, 0, 10.2), look: { yaw: 0.8, pitch: 0.12 }, sound: 'cloth' },
  bed5: { aim: V(38.0, 0.55, 9.25), pos: V(38.0, 0, 8.2), yaw: SOUTH, eyeY: 0.26, slats: false, exitTo: V(38.0, 0, 10.2), look: { yaw: 0.8, pitch: 0.12 }, sound: 'cloth' },
};

/* ============================================================================================================
 * ENTRY
 * ========================================================================================================== */

export async function walkIn(ctx, { from = 'walk' } = {}) {
  const S = {
    ended: false, refused: false, stoodStill: false, called: false, catches: 0,
    chaseT0: 0, gideon: null, dani: null, set: null, threat: { dir: null, strength: 0, dist: Infinity },
  };
  ensureNight(ctx);
  if (ctx.scares) ctx.scares(false);                  // no random scares from here to the end: this IS the scare
  ctx.gates(['03:05', '03:06', '03:07', '03:08']);     // the clock holds at 03:07 from the room on
  ctx.onCleanup(() => teardown(ctx, S));

  // started cold at a phase (tests, debugRun): put the player where that phase begins (skipTo does this by mark)
  const p = ctx.player;
  if (!ctx.skipping && p && from === 'inside' && p.room !== 'side_room_9' && p.room !== 'room9_lobby') p.teleport({ x: 50.4, z: 13.5 }, E);
  if (!ctx.skipping && p && from === 'chase' && p.room !== 'service_lobby') p.teleport(CHASE_MARK, CHASE_MARK.yaw);
  if (from === 'chase') S.coldChase = true;

  if (from === 'walk') {
    const r = await walk(ctx, S);
    if (r === 'refused') { S.refused = true; return chase(ctx, S, { refused: true }); }
  }
  if (from === 'walk' || from === 'inside') {
    const r = await inside(ctx, S);
    if (r === 'stood') return;                         // the catch handed over to the ending already
  }
  return chase(ctx, S, {});
}

/** The night's world, if night5.js has not dressed it (debugRun, from: …). */
function ensureNight(ctx) {
  if (!ctx.state) applyNightState(ctx, 5);
  ctx.item('torch', true);
  const p = ctx.player;
  if (p) p.hasFlashlight = true;
}

/** Undo everything this file changed on the player, the input and the HUD (the story undoes the world). */
function teardown(ctx, S) {
  const p = ctx.player;
  if (p) { p.speedMul = 1; p.canRun = true; p.autoOpenDoors = false; }
  try { setRunToggle(false); } catch (e) { /* no touch layer */ }
  const h = G.hud;
  if (h && h.setThreat) h.setThreat(null);
  if (h && h.setSlats) h.setSlats(false);
  fx.red = 0;
  ctx.bubble(null);
}

/** Everyone on the shift with a position (solo: [the player]; duo: both — CONTRACT3 ctx.players). */
function people(ctx) {
  const list = Array.isArray(ctx.players) && ctx.players.length ? ctx.players : [ctx.player];
  return list.filter((q) => q && q.pos);
}
/** The one of you nearest to (x, z) (solo: the player). */
function nearestTo(ctx, x, z) {
  let best = null, bd = Infinity;
  for (const q of people(ctx)) { const d = Math.hypot(q.pos.x - x, q.pos.z - z); if (d < bd) { bd = d; best = q; } }
  return best;
}
/** The current view of the same person as `q` (solo: the player itself; co-op: by id, else the local one by local). */
function sameOne(ctx, q) {
  if (!q) return null;
  if (!ctx.duo) return q;
  const list = people(ctx);
  if (q.id != null) return list.find((v) => v.id === q.id) || null;
  // no id (an older net.js): the local view is unambiguous; a remote one only while there is exactly one
  if (q.local !== false) return list.find((v) => v.local !== false) || null;
  const rem = list.filter((v) => v.local === false);
  return rem.length === 1 ? rem[0] : null;
}
/** Duo (CONTRACT3 rule 6): only the host's game moves the killer and decides the catches of the chase. */
function decidesChase(ctx) { return !ctx.duo || !!(G.net && G.net.isHost); }
/** How far east the one in front has got (the walk's progress). */
function leadX(ctx) { return people(ctx).reduce((m, q) => Math.max(m, q.pos.x), -Infinity); }

/* ============================================================================================================
 * PEOPLE AND THINGS
 * ========================================================================================================== */

function ensureDani(ctx, near) {
  let d = ctx.cast.dani;
  if (!d || d.variant !== 'dani_n5') {
    const at = d ? { x: d.pos.x, z: d.pos.z } : near;
    d = ctx.spawn('dani', 'n5', null);
    if (d && at) d.teleport(at, d.yaw);
  }
  if (d) { d.armsStill = true; d.autoLook = true; d.solid = true; }
  return d;
}

function ensureGideon(ctx, at, yaw) {
  let g = ctx.cast.gideon;
  if (!g || g.variant !== 'gideon_r9') {
    g = ctx.spawn('gideon', 'r9', null);
    if (g && at) g.teleport(at, yaw);
  }
  if (g) g.autoLook = false;
  return g;
}

/** Okoro is not in Bed 4 any more: the bed is empty, its curtain pulled right back (E5-09). */
function emptyBed4(ctx) {
  if (ctx.cast.okoro) ctx.despawn('okoro');
  const m = ctx.ward && ctx.ward.monitors && ctx.ward.monitors[4];
  if (m) { m.stop(0.5); delete ctx.ward.monitors[4]; }
  const mon = ctx.api('monitor_bed4'); if (mon && mon.setState) mon.setState('off');
  const bed = ctx.api('bed4'); if (bed && bed.setState) bed.setState('rumpled');
  const cur = ctx.api('curtain_bed4'); if (cur && cur.setOpen) cur.setOpen(1, true);
  ctx.wheelchair(null);                              // the chair that stood outside Bay B is in the airlock now
}

/**
 * Room 9 as it is at 03:05: the curtain drawn and lit from behind, the patient in the bed (his good hand on the south
 * rail, past the curtain's edge), Gideon in the apron at the bed's north side, a drip stand by the bed head, the radio,
 * the monitor. Idempotent; returns the set { hand, arm, bag, stand, syringe, curtain, monitorLoop, radioLoop, … }.
 */
function prepRoom(ctx, S) {
  if (S.set) return S.set;
  const set = S.set = { objs: [] };
  const L = ctx.level;
  const scene = G.scene;
  const bedG = ctx.propGroup('r9_bed');
  const bed = ctx.api('r9_bed');
  if (bed) { bed.setState && bed.setState('backrest'); bed.setOccupant && bed.setOccupant(true, { arms: 'none' }); }

  // the hand on the rail (props2 hand_rail: bed-local (−0.492, 0.94, z) → the south rail)
  set.handG = ctx.prop('hand_rail', { at: { x: 57.3, z: 13.692 }, y: 0.94, rot: W, id: 'r9_hand', opts: { pose: 'grip', sleeve: 0xc3cdc6 } });
  set.hand = set.handG && set.handG.userData.api;

  // the free arm (his right), for the shadow: lies on the covers, lifts, reaching, and falls back
  if (scene) {
    const arm = new THREE.Group();
    arm.position.copy(SHOULDER);
    const mat = new THREE.MeshLambertMaterial({ color: 0x4c3327 });
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.3, 6), mat);
    upper.position.y = -0.15;
    const fore = new THREE.Group(); fore.position.y = -0.3;
    const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.03, 0.28, 6), mat);
    lower.position.y = -0.14;
    const handM = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 0.035), mat);
    handM.position.y = -0.31;
    fore.add(lower, handM);
    arm.add(upper, fore);
    arm.userData.fore = fore;
    scene.add(arm);
    if (L && L.adopt) L.adopt(arm, 'side_room_9');        // room-culled with Room 9 (perf: not drawn from the ward)
    set.arm = arm; set.armK = 0; set.armWant = 0;
    set.objs.push(arm);
    poseArm(set, 0);
  }

  // a second drip stand by the bed head, north side, where the shadow of a lifted bag lands on the cloth
  set.standG = ctx.prop('iv_stand', { at: STAND_N, rot: 0.4, id: 'r9_stand_n', opts: { bag: false } });
  // the bag he lifts (in his hand first, then on the hook), the syringe
  try { set.bag = makeProp2('drip_bag', { level: 0.8 }); } catch (e) { set.bag = null; }
  try { set.syringe = makeHeldItem('syringe'); } catch (e) { set.syringe = null; }

  // Gideon at his work
  const g = S.gideon = ensureGideon(ctx, GIDEON_WORK, SOUTH);
  if (g) {
    g.teleport(GIDEON_WORK, SOUTH);
    g.setAnim('idle', { fade: 0 });
    g.lookAt(V(57.85, 0.95, 13.2));
    g.hum(false);
    if (set.bag && g.character && g.character.attach) g.character.attach(set.bag, 'handL');
  }

  // the curtain: drawn, lit through, shadows from a projector 13 m behind the cloth (props2 note)
  const cur = set.curtain = ctx.api('r9_curtain');
  if (cur) {
    const lampApi = ctx.api('r9_lamp_prop');
    const bulb = LAMP_BULB.clone();
    if (lampApi && lampApi.bulb && lampApi.bulb.getWorldPosition) lampApi.bulb.getWorldPosition(bulb);
    cur.setOpen && cur.setOpen(0, true);
    cur.setLamp && cur.setLamp(bulb);
    cur.setProjector && cur.setProjector(PROJECTOR.clone());
    cur.setLevel && cur.setLevel(1);
    const src = [bedG, g && g.character && g.character.group, set.standG, set.arm].filter(Boolean);
    cur.setSources && cur.setSources(src);
    set.sources = src;
  }
  ctx.light('R9_lamp', true, { instant: true });
  { const m = ctx.api('r9_monitor'); if (m && m.setState) m.setState('normal'); }
  { const r = ctx.api('r9_radio'); if (r && r.setOn) r.setOn(true); }
  // what is behind the door: the waltz on the wireless, very quietly, and a steady monitor (both survive the bubble)
  set.radioLoop = ctx.loop('radio_waltz', { at: ['r9_radio'], y: 1.0, volume: 0.42, bubble: true });
  set.monitorLoop = ctx.loop('monitor_beep', { at: ['r9_monitor'], y: 1.2, volume: 0.42, rate: 1.0, bubble: true });

  // every frame: the arm, the shadow sources
  ctx.every(0, () => {
    if (!set.arm) return;
    const dt = Math.min(0.05, G.dt || 1 / 60);
    set.armK += (set.armWant - set.armK) * (1 - Math.exp(-(set.armWant > set.armK ? 2.2 : 1.4) * dt));
    poseArm(set, set.armK);
  });
  ctx.onCleanup(() => clearRoom(ctx, S));
  return set;
}

/** The patient's free arm: 0 = lying along him on the covers, 1 = lifted, reaching up toward the man over him. */
function poseArm(set, k) {
  const a = set.arm;
  if (!a) return;
  // rest: hanging along the body toward the foot (−x), lying on the covers; reach: up and toward the north side
  a.rotation.set(0, 0, 0);
  a.rotation.order = 'YXZ';
  a.rotation.y = W;                                   // local −Y now points … then we tilt
  a.rotation.x = -(1.25 + 1.1 * k);                  // from along the body (lying) to up and forward
  a.rotation.z = -0.35 * k;                          // toward Gideon (north)
  if (a.userData.fore) a.userData.fore.rotation.x = -0.25 - 0.55 * k;
}

/** Take the set piece out of the bed before the ending (the bed is Casey's now). Safe to call twice. */
function clearRoom(ctx, S) {
  const set = S.set;
  if (!set) return;
  S.set = null;
  for (const o of set.objs) { o.removeFromParent(); o.traverse && o.traverse((m) => { if (m.geometry) m.geometry.dispose(); }); }
  if (set.bag) set.bag.removeFromParent();
  if (set.syringe) set.syringe.removeFromParent();
  if (set.handG) ctx.removeProp(set.handG);
  if (set.standG) ctx.removeProp(set.standG);
  const bed = ctx.api('r9_bed');
  if (bed && bed.setOccupant) bed.setOccupant(false);
  if (set.curtain && set.curtain.setSources) set.curtain.setSources([]);
  if (set.monitorLoop) set.monitorLoop.stop(0.2);
  if (set.flatLoop) set.flatLoop.stop(0.2);
}

/** Warm light round the inner door's edges, seen from the airlock (three thin additive strips). */
function doorGlow(ctx, S) {
  if (!G.scene || S.glow) return;
  const g = new THREE.Group();
  const m = new THREE.MeshBasicMaterial({ color: 0xffb46a, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const strip = (w, h, x, y, z) => { const q = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); q.position.set(x, y, z); q.rotation.y = W; g.add(q); return q; };
  strip(0.025, 2.0, 50.885, 1.02, 13.0);
  strip(0.025, 2.0, 50.885, 1.02, 14.0);
  const under = strip(1.0, 0.02, 50.885, 0.012, 13.5);
  under.material = m.clone(); under.material.opacity = 0.9;
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 1.0), new THREE.MeshBasicMaterial({ color: 0xff9a4a, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  pool.rotation.x = -Math.PI / 2; pool.position.set(50.6, 0.006, 13.5);
  g.add(pool);
  G.scene.add(g);
  if (G.level && G.level.adopt) G.level.adopt(g, 'room9_lobby');   // room-culled with the airlock (perf)
  S.glow = g;
  ctx.onCleanup(() => { g.removeFromParent(); g.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); S.glow = null; });
}

/* ============================================================================================================
 * E1 — THE WALK (about 45 s)
 * ========================================================================================================== */

async function walk(ctx, S) {
  const p = ctx.player;
  ctx.mark('n5:walk', { at: { x: 5.4, z: 13.6, yaw: E } });
  emptyBed4(ctx);
  ctx.light('R9_in_use', true);                     // he is in there: the red dot at the end of the dark hall
  refuse(ctx, 'd_9_outer', SPECIAL.r9OuterLocked);  // until Dani's badge (03:05)
  ctx.clock('03:01');
  ctx.dreadSetup({ floor: 0.5, cap: 1, gideon: 0 });
  ctx.ambience('dread', 4);

  const dani = S.dani = ensureDani(ctx, { x: Math.max(1.2, p.pos.x - 1.6), z: p.pos.z + 0.6 });
  ctx.objective(OBJ.goWithDani, R9_DOOR_AIM);
  let stopFollow = dani ? dani.follow('player', { distance: ROOM9.daniGap, speed: ROOM9.daniSpeed, maxSpeed: ROOM9.daniCatchUp, haltWhenTargetHalts: true, waitBeyond: 0 }) : () => {};
  ctx.onCleanup(() => stopFollow());

  // the watchers: progress, halts, the bays, the flicker, her line from behind, refusal
  const W8 = { maxX: leadX(ctx), lastProg: G.time, still: 0, said16: 0, last16: -1e9, warned: false, refused: false,
    bay: false, flick: false, n17: false, t: G.time };
  const stopWatch = ctx.every(0, () => {
    const now = G.time, dt = Math.min(0.1, now - W8.t); W8.t = now;
    const x = leadX(ctx);
    if (x > W8.maxX + 0.5) { W8.maxX = x; W8.lastProg = now; }
    // the dark comes closer, the heart goes up
    ctx.dreadSetup({ floor: 0.5 + 0.3 * clamp01((x - 24) / 22) });
    // halting, or turning to look at her: "Go on. I'm right behind you." (she stands still)
    if (dani && p.room !== 'staff_room' && W8.said16 < 2) {
      const looking = p.isLookingAt && p.isLookingAt(V(dani.pos.x, 1.4, dani.pos.z), 0.45, 12);
      const halted = (p.speed || 0) < 0.25;
      W8.still = (looking || halted) ? W8.still + dt : 0;
      if (W8.still >= ROOM9.haltLine && now - W8.last16 > 18) { W8.said16++; W8.last16 = now; W8.still = 0; ctx.say('N5-16', { wait: false }); }
    }
    if (!W8.bay && x > 30) {                          // Bay B: Bed 4 empty, curtain right back; lightning through the arch
      W8.bay = true;
      try { audio.thunder({ intensity: 0.75, delay: 0.6 }); } catch (e) { /* no audio */ }
    }
    if (!W8.flick && x > 36) {                        // the torch flickers once
      W8.flick = true;
      if (p.flashlight && p.flickerFlashlight) p.flickerFlashlight(1.1);
      else ctx.light('P5', true, { flicker: 1 });
      ctx.sound('light_tick', { pos: V(x + 2, 2.6, 13.5), volume: 0.5 });
    }
    if (!W8.n17 && x > 40) { W8.n17 = true; ctx.say('N5-17', { wait: false }); }
    // refusing: no progress toward the room
    const idle = now - W8.lastProg;
    if (!W8.warned && idle > ROOM9.refuseWarn) { W8.warned = true; ctx.say('N5-45', { wait: false }); }
    if (!W8.refused && idle > ROOM9.refuse) W8.refused = true;
  });

  // E5-12: within 3 m of the door — or the refusal
  // (duo: either player at the door — both sims see the same two people, so they move on together)
  await ctx.until(() => {
    if (!W8.refused && G.time - W8.lastProg > ROOM9.refuse + 5) W8.refused = true;     // never wait forever
    return W8.refused || people(ctx).some((q) => q.room === 'corr_main' && Math.hypot(q.pos.x - 48, q.pos.z - 13.5) <= ROOM9.doorDist);
  });
  if (W8.refused) { stopWatch(); stopFollow(); return refusal(ctx, S); }
  stopWatch();
  stopFollow();
  ctx.dreadSetup({ floor: 0.82 });
  ctx.clock('03:05');
  ctx.objective(null);
  ctx.waypoint(null);
  const set = prepRoom(ctx, S);

  // Dani reaches past and taps a badge that reads WREN, C. (If she fell far behind — the player ran — she is simply
  // there, out of the dark behind them, the way she always is.)
  // (duo: measured from the one at the door, not from this game's own player — on a laggard's game she used to be
  // put behind the laggard in the staff room and walk the whole hall at 2.2 m/s, leaving that game 20+ s behind)
  const lead = ctx.duo ? (nearestTo(ctx, 48, 13.5) || p) : p;
  const leadNow = () => sameOne(ctx, lead) || lead;
  const toLead = () => { const q = leadNow(); return Math.hypot(dani.pos.x - q.pos.x, dani.pos.z - q.pos.z); };
  if (dani && toLead() > 6) {
    const caught = await ctx.until(() => toLead() < 5, 3);
    if (!caught) {
      const bx = leadNow().pos.x - 3.4, bz = 13.5;
      const seen = people(ctx).some((q) => q.isLookingAt && q.isLookingAt(V(bx, 1.3, bz), 0.9, 20));
      if (!seen) dani.teleport({ x: bx, z: bz }, E);
    }
  }
  if (dani) {
    await ctx.walk(dani, DANI_READER, { arriveYaw: E, speed: toLead() > 6 ? 2.2 : 1.4 });
    dani.lookAt(R9_READER);
    dani.setAnim('reach', { fade: 0.3 });
    await ctx.sleep(0.6);
  }
  { const r = ctx.api('reader_d_9_outer'); if (r) { r.setText && r.setText(READERS.room9); r.setLed && r.setLed('green'); } }
  ctx.sound('reader_ok', { pos: R9_READER });
  ctx.toast(READERS.room9, 2.8);
  if (dani) dani.setAnim('idle', { fade: 0.5 });
  await ctx.say('N5-18');
  await ctx.say('N5-19');
  ctx.door('d_9_outer', { locked: false, prompt: null, canOpen: null, onUse: null, open: true, by: 'dani' });
  ctx.checkpoint('n5:airlock');
  doorGlow(ctx, S);

  // E5-13: the airlock. She steps in behind you and the door closes.
  W8.lastProg = G.time; W8.warned = false;
  const inAirlock = () => people(ctx).some((q) => q.room === 'room9_lobby');
  const gotIn = await ctx.until(() => {
    if (inAirlock()) return true;
    const idle = G.time - W8.lastProg;
    if (!W8.warned && idle > ROOM9.refuseWarn) { W8.warned = true; ctx.say('N5-45', { wait: false }); }
    return idle > ROOM9.refuse ? 'refused' : false;
  });
  if (gotIn === 'refused') return refusal(ctx, S);
  ctx.clock('03:06');
  if (dani) {
    await ctx.walk(dani, DANI_AIRLOCK, { arriveYaw: E, speed: 1.3, timeout: 6 });
    dani.lookAt('player');
  }
  // the outer door shuts behind her; it answers "Dani's in the way."
  // duo: it waits for a partner who is nearly at the door, never for one lagging down the hall (that wait used to
  // cost the laggard's game the full 8 s, put it > 6 s behind the host's n5:inside and earn it a skipTo restart;
  // the laggard is brought in with a fade as the inner door opens, below)
  const shutOk = ctx.duo
    ? () => people(ctx).every((q) => {
      const d = Math.hypot(q.pos.x - 48, q.pos.z - 13.5);
      return (q.room === 'room9_lobby' || q.room === 'side_room_9') ? d > 0.9 : d > 4.5;
    })
    : () => people(ctx).every((q) => q.room === 'room9_lobby' && Math.hypot(q.pos.x - 48, q.pos.z - 13.5) > 0.9);
  await ctx.until(shutOk, 8);
  ctx.door('d_9_outer', { open: false, by: 'dani', prompt: SPECIAL.r9OuterAirlock, onUse: (d) => { d.rattle && d.rattle('player'); return true; }, locked: true });
  ctx.sound('lock_click', { pos: V(48, 1.1, 13.5), volume: 0.6 });
  // Rosa's coat
  ctx.tap({ id: 'n5_coat', at: ['r9_coat'], y: 1.45, prompt: LOOKS.airlockCoat, priority: 1, radius: 1.8, angle: 0.35, once: false });
  await ctx.say('N5-20');

  // "Go in there." (hold 1.5 s) — during the hold, whispered: "...Don't go in there."
  ctx.door('d_9_inner', { locked: true, prompt: '', onUse: () => true, open: false });
  const tap = ctx.tap({ id: 'n5_inner', at: INNER_AIM, prompt: SPECIAL.r9InnerN5, hold: ROOM9.innerHold, radius: 2.9, angle: 0.75, los: false, priority: 7 });
  let whispered = false;
  const stopW = ctx.every(0, () => {
    const h = tap.handle;
    if (!whispered && h && h.progress > 0.04) { whispered = true; ctx.say('N5-21', { wait: false }); }
  });
  const t0 = G.time;
  let nagged = false;
  const opened = await ctx.until(() => {
    if (tap.done) return 'player';
    if (!nagged && G.time - t0 > ROOM9.airlockNag) { nagged = true; ctx.say('N5-22', { wait: false }); }
    if (G.time - t0 > ROOM9.airlockSelf) return 'dani';
    return false;
  });
  stopW();
  if (opened === 'dani') {
    tap.cancel();
    await ctx.say('N5-23');
    if (dani) {
      await ctx.walk(dani, { x: 50.35, z: 13.05 }, { arriveYaw: E, speed: 1.3, timeout: 4 });
      dani.setAnim('reach', { fade: 0.3 });
      await ctx.sleep(0.5);
      dani.setAnim('idle', { fade: 0.4 });
    }
  }
  // duo (CONTRACT3): a player still out in the hall is brought into the airlock as the inner door opens, with a
  // short fade. Each game moves its OWN player (ctx.players are views without teleport; the partner's avatar
  // follows from their own game), so on the laggard's game it is the local player that is moved.
  const lagging = ctx.duo && !ctx.skipping && p && p.pos && p.room !== 'room9_lobby' && p.room !== 'side_room_9';
  if (lagging) {
    p.frozen = true;
    await ctx.fade(1, 0.2);
    // (CONTRACT5: each laggard to the airlock point of their own slot, so two or three of them never land together)
    // (one already standing on that point, inside: the next free one — two spare places, then the other slots)
    const mine = AIRLOCK[ctx.slot | 0] || AIRLOCK[0];
    const inside = people(ctx).filter((q) => q.local === false && q.room === 'room9_lobby');
    const al = [mine, ...AIRLOCK_SPARE, ...AIRLOCK.filter((a) => a !== mine)]
      .find((a) => inside.every((q) => Math.hypot(q.pos.x - a.x, q.pos.z - a.z) > 0.5)) || mine;
    p.teleport({ x: al.x, z: al.z }, E);
    if (p.pitch !== undefined) p.pitch = 0;
  }
  ctx.door('d_9_inner', { locked: false, prompt: null, onUse: null, open: true, by: opened === 'dani' ? 'dani' : 'player' });
  if (lagging) {
    try { if (G.render && G.render.lights && G.render.lights.snap) G.render.lights.snap(); } catch (e) { /* no renderer */ }
    await ctx.sleep(0.05);
    p.frozen = false;
    ctx.fade(0, 0.25);
  }
  ctx.sound('door_creak', { pos: INNER_AIM, volume: 0.5 });
  return 'in';
}

/* ---------------------------------------------- E5-14: the player will not go (or will not go in) */

async function refusal(ctx, S) {
  const dani = S.dani || ensureDani(ctx, { x: 10, z: 13.5 });
  ctx.objective(null);
  ctx.waypoint(null);
  await ctx.say('N5-46');
  prepRoom(ctx, S);
  // she walks to Room 9 alone; the door, the door
  if (dani) {
    dani.lookAt(null);
    const w = ctx.walk(dani, { x: 47.2, z: 13.5 }, { speed: 1.25, arriveYaw: E });
    await ctx.wait(w, 50);
    ctx.door('d_9_outer', { locked: false, prompt: null, onUse: null, open: true, by: 'dani' });
    await ctx.walk(dani, { x: 50.3, z: 13.5 }, { speed: 1.1, timeout: 6 });
    ctx.door('d_9_outer', { open: false, by: 'dani' });
    dani.setVisible && dani.setVisible(false);
  }
  ctx.clock('03:07', { tick: true });
  // the PA opens for six seconds: the waltz, a long tone, a click
  ctx.pa('PA-4', { wait: false });
  await ctx.sleep(1.4);
  const waltz = ctx.loop('radio_waltz', { volume: 0.5, bubble: true });
  await ctx.sleep(3.6);
  waltz.stop(0.3);
  const tone = ctx.loop('flatline', { volume: 0.45, bubble: true });
  await ctx.sleep(2.0);
  tone.stop(0.05);
  ctx.sound('click', { volume: 0.8 });
  await ctx.sleep(0.8);
  return 'refused';
}

/* ============================================================================================================
 * E2 — INSIDE (first person, full control; about 50 s)
 * ========================================================================================================== */

async function inside(ctx, S) {
  const p = ctx.player;
  ctx.mark('n5:inside', { at: { x: 52.35, z: 13.5, yaw: E } });
  // ensure: Room 9 dressed, the doors as they are when you step through, Dani in the airlock behind you
  const set = prepRoom(ctx, S);
  doorGlow(ctx, S);
  emptyBed4(ctx);
  ctx.light('R9_in_use', true, { instant: true });
  ctx.door('d_9_outer', { open: false, instant: true, locked: true, prompt: SPECIAL.r9OuterAirlock, onUse: (d) => { d.rattle && d.rattle('player'); return true; } });
  ctx.door('d_9_inner', { locked: false, prompt: null, onUse: null, open: true });
  ctx.door('d_9_back', { locked: true, enabled: false, open: false, instant: true });
  const dani = S.dani = ensureDani(ctx, DANI_AIRLOCK);
  const g = S.gideon || ensureGideon(ctx, GIDEON_WORK, SOUTH);
  S.gideon = g;
  ctx.objective(null);
  ctx.waypoint(null);
  ctx.dreadSetup({ floor: 0.8, cap: 1, gideon: 0 });
  ctx.bubble(0.75);                                  // close and quiet in here
  ctx.ambience('room', 2);
  p.speedMul = ROOM9.roomSpeed / 2.4;                // walk speed capped at 1.5 m/s until "RUN."
  p.canRun = false;

  // 1. the ordinary thing: lamp, wallpaper, flowers, the radio. The clock on the wall says 03:07 and is not ticking.
  await ctx.until(() => p.room === 'side_room_9' && p.pos.x > 51.45, 6);
  ctx.clock('03:07', { tick: true });
  ctx.sound('clock_tick_loud', { volume: 0.7 });

  // Dani comes in behind you (while you look into the room) and stands against the door
  (async () => {
    // only once the player is well inside (never on a timer: the door must not shut with them in the airlock)
    await ctx.until(() => p.room === 'side_room_9' && p.pos.x > 52.35 && !(p.isLookingAt && p.isLookingAt(V(51.2, 1.3, 13.5), 0.9, 8)));
    if (S.danied) return;
    S.danied = true;
    if (dani) { dani.teleport(DANI_R9, E); dani.setAnim('still', { fade: 0 }); dani.lookAt('player'); }
    ctx.door('d_9_inner', { open: false, by: 'dani', locked: true, prompt: SPECIAL.r9OuterAirlock, onUse: (d) => { d.rattle && d.rattle('player'); return true; } });
  })();

  // noticing: if the player comes round the curtain (or right up to him) the scene does not wait
  let noticed = false;
  const notice = () => {                             // (duo: either of you — both games see both, so they stay in step)
    if (noticed) return true;
    for (const q of people(ctx)) {
      const behind = q.pos.x > 54.25 && q.pos.z < 13.7;
      const near = g && Math.hypot(g.pos.x - q.pos.x, g.pos.z - q.pos.z) < 1.9;
      if (behind || near) noticed = true;
    }
    return noticed;
  };
  const beat = (s) => (ctx.skipping ? Promise.resolve() : ctx.until(notice, s));
  const tSet = G.time;

  // 2–3. the large gesture: the bag lifted high onto the hook at full reach…
  if (g && !ctx.skipping) {
    g.setAnim('reach', { fade: 0.5 });
    g.lookAt(V(STAND_N.x + 0.05, 2.15, STAND_N.z));
    g.hum(true);
  }
  await beat(2.6);
  hangBag(set);
  if (g) g.lookAt(V(57.85, 0.95, 13.2));
  if (g && !ctx.skipping) g.setAnim('idle', { fade: 0.4 });
  await beat(0.5);
  // …the syringe held up to the lamp at arm's length, and flicked
  if (g && set.syringe && g.character && g.character.attach) { g.character.attach(set.syringe, 'handR'); }
  if (g && !ctx.skipping) { g.setAnim('reach', { fade: 0.45 }); g.lookAt(V(58.0, 1.95, 12.05)); g.hum(false); }
  await beat(1.7);
  ctx.sound('click', { pos: V(57.3, 1.8, 12.2), volume: 0.35 });          // tap, tap
  await beat(0.25);
  ctx.sound('click', { pos: V(57.3, 1.8, 12.2), volume: 0.3 });
  await beat(0.8);
  // …he bends, pins the forearm flat, pushes the needle into the line. The figure in the bed lifts its free arm.
  if (g && !ctx.skipping) { g.face && ctx.wait(g.face(SOUTH, 0.4), 1); g.setAnim('work_bent', { fade: 0.5 }); g.lookAt(V(57.85, 0.8, 13.0)); }
  set.armWant = 1;
  await beat(0.6);
  // 4. the hand: past the south edge of the curtain, real and lit, gripping the rail. Beside it the tray, the mint wrapper.
  ctx.say('N5-24', { wait: false });
  await beat(Math.max(0.2, 10 - (G.time - tSet)));
  // 5. at 10 s the thumb presses home. The hand on the rail tightens, lets go, opens toward you, closes on nothing, rests.
  ctx.sound('hiss_inject', { pos: V(57.6, 0.9, 13.1), volume: 0.5 });
  G.blood?.beat?.('inject');                          // blood.js: the drip from the hand on the rail
  if (set.hand && set.hand.release) set.hand.release();
  set.armWant = 0.15;
  ctx.dread(1);
  // the monitor slows to one long tone (10 → 14 s)
  const slowFrom = G.time;
  const stopSlow = ctx.every(0, () => {
    const k = clamp01((G.time - slowFrom) / 4);
    if (set.monitorLoop) set.monitorLoop.setRate(1 - 0.62 * k);
  });
  await beat(Math.max(0.2, 14 - (G.time - tSet)));
  stopSlow();
  // 6. one long tone. He reaches over and switches it off. Click.
  if (set.monitorLoop) { set.monitorLoop.stop(0.05); set.monitorLoop = null; }
  set.flatLoop = ctx.loop('flatline', { at: ['r9_monitor'], y: 1.2, volume: 0.5, bubble: true });
  { const m = ctx.api('r9_monitor'); if (m && m.setState) m.setState('flat'); }
  set.armWant = 0;
  await beat(1.4);
  if (g && !ctx.skipping) { g.setAnim('reach', { fade: 0.35 }); g.lookAt(V(58.5, 1.25, 14.7)); }
  await beat(1.1);
  if (set.flatLoop) { set.flatLoop.stop(0.02); set.flatLoop = null; }
  ctx.sound('click', { pos: V(58.5, 1.2, 14.7), volume: 0.9 });
  { const m = ctx.api('r9_monitor'); if (m && m.setState) m.setState('off'); }
  if (g && !ctx.skipping) g.setAnim('still', { fade: 0.5 });
  if (g) g.lookAt(V(57.85, 0.95, 13.2));
  // 7. total silence, three seconds: every bus, the rain, the room
  if (!ctx.skipping) { try { audio.muteAll(3); } catch (e) { /* no audio */ } }
  await ctx.sleep(3.0);
  // 8. the head turn: toward the curtain, toward you. "You're not at your tea, Birdie."
  if (g) { g.lookAt('player'); }
  ctx.dread(1);
  await ctx.sleep(0.7);
  await ctx.say('N5-25');
  // 9. round the curtain: apron, mask, gloves, the lamp in his glasses. Not startled. He looks past you.
  if (g) {
    g.setAnim('idle', { fade: 0.4 });
    g.lookAt(null);
    const w = ctx.walk(g, GIDEON_ROUND, { speed: 0.95, arriveYaw: W, timeout: 9 });
    await ctx.wait(w, 10);
    g.lookAt(dani ? dani : null);
    G.blood?.beat?.('round');                        // blood.js: his apron and gloves, as he comes round the curtain
  }
  await ctx.say('N5-26');
  // the player must be in the room for what follows (the lock, the exit): from the doorway, Dani nudges; a player who
  // will not come in at all is treated as one who stands still (he comes to them, F-02c)
  // (in = clear of the inner door's swing; duo: either of you — the other is brought in below)
  const inRoom = () => people(ctx).some((q) => q.room === 'side_room_9' && q.pos.x > 51.6);
  if (!inRoom() && !ctx.skipping) {
    let nudges = 0, last = G.time;
    ctx.objective(OBJ.goIn || null, V(53.0, 1.2, 13.5));
    const r = await ctx.until(() => {
      if (inRoom()) return 'in';
      if (G.time - last > 14 && nudges < 3) { nudges++; last = G.time; ctx.say('N5-16', { wait: false }); }
      return G.time - last > 20 && nudges >= 3 ? 'refused' : false;
    });
    if (r === 'refused') {
      S.stoodStill = true;
      if (g) { g.setAnim('reach', { fade: 0.6 }); g.lookAt('player'); await ctx.walk(g, { x: p.pos.x + 0.9, z: p.pos.z }, { speed: 0.9, timeout: 10 }); }
      // duo: the host decides (CONTRACT3 rule 6) — the guest waits for the host's ending, with a late fallback
      if (ctx.duo && !(G.net && G.net.isHost)) await ctx.sleep(8);
      await finalCatch(ctx, S, 'stood');
      return 'stood';
    }
    ctx.objective(null);
    ctx.waypoint(null);
  }
  // the door is about to be locked behind you: nobody is left standing in its swing or out in the airlock
  if (p.room !== 'side_room_9' || p.pos.x < 51.6) {
    // (co-op: never onto someone already standing there — the next free place along)
    const first = p.pos.z > 13.5 ? 13.9 : 13.3;
    const cands = [{ x: 52.4, z: first }, { x: 52.4, z: first > 13.5 ? 13.3 : 13.9 }, { x: 53.0, z: 13.9 }, { x: 53.0, z: 13.3 }];
    const others = ctx.duo ? people(ctx).filter((q) => q.local === false) : [];
    const pick = cands.find((c) => others.every((q) => Math.hypot(q.pos.x - c.x, q.pos.z - c.z) > 0.55)) || cands[0];
    p.teleport(pick, E);
  }
  await ctx.say('N5-27');                            // from behind
  // 10. the lock clicks; she stands against it, hands behind her back, crying, her voice steady
  ctx.sound('lock_click', { pos: V(51.1, 1.1, 13.5), volume: 1.0 });
  S.danied = true;
  if (dani) { dani.teleport(DANI_R9, E); dani.setAnim('still', { fade: 0.3 }); dani.lookAt('player'); }
  ctx.door('d_9_inner', { open: false, instant: true, locked: true });
  await ctx.sleep(0.6);
  if (g) g.lookAt('player');
  await ctx.say('N5-28');
  if (dani && !ctx.skipping) { dani.setAnim('reach', { fade: 0.6 }); }
  await ctx.say('N5-29');

  // 12. "RUN." Three metres along the same wall a green EXIT sign glows over the back door. The speed cap lifts.
  ctx.light('R9_exit', true, { intensity: 3.0 });
  { const ex = ctx.api('r9_exit_sign'); if (ex && ex.setOn) ex.setOn(true); }
  ctx.door('d_9_back', { locked: false, enabled: true, prompt: null, onUse: null, canOpen: null });
  ctx.objective(OBJ.run, BACK_AIM);
  ctx.sound('stinger_soft', { volume: 0.7 });
  ctx.dread(1);
  p.speedMul = 1; p.canRun = true; p.autoOpenDoors = true;
  setRunToggle(true);
  runCard(ctx);
  // the scene's props are done moving: back into Room 9's batch now, not seconds into the chase (perf, phones)
  if (ctx.level && ctx.level.settleNow) ctx.level.settleNow('side_room_9');

  // stood still for 10 s → he walks over with his hands open: catch, F-02c. Moving → the chase begins at the door.
  // Duo (CONTRACT3 rule 6): it takes BOTH of you standing still, and only the host's game decides the catch (the
  // guest's Gideon walks over too, to the same person, and the host's ending reaches the guest); stillness is
  // counted from where each player stopped, so a partner's network jitter neither counts as moving nor as still.
  let moved = 0, lx = p.pos.x, lz = p.pos.z, still = 0, approaching = 0;
  const decides = () => !ctx.duo || !!(G.net && G.net.isHost);
  const anchors = new Map(), from0 = new Map();
  const keyOf = (q) => q.id != null ? q.id : (q.local === false ? 'peer' : 'me');
  const everyoneStill = (dt) => {
    const list = people(ctx); let all = list.length > 0;
    for (const q of list) {
      const k = keyOf(q); let a = anchors.get(k);
      if (!a || Math.hypot(q.pos.x - a.x, q.pos.z - a.z) > 0.15) { a = { x: q.pos.x, z: q.pos.z, t: 0 }; anchors.set(k, a); } else a.t += dt;
      if (a.t < ROOM9.standStill) all = false;
    }
    return all;
  };
  const movedSince = () => people(ctx).reduce((m, q) => { const a = from0.get(keyOf(q)); return a ? Math.max(m, Math.hypot(q.pos.x - a.x, q.pos.z - a.z)) : m; }, 0);
  // who he walks to in co-op: the host's player (ctx.host, by net.hostId), the same on every screen
  const hostView = () => {
    const h = ctx.host;
    return (h && h.pos && (sameOne(ctx, h) || h)) || people(ctx).find((q) => (G.net && G.net.isHost) ? q.local !== false : q.local === false) || p;
  };
  const res = await ctx.until(() => {
    // (duo: the first of the two out of the back door starts the chase for both; solo: ctx.players is [the player])
    if ((ctx.players || [p]).some((q) => q && q.pos && (q.room === 'service_lobby' || (q.pos.z > 16.6 && q.pos.x < 51.1)))) return 'out';
    if (ctx.duo) {
      if (!approaching && everyoneStill(G.dt || 1 / 60)) {
        approaching = G.time;
        for (const q of people(ctx)) from0.set(keyOf(q), { x: q.pos.x, z: q.pos.z });
        const t = hostView();
        if (g) { g.setAnim('reach', { fade: 0.6 }); g.lookAt('player'); }
        ctx.dread(1);
        ctx.sound('stinger_soft', { volume: 0.5 });
        ctx.after(1.2, () => { if (g && !S.ended) ctx.walk(g, { x: t.pos.x + 0.8, z: t.pos.z + 0.2 }, { speed: 0.75, timeout: 9, keepLook: true }); });
      }
      if (!approaching) return false;
      if (movedSince() > 1.0) return 'out';                          // one of you ran after all: the chase
      const t = hostView();
      const reached = g && G.time - approaching > 1.2 && Math.hypot(g.pos.x - t.pos.x, g.pos.z - t.pos.z) < 1.15;
      if (decides()) return reached || G.time - approaching > 12 ? 'caught' : false;
      return G.time - approaching > 20 ? 'caught' : false;             // guest: only if the host's ending never came
    }
    const step = Math.hypot(p.pos.x - lx, p.pos.z - lz); lx = p.pos.x; lz = p.pos.z;
    moved += step;
    still = step < 0.004 ? still + (G.dt || 1 / 60) : 0;
    if (!approaching && still >= ROOM9.standStill) {
      // he opens his hands first (a second to read it), then comes, slowly; any real movement turns it into the chase
      approaching = G.time; moved = 0;
      if (g) { g.setAnim('reach', { fade: 0.6 }); g.lookAt('player'); }
      ctx.dread(1);
      ctx.sound('stinger_soft', { volume: 0.5 });
      ctx.after(1.2, () => { if (g && !S.ended) ctx.walk(g, { x: p.pos.x + 0.8, z: p.pos.z + 0.2 }, { speed: 0.75, timeout: 9, keepLook: true }); });
    }
    if (approaching && moved > 1.0) return 'out';                    // he is coming: the player ran after all
    if (approaching && g && G.time - approaching > 1.2 && g.distToPlayer() < 1.15) return 'caught';
    if (approaching && G.time - approaching > 12) return 'caught';    // (he could not reach them: a wall, a door)
    return false;
  });
  if (dani && !ctx.skipping) dani.setAnim('still', { fade: 0.5 });
  if (res === 'caught') {
    S.stoodStill = true;
    await finalCatch(ctx, S, 'stood');
    return 'stood';
  }
  return 'out';
}

/** The bag leaves his hand and hangs on the stand's hook. */
function hangBag(set) {
  if (!set.bag || !G.scene) return;
  const st = set.standG;
  const hx = Math.cos(0.4) * 0.115, hz = Math.sin(0.4) * 0.115;
  const base = st ? st.getWorldPosition(new THREE.Vector3()) : V(STAND_N.x, 0, STAND_N.z);
  const rot = st ? st.rotation.y : 0.4;
  const c = Math.cos(rot), s = Math.sin(rot);
  G.scene.add(set.bag);
  set.bag.position.set(base.x + hx * c + hz * s, 1.935, base.z - hx * s + hz * c);
  set.bag.rotation.set(0, rot - 0.4 + W, 0);
  set.bag.scale.set(1, 1, 1);
  if (G.level && G.level.adopt) G.level.adopt(set.bag, 'side_room_9');   // room-culled with Room 9 (perf)
  if (set.curtain && set.curtain.addSource) set.curtain.addSource(set.bag);
}

/** First time only: how running works on this device (touch: a toggle in the chase). */
function runCard(ctx) {
  if (ctx.skipping || G.flags.tut_run) return;
  G.flags.tut_run = true;
  const h = G.hud;
  const text = G.isTouch ? 'RUN: tap to run, tap again to walk. Running drains stamina.' : 'Shift: run. Running drains stamina.';
  if (h && h.tutorial) h.tutorial(text, 5);
}

/* ============================================================================================================
 * E3 — THE CHASE (typically 90 s, hard cap 150 s)
 * ========================================================================================================== */

async function chase(ctx, S, { refused = false } = {}) {
  const p = ctx.player;
  if (!refused) ctx.mark('n5:chase', { at: CHASE_MARK });
  // ensure: Room 9 is behind you, its back door open; Gideon inside (or at the outer door, if you never went in)
  const set = prepRoom(ctx, S);
  set.armWant = 0;
  if (set.hand && set.hand.setPose) set.hand.setPose('rest', { instant: true });
  { const m = ctx.api('r9_monitor'); if (m && m.setState) m.setState('off'); }
  if (set.monitorLoop) { set.monitorLoop.stop(0.1); set.monitorLoop = null; }
  emptyBed4(ctx);
  const g = S.gideon = ensureGideon(ctx, refused ? { x: 49.6, z: 13.5 } : GIDEON_ROUND, refused ? W : SOUTH);
  const dani = S.dani = ensureDani(ctx, refused ? { x: 50.2, z: 13.2 } : DANI_R9);
  if (S.coldChase && g && !refused) { g.teleport(GIDEON_ROUND, W); g.setAnim('idle', { fade: 0 }); }
  if (refused) {
    // E5-14: the chase starts with him at `r9_out`, out in the hall, never shut in the airlock behind its locked doors
    // (he only swept the airlock and Room 9 for 150 s, then the cap teleported him onto you). Anyone near enough to
    // see the door watches him come out of it; from further off he is simply there at the dark end of the hall.
    S.outOfAirlock = people(ctx).some((q) => q.room === 'room9_lobby' || Math.hypot(q.pos.x - R9_OUT.x, q.pos.z - R9_OUT.z) < 14);
    if (g) g.teleport(S.outOfAirlock ? { x: 49.7, z: 13.5 } : R9_OUT, W);
    ctx.door('d_9_inner', { open: false, instant: true });
  } else {
    ctx.door('d_9_back', { locked: false, enabled: true, open: true, prompt: null, onUse: null });
    ctx.door('d_9_inner', { open: false, instant: true, locked: true });
    if (dani) { dani.setVisible && dani.setVisible(true); }
  }
  ctx.door('d_9_outer', { locked: true, prompt: SPECIAL.r9OuterLocked, onUse: (d) => { d.rattle && d.rattle('player'); return true; } });
  ctx.clock('03:07');
  ctx.bubble(null);
  ctx.ambience('chase', 1.5);
  ctx.dreadSetup({ floor: 0.6, cap: 1, gideon: 1 });
  p.speedMul = 1; p.canRun = true; p.autoOpenDoors = true;
  setRunToggle(true);
  if (refused) runCard(ctx);

  // E5-20: the lights die ward-wide, except P1–P4 and the station
  blackout(ctx);
  // Room 9's set piece and Bed 4 are finished: re-bake their props as soon as they are still (they are in view
  // down the hall while you sprint; drawn one call per mesh they pushed phones past 200 calls for the first seconds)
  if (ctx.level && ctx.level.settleNow) ctx.level.settleNow(['side_room_9', 'room9_lobby', 'bay_b']);
  ctx.objective(OBJ.offWard, STAIR_B_AIM);
  S.chaseT0 = G.time;

  // the doors of the chase
  refuse(ctx, 'd_lift', SPECIAL.liftChase);           // E5-21
  ctx.door('d_stair_b', { locked: true, open: false, prompt: '', canOpen: null, onUse: (d) => { d.rattle && d.rattle('player'); return true; } });
  ctx.door('d_ward', { locked: true, open: false, canOpen: null, prompt: PROMPTS.tapBadge, onUse: () => { wardDenied(ctx, S); return true; } });

  // the catches
  ctx.on('caught', (e) => { if (e && e.by === 'gideon') onCaught(ctx, S, e); });
  // hiding places, and the PA when you have been in one too long
  setupHiding(ctx, S);
  // barks, the threat pulse, the heart
  setupChaseFeel(ctx, S);

  // Gideon follows 4 s later, on foot: keys and a step-drag limp, no trolley
  ctx.after(ROOM9.gideonDelay, async () => {
    if (S.ended || !g) return;
    g.setAnim('idle', { fade: 0.3 });
    g.lookAt(null);
    g.setVisible && g.setVisible(true);
    if (refused && S.outOfAirlock) {                   // E5-14 seen from close by: the outer door opens for him
      ctx.door('d_9_outer', { locked: false, open: true, by: 'gideon', prompt: null, canOpen: null, onUse: null });
      await ctx.walk(g, R9_OUT, { speed: 1.1, arriveYaw: W, openDoors: false, timeout: 5 });
      if (S.ended) return;
      // shut behind him (left open while somebody is in the airlock: nobody is ever locked in there)
      if (!people(ctx).some((q) => q.room === 'room9_lobby')) {
        ctx.door('d_9_outer', { open: false, by: 'gideon', locked: true, prompt: SPECIAL.r9OuterLocked, onUse: (d) => { d.rattle && d.rattle('player'); return true; } });
      }
    }
    g.startChase({ freeCatches: 1 });
  });
  // Dani goes to the porters' paging handset in the service lobby (a view down both corridors) when nobody is looking
  const daniToPa = ctx.every(0.5, () => {
    if (!dani || S.daniPa) return;
    const spot = V(50.25, 1.4, 19.0);
    const seen = p.canSee && p.canSee(spot, 30);
    if (!seen && Math.hypot(p.pos.x - 50.25, p.pos.z - 19) > 7 && G.time - S.chaseT0 > 6) {
      S.daniPa = true; daniToPa();
      dani.setVisible && dani.setVisible(true);
      dani.teleport({ x: 50.25, z: 19.0 }, E);
      dani.setAnim('phone', { fade: 0 });
      dani.lookAt(null);
    }
  });
  // E5-28: the hard cap. E5-20 +8 s: "Birdie. It's me. Come back to the end room, please."
  ctx.after(8, () => { if (!S.ended) ctx.pa('N5-33', { wait: false }); });
  ctx.after(ROOM9.cap, () => hardCap(ctx, S));
  ctx.after(ROOM9.cap + ROOM9.capSafety, () => { if (!S.ended) finalCatch(ctx, S, 'cap'); });

  // ---- one objective at a time ----
  // E5-22: Stair B. "Push (hold)" → ten centimetres, a new bike chain and padlock, cold air, rain. N5-35.
  await phase(ctx, S, STAIR_B_AIM, () => ctx.tap({ id: 'n5_stairb', at: STAIR_B_AIM, prompt: PROMPTS.push, hold: 1, radius: 2.2, priority: 6 }));
  stairChained(ctx, S);
  ctx.objective(OBJ.stairA, WARD_AIM);
  // E5-23: the ward doors. ACCESS DENIED. N5-34.
  const reader = ctx.prop('badge_reader', { at: WARD_READER, id: 'n5_ward_reader', opts: { text: 'TAP BADGE', led: 'red' } });
  await phase(ctx, S, WARD_AIM, () => {
    const t = ctx.tap({ id: 'n5_ward_reader', at: reader || WARD_AIM, y: reader ? undefined : 1.25, prompt: PROMPTS.tapBadge, radius: 2.4, priority: 6 });
    const r = Promise.race([t, ctx.until(() => S.denied)]);
    r.cancelAll = () => t.cancel();
    return r;
  });
  wardDenied(ctx, S);
  ctx.objective(OBJ.help, ['station_phone']);
  // E5-24: the phone. He is held 15 m away and out of sight for the length of the call.
  await phase(ctx, S, ['station_phone'], () => ctx.tap({ id: 'n5_phone', at: ['station_phone'], y: 1.15, prompt: PROMPTS.callForHelp, hold: 1, radius: 2.3, priority: 7 }));
  await securityCall(ctx, S);
  // E5-25/26: the board, the mint. He does not need to hurry.
  await mint(ctx, S);
  // then: the rest of the chase, until a catch or the cap (both end the night)
  await ctx.until(() => S.ended);
}

/** Wait for one objective, with E5-27: 60 s without progress → N5-33 once more and the diamond pulses. */
async function phase(ctx, S, aim, makeTask) {
  const task = makeTask();
  let done = false;
  Promise.resolve(task).then(() => { done = true; });
  let nagged = S.nagged || false;
  const t0 = G.time;
  await ctx.until(() => {
    if (done || task.done || S.ended) return true;
    if (!nagged && G.time - t0 > ROOM9.stuck) {
      nagged = S.nagged = true;
      ctx.pa('N5-33', { wait: false });
      ctx.waypoint(null);
      ctx.after(0.6, () => { if (!S.ended) ctx.waypoint(aim); });
    }
    return false;
  });
  if (task.cancel) task.cancel();
  if (task.cancelAll) task.cancelAll();
  if (S.ended) await ctx.sleep(1e6);                 // the ending has the night now
}

/** E5-20: every fixture on level 4 goes off except P1–P4, the station, the exit signs and Room 9. */
function blackout(ctx) {
  ctx.lights.setHall(6, 0);
  for (const l of LIGHTS) {
    if (l.x > 90 || KEEP_LIT.has(l.id) || /^P\d+$/.test(l.id)) continue;
    ctx.light(l.id, false);
  }
  ctx.sound('thud', { volume: 0.9 });
  ctx.sound('light_pop', { pos: V(40, 2.7, 13.5), volume: 0.6 });
  try { audio.thunder({ intensity: 1, delay: 0.2 }); } catch (e) { /* no audio */ }
}

function stairChained(ctx, S) {
  ctx.door('d_stair_b', { ajar: 0.1, prompt: LOOKS.stairBGap, onUse: (d) => { d.rattle && d.rattle('player'); return true; } });
  ctx.sound('chain_rattle', { pos: STAIR_B_AIM, volume: 1 });
  ctx.prop('bike_chain', { at: { x: 48.25, z: 23.86 }, y: 1.05, rot: 0, id: 'n5_chain', opts: { span: 0.32, sag: 0.05 } });
  ctx.loop('wind_gap', { pos: STAIR_B_AIM, volume: 0.7 });
  ctx.look(LOOKS.stairBGap, 2.4);
  ctx.pa('N5-35', { wait: false });
}

function wardDenied(ctx, S) {
  if (S.denied) return;
  S.denied = true;
  const r = ctx.api('n5_ward_reader') || ctx.api('reader_d_ward');
  if (r) { r.setText && r.setText(READERS.wardDenied); r.setLed && r.setLed('red'); }
  const rr = ctx.api('reader_d_ward'); if (rr && rr !== r) { rr.setText && rr.setText(READERS.wardDenied); rr.setLed && rr.setLed('red'); }
  ctx.sound('reader_deny', { pos: WARD_AIM, volume: 1 });
  ctx.toast(READERS.wardDenied, 3.4);
  const d = ctx.door('d_ward', null);
  if (d && d.rattle) d.rattle('player');
  ctx.door('d_ward', { prompt: 'ACCESS DENIED', onUse: (dd) => { dd.rattle && dd.rattle('player'); ctx.sound('reader_deny', { pos: WARD_AIM, volume: 0.7 }); return true; } });
  ctx.pa('N5-34', { wait: false });
}

/** E5-24: "Security." He is forced to hold at least 15 m away, out of sight. Walking 3 m off ends the call. */
async function securityCall(ctx, S) {
  const p = ctx.player, g = S.gideon;
  const at = ctx.pos(['station_phone'], 1.1) || V(10, 1.1, 11.25);
  // duo: the call is the CALLER's (whoever is at the phone — the same person on both games), not each game's own
  // player: the partner running about elsewhere must not hang it up on one game only
  const caller = nearestTo(ctx, at.x, at.z) || p;
  const callerNow = () => sameOne(ctx, caller) || p;               // duo views are snapshots: look them up again
  const from = { x: caller.pos.x, z: caller.pos.z };
  // he is held away from both of you; in duo only the host's game moves him (the guest's copy is driven by it)
  if (g && g.chaseState !== 'idle' && decidesChase(ctx)) {
    g.hold(null, { teleport: 'auto', awayFrom: ctx.duo ? people(ctx).filter((q) => q.local === false).map((q) => ({ x: q.pos.x, z: q.pos.z })) : null });
  }
  ctx.sound('phone_pickup', { pos: at, volume: 0.8 });
  ctx.objective(null);
  ctx.waypoint(null);
  const away = () => { const c = callerNow(); return Math.hypot(c.pos.x - from.x, c.pos.z - from.z) > ROOM9.callWalkAway; };
  for (const id of TEXT.PHONE.n5Security) {
    if (S.ended || away()) break;
    const done = ctx.say(id);
    await ctx.until(() => S.ended || away() || false, 0.01);
    await Promise.race([done, ctx.until(() => S.ended || away())]);
  }
  if (S.ended) return ctx.sleep(1e6);
  ctx.sound('dial_tone', { pos: at, volume: 0.5 });
  S.called = true;
  ctx.flag('n5_call', true);
  // behind the phone, every row on the board wiped but one, in Dani's hand: "9 — WREN, C. — comfort care only"
  const b = ctx.api('whiteboard');
  if (b && b.setLines) b.setLines(TEXT.boardLines('final'));
}

/** E5-25/26: he stands 3 m off at the station's open front, humming, a mint in his palm. Dani walks up behind him.
 *  Duo (CONTRACT3 rule 6): he offers it to the one of you he is standing by, and only the host's game moves him and
 *  decides (stand 10 s → the mint catch; run → the last chase). The guest's game shows the same moment and leaves the
 *  outcome to the host (its Gideon is driven by the host's; the host's ending reaches it). */
async function mint(ctx, S) {
  const p = ctx.player, g = S.gideon, dani = S.dani;
  if (!g) return;
  const decides = decidesChase(ctx);
  // who he offers it to: solo the player; duo the one who made the call (nearest the phone — the same person on
  // both games), the station's open front being where he comes to
  const ph = ctx.pos(['station_phone'], 1.1) || V(10, 1.1, 11.25);
  const t = ctx.duo ? (nearestTo(ctx, ph.x, ph.z) || p) : p;
  // a free spot 3 m from them, on his side
  let tx = t.pos.x + 3, tz = t.pos.z;
  if (t.room === 'nurses_station') { tx = clamp(t.pos.x + 1.2, 9.5, 15.5); tz = 12.9; }
  else {
    const dx = g.pos.x - t.pos.x, dz = g.pos.z - t.pos.z, d = Math.hypot(dx, dz) || 1;
    tx = t.pos.x + (dx / d) * 3; tz = t.pos.z + (dz / d) * 3;
  }
  if (G.world && G.world.circleFree && !G.world.circleFree(tx, tz, 0.4) && G.nav && G.nav.nearestFree) {
    const f = G.nav.nearestFree(tx, tz); if (f) { tx = f.x; tz = f.z; }
  }
  if (decides) {
    if (g.chaseState !== 'idle') g.hold({ x: tx, z: tz, yaw: Math.atan2(-(t.pos.x - tx), -(t.pos.z - tz)) }, { teleport: 'auto' });
    else ctx.walk(g, { x: tx, z: tz }, { speed: 2.2 });
    await ctx.until(() => S.ended || Math.hypot(g.pos.x - tx, g.pos.z - tz) < 0.5, 25);
  } else {
    // guest: the host's Gideon walks to his spot; wait until he stands in front of the caller
    await ctx.until(() => { if (S.ended) return true; const q = sameOne(ctx, t) || t; return Math.hypot(g.pos.x - q.pos.x, g.pos.z - q.pos.z) < 3.6; }, 25);
  }
  if (S.ended) return ctx.sleep(1e6);
  // humming, one hand out, a mint in the palm
  g.hum(true);
  g.lookAt('player');
  g.setAnim('reach', { fade: 0.5 });
  const m = ctx.prop('mint', { at: { x: g.pos.x, z: g.pos.z }, y: 1, id: 'n5_mint' });
  if (m && g.character && g.character.attach) g.character.attach(m, 'handR');
  if (dani) {
    dani.setVisible && dani.setVisible(true);
    const bx = g.pos.x + (g.pos.x - t.pos.x) * 1.5, bz = g.pos.z + (g.pos.z - t.pos.z) * 1.5;
    if (!S.daniPa || Math.hypot(dani.pos.x - bx, dani.pos.z - bz) > 25) {
      // too far to walk in time: she simply comes out of the dark behind him
      const sp = G.nav && G.nav.nearestFree ? G.nav.nearestFree(bx, bz) : { x: bx, z: bz };
      if (sp && !(p.canSee && p.canSee(V(sp.x, 1.3, sp.z), 40))) dani.teleport(sp, 0);
    }
    dani.setAnim('idle', { fade: 0.3 });
    ctx.walk(dani, { x: g.pos.x + (g.pos.x - t.pos.x) * 0.9, z: g.pos.z + (g.pos.z - t.pos.z) * 0.9 }, { speed: 1.15 });
  }
  // a soft pull of the view toward him (the player can fight it): on a phone you would otherwise miss him behind you
  // (duo: only on the screen of the one he is offering it to, or of a partner standing close by)
  const head = V(g.pos.x, 1.6, g.pos.z);
  const pull = p.lookTrack && (t === p || t.local !== false || Math.hypot(g.pos.x - p.pos.x, g.pos.z - p.pos.z) < 8);
  if (pull) p.lookTrack(head, 0.55);
  await ctx.say('N5-44');
  if (pull) p.lookTrack(null);
  if (!decides) {
    // guest: the host decides — its Gideon either steps in (the host's catch/ending reaches this game) or runs
    // after one of you (the chase goes on, host-driven). Nothing to do here but let the chase run to its end.
    ctx.after(ROOM9.mintStand + 1, () => { const mm = ctx.propGroup('n5_mint'); if (mm) ctx.removeProp(mm); });
    return;
  }
  // stand for 10 s → he steps in. Run → he follows at pursuit speed and any catch is final.
  const tNow = () => sameOne(ctx, t) || t;                         // duo views are snapshots: look them up again
  const from = { x: t.pos.x, z: t.pos.z };
  const r = await ctx.until(() => {
    if (S.ended) return 'ended';
    const q = tNow();
    if (Math.hypot(q.pos.x - from.x, q.pos.z - from.z) > 1.4) return 'ran';
    return false;
  }, ROOM9.mintStand);
  if (S.ended) return ctx.sleep(1e6);
  if (m) ctx.removeProp(m);
  if (r === 'ran') {
    g.setAnim('idle', { fade: 0.2 });
    g.startChase({ freeCatches: 0 });                 // every catch from here on is the last
    return;
  }
  // he steps in
  g.setAnim('reach', { fade: 0.3 });
  const tq = tNow();
  const w = ctx.walk(g, { x: tq.pos.x + (g.pos.x - tq.pos.x) * 0.3, z: tq.pos.z + (g.pos.z - tq.pos.z) * 0.3 }, { speed: 1.4, timeout: 4 });
  await ctx.wait(w, 4);
  if (!S.ended) await finalCatch(ctx, S, 'mint');
}

/** E5-28: "That's enough now. Don't make him run. His knees." — he runs, and knows where you are. */
function hardCap(ctx, S) {
  if (S.ended) return;
  const g = S.gideon;
  ctx.pa('N5-37', { wait: false });
  S.capped = true;
  if (!g) { finalCatch(ctx, S, 'cap'); return; }
  const m = ctx.propGroup('n5_mint'); if (m) ctx.removeProp(m);
  g.startChase({ freeCatches: 0, mercy: false });
  g.setRelentless(true);
}

/* ---------------------------------------------------------------------------------------------- hiding */

function setupHiding(ctx, S) {
  const p = ctx.player;
  const H = S.hide = { spot: null, at: 0, count: 0, flushed: false, paT: null };
  for (const id of Object.keys(HIDES)) {
    const h = HIDES[id];
    const ht = ctx.tap({
      id: 'n5_hide_' + id, at: h.aim, y: h.y, prompt: PROMPTS.hide, radius: id.startsWith('bed') ? 2.0 : 1.9, angle: 0.55, priority: 4, once: false,
      enabled: () => !S.ended && !p.hidden && !p.seated && !p.frozen,
      onUse: () => {
        if (!p.enterHide) return false;
        const api = h.prop && ctx.api(h.prop);
        if (api && api.setOpen) { api.setOpen(1); ctx.after(0.6, () => api.setOpen(id === 'bath_curtain_hide' ? 0.08 : 0)); }
        ctx.sound(h.sound, { pos: h.pos.clone().setY(1), volume: 0.6 });
        p.enterHide({ id, pos: h.pos.clone(), yaw: h.yaw, eyeY: h.eyeY, lookLimit: h.look, slats: h.slats, exitTo: h.exitTo.clone(), exitPrompt: PROMPTS.comeOut, canExit: true, hides: true });
        return true;
      },
    });
    // co-op (CONTRACT5): one person per hide spot — player.js reads "Someone is already in there." while another is in
    if (ht && ht.handle) ht.handle.hideAt = { x: h.pos.x, z: h.pos.z };
  }
  // integrate: the locker / cupboard doors are solid and the hide camera sits behind them — while this client is inside
  // a slatted spot, the HUD slats are the door, so stop drawing the real leaves (night4 does the same for locker 6)
  const leavesOf = (id) => { const h = HIDES[id]; const api = h && h.slats && h.prop && ctx.api(h.prop); if (!api) return []; return api.door ? [api.door] : (api.leaves || []); };
  let hiddenLeaves = [];
  const showLeaves = () => { for (const o of hiddenLeaves) o.visible = true; hiddenLeaves = []; };
  ctx.onCleanup(showLeaves);
  ctx.on('hide', (e) => {
    showLeaves();
    if (e && e.hidden && e.spot && HIDES[e.spot.id]) { hiddenLeaves = leavesOf(e.spot.id); for (const o of hiddenLeaves) o.visible = false; }
  });
  ctx.on('hide', (e) => {
    if (S.ended) return;
    if (e && e.hidden) {
      H.spot = (e.spot && e.spot.id) || 'staff_room'; H.at = G.time; H.flushed = false;
      const mine = H.at;
      // entered unseen: safe for 15 s; then Dani names the room on the PA and he comes straight there
      ctx.after(ROOM9.hideSafe, () => {
        if (S.ended || !p.hidden || H.at !== mine || H.flushed) return;
        H.flushed = true;
        H.count++;
        ctx.pa(TEXT.paHideLine(H.spot, H.count > 1), { wait: false });
        ctx.after(1.6, () => { if (!S.ended && p.hidden && S.gideon && S.gideon.chaseState !== 'idle') S.gideon.flushPlayer(); });
      });
    } else { H.spot = null; }
  });
}

/* ------------------------------------------------------------------------------- barks, pulse, heart */

function setupChaseFeel(ctx, S) {
  const p = ctx.player;
  const said = { b31: -1e9, b32: -1e9, any: -1e9 };
  ctx.on('chase', (e) => {
    if (!e || e.by !== 'gideon' || S.ended) return;
    const now = G.time, g = S.gideon;
    if (now - said.any < 12 || now - S.chaseT0 < 8) return;
    if (e.state === 'pursue' && said.b31 < 0 && g && g.distToPlayer() < 16) { said.b31 = said.any = now; ctx.say('N5-31', { wait: false }); }
    else if ((e.state === 'investigate' || e.state === 'sweep') && said.b32 < 0) { said.b32 = said.any = now; ctx.say('N5-32', { wait: false }); }
  });
  ctx.every(0, () => {
    if (S.ended) return;
    const A = G.actors;
    const h = G.hud;
    let d = Infinity;
    if (A && A.threat) {
      const t = A.threat(S.threat);
      d = t.dist;
      if (h && h.setThreat) h.setThreat(t.dir === 'ahead' ? null : t.dir, t.strength);
    }
    // the heart follows how close he is (the story's dread drives audio.setDread → heartbeat, drone, breath)
    ctx.dreadSetup({ floor: 0.55 + 0.45 * clamp01(1 - (d - 2) / 18) });
    if (fx.red > 0) fx.red = Math.max(0, fx.red - (G.dt || 1 / 60) * 0.8);
  });
}

/* ---------------------------------------------------------------------------------------------- catches */

function onCaught(ctx, S, e) {
  if (S.ended) return;
  S.catches = e.count || S.catches + 1;
  if (e.final) { finalCatch(ctx, S, S.capped ? 'cap' : 'catch'); return; }
  // the first catch is free and resolves itself: he takes hold of your sleeve, you tear loose after 1.5 s
  const p = ctx.player, g = S.gideon;
  if (p.hidden && p.stand) p.stand();
  p.frozen = true;
  if (g && p.lookAt) p.lookAt(V(g.pos.x, 1.65, g.pos.z), 0.22);
  if (p.cameraKick) p.cameraKick(-0.16, 0.7);
  try { screenShake(0.75, 0.7); } catch (err) { /* no renderer */ }
  fx.red = 0.7;
  ctx.sound('grab', { volume: 1 });
  ctx.sound('stinger_hard', { volume: 0.85 });
  if (G.settings.vibration !== false) { try { vibrate([70, 50, 160]); } catch (err) { /* no vibration */ } }
  ctx.dread(1);
  ctx.say('N5-30', { wait: false, now: true });       // on the grab, never queued behind the PA (it barges in)
  // while he holds the sleeve and then stands bent over (grab + stagger), his body is no wall: a free catch next to a
  // fire door, a linen cage or a corner must never pin the player until the stagger runs out (the next catch is final)
  if (g) {
    g.solid = false;
    const wasG = g;
    ctx.after(1.5 + 4 + 0.4, () => { if (!S.ended && S.gideon === wasG) wasG.solid = true; });
  }
  ctx.after(1.5, () => {
    if (S.ended) return;
    p.frozen = false;
    p.stamina = 1;                                   // you tear loose with your breath back
    ctx.sound('cloth', { volume: 0.8 });
    if (p.cameraKick) p.cameraKick(0.08, 0.4);
  });
}

/**
 * The last catch: his hand, the stinger, the camera snatched round to him; the chase systems stop and the night
 * hands over to the ending (F1 step 1 onwards belongs to nights/ending.js).
 */
async function finalCatch(ctx, S, cause) {
  if (S.ended) return;
  S.ended = true;
  const p = ctx.player, g = S.gideon;
  const variant = cause === 'stood' ? 'stoodStill' : S.refused ? 'refused' : S.called ? 'afterCall' : 'beforeCall';
  if (p.hidden && p.stand) p.stand();
  if (g) {
    if (g.stopChase) g.stopChase();
    g.hum(false);
    // close enough to touch you (he never needs to be further than an arm's length for what comes next)
    const d = g.distToPlayer();
    if (d > 1.3) {
      const k = 0.9 / d;
      const nx = p.pos.x + (g.pos.x - p.pos.x) * k, nz = p.pos.z + (g.pos.z - p.pos.z) * k;
      if (!(G.world && G.world.circleFree) || G.world.circleFree(nx, nz, 0.3)) g.teleport({ x: nx, z: nz }, Math.atan2(-(p.pos.x - nx), -(p.pos.z - nz)));
    }
    g.lookAt('player');
    g.setAnim('reach', { fade: 0.2 });
  }
  const mt = ctx.propGroup('n5_mint'); if (mt) ctx.removeProp(mt);
  p.frozen = true;
  if (g && p.lookAt) p.lookAt(V(g.pos.x, 1.62, g.pos.z), 0.25);
  if (p.cameraKick) p.cameraKick(-0.2, 0.8);
  try { screenShake(0.9, 0.8); } catch (err) { /* no renderer */ }
  fx.red = 0.85;
  ctx.sound('grab', { volume: 1 });
  ctx.sound('stinger_hard', { volume: 1 });
  if (G.settings.vibration !== false) { try { vibrate([120, 60, 260]); } catch (err) { /* no vibration */ } }
  ctx.objective(null);
  ctx.waypoint(null);
  ctx.dread(1);
  await ctx.sleep(0.55);
  // hand-off: nothing of the chase may keep running under the ending
  teardown(ctx, S);
  clearRoom(ctx, S);
  p.frozen = true;
  ctx.ending('bed9', { variant, line: CATCH_LINES[variant], cause, called: S.called, catches: S.catches, night: 5 });
  await ctx.sleep(1e6);
}
