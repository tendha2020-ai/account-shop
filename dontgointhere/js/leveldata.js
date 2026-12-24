// leveldata.js — Larkspur Ward (4 East), Hollowmere General, as plain data.
// x = east, z = south, metres. Level 4 sits at the origin; the basement is the
// same floor height, offset +100 m in x and reached only by the bed lift (a fade).
// level.js turns this into geometry, colliders, doors, lights and anchors.

import { PROPS as DRESS_WEST } from './dress_west.js';
import { PROPS as DRESS_STATION } from './dress_station.js';
import { PROPS as DRESS_BAYS } from './dress_bays.js';
import { PROPS as DRESS_CORE } from './dress_core.js';
import { PROPS as DRESS_EAST } from './dress_east.js';

export const CEIL = 2.8;
export const WALL = 0.2;

/* ------------------------------------------------------------------- rooms */
// { id, name, x, z, w, d, kind, floor, wall, ceiling, dark }
// (x, z) is the north-west corner. Rooms never overlap; neighbours share a wall line.

const R = (id, name, x0, x1, z0, z1, extra = {}) => ({
  id, name, x: x0, z: z0, w: x1 - x0, d: z1 - z0,
  kind: 'room', floor: 'lino', wall: 'wall_ward', ceiling: 'ceiling', dark: false, ...extra,
});

export const ROOMS = [
  R('lift_lobby', 'Lift Lobby', 0, 8, 17, 24, { wall: 'wall_plain', floor: 'lino_dark' }),
  R('staff_room', 'Staff Room', 0, 8, 10, 17),
  R('corr_main', 'The hall', 8, 48, 12, 15, { kind: 'corridor' }),
  R('nurses_station', "Nurses' Station", 8, 16, 6, 12),
  R('treatment_room', 'Treatment Room', 16, 20, 6, 12, { wall: 'wall_tile' }),
  R('bay_a', 'Bay A (Beds 1\u20132)', 20, 28, 6, 12, { kind: 'bay' }),
  R('bay_b', 'Bay B (Beds 3\u20134)', 28, 36, 6, 12, { kind: 'bay' }),
  R('bay_c', 'Bay C (Beds 5\u20136)', 36, 44, 6, 12, { kind: 'bay' }),
  R('side_room_8', 'Side Room 8', 44, 51, 6, 12),
  R('room9_lobby', '', 48, 51, 12, 15, { kind: 'airlock', wall: 'wall_plain', dark: true }),
  R('side_room_9', 'Side Room 9', 51, 59, 9, 18, { kind: 'room9', wall: 'wall_room9', floor: 'lino' }),
  R('corr_west', 'West link', 8, 11, 15, 24, { kind: 'corridor' }),
  R('kitchen', 'Ward Kitchen', 11, 15, 15, 21, { wall: 'wall_tile' }),
  R('day_room', 'Day Room', 15, 25, 15, 21),
  R('sluice', 'Sluice', 25, 29, 15, 21, { wall: 'wall_tile', floor: 'tile_floor' }),
  R('bathroom', 'Assisted Bathroom', 29, 34, 15, 21, { wall: 'wall_tile', floor: 'tile_floor' }),
  R('relatives_room', "Relatives' Room", 34, 39, 15, 21),
  R('store', 'Store', 39, 45, 15, 21, { wall: 'wall_plain', dark: true }),
  R('corr_south', 'South corridor', 11, 45, 21, 24, { kind: 'corridor' }),
  R('service_lobby', 'Service Lobby', 45, 51, 15, 24, { wall: 'wall_plain', floor: 'lino_dark' }),
  // The bed lift car on level 4 (a small box behind the lift doors; the ride is a fade).
  R('lift_car', 'Bed Lift', 51, 53.6, 19.7, 22.3, { kind: 'lift', wall: 'wall_steel', floor: 'lino_dark' }),

  // Basement (x + 100)
  R('b_corridor', 'Basement', 100, 120, 12, 15, { kind: 'corridor', wall: 'wall_dark', floor: 'tile_floor', ceiling: 'ceiling_bare', dark: true }),
  R('mortuary', 'Mortuary', 106, 114, 5, 12, { wall: 'wall_tile', floor: 'tile_floor', dark: true }),
  R('b_lift_car', 'Bed Lift', 120, 122.6, 12.2, 14.8, { kind: 'lift', wall: 'wall_steel', floor: 'lino_dark' }),
];

/* ------------------------------------------------------------------- doors */
// { id, a, b, x, z, axis, kind, w, locked, plate, hingeLeft, startOpen, glass, reader }
//   (x, z)  centre of the opening on the shared wall line
//   axis    direction the WALL runs: 'x' (east-west wall) or 'z' (north-south wall)
//   kind    'single' | 'double' | 'room9' (the outer door of THE ROOM) | 'steel' | 'fire' |
//           'elevator' (sliding pair) | 'open' (doorless opening / archway, nothing to interact with)
//   b: null marks a door in an exterior wall (it leads nowhere and never opens fully).
//   glass   'panel' (narrow wired-glass slit) | 'window' (upper half) | 'porthole' | null
//   reader  true → a badge reader with a small LCD is mounted on the `a` side by the handle

const D = (id, a, b, x, z, axis, extra = {}) => ({
  id, a, b, x, z, axis, kind: 'single', w: 1.0, locked: false, plate: '', hingeLeft: false,
  startOpen: false, glass: null, reader: false, ...extra,
});

export const DOORS = [
  // --- lift lobby / staff room
  D('d_stair_a', 'lift_lobby', null, 0, 20.5, 'z', { kind: 'fire', locked: true, plate: 'STAIR A' }),
  D('d_ward', 'lift_lobby', 'corr_west', 8, 20.5, 'z', { kind: 'double', w: 1.8, glass: 'porthole', reader: true, plate: 'LARKSPUR WARD  4 EAST' }),
  D('d_staff', 'corr_main', 'staff_room', 8, 13.5, 'z', { glass: 'panel', plate: 'STAFF ONLY' }),

  // --- north side of the hall
  D('o_station', 'corr_main', 'nurses_station', 12, 12, 'x', { kind: 'open', w: 8 }),
  D('d_station_treat', 'nurses_station', 'treatment_room', 16, 9, 'z', { locked: true }),
  D('d_treat', 'corr_main', 'treatment_room', 18, 12, 'x', { reader: true, plate: 'TREATMENT ROOM' }),
  D('o_bay_a', 'corr_main', 'bay_a', 24, 12, 'x', { kind: 'open', w: 2.4, plate: 'BAY A   BEDS 1\u20132' }),
  D('o_bay_b', 'corr_main', 'bay_b', 32, 12, 'x', { kind: 'open', w: 2.4, plate: 'BAY B   BEDS 3\u20134' }),
  D('o_bay_c', 'corr_main', 'bay_c', 40, 12, 'x', { kind: 'open', w: 2.4, plate: 'BAY C   BEDS 5\u20136' }),
  D('d_room8', 'corr_main', 'side_room_8', 46.5, 12, 'x', { glass: 'window', plate: 'SIDE ROOM 8' }),

  // --- THE ROOM
  D('d_9_outer', 'corr_main', 'room9_lobby', 48, 13.5, 'z', { kind: 'room9', locked: true, reader: true, plate: 'SIDE ROOM 9' }),
  D('d_9_inner', 'room9_lobby', 'side_room_9', 51, 13.5, 'z', { kind: 'single', plate: '' }),
  D('d_9_back', 'side_room_9', 'service_lobby', 51, 16.5, 'z', { kind: 'steel', locked: true, plate: '' }),

  // --- hall ↔ links
  D('o_hall_west', 'corr_main', 'corr_west', 9.5, 15, 'x', { kind: 'open', w: 3 }),
  D('o_hall_service', 'corr_main', 'service_lobby', 46.5, 15, 'x', { kind: 'open', w: 3 }),
  D('o_west_south', 'corr_west', 'corr_south', 11, 22.5, 'z', { kind: 'open', w: 3 }),
  D('o_south_service', 'corr_south', 'service_lobby', 45, 22.5, 'z', { kind: 'open', w: 3 }),

  // --- core block (south side of the hall)
  D('d_kitchen', 'corr_main', 'kitchen', 13, 15, 'x', { plate: 'WARD KITCHEN' }),
  D('d_hatch', 'kitchen', 'day_room', 15, 18, 'z', {}),
  D('d_day_n', 'corr_main', 'day_room', 20, 15, 'x', { kind: 'double', w: 1.8, startOpen: true, glass: 'window', plate: 'DAY ROOM' }),
  D('d_day_s', 'day_room', 'corr_south', 20, 21, 'x', { glass: 'panel' }),
  D('d_sluice', 'sluice', 'corr_south', 27, 21, 'x', { plate: 'SLUICE' }),
  D('d_sluice_bath', 'sluice', 'bathroom', 29, 18, 'z', {}),
  D('d_bath', 'corr_main', 'bathroom', 31.5, 15, 'x', { plate: 'ASSISTED BATHROOM' }),
  D('d_rel', 'corr_main', 'relatives_room', 36.5, 15, 'x', { glass: 'panel', plate: "RELATIVES' ROOM  (formerly Bed 7)" }),
  D('d_store_n', 'corr_main', 'store', 42, 15, 'x', { plate: 'STORE' }),
  D('d_store_s', 'store', 'corr_south', 42, 21, 'x', {}),

  // --- service lobby
  D('d_lift', 'service_lobby', 'lift_car', 51, 21, 'z', { kind: 'elevator', w: 1.6, locked: true, plate: 'BED LIFT' }),
  D('d_stair_b', 'service_lobby', null, 48, 24, 'x', { kind: 'fire', locked: true, plate: 'FIRE EXIT  STAIR B' }),

  // --- basement
  D('d_lift_b', 'b_corridor', 'b_lift_car', 120, 13.5, 'z', { kind: 'elevator', w: 1.6, locked: true, plate: 'BED LIFT' }),
  D('d_mortuary', 'b_corridor', 'mortuary', 112, 12, 'x', { kind: 'steel', w: 1.2, plate: 'MORTUARY' }),
  D('d_plant', 'b_corridor', null, 104, 15, 'x', { kind: 'steel', locked: true, plate: 'PLANT' }),
  D('d_pathology', 'b_corridor', null, 116, 15, 'x', { kind: 'steel', locked: true, plate: 'PATHOLOGY  (MOVED TO BLOCK C)' }),
];

/* ------------------------------------------------------------------ lights */
// { id, room, x, z, kind, on, broken, color?, intensity?, distance? }
//   kind 'panel' (fluorescent ceiling panel) | 'lamp' (warm table/desk lamp, y ≈ 1.1) |
//        'red' (small red lamp) | 'bulb' (caged basement bulb) | 'exit' (green exit sign glow)
// Hall panels P1..P10 run west → east; the story kills them from the east, one more each night.

const L = (id, room, x, z, extra = {}) => ({ id, room, x, z, kind: 'panel', on: true, broken: false, ...extra });
const WARM = 0xffc98a;
const OLD = 0xe6fbe4, DAY = 0xf2f7ff, AMBER = 0xffe2b0, COOL = 0xeaf4ff;      // tube colours; the only green light in the building

export const LIGHTS = [
  // The hall's tubes are thirty years of replacements: tired green-white ones, a new cool one, and one in three
  // yellowed and dimmer, so the walk to Room 9 goes in and out of the light.
  ...[[10, OLD, 1.05], [14, DAY, 1], [18, AMBER, 0.62], [22, OLD, 1], [26, DAY, 0.95], [30, AMBER, 0.55], [34, OLD, 0.9], [38, OLD, 0.95], [42, AMBER, 0.5], [46, OLD, 0.85]]
    .map(([x, color, intensity], i) => L('P' + (i + 1), 'corr_main', x, 13.5, { color, intensity })),
  L('S1', 'corr_south', 15, 22.5, { color: DAY, intensity: 0.8 }), L('S2', 'corr_south', 24, 22.5, { color: AMBER, intensity: 0.5 }), L('S3', 'corr_south', 33, 22.5, { color: OLD, intensity: 0.8 }), L('S4', 'corr_south', 42, 22.5, { color: DAY, intensity: 0.7 }),
  L('W1', 'corr_west', 9.5, 19.5, { color: DAY }),
  L('LL1', 'lift_lobby', 2.6, 20.5, { color: AMBER, intensity: 0.8, broken: true }), L('LL2', 'lift_lobby', 5.8, 20.5, { color: DAY, intensity: 1.6 }),
  L('SR1', 'staff_room', 4.2, 13.5, { color: AMBER, intensity: 1.05 }),
  L('SR_lamp', 'staff_room', 1.2, 11.0, { kind: 'lamp', color: WARM, intensity: 0.7, distance: 5 }),
  L('NS1', 'nurses_station', 10.5, 9, { color: 0xfff0d6 }), L('NS2', 'nurses_station', 13.8, 9, { color: 0xfff0d6, intensity: 0.85 }),
  L('NS_lamp', 'nurses_station', 9.2, 11.3, { kind: 'lamp', color: WARM, intensity: 0.6, distance: 4 }),
  L('TR1', 'treatment_room', 18, 9, { color: COOL, intensity: 1.15 }),
  L('BA1', 'bay_a', 22, 8.6, { color: DAY, intensity: 0.7 }), L('BA2', 'bay_a', 26, 8.6, { color: DAY, intensity: 0.7 }),
  L('BB1', 'bay_b', 30, 8.6, { color: DAY, intensity: 0.7 }), L('BB2', 'bay_b', 34, 8.6, { color: DAY, intensity: 0.7 }),
  L('BC1', 'bay_c', 38, 8.6, { color: DAY, intensity: 0.7 }), L('BC2', 'bay_c', 42, 8.6, { color: DAY, intensity: 0.7 }),
  L('R8', 'side_room_8', 47.5, 9, { color: DAY, intensity: 0.7 }),
  L('R9_lamp', 'side_room_9', 58.4, 12.0, { kind: 'lamp', color: 0xffb870, intensity: 1.8, distance: 11 }),   // the one warm room: the lamp has to carry 8 x 9 m
  L('R9_in_use', 'corr_main', 47.75, 13.5, { kind: 'red', color: 0xff2a1a, intensity: 0.5, distance: 5, on: false }),
  L('R9_exit', 'side_room_9', 51.3, 16.5, { kind: 'exit', color: 0x3dff8a, intensity: 0.35, distance: 4 }),
  L('K1', 'kitchen', 13, 18, { color: COOL }),
  L('DR1', 'day_room', 18, 18, { color: 0xfff0d6 }), L('DR2', 'day_room', 22.5, 18, { color: AMBER, broken: true }),
  L('SL1', 'sluice', 27, 18, { color: OLD }),
  L('BT1', 'bathroom', 31.5, 18, { color: COOL, intensity: 1.25 }),
  L('RR_lamp', 'relatives_room', 38.52, 20.6, { kind: 'lamp', color: WARM, intensity: 0.85, distance: 6.5 }),   // beside the sofa (E3-18)
  L('ST1', 'store', 42, 18, { on: false }),
  L('SV1', 'service_lobby', 48, 19.5, { broken: true }),
  L('SV_exit', 'service_lobby', 48, 23.7, { kind: 'exit', color: 0x3dff8a, intensity: 0.3, distance: 4 }),
  L('LC1', 'lift_car', 52.3, 21, { intensity: 0.6, distance: 4 }),
  L('B1', 'b_corridor', 103, 13.5, { kind: 'bulb', color: 0xffd9a0, intensity: 0.6, distance: 7 }),
  L('B2', 'b_corridor', 108, 13.5, { kind: 'bulb', color: 0xffd9a0, intensity: 0.6, distance: 7, broken: true }),
  L('B3', 'b_corridor', 113, 13.5, { kind: 'bulb', color: 0xffd9a0, intensity: 0.6, distance: 7 }),
  L('B4', 'b_corridor', 118, 13.5, { kind: 'bulb', color: 0xffd9a0, intensity: 0.6, distance: 7 }),
  L('M1', 'mortuary', 108.5, 8.5, { color: 0xd8f0ff }), L('M2', 'mortuary', 111.5, 8.5, { color: 0xd8f0ff, broken: true }),
  L('BLC1', 'b_lift_car', 121.3, 13.5, { intensity: 0.6, distance: 4 }),
];

/* ----------------------------------------------------------------- anchors */
// { x, z, yaw }  yaw 0 faces north (−z), +PI/2 faces west, −PI/2 faces east, PI faces south.

const N = 0, W = Math.PI / 2, E = -Math.PI / 2, S = Math.PI;
const A = (x, z, yaw = 0) => ({ x, z, yaw });

export const BEDS = {
  // bed centre, the side the head is on, and whose it is on Monday
  1: { x: 22, z: 8, head: 'n', room: 'bay_a', patient: 'pym' },
  2: { x: 26, z: 8, head: 'n', room: 'bay_a', patient: 'edie' },
  3: { x: 30, z: 8, head: 'n', room: 'bay_b', patient: null },      // stripped; hide spot under it
  4: { x: 34, z: 8, head: 'n', room: 'bay_b', patient: 'okoro' },
  5: { x: 38, z: 8, head: 'n', room: 'bay_c', patient: null },      // stripped; hide spot under it
  6: { x: 42, z: 8, head: 'n', room: 'bay_c', patient: 'aggie' },
  8: { x: 49.75, z: 9, head: 'e', room: 'side_room_8', patient: 'unknown' },
  9: { x: 57.85, z: 13.2, head: 'e', room: 'side_room_9', patient: null },
};

const bedAnchors = {};
for (const [n, b] of Object.entries(BEDS)) {
  if (b.head === 'n') {
    bedAnchors['bed' + n] = A(b.x, b.z, S);                    // on the bed, feet toward the hall
    bedAnchors['bed' + n + '_side'] = A(b.x + 1.0, b.z + 0.35, W);   // stand here to tend the patient (east side)
    bedAnchors['bed' + n + '_foot'] = A(b.x, b.z + 1.75, N);         // chart clip at the foot
    bedAnchors['bed' + n + '_locker'] = A(b.x + 0.85, b.z - 0.72, N); // bedside locker / table top
    bedAnchors['bed' + n + '_monitor'] = A(b.x - 0.85, b.z - 0.72, N);
    bedAnchors['bed' + n + '_under'] = A(b.x, b.z, S);
  } else {
    bedAnchors['bed' + n] = A(b.x, b.z, W);                    // head east, looking west
    bedAnchors['bed' + n + '_side'] = A(b.x - 0.25, b.z + 1.05, N);  // south side
    bedAnchors['bed' + n + '_foot'] = A(b.x - 1.75, b.z, E);
    bedAnchors['bed' + n + '_locker'] = A(b.x + 0.7, b.z - 0.85, N);
    bedAnchors['bed' + n + '_monitor'] = A(b.x + 0.7, b.z + 0.9, N);
  }
}

export const ANCHORS = {
  // --- arrivals
  spawn: A(1.3, 20.5, E),
  stairA: A(2, 20.5, E),
  ward_door_out: A(7.0, 20.5, E),          // lobby side of the ward doors
  wardDoor: A(8.9, 20.5, W),               // ward side; Dani waves through the porthole from here
  go_home: A(7.2, 20.5, W),

  // --- nav spine (names from the design spec)
  wl_s: A(9.5, 22.5), wl_n: A(9.5, 16.5), h0: A(9.5, 13.5, E),
  staffD: A(8.6, 13.5, W), staff: A(4.5, 13.5, W),
  kiosk: A(10.9, 14.35, E),                // where you stand to tap in (kiosk prop at 12, 14.4; screen faces west)
  stFront: A(14.6, 12.5, N), st: A(12, 9, N),
  h_treat: A(18, 13.5, N), treat: A(18, 9, N),
  h_day: A(20, 13.5, S), day: A(20, 18, S), s_day: A(20, 22.5, N),
  h_a: A(24, 13.5, N), bayA: A(24, 9.6, N),
  s_slu: A(27, 22.5, N), slu: A(27, 18, N),
  h_bath: A(31.5, 13.5, S), bath: A(31.5, 18, S),
  h_b: A(32, 13.5, N), bayB: A(32, 9.6, N),
  h_rel: A(36.5, 13.5, S), rel: A(36.5, 18, S),
  h_c: A(40, 13.5, N), bayC: A(40, 9.6, N),
  h_store: A(42, 13.5, S), sto: A(42, 18, S), s_store: A(42, 22.5, N),
  h_8: A(46.5, 13.5, N), room8: A(46.5, 9.5, E),
  sl_n: A(46.5, 16.5, S), sl_lift: A(49.6, 21, E), sl_s: A(48, 22.6, S),
  s_w: A(12.5, 22.5, E), kit: A(13, 18, S), h_kit: A(13, 13.5, S),
  r9_out: A(47.2, 13.5, E), r9_lobby: A(49.5, 13.5, E), r9: A(53, 13.5, E), r9_back: A(50.3, 16.5, W),

  // --- staff room
  staff_seat: A(3.7, 13.25, E),            // the player's chair, facing east: the Room 9 lamp sits in the door glass
  staff_table: A(4.8, 13.0),
  dani_seat_n1: A(4.8, 12.15, S),          // to the player's left
  dani_seat_n2: A(5.95, 13.2, W),          // back to the door, cardigan over the glass
  dani_kettle: A(2.2, 10.9, N),
  locker6: A(7.2, 16.35, N),               // Casey's locker (hide spot); lockers 1..6 run x = 4.95 .. 7.2 on the south wall
  staff_clock: A(7.85, 12.0, E),           // wall clock by the door
  staff_door_in: A(7.0, 13.5, E),
  gideon_staff_mug: A(5.3, 13.9, N),       // where he sets the mint down (N4)

  // --- nurses' station (counter along z ≈ 11.7, gap x 14 .. 15.2)
  board: A(12, 6.15, N),                   // whiteboard on the north wall
  board_view: A(12, 8.3, N),               // player stands here for handover
  dani_board: A(10.6, 7.6, -Math.PI * 0.75),
  station_phone: A(10, 11.25, S), station_phone_use: A(10, 10.5, S),
  call_panel: A(10.7, 11.25, S),
  switch_panel: A(9.0, 6.15, N), switch_use: A(9.0, 7.0, N),
  lift_key_hook: A(15.6, 6.15, N),
  wristband_printer: A(8.9, 11.3, S),
  counter_tray: A(13.0, 11.7), counter_tray_use: A(13.0, 12.6, N),
  drawer: A(12, 12.0), drawer_use: A(12, 12.75, N),      // biscuit drawer (top) + belongings drawer (bottom), hall face
  bank_sheet: A(11.2, 11.7),
  gideon_station: A(13.2, 12.9, N),        // N1 / N5 tableau: at the counter with the trolley
  gideon_trolley_station: A(14.3, 13.4),

  // --- treatment room
  fridge: A(19.55, 7.4, E), fridge_use: A(18.7, 7.4, E),
  fridge_log: A(19.75, 8.4, E),
  treat_counter: A(16.5, 7.2, W),          // N5 folder
  treat_reader: A(18.75, 12.12, N),

  // --- the hall
  hall_clock: A(20, 12.1, N),
  hall_sink: A(45, 12.3, N), sink_use: A(45, 13.0, N), gideon_sink: A(44.1, 13.0, N),
  edie_hall: A(34, 13.5, E),               // N1: standing, facing the dark end
  wheelchair_store: A(40.2, 19.6), wheelchair_bay_a: A(22.2, 12.6, E),
  wheelchair_bay_b: A(30.2, 12.6, E), wheelchair_bay_c: A(38.2, 12.6, E),
  wet_patch: A(47.0, 13.4),                // N2 morning: mopped floor + yellow sign
  slipper_drop: A(45.6, 13.9),
  gideon_hall_mid: A(28, 13.5, W),         // N4 relight
  r9_door: A(47.85, 13.5, E),              // the outer door's face
  r9_reader: A(47.88, 12.75, E),
  r9_listen: A(46.9, 13.5, E),

  // --- side room 8
  room8_floor: A(47.3, 9.6),               // mop marker
  room8_door_in: A(46.5, 11.2, S),
  room8_wall9: A(50.9, 10.5),              // the shared wall with Room 9 (sounds come through here)

  // --- room 9
  r9_coat: A(49.5, 12.25, N),
  r9_wheelchair: A(50.3, 14.4, W),
  r9_inner_in: A(51.9, 13.5, E),
  dani_r9_door: A(51.55, 13.5, E),         // against the inner door, hands behind her back
  r9_curtain_s: A(54, 13.45),              // south end of the drawn curtain (track x = 54, z 9.5 .. 13.45)
  r9_bed: A(57.85, 13.2, W),
  r9_bed_eye: A(58.35, 13.3, W),           // the pillow: looks west down the whole hall
  r9_gideon_work: A(56.9, 12.3, S),        // north side of the bed, lamp behind him → shadow on the curtain
  r9_gideon_round: A(54.6, 14.3, W),       // where he comes round the curtain's south edge
  r9_dani_bedside: A(57.2, 14.2, N),       // ending: sitting on the bed edge
  r9_drip: A(58.3, 14.15),
  r9_lamp: A(58.4, 12.0),
  r9_rail_hand: A(57.3, 13.72),            // Okoro's hand on the south rail
  r9_armchair: A(58.2, 9.9, S),
  r9_radio: A(58.75, 15.6, W),
  r9_clock: A(55.5, 17.9, S),
  r9_back_in: A(51.9, 16.5, W),            // inside, at the push-bar

  // --- core block
  bath_tub: A(32.6, 19.4), bath_tap: A(33.4, 19.4, E), bath_tap_use: A(32.4, 18.2, S),
  bath_curtain_hide: A(33, 20.2, N),
  tv: A(24.85, 18, E), tv_chair: A(22.6, 18, E),
  rel_sofa: A(37.4, 20.3, N), rel_dani_seat: A(37.4, 20.2, N), rel_stand: A(36.2, 18.2, S),
  rel_leaflets: A(34.3, 17.2, W),
  store_dummy: A(42, 17.0, N),             // N4: resus dummy in a wheelchair facing the hall door
  store_cupboard: A(44.4, 16.0, W),        // hide spot

  // --- service lobby
  lift_call: A(50.85, 19.9, E), lift_use: A(50.1, 20.4, E),
  lift_in: A(52.3, 21, W),                 // standing in the car on level 4
  stairB: A(48, 23.85, S), stairB_use: A(48, 23.1, S),
  dani_pa: A(50.1, 19.0, E),               // porters' paging handset at (50.6, 19)
  cage_park: A(46.2, 23.0),

  // --- basement
  b_lift_in: A(121.3, 13.5, W),
  b_lift_out: A(118.8, 13.5, W),
  b_mort_door: A(112, 12.8, N),
  mort_in: A(112, 10.8, N),
  mort_clipboard: A(113.3, 11.85, S), mort_clipboard_use: A(113.0, 10.9, S),
  mort_table: A(110, 8.8), mort_table_view: A(110, 10.4, N),
  mort_fridge: A(110, 5.15, N),            // six doors: x = 108, 110, 112; two rows (1-3 top, 4-6 bottom)
  mort_trolley: A(107.2, 10.2),

  ...bedAnchors,
};

/* ------------------------------------------------------------------- zones */

export const ZONES = [
  { id: 'station_near', minX: 8, maxX: 19, minZ: 6, maxZ: 15 },         // within ~5 m of the station
  { id: 'hall_east_third', minX: 35, maxX: 48, minZ: 12, maxZ: 15 },
  { id: 'r9_bubble', minX: 45, maxX: 48, minZ: 12, maxZ: 15 },          // the silence bubble (3 m from the outer door)
  { id: 'airlock', minX: 48, maxX: 51, minZ: 12, maxZ: 15 },
  { id: 'bay_a_arch', minX: 22.8, maxX: 25.2, minZ: 11, maxZ: 13 },
  { id: 'lift_out_4', minX: 48.5, maxX: 51, minZ: 19.5, maxZ: 22.5 },
  { id: 'staff_room', minX: 0, maxX: 8, minZ: 10, maxZ: 17 },
];

/* ------------------------------------------------------------------- props */
// { id?, type, room, x, z, rot, y, opts } — set dressing. Props with an `id` stay individually
// addressable (level.props.get(id)); the rest are merged per room.
// Each area's dressing lives in its own file; night-specific props are spawned by the night scripts.

// The first thing you see coming out of the lift: a wheelchair somebody has left at the ward doors, facing in, the
// blanket still over the seat as if they had only just got up.
const FIRST_SIGHT = [
  { id: 'lobby_wheelchair', type: 'wheelchair', room: 'lift_lobby', x: 6.75, z: 22.15, rot: -1.95, opts: { blanket: true } },
];
export const PROPS = [...DRESS_WEST, ...DRESS_STATION, ...DRESS_BAYS, ...DRESS_CORE, ...DRESS_EAST, ...FIRST_SIGHT];
