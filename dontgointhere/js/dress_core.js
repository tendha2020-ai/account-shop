// dress_core.js — set dressing for the core block and the service end of Larkspur Ward:
// sluice, assisted bathroom, relatives' room, store, south corridor, service lobby and the bed-lift car.
// leveldata.js spreads PROPS into its own list; level.js builds, snaps and batches them.
//
// Conventions (props.js / props2.js headers): x = east, z = south, metres. A prop's FRONT is its −Z, so
// `rot` below is written as the way the front faces: N (north, −z), S, E, W. Wall props (PROP_INFO place
// 'wall') are snapped to the nearest wall face of their room by level.js and turned into the room, so they
// only need a point within 0.3 m of the wall. Surface props take the height of what they stand on as `y`.
// Only things the story moves or drives carry an `id`; everything else is merged into its room's batch.
//
// Story-critical ids placed here (CONTRACT2): bath, bath_curtain, wheelchair_main, resus_dummy,
// store_cupboard, lift_panel_4, lift_indicator_4, key_switch_4, pa_handset.
// Nothing night-specific lives here (mints, cups, wet patches, extra wheelchairs, the cage Gideon pulls).
// Two entries hang on door leaves (`door`, `side`, `dx` from the hinge): the bathroom's ENGAGED plate and DOC-16.

const N = 0, W = Math.PI / 2, E = -Math.PI / 2, S = Math.PI;

/** A floor prop. */
const put = (type, room, x, z, rot = 0, opts = null, more = null) => ({ type, room, x, z, rot, y: 0, ...(opts ? { opts } : null), ...more });
/** A surface prop standing on something `y` metres high. */
const on = (type, room, x, z, y, rot = 0, opts = null, more = null) => ({ type, room, x, z, rot, y, ...(opts ? { opts } : null), ...more });
/** A wall prop: give a point on (or within 0.3 m of) the wall; level.js does the rest. */
const wall = (type, room, x, z, opts = null, more = null) => ({ type, room, x, z, rot: 0, y: 0, ...(opts ? { opts } : null), ...more });

const TOP_BEDSIDE = 0.787, TOP_CABINET = 0.9, SEAT = 0.46;
const ROSE = 0x8a5e58;        // the relatives' room three-piece: the armchairs' faded rose velour
const YELLOW = 0xb8932a;      // clinical-waste yellow (props.js palette)

/* ------------------------------------------------------------------ sluice */
// x 25..29, z 15..21, tiled. Doors: south (27, 21) to the south corridor, east (29, 18) to the bathroom.
// The dirty end is the north wall; the lane from the south door to the bathroom door stays empty.

const SLUICE = [
  put('macerator', 'sluice', 25.62, 15.57, S),
  put('sink', 'sluice', 26.5, 15.33, S, { mirror: false }),
  wall('bedpan_rack', 'sluice', 27.35, 15.1),
  wall('bedpan_rack', 'sluice', 28.12, 15.1),
  put('trash_bin', 'sluice', 27.3, 15.42, S, { color: YELLOW }),
  put('trash_bin', 'sluice', 28.2, 15.42, S),
  wall('vent_grille', 'sluice', 26.5, 15.1),
  wall('hand_sink', 'sluice', 28.9, 16.5),
  wall('towel_dispenser', 'sluice', 28.9, 17.08),
  put('shelf', 'sluice', 25.345, 17.0, E, { seed: 21 }),
  put('mop_bucket', 'sluice', 25.56, 18.35, E),
  put('wet_sign', 'sluice', 25.45, 19.1, 0.5),
  put('linen_bags', 'sluice', 25.72, 20.42, N, { count: 4 }),
  put('cabinet_low', 'sluice', 28.62, 19.6, W),
  on('file_box', 'sluice', 28.62, 19.75, TOP_CABINET, W + 0.12, { label: 'GLOVES  M' }),
  put('trash_bin', 'sluice', 28.5, 20.55, W, { color: YELLOW }),
  put('drain', 'sluice', 27.0, 17.0, 0, { size: 0.3 }),
  wall('pipe_run', 'sluice', 25.1, 18.0, { length: 5.6 }),
  wall('notice_a4', 'sluice', 28.2, 20.9, { title: 'DIRTY UTILITY', lines: ['Bedpans and bottles: macerator only.', 'Red bags: soiled and infected linen.', 'Mop heads are changed nightly.', 'Now wash your hands.'], w: 0.3, h: 0.42, y: 1.5 }),
];

/* -------------------------------------------------------- assisted bathroom */
// x 29..34, z 15..21, tiled. Doors: north (31.5, 15) to the hall, west (29, 18) to the sluice.
// The hoist bath is free-standing at the bath_tub anchor with its taps at the east end (bath_tap) and its
// rail side toward the door; the shower curtain hangs behind it and screens the wet corner where the player
// hides (bath_curtain_hide, 33 / 20.2).

const BATHROOM = [
  put('hoist_bath', 'bathroom', 32.6, 19.4, S, null, { id: 'bath' }),
  put('shower_curtain', 'bathroom', 32.9, 19.96, N, { w: 2.0, h: 2.0, side: 'right', open: 0.08 }, { id: 'bath_curtain' }),
  put('drain', 'bathroom', 33.0, 20.45, 0, { size: 0.22 }),
  put('drain', 'bathroom', 31.2, 18.3, 0, { size: 0.3 }),
  put('toilet', 'bathroom', 33.54, 16.5, W),
  put('sink', 'bathroom', 33.05, 15.33, S),
  wall('towel_dispenser', 'bathroom', 32.45, 15.1),
  put('linen_skip', 'bathroom', 29.42, 15.48, E),
  // towels; it also stands over the back of the sluice's hand basin, whose collider comes through this wall
  put('shelf', 'bathroom', 29.345, 16.5, E, { w: 0.8, seed: 44 }),
  put('chair', 'bathroom', 29.42, 19.25, E),
  put('commode', 'bathroom', 29.8, 20.4, -0.55),
  wall('radiator', 'bathroom', 30.75, 20.9, { w: 1.0 }),
  wall('notice_a4', 'bathroom', 33.9, 18.2, { title: 'BATH HOIST', lines: ['Two staff at all times.', 'Check the water: 38\u00b0C, no hotter.', 'Never leave a patient in the bath.', 'Turn the taps OFF.'], w: 0.3, h: 0.42, y: 1.5 }),
  wall('vent_grille', 'bathroom', 30.4, 20.9),
  // the ENGAGED slider on the hall face of the door
  { type: 'door_plate', room: 'corr_main', x: 31.5, z: 15, rot: 0, door: 'd_bath', side: 'a', dx: 0.8, y: 0, opts: { text: 'ENGAGED', w: 0.17, y: 1.22 } },
];

/* ---------------------------------------------------------- relatives' room */
// x 34..39, z 15..21. One door, north (36.5, 15). No ceiling panel: only the table lamp (fixture RR_lamp at
// 38.52 / 20.6, beside the sofa). It used to be Bed 7's bay and the bed plate is still on the wall over the sofa.

const RELATIVES = [
  put('sofa', 'relatives_room', 37.4, 20.46, N, { color: ROSE }),
  put('bedside', 'relatives_room', 36.3, 20.62, N),
  on('tissue_box', 'relatives_room', 36.22, 20.54, TOP_BEDSIDE, 0.25),
  on('flowers', 'relatives_room', 36.4, 20.72, TOP_BEDSIDE, 0, { seed: 7 }),
  put('bedside', 'relatives_room', 38.52, 20.62, N),               // the lamp table at the sofa's east end (E3-18:
  on('table_lamp', 'relatives_room', 38.52, 20.6, TOP_BEDSIDE, 0),   //   Dani sits "on the sofa under the table lamp")
  put('plant', 'relatives_room', 38.55, 15.45, 0, { seed: 5 }),
  put('armchair', 'relatives_room', 38.44, 17.05, W),
  put('armchair', 'relatives_room', 37.45, 15.56, S),
  wall('leaflet_rack', 'relatives_room', 34.1, 17.2),
  put('chair_row', 'relatives_room', 34.42, 19.3, E),
  on('teddy', 'relatives_room', 34.44, 19.86, SEAT, E + 0.3),
  put('trash_bin', 'relatives_room', 34.4, 20.6, E),
  wall('poster', 'relatives_room', 35.0, 15.1, { variant: 'visiting' }),
  wall('door_plate', 'relatives_room', 37.4, 20.9, { text: 'BED 7', w: 0.24, y: 1.78 }),
  wall('radiator', 'relatives_room', 38.9, 19.1, { w: 1.0 }),
];

/* ------------------------------------------------------------------- store */
// x 39..45, z 15..21, unlit. Doors north (42, 15) and south (42, 21): a cut-through, so the lane x 41.4..42.6
// is kept empty (the story parks the dummy's wheelchair in it on Thursday). The wheelchair lives at
// wheelchair_store; the tall cupboard at store_cupboard is a hiding place.

const STORE = [
  put('shelf', 'store', 39.345, 16.05, E, { seed: 5 }),
  put('shelf', 'store', 39.345, 17.12, E, { seed: 9 }),
  put('boxes', 'store', 39.4, 18.25, E, { tall: true, seed: 2 }),
  put('wheelchair', 'store', 40.2, 19.6, N, null, { id: 'wheelchair_main' }),
  put('chair_stack', 'store', 39.42, 20.5, N, { count: 4 }),
  put('iv_stand', 'store', 39.95, 15.42, N),
  put('iv_stand', 'store', 40.47, 15.44, W),
  put('iv_stand', 'store', 40.2, 15.95, S, { bag: false }),
  put('cabinet_tall', 'store', 44.66, 16.0, W, { doors: 'solid', openable: true, empty: true }, { id: 'store_cupboard' }),
  put('shelf', 'store', 44.655, 17.3, W, { seed: 13 }),
  put('cabinet_low', 'store', 44.62, 18.5, W),
  on('resus_dummy', 'store', 44.6, 18.5, TOP_CABINET, W, null, { id: 'resus_dummy' }),
  put('oxygen_tank', 'store', 44.66, 19.5, W),
  put('oxygen_tank', 'store', 44.66, 19.93, W + 0.4),
  put('crate', 'store', 44.52, 20.6, N),
  put('commode', 'store', 43.05, 20.5, N),
  put('commode', 'store', 43.7, 20.5, N),
  put('boxes', 'store', 43.45, 15.42, S, { seed: 3 }),
];

/* ---------------------------------------------------------- south corridor */
// x 11..45, z 21..24. The whole south wall is exterior glass: eight wide windows on a 4.25 m module, a radiator
// under every other one. Everything on the floor stands against the south wall, so the corridor keeps over
// 2 m clear. One window has its blind right up — that is the one the car-park lamps look in through, and the
// row of chairs under it is where relatives wait.

const WINDOW_X = [13.1, 17.35, 21.6, 25.85, 30.1, 34.35, 38.6, 42.85];
const BLINDS = [0.55, 0.3, 0.85, 0.42, 0.68, 0, 0.78, 0.36];
const SOUTH = [
  ...WINDOW_X.map((x, i) => wall('window_night', 'corr_south', x, 23.9, { w: 2.2, h: 1.35, sill: 0.95, blinds: BLINDS[i], seed: 3 + i * 7 })),
  ...WINDOW_X.filter((x, i) => i % 2 === 0).map((x) => wall('radiator', 'corr_south', x, 23.9, { w: 1.4 })),
  put('linen_skip', 'corr_south', 27.95, 23.58, N),
  put('chair_row', 'corr_south', 34.35, 23.56, N),
  put('plant', 'corr_south', 36.45, 23.6, 0, { seed: 11 }),
  put('trash_bin', 'corr_south', 32.25, 23.66, N),
  wall('noticeboard', 'corr_south', 24.95, 21.1, { seed: 4 }),     // integrate: moved off the makers' portraits (x 23.2)
  wall('fire_extinguisher', 'corr_south', 28.3, 21.1),
  wall('gel_dispenser', 'corr_south', 26.12, 21.1),
  wall('poster', 'corr_south', 14.2, 21.1, { variant: 'cough' }),
  wall('poster', 'corr_south', 31.5, 21.1, { variant: 'blood' }),
  wall('poster', 'corr_south', 37.0, 21.1, { variant: 'nosmoking' }),
  wall('door_plate', 'corr_south', 20.88, 21.1, { text: 'DAY ROOM' }),
  wall('door_plate', 'corr_south', 42.88, 21.1, { text: 'STORE' }),
  wall('vent_grille', 'corr_south', 17.0, 21.1),
  wall('pipe_run', 'corr_south', 34.0, 21.1, { length: 9 }),
  put('sign_hanging', 'corr_south', 43.4, 22.5, W, { text: 'BED LIFT   STAIR B', w: 1.2 }),
];

/* ----------------------------------------------------------- service lobby */
// x 45..51, z 15..24, dark (its one panel is broken). East wall: Room 9's back door (51, 16.5), the porters'
// paging handset, the bed lift (51, 21). South wall: Stair B. The floor is kept open — this is where the
// chase starts.

const SERVICE = [
  wall('elevator_panel', 'service_lobby', 50.9, 19.9, null, { id: 'lift_panel_4' }),
  wall('key_switch', 'service_lobby', 50.9, 19.9, { y: 1.46 }, { id: 'key_switch_4' }),
  wall('lift_indicator', 'service_lobby', 50.9, 21.0, { floor: '4' }, { id: 'lift_indicator_4' }),
  wall('pa_handset', 'service_lobby', 50.9, 19.0, null, { id: 'pa_handset' }),
  // DOC-16, on the fire door itself
  { type: 'notice_a4', room: 'service_lobby', x: 48, z: 24, rot: 0, door: 'd_stair_b', side: 'a', dx: 0.49, y: 0,
    opts: { style: 'warning', lines: ['FIRE EXIT', 'STAIR B', 'PUSH BAR TO OPEN', 'THIS DOOR IS ALARMED'], w: 0.3, h: 0.42, y: 1.52, tilt: 0 } },
  // linen cage parking, west of the fire door (the anchor cage_park is the empty slot beside this one)
  put('linen_cage', 'service_lobby', 47.02, 23.33, S),
  wall('notice_a4', 'service_lobby', 46.25, 23.9, { title: 'LINEN CAGES', lines: ['Park here. Brakes ON.', 'Do not block the fire exit.', 'Collection 06:00. Porters.'], w: 0.3, h: 0.42, y: 1.55 }),
  wall('window_night', 'service_lobby', 49.85, 23.9, { w: 1.4, h: 1.35, sill: 0.95, blinds: 0.7, seed: 91 }),
  wall('radiator', 'service_lobby', 49.85, 23.9, { w: 1.0 }),
  // the porter's mop, by Room 9's back door
  put('mop_bucket', 'service_lobby', 50.45, 15.5, W),
  put('wet_sign', 'service_lobby', 49.7, 15.7, 0.35),
  put('floor_wet', 'service_lobby', 50.15, 16.4, 0, { w: 1.1, d: 0.8, seed: 4 }),
  wall('fire_extinguisher', 'service_lobby', 50.9, 18.0),
  wall('poster', 'service_lobby', 50.9, 22.85, { variant: 'fire' }),
  // deliveries left against the store wall
  put('boxes', 'service_lobby', 45.4, 17.2, E, { tall: true, seed: 8 }),
  put('crate', 'service_lobby', 45.35, 18.25, E),
  put('oxygen_tank', 'service_lobby', 45.32, 19.2, E),
  put('oxygen_tank', 'service_lobby', 45.32, 19.63, E + 0.5),
  wall('pipe_run', 'service_lobby', 45.1, 18.0, { length: 5.6 }),
  wall('vent_grille', 'service_lobby', 49.5, 15.1),
  // what the wheels have worn into the lino: the lift to Room 9's back door, the lift to the corridor
  put('wheel_lines', 'service_lobby', 50.2, 20.4, N, { length: 3.3 }),
  put('wheel_lines', 'service_lobby', 49.9, 21.05, W, { length: 3.6 }),
];

/* ------------------------------------------------------------ bed lift car */
// x 51..53.6, z 19.7..22.3, brushed steel. Doors on the west side.

const LIFT = [
  wall('elevator_panel', 'lift_car', 53.5, 20.35, { y: 1.3 }),      // the floor buttons (common.js SPOTS.liftButtons)
  wall('lift_indicator', 'lift_car', 51.1, 21.0, { floor: '4' }),
  wall('notice_a4', 'lift_car', 53.5, 21.35, { title: 'BED LIFT', lines: ['Staff and porters only.', 'Max. load 1600 kg.', 'One bed, two attendants.', 'Lift serves: 4 \u2022 3 \u2022 2 \u2022 1 \u2022 G \u2022 B'], w: 0.3, h: 0.42, y: 1.5 }),
  put('vent_grille', 'lift_car', 52.95, 20.35, 0, { mount: 'ceiling' }, { snap: false }),
  put('wheel_lines', 'lift_car', 53.35, 21.0, W, { length: 2.1 }),
];

export const PROPS = [...SLUICE, ...BATHROOM, ...RELATIVES, ...STORE, ...SOUTH, ...SERVICE, ...LIFT];
