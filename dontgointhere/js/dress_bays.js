// dress_bays.js — set dressing for the patient bays on the north side of the hall:
// Bay A (Beds 1–2), Bay B (Beds 3–4), Bay C (Beds 5–6) and Side Room 8. Spread into leveldata.js PROPS.
//
// Rooms are 6 m deep (z 6 .. 12; inner wall faces at 6.1 and 11.9). Every bay has the same FIXED services, because
// it is one building: a window with a radiator under it in the middle of the north wall, a pedal bin by the archway,
// and at each bed head a number plate with a nurse-call lamp over it. What differs is who is (or is not) in the beds.
// There is deliberately NO basin in these rooms: the ward's one hand-wash sink is the story's, in the hall outside
// Room 8 (and a hand_sink's footprint would poke through the wall into the next room).
// The beds stand where leveldata BEDS puts them, 0.8 m clear of the head wall, with locker and monitor on their anchors.
//
// STORY-CRITICAL IDS (contract addendum) — all placed here:
//   bed{n}           ward_bed       n = 1,2,3,4,5,6,8   at leveldata BEDS[n]; api setState / setRails / setOccupant
//                                   1,2,4,6,8 start 'occupied' (dressed for a character lying at y = 0.60),
//                                   3 and 5 start 'stripped' with nothing stored underneath (hide spots) and their
//                                   rails pinned up (opts.rails: true; api.setRails(false) drops them)
//   curtain_bed{n}   curtain_u      api setOpen(0 drawn .. 1 pulled back to the head wall), rustle()
//   locker_bed{n}    bedside        at anchor bed{n}_locker; top y = 0.787; the middle and front of every top is
//                                   left clear for what the story puts there (mints, cups, teeth, glasses)
//   chart_bed{n}     chart          hooked over the foot board (0.7 m in front of anchor bed{n}_foot); api setSigned / setLines
//   monitor_bed{n}   monitor        n = 1,2,4,6,8 at anchor bed{n}_monitor; api setState, bpm
//   lamp_bed{n}      call_lamp      on the head wall, y = 2.0; api setState('off'|'amber'|'red')
//   ventilator_bed8  ventilator     api setOn        oxygen_bed6  oxygen_tube   api setOn
// EXTRA IDS (not in the contract; harmless if the story ignores them):
//   table_bed{n}     overbed_table  n = 1,2,4,6 across the foot end of the bed; top y = 0.964
//   window_bay_a / _b / _c / window_room8   window_night; api flash(strength) — lightning (they all share one sky)
// Everything without an id is static and is merged into its room's batch.

const PI = Math.PI;
const N = 0, S = PI, W = PI / 2, E = -PI / 2;     // the way a prop's FRONT (its local −Z) faces
// A wall prop's front points into the room, so on the north wall it faces S, on the west wall E, and so on.
const WALL_N = 6.1;                                // inner face of the north wall (the south wall's is 11.9)

const TOP_TABLE = 0.964, TOP_LOCKER = 0.787;
// Draw calls: every distinct textured / transparent material in a room is one more batch, and from the hall all
// three bays are on screen at once. So the small things are few and share materials: one kind of jug, one tissue
// box, wipe-clean chairs in the same paint as the rest of the ward.
const JUG = { count: 1, red: 9 };
const VINYL = { color: 0x2c3a36 };

const P = (type, room, x, z, rot = 0, opts = {}, extra = {}) => ({ type, room, x, z, rot, y: 0, opts, ...extra });

/** Who is in which bed on Monday night (leveldata BEDS); null = the bed is stripped. */
const PATIENT = {
  1: { chart: 'PYM  W.', bpm: 64 },
  2: { chart: 'CALLOWAY  E.', bpm: 78 },
  3: null,
  4: { chart: 'OKORO  J.', bpm: 70 },
  5: null,
  6: { chart: 'BELL  A.', bpm: 84 },
};

/**
 * One bed space with its head against the north wall: bed, U curtain, locker (east side of the head), monitor (west
 * side, occupied beds only), chart on the foot board, and the bed-head wall — number plate with the call lamp over it.
 */
function bedSpace(n, room, bx, { curtain = 1, monitorYaw = S, lockerYaw = S, drawer = 0, seed = n } = {}) {
  const who = PATIENT[n], bz = 8;
  const out = [
    // a stripped bed keeps its side rails pinned UP, so the space under it is open to view from the bed's sides
    P('ward_bed', room, bx, bz, S, who ? { state: 'occupied', seed } : { state: 'stripped', rails: true, seed }, { id: 'bed' + n }),
    // the track runs from the head wall to 0.4 m past the foot board; the cloth bunches at the wall when open
    P('curtain_u', room, bx, 7.775, S, { w: 2.4, d: 3.35, open: curtain }, { id: 'curtain_bed' + n }),
    P('bedside', room, bx + 0.85, bz - 0.72, lockerYaw, { drawer }, { id: 'locker_bed' + n }),
    P('chart', room, bx, bz + 1.063, S, who ? { name: who.chart, bed: n, y: 0.672 } : { name: '\u2014', bed: n, rows: [], y: 0.672 },
      { id: 'chart_bed' + n, snap: false }),
    P('door_plate', room, bx, WALL_N, S, { text: 'BED ' + n, w: 0.3, y: 1.7 }),
    P('call_lamp', room, bx, WALL_N, S, { y: 2.0 }, { id: 'lamp_bed' + n }),
  ];
  if (who) {
    out.push(P('monitor', room, bx - 0.85, bz - 0.72, monitorYaw, { state: 'normal', bpm: who.bpm, seed: n }, { id: 'monitor_bed' + n }));
  }
  return out;
}

/**
 * An overbed table across the foot end of bed n + what is on it. Its column stands on the west side and the top stops
 * short of the east edge, so the side anchor stays clear and somebody can sit on that edge of the bed (Aggie, N4).
 */
function overbed(n, room, bx, things = []) {
  const tx = bx - 0.24, tz = 8.72;
  const out = [P('overbed_table', room, tx, tz, S, {}, { id: 'table_bed' + n })];
  for (const [type, dx, dz, rot, opts, extra] of things) out.push({ ...P(type, room, tx + dx, tz + dz, rot || 0, opts || {}, extra || {}), y: TOP_TABLE });
  return out;
}

/** Things standing on a bedside locker top; offsets from its centre (the centre itself stays clear for the story). */
function onLocker(room, bx, things) {
  const lx = bx + 0.85, lz = 7.28;
  return things.map(([type, dx, dz, rot, opts]) => ({ ...P(type, room, lx + dx, lz + dz, rot || 0, opts || {}), y: TOP_LOCKER }));
}

/** The services every bay has. x0 = the bay's west wall line. */
function bayServices(room, x0, key, { blinds = 0.3, seed = 1 } = {}) {
  const cx = x0 + 4;
  return [
    P('window_night', room, cx, WALL_N, S, { w: 1.5, h: 1.3, sill: 0.95, blinds, seed, glow: false }, { id: 'window_' + key }),
    P('radiator', room, cx, WALL_N, S, { w: 1.3 }),
    P('trash_bin', room, cx + 1.62, 11.62, N, {}),            // pedal bin just inside the archway
  ];
}

/* ------------------------------------------------------------------ Bay A */
// Beds 1 and 2: Mr Pym and Edie. The lived-in bay, nearest the station — the one that still looks like a ward.

const BAY_A = [
  ...bayServices('bay_a', 20, 'bay_a', { blinds: 0.32, seed: 3 }),
  ...bedSpace(1, 'bay_a', 22, { monitorYaw: S - 0.3, lockerYaw: S - 0.06 }),
  ...bedSpace(2, 'bay_a', 26, { monitorYaw: S + 0.25, lockerYaw: S + 0.05 }),

  // Mr Pym: a jug he can reach, his tissues
  ...overbed(1, 'bay_a', 22, [['water_jugs', -0.1, 0.0, 0.04, JUG]]),
  ...onLocker('bay_a', 22, [['tissue_box', -0.07, -0.15, 0.12]]),

  // Edie: her jug and tissues, flowers going over; and between the beds the high-backed chair she is never in
  ...overbed(2, 'bay_a', 26, [['water_jugs', -0.12, 0.01, -0.05, JUG], ['tissue_box', 0.25, 0.02, -0.3]]),
  ...onLocker('bay_a', 26, [['flowers', -0.11, -0.12, 0, { seed: 7 }]]),
  P('high_chair', 'bay_a', 24.0, 7.12, N + 0.06, {}),          // turned to the window, its back to the archway
  P('notice_a4', 'bay_a', 26.82, WALL_N, S, { y: 1.42, title: 'THIS IS ME', lines: ['I am EDIE.', 'I am 91.', 'My daughter is', 'MARGARET.', 'Tea, two sugars.'] }),

  // two visitors' chairs that have not been moved all week
  P('chair', 'bay_a', 21.3, 11.52, N + 0.04, VINYL),
  P('chair', 'bay_a', 21.92, 11.5, N - 0.07, VINYL),
  P('poster', 'bay_a', 27.9, 9.9, W, { variant: 'visiting' }),
];

/* ------------------------------------------------------------------ Bay B */
// Bed 3 is stripped (hide spot beneath it: nothing is stored under or against its open side). Bed 4 is Mr Okoro.

const BAY_B = [
  ...bayServices('bay_b', 28, 'bay_b', { blinds: 0.46, seed: 11 }),
  ...bedSpace(3, 'bay_b', 30, { drawer: 0.75, lockerYaw: S + 0.1 }),
  ...bedSpace(4, 'bay_b', 34, { monitorYaw: S + 0.3, lockerYaw: S - 0.04 }),

  // the empty half: a bare drip stand, and the table nobody needs pushed to the wall
  P('iv_stand', 'bay_b', 28.5, 6.75, 0.7, { bag: false }),
  P('overbed_table', 'bay_b', 28.44, 8.75, W, {}),

  // Mr Okoro (his pad and marker are in his good hand — the cast's): tissues where that hand can reach, and the
  // high-backed chair he is sat out in by day
  ...overbed(4, 'bay_b', 34, [['tissue_box', 0.2, 0.02, 0.35]]),
  P('high_chair', 'bay_b', 35.28, 11.2, 2.45, {}),
  P('notice_a4', 'bay_b', 34.82, WALL_N, S, { y: 1.42, title: 'Mr OKORO', lines: ['CANNOT SPEAK.', 'He can hear you.', 'He understands.', 'GIVE HIM THE PAD.'] }),
];

/* ------------------------------------------------------------------ Bay C */
// Bed 5 is stripped (hide spot). Bed 6 is Aggie: oxygen, and going home on Thursday.

const BAY_C = [
  ...bayServices('bay_c', 36, 'bay_c', { blinds: 0.24, seed: 23 }),
  ...bedSpace(5, 'bay_c', 38, { lockerYaw: S - 0.08 }),
  ...bedSpace(6, 'bay_c', 42, { monitorYaw: S + 0.3, lockerYaw: S + 0.03 }),

  // the empty half has become somewhere to leave things: stores nobody unpacked, two bare drip stands in the corner
  P('boxes', 'bay_c', 36.68, 11.5, N, { seed: 9, tall: true }),
  P('iv_stand', 'bay_c', 36.45, 6.55, 0.4, { bag: false }),
  P('iv_stand', 'bay_c', 36.55, 7.42, 2.2, { bag: false }),

  // Aggie: piped oxygen to the pillow, her jug, a chair for whoever is fetching her on Thursday; her locker top is
  // left bare for the story (the mint, the glasses, the crossword, the cup)
  P('oxygen_tube', 'bay_c', 42.75, WALL_N, S, { to: [0.35, 0.7, -1.25], mask: false, on: true }, { id: 'oxygen_bed6' }),
  ...overbed(6, 'bay_c', 42, [['water_jugs', -0.1, 0.0, 0.03, JUG]]),
  P('chair', 'bay_c', 43.52, 10.05, W + 0.08, VINYL),
  P('notice_a4', 'bay_c', 43.3, WALL_N, S, { y: 1.5, title: 'DISCHARGE', lines: ['Ms A. BELL', 'HOME THURSDAY', 'a.m. transport', 'booked'] }),
  P('poster', 'bay_c', 43.9, 8.9, W, { variant: 'nosmoking' }),
];

/* ------------------------------------------------------------ Side Room 8 */
// The unknown man from the canal. Head against the east wall — the wall it shares with Side Room 9. A machine
// breathing, a monitor, and nothing that belongs to anybody: no cards, no flowers, a locker with nothing on it,
// one chair squared to the wall that nobody has sat in.

const ROOM_8 = [
  P('ward_bed', 'side_room_8', 49.75, 9, W, { state: 'occupied', seed: 8 }, { id: 'bed8' }),
  P('curtain_u', 'side_room_8', 49.55, 9, W, { w: 2.6, d: 2.7, open: 1 }, { id: 'curtain_bed8' }),
  P('bedside', 'side_room_8', 50.45, 8.15, W, {}, { id: 'locker_bed8' }),
  P('monitor', 'side_room_8', 50.45, 9.9, 1.95, { state: 'normal', bpm: 58, seed: 8 }, { id: 'monitor_bed8' }),
  P('chart', 'side_room_8', 48.687, 9, W, { name: 'UNKNOWN MALE', bed: 8, y: 0.672 }, { id: 'chart_bed8', snap: false }),
  P('door_plate', 'side_room_8', 50.9, 9, W, { text: 'BED 8', w: 0.3, y: 1.7 }),
  P('call_lamp', 'side_room_8', 50.9, 9, W, { y: 2.0 }, { id: 'lamp_bed8' }),
  // the ventilator stands north of the pillow with its panel toward the door and its hoses over the rail
  P('ventilator', 'side_room_8', 49.85, 8.14, PI - 1.0, { side: 'left', rate: 12, on: true }, { id: 'ventilator_bed8' }),
  P('iv_stand', 'side_room_8', 49.12, 8.08, 0, { pump: true, to: [0.5, 0.7, 0.68] }),

  P('window_night', 'side_room_8', 47.3, WALL_N, S, { w: 1.5, h: 1.3, sill: 0.95, blinds: 0.78, seed: 31, glow: false }, { id: 'window_room8' }),
  P('radiator', 'side_room_8', 47.3, WALL_N, S, { w: 1.3 }),
  P('trash_bin', 'side_room_8', 45.2, 11.62, N, { color: 0xb8932a }),      // clinical waste, by the door
  P('chair', 'side_room_8', 44.42, 10.4, E, VINYL),
  // the wall he shares with Room 9: a grille, high up, where the sound comes through
  P('vent_grille', 'side_room_8', 50.9, 10.75, W, { w: 0.5, h: 0.3, y: 2.3 }),
];

export const PROPS = [...BAY_A, ...BAY_B, ...BAY_C, ...ROOM_8];
