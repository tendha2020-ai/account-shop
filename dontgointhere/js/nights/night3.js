// nights/night3.js — WEDNESDAY. Through the wall (design spec D, "NIGHT 3", events E3-01..20; peak intensity 8).
// The night Casey stops being able to explain it away. The door log has their name in it now; Edie's chart was
// signed by them at 03:00 before 21:30; the bank sheet and the fridge log give them nine shifts they never worked.
// In the basement a hand slides out from under a sheet and the lift comes down on its own with an empty chair.
// At 03:07 Casey is mopping Side Room 8: Gideon wheels Edie past the door window, a pink slipper drops in the hall,
// and through the shared wall a monitor slows, holds one long tone and is switched off mid-note. Then he comes out
// and washes his hands at the sink beside you. Dani tells the true story of her mother and lies about Edie.
//
// Beats (ctx.mark → __dgit.skipTo): arrive, clockin, handover, obs, fridge, tray, blacklid, mortuary,
//   n3:alarm (E3-10), n3:clean (E3-11/12), n3:pass (E3-13), n3:wall (E3-14), n3:wash (E3-15), n3:gideon (E3-16),
//   n3:dani (E3-17), n3:relatives (E3-18), n3:morning, lights (E3-19), clockout, gohome (E3-20).
// Early entry (room9Window, ending 'early' variant 3) is possible from the moment Gideon has shut himself in at
// 03:07 until he comes out again (hand-wash done, or 75 s after the pass).

import { THREE, G } from '../core.js';
import * as TEXT from '../text.js';
import { makeHeldItem } from '../characters.js';
import { BEDS } from '../leveldata.js';
import { ritual, SPOTS, daniTo, okoroWrites } from './common.js';

const { OBJ, PROMPTS, LOOKS } = TEXT;
const N = 0, W = Math.PI / 2, E = -Math.PI / 2, S = Math.PI;
const V = (x, y, z) => new THREE.Vector3(x, y, z);

/* ------------------------------------------------------------------------------------------- places */

const SPOT = {
  // the check-in tableau: mopping between Room 8's door and Room 9's, lit by Room 8's doorway
  gideonMop: { x: 46.8, z: 13.2 },
  bucketHall: { x: 46.0, z: 14.05 },
  wetHall: { x: 46.75, z: 13.35 },
  wetSignHall: { x: 45.2, z: 14.55 },
  // E3-12 / E3-13: Gideon's own feet (the chair rolls 0.95 m ahead of him)
  passStart: { x: 31.0, z: 13.55 },
  passHold: { x: 43.0, z: 13.55 },          // the chair's nose at x 44
  r9Out: { x: 46.55, z: 13.5 },
  r9Lobby: { x: 49.3, z: 13.5 },
  r9In: { x: 52.7, z: 13.5 },
  r9Exit: { x: 50.35, z: 13.5 },            // E3-16: in the airlock, facing west, the chair ahead
  parkChair: { x: 47.25, z: 13.75 },        // "an empty squeak covers 3 m and stops"
  // Room 8
  room8In: { x: 46.5, z: 11.0, yaw: S },
  room8Bucket: { x: 46.25, z: 8.65 },
  room8Mop: { x: 47.3, z: 10.35, yaw: N },  // standing on the mopped floor, the door window behind you
  medal: { x: 48.75, z: 10.05 },
  doorWindow: V(46.5, 1.45, 12.0),
  wall9: V(51.85, 1.15, 9.7),               // just behind Room 8's east wall, at bed 8's head
  // the lift: a chair waiting in the car (basement / level 4, the same spot in the same car)
  chairB: { x: 122.1, z: 14.25 },
  chair4: { x: 53.1, z: 21.75 },
  liftB: V(120.3, 2.2, 13.5),
  // the hall sink (the bubble is on it)
  sinkUse: { x: 45.0, z: 13.0, yaw: N },
  gideonBeside: { x: 44.1, z: 13.0, yaw: N - 0.5 },
  daniSlipper: { x: 44.95, z: 14.35, yaw: E },
};
const SLIPPER_AT = { x: 45.6, z: 13.9 };

/* ------------------------------------------------------------------------------------------- duo-safe helpers */

/** Everyone on the ward (ctx.players in duo, else the local player). */
function everyone(ctx) {
  const l = Array.isArray(ctx.players) && ctx.players.length ? ctx.players : [ctx.player];
  return l.filter(Boolean);
}
function anyone(ctx, fn) { return everyone(ctx).some((p) => { try { return !!fn(p); } catch (err) { return false; } }); }
/** Can anybody see this point? (players without canSee count as seeing it within 20 m) */
function seen(ctx, x, z, y = 1.3) {
  const v = V(x, y, z);
  return anyone(ctx, (p) => (p.canSee ? p.canSee(v, 60) : Math.hypot(p.pos.x - x, p.pos.z - z) < 20));
}
/** The Scare Director's window (CONTRACT4): closed for the authored set-pieces. */
function scares(ctx, open) { try { if (typeof ctx.scares === 'function') ctx.scares(open); } catch (err) { /* not built yet */ } }

/* ------------------------------------------------------------------------------------------- props of tonight */

/** "Edie is never where you left her": in bed with her slippers on (two pink soles at the foot, toes up). */
function edieSlippers(ctx) {
  const b = BEDS[2], out = [];
  for (const [dx, side] of [[-0.085, 'left'], [0.085, 'right']]) {
    const g = ctx.prop('slipper', { at: { x: b.x + dx, z: b.z + 0.93 }, y: 0.6, rot: S, opts: { side } });
    if (g) { g.rotation.set(-Math.PI / 2, Math.PI, 0); out.push(g); }
  }
  return out;
}

/**
 * The chair Gideon takes Edie in: a ward wheelchair with a hospital blanket humped over a small slumped shape
 * (Edie, white hair showing) and one pink slipper on the footrest that will drop in the hall.
 */
function makeEdieChair(ctx, at, yaw) {
  const chair = ctx.prop('wheelchair', { at, rot: yaw, id: 'n3_edie_chair' });
  if (!chair) return null;
  const mat = new THREE.MeshStandardMaterial({ color: 0x8fa9a6, roughness: 0.95, metalness: 0 });
  mat.name = 'n3:blanket';
  const geo = new THREE.SphereGeometry(1, 14, 9);
  const fold = new THREE.BoxGeometry(0.38, 0.06, 0.34);
  ctx.onCleanup(() => { geo.dispose(); fold.dispose(); mat.dispose(); });
  const mound = new THREE.Group();
  mound.name = 'n3:mound';
  const blob = (sx, sy, sz, x, y, z, rx = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.scale.set(sx, sy, sz); m.position.set(x, y, z); m.rotation.x = rx;
    m.castShadow = false; m.receiveShadow = true;
    mound.add(m);
  };
  blob(0.235, 0.25, 0.2, 0, 0.8, 0.05, 0.25);       // back and shoulders, slumped forward
  blob(0.25, 0.1, 0.26, 0, 0.62, -0.2);             // over the lap
  blob(0.2, 0.22, 0.065, 0, 0.4, -0.43);            // hanging over the shins
  chair.add(mound);
  const folded = new THREE.Mesh(fold, mat);          // E3-16: folded on the seat, the chair empty
  folded.position.set(0, 0.545, -0.04); folded.rotation.y = 0.08; folded.visible = false;
  chair.add(folded);
  let slipper = ctx.prop('slipper', { at, y: 0, opts: { side: 'right' } });
  if (slipper) { chair.add(slipper); slipper.position.set(0.12, 0.135, -0.5); slipper.rotation.set(0, 0.15, 0); }
  return {
    chair, mound, folded,
    get slipper() { return slipper; },
    /** The slipper falls off the footrest and stays on the lino. */
    dropSlipper() {
      if (!slipper) return null;
      ctx.removeProp(slipper);
      slipper = null;
      const g = ctx.prop('slipper', { at: SLIPPER_AT, id: 'n3_slipper', rot: 0.9, opts: { side: 'right', fallen: true } });
      ctx.sound('cloth', { pos: V(SLIPPER_AT.x, 0.1, SLIPPER_AT.z), volume: 0.35 });
      return g;
    },
    empty() { mound.visible = false; folded.visible = true; if (slipper) { ctx.removeProp(slipper); slipper = null; } },
  };
}

/** Edie, slumped in the chair: placed on its seat every frame (she never walks again). */
function seatEdie(edie, chair) {
  if (!edie || !chair) return;
  edie.outOfBed();
  edie.repose = false; edie.autoLook = false; edie.solid = false; edie.headTurn = 0;
  edie.setAnim('slump', { fade: 0 });
  const v = new THREE.Vector3();
  edie.onUpdate = () => {
    if (!chair.parent) return;
    chair.getWorldPosition(v);
    const yaw = chair.rotation.y;
    edie.place({ x: v.x + Math.sin(yaw) * 0.04, z: v.z + Math.cos(yaw) * 0.04 }, { yaw, y: 0.05 });
  };
}

/* ------------------------------------------------------------------------------------------- the night */

export async function run(ctx) {
  const R = ritual(ctx);
  const p = ctx.player;

  ctx.gates(['20:50', '21:00', '22:20', '23:50', '00:10', '00:50', '02:45', '03:07', '03:15', '03:40', '06:50', '07:00', '07:02']);

  /* ------------------------------------------------------------------ the ward at 20:47 (spec D "Changed") */
  R.applyNightState();
  const { edie } = ctx.cast;
  let slippers = edieSlippers(ctx);

  // S25: the bank staff sheet on the counter — one interaction off the path
  let bankRead = false;
  ctx.tap({
    id: 'read_bank_sheet', at: ['bank_sheet'], y: 1.13, prompt: PROMPTS.read, priority: 0, radius: 1.9, angle: 0.4, once: false,
    onUse: () => { (async () => { await ctx.doc('DOC-07'); if (!bankRead) { bankRead = true; ctx.say('N3-17', { wait: false }); } })(); },
  });
  // the basement: a sheeted shape on the steel table (its arm drops at E3-08); the drawer cards can be read
  const sheet = ctx.prop('sheet_body', { at: { x: 110, z: 8.8 }, y: 0.9, rot: 0, id: 'n3_sheet', opts: { w: 0.66 } });
  ctx.tap({ id: 'read_mort_cards', at: ['mort_fridge'], y: 1.3, prompt: PROMPTS.read, priority: 0, radius: 2.4, angle: 0.4, once: false, onUse: () => { ctx.doc('DOC-12'); } });

  /* ------------------------------------------------------------------ the check-in tableau, staged before the fade-in */
  scares(ctx, false);
  const T = stageTableau(ctx);

  /* ------------------------------------------------------------------ E3-01: clock in (two lines now WREN C.) */
  const { dani } = await R.arrive({ state: false });
  await R.clockIn({ lines: ['N3-01', 'N3-02'] });
  const tableauGone = tableauLeaves(ctx, T).then(() => scares(ctx, true));

  /* ------------------------------------------------------------------ E3-02: handover */
  await R.handover({ lines: ['N3-03', 'N3-04', 'N3-05'] });
  if (dani) daniTo(ctx, SPOTS.daniCounter);

  /* ------------------------------------------------------------------ E3-03: obs round (3) */
  let signed = 0;
  await R.obsRound([2, 4, 6], (bed, phase, c) => {
    if (phase === 'signed') {
      signed++;
      if (bed === 2) {
        // S24: tonight's 03:00 row is already written, in Casey's initials
        (async () => { await c.doc('DOC-08'); await c.say('N3-08'); })();
        c.tap({ id: 'read_chart_bed2', at: ['chart_bed2', 'bed2_foot'], y: 1.0, prompt: PROMPTS.read, priority: 0, radius: 2.2, angle: 0.4, once: false, onUse: () => { c.doc('DOC-08'); } });
      }
      if (signed === 2 && dani) daniTo(c, SPOTS.daniHallTreat);
      return;
    }
    switch (bed) {
      case 2: if (edie) edie.setBedPose('sit_up'); c.say(['N3-06', 'N3-07'], { wait: false }); break;
      case 4: okoroWrites(c, 'N3-09', { wait: false }); break;
      case 6: c.say(['N3-10', 'N3-11', 'N3-12', 'N3-13'], { wait: false }); break;
      default: break;
    }
  }, { from: '21:00', to: '22:20' });
  await ctx.wait(tableauGone, 1);

  /* ------------------------------------------------------------------ E3-05..07: fridge (10), tray, black lid to Bed 2 */
  if (dani) daniTo(ctx, SPOTS.daniHallTreat);
  const { tray } = await R.drugFridge(10, {
    onSigned: (c) => {
      // S26: the earlier rows, readable from tonight
      c.tap({ id: 'read_fridge_log', at: ['fridge_log'], y: 1.25, prompt: PROMPTS.read, priority: 0, radius: 1.9, angle: 0.4, once: false, onUse: () => { c.doc('DOC-06'); } });
    },
  });
  const { cup } = await R.trayToCounter({ tray, lines: ['N3-14', 'N3-15', 'N3-16'] });

  if (edie) { edie.repose = false; edie.setBedPose('sit_up'); }
  if (dani) daniTo(ctx, { x: 23.3, z: 13.15, yaw: N });          // she comes as far as Bay A with the lift key
  await R.blackLid(2, 'give', {
    cup,
    onGive: async (c) => {                                         // E3-06: she drinks it and pats your hand. No line.
      if (!edie) return;
      edie.setBedPose('hand_out');
      c.sound('cup_down', { at: ['locker_bed2', 'bed2_locker'], volume: 0.5 });
      await c.sleep(1.8);
      edie.setBedPose('sit_up');
      await c.sleep(1.0);
      edie.setBedPose('sleep');
    },
  });
  ctx.clock('23:50');
  await ctx.say('N3-18');                                          // "Fridges again, sorry. Lift key."
  ctx.after(6, () => { if (ctx.minutes < 24 * 60 + 10) ctx.clock('00:10'); ctx.pa('PA-3', { wait: false }); });   // E3-04
  if (dani) daniTo(ctx, SPOTS.daniCounter);

  /* ------------------------------------------------------------------ E3-08 / E3-09: the mortuary, the hand, the lift */
  let chairB = null;
  await R.mortuaryRun({
    onBasement: (c) => {
      scares(c, false);
      // the car shuts behind you once you are clear of it
      c.when(() => !anyone(c, (q) => q.room === 'b_lift_car' || q.pos.x > 119.2), 60).then((ok) => {
        if (!ok) return;
        c.door('d_lift_b', { open: false, locked: true });
        c.sound('elevator_door', { pos: SPOT.liftB, volume: 0.6 });
      });
    },
    onSigned: async (c) => {
      // E3-08: one grey hand slides out from under the sheet and hangs (cloth sound, no stinger)
      const api = sheet && sheet.userData && sheet.userData.api;
      if (api && api.dropArm) api.dropArm();
      c.sound('cloth', { pos: V(110.4, 1.0, 9.0), volume: 0.9 });
      c.dread(0.55);
      await c.sleep(1.5);
      // E3-09: the lift dings without being called; its doors open on an empty wheelchair with a folded blanket
      chairB = c.prop('wheelchair', { at: SPOT.chairB, rot: W, id: 'n3_liftchair_b', opts: { blanket: true } });
      c.sound('elevator_ding', { pos: SPOT.liftB, volume: 0.9 });
      await c.sleep(0.7);
      c.door('d_lift_b', { locked: false, open: true });
      c.sound('elevator_door', { pos: SPOT.liftB, volume: 0.7 });
      c.dread(0.6);
    },
    onAscend: (c) => {                                              // in the black: it rides up with you
      if (chairB) { c.removeProp(chairB); chairB = null; }
      c.prop('wheelchair', { at: SPOT.chair4, rot: W, id: 'n3_liftchair', opts: { blanket: true } });
    },
    onReturn: (c) => { c.clock('00:50'); c.item('key', false); },   // it stays in the lift
  });

  /* ------------------------------------------------------------------ E3-10: 02:45, Okoro's monitor alarms */
  ctx.mark('n3:alarm', { at: { x: 49.3, z: 19.4, yaw: N } });
  scares(ctx, false);                                               // the alarm (authored); reopened for the clean
  ctx.clock('02:45');
  // out of everyone's sight: Edie's curtains drawn round her bed, Edie already in the chair (hidden until 03:07)
  { const cur = ctx.api('curtain_bed2'); if (cur && cur.setOpen) cur.setOpen(0, true); }
  { const b = ctx.api('bed2'); if (b && b.setState) b.setState('flat'); }
  { const m = ctx.api('monitor_bed2'); if (m && m.setState) m.setState('off'); }
  if (ctx.ward && ctx.ward.monitors[2]) { ctx.ward.monitors[2].stop(0.2); delete ctx.ward.monitors[2]; }
  for (const s of slippers) ctx.removeProp(s);
  slippers = [];
  const EC = makeEdieChair(ctx, SPOT.passStart, E);
  if (edie && EC) { seatEdie(edie, EC.chair); edie.setVisible(false); }
  if (EC) EC.chair.visible = false;

  const mon4 = ctx.api('monitor_bed4');
  if (mon4 && mon4.setState) mon4.setState('fast');
  const alarm = ctx.loop('monitor_alarm', { at: ['monitor_bed4', 'bed4_monitor'], y: 1.3, volume: 0.8 });
  if (ctx.ward && ctx.ward.monitors[4]) ctx.ward.monitors[4].setRate(2.0);
  ctx.lamp('bed4', 'red');
  if (dani) { dani.stop(); ctx.walk(dani, 'bed4_side', { run: true, speed: 2.7, arriveYaw: W }); }
  await ctx.sleep(1.4);
  ctx.lamp('room8', 'amber');
  await ctx.say('N3-19');                                           // "…Go and start the clean in 8 for me…"
  ctx.objective(OBJ.cleanRoom8, SPOT.room8In);
  ctx.after(7, () => {                                              // she has him settled: the alarm stops
    alarm.stop(0.2);
    ctx.lamp('bed4', 'off');
    ctx.sound('click', { at: ['monitor_bed4', 'bed4_monitor'], volume: 0.6 });
    if (mon4 && mon4.setState) mon4.setState('normal');
    if (ctx.ward && ctx.ward.monitors[4]) ctx.ward.monitors[4].setRate(1.25);
  });

  /* ------------------------------------------------------------------ E3-11 / E3-12: clean Room 8 */
  ctx.mark('n3:clean', { at: { x: 46.5, z: 13.6, yaw: N } });
  scares(ctx, true);                                                // the free chores: strip, wipe, mop
  const bucket8 = ctx.prop('mop_bucket', { at: SPOT.room8Bucket, rot: 0.4, id: 'n3_bucket8' });
  ctx.when(() => anyone(ctx, (q) => q.room === 'side_room_8'), 600).then(() => ctx.door('d_room8', { open: true }));
  // the door swings to on its closer once you are in: from now on the hall is what the door window shows
  ctx.when(() => anyone(ctx, (q) => q.room === 'side_room_8' && q.pos.z < 10.7), 600).then((ok) => {
    if (!ok) return;
    ctx.door('d_room8', { open: false });
  });

  ctx.objective(OBJ.cleanRoom8, ['bed8']);
  await ctx.tap({ id: 'n3_strip', at: ['bed8'], y: 0.8, prompt: PROMPTS.stripBed, hold: 3, radius: 2.6 });
  { const b = ctx.api('bed8'); if (b && b.setState) b.setState('stripped'); }
  ctx.sound('cloth', { at: ['bed8'], volume: 0.8 });
  // E3-11: a medal on a chain falls from under the mattress
  ctx.prop('medal', { at: SPOT.medal, y: 0.004, rot: 0.7, id: 'n3_medal' });
  ctx.sound('chain_rattle', { pos: V(SPOT.medal.x, 0.1, SPOT.medal.z), volume: 0.5 });
  ctx.look(LOOKS.room8Mattress);
  ctx.item('medal', true);
  ctx.flag('medal', true);

  // E3-12: somewhere west, a loaded squeak and a hum, coming this way
  const pass = startApproach(ctx, EC, edie);

  ctx.objective(OBJ.cleanRoom8, ['locker_bed8', 'bed8_locker']);
  await ctx.tap({ id: 'n3_wipe', at: ['locker_bed8', 'bed8_locker'], y: 0.85, prompt: PROMPTS.wipe, radius: 2.3 });
  ctx.sound('cloth', { at: ['locker_bed8', 'bed8_locker'], volume: 0.6 });

  ctx.objective(OBJ.cleanRoom8, bucket8 || ['room8_floor']);
  const mop = ctx.tap({ id: 'n3_mop', at: bucket8 || ['room8_floor'], y: bucket8 ? 0.7 : 0.3, prompt: PROMPTS.mop, hold: 4, radius: 2.6 });
  let mopStarted = false;
  ctx.until(() => mop.done || (mop.handle && mop.handle.progress > 0.02), 600).then(() => { if (!mop.done) { mopStarted = true; ctx.sound('mop', { at: ['room8_floor'], volume: 0.7 }); } });
  await mop;
  ctx.sound('mop', { at: ['room8_floor'], volume: 0.7 });
  ctx.prop('floor_wet', { at: { x: 47.4, z: 9.7 }, opts: { w: 1.7, d: 1.3, seed: 8 } });
  ctx.lamp('room8', 'off');
  ctx.objective(null);

  /* ------------------------------------------------------------------ E3-13: 03:07 — the chair past the door window */
  ctx.mark('n3:pass', { at: SPOT.room8Mop });
  scares(ctx, false);                                               // authored: the pass, the wall, the sink, Dani
  ctx.clock('03:07', { tick: true });
  const tPass = G.time;
  if (!ctx.skipping && p.lookTrack && p.room === 'side_room_8') {     // the eye goes to the door window
    p.lookTrack(SPOT.doorWindow, 0.55);
    ctx.onCleanup(() => p.lookTrack && p.lookTrack(null));
    ctx.after(3.2, () => p.lookTrack && p.lookTrack(null));
  }
  const gid = await passIn(ctx, pass, EC, edie);

  // the window opens the moment he has shut himself in
  let closeWin = null;
  const openWindow = () => {
    if (closeWin) return;
    closeWin = R.room9Window({
      onInner: (c) => { scares(c, false); c.flag('enteredRoom9Early', true); c.ending('early', { variant: 3, night: 3 }); },
    });
  };
  openWindow();

  /* ------------------------------------------------------------------ E3-14: through the wall */
  ctx.mark('n3:wall', { at: SPOT.room8Mop });
  await ctx.sleep(2.0);
  await throughTheWall(ctx, gid);

  /* ------------------------------------------------------------------ E3-15: wash your hands */
  ctx.mark('n3:wash', { at: { x: 46.5, z: 11.0, yaw: S } });
  ctx.door('d_room8', { open: true });
  // the dead panel over the sink stutters back on, weakly: enough to see the hands beside yours (off again later)
  ctx.light('P10', true, { flicker: true, intensity: 0.55 });
  ctx.objective(OBJ.washHands, ['hall_sink', 'sink_use']);
  const wash = ctx.tap({ id: 'n3_wash', at: ['hall_sink', 'sink_use'], y: 1.0, prompt: PROMPTS.washHands, hold: 4, radius: 2.2 });
  let tap = null;
  ctx.until(() => wash.done || (wash.handle && wash.handle.progress > 0.02), 600).then(() => {
    if (!tap) tap = ctx.loop('tap_run', { at: ['hall_sink'], y: 1.0, volume: 0.7, bubble: true });
  });
  await ctx.until(() => wash.done || G.time - tPass >= 75);
  const washed = !!wash.done;
  wash.cancel();
  ctx.objective(null);

  /* ------------------------------------------------------------------ E3-16: he washes his hands beside you */
  ctx.mark('n3:gideon', { at: SPOT.sinkUse });
  ctx.clock('03:15');
  // nobody gets shut in the airlock with him: he waits for it to be empty (or for the inner door: the early ending)
  await ctx.when(() => !anyone(ctx, (q) => q.room === 'room9_lobby'));
  const daniComing = daniToSlipper(ctx, dani);
  await gideonOut(ctx, gid, EC, { washed, closeWindow: () => { if (closeWin) closeWin(); closeWin = () => {}; }, tap: () => tap });
  if (tap) { tap.stop(0.8); tap = null; }

  /* ------------------------------------------------------------------ E3-17: Dani, the slipper */
  ctx.mark('n3:dani', { at: SPOT.sinkUse });
  await ctx.wait(daniComing, 14);
  if (dani) {
    dani.lookAt('player');
    if (!ctx.skipping) { dani.setAnim('work_bent', { fade: 0.25 }); await ctx.sleep(1.1); }
    ctx.removeProp(ctx.propGroup('n3_slipper'));
    ctx.sound('cloth', { pos: V(SLIPPER_AT.x, 0.4, SLIPPER_AT.z), volume: 0.4 });
    dani.setAnim('idle', { fade: 0.35 });
  } else ctx.removeProp(ctx.propGroup('n3_slipper'));
  await ctx.say(['N3-23', 'N3-24', 'N3-25']);

  /* ------------------------------------------------------------------ E3-18: the Relatives' Room */
  ctx.mark('n3:relatives', { at: { x: 44.5, z: 13.6, yaw: W } });
  ctx.light('P10', false);
  ctx.light('RR_lamp', true);
  ctx.objective(OBJ.goWithDani, ['rel_stand']);
  const settled = (async () => {
    if (!dani) { ctx.door('d_rel', { open: true }); return; }
    dani.autoLook = false;
    await ctx.walk(dani, { x: 36.5, z: 14.2 }, { arriveYaw: S, timeout: 14 });
    ctx.door('d_rel', { open: true, by: 'dani' });
    await ctx.sleep(0.4);
    await ctx.walk(dani, { x: 37.4, z: 19.35 }, { timeout: 8 });
    dani.place('rel_dani_seat', { yaw: N, y: 0 });
    dani.setAnim('sit', { fade: 0.4 });
    dani.solid = false;
    dani.autoLook = true;
    dani.lookAt('player');
  })();
  await ctx.inRoom('relatives_room');
  ctx.objective(null);
  await ctx.wait(settled, 12);
  await ctx.sleep(0.6);
  await ctx.say(['N3-26', 'N3-27', 'N3-28', 'N3-29', 'N3-30', 'N3-31', 'N3-32']);
  ctx.clock('03:40');
  await ctx.sleep(2.2);

  /* ------------------------------------------------------------------ E3-19: lights to day — the curtains, the wheel lines */
  ctx.mark('n3:morning', { at: 'rel_stand' });
  scares(ctx, true);                                                // lights to day, the curtain, clock-out: free again
  await ctx.fade(1, 1.6);
  ctx.clock('06:50');
  await R.lightsToDay(async (c) => {
    c.despawn('edie');
    { const cur = c.api('curtain_bed2'); if (cur && cur.setOpen) cur.setOpen(0, true); }
    { const b = c.api('bed2'); if (b && b.setState) b.setState('flat'); }
    // two faint wheel lines along the lino, from Bay A to Room 9
    c.prop('wheel_lines', { at: { x: 25.0, z: 10.6 }, rot: Math.atan2(0.75, -2.45), opts: { length: 2.6, w: 0.56 } });
    c.prop('wheel_lines', { at: { x: 24.25, z: 13.05 }, rot: E, opts: { length: 23.4, w: 0.56 } });
    c.door('d_room8', { open: true, instant: true });
    c.door('d_rel', { open: true, instant: true });
    if (dani) { dani.stop(); dani.solid = true; dani.teleport({ x: 11.3, z: 8.2 }, 2.3); dani.setAnim('idle'); dani.autoLook = true; dani.lookAt('player'); }
    // opening Edie's curtains is up to you
    c.tap({
      id: 'n3_curtain2', at: ['curtain_bed2', 'bed2'], y: 1.2, prompt: PROMPTS.openCurtain, priority: 2, radius: 2.4,
      onUse: () => {
        const cur = c.api('curtain_bed2'); if (cur && cur.setOpen) cur.setOpen(1);
        c.sound('curtain', { at: ['curtain_bed2', 'bed2'], volume: 0.8 });
        c.after(0.8, () => c.look(LOOKS.bed2Curtain));
      },
    });
    await c.sleep(1.0);
    c.fade(0, 2.0);
  }, {
    after: (c) => { c.say('N3-33', { wait: false }); },
  });

  /* ------------------------------------------------------------------ E3-20: clock out, go home */
  await R.clockOut({ before: (c) => { if (dani) daniTo(c, { x: 11.6, z: 13.0 }); } });
  ctx.flag('night3', true);
  await R.goHome();
}

/* ============================================================================================================
 * THE TABLEAU (E3-01): Gideon at the far end, mopping between Room 8's door and Room 9's
 * ========================================================================================================== */

function stageTableau(ctx) {
  const g = ctx.spawn('gideon', null, null);
  // the far end of the hall is dead tonight: the only light down there is Room 8's, spilling out of its open door
  ctx.light('R8', true, { intensity: 1.4 });
  ctx.door('d_room8', { open: true, instant: true });
  ctx.light('P10', true, { flicker: true, intensity: 0.5 });       // the dead panel stutters while he is under it
  ctx.prop('floor_wet', { at: SPOT.wetHall, opts: { w: 1.6, d: 1.2, seed: 7 } });
  ctx.prop('wet_sign', { at: SPOT.wetSignHall, rot: W + 0.3, id: 'n3_wetsign' });
  const bucket = ctx.prop('mop_bucket', { at: SPOT.bucketHall, rot: W, id: 'n3_bucket', opts: { mop: false } });
  if (!g) return { g: null, bucket };
  g.teleport(SPOT.gideonMop, W + 0.3);
  g.autoLook = false;
  const mop = makeHeldItem('mop');
  g.character.attach(mop, 'handR');
  g.setAnim('mop', { fade: 0 });
  return { g, mop, bucket };
}

async function tableauLeaves(ctx, T) {
  const g = T && T.g;
  if (!g) return;
  await ctx.sleep(1.5);
  g.setAnim('idle', { fade: 0.4 });
  if (T.mop && T.mop.parent) T.mop.parent.remove(T.mop);           // the mop goes back in the bucket
  if (T.bucket) ctx.removeProp(T.bucket);
  const bucket = ctx.prop('mop_bucket', { at: SPOT.bucketHall, rot: S, id: 'n3_bucket2' });
  await ctx.walk(g, { x: SPOT.bucketHall.x, z: SPOT.bucketHall.z - 0.62 }, { arriveYaw: S, speed: 0.8, timeout: 6 });
  if (bucket) g.attachProp(bucket, { offset: { x: 0, z: -0.62 }, sound: null });
  g.hum(true);
  await ctx.walk(g, 'sl_n', { anim: 'push', speed: 0.95 });
  await ctx.walk(g, { x: 46.4, z: 22.6 }, { anim: 'push', speed: 0.95, timeout: 16 });
  ctx.light('P10', false);                                           // and is dead again once he has gone
  await ctx.until(() => !seen(ctx, g.pos.x, g.pos.z, 1.4), 25);
  ctx.despawn('gideon');                                             // outside scripted beats he is not on the ward
  ctx.removeProp(bucket);
}

/* ============================================================================================================
 * 03:07 — THE PASS, THE WALL, THE HANDS (E3-12 .. E3-16)
 * ========================================================================================================== */

/** E3-12: Gideon comes east from Bay B pushing Edie (loaded squeak, his hum) and holds at x 44. */
function startApproach(ctx, EC, edie) {
  const st = { g: null, arrived: false, walk: null };
  const g = ctx.spawn('gideon', null, null);
  st.g = g;
  if (!g || !EC) return st;
  g.teleport(SPOT.passStart, E);
  g.autoLook = false;
  EC.chair.visible = true;
  if (edie) edie.setVisible(true);
  g.attachProp(EC.chair, { offset: { x: 0, z: -0.95 }, sound: 'wheel_loaded' });
  g.hum(true);
  ctx.light('P10', true, { flicker: true, intensity: 0.55 });      // the panel outside Room 8 stutters on as he comes
  st.walk = ctx.walk(g, SPOT.passHold, { anim: 'push', speed: 0.9, arriveYaw: E }).then(() => {
    st.arrived = true;
    g.hum(false);                                                    // he stops, and listens
  });
  return st;
}

/** E3-13: past the door window, the slipper, the reader, two doors, the red lamp. Returns Gideon (inside Room 9). */
async function passIn(ctx, st, EC, edie) {
  const g = st.g;
  if (!g || !EC) {                                                   // no porter on this ward: the sounds still tell it
    ctx.sound('reader_ok', { at: ['reader_d_9_outer', 'r9_reader'], volume: 0.7 });
    ctx.sound('door_close', { pos: V(48, 1.2, 13.5) });
    ctx.light('R9_in_use', true);
    if (EC) EC.dropSlipper();
    return g;
  }
  // a fast clean: if he is still far down the hall and nobody is watching, he is simply nearer than you thought
  if (g.pos.x < 40.5 && !seen(ctx, g.pos.x, g.pos.z)) { g.teleport({ x: 40.5, z: SPOT.passHold.z }, E); }
  g.hum(true);
  let dropped = false;
  const v = new THREE.Vector3();
  const watch = ctx.every(0.1, () => {
    if (dropped || !EC.chair.parent) return;
    EC.chair.getWorldPosition(v);
    if (v.x >= SLIPPER_AT.x - 0.2) { dropped = true; EC.dropSlipper(); }
  });
  await ctx.walk(g, SPOT.r9Out, { anim: 'push', speed: 0.9, arriveYaw: E });
  watch();
  if (!dropped) { dropped = true; EC.dropSlipper(); }
  g.hum(false);
  ctx.sound('reader_ok', { at: ['reader_d_9_outer', 'r9_reader'], volume: 0.75 });
  { const r = ctx.api('reader_d_9_outer'); if (r) { r.setLed && r.setLed('green'); } }
  await ctx.sleep(0.6);
  ctx.door('d_9_outer', { locked: false, open: true, by: 'gideon' });
  await ctx.sleep(0.7);
  await ctx.walk(g, SPOT.r9Lobby, { anim: 'push', speed: 0.9, arriveYaw: E, openDoors: false, timeout: 9 });
  ctx.door('d_9_outer', { open: false, by: 'gideon' });
  { const r = ctx.api('reader_d_9_outer'); if (r) { r.setLed && r.setLed('red'); } }
  await ctx.sleep(0.8);
  ctx.door('d_9_inner', { open: true, by: 'gideon' });
  await ctx.sleep(0.6);
  await ctx.walk(g, SPOT.r9In, { anim: 'push', speed: 0.9, arriveYaw: E, openDoors: false, timeout: 9 });
  ctx.door('d_9_inner', { open: false, by: 'gideon' });
  await ctx.sleep(0.5);
  ctx.light('R9_in_use', true);
  ctx.dread(0.7);
  // inside, where nobody sees: the chair by the wall, Edie in the bed, Gideon at his work (the early ending finds them so)
  g.detachProp();
  EC.chair.visible = false;
  if (edie) { edie.onUpdate = null; edie.setVisible(true); edie.inBed('r9_bed', 'sleep'); edie.repose = false; }
  g.teleport('r9_gideon_work', S);
  g.setAnim('work_bent', { fade: 0 });
  return g;
}

/** E3-14: the waltz, his hum and a monitor through Room 8's east wall; the beeps slow, one long tone, switched off. */
async function throughTheWall(ctx, g) {
  const src = (dz, dy = 0) => V(SPOT.wall9.x, SPOT.wall9.y + dy, SPOT.wall9.z + dz);
  const radio = ctx.loop('radio_waltz', { pos: src(0.9, 0.1), volume: 0.5, muffled: true, bubble: true });
  const hum = ctx.loop('hum_waltz', { pos: src(0.5, 0.4), volume: 0.55, muffled: true, bubble: true });
  let bpm = 70;
  const beep = ctx.loop('monitor_beep', { pos: src(-0.2), volume: 0.75, muffled: true, bubble: true, rate: bpm / 60 });
  ctx.dread(0.6);
  await ctx.sleep(3.0);
  ctx.say('N3-20', { wait: false, actor: g || undefined });          // small and grey: "There now, Edie…"
  await ctx.sleep(3.5);
  for (let i = 0; i < 12; i++) {                                     // the beeps slow
    bpm = Math.max(18, bpm - 4.5);
    beep.setRate(bpm / 60);
    await ctx.sleep(0.9 + i * 0.06);
  }
  beep.stop(0);
  const flat = ctx.loop('flatline', { pos: src(-0.2), volume: 0.75, muffled: true, bubble: true });
  ctx.dread(0.8);
  await ctx.sleep(4.0);
  flat.stop(0);                                                      // switched off mid-note
  ctx.sound('click', { pos: src(-0.2), volume: 1.0, muffled: true });
  hum.stop(0.05);
  await ctx.sleep(0.25);
  radio.stop(0.12);
  // rain
  await ctx.sleep(2.2);
}

/** E3-16: the outer door opens behind you, an empty squeak, he parks the chair and washes his hands beside you. */
async function gideonOut(ctx, g, EC, { washed, closeWindow, tap }) {
  const p = ctx.player;
  if (!g || !EC) { closeWindow(); await ctx.say(['N3-21', 'N3-22']); return; }
  EC.empty();
  EC.chair.visible = true;
  g.setAnim('idle', { fade: 0 });
  g.teleport(SPOT.r9Exit, W);
  g.attachProp(EC.chair, { offset: { x: 0, z: -0.95 }, sound: 'wheel_empty' });
  ctx.light('R9_in_use', false);
  ctx.sound('reader_ok', { at: ['reader_d_9_outer', 'r9_reader'], volume: 0.5 });
  ctx.door('d_9_outer', { locked: false, open: true, by: 'gideon' });
  ctx.dread(0.75);
  await ctx.sleep(0.5);
  await ctx.walk(g, SPOT.parkChair, { anim: 'push', speed: 1.0, arriveYaw: W, openDoors: false, timeout: 8 });
  g.detachProp();                                                    // parked, blanket folded on the seat
  closeWindow();                                                     // he shuts and locks up behind himself
  // the sink: beside you if you are at it (on the far side of the basin, never on you), else where you would have stood
  // (decided from where you actually stand; the paths keep him out of your way and off the parked chair, which
  // sits just west of him: east of the basin he steps straight round its back, west of it he goes round its front)
  const { spot, atSink } = besideSpot(ctx);
  // east of the basin he stands where Room 8's open leaf would be between you: he pulls the door to as he passes
  // (the room you have just cleaned; nobody is left in it)
  if (spot.x > SPOT.sinkUse.x + 0.5 && !anyone(ctx, (q) => q.room === 'side_room_8')) ctx.door('d_room8', { open: false, by: 'gideon' });
  if (spot.x <= SPOT.sinkUse.x + 0.5) {
    await ctx.walk(g, { x: 45.75, z: 14.3 }, { speed: 1.0, timeout: 5 });
    if (spot.x < SPOT.sinkUse.x - 0.5) await ctx.walk(g, { x: spot.x + 0.5, z: 14.0 }, { speed: 0.9, timeout: 4 });
  }
  await ctx.walk(g, spot, { speed: 0.9, arriveYaw: spot.yaw, timeout: 6 });
  g.setAnim('work_bent', { fade: 0.4 });
  g.lookAt(null);
  const water = ctx.loop('water_wash', { at: ['hall_sink'], y: 1.0, volume: 0.8, bubble: true });
  const running = tap();
  if (running) running.setVolume(0.35, 0.4);
  let slowed = false;
  if (atSink && !ctx.skipping && p) {                                 // your legs are lead for a moment
    slowed = true;
    p.speedMul = 0.35; p.canRun = false;
    ctx.onCleanup(() => { p.speedMul = 1; p.canRun = true; });
  }
  const t0 = G.time;
  await ctx.sleep(1.6);
  await ctx.say('N3-21', { actor: g });
  // the eye goes to his face, but only to a face a full step away (closer than that the pull goes to the ceiling)
  if (slowed && p.lookTrack && p.pos && Math.hypot(g.pos.x - p.pos.x, g.pos.z - p.pos.z) >= 1.0) {
    p.lookTrack(V(g.pos.x, 1.72, g.pos.z), 0.45); ctx.after(3.2, () => p.lookTrack && p.lookTrack(null));
  }
  g.autoLook = true;
  await ctx.say('N3-22', { actor: g });
  await ctx.until(() => G.time - t0 >= 10, 10);
  water.stop(0.4);
  g.setAnim('idle', { fade: 0.4 });
  g.autoLook = false;
  g.lookAt(null);
  if (slowed) { p.speedMul = 1; p.canRun = true; }
  // he wheels the chair west and turns down the west link (stepping back from the basin first, not through you)
  const leaves = (async () => {
    const c = new THREE.Vector3();
    EC.chair.getWorldPosition(c);
    if (atSink && spot.x > SPOT.sinkUse.x + 0.5) await ctx.walk(g, { x: c.x + 0.8, z: 13.0 }, { speed: 0.9, timeout: 3 });   // round the chair's back
    else if (atSink) {                                                                                   // round its front
      await ctx.walk(g, { x: g.pos.x, z: 14.0 }, { speed: 0.9, timeout: 3 });
      await ctx.walk(g, { x: c.x + 0.5, z: 14.45 }, { speed: 0.9, timeout: 4 });
    }
    await ctx.walk(g, { x: c.x + 0.95, z: c.z + 0.05 }, { arriveYaw: W, speed: 0.9, timeout: 6 });
    g.attachProp(EC.chair, { offset: { x: 0, z: -0.95 }, sound: 'wheel_empty' });
    await ctx.walk(g, { x: 10.6, z: 13.7 }, { anim: 'push', speed: 1.1, timeout: 50 });
    await ctx.walk(g, 'wl_n', { anim: 'push', speed: 1.1, timeout: 10 });
    await ctx.walk(g, { x: 9.6, z: 21.5 }, { anim: 'push', speed: 1.1, timeout: 10 });
    await ctx.until(() => !seen(ctx, g.pos.x, g.pos.z, 1.4), 30);
    ctx.despawn('gideon');
    EC.chair.visible = false;
  })();
  if (ctx.skipping) await ctx.wait(leaves, 1);
}

/** E3-16: where he washes. Nobody within 1.6 m of the basin → where you would have stood (sinkUse). Else beside
 *  you, about 1 m along the wall on the side of the basin further from you, at least 0.8 m from everyone (the other
 *  side, or a step back from the wall, if a partner is standing there). Never a spot on top of a player. */
function besideSpot(ctx) {
  const ps = everyone(ctx).filter((q) => q.pos);
  const sx = SPOT.sinkUse.x, sz = SPOT.sinkUse.z;
  let nd = Infinity;
  for (const q of ps) nd = Math.min(nd, Math.hypot(q.pos.x - sx, q.pos.z - sz));
  const gap = (c) => ps.reduce((m, q) => Math.min(m, Math.hypot(q.pos.x - c.x, q.pos.z - c.z)), Infinity);
  if (nd >= 1.6) {
    if (gap(SPOT.sinkUse) >= 0.8) return { spot: SPOT.sinkUse, atSink: false };
    return { spot: { x: sx, z: sz + 0.9, yaw: N }, atSink: false };
  }
  // east of the basin (clear of the parked chair) or west of it, whichever is further from you
  const east = { x: sx + 1.1, z: 12.75, yaw: N + 0.5 }, west = { x: sx - 1.0, z: 12.85, yaw: N - 0.5 };
  const [a, b] = gap(east) >= gap(west) ? [east, west] : [west, east];
  const back = (c) => ({ x: c.x, z: c.z + 0.75, yaw: c.yaw });
  const cands = [a, b, back(a), back(b), { x: sx, z: sz + 1.0, yaw: N }];
  let best = cands[0], bg = -1;
  for (const c of cands) { const d = gap(c); if (d >= 0.8) return { spot: c, atSink: true }; if (d > bg) { bg = d; best = c; } }
  return { spot: best, atSink: true };
}

/** E3-17: Dani comes from Bay B, out of breath, to where the slipper lies (arrives about 6 s after he comes out). */
async function daniToSlipper(ctx, dani) {
  if (!dani) return;
  dani.stop();
  dani.solid = true;
  if (dani.character && dani.character.anim === 'sit') dani.setAnim('idle');
  await ctx.sleep(1.5);
  await ctx.walk(dani, SPOT.daniSlipper, { run: true, speed: 2.3, arriveYaw: E, timeout: 14 });
}
