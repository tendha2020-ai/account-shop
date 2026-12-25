// nights/common.js — the shared ritual of a night on Larkspur Ward, as reusable async pieces.
//
// ============================================================================================================
// HOW TO WRITE A NIGHT
// ============================================================================================================
// A night is `export async function run(ctx)` in js/nights/nightN.js. story.js builds `ctx` (read its header:
// every helper is listed there), shows the night card, runs your function and, when it RETURNS, fades out and
// starts the next night. Quitting / restarting cancels ctx.scope: everything awaited through ctx simply never
// resumes, and story.js puts doors, lights, lamps, props, actors, loops and the player back. So:
//
//   1. Await ONLY ctx helpers (ctx.sleep / until / say / tap / near / walk / fade …). A promise from anywhere else
//      (actor.goTo, hud.showNote, audio.voice) goes through `await ctx.wait(promise, timeoutSeconds?)`, or the
//      script will carry on after the night has been stopped. Never setTimeout.
//   2. Spawn through ctx: ctx.spawn('dani') (→ ctx.cast.dani), ctx.prop('mint', { at: 'bed1_locker', y: 0.8 }),
//      ctx.loop('monitor_beep', { at: 'bed1_monitor' }), ctx.door('d_room8', { locked: true }), ctx.light('R8', false),
//      ctx.lamp('bed2', 'red'). All of it is undone for you. Anything else you change: ctx.onCleanup(() => undo).
//   3. The ward may be undressed. Props are looked up by id and may be missing: ctx.api('drug_fridge')?.setOpen(1).
//      For places always give the prop id AND the anchor: ctx.tap({ at: ['chart_bed4', 'bed4_foot'], … }).
//   4. One objective at a time, and no task can fail. Every wait that is not the objective itself needs a
//      timeout or fallback: ctx.near(x, 3, { timeout: 8 }), ctx.lookAt(thing, { fallback: 6 }) (resolves false),
//      ctx.walk(actor, to) (teleports when the path fails). Never say a line that claims the player saw
//      something unless lookAt() returned true.
//   5. Lines are text.js ids: await ctx.say(['N2-03', 'N2-04']). They queue (never overlap); { wait: false }
//      lets the player get on with the job while people talk. The speaker's actor is ctx.cast[...] automatically.
//   6. The clock: ctx.gates([...]) lists the night's task times; ctx.clock('22:40') snaps at the end of a task;
//      it creeps by itself in between and holds at 03:06 until you ctx.clock('03:07', { tick: true }).
//   7. Call ctx.mark('label', { at: 'anchor' }) at the start of each beat: __dgit.skipTo('label') restarts the
//      night fast-forwarded to it (waits resolve at once, taps complete themselves, actors teleport), which is
//      also how you test a late beat without playing the night. Keep world changes OUT of `if (!ctx.skipping)`.
//   8. Build the night from the pieces below, in this order (each sets its own objective and waypoint):
//
//        export async function run(ctx) {
//          const R = ritual(ctx);                       // the same functions with ctx bound
//          ctx.gates(['20:50', '21:00', '22:40', …]);
//          const { dani } = await R.arrive({ lines: ['N2-01'] });        // dresses the ward: applyNightState(n)
//          await R.clockIn({ tableau: (ctx) => { … Gideon down the hall … }, lines: ['N2-02'] });
//          await R.handover({ lines: ['N2-03', 'N2-04'] });
//          await R.obsRound([2, 4, 6, 8], (bed, phase) => { if (phase === 'obs') ctx.say(OBS_LINES[bed], { wait: false }); },
//                           { from: '21:30', to: '22:40' });
//          await R.drugFridge(11);  await R.trayToCounter({ lines: ['N2-17'] });  await R.blackLid(8, 'leave');
//          await R.mortuaryRun({ onArrive, onSigned, onReturn });
//          await R.teaAtThree({ … });   await R.lightsToDay(reveal);   await R.clockOut({ lines });   await R.goHome();
//        }
//
//   Need something on the ward BEFORE the fade-in (the check-in tableau, a prop, Gideon)? Dress first, then arrive:
//        R.applyNightState();   …stage it…   const { dani } = await R.arrive({ state: false, lines: [...] });
//   Doors that answer in words: `refuse(ctx, 'd_lift', SPECIAL.liftNotTasked)` (a locked door hides canOpen strings).
//   Patients keep their signature pose until their obs are signed, then re-pose whenever unseen for 20 s
//   (actor.repose = false stops it; actor.poses = [...] limits it). Mr. Okoro writes with `okoroWrites(ctx, 'N2-10')`.
//   Dani between tasks: `daniTo(ctx, spot)`; she belongs on the Room 9 side of Casey (`eastOf(ctx, 1.6)`).
//   Gideon is not on the ward outside scripted beats: ctx.spawn('gideon', null, anchor) … ctx.despawn('gideon').
//   Room 9: story.js arms the outer door as "Locked. (Good.)" / "Listen" every night; `room9Window(ctx, …)` opens
//   the N2–N4 window (two-step prompt, 1.5 s holds, the early ending).
// ============================================================================================================

import { cue, fx, key, over, sound } from './stage.js';
import { THREE, G, events, clamp, angleDelta } from '../core.js';
import * as TEXT from '../text.js';
import { BEDS } from '../leveldata.js';

const { OBJ, PROMPTS, SPECIAL, LOOKS } = TEXT;
const N = 0, W = Math.PI / 2, E = -Math.PI / 2, S = Math.PI;

/** Where things are when the dressing has not said otherwise (metres, level 4). */
export const SPOTS = {
  kioskScreen: new THREE.Vector3(12, 1.15, 14.4),        // the TIMEKEEPER on its pedestal
  daniKiosk: { x: 11.75, z: 12.95, yaw: 2.2 },            // by the kiosk, the Room 9 side of whoever taps in
  daniCounter: { x: 13.0, z: 10.85, yaw: S },             // behind the station counter, facing the hall
  daniHallTreat: { x: 19.3, z: 13.3, yaw: W },            // in the hall by the treatment room, facing west
  daniPorthole: { x: 8.78, z: 20.05, yaw: W },            // behind the north porthole of the ward doors, face in the glass
  daniDoors: { x: 9.9, z: 20.3, yaw: W },                 // inside the ward doors, seeing you off
  daniStaffDoor: { x: 7.05, z: 14.6, yaw: -0.5 },         // just inside the staff-room door, holding it for you
  liftButtons: new THREE.Vector3(53.35, 1.3, 20.35),      // the floor buttons inside the car on level 4
  liftButtonsB: new THREE.Vector3(122.35, 1.3, 12.85),    // … and in the basement
};

/* ============================================================================================================
 * THE WARD, NIGHT BY NIGHT (design spec D, "Changed since last night"; spec I, "Always slightly wrong")
 * ========================================================================================================== */

/**
 * World state at 20:47 for each night. applyNightState(ctx, n) turns this into props, lights, patients and sound.
 *   weather / ambience        audio.setWeather / setAmbience
 *   hall { dead, flicker }    hall panels dead from the east; the panel number that flickers
 *   dark [fixture ids]        emptied bays: their panels are off (their call lamps simply never light)
 *   patients { id: bed | { bed, variant, sit, pose } }     who is alive tonight and where
 *   beds { n: ward_bed state }                              'made' | 'occupied' | 'rumpled' | 'stripped' | 'flat'
 *   curtains { n: 0..1 }      how far each bed's curtain is OPEN (default 1)
 *   headsEast                 sleeping heads turned toward Room 9 (from Tuesday)
 *   (ctx.ward after applying: { monitors: { bed: loop }, byBed: { bed: actor }, vent, oxygen, mint })
 *   wheelchair { at, yaw }    where the wandering wheelchair stands
 *   mint { bed, kind }        the mint on tonight's victim's locker: 'mint' | 'humbug' | 'wrapper'
 *   board, fridge             whiteboard key (text.js BOARD), insulin vials in the fridge
 *   drawer [types]            what the station's belongings drawer has collected
 *   corkboard [items]         notices added to the staff-room corkboard
 *   doors { id: ctx.door opts }
 *   ventilator, oxygen        Room 8's ventilator / Bay C's oxygen still running
 *   extra(ctx)                anything that does not fit the table (N4 has the most)
 */
export const NIGHT_STATE = {
  1: {
    weather: 'dry', ambience: 'calm', hall: { dead: 0, flicker: 10 }, dark: [],
    patients: { pym: 1, edie: 2, okoro: 4, aggie: 6, unknown: 8 },
    beds: { 1: 'occupied', 2: 'occupied', 3: 'stripped', 4: 'occupied', 5: 'stripped', 6: 'occupied', 8: 'occupied' },
    headsEast: false, wheelchair: { at: 'wheelchair_store' }, mint: { bed: 1, kind: 'mint' },
    board: 1, fridge: 12, drawer: [], corkboard: [], ventilator: true, oxygen: true,
    doors: { d_treat: { locked: true } },
  },
  2: {
    weather: 'drizzle', ambience: 'uneasy', hall: { dead: 1, flicker: 0 }, dark: [],
    patients: { edie: 2, okoro: 4, aggie: 6, unknown: 8 },
    beds: { 1: 'rumpled', 2: 'occupied', 3: 'stripped', 4: 'occupied', 5: 'stripped', 6: 'occupied', 8: 'occupied' },
    headsEast: true, wheelchair: { at: 'wheelchair_bay_a', yaw: E }, mint: { bed: 8, kind: 'mint' },
    board: 2, fridge: 11, drawer: [], corkboard: ['review'], ventilator: true, oxygen: true,
    doors: { d_treat: { locked: true } },
    mortuary: 2,
  },
  3: {
    weather: 'rain', ambience: 'uneasy', hall: { dead: 2, flicker: 8 }, dark: [],
    patients: { edie: { bed: 2, pose: 'sleep' }, okoro: 4, aggie: 6 },
    beds: { 1: 'stripped', 2: 'occupied', 3: 'stripped', 4: 'occupied', 5: 'stripped', 6: 'occupied', 8: 'rumpled' },
    headsEast: true, wheelchair: { at: 'wheelchair_bay_b', yaw: E }, mint: { bed: 2, kind: 'wrapper' },
    board: 3, fridge: 10, drawer: ['teeth_cup'], corkboard: ['review'], ventilator: false, oxygen: true,
    doors: { d_treat: { locked: true }, d_room8: { open: true, instant: true } },
    bankSheet: true, mortuary: 3,
  },
  4: {
    weather: 'storm', ambience: 'dread', hall: { dead: 3, flicker: 7 }, dark: ['BA1', 'BA2', 'R8'],
    patients: { okoro: 4, aggie: { bed: 6, variant: 'coat', sit: true } },
    beds: { 1: 'stripped', 2: 'stripped', 3: 'stripped', 4: 'occupied', 5: 'stripped', 6: 'made', 8: 'stripped' },
    headsEast: true, wheelchair: { at: 'wheelchair_bay_c', yaw: E }, mint: { bed: 6, kind: 'humbug' },
    board: 4, fridge: 9, drawer: ['teeth_cup', 'medal', 'slipper'], corkboard: ['review'], ventilator: false, oxygen: true,
    doors: { d_treat: { locked: true }, d_store_n: { open: true, instant: true } },
    bankSheet: true, tv: 'static', dayChairs: 'stacked', storeDummy: true, bath: { water: 1.05, running: true },
  },
  5: {
    weather: 'storm', ambience: 'dread', hall: { dead: 5, flicker: 5 }, dark: ['BA1', 'BA2', 'R8', 'BC1', 'BC2'],
    patients: { okoro: 4 },
    beds: { 1: 'stripped', 2: 'stripped', 3: 'stripped', 4: 'occupied', 5: 'stripped', 6: 'rumpled', 8: 'stripped' },
    headsEast: true, wheelchair: { at: { x: 33.2, z: 12.6 }, yaw: N }, mint: { bed: 4, kind: 'wrapper' },
    board: 5, fridge: 8, drawer: ['teeth_cup', 'medal', 'slipper'], corkboard: ['review'], ventilator: false, oxygen: false,
    doors: { d_treat: { locked: true }, d_station_treat: { locked: false, open: true, instant: true } },
    bankSheet: true, tv: 'off', dayChairs: 'stacked',
  },
};

/** Beds that have a heart monitor (contract: monitor_bed{n}). */
const MONITOR_BEDS = [1, 2, 4, 6, 8];
const MONITOR_RATE = { 1: 1.08, 2: 0.96, 4: 1.0, 6: 1.14, 8: 1.2 };     // each heart keeps its own time

/**
 * Dress the ward for night n (default: ctx.night): weather, mood, hall lights, dark bays, patients in their beds,
 * bed states, curtains, the wheelchair, the victim's mint, whiteboard, fridge count, belongings drawer, corkboard,
 * door locks, the ward's sound bed (one monitor beep per occupied bed, ventilator, oxygen, the tap, the wall clocks).
 * Everything is night-scoped and every prop is optional. Returns the state row. Call it once, before the fade-in
 * (arrive() does). Scripts change things later with the same ctx calls.
 */
export function applyNightState(ctx, n = ctx.night) {
  const st = NIGHT_STATE[n] || NIGHT_STATE[1];
  const level = ctx.level;
  ctx.state = st;
  ctx.ward = ctx.ward || { monitors: {}, byBed: {}, vent: null, oxygen: null, mint: null };

  ctx.weather(st.weather);
  ctx.ambience(st.ambience, 3);
  ctx.lights.setHall(st.hall.dead, st.hall.flicker, { instant: true });
  ctx.lights.eve({ instant: true });
  for (const id of st.dark || []) ctx.light(id, false, { instant: true });
  ctx.light('R9_in_use', false, { instant: true });

  // doors: the lift, the fire stair and the ward doors answer in words (spec C, door schedule)
  refuse(ctx, 'd_lift', SPECIAL.liftNotTasked);
  ctx.door('d_lift_b', { locked: true });
  refuse(ctx, 'd_stair_b', SPECIAL.stairB);
  for (const id in st.doors || {}) ctx.door(id, st.doors[id]);

  // beds, curtains, monitors
  for (const b in st.beds) {
    const api = ctx.api('bed' + b);
    if (api && api.setState) api.setState(st.beds[b]);
    const cur = ctx.api('curtain_bed' + b);
    if (cur && cur.setOpen) cur.setOpen(st.curtains && st.curtains[b] != null ? st.curtains[b] : 1, true);
    const chart = ctx.api('chart_bed' + b);
    if (chart && chart.setSigned) chart.setSigned(false);
  }
  const occupied = new Set();
  for (const id in st.patients) {
    const spec = typeof st.patients[id] === 'object' ? st.patients[id] : { bed: st.patients[id] };
    occupied.add(spec.bed);
    const a = ctx.spawn(id, spec.variant || null, null);
    if (!a) continue;
    if (spec.sit) {                                         // dressed, sitting on the edge of the made bed
      const b = BEDS[spec.bed];
      a.place({ x: b.x + 0.42, z: b.z + 0.25 }, { yaw: E, y: 0.14 });
      a.setAnim('sit', { fade: 0 });
      a.solid = false;
    } else {
      if (a.inBed) a.inBed(spec.bed, spec.pose || undefined);
      a.headTurn = st.headsEast && BEDS[spec.bed] && BEDS[spec.bed].head === 'n' ? 0.9 : 0;
      a.repose = false;            // as you know them until their obs are done; after that they are never quite as you left them
    }
    ctx.ward.byBed[spec.bed] = a;
  }
  for (const b of MONITOR_BEDS) {
    const on = occupied.has(b);
    const mon = ctx.api('monitor_bed' + b);
    if (mon && mon.setState) mon.setState(on ? 'normal' : 'off');
    if (on) ctx.ward.monitors[b] = ctx.loop('monitor_beep', { at: ['monitor_bed' + b, 'bed' + b + '_monitor'], volume: 0.3, rate: MONITOR_RATE[b] });
  }
  { const v = ctx.api('ventilator_bed8'); if (v && v.setOn) v.setOn(!!st.ventilator); }
  if (st.ventilator) ctx.ward.vent = ctx.loop('ventilator', { at: ['ventilator_bed8', 'bed8_monitor'], volume: 0.6 });
  { const o = ctx.api('oxygen_bed6'); if (o && o.setOn) o.setOn(!!st.oxygen); }
  if (st.oxygen) ctx.ward.oxygen = ctx.loop('oxygen_hiss', { at: ['oxygen_bed6', 'bed6_locker'], volume: 0.5 });
  ctx.loop('drip', { at: 'bath_tap', volume: 0.5 });
  ctx.loop('clock_tick', { at: ['hall_clock'], y: 2.1, volume: 0.6 });
  ctx.loop('clock_tick', { at: ['staff_clock'], y: 2.1, volume: 0.6 });
  ctx.loop('fridge_hum', { at: ['drug_fridge', 'fridge'], y: 0.5, volume: 0.5 });

  // the wheelchair and the mint
  if (st.wheelchair) ctx.wheelchair(st.wheelchair.at, { yaw: st.wheelchair.yaw });
  if (st.mint) ctx.ward.mint = placeMint(ctx, st.mint.bed, st.mint.kind);

  // the station
  { const b = ctx.api('whiteboard'); if (b && b.setLines) b.setLines(TEXT.boardLines(st.board)); }
  { const f = ctx.api('drug_fridge'); if (f) { f.setCount && f.setCount(st.fridge); f.setOpen && f.setOpen(0, true); } }
  { const d = ctx.api('drawer_unit'); if (d) { d.setItems && d.setItems(1, st.drawer || []); d.setOpen && (d.setOpen(0, 0, true), d.setOpen(1, 0, true)); } }
  { const c = ctx.api('call_panel'); if (c && c.cancel) c.cancel(); }
  { const s = ctx.api('switch_panel'); if (s && s.setDay) s.setDay(false); }
  { const k = ctx.api('key_hook'); if (k && k.setKey) k.setKey(true); }
  { const r = ctx.api('reader_d_treat'); if (r) { r.setText && r.setText('TAP BADGE'); r.setLed && r.setLed('red'); } }
  { const r = ctx.api('reader_d_9_outer'); if (r) { r.setText && r.setText('ESTATES \u2014 LOCKED'); r.setLed && r.setLed('red'); } }
  { const cb = ctx.api('corkboard'); if (cb) { for (const it of ['review']) { if ((st.corkboard || []).includes(it)) { cb.has && !cb.has(it) && cb.addNotice && cb.addNotice(it); } else cb.removeNotice && cb.removeNotice(it); } } }
  if (st.bankSheet && !ctx.propGroup('bank_sheet')) ctx.prop('bank_sheet', { at: 'bank_sheet', id: 'bank_sheet', y: 1.1 });
  if (st.mortuary && TEXT.MORTUARY_CARDS[st.mortuary]) {
    const m = ctx.api('mort_fridge');
    if (m && m.setCard) TEXT.MORTUARY_CARDS[st.mortuary].forEach((text, i) => m.setCard(i, text));
  }

  // day room, store, bathroom (Thursday and Friday)
  { const tv = ctx.api('tv'); if (tv && tv.setState) tv.setState(st.tv || 'off'); }
  if (st.tv === 'static') ctx.loop('tv_static', { at: ['tv'], y: 1.6, volume: 0.5 });
  if (st.dayChairs === 'stacked' && level) {
    for (let i = 1; i <= 8; i++) { const g = ctx.propGroup('day_chair_' + i); if (g) { ctx.touch(g); g.visible = false; } }
    ctx.prop('chair_stack', { at: { x: 16.2, z: 16.2 }, opts: { count: 4 } });
    ctx.prop('chair_stack', { at: { x: 17.1, z: 16.2 }, opts: { count: 3 } });
    if (st.tv === 'static') ctx.prop('high_chair', { at: 'tv_chair', rot: E });       // the one that faces the static
  }
  if (st.storeDummy) {
    ctx.prop('wheelchair', { at: 'store_dummy', rot: N, id: 'dummy_chair' });
    ctx.prop('resus_dummy', { at: 'store_dummy', rot: N, y: 0.5, opts: { pose: 'sit' } });
    const d = ctx.propGroup('resus_dummy'); if (d) { ctx.touch(d); d.visible = false; }
  }
  if (st.bath) {
    const b = ctx.api('bath');
    if (b) { b.setWater && b.setWater(st.bath.water); b.setRunning && b.setRunning(!!st.bath.running); }
    if (st.bath.running) ctx.ward.bath = ctx.loop('bath_run', { at: 'bath_tub', volume: 0.8 });
    ctx.prop('floor_wet', { at: { x: 31.5, z: 14.75 }, opts: { w: 1.3, d: 0.8, seed: 4 } });        // creeping under the door
  }
  placeReadables(ctx, n);
  if (typeof st.extra === 'function') st.extra(ctx);
  events.emit('story:state', { night: n });
  return st;
}

/**
 * Things that can be read on any night ("Read"): { id, at: [prop id, anchor], doc: 'DOC-nn' | [docs cycled], from, to, y }.
 * They sit below task prompts (priority 0), so they never get in the way of the job.
 */
export const READABLES = [
  { id: 'read_locker6', at: ['locker6_note', 'locker6'], doc: 'DOC-01', y: 1.5 },
  { id: 'read_notices', at: ['lobby_notice_noro', 'lobby_notice_closed'], doc: 'DOC-03', y: 1.5 },
  { id: 'read_corkboard', at: ['corkboard'], doc: ['DOC-04'], to: 1, y: 1.5 },
  { id: 'read_corkboard', at: ['corkboard'], doc: ['DOC-05', 'DOC-04'], from: 2, y: 1.5 },        // S22: the review notice
  { id: 'read_board', at: ['whiteboard', 'board'], doc: 'BOARD', y: 1.6 },
  { id: 'read_dial', at: ['station_phone'], doc: 'DOC-14', y: 1.15 },
  { id: 'read_leaflet', at: ['rel_leaflets'], doc: 'DOC-10', y: 1.3 },
];

/** Register tonight's readables (applyNightState does). */
export function placeReadables(ctx, n = ctx.night) {
  for (const r of READABLES) {
    if ((r.from && n < r.from) || (r.to && n > r.to)) continue;
    const at = ctx.pos(r.at, r.y);
    if (!at) continue;
    let i = 0;
    ctx.tap({
      id: r.id, at, prompt: PROMPTS.read, priority: 0, radius: 1.9, angle: 0.4, once: false,
      onUse: () => {
        const docs = Array.isArray(r.doc) ? r.doc : [r.doc];
        const d = docs[i++ % docs.length];
        ctx.doc(d === 'BOARD' ? TEXT.boardNote((ctx.state && ctx.state.board) || n) : d);
      },
    });
  }
}

/**
 * A door that answers in words instead of opening: the prompt reads `text` and using it only rattles the handle.
 * (door.canPlayerOpen strings are hidden behind "Locked." on a locked door, so this uses the prompt override.)
 */
export function refuse(ctx, doorId, text) {
  return ctx.door(doorId, { locked: true, open: false, prompt: text, canOpen: null, onUse: (d) => { d.rattle('player'); return true; } });
}

/** The top of bed n's locker / table: where cups and mints are put down. */
export function lockerTop(ctx, bed) {
  const g = ctx.propGroup('locker_bed' + bed);
  const p = ctx.pos(['locker_bed' + bed, 'bed' + bed + '_locker'], 0.82);
  if (g && p) { const box = new THREE.Box3().setFromObject(g); if (Number.isFinite(box.max.y)) p.y = clamp(box.max.y + 0.005, 0.5, 1.2); }
  return p;
}

/** A mint ('mint' | 'humbug' | 'wrapper') on a bed's locker, with the look prompt "Not yours.". Returns the prop. */
export function placeMint(ctx, bed, kind = 'mint') {
  const p = lockerTop(ctx, bed);
  if (!p) return null;
  const g = ctx.prop('mint', { at: { x: p.x - 0.08, z: p.z + 0.06 }, y: p.y, rot: 0.6, opts: { humbug: kind === 'humbug', wrapper: kind === 'wrapper' } });
  const at = new THREE.Vector3(p.x - 0.08, p.y + 0.06, p.z + 0.06);
  let busy = false;
  ctx.tap({
    id: 'mint_bed' + bed, at, prompt: LOOKS.mint, priority: 1, radius: 1.7, angle: 0.3, once: false, enabled: () => !busy,
    onUse: () => {                     // a hand goes out, the wrapper crinkles, and it is put back a little crooked
      busy = true;
      ctx.sound('wrapper', { pos: at, volume: 0.6 });
      if (g) { ctx.touch(g); g.rotation.y += 0.5; }
      ctx.look(LOOKS.mint, 2.2).then(() => { busy = false; });
    },
  });
  return g;
}

/* ============================================================================================================
 * PEOPLE
 * ========================================================================================================== */

/** A free standing point `dist` metres east of the player (the Room 9 side), falling back to wherever is free. */
export function eastOf(ctx, dist = 1.6) {
  const p = ctx.player, w = G.world;
  for (const [dx, dz] of [[dist, 0], [dist, 0.7], [dist, -0.7], [dist * 0.7, 1.1], [dist * 0.7, -1.1], [0, dist], [0, -dist], [-dist, 0]]) {
    const x = p.pos.x + dx, z = p.pos.z + dz;
    if (!w || (w.circleFree(x, z, 0.4) && w.segmentClear(p.pos.x, p.pos.z, x, z))) return { x, z, yaw: Math.atan2(-(p.pos.x - x), -(p.pos.z - z)) };
  }
  return { x: p.pos.x, z: p.pos.z };
}

/** Send Dani somewhere and have her turn to the player when she gets there. Not awaited unless you await it. */
export async function daniTo(ctx, spot, opts = {}) {
  const dani = ctx.cast.dani;
  if (!dani) return false;
  if (dani.bedPose == null && dani.character && dani.character.anim === 'sit') dani.setAnim('idle');
  const ok = await ctx.walk(dani, spot, opts);
  if (opts.face !== false && !ctx.skipping) dani.face && ctx.wait(dani.face(opts.face || 'player', 0.4), 1.5);
  return ok;
}

/**
 * Mr. Okoro writes: the pad on his table shows the line's words (text.js LINES[id].pad) and the line is "said" as a
 * pad subtitle. Returns the say() promise.   okoroWrites(ctx, 'N2-10', { wait: false })
 */
export function okoroWrites(ctx, id, opts = {}) {
  const e = TEXT.line(id);
  const api = ctx.api('pad_bed4');
  if (e && e.pad && api && api.setText) api.setText(e.pad);
  if (e && e.pad) ctx.cast?.okoro?.items?.padWrite?.(e.pad);            // …and on the one he holds up
  ctx.sound('pencil', { at: 'bed4_side', y: 0.95, volume: 0.9 });       // he never speaks: you hear him write
  return ctx.say(id, opts);
}

/** Walk an actor toward the player and stop `dist` short (with a time limit; she speaks from where she got to). */
export async function approach(ctx, actor, dist = 2.4, timeout = 7) {
  if (!actor || ctx.skipping) return;
  const stop = actor.follow('player', { distance: dist, speed: actor.walkSpeed || 1.6, haltWhenTargetHalts: false, waitBeyond: 0 });
  ctx.onCleanup(stop);
  await ctx.until(() => actor.distToPlayer() < dist + 0.6, timeout);
  stop();
}

/* ---- nobody jumps or vanishes in the picture (the emote camera sees behind you, and a dance can last) ---- */

/** From one place and pose to another in a moment: (x, z, yaw, y) slide while the body changes. */
async function shift(ctx, a, to, anim, seconds) {
  const x = a.pos.x, z = a.pos.z, y = a.y, yaw = a.yaw, dy = angleDelta(yaw, to.yaw);
  a.setAnim(anim, { fade: seconds });
  await over(ctx, seconds, (k) => { const e = k * k * (3 - 2 * k); a.place({ x: x + (to.x - x) * e, z: z + (to.z - z) * e }, { yaw: yaw + dy * e, y: y + (to.y - y) * e }); });
}
/** Turn round and sit down: `where` is the seat. */
export async function sitDown(ctx, a, where, { yaw, y = 0, seconds = 0.7 } = {}) {
  const s = ctx.stand(where), to = { x: s.x, z: s.z, yaw: yaw ?? s.yaw ?? a.yaw, y };
  if (!ctx.skipping) await ctx.wait(a.face(to.yaw, 0.6), 2);
  await shift(ctx, a, to, 'sit', seconds);
}
/** Out of a bed whose head is at the wall, with somebody watching: up on the edge, then on her feet beside it. */
export async function getUp(ctx, a, bed) {
  const b = BEDS[bed], s = ctx.stand('bed' + bed + '_side');
  const from = { x: a.pos.x, z: a.pos.z, yaw: a.yaw, y: a.y };
  a.outOfBed(null, 'sit', 1.1);
  a.place(from, { yaw: from.yaw, y: from.y });
  await shift(ctx, a, { x: b.x + 0.42, z: b.z + 0.25, yaw: E, y: 0.14 }, 'sit', 1.1);
  await ctx.sleep(0.3);
  await shift(ctx, a, { x: s.x, z: s.z, yaw: E, y: 0 }, 'idle', 0.7);
  a.teleport({ x: s.x, z: s.z }, E);
}
/** He leaves the ward, but never while somebody looks: whoever keeps him in view sees him walk on, by the south corridor and back, until he is out of it. */
export async function walkOff(ctx, a, { speed = 1, anim, seen } = {}) {
  const here = () => ctx.cast[a.id] === a, at = new THREE.Vector3(), ring = ['sl_s', 's_store', 's_day', 'wl_s'];
  const inView = seen || (() => ctx.player.canSee(at.set(a.pos.x, 1.4, a.pos.z), 60));
  let t = 0, i = a.pos.x > 28 ? 0 : 3, d = i ? -1 : 1;
  const gone = () => { t = !here() || fx.fade > 0.98 ? 1 : inView() ? 0 : t + G.dt; return t > 0.4; };
  let ok = await ctx.until(gone, 3);
  while (!ok && !ctx.skipping) {
    i += d; if (i === 0 || i === 3) d = -d;
    let there = false;
    ctx.wait(a.goTo(ring[i], anim ? { speed, anim } : { speed })).then(() => { there = true; });
    await ctx.until(() => gone() || there);
    ok = t > 0.4;
    if (!ok) await ctx.sleep(0.5);
  }
  if (here()) ctx.despawn(a.id);
}

/* ============================================================================================================
 * THE RITUAL
 * ========================================================================================================== */

/** Run a list of line ids and hooks in order: ['N1-01', async (ctx) => {…}, 'N1-02']. */
export async function play(ctx, lines, opts) {
  for (const l of lines || []) {
    if (typeof l === 'function') await l(ctx);
    else await ctx.say(l, opts);
  }
}

/**
 * Night start. Dresses the ward (applyNightState), puts the player at the stair door and Dani behind the ward-door
 * porthole; when the night card has gone the picture fades in, she waves, opens the doors, says `lines` and walks
 * to the kiosk. Once the player is through, the doors shut and answer "You're on shift till seven." until goHome().
 *   opts { wave = true, lines = [] (ids / hooks), variant = null (Dani's outfit), state = true, daniTo = SPOTS.daniKiosk }
 * Returns { dani, state }.
 */
export async function arrive(ctx, { wave = true, lines = [], variant = null, state = true, daniTo: goal = SPOTS.daniKiosk } = {}) {
  const st = state ? applyNightState(ctx) : ctx.state;
  const p = ctx.player;
  p.teleport('spawn');
  // co-op: each game steps its own player in at spawn + OFFSET[slot] (CONTRACT5 §4; slot 0 on the spot, slot 1 where
  // the duo guest always stood), so nobody starts inside anybody
  if (ctx.duo && ctx.landing) {
    const g = ctx.landing(p.pos.x, p.pos.z);
    if (g && (g.x !== p.pos.x || g.z !== p.pos.z)) p.teleport({ x: g.x, z: g.z }, p.yaw);
  } else if (ctx.duo && G.net && G.net.isGuest) {
    const w = G.world, x0 = p.pos.x, z0 = p.pos.z;
    for (const [dx, dz] of [[0.6, 0.9], [0.6, -0.9], [1.0, 0]]) {
      const x = x0 + dx, z = z0 + dz;
      if (!w || ((!w.circleFree || w.circleFree(x, z, 0.3)) && (!w.segmentClear || w.segmentClear(x0, z0, x, z)))) { p.teleport({ x, z }, p.yaw); break; }
    }
  }
  const dani = ctx.spawn('dani', variant, SPOTS.daniPorthole);
  if (dani) dani.teleport(SPOTS.daniPorthole, W);
  ctx.door('d_ward', { locked: false, open: false, instant: true });
  refuse(ctx, 'd_stair_a', TEXT.wardDoorText(ctx.night));
  await ctx.cardDone;
  ctx.mark('arrive', { at: 'spawn' });
  ctx.fade(0, 1.8);
  ctx.tutorial('move', 6);
  if (dani) {
    if (wave) { dani.setAnim('wave'); dani.lookAt('player'); await ctx.sleep(2.4); }
    else await ctx.sleep(1.2);
    ctx.door('d_ward', { open: true, by: 'dani' });
    dani.setAnim('idle');
  } else ctx.door('d_ward', { open: true });

  // on shift: the doors close behind you and stay closed
  ctx.until(() => p.room && p.room !== 'lift_lobby' && p.pos.x > 9.2).then(() => {
    ctx.door('d_ward', { open: false, canOpen: () => TEXT.wardDoorText(ctx.night) });
  });
  await play(ctx, lines);
  if (dani) daniTo(ctx, goal);
  return { dani, state: st };
}

/** The kiosk's tap point: the prop when it is there, else where the contract says it stands. */
export function kioskPos(ctx) { return ctx.propGroup('kiosk') ? ctx.pos('kiosk', 1.15) : SPOTS.kioskScreen.clone(); }

/**
 * "Clock in." Tap the badge at the kiosk → opts.tableau(ctx) stages what is seen down the hall behind the text
 * (it runs before the terminal opens and must not wait on the player) → the terminal (stays until tapped) →
 * 20:50 → opts.lines.
 *   opts { tableau, lines = [], terminal = ctx.night (or a line array), after(ctx) }
 */
export async function clockIn(ctx, { tableau = null, lines = [], terminal = null, after = null } = {}) {
  ctx.mark('clockin', { at: { x: 9.6, z: 15.4, yaw: N } });
  const at = kioskPos(ctx);
  ctx.objective(OBJ.clockIn, at);
  await ctx.tap({ id: 'kiosk', at, prompt: PROMPTS.tapBadge, radius: 2.2 });
  const k = ctx.api('kiosk');
  const day = TEXT.DAYS[ctx.night] || TEXT.DAYS[1];
  ctx.sound('reader_ok', { pos: at });
  if (k) { k.flash && k.flash(0.5); k.setScreen && k.setScreen(['WREN, C.', 'CLOCK IN', day.abbr + ' 20:47']); }
  ctx.objective(null);
  if (tableau) await tableau(ctx);
  await ctx.sleep(0.35);
  await ctx.terminal(terminal || ctx.night);
  ctx.sound('clock_in', { pos: at, volume: 0.8 });
  ctx.clock('20:50');
  ctx.after(4, () => { if (k && k.setScreen) k.setScreen(undefined); });
  if (after) await after(ctx);
  await play(ctx, lines);
}

/**
 * "Meet Dani at the board." Dani walks to the whiteboard; when the player joins her she says `lines` (ids / hooks).
 * Then the clock goes to 21:00.   opts { lines = [], before(ctx) (runs when the player arrives, before the lines) }
 */
export async function handover(ctx, { lines = [], before = null } = {}) {
  ctx.mark('handover', { at: 'stFront' });
  ctx.objective(OBJ.meetDani, ['whiteboard', 'board_view']);
  daniTo(ctx, 'dani_board');
  // she starts as soon as you are in the station with her (no need to stand on a spot)
  // duo: either of you (both sims see the same partner, so both pass this together; catch-up stays a fallback)
  await ctx.until(() => ctx.players.some((q) => q && q.pos && q.room === 'nurses_station' && q.pos.z < 11.3));
  ctx.objective(OBJ.meetDani, null);
  ctx.waypoint(null);
  if (before) await before(ctx);
  await play(ctx, lines);
  ctx.clock('21:00');
}

/**
 * "Obs round: {n} left." At each bed in `beds`, in any order: hold 2 s on the monitor ("Take obs (hold)"), then tap
 * the chart at the foot ("Sign chart" → C.W.). Bed lamps glow amber until their bed is done and the diamond sits on
 * the nearest bed left.
 *   perBedHook(bed, phase, ctx)  phase 'obs' (the hold completed: say the patient's lines here, { wait: false })
 *                                or 'signed'. Return a promise from 'obs' to hold the chart back until it settles.
 *   opts { from = '21:00', to = '22:40' (the clock steps evenly, one step per signed chart), hold = 2, mark = 'obs' }
 */
export async function obsRound(ctx, beds, perBedHook = null, { from = '21:00', to = '22:40', hold = 2, mark = 'obs' } = {}) {
  ctx.mark(mark, { at: 'h_a' });
  let left = beds.length;
  const t0 = TEXT && from ? toMin(from) : 0, t1 = toMin(to);
  const targets = new Map();
  const refresh = () => { ctx.objective(OBJ.obs(left)); ctx.waypoints([...targets.values()]); };
  const monitorAt = (b) => ['monitor_bed' + b, 'bed' + b + '_monitor'];
  const chartAt = (b) => ['chart_bed' + b, 'bed' + b + '_foot'];
  for (const b of beds) targets.set(b, ctx.pos(monitorAt(b), 1.3));
  refresh();
  await Promise.all(beds.map(async (b) => {
    ctx.lamp('bed' + b, 'amber');
    await ctx.tap({ id: 'obs_bed' + b, at: monitorAt(b), prompt: PROMPTS.takeObs, hold, y: 1.25, radius: 3.0 });     // reachable across the bed, from either side
    ctx.sound('beep', { at: monitorAt(b), volume: 0.6 });
    const r = perBedHook ? perBedHook(b, 'obs', ctx) : null;
    targets.set(b, ctx.pos(chartAt(b), 1.0));
    ctx.waypoints([...targets.values()]);
    if (r && typeof r.then === 'function') await ctx.wait(r, 30);
    await ctx.tap({ id: 'chart_bed' + b, at: chartAt(b), prompt: PROMPTS.signChart, y: 1.0, radius: 2.7 });
    const chart = ctx.api('chart_bed' + b);
    if (chart && chart.setSigned) chart.setSigned(true);
    ctx.sound('paper', { at: chartAt(b), volume: 0.7 });
    ctx.lamp('bed' + b, 'off');
    targets.delete(b);
    left--;
    // (never backwards: a slow first bed lets the creep run past this bed's share of the round)
    if (left > 0) { refresh(); ctx.clock(Math.max(Math.floor(ctx.minutes || 0), Math.round(t0 + (t1 - t0) * (beds.length - left) / beds.length)), { gate: t1 + 1 }); }
    if (perBedHook) perBedHook(b, 'signed', ctx);
    const pt = ctx.ward && ctx.ward.byBed && ctx.ward.byBed[b];
    if (pt && pt.repose === false) pt.repose = true;
  }));
  ctx.objective(null);
  ctx.clock(to);
}
const toMin = (hhmm) => { const m = /^(\d+):(\d+)$/.exec(hhmm); const h = +m[1]; return (h < 12 ? h + 24 : h) * 60 + +m[2]; };

/**
 * "Drug fridge: check, count, sign." Tap the badge on the treatment-room reader (Casey's badge, every night), tap
 * the fridge ("Count vials": `count` Actrapid), tap the log ("Sign log": tonight's row, C.W.), and — unless
 * { tray: false } (Friday) — "Take blue tray" off the top.
 *   opts { tray = true, onCount(ctx), onSigned(ctx) (e.g. N3: the earlier rows; return a promise to wait on it), mark = 'fridge' }
 * Returns { tray } (the carried prop, or null).
 */
export async function drugFridge(ctx, count, { tray = true, onCount = null, onSigned = null, mark = 'fridge' } = {}) {
  ctx.mark(mark, { at: 'h_treat' });
  const n = ctx.night;
  const door = ctx.door('d_treat', null);
  const readerAt = ['reader_d_treat', 'treat_reader'];
  const fridgeAt = ['drug_fridge', 'fridge'];
  let trayProp = null;
  if (tray) {
    const fp = ctx.pos(fridgeAt, 0.9), top = ctx.propGroup('drug_fridge') ? new THREE.Box3().setFromObject(ctx.propGroup('drug_fridge')).max.y : 0.9;
    trayProp = ctx.prop('blue_tray', { at: { x: fp.x, z: fp.z }, y: Number.isFinite(top) ? clamp(top + 0.21, 0.6, 1.35) : 1.1, rot: W, opts: { syringe: true } });
  }
  ctx.objective(OBJ.fridge, readerAt);
  if (door && door.locked) {
    await ctx.tap({ id: 'treat_reader', at: readerAt, prompt: PROMPTS.tapBadge, y: 1.25, radius: 2.2 });
    const r = ctx.api('reader_d_treat');
    if (r) { r.setText && r.setText(TEXT.READERS.treatment); r.setLed && r.setLed('green'); }
    ctx.sound('reader_ok', { at: readerAt });
    ctx.toast(TEXT.READERS.treatment, 2.6);
    ctx.flag('badgeOnFridgeLog', (ctx.flag('badgeOnFridgeLog') || 0) + 1);
    ctx.door('d_treat', { locked: false, open: true, by: 'player' });
  }
  ctx.waypoint(fridgeAt);
  await ctx.tap({ id: 'fridge', at: fridgeAt, prompt: PROMPTS.countVials, y: 1.0 });
  const f = ctx.api('drug_fridge');
  if (f) { f.setCount && f.setCount(count); f.setOpen && f.setOpen(1); }
  ctx.sound('click', { at: fridgeAt });
  ctx.toast(TEXT.FRIDGE_LOG.temp + '   ' + TEXT.FRIDGE_LOG.drug + ' \u00d7 ' + count, 2.6);
  if (onCount) await onCount(ctx);
  ctx.waypoint(['fridge_log']);
  await ctx.tap({ id: 'fridge_log', at: ['fridge_log'], prompt: PROMPTS.signLog, y: 1.25 });
  ctx.sound('paper', { at: ['fridge_log'] });
  const row = TEXT.FRIDGE_LOG.week[n - 1];
  ctx.toast((row ? row.day : '') + '  ' + TEXT.FRIDGE_LOG.temp + '  ' + TEXT.FRIDGE_LOG.drug + ' ' + count + '  ' + TEXT.FRIDGE_LOG.initials, 3);
  if (f && f.setOpen) f.setOpen(0);
  if (onSigned) await onSigned(ctx);
  if (trayProp) {
    ctx.waypoint(trayProp);
    await ctx.tap({ id: 'blue_tray', at: trayProp, prompt: PROMPTS.takeTray, y: undefined });
    ctx.hold(trayProp);
    ctx.item('tray', true);
    ctx.sound('pickup');
  }
  return { tray: trayProp };
}

/**
 * From Wednesday the fridge is done before you get there: tonight's row is written in your hand, the badge log has
 * your badge on it. Sets the treatment room up like that (door open, `count` vials, light on) with the log readable.
 *   opts { open = false (the fridge door stands open), door = true }
 */
export function fridgeDone(ctx, count, { open = false, door = true } = {}) {
  const f = ctx.api('drug_fridge');
  if (f) { f.setCount && f.setCount(count); f.setOpen && f.setOpen(open ? 1 : 0, true); }
  if (door) {
    ctx.door('d_treat', { locked: false, canOpen: null, prompt: null, onUse: null });
    if (open) { ctx.door('d_treat', { open: true, instant: true }); ctx.door('d_station_treat', { locked: false, open: true, instant: true }); }
  }
  const r = ctx.api('reader_d_treat');
  if (r) { r.setText && r.setText(TEXT.READERS.treatment); r.setLed && r.setLed('green'); }
  ctx.flag('badgeOnFridgeLog', (ctx.flag('badgeOnFridgeLog') || 0) + 1);
  ctx.flag('fridgeRowSigned' + ctx.night, true);
}
/** Tonight's row of the fridge log, as a toast. */
export function fridgeRow(ctx, count, seconds = 3) {
  const row = TEXT.FRIDGE_LOG.week[ctx.night - 1];
  ctx.toast((row ? row.day : '') + '  ' + TEXT.FRIDGE_LOG.temp + '  ' + TEXT.FRIDGE_LOG.drug + ' ' + count + '  ' + TEXT.FRIDGE_LOG.initials, seconds);
}

/**
 * "Take the blue tray to Dani." Dani waits behind the station counter; "Put down tray" on it. She says `lines`
 * and hands over the black-lidded cup (HUD icon; carried in the hand). The tray is gone from the counter within a
 * minute of the player leaving it.
 *   opts { tray (the prop from drugFridge), lines = [], cup = true }      Returns { cup }.
 */
export async function trayToCounter(ctx, { tray = null, lines = [], cup = true } = {}) {
  ctx.mark('tray', { at: 'h_treat' });
  const at = ctx.pos(['counter_tray'], 1.2);
  ctx.objective(OBJ.tray, at);
  daniTo(ctx, SPOTS.daniCounter);
  await ctx.tap({ id: 'counter_tray', at, prompt: PROMPTS.putDownTray, y: 1.2, radius: 2.3 });
  ctx.hold(null);
  ctx.item('tray', false);
  ctx.sound('cup_down', { pos: at });
  if (tray) {
    const top = ctx.propGroup('station_counter_1') ? 1.1 : 1.1;
    ctx.place(tray, at.x, top, at.z, 0.2);
    tray.visible = true;
    let away = 0;
    const stop = ctx.every(2, () => {
      const far = Math.hypot(ctx.player.pos.x - at.x, ctx.player.pos.z - at.z) > 7;
      away = far ? away + 2 : 0;
      if (away >= 20 && !ctx.player.canSee(at, 40)) { stop(); ctx.removeProp(tray); }
    });
  }
  ctx.objective(null);
  await play(ctx, lines);
  let cupProp = null;
  if (cup) {
    cupProp = ctx.prop('cup_lidded', { at: { x: at.x + 0.3, z: at.z }, y: 1.1, opts: { lid: 'black' } });
    ctx.hold(cupProp);
    ctx.item('cup', true);
    ctx.sound('pickup');
  }
  return { cup: cupProp };
}

/** Night 3: the count has been done, the row is written and signed. In your initials. Finding that is the whole job. */
export async function fridgeSigned(ctx, count) {
  ctx.mark('fridge', { at: 'h_treat' });
  fridgeDone(ctx, count, {});
  ctx.objective(OBJ.fridge, ['fridge_log']);
  await ctx.tap({ id: 'fridge_log', at: ['fridge_log'], prompt: PROMPTS.read, y: 1.25 });
  ctx.sound('paper', { at: ['fridge_log'] });
  ctx.objective(null);
  fridgeRow(ctx, count, 3.4);
  await ctx.sleep(1.2);
}

/** The tray is already on the counter, the cup already poured (nights 2 to 4): take the cup. */
export async function cupFromCounter(ctx, { lines = [], objective = null } = {}) {
  ctx.mark('tray', { at: 'stFront' });
  const top = ctx.pos(['counter_tray'], 1.2);
  daniTo(ctx, SPOTS.daniCounter);
  const tray = ctx.propGroup('n_tray') || trayWaits(ctx);
  const cup = ctx.prop('cup_lidded', { at: { x: top.x + 0.3, z: top.z }, y: 1.1, opts: { lid: 'black' } });
  const at = new THREE.Vector3(top.x + 0.2, 1.15, top.z);
  if (objective) ctx.objective(objective, at); else ctx.waypoint(at);
  await ctx.near(at, 4.5, {});
  const said = play(ctx, lines);
  await ctx.tap({ id: 'counter_tray', at, prompt: PROMPTS.take, radius: 2.3 });
  if (cup) ctx.hold(cup);
  ctx.item('cup', true);
  ctx.sound('pickup');
  ctx.objective(null);
  let away = 0;
  const stop = tray ? ctx.every(2, () => {
    away = Math.hypot(ctx.player.pos.x - top.x, ctx.player.pos.z - top.z) > 7 ? away + 2 : 0;
    if (away >= 20 && !ctx.player.canSee(top, 40)) { stop(); ctx.removeProp(tray); }
  }) : () => {};
  await said;
  return { cup };
}
export function trayWaits(ctx) {
  const top = ctx.pos(['counter_tray'], 1.2);
  return ctx.prop('blue_tray', { id: 'n_tray', at: { x: top.x, z: top.z }, y: 1.1, rot: 0.2, opts: { syringe: true } });
}

/**
 * "Black lid: Bed n." Carry the cup to the bed.
 *   mode 'give'   the patient takes it ("Give cup"), it ends up on their locker
 *        'leave'  nobody to take it ("Leave cup") — Bed 8
 *        'refuse' "Give cup", then it stays full on her table and the spot answers "She won't take it." — Aggie
 *   opts { cup (prop from trayToCounter), lines = [] (said after), onGive(ctx) }
 */
export async function blackLid(ctx, bed, mode = 'give', { cup = null, lines = [], onGive = null } = {}) {
  ctx.mark('blacklid', { at: 'h_a' });
  const b = BEDS[bed];
  const at = new THREE.Vector3(b.x + (b.head === 'n' ? 0.35 : 0), 1.0, b.z + (b.head === 'n' ? 0 : 0.35));
  ctx.objective(OBJ.blackLid(bed), at);
  ctx.item('cup', true);
  await ctx.tap({ id: 'cup_bed' + bed, at, prompt: mode === 'leave' ? PROMPTS.leaveCup : PROMPTS.giveCup, lamp: 'bed' + bed, radius: 2.4 });
  ctx.hold(null);
  ctx.item('cup', false);
  const top = lockerTop(ctx, bed);
  if (cup && top) { ctx.place(cup, top.x + 0.07, top.y, top.z - 0.05, 0); cup.visible = true; }
  ctx.sound('cup_down', { pos: top || at });
  ctx.flag('blackLid' + ctx.night, bed);
  ctx.objective(null);
  if (onGive) await onGive(ctx);
  if (mode === 'refuse' && top) ctx.tap({ id: 'cup_refused', at: new THREE.Vector3(top.x + 0.07, top.y + 0.08, top.z - 0.05), prompt: SPECIAL.aggieCup, priority: 1, radius: 1.7, angle: 0.3, once: false });
  await play(ctx, lines);
}

/**
 * The mortuary run (Tuesday, Wednesday). The lift key goes in the HUD; "Call lift" on level 4, "B" in the car, the
 * ride is a fade (hooks.onDescend runs in the dark), the basement, "Sign log (hold)" on the mortuary clipboard,
 * "Go back up.", "4", and it resolves when the player steps out on the ward. Only valid floors are offered and
 * the way back is always open.
 *   hooks { onKey(ctx), onDescend(ctx) (in the black, the motor running: E2-08), onBasement(ctx), onMortuary(ctx)
 *           (first time in the room), onSigned(ctx) (awaited: E3-08 / E3-09), onAscend(ctx), onReturn(ctx) (stepping out on 4) }
 *   opts { holdSeconds = 2 }
 */
export async function mortuaryRun(ctx, hooks = {}, { holdSeconds = 2 } = {}) {
  ctx.mark('mortuary', { at: 'sl_n' });
  const p = ctx.player;
  ctx.item('key', true);
  { const k = ctx.api('key_hook'); if (k && k.setKey) k.setKey(false); }
  if (hooks.onKey) await hooks.onKey(ctx);
  const callAt = ['lift_panel_4', 'lift_call'];
  ctx.objective(OBJ.mortuary, callAt);

  const ride = async (toBasement) => {
    const from = toBasement ? 'd_lift' : 'd_lift_b', to = toBasement ? 'd_lift_b' : 'd_lift';
    ctx.door(from, { open: false });                        // (the door makes its own sound)
    const inside = toBasement && hooks.insideRide && !ctx.skipping && !ctx.duo;       // (alone: you see the car all the way down)
    if (!inside) await ctx.fade(1, 0.9); else await ctx.sleep(1.4);
    const motor = ctx.loop('lift_motor', { volume: 0.7 });
    { const ind = ctx.api('lift_indicator_4'); if (ind && ind.setFloor) ind.setFloor(toBasement ? 'B' : '4', toBasement ? -1 : 1); }
    await ctx.sleep(1.6);
    const hook = toBasement ? hooks.onDescend : hooks.onAscend;
    if (hook) await hook(ctx, { motor, inside });
    if (inside) await ctx.fade(1, 0.5); else await ctx.sleep(1.2);
    p.teleport(toBasement ? 'b_lift_in' : 'lift_in');
    motor.stop(0.6);
    ctx.sound('elevator_ding');
    ctx.door(to, { locked: false, open: true });
    await ctx.fade(0, 1.0);
  };

  // level 4: call it, get in, press B
  await ctx.tap({ id: 'lift_call', at: callAt, prompt: PROMPTS.callLift, y: 1.25 });
  ctx.sound('elevator_ding', { at: callAt });
  { const pn = ctx.api('lift_panel_4'); if (pn && pn.setLit) pn.setLit(true); }
  ctx.door('d_lift', { locked: false, canOpen: null, prompt: null, onUse: null, open: true });
  ctx.waypoint(SPOTS.liftButtons);
  await ctx.tap({ id: 'lift_B', at: SPOTS.liftButtons, prompt: PROMPTS.liftB, enabled: () => p.room === 'lift_car', radius: 2.2, los: false });
  await ride(true);
  if (hooks.onBasement) hooks.onBasement(ctx);

  // the basement: the clipboard by the mortuary door
  const clipAt = ['mort_clipboard'];
  ctx.waypoint(clipAt);
  if (hooks.onMortuary) ctx.inRoom('mortuary').then(() => hooks.onMortuary(ctx));
  await ctx.tap({ id: 'mort_clipboard', at: clipAt, prompt: PROMPTS.signLogHold, hold: holdSeconds, y: 1.3 });
  ctx.sound('paper', { at: clipAt });
  ctx.flag('mortuarySigned' + ctx.night, true);
  if (hooks.onSigned) await hooks.onSigned(ctx);

  // and back: the car is always there, the button is always "4"
  ctx.objective(OBJ.backUp, SPOTS.liftButtonsB);
  ctx.door('d_lift_b', { locked: false, open: true });
  await ctx.tap({ id: 'lift_4', at: SPOTS.liftButtonsB, prompt: PROMPTS.lift4, enabled: () => p.room === 'b_lift_car', radius: 2.2, los: false });
  await ride(false);
  // back on 4: say where to go (an empty objective invites standing in the car and waiting)
  ctx.objective(OBJ.backToStation || null, ['call_panel']);
  await ctx.inZone('lift_out_4', { timeout: 30 });
  // the car shuts and refuses only once nobody is left in it — never lock a player inside (spec I rules 6, 8)
  const inCar = () => ctx.players.some((q) => q && q.room === 'lift_car');
  const shutCar = () => refuse(ctx, 'd_lift', SPECIAL.liftNotTasked);
  if (!inCar()) shutCar();
  else ctx.when(() => !inCar(), 3600).then((ok) => { if (ok) shutCar(); });
  ctx.door('d_lift_b', { open: false, locked: true, instant: true });
  if (hooks.onReturn) await hooks.onReturn(ctx);
}

/**
 * Tea at three. The staff-room lamp glows amber and Dani goes ahead to wait inside the door. "Sit down" on the
 * player's chair seats the player (clamped look, no exit yet). Dani shuts the door, pours at the kettle and takes
 * her seat while `lines` play; then `afterLines` runs the night's 03:07; then the seat releases ("Stand up") and
 * the function resolves when the player is on their feet.
 *   opts {
 *     objective = OBJ.tea, mark = 'tea',
 *     before(ctx, { dani })            runs before the objective (fetch-the-biscuits errands, lines on the way)
 *     sitClock = '03:00'               the clock when the player sits (it then creeps to 03:06 and holds)
 *     shutDoor = true                  she shuts the staff-room door ("keeps the heat in")
 *     pour = true, onPour(ctx, { dani })   she goes to the kettle first; onPour is the moment she pours
 *     daniSeat = 'dani_seat_n1'        anchor she sits at (N2: 'dani_seat_n2', her back to the glass); null = she stands
 *     lines = []                       ids / hooks, said once she is in the room (while she shuts the door and pours)
 *     daniSpeed = 2.1                  how briskly she walks ahead to the staff room
 *     afterLines(ctx, { dani, spot, seatedAt })   the night's event at the table (awaited)
 *     releaseClock = '03:20', minSeat = 0 (seconds the seat holds at least)
 *     seat = {}                        extra ctx.seat options
 *   }
 * Returns { dani, spot }.
 */
export async function teaAtThree(ctx, o = {}) {
  const { objective = OBJ.tea, mark = 'tea', before = null, sitClock = '03:00', shutDoor = true, pour = true, onPour = null,
    daniSeat = 'dani_seat_n1', lines = [], afterLines = null, releaseClock = '03:20', minSeat = 0, seat = {}, daniSpeed = 2.1 } = o;
  ctx.mark(mark, { at: 'h0' });
  const dani = ctx.cast.dani || null;
  if (before) await before(ctx, { dani });
  const seatAt = ['staff_chair_player', 'staff_seat'];
  ctx.objective(objective, seatAt);
  ctx.lamp('staff', 'amber');
  ctx.door('d_staff', { locked: false });
  const inside = dani ? daniTo(ctx, SPOTS.daniStaffDoor, { face: false, speed: daniSpeed }) : Promise.resolve();   // she goes ahead, briskly

  await ctx.tap({ id: 'sit_down', at: seatAt, prompt: PROMPTS.sitDown, y: 1.0, radius: 2.3 });
  const a = ctx.anchor('staff_seat');
  // (z = 13.25: from there the far end of the hall sits in the middle of the door glass)
  const spot = ctx.seat('staff_seat', { pos: new THREE.Vector3(a ? a.pos.x : 3.7, 0, 13.25), yaw: E, exitPrompt: PROMPTS.standUp, ...seat });
  const seatedAt = G.time;
  ctx.lamp('staff', 'off');
  ctx.objective(null);
  if (sitClock) ctx.clock(sitClock);

  const daniSits = (async () => {
    if (!dani) return;
    await ctx.wait(inside, 16);                           // she may still be on her way in
    if (shutDoor) { ctx.door('d_staff', { open: false, by: 'dani' }); await ctx.sleep(0.7); }
    if (pour) {
      await ctx.walk(dani, 'dani_kettle', { arriveYaw: N, timeout: 7 });
      if (onPour) onPour(ctx, { dani });
      await ctx.sleep(2.8);
    }
    if (daniSeat) {
      const s = ctx.stand(daniSeat);
      await ctx.walk(dani, { x: s.x + 0.5, z: s.z + 0.15 }, { timeout: 6 });
      dani.place(daniSeat, { yaw: s.yaw, y: 0 });
      dani.setAnim('sit');
      dani.solid = false;
      dani.lookAt('player');
    }
  })();
  await ctx.wait(inside, 16);                              // the talk starts as soon as she is in the room with you
  await play(ctx, lines);
  await ctx.wait(daniSits, 14);
  if (afterLines) await afterLines(ctx, { dani, spot, seatedAt });
  if (minSeat > 0) await ctx.until(() => G.time - seatedAt >= minSeat);
  // the clock holds at the release time while the seat waits (no 03:20 → 06:49 creep on a player who stays put)
  if (releaseClock) ctx.clock(releaseClock, { gate: (typeof releaseClock === 'number' ? releaseClock : toMin(releaseClock)) + 1 });
  if (spot) {
    spot.canExit = true;
    if (!ctx.skipping) {
      // the seat releases on a timer (spec I rules 3, 6): say so after a moment, then she stands you up herself
      const up = await ctx.until(() => !ctx.player.seated, 8);
      if (!up) {
        ctx.objective(OBJ.standUp || null);
        if (!(await ctx.until(() => !ctx.player.seated, 18))) ctx.unseat();
        ctx.objective(null);
      }
    } else ctx.unseat();
  }
  if (releaseClock) ctx.clock(releaseClock);               // the creep resumes toward the next task
  if (dani && daniSeat) dani.solid = true;
  return { dani, spot };
}

/**
 * "Switch the lights to day." revealHook(ctx) runs FIRST (set the morning's reveals up while it is still dim: drawn
 * curtains, the parked wheelchair …), then the objective: tap the switch panel by the board → every live panel
 * to 100%, clock to `clock`.   opts { clock = '07:00', after(ctx) (once the lights are up; not awaited) }
 */
export async function lightsToDay(ctx, revealHook = null, { clock = '07:00', after = null } = {}) {
  ctx.mark('lights', { at: 'h0' });
  if (revealHook) await revealHook(ctx);
  const at = ['switch_panel'];
  ctx.objective(OBJ.lights, at);
  await ctx.tap({ id: 'switch_panel', at, prompt: PROMPTS.lightsToDay, y: 1.35 });
  sound(ctx, ['lights_day', 'switch'], { at });
  if (ctx.night < 5) cue(ctx, 'dawn_' + ctx.night);
  { const s = ctx.api('switch_panel'); if (s && s.setDay) s.setDay(true); }
  ctx.lights.day();
  ctx.clock(clock);
  ctx.objective(null);
  if (after) after(ctx);
}

/**
 * "Clock out." Tap the kiosk: CLOCK OUT [DAY] 07:02 — THANK YOU, WREN, C. Then `lines`.
 *   opts { lines = [], before(ctx) }
 */
export async function clockOut(ctx, { lines = [], before = null } = {}) {
  ctx.mark('clockout', { at: 'h0' });
  const at = kioskPos(ctx);
  if (before) await before(ctx);
  ctx.objective(OBJ.clockOut, at);
  await ctx.tap({ id: 'kiosk_out', at, prompt: PROMPTS.clockOut, radius: 2.2 });
  const k = ctx.api('kiosk');
  const day = TEXT.DAYS[ctx.night] || TEXT.DAYS[1];
  ctx.sound('clock_in', { pos: at, volume: 0.8 });
  ctx.clock('07:02');
  if (k) { k.flash && k.flash(0.5); k.setScreen && k.setScreen(['WREN, C.', 'CLOCK OUT', day.out + ' 07:02']); }
  ctx.objective(null);
  await ctx.terminal(TEXT.TERMINAL.clockOut(ctx.night), { seconds: 4 });
  await play(ctx, lines);
}

/**
 * "Go home." The ward doors now read "Go home"; using them opens them. When the player is out in the lift lobby
 * they swing shut: through the porthole Dani's wave drops and she stands still, facing the doors (the view is
 * pulled gently that way). Resolves on black — return from run(ctx) straight after it.
 *   opts { wave = true, onShut(ctx, { dani }) (what is seen through the porthole instead), hold = 3.2 }
 */
export async function goHome(ctx, { wave = true, onShut = null, hold = 3.2 } = {}) {
  ctx.mark('gohome', { at: 'wl_n' });
  const p = ctx.player, dani = ctx.cast.dani || null;
  ctx.objective(OBJ.goHome, new THREE.Vector3(8.2, 1.3, 20.5));
  if (dani) daniTo(ctx, SPOTS.daniDoors);
  let used = false;
  ctx.door('d_ward', {
    locked: false, canOpen: null, prompt: () => (used ? null : PROMPTS.goHome),
    onUse: (d) => { if (used) return false; used = true; d.open('player'); return true; },
  });
  // duo (CONTRACT3): the doors shut when you are both out — or when one of you has waited out there for 20 s
  if (ctx.duo) await ctx.inRoom('lift_lobby', { all: true });
  else await ctx.until(() => p.room === 'lift_lobby' && p.pos.x < 7.3);
  ctx.objective(null);
  ctx.door('d_ward', { prompt: () => null, onUse: () => true });
  if (dani) {
    await ctx.walk(dani, SPOTS.daniPorthole, { arriveYaw: W, timeout: 3 });
    if (wave) dani.setAnim('wave');
    dani.lookAt('player');
    if (!ctx.skipping) key(ctx, 'home_face', { actor: dani, offset: { x: 0.24, y: 1.66, z: 0.52 }, color: 0xf4e4c8, intensity: 0.34, distance: 1.5, fade: 0.8 });      // her face, in the glass
  }
  ctx.door('d_ward', { open: false });
  if (!ctx.skipping) {
    const eye = new THREE.Vector3(8.3, 1.5, 20.05);
    if (p.lookTrack) p.lookTrack(eye, 0.9);
    ctx.onCleanup(() => p.lookTrack && p.lookTrack(null));
    await ctx.sleep(1.5);
    if (onShut) await onShut(ctx, { dani });
    else if (dani) { dani.setAnim('still', { fade: 0.5 }); dani.lookAt(null); }      // the wave drops
    await ctx.sleep(hold);
  }
  await ctx.fade(1, 1.6);
  if (p.lookTrack) p.lookTrack(null);
}

/* ============================================================================================================
 * ROOM 9 (nights 2–4)
 * ========================================================================================================== */

/**
 * Open the window in which Side Room 9 can be entered (N2: until the biscuits or 90 s; N3: until Gideon comes out;
 * N4: ajar for 75 s). Outer door: the first press answers "Dani said not to.", then "Open it anyway (hold)" 1.5 s.
 * Inner door: "Dont. (hold)" 1.5 s → opts.onInner(ctx) (the early ending: ctx.ending('early', { night })).
 *   opts { ajar = 0 (N4: 0.12), onOuter(ctx), onInner(ctx) }
 * Returns close(): relock and put "Locked. (Good.)" back (call it when the window ends; safe to call twice).
 */
export function room9Window(ctx, { ajar = 0, onOuter = null, onInner = null } = {}) {
  // fast-forward (skipTo): taps complete themselves, which would open both doors and run the early ending.
  // Arm the window once the skip has landed instead (unless it was closed before that).
  if (ctx.skipping && ctx.scope) {
    let real = null, dead = false;
    ctx.scope.until(() => !ctx.skipping).then(() => { if (!dead) real = room9Window(ctx, { ajar, onOuter, onInner }); });
    return () => { dead = true; if (real) real(); };
  }
  const outer = ctx.door('d_9_outer', null), inner = ctx.door('d_9_inner', null);
  if (!outer) return () => {};
  const saved = { prompt: outer.promptOverride, onUse: outer.onPlayerUse };
  let warnedOnce = false, opened = false, closed = false;
  const handles = [];
  ctx.door('d_9_outer', { locked: false, ajar: ajar || undefined, prompt: () => (opened ? null : warnedOnce ? '' : SPECIAL.r9OuterWindow), onUse: () => { if (opened) return false; warnedOnce = true; return true; } });
  const at = new THREE.Vector3(47.86, 1.25, 13.5);
  // duo: the partner opening it opens it here too, at once (warnedOnce is this player's own first press)
  const holdOuter = ctx.tap({ id: 'r9_open_anyway', at, prompt: SPECIAL.r9OuterOpenAnyway, hold: 1.5, enabled: () => warnedOnce && !opened && !closed, remoteOk: () => !opened && !closed, radius: 2.2, los: false, priority: 6 });
  handles.push(holdOuter);
  holdOuter.then((ok) => {
    if (!ok || closed || ctx.skipping) return;              // fast-forward completes taps by itself: never "open" it then
    opened = true;
    ctx.door('d_9_outer', { open: true, by: 'player' });
    if (onOuter) onOuter(ctx);
    if (inner) {
      ctx.door('d_9_inner', { locked: true, prompt: '', onUse: () => true });
      const h = ctx.tap({ id: 'r9_inner', at: new THREE.Vector3(50.86, 1.25, 13.5), prompt: SPECIAL.r9InnerEarly, hold: 1.5, enabled: () => !closed, radius: 2.2, los: false, priority: 6 });
      handles.push(h);
      h.then((ok2) => { if (ok2 && !closed && !ctx.skipping && onInner) onInner(ctx); });
    }
  });
  return function close() {
    if (closed) return;
    closed = true;
    for (const h of handles) h.cancel();
    // Never shut anyone in (spec I, rule 6). While a player (duo: either) is in the airlock or the room itself, the
    // doors are plain doors from the inside — "Open" works — and stay as they were from the hall; after 90 s the
    // airlock opens itself. The doors lock only once everybody is out.
    const R9 = ['room9_lobby', 'side_room_9'];
    const inside = (q) => !!(q && R9.includes(q.room));
    const someoneIn = () => (Array.isArray(ctx.players) ? ctx.players : [ctx.player]).some(inside);
    const meIn = () => inside(ctx.player);
    const lock = () => {
      ctx.door('d_9_outer', { open: false, locked: true, canOpen: null, prompt: saved.prompt, onUse: saved.onUse });
      if (inner) ctx.door('d_9_inner', { open: false, prompt: null, onUse: null, canOpen: null, locked: false });
    };
    if (!someoneIn()) { lock(); return; }
    const hallPrompt = (d) => (typeof saved.prompt === 'function' ? saved.prompt(d) : saved.prompt);
    ctx.door('d_9_outer', {
      locked: false, canOpen: null,
      prompt: (d) => (meIn() ? null : hallPrompt(d)),
      onUse: (d) => (meIn() ? false : saved.onUse ? saved.onUse(d) : false),
    });
    // the room's own door opens only from the room side (someone shut in there gets out; from the airlock it stays
    // what it was — the way in is still "Dont." and nothing else)
    const meInRoom = () => !!(ctx.player && ctx.player.room === 'side_room_9');
    if (inner && (Array.isArray(ctx.players) ? ctx.players : [ctx.player]).some((q) => q && q.room === 'side_room_9')) {
      ctx.door('d_9_inner', { locked: false, canOpen: null, prompt: () => (meInRoom() ? null : ''), onUse: () => !meInRoom() });
    }
    ctx.until(() => !someoneIn(), 90).then((out) => {
      if (out) { lock(); return; }
      // still in there after 90 s: the airlock (and the room's door) open by themselves; lock once they are out
      ctx.door('d_9_outer', { open: true, by: 'script' });
      const inRoom = (Array.isArray(ctx.players) ? ctx.players : [ctx.player]).some((q) => q && q.room === 'side_room_9');
      if (inner && inRoom) ctx.door('d_9_inner', { open: true, by: 'script' });      // (only for someone shut in the room itself)
      ctx.until(() => !someoneIn()).then(lock);
    });
  };
}

/* ============================================================================================================
 * BOUND FORM
 * ========================================================================================================== */

/** The ritual with ctx bound: const R = ritual(ctx); await R.obsRound([1, 2, 4, 6, 8], hook); … */
export function ritual(ctx) {
  return {
    applyNightState: (n) => applyNightState(ctx, n),
    arrive: (o) => arrive(ctx, o),
    clockIn: (o) => clockIn(ctx, o),
    handover: (o) => handover(ctx, o),
    obsRound: (beds, hook, o) => obsRound(ctx, beds, hook, o),
    drugFridge: (count, o) => drugFridge(ctx, count, o),
    trayToCounter: (o) => trayToCounter(ctx, o),
    fridgeSigned: (count) => fridgeSigned(ctx, count),
    cupFromCounter: (o) => cupFromCounter(ctx, o),
    blackLid: (bed, mode, o) => blackLid(ctx, bed, mode, o),
    mortuaryRun: (hooks, o) => mortuaryRun(ctx, hooks, o),
    teaAtThree: (o) => teaAtThree(ctx, o),
    lightsToDay: (reveal, o) => lightsToDay(ctx, reveal, o),
    clockOut: (o) => clockOut(ctx, o),
    goHome: (o) => goHome(ctx, o),
    room9Window: (o) => room9Window(ctx, o),
    refuse: (doorId, text) => refuse(ctx, doorId, text),
    daniTo: (spot, o) => daniTo(ctx, spot, o),
    play: (lines, o) => play(ctx, lines, o),
  };
}
