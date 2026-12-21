// props.js — every piece of procedural furniture and equipment in "Dont Go In There".
//
//   makeProp(type, opts) → THREE.Group      PROP_TYPES → string[]      PROP_INFO[type] → placement notes
//
// CONVENTIONS
//   * Metres, Y up. A prop's origin is at FLOOR level in the centre of its footprint and its front / use side
//     faces −Z (a chair's occupant looks toward −Z, a cabinet's doors open toward −Z, a desk's public side is −Z).
//   * Beds, gurneys, trolleys and the autopsy table lie along Z with the HEAD at +Z and the foot at −Z — the same
//     as characters.js 'lie' poses. A bed's mattress top is at y = 0.60; a chair seat is at 0.46, a wheelchair's
//     at 0.50, with the seat centre over the origin (characters.js 'sit').
//   * WALL props (PROP_INFO[type].place === 'wall': whiteboard, clock, poster, tv, door_plate, exit_sign,
//     window_night, radiator, …) have their BACK on the plane z = 0 and stick out toward −Z. Put the origin on the
//     wall surface at floor level and rotate so −Z points into the room; they already hang at their natural
//     height (PROP_INFO[type].y is the height of their centre). They have no collider.
//   * CEILING props (ceiling_light, sign_hanging, surgical_light, curtain, curtain_u, pipe_run) are built against
//     the ceiling at opts.ceil (default CEIL from leveldata.js) with the origin still on the floor below them.
//   * SURFACE props (phone, computer, desk_lamp, note, clipboard, keys, …) have their origin at their own base:
//     set the placement y to the height of the surface they stand on (PROP_INFO[furniture].top).
//   * group.userData = { type, collider: { w, d, h, sight } | null, update?(dt, t), api?, dynamic? }.
//     collider is the footprint (w along X, d along Z) centred on the origin before rotation; sight: false means
//     "blocks feet, not eyes". Static parts are merged per material inside makeProp; moving / emissive-driven
//     parts stay separate and carry userData.dynamic, so a later mergeStatic() of the whole room keeps them alive.
//     update() and the api closures only touch those dynamic parts — never the group itself — so they keep working
//     after the room has been merged.
//
//
// EXPORTS: makeProp, PROP_TYPES, PROP_INFO (size / placement / surface heights per type), updateProp, disposeProps.
//
// OPTIONS AND APIS (everything optional; `api` = group.userData.api, `update` = group.userData.update(dt, t))
//   bed            { occupied: false | true (sleeper under the covers, hair on the pillow) | 'covered' (sheet over a body),
//                    rails: bool, hand: true | 'left' (an arm hangs off the side), hair, seed }      top 0.60
//   bed_empty      stripped mattress, bare pillow, rails down                                         top 0.60
//   gurney         { sheet, pillow, bloody }   dynamic                                                top 0.86
//   wheelchair     { blanket, color }          dynamic                                                seat 0.50
//   iv_stand       { bag, side: 'left'|'right', to: [x, y, z] (line swags to this local point), pump }
//   monitor        { state, bpm, seed }        api setState('normal'|'fast'|'flat'|'off'), bpm (get/set), state, screen    update
//   curtain        { w = 2.4, open = 0, h = 2.18 (track height), side: 'left'|'right' (end it bunches at; left = −X), ceil }
//                  api setOpen(v 0..1, instant?), open, rustle(strength), cloth                         update
//   curtain_u      { w = 2.3, d = 2.7, open, h, ceil }  U track around a bed, open end toward +Z (the head wall); same api
//   bedside        { drawer: 0..1 }                                                                    top 0.787
//   desk           { w = 2.0 }  reception counter, public side −Z                                      top 0.735, ledge 1.12
//   computer       { on = true }               api setOn(bool), on, screen
//   phone          { ringing, color }          api setRinging(bool), ringing, setHandset(bool), handset, lamp       update
//   chair_row      { count = 3, missing: i, color }      sofa / chair { color }
//   cabinet_tall   { doors: 'glass'|'solid', openable, open, empty, seed }   api setOpen(v, instant?) (moves only when openable)
//   cabinet_low    { w, ajar: i }              shelf { w, empty, seed }
//   locker         { number, open, coat, color }         api setOpen(v, instant?), open, door          update
//   lockers        { count = 4, from = 1 | numbers: [], open: [] }   api setOpen(i, v, instant?) / setOpen(v), doors, count   update
//   laundry_cart   { full, bloody, arm, text }  dynamic            med_cart, mop_bucket { mop }, wet_sign, trash_bin { color }
//   sink { mirror }, toilet                     stand against a wall on their +Z side
//   vending        { on }                       api setOn(bool), on, flicker(seconds), panel           update
//   whiteboard     { lines, w, h, y }           api setLines(lines, opts?), texture
//   noticeboard    { w, h, y, seed, sparse }    clock { time: 'HH:MM' | [h, m], y, r }  api setTime(h, m), time
//   time_clock     { time, y }                  api setTime(h, m)
//   exit_sign      { mount: 'wall'|'ceiling', on, y }    api setOn(bool), on
//   sign_hanging   { text, w, style, ceil }     door_plate { text, w, y, style }     poster { variant: name | index, w, y }
//                  poster variants: handwash, nosmoking, visiting, quiet, fire, eyechart, blood, cough
//   tv             { state, y }                 api setState('off'|'static'|'on'), state, screen       update
//   plant { seed }   body_bag { occupied = true, base: 'gurney'|'tray'|'none', tag }
//   morgue_fridge  { cols = 3, rows = 2, d = 2.2, cards: [], occupied: true | [i…], open: [] }
//                  api setDrawer(i, open, instant?), isOpen(i), setCard(i, text | null), doors, trays, count     update
//                  (drawers are numbered like their cards: 0 = top row, viewer's left)
//   autopsy_table  { bloody }                   surgical_light { on, y, tilt, ceil }  api setOn(bool), setLevel(v), on, level, head
//   instrument_tray { stand = true, bloody }    drain { bloody, stain, size }       oxygen_tank, crate { text }, boxes { seed, open, tall }
//   fire_extinguisher { sign, y }               elevator_panel { lit, text, y }      api setLit(bool), lit, button
//   radiator { w }   pipe_run { length = 4, y, ceil } (runs along X)   vent_grille { mount: 'wall'|'ceiling', w, h, y }
//   ceiling_light  { w = 1.2, d = 0.6, level, color, glow = true, broken, ceil }   api setLevel(v), level, material, panel
//   desk_lamp      { on, level, color }         api setLevel(v), setOn(bool), on, level, bulb
//   window_night   { w, h, sill = 0.95, blinds: 0..1, glow }    api flash(strength)                    update (rain, lightning)
//   blood_trail    { length = 3, w, pool, smear, prints, seed }  starts at the origin, runs toward −Z; userData.end = { x, z }
//   note { title, lines, style: 'paper'|'memo'|'chart'|'note', wall }   clipboard { hang, title, lines }   keys { count, color }
//   keycard { lanyard, color }   pill_cup { pills, spilled }   file_box { open, label }   flowers { seed }   teddy { fallen }
//   shoe { side, turn, color }   restraints { top = 0.6, w = 0.9 } (place at the bed's own position)
//
// Nothing runs at import time; canvases and materials are created on first use.

import { THREE, G, clamp, clamp01, lerp, damp, makeRng } from './core.js';
import { mat, matClone, matColor, makeTextTexture, updateTextTexture, mergeStatic, makeEcgScreen, decal } from './textures.js';
import { CEIL } from './leveldata.js';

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
  console.warn('[props] ' + msg);
}

function cached(map, key, make) {
  let v = map.get(key);
  if (v === undefined) { v = make(); map.set(key, v); }
  return v;
}

/** Material from a library name, a hex colour (shared flat paint/cloth) or a material. */
function M(m) {
  if (m && m.isMaterial) return m;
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

function add(p, geo, m, cast = true) {
  const mesh = new THREE.Mesh(geo, M(m));
  mesh.castShadow = cast;
  mesh.receiveShadow = true;
  p.add(mesh);
  return mesh;
}

/** Box centred on (x, y, z). */
function bx(p, m, w, h, d, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const o = add(p, gBox(), m);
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
    t.name = 'props:' + key;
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
  m.name = 'props:lit';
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
    m.name = 'props:' + key;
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
    m.name = 'props:cloth:' + name;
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
const glassMat = () => cached(own, 'glass1', () => { const m = mat('glass').clone(); m.forceSinglePass = true; m.name = 'props:glass'; return m; });

/** Dark, unlit-looking "switched off" glass for screens. */
const offScreen = () => cached(own, 'offscreen', () => {
  const m = mat('black').clone();
  m.color.set(0x0b0f0e);
  if ('roughness' in m) { m.roughness = 0.18; m.envMap = mat('chrome').envMap || null; m.envMapIntensity = 0.6; }
  m.name = 'props:offscreen';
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
/** Height of a supine body under a cloth (head toward +Z, hips at z = 0). covered → the cloth goes over the face. */
function bodyHeight(x, z, covered) {
  let h = Math.max(
    ell(x, z, 0, 0.30, 0.22, 0.36, 0.2), ell(x, z, 0, 0.0, 0.2, 0.24, 0.175),
    cap(x, z, -0.095, -0.8, -0.05, 0.09, 0.105, 0.15), cap(x, z, 0.095, -0.8, -0.05, 0.09, 0.105, 0.15),
    ell(x, z, -0.11, -0.83, 0.075, 0.085, 0.235), ell(x, z, 0.11, -0.83, 0.075, 0.085, 0.235),
    cap(x, z, -0.285, -0.1, 0.45, 0.065, 0.085, 0.1), cap(x, z, 0.285, -0.1, 0.45, 0.065, 0.085, 0.1));
  if (covered) h = Math.max(h, ell(x, z, 0, 0.76, 0.105, 0.125, 0.215), ell(x, z, 0, 0.6, 0.12, 0.12, 0.13));
  return h;
}

/**
 * Cloth draped over a slab: w wide (X), from z0 to z1, lying at y = top + height(x, z); the long edges hang down
 * by `drop`, and so do the ends when end0 / end1 are set. height() values are blurred so the cloth tents.
 */
function drapeGeo(key, { w, z0, z1, top, drop = 0.15, nx = 8, nz = 10, height = null, end0 = true, end1 = false, over = 0.014, blur = 1, uv = 1.3, wrinkle = 0.004, seed = 3 }) {
  return cached(geos, 'drape:' + key, () => {
    const hw = w / 2, rng = makeRng(seed);
    const xs = [], xd = [];
    xs.push(-hw - over, -hw - over * 0.55); xd.push(drop, 0.028);
    for (let i = 0; i <= nx; i++) { xs.push(lerp(-hw + 0.025, hw - 0.025, i / nx)); xd.push(0); }
    xs.push(hw + over * 0.55, hw + over); xd.push(0.028, drop);
    const zs = [], zd = [];
    if (end0) { zs.push(z0 - over, z0 - over * 0.55); zd.push(drop, 0.028); }
    for (let j = 0; j <= nz; j++) { zs.push(lerp(z0 + (end0 ? 0.025 : 0), z1 - (end1 ? 0.025 : 0), j / nz)); zd.push(0); }
    if (end1) { zs.push(z1 + over * 0.55, z1 + over); zd.push(0.028, drop); }
    const NX = xs.length, NZ = zs.length;
    let hf = new Float32Array(NX * NZ);
    if (height) for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) hf[j * NX + i] = Math.max(0, height(xs[i], zs[j]));
    for (let pass = 0; pass < blur; pass++) {
      const nf = new Float32Array(NX * NZ);
      for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
        let s = 0, n = 0;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
          const ii = i + di, jj = j + dj;
          if (ii < 0 || jj < 0 || ii >= NX || jj >= NZ) continue;
          const wgt = (di === 0 && dj === 0) ? 2 : 1;
          s += hf[jj * NX + ii] * wgt; n += wgt;
        }
        nf[j * NX + i] = Math.max(hf[j * NX + i] * 0.92, s / n);
      }
      hf = nf;
    }
    const pos = new Float32Array(NX * NZ * 3), uvs = new Float32Array(NX * NZ * 2);
    let ua = 0;
    const us = [0];
    for (let i = 1; i < NX; i++) { ua += Math.abs(xs[i] - xs[i - 1]) + Math.abs(xd[i] - xd[i - 1]); us.push(ua); }
    let va = 0;
    const vs = [0];
    for (let j = 1; j < NZ; j++) { va += Math.abs(zs[j] - zs[j - 1]) + Math.abs(zd[j] - zd[j - 1]); vs.push(va); }
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
      const k = j * NX + i, dr = Math.max(xd[i], zd[j]);
      let y = top + hf[k] * (dr > 0.1 ? 0.15 : dr > 0 ? 0.85 : 1) - dr;
      if (dr > 0.1) y += (rng() - 0.5) * 0.02; else y += (rng() - 0.5) * 2 * wrinkle;
      pos[k * 3] = xs[i]; pos[k * 3 + 1] = y; pos[k * 3 + 2] = zs[j];
      uvs[k * 2] = us[i] * uv; uvs[k * 2 + 1] = vs[j] * uv;
    }
    const idx = [];
    for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) {
      const a = j * NX + i, b = a + 1, c = a + NX, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  });
}

/** A pillow: cushion with a dent where a head has been. */
const gPillow = () => cached(geos, 'pillow', () => {
  const g = gPuff(0.5, 12, 8).clone();
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (y > 0) p.setY(i, y * (1 - 0.42 * Math.exp(-(x * x + z * z) / 0.045)) * (1 + 0.25 * Math.abs(x)));
  }
  g.computeVertexNormals();
  return g;
});

function chartMat() {
  return litCached('chart', () => makeTextTexture([
    { text: 'OBSERVATION CHART', size: 0.05, bold: true }, { text: 'HOLLOWMERE GENERAL  4E', size: 0.032 },
    { text: 'TEMP  PULSE  RESP   BP', size: 0.034 }, { text: '36.4   58    12  104/60', size: 0.034, hand: true },
    { text: '36.1   54    11   98/58', size: 0.034, hand: true }, { text: '35.8   51    10   94/55', size: 0.034, hand: true },
    { text: '35.6   47     9   90/52', size: 0.034, hand: true, color: 'red' },
  ], { style: 'chart', w: 256, h: 362, grime: 0.5 }), 0.85);
}

/** Clipboard with a sheet: board in the XY plane facing −Z, top edge at y = h. */
function clipboardAt(p, x, y, z, rx = 0, ry = 0, rz = 0, paper = null) {
  const g = new THREE.Group();
  bb(g, 'wood_desk', 0.235, 0.33, 0.006, 0, 0, 0);
  qd(g, paper || chartMat(), 0.205, 0.285, 0, 0.155, -0.0045, 0, PI, 0);
  bb(g, 'chrome', 0.11, 0.035, 0.012, 0, 0.292, -0.006);
  bb(g, 'chrome', 0.05, 0.02, 0.02, 0, 0.318, -0.008);
  g.position.set(x, y, z); g.rotation.set(rx, ry, rz);
  p.add(g);
  return g;
}

/* =================================================================== beds */

function bedFrame(g, { rails = true } = {}) {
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
  rod(g, 'chrome', 0, 0.21, 0.5, 0, 0.33, -0.02, 0.013);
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
  // fold-down side rails
  for (const sx of [-1, 1]) {
    const x = sx * 0.492, dy = rails ? 0 : -0.44, z0 = -0.12, z1 = 0.8;
    rod(g, 'chrome', x, 0.94 + dy, z0, x, 0.94 + dy, z1, 0.013, 8);
    rod(g, 'chrome', x, 0.66 + dy, z0, x, 0.66 + dy, z1, 0.011, 8);
    for (let i = 0; i <= 4; i++) { const z = lerp(z0, z1, i / 4); rod(g, 'chrome', x, 0.66 + dy, z, x, 0.94 + dy, z, 0.008); }
    if (rails) {
      rod(g, 'steel', x, 0.66, z0 + 0.12, sx * 0.46, 0.4, z0 + 0.3, 0.009);
      rod(g, 'steel', x, 0.66, z1 - 0.12, sx * 0.46, 0.4, z1 - 0.3, 0.009);
    }
  }
  // chart on the foot board
  clipboardAt(g, 0.12, 0.5, -1.064, -0.06, 0, 0.03);
}

function buildBed(o, type) {
  const raw = new THREE.Group();
  const stripped = type === 'bed_empty' || o.stripped;
  const occ = stripped ? false : o.occupied;
  bedFrame(raw, { rails: o.rails ?? !stripped });
  // mattress 0.43 .. 0.60
  bxm(raw, stripped ? 'mattress' : 'sheet', 0.9, 0.17, 1.98, 0, 0.515, 0, 1.6);
  if (stripped) {
    // bare pillow left askew and a folded blanket square at the foot
    const pl = add(raw, gPillow(), 'mattress');
    pl.scale.set(0.56, 0.12, 0.36); pl.position.set(0.06, 0.655, 0.7); pl.rotation.set(0, 0.22, 0.03);
    bxm(raw, 'blanket', 0.5, 0.05, 0.36, -0.12, 0.625, -0.72, 2.2, 0, 0.1, 0);
    bxm(raw, 'sheet', 0.46, 0.035, 0.33, -0.1, 0.667, -0.71, 2.2, 0, 0.16, 0);
  } else {
    const covered = occ === 'covered';
    const pl = add(raw, gPillow(), 'sheet');
    pl.scale.set(0.6, 0.13, 0.38); pl.position.set(0, 0.66, 0.74);
    const zTop = covered ? 0.955 : occ ? 0.62 : 0.42;
    const key = 'bed' + (occ ? (covered ? 'C' : 'O') : 'F') + (o.seed | 0);
    const blanket = drapeGeo(key, {
      w: 0.9, z0: -0.99, z1: zTop, top: 0.606, drop: 0.17, nx: occ ? 12 : 5, nz: occ ? 26 : 7, blur: occ ? 2 : 0,
      height: occ ? (x, z) => bodyHeight(x, z, true) : null, wrinkle: occ ? 0.004 : 0.003, seed: 5 + (o.seed | 0), end1: covered,
    });
    add(raw, blanket, covered ? 'sheet' : 'blanket');
    if (!covered) {
      // top sheet turned down over the blanket edge; a sleeper has it pulled right up over the face
      add(raw, drapeGeo(key + 'turn', {
        w: 0.91, z0: zTop - 0.05, z1: zTop + (occ ? 0.17 : 0.06), top: occ ? 0.628 : 0.614, drop: 0.12, nx: occ ? 12 : 4, nz: occ ? 6 : 3, blur: occ ? 2 : 0, end0: false,
        height: occ ? (x, z) => bodyHeight(x, z, true) : null, wrinkle: 0.002, seed: 8,
      }), 'sheet');
      if (occ) {
        // all that shows of the sleeper: grey hair on the pillow (and, if asked, a hand that has slipped off the edge)
        const hair = o.hair ?? 0x54585a, hx = num(o.headTurn, 0.45) * 0.03;
        sp(raw, hair, 0.084, 0.072, 0.09, 0.012 + hx, 0.762, 0.8, 10, 6);
        sp(raw, hair, 0.06, 0.02, 0.05, -0.05 + hx, 0.728, 0.86, 7, 4);
        sp(raw, hair, 0.045, 0.016, 0.06, 0.08 + hx, 0.722, 0.84, 7, 4);
        if (o.hand) {
          const skin = o.skin ?? 'skin_pale', side = o.hand === 'left' ? -1 : 1;
          rod(raw, skin, side * 0.36, 0.65, 0.1, side * 0.47, 0.6, 0.08, 0.03, 7);
          rod(raw, skin, side * 0.47, 0.6, 0.08, side * 0.5, 0.46, 0.07, 0.026, 7);
          pf(raw, skin, 0.03, 0.13, 0.075, side * 0.505, 0.39, 0.068, 0, 0, side * 0.1, 0.6, 8, 5);
        }
      }
    }
  }
  return finish(type, raw, col(1.02, 2.14, 1.0), { top: 0.6 });
}

function buildGurney(o) {
  const raw = new THREE.Group();
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    castor(raw, sx * 0.27, sz * 0.78, 0.065, 0.17, 'chrome');
    rod(raw, 'chrome', sx * 0.27, 0.16, sz * 0.78, sx * 0.3, 0.76, sz * 0.84, 0.016, 8);
  }
  // lower frame + shelf tray, X braces
  for (const sx of [-1, 1]) rod(raw, 'chrome', sx * 0.275, 0.3, -0.79, sx * 0.275, 0.3, 0.79, 0.013);
  for (const sz of [-1, 1]) rod(raw, 'chrome', -0.275, 0.3, sz * 0.79, 0.275, 0.3, sz * 0.79, 0.013);
  bx(raw, 'steel', 0.5, 0.012, 1.3, 0, 0.3, 0);
  for (const sx of [-1, 1]) {
    rod(raw, 'chrome', sx * 0.285, 0.32, -0.6, sx * 0.295, 0.74, 0.5, 0.009);
    rod(raw, 'chrome', sx * 0.285, 0.32, 0.6, sx * 0.295, 0.74, -0.5, 0.009);
  }
  // top frame, deck, pad (top at 0.85)
  for (const sx of [-1, 1]) rod(raw, 'chrome', sx * 0.305, 0.77, -0.93, sx * 0.305, 0.77, 0.93, 0.017, 8);
  for (const sz of [-1, 1]) rod(raw, 'chrome', -0.305, 0.77, sz * 0.93, 0.305, 0.77, sz * 0.93, 0.017, 8);
  bx(raw, 'steel', 0.6, 0.015, 1.84, 0, 0.782, 0);
  pf(raw, C.vinylBlk, 0.6, 0.07, 1.84, 0, 0.816, 0, 0, 0, 0, 0.25);
  // push handles at the head, drop rails low along the sides, IV socket
  pipe(raw, 'chrome', [[-0.24, 0.77, 0.93], [-0.24, 0.98, 1.02], [0.24, 0.98, 1.02], [0.24, 0.77, 0.93]], 0.014, 8);
  for (const sx of [-1, 1]) {
    rod(raw, 'chrome', sx * 0.34, 0.71, -0.55, sx * 0.34, 0.71, 0.55, 0.011);
    for (const z of [-0.55, 0, 0.55]) rod(raw, 'chrome', sx * 0.34, 0.71, z, sx * 0.31, 0.77, z, 0.008);
  }
  rod(raw, 'chrome', -0.29, 0.77, -0.9, -0.29, 0.93, -0.9, 0.012);
  if (o.sheet !== false) {
    add(raw, drapeGeo('gurney', { w: 0.6, z0: -0.92, z1: 0.92, top: 0.857, drop: 0.09, nx: 3, nz: 6, end1: true, wrinkle: 0.004, seed: 9 }), 'sheet');
    if (o.pillow !== false) { const pl = add(raw, gPillow(), 'sheet'); pl.scale.set(0.46, 0.09, 0.28); pl.position.set(0, 0.905, 0.72); }
  }
  if (o.bloody) {
    const d = decal('blood_smear', 0.45, 0.6);
    d.rotation.set(-PI / 2, 0, 0.4); d.position.set(0.03, 0.868, -0.1); raw.add(d);
  }
  return finish('gurney', raw, col(0.72, 2.0, 1.0), { top: 0.86, dynamic: true });
}

/* ============================================================ wheelchair */

function wheel(p, x, y, z, r, tube, spokes = 6, rim = true) {
  ring(p, 'rubber', r - tube, tube, x, y, z, 0, PI / 2, 0, 5, 16);
  ring(p, 'chrome', r - tube * 2.2, tube * 0.45, x, y, z, 0, PI / 2, 0, 4, 16);
  for (let i = 0; i < spokes / 2; i++) bx(p, 'chrome', 0.006, (r - tube * 2) * 2, 0.012, x, y, z, i * TAU / spokes, 0, 0);
  cyr(p, 'steel', 0.03, 0.05, x, y, z, 0, 0, PI / 2, 8);
  if (rim) ring(p, 'chrome', r - tube * 3.2, 0.007, x + Math.sign(x) * 0.03, y, z, 0, PI / 2, 0, 4, 16);
}

function buildWheelchair(o) {
  const raw = new THREE.Group();
  const hw = 0.24, seat = 0.5;
  for (const sx of [-1, 1]) {
    const x = sx * hw;
    wheel(raw, sx * 0.3, 0.3, 0.12, 0.3, 0.018);
    // front castor
    ring(raw, 'rubber', 0.058, 0.017, sx * 0.25, 0.075, -0.38, 0, PI / 2, 0, 5, 10);
    cyr(raw, 'steel', 0.02, 0.03, sx * 0.25, 0.075, -0.38, 0, 0, PI / 2, 6);
    rod(raw, 'chrome', sx * 0.25, 0.075, -0.38, sx * 0.25, 0.2, -0.34, 0.01);
    rod(raw, 'chrome', sx * 0.25, 0.2, -0.34, x, 0.3, -0.3, 0.012);
    // side frame: front post, seat rail, lower rail, back post + push handle
    rod(raw, 'chrome', x, 0.2, -0.3, x, seat + 0.2, -0.26, 0.012, 8);
    rod(raw, 'chrome', x, seat - 0.02, -0.26, x, seat - 0.02, 0.2, 0.012, 8);
    rod(raw, 'chrome', x, 0.3, -0.3, x, 0.3, 0.14, 0.012, 8);
    rod(raw, 'chrome', x, 0.26, 0.17, x, 0.95, 0.24, 0.013, 8);
    rod(raw, 'chrome', x, 0.95, 0.24, x, 0.95, 0.36, 0.013, 8);
    rod(raw, 'rubber', x, 0.95, 0.3, x, 0.95, 0.4, 0.018, 8);
    // armrest loop + pad, skirt guard
    pipe(raw, 'chrome', [[x, seat + 0.2, -0.26], [x, seat + 0.21, 0.2]], 0.011, 8);
    pf(raw, C.vinylBlk, 0.05, 0.03, 0.3, x, seat + 0.225, -0.03, 0, 0, 0, 0.4);
    bx(raw, C.vinylBlk, 0.006, 0.17, 0.4, sx * (hw + 0.012), seat + 0.1, -0.02);
    // footrest: hanger tube + plate
    pipe(raw, 'chrome', [[x, seat - 0.02, -0.26], [sx * 0.2, 0.17, -0.5], [sx * 0.14, 0.13, -0.5]], 0.011);
    bx(raw, C.vinylBlk, 0.12, 0.01, 0.1, sx * 0.135, 0.125, -0.5, -0.12, 0, 0);
    // brake lever
    rod(raw, 'chrome', x, 0.34, -0.14, sx * (hw + 0.03), 0.6, -0.2, 0.006);
  }
  // cross brace under the seat, axle
  rod(raw, 'chrome', -hw, 0.3, -0.2, hw, seat - 0.03, 0.12, 0.011);
  rod(raw, 'chrome', hw, 0.3, -0.2, -hw, seat - 0.03, 0.12, 0.011);
  // sling seat and back
  const sling = o.color ?? C.vinyl;
  pf(raw, sling, hw * 2 - 0.01, 0.035, 0.44, 0, seat - 0.008, -0.03, 0, 0, 0, 0.3);
  pf(raw, sling, hw * 2 - 0.01, 0.4, 0.03, 0, 0.75, 0.222, 0.1, 0, 0, 0.3);
  if (o.blanket) {
    // a folded blanket left on the seat
    bxm(raw, 'blanket', 0.38, 0.06, 0.34, 0, seat + 0.045, -0.04, 2.2, 0, 0.08, 0);
  }
  return finish('wheelchair', raw, col(0.66, 1.0, 0.96), { top: seat, dynamic: true });
}

/* ================================================================ IV stand */

function starBase(p, r, n = 5, metal = 'chrome', wheelR = 0.03) {
  for (let i = 0; i < n; i++) {
    const a = i * TAU / n + 0.3, cx = Math.cos(a), sz = Math.sin(a);
    rod(p, metal, 0, 0.09, 0, cx * r, wheelR * 2 + 0.01, sz * r, 0.013, 6);
    cyr(p, 'rubber', wheelR, 0.022, cx * r, wheelR, sz * r, 0, -a, PI / 2, 8);
  }
  cy(p, metal, 0.035, 0.06, 0, 0.06, 0, 8);
}

function buildIvStand(o) {
  const raw = new THREE.Group();
  starBase(raw, 0.26);
  cy(raw, 'chrome', 0.014, 1.05, 0, 0.1, 0, 8);
  cy(raw, 'chrome', 0.022, 0.05, 0, 1.12, 0, 8);
  cy(raw, 'chrome', 0.009, 0.82, 0, 1.15, 0, 6);
  const top = 1.97;
  for (let i = 0; i < 4; i++) {
    const a = i * PI / 2 + 0.4, cx = Math.cos(a), sz = Math.sin(a);
    pipe(raw, 'chrome', [[0, top - 0.02, 0], [cx * 0.09, top, sz * 0.09], [cx * 0.115, top - 0.035, sz * 0.115]], 0.005);
  }
  if (o.bag !== false) {
    const bagM = clearMat('ivbag', 0xc4d2c8, 0.62), tubeM = clearMat('ivtube', 0xcfd8cf, 0.55);
    const a = 0.4, hx = Math.cos(a) * 0.115, hz = Math.sin(a) * 0.115;
    const g = new THREE.Group();
    pf(g, bagM, 0.115, 0.2, 0.035, 0, -0.14, 0, 0, 0, 0, 0.35);
    bx(g, 'white', 0.07, 0.07, 0.002, 0, -0.13, -0.019);
    bx(g, bagM, 0.03, 0.035, 0.012, 0, -0.022, 0);
    cy(g, tubeM, 0.011, 0.05, 0, -0.31, 0, 6);
    cy(g, 'white', 0.007, 0.03, 0, -0.26, 0, 6);
    g.position.set(hx, top - 0.035, hz); g.rotation.y = -a + PI / 2;
    raw.add(g);
    // the line: down from the drip chamber, a lazy loop, then away toward the bed side (+X by default)
    const side = o.side === 'left' ? -1 : 1, y0 = top - 0.345;
    const P0 = [hx, y0, hz];
    let P1, P2;
    if (Array.isArray(o.to)) {
      // in use: the line swags across to a point given in the stand's own space (a hand on the bed)
      P2 = [num(o.to[0], 0.5), num(o.to[1], 0.7), num(o.to[2], 0)];
      P1 = [(P0[0] + P2[0]) / 2, Math.min(P0[1], P2[1]) - 0.75, (P0[2] + P2[2]) / 2];
    } else {
      // idle: looped down and back up to the clamp on the pole
      P2 = [0.016 * side, 1.16, 0.012];
      P1 = [hx + 0.16 * side, -0.25, hz + 0.1];
    }
    const line = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12, a = (1 - t) * (1 - t), b = 2 * t * (1 - t), c = t * t;
      line.push([a * P0[0] + b * P1[0] + c * P2[0], a * P0[1] + b * P1[1] + c * P2[1], a * P0[2] + b * P1[2] + c * P2[2]]);
    }
    pipe(raw, tubeM, line, 0.004, 5);
    if (!Array.isArray(o.to)) ring(raw, tubeM, 0.03, 0.004, 0, 1.13, 0, PI / 2 + 0.25, 0, 0, 4, 10);
    bx(raw, 'white', 0.02, 0.035, 0.014, line[3][0], line[3][1], line[3][2]);
  }
  if (o.pump) {
    bb(raw, 'plastic_cream', 0.14, 0.2, 0.1, 0, 1.2, -0.06);
    bx(raw, 'black', 0.09, 0.05, 0.004, 0, 1.345, -0.111);
    bx(raw, 'green_led', 0.012, 0.012, 0.004, 0.045, 1.27, -0.111);
  }
  return finish('iv_stand', raw, col(0.46, 0.46, 1.95));
}

/* ================================================================= monitor */

function buildMonitor(o) {
  const raw = new THREE.Group();
  starBase(raw, 0.25, 5, 'steel');
  cy(raw, 'steel', 0.02, 0.92, 0, 0.1, 0, 8);
  // wire basket with a coiled lead and a spare cuff
  bx(raw, 'steel', 0.3, 0.01, 0.2, 0, 0.6, 0);
  for (const sx of [-1, 1]) bx(raw, 'steel', 0.008, 0.1, 0.2, sx * 0.15, 0.65, 0);
  for (const sz of [-1, 1]) bx(raw, 'steel', 0.3, 0.1, 0.008, 0, 0.65, sz * 0.1);
  pf(raw, 'plastic_dark', 0.13, 0.06, 0.1, -0.06, 0.635, 0, 0, 0.3, 0, 0.6);
  ring(raw, 'black', 0.05, 0.008, 0.07, 0.62, 0.01, PI / 2, 0, 0, 4, 10);
  // mounting plate + the monitor
  bx(raw, 'steel', 0.26, 0.015, 0.22, 0, 1.025, 0);
  bb(raw, 'plastic_cream', 0.38, 0.31, 0.27, 0, 1.035, 0.005);
  bx(raw, 'plastic_dark', 0.3, 0.235, 0.012, -0.03, 1.2, -0.131);
  pipe(raw, 'plastic_cream', [[-0.13, 1.345, 0], [-0.13, 1.385, 0], [0.13, 1.385, 0], [0.13, 1.345, 0]], 0.011);
  for (let i = 0; i < 4; i++) cyr(raw, 'plastic_dark', 0.013, 0.012, 0.155, 1.29 - i * 0.045, -0.134, PI / 2, 0, 0, 8);
  bx(raw, 'green_led', 0.012, 0.012, 0.004, 0.155, 1.09, -0.131);
  bx(raw, 'plastic_dark', 0.3, 0.004, 0.2, 0, 1.3465, 0.01);
  // leads hanging down the side and trailing off
  pipe(raw, 'black', [[0.19, 1.1, 0.03], [0.21, 0.8, 0.04], [0.19, 0.5, 0.02], [0.24, 0.3, -0.03]], 0.004, 5);
  pipe(raw, 'black', [[0.19, 1.14, 0.06], [0.22, 0.95, 0.08], [0.2, 0.75, 0.07], [0.17, 0.66, 0.04]], 0.004, 5);

  const small = G.isTouch;
  const ecg = makeEcgScreen(small ? 192 : 256, small ? 144 : 192);
  const screen = dyn(qd(raw, basicTex(ecg.texture), 0.27, 0.205, -0.03, 1.2, -0.1385, 0, PI, 0), 'screen');
  const halo = glow(raw, glowMat(0x46ffa0, 0.09), 0.8, 0.66, -0.03, 1.2, -0.15, 0, PI, 0);
  const alarm = dyn(bx(raw, 'red_led', 0.05, 0.016, 0.03, 0.12, 1.352, -0.08), 'alarm');
  alarm.castShadow = false; alarm.visible = false;
  let state = 'normal', bpm = Number.isFinite(o.bpm) ? o.bpm : null, clock = (hashStr(o.seed ?? 'm') % 400) / 100, acc = 1, seen = true, drawnOff = false;
  screen.onBeforeRender = () => { seen = true; };
  const api = {
    setState(s) {
      state = (s === 'fast' || s === 'flat' || s === 'off') ? s : 'normal';
      acc = 1; drawnOff = false;
      halo.visible = state !== 'off';
      if (state !== 'flat') alarm.visible = false;
    },
    get state() { return state; },
    get bpm() { return bpm ?? (state === 'fast' ? 148 : state === 'flat' || state === 'off' ? 0 : 72); },
    set bpm(v) { bpm = Number.isFinite(v) && v > 0 ? v : null; },
    screen,
  };
  api.setState(o.state);
  const update = (dt) => {
    clock += dt; acc += dt;
    if (state === 'flat') alarm.visible = (clock * 2.2) % 1 < 0.5;
    if (acc < 1 / 15) return;
    if (!seen || (state === 'off' && drawnOff)) return;
    seen = false; acc = 0; drawnOff = state === 'off';
    ecg.update(clock, state, bpm ?? undefined);
  };
  ecg.update(clock, state, bpm ?? undefined);
  return finish('monitor', raw, col(0.5, 0.5, 1.4), { update, api });
}

/* ================================================================ curtains */

/**
 * Pleated cloth hanging from a track. `runs` = [{ len, at(s, out) }] where at() writes the track point at arc
 * length s into out = [x, z, nx, nz] (n = horizontal unit normal). Cloth is anchored at s = 0 and bunches there.
 */
function makeCloth(runs, yTop, yBot, material) {
  const FULL = 1.16, ROWS = 4;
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
          let off = zig * amp * (0.75 + 0.45 * f);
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

function buildCurtain(o) {
  const raw = new THREE.Group();
  const w = clamp(num(o.w, 2.4), 0.6, 8), ceil = ceilOf(o), yT = Math.min(num(o.h, 2.18), ceil - 0.02), side = o.side === 'right' ? -1 : 1;
  bx(raw, 'steel', w, 0.03, 0.028, 0, yT + 0.015, 0);
  const n = Math.max(2, Math.round(w / 1.3) + 1);
  for (let i = 0; i < n; i++) hanger(raw, lerp(-w / 2 + 0.06, w / 2 - 0.06, i / (n - 1)), 0, yT + 0.03, ceil);
  const cloth = makeCloth([{ len: w - 0.04, at(s, out) { out[0] = side * (-w / 2 + 0.02 + s); out[1] = 0; out[2] = 0; out[3] = 1; } }], yT - 0.005, 0.3, o.material || 'curtain');
  raw.add(cloth.mesh);
  const { api, update } = curtainApi(cloth, o.open);
  return finish('curtain', raw, null, { api, update });
}

function buildCurtainU(o) {
  const raw = new THREE.Group();
  const w = clamp(num(o.w, 2.3), 1.2, 6), d = clamp(num(o.d, 2.7), 1.0, 6), ceil = ceilOf(o), yT = Math.min(num(o.h, 2.18), ceil - 0.02);
  const hw = w / 2, hd = d / 2, r = 0.32, y = yT + 0.015;
  // track: two sides, the foot run, quarter-circle corners in three chords
  for (const sx of [-1, 1]) {
    bx(raw, 'steel', 0.028, 0.03, d - r, sx * hw, y, r / 2);
    let px = sx * hw, pz = -hd + r;
    for (let i = 1; i <= 3; i++) {
      const a = i / 3 * PI / 2, nx = sx * (hw - r + r * Math.cos(a)), nz = -hd + r - r * Math.sin(a);
      const len = Math.hypot(nx - px, nz - pz);
      bx(raw, 'steel', 0.028, 0.03, len + 0.01, (px + nx) / 2, y, (pz + nz) / 2, 0, Math.atan2(nx - px, nz - pz), 0);
      px = nx; pz = nz;
    }
    hanger(raw, sx * hw, hd - 0.06, y, ceil);
    hanger(raw, sx * hw, -hd + r + 0.05, y, ceil);
  }
  bx(raw, 'steel', w - 2 * r, 0.03, 0.028, 0, y, -hd);
  hanger(raw, 0, -hd, y, ceil);
  const straight = d - r - 0.02, arc = r * PI / 2, half = straight + arc + (hw - r);
  const run = (sx) => ({
    len: half - 0.01,
    at(s, out) {
      if (s <= straight) { out[0] = sx * hw; out[1] = hd - 0.02 - s; out[2] = sx; out[3] = 0; return; }
      if (s <= straight + arc) {
        const a = (s - straight) / r;
        out[0] = sx * (hw - r + r * Math.cos(a)); out[1] = -hd + r - r * Math.sin(a); out[2] = sx * Math.cos(a); out[3] = -Math.sin(a);
        return;
      }
      out[0] = sx * (hw - r - (s - straight - arc)); out[1] = -hd; out[2] = 0; out[3] = -1;
    },
  });
  const cloth = makeCloth([run(-1), run(1)], yT - 0.005, 0.3, o.material || 'curtain');
  raw.add(cloth.mesh);
  const { api, update } = curtainApi(cloth, o.open);
  return finish('curtain_u', raw, null, { api, update });
}

/* =============================================================== furniture */

function handle(p, x, y, z, w = 0.1, vertical = false, m = 'chrome') {
  // a D-handle standing 2.5 cm proud of a face at z (face looks toward −Z)
  if (vertical) pipe(p, m, [[x, y - w / 2, z], [x, y - w / 2, z - 0.028], [x, y + w / 2, z - 0.028], [x, y + w / 2, z]], 0.006, 5);
  else pipe(p, m, [[x - w / 2, y, z], [x - w / 2, y, z - 0.028], [x + w / 2, y, z - 0.028], [x + w / 2, y, z]], 0.006, 5);
}

function buildBedside(o) {
  const raw = new THREE.Group();
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) castor(raw, sx * 0.18, sz * 0.17, 0.025, 0.065);
  bb(raw, 'plastic_cream', 0.44, 0.7, 0.42, 0, 0.065, 0);
  bb(raw, 'wood_desk', 0.47, 0.022, 0.45, 0, 0.765, 0);
  bb(raw, 'plastic_cream', 0.47, 0.035, 0.012, 0, 0.787, 0.219);
  for (const sx of [-1, 1]) bb(raw, 'plastic_cream', 0.012, 0.035, 0.45, sx * 0.229, 0.787, 0);
  // drawer (slightly open if asked), open shelf gap, door
  const dz = -0.214 - clamp01(num(o.drawer, 0)) * 0.18;
  bx(raw, 'wood_desk', 0.41, 0.13, 0.014, 0, 0.685, dz);
  if (o.drawer) { bx(raw, 'plastic_cream', 0.38, 0.1, 0.17, 0, 0.675, dz + 0.09); }
  handle(raw, 0, 0.685, dz - 0.007, 0.1);
  bx(raw, 'black', 0.41, 0.1, 0.01, 0, 0.555, -0.206);
  bx(raw, 'wood_desk', 0.41, 0.42, 0.014, 0, 0.285, -0.214);
  handle(raw, 0.14, 0.42, -0.221, 0.09, true);
  // towel rail on the side
  pipe(raw, 'chrome', [[0.22, 0.62, -0.14], [0.255, 0.62, -0.14], [0.255, 0.62, 0.14], [0.22, 0.62, 0.14]], 0.006, 5);
  return finish('bedside', raw, col(0.48, 0.46, 0.8), { top: 0.787 });
}

function buildOverbedTable(o) {
  const raw = new THREE.Group();
  const cx = 0.36;
  for (const sz of [-1, 1]) {
    bx(raw, 'steel', 0.76, 0.035, 0.05, 0, 0.085, sz * 0.17);
    castor(raw, -0.34, sz * 0.17, 0.028, 0.07);
    castor(raw, 0.34, sz * 0.17, 0.028, 0.07);
  }
  bx(raw, 'steel', 0.05, 0.035, 0.39, cx, 0.085, 0);
  bb(raw, 'steel', 0.06, 0.5, 0.06, cx, 0.1, 0);
  bb(raw, 'chrome', 0.04, 0.36, 0.04, cx, 0.58, 0);
  bx(raw, 'steel', 0.3, 0.02, 0.1, cx - 0.12, 0.93, 0);
  bb(raw, 'wood_desk', 0.84, 0.024, 0.42, 0, 0.94, 0);
  for (const sz of [-1, 1]) bb(raw, 'plastic_cream', 0.84, 0.034, 0.012, 0, 0.94, sz * 0.214);
  for (const sx of [-1, 1]) bb(raw, 'plastic_cream', 0.012, 0.034, 0.44, sx * 0.424, 0.94, 0);
  rod(raw, 'black', cx + 0.03, 0.9, 0.05, cx + 0.1, 0.9, 0.05, 0.008);
  return finish('overbed_table', raw, col(0.86, 0.44, 0.97), { top: 0.964 });
}

function buildDesk(o) {
  const raw = new THREE.Group();
  const w = clamp(num(o.w, 2.0), 0.6, 8), hw = w / 2;
  // public face: plinth, cream laminate, teal band, timber bumper rail, the ledge on top
  bb(raw, 'black', w - 0.02, 0.1, 0.03, 0, 0, -0.355);
  bb(raw, 'plastic_cream', w, 0.98, 0.04, 0, 0.1, -0.38);
  bx(raw, C.teal, w, 0.16, 0.006, 0, 0.62, -0.403);
  bx(raw, 'wood_dark', w, 0.07, 0.03, 0, 0.86, -0.41);
  bb(raw, 'wood_desk', w + 0.02, 0.04, 0.34, 0, 1.08, -0.27);
  bx(raw, 'plastic_cream', w, 0.34, 0.03, 0, 0.91, -0.115);
  // staff side: worktop, gables, a drawer pedestal and a cable tray
  bb(raw, 'wood_desk', w, 0.03, 0.74, 0, 0.705, 0.03);
  for (const sx of [-1, 1]) {
    bb(raw, 'plastic_cream', 0.03, 0.705, 0.76, sx * (hw - 0.015), 0, 0.02);
    bb(raw, 'plastic_cream', 0.03, 0.345, 0.3, sx * (hw - 0.015), 0.735, -0.25);
  }
  if (w >= 1.2) {
    const px = hw - 0.26;
    bb(raw, C.grey, 0.4, 0.56, 0.5, px, 0.14, 0.1);
    for (let i = 0; i < 3; i++) {
      bx(raw, C.greyLt, 0.37, 0.165, 0.012, px, 0.6 - i * 0.185, 0.356);
      rod(raw, 'chrome', px - 0.06, 0.6 - i * 0.185, 0.372, px + 0.06, 0.6 - i * 0.185, 0.372, 0.006, 5);
    }
  }
  return finish('desk', raw, col(w + 0.02, 0.84, 1.12), { top: 0.735, ledge: 1.12 });
}

function buildDeskOffice(o) {
  const raw = new THREE.Group();
  bb(raw, 'wood_desk', 1.4, 0.03, 0.7, 0, 0.71, 0);
  bx(raw, 'wood_dark', 1.4, 0.03, 0.006, 0, 0.725, -0.352);
  bb(raw, C.grey, 0.03, 0.71, 0.62, -0.665, 0, 0);
  bb(raw, C.grey, 0.42, 0.63, 0.62, 0.47, 0.08, 0);
  bb(raw, 'black', 0.4, 0.08, 0.58, 0.47, 0, 0);
  for (let i = 0; i < 3; i++) {
    const y = 0.6 - i * 0.2;
    bx(raw, C.greyLt, 0.38, 0.18, 0.012, 0.47, y, -0.316);
    handle(raw, 0.47, y + 0.02, -0.322, 0.12);
  }
  cyr(raw, 'chrome', 0.012, 0.006, 0.62, 0.66, -0.323, PI / 2, 0, 0, 8);
  bx(raw, C.grey, 0.9, 0.36, 0.018, -0.2, 0.5, 0.3);
  rod(raw, 'steel', -0.65, 0.12, 0.28, 0.26, 0.12, 0.28, 0.012);
  return finish('desk_office', raw, col(1.42, 0.72, 0.75), { top: 0.74 });
}

function crtMat() {
  return cached(own, 'crt', () => basicTex(canvasTex('crt', 256, 192, (ctx, w, h) => {
    ctx.fillStyle = '#031208'; ctx.fillRect(0, 0, w, h);
    const g = ctx.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w * 0.7);
    g.addColorStop(0, 'rgba(40,120,70,0.22)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.font = 'bold 12px "Courier New", monospace'; ctx.textBaseline = 'top';
    ctx.shadowColor = '#3cff8c'; ctx.shadowBlur = 4; ctx.fillStyle = '#6dffa6';
    const L = ['HOLLOWMERE GENERAL HOSPITAL', 'PATIENT ADMINISTRATION  v2.3', '----------------------------', '', ' WARD 4 EAST  (LARKSPUR)', '', ' SESSION LOCKED', '', ' STAFF ID : ______', ' PASSWORD : ______', '', ' F1 HELP          F9 LOG OFF'];
    L.forEach((s, i) => ctx.fillText(s, 14, 14 + i * 13.5));
    ctx.fillRect(96, 14 + 8 * 13.5, 8, 11);
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    for (let y = 0; y < h; y += 3) ctx.fillRect(0, y, w, 1);
  })));
}

function buildComputer(o) {
  const raw = new THREE.Group();
  // desktop case under the monitor
  bb(raw, 'plastic_cream', 0.42, 0.11, 0.4, 0, 0, 0.05);
  bx(raw, C.enamelDk, 0.14, 0.012, 0.004, 0.1, 0.075, -0.152);
  bx(raw, C.enamelDk, 0.14, 0.012, 0.004, 0.1, 0.045, -0.152);
  bx(raw, 'green_led', 0.008, 0.008, 0.004, -0.17, 0.03, -0.152);
  for (let i = 0; i < 4; i++) bx(raw, C.enamelDk, 0.1, 0.004, 0.004, -0.1, 0.03 + i * 0.016, -0.152);
  // CRT: swivel foot, bezel, tapering tube housing
  cy(raw, 'plastic_cream', 0.09, 0.035, 0, 0.11, 0.02, 10, 0.7);
  bb(raw, 'plastic_cream', 0.37, 0.31, 0.07, 0, 0.145, -0.115);
  const back = fr(raw, 'plastic_cream', 0.35, 0.3, 0.29, 0.6, 0, 0, 0, PI / 2, 0, 0);
  back.position.set(0, 0.3, 0.07);
  bx(raw, C.enamelDk, 0.3, 0.008, 0.2, 0, 0.452, 0.04);
  bx(raw, 'plastic_dark', 0.3, 0.235, 0.008, 0, 0.31, -0.151);
  // keyboard, mouse
  bx(raw, 'plastic_cream', 0.44, 0.025, 0.16, 0, 0.016, -0.34, 0.07, 0, 0);
  bx(raw, C.enamelDk, 0.41, 0.012, 0.125, 0, 0.026, -0.338, 0.07, 0, 0);
  pf(raw, 'plastic_cream', 0.06, 0.032, 0.1, 0.33, 0.016, -0.32, 0, 0.15, 0, 0.6);
  pipe(raw, C.enamelDk, [[0.33, 0.01, -0.27], [0.3, 0.006, -0.16], [0.21, 0.006, -0.1]], 0.003, 4);
  pipe(raw, C.enamelDk, [[0, 0.02, -0.26], [-0.08, 0.006, -0.2], [-0.2, 0.006, -0.14]], 0.003, 4);

  const screen = dyn(qd(raw, offScreen(), 0.275, 0.21, 0, 0.31, -0.1555, 0, PI, 0), 'screen');
  const halo = glow(raw, glowMat(0x3cff96, 0.1), 0.75, 0.6, 0, 0.31, -0.165, 0, PI, 0);
  let on = false;
  const api = {
    setOn(v) { on = !!v; screen.material = on ? crtMat() : offScreen(); halo.visible = on; },
    get on() { return on; },
    screen,
  };
  api.setOn(o.on !== false);
  return finish('computer', raw, null, { api });
}

function keypadMat() {
  return litCached('keypad', () => canvasTex('keypad', 64, 64, (ctx) => {
    ctx.fillStyle = '#2a2c2a'; ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = '#b9b5a0';
    for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) ctx.fillRect(6 + c * 19, 4 + r * 15, 14, 10);
  }), 0.6);
}

function buildPhone(o) {
  const raw = new THREE.Group();
  const body = o.color ?? 'plastic_cream';
  // wedge body rising toward the back, cradle, keypad, speed-dial strip
  bb(raw, body, 0.2, 0.02, 0.21, 0, 0, 0.004);
  const deck = new THREE.Group();
  deck.position.set(0, 0.04, 0); deck.rotation.x = -0.17;
  raw.add(deck);
  bx(deck, body, 0.2, 0.05, 0.22, 0, 0, 0);
  qd(deck, keypadMat(), 0.085, 0.1, 0.04, 0.0256, -0.03, -PI / 2, 0, 0);
  bx(deck, 'white', 0.028, 0.002, 0.09, 0.04, 0.026, 0.065);
  for (const sz of [-1, 1]) bx(deck, body, 0.062, 0.022, 0.03, -0.055, 0.034, sz * 0.075);
  // curly cord
  const cord = [];
  for (let i = 0; i <= 8; i++) cord.push([-0.11 - 0.012 * (i & 1), 0.012 + (i & 1) * 0.008, -0.09 + i * 0.012]);
  cord.unshift([-0.07, 0.05, -0.1]);
  cord.push([-0.1, 0.02, 0.06]);
  pipe(raw, 'black', cord, 0.003, 4);
  // handset (separate: the story lifts it)
  const hs = new THREE.Group();
  pf(hs, body, 0.046, 0.03, 0.21, 0, 0.012, 0, 0, 0, 0, 0.5);
  pf(hs, body, 0.056, 0.04, 0.06, 0, -0.004, -0.082, 0, 0, 0, 0.6);
  pf(hs, body, 0.056, 0.04, 0.06, 0, -0.004, 0.082, 0, 0, 0, 0.6);
  hs.position.set(-0.055, 0.105, 0); hs.rotation.x = -0.17;
  const handset = pack(hs, 'handset');
  raw.add(handset);
  const lamp = dyn(bx(deck, 'red_led', 0.016, 0.008, 0.016, -0.005, 0.029, 0.085), 'lamp');
  lamp.castShadow = false; lamp.visible = false;
  bx(deck, C.redDk, 0.018, 0.006, 0.018, -0.005, 0.027, 0.085).castShadow = false;
  let ringing = false, clock = 0;
  const api = {
    setRinging(v) { ringing = !!v; clock = 0; if (!ringing) { lamp.visible = false; handset.rotation.z = 0; } },
    get ringing() { return ringing; },
    /** Show / hide the handset (hidden while someone holds a copy of it). */
    setHandset(v) { handset.visible = !!v; },
    handset, lamp,
  };
  const update = (dt) => {
    if (!ringing) return;
    clock += dt;
    // British cadence: ring-ring … pause
    const c = clock % 3, on = (c < 0.4) || (c > 0.6 && c < 1.0);
    lamp.visible = on && ((clock * 14) % 1 < 0.6);
    handset.rotation.z = on && handset.visible ? Math.sin(clock * 95) * 0.02 : 0;
  };
  if (o.ringing) api.setRinging(true);
  return finish('phone', raw, null, { api, update });
}

function buildChair(o) {
  const raw = new THREE.Group();
  const fab = o.color ?? 'fabric_chair', leg = 'black';
  for (const sx of [-1, 1]) {
    rod(raw, leg, sx * 0.2, 0.43, -0.19, sx * 0.215, 0, -0.23, 0.012, 6);
    pipe(raw, leg, [[sx * 0.215, 0, 0.25], [sx * 0.2, 0.43, 0.19], [sx * 0.195, 0.9, 0.275]], 0.012, 6);
    rod(raw, leg, sx * 0.205, 0.2, -0.21, sx * 0.207, 0.2, 0.22, 0.008, 5);
    rod(raw, leg, sx * 0.2, 0.42, -0.19, sx * 0.2, 0.42, 0.19, 0.01, 5);
  }
  rod(raw, leg, -0.2, 0.42, -0.19, 0.2, 0.42, -0.19, 0.01, 5);
  rod(raw, leg, -0.2, 0.42, 0.19, 0.2, 0.42, 0.19, 0.01, 5);
  bx(raw, 'plastic_dark', 0.43, 0.012, 0.41, 0, 0.426, 0);
  pf(raw, fab, 0.44, 0.055, 0.42, 0, 0.452, -0.005, 0, 0, 0, 0.35);
  pf(raw, fab, 0.42, 0.3, 0.05, 0, 0.73, 0.238, 0.15, 0, 0, 0.35);
  bx(raw, 'plastic_dark', 0.41, 0.28, 0.012, 0, 0.728, 0.262, 0.15, 0, 0);
  return finish('chair', raw, col(0.48, 0.52, 0.9), { top: 0.46 });
}

function buildChairRow(o) {
  const raw = new THREE.Group();
  const n = clamp(num(o.count, 3) | 0, 2, 6), pitch = 0.56, w = n * pitch, shell = o.color ?? C.teal;
  bx(raw, 'steel', w - 0.1, 0.05, 0.07, 0, 0.36, 0.02);
  for (const sx of [-1, 1]) {
    const x = sx * (w / 2 - 0.3);
    bb(raw, 'steel', 0.05, 0.33, 0.05, x, 0.03, 0.02);
    bx(raw, 'steel', 0.06, 0.03, 0.52, x, 0.015, 0);
    // arm loops at the ends
    const ax = sx * (w / 2 - 0.015);
    pipe(raw, 'steel', [[ax, 0.38, -0.12], [ax, 0.62, -0.16], [ax, 0.62, 0.14], [ax, 0.38, 0.12]], 0.013, 6);
    rod(raw, 'steel', ax, 0.38, -0.12, ax, 0.38, 0.12, 0.013, 6);
    bx(raw, 'black', 0.04, 0.02, 0.26, ax, 0.635, -0.01);
  }
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * pitch;
    bx(raw, 'steel', 0.05, 0.05, 0.36, x, 0.4, 0);
    bx(raw, 'steel', 0.04, 0.3, 0.02, x, 0.58, 0.2, 0.2, 0, 0);
    if (o.missing === i) continue;
    pf(raw, shell, 0.47, 0.045, 0.43, x, 0.44, -0.02, -0.04, 0, 0, 0.3);
    pf(raw, shell, 0.47, 0.36, 0.04, x, 0.69, 0.225, 0.2, 0, 0, 0.3);
  }
  return finish('chair_row', raw, col(w + 0.04, 0.6, 0.88), { top: 0.46 });
}

function buildSofa(o) {
  const raw = new THREE.Group();
  const fab = o.color ?? 'fabric_chair';
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) bb(raw, 'wood_dark', 0.06, 0.07, 0.06, sx * 0.68, 0, sz * 0.32);
  bb(raw, fab, 1.5, 0.21, 0.76, 0, 0.07, 0);
  bb(raw, fab, 1.5, 0.5, 0.14, 0, 0.28, 0.31);
  for (const sx of [-1, 1]) {
    pf(raw, fab, 0.17, 0.5, 0.78, sx * 0.67, 0.33, 0, 0, 0, 0, 0.32);
    // seat cushions: the left one has given up
    const sag = sx < 0 ? 1 : 0;
    pf(raw, fab, 0.6, 0.15, 0.58, sx * 0.295, 0.345 - sag * 0.02, -0.07, 0, 0, sag * 0.03, 0.32);
    pf(raw, fab, 0.6, 0.4, 0.16, sx * 0.295, 0.6, 0.2, 0.2 + sag * 0.05, 0, 0, 0.36);
  }
  return finish('sofa', raw, col(1.54, 0.82, 0.8), { top: 0.42 });
}

/* ================================================================ cabinets */

function crossMat() {
  return litCached('greencross', () => canvasTex('greencross', 32, 32, (ctx) => {
    ctx.fillStyle = '#d8d6c6'; ctx.fillRect(0, 0, 32, 32);
    ctx.fillStyle = '#2f7a4a'; ctx.fillRect(12, 5, 8, 22); ctx.fillRect(5, 12, 22, 8);
  }), 0.7);
}

function swinger(leaves, maxAngle = 1.85) {
  // shared open/close animation for hinged leaves: [{ obj, dir }]
  let cur = 0, target = 0;
  const apply = () => { for (const l of leaves) l.obj.rotation.y = l.dir * maxAngle * cur * (2 - cur); };
  return {
    set(v, instant) { target = clamp01(v === true ? 1 : num(Number(v), 0)); if (instant) { cur = target; apply(); } },
    get target() { return target; },
    get amount() { return cur; },
    update(dt) {
      if (cur === target) return;
      cur = damp(cur, target, 5, dt);
      if (Math.abs(cur - target) < 0.004) cur = target;
      apply();
    },
  };
}

function buildCabinetTall(o) {
  const raw = new THREE.Group();
  const w = 0.9, d = 0.45, h = 1.9, t = 0.016, solid = o.doors === 'solid', paint = o.color ?? C.enamel;
  bb(raw, 'black', w - 0.04, 0.1, d - 0.05, 0, 0, 0.01);
  bx(raw, paint, w, h - 0.1, t, 0, 0.1 + (h - 0.1) / 2, d / 2 - t / 2);
  for (const sx of [-1, 1]) bx(raw, paint, t, h - 0.1, d, sx * (w / 2 - t / 2), 0.1 + (h - 0.1) / 2, 0);
  bx(raw, paint, w, t, d, 0, h - t / 2, 0);
  bx(raw, paint, w, t, d, 0, 0.1 + t / 2, 0);
  bx(raw, paint, w - 2 * t, 0.03, t, 0, 0.74, -d / 2 + t / 2);
  if (!o.empty) {
    const rng = makeRng(o.seed ?? 77);
    for (const y of [0.74, 1.1, 1.46]) {
      bx(raw, paint, w - 2 * t, 0.012, d - 0.04, 0, y, 0.01);
      if (solid) continue;
      // stock: brown bottles, white tubs, cartons — thinning out
      for (let x = -0.36; x < 0.36;) {
        const k = rng();
        if (k < 0.3) { cy(raw, 0x4a2d16, 0.028, 0.11 + rng() * 0.05, x + 0.03, y + 0.006, -0.08 + rng() * 0.1, 8); cy(raw, 'white', 0.02, 0.02, x + 0.03, y + 0.12 + 0.03, -0.08, 6); x += 0.075; }
        else if (k < 0.55) { bb(raw, 'white', 0.07, 0.09 + rng() * 0.05, 0.05, x + 0.04, y + 0.006, -0.06 + rng() * 0.08, 0, rng() * 0.3, 0); x += 0.09; }
        else if (k < 0.75) { bb(raw, rng.pick([C.blue, C.green, 'cardboard']), 0.1, 0.07, 0.07, x + 0.055, y + 0.006, -0.06, 0, rng() * 0.2, 0); x += 0.12; }
        else x += 0.1 + rng() * 0.12;
      }
    }
    if (!solid) bx(raw, paint, w - 2 * t, 0.012, d - 0.04, 0, 0.42, 0.01);
  }
  const leaves = [];
  const fz = -d / 2;
  for (const sx of [-1, 1]) {
    const lw = w / 2 - 0.004, g = new THREE.Group();
    // built around the hinge: the leaf runs from x = 0 toward the middle (−sx)
    const cx = -sx * lw / 2;
    if (solid) {
      bx(g, paint, lw, h - 0.14, 0.016, cx, 0.12 + (h - 0.14) / 2 - 0.1, -0.008);
      handle(g, -sx * (lw - 0.05), 0.95 - 0.1, -0.016, 0.14, true);
    } else {
      bx(g, paint, lw, 0.6, 0.016, cx, 0.42 - 0.1, -0.008);
      handle(g, -sx * (lw - 0.05), 0.6 - 0.1, -0.016, 0.1, true);
      const y0 = 0.76 - 0.1, y1 = h - 0.02 - 0.1, fw = 0.045;
      bx(g, paint, lw, fw, 0.016, cx, y0 + fw / 2, -0.008);
      bx(g, paint, lw, fw, 0.016, cx, y1 - fw / 2, -0.008);
      bx(g, paint, fw, y1 - y0, 0.016, -sx * fw / 2, (y0 + y1) / 2, -0.008);
      bx(g, paint, fw, y1 - y0, 0.016, -sx * (lw - fw / 2), (y0 + y1) / 2, -0.008);
      bx(g, glassMat(), lw - 2 * fw, y1 - y0 - 2 * fw, 0.004, cx, (y0 + y1) / 2, -0.008);
      handle(g, -sx * (lw - 0.06), 1.15 - 0.1, -0.016, 0.1, true);
    }
    g.position.set(sx * (w / 2 - 0.002), 0.1, fz);
    if (o.openable) { const leaf = pack(g, 'door'); raw.add(leaf); leaves.push({ obj: leaf, dir: -sx }); }
    else raw.add(g);
  }
  if (!solid) qd(raw, crossMat(), 0.07, 0.07, 0, h - 0.06, fz - 0.018, 0, PI, 0);
  cyr(raw, 'chrome', 0.012, 0.008, -0.03, solid ? 1.08 : 1.3, fz - 0.02, PI / 2, 0, 0, 8);
  const sw = swinger(leaves, 1.75);
  const api = {
    /** Doors 0 (shut) .. 1 (open). Only moves when the prop was made with { openable: true }. */
    setOpen(v, instant = false) { sw.set(v, instant); },
    get open() { return sw.target; },
    openable: !!o.openable,
    /** The door leaves (only when openable) — e.g. to stop drawing them while the camera is inside. */
    get leaves() { return leaves.map((l) => l.obj); },
  };
  if (o.open) sw.set(o.open, true);
  return finish('cabinet_tall', raw, col(w, d + 0.02, h, true), { api, update: o.openable ? (dt) => sw.update(dt) : undefined });
}

function buildCabinetLow(o) {
  const raw = new THREE.Group();
  const w = clamp(num(o.w, 0.9), 0.4, 4), paint = o.color ?? C.enamel;
  bb(raw, 'black', w - 0.04, 0.1, 0.42, 0, 0, 0.02);
  bb(raw, paint, w, 0.77, 0.5, 0, 0.1, 0);
  bb(raw, 'metal_brushed', w + 0.02, 0.03, 0.54, 0, 0.87, -0.01);
  bb(raw, 'metal_brushed', w + 0.02, 0.08, 0.015, 0, 0.9, 0.253);
  const n = Math.max(1, Math.round(w / 0.45)), dw = w / n;
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * dw, ajar = o.ajar === i || (o.ajar === undefined && i === n - 1 && n > 1);
    const g = new THREE.Group();
    bx(g, paint, dw - 0.012, 0.7, 0.016, (dw - 0.012) / 2, 0.35, -0.008);
    handle(g, dw - 0.07, 0.6, -0.016, 0.1, true);
    g.position.set(x - dw / 2 + 0.006, 0.135, -0.252);
    g.rotation.y = ajar ? 0.13 : 0;
    raw.add(g);
  }
  bx(raw, 'black', w - 0.03, 0.7, 0.004, 0, 0.485, -0.245);
  return finish('cabinet_low', raw, col(w + 0.02, 0.54, 0.92), { top: 0.9 });
}

function buildShelf(o) {
  const raw = new THREE.Group();
  const w = clamp(num(o.w, 1.0), 0.5, 3), d = 0.45, h = 1.9, rng = makeRng(o.seed ?? 31);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) bb(raw, 'steel', 0.03, h, 0.03, sx * (w / 2 - 0.015), 0, sz * (d / 2 - 0.015));
  rod(raw, 'steel', -w / 2 + 0.02, 0.2, d / 2 - 0.01, w / 2 - 0.02, 1.0, d / 2 - 0.01, 0.006, 4);
  rod(raw, 'steel', w / 2 - 0.02, 0.2, d / 2 - 0.01, -w / 2 + 0.02, 1.0, d / 2 - 0.01, 0.006, 4);
  const levels = [0.14, 0.56, 0.98, 1.4, 1.84];
  levels.forEach((y, li) => {
    bx(raw, 'steel', w, 0.025, d, 0, y, 0);
    if (o.empty || li === 4) return;
    const top = y + 0.0125;
    for (let x = -w / 2 + 0.2; x < w / 2 - 0.12;) {
      const k = rng();
      if (k < 0.62) {
        // a stack of folded sheets or blankets
        const n = 1 + rng.int(1, li === 0 ? 5 : 4), m = rng() < 0.3 ? 'blanket' : 'sheet';
        for (let i = 0; i < n; i++) bxm(raw, m, 0.3, 0.05, 0.34, x + (rng() - 0.5) * 0.02, top + 0.025 + i * 0.051, (rng() - 0.5) * 0.03, 2.2, 0, (rng() - 0.5) * 0.08, 0);
        x += 0.34;
      } else if (k < 0.78) {
        const pl = add(raw, gPillow(), 'sheet');
        pl.scale.set(0.34, 0.11, 0.42); pl.position.set(x, top + 0.055, 0);
        if (rng() < 0.6) { const p2 = add(raw, gPillow(), 'sheet'); p2.scale.set(0.34, 0.11, 0.42); p2.position.set(x + 0.01, top + 0.155, 0.01); p2.rotation.y = 0.1; }
        x += 0.38;
      } else if (k < 0.9) {
        for (let i = 0; i < 3; i++) cyr(raw, 'sheet', 0.05, 0.34, x - 0.06 + (i % 2) * 0.1 + (i === 2 ? -0.05 : 0), top + 0.05 + (i === 2 ? 0.088 : 0), 0, PI / 2, 0, 0, 8);
        x += 0.26;
      } else x += 0.3;
    }
  });
  return finish('shelf', raw, col(w + 0.02, d + 0.02, h, true), { tops: levels });
}

function numberPlate(n) {
  const s = String(n);
  return litCached('num:' + s, () => makeTextTexture(s, { style: 'plate', w: 64, h: 40, grime: 0.4 }), 0.7);
}
/** Plates 1..16 share one texture so a whole wall of lockers is one draw call. */
function numberAtlas() {
  return litCached('numatlas', () => canvasTex('numatlas', 256, 160, (ctx) => {
    ctx.fillStyle = '#b5b3a2'; ctx.fillRect(0, 0, 256, 160);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = '700 27px Arial, Helvetica, sans-serif';
    for (let i = 0; i < 16; i++) {
      const x = (i % 4) * 64, y = Math.floor(i / 4) * 40;
      ctx.strokeStyle = 'rgba(40,40,34,0.55)'; ctx.lineWidth = 2; ctx.strokeRect(x + 2, y + 2, 60, 36);
      ctx.fillStyle = '#16181a'; ctx.fillText(String(i + 1), x + 32, y + 21);
      ctx.fillStyle = 'rgba(70,60,30,0.16)'; ctx.fillRect(x + 4, y + 26 + (i * 7) % 8, 56, 3);
    }
  }), 0.7);
}

/** One staff locker at x: static carcass into `raw`, returns its door (a dynamic, hinge-origin leaf). */
function lockerUnit(raw, x, number, o) {
  const w = 0.45, d = 0.5, h = 1.8, t = 0.012, paint = o.color ?? C.locker;
  bb(raw, 'black', w - 0.03, 0.08, d - 0.06, x, 0, 0.01);
  const y0 = 0.08, bh = h - y0;
  bx(raw, paint, w, bh, t, x, y0 + bh / 2, d / 2 - t / 2);
  for (const sx of [-1, 1]) bx(raw, paint, t, bh, d, x + sx * (w / 2 - t / 2), y0 + bh / 2, 0);
  bx(raw, paint, w, t, d, x, h - t / 2, 0);
  bx(raw, paint, w, t, d, x, y0 + t / 2, 0);
  // header strip with the number plate, inner shelf, hook rail, a forgotten hanger
  bx(raw, paint, w, 0.07, t, x, h - 0.035, -d / 2 + t / 2);
  if (Number.isInteger(number) && number >= 1 && number <= 16) qdCell(raw, numberAtlas(), 0.07, 0.044, x, h - 0.036, -d / 2 - 0.001, 0, PI, 0, 4, 4, (number - 1) % 4, Math.floor((number - 1) / 4));
  else if (number !== undefined && number !== null) qd(raw, numberPlate(number), 0.07, 0.044, x, h - 0.036, -d / 2 - 0.001, 0, PI, 0);
  bx(raw, paint, w - 2 * t, 0.01, d - 0.03, x, 1.5, 0.01);
  rod(raw, 'steel', x - w / 2 + t, 1.42, 0.05, x + w / 2 - t, 1.42, 0.05, 0.007, 5);
  pipe(raw, 'steel', [[x + 0.02, 1.42, 0.05], [x + 0.02, 1.36, 0.05], [x - 0.13, 1.3, 0.05], [x + 0.17, 1.3, 0.05], [x + 0.02, 1.36, 0.05]], 0.003, 4);
  // door: hinge on +X, opens toward −Z
  const g = new THREE.Group(), dw = w - 0.012, dh = h - 0.07 - y0 - 0.01;
  bx(g, paint, dw, dh, 0.014, -dw / 2, dh / 2, -0.007);
  for (const yy of [dh - 0.1, dh - 0.145, dh - 0.19, 0.19, 0.145, 0.1]) bx(g, paint, dw - 0.1, 0.026, 0.012, -dw / 2, yy, -0.017, 0.6, 0, 0);
  bx(g, paint, 0.032, 0.12, 0.024, -dw + 0.045, dh * 0.55, -0.022);
  bx(g, paint, 0.06, 0.022, 0.014, -dw + 0.045, dh * 0.55 - 0.085, -0.018);
  g.position.set(x + dw / 2, y0 + 0.005, -d / 2);
  const door = pack(g, 'door');
  raw.add(door);
  return door;
}

function buildLocker(o) {
  const raw = new THREE.Group();
  const door = lockerUnit(raw, 0, o.number, o);
  if (o.coat) {
    pf(raw, 0x2b2f3a, 0.3, 0.75, 0.12, 0, 0.98, 0.06, 0, 0, 0, 0.5);
  }
  const sw = swinger([{ obj: door, dir: -1 }], 1.9);
  const api = {
    /** 0 shut .. 1 wide open (eased over ~0.5 s; pass instant = true to snap). */
    setOpen(v, instant = false) { sw.set(v, instant); },
    get open() { return sw.target; },
    door,
  };
  if (o.open) sw.set(o.open, true);
  return finish('locker', raw, col(0.45, 0.5, 1.8, true), { api, update: (dt) => sw.update(dt) });
}

function buildLockers(o) {
  const raw = new THREE.Group();
  const n = clamp(num(o.count, 4) | 0, 1, 12), from = num(o.from, 1), w = 0.45;
  const sws = [], doors = [];
  for (let i = 0; i < n; i++) {
    const number = Array.isArray(o.numbers) ? o.numbers[i] : from + i;
    const door = lockerUnit(raw, ((n - 1) / 2 - i) * w, number, o);     // number 1 on the viewer's left
    doors.push(door);
    sws.push(swinger([{ obj: door, dir: -1 }], 1.9));
  }
  const api = {
    /** setOpen(i, v) moves locker i (0-based, counted like the number plates: from the viewer's left); setOpen(v) moves every door. */
    setOpen(i, v, instant = false) {
      if (v === undefined) { for (const s of sws) s.set(i, false); return; }
      if (sws[i]) sws[i].set(v, instant);
    },
    doors, count: n,
  };
  if (Array.isArray(o.open)) o.open.forEach((v, i) => sws[i] && sws[i].set(v, true));
  return finish('lockers', raw, col(n * w, 0.5, 1.8, true), { api, update: (dt) => { for (const s of sws) s.update(dt); } });
}

/* =================================================================== carts */

function buildMedCart(o) {
  const raw = new THREE.Group();
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) castor(raw, sx * 0.28, sz * 0.18, 0.045, 0.14, 'chrome');
  bb(raw, C.enamel, 0.64, 0.68, 0.46, 0, 0.14, 0);
  for (let i = 0; i < 5; i++) {
    const y = 0.75 - i * 0.132;
    bx(raw, 'white', 0.6, 0.12, 0.012, 0, y, -0.236);
    rod(raw, 'chrome', -0.12, y, -0.255, 0.12, y, -0.255, 0.006, 5);
    bx(raw, i < 2 ? C.red : C.enamel, 0.07, 0.03, 0.004, -0.24, y + 0.03, -0.243);
  }
  cyr(raw, 'chrome', 0.012, 0.008, 0.27, 0.78, -0.243, PI / 2, 0, 0, 8);
  bb(raw, 'metal_brushed', 0.7, 0.02, 0.5, 0, 0.82, 0);
  pipe(raw, 'chrome', [[-0.34, 0.84, -0.24], [-0.34, 0.9, -0.24], [-0.34, 0.9, 0.24], [0.34, 0.9, 0.24], [0.34, 0.9, -0.24], [0.34, 0.84, -0.24]], 0.007, 5);
  for (const c of [[-0.34, 0.24], [0.34, 0.24]]) rod(raw, 'chrome', c[0], 0.84, c[1], c[0], 0.9, c[1], 0.007, 5);
  pipe(raw, 'chrome', [[0.33, 0.7, -0.17], [0.43, 0.86, -0.17], [0.43, 0.86, 0.17], [0.33, 0.7, 0.17]], 0.011, 6);
  // on top: sharps bin, a row of pot cups, bottles, the drug chart
  fr(raw, C.yellow, 0.13, 0.16, 0.13, 0.85, 0.22, 0.84, 0.12);
  bb(raw, C.red, 0.115, 0.02, 0.115, 0.22, 1.0, 0.12);
  for (let i = 0; i < 4; i++) cy(raw, 'white', 0.018, 0.03, -0.24 + i * 0.05, 0.84, -0.14, 7, 1.25);
  cy(raw, 0x4a2d16, 0.026, 0.1, -0.2, 0.84, 0.1, 8); cy(raw, 'white', 0.02, 0.02, -0.2, 0.94, 0.1, 6);
  cy(raw, 0x4a2d16, 0.022, 0.08, -0.13, 0.84, 0.14, 8); cy(raw, 'white', 0.017, 0.018, -0.13, 0.92, 0.14, 6);
  bx(raw, 'white', 0.2, 0.004, 0.28, 0.02, 0.843, 0.02, 0, 0.2, 0);
  // waste bag on the side
  ring(raw, 'chrome', 0.09, 0.005, -0.4, 0.74, 0, PI / 2, 0, 0, 4, 10);
  fr(raw, C.yellow, 0.16, 0.3, 0.16, 0.6, -0.4, 0.44, 0, PI, 0, 0);
  return finish('med_cart', raw, col(0.84, 0.52, 1.0), { top: 0.84 });
}

function buildLaundryCart(o) {
  const raw = new THREE.Group();
  const hw = 0.44, hd = 0.3, y0 = 0.2, y1 = 0.9;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    castor(raw, sx * (hw - 0.04), sz * (hd - 0.03), 0.055, 0.17);
    rod(raw, 'steel', sx * (hw - 0.04), y0 - 0.03, sz * (hd - 0.03), sx * hw, y1, sz * hd, 0.014, 6);
  }
  for (const y of [y0, y1]) {
    const k = y === y0 ? 0.04 : 0, a = hw - k, b = hd - k * 0.75;
    pipe(raw, 'steel', [[-a, y, -b], [a, y, -b], [a, y, b], [-a, y, b], [-a, y, -b]], 0.013, 6);
  }
  bx(raw, 'steel', 0.78, 0.015, 0.5, 0, y0 - 0.02, 0);
  // canvas bag: wider at the rim, seams, stencil
  fr(raw, C.canvas, 0.8, 0.68, 0.53, 1.085, 0, y0, 0, 0, 0, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) rod(raw, 0x6e6a58, sx * 0.4, y0 + 0.01, sz * 0.265, sx * 0.434, y1 - 0.02, sz * 0.288, 0.009, 4);
  bx(raw, 0x6e6a58, 0.9, 0.045, 0.61, 0, y1 - 0.012, 0);
  const stencil = litCached('stencil:' + (o.text ?? 'LINEN 4E'), () => makeTextTexture(o.text ?? 'LINEN 4E', { style: 'transparent', w: 256, h: 64, color: '#2a2a26' }), 0.95,
    { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  qd(raw, stencil, 0.5, 0.125, 0, 0.6, -0.283, -0.042, PI, 0);
  // push bar at the +Z end
  pipe(raw, 'steel', [[-0.36, y1, hd], [-0.36, 1.02, hd + 0.1], [0.36, 1.02, hd + 0.1], [0.36, y1, hd]], 0.014, 6);
  // the load
  if (o.full !== false) {
    pf(raw, 'sheet', 0.74, 0.3, 0.5, 0.02, 0.86, 0, 0, 0, 0.04, 0.6);
    pf(raw, 'sheet', 0.42, 0.24, 0.36, -0.16, 0.95, 0.04, 0.1, 0.5, 0.1, 0.7);
    pf(raw, 'blanket', 0.4, 0.2, 0.34, 0.2, 0.94, -0.05, 0, -0.3, -0.12, 0.7);
    pf(raw, 'sheet', 0.3, 0.1, 0.2, 0.3, 0.88, -0.27, 0.9, 0.2, 0, 0.7);
  } else {
    bx(raw, 'black', 0.84, 0.01, 0.56, 0, 0.5, 0);
  }
  if (o.bloody) {
    const d1 = decal('blood_smear', 0.4, 0.4);
    d1.position.set(-0.1, 1.07, 0.02); d1.rotation.set(-PI / 2 + 0.1, 0, 0.7); raw.add(d1);
    const d2 = decal('blood_drag', 0.3, 0.5);
    d2.position.set(0.22, 0.5, -0.29); d2.rotation.set(0.04, PI, 0); raw.add(d2);
  }
  if (o.arm) {
    // somebody's forearm over the rim
    pipe(raw, 'skin_pale', [[0.18, 0.96, -0.2], [0.24, 0.95, -0.31]], 0.036, 7);
    pipe(raw, 'skin_pale', [[0.24, 0.95, -0.31], [0.27, 0.72, -0.335]], 0.03, 7);
    pf(raw, 'skin_pale', 0.07, 0.15, 0.03, 0.275, 0.64, -0.338, 0.1, 0, -0.08, 0.6);
  }
  return finish('laundry_cart', raw, col(0.96, 0.7, 1.02), { dynamic: true });
}

function buildMopBucket(o) {
  const raw = new THREE.Group();
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) castor(raw, sx * 0.13, sz * 0.19, 0.028, 0.07, 'rubber');
  fr(raw, C.yellow, 0.33, 0.3, 0.46, 1.14, 0, 0.065, 0);
  bx(raw, C.yellowDk, 0.39, 0.02, 0.54, 0, 0.36, 0);
  bx(raw, 'water', 0.34, 0.005, 0.26, 0, 0.3, 0.12);
  // wringer over the front half, with its lever
  bb(raw, C.yellowDk, 0.33, 0.16, 0.2, 0, 0.3, -0.14);
  bx(raw, 'rubber', 0.27, 0.01, 0.14, 0, 0.462, -0.14);
  pipe(raw, 'steel', [[0.175, 0.38, -0.14], [0.2, 0.62, -0.02], [0.2, 0.78, 0.02]], 0.011, 6);
  rod(raw, 'rubber', 0.2, 0.7, 0, 0.2, 0.8, 0.025, 0.016, 6);
  if (o.mop !== false) {
    // the mop stands in the water, pole leaning back over the rim
    rod(raw, 'wood_dark', 0.02, 0.2, 0.1, -0.12, 1.42, 0.42, 0.013, 6);
    pf(raw, C.greyLt, 0.2, 0.16, 0.16, 0.02, 0.24, 0.1, 0.3, 0, 0, 0.7);
    for (let i = 0; i < 5; i++) rod(raw, C.greyLt, 0.02 + (i - 2) * 0.03, 0.3, 0.1, (i - 2) * 0.05, 0.37, 0.29 + (i % 2) * 0.02, 0.012, 4);
    for (let i = 0; i < 5; i++) rod(raw, C.greyLt, (i - 2) * 0.05, 0.37, 0.29 + (i % 2) * 0.02, (i - 2) * 0.055, 0.2, 0.3 + (i % 2) * 0.02, 0.011, 4);
  }
  return finish('mop_bucket', raw, col(0.42, 0.58, 0.5));
}

function wetSignMat() {
  return litCached('wetsign', () => canvasTex('wetsign', 128, 256, (ctx, w, h) => {
    ctx.fillStyle = '#c9a224'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#17150c';
    ctx.font = '900 21px Arial, Helvetica, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('CAUTION', w / 2, 44);
    ctx.beginPath(); ctx.moveTo(w / 2, 62); ctx.lineTo(w - 22, 164); ctx.lineTo(22, 164); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#c9a224';
    ctx.beginPath(); ctx.moveTo(w / 2, 80); ctx.lineTo(w - 38, 155); ctx.lineTo(38, 155); ctx.closePath(); ctx.fill();
    // the falling figure
    ctx.strokeStyle = '#17150c'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(56, 106, 5, 0, TAU); ctx.fillStyle = '#17150c'; ctx.fill();
    ctx.beginPath(); ctx.moveTo(60, 114); ctx.lineTo(70, 132); ctx.lineTo(84, 128); ctx.moveTo(70, 132); ctx.lineTo(62, 148);
    ctx.moveTo(62, 118); ctx.lineTo(76, 112); ctx.moveTo(62, 118); ctx.lineTo(50, 126); ctx.stroke();
    ctx.font = '900 19px Arial, Helvetica, sans-serif';
    ctx.fillText('WET', w / 2, 196); ctx.fillText('FLOOR', w / 2, 220);
    ctx.fillStyle = 'rgba(60,40,10,0.25)';
    for (let i = 0; i < 30; i++) ctx.fillRect((i * 53) % w, (i * 97) % h, 14 + (i % 5) * 6, 1.5);
    ctx.fillRect(0, h - 22, w, 22);
  }), 0.6);
}

function buildWetSign(o) {
  const raw = new THREE.Group();
  const a = 0.21, h = 0.64, m = wetSignMat();
  for (const s of [-1, 1]) {
    const g = new THREE.Group();
    bx(g, C.yellow, 0.29, h, 0.012, 0, -h / 2, 0);
    qd(g, m, 0.27, h - 0.04, 0, -h / 2, -s * 0.007, 0, s > 0 ? PI : 0, 0);
    bx(g, C.yellowDk, 0.29, 0.02, 0.03, 0, -h + 0.01, 0);
    g.position.set(0, h * Math.cos(a), 0); g.rotation.x = s * a;
    raw.add(g);
  }
  bx(raw, 'black', 0.2, 0.025, 0.035, 0, h * Math.cos(a), 0);
  rod(raw, 'black', 0.13, 0.25, -0.08, 0.13, 0.25, 0.08, 0.004, 4);
  return finish('wet_sign', raw, null);
}

function buildTrashBin(o) {
  const raw = new THREE.Group();
  const body = o.color ?? C.enamel;
  cy(raw, 'black', 0.165, 0.03, 0, 0, 0, 12);
  cy(raw, body, 0.16, 0.47, 0, 0.03, 0, 12, 1.04);
  cy(raw, C.yellow, 0.172, 0.035, 0, 0.47, 0, 12);
  const lid = sp(raw, body, 0.178, 0.045, 0.178, 0, 0.535, 0.035, 12, 6);
  lid.rotation.x = 0.28;
  bx(raw, 'black', 0.1, 0.012, 0.07, 0, 0.02, -0.19, 0.2, 0, 0);
  bx(raw, 'steel', 0.03, 0.03, 0.03, 0, 0.5, 0.17);
  return finish('trash_bin', raw, col(0.36, 0.38, 0.58));
}

/* ================================================================ plumbing */

function buildSink(o) {
  const raw = new THREE.Group();
  const cer = C.ceramic, zb = 0.225;
  // basin: four walls and a floor so the bowl is a real hollow
  const bw = 0.5, bd = 0.4, y0 = 0.72, y1 = 0.88, cz = zb - bd / 2, t = 0.03;
  bx(raw, cer, bw, 0.03, bd, 0, y0 + 0.015, cz);
  bx(raw, cer, bw, y1 - y0, t, 0, (y0 + y1) / 2, cz - bd / 2 + t / 2);
  bx(raw, cer, bw, y1 - y0 + 0.02, 0.07, 0, (y0 + y1) / 2 + 0.01, zb - 0.035);
  for (const sx of [-1, 1]) bx(raw, cer, t, y1 - y0, bd, sx * (bw / 2 - t / 2), (y0 + y1) / 2, cz);
  cy(raw, 'chrome', 0.022, 0.004, 0, y0 + 0.03, cz - 0.02, 8);
  // elbow-lever taps
  for (const sx of [-1, 1]) {
    const x = sx * 0.11, z = zb - 0.04;
    cy(raw, 'chrome', 0.016, 0.07, x, y1 + 0.02, z, 8);
    pipe(raw, 'chrome', [[x, y1 + 0.08, z], [x, y1 + 0.13, z - 0.03], [x, y1 + 0.11, z - 0.13], [x, y1 + 0.07, z - 0.14]], 0.011, 6);
    rod(raw, 'chrome', x, y1 + 0.085, z, x + sx * 0.14, y1 + 0.1, z - 0.02, 0.007, 5);
  }
  // trap and waste to the wall
  pipe(raw, 'chrome', [[0, y0, cz - 0.02], [0, y0 - 0.16, cz - 0.02], [0, y0 - 0.2, cz + 0.03], [0, y0 - 0.12, cz + 0.07], [0, y0 - 0.12, zb]], 0.018, 7);
  for (const sx of [-1, 1]) rod(raw, 'chrome', sx * 0.2, y0, zb - 0.3, sx * 0.2, y0 - 0.22, zb, 0.012, 5);
  // splashback, soap, mirror
  bb(raw, 'white', 0.56, 0.44, 0.012, 0, y1 + 0.02, zb - 0.006);
  bb(raw, 'plastic_cream', 0.09, 0.17, 0.07, 0.2, 1.1, zb - 0.045);
  bx(raw, 'chrome', 0.03, 0.025, 0.03, 0.2, 1.09, zb - 0.06);
  if (o.mirror !== false) {
    bb(raw, 'steel', 0.42, 0.52, 0.014, 0, 1.4, zb - 0.007);
    qd(raw, 'chrome', 0.38, 0.48, 0, 1.66, zb - 0.0155, 0, PI, 0);
  }
  return finish('sink', raw, col(0.56, 0.45, 0.92));
}

function buildToilet(o) {
  const raw = new THREE.Group();
  const cer = C.ceramic;
  // pedestal + bowl (oval), seat ring, water, lid up against the cistern
  const ped = cy(raw, cer, 0.13, 0.2, 0, 0, -0.03, 12, 1.15); ped.scale.z = 0.17;
  const bowl = cy(raw, cer, 0.15, 0.2, 0, 0.2, -0.07, 12, 1.3); bowl.scale.z = 0.2;
  const seat = ring(raw, 'white', 0.165, 0.03, 0, 0.412, -0.07, PI / 2, 0, 0, 5, 14); seat.scale.set(0.165, 0.215, 0.1);
  const water = cy(raw, 'black', 0.13, 0.004, 0, 0.385, -0.07, 12); water.scale.z = 0.17;
  const lid = cyr(raw, 'white', 0.19, 0.016, 0, 0.62, 0.17, PI / 2 - 0.14, 0, 0, 12); lid.scale.z = 0.24;
  bb(raw, cer, 0.36, 0.2, 0.2, 0, 0.2, 0.2);
  // cistern
  bb(raw, cer, 0.44, 0.36, 0.17, 0, 0.42, 0.265);
  bb(raw, cer, 0.46, 0.025, 0.19, 0, 0.78, 0.265);
  rod(raw, 'chrome', -0.17, 0.7, 0.175, -0.1, 0.7, 0.165, 0.007, 5);
  cyr(raw, 'chrome', 0.014, 0.012, -0.17, 0.7, 0.178, PI / 2, 0, 0, 8);
  // grab rail: floor post, forward rail, back to the wall
  pipe(raw, C.ceramic, [[0.33, 0, -0.22], [0.33, 0.74, -0.22], [0.33, 0.74, 0.35]], 0.017, 8);
  pipe(raw, C.ceramic, [[0.33, 0.52, -0.22], [0.33, 0.52, 0.35]], 0.014, 6);
  cy(raw, 'steel', 0.04, 0.012, 0.33, 0, -0.22, 8);
  // roll holder
  cyr(raw, 'white', 0.05, 0.1, -0.33, 0.62, 0.3, 0, 0, PI / 2, 10);
  bx(raw, 'chrome', 0.13, 0.012, 0.012, -0.33, 0.62, 0.345);
  return finish('toilet', raw, col(0.72, 0.72, 0.82));
}

function vendingTex() {
  return canvasTex('vending', 256, 512, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#16314a'); g.addColorStop(1, '#0a1622');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#d7e7ea'; ctx.fillRect(10, 10, w - 20, 62);
    ctx.fillStyle = '#b3202a'; ctx.font = 'italic 900 34px Arial, Helvetica, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('COLD DRINKS', w / 2, 43, w - 36);
    const rng = makeRng(404), cols = ['#b3202a', '#d9a320', '#2c7a48', '#d7d7cf', '#2a5ca0', '#7a2f8a', '#d86a1c'];
    for (let r = 0; r < 6; r++) {
      const y = 90 + r * 68;
      ctx.fillStyle = 'rgba(190,225,235,0.14)'; ctx.fillRect(10, y, w - 20, 60);
      ctx.fillStyle = '#3a4a52'; ctx.fillRect(10, y + 56, w - 20, 5);
      for (let c = 0; c < 6; c++) {
        if (rng() < 0.28) continue;                      // sold out
        const x = 18 + c * 38, colr = cols[(r * 2 + c + (rng() * 2 | 0)) % cols.length];
        ctx.fillStyle = colr; ctx.fillRect(x, y + 8, 26, 46);
        ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.fillRect(x + 3, y + 22, 20, 9);
        ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(x, y + 8, 26, 5);
        ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(x + 2, y + 8, 4, 46);
      }
    }
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    for (let i = 0; i < 40; i++) ctx.fillRect(rng() * w, rng() * h, 1 + rng() * 30, 1);
    const v = ctx.createRadialGradient(w / 2, h / 2, h * 0.2, w / 2, h / 2, h * 0.62);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.5)');
    ctx.fillStyle = v; ctx.fillRect(0, 0, w, h);
  });
}

function buildVending(o) {
  const raw = new THREE.Group();
  const w = 0.9, d = 0.78, h = 1.83, fz = -d / 2;
  bb(raw, 'black', w - 0.04, 0.06, d - 0.06, 0, 0, 0);
  bb(raw, C.greyDk, w, h - 0.06, d, 0, 0.06, 0);
  for (const sx of [-1, 1]) bx(raw, C.red, 0.004, 0.5, d - 0.1, sx * (w / 2 + 0.001), 1.2, 0);
  // front: frame around the lit window, control column, delivery bay
  bx(raw, 'black', 0.62, 1.36, 0.02, -0.12, 1.1, fz - 0.004);
  bx(raw, 'steel', 0.2, 1.36, 0.02, 0.33, 1.1, fz - 0.004);
  bx(raw, 'black', 0.1, 0.16, 0.006, 0.33, 1.25, fz - 0.016);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) bx(raw, C.greyLt, 0.022, 0.022, 0.006, 0.305 + c * 0.028, 1.3 - r * 0.03, fz - 0.02);
  bx(raw, 'black', 0.012, 0.05, 0.008, 0.33, 1.47, fz - 0.016);
  bx(raw, 'black', 0.08, 0.06, 0.03, 0.33, 0.95, fz - 0.014);
  bx(raw, 'black', 0.56, 0.2, 0.012, -0.12, 0.26, fz - 0.004);
  bx(raw, 'steel', 0.5, 0.15, 0.012, -0.12, 0.27, fz - 0.012, 0.12, 0, 0);
  bx(raw, 'steel', w, 0.05, 0.01, 0, 0.1, fz - 0.005);

  const pm = basicTex(vendingTex());
  const panel = dyn(qd(raw, pm, 0.58, 1.3, -0.12, 1.1, fz - 0.0155, 0, PI, 0), 'panel');
  const led = dyn(bx(raw, 'green_led', 0.07, 0.025, 0.004, 0.33, 1.4, fz - 0.016), 'led');
  led.castShadow = false;
  const gm = glowMat(0x9fd4ff, 0.16, true);
  const halo = glow(raw, gm, 1.7, 2.2, -0.12, 1.1, fz - 0.05, 0, PI, 0);
  const pool = glow(raw, gm, 1.6, 1.4, -0.1, 0.012, fz - 0.6, -PI / 2, 0, 0);
  let on = true, clock = (hashStr(o.seed ?? 'v') % 100) / 10, dip = 0;
  const off = offScreen();
  const api = {
    setOn(v) { on = !!v; panel.material = on ? pm : off; halo.visible = pool.visible = led.visible = on; },
    get on() { return on; },
    /** Make the tubes stutter for a moment. */
    flicker(seconds = 0.6) { dip = Math.max(dip, seconds); },
    panel,
  };
  const update = (dt) => {
    if (!on) return;
    clock += dt;
    let b = 0.93 + 0.05 * Math.sin(clock * 47) * Math.sin(clock * 3.1);
    if (dip > 0) { dip -= dt; b *= ((clock * 23) % 1 < 0.45) ? 0.25 : 1; }
    else if ((clock % 11.3) < 0.09) b *= 0.55;
    pm.color.setScalar(b);
    gm.opacity = 0.16 * b;
  };
  api.setOn(o.on !== false);
  return finish('vending', raw, col(w, d + 0.04, h, true), { api, update });
}

function buildWaterCooler(o) {
  const raw = new THREE.Group();
  bb(raw, 'plastic_cream', 0.32, 0.98, 0.32, 0, 0, 0);
  bx(raw, C.greyDk, 0.3, 0.012, 0.3, 0, 0.006, 0);
  bx(raw, C.greyDk, 0.24, 0.2, 0.012, 0, 0.74, -0.158);
  bb(raw, C.greyDk, 0.24, 0.02, 0.1, 0, 0.62, -0.2);
  for (const sx of [-1, 1]) {
    bx(raw, 'white', 0.035, 0.05, 0.05, sx * 0.055, 0.78, -0.18);
    bx(raw, sx < 0 ? C.blue : C.red, 0.04, 0.02, 0.03, sx * 0.055, 0.815, -0.19);
  }
  for (let i = 0; i < 5; i++) bx(raw, C.greyDk, 0.22, 0.006, 0.004, 0, 0.2 + i * 0.03, -0.161);
  // the bottle, upside down in its collar
  const bm = clearMat('bottle', 0x6fa3bd, 0.42);
  cy(raw, 'plastic_cream', 0.11, 0.05, 0, 0.98, 0, 12, 0.6);
  cy(raw, bm, 0.05, 0.07, 0, 1.0, 0, 10, 2.6);
  cy(raw, bm, 0.135, 0.3, 0, 1.07, 0, 12);
  sp(raw, bm, 0.135, 0.05, 0.135, 0, 1.37, 0, 12, 5);
  for (const y of [1.15, 1.27]) cy(raw, bm, 0.139, 0.012, 0, y, 0, 12);
  // cup tube
  cy(raw, 'white', 0.04, 0.34, 0.2, 0.55, 0, 8);
  bx(raw, 'plastic_cream', 0.05, 0.03, 0.05, 0.175, 0.86, 0);
  return finish('water_cooler', raw, col(0.4, 0.36, 1.42));
}

/* ====================================================== boards and signage */

const gDisc = (seg = 20) => cached(geos, 'disc' + seg, () => new THREE.CircleGeometry(1, seg));

function buildWhiteboard(o) {
  const raw = new THREE.Group();
  const w = clamp(num(o.w, 1.8), 0.6, 4), h = clamp(num(o.h, 1.2), 0.4, 2), yc = num(o.y, 1.5), f = 0.03;
  const cw = 1024, ch = clamp(Math.round(1024 * h / w), 128, 1024);
  const t = makeTextTexture(o.lines ?? [], { style: 'whiteboard', w: cw, h: ch, ...(o.text || {}) });
  bx(raw, 'white', w, h, 0.012, 0, yc, -0.006);
  qd(raw, litTex(t, 0.28), w - f, h - f, 0, yc, -0.0125, 0, PI, 0);
  for (const s of [-1, 1]) {
    bx(raw, 'metal_brushed', w + 0.01, f, 0.022, 0, yc + s * (h / 2 - f / 2), -0.011);
    bx(raw, 'metal_brushed', f, h, 0.022, s * (w / 2 - f / 2), yc, -0.011);
  }
  // pen tray, markers, eraser
  const ty = yc - h / 2 - 0.004;
  bx(raw, 'metal_brushed', w * 0.45, 0.012, 0.07, 0, ty, -0.035);
  bx(raw, 'metal_brushed', w * 0.45, 0.02, 0.006, 0, ty + 0.01, -0.07);
  [C.red, 'black', 'black'].forEach((c, i) => {
    cyr(raw, 'white', 0.008, 0.11, -0.2 + i * 0.14, ty + 0.014, -0.035 - (i % 2) * 0.01, 0, 0.1 * i, PI / 2, 6);
    cyr(raw, c, 0.0085, 0.03, -0.2 + i * 0.14 + 0.05, ty + 0.014, -0.035 - (i % 2) * 0.01, 0, 0.1 * i, PI / 2, 6);
  });
  bx(raw, 'black', 0.11, 0.03, 0.045, w * 0.16, ty + 0.021, -0.036, 0, 0.2, 0);
  const api = {
    /** Rewrite the board (same line format as textures.makeTextTexture). */
    setLines(lines, opts) { updateTextTexture(t, lines, opts); },
    texture: t,
  };
  return finish('whiteboard', raw, null, { api });
}

function noticeAtlas() {
  // four A4 notices on one texture
  return litCached('notices', () => canvasTex('notices', 256, 362, (ctx) => {
    const pages = [
      [{ text: 'STAFF NOTICE', size: 0.085, bold: true, align: 'center' }, { rule: true }, 'All bank staff must sign in', 'and out with Estates.', '', 'Lockers are emptied on', 'the last Friday.'],
      [{ text: 'FIRE PROCEDURE', size: 0.08, bold: true, color: 'red', align: 'center' }, { rule: true }, '1. Raise the alarm', '2. Close doors', '3. Move patients', '   beyond fire doors', '4. Do NOT use lifts'],
      [{ text: 'NIGHT ROTA', size: 0.085, bold: true, align: 'center' }, { rule: true }, 'MON  D. / bank', 'TUE  D. / bank', 'WED  D. / bank', 'THU  D. / bank', { text: 'FRI  ?', hand: true, color: 'red' }],
      [{ text: 'CANTEEN', size: 0.09, bold: true, align: 'center' }, { text: 'closed from 20:00', align: 'center' }, { rule: true }, 'Vending on level 2', 'Hot water: ward kitchen', '', { text: 'bring your own mug', hand: true }],
    ];
    pages.forEach((pg, k) => {
      const t = makeTextTexture(pg, { style: 'paper', w: 128, h: 181, grime: 0.5, seed: 20 + k, bg: k === 2 ? '#d6c98a' : k === 3 ? '#c9d2cf' : undefined });
      ctx.drawImage(t.image, (k % 2) * 128, Math.floor(k / 2) * 181);
      t.dispose();
    });
  }), 0.9);
}

function buildNoticeboard(o) {
  const raw = new THREE.Group();
  const w = clamp(num(o.w, 1.2), 0.5, 3), h = clamp(num(o.h, 0.9), 0.4, 2), yc = num(o.y, 1.5), rng = makeRng(o.seed ?? 12);
  bx(raw, C.cork, w, h, 0.018, 0, yc, -0.009);
  for (const s of [-1, 1]) {
    bx(raw, 'wood_dark', w + 0.05, 0.04, 0.03, 0, yc + s * (h / 2), -0.015);
    bx(raw, 'wood_dark', 0.04, h + 0.05, 0.03, s * (w / 2), yc, -0.015);
  }
  // one sheet per cell of a loose grid, a few cells left bare, small slips tucked between
  const cols = Math.max(2, Math.round(w / 0.3)), rows = Math.max(1, Math.round(h / 0.4)), cw = (w - 0.08) / cols, chh = (h - 0.08) / rows;
  const atlas = noticeAtlas();
  let z = -0.0195, k = (o.seed | 0);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (rng() < (o.sparse ?? 0.22)) continue;
    const x = -w / 2 + 0.04 + (c + 0.5) * cw + (rng() - 0.5) * cw * 0.3, y = yc + h / 2 - 0.04 - (r + 0.5) * chh + (rng() - 0.5) * chh * 0.25, rz = (rng() - 0.5) * 0.22;
    if (rng() < 0.7) { qdCell(raw, atlas, 0.21, 0.297, x, y, z, 0, PI, rz, 2, 2, k % 2, (k >> 1) % 2); k++; bx(raw, C.red, 0.012, 0.012, 0.008, x + Math.sin(rz) * 0.13, y + Math.cos(rz) * 0.13, z - 0.004); }
    else {
      const pw = 0.1 + rng() * 0.05, ph = 0.08 + rng() * 0.06;
      qd(raw, 0xc9b46a, pw, ph, x, y + 0.05, z, 0, PI, rz);
      bx(raw, C.red, 0.012, 0.012, 0.008, x, y + 0.05 + ph * 0.36, z - 0.004);
      if (rng() < 0.6) { qd(raw, 0xc9b46a, pw * 0.9, ph, x + 0.03, y - 0.09, z - 0.0006, 0, PI, -rz * 1.5); bx(raw, C.red, 0.012, 0.012, 0.008, x + 0.03, y - 0.09 + ph * 0.36, z - 0.0046); }
    }
    z -= 0.0012;
  }
  return finish('noticeboard', raw, null);
}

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

/** A live clock face: { mesh (disc facing −Z, radius r), setTime(h, m) }. Each has its own small canvas. */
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
    ch = h; cm = m;
    drawClock(ctx, S, h, m);
    t.needsUpdate = true;
  };
  setTime(time[0], time[1]);
  const mesh = add(p, gDisc(20), litTex(t, 0.5), false);
  mesh.scale.set(r, r, 1); mesh.position.set(x, y, z); mesh.rotation.y = PI;
  return { mesh, setTime, get time() { return [ch, cm]; } };
}

function buildClock(o) {
  const raw = new THREE.Group();
  const yc = num(o.y, 2.2), r = num(o.r, 0.165);
  cyr(raw, o.color ?? 'plastic_dark', r, 0.045, 0, yc, -0.0225, PI / 2, 0, 0, 20);
  cyr(raw, 'white', r * 0.92, 0.01, 0, yc, -0.043, PI / 2, 0, 0, 20);
  const face = clockFace(raw, r * 0.9, 0, yc, -0.0485, 128, parseTime(o, 2, 14));
  const api = {
    /** Hours 0..23, minutes 0..59. Redraws only when the minute changes. */
    setTime(h, m) { face.setTime(h, m); },
    get time() { return face.time; },
  };
  return finish('clock', raw, null, { api });
}

function buildTimeClock(o) {
  const raw = new THREE.Group();
  const yc = num(o.y, 1.4);
  // the recorder: sloped-top steel box, dial, card throat with a card in it, lever
  bx(raw, C.grey, 0.26, 0.3, 0.14, 0, yc, -0.07);
  bx(raw, C.grey, 0.26, 0.07, 0.14, 0, yc + 0.165, -0.085, 0.35, 0, 0);
  bx(raw, C.greyDk, 0.2, 0.1, 0.006, 0, yc - 0.07, -0.142);
  bx(raw, 'black', 0.11, 0.008, 0.05, 0, yc + 0.196, -0.075, 0.35, 0, 0);
  bx(raw, 'paper', 0.085, 0.11, 0.002, 0, yc + 0.235, -0.066, 0.35, 0, 0);
  cyr(raw, 'chrome', 0.058, 0.012, 0, yc + 0.06, -0.142, PI / 2, 0, 0, 16);
  const face = clockFace(raw, 0.05, 0, yc + 0.06, -0.149, 64, parseTime(o, 20, 52));
  pipe(raw, 'chrome', [[0.13, yc - 0.02, -0.07], [0.17, yc - 0.02, -0.07], [0.19, yc + 0.07, -0.1]], 0.008, 5);
  sp(raw, 'black', 0.018, 0.018, 0.018, 0.19, yc + 0.08, -0.103, 8, 6);
  bx(raw, 'chrome', 0.12, 0.028, 0.002, 0, yc - 0.07, -0.1455);
  // IN and OUT card racks
  const rng = makeRng(o.seed ?? 5);
  ['OUT', 'IN'].forEach((label, k) => {
    const x = 0.28 + k * 0.26, top = yc + 0.26, rows = 8;
    bx(raw, C.greyDk, 0.22, 0.66, 0.02, x, top - 0.33, -0.01);
    qdCell(raw, litCached('tc:inout', () => canvasTex('tc:inout', 128, 32, (ctx) => { ctx.fillStyle = '#1c3a32'; ctx.fillRect(0, 0, 128, 32); ctx.fillStyle = '#e6ead8'; ctx.font = '700 20px Arial, Helvetica, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('OUT', 32, 17); ctx.fillText('IN', 96, 17); }), 0.7), 0.12, 0.045, x, top + 0.035, -0.004, 0, PI, 0, 2, 1, k, 0);
    for (let i = 0; i < rows; i++) {
      const y = top - 0.06 - i * 0.075;
      bx(raw, 'steel', 0.2, 0.05, 0.004, x, y - 0.012, -0.034, -0.3, 0, 0);
      const cards = label === 'OUT' ? rng() < 0.75 : rng() < 0.2;
      if (cards) bx(raw, 'paper', 0.085, 0.09, 0.002, x + (rng() - 0.5) * 0.02, y + 0.012, -0.028, -0.3, 0, (rng() - 0.5) * 0.05);
    }
  });
  const api = { setTime(h, m) { face.setTime(h, m); } };
  return finish('time_clock', raw, null, { api });
}

function buildExitSign(o) {
  const raw = new THREE.Group();
  const ceiling = o.mount === 'ceiling', ceil = ceilOf(o);
  const yc = ceiling ? ceil - 0.3 : num(o.y, 2.32), zc = ceiling ? 0 : -0.04;
  bx(raw, 'black', 0.4, 0.21, 0.066, 0, yc, zc);
  if (ceiling) for (const sx of [-1, 1]) rod(raw, 'steel', sx * 0.14, yc + 0.1, 0, sx * 0.14, ceil, 0, 0.006, 5);
  else bx(raw, 'steel', 0.014, 0.3, 0.014, 0.15, yc + 0.25, -0.008);
  const lit = mat('exit_sign'), dark = cached(own, 'exit_off', () => { const m = mat('black').clone(); m.color.set(0x0c1f14); return m; });
  const face = dyn(bx(raw, lit, 0.37, 0.18, 0.072, 0, yc, zc), 'face');
  face.castShadow = false;
  const halo = glow(raw, glowMat(0x2cff7a, 0.13), 1.1, 0.75, 0, yc, zc - 0.05, 0, PI, 0);
  let on = true;
  const api = {
    setOn(v) { on = !!v; face.material = on ? lit : dark; halo.visible = on; },
    get on() { return on; },
  };
  api.setOn(o.on !== false);
  return finish('exit_sign', raw, null, { api });
}

function signMat(text, style, w, h) {
  return litCached('sign:' + style + ':' + w + 'x' + h + ':' + text, () => makeTextTexture(text, { style, w, h }), 0.65);
}

function buildSignHanging(o) {
  const raw = new THREE.Group();
  const ceil = ceilOf(o), w = clamp(num(o.w, 1.2), 0.4, 3), h = w / 4, yc = num(o.y, ceil - 0.3 - h / 2);
  const m = signMat(String(o.text ?? 'WARD 4 EAST'), o.style || 'sign_dark', 512, 128);
  bx(raw, C.tealDk, w, h, 0.03, 0, yc, 0);
  qd(raw, m, w - 0.01, h - 0.01, 0, yc, -0.0155, 0, PI, 0);
  qd(raw, m, w - 0.01, h - 0.01, 0, yc, 0.0155, 0, 0, 0);
  for (const sx of [-1, 1]) {
    rod(raw, 'steel', sx * w * 0.38, yc + h / 2, 0, sx * w * 0.38, ceil, 0, 0.006, 5);
    bx(raw, 'steel', 0.05, 0.008, 0.05, sx * w * 0.38, ceil - 0.004, 0);
    bx(raw, 'steel', 0.03, 0.03, 0.036, sx * w * 0.38, yc + h / 2, 0);
  }
  return finish('sign_hanging', raw, null);
}

function buildDoorPlate(o) {
  const raw = new THREE.Group();
  const w = clamp(num(o.w, 0.3), 0.08, 1.2), h = num(o.h, w * 80 / 256), yc = num(o.y, 1.62);
  bx(raw, 'steel', w + 0.012, h + 0.012, 0.006, 0, yc, -0.003);
  qd(raw, signMat(String(o.text ?? ''), o.style || 'plate', 256, 80), w, h, 0, yc, -0.0065, 0, PI, 0);
  return finish('door_plate', raw, null);
}

const POSTERS = ['handwash', 'nosmoking', 'visiting', 'quiet', 'fire', 'eyechart', 'blood', 'cough'];

function posterMat(variant) {
  return litCached('poster:' + variant, () => canvasTex('poster:' + variant, 256, 362, (ctx, w, h) => {
    const rng = makeRng(hashStr(variant));
    const T = (s, y, size, colr = '#20242a', weight = 900, maxW = w - 30) => {
      ctx.fillStyle = colr; ctx.font = weight + ' ' + size + 'px Arial, Helvetica, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(s, w / 2, y, maxW);
    };
    ctx.fillStyle = '#d8d3bd'; ctx.fillRect(0, 0, w, h);
    if (variant === 'handwash') {
      ctx.fillStyle = '#3b6f97'; ctx.fillRect(0, 0, w, 84); T('NOW WASH', 30, 30, '#e8ecdf'); T('YOUR HANDS', 62, 30, '#e8ecdf');
      ctx.fillStyle = '#3b6f97'; ctx.beginPath(); ctx.arc(w / 2, 196, 74, 0, TAU); ctx.fill();
      ctx.fillStyle = '#e8ecdf'; ctx.beginPath(); ctx.moveTo(w / 2, 140); ctx.bezierCurveTo(w / 2 + 52, 200, w / 2 + 34, 246, w / 2, 246); ctx.bezierCurveTo(w / 2 - 34, 246, w / 2 - 52, 200, w / 2, 140); ctx.fill();
      T('Infection control is', 300, 17, '#20242a', 700); T("everybody's business", 324, 17, '#20242a', 700);
    } else if (variant === 'nosmoking') {
      T('NO SMOKING', 44, 34, '#a5201c');
      ctx.fillStyle = '#e6e2d2'; ctx.fillRect(66, 178, 110, 20); ctx.fillStyle = '#b9772e'; ctx.fillRect(176, 178, 22, 20);
      ctx.strokeStyle = '#a5201c'; ctx.lineWidth = 17; ctx.beginPath(); ctx.arc(w / 2, 188, 80, 0, TAU); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(w / 2 - 56, 188 - 56); ctx.lineTo(w / 2 + 56, 188 + 56); ctx.stroke();
      T('anywhere in this hospital', 310, 17, '#20242a', 700); T('OXYGEN IN USE', 338, 16, '#a5201c');
    } else if (variant === 'visiting') {
      ctx.fillStyle = '#4c7469'; ctx.fillRect(0, 0, w, 70); T('VISITING TIMES', 36, 27, '#e8ecdf');
      T('Afternoon', 110, 19, '#20242a', 700); T('2.00 – 4.00', 142, 32);
      T('Evening', 196, 19, '#20242a', 700); T('6.30 – 8.00', 228, 32);
      ctx.fillStyle = '#20242a'; ctx.fillRect(40, 262, w - 80, 2);
      T('Two visitors per bed', 288, 16, '#20242a', 700); T('No visiting after 8 pm', 314, 16, '#a5201c', 700); T('under any circumstances', 336, 13, '#20242a', 400);
    } else if (variant === 'quiet') {
      ctx.fillStyle = '#27364a'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#d9d2a8'; ctx.beginPath(); ctx.arc(w / 2 - 6, 130, 58, 0, TAU); ctx.fill();
      ctx.fillStyle = '#27364a'; ctx.beginPath(); ctx.arc(w / 2 + 22, 116, 52, 0, TAU); ctx.fill();
      T('QUIET', 236, 48, '#d9d2a8'); T('PLEASE', 280, 30, '#d9d2a8'); T('patients are sleeping', 326, 15, '#b9bfb0', 400);
    } else if (variant === 'fire') {
      ctx.fillStyle = '#a5201c'; ctx.fillRect(0, 0, w, 66); T('FIRE ACTION', 34, 32, '#f0e9d8');
      const L = ['1  Sound the alarm', '2  Dial 2222', '3  Close all doors', '4  Do not use the lifts', '5  Never go back in'];
      ctx.textAlign = 'left'; ctx.font = '700 17px Arial, Helvetica, sans-serif'; ctx.fillStyle = '#20242a';
      L.forEach((s, i) => ctx.fillText(s, 26, 106 + i * 40));
      ctx.fillStyle = '#3b6f97'; ctx.fillRect(22, 300, w - 44, 40); T('Assembly point: Car Park C', 320, 14, '#e8ecdf', 700);
    } else if (variant === 'eyechart') {
      ctx.fillStyle = '#e2dfcf'; ctx.fillRect(0, 0, w, h);
      const rows = ['E', 'F P', 'T O Z', 'L P E D', 'P E C F D', 'E D F C Z P', 'F E L O P Z D'], sizes = [72, 46, 34, 26, 20, 15, 11];
      let y = 50;
      rows.forEach((s, i) => { T(s, y, sizes[i], '#141518', 900); y += sizes[i] * 0.62 + 24; });
      ctx.fillStyle = '#a5201c'; ctx.fillRect(40, 318, w - 80, 2); ctx.fillStyle = '#2c7a48'; ctx.fillRect(40, 338, w - 80, 2);
    } else if (variant === 'blood') {
      ctx.fillStyle = '#e2dccb'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#8f1b1b'; ctx.beginPath(); ctx.moveTo(w / 2, 46); ctx.bezierCurveTo(w / 2 + 96, 170, w / 2 + 62, 236, w / 2, 236); ctx.bezierCurveTo(w / 2 - 62, 236, w / 2 - 96, 170, w / 2, 46); ctx.fill();
      T('GIVE', 276, 40, '#8f1b1b'); T('BLOOD', 318, 40, '#8f1b1b'); T('someone is waiting for it', 348, 12, '#20242a', 400);
    } else {
      ctx.fillStyle = '#c9a224'; ctx.fillRect(0, 0, w, 120); T('COUGHS', 38, 36); T('& SNEEZES', 84, 30);
      T('SPREAD', 164, 40, '#a5201c'); T('DISEASES', 212, 40, '#a5201c');
      T('Trap your germs', 282, 18, '#20242a', 700); T('in a handkerchief', 308, 18, '#20242a', 700);
    }
    // thirty years on a ward wall: sun bleach, damp, fold lines, a torn corner
    const bl = ctx.createLinearGradient(0, 0, w, h);
    bl.addColorStop(0, 'rgba(214,208,184,0.42)'); bl.addColorStop(0.6, 'rgba(214,208,184,0.2)'); bl.addColorStop(1, 'rgba(120,110,70,0.3)');
    ctx.fillStyle = bl; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(40,36,20,0.12)'; ctx.fillRect(0, h / 2 - 1, w, 2); ctx.fillRect(w / 2 - 1, 0, 2, h);
    for (let i = 0; i < 9; i++) {
      const x = rng() * w, y = rng() * h, r = 14 + rng() * 40;
      const sg = ctx.createRadialGradient(x, y, 0, x, y, r);
      sg.addColorStop(0, 'rgba(96,84,48,0.22)'); sg.addColorStop(1, 'rgba(96,84,48,0)');
      ctx.fillStyle = sg; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    ctx.fillStyle = 'rgba(30,28,20,0.5)'; ctx.fillRect(0, 0, w, 2); ctx.fillRect(0, h - 2, w, 2); ctx.fillRect(0, 0, 2, h); ctx.fillRect(w - 2, 0, 2, h);
  }), 0.85);
}

function buildPoster(o) {
  const raw = new THREE.Group();
  let v = o.variant;
  if (typeof v === 'number') v = POSTERS[((v | 0) % POSTERS.length + POSTERS.length) % POSTERS.length];
  if (!POSTERS.includes(v)) v = POSTERS[hashStr(v ?? o.seed ?? 'p') % POSTERS.length];
  const w = num(o.w, 0.42), h = w * 362 / 256, yc = num(o.y, 1.55), rz = (hashStr(v + (o.seed ?? '')) % 100 - 50) / 1400;
  const g = new THREE.Group();
  qd(g, posterMat(v), w, h, 0, 0, -0.003, 0, PI, 0);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    if (sx > 0 && sy < 0) continue;                         // that corner's tape let go years ago
    bx(g, 0xb9b08a, 0.05, 0.02, 0.001, sx * (w / 2 - 0.012), sy * (h / 2 - 0.006), -0.0042, 0, 0, sx * sy * 0.7);
  }
  g.position.y = yc; g.rotation.z = rz;
  raw.add(g);
  return finish('poster', raw, null, { variant: v });
}

/* ====================================================================== TV */

function tvOnTex() {
  return canvasTex('tvon', 128, 96, (ctx, w, h) => {
    // nobody is watching: a late-night test card
    const bars = ['#b9b9b0', '#b0a92a', '#2aa8a6', '#2c9c3a', '#a03a9c', '#a43030', '#2b3a9e'];
    bars.forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(i * w / 7, 0, w / 7 + 1, h * 0.66); });
    ctx.fillStyle = '#15161a'; ctx.fillRect(0, h * 0.66, w, h * 0.34);
    for (let i = 0; i < 8; i++) { ctx.fillStyle = i % 2 ? '#d0d0c8' : '#18181c'; ctx.fillRect(i * w / 8, h * 0.66, w / 8 + 1, h * 0.1); }
    ctx.fillStyle = '#d0d0c8'; ctx.font = '700 11px Arial, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('CLOSEDOWN', w / 2, h * 0.9);
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    for (let y = 0; y < h; y += 2) ctx.fillRect(0, y, w, 1);
  });
}

function staticTex() {
  return canvasTex('tvstatic', 128, 128, (ctx, w, h) => {
    const img = ctx.createImageData(w, h), d = img.data, rng = makeRng(1234);
    for (let y = 0; y < h; y++) {
      const band = 0.75 + 0.25 * Math.sin(y * 0.19) * Math.sin(y * 0.043 + 1);
      for (let x = 0; x < w; x++) {
        const v = Math.pow(rng(), 1.6) * 255 * band, p = (y * w + x) * 4;
        d[p] = v * 0.94; d[p + 1] = v * 0.97; d[p + 2] = v; d[p + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.fillRect(0, 40, w, 3); ctx.fillRect(0, 97, w, 2);
    ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(0, 70, w, 5);
  }, { repeat: true });
}

function buildTv(o) {
  const raw = new THREE.Group();
  const yc = num(o.y, 2.05);
  bx(raw, 'steel', 0.14, 0.24, 0.012, 0, yc, -0.006);
  rod(raw, 'steel', 0, yc + 0.06, -0.01, 0, yc - 0.19, -0.28, 0.018, 6);
  rod(raw, 'steel', 0, yc - 0.08, -0.01, 0, yc - 0.19, -0.2, 0.012, 6);
  const g = new THREE.Group();
  g.position.set(0, yc - 0.2, -0.3); g.rotation.x = -0.2;
  raw.add(g);
  bx(g, 'steel', 0.4, 0.015, 0.32, 0, 0, 0);
  bb(g, 'plastic_dark', 0.58, 0.46, 0.09, 0, 0.008, -0.14);
  const back = fr(g, 'plastic_dark', 0.54, 0.34, 0.42, 0.6, 0, 0, 0, PI / 2, 0, 0);
  back.position.set(0, 0.238, 0.075);
  bx(g, C.greyDk, 0.07, 0.34, 0.006, 0.235, 0.24, -0.187);
  for (let i = 0; i < 3; i++) cyr(g, C.greyLt, 0.012, 0.01, 0.235, 0.12 + i * 0.04, -0.19, PI / 2, 0, 0, 8);
  bx(g, 'red_led', 0.008, 0.008, 0.004, 0.235, 0.075, -0.19);
  pipe(raw, 'black', [[0.05, yc - 0.1, -0.2], [0.07, yc - 0.3, -0.06], [0.06, yc - 0.6, -0.012], [0.06, yc - 1.0, -0.012]], 0.005, 4);

  const off = offScreen();
  const screen = dyn(qd(g, off, 0.44, 0.34, -0.035, 0.24, -0.1875, 0, PI, 0), 'screen');
  const gm = glowMat(0xaec8ff, 0.14, true);
  const halo = glow(g, gm, 1.5, 1.2, -0.035, 0.24, -0.23, 0, PI, 0);
  let state = 'off', clock = (hashStr(o.seed ?? 't') % 50) / 10, acc = 0, noiseM = null, onM = null;
  const api = {
    setState(s) {
      state = (s === 'static' || s === 'on') ? s : 'off';
      if (state === 'static') {
        if (!noiseM) { const t = staticTex().clone(); t.repeat.set(1.3, 1.0); t.needsUpdate = true; noiseM = basicTex(t, 0xdfe6f2); }
        screen.material = noiseM; gm.color.set(0xaec8ff);
      } else if (state === 'on') {
        if (!onM) onM = basicTex(tvOnTex(), 0xd0d0d0);
        screen.material = onM; gm.color.set(0xb0a8c8);
      } else screen.material = off;
      halo.visible = state !== 'off';
    },
    get state() { return state; },
    screen,
  };
  const update = (dt) => {
    if (state === 'off') return;
    clock += dt; acc += dt;
    if (state === 'static') {
      if (acc < 0.045) return;
      acc = 0;
      const t = noiseM.map;
      t.offset.set((clock * 7.31) % 1, (clock * 13.7) % 1);
      const b = 0.8 + 0.2 * ((clock * 31.7) % 1);
      noiseM.color.setRGB(0.87 * b, 0.9 * b, 0.95 * b);
      gm.opacity = 0.1 + 0.07 * b;
    } else {
      const b = 0.86 + 0.06 * Math.sin(clock * 50.3) + ((clock % 7) < 0.06 ? -0.3 : 0);
      onM.color.setScalar(b * 0.8);
      gm.opacity = 0.12 * b;
    }
  };
  api.setState(o.state);
  return finish('tv', raw, null, { api, update });
}

/* =================================================================== plant */

const leafMat = (c) => cached(own, 'leaf:' + c, () => { const m = matColor(c).clone(); m.side = THREE.DoubleSide; m.name = 'props:leaf'; return m; });

/** A strap leaf: runs along +X for one unit, V-folded, curling down by `droop` radians toward the tip. */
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
function leafAt(p, m, droop, len, wd, x, y, z, yaw, pitch = 0) {
  const o = add(p, gLeaf(droop), m);
  o.scale.set(len, len, wd);
  o.position.set(x, y, z);
  o.rotation.set(0, yaw, pitch, 'YZX');
  return o;
}

function buildPlant(o) {
  const raw = new THREE.Group();
  const rng = makeRng(o.seed ?? 8);
  cy(raw, C.terracotta, 0.2, 0.02, 0, 0, 0, 12);
  cy(raw, C.terracotta, 0.14, 0.3, 0, 0.02, 0, 12, 1.25);
  cy(raw, C.terracotta, 0.185, 0.035, 0, 0.3, 0, 12);
  cy(raw, C.soil, 0.165, 0.012, 0, 0.318, 0, 12);
  // a dracaena that nobody waters: two canes, crowns of strap leaves, most of them brown and hanging
  const green = leafMat(C.leaf), dead = leafMat(C.leafDead), bark = 0x4a3a26;
  const canes = [[0.02, 0.33, 0, 0.06, 1.02, -0.03, 11], [-0.06, 0.33, 0.04, -0.13, 0.66, 0.1, 7]];
  for (const [x0, y0, z0, x1, y1, z1, n] of canes) {
    rod(raw, bark, x0, y0, z0, x1, y1, z1, 0.02, 6);
    for (let k = 0; k < n; k++) {
      const yaw = k * 2.4 + rng(), old = k / n, isDead = rng() < 0.35 + old * 0.5;
      const droop = isDead ? 2.3 : rng() < 0.5 ? 1.5 : 0.9, len = 0.3 + rng() * 0.22;
      leafAt(raw, isDead ? dead : green, droop, len, 0.05 + rng() * 0.02, x1, y1 - old * 0.1, z1, yaw, isDead ? -0.5 : 0.25 * (1 - old));
    }
  }
  for (let i = 0; i < 4; i++) {
    const a = rng() * TAU, r = 0.24 + rng() * 0.2;
    leafAt(raw, dead, 0.9, 0.24, 0.05, Math.cos(a) * r, 0.02, Math.sin(a) * r, rng() * TAU, 0.3).castShadow = false;
  }
  return finish('plant', raw, col(0.4, 0.4, 1.0));
}

/* ================================================================== window */

function windowMat() {
  return cached(own, 'window', () => basicTex(canvasTex('window', 256, 256, (ctx, w, h) => {
    const rng = makeRng(909);
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#0a1220'); sky.addColorStop(0.55, '#16223a'); sky.addColorStop(0.8, '#2a2a34'); sky.addColorStop(1, '#141418');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);
    // low cloud lit from below by the town
    for (let i = 0; i < 10; i++) {
      const x = rng() * w, y = h * (0.35 + rng() * 0.3), r = 40 + rng() * 60;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(120,96,70,0.16)'); g.addColorStop(1, 'rgba(120,96,70,0)');
      ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // the far wing of the hospital and the car park
    ctx.fillStyle = '#06080b';
    ctx.fillRect(0, h * 0.7, w, h * 0.3); ctx.fillRect(w * 0.08, h * 0.52, w * 0.4, h * 0.2); ctx.fillRect(w * 0.6, h * 0.6, w * 0.32, h * 0.12);
    ctx.fillRect(w * 0.2, h * 0.44, w * 0.05, h * 0.1);
    for (let i = 0; i < 9; i++) {
      if (rng() < 0.6) continue;
      ctx.fillStyle = rng() < 0.3 ? 'rgba(210,255,225,0.75)' : 'rgba(230,180,90,0.6)';
      ctx.fillRect(w * 0.1 + (i % 5) * w * 0.07, h * 0.55 + Math.floor(i / 5) * h * 0.07, w * 0.035, h * 0.028);
    }
    for (let i = 0; i < 5; i++) {
      const x = w * (0.1 + i * 0.2 + rng() * 0.06), y = h * (0.76 + rng() * 0.1), r = 16 + rng() * 14;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(255,170,70,0.95)'); g.addColorStop(0.2, 'rgba(255,150,60,0.4)'); g.addColorStop(1, 'rgba(255,140,50,0)');
      ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // rain standing on the glass
    for (let i = 0; i < 260; i++) {
      const x = rng() * w, y = rng() * h, l = 2 + rng() * rng() * 26;
      ctx.strokeStyle = 'rgba(190,205,225,' + (0.08 + rng() * 0.22) + ')'; ctx.lineWidth = 0.6 + rng();
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (rng() - 0.5) * 2, y + l); ctx.stroke();
      if (rng() < 0.3) { ctx.fillStyle = 'rgba(215,225,240,0.35)'; ctx.fillRect(x - 1, y + l, 2, 2); }
    }
    const v = ctx.createRadialGradient(w / 2, h / 2, h * 0.3, w / 2, h / 2, h * 0.75);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = v; ctx.fillRect(0, 0, w, h);
  }), 0x8a8a8a));
}
function rainMat() {
  return cached(own, 'rain', () => {
    const t = canvasTex('rain', 128, 256, (ctx, w, h) => {
      const rng = makeRng(77);
      ctx.clearRect(0, 0, w, h);
      for (let i = 0; i < 46; i++) {
        const x = rng() * w, y = rng() * h, l = 10 + rng() * 40;
        const g = ctx.createLinearGradient(0, y, 0, y + l);
        g.addColorStop(0, 'rgba(200,215,235,0)'); g.addColorStop(1, 'rgba(200,215,235,' + (0.25 + rng() * 0.4) + ')');
        ctx.strokeStyle = g; ctx.lineWidth = 0.8 + rng() * 0.8;
        for (const oy of [0, -h]) { ctx.beginPath(); ctx.moveTo(x, y + oy); ctx.lineTo(x + 1, y + l + oy); ctx.stroke(); }
      }
    }, { repeat: true });
    return new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending });
  });
}
const windowState = { flash: 0, at: 0 };
const nowS = () => (typeof performance !== 'undefined' ? performance.now() / 1000 : Date.now() / 1000);

function buildWindowNight(o) {
  const raw = new THREE.Group();
  const w = clamp(num(o.w, 1.4), 0.5, 4), h = clamp(num(o.h, 1.3), 0.4, 2.4), sill = num(o.sill, 0.95), paint = o.color ?? C.enamel;
  const yc = sill + h / 2, f = 0.07;
  // frame, sill board, one mullion and a transom with top-hung lights
  for (const s of [-1, 1]) {
    bx(raw, paint, w + f, f, 0.06, 0, yc + s * (h / 2), -0.03);
    bx(raw, paint, f, h + f, 0.06, s * (w / 2), yc, -0.03);
  }
  bx(raw, paint, w + 0.2, 0.035, 0.16, 0, sill - 0.05, -0.08);
  bx(raw, paint, 0.05, h, 0.045, 0, yc, -0.025);
  bx(raw, paint, w, 0.045, 0.045, 0, yc + h * 0.22, -0.025);
  for (const sx of [-1, 1]) bx(raw, 'steel', 0.012, 0.012, 0.11, sx * w * 0.25, yc + h * 0.22 - 0.05, -0.075, 0.5, 0, 0);
  qd(raw, windowMat(), w, h, 0, yc, -0.006, 0, PI, 0);
  const rain = qd(raw, rainMat(), w, h, 0, yc, -0.009, 0, PI, 0);
  rain.renderOrder = 1;
  if (o.glow !== false) glow(raw, glowMat(0x5f7fa8, 0.07), w * 1.7, h * 1.6, 0, yc, -0.07, 0, PI, 0);
  // venetian blind, part lowered, a couple of slats bent
  const bl = clamp01(num(o.blinds, 0.38));
  if (bl > 0.02) {
    const top = yc + h / 2 - 0.05, len = h * bl, n = Math.max(2, Math.round(len / 0.032)), rng = makeRng(o.seed ?? 3);
    bx(raw, paint, w - 0.06, 0.035, 0.04, 0, top, -0.06);
    for (let i = 0; i < n; i++) {
      const y = top - 0.03 - i * (len / n), bent = rng() < 0.08;
      bx(raw, 0xa9a58f, w - 0.1, 0.002, 0.028, 0, y, -0.06, 0.55, 0, bent ? (rng() - 0.5) * 0.12 : 0);
    }
    bx(raw, paint, w - 0.08, 0.02, 0.03, 0, top - len - 0.03, -0.06);
    for (const sx of [-1, 1]) rod(raw, 0xa9a58f, sx * (w / 2 - 0.2), top, -0.06, sx * (w / 2 - 0.2), top - len - 0.03, -0.06, 0.0025, 4);
    rod(raw, 0xa9a58f, w / 2 - 0.09, top, -0.075, w / 2 - 0.09, top - Math.max(len, h * 0.6), -0.075, 0.003, 4);
  }
  const api = {
    /** Lightning: every night window whitens for a moment (they share the sky). */
    flash(strength = 1) { windowState.flash = Math.max(0, strength); windowState.at = nowS(); },
  };
  const update = (dt, t) => {
    const time = Number.isFinite(t) ? t : G.time;
    rainMat().map.offset.y = (time * 0.33) % 1;
    const age = nowS() - windowState.at, f2 = windowState.flash * Math.exp(-age * 4.5) * (age < 0.09 || (age > 0.16 && age < 0.24) || age > 0.3 ? 1 : 0.2);
    windowMat().color.setScalar(0.54 + (f2 > 0.004 ? f2 * 3.2 : 0));
  };
  return finish('window_night', raw, null, { api, update });
}

/* ======================================================== services on walls */

function buildRadiator(o) {
  const raw = new THREE.Group();
  const w = clamp(num(o.w, 1.0), 0.3, 3), paint = o.color ?? C.enamel, n = Math.max(3, Math.round(w / 0.075));
  const pitch = w / n, y0 = 0.16, h = 0.56, zc = -0.085;
  for (let i = 0; i < n; i++) pf(raw, paint, pitch * 0.8, h, 0.11, (i - (n - 1) / 2) * pitch, y0 + h / 2, zc, 0, 0, 0, 0.5, 6, 4);
  rod(raw, paint, -w / 2, y0 + h - 0.05, zc, w / 2, y0 + h - 0.05, zc, 0.022, 6);
  rod(raw, paint, -w / 2, y0 + 0.05, zc, w / 2, y0 + 0.05, zc, 0.022, 6);
  for (const sx of [-1, 1]) {
    bx(raw, 'steel', 0.03, 0.05, 0.085, sx * (w / 2 - 0.1), y0 + h - 0.12, -0.04);
    pipe(raw, C.copper, [[sx * (w / 2 + 0.05), y0 + 0.05, zc], [sx * (w / 2 + 0.05), 0, zc]], 0.011, 6);
    rod(raw, C.copper, sx * w / 2, y0 + 0.05, zc, sx * (w / 2 + 0.05), y0 + 0.05, zc, 0.011, 6);
  }
  cy(raw, 'white', 0.022, 0.05, -(w / 2 + 0.05), y0 + 0.06, zc, 8);
  return finish('radiator', raw, null);
}

function buildPipeRun(o) {
  const raw = new THREE.Group();
  const L = clamp(num(o.length, 4), 0.5, 40), ceil = ceilOf(o), y = num(o.y, ceil - 0.24), hl = L / 2;
  // lagged heating main, a painted return, a copper feed
  rod(raw, C.lagging, -hl, y, -0.11, hl, y, -0.11, 0.05, 8);
  rod(raw, C.enamelDk, -hl, y - 0.13, -0.075, hl, y - 0.13, -0.075, 0.028, 7);
  rod(raw, C.copper, -hl, y - 0.2, -0.05, hl, y - 0.2, -0.05, 0.013, 6);
  const nb = Math.max(2, Math.round(L / 1.5) + 1);
  for (let i = 0; i < nb; i++) {
    const x = lerp(-hl + 0.2, hl - 0.2, i / (nb - 1));
    bx(raw, 'steel', 0.03, 0.3, 0.012, x, y - 0.07, -0.006);
    bx(raw, 'steel', 0.03, 0.012, 0.17, x, y + 0.058, -0.085);
    bx(raw, 'steel', 0.03, 0.012, 0.1, x, y - 0.165, -0.05);
    cyr(raw, C.enamelDk, 0.053, 0.05, x + 0.4, y, -0.11, 0, 0, PI / 2, 8);
  }
  // a flanged joint that weeps, and a valve wheel
  const jx = -hl * 0.3;
  for (const s of [-1, 1]) cyr(raw, 'rust', 0.045, 0.014, jx + s * 0.012, y - 0.13, -0.075, 0, 0, PI / 2, 8);
  const st = decal('water_stain', 0.22, 0.6);
  st.position.set(jx, y - 0.45, -0.002); st.rotation.y = PI; raw.add(st);
  const vx = hl * 0.35;
  cyr(raw, 'steel', 0.035, 0.07, vx, y - 0.13, -0.075, 0, 0, PI / 2, 8);
  rod(raw, 'steel', vx, y - 0.13, -0.075, vx, y - 0.13, -0.17, 0.008, 5);
  ring(raw, C.red, 0.05, 0.007, vx, y - 0.13, -0.17, 0, 0, 0, 4, 10);
  bx(raw, C.red, 0.1, 0.008, 0.008, vx, y - 0.13, -0.17); bx(raw, C.red, 0.008, 0.1, 0.008, vx, y - 0.13, -0.17);
  return finish('pipe_run', raw, null);
}

function buildVentGrille(o) {
  const raw = new THREE.Group();
  const ceiling = o.mount === 'ceiling', ceil = ceilOf(o), w = clamp(num(o.w, 0.5), 0.2, 1.5), h = clamp(num(o.h, 0.3), 0.15, 1), paint = o.color ?? C.enamel;
  const g = new THREE.Group();
  bx(g, 'black', w - 0.03, h - 0.03, 0.004, 0, 0, -0.002);
  for (const s of [-1, 1]) {
    bx(g, paint, w, 0.03, 0.018, 0, s * (h / 2 - 0.015), -0.009);
    bx(g, paint, 0.03, h, 0.018, s * (w / 2 - 0.015), 0, -0.009);
  }
  const n = Math.max(3, Math.round((h - 0.06) / 0.04));
  for (let i = 0; i < n; i++) bx(g, paint, w - 0.06, 0.003, 0.03, 0, lerp(-h / 2 + 0.045, h / 2 - 0.045, i / (n - 1)), -0.012, 0.75, 0, 0);
  // soot / dust shadow around it
  const dust = decal('grime', w * 1.25, h * 1.5);
  dust.position.set(0, h * 0.16, -0.0015); dust.rotation.y = PI;
  g.add(dust);
  if (ceiling) { g.position.set(0, ceil, 0); g.rotation.x = -PI / 2; }
  else g.position.set(0, num(o.y, Math.min(2.35, ceil - 0.25)), 0);
  raw.add(g);
  return finish('vent_grille', raw, null);
}

/* ================================================================== lights */

const gCross = () => cached(geos, 'cross', () => {
  // two unit quads crossed on the Y axis (fake light cone)
  const a = new THREE.PlaneGeometry(1, 1), b = new THREE.PlaneGeometry(1, 1).rotateY(PI / 2);
  const g = new THREE.BufferGeometry();
  const cat = (n, size) => { const out = new Float32Array(a.attributes[n].count * size * 2); out.set(a.attributes[n].array, 0); out.set(b.attributes[n].array, a.attributes[n].array.length); return new THREE.BufferAttribute(out, size); };
  g.setAttribute('position', cat('position', 3)); g.setAttribute('normal', cat('normal', 3)); g.setAttribute('uv', cat('uv', 2));
  g.setIndex([0, 2, 1, 2, 3, 1, 4, 6, 5, 6, 7, 5]);
  return g;
});

function buildCeilingLight(o) {
  const raw = new THREE.Group();
  const ceil = ceilOf(o), w = clamp(num(o.w, 1.2), 0.3, 3), d = clamp(num(o.d, 0.6), 0.2, 2), y = ceil - 0.012;
  for (const s of [-1, 1]) {
    bx(raw, 'white', w + 0.03, 0.024, 0.03, 0, y, s * d / 2);
    bx(raw, 'white', 0.03, 0.024, d + 0.03, s * w / 2, y, 0);
  }
  const m = matClone('emissive_panel');
  if (o.color !== undefined && m.emissive) m.emissive.set(o.color);
  const panel = dyn(qd(raw, m, w, d, 0, y - 0.004, 0, PI / 2, 0, 0), 'panel');
  if (o.broken) { panel.rotation.y = 0.06; panel.position.y -= 0.03; panel.position.x += 0.02; }
  let halo = null, gm = null;
  if (o.glow !== false) {
    gm = glowMat(num(o.color, 0xdfffe8), 0.2, true);
    halo = glow(raw, gm, w + 0.9, d + 0.9, 0, y - 0.03, 0, PI / 2, 0, 0);
  }
  let level = 1;
  const api = {
    /** 0 dark .. 1 full (values above 1 over-drive). Drive it from the fixture's onLevel callback. */
    setLevel(v) {
      level = Math.max(0, num(v, 0));
      m.emissiveIntensity = 1.35 * level;
      if (halo) { gm.opacity = 0.2 * Math.min(1.5, level); halo.visible = level > 0.01; }
    },
    get level() { return level; },
    material: m, panel,
  };
  api.setLevel(num(o.level, 1));
  return finish('ceiling_light', raw, null, { api });
}

function buildDeskLamp(o) {
  const raw = new THREE.Group();
  const warm = num(o.color, 0xffb45e);
  cy(raw, 'black', 0.085, 0.022, 0, 0, 0.05, 12, 0.9);
  pipe(raw, 'brass', [[0, 0.02, 0.05], [0, 0.3, 0.07], [0, 0.42, -0.1]], 0.008, 6);
  sp(raw, 'brass', 0.014, 0.014, 0.014, 0, 0.3, 0.07, 6, 5);
  // green enamel shade, open below
  const shade = cached(own, 'shade', () => { const m = matColor(0x1f4a3a).clone(); m.side = THREE.DoubleSide; return m; });
  const sg = new THREE.Group();
  const sh = add(sg, gCyl(12, 0.35, true), shade); sh.scale.set(0.1, 0.085, 0.1);
  const cp = add(sg, gCyl(12, 1), shade); cp.scale.set(0.036, 0.012, 0.036); cp.position.y = 0.045;
  sg.position.set(0, 0.4, -0.13); sg.rotation.x = -0.25;
  raw.add(sg);
  const bm = new THREE.MeshBasicMaterial({ color: warm });
  const bulb = dyn(sp(raw, bm, 0.03, 0.036, 0.03, 0, 0.385, -0.133, 8, 6), 'bulb');
  bulb.castShadow = false;
  const cm = glowMat(warm, 0.3, true, true), pm = glowMat(warm, 0.42, true);
  const cone = new THREE.Mesh(gCross(), cm);
  cone.scale.set(0.5, 0.37, 0.5); cone.position.set(0, 0.185, -0.15); cone.renderOrder = 3;
  dyn(cone, 'cone'); cone.userData.glow = true;
  raw.add(cone);
  const pool = glow(raw, pm, 0.9, 0.9, 0, 0.004, -0.17, -PI / 2, 0, 0);
  const base = new THREE.Color(warm);
  let level = 1;
  const api = {
    setLevel(v) {
      level = Math.max(0, num(v, 0));
      bm.color.copy(base).multiplyScalar(0.12 + 1.5 * level);
      cm.opacity = 0.3 * Math.min(1.4, level); pm.opacity = 0.42 * Math.min(1.4, level);
      cone.visible = pool.visible = level > 0.01;
    },
    setOn(v) { api.setLevel(v ? 1 : 0); },
    get level() { return level; },
    get on() { return level > 0.01; },
    /** World position of the bulb — handy as the fixture position. */
    bulb,
  };
  api.setLevel(o.on === false ? 0 : num(o.level, 1));
  return finish('desk_lamp', raw, null, { api });
}

function buildElevatorPanel(o) {
  const raw = new THREE.Group();
  const yc = num(o.y, 1.15);
  bx(raw, 'metal_brushed', 0.115, 0.25, 0.012, 0, yc, -0.006);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) cyr(raw, 'black', 0.005, 0.004, sx * 0.045, yc + sy * 0.11, -0.013, PI / 2, 0, 0, 6);
  qd(raw, litCached('lift:call', () => makeTextTexture(String(o.text ?? 'CALL'), { style: 'plate', w: 128, h: 40, grime: 0.3 }), 0.5), 0.07, 0.022, 0, yc + 0.075, -0.0125, 0, PI, 0);
  cyr(raw, 'chrome', 0.026, 0.01, 0, yc + 0.015, -0.016, PI / 2, 0, 0, 14);
  cyr(raw, 'chrome', 0.013, 0.01, 0, yc - 0.07, -0.016, PI / 2, 0, 0, 10);
  bx(raw, 'black', 0.004, 0.014, 0.004, 0, yc - 0.07, -0.021);
  const dark = mat('plastic_cream'), litM = cached(own, 'btn_lit', () => new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffb040).multiplyScalar(1.4) }));
  const btn = dyn(cyr(raw, dark, 0.019, 0.008, 0, yc + 0.015, -0.021, PI / 2, 0, 0, 14), 'button');
  btn.castShadow = false;
  const halo = glow(raw, glowMat(0xffa030, 0.3), 0.2, 0.2, 0, yc + 0.015, -0.03, 0, PI, 0);
  let lit = false;
  const api = {
    setLit(v) { lit = !!v; btn.material = lit ? litM : dark; halo.visible = lit; },
    get lit() { return lit; },
    button: btn,
  };
  api.setLit(!!o.lit);
  return finish('elevator_panel', raw, null, { api });
}

function fireSignMat() {
  return litCached('firesign', () => canvasTex('firesign', 64, 96, (ctx, w, h) => {
    ctx.fillStyle = '#a5201c'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#eee6d6'; ctx.lineWidth = 2; ctx.strokeRect(3, 3, w - 6, h - 6);
    ctx.fillStyle = '#eee6d6';
    ctx.fillRect(25, 22, 14, 30); ctx.fillRect(28, 15, 8, 8); ctx.fillRect(34, 16, 12, 3); ctx.fillRect(44, 16, 3, 14);
    ctx.font = '900 11px Arial, Helvetica, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('FIRE', w / 2, 70); ctx.fillText('POINT', w / 2, 84);
  }), 0.6);
}

function buildFireExtinguisher(o) {
  const raw = new THREE.Group();
  const y0 = num(o.y, 0.78), zc = -0.1;
  bx(raw, 'steel', 0.05, 0.34, 0.012, 0, y0 + 0.2, -0.006);
  bx(raw, 'steel', 0.16, 0.03, 0.1, 0, y0 + 0.24, -0.06);
  bx(raw, 'steel', 0.12, 0.012, 0.1, 0, y0 - 0.006, -0.06);
  cy(raw, C.red, 0.075, 0.4, 0, y0, zc, 12);
  sp(raw, C.red, 0.075, 0.05, 0.075, 0, y0 + 0.4, zc, 12, 5);
  cy(raw, 'white', 0.0765, 0.13, 0, y0 + 0.17, zc, 12);
  cy(raw, 'black', 0.022, 0.06, 0, y0 + 0.44, zc, 8);
  bx(raw, 'black', 0.022, 0.012, 0.13, 0, y0 + 0.51, zc - 0.03, -0.25, 0, 0);
  bx(raw, 'black', 0.022, 0.012, 0.11, 0, y0 + 0.475, zc - 0.035, 0.1, 0, 0);
  cyr(raw, 'white', 0.02, 0.008, 0.028, y0 + 0.47, zc, 0, 0, PI / 2, 8);
  pipe(raw, 'black', [[-0.02, y0 + 0.46, zc], [-0.085, y0 + 0.42, zc], [-0.09, y0 + 0.1, zc - 0.01], [-0.088, y0 + 0.04, zc - 0.02]], 0.011, 6);
  rod(raw, 'black', -0.088, y0 + 0.14, zc - 0.012, -0.088, y0 + 0.02, zc - 0.024, 0.016, 6);
  if (o.sign !== false) qd(raw, fireSignMat(), 0.16, 0.24, 0, y0 + 0.92, -0.003, 0, PI, 0);
  return finish('fire_extinguisher', raw, null);
}

/* ============================================================== mortuary */

function steelTray(p, y, w = 0.62, l = 1.95, m = 'metal_brushed') {
  bx(p, m, w, 0.016, l, 0, y + 0.008, 0);
  for (const sx of [-1, 1]) bx(p, m, 0.014, 0.035, l, sx * (w / 2 - 0.007), y + 0.0175, 0);
  for (const sz of [-1, 1]) bx(p, m, w, 0.035, 0.014, 0, y + 0.0175, sz * (l / 2 - 0.007));
}

function shroudGeo(covered = true) {
  return drapeGeo('shroud', { w: 0.56, z0: -0.92, z1: 0.93, top: 0.012, drop: 0.012, nx: 10, nz: 22, blur: 2, end1: true, over: 0.02,
    height: (x, z) => bodyHeight(x, z, true) * 0.96 + 0.012, wrinkle: 0.004, seed: 21 });
}

function buildBodyBag(o) {
  const raw = new THREE.Group();
  const base = o.base === 'tray' || o.base === 'none' ? o.base : 'gurney', occ = o.occupied !== false;
  let top = 0;
  if (base === 'gurney') {
    // plain mortuary trolley
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      castor(raw, sx * 0.26, sz * 0.8, 0.06, 0.16);
      rod(raw, 'steel', sx * 0.26, 0.15, sz * 0.8, sx * 0.28, 0.8, sz * 0.86, 0.016, 6);
    }
    for (const sx of [-1, 1]) { rod(raw, 'steel', sx * 0.265, 0.32, -0.81, sx * 0.265, 0.32, 0.81, 0.012, 6); rod(raw, 'steel', sx * 0.28, 0.79, -0.9, sx * 0.28, 0.79, 0.9, 0.014, 6); }
    for (const sz of [-1, 1]) rod(raw, 'steel', -0.265, 0.32, sz * 0.81, 0.265, 0.32, sz * 0.81, 0.012, 6);
    pipe(raw, 'steel', [[-0.22, 0.8, 0.9], [-0.22, 0.95, 1.02], [0.22, 0.95, 1.02], [0.22, 0.8, 0.9]], 0.013, 6);
    top = 0.805;
  }
  if (base !== 'none') { steelTray(raw, top); top += 0.016; }
  const bagM = o.color ?? 'plastic_dark';
  const g = new THREE.Group();
  g.position.y = top;
  raw.add(g);
  if (occ) {
    add(g, drapeGeo('bag0', { w: 0.56, z0: -0.93, z1: 0.94, top: 0.012, drop: 0.014, nx: 10, nz: 22, blur: 2, end1: true, over: 0.022,
      height: (x, z) => bodyHeight(x, z, true) * 0.97 + 0.03, wrinkle: 0.005, seed: 13 }), bagM);
    // zip down the middle, following the body
    const pts = [];
    for (let i = 0; i <= 14; i++) { const z = lerp(-0.9, 0.9, i / 14); pts.push([0.004 * Math.sin(i * 1.3), 0.012 + bodyHeight(0, z, true) * 0.94 + 0.036, z]); }
    pipe(g, C.greyLt, pts, 0.006, 4);
    bx(g, 'chrome', 0.014, 0.004, 0.03, 0.012, pts[12][1] + 0.006, pts[12][2], 0, 0.5, 0);
  } else {
    add(g, drapeGeo('bag1', { w: 0.56, z0: -0.93, z1: 0.94, top: 0.012, drop: 0.014, nx: 6, nz: 12, blur: 1, end1: true, over: 0.022,
      height: (x, z) => 0.03 + 0.02 * Math.sin(z * 9 + x * 5) * Math.sin(x * 7), wrinkle: 0.006, seed: 14 }), bagM);
    rod(g, C.greyLt, 0, 0.05, -0.9, 0, 0.05, 0.9, 0.006, 4);
  }
  // toe tag
  if (o.tag !== false) {
    rod(g, 0x8d8872, 0.2, 0.1, -0.86, 0.3, 0.02, -0.88, 0.002, 3);
    bx(g, 'paper', 0.05, 0.002, 0.09, 0.31, 0.022, -0.9, 0, 0.3, 0);
  }
  return finish('body_bag', raw, base === 'gurney' ? col(0.7, 2.05, 1.12) : null, { dynamic: base === 'gurney' });
}

function buildMorgueFridge(o) {
  const raw = new THREE.Group();
  const cols = clamp(num(o.cols, 3) | 0, 1, 6), rows = clamp(num(o.rows, 2) | 0, 1, 3), d = clamp(num(o.d, 2.2), 0.6, 3);
  const px = 0.8, py = 0.74, dw = 0.7, dh = 0.62, W = cols * px + 0.08, y0 = 0.22, H = y0 + rows * py + 0.14, fz = -d / 2, n = cols * rows;
  bb(raw, 'black', W - 0.06, y0, d - 0.08, 0, 0, 0.02);
  bb(raw, 'metal_brushed', W, H - y0, d, 0, y0, 0);
  bx(raw, 'steel', W + 0.02, 0.05, 0.03, 0, H - 0.025, fz - 0.01);
  bx(raw, 'steel', W, 0.06, 0.02, 0, y0 - 0.03, fz + 0.03);
  // thermostat on the fascia
  bx(raw, 'black', 0.16, 0.06, 0.01, W / 2 - 0.2, H - 0.085, fz - 0.005);
  for (let i = 0; i < 3; i++) bx(raw, 'red_led', 0.012, 0.028, 0.004, W / 2 - 0.235 + i * 0.022, H - 0.085, fz - 0.011);
  bx(raw, 'green_led', 0.008, 0.008, 0.004, W / 2 - 0.15, H - 0.085, fz - 0.011);

  // card holders: one atlas, one mesh
  const CW = 128, CH = 64, cv = document.createElement('canvas');
  cv.width = cols * CW; cv.height = rows * CH;
  const cx = cv.getContext('2d'), ct = new THREE.CanvasTexture(cv);
  ct.colorSpace = THREE.SRGBColorSpace;
  const cards = new Array(n).fill('');
  function drawCard(i) {
    const c = i % cols, r = Math.floor(i / cols), x = c * CW, y = r * CH;
    cx.fillStyle = '#6d7270'; cx.fillRect(x, y, CW, CH);
    cx.fillStyle = cards[i] === null ? '#3c403f' : '#d9d5c0'; cx.fillRect(x + 5, y + 5, CW - 10, CH - 10);
    cx.fillStyle = '#1b1c1e'; cx.textBaseline = 'middle'; cx.textAlign = 'left';
    cx.font = '900 30px Arial, Helvetica, sans-serif'; cx.fillText(String(i + 1), x + 11, y + CH / 2 + 1);
    cx.fillRect(x + 36, y + 10, 2, CH - 20);
    if (cards[i]) {
      cx.font = 'italic 700 17px Georgia, "Times New Roman", serif'; cx.fillStyle = '#2a2f6a';
      const words = String(cards[i]).split('\n');
      words.slice(0, 2).forEach((s, k) => cx.fillText(s, x + 43, y + CH / 2 + (k - (Math.min(2, words.length) - 1) / 2) * 19, CW - 52));
    }
    ct.needsUpdate = true;
  }
  const cPos = [], cUv = [], cIdx = [];
  const leaves = [], trays = [], doors = [], state = [];
  for (let i = 0; i < n; i++) {
    const c = i % cols, r = Math.floor(i / cols);
    const xc = ((cols - 1) / 2 - c) * px, yb = y0 + (rows - 1 - r) * py + 0.03, yc = yb + dh / 2;
    bx(raw, 'black', dw - 0.04, dh - 0.04, 0.004, xc, yc, fz - 0.002);
    // card on the rail above the door
    const cw = 0.17, chh = 0.085, cy_ = yb + dh + 0.048, zf = fz - 0.004, k = cPos.length / 3;
    cPos.push(xc + cw / 2, cy_ - chh / 2, zf, xc - cw / 2, cy_ - chh / 2, zf, xc + cw / 2, cy_ + chh / 2, zf, xc - cw / 2, cy_ + chh / 2, zf);
    const u0 = c / cols, u1 = (c + 1) / cols, v1 = 1 - r / rows, v0 = 1 - (r + 1) / rows;
    cUv.push(u0, v0, u1, v0, u0, v1, u1, v1);
    cIdx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    cards[i] = Array.isArray(o.cards) && o.cards[i] !== undefined ? o.cards[i] : '';
    drawCard(i);
    // door, built around its hinge (the +X edge; it swings out toward −Z)
    const g = new THREE.Group();
    bx(g, 'metal_brushed', dw, dh, 0.05, -dw / 2, 0, -0.025);
    bx(g, 'metal_brushed', dw - 0.1, dh - 0.1, 0.012, -dw / 2, 0, -0.056);
    for (const sy of [-1, 1]) cyr(g, 'metal_brushed', 0.016, 0.09, -0.012, sy * (dh / 2 - 0.1), -0.058, 0, 0, 0, 6);
    bx(g, 'metal_brushed', 0.05, 0.11, 0.05, -dw + 0.06, 0, -0.075);
    bx(g, 'metal_brushed', 0.03, 0.3, 0.025, -dw + 0.09, -0.02, -0.105, 0, 0, 0.12);
    g.position.set(xc + dw / 2, yc, fz);
    const door = pack(g, 'door');
    raw.add(door);
    // tray on runners, with or without someone on it
    const tg = new THREE.Group();
    steelTray(tg, 0, 0.6, 1.9);
    for (const sx of [-1, 1]) bx(tg, 'steel', 0.03, 0.03, 1.9, sx * 0.24, -0.015, 0);
    if (Array.isArray(o.occupied) ? o.occupied.includes(i) : o.occupied === true) add(tg, shroudGeo(), 'sheet');
    tg.position.set(xc, yb + 0.07, fz + 0.03 + 0.95);
    const tray = pack(tg, 'tray');
    tray.visible = false;
    raw.add(tray);
    doors.push(door); trays.push(tray);
    state.push({ cur: 0, target: 0, z0: tray.position.z });
  }
  const cg = new THREE.BufferGeometry();
  cg.setAttribute('position', new THREE.Float32BufferAttribute(cPos, 3));
  cg.setAttribute('uv', new THREE.Float32BufferAttribute(cUv, 2));
  cg.setIndex(cIdx);
  cg.computeVertexNormals();
  add(raw, cg, litTex(ct, 0.8), false);

  const ease = (v) => v * v * (3 - 2 * v);
  function pose(i) {
    const s = state[i];
    doors[i].rotation.y = -1.7 * ease(clamp01(s.cur * 2));
    const out = ease(clamp01(s.cur * 2 - 1));
    trays[i].visible = s.cur > 0.02;
    trays[i].position.z = s.z0 - out * 1.72;
  }
  const api = {
    /** Open (true / 1) or close (false / 0) drawer i — 0-based, numbered like the cards: left to right, top row first. */
    setDrawer(i, open, instant = false) {
      const s = state[i];
      if (!s) return;
      s.target = clamp01(open === true ? 1 : num(Number(open), 0));
      if (instant) { s.cur = s.target; pose(i); }
    },
    isOpen(i) { return !!state[i] && state[i].target > 0.5; },
    /** Text on drawer i's card (use '\n' for a second line; null = empty holder). */
    setCard(i, text) { if (i >= 0 && i < n) { cards[i] = text; drawCard(i); } },
    doors, trays, count: n,
  };
  const update = (dt) => {
    for (let i = 0; i < n; i++) {
      const s = state[i];
      if (s.cur === s.target) continue;
      const step = dt / 1.6;
      s.cur = s.cur < s.target ? Math.min(s.target, s.cur + step) : Math.max(s.target, s.cur - step);
      pose(i);
    }
  };
  if (Array.isArray(o.open)) o.open.forEach((v, i) => api.setDrawer(i, v, true));
  return finish('morgue_fridge', raw, col(W + 0.02, d, H, true), { api, update });
}

function buildAutopsyTable(o) {
  const root = new THREE.Group(), raw = new THREE.Group();
  raw.position.z = 0.125;            // the sluice sink hangs off the foot: keep the whole footprint centred
  root.add(raw);
  bx(raw, 'steel', 0.5, 0.03, 1.0, 0, 0.015, 0);
  bb(raw, 'metal_brushed', 0.28, 0.8, 0.5, 0, 0.03, 0);
  bx(raw, 'steel', 0.5, 0.04, 0.9, 0, 0.84, 0);
  // the slab: shallow tray, raised bars, drain at the foot
  bx(raw, 'metal_brushed', 0.76, 0.025, 2.0, 0, 0.87, 0);
  for (const sx of [-1, 1]) bx(raw, 'metal_brushed', 0.03, 0.05, 2.0, sx * 0.365, 0.895, 0);
  for (const sz of [-1, 1]) bx(raw, 'metal_brushed', 0.76, 0.05, 0.03, 0, 0.895, sz * 0.985);
  for (let i = 0; i < 5; i++) bx(raw, 'steel', 0.6, 0.012, 0.03, 0, 0.889, -0.6 + i * 0.32);
  cy(raw, 'black', 0.03, 0.003, 0, 0.883, -0.88, 8);
  bx(raw, 'rubber', 0.17, 0.075, 0.1, 0, 0.92, 0.78);
  // sluice sink and hand spray at the foot
  bb(raw, 'metal_brushed', 0.34, 0.16, 0.26, 0.14, 0.7, -1.12);
  bx(raw, 'black', 0.28, 0.004, 0.2, 0.14, 0.861, -1.12);
  pipe(raw, 'chrome', [[0.26, 0.86, -1.05], [0.26, 1.12, -1.05], [0.2, 1.17, -1.08], [0.14, 1.12, -1.11], [0.14, 1.06, -1.11]], 0.012, 6);
  pipe(raw, 'black', [[0.02, 0.86, -1.04], [0.0, 0.7, -1.02], [-0.06, 0.55, -1.02], [-0.1, 0.72, -1.02], [-0.12, 0.92, -1.0]], 0.008, 5);
  rod(raw, 'chrome', -0.12, 0.92, -1.0, -0.14, 0.9, -0.9, 0.012, 6);
  pipe(raw, 'steel', [[0.14, 0.7, -1.12], [0.14, 0.2, -1.1], [0.14, 0.03, -1.0]], 0.02, 6);
  if (o.bloody) {
    const b1 = decal('blood_pool', 0.5, 0.7);
    b1.position.set(0.03, 0.8985, -0.15); b1.rotation.set(-PI / 2, 0, 0.3); raw.add(b1);
    const b2 = decal('blood_drag', 0.25, 0.7);
    b2.position.set(-0.02, 0.898, -0.62); b2.rotation.set(-PI / 2, 0, 0.05); raw.add(b2);
  }
  return finish('autopsy_table', root, col(0.8, 2.3, 0.95), { top: 0.9 });
}

function buildSurgicalLight(o) {
  const raw = new THREE.Group();
  const ceil = ceilOf(o), yh = clamp(num(o.y, 1.92), 1.2, ceil - 0.35), ya = ceil - 0.32;
  cy(raw, C.enamel, 0.1, 0.035, 0, ceil - 0.035, 0, 12);
  rod(raw, C.enamel, 0, ceil - 0.03, 0, 0, ya, 0, 0.028, 8);
  sp(raw, C.enamel, 0.045, 0.045, 0.045, 0, ya, 0, 8, 6);
  rod(raw, C.enamel, 0, ya, 0, 0.62, ya - 0.04, 0.1, 0.022, 8);
  sp(raw, C.enamel, 0.04, 0.04, 0.04, 0.62, ya - 0.04, 0.1, 8, 6);
  rod(raw, C.enamel, 0.62, ya - 0.04, 0.1, 0.5, yh + 0.2, 0.06, 0.02, 8);
  rod(raw, C.enamel, 0.5, yh + 0.2, 0.06, 0.08, yh + 0.1, 0, 0.02, 8);
  // the head: shallow dish, seven lamps, a sterile handle in the middle
  const head = new THREE.Group();
  head.position.set(0, yh, 0); head.rotation.set(num(o.tilt, 0.16), 0, -0.14);
  raw.add(head);
  cy(head, C.enamel, 0.34, 0.05, 0, 0, 0, 16, 0.86);
  cy(head, C.enamel, 0.29, 0.07, 0, 0.05, 0, 16, 0.45);
  cy(head, C.greyDk, 0.335, 0.012, 0, -0.012, 0, 16);
  cy(head, 'white', 0.022, 0.13, 0, -0.14, 0, 8);
  pipe(head, 'chrome', [[0.3, 0.01, 0.12], [0.4, -0.02, 0.14], [0.4, -0.02, -0.14], [0.3, 0.01, -0.12]], 0.008, 5);
  const bm = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const lamps = new THREE.Group();
  const lampAt = (x, z, r) => { const m = add(lamps, gDisc(12), bm, false); m.scale.set(r, r, 1); m.rotation.x = PI / 2; m.position.set(x, -0.0195, z); };
  lampAt(0.0, 0.0, 0.07);
  for (let i = 0; i < 6; i++) lampAt(Math.cos(i * PI / 3) * 0.21, Math.sin(i * PI / 3) * 0.21, 0.075);
  const bulbs = pack(lamps, 'bulbs');
  head.add(bulbs);
  const cm = glowMat(0xe8fff4, 0.2, true, true);
  const cone = new THREE.Mesh(gCross(), cm);
  const ch = yh - 0.75;
  cone.scale.set(1.5, ch, 1.5); cone.position.set(0, yh - 0.03 - ch / 2, 0); cone.renderOrder = 3;
  dyn(cone, 'cone'); cone.userData.glow = true;
  raw.add(cone);
  const hm = glowMat(0xe8fff4, 0.5, true);
  const halo = glow(head, hm, 1.3, 1.3, 0, -0.03, 0, PI / 2, 0, 0);
  const tint = new THREE.Color(num(o.color, 0xf2fff6));
  let level = 1;
  const api = {
    setLevel(v) {
      level = Math.max(0, num(v, 0));
      bm.color.copy(tint).multiplyScalar(0.05 + 1.6 * level);
      cm.opacity = 0.2 * Math.min(1.4, level); hm.opacity = 0.5 * Math.min(1.4, level);
      cone.visible = halo.visible = level > 0.01;
    },
    setOn(v) { api.setLevel(v ? 1 : 0); },
    get on() { return level > 0.01; },
    get level() { return level; },
    head,
  };
  api.setLevel(o.on === false ? 0 : num(o.level, 1));
  return finish('surgical_light', raw, null, { api });
}

function buildInstrumentTray(o) {
  const raw = new THREE.Group();
  const stand = o.stand !== false, ty = stand ? 0.95 : 0;
  if (stand) {
    // Mayo stand: U foot, offset post, the arm under the tray
    for (const sx of [-1, 1]) { bx(raw, 'chrome', 0.03, 0.025, 0.5, sx * 0.2, 0.05, 0); cyr(raw, 'rubber', 0.025, 0.02, sx * 0.2, 0.025, -0.22, 0, 0, PI / 2, 8); cyr(raw, 'rubber', 0.025, 0.02, sx * 0.2, 0.025, 0.22, 0, 0, PI / 2, 8); }
    bx(raw, 'chrome', 0.43, 0.025, 0.03, 0, 0.05, 0.235);
    pipe(raw, 'chrome', [[0.2, 0.06, 0.235], [0.2, ty - 0.03, 0.235], [0.2, ty - 0.03, 0.0], [0, ty - 0.03, 0]], 0.014, 7);
    cy(raw, 'steel', 0.022, 0.06, 0.2, 0.5, 0.235, 8);
  }
  const g = new THREE.Group();
  g.position.y = ty;
  raw.add(g);
  bx(g, 'metal_brushed', 0.5, 0.012, 0.34, 0, 0.006, 0);
  for (const sx of [-1, 1]) bx(g, 'metal_brushed', 0.01, 0.028, 0.34, sx * 0.245, 0.014, 0);
  for (const sz of [-1, 1]) bx(g, 'metal_brushed', 0.5, 0.028, 0.01, 0, 0.014, sz * 0.165);
  const y = 0.013;
  bx(g, C.green, 0.3, 0.004, 0.27, -0.07, y + 0.002, 0, 0, 0.04, 0);
  // bone saw
  bx(g, 'chrome', 0.21, 0.002, 0.05, -0.1, y + 0.008, 0.06, 0, 0.12, 0);
  bx(g, 'steel', 0.21, 0.006, 0.008, -0.1, y + 0.009, 0.086, 0, 0.12, 0);
  bx(g, 'black', 0.1, 0.02, 0.032, 0.052, y + 0.014, 0.04, 0, 0.12, 0);
  // scalpels, forceps, scissors
  for (let i = 0; i < 2; i++) {
    rod(g, 'chrome', -0.19 + i * 0.03, y + 0.008, -0.11, -0.08 + i * 0.03, y + 0.008, -0.1, 0.004, 4);
    bx(g, 'steel', 0.035, 0.001, 0.012, -0.06 + i * 0.03, y + 0.008, -0.099, 0, 0.1, 0);
  }
  rod(g, 'chrome', -0.2, y + 0.008, -0.04, -0.05, y + 0.008, -0.03, 0.0035, 4);
  rod(g, 'chrome', -0.2, y + 0.008, -0.03, -0.05, y + 0.008, -0.035, 0.0035, 4);
  rod(g, 'chrome', 0.0, y + 0.008, -0.07, 0.11, y + 0.008, -0.02, 0.0035, 4);
  rod(g, 'chrome', 0.0, y + 0.008, -0.03, 0.11, y + 0.008, -0.06, 0.0035, 4);
  for (const s of [-1, 1]) ring(g, 'chrome', 0.014, 0.003, 0.125, y + 0.008, -0.04 + s * 0.022, PI / 2, 0, 0, 4, 8);
  // kidney dish with a syringe in it, gauze
  const dish = pf(g, 'chrome', 0.17, 0.035, 0.1, 0.15, y + 0.016, 0.1, 0, -0.3, 0, 0.6);
  dish.castShadow = false;
  bx(g, 'black', 0.12, 0.002, 0.06, 0.15, y + 0.034, 0.1, 0, -0.3, 0);
  rod(g, 'white', 0.1, y + 0.038, 0.12, 0.2, y + 0.04, 0.085, 0.006, 5);
  bb(g, 'white', 0.07, 0.02, 0.07, 0.17, y, -0.1, 0, 0.3, 0);
  if (o.bloody) {
    const b = decal('blood_smear', 0.3, 0.26);
    b.position.set(-0.06, y + 0.0055, 0.03); b.rotation.set(-PI / 2, 0, 1.1); g.add(b);
  }
  return finish('instrument_tray', raw, stand ? col(0.52, 0.52, 1.0) : null, { top: ty + 0.013 });
}

function buildDrain(o) {
  const raw = new THREE.Group();
  const s = num(o.size, 0.3);
  if (o.stain !== false) { const g = decal('grime', s * 4, s * 4); g.rotation.x = -PI / 2; g.position.y = 0.003; raw.add(g); }
  if (o.bloody) {
    const b = decal('blood_drag', 0.3, 1.2); b.rotation.set(-PI / 2, 0, 0.5); b.position.set(0.27, 0.0045, 0.5); raw.add(b);
    const p = decal('blood_pool', 0.7, 0.7); p.rotation.x = -PI / 2; p.position.set(0.02, 0.005, 0.04); raw.add(p);
  }
  bx(raw, 'steel', s + 0.03, 0.008, s + 0.03, 0, 0.005, 0).castShadow = false;
  bx(raw, 'black', s - 0.03, 0.009, s - 0.03, 0, 0.0052, 0).castShadow = false;
  const n = Math.max(3, Math.round(s / 0.055));
  for (let i = 0; i < n; i++) bx(raw, 'steel', s - 0.03, 0.011, 0.016, 0, 0.0055, lerp(-s / 2 + 0.04, s / 2 - 0.04, i / (n - 1))).castShadow = false;
  return finish('drain', raw, null);
}

function buildOxygenTank(o) {
  const raw = new THREE.Group();
  // sack-truck stand
  for (const sx of [-1, 1]) { ring(raw, 'rubber', 0.065, 0.02, sx * 0.14, 0.085, 0.1, 0, PI / 2, 0, 5, 10); cyr(raw, 'steel', 0.03, 0.03, sx * 0.14, 0.085, 0.1, 0, 0, PI / 2, 6); }
  bx(raw, 'steel', 0.24, 0.012, 0.2, 0, 0.03, -0.03);
  bx(raw, 'steel', 0.03, 0.03, 0.03, 0, 0.015, -0.11);
  pipe(raw, 'steel', [[-0.1, 0.03, 0.09], [-0.1, 1.12, 0.12], [0.1, 1.12, 0.12], [0.1, 0.03, 0.09]], 0.012, 6);
  rod(raw, 'steel', -0.1, 0.55, 0.105, 0.1, 0.55, 0.105, 0.01, 5);
  rod(raw, 'black', -0.06, 1.12, 0.12, 0.06, 1.12, 0.12, 0.017, 6);
  // cylinder: black body, white shoulder, brass valve, regulator
  cy(raw, 'black', 0.088, 0.88, 0, 0.04, -0.01, 12);
  cy(raw, 'white', 0.088, 0.1, 0, 0.92, -0.01, 12, 0.55);
  cy(raw, 'white', 0.048, 0.03, 0, 1.02, -0.01, 10, 0.6);
  cy(raw, 'brass', 0.022, 0.07, 0, 1.04, -0.01, 8);
  bx(raw, 'brass', 0.09, 0.03, 0.03, 0.03, 1.1, -0.01);
  cyr(raw, 'white', 0.032, 0.014, 0.075, 1.1, -0.03, PI / 2, 0, 0, 10);
  cyr(raw, 'steel', 0.035, 0.008, 0.075, 1.1, -0.023, PI / 2, 0, 0, 10);
  cy(raw, clearMat('o2tube', 0x9fc4a8, 0.6), 0.012, 0.07, -0.03, 1.115, -0.01, 6);
  pipe(raw, 'black', [[-0.092, 0.6, -0.04], [0, 0.6, -0.1], [0.092, 0.6, -0.04]], 0.004, 4);
  // tubing and mask looped over the handle
  const tm = clearMat('o2tube', 0x9fc4a8, 0.6);
  ring(raw, tm, 0.07, 0.005, 0.11, 0.98, 0.13, 0, PI / 2, 0, 4, 10);
  pipe(raw, tm, [[0.075, 1.085, -0.045], [0.13, 1.0, 0.03], [0.11, 1.05, 0.13]], 0.004, 4);
  pf(raw, tm, 0.07, 0.09, 0.05, 0.12, 0.87, 0.14, 0.2, 0, 0, 0.7);
  return finish('oxygen_tank', raw, col(0.36, 0.38, 1.2));
}

/* ================================================================= storage */

function buildCrate(o) {
  const raw = new THREE.Group();
  const w = 0.6, d = 0.42, h = 0.4, m = 'wood_desk';
  bx(raw, 'black', w - 0.05, h - 0.06, d - 0.05, 0, h / 2, 0);
  bx(raw, m, w, 0.02, d, 0, 0.01, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) bb(raw, m, 0.035, h, 0.035, sx * (w / 2 - 0.018), 0, sz * (d / 2 - 0.018));
  for (let i = 0; i < 3; i++) {
    const y = 0.07 + i * 0.13;
    for (const sz of [-1, 1]) bx(raw, m, w, 0.1, 0.014, 0, y + (sz > 0 ? 0.004 : 0), sz * (d / 2 - 0.005), 0, 0, (i - 1) * 0.004 * sz);
    for (const sx of [-1, 1]) bx(raw, m, 0.014, 0.1, d, sx * (w / 2 - 0.005), y, 0);
  }
  // lid: two boards on, one leaning off
  bx(raw, m, w, 0.014, 0.13, 0, h + 0.007, -0.14);
  bx(raw, m, w, 0.014, 0.13, 0, h + 0.007, 0.0, 0, 0.03, 0);
  bx(raw, m, w, 0.014, 0.13, 0.03, h * 0.5, d / 2 + 0.06, 1.15, 0.05, 0);
  const st = litCached('stencil:' + (o.text ?? 'MEDICAL SUPPLIES'), () => makeTextTexture(o.text ?? 'MEDICAL SUPPLIES', { style: 'transparent', w: 256, h: 64, color: '#16140f' }), 0.95,
    { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  qd(raw, st, 0.4, 0.1, 0, 0.2, -d / 2 - 0.004, 0, PI, 0.02);
  return finish('crate', raw, col(0.62, 0.46, 0.42));
}

function cardBox(p, w, h, d, x, y, z, ry, open, rng) {
  const g = new THREE.Group();
  bb(g, 'cardboard', w, h, d, 0, 0, 0);
  const tape = 0xa89468;
  if (!open) {
    bx(g, tape, w + 0.004, 0.002, 0.05, 0, h + 0.001, 0);
    for (const sx of [-1, 1]) bx(g, tape, 0.002, 0.08, 0.05, sx * (w / 2 + 0.001), h - 0.04, 0);
  } else {
    bx(g, 'black', w - 0.02, 0.002, d - 0.02, 0, h - 0.01, 0);
    for (const sz of [-1, 1]) bx(g, 'cardboard', w, 0.004, d * 0.48, 0, h + d * 0.2, sz * (d / 2 + d * 0.11), sz * -1.05, 0, 0);
    for (const sx of [-1, 1]) bx(g, 'cardboard', w * 0.3, 0.004, d, sx * (w / 2 + w * 0.1), h + w * 0.07, 0, 0, 0, sx * 0.75);
  }
  if (rng() < 0.7) qd(g, 'white', 0.1, 0.06, (rng() - 0.5) * w * 0.4, h * 0.6, -d / 2 - 0.001, 0, PI, 0);
  g.position.set(x, y, z); g.rotation.y = ry;
  p.add(g);
}

function buildBoxes(o) {
  const raw = new THREE.Group();
  const rng = makeRng(o.seed ?? 4);
  cardBox(raw, 0.5, 0.36, 0.4, -0.18, 0, 0, 0.06, false, rng);
  cardBox(raw, 0.42, 0.3, 0.34, -0.2, 0.36, 0.02, -0.14, o.open !== false, rng);
  cardBox(raw, 0.36, 0.28, 0.3, 0.28, 0, 0.06, 0.3, false, rng);
  cardBox(raw, 0.3, 0.2, 0.26, 0.27, 0.28, 0.05, 0.02, false, rng);
  if (o.tall) cardBox(raw, 0.34, 0.26, 0.3, -0.19, 0.66, 0.0, 0.2, false, rng);
  return finish('boxes', raw, col(0.96, 0.56, 0.7));
}

function buildFileBox(o) {
  const raw = new THREE.Group();
  const lidC = 0x8f7448;
  bb(raw, 'cardboard', 0.39, 0.26, 0.31, 0, 0, 0);
  for (const sz of [-1, 1]) bx(raw, 'black', 0.09, 0.028, 0.004, 0, 0.19, sz * 0.156);
  const label = litCached('filelabel:' + (o.label ?? 'RECORDS\n1987 – 91'), () => makeTextTexture(o.label ?? 'RECORDS\n1987 – 91', { style: 'plate', w: 128, h: 64, bg: '#d8d4c0', grime: 0.5 }), 0.9);
  qd(raw, label, 0.17, 0.085, 0, 0.09, -0.1565, 0, PI, 0);
  if (o.open) {
    bx(raw, lidC, 0.41, 0.07, 0.33, 0.33, 0.1, 0.02, 0, 0.1, 1.2);
    bx(raw, 'black', 0.36, 0.002, 0.28, 0, 0.255, 0);
    for (let i = 0; i < 6; i++) bx(raw, i % 3 === 1 ? 0x9f8d5c : C.manila, 0.34, 0.23, 0.012, 0, 0.165 + (i % 2) * 0.015, -0.11 + i * 0.042, 0.06, 0, 0);
  } else {
    bb(raw, lidC, 0.41, 0.07, 0.33, 0, 0.2, 0);
  }
  return finish('file_box', raw, null, { top: 0.27 });
}

/* ============================================================== small things */

function buildBloodTrail(o) {
  const raw = new THREE.Group();
  const L = clamp(num(o.length, 3), 0.5, 30), w = num(o.w, 0.6), rng = makeRng(o.seed ?? 66);
  const n = Math.max(1, Math.round(L / 1.1)), seg = L / n;
  let x = 0, z = 0, yaw = 0, y = 0.006;
  if (o.pool !== false) { const p = decal('blood_pool', 0.95, 0.95); p.rotation.set(-PI / 2, 0, rng() * TAU); p.position.set(0, y, 0.1); raw.add(p); y += 0.0006; }
  for (let i = 0; i < n; i++) {
    yaw += (rng() - 0.5) * 0.28;
    const nx = x + Math.sin(yaw) * seg, nz = z - Math.cos(yaw) * seg;
    const d = decal('blood_drag', w * (0.85 + rng() * 0.3), seg * 1.18);
    d.rotation.set(-PI / 2, 0, 0); d.rotateZ(-yaw);
    d.position.set((x + nx) / 2, y, (z + nz) / 2);
    raw.add(d);
    y += 0.0006;
    // a second pass, reversed and a little off line, so the mark is not a neat repeating stripe
    const d2 = decal('blood_drag', w * (0.6 + rng() * 0.3), seg * 1.3);
    d2.rotation.set(-PI / 2, 0, 0); d2.rotateZ(PI - yaw + (rng() - 0.5) * 0.12);
    d2.position.set((x + nx) / 2 + (rng() - 0.5) * w * 0.3, y, (z + nz) / 2);
    raw.add(d2);
    y += 0.0006;
    if (o.prints && i % 2 === 0) {
      const h = decal('handprint', 0.22, 0.22);
      h.rotation.set(-PI / 2, 0, 0); h.rotateZ(-yaw + (rng() - 0.5));
      h.position.set((x + nx) / 2 + (rng() < 0.5 ? -1 : 1) * (w * 0.5 + 0.12), y, (z + nz) / 2);
      raw.add(h);
    }
    x = nx; z = nz;
  }
  if (o.smear !== false) { const s = decal('blood_smear', 0.6, 0.6); s.rotation.set(-PI / 2, 0, 0); s.rotateZ(-yaw); s.position.set(x, y, z - 0.1); raw.add(s); }
  return finish('blood_trail', raw, null, { end: { x, z } });
}

function noteMat(title, style, lines) {
  const key = 'note:' + style + ':' + title + ':' + (lines ? hashStr(JSON.stringify(lines)) : '');
  return litCached(key, () => {
    const body = lines || ['~~~~~ ~~~ ~~~~~~~ ~~', '~~~ ~~~~~~ ~~ ~~~~', '~~~~~~ ~~~ ~~~~~~~~', '~~ ~~~~~ ~~~~', '', '~~~~ ~~~~~~~ ~~ ~~~', '~~~~~~~ ~~~ ~~~~'];
    const all = (title ? [{ text: String(title), size: 0.075, bold: true }, { rule: true }] : []).concat(body);
    return makeTextTexture(all, { style, w: 128, h: 181, grime: 0.45, seed: hashStr(title || 'n') % 97 });
  }, 0.9);
}

function buildNote(o) {
  const raw = new THREE.Group();
  const style = ['paper', 'memo', 'chart', 'note'].includes(o.style) ? o.style : 'paper';
  const m = noteMat(o.title ?? '', style, o.lines), w = style === 'note' ? 0.1 : 0.21, h = style === 'note' ? 0.1 : 0.297;
  if (o.wall) {
    const yc = num(o.y, 1.5);
    qd(raw, m, w, h, 0, yc, -0.003, 0, PI, (hashStr(o.title ?? 'n') % 9 - 4) * 0.01);
    bx(raw, C.red, 0.012, 0.012, 0.008, 0, yc + h / 2 - 0.02, -0.006);
  } else {
    const rz = (hashStr(o.title ?? 'n') % 13 - 6) * 0.03;
    const q = qd(raw, m, w, h, 0, 0.003, 0, -PI / 2, 0, 0);
    q.rotation.set(-PI / 2, 0, PI + rz);
  }
  return finish('note', raw, null);
}

function buildClipboard(o) {
  const raw = new THREE.Group();
  const paper = o.title || o.lines ? noteMat(o.title ?? '', 'chart', o.lines) : null;
  if (o.hang) clipboardAt(raw, 0, 0, -0.004, 0, 0, 0.02, paper);
  else {
    clipboardAt(raw, 0, 0.007, -0.165, PI / 2, 0, 0, paper);
    rod(raw, C.blue, 0.13, 0.008, -0.1, 0.15, 0.008, 0.03, 0.005, 5);
  }
  return finish('clipboard', raw, null);
}

function buildKeys(o) {
  const raw = new THREE.Group();
  const g = new THREE.Group();
  ring(g, 'chrome', 0.018, 0.002, 0, 0.003, 0, PI / 2, 0, 0, 4, 12);
  const n = clamp(num(o.count, 3) | 0, 1, 6);
  for (let i = 0; i < n; i++) {
    const a = -0.9 + i * (1.6 / Math.max(1, n - 1)) + 0.3, k = new THREE.Group(), m = i % 2 ? 'brass' : 'steel';
    cy(k, m, 0.011, 0.0025, 0, 0, -0.012, 8);
    bx(k, m, 0.007, 0.0025, 0.036, 0, 0.0013, -0.04);
    bx(k, m, 0.004, 0.0025, 0.01, 0.005, 0.0013, -0.046);
    k.position.set(Math.sin(a) * 0.016, 0.002 + i * 0.0026, -Math.cos(a) * 0.016); k.rotation.y = -a;
    g.add(k);
  }
  // numbered plastic fob
  bx(g, o.color ?? C.red, 0.024, 0.005, 0.05, 0.012, 0.0045, 0.045, 0, -0.35, 0);
  bx(g, 'white', 0.016, 0.001, 0.022, 0.014, 0.0076, 0.05, 0, -0.35, 0);
  const s = num(o.scale, 1.3);
  g.scale.setScalar(s);
  raw.add(g);
  return finish('keys', raw, null);
}

function keycardMat() {
  return litCached('keycard', () => canvasTex('keycard', 64, 40, (ctx, w, h) => {
    ctx.fillStyle = '#d9d7c8'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#2f5d8a'; ctx.fillRect(0, 0, w, 10);
    ctx.fillStyle = '#7d8a86'; ctx.fillRect(5, 14, 16, 20);
    ctx.fillStyle = '#56615e'; ctx.beginPath(); ctx.arc(13, 21, 4, 0, TAU); ctx.fill(); ctx.fillRect(8, 26, 10, 8);
    ctx.fillStyle = '#30343a'; ctx.fillRect(26, 16, 30, 3); ctx.fillRect(26, 23, 22, 2); ctx.fillRect(26, 29, 26, 2);
    ctx.fillStyle = '#e8e8dc'; ctx.font = '700 7px Arial, sans-serif'; ctx.fillText('HOLLOWMERE', 4, 8);
  }), 0.5);
}

function buildKeycard(o) {
  const raw = new THREE.Group();
  const g = new THREE.Group();
  bx(g, 'white', 0.086, 0.002, 0.054, 0, 0.001, 0);
  const q = qd(g, keycardMat(), 0.086, 0.054, 0, 0.0022, 0, -PI / 2, 0, 0);
  q.rotation.set(-PI / 2, 0, PI);
  if (o.lanyard !== false) {
    bx(g, 'chrome', 0.012, 0.004, 0.018, 0, 0.002, 0.034);
    const pts = [];
    for (let i = 0; i <= 14; i++) { const t = i / 14 * TAU; pts.push([0.085 * Math.sin(t) * (1 + 0.25 * Math.sin(t * 2 + 0.6)) + 0.085 * 0, 0.003 + i * 0.0002, 0.04 + 0.075 * (1 - Math.cos(t)) * (1 + 0.2 * Math.sin(t * 3))]); }
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], len = Math.hypot(b[0] - a[0], b[2] - a[2]);
      bx(g, o.color ?? C.teal, 0.012, 0.0015, len + 0.006, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, 0, Math.atan2(b[0] - a[0], b[2] - a[2]), 0);
    }
  }
  g.scale.setScalar(num(o.scale, 1.25)); g.rotation.y = num(o.turn, 0.25);
  raw.add(g);
  return finish('keycard', raw, null);
}

function buildPillCup(o) {
  const raw = new THREE.Group();
  const root = new THREE.Group(), g = new THREE.Group();
  root.scale.setScalar(num(o.scale, 1.2));
  raw.add(root); root.add(g);
  const cup = add(g, gCyl(10, 1.4, true), 'paper'); cup.scale.set(0.018, 0.04, 0.018); cup.position.y = 0.02;
  cy(g, 'paper', 0.018, 0.002, 0, 0, 0, 10);
  const n = clamp(num(o.pills, 3) | 0, 0, 6), cols = ['white', C.blue, C.red, C.yellow, 'white', C.pink];
  for (let i = 0; i < n; i++) {
    const a = i * 2.4, r = i ? 0.008 : 0;
    if (o.spilled) sp(root, cols[i], 0.006, 0.0035, 0.006, 0.05 + Math.cos(a) * 0.03 + i * 0.012, 0.0035, Math.sin(a) * 0.035, 6, 4);
    else sp(g, cols[i], 0.006, 0.0035, 0.006, Math.cos(a) * r, 0.006 + i * 0.003, Math.sin(a) * r, 6, 4);
  }
  if (o.spilled) { g.rotation.z = -PI / 2 + 0.25; g.position.set(0, 0.02, 0); }
  return finish('pill_cup', raw, null);
}

function buildFlowers(o) {
  const raw = new THREE.Group();
  const rng = makeRng(o.seed ?? 15);
  const vase = clearMat('vase', 0x8fb0a8, 0.5);
  cy(raw, vase, 0.036, 0.17, 0, 0, 0, 10, 0.85);
  const heads = [leafMat(0x7d5560), leafMat(0x94844a)], stem = 0x3f4424, lm = leafMat(C.leafDead);
  cy(raw, stem, 0.03, 0.06, 0, 0.004, 0, 8, 0.95);
  const n = 5;
  for (let i = 0; i < n; i++) {
    const a = i / n * TAU + rng(), ca = Math.cos(a), sa = Math.sin(a), up = 0.3 + rng() * 0.1, out = 0.05 + rng() * 0.05, droop = 0.05 + rng() * 0.11;
    const tip = [ca * (out + 0.07), up - droop, sa * (out + 0.07)];
    pipe(raw, stem, [[ca * 0.01, 0.05, sa * 0.01], [ca * 0.025, 0.2, sa * 0.025], [ca * out, up, sa * out], tip], 0.003, 4);
    const hd = sp(raw, heads[i % heads.length], 0.024, 0.017, 0.024, tip[0] + ca * 0.01, tip[1] - 0.012, tip[2] + sa * 0.01, 7, 5);
    hd.rotation.set(sa * 1.1, 0, -ca * 1.1);
    leafAt(raw, lm, 1.6, 0.09, 0.03, ca * 0.03, 0.2 + rng() * 0.06, sa * 0.03, -a, 0.2);
  }
  for (let i = 0; i < 6; i++) {
    const a = rng() * TAU, r = 0.06 + rng() * 0.1;
    const p = qd(raw, heads[i % heads.length], 0.018, 0.022, Math.cos(a) * r, 0.002 + i * 0.0004, Math.sin(a) * r, 0, 0, 0);
    p.rotation.set(-PI / 2, 0, rng() * TAU);
  }
  return finish('flowers', raw, null);
}

function buildTeddy(o) {
  const raw = new THREE.Group();
  const g = new THREE.Group(), fur = o.color ?? C.fur, lt = C.furLt;
  sp(g, fur, 0.085, 0.095, 0.075, 0, 0.1, 0, 10, 7);
  sp(g, lt, 0.05, 0.06, 0.02, 0, 0.1, -0.062, 8, 6);
  sp(g, fur, 0.068, 0.064, 0.064, 0, 0.235, -0.008, 10, 7);
  for (const sx of [-1, 1]) {
    sp(g, fur, 0.026, 0.026, 0.012, sx * 0.054, 0.292, 0, 8, 5);
    sp(g, lt, 0.015, 0.015, 0.006, sx * 0.054, 0.292, -0.009, 6, 4);
    const arm = sp(g, fur, 0.03, 0.062, 0.03, sx * 0.092, 0.125, -0.022, 8, 6); arm.rotation.set(0.5, 0, sx * 0.5);
    const leg = sp(g, fur, 0.036, 0.036, 0.068, sx * 0.058, 0.036, -0.082, 8, 6); leg.rotation.y = -sx * 0.25;
    sp(g, lt, 0.024, 0.024, 0.008, sx * 0.075, 0.038, -0.146, 6, 4);
  }
  sp(g, lt, 0.03, 0.025, 0.026, 0, 0.222, -0.062, 8, 6);
  sp(g, 'black', 0.009, 0.007, 0.006, 0, 0.232, -0.086, 6, 4);
  sp(g, 'black', 0.008, 0.008, 0.005, -0.026, 0.252, -0.061, 6, 4);       // one eye left
  bx(g, 0x2a2018, 0.012, 0.002, 0.002, 0.026, 0.252, -0.063, 0, 0, 0.7); // and two threads where the other was
  bx(g, 0x2a2018, 0.012, 0.002, 0.002, 0.026, 0.252, -0.063, 0, 0, -0.7);
  cy(g, C.red, 0.047, 0.014, 0, 0.176, -0.004, 10);
  bx(g, C.red, 0.03, 0.05, 0.004, 0.02, 0.15, -0.05, 0, 0, 0.3);
  if (o.fallen) { g.rotation.set(0.25, 0.4, PI / 2 - 0.1); g.position.set(-0.08, 0.082, 0); }
  g.rotation.y += num(o.turn, 0);
  raw.add(g);
  return finish('teddy', raw, null);
}

function buildShoe(o) {
  const raw = new THREE.Group();
  // one white ward shoe, toe toward −Z
  const g = new THREE.Group(), upper = o.color ?? 0xbdbbad, sole = 0x23201c;
  pf(g, sole, 0.094, 0.02, 0.275, 0, 0.01, 0, 0, 0, 0, 0.5, 8, 4);
  bx(g, sole, 0.07, 0.014, 0.07, 0, 0.007, 0.09);
  pf(g, upper, 0.09, 0.05, 0.17, 0, 0.04, -0.05, 0.1, 0, 0, 0.6, 8, 5);
  pf(g, upper, 0.088, 0.075, 0.15, 0, 0.055, 0.06, 0, 0, 0, 0.5, 8, 5);
  pf(g, sole, 0.062, 0.03, 0.105, 0, 0.083, 0.062, 0, 0, 0, 0.6, 8, 4);
  bx(g, upper, 0.04, 0.006, 0.075, 0, 0.072, -0.02, -0.45, 0, 0);
  for (let i = 0; i < 3; i++) bx(g, 'white', 0.052, 0.004, 0.007, 0, 0.066 - i * 0.008, -0.022 - i * 0.02, -0.45, 0, 0);
  if (o.side) { g.rotation.set(0, num(o.turn, 0.4), 1.4); g.position.y = 0.046; } else g.rotation.y = num(o.turn, 0.5);
  raw.add(g);
  return finish('shoe', raw, null);
}

function buildRestraints(o) {
  const raw = new THREE.Group();
  const top = num(o.top, 0.6), w = num(o.w, 0.9), hw = w / 2, lea = C.leather, fleece = 0xb0a68c;
  const strap = (z, buckled) => {
    bx(raw, lea, w + 0.012, 0.005, 0.05, 0, top + 0.0045, z);
    for (const sx of [-1, 1]) bx(raw, lea, 0.005, 0.2, 0.05, sx * (hw + 0.007), top - 0.095, z);
    if (buckled) { bx(raw, 'chrome', 0.04, 0.008, 0.06, 0.06, top + 0.01, z); }
  };
  const cuff = (x, z, open) => {
    const c = ring(raw, lea, 0.042, 0.014, x, top + 0.04, z, 0, 0, 0, 5, 10);
    c.scale.set(0.042, open ? 0.03 : 0.04, 0.03);
    const f = ring(raw, fleece, 0.036, 0.012, x, top + 0.04, z, 0, 0, 0, 4, 10);
    f.scale.set(0.036, open ? 0.025 : 0.034, 0.034);
    bx(raw, 'chrome', 0.022, 0.006, 0.03, x, top + 0.078 - (open ? 0.012 : 0), z);
  };
  // chest strap thrown open, wrist cuffs on short tethers, an ankle strap with its cuffs
  bx(raw, lea, w * 0.55, 0.005, 0.06, -hw * 0.45, top + 0.0045, 0.3);
  bx(raw, lea, 0.005, 0.2, 0.06, -(hw + 0.007), top - 0.095, 0.3);
  bx(raw, lea, 0.3, 0.005, 0.06, hw + 0.03, top - 0.12, 0.3, 0, 0, -1.35);
  bx(raw, 'chrome', 0.05, 0.008, 0.07, hw + 0.062, top - 0.27, 0.3, 0, 0, -1.35);
  for (const sx of [-1, 1]) {
    cuff(sx * (hw - 0.1), 0.02, sx > 0);
    bx(raw, lea, 0.12, 0.004, 0.03, sx * (hw - 0.03), top + 0.004, 0.02);
    bx(raw, lea, 0.004, 0.18, 0.03, sx * (hw + 0.006), top - 0.085, 0.02);
    cuff(sx * 0.14, -0.74, false);
  }
  strap(-0.74, true);
  return finish('restraints', raw, null);
}

/* ================================================================ registry */

const BUILDERS = {
  bed: (o) => buildBed(o, 'bed'), bed_empty: (o) => buildBed(o, 'bed_empty'), gurney: buildGurney, wheelchair: buildWheelchair,
  iv_stand: buildIvStand, monitor: buildMonitor, curtain: buildCurtain, curtain_u: buildCurtainU, bedside: buildBedside,
  overbed_table: buildOverbedTable, desk: buildDesk, desk_office: buildDeskOffice, computer: buildComputer, phone: buildPhone,
  chair: buildChair, chair_row: buildChairRow, sofa: buildSofa, cabinet_tall: buildCabinetTall, cabinet_low: buildCabinetLow,
  shelf: buildShelf, locker: buildLocker, lockers: buildLockers, med_cart: buildMedCart, laundry_cart: buildLaundryCart,
  mop_bucket: buildMopBucket, wet_sign: buildWetSign, trash_bin: buildTrashBin, sink: buildSink, toilet: buildToilet,
  vending: buildVending, water_cooler: buildWaterCooler, whiteboard: buildWhiteboard, noticeboard: buildNoticeboard,
  clock: buildClock, time_clock: buildTimeClock, exit_sign: buildExitSign, sign_hanging: buildSignHanging, door_plate: buildDoorPlate,
  poster: buildPoster, tv: buildTv, plant: buildPlant, body_bag: buildBodyBag, morgue_fridge: buildMorgueFridge,
  autopsy_table: buildAutopsyTable, surgical_light: buildSurgicalLight, instrument_tray: buildInstrumentTray, drain: buildDrain,
  oxygen_tank: buildOxygenTank, crate: buildCrate, boxes: buildBoxes, fire_extinguisher: buildFireExtinguisher,
  elevator_panel: buildElevatorPanel, radiator: buildRadiator, pipe_run: buildPipeRun, vent_grille: buildVentGrille,
  ceiling_light: buildCeilingLight, desk_lamp: buildDeskLamp, window_night: buildWindowNight, blood_trail: buildBloodTrail,
  note: buildNote, clipboard: buildClipboard, keys: buildKeys, keycard: buildKeycard, pill_cup: buildPillCup, file_box: buildFileBox,
  flowers: buildFlowers, teddy: buildTeddy, shoe: buildShoe, restraints: buildRestraints,
};

/** Every type makeProp() knows. */
export const PROP_TYPES = Object.keys(BUILDERS);

const F = (w, d, h, extra) => ({ place: 'floor', w, d, h, ...(extra || {}) });
const Wl = (w, h, y, d = 0.03) => ({ place: 'wall', w, d, h, y });
const Sf = (w, d, h) => ({ place: 'surface', w, d, h });
const Cl = (w, d, extra) => ({ place: 'ceiling', w, d, ...(extra || {}) });

/**
 * Placement notes for set dressing. place: 'floor' (origin on the floor, centred) | 'wall' (back on z = 0, hung at
 * its natural height: y = height of its centre above the origin) | 'ceiling' (built against opts.ceil / CEIL) |
 * 'surface' (origin at its own base: place it at the y of a table top). w / d / h are the default overall size;
 * top is the height of the surface you can put things on.
 */
export const PROP_INFO = {
  bed: F(1.02, 2.14, 1.0, { top: 0.6, axis: 'z', head: '+z' }), bed_empty: F(1.02, 2.14, 1.0, { top: 0.6, axis: 'z', head: '+z' }),
  gurney: F(0.72, 2.0, 1.0, { top: 0.86, axis: 'z', head: '+z' }), wheelchair: F(0.66, 1.0, 0.96, { top: 0.5 }),
  iv_stand: F(0.46, 0.46, 1.97), monitor: F(0.5, 0.5, 1.4), curtain: Cl(2.4, 0.1, { bottom: 0.3 }), curtain_u: Cl(2.3, 2.7, { bottom: 0.3, open: '+z' }),
  bedside: F(0.48, 0.46, 0.82, { top: 0.787 }), overbed_table: F(0.86, 0.44, 0.97, { top: 0.964 }),
  desk: F(2.0, 0.84, 1.12, { top: 0.735, ledge: 1.12 }), desk_office: F(1.42, 0.72, 0.75, { top: 0.74 }),
  computer: Sf(0.46, 0.62, 0.46), phone: Sf(0.22, 0.23, 0.12), chair: F(0.48, 0.52, 0.9, { top: 0.46 }), chair_row: F(1.72, 0.6, 0.88, { top: 0.46 }),
  sofa: F(1.54, 0.82, 0.8, { top: 0.42 }), cabinet_tall: F(0.9, 0.47, 1.9), cabinet_low: F(0.92, 0.54, 0.92, { top: 0.9 }),
  shelf: F(1.02, 0.47, 1.9), locker: F(0.45, 0.5, 1.8), lockers: F(1.8, 0.5, 1.8), med_cart: F(0.84, 0.52, 1.0, { top: 0.84 }),
  laundry_cart: F(0.96, 0.7, 1.02), mop_bucket: F(0.42, 0.58, 1.42), wet_sign: F(0.3, 0.3, 0.63), trash_bin: F(0.36, 0.38, 0.58),
  sink: F(0.56, 0.45, 1.92, { against: '+z' }), toilet: F(0.72, 0.72, 0.86, { against: '+z' }), vending: F(0.9, 0.82, 1.83), water_cooler: F(0.4, 0.36, 1.42),
  whiteboard: Wl(1.8, 1.2, 1.5), noticeboard: Wl(1.2, 0.9, 1.5), clock: Wl(0.33, 0.33, 2.2, 0.05), time_clock: Wl(0.9, 0.75, 1.4, 0.15),
  exit_sign: Wl(0.4, 0.21, 2.32, 0.08), sign_hanging: Cl(1.2, 0.03, { bottom: 2.2 }), door_plate: Wl(0.3, 0.094, 1.62, 0.007), poster: Wl(0.42, 0.594, 1.55, 0.004),
  tv: Wl(0.58, 0.5, 2.05, 0.55), plant: F(0.4, 0.4, 1.1), body_bag: F(0.7, 2.05, 1.12, { axis: 'z', head: '+z' }),
  morgue_fridge: F(2.5, 2.2, 1.84), autopsy_table: F(0.8, 2.3, 1.17, { top: 0.9, axis: 'z', head: '+z' }), surgical_light: Cl(1.0, 0.7, { bottom: 1.75 }),
  instrument_tray: F(0.52, 0.52, 1.0, { top: 0.963 }), drain: F(0.33, 0.33, 0.01), oxygen_tank: F(0.36, 0.38, 1.15), crate: F(0.62, 0.46, 0.42),
  boxes: F(0.96, 0.56, 0.7), fire_extinguisher: Wl(0.2, 1.2, 1.0, 0.18), elevator_panel: Wl(0.115, 0.25, 1.15, 0.02), radiator: Wl(1.0, 0.56, 0.44, 0.14),
  pipe_run: { place: 'wall', w: 4, d: 0.17, h: 0.3, get y() { return CEIL - 0.34; } }, vent_grille: Wl(0.5, 0.3, 2.35, 0.02), ceiling_light: Cl(1.2, 0.6),
  desk_lamp: Sf(0.2, 0.35, 0.45), window_night: Wl(1.4, 1.3, 1.6, 0.16), blood_trail: F(0.5, 3, 0.01, { runs: '-z' }),
  note: Sf(0.21, 0.297, 0.003), clipboard: Sf(0.235, 0.33, 0.02), keys: Sf(0.1, 0.14, 0.01), keycard: Sf(0.11, 0.07, 0.005), pill_cup: Sf(0.06, 0.06, 0.05),
  file_box: Sf(0.41, 0.33, 0.27), flowers: Sf(0.3, 0.3, 0.42), teddy: Sf(0.24, 0.22, 0.32), shoe: Sf(0.1, 0.27, 0.1), restraints: F(0.92, 1.2, 0.7),
};

function fallback(type) {
  const raw = new THREE.Group();
  bb(raw, C.grey, 0.3, 0.3, 0.3, 0, 0, 0);
  return finish(String(type), raw, null, { missing: true });
}

/**
 * Build a prop. Returns a THREE.Group whose userData is { type, collider, update?, api?, dynamic? } (see the header).
 * Unknown types warn once and return a small grey box; a builder that throws is logged and replaced the same way.
 */
export function makeProp(type, opts = {}) {
  const b = Object.prototype.hasOwnProperty.call(BUILDERS, type) ? BUILDERS[type] : null;
  if (!b) { warnOnce('type:' + type, 'unknown prop type "' + type + '"'); return fallback(type); }
  try {
    return b(opts && typeof opts === 'object' ? opts : {});
  } catch (err) {
    console.error('[props] failed to build "' + type + '"', err);
    return fallback(type);
  }
}

/** Advance a prop's animation if it has one (convenience for callers that hold the group). */
export function updateProp(group, dt, t) {
  const u = group && group.userData && group.userData.update;
  if (u) u(dt, t);
}

/** Free the private canvases, materials and unit geometries (tests, hot reload). */
export function disposeProps() {
  for (const v of own.values()) if (v && v.dispose) v.dispose();
  for (const g of geos.values()) g.dispose();
  own.clear(); geos.clear();
}
