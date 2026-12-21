// nights/night1.js — MONDAY. Almost nothing happens (design spec D, "NIGHT 1", events E1-01..19; peak intensity 2).
// Nearly a cosy job simulator: clock in, meet Dani, five sets of obs, the drug fridge, Edie's bell, tea at three,
// lights to day, go home. What Casey gets of the killer and THE ROOM tonight is a mint, a palm on a door 35 m
// away, a squeak with nobody under it, and a red dot in the staff-room door glass.

import { THREE, G } from '../core.js';
import * as TEXT from '../text.js';
import { ritual, SPOTS, daniTo, okoroWrites, lockerTop } from './common.js';

const { OBJ, PROMPTS, seq } = TEXT;
const N = 0, W = Math.PI / 2, E = -Math.PI / 2, S = Math.PI;
const V = (x, y, z) => new THREE.Vector3(x, y, z);

export async function run(ctx) {
  const R = ritual(ctx);
  const p = ctx.player;

  ctx.gates(['20:50', '21:00', '22:40', '23:40', '01:10', '01:20', '02:55', '03:00', '03:20', '06:50', '07:00', '07:02']);
  ctx.atClock('22:00', () => ctx.pa('PA-1', { wait: false }));                       // E1-07

  /* ------------------------------------------------------------------ the ward at 20:47 */
  const state = R.applyNightState();
  const { pym, edie, okoro, aggie } = ctx.cast;
  if (pym) pym.setBedPose('sit_up');

  { // Bed 8's locker: "Bare. Not even a carrier bag."
    const top = lockerTop(ctx, 8);
    if (top) {
      const at = new THREE.Vector3(top.x, top.y + 0.1, top.z);
      let opened = false;
      ctx.tap({
        id: 'look_bed8', at, prompt: TEXT.LOOKS.bed8Locker, priority: 1, radius: 1.7, angle: 0.3, once: false,
        enabled: () => !opened,
        onUse: () => {                                   // the door of it, opened and shut on nothing
          opened = true;
          ctx.sound('locker_open', { pos: at, volume: 0.7 });
          ctx.look(TEXT.LOOKS.bed8Locker, 2.6).then(() => { opened = false; });
        },
      });
    }
  }

  // Gideon at the station counter with the linen trolley, humming (the check-in tableau, and E1-03)
  const gideon = ctx.spawn('gideon', null, 'gideon_station');
  const trolley = ctx.prop('linen_trolley', { at: 'gideon_trolley_station', id: 'gideon_trolley', rot: E });
  if (gideon) { gideon.hum(true); gideon.autoLook = false; }

  /* ------------------------------------------------------------------ E1-01: you made it */
  const { dani } = await R.arrive({
    state: false,
    lines: ['N1-01', 'N1-02', 'N1-03', (c) => c.near(c.cast.dani, 3.4, { timeout: 4 }),
      // the temp badge changes hands as she starts to explain it: nobody has to stand and wait for the end of the line
      (c) => { c.item('badge', true); c.flag('badge', true); c.sound('pickup'); c.say('N1-04', { wait: false }); }],
  });

  /* ------------------------------------------------------------------ E1-02: clock in */
  // a returning player's Monday (legacy.js, "the ward remembers you"): one more dim line on the TIMEKEEPER, then
  // lamp 9, one buzz from the dark end and the ghost row on the board, the moment the terminal is closed
  await R.clockIn({
    terminal: G.legacy?.terminal?.(1) || null,
    after: (c) => { try { G.legacy?.night1(c); } catch (err) { console.warn('[legacy] night1', err); } },
    lines: ['N1-05', 'N1-06'],
  });

  /* ------------------------------------------------------------------ E1-03: Gideon, a mint */
  ctx.mark('gideon', { at: 'kiosk' });
  await ctx.inZone('station_near');
  if (gideon) { gideon.hum(false); ctx.wait(gideon.face('player', 0.6), 2); gideon.lookAt('player'); }
  await ctx.say('N1-07');
  if (gideon && !ctx.skipping) gideon.setAnim('reach', { fade: 0.4 });
  await ctx.say('N1-08');
  ctx.item('mint', true); ctx.flag('mints', 1); ctx.sound('wrapper');                 // S10: Casey got one first
  if (gideon) gideon.setAnim('idle', { fade: 0.5 });
  await ctx.say(['N1-09', 'N1-10']);
  ctx.say('N1-11', { wait: false });                   // said as he takes hold of the trolley: he is already leaving

  /* ------------------------------------------------------------------ E1-04: the trolley, the palm on the door */
  let ruleStarted = false;
  const gideonLeaves = (async () => {
    if (!gideon) return;
    gideon.lookAt(null);
    await ctx.walk(gideon, { x: 13.35, z: 13.4 }, { arriveYaw: E, speed: 0.9 });
    if (trolley) gideon.attachProp(trolley, { offset: { x: 0, z: -0.95 }, sound: 'wheel_empty' });   // the empty squeak, first time heard
    gideon.hum(true);
    await ctx.walk(gideon, { x: 44.6, z: 14.2 }, { anim: 'push', speed: 1.1 });
    await ctx.until(() => ruleStarted, 16);            // "See the door right at the end…" finds him there if you look
    await ctx.walk(gideon, { x: 46.0, z: 14.2 }, { anim: 'push', speed: 1.0 });
    gideon.detachProp();
    gideon.hum(false);
    await ctx.walk(gideon, { x: 47.22, z: 13.4 }, { arriveYaw: E, speed: 0.9 });
    gideon.setAnim('reach', { fade: 0.5 });            // S9: a palm, flat on Room 9's door
    gideon.lookAt(V(47.9, 1.35, 13.4));
    await ctx.sleep(2.0);
    gideon.setAnim('idle', { fade: 0.5 });
    gideon.lookAt(null);
    await ctx.sleep(0.4);
    await ctx.walk(gideon, { x: 46.95, z: 13.25 }, { arriveYaw: S, speed: 0.9 });
    if (trolley) gideon.attachProp(trolley, { offset: { x: 0, z: -0.95 }, sound: 'wheel_empty' });
    gideon.hum(true);
    await ctx.walk(gideon, 'sl_s', { anim: 'push', speed: 1.1 });
    await ctx.until(() => !p.canSee(V(gideon.pos.x, 1.4, gideon.pos.z), 60), 20);
    ctx.despawn('gideon');                             // outside scripted beats he is not on the ward
    ctx.removeProp(trolley);
  })();

  /* ------------------------------------------------------------------ E1-05: handover, the rule, the torch */
  const printerAt = ['wristband_printer'];
  await R.handover({
    lines: [
      ...seq('N1-12', 'N1-17'),
      async (c) => {                                    // "One rule." — she steps out to the mouth of the station and points down the hall
        ruleStarted = true;
        const line = c.say('N1-18');
        if (dani) {
          dani.autoLook = false;
          await c.walk(dani, { x: 14.6, z: 12.85 }, { arriveYaw: E, timeout: 6 });
          dani.setAnim('point', { fade: 0.3 });
          dani.lookAt(V(47.9, 1.5, 13.5));
        }
        await line;
      },
      'N1-19',
      (c) => { if (dani) { dani.setAnim('idle', { fade: 0.4 }); dani.autoLook = true; dani.lookAt('player'); } },
      'N1-20',
      async (c) => {                                    // S8: the wristband printer whirs; she pockets the band
        const pr = c.api('wristband_printer');
        if (pr && pr.print) pr.print();
        c.sound('printer', { at: printerAt, y: 1.15 });
        c.say('N1-21', { wait: false });
        c.after(3.4, () => {                            // "Here. Torch." — the round can start while she is still talking
          p.hasFlashlight = true;
          c.flag('torch', true);
          c.item('torch', true);
          c.sound('pickup');
          c.tutorial('torch', 5);
          c.tutorial('lamps', 6);
        });
        (async () => {
          if (!dani) return;
          await c.walk(dani, { x: 9.45, z: 10.6 }, { arriveYaw: 2.6, timeout: 7 });
          if (pr && pr.take) pr.take();
          c.sound('paper', { at: printerAt, y: 1.15, volume: 0.6 });
          await c.sleep(1.6);
          daniTo(c, SPOTS.daniCounter);
        })();
        await c.sleep(3.5);
      },
    ],
  });

  /* ------------------------------------------------------------------ E1-06 / E1-07: obs round (5) */
  let signed = 0;
  await R.obsRound([1, 2, 4, 6, 8], (bed, phase, c) => {
    if (phase === 'signed') { if (++signed === 3 && dani) daniTo(c, SPOTS.daniHallTreat); return; }
    switch (bed) {
      case 1:
        if (pym) { pym.setBedPose('wave'); c.after(3.2, () => { if (pym.bedPose === 'wave') pym.setBedPose('sit_up'); }); }
        c.say(['N1-22', 'N1-23'], { wait: false });
        break;
      case 2:
        if (edie) edie.setBedPose('sit_up');
        c.say('N1-24', { wait: false });
        break;
      case 4: okoroWrites(c, 'N1-25', { wait: false }); break;
      case 6: c.say(['N1-26', 'N1-27', 'N1-28'], { wait: false }); break;
      case 8: c.say('N1-29', { wait: false }); break;
      default: break;
    }
  }, { from: '21:00', to: '22:40' });

  /* ------------------------------------------------------------------ E1-08: the drug fridge, on Casey's badge */
  if (dani) daniTo(ctx, SPOTS.daniHallTreat);
  (async () => {
    if (dani) await ctx.until(() => dani.distToPlayer() < 8, 9);
    await ctx.say(['N1-30', 'N1-31']);
  })();
  const { tray } = await R.drugFridge(12);

  /* ------------------------------------------------------------------ E1-09: the blue tray, the black lid */
  const { cup } = await R.trayToCounter({ tray, lines: ['N1-32'] });
  if (pym) { pym.repose = false; pym.setBedPose('sit_up'); }
  await R.blackLid(1, 'give', { cup, lines: ['N1-33'] });
  ctx.clock('23:40');

  /* ------------------------------------------------------------------ E1-10: Edie's bell */
  ctx.mark('bell', { at: 'bed1_side' });
  await ctx.sleep(1.4);
  ctx.clock('01:10');
  const panel = ctx.api('call_panel');
  if (panel && panel.setLamp) panel.setLamp(2, true);
  const buzz = ctx.loop('call_buzz', { at: ['call_panel'], volume: 0.7 });
  ctx.lamp('bed2', 'red');
  if (edie) {
    edie.repose = false;
    edie.headTurn = 0;
    // she is never where you left her: out of bed the moment nobody is looking (or she simply gets up and goes)
    const unseen = await ctx.until(() => !p.canSee(V(edie.pos.x, 1.0, edie.pos.z), 30), 2.5);
    if (unseen || ctx.skipping) { edie.outOfBed('edie_hall'); edie.yaw = E; edie.teleport('edie_hall', E); } else { edie.outOfBed('bed2_side'); ctx.walk(edie, 'edie_hall', { speed: 0.6, timeout: 60 }); }
    edie.setAnim('idle');
    edie.autoLook = false;
  }
  { const b = ctx.api('bed2'); if (b && b.setState) b.setState('rumpled'); }
  await ctx.say('N1-34');
  ctx.objective(OBJ.ediesBell, edie || 'edie_hall');

  /* ------------------------------------------------------------------ E1-11: take her arm */
  if (edie) {
    // duo: the tap is shared — whoever took her arm walks her; the other one keeps their own pace
    let armByPartner = false;
    const offArm = ctx.on('interact', (e) => { if (e && e.id === 'edie_arm') armByPartner = !!e.remote; });
    await ctx.tap({ id: 'edie_arm', at: edie, prompt: PROMPTS.takeArm, radius: 2.3, y: 1.0, los: false });
    offArm();
    buzz.stop(0.3);
    ctx.lamp('bed2', 'off');
    if (panel && panel.setLamp) panel.setLamp(2, false);
    if (!armByPartner) { p.speedMul = 0.42; p.canRun = false; }      // "Hold her arm, don't steer."
    ctx.onCleanup(() => { p.speedMul = 1; p.canRun = true; });
    const letGo = ctx.skipping ? () => {} : edie.follow('player', { distance: 0.95, side: 1, speed: 0.8, maxSpeed: 1.1, haltWhenTargetHalts: false, waitBeyond: 6 });
    ctx.onCleanup(letGo);
    ctx.objective(OBJ.ediesBell, 'bed2_side');
    ctx.after(2.5, () => ctx.say(['N1-35', 'N1-36', 'N1-37'], { wait: false }));      // S14: the wireless
    // at her bedside, with her (or after a patient half-minute there without her). Duo: either of you (both sims
    // see the same two people, so both move on together and nobody waits on a catch-up)
    let waited = 0, lagT = 0, calledOut = false, pointingBack = false;
    await ctx.until(() => {
      // she has stopped (fallen too far behind): the diamond goes back to her and she calls after you, once
      const lag = !armByPartner && edie._follow && edie._follow.state === 'wait';
      lagT = lag ? lagT + G.dt : 0;
      if (lagT > 1.2 && !pointingBack) {
        pointingBack = true;
        ctx.objective(OBJ.ediesBell, edie);
        if (!calledOut) { calledOut = true; ctx.say('N1-37b', { wait: false }); }
      } else if (!lag && pointingBack) { pointingBack = false; ctx.objective(OBJ.ediesBell, 'bed2_side'); }
      const s = ctx.stand('bed2_side');
      const there = (ctx.players || [p]).filter((q) => q && q.pos && Math.hypot(q.pos.x - s.x, q.pos.z - s.z) <= 2.0);
      if (!there.length) { waited = 0; return false; }
      waited += G.dt;
      return there.some((q) => Math.hypot(edie.pos.x - q.pos.x, edie.pos.z - q.pos.z) < 3.4) || waited > 25;
    });
    letGo();
    p.speedMul = 1; p.canRun = true;
  } else {
    buzz.stop(0.3);
    await ctx.near('bed2_side', 2);
  }
  ctx.clock('01:20');
  ctx.objective(null);

  /* ------------------------------------------------------------------ E1-13: tea at three */
  ctx.mark('tea', { at: 'bed2_side' });
  await ctx.fade(1, 0.7);
  if (edie) { edie.inBed(2, 'sleep'); edie.repose = true; }
  { const b = ctx.api('bed2'); if (b && b.setState) b.setState('occupied'); }
  if (dani) { dani.stop(); dani.teleport({ x: 25.6, z: 13.2 }, 1.1); dani.setAnim('idle'); }
  await ctx.sleep(0.5);
  ctx.clock('02:55');
  ctx.fade(0, 0.9);
  await ctx.sleep(0.5);
  ctx.say('N1-38', { wait: false });                   // she says it over her shoulder, already on her way to put the kettle on

  await R.teaAtThree({
    mark: 'tea_sit',
    onPour: (c) => {                                    // S15 + the waltz: she hums two bars while pouring
      c.sound('pour_tea', { at: 'dani_kettle', y: 1.0 });
      c.sound('hum_dani', { at: 'dani_kettle', y: 1.5 });
      const k = c.api('kettle'); if (k && k.setOn) k.setOn(true);
    },
    lines: seq('N1-39', 'N1-44'),
    afterLines: async (c, { spot }) => {
      await c.sleep(0.8);
      /* E1-14: one loud tick. A loaded squeak starts mid-hall and recedes east. She glances at the clock. */
      c.clock('03:07', { tick: true });
      const at = V(27, 0.4, 13.5);
      const squeak = c.loop('wheel_loaded', { pos: at, volume: 1 });
      const roll = c.every(0.1, () => { at.x = Math.min(47.2, at.x + 0.145); squeak.setPos(at); });
      if (dani) {
        dani.autoLook = false;
        dani.lookAt(c.pos(['staff_clock'], 2.0));
        c.after(0.75, () => dani.lookAt('player'));
      }
      await c.sleep(14);
      /* E1-15: the squeak stops; a far door; a red dot in the door glass */
      roll(); squeak.stop(0.5);
      c.sound('reader_ok', { pos: V(47.9, 1.2, 12.8), volume: 0.6 });
      await c.sleep(0.7);
      c.sound('door_close', { pos: V(51, 1.2, 13.5), volume: 1 });
      c.light('R9_in_use', true);
      await c.sleep(1.3);
      if (dani) dani.autoLook = true;
      await c.say('N1-45');
      await c.sleep(1.6);
      /* E1-16: 03:20 — he has gone and locked up again */
      c.sound('door_close', { pos: V(48, 1.2, 13.5), volume: 0.9 });
      c.light('R9_in_use', false);
    },
    releaseClock: '03:20',
  });

  /* ------------------------------------------------------------------ E1-17: time-lapse to 06:50 */
  ctx.mark('morning', { at: 'staff_table' });
  await ctx.fade(1, 1.4);
  ctx.clock('06:50');
  await R.lightsToDay(async (c) => {
    // E1-18, set while it is dark: Bed 1's curtains drawn round it; an empty wheelchair with a folded blanket outside Bay A
    c.despawn('pym');
    if (c.ward.monitors[1]) { c.ward.monitors[1].stop(0.1); delete c.ward.monitors[1]; }
    { const m = c.api('monitor_bed1'); if (m && m.setState) m.setState('off'); }
    { const cur = c.api('curtain_bed1'); if (cur && cur.setOpen) cur.setOpen(0, true); }
    { const b = c.api('bed1'); if (b && b.setState) b.setState('rumpled'); }
    c.wheelchair('wheelchair_bay_a', { yaw: E, blanket: true });
    if (edie) edie.setBedPose('sleep');
    if (aggie) { aggie.repose = false; aggie.setBedPose('hand_out'); }
    { const k = c.api('kettle'); if (k && k.setOn) k.setOn(false); }
    c.door('d_staff', { open: true, instant: true });
    if (dani) { dani.stop(); dani.teleport({ x: 6.2, z: 12.4 }, 1.9); dani.setAnim('idle'); dani.solid = true; dani.lookAt('player'); }
    await c.sleep(1.0);
    c.fade(0, 2.0);
    c.say('N1-46', { wait: false });
  }, {
    after: (c) => {
      if (dani) daniTo(c, { x: 14.6, z: 12.8 });
      c.inZone('bay_a_arch', { timeout: 120 }).then((ok) => { if (ok && !c.skipping) c.say('N1-47', { wait: false }); });
    },
  });

  /* ------------------------------------------------------------------ E1-19: clock out, go home */
  await R.clockOut({
    before: (c) => { if (dani) daniTo(c, { x: 11.6, z: 13.0 }); },
    lines: [(c) => { c.say(['N1-48', 'N1-49', 'N1-50'], { wait: false }); }],     // "Go on, go home." — you may
  });
  ctx.flag('night1', true);
  await R.goHome();
}
