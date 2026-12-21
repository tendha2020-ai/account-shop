// nights/night5.js — FRIDAY, up to the walk to Room 9 (design spec D "NIGHT 5", E5-01..07, lines N5-01..15; peak 10).
// One patient, no jobs, a mint for the road. Gideon stands exactly where he stood on Monday; Mr. Okoro grabs your
// wrist and writes GO HOME; Aggie's bed is stripped and her glasses go in the drawer with the others; the fridge
// counts eight and the tray has already gone; then the ward goes quiet and you find Dani in the staff room, without
// her cardigan, and she says "You first."
//
// THE HAND-OFF (CONTRACT4 "Night 5 hand-off"). After N5-15 this file imports ./night5_room.js and awaits
// room.walkIn(ctx); that module owns everything from the first step of the walk (marks n5:walk, n5:inside, n5:chase)
// and ends with ctx.ending('bed9', …). If the import fails, ctx.ending('bed9') is called straight away.
// What walkIn(ctx) is handed:
//   ctx.cast.dani        Dani, variant 'n5' (dark scrubs, hair down, arms still), standing in the staff room by the
//                        north window at about (4.2, 11.0), turned to face the player; autoLook on; no follow running.
//   the player           in the staff room (room 'staff_room'), free to move; holding nothing; items: badge, mint ×3, torch.
//   d_staff              unlocked (open or shut, as the player left it).
//   objective            "Go with Dani." (no waypoint), the staff-room call lamp off.
//   clock                02:50, gated so that it creeps toward 03:06 and holds there.
//   scares               closed (ctx.scares(false)) since "Find Dani." — the walk, the room and the chase are authored.
//   ctx.n5               { handoffAt: G.time, cardigan, mugs } (props in the staff room, night-scoped).
// Gideon has been despawned (he left after the mint); Mr. Okoro is in Bed 4 (alive: the room script takes him).

import { THREE, G } from '../core.js';
import * as TEXT from '../text.js';
import { BEDS } from '../leveldata.js';
import { BED_POSES } from '../cast.js';
import { vibrate } from '../input.js';
import { ritual, okoroWrites, lockerTop } from './common.js';

const { OBJ, PROMPTS } = TEXT;
const N = 0, W = Math.PI / 2, E = -Math.PI / 2, S = Math.PI;
const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** Where Dani waits in the staff room: by the north window, her back to the door until you come in. */
const DANI_WINDOW = { x: 4.2, z: 10.95, yaw: N };

/*
 * Mr. Okoro's own bed poses for tonight (cast.js BED_POSES is the table actor.setBedPose reads; these are added to
 * it once, and only if nobody has a pose of the same name). Arms are [flex, abduction, twist, elbow], right-hand
 * numbers; the left side is mirrored. His good hand is the right one (it holds the pad).
 */
const REST = [0.30, 0.16, 0.25, 0.62];
const N5_POSES = {
  n5_grab: { anim: 'lie', raise: 0.85, cover: 'lap', armR: [0.80, 1.40, 0.00, 0.15], armL: REST },     // the good hand shoots out sideways and holds on
  n5_cup: { anim: 'lie', raise: 1, cover: 'lap', armR: [1.00, 0.90, 0.40, 0.50], armL: REST },        // holds his hand out for the cup
  n5_drink: { anim: 'lie', raise: 1, cover: 'lap', armR: [1.10, 0.00, 1.20, 2.40], armL: REST },      // the cup at his mouth, eyes on you
};
for (const k in N5_POSES) if (!BED_POSES[k]) BED_POSES[k] = N5_POSES[k];

export async function run(ctx) {
  const R = ritual(ctx);
  const p = ctx.player;
  const n5 = ctx.n5 = { handoffAt: 0, cardigan: null, mugs: [] };

  ctx.gates(['20:50', '21:00', '21:40', '22:40', '00:40', '02:50', '03:06']);

  /* ------------------------------------------------------------------ the ward at 20:47 (spec D N5 "Changed") */
  const state = R.applyNightState();          // storm, P10–P6 dead / P5 flickers, Bays A + C dark, only Okoro, board row 6 wiped …
  const okoro = ctx.cast.okoro || null;

  // Aggie's things on her locker: the glasses on their chain and the crossword book (DOC-11 in the margin)
  const top6 = lockerTop(ctx, 6);
  const glasses = top6 ? ctx.prop('glasses_chain', { at: { x: top6.x - 0.1, z: top6.z + 0.04 }, y: top6.y, rot: 0.4 }) : null;
  const crossword = top6 ? ctx.prop('crossword', { at: { x: top6.x + 0.1, z: top6.z - 0.02 }, y: top6.y, rot: -0.2 }) : null;

  // the staff room: two empty mugs on the table, her cardigan over the back of her chair ("Staff room. I was hot.")
  n5.mugs.push(ctx.prop('mug', { at: { x: 4.55, z: 12.82 }, y: 0.74, rot: 0.7, opts: { empty: true } }));
  n5.mugs.push(ctx.prop('mug', { at: { x: 5.12, z: 13.12 }, y: 0.74, rot: 2.4, opts: { empty: true, color: 0x7f9aa6 } }));
  n5.cardigan = ctx.prop('cardigan', { at: { x: 4.8, z: 11.9 }, rot: S, opts: { pose: 'chair', h: 0.9 } });

  // the review folder on the treatment-room counter (DOC-18 + DOC-19, optional, one interaction off the path)
  const folder = ctx.prop('folder', { at: 'treat_counter', y: 0.9, rot: W + 0.15, opts: { label: 'REVIEW' } });
  const folderAt = folder ? ctx.pos(folder, 0.95) : ctx.pos('treat_counter', 0.95);
  if (folderAt) {
    ctx.tap({
      id: 'n5_read_folder', at: folderAt, prompt: PROMPTS.read, priority: 1, radius: 1.9, angle: 0.4, once: false,
      onUse: () => { ctx.doc(folderDoc()); },
    });
  }

  // Gideon at the station counter with the linen trolley, humming — exactly where he stood on Monday
  const gideon = ctx.spawn('gideon', null, 'gideon_station');
  const trolley = ctx.prop('linen_trolley', { at: 'gideon_trolley_station', id: 'gideon_trolley', rot: E });
  if (gideon) { gideon.hum(true); gideon.autoLook = false; }

  /* ------------------------------------------------------------------ E5-01: already at the porthole, no wave */
  const { dani } = await R.arrive({
    state: false, wave: false, variant: 'n5',
    lines: [(c) => c.near(c.cast.dani, 4.5, { timeout: 5 }), 'N5-01', 'N5-02', 'N5-03'],
  });
  if (dani) dani.autoLook = true;

  /* ------------------------------------------------------------------ E5-02: clock in (terminal N5) */
  await R.clockIn({});

  /* ------------------------------------------------------------------ E5-03: Gideon, a mint (× 3) */
  ctx.mark('n5:gideon', { at: 'kiosk' });
  await ctx.inZone('station_near', { timeout: 45 });
  ctx.scares?.(false);
  if (gideon) { gideon.hum(false); ctx.wait(gideon.face('player', 0.6), 2); gideon.lookAt('player'); }
  const mint = ctx.say('N5-04');
  if (gideon && !ctx.skipping) { await ctx.sleep(1.6); gideon.setAnim('reach', { fade: 0.4 }); }
  await mint;
  ctx.item('mint', true, 3); ctx.flag('mints', 3); ctx.sound('wrapper');
  if (gideon) { gideon.setAnim('idle', { fade: 0.5 }); gideon.lookAt(null); }
  gideonLeaves(ctx, gideon, trolley);
  ctx.scares?.(true);

  /* ------------------------------------------------------------------ handover: one patient, no jobs; the black lid */
  let cup = null;
  await R.handover({
    lines: [
      async (c) => {
        const line = c.say('N5-05');
        await c.sleep(c.skipping ? 0 : 3.2);         // "…Black lid's Mr. Okoro's." — she puts the cup in your hand
        cup = c.prop('cup_lidded', { at: { x: 11.2, z: 9.0 }, y: 1.0, opts: { lid: 'black' } });
        c.hold(cup); c.item('cup', true); c.sound('pickup');
        await line;
      },
      'N5-06', 'N5-07',
      (c) => {                                      // she goes to the mouth of the station and looks down the hall, not at you
        if (!dani) return;
        (async () => {
          await c.walk(dani, { x: 14.3, z: 12.6 }, { arriveYaw: E, timeout: 8 });
          dani.autoLook = false;
          dani.lookAt(V(47.9, 1.5, 13.5));
        })();
      },
    ],
  });

  /* ------------------------------------------------------------------ E5-04: Black lid: Bed 4 — obs, the wrist, GO HOME */
  ctx.mark('n5:blacklid', { at: 'h_b' });
  const monitorAt = ['monitor_bed4', 'bed4_monitor'];
  if (!cup) { cup = ctx.prop('cup_lidded', { at: { x: 11.2, z: 9.0 }, y: 1.0, opts: { lid: 'black' } }); ctx.hold(cup); }
  ctx.item('cup', true);
  ctx.objective(OBJ.blackLid(4), ctx.pos(monitorAt, 1.3));
  ctx.inRoom('bay_b', { timeout: 240 }).then((ok) => { if (ok) thunder(ctx, 0.85, 1.4); });    // lightning through the bay window
  await ctx.tap({ id: 'n5_obs_bed4', at: monitorAt, prompt: PROMPTS.takeObs, hold: 2, y: 1.25, radius: 2.6, lamp: 'bed4' });
  ctx.sound('beep', { at: monitorAt, volume: 0.6 });
  await wristGrab(ctx, okoro);
  { const ch = ctx.api('chart_bed4'); if (ch && ch.setSigned) ch.setSigned(true); }
  await okoroWrites(ctx, 'N5-08');
  if (okoro) { okoro.repose = false; okoro.setBedPose('n5_cup'); okoro.lookAt('player'); }      // he holds out his hand for it

  await R.blackLid(4, 'give', {
    cup,
    onGive: async (c) => {                          // he drinks it looking at you, then writes
      if (!okoro || c.skipping) return;
      const top = lockerTop(c, 4);
      if (cup) cup.visible = false;
      const inHand = c.prop('cup_lidded', { at: { x: BEDS[4].x, z: BEDS[4].z }, y: 0.8, opts: { lid: 'black' } });
      const sock = okoro.character && okoro.character.sockets && okoro.character.sockets.handR;
      if (inHand && sock) { inHand.removeFromParent(); inHand.position.set(0, -0.02, -0.03); inHand.rotation.set(Math.PI / 2, 0, 0); sock.add(inHand); }
      okoro.setBedPose('n5_drink');
      okoro.lookAt('player');
      await c.sleep(2.6);
      okoro.setBedPose('n5_cup');
      await c.sleep(0.5);
      c.removeProp(inHand);
      if (cup && top) { c.place(cup, top.x + 0.07, top.y, top.z - 0.05, 0); cup.visible = true; }
      c.sound('cup_down', { pos: top || undefined, volume: 0.6 });
      okoro.setBedPose('pad');
    },
  });
  await okoroWrites(ctx, 'N5-09');
  if (okoro) { okoro.repose = false; okoro.setBedPose('pad'); }
  ctx.clock('21:40');
  // the wheelchair outside Bay B is gone after the obs task — never seen going
  (async () => {
    const unseen = await ctx.until(() => !p.canSee(V(33.2, 0.7, 12.6), 40), 1800);
    if (unseen) ctx.wheelchair(null);                // (a player who stares at it the whole shift keeps it)
  })();

  /* ------------------------------------------------------------------ E5-05: Strip Bed 6; her things to the drawer */
  ctx.mark('n5:strip', { at: 'h_c' });
  const bedAt = ctx.pos(['bed6', 'bed6_side'], 0.85) || V(42, 0.85, 8.4);
  ctx.objective(OBJ.stripBed(6), bedAt);
  // Dani leaves the station while you are at the far end: she is in the staff room when you look for her
  const daniGoes = (async () => {
    if (!dani) return;
    await ctx.until(() => p.room === 'bay_c' || p.pos.x > 37, 90);
    dani.autoLook = true; dani.lookAt(null);
    await ctx.walk(dani, { x: 6.6, z: 13.4 }, { timeout: 30 });
    await ctx.walk(dani, DANI_WINDOW, { arriveYaw: N, timeout: 10 });
    dani.setAnim('still', { fade: 0.6 });
    dani.autoLook = false;
    ctx.door('d_staff', { open: false, by: 'dani' });
  })();
  await ctx.tap({ id: 'n5_strip_bed6', at: bedAt, prompt: PROMPTS.stripBed, hold: 3, y: 0.85, radius: 2.5, lamp: 'bed6' });
  ctx.sound('cloth', { pos: bedAt, volume: 0.9 });
  { const b = ctx.api('bed6'); if (b && b.setState) b.setState('stripped'); }
  { const cur = ctx.api('curtain_bed6'); if (cur && cur.rustle) cur.rustle(1); }
  // the bag goes in the far corner by the foot of the bed, and only once you are clear of that spot: never on top of you
  // (at 43.3, 9.6 it boxed a player standing on the wall side of the bed in against the bed and the wall)
  ctx.until(() => Math.hypot(p.pos.x - 43.3, p.pos.z - 11.4) > 1.4, 600).then((ok) => {
    if (ok !== false && !ctx.scope.cancelled) ctx.prop('linen_bags', { at: { x: 43.3, z: 11.4 }, rot: W, opts: { count: 1 } });
  }).catch(() => { /* night ended */ });

  ctx.mark('n5:things', { at: 'bed6_side' });
  const lockerAt = top6 ? V(top6.x, top6.y + 0.08, top6.z) : ctx.pos(['locker_bed6', 'bed6_locker'], 0.9);
  ctx.objective(OBJ.aggieThings, lockerAt);
  await ctx.tap({ id: 'n5_locker_bed6', at: lockerAt, prompt: PROMPTS.take, radius: 2.3 });
  ctx.sound('locker_open', { pos: lockerAt, volume: 0.6 });
  ctx.sound('pickup');
  if (glasses) ctx.hold(glasses);
  ctx.item('glasses', true);
  ctx.say('N5-10', { wait: false });
  // the crossword stays on the locker, open at the margin
  if (crossword && top6) {
    ctx.tap({ id: 'n5_read_crossword', at: V(top6.x + 0.1, top6.y + 0.05, top6.z - 0.02), prompt: PROMPTS.read, priority: 2, radius: 1.9, angle: 0.4, once: false, onUse: () => { ctx.doc('DOC-11'); } });
  }
  const drawerAt = ctx.pos(['drawer_unit', 'drawer'], 0.7) || V(12, 0.7, 12.0);
  drawerAt.y = 0.7;
  ctx.objective(OBJ.aggieThings, drawerAt);
  await ctx.tap({ id: 'n5_drawer', at: drawerAt, prompt: PROMPTS.putInDrawer, radius: 2.3 });
  const drawer = ctx.api('drawer_unit');
  if (drawer && drawer.setOpen) drawer.setOpen(1, 1);
  ctx.sound('drawer', { pos: drawerAt });
  ctx.hold(null);
  if (glasses) ctx.removeProp(glasses);
  ctx.item('glasses', false);
  if (drawer && drawer.setItems) drawer.setItems(1, [...(state.drawer || []), 'glasses_chain']);
  ctx.objective(null);
  await ctx.say('N5-11');
  if (drawer && drawer.setOpen) drawer.setOpen(1, 0);
  ctx.sound('drawer', { pos: drawerAt, volume: 0.6 });
  ctx.clock('22:40');

  /* ------------------------------------------------------------------ E5-06: the drug fridge counts eight; no tray */
  await R.drugFridge(8, {
    tray: false,
    onSigned: async (c) => { await c.say('N5-12'); },
  });
  ctx.clock('00:40');
  await ctx.wait(daniGoes, 1);

  /* ------------------------------------------------------------------ E5-07: Find Dani (the scare window closes here) */
  ctx.mark('n5:find', { at: 'h_treat' });
  ctx.scares?.(false);
  await ctx.sleep(1.2);
  await ctx.fade(1, 1.1);                            // the small hours go by
  ensureDaniInStaffRoom(ctx);
  ctx.clock('02:44');
  await ctx.sleep(0.7);
  ctx.fade(0, 1.4);
  thunder(ctx, 0.7, 2.2);
  ctx.objective(OBJ.findDani, ['staff_chair_player', 'staff']);
  ctx.lamp('staff', 'amber');
  ctx.door('d_staff', { locked: false });
  await ctx.inRoom('staff_room');

  ctx.mark('n5:staff', { at: 'staff_door_in' });
  ensureDaniInStaffRoom(ctx);
  ctx.lamp('staff', 'off');
  ctx.objective(null);
  ctx.clock('02:50');
  const d = ctx.cast.dani;
  if (d) {
    await ctx.sleep(0.8);                            // she has heard the door; a beat before she turns round
    d.setAnim('idle', { fade: 0.5 });
    d.autoLook = true;
    await ctx.wait(d.face('player', 0.9), 2);
    d.lookAt('player');
  }
  await ctx.say(['N5-13', 'N5-14', 'N5-15']);
  ctx.objective(OBJ.goWithDani, null);

  /* ------------------------------------------------------------------ the walk to Room 9: night5_room.js */
  n5.handoffAt = G.time;
  let room = null;
  try { room = await import('./night5_room.js'); } catch (err) {
    console.warn('[night5] night5_room.js could not be loaded; going straight to the ending', err);
    room = null;
  }
  if (ctx.scope.cancelled) return;
  if (!room || typeof room.walkIn !== 'function') { ctx.ending('bed9'); return; }
  try { await room.walkIn(ctx); } catch (err) {
    console.error('[night5] walkIn failed', err);
    if (!ctx.scope.cancelled) ctx.ending('bed9');
  }
}

/* ============================================================================================================
 * PIECES
 * ========================================================================================================== */

/** A flash of lightning and the roll after it (not while fast-forwarding). */
function thunder(ctx, intensity = 0.8, delay = 1.2) {
  if (ctx.skipping) return;
  try { ctx.audio && ctx.audio.thunder && ctx.audio.thunder({ intensity, delay }); } catch (e) { /* the weather is decoration */ }
}

/** The review folder as one document: DOC-18, then DOC-19 under its own heading. */
function folderDoc() {
  const a = TEXT.doc('DOC-18', 5), b = TEXT.doc('DOC-19', 5);
  if (!a) return 'DOC-18';
  const body = (x) => (Array.isArray(x.body) ? x.body : [String(x.body || '')]);
  return { id: 'DOC-18', title: a.title, style: a.style, body: b ? [...body(a), '', b.title, ...body(b)] : body(a) };
}

/** Wherever she got to, Dani is at the staff-room window now (fast-forward, a stuck walk, a skipTo). */
function ensureDaniInStaffRoom(ctx) {
  const d = ctx.cast.dani;
  if (!d) return;
  if (d.room === 'staff_room' && Math.hypot(d.pos.x - DANI_WINDOW.x, d.pos.z - DANI_WINDOW.z) < 1.2) return;
  const p = ctx.player;
  if (p.room === 'staff_room' && !ctx.skipping && p.canSee(V(d.pos.x, 1.2, d.pos.z), 30)) return;   // never jump in plain view
  d.stop();
  d.teleport({ x: DANI_WINDOW.x, z: DANI_WINDOW.z }, DANI_WINDOW.yaw);
  d.setAnim('still', { fade: 0 });
  d.autoLook = false;
  d.lookAt(null);
}

/**
 * Gideon leaves the way he did on Monday: the empty squeak east into the dark, a palm on Room 9's door, then out
 * through the service lobby; despawned once nobody can see him. Not awaited.
 */
async function gideonLeaves(ctx, gideon, trolley) {
  if (!gideon) return;
  const p = ctx.player;
  await ctx.walk(gideon, { x: 13.35, z: 13.4 }, { arriveYaw: E, speed: 0.9 });
  if (trolley) gideon.attachProp(trolley, { offset: { x: 0, z: -0.95 }, sound: 'wheel_empty' });
  gideon.hum(true);
  await ctx.walk(gideon, { x: 44.6, z: 14.2 }, { anim: 'push', speed: 1.1 });
  await ctx.walk(gideon, { x: 46.0, z: 14.2 }, { anim: 'push', speed: 1.0 });
  gideon.detachProp();
  gideon.hum(false);
  await ctx.walk(gideon, { x: 47.22, z: 13.4 }, { arriveYaw: E, speed: 0.9 });
  gideon.setAnim('reach', { fade: 0.5 });
  gideon.lookAt(V(47.9, 1.35, 13.4));
  await ctx.sleep(2.2);
  gideon.setAnim('idle', { fade: 0.5 });
  gideon.lookAt(null);
  await ctx.sleep(0.4);
  await ctx.walk(gideon, { x: 46.95, z: 13.25 }, { arriveYaw: S, speed: 0.9 });
  if (trolley) gideon.attachProp(trolley, { offset: { x: 0, z: -0.95 }, sound: 'wheel_empty' });
  gideon.hum(true);
  await ctx.walk(gideon, 'sl_s', { anim: 'push', speed: 1.1 });
  await ctx.until(() => !p.canSee(V(gideon.pos.x, 1.4, gideon.pos.z), 60), 25);
  ctx.despawn('gideon');                             // outside scripted beats he is not on the ward
  ctx.removeProp(trolley);
}

/**
 * E5-04: Mr. Okoro's good hand seizes the player's wrist for 3 s. The player is held (can look, cannot walk or
 * use anything), drawn to the bedside, and the view drops toward the bed (≈10°) for 0.4 s; heartbeat spike, a
 * buzz on phones, no stinger. Then he lets go.
 */
async function wristGrab(ctx, okoro) {
  const p = ctx.player;
  ctx.scares?.(false);
  if (!okoro || ctx.skipping) { ctx.scares?.(true); return; }
  const b = BEDS[4];
  okoro.repose = false;
  okoro.setBedPose('n5_grab');
  okoro.lookAt('player');
  ctx.sound('grab', { pos: V(b.x - 0.5, 0.9, b.z), volume: 0.9 });
  ctx.dread(0.9);
  if (G.isTouch && G.settings && G.settings.vibration !== false) { try { vibrate([40, 50, 90]); } catch (e) { /* no vibration */ } }

  // held: no walking, no using; the look stays the player's own after the first 0.4 s
  const was = { speedMul: p.speedMul, canRun: p.canRun, canInteract: p.canInteract };
  let released = false;
  const release = () => { if (released) return; released = true; p.speedMul = was.speedMul ?? 1; p.canRun = was.canRun ?? true; p.canInteract = was.canInteract ?? true; if (p.lookTrack) p.lookTrack(null); };
  ctx.onCleanup(release);
  p.speedMul = 0; p.canRun = false; p.canInteract = false;

  // drawn in to the bedside on his good (west) side, a short tug
  const want = { x: b.x - 1.28, z: THREE.MathUtils.clamp(p.pos.z, b.z - 0.7, b.z + 0.25) };
  const from = { x: p.pos.x, z: p.pos.z };
  const pull = Math.hypot(want.x - from.x, want.z - from.z);
  const free = !G.world || !G.world.circleFree || G.world.circleFree(want.x, want.z, 0.3);
  if (pull > 0.12 && pull < 2.4 && free) {
    let t = 0;
    await ctx.until(() => {
      t = Math.min(1, t + G.dt / 0.3);
      const k = t * t * (3 - 2 * t);
      p.pos.x = from.x + (want.x - from.x) * k; p.pos.z = from.z + (want.z - from.z) * k;
      if (p.vel) p.vel.set(0, 0, 0);
      return t >= 1;
    }, 1);
  }
  const hand = V(b.x - 0.62, 0.95, b.z + 0.05);
  const sock = okoro.character && okoro.character.sockets && okoro.character.sockets.handR;
  if (sock) { sock.updateWorldMatrix(true, false); sock.getWorldPosition(hand); }
  // the view drops to his hand and takes in his face: he is looking straight at you
  const head = V(b.x - 0.05, 1.15, b.z - 0.55);
  if (okoro.character && okoro.character.headWorldPos) okoro.character.headWorldPos(head);
  const aim = hand.clone().lerp(head, 0.45);
  if (p.lookAt) ctx.wait(p.lookAt(aim, 0.4), 1);
  if (p.cameraKick) ctx.after(0.05, () => ctx.wait(p.cameraKick(-0.06, 0.35), 1));
  if (p.lookTrack) ctx.after(0.45, () => { if (!released) p.lookTrack(aim, 0.35); });
  ctx.sound('heartbeat', { volume: 0.9 });
  await ctx.sleep(3);
  ctx.sound('cloth', { pos: hand, volume: 0.5 });
  okoro.setBedPose('pad');
  release();
  ctx.scares?.(true);
}
