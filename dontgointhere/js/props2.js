// props2.js — the ward- and story-specific props of "Dont Go In There" (everything the wave-2 design added).
//
//   makeProp2(type, opts) → THREE.Group      PROP2_TYPES → string[]      PROP2_INFO[type] → placement notes
//
// Same conventions as props.js (read its header): metres, Y up, origin on the FLOOR in the middle of the footprint,
// front / use side toward −Z; beds and trolleys lie along Z with the HEAD at +Z; WALL props have their back on z = 0,
// stick out toward −Z and hang at their natural height (override with opts.y); SURFACE props have their origin at
// their own base; CEILING props are built against opts.ceil (default CEIL) with the origin on the floor below.
// group.userData = { type, collider: { w, d, h, sight } | null, update?(dt, t), api?, dynamic? } — static parts are
// merged per material, moving / lit parts stay separate and carry userData.dynamic, and update() / api closures only
// touch those, so they keep working after level.js has batched the room. Unknown types → grey box + one warning.
//
// Flat colours share three vertex-coloured "paint" materials, so a dressed room batches to a handful of draw calls.
// Lamps and screens are unlit (MeshBasic) + additive glow quads / sprites: nothing here adds a light to the scene.
//
// EXPORTS: makeProp2, PROP2_TYPES, PROP2_INFO, updateProp2, disposeProps2.
//
// TYPES, OPTIONS AND APIS (everything optional; api = group.userData.api)
//  clock-in, access, call system
//   kiosk          { lines }  TIMEKEEPER terminal on a pedestal, 1.25 m, phosphor screen faces −Z (collider 0.52 x 0.42)
//                  api setScreen(lines | null | undefined = idle prompt)  — ≤ 4 lines, ≤ 9 characters reads from 1.5 m on a
//                  phone; lines may be { text, dim };  flash(seconds = 0.5);  lines, screen                          update
//   badge_reader   { text, led, y = 1.2 }   wall.  api setText(text)  (' — ' or '\n' break LCD lines), setLed('red'|'green'|'amber'|'off')
//   call_lamp      { state, y = 2.3 }       wall bracket + capsule lens.  api setState('off'|'amber'|'red'[, { pulse }]) (red
//                  flutters), setOn(bool), setLevel(v), state.  Emissive lens + wall wash + a camera-facing halo that grows
//                  with distance and ignores fog: a coloured point at 30-40 m.                                        update
//   in_use_lamp    { on, streak: metres | true, beacon, y = 2.34 }   the red IN USE box (r9_lamp_box).  api setLevel(v), setOn,
//                  setState.  streak / beacon are OFF by default because level.js lays its own under fixture R9_in_use.
//   call_panel     { lit: [n…], y = 1.45 }  nurse-call panel, lamps 1-9.  api setLamp(n, on), isLit(n), cancel(), lit
//   switch_panel   { day, y = 1.35 }        api setDay(bool), day
//   key_hook       { key = true, y = 1.5 }  api setKey(bool) — the bed-lift key on its red fob
//   wristband_printer { text, printed }     surface.  api print() (a band feeds out over 1.6 s), take(), printed, printing  update
//   lift_indicator { floor = '4', dir }     api setFloor('4'|'3'|'2'|'1'|'G'|'B'|null, dir = 0)
//   key_switch     { key, on }              api setKey(bool), setOn(bool) (needs the key), key, on
//   pa_handset     { lifted }               api setHandset(bool) / setLifted(bool)
//   lift_doors_dead { w = 1.1, text, lines } decorative dead lift front with hazard tape and an OUT OF ORDER notice
//   card_holder    { text, y = 1.2 }        api setText(text | null)   (' — ' breaks lines)
//  the station
//   counter        { w = 2, doors = true }  1.10 m high, 0.66 deep, public side −Z.                          top 1.10
//   drawer_unit    { open: [v, v], items: [[…], […]] }  counter-height pedestal with two deep drawers in its −Z face; stands
//                  5 mm proud of `counter` on every face, so it may sit between segments or be pushed into one.
//                  api setOpen(i, v, instant?) (0 = top / biscuits, 1 = bottom / belongings), isOpen(i),
//                  setItems(i, ['teeth_cup', 'medal', …]), items(i), drawers[i] (sliding Group: origin = drawer floor)  update
//   drug_fridge    { count = 12, open }     under-counter glass-door fridge, lit inside.  api setOpen(v, instant?), setCount(0..21),
//                  count, open, door                                                                                  update
//  things carried, found and left behind (all SURFACE props unless noted)
//   blue_tray { syringe = true, cup: 'black'|'white' }   cup_lidded { lid: 'black'|'white' }   tray_cups { count = 6, black: index | false }
//                  tray_cups api setCount(n), setCup(i, bool), setBlack(bool)
//   mint { humbug, wrapper (just the empty cellophane), unwrapped }   teeth_cup   medal   slipper { side, fallen }   glasses_chain
//   crossword      pad { lines }  api setText(string | string[]) — block capitals in marker, sized to fill the page
//   chart          { name, bed, rows, signed, lines, y = 0.7 }  WALL-style: hooks over a bed's foot rail (put its z = 0 plane
//                  on the outside of the foot board).  api setSigned(bool), setLines(lines | null), signed
//   biscuits   mug { chipped, color, tea }   kettle { on }  api setOn(bool) (neon + steam)   update      radio_small { on }  api setOn
//   notice_a4      { lines | text, title, style: 'paper'|'warning', w, h, y, tilt }  WALL.   sticky_note { text, flat, y }  WALL (or flat)
//   folder { open, label, lines }   bank_sheet { lines }   wristband { text, flat }   syringe { cap, empty, scale }
//   drip_bag { level, line }  HANG (origin at the eyelet)      porter_keys { count, hang }      bike_chain { span, sag }  HANG
//   do_not_disturb { text, y = 1.5 }  WALL (on a door).  api swing(strength = 1)                                      update
//   red_coat / cardigan { pose: 'folded' | 'chair' (over a chair back at opts.h = 0.9) | 'lap', color }
//   red_rucksack   handbag   tissue_box
//  Side Room 9
//   ward_bed       { state, rails, cover: 'blanket' | 'candlewick' (bed 9) | material, occupant, chart, hair, skin }
//                  api setState('made'|'occupied'|'rumpled'|'stripped'|'flat'|'backrest'), setRails(bool) (they follow the
//                  state until called), setOccupant(false | true | 'legs'), state, rails, info { top, rail, hinge, … }.
//                  'occupied' is dressed for a character lying at y = 0.60 (setOccupant(true) builds a sleeper in instead);
//                  'backrest' raises the head 40°: setOccupant(true[, { arms: 'both'|'left'|'right'|'none' }]) props a faceless
//                  figure on it (leave an arm off when hand_rail plays it), 'legs' = legs under the covers only (the view
//                  from the pillow). Collider 1.02 x 2.14.                                                      top 0.60
//   hand_rail      { pose, side: 'left'|'right', skin, sleeve, rail }  a forearm and hand on a bed rail. Origin on the rail's
//                  axis (rail along Z), the arm comes from +X: give it the bed's rotation at bed-local (−0.492, 0.94, z).
//                  api setPose('grip'|'tight'|'open'|'rest'|'clutch'[, { speed, instant }]), release() (the whole beat), pose  update
//   curtain_silhouette { w = 3.95, open, side, h = 2.18, bottom = 0.28, lamp: [x, y, z] local, glow, spot, shadow }
//                  a lamp-lit curtain that shows what stands behind it as shadows — see the note below.
//                  api setOpen(v, instant?), rustle(s), setSources([Object3D…]), addSource, removeSource, setLamp(worldVec3),
//                  setProjector(worldVec3 | null), setLevel(v), setShadow(v), dispose(), cloth, material, target        update
//   lamp_fringed / table_lamp { on, level, color, base }  surface.  api setLevel(v), setOn(bool), level, on, bulb, shade
//   radio_valve { on }  api setLevel(v), setOn      photo_frame { wall }      armchair { color, antimacassar }  seat top 0.45
//   blanket_folded   flowers_fresh { seed }   coat_hook { coat, scarf, color, y = 1.62 }  WALL   wallclock_stopped  WALL, always 03:07
//   leaflet_rack  WALL
//  day room, kitchen, bathroom, sluice, store
//   high_chair { color }  seat 0.50      chair_stack { count }      piano      jigsaw_table      tea_trolley      fridge_kitchen
//   water_jugs { count, red }  surface
//   hoist_bath     { water, running, towel }  tub along X (taps at −X, hoist column at +X), open side −Z, rim 0.64.
//                  api setWater(0..1.05) (above 1 it runs over: skin on the rim, sheets down the panels, a pool on the floor),
//                  setRunning(bool), water, running, overflowing, rim { x, y, z } (a spot on the near rim)           update
//   shower_curtain { w = 1.8, open, side, h = 2.0 }  api setOpen(v, instant?), rustle                                 update
//   hand_sink      { running, top = 0.86 }  WALL-style clinical basin.  api setRunning(bool)                          update
//   gel_dispenser  towel_dispenser  WALL        macerator      bedpan_rack  WALL (opts.y = bottom, 0.8)      linen_bags { count }
//   commode   linen_trolley { empty }  (push handle +Z)      linen_cage { loaded, hand }  1.7 m roll cage, blocks sight
//   linen_skip     resus_dummy { pose: 'sit' | 'lie' }  surface: origin at the hips, so y = a wheelchair's seat (0.50)
//   ventilator { side, rate, on }  api setOn(bool), on, breath (0..1), rate                                           update
//   oxygen_tube { to: [x, y, z], mask, on }  WALL.  api setOn(bool)
//  mortuary, basement, lifts, floor marks
//   sheet_body     { side: 'right'|'left', w = 0.74, dropped, tag }  surface (y = the table top).  api dropArm(instant?) —
//                  one grey forearm slides off the edge and swings down over 0.8 s — reset(), dropped, moving, arm    update
//   body_trolley { cover }      caged_bulb { mount: 'ceiling'|'wall', level }  api setLevel(v), setOn      pipes_overhead { length = 4, drop }  along X
//   floor_wet { w, d, seed }    wheel_lines { length = 4 }  runs from the origin toward −Z (userData.end)
//   corkboard      { items: [name…], w, h, y }  WALL.  items: photo (DOC-04), rota, fire, menu, postcard, union, thanks, review.
//                  api addNotice(item = 'review' (DOC-05) | [lines] | { lines, bg }), removeNotice(item), has(item), items
//
// THE ROOM 9 CURTAIN — how the story should set it up
//   const cur = level.props.get('r9_curtain');                 // dressing: { type: 'curtain_silhouette', x: 54, z: 11.475,
//   const api = cur.userData.api;                              //             rot: Math.PI / 2, opts: { w: 3.95, side: 'right' } }
//   api.setOpen(0, true);                                      // drawn; it bunches toward the north wall when opened
//   api.setLamp(lampBulbWorldPosition);                        // where the cloth glows hottest (≈ 58.42, 1.12, 12.02)
//   api.setProjector(new THREE.Vector3(67, 1.1, 13.6));        // 13 m behind the cloth at lamp height, level with the bed:
//                                                              //   life-size-and-a-quarter shadows that do not swim
//   api.setSources([bedGroup, gideon.character.group, patientGroup, dripStandGroup, monitorGroup]);
//   fixture.onLevel → api.setLevel(v)                          // lamp off = an ordinary curtain
//  The cloth's local −Z is the viewer's side and +Z the lamp's (rot π/2 above: viewer west, lamp east). Each frame the
//  cloth is drawn the sources are rendered flat black into a 1024 x 512 target (512 x 256 on the low tier) from the
//  projector, so the silhouettes are true projections fixed on the cloth; glow quads, sprites and additive materials
//  among the sources are skipped. setProjector(null) = straight through the cloth (exactly life size). Do NOT put the
//  projector at the real lamp: anything 1.5 m from a lamp throws a three-times-life-size blob. Anything animated among
//  the sources simply animates on the curtain (arm up with a drip_bag, a syringe held out, a head turning).
//
// Nothing runs at import time; canvases, materials and render targets are created on first use.

import { THREE, G, events, clamp, clamp01, lerp, damp, makeRng } from './core.js';
import { mat, matColor, tex, makeTextTexture, updateTextTexture, mergeStatic, decal } from './textures.js';
import { CEIL } from './leveldata.js';
import { wantsChamfer, chamferBox, drapeGeometry, pillowGeometry, clothRows, pleat } from './propkit.js';

const PI = Math.PI, TAU = PI * 2;

/* ------------------------------------------------------------------ palette */

const C = {
  enamel: 0xb5b199,      // aged cream paint on steel
  enamelDk: 0x8d8a76,
  locker: 0x5d6f7c,      // grey-blue staff lockers
  lockerDk: 0x3c4852,
  teal: 0x4a6e66,        // institutional teal
  tealDk: 0x2f4a45,
  grey: 0x6f7472,
  greyDk: 0x3a3e3d,
  greyLt: 0x9a9e98,
  vinyl: 0x2c3a36,       // dark green vinyl upholstery
  vinylBlk: 0x1a1c1d,
  canvas: 0x8d8872,      // laundry canvas
  yellow: 0xb8932a,
  yellowDk: 0x8a6c1c,
  red: 0x8f211b,
  redDk: 0x5e1512,
  blue: 0x3f5f8a,
  ceramic: 0xcfcdbf,
  cork: 0x8a6a44,
  terracotta: 0x7b4a32,
  soil: 0x2a2018,
  leaf: 0x55602f,
  leafDead: 0x6e5a30,
  copper: 0x8a5a38,
  lagging: 0xa7a493,
  manila: 0xb49f66,
  fur: 0x76573a,
  furLt: 0x9a7d58,
  pink: 0xa97f86,
  leather: 0x4a3324,
  bag: 0x17191b,
  green: 0x3f6a4c,
};

/* ------------------------------------------------------------ shared caches */

const geos = new Map();       // key → BufferGeometry (unit shapes, scaled per mesh)
const own = new Map();        // key → Material / Texture private to props.js (emissive screens, glows, signage)
const warned = new Set();

function warnOnce(key, msg) {
  if (warned.has(key)) return;
  warned.add(key);
  console.warn('[props2] ' + msg);
}

function cached(map, key, make) {
  let v = map.get(key);
  if (v === undefined) { v = make(); map.set(key, v); }
  return v;
}

/** Material from a library name, a hex colour (shared flat paint/cloth) or a material. */
function M(m) {
  if (m && m.isMaterial) return m;
  if (m && m.isPaint) return glossMat(m.color, PAINT_ROUGH[m.k]);
  if (typeof m === 'number') return matColor(m);
  return mat(m);
}

const gBox = () => cached(geos, 'box', () => new THREE.BoxGeometry(1, 1, 1));
const gPlane = () => cached(geos, 'plane', () => new THREE.PlaneGeometry(1, 1));
const gSph = (ws = 10, hs = 7) => cached(geos, 'sph' + ws + '_' + hs, () => new THREE.SphereGeometry(1, ws, hs));
/** Unit cylinder: bottom radius 1, top radius `top`, height 1, centred. */
const gCyl = (seg = 10, top = 1, open = false) => {
  const t = Math.round(top * 20) / 20;
  return cached(geos, 'cyl' + seg + '_' + t + (open ? 'o' : ''), () => new THREE.CylinderGeometry(t, 1, 1, seg, 1, open));
};
/** Square frustum: base 1 x 1, top `top` x `top`, height 1, centred. */
const gFrus = (top = 0.7, open = false) => {
  const t = Math.round(top * 20) / 20;
  return cached(geos, 'frus' + t + (open ? 'o' : ''), () => new THREE.CylinderGeometry(t * Math.SQRT1_2, Math.SQRT1_2, 1, 4, 1, open).rotateY(PI / 4));
};
/** Ring in the XY plane (axis Z): major radius 1, tube radius `tube`. */
const gTorus = (tube = 0.1, rs = 5, ts = 14, arc = TAU) => {
  const t = Math.round(tube * 100) / 100;
  return cached(geos, 'tor' + t + '_' + rs + '_' + ts + '_' + arc.toFixed(2), () => new THREE.TorusGeometry(1, t, rs, ts, arc));
};
/** Rounded box / cushion ("puff"): a superellipsoid filling −0.5..0.5 on every axis. e → 0 boxy, 1 = sphere. */
const gPuff = (e = 0.45, ws = 10, hs = 6) => cached(geos, 'puff' + e + '_' + ws + '_' + hs, () => {
  const g = new THREE.SphereGeometry(1, ws, hs);
  const p = g.attributes.position, n = g.attributes.normal;
  const sp_ = (v, k) => Math.sign(v) * Math.pow(Math.abs(v), k);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = clamp(p.getY(i), -1, 1), z = p.getZ(i);
    const r = Math.min(1, Math.hypot(x, z)), a = Math.atan2(z, x), ca = Math.cos(a), sa = Math.sin(a);
    const re = Math.pow(r, e);
    p.setXYZ(i, 0.5 * re * sp_(ca, e), 0.5 * sp_(y, e), 0.5 * re * sp_(sa, e));
    const rn = Math.pow(r, 2 - e);
    let nx = rn * sp_(ca, 2 - e), ny = sp_(y, 2 - e), nz = rn * sp_(sa, 2 - e);
    const l = Math.hypot(nx, ny, nz) || 1;
    n.setXYZ(i, nx / l, ny / l, nz / l);
  }
  g.computeBoundingSphere();
  return g;
});

/* --------------------------------------------------------------- mesh kit */

/**
 * Flat colours do not get a material each: they share three vertex-coloured "paint" materials (gloss / satin /
 * matte; one on the Lambert tier), with the colour baked into a per-colour copy of the geometry. A room full of
 * props then merges to a handful of draw calls instead of one per colour.
 */
const tints = new Map();
function tinted(geo, color) {
  const once = !!geo.userData.once, key = geo.uuid + ':' + color;
  let g = once ? null : tints.get(key);
  if (!g) {
    g = once ? geo : geo.clone();
    const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    if (!once) tints.set(key, g);
  }
  return g;
}
const PAINT_ROUGH = [0.3, 0.5, 0.92];
function paintMat(k) {
  const lambert = !('roughness' in mat('white'));
  if (lambert) k = 2;
  return cached(own, 'paint:' + k, () => {
    const m = mat('white').clone();
    m.color.set(0xffffff); m.vertexColors = true;
    if (!lambert) m.roughness = PAINT_ROUGH[k];
    m.name = 'props2:paint' + k;
    return m;
  });
}
const paintClass = (rough) => (rough < 0.42 ? 0 : rough < 0.7 ? 1 : 2);

function add(p, geo, m, cast = true) {
  let material, g = geo;
  if (typeof m === 'number') { material = paintMat(2); g = tinted(geo, m); }
  else if (m && m.isPaint) { material = paintMat(m.k); g = tinted(geo, m.color); }
  else material = M(m);
  const mesh = new THREE.Mesh(g, material);
  mesh.castShadow = cast;
  mesh.receiveShadow = true;
  p.add(mesh);
  return mesh;
}

/** Box centred on (x, y, z). */
function bx(p, m, w, h, d, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const o = add(p, wantsChamfer(m, w, h, d) ? chamferBox(w, h, d) : gBox(), m);
  o.scale.set(w, h, d);
  o.position.set(x, y, z);
  if (rx || ry || rz) o.rotation.set(rx, ry, rz);
  return o;
}
/** Box standing on y (y = its underside). */
const bb = (p, m, w, h, d, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => bx(p, m, w, h, d, x, y + h / 2, z, rx, ry, rz);

/** Upright cylinder standing on y. top = top radius / bottom radius. */
function cy(p, m, r, h, x = 0, y = 0, z = 0, seg = 10, top = 1, open = false) {
  const o = add(p, gCyl(seg, top, open), m);
  o.scale.set(r, h, r);
  o.position.set(x, y + h / 2, z);
  return o;
}
/** Cylinder centred on (x, y, z) with a rotation (axis = local Y before rotating). */
function cyr(p, m, r, h, x, y, z, rx = 0, ry = 0, rz = 0, seg = 10, top = 1, open = false) {
  const o = add(p, gCyl(seg, top, open), m);
  o.scale.set(r, h, r);
  o.position.set(x, y, z);
  o.rotation.set(rx, ry, rz);
  return o;
}
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
/** Thin tube from a to b (open-ended, 6 sides by default). */
function rod(p, m, ax, ay, az, bx_, by, bz, r = 0.012, seg = 6) {
  _a.set(ax, ay, az); _b.set(bx_, by, bz);
  const len = _a.distanceTo(_b);
  const o = add(p, gCyl(seg, 1, true), m);
  o.scale.set(r, len, r);
  o.position.copy(_a).add(_b).multiplyScalar(0.5);
  _b.sub(_a).normalize();
  o.quaternion.setFromUnitVectors(_up, _b);
  return o;
}
/** Tube through a list of points [[x, y, z], …]. */
function pipe(p, m, pts, r = 0.012, seg = 6) {
  for (let i = 1; i < pts.length; i++) rod(p, m, pts[i - 1][0], pts[i - 1][1], pts[i - 1][2], pts[i][0], pts[i][1], pts[i][2], r, seg);
}
/** Ellipsoid centred on (x, y, z). */
function sp(p, m, rx, ry, rz, x = 0, y = 0, z = 0, ws = 10, hs = 7) {
  const o = add(p, gSph(ws, hs), m);
  o.scale.set(rx, ry, rz);
  o.position.set(x, y, z);
  return o;
}
/** Cushion / rounded box centred on (x, y, z). */
function pf(p, m, w, h, d, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, e = 0.45, ws = 10, hs = 6) {
  const o = add(p, gPuff(e, ws, hs), m);
  o.scale.set(w, h, d);
  o.position.set(x, y, z);
  if (rx || ry || rz) o.rotation.set(rx, ry, rz);
  return o;
}
/** Square frustum standing on y: base w x d, top scaled by `top`. */
function fr(p, m, w, h, d, top, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, open = false) {
  const o = add(p, gFrus(top, open), m);
  o.scale.set(w, h, d);
  o.position.set(x, y + h / 2, z);
  if (rx || ry || rz) o.rotation.set(rx, ry, rz);
  return o;
}
/** Flat quad centred on (x, y, z); faces +Z before rotation. Does not cast shadows. */
function qd(p, m, w, h, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const o = add(p, gPlane(), m, false);
  o.scale.set(w, h, 1);
  o.position.set(x, y, z);
  if (rx || ry || rz) o.rotation.set(rx, ry, rz);
  return o;
}
/** Quad showing cell (c, r) of a cols x rows atlas texture (r = 0 is the top row). */
function qdCell(p, m, w, h, x, y, z, rx, ry, rz, cols, rows, c, r) {
  const geo = cached(geos, 'cell' + cols + '_' + rows + '_' + c + '_' + r, () => {
    const g = new THREE.PlaneGeometry(1, 1), uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (c + uv.getX(i)) / cols, 1 - (r + 1 - uv.getY(i)) / rows);
    return g;
  });
  const o = add(p, geo, m, false);
  o.scale.set(w, h, 1);
  o.position.set(x, y, z);
  o.rotation.set(rx, ry, rz);
  return o;
}
/** Ring (torus) centred on (x, y, z), axis Z before rotation. */
function ring(p, m, R, tube, x, y, z, rx = 0, ry = 0, rz = 0, rs = 5, ts = 14) {
  const o = add(p, gTorus(tube / R, rs, ts), m);
  o.scale.set(R, R, R);
  o.position.set(x, y, z);
  o.rotation.set(rx, ry, rz);
  return o;
}

/** A castor: fork + rubber wheel, wheel axis along X. Stands on the floor at (x, 0, z); top of the fork at `h`. */
function castor(p, x, z, r = 0.05, h = 0.14, metal = 'steel') {
  cyr(p, 'rubber', r, 0.03, x, r, z, 0, 0, PI / 2, 8);
  bx(p, metal, 0.05, h - r, 0.02, x, r + (h - r) / 2, z + r * 0.35);
  bx(p, metal, 0.05, 0.015, r * 1.5, x, h - 0.008, z + r * 0.2);
}

/** Bake a sub-assembly that moves as one piece: merged per material, flagged dynamic, origin = `raw`'s position. */
function pack(raw, name) {
  evenShadows(raw);
  const g = mergeStatic(raw, { space: 'local' });
  g.userData.dynamic = true;
  if (name) g.name = name;
  return g;
}
function dyn(o, name) {
  o.userData.dynamic = true;
  if (name) o.name = name;
  return o;
}

/** mergeStatic buckets by material AND shadow flags: make every static mesh of one material agree, so it is one draw call. */
function evenShadows(root) {
  const by = new Map();
  (function walk(o) {
    for (const c of o.children) {
      if (c.userData.dynamic || c.visible === false) continue;
      if (c.isMesh) { const k = c.material.uuid + '|' + (c.renderOrder || 0); let e = by.get(k); if (!e) by.set(k, (e = { cast: false, list: [] })); e.list.push(c); if (c.castShadow) e.cast = true; }
      walk(c);
    }
  })(root);
  for (const e of by.values()) for (const m of e.list) { m.castShadow = e.cast; m.receiveShadow = true; }
}

/** Finish a prop: merge the static meshes of `raw` per material and attach the contract's userData. */
function finish(type, raw, collider, extra) {
  evenShadows(raw);
  const g = mergeStatic(raw, { space: 'local' });
  g.name = 'prop:' + type;
  const merge = g.userData.merge;
  g.userData = { type, collider: collider || null, merge };
  if (extra) Object.assign(g.userData, extra);
  return g;
}

const col = (w, d, h, sight = false) => ({ w, d, h, sight });

/* -------------------------------------------------- private textures/materials */

function canvasTex(key, w, h, draw, opts = {}) {
  return cached(own, 'tex:' + key, () => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.name = 'props2:' + key;
    if (opts.repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 2;
    return t;
  });
}

/** A lit (scene-light dependent) material around a texture, same class as the library uses on this tier. */
function litTex(t, rough = 0.8, extra) {
  const m = mat('white').clone();
  m.color.set(0xffffff);
  m.map = t;
  if ('roughness' in m) m.roughness = rough;
  if (extra) Object.assign(m, extra);
  m.name = 'props2:lit';
  return m;
}
const litCached = (key, makeTexture, rough, extra) => cached(own, 'lit:' + key, () => litTex(makeTexture(), rough, extra));

/** Unlit screen material (monitor, CRT, TV, vending front, window). */
const basicTex = (t, color = 0xffffff, extra) => new THREE.MeshBasicMaterial({ map: t, color, ...(extra || {}) });

function glowTexture() {
  return canvasTex('glow', 64, 64, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(255,255,255,0.55)');
    g.addColorStop(0.6, 'rgba(255,255,255,0.14)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  });
}
function coneTexture() {
  // light cone seen from the side: bright and narrow at the top (v = 1), wide and gone at the bottom
  return canvasTex('cone', 64, 128, (ctx, w, h) => {
    const img = ctx.createImageData(w, h), d = img.data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = y / (h - 1), u = Math.abs(x / (w - 1) - 0.5) * 2;
      const half = 0.22 + 0.78 * v;
      const side = clamp01(1 - u / half);
      const a = side * side * Math.pow(1 - v, 1.6);
      const p = (y * w + x) * 4;
      d[p] = d[p + 1] = d[p + 2] = 255; d[p + 3] = Math.round(255 * a);
    }
    ctx.putImageData(img, 0, 0);
  });
}
/** Additive glow material. Shared per colour; pass unique = true for one that a prop fades on its own. */
function glowMat(color, opacity = 1, unique = false, cone = false) {
  const make = () => new THREE.MeshBasicMaterial({
    map: cone ? coneTexture() : glowTexture(), color, transparent: true, opacity, blending: THREE.AdditiveBlending,
    depthWrite: false, side: THREE.DoubleSide, fog: false, forceSinglePass: true,
  });
  if (unique) return make();
  return cached(own, 'glow:' + color + ':' + opacity + (cone ? 'c' : ''), make);
}
/** Glow quad (never casts, never merged). */
function glow(p, m, w, h, x, y, z, rx = 0, ry = 0, rz = 0) {
  const o = new THREE.Mesh(gPlane(), m);
  o.scale.set(w, h, 1);
  o.position.set(x, y, z);
  o.rotation.set(rx, ry, rz);
  o.renderOrder = 3;
  o.userData.dynamic = true;
  o.userData.glow = true;
  p.add(o);
  return o;
}

/** Translucent plastics that the library has no name for (IV bags, tubing, water bottles). */
function clearMat(key, color, opacity) {
  return cached(own, 'clear:' + key, () => {
    const m = mat('white').clone();
    m.color.set(color);
    m.transparent = true; m.opacity = opacity; m.depthWrite = false;
    if ('roughness' in m) m.roughness = 0.25;
    m.name = 'props2:' + key;
    return m;
  });
}

/**
 * Thin cloth: a double-sided copy of a library material that also lets light from behind through (55 %), so a
 * drawn curtain with a lit bed space behind it glows instead of turning into a black slab.
 */
function clothMat(name) {
  if (name && name.isMaterial) return name;
  return cached(own, 'cloth:' + name, () => {
    const m = mat(name).clone();
    m.side = THREE.DoubleSide;
    m.name = 'props2:cloth:' + name;
    const FIND = 'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );';
    const REPL = 'float clothNL = dot( geometryNormal, directLight.direction );\n\tfloat dotNL = clothNL > 0.0 ? clothNL : clothNL * -0.55;';
    // light coming through from behind is diffuse only: fed to the GGX lobe it sparkles white (N.L is 0 there)
    const SPEC = 'reflectedLight.directSpecular += irradiance * BRDF_GGX(';
    const SPEC2 = 'reflectedLight.directSpecular += ( clothNL > 0.0 ? irradiance : vec3( 0.0 ) ) * BRDF_GGX(';
    m.onBeforeCompile = (shader) => {
      const chunks = THREE.ShaderChunk || {};
      for (const chunk of ['lights_lambert_pars_fragment', 'lights_physical_pars_fragment']) {
        const src = chunks[chunk];
        if (src && src.includes(FIND)) shader.fragmentShader = shader.fragmentShader.replace('#include <' + chunk + '>', src.replace(FIND, REPL).replace(SPEC, SPEC2));
      }
    };
    m.customProgramCacheKey = () => 'props-cloth2';
    return m;
  });
}

/** The library's glass, drawn in one pass (double-sided transparents otherwise cost two draw calls). */
const glassMat = () => cached(own, 'glass1', () => { const m = mat('glass').clone(); m.forceSinglePass = true; m.name = 'props2:glass'; return m; });

/** Dark, unlit-looking "switched off" glass for screens. */
const offScreen = () => cached(own, 'offscreen', () => {
  const m = mat('black').clone();
  m.color.set(0x0b0f0e);
  if ('roughness' in m) { m.roughness = 0.18; m.envMap = mat('chrome').envMap || null; m.envMapIntensity = 0.6; }
  m.name = 'props2:offscreen';
  return m;
});

const hashStr = (s) => { let h = 2166136261; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const ceilOf = (o) => (Number.isFinite(o.ceil) ? o.ceil : CEIL);
const num = (v, d) => (Number.isFinite(v) ? v : d);

/* ================================================================= cloth */

/** Box with UVs in metres (u, v = surface size x uvPerMetre) so tiling fabrics keep their scale. Cached. */
function gBoxM(w, h, d, s = 1) {
  const key = 'boxm' + [w, h, d, s].map((v) => Math.round(v * 1000)).join('_');
  return cached(geos, key, () => {
    const g = new THREE.BoxGeometry(w, h, d);
    const uv = g.attributes.uv, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) {
      const k = f * 4 + i;
      uv.setXY(k, uv.getX(k) * dims[f][0] * s, uv.getY(k) * dims[f][1] * s);
    }
    return g;
  });
}
function bxm(p, m, w, h, d, x, y, z, s = 1, rx = 0, ry = 0, rz = 0) {
  const o = add(p, gBoxM(w, h, d, s), m);
  o.position.set(x, y, z);
  if (rx || ry || rz) o.rotation.set(rx, ry, rz);
  return o;
}

const ell = (x, z, cx, cz, rx, rz, h) => {
  const a = (x - cx) / rx, b = (z - cz) / rz, q = 1 - a * a - b * b;
  return q > 0 ? h * Math.sqrt(q) : 0;
};
const cap = (x, z, cx, z0, z1, r, h0, h1) => {
  const t = clamp01((z - z0) / (z1 - z0)), zz = z < z0 ? z0 : z > z1 ? z1 : z;
  const a = (x - cx) / r, b = (z - zz) / r, q = 1 - a * a - b * b;
  return q > 0 ? lerp(h0, h1, t) * Math.sqrt(q) : 0;
};
/** A foot lying on its heel: blunt, as wide as the ball of it, with a short slope to the instep. A plain ellipsoid is one point of the cloth's grid: a spike. */
const toes = (x, z, cx) => {
  const a = (x - cx) / 0.10, b = (z + 0.845) / (z < -0.845 ? 0.10 : 0.17), q = 1 - a * a * a * a - b * b;
  return q > 0 ? 0.235 * Math.pow(q, 0.35) : 0;
};
/** Height of a supine body under a cloth (head toward +Z, hips at z = 0). covered → the cloth goes over the face. */
function bodyHeight(x, z, covered) {
  let h = Math.max(
    ell(x, z, 0, 0.30, 0.22, 0.36, 0.2), ell(x, z, 0, 0.0, 0.2, 0.24, 0.175),
    cap(x, z, -0.095, -0.8, -0.05, 0.09, 0.105, 0.15), cap(x, z, 0.095, -0.8, -0.05, 0.09, 0.105, 0.15),
    toes(x, z, -0.135), toes(x, z, 0.135), ell(x, z, 0, -0.80, 0.17, 0.16, 0.11),      // (the cloth hangs between the two feet)
    cap(x, z, -0.285, -0.1, 0.45, 0.065, 0.085, 0.1), cap(x, z, 0.285, -0.1, 0.45, 0.065, 0.085, 0.1));
  if (covered) h = Math.max(h, ell(x, z, 0, 0.76, 0.105, 0.125, 0.215), ell(x, z, 0, 0.6, 0.12, 0.12, 0.13));
  return h;
}

/**
 * Cloth draped over a slab: w wide (X), from z0 to z1, lying at y = top + height(x, z); the long edges hang down
 * by `drop`, and so do the ends when end0 / end1 are set. height() values are blurred so the cloth tents.
 */
const drapeGeo = (key, opts) => cached(geos, 'drape:' + key, () => drapeGeometry(opts));

/** A pillow: cushion with a dent where a head has been. */
const gPillow = () => cached(geos, 'pillow', pillowGeometry);



function wheel(p, x, y, z, r, tube, spokes = 6, rim = true) {
  ring(p, 'rubber', r - tube, tube, x, y, z, 0, PI / 2, 0, 5, 16);
  ring(p, 'chrome', r - tube * 2.2, tube * 0.45, x, y, z, 0, PI / 2, 0, 4, 16);
  for (let i = 0; i < spokes / 2; i++) bx(p, 'chrome', 0.006, (r - tube * 2) * 2, 0.012, x, y, z, i * TAU / spokes, 0, 0);
  cyr(p, 'steel', 0.03, 0.05, x, y, z, 0, 0, PI / 2, 8);
  if (rim) ring(p, 'chrome', r - tube * 3.2, 0.007, x + Math.sign(x) * 0.03, y, z, 0, PI / 2, 0, 4, 16);
}

function starBase(p, r, n = 5, metal = 'chrome', wheelR = 0.03) {
  for (let i = 0; i < n; i++) {
    const a = i * TAU / n + 0.3, cx = Math.cos(a), sz = Math.sin(a);
    rod(p, metal, 0, 0.09, 0, cx * r, wheelR * 2 + 0.01, sz * r, 0.013, 6);
    cyr(p, 'rubber', wheelR, 0.022, cx * r, wheelR, sz * r, 0, -a, PI / 2, 8);
  }
  cy(p, metal, 0.035, 0.06, 0, 0.06, 0, 8);
}

/**
 * Pleated cloth hanging from a track. `runs` = [{ len, at(s, out) }] where at() writes the track point at arc
 * length s into out = [x, z, nx, nz] (n = horizontal unit normal). Cloth is anchored at s = 0 and bunches there.
 */
function makeCloth(runs, yTop, yBot, material) {
  const FULL = 1.16, ROWS = clothRows(), FINE = ROWS > 4;
  let cols = 0;
  for (const r of runs) { r.k = Math.max(8, Math.round(r.len * FULL / 0.042 / 4) * 4); r.first = cols; cols += r.k + 1; }
  const pos = new Float32Array(cols * ROWS * 3), uv = new Float32Array(cols * ROWS * 2), idx = [];
  for (const r of runs) {
    for (let i = 0; i <= r.k; i++) for (let j = 0; j < ROWS; j++) {
      const v = (r.first + i) * ROWS + j;
      uv[v * 2] = i / r.k * r.len * FULL * 1.2; uv[v * 2 + 1] = lerp(yTop, yBot, j / (ROWS - 1)) * 1.2;
      if (i < r.k && j < ROWS - 1) { const a = v, b = v + 1, c = v + ROWS, d = c + 1; idx.push(a, b, c, c, b, d); }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const mesh = new THREE.Mesh(geo, clothMat(material));
  mesh.castShadow = true; mesh.receiveShadow = true;
  dyn(mesh, 'cloth');
  const out = [0, 0, 0, 1];
  function rebuild(open, sway = 0, t = 0) {
    for (const r of runs) {
      const minLen = Math.min(r.len, Math.max(0.28, r.len * 0.1));
      const span = lerp(r.len, minLen, clamp01(open));
      const c = r.len * FULL / r.k, tr = span / r.k, amp = Math.sqrt(Math.max(0, c * c - tr * tr));
      for (let i = 0; i <= r.k; i++) {
        const s = span * i / r.k;
        r.at(s, out);
        const zig = (i & 1) ? ((i & 2) ? -1 : 1) : 0;
        for (let j = 0; j < ROWS; j++) {
          const f = j / (ROWS - 1), v = ((r.first + i) * ROWS + j) * 3;
          let off = zig * amp * (0.75 + 0.45 * f) * (FINE ? pleat(r.first + i, f) : 1);
          off += Math.sin(i * 1.7 + j * 2.1) * 0.006 * f;
          if (sway) off += sway * f * f * Math.sin(s * 2.6 + t * 4.2 + j * 0.6) * 0.09;
          pos[v] = out[0] + out[2] * off;
          pos[v + 1] = lerp(yTop, yBot, f) + ((i & 3) === 1 && j === ROWS - 1 ? 0.012 : 0);
          pos[v + 2] = out[1] + out[3] * off;
        }
      }
    }
    geo.attributes.position.needsUpdate = true;
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
  }
  return { mesh, rebuild };
}

function curtainApi(cloth, open0) {
  let cur = clamp01(num(open0, 0)), target = cur, sway = 0, clock = 0, dirty = true;
  const api = {
    /** 0 = drawn fully across, 1 = pulled back against the wall. */
    setOpen(v, instant = false) { target = clamp01(num(v, 0)); if (instant) { cur = target; dirty = true; } else sway = Math.max(sway, 0.5); },
    get open() { return target; },
    /** Make the cloth stir (0..1) — a draught, or someone behind it. */
    rustle(strength = 1) { sway = Math.max(sway, clamp01(strength)); },
    cloth: cloth.mesh,
  };
  const update = (dt) => {
    clock += dt;
    if (cur !== target) {
      cur = damp(cur, target, 3.2, dt);
      if (Math.abs(cur - target) < 0.003) cur = target;
      dirty = true;
    }
    if (sway > 0) { sway = Math.max(0, sway - dt * 0.45); dirty = true; }
    if (!dirty) return;
    dirty = false;
    cloth.rebuild(cur, sway, clock);
  };
  cloth.rebuild(cur, 0, 0);
  dirty = false;
  return { api, update };
}

function hanger(p, x, z, yTrack, ceil) {
  rod(p, 'steel', x, yTrack, z, x, ceil, z, 0.006, 5);
  bx(p, 'steel', 0.06, 0.008, 0.06, x, ceil - 0.004, z);
}

function handle(p, x, y, z, w = 0.1, vertical = false, m = 'chrome') {
  // a D-handle standing 2.5 cm proud of a face at z (face looks toward −Z)
  if (vertical) pipe(p, m, [[x, y - w / 2, z], [x, y - w / 2, z - 0.028], [x, y + w / 2, z - 0.028], [x, y + w / 2, z]], 0.006, 5);
  else pipe(p, m, [[x - w / 2, y, z], [x - w / 2, y, z - 0.028], [x + w / 2, y, z - 0.028], [x + w / 2, y, z]], 0.006, 5);
}


/* ============================================================ misc shared */

const gDisc = (seg = 20) => cached(geos, 'disc' + seg, () => new THREE.CircleGeometry(1, seg));
function drawClock(ctx, S, h, m, style = 'wall') {
  ctx.clearRect(0, 0, S, S);
  const c = S / 2, R = S / 2;
  ctx.fillStyle = style === 'wall' ? '#d9d6c4' : '#cfcab0';
  ctx.beginPath(); ctx.arc(c, c, R, 0, TAU); ctx.fill();
  const g = ctx.createRadialGradient(c * 0.8, c * 0.7, R * 0.2, c, c, R);
  g.addColorStop(0, 'rgba(255,255,255,0.12)'); g.addColorStop(1, 'rgba(70,60,30,0.28)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c, c, R, 0, TAU); ctx.fill();
  ctx.strokeStyle = '#191a1c'; ctx.lineCap = 'butt';
  for (let i = 0; i < 60; i++) {
    const a = i / 60 * TAU, big = i % 5 === 0;
    ctx.lineWidth = big ? S * 0.022 : S * 0.008;
    ctx.beginPath();
    ctx.moveTo(c + Math.sin(a) * R * (big ? 0.78 : 0.86), c - Math.cos(a) * R * (big ? 0.78 : 0.86));
    ctx.lineTo(c + Math.sin(a) * R * 0.92, c - Math.cos(a) * R * 0.92);
    ctx.stroke();
  }
  if (S >= 96) {
    ctx.fillStyle = '#191a1c'; ctx.font = '700 ' + Math.round(S * 0.13) + 'px Arial, Helvetica, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const n of [12, 3, 6, 9]) { const a = n / 12 * TAU; ctx.fillText(String(n), c + Math.sin(a) * R * 0.62, c - Math.cos(a) * R * 0.62 + S * 0.01); }
  }
  const hand = (a, len, wd) => {
    ctx.lineWidth = wd; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(c - Math.sin(a) * R * 0.1, c + Math.cos(a) * R * 0.1); ctx.lineTo(c + Math.sin(a) * R * len, c - Math.cos(a) * R * len); ctx.stroke();
  };
  hand(((h % 12) + m / 60) / 12 * TAU, 0.5, S * 0.045);
  hand(m / 60 * TAU, 0.76, S * 0.03);
  ctx.fillStyle = '#191a1c'; ctx.beginPath(); ctx.arc(c, c, S * 0.035, 0, TAU); ctx.fill();
}

function parseTime(o, dh, dm) {
  if (typeof o.time === 'string') { const m = /^(\d{1,2}):(\d{2})/.exec(o.time); if (m) return [Number(m[1]), Number(m[2])]; }
  if (Array.isArray(o.time)) return [num(o.time[0], dh), num(o.time[1], dm)];
  return [dh, dm];
}

function clockFace(p, r, x, y, z, S, time) {
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  let ch = -1, cm = -1;
  const setTime = (h, m) => {
    h = ((Math.floor(num(h, 0)) % 24) + 24) % 24; m = clamp(Math.floor(num(m, 0)), 0, 59);
    if (h === ch && m === cm) return;
    const drop = h === 3 && m === 7 && ch === 3 && cm === 6;
    ch = h; cm = m;
    const show = (at) => { if (ch === h && cm === m) { drawClock(ctx, S, h, at); t.needsUpdate = true; } };
    show(m);
    // 03:07: the hand does not move on, it falls, and shivers to a stop
    if (drop) [[0, 8.6], [70, 6.3], [150, 7.7], [240, 6.8], [340, 7]].forEach(([ms, at]) => setTimeout(show, ms, at));
  };
  setTime(time[0], time[1]);
  const mesh = add(p, gDisc(20), litTex(t, 0.5, { userData: { keep: true } }), false);     // repainted for ever: must not go into the label atlas
  mesh.scale.set(r, r, 1); mesh.position.set(x, y, z); mesh.rotation.y = PI;
  return { mesh, setTime, get time() { return [ch, cm]; } };
}

const gLeaf = (droop) => cached(geos, 'leaf' + droop, () => {
  const N = 5, pos = [], uv = [], idx = [];
  let x = 0, y = 0, th = -0.5;
  for (let i = 0; i <= N; i++) {
    const t = i / N, wd = (t < 0.2 ? lerp(0.5, 1, t / 0.2) : lerp(1, 0.04, (t - 0.2) / 0.8)) * 0.5;
    pos.push(x, y, -wd, x, y - wd * 0.3, 0, x, y, wd);
    uv.push(t, 0, t, 0.5, t, 1);
    if (i < N) { const a = i * 3; idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5); }
    th += droop / N * (0.5 + t);
    x += Math.cos(th) / N; y -= Math.sin(th) / N;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
});

const leafMat = (c) => cached(own, 'leaf:' + c, () => { const m = matColor(c).clone(); m.side = THREE.DoubleSide; m.name = 'props2:leaf'; return m; });

function leafAt(p, m, droop, len, wd, x, y, z, yaw, pitch = 0) {
  const o = add(p, gLeaf(droop), m);
  o.scale.set(len, len, wd);
  o.position.set(x, y, z);
  o.rotation.set(0, yaw, pitch, 'YZX');
  return o;
}

const gCross = () => cached(geos, 'cross', () => {
  // two unit quads crossed on the Y axis (fake light cone)
  const a = new THREE.PlaneGeometry(1, 1), b = new THREE.PlaneGeometry(1, 1).rotateY(PI / 2);
  const g = new THREE.BufferGeometry();
  const cat = (n, size) => { const out = new Float32Array(a.attributes[n].count * size * 2); out.set(a.attributes[n].array, 0); out.set(b.attributes[n].array, a.attributes[n].array.length); return new THREE.BufferAttribute(out, size); };
  g.setAttribute('position', cat('position', 3)); g.setAttribute('normal', cat('normal', 3)); g.setAttribute('uv', cat('uv', 2));
  g.setIndex([0, 2, 1, 2, 3, 1, 4, 6, 5, 6, 7, 5]);
  return g;
});

/* ================================================================ props2 kit */

const C2 = {
  laminate: 0xc9bd9c,    // counter tops
  laminateDk: 0x8f8468,
  panel: 0x9fb0a4,       // station front panels (pale sage laminate)
  kick: 0x23282a,
  fridge: 0xd2d2c6,
  blueTray: 0x2c5fae,
  lidBlack: 0x0e0f10,
  lidWhite: 0xe2e2d8,
  pinkSlipper: 0xd58c9e,
  mustard: 0xc9a02c,
  redCoat: 0xa1201c,
  camel: 0x9c7a50,
  rose: 0x9a6660,        // armchair velour
  roseDk: 0x6f4640,
  bakelite: 0x2a1c16,
  walnut: 0x5a3b26,
  tubGrey: 0xd8d8cc,
  canvasCage: 0x767a66,
  linenRed: 0x9c2a22,
  manikin: 0xc9a58a,
  greyFlesh: 0x8d9290,
  okoro: 0x5a4030,
  vinylChair: 0x4d6a63,
  polyOrange: 0xa8552a,
  baize: 0x2f5a3c,
  amber: 0xffa028,
  redLamp: 0xff2a14,
  warm: 0xffb060,
  phosphor: 0x4dff8a,
};

/** Unlit colour for lamps, LEDs and lit lenses (shared per colour; k > 1 over-drives into the bloom-less HDR range). */
const emis = (color, k = 1, fog = true) => cached(own, 'emis:' + color + ':' + k + (fog ? '' : 'n'), () => {
  const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), fog });
  m.name = 'props2:emis';
  return m;
});

/** A glossy paint / plastic / glaze in an arbitrary colour, as a REAL material (for meshes whose material is swapped at run time). */
const glossMat = (color, rough = 0.38) => cached(own, 'gloss:' + color + ':' + rough, () => {
  const m = mat('plastic_cream').clone();
  m.color.set(color);
  if ('roughness' in m) m.roughness = rough;
  m.name = 'props2:gloss';
  return m;
});
/** The same look for static parts: a paint descriptor the mesh kit turns into shared vertex-coloured paint. */
const gloss = (color, rough = 0.38) => cached(own, 'paintd:' + color + ':' + paintClass(rough), () => ({ isPaint: true, color, k: paintClass(rough) }));

/** Double-sided flat cloth / card colour. */
const twoSided = (color) => cached(own, 'two:' + color, () => { const m = matColor(color).clone(); m.side = THREE.DoubleSide; m.name = 'props2:two'; return m; });

const _hp = new THREE.Vector3(), _hc = new THREE.Vector3();

/** A private canvas + texture a prop redraws itself (LCDs, pads, charts). */
function liveCanvas(w, h, aniso = 4) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = aniso;
  texture.name = 'props2:live';
  return { canvas, ctx: canvas.getContext('2d'), texture, w, h };
}

const MONO = '"Courier New", Courier, "Liberation Mono", "DejaVu Sans Mono", monospace';
const SANS = '"Helvetica Neue", Helvetica, Arial, "Liberation Sans", sans-serif';

const asLines = (lines) => (lines === null || lines === undefined ? [] : (typeof lines === 'string' ? lines.split('\n') : Array.isArray(lines) ? lines : [String(lines)])
  .map((l) => (l && typeof l === 'object' ? l : { text: String(l ?? '') })));

/**
 * Text on a self-lit display. lines: null (dark) | string | [string | { text, dim, big, align }].
 * The type is as large as the longest line and the line count allow, so short texts read from across a room.
 */
function drawDisplay(ctx, W, H, lines, { fg = '#5dff96', dim = '#2c8a52', bg = '#020b05', align = null, scan = true, glow = true, pad = 0.08, cursor = false, weight = '700' } = {}) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1; ctx.shadowBlur = 0;
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  const arr = asLines(lines);
  if (!arr.length) return;
  const px = W * pad, py = H * pad, n = arr.length;
  let size = (H - 2 * py) / (n * 1.24);
  ctx.font = weight + ' 100px ' + MONO;
  let widest = 1;
  for (const l of arr) widest = Math.max(widest, ctx.measureText(l.text + (cursor && l === arr[n - 1] ? ' _' : '')).width / 100);
  size = Math.min(size, (W - 2 * px) / widest);
  const lh = size * 1.24, top = (H - lh * n) / 2;
  const al = align || (n <= 2 ? 'center' : 'left');
  ctx.textBaseline = 'middle';
  arr.forEach((l, i) => {
    const a = l.align || al;
    const s = l.dim && n > 2 ? size * 0.82 : size;
    ctx.font = weight + ' ' + s.toFixed(1) + 'px ' + MONO;
    ctx.textAlign = a === 'center' ? 'center' : a === 'right' ? 'right' : 'left';
    const x = a === 'center' ? W / 2 : a === 'right' ? W - px : px, y = top + lh * (i + 0.5);
    ctx.fillStyle = l.dim ? dim : fg;
    if (glow) { ctx.shadowColor = l.dim ? dim : fg; ctx.shadowBlur = size * 0.3; }
    ctx.fillText(l.text, x, y);
    if (cursor && i === n - 1) {
      const wd = ctx.measureText(l.text).width;
      const cx = a === 'center' ? W / 2 + wd / 2 + s * 0.2 : px + wd + s * 0.2;
      ctx.fillRect(cx, y - s * 0.42, s * 0.5, s * 0.84);
    }
  });
  ctx.shadowBlur = 0;
  if (scan) {
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    for (let y = 0; y < H; y += 3) ctx.fillRect(0, y, W, 1);
    const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.25, W / 2, H / 2, W * 0.72);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.5)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
}

/** One lit material around a freshly made text texture (not cached: the prop owns it). */
const textMat = (lines, opts, rough = 0.85, extra) => litTex(makeTextTexture(lines, opts), rough, extra);
/** The same, shared by every prop that asks for the same key. */
const textMatCached = (key, lines, opts, rough = 0.85, extra) => litCached('txt:' + key, () => makeTextTexture(lines, opts), rough, extra);

/** Concatenate geometries (each with its own matrix) into one non-indexed geometry; counts[i] = vertices of part i. */
function mergeGeo(parts) {
  const pos = [], nor = [], uv = [], counts = [];
  const v = new THREE.Vector3(), n = new THREE.Vector3(), nm = new THREE.Matrix3();
  for (const [geo, matrix] of parts) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv;
    if (matrix) nm.getNormalMatrix(matrix);
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i); if (matrix) v.applyMatrix4(matrix);
      pos.push(v.x, v.y, v.z);
      if (N) { n.fromBufferAttribute(N, i); if (matrix) n.applyMatrix3(nm).normalize(); nor.push(n.x, n.y, n.z); } else nor.push(0, 1, 0);
      uv.push(U ? U.getX(i) : 0, U ? U.getY(i) : 0);
    }
    counts.push(P.count);
    if (g !== geo) g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.computeBoundingSphere();
  return { geometry: out, counts };
}
const _mm = new THREE.Matrix4(), _mq = new THREE.Quaternion(), _me = new THREE.Euler(), _ms = new THREE.Vector3(), _mp = new THREE.Vector3();
/** Matrix from position / scale / rotation (for mergeGeo). */
function trs(x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) {
  _mq.setFromEuler(_me.set(rx, ry, rz));
  return new THREE.Matrix4().compose(_mp.set(x, y, z), _mq, _ms.set(sx, sy, sz));
}

/** Rounded rectangle outline (counter-clockwise seen from above), n points per corner. */
function rrect(w, d, r, n = 4, cx = 0, cz = 0) {
  const pts = [], hw = w / 2 - r, hd = d / 2 - r;
  const corners = [[hw, hd, 0], [-hw, hd, PI / 2], [-hw, -hd, PI], [hw, -hd, PI * 1.5]];
  for (const [x, z, a0] of corners) for (let i = 0; i <= n; i++) { const a = a0 + i / n * PI / 2; pts.push([cx + x + Math.cos(a) * r, cz + z + Math.sin(a) * r]); }
  return pts;
}
/** Kidney-bean outline, about w x d, concave side toward −Z. */
function kidney(w, d, n = 20) {
  const pts = [];
  for (let i = 0; i < n; i++) { const t = i / n * TAU, c = Math.cos(t), s = Math.sin(t); pts.push([c * w / 2, s * d / 2 + c * c * d * 0.22 - d * 0.1]); }
  return pts;
}
/**
 * Skin a stack of closed outlines: rings = [{ pts: [[x, z], …], y }] (all with the same point count).
 * capFirst / capLast close the ends with a fan. Faces look outward when the rings go bottom → top for an outline
 * that runs counter-clockwise seen from above (rrect, kidney); pass inward = true for the inside of a bowl.
 */
function loft(rings, { capFirst = false, capLast = false, inward = false } = {}) {
  const n = rings[0].pts.length, pos = [], uv = [], idx = [];
  rings.forEach((r, j) => { for (let i = 0; i <= n; i++) { const p = r.pts[i % n]; pos.push(p[0], r.y, p[1]); uv.push(i / n, j / (rings.length - 1)); } });
  const row = n + 1;
  for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < n; i++) {
    const a = j * row + i, b = a + 1, c = a + row, d = c + 1;
    if (inward) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
  }
  const cap = (j, up) => {
    const r = rings[j], base = pos.length / 3;
    let cx = 0, cz = 0;
    for (const p of r.pts) { cx += p[0]; cz += p[1]; }
    cx /= n; cz /= n;
    pos.push(cx, r.y, cz); uv.push(0.5, 0.5);
    for (let i = 0; i < n; i++) { pos.push(r.pts[i][0], r.y, r.pts[i][1]); uv.push(0.5 + (r.pts[i][0] - cx), 0.5 + (r.pts[i][1] - cz)); }
    for (let i = 0; i < n; i++) { const a = base + 1 + i, b = base + 1 + (i + 1) % n; if (up) idx.push(base, b, a); else idx.push(base, a, b); }
  };
  if (capFirst) cap(0, inward);
  if (capLast) cap(rings.length - 1, !inward);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
const scalePts = (pts, k, cx = 0, cz = 0) => pts.map((p) => [cx + (p[0] - cx) * k, cz + (p[1] - cz) * k]);
const insetPts = (pts, d) => {
  // move every point toward the centroid by d (good enough for convex-ish outlines)
  let cx = 0, cz = 0;
  for (const p of pts) { cx += p[0]; cz += p[1]; }
  cx /= pts.length; cz /= pts.length;
  return pts.map((p) => { const dx = p[0] - cx, dz = p[1] - cz, l = Math.hypot(dx, dz) || 1; return [p[0] - dx / l * d, p[1] - dz / l * d]; });
};

/** Private canvas texture with alpha (decals, fringes, cut-outs). */
const alphaTex = (key, w, h, draw, opts) => canvasTex(key, w, h, (ctx, W, H) => { ctx.clearRect(0, 0, W, H); draw(ctx, W, H); }, opts);

/** A screw / bolt head on a face that looks toward −Z. */
const bolt = (p, x, y, z, r = 0.006, m = 'steel') => cyr(p, m, r, 0.004, x, y, z - 0.002, PI / 2, 0, 0, 6);

/** Small animation helper: value that eases toward a target; returns true while it is still moving. */
function ease(state, dt, lambda = 6) {
  if (state.cur === state.target) return false;
  state.cur = damp(state.cur, state.target, lambda, dt);
  if (Math.abs(state.cur - state.target) < 0.002) state.cur = state.target;
  return true;
}

/** Wall-style prop root: back on z = 0, hung at its natural height. */
const wallY = (o, d) => num(o.y, d);

/* ====================================================== clock-in, readers, lamps */

function buildKiosk(o) {
  const raw = new THREE.Group();
  // floor plate, column, service conduit
  bb(raw, 'steel', 0.38, 0.018, 0.34, 0, 0, 0.02);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) cy(raw, 'chrome', 0.012, 0.012, sx * 0.16, 0.018, 0.02 + sz * 0.14, 6);
  bb(raw, C.grey, 0.13, 0.8, 0.1, 0, 0.018, 0.03);
  bb(raw, C.greyDk, 0.15, 0.05, 0.12, 0, 0.018, 0.03);
  rod(raw, 'steel', 0.035, 0.02, 0.1, 0.035, 0.8, 0.1, 0.012, 6);
  rod(raw, 'steel', 0.035, 0.02, 0.1, 0.035, 0.02, 0.3, 0.012, 6);
  // the head, tilted back 20 degrees so a standing reader looks straight at the screen
  const head = new THREE.Group();
  head.position.set(0, 0.8, 0.0); head.rotation.x = 0.35;
  raw.add(head);
  bb(head, C.enamel, 0.5, 0.445, 0.2, 0, 0, 0);
  bb(head, C.enamelDk, 0.52, 0.02, 0.22, 0, 0.435, 0);                     // cap
  bx(head, 'plastic_dark', 0.43, 0.325, 0.012, 0, 0.268, -0.104);          // bezel
  for (const sx of [-1, 1]) for (let i = 0; i < 5; i++) bx(head, C.greyDk, 0.004, 0.012, 0.12, sx * 0.251, 0.33 - i * 0.03, 0.01);   // vents
  // maker's plate, badge target, card throat
  qd(head, textMatCached('kiosk:brand', [{ text: 'HOLLOWMERE', size: 0.36, bold: true }, { text: 'TIMEKEEPER 2.3', size: 0.3 }], { style: 'sign_dark', w: 256, h: 64, grime: 0.5, border: false }, 0.6),
    0.2, 0.05, -0.12, 0.052, -0.1012, 0, PI, 0);
  bx(head, 'black', 0.085, 0.075, 0.008, 0.185, 0.054, -0.103);
  qd(head, litCached('kiosk:tap', () => canvasTex('kiosk:tap', 64, 64, (ctx) => {
    ctx.fillStyle = '#121416'; ctx.fillRect(0, 0, 64, 64);
    ctx.strokeStyle = '#d8dccc'; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(16, 34, 9 + i * 9, -0.75, 0.75); ctx.stroke(); }
    ctx.fillStyle = '#d8dccc'; ctx.fillRect(8, 22, 5, 24);
  }), 0.45), 0.07, 0.062, 0.185, 0.054, -0.1075, 0, PI, 0);
  bx(head, 'black', 0.11, 0.008, 0.01, 0.04, 0.03, -0.101);

  const live = liveCanvas(256, 192);
  const sm = new THREE.MeshBasicMaterial({ map: live.texture });
  const screen = dyn(qd(head, sm, 0.39, 0.29, 0, 0.268, -0.1105, 0, PI, 0), 'screen');
  const gm = glowMat(C2.phosphor, 0.1, true);
  const glowQ = glow(head, gm, 1.05, 0.85, 0, 0.268, -0.125, 0, PI, 0);
  const led = dyn(bx(head, emis(0xffa028, 1.2), 0.012, 0.012, 0.004, 0.235, 0.1, -0.1015), 'led');
  const ledOk = dyn(bx(head, emis(0x30ff60, 1.6), 0.012, 0.012, 0.004, 0.235, 0.1, -0.1015), 'ledOk');
  led.castShadow = ledOk.castShadow = false; ledOk.visible = false;

  const IDLE = ['CLOCK IN', 'TAP BADGE'];
  let lines = o.lines === undefined && o.screen === undefined ? IDLE : (o.lines ?? o.screen), flashT = 0, blink = 0, cursorOn = true, seen = true;
  const redraw = () => { drawDisplay(live.ctx, live.w, live.h, lines, { cursor: cursorOn && lines === IDLE, pad: 0.055 }); live.texture.needsUpdate = true; };
  screen.onBeforeRender = () => { seen = true; };
  const api = {
    /** Up to ~4 short lines (9 characters wide still reads from 1.5 m on a phone); null = dark screen; undefined = the idle prompt. */
    setScreen(l) { lines = l === undefined ? IDLE : l; glowQ.visible = !!(lines && asLines(lines).length); redraw(); },
    /** The screen blooms white-green for half a second and the reader LED goes green (badge accepted). */
    flash(seconds = 0.5) { flashT = Math.max(0.05, seconds); api._dur = flashT; },
    get lines() { return lines; },
    screen, _dur: 0.5,
  };
  const update = (dt) => {
    blink += dt;
    if (lines === IDLE && blink > 0.55 && seen) { blink = 0; seen = false; cursorOn = !cursorOn; redraw(); }
    if (flashT > 0 || sm.color.r !== 1) {
      flashT = Math.max(0, flashT - dt);
      const k = flashT / api._dur;
      sm.color.setScalar(1 + 2.4 * k * k);
      gm.opacity = 0.1 + 0.5 * k;
      ledOk.visible = flashT > 0; led.visible = !ledOk.visible;
    }
  };
  api.setScreen(lines);
  return finish('kiosk', raw, col(0.52, 0.42, 1.25), { api, update });
}

function ledApi(mesh, haloMesh, initial) {
  const COLS = { red: 0xff2412, green: 0x2cff5c, amber: 0xffa028 };
  let state = 'off';
  const set = (s) => {
    state = COLS[s] ? s : 'off';
    mesh.material = state === 'off' ? glossMat(0x3a2e2a, 0.3) : emis(COLS[state], 1.5);
    if (haloMesh) { haloMesh.visible = state !== 'off'; if (state !== 'off') haloMesh.material = glowMat(COLS[state], 0.5); }
  };
  set(initial);
  return { set, get state() { return state; } };
}

function buildBadgeReader(o) {
  const raw = new THREE.Group();
  const yc = wallY(o, 1.2);
  pf(raw, 'plastic_dark', 0.115, 0.2, 0.034, 0, yc, -0.016, 0, 0, 0, 0.25);
  bx(raw, C.greyDk, 0.1, 0.185, 0.006, 0, yc, -0.034);
  qd(raw, litCached('reader:tap', () => canvasTex('reader:tap', 64, 80, (ctx) => {
    ctx.fillStyle = '#1b1e20'; ctx.fillRect(0, 0, 64, 80);
    ctx.strokeStyle = '#aeb4a8'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(20, 34, 8 + i * 8, -0.8, 0.8); ctx.stroke(); }
    ctx.fillStyle = '#aeb4a8'; ctx.fillRect(13, 24, 4, 20);
    ctx.font = '700 7px ' + SANS; ctx.textAlign = 'center'; ctx.fillText('PRESENT BADGE', 32, 70);
  }), 0.4), 0.09, 0.11, 0, yc - 0.035, -0.0375, 0, PI, 0);
  const live = liveCanvas(192, 80);
  const lcd = dyn(qd(raw, new THREE.MeshBasicMaterial({ map: live.texture }), 0.092, 0.04, 0, yc + 0.052, -0.0375, 0, PI, 0), 'lcd');
  const lamp = dyn(bx(raw, gloss(0x3a2e2a, 0.3), 0.05, 0.009, 0.005, 0, yc + 0.085, -0.036), 'led');
  lamp.castShadow = false;
  const hq = glow(raw, glowMat(0xff2412, 0.5), 0.22, 0.14, 0, yc + 0.085, -0.045, 0, PI, 0);
  const led = ledApi(lamp, hq, o.led ?? 'red');
  let text = '';
  const api = {
    /** One string; ' — ' or '\n' start a new LCD line (up to four). null/'' shows the idle prompt. */
    setText(t) {
      text = t ? String(t) : '';
      const ls = text ? text.split(/\s*\u2014\s*|\s+--\s+|\n/).filter(Boolean).slice(0, 4) : ['READY'];
      drawDisplay(live.ctx, live.w, live.h, ls, { fg: '#141c06', dim: '#3a4a16', bg: text ? '#b9d24a' : '#8fa43a', scan: false, glow: false, pad: 0.07, align: 'center' });
      live.texture.needsUpdate = true;
    },
    /** 'red' | 'green' | 'amber' | 'off' */
    setLed(s) { led.set(s); },
    get text() { return text; }, get led() { return led.state; },
    lcd,
  };
  api.setText(o.text);
  return finish('badge_reader', raw, null, { api });
}

/** Shared sprite materials for the lamps (one per colour, so a hall of lamps costs no extra programs or uniforms). */
const starTexture = () => canvasTex('star', 64, 64, (ctx, w, h) => {
  const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.1, 'rgba(255,255,255,1)'); g.addColorStop(0.2, 'rgba(255,255,255,0.5)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.14)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
});
const haloMat = (color, opacity = 1) => cached(own, 'halo:' + color + ':' + opacity, () => new THREE.SpriteMaterial({
  map: starTexture(), color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
}));
function haloS(p, material, size, x, y, z, far = 7, max = 5) {
  const s = new THREE.Sprite(material);
  s.position.set(x, y, z);
  s.scale.set(size, size, 1);
  s.renderOrder = 4;
  s.userData.dynamic = true; s.userData.glow = true; s.userData.size = size;
  s.onBeforeRender = (renderer, scene, camera) => {
    _hp.setFromMatrixPosition(s.matrixWorld); _hc.setFromMatrixPosition(camera.matrixWorld);
    const k = clamp(_hp.distanceTo(_hc) / far, 0.3, max) * s.userData.size;       // small up close, never less than a few pixels far away
    if (Math.abs(s.scale.x - k) > 0.004) { s.scale.set(k, k, 1); s.updateMatrixWorld(true); }
  };
  p.add(s);
  return s;
}

const LAMP_COL = { amber: C2.amber, red: C2.redLamp, green: 0x38ff70, white: 0xdfffe8 };

function buildCallLamp(o) {
  const raw = new THREE.Group();
  const yc = wallY(o, 2.3), out = 0.15;
  // wall plate, conduit drop, bracket arm, lamp body
  pf(raw, 'plastic_cream', 0.1, 0.13, 0.016, 0, yc, -0.008, 0, 0, 0, 0.3);
  bolt(raw, 0, yc + 0.045, -0.016); bolt(raw, 0, yc - 0.045, -0.016);
  rod(raw, 'plastic_cream', 0, yc, -0.01, 0, yc, -out + 0.02, 0.014, 8);
  rod(raw, 'steel', 0, yc - 0.04, -0.012, 0, yc - 0.005, -out + 0.05, 0.005, 5);
  cyr(raw, 'plastic_cream', 0.03, 0.03, 0, yc + 0.003, -out, 0, 0, 0, 10);
  // the lens: a capsule hanging under the arm, so it shows from both ends of a corridor and from the bay
  const lens = dyn(sp(raw, gloss(0x7a6a58, 0.25), 0.04, 0.05, 0.04, 0, yc - 0.045, -out, 10, 7), 'lens');
  lens.castShadow = false;
  const wash = glow(raw, glowMat(C2.amber, 0.42), 0.9, 0.9, 0, yc - 0.03, -0.012, 0, PI, 0);
  const star = haloS(raw, haloMat(C2.amber, 1), 0.46, 0, yc - 0.045, -out, 6, 6);
  let state = 'off', pulse = false, level = 1;
  const api = {
    /** 'off' | 'amber' (a task waits here) | 'red' (a bell: it flutters). Extra: 'green', 'white'. */
    setState(s, opts) {
      state = LAMP_COL[s] ? s : 'off';
      pulse = opts && opts.pulse !== undefined ? !!opts.pulse : state === 'red';
      const on = state !== 'off' && level > 0.01;
      wash.visible = star.visible = on;
      lens.material = on ? emis(LAMP_COL[state], 1.7, false) : glossMat(state === 'off' ? 0x7a6a58 : 0x5a3a30, 0.25);
      if (on) { wash.material = glowMat(LAMP_COL[state], 0.42); star.material = haloMat(LAMP_COL[state], 1); star.userData.size = 0.46; }
    },
    /** Convenience for fixtures: on → red (or opts.color), off → off. */
    setOn(v) { api.setState(v ? (o.color && LAMP_COL[o.color] ? o.color : 'red') : 'off'); },
    setLevel(v) { level = clamp01(num(v, 0)); api.setState(state === 'off' && level > 0.01 ? (o.color && LAMP_COL[o.color] ? o.color : 'red') : state, { pulse }); },
    get state() { return state; },
    lens,
  };
  const update = (dt, t) => {
    if (!pulse || state === 'off') return;
    const tt = t ?? G.time ?? 0;
    star.userData.size = 0.46 * (0.86 + 0.2 * Math.abs(Math.sin(tt * 7.3)) + 0.06 * Math.sin(tt * 31));
  };
  api.setState(o.state ?? 'off');
  return finish('call_lamp', raw, null, { api, update });
}

function buildInUseLamp(o) {
  const raw = new THREE.Group();
  const yc = wallY(o, 2.34), ceil = ceilOf(o);
  // a pressed-steel box on a conduit, older than everything round it
  bx(raw, 'black', 0.32, 0.14, 0.085, 0, yc, -0.0425);
  bx(raw, C.greyDk, 0.34, 0.018, 0.1, 0, yc + 0.075, -0.05);
  rod(raw, 'steel', -0.1, yc + 0.08, -0.03, -0.1, ceil, -0.03, 0.011, 6);
  cyr(raw, 'steel', 0.018, 0.02, -0.1, yc + 0.09, -0.03, 0, 0, 0, 8);
  for (const sx of [-1, 1]) bolt(raw, sx * 0.145, yc - 0.052, -0.085, 0.005, 'steel');
  const t = canvasTex('inuse', 256, 96, (ctx, W, H) => {
    ctx.fillStyle = '#ff3a22'; ctx.fillRect(0, 0, W, H);
    const g = ctx.createRadialGradient(W / 2, H / 2, 4, W / 2, H / 2, W * 0.6);
    g.addColorStop(0, 'rgba(255,190,150,0.9)'); g.addColorStop(1, 'rgba(120,0,0,0.55)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(40,0,0,0.92)'; ctx.font = '700 58px ' + SANS; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('IN USE', W / 2, H / 2 + 3);
    ctx.strokeStyle = 'rgba(40,0,0,0.5)'; ctx.lineWidth = 2;
    for (let x = 6; x < W; x += 6) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
  });
  const lm = new THREE.MeshBasicMaterial({ map: t, fog: false });
  const lens = dyn(qd(raw, lm, 0.27, 0.095, 0, yc, -0.0862, 0, PI, 0), 'lens');
  const wm = glowMat(C2.redLamp, 0.5, true), sm = new THREE.SpriteMaterial({ map: starTexture(), color: C2.redLamp, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const wash = glow(raw, wm, 1.5, 1.2, 0, yc - 0.05, -0.006, 0, PI, 0);
  const star = haloS(raw, sm, o.beacon ? 0.62 : 0.34, 0, yc, -0.12, 6, o.beacon ? 7 : 3);
  // optional ({ streak: metres | true }): the long red smear the lens lays down the polished lino in front of the door
  let streak = null, stm = null;
  const sl = o.streak === true ? 10 : num(o.streak, 0);        // off unless asked for: level.js lays its own streak under the R9_in_use fixture
  if (sl > 0) {
    stm = new THREE.MeshBasicMaterial({
      map: alphaTex('streak', 32, 128, (ctx, W, H) => {
        const img = ctx.createImageData(W, H), d = img.data;
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
          const u = Math.abs((x + 0.5) / W - 0.5) * 2, v = (y + 0.5) / H;         // v = 0 under the lamp
          const a = Math.pow(1 - u, 2.2) * Math.pow(1 - v, 1.5) * (0.35 + 0.65 * smooth01(v / 0.08));
          const p = (y * W + x) * 4; d[p] = d[p + 1] = d[p + 2] = 255; d[p + 3] = Math.round(255 * a);
        }
        ctx.putImageData(img, 0, 0);
      }), color: C2.redLamp, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide,
    });
    streak = new THREE.Mesh(gPlane(), stm);
    streak.scale.set(num(o.streakW, 1.1), sl, 1); streak.rotation.x = -PI / 2; streak.position.set(0, 0.012, -0.25 - sl / 2);
    streak.renderOrder = 3; streak.userData.dynamic = true; streak.userData.glow = true; streak.name = 'streak';
    raw.add(streak);
  }
  let level = 0;
  const api = {
    /** 0..1 — drive it from the R9_in_use fixture's onLevel. */
    setLevel(v) {
      level = clamp01(num(v, 0));
      lm.color.setScalar(0.07 + 2.1 * level);
      wm.opacity = 0.5 * level; sm.opacity = level;
      wash.visible = star.visible = level > 0.01;
      if (streak) { stm.opacity = 0.5 * level; streak.visible = level > 0.01; }
    },
    setOn(v) { api.setLevel(v ? 1 : 0); },
    setState(s) { api.setLevel(s && s !== 'off' ? 1 : 0); },
    get level() { return level; }, get on() { return level > 0.01; },
    lens,
  };
  api.setLevel(o.on || o.state === 'red' ? 1 : num(o.level, 0));
  return finish('in_use_lamp', raw, null, { api });
}
const smooth01 = (v) => { const t = clamp01(v); return t * t * (3 - 2 * t); };

function buildCallPanel(o) {
  const raw = new THREE.Group();
  const yc = wallY(o, 1.45), W = 0.36, H = 0.3;
  pf(raw, 'plastic_cream', W, H, 0.05, 0, yc, -0.025, 0, 0, 0, 0.2);
  // lamp field: 3 x 3 numbered windows; cell centres as the viewer sees them (x to the viewer's right = world −X)
  const cell = (n) => [(-1 + ((n - 1) % 3)) * 0.085 - 0.03, yc + 0.065 - Math.floor((n - 1) / 3) * 0.07];
  const face = litCached('callpanel', () => canvasTex('callpanel', 256, 208, (ctx, w, h) => {
    ctx.fillStyle = '#cfc8a8'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#2a2f2c'; ctx.font = '700 13px ' + SANS; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText('NURSE CALL', 12, 14);
    ctx.font = '400 10px ' + SANS; ctx.textAlign = 'right'; ctx.fillText('LARKSPUR 4E', w - 12, 14);
    for (let n = 1; n <= 9; n++) {
      const cx = 256 * (0.5 + ((-1 + ((n - 1) % 3)) * 0.085 - 0.03) / 0.34), cyp = 208 * (0.5 - (0.065 - Math.floor((n - 1) / 3) * 0.07) / 0.28);
      ctx.fillStyle = '#16181a'; ctx.fillRect(cx - 24, cyp - 19, 48, 38);
      ctx.fillStyle = '#3a1410'; ctx.fillRect(cx - 21, cyp - 16, 42, 32);
      ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(cx - 21, cyp - 16, 42, 8);
      ctx.fillStyle = '#8a5a50'; ctx.font = '700 22px ' + SANS; ctx.textAlign = 'center'; ctx.fillText(String(n), cx, cyp + 2);
    }
    // speaker slots + captions on the right-hand strip
    ctx.fillStyle = '#2a2f2c';
    for (let i = 0; i < 6; i++) ctx.fillRect(w - 46, 40 + i * 9, 32, 3);
    ctx.font = '700 10px ' + SANS; ctx.textAlign = 'center'; ctx.fillText('CANCEL', w - 30, h - 20);
    const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(255,255,255,0.06)'); g.addColorStop(1, 'rgba(60,50,20,0.18)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  }), 0.5);
  qd(raw, face, 0.34, 0.28, 0, yc, -0.0505, 0, PI, 0);
  cyr(raw, C.red, 0.017, 0.014, -0.125, yc - 0.068, -0.056, PI / 2, 0, 0, 10);
  cyr(raw, 'black', 0.022, 0.006, -0.125, yc - 0.068, -0.052, PI / 2, 0, 0, 10);
  rod(raw, 'plastic_cream', -0.1, yc - H / 2, -0.02, -0.1, yc - H / 2 - 0.5, -0.02, 0.008, 5);
  // lit windows (unlit, created on first use)
  const lit = new Map();
  const mk = (n) => {
    const [x, y] = cell(n);
    const g = new THREE.Group(); g.userData.dynamic = true; g.name = 'lamp' + n;
    const m = cached(own, 'callnum:' + n, () => new THREE.MeshBasicMaterial({ map: canvasTex('callnum:' + n, 64, 48, (ctx) => {
      const gr = ctx.createRadialGradient(32, 24, 2, 32, 24, 40);
      gr.addColorStop(0, '#ffb090'); gr.addColorStop(0.6, '#ff3a1c'); gr.addColorStop(1, '#a01206');
      ctx.fillStyle = gr; ctx.fillRect(0, 0, 64, 48);
      ctx.fillStyle = '#2a0500'; ctx.font = '700 34px ' + SANS; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(n), 32, 26);
    }), fog: false }));
    const q = new THREE.Mesh(gPlane(), m); q.scale.set(0.056, 0.043, 1); q.position.set(-x, y, -0.0512); q.rotation.y = PI; g.add(q);
    const w = new THREE.Mesh(gPlane(), glowMat(C2.redLamp, 0.4)); w.scale.set(0.26, 0.22, 1); w.position.set(-x, y, -0.056); w.rotation.y = PI; w.renderOrder = 3; g.add(w);
    haloS(g, haloMat(C2.redLamp, 1), 0.16, -x, y, -0.07, 5, 9);
    raw_.add(g);
    return g;
  };
  const state = new Array(10).fill(false);
  let raw_ = raw;
  const api = {
    /** n = 1..9 */
    setLamp(n, on) {
      n = Math.round(num(n, 0));
      if (n < 1 || n > 9) return;
      state[n] = !!on;
      let g = lit.get(n);
      if (!g && on) { g = mk(n); lit.set(n, g); }
      if (g) g.visible = !!on;
    },
    isLit(n) { return !!state[n]; },
    /** Everything off (the cancel button). */
    cancel() { for (let n = 1; n <= 9; n++) api.setLamp(n, false); },
    get lit() { const r = []; for (let n = 1; n <= 9; n++) if (state[n]) r.push(n); return r; },
  };
  const g = finish('call_panel', raw, null, { api });
  raw_ = g;                                     // lamps made after the merge join the finished group
  for (const n of [].concat(o.lit ?? [])) api.setLamp(n, true);
  return g;
}

function buildSwitchPanel(o) {
  const raw = new THREE.Group();
  const yc = wallY(o, 1.35), n = 6, W = 0.36;
  bx(raw, 'metal_brushed', W, 0.15, 0.008, 0, yc, -0.004);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) bolt(raw, sx * (W / 2 - 0.014), yc + sy * 0.06, -0.008, 0.005, 'chrome');
  qd(raw, textMatCached('switchlabels', [{ text: 'HALL W   HALL E   BAYS   STATION   SIDE RMS   NIGHT/DAY', size: 0.5 }], { style: 'plate', w: 512, h: 28, grime: 0.2 }, 0.5), W - 0.04, 0.02, 0, yc + 0.05, -0.0085, 0, PI, 0);
  rod(raw, 'steel', 0, yc + 0.075, -0.012, 0, ceilOf(o), -0.012, 0.011, 6);
  const mk = (day) => {
    const g = new THREE.Group();
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * 0.054, up = i === n - 1 ? day : (day ? true : i % 2 === 0);
      bx(g, 'black', 0.032, 0.058, 0.004, x, yc - 0.012, -0.009);
      bx(g, i === n - 1 ? C.red : 'white', 0.024, 0.046, 0.012, x, yc - 0.012, -0.013, up ? 0.22 : -0.22, 0, 0);
    }
    return pack(g, day ? 'day' : 'night');
  };
  const night = mk(false), dayG = mk(true);
  raw.add(night, dayG);
  const pilot = dyn(bx(raw, emis(C2.amber, 1.2), 0.012, 0.012, 0.004, W / 2 - 0.035, yc - 0.058, -0.009), 'pilot');
  pilot.castShadow = false;
  let day = false;
  const api = {
    /** true = every rocker up, pilot green (lights to day); false = the night pattern. */
    setDay(v) { day = !!v; night.visible = !day; dayG.visible = day; pilot.material = emis(day ? 0x30ff60 : C2.amber, 1.2); },
    get day() { return day; },
  };
  api.setDay(o.day);
  return finish('switch_panel', raw, null, { api });
}

/** A key on a split ring with a plastic fob; hangs from the origin (ring top) toward −Y, flat against a wall. */
function keyOnFob(p, x, y, z, fob = C.red, m = 'brass', label = true) {
  const g = new THREE.Group();
  ring(g, 'chrome', 0.011, 0.0012, 0, -0.011, 0, 0, 0, 0, 4, 10);
  bx(g, m, 0.009, 0.03, 0.002, -0.004, -0.04, -0.001, 0, 0, 0.12);
  cyr(g, m, 0.009, 0.002, -0.002, -0.026, -0.001, PI / 2, 0, 0, 8);
  bx(g, m, 0.004, 0.008, 0.002, -0.011, -0.048, -0.001, 0, 0, 0.12);
  if (fob !== null) {
    pf(g, gloss(fob, 0.4), 0.022, 0.05, 0.005, 0.008, -0.05, -0.003, 0, 0, -0.1, 0.4);
    if (label) bx(g, 'white', 0.015, 0.02, 0.001, 0.008, -0.052, -0.006, 0, 0, -0.1);
  }
  g.position.set(x, y, z);
  p.add(g);
  return g;
}

function buildKeyHook(o) {
  const raw = new THREE.Group();
  const yc = wallY(o, 1.5), names = ['STORE', 'SLUICE', 'KITCHEN', 'BED LIFT', 'ESTATES'];
  bx(raw, 'wood_desk', 0.36, 0.1, 0.014, 0, yc, -0.007);
  qd(raw, textMatCached('keyhooks', [{ text: names.join('     '), size: 0.52 }], { style: 'plate', w: 512, h: 30, grime: 0.3 }, 0.6), 0.34, 0.02, 0, yc + 0.03, -0.0145, 0, PI, 0);
  const hx = (i) => (i - 2) * 0.068;
  for (let i = 0; i < 5; i++) {
    pipe(raw, 'brass', [[hx(i), yc - 0.005, -0.014], [hx(i), yc - 0.012, -0.03], [hx(i), yc + 0.004, -0.034]], 0.0025, 5);
  }
  keyOnFob(raw, hx(0), yc - 0.011, -0.03, 0x3f5f8a, 'steel');
  keyOnFob(raw, hx(2), yc - 0.011, -0.03, 0xb8932a, 'steel');
  const lift = new THREE.Group();
  keyOnFob(lift, hx(3), yc - 0.011, -0.03, C.red, 'brass');
  const key = pack(lift, 'liftkey');
  raw.add(key);
  const api = {
    /** The bed-lift key (red fob) hangs on its hook, or is out with someone. */
    setKey(v) { key.visible = !!v; },
    get key() { return key.visible; },
  };
  api.setKey(o.key !== false);
  return finish('key_hook', raw, null, { api });
}

function buildWristbandPrinter(o) {
  const raw = new THREE.Group();
  pf(raw, 'plastic_cream', 0.17, 0.1, 0.21, 0, 0.05, 0, 0, 0, 0, 0.3);
  cyr(raw, 'plastic_dark', 0.058, 0.15, 0, 0.085, 0.035, 0, 0, PI / 2, 12);          // roll cover
  bx(raw, 'black', 0.05, 0.006, 0.012, 0, 0.04, -0.104);                               // throat
  bx(raw, C.greyDk, 0.15, 0.02, 0.006, 0, 0.075, -0.1);
  cyr(raw, C.grey, 0.011, 0.006, 0.055, 0.082, -0.07, 0, 0, 0, 8);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) cy(raw, 'rubber', 0.012, 0.006, sx * 0.065, -0.003, sz * 0.08, 6);
  pipe(raw, 'black', [[0.05, 0.03, 0.105], [0.07, 0.008, 0.16], [0.14, 0.006, 0.2]], 0.004, 5);
  const ledM = dyn(bx(raw, emis(0x30ff60, 1.3), 0.008, 0.008, 0.004, -0.055, 0.075, -0.103), 'led');
  ledM.castShadow = false;
  // the band: a strip that feeds out of the throat and curls down onto the desk
  const band = new THREE.Group();
  band.position.set(0, 0.04, -0.105); band.userData.dynamic = true; band.name = 'band';
  const strip = new THREE.Mesh(gPlane(), textMatCached('band:' + (o.text || ''), [{ text: o.text || 'WREN, CASEY   LARKSPUR 4E   BED 9', size: 0.6, bold: true }], { style: 'plate', w: 1024, h: 96, bg: '#ecece2', grime: 0.05 }, 0.7, { side: THREE.DoubleSide }));
  strip.rotation.set(-PI / 2, 0, PI / 2);
  band.add(strip);
  raw.add(band);
  const LEN = 0.24;
  let prog = num(o.printed, 0) ? 1 : 0, target = prog, clock = 0;
  const pose = () => {
    const l = Math.max(0.001, LEN * prog);
    strip.scale.set(l, 0.025, 1);
    strip.position.set(0, -0.012 * prog * prog, -l / 2);
    band.rotation.x = -0.22 * prog;
    band.visible = prog > 0.01;
  };
  const api = {
    /** A band feeds out over ~1.6 s (stepped, like a thermal printer). */
    print() { prog = 0; target = 1; clock = 0; pose(); },
    /** Someone pockets it. */
    take() { prog = target = 0; pose(); },
    get printed() { return prog >= 1; }, get printing() { return prog < target; },
    band,
  };
  const update = (dt) => {
    ledM.visible = prog >= target || (clock * 9) % 1 < 0.5;
    if (prog >= target) return;
    clock += dt;
    prog = Math.min(target, Math.floor(clock / 1.6 * 16) / 16);
    pose();
  };
  pose();
  return finish('wristband_printer', raw, null, { api, update });
}

/* ================================================================ the station */

function counterCarcass(raw, w, { doors = true } = {}) {
  // kick, carcass, public face with a timber bumper, worktop with a hardwood nosing. Public side −Z. 1.10 m high.
  bb(raw, C2.kick, w - 0.02, 0.1, 0.5, 0, 0, 0.01);
  bb(raw, C2.panel, w, 0.96, 0.56, 0, 0.1, 0);
  bx(raw, 'wood_desk', w, 0.07, 0.02, 0, 0.56, -0.288);
  bx(raw, 'steel', w, 0.14, 0.004, 0, 0.17, -0.282);
  bx(raw, gloss(C2.laminate, 0.42), w, 0.04, 0.66, 0, 1.08, -0.02);
  bx(raw, 'wood_desk', w, 0.044, 0.02, 0, 1.08, -0.352);
  if (doors) {
    const n = Math.max(1, Math.round(w / 0.55)), dw = w / n;
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + dw * (i + 0.5);
      bx(raw, C2.laminate, dw - 0.03, 0.84, 0.012, x, 0.58, 0.284);
      pipe(raw, 'chrome', [[x + dw / 2 - 0.06, 0.66, 0.29], [x + dw / 2 - 0.06, 0.66, 0.315], [x + dw / 2 - 0.06, 0.78, 0.315], [x + dw / 2 - 0.06, 0.78, 0.29]], 0.005, 5);
    }
  }
}

function buildCounter(o) {
  const raw = new THREE.Group();
  const w = clamp(num(o.w, 2), 0.3, 8);
  counterCarcass(raw, w, { doors: o.doors !== false });
  return finish('counter', raw, col(w, 0.66, 1.1), { top: 1.1 });
}

function buildDrawerUnit(o) {
  const raw = new THREE.Group();
  const w = 0.5;
  // a drawer pedestal built to sit in (or between) counter segments: every face stands a few mm proud of them
  bb(raw, C2.kick, w - 0.02, 0.1, 0.5, 0, 0, 0.0);
  bb(raw, C2.panel, w + 0.006, 0.964, 0.58, 0, 0.1, -0.012);
  bx(raw, gloss(C2.laminate, 0.42), w + 0.006, 0.044, 0.672, 0, 1.083, -0.02);
  bx(raw, 'wood_desk', w + 0.006, 0.048, 0.02, 0, 1.083, -0.358);
  bx(raw, 'black', w - 0.05, 0.8, 0.004, 0, 0.6, -0.3035);                     // shadow gap behind the fronts
  const drawers = [], st = [], labels = ['', ''];
  const tops = [0.8, 0.38];
  for (let i = 0; i < 2; i++) {
    const g = new THREE.Group();
    const d = new THREE.Group();
    // origin of a drawer = centre of its inner floor
    bx(d, 'wood_desk', 0.45, 0.37, 0.02, 0, 0.14, -0.262);                        // front
    bx(d, C.enamel, 0.4, 0.008, 0.5, 0, -0.004, 0);                               // floor
    for (const sx of [-1, 1]) bx(d, C.enamel, 0.008, 0.16, 0.5, sx * 0.2, 0.076, 0);
    bx(d, C.enamel, 0.4, 0.16, 0.008, 0, 0.076, 0.25);
    pipe(d, 'chrome', [[-0.07, 0.2, -0.272], [-0.07, 0.2, -0.3], [0.07, 0.2, -0.3], [0.07, 0.2, -0.272]], 0.006, 6);
    bx(d, 'steel', 0.11, 0.035, 0.003, 0, 0.27, -0.2735);
    bx(d, 'paper', 0.1, 0.027, 0.002, 0, 0.27, -0.2745);
    const pk = pack(d, 'drawer' + i);
    g.add(pk);
    g.position.set(0, tops[i] - 0.14, -0.04);
    g.userData.dynamic = true; g.name = 'drawerSlide' + i;
    raw.add(g);
    drawers.push(g);
    st.push({ cur: 0, target: 0 });
  }
  const items = [[], []];
  const SLOTS = [[-0.11, 0.1], [0.1, 0.12], [-0.08, -0.1], [0.11, -0.08], [0, 0.0], [0.02, 0.19]];
  const place = (i) => drawers[i].position.z = -0.04 - 0.36 * st[i].cur;
  const api = {
    /** i: 0 = top (biscuits), 1 = bottom (belongings). v: 0 shut .. 1 pulled right out. */
    setOpen(i, v, instant = false) {
      if (i !== 0 && i !== 1) return;
      st[i].target = clamp01(num(v === true ? 1 : v === false ? 0 : v, 0));
      if (instant) { st[i].cur = st[i].target; place(i); }
    },
    isOpen(i) { return !!st[i] && st[i].target > 0.5; },
    /** Fill a drawer with small props by type name ('teeth_cup', 'medal', 'slipper', 'glasses_chain', 'biscuits', …). */
    setItems(i, list) {
      if (i !== 0 && i !== 1) return;
      for (const g of items[i]) drawers[i].remove(g);
      items[i] = [];
      (Array.isArray(list) ? list : []).forEach((t, k) => {
        const g = makeProp2(typeof t === 'string' ? t : t.type, typeof t === 'string' ? {} : (t.opts || {}));
        const s = SLOTS[k % SLOTS.length];
        g.position.set(s[0], 0.002, s[1]); g.rotation.y = (k * 2.4) % TAU;
        g.userData.dynamic = true;
        drawers[i].add(g); items[i].push(g);
      });
    },
    items(i) { return items[i] ? items[i].slice() : []; },
    /** The sliding groups: add your own children (local origin = centre of the drawer floor, 0.40 x 0.50 m inside). */
    drawers,
  };
  const update = (dt) => { for (let i = 0; i < 2; i++) if (ease(st[i], dt, 7)) place(i); };
  const g = finish('drawer_unit', raw, col(w, 0.66, 1.1), { api, update, top: 1.105 });
  if (Array.isArray(o.open)) o.open.forEach((v, i) => api.setOpen(i, v, true));
  if (Array.isArray(o.items)) o.items.forEach((l, i) => api.setItems(i, l));
  return g;
}

function buildDrugFridge(o) {
  const raw = new THREE.Group();
  const W = 0.6, D = 0.56, H = 0.85, body = gloss(C2.fridge, 0.35);
  bb(raw, C2.kick, W - 0.04, 0.07, D - 0.06, 0, 0, 0.02);
  // carcass as five slabs, so the cabinet is really hollow behind the glass
  bx(raw, body, W, 0.03, D, 0, 0.085, 0); bx(raw, body, W, 0.05, D, 0, H - 0.025, 0);
  for (const sx of [-1, 1]) bx(raw, body, 0.03, H - 0.07, D, sx * (W / 2 - 0.015), 0.07 + (H - 0.07) / 2, 0);
  bx(raw, body, W, H - 0.07, 0.03, 0, 0.07 + (H - 0.07) / 2, D / 2 - 0.015);
  // the lit interior: an unlit liner and a strip lamp, two wire shelves, cartons
  const liner = emis(0x9fb9c0, 0.55);
  bx(raw, liner, W - 0.062, H - 0.16, 0.004, 0, 0.455, D / 2 - 0.032);
  for (const sx of [-1, 1]) bx(raw, liner, 0.004, H - 0.16, D - 0.07, sx * (W / 2 - 0.032), 0.455, 0);
  bx(raw, emis(0xdff4ff, 1.5), W - 0.14, 0.012, 0.03, 0, H - 0.062, -D / 2 + 0.09);
  for (const y of [0.36, 0.58]) {
    bx(raw, 'steel', W - 0.07, 0.006, 0.008, 0, y, -D / 2 + 0.06);
    bx(raw, 'steel', W - 0.07, 0.004, D - 0.1, 0, y - 0.003, 0);
  }
  const rng = makeRng(o.seed ?? 4);
  for (let i = 0; i < 5; i++) {
    const cw = 0.06 + rng() * 0.05, ch = 0.05 + rng() * 0.07;
    bx(raw, i % 2 ? 'white' : 0x9fb4c8, cw, ch, 0.1, -0.2 + i * 0.095, 0.363 + ch / 2, 0.04 + rng() * 0.05, 0, (rng() - 0.5) * 0.3, 0);
  }
  bx(raw, C2.blueTray, 0.24, 0.03, 0.16, 0.12, 0.115, 0);
  bx(raw, 'white', 0.14, 0.09, 0.12, -0.16, 0.145, 0.02);
  // vials: one geometry per material, shown with a draw range → setCount costs nothing
  const MAX = 21, per = 7, glassParts = [], capParts = [];
  for (let i = 0; i < MAX; i++) {
    const r = Math.floor(i / per), c = i % per, x = -0.21 + c * 0.07 + (r % 2) * 0.012, z = -D / 2 + 0.085 + r * 0.045;
    glassParts.push([gCyl(7), trs(x, 0.583 + 0.021, z, 0.011, 0.042, 0.011)]);
    capParts.push([gCyl(7), trs(x, 0.583 + 0.047, z, 0.0095, 0.012, 0.0095)]);
  }
  const vg = mergeGeo(glassParts), vc = mergeGeo(capParts);
  const vials = dyn(new THREE.Mesh(vg.geometry, emis(0xc8d8c0, 0.62)), 'vials'), caps = dyn(new THREE.Mesh(vc.geometry, glossMat(0xd0661c, 0.4)), 'caps');
  raw.add(vials, caps);
  // door: hinged at −X (the viewer's right), swings out toward −Z
  const dg = new THREE.Group();
  dg.position.set(-W / 2 + 0.01, 0, -D / 2 - 0.002); dg.userData.dynamic = true; dg.name = 'door';
  const dr = new THREE.Group(), dw = W - 0.02, x0 = dw / 2;
  for (const sy of [0.1, H - 0.05]) bx(dr, body, dw, 0.06, 0.03, x0, sy + (sy < 0.2 ? 0 : -0.01), -0.015);
  for (const sx of [0.03, dw - 0.03]) bx(dr, body, 0.06, H - 0.1, 0.03, sx, 0.07 + (H - 0.1) / 2, -0.015);
  pipe(dr, 'chrome', [[dw - 0.035, 0.3, -0.03], [dw - 0.035, 0.3, -0.06], [dw - 0.035, 0.62, -0.06], [dw - 0.035, 0.62, -0.03]], 0.008, 6);
  cyr(dr, 'chrome', 0.009, 0.006, dw - 0.03, 0.72, -0.031, PI / 2, 0, 0, 8);
  dg.add(pack(dr, 'doorframe'));
  const pane = new THREE.Mesh(gBox(), glassMat());
  pane.scale.set(dw - 0.1, H - 0.2, 0.006); pane.position.set(x0, 0.07 + (H - 0.1) / 2 + 0.005, -0.015); pane.castShadow = false;
  dg.add(pane);
  raw.add(dg);
  // thermometer read-out on the fascia
  qd(raw, cached(own, 'fridge:lcd', () => new THREE.MeshBasicMaterial({ map: canvasTex('fridge:lcd', 64, 32, (ctx) => drawDisplay(ctx, 64, 32, ['4.1\u00b0C'], { scan: false, pad: 0.1 })) })), 0.07, 0.03, 0.2, H - 0.025, -D / 2 - 0.001, 0, PI, 0);
  const halo_ = glow(raw, glowMat(0xbfe6ff, 0.1), 1.1, 1.2, 0, 0.45, -D / 2 - 0.04, 0, PI, 0);
  const st = { cur: 0, target: 0 };
  let count = 0;
  const api = {
    /** 0 shut .. 1 swung open about 100 degrees. */
    setOpen(v, instant = false) { st.target = clamp01(num(v === true ? 1 : v === false ? 0 : v, 0)); if (instant) { st.cur = st.target; dg.rotation.y = st.cur * 1.75; } },
    /** How many insulin vials stand on the top shelf (0..21). */
    setCount(n) {
      count = clamp(Math.round(num(n, 0)), 0, MAX);
      vials.geometry.setDrawRange(0, vg.counts[0] * count); caps.geometry.setDrawRange(0, vc.counts[0] * count);
      vials.visible = caps.visible = count > 0;
    },
    get count() { return count; }, get open() { return st.target; },
    door: dg,
  };
  const update = (dt) => { if (ease(st, dt, 5)) dg.rotation.y = st.cur * 1.75; };
  api.setCount(num(o.count, 12));
  api.setOpen(o.open ?? 0, true);
  halo_.name = 'fridgeglow';
  return finish('drug_fridge', raw, col(W, D, H), { api, update, top: H });
}

/* ============================================================ lift, PA, cards */

function buildLiftIndicator(o) {
  const raw = new THREE.Group();
  const yc = wallY(o, 2.32), FL = ['4', '3', '2', '1', 'G', 'B'];
  bx(raw, 'metal_brushed', 0.56, 0.12, 0.014, 0, yc, -0.007);
  bx(raw, 'black', 0.5, 0.08, 0.004, 0, yc, -0.015);
  for (const sx of [-1, 1]) bolt(raw, sx * 0.265, yc, -0.014, 0.005, 'chrome');
  const live = liveCanvas(384, 64, 2);
  const face = dyn(qd(raw, new THREE.MeshBasicMaterial({ map: live.texture }), 0.48, 0.07, 0, yc, -0.0175, 0, PI, 0), 'face');
  const hq = glow(raw, glowMat(C2.amber, 0.28), 0.22, 0.22, 0, yc, -0.03, 0, PI, 0);
  let floor = null, dir = 0;
  const draw = () => {
    const { ctx, w, h } = live;
    ctx.fillStyle = '#060707'; ctx.fillRect(0, 0, w, h);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = '700 34px ' + SANS;
    FL.forEach((f, i) => {
      const x = 44 + i * 52, on = f === floor;
      ctx.fillStyle = on ? '#3a1c02' : '#111312'; ctx.beginPath(); ctx.arc(x, h / 2, 23, 0, TAU); ctx.fill();
      ctx.shadowColor = '#ffa028'; ctx.shadowBlur = on ? 14 : 0;
      ctx.fillStyle = on ? '#ffc060' : '#3a3428'; ctx.fillText(f, x, h / 2 + 2);
      ctx.shadowBlur = 0;
    });
    const ax = w - 26;
    ctx.fillStyle = dir > 0 ? '#ffc060' : '#2a261e'; ctx.beginPath(); ctx.moveTo(ax, 8); ctx.lineTo(ax + 12, 26); ctx.lineTo(ax - 12, 26); ctx.fill();
    ctx.fillStyle = dir < 0 ? '#ffc060' : '#2a261e'; ctx.beginPath(); ctx.moveTo(ax, 56); ctx.lineTo(ax + 12, 38); ctx.lineTo(ax - 12, 38); ctx.fill();
    live.texture.needsUpdate = true;
    const i = FL.indexOf(floor);
    hq.visible = i >= 0;
    if (i >= 0) hq.position.x = -(-0.24 + (44 + i * 52) / w * 0.48);     // the face is turned to −Z, so +u runs toward −X
  };
  const api = {
    /** '4' | '3' | '2' | '1' | 'G' | 'B' | null (dead). Optional direction: 1 up, −1 down, 0 none. */
    setFloor(label, direction = 0) { const s = label === null || label === undefined ? null : String(label).toUpperCase(); floor = FL.includes(s) ? s : null; dir = Math.sign(num(direction, 0)); draw(); },
    get floor() { return floor; },
    face,
  };
  api.setFloor(o.floor === undefined ? '4' : o.floor, o.dir);
  return finish('lift_indicator', raw, null, { api });
}

function buildKeySwitch(o) {
  const raw = new THREE.Group();
  const yc = wallY(o, 1.2);
  bx(raw, 'metal_brushed', 0.09, 0.14, 0.006, 0, yc, -0.003);
  for (const sy of [-1, 1]) bolt(raw, 0, yc + sy * 0.058, -0.006, 0.004, 'chrome');
  qd(raw, textMatCached('keyswitch', [{ text: 'BED LIFT', size: 0.3, bold: true }, { text: '', size: 0.36 }, { text: 'OFF     ON', size: 0.2 }], { style: 'plate', w: 96, h: 96, grime: 0.2, bg: '#a9aaa0' }, 0.5), 0.07, 0.07, 0, yc + 0.012, -0.0065, 0, PI, 0);
  cyr(raw, 'chrome', 0.016, 0.014, 0, yc - 0.005, -0.012, PI / 2, 0, 0, 12);
  const lamp = dyn(bx(raw, gloss(0x3a2e2a, 0.3), 0.007, 0.007, 0.003, 0, yc - 0.05, -0.007), 'led');
  lamp.castShadow = false;
  const led = ledApi(lamp, null, 'off');
  // the barrel turns with the key in it
  const bg = new THREE.Group();
  bg.position.set(0, yc - 0.005, -0.019); bg.userData.dynamic = true; bg.name = 'barrel';
  const b = new THREE.Group();
  cyr(b, 'brass', 0.009, 0.004, 0, 0, 0, PI / 2, 0, 0, 10);
  bx(b, 'black', 0.002, 0.011, 0.002, 0, 0, -0.002);
  bg.add(pack(b, 'slot'));
  const kg = new THREE.Group();
  bx(kg, 'brass', 0.002, 0.008, 0.016, 0, 0, -0.009);
  cyr(kg, 'brass', 0.009, 0.002, 0, 0, -0.024, 0, 0, PI / 2, 10);
  const key = pack(kg, 'key');
  bg.add(key);
  // the fob hangs from the bow whatever way the key is turned
  const fg = new THREE.Group();
  ring(fg, 'chrome', 0.007, 0.0008, 0, -0.008, -0.028, 0, PI / 2, 0, 4, 8);
  pf(fg, gloss(C.red, 0.4), 0.004, 0.04, 0.018, 0, -0.036, -0.03, 0.2, 0, 0, 0.4);
  const fob = pack(fg, 'fob');
  fob.position.set(0, yc - 0.005, -0.019);
  raw.add(fob);
  raw.add(bg);
  let on = false;
  const api = {
    /** Key in the barrel or not. */
    setKey(v) { key.visible = fob.visible = !!v; if (!v) api.setOn(false); },
    /** Turn it (needs the key): LED green, barrel a quarter turn. */
    setOn(v) { on = !!v && key.visible; bg.rotation.z = on ? -PI / 2 : 0; led.set(on ? 'green' : (key.visible ? 'red' : 'off')); },
    get on() { return on; }, get key() { return key.visible; },
  };
  api.setKey(!!o.key); api.setOn(!!o.on);
  return finish('key_switch', raw, null, { api });
}

/** A telephone-style handset lying along X, mouth-piece at −X; origin at its middle underside. */
function handsetAt(p, m = 'black') {
  const g = new THREE.Group();
  pf(g, m, 0.17, 0.026, 0.036, 0, 0.03, 0, 0, 0, 0, 0.35);
  pf(g, m, 0.05, 0.036, 0.048, -0.075, 0.018, 0, 0, 0, 0, 0.5);
  pf(g, m, 0.05, 0.036, 0.048, 0.075, 0.018, 0, 0, 0, 0, 0.5);
  p.add(g);
  return g;
}

function buildPaHandset(o) {
  const raw = new THREE.Group();
  const yc = wallY(o, 1.4);
  pf(raw, C.grey, 0.13, 0.25, 0.06, 0, yc, -0.03, 0, 0, 0, 0.2);
  qd(raw, textMatCached('pa:label', [{ text: 'PORTERS', size: 0.34, bold: true }, { text: 'PAGING \u2014 PRESS TO TALK', size: 0.2 }], { style: 'sign_dark', w: 128, h: 48, grime: 0.4, border: false }, 0.6), 0.1, 0.038, 0, yc + 0.095, -0.0605, 0, PI, 0);
  cyr(raw, C.red, 0.013, 0.012, 0.035, yc - 0.09, -0.064, PI / 2, 0, 0, 10);
  for (let i = 0; i < 4; i++) bx(raw, 'black', 0.04, 0.004, 0.002, -0.025, yc - 0.075 - i * 0.01, -0.0605);
  for (const sy of [-1, 1]) bx(raw, C.greyDk, 0.06, 0.02, 0.03, 0, yc + 0.015 + sy * 0.055, -0.07);     // cradle horns
  const hs = new THREE.Group();
  const h = handsetAt(hs, 'black');
  h.rotation.set(0, PI, PI / 2); h.position.set(0, 0, -0.012);
  const handset = pack(hs, 'handset');
  handset.position.set(0, yc + 0.015, -0.075);
  raw.add(handset);
  // coiled cord: a few sagging turns from the box to the handset
  const cord = new THREE.Group(), pts = [];
  for (let i = 0; i <= 14; i++) { const t = i / 14; pts.push([0.045 + Math.sin(t * PI) * 0.05 + Math.sin(i * 2.4) * 0.006, yc - 0.12 - Math.sin(t * PI) * 0.26, -0.05 - t * 0.02 + Math.cos(i * 2.4) * 0.006]); }
  pipe(cord, 'black', pts, 0.004, 5);
  const cordP = pack(cord, 'cord');
  raw.add(cordP);
  const api = {
    /** false = someone is holding the handset (it and its cord leave the box). */
    setHandset(v) { handset.visible = cordP.visible = !!v; },
    setLifted(v) { api.setHandset(!v); },
    get handset() { return handset.visible; },
  };
  api.setHandset(o.lifted ? false : o.handset !== false);
  return finish('pa_handset', raw, null, { api });
}

function hazardTape() {
  return litCached('hazard', () => canvasTex('hazard', 128, 16, (ctx, W, H) => {
    ctx.fillStyle = '#c9a41c'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#131313';
    for (let x = -H; x < W + H; x += 16) { ctx.beginPath(); ctx.moveTo(x, H); ctx.lineTo(x + 8, H); ctx.lineTo(x + 8 + H, 0); ctx.lineTo(x + H, 0); ctx.fill(); }
    ctx.fillStyle = 'rgba(60,50,20,0.18)'; ctx.fillRect(0, 0, W, H);
  }, { repeat: true }), 0.6, { side: THREE.DoubleSide });
}

function buildLiftDoorsDead(o) {
  const raw = new THREE.Group();
  const w = num(o.w, 1.1), h = 2.1;
  // architrave, two dead leaves with a black seam, sill
  for (const sx of [-1, 1]) bb(raw, 'metal_brushed', 0.1, h + 0.1, 0.05, sx * (w / 2 + 0.05), 0, -0.025);
  bx(raw, 'metal_brushed', w + 0.2, 0.1, 0.05, 0, h + 0.05, -0.025);
  for (const sx of [-1, 1]) bb(raw, 'steel', w / 2 - 0.004, h, 0.012, sx * w / 4, 0, -0.012);
  bb(raw, 'black', 0.01, h, 0.008, 0, 0, -0.01);
  bb(raw, 'metal_brushed', w, 0.012, 0.06, 0, 0, -0.03);
  for (const sx of [-1, 1]) bb(raw, 'steel', 0.05, 0.3, 0.004, sx * w / 4, 0.02, -0.019);     // scuff plates
  // dead floor window and call plate
  bx(raw, 'black', 0.3, 0.07, 0.006, 0, h + 0.05, -0.052);
  bx(raw, 'metal_brushed', 0.09, 0.2, 0.008, w / 2 + 0.22, 1.1, -0.004);
  cyr(raw, C.greyDk, 0.016, 0.008, w / 2 + 0.22, 1.13, -0.01, PI / 2, 0, 0, 10);
  cyr(raw, C.greyDk, 0.016, 0.008, w / 2 + 0.22, 1.07, -0.01, PI / 2, 0, 0, 10);
  // hazard tape in an X, a third strip sagging, and the notice
  const tm = hazardTape();
  const tape = (x0, y0, x1, y1, z) => {
    const len = Math.hypot(x1 - x0, y1 - y0);
    const g = cached(geos, 'tape' + Math.round(len * 100), () => { const pg = new THREE.PlaneGeometry(1, 1); const uv = pg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * len / 0.4); return pg; });
    const m = add(raw, g, tm, false);
    m.scale.set(len, 0.05, 1); m.position.set((x0 + x1) / 2, (y0 + y1) / 2, z); m.rotation.set(0, PI, -Math.atan2(y1 - y0, x1 - x0));
  };
  tape(-w / 2 - 0.08, 0.5, w / 2 + 0.08, 1.75, -0.03);
  tape(-w / 2 - 0.08, 1.8, w / 2 + 0.08, 0.6, -0.034);
  tape(-w / 2 - 0.08, 1.1, w / 2 + 0.08, 1.04, -0.038);
  const nm = textMatCached('ooo:' + (o.text || ''), o.lines ?? [{ text: 'OUT OF', size: 0.17, bold: true, align: 'center', font: 'sans' }, { text: 'ORDER', size: 0.17, bold: true, align: 'center', font: 'sans' }, { rule: true },
    { text: o.text || 'Since March.', size: 0.07, align: 'center' }, { text: 'USE STAIR A', size: 0.085, bold: true, align: 'center', font: 'sans' }, { text: 'Estates ref. 4471', size: 0.05, align: 'center' }], { style: 'paper', w: 256, h: 362, grime: 0.6, seed: 31 }, 0.85);
  qd(raw, nm, 0.21, 0.297, -0.13, 1.42, -0.042, 0, PI, 0.04);
  for (const [sx, sy] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) qd(raw, 0xb9ae86, 0.04, 0.018, -0.13 + sx * 0.095, 1.42 + sy * 0.14, -0.0425, 0, PI, sx * sy * 0.7);
  return finish('lift_doors_dead', raw, null);
}

function buildCardHolder(o) {
  const raw = new THREE.Group();
  const yc = wallY(o, 1.2), w = num(o.w, 0.125), h = num(o.h, 0.08);
  bx(raw, 'steel', w + 0.012, h + 0.012, 0.004, 0, yc, -0.002);
  for (const s of [-1, 1]) { bx(raw, 'steel', w + 0.012, 0.007, 0.007, 0, yc + s * (h / 2 + 0.003), -0.0045); }
  bx(raw, 'steel', 0.007, h + 0.012, 0.007, -(w / 2 + 0.003), yc, -0.0045);
  const live = liveCanvas(160, 104, 2);
  const card = dyn(qd(raw, litTex(live.texture, 0.85), w, h, 0, yc, -0.0045, 0, PI, 0), 'card');
  let text = null;
  const api = {
    /** Typed card. ' — ' or '\n' break lines. null = bare holder; '' = a blank card. */
    setText(t) {
      text = t === undefined ? null : t;
      card.visible = text !== null;
      if (text === null) return;
      const { ctx, w: W, h: H } = live;
      const ls = String(text).split(/\s*\u2014\s*|\n/).filter((s) => s.length);
      ctx.fillStyle = '#e4dfc8'; ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = 'rgba(160,40,30,0.5)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(0, 16); ctx.lineTo(W, 16); ctx.stroke();
      if (ls.length) {
        let size = Math.min(30, (H - 30) / (ls.length * 1.25));
        ctx.font = '700 100px ' + MONO;
        let widest = 1; for (const l of ls) widest = Math.max(widest, ctx.measureText(l).width / 100);
        size = Math.min(size, (W - 16) / widest);
        ctx.font = '700 ' + size.toFixed(1) + 'px ' + MONO; ctx.fillStyle = '#1b1c22'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        const top = 20 + (H - 24 - ls.length * size * 1.25) / 2;
        ls.forEach((l, i) => ctx.fillText(l, 8, top + size * 1.25 * (i + 0.5)));
      }
      ctx.fillStyle = 'rgba(90,70,30,0.12)'; ctx.fillRect(0, 0, W, H);
      live.texture.needsUpdate = true;
    },
    get text() { return text; },
    card,
  };
  api.setText(o.text === undefined ? '' : o.text);
  return finish('card_holder', raw, null, { api });
}

/* ========================================================= trays, cups, sweets */

/** A syringe lying along X, needle toward −X; origin under its middle. s = scale. */
function syringeAt(p, x = 0, y = 0, z = 0, ry = 0, s = 1, o = {}) {
  const g = new THREE.Group();
  const clear = clearMat('syringe', 0xcfe0dc, 0.55);
  cyr(g, clear, 0.007, 0.07, 0, 0.008, 0, 0, 0, PI / 2, 8);
  if (o.fluid !== false) cyr(g, emis(0xbfd6c4, 0.5), 0.0055, 0.04, -0.012, 0.008, 0, 0, 0, PI / 2, 6);
  cyr(g, 'white', 0.0115, 0.002, 0.035, 0.008, 0, 0, 0, PI / 2, 8);                      // finger flange
  cyr(g, 'white', 0.003, 0.05, 0.058, 0.008, 0, 0, 0, PI / 2, 5);                        // plunger rod
  cyr(g, 'white', 0.0085, 0.002, 0.084, 0.008, 0, 0, 0, PI / 2, 8);
  cyr(g, gloss(0x3a7a52, 0.4), 0.0038, 0.014, -0.042, 0.008, 0, 0, 0, PI / 2, 6);        // hub
  if (o.cap) cyr(g, gloss(0xd0661c, 0.4), 0.0034, 0.04, -0.068, 0.008, 0, 0, 0, PI / 2, 6);
  else cyr(g, 'chrome', 0.0008, 0.038, -0.067, 0.008, 0, 0, 0, PI / 2, 4);
  g.position.set(x, y, z); g.rotation.y = ry; g.scale.setScalar(s);
  p.add(g);
  return g;
}

function buildSyringe(o) {
  const raw = new THREE.Group();
  syringeAt(raw, 0, 0, 0, 0, num(o.scale, 1), { cap: !!o.cap, fluid: o.empty ? false : true });
  return finish('syringe', raw, null);
}

/** A disposable pulp kidney dish (open bowl), concave side toward −Z. */
const gKidneyDish = () => cached(geos, 'kidneydish', () => {
  const rim = kidney(0.2, 0.1, 22), floor = insetPts(rim, 0.02);
  const outer = loft([{ pts: scalePts(floor, 0.96), y: 0 }, { pts: rim, y: 0.03 }], { capFirst: true });
  const inner = loft([{ pts: insetPts(rim, 0.006), y: 0.03 }, { pts: insetPts(floor, 0.004), y: 0.006 }], { capLast: true });
  return mergeGeo([[outer, null], [inner, null]]).geometry;
});

function buildBlueTray(o) {
  const raw = new THREE.Group();
  const blue = gloss(num(o.color, C2.blueTray), 0.35);
  // shallow moulded procedure tray: floor, flared walls, rolled lip
  const W = 0.32, D = 0.22;
  const g = cached(geos, 'bluetray', () => {
    const top = rrect(W, D, 0.03, 4), bot = rrect(W - 0.03, D - 0.03, 0.025, 4);
    const outer = loft([{ pts: bot, y: 0 }, { pts: top, y: 0.035 }, { pts: scalePts(top, 1.03), y: 0.037 }], { capFirst: true });
    const inner = loft([{ pts: scalePts(top, 1.03), y: 0.037 }, { pts: insetPts(top, 0.004), y: 0.035 }, { pts: insetPts(bot, 0.003), y: 0.004 }], { capLast: true });
    return mergeGeo([[outer, null], [inner, null]]).geometry;
  });
  add(raw, g, blue);
  const dish = add(raw, gKidneyDish(), cached(own, 'pulpdish', () => { const m = glossMat(0xb4b09c, 0.9).clone(); m.side = THREE.DoubleSide; return m; }));
  dish.position.set(-0.03, 0.005, 0.03); dish.rotation.y = 0.25;
  if (o.syringe !== false) syringeAt(raw, -0.03, 0.012, 0.035, 0.32, 1.25);
  // an ampoule, a swab packet, a strip of tape
  cy(raw, emis(0xc8d8c0, 0.62), 0.011, 0.042, 0.1, 0.005, -0.05, 7);
  cy(raw, gloss(0xd0661c, 0.4), 0.0095, 0.012, 0.1, 0.047, -0.05, 7);
  bx(raw, 'white', 0.05, 0.004, 0.05, 0.09, 0.007, 0.05, 0, 0.3, 0);
  bx(raw, 0x9fb4c8, 0.03, 0.005, 0.03, 0.09, 0.008, 0.05, 0, 0.3, 0);
  ring(raw, 'white', 0.016, 0.006, -0.11, 0.012, -0.06, PI / 2, 0, 0, 4, 10);
  if (o.cup) lidCup(raw, 0.02, 0.005, -0.055, o.cup === 'white' ? 'white' : 'black');
  return finish('blue_tray', raw, null);
}

/** A lidded medicine beaker standing on (x, y, z). */
function lidCup(p, x, y, z, lid = 'white') {
  const lidM = gloss(lid === 'black' ? C2.lidBlack : C2.lidWhite, 0.5);
  cy(p, gloss(0xdcdad0, 0.5), 0.0235, 0.07, x, y, z, 10, 1.3);
  cy(p, lidM, 0.033, 0.009, x, y + 0.068, z, 12, 0.97);
  cy(p, lidM, 0.024, 0.006, x, y + 0.076, z, 10, 0.8);
  bx(p, lidM, 0.012, 0.004, 0.008, x, y + 0.082, z - 0.016);
}

function buildCupLidded(o) {
  const raw = new THREE.Group();
  const lid = o.lid === 'black' || o.black ? 'black' : 'white';
  lidCup(raw, 0, 0, 0, lid);
  if (o.label !== false) bx(raw, lid === 'black' ? 'white' : 'paper', 0.022, 0.016, 0.001, 0, 0.04, -0.0285);
  return finish('cup_lidded', raw, null, { lid });
}

function buildTrayCups(o) {
  const raw = new THREE.Group();
  // a cream carrier with a 3 x 2 grid of wells
  pf(raw, 'plastic_cream', 0.3, 0.022, 0.21, 0, 0.011, 0, 0, 0, 0, 0.25);
  pf(raw, 'plastic_cream', 0.31, 0.008, 0.22, 0, 0.022, 0, 0, 0, 0, 0.25);
  const n = clamp(Math.round(num(o.count, 6)), 0, 6), blackAt = o.black === false ? -1 : num(o.black, 4);
  const cups = [];
  for (let i = 0; i < 6; i++) {
    const x = (i % 3 - 1) * 0.092, z = (Math.floor(i / 3) - 0.5) * 0.092;
    cy(raw, C.greyDk, 0.031, 0.004, x, 0.0245, z, 10);
    const g = new THREE.Group();
    lidCup(g, x, 0.024, z, i === blackAt ? 'black' : 'white');
    const pk = pack(g, 'cup' + i);
    pk.visible = i < n;
    raw.add(pk);
    cups.push(pk);
  }
  const api = {
    /** Show the first n cups (0..6). */
    setCount(v) { const k = clamp(Math.round(num(v, 0)), 0, 6); cups.forEach((c, i) => { c.visible = i < k && !(c.userData.taken); }); },
    /** Take / put back one cup by index (0..5). */
    setCup(i, v) { if (cups[i]) { cups[i].userData.taken = !v; cups[i].visible = !!v; } },
    /** The one with the black lid. */
    setBlack(v) { if (blackAt >= 0) api.setCup(blackAt, v); },
    get blackIndex() { return blackAt; },
    cups,
  };
  return finish('tray_cups', raw, null, { api });
}

function buildMint(o) {
  const raw = new THREE.Group();
  const film = clearMat('cello', 0xe8f0ec, 0.38);
  const twist = (sx) => {
    const m = add(raw, gCyl(6, 0.12, true), film, false);
    m.scale.set(0.012, 0.022, 0.012); m.position.set(sx * 0.024, 0.009, 0); m.rotation.z = sx * PI / 2;
  };
  if (o.wrapper) {
    // just the wrapper, flattened and curling: someone has had the sweet
    const m = add(raw, gPlane(), film, false);
    m.scale.set(0.05, 0.036, 1); m.rotation.set(-PI / 2 + 0.12, 0, 0.4); m.position.y = 0.003;
    twist(-1); twist(1);
    raw.children[raw.children.length - 1].position.y = 0.006; raw.children[raw.children.length - 2].position.y = 0.006;
    return finish('mint', raw, null, { wrapper: true });
  }
  const sweet = o.humbug
    ? litCached('humbug', () => canvasTex('humbug', 32, 32, (ctx) => { ctx.fillStyle = '#2a1a12'; ctx.fillRect(0, 0, 32, 32); ctx.fillStyle = '#e4dcc4'; for (let x = -32; x < 64; x += 10) { ctx.beginPath(); ctx.moveTo(x, 32); ctx.lineTo(x + 5, 32); ctx.lineTo(x + 21, 0); ctx.lineTo(x + 16, 0); ctx.fill(); } }), 0.3)
    : gloss(0xe8e8de, 0.3);
  if (o.humbug) pf(raw, sweet, 0.026, 0.017, 0.02, 0, 0.0095, 0, 0, 0, 0, 0.8, 8, 5);
  else sp(raw, sweet, 0.0115, 0.008, 0.0115, 0, 0.0095, 0, 9, 6);
  if (o.unwrapped !== true) {
    sp(raw, film, 0.0145, 0.0105, 0.0145, 0, 0.0095, 0, 8, 5);
    twist(-1); twist(1);
  }
  return finish('mint', raw, null);
}

function buildTeethCup(o) {
  const raw = new THREE.Group();
  const glass = clearMat('tumbler', 0xcfe2dc, 0.32);
  const cup = add(raw, gCyl(12, 0.82, true), glass, false);
  cup.scale.set(0.036, 0.1, 0.036); cup.position.y = 0.05; cup.rotation.x = PI;        // wide end up
  cy(raw, glass, 0.03, 0.004, 0, 0, 0, 12);
  cy(raw, clearMat('cupwater', 0x9fc0c4, 0.4), 0.031, 0.062, 0, 0.004, 0, 12, 1.1);
  // dentures: two pink plates, each with a horseshoe of teeth
  const pink = gloss(0xc47a84, 0.4), tooth = gloss(0xe6e2cc, 0.3);
  for (const up of [0, 1]) {
    const y = 0.02 + up * 0.02, tilt = up ? -0.25 : 0.2;
    const g = new THREE.Group();
    const arc = add(g, gTorus(0.22, 5, 10, PI), pink); arc.scale.set(0.021, 0.021, 0.014); arc.rotation.x = PI / 2;
    for (let i = 0; i <= 8; i++) { const a = i / 8 * PI; bx(g, tooth, 0.0058, 0.008, 0.004, Math.cos(a) * 0.022, up ? -0.006 : 0.006, -Math.sin(a) * 0.022, 0, a + PI / 2, 0); }
    g.position.set(0.002, y, 0.006); g.rotation.set(tilt, 0.5 + up * 0.5, up ? 0.1 : 0);
    raw.add(g);
  }
  return finish('teeth_cup', raw, null);
}

/** A fine chain lying in loose loops on a surface around (0, 0, 0). */
function chainLoops(p, m, R, seed = 1, y = 0.0015, r = 0.0009) {
  const rng = makeRng(seed), pts = [];
  const n = 44;
  for (let i = 0; i <= n; i++) {
    const a = i / n * TAU * 1.7 + rng() * 0.05, rr = R * (0.6 + 0.4 * Math.sin(i * 0.37 + seed) ** 2);
    pts.push([Math.cos(a) * rr * 1.2, y, Math.sin(a) * rr]);
  }
  pipe(p, m, pts, r, 4);
}

function buildMedal(o) {
  const raw = new THREE.Group();
  cy(raw, 'brass', 0.0125, 0.002, 0.012, 0, 0.005, 14);
  cy(raw, 'brass', 0.0105, 0.0012, 0.012, 0.002, 0.005, 12);
  bx(raw, 'brass', 0.004, 0.0015, 0.007, 0.012, 0.001, -0.009);
  ring(raw, 'steel', 0.003, 0.0006, 0.012, 0.0012, -0.012, PI / 2, 0, 0, 4, 8);
  chainLoops(raw, 'steel', 0.032, 7);
  return finish('medal', raw, null);
}

function buildSlipper(o) {
  const raw = new THREE.Group();
  const pink = num(o.color, C2.pinkSlipper), side = o.side === 'left' ? -1 : 1;
  const g = new THREE.Group();
  pf(g, 0x5a4a44, 0.085, 0.012, 0.24, 0, 0.006, 0, 0, 0, 0, 0.6, 10, 4);                   // sole
  pf(g, pink, 0.082, 0.014, 0.235, 0, 0.018, 0, 0, 0, 0, 0.6, 10, 4);                      // footbed
  const toe = add(g, gSph(10, 6), pink); toe.scale.set(0.046, 0.034, 0.075); toe.position.set(0, 0.024, -0.05);
  const fluff = add(g, gTorus(0.3, 5, 10, PI), 0xe4c2c8); fluff.scale.set(0.034, 0.03, 0.03); fluff.position.set(0, 0.03, 0.008); fluff.rotation.set(-0.35, 0, 0);
  sp(g, 0xe4c2c8, 0.012, 0.01, 0.012, 0, 0.056, -0.05, 6, 5);                              // pom-pom
  g.rotation.y = side * 0.12 + num(o.turn, 0);
  if (o.fallen) { g.rotation.z = 1.35; g.position.y = 0.04; }
  raw.add(g);
  return finish('slipper', raw, null);
}

function buildGlassesChain(o) {
  const raw = new THREE.Group();
  const frame = gloss(num(o.color, 0x3a2a22), 0.35), lensM = clearMat('lens', 0xbfd4d0, 0.25);
  for (const sx of [-1, 1]) {
    ring(raw, frame, 0.021, 0.0022, sx * 0.027, 0.012, 0, -PI / 2 + 0.2, 0, 0, 4, 12);
    const l = add(raw, gCyl(10), lensM, false); l.scale.set(0.02, 0.0015, 0.02); l.position.set(sx * 0.027, 0.012, 0); l.rotation.x = 0.2;
    // arms folded across behind the lenses
    rod(raw, frame, sx * 0.05, 0.016, 0.002, sx * -0.03, 0.006 + (sx > 0 ? 0.004 : 0), 0.02, 0.0018, 4);
  }
  rod(raw, frame, -0.007, 0.016, -0.002, 0.007, 0.016, -0.002, 0.002, 4);
  // the neck chain, beads catching the light
  const rng = makeRng(o.seed ?? 3), pts = [[0.05, 0.012, 0.004]];
  for (let i = 1; i < 16; i++) { const t = i / 16; pts.push([0.05 - t * 0.1 + Math.sin(t * 9) * 0.025, 0.0015, 0.03 + Math.sin(t * PI) * 0.09 + (rng() - 0.5) * 0.01]); }
  pts.push([-0.05, 0.012, 0.004]);
  pipe(raw, 'brass', pts, 0.0011, 4);
  return finish('glasses_chain', raw, null);
}

function crosswordTex() {
  return canvasTex('crossword', 256, 362, (ctx, W, H) => {
    ctx.fillStyle = '#d8d2bc'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#22242a'; ctx.font = '700 17px Georgia, serif'; ctx.textAlign = 'left'; ctx.fillText('QUICK CROSSWORD', 14, 26);
    ctx.font = '400 9px Georgia, serif'; ctx.fillText('No. 4,117', 196, 26);
    const rng = makeRng(77), n = 13, s = 15, x0 = 14, y0 = 38;
    const word = 'RESERVEDLARKSPURHOMETHURSDAYSETTLEDWIRELESS';
    let k = 0;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      const black = ((r * 7 + c * 3) % 5 === 0) || ((r % 2 === 1) && (c % 2 === 1) && rng() < 0.75);
      ctx.fillStyle = black ? '#1c1d22' : '#e6e1cc';
      ctx.fillRect(x0 + c * s, y0 + r * s, s - 1, s - 1);
      if (!black && rng() < 0.62) { ctx.fillStyle = '#1f2f7a'; ctx.font = '400 11px "Comic Sans MS", "Segoe Print", cursive'; ctx.fillText(word[k++ % word.length], x0 + c * s + 3 + rng() * 2, y0 + r * s + 11 + rng()); }
    }
    ctx.fillStyle = '#33353a'; ctx.font = '400 7px Georgia, serif';
    for (let i = 0; i < 11; i++) { ctx.fillText((i + 1) + '. ' + ['Kept back (8)', 'Songbird (8)', 'Where the heart is (4)', 'Day before Friday (8)', 'Calm, at rest (7)', 'Old radio (8)', 'Night worker (6)', 'Number of beds (4)', 'Promise (4)', 'Unoccupied (5)', 'Count again (5)'][i], 14 + (i % 2) * 118, 248 + Math.floor(i / 2) * 11); }
    // her tally in the margin
    ctx.fillStyle = '#1f2f7a'; ctx.font = '400 12px "Comic Sans MS", "Segoe Print", cursive';
    ctx.save(); ctx.translate(218, 60); ctx.rotate(0.06);
    ['Mon 5', 'Tue 4', 'Wed 3', 'Thu 2'].forEach((t, i) => ctx.fillText(t, 0, i * 15));
    ctx.restore();
    ctx.fillStyle = 'rgba(120,96,50,0.12)'; ctx.fillRect(0, 0, W, H);
  });
}

function buildCrossword(o) {
  const raw = new THREE.Group();
  // a puzzle magazine folded open, a biro across it
  bx(raw, 'paper', 0.152, 0.008, 0.212, 0, 0.004, 0);
  qd(raw, litCached('crossword', crosswordTex, 0.9), 0.15, 0.21, 0, 0.0085, 0, -PI / 2, 0, PI);
  bx(raw, 'paper', 0.15, 0.003, 0.2, 0.006, 0.0015, 0.004, 0, 0.05, 0);
  cyr(raw, gloss(0x2a3a8a, 0.3), 0.004, 0.13, 0.03, 0.0125, 0.02, 0, 0.6, PI / 2, 6);
  cyr(raw, gloss(0x2a3a8a, 0.3), 0.0045, 0.02, 0.03 + Math.cos(0.6) * 0.06, 0.0125, 0.02 - Math.sin(0.6) * 0.06, 0, 0.6, PI / 2, 6);
  return finish('crossword', raw, null);
}

function padLines(lines) {
  const arr = asLines(lines);
  const n = Math.max(1, arr.length), size = Math.min(0.3, 0.74 / n);
  return arr.map((l, i) => ({ text: l.text, hand: 2, size, weight: 0.1, color: l.color || 'black', y: 0.12 + i * size * 1.12 + (0.76 - n * size * 1.12) / 2, align: 'center', x: 0.5 }));
}

function buildPad(o) {
  const raw = new THREE.Group();
  // an A5 pad on a clipboard, lying face up with its top edge toward +Z; marker beside it
  bx(raw, 'wood_desk', 0.17, 0.005, 0.235, 0, 0.0025, 0);
  bx(raw, 'paper', 0.15, 0.012, 0.205, 0, 0.011, -0.008);
  bx(raw, 'chrome', 0.1, 0.012, 0.03, 0, 0.02, 0.098);
  bx(raw, 'chrome', 0.045, 0.02, 0.012, 0, 0.026, 0.108);
  const opts = { style: 'paper', w: 256, h: 350, grime: 0.25, bg: '#e6e2d0', seed: 5 };
  const t = makeTextTexture(padLines(o.lines ?? o.text ?? ''), opts);
  const sheet = dyn(qd(raw, litTex(t, 0.9), 0.148, 0.203, 0, 0.0175, -0.008, -PI / 2, 0, PI), 'sheet');
  if (o.pen !== false) {
    cyr(raw, 'black', 0.007, 0.12, 0.115, 0.007, 0.0, 0, 0.25, PI / 2, 7);
    cyr(raw, C.greyDk, 0.0072, 0.03, 0.115 - Math.cos(0.25) * 0.07, 0.007, Math.sin(0.25) * 0.07, 0, 0.25, PI / 2, 7);
  }
  let cur = o.lines ?? o.text ?? '';
  const api = {
    /** Big block capitals in marker, sized to fill the page: string | string[]. */
    setText(lines) { cur = lines ?? ''; updateTextTexture(t, padLines(cur), opts); },
    get text() { return cur; },
    sheet, texture: t,
  };
  return finish('pad', raw, null, { api });
}

function chartLines(o, signed) {
  const name = o.name || 'PATIENT', bed = o.bed !== undefined ? String(o.bed) : '';
  const L = [
    { text: 'OBSERVATION CHART', size: 0.052, bold: true, font: 'sans' }, { text: 'HOLLOWMERE GENERAL   LARKSPUR 4E', size: 0.03 },
    { text: name + (bed ? '      BED ' + bed : ''), size: 0.042, bold: true }, { text: 'TIME  TEMP PULSE  BP    SEEN BY', size: 0.034 },
  ];
  const rows = Array.isArray(o.rows) ? o.rows : ['14:00  36.6  72  128/80  D.M.', '18:00  36.5  70  126/78  D.M.'];
  for (const r of rows) L.push(typeof r === 'string' ? { text: r, size: 0.034, hand: 3, color: 'blue' } : r);
  if (signed) L.push({ text: (o.time || '22:00') + '  ' + (o.obs || '36.4  68  124/76') + '  ' + (o.initials || 'C.W.'), size: 0.036, hand: 1, color: 'black' });
  return L;
}

function buildChart(o) {
  const raw = new THREE.Group();
  const yc = wallY(o, 0.7);
  // hangs from two hooks over a bed's foot rail: board top at yc + 0.165
  bx(raw, 'wood_desk', 0.235, 0.33, 0.006, 0, yc, -0.02);
  bx(raw, 'chrome', 0.11, 0.035, 0.012, 0, yc + 0.137, -0.029);
  bx(raw, 'chrome', 0.05, 0.02, 0.02, 0, yc + 0.158, -0.032);
  for (const sx of [-1, 1]) pipe(raw, 'steel', [[sx * 0.08, yc + 0.15, -0.018], [sx * 0.08, yc + 0.185, -0.014], [sx * 0.08, yc + 0.185, 0.012], [sx * 0.08, yc + 0.165, 0.014]], 0.003, 4);
  const opts = { style: 'chart', w: 256, h: 362, grime: 0.4, seed: hashStr(o.name || 'c') % 97 };
  let signed = !!o.signed, custom = o.lines || null;
  const t = makeTextTexture(custom || chartLines(o, signed), opts);
  const sheet = dyn(qd(raw, litTex(t, 0.85), 0.205, 0.285, 0, yc - 0.01, -0.0245, 0, PI, 0), 'sheet');
  const api = {
    /** Adds (or removes) tonight's row in a different hand, initialled C.W. */
    setSigned(v) { signed = !!v; if (!custom) updateTextTexture(t, chartLines(o, signed), opts); },
    /** Replace the whole sheet (makeTextTexture line format); null goes back to the generated chart. */
    setLines(lines) { custom = lines || null; updateTextTexture(t, custom || chartLines(o, signed), opts); },
    get signed() { return signed; },
    sheet, texture: t,
  };
  return finish('chart', raw, null, { api });
}

function buildBiscuits(o) {
  const raw = new THREE.Group();
  // a packet of digestives lying on its side, torn open, two escaped
  const wrap = litCached('biscuitwrap', () => canvasTex('biscuitwrap', 128, 64, (ctx, W, H) => {
    ctx.fillStyle = '#8c1c1a'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#e6d9a8'; ctx.fillRect(0, 20, W, 24);
    ctx.fillStyle = '#5a1210'; ctx.font = '700 15px Georgia, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('DIGESTIVES', W / 2, 33);
    ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(0, 0, W, 5);
  }), 0.45);
  const tube = add(raw, gCyl(12, 1, true), wrap); tube.scale.set(0.036, 0.17, 0.036); tube.position.set(0, 0.036, 0); tube.rotation.set(0, 0, PI / 2);
  const bisc = gloss(0xb98a4a, 0.9);
  for (let i = 0; i < 3; i++) cyr(raw, bisc, 0.033, 0.008, 0.08 - i * 0.009, 0.036, 0, 0, 0, PI / 2, 12);
  cyr(raw, wrap, 0.034, 0.004, -0.086, 0.036, 0, 0, 0, PI / 2, 12);
  const fl = add(raw, gCyl(8, 1.25, true), wrap, false); fl.scale.set(0.0285, 0.03, 0.0285); fl.position.set(0.098, 0.036, 0); fl.rotation.z = -PI / 2;
  cy(raw, bisc, 0.033, 0.008, 0.13, 0, 0.05, 12);
  cyr(raw, bisc, 0.033, 0.008, 0.15, 0.012, 0.02, 0.3, 0, 0.1, 12);
  return finish('biscuits', raw, null);
}

function buildMug(o) {
  const raw = new THREE.Group();
  const bodyC = num(o.color, o.chipped ? 0xc9c2a6 : 0x7f9aa6), body = gloss(bodyC, 0.3);
  const cup = add(raw, gCyl(14, 1, true), cached(own, 'mug2:' + bodyC, () => { const m = glossMat(bodyC, 0.3).clone(); m.side = THREE.DoubleSide; return m; }));
  cup.scale.set(0.04, 0.09, 0.04); cup.position.y = 0.045;
  cy(raw, body, 0.04, 0.006, 0, 0, 0, 14);
  const h = add(raw, gTorus(0.2, 5, 10, PI), body); h.scale.set(0.026, 0.028, 0.026); h.position.set(0.04, 0.047, 0); h.rotation.z = -PI / 2;
  if (o.tea !== false && !o.empty) cy(raw, gloss(0x4a2c18, 0.2), 0.0375, 0.002, 0, 0.074, 0, 14);
  if (o.band !== false) cy(raw, gloss(o.chipped ? 0x2f5a52 : 0xd8d2bc, 0.3), 0.0405, 0.012, 0, 0.06, 0, 14);
  if (o.chipped) {
    // a bite out of the rim showing the clay, and a hairline running down from it
    bx(raw, 0x6a5238, 0.014, 0.006, 0.003, 0.004, 0.0875, -0.0398);
    bx(raw, 0x6a5238, 0.007, 0.005, 0.003, 0.007, 0.0825, -0.0398);
    rod(raw, 0x2a2018, 0.006, 0.08, -0.0403, 0.001, 0.045, -0.0403, 0.00045, 3);
  }
  return finish('mug', raw, null);
}

function buildKettle(o) {
  const raw = new THREE.Group();
  const cream = gloss(num(o.color, 0xcfc7a8), 0.4);
  cy(raw, 'plastic_dark', 0.085, 0.02, 0, 0, 0, 14, 0.96);                              // power base
  cy(raw, cream, 0.08, 0.2, 0, 0.02, 0, 14, 0.78);                                      // jug
  cy(raw, cream, 0.063, 0.012, 0, 0.22, 0, 14, 0.9);                                    // lid
  sp(raw, 'plastic_dark', 0.014, 0.01, 0.014, 0, 0.236, 0, 8, 5);
  fr(raw, cream, 0.06, 0.06, 0.05, 0.5, 0, 0.165, -0.07, -0.75, 0, 0);                   // spout
  pipe(raw, 'plastic_dark', [[0, 0.215, 0.05], [0, 0.22, 0.115], [0, 0.07, 0.12], [0, 0.045, 0.078]], 0.011, 7);   // handle
  bx(raw, emis(0x8fb0b8, 0.3), 0.012, 0.1, 0.004, 0.071, 0.12, 0.0, 0, PI / 2, -0.09);   // water gauge
  pipe(raw, 'black', [[0.04, 0.008, 0.07], [0.1, 0.004, 0.13], [0.2, 0.004, 0.16]], 0.004, 5);
  const neon = dyn(bx(raw, gloss(0x4a1a14, 0.3), 0.012, 0.018, 0.006, 0, 0.05, 0.083), 'neon');
  neon.castShadow = false;
  const sm = glowMat(0xdfe8e4, 0.0, true);
  const steam = glow(raw, sm, 0.16, 0.3, 0, 0.4, -0.07, 0, 0, 0);
  steam.visible = false;
  let on = false, heat = 0;
  const api = {
    /** Switch on: the neon lights and, after a few seconds, steam rolls off the spout. */
    setOn(v) { on = !!v; neon.material = on ? emis(0xff5a20, 1.5) : glossMat(0x4a1a14, 0.3); },
    get on() { return on; }, get steaming() { return heat > 0.5; },
  };
  const update = (dt, t) => {
    const target = on ? 1 : 0;
    if (heat === target && !on) return;
    heat = clamp01(heat + (on ? dt / 4 : -dt / 2));
    steam.visible = heat > 0.02;
    const tt = t ?? G.time ?? 0;
    sm.opacity = 0.22 * heat * (0.8 + 0.2 * Math.sin(tt * 3.1));
    steam.position.set(Math.sin(tt * 1.3) * 0.012, 0.4 + Math.sin(tt * 0.9) * 0.01, -0.07);
    steam.scale.set(0.16 + 0.03 * Math.sin(tt * 2.2), 0.3, 1);
    steam.rotation.y = Math.sin(tt * 0.4) * 0.6;
  };
  api.setOn(!!o.on);
  if (o.on) heat = 1;
  return finish('kettle', raw, null, { api, update });
}

function speakerGrille(key, w, h, dots = true) {
  return litCached('grille:' + key, () => canvasTex('grille:' + key, w, h, (ctx, W, H) => {
    ctx.fillStyle = '#16181a'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#4a4e4c';
    if (dots) { for (let y = 3; y < H; y += 5) for (let x = 3 + ((y / 5) & 1) * 2.5; x < W; x += 5) { ctx.beginPath(); ctx.arc(x, y, 1.2, 0, TAU); ctx.fill(); } }
    else for (let y = 2; y < H; y += 4) ctx.fillRect(2, y, W - 4, 1.4);
  }), 0.7);
}

function buildRadioSmall(o) {
  const raw = new THREE.Group();
  // a kitchen transistor set: leatherette case, chrome trim, tuning strip, aerial at a lazy angle
  pf(raw, num(o.color, 0x6a3a2c), 0.24, 0.15, 0.065, 0, 0.075, 0, 0, 0, 0, 0.3);
  qd(raw, speakerGrille('small', 64, 48), 0.13, 0.1, 0.04, 0.066, -0.0335, 0, PI, 0);
  bx(raw, 'chrome', 0.22, 0.004, 0.004, 0, 0.123, -0.033);
  const dial = canvasTex('radiodial', 64, 24, (ctx, W, H) => {
    ctx.fillStyle = '#e6dcae'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#2a2420'; for (let x = 4; x < W; x += 5) ctx.fillRect(x, 4, 1, x % 20 === 4 ? 10 : 6);
    ctx.font = '700 7px ' + SANS; ctx.fillText('MW   LW   FM', 6, 21);
    ctx.fillStyle = '#c0201a'; ctx.fillRect(38, 2, 1.5, 14);
  });
  const dm = cached(own, 'radiodial:lit', () => litTex(dial, 0.4)), dmOn = cached(own, 'radiodial:on', () => new THREE.MeshBasicMaterial({ map: dial, color: 0xffd9a0 }));
  const face = dyn(qd(raw, dm, 0.075, 0.03, -0.07, 0.1, -0.0335, 0, PI, 0), 'dial');
  cyr(raw, 'plastic_dark', 0.014, 0.012, -0.085, 0.055, -0.037, PI / 2, 0, 0, 10);
  cyr(raw, 'plastic_dark', 0.011, 0.012, -0.05, 0.055, -0.037, PI / 2, 0, 0, 10);
  pipe(raw, 'chrome', [[-0.1, 0.15, 0], [-0.1, 0.185, 0], [0.1, 0.185, 0], [0.1, 0.15, 0]], 0.004, 5);
  rod(raw, 'chrome', 0.1, 0.15, 0.02, 0.2, 0.42, 0.06, 0.0025, 5);
  const api = { setOn(v) { face.material = v ? dmOn : dm; api._on = !!v; }, get on() { return !!api._on; } };
  api.setOn(!!o.on);
  return finish('radio_small', raw, null, { api });
}

/* ======================================================== paper, notices, bands */

function noticeLines(o) {
  if (Array.isArray(o.lines) && o.lines.some((l) => l && typeof l === 'object')) return o.lines;
  const src = asLines(o.lines ?? o.text ?? 'NOTICE').map((l) => l.text);
  const out = [];
  if (o.title) out.push({ text: o.title, size: 0.075, bold: true, font: 'sans', align: 'center' }, { rule: true });
  src.forEach((t, i) => {
    const head = !o.title && i === 0;
    out.push({ text: t, size: head ? (t.length > 22 ? 0.062 : 0.08) : (t.length > 44 ? 0.04 : 0.05), bold: head, font: head ? 'sans' : undefined, align: head ? 'center' : undefined });
    if (head && src.length > 1) out.push({ rule: true });
  });
  return out;
}

function buildNoticeA4(o) {
  const raw = new THREE.Group();
  const yc = wallY(o, 1.5), w = num(o.w, 0.21), h = num(o.h, 0.297), tilt = num(o.tilt, ((hashStr(JSON.stringify(o.lines ?? o.text ?? '')) % 9) - 4) * 0.006);
  const warn = o.style === 'warning';
  const m = textMat(noticeLines(o), { style: 'paper', w: 256, h: Math.round(256 * h / w), grime: num(o.grime, warn ? 0.7 : 0.4), bg: o.bg || (warn ? '#d9c56a' : undefined), seed: hashStr(String(o.title || '') + JSON.stringify(o.lines ?? '')) % 991 }, 0.88);
  const g = new THREE.Group();
  g.position.set(0, yc, 0); g.rotation.z = tilt;
  raw.add(g);
  if (warn) {
    // an Estates notice: laminated, screwed to the door through a hazard border
    bx(g, 'black', w + 0.03, h + 0.03, 0.003, 0, 0, -0.0015);
    const tm = hazardTape();
    for (const s of [-1, 1]) qd(g, tm, w + 0.03, 0.014, 0, s * (h / 2 + 0.008), -0.0034, 0, PI, 0);
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) bolt(g, sx * (w / 2 + 0.006), sy * (h / 2 + 0.006), -0.003, 0.004, 'steel');
  } else {
    for (const sx of [-1, 1]) qd(g, 0xb9ae86, 0.04, 0.016, sx * (w / 2 - 0.012), h / 2 - 0.004, -0.0021, 0, PI, sx * 0.7);
  }
  qd(g, m, w, h, 0, 0, -0.0018 - (warn ? 0.002 : 0), 0, PI, 0);
  return finish('notice_a4', raw, null);
}

function buildStickyNote(o) {
  const raw = new THREE.Group();
  const s = num(o.size, 0.076), flat = o.flat || o.wall === false;
  const m = textMat(asLines(o.lines ?? o.text ?? '').map((l) => ({ text: l.text, hand: 3, color: 'blue' })), { style: 'note', w: 192, h: 192, grime: 0.15, bg: o.color || '#e6d86a', seed: 3 }, 0.9, { side: THREE.DoubleSide });
  // stuck by its top edge; the bottom lifts a little
  const g = cached(geos, 'sticky', () => { const pg = new THREE.PlaneGeometry(1, 1, 1, 3); const p = pg.attributes.position; for (let i = 0; i < p.count; i++) { const v = 0.5 - p.getY(i); p.setZ(i, v * v * 0.09); } pg.computeVertexNormals(); return pg; });
  const q = add(raw, g, m, false);
  q.scale.set(s, s, s);
  if (flat) { q.rotation.set(-PI / 2, 0, num(o.tilt, 0.1)); q.position.y = 0.0006; }
  else { q.rotation.set(0, PI, num(o.tilt, -0.05)); q.position.set(0, wallY(o, 1.45), -0.0008); }
  return finish('sticky_note', raw, null);
}

function buildFolder(o) {
  const raw = new THREE.Group();
  const buff = num(o.color, 0xb9a070);
  bx(raw, buff, 0.24, 0.003, 0.32, 0, 0.0015, 0);
  bx(raw, 'paper', 0.21, 0.01, 0.297, 0.004, 0.008, 0.002, 0, 0.02, 0);
  if (o.open) {
    // cover thrown back to the left, page 1 on top
    bx(raw, buff, 0.24, 0.003, 0.32, -0.245, 0.002, 0, 0, 0, 0.02);
    qd(raw, textMat(o.lines ?? [{ text: o.title || 'REVIEW DATA \u2014 DRAFT', size: 0.06, bold: true, font: 'sans' }, { rule: true }, 'Night deaths, Larkspur,', 'last five weeks:  9', 'Expected:  2', 'All recorded 03:00\u201303:15', '', 'Access log: one badge', 'Holder: bank HCA'], { style: 'memo', w: 256, h: 362, grime: 0.3 }, 0.9), 0.21, 0.297, 0.004, 0.0135, 0.002, -PI / 2, 0, PI - 0.02);
  } else {
    bx(raw, buff, 0.24, 0.003, 0.32, 0.002, 0.0145, 0, 0, 0.015, 0);
    bx(raw, buff, 0.02, 0.003, 0.09, 0.128, 0.0145, -0.08);                               // tab
    qd(raw, textMat([{ text: o.label || o.title || 'REVIEW DATA', size: 0.36, bold: true }, { text: 'DRAFT \u2014 not for circulation', size: 0.2 }], { style: 'plate', w: 192, h: 64, bg: '#e6e2d0', grime: 0.2 }, 0.9), 0.12, 0.04, 0, 0.0163, -0.09, -PI / 2, 0, PI + 0.015);
    ring(raw, 0x7a4a2a, 0.03, 0.0015, 0.05, 0.0163, 0.06, PI / 2, 0, 0, 3, 12);              // mug ring
  }
  return finish('folder', raw, null);
}

function buildBankSheet(o) {
  const raw = new THREE.Group();
  const L = o.lines ?? [{ text: 'BANK STAFF \u2014 NIGHTS', size: 0.062, bold: true, font: 'sans' }, { text: 'LARKSPUR 4E', size: 0.045, font: 'sans' }, { rule: true },
    { text: 'WREN C. (HCA)', size: 0.05, bold: true }, 'Wk 1  Tue  Fri', 'Wk 2  Mon  Thu', 'Wk 3  Wed  Sat', 'Wk 4  Tue  Sun', 'Wk 5  Fri', 'Wk 6  Mon\u2013Fri', '',
    { text: 'Authorised:', size: 0.036 }, { text: 'D. Marsh S/N', hand: 3, color: 'blue', size: 0.06 }];
  qd(raw, textMat(L, { style: 'paper', w: 256, h: 362, grime: 0.3, seed: 12 }, 0.9), 0.21, 0.297, 0, 0.001, 0, -PI / 2, 0, PI + num(o.tilt, 0.06));
  return finish('bank_sheet', raw, null);
}

function buildWristband(o) {
  const raw = new THREE.Group();
  const text = o.text || 'WREN, CASEY \u2014 LARKSPUR 4E \u2014 BED 9';
  const m = textMatCached('wb:' + text, [{ text, size: 0.6, bold: true }], { style: 'plate', w: 1024, h: 80, bg: '#ececdf', grime: 0.05 }, 0.7, { side: THREE.DoubleSide });
  if (o.flat) {
    // printed and not yet closed: a strip with the clasp end
    qd(raw, 'white', 0.26, 0.0245, 0, 0.0006, 0, -PI / 2, 0, PI);
    qd(raw, m, 0.228, 0.0225, 0.0125, 0.0010, 0, -PI / 2, 0, PI);          // (the print stops short of the clasp)
    bx(raw, 'white', 0.016, 0.003, 0.024, -0.125, 0.0015, 0);
  } else {
    // closed into a loop about the size of a wrist
    const g = cached(geos, 'bandloop', () => { const cg = new THREE.CylinderGeometry(1, 1, 1, 20, 1, true); return cg; });
    const loop = add(raw, g, m, false);
    loop.scale.set(0.032, 0.022, 0.026); loop.rotation.set(PI / 2, 0, 0); loop.position.y = 0.026;
    if (o.lying !== false) { loop.rotation.set(0, 0, 0); loop.position.y = 0.011; }
    bx(raw, 'white', 0.014, o.lying !== false ? 0.022 : 0.012, o.lying !== false ? 0.004 : 0.022, 0, o.lying !== false ? 0.011 : 0.0, o.lying !== false ? -0.0265 : 0);
  }
  return finish('wristband', raw, null);
}

/* ------------------------------------------------- small things that matter later */

/** A gentleman's comb, a few grey hairs still in it. Lies along X. */
function buildComb() {
  const raw = new THREE.Group(), horn = gloss(0x3a2416, 0.35);
  bx(raw, horn, 0.13, 0.0035, 0.011, 0, 0.0022, 0.009);
  for (const sx of [-1, 1]) bx(raw, horn, 0.005, 0.0035, 0.024, sx * 0.0625, 0.0022, -0.004);
  for (let i = 0; i < 30; i++) bx(raw, horn, i < 16 ? 0.0021 : 0.0013, 0.0026, 0.021, -0.057 + i * 0.0039, 0.002, -0.006);
  pipe(raw, 0xb9b6ae, [[-0.02, 0.004, 0.006], [0.0, 0.007, -0.012], [0.026, 0.002, -0.03]], 0.0003, 3);
  pipe(raw, 0xb9b6ae, [[0.03, 0.004, 0.002], [0.034, 0.006, -0.014], [0.018, 0.002, -0.034]], 0.0003, 3);
  return finish('comb', raw, null);
}
/** A plain gold band, worn thin on one side. Lying flat; { stand: true } on its edge. */
function buildWeddingRing(o) {
  const raw = new THREE.Group(), gold = cached(own, 'gold', () => { const m = mat('brass').clone(); m.color.set(0xd8a648); m.name = 'props2:gold'; return m; });
  const r = 0.0104;
  const pts = [[-0.0011, 0.0021], [0.0002, 0.0022], [0.0011, 0.0013], [0.0013, 0], [0.0011, -0.0013], [0.0002, -0.0022], [-0.0011, -0.0021], [-0.0011, 0.0021]];
  const g = cached(geos, 'weddingring', () => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(r + x, y)).reverse(), 32));
  const m = add(raw, g, gold);
  if (o.stand) { m.rotation.x = PI / 2; m.position.y = r + 0.0013; } else m.position.y = 0.0023;
  return finish('wedding_ring', raw, null);
}
/** Rosa's photograph, out of its frame: a creased print with a white border, face up (or { up: false }: "Rosa" on the back). */
function buildPhotoRosa(o) {
  const raw = new THREE.Group(), w = 0.1, h = 0.135;
  const front = litCached('photo', () => photoTex('rosa'), 0.35);
  const back = textMatCached('rosaback', [{ text: 'Rosa', hand: 2, size: 0.17, color: 'blue' }, { text: 'on the ward', hand: 2, size: 0.09, color: 'blue' }], { style: 'note', w: 192, h: 256, bg: '#e4dfcd', grime: 0.5 }, 0.8);
  const curl = cached(geos, 'printcurl', () => { const g = new THREE.PlaneGeometry(1, 1, 8, 6), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i); p.setZ(i, 0.05 * (x * x * 2.2 + Math.max(0, x + y - 0.62) * 1.6)); } g.computeVertexNormals(); return g; });
  const up = o.up !== false;
  const lay = (m, W, H, y, flip) => { const q = add(raw, curl, m, false); q.scale.set(W, H, 0.12); q.rotation.set(flip ? PI / 2 : -PI / 2, 0, flip ? 0 : PI); q.position.y = y; return q; };
  lay(up ? 'paper' : back, w, h, 0.0006, false);
  if (up) lay(front, w - 0.012, h - 0.014, 0.0012, false);
  lay(up ? back : 'paper', w, h, 0.0004, true);
  return finish('photo_rosa', raw, null);
}
/** A buff luggage label on a loop of string; { text: 'NAME \u2014 WARD \u2014 DATE' }. Lies flat, string toward +Z. */
function buildToeTag(o) {
  const raw = new THREE.Group();
  const lines = String(o.text ?? 'NAME\u2014WARD\u2014TIME').split(/\s*\u2014\s*|\n/).slice(0, 4);
  const m = textMatCached('toetag:' + lines.join('|'), [{ text: 'HOLLOWMERE GENERAL', size: 0.075, bold: true }, ...lines.map((t) => ({ text: t, size: 0.15, hand: 2, color: 'black' }))], { style: 'note', w: 256, h: 128, bg: '#c9ad78', grime: 0.4 }, 0.9);
  bx(raw, 0xb0935f, 0.118, 0.0012, 0.058, 0, 0.0008, 0);
  qd(raw, m, 0.114, 0.055, 0, 0.0016, 0, -PI / 2, 0, PI);
  cy(raw, 0x8f2a20, 0.0055, 0.0006, -0.05, 0.0014, 0, 10);
  cy(raw, 'black', 0.0022, 0.0008, -0.05, 0.0016, 0, 8);
  pipe(raw, 0xcfc4a4, [[-0.05, 0.002, 0], [-0.075, 0.004, 0.012], [-0.1, 0.002, 0.008], [-0.108, 0.002, -0.01], [-0.09, 0.004, -0.018], [-0.05, 0.002, -0.001]], 0.0009, 4);
  return finish('toe_tag', raw, null);
}
/** The player's own staff badge: a clip-on plastic card. { text } overrides the name. */
function buildBadgeWren(o) {
  const raw = new THREE.Group();
  const m = textMatCached('badgewren:' + (o.text || ''), [{ text: 'HOLLOWMERE GENERAL', size: 0.09, bold: true }, { text: o.text || 'C. WREN', size: 0.2, bold: true }, { text: 'HEALTHCARE ASSISTANT', size: 0.085 }, { text: o.temp === false ? 'LARKSPUR 4E' : 'BANK  \u2014  TEMPORARY', size: 0.085 }], { style: 'plate', w: 256, h: 164, bg: '#e8e8e0', grime: 0.15 }, 0.35);
  pf(raw, 'white', 0.088, 0.0022, 0.056, 0, 0.0014, 0, 0, 0, 0, 0.16, 12, 4);
  qd(raw, m, 0.082, 0.05, 0, 0.0027, 0, -PI / 2, 0, PI);
  bx(raw, 0x2f5a78, 0.082, 0.0004, 0.006, 0, 0.0028, 0.0225);
  bx(raw, 'chrome', 0.012, 0.004, 0.018, 0, 0.004, 0.033);
  bx(raw, clearMat('badgestrap', 0xdfe8e4, 0.6), 0.01, 0.001, 0.02, 0, 0.003, 0.03);
  return finish('badge_wren', raw, null);
}
/** An A-frame stepladder, open, paint-splashed; climbed from the −Z side. Top tread at 1.24. */
function buildStepsLadder() {
  const raw = new THREE.Group(), al = 'metal_brushed', H = 1.24, zf = -0.42, zb = 0.4;
  for (const sx of [-1, 1]) {
    const fx = (y) => sx * lerp(0.24, 0.17, y / H);
    for (const [z0, x0] of [[zf, fx(0)], [zb, fx(0) * 1.05]]) {
      const zt = z0 < 0 ? -0.08 : 0.08, len = Math.hypot(H, zt - z0, fx(H) - x0);
      const s = bx(raw, al, 0.022, len, 0.055, (x0 + fx(H)) / 2, H / 2, (z0 + zt) / 2);
      s.rotation.set(Math.atan2(zt - z0, H), 0, -Math.atan2(fx(H) - x0, H));
      bx(raw, 'rubber', 0.032, 0.03, 0.066, x0, 0.015, z0);
    }
    rod(raw, 'steel', sx * 0.2, 0.55, zf * 0.62, sx * 0.2, 0.55, zb * 0.62, 0.005, 5);               // spreaders
  }
  for (let i = 1; i < 5; i++) { const y = i * 0.25, k = y / H; bx(raw, al, 0.44 - 0.12 * k, 0.022, 0.085, 0, y, lerp(zf, -0.08, k)); }
  bx(raw, 0xb8932a, 0.4, 0.03, 0.26, 0, H + 0.005, 0);
  for (const [x, y, z, r] of [[0.1, 1.262, -0.05, 0.02], [-0.06, 1.262, 0.06, 0.012], [0.02, 0.763, -0.215, 0.016]]) cy(raw, 0xd2cfc0, r, 0.0015, x, y, z, 9);
  bx(raw, 0xd2cfc0, 0.09, 0.05, 0.001, 0, 0.9, -0.245, -0.2, 0, 0);
  return finish('steps_ladder', raw, col(0.54, 0.9, 1.26, true), { top: 1.265 });
}
/** A carton of ward tubes and bulbs with the flaps open. */
function buildBulbBox() {
  const raw = new THREE.Group();
  const w = 0.3, h = 0.17, d = 0.2;
  for (const s of [-1, 1]) { bx(raw, 'cardboard', w, h, 0.004, 0, h / 2, s * d / 2); bx(raw, 'cardboard', 0.004, h, d, s * w / 2, h / 2, 0); }
  bx(raw, 'cardboard', w, 0.004, d, 0, 0.002, 0);
  bx(raw, 'cardboard', w, 0.003, 0.1, 0, h + 0.03, -d / 2 - 0.038, -0.65, 0, 0); bx(raw, 'cardboard', w, 0.003, 0.1, 0, h - 0.035, d / 2 + 0.034, 1.25, 0, 0);
  const lab = textMatCached('bulbbox', [{ text: 'LAMPS', size: 0.3, bold: true }, { text: '40W  B22  x 10', size: 0.15 }, { text: 'WARD USE', size: 0.13 }], { style: 'plate', w: 192, h: 96, bg: '#d9d3bf', grime: 0.4 });
  qd(raw, lab, 0.16, 0.08, 0, h * 0.5, -d / 2 - 0.003, 0, PI, 0);
  const glass = gloss(0xdedbd0, 0.2);
  for (const [i, x, z] of [[0, -0.1, -0.045], [1, 0, -0.05], [2, 0.1, -0.04], [3, -0.09, 0.05], [4, 0.09, 0.045]]) {
    if (i === 3) { bx(raw, 0xb9b39c, 0.07, 0.1, 0.07, x, 0.08, z, 0, 0.1, 0); continue; }
    sp(raw, glass, 0.03, 0.03, 0.03, x, 0.12, z, 10, 7); cy(raw, glass, 0.019, 0.03, x, 0.137, z, 8, 0.7); cy(raw, 'brass', 0.0125, 0.024, x, 0.158, z, 8);
  }
  return finish('bulb_box', raw, null);
}

/* -------------------------------------------- what people leave lying about (one merged layer per room) */

/** Everything here is flat paint, so a room's whole layer disappears into the paint batches: no draw call of its own.
 *  Placed at the middle of its room; positions below are WORLD positions minus that middle. */
function buildClutter(o) {
  const raw = new THREE.Group(), contact = [];
  const [ox, oz] = Array.isArray(o.origin) ? o.origin : [0, 0];
  const at = (x, y, z, ry = 0) => { const g = new THREE.Group(); g.position.set(x - ox, y, z - oz); g.rotation.y = ry; raw.add(g); return g; };
  const foot = (x, z, w, d, k = 0.4) => contact.push({ x: x - ox, z: z - oz, w, d, k, r: 0.07 });
  const cable = (pts, r = 0.0032, c = 0x17181a) => pipe(raw, c, pts.map(([x, y, z]) => [x - ox, y, z - oz]), r, 5);
  const socket = (x, y, z, ry) => { const g = at(x, y, z, ry); bx(g, 0xd6d2c2, 0.146, 0.086, 0.01, 0, 0, -0.005); for (const s of [-1, 1]) bx(g, 0x8b8878, 0.016, 0.02, 0.006, s * 0.05, 0.022, -0.011); return g; };
  const plug = (g, x, y) => pf(g, 0x1d1e20, 0.05, 0.05, 0.034, x, y, -0.026, 0, 0, 0, 0.35, 8, 5);
  const cup = (x, y, z, c = 0xcbbfa6, lid = true, tip = 0) => { const g = at(x, y, z, x * 7); if (tip) { g.rotation.z = PI / 2; g.position.y += 0.034; } cy(g, c, 0.029, 0.1, 0, 0, 0, 12, 1.35); cy(g, 0x8a5a3a, 0.034, 0.04, 0, 0.032, 0, 12, 1.12); if (lid) { cy(g, 0x26282a, 0.041, 0.008, 0, 0.1, 0, 12); cy(g, 0x26282a, 0.036, 0.008, 0, 0.107, 0, 12); } return g; };
  const jumper = (g, c) => {       // thrown down, not folded: a body, a rolled collar, two sleeves going their own way
    pf(g, c, 0.42, 0.09, 0.34, 0, 0.035, 0, 0, 0.2, 0.05, 0.6, 14, 8); pf(g, c, 0.26, 0.08, 0.22, 0.09, 0.075, 0.05, 0.1, 0.7, -0.1, 0.7, 12, 7);
    ring(g, c, 0.075, 0.017, -0.1, 0.082, -0.06, PI / 2 + 0.25, 0.1, 0, 6, 14);
    for (const [a, b, d, e] of [[-0.2, 0.05, -0.34, -0.14], [0.2, -0.06, 0.29, -0.23]]) { const m = pf(g, c, 0.09, 0.05, 0.27, (a + d) / 2, 0.028, (b + e) / 2, 0, Math.atan2(d - a, e - b), 0, 0.6, 10, 6); void m; pf(g, c, 0.075, 0.045, 0.05, d, 0.026, e, 0, 0.4, 0, 0.5, 8, 5); }
  };
  const tote = (g, c, dk) => {     // a cotton bag slumped against something, handles fallen over
    fr(g, c, 0.36, 0.3, 0.15, 0.8, 0, 0, 0, 0.08); pf(g, c, 0.35, 0.12, 0.2, 0, 0.055, -0.01, 0, 0, 0, 0.45, 12, 6); pf(g, dk, 0.26, 0.05, 0.1, 0, 0.295, 0.02, 0.1, 0, 0.05, 0.6, 10, 5);
    pipe(g, dk, [[-0.09, 0.29, -0.05], [-0.1, 0.35, -0.09], [-0.03, 0.33, -0.15], [0.06, 0.34, -0.13], [0.09, 0.29, -0.05]], 0.008, 6);
    bx(g, dk, 0.14, 0.09, 0.002, 0.01, 0.16, -0.074, -0.1);
  };
  const carrier = (g, c = 0xc9cdc8) => {
    pf(g, c, 0.27, 0.24, 0.17, 0, 0.115, 0, 0.05, 0, -0.05, 0.62, 13, 8); pf(g, c, 0.2, 0.1, 0.1, 0.02, 0.23, 0.01, 0.2, 0.3, 0.1, 0.9, 9, 6);
    for (const sx of [-1, 1]) pipe(g, c, [[sx * 0.07, 0.25, 0], [sx * 0.075, 0.33, 0.02], [sx * 0.03, 0.36, 0.05], [sx * 0.02, 0.27, 0.03]], 0.007, 5);
    bx(g, 0x3b6ea0, 0.13, 0.05, 0.002, 0, 0.13, -0.086, -0.06);
  };
  const paper = (g, n = 5, w = 0.21, d = 0.297, c = 0xd8d4c4) => { for (let i = 0; i < n; i++) bx(g, i % 3 === 1 ? 0xc9c4ae : c, w, 0.0016, d, (i * 37 % 7 - 3) * 0.003, 0.001 + i * 0.0021, (i * 53 % 7 - 3) * 0.004, 0, (i * 29 % 11 - 5) * 0.03, 0); };
  const phone = (g) => { bb(g, 0x121316, 0.074, 0.009, 0.155, 0, 0, 0); bx(g, 0x202a33, 0.066, 0.001, 0.142, 0, 0.0095, 0); };
  const umbrella = (g, c) => { rod(g, 0x2a2b2d, 0, 0.02, 0, 0, 0.86, 0, 0.005, 6); cy(g, c, 0.034, 0.56, 0, 0.12, 0, 9, 0.45); ring(g, 0x3b2a1c, 0.03, 0.007, 0.03, 0.87, 0, 0, 0, 0, 6, 12); };
  const magazines = (g) => { for (const [i, c] of [0x7a3b38, 0x3f5f7a, 0xb9a23f, 0x8a8a84].entries()) bx(g, c, 0.21, 0.006, 0.28, (i % 2) * 0.012, 0.004 + i * 0.0068, (i * 5 % 3) * 0.01, 0, (i - 1.5) * 0.16, 0); };
  const mask = (x, z, ry) => { const g = at(x, 0.002, z, ry); pf(g, 0x9fb8bd, 0.16, 0.012, 0.09, 0, 0.004, 0, 0, 0, 0.05, 0.4, 10, 5); for (const sx of [-1, 1]) pipe(g, 0xd9dcd8, [[sx * 0.076, 0.004, -0.035], [sx * 0.12, 0.003, -0.02], [sx * 0.115, 0.003, 0.03], [sx * 0.076, 0.004, 0.035]], 0.0013, 4); };

  if (o.set === 'staff') {
    // the tea point: a socket too many plugs, a towel over the edge, sugar in its bag with the spoon left in
    plug(socket(1.98, 1.14, 10.1, PI), -0.036, -0.018); cable([[2.016, 1.1, 10.13], [2.03, 0.93, 10.15], [2.1, 0.905, 10.2], [2.17, 0.905, 10.27]], 0.0036);
    { const g = at(1.92, 0.9, 10.5, 0.05); pf(g, 0xb7b3a2, 0.2, 0.014, 0.12, 0, 0.004, -0.06, 0, 0, 0, 0.3); bx(g, 0xb7b3a2, 0.19, 0.26, 0.012, 0, -0.13, 0.006); for (const y of [-0.21, -0.19, -0.05]) bx(g, 0x8a3f38, 0.192, 0.008, 0.0135, 0, y, 0.006); }
    { const g = at(2.46, 0.9, 10.24, 0.4); pf(g, 0xcfc9b4, 0.085, 0.13, 0.065, 0, 0.062, 0, 0, 0, 0, 0.3); bx(g, 0x3d6ba0, 0.088, 0.05, 0.067, 0, 0.06, 0); rod(g, 0xa9a9a4, 0.01, 0.1, 0, 0.045, 0.2, 0.01, 0.0028, 5); }
    { const g = at(3.34, 0.9, 10.34, -0.3); paper(g, 3, 0.15, 0.21); }
    // the sofa and round it: a jumper, a phone on charge, magazines nobody has bought since spring
    jumper(at(0.5, 0.445, 15.15, 1.2), 0x5b3f4a); { const g = at(0.6, 0.45, 14.2, 0.5); phone(g); }
    plug(socket(0.1, 0.32, 13.45, -PI / 2), 0.036, -0.018); cable([[0.13, 0.3, 13.41], [0.2, 0.06, 13.44], [0.42, 0.012, 13.52], [0.98, 0.01, 13.75], [1.03, 0.06, 13.95], [0.99, 0.4, 14.05], [0.9, 0.462, 14.1], [0.66, 0.456, 14.17]], 0.002, 0xc9c9c2);
    magazines(at(1.18, 0, 11.35, 0.7)); foot(1.18, 11.35, 0.24, 0.3, 0.35);
    tote(at(1.2, 0, 15.9, 2.5), 0xa89b7c, 0x4a5a4e); foot(1.2, 15.9, 0.36, 0.22);
    // lockers: outdoor shoes, a helmet on top, somebody's umbrella by the coats
    for (const [i, x] of [4.42, 4.55].entries()) { const g = at(x, 0, 16.55 - i * 0.04, 0.1 + i * 0.3); pf(g, 0x2b2622, 0.09, 0.07, 0.26, 0, 0.035, 0, 0, 0, 0, 0.45, 10, 6); pf(g, 0x2b2622, 0.075, 0.06, 0.12, 0, 0.075, 0.06, 0, 0, 0, 0.5, 8, 5); bx(g, 0x8a8476, 0.092, 0.014, 0.268, 0, 0.007, 0); foot(x, 16.55, 0.1, 0.26); }
    { const g = at(6.62, 1.8, 16.66, 0.7); sp(g, 0x7d2320, 0.125, 0.12, 0.15, 0, 0.1, 0, 14, 9); pf(g, 0x1b1c1e, 0.2, 0.1, 0.05, 0, 0.09, -0.115, 0.2, 0, 0, 0.6, 10, 6); }
    { const g = at(7.8, 0, 15.93, 0); g.rotation.z = -0.07; umbrella(g, 0x20262e); foot(7.8, 15.93, 0.1, 0.1); }
  } else if (o.set === 'station') {
    // under and on the staff worktop: leads, somebody's bag, a coffee gone cold, a phone on charge, paper
    cup(8.63, 0.74, 11.2); { const g = at(9.44, 0.74, 11.17, 0.25); phone(g); } cable([[9.44, 0.746, 11.25], [9.47, 0.748, 11.33], [9.56, 0.744, 11.39], [9.58, 0.5, 11.42], [9.55, 0.1, 11.4]], 0.002, 0xc9c9c2);
    paper(at(10.86, 0.74, 11.22, 0.12), 7); { const g = at(10.88, 0.757, 11.2, 0.9); rod(g, 0x2a4a8a, -0.07, 0.004, 0, 0.07, 0.004, 0, 0.0042, 6); }
    cable([[8.95, 0.73, 11.4], [8.97, 0.3, 11.43], [9.05, 0.02, 11.4], [9.5, 0.012, 11.36], [9.95, 0.016, 11.41], [10.3, 0.012, 11.35], [10.92, 0.012, 11.4]], 0.0042); cable([[10.0, 0.73, 11.4], [10.03, 0.25, 11.44], [10.0, 0.015, 11.38], [9.6, 0.013, 11.42], [9.1, 0.015, 11.36]], 0.0036, 0x8d8a76);
    { const g = at(10.62, 0, 11.32, 0); bb(g, 0xcfcbbb, 0.3, 0.032, 0.055, 0, 0, 0); for (let i = 0; i < 4; i++) bx(g, 0x1d1e20, 0.04, 0.03, 0.04, -0.105 + i * 0.07, 0.045, 0); foot(10.62, 11.32, 0.3, 0.06); }
    tote(at(8.36, 0, 10.35, -1.45), 0x37475a, 0xb9ae92); foot(8.36, 10.35, 0.2, 0.36);
    // the admin desk: pens in a mug, a stapler, notes to self along the edge; the terminal's leads down the back
    { const g = at(8.24, 0.74, 9.24, 0.3); cy(g, 0x7a4a3a, 0.036, 0.09, 0, 0, 0, 12); for (const [i, c] of [0x2a4a8a, 0x8f211b, 0x1d1e20, 0xb8932a, 0x2a4a8a].entries()) rod(g, c, (i - 2) * 0.006, 0.02, (i % 2) * 0.008, (i - 2) * 0.017, 0.155 + (i % 3) * 0.01, ((i * 3) % 5 - 2) * 0.01, 0.0036, 5); }
    { const g = at(8.72, 0.74, 9.33, 1.2); bb(g, 0x2b2d30, 0.035, 0.018, 0.14, 0, 0, 0); bx(g, 0x2b2d30, 0.03, 0.016, 0.13, 0, 0.034, -0.004, 0.1); }
    cup(8.66, 0.74, 8.5, 0xcbbfa6, false); cable([[8.2, 0.75, 8.8], [8.13, 0.7, 8.78], [8.12, 0.2, 8.75], [8.14, 0.02, 8.6], [8.13, 0.05, 8.2], [8.11, 0.3, 8.1]], 0.0042); plug(socket(8.1, 0.32, 8.06, -PI / 2), 0.036, -0.018);
    jumper(at(15.62, 0.47, 10.6, 0.3), 0x3c5560);
  } else if (o.set === 'lobby') {
    // the end of visiting time: a paper, a cup, a bag that somebody will ring about
    { const g = at(1.68, 0.47, 17.42, 0.3); for (let i = 0; i < 3; i++) bx(g, i === 1 ? 0xb9b5a6 : 0xc8c4b4, 0.29, 0.0035, 0.36, i * 0.006, 0.003 + i * 0.004, 0, 0, i * 0.05, 0); bx(g, 0x3a3a3a, 0.2, 0.0012, 0.05, 0, 0.0135, -0.12, 0, 0.1, 0); bx(g, 0x77736a, 0.1, 0.0012, 0.12, 0.05, 0.0135, 0.02, 0, 0.1, 0); }
    cup(5.36, 0, 17.42, 0xcbbfa6, false, 1); { const g = at(5.24, 0.001, 17.5); pf(g, 0x33251a, 0.16, 0.0025, 0.12, 0, 0.001, 0, 0, 0.6, 0, 0.8, 12, 4); }
    carrier(at(3.02, 0, 17.5, 0.35)); foot(3.02, 17.5, 0.26, 0.18);
    { const g = at(0.3, 0, 17.95, 0.4); g.rotation.x = 0.08; umbrella(g, 0x4a2a30); foot(0.3, 17.95, 0.1, 0.1); }
    for (const [x, z, r, c] of [[5.9, 17.95, 0.5, 0xb9c4c0], [6.12, 17.82, 1.9, 0xc9b98a], [1.15, 23.1, 0.9, 0xb9c4c0]]) bx(at(x, 0.0015, z, r), c, 0.1, 0.0012, 0.21, 0, 0, 0);
    mask(7.35, 19.05, 0.7); mask(4.4, 22.95, 2.2);
    for (const [i, r] of [0.2, 0.34].entries()) bx(at(1.5 + i * 0.05, 0.006 + i * 0.006, 23.4, r), 0x8a6d48, 0.62, 0.005, 0.44);
    foot(1.52, 23.4, 0.66, 0.5, 0.3);
  }
  return finish('clutter', raw, null, { contact });
}

function buildDripBag(o) {
  const raw = new THREE.Group();
  // hangs from its eyelet at the origin; everything is below y = 0
  const bag = clearMat('ivbag2', 0xcfe2de, 0.5);
  bx(raw, clearMat('ivtab', 0xdfe8e4, 0.7), 0.05, 0.03, 0.002, 0, -0.012, 0);
  ring(raw, 'white', 0.008, 0.002, 0, -0.008, 0, 0, 0, 0, 4, 8);
  pf(raw, bag, 0.13, 0.2, 0.042, 0, -0.127, 0, 0, 0, 0, 0.55, 10, 6);
  const lvl = clamp01(num(o.level, 0.75));
  if (lvl > 0.02) pf(raw, emis(0xbfd8d0, 0.4), 0.118, 0.19 * lvl, 0.034, 0, -0.222 + 0.095 * lvl, 0, 0, 0, 0, 0.55, 10, 5);
  bx(raw, 'white', 0.075, 0.06, 0.001, 0, -0.1, -0.0225);
  bx(raw, 0x3f5f8a, 0.075, 0.012, 0.0012, 0, -0.078, -0.0226);
  for (const sx of [-1, 1]) cy(raw, 'white', 0.006, 0.03, sx * 0.02, -0.256, 0, 6);
  const len = num(o.line, 0.35);
  if (len > 0) {
    const line = clearMat('ivline2', 0xdfe8e4, 0.55);
    cy(raw, line, 0.009, 0.045, -0.02, -0.3, 0, 7, 0.8);                                   // drip chamber
    pipe(raw, line, [[-0.02, -0.3, 0], [-0.02, -0.3 - len * 0.6, 0.005], [-0.005, -0.3 - len, 0.02]], 0.0025, 5);
    bx(raw, 0x3f5f8a, 0.012, 0.03, 0.01, -0.019, -0.3 - len * 0.45, 0.004);                  // roller clamp
  }
  return finish('drip_bag', raw, null);
}

/** One flat key hanging from a ring at the origin, pointing down. */
function flatKey(p, m, len, ang, tilt, z) {
  const g = new THREE.Group();
  cyr(g, m, 0.009, 0.002, 0, -0.012, 0, PI / 2, 0, 0, 8);
  bx(g, m, 0.006, len, 0.002, 0, -0.02 - len / 2, 0);
  bx(g, m, 0.005, 0.006, 0.002, 0.004, -0.02 - len * 0.7, 0);
  bx(g, m, 0.004, 0.005, 0.002, 0.004, -0.02 - len * 0.88, 0);
  g.rotation.set(tilt, 0, ang); g.position.z = z;
  p.add(g);
}

function buildPorterKeys(o) {
  const raw = new THREE.Group();
  // a porter's bunch: big ring, a dozen keys fanned by gravity, a brass tally, a belt chain. Lies on a surface.
  const g = new THREE.Group();
  ring(g, 'steel', 0.03, 0.002, 0, 0, 0, 0, 0, 0, 5, 16);
  const rng = makeRng(o.seed ?? 9), n = clamp(Math.round(num(o.count, 11)), 3, 16);
  for (let i = 0; i < n; i++) {
    const a = (i / (n - 1) - 0.5) * 1.5 + (rng() - 0.5) * 0.12;
    const kg = new THREE.Group();
    flatKey(kg, i % 4 === 1 ? 'brass' : 'steel', 0.035 + rng() * 0.03, 0, 0, 0);
    kg.position.set(Math.sin(a) * 0.03, -Math.cos(a) * 0.03, (i - n / 2) * 0.0016); kg.rotation.z = a * 0.85;
    g.add(kg);
  }
  cyr(g, 'brass', 0.014, 0.002, -0.028, -0.052, 0.012, PI / 2, 0, 0, 10);
  if (o.hang) { g.position.y = num(o.y, 0); }
  else { g.rotation.x = -PI / 2 + 0.06; g.position.y = 0.006; }
  raw.add(g);
  if (!o.hang) {
    const pts = [];
    for (let i = 0; i <= 10; i++) { const t = i / 10; pts.push([0.03 + t * 0.14, 0.002, -0.01 + Math.sin(t * 5) * 0.025]); }
    pipe(raw, 'steel', pts, 0.0016, 4);
  }
  return finish('porter_keys', raw, null);
}

function buildBikeChain(o) {
  const raw = new THREE.Group();
  // a sheathed chain slung between two points at the origin's height, a brass padlock hanging at the lowest link
  const span = num(o.span, 0.36), sag = num(o.sag, 0.16), sheath = gloss(num(o.color, 0x1f3a6a), 0.35);
  const n = 12, pts = [];
  for (let i = 0; i <= n; i++) { const t = i / n, x = (t - 0.5) * span; pts.push([x, -sag * (1 - Math.pow(2 * t - 1, 2)), (i % 2) * 0.004]); }
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[i + 1];
    rod(raw, sheath, a[0], a[1], a[2], b[0], b[1], b[2], 0.008, 6);
    ring(raw, 'chrome', 0.009, 0.002, b[0], b[1], b[2], 0, i % 2 ? PI / 2 : 0, Math.atan2(b[1] - a[1], b[0] - a[0]), 4, 8);
  }
  // second strand doubling back (it is wound twice through the push bars)
  for (let i = 0; i < n; i++) { const a = pts[i], b = pts[i + 1]; rod(raw, sheath, a[0], a[1] + 0.03, a[2] + 0.014, b[0], b[1] + 0.03, b[2] + 0.014, 0.008, 6); }
  const ly = -sag - 0.012;
  pf(raw, 'brass', 0.05, 0.045, 0.02, 0, ly - 0.04, 0.004, 0, 0, 0, 0.3);
  const sh = add(raw, gTorus(0.16, 5, 10, PI), 'chrome'); sh.scale.set(0.017, 0.022, 0.017); sh.position.set(0, ly - 0.018, 0.004);
  cyr(raw, 'black', 0.005, 0.002, 0, ly - 0.045, -0.007, PI / 2, 0, 0, 6);
  return finish('bike_chain', raw, null);
}

function buildDoNotDisturb(o) {
  const raw = new THREE.Group();
  const yc = wallY(o, 1.5);
  // a hook (static) and a card on a loop of string that swings about it
  pipe(raw, 'brass', [[0, yc + 0.012, 0], [0, yc + 0.012, -0.014], [0, yc - 0.004, -0.018]], 0.0025, 5);
  const sw = new THREE.Group();
  sw.position.set(0, yc, -0.014); sw.userData.dynamic = true; sw.name = 'swing';
  const c = new THREE.Group();
  rod(c, 0xd8d2bc, 0, 0, 0, -0.075, -0.08, 0, 0.0012, 4);
  rod(c, 0xd8d2bc, 0, 0, 0, 0.075, -0.08, 0, 0.0012, 4);
  bx(c, 'white', 0.2, 0.12, 0.003, 0, -0.135, 0);
  qd(c, textMat(o.lines ?? [{ text: 'DO NOT DISTURB', size: 0.3, bold: true, color: '#8a1a16' }, { text: o.text || 'SETTLED', size: 0.3, bold: true }], { style: 'sign', w: 256, h: 144, bg: '#e2dfcf', grime: 0.3, border: true }, 0.8), 0.19, 0.11, 0, -0.135, -0.002, 0, PI, 0);
  sw.add(pack(c, 'card'));
  raw.add(sw);
  let amp = 0, clock = 0;
  const api = {
    /** Set it swinging (a door has just shut behind someone); it settles over about eight seconds. */
    swing(strength = 1) { amp = 0.42 * clamp(num(strength, 1), 0, 2); clock = 0; },
    get swinging() { return amp > 0.004; },
  };
  const update = (dt) => {
    if (amp <= 0) return;
    clock += dt; amp *= Math.exp(-dt * 0.45);
    if (amp < 0.004) { amp = 0; sw.rotation.z = 0; return; }
    sw.rotation.z = amp * Math.sin(clock * 6.6);
  };
  if (o.swinging) api.swing();
  return finish('do_not_disturb', raw, null, { api, update });
}

/* ================================================================== garments */

function clothTex(key, base, draw) {
  return canvasTex('cloth:' + key, 64, 64, (ctx, W, H) => {
    ctx.fillStyle = base; ctx.fillRect(0, 0, W, H);
    draw(ctx, W, H);
  }, { repeat: true });
}
const woolMat = (color) => cached(own, 'wool:' + color, () => {
  const c = new THREE.Color(color);
  const t = clothTex('wool' + color, '#' + c.getHexString(), (ctx, W, H) => {
    const rng = makeRng(color & 0xffff);
    for (let i = 0; i < 500; i++) { ctx.fillStyle = rng() < 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.1)'; ctx.fillRect(rng() * W, rng() * H, 1 + rng() * 2, 1); }
  });
  return litTex(t, 0.95);
});
const knitMat = (color) => cached(own, 'knit:' + color, () => {
  const c = new THREE.Color(color);
  const t = clothTex('knit' + color, '#' + c.getHexString(), (ctx, W, H) => {
    ctx.strokeStyle = 'rgba(0,0,0,0.2)'; ctx.lineWidth = 1.2;
    for (let x = 0; x < W; x += 8) for (let y = -4; y < H; y += 6) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 4, y + 6); ctx.lineTo(x + 8, y); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(255,240,190,0.12)';
    for (let x = 4; x < W; x += 8) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
  });
  return litTex(t, 1);
});

/** Shared by red_coat and cardigan: 'folded' (a neat pile), 'chair' (hung over a chair back), 'lap' (loosely folded once). */
function garment(type, o, { color, long, knit, buttons }) {
  const raw = new THREE.Group();
  const m = knit ? knitMat(color) : woolMat(color), dark = new THREE.Color(color).multiplyScalar(0.62).getHex();
  const pose = o.pose === 'chair' || o.over === 'chair' ? 'chair' : o.pose === 'lap' ? 'lap' : 'folded';
  const btn = gloss(buttons, 0.35);
  if (pose === 'chair') {
    // over a chair back whose top rail is at opts.h (default 0.9): front fall, back fall, a sleeve trailing
    const h = num(o.h, 0.9), w = long ? 0.46 : 0.42, fall = long ? 0.62 : 0.4;
    pf(raw, m, w, 0.05, 0.11, 0, h + 0.012, 0, 0, 0, 0, 0.6, 10, 5);
    const V = (pw, ph, pd, px, py, pz, rx, rz = 0) => { const p = pf(raw, m, pw, ph, pd, px, py, pz, rx, 0, rz, 0.3, 10, 6); p.geometry = gPuffM(0.3, 10, 6, pw * 4, ph * 4, 'xy'); };
    V(w, fall, 0.03, 0, h - fall / 2 + 0.02, -0.055, 0.05);
    V(w * 0.96, fall * 0.8, 0.03, 0, h - fall * 0.4 + 0.02, 0.055, -0.06);
    V(0.13, fall * 1.05, 0.04, w / 2 - 0.02, h - fall * 0.56, -0.07, 0.07, -0.1);
    V(0.13, fall * 0.7, 0.04, -w / 2 + 0.03, h - fall * 0.4, 0.07, -0.07, 0.08);
    bxm(raw, dark, 0.2, 0.06, 0.02, -0.04, h - 0.03, -0.064, 3, 0.04, 0, 0.1);              // collar
    for (let i = 0; i < 3; i++) cyr(raw, btn, 0.011, 0.004, -0.11, h - 0.14 - i * 0.12, -0.064 - i * 0.005, PI / 2, 0, 0, 8);
    return finish(type, raw, null, { pose });
  }
  const w = long ? 0.4 : 0.34, d = long ? 0.3 : 0.26, layers = pose === 'lap' ? 2 : long ? 4 : 3;
  for (let i = 0; i < layers; i++) {
    const k = 1 - i * 0.03;
    const p = pf(raw, m, w * k, 0.042, d * k, (i % 2) * 0.006, 0.02 + i * 0.024, (i % 2) * -0.005, 0, (i - 1) * 0.02, 0, 0.55, 12, 6);
    p.geometry = gPuffM(0.55, 12, 6, w * k * 4, d * k * 4);
  }
  const top = layers * 0.024 + 0.016;
  bxm(raw, dark, w * 0.5, 0.012, 0.07, -0.02, top, d * 0.3, 3, 0, 0.1, 0);                   // collar on top
  bxm(raw, m, 0.11, 0.022, d * 0.9, w / 2 - 0.07, top - 0.004, 0, 3, 0, -0.06, 0);           // sleeve folded across
  for (let i = 0; i < (long ? 3 : 4); i++) cy(raw, btn, 0.01, 0.004, -w * 0.18, top + 0.002 - (long ? 0.004 : 0.006), d * 0.2 - i * (long ? 0.09 : 0.06), 8);
  return finish(type, raw, null, { pose, top });
}
/** gPuff with planar UVs (projected along Y for 'xz', along Z for 'xy') so a tiling cloth keeps its grain size. */
const gPuffM = (e, ws, hs, su, sv, axis = 'xz') => cached(geos, 'puffm' + [e, ws, hs, Math.round(su * 10), Math.round(sv * 10), axis].join('_'), () => {
  const g = gPuff(e, ws, hs).clone(), uv = g.attributes.uv, p = g.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (p.getX(i) + 0.5) * su, ((axis === 'xy' ? p.getY(i) : p.getZ(i)) + 0.5) * sv);
  return g;
});

const buildRedCoat = (o) => garment('red_coat', o, { color: num(o.color, C2.redCoat), long: true, knit: false, buttons: 0x1a1414 });
const buildCardigan = (o) => garment('cardigan', o, { color: num(o.color, C2.mustard), long: false, knit: true, buttons: 0x6a4a1c });

function buildRedRucksack(o) {
  const raw = new THREE.Group();
  const red = woolMat(num(o.color, 0xb3211c)), dk = 0x5a1410;
  // origin at the base; the strap side faces +Z (against the wearer's back), the pocket faces −Z
  pf(raw, red, 0.3, 0.42, 0.17, 0, 0.21, 0, 0, 0, 0, 0.4, 10, 6).geometry = gPuffM(0.4, 10, 6, 3, 4);
  pf(raw, red, 0.31, 0.13, 0.19, 0, 0.385, -0.004, -0.12, 0, 0, 0.5, 10, 5);                // lid
  pf(raw, red, 0.22, 0.17, 0.06, 0, 0.14, -0.09, 0, 0, 0, 0.45, 8, 5);                      // front pocket
  bx(raw, 'black', 0.2, 0.006, 0.004, 0, 0.215, -0.121);                                    // zip
  for (const sx of [-1, 1]) {
    bx(raw, 'black', 0.02, 0.16, 0.004, sx * 0.07, 0.36, -0.092, -0.1, 0, 0);
    pf(raw, 'plastic_dark', 0.03, 0.022, 0.01, sx * 0.07, 0.29, -0.1, 0, 0, 0, 0.4);
    pipe(raw, dk, [[sx * 0.09, 0.4, 0.07], [sx * 0.12, 0.3, 0.11], [sx * 0.12, 0.1, 0.1], [sx * 0.1, 0.03, 0.075]], 0.016, 5);
  }
  pipe(raw, dk, [[-0.04, 0.44, 0.03], [0, 0.48, 0.04], [0.04, 0.44, 0.03]], 0.008, 5);        // grab loop
  return finish('red_rucksack', raw, null);
}

function buildHandbag(o) {
  const raw = new THREE.Group();
  const leather = gloss(num(o.color, 0x3a2418), 0.5);
  fr(raw, leather, 0.3, 0.2, 0.12, 0.82, 0, 0, 0);
  pf(raw, leather, 0.26, 0.03, 0.105, 0, 0.2, 0, 0, 0, 0, 0.5);
  bx(raw, leather, 0.31, 0.012, 0.125, 0, 0.006, 0);
  // kiss clasp and two stiff handles standing up
  for (const sx of [-1, 1]) sp(raw, 'brass', 0.009, 0.009, 0.009, sx * 0.011, 0.222, 0, 6, 5);
  for (const sz of [-1, 1]) pipe(raw, leather, [[-0.08, 0.2, sz * 0.03], [-0.07, 0.31, sz * 0.012], [0.07, 0.31, sz * 0.012], [0.08, 0.2, sz * 0.03]], 0.007, 6);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) ring(raw, 'brass', 0.01, 0.002, sx * 0.08, 0.2, sz * 0.03, 0, PI / 2, 0, 4, 8);
  return finish('handbag', raw, null);
}

function buildTissueBox(o) {
  const raw = new THREE.Group();
  const t = litCached('tissuebox', () => canvasTex('tissuebox', 64, 64, (ctx, W, H) => {
    ctx.fillStyle = '#b7c7d6'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    const rng = makeRng(5);
    for (let i = 0; i < 26; i++) { const x = rng() * W, y = rng() * H; for (let k = 0; k < 5; k++) { ctx.beginPath(); ctx.ellipse(x + Math.cos(k * 1.257) * 4, y + Math.sin(k * 1.257) * 4, 3, 2, k * 1.257, 0, TAU); ctx.fill(); } }
  }), 0.8);
  bb(raw, t, 0.23, 0.09, 0.12, 0, 0, 0);
  pf(raw, 'black', 0.12, 0.004, 0.045, 0, 0.09, 0, 0, 0, 0, 0.8);
  // one tissue standing proud of the slot
  const tis = twoSided(0xe8e8e0);
  leafAt(raw, tis, 1.5, 0.12, 0.09, -0.01, 0.09, 0.0, 0.3, 1.25);
  leafAt(raw, tis, 1.1, 0.1, 0.075, 0.01, 0.09, 0.0, 0.3 + PI, 1.15);
  return finish('tissue_box', raw, null);
}

/* ================================================================== ward bed */

const BED_RAIL = { x: 0.492, top: 0.94, low: 0.66, z0: -0.7, z1: 0.8 };

function wardFrame(g) {
  // castors + legs
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    castor(g, sx * 0.41, sz * 0.9, 0.06, 0.16);
    bb(g, 'steel', 0.045, 0.24, 0.045, sx * 0.41, 0.15, sz * 0.9);
  }
  // undercarriage: low H-frame, lift struts, brake bar
  for (const sx of [-1, 1]) bx(g, 'steel', 0.035, 0.035, 1.8, sx * 0.41, 0.19, 0);
  bx(g, 'steel', 0.82, 0.035, 0.035, 0, 0.19, 0.55);
  bx(g, 'steel', 0.82, 0.035, 0.035, 0, 0.19, -0.55);
  rod(g, 'steel', 0, 0.2, 0.55, 0, 0.38, -0.2, 0.022);
  rod(g, 'steel', 0, 0.2, -0.55, 0, 0.38, 0.25, 0.022);
  bx(g, 'rubber', 0.42, 0.018, 0.05, 0, 0.115, -0.955);
  rod(g, 'steel', -0.18, 0.12, -0.95, -0.18, 0.19, -0.9, 0.008);
  rod(g, 'steel', 0.18, 0.12, -0.95, 0.18, 0.19, -0.9, 0.008);
  // top frame + deck
  for (const sx of [-1, 1]) bx(g, 'steel', 0.04, 0.05, 2.04, sx * 0.44, 0.385, 0);
  for (const z of [-1.0, -0.35, 0.35, 1.0]) bx(g, 'steel', 0.88, 0.04, 0.04, 0, 0.385, z);
  bx(g, 'steel', 0.86, 0.012, 1.98, 0, 0.418, 0);
  // head board (+Z) and foot board (−Z): tube hoop + laminate panel
  const board = (z, top) => {
    for (const sx of [-1, 1]) rod(g, 'steel', sx * 0.455, 0.36, z, sx * 0.455, top, z, 0.016, 8);
    rod(g, 'steel', -0.455, top, z, 0.455, top, z, 0.016, 8);
    bx(g, 'plastic_cream', 0.88, top - 0.5, 0.022, 0, (top + 0.44) / 2, z);
    for (const s of [-1, 1]) bx(g, 'wood_desk', 0.7, top - 0.66, 0.006, 0, (top + 0.44) / 2, z + s * 0.013);
  };
  board(1.045, 0.99);
  board(-1.045, 0.84);
}

function wardRails(up) {
  const g = new THREE.Group(), R = BED_RAIL, dy = up ? 0 : -0.44;
  for (const sx of [-1, 1]) {
    const x = sx * R.x;
    rod(g, 'chrome', x, R.top + dy, R.z0, x, R.top + dy, R.z1, 0.013, 8);
    rod(g, 'chrome', x, R.low + dy, R.z0, x, R.low + dy, R.z1, 0.011, 8);
    for (let i = 0; i <= 6; i++) { const z = lerp(R.z0, R.z1, i / 6); rod(g, 'chrome', x, R.low + dy, z, x, R.top + dy, z, 0.008); }
    if (up) {
      rod(g, 'steel', x, R.low, R.z0 + 0.2, sx * 0.46, 0.4, R.z0 + 0.4, 0.009);
      rod(g, 'steel', x, R.low, R.z1 - 0.2, sx * 0.46, 0.4, R.z1 - 0.4, 0.009);
    }
  }
  return pack(g, up ? 'railsUp' : 'railsDown');
}

const pillowAt = (p, m, x, y, z, w = 0.6, h = 0.13, d = 0.38, rx = 0, ry = 0, rz = 0) => {
  const pl = add(p, gPillow(), m);
  pl.scale.set(w, h, d); pl.position.set(x, y, z); pl.rotation.set(rx, ry, rz);
  return pl;
};

/** A faceless figure for a bed with its head raised: torso and head on the incline, arms on the covers. */
function recliner(p, hinge, ang, { skin = 'skin_pale', hair = 0x6a6c6a, gown = 0xa9bcc0, arms = true } = {}) {
  const g = new THREE.Group();
  g.position.set(0, 0.6, hinge); g.rotation.x = -ang;
  // in this frame +Z runs up the backrest and +Y is out of it
  pf(g, gown, 0.4, 0.2, 0.5, 0, 0.1, 0.27, 0, 0, 0, 0.6, 10, 6);
  pf(g, gown, 0.46, 0.15, 0.16, 0, 0.1, 0.5, 0, 0, 0, 0.7, 10, 5);                // shoulders
  cyr(g, skin, 0.045, 0.07, 0, 0.13, 0.6, PI / 2, 0, 0, 8);
  sp(g, skin, 0.085, 0.1, 0.1, 0, 0.19, 0.7, 10, 7);
  if (hair !== null) sp(g, hair, 0.088, 0.07, 0.09, 0, 0.2, 0.735, 10, 6);
  p.add(g);
  if (arms) {
    for (const sx of [-1, 1]) {
      if ((arms === 'left' && sx > 0) || (arms === 'right' && sx < 0)) continue;       // the patient's left is the bed's −X
      rod(p, gown, sx * 0.24, 0.6 + Math.sin(ang) * 0.42 + 0.1, hinge + Math.cos(ang) * 0.42, sx * 0.3, 0.72, hinge - 0.02, 0.045, 7);
      rod(p, skin, sx * 0.3, 0.72, hinge - 0.02, sx * 0.27, 0.71, hinge - 0.27, 0.033, 7);
      pf(p, skin, 0.075, 0.03, 0.1, sx * 0.265, 0.705, hinge - 0.33, 0, sx * 0.15, 0, 0.6, 8, 5);
    }
  }
}

function buildWardBed(o) {
  const raw = new THREE.Group();
  wardFrame(raw);
  if (o.chart) clipboardAt(raw, 0.12, 0.5, -1.064, -0.06, 0, 0.03);
  const railsUp = wardRails(true), railsDown = wardRails(false);
  raw.add(railsUp, railsDown);
  const seed = (o.seed | 0) || 0;
  const HINGE = 0.15, ANG = 40 * PI / 180;
  // the top cover: the ward's cellular blanket, or (bed 9) a candlewick bedspread from somebody's home
  const COVER = o.cover === 'candlewick' ? litCached('candlewick', () => canvasTex('candlewick', 128, 128, (ctx, W, H) => {
    ctx.fillStyle = '#d9bcae'; ctx.fillRect(0, 0, W, H);
    const rng = makeRng(61);
    for (let i = 0; i < 900; i++) { ctx.fillStyle = rng() < 0.5 ? 'rgba(255,240,230,0.08)' : 'rgba(90,50,40,0.07)'; ctx.fillRect(rng() * W, rng() * H, 2, 1); }
    const tuft = (x, y) => { for (let ox = -W; ox <= W; ox += W) for (let oy = -H; oy <= H; oy += H) { ctx.fillStyle = 'rgba(90,50,44,0.3)'; ctx.beginPath(); ctx.arc(x + ox + 1, y + oy + 1.4, 2.6, 0, TAU); ctx.fill(); ctx.fillStyle = 'rgba(246,226,214,0.95)'; ctx.beginPath(); ctx.arc(x + ox, y + oy, 2.3, 0, TAU); ctx.fill(); } };
    for (let i = 0; i < 16; i++) { tuft(i * 8, i * 8); tuft(i * 8, W - i * 8); tuft(i * 8 + 64, i * 8); tuft(i * 8 + 64, W - i * 8); }
    for (let k = 0; k < 4; k++) for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; tuft(32 + (k % 2) * 64 + Math.cos(a) * 9, 32 + Math.floor(k / 2) * 64 + Math.sin(a) * 9); }
  }, { repeat: true }), 1) : (o.cover && o.cover !== 'blanket' ? M(o.cover) : 'blanket');

  const mattress = (g, m = 'sheet') => bxm(g, m, 0.9, 0.17, 1.98, 0, 0.515, 0, 1.6);
  const turn = (g, key, z, occ, top) => add(g, drapeGeo(key, {
    w: 0.91, z0: z - 0.05, z1: z + (occ ? 0.14 : 0.06), top: top ?? (occ ? 0.626 : 0.614), drop: 0.12, nx: occ ? 12 : 4, nz: occ ? 5 : 3, blur: occ ? 2 : 0, end0: false,
    height: occ ? (x, zz) => bodyHeight(x, zz, false) * 1.22 : null, wrinkle: 0.002, seed: 8,
  }), 'sheet');
  const BUILD = {
    made(g) {
      mattress(g);
      pillowAt(g, 'sheet', 0, 0.66, 0.74);
      add(g, drapeGeo('wb:made', { w: 0.9, z0: -0.99, z1: 0.42, top: 0.606, drop: 0.17, nx: 5, nz: 7, wrinkle: 0.003, seed: 5 }), COVER);
      turn(g, 'wb:made:t', 0.42, false);
    },
    // dressed for a patient character lying at y = 0.60: covers raised over legs, hips and belly, open at the chest
    occupied(g) {
      mattress(g);
      pillowAt(g, 'sheet', 0, 0.655, 0.76);
      add(g, drapeGeo('wb:occ', { w: 0.9, z0: -0.99, z1: 0.3, top: 0.606, drop: 0.17, nx: 5, nz: 7, wrinkle: 0.002, seed: 5 + seed }), COVER);        // flat: the covers over the body come with the patient (cast.js), and must have nothing under them to poke through
    },
    // …and the same bed when nobody has been put in it: a sleeper built in (covers to the chin, hair on the pillow)
    sleeper(g) {
      mattress(g);
      pillowAt(g, 'sheet', 0, 0.66, 0.74);
      add(g, drapeGeo('wb:slp', { w: 0.9, z0: -0.99, z1: 0.62, top: 0.606, drop: 0.17, nx: 12, nz: 26, blur: 2, height: (x, z) => bodyHeight(x, z, true), wrinkle: 0.004, seed: 5 + seed }), COVER);
      add(g, drapeGeo('wb:slp:t', { w: 0.91, z0: 0.57, z1: 0.79, top: 0.628, drop: 0.12, nx: 12, nz: 6, blur: 2, end0: false, height: (x, z) => bodyHeight(x, z, true), wrinkle: 0.002, seed: 8 }), 'sheet');
      const hair = o.hair ?? 0x54585a;
      sp(g, hair, 0.084, 0.072, 0.09, 0.02, 0.762, 0.8, 10, 6);
      sp(g, hair, 0.06, 0.02, 0.05, -0.04, 0.728, 0.86, 7, 4);
    },
    // someone got out of it in a hurry, or was taken: covers dragged to the foot, the sheet creased, a head-shaped dent
    rumpled(g) {
      mattress(g);
      add(g, drapeGeo('wb:rum:s', { w: 0.9, z0: -0.4, z1: 0.99, top: 0.603, drop: 0.05, nx: 9, nz: 14, blur: 1, end0: false, end1: true, wrinkle: 0.001, seed: 21,
        height: (x, z) => 0.012 * Math.max(0, Math.sin(x * 23 + z * 9)) * Math.max(0, Math.sin(z * 14 - x * 6)) + 0.006 * Math.max(0, Math.sin(z * 31 + x * 11)) }), 'sheet');
      pillowAt(g, 'sheet', 0.1, 0.665, 0.7, 0.6, 0.13, 0.38, 0, 0.32, 0.05);
      add(g, drapeGeo('wb:rum:b', { w: 0.9, z0: -0.99, z1: -0.22, top: 0.606, drop: 0.17, nx: 10, nz: 9, blur: 2, wrinkle: 0.006, seed: 23,
        height: (x, z) => { const r = clamp01(1 - Math.abs(z + 0.42 - x * 0.35) / 0.2); return 0.15 * r * (0.6 + 0.4 * Math.sin(x * 9 + 1)) + 0.05 * clamp01(1 - Math.abs(z + 0.75) / 0.2); } }), COVER);
      // a corner of blanket trailing off the −X side
      bxm(g, COVER, 0.014, 0.34, 0.4, -0.47, 0.42, -0.52, 2.2, 0, 0, 0.06);
    },
    stripped(g) {
      mattress(g, 'mattress');
      if (o.pillow !== false) pillowAt(g, 'mattress', 0.06, 0.655, 0.7, 0.56, 0.12, 0.36, 0, 0.22, 0.03);
      bxm(g, 'blanket', 0.5, 0.05, 0.36, -0.12, 0.625, -0.72, 2.2, 0, 0.1, 0);
      bxm(g, 'sheet', 0.46, 0.035, 0.33, -0.1, 0.667, -0.71, 2.2, 0, 0.16, 0);
    },
    // "Too flat. Too neat. Two pillows." — a blanket squared off over two pillows laid end to end
    flat(g) {
      mattress(g);
      const mound = (x, z, cz) => { const ax = Math.abs(x) / 0.27, az = Math.abs(z - cz) / 0.3; return ax < 1 && az < 1 ? 0.115 * Math.pow((1 - ax * ax * ax * ax) * (1 - az * az * az * az), 0.5) : 0; };
      add(g, drapeGeo('wb:flat', { w: 0.9, z0: -0.99, z1: 0.985, top: 0.606, drop: 0.17, nx: 12, nz: 30, blur: 1, end1: true, wrinkle: 0.0006, seed: 2,
        height: (x, z) => Math.max(mound(x, z, 0.47), mound(x, z, -0.2)) }), COVER);
      add(g, drapeGeo('wb:flat:t', { w: 0.91, z0: 0.83, z1: 0.99, top: 0.6135, drop: 0.12, nx: 4, nz: 3, end0: false, end1: true, wrinkle: 0.0004, seed: 3 }), 'sheet');
    },
    // bed 9: the head end raised forty degrees, a pillow waiting on it, the covers turned back at the waist
    backrest(g, occupant) {
      bxm(g, 'sheet', 0.9, 0.17, 1.14, 0, 0.515, -0.42, 1.6);
      const b = new THREE.Group();
      b.position.set(0, 0.43, HINGE); b.rotation.x = -ANG;
      bxm(b, 'sheet', 0.9, 0.17, 0.86, 0, 0.085, 0.43, 1.6);
      bx(b, 'steel', 0.86, 0.014, 0.84, 0, -0.008, 0.43);
      pillowAt(b, 'sheet', 0, 0.225, 0.62, 0.6, 0.12, 0.36);
      g.add(b);
      // ratchet stay under the backrest
      for (const sx of [-1, 1]) rod(g, 'steel', sx * 0.3, 0.41, 0.95, sx * 0.3, 0.43 + Math.sin(ANG) * 0.6 - 0.02, HINGE + Math.cos(ANG) * 0.6, 0.011, 6);
      const legs = occupant ? (x, z) => (z < HINGE + 0.12 ? bodyHeight(x, z - 0.1, false) * 1.12 : 0) : null;
      add(g, drapeGeo('wb:back' + (occupant ? ':o' : ''), { w: 0.9, z0: -0.99, z1: 0.06, top: 0.606, drop: 0.17, nx: occupant ? 12 : 5, nz: occupant ? 20 : 7, blur: occupant ? 2 : 0, height: legs, wrinkle: 0.003, seed: 5 }), COVER);
      add(g, drapeGeo('wb:back:t' + (occupant ? ':o' : ''), { w: 0.91, z0: 0.0, z1: 0.14, top: occupant ? 0.626 : 0.614, drop: 0.12, nx: occupant ? 12 : 4, nz: 3, blur: occupant ? 2 : 0, end0: false, height: legs, wrinkle: 0.002, seed: 8 }), 'sheet');
      if (occupant === true) recliner(g, HINGE, ANG, { skin: o.skin !== undefined ? M(o.skin) : 'skin_pale', hair: o.hair === undefined ? 0x6a6c6a : o.hair, arms: occArms === 'none' ? false : occArms });
    },
  };

  const built = new Map();
  const holder = new THREE.Group();
  holder.userData.dynamic = true; holder.name = 'bedding';
  raw.add(holder);
  let state = null, railsAuto = true, rails = false, occupant = o.occupant === 'legs' ? 'legs' : !!o.occupant;
  let occArms = ['left', 'right', 'none'].includes(o.arms) ? o.arms : 'both';
  const keyOf = () => (state === 'backrest' ? 'backrest' + (occupant === true ? ':o:' + occArms : occupant === 'legs' ? ':l' : '') : state === 'occupied' && occupant === true ? 'sleeper' : state);
  const show = () => {
    const key = keyOf();
    if (!built.has(key)) {
      const g = new THREE.Group();
      if (state === 'backrest') BUILD.backrest(g, occupant || false);
      else BUILD[key](g);
      const pk = pack(g, 'bedding:' + key);
      holder.add(pk);
      built.set(key, pk);
    }
    for (const [k, g] of built) g.visible = k === key;
    if (railsAuto) rails = state === 'occupied' || state === 'backrest';
    railsUp.visible = rails; railsDown.visible = !rails;
  };
  const api = {
    /** 'made' | 'occupied' | 'rumpled' | 'stripped' | 'flat' | 'backrest' */
    setState(s) {
      const next = Object.prototype.hasOwnProperty.call(BUILD, s) && s !== 'sleeper' ? s : (s === 'empty' ? 'made' : null);
      if (!next) { warnOnce('bedstate:' + s, 'ward_bed has no state "' + s + '"'); return; }
      state = next; show();
    },
    /** Side rails up or down. Until this is called they follow the state (up for 'occupied' and 'backrest'). */
    setRails(v) { railsAuto = false; rails = !!v; railsUp.visible = rails; railsDown.visible = !rails; },
    /**
     * A built-in body, for beds no character lies in. 'occupied': true = a sleeper with the covers to the chin and
     * hair on the pillow. 'backrest': true = a faceless figure propped up with its arms on the covers
     * (opts.arms 'both' | 'left' | 'right' | 'none' — leave one off when a hand_rail prop plays that arm; the patient's
     * left is the bed's −X), 'legs' = only the shape of legs under the blanket (the view from that pillow). false = bedding only.
     */
    setOccupant(v, opts) { occupant = v === 'legs' ? 'legs' : !!v; if (opts && ['left', 'right', 'none', 'both'].includes(opts.arms)) occArms = opts.arms; if (state) show(); },
    get state() { return state; }, get rails() { return rails; }, get occupant() { return occupant; },
    /** Where things are, in the bed's own frame (head toward +Z). */
    info: { top: 0.6, rail: { ...BED_RAIL }, hinge: HINGE, angle: ANG, footboard: { z: -1.045, top: 0.84 }, headboard: { z: 1.045, top: 0.99 } },
  };
  const g = finish('ward_bed', raw, col(1.02, 2.14, 1.0), { api, top: 0.6 });
  api.setState(o.state ?? (o.stripped ? 'stripped' : 'made'));
  if (o.rails !== undefined) api.setRails(o.rails);
  return g;
}

/** Clipboard with an observation sheet (for ward_bed { chart: true }): board in the XY plane facing −Z. */
function clipboardAt(p, x, y, z, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.Group();
  bb(g, 'wood_desk', 0.235, 0.33, 0.006, 0, 0, 0);
  qd(g, textMatCached('wb:chart', chartLines({}, false), { style: 'chart', w: 256, h: 362, grime: 0.5 }), 0.205, 0.285, 0, 0.155, -0.0045, 0, PI, 0);
  bb(g, 'chrome', 0.11, 0.035, 0.012, 0, 0.292, -0.006);
  g.position.set(x, y, z); g.rotation.set(rx, ry, rz);
  p.add(g);
  return g;
}

/* ============================================================ the hand on the rail */

const skinLit = (color) => cached(own, 'skinlit:' + color, () => {
  const m = mat('skin').clone();
  m.color.set(color);
  if (m.emissive) { m.emissive.set(color); m.emissiveIntensity = 0.1; }       // it must read from the door, 6 m away
  m.name = 'props2:skinlit';
  return m;
});

function buildHandRail(o) {
  const raw = new THREE.Group();
  const side = o.side === 'right' ? -1 : 1;
  const skin = skinLit(num(o.skin, C2.okoro)), nail = gloss(new THREE.Color(num(o.skin, C2.okoro)).lerp(new THREE.Color(0xd8b8a0), 0.55).getHex(), 0.3);
  if (o.rail) {
    rod(raw, 'chrome', 0, 0, -0.35, 0, 0, 0.35, 0.013, 8);
    rod(raw, 'chrome', 0, -0.28, -0.35, 0, -0.28, 0.35, 0.011, 8);
    for (const z of [-0.35, 0, 0.35]) rod(raw, 'chrome', 0, -0.28, z, 0, 0, z, 0.008);
  }
  const root = new THREE.Group();
  root.scale.x = side; root.userData.dynamic = true; root.name = 'hand';
  raw.add(root);
  // hand frame: +Y along the fingers, +Z out of the back of the hand, +X toward the thumb (a left hand)
  const hand = new THREE.Group();
  root.add(hand);
  const palmG = new THREE.Group();
  pf(palmG, skin, 0.086, 0.094, 0.03, 0, 0.045, 0, 0, 0, 0, 0.5, 8, 5);
  pf(palmG, skin, 0.05, 0.05, 0.034, 0.024, 0.03, -0.006, 0, 0, 0.3, 0.6, 7, 5);       // ball of the thumb
  cyr(palmG, skin, 0.027, 0.03, 0, -0.006, 0, 0, 0, 0, 7, 0.85);                         // wrist
  for (let i = 0; i < 4; i++) sp(palmG, skin, 0.011, 0.009, 0.01, 0.031 - i * 0.0205, 0.09, 0.008, 6, 4);   // knuckles
  hand.add(pack(palmG, 'palm'));
  const FX = [0.031, 0.0105, -0.01, -0.0305], FL = [0.95, 1.0, 0.94, 0.78];
  const fingers = [];
  const seg1 = (L, r) => { const g = new THREE.Group(); cyr(g, skin, r, L, 0, L / 2, 0, 0, 0, 0, 6, 0.9); return pack(g); };
  const seg2 = (L, r) => {
    const g = new THREE.Group();
    cyr(g, skin, r * 0.9, L * 0.55, 0, L * 0.275, 0, 0, 0, 0, 6, 0.9);
    const tip = new THREE.Group(); tip.position.set(0, L * 0.55, 0); tip.rotation.x = -0.55;
    cyr(tip, skin, r * 0.8, L * 0.45, 0, L * 0.225, 0, 0, 0, 0, 6, 0.75);
    sp(tip, skin, r * 0.62, r * 0.62, r * 0.62, 0, L * 0.45, 0, 6, 4);
    bx(tip, nail, r * 1.05, L * 0.24, 0.002, 0, L * 0.31, r * 0.66);
    g.add(tip);
    sp(g, skin, r * 0.95, r * 0.95, r * 0.95, 0, 0, 0, 6, 4);
    return pack(g);
  };
  for (let i = 0; i < 4; i++) {
    const k = new THREE.Group(); k.position.set(FX[i], 0.09, 0.0);
    k.add(seg1(0.044 * FL[i], 0.0098));
    const j = new THREE.Group(); j.position.set(0, 0.044 * FL[i], 0);
    j.add(seg2(0.052 * FL[i], 0.0092));
    k.add(j); hand.add(k);
    fingers.push({ k, j });
  }
  const tk = new THREE.Group(); tk.position.set(0.04, 0.024, -0.006);
  tk.add(seg1(0.04, 0.0112));
  const tj = new THREE.Group(); tj.position.set(0, 0.04, 0);
  tj.add(seg2(0.04, 0.0105));
  tk.add(tj); hand.add(tk);
  // forearm + cuff: a separate piece swung between a fixed elbow and the moving wrist
  const armG = new THREE.Group();
  cyr(armG, skin, 0.03, 1, 0, 0.5, 0, 0, 0, 0, 8, 1.35);
  const arm = pack(armG, 'forearm');
  root.add(arm);
  const cuffG = new THREE.Group();
  cyr(cuffG, num(o.sleeve, 0xa9bcc0), 0.05, 0.12, 0, 0, 0, 0, 0, 0, 8, 0.92);
  const cuff = pack(cuffG, 'cuff');
  root.add(cuff);
  const ELBOW = new THREE.Vector3(0.34, -0.13, 0.13);

  // wrist poses: position, basis (X = thumb side, Y = fingers, Z = back of hand), finger curls [knuckle, joint], spread, thumb [swing, curl, joint]
  const basis = (xx, xy, xz, yx, yy, yz) => {
    const X = new THREE.Vector3(xx, xy, xz).normalize(), Y = new THREE.Vector3(yx, yy, yz).normalize(), Z = new THREE.Vector3().crossVectors(X, Y).normalize();
    Y.crossVectors(Z, X);
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
  };
  const POSES = {
    grip:   { p: [0.062, 0.029, 0.0], q: basis(0, 0, -1, -1, -0.02, 0), c: [1.12, 1.28], spread: 0.0, t: [0.3, 1.45, 0.8] },
    tight:  { p: [0.06, 0.036, 0.0], q: basis(0, 0, -1, -1, 0.14, 0), c: [1.32, 1.5], spread: 0.0, t: [0.25, 1.6, 1.1], tremor: 1 },
    open:   { p: [0.03, 0.13, -0.03], q: basis(1, 0.1, 0.25, -0.12, 1, 0.16), c: [-0.14, 0.1], spread: 0.3, t: [1.0, -0.15, 0.05] },
    clutch: { p: [0.035, 0.115, -0.03], q: basis(1, 0.1, 0.25, -0.2, 1, 0.1), c: [1.45, 1.55], spread: 0.0, t: [0.9, 0.5, 1.1], tremor: 0.5 },
    rest:   { p: [0.05, 0.022, 0.012], q: basis(0, -0.12, -1, -1, -0.5, 0.1), c: [0.5, 0.55], spread: 0.05, t: [0.5, 0.6, 0.4] },
  };
  const cur = { p: new THREE.Vector3(), q: new THREE.Quaternion(), c0: 0, c1: 0, spread: 0, t0: 0, t1: 0, t2: 0, tremor: 0 };
  let pose = 'grip', speed = 7, clock = 0, seq = null;
  const _d = new THREE.Vector3(), _mid = new THREE.Vector3(), _q = new THREE.Quaternion();
  const apply = () => {
    hand.position.copy(cur.p);
    hand.quaternion.copy(cur.q);
    if (cur.tremor > 0.01) { hand.position.y += Math.sin(clock * 41) * 0.0012 * cur.tremor; hand.position.z += Math.sin(clock * 33 + 1) * 0.001 * cur.tremor; }
    fingers.forEach((f, i) => {
      const stagger = 1 + (i - 1.5) * 0.05;
      f.k.rotation.set(-cur.c0 * stagger, 0, (i - 1.5) * -cur.spread);
      f.j.rotation.x = -cur.c1 * stagger;
    });
    tk.rotation.set(-cur.t1, 0, -cur.t0, 'ZXY');
    tj.rotation.x = -cur.t2;
    // forearm from the wrist back to the elbow
    _d.copy(ELBOW).sub(hand.position);
    const len = _d.length();
    arm.position.copy(hand.position); arm.scale.set(1, len, 1);
    arm.quaternion.setFromUnitVectors(_up, _d.normalize());
    cuff.position.copy(ELBOW).addScaledVector(_d, -0.05); cuff.quaternion.copy(arm.quaternion);
  };
  const snap = (name) => { const P = POSES[name]; cur.p.fromArray(P.p); cur.q.copy(P.q); cur.c0 = P.c[0]; cur.c1 = P.c[1]; cur.spread = P.spread; cur.t0 = P.t[0]; cur.t1 = P.t[1]; cur.t2 = P.t[2]; cur.tremor = P.tremor || 0; };
  const api = {
    /** 'grip' | 'tight' | 'open' (lifts off the rail, palm to the foot of the bed, fingers spread) | 'rest'; extra: 'clutch' (closes on nothing). */
    setPose(name, opts) {
      if (!POSES[name]) { warnOnce('handpose:' + name, 'hand_rail has no pose "' + name + '"'); return; }
      pose = name; seq = null;
      speed = opts && Number.isFinite(opts.speed) ? opts.speed : name === 'rest' ? 3 : name === 'open' ? 6 : 9;
      if (opts && opts.instant) { snap(name); apply(); }
    },
    /** The whole beat in one call: tighten, let go and open toward the door, close on nothing, rest (about 4.5 s). */
    release() { seq = { t: 0, i: -1, steps: [['tight', 0, 9], ['open', 1.1, 6], ['clutch', 2.4, 5], ['rest', 3.3, 2.6]] }; },
    get pose() { return pose; },
    hand: root,
  };
  const update = (dt) => {
    clock += dt;
    if (seq) {
      seq.t += dt;
      const nx = seq.steps[seq.i + 1];
      if (nx && seq.t >= nx[1]) { seq.i++; pose = nx[0]; speed = nx[2]; if (seq.i === seq.steps.length - 1) seq = null; }
    }
    const P = POSES[pose], k = 1 - Math.exp(-speed * dt);
    cur.p.lerp(_mid.fromArray(P.p), k); cur.q.slerp(P.q, k);
    cur.c0 = lerp(cur.c0, P.c[0], k); cur.c1 = lerp(cur.c1, P.c[1], k); cur.spread = lerp(cur.spread, P.spread, k);
    cur.t0 = lerp(cur.t0, P.t[0], k); cur.t1 = lerp(cur.t1, P.t[1], k); cur.t2 = lerp(cur.t2, P.t[2], k);
    cur.tremor = lerp(cur.tremor, P.tremor || 0, k);
    apply();
  };
  if (POSES[o.pose]) pose = o.pose;
  snap(pose); apply();
  return finish('hand_rail', raw, null, { api, update });
}

/* ==================================================== the curtain and its shadows */

/**
 * Cloth that is lit THROUGH. A double-sided Lambert material (so the torch and the room still light it) with one
 * extra term: on the side facing away from the lamp it glows with the lamp's colour, falling off from the point
 * nearest the lamp, darker where a pleat turns edge-on — and black wherever uSilMap says something stands between
 * the lamp and the cloth. uSilMap is a small render target the prop fills by drawing its "sources" in flat black
 * from the projector's point of view, so the shadows are real projections: they do not slide when the viewer moves.
 */
function silhouetteMaterial(color) {
  const white = cached(own, 'sil:white', () => { const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); t.needsUpdate = true; return t; });
  const cloth = canvasTex('r9cloth', 128, 256, (ctx, W, H) => {
    // a faded chintz somebody chose: cream slub, rosebuds, two satin bands; seen against the light the print goes dark
    ctx.fillStyle = '#e6d6b6'; ctx.fillRect(0, 0, W, H);
    const rng = makeRng(29);
    for (let x = 0; x < W; x++) { ctx.fillStyle = 'rgba(' + (rng() < 0.5 ? '120,90,50' : '255,245,220') + ',' + (0.03 + rng() * 0.07) + ')'; ctx.fillRect(x, 0, 1, H); }
    for (let i = 0; i < 260; i++) { ctx.fillStyle = 'rgba(110,80,40,0.1)'; ctx.fillRect(rng() * W, rng() * H, 3 + rng() * 9, 1); }
    for (let r = 0; r < 8; r++) for (let c = 0; c < 4; c++) {
      const x = (c + (r % 2) * 0.5 + 0.25) * W / 4, y = (r + 0.5) * H / 8;
      for (let ox = -W; ox <= W; ox += W) {
        ctx.fillStyle = 'rgba(96,120,78,0.6)';
        ctx.beginPath(); ctx.ellipse(x + ox - 5, y + 4, 5, 2.2, 0.6, 0, TAU); ctx.fill(); ctx.beginPath(); ctx.ellipse(x + ox + 5, y + 5, 5, 2.2, -0.7, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgba(176,96,100,0.7)'; ctx.beginPath(); ctx.arc(x + ox, y, 4.2, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgba(128,56,66,0.7)'; ctx.beginPath(); ctx.arc(x + ox + 0.8, y + 0.6, 1.9, 0, TAU); ctx.fill();
      }
    }
    for (const y of [H * 0.25, H * 0.75]) { ctx.fillStyle = 'rgba(150,104,70,0.4)'; ctx.fillRect(0, y - 5, W, 10); ctx.fillStyle = 'rgba(255,240,210,0.28)'; ctx.fillRect(0, y - 2, W, 2); }
  }, { repeat: true });
  const m = new THREE.MeshLambertMaterial({ map: cloth, color, side: THREE.DoubleSide });
  m.name = 'props2:silhouette';
  const u = {
    uSilMap: { value: white }, uSilMatrix: { value: new THREE.Matrix4() }, uSilLamp: { value: new THREE.Vector3() },
    uSilGlow: { value: new THREE.Color(0, 0, 0) }, uSilParams: { value: new THREE.Vector4(0.97, 6, 0.0015, 3) },
  };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSilW;\nvarying vec3 vSilN;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n\tvSilW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;\n\tvSilN = normalize( mat3( modelMatrix ) * objectNormal );');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D uSilMap;
uniform mat4 uSilMatrix;
uniform vec3 uSilLamp;
uniform vec3 uSilGlow;
uniform vec4 uSilParams;
varying vec3 vSilW;
varying vec3 vSilN;
float silLight( vec3 wp ) {
	vec4 c = uSilMatrix * vec4( wp, 1.0 );
	if ( c.w <= 0.0 ) return 1.0;
	vec2 uv = c.xy / c.w * 0.5 + 0.5;
	if ( uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 ) return 1.0;
	float r = uSilParams.z;
	float s = texture2D( uSilMap, uv ).r * 0.36;
	s += texture2D( uSilMap, uv + vec2( r, r * 0.6 ) ).r * 0.16;
	s += texture2D( uSilMap, uv + vec2( -r, -r * 0.6 ) ).r * 0.16;
	s += texture2D( uSilMap, uv + vec2( r * 0.6, -r ) ).r * 0.16;
	s += texture2D( uSilMap, uv + vec2( -r * 0.6, r ) ).r * 0.16;
	return s;
}`)
      .replace('#include <opaque_fragment>', `{
	vec3 silTo = uSilLamp - vSilW;
	float silD = max( length( silTo ), 0.001 );
	vec3 silN = normalize( vSilN ) * ( gl_FrontFacing ? 1.0 : -1.0 );
	float silFace = dot( silN, silTo / silD );
	float silShade = ( 1.0 - silLight( vSilW ) ) * uSilParams.x;
	float silFall = pow( clamp( uSilParams.w / silD, 0.0, 1.0 ), uSilParams.y );
	float silFold = 0.5 + 0.5 * abs( silFace );
	vec3 silThrough = uSilGlow * diffuseColor.rgb * silFall * silFold * ( 1.0 - silShade );
	float silBack = smoothstep( 0.08, -0.08, silFace );
	outgoingLight = mix( outgoingLight * ( 1.0 - 0.75 * silShade ), outgoingLight * ( 1.0 - 0.85 * silShade ) + silThrough, silBack );
}
#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'props2-silhouette';
  return { material: m, uniforms: u, white };
}

const silhouetteFlat = () => new THREE.MeshBasicMaterial({ color: 0x000000, fog: false, side: THREE.DoubleSide });
function buildCurtainSilhouette(o) {
  const raw = new THREE.Group();
  const w = clamp(num(o.w, 3.95), 0.6, 8), ceil = ceilOf(o), yT = Math.min(num(o.h, 2.18), ceil - 0.02), yB = num(o.bottom, 0.28), side = o.side === 'right' ? -1 : 1;
  bx(raw, 'steel', w, 0.03, 0.028, 0, yT + 0.015, 0);
  const n = Math.max(2, Math.round(w / 1.3) + 1);
  for (let i = 0; i < n; i++) hanger(raw, lerp(-w / 2 + 0.06, w / 2 - 0.06, i / (n - 1)), 0, yT + 0.03, ceil);
  const sil = silhouetteMaterial(num(o.color, 0xffffff));
  const cloth = makeCloth([{ len: w - 0.04, at(s, out) { out[0] = side * (-w / 2 + 0.02 + s); out[1] = 0; out[2] = 0; out[3] = 1; } }], yT - 0.005, yB, sil.material);
  cloth.mesh.castShadow = false;
  raw.add(cloth.mesh);
  const c = curtainApi(cloth, o.open);

  const low = !('roughness' in mat('white'));                          // the library is on its Lambert (low) tier
  const TW = low ? 512 : 1024, TH = low ? 256 : 512;
  let rt = null;
  const U = sil.uniforms, P = U.uSilParams.value;
  const lampLocal = new THREE.Vector3().fromArray(Array.isArray(o.lamp) ? o.lamp : [0, 1.05, 3.6]);
  let lampWorld = null, projWorld = null, projLocal = Array.isArray(o.projector) ? new THREE.Vector3().fromArray(o.projector) : null;
  let level = 1, sources = [];
  const glowCol = new THREE.Color(num(o.glowColor, 0xffa85a)), glowK = num(o.glow, 1.3);
  P.x = clamp01(num(o.shadow, 0.97)); P.y = num(o.spot, 6); P.z = num(o.soft, 1) * 1.6 / TW;
  const silScene = new THREE.Scene();
  silScene.background = new THREE.Color(0xffffff);
  silScene.overrideMaterial = silhouetteFlat();
  silScene.matrixWorldAutoUpdate = false;
  const cam = new THREE.PerspectiveCamera(), ocam = new THREE.OrthographicCamera();
  cam.matrixAutoUpdate = ocam.matrixAutoUpdate = false;
  const _n = new THREE.Vector3(), _c = new THREE.Vector3(), _p = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(0, 1, 0), _m = new THREE.Matrix4(), _l = new THREE.Vector3();
  const hidden = [];
  let busy = false, lastSig = NaN;
  const _fr = new THREE.Frustum(), _bx = new THREE.Box3();
  // level.js keeps the look of a still live part in its room's batch and leaves the mesh itself in place on layer 31
  // (LIVE_LAYER), undrawn: the projector must still see it, or a patient / drip stand that settles loses its shadow
  cam.layers.enable(31); ocam.layers.enable(31);
  const mesh = cloth.mesh;
  const frame = (renderer) => {
    // the cloth's plane in world space
    const mw = mesh.matrixWorld;
    _x.setFromMatrixColumn(mw, 0).normalize(); _n.setFromMatrixColumn(mw, 2).normalize();
    _c.set(0, (yT + yB) / 2, 0).applyMatrix4(mw);
    // where the glow is hottest
    if (lampWorld) _l.copy(lampWorld); else _l.copy(lampLocal).applyMatrix4(mw);
    U.uSilLamp.value.copy(_l);
    P.w = Math.max(0.2, Math.abs(_p.copy(_l).sub(_c).dot(_n)));
    U.uSilGlow.value.copy(glowCol).multiplyScalar(glowK * level);
    const live = level > 0.001 ? sources.filter((s) => { for (let q = s; q; q = q.parent) if (!q.visible) return false; return true; }) : [];
    if (!live.length || !renderer || busy) { if (!live.length) U.uSilMap.value = sil.white; return; }
    // projector: a point (true shadow play, things nearer the lamp loom larger) or straight through the cloth (1 : 1)
    const hw = w / 2 + 0.1, hh = (yT - yB) / 2 + 0.06;
    let pc;
    if (projWorld || projLocal) {
      if (projWorld) _p.copy(projWorld); else _p.copy(projLocal).applyMatrix4(mw);
      const sgn = Math.sign(_p.clone().sub(_c).dot(_n)) || 1;
      const D = Math.max(0.3, Math.abs(_p.clone().sub(_c).dot(_n)));
      // camera at the projector, looking square at the cloth; off-axis frustum that exactly frames it
      const zc = _n.clone().multiplyScalar(sgn), xc = new THREE.Vector3().crossVectors(_y, zc).normalize();
      _m.makeBasis(xc, _y, zc).setPosition(_p);
      const dx = _c.clone().sub(_p).dot(xc), dy = _c.y - _p.y, near = 0.05, k = near / D;
      cam.projectionMatrix.makePerspective((dx - hw) * k, (dx + hw) * k, (dy + hh) * k, (dy - hh) * k, near, D);
      cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
      pc = cam;
    } else {
      const sgn = Math.sign(_p.copy(_l).sub(_c).dot(_n)) || 1, D = 8;
      const zc = _n.clone().multiplyScalar(sgn), xc = new THREE.Vector3().crossVectors(_y, zc).normalize();
      _m.makeBasis(xc, _y, zc).setPosition(_p.copy(_c).addScaledVector(zc, D));
      ocam.projectionMatrix.makeOrthographic(-hw, hw, hh, -hh, 0.01, D);
      ocam.projectionMatrixInverse.copy(ocam.projectionMatrix).invert();
      pc = ocam;
    }
    pc.matrix.copy(_m); pc.matrixWorld.copy(_m); pc.matrixWorldInverse.copy(_m).invert();
    U.uSilMatrix.value.multiplyMatrices(pc.projectionMatrix, pc.matrixWorldInverse);
    // only what stands in the projector's beam casts (a character who has walked off is not drawn, nor hashed), and
    // the shadows are drawn again only when something in the beam moved: a still scene costs no draw calls at all
    _fr.setFromProjectionMatrix(U.uSilMatrix.value);
    for (let i = live.length - 1; i >= 0; i--) {
      live[i].updateWorldMatrix(true, true);
      _bx.setFromObject(live[i]);                    // (geometry bounding boxes, so a reaching arm still counts)
      if (_bx.isEmpty() || !_fr.intersectsBox(_bx)) live.splice(i, 1);
    }
    if (!live.length) { U.uSilMap.value = sil.white; lastSig = NaN; return; }
    let sig = live.length * 1013, k = 0;
    const e0 = U.uSilMatrix.value.elements;
    for (let j = 0; j < 16; j++) sig += e0[j] * (j + 1.7);
    for (const s of live) s.traverseVisible((q) => {
      if (!q.isMesh) return;
      const e = q.matrixWorld.elements, f = 1 + (++k % 11) * 0.013;
      sig += f * (e[0] * 1.3 + e[1] * 2.1 + e[2] * 3.7 + e[4] * 4.3 + e[5] * 5.9 + e[6] * 6.1 + e[8] * 7.7 + e[9] * 8.3 + e[10] * 9.1 + e[12] * 11.3 + e[13] * 13.7 + e[14] * 17.9) + (q.geometry ? q.geometry.id * 0.37 : 0);
    });
    sig += k * 7.31;
    if (rt && Math.abs(sig - lastSig) <= 1e-7 * (1 + Math.abs(sig))) { U.uSilMap.value = rt.texture; return; }
    lastSig = sig;
    if (!rt) {
      rt = new THREE.WebGLRenderTarget(TW, TH, { depthBuffer: true, samples: low ? 0 : 4 });
      rt.texture.name = 'props2:silhouette'; rt.texture.generateMipmaps = false;
    }
    // things that are light, not matter, must not cast: glow quads, sprites, additive materials
    hidden.length = 0;
    for (const s of live) {
      s.updateWorldMatrix(true, true);
      s.traverse((q) => { if (q.visible && (q.isSprite || q.userData.glow || (q.material && q.material.blending === THREE.AdditiveBlending))) { q.visible = false; hidden.push(q); } });
    }
    busy = true;
    const prevRT = renderer.getRenderTarget(), prevXr = renderer.xr.enabled, prevShadow = renderer.shadowMap.autoUpdate;
    renderer.xr.enabled = false; renderer.shadowMap.autoUpdate = false;
    silScene.children = live;
    renderer.setRenderTarget(rt);
    renderer.state.buffers.depth.setMask(true);
    if (renderer.autoClear === false) renderer.clear();
    renderer.render(silScene, pc);
    silScene.children = [];
    renderer.xr.enabled = prevXr; renderer.shadowMap.autoUpdate = prevShadow;
    renderer.setRenderTarget(prevRT);
    for (const q of hidden) q.visible = true;
    busy = false;
    U.uSilMap.value = rt.texture;
  };
  let lastTick = -1;
  mesh.onBeforeRender = (renderer) => {
    // keep the cloth moving even if nobody calls update (it is cheap, and a curtain that never opens is a soft-lock)
    const t = G.time || 0;
    if (lastTick >= 0 && t - lastTick > 0.25 && G.dt > 0) c.update(Math.min(0.05, G.dt));
    frame(renderer);
  };
  const api = Object.assign(c.api, {
    /** Object3Ds that stand between the lamp and the cloth and should throw shadows on it (characters' groups, the bed, a drip stand…). */
    setSources(list) { sources = (Array.isArray(list) ? list : list ? [list] : []).filter((s) => s && s.isObject3D); },
    addSource(obj) { if (obj && obj.isObject3D && !sources.includes(obj)) sources.push(obj); },
    removeSource(obj) { const i = sources.indexOf(obj); if (i >= 0) sources.splice(i, 1); },
    /** World position of the real lamp: the cloth glows hottest nearest to it. null = the built-in default behind the cloth. */
    setLamp(v) { lampWorld = v ? new THREE.Vector3(v.x, v.y, v.z) : null; },
    /**
     * World position the shadows are thrown from. null (default) = straight through the cloth, every shadow life-size.
     * Put it at lamp height 10–14 m behind the cloth for shadows that loom ~1.25x; the real lamp position gives
     * giant, physically true shadows (anything 1.5 m from the lamp is magnified three times).
     */
    setProjector(v) { projWorld = v ? new THREE.Vector3(v.x, v.y, v.z) : null; if (!v) projLocal = null; },
    /** 0..1: follow the lamp's fixture. At 0 it is an ordinary curtain. */
    setLevel(v) { level = clamp01(num(v, 0)); },
    /** 0..1: how black the shadows are. */
    setShadow(v) { P.x = clamp01(num(v, 0.97)); },
    material: sil.material,
    /** Free the render target (the prop is being thrown away). */
    dispose() { if (rt) rt.dispose(); rt = null; U.uSilMap.value = sil.white; sil.material.dispose(); },
  });
  Object.defineProperties(api, {
    level: { get: () => level, enumerable: true }, sources: { get: () => sources.slice(), enumerable: true },
    /** The shadow render target (null until something has cast a shadow). */
    target: { get: () => rt, enumerable: true },
  });
  const update = (dt) => { lastTick = G.time || 0; c.update(dt); };
  if (o.level !== undefined) api.setLevel(o.level);
  return finish('curtain_silhouette', raw, null, { api, update });
}

/* ============================================================= the pretty things */

function shadeTex(key, fringe) {
  return canvasTex('shade:' + key, 128, 64, (ctx, W, H) => {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#c98a3c'); g.addColorStop(0.3, '#ffd28a'); g.addColorStop(0.62, '#ffe2a8'); g.addColorStop(1, '#d99a48');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // pleats (or the slub of a linen drum)
    for (let x = 0; x < W; x += fringe ? 8 : 2) { ctx.fillStyle = 'rgba(120,60,10,' + (fringe ? 0.22 : 0.08 + ((x * 7) % 5) * 0.02) + ')'; ctx.fillRect(x, 0, fringe ? 1.5 : 1, H); if (fringe) { ctx.fillStyle = 'rgba(255,240,200,0.2)'; ctx.fillRect(x + 3, 0, 2, H); } }
    ctx.fillStyle = 'rgba(110,50,20,0.55)'; ctx.fillRect(0, 0, W, 4); ctx.fillRect(0, H - 5, W, 5);
    if (fringe) { ctx.fillStyle = 'rgba(150,60,50,0.45)'; for (let x = 4; x < W; x += 16) { ctx.beginPath(); ctx.arc(x, H * 0.55, 4, 0, TAU); ctx.fill(); } }
  }, { repeat: true });
}
function fringeTex() {
  return alphaTex('fringe', 128, 32, (ctx, W, H) => {
    const rng = makeRng(8);
    for (let x = 0; x < W; x += 4) {
      const l = H * (0.72 + rng() * 0.28);
      ctx.fillStyle = rng() < 0.5 ? '#e8b060' : '#c98a3c';
      ctx.fillRect(x + rng(), 0, 2.2, l);
      ctx.beginPath(); ctx.arc(x + 1.4, l, 1.9, 0, TAU); ctx.fill();
    }
    ctx.fillStyle = '#a8662c'; ctx.fillRect(0, 0, W, 4);
  }, { repeat: true });
}

function lampBuilder(type, o, { fringe, shadeR, shadeTop, shadeH, baseColor, stemH }) {
  const raw = new THREE.Group();
  const warm = num(o.color, C2.warm);
  // base: foot, turned body, brass neck, the lampholder
  const body = gloss(num(o.base, baseColor), 0.3);
  cy(raw, 'brass', 0.062, 0.012, 0, 0, 0, 14, 0.9);
  if (fringe) {
    sp(raw, body, 0.058, 0.07, 0.058, 0, 0.082, 0, 12, 8);
    sp(raw, body, 0.036, 0.04, 0.036, 0, 0.165, 0, 10, 6);
  } else {
    cy(raw, body, 0.05, stemH - 0.03, 0, 0.012, 0, 12, 0.72);
  }
  cy(raw, 'brass', 0.014, 0.07, 0, stemH - 0.03, 0, 8);
  cy(raw, 'brass', 0.02, 0.03, 0, stemH + 0.03, 0, 8);
  pipe(raw, 0x3a2a20, [[0.03, 0.006, 0.05], [0.06, 0.004, 0.12], [0.03, 0.004, 0.22]], 0.003, 5);
  const sy = stemH + 0.03;                                               // bottom of the shade
  const sm = new THREE.MeshBasicMaterial({ map: shadeTex(fringe ? 'f' : 'd', fringe), side: THREE.DoubleSide });
  const g = cached(geos, 'shadeg:' + shadeTop, () => { const cg = new THREE.CylinderGeometry(shadeTop, 1, 1, 20, 1, true); const uv = cg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 3); return cg; });
  const shade = new THREE.Mesh(g, sm);
  shade.scale.set(shadeR, shadeH, shadeR); shade.position.set(0, sy + shadeH / 2, 0);
  dyn(shade, 'shade');
  raw.add(shade);
  let fr_ = null, fm = null;
  if (fringe) {
    fm = new THREE.MeshBasicMaterial({ map: fringeTex(), transparent: true, alphaTest: 0.35, side: THREE.DoubleSide });
    const fg = cached(geos, 'fringeg', () => { const cg = new THREE.CylinderGeometry(1, 1, 1, 20, 1, true); const uv = cg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 4); return cg; });
    fr_ = new THREE.Mesh(fg, fm);
    fr_.scale.set(shadeR * 1.01, 0.05, shadeR * 1.01); fr_.position.set(0, sy - 0.022, 0);
    dyn(fr_, 'fringe');
    raw.add(fr_);
  }
  const bm = new THREE.MeshBasicMaterial({ color: warm });
  const bulb = dyn(sp(raw, bm, 0.028, 0.036, 0.028, 0, sy + shadeH * 0.45, 0, 8, 6), 'bulb');
  bulb.castShadow = false;
  const hm = new THREE.SpriteMaterial({ map: glowTexture(), color: warm, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false });
  const aura = new THREE.Sprite(hm);
  aura.position.set(0, sy + shadeH * 0.5, 0); aura.scale.set(shadeR * 7.5, shadeR * 7.5, 1); aura.renderOrder = 4;
  aura.userData.dynamic = true; aura.userData.glow = true;
  raw.add(aura);
  const pm = glowMat(warm, 0.5, true);
  const pool = glow(raw, pm, shadeR * 6.5, shadeR * 6.5, 0, 0.004, 0, -PI / 2, 0, 0);
  const base = new THREE.Color(warm);
  let level = 1;
  const api = {
    /** 0 dark .. 1 lit (follow the fixture's onLevel). */
    setLevel(v) {
      level = Math.max(0, num(v, 0));
      const k = Math.min(1.5, level);
      sm.color.setScalar(0.1 + 1.55 * k);
      if (fm) fm.color.setScalar(0.16 + 0.9 * k);
      bm.color.copy(base).multiplyScalar(0.1 + 2.2 * k);
      hm.opacity = 0.4 * k; pm.opacity = 0.5 * k;
      aura.visible = pool.visible = level > 0.01;
    },
    setOn(v) { api.setLevel(v ? 1 : 0); },
    get level() { return level; }, get on() { return level > 0.01; },
    /** The bulb mesh: getWorldPosition() of it is where the fixture belongs. */
    bulb, shade,
  };
  api.setLevel(o.on === false ? 0 : num(o.level, 1));
  return finish(type, raw, null, { api });
}
const buildLampFringed = (o) => lampBuilder('lamp_fringed', o, { fringe: true, shadeR: 0.15, shadeTop: 0.52, shadeH: 0.17, baseColor: 0xd9c9a4, stemH: 0.24 });
const buildTableLamp = (o) => lampBuilder('table_lamp', o, { fringe: false, shadeR: 0.14, shadeTop: 0.86, shadeH: 0.18, baseColor: 0x6f8a94, stemH: 0.26 });

function buildRadioValve(o) {
  const raw = new THREE.Group();
  const W = 0.46, H = 0.3, D = 0.2;
  // walnut cabinet with rounded shoulders on a plinth; cloth grille behind three bars; a lit dial and two knobs
  bb(raw, C2.bakelite, W - 0.03, 0.02, D - 0.02, 0, 0, 0);
  pf(raw, 'wood_dark', W, H, D, 0, 0.02 + H / 2, 0, 0, 0, 0, 0.28, 12, 7).geometry = gPuffM(0.28, 12, 7, 1, 1, 'xy');
  qd(raw, litCached('valvecloth', () => canvasTex('valvecloth', 64, 64, (ctx, w, h) => {
    ctx.fillStyle = '#8a6a3c'; ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 2) for (let x = (y / 2) % 2; x < w; x += 2) { ctx.fillStyle = (x + y) % 4 ? 'rgba(60,40,16,0.5)' : 'rgba(210,180,110,0.35)'; ctx.fillRect(x, y, 1, 1); }
  }), 0.95), 0.2, 0.19, 0.09, 0.19, -D / 2 - 0.0012, 0, PI, 0);
  for (let i = 0; i < 3; i++) bx(raw, 'wood_dark', 0.016, 0.2, 0.012, 0.03 + i * 0.06, 0.19, -D / 2 - 0.004);
  bx(raw, 'brass', 0.215, 0.006, 0.006, 0.09, 0.29, -D / 2 - 0.002); bx(raw, 'brass', 0.215, 0.006, 0.006, 0.09, 0.09, -D / 2 - 0.002);
  const dialT = canvasTex('valvedial', 128, 96, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h * 0.9, 4, w / 2, h * 0.9, w * 0.8);
    g.addColorStop(0, '#fff0c0'); g.addColorStop(0.5, '#f0b860'); g.addColorStop(1, '#a8601c');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#3a1c08'; ctx.fillStyle = '#3a1c08'; ctx.lineWidth = 1.2;
    for (const r of [0.5, 0.68]) { ctx.beginPath(); ctx.arc(w / 2, h * 0.95, w * r, PI * 1.12, PI * 1.88); ctx.stroke(); }
    ctx.font = '700 8px Georgia, serif'; ctx.textAlign = 'center';
    ['LIGHT', 'HOME', 'THIRD', 'HILVERSUM', 'ATHLONE'].forEach((s, i) => { const a = PI * (1.16 + i * 0.17); ctx.save(); ctx.translate(w / 2 + Math.cos(a) * w * 0.59, h * 0.95 + Math.sin(a) * w * 0.59); ctx.rotate(a + PI / 2); ctx.fillText(s, 0, 2); ctx.restore(); });
    for (let i = 0; i <= 24; i++) { const a = PI * (1.12 + i / 24 * 0.76); ctx.beginPath(); ctx.moveTo(w / 2 + Math.cos(a) * w * 0.68, h * 0.95 + Math.sin(a) * w * 0.68); ctx.lineTo(w / 2 + Math.cos(a) * w * (i % 4 ? 0.71 : 0.74), h * 0.95 + Math.sin(a) * w * (i % 4 ? 0.71 : 0.74)); ctx.stroke(); }
    ctx.strokeStyle = '#a01810'; ctx.lineWidth = 2; const an = PI * 1.37; ctx.beginPath(); ctx.moveTo(w / 2, h * 0.95); ctx.lineTo(w / 2 + Math.cos(an) * w * 0.74, h * 0.95 + Math.sin(an) * w * 0.74); ctx.stroke();
  });
  const dm = new THREE.MeshBasicMaterial({ map: dialT });
  bx(raw, 'brass', 0.158, 0.118, 0.006, -0.125, 0.215, -D / 2 - 0.001);
  const dial = dyn(qd(raw, dm, 0.145, 0.105, -0.125, 0.215, -D / 2 - 0.0045, 0, PI, 0), 'dial');
  for (const x of [-0.165, -0.085]) { cyr(raw, C2.bakelite, 0.019, 0.02, x, 0.105, -D / 2 - 0.01, PI / 2, 0, 0, 12); cyr(raw, 'brass', 0.006, 0.004, x, 0.105, -D / 2 - 0.021, PI / 2, 0, 0, 8); }
  const gm = glowMat(0xffb24a, 0.3, true);
  const hq = glow(raw, gm, 0.5, 0.42, -0.125, 0.215, -D / 2 - 0.03, 0, PI, 0);
  let level = 1;
  const api = {
    /** The dial lamp: 0 = cold set, 1 = glowing (it is always playing, very quietly). */
    setLevel(v) { level = clamp01(num(v, 0)); dm.color.setScalar(0.12 + 1.5 * level); gm.opacity = 0.3 * level; hq.visible = level > 0.01; },
    setOn(v) { api.setLevel(v ? 1 : 0); },
    get on() { return level > 0.01; }, get level() { return level; },
    dial,
  };
  api.setLevel(o.on === false ? 0 : num(o.level, 1));
  return finish('radio_valve', raw, null, { api });
}

function photoTex(key) {
  const made = own.has('tex:photo:' + key);
  const t = canvasTex('photo:' + key, 384, 512, (ctx, W4, H4) => {
    ctx.scale(2, 2);
    const W2 = W4 / 2, H2 = H4 / 2, W = W2 / 2, H = H2 / 2; ctx.scale(2, 2);
    // a 1980s flash snapshot gone magenta: a ward corridor, a small woman in a domestic's tabard, her face nearly burnt out
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#5a4638'); g.addColorStop(0.55, '#8a6a52'); g.addColorStop(1, '#4a3a30');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#6c7a66'; ctx.fillRect(0, H * 0.5, W, H * 0.22);                    // the dado behind her
    ctx.fillStyle = '#3a2e28'; ctx.fillRect(W * 0.72, H * 0.1, W * 0.22, H * 0.7);       // a doorway
    ctx.fillStyle = 'rgba(255,244,214,0.10)'; ctx.fillRect(W * 0.75, H * 0.13, W * 0.16, H * 0.3);
    // her: jumper, neck, a blue-check tabard with a white binding, arms folded, a dark set perm
    const X = (x) => W * x, Y = (y) => H * y;
    const shape = (fill, pts) => { ctx.fillStyle = fill; ctx.beginPath(); ctx.moveTo(X(pts[0]), Y(pts[1])); for (let i = 2; i < pts.length; i += 4) ctx.quadraticCurveTo(X(pts[i]), Y(pts[i + 1]), X(pts[i + 2]), Y(pts[i + 3])); ctx.closePath(); ctx.fill(); };
    ctx.fillStyle = 'rgba(20,12,10,0.35)'; ctx.beginPath(); ctx.ellipse(X(0.5), Y(0.62), X(0.27), Y(0.4), 0, 0, TAU); ctx.fill();   // the flash throws her shadow on the wall
    shape('#8c6f72', [0.36, 0.45, 0.24, 0.47, 0.2, 0.56, 0.15, 0.68, 0.17, 0.78, 0.2, 0.84, 0.28, 0.82, 0.28, 0.95, 0.27, 1.02, 0.44, 1.02, 0.63, 1.02, 0.61, 0.95, 0.61, 0.82, 0.69, 0.84, 0.72, 0.78, 0.73, 0.68, 0.68, 0.56, 0.64, 0.47, 0.52, 0.45, 0.44, 0.48, 0.36, 0.45]);
    shape('#d8b09a', [0.4, 0.38, 0.4, 0.45, 0.36, 0.46, 0.44, 0.52, 0.52, 0.46, 0.48, 0.45, 0.48, 0.38, 0.44, 0.4, 0.4, 0.38]);
    ctx.save();
    ctx.beginPath(); ctx.moveTo(X(0.34), Y(0.46)); ctx.quadraticCurveTo(X(0.44), Y(0.6), X(0.54), Y(0.46)); ctx.lineTo(X(0.6), Y(0.52)); ctx.lineTo(X(0.61), Y(1.02)); ctx.lineTo(X(0.27), Y(1.02)); ctx.lineTo(X(0.28), Y(0.52)); ctx.closePath(); ctx.clip();
    ctx.fillStyle = '#6f88ad'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(232,236,246,0.42)';
    for (let i = 0; i < 40; i++) { ctx.fillRect(X(0.25) + i * 2.2, 0, 1, H); ctx.fillRect(0, Y(0.44) + i * 2.2, W, 1); }
    const sh = ctx.createLinearGradient(X(0.26), 0, X(0.62), 0); sh.addColorStop(0, 'rgba(20,16,30,0.5)'); sh.addColorStop(0.35, 'rgba(20,16,30,0)'); sh.addColorStop(1, 'rgba(20,16,30,0.45)');
    ctx.fillStyle = sh; ctx.fillRect(0, 0, W, H);
    ctx.restore();
    ctx.strokeStyle = '#e6ddd0'; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(X(0.34), Y(0.46)); ctx.quadraticCurveTo(X(0.44), Y(0.6), X(0.54), Y(0.46)); ctx.stroke();
    shape('#7d6266', [0.17, 0.72, 0.26, 0.69, 0.42, 0.72, 0.58, 0.73, 0.62, 0.77, 0.6, 0.81, 0.42, 0.8, 0.24, 0.82, 0.17, 0.72]);
    shape('#94777a', [0.72, 0.7, 0.62, 0.68, 0.44, 0.73, 0.32, 0.75, 0.27, 0.78, 0.36, 0.83, 0.5, 0.81, 0.68, 0.82, 0.72, 0.7]);
    ctx.fillStyle = '#e0bba6'; ctx.beginPath(); ctx.ellipse(X(0.29), Y(0.775), X(0.045), Y(0.022), -0.2, 0, TAU); ctx.fill(); ctx.beginPath(); ctx.ellipse(X(0.6), Y(0.745), X(0.045), Y(0.02), 0.3, 0, TAU); ctx.fill();
    ctx.fillStyle = '#2e211c';
    for (let i = 0; i < 26; i++) { const t = -0.2 + i / 25 * (PI + 0.4); ctx.beginPath(); ctx.arc(X(0.44) - Math.cos(t) * X(0.115), Y(0.325) - Math.sin(t) * Y(0.095) + Y(0.02), X(0.045) + (i % 3), 0, TAU); ctx.fill(); }
    ctx.fillStyle = '#e8c6b2'; ctx.beginPath(); ctx.ellipse(X(0.44), Y(0.345), X(0.095), Y(0.09), 0, 0, TAU); ctx.fill();
    // where the face should be: the flash
    const f = ctx.createRadialGradient(X(0.44), Y(0.34), 1, X(0.44), Y(0.34), X(0.19));
    f.addColorStop(0, 'rgba(255,255,250,1)'); f.addColorStop(0.42, 'rgba(255,250,240,0.95)'); f.addColorStop(1, 'rgba(255,240,220,0)');
    ctx.fillStyle = f; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(200,90,110,0.16)'; ctx.fillRect(0, 0, W, H);                    // the dyes have shifted
    ctx.strokeStyle = '#f2ecdc'; ctx.lineWidth = 6; ctx.strokeRect(0, 0, W, H);
  });
  if (!made) developPrint(t, key);
  return t;
}
/** The print itself (11 KB); the drawing above stands in for it until it has come, and gives way only where nobody can see it. */
function developPrint(t, key) {
  const img = new Image();
  img.onload = () => {
    const swap = () => {
      if (own.get('tex:photo:' + key) !== t) return;
      const f = G.render && G.render.fx;
      if (!(G.debug || G.state === 'boot' || G.state === 'menu' || (f && f.fade > 0.98) || (G.story && G.story.cardUp))) { setTimeout(swap, 100); return; }
      const c = t.image.getContext('2d'); c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(img, 0, 0, t.image.width, t.image.height);
      t.needsUpdate = true;
    };
    swap();
  };
  img.src = new URL('../assets/people/' + key + '.webp', import.meta.url).href;
}

function buildPhotoFrame(o) {
  const raw = new THREE.Group();
  const w = num(o.w, 0.14), h = num(o.h, 0.185), wall = !!o.wall;
  const g = new THREE.Group();
  bx(g, 'brass', w + 0.022, h + 0.022, 0.012, 0, h / 2 + 0.011, 0.006);
  qd(g, litCached('photo', () => photoTex('rosa'), 0.35), w, h, 0, h / 2 + 0.011, -0.0005, 0, PI, 0);
  bx(g, 'black', w + 0.016, h + 0.016, 0.004, 0, h / 2 + 0.011, 0.014);
  if (wall) { g.position.set(0, wallY(o, 1.5) - h / 2, -0.016); }
  else {
    g.rotation.x = -0.2;                                                                     // leaning back on its strut
    bx(raw, 'black', 0.03, h * 0.8, 0.003, 0, h * 0.4, 0.055, 0.42, 0, 0);
  }
  raw.add(g);
  return finish('photo_frame', raw, null);
}

function buildArmchair(o) {
  const raw = new THREE.Group();
  const fab = woolMat(num(o.color, C2.rose)), dk = woolMat(C2.roseDk);
  const P = (m, w, h, d, x, y, z, rx = 0, e = 0.5) => { const p = pf(raw, m, w, h, d, x, y, z, rx, 0, 0, e, 10, 6); p.geometry = gPuffM(e, 10, 6, Math.max(1, Math.round(w * 4)), Math.max(1, Math.round(Math.max(h, d) * 4)), h > d ? 'xy' : 'xz'); return p; };
  // turned legs, sprung seat frame, a fat cushion, a high buttoned back, rolled arms. The sitter looks toward −Z.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) cy(raw, 'wood_dark', 0.024, 0.16, sx * 0.3, 0, sz * 0.3 + 0.02, 8, sz < 0 ? 1.4 : 1.1);
  P(dk, 0.74, 0.16, 0.74, 0, 0.23, 0.02, 0, 0.3);
  P(fab, 0.56, 0.15, 0.6, 0, 0.375, -0.04, 0, 0.5);
  P(fab, 0.62, 0.72, 0.17, 0, 0.7, 0.33, 0.14, 0.45);
  P(fab, 0.5, 0.2, 0.1, 0, 0.99, 0.385, 0.14, 0.7);                                     // head roll
  for (const sx of [-1, 1]) {
    P(fab, 0.14, 0.36, 0.7, sx * 0.34, 0.42, 0.0, 0, 0.4);
    const roll = cyr(raw, fab, 0.085, 0.7, sx * 0.34, 0.6, 0.0, PI / 2, 0, 0, 10);
    roll.geometry = cached(geos, 'armroll', () => { const cg = new THREE.CylinderGeometry(1, 1, 1, 10); const uv = cg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2, uv.getY(i) * 3); return cg; });
    cyr(raw, 'wood_dark', 0.03, 0.012, sx * 0.34, 0.6, -0.353, PI / 2, 0, 0, 10);
  }
  for (const [bx_, by] of [[-0.14, 0.6], [0.14, 0.6], [0, 0.78], [-0.14, 0.92], [0.14, 0.92]]) sp(raw, C2.roseDk, 0.012, 0.012, 0.008, bx_, by, 0.248 + (by - 0.3) * 0.141, 6, 4);
  if (o.antimacassar !== false) {
    // the lace square over the head roll
    const lace = cached(own, 'lace', () => litTex(canvasTex('lace', 64, 64, (ctx, w, h) => {
      ctx.fillStyle = '#e6dfc8'; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(120,100,70,0.5)'; ctx.lineWidth = 1;
      for (let x = 8; x < w; x += 16) for (let y = 8; y < h; y += 16) { ctx.beginPath(); ctx.arc(x, y, 5, 0, TAU); ctx.stroke(); ctx.beginPath(); ctx.arc(x, y, 1.5, 0, TAU); ctx.stroke(); }
    }, { repeat: true }), 0.95, { side: THREE.DoubleSide }));
    add(raw, drapeGeo('antimac', { w: 0.34, z0: 0.3, z1: 0.47, top: 1.092, drop: 0.2, nx: 4, nz: 3, end0: true, end1: true, over: 0.02, wrinkle: 0.003, seed: 4, uv: 6 }), lace).rotation.x = 0;
  }
  return finish('armchair', raw, col(0.82, 0.82, 1.0), { top: 0.45 });
}

function grannyTex() {
  return canvasTex('granny', 128, 128, (ctx, W, H) => {
    const rng = makeRng(41), cols = ['#b85a5a', '#d9a03a', '#7f9a6a', '#6f8fb0', '#c98aa0', '#e2d9bc', '#8a5a8a', '#d0703a'];
    ctx.fillStyle = '#2a2622'; ctx.fillRect(0, 0, W, H);
    const s = W / 4;
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
      const x = c * s, y = r * s;
      let k = rng.int ? rng.int(0, 7) : Math.floor(rng() * 8);
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = i === 3 ? '#e2d9bc' : cols[(k + i * 3) % cols.length];
        const m = 2 + i * 3.6;
        ctx.fillRect(x + m, y + m, s - 2 * m, s - 2 * m);
      }
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      for (let i = 0; i < 26; i++) ctx.fillRect(x + rng() * s, y + rng() * s, 1.2, 1.2);       // the holes in the stitch
    }
  }, { repeat: true });
}

function buildBlanketFolded(o) {
  const raw = new THREE.Group();
  const m = litCached('granny', grannyTex, 1), w = num(o.w, 0.44), d = num(o.d, 0.32);
  const layers = 4;
  for (let i = 0; i < layers; i++) {
    const k = 1 - i * 0.025;
    const p = pf(raw, m, w * k, 0.036, d * k, (i % 2) * 0.008 - 0.004, 0.018 + i * 0.027, ((i + 1) % 2) * 0.006, 0, (i - 1.5) * 0.015, 0, 0.5, 12, 6);
    p.geometry = gPuffM(0.5, 12, 6, 3, 2);
  }
  // the folded edge: a roll down the front
  const roll = cyr(raw, m, 0.05, w * 0.97, 0, 0.052, -d / 2 + 0.03, 0, 0, PI / 2, 10);
  roll.geometry = cached(geos, 'grannyroll', () => { const cg = new THREE.CylinderGeometry(1, 1, 1, 10); const uv = cg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2, uv.getY(i) * 3); return cg; });
  roll.scale.set(0.05, w * 0.97, 0.056);
  return finish('blanket_folded', raw, null, { top: 0.11 });
}

function buildFlowersFresh(o) {
  const raw = new THREE.Group();
  const rng = makeRng(o.seed ?? 12);
  // a cream jug-vase with a blue band; roses, daisies, a spray of something yellow; all standing up
  const vase = gloss(num(o.vase, 0xd8d2bc), 0.25);
  cy(raw, vase, 0.05, 0.11, 0, 0, 0, 12, 1.25);
  cy(raw, vase, 0.062, 0.05, 0, 0.11, 0, 12, 0.72);
  cy(raw, gloss(0x4a6a9a, 0.3), 0.0635, 0.014, 0, 0.1, 0, 12, 1);
  cy(raw, 0x2f3a22, 0.042, 0.004, 0, 0.158, 0, 10);
  const stem = 0x3f5a2a, lm = leafMat(0x4f7038);
  const rose = [gloss(0xc85a6a, 0.6), gloss(0xe6b4b8, 0.6), gloss(0xe8e2d0, 0.6)], daisy = gloss(0xeeeade, 0.7), yel = gloss(0xe0b030, 0.6);
  const n = 11;
  for (let i = 0; i < n; i++) {
    const a = i / n * TAU + rng() * 0.5, out = 0.03 + rng() * 0.085, up = 0.3 + rng() * 0.13, ca = Math.cos(a), sa = Math.sin(a);
    const tip = [ca * out, up, sa * out];
    pipe(raw, stem, [[ca * 0.012, 0.14, sa * 0.012], [ca * out * 0.5, 0.14 + (up - 0.14) * 0.55, sa * out * 0.5], tip], 0.0028, 4);
    const kind = i % 3;
    if (kind === 0) {
      const m = rose[i % rose.length];
      sp(raw, m, 0.026, 0.024, 0.026, tip[0], tip[1] + 0.012, tip[2], 8, 6);
      sp(raw, m, 0.017, 0.017, 0.017, tip[0], tip[1] + 0.024, tip[2], 7, 5);
      cy(raw, stem, 0.013, 0.012, tip[0], tip[1] - 0.008, tip[2], 6, 1.8);
    } else if (kind === 1) {
      const dg = new THREE.Group();
      cy(dg, daisy, 0.028, 0.003, 0, 0, 0, 9);
      sp(dg, yel, 0.01, 0.007, 0.01, 0, 0.003, 0, 6, 4);
      dg.position.set(tip[0], tip[1] + 0.004, tip[2]); dg.rotation.set(sa * 0.7, 0, -ca * 0.7);
      raw.add(dg);
    } else {
      for (let k = 0; k < 4; k++) sp(raw, yel, 0.01, 0.012, 0.01, tip[0] + (rng() - 0.5) * 0.03, tip[1] - k * 0.022 + 0.01, tip[2] + (rng() - 0.5) * 0.03, 6, 4);
    }
    if (i % 2 === 0) leafAt(raw, lm, 0.5, 0.11, 0.035, ca * out * 0.4, 0.2 + rng() * 0.08, sa * out * 0.4, -a, 0.75);
  }
  return finish('flowers_fresh', raw, null);
}

function buildCoatHook(o) {
  const raw = new THREE.Group();
  const yc = wallY(o, 1.62), n = 4, W = 0.72;
  bx(raw, 'wood_dark', W, 0.09, 0.02, 0, yc, -0.01);
  const hx = (i) => (i - (n - 1) / 2) * 0.17;
  for (let i = 0; i < n; i++) {
    cyr(raw, 'brass', 0.017, 0.006, hx(i), yc, -0.023, PI / 2, 0, 0, 8);
    pipe(raw, 'brass', [[hx(i), yc, -0.022], [hx(i), yc - 0.012, -0.06], [hx(i), yc + 0.03, -0.078]], 0.006, 6);
    sp(raw, 'brass', 0.009, 0.009, 0.009, hx(i), yc + 0.03, -0.078, 6, 5);
  }
  if (o.coat !== false) {
    // a woman's wool coat on the second hook, hanging the way a coat hangs that nobody has moved in years
    const wool = woolMat(num(o.color, C2.camel)), dk = woolMat(0x6a5236), x = hx(1), top = yc - 0.03;
    const P = (m, w, h, d, px, py, pz, rz = 0, e = 0.45) => { const p = pf(raw, m, w, h, d, px, py, pz, 0, 0, rz, e, 10, 6); p.geometry = gPuffM(e, 10, 6, Math.max(1, Math.round(w * 5)), Math.max(1, Math.round(h * 5)), 'xy'); return p; };
    P(wool, 0.4, 0.14, 0.1, x, top - 0.06, -0.075, 0, 0.6);                              // shoulders bunched on the hook
    P(wool, 0.38, 0.5, 0.105, x, top - 0.34, -0.07, 0, 0.35);
    P(wool, 0.44, 0.5, 0.11, x, top - 0.8, -0.072, 0, 0.3);                              // skirt of the coat
    P(wool, 0.105, 0.62, 0.09, x - 0.22, top - 0.42, -0.07, 0.07, 0.5);                  // sleeves
    P(wool, 0.105, 0.62, 0.09, x + 0.22, top - 0.42, -0.07, -0.07, 0.5);
    P(dk, 0.2, 0.13, 0.05, x - 0.05, top - 0.08, -0.115, 0.5, 0.5);                      // lapels
    P(dk, 0.2, 0.13, 0.05, x + 0.05, top - 0.08, -0.115, -0.5, 0.5);
    for (let i = 0; i < 3; i++) cyr(raw, gloss(0x3a2a1c, 0.35), 0.014, 0.006, x + 0.035, top - 0.3 - i * 0.16, -0.126, PI / 2, 0, 0, 8);
    bx(raw, dk, 0.012, 0.9, 0.004, x - 0.005, top - 0.6, -0.1265);                         // the front edge
    bx(raw, dk, 0.11, 0.035, 0.012, x - 0.15, top - 0.62, -0.122, 0, 0, 0.05);            // pocket flaps
    bx(raw, dk, 0.11, 0.035, 0.012, x + 0.15, top - 0.62, -0.122, 0, 0, -0.05);
  }
  if (o.scarf !== false) {
    const sc = twoSided(0x6a7fa0), x = hx(3);
    add(raw, gFrus(0.5), sc).scale.set(0.12, 0.34, 0.03);
    const m = raw.children[raw.children.length - 1]; m.position.set(x, yc - 0.2, -0.05); m.rotation.z = 0.05;
  }
  return finish('coat_hook', raw, null);
}

function buildWallclockStopped(o) {
  const raw = new THREE.Group();
  const yc = wallY(o, 2.0), r = num(o.r, 0.15);
  cyr(raw, 'wood_dark', r, 0.05, 0, yc, -0.025, PI / 2, 0, 0, 24);
  cyr(raw, 'brass', r * 0.9, 0.008, 0, yc, -0.052, PI / 2, 0, 0, 24);
  const t = canvasTex('clock0307', 128, 128, (ctx, S) => {
    drawClock(ctx, S, 3, 7, 'old');
    // a second hand, stopped with the rest
    ctx.strokeStyle = '#8a1a14'; ctx.lineWidth = 1.4; const a = 42 / 60 * TAU;
    ctx.beginPath(); ctx.moveTo(S / 2, S / 2); ctx.lineTo(S / 2 + Math.sin(a) * S * 0.4, S / 2 - Math.cos(a) * S * 0.4); ctx.stroke();
    ctx.fillStyle = 'rgba(120,90,40,0.14)'; ctx.beginPath(); ctx.arc(S / 2, S / 2, S / 2, 0, TAU); ctx.fill();
  });
  const face = add(raw, gDisc(24), litCached('clock0307', () => t, 0.5), false);
  face.scale.set(r * 0.86, r * 0.86, 1); face.position.set(0, yc, -0.0565); face.rotation.y = PI;
  const api = {
    /** It does not go. */
    setTime() {},
    get time() { return [3, 7]; },
  };
  return finish('wallclock_stopped', raw, null, { api });
}

function buildLeafletRack(o) {
  const raw = new THREE.Group();
  const yc = wallY(o, 1.3), cols = 3, rows = 2;
  bx(raw, C.greyLt, 0.54, 0.62, 0.008, 0, yc, -0.004);
  const front = textMatCached('leaflet:dies', [{ text: 'WHEN', size: 0.13, bold: true, font: 'sans', align: 'center' }, { text: 'SOMEONE', size: 0.13, bold: true, font: 'sans', align: 'center' }, { text: 'DIES', size: 0.13, bold: true, font: 'sans', align: 'center' }, { rule: true }, { text: 'A guide for relatives', size: 0.07, align: 'center' }, { text: 'Hollowmere General', size: 0.06, align: 'center' }],
    { style: 'paper', w: 128, h: 256, bg: '#c6d3dc', grime: 0.3 }, 0.85);
  const tints = [0xcfc8a0, 0xb8c8b0, 0xd8b8a8, 0xc6d3dc, 0xd9d2b8];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = (c - 1) * 0.17, y = yc + 0.15 - r * 0.3;
    // wire pocket
    for (const sy of [-0.1, -0.02]) rod(raw, 'steel', x - 0.07, y + sy, -0.045, x + 0.07, y + sy, -0.045, 0.003, 4);
    for (const sx of [-1, 1]) pipe(raw, 'steel', [[x + sx * 0.07, y - 0.1, -0.008], [x + sx * 0.07, y - 0.1, -0.045], [x + sx * 0.07, y - 0.02, -0.045]], 0.003, 4);
    const main = r === 0 && c === 1;
    if (!(r === 1 && c === 2)) {
      for (let k = 0; k < 3; k++) bx(raw, 'paper', 0.1, 0.21, 0.003, x + (k - 1) * 0.004, y + 0.01 + k * 0.004, -0.014 - k * 0.008, -0.1, 0, 0);
      if (main) qd(raw, front, 0.1, 0.21, x + 0.004, y + 0.018, -0.0335, 0.1, PI, 0);
      else { bx(raw, tints[(r * 3 + c) % tints.length], 0.1, 0.05, 0.002, x + 0.004, y + 0.1, -0.0405, -0.1, 0, 0); }
    }
  }
  return finish('leaflet_rack', raw, null);
}

/* ================================================================== day room */

function buildHighChair(o) {
  const raw = new THREE.Group();
  const vinyl = gloss(num(o.color, C2.vinylChair), 0.55);
  // beech frame: legs, side rails, flat arms; wipe-clean seat; a back tall enough to sleep against, with wings
  for (const sx of [-1, 1]) {
    bb(raw, 'wood_desk', 0.045, 0.64, 0.045, sx * 0.29, 0, -0.27);
    bb(raw, 'wood_desk', 0.045, 1.16, 0.045, sx * 0.29, 0, 0.3, -0.09, 0, 0);
    bx(raw, 'wood_desk', 0.04, 0.05, 0.56, sx * 0.29, 0.3, 0.01);
    bx(raw, 'wood_desk', 0.075, 0.03, 0.6, sx * 0.29, 0.655, -0.01);
  }
  bx(raw, 'wood_desk', 0.56, 0.05, 0.04, 0, 0.3, -0.27);
  pf(raw, vinyl, 0.52, 0.11, 0.54, 0, 0.445, -0.02, 0, 0, 0, 0.4, 10, 6);
  pf(raw, vinyl, 0.52, 0.72, 0.11, 0, 0.84, 0.275, 0.11, 0, 0, 0.4, 10, 6);
  for (const sx of [-1, 1]) pf(raw, vinyl, 0.07, 0.3, 0.17, sx * 0.235, 1.03, 0.2, 0.11, sx * 0.25, 0, 0.5, 8, 5);
  return finish('high_chair', raw, col(0.66, 0.72, 1.2), { top: 0.5 });
}

function polyChair(p, y, z, color, rx = 0) {
  const g = new THREE.Group(), shell = gloss(color, 0.5);
  pf(g, shell, 0.44, 0.03, 0.42, 0, 0.44, -0.02, -0.04, 0, 0, 0.5, 10, 5);
  pf(g, shell, 0.42, 0.34, 0.03, 0, 0.66, 0.2, 0.2, 0, 0, 0.5, 10, 5);
  for (const sx of [-1, 1]) {
    rod(g, 'steel', sx * 0.17, 0.43, -0.17, sx * 0.21, 0, -0.24, 0.011, 6);
    rod(g, 'steel', sx * 0.17, 0.43, 0.15, sx * 0.21, 0, 0.24, 0.011, 6);
    rod(g, 'steel', sx * 0.17, 0.42, -0.17, sx * 0.17, 0.42, 0.15, 0.011, 6);
  }
  g.position.set(0, y, z); g.rotation.x = rx;
  p.add(g);
}

function buildChairStack(o) {
  const raw = new THREE.Group();
  const n = clamp(Math.round(num(o.count, 5)), 1, 8), color = num(o.color, C2.polyOrange);
  for (let i = 0; i < n; i++) polyChair(raw, i * 0.095, -i * 0.03, color, i === n - 1 && n > 2 ? 0.03 : 0);
  return finish('chair_stack', raw, col(0.5, 0.6 + n * 0.03, 0.82 + n * 0.095));
}

function buildPiano(o) {
  const raw = new THREE.Group();
  const W = 1.46, wood = 'wood_dark';
  bb(raw, wood, W, 1.2, 0.34, 0, 0.02, 0.13);                                // case
  bb(raw, wood, W + 0.04, 0.035, 0.38, 0, 1.22, 0.13);                       // lid
  bb(raw, C2.bakelite, W - 0.02, 0.1, 0.36, 0, 0, 0.12);                     // plinth
  bx(raw, wood, W, 0.09, 0.3, 0, 0.675, -0.19);                              // key bed
  for (const sx of [-1, 1]) {
    bx(raw, wood, 0.07, 0.16, 0.3, sx * (W / 2 - 0.035), 0.78, -0.19);       // cheeks
    cy(raw, wood, 0.032, 0.63, sx * (W / 2 - 0.06), 0, -0.3, 8, 1.3);        // legs
    bb(raw, wood, 0.09, 0.05, 0.1, sx * (W / 2 - 0.06), 0, -0.3);
  }
  // keys: one strip of texture on top, a white lip in front
  bx(raw, gloss(0xe2dcc6, 0.3), W - 0.16, 0.022, 0.15, 0, 0.731, -0.26);
  qd(raw, litCached('pianokeys', () => canvasTex('pianokeys', 512, 48, (ctx, w, h) => {
    ctx.fillStyle = '#e2dcc6'; ctx.fillRect(0, 0, w, h);
    const n = 52, kw = w / n;
    ctx.fillStyle = '#6a6250'; for (let i = 1; i < n; i++) ctx.fillRect(i * kw - 0.5, 0, 1, h);
    ctx.fillStyle = '#16140f';
    for (let i = 0; i < n - 1; i++) { const k = i % 7; if (k === 1 || k === 4) continue; ctx.fillRect((i + 1) * kw - kw * 0.3, 0, kw * 0.6, h * 0.62); }
    ctx.fillStyle = 'rgba(120,96,40,0.18)'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#cfc7ac'; ctx.fillRect(22 * kw + 1, h * 0.64, kw - 2, h * 0.36);    // one key that stays down
  }), 0.35), W - 0.16, 0.15, 0, 0.7425, -0.26, -PI / 2, 0, PI);
  bx(raw, wood, W - 0.14, 0.14, 0.02, 0, 0.81, -0.175, -0.12, 0, 0);          // fall board
  qd(raw, textMatCached('pianoname', [{ text: 'W. Larke & Sons', size: 0.62, italic: true, font: 'serif', color: '#c9a44a' }], { style: 'transparent', w: 256, h: 40 }, 0.5, { transparent: true }), 0.26, 0.04, 0, 0.815, -0.1865, -0.12, PI, 0);
  bx(raw, wood, 0.7, 0.03, 0.05, 0, 0.93, -0.06);                             // music desk
  qd(raw, textMat([{ text: 'THE DAY', size: 0.1, font: 'serif', align: 'center', bold: true }, { text: 'THOU GAVEST', size: 0.1, font: 'serif', align: 'center', bold: true }, { rule: true }, '= = = = = = = = = =', '', '= = = = = = = = = =', '', '= = = = = = = = = ='], { style: 'paper', w: 128, h: 176, grime: 0.5 }, 0.9), 0.23, 0.31, -0.08, 1.09, -0.068, -0.14, PI, 0.03);
  for (const sx of [-1, 1]) { bx(raw, 'brass', 0.035, 0.012, 0.08, sx * 0.07, 0.05, -0.09, 0.2, 0, 0); }
  bb(raw, 'black', 0.3, 0.1, 0.02, 0, 0.0, -0.055);
  return finish('piano', raw, col(W + 0.04, 0.72, 1.26), { top: 1.255 });
}

function jigsawTex() {
  return alphaTex('jigsaw', 256, 192, (ctx, W, H) => {
    // the lid picture: a cottage with roses round the door, the sort of place nobody on this ward is going back to
    const sky = ctx.createLinearGradient(0, 0, 0, H * 0.6); sky.addColorStop(0, '#7fa6c8'); sky.addColorStop(1, '#d8dcc0');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#6f8a52'; ctx.beginPath(); ctx.moveTo(0, H * 0.55); ctx.quadraticCurveTo(W * 0.3, H * 0.38, W * 0.62, H * 0.52); ctx.quadraticCurveTo(W * 0.85, H * 0.44, W, H * 0.5); ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.fill();
    ctx.fillStyle = '#56763c'; ctx.fillRect(0, H * 0.7, W, H * 0.3);
    ctx.fillStyle = '#d8cfae'; ctx.fillRect(W * 0.34, H * 0.4, W * 0.34, H * 0.34);
    ctx.fillStyle = '#8a5a3a'; ctx.beginPath(); ctx.moveTo(W * 0.3, H * 0.42); ctx.lineTo(W * 0.51, H * 0.2); ctx.lineTo(W * 0.72, H * 0.42); ctx.fill();
    ctx.fillStyle = '#4a3424'; ctx.fillRect(W * 0.48, H * 0.56, W * 0.07, H * 0.18);
    ctx.fillStyle = '#3f5a6a'; ctx.fillRect(W * 0.38, H * 0.48, W * 0.07, H * 0.09); ctx.fillRect(W * 0.58, H * 0.48, W * 0.07, H * 0.09);
    const rng = makeRng(19);
    for (let i = 0; i < 90; i++) { ctx.fillStyle = ['#c8566a', '#e6b4b8', '#e8d870', '#f0f0e0'][i % 4]; ctx.beginPath(); ctx.arc(rng() * W, H * (0.72 + rng() * 0.28), 2.4, 0, TAU); ctx.fill(); }
    // cut lines, then knock pieces out
    const cx = 12, cyN = 9, pw = W / cx, ph = H / cyN;
    ctx.strokeStyle = 'rgba(30,24,16,0.45)'; ctx.lineWidth = 1;
    for (let i = 1; i < cx; i++) { ctx.beginPath(); for (let y = 0; y <= H; y += 4) ctx.lineTo(i * pw + Math.sin(y * 0.3 + i) * 2.2, y); ctx.stroke(); }
    for (let j = 1; j < cyN; j++) { ctx.beginPath(); for (let x = 0; x <= W; x += 4) ctx.lineTo(x, j * ph + Math.sin(x * 0.3 + j) * 2.2); ctx.stroke(); }
    for (let j = 0; j < cyN; j++) for (let i = 0; i < cx; i++) {
      const edge = i === 0 || j === 0 || i === cx - 1 || j === cyN - 1;
      if ((!edge && rng() < 0.36) || (i > 7 && j < 4 && rng() < 0.9)) ctx.clearRect(i * pw + 0.5, j * ph + 0.5, pw - 1, ph - 1);
    }
  });
}

function buildJigsawTable(o) {
  const raw = new THREE.Group();
  const S = 0.78, top = 0.7;
  bx(raw, 'wood_desk', S, 0.03, S, 0, top - 0.015, 0);
  bx(raw, C2.baize, S - 0.07, 0.004, S - 0.07, 0, top + 0.001, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) rod(raw, 'steel', sx * 0.33, top - 0.03, sz * 0.33, sx * 0.36, 0, sz * 0.36, 0.012, 6);
  for (const sx of [-1, 1]) rod(raw, 'steel', sx * 0.345, 0.3, -0.345, sx * 0.345, 0.3, 0.345, 0.007, 5);
  const pic = jigsawTex();
  const jm = cached(own, 'jigsaw:m', () => litTex(pic, 0.7, { transparent: true, alphaTest: 0.5 }));
  qd(raw, jm, 0.46, 0.345, -0.06, top + 0.0045, 0.02, -PI / 2, 0, PI + 0.06);
  // loose pieces, face up and face down, and the lid propped against nothing
  const rng = makeRng(o.seed ?? 6), back = 0x8a8a78;
  for (let i = 0; i < 14; i++) {
    const a = rng() * TAU, x = 0.22 + rng() * 0.12, z = -0.3 + rng() * 0.6;
    const p = qd(raw, i % 3 ? back : ['#c8566a', '#7fa6c8', '#6f8a52'].map((c) => new THREE.Color(c).getHex())[i % 3], 0.036, 0.036, i % 4 === 0 ? -x - 0.05 : x, top + 0.0042 + i * 0.0001, z, -PI / 2, 0, a);
    p.rotation.set(-PI / 2, 0, a);
  }
  bx(raw, 0x3a4a5a, 0.3, 0.035, 0.22, 0.2, top + 0.02, -0.25, 0, 0.3, 0);
  qd(raw, cached(own, 'jigsaw:lid', () => litTex(pic, 0.6)), 0.28, 0.2, 0.2, top + 0.038, -0.25, -PI / 2, 0, PI + 0.3);
  return finish('jigsaw_table', raw, col(S, S, top + 0.02), { top });
}

function buildTeaTrolley(o) {
  const raw = new THREE.Group();
  const W = 0.48, L = 0.8;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    castor(raw, sx * (W / 2 - 0.03), sz * (L / 2 - 0.04), 0.045, 0.12, 'chrome');
    rod(raw, 'chrome', sx * (W / 2 - 0.03), 0.11, sz * (L / 2 - 0.04), sx * (W / 2 - 0.03), 0.86, sz * (L / 2 - 0.04), 0.011, 6);
  }
  for (const y of [0.3, 0.8]) {
    bx(raw, gloss(C2.laminate, 0.42), W, 0.018, L, 0, y, 0);
    for (const sx of [-1, 1]) bx(raw, 'chrome', 0.008, 0.035, L, sx * W / 2, y + 0.022, 0);
    for (const sz of [-1, 1]) bx(raw, 'chrome', W, 0.035, 0.008, 0, y + 0.022, sz * L / 2);
  }
  pipe(raw, 'chrome', [[-W / 2 + 0.03, 0.86, L / 2 - 0.04], [-W / 2 + 0.03, 0.95, L / 2 + 0.06], [W / 2 - 0.03, 0.95, L / 2 + 0.06], [W / 2 - 0.03, 0.86, L / 2 - 0.04]], 0.012, 6);
  // the big aluminium pot, milk, sugar, cups in a huddle
  const t = 0.809;
  sp(raw, 'steel', 0.105, 0.095, 0.105, 0.06, t + 0.095, 0.2, 12, 8);
  cy(raw, 'steel', 0.06, 0.02, 0.06, t + 0.18, 0.2, 10, 0.8);
  sp(raw, 'black', 0.016, 0.016, 0.016, 0.06, t + 0.21, 0.2, 6, 5);
  rod(raw, 'steel', 0.06, t + 0.08, 0.1, 0.06, t + 0.17, 0.02, 0.016, 6);
  pipe(raw, 'black', [[0.06, t + 0.15, 0.29], [0.06, t + 0.17, 0.35], [0.06, t + 0.06, 0.34], [0.06, t + 0.04, 0.29]], 0.008, 5);
  cy(raw, 'steel', 0.035, 0.08, -0.13, t, 0.28, 10, 1.15);
  cy(raw, 'white', 0.04, 0.05, -0.14, t, 0.14, 10, 1.1);
  const cupM = gloss(0x8fb09c, 0.35), sauc = gloss(0xd8d6c8, 0.35);
  let k = 0;
  for (const [x, z] of [[-0.12, -0.08], [0.02, -0.06], [0.14, -0.1], [-0.1, -0.24], [0.06, -0.24], [0.16, -0.27]]) {
    cy(raw, sauc, 0.062, 0.008, x, t, z, 10, 1.25);
    const c = cy(raw, cupM, 0.03, 0.055, x, t + 0.008, z, 10, 1.35);
    if (k++ % 3 === 1) { c.rotation.x = PI; }
  }
  // lower shelf: biscuit tin, a stack of saucers, tea towel over the rail
  cy(raw, 0x8c1c1a, 0.11, 0.09, -0.08, 0.309, -0.18, 14);
  cy(raw, 'brass', 0.112, 0.012, -0.08, 0.399, -0.18, 14);
  for (let i = 0; i < 6; i++) cy(raw, sauc, 0.062, 0.008, 0.1, 0.309 + i * 0.009, 0.2, 10, 1.25);
  bxm(raw, twoSided(0xd8d6c8), 0.2, 0.3, 0.006, W / 2 + 0.008, 0.68, -0.1, 3, 0, PI / 2, 0);
  return finish('tea_trolley', raw, col(W + 0.04, L + 0.14, 0.96), { top: 0.81, dynamic: true });
}

function buildFridgeKitchen(o) {
  const raw = new THREE.Group();
  const W = 0.6, D = 0.62, H = 1.72, body = gloss(0xcfcbb8, 0.4);
  bb(raw, C2.kick, W - 0.04, 0.06, D - 0.08, 0, 0, 0.02);
  bb(raw, body, W, H - 0.06, D - 0.05, 0, 0.06, 0.025);
  bb(raw, body, W - 0.006, 0.5, 0.05, 0, H - 0.5, -D / 2 + 0.025);          // freezer door
  bb(raw, body, W - 0.006, 1.13, 0.05, 0, 0.065, -D / 2 + 0.025);           // fridge door
  bx(raw, 'black', W - 0.02, 0.012, 0.03, 0, H - 0.506, -D / 2 + 0.03);
  for (const [y0, y1] of [[H - 0.42, H - 0.2], [0.75, 1.1]]) pipe(raw, 'chrome', [[-W / 2 + 0.05, y0, -D / 2], [-W / 2 + 0.05, y0, -D / 2 - 0.035], [-W / 2 + 0.05, y1, -D / 2 - 0.035], [-W / 2 + 0.05, y1, -D / 2]], 0.008, 6);
  qd(raw, textMatCached('fridgenote', [{ text: 'MILK IS FOR', size: 0.2, bold: true, font: 'sans', align: 'center' }, { text: "PATIENTS' TEA", size: 0.2, bold: true, font: 'sans', align: 'center' }, { text: 'not staff cereal!! D.', hand: 3, color: 'blue', size: 0.17 }], { style: 'paper', w: 192, h: 128, grime: 0.35 }, 0.9), 0.2, 0.135, 0.08, 1.0, -D / 2 - 0.0012, 0, PI, -0.04);
  cyr(raw, C.red, 0.014, 0.006, 0.08, 1.058, -D / 2 - 0.004, PI / 2, 0, 0, 8);
  cyr(raw, C.yellow, 0.014, 0.006, -0.16, 1.4, -D / 2 - 0.004, PI / 2, 0, 0, 8);
  qd(raw, 0xb9c4a0, 0.09, 0.12, -0.16, 1.34, -D / 2 - 0.0012, 0, PI, 0.08);
  // rust creeping up from the feet
  const d = decal('grime', 0.6, 0.35); d.rotation.y = PI; d.position.set(0, 0.24, -D / 2 - 0.002); raw.add(d);
  return finish('fridge_kitchen', raw, col(W, D, H));
}

function buildWaterJugs(o) {
  const raw = new THREE.Group();
  const clear = clearMat('jug', 0xcfe0dc, 0.3), water = clearMat('jugwater', 0x9fc4cc, 0.38);
  bb(raw, C.grey, 0.46, 0.012, 0.32, 0, 0, 0);
  for (const s of [-1, 1]) { bb(raw, C.grey, 0.46, 0.024, 0.01, 0, 0, s * 0.16); bb(raw, C.grey, 0.01, 0.024, 0.32, s * 0.23, 0, 0); }
  const n = clamp(Math.round(num(o.count, 5)), 1, 6), red = num(o.red, 3);
  for (let i = 0; i < n; i++) {
    const x = -0.16 + (i % 3) * 0.16, z = -0.07 + Math.floor(i / 3) * 0.15;
    const j = add(raw, gCyl(10, 0.9, true), clear, false); j.scale.set(0.048, 0.19, 0.048); j.position.set(x, 0.107, z);
    cy(raw, water, 0.044, 0.13 - (i % 2) * 0.04, x, 0.014, z, 10, 0.95);
    cy(raw, gloss(i === red ? 0xb02820 : 0x2f62b8, 0.4), 0.046, 0.014, x, 0.2, z, 10);
    pipe(raw, clear, [[x + 0.045, 0.17, z], [x + 0.08, 0.16, z], [x + 0.08, 0.07, z], [x + 0.048, 0.05, z]], 0.007, 5);
  }
  for (let i = 0; i < 5; i++) { const b = add(raw, gCyl(8, 0.8, true), clear, false); b.scale.set(0.035, 0.085, 0.035); b.position.set(0.17, 0.055 + i * 0.016, 0.1); b.rotation.x = PI; }
  return finish('water_jugs', raw, null);
}

/* ================================================================== bathroom */

/** The wet-floor look: a dark, mirror-smooth film with an irregular edge. Standard on every tier (it is all sheen). */
function wetMat(key, seed) {
  return cached(own, 'wet:' + key, () => {
    const t = alphaTex('wet:' + key, 128, 128, (ctx, W, H) => {
      const rng = makeRng(seed), img = ctx.createImageData(W, H), d = img.data;
      const lobes = [];
      for (let i = 0; i < 9; i++) lobes.push([0.5 + (rng() - 0.5) * 0.5, 0.5 + (rng() - 0.5) * 0.5, 0.14 + rng() * 0.2]);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const u = (x + 0.5) / W, v = (y + 0.5) / H;
        let f = 0;
        for (const l of lobes) { const dd = Math.hypot(u - l[0], v - l[1]) / l[2]; f = Math.max(f, 1 - dd); }
        const edge = Math.min(u, v, 1 - u, 1 - v) * 9;
        const body = smooth01(f * 3.2) * clamp01(edge), rimL = smooth01(f * 3.2) * (1 - smooth01((f - 0.12) * 9));   // bright meniscus round the edge
        const p = (y * W + x) * 4, c = 70 + 150 * rimL; d[p] = c * 0.8; d[p + 1] = c; d[p + 2] = c * 0.92; d[p + 3] = Math.round(255 * Math.min(1, body * 0.6 + rimL * 0.25));
      }
      ctx.putImageData(img, 0, 0);
    });
    const m = new THREE.MeshStandardMaterial({
      color: 0x2a3a34, map: t, transparent: true, depthWrite: false, roughness: 0.1, metalness: 0,
      envMap: mat('chrome').envMap || null, envMapIntensity: 1.6, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
    m.name = 'props2:wet';
    return m;
  });
}

function buildFloorWet(o) {
  const raw = new THREE.Group();
  const w = num(o.w, 1.6), d = num(o.d, 1.1), seed = (o.seed | 0) || 2;
  const m = new THREE.Mesh(gPlane(), wetMat(String(seed % 3), 40 + (seed % 3) * 17));
  m.scale.set(w, d, 1); m.rotation.set(-PI / 2, 0, num(o.turn, 0)); m.position.y = 0.006;
  m.renderOrder = 2; m.receiveShadow = true; m.userData.decal = 'wet';
  raw.add(m);
  return finish('floor_wet', raw, null);
}

function buildWheelLines(o) {
  const raw = new THREE.Group();
  const L = clamp(num(o.length, 4), 0.3, 60), w = num(o.w, 0.66);
  const t = alphaTex('wheellines', 64, 256, (ctx, W, H) => {
    const rng = makeRng(13);
    for (const cx of [9, 55]) for (let y = 0; y < H; y++) {
      const a = 0.4 + 0.3 * Math.sin(y * 0.11 + cx) + (rng() - 0.5) * 0.3, x = cx + Math.sin(y * TAU / H * 2 + cx) * 1.6;
      ctx.fillStyle = 'rgba(24,26,24,' + clamp01(a) * 0.6 + ')'; ctx.fillRect(x - 2.2, y, 4.4, 1);
      ctx.fillStyle = 'rgba(24,26,24,' + clamp01(a) * 0.25 + ')'; ctx.fillRect(x - 4, y, 8, 1);
    }
  }, { repeat: true });
  const m = cached(own, 'wheellines:m', () => { const mm = mat('white').clone(); mm.color.set(0xffffff); mm.map = t; mm.transparent = true; mm.depthWrite = false; mm.opacity = 0.75; mm.polygonOffset = true; mm.polygonOffsetFactor = -4; mm.polygonOffsetUnits = -4; if ('roughness' in mm) mm.roughness = 0.5; mm.name = 'props2:wheellines'; return mm; });
  const g = cached(geos, 'wheel' + Math.round(L * 20), () => { const pg = new THREE.PlaneGeometry(1, 1); const uv = pg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * L / 2.4); return pg; });
  const q = new THREE.Mesh(g, m);
  q.scale.set(w, L, 1); q.rotation.x = -PI / 2; q.position.set(0, 0.005, -L / 2);
  q.renderOrder = 2; q.receiveShadow = true; q.userData.decal = 'wheels';
  raw.add(q);
  return finish('wheel_lines', raw, null, { end: { x: 0, z: -L } });
}

function buildHoistBath(o) {
  const raw = new THREE.Group();
  const L = 1.72, W = 0.8, RIM = 0.64, FLOOR = 0.2, X0 = -0.16;         // tub centre is X0; the hoist column stands off its +X end
  const enamel = cached(own, 'tub', () => { const m = glossMat(C2.tubGrey, 0.22).clone(); m.side = THREE.DoubleSide; return m; });
  const outer = rrect(L, W, 0.24, 5, X0, 0), inner = rrect(L - 0.13, W - 0.13, 0.2, 5, X0, 0), bed = rrect(L - 0.4, W - 0.3, 0.14, 5, X0 - 0.03, 0);
  const tub = mergeGeo([
    [loft([{ pts: scalePts(outer, 0.93, X0, 0), y: 0.03 }, { pts: outer, y: RIM - 0.03 }, { pts: scalePts(outer, 1.012, X0, 0), y: RIM }]), null],
    [loft([{ pts: scalePts(outer, 1.012, X0, 0), y: RIM }, { pts: inner, y: RIM }]), null],
    [loft([{ pts: inner, y: RIM }, { pts: scalePts(inner, 0.97, X0, 0), y: RIM - 0.12 }, { pts: bed, y: FLOOR + 0.03 }, { pts: scalePts(bed, 0.9, X0 - 0.03, 0), y: FLOOR }], { capLast: true }), null],
  ]).geometry;
  add(raw, tub, enamel);
  bb(raw, C2.kick, L - 0.3, 0.03, W - 0.24, X0, 0, 0);
  // mixer on the −X end: two cross-heads, a swan spout, a thermometer dial; grab rail along the wall side
  const tx = X0 - L / 2 + 0.07, OUT = [tx + 0.2, RIM + 0.13, 0];
  for (const sz of [-1, 1]) {
    cy(raw, 'chrome', 0.017, 0.07, tx, RIM, sz * 0.12, 8);
    for (let i = 0; i < 2; i++) cyr(raw, 'chrome', 0.006, 0.07, tx, RIM + 0.085, sz * 0.12, PI / 2, i * PI / 2, 0, 5);
    cy(raw, sz < 0 ? C.red : C.blue, 0.012, 0.006, tx, RIM + 0.092, sz * 0.12, 8);
  }
  cy(raw, 'chrome', 0.02, 0.1, tx, RIM, 0, 8);
  pipe(raw, 'chrome', [[tx, RIM + 0.1, 0], [tx + 0.02, RIM + 0.2, 0], [tx + 0.16, RIM + 0.21, 0], [OUT[0], OUT[1], 0]], 0.014, 7);
  cyr(raw, 'white', 0.035, 0.012, tx + 0.02, RIM + 0.07, 0, 0, 0, PI / 2, 12);
  rod(raw, 'chrome', X0 - 0.5, RIM + 0.14, W / 2 - 0.03, X0 + 0.5, RIM + 0.14, W / 2 - 0.03, 0.014, 8);
  for (const sx of [-1, 1]) rod(raw, 'chrome', X0 + sx * 0.5, RIM + 0.14, W / 2 - 0.03, X0 + sx * 0.5, RIM - 0.01, W / 2 - 0.05, 0.012, 6);
  if (o.towel !== false) for (let i = 0; i < 3; i++) bxm(raw, 'sheet', 0.3, 0.035, 0.2, X0 + 0.42, RIM + 0.018 + i * 0.036, W / 2 - 0.02, 2.5, 0, 0.04 * i, 0);
  // the hoist: floor column, a lifting arm out over the water, a moulded chair on a hanger
  const cx = X0 + L / 2 + 0.2, hoist = gloss(0xd8d6c8, 0.35), seat = gloss(0x9fb2b6, 0.45);
  bb(raw, 'steel', 0.3, 0.02, 0.34, cx, 0, 0);
  bb(raw, hoist, 0.1, 1.32, 0.1, cx, 0.02, 0);
  bx(raw, hoist, 0.14, 0.2, 0.14, cx, 1.14, 0);
  rod(raw, hoist, cx, 1.2, 0, cx - 0.62, 1.26, 0, 0.03, 8);
  rod(raw, 'chrome', cx - 0.62, 1.26, 0, cx - 0.62, RIM + 0.52, 0, 0.012, 6);
  const sx0 = cx - 0.62, sy = RIM + 0.06;
  pf(raw, seat, 0.42, 0.05, 0.4, sx0 - 0.02, sy, 0, 0, 0, 0, 0.45, 10, 5);
  pf(raw, seat, 0.05, 0.46, 0.4, sx0 + 0.19, sy + 0.24, 0, 0, 0, -0.12, 0.45, 8, 6);
  for (const sz of [-1, 1]) {
    pipe(raw, 'chrome', [[sx0 + 0.19, sy + 0.24, sz * 0.21], [sx0 - 0.16, sy + 0.24, sz * 0.21], [sx0 - 0.18, sy + 0.02, sz * 0.2]], 0.012, 6);
    rod(raw, 'chrome', sx0, RIM + 0.52, 0, sx0 + 0.19, sy + 0.44, sz * 0.19, 0.01, 6);
  }
  pf(raw, seat, 0.2, 0.03, 0.3, sx0 - 0.32, sy - 0.14, 0, 0, 0, 0.5, 0.45, 8, 4);             // leg rest
  // hand control on a curly lead
  const lead = [];
  for (let i = 0; i <= 10; i++) lead.push([cx - 0.06 + Math.sin(i * 2.2) * 0.012, 1.1 - i * 0.045, -0.06 + Math.cos(i * 2.2) * 0.012]);
  pipe(raw, 'black', lead, 0.004, 5);
  bx(raw, 'plastic_dark', 0.05, 0.12, 0.03, cx - 0.06, 0.6, -0.06);
  bx(raw, emis(0x30ff60, 1.2), 0.01, 0.01, 0.004, cx - 0.06, 0.64, -0.076);

  // water: one fan over the inner outline, slid up and down the tub; a skin over the rim and sheets down the sides when it runs over
  const wm = cached(own, 'bathwater', () => { const m = mat('water').clone(); m.color.set(0x1b2f2c); m.opacity = 0.78; m.side = THREE.DoubleSide; m.name = 'props2:bathwater'; return m; });
  const wg = cached(geos, 'bathwater', () => loft([{ pts: scalePts(inner, 1, X0, 0), y: 0 }, { pts: scalePts(inner, 0.5, X0, 0), y: 0 }], { capLast: true }));
  const water = dyn(new THREE.Mesh(wg, wm), 'water');
  water.renderOrder = 1;
  raw.add(water);
  const sheetT = alphaTex('overflow', 64, 64, (ctx, w, h) => {
    const rng = makeRng(3);
    for (let x = 0; x < w; x++) { const a = Math.pow(rng(), 2.2) * 0.75; const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(255,255,255,' + (0.35 + a * 0.5) + ')'); g.addColorStop(0.6 + rng() * 0.4, 'rgba(255,255,255,' + a * 0.6 + ')'); g.addColorStop(1, 'rgba(255,255,255,' + a * 0.25 + ')'); ctx.fillStyle = g; ctx.fillRect(x, 0, 1, h); }
  }, { repeat: true });
  const sheetTex = sheetT.clone(); sheetTex.needsUpdate = true; sheetTex.wrapS = sheetTex.wrapT = THREE.RepeatWrapping; sheetTex.repeat.set(6, 1);
  const om = new THREE.MeshBasicMaterial({ map: sheetTex, color: 0x9fb8b4, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide });
  const over = dyn(new THREE.Mesh(loft([{ pts: scalePts(outer, 0.935, X0, 0), y: 0.02 }, { pts: scalePts(outer, 1.004, X0, 0), y: RIM - 0.03 }, { pts: scalePts(outer, 1.018, X0, 0), y: RIM + 0.004 }]), om), 'overflow');
  over.renderOrder = 2;
  raw.add(over);
  const puddle = new THREE.Mesh(gPlane(), wetMat('bath', 91));
  puddle.scale.set(L + 1.5, W + 1.3, 1); puddle.rotation.x = -PI / 2; puddle.position.set(X0, 0.006, -0.1);
  puddle.renderOrder = 2; dyn(puddle, 'puddle'); puddle.userData.decal = 'wet';
  raw.add(puddle);
  // the tap stream and the rings where it lands
  const streamT = sheetT.clone(); streamT.needsUpdate = true; streamT.wrapS = streamT.wrapT = THREE.RepeatWrapping; streamT.repeat.set(1, 2);
  const stm = new THREE.MeshBasicMaterial({ map: streamT, color: 0xcfe2de, transparent: true, opacity: 0.6, depthWrite: false });
  const stream = dyn(new THREE.Mesh(gCyl(7, 0.8, true), stm), 'stream');
  stream.renderOrder = 3;
  raw.add(stream);
  const rm = new THREE.MeshBasicMaterial({ map: alphaTex('ripple', 64, 64, (ctx, w) => { for (const [r, a] of [[10, 0.5], [19, 0.32], [28, 0.16]]) { ctx.strokeStyle = 'rgba(255,255,255,' + a + ')'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(w / 2, w / 2, r, 0, TAU); ctx.stroke(); } }), color: 0xcfe2de, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending });
  const ripple = glow(raw, rm, 0.3, 0.3, OUT[0], 0, 0, -PI / 2, 0, 0);
  let level = 0, running = false, clock = 0;
  const surfaceY = () => (level <= 1 ? lerp(FLOOR + 0.01, RIM - 0.012, level) : RIM + 0.006);
  const place = () => {
    const y = surfaceY(), k = level <= 1 ? lerp(0.86, 1, clamp01(level * 1.4)) : 1.11;
    water.visible = level > 0.02;
    water.position.set(X0 * (1 - k), y, 0); water.scale.set(k, 1, level > 1 ? 1.2 : k);
    over.visible = puddle.visible = level > 1.001;
    const top = OUT[1], bot = level > 0.02 ? y : FLOOR;
    stream.visible = running;
    stream.position.set(OUT[0], (top + bot) / 2, 0); stream.scale.set(0.011, top - bot, 0.011);
    ripple.visible = running && level > 0.02;
    ripple.position.y = y + 0.003;
  };
  const api = {
    /** 0 = empty .. 1 = brim-full; above 1 (1.05) it is running over the rim, down the panels and across the floor. */
    setWater(v) { level = clamp(num(v, 0), 0, 1.1); place(); },
    /** The tap. */
    setRunning(v) { running = !!v; place(); },
    get water() { return level; }, get running() { return running; }, get overflowing() { return level > 1.001; },
    /** A spot on the near rim to stand something on (local coordinates). */
    rim: { x: X0 + 0.25, y: RIM + 0.004, z: -W / 2 + 0.045 },
  };
  const update = (dt) => {
    if (!running && !(level > 1.001)) return;
    clock += dt;
    streamT.offset.y = (clock * 2.6) % 1;
    sheetTex.offset.y = (clock * 0.5) % 1;
    if (running) { const s = 0.2 + ((clock * 1.3) % 1) * 0.22; ripple.scale.set(s, s, 1); rm.opacity = 0.55 * (1 - ((clock * 1.3) % 1)); }
  };
  api.setWater(num(o.water ?? o.level, 0));
  api.setRunning(!!o.running);
  return finish('hoist_bath', raw, col(2.14, 0.86, 0.9), { api, update, rim: api.rim });
}

function buildShowerCurtain(o) {
  const raw = new THREE.Group();
  const w = clamp(num(o.w, 1.8), 0.6, 4), ceil = ceilOf(o), yT = Math.min(num(o.h, 2.0), ceil - 0.02), side = o.side === 'right' ? -1 : 1;
  rod(raw, 'chrome', -w / 2, yT + 0.02, 0, w / 2, yT + 0.02, 0, 0.012, 8);
  for (const sx of [-1, 1]) { cyr(raw, 'chrome', 0.03, 0.012, sx * w / 2, yT + 0.02, 0, 0, 0, PI / 2, 10); }
  for (let i = 0; i < 3; i++) hanger(raw, lerp(-w / 2 + 0.1, w / 2 - 0.1, i / 2), 0, yT + 0.03, ceil);
  const vinyl = cached(own, 'vinylcloth', () => {
    const base = clothMat('sheet'), m = mat('sheet').clone();
    m.map = canvasTex('vinyl', 128, 256, (ctx, W, H) => {
      ctx.fillStyle = '#d6dad2'; ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = 'rgba(96,136,150,0.4)'; ctx.lineWidth = 2;
      for (let y = 10; y < H; y += 32) for (let x = (y / 32 % 2) * 16; x < W; x += 32) { ctx.beginPath(); ctx.arc(x + 8, y, 7, PI, 0); ctx.stroke(); ctx.beginPath(); ctx.arc(x + 22, y, 7, 0, PI); ctx.stroke(); }
      const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(60,70,40,0.5)'); g.addColorStop(0.16, 'rgba(60,70,40,0.12)'); g.addColorStop(0.3, 'rgba(60,70,40,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);                                         // v = 0 is the hem: black mould creeping up
      const rng = makeRng(4); ctx.fillStyle = 'rgba(30,34,22,0.55)';
      for (let i = 0; i < 120; i++) ctx.fillRect(rng() * W, rng() * rng() * H * 0.2, 1.5, 1.5);
    }, { repeat: true });
    m.map.repeat.set(1, 0.42);
    m.side = THREE.DoubleSide; m.onBeforeCompile = base.onBeforeCompile; m.customProgramCacheKey = base.customProgramCacheKey;
    m.name = 'props2:vinyl';
    return m;
  });
  const cloth = makeCloth([{ len: w - 0.04, at(s, out) { out[0] = side * (-w / 2 + 0.02 + s); out[1] = 0; out[2] = 0; out[3] = 1; } }], yT, 0.14, vinyl);
  raw.add(cloth.mesh);
  const { api, update } = curtainApi(cloth, o.open);
  return finish('shower_curtain', raw, null, { api, update });
}

function buildHandSink(o) {
  const raw = new THREE.Group();
  const TOP = num(o.top, 0.86), W = 0.52, D = 0.42;
  const white = cached(own, 'basin', () => { const m = glossMat(0xdad8cc, 0.2).clone(); m.side = THREE.DoubleSide; return m; });
  // the basin: back on the wall (z = 0), bowl toward −Z; no plug, no overflow
  const out = rrect(W, D, 0.12, 4, 0, -D / 2), inn = rrect(W - 0.09, D - 0.11, 0.1, 4, 0, -D / 2 - 0.012), bed = rrect(W * 0.42, D * 0.4, 0.07, 4, 0, -D / 2 - 0.01);
  add(raw, mergeGeo([
    [loft([{ pts: scalePts(out, 0.62, 0, -D / 2 + 0.07), y: TOP - 0.2 }, { pts: scalePts(out, 0.97, 0, -D / 2), y: TOP - 0.05 }, { pts: out, y: TOP }], { capFirst: true }), null],
    [loft([{ pts: out, y: TOP }, { pts: inn, y: TOP }]), null],
    [loft([{ pts: inn, y: TOP }, { pts: scalePts(inn, 0.9, 0, -D / 2 - 0.012), y: TOP - 0.07 }, { pts: bed, y: TOP - 0.14 }], { capLast: true }), null],
  ]).geometry, white);
  cy(raw, 'chrome', 0.022, 0.004, 0, TOP - 0.139, -D / 2 - 0.01, 10);
  // splash panel, trap, isolators
  bx(raw, 'white', 0.62, 0.5, 0.012, 0, TOP + 0.26, -0.006);
  pipe(raw, 'chrome', [[0, TOP - 0.2, -D / 2 + 0.06], [0, TOP - 0.34, -D / 2 + 0.06], [0, TOP - 0.38, -0.1], [0, TOP - 0.3, -0.06], [0, TOP - 0.3, 0]], 0.02, 7);
  for (const sx of [-1, 1]) pipe(raw, 'chrome', [[sx * 0.1, TOP - 0.02, -0.03], [sx * 0.1, TOP - 0.3, -0.03], [sx * 0.1, TOP - 0.3, 0]], 0.008, 5);
  // wall mixer: a body on the panel, a long swan neck, two elbow levers
  const sy = TOP + 0.2, OUT = [0, TOP + 0.13, -0.2];
  cyr(raw, 'chrome', 0.03, 0.03, 0, sy, -0.027, PI / 2, 0, 0, 10);
  bx(raw, 'chrome', 0.22, 0.035, 0.035, 0, sy, -0.03);
  pipe(raw, 'chrome', [[0, sy, -0.04], [0, sy + 0.09, -0.08], [0, sy + 0.08, -0.17], OUT], 0.011, 7);
  for (const sx of [-1, 1]) {
    cyr(raw, 'chrome', 0.02, 0.04, sx * 0.11, sy, -0.045, PI / 2, 0, 0, 8);
    rod(raw, 'chrome', sx * 0.11, sy, -0.06, sx * 0.21, sy + 0.02, -0.19, 0.008, 6);
    sp(raw, sx < 0 ? C.red : C.blue, 0.012, 0.012, 0.012, sx * 0.21, sy + 0.02, -0.19, 6, 5);
  }
  // soap on the wall beside it
  pf(raw, 'white', 0.09, 0.17, 0.075, 0.37, TOP + 0.33, -0.038, 0, 0, 0, 0.3);
  bx(raw, clearMat('soap', 0xd98aa0, 0.6), 0.06, 0.07, 0.05, 0.37, TOP + 0.3, -0.055);
  bx(raw, C.grey, 0.06, 0.02, 0.06, 0.37, TOP + 0.235, -0.05);
  const stT = cached(own, 'tapstream', () => { const t = alphaTex('tapstream', 16, 64, (ctx, w, h) => { const rng = makeRng(6); for (let x = 0; x < w; x++) for (let y = 0; y < h; y += 4) { ctx.fillStyle = 'rgba(255,255,255,' + (0.35 + rng() * 0.5) + ')'; ctx.fillRect(x, y, 1, 4); } }, { repeat: true }); return t; });
  const stm = new THREE.MeshBasicMaterial({ map: stT, color: 0xcfe2de, transparent: true, opacity: 0.55, depthWrite: false });
  const stream = dyn(new THREE.Mesh(gCyl(6, 0.75, true), stm), 'stream');
  const bot = TOP - 0.135;
  stream.position.set(OUT[0], (OUT[1] + bot) / 2, OUT[2]); stream.scale.set(0.007, OUT[1] - bot, 0.007); stream.renderOrder = 3;
  raw.add(stream);
  const film = glow(raw, glowMat(0xcfe2de, 0.16, true), 0.2, 0.14, 0, bot + 0.004, OUT[2], -PI / 2, 0, 0);
  let running = false, clock = 0;
  const api = {
    setRunning(v) { running = !!v; stream.visible = film.visible = running; },
    get running() { return running; },
  };
  const update = (dt) => { if (!running) return; clock += dt; stT.offset.y = (clock * 3) % 1; const s = 0.16 + Math.sin(clock * 9) * 0.02; film.scale.set(s, s * 0.7, 1); };
  api.setRunning(!!o.running);
  return finish('hand_sink', raw, { w: W, d: D * 2, h: TOP + 0.02, sight: false }, { api, update, top: TOP });
}

function buildGelDispenser(o) {
  const raw = new THREE.Group();
  const yc = wallY(o, 1.25);
  bx(raw, 'white', 0.13, 0.26, 0.008, 0, yc, -0.004);
  pf(raw, 'white', 0.1, 0.1, 0.075, 0, yc + 0.06, -0.045, 0, 0, 0, 0.3);
  pf(raw, clearMat('gel', 0x9fd0e0, 0.55), 0.085, 0.11, 0.065, 0, yc - 0.04, -0.042, 0, 0, 0, 0.3);
  bx(raw, C.grey, 0.07, 0.03, 0.05, 0, yc - 0.105, -0.06, 0.4, 0, 0);
  bx(raw, C.greyDk, 0.11, 0.012, 0.07, 0, yc - 0.135, -0.04);
  if (o.sign !== false) qd(raw, textMatCached('gelsign', [{ text: 'GEL YOUR HANDS', size: 0.34, bold: true }, { text: 'every patient, every time', size: 0.2 }], { style: 'sign', w: 256, h: 96, grime: 0.4 }, 0.8), 0.2, 0.075, 0, yc + 0.2, -0.002, 0, PI, 0);
  return finish('gel_dispenser', raw, null);
}

function buildTowelDispenser(o) {
  const raw = new THREE.Group();
  const yc = wallY(o, 1.45);
  pf(raw, 'white', 0.3, 0.36, 0.125, 0, yc, -0.0625, 0, 0, 0, 0.18);
  bx(raw, 'black', 0.04, 0.2, 0.004, 0, yc + 0.02, -0.1255);
  cyr(raw, 'chrome', 0.012, 0.006, 0.11, yc + 0.14, -0.126, PI / 2, 0, 0, 8);
  bx(raw, 'black', 0.22, 0.012, 0.06, 0, yc - 0.181, -0.07);
  // the next towel, hanging by a corner
  const t = add(raw, gPlane(), mat('paper'), false);
  t.scale.set(0.18, 0.11, 1); t.position.set(0.01, yc - 0.225, -0.075); t.rotation.set(0.12, PI, 0.05);
  return finish('towel_dispenser', raw, null);
}

/* ==================================================================== sluice */

function buildMacerator(o) {
  const raw = new THREE.Group();
  const W = 0.54, D = 0.62, H = 0.95;
  bb(raw, C2.kick, W - 0.06, 0.08, D - 0.08, 0, 0, 0.02);
  bb(raw, C.enamel, W, H - 0.08, D, 0, 0.08, 0);
  bx(raw, 'steel', W + 0.01, 0.02, D + 0.01, 0, H, 0);
  // hopper lid, hinge at the back, a D-handle on the front lip
  cy(raw, C.greyDk, 0.21, 0.035, 0, H + 0.01, 0.01, 18);
  cy(raw, C.grey, 0.19, 0.012, 0, H + 0.045, 0.01, 18);
  bx(raw, 'steel', 0.16, 0.03, 0.04, 0, H + 0.03, 0.23);
  pipe(raw, 'chrome', [[-0.07, H + 0.04, -0.19], [-0.07, H + 0.075, -0.22], [0.07, H + 0.075, -0.22], [0.07, H + 0.04, -0.19]], 0.008, 6);
  // control strip, foot bar, label
  bx(raw, 'black', W - 0.08, 0.07, 0.006, 0, H - 0.1, -D / 2 - 0.003);
  bx(raw, emis(0x30ff60, 1.2), 0.014, 0.014, 0.004, -0.17, H - 0.1, -D / 2 - 0.007);
  bx(raw, gloss(0x4a1a14, 0.3), 0.014, 0.014, 0.004, -0.13, H - 0.1, -D / 2 - 0.007);
  cyr(raw, C.green, 0.02, 0.01, 0.15, H - 0.1, -D / 2 - 0.008, PI / 2, 0, 0, 10);
  pipe(raw, 'steel', [[-0.2, 0.09, -D / 2], [-0.2, 0.06, -D / 2 - 0.09], [0.2, 0.06, -D / 2 - 0.09], [0.2, 0.09, -D / 2]], 0.012, 6);
  qd(raw, textMatCached('macerator', [{ text: 'MACERATOR', size: 0.2, bold: true }, { text: 'PULP PRODUCTS ONLY', size: 0.13, bold: true, color: '#8a1a16' }, { text: 'no gloves \u2022 no wipes \u2022 no plastics', size: 0.085 }], { style: 'sign', w: 256, h: 128, grime: 0.5 }, 0.8), 0.3, 0.15, 0, 0.55, -D / 2 - 0.0012, 0, PI, 0);
  // waste to the wall behind
  pipe(raw, C.grey, [[0.18, 0.3, D / 2], [0.18, 0.3, D / 2 + 0.12], [0.18, 0.12, D / 2 + 0.16]], 0.05, 8);
  pipe(raw, 'chrome', [[-0.18, 0.7, D / 2], [-0.18, 0.7, D / 2 + 0.14]], 0.012, 6);
  return finish('macerator', raw, col(W, D + 0.2, H + 0.06), { top: H });
}

const PULP = 0x9a9482;
function buildBedpanRack(o) {
  const raw = new THREE.Group();
  const y0 = wallY(o, 0.8), W = 0.64, tiers = 4, pulp = gloss(PULP, 0.95);
  for (const sx of [-1, 1]) { rod(raw, 'steel', sx * W / 2, y0, -0.02, sx * W / 2, y0 + 1.12, -0.02, 0.01, 6); rod(raw, 'steel', sx * W / 2, y0, -0.3, sx * W / 2, y0 + 1.12, -0.3, 0.008, 6); }
  for (let t = 0; t < tiers; t++) {
    const y = y0 + 0.06 + t * 0.27;
    for (const z of [-0.02, -0.16, -0.3]) rod(raw, 'steel', -W / 2, y + (z + 0.02) * -0.25, z, W / 2, y + (z + 0.02) * -0.25, z, 0.005, 5);
    for (const sx of [-1, 1]) rod(raw, 'steel', sx * W / 2, y, -0.02, sx * W / 2, y + 0.07, -0.3, 0.005, 5);
    if (t === tiers - 1) {
      // top tier: bottles on their sides
      for (let i = 0; i < 3; i++) { const x = -0.2 + i * 0.2; pf(raw, pulp, 0.11, 0.1, 0.22, x, y + 0.09, -0.13, -0.25, 0, 0, 0.7, 8, 5); cyr(raw, pulp, 0.03, 0.08, x, y + 0.14, -0.27, 1.0, 0, 0, 7, 1.2); }
    } else {
      const n = t === 0 ? 3 : 4;
      for (let i = 0; i < n; i++) { pf(raw, pulp, 0.5, 0.045, 0.3, (i % 2) * 0.012, y + 0.06 + i * 0.024, -0.16, -0.25, 0, 0, 0.3, 10, 4); if (i === n - 1) pf(raw, gloss(0x5e5a4c, 0.95), 0.36, 0.012, 0.2, (i % 2) * 0.012, y + 0.085 + i * 0.024, -0.165, -0.25, 0, 0, 0.5, 8, 3); }
    }
  }
  return finish('bedpan_rack', raw, null);
}

function linenBag(p, color, x, z, s = 1, lean = 0, yaw = 0) {
  const g = new THREE.Group(), m = woolMat(color);
  pf(g, m, 0.46, 0.5, 0.42, 0, 0.24, 0, 0, 0, 0, 0.75, 10, 7);
  pf(g, m, 0.3, 0.22, 0.28, 0.03, 0.5, 0.01, 0, 0, 0.12, 0.8, 8, 5);
  cy(g, m, 0.045, 0.07, 0.05, 0.6, 0.01, 8, 1.7);
  ring(g, 'white', 0.047, 0.006, 0.05, 0.615, 0.01, PI / 2, 0, 0, 4, 10);
  g.position.set(x, 0, z); g.scale.setScalar(s); g.rotation.set(0, yaw, lean);
  p.add(g);
}

function buildLinenBags(o) {
  const raw = new THREE.Group();
  const red = num(o.color, C2.linenRed), n = clamp(Math.round(num(o.count, 3)), 1, 4);
  linenBag(raw, red, 0, 0.05, 1, 0, 0.3);
  if (n > 1) linenBag(raw, red, 0.42, -0.02, 0.86, -0.18, 2.1);
  if (n > 2) { linenBag(raw, o.white === false ? red : 0xd8d6c8, -0.36, -0.12, 0.8, 1.25, 4.0); raw.children[raw.children.length - 1].position.y = 0.2; }
  if (n > 3) linenBag(raw, red, 0.12, -0.38, 0.75, 0.1, 5.2);
  return finish('linen_bags', raw, col(1.0, 0.7, 0.62));
}

function buildCommode(o) {
  const raw = new THREE.Group();
  const hw = 0.24;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) castor(raw, sx * hw, sz * 0.24, 0.04, 0.1, 'chrome');
    rod(raw, 'chrome', sx * hw, 0.1, -0.24, sx * hw, 0.72, -0.24, 0.012, 6);
    rod(raw, 'chrome', sx * hw, 0.1, 0.24, sx * hw, 0.96, 0.27, 0.012, 6);
    rod(raw, 'chrome', sx * hw, 0.5, -0.24, sx * hw, 0.5, 0.24, 0.012, 6);
    rod(raw, 'chrome', sx * hw, 0.72, -0.24, sx * hw, 0.72, 0.25, 0.012, 6);
    pf(raw, C.vinylBlk, 0.045, 0.03, 0.3, sx * hw, 0.735, -0.03, 0, 0, 0, 0.4);
    rod(raw, 'chrome', sx * 0.17, 0.5, -0.24, sx * 0.14, 0.12, -0.4, 0.01, 5);
    bx(raw, C.vinylBlk, 0.11, 0.012, 0.13, sx * 0.13, 0.115, -0.42, -0.1, 0, 0);
  }
  rod(raw, 'chrome', -hw, 0.96, 0.27, hw, 0.96, 0.27, 0.012, 6);
  rod(raw, 'chrome', -hw, 0.3, 0.24, hw, 0.3, 0.24, 0.01, 6);
  // seat with its keyhole, the lid dropped back, the pan slung under
  pf(raw, gloss(0x3a4046, 0.5), 0.44, 0.04, 0.44, 0, 0.52, 0, 0, 0, 0, 0.4, 10, 5);
  cy(raw, 'black', 0.11, 0.006, 0, 0.538, 0.02, 12);
  pf(raw, gloss(0x3a4046, 0.5), 0.42, 0.26, 0.03, 0, 0.72, 0.25, 0.05, 0, 0, 0.4, 8, 5);
  cy(raw, gloss(PULP, 0.95), 0.15, 0.09, 0, 0.39, 0.02, 12, 1.15);
  return finish('commode', raw, col(0.56, 0.78, 0.98), { top: 0.54, dynamic: true });
}

/* ================================================================ linen, wheels */

function foldStack(p, m, x, y, z, w, d, n, seed = 1) {
  const rng = makeRng(seed);
  for (let i = 0; i < n; i++) bxm(p, m, w * (0.96 + rng() * 0.06), 0.032, d * (0.96 + rng() * 0.06), x + (rng() - 0.5) * 0.012, y + 0.016 + i * 0.033, z + (rng() - 0.5) * 0.012, 2.2, 0, (rng() - 0.5) * 0.06, 0);
  return y + n * 0.033;
}

function buildLinenTrolley(o) {
  const raw = new THREE.Group();
  const W = 0.54, L = 0.96;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    castor(raw, sx * (W / 2 - 0.03), sz * (L / 2 - 0.05), 0.05, 0.13, 'chrome');
    rod(raw, 'chrome', sx * (W / 2 - 0.03), 0.12, sz * (L / 2 - 0.05), sx * (W / 2 - 0.03), 0.84, sz * (L / 2 - 0.05), 0.012, 6);
  }
  for (const y of [0.2, 0.52]) bx(raw, 'steel', W, 0.014, L, 0, y, 0);
  bx(raw, 'steel', W, 0.014, L, 0, 0.84, 0);
  for (const sx of [-1, 1]) for (const y of [0.3, 0.62]) rod(raw, 'chrome', sx * (W / 2 - 0.03), y, -L / 2 + 0.05, sx * (W / 2 - 0.03), y, L / 2 - 0.05, 0.006, 5);
  pipe(raw, 'chrome', [[-W / 2 + 0.03, 0.84, L / 2 - 0.05], [-W / 2 + 0.03, 0.98, L / 2 + 0.07], [W / 2 - 0.03, 0.98, L / 2 + 0.07], [W / 2 - 0.03, 0.84, L / 2 - 0.05]], 0.013, 7);
  if (o.empty !== true) {
    foldStack(raw, 'sheet', -0.1, 0.847, 0.22, 0.28, 0.36, 4, 3);
    foldStack(raw, 'sheet', 0.12, 0.847, -0.2, 0.26, 0.34, 2, 5);
    foldStack(raw, 'blanket', -0.11, 0.847, -0.22, 0.26, 0.34, 3, 7);
    foldStack(raw, 'blanket', 0.0, 0.527, 0.18, 0.44, 0.4, 5, 9);
    foldStack(raw, 'sheet', 0.0, 0.527, -0.24, 0.44, 0.36, 3, 11);
    for (let i = 0; i < 2; i++) pillowAt(raw, 'sheet', 0, 0.26 + i * 0.1, 0.05 + i * 0.04, 0.46, 0.11, 0.34, 0, 0.1 * i, 0);
  }
  // a soiled-linen sack hooked on the front
  const sack = add(raw, gFrus(0.8), twoSided(C.canvas)); sack.scale.set(0.4, 0.5, 0.16); sack.position.set(0, 0.56, -L / 2 - 0.09); sack.rotation.x = PI;
  for (const sx of [-1, 1]) rod(raw, 'steel', sx * 0.18, 0.81, -L / 2 - 0.02, sx * 0.18, 0.84, -L / 2 + 0.04, 0.005, 4);
  return finish('linen_trolley', raw, col(W + 0.04, L + 0.2, 1.0), { top: 0.847, dynamic: true });
}

function buildLinenCage(o) {
  const raw = new THREE.Group();
  const W = 0.72, D = 0.86, H = 1.7, B = 0.17, loaded = !!o.loaded;
  // chassis and four posts
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    castor(raw, sx * (W / 2 - 0.06), sz * (D / 2 - 0.07), 0.062, 0.15, 'steel');
    rod(raw, 'steel', sx * W / 2, B, sz * D / 2, sx * W / 2, H, sz * D / 2, 0.014, 6);
  }
  bx(raw, 'steel', W + 0.02, 0.03, D + 0.02, 0, B, 0);
  // hoops at three heights (the front one at the top is missing: that is where the load goes in) and thin uprights
  for (const y of [0.62, 1.16, H]) {
    for (const sx of [-1, 1]) rod(raw, 'steel', sx * W / 2, y, -D / 2, sx * W / 2, y, D / 2, 0.009, 5);
    rod(raw, 'steel', -W / 2, y, D / 2, W / 2, y, D / 2, 0.009, 5);
    if (y < H) rod(raw, 'steel', -W / 2, y, -D / 2, W / 2, y, -D / 2, 0.009, 5);
  }
  for (const sx of [-1, 1]) for (const z of [-0.2, 0.08, 0.3]) rod(raw, 'steel', sx * W / 2, B, z, sx * W / 2, H, z, 0.005, 4);
  for (const x of [-0.18, 0.18]) rod(raw, 'steel', x, B, D / 2, x, H, D / 2, 0.005, 4);
  // push bar at the back
  pipe(raw, 'steel', [[-W / 2, 1.05, D / 2], [-W / 2, 1.08, D / 2 + 0.09], [W / 2, 1.08, D / 2 + 0.09], [W / 2, 1.05, D / 2]], 0.013, 6);
  // canvas liner: three walls that sag between the hoops, and a front flap strapped shut to chin height
  const canvas = cached(own, 'cagecanvas', () => {
    const t = clothTex('cage', '#767a66', (ctx, w, h) => {
      const rng = makeRng(31);
      for (let i = 0; i < 900; i++) { ctx.fillStyle = rng() < 0.5 ? 'rgba(255,255,240,0.05)' : 'rgba(0,0,0,0.09)'; ctx.fillRect(rng() * w, rng() * h, 1, 1 + rng() * 2); }
      for (let y = 0; y < h; y += 2) { ctx.fillStyle = 'rgba(0,0,0,0.035)'; ctx.fillRect(0, y, w, 1); }
    });
    return litTex(t, 1, { side: THREE.DoubleSide });
  });
  const panel = (w, h, x, y, z, ry, bulge) => { const p = pf(raw, canvas, w, h, 0.02 + bulge, x, y, z, 0, ry, 0, 0.22, 8, 6); p.geometry = gPuffM(0.22, 8, 6, Math.round(w * 3), Math.round(h * 3), 'xy'); return p; };
  const top = 1.62, ch = top - B - 0.03;
  for (const sx of [-1, 1]) panel(D - 0.05, ch, sx * (W / 2 - 0.022), B + 0.03 + ch / 2, 0, PI / 2, 0.02);
  panel(W - 0.05, ch, 0, B + 0.03 + ch / 2, D / 2 - 0.022, 0, 0.02);
  const fh = 1.28;
  panel(W - 0.04, fh, 0, B + 0.03 + fh / 2, -D / 2 + 0.018, 0, loaded ? 0.05 : 0.02);
  if (loaded) {
    // whatever is in there is leaning on the flap: a low, heavy swelling and a higher, narrower one
    pf(raw, canvas, 0.52, 0.86, 0.17, 0.02, 0.74, -D / 2 + 0.02, 0, 0, 0.1, 0.75, 10, 8).geometry = gPuffM(0.75, 10, 8, 2, 3, 'xy');
    pf(raw, canvas, 0.3, 0.26, 0.13, 0.16, 0.42, -D / 2 + 0.0, 0, 0, -0.3, 0.85, 8, 6).geometry = gPuffM(0.85, 8, 6, 1, 1, 'xy');
  }
  // webbing straps and buckles
  for (const y of [0.5, 0.9, 1.3]) {
    bx(raw, 0x2a2c26, W + 0.01, 0.045, 0.006, 0, y, -D / 2 - (loaded && y < 1.2 ? 0.07 : 0.012));
    bx(raw, 'steel', 0.05, 0.055, 0.012, 0.25, y, -D / 2 - (loaded && y < 1.2 ? 0.075 : 0.017));
    for (const sx of [-1, 1]) bx(raw, 0x2a2c26, 0.006, 0.045, 0.1, sx * (W / 2 + 0.006), y, -D / 2 + 0.04);
  }
  qd(raw, textMatCached('cagestencil', [{ text: 'LARKSPUR 4E', size: 0.36, bold: true, color: '#1c1e1a' }, { text: 'SOILED LINEN', size: 0.3, bold: true, color: '#1c1e1a' }], { style: 'transparent', w: 256, h: 96 }, 1, { transparent: true, opacity: 0.7 }), 0.4, 0.15, 0, 1.12, -D / 2 - (loaded ? 0.07 : 0.012), 0, PI, 0);
  // linen heaped above the flap; one sheet has slid over the lip
  const heap = loaded ? 1.5 : 1.0;
  pf(raw, 'sheet', W - 0.1, 0.34, D - 0.12, 0, heap - 0.1, 0, 0, 0.3, 0, 0.8, 10, 6);
  pf(raw, 'sheet', 0.4, 0.2, 0.4, 0.1, heap + 0.06, -0.12, 0.2, 0.9, 0.1, 0.85, 8, 5);
  if (loaded) {
    bxm(raw, 'sheet', 0.26, 0.34, 0.012, -0.16, B + 0.03 + fh + 0.0, -D / 2 - 0.004, 2.2, 0.1, 0, 0.06);
    pf(raw, 'sheet', 0.3, 0.08, 0.16, -0.16, B + 0.05 + fh, -D / 2 + 0.05, 0, 0, 0, 0.7, 8, 4);
  }
  if (o.hand) {
    // …and something pale has slipped out under the flap
    const sk = gloss(C2.greyFlesh, 0.7);
    rod(raw, sk, -0.2, B + 0.07, -D / 2 + 0.05, -0.22, B + 0.035, -D / 2 - 0.09, 0.028, 7);
    pf(raw, sk, 0.075, 0.028, 0.1, -0.225, B + 0.03, -D / 2 - 0.15, 0, 0.1, 0, 0.6, 8, 5);
  }
  return finish('linen_cage', raw, col(W + 0.04, D + 0.2, H, true), { dynamic: true });
}

function buildLinenSkip(o) {
  const raw = new THREE.Group();
  const R = 0.23, H = 0.86;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) castor(raw, sx * 0.2, sz * 0.2, 0.04, 0.1, 'chrome');
  for (const sz of [-1, 1]) {
    rod(raw, 'chrome', -0.2, 0.1, sz * 0.2, 0.22, H, sz * 0.2, 0.011, 6);
    rod(raw, 'chrome', 0.2, 0.1, sz * 0.2, -0.22, H, sz * 0.2, 0.011, 6);
  }
  for (const sx of [-1, 1]) rod(raw, 'chrome', sx * 0.2, 0.1, -0.2, sx * 0.2, 0.1, 0.2, 0.01, 6);
  ring(raw, 'chrome', R, 0.012, 0, H, 0, PI / 2, 0, 0, 5, 16);
  const bagM = cached(own, 'skipbag', () => litTex(clothTex('skip', '#d6d2c0', (ctx, w, h) => { ctx.fillStyle = '#9c2a22'; ctx.fillRect(0, h * 0.42, w, h * 0.16); const rng = makeRng(4); for (let i = 0; i < 300; i++) { ctx.fillStyle = 'rgba(0,0,0,0.07)'; ctx.fillRect(rng() * w, rng() * h, 1, 2); } }), 1, { side: THREE.DoubleSide }));
  const bag = add(raw, gCyl(12, 1.22, true), bagM); bag.scale.set(R * 0.8, 0.66, R * 0.8); bag.position.y = H - 0.33;
  cy(raw, bagM, R * 0.8, 0.02, 0, H - 0.67, 0, 12);
  pf(raw, 'sheet', 0.34, 0.16, 0.34, 0, H - 0.03, 0, 0, 0.5, 0, 0.8, 8, 5);
  // lid, thrown back
  const lid = cy(raw, C.grey, R + 0.02, 0.02, 0, H + 0.2, R + 0.03, 16); lid.rotation.x = -1.25;
  return finish('linen_skip', raw, col(0.5, 0.56, H + 0.1));
}

function buildResusDummy(o) {
  const raw = new THREE.Group();
  const flesh = gloss(num(o.color, C2.manikin), 0.5), dark = gloss(0x2a2c30, 0.5), lie = o.pose === 'lie';
  const g = new THREE.Group();
  // an adult torso cut off at the hips: grey end-cap, shoulder sockets with nothing in them, a chest plate you can lift out
  cy(g, dark, 0.15, 0.03, 0, 0, 0, 12, 1.05);
  pf(g, flesh, 0.36, 0.5, 0.22, 0, 0.27, 0, 0, 0, 0, 0.55, 12, 8);
  pf(g, flesh, 0.42, 0.16, 0.2, 0, 0.47, 0, 0, 0, 0, 0.7, 12, 6);
  for (const sx of [-1, 1]) { cyr(g, dark, 0.055, 0.02, sx * 0.21, 0.47, 0, 0, 0, PI / 2, 10); cyr(g, 'steel', 0.018, 0.024, sx * 0.212, 0.47, 0, 0, 0, PI / 2, 6); }
  pf(g, gloss(0xb89880, 0.5), 0.13, 0.15, 0.02, 0, 0.36, -0.104, 0.06, 0, 0, 0.3, 6, 4);   // the compression plate
  bx(g, dark, 0.05, 0.02, 0.004, 0, 0.2, -0.108);                                           // maker's plate
  cy(g, dark, 0.05, 0.05, 0, 0.53, 0, 10);
  // head: tipped a little too far, mouth open for a mask, moulded hair, eyes that are only dents
  const h = new THREE.Group();
  h.position.set(0, 0.58, 0);
  h.rotation.set(lie ? 0.5 : -0.22, lie ? 0 : 0.18, lie ? 0 : 0.14);
  sp(h, flesh, 0.085, 0.108, 0.1, 0, 0.1, 0, 12, 9);
  sp(h, flesh, 0.066, 0.05, 0.06, 0, 0.03, -0.035, 9, 6);                               // jaw
  sp(h, 0x5a4636, 0.089, 0.085, 0.103, 0, 0.13, 0.014, 12, 7);                         // hair shell
  pf(h, flesh, 0.026, 0.045, 0.03, 0, 0.09, -0.098, 0.2, 0, 0, 0.7, 6, 5);             // nose
  sp(h, 'black', 0.02, 0.022, 0.014, 0, 0.034, -0.086, 8, 5);                          // mouth
  for (const sx of [-1, 1]) { sp(h, 0x5e4638, 0.019, 0.012, 0.01, sx * 0.034, 0.112, -0.083, 7, 4); sp(h, flesh, 0.012, 0.022, 0.008, sx * 0.086, 0.09, 0.0, 6, 5); }
  g.add(h);
  if (lie) { g.rotation.x = PI / 2; g.position.set(0, 0.11, -0.3); }
  raw.add(g);
  return finish('resus_dummy', raw, null, { pose: lie ? 'lie' : 'sit' });
}

/* ========================================================== machines at the bedside */

function buildVentilator(o) {
  const raw = new THREE.Group();
  const side = o.side === 'left' ? -1 : 1;
  starBase(raw, 0.27, 5, 'steel', 0.035);
  cy(raw, 'steel', 0.022, 0.66, 0, 0.1, 0, 8);
  bb(raw, C.enamel, 0.44, 0.5, 0.36, 0, 0.76, 0);
  bx(raw, C.enamelDk, 0.46, 0.02, 0.38, 0, 1.27, 0);
  // front panel: two gauges, a row of knobs, a counter
  qd(raw, litCached('ventpanel', () => canvasTex('ventpanel', 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#2a2f30'; ctx.fillRect(0, 0, w, h);
    for (const [cx, lab, a] of [[70, 'cmH2O', -0.6], [186, 'L/min', 0.5]]) {
      ctx.fillStyle = '#e4e0c8'; ctx.beginPath(); ctx.arc(cx, 76, 48, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#1c1c1c'; ctx.lineWidth = 2; for (let i = 0; i <= 10; i++) { const t = PI * (0.85 + i * 0.13); ctx.beginPath(); ctx.moveTo(cx + Math.cos(t) * 40, 76 + Math.sin(t) * 40); ctx.lineTo(cx + Math.cos(t) * 46, 76 + Math.sin(t) * 46); ctx.stroke(); }
      ctx.fillStyle = '#1c1c1c'; ctx.font = '700 11px ' + SANS; ctx.textAlign = 'center'; ctx.fillText(lab, cx, 104);
      ctx.strokeStyle = '#a01810'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(cx, 76); ctx.lineTo(cx + Math.sin(a) * 36, 76 - Math.cos(a) * 36); ctx.stroke();
    }
    ctx.fillStyle = '#c8c4ac'; ctx.font = '700 12px ' + SANS; ctx.textAlign = 'left';
    ['RATE', 'VOLUME', 'I:E', 'ALARM'].forEach((s, i) => { ctx.fillText(s, 18 + i * 60, 232); ctx.fillStyle = '#16181a'; ctx.beginPath(); ctx.arc(34 + i * 60, 196, 17, 0, TAU); ctx.fill(); ctx.fillStyle = '#c8c4ac'; ctx.fillRect(33 + i * 60, 181, 2, 12); });
    ctx.fillStyle = '#0a0c0a'; ctx.fillRect(96, 132, 64, 28);
    ctx.fillStyle = '#ff3a1c'; ctx.font = '700 22px ' + MONO; ctx.textAlign = 'center'; ctx.fillText('12', 128, 154);
  }), 0.5), 0.38, 0.38, 0, 1.03, -0.1812, 0, PI, 0);
  const led = dyn(bx(raw, emis(0x30ff60, 1.4), 0.014, 0.014, 0.004, 0.17, 1.2, -0.183), 'led');
  led.castShadow = false;
  // the bellows: a clear jar with a black concertina that falls and rises twelve times a minute
  const jar = add(raw, gCyl(14, 1, true), clearMat('ventjar', 0xcfe0dc, 0.22), false); jar.scale.set(0.09, 0.27, 0.09); jar.position.set(-0.09, 1.415, 0.02);
  cy(raw, 'steel', 0.095, 0.014, -0.09, 1.55, 0.02, 14);
  const bg = new THREE.Group();
  for (let i = 0; i < 6; i++) cy(bg, 'rubber', i % 2 ? 0.064 : 0.078, 1 / 6, 0, i / 6, 0, 12, i % 2 ? 1.2 : 0.83);
  cy(bg, 'plastic_dark', 0.08, 0.02, 0, 1, 0, 12);
  const bellows = pack(bg, 'bellows');
  bellows.position.set(-0.09, 1.282, 0.02);
  raw.add(bellows);
  // humidifier pot and two corrugated limbs swinging off toward the bed
  cy(raw, clearMat('humid', 0x9fc0c4, 0.4), 0.05, 0.1, 0.13, 1.28, 0.03, 10);
  const hose = gloss(0xa9b8bc, 0.6);
  for (const k of [0, 1]) { const pts = []; for (let i = 0; i <= 8; i++) { const t = i / 8; pts.push([lerp(0.13, side * 0.8, t), 1.36 + Math.sin(t * PI) * 0.2 - t * 0.46 - k * 0.05 * Math.sin(t * PI), 0.03 - k * 0.05 - Math.sin(t * PI) * 0.06]); } pipe(raw, hose, pts, 0.019, 7); }
  sp(raw, hose, 0.026, 0.026, 0.026, side * 0.8, 0.9, 0.0, 7, 5);
  let on = true, phase = 0, breath = 0;
  const rate = num(o.rate, 12);
  const pose = () => { bellows.scale.y = 0.08 + 0.17 * (0.25 + 0.75 * (1 - breath)); };
  const api = {
    /** Off: the bellows sink and stay down, the lamp goes out. */
    setOn(v) { on = !!v; led.visible = on; },
    get on() { return on; },
    /** 0..1: how full the patient's chest is right now (drive a chest rise from it). */
    get breath() { return breath; },
    rate,
  };
  const update = (dt) => {
    if (on) {
      phase = (phase + dt * api.rate / 60) % 1;
      breath = phase < 0.33 ? smooth01(phase / 0.33) : phase < 0.8 ? 1 - smooth01((phase - 0.33) / 0.47) : 0;
    } else if (breath > 0) breath = Math.max(0, breath - dt * 0.8);
    else return;
    pose();
  };
  api.setOn(o.on !== false);
  pose();
  return finish('ventilator', raw, col(0.56, 0.56, 1.58), { api, update });
}

function buildOxygenTube(o) {
  const raw = new THREE.Group();
  const yc = wallY(o, 1.45);
  bx(raw, 'white', 0.1, 0.14, 0.012, 0, yc, -0.006);
  qd(raw, textMatCached('o2', [{ text: 'OXYGEN', size: 0.5, bold: true }], { style: 'plate', w: 96, h: 32, bg: '#e6e6da', grime: 0.2 }, 0.6), 0.08, 0.026, 0, yc + 0.05, -0.0125, 0, PI, 0);
  cyr(raw, 'chrome', 0.02, 0.05, 0, yc, -0.037, PI / 2, 0, 0, 10);
  // flowmeter: chrome body, glass tube with a ball, green knob; humidifier bottle under it
  bx(raw, 'chrome', 0.035, 0.05, 0.035, 0, yc, -0.08);
  cy(raw, clearMat('flow', 0xdfe8e4, 0.35), 0.011, 0.11, 0, yc + 0.025, -0.08, 8);
  cy(raw, 'chrome', 0.013, 0.012, 0, yc + 0.135, -0.08, 8);
  cyr(raw, C.green, 0.016, 0.02, 0, yc - 0.005, -0.108, PI / 2, 0, 0, 10);
  cy(raw, clearMat('humid', 0x9fc0c4, 0.4), 0.032, 0.1, 0, yc - 0.135, -0.08, 10);
  cy(raw, 'white', 0.034, 0.02, 0, yc - 0.035, -0.08, 10);
  const ball = dyn(sp(raw, emis(0x30ff60, 0.9), 0.007, 0.007, 0.007, 0, yc + 0.035, -0.08, 6, 5), 'ball');
  ball.castShadow = false;
  // tubing: down in a loop and away to the patient, ending in a mask on its elastic
  const to = Array.isArray(o.to) ? o.to : [0.55, 0.78, -0.55], tube = clearMat('o2tube', 0xbfe0c8, 0.55);
  const pts = [[0, yc - 0.135, -0.08], [0.02, yc - 0.3, -0.08], [0.08, yc - 0.62, -0.1], [lerp(0.08, to[0], 0.5), Math.min(yc - 0.7, to[1] - 0.12), lerp(-0.1, to[2], 0.5)], [to[0], to[1], to[2]]];
  pipe(raw, tube, pts, 0.004, 5);
  if (o.mask !== false) {
    const mk = add(raw, gSph(9, 6), clearMat('o2mask', 0xcfe6dc, 0.4), false);
    mk.scale.set(0.045, 0.055, 0.035); mk.position.set(to[0], to[1], to[2]);
    ring(raw, 0x4a7a5a, 0.05, 0.002, to[0], to[1], to[2] + 0.02, 0.3, 0, 0, 3, 10);
  }
  let on = false;
  const api = {
    /** Flow on: the ball floats up the tube. */
    setOn(v) { on = !!v; ball.position.y = yc + (on ? 0.085 : 0.035); },
    get on() { return on; },
  };
  api.setOn(o.on !== false);
  return finish('oxygen_tube', raw, null, { api });
}

/* ============================================================== the mortuary */

function buildSheetBody(o) {
  const raw = new THREE.Group();
  const side = o.side === 'left' ? -1 : 1, w = clamp(num(o.w, 0.74), 0.55, 1.0), ex = side * (w / 2 - 0.03);
  // a body under a sheet, lying on the origin plane with its head toward +Z; the sheet tents over an arm lying at the table's edge
  const armTent = (x, z) => cap(x, z, ex, -0.5, 0.14, 0.075, 0.08, 0.1);
  add(raw, drapeGeo('sheetbody:' + side + ':' + Math.round(w * 100), {
    w, z0: -0.97, z1: 0.97, top: 0.006, drop: num(o.drop, 0.1), nx: 14, nz: 30, blur: 2, end0: true, end1: true, wrinkle: 0.004, seed: 17,
    height: (x, z) => Math.max(bodyHeight(x, z, true), armTent(x, z)),
  }), 'sheet');
  if (o.tag !== false) {
    // a luggage label on a toe that has worked out from under the hem
    const sk = gloss(C2.greyFlesh, 0.7);
    pf(raw, sk, 0.075, 0.1, 0.06, -side * 0.11, 0.07, -0.985, 0.2, 0, 0, 0.7, 7, 5);
    qd(raw, twoSided(0xcfc6a2), 0.045, 0.075, -side * 0.12, 0.05, -1.03, -0.5, 0.4, 0.2);
    rod(raw, 0xd8d2bc, -side * 0.11, 0.1, -1.0, -side * 0.12, 0.08, -1.025, 0.001, 3);
  }
  // the arm: built hanging, parked horizontal under the sheet, hinged at the shoulder on the table's edge
  const ag = new THREE.Group();
  ag.position.set(ex + side * 0.012, 0.06, 0.16); ag.userData.dynamic = true; ag.name = 'arm';
  const a = new THREE.Group(), sk = gloss(C2.greyFlesh, 0.75);
  cyr(a, sk, 0.04, 0.28, 0, -0.14, 0, 0, 0, 0, 8, 0.85);
  sp(a, sk, 0.037, 0.037, 0.037, 0, -0.28, 0, 7, 5);
  cyr(a, sk, 0.034, 0.26, 0, -0.41, 0.006, 0.04, 0, 0, 8, 0.72);
  pf(a, sk, 0.03, 0.095, 0.08, 0, -0.585, 0.014, 0.1, 0, 0, 0.55, 8, 5);
  for (let i = 0; i < 4; i++) { const f = cyr(a, sk, 0.0085, 0.075, side * -0.004, -0.66 - (i === 0 || i === 3 ? -0.006 : 0), -0.018 + i * 0.022, -0.32, 0, side * 0.12, 5, 0.75); f.rotation.z = side * (0.25 + i * 0.03); }
  cyr(a, sk, 0.01, 0.05, side * -0.012, -0.6, -0.04, -0.7, 0, side * 0.3, 5, 0.75);
  ag.add(pack(a, 'armmesh'));
  raw.add(ag);
  let t = -1, dropped = false;
  const REST = PI / 2 - 0.03;
  const pose = (ang, slide) => { ag.rotation.x = ang; ag.position.x = ex + side * (0.012 + 0.05 * slide); ag.position.y = 0.06 - 0.02 * slide; };
  const api = {
    /** One grey forearm slides off the edge and swings down, 0.8 s, then hangs with a slow dying sway. */
    dropArm(instant = false) { if (dropped && !instant) return; dropped = true; t = instant ? 9 : 0; if (instant) pose(0, 1); },
    /** Tuck it back under the sheet. */
    reset() { dropped = false; t = -1; pose(REST, 0); },
    get dropped() { return dropped; }, get moving() { return t >= 0 && t < 4; },
    arm: ag,
  };
  const update = (dt) => {
    if (t < 0 || t > 4) return;
    t += dt;
    const k = clamp01(t / 0.8), fall = k * k * (2.2 - 1.2 * k);                            // gathers speed, then the elbow takes it
    const sway = t > 0.8 ? 0.2 * Math.exp(-(t - 0.8) * 1.5) * Math.sin((t - 0.8) * 5.2) : 0;
    pose(REST * (1 - Math.min(1, fall)) - sway, smooth01(k * 2));
  };
  pose(REST, 0);
  if (o.dropped) api.dropArm(true);
  return finish('sheet_body', raw, null, { api, update });
}

function buildBodyTrolley(o) {
  const raw = new THREE.Group();
  const W = 0.66, L = 2.0, T = 0.82;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    castor(raw, sx * (W / 2 - 0.06), sz * (L / 2 - 0.2), 0.075, 0.19, 'steel');
    rod(raw, 'steel', sx * (W / 2 - 0.06), 0.18, sz * (L / 2 - 0.2), sx * (W / 2 - 0.06), T - 0.03, sz * (L / 2 - 0.2), 0.018, 6);
  }
  for (const sx of [-1, 1]) { rod(raw, 'steel', sx * (W / 2 - 0.06), 0.3, -L / 2 + 0.2, sx * (W / 2 - 0.06), 0.3, L / 2 - 0.2, 0.014, 6); rod(raw, 'steel', sx * (W / 2 - 0.06), 0.3, -L / 2 + 0.2, sx * (W / 2 - 0.06), T - 0.05, L / 2 - 0.2, 0.008, 5); }
  for (const sz of [-1, 1]) rod(raw, 'steel', -W / 2 + 0.06, 0.3, sz * (L / 2 - 0.2), W / 2 - 0.06, 0.3, sz * (L / 2 - 0.2), 0.014, 6);
  // a dished stainless tray with rollers along the sides, push bar at the head (+Z)
  bx(raw, 'metal_brushed', W, 0.012, L, 0, T - 0.012, 0);
  for (const sx of [-1, 1]) bx(raw, 'steel', 0.02, 0.05, L, sx * (W / 2 - 0.01), T + 0.007, 0);
  for (const sz of [-1, 1]) bx(raw, 'steel', W, 0.05, 0.02, 0, T + 0.007, sz * (L / 2 - 0.01));
  for (let i = 0; i < 5; i++) cyr(raw, 'chrome', 0.014, W - 0.06, 0, T - 0.002, -0.8 + i * 0.4, 0, 0, PI / 2, 8);
  pipe(raw, 'steel', [[-W / 2 + 0.06, T - 0.03, L / 2 - 0.02], [-W / 2 + 0.06, T + 0.14, L / 2 + 0.1], [W / 2 - 0.06, T + 0.14, L / 2 + 0.1], [W / 2 - 0.06, T - 0.03, L / 2 - 0.02]], 0.015, 7);
  if (o.cover) {
    // the concealment cover: a tented box of dark cloth so that what goes down the corridor looks like laundry
    const cov = woolMat(0x2c3a36);
    bxm(raw, cov, W + 0.02, 0.42, L - 0.1, 0, T + 0.24, 0, 2);
    bxm(raw, cov, W + 0.03, 0.03, L - 0.08, 0, T + 0.455, 0, 2);
  }
  return finish('body_trolley', raw, col(W + 0.04, L + 0.2, T + 0.1), { top: T, dynamic: true });
}

/* ============================================================= the basement */

function buildCagedBulb(o) {
  const raw = new THREE.Group();
  const ceil = ceilOf(o), wall = o.mount === 'wall', warm = num(o.color, 0xffd6a0);
  const g = new THREE.Group();
  // conduit box, porcelain holder, bulb, wire guard — built hanging from the origin, then hung from the ceiling or a wall arm
  cy(g, 'steel', 0.045, 0.03, 0, -0.03, 0, 8);
  cy(g, 'white', 0.024, 0.045, 0, -0.075, 0, 8);
  for (const y of [-0.085, -0.15]) ring(g, 'steel', y < -0.1 ? 0.052 : 0.04, 0.003, 0, y, 0, PI / 2, 0, 0, 3, 12);
  for (let i = 0; i < 6; i++) { const a = i / 6 * TAU, c = Math.cos(a), s = Math.sin(a); pipe(g, 'steel', [[c * 0.04, -0.085, s * 0.04], [c * 0.054, -0.15, s * 0.054], [c * 0.036, -0.215, s * 0.036], [0, -0.235, 0]], 0.0028, 4); }
  const bm = new THREE.MeshBasicMaterial({ color: warm });
  const bulb = dyn(sp(g, bm, 0.031, 0.042, 0.031, 0, -0.145, 0, 9, 7), 'bulb');
  bulb.castShadow = false;
  const hm = new THREE.SpriteMaterial({ map: glowTexture(), color: warm, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
  const aura = new THREE.Sprite(hm);
  aura.position.set(0, -0.145, 0); aura.scale.set(0.75, 0.75, 1); aura.renderOrder = 4; aura.userData.dynamic = true; aura.userData.glow = true;
  g.add(aura);
  const wm = glowMat(warm, 0.3, true);
  let wash;
  if (wall) {
    const yc = wallY(o, 2.2);
    g.position.set(0, yc + 0.03, -0.16);
    bx(raw, 'steel', 0.09, 0.09, 0.04, 0, yc, -0.02);
    pipe(raw, 'steel', [[0, yc, -0.03], [0, yc + 0.02, -0.16]], 0.011, 6);
    rod(raw, 'steel', 0, yc + 0.04, -0.012, 0, ceil, -0.012, 0.011, 6);
    wash = glow(raw, wm, 1.3, 1.3, 0, yc - 0.1, -0.005, 0, PI, 0);
  } else {
    g.position.set(0, ceil, 0);
    rod(raw, 'steel', 0.045, ceil - 0.015, 0, 0.6, ceil - 0.015, 0, 0.011, 6);
    wash = glow(raw, wm, 1.5, 1.5, 0, ceil - 0.006, 0, PI / 2, 0, 0);
  }
  raw.add(g);
  const base = new THREE.Color(warm);
  let level = 1;
  const api = {
    /** 0..1 from the fixture (they buzz and dip down here). */
    setLevel(v) { level = Math.max(0, num(v, 0)); const k = Math.min(1.5, level); bm.color.copy(base).multiplyScalar(0.06 + 2.3 * k); hm.opacity = 0.55 * k; wm.opacity = 0.3 * k; aura.visible = wash.visible = level > 0.01; },
    setOn(v) { api.setLevel(v ? 1 : 0); },
    get level() { return level; }, get on() { return level > 0.01; },
    bulb,
  };
  api.setLevel(o.on === false ? 0 : num(o.level, 1));
  return finish('caged_bulb', raw, null, { api });
}

function buildPipesOverhead(o) {
  const raw = new THREE.Group();
  const L = clamp(num(o.length, 4), 0.5, 40), ceil = ceilOf(o), y = ceil - num(o.drop, 0.32);
  // one fat lagged main, a red-oxide return, two copper runs and a cable tray, slung on trapeze hangers; runs along X
  const lag = gloss(C.lagging, 0.9), oxide = gloss(0x6a2c20, 0.6);
  rod(raw, lag, -L / 2, y, 0.13, L / 2, y, 0.13, 0.075, 10);
  rod(raw, oxide, -L / 2, y + 0.02, -0.04, L / 2, y + 0.02, -0.04, 0.032, 8);
  rod(raw, C.copper, -L / 2, y + 0.03, -0.13, L / 2, y + 0.03, -0.13, 0.014, 6);
  rod(raw, C.copper, -L / 2, y + 0.03, -0.17, L / 2, y + 0.03, -0.17, 0.011, 6);
  bx(raw, 'steel', L, 0.008, 0.16, 0, y + 0.1, -0.02);
  for (const z of [-0.07, -0.03, 0.02]) rod(raw, 'black', -L / 2, y + 0.115, z, L / 2, y + 0.115 + (z > 0 ? 0.004 : 0), z, 0.009, 5);
  const n = Math.max(2, Math.round(L / 1.5) + 1);
  for (let i = 0; i < n; i++) {
    const x = lerp(-L / 2 + 0.2, L / 2 - 0.2, i / (n - 1));
    bx(raw, 'steel', 0.04, 0.03, 0.52, x, y - 0.09, 0);
    for (const z of [-0.24, 0.24]) rod(raw, 'steel', x, y - 0.09, z, x, ceil, z, 0.006, 5);
    // bands on the lagging either side of every hanger; one has come loose
    for (const dx of [-0.25, 0.3]) if (x + dx > -L / 2 && x + dx < L / 2) cyr(raw, 'steel', 0.078, 0.02, x + dx, y, 0.13, 0, 0, PI / 2, 10);
  }
  // a gate valve with a red wheel on the return, a third of the way along
  const vx = -L / 2 + L * 0.34;
  cyr(raw, oxide, 0.05, 0.09, vx, y + 0.02, -0.04, 0, 0, PI / 2, 8);
  cy(raw, oxide, 0.018, 0.1, vx, y - 0.09, -0.04, 6);
  ring(raw, C.red, 0.05, 0.007, vx, y - 0.1, -0.04, PI / 2, 0, 0, 4, 12);
  for (let i = 0; i < 3; i++) cyr(raw, C.red, 0.004, 0.1, vx, y - 0.1, -0.04, PI / 2, 0, i * PI / 3, 4);
  // lagging torn open, something has been dripping
  bx(raw, 0x5a5a4a, 0.22, 0.03, 0.12, L * 0.22, y - 0.06, 0.13, 0, 0, 0.1);
  rod(raw, clearMat('drip', 0xcfe0dc, 0.5), L * 0.22, y - 0.075, 0.13, L * 0.22, y - 0.12, 0.13, 0.003, 4);
  return finish('pipes_overhead', raw, null);
}

/* ================================================================= corkboard */

function buildCorkboard(o) {
  const raw = new THREE.Group();
  const w = clamp(num(o.w, 1.2), 0.5, 3), h = clamp(num(o.h, 0.9), 0.4, 2), yc = wallY(o, 1.5);
  bx(raw, C.cork, w, h, 0.02, 0, yc, -0.01);
  for (const s of [-1, 1]) { bx(raw, 'wood_desk', w + 0.05, 0.035, 0.03, 0, yc + s * (h / 2 + 0.005), -0.015); bx(raw, 'wood_desk', 0.035, h + 0.02, 0.03, s * (w / 2 + 0.005), yc, -0.015); }
  const CW = 512, CH = Math.round(512 * h / w);
  const live = liveCanvas(CW, CH, 4);
  const ITEMS = {
    photo: { w: 92, h: 70, draw(ctx) {
      ctx.fillStyle = '#efe9d8'; ctx.fillRect(0, 0, 92, 70);
      const g = ctx.createLinearGradient(0, 5, 0, 52); g.addColorStop(0, '#6a4a3a'); g.addColorStop(1, '#a88a6a');
      ctx.fillStyle = g; ctx.fillRect(5, 5, 82, 47);
      // three people in paper hats under a string of tinsel; a flash-bulb Christmas
      ctx.strokeStyle = '#d0c060'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(5, 12); ctx.quadraticCurveTo(46, 22, 87, 10); ctx.stroke();
      [[26, 34, 9, '#4a6a9a', '#c8566a'], [46, 30, 11, '#6a5a48', '#3f8a52'], [66, 36, 8, '#7fa6c8', '#d9a03a']].forEach(([x, y, r, body, hat]) => {
        ctx.fillStyle = body; ctx.fillRect(x - r, y + r * 0.7, r * 2, 30);
        ctx.fillStyle = '#f2e4d4'; ctx.beginPath(); ctx.arc(x, y, r * 0.8, 0, TAU); ctx.fill();
        ctx.fillStyle = hat; ctx.beginPath(); ctx.moveTo(x - r * 0.8, y - r * 0.5); ctx.lineTo(x + r * 0.8, y - r * 0.5); ctx.lineTo(x + r * 0.5, y - r * 1.3); ctx.lineTo(x, y - r * 0.8); ctx.lineTo(x - r * 0.5, y - r * 1.3); ctx.fill();
      });
      ctx.fillStyle = 'rgba(210,120,110,0.18)'; ctx.fillRect(5, 5, 82, 47);
      ctx.fillStyle = '#2a3a8a'; ctx.font = '400 7px "Comic Sans MS", "Segoe Print", cursive'; ctx.textAlign = 'left'; ctx.fillText('Ro, Gid and our Dani.', 6, 60); ctx.fillText('Christmas on Larkspur.', 6, 67);
    } },
    rota: { w: 96, h: 132, paper: [{ text: 'NIGHT ROTA', size: 0.1, bold: true, font: 'sans', align: 'center' }, { rule: true }, 'MON  Marsh / Wren', 'TUE  Marsh / Wren', 'WED  Marsh / Wren', 'THU  Marsh / Wren', 'FRI  Marsh / Wren', { text: 'SAT  Marsh / ?', color: 'red' }] },
    fire: { w: 96, h: 132, paper: [{ text: 'FIRE', size: 0.16, bold: true, font: 'sans', align: 'center', color: 'red' }, { rule: true }, '1 Raise the alarm', '2 Close doors', '3 Patients beyond', '  fire doors', '4 NOT the lifts'], bg: '#e6d9c0' },
    menu: { w: 80, h: 112, paper: [{ text: 'GOLDEN DRAGON', size: 0.085, bold: true, font: 'sans', align: 'center', color: 'red' }, { text: 'delivers to wards', size: 0.06, align: 'center' }, { rule: true }, '12 Chow mein', '27 Sweet+sour', '41 Egg rice', '55 Chips'], bg: '#e2c96a' },
    postcard: { w: 86, h: 58, draw(ctx) { const g = ctx.createLinearGradient(0, 0, 0, 58); g.addColorStop(0, '#6fa8d0'); g.addColorStop(0.55, '#bfd8e0'); g.addColorStop(0.56, '#d8c890'); g.addColorStop(1, '#c0a868'); ctx.fillStyle = g; ctx.fillRect(0, 0, 86, 58); ctx.fillStyle = '#fff'; ctx.font = '700 10px Georgia, serif'; ctx.fillText('Skegness', 8, 16); ctx.strokeStyle = '#f2ecdc'; ctx.lineWidth = 4; ctx.strokeRect(0, 0, 86, 58); } },
    union: { w: 80, h: 108, paper: [{ text: 'KNOW YOUR', size: 0.11, bold: true, font: 'sans', align: 'center' }, { text: 'RIGHTS', size: 0.16, bold: true, font: 'sans', align: 'center' }, { rule: true }, 'Bank staff are', 'staff. Join today.'], bg: '#c6d3dc' },
    thanks: { w: 74, h: 54, paper: [{ text: 'Thank you all', hand: 3, color: 'blue', size: 0.24 }, { text: 'for looking after', hand: 3, color: 'blue', size: 0.2 }, { text: 'Dad. The Hales x', hand: 3, color: 'blue', size: 0.2 }], bg: '#ecdcd8' },
    review: { w: 124, h: 168, paper: [{ text: 'MORTALITY REVIEW', size: 0.075, bold: true, font: 'sans', align: 'center' }, { text: 'NOTICE TO NIGHT STAFF', size: 0.055, bold: true, font: 'sans', align: 'center', color: 'red' }, { rule: true },
      { text: 'An external review of', size: 0.047 }, { text: 'out-of-hours deaths on', size: 0.047 }, { text: 'Larkspur Ward begins', size: 0.047 }, { text: 'on Monday.', size: 0.047 }, { text: '', size: 0.03 }, { text: 'Door-access and fridge', size: 0.047 }, { text: 'logs will be audited.', size: 0.047 }, { text: 'All night staff will', size: 0.047 }, { text: 'be interviewed.', size: 0.047 }], bg: '#f0eee2' },
  };
  const SLOTS = [[0.14, 0.3, -3], [0.4, 0.26, 2], [0.84, 0.28, 4], [0.16, 0.74, 2], [0.86, 0.74, -4], [0.4, 0.78, -2], [0.62, 0.32, 1.5], [0.63, 0.6, -1.5]];
  const names = Array.isArray(o.items) ? o.items.slice() : ['photo', 'rota', 'fire', 'menu', 'postcard', 'thanks'];
  const scale = CW / 512 * (1.2 / w) * 1.25, rng = makeRng(o.seed ?? 3);
  const pinCols = ['#b02820', '#2f62b8', '#d9a03a', '#3f8a52'];
  const tiles = new Map();
  const redraw = () => {
    const { ctx } = live;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#8a6a44'; ctx.fillRect(0, 0, CW, CH);
    const r2 = makeRng(5);
    for (let i = 0; i < 2600; i++) { ctx.fillStyle = r2() < 0.5 ? 'rgba(60,40,20,0.35)' : 'rgba(190,150,100,0.3)'; ctx.fillRect(r2() * CW, r2() * CH, 1 + r2() * 2, 1 + r2() * 2); }
    for (let i = 0; i < 60; i++) { ctx.fillStyle = 'rgba(30,20,10,0.5)'; ctx.beginPath(); ctx.arc(r2() * CW, r2() * CH, 0.9, 0, TAU); ctx.fill(); }   // old pin holes
    names.forEach((name, k) => {
      const it = ITEMS[name] || (name && typeof name === 'object' ? { w: 110, h: 150, paper: name.lines || [String(name.text || '')], bg: name.bg } : null);
      if (!it || k >= SLOTS.length) return;
      const key = typeof name === 'string' ? name : 'custom' + k;
      let tile = tiles.get(key);
      if (!tile) {
        if (it.draw) { tile = document.createElement('canvas'); tile.width = it.w; tile.height = it.h; it.draw(tile.getContext('2d')); }
        else { const t = makeTextTexture(it.paper, { style: 'paper', w: it.w * 2, h: it.h * 2, bg: it.bg, grime: 0.4, seed: 30 + k }); tile = t.image; t.dispose(); }
        tiles.set(key, tile);
      }
      const s = SLOTS[k], pw = it.w * scale, ph = it.h * scale;
      ctx.save();
      ctx.translate(s[0] * CW, s[1] * CH); ctx.rotate(s[2] * PI / 180);
      ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(-pw / 2 + 3, -ph / 2 + 4, pw, ph);
      ctx.drawImage(tile, -pw / 2, -ph / 2, pw, ph);
      ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.beginPath(); ctx.arc(1.5, -ph / 2 + 8.5, 4, 0, TAU); ctx.fill();
      ctx.fillStyle = pinCols[k % pinCols.length]; ctx.beginPath(); ctx.arc(0, -ph / 2 + 7, 4, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.beginPath(); ctx.arc(-1.2, -ph / 2 + 5.8, 1.3, 0, TAU); ctx.fill();
      ctx.restore();
    });
    live.texture.needsUpdate = true;
  };
  dyn(qd(raw, litTex(live.texture, 0.95), w, h, 0, yc, -0.0205, 0, PI, 0), 'face');
  const api = {
    /** Pin one more sheet up. No argument = the MORTALITY REVIEW notice (DOC-05); or pass an item name, or { lines, bg }. */
    addNotice(item = 'review') { if (typeof item === 'string' && names.includes(item)) return; names.push(Array.isArray(item) ? { lines: item } : item); redraw(); },
    removeNotice(item = 'review') { const i = names.indexOf(item); if (i >= 0) { names.splice(i, 1); redraw(); } },
    has(item) { return names.includes(item); },
    get items() { return names.slice(); },
    texture: live.texture,
  };
  redraw();
  void rng;
  return finish('corkboard', raw, null, { api });
}

/* ================================================================ registry */

const BUILDERS = {
  kiosk: buildKiosk, badge_reader: buildBadgeReader, call_lamp: buildCallLamp, in_use_lamp: buildInUseLamp, call_panel: buildCallPanel,
  switch_panel: buildSwitchPanel, key_hook: buildKeyHook, wristband_printer: buildWristbandPrinter, counter: buildCounter,
  drawer_unit: buildDrawerUnit, drug_fridge: buildDrugFridge, lift_indicator: buildLiftIndicator, key_switch: buildKeySwitch,
  pa_handset: buildPaHandset, lift_doors_dead: buildLiftDoorsDead, card_holder: buildCardHolder,
  blue_tray: buildBlueTray, cup_lidded: buildCupLidded, tray_cups: buildTrayCups, mint: buildMint, teeth_cup: buildTeethCup, medal: buildMedal,
  slipper: buildSlipper, glasses_chain: buildGlassesChain, crossword: buildCrossword, pad: buildPad, chart: buildChart, biscuits: buildBiscuits,
  mug: buildMug, kettle: buildKettle, radio_small: buildRadioSmall, notice_a4: buildNoticeA4, sticky_note: buildStickyNote, folder: buildFolder,
  bank_sheet: buildBankSheet, wristband: buildWristband, syringe: buildSyringe, drip_bag: buildDripBag, porter_keys: buildPorterKeys,
  bike_chain: buildBikeChain, do_not_disturb: buildDoNotDisturb, red_coat: buildRedCoat, cardigan: buildCardigan, red_rucksack: buildRedRucksack,
  handbag: buildHandbag, tissue_box: buildTissueBox,
  ward_bed: buildWardBed, hand_rail: buildHandRail, curtain_silhouette: buildCurtainSilhouette, lamp_fringed: buildLampFringed,
  table_lamp: buildTableLamp, radio_valve: buildRadioValve, photo_frame: buildPhotoFrame, armchair: buildArmchair,
  blanket_folded: buildBlanketFolded, flowers_fresh: buildFlowersFresh, coat_hook: buildCoatHook, wallclock_stopped: buildWallclockStopped,
  leaflet_rack: buildLeafletRack,
  high_chair: buildHighChair, chair_stack: buildChairStack, piano: buildPiano, jigsaw_table: buildJigsawTable, tea_trolley: buildTeaTrolley,
  fridge_kitchen: buildFridgeKitchen, water_jugs: buildWaterJugs, floor_wet: buildFloorWet, wheel_lines: buildWheelLines, hoist_bath: buildHoistBath,
  shower_curtain: buildShowerCurtain, hand_sink: buildHandSink, gel_dispenser: buildGelDispenser, towel_dispenser: buildTowelDispenser,
  macerator: buildMacerator, bedpan_rack: buildBedpanRack, linen_bags: buildLinenBags, commode: buildCommode, linen_trolley: buildLinenTrolley,
  linen_cage: buildLinenCage, linen_skip: buildLinenSkip, resus_dummy: buildResusDummy, ventilator: buildVentilator, oxygen_tube: buildOxygenTube,
  sheet_body: buildSheetBody, body_trolley: buildBodyTrolley, caged_bulb: buildCagedBulb, pipes_overhead: buildPipesOverhead, corkboard: buildCorkboard,
  comb: buildComb, wedding_ring: buildWeddingRing, photo_rosa: buildPhotoRosa, toe_tag: buildToeTag, badge_wren: buildBadgeWren,
  steps_ladder: buildStepsLadder, bulb_box: buildBulbBox, clutter: buildClutter,
};

/** Every type makeProp2() knows. */
export const PROP2_TYPES = Object.keys(BUILDERS);

const F = (w, d, h, extra) => ({ place: 'floor', w, d, h, ...(extra || {}) });
const Wl = (w, h, y, d = 0.03, extra) => ({ place: 'wall', w, d, h, y, ...(extra || {}) });
const Sf = (w, d, h, extra) => ({ place: 'surface', w, d, h, ...(extra || {}) });
const Cl = (w, d, extra) => ({ place: 'ceiling', w, d, ...(extra || {}) });

/**
 * Placement notes for set dressing — same vocabulary as props.js PROP_INFO.
 * place: 'floor' (origin on the floor, centred, front toward −Z) | 'wall' (back on z = 0, sticks out toward −Z, hung
 * at its natural height: y = height of its centre, override with opts.y) | 'ceiling' (built against opts.ceil / CEIL,
 * origin on the floor below) | 'surface' (origin at its own base: put it at the y of a table top) | 'hang' (origin at
 * the point it hangs from; everything is below it). w / d / h = default overall size; top = a surface you can use.
 */
export const PROP2_INFO = {
  kiosk: F(0.52, 0.42, 1.25, { screen: { y: 1.09, faces: '-z' } }), badge_reader: Wl(0.115, 0.2, 1.2, 0.035), call_lamp: Wl(0.1, 0.19, 2.3, 0.19), in_use_lamp: Wl(0.34, 0.16, 2.34, 0.1, { streak: '-z' }),
  call_panel: Wl(0.36, 0.3, 1.45, 0.06), switch_panel: Wl(0.36, 0.15, 1.35, 0.02), key_hook: Wl(0.36, 0.1, 1.5, 0.04), wristband_printer: Sf(0.17, 0.21, 0.14),
  counter: F(2.0, 0.66, 1.1, { top: 1.1, public: '-z' }), drawer_unit: F(0.506, 0.67, 1.105, { top: 1.105, drawers: '-z' }), drug_fridge: F(0.6, 0.56, 0.85, { top: 0.85 }),
  lift_indicator: Wl(0.56, 0.12, 2.32, 0.02), key_switch: Wl(0.09, 0.14, 1.2, 0.05), pa_handset: Wl(0.13, 0.25, 1.4, 0.09), lift_doors_dead: Wl(1.3, 2.2, 1.1, 0.05, { floor: true }), card_holder: Wl(0.137, 0.092, 1.2, 0.008),
  blue_tray: Sf(0.33, 0.23, 0.05), cup_lidded: Sf(0.066, 0.066, 0.086), tray_cups: Sf(0.31, 0.22, 0.11), mint: Sf(0.07, 0.03, 0.02), teeth_cup: Sf(0.072, 0.072, 0.1), medal: Sf(0.08, 0.07, 0.006),
  slipper: Sf(0.1, 0.24, 0.07), glasses_chain: Sf(0.11, 0.14, 0.035), crossword: Sf(0.16, 0.21, 0.02), pad: Sf(0.17, 0.235, 0.03, { top: '+z' }), chart: Wl(0.235, 0.33, 0.7, 0.035, { hooksOver: 0.885 }),
  biscuits: Sf(0.27, 0.13, 0.075), mug: Sf(0.11, 0.08, 0.09), kettle: Sf(0.2, 0.26, 0.25), radio_small: Sf(0.24, 0.07, 0.19), notice_a4: Wl(0.21, 0.297, 1.5, 0.004), sticky_note: Wl(0.076, 0.076, 1.45, 0.008),
  folder: Sf(0.24, 0.32, 0.016), bank_sheet: Sf(0.21, 0.297, 0.001), wristband: Sf(0.064, 0.052, 0.022), syringe: Sf(0.17, 0.023, 0.02), drip_bag: { place: 'hang', w: 0.13, d: 0.045, h: 0.65 },
  porter_keys: Sf(0.24, 0.14, 0.02), bike_chain: { place: 'hang', w: 0.37, d: 0.04, h: 0.27 }, do_not_disturb: Wl(0.2, 0.2, 1.5, 0.02, { y_is: 'hook' }), red_coat: Sf(0.4, 0.3, 0.12, { poses: ['folded', 'chair', 'lap'] }),
  cardigan: Sf(0.34, 0.26, 0.09, { poses: ['folded', 'chair', 'lap'] }), red_rucksack: Sf(0.31, 0.25, 0.48, { straps: '+z' }), handbag: Sf(0.31, 0.125, 0.32), tissue_box: Sf(0.23, 0.12, 0.17),
  ward_bed: F(1.02, 2.14, 1.0, { top: 0.6, axis: 'z', head: '+z', rail: { x: 0.492, y: 0.94, z0: -0.7, z1: 0.8 }, backrest: { hinge: 0.15, angle: 40 } }),
  hand_rail: { place: 'rail', w: 0.45, d: 0.25, h: 0.3, note: 'origin on the rail axis (rail along Z); arm comes from +X; give it the bed rotation and put it at ward_bed rail x = -0.492, y = 0.94' },
  curtain_silhouette: Cl(3.95, 0.16, { bottom: 0.28, viewer: '-z', lamp: '+z' }), lamp_fringed: Sf(0.3, 0.3, 0.44), table_lamp: Sf(0.28, 0.28, 0.47), radio_valve: Sf(0.46, 0.2, 0.32),
  photo_frame: Sf(0.16, 0.09, 0.2), armchair: F(0.84, 0.82, 1.1, { top: 0.45 }), blanket_folded: Sf(0.44, 0.34, 0.12), flowers_fresh: Sf(0.2, 0.2, 0.46), coat_hook: Wl(0.72, 1.12, 1.62, 0.14, { y_is: 'rail' }),
  wallclock_stopped: Wl(0.3, 0.3, 2.0, 0.06), leaflet_rack: Wl(0.54, 0.62, 1.3, 0.05),
  high_chair: F(0.66, 0.72, 1.2, { top: 0.5 }), chair_stack: F(0.5, 0.75, 1.3), piano: F(1.5, 0.72, 1.26, { top: 1.255 }), jigsaw_table: F(0.78, 0.78, 0.74, { top: 0.7 }), tea_trolley: F(0.52, 0.94, 0.96, { top: 0.81 }),
  fridge_kitchen: F(0.6, 0.62, 1.72), water_jugs: Sf(0.46, 0.32, 0.22), floor_wet: F(1.6, 1.1, 0.01), wheel_lines: F(0.66, 4, 0.01, { runs: '-z' }),
  hoist_bath: F(2.14, 0.86, 1.36, { rim: 0.64, axis: 'x', taps: '-x', hoist: '+x', open: '-z' }), shower_curtain: Cl(1.8, 0.1, { bottom: 0.14, track: 2.0 }), hand_sink: Wl(0.62, 1.2, 0.86, 0.42, { y_is: 'rim', floor: true }),
  gel_dispenser: Wl(0.2, 0.42, 1.25, 0.09), towel_dispenser: Wl(0.3, 0.42, 1.45, 0.13), macerator: F(0.54, 0.82, 1.0, { top: 0.95 }), bedpan_rack: Wl(0.66, 1.12, 0.8, 0.32, { y_is: 'bottom' }),
  linen_bags: F(1.0, 0.7, 0.66), commode: F(0.56, 0.78, 0.98, { top: 0.54 }), linen_trolley: F(0.58, 1.16, 1.0, { top: 0.847, handle: '+z' }), linen_cage: F(0.76, 1.06, 1.7, { handle: '+z', flap: '-z' }),
  linen_skip: F(0.5, 0.56, 1.1), resus_dummy: Sf(0.42, 0.24, 0.8, { poses: ['sit', 'lie'] }), ventilator: F(0.56, 0.56, 1.58, { hoses: '+x' }), oxygen_tube: Wl(0.1, 0.4, 1.45, 0.12),
  sheet_body: Sf(0.74, 1.96, 0.26, { axis: 'z', head: '+z' }), body_trolley: F(0.7, 2.2, 0.98, { top: 0.82, axis: 'z', head: '+z' }), caged_bulb: Cl(0.12, 0.12, { bottom: 0.235 }),
  pipes_overhead: Cl(4, 0.52, { axis: 'x', drop: 0.42 }), corkboard: Wl(1.25, 0.95, 1.5, 0.03),
  comb: Sf(0.13, 0.03, 0.008), wedding_ring: Sf(0.024, 0.024, 0.005), photo_rosa: Sf(0.1, 0.135, 0.008), toe_tag: Sf(0.17, 0.06, 0.005), badge_wren: Sf(0.09, 0.08, 0.007),
  steps_ladder: F(0.54, 0.9, 1.26, { top: 1.265, climb: '-z' }), bulb_box: Sf(0.3, 0.3, 0.24), clutter: Sf(1, 1, 1),
};

function fallback(type) {
  const raw = new THREE.Group();
  bb(raw, C.grey, 0.3, 0.3, 0.3, 0, 0, 0);
  return finish(String(type), raw, null, { missing: true });
}

/** Things a night brings out later are single meshes, not part of a room's batch: their programs are built with the rest, before the menu. */
events.on('warmup', ({ set } = {}) => {
  if (!set) return;
  for (const [type, opts] of [['linen_trolley', {}], ['call_lamp', { state: 'red' }], ['red_coat', { pose: 'lap' }]]) {
    try {
      const p = makeProp2(type, opts), lit = [];
      p.visible = true; p.traverse((o) => { if (o.isMesh) { o.receiveShadow = true; if (o.material.emissive && o.material.map && !o.material.emissiveMap) lit.push(o); } });
      // …and once more as it is while somebody is pushing it or sitting in it (the "far light" of actors.js)
      for (const o of lit) { const c = new THREE.Mesh(o.geometry, o.material.clone()); c.material.emissiveMap = c.material.map; c.receiveShadow = true; set.add(c); }
      set.add(p);
    } catch (err) { if (G.debug) console.warn('[props2] warm', type, err); }
  }
  // the shadow play on the curtain of Room 9 draws the people behind it in plain black: one frame of it now
  const r = G.renderer;
  if (!r) return;
  try {
    const s = new THREE.Scene(), g = new THREE.PlaneGeometry(0.01, 0.01), n = g.attributes.position.count, bone = new THREE.Object3D(), rt = new THREE.WebGLRenderTarget(4, 4), was = r.getRenderTarget();
    s.overrideMaterial = silhouetteFlat();
    g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array(n * 4), 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(new Float32Array(n * 4).fill(0.25), 4));
    const plain = new THREE.Mesh(g), skinned = new THREE.SkinnedMesh(g); skinned.add(bone); skinned.bind(new THREE.Skeleton([bone]));
    plain.frustumCulled = skinned.frustumCulled = false; s.add(plain, skinned);
    r.setRenderTarget(rt); r.render(s, new THREE.OrthographicCamera(-1, 1, 1, -1, -1, 1)); r.setRenderTarget(was); rt.dispose(); skinned.skeleton.dispose();
  } catch (err) { if (G.debug) console.warn('[props2] warm silhouette', err); }
});

/**
 * Build a ward / story prop. Returns a THREE.Group whose userData is { type, collider, update?, api?, dynamic? }
 * (same conventions as props.js makeProp). Unknown types warn once and return a small grey box; a builder that
 * throws is logged and replaced the same way.
 */
export function makeProp2(type, opts = {}) {
  const b = Object.prototype.hasOwnProperty.call(BUILDERS, type) ? BUILDERS[type] : null;
  if (!b) { warnOnce('type:' + type, 'unknown prop type "' + type + '"'); return fallback(type); }
  try {
    return b(opts && typeof opts === 'object' ? opts : {});
  } catch (err) {
    console.error('[props2] failed to build "' + type + '"', err);
    return fallback(type);
  }
}

/** Advance a prop's animation if it has one. */
export function updateProp2(group, dt, t) {
  const u = group && group.userData && group.userData.update;
  if (u) u(dt, t);
}

/** Free the private canvases, materials and unit geometries (tests, hot reload). */
export function disposeProps2() {
  for (const v of own.values()) if (v && v.dispose) v.dispose();
  for (const g of geos.values()) g.dispose();
  for (const g of tints.values()) g.dispose();
  own.clear(); geos.clear(); tints.clear();
}
