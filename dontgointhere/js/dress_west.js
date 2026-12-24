// dress_west.js — set dressing for the west end of Larkspur Ward: the lift lobby you arrive in, the staff room,
// the west link, the ward kitchen and the day room. leveldata.js spreads this list into PROPS.
//
//   { id?, type, room, x, z, rot, y, opts }      (level.js PROPS entry; see its header for wall / snap / door)
//
// Placement rules used throughout (props.js / props2.js PROP_INFO):
//   * rot is the yaw of the prop's front (its −Z side) in the game's convention: 0 faces north, PI south,
//     −PI/2 east, +PI/2 west.
//   * WALL props are given a point on (or within 0.3 m of) the wall they hang on; level.js snaps them to the face and
//     turns them into the room, so they carry no rot. Their height is the prop's own (opts.y overrides).
//   * SURFACE props get y = the top they stand on (worktop 0.90, table 0.74, locker 1.80, piano 1.255, sill …).
//   * Only things the story addresses carry an id (CONTRACT2 "story-critical prop ids"); everything else is baked
//     into its room's batch. Night-specific items (mugs, mints, the cardigan, stacked chairs) are the story's.
//
// Kept clear on purpose: 1 m either side of every door for the swinging leaf, the x = 19.1 .. 20.9 lane through the
// day room (hall ↔ south corridor cut-through), the whole floor of the west link, 0.5 m round every standing anchor
// (two exceptions the anchors themselves force: dani_kettle is 0.36 m from the worktop she uses, and the nav node
// `staff` lies 0.14 m from the table that anchor staff_table puts there), the corner of the day room where the
// story stacks the chairs on Thursday, and the three makers' portrait spots (lift lobby north wall x 4.2, staff
// room west wall z 14.6, day room south wall x 17.4 — signature.js).
// No clocks beyond staff_clock: the story drives wall clocks by id, and an undriven one would tell the wrong time.

const N = 0, S = Math.PI, E = -Math.PI / 2, W = Math.PI / 2;

/* ------------------------------------------------------------------ lift lobby */
// Stair A (west) → ward doors (east). Two dead lifts on the south wall, a row of seats and a drinks machine that
// still hums on the north wall, the norovirus notices where you cannot miss them on the way in (DOC-03).

const LIFT_LOBBY = [
  { type: 'clutter', room: 'lift_lobby', x: 4, z: 20.5, rot: 0, snap: false, opts: { set: 'lobby', origin: [4, 20.5] } },
  { type: 'lift_doors_dead', room: 'lift_lobby', x: 2.5, z: 23.9 },
  { type: 'lift_doors_dead', room: 'lift_lobby', x: 5.3, z: 23.9 },
  { type: 'boxes', room: 'lift_lobby', x: 0.72, z: 23.42, rot: 0.5, opts: { seed: 5 } },
  { type: 'door_plate', room: 'lift_lobby', x: 3.9, z: 23.9, opts: { text: 'LEVEL 4', w: 0.62, y: 2.0 } },

  // DOC-03, on the wall beside the ward doors
  // (line sizes are fractions of the sheet's height)
  { id: 'lobby_notice_noro', type: 'notice_a4', room: 'lift_lobby', x: 7.9, z: 19.2, opts: { style: 'warning', w: 0.3, h: 0.42, y: 1.52, lines: [
    { text: '', size: 0.05 },
    { text: 'NOROVIRUS', size: 0.105, bold: true, font: 'sans', align: 'center', color: 'red' }, { rule: true },
    { text: '', size: 0.03 },
    { text: 'MASKS MUST', size: 0.084, bold: true, font: 'sans', align: 'center' },
    { text: 'BE WORN ON', size: 0.084, bold: true, font: 'sans', align: 'center' },
    { text: 'ALL WARDS.', size: 0.084, bold: true, font: 'sans', align: 'center' },
    { text: '', size: 0.07 },
    { text: 'Infection Control', size: 0.05, align: 'center' },
    { text: 'Hollowmere General Hospital', size: 0.042, align: 'center' },
  ] } },
  { id: 'lobby_notice_closed', type: 'notice_a4', room: 'lift_lobby', x: 7.9, z: 18.8, opts: { w: 0.3, h: 0.42, y: 1.5, lines: [
    { text: '', size: 0.07 },
    { text: 'LARKSPUR IS', size: 0.078, bold: true, font: 'sans', align: 'center' },
    { text: 'CLOSED', size: 0.165, bold: true, font: 'sans', align: 'center' },
    { text: '', size: 0.05 },
    { text: 'TO ADMISSIONS', size: 0.066, bold: true, font: 'sans', align: 'center' },
    { text: 'UNTIL SATURDAY.', size: 0.058, bold: true, font: 'sans', align: 'center' },
    { text: '', size: 0.08 },
    { text: 'Bed Management', size: 0.05, align: 'center' },
  ] } },
  { type: 'gel_dispenser', room: 'lift_lobby', x: 7.9, z: 18.35, opts: { sign: false } },
  { type: 'fire_extinguisher', room: 'lift_lobby', x: 7.9, z: 22.5 },

  // Stair A
  { type: 'exit_sign', room: 'lift_lobby', x: 0.1, z: 20.5 },
  { type: 'radiator', room: 'lift_lobby', x: 0.1, z: 18.5, opts: { w: 1.2 } },
  { type: 'poster', room: 'lift_lobby', x: 0.1, z: 22.3, opts: { variant: 'fire' } },

  // north wall: waiting seats, the makers' portraits (left free), the drinks machine
  { type: 'plant', room: 'lift_lobby', x: 0.6, z: 17.6, opts: { seed: 3 } },
  { type: 'chair_row', room: 'lift_lobby', x: 2.2, z: 17.42, rot: S, opts: { missing: 2 } },
  { type: 'poster', room: 'lift_lobby', x: 2.2, z: 17.1, opts: { variant: 'visiting' } },
  { type: 'trash_bin', room: 'lift_lobby', x: 5.75, z: 17.4, rot: S },
  { type: 'vending', room: 'lift_lobby', x: 6.75, z: 17.52, rot: S },
];

/* ------------------------------------------------------------------ staff room */
// The one room on the ward that belongs to the staff: a cast-off desk for a table, three chairs, six lockers,
// a kettle under the window. The player's chair faces the door glass and, 40 m beyond it, Room 9.

const LOCKERS = [1, 2, 3, 4, 5, 6].map((n) => ({
  id: 'locker_' + n, type: 'locker', room: 'staff_room', x: 4.95 + (n - 1) * 0.45, z: 16.65, rot: N, opts: { number: n },
}));

const STAFF_ROOM = [
  { type: 'clutter', room: 'staff_room', x: 4, z: 13.5, rot: 0, snap: false, opts: { set: 'staff', origin: [4, 13.5] } },
  // the table and the three seats the script uses
  { id: 'staff_table', type: 'desk_office', room: 'staff_room', x: 4.8, z: 13.0, rot: N },
  { id: 'staff_chair_player', type: 'chair', room: 'staff_room', x: 3.7, z: 13.25, rot: E },   // = staff_seat
  { id: 'staff_chair_n', type: 'chair', room: 'staff_room', x: 4.8, z: 12.15, rot: S },
  { id: 'staff_chair_e', type: 'chair', room: 'staff_room', x: 5.95, z: 13.2, rot: W },

  // lockers 1..6 along the south wall (6 is Casey's: hide spot, DOC-01 on its header)
  ...LOCKERS,
  { id: 'locker6_note', type: 'sticky_note', room: 'staff_room', x: 7.2 - 0.13, z: 16.398, rot: N, snap: false,
    opts: { text: "Locker 6 is yours. Tunic's a bit big, sorry. SO glad you're here. D x", y: 1.752 } },
  { type: 'file_box', room: 'staff_room', x: 5.42, z: 16.68, y: 1.8, rot: 0.2, opts: { label: 'LOST PROPERTY' } },

  // tea point under the north window
  // (the units stand 10 cm into the wall: a 0.44 m worktop leaves Dani room to stand at dani_kettle)
  { type: 'cabinet_low', room: 'staff_room', x: 2.65, z: 10.27, rot: S, opts: { w: 1.8, ajar: 3 } },
  { id: 'kettle', type: 'kettle', room: 'staff_room', x: 2.2, z: 10.33, y: 0.9, rot: S - 0.7 },
  { type: 'mug', room: 'staff_room', x: 2.72, z: 10.4, y: 0.9, rot: 0.6, opts: { color: 0x7f9aa6, empty: true } },
  { type: 'mug', room: 'staff_room', x: 2.86, z: 10.31, y: 0.9, rot: 2.2, opts: { color: 0xa9a08a, empty: true } },
  { type: 'mug', room: 'staff_room', x: 3.02, z: 10.38, y: 0.9, rot: -1.1, opts: { color: 0x8a4a3a, empty: true } },
  { type: 'window_night', room: 'staff_room', x: 2.65, z: 10.1, opts: { w: 1.4, h: 1.2, sill: 1.05, blinds: 0.45, seed: 3 } },
  { id: 'staff_radio', type: 'radio_small', room: 'staff_room', x: 3.12, z: 10.207, y: 1.0175, rot: S },
  { type: 'trash_bin', room: 'staff_room', x: 3.85, z: 10.33, rot: S },
  { type: 'window_night', room: 'staff_room', x: 6.15, z: 10.1, opts: { w: 1.4, h: 1.3, sill: 0.95, blinds: 0.72, seed: 11 } },
  { type: 'radiator', room: 'staff_room', x: 6.15, z: 10.1, opts: { w: 1.2 } },

  // the soft corner: an armchair by the standard lamp (level.js stands the lamp at fixture SR_lamp), a sofa under
  // the portraits
  { type: 'armchair', room: 'staff_room', x: 0.62, z: 10.63, rot: S, opts: { color: 0x5a4c42, antimacassar: false } },
  { type: 'sofa', room: 'staff_room', x: 0.52, z: 14.6, rot: E },
  { type: 'radiator', room: 'staff_room', x: 0.1, z: 12.4, opts: { w: 1.0 } },
  { type: 'boxes', room: 'staff_room', x: 0.7, z: 16.45, rot: -0.3, opts: { seed: 9 } },

  // walls
  { id: 'corkboard', type: 'corkboard', room: 'staff_room', x: 7.9, z: 11.0, opts: { y: 1.64 } },
  { id: 'staff_clock', type: 'clock', room: 'staff_room', x: 7.9, z: 12.0, opts: { time: '20:45' } },
  { type: 'coat_hook', room: 'staff_room', x: 7.9, z: 15.2, opts: { color: 0x2b3440 } },
  { type: 'noticeboard', room: 'staff_room', x: 2.3, z: 16.9, opts: { seed: 4, y: 1.64 } },
  { type: 'poster', room: 'staff_room', x: 3.6, z: 16.9, opts: { variant: 'nosmoking' } },
];

/* ------------------------------------------------------------------- west link */
// A corridor: nothing on the floor. Gel as you come through the ward doors, the ward noticeboard, a night window
// at the south end. (The fire point is on the hall wall just round the corner.)

const WEST_LINK = [
  // west wall: the ward doors, with the way out signed above them
  { type: 'exit_sign', room: 'corr_west', x: 8.1, z: 20.5, opts: { y: 2.36 } },
  { type: 'gel_dispenser', room: 'corr_west', x: 8.1, z: 19.2 },
  { type: 'noticeboard', room: 'corr_west', x: 8.1, z: 17.4, opts: { seed: 21, w: 1.2, h: 0.9, y: 1.64 } },
  { type: 'vent_grille', room: 'corr_west', x: 8.1, z: 22.7 },
  // east wall: what you see as you come through the doors
  { type: 'poster', room: 'corr_west', x: 10.9, z: 20.5, opts: { variant: 'handwash' } },
  { type: 'poster', room: 'corr_west', x: 10.9, z: 17.8, opts: { variant: 'handwash' } },
  { type: 'sign_hanging', room: 'corr_west', x: 9.5, z: 16.3, rot: N, opts: { text: 'BEDS 1 \u2013 9   NURSES\u2019 STATION', w: 1.6 } },
  // south end (exterior wall)
  { type: 'window_night', room: 'corr_west', x: 9.5, z: 23.9, opts: { w: 1.5, h: 1.3, blinds: 0.25, seed: 5 } },
  { type: 'radiator', room: 'corr_west', x: 9.5, z: 23.9, opts: { w: 1.3 } },
];

/* --------------------------------------------------------------------- kitchen */
// Tiled galley: steel worktop down the west wall with the patients' water jugs, the fridge in the corner, a store
// cupboard, the tea trolley parked by the hatch door.

const KITCHEN = [
  { type: 'cabinet_low', room: 'kitchen', x: 11.37, z: 18.2, rot: E, opts: { w: 3.6, ajar: 5 } },
  { type: 'water_jugs', room: 'kitchen', x: 11.38, z: 17.05, y: 0.9, rot: E },
  { type: 'water_jugs', room: 'kitchen', x: 11.38, z: 17.75, y: 0.9, rot: E, opts: { count: 4, red: 1 } },
  { type: 'kettle', room: 'kitchen', x: 11.36, z: 19.25, y: 0.9, rot: E + 0.5 },
  { type: 'mug', room: 'kitchen', x: 11.42, z: 18.7, y: 0.9, rot: 1, opts: { color: 0xcfc7a8, empty: true } },
  { type: 'mug', room: 'kitchen', x: 11.3, z: 18.82, y: 0.9, rot: 2.6, opts: { color: 0xcfc7a8, empty: true } },
  { type: 'notice_a4', room: 'kitchen', x: 11.1, z: 17.4,
    opts: { title: 'WATER JUGS', lines: ['Blue lid: fresh at 06:00 and 18:00', 'Red lid: FLUID RESTRICTION', 'Check the board first.'], y: 1.5 } },
  { type: 'fridge_kitchen', room: 'kitchen', x: 11.42, z: 20.5, rot: E },
  { type: 'clipboard', room: 'kitchen', x: 12.2, z: 20.9, y: 1.4, wall: true, opts: { hang: true, title: 'FRIDGE TEMP' } },
  { type: 'sink', room: 'kitchen', x: 11.78, z: 15.325, rot: S, opts: { mirror: false } },
  { type: 'poster', room: 'kitchen', x: 11.78, z: 15.1, opts: { variant: 'handwash', y: 1.78 } },
  { type: 'towel_dispenser', room: 'kitchen', x: 11.1, z: 15.62 },
  { type: 'trash_bin', room: 'kitchen', x: 14.0, z: 15.42, rot: S },
  { type: 'cabinet_tall', room: 'kitchen', x: 14.665, z: 16.45, rot: W, opts: { doors: 'solid', seed: 5 } },
  { id: 'tea_trolley', type: 'tea_trolley', room: 'kitchen', x: 14.5, z: 19.7, rot: N },
  { type: 'vent_grille', room: 'kitchen', x: 13.0, z: 20.9 },
  { type: 'boxes', room: 'kitchen', x: 12.9, z: 20.56, rot: S + 0.1, opts: { seed: 2 } },
];

/* -------------------------------------------------------------------- day room */
// Eight high-backed chairs round a wall television nobody is watching; the piano and the jigsaw in the west half.
// The x = 20 lane between the two doors stays empty: it is the cut-through to the south corridor.
// No exterior wall, so no window: the room is lit by one panel and one that has failed.

// Chairs round the edge, the way they stand in every day room: a row along each long wall and two with their backs
// to the door lane, all turned a little toward the television. The middle of the ring is empty (tv_chair).
const DAY_CHAIR_AT = [
  [21.9, 15.64], [22.9, 15.64], [23.9, 15.64],       // north row
  [21.4, 17.4], [21.4, 18.6],                        // backs to the lane
  [21.9, 20.36], [22.9, 20.36], [23.9, 20.36],       // south row
];
const DAY_CHAIRS = DAY_CHAIR_AT.map(([x, z], i) => {
  // facing the middle of the ring, pulled a third of the way round toward the screen
  const fx = (z < 17 ? 0 : z > 19 ? 0 : 1), fz = (z < 17 ? 1 : z > 19 ? -1 : 0);
  const tx = 24.6 - x, tz = 18.0 - z, tl = Math.hypot(tx, tz) || 1;
  const dx = fx + 0.45 * tx / tl, dz = fz + 0.45 * tz / tl;
  return { id: 'day_chair_' + (i + 1), type: 'high_chair', room: 'day_room', x, z, rot: +Math.atan2(-dx, -dz).toFixed(3) };
});

const DAY_ROOM = [
  { id: 'tv', type: 'tv', room: 'day_room', x: 24.9, z: 18.0, opts: { state: 'off' } },
  { type: 'cabinet_low', room: 'day_room', x: 24.62, z: 18.0, rot: W, opts: { w: 0.9, ajar: -1 } },
  { type: 'flowers', room: 'day_room', x: 24.62, z: 17.8, y: 0.9, opts: { seed: 2 } },
  ...DAY_CHAIRS,

  // west half
  { type: 'piano', room: 'day_room', x: 15.47, z: 19.75, rot: E },
  { type: 'chair', room: 'day_room', x: 16.28, z: 19.7, rot: W + 0.25 },
  { type: 'teddy', room: 'day_room', x: 15.42, z: 19.25, y: 1.255, rot: E + 0.4 },
  // (the story stacks the chairs at (16.2, 16.2) and (17.1, 16.2) on Thursday: the north-west corner stays empty)
  { type: 'jigsaw_table', room: 'day_room', x: 17.65, z: 17.95, rot: 0.08 },
  { type: 'chair', room: 'day_room', x: 16.93, z: 17.9, rot: E + 0.12 },
  { type: 'chair', room: 'day_room', x: 17.75, z: 18.7, rot: N - 0.35 },
  { type: 'whiteboard', room: 'day_room', x: 18.2, z: 15.1, opts: { w: 1.1, h: 0.8, y: 1.62, lines: [
    { text: 'TODAY IS', size: 0.11, bold: true, align: 'center' },
    { text: 'Sunday', size: 0.2, hand: true, color: 'blue', align: 'center' },
    { text: 'The weather is:   dry', size: 0.085 },
    { text: 'Next meal:   breakfast', size: 0.085 },
    { text: 'You are on LARKSPUR WARD', size: 0.075, bold: true },
  ] } },
  { type: 'poster', room: 'day_room', x: 15.1, z: 16.7, opts: { variant: 'quiet' } },

  // east half, round the ring
  { type: 'noticeboard', room: 'day_room', x: 23.2, z: 15.1, opts: { seed: 33, w: 1.0, h: 0.75, y: 1.68 } },
  { type: 'plant', room: 'day_room', x: 24.45, z: 15.55, opts: { seed: 14 } },
  { type: 'chair_stack', room: 'day_room', x: 24.6, z: 20.5, rot: N, opts: { count: 4 } },
];

export const PROPS = [...LIFT_LOBBY, ...STAFF_ROOM, ...WEST_LINK, ...KITCHEN, ...DAY_ROOM];
