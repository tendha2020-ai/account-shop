// collide.js — 2.5D collision world for "Dont Go In There".
//
// The hospital is a set of axis-aligned boxes (walls, door leaves, furniture footprints). Movers are
// vertical cylinders treated as circles in the XZ plane; they slide along boxes and can never end a
// move inside one. Also answers 2D line-of-sight / walkable-line questions and 3D ray casts.
//
// Pure JS: no THREE, no DOM, no imports — it runs unchanged under node for tests.
// Positions are metres, Y up, the floor at y = 0 (see the contract's Conventions).
//
// Notes for whoever builds the level:
//  - Toggle a door by flipping box.enabled; nothing else needs to be told. After changing a stored box's
//    extents call world.updateBox(box) — or create it with { dynamic: true } and mutate it freely.
//  - Movement is honest sliding: a mover pressed hard into a wall will settle into any notch in it. Make a
//    closed door's collider as thick as its wall (flush faces) so hugging a wall never dips into the recess.
//  - Sight lines (segmentClear default) ignore boxes that do not span eye height (1.5 m) and boxes flagged
//    sight:false; raycast() is fully 3D and hits everything enabled.

const HASH_CELL = 2;            // spatial hash cell size, metres
const MAX_HASH_CELLS = 1 << 18; // a runaway box far from the level coarsens the hash instead of exploding it
const MAX_SUBSTEPS = 256;       // moves longer than this many substeps are cut short (38 m for the player)
const MAX_ITERS = 12;           // push-out passes per substep
const REST = 2.5e-4;            // net motion below this while in contact counts as standing still

/** A circle pushed out of a box comes to rest this far beyond touching (0.1 mm), so it tests free afterwards. */
export const SKIN = 1e-4;
/** Movement only collides with boxes whose [minY, maxY] overlaps this body span. */
export const BODY_MIN_Y = 0.1;
export const BODY_MAX_Y = 1.7;
/** Default height of a 2D sight line: a box blocks vision only if it spans this height. */
export const EYE_Y = 1.5;

let warnedBadBox = false;

function isIgnored(b, ig) {
  if (ig === b) return true;
  const t = typeof ig;
  if (t === 'function') return !!ig(b);
  if (t === 'string') return b.tag === ig || b.interactId === ig;
  if (Array.isArray(ig)) return ig.indexOf(b) >= 0;
  if (ig instanceof Set) return ig.has(b);
  return b.owner !== null && b.owner === ig;   // an owner object (e.g. a door) ignores every box it owns
}

function pointBoxDist2(x, z, b) {
  const ex = x < b.minX ? b.minX - x : x > b.maxX ? x - b.maxX : 0;
  const ez = z < b.minZ ? b.minZ - z : z > b.maxZ ? z - b.maxZ : 0;
  return ex * ex + ez * ez;
}

/** Squared distance between the 2D segment a→b and a box footprint (0 when they touch or overlap). */
export function segmentBoxDist2(ax, az, bx, bz, b) {
  const dx = bx - ax, dz = bz - az;
  let t0 = 0, t1 = 1, cross = true;
  if (dx !== 0) {
    let ta = (b.minX - ax) / dx, tb = (b.maxX - ax) / dx;
    if (ta > tb) { const s = ta; ta = tb; tb = s; }
    if (ta > t0) t0 = ta;
    if (tb < t1) t1 = tb;
  } else if (ax < b.minX || ax > b.maxX) cross = false;
  if (cross) {
    if (dz !== 0) {
      let ta = (b.minZ - az) / dz, tb = (b.maxZ - az) / dz;
      if (ta > tb) { const s = ta; ta = tb; tb = s; }
      if (ta > t0) t0 = ta;
      if (tb < t1) t1 = tb;
    } else if (az < b.minZ || az > b.maxZ) cross = false;
    if (cross && t0 <= t1) return 0;
  }
  let best = pointBoxDist2(ax, az, b);
  let d = pointBoxDist2(bx, bz, b);
  if (d < best) best = d;
  const l2 = dx * dx + dz * dz;
  if (l2 > 0) {
    for (let c = 0; c < 4; c++) {
      const cx = c & 1 ? b.maxX : b.minX, cz = c & 2 ? b.maxZ : b.minZ;
      const t = ((cx - ax) * dx + (cz - az) * dz) / l2;
      if (t > 0 && t < 1) {
        const px = ax + dx * t - cx, pz = az + dz * t - cz;
        d = px * px + pz * pz;
        if (d < best) best = d;
      }
    }
  }
  return best;
}

/**
 * createWorld() → world
 *
 *   world.addBox({ minX, maxX, minZ, maxZ, minY = 0, maxY = 3, tag = 'wall', enabled = true, sight = true,
 *                  owner = null, interactId = null }) → box
 *   world.removeBox(box)
 *   world.moveCircle(x, z, dx, dz, radius, out?) → { x, z, hit, hitBox }   (+ nx, nz: normal of that contact)
 *   world.circleFree(x, z, radius, ignore?) → bool
 *   world.segmentClear(ax, az, bx, bz, { sight = true, ignore = null, radius = 0, y } = {}) → bool
 *   world.raycast(origin, dir, maxDist, { sight = false, ignore = null, out = null } = {})
 *                                                       → { dist, box, point: {x, y, z}, normal: {x, y, z} } | null
 *   world.boxes   world.bounds() → { minX, maxX, minZ, maxZ }
 *
 * Extras: world.version (bumps on add/remove/updateBox/clear), world.updateBox(box, extents?),
 * world.overlapCircle(x, z, radius, ignore?) → box | null, world.queryBoxes(minX, maxX, minZ, maxZ, out = []),
 * world.clear(), and addBox({ dynamic: true }) for boxes whose extents you mutate freely every frame.
 */
export function createWorld() {
  const boxes = [];
  const dyn = [];                 // boxes flagged dynamic: never hashed, tested by every query
  let cells = [];                 // cols * rows entries: null or an array of boxes
  let cols = 0, rows = 0;
  let gx0 = 0, gz0 = 0, gx1 = 0, gz1 = 0;
  let cs = HASH_CELL, inv = 1 / HASH_CELL;
  let dirty = true, hashedLen = 0;
  let stamp = 0;

  const cand = [];                // boxes near the current moveCircle, valid inside the region below
  let cn = 0;
  let rx0 = 0, rx1 = -1, rz0 = 0, rz1 = -1;

  /* ----------------------------------------------------------------- boxes */

  function addBox(def) {
    const d = def || {};
    let minX = +d.minX, maxX = +d.maxX, minZ = +d.minZ, maxZ = +d.maxZ;
    let minY = d.minY === undefined || d.minY === null ? 0 : +d.minY;
    let maxY = d.maxY === undefined || d.maxY === null ? 3 : +d.maxY;
    const ok = isFinite(minX) && isFinite(maxX) && isFinite(minZ) && isFinite(maxZ) && isFinite(minY) && isFinite(maxY);
    if (minX > maxX) { const s = minX; minX = maxX; maxX = s; }
    if (minZ > maxZ) { const s = minZ; minZ = maxZ; maxZ = s; }
    if (minY > maxY) { const s = minY; minY = maxY; maxY = s; }
    const box = {
      minX, maxX, minZ, maxZ, minY, maxY,
      tag: d.tag === undefined || d.tag === null ? 'wall' : d.tag,
      enabled: d.enabled === undefined ? true : !!d.enabled,
      sight: d.sight === undefined ? true : !!d.sight,
      owner: d.owner === undefined ? null : d.owner,
      interactId: d.interactId === undefined ? null : d.interactId,
      dynamic: !!d.dynamic,
      _q: 0,
    };
    for (const k in d) if (!(k in box)) box[k] = d[k];   // keep any extra fields the caller attached
    if (!ok) {
      if (!warnedBadBox) { warnedBadBox = true; console.warn('[collide] addBox ignored a box with non-finite extents', def); }
      box.minX = box.maxX = box.minZ = box.maxZ = 0;
      box.minY = box.maxY = 0;
      box.enabled = false;
      return box;                                         // harmless fallback: not stored
    }
    boxes.push(box);
    if (box.dynamic) dyn.push(box);
    dirty = true;
    world.version++;
    return box;
  }

  function removeBox(box) {
    const i = boxes.indexOf(box);
    if (i < 0) return false;
    boxes.splice(i, 1);
    if (box.dynamic) { const j = dyn.indexOf(box); if (j >= 0) dyn.splice(j, 1); }
    dirty = true;
    world.version++;
    return true;
  }

  /** Call after changing a stored box's extents (optionally pass the new ones); not needed for `enabled`. */
  function updateBox(box, ext) {
    if (ext) {
      for (const k of ['minX', 'maxX', 'minZ', 'maxZ', 'minY', 'maxY']) if (isFinite(ext[k])) box[k] = +ext[k];
      if (box.minX > box.maxX) { const s = box.minX; box.minX = box.maxX; box.maxX = s; }
      if (box.minZ > box.maxZ) { const s = box.minZ; box.minZ = box.maxZ; box.maxZ = s; }
      if (box.minY > box.maxY) { const s = box.minY; box.minY = box.maxY; box.maxY = s; }
    }
    if (!box.dynamic) dirty = true;
    world.version++;
    return box;
  }

  function clear() {
    boxes.length = 0;
    dyn.length = 0;
    dirty = true;
    world.version++;
  }

  function bounds() {
    if (!boxes.length) return { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (b.minX < minX) minX = b.minX;
      if (b.maxX > maxX) maxX = b.maxX;
      if (b.minZ < minZ) minZ = b.minZ;
      if (b.maxZ > maxZ) maxZ = b.maxZ;
    }
    return { minX, maxX, minZ, maxZ };
  }

  /* ------------------------------------------------------------------ hash */

  function rebuild() {
    dirty = false;
    hashedLen = boxes.length;
    rx1 = rx0 - 1;                                        // invalidate the gathered region
    dyn.length = 0;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, count = 0;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (b.dynamic) { dyn.push(b); continue; }
      count++;
      if (b.minX < minX) minX = b.minX;
      if (b.maxX > maxX) maxX = b.maxX;
      if (b.minZ < minZ) minZ = b.minZ;
      if (b.maxZ > maxZ) maxZ = b.maxZ;
    }
    if (!count) { cols = rows = 0; cells = []; return; }
    cs = HASH_CELL;
    for (;;) {
      cols = Math.floor((maxX - minX) / cs) + 1;
      rows = Math.floor((maxZ - minZ) / cs) + 1;
      if (cols * rows <= MAX_HASH_CELLS) break;
      cs *= 2;
    }
    inv = 1 / cs;
    gx0 = minX; gz0 = minZ;
    gx1 = gx0 + cols * cs; gz1 = gz0 + rows * cs;
    cells = new Array(cols * rows).fill(null);
    for (let n = 0; n < boxes.length; n++) {
      const b = boxes[n];
      if (b.dynamic) continue;
      let i0 = Math.floor((b.minX - gx0) * inv), i1 = Math.floor((b.maxX - gx0) * inv);
      let k0 = Math.floor((b.minZ - gz0) * inv), k1 = Math.floor((b.maxZ - gz0) * inv);
      if (i0 < 0) i0 = 0;
      if (k0 < 0) k0 = 0;
      if (i1 >= cols) i1 = cols - 1;
      if (k1 >= rows) k1 = rows - 1;
      for (let k = k0; k <= k1; k++) {
        for (let i = i0; i <= i1; i++) {
          const c = k * cols + i;
          const list = cells[c];
          if (list) list.push(b); else cells[c] = [b];
        }
      }
    }
  }

  function ensure() {
    if (dirty || boxes.length !== hashedLen) rebuild();
  }

  /** Collects the enabled, body-height boxes overlapping an XZ rectangle into `cand`. */
  function gather(minX, maxX, minZ, maxZ) {
    ensure();
    rx0 = minX; rx1 = maxX; rz0 = minZ; rz1 = maxZ;
    cn = 0;
    const s = ++stamp;
    for (let i = 0; i < dyn.length; i++) {
      const b = dyn[i];
      if (b.enabled && b.maxY > BODY_MIN_Y && b.minY < BODY_MAX_Y &&
          b.maxX >= minX && b.minX <= maxX && b.maxZ >= minZ && b.minZ <= maxZ) cand[cn++] = b;
    }
    if (!cols) return;
    let i0 = Math.floor((minX - gx0) * inv), i1 = Math.floor((maxX - gx0) * inv);
    let k0 = Math.floor((minZ - gz0) * inv), k1 = Math.floor((maxZ - gz0) * inv);
    if (i1 < 0 || k1 < 0 || i0 >= cols || k0 >= rows) return;
    if (i0 < 0) i0 = 0;
    if (k0 < 0) k0 = 0;
    if (i1 >= cols) i1 = cols - 1;
    if (k1 >= rows) k1 = rows - 1;
    for (let k = k0; k <= k1; k++) {
      const row = k * cols;
      for (let i = i0; i <= i1; i++) {
        const list = cells[row + i];
        if (!list) continue;
        for (let j = 0; j < list.length; j++) {
          const b = list[j];
          if (b._q === s) continue;
          b._q = s;
          if (b.enabled && b.maxY > BODY_MIN_Y && b.minY < BODY_MAX_Y &&
              b.maxX >= minX && b.minX <= maxX && b.maxZ >= minZ && b.minZ <= maxZ) cand[cn++] = b;
        }
      }
    }
  }

  function candFree(x, z, r2) {
    for (let i = 0; i < cn; i++) {
      const b = cand[i];
      const ex = x < b.minX ? b.minX - x : x > b.maxX ? x - b.maxX : 0;
      const ez = z < b.minZ ? b.minZ - z : z > b.maxZ ? z - b.maxZ : 0;
      const d2 = ex * ex + ez * ez;
      if (d2 < r2) return false;
      if (d2 === 0 && x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ) return false;
    }
    return true;
  }

  /* -------------------------------------------------------------- movement */

  /**
   * Moves a circle from (x, z) by (dx, dz), sliding along every enabled box at body height.
   * Substeps so nothing tunnels at any speed or frame time; a circle that starts free always ends free.
   * A circle that starts inside something (a prop spawned on it) is pushed out the nearest way.
   * `out` (optional, reused by the caller) receives { x, z, hit, hitBox, nx, nz }.
   */
  function moveCircle(x, z, dx, dz, radius, out) {
    const o = out || { x: 0, z: 0, hit: false, hitBox: null, nx: 0, nz: 0 };
    o.hit = false; o.hitBox = null; o.nx = 0; o.nz = 0;
    o.x = x; o.z = z;
    if (!(x === x && z === z)) return o;                  // NaN in, NaN out — nothing sensible to do
    if (!isFinite(dx)) dx = 0;
    if (!isFinite(dz)) dz = 0;
    if (!(radius > 0)) radius = 0;
    const r2 = radius * radius;

    // A step shorter than the radius can never put the centre inside a box it started outside of,
    // so the push-out below always knows which side it came from — whatever the wall thickness.
    const maxStep = Math.max(0.01, Math.min(radius * 0.5, 0.15));
    let len = Math.sqrt(dx * dx + dz * dz);
    let n = 1;
    if (len > maxStep) {
      n = Math.ceil(len / maxStep);
      if (n > MAX_SUBSTEPS) {
        const k = (MAX_SUBSTEPS * maxStep) / len;
        dx *= k; dz *= k; len *= k;
        n = MAX_SUBSTEPS;
      }
    }
    const sx = dx / n, sz = dz / n, sl = len / n;
    const reach = radius + sl + 0.02;

    if (len <= 1) {
      const pad = radius + 2 * sl + 0.05;
      gather((dx < 0 ? x + dx : x) - pad, (dx > 0 ? x + dx : x) + pad,
             (dz < 0 ? z + dz : z) - pad, (dz > 0 ? z + dz : z) + pad);
    } else {
      const pad = reach + 1.03;
      gather(x - pad, x + pad, z - pad, z + pad);
    }

    let px = x, pz = z;
    let contact = false;
    for (let step = 0; step < n; step++) {
      const px0 = px, pz0 = pz;
      px += sx; pz += sz;
      if (px - reach < rx0 || px + reach > rx1 || pz - reach < rz0 || pz + reach > rz1) {
        const pad = reach + 1.03;
        gather(px - pad, px + pad, pz - pad, pz + pad);
      }

      let touched = false, resolved = false, pushes = 0;
      for (let iter = 0; iter < MAX_ITERS; iter++) {
        // deepest contact first: a wall face always wins over the corner of the next wall segment,
        // so seams between collinear boxes are perfectly smooth
        let best = null, bestPen = 0, bnx = 0, bnz = 0;
        for (let i = 0; i < cn; i++) {
          const b = cand[i];
          const ex = px < b.minX ? px - b.minX : px > b.maxX ? px - b.maxX : 0;
          const ez = pz < b.minZ ? pz - b.minZ : pz > b.maxZ ? pz - b.maxZ : 0;
          const d2 = ex * ex + ez * ez;
          if (d2 > 1e-16) {
            if (d2 >= r2) continue;
            const d = Math.sqrt(d2);
            const pen = radius - d;
            if (pen > bestPen) { best = b; bestPen = pen; bnx = ex / d; bnz = ez / d; }
          } else {
            // centre inside the box (or exactly on its surface): leave through the nearest face
            const l = px - b.minX, r = b.maxX - px, u = pz - b.minZ, dn = b.maxZ - pz;
            let m = l, nx = -1, nz = 0;
            if (r < m) { m = r; nx = 1; nz = 0; }
            if (u < m) { m = u; nx = 0; nz = -1; }
            if (dn < m) { m = dn; nx = 0; nz = 1; }
            const pen = m + radius;
            if (pen > bestPen) { best = b; bestPen = pen; bnx = nx; bnz = nz; }
          }
        }
        if (!best) { resolved = true; break; }
        px += bnx * (bestPen + SKIN);
        pz += bnz * (bestPen + SKIN);
        pushes++;
        if (!touched) { touched = true; contact = true; o.hit = true; o.hitBox = best; o.nx = bnx; o.nz = bnz; }
      }

      if (touched) {
        // Safety net: if the push-outs could not agree (a wedge too narrow to enter), or threw the
        // circle further than it tried to travel, stay where this substep began — if that spot was free.
        let revert = !resolved;
        if (!revert) {
          const mx = px - px0, mz = pz - pz0;
          const lim = 2 * sl + 0.002;
          if (mx * mx + mz * mz > lim * lim) revert = true;
          // Several surfaces answered the step and together sent us backwards (pressed into a crease whose
          // sides are not at right angles — a door recess and its jamb, say). Pushing out of them one after
          // the other would ratchet up one side and slip back down the next frame; real sliding just stops.
          else if (pushes > 1 && mx * sx + mz * sz <= 0) revert = true;
        }
        if (revert) {
          if (px0 - radius < rx0 || px0 + radius > rx1 || pz0 - radius < rz0 || pz0 + radius > rz1) {
            const pad = reach + 1.03;
            gather(px0 - pad, px0 + pad, pz0 - pad, pz0 + pad);
          }
          if (candFree(px0, pz0, r2)) { px = px0; pz = pz0; }
        }
        let mx = px - px0, mz = pz - pz0;
        let m2 = mx * mx + mz * mz;
        if (pushes > 1 && m2 > 0 && m2 < REST * REST && m2 < sl * sl * 0.0625 && candFree(px0, pz0, r2)) {
          // resting contact: several surfaces all but cancelled the step (pressed into a corner or a wedge
          // too narrow to enter). Hold the exact previous position so a held key never makes the view shimmer.
          px = px0; pz = pz0; m2 = 0;
        }
        if (m2 < 1e-18) break;                            // pinned: every further substep would do the same
      }
    }
    if (contact) { o.x = px; o.z = pz; }
    else { o.x = x + dx; o.z = z + dz; }                  // untouched: exactly the requested move, no substep rounding
    return o;
  }

  /** First enabled body-height box within `radius` of (x, z), or null. */
  function overlapCircle(x, z, radius, ignore) {
    ensure();
    if (!(radius > 0)) radius = 0;
    const r2 = radius * radius;
    for (let i = 0; i < dyn.length; i++) {
      const b = dyn[i];
      if (circleHits(b, x, z, r2) && !(ignore && isIgnored(b, ignore))) return b;
    }
    if (!cols) return null;
    let i0 = Math.floor((x - radius - gx0) * inv), i1 = Math.floor((x + radius - gx0) * inv);
    let k0 = Math.floor((z - radius - gz0) * inv), k1 = Math.floor((z + radius - gz0) * inv);
    if (i1 < 0 || k1 < 0 || i0 >= cols || k0 >= rows) return null;
    if (i0 < 0) i0 = 0;
    if (k0 < 0) k0 = 0;
    if (i1 >= cols) i1 = cols - 1;
    if (k1 >= rows) k1 = rows - 1;
    for (let k = k0; k <= k1; k++) {
      const row = k * cols;
      for (let i = i0; i <= i1; i++) {
        const list = cells[row + i];
        if (!list) continue;
        for (let j = 0; j < list.length; j++) {
          const b = list[j];
          if (circleHits(b, x, z, r2) && !(ignore && isIgnored(b, ignore))) return b;
        }
      }
    }
    return null;
  }

  function circleHits(b, x, z, r2) {
    if (!b.enabled || !(b.maxY > BODY_MIN_Y && b.minY < BODY_MAX_Y)) return false;
    const ex = x < b.minX ? b.minX - x : x > b.maxX ? x - b.maxX : 0;
    const ez = z < b.minZ ? b.minZ - z : z > b.maxZ ? z - b.maxZ : 0;
    const d2 = ex * ex + ez * ez;
    if (d2 < r2) return true;
    return d2 === 0 && x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ;   // radius 0: a point inside
  }

  /** True when a circle of `radius` at (x, z) touches no enabled body-height box. */
  function circleFree(x, z, radius, ignore) {
    return overlapCircle(x, z, radius, ignore) === null;
  }

  /** Every box (enabled or not) overlapping an XZ rectangle, appended to `out`. */
  function queryBoxes(minX, maxX, minZ, maxZ, out = []) {
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (b.maxX >= minX && b.minX <= maxX && b.maxZ >= minZ && b.minZ <= maxZ) out.push(b);
    }
    return out;
  }

  /* ------------------------------------------------------------ line tests */

  /**
   * 2D line test from (ax, az) to (bx, bz) against enabled boxes. True when nothing is in the way.
   *   sight   true (default): a vision test — boxes with sight:false are skipped, and so is anything that does
   *           not span eye height `y` (default 1.5: you see over a counter and under a lintel).
   *           false: a movement test — every box at body height blocks.
   *   ignore  a box, an array/Set of boxes, a predicate (box) => bool, an owner object, or a tag/interactId string
   *   radius  > 0 sweeps a circle of that radius along the line ("could I walk straight there?")
   * Merely touching a surface does not block.
   */
  function segmentClear(ax, az, bx, bz, opts) {
    ensure();
    let sight = true, ignore = null, radius = 0, eye = EYE_Y;
    if (opts) {
      if (opts.sight === false) sight = false;
      if (opts.ignore !== undefined) ignore = opts.ignore;
      if (opts.radius > 0) radius = +opts.radius;
      if (typeof opts.y === 'number') eye = opts.y;
    }
    const dx = bx - ax, dz = bz - az;
    const r2 = radius * radius;

    for (let i = 0; i < dyn.length; i++) {
      if (segBlockedBy(dyn[i], ax, az, bx, bz, dx, dz, sight, eye, ignore, r2)) return false;
    }
    if (!cols) return true;

    if (radius > 0) {
      let i0 = Math.floor(((dx < 0 ? bx : ax) - radius - gx0) * inv), i1 = Math.floor(((dx < 0 ? ax : bx) + radius - gx0) * inv);
      let k0 = Math.floor(((dz < 0 ? bz : az) - radius - gz0) * inv), k1 = Math.floor(((dz < 0 ? az : bz) + radius - gz0) * inv);
      if (i1 < 0 || k1 < 0 || i0 >= cols || k0 >= rows) return true;
      if (i0 < 0) i0 = 0;
      if (k0 < 0) k0 = 0;
      if (i1 >= cols) i1 = cols - 1;
      if (k1 >= rows) k1 = rows - 1;
      const s = ++stamp;
      for (let k = k0; k <= k1; k++) {
        const row = k * cols;
        for (let i = i0; i <= i1; i++) {
          const list = cells[row + i];
          if (!list) continue;
          for (let j = 0; j < list.length; j++) {
            const b = list[j];
            if (b._q === s) continue;
            b._q = s;
            if (segBlockedBy(b, ax, az, bx, bz, dx, dz, sight, eye, ignore, r2)) return false;
          }
        }
      }
      return true;
    }

    // thin line: walk the hash cells the segment crosses
    let t0 = 0, t1 = 1;
    if (dx !== 0) {
      let ta = (gx0 - ax) / dx, tb = (gx1 - ax) / dx;
      if (ta > tb) { const s = ta; ta = tb; tb = s; }
      if (ta > t0) t0 = ta;
      if (tb < t1) t1 = tb;
    } else if (ax < gx0 || ax > gx1) return true;
    if (dz !== 0) {
      let ta = (gz0 - az) / dz, tb = (gz1 - az) / dz;
      if (ta > tb) { const s = ta; ta = tb; tb = s; }
      if (ta > t0) t0 = ta;
      if (tb < t1) t1 = tb;
    } else if (az < gz0 || az > gz1) return true;
    if (t0 > t1) return true;

    let ix = Math.floor((ax + dx * t0 - gx0) * inv), iz = Math.floor((az + dz * t0 - gz0) * inv);
    if (ix < 0) ix = 0; else if (ix >= cols) ix = cols - 1;
    if (iz < 0) iz = 0; else if (iz >= rows) iz = rows - 1;
    const stepX = dx > 0 ? 1 : -1, stepZ = dz > 0 ? 1 : -1;
    let tMaxX = dx > 0 ? (gx0 + (ix + 1) * cs - ax) / dx : dx < 0 ? (gx0 + ix * cs - ax) / dx : Infinity;
    let tMaxZ = dz > 0 ? (gz0 + (iz + 1) * cs - az) / dz : dz < 0 ? (gz0 + iz * cs - az) / dz : Infinity;
    const tDX = dx !== 0 ? cs / Math.abs(dx) : Infinity, tDZ = dz !== 0 ? cs / Math.abs(dz) : Infinity;
    const s = ++stamp;
    for (;;) {
      const list = cells[iz * cols + ix];
      if (list) {
        for (let j = 0; j < list.length; j++) {
          const b = list[j];
          if (b._q === s) continue;
          b._q = s;
          if (segBlockedBy(b, ax, az, bx, bz, dx, dz, sight, eye, ignore, 0)) return false;
        }
      }
      if (tMaxX < tMaxZ) {
        if (tMaxX > t1) break;
        ix += stepX;
        if (ix < 0 || ix >= cols) break;
        tMaxX += tDX;
      } else {
        if (tMaxZ > t1) break;
        iz += stepZ;
        if (iz < 0 || iz >= rows) break;
        tMaxZ += tDZ;
      }
    }
    return true;
  }

  function segBlockedBy(b, ax, az, bx, bz, dx, dz, sight, eye, ignore, r2) {
    if (!b.enabled) return false;
    if (sight) {
      if (b.sight === false || b.minY > eye || b.maxY < eye) return false;
    } else if (!(b.maxY > BODY_MIN_Y && b.minY < BODY_MAX_Y)) return false;
    if (r2 > 0) {
      if (segmentBoxDist2(ax, az, bx, bz, b) >= r2) return false;
    } else {
      // slab test; `en`/`ex` remember which axis set the entry/exit so that a mere touch (entry and exit at
      // the same instant through different faces) is not a hit, while crossing a zero-thickness box is
      let t0 = 0, t1 = 1, en = 0, ex = 0;
      if (dx !== 0) {
        let ta = (b.minX - ax) / dx, tb = (b.maxX - ax) / dx;
        if (ta > tb) { const s = ta; ta = tb; tb = s; }
        if (ta > t0) { t0 = ta; en = 1; }
        if (tb < t1) { t1 = tb; ex = 1; }
        if (t0 > t1) return false;
      } else if (ax <= b.minX || ax >= b.maxX) return false;
      if (dz !== 0) {
        let ta = (b.minZ - az) / dz, tb = (b.maxZ - az) / dz;
        if (ta > tb) { const s = ta; ta = tb; tb = s; }
        if (ta > t0) { t0 = ta; en = 3; }
        if (tb < t1) { t1 = tb; ex = 3; }
        if (t0 > t1) return false;
      } else if (az <= b.minZ || az >= b.maxZ) return false;
      if (t0 === t1 && (en !== ex || en === 0)) return false;
    }
    return !(ignore !== null && isIgnored(b, ignore));
  }

  /**
   * 3D ray against every enabled box (their real minY/maxY). `dir` need not be normalised; `dist` is metres.
   * A ray that starts inside a box hits it at dist 0. Options: sight:true skips sight:false boxes,
   * ignore (as segmentClear), out (a previous result object to reuse instead of allocating).
   */
  function raycast(origin, dir, maxDist, opts) {
    ensure();
    if (!origin || !dir) return null;
    const ox = +origin.x, oy = +origin.y || 0, oz = +origin.z;
    let dx = +dir.x || 0, dy = +dir.y || 0, dz = +dir.z || 0;
    const dl = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (!(dl > 0) || !(ox === ox && oz === oz)) return null;
    dx /= dl; dy /= dl; dz /= dl;
    let best = maxDist === undefined || maxDist === null ? Infinity : +maxDist;
    if (!(best >= 0)) return null;
    let sightOnly = false, ignore = null, out = null;
    if (opts) {
      if (opts.sight === true) sightOnly = true;
      if (opts.ignore !== undefined) ignore = opts.ignore;
      if (opts.out) out = opts.out;
    }
    let hit = null, hitAxis = 0;

    for (let i = 0; i < dyn.length; i++) {
      const b = dyn[i];
      if (!b.enabled || (sightOnly && b.sight === false)) continue;
      const t = rayBox(b, ox, oy, oz, dx, dy, dz, best);
      if (t >= 0 && t < best && !(ignore !== null && isIgnored(b, ignore))) {
        best = t; hit = b; hitAxis = rayAxis;
      }
    }

    if (cols) {
      // clip to the hash rectangle, then walk its cells front to back
      let t0 = 0, t1 = best, inside = true;
      if (dx !== 0) {
        let ta = (gx0 - ox) / dx, tb = (gx1 - ox) / dx;
        if (ta > tb) { const s = ta; ta = tb; tb = s; }
        if (ta > t0) t0 = ta;
        if (tb < t1) t1 = tb;
      } else if (ox < gx0 || ox > gx1) inside = false;
      if (dz !== 0) {
        let ta = (gz0 - oz) / dz, tb = (gz1 - oz) / dz;
        if (ta > tb) { const s = ta; ta = tb; tb = s; }
        if (ta > t0) t0 = ta;
        if (tb < t1) t1 = tb;
      } else if (oz < gz0 || oz > gz1) inside = false;
      if (inside && t0 <= t1) {
        let ix = Math.floor((ox + dx * t0 - gx0) * inv), iz = Math.floor((oz + dz * t0 - gz0) * inv);
        if (ix < 0) ix = 0; else if (ix >= cols) ix = cols - 1;
        if (iz < 0) iz = 0; else if (iz >= rows) iz = rows - 1;
        const stepX = dx > 0 ? 1 : -1, stepZ = dz > 0 ? 1 : -1;
        let tMaxX = dx > 0 ? (gx0 + (ix + 1) * cs - ox) / dx : dx < 0 ? (gx0 + ix * cs - ox) / dx : Infinity;
        let tMaxZ = dz > 0 ? (gz0 + (iz + 1) * cs - oz) / dz : dz < 0 ? (gz0 + iz * cs - oz) / dz : Infinity;
        const tDX = dx !== 0 ? cs / Math.abs(dx) : Infinity, tDZ = dz !== 0 ? cs / Math.abs(dz) : Infinity;
        const s = ++stamp;
        for (;;) {
          const list = cells[iz * cols + ix];
          if (list) {
            for (let j = 0; j < list.length; j++) {
              const b = list[j];
              if (b._q === s) continue;
              b._q = s;
              if (!b.enabled || (sightOnly && b.sight === false)) continue;
              const t = rayBox(b, ox, oy, oz, dx, dy, dz, best);
              if (t >= 0 && t < best && !(ignore !== null && isIgnored(b, ignore))) {
                best = t; hit = b; hitAxis = rayAxis;
              }
            }
          }
          const tExit = tMaxX < tMaxZ ? tMaxX : tMaxZ;
          if (hit !== null && best <= tExit) break;       // nothing in a later cell can be nearer
          if (tExit > t1) break;
          if (tMaxX < tMaxZ) {
            ix += stepX;
            if (ix < 0 || ix >= cols) break;
            tMaxX += tDX;
          } else {
            iz += stepZ;
            if (iz < 0 || iz >= rows) break;
            tMaxZ += tDZ;
          }
        }
      }
    }

    if (hit === null) return null;
    const res = out || { dist: 0, box: null, point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 0 } };
    if (!res.point) res.point = { x: 0, y: 0, z: 0 };
    if (!res.normal) res.normal = { x: 0, y: 0, z: 0 };
    res.dist = best;
    res.box = hit;
    res.point.x = ox + dx * best;
    res.point.y = oy + dy * best;
    res.point.z = oz + dz * best;
    res.normal.x = hitAxis === 1 ? (dx > 0 ? -1 : 1) : 0;
    res.normal.y = hitAxis === 2 ? (dy > 0 ? -1 : 1) : 0;
    res.normal.z = hitAxis === 3 ? (dz > 0 ? -1 : 1) : 0;
    return res;
  }

  let rayAxis = 0;   // which slab the last rayBox hit entered through (1 x, 2 y, 3 z, 0 started inside)

  /** Entry distance of a unit ray into a box within [0, tMax], or −1. */
  function rayBox(b, ox, oy, oz, dx, dy, dz, tMax) {
    let t0 = 0, t1 = tMax, en = 0, ex = 0;
    if (dx !== 0) {
      let ta = (b.minX - ox) / dx, tb = (b.maxX - ox) / dx;
      if (ta > tb) { const s = ta; ta = tb; tb = s; }
      if (ta > t0) { t0 = ta; en = 1; }
      if (tb < t1) { t1 = tb; ex = 1; }
      if (t0 > t1) return -1;
    } else if (ox <= b.minX || ox >= b.maxX) return -1;
    if (dy !== 0) {
      let ta = (b.minY - oy) / dy, tb = (b.maxY - oy) / dy;
      if (ta > tb) { const s = ta; ta = tb; tb = s; }
      if (ta > t0) { t0 = ta; en = 2; }
      if (tb < t1) { t1 = tb; ex = 2; }
      if (t0 > t1) return -1;
    } else if (oy <= b.minY || oy >= b.maxY) return -1;
    if (dz !== 0) {
      let ta = (b.minZ - oz) / dz, tb = (b.maxZ - oz) / dz;
      if (ta > tb) { const s = ta; ta = tb; tb = s; }
      if (ta > t0) { t0 = ta; en = 3; }
      if (tb < t1) { t1 = tb; ex = 3; }
      if (t0 > t1) return -1;
    } else if (oz <= b.minZ || oz >= b.maxZ) return -1;
    // entry and exit at the same instant through different faces = grazing an edge, leaving a surface the
    // ray started on, or only reaching the box at exactly tMax: not a hit. Same axis = a zero-thickness box.
    if (t0 === t1 && (en !== ex || en === 0)) return -1;
    rayAxis = en;
    return t0;
  }

  const world = {
    boxes,
    version: 0,
    bodyMinY: BODY_MIN_Y,
    bodyMaxY: BODY_MAX_Y,
    addBox, removeBox, updateBox, clear, bounds,
    moveCircle, circleFree, overlapCircle, queryBoxes,
    segmentClear, raycast,
    /** Debug: hash dimensions. */
    hashInfo() { ensure(); return { cols, rows, cell: cs, minX: gx0, minZ: gz0, dynamic: dyn.length }; },
  };
  return world;
}
