// dress_station.js — set dressing for the hall (corr_main), the nurses' station and the treatment room.
// leveldata.js spreads PROPS into its own list: { id?, type, room, x, z, rot, y, opts } (+ wall / snap / door, see level.js).
//
// Conventions used here (props.js / props2.js PROP_INFO):
//   * rot turns a prop's front (−Z) : N = faces north, W = west, S = south, E = east.
//   * wall props only need a point within 0.3 m of their wall: level.js snaps them to the face and turns them into
//     the room; their height is opts.y (they already hang at a natural height).
//   * surface props take y = the top they stand on (TOP below).
//   * anything the story moves, lights or animates has an id; everything else is id-less and batches with its room.
//
// What is where (for the night scripts):
//   hall      kiosk, hall_clock, hall_sink, lamp_staff / lamp_bay_a / lamp_bay_b / lamp_bay_c / lamp_room8 / lamp_bath,
//             r9_lamp_box (the IN USE box over Room 9's door; follows fixture R9_in_use), hall_gurney (parked on the north wall, x 41.6..43.6)
//   station   station_counter_w / _m / _e + drawer_unit (public counter, top 1.10); a staff worktop behind it (top 0.74)
//             carries station_phone, wristband_printer and the lamp, with call_panel on the upstand above it;
//             whiteboard, switch_panel, key_hook on the north wall; station_computer on the admin desk
//   treatment drug_fridge (top 0.85) standing in a low steel rack whose top shelf (1.257) is where nights/common.js
//             spawns the blue tray; fridge_log on the wall beside it; tray_cups on the east worktop (top 0.90);
//             treat_counter (west worktop, top 0.90; the spot at the treat_counter anchor is kept clear for the N5 folder)
//
// Budget: paper costs a draw call per distinct sheet (posters, notices), flat-coloured furniture costs nothing once
// the room is batched, and the story props' moving parts (drawers, switches, lamps) are the bulk of what is left —
// so the walls carry few, deliberate sheets.

import { boardLines } from './text.js';

const PI = Math.PI;
const N = 0, W = PI / 2, S = PI, E = -PI / 2;

/** Heights of the surfaces things stand on. */
export const TOP = { counter: 1.1, desk: 0.74, worktop: 0.9, fridge: 0.85, trayShelf: 1.257 };

const HALL = 'corr_main', ST = 'nurses_station', TR = 'treatment_room';
const put = (room) => (type, x, z, rot = 0, extra = {}) => ({ type, room, x, z, rot, y: 0, ...extra });
const hall = put(HALL), st = put(ST), tr = put(TR);

/* ---------------------------------------------------------------- the hall */
// 40 m, x 8..48, wall faces at z 12.1 (north) and 14.9 (south). The middle stays empty: nothing on the floor
// between z 12.9 and 14.1, so the staff-room door glass looks straight at Room 9's door.

const hallProps = [
  // --- clocking in: the TIMEKEEPER kiosk by the kitchen door, screen to the west
  hall('kiosk', 12, 14.4, W, { id: 'kiosk' }),
  hall('notice_a4', 11.42, 14.9, 0, { opts: { title: 'ALL STAFF', lines: ['Clock IN and OUT at the', 'TIMEKEEPER terminal.', '', 'Bank staff: temp badges from', 'the nurse in charge.', '', 'No badge, no pay.  Payroll'], y: 1.52 } }),
  // the card clock it replaced is still on the wall opposite the station; nobody ever took it down
  hall('time_clock', 14.72, 14.9, 0, { opts: { time: '04:52', y: 1.42 } }),
  hall('notice_a4', 14.72, 14.9, 0, { opts: { lines: ['OUT OF USE', 'Use the kiosk.', 'Estates'], w: 0.15, h: 0.11, y: 1.93, tilt: -0.04 } }),
  hall('noticeboard', 18.2, 14.9, 0, { opts: { w: 1.3, h: 0.9, y: 1.66, seed: 7, sparse: 0.18 } }),

  // --- west end wall, either side of the staff-room door
  hall('call_lamp', 8.1, 13.5, 0, { id: 'lamp_staff' }),
  hall('fire_extinguisher', 8.1, 14.45, 0, { opts: { sign: true } }),

  // --- north wall: station corner → treatment room → Bay A
  hall('fire_extinguisher', 19.3, 12.1, 0, { opts: { sign: true } }),
  hall('clock', 20, 12.1, 0, { id: 'hall_clock', opts: { time: '20:50' } }),
  hall('poster', 20.0, 12.1, 0, { opts: { variant: 'quiet', y: 1.5 } }),
  hall('gel_dispenser', 22.42, 12.1, 0, { opts: { y: 1.33 } }),
  hall('call_lamp', 24, 12.1, 0, { id: 'lamp_bay_a' }),

  // --- between Bay A and Bay B
  hall('radiator', 28.0, 12.1, 0, { opts: { w: 1.2 } }),
  hall('gel_dispenser', 30.42, 12.1, 0, { opts: { y: 1.33 } }),
  hall('call_lamp', 32, 12.1, 0, { id: 'lamp_bay_b' }),

  // --- between Bay B and Bay C
  hall('iv_stand', 35.45, 12.38, 0.4, { opts: { bag: false } }),
  hall('gel_dispenser', 38.42, 12.1, 0, { opts: { y: 1.33 } }),
  hall('call_lamp', 40, 12.1, 0, { id: 'lamp_bay_c' }),

  // --- the far end: a trolley nobody has collected (north side: the porter's own route runs along the south wall
  //     here), the sink where he washes his hands, Room 8, Room 9
  hall('gurney', 42.6, 12.5, W, { id: 'hall_gurney', opts: { sheet: true, pillow: true } }),
  hall('poster', 44.2, 12.1, 0, { opts: { variant: 'handwash', y: 1.6 } }),
  hall('hand_sink', 45, 12.1, 0, { id: 'hall_sink' }),
  hall('towel_dispenser', 45.56, 12.1, 0, { opts: { y: 1.42 } }),
  hall('trash_bin', 45.6, 12.33, S),
  hall('call_lamp', 46.5, 12.1, 0, { id: 'lamp_room8' }),
  hall('in_use_lamp', 47.9, 13.5, 0, { id: 'r9_lamp_box', opts: { y: 2.5 } }),

  // --- south wall, west → east
  hall('plant', 21.32, 14.58, 1.2, { opts: { seed: 11 } }),          // somebody's, by the day-room doors; nobody waters it
  hall('radiator', 22.6, 14.9, 0, { opts: { w: 1.2 } }),
  hall('chair_row', 27.0, 14.57, N),
  hall('call_lamp', 31.5, 14.9, 0, { id: 'lamp_bath' }),
  hall('fire_extinguisher', 33.0, 14.9, 0, { opts: { sign: true } }),
  hall('radiator', 34.4, 14.9, 0, { opts: { w: 1.2 } }),
  hall('poster', 43.7, 14.9, 0, { opts: { variant: 'fire', y: 1.56 } }),
];

/* ----------------------------------------------------- the nurses' station */
// x 8..16, z 6..12, open to the hall along its whole south side. The public counter runs along z = 11.7 with the
// walk-in gap at x 14..15.2; behind it a lower staff worktop carries the phone, the printer and the lamp.

const C_Z = 11.7, D_Z = 11.36;      // counter line; staff desks (their back half is inside the counter carcass)
const UP_Z = 11.418;                // the counter's staff face: things fixed to the upstand between desk and counter top

const stationProps = [
  // --- public counter (top 1.10) and the drawer pedestal in its hall face
  st('counter', (8.1 + 11.747) / 2, C_Z, S, { id: 'station_counter_w', opts: { w: 11.747 - 8.1, doors: false } }),
  st('drawer_unit', 12, C_Z, S, { id: 'drawer_unit' }),
  st('counter', (12.253 + 14) / 2, C_Z, S, { id: 'station_counter_m', opts: { w: 14 - 12.253 } }),
  st('counter', 15.55, C_Z, S, { id: 'station_counter_e', opts: { w: 0.7 } }),

  // --- staff worktop behind the counter (top 0.74)
  st('desk_office', 8.83, D_Z, N),
  st('desk_office', 10.27, D_Z, N),
  st('wristband_printer', 8.9, 11.24, N, { id: 'wristband_printer', y: TOP.desk }),
  st('desk_lamp', 9.24, 11.3, N, { y: TOP.desk }),
  st('file_box', 8.4, 11.22, 0.12, { y: TOP.desk }),
  st('phone', 10, 11.25, N, { id: 'station_phone', y: TOP.desk }),
  st('note', 9.66, 11.17, N, { y: TOP.desk, opts: { title: 'SPEED DIAL', lines: ['Switchboard  0', 'Security  222', 'Porter  217', 'D. MARSH (mob)  1', 'Side Rm 9 \u2014 disconnected'], style: 'memo' } }),
  st('call_panel', 10.7, UP_Z, N, { id: 'call_panel', snap: false, opts: { y: 0.905 } }),
  st('mug', 10.42, 11.2, 0.9, { y: TOP.desk, opts: { chipped: true } }),

  // --- on the counter
  st('clipboard', 9.3, 11.72, 0.35, { y: TOP.counter }),
  st('flowers', 13.72, 11.66, 0, { y: TOP.counter, opts: { seed: 5 } }),
  st('sign_hanging', 12.6, 12.0, N, { opts: { text: "NURSES' STATION", w: 1.4 } }),

  // --- north wall: the board, the light switches, the lift key
  st('whiteboard', 12, 6.1, 0, { id: 'whiteboard', opts: { lines: boardLines(1), y: 1.8 } }),
  st('switch_panel', 9.0, 6.1, 0, { id: 'switch_panel' }),
  st('key_hook', 15.6, 6.1, 0, { id: 'key_hook' }),
  st('window_night', 10.2, 6.1, 0, { opts: { w: 1.3, blinds: 0.55 } }),
  st('radiator', 10.2, 6.1, 0, { opts: { w: 1.1 } }),
  st('window_night', 14.2, 6.1, 0, { opts: { w: 1.3, blinds: 0.3 } }),
  st('cabinet_low', 14.2, 6.38, S, { opts: { w: 1.6, ajar: 1 } }),
  st('file_box', 13.75, 6.36, S, { y: TOP.worktop }),
  st('file_box', 14.22, 6.34, S + 0.08, { y: TOP.worktop }),
  st('clipboard', 14.74, 6.4, 0.5, { y: TOP.worktop }),
  st('plant', 8.38, 6.38, 0.6, { opts: { seed: 3 } }),

  // --- west wall: the admin desk with the terminal, notices above it
  st('desk_office', 8.47, 9.1, E),
  st('computer', 8.42, 8.86, E, { id: 'station_computer', y: TOP.desk }),
  st('file_box', 8.4, 9.56, E, { y: TOP.desk, opts: { open: true } }),
  st('chair', 9.32, 8.9, W + 0.35),
  st('noticeboard', 8.1, 7.55, 0, { opts: { w: 1.1, h: 0.85, y: 1.6, seed: 31 } }),

  // --- east wall: the notes cupboard, the locked door through to the treatment room
  st('cabinet_tall', 15.655, 7.55, W, { opts: { doors: 'solid', seed: 2 } }),
  st('chair', 15.6, 9.95, W),
  st('chair', 15.58, 10.6, W - 0.12),
  st('trash_bin', 15.64, 11.14, W),
];

/* ------------------------------------------------------ the treatment room */
// x 16..20, z 6..12, tiled. Fridge on the east wall (fridge anchor), worktops either side, sink, drugs trolley.

const treatmentProps = [
  // --- east wall: medicine cabinet, the drug fridge, a worktop with the cups, the log on the wall, the drugs trolley
  tr('cabinet_tall', 19.655, 6.59, W, { opts: { doors: 'glass', seed: 9 } }),
  tr('drug_fridge', 19.54, 7.4, W, { id: 'drug_fridge' }),
  // The fridge stands in a low steel rack whose top shelf (TOP.trayShelf) is "the top shelf" the blue tray comes off:
  // nights/common.js spawns the tray over the fridge at its bounding-box top + 0.21 = 1.26 (the box includes the
  // fridge's glow). The rack is a `shelf` sunk 0.6 m so only its top board stands above the fridge.
  tr('shelf', 19.665, 7.4, W, { y: TOP.trayShelf - 1.8525, opts: { w: 0.66, empty: true } }),
  tr('cabinet_low', 19.62, 8.5, W, { opts: { w: 1.4, ajar: -1 } }),
  tr('clipboard', 19.9, 8.4, 0, { id: 'fridge_log', wall: true, y: 1.32, opts: { hang: true, title: 'DRUG FRIDGE \u2014 NIGHT CHECK' } }),
  tr('tray_cups', 19.58, 8.95, W, { id: 'tray_cups', y: TOP.worktop }),
  tr('pill_cup', 19.5, 8.02, 0, { y: TOP.worktop }),
  tr('pill_cup', 19.62, 8.1, 1, { y: TOP.worktop, opts: { pills: true } }),
  tr('notice_a4', 19.9, 7.4, 0, { opts: { lines: ['FRIDGE 2\u20138\u00b0C', 'Insulin: count every night.', 'Sign the log.'], w: 0.19, h: 0.14, y: 1.52 } }),
  tr('med_cart', 19.58, 10.35, W),
  tr('iv_stand', 19.56, 11.45, 0.5),

  // --- north wall (exterior)
  tr('window_night', 17.95, 6.1, 0, { opts: { w: 1.2, blinds: 0.7 } }),
  tr('radiator', 17.95, 6.1, 0, { opts: { w: 1.0 } }),
  tr('instrument_tray', 17.1, 6.55, 0.2),

  // --- west wall: the prep worktop (treat_counter), the door to the station, the sink
  tr('cabinet_low', 16.38, 7.1, E, { id: 'treat_counter', opts: { w: 1.84, ajar: 2 } }),
  tr('file_box', 16.38, 6.45, E, { y: TOP.worktop }),
  tr('clipboard', 16.4, 7.78, E + 0.25, { y: TOP.worktop }),
  tr('notice_a4', 16.1, 7.1, 0, { opts: { title: 'SHARPS', lines: ['Do not re-sheath.', 'Bin at the point of use.', 'Never carry in a pocket.'], y: 1.5 } }),
  // (the sink is on this wall because a hand_sink's collider reaches 0.2 m through the wall behind it: here that
  //  lands under the station's handover chairs instead of in Bay A)
  tr('poster', 16.1, 9.88, 0, { opts: { variant: 'handwash', w: 0.34, y: 1.62 } }),
  tr('hand_sink', 16.1, 10.42, 0),
  tr('towel_dispenser', 16.1, 11.02, 0, { opts: { y: 1.42 } }),
  tr('trash_bin', 16.38, 11.56, E, { opts: { color: 0xb8932a } }),
  tr('vent_grille', 19.9, 11.0, 0),
];

export const PROPS = [...hallProps, ...stationProps, ...treatmentProps];
