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
import { BED_POSES } from '../cast.js';
import { LIGHTS } from '../leveldata.js';
import { applyNightState, refuse } from './common.js';
import { trigger } from '../interact.js';
import { act, face, holdBeat, key, cue, sound, prop, narrow, holdView, handTo, clasp, headOf, silence, reduceFlashes } from './stage.js';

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
const GIDEON_WORK = { x: 57.55, z: 12.22 };          // north of the bed, side-on to the curtain, lamp behind him
const GIDEON_ROUND = { x: 54.55, z: 14.35 };        // round the curtain's south edge
const GIDEON_ROUND_ALT = [{ x: 54.75, z: 15.55 }, { x: 53.6, z: 12.9 }, { x: 55.4, z: 15.9 }];     // …when that is between you and Dani's hand
const STAND_N = { x: 56.7, z: 12.15 };              // the drip stand he hangs the bag on (north of the bed head)
const LAMP_BULB = V(58.42, 1.12, 12.02);
const PROJECTOR = V(67, 1.1, 13.6);
const STAIR_B_AIM = V(48, 1.25, 23.85);
const WARD_READER = { x: 8.12, z: 21.75 };          // a reader on the ward side of the ward doors (chase)
const WARD_AIM = V(8.25, 1.25, 21.5);
const CHASE_MARK = { x: 49.7, z: 16.9, yaw: 2.4 };
const DANI_CHOICE = { x: 52.45, z: 15.0 };          // N5-29: between you and the green sign, a way past her on her left
const HAND_AT = V(57.85, 0.98, 13.8);               // Joseph's hand, through the rail on your side of the curtain
const PORTHOLE = V(8, 1.5, 20.95);                  // the ward doors' south porthole: the one you see from the reader (d_ward, plane x = 8)
const DANI_GLASS = { x: 7.62, z: 20.86 };           // behind it, on the lobby side
const R9_OUT = { x: 47.2, z: 13.5 };                 // spec nav node `r9_out`, just west of the outer door (E5-14)

/** Lights that stay on when the ward goes dark (E5-20): P1–P4 (by setHall), the station, the exits, Room 9. */
const KEEP_LIT = new Set(['NS1', 'NS2', 'NS_lamp', 'R9_lamp', 'R9_in_use', 'R9_exit', 'SV_exit', 'LC1']);

/** The south corridor and the west link: they come on with the hall when Dani puts the lights on for him. */
const SOUTH_LIT = ['W1', 'S1', 'S2', 'S3', 'S4'];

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
/** Where somebody's eyes are, for a look that has to land on a friend. */
function headAt(ctx, q) { const n = sameOne(ctx, q) || q; return V(n.pos.x, 1.6, n.pos.z); }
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
  if (ctx.cast.okoro && ctx.cast.okoro.bedPose !== 'r9') ctx.despawn('okoro');      // (…unless he is in Room 9 already)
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
  if (bed) { bed.setState && bed.setState('backrest'); bed.setOccupant && bed.setOccupant(false); }

  // Joseph Okoro himself, propped up under the candlewick: one hand on the south rail, the other loose on the covers
  const joe = set.joe = ctx.cast.okoro || ctx.spawn('okoro');
  if (joe) {
    set.hand = railHand(joe);
    set.armK = 0; set.armWant = 0;
    joe.repose = false; joe.autoLook = false;
    joe.setVisible(true);
    joe.inBed('r9_bed', 'r9');
    face(joe, 'fear', 0.7);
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
    if (joe) joe.lookAt(g);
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
    const src = [bedG, g && g.character && g.character.group, set.standG, joe && joe.character.group].filter(Boolean);
    cur.setSources && cur.setSources(src);
    set.sources = src;
  }
  ctx.light('R9_lamp', true, { instant: true });
  { const m = ctx.api('r9_monitor'); if (m && m.setState) m.setState('normal'); }
  { const r = ctx.api('r9_radio'); if (r && r.setOn) r.setOn(true); }
  // what is behind the door: the waltz on the wireless, very quietly, and a steady monitor (both survive the bubble)
  set.radioLoop = ctx.loop('radio_waltz', { at: ['r9_radio'], y: 1.0, volume: 0.42, bubble: true });
  set.monitorLoop = ctx.loop('monitor_beep', { at: ['r9_monitor'], y: 1.2, volume: 0.42, rate: 1.0, bubble: true });

  // every frame: his arms
  ctx.every(0, () => {
    if (!set.hand) return;
    const dt = Math.min(0.05, G.dt || 1 / 60);
    set.armK += (set.armWant - set.armK) * (1 - Math.exp(-(set.armWant > set.armK ? 2.2 : 1.4) * dt));
    set.hand.step(dt, set.armK);
  });
  ctx.onCleanup(() => clearRoom(ctx, S));
  return set;
}

/*
 * His two arms in Room 9 (cast.js bed pose 'r9'; places from the hips: out, up from the mattress, down the bed).
 * The left hand has five attitudes on the south rail, the right arm goes from the covers (0) up toward the man over him (1).
 */
const RAIL = {
  grip: { at: [0.268, 0.215, -0.02], f: [1, -0.25, 0], t: [0, 0.15, -1], fingers: 'grip' },
  tight: { at: [0.268, 0.222, -0.02], f: [1, -0.38, 0], t: [0, 0.15, -1], fingers: 'fist', shake: 1 },
  open: { at: [0.262, 0.262, 0.02], f: [0.8, 0.75, -0.2], t: [-0.35, 0.5, -0.9], fingers: 'open', shake: 0.4 },
  clutch: { at: [0.262, 0.250, 0.02], f: [0.8, 0.6, -0.2], t: [-0.35, 0.5, -0.9], fingers: 'claw', shake: 0.7 },
  rest: { at: [0.268, 0.205, -0.02], f: [0.85, -0.75, 0], t: [0, 0.1, -1], fingers: 'relax' },
};
const ARM_DOWN = { at: [0.165, 0.15, 0.02], f: [-0.15, -0.16, -1], t: [-1, 0, 0.1] }, ARM_UP = { at: [0.235, 0.40, 0.03], f: [0.55, 0.8, -0.3], t: [-0.6, 0.35, -0.7] };
const place = (o, more) => ({ lap: true, over: true, at: o.at.slice(), f: o.f.slice(), t: o.t.slice(), p: [1, -0.7, 0.4], fingers: o.fingers || 'relax', ...more });
function railHand(joe) {
  const L = place(RAIL.grip), Rt = place(ARM_DOWN);
  BED_POSES.r9 = { anim: 'lie', raise: 1, cover: 'lap', armL: L, armR: Rt };
  let to = RAIL.grip, speed = 7, seq = null, clock = 0, shake = 0;
  const base = L.at.slice(), ease = (a, b, k) => { for (let i = 0; i < 3; i++) a[i] += (b[i] - a[i]) * k; };
  const go = (name, s) => { to = RAIL[name]; speed = s; };
  return {
    /** 'grip' | 'tight' | 'open' | 'clutch' | 'rest' */
    setPose(name, { speed: s = 7, instant = false } = {}) { seq = null; go(name, s); if (instant) this.step(9, 0); },
    /** Tightens, lets go and opens toward you, closes on nothing, rests: about 4.5 s. */
    release() { seq = { t: 0, steps: [['tight', 0, 9], ['open', 1.1, 6], ['clutch', 2.4, 5], ['rest', 3.3, 2.6]] }; },
    step(dt, arm) {
      clock += dt;
      if (seq) {
        seq.t += dt;
        while (seq && seq.t >= seq.steps[0][1]) { const n = seq.steps.shift(); go(n[0], n[2]); if (!seq.steps.length) seq = null; }
      }
      const k = 1 - Math.exp(-speed * dt);
      ease(base, to.at, k); ease(L.f, to.f, k); ease(L.t, to.t, k); L.fingers = to.fingers;
      shake += ((to.shake || 0) - shake) * k;
      L.at[0] = base[0]; L.at[1] = base[1] + Math.sin(clock * 41) * 0.0012 * shake; L.at[2] = base[2] + Math.sin(clock * 33 + 1) * 0.001 * shake;
      for (const n of ['at', 'f', 't']) for (let i = 0; i < 3; i++) Rt[n][i] = ARM_DOWN[n][i] + (ARM_UP[n][i] - ARM_DOWN[n][i]) * arm;
      Rt.at[1] += Math.sin(clock * 9) * 0.004 * arm;
      Rt.fingers = arm > 0.35 ? 'open' : 'relax';
      if (joe.bedPose !== 'r9' && joe.visible && joe.setBedPose) joe.setBedPose('r9');
    },
  };
}

/** Take the set piece out of the bed before the ending (the bed is Casey's now). Safe to call twice. */
function clearRoom(ctx, S) {
  const set = S.set;
  if (!set) return;
  S.set = null;
  for (const o of set.objs) { o.removeFromParent(); o.traverse && o.traverse((m) => { if (m.geometry) m.geometry.dispose(); }); }
  if (set.bag) set.bag.removeFromParent();
  if (set.syringe) set.syringe.removeFromParent();
  if (set.joe && ctx.cast.okoro === set.joe) ctx.despawn('okoro');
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
  const strip = (w, h, x, y, z) => { const q = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); q.position.set(x, y, z); q.rotation.y = -Math.PI / 2; g.add(q); return q; };
  strip(0.025, 2.0, 50.885, 1.02, 13.0);
  strip(0.025, 2.0, 50.885, 1.02, 14.0);
  const under = strip(1.0, 0.02, 50.885, 0.012, 13.5);
  under.material = m.clone(); under.material.opacity = 0.9;
  // the light that gets under it, dying away across the lino
  const pg = new THREE.PlaneGeometry(1.3, 1.25, 8, 6), pc = new Float32Array(pg.attributes.position.count * 3);
  for (let i = 0; i < pg.attributes.position.count; i++) {
    const u = pg.attributes.position.getX(i) / 1.3 + 0.5, v = Math.abs(pg.attributes.position.getY(i)) / 0.625, k = Math.pow(u, 2.2) * Math.max(0, 1 - v * v * v);
    pc[i * 3] = pc[i * 3 + 1] = pc[i * 3 + 2] = k;
  }
  pg.setAttribute('color', new THREE.BufferAttribute(pc, 3));
  const pool = new THREE.Mesh(pg, new THREE.MeshBasicMaterial({ color: 0xff9a4a, vertexColors: true, transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  pool.rotation.x = -Math.PI / 2; pool.position.set(50.23, 0.006, 13.5);
  g.add(pool);
  // the lit edge of the handle, and somebody's two feet, going across the line of light and back
  const hm = strip(0.02, 0.17, 50.8, 1.08, 13.92); hm.material = m.clone(); hm.material.opacity = 0.75;
  const dark = new THREE.MeshBasicMaterial({ color: 0x090503, transparent: true, opacity: 0.94, depthWrite: false, fog: false });
  const feet = [0, 1].map(() => { const q = new THREE.Mesh(new THREE.PlaneGeometry(0.13, 0.034), dark); q.position.set(50.879, 0.014, 13.5); q.rotation.y = -Math.PI / 2; q.renderOrder = 3; g.add(q); return q; });
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.34), dark.clone()); shade.material.opacity = 0.3;
  shade.rotation.x = -Math.PI / 2; shade.position.set(50.58, 0.008, 13.5); g.add(shade);
  const t00 = G.time;
  const stopFeet = ctx.every(0, () => {
    // seven seconds: across to the bed's side, a stop, back, a stop; one foot at a time
    const c = ((G.time - t00) % 9) / 9, k = c < 0.22 ? c / 0.22 : c < 0.5 ? 1 : c < 0.72 ? 1 - (c - 0.5) / 0.22 : 0;
    const steps = k * 4;
    for (let i = 0; i < 2; i++) {
      const n = Math.max(0, Math.min(2, Math.floor((steps + i) / 2) + clamp01((((steps + i) / 2) % 1) * 2)));
      feet[i].position.z = 13.06 + n * 0.36 + i * 0.15;
    }
    shade.position.z = (feet[0].position.z + feet[1].position.z) / 2;
  });
  ctx.onCleanup(stopFeet);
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
  const duet = { hers: null, his: null };
  /** A hum that follows a person (or stands behind the inner door), kept in step with `other`. */
  const hum = (who, names, volume, other) => {
    const all = audio.LOOP_NAMES || [], n = names.find((q) => all.includes(q));
    if (!n || ctx.skipping) return null;
    const pos = who ? V(who.pos.x, 1.5, who.pos.z) : V(51.5, 1.4, 13.5);
    const h = ctx.loop(n, { pos, volume, maxDist: 30, bubble: true, sync: other || undefined, rate: who && n === 'hum_waltz' ? 1.5 : 1 });
    if (who && h && h.setPos) ctx.every(0.1, () => { if (duet.hers === h) h.setPos(pos.set(who.pos.x, 1.5, who.pos.z)); });
    return h;
  };
  const quiet = (fade = 0.4) => { ctx.dreadSetup({ heart: 1 }); for (const k of ['hers', 'his']) if (duet[k]) { duet[k].stop(fade); duet[k] = null; } };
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
    // she hums it behind you; from the ice machine on, he hums it ahead, behind that door, and they are in time
    if (!W8.hum && dani && x > 11) {
      W8.hum = true;
      ctx.dreadSetup({ heart: 0 });                    // your heart keeps out of it until the humming is over
      duet.hers = hum(dani, ['hum_duet', 'hum_waltz'], 2.6);
    }
    if (!W8.his && x > 36) { W8.his = true; duet.his = hum(null, ['hum_waltz'], 3.4, duet.hers); }
    if (!W8.n17 && x > 44) {                          // the same note. She stops. He does not.
      W8.n17 = true;
      if (duet.hers) { duet.hers.stop(0.12); duet.hers = null; }
      ctx.after(1.5, () => { if (!W8.refused) ctx.say('N5-17', { wait: false }); });
    }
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
  if (W8.refused) { stopWatch(); stopFollow(); quiet(); return refusal(ctx, S); }
  stopWatch();
  if (duet.hers) { duet.hers.stop(0.2); duet.hers = null; }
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
    // the line where the new lino stops: she halts, a whole second, and then steps over it like anybody
    if (dani.pos.x < 46.2 && !ctx.skipping) {
      await ctx.walk(dani, { x: 46.55, z: 12.95 }, { arriveYaw: E, speed: toLead() > 6 ? 2.2 : 1.4 });
      dani.lookAt(V(47.0, 0, 13.0));
      cue(ctx, 'line');
      await ctx.sleep(1.0);
      dani.lookAt(null);
    }
    await ctx.walk(dani, DANI_READER, { arriveYaw: E, speed: toLead() > 6 ? 2.2 : 1.2 });
    dani.lookAt(R9_READER);
    dani.setAnim('reach', { fade: 0.3 });
    await ctx.sleep(0.6);
  }
  { const r = ctx.api('reader_d_9_outer'); if (r) { r.setText && r.setText(READERS.room9); r.setLed && r.setLed('green'); } }
  ctx.sound('reader_ok', { pos: R9_READER });
  ctx.toast(READERS.room9, 2.8);
  ctx.door('d_9_outer', { enabled: false });                          // it is not locked any more, and it is not yours to open
  if (dani) dani.setAnim('idle', { fade: 0.5 });
  await ctx.say('N5-18');
  await ctx.say('N5-19');
  ctx.door('d_9_outer', { enabled: true, locked: false, prompt: null, canOpen: null, onUse: null, open: true, by: 'dani' });
  ctx.checkpoint('n5:airlock');
  quiet(0.8);                                                           // the door opens and he has stopped to listen. Now you can hear your heart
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
  if (gotIn === 'refused') { quiet(); return refusal(ctx, S); }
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
  const coatLight = key(ctx, 'n5_airlock', { pos: V(50.45, 0.75, 13.3), color: 0xff9a4a, intensity: 0.55, distance: 3.2, fade: 1.2 });
  await ctx.say('N5-20');
  face(dani, 'fear', 0.7);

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
  coatLight.off(0.6);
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
      const near = g && Math.hypot(g.pos.x - q.pos.x, g.pos.z - q.pos.z) < 1.55;
      if (behind || near) noticed = true;
    }
    return noticed;
  };
  // (least: what must be seen and heard for that long even when you have walked right round to him)
  const beat = async (s, least = 0) => {
    if (ctx.skipping) return;
    if (least > 0) await ctx.sleep(Math.min(s, least));
    if (s > least) await ctx.until(notice, s - least);
  };
  const tSet = G.time;

  // 2–3. the large gesture: the bag lifted high onto the hook at full reach…
  if (g && !ctx.skipping) {
    g.setAnim('reach', { fade: 0.5 });
    g.lookAt(V(STAND_N.x + 0.05, 2.15, STAND_N.z));
    g.hum(true);
  }
  await beat(2.6, 0.8);
  hangBag(set);
  if (g) g.lookAt(V(57.85, 0.95, 13.2));
  if (g && !ctx.skipping) g.setAnim('idle', { fade: 0.4 });
  await beat(0.5);
  // …the syringe held up to the lamp at arm's length, and flicked
  if (g && set.syringe && g.character && g.character.attach) { g.character.attach(set.syringe, 'handR'); }
  if (g && !ctx.skipping) { g.setAnim('reach', { fade: 0.45 }); g.lookAt(V(58.0, 1.95, 12.05)); g.hum(false); }
  await beat(1.7, 0.8);
  ctx.sound('click', { pos: V(57.3, 1.8, 12.2), volume: 0.35 });          // tap, tap
  await beat(0.25);
  ctx.sound('click', { pos: V(57.3, 1.8, 12.2), volume: 0.3 });
  await beat(0.8);
  // …he bends, pins the forearm flat, pushes the needle into the line. The figure in the bed lifts its free arm.
  if (g && !ctx.skipping) { g.face && ctx.wait(g.face(SOUTH, 0.4), 1); g.setAnim('work_bent', { fade: 0.5 }); g.lookAt(V(57.85, 0.8, 13.0)); }
  set.armWant = 1;
  // one hand on his chest, the other with the needle at the line in the crook of his arm
  const work = g && !ctx.skipping ? [handTo(g, 'L', V(58.12, 1.12, 13.06), { seconds: 0.9 }), handTo(g, 'R', V(57.8, 0.95, 12.86), { seconds: 1.1 })] : [];
  const workOff = () => work.splice(0).forEach((h) => h.off(0.5));
  ctx.onCleanup(workOff);
  const bedLight = ctx.skipping ? null : key(ctx, 'n5_bedside', { pos: V(56.95, 1.72, 14.05), color: 0xffd2a0, intensity: 0.62, distance: 3.4, fade: 1.2 });      // the two of them, from your side of the bed
  const workLight = ctx.skipping ? null : key(ctx, 'n5_work', { pos: V(56.75, 1.12, 13.05), color: 0xffcf9c, intensity: 0.3, distance: 2.2, fade: 1.2 });      // …and what there is of his face, from below: the lamp is behind him
  if (set.joe) { set.joe.lookAt('player'); face(set.joe, 'fear', 1, 0.3); }              // he has seen you
  await beat(0.6);
  // 4. the hand: past the south edge of the curtain, real and lit, gripping the rail. Beside it the tray, the mint wrapper.
  let said24 = false;
  ctx.say('N5-24').then(() => { said24 = true; });       // (whatever you do, he finishes his sentence before he does it)
  // It hangs through the rail on your side. Take it and it grips; it is not going to make any difference, except to him.
  let holding = null, handOver = false;
  if (!ctx.skipping) {
    (async () => {
      const r = await holdBeat(ctx, {
        id: 'n5_hand', at: HAND_AT, prompt: PROMPTS.takeHisHand, timeout: 16, radius: 1.95, angle: 0.8, hold: 1.0,
        enabled: () => !handOver && !noticed, pose: 'hold_hand', side: 'L',
      });
      if (!r.ok || handOver) return;
      holding = { mine: r.mine, off: () => {} };
      ctx.flag('n5_hand', true);
      if (set.hand && set.hand.setPose) set.hand.setPose('tight', { speed: 5 });
      ctx.sound('grab', { pos: HAND_AT, volume: 0.35 });
      if (r.mine) {
        p.hands.pose('L', 'hold_hand');
        p.hands.tremble(0.35);
        // the last step is yours: from arm's length the two hands never met. Then his face, with his hand in yours under it.
        holding.off = holdView(ctx, V(58.14, 1.22, 13.41), 0.8);
        narrow(ctx, 9);
        await ctx.wait(p.walkTo({ x: 57.72, z: 14.32 }, { speed: 1.4 }), 1.3);
        p.stopWalk && p.stopWalk();
        if (S.set === set && !holding.over) p.speedMul = 0;
      }
    })();
  }
  await beat(Math.max(0.2, 10 - (G.time - tSet)));
  if (!holding && !noticed && !ctx.skipping) await ctx.until(() => holding || notice(), 3.5);      // a little longer, if you are on your way to him
  if (holding) await ctx.sleep(1.6);
  if (!ctx.skipping) await ctx.until(() => said24, 9);
  handOver = true;
  // 5. at 10 s the thumb presses home. The hand on the rail tightens, lets go, opens toward you, closes on nothing, rests.
  ctx.sound('hiss_inject', { pos: V(57.6, 0.9, 13.1), volume: 0.5 });
  G.blood?.beat?.('inject');                          // blood.js: the drip from the hand on the rail
  if (holding) { if (holding.mine) { p.cameraKick && p.cameraKick(-0.02, 0.5); try { vibrate([30]); } catch (e) { /* no vibration */ } } }
  else if (set.hand && set.hand.release) set.hand.release();
  set.armWant = 0.15;
  workOff();
  if (set.joe) { const j = set.joe; face(j, 'cry', 1, 0.2); ctx.after(1.6, () => { if (S.set === set) face(j, 'neutral', 1, 1.2); }); }
  ctx.dread(1);
  // the monitor slows to one long tone (10 → 14 s)
  const slowFrom = G.time;
  const stopSlow = ctx.every(0, () => {
    const k = clamp01((G.time - slowFrom) / 4);
    if (set.monitorLoop) set.monitorLoop.setRate(1 - 0.62 * k);
  });
  await beat(4, 2.8);
  stopSlow();
  // 6. one long tone. He reaches over and switches it off. Click.
  if (set.monitorLoop) { set.monitorLoop.stop(0.05); set.monitorLoop = null; }
  set.flatLoop = ctx.loop('flatline', { at: ['r9_monitor'], y: 1.2, volume: 0.5, bubble: true });
  { const m = ctx.api('r9_monitor'); if (m && m.setState) m.setState('flat'); }
  set.armWant = 0;
  if (set.joe) { set.joe.lookAt(null); face(set.joe, 'asleep', 1, 1.6); }
  if (holding) {
    // under the tone it lets go of you, a finger at a time
    if (set.hand && set.hand.setPose) set.hand.setPose('rest', { speed: 0.9 });
    for (let i = 0; i < 4; i++) { sound(ctx, ['sleeve', 'cloth'], { pos: HAND_AT, volume: 0.18 - 0.03 * i }); if (holding.mine) p.hands.tremble(0.35 - 0.08 * i); await ctx.sleep(0.7); }
    if (holding.mine) { p.hands.tremble(0); p.hands.pose('L', 'reach', 3.4); }
  }
  await beat(1.4, 1.4);
  if (g && !ctx.skipping) { g.setAnim('reach', { fade: 0.35 }); g.lookAt(V(58.5, 1.25, 14.7)); }
  await beat(1.1, 1.1);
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
  bedLight?.off(2.5); workLight?.off(2.5);
  if (holding && holding.mine) { holding.over = true; holding.off(); narrow(ctx, 0); p.speedMul = ROOM9.roomSpeed / 2.4; p.hands.pose('L', null); }
  cue(ctx, 'reveal');
  ctx.dread(1);
  await ctx.sleep(0.7);
  await ctx.say('N5-25');
  // 9. round the curtain: apron, mask, gloves, the lamp in his glasses. Not startled. He looks past you.
  if (g) {
    g.setAnim('idle', { fade: 0.4 });
    g.lookAt(null);
    const w = ctx.walk(g, S.roundAt = roundSpot(ctx), { speed: 0.95, arriveYaw: W, timeout: 9 });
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
  // She comes off the door and stands between you and the green light over the other one, and holds her hand out.
  let danisHand = null;
  if (dani && !ctx.skipping) {
    dani.solid = false;
    await ctx.walk(dani, DANI_CHOICE, { speed: 1.0, timeout: 4, keepLook: true });
    ctx.wait(dani.face ? dani.face('player', 0.4) : null, 1);
    dani.lookAt('player');
    face(dani, 'cry', 0.9);
    // the green is behind her, on her hair and one shoulder; what is on her face is the lamp over the bed
    ctx.light('R9_exit', true, { intensity: 1.3 });
    { const ex = ctx.api('r9_exit_sign'); if (ex && ex.setOn) ex.setOn(true); }
    key(ctx, 'n5_choice', { actor: dani, offset: { x: -0.55, y: 1.72, z: 0.95 }, color: 0xffdcb4, intensity: 0.8, distance: 2.8, fade: 0.8 });
    act(dani, 'offer_palm', 'idle', { fade: 0.5 });
    // square to you wherever you are, until it is decided
    // (co-op: once one of you has her hand she stays with that one, on every screen)
    const hers = S.handWith = () => (S.handOwner && sameOne(ctx, S.handOwner)) || p;
    const facing = ctx.every(0.2, () => {
      if (S.chaseOn || S.ended) { facing(); return; }
      const q = hers(), off = dani.yaw - Math.atan2(dani.pos.x - q.pos.x, dani.pos.z - q.pos.z);
      if (Math.cos(off) < 0.976) dani.face(q === p ? 'player' : { x: q.pos.x, z: q.pos.z }, 0.45);
    });
    const outAt = V(0, 1.0, 0);
    const reachAt = () => {
      const q = hers(), dx = q.pos.x - dani.pos.x, dz = q.pos.z - dani.pos.z, d = Math.hypot(dx, dz) || 1;
      return outAt.set(dani.pos.x + (dx / d) * 0.52, 1.14, dani.pos.z + (dz / d) * 0.52);
    };
    danisHand = handTo(dani, 'R', reachAt, { seconds: 0.8 });
    S.danisPalm = reachAt;
  } else if (dani) { dani.setAnim('reach', { fade: 0.6 }); }
  await ctx.say('N5-29');

  // 12. "RUN." Three metres along the same wall a green EXIT sign glows over the back door. The speed cap lifts.
  ctx.light('R9_exit', true, { intensity: dani && !ctx.skipping ? 1.8 : 3.0 });
  { const ex = ctx.api('r9_exit_sign'); if (ex && ex.setOn) ex.setOn(true); }
  ctx.door('d_9_back', { locked: false, enabled: true, prompt: null, onUse: null, canOpen: null });
  ctx.objective(OBJ.run, BACK_AIM);
  ctx.sound('light_tick', { pos: BACK_AIM, volume: 0.8 });
  ctx.dread(1);
  p.speedMul = 1; p.canRun = true; p.autoOpenDoors = true;
  setRunToggle(true);
  // her hand is real, and stays out. Taking it is allowed.
  let gaveHand = false, letGo = () => {};
  const offer = {};
  // how to run: as soon as you move off, or after six seconds; not across her face while she holds her hand out
  const from = { x: p.pos.x, z: p.pos.z };
  const byHer = () => dani && Math.hypot(p.pos.x - dani.pos.x, p.pos.z - dani.pos.z) < 2;
  ctx.until(() => gaveHand || (!byHer() && Math.hypot(p.pos.x - from.x, p.pos.z - from.z) > 0.6), 6).then(() => { if (!gaveHand) runCard(ctx); });
  if (dani && !ctx.skipping) {
    (async () => {
      const r = await holdBeat(ctx, { id: 'n5_dani_hand', at: () => (S.danisPalm ? S.danisPalm() : V(dani.pos.x, 1.0, dani.pos.z)), prompt: PROMPTS.takeHerHand, timeout: 60, radius: 1.7, angle: 0.7, enabled: () => !S.ended && !S.chaseOn, ref: offer });
      if (!r.ok || S.ended || S.chaseOn) return;
      gaveHand = true;
      const them = r.mine ? null : people(ctx).find((q) => q.local === false && r.by && q.id === r.by) || people(ctx).filter((q) => q.local === false)
        .sort((a, b) => Math.hypot(a.pos.x - dani.pos.x, a.pos.z - dani.pos.z) - Math.hypot(b.pos.x - dani.pos.x, b.pos.z - dani.pos.z))[0];
      if (them) {                                    // a friend has it: she is theirs now, and this is what that looks like from here
        S.handOwner = them;
        dani.lookAt(headAt(ctx, them));
        ctx.every(0.2, () => { if (!S.chaseOn && !S.ended) dani.lookAt(headAt(ctx, them)); });
        if (dani.character && dani.character.setHand) dani.character.setHand('R', 'grip');
        letGo = () => { if (dani.character && dani.character.setHand) dani.character.setHand('R', null); };
      }
      if (G.hud && G.hud.clearTutorials) G.hud.clearTutorials();
      if (r.mine) {
        p.hands.pose('L', 'hold_hand');
        // the half step that is missing: hand in hand, not hand under hand
        const dx = p.pos.x - dani.pos.x, dz = p.pos.z - dani.pos.z, far = Math.hypot(dx, dz) || 1;
        if (far > 0.95) await ctx.wait(p.walkTo({ x: dani.pos.x + dx / far * 0.88, z: dani.pos.z + dz / far * 0.88 }, { speed: 1.2 }), 0.9);
        if (S.ended || S.chaseOn) { p.hands.pose('L', null); return; }
        p.stopWalk && p.stopWalk();
        p.frozen = true;
        const look = holdView(ctx, () => headOf(dani, -0.16), 0.85);
        if (danisHand) danisHand.to(clasp(dani, 'R', 'L'));
        if (dani.character && dani.character.setHand) dani.character.setHand('R', 'grip');
        letGo = () => { p.frozen = false; look(); p.hands.pose('L', null); if (dani.character && dani.character.setHand) dani.character.setHand('R', null); };
      }
      ctx.objective(null);
      face(dani, 'sorry', 1);
      sound(ctx, ['sleeve', 'cloth'], { pos: V(dani.pos.x, 1, dani.pos.z), volume: 0.6 });
      if (g) { const q = S.handWith ? S.handWith() : p; g.lookAt(them ? headAt(ctx, them) : 'player'); ctx.walk(g, { x: q.pos.x + 0.9, z: q.pos.z - 0.35 }, { speed: 0.7, timeout: 9, keepLook: true }); }
    })();
  }
  // the scene's props are done moving: back into Room 9's batch now, not seconds into the chase (perf, phones)
  if (ctx.level && ctx.level.settleNow) ctx.level.settleNow('side_room_9');

  // stood still for 10 s → he walks over with his hands open: catch, F-02c. Moving → the chase begins at the door.
  // Duo (CONTRACT3 rule 6): it takes BOTH of you standing still, and only the host's game decides the catch (the
  // guest's Gideon walks over too, to the same person, and the host's ending reaches the guest); stillness is
  // counted from where each player stopped, so a partner's network jitter neither counts as moving nor as still.
  let moved = 0, lx = p.pos.x, lz = p.pos.z, still = 0, approaching = 0, handT = 0;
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
    if (gaveHand) {                                  // he comes to the two of you; nobody runs (co-op: the host says when)
      if (!handT) handT = G.time;
      const hq = S.handWith ? S.handWith() : p, nearBy = g && Math.hypot(g.pos.x - hq.pos.x, g.pos.z - hq.pos.z) < 1.25;
      return G.time - handT > (decides() ? (nearBy ? 1.6 : 7) : 16) ? 'caught' : false;
    }
    if (ctx.duo) {
      if (!approaching && everyoneStill(G.dt || 1 / 60)) {
        approaching = G.time;
        for (const q of people(ctx)) from0.set(keyOf(q), { x: q.pos.x, z: q.pos.z });
        const t = hostView();
        if (g) { g.setAnim('reach', { fade: 0.6 }); g.lookAt('player'); }
        ctx.dread(1);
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
      ctx.after(1.2, () => { if (g && !S.ended) ctx.walk(g, { x: p.pos.x + 0.8, z: p.pos.z + 0.2 }, { speed: 0.75, timeout: 9, keepLook: true }); });
    }
    if (approaching && moved > 1.0) return 'out';                    // he is coming: the player ran after all
    if (approaching && g && G.time - approaching > 1.2 && g.distToPlayer() < 1.15) return 'caught';
    if (approaching && G.time - approaching > 12) return 'caught';    // (he could not reach them: a wall, a door)
    return false;
  });
  if (res === 'out') { S.chaseOn = true; if (offer.cancel) offer.cancel(); letGo(); if (gaveHand && g && g.stop) g.stop(); }      // somebody ran: nobody is held here
  if (dani && !ctx.skipping && (!gaveHand || res === 'out')) { dani.setAnim('still', { fade: 0.5 }); if (danisHand) danisHand.off(1.4); }
  if (res === 'caught') {
    S.stoodStill = true;
    await finalCatch(ctx, S, 'stood');
    return 'stood';
  }
  return 'out';
}

/** Where he stops when he comes round the curtain: never on the line from any of you to the hand Dani is about to hold out. */
function roundSpot(ctx) {
  const off = (c, q) => {                             // how far c is from the line q → Dani
    const dx = DANI_CHOICE.x - q.pos.x, dz = DANI_CHOICE.z - q.pos.z, l2 = dx * dx + dz * dz || 1;
    const t = clamp01(((c.x - q.pos.x) * dx + (c.z - q.pos.z) * dz) / l2);
    return Math.min(Math.hypot(c.x - q.pos.x - dx * t, c.z - q.pos.z - dz * t), Math.hypot(c.x - q.pos.x, c.z - q.pos.z) - 0.1);
  };
  const free = (c) => !(G.world && G.world.circleFree) || G.world.circleFree(c.x, c.z, 0.3);
  const all = [GIDEON_ROUND, ...GIDEON_ROUND_ALT], clear = (c) => Math.min(...people(ctx).map((q) => off(c, q)));
  return all.find((c) => free(c) && clear(c) > 0.75) || all.reduce((a, b) => (free(b) && clear(b) > clear(a) + 0.05 ? b : a));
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
  S.chaseOn = true;
  if (!refused) ctx.mark('n5:chase', { at: CHASE_MARK });
  // ensure: Room 9 is behind you, its back door open; Gideon inside (or at the outer door, if you never went in)
  const set = prepRoom(ctx, S);
  set.armWant = 0;
  if (set.hand && set.hand.setPose) set.hand.setPose('rest', { instant: true });
  if (set.joe) { set.joe.lookAt(null); face(set.joe, 'asleep', 1, 0); }
  { const m = ctx.api('r9_monitor'); if (m && m.setState) m.setState('off'); }
  if (set.monitorLoop) { set.monitorLoop.stop(0.1); set.monitorLoop = null; }
  emptyBed4(ctx);
  const g = S.gideon = ensureGideon(ctx, refused ? { x: 49.6, z: 13.5 } : S.roundAt || GIDEON_ROUND, refused ? W : SOUTH);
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

  // E5-20: everything dies but the hall. The hall is lit from end to end, and it goes out behind him, panel by panel.
  blackout(ctx);
  darkEdge(ctx, S);
  // Room 9's set piece and Bed 4 are finished: re-bake their props as soon as they are still (they are in view
  // down the hall while you sprint; drawn one call per mesh they pushed phones past 200 calls for the first seconds)
  if (ctx.level && ctx.level.settleNow) ctx.level.settleNow(['side_room_9', 'room9_lobby', 'bay_b']);
  ctx.objective(OBJ.offWard, STAIR_B_AIM);
  S.chaseT0 = G.time;

  // the doors of the chase
  refuse(ctx, 'd_lift', SPECIAL.liftChase);           // E5-21
  ctx.door('d_stair_b', { locked: true, open: false, prompt: '', canOpen: null, onUse: (d) => { d.rattle && d.rattle('player'); return true; } });
  // (co-op: the doors and the reader beside them are ONE shared task, there from the start: whoever tries them, in
  // whatever order, everybody is refused, and nobody is left with an old objective)
  const reader = ctx.prop('badge_reader', { at: WARD_READER, id: 'n5_ward_reader', opts: { text: 'TAP BADGE', led: 'red' } });
  const wardTap = ctx.tap({ id: 'n5_ward_reader', at: reader || WARD_AIM, y: reader ? undefined : 1.25, prompt: PROMPTS.tapBadge, radius: 2.4, priority: 6 });
  if (!ctx.skipping) wardTap.then((ok) => { if (ok && !S.ended) wardDenied(ctx, S); });
  ctx.door('d_ward', { locked: true, open: false, canOpen: null, prompt: PROMPTS.tapBadge, onUse: () => { if (!wardTap.handle || !trigger(wardTap.handle)) wardDenied(ctx, S); return true; } });

  // the catches
  ctx.on('caught', (e) => { if (e && e.by === 'gideon') onCaught(ctx, S, e); });
  // hiding places, and the PA when you have been in one too long
  setupHiding(ctx, S);
  // barks, the threat pulse, the heart
  setupChaseFeel(ctx, S);

  // one second with nothing in it at all; then his ordinary voice, in no hurry; then the wheel
  if (!refused && !ctx.skipping) {
    (async () => {
      await silence(ctx, 1.0);
      if (S.ended) return;
      ctx.say('N5-48', { wait: false, now: true });
      await ctx.sleep(4.3);                          // (his line runs 4.1 s: the wheel comes after it, not over it)
      if (S.ended) return;
      ctx.sound('wheel_squeak', { pos: V(52.2, 0.4, 15.2), volume: 0.9 });
    })();
  }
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
  // Dani leaves the ward ahead of you while nobody is looking, and is on the other side of the glass when you get there
  const daniToGlass = ctx.every(0.5, () => {
    if (!dani || S.daniPa) return;
    const dSeen = p.canSee && p.canSee(V(dani.pos.x, 1.4, dani.pos.z), 40);
    if (dSeen || G.time - S.chaseT0 < 5 || p.pos.x < 14) return;
    S.daniPa = true; daniToGlass();
    dani.solid = false;
    behindGlass(ctx, S);
  });
  // E5-28: the hard cap. E5-20 +8 s: "Birdie. It's me. Come back to the end room, please."
  // (only while you are still at the first door: said later it would hold up what she has to say next)
  ctx.after(8, () => { if (!S.ended && !S.stairDone) ctx.pa('N5-33', { wait: false, unless: () => S.ended || S.stairDone }); });
  ctx.after(ROOM9.cap, () => hardCap(ctx, S));
  ctx.after(ROOM9.cap + ROOM9.capSafety, () => { if (!S.ended) finalCatch(ctx, S, 'cap'); });

  // ---- one objective at a time ----
  // E5-22: Stair B. "Push (hold)" → ten centimetres, a new bike chain and padlock, cold air, rain. N5-35.
  await phase(ctx, S, STAIR_B_AIM, () => ctx.tap({ id: 'n5_stairb', at: STAIR_B_AIM, prompt: PROMPTS.push, hold: 1, radius: 2.2, priority: 6 }));
  S.stairDone = true;
  stairChained(ctx, S);
  if (!S.denied) ctx.objective(OBJ.stairA, WARD_AIM);
  emptyChair(ctx, S);
  lightsUp(ctx, S);
  // E5-23: the ward doors. ACCESS DENIED. N5-34.
  await phase(ctx, S, WARD_AIM, () => ctx.until(() => S.denied || ctx.skipping));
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

/** The dark comes down the hall with him: each panel goes as he passes under it, and does not come back. */
function darkEdge(ctx, S) {
  const D = S.dark = { out: new Set(), hold: false };
  D.put = (id) => {
    if (D.out.has(id)) return;
    D.out.add(id);
    ctx.light(id, false);
    ctx.sound('light_pop', { pos: V(6 + 4 * Number(id.slice(1)), 2.7, 13.5), volume: 0.35 });
  };
  ctx.every(0.1, () => {
    const g = S.gideon;
    if (S.ended || D.hold || !g || !g.pos || g.chaseState === 'idle') return;
    if (Math.abs(g.pos.z - 13.5) > 1.9 || g.pos.x < 5 || g.pos.x > 49) return;        // only while he is in the hall
    for (let i = 10; i >= 1; i--) if (6 + 4 * i > g.pos.x + 0.6) D.put('P' + i);
  });
}

/** Once: with a good stretch of hall between you, he lets go of the empty chair. It goes past you and hits the doors first. */
function emptyChair(ctx, S) {
  const p = ctx.player;
  let done = false;
  const stop = ctx.every(0.1, () => {
    const g = S.gideon;
    if (done || S.ended || !g) return;
    // the hall, or the south corridor (the straight way from Stair B to the ward doors): the one he is in
    const south = g.pos.z > 20.9, mid = south ? 22.4 : 13.5, room = south ? 'corr_south' : 'corr_main';
    if (Math.abs(g.pos.z - mid) > (south ? 1.9 : 1.6) || (south && g.pos.x > 47)) return;
    // (co-op: whichever of you is in front of him; every game sees the same people, so it rolls on every screen)
    // (the south corridor is a straight run for the doors: there it is let go from further back, and harder, and gets to them with you)
    const ahead = people(ctx).filter((q) => (q.room === room || (south && q.room === 'corr_west')) && !q.hidden && q.pos.x >= (south ? 8 : 13) && q.pos.x <= 38
      && g.pos.x - q.pos.x >= 6 && g.pos.x - q.pos.x <= (south ? 36 : 16));
    if (!ahead.length) return;
    const who = ahead.reduce((a, b) => (b.pos.x > a.pos.x ? b : a)), him = () => sameOne(ctx, who) || who;
    done = true; stop();
    const side = who.pos.z > mid ? -1 : 1, lo = south ? 21.65 : 12.45, hi = south ? 23.0 : 14.55;
    const ch = ctx.prop('wheelchair', { at: { x: g.pos.x - 0.9, z: mid }, id: 'n5_loose_chair', opts: { empty: true } });
    if (!ch) return;
    let x = g.pos.x - 0.9, v = south ? 6.6 : 5.4, z = mid, passed = false, spin = 0;
    const roll = ctx.loop(audio.LOOP_NAMES && audio.LOOP_NAMES.includes('chair_roll') ? 'chair_roll' : 'wheel_loaded', { pos: V(x, 0.4, z), volume: 0.9, rate: 1.5 });
    const go = ctx.every(0, () => {
      const dt = Math.min(0.05, G.dt || 1 / 60);
      v = Math.max(1.6, v - 0.12 * dt);
      x -= v * dt;
      const q = him();
      const wantZ = Math.abs(x - q.pos.x) < 7 && !passed ? clamp(q.pos.z + side * 0.85, lo, hi) : south && x < 14 ? 23.05 : mid;
      z += (wantZ - z) * (1 - Math.exp(-2.2 * dt));
      spin = 0.1 * Math.sin(x * 1.3);
      ctx.place(ch, x, 0, z, W + spin);
      if (roll && roll.setPos) roll.setPos(V(x, 0.4, z));
      if (!passed && x < q.pos.x) {
        passed = true;
        if (Math.hypot(z - p.pos.z, x - p.pos.x) < 1.6) {
          if (p.cameraKick) p.cameraKick(side * 0.05, 0.4);
          sound(ctx, ['whoosh', 'cloth'], { pos: V(x, 1, z), volume: 0.7 });
          try { vibrate([40]); } catch (e) { /* no vibration */ }
        }
      }
      if (x < 8.75) {                                  // the staff-room door, where you were going to hide (south: the wall by the ward doors)
        go();
        if (roll) roll.stop(0.05);
        sound(ctx, ['chair_hit', 'trolley_hit', 'thud'], { pos: V(8.2, 0.8, z), volume: 1 });
        const d = ctx.door(south ? 'd_ward' : 'd_staff', null); if (d && d.rattle) d.rattle();
        ctx.place(ch, 9.0, 0, z, W + 0.5);
      }
    });
  });
}

/** Once: Dani puts the lights on for him. Every panel, full, eight seconds; the hall is 46 metres long and he is in it. */
function lightsUp(ctx, S) {
  const p = ctx.player, D = S.dark;
  let done = false;
  const stop = ctx.every(0.1, () => {
    if (done || S.ended) return;
    // (co-op: the first of you past that point brings them on for everybody)
    // (the south corridor is the short way: there it has to start sooner to be over before the ward doors)
    const lead = people(ctx).filter((q) => (q.pos.x <= 30 && (q.room === 'corr_main' || q.room === 'corr_west')) || (q.pos.x <= 40 && q.room === 'corr_south')).sort((a, b) => a.pos.x - b.pos.x)[0];
    if (!lead) return;
    done = true; stop();
    const leadNow = () => sameOne(ctx, lead) || lead, south = lead.room === 'corr_south';
    const slow = reduceFlashes();
    D.hold = true;
    (async () => {
      let said = false;
      // (not across her own face at the glass; in the south corridor it waits for the end of what she says about the stairs)
      if (!S.denied || S.glassDone) {
        S.sorry = true;
        ctx.pa('N5-49', { cut: !south, onStart: () => { said = true; } }).then(() => { S.sorry = false; });
      }
      await ctx.until(() => said || !S.sorry || S.ended, 8);        // she says it, and then they come on
      if (said) await ctx.sleep(0.9);
      if (S.ended) return;
      // he is somewhere in that hall: if the dark has let him fall behind, he is where the light will find him
      const g = S.gideon;
      if (g && decidesChase(ctx) && g.chaseState !== 'idle' && g.chaseState !== 'hold') {
        const q0 = leadNow(), far = Math.hypot(g.pos.x - q0.pos.x, g.pos.z - q0.pos.z);
        const lane = south ? 22.4 : 13.5, wx = Math.min(south ? 43.5 : 46, q0.pos.x + 17), spot = V(wx, 1.4, lane);
        // …but never on top of a friend who is still down there, nor where one of you would see him arrive
        const watched = (q) => (q === q0 || q.id === q0.id ? !D.out.size && q.isLookingAt && q.isLookingAt(spot, 0.8, 30)
          : Math.hypot(q.pos.x - wx, q.pos.z - lane) < 12 || (q.canSee && q.canSee(spot, 40)));
        if (far > 19 && !people(ctx).some(watched)) g.teleport({ x: wx, z: lane }, W);
      }
      sound(ctx, ['lights_day', 'light_tick'], { volume: 1 });
      for (let i = 1; i <= 10; i++) ctx.after(slow ? 0 : 0.03 * i, () => ctx.light('P' + i, true, { intensity: 1.35, instant: !slow }));
      for (const [i, id] of SOUTH_LIT.entries()) ctx.after(slow ? 0 : 0.06 * i, () => ctx.light(id, true, { intensity: 1.35, instant: !slow }));
      D.out.clear();
      await ctx.sleep(8);
      if (S.ended) return;
      sound(ctx, ['breaker_trip', 'thud'], { volume: 1 });
      for (let i = 1; i <= 10; i++) ctx.light('P' + i, i <= 2, i <= 2 ? { intensity: 0.7 } : { instant: !slow });
      for (const id of SOUTH_LIT) ctx.light(id, false, { instant: !slow });
      for (let i = 3; i <= 10; i++) D.out.add('P' + i);
      D.hold = false;
    })();
  });
}

/** E5-20: every fixture on level 4 goes off except the hall, the station, the exit signs and Room 9. */
function blackout(ctx) {
  ctx.lights.setHall(0, 0);
  for (const l of LIGHTS) {
    if (l.x > 90 || KEEP_LIT.has(l.id) || /^P\d+$/.test(l.id)) continue;
    ctx.light(l.id, false);
  }
  sound(ctx, ['breaker_trip', 'thud'], { volume: 0.6 });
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
  ctx.after(4.5, () => ctx.door('d_ward', { enabled: true }));             // (not across her face)
  ctx.door('d_ward', { enabled: false, prompt: 'ACCESS DENIED', onUse: (dd) => { dd.rattle && dd.rattle('player'); ctx.sound('reader_deny', { pos: WARD_AIM, volume: 0.7 }); return true; } });
  heWaits(ctx, S);
  atTheGlass(ctx, S);
}

/** While she speaks through the glass he does not take you: he stops a few steps off and lets her finish. Walk away and he walks too. */
function heWaits(ctx, S) {
  if (ctx.skipping || !S.dani || !decidesChase(ctx)) return;
  let held = false;
  const t0 = G.time;
  const stop = ctx.every(0.05, () => {
    const g = S.gideon;
    const there = people(ctx).filter((q) => !q.hidden && Math.hypot(q.pos.x - 8.7, q.pos.z - 21) < 3);
    if (S.ended || S.glassSaid || S.capped || !there.length || G.time - t0 > 16) {
      stop();
      if (held && g && !S.ended && !S.capped && g.chaseState === 'hold') g.release();
      return;
    }
    if (held || !g || g.chaseState === 'idle' || g.chaseState === 'hold') return;
    const q = there.reduce((a, b) => (Math.hypot(b.pos.x - g.pos.x, b.pos.z - g.pos.z) < Math.hypot(a.pos.x - g.pos.x, a.pos.z - g.pos.z) ? b : a));
    if (Math.hypot(q.pos.x - g.pos.x, q.pos.z - g.pos.z) > 3.4) return;
    held = true;
    g.hold({ x: g.pos.x, z: g.pos.z, yaw: Math.atan2(g.pos.x - q.pos.x, g.pos.z - q.pos.z) }, { teleport: false });
  });
}

/**
 * She has gone out ahead of you and stands behind the glass of the ward doors, close to it, in line with your eyes and
 * the porthole wherever you are on this side (so that you see her and not the door).
 */
function behindGlass(ctx, S) {
  const p = ctx.player, dani = S.dani;
  S.daniAtGlass = true;
  dani.solid = false;
  dani.teleport(DANI_GLASS, E);
  dani.setAnim('still', { fade: 0 });
  dani.lookAt('player');
  dani.setVisible && dani.setVisible(true);
  const stop = ctx.every(0.1, () => {
    if (S.glassDone || S.ended || Math.hypot(dani.pos.x - DANI_GLASS.x, dani.pos.z - DANI_GLASS.z) > 0.6) { stop(); return; }
    if (!(p.pos.x > 8.3) || p.pos.x > 14) return;
    const k = clamp((PORTHOLE.z - p.pos.z) * (PORTHOLE.x - DANI_GLASS.x) / (p.pos.x - PORTHOLE.x), -0.16, 0.16);
    const z = dani.pos.z + (PORTHOLE.z + k - dani.pos.z) * 0.25;
    if (Math.abs(z - dani.pos.z) > 0.004) dani.place({ x: DANI_GLASS.x, z }, { yaw: E, y: 0 });
  });
}

/** Dani, through the porthole she waved from on Monday. She holds up the badge she made: your name, spelled right. */
async function atTheGlass(ctx, S) {
  const p = ctx.player, dani = S.dani;
  if (ctx.skipping) return;
  let badge = null, lampG = null, hand = null;
  if (dani) {
    if (!S.daniAtGlass) { S.daniPa = true; behindGlass(ctx, S); }
    face(dani, 'cry', 0.8);
    lampG = key(ctx, 'n5_glass', { pos: V(7.95, 1.72, 20.80), color: 0xe9efe2, intensity: 0.95, distance: 2.2, fade: 0.3 });
    act(dani, 'hold_badge', 'still', { fade: 0.3 });
    badge = prop(ctx, ['badge_wren', 'badge'], { at: { x: 7.955, z: 21.055 }, y: 1.42, rot: 0, id: 'n5_badge' });
    if (badge) badge.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(0, 0, 1), V(1, 0, 0), V(0, 1, 0)));      // flat on the glass, the name your way
    hand = handTo(dani, 'R', V(7.88, 1.37, 21.10), { seconds: 0.3 });
    sound(ctx, ['badge_glass', 'click'], { pos: V(8.02, 1.4, 21.0), volume: 0.8 });
    if (p.pos.x > 8 && Math.hypot(p.pos.x - 8.7, p.pos.z - 21) < 3.2) {
      const off = holdView(ctx, PORTHOLE, 0.75);                 // (the eyes go in to her through the glass)
      narrow(ctx, 18);
      ctx.after(2.6, () => { off(); narrow(ctx, 0); });
    }
  }
  // …once she has finished saying sorry over the loudspeaker (you were quick)
  if (S.sorry) await ctx.until(() => !S.sorry || S.ended, 4);
  // she has you for as long as you stand there: whatever the loudspeaker was still going to say, it does not now
  ctx.say([], { wait: false, cut: true });
  await ctx.sleep(0.6);                                // (the reader's refusal and the shaken door ring out first: her first words are the ones that matter)
  if (S.ended) return;
  const c0 = S.catches || 0;
  await ctx.say('N5-34', { cut: true });
  if (!S.ended && (S.catches || 0) !== c0) {           // cut off all the same (a friend of yours was caught): she says it again
    await ctx.until(() => S.ended || !p.frozen, 4);
    await ctx.sleep(0.8);
    if (!S.ended) await ctx.say('N5-34');
  }
  if (S.ended || !dani) { S.glassSaid = true; return; }
  ctx.after(0.9, () => { S.glassSaid = true; });
  face(dani, 'sorry', 1);                              // "Sorry." No sound comes through the glass.
  await ctx.sleep(1.3);
  if (hand) hand.off(0.5);
  if (badge) ctx.removeProp(badge);
  if (lampG) lampG.off(1.0);
  dani.lookAt(null);
  S.glassDone = true;
  await ctx.walk(dani, { x: 5.0, z: 22.6 }, { speed: 1.3, timeout: 5 });
  if (!S.ended) { dani.setVisible && dani.setVisible(false); S.daniAtGlass = false; }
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
  const boardAt = ctx.pos(['whiteboard'], 1.5) || V(11.5, 1.5, 9.4);
  const write = ctx.api('whiteboard');
  for (const id of TEXT.PHONE.n5Security) {
    if (S.ended || away()) break;
    if (id === 'N5-42') {                              // somebody is writing on the board behind you
      ctx.after(1.8, () => {
        let n = 0;
        const st = ctx.every(0.55, () => { if (S.ended || ++n > 9) { st(); return; } sound(ctx, ['marker', 'pencil', 'pen'], { pos: boardAt, volume: 0.75, rate: 0.95 + 0.1 * ((n * 7) % 3) }); });
      });
      ctx.after(5.5, () => { if (!S.ended && write && write.setLines) write.setLines(TEXT.boardLines('final')); });
    }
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
  // nobody there. Her keys, going away down the corridor.
  for (let i = 0; i < 4; i++) ctx.after(0.4 + 0.75 * i, () => { if (!S.ended) sound(ctx, ['keys_dani', 'keys', 'key_jingle'], { pos: V(boardAt.x + 2 + 2.4 * i, 1.0, 13.5), volume: 0.6 - 0.1 * i }); });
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
    if (!S.daniPa || G.time - S.chaseT0 > 0) {
      // too far to walk in time: she simply comes out of the dark behind him
      const sp = G.nav && G.nav.nearestFree ? G.nav.nearestFree(bx, bz) : { x: bx, z: bz };
      if (sp && !(p.canSee && p.canSee(V(sp.x, 1.3, sp.z), 40))) dani.teleport(sp, 0);
    }
    dani.setAnim('idle', { fade: 0.3 });
    face(dani, 'cry', 0.6);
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
  // co-op: a loudspeaker is heard by everybody. Each game times its friends the same way and hears the same call.
  const theirs = new Map();
  ctx.every(0.25, () => {
    if (S.ended || !ctx.duo) return;
    for (const q of people(ctx)) {
      if (q.local !== false) continue;
      let t = theirs.get(q.id);
      if (!t) theirs.set(q.id, t = { since: 0, called: false, count: 0 });
      if (!q.hidden) { t.since = 0; t.called = false; continue; }
      if (!t.since) t.since = G.time;
      if (t.called || G.time - t.since < ROOM9.hideSafe) continue;
      t.called = true; t.count++;
      let spot = 'staff_room', bd = 1.5;
      for (const id of Object.keys(HIDES)) { const d = Math.hypot(HIDES[id].pos.x - q.pos.x, HIDES[id].pos.z - q.pos.z); if (d < bd) { bd = d; spot = id; } }
      ctx.pa(TEXT.paHideLine(spot, t.count > 1), { wait: false });
    }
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
  if (G.hud && G.hud.clearTutorials) G.hud.clearTutorials();       // nothing over his face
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
  // the only time all week he is this close, and this lit
  face(g, 'warm', 1, 0.1);
  { const kl = key(ctx, 'n5_catch', { actor: g, offset: { x: -0.16, y: 1.42, z: 0.62 }, color: 0xeaf2e6, intensity: 0.5, distance: 2.4, fade: 0.05 }); ctx.after(4.9, () => kl.off(1)); }
  narrow(ctx, 12); ctx.after(1.5, () => narrow(ctx, 0));
  if (p.hands) { p.hands.pose('L', 'reach', 1.5); p.hands.tremble(1); ctx.after(4, () => p.hands.tremble(0)); }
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
  const gentle = cause === 'stood';                     // you did not run: nothing hits you, he simply arrives
  if (!gentle) {
    if (p.cameraKick) p.cameraKick(-0.2, 0.8);
    try { screenShake(0.9, 0.8); } catch (err) { /* no renderer */ }
    fx.red = 0.85;
  }
  ctx.sound('grab', { volume: gentle ? 0.4 : 1 });
  cue(ctx, 'catch', gentle ? { volume: 0.6 } : {});
  if (G.settings.vibration !== false) { try { vibrate(gentle ? [60] : [120, 60, 260]); } catch (err) { /* no vibration */ } }
  ctx.objective(null);
  ctx.waypoint(null);
  ctx.dread(1);
  await ctx.sleep(gentle ? 1.2 : 0.55);
  if (p.hands) p.hands.pose('L', null);
  // hand-off: nothing of the chase may keep running under the ending
  teardown(ctx, S);
  clearRoom(ctx, S);
  p.frozen = true;
  ctx.ending('bed9', { variant, line: CATCH_LINES[variant], cause, called: S.called, catches: S.catches, night: 5 });
  await ctx.sleep(1e6);
}
