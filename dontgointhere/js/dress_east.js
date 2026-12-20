// dress_east.js — set dressing for the east end of Larkspur Ward and for the basement (see leveldata.js PROPS):
//   room9_lobby   the airlock: Rosa's coat on the gown hooks, the wheelchair with its brake on
//   side_room_9   THE ROOM — the only pleasant room in the hospital (design spec C, "Side Room 9 interior")
//   b_corridor    the basement: overhead pipes, four caged bulbs, damp
//   mortuary      six fridge doors, the steel table, the drain, the temperature log, the body trolley
//   b_lift_car    the bed-lift car as it stands at B
//
// { id?, type, room, x, z, rot, y, opts } — plain data, no imports. Conventions (props.js / props2.js headers):
// a prop's front faces −Z before `rot`, i.e. after it the front looks along (−sin rot, −cos rot):
//   rot 0 → north, PI / 2 → west, PI → south, −PI / 2 → east.
// Beds, trolleys and the steel table lie along local Z with the HEAD at +Z. Wall props (PROP_INFO place 'wall')
// are snapped to the nearest wall face of their room and turned into it by level.js, so they only need a point
// within 0.3 m of the wall. Surface props take `y` = the top they stand on. Anything the story moves, hides or
// animates has an id (CONTRACT2 "story-critical prop ids"); the rest is id-less and is batched with its room.
// Nothing here is night-specific: mints, cups, the tray, the drip bag, the sheeted body on the slab, the cage Gideon
// pulls and the extra wheelchairs are spawned by the night scripts.

const PI = Math.PI;
const N = 0, W = PI / 2, S = PI, E = -PI / 2;      // which way a prop's front looks

/* ------------------------------------------------------------- the airlock */
// 48..51 x 12..15, no light of its own. The walking line z = 13.5 and both door swings stay clear.

const AIRLOCK = [
  // Rosa's coat, on the second hook, where it has hung for three years; her scarf two hooks along
  { id: 'r9_coat', type: 'coat_hook', room: 'room9_lobby', x: 49.5, z: 12.1, rot: S },
  // the chair he fetches them in: parked square in the corner, facing the way it will be pushed
  { id: 'r9_wheelchair', type: 'wheelchair', room: 'room9_lobby', x: 50.3, z: 14.4, rot: W, opts: { blanket: false } },
  // what is left of an isolation lobby
  { type: 'gel_dispenser', room: 'room9_lobby', x: 48.75, z: 14.9, rot: N },
  { type: 'trash_bin', room: 'room9_lobby', x: 48.4, z: 14.6, rot: N },
];

/* ------------------------------------------------------------- Side Room 9 */
// 51..59 x 9..18. One light: the fringed lamp at (58.4, 12.0). The bed's head is on the east wall at z 13.2; the
// curtain track runs north–south at x = 54 from z 9.5 to z 13.45. The south-west quarter (inner door → EXIT door,
// x < 54, z > 13) is the way out in the chase and is kept completely empty, as is the alcove west of the curtain
// (the cage / wheelchair is wheeled in there).

const BED_TOP = 0.787;      // the bedside locker's top
const SILL = 0.9;           // the casing under the window, level with the sill board

const ROOM9 = [
  // --- the bed and what stands round it
  { id: 'r9_bed', type: 'ward_bed', room: 'side_room_9', x: 57.83, z: 13.2, rot: W, opts: { state: 'backrest', cover: 'candlewick' } },
  // (lamp / projector are in the curtain's own frame — local x runs north, local z east — and are the lamp's bulb
  //  and the point 13 m behind the cloth that props2.js recommends, so the cloth is right before the story sets it)
  { id: 'r9_curtain', type: 'curtain_silhouette', room: 'side_room_9', x: 54, z: 11.475, rot: W,
    opts: { w: 3.95, side: 'right', lamp: [-0.545, 1.12, 4.42], projector: [-2.125, 1.1, 13] } },
  { id: 'r9_bedside', type: 'bedside', room: 'side_room_9', x: 58.48, z: 12.12, rot: W },
  { id: 'r9_lamp_prop', type: 'lamp_fringed', room: 'side_room_9', x: 58.4, z: 12.0, y: BED_TOP },
  // her photograph stands behind the lamp's foot, turned to the pillow, so that the lamp lights her face
  { id: 'r9_photo', type: 'photo_frame', room: 'side_room_9', x: 58.62, z: 11.98, y: BED_TOP, rot: 2.62 },
  { id: 'r9_drip', type: 'iv_stand', room: 'side_room_9', x: 58.3, z: 14.15, rot: 0.6, opts: { bag: false } },
  { id: 'r9_monitor', type: 'monitor', room: 'side_room_9', x: 58.57, z: 14.77, rot: W + 0.25 },

  // --- the armchair in the north-east corner, turned a little toward the bed, her blanket folded on the seat
  { id: 'r9_armchair', type: 'armchair', room: 'side_room_9', x: 58.2, z: 9.9, rot: S - 0.15 },
  { id: 'r9_blanket', type: 'blanket_folded', room: 'side_room_9', x: 58.19, z: 9.95, y: 0.45, rot: S - 0.1 },

  // --- the window: curtained in the same chintz as the bed curtain, the wireless and the flowers on its ledge
  { type: 'window_night', room: 'side_room_9', x: 58.9, z: 16.2, rot: W, opts: { w: 1.6, blinds: 0, glow: false } },
  { type: 'curtain_silhouette', room: 'side_room_9', x: 58.74, z: 16.2, rot: W, opts: { w: 2.0, h: 2.3, bottom: 0.96, glow: 0.22, lamp: [0, 1.5, 2.2] } },
  { type: 'cabinet_low', room: 'side_room_9', x: 58.62, z: 16.2, rot: W, opts: { w: 2.0 } },
  { id: 'r9_radio', type: 'radio_valve', room: 'side_room_9', x: 58.6, z: 15.65, y: SILL, rot: W + 0.12 },
  { id: 'r9_flowers', type: 'flowers_fresh', room: 'side_room_9', x: 58.58, z: 16.62, y: SILL },

  // --- walls
  { id: 'r9_clock', type: 'wallclock_stopped', room: 'side_room_9', x: 55.5, z: 17.9, rot: N },
  { id: 'r9_exit_sign', type: 'exit_sign', room: 'side_room_9', x: 51.1, z: 16.5, rot: E },
  { type: 'sofa', room: 'side_room_9', x: 55.5, z: 17.46, rot: N, opts: { color: 0xa87868 } },
  { type: 'radiator', room: 'side_room_9', x: 56.3, z: 9.1, rot: S, opts: { w: 1.2 } },
  { type: 'radiator', room: 'side_room_9', x: 52.5, z: 9.1, rot: S, opts: { w: 1.2 } },
];

/* ------------------------------------------------------------ the basement */
// 100..120 x 12..15, bare concrete. The lift is the east end; the mortuary door is at (112, 12); PLANT (104) and
// PATHOLOGY (116) are dead doors in the south wall. Services hang along the south side, the bulbs down the middle.

const pipes = (x, length) => ({ type: 'pipes_overhead', room: 'b_corridor', x, z: 14.36, rot: 0, opts: { length } });

const BASEMENT = [
  ...[103, 108, 113, 118].map((x) => ({ type: 'caged_bulb', room: 'b_corridor', x, z: 13.5, rot: 0 })),
  pipes(102.575, 4.95), pipes(107.525, 4.95), pipes(112.475, 4.95), pipes(117.425, 4.95),
  // a wall run on the north side, from the dead end to the dark stretch under the dead bulb: it stops short of the
  // mortuary door because every door's sign hangs at exactly pipe height (2.45..2.61 m)
  { type: 'pipe_run', room: 'b_corridor', x: 105.05, z: 12.1, rot: S, opts: { length: 9.9 } },
  { type: 'vent_grille', room: 'b_corridor', x: 115.6, z: 12.1, rot: S },
  // the lift landing
  { id: 'lift_panel_b', type: 'elevator_panel', room: 'b_corridor', x: 119.9, z: 12.4, rot: W },
  { type: 'lift_indicator', room: 'b_corridor', x: 119.9, z: 13.5, rot: W, opts: { floor: 'B' } },
  // an empty roll cage left opposite the mortuary door
  { type: 'linen_cage', room: 'b_corridor', x: 114.1, z: 14.48, rot: W, opts: { loaded: false } },
  // damp: where the lagging drips, and the gully it runs to
  { type: 'floor_wet', room: 'b_corridor', x: 108.7, z: 14.2, rot: 0.2, opts: { seed: 3 } },
  { type: 'floor_wet', room: 'b_corridor', x: 118.4, z: 14.1, rot: -0.3, opts: { seed: 7 } },
  { type: 'drain', room: 'b_corridor', x: 109.6, z: 13.7, rot: 0, opts: { stain: true } },
  // the dead end past PLANT: where a stripped bed goes
  { type: 'bed_empty', room: 'b_corridor', x: 100.7, z: 13.45, rot: 0 },
  { type: 'boxes', room: 'b_corridor', x: 101.75, z: 12.45, rot: S, opts: { seed: 4 } },
  { type: 'fire_extinguisher', room: 'b_corridor', x: 118.3, z: 12.1, rot: S },
];

/* ------------------------------------------------------------ the mortuary */
// 106..114 x 5..12, tiled. Door at (112, 12). The fridge front stands 0.6 m off the north wall (the bodies are
// "in" the wall): doors 1-3 on the top row, 4-6 below, left to right as you face them.

const MORTUARY = [
  { id: 'mort_fridge', type: 'morgue_fridge', room: 'mortuary', x: 110, z: 5.41, rot: S, opts: { d: 0.6 } },
  // the slab's centre is exactly on anchor mort_table (the prop's origin is 0.125 m toward the foot): head south
  { id: 'mort_table', type: 'autopsy_table', room: 'mortuary', x: 110, z: 8.675, rot: 0 },
  { id: 'mort_trolley', type: 'body_trolley', room: 'mortuary', x: 107.2, z: 10.2, rot: 0 },
  { id: 'mort_clipboard', type: 'clipboard', room: 'mortuary', x: 113.3, z: 11.9, y: 1.34, rot: N, wall: true,
    opts: { hang: true, title: 'FRIDGE TEMPS, NIGHTS', lines: ["Porter's job.", '(HCA to cover this week. G.M.)'] } },
  { type: 'drain', room: 'mortuary', x: 108.75, z: 8.8, rot: 0, opts: { stain: true, size: 0.38 } },
  { type: 'floor_wet', room: 'mortuary', x: 109.0, z: 9.55, rot: 0.4, opts: { w: 1.3, d: 0.9, seed: 5 } },
  { type: 'pipe_run', room: 'mortuary', x: 110, z: 5.1, rot: S, opts: { length: 7.8 } },
  { type: 'hand_sink', room: 'mortuary', x: 113.9, z: 9.7, rot: W },
  { type: 'towel_dispenser', room: 'mortuary', x: 113.9, z: 9.05, rot: W },
  { type: 'shelf', room: 'mortuary', x: 106.36, z: 6.5, rot: E },
  { type: 'trash_bin', room: 'mortuary', x: 113.6, z: 8.5, rot: W },
];

/* ------------------------------------------------------- the bed-lift car (B) */
// 120..122.6 x 12.2..14.8, doors in the west wall. It is the same car as `lift_car` on level 4 (the ride is a
// fade), so it is dressed exactly like dress_core.js dresses that one, moved by (+69, −7.5): the floor buttons
// are where nights/common.js SPOTS.liftButtonsB expects them (east wall, z 12.85, 1.3 m up).

const LIFT_B = [
  { type: 'elevator_panel', room: 'b_lift_car', x: 122.5, z: 12.85, rot: W, opts: { y: 1.3 } },
  { type: 'lift_indicator', room: 'b_lift_car', x: 120.1, z: 13.5, rot: E, opts: { floor: 'B' } },
  { type: 'notice_a4', room: 'b_lift_car', x: 122.5, z: 13.85, rot: W,
    opts: { title: 'BED LIFT', lines: ['Staff and porters only.', 'Max. load 1600 kg.', 'One bed, two attendants.', 'Lift serves: 4 \u2022 3 \u2022 2 \u2022 1 \u2022 G \u2022 B'], w: 0.3, h: 0.42, y: 1.5 } },
  { type: 'vent_grille', room: 'b_lift_car', x: 121.95, z: 12.85, rot: 0, snap: false, opts: { mount: 'ceiling' } },
  { type: 'wheel_lines', room: 'b_lift_car', x: 122.35, z: 13.5, rot: W, opts: { length: 2.1 } },
];

export const PROPS = [...AIRLOCK, ...ROOM9, ...BASEMENT, ...MORTUARY, ...LIFT_B];
