// nights/night2.js — TUESDAY. The first wrong numbers (design spec D, "NIGHT 2", events E2-01..18; peak intensity 5).
// Bed 1 is empty and Pym's teeth are still in his cup. The door log has grown by one identical line. The mortuary
// card says 03:07, not half past seven. Lamp 9 lights on the call panel and Dani calls it a fault. And at 03:07,
// from the biscuit drawer 35 m away, Gideon pulls a tall, heavy linen cage out of Room 8 and into Room 9, on a
// wedge of warm light, and the red lamp comes on. For ninety seconds the door is not locked.
//
// Beats (ctx.mark labels, all reachable with __dgit.skipTo):
//   arrive · clockin · handover · strip · pym_things · obs · fridge · tray · blacklid · key · mortuary · bell9 ·
//   biscuits · sighting · tea_sit · morning · lights · clockout · gohome

import { THREE, G } from '../core.js';
import * as TEXT from '../text.js';
import { ritual, SPOTS, daniTo, okoroWrites, lockerTop, refuse, approach } from './common.js';
import { getInteractable, trigger } from '../interact.js';

const { OBJ, PROMPTS, SPECIAL, LOOKS, SIGNS } = TEXT;
const N = 0, W = Math.PI / 2, E = -Math.PI / 2, S = Math.PI;
const V = (x, y, z) => new THREE.Vector3(x, y, z);

const R8_DOOR = V(46.5, 1.4, 12.0);                 // Side Room 8's door, on the hall's north wall
const R9_READER = V(47.88, 1.25, 12.75);
const CARD1 = V(109.2, 1.66, 5.74);                 // mortuary drawer 1's card (top left as you face the fridge)
const DRAWER6 = V(110.8, 0.62, 5.74);               // drawer 6, bottom right: RESERVED
const DRAWER_AT = ['drawer_unit', 'drawer'];
const WARM = 0xffb062, COOL = 0xd9ecff, RED = 0xff2a1a;

export async function run(ctx) {
  const R = ritual(ctx);
  const p = ctx.player;
  /** The Scare Director's window (CONTRACT4): shut for authored set-pieces, open in free roam. */
  const scares = (open) => { try { if (typeof ctx.scares === 'function') ctx.scares(open); } catch (err) { /* no director yet */ } };

  ctx.gates(['20:50', '21:00', '21:30', '22:40', '23:50', '01:00', '02:56', '03:20', '06:50', '07:00', '07:02']);
  ctx.atClock('20:50', () => ctx.pa('PA-2', { wait: false }));                         // E2-05
  ctx.atClock('22:10', () => farLift(ctx));                                            // spec I: far lift machinery, once a night

  /* ------------------------------------------------------------------ the ward at 20:47 (state 2) */
  R.applyNightState();
  const { edie } = ctx.cast;
  // S19: Mr. Pym's teeth in their cup and his mint, still wrapped, on his locker
  const top1 = lockerTop(ctx, 1);
  const teeth = top1 ? ctx.prop('teeth_cup', { at: { x: top1.x + 0.07, z: top1.z - 0.05 }, y: top1.y, rot: 0.3 }) : null;
  const pymMint = top1 ? ctx.prop('mint', { at: { x: top1.x - 0.1, z: top1.z + 0.07 }, y: top1.y, rot: 0.6 }) : null;
  const top8 = lockerTop(ctx, 8);
  const mint8 = top8 ? V(top8.x - 0.08, top8.y + 0.03, top8.z + 0.06) : V(50.45, 0.85, 8.2);

  /* ------------------------------------------------------------------ E2-01 / E2-02: you came back; the door log */
  const { dani } = await R.arrive({ state: false, lines: ['N2-01'] });
  scares(false);
  await R.clockIn({ tableau: gideonTableau, lines: ['N2-02'] });                       // S3: two MARSH G. lines
  scares(true);

  /* ------------------------------------------------------------------ E2-02: handover */
  await R.handover({ lines: ['N2-03', 'N2-04'] });

  /* ------------------------------------------------------------------ task 3: strip Bed 1 */
  ctx.mark('strip', { at: { x: 24, z: 12.9, yaw: N } });
  if (dani) daniTo(ctx, { x: 25.6, z: 12.75 });          // she sees you into Bay A, the Room 9 side of you
  ctx.objective(OBJ.stripBed(1), ['bed1', 'bed1_side']);
  await ctx.tap({ id: 'strip_bed1', at: ['bed1', 'bed1_side'], prompt: PROMPTS.stripBed, hold: 3, lamp: 'bed1', y: 0.75, radius: 2.6 });
  { const b = ctx.api('bed1'); if (b && b.setState) b.setState('stripped'); }
  ctx.sound('cloth', { at: 'bed1', y: 0.7 });

  /* ------------------------------------------------------------------ E2-03: his teeth, his mint */
  ctx.mark('pym_things', { at: 'bed1_side' });
  const lockerAt = top1 ? V(top1.x, top1.y + 0.07, top1.z) : ['locker_bed1', 'bed1_locker'];
  ctx.objective(OBJ.pymThings, lockerAt);
  await ctx.tap({ id: 'pym_locker', at: lockerAt, prompt: PROMPTS.take, radius: 2.2 });
  ctx.removeProp(teeth); ctx.removeProp(pymMint);
  ctx.item('teeth', true);
  ctx.sound('pickup');
  ctx.flag('pymTeeth', true);
  await ctx.look(LOOKS.pymLocker, 2.2);
  ctx.say(['N2-05', 'N2-06', 'N2-07', 'N2-08'], { wait: false });
  if (dani) ctx.after(9, () => daniTo(ctx, SPOTS.daniCounter));
  edieMoves();                                            // E2-04: when nobody is looking she goes and sits on his bed
  ctx.objective(OBJ.pymThings, DRAWER_AT);
  await ctx.tap({ id: 'drawer_bottom', at: DRAWER_AT, prompt: PROMPTS.putInDrawer, y: 0.55, radius: 2.3 });
  { // S35: the belongings drawer starts to fill. Nothing is ever posted.
    const dr = ctx.api('drawer_unit');
    if (dr) { dr.setItems && dr.setItems(1, ['teeth_cup']); dr.setOpen && dr.setOpen(1, 1); }
    ctx.sound('drawer', { at: DRAWER_AT, y: 0.6 });
    ctx.after(1.7, () => { if (dr && dr.setOpen) dr.setOpen(1, 0); ctx.sound('drawer', { at: DRAWER_AT, y: 0.6, volume: 0.6 }); });
  }
  ctx.item('teeth', false);
  ctx.objective(null);
  ctx.clock('21:30');

  /* ------------------------------------------------------------------ E2-04: obs round (4) */
  let signed = 0;
  await R.obsRound([2, 4, 6, 8], (bed, phase, c) => {
    if (phase === 'signed') { if (++signed === 2 && dani) daniTo(c, SPOTS.daniHallTreat); return; }
    switch (bed) {
      case 2:
        if (edie) edie.lookAt('player');
        c.say('N2-09', { wait: false });
        break;
      case 4:
        (async () => { await okoroWrites(c, 'N2-10'); await c.say('N2-11'); await okoroWrites(c, 'N2-12'); })();
        break;
      case 6: c.say(['N2-13', 'N2-14', 'N2-15'], { wait: false }); break;
      case 8:
        // S10: a mint on the bare locker of a man on a ventilator. Casey only remarks on it once it has been seen.
        (async () => {
          const ok = await c.until(() => p.isLookingAt && p.isLookingAt(mint8, 0.5, 4), 25);
          if (ok && !c.skipping) c.say('N2-16', { wait: false });
        })();
        break;
      default: break;
    }
  }, { from: '21:30', to: '22:40' });

  /* ------------------------------------------------------------------ task 5: the drug fridge (11), the tray, the black lid */
  if (dani) daniTo(ctx, SPOTS.daniHallTreat);
  const { tray } = await R.drugFridge(11);
  const { cup } = await R.trayToCounter({ tray, lines: ['N2-17'] });
  if (dani) ctx.after(3, () => daniTo(ctx, { x: 44.4, z: 13.15 }, { face: false }));   // she follows you down to Room 8
  await R.blackLid(8, 'leave', { cup });                                               // E2-06: left on his locker
  ctx.clock('23:50');

  /* ------------------------------------------------------------------ E2-07: the lift key */
  ctx.mark('key', { at: 'room8_door_in' });
  if (dani) {
    // she followed you down the hall; after a skip (or if she got held up) put her just outside, out of sight
    if (dani.distToPlayer() > 8 && !p.canSee(V(44.4, 1.4, 13.15), 30)) { dani.stop(); dani.teleport({ x: 44.4, z: 13.15 }, N); dani.setAnim('idle'); }
    await approach(ctx, dani, 2.3, 9);
    dani.lookAt('player');
  }
  ctx.say('N2-18', { wait: false });
  await ctx.sleep(6.2);                                   // "…Lift key." — it changes hands as she says it
  ctx.sound('keys', { volume: 0.7 });

  /* ------------------------------------------------------------------ task 6: the mortuary */
  let cardRead = false;
  await R.mortuaryRun({
    onDescend: async (c, { motor }) => {                  // E2-08: the lift stalls in the dark
      scares(false);
      await c.sleep(0.4);
      c.sound('lift_jolt', { volume: 1 });
      try { if (p.cameraKick) p.cameraKick(-0.05, 0.35); } catch (err) { /* */ }
      c.dread(0.45);
      if (motor) motor.setVolume(0, 0.05);
      await c.sleep(1.7);
      c.sound('pipe_knock', { volume: 0.18 });            // something settling in the shaft; nothing more
      await c.sleep(1.3);
      c.sound('lift_jolt', { volume: 0.45 });
      if (motor) motor.setVolume(0.7, 0.6);
    },
    onBasement: (c) => {
      scares(true);
      // while Casey is two floors down: Edie is back in her own bed, asleep, slippers and all
      if (edie) {
        edie.inBed(2, 'sleep');
        edie.solid = true; edie.repose = true; edie.lookAt(null);
        if (c.ward && c.ward.byBed) c.ward.byBed[2] = edie;
        const b = c.api('bed2'); if (b && b.setState) b.setState('occupied');
      }
      if (dani) { dani.stop(); dani.teleport(PANEL_SPOT, S); dani.setAnim('idle'); }
    },
    onMortuary: (c) => {
      // DOC-12: the drawer cards can be read; drawer 6 is reserved
      c.tap({ id: 'read_mort_cards', at: V(110, 1.3, 5.75), prompt: PROMPTS.read, priority: 0, radius: 2.2, angle: 0.5, once: false, onUse: () => { c.doc('DOC-12'); } });
      c.tap({ id: 'mort_drawer6', at: DRAWER6, prompt: SPECIAL.drawer6, priority: 1, radius: 1.8, angle: 0.35, once: false, onUse: () => { c.sound('door_locked', { pos: DRAWER6 }); } });
      // E2-09: LOOK(drawer card ≤ 20° within 2 m)
      (async () => {
        const ok = await c.until(() => cardRead || (p.room === 'mortuary' && p.isLookingAt && p.isLookingAt(CARD1, 0.35, 2.6)), 120);
        if (!ok || cardRead || c.skipping) return;
        cardRead = true;
        readCard1(c);
        c.say('N2-19', { wait: false });
      })();
    },
    onSigned: async (c) => {                               // … or TASK(sign log): N2-19 on sign-off if not already played
      if (cardRead) return;
      cardRead = true;
      readCard1(c);
      await c.say('N2-19');
    },
    onAscend: () => { scares(false); },
    onReturn: (c) => {                                     // E2-10: the station phone rings once and stops
      c.clock('00:40');
      const ring = c.loop('phone_ring', { at: ['station_phone'], y: 1.0, volume: 1 });
      c.after(2.4, () => ring.stop(0.08));
    },
  });

  /* ------------------------------------------------------------------ E2-11: bell 9. "Fault." */
  ctx.mark('bell9', { at: 'sl_n' });
  if (dani && Math.hypot(dani.pos.x - PANEL_SPOT.x, dani.pos.z - PANEL_SPOT.z) > 0.8) daniTo(ctx, PANEL_SPOT, { face: S });
  ctx.objective(OBJ.backToStation || null, dani || ['call_panel']);    // already back on Level 4: not "Go back up."
  await ctx.inZone('station_near', { timeout: 80 });
  ctx.objective(null);
  ctx.waypoint(null);
  {
    const panel = ctx.api('call_panel');
    if (panel && panel.setLamp) panel.setLamp(9, true);
    const buzz = ctx.loop('call_buzz', { at: ['call_panel'], y: 1.0, volume: 0.42 });
    ctx.dread(0.35);
    await ctx.sleep(2.6);
    if (dani) {
      await ctx.walk(dani, PANEL_SPOT, { arriveYaw: S, timeout: 6 });
      dani.lookAt(V(10.7, 1.0, 11.4));
      dani.setAnim('reach', { fade: 0.25 });
      await ctx.sleep(0.6);
    }
    if (panel) { if (panel.cancel) panel.cancel(); else if (panel.setLamp) panel.setLamp(9, false); }
    buzz.stop(0.06);
    ctx.sound('click', { at: ['call_panel'], y: 1.0 });
    if (dani) { dani.setAnim('idle', { fade: 0.4 }); dani.lookAt('player'); }
    await ctx.say('N2-20');
    ctx.item('key', false);
    { const k = ctx.api('key_hook'); if (k && k.setKey) k.setKey(true); }
    ctx.sound('keys', { at: ['key_hook', 'lift_key_hook'], volume: 0.6 });
  }
  scares(true);
  ctx.clock('02:56');                                     // E2-12

  /* ------------------------------------------------------------------ task 7: tea at three. Fetch the biscuits. */
  let seen = false, seqDone = false, delivered = false, windowT0 = 0, biscuits = null;
  let closeWindow = () => {}, closeWindowArmed = false;
  const room9 = { loops: [] };

  await R.teaAtThree({
    mark: 'biscuits',
    objective: OBJ.biscuits,
    sitClock: null,                                       // it is already 03:07 by the time anyone sits
    pour: false,                                          // she poured while you fetched
    daniSeat: 'dani_seat_n2',                             // back to the door: her cardigan over the glass
    daniSpeed: 1.7,
    before: async (c) => {
      c.say('N2-21', { wait: false });
      if (dani) {
        (async () => {
          await c.sleep(0.3);                              // she goes first, before you are in the station's way
          await c.walk(dani, 'dani_kettle', { arriveYaw: N, speed: 1.85, timeout: 12 });
          c.sound('pour_tea', { at: 'dani_kettle', y: 1.0 });
          const k = c.api('kettle'); if (k && k.setOn) k.setOn(true);
        })();
      }
      // set the end of the hall up while Casey is at the station: Room 8 shut, the bed empty, Gideon and the cage inside
      await c.until(() => p.room !== 'side_room_8' && !p.canSee(R8_DOOR, 55), 14);
      stageRoom8(c);

      c.objective(OBJ.teaBiscuits, DRAWER_AT);
      await c.tap({ id: 'drawer_top', at: DRAWER_AT, prompt: PROMPTS.takeBiscuits, y: 0.95, radius: 2.3 });

      /* E2-13: 03:07, one loud tick. Thirty-five metres east, the man, the room, the time. */
      c.mark('sighting', { at: { x: 12, z: 12.75, yaw: N } });
      scares(false);
      const dr = c.api('drawer_unit');
      if (dr) { dr.setItems && dr.setItems(0, ['biscuits']); dr.setOpen && dr.setOpen(0, 1); }
      c.sound('drawer', { at: DRAWER_AT, y: 0.95 });
      c.clock('03:07', { tick: true });
      c.item('biscuits', true);
      biscuits = c.prop('biscuits', { at: { x: 12, z: 12.3 }, y: 1.12 });
      if (biscuits) c.hold(biscuits);
      c.after(1.4, () => { if (dr && dr.setOpen) dr.setOpen(0, 0); });
      windowT0 = G.time;
      c.until(() => p.seated).then(() => {                 // biscuits delivered: the window shuts
        delivered = true;
        closeWindow();
        c.hold(null);
        c.item('biscuits', false);
        if (biscuits) { c.place(biscuits, 4.55, 0.775, 13.15, 0.4); biscuits.visible = true; }
      });
      room8ToRoom9(c);
      windowWatch(c);
    },
    afterLines: async (c) => {
      /* E2-16: she sits with her back to the door; red glow at the edges of the glass */
      c.mark('tea_sit');
      await c.until(() => seqDone, 20);
      glassGlow(c);
      await c.sleep(0.8);
      if (seen) await c.say(['N2-22', 'N2-23', 'N2-24']);
      else await c.say('N2-24');                          // E2-14: they only talk about the lamp and the door
      await c.say(['N2-25', 'N2-26', 'N2-27', 'N2-28']);
      await c.sleep(1.2);
    },
    minSeat: 20,
    releaseClock: '03:20',
  });

  /* ------------------------------------------------------------------ the time-lapse to 06:50 */
  ctx.mark('morning', { at: 'staff_table' });
  await ctx.fade(1, 1.4);
  ctx.clock('06:50');
  await R.lightsToDay(async (c) => {
    // E2-17, set while it is dark: Room 8 shut, blind down, sign hung; a freshly mopped patch and a yellow sign
    closeWindow();
    for (const lp of room9.loops) lp.stop(0.2);
    room9.loops.length = 0;
    c.light('R9_in_use', false);
    if (c.cast.gideon) c.despawn('gideon');
    const cage = c.propGroup('gideon_cage'); if (cage) c.removeProp(cage);
    refuse(c, 'd_room8', SIGNS.room8Settled);
    roomBlind(c);
    c.prop('floor_wet', { at: 'wet_patch', opts: { w: 1.7, d: 1.1, seed: 7 } });
    c.prop('wet_sign', { at: { x: 47.15, z: 14.35 }, rot: W });
    c.prop('mop_bucket', { at: { x: 45.9, z: 14.55 }, rot: 0.3, opts: { mop: true } });
    { const k = c.api('kettle'); if (k && k.setOn) k.setOn(false); }
    c.door('d_staff', { open: true, instant: true });
    if (dani) { dani.stop(); dani.teleport({ x: 6.2, z: 12.4 }, 1.9); dani.setAnim('idle'); dani.solid = true; dani.lookAt('player'); }
    await c.sleep(1.0);
    c.fade(0, 2.0);
  }, {
    after: (c) => {
      scares(true);
      if (dani) daniTo(c, { x: 14.6, z: 12.8 });
      // ZONE(x > 40): "Leave Bed 8. He's settled."
      c.until(() => p.pos.x > 40 && p.pos.z < 15.5, 150).then((ok) => {
        if (!ok || c.skipping) return;
        if (dani && dani.distToPlayer() > 16) daniTo(c, { x: 31.5, z: 13.3 });
        c.say('N2-29', { wait: false });
      });
    },
  });

  /* ------------------------------------------------------------------ E2-18: clock out, go home */
  await R.clockOut({
    before: (c) => { if (dani) daniTo(c, { x: 11.6, z: 13.0 }); },
    lines: [(c) => { scares(false); }, 'N2-30', 'N2-31', (c) => { c.say('N2-32', { wait: false }); }],   // S23: her first real out
  });
  ctx.flag('night2', true);
  await R.goHome();

  /* ================================================================== the night's pieces */

  /** The check-in tableau: Gideon mid-hall, pushing his linen trolley away from you (the empty squeak). */
  function gideonTableau(c) {
    const g = c.spawn('gideon', null, { x: 18.6, z: 13.95 });
    if (!g) return;
    g.teleport({ x: 18.6, z: 13.95 }, E);
    g.autoLook = false;
    const trolley = c.prop('linen_trolley', { at: { x: 19.55, z: 13.95 }, id: 'gideon_trolley', rot: E });
    if (trolley) g.attachProp(trolley, { offset: { x: 0, z: -0.95 }, sound: 'wheel_empty' });
    g.hum(true);
    (async () => {
      await c.walk(g, { x: 44.3, z: 14.0 }, { anim: 'push', speed: 0.8 });
      await c.walk(g, { x: 46.7, z: 17.0 }, { anim: 'push', speed: 0.8 });
      await c.walk(g, 'sl_s', { anim: 'push', speed: 0.9 });
      await c.until(() => !p.canSee(V(g.pos.x, 1.4, g.pos.z), 60), 25);
      if (c.cast.gideon === g) c.despawn('gideon');      // outside scripted beats he is not on the ward
      c.removeProp(trolley);
    })();
  }

  /** E2-04: Edie leaves her bed when nobody is looking and sits on the edge of Pym's stripped one, facing east. */
  async function edieMoves() {
    if (!edie) return;
    const seat = { x: 22.42, z: 8.25 };
    const unseen = await ctx.until(() => !p.canSee(V(edie.pos.x, 1.0, edie.pos.z), 35), 30);
    if (ctx.ward && ctx.ward.byBed) delete ctx.ward.byBed[2];          // she is out of bed: no re-posing tonight
    edie.repose = false;
    edie.headTurn = 0;
    if (unseen || ctx.skipping) edie.outOfBed(seat);
    else { edie.outOfBed('bed2_side'); await ctx.walk(edie, { x: 23.0, z: 8.35 }, { speed: 0.55, timeout: 20 }); }
    edie.place(seat, { yaw: E, y: 0.14 });
    edie.setAnim('sit', { fade: ctx.skipping ? 0 : 0.6 });
    edie.solid = false;
    const b = ctx.api('bed2'); if (b && b.setState) b.setState('rumpled');
  }

  /** The drawer card, read. */
  function readCard1(c) {
    const cards = TEXT.MORTUARY_CARDS[2] || [];
    c.toast('1   ' + (cards[0] || 'PYM, W. \u2014 4E \u2014 T.O.D. 03:07 TUE'), 4.2);
    c.dread(0.35);
    c.flag('n2CardRead', true);                            // S20: the first provable lie
  }

  /**
   * Before 03:07, out of sight: Room 8's door shut, the Unknown Male gone from his bed, the ventilator and his
   * monitor stopped, a DO NOT DISTURB sign on the door, and Gideon inside facing a tall, loaded linen cage.
   */
  function stageRoom8(c) {
    c.door('d_room8', { open: false, instant: true, silent: true });
    if (c.cast.unknown) c.despawn('unknown');
    if (c.ward) {
      if (c.ward.vent) { c.ward.vent.stop(0.3); c.ward.vent = null; }
      if (c.ward.monitors && c.ward.monitors[8]) { c.ward.monitors[8].stop(0.2); delete c.ward.monitors[8]; }
      if (c.ward.byBed) delete c.ward.byBed[8];
    }
    { const v = c.api('ventilator_bed8'); if (v && v.setOn) v.setOn(false); }
    { const m = c.api('monitor_bed8'); if (m && m.setState) m.setState('off'); }
    { const b = c.api('bed8'); if (b && b.setState) b.setState('rumpled'); }
    // the sign rides on the door leaf (hall side) and swings when the door shuts
    const lvl = c.level;
    if (lvl && lvl.spawnProp && !c.propGroup('r8_sign')) {
      let sign = null;
      try { sign = lvl.spawnProp('do_not_disturb', { id: 'r8_sign', door: 'd_room8', side: 'a', opts: { text: SIGNS.room8Settled } }); } catch (err) { sign = null; }
      if (sign) c.onCleanup(() => { try { lvl.removeProp(sign); } catch (err) { /* */ } });
    }
    if (c.cast.gideon) c.despawn('gideon');
    const g = c.spawn('gideon', null, { x: 46.5, z: 11.3 });
    const cage = c.prop('linen_cage', { at: { x: 46.5, z: 10.35 }, id: 'gideon_cage', rot: 0, opts: { loaded: true } });
    if (g) {
      g.teleport({ x: 46.5, z: 11.3 }, N);
      g.autoLook = false;
      g.hum(false);
      if (cage) g.attachProp(cage, { offset: { x: 0, z: -0.95 }, sound: 'wheel_loaded' });
    }
  }

  /** E2-13 / E2-14: Room 8 → Room 9, 35 m from the biscuit drawer. Every sound is positional; the lamp and the swinging sign stay. */
  async function room8ToRoom9(c) {
    const g = c.cast.gideon;
    const tracking = (async () => {                         // did the player actually see him? (decides N2-22)
      if (c.skipping) return;
      const aim = new THREE.Vector3();
      await c.until(() => {
        if (seqDone) return true;
        const a = c.cast.gideon;
        if (!a || !p.isLookingAt) return false;
        aim.set(a.pos.x, 1.35, a.pos.z);
        const w = G.world;
        if (p.isLookingAt(aim, 0.3, 48) && (!w || !w.segmentClear || w.segmentClear(p.pos.x, p.pos.z, a.pos.x - 0.6, a.pos.z))) { seen = true; return true; }
        return false;
      }, 40);
    })();
    await c.sleep(0.7);
    const spill8 = floorSpill(c, { x: 46.5, z: 12.04, dir: 's', len: 2.6, w0: 0.9, w1: 2.0, color: COOL, peak: 0.32 });
    c.door('d_room8', { open: true, by: 'gideon' });
    spill8.to(1, 0.8);
    await c.sleep(1.0);
    if (g) {
      c.dread(0.5);
      await c.walk(g, { x: 46.5, z: 13.6 }, { backwards: true, speed: 0.55, arriveYaw: N, timeout: 9 });   // he backs out, pulling it
      await c.wait(g.face(E, 0.9), 2);
    } else await c.sleep(4);
    await c.sleep(0.4);
    { const r = c.api('reader_d_9_outer'); if (r) { r.setText && r.setText('PORTER KEY'); r.setLed && r.setLed('green'); } }
    c.sound('reader_ok', { pos: R9_READER, volume: 0.9 });
    await c.sleep(0.7);
    c.door('d_9_outer', { locked: false, open: true, by: 'gideon' });
    c.door('d_9_inner', { open: true, by: 'gideon' });
    // the warm light comes from Room 9 itself, through the inner doorway: down the airlock floor and out into the
    // hall in a wedge; anything that goes through is a silhouette against it
    const airlock = floorSpill(c, { x: 50.95, z: 13.5, dir: 'w', len: 3.0, w0: 0.95, w1: 1.2, color: WARM, peak: 0.5, door: true });
    const wedge = floorSpill(c, { x: 47.95, z: 13.5, dir: 'w', len: 3.4, w0: 0.95, w1: 2.6, color: WARM, peak: 0.42 });
    airlock.to(1, 0.7);
    wedge.to(1, 0.9);
    if (g) await c.walk(g, { x: 53.4, z: 13.5 }, { anim: 'push', speed: 0.85, timeout: 16 });
    else await c.sleep(6);
    if (g) {
      g.detachProp();
      g.teleport('r9_gideon_work', S);
      g.setAnim('work_bent', { fade: 0.4 });
    }
    { const cage = c.propGroup('gideon_cage'); if (cage) c.place(cage, 55.3, 0, 14.75, 0.25); }
    c.door('d_9_inner', { open: false, by: 'gideon' });
    airlock.to(0, 0.6);
    wedge.to(0, 0.8);                                       // the light goes with the inner door
    await c.sleep(0.5);
    c.door('d_9_outer', { open: false, by: 'gideon' });
    // the door shuts behind him and, as far as anyone knows, locks (the window below unlocks it if tea is still to come)
    c.after(0.8, () => { if (!closeWindowArmed) c.door('d_9_outer', { locked: true }); });
    await c.sleep(0.9);
    c.light('R9_in_use', true);                             // the red lamp is wired to the inner door's latch
    { const r = c.api('reader_d_9_outer'); if (r) { r.setText && r.setText('ESTATES \u2014 LOCKED'); r.setLed && r.setLed('red'); } }   // it is not
    // behind the door: humming, a radio, a monitor (the silence bubble leaves only these)
    room9.loops.push(c.loop('hum_waltz', { pos: V(56.9, 1.6, 12.4), volume: 0.5, muffled: true, bubble: true }));
    room9.loops.push(c.loop('radio_waltz', { pos: V(58.7, 1.0, 15.5), volume: 0.45, muffled: true, bubble: true }));
    room9.loops.push(c.loop('monitor_beep', { pos: V(58.5, 1.2, 14.7), volume: 0.3, rate: 1.2, muffled: true, bubble: true }));
    await c.sleep(1.1);
    // Room 8's door swings shut on its closer and locks; the sign swings
    refuse(c, 'd_room8', SIGNS.room8Settled);
    spill8.to(0, 0.7);
    c.after(0.7, () => { const s = c.api('r8_sign'); if (s && s.swing) s.swing(1); });
    seqDone = true;
    if (!delivered) { closeWindowArmed = true; closeWindow = room9Window2(c); }
    await tracking;
  }

  /** E2-15: the door is unlocked until the biscuits are delivered or 90 s. Two-step prompt; the inner door is the early ending. */
  function room9Window2(c) {
    return R.room9Window({ onInner: (cc) => cc.ending('early', { variant: 2, night: 2 }) });
  }

  /** E2-15's timers: at 60 s Dani calls down the hall if Casey is at the dark end; at 90 s she comes for them. */
  async function windowWatch(c) {
    if (c.skipping || !dani) {
      // fast-forward (or no Dani): the timers are not needed; still never leave the task open forever
      if (!dani && !c.skipping) { await c.until(() => delivered, 90); if (!delivered) await autoDeliver(c); }
      return;
    }
    const since = () => G.time - windowT0;
    const darkEnd = () => p.pos.x > 35 && p.pos.z < 15.5;
    await c.until(() => delivered || (since() >= 60 && darkEnd()), 90.5);
    if (delivered) return;
    if (since() < 89) {
      await c.walk(dani, { x: 8.75, z: 13.5 }, { arriveYaw: E, speed: 2.0, timeout: 6 });
      dani.lookAt('player');
      c.say('N2-33', { wait: false });
      dani.setAnim('beckon', { fade: 0.3 });
      c.after(2.2, () => { if (dani.character && dani.character.anim === 'beckon') dani.setAnim('idle', { fade: 0.4 }); });
    }
    await c.until(() => delivered || since() >= 90, 31);
    if (delivered) return;
    await autoDeliver(c);
  }

  /** The 90-second fallback: Dani walks to Casey, the door locks, the biscuits are as good as delivered. */
  async function autoDeliver(c) {
    closeWindow();
    if (dani) {
      dani.setAnim('idle');
      const stop = dani.follow('player', { distance: 1.8, speed: 2.3, maxSpeed: 2.6, haltWhenTargetHalts: false, waitBeyond: 0 });
      c.onCleanup(stop);
      await c.until(() => delivered || dani.distToPlayer() < 3.0, 16);
      stop();
      if (delivered) return;
      dani.lookAt('player');
      await c.sleep(0.8);
    }
    if (delivered) return;
    await c.fade(1, 0.8);
    if (delivered) { c.fade(0, 0.6); return; }
    p.teleport({ x: 4.7, z: 13.45 }, W);
    if (dani) { dani.stop(); dani.teleport(SPOTS.daniStaffDoor, SPOTS.daniStaffDoor.yaw); }
    await c.sleep(0.1);
    const h = getInteractable('sit_down');
    if (h) trigger(h);
    await c.sleep(0.3);
    c.fade(0, 1.0);
  }

  /** E2-16: a dim red tint on the hall side of the staff-room door glass: the IN USE lamp, round the edges of her cardigan. */
  function glassGlow(c) {
    const scene = G.scene;
    if (!scene) return;
    // a soft-edged glow, brightest low and at the rim (where it gets round her), never a flat red panel
    let map = null;
    try {
      const cv = document.createElement('canvas'); cv.width = 64; cv.height = 64;
      const g2 = cv.getContext('2d');
      const grd = g2.createRadialGradient(32, 40, 4, 32, 36, 40);
      grd.addColorStop(0, 'rgba(255,255,255,0.35)'); grd.addColorStop(0.55, 'rgba(255,255,255,1)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
      g2.fillStyle = grd; g2.fillRect(0, 0, 64, 64);
      map = new THREE.CanvasTexture(cv);
    } catch (err) { map = null; }
    const mat = new THREE.MeshBasicMaterial({ color: RED, map, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.95), mat);
    m.position.set(8.16, 1.52, 13.5);
    m.rotation.y = -Math.PI / 2;
    m.renderOrder = 3;
    scene.add(m);
    const stop = c.every(0.05, () => { mat.opacity = Math.min(0.16, mat.opacity + 0.01); });
    let gone = false;
    const remove = () => { if (gone) return; gone = true; stop(); m.removeFromParent(); m.geometry.dispose(); mat.dispose(); if (map) map.dispose(); };
    c.onCleanup(remove);
    c.until(() => !p.seated, 120).then(remove);
  }

  /** The blind is down in Room 8's door window (seen from the hall in the morning). */
  function roomBlind(c) {
    const scene = G.scene;
    if (!scene) return;
    const mat = new THREE.MeshBasicMaterial({ color: 0x8c8574 });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.84), mat);
    m.position.set(46.5, 1.45, 11.955);
    scene.add(m);
    c.onCleanup(() => { m.removeFromParent(); m.geometry.dispose(); mat.dispose(); });
  }
}

/** Where Dani stands to reach the call panel (inside the station, facing the counter). */
const PANEL_SPOT = { x: 10.75, z: 10.45, yaw: S };

/** Spec I: far lift machinery, once a night from Tuesday (nobody has called it). */
function farLift(ctx) {
  const lp = ctx.loop('lift_motor', { pos: V(52.3, 3.5, 21), volume: 0.5 });
  ctx.after(7.5, () => { lp.stop(1.4); ctx.sound('elevator_ding', { pos: V(51.2, 2.2, 21), volume: 0.3 }); });
}

/**
 * Light falling out of an open door onto the hall floor: an additive trapezoid that fades with distance from the
 * door (plus, with `door`, a glow in the doorway itself). `dir` is the way the light falls ('w' or 's').
 * Returns { to(level 0..1, seconds) }; removed with the night.
 */
function floorSpill(ctx, { x, z, dir = 'w', len = 3, w0 = 1, w1 = 2.4, color = WARM, peak = 0.5, door = false }) {
  const scene = G.scene;
  if (!scene) return { to() {} };
  const col = new THREE.Color(color);
  const geo = new THREE.BufferGeometry();
  // in local space the light runs from the door (u = 0) to u = len, across ±w/2
  const pts = [[0, -w0 / 2], [0, w0 / 2], [len, w1 / 2], [len, -w1 / 2]];
  const pos = [], cols = [];
  for (const [u, v] of pts) {
    const wx = dir === 'w' ? x - u : x + v, wz = dir === 'w' ? z + v : z + u;
    pos.push(wx, 0.012, wz);
    const k = u === 0 ? 1 : 0;
    cols.push(col.r * k, col.g * k, col.b * k);
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide });
  const group = new THREE.Group();
  group.add(new THREE.Mesh(geo, mat));
  let dmat = null;
  if (door) {
    dmat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide });
    const dm = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 2.02), dmat);
    dm.position.set(dir === 'w' ? x + 0.12 : x, 1.03, dir === 'w' ? z : z - 0.12);
    if (dir === 'w') dm.rotation.y = Math.PI / 2;
    group.add(dm);
  }
  group.renderOrder = 2;
  scene.add(group);
  let level = 0, target = 0, rate = 1;
  const stop = ctx.every(0.033, () => {
    if (level !== target) {
      const step = 0.033 * rate;
      level = level < target ? Math.min(target, level + step) : Math.max(target, level - step);
      mat.opacity = level * peak;
      if (dmat) dmat.opacity = level * peak * 0.45;
    }
  });
  const remove = () => { stop(); group.removeFromParent(); geo.dispose(); mat.dispose(); if (dmat) dmat.dispose(); };
  ctx.onCleanup(remove);
  return {
    to(v, seconds = 0.8) {
      target = Math.max(0, Math.min(1, v));
      rate = 1 / Math.max(0.05, seconds);
      if (ctx.skipping) { level = target; mat.opacity = level * peak; if (dmat) dmat.opacity = level * peak * 0.45; }
    },
  };
}
