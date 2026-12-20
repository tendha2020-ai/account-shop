// level.js — builds Larkspur Ward (and the basement) from leveldata.js: room shells, doors, light
// fixtures, props, colliders, the nav grid, anchors, zones and room culling.
//
//   buildLevel() → level        (also sets G.level, G.world, G.nav and adds everything to G.scene)
//   planWalls(), buildColliders(world), validateLevelData({ world, nav })   — pure data, run under node
//
// level.rooms      Map id → { id, name, x, z, w, d, cx, cz, kind, group, lights: fixture[], contains(x, z), visible }
// level.doors      Map id → door:
//     id, kind, data, a, b, axis, x, z, w, pos (Vector3 at handle height), group, leaf (Object3D), leaves,
//     amount (0..1), isOpen, moving, side (+1 swung into b, −1 into a), locked, exterior, glass, plateText, box
//     open(by = 'script', { slam, speed, side: 'a'|'b', instant, silent })   close(by, { slam, speed, instant })
//     toggle(by)   use(by = 'player')  — what the interact button does (hooks, lock, rattle, then toggle)
//     setLocked(bool)   setAjar(amount, { side, instant })   rattle(by)   prompt()
//     canPlayerOpen = null | (door) => true | false | 'text shown instead'
//     promptOverride = null | string | (door) => string         onPlayerUse = null | (door) => true if handled
//     mount(object, { side: 'a'|'b', x, y, off })   fix something to the leaf's face (it swings with the door)
//     interact  — the interactable handle (id 'door:' + id).   Emits 'door' { id, action, by }.
//   Prompts are "Open" / "Close" / "Locked." (design spec G12). open()/close() by script or actors ignore the
//   lock; only use() honours it. Exterior doors (b: null) never open further than a hand's width.
//   kind 'open' entries are doorless openings and are not in the map.
// level.props      Map id → THREE.Group   (PROPS entries with an id, 'reader_<doorId>', 'r9_sign', 'r9_lamp_box'
//                  when the dressing does not provide them, and spawned props)
// level.lights     Map id → fixture       (render.js fixtures, plus .id .kind .base)
// level.anchors    Map name → { pos: Vector3, yaw }         level.anchor(name)
// level.roomAt(x, z) → id | null      level.zoneContains(id, x, z)      level.lightAt(x, z) → 0..1
// level.setRoomLights / flickerRoom / blackout / setLight(id, on, { instant, flicker, broken })
// level.spawnProp(type, { id, room, x, z, rot, y, opts, wall, snap, door, side, dx }) / removeProp(idOrGroup)
// level.addDecal(name, { x, z, y, rot, w, h, wall: true | { yaw } | { nx, nz } }) / removeDecal(mesh)
// level.snapToWall(x, z, maxDist = 0.35, roomId?) → { x, z, yaw, nx, nz } | null   (nearest wall face, optionally only
//                  faces of that room; yaw turns a wall prop's front into the room)
// level.beds, level.lampFor(id), level.update(dt), level.validate(), level.stats(), level.visibleRooms(),
// level.cull { enabled, dist }
//
// PROPS / spawnProp entries: { id?, type, room, x, z, rot, y, opts } plus, optionally,
//     wall: true | snap: 'wall'   snap to the nearest wall face within 0.3 m and face the room (automatic for
//                                 types whose PROP_INFO / PROP2_INFO place is 'wall'; snap: false turns it off)
//     door: doorId, side, dx      hang it on that door's leaf instead (side 'a' | 'b', dx metres from the hinge)
//
// HOW IT IS PUT TOGETHER
//   * Walls are solid boxes on the room edge lines (0.2 m thick, gaps at doors and openings); exactly the same
//     boxes are the colliders, so what you see is what you bump into. Every visible face of a box is textured
//     for the room it faces and belongs to that room's batch, so hiding a room never opens a hole in its neighbour.
//   * Each room is one merged batch (one mesh per material): shell + door frames + signs + every static prop.
//     Plain paints and plastics that differ only in colour are folded into one vertex-coloured material.
//     Props with an `id` are baked into the batch too, but stay real objects: the moment anything moves, hides,
//     re-parents or removes one, it is taken out of the batch again (the room is re-merged once) and from then on
//     it is a free object. So `level.props.get(id)` always behaves like an unmerged prop, at no draw-call cost
//     until it is actually touched. Animated parts (userData.dynamic) and update() closures stay alive throughout.
//   * Doors: one mesh per leaf (slab + beads + ironmongery) plus one for glass; frames live in the room batches.
//     A closed door's collider is flush with the wall and tagged 'door'; an open leaf is a thin 'door' box that
//     is only solid when nobody stands in it and steps aside for actors. A door swings away from whoever opens
//     it, never into the player, re-opens rather than close on anybody, and never turns solid over the player.
//   * Culling: a room is drawn only if it is within `cull.dist` metres AND can be seen from the camera's room
//     through a chain of open doors / openings / glazed doors (2D portal wedges). The basement and level 4 never
//     show together.
//   * Fixtures: every LIGHTS entry is a render.js fixture. Panels are a plastic diffuser in the ceiling grid plus
//     one additive mesh per room (tube glow, ceiling halo, floor pool) whose vertex colours follow the fixture
//     level and intensity; lamps, the red IN USE lamp, caged bulbs and exit signs get small meshes and glow
//     sprites — unless the dressing already put a matching prop there, in which case the fixture drives its api.

import { THREE, G, events, clamp, clamp01, makeRng } from './core.js';
import { CEIL, WALL, ROOMS, DOORS, LIGHTS, PROPS, ANCHORS, ZONES, BEDS } from './leveldata.js';
import { createWorld } from './collide.js';
import { createNav } from './nav.js';
import { mat, tex, TEXTURE_NAMES, mergeStatic, decal, makeTextTexture } from './textures.js';
import { makeProp, PROP_TYPES, PROP_INFO } from './props.js';
import { lights as fixtureApi } from './render.js';
import { addInteractable } from './interact.js';
import { play, SOUND_NAMES } from './audio.js';

// props2.js is written in parallel and may be absent or broken: never let that stop the level.
let P2 = null;
try { P2 = await import('./props2.js'); } catch { P2 = null; }

/* ------------------------------------------------------------------ tuning */

const T = WALL;
const HT = WALL / 2;
const EPS = 1e-4;
/** Height of a door opening (leaf top). */
export const DOOR_H = 2.1;
const ARCH_H = 2.2;               // dropped header of a bay archway
const OPEN_ANGLE = 1.6;           // a fully open leaf (≈ 92°)
const CULL_DIST = 32;
const PANEL_L = 1.2, PANEL_W = 0.6;
const TRIM_COLOR = 0x1f2925;      // door frames, skirting, dado rail: old dark green gloss

const warned = new Set();
function warnOnce(key, msg) {
  if (warned.has(key)) return;
  warned.add(key);
  console.warn('[level] ' + msg);
}

const roomData = new Map(ROOMS.map((r) => [r.id, r]));

/* ================================================================== PLAN */
// Pure data → wall boxes, lintels and openings. No THREE, runs under node.

function describeOpening(d) {
  const axis = d.axis === 'z' ? 'z' : 'x';
  const c = axis === 'x' ? d.z : d.x;        // the wall line
  const p = axis === 'x' ? d.x : d.z;        // centre along the wall
  const w = d.w || 1;
  const ra = roomData.get(d.a) || null, rb = d.b ? roomData.get(d.b) || null : null;
  const perp = (r) => (axis === 'x' ? r.z + r.d / 2 : r.x + r.w / 2);
  let nb = 1;                                // +1: room b lies on the + side of the wall line
  if (rb) nb = perp(rb) > c ? 1 : -1; else if (ra) nb = perp(ra) > c ? -1 : 1;
  const span = (r) => (axis === 'x' ? [r.x, r.x + r.w] : [r.z, r.z + r.d]);
  let s0 = -Infinity, s1 = Infinity;         // the stretch of wall the two rooms share
  for (const r of [ra, rb]) if (r) { const [f, t] = span(r); s0 = Math.max(s0, f); s1 = Math.min(s1, t); }
  const a0 = p - w / 2, a1 = p + w / 2;
  const open = d.kind === 'open';
  const full = open && a0 <= s0 + 0.01 && a1 >= s1 - 0.01;
  const top = open ? (full ? CEIL : ARCH_H) : DOOR_H;
  return { door: d, id: d.id, axis, c, p, w, a0, a1, top, full, open, ra, rb, nb, s0, s1 };
}

function roomEdges(r) {
  return [
    { axis: 'x', c: r.z, f: r.x, t: r.x + r.w },
    { axis: 'x', c: r.z + r.d, f: r.x, t: r.x + r.w },
    { axis: 'z', c: r.x, f: r.z, t: r.z + r.d },
    { axis: 'z', c: r.x + r.w, f: r.z, t: r.z + r.d },
  ];
}

/**
 * The floor plan as solids: { ops (openings, one per DOORS entry), walls (full-height boxes), lintels }.
 * A wall box: { axis, c, s0, s1, minX, maxX, minZ, maxZ, jamb0, jamb1 (the opening at each end, or null) }.
 */
export function planWalls() {
  const ops = DOORS.map(describeOpening);
  const lines = new Map();
  const line = (axis, c) => {
    const k = axis + '|' + c.toFixed(3);
    let l = lines.get(k);
    if (!l) lines.set(k, (l = { axis, c, spans: [], ops: [] }));
    return l;
  };
  for (const r of ROOMS) for (const e of roomEdges(r)) line(e.axis, e.c).spans.push([e.f, e.t]);
  for (const o of ops) line(o.axis, o.c).ops.push(o);

  const walls = [], lintels = [];
  const box = (l, s0, s1, o0, o1) => {
    if (s1 - s0 < 0.02) return;
    walls.push(l.axis === 'x'
      ? { axis: 'x', c: l.c, s0, s1, minX: s0, maxX: s1, minZ: l.c - HT, maxZ: l.c + HT, jamb0: o0, jamb1: o1 }
      : { axis: 'z', c: l.c, s0, s1, minX: l.c - HT, maxX: l.c + HT, minZ: s0, maxZ: s1, jamb0: o0, jamb1: o1 });
  };
  for (const l of lines.values()) {
    // every room edge, pushed half a wall past its corners (unless an opening starts right at the corner)
    const iv = l.spans.map(([f, t]) => {
      const cut0 = l.ops.some((o) => o.a0 <= f + EPS && o.a1 > f + EPS);
      const cut1 = l.ops.some((o) => o.a1 >= t - EPS && o.a0 < t - EPS);
      return [cut0 ? f : f - HT, cut1 ? t : t + HT];
    }).sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const s of iv) {
      const m = merged[merged.length - 1];
      if (m && s[0] <= m[1] + EPS) m[1] = Math.max(m[1], s[1]); else merged.push([s[0], s[1]]);
    }
    const cuts = l.ops.slice().sort((a, b) => a.a0 - b.a0);
    for (const m of merged) {
      let cur = m[0], prev = null;
      for (const o of cuts) {
        if (o.a1 <= m[0] + EPS || o.a0 >= m[1] - EPS) continue;
        box(l, cur, Math.min(o.a0, m[1]), prev, o);
        if (o.a1 > cur) { cur = o.a1; prev = o; }
      }
      box(l, cur, m[1], prev, null);
    }
    for (const o of l.ops) {
      if (o.top >= CEIL - EPS) continue;
      lintels.push(l.axis === 'x'
        ? { axis: 'x', c: l.c, s0: o.a0, s1: o.a1, minX: o.a0, maxX: o.a1, minZ: l.c - HT, maxZ: l.c + HT, y0: o.top, op: o }
        : { axis: 'z', c: l.c, s0: o.a0, s1: o.a1, minX: l.c - HT, maxX: l.c + HT, minZ: o.a0, maxZ: o.a1, y0: o.top, op: o });
    }
  }
  return { ops, walls, lintels };
}

function doorHasGlass(d) { return d.glass === 'panel' || d.glass === 'window' || d.glass === 'porthole'; }

/**
 * Adds the level's static colliders to a collide.js world: walls, lintels and one flush 'door' box per door.
 * Returns { plan, doorBoxes: Map id → box }. (buildLevel uses this; node tests can call it directly.)
 */
export function buildColliders(world, plan = planWalls()) {
  for (const w of plan.walls) world.addBox({ minX: w.minX, maxX: w.maxX, minZ: w.minZ, maxZ: w.maxZ, minY: 0, maxY: CEIL, tag: 'wall' });
  for (const l of plan.lintels) world.addBox({ minX: l.minX, maxX: l.maxX, minZ: l.minZ, maxZ: l.maxZ, minY: l.y0, maxY: CEIL, tag: 'lintel' });
  const doorBoxes = new Map();
  for (const o of plan.ops) {
    if (o.open) continue;
    const b = o.axis === 'x'
      ? { minX: o.a0, maxX: o.a1, minZ: o.c - HT, maxZ: o.c + HT }
      : { minX: o.c - HT, maxX: o.c + HT, minZ: o.a0, maxZ: o.a1 };
    doorBoxes.set(o.id, world.addBox({ ...b, minY: 0, maxY: DOOR_H, tag: 'door', sight: !doorHasGlass(o.door), interactId: 'door:' + o.id }));
  }
  return { plan, doorBoxes };
}

/* ============================================================ VALIDATION */

function rectDist(r, x, z) {
  const dx = x < r.x ? r.x - x : x > r.x + r.w ? x - (r.x + r.w) : 0;
  const dz = z < r.z ? r.z - z : z > r.z + r.d ? z - (r.z + r.d) : 0;
  return Math.hypot(dx, dz);
}
function dataRoomAt(x, z) {
  for (const r of ROOMS) if (x >= r.x && x < r.x + r.w && z >= r.z && z < r.z + r.d) return r.id;
  return null;
}

/**
 * Checks leveldata on its own (no geometry needed): rooms do not overlap, every door lies on a wall shared by its
 * two rooms, every room can be reached from the spawn room, anchors and props lie inside rooms.
 * With a collide world (and optionally a nav) it also checks anchor clearance and paths between rooms.
 * Returns { errors: string[], warnings: string[] }.
 */
export function validateLevelData({ world = null, nav = null } = {}) {
  const errors = [], warnings = [];
  const ids = new Set();
  for (const r of ROOMS) { if (ids.has(r.id)) errors.push('duplicate room id ' + r.id); ids.add(r.id); if (!(r.w > 0 && r.d > 0)) errors.push('room ' + r.id + ' has no size'); }
  for (let i = 0; i < ROOMS.length; i++) {
    for (let j = i + 1; j < ROOMS.length; j++) {
      const a = ROOMS[i], b = ROOMS[j];
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), oz = Math.min(a.z + a.d, b.z + b.d) - Math.max(a.z, b.z);
      if (ox > EPS && oz > EPS) errors.push('rooms overlap: ' + a.id + ' / ' + b.id);
    }
  }
  const dids = new Set();
  const graph = new Map(ROOMS.map((r) => [r.id, new Set()]));
  for (const d of DOORS) {
    if (dids.has(d.id)) errors.push('duplicate door id ' + d.id);
    dids.add(d.id);
    const o = describeOpening(d);
    if (!o.ra) { errors.push('door ' + d.id + ': unknown room a "' + d.a + '"'); continue; }
    if (d.b && !o.rb) { errors.push('door ' + d.id + ': unknown room b "' + d.b + '"'); continue; }
    const onEdge = (r) => roomEdges(r).some((e) => e.axis === o.axis && Math.abs(e.c - o.c) < 1e-6 && o.a0 >= e.f - 1e-6 && o.a1 <= e.t + 1e-6);
    if (!onEdge(o.ra)) errors.push('door ' + d.id + ' is not on a wall of ' + d.a);
    if (o.rb && !onEdge(o.rb)) errors.push('door ' + d.id + ' is not on a wall of ' + d.b);
    if (!o.rb) {
      // an exterior door must not open into another room
      const px = o.axis === 'x' ? o.p : o.c + o.nb * 0.3, pz = o.axis === 'x' ? o.c + o.nb * 0.3 : o.p;
      if (dataRoomAt(px, pz)) errors.push('exterior door ' + d.id + ' opens into ' + dataRoomAt(px, pz));
    } else {
      graph.get(d.a).add(d.b); graph.get(d.b).add(d.a);
    }
  }
  // the lift cars are one room as far as getting around is concerned (the ride is a fade)
  const lifts = ROOMS.filter((r) => r.kind === 'lift').map((r) => r.id);
  for (const a of lifts) for (const b of lifts) if (a !== b) graph.get(a).add(b);
  const spawn = ANCHORS.spawn ? dataRoomAt(ANCHORS.spawn.x, ANCHORS.spawn.z) : ROOMS[0].id;
  if (!spawn) errors.push('the spawn anchor is not inside a room');
  const seen = new Set([spawn]);
  const queue = [spawn];
  while (queue.length) { const id = queue.pop(); for (const n of graph.get(id) || []) if (!seen.has(n)) { seen.add(n); queue.push(n); } }
  for (const r of ROOMS) if (!seen.has(r.id)) errors.push('room ' + r.id + ' cannot be reached from ' + spawn);

  for (const [name, a] of Object.entries(ANCHORS)) {
    if (!(isFinite(a.x) && isFinite(a.z))) { errors.push('anchor ' + name + ' has no position'); continue; }
    if (!ROOMS.some((r) => rectDist(r, a.x, a.z) < 0.05)) errors.push('anchor ' + name + ' is outside every room');
    if (world && !world.circleFree(a.x, a.z, 0.45)) warnings.push('anchor ' + name + ' is within 0.45 m of a collider (fine for wall-mounted targets)');
  }
  const pids = new Set();
  PROPS.forEach((p, i) => {
    const label = 'prop ' + (p.id || '#' + i + ' ' + p.type);
    if (p.id) { if (pids.has(p.id)) errors.push('duplicate prop id ' + p.id); pids.add(p.id); }
    if (!p.type) errors.push(label + ' has no type');
    const r = roomData.get(p.room);
    if (!r) { if (p.room) errors.push(label + ': unknown room "' + p.room + '"'); else if (!dataRoomAt(p.x, p.z)) warnings.push(label + ' is outside every room'); return; }
    if (rectDist(r, p.x, p.z) > 0.12) warnings.push(label + ' lies outside its room ' + p.room);
  });
  for (const l of LIGHTS) {
    const r = roomData.get(l.room);
    if (!r) errors.push('light ' + l.id + ': unknown room "' + l.room + '"');
    else if (rectDist(r, l.x, l.z) > 0.01) errors.push('light ' + l.id + ' lies outside its room ' + l.room);
  }
  if (nav) {
    const cs = ROOMS.map((r) => ({ id: r.id, x: r.x + r.w / 2, z: r.z + r.d / 2, floor: r.x >= 90 ? 1 : 0 }));
    for (let i = 0; i < cs.length; i++) {
      for (let j = i + 1; j < cs.length; j++) {
        if (cs[i].floor !== cs[j].floor) continue;
        if (!nav.findPath(cs[i], cs[j], { allowLocked: true })) errors.push('no nav path between ' + cs[i].id + ' and ' + cs[j].id);
      }
    }
  }
  return { errors, warnings };
}

/* ============================================================== GEOMETRY */

class Geo {
  constructor() { this.p = []; this.n = []; this.u = []; this.i = []; }
  get empty() { return this.i.length === 0; }
  /** Quad from four corners in perimeter order (12 numbers), wound to face (nx, ny, nz). uv: 8 numbers. */
  quad(c, nx, ny, nz, uv) {
    const b = this.p.length / 3;
    for (let k = 0; k < 4; k++) {
      this.p.push(c[k * 3], c[k * 3 + 1], c[k * 3 + 2]);
      this.n.push(nx, ny, nz);
      this.u.push(uv[k * 2], uv[k * 2 + 1]);
    }
    const ax = c[3] - c[0], ay = c[4] - c[1], az = c[5] - c[2], bx = c[9] - c[0], by = c[10] - c[1], bz = c[11] - c[2];
    const d = (ay * bz - az * by) * nx + (az * bx - ax * bz) * ny + (ax * by - ay * bx) * nz;
    if (d >= 0) this.i.push(b, b + 1, b + 2, b, b + 2, b + 3); else this.i.push(b, b + 2, b + 1, b, b + 3, b + 2);
  }
  /** Vertical quad. axis 'x': plane z = k, a = world x. axis 'z': plane x = k, a = world z. s = sign of the normal. */
  wall(axis, k, a0, a1, y0, y1, s, uv) {
    const t = uv || [a0, y0, a1, y0, a1, y1, a0, y1];
    if (axis === 'x') this.quad([a0, y0, k, a1, y0, k, a1, y1, k, a0, y1, k], 0, 0, s, t);
    else this.quad([k, y0, a0, k, y0, a1, k, y1, a1, k, y1, a0], s, 0, 0, t);
  }
  /** Horizontal quad at height y facing up or down; uv defaults to world x / z. */
  flat(x0, x1, z0, z1, y, up, uv) {
    this.quad([x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z1], 0, up ? 1 : -1, 0, uv || [x0, z0, x1, z0, x1, z1, x0, z1]);
  }
  /** Axis-aligned box; `skip` lists faces to leave out, e.g. 'y-z+'. */
  box(x0, x1, y0, y1, z0, z1, skip = '') {
    if (x0 > x1) { const t = x0; x0 = x1; x1 = t; }
    if (y0 > y1) { const t = y0; y0 = y1; y1 = t; }
    if (z0 > z1) { const t = z0; z0 = z1; z1 = t; }
    if (!skip.includes('x-')) this.wall('z', x0, z0, z1, y0, y1, -1);
    if (!skip.includes('x+')) this.wall('z', x1, z0, z1, y0, y1, 1);
    if (!skip.includes('z-')) this.wall('x', z0, x0, x1, y0, y1, -1);
    if (!skip.includes('z+')) this.wall('x', z1, x0, x1, y0, y1, 1);
    if (!skip.includes('y-')) this.flat(x0, x1, z0, z1, y0, false);
    if (!skip.includes('y+')) this.flat(x0, x1, z0, z1, y1, true);
  }
  /** Box given along / perpendicular coordinates of a wall line (axis 'x': along = x). */
  abox(axis, a0, a1, p0, p1, y0, y1, skip) {
    if (axis === 'x') this.box(a0, a1, y0, y1, p0, p1, skip); else this.box(p0, p1, y0, y1, a0, a1, skip);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setIndex(this.p.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1));
    return g;
  }
}

const isPlainMesh = (o) => o.isMesh && !o.isSkinnedMesh && !o.isInstancedMesh && !o.isBatchedMesh && o.material && o.geometry &&
  o.geometry.attributes && o.geometry.attributes.position;

/** The meshes mergeStatic would bake for `root` (same rules), without touching anything. */
function collectStatic(root, out = []) {
  (function walk(o, isRoot) {
    if (!isRoot) {
      if ((o.userData && o.userData.dynamic) || o.visible === false) return;
      const container = o.type === 'Group' || o.type === 'Object3D';
      if (!container && !isPlainMesh(o)) return;
      if (!container) {
        if (o.children.length || (o.geometry.morphAttributes && Object.keys(o.geometry.morphAttributes).length)) return;   // keep it live
        out.push(o);
        return;
      }
    }
    for (let i = 0; i < o.children.length; i++) walk(o.children[i], false);
  })(root, true);
  return out;
}

/** One geometry per material out of loose meshes (through mergeStatic, in the meshes' common local space). */
function mergeLocal(group) {
  const m = mergeStatic(group, { space: 'local' });
  return m.children.filter((c) => c.isMesh);
}

/* =============================================================== BUILDER */

/**
 * Build the hospital. Returns the level object (also G.level). Call once, after initRenderer + initTextures.
 */
export function buildLevel() {
  if (G.level && G.level.root) { warnOnce('twice', 'buildLevel called twice; returning the existing level'); return G.level; }

  const root = new THREE.Group();
  root.name = 'level';
  const looseRoot = new THREE.Group();
  looseRoot.name = 'level:loose';
  const doorRoot = new THREE.Group();
  doorRoot.name = 'level:doors';
  root.add(looseRoot, doorRoot);

  const world = createWorld();
  const plan = planWalls();
  const { doorBoxes } = buildColliders(world, plan);
  const wallBoxes = plan.walls, lintelBoxes = plan.lintels;

  /* ----------------------------------------------------------- materials */

  const surfaceMat = (name, fallback) => mat(TEXTURE_NAMES.includes(name) ? name : fallback);
  const WALL_FALLBACK = { wall_room9: 'wall_ward', wall_steel: 'metal_brushed' };
  const wallMatOf = (r) => surfaceMat(r.wall, WALL_FALLBACK[r.wall] || 'wall_plain');
  const floorMatOf = (r) => surfaceMat(r.floor, 'lino');
  const ceilMatOf = (r) => (TEXTURE_NAMES.includes(r.ceiling) ? mat(r.ceiling) : r.ceiling === 'ceiling_bare' ? mat('concrete') : mat('ceiling'));
  const wallStyleOf = (r) => ({
    skirt: r.wall === 'wall_ward' || r.wall === 'wall_plain',
    rail: r.wall === 'wall_ward',
  });

  const M = {};
  M.trim = mat('plastic_dark').clone();
  M.trim.name = 'level:trim';
  M.trim.color.set(TRIM_COLOR);
  if ('roughness' in M.trim) M.trim.roughness = 0.42;
  M.steel = mat('steel');
  M.cream = mat('plastic_cream');
  M.brass = mat('brass');
  M.glass = mat('glass_wired').clone();
  M.glass.name = 'level:glass';
  M.glass.side = THREE.DoubleSide;
  M.glass.forceSinglePass = true;
  M.lampDark = mat('plastic_dark').clone();
  M.lampDark.name = 'level:lamp_off';
  M.lampDark.color.set(0x3a0d0a);
  M.redLit = mat('red_led');

  /* --------------------------------------------------------------- rooms */

  const rooms = new Map();
  const roomList = [];
  ROOMS.forEach((r, index) => {
    const group = new THREE.Group();
    group.name = 'room:' + r.id;
    root.add(group);
    const x1 = r.x + r.w, z1 = r.z + r.d;
    const room = {
      id: r.id, name: r.name, x: r.x, z: r.z, w: r.w, d: r.d, x1, z1, cx: r.x + r.w / 2, cz: r.z + r.d / 2,
      kind: r.kind, dark: !!r.dark, data: r, index, floor: r.x >= 90 ? 1 : 0, group, lights: [],
      contains(px, pz) { return px >= r.x && px < x1 && pz >= r.z && pz < z1; },
      get visible() { return group.visible; },
      // internals
      shell: new Map(),        // material → Geo
      shellMeshes: [],
      parts: [],               // baked props
      merged: null,
      dirty: true,
      portals: [],
      glow: null,
      doors: [],
    };
    rooms.set(r.id, room);
    roomList.push(room);
  });
  let lastRoom = roomList[0];
  function roomObjAt(x, z) {
    if (lastRoom.contains(x, z)) return lastRoom;
    for (let i = 0; i < roomList.length; i++) if (roomList[i].contains(x, z)) return (lastRoom = roomList[i]);
    return null;
  }
  const roomAt = (x, z) => { const r = roomObjAt(x, z); return r ? r.id : null; };
  const geoFor = (room, material) => {
    let g = room.shell.get(material);
    if (!g) room.shell.set(material, (g = new Geo()));
    return g;
  };

  /* --------------------------------------------------------------- shell */

  const isSolid = (x, z) => {
    for (let i = 0; i < wallBoxes.length; i++) {
      const b = wallBoxes[i];
      if (x > b.minX + 1e-5 && x < b.maxX - 1e-5 && z > b.minZ + 1e-5 && z < b.maxZ - 1e-5) return true;
    }
    return false;
  };
  const lintelAt = (x, z) => {
    for (let i = 0; i < lintelBoxes.length; i++) {
      const b = lintelBoxes[i];
      if (x > b.minX - 1e-5 && x < b.maxX + 1e-5 && z > b.minZ - 1e-5 && z < b.maxZ + 1e-5) return b;
    }
    return null;
  };
  const breaks = { x: new Set(), z: new Set() };
  for (const r of ROOMS) {
    for (const v of [r.x, r.x + r.w]) for (const o of [-HT, 0, HT]) breaks.x.add(+(v + o).toFixed(4));
    for (const v of [r.z, r.z + r.d]) for (const o of [-HT, 0, HT]) breaks.z.add(+(v + o).toFixed(4));
  }
  const breakList = { x: [...breaks.x].sort((a, b) => a - b), z: [...breaks.z].sort((a, b) => a - b) };
  const cutsBetween = (axis, a0, a1) => {
    const out = [a0];
    for (const v of breakList[axis]) if (v > a0 + 1e-4 && v < a1 - 1e-4) out.push(v);
    out.push(a1);
    return out;
  };

  /** Skirting board and dado rail along one run of wall face. */
  function trimRun(room, axis, k, a0, a1, s) {
    const st = wallStyleOf(room.data);
    if (a1 - a0 < 0.03) return;
    const g = geoFor(room, M.trim);
    const face = k, out = (d) => k + s * d;
    if (st.skirt) g.abox(axis, a0, a1, face, out(0.014), 0, 0.105, 'y-');
    if (st.rail) g.abox(axis, a0, a1, face, out(room.kind === 'corridor' ? 0.03 : 0.022), 1.052, 1.148, '');
  }

  /** A vertical strip of wall face for whichever room looks at it. Returns the room it went to (or null). */
  function emitFace(axis, k, a0, a1, y0, y1, s, withTrim) {
    const pieces = cutsBetween(axis, a0, a1);
    let run = null;
    const flush = () => {
      if (!run) return;
      geoFor(run.room, wallMatOf(run.room.data)).wall(axis, k, run.a0, run.a1, y0, y1, s);
      if (withTrim) trimRun(run.room, axis, k, run.a0, run.a1, s);
      run = null;
    };
    for (let i = 0; i < pieces.length - 1; i++) {
      const m = (pieces[i] + pieces[i + 1]) / 2;
      const sx = axis === 'x' ? m : k + s * 0.03, sz = axis === 'x' ? k + s * 0.03 : m;
      const room = isSolid(sx, sz) ? null : roomObjAt(sx, sz);
      if (!room) { flush(); continue; }
      if (run && run.room === room) run.a1 = pieces[i + 1];
      else { flush(); run = { room, a0: pieces[i], a1: pieces[i + 1] }; }
    }
    flush();
  }

  for (const b of wallBoxes) {
    const other = b.axis === 'x' ? 'z' : 'x';
    // the two long faces
    emitFace(b.axis, b.c - HT, b.s0, b.s1, 0, CEIL, -1, true);
    emitFace(b.axis, b.c + HT, b.s0, b.s1, 0, CEIL, 1, true);
    // end caps (door reveals, archway jambs, free wall ends)
    for (const [e, s, jamb] of [[b.s0, -1, b.jamb0], [b.s1, 1, b.jamb1]]) {
      const top = jamb && jamb.top < CEIL - EPS ? jamb.top : CEIL;
      emitFace(other, e, b.c - HT, b.c + HT, 0, top, s, !jamb || jamb.open);
    }
  }
  for (const l of lintelBoxes) {
    emitFace(l.axis, l.c - HT, l.s0, l.s1, l.y0, CEIL, -1, false);
    emitFace(l.axis, l.c + HT, l.s0, l.s1, l.y0, CEIL, 1, false);
    // underside, half for each room
    for (const s of [-1, 1]) {
      const mx = l.axis === 'x' ? (l.s0 + l.s1) / 2 : l.c + s * HT * 0.5, mz = l.axis === 'x' ? l.c + s * HT * 0.5 : (l.s0 + l.s1) / 2;
      const room = roomObjAt(mx, mz) || (l.op.ra && rooms.get(l.op.ra.id));
      if (!room) continue;
      const g = geoFor(room, wallMatOf(room.data));
      const p0 = s < 0 ? l.c - HT : l.c, p1 = s < 0 ? l.c : l.c + HT;
      if (l.axis === 'x') g.flat(l.s0, l.s1, p0, p1, l.y0, false); else g.flat(p0, p1, l.s0, l.s1, l.y0, false);
    }
  }
  for (const room of roomList) {
    geoFor(room, floorMatOf(room.data)).flat(room.x, room.x1, room.z, room.z1, 0, true);
    geoFor(room, ceilMatOf(room.data)).flat(room.x, room.x1, room.z, room.z1, CEIL, false);
  }

  // corner guards on every outward corner that is not a door jamb
  {
    const done = new Set();
    const jambCorner = (b, end) => { const j = end === 0 ? b.jamb0 : b.jamb1; return j && !j.open; };
    for (const b of wallBoxes) {
      for (const end of [0, 1]) {
        if (jambCorner(b, end)) continue;
        for (const side of [-1, 1]) {
          const a = end === 0 ? b.s0 : b.s1, p = b.c + side * HT;
          const px = b.axis === 'x' ? a : p, pz = b.axis === 'x' ? p : a;
          const key = px.toFixed(3) + ',' + pz.toFixed(3);
          if (done.has(key)) continue;
          let solid = 0, sx = 0, sz = 0;
          for (const qx of [-1, 1]) for (const qz of [-1, 1]) if (isSolid(px + qx * 0.03, pz + qz * 0.03)) { solid++; sx = qx; sz = qz; }
          if (solid !== 1) continue;
          const room = roomObjAt(px - sx * 0.06, pz - sz * 0.06);
          if (!room || room.kind === 'lift') continue;
          done.add(key);
          const g = geoFor(room, M.steel), L = 0.055, t = 0.005, y0 = 0.11, y1 = 1.26;
          g.box(px - sx * t, px, y0, y1, pz - sz * t, pz + sz * L, '');
          g.box(px - sx * t, px + sx * L, y0, y1, pz - sz * t, pz, '');
        }
      }
    }
  }

  /* --------------------------------------------------------------- doors */

  const doors = new Map();
  const doorList = [];
  const plates = [];           // { text, quads: [fn(u0, v0, u1, v1)] } filled in below, drawn into one atlas
  const _v = new THREE.Vector3();
  const playerPos = () => (G.player && G.player.pos) || null;
  const actorList = () => (G.actors && G.actors.all ? G.actors.all() : null);
  const hasSound = (n) => !SOUND_NAMES || SOUND_NAMES.includes(n);

  const DOOR_TEX = { d_ward: 'door_teal', d_9_inner: 'door_birch' };
  const LATCH_ANCHOR = { d_9_outer: 'r9_reader', d_treat: 'treat_reader' };
  const HINGE_END = { d_staff: 'max' };   // latch (and its glass slit) on the north edge: in line with the seat and Room 9

  function doorStyle(d, o) {
    const k = d.kind;
    const clinical = (r) => !!r && (r.wall === 'wall_tile' || r.id === 'store');
    const st = {
      tex: 'door_birch', th: 0.044, openTime: 0.75, closeTime: 0.8, hwA: 'lever', hwB: 'lever', oneWay: false,
      openSound: 'door_open', closeSound: 'door_close', exterior: !d.b, frame: 0.07,
    };
    if (k === 'room9') Object.assign(st, { tex: 'door_room', th: 0.056, openTime: 1.7, closeTime: 1.3, hwA: 'knob', hwB: 'knob', openSound: 'door_creak', closeSound: 'door_heavy', frame: 0.09 });
    else if (k === 'steel') Object.assign(st, { tex: 'door_steel', th: 0.05, openTime: 1.1, closeTime: 1.0, openSound: 'door_heavy', closeSound: 'door_heavy' });
    else if (k === 'fire') Object.assign(st, { tex: 'door_teal', th: 0.05, openTime: 1.0, closeTime: 0.9, hwA: 'pushbar', hwB: 'none', oneWay: true, openSound: 'door_heavy', closeSound: 'door_heavy' });
    else if (k === 'double') Object.assign(st, { tex: 'door_birch', openTime: 0.95, closeTime: 1.0, hwA: 'pull', hwB: 'pull' });
    else if (k === 'elevator') Object.assign(st, { tex: 'metal_brushed', th: 0.03, openTime: 1.6, closeTime: 1.6, hwA: 'none', hwB: 'none', oneWay: true,
      openSound: hasSound('elevator_door') ? 'elevator_door' : 'door_heavy', closeSound: hasSound('elevator_door') ? 'elevator_door' : 'door_heavy', frame: 0.1 });
    else if (clinical(o.ra) || clinical(o.rb)) st.tex = 'door_teal';
    if (DOOR_TEX[d.id]) st.tex = DOOR_TEX[d.id];
    if (d.id === 'd_9_back') Object.assign(st, { hwA: 'pushbar', hwB: 'none', oneWay: true });   // push bar on the room side only
    if (st.exterior) st.oneWay = true;
    return st;
  }

  const geoCache = new Map();
  const cachedGeo = (key, make) => { let g = geoCache.get(key); if (!g) geoCache.set(key, (g = make())); return g; };
  const flatUv = (g, u, v) => { const a = g.attributes.uv; for (let i = 0; i < a.count; i++) a.setXY(i, u, v); return g; };

  /** Where the glass sits in a leaf (local x from the hinge, y from the leaf's bottom edge). */
  function glassSpec(kind, lw) {
    if (kind === 'panel') return { type: 'rect', x0: lw - 0.34, x1: lw - 0.04, y0: 1.07, y1: 1.97 };
    if (kind === 'window') { const hw = Math.min(0.26, lw / 2 - 0.14); return { type: 'rect', x0: lw / 2 - hw, x1: lw / 2 + hw, y0: 1.04, y1: 1.86 }; }
    if (kind === 'porthole') return { type: 'circle', cx: lw / 2, cy: 1.5, r: 0.185 };
    return null;
  }

  /** The slab of a hinged leaf (with its glazing beads), origin at the hinge foot, extending along +X. */
  function leafSlabGeometry(lw, lh, th, glass) {
    return cachedGeo(['slab', lw.toFixed(3), lh.toFixed(3), th, glass || '-'].join('|'), () => {
      const sh = new THREE.Shape();
      sh.moveTo(0, 0); sh.lineTo(lw, 0); sh.lineTo(lw, lh); sh.lineTo(0, lh); sh.closePath();
      const gs = glassSpec(glass, lw);
      if (gs) {
        const h = new THREE.Path();
        if (gs.type === 'rect') { h.moveTo(gs.x0, gs.y0); h.lineTo(gs.x1, gs.y0); h.lineTo(gs.x1, gs.y1); h.lineTo(gs.x0, gs.y1); h.closePath(); }
        else h.absarc(gs.cx, gs.cy, gs.r, 0, Math.PI * 2, true);
        sh.holes.push(h);
      }
      const g = new THREE.ExtrudeGeometry(sh, { depth: th, bevelEnabled: false, curveSegments: 20, steps: 1 });
      g.translate(0, 0, -th / 2);
      g.clearGroups();
      const pos = g.attributes.position, uv = g.attributes.uv;
      for (let i = 0; i < pos.count; i++) uv.setXY(i, clamp01(pos.getX(i) / lw), clamp01(pos.getY(i) / lh));
      if (!gs || gs.type !== 'rect') return g;
      // glazing beads in the door's own finish
      const tmp = new THREE.Group(), m = mat('black');
      tmp.add(new THREE.Mesh(g, m));
      const bw = 0.016, bd = 0.007;
      for (const zs of [-1, 1]) {
        const z = zs * (th / 2 + bd / 2 - 0.001);
        const add = (w, h, x, y) => { const b = new THREE.Mesh(flatUv(new THREE.BoxGeometry(w, h, bd), 0.06, 0.55), m); b.position.set(x, y, z); tmp.add(b); };
        add(gs.x1 - gs.x0 + bw * 2, bw, (gs.x0 + gs.x1) / 2, gs.y0 - bw / 2);
        add(gs.x1 - gs.x0 + bw * 2, bw, (gs.x0 + gs.x1) / 2, gs.y1 + bw / 2);
        add(bw, gs.y1 - gs.y0, gs.x0 - bw / 2, (gs.y0 + gs.y1) / 2);
        add(bw, gs.y1 - gs.y0, gs.x1 + bw / 2, (gs.y0 + gs.y1) / 2);
      }
      return mergeLocal(tmp)[0].geometry;
    });
  }
  function glassGeometry(lw, glass) {
    return cachedGeo(['glass', lw.toFixed(3), glass].join('|'), () => {
      const gs = glassSpec(glass, lw);
      let g;
      if (gs.type === 'rect') { g = new THREE.PlaneGeometry(gs.x1 - gs.x0, gs.y1 - gs.y0); g.translate((gs.x0 + gs.x1) / 2, (gs.y0 + gs.y1) / 2, 0); }
      else { g = new THREE.CircleGeometry(gs.r, 24); g.translate(gs.cx, gs.cy, 0); }
      const pos = g.attributes.position, uv = g.attributes.uv;
      for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / 0.17, pos.getY(i) / 0.17);   // the wire grid in real size
      return g;
    });
  }
  const cyl = (r, len, seg, axis) => { const g = new THREE.CylinderGeometry(r, r, len, seg); if (axis === 'z') g.rotateX(Math.PI / 2); else if (axis === 'x') g.rotateZ(Math.PI / 2); return g; };
  /** Lever handles (both faces) around a spindle at the origin; the lever points toward −X (the hinge). */
  function leverGeometry(th, big) {
    return cachedGeo('lever|' + th + '|' + (big ? 1 : 0), () => {
      const tmp = new THREE.Group(), k = big ? 1.25 : 1;
      for (const s of [-1, 1]) {
        const add = (g, x, z) => { const m = new THREE.Mesh(g, M.steel); m.position.set(x, 0, s * z); tmp.add(m); };
        add(cyl(0.027 * k, 0.008, 14, 'z'), 0, th / 2 + 0.004);
        add(cyl(0.0095 * k, 0.05, 8, 'z'), 0, th / 2 + 0.029);
        add(cyl(0.009 * k, 0.125 * k, 8, 'x'), -0.055 * k, th / 2 + 0.05);
      }
      return mergeLocal(tmp)[0].geometry;
    });
  }
  function knobGeometry(th) {
    return cachedGeo('knob|' + th, () => {
      const tmp = new THREE.Group();
      for (const s of [-1, 1]) {
        const add = (g, y, z) => { const m = new THREE.Mesh(g, M.brass); m.position.set(0, y, s * z); tmp.add(m); };
        add(cyl(0.032, 0.006, 14, 'z'), 0, th / 2 + 0.003);
        add(cyl(0.011, 0.04, 8, 'z'), 0, th / 2 + 0.023);
        add(new THREE.SphereGeometry(0.031, 12, 9), 0, th / 2 + 0.052);
        add(new THREE.BoxGeometry(0.03, 0.07, 0.004), -0.14, th / 2 + 0.002);     // old keyhole escutcheon
      }
      return mergeLocal(tmp)[0].geometry;
    });
  }
  /** Panic bar on one face (zs = ±1), origin at bar height on the hinge line. */
  function pushBarGeometry(lw, th, zs) {
    return cachedGeo(['bar', lw.toFixed(3), th, zs].join('|'), () => {
      const tmp = new THREE.Group();
      const add = (g, x, y, z) => { const m = new THREE.Mesh(g, M.steel); m.position.set(x, y, zs * z); tmp.add(m); };
      add(new THREE.BoxGeometry(0.06, 0.11, 0.075), 0.13, 0, th / 2 + 0.037);
      add(new THREE.BoxGeometry(0.09, 0.13, 0.075), lw - 0.1, 0, th / 2 + 0.037);
      add(new THREE.BoxGeometry(lw - 0.3, 0.045, 0.028), lw / 2 - 0.01, 0, th / 2 + 0.068);
      add(new THREE.BoxGeometry(0.035, 0.6, 0.02), lw - 0.045, 0.45, th / 2 + 0.01);    // vertical rod up to the head
      return mergeLocal(tmp)[0].geometry;
    });
  }
  /** Fixed hardware of a ward double-door leaf: push plates, pull handles and porthole rims on both faces. */
  function pullGeometry(lw, th, glass) {
    return cachedGeo(['pull', lw.toFixed(3), th, glass || '-'].join('|'), () => {
      const tmp = new THREE.Group();
      const gs = glassSpec(glass, lw);
      for (const s of [-1, 1]) {
        const add = (g, x, y, z) => { const m = new THREE.Mesh(g, M.steel); m.position.set(x, y, s * z); tmp.add(m); return m; };
        add(new THREE.BoxGeometry(0.1, 0.32, 0.003), lw - 0.1, 1.28, th / 2 + 0.0015);
        add(cyl(0.011, 0.32, 8, 'y'), lw - 0.1, 0.98, th / 2 + 0.05);
        add(cyl(0.008, 0.05, 6, 'z'), lw - 0.1, 0.85, th / 2 + 0.025);
        add(cyl(0.008, 0.05, 6, 'z'), lw - 0.1, 1.11, th / 2 + 0.025);
        add(new THREE.BoxGeometry(lw - 0.03, 0.22, 0.003), lw / 2, 0.125, th / 2 + 0.0015);     // kick plate
        if (gs && gs.type === 'circle') add(new THREE.TorusGeometry(gs.r + 0.012, 0.014, 6, 24), gs.cx, gs.cy, th / 2);
      }
      return mergeLocal(tmp)[0].geometry;
    });
  }

  /** Is anybody standing in this box (grown by their radius)? `who`: 'player' | 'actors' | 'any'. */
  function occupied(b, who, grow = 0) {
    const test = (p, r) => p && p.x > b.minX - r - grow && p.x < b.maxX + r + grow && p.z > b.minZ - r - grow && p.z < b.maxZ + r + grow;
    if (who !== 'actors' && test(playerPos(), 0.3)) return true;
    if (who !== 'player') {
      const list = actorList();
      if (list) for (let i = 0; i < list.length; i++) { const a = list[i]; if (a && a.visible !== false && test(a.pos, 0.32)) return true; }
    }
    return false;
  }

  function makeDoor(o) {
    const d = o.door, st = doorStyle(d, o);
    const axis = o.axis, c = o.c;
    const elevator = d.kind === 'elevator', dbl = d.kind === 'double' || elevator;
    const ra = rooms.get(d.a), rb = d.b ? rooms.get(d.b) : null;
    const at = (a, p, y = 0, out = new THREE.Vector3()) => (axis === 'x' ? out.set(a, y, p) : out.set(p, y, a));   // (along, perp) → world
    const group = new THREE.Group();
    group.name = 'door:' + d.id;
    doorRoot.add(group);

    // which end the hinge is on: by default the right-hand jamb seen from room a
    const rightEnd = axis === 'x' ? (o.nb > 0 ? 'min' : 'max') : (o.nb > 0 ? 'max' : 'min');
    let hingeEnd = d.hingeLeft ? (rightEnd === 'min' ? 'max' : 'min') : rightEnd;
    const la = LATCH_ANCHOR[d.id] && ANCHORS[LATCH_ANCHOR[d.id]];
    if (la) hingeEnd = (axis === 'x' ? la.x : la.z) < o.p ? 'max' : 'min';
    if (HINGE_END[d.id]) hingeEnd = HINGE_END[d.id];

    const lining = 0.012, gap = 0.0015;
    const clearW = o.w - lining * 2;
    const lw = dbl ? clearW / 2 - gap : clearW - gap * 2;
    const y0 = 0.007, lh = DOOR_H - lining - gap - y0;
    const leaves = [];
    const slabMat = mat(st.tex);
    const ends = dbl ? ['min', 'max'] : [hingeEnd];
    for (const end of ends) {
      const hingeA = end === 'min' ? o.a0 + lining + gap : o.a1 - lining - gap;
      const dir = end === 'min' ? 1 : -1;                         // closed leaf runs this way along the wall
      const theta0 = axis === 'x' ? (dir > 0 ? 0 : Math.PI) : (dir > 0 ? -Math.PI / 2 : Math.PI / 2);
      // local −Z of the closed leaf, in world: (−sin θ, −cos θ); +rotation swings the latch toward it
      const mPerp = axis === 'x' ? -Math.cos(theta0) : -Math.sin(theta0);
      const swingB = Math.sign(mPerp * o.nb) || 1;                // rotation sign that swings into room b
      const zA = swingB;                                          // local z sign of the face that looks at room a
      const pivot = new THREE.Group();
      pivot.name = 'leaf';
      pivot.userData.dynamic = true;
      at(hingeA, c, 0, pivot.position);
      pivot.rotation.y = theta0;
      group.add(pivot);
      const leaf = { pivot, hingeA, dir, theta0, swingB, zA, lw, openBoxes: null };

      if (elevator) {
        const slab = new THREE.Mesh(cachedGeo('lift|' + lw.toFixed(3), () => { const g = new THREE.BoxGeometry(lw - 0.003, lh, st.th); g.translate(lw / 2, lh / 2, 0); return g; }), slabMat);
        slab.position.y = y0; slab.castShadow = slab.receiveShadow = true;
        pivot.add(slab);
      } else {
        // slab, glazing beads and ironmongery are one mesh: the hardware samples the steel of the door's own
        // texture (its kick plate), so a door costs a single draw call (plus one for glass)
        const hw = st.hwA === 'pull' ? pullGeometry(lw, st.th, d.glass)
          : st.hwA === 'pushbar' ? pushBarGeometry(lw, st.th, zA).clone().translate(0, 1.0 - y0, 0)
          : st.hwA === 'lever' ? leverGeometry(st.th, d.kind === 'steel').clone().translate(lw - 0.065, 0.99 - y0, 0) : null;
        const key = ['leaf', st.tex, lw.toFixed(3), st.th, d.glass || '-', st.hwA, st.hwA === 'pushbar' ? zA : 0].join('|');
        const geo = cachedGeo(key, () => {
          const slabGeo = leafSlabGeometry(lw, lh, st.th, d.glass);
          if (!hw) return slabGeo;
          const tmp = new THREE.Group(), m = mat('black');
          tmp.add(new THREE.Mesh(slabGeo, m));
          const uv = st.tex === 'door_steel' ? [0.42, 0.8] : [0.33, 0.066];
          tmp.add(new THREE.Mesh(flatUv(hw.clone(), uv[0], uv[1]), m));
          return mergeLocal(tmp)[0].geometry;
        });
        const slab = new THREE.Mesh(geo, slabMat);
        slab.position.y = y0; slab.castShadow = slab.receiveShadow = true;
        pivot.add(slab);
        if (doorHasGlass(d)) {
          const pane = new THREE.Mesh(glassGeometry(lw, d.glass), M.glass);
          pane.position.y = y0; pane.renderOrder = 3;
          pivot.add(pane);
        }
        if (st.hwA === 'knob') {
          const knob = new THREE.Mesh(knobGeometry(st.th), M.brass);
          knob.position.set(lw - 0.075, 1.0, 0);
          pivot.add(knob);
        }
      }
      leaves.push(leaf);
    }

    /* frame: architrave + reveal lining, split between the two rooms it faces */
    const frameMat = elevator ? M.steel : M.trim;
    for (const [room, s] of [[ra, -o.nb], [rb, o.nb]]) {
      if (!room) continue;
      const g = geoFor(room, frameMat), fw = st.frame, proud = 0.018, face = c + s * HT;
      // (a lift's steel surround has no outer returns: the car light behind the wall would rake them)
      g.abox(axis, o.a0 - fw, o.a0, face, face + s * proud, 0, DOOR_H + fw, elevator ? (axis === 'x' ? 'y-x-' : 'y-z-') : 'y-');
      g.abox(axis, o.a1, o.a1 + fw, face, face + s * proud, 0, DOOR_H + fw, elevator ? (axis === 'x' ? 'y-x+' : 'y-z+') : 'y-');
      g.abox(axis, o.a0, o.a1, face, face + s * proud, DOOR_H, DOOR_H + fw, '');
      g.abox(axis, o.a0, o.a0 + lining, c, face + s * proud, 0, DOOR_H, 'y-');
      g.abox(axis, o.a1 - lining, o.a1, c, face + s * proud, 0, DOOR_H, 'y-');
      g.abox(axis, o.a0 + lining, o.a1 - lining, c, face + s * proud, DOOR_H - lining, DOOR_H, '');
      if (!elevator && st.oneWay && s === -o.nb) {
        // the stop a one-way leaf closes against
        const zs = c + s * (st.th / 2 + 0.004);
        g.abox(axis, o.a0 + lining, o.a0 + lining + 0.012, zs, zs + s * 0.02, 0, DOOR_H - lining, 'y-');
        g.abox(axis, o.a1 - lining - 0.012, o.a1 - lining, zs, zs + s * 0.02, 0, DOOR_H - lining, 'y-');
      }
    }
    // threshold strip + hinge knuckles (room a's batch)
    {
      const g = geoFor(ra, M.steel);
      g.abox(axis, o.a0, o.a1, c - (elevator ? 0.09 : 0.035), c + (elevator ? 0.09 : 0.035), 0, 0.005, 'y-');
      if (!elevator) {
        for (const leaf of leaves) {
          const pa = c - o.nb * (st.th / 2 + 0.012);
          for (const y of [0.24, 1.05, 1.86]) g.abox(axis, leaf.hingeA - 0.012, leaf.hingeA + 0.012, pa - 0.012, pa + 0.012, y - 0.05, y + 0.05, '');
        }
      }
    }

    /* the door object */
    const box = doorBoxes.get(d.id);
    const centre = at(o.p, c, 1.05);
    const nbx = axis === 'x' ? 0 : o.nb, nbz = axis === 'x' ? o.nb : 0;       // unit vector toward room b
    const ipos = new THREE.Vector3().copy(centre);
    const door = {
      id: d.id, kind: d.kind, data: d, a: d.a, b: d.b, axis, x: d.x, z: d.z, w: o.w,
      pos: centre, group, leaf: leaves[0].pivot, leaves: leaves.map((l) => l.pivot),
      plateText: d.plate || '', exterior: !d.b, glass: d.glass || null, seeThrough: doorHasGlass(d),
      amount: 0, locked: !!d.locked, box,
      canPlayerOpen: null, promptOverride: null, onPlayerUse: null, interact: null,
      /** True once the door is (being) opened wide enough to walk through. */
      get isOpen() { return target >= 0.5; },
      get moving() { return Math.abs(target - door.amount) > 1e-4; },
      /** +1 the leaf is swung into room b, −1 into room a. */
      get side() { return side; },
      open(by = 'script', opts = {}) {
        if (door.exterior) { door.setAjar(0.07, opts); if (!opts.silent) sound(st.openSound, 0.7); return false; }
        if (door.amount < 0.02 && target < 0.02) side = opts.side === 'a' ? -1 : opts.side === 'b' ? 1 : pickSide(by);
        const was = target;
        target = 1; held = false;
        speed = opts.speed || 1; slam = !!opts.slam;
        if (opts.instant) door.amount = 1;
        if (was < 0.5) {
          if (!opts.silent) sound(slam ? 'door_slam' : st.openSound, 1);
          events.emit('door', { id: d.id, action: slam ? 'slam' : 'open', by });
        }
        active = true;
        apply();
        return true;
      },
      close(by = 'script', opts = {}) {
        const was = target;
        target = 0; held = false;
        speed = opts.speed || 1; slam = !!opts.slam; closedBy = by;
        if (opts.instant) { door.amount = 0; }
        if (was >= 0.5 || door.amount > 0.02) {
          pendingCloseEvent = true;
          if (elevator && !opts.silent) sound(st.closeSound, 1);
        }
        active = true;
        apply();
        return true;
      },
      toggle(by = 'script', opts) { return target >= 0.5 ? door.close(by, opts) : door.open(by, opts); },
      /** The player pressed the button on this door. */
      use(by = 'player') {
        if (door.onPlayerUse) { try { if (door.onPlayerUse(door) === true) return false; } catch (err) { console.error('[level] door.onPlayerUse', d.id, err); } }
        if (target < 0.5) {
          let ok = !door.locked;
          if (ok && door.canPlayerOpen) { try { ok = door.canPlayerOpen(door) === true; } catch (err) { console.error('[level] door.canPlayerOpen', d.id, err); ok = false; } }
          if (!ok) { door.rattle(by); return false; }
        }
        door.toggle(by);
        return true;
      },
      /** A locked door being tried: rattle, handle jiggle, 'locked' event. */
      rattle(by = 'player') {
        sound('door_locked', 1);
        shake = 0.45;
        active = true;
        events.emit('door', { id: d.id, action: 'locked', by });
      },
      setLocked(v) {
        door.locked = !!v;
        if (G.nav && box) G.nav.setRegionBlocked(box, door.locked || door.exterior);
      },
      /**
       * Hold the leaf partly open (0..1 of fully open) with no swing collider. Below 0.5 the doorway stays
       * blocked (a gap to look through, a door on a chain); from 0.5 up it can be walked through.
       * opts: { side: 'a' | 'b' (which room it swings into; default b), instant }.
       */
      setAjar(amount, opts = {}) {
        amount = clamp01(+amount || 0);
        if (opts.side === 'a' && !st.oneWay) side = -1; else if (opts.side === 'b' || st.oneWay || door.amount < 0.02) side = 1;
        target = amount; held = amount > 0;
        speed = opts.speed || 1; slam = false;
        if (opts.instant) door.amount = amount;
        active = true;
        apply();
      },
      /**
       * Fix an object to the leaf's face on one side: x = metres from the hinge edge (default centre),
       * y = height of its origin (0 = a wall prop hangs at its natural height), on the face that looks at
       * room `side` ('a' | 'b'), its −Z pointing out of the door. It then swings with the leaf.
       */
      mount(object, { side: face = 'a', x = lw / 2, y = 0, off = 0.004 } = {}) {
        const l = leaves[0], zs = (face === 'b' ? -1 : 1) * l.zA;
        object.position.set(x, y, zs * (st.th / 2 + off));
        object.rotation.set(0, zs > 0 ? Math.PI : 0, 0);
        l.pivot.add(object);
        return object;
      },
      prompt() {
        const po = door.promptOverride;
        if (po) return typeof po === 'function' ? po(door) : po;
        if (target >= 0.5) return 'Close';
        if (door.locked) return 'Locked.';
        if (door.canPlayerOpen) {
          let r = false;
          try { r = door.canPlayerOpen(door); } catch { r = false; }
          if (typeof r === 'string') return r;
          if (r !== true) return 'Locked.';
        }
        return 'Open';
      },
      _update: update,
    };

    // state
    let target = 0, side = 1, speed = 1, slam = false, held = false, active = true;
    let shake = 0, pendingCloseEvent = false, closedBy = 'script', waitT = 0, boxWait = false;

    // the open leaf as a thin collider (hinged leaves only)
    if (!elevator) {
      for (const leaf of leaves) {
        leaf.openBoxes = {};
        for (const sd of [-1, 1]) {
          if (st.oneWay && sd < 0) continue;
          if (door.exterior) continue;
          const p0 = c, p1 = c + sd * o.nb * lw;
          const ext = axis === 'x'
            ? { minX: leaf.hingeA - 0.035, maxX: leaf.hingeA + 0.035, minZ: Math.min(p0, p1), maxZ: Math.max(p0, p1) }
            : { minX: Math.min(p0, p1), maxX: Math.max(p0, p1), minZ: leaf.hingeA - 0.035, maxZ: leaf.hingeA + 0.035 };
          // keep clear of the wall itself so the two never fight
          if (axis === 'x') { if (sd * o.nb > 0) ext.minZ = c + HT + 0.01; else ext.maxZ = c - HT - 0.01; }
          else if (sd * o.nb > 0) ext.minX = c + HT + 0.01; else ext.maxX = c - HT - 0.01;
          leaf.openBoxes[sd] = world.addBox({ ...ext, minY: 0, maxY: DOOR_H, tag: 'door', sight: false, nav: false, enabled: false, owner: door, interactId: 'door:' + d.id });
        }
      }
    }
    if (box) { box.owner = door; }

    function sound(name, volume) {
      if (!name) return;
      try { play(name, { pos: centre, volume }); } catch { /* audio is optional */ }
    }

    /** Which way to swing: away from whoever opens it, and never into the player. */
    function pickSide(by) {
      if (st.oneWay) return 1;
      if (!rb) return 1;
      let s = 1;
      let opener = null;
      if (by === 'player') opener = playerPos();
      else if (by && by !== 'script' && G.actors && G.actors.get) { const a = G.actors.get(by); opener = a && a.pos; }
      if (opener) s = ((opener.x - centre.x) * nbx + (opener.z - centre.z) * nbz) > 0 ? -1 : 1;
      if (by !== 'player' && playerInArc(s)) s = -s;
      return s;
    }
    function playerInArc(s) {
      const p = playerPos();
      if (!p) return false;
      const perp = ((p.x - centre.x) * nbx + (p.z - centre.z) * nbz) * s;
      const along = Math.abs(axis === 'x' ? p.x - o.p : p.z - o.p);
      return perp > 0 && perp < lw + 0.42 && along < o.w / 2 + 0.38;
    }

    function apply() {
      const a = door.amount;
      const wob = shake > 0 ? Math.sin(shake * 70) * 0.012 * (shake / 0.45) : 0;
      for (let i = 0; i < leaves.length; i++) {
        const l = leaves[i];
        if (elevator) {
          const off = a * (lw - 0.04) * l.dir;
          if (axis === 'x') l.pivot.position.x = l.hingeA - off + wob * 0.2; else l.pivot.position.z = l.hingeA - off + wob * 0.2;
        } else {
          l.pivot.rotation.y = l.theta0 + side * l.swingB * (a * OPEN_ANGLE + wob);
        }
      }
      // where to aim to use it: the middle of the (moving) leaf, or of the doorway for pairs
      if (!dbl) {
        const l = leaves[0], th = l.pivot.rotation.y, h = lw / 2;
        ipos.set(l.pivot.position.x + Math.cos(th) * h, 1.05, l.pivot.position.z - Math.sin(th) * h);
      }
      if (box) {
        const want = a < (held ? 0.5 : 0.12);
        if (!want) { box.enabled = false; boxWait = false; }
        else if (!box.enabled) {
          // never turn solid on top of the player: wait for them to step out of the doorway
          if (occupied(box, 'player', 0)) boxWait = true; else { box.enabled = true; boxWait = false; }
        }
      }
    }

    function update(dt) {
      if (!active) {
        // an open leaf is solid for the player, but never in an actor's way
        if (door.amount > 0.9 && !held && !elevator) syncOpenBoxes();
        return;
      }
      let busy = false;
      if (shake > 0) { shake = Math.max(0, shake - dt); busy = true; }
      let a = door.amount;
      if (a !== target) {
        const opening = target > a;
        if (opening && a < 0.02 && !held && !st.oneWay && playerInArc(side) && waitT < 2.5) {
          waitT += dt;                                              // somebody is standing where it would swing: wait
        } else {
          waitT = 0;
          // closing onto somebody: swing back open instead
          if (!opening && !held && a < 0.6 && target < 0.5 && box && occupied(box, 'any', 0.04)) {
            target = 1; pendingCloseEvent = false;
          } else {
            const dur = (opening ? st.openTime : st.closeTime) / speed;
            let rate = 1 / Math.max(0.05, dur);
            if (slam) rate *= opening ? 3.2 : 4.5;
            else if (opening) rate *= 0.45 + 1.25 * Math.sin(Math.PI * clamp(a, 0.02, 0.98));
            else rate *= 0.55 + 1.1 * (1 - a) + 0.5 * a * a;
            const step = rate * dt;
            a = Math.abs(target - a) <= step ? target : a + Math.sign(target - a) * step;
            door.amount = a;
            if (a === 0 && target === 0) {
              // the latch
              sound(slam ? 'door_slam' : (elevator ? null : st.closeSound), slam ? 1 : 0.9);
              if (pendingCloseEvent) { events.emit('door', { id: d.id, action: slam ? 'slam' : 'close', by: closedBy }); pendingCloseEvent = false; }
              shake = slam ? 0.3 : 0.12;
              slam = false;
            }
          }
        }
        busy = true;
      }
      apply();
      if (!elevator) syncOpenBoxes();
      if (!busy && !boxWait) active = false;
    }

    function syncOpenBoxes() {
      for (let i = 0; i < leaves.length; i++) {
        const boxes = leaves[i].openBoxes;
        for (const sd of [-1, 1]) {
          const b = boxes[sd];
          if (!b) continue;
          const want = sd === side && door.amount > 0.9 && !held && target >= 0.5;
          if (!want) { b.enabled = false; continue; }
          if (occupied(b, 'actors', 0.6)) { b.enabled = false; continue; }      // actors walk their nav path; the leaf yields
          if (!b.enabled && occupied(b, 'player', 0.02)) continue;               // wait until the player has stepped clear
          b.enabled = true;
        }
      }
    }

    door.interact = addInteractable({
      id: 'door:' + d.id,
      // aim point: on the leaf, at the height the player is looking from (handle height at the lowest), so the
      // prompt holds when standing right at the door looking straight ahead, not only when looking at the handle
      pos: () => { ipos.y = clamp((G.camera ? G.camera.position.y : 1.62) - 0.22, 1.05, 1.42); return ipos; },
      radius: 2.3,
      prompt: () => door.prompt(),
      needsLOS: true,
      onInteract: () => door.use('player'),
      data: door,
    });

    if (d.startOpen && !door.exterior) { target = 1; door.amount = 1; side = 1; }
    apply();

    // signage
    if (d.plate && d.kind !== 'room9') {
      const corridorish = (r) => !!r && (r.kind === 'corridor' || /lobby/.test(r.id));
      const onB = rb && corridorish(rb) && !corridorish(ra);
      const room = onB ? rb : ra, s = onB ? o.nb : -o.nb;
      const sw = Math.min(1.25, o.w - 0.16), sh = sw / 6.4, k = c + s * (HT + 0.02), yb = 2.45;   // above where a call lamp hangs
      plates.push({ text: d.plate, room, quads: [(g, uv) => {
        const inc = axis === 'x' ? s > 0 : s < 0;
        const [u0, v0, u1, v1] = uv, ul = inc ? u0 : u1, ur = inc ? u1 : u0;
        g.wall(axis, k, o.p - sw / 2, o.p + sw / 2, yb, yb + sh, s, [ul, v0, ur, v0, ur, v1, ul, v1]);
      }] });
      // backing board
      geoFor(room, M.trim).abox(axis, o.p - sw / 2 - 0.012, o.p + sw / 2 + 0.012, c + s * HT, c + s * (HT + 0.018), yb - 0.012, yb + sh + 0.012, '');
    }

    for (const r of [ra, rb]) if (r) r.doors.push(door);
    doors.set(d.id, door);
    doorList.push(door);
    door._op = o;
    door._style = st;
    door._lw = lw;
    door._leaves = leaves;
    return door;
  }

  for (const o of plan.ops) {
    if (!o.ra) { warnOnce('door:' + o.id, 'door ' + o.id + ' has no room a'); continue; }
    if (!o.open) { makeDoor(o); continue; }
    // doorless openings: a threshold where the floor finish changes, the bay sign on a dropped header
    const ra = rooms.get(o.door.a), rb = o.door.b ? rooms.get(o.door.b) : null;
    if (rb && ra.data.floor !== rb.data.floor) geoFor(ra, M.steel).abox(o.axis, o.a0, o.a1, o.c - 0.03, o.c + 0.03, 0, 0.004, 'y-');
    if (o.door.plate) {
      const corr = ra.kind === 'corridor' || !rb ? ra : rb, s = corr === ra ? -o.nb : o.nb;
      const axis = o.axis, c = o.c;
      const sw = Math.min(1.5, o.w - 0.3), sh = sw / 6.4;
      const k = c + s * (HT + 0.02), yb = CEIL - 0.07 - sh;
      const quads = [];
      if (!o.full) {
        quads.push((g, uv) => {
          const inc = axis === 'x' ? s > 0 : s < 0;
          const [u0, v0, u1, v1] = uv, ul = inc ? u0 : u1, ur = inc ? u1 : u0;
          g.wall(axis, k, o.p - sw / 2, o.p + sw / 2, yb, yb + sh, s, [ul, v0, ur, v0, ur, v1, ul, v1]);
        });
        geoFor(corr, M.trim).abox(axis, o.p - sw / 2 - 0.015, o.p + sw / 2 + 0.015, c + s * HT, c + s * (HT + 0.018), yb - 0.015, yb + sh + 0.015, '');
      }
      // a blade sign hung out over the corridor so the bay can be read from along the hall
      const bl = 0.92, bh = bl / 6.4, by = 2.36, p0 = c + s * (HT + 0.04), p1 = p0 + s * bl, other = axis === 'x' ? 'z' : 'x';
      const pa = Math.min(p0, p1), pb = Math.max(p0, p1), bp = o.p + Math.min(0.6, o.w / 2 - 0.3);
      for (const fs of [-1, 1]) {
        quads.push((g, uv) => {
          const inc = other === 'x' ? fs > 0 : fs < 0;
          const [u0, v0, u1, v1] = uv, ul = inc ? u0 : u1, ur = inc ? u1 : u0;
          g.wall(other, bp + fs * 0.012, pa, pb, by, by + bh, fs, [ul, v0, ur, v0, ur, v1, ul, v1]);
        });
      }
      const tg = geoFor(corr, M.trim);
      tg.abox(axis, bp - 0.009, bp + 0.009, pa - 0.012, pb + 0.012, by - 0.012, by + bh + 0.012, '');
      for (const q of [0.18, 0.82]) { const pp = pa + (pb - pa) * q; tg.abox(axis, bp - 0.006, bp + 0.006, pp - 0.006, pp + 0.006, by + bh, CEIL, 'y-y+'); }
      plates.push({ text: o.door.plate, room: corr, quads });
    }
  }

  // every sign in the building shares one texture
  if (plates.length && typeof document !== 'undefined') {
    const cols = 2, cw = 512, ch = plates.length > 24 ? 64 : 80, rowsN = Math.floor(1024 / ch);
    const canvas = document.createElement('canvas');
    canvas.width = 1024; canvas.height = 1024;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#d9d6c4';
    ctx.fillRect(0, 0, 1024, 1024);
    const cells = new Map();
    let n = 0;
    for (const p of plates) {
      let cell = cells.get(p.text);
      if (cell === undefined && n < cols * rowsN) {
        cell = n++;
        cells.set(p.text, cell);
        const x = (cell % cols) * cw, y = Math.floor(cell / cols) * ch;
        let t = null;
        try {
          t = makeTextTexture([{ text: p.text.replace(/\s{2,}/g, '   '), bold: true }], { w: cw, h: ch, style: 'sign_dark', grime: 0.5, seed: 31 + cell });
          ctx.drawImage(t.image, x, y, cw, ch);
        } catch (err) {
          ctx.fillStyle = '#1d2a25'; ctx.fillRect(x, y, cw, ch);
          ctx.fillStyle = '#e8e6d8'; ctx.font = 'bold 34px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(p.text, x + cw / 2, y + ch / 2, cw - 30);
        }
        if (t) t.dispose();
      }
      if (cell === undefined) continue;
      const x = (cell % cols) * cw, y = Math.floor(cell / cols) * ch, pad = 1.5;
      p.uv = [(x + pad) / 1024, 1 - (y + ch - pad) / 1024, (x + cw - pad) / 1024, 1 - (y + pad) / 1024];
    }
    const atlas = new THREE.CanvasTexture(canvas);
    atlas.colorSpace = THREE.SRGBColorSpace;
    atlas.anisotropy = 4;
    atlas.name = 'level:signs';
    M.signs = mat('paper').clone();
    M.signs.name = 'level:signs';
    M.signs.map = atlas;
    M.signs.side = THREE.FrontSide;
    if ('roughness' in M.signs) M.signs.roughness = 0.55;
    for (const p of plates) if (p.uv) for (const q of p.quads) q(geoFor(p.room, M.signs), p.uv);
  }

  /* ----------------------------------------- Room 9's outer door extras */

  const props = new Map();
  const propIds = new Set(PROPS.filter((p) => p.id).map((p) => p.id));
  const parts = [];              // every prop the level looks after
  const partOf = new Map();      // group → part
  const loose = [];              // parts that are free objects (never / no longer in a room batch)
  const updaters = [];           // { part, fn }
  const byEntry = new Map();     // PROPS entry → group
  const snapOf = (g) => ({ px: g.position.x, py: g.position.y, pz: g.position.z, qx: g.quaternion.x, qy: g.quaternion.y, qz: g.quaternion.z, qw: g.quaternion.w,
    sx: g.scale.x, sy: g.scale.y, sz: g.scale.z, visible: g.visible, parent: g.parent });
  const sameSnap = (s, g) => s.px === g.position.x && s.py === g.position.y && s.pz === g.position.z && s.qx === g.quaternion.x && s.qy === g.quaternion.y &&
    s.qz === g.quaternion.z && s.qw === g.quaternion.w && s.sx === g.scale.x && s.sy === g.scale.y && s.sz === g.scale.z && s.visible === g.visible && s.parent === g.parent;
  {
    const door = doors.get('d_9_outer');
    if (door) {
      const o = door._op, st = door._style, lw = door._lw, leaf = door._leaves[0];
      // an Estates hasp and padlock across the latch edge, hall side
      const tmp = new THREE.Group();
      const zs = leaf.zA, zf = zs * (st.th / 2);
      const add = (g, m, x, y, z) => { const mesh = new THREE.Mesh(g, m); mesh.position.set(x, y, zf + zs * z); tmp.add(mesh); return mesh; };
      add(new THREE.BoxGeometry(0.15, 0.04, 0.005), M.steel, lw - 0.085, 1.32, 0.0025);
      add(new THREE.BoxGeometry(0.02, 0.05, 0.02), M.steel, lw - 0.03, 1.32, 0.01);
      add(new THREE.BoxGeometry(0.046, 0.05, 0.022), M.brass, lw - 0.03, 1.262, 0.024);
      add(new THREE.TorusGeometry(0.014, 0.004, 5, 10, Math.PI), M.steel, lw - 0.03, 1.287, 0.024);
      for (const m of mergeLocal(tmp)) { m.castShadow = true; leaf.pivot.add(m); }
      // DOC-02, taped to the door
      if (!propIds.has('r9_sign') && typeof document !== 'undefined') {
        let t = null;
        try {
          t = makeTextTexture([
            { text: 'SIDE ROOM 9 \u2014 CLOSED', bold: true, size: 0.085, color: '#7a1712', align: 'center' },
            { text: '', size: 0.02 },
            { text: 'ASBESTOS-CONTAINING MATERIALS', bold: true, size: 0.056, align: 'center' },
            { text: '', size: 0.02 },
            { text: 'NO ENTRY', bold: true, size: 0.2, align: 'center' },
            { text: '', size: 0.02 },
            { text: 'Estates Dept.', size: 0.07, align: 'center' },
            { text: 'Closed three years ago this month.', size: 0.05, italic: true, align: 'center' },
          ], { w: 512, h: 384, style: 'paper', grime: 0.7, seed: 9 });
        } catch (err) { console.warn('[level] could not draw the Room 9 notice', err); }
        if (t) {
          const m = mat('paper').clone();
          m.name = 'level:r9_sign'; m.map = t; m.side = THREE.FrontSide;
          const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.33).rotateY(Math.PI), m);
          sign.name = 'r9_sign';
          sign.userData.dynamic = true;
          door.mount(sign, { side: 'a', x: lw / 2 - 0.02, y: 1.52, off: 0.003 });
          sign.rotation.z = -0.035;
          props.set('r9_sign', sign);
        }
      }
      // the empty call-lamp bracket above the frame, hall side
      const ra = rooms.get(door.a), s = -o.nb, g = geoFor(ra, M.steel), face = o.c + s * HT, y = DOOR_H + st.frame + 0.07;
      g.abox(o.axis, o.p - 0.035, o.p + 0.035, face, face + s * 0.006, y, y + 0.11, '');
      g.abox(o.axis, o.p - 0.009, o.p + 0.009, face, face + s * 0.12, y + 0.075, y + 0.093, '');
      g.abox(o.axis, o.p - 0.009, o.p + 0.009, face + s * 0.102, face + s * 0.12, y + 0.02, y + 0.075, '');
    }
  }

  /* --------------------------------------------------------- wall lookup */

  const faceBoxes = wallBoxes.concat(lintelBoxes);
  /**
   * The nearest wall face to (x, z) within maxDist: where a wall-mounted thing should sit and the yaw that
   * turns its −Z (front) into the room. Returns { x, z, yaw, nx, nz, dist } or null.
   */
  function snapToWall(x, z, maxDist = 0.35, room = null) {
    const rm = typeof room === 'string' ? rooms.get(room) : room;
    let best = null, bd = maxDist;
    const consider = (fx, fz, nx, nz, d) => {
      if (d >= bd) return;
      if (rm && !rm.contains(fx + nx * 0.05, fz + nz * 0.05)) return;       // that face looks into another room
      bd = d;
      best = { x: fx, z: fz, nx, nz, yaw: Math.atan2(-nx, -nz), dist: d };
    };
    for (let i = 0; i < faceBoxes.length; i++) {
      const b = faceBoxes[i];
      const dx = x < b.minX ? b.minX - x : x > b.maxX ? x - b.maxX : 0;
      const dz = z < b.minZ ? b.minZ - z : z > b.maxZ ? z - b.maxZ : 0;
      if (dx > 0 && dz > 0) continue;
      if (dx === 0 && dz === 0) {
        // inside the wall: either long face will do (the room hint decides), nearest first
        if (b.axis === 'x') { consider(x, b.c - HT, 0, -1, (z - (b.c - HT)) * 0.5); consider(x, b.c + HT, 0, 1, ((b.c + HT) - z) * 0.5 + 1e-6); }
        else { consider(b.c - HT, z, -1, 0, (x - (b.c - HT)) * 0.5); consider(b.c + HT, z, 1, 0, ((b.c + HT) - x) * 0.5 + 1e-6); }
      } else if (dx > 0) consider(x < b.minX ? b.minX : b.maxX, z, x < b.minX ? -1 : 1, 0, dx);
      else consider(x, z < b.minZ ? b.minZ : b.maxZ, 0, z < b.minZ ? -1 : 1, dz);
    }
    return best;
  }

  /* -------------------------------------------------------------- lights */

  const lights = new Map();
  const fixtureRecs = [];        // { f, room, last, base, apply(v) }
  const glowQuads = new Map();   // room → [{ c: 12 numbers, uv: 4, rec, gain }]
  let glowTex = null, spriteTex = null, streakTex = null;
  const R_TUBE = [2, 2, 254, 126], R_HALO = [2, 130, 126, 254], R_POOL = [130, 130, 254, 254];

  function makeGlowTextures() {
    if (typeof document === 'undefined') return;
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const x = c.getContext('2d');
    x.clearRect(0, 0, 256, 256);
    x.fillStyle = '#000';
    x.fillRect(0, 0, 256, 128);
    try { x.drawImage(tex('emissive_panel').image, 0, 0, 256, 128); } catch { x.fillStyle = '#fff'; x.fillRect(8, 8, 240, 112); }
    const radial = (cx, cy, r, stops) => {
      const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
      for (const [o, a] of stops) g.addColorStop(o, 'rgba(255,255,255,' + a + ')');
      x.fillStyle = g;
      x.fillRect(cx - r, cy - r, r * 2, r * 2);
    };
    radial(64, 192, 62, [[0, 0.85], [0.25, 0.42], [0.55, 0.12], [1, 0]]);
    radial(192, 192, 62, [[0, 0.7], [0.4, 0.34], [0.75, 0.07], [1, 0]]);
    glowTex = new THREE.CanvasTexture(c);
    glowTex.colorSpace = THREE.SRGBColorSpace;
    glowTex.name = 'level:glow';

    const s = document.createElement('canvas');
    s.width = s.height = 64;
    const sx = s.getContext('2d');
    const g = sx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.12, 'rgba(255,255,255,0.62)'); g.addColorStop(0.4, 'rgba(255,255,255,0.14)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    sx.fillStyle = g;
    sx.fillRect(0, 0, 64, 64);
    spriteTex = new THREE.CanvasTexture(s);
    spriteTex.colorSpace = THREE.SRGBColorSpace;
    spriteTex.name = 'level:sprite';

    const k = document.createElement('canvas');
    k.width = 32; k.height = 128;
    const kx = k.getContext('2d');
    const img = kx.createImageData(32, 128);
    for (let py = 0; py < 128; py++) {
      for (let px = 0; px < 32; px++) {
        const u = (px + 0.5) / 32 * 2 - 1, v = (py + 0.5) / 128;     // v = 0 at the lamp end
        const a = Math.exp(-u * u * 3.2) * Math.pow(1 - v, 1.6) * Math.min(1, v * 14);
        const i = (py * 32 + px) * 4;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
        img.data[i + 3] = Math.round(255 * a);
      }
    }
    kx.putImageData(img, 0, 0);
    streakTex = new THREE.CanvasTexture(k);
    streakTex.colorSpace = THREE.SRGBColorSpace;
    streakTex.name = 'level:streak';
  }
  makeGlowTextures();

  // light sources carry further through the murk than lit surfaces do
  const thinFog = (m) => {
    m.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <fog_fragment>',
        '#ifdef USE_FOG\n#ifdef FOG_EXP2\n gl_FragColor.rgb *= exp( - fogDensity * fogDensity * vFogDepth * vFogDepth * 0.3 );\n#else\n gl_FragColor.rgb *= 1.0 - smoothstep( fogNear, fogFar, vFogDepth );\n#endif\n#endif');
    };
    m.customProgramCacheKey = () => 'level-thinfog';
    return m;
  };
  M.glow = thinFog(new THREE.MeshBasicMaterial({ map: glowTex, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: true }));
  M.glow.name = 'level:glow';

  const uvRect = (r) => [r[0] / 256, 1 - r[3] / 256, r[2] / 256, 1 - r[1] / 256];   // u0, v0, u1, v1
  function addGlow(room, rec, corners, region, gain) {
    let list = glowQuads.get(room);
    if (!list) glowQuads.set(room, (list = []));
    list.push({ c: corners, uv: uvRect(region), rec, gain });
  }

  function makeSprite(color, size, fog = true) {
    const m = new THREE.SpriteMaterial({ map: spriteTex, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog });
    if (fog) thinFog(m);
    const s = new THREE.Sprite(m);
    s.scale.set(size, size, 1);
    s.userData.dynamic = true;
    s.visible = false;
    return s;
  }
  const nearProp = (l, test, radius) => {
    let best = null, bd = radius;
    for (const p of PROPS) {
      if (!test(p)) continue;
      const d = Math.hypot(p.x - l.x, p.z - l.z);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  };
  const linked = [];     // { entry, rec } — a dresser's prop that this fixture should drive
  const driveProp = (group, v) => {
    const api = group && group.userData && group.userData.api;
    if (!api) return;
    try {
      if (api.setLevel) api.setLevel(v);
      else if (api.setOn) api.setOn(v > 0.05);
      else if (api.setState) api.setState(v > 0.05 ? 'red' : 'off');
    } catch (err) { warnOnce('drive:' + (group.userData.type || '?'), 'a light prop api threw: ' + err.message); }
  };

  for (const l of LIGHTS) {
    const room = rooms.get(l.room);
    if (!room) { warnOnce('light:' + l.id, 'light ' + l.id + ' names an unknown room'); continue; }
    const kind = l.kind || 'panel';
    const color = new THREE.Color(l.color !== undefined ? l.color : 0xdfffe8);
    let x = l.x, z = l.z, y = CEIL - 0.28;
    const alongX = room.w >= room.d;
    if (kind === 'panel') {
      // sit in the ceiling grid: two tiles long, one wide
      const sa = (v) => Math.round(v / 0.6) * 0.6, sc = (v) => (Math.floor(v / 0.6) + 0.5) * 0.6;
      x = alongX ? sa(x) : sc(x); z = alongX ? sc(z) : sa(z);
      const hl = alongX ? PANEL_L / 2 : PANEL_W / 2, hw = alongX ? PANEL_W / 2 : PANEL_L / 2;
      x = clamp(x, room.x + HT + hl + 0.05, room.x1 - HT - hl - 0.05);
      z = clamp(z, room.z + HT + hw + 0.05, room.z1 - HT - hw - 0.05);
    } else if (kind === 'lamp') y = 1.25;
    else if (kind === 'red') y = 2.5;
    else if (kind === 'exit') y = 2.32;
    else if (kind === 'bulb') y = CEIL - 0.42;

    const f = fixtureApi.addFixture({
      pos: { x, y, z }, color, intensity: l.intensity !== undefined ? l.intensity : 1,
      distance: l.distance !== undefined ? l.distance : 9, room: room.id, on: l.on !== false, broken: !!l.broken, kind,
    });
    f.id = l.id; f.kind = kind; f.base = f.intensity; f.data = l;
    if (l.id) lights.set(l.id, f);
    room.lights.push(f);
    const rec = { f, room, last: -1, base: f.intensity || 1, parts: [], apply: null, sprite: null, extra: null };
    fixtureRecs.push(rec);
    const lin = clamp(Math.pow(clamp(rec.base, 0.2, 1.4), 0.6), 0.5, 1.15);

    if (kind === 'panel') {
      const own = nearProp(l, (p) => p.type === 'ceiling_light', 0.7);
      if (own) { linked.push({ entry: own, rec }); continue; }
      const hl = alongX ? PANEL_L / 2 : PANEL_W / 2, hw = alongX ? PANEL_W / 2 : PANEL_L / 2;
      geoFor(room, M.cream).box(x - hl, x + hl, CEIL - 0.022, CEIL + 0.01, z - hw, z + hw, 'y+');
      // lit diffuser, a halo on the ceiling tiles around it, a pool on the lino below
      const il = hl - 0.035, iw = hw - 0.035, yd = CEIL - 0.0245;
      const tubeUv = alongX ? null : 'rot';
      addGlow(room, rec, { pts: [x - il, yd, z - iw, x + il, yd, z - iw, x + il, yd, z + iw, x - il, yd, z + iw], n: [0, -1, 0], rot: tubeUv }, R_TUBE, 2.5 * lin);
      const al = hl + 0.75, aw = hw + 0.75, yh = CEIL - 0.006;
      addGlow(room, rec, { pts: [x - al, yh, z - aw, x + al, yh, z - aw, x + al, yh, z + aw, x - al, yh, z + aw], n: [0, -1, 0] }, R_HALO, 0.3 * lin);
      const pl = alongX ? 2.3 : 1.9, pw = alongX ? 1.9 : 2.3;
      addGlow(room, rec, { pts: [x - pl, 0.013, z - pw, x + pl, 0.013, z - pw, x + pl, 0.013, z + pw, x - pl, 0.013, z + pw], n: [0, 1, 0] }, R_POOL, 0.085 * lin);
      continue;
    }

    if (kind === 'lamp') {
      const own = nearProp(l, (p) => /lamp/.test(p.type) && !/call_lamp|in_use_lamp|lamp_box/.test(p.type), 0.9);
      if (own) linked.push({ entry: own, rec });
      else {
        // nobody dressed this lamp: a plain standard lamp so the light has a source
        const g = new THREE.Group();
        g.name = 'lamp:' + l.id;
        const base = new THREE.Mesh(cyl(0.15, 0.025, 14, 'y'), M.trim); base.position.set(x, 0.0125, z);
        const pole = new THREE.Mesh(cyl(0.012, 1.2, 6, 'y'), M.steel); pole.position.set(x, 0.62, z);
        const shadeMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
        const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.18, 0.22, 14, 1, true), shadeMat);
        shadeMat.side = THREE.DoubleSide;
        shade.position.set(x, y, z); shade.userData.dynamic = true;
        g.add(base, pole, shade);
        room.group.add(g);
        room.parts.push(bakePart(g, room, null));
        const warm = color.clone();
        rec.parts.push((v) => shadeMat.color.copy(warm).multiplyScalar(0.06 + 1.5 * v));
        world.addBox({ minX: x - 0.14, maxX: x + 0.14, minZ: z - 0.14, maxZ: z + 0.14, minY: 0, maxY: 1.4, tag: 'prop', sight: false });
      }
      const sp = makeSprite(color, 1.5);
      sp.position.set(x, y + 0.02, z);
      room.group.add(sp);
      rec.sprite = sp; rec.spriteGain = 0.55;
      continue;
    }

    if (kind === 'red') {
      const wallHit = snapToWall(x, z, 0.6, room);
      const nx = wallHit ? wallHit.nx : -1, nz = wallHit ? wallHit.nz : 0;
      const fx = wallHit ? wallHit.x : x, fz = wallHit ? wallHit.z : z;
      const ownBox = (l.id === 'R9_in_use' && PROPS.find((p) => p.id === 'r9_lamp_box')) || nearProp(l, (p) => p.type === 'in_use_lamp' || /lamp_box/.test(p.type), 1.0);
      if (ownBox) linked.push({ entry: ownBox, rec });
      else {
        // the IN USE lamp: a steel box on the wall with a red dome
        const sg = geoFor(room, M.steel);
        const bx0 = Math.min(fx, fx + nx * 0.07) - (nz ? 0.085 : 0), bx1 = Math.max(fx, fx + nx * 0.07) + (nz ? 0.085 : 0);
        const bz0 = Math.min(fz, fz + nz * 0.07) - (nx ? 0.085 : 0), bz1 = Math.max(fz, fz + nz * 0.07) + (nx ? 0.085 : 0);
        sg.box(bx0, bx1, y - 0.075, y + 0.075, bz0, bz1, '');
        const dome = new THREE.Mesh(new THREE.SphereGeometry(0.052, 12, 8), M.lampDark);
        dome.scale.set(nx ? 0.7 : 1, 1, nz ? 0.7 : 1);
        dome.position.set(fx + nx * 0.075, y, fz + nz * 0.075);
        dome.userData.dynamic = true;
        dome.name = 'r9_lamp_dome';
        dome.userData.api = { setLevel() {}, setOn() {}, setState() {} };   // it simply follows its fixture
        room.group.add(dome);
        if (l.id === 'R9_in_use') props.set('r9_lamp_box', dome);
        rec.parts.push((v) => { dome.material = v > 0.04 ? M.redLit : M.lampDark; });
      }
      // seen from the far end of the hall: a hard red point and its reflection lying on the lino
      const sp = makeSprite(color, 1.25, false);
      sp.position.set(fx + nx * 0.16, y, fz + nz * 0.16);
      room.group.add(sp);
      rec.sprite = sp; rec.spriteGain = 1.6;
      const len = 9, half = 0.42;
      const sm = new THREE.MeshBasicMaterial({ map: streakTex, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
      const sgeo = new Geo();
      // v = 0 at the lamp end
      const ax = fx + nx * 0.25, az = fz + nz * 0.25, bx = fx + nx * (0.25 + len), bz = fz + nz * (0.25 + len);
      const tx = -nz * half, tz = nx * half;
      sgeo.quad([ax - tx, 0.014, az - tz, ax + tx, 0.014, az + tz, bx + tx, 0.014, bz + tz, bx - tx, 0.014, bz - tz], 0, 1, 0, [0, 1, 1, 1, 1, 0, 0, 0]);
      const streak = new THREE.Mesh(sgeo.geometry(), sm);
      streak.name = 'streak:' + l.id; streak.userData.dynamic = true; streak.visible = false; streak.renderOrder = 4;
      room.group.add(streak);
      rec.parts.push((v) => { streak.visible = v > 0.01; rec.streakV = v; });
      // per frame while lit: a little stronger the further away it is seen from
      rec.beacon = (dist) => {
        const far = clamp01((dist - 6) / 30);
        sm.color.copy(color).multiplyScalar((0.4 + 1.1 * far) * (rec.streakV || 0));
        const sc = 1.1 + 0.9 * far;
        sp.scale.set(sc, sc, 1);
      };
      continue;
    }

    if (kind === 'exit') {
      const own = nearProp(l, (p) => p.type === 'exit_sign', 1.3);
      if (own) linked.push({ entry: own, rec });
      else {
        const hit = snapToWall(x, z, 0.8, room);
        const sign = makeProp('exit_sign', {});
        if (hit) { sign.position.set(hit.x, 0, hit.z); sign.rotation.y = hit.yaw; } else sign.position.set(x, 0, z);
        room.group.add(sign);
        room.parts.push(bakePart(sign, room, null));
        rec.parts.push((v) => driveProp(sign, v));
        if (hit) f.pos.set(hit.x + hit.nx * 0.3, y, hit.z + hit.nz * 0.3);
      }
      const sp = makeSprite(color, 0.9);
      sp.position.copy(f.pos);
      room.group.add(sp);
      rec.sprite = sp; rec.spriteGain = 0.35;
      continue;
    }

    if (kind === 'bulb') {
      const own = nearProp(l, (p) => p.type === 'caged_bulb', 0.9);
      if (own) linked.push({ entry: own, rec });
      else {
        // a bare bulb in a wire cage on a conduit drop
        const g = new THREE.Group();
        g.name = 'bulb:' + l.id;
        const add = (geo, m, px, py, pz) => { const mesh = new THREE.Mesh(geo, m); mesh.position.set(x + px, py, z + pz); g.add(mesh); return mesh; };
        add(cyl(0.05, 0.03, 10, 'y'), M.steel, 0, CEIL - 0.015, 0);
        add(cyl(0.012, 0.22, 6, 'y'), M.steel, 0, CEIL - 0.14, 0);
        add(cyl(0.036, 0.06, 10, 'y'), M.trim, 0, CEIL - 0.28, 0);
        for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; add(cyl(0.003, 0.2, 4, 'y'), M.steel, Math.cos(a) * 0.062, CEIL - 0.4, Math.sin(a) * 0.062); }
        add(new THREE.TorusGeometry(0.062, 0.003, 4, 12), M.steel, 0, CEIL - 0.31, 0).rotation.x = Math.PI / 2;
        add(new THREE.TorusGeometry(0.062, 0.003, 4, 12), M.steel, 0, CEIL - 0.5, 0).rotation.x = Math.PI / 2;
        const bm = new THREE.MeshBasicMaterial({ color: 0x000000 });
        const bulb = add(new THREE.SphereGeometry(0.038, 10, 8), bm, 0, CEIL - 0.4, 0);
        bulb.scale.y = 1.35; bulb.userData.dynamic = true;
        room.group.add(g);
        room.parts.push(bakePart(g, room, null));
        const warm = color.clone();
        rec.parts.push((v) => bm.color.copy(warm).multiplyScalar(0.05 + 3.2 * v));
      }
      const sp = makeSprite(color, 1.1);
      sp.position.set(x, CEIL - 0.4, z);
      room.group.add(sp);
      rec.sprite = sp; rec.spriteGain = 0.6;
      addGlow(room, rec, { pts: [x - 1.7, 0.013, z - 1.5, x + 1.7, 0.013, z - 1.5, x + 1.7, 0.013, z + 1.5, x - 1.7, 0.013, z + 1.5], n: [0, 1, 0] }, R_POOL, 0.07 * lin);
      continue;
    }
    warnOnce('lightkind:' + kind, 'unknown light kind "' + kind + '" (' + l.id + ')');
  }

  // one additive mesh per room for every glow quad in it
  for (const [room, list] of glowQuads) {
    const n = list.length;
    const pos = new Float32Array(n * 12), uv = new Float32Array(n * 8), col = new Float32Array(n * 12), idx = new Uint16Array(n * 6);
    list.forEach((q, i) => {
      pos.set(q.c.pts, i * 12);
      const [u0, v0, u1, v1] = q.uv;
      // corners run (−,−) (+,−) (+,+) (−,+); 'rot' turns the tube picture a quarter turn for panels laid along z
      uv.set(q.c.rot ? [u0, v0, u0, v1, u1, v1, u1, v0] : [u0, v0, u1, v0, u1, v1, u0, v1], i * 8);
      const b = i * 4, up = q.c.n[1] > 0;
      idx.set(up ? [b, b + 2, b + 1, b, b + 3, b + 2] : [b, b + 1, b + 2, b, b + 2, b + 3], i * 6);
      q.index = i;
      q.rec.quads = q.rec.quads || [];
      q.rec.quads.push(q);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    const ca = new THREE.BufferAttribute(col, 3);
    ca.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('color', ca);
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    const mesh = new THREE.Mesh(g, M.glow);
    mesh.name = 'glow:' + room.id;
    mesh.userData.dynamic = true;
    mesh.renderOrder = 5;
    room.group.add(mesh);
    room.glow = mesh;
  }
  for (const rec of fixtureRecs) {
    const f = rec.f, room = rec.room;
    rec.apply = (v) => {
      if (rec.quads) {
        const ca = room.glow.geometry.attributes.color, a = ca.array, c = f.color;
        for (let i = 0; i < rec.quads.length; i++) {
          const q = rec.quads[i], k = q.gain * v, o = q.index * 12;
          for (let j = 0; j < 4; j++) { a[o + j * 3] = c.r * k; a[o + j * 3 + 1] = c.g * k; a[o + j * 3 + 2] = c.b * k; }
        }
        ca.needsUpdate = true;
      }
      if (rec.sprite) {
        rec.sprite.visible = v > 0.01;
        rec.sprite.material.color.copy(f.color).multiplyScalar(rec.spriteGain * v);
      }
      for (let i = 0; i < rec.parts.length; i++) rec.parts[i](v);
    };
  }

  /* --------------------------------------------------------------- props */

  function buildProp(type, opts) {
    let g = null;
    try {
      if (PROP_TYPES.includes(type)) g = makeProp(type, opts || {});
      else if (P2 && typeof P2.makeProp2 === 'function') g = P2.makeProp2(type, opts || {});
    } catch (err) { console.error('[level] prop "' + type + '" failed to build', err); g = null; }
    if (!g || !g.isObject3D) {
      warnOnce('prop:' + type, 'unknown prop type "' + type + '" (grey box)');
      g = new THREE.Group();
      const m = new THREE.Mesh(cachedGeo('fallback', () => { const b = new THREE.BoxGeometry(0.3, 0.3, 0.3); b.translate(0, 0.15, 0); return b; }), mat('concrete'));
      g.add(m);
      g.userData = { type: String(type), collider: null, missing: true };
    }
    if (!g.userData) g.userData = {};
    return g;
  }
  const isWallProp = (type, g, entry) => {
    if (entry && entry.snap === false) return false;
    if (entry && (entry.wall || entry.snap === 'wall')) return true;
    const info = PROP_INFO[type] || (P2 && P2.PROP2_INFO && P2.PROP2_INFO[type]) || null;
    return !!(info && info.place === 'wall') || g.userData.place === 'wall';
  };

  /** World-space footprint of a prop's collider. */
  function colliderExtents(g, col, out = {}) {
    g.updateWorldMatrix(true, false);
    const e = g.matrixWorld.elements;
    const px = e[12], py = e[13], pz = e[14];
    // |rotation| of the local x and z axes projected on the floor
    const ax = Math.abs(e[0]), az = Math.abs(e[2]), bx = Math.abs(e[8]), bz = Math.abs(e[10]);
    let hx = (ax * col.w + bx * col.d) / 2, hz = (az * col.w + bz * col.d) / 2;
    // a box turned well off the axes: shave the corners of its bounding square a little
    const skew = Math.min(ax, az) / Math.max(ax, az, 1e-6);
    if (skew > 0.2) { hx *= 1 - 0.18 * skew; hz *= 1 - 0.18 * skew; }
    out.minX = px - hx; out.maxX = px + hx; out.minZ = pz - hz; out.maxZ = pz + hz;
    out.minY = py; out.maxY = py + (col.h || 1);
    return out;
  }
  /**
   * Take a placed object's static meshes out of the graph and remember them for the room batch.
   * The object itself (with its animated children) stays where it is. → part
   */
  function bakePart(g, room, id) {
    g.updateWorldMatrix(true, true);
    const meshes = collectStatic(g), mats = [], parents = [];
    for (const m of meshes) { mats.push(m.matrixWorld.clone()); parents.push(m.parent); }
    for (const m of meshes) m.removeFromParent();
    const part = { group: g, id, room, roomId: room.id, baked: true, meshes, mats, parents, snap: null, box: null, col: null, holder: null, removed: false };
    part.snap = snapOf(g);
    partOf.set(g, part);
    room.dirty = true;
    return part;
  }
  function makeLoose(part) {
    const holder = new THREE.Group();
    holder.name = 'hold:' + (part.id || part.group.userData.type || 'prop');
    looseRoot.add(holder);
    part.holder = holder;
    if (part.group.parent === part.room.group || !part.group.parent) holder.add(part.group);
    part.snap = null;
    loose.push(part);
  }
  /** A baked prop has been touched: give it its meshes back and let it go. */
  function promote(part) {
    if (!part.baked) return;
    part.baked = false;
    for (let i = 0; i < part.meshes.length; i++) part.parents[i].add(part.meshes[i]);
    part.meshes = []; part.mats = []; part.parents = [];
    const i = part.room.parts.indexOf(part);
    if (i >= 0) part.room.parts.splice(i, 1);
    part.room.dirty = true;
    makeLoose(part);
  }

  function registerProp(g, entry, room, { bake }) {
    const id = entry.id || null;
    const col = g.userData.collider || null;
    let part;
    room.group.add(g);
    if (bake && !g.userData.dynamic) {
      part = bakePart(g, room, id);
      room.parts.push(part);
      if (!id && typeof g.userData.update !== 'function') {
        let alive = false;
        g.traverse((o) => { if (o !== g && (o.isMesh || o.isSprite || o.isLine || o.isPoints || o.isLight)) alive = true; });
        if (!alive) g.removeFromParent();
      }
    } else {
      part = { group: g, id, room, roomId: room.id, baked: false, meshes: [], mats: [], parents: [], snap: null, box: null, col: null, holder: null, removed: false };
      partOf.set(g, part);
      makeLoose(part);
    }
    part.entry = entry;
    if (col && col.w > 0 && col.d > 0) {
      part.col = col;
      part.box = world.addBox({ ...colliderExtents(g, col), tag: 'prop', sight: col.sight !== false, owner: g });
      part.boxSnap = snapOf(g);
    }
    if (typeof g.userData.update === 'function') updaters.push({ part, fn: g.userData.update });
    if (id) {
      if (props.has(id)) warnOnce('dupe:' + id, 'duplicate prop id "' + id + '"');
      props.set(id, g);
    }
    parts.push(part);
    return part;
  }

  function placeProp(entry, { bake }) {
    if (entry.door && doors.has(entry.door)) {
      // hung on a door leaf (do-not-disturb signs, notices): swings with it, never batched
      const door = doors.get(entry.door);
      const g = buildProp(entry.type, entry.opts);
      g.name = entry.id ? 'prop:' + entry.id : 'prop:' + entry.type;
      door.mount(g, { side: entry.side || 'a', x: entry.dx, y: entry.y || 0 });
      const part = { group: g, id: entry.id || null, room: rooms.get(door.a), roomId: door.a, baked: false, meshes: [], mats: [], parents: [], snap: null, box: null, col: null, holder: null, removed: false, entry };
      partOf.set(g, part);
      parts.push(part);
      if (typeof g.userData.update === 'function') updaters.push({ part, fn: g.userData.update });
      if (entry.id) props.set(entry.id, g);
      byEntry.set(entry, g);
      return g;
    }
    const room = rooms.get(entry.room) || roomObjAt(entry.x, entry.z);
    if (!room) { warnOnce('proproom:' + (entry.id || entry.type), 'prop ' + (entry.id || entry.type) + ' is not in any room; skipped'); return null; }
    const g = buildProp(entry.type, entry.opts);
    g.position.set(entry.x || 0, entry.y || 0, entry.z || 0);
    g.rotation.y = entry.rot || 0;
    if (isWallProp(entry.type, g, entry)) {
      const hit = snapToWall(g.position.x, g.position.z, 0.3, rooms.get(entry.room) || null) || snapToWall(g.position.x, g.position.z, 0.3);
      if (hit) { g.position.x = hit.x; g.position.z = hit.z; g.rotation.y = hit.yaw; }
    }
    g.name = g.name || (entry.id ? 'prop:' + entry.id : 'prop:' + entry.type);
    registerProp(g, entry, room, { bake });
    byEntry.set(entry, g);
    return g;
  }

  for (const entry of PROPS) {
    if (!entry || !entry.type) continue;
    placeProp(entry, { bake: true });
  }
  // badge readers by the handle, on the `a` side
  for (const door of doorList) {
    const d = door.data;
    if (!d.reader || props.has('reader_' + d.id)) continue;
    const o = door._op, leaf = door._leaves[0];
    const an = LATCH_ANCHOR[d.id] && ANCHORS[LATCH_ANCHOR[d.id]];
    const s = -o.nb, face = o.c + s * (HT + 0.02);
    let along;
    if (an) along = o.axis === 'x' ? an.x : an.z;
    else if (d.kind === 'double') along = (o.axis === 'x' ? (o.nb > 0 ? o.a0 - 0.32 : o.a1 + 0.32) : (o.nb > 0 ? o.a1 + 0.32 : o.a0 - 0.32));
    else along = leaf.dir > 0 ? o.a1 + 0.3 : o.a0 - 0.3;
    const x = o.axis === 'x' ? along : face, z = o.axis === 'x' ? face : along;
    placeProp({ id: 'reader_' + d.id, type: 'badge_reader', room: d.a, x, z, rot: 0, y: 0, wall: true, opts: {} }, { bake: true });
  }
  for (const lk of linked) {
    const g = byEntry.get(lk.entry);
    if (g) lk.rec.parts.push((v) => driveProp(g, v));
  }

  /* ------------------------------------------------------ ambient grime */

  {
    const sprinkle = { corridor: { holes: 0.05, stains: 0.045, scuffs: 0.05 }, bay: { holes: 0, stains: 0.025, scuffs: 0 }, room: { holes: 0, stains: 0.03, scuffs: 0 } };
    for (const room of roomList) {
      const sp = sprinkle[room.kind] || (room.kind === 'lift' || room.kind === 'room9' ? null : sprinkle.room);
      if (!sp || room.data.ceiling === 'ceiling_bare') continue;
      let h = 7;
      for (let i = 0; i < room.id.length; i++) h = (h * 31 + room.id.charCodeAt(i)) >>> 0;
      const rng = makeRng(h), area = room.w * room.d;
      const tmp = new THREE.Group();
      const panelsNear = (x, z, r) => room.lights.some((f) => Math.abs(f.pos.x - x) < r + 0.7 && Math.abs(f.pos.z - z) < r + 0.7);
      const tile = (v) => (Math.floor(v / 0.6) + 0.5) * 0.6;
      const put = (name, w, hh, x, y, z, up, rot) => {
        const m = decal(name, w, hh);
        m.position.set(x, y, z);
        m.rotation.set(up ? -Math.PI / 2 : Math.PI / 2, 0, rot || 0);
        tmp.add(m);
      };
      for (let i = 0, n = Math.round(area * sp.holes); i < n; i++) {
        const x = tile(rng.range(room.x + 0.5, room.x1 - 0.5)), z = tile(rng.range(room.z + 0.5, room.z1 - 0.5));
        if (panelsNear(x, z, 0.3) || x < room.x + 0.4 || x > room.x1 - 0.4 || z < room.z + 0.4 || z > room.z1 - 0.4) continue;
        put('ceiling_hole', 0.6, 0.6, x, CEIL - 0.004, z, false, 0);
      }
      for (let i = 0, n = Math.round(area * sp.stains); i < n; i++) {
        const s = rng.range(0.9, 1.7), x = rng.range(room.x + 0.8, room.x1 - 0.8), z = rng.range(room.z + 0.8, room.z1 - 0.8);
        if (panelsNear(x, z, s / 2)) continue;
        put('stain_ceiling', s, s, x, CEIL - 0.005, z, false, rng.range(0, 6.28));
      }
      for (let i = 0, n = Math.round(area * sp.scuffs); i < n; i++) {
        const s = rng.range(1.1, 2.0);
        put('scuffs', s, s, rng.range(room.x + 0.9, room.x1 - 0.9), 0.006, rng.range(room.z + 0.9, room.z1 - 0.9), true, rng.range(0, 6.28));
      }
      if (tmp.children.length) {
        room.group.add(tmp);
        room.parts.push(bakePart(tmp, room, null));
        tmp.removeFromParent();
      }
    }
  }

  /* ------------------------------------------------------ room batching */

  for (const room of roomList) {
    for (const [material, geo] of room.shell) {
      if (geo.empty) continue;
      const m = new THREE.Mesh(geo.geometry(), material);
      const flat = material === floorMatOf(room.data) || material === ceilMatOf(room.data);
      m.userData.noCast = flat || material === M.signs;
      room.shellMeshes.push(m);
    }
    room.shell = null;
  }

  // Untextured, opaque, non-metal paints and plastics differ only in colour: in a batch they all become ONE
  // vertex-coloured material (two on medium / high: glossy and matt), which is where most of a dressed room's
  // draw calls would otherwise go.
  const flatMats = new Map();
  const stockCompile = THREE.Material.prototype.onBeforeCompile;
  function flatFor(m) {
    if (!m || Array.isArray(m) || !(m.isMeshStandardMaterial || m.isMeshLambertMaterial) || m.isMeshPhysicalMaterial) return null;
    if (m.map || m.alphaMap || m.emissiveMap || m.normalMap || m.bumpMap || m.roughnessMap || m.metalnessMap || m.envMap || m.aoMap || m.lightMap) return null;
    if (m.transparent || m.opacity < 1 || m.alphaTest > 0 || m.wireframe || m.polygonOffset || !m.depthTest || !m.depthWrite) return null;
    if ((m.metalness || 0) > 0.05 || (m.emissive && (m.emissive.r + m.emissive.g + m.emissive.b) > 0)) return null;
    if (m.onBeforeCompile !== stockCompile || m.flatShading || m.userData.keep) return null;
    const gloss = m.isMeshStandardMaterial && m.roughness < 0.6;
    const key = (m.isMeshLambertMaterial ? 'L' : gloss ? 'G' : 'M') + m.side;
    let f = flatMats.get(key);
    if (!f) {
      f = m.clone();
      f.name = 'level:flat:' + key;
      f.color.set(0xffffff);
      f.vertexColors = true;
      if ('roughness' in f) f.roughness = gloss ? 0.45 : 0.88;
      flatMats.set(key, f);
    }
    return f;
  }
  function tinted(geo, color) {
    const g = new THREE.BufferGeometry();
    for (const k of ['position', 'normal', 'uv']) if (geo.attributes[k]) g.setAttribute(k, geo.attributes[k]);
    if (geo.index) g.setIndex(geo.index);
    const n = geo.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = color.r; a[i * 3 + 1] = color.g; a[i * 3 + 2] = color.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return g;
  }

  function rebuildRoom(room) {
    room.dirty = false;
    if (room.merged) {
      room.merged.traverse((o) => { if (o.isMesh && o.userData.merged) o.geometry.dispose(); });
      room.merged.removeFromParent();
      room.merged = null;
    }
    const tmp = new THREE.Group();
    const proxy = (src, matrix) => {
      let flat = flatFor(src.material), geo = src.geometry;
      if (flat) {
        const sm = src.material, hasCol = !!geo.attributes.color;
        // already vertex-coloured paint (props2): usable as it is when the material itself is white
        if (sm.vertexColors && hasCol) { if (sm.color.r < 0.999 || sm.color.g < 0.999 || sm.color.b < 0.999) flat = null; }
        else geo = tinted(geo, sm.color);
      }
      const p = new THREE.Mesh(geo, flat || src.material);
      p.matrixAutoUpdate = false;
      if (matrix) p.matrix.copy(matrix);
      p.castShadow = !src.material.transparent && src.userData.noCast !== true; p.receiveShadow = true; p.renderOrder = src.renderOrder;
      tmp.add(p);
    };
    for (const m of room.shellMeshes) proxy(m, null);
    for (const part of room.parts) for (let i = 0; i < part.meshes.length; i++) proxy(part.meshes[i], part.mats[i]);
    const merged = mergeStatic(tmp);
    merged.name = 'batch:' + room.id;
    room.group.add(merged);
    room.merged = merged;
  }
  for (const room of roomList) rebuildRoom(room);

  /* ------------------------------------------------------------- portals */

  for (const o of plan.ops) {
    const ra = o.ra && rooms.get(o.ra.id), rb = o.rb && rooms.get(o.rb.id);
    if (!ra || !rb) continue;
    const door = doors.get(o.id) || null;
    const mk = (a0, a1) => (o.axis === 'x' ? { x0: a0, z0: o.c, x1: a1, z1: o.c } : { x0: o.c, z0: a0, x1: o.c, z1: a1 });
    const seg = mk(o.a0, o.a1);
    let glass = null;
    if (door && door.seeThrough) {
      // what can be seen through the panes while it is shut
      let g0 = Infinity, g1 = -Infinity;
      for (const l of door._leaves) {
        const gs = glassSpec(door.glass, l.lw);
        const e0 = gs.type === 'rect' ? gs.x0 : gs.cx - gs.r, e1 = gs.type === 'rect' ? gs.x1 : gs.cx + gs.r;
        g0 = Math.min(g0, l.hingeA + l.dir * e0, l.hingeA + l.dir * e1);
        g1 = Math.max(g1, l.hingeA + l.dir * e0, l.hingeA + l.dir * e1);
      }
      glass = mk(g0 - 0.02, g1 + 0.02);
      glass.limit2 = Math.pow(door.glass === 'panel' ? 16 : door.glass === 'porthole' ? 20 : 22, 2);
    }
    const pair = { busy: false };
    ra.portals.push({ ...seg, glass, to: rb, door, pair, mx: door ? door.pos.x : 0, mz: door ? door.pos.z : 0 });
    rb.portals.push({ ...seg, glass, to: ra, door, pair, mx: door ? door.pos.x : 0, mz: door ? door.pos.z : 0 });
  }

  /* -------------------------------------------------------------- anchors */

  const anchors = new Map();
  for (const [name, a] of Object.entries(ANCHORS)) anchors.set(name, { pos: new THREE.Vector3(a.x, 0, a.z), yaw: a.yaw || 0 });
  const bounds = world.bounds();
  const centreAnchor = { pos: new THREE.Vector3(ANCHORS.h0 ? ANCHORS.h0.x : (bounds.minX + bounds.maxX) / 2, 0, ANCHORS.h0 ? ANCHORS.h0.z : (bounds.minZ + bounds.maxZ) / 2), yaw: 0 };
  const zones = new Map(ZONES.map((zn) => [zn.id, zn]));

  /* ------------------------------------------------------------------ nav */

  const nav = createNav(world, { origin: ANCHORS.spawn ? { x: ANCHORS.spawn.x, z: ANCHORS.spawn.z } : undefined });
  G.world = world;
  G.nav = nav;
  for (const door of doorList) if (door.locked || door.exterior) nav.setRegionBlocked(door.box, true);

  /* -------------------------------------------------------------- culling */

  const cull = { enabled: true, dist: CULL_DIST };
  const vis = new Uint8Array(roomList.length);
  const camPos = new THREE.Vector3();
  let camRoom = null;

  function segDist2(px, pz, p) {
    const dx = p.x1 - p.x0, dz = p.z1 - p.z0;
    let t = ((px - p.x0) * dx + (pz - p.z0) * dz) / (dx * dx + dz * dz || 1);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ex = p.x0 + dx * t - px, ez = p.z0 + dz * t - pz;
    return ex * ex + ez * ez;
  }
  function flood(room, depth, wedge, rx, rz, lx, lz, via) {
    vis[room.index] = 1;
    if (depth >= 8) return;
    const cx = camPos.x, cz = camPos.z;
    const ps = room.portals;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      if (p.pair === via || p.pair.busy) continue;
      let sg = p;
      if (p.door && !(p.door.amount > 0.004)) {
        // shut: only its glass lets the eye through, and only from near enough to make anything out
        if (!p.glass) continue;
        const ddx = p.mx - cx, ddz = p.mz - cz;
        if (ddx * ddx + ddz * ddz > p.glass.limit2) continue;
        sg = p.glass;
      }
      let nrx = rx, nrz = rz, nlx = lx, nlz = lz, nw = wedge;
      if (segDist2(cx, cz, p) > 0.36) {
        let ax = sg.x0 - cx, az = sg.z0 - cz, bx = sg.x1 - cx, bz = sg.z1 - cz;
        let cr = ax * bz - az * bx;
        if (cr < 0) { const tx = ax, tz = az; ax = bx; az = bz; bx = tx; bz = tz; cr = -cr; }
        if (cr < 1e-7) continue;                                   // seen exactly edge-on
        if (wedge) {
          if (rx * az - rz * ax < 0) { ax = rx; az = rz; }         // clip to the wedge we are looking through
          if (bx * lz - bz * lx < 0) { bx = lx; bz = lz; }
          if (ax * bz - az * bx <= 1e-9) continue;
        }
        nrx = ax; nrz = az; nlx = bx; nlz = bz; nw = true;
      }
      p.pair.busy = true;
      flood(p.to, depth + 1, nw, nrx, nrz, nlx, nlz, p.pair);
      p.pair.busy = false;
    }
  }
  function roomDist(r, x, z) {
    const dx = x < r.x ? r.x - x : x > r.x1 ? x - r.x1 : 0;
    const dz = z < r.z ? r.z - z : z > r.z1 ? z - r.z1 : 0;
    return Math.sqrt(dx * dx + dz * dz);
  }
  function updateCulling() {
    const cam = G.camera;
    if (!cam || !cull.enabled) {
      for (let i = 0; i < roomList.length; i++) roomList[i].group.visible = true;
      for (let i = 0; i < doorList.length; i++) doorList[i].group.visible = true;
      for (let i = 0; i < loose.length; i++) if (loose[i].holder) loose[i].holder.visible = true;
      camRoom = null;
      return;
    }
    cam.getWorldPosition(camPos);
    const cx = camPos.x, cz = camPos.z;
    camRoom = camPos.y > -0.5 && camPos.y < CEIL + 0.3 ? roomObjAt(cx, cz) : null;
    const camFloor = cx >= 80 ? 1 : 0;
    vis.fill(0);
    if (camRoom) flood(camRoom, 0, false, 0, 0, 0, 0, null);
    for (let i = 0; i < roomList.length; i++) {
      const r = roomList[i];
      const d = roomDist(r, cx, cz);
      let v = r.floor === camFloor && d <= cull.dist;
      if (v && camRoom) v = vis[i] === 1 || d < 0.75;
      r.group.visible = v;
    }
    for (let i = 0; i < doorList.length; i++) {
      const d = doorList[i], a = rooms.get(d.a), b = d.b ? rooms.get(d.b) : null;
      d.group.visible = a.group.visible || (!!b && b.group.visible);
    }
    for (let i = 0; i < loose.length; i++) {
      const p = loose[i];
      if (!p.holder) continue;
      const r = p.roomId ? rooms.get(p.roomId) : null;
      p.holder.visible = r ? r.group.visible : Math.hypot(p.group.position.x - cx, p.group.position.z - cz) < cull.dist;
    }
  }

  /* --------------------------------------------------------- prop upkeep */

  function syncLoose(part) {
    const g = part.group;
    const attached = g.parent !== part.holder;
    if (!attached && (!part.snap || part.snap.px !== g.position.x || part.snap.pz !== g.position.z)) {
      const r = roomObjAt(g.position.x, g.position.z);
      part.roomId = r ? r.id : null;
      part.snap = part.snap || {};
      part.snap.px = g.position.x; part.snap.pz = g.position.z;
    }
    if (!part.col) return;
    const want = g.visible && !attached && !!g.parent;
    if (!want) {
      if (part.box) { world.removeBox(part.box); part.box = null; }
      return;
    }
    if (!part.box) {
      part.box = world.addBox({ ...colliderExtents(g, part.col), tag: 'prop', sight: part.col.sight !== false, owner: g });
      part.boxSnap = snapOf(g);
    } else if (!sameSnap(part.boxSnap, g)) {
      world.updateBox(part.box, colliderExtents(g, part.col, {}));
      part.boxSnap = snapOf(g);
    }
  }
  function upkeep() {
    for (let i = 0; i < roomList.length; i++) {
      const ps = roomList[i].parts;
      for (let j = ps.length - 1; j >= 0; j--) {
        const p = ps[j];
        if (p.id && !sameSnap(p.snap, p.group)) promote(p);
      }
    }
    for (let i = 0; i < loose.length; i++) syncLoose(loose[i]);
    for (let i = 0; i < roomList.length; i++) if (roomList[i].dirty) rebuildRoom(roomList[i]);
  }
  const partVisible = (part) => {
    if (part.removed || !part.group.visible) return false;
    if (part.baked) return part.room.group.visible;
    return part.group.parent === part.holder ? part.holder.visible : true;
  };

  /* ------------------------------------------------------------ fixtures */

  function updateFixtures(force) {
    for (let i = 0; i < fixtureRecs.length; i++) {
      const rec = fixtureRecs[i];
      if (!force && !rec.room.group.visible) continue;
      const f = rec.f;
      const dim = rec.base > 0 ? Math.pow(clamp(f.intensity / rec.base, 0, 1.6), 0.8) : 1;
      const v = f.level * dim;
      if (Math.abs(v - rec.last) > 0.004 || (v === 0) !== (rec.last === 0)) { rec.last = v; rec.apply(v); }
      if (rec.beacon && v > 0) rec.beacon(Math.hypot(f.pos.x - camPos.x, f.pos.z - camPos.z));
    }
  }

  /** How lit a spot on the floor is right now, 0 (black) .. 1 (under a panel). */
  function lightAt(x, z) {
    let sum = 0;
    const here = roomObjAt(x, z);
    for (let i = 0; i < fixtureRecs.length; i++) {
      const f = fixtureRecs[i].f;
      if (f.level < 0.02) continue;
      const dx = f.pos.x - x, dz = f.pos.z - z, d = Math.sqrt(dx * dx + dz * dz), reach = f.distance * 0.85;
      if (d >= reach) continue;
      let k = 1 - d / reach;
      k = k * k * (3 - 2 * k) * f.level * clamp(f.intensity * 1.6, 0, 1.25);
      if (k < 0.01) continue;
      if (here && f.room !== here.id && !world.segmentClear(x, z, f.pos.x, f.pos.z)) continue;
      sum += k;
      if (sum >= 1) return 1;
    }
    return sum;
  }

  /* --------------------------------------------------------------- decals */

  const decals = new Set();
  function addDecal(name, o = {}) {
    const m = decal(name, o.w || 1, o.h || 1);
    const x = o.x || 0, z = o.z || 0;
    let wall = o.wall;
    if (wall) {
      let nx, nz, wx = x, wz = z;
      if (typeof wall === 'object' && (wall.nx !== undefined || wall.nz !== undefined)) { nx = wall.nx || 0; nz = wall.nz || 0; }
      else if (typeof wall === 'object' && wall.yaw !== undefined) { nx = -Math.sin(wall.yaw); nz = -Math.cos(wall.yaw); }
      else {
        const hit = snapToWall(x, z, (typeof wall === 'object' && wall.maxDist) || 0.8, o.room || null);
        if (hit) { nx = hit.nx; nz = hit.nz; wx = hit.x; wz = hit.z; } else { nx = 0; nz = 1; }
      }
      const y = o.y !== undefined && o.y > 0.05 ? o.y : (typeof wall === 'object' && wall.y) || 1.3;
      m.position.set(wx + nx * 0.004, y, wz + nz * 0.004);
      m.rotation.set(0, Math.atan2(nx, nz), o.rot || 0, 'YXZ');
    } else {
      m.position.set(x, o.y !== undefined ? o.y : 0.01, z);
      m.rotation.set(-Math.PI / 2, 0, o.rot || 0);
    }
    const room = rooms.get(o.room) || roomObjAt(m.position.x, m.position.z) || roomObjAt(x, z);
    (room ? room.group : root).add(m);
    decals.add(m);
    return m;
  }
  function removeDecal(m) {
    if (!m) return;
    decals.delete(m);
    m.removeFromParent();
  }

  /* ---------------------------------------------------------------- level */

  let clock = 0;
  const level = {
    root, world, nav, rooms, doors, props, lights, anchors, zones, beds: BEDS, cull, plan,
    anchor(name) {
      const a = anchors.get(name);
      if (a) return a;
      warnOnce('anchor:' + name, 'unknown anchor "' + name + '"');
      return centreAnchor;
    },
    roomAt,
    zoneContains(id, x, z) {
      const zn = zones.get(id);
      if (zn) return x >= zn.minX && x <= zn.maxX && z >= zn.minZ && z <= zn.maxZ;
      const r = rooms.get(id);
      if (r) return r.contains(x, z);
      warnOnce('zone:' + id, 'unknown zone "' + id + '"');
      return false;
    },
    door(id) { return doors.get(id) || null; },
    snapToWall,
    setRoomLights(roomId, on, opts) { fixtureApi.setRoom(roomId, on, opts); },
    flickerRoom(roomId, seconds, strength) { fixtureApi.flickerRoom(roomId, seconds, strength); },
    blackout(on, opts) { fixtureApi.blackout(on, opts); },
    setLight(id, on, { instant, flicker, broken } = {}) {
      const f = lights.get(id);
      if (!f) { warnOnce('light?' + id, 'unknown light "' + id + '"'); return null; }
      if (broken !== undefined) f.broken = !!broken;
      if (flicker !== undefined) f.flicker = flicker === true ? 0.6 : +flicker || 0;
      if (on !== undefined && on !== null) f.setOn(!!on, { instant: !!instant });
      return f;
    },
    lightAt,
    lampFor(id) { const g = props.get('lamp_' + id); return (g && g.userData && g.userData.api) || null; },
    spawnProp(type, o = {}) {
      const entry = { id: o.id || null, type, room: o.room, x: o.x || 0, z: o.z || 0, rot: o.rot || 0, y: o.y || 0, opts: o.opts, wall: o.wall, snap: o.snap, door: o.door, side: o.side, dx: o.dx };
      if (entry.id && props.has(entry.id)) level.removeProp(entry.id);
      return placeProp(entry, { bake: false });
    },
    removeProp(idOrGroup) {
      const g = typeof idOrGroup === 'string' ? props.get(idOrGroup) : idOrGroup;
      if (!g) return false;
      const part = partOf.get(g);
      for (const [k, v] of props) if (v === g) props.delete(k);
      if (!part) { g.removeFromParent(); return true; }
      if (part.baked) {
        part.baked = false;
        const i = part.room.parts.indexOf(part);
        if (i >= 0) part.room.parts.splice(i, 1);
        part.room.dirty = true;
      }
      part.removed = true;
      if (part.box) { world.removeBox(part.box); part.box = null; }
      part.col = null;
      g.removeFromParent();
      if (part.holder) part.holder.removeFromParent();
      let i = loose.indexOf(part); if (i >= 0) loose.splice(i, 1);
      i = parts.indexOf(part); if (i >= 0) parts.splice(i, 1);
      for (let j = updaters.length - 1; j >= 0; j--) if (updaters[j].part === part) updaters.splice(j, 1);
      partOf.delete(g);
      return true;
    },
    addDecal, removeDecal,
    update(dt) {
      clock += dt;
      for (let i = 0; i < doorList.length; i++) doorList[i]._update(dt);
      upkeep();
      updateCulling();
      const t = G.time || clock;
      for (let i = 0; i < updaters.length; i++) {
        const u = updaters[i];
        if (!partVisible(u.part)) continue;
        try { u.fn(dt, t); } catch (err) { warnOnce('upd:' + (u.part.group.userData.type || '?'), 'prop update threw: ' + err.message); }
      }
      updateFixtures(false);
    },
    /** Ids of the rooms drawn this frame. */
    visibleRooms() { return roomList.filter((r) => r.group.visible).map((r) => r.id); },
    /** The room the camera was in at the last update (or null). */
    get cameraRoom() { return camRoom ? camRoom.id : null; },
    validate() { return validateLevelData({ world, nav }); },
    stats() {
      let meshes = 0, tris = 0;
      root.traverse((o) => { if (o.isMesh) { meshes++; const g = o.geometry; tris += (g.index ? g.index.count : g.attributes.position.count) / 3; } });
      return { rooms: roomList.length, doors: doorList.length, props: parts.length, baked: roomList.reduce((n, r) => n + r.parts.length, 0), loose: loose.length,
        fixtures: fixtureRecs.length, colliders: world.boxes.length, meshes, triangles: Math.round(tris) };
    },
  };

  updateFixtures(true);
  if (G.scene) G.scene.add(root);
  G.level = level;
  updateCulling();

  if (G.debug) {
    const v = level.validate();
    if (v.errors.length) console.error('[level] ' + v.errors.length + ' validation error(s):\n  ' + v.errors.join('\n  '));
    // anchors that are wall-mounted targets (clocks, panels, readers) sit on a collider by design: note, don't warn
    const real = v.warnings.filter((w) => !/wall-mounted/.test(w));
    if (real.length) console.warn('[level] ' + real.length + ' validation warning(s), e.g.\n  ' + real.slice(0, 8).join('\n  '));
    console.log('[level] built', level.stats(), (v.warnings.length - real.length) + ' wall-mounted anchor note(s)');
  }
  return level;
}
