// nights/night4.js — THURSDAY, "the promise" (design spec D "NIGHT 4", events E4-01..23, lines N4-01..46, PA-4;
// scares H #11 #12 #13 #20 #21 #22 #24 #25 #29; peak intensity 9).
//
// Edie "went home" and Margaret rings from Vancouver; Dani takes the receiver and tells Casey she lied. Aggie has sat
// in her red coat for twelve hours waiting for transport that is not coming; she will not drink the black lid and
// makes Casey promise to look in on her at three. At tea Dani says "Sit down. Please." — the staff-room door is not
// locked. At 03:07 Gideon wheels Aggie the length of the hall, awake, calling to Casey, and thanks Casey for getting
// her settled. Dani "goes down to see her in"; her phone rings behind Room 9's door. Then the lights go, come back one
// panel at a time, and Gideon is standing in the middle of the hall with the empty chair, facing the staff room.
// The promise is a held hand: Aggie reaches from the chair, and for as long as the player holds on she holds back.
// Holding is never required: letting go, or never taking it, goes on to the same doors.
//
// Marks (for __dgit.skipTo): arrive, clockin, handover, obs, n4:bath, n4:phone, fridge, tray, blacklid, n4:tuck,
// n4:tea, n4:promise, n4:dani, n4:ring, n4:wait, n4:relight, lights, clockout, gohome.
// Scare Director window: open in free roam; closed for the check-in tableau, the phone call, and from "Tea at three"
// to the end of the night (everything from 02:50 on is authored).
// Room 9: the outer door stands ajar for 75 s once Gideon has taken Aggie in (room9Window, early ending variant 4).

import { THREE, G, clamp } from '../core.js';
import * as TEXT from '../text.js';
import { ritual, SPOTS, daniTo, okoroWrites, lockerTop, approach, eastOf, fridgeDone, walkOff } from './common.js';
import { act, face, holdBeat, fingertip, pinchAt, key, cue, sound, narrow, holdView, handTo, palm, headOf, over, reduceMotion } from './stage.js';

const { OBJ, PROMPTS, SPECIAL, LOOKS } = TEXT;
const N = 0, W = Math.PI / 2, E = -Math.PI / 2, S = Math.PI;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const R9_DOOR = { x: 48, z: 13.5 };
const RINGTONE_AT = V(52.2, 1.1, 13.4);          // Dani's mobile, just inside Room 9 (spec H #12)
const SEAT_POS = V(3.7, 0, 13.25);               // the player's tea chair (see common.teaAtThree)
const MUG_AT = { x: 5.18, z: 13.22 };            // Casey's chipped mug on the staff table (top 0.74)

/* ------------------------------------------------------------------------------------------------ small helpers */

/** Everyone on shift (duo: both players; solo: the one). */
function people(ctx) {
  const l = ctx.players;
  return Array.isArray(l) && l.length ? l : [ctx.player];
}
const anyone = (ctx, fn) => people(ctx).some((pl) => pl && pl.pos && fn(pl));
const everyone = (ctx, fn) => people(ctx).every((pl) => pl && pl.pos && fn(pl));
const distTo = (pl, x, z) => Math.hypot(pl.pos.x - x, pl.pos.z - z);

/**
 * Room 9's lamp falling out of the open door onto the hall floor (the pooled lights never reach 36 m down the hall,
 * so the wedge is faked): an additive trapezoid running west from the door plus a glow in the doorway that
 * silhouettes whoever stands in it. Same technique as night2's floorSpill. Returns { to(level, seconds) }.
 */
function doorSpill(ctx, { x = 47.92, z = 13.5, len = 4.2, w0 = 1.0, w1 = 2.6, color = 0xffb870, peak = 0.42 } = {}) {
  const scene = G.scene;
  if (!scene) return { to() {} };
  const col = new THREE.Color(color);
  const geo = new THREE.BufferGeometry();
  const pts = [[0, -w0 / 2], [0, w0 / 2], [len, w1 / 2], [len, -w1 / 2]];
  const pos = [], cols = [];
  for (const [u, v] of pts) {
    pos.push(x - u, 0.012, z + v);
    const k = u === 0 ? 1 : 0;
    cols.push(col.r * k, col.g * k, col.b * k);
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide });
  const dmat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide });
  const group = new THREE.Group();
  group.add(new THREE.Mesh(geo, mat));
  const dm = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 2.02), dmat);
  dm.position.set(x + 0.35, 1.03, z);                     // just inside the frame, behind anyone in the doorway
  dm.rotation.y = Math.PI / 2;
  group.add(dm);
  group.renderOrder = 2;
  scene.add(group);
  let level = 0, target = 0, rate = 1;
  const apply = () => { mat.opacity = level * peak; dmat.opacity = level * peak * 0.55; };
  const stop = ctx.every(0.033, () => {
    if (level === target) return;
    const step = 0.033 * rate;
    level = level < target ? Math.min(target, level + step) : Math.max(target, level - step);
    apply();
  });
  let gone = false;
  const remove = () => { if (gone) return; gone = true; stop(); group.removeFromParent(); geo.dispose(); mat.dispose(); dmat.dispose(); };
  ctx.onCleanup(remove);
  return {
    to(v, seconds = 0.8) {
      target = Math.max(0, Math.min(1, v));
      rate = 1 / Math.max(0.05, seconds);
      if (ctx.skipping) { level = target; apply(); }
    },
    remove,
  };
}

const _w = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
/** World position + yaw of an object (a pushed chair lives in the scene, a parked one in its room). */
function worldPose(g) {
  g.updateWorldMatrix(true, false);
  g.getWorldPosition(_w);
  g.getWorldQuaternion(_q);
  _e.setFromQuaternion(_q, 'YXZ');
  return { x: _w.x, z: _w.z, yaw: _e.y };
}

/**
 * Sit a patient in a wheelchair prop and keep her there while it rolls (the chair is pushed by another actor).
 * Returns stop(). The chair's front (footrests) is its local −Z, which is where a seated character's feet go.
 */
function rideChair(rider, chair, { y = 0.04, back = 0.05 } = {}) {
  if (!rider || !chair) return () => {};
  rider.stop && rider.stop();
  if (rider.outOfBed) rider.outOfBed();
  rider.solid = false;
  rider.repose = false;
  rider.setAnim('sit', { fade: 0 });
  const prev = rider.onUpdate;
  const put = () => {
    if (!chair.parent) return;
    const c = worldPose(chair);
    rider.place({ x: c.x + Math.sin(c.yaw) * back, z: c.z + Math.cos(c.yaw) * back }, { yaw: c.yaw, y });
  };
  put();
  rider.onUpdate = (dt) => { put(); if (prev) prev(dt); };
  return () => { if (rider.onUpdate) rider.onUpdate = prev || null; };
}

/** Look-only prompt: shows the text as the prompt and, when used, as a small thought. */
function lookTap(ctx, id, at, text, opts = {}) {
  let busy = false;
  return ctx.tap({
    id, at, prompt: text, priority: 1, radius: 1.8, angle: 0.32, once: false, ...opts,
    enabled: () => !busy && (opts.enabled ? opts.enabled() : true),
    onUse: () => {
      busy = true;
      const t = typeof text === 'function' ? text() : text;
      ctx.look(t, 2.4).then(() => { busy = false; });
    },
  });
}

/* ------------------------------------------------------------------------------------------------ the ward */

/**
 * Thursday's corrections and additions on top of NIGHT_STATE[4] (common.js): Aggie's handbag at her feet, the
 * mint on the bath's rim, the bath's own look text, Casey's mug on the staff table, the store dummy's soft stinger.
 */
function dressThursday(ctx) {
  const p = ctx.player;
  // the bath: a mint on the rim (spec E4-06), "Not yours." like any other
  const bath = ctx.api('bath'), bathG = ctx.propGroup('bath');
  if (bath && bath.rim && bathG) {
    bathG.updateWorldMatrix(true, false);
    const r = bathG.localToWorld(V(bath.rim.x, bath.rim.y, bath.rim.z));   // api.rim is in the bath's own frame
    const mint = ctx.prop('mint', { at: { x: r.x, z: r.z }, y: r.y + 0.005, rot: 1.1, opts: { humbug: true } });
    if (mint) lookTap(ctx, 'mint_bath', V(r.x, r.y + 0.05, r.z), LOOKS.mint, { radius: 1.6 });
  }
  // Casey's chipped mug and Dani's, on the staff table (the mint is set down beside the first)
  ctx.prop('mug', { at: MUG_AT, y: 0.74, rot: 0.4, opts: { chipped: true, color: 0x6f8f6a, tea: true } });
  ctx.prop('mug', { at: { x: 4.55, z: 12.78 }, y: 0.74, rot: 2.1, opts: { color: 0xd2a01c, tea: true } });

  // E4-03 (optional): the resus dummy in a wheelchair, torch-lit in the store doorway. The first stinger in the game.
  ctx.when(() => {
    if (!p || !p.isLookingAt) return false;
    if (Math.hypot(p.pos.x - 42, p.pos.z - 15.2) > 8) return false;
    return p.isLookingAt(V(42, 0.95, 17.0), 0.52, 9);
  }).then((seen) => {
    if (!seen || ctx.skipping) return;
    ctx.sound('stinger_soft', { volume: 0.8 });
    ctx.dread(0.6);
  });
}

/* ------------------------------------------------------------------------------------------------ E4-01: flowers */

/**
 * The check-in tableau (runs while the TIMEKEEPER text is up; never waits on the player): 36 m down the hall,
 * in the dark beyond the last live panel, Gideon carries flowers into Room 9 on a wedge of warm light, comes out
 * without them, and locks up.
 */
function tableauFlowers(ctx) {
  const p = ctx.player;
  const gideon = ctx.spawn('gideon', null, { x: 45.9, z: 13.35 });
  if (!gideon) return;
  gideon.teleport({ x: 45.9, z: 13.35 }, E);
  gideon.autoLook = false;
  gideon.hum(true);
  const flowers = ctx.prop('flowers_fresh', { at: { x: 45.9, z: 13.0 }, y: 1.0 });
  if (flowers && gideon.character && gideon.character.attach) {
    gideon.character.attach(flowers, 'handR');
    flowers.position.set(0, -0.04, -0.02);
    flowers.rotation.set(-0.25, 0, 0);
    flowers.scale.setScalar(0.85);
  }
  const spill = doorSpill(ctx);
  (async () => {
    await ctx.walk(gideon, { x: 47.2, z: 13.45 }, { anim: 'carry', speed: 0.8, arriveYaw: E });
    gideon.hum(false);
    ctx.sound('reader_ok', { pos: V(47.9, 1.2, 12.75), volume: 0.7 });
    { const r = ctx.api('reader_d_9_outer'); if (r) { r.setLed && r.setLed('green'); r.setText && r.setText('PORTER KEY \u2014 OK'); } }
    await ctx.sleep(0.5);
    ctx.door('d_9_outer', { open: true, by: 'gideon' });
    ctx.door('d_9_inner', { open: true, by: 'gideon' });            // the warm wedge: Room 9's lamp, down the hall
    spill.to(1, 1.2);
    await ctx.sleep(0.6);
    // he only steps in as far as the airlock; if anyone comes close he is already on his way out
    await ctx.walk(gideon, { x: 49.6, z: 13.5 }, { anim: 'carry', speed: 0.7, arriveYaw: E, timeout: 6 });
    await ctx.until(() => anyone(ctx, (pl) => distTo(pl, 48, 13.5) < 7), 2.2);
    if (flowers) ctx.removeProp(flowers);                          // left inside
    await ctx.walk(gideon, { x: 46.9, z: 13.5 }, { speed: 0.9, arriveYaw: W, timeout: 6 });
    ctx.door('d_9_inner', { open: false, by: 'gideon' });
    ctx.door('d_9_outer', { open: false, by: 'gideon' });
    spill.to(0, 0.7);
    await ctx.sleep(0.8);
    spill.remove();
    ctx.sound('lock_click', { pos: V(47.9, 1.1, 13.5), volume: 0.8 });
    { const r = ctx.api('reader_d_9_outer'); if (r) { r.setLed && r.setLed('red'); r.setText && r.setText('ESTATES \u2014 LOCKED'); } }
    gideon.setAnim('reach', { fade: 0.4 });                          // a palm on the door, as on Monday
    gideon.lookAt(V(47.95, 1.35, 13.45));
    await ctx.sleep(1.6);
    gideon.setAnim('idle', { fade: 0.4 });
    gideon.lookAt(null);
    await ctx.walk(gideon, 'sl_s', { speed: 1.0 });
    await walkOff(ctx, gideon);
  })();
}

/* ------------------------------------------------------------------------------------------------ the night */

export async function run(ctx) {
  const R = ritual(ctx);
  const p = ctx.player;

  ctx.gates(['20:50', '21:00', '21:50', '22:30', '01:00', '01:10', '02:00', '02:45', '02:55', '03:00', '03:20', '03:40', '06:50', '07:00', '07:02']);
  let micDone = false;
  const openMic = () => {                                        // E4-11 / PA-4: chime, four seconds of open microphone
    if (micDone) return;
    micDone = true;
    ctx.pa('PA-4', { wait: false, seconds: 4 });
    ctx.after(3.3, () => ctx.sound('wheel_squeak', { volume: 0.45 }));      // one squeak, somewhere, through the speakers
    ctx.after(5.6, () => ctx.sound('click', { volume: 0.5 }));
  };
  ctx.atClock('02:50', openMic);

  /* ------------------------------------------------------------------ the ward at 20:47 */
  R.applyNightState();
  dressThursday(ctx);
  const { okoro } = ctx.cast;
  let aggie = ctx.cast.aggie;
  const panel = ctx.api('call_panel');
  const phone = ctx.api('station_phone');

  /* ------------------------------------------------------------------ arrive, clock in (E4-01) */
  const { dani } = await R.arrive({ state: false, lines: [] });
  ctx.scares?.(false);
  await R.clockIn({ tableau: (c) => tableauFlowers(c), lines: ['N4-01'] });
  ctx.scares?.(true);

  /* ------------------------------------------------------------------ handover */
  await R.handover({ lines: ['N4-02'] });
  if (dani) daniTo(ctx, SPOTS.daniCounter);

  /* ------------------------------------------------------------------ E4-02: obs round (2) */
  await R.obsRound([4, 6], (bed, phase, c) => {
    if (phase !== 'obs') return;
    if (bed === 4) okoroWrites(c, 'N4-06', { wait: false });
    if (bed === 6) c.say(['N4-03', 'N4-04', 'N4-05'], { wait: false });
  }, { from: '21:00', to: '21:50' });

  /* ------------------------------------------------------------------ E4-05 / E4-06: the bath */
  ctx.mark('n4:bath', { at: 'h_c' });
  ctx.scares?.(true);
  ctx.lamp('bath', 'amber');
  let tapOff = false;
  if (dani) {
    (async () => {
      await daniTo(ctx, { x: 29.6, z: 13.3 }, { timeout: 14 });
      await ctx.until(() => tapOff || dani.distToPlayer() < 9, 6);
      if (!tapOff) await ctx.say('N4-07');
    })();
  }
  const tapAt = ['bath_tap'];
  ctx.objective(OBJ.bath, tapAt);
  // what Casey sees when the door opens (only if they really look at it)
  ctx.inRoom('bathroom', { timeout: 600 }).then(async (ok) => {
    if (!ok || ctx.skipping) return;
    ctx.dread(0.45);
    if (await ctx.lookAt(['bath', 'bath_tub'], { angle: 0.45, dist: 6, fallback: 6 })) ctx.look(LOOKS.bath);
  });
  await ctx.tap({ id: 'bath_tap', at: tapAt, prompt: PROMPTS.turnOffTap, y: 0.85, radius: 2.4, lamp: 'bath' });
  tapOff = true;
  {
    const b = ctx.api('bath');
    if (b) { b.setRunning && b.setRunning(false); b.setWater && b.setWater(1.0); }
    if (ctx.ward.bath) { ctx.ward.bath.stop(0.15); ctx.ward.bath = null; }
    ctx.sound('click', { at: tapAt, volume: 0.7 });
    ctx.sound('drip1', { at: tapAt, volume: 0.9 });
  }
  ctx.lamp('bath', 'off');
  ctx.objective(null);
  ctx.clock('22:30');
  // while Casey is in there she has done the fridge herself: it stands open, nine in it, the row signed, the tray out
  fridgeDone(ctx, 9, { open: true });
  // dripping silence; then the shower curtain behind the tub moves, just once (nobody is there)
  ctx.after(2.2, () => {
    if (!anyone(ctx, (pl) => pl.room === 'bathroom')) return;
    const cur = ctx.api('bath_curtain');
    if (cur && cur.rustle) cur.rustle(1.4);
    ctx.sound('curtain', { at: ['bath_curtain', 'bath_curtain_hide'], volume: 0.5 });
    ctx.dread(0.55);
  });

  /* ------------------------------------------------------------------ E4-07: Margaret rings from Vancouver */
  ctx.mark('n4:phone', { at: 'stFront' });
  if (dani) daniTo(ctx, SPOTS.daniCounter);
  await ctx.until(() => !anyone(ctx, (pl) => pl.room === 'bathroom'), 9);
  await ctx.sleep(1.2);
  ctx.clock('01:00');
  const phoneAt = ['station_phone'];
  if (phone && phone.setRinging) phone.setRinging(true);
  const ring = ctx.loop('phone_ring', { at: phoneAt, volume: 0.9 });
  ctx.objective(OBJ.phone, phoneAt);
  await ctx.tap({ id: 'phone_answer', at: phoneAt, prompt: PROMPTS.answer, y: 1.0, radius: 2.3 });
  ctx.scares?.(false);
  ring.stop(0.05);
  if (phone && phone.setRinging) phone.setRinging(false);
  ctx.sound('phone_pickup', { at: phoneAt });
  ctx.objective(null);
  // the receiver in Casey's hand; the curly cord keeps them at the desk while the call lasts
  let receiver = null;
  if (phone && phone.handset && phone.setHandset) {
    receiver = phone.handset.clone(true);
    phone.setHandset(false);
    ctx.hold(receiver);
    ctx.onCleanup(() => { phone.setHandset(true); if (receiver) receiver.removeFromParent(); });
  }
  const tether = () => { p.speedMul = 0.0; p.canRun = false; };
  const untether = () => { p.speedMul = 1; p.canRun = true; };
  tether();
  ctx.onCleanup(untether);
  const daniComes = (async () => {
    if (!dani || ctx.skipping) return;
    await ctx.sleep(4.5);                                       // she has been listening from the counter
    await ctx.walk(dani, eastOf(ctx, 0.95), { speed: 1.4, timeout: 7 });
    ctx.wait(dani.face('player', 0.4), 1.5);
  })();
  await ctx.say(['N4-08', 'N4-09', 'N4-10']);
  await ctx.wait(daniComes, 8);
  if (dani && !ctx.skipping) { dani.autoLook = false; dani.lookAt('player'); dani.setAnim('reach', { fade: 0.3 }); }
  cue(ctx, 'found_3');
  await ctx.say('N4-11');                                        // "Who told you I—" (cut off by the hand)
  // E4-07: Dani's arm comes into frame and takes the receiver
  if (receiver && dani && dani.character && dani.character.attach) {
    ctx.hold(null);
    dani.character.attach(receiver, 'handL');
    receiver.position.set(0, -0.02, 0);
    receiver.rotation.set(0, 0, Math.PI / 2);
    receiver.scale.setScalar(1);
  } else ctx.hold(null);
  ctx.sound('cloth', { volume: 0.5 });
  if (dani) { dani.setAnim('idle', { fade: 0.4 }); dani.lookAt(null); }
  await ctx.say('N4-12');
  ctx.sound('phone_pickup', { at: phoneAt, volume: 0.8 });       // she puts it down
  if (receiver) { receiver.removeFromParent(); receiver = null; }
  if (phone && phone.setHandset) phone.setHandset(true);
  untether();
  // "I lied to you." A metre away, lit from the desk lamp, the cord still round her fingers.
  let lampOn = null;
  if (dani && !ctx.skipping) {
    dani.autoLook = false;
    dani.lookAt('player');
    lampOn = key(ctx, 'n4_phone', { actor: dani, offset: { x: -0.7, y: 1.25, z: 0.55 }, color: 0xffc98a, intensity: 0.9, distance: 2.6, fade: 0.8 });
    const cord = handTo(dani, 'L', V(10.02, 0.93, 11.2), { seconds: 0.7 });          // on the receiver, as if it might ring again
    face(dani, 'neutral');
    if (Math.hypot(p.pos.x - dani.pos.x, p.pos.z - dani.pos.z) < 4) {
      const see = holdView(ctx, headOf(dani, -0.05), 0.7);                              // the eyes go to her, then they are yours again
      ctx.after(2.2, see);
      narrow(ctx, 5);
    }
    ctx.after(26, () => cord.off(0.8));
  }
  await ctx.say('N4-13');
  face(dani, 'sad');
  await ctx.say('N4-14');
  await ctx.sleep(0.5);
  await ctx.say('N4-15');
  face(dani, 'stern');
  await ctx.say('N4-16');
  narrow(ctx, 0);
  if (lampOn) lampOn.off(1.5);
  face(dani, 'neutral', 1, 1.5);
  if (dani) dani.autoLook = true;
  ctx.clock('01:10');
  ctx.scares?.(true);

  /* ------------------------------------------------------------------ the fridge stands open; one black lid (E4-08) */
  ctx.mark('fridge', { at: 'stFront' });
  if (dani) daniTo(ctx, SPOTS.daniCounter);
  ctx.mark('tray', { at: 'stFront' });
  const trayTop = ctx.pos(['counter_tray'], 1.2);
  const tray = ctx.prop('blue_tray', { at: { x: trayTop.x, z: trayTop.z }, y: 1.1, rot: 0.2, opts: { syringe: false } });
  const cup = ctx.prop('cup_lidded', { at: { x: trayTop.x + 0.3, z: trayTop.z }, y: 1.1, opts: { lid: 'black' } });
  ctx.objective(OBJ.blackLid(6), trayTop);
  const cupTap = ctx.tap({ id: 'counter_tray', at: V(trayTop.x + 0.2, 1.15, trayTop.z), prompt: PROMPTS.take, radius: 2.3 });
  // the open fridge (you see it through the door she left open), or six seconds at the counter, or the cup in your hand
  let atCounter = 0;
  const fridgeV = ctx.pos(['drug_fridge', 'fridge'], 1.0);
  await ctx.until(() => {
    if (cupTap.done) return true;
    atCounter = anyone(ctx, (pl) => distTo(pl, trayTop.x, trayTop.z) < 3) ? atCounter + G.dt : 0;
    return atCounter > 6 || (p.isLookingAt && p.isLookingAt(fridgeV, 0.3, 11));
  });
  ctx.say(['N4-17', 'N4-18'], { wait: false });
  await cupTap;
  if (cup) ctx.hold(cup);
  ctx.item('cup', true);
  ctx.sound('pickup');
  ctx.objective(null);
  if (tray) {
    let away = 0;
    const stop = ctx.every(2, () => {
      away = distTo(p, trayTop.x, trayTop.z) > 7 ? away + 2 : 0;
      if (away >= 16 && !p.canSee(trayTop, 40)) { stop(); ctx.removeProp(tray); }
    });
  }

  /* ------------------------------------------------------------------ E4-09: the black lid; she won't take it */
  aggie = ctx.cast.aggie;
  if (aggie) { aggie.autoLook = true; }
  let morning = false;
  await R.blackLid(6, 'give', {
    cup,
    onGive: (c) => {
      const top = lockerTop(c, 6);
      if (top) lookTap(c, 'cup_refused', V(top.x + 0.07, top.y + 0.08, top.z - 0.05), () => (morning ? LOOKS.aggieTable : SPECIAL.aggieCup), { radius: 1.8 });
      if (aggie && !c.skipping) aggie.lookAt('player');
    },
    lines: ['N4-19'],
  });
  ctx.clock('02:00');

  /* ------------------------------------------------------------------ E4-10: get Aggie into bed */
  ctx.mark('n4:tuck', { at: 'bayC' });
  aggie = ctx.cast.aggie;
  const aggieAt = aggie || V(42.4, 1.0, 8.3);
  ctx.objective(OBJ.aggieBed, aggieAt);
  await ctx.tap({ id: 'tuck_aggie', at: aggieAt, prompt: PROMPTS.tuckIn, hold: 3, y: 1.0, radius: 2.4, los: false, lamp: 'bed6' });
  ctx.objective(null);
  await ctx.fade(1, 0.45);
  ctx.sound('cloth', { volume: 0.6 });
  aggie = ctx.spawn('aggie', null, null);                        // her coat off: the patient again
  if (aggie) {
    aggie.inBed(6, 'sit_up');
    aggie.repose = false;
    aggie.headTurn = 0;
    aggie.lookAt('player');
    ctx.ward.byBed[6] = aggie;
  }
  const coatOnChair = ctx.prop('red_coat', { at: { x: 43.5, z: 10.12 }, rot: W + 0.08, opts: { pose: 'chair' } });
  const handbag = ctx.prop('handbag', { at: { x: 43.25, z: 9.62 }, rot: 0.5 });
  ctx.clock('02:45');
  await ctx.fade(0, 0.6);
  await ctx.say(['N4-20', 'N4-21', 'N4-22']);

  /* ------------------------------------------------------------------ E4-12: tea at three */
  ctx.mark('n4:tea', { at: 'bayC' });
  ctx.scares?.(false);
  if (aggie && !ctx.skipping) { aggie.lookAt(null); aggie.setBedPose('sleep'); }
  await ctx.sleep(1.2);
  const seatAt = ['staff_chair_player', 'staff_seat'];
  ctx.objective(OBJ.tea, seatAt);
  ctx.lamp('staff', 'amber');
  ctx.door('d_staff', { locked: false });
  const daniSettled = (async () => {
    if (!dani) return;
    dani.autoLook = true;
    await daniTo(ctx, 'dani_kettle', { face: false, speed: 2.0, arriveYaw: N, timeout: 30 });
    ctx.sound('pour_tea', { at: 'dani_kettle', y: 1.0 });
    { const k = ctx.api('kettle'); if (k && k.setOn) k.setOn(true); }
    await ctx.sleep(2.0);
    const s = ctx.stand('dani_seat_n1');
    if (s) {
      await ctx.walk(dani, { x: s.x + 0.5, z: s.z + 0.15 }, { timeout: 6 });
      dani.place('dani_seat_n1', { yaw: s.yaw, y: 0 });
      dani.setAnim('sit');
      dani.solid = false;
      dani.lookAt('player');
    }
  })();
  await ctx.inZone('staff_room');
  ctx.lamp('staff', 'off');
  ctx.objective(null);
  ctx.clock('02:55');
  if (!micDone) openMic();
  await ctx.wait(daniSettled, 6);
  await ctx.say(['N4-23', 'N4-24', 'N4-25']);

  /* ------------------------------------------------------------------ E4-13 / E4-14: 03:07 — "You promised." */
  ctx.mark('n4:promise', { at: { x: 5.6, z: 14.4, yaw: E } });
  ctx.objective(OBJ.promise, ['monitor_bed6', 'bed6_monitor']);
  // she asked you to sit; you may (the seat lets you up whenever you like)
  ctx.tap({
    id: 'sit_down_n4', at: seatAt, prompt: PROMPTS.sitDown, y: 1.0, radius: 2.3, priority: 3,
    enabled: () => !p.seated,
    onUse: () => { ctx.seat('staff_seat', { pos: SEAT_POS.clone(), yaw: E, exitPrompt: PROMPTS.standUp, canExit: true }); },
    once: false,
  });
  ctx.door('d_staff', { locked: false });
  await ctx.until(() => anyone(ctx, (pl) => !pl.seated && pl.room && pl.room !== 'staff_room'), 25);
  const stayed = everyone(ctx, (pl) => pl.room === 'staff_room');
  ctx.clock('03:07', { tick: true });
  ctx.objective(null);
  ctx.dread(0.75);
  { const m = ctx.api('monitor_bed6'); if (m && m.setState) m.setState('off'); }
  if (ctx.ward.monitors[6]) { ctx.ward.monitors[6].stop(0.3); delete ctx.ward.monitors[6]; }
  ctx.wheelchair(null);                                              // the one that stood outside Bay C: he has it
  if (aggie) ctx.despawn('aggie');
  { const b = ctx.api('bed6'); if (b && b.setState) b.setState('rumpled'); }
  if (dani && stayed && !ctx.skipping) { dani.autoLook = false; dani.lookAt(V(MUG_AT.x - 0.4, 0.74, MUG_AT.z - 0.2)); }   // E4-14: she stares into her tea

  // Gideon comes out of the bathroom with Aggie in the chair and wheels her east
  const gideon = ctx.spawn('gideon', null, { x: 31.5, z: 16.35 });
  const chair = ctx.prop('wheelchair', { at: { x: 31.5, z: 15.4 }, id: 'n4_chair' });
  const rider = ctx.spawn('aggie', null, { x: 31.5, z: 15.4 });
  if (rider) { rider.autoLook = false; rider.repose = false; face(rider, 'fear'); }
  // the hall goes out ahead of him: one panel is left, two thirds of the way down, and that is where he is taking her
  if (!ctx.skipping) for (let i = 3; i <= 7; i++) ctx.after(0.25 * (8 - i), () => { ctx.light('P' + i, false); ctx.sound('light_tick', { pos: V(6 + 4 * i, 2.7, 13.5), volume: 0.35 }); });
  for (const i of [1, 2]) ctx.light('P' + i, true, { intensity: 0.22 });
  ctx.after(1.6, () => { ctx.light('P8', true, { intensity: 0.75 }); ctx.sound('light_tick', { pos: V(38, 2.7, 13.5), volume: 0.6 }); });
  let unride = () => {};
  const lap = rider ? ctx.prop('red_coat', { at: { x: 31.5, z: 15.4 }, y: 0.5, opts: { pose: 'lap' } }) : null;
  if (gideon) {
    gideon.teleport({ x: 31.5, z: 16.35 }, N);
    gideon.autoLook = false;
    if (chair) gideon.attachProp(chair, { offset: { x: 0, z: -0.92 }, sound: 'wheel_loaded' });
    gideon.hum(true);
  }
  if (rider && chair) unride = rideChair(rider, chair);
  ctx.onCleanup(() => unride());
  // the coat over her knees rides with her
  if (lap && rider) {
    const prevU = rider.onUpdate;
    rider.onUpdate = (dt) => {
      if (prevU) prevU(dt);
      const c = chair ? worldPose(chair) : { x: rider.pos.x, z: rider.pos.z, yaw: rider.yaw };
      ctx.place(lap, c.x - Math.sin(c.yaw) * 0.12, 0.52, c.z - Math.cos(c.yaw) * 0.12, c.yaw);
    };
  }
  ctx.door('d_bath', { open: true, by: 'gideon' });
  ctx.door('d_9_inner', { locked: true, prompt: '', onUse: () => true });     // nobody gets past him tonight
  let r9close = () => {};
  let procAbort = false, procDone = false, procOn = false;            // procOn: the goodbye is over, he is walking again
  let music = { stop() {} };
  let east = false;                                                          // which way her chair faces for the goodbye
  const spill = doorSpill(ctx);
  /** Where the procession ends: Gideon at his work in Room 9, Aggie in the chair by the bed, the red lamp on. */
  const settleProcession = () => {
    procOn = true;
    music.stop(0);
    if (procDone) return;
    procAbort = true; procDone = true;
    spill.to(0, 0.05);
    if (gideon) { gideon.stop(); gideon.detachProp(); gideon.hum(false); gideon.teleport('r9_gideon_work', S); }
    if (chair) ctx.place(chair, 55.6, 0, 14.4, -2.4);
    if (rider) rider.lookAt(null);
    ctx.door('d_9_outer', { open: false, locked: true, instant: true });
    ctx.door('d_9_inner', { open: false, instant: true });
    ctx.light('R9_in_use', true);
  };
  let relighting = false;
  /**
   * The goodbye (contract 6, 2.4). He waits for whoever is coming, twelve seconds at most. Her hand is out. Taking it
   * holds the eyes on her face; he unpicks her fingers one at a time. Not taken, it stays out until the chair turns.
   * Nothing anybody does here changes where she is going.
   */
  // two hands and then three, as whoever is holding sees them. Metres from the held palm: right, up, toward the holder
  const HANDS = {
    wrist: [-0.065, 0.070, 0.01], fingers: [0.97, -0.20, 0.10], palm: [0.10, -1, 0.05],
    his: { side: 'L', at: [0.26, 0.72], fingers: [-0.90, -0.45, 0.20], palm: [-0.20, -0.50, -0.80], elbow: -0.9 },
    grip: [0.45, 0.95, 0.48, 0.95, 0.50, 0.95, 0.55, 0.95, -0.35, -0.45, 0.35], open: [-0.18, 0.10],
  };
  /**
   * Co-op: a friend standing where he, the chair or whoever holds her hand is about to be takes a step back, on their own
   * screen. (He used to walk into them, stop, and slide through; the chair came to rest wherever he had been stopped.)
   */
  const makeRoom = (spots) => {
    if (!ctx.duo || ctx.skipping || p.frozen || p.hidden || p.seated) return;
    const inWay = (x, z, more) => spots.some(([sx, sz, r]) => Math.hypot(x - sx, z - sz) < r + more);
    if (!inWay(p.pos.x, p.pos.z, 0)) return;
    const rest = people(ctx).filter((q) => q.local === false && q.pos);
    let best = null, bd = 9;
    for (let x = -2.4; x <= 2.41; x += 0.4) for (let z = 12.5; z <= 14.6; z += 0.4) {
      const X = 38.2 + x, d = Math.hypot(X - p.pos.x, z - p.pos.z);
      if (d < bd && !inWay(X, z, 0.15) && !rest.some((q) => Math.hypot(X - q.pos.x, z - q.pos.z) < 0.6)) { bd = d; best = { x: X, z }; }
    }
    if (best) p.walkTo(best, { speed: 1.9 });
  };
  /** He ends up exactly there, whatever his walk had to go round. */
  const settle = async (at, yaw, seconds) => {
    const x0 = gideon.pos.x, z0 = gideon.pos.z, dy = Math.atan2(Math.sin(gideon.yaw - yaw), Math.cos(gideon.yaw - yaw));
    if (Math.hypot(x0 - at.x, z0 - at.z) < 0.03 && Math.abs(dy) < 0.03) return;
    gideon.stop();
    await over(ctx, seconds, (k) => { if (!procAbort) gideon.place({ x: x0 + (at.x - x0) * k, z: z0 + (at.z - z0) * k }, { yaw: yaw + dy * (1 - k), y: 0 }); });
  };
  const theGoodbye = async () => {
    const c = chair ? worldPose(chair) : { x: 38.2, z: 13.5 };
    const near = (d) => anyone(ctx, (pl) => distTo(pl, c.x, c.z) < d);
    await ctx.until(() => near(4), stayed ? 5 : 12);
    if (procAbort) return;
    if (rider) rider.lookAt('player');
    await ctx.say('N4-47');
    if (procAbort) return;
    const out = V(0, 0, 0);
    // her hand goes out toward the nearest of you
    const reachAt = () => {
      const q = people(ctx).filter((pl) => pl && pl.pos).sort((a, b) => distTo(a, c.x, c.z) - distTo(b, c.x, c.z))[0];
      const dx = q ? q.pos.x - c.x : -1, dz = q ? q.pos.z - c.z : 0, d = Math.hypot(dx, dz) || 1;
      const L = Math.min(0.62, Math.max(0.35, d - 0.45));
      return out.set(c.x + (dx / d) * L, 1.0, c.z + (dz / d) * L);
    };
    const arm = rider ? handTo(rider, 'R', reachAt, { seconds: 0.9 }) : null;
    sound(ctx, ['sleeve', 'cloth'], { pos: V(c.x, 1, c.z), volume: 0.6 });
    const light = rider ? key(ctx, 'n4_aggie', { actor: rider, offset: { x: -0.62, y: 1.42, z: 0.62 }, color: 0xf0ead8, intensity: 0.62, distance: 2.4 }) : null;
    let took = { ok: false, mine: false };
    if (near(9)) took = await holdBeat(ctx, { id: 'n4_hand', at: () => V(out.x, 1.0, out.z), prompt: PROMPTS.takeHerHand, timeout: 8, radius: 2.4, angle: 0.95 });
    else await ctx.sleep(2.5);
    if (procAbort) { if (arm) arm.off(0.1); return; }
    if (took.ok) {
      const f = east ? 1 : -1;                                       // the way she faces
      if (!took.mine) makeRoom([[c.x + f * HANDS.his.at[0], c.z - f * HANDS.his.at[1], 0.75], [c.x + f * 0.86, c.z, 0.6], [c.x, c.z, 0.7], [c.x - f * 0.95, 13.45, 0.6]]);
      const held = () => (took.mine ? palm('L') : out.set(c.x + f * 0.44, 1.04, c.z));
      // (the holder faces her: their right is one side of the hall or the other)
      const dir = (a, o) => o.set(f * a[2], a[1], -f * a[0]);
      const wv = V(0, 0, 0), fv = V(0, 0, 0), pv = V(0, 0, 0), tv = V(0, 0, 0);
      const wrist = () => wv.copy(held()).add(dir(HANDS.wrist, tv));
      const herTurn = () => ({ fingers: dir(HANDS.fingers, fv), palm: dir(HANDS.palm, pv) });
      const curls = HANDS.grip.slice();                              // hers, a finger at a time
      music = cue(ctx, 'promise');
      ctx.dread(0.85);
      let release = () => {}, finish1 = () => {};
      if (took.mine) {
        // she grips: you are not going anywhere, and she is all there is to look at
        p.canRun = false;
        p.hands.pose('L', 'held');
        const front = { x: c.x + f * 0.86, z: clamp(p.pos.z, c.z - 0.12, c.z + 0.12) };
        ctx.wait(p.walkTo(front, { speed: 2.0, yaw: f < 0 ? E : W }), 1.2).then(() => { if (!done1) p.speedMul = 0; });
        let done1 = false;
        finish1 = () => { done1 = true; };
        release = trackHead(rider, 0.95, -0.22);          // (her face, and under it the two hands, clear of the words)
        narrow(ctx, reduceMotion() ? 8 : 17);
        p.hands.tremble(0.5);
        try { ctx.audio.duck(0.8, 0.4); } catch (e) { /* no audio */ }
      }
      if (arm) arm.to(wrist, herTurn);                               // her palm down across yours, her fingers closed round the edge of it
      if (rider && rider.character && rider.character.setHand) rider.character.setHand('R', curls);
      ctx.sound('grab', { pos: V(out.x, 1, out.z), volume: 0.5 });
      face(rider, 'cry');
      const pleading = ctx.say('N4-28');
      // he lets go of the chair and comes round the side of it, where you can see what he does
      if (gideon) {
        await ctx.sleep(0.8);
        if (!procAbort) {
          if (chair) gideon.detachProp();
          // (always at the right of whoever has her hand, so that his own hand comes in from there and hides nothing)
          const beside = { x: c.x + f * HANDS.his.at[0], z: c.z - f * HANDS.his.at[1] }, yaw = f < 0 ? N : S;
          await ctx.walk(gideon, beside, { speed: 1.2, arriveYaw: yaw, timeout: 2.8 });
          // exactly there, square to the two hands: his walk stops short of the chair and of you by up to 15 cm, which put
          // his head out of the picture and his sleeve across it
          if (!procAbort) {
            gideon.stoop = 0.3;
            await settle(beside, yaw, 0.4);
          }
        }
      }
      await pleading;
      if (gideon && !procAbort) {
        // …and bends down to it, one finger at a time; she has seen what he is going to do
        face(rider, 'terror');
        gideon.stoop = 0.3;
        gideon.lookAt(took.mine ? palm('L').clone() : out.clone());
        act(gideon, 'unpick_fingers', 'work_bent', { fade: 0.4 });
        const fill = key(ctx, 'n4_gideon', { pos: V(c.x + f * 1.0, 1.5, c.z - f * 0.45), color: 0xc9d2c4, intensity: 0.2, distance: 2.6, fade: 0.5 });      // from beside your head: his coat is cloth, not a black hole
        // his finger and thumb go to the end of each of hers in turn, and lift it: the little one first
        let which = 'pi';
        const sd = HANDS.his.side;
        const gt = V(0, 0, 0), gf = V(0, 0, 0), gp = V(0, 0, 0), gw = V(0, 0, 0);
        const hisTurn = () => ({ fingers: dir(HANDS.his.fingers, gf), palm: dir(HANDS.his.palm, gp) });
        const pinch = () => pinchAt(gideon, sd, fingertip(rider, 'R', which, gt) || gt.copy(held()), hisTurn(), gw);
        const g2h = handTo(gideon, sd, pinch, { seconds: 0.6, elbow: HANDS.his.elbow, turn: hisTurn });
        const fingers = (async () => { for (let i = 0; i < 4; i++) {
          which = ['pi', 'ri', 'mi', 'in'][i];
          await ctx.sleep(0.45);
          const n = (3 - i) * 2, a0 = curls[n], b0 = curls[n + 1];
          over(ctx, 0.28, (k) => { curls[n] = a0 + (HANDS.open[0] - a0) * k; curls[n + 1] = b0 + (HANDS.open[1] - b0) * k; });
          await ctx.sleep(0.3);
          if (!procAbort) { sound(ctx, ['fingers_unpick', 'cloth'], { pos: V(out.x, 1, out.z), volume: 0.55 }); if (took.mine) p.cameraKick(-0.006, 0.3); } } })();
        await ctx.say('N4-48');
        await ctx.wait(fingers, 1.5);
        face(rider, 'cry');                                          // the last one goes, and so does she
        g2h.off(0.4);
        fill.off(1.2);
        gideon.stoop = 0;
      }
      if (took.mine) {
        release(); finish1();
        narrow(ctx, 0);
        p.hands.pose('L', 'reach', 1.2);
        p.hands.tremble(0);
        p.speedMul = 1; p.canRun = true;
        try { ctx.audio.duck(0, 0.6); } catch (e) { /* no audio */ }
      }
      if (rider && rider.character && rider.character.setHand) rider.character.setHand('R', null);
      if (gideon && !procAbort) {                                    // back behind her, and his hands on the handles again
        if (arm) arm.off(0.5);
        gideon.setAnim('idle', { fade: 0.3 });
        const behind = { x: c.x - f * 0.95, z: 13.45 };
        await ctx.walk(gideon, behind, { speed: 1.25, arriveYaw: f < 0 ? W : E, timeout: 4 });
        if (!procAbort) { gideon.teleport(behind, f < 0 ? W : E); if (chair) gideon.attachProp(chair, { offset: { x: 0, z: -0.92 }, sound: 'wheel_loaded' }); }
      }
    }
    if (procAbort) { if (arm) arm.off(0.1); if (light) light.off(0.1); return; }
    if (gideon) { gideon.stoop = 0; gideon.setAnim('push', { fade: 0.4 }); gideon.lookAt('player'); }
    if (arm) arm.off(took.ok ? 0.5 : 1.6);
    if (light) light.off(1.2);
    if (took.ok) await ctx.say('N4-29');
    else ctx.say(['N4-28', 'N4-29'], { wait: false });               // called down the hall after you, wherever you got to
  };
  /** The view stays on somebody's face while they move (returns the letting go). */
  const trackHead = (who, k, dy = -0.03) => {
    const at = V(0, 0, 0);
    const upd = () => { if (who) at.copy(headOf(who, dy)); };
    upd();
    const t = ctx.every(0.03, upd);
    const r = holdView(ctx, at, k);
    return () => { t(); r(); };
  };
  ctx.onCleanup(() => { p.speedMul = 1; p.canRun = true; });
  const procession = (async () => {
    if (!gideon) { procDone = true; procOn = true; return; }
    const stopped = () => procAbort;
    await ctx.walk(gideon, { x: 31.5, z: 13.8 }, { anim: 'push', speed: 0.75, timeout: 9 });
    if (stopped()) return;
    if (rider && !ctx.skipping) { rider.lookAt('player'); }          // her head finds you and stays on you (spec H #11)
    ctx.say(['N4-26', 'N4-27'], { wait: false });
    // he stops under the one lit panel and turns the chair round, so that she can see who is coming
    // (from the station that is west; if you were already down by Bay C, he turns her to you all the same)
    await ctx.walk(gideon, { x: 38.4, z: 13.5 }, { anim: 'push', speed: 1.0, timeout: 14 });
    if (stopped()) return;
    gideon.hum(false);
    {
      const q = people(ctx).filter((pl) => pl && pl.pos).sort((a, b) => distTo(a, 38.2, 13.5) - distTo(b, 38.2, 13.5))[0];
      east = !!q && q.pos.x > 39.2;
    }
    const push = { x: 38.2 + (east ? -0.95 : 0.95), z: 13.45 };
    makeRoom([[38.2, 13.45, 0.95], [push.x, push.z, 0.75]]);
    await ctx.walk(gideon, push, { anim: 'push', speed: 0.6, arriveYaw: east ? E : W, timeout: 5 });
    if (stopped()) return;
    if (!ctx.skipping) { await settle(push, east ? E : W, 0.5); if (stopped()) return; }
    gideon.lookAt('player');
    if (!ctx.skipping) await theGoodbye();
    if (stopped()) return;
    procOn = true;
    gideon.lookAt(null);
    gideon.hum(true);
    ctx.light('P8', true, { intensity: 0.75, flicker: 0.4 });
    await ctx.walk(gideon, { x: 46.9, z: 13.5 }, { anim: 'push', speed: 0.9, arriveYaw: E, timeout: 30 });
    if (stopped()) return;
    if (rider) rider.lookAt(null);                                   // snaps forward at the door
    ctx.light('P8', false);                                           // and the hall is dark from end to end
    gideon.hum(false);
    ctx.sound('reader_ok', { pos: V(47.9, 1.2, 12.75), volume: 0.8 });
    { const r = ctx.api('reader_d_9_outer'); if (r) { r.setLed && r.setLed('green'); r.setText && r.setText('PORTER KEY \u2014 OK'); } }
    await ctx.sleep(0.5);
    if (stopped()) return;
    ctx.door('d_9_outer', { locked: false, open: true, by: 'gideon' });
    // the doors stand open behind him while he wheels her through: whoever follows him in has gone in there
    // (F2, the early ending — the same as holding "Dont." on the inner door; never a room to be shut inside)
    const followedIn = ctx.every(0.1, () => {
      // (well past the threshold: a step onto the door's sill while looking is not "going in")
      if (procAbort || ctx.skipping || !anyone(ctx, (pl) => (pl.room === 'room9_lobby' && pl.pos.x > 48.6) || pl.room === 'side_room_9')) return;
      followedIn();
      procAbort = true;
      ctx.scares?.(false);
      ctx.flag('enteredRoom9Early', true);
      ctx.ending('early', { variant: 4, night: 4 });
    });
    ctx.onCleanup(followedIn);
    await ctx.sleep(0.4);
    await ctx.walk(gideon, { x: 49.3, z: 13.5 }, { anim: 'push', speed: 0.8, arriveYaw: E, timeout: 8 });
    if (stopped()) return;
    ctx.door('d_9_inner', { open: true, by: 'gideon' });
    ctx.light('R9_in_use', true);
    spill.to(1, 1.0);
    await ctx.sleep(0.5);
    await ctx.walk(gideon, { x: 53.4, z: 13.6 }, { anim: 'push', speed: 0.8, arriveYaw: E, timeout: 10 });
    spill.to(0, 0.6);
    if (stopped()) return;
    procDone = true;
    ctx.door('d_9_inner', { open: false, by: 'gideon' });
    ctx.sound('door_close', { pos: V(51, 1.2, 13.5), volume: 0.8 });
    music.stop(0);                                                   // cut dead, in the middle of a note
    for (const i of [1, 2]) ctx.light('P' + i, true, { intensity: 0.45 });
    for (let i = 3; i <= 7; i++) ctx.after(1.2 + 0.5 * i, () => { if (!relighting) ctx.light('P' + i, true, { flicker: i === 7 ? 0.5 : 0 }); });
    // inside: the chair by the bed, Gideon at his work (the early ending finds them like this)
    gideon.detachProp();
    if (chair) ctx.place(chair, 55.6, 0, 14.4, -2.4);
    gideon.teleport('r9_gideon_work', S);
    // the outer door is left ajar for 75 s (spec E4-13; early entry possible)
    { const r = ctx.api('reader_d_9_outer'); if (r) { r.setLed && r.setLed('red'); r.setText && r.setText('IN USE'); } }
    // nobody is left standing on the sill when the door swings to: a player there steps back into the hall
    await ctx.until(() => procAbort || !anyone(ctx, (pl) => pl.room === 'room9_lobby'), 6);
    if (procAbort) return;
    if (p.room === 'room9_lobby' && !ctx.skipping) p.teleport({ x: 47.3, z: Math.min(13.9, Math.max(13.1, p.pos.z)) }, p.yaw);
    r9close = R.room9Window({
      ajar: 0.12,
      onInner: (c) => { c.scares?.(false); c.flag('enteredRoom9Early', true); c.ending('early', { variant: 4, night: 4 }); },
    });
    ctx.after(75, () => r9close());
    ctx.after(1.5, followedIn);                                      // the door has swung to its 12 % by now
  })();

  /* ------------------------------------------------------------------ E4-15: Dani reaches you */
  ctx.mark('n4:dani', { at: { x: 9.6, z: 13.5, yaw: E } });
  await ctx.until(() => procOn, 75);
  await ctx.until(() => procDone || anyone(ctx, (pl) => distTo(pl, R9_DOOR.x, R9_DOOR.z) < 4), 16);
  if (dani) {
    await ctx.wait(daniSettled, 3);
    dani.autoLook = true;
    dani.solid = true;
    if (dani.character && dani.character.anim === 'sit') dani.setAnim('idle');
    if (p.seated && !ctx.skipping) { dani.lookAt('player'); }
    else await approach(ctx, dani, 2.0, 16);
  }
  if (anyone(ctx, (pl) => pl.pos.x > 30)) await ctx.say('N4-30');
  await ctx.say(['N4-31', 'N4-32']);
  // she walks east into the dark and turns into the service lobby — and through Room 9's back door
  let daniGone = false;
  if (dani) {
    (async () => {
      await ctx.walk(dani, { x: 47.2, z: 17.0 }, { speed: 1.5, timeout: 40 });
      await ctx.walk(dani, { x: 50.0, z: 16.5 }, { speed: 1.2, arriveYaw: E, timeout: 6 });
      ctx.door('d_9_back', { open: true, by: 'dani' });
      await ctx.walk(dani, { x: 52.3, z: 16.5 }, { speed: 1.2, timeout: 5 });
      ctx.door('d_9_back', { open: false, by: 'dani' });
      dani.setVisible(false);
      daniGone = true;
    })();
  } else daniGone = true;
  await ctx.until(() => daniGone || (dani && !p.canSee(V(dani.pos.x, 1.4, dani.pos.z), 50)), 30);

  /* ------------------------------------------------------------------ E4-16 / E4-17: bell 9; ring Dani */
  if (ctx.skipping) settleProcession();
  ctx.mark('n4:ring', { at: 'stFront' });
  if (dani && !daniGone) { dani.stop(); dani.teleport({ x: 52.3, z: 16.5 }, E); dani.setVisible(false); daniGone = true; }
  if (panel && panel.setLamp) panel.setLamp(9, true);
  const bell = ctx.loop('call_buzz', { at: ['call_panel'], volume: 0.75 });
  // it does not blink like a fault: it comes and goes like somebody pressing, and letting go, and pressing
  let bellVol = 0.75, pressing = true;
  const PRESS = [1.1, 0.35, 0.25, 0.2, 0.6, 0.5, 0.18, 0.16, 0.22, 0.9, 1.6, 0.3];
  const bellPulse = (async () => {
    if (ctx.skipping) return;
    for (let i = 0; pressing; i++) {
      const on = i % 2 === 0;
      if (panel && panel.setLamp) panel.setLamp(9, on);
      bell.setVolume(on ? bellVol : 0.0001, 0.03);
      await ctx.sleep(PRESS[i % PRESS.length]);
    }
  })();
  ctx.objective(OBJ.ringDani, phoneAt);
  await ctx.tap({ id: 'phone_ring_dani', at: phoneAt, prompt: PROMPTS.ringDani, y: 1.0, radius: 2.3 });
  ctx.sound('phone_pickup', { at: phoneAt });
  ctx.objective(null);
  if (phone && phone.handset && phone.setHandset) {
    receiver = phone.handset.clone(true);
    phone.setHandset(false);
    ctx.hold(receiver);
  }
  tether();
  bellVol = 0.3;
  const ringback = ctx.loop('ringback', { volume: 0.55 });
  await ctx.sleep(1.2);
  const mobile = ctx.loop('ringtone_mobile', { pos: RINGTONE_AT, muffled: true, volume: 2 });
  ctx.dread(0.7);
  await ctx.sleep(3.3);
  mobile.stop(0.02);                                             // cut off as she answers
  ringback.stop(0.02);
  ctx.sound('click', { volume: 0.4 });
  await ctx.say(['N4-33', 'N4-34', 'N4-35']);
  ctx.sound('phone_pickup', { at: phoneAt, volume: 0.7 });
  ctx.hold(null);
  if (receiver) { receiver.removeFromParent(); receiver = null; }
  if (phone && phone.setHandset) phone.setHandset(true);
  untether();
  bellVol = 0.75;
  await ctx.say('N4-36');

  /* ------------------------------------------------------------------ E4-18: cancel the bell */
  const panelAt = ['call_panel'];
  ctx.objective(OBJ.cancelBell, panelAt);
  await ctx.tap({ id: 'cancel_bell_9', at: panelAt, prompt: PROMPTS.cancelHold, hold: 1.2, y: 1.4, radius: 2.3 });
  pressing = false;
  bell.setVolume(0.0001, 0.02);
  if (panel && panel.setLamp) panel.setLamp(9, false);
  ctx.sound('click', { at: panelAt, volume: 0.7 });
  ctx.objective(null);
  ctx.clock('03:20');
  // two seconds of nothing. Then once more, hardly at all, and it goes out by itself.
  ctx.after(2.0, () => {
    if (relighting || ctx.skipping) return;
    if (panel && panel.setLamp) panel.setLamp(9, true);
    bell.setVolume(0.16, 0.25);
    ctx.after(1.1, () => { bell.setVolume(0.0001, 0.5); if (panel && panel.setLamp) panel.setLamp(9, false); ctx.after(0.8, () => bell.stop(0.1)); });
  });

  /* ------------------------------------------------------------------ E4-19: the relight */
  ctx.mark('n4:wait', { at: 'stFront' });
  ctx.lamp('staff', 'amber');
  await ctx.until(() => anyone(ctx, (pl) => pl.room === 'staff_room'), 7);
  ctx.lamp('staff', 'off');
  relighting = true;
  ctx.mark('n4:relight', { at: { x: 5.2, z: 14.4, yaw: E } });
  ctx.clock('03:40');
  if (panel && panel.setLamp) panel.setLamp(9, false);
  bell.stop(0.05);
  if (dani) { dani.stop(); dani.setVisible(false); dani.teleport({ x: 52.3, z: 16.5 }, E); }
  r9close();
  // thunder; every light on the ward dies for four seconds
  ctx.sound('thunder', { volume: 1 });
  ctx.dread(0.8);
  const lvl = ctx.level;
  ctx.light('R9_in_use', false, { instant: true });
  if (lvl && lvl.blackout) { lvl.blackout(true, { instant: true }); ctx.onCleanup(() => { try { lvl.blackout(false, { instant: true }); } catch (e) { /* level gone */ } }); }
  ctx.sound('light_pop', { volume: 0.5 });
  ctx.door('d_staff', { open: true, locked: false });               // when the lights come back, the staff door stands open
  // in the dark: Gideon, mid-hall, with the empty chair and her coat folded on the seat
  const g2 = ctx.spawn('gideon', null, { x: 22, z: 13.5 });
  const chair2 = ctx.prop('wheelchair', { at: { x: 21.1, z: 13.5 }, id: 'n4_chair_empty' });
  const coat2 = chair2 ? ctx.prop('red_coat', { at: { x: 21.1, z: 13.5 }, y: 0.5, opts: { pose: 'folded' } }) : null;
  if (coat2 && chair2) { chair2.add(coat2); coat2.position.set(0, 0.5, 0.02); coat2.rotation.set(0, 0, 0); }
  if (g2) {
    g2.teleport({ x: 22, z: 13.5 }, W);
    g2.autoLook = false;
    g2.hum(false);
    if (chair2) g2.attachProp(chair2, { offset: { x: 0, z: -0.92 }, sound: 'wheel_empty' });
    g2.setAnim('still', { fade: 0 });
  }
  if (chair) ctx.removeProp(chair);
  if (rider) { unride(); ctx.despawn('aggie'); }
  if (lap) ctx.removeProp(lap);
  if (gideon && g2 !== gideon) { /* the same actor id: the spawn above replaced him */ }
  await ctx.sleep(4);
  // the hall panels relight one at a time from the west, 0.4 s apart; when P4 lights he is standing there
  for (let i = 1; i <= 7; i++) {
    ctx.light('P' + i, true, { instant: true });
    ctx.sound('light_tick', { pos: V(6 + 4 * i, 2.7, 13.5), volume: 0.6 });
    if (i === 4) ctx.dread(0.9);
    await ctx.sleep(0.4);
  }
  // the staff room comes back last, weak and unsteady (dark enough to hide in, light enough to see him through the slats)
  ctx.light('SR1', true, { instant: true, intensity: 0.75, flicker: 0.25 });
  if (lvl && lvl.blackout) lvl.blackout(false);
  ctx.lights.setHall(3, 7);
  ctx.light('R9_in_use', false, { instant: true });
  // locker 6: "Hide"
  const lockerAt = ['locker_6', 'locker6'];
  const locker = ctx.api('locker_6');
  // the locker door is solid sheet steel (its vents are pressed, not cut): while Casey is inside, the HUD slats are
  // the door, so this client stops drawing the real one (the other player still sees it shut)
  const lockerDoor = locker && locker.door;
  if (lockerDoor) {
    ctx.on('hide', (e) => { if (e && e.spot && e.spot.id === 'locker6') lockerDoor.visible = !e.hidden; });
    ctx.onCleanup(() => { lockerDoor.visible = true; });
  }
  // through the louvres the visit has to read: while Casey is in the locker the relit panel steadies a little (still
  // dim), so his apron, the chair and the hand at the mug show in the gaps
  let relit = true;
  ctx.on('hide', (e) => {
    if (!relit || !e || !e.spot || !/^locker[3-6]$/.test(e.spot.id)) return;
    ctx.light('SR1', true, e.hidden ? { intensity: 1.3, flicker: 0.08 } : { intensity: 0.75, flicker: 0.25 });
  });
  // (the eye is turned a little west so the mug, the table and the door are all inside the look limit)
  // (and a little down: the table top, the mug and his hands sit in the clear middle band of the louvres)
  const hideSpot = { id: 'locker6', pos: V(7.2, 0, 16.52), yaw: N + 0.15, pitch: -0.13, eyeY: 1.58, slats: true, hides: true, canExit: true, exitPrompt: PROMPTS.comeOut, lookLimit: { yaw: 0.5, pitch: 0.3 }, exitTo: V(7.15, 0, 15.7), takenR: 0.3 };
  const hideTap = ctx.tap({
    id: 'hide_locker6', at: lockerAt, prompt: PROMPTS.hide, y: 1.2, radius: 2.0, priority: 4, once: false,
    enabled: () => !p.seated && !p.hidden,
    onUse: () => {
      if (p.hideTaken && p.hideTaken(hideSpot.pos, 0.3)) return;
      if (locker && locker.setOpen) { locker.setOpen(1); ctx.after(0.6, () => locker.setOpen(0)); }
      ctx.sound('locker_open', { at: lockerAt, volume: 0.6 });
      if (p.enterHide) p.enterHide(hideSpot);
    },
  });
  // co-op (CONTRACT5 "Hiding"): one person per locker. Locker 6 is Casey's; with others on the shift, the next lockers
  // along the row (5, 4, 3 — 0.45 m apart, so "taken" is judged within 0.3 m) open too, one each, so the whole ward
  // can be in the lockers when he comes in. Solo: locker 6 alone, exactly as before.
  if (hideTap && hideTap.handle) { hideTap.handle.hideAt = { x: hideSpot.pos.x, z: hideSpot.pos.z }; hideTap.handle.hideR = 0.3; }
  if (ctx.duo) {
    for (const n of [5, 4, 3].slice(0, Math.max(1, (ctx.size | 0) - 1))) {
      const lk = ctx.api('locker_' + n);
      const lp = ctx.propGroup('locker_' + n);
      if (!lp) continue;
      const dx = (n - 6) * 0.45;
      const spot = { ...hideSpot, id: 'locker' + n, pos: V(7.2 + dx, 0, 16.52), exitTo: V(7.15 + dx, 0, 15.7) };
      const at = ['locker_' + n];
      const t = ctx.tap({
        id: 'hide_locker' + n, at, prompt: PROMPTS.hide, y: 1.2, radius: 2.0, priority: 4, once: false,
        enabled: () => !p.seated && !p.hidden,
        onUse: () => {
          if (p.hideTaken && p.hideTaken(spot.pos, 0.3)) return;
          if (lk && lk.setOpen) { lk.setOpen(1); ctx.after(0.6, () => lk.setOpen(0)); }
          ctx.sound('locker_open', { at, volume: 0.6 });
          if (p.enterHide) p.enterHide(spot);
        },
      });
      if (t && t.handle) { t.handle.hideAt = { x: spot.pos.x, z: spot.pos.z }; t.handle.hideR = 0.3; }
      // (its door is sheet steel too: this client stops drawing it while Casey is inside, as for locker 6)
      const door = lk && lk.door;
      if (door) {
        ctx.on('hide', (e) => { if (e && e.spot && e.spot.id === spot.id) door.visible = !e.hidden; });
        ctx.onCleanup(() => { door.visible = true; });
      }
    }
  }
  await ctx.sleep(Math.max(0, 4 - 3 * 0.4));                        // he stands four seconds from the moment P4 lit
  if (g2) {
    g2.setAnim('idle', { fade: 0.6 });
    await ctx.walk(g2, { x: 9.4, z: 13.5 }, { anim: 'push', speed: 0.85, timeout: 34 });
    await ctx.walk(g2, { x: 7.35, z: 13.6 }, { anim: 'push', speed: 0.7, arriveYaw: W, timeout: 8 });
    g2.detachProp();
    if (chair2) ctx.place(chair2, 6.45, 0, 14.35, W + 0.35);
    const hidden = everyone(ctx, (pl) => pl.hidden);
    // S10: the second mint. It is left where you will find it, or it is given to you.
    const mintTap = (x, y, z) => {
      const mint = ctx.prop('mint', { at: { x, z }, y, rot: 0.3 });
      ctx.flag('mints', Math.max(2, ctx.flag('mints') || 1));
      if (mint) {
        ctx.tap({
          id: 'take_mint_n4', at: V(x, y + 0.06, z), prompt: PROMPTS.take, priority: 2, radius: 2.0, angle: 0.45,
          onUse: () => { ctx.removeProp(mint); ctx.item('mint', true, 2); ctx.sound('wrapper'); },
        });
      }
    };
    if (hidden) {
      // which locker: the one nearest the door that has somebody in it (every machine sees the same row)
      const inThere = people(ctx).filter((pl) => pl && pl.pos).sort((a, b) => b.pos.x - a.pos.x)[0];
      const lx = Math.min(7.2, Math.max(5.6, inThere ? inThere.pos.x : 7.2));
      const mineLocker = p.hidden && Math.abs(p.pos.x - lx) < 0.25;
      g2.hum(false);
      try { ctx.audio.duck(1, 1.2); } catch (e) { /* no audio */ }                     // the room stops with him
      await ctx.sleep(1.4);
      g2.lookAt(V(MUG_AT.x, 0.75, MUG_AT.z));
      await ctx.sleep(1.1);
      g2.lookAt(null);
      await ctx.walk(g2, { x: lx - 0.06, z: 15.62 }, { speed: 0.7, arriveYaw: S, timeout: 7 });
      // his face, level with one slat. He is not looking at you. He is reading the note on your door.
      const faceLight = mineLocker ? key(ctx, 'n4_slats', { actor: g2, offset: { x: -0.55, y: 1.45, z: 0.35 }, color: 0xdfe8dc, intensity: 0.4, distance: 1.8, fade: 0.8 }) : null;
      face(g2, 'warm', 0.5);
      g2.lookAt(V(lx + 0.05, 1.5, 16.1));
      ctx.dread(0.95);
      await ctx.sleep(1.5);
      const hand = handTo(g2, 'R', V(lx + 0.05, 1.5, 16.05), { seconds: 0.5 });
      ctx.sound('paper', { pos: V(lx, 1.5, 16.05), volume: 0.8 });                      // he puts it straight
      await ctx.sleep(1.5);
      if (mineLocker) g2.lookAt('player');
      await ctx.sleep(0.9);
      hand.to(V(lx, 1.42, 16.08));
      sound(ctx, ['mint_drop', 'wrapper'], { pos: V(lx, 0.6, 16.4), volume: 0.8 });     // through the slats, on to your shoe
      if (mineLocker) { p.cameraKick(-0.02, 0.5); }
      mintTap(lx, 0.02, 15.95);
      await ctx.sleep(1.1);
      hand.off(0.5);
      g2.lookAt(null);
      if (faceLight) faceLight.off(0.8);
      await ctx.walk(g2, { x: 7.6, z: 13.5 }, { speed: 0.8, arriveYaw: E, timeout: 8 });
      await ctx.sleep(0.9);
      await ctx.say('N4-38');                                       // at the door, without turning
      try { ctx.audio.duck(0, 2.5); } catch (e) { /* no audio */ }
    } else {
      g2.lookAt('player');
      // (co-op: he goes to each player on that player's own screen; the talk begins on all of them after the same five seconds)
      if (ctx.duo && !ctx.skipping) await Promise.all([approach(ctx, g2, 1.5, 5), ctx.sleep(5)]); else await approach(ctx, g2, 1.5, 8);
      if (!ctx.skipping) ctx.wait(g2.face('player', 0.5), 1.5);
      await ctx.say('N4-37');
      const hand = handTo(g2, 'R', V(MUG_AT.x - 0.14, 0.85, MUG_AT.z + 0.04), { seconds: 0.5 });
      g2.lookAt(V(MUG_AT.x, 0.75, MUG_AT.z));
      await ctx.sleep(0.9);
      ctx.sound('wrapper', { pos: V(MUG_AT.x, 0.8, MUG_AT.z), volume: 0.5 });
      mintTap(MUG_AT.x - 0.14, 0.745, MUG_AT.z + 0.04);
      hand.off(0.4);
      g2.lookAt(null);
    }
    ctx.onCleanup(() => { try { ctx.audio.duck(0, 0.2); } catch (e) { /* no audio */ } });
    // he leaves by the west link
    (async () => {
      await ctx.walk(g2, 'wl_s', { speed: 1.0, timeout: 30 });
      await walkOff(ctx, g2);
    })();
    await ctx.sleep(8);
  } else await ctx.sleep(12);

  /* ------------------------------------------------------------------ E4-21: Dani comes in from the hall */
  ctx.mark('n4:goodnight', { at: { x: 5.2, z: 14.4, yaw: E } });
  if (dani) {
    // round a corner of the hall, if somebody sees the usual place: the picture of a dance may look out of the door
    const inView = ([x, z]) => ctx.players.some((q) => q.canSee && q.canSee(V(x, 1.2, z), 40));
    const [x, z] = [[12.4, 13.4], [12.3, 10.0], [9.6, 10.6], [17.8, 13.1]].find((s) => !inView(s)) || [17.8, 13.1];
    dani.teleport({ x, z }, W);
    dani.setVisible(true);
    dani.autoLook = true;
    dani.solid = true;
    await daniTo(ctx, SPOTS.daniStaffDoor, { speed: 1.5, timeout: 10 });
  }
  ctx.sound('switch', { pos: V(7.8, 1.3, 14.2), volume: 0.7 });
  relit = false;
  ctx.light('SR1', true, { intensity: 1, flicker: 0 });
  // if Casey is still in the locker she waits a little for them to come out
  await ctx.until(() => everyone(ctx, (pl) => !pl.hidden), 12);
  await ctx.say(['N4-39', 'N4-40', 'N4-41', 'N4-42']);

  /* ------------------------------------------------------------------ E4-22: lights to day */
  await ctx.fade(1, 1.4);
  ctx.unseat();
  ctx.clock('06:50');
  morning = true;
  await R.lightsToDay(async (c) => {
    if (chair2) c.removeProp(chair2);                              // the chair and her coat are gone
    if (coatOnChair) c.removeProp(coatOnChair);
    if (handbag) c.removeProp(handbag);
    { const b = c.api('bed6'); if (b && b.setState) b.setState('rumpled'); }
    { const m = c.api('monitor_bed6'); if (m && m.setState) m.setState('off'); }
    if (c.ward.oxygen) { c.ward.oxygen.stop(0.5); c.ward.oxygen = null; }
    { const o = c.api('oxygen_bed6'); if (o && o.setOn) o.setOn(false); }
    const top = lockerTop(c, 6);                                   // her glasses on their chain and the crossword, left behind
    if (top) {
      c.prop('glasses_chain', { at: { x: top.x - 0.1, z: top.z - 0.08 }, y: top.y, rot: 0.9 });
      c.prop('crossword', { at: { x: top.x + 0.02, z: top.z + 0.1 }, y: top.y, rot: -0.3 });
    }
    { const k = c.api('kettle'); if (k && k.setOn) k.setOn(false); }
    c.door('d_staff', { open: true, instant: true });
    if (dani) { dani.stop(); dani.teleport({ x: 9.6, z: 8.2 }, 2.2); dani.setAnim('idle'); dani.lookAt('player'); }
    p.teleport({ x: 9.0, z: 8.9 }, N);
    await c.sleep(0.8);
    c.fade(0, 1.8);
  }, {
    after: (c) => { c.say('N4-43', { wait: false }); },
  });

  /* ------------------------------------------------------------------ E4-23: clock out, go home */
  await R.clockOut({
    before: (c) => { if (dani) daniTo(c, { x: 11.6, z: 13.0 }); },
    lines: ['N4-44', 'N4-45', 'N4-46'],
  });
  ctx.flag('night4', true);
  ctx.flag('mints', Math.max(2, ctx.flag('mints') || 1));
  await R.goHome({
    // the last picture: somebody steps in behind her, and puts a hand on her shoulder; now both of them look at you
    onShut: async (c, { dani: d }) => {
      if (!d) return;
      d.setAnim('still', { fade: 0.5 });
      d.lookAt('player');
      face(d, 'neutral', 1, 0.3);
      await c.sleep(0.7);
      const g = c.spawn('gideon', null, { x: 10.6, z: 20.6 });
      if (!g) return;
      g.autoLook = false; g.solid = false; g.hum(false);
      g.teleport({ x: 10.6, z: 20.6 }, W);
      g.lookAt('player');
      await c.walk(g, { x: 9.18, z: 20.32 }, { speed: 0.95, arriveYaw: W, keepLook: true, timeout: 3 });
      act(g, 'hand_on_shoulder', 'still', { fade: 0.3 });
      handTo(g, 'R', V(8.86, 1.4, 19.93), { seconds: 0.5 });
      sound(c, ['sleeve', 'cloth'], { pos: V(8.8, 1.4, 20), volume: 0.4 });
      face(d, 'sad', 0.8, 0.8); face(g, 'smile', 0.6, 0.8);
    },
    hold: 2.4,
  });
}
