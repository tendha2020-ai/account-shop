// nav.js — grid pathfinding for "Dont Go In There", built from the collision world.
//
// The walkable space is rasterised on a square grid. A cell is walkable when a circle of the nav radius
// fits somewhere inside it: normally at the cell centre, otherwise at a point nudged off the centre (a
// 1 m door leaves a strip only 0.32 m wide for a 0.34 m radius — narrower than a cell — so plain
// centre sampling would seal some doors shut). Links between neighbouring cells are verified against the
// real geometry, A* runs over those links, and the result is string-pulled and tightened against the
// geometry so actors walk straight lines and hug corners instead of following grid stair-steps.
// Every returned path keeps the full nav radius clear of every blocker along its whole length.
//
// Boxes tagged 'door' never block the grid (actors open doors); a locked door is excluded with
// setRegionBlocked(). The grid follows the world by itself: boxes added, removed or moved through the
// world's API are picked up before the next query, and only the cells around them are redone. (Flipping
// `enabled` on a non-door box is invisible to that — call rebuild().) Unreachable targets are answered
// from connected-region labels, without searching.
// Pure JS: no THREE, no DOM, no imports — runs under node for tests.

const BODY_MIN_Y = 0.1, BODY_MAX_Y = 1.7;   // same body span as collide.js
const BIN = 2;                              // size of the blocker lookup bins, metres
const FREE = 1;                             // walkable, waypoint at the cell centre
const NUDGED = 2;                           // walkable, waypoint moved off the centre
const PARTIAL = 3;                          // (while rasterising) centre blocked, not yet resolved
const DX = [1, 1, 0, -1, -1, -1, 0, 1];     // E, SE, S, SW, W, NW, N, NE — bit d of a cell's link mask
const DZ = [0, 1, 1, 1, 0, -1, -1, -1];
const OCT = Math.SQRT2 - 1;
const AIR = 0.1;                            // nudged waypoints try to keep this much beyond the radius
const OUTSIDE_COST = 3;                     // walking outside the building costs this much more per metre

function pointBoxDist2(x, z, b) {
  const ex = x < b.minX ? b.minX - x : x > b.maxX ? x - b.maxX : 0;
  const ez = z < b.minZ ? b.minZ - z : z > b.maxZ ? z - b.maxZ : 0;
  return ex * ex + ez * ez;
}

function segBoxDist2(ax, az, bx, bz, b) {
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
 * createNav(world, { cell = 0.4, radius = 0.34, bounds = world.bounds() } = {}) → nav
 *
 *   nav.rebuild()                                       rasterise the world again (also done on creation)
 *   nav.findPath(from, to, { allowLocked = false })     → [{x, z}, …] | null   (first point = start, last = target)
 *   nav.setRegionBlocked(box, blocked)                  e.g. a locked door's box
 *   nav.nearestFree(x, z)                               → {x, z} | null
 *   nav.randomPoint(rng, near?, maxDist?)               → {x, z}
 *
 * Extra options: snap (endpoint snap distance, 1.5), auto (true: follow world.version and re-rasterise only
 * what changed before the next query), origin ({x, z} known to be inside the level, for randomPoint).
 * Extras on nav: findPath option `partial`, clearLine(a, b), isFree(x, z), reachable(a, b), pathLength(path),
 * doorsOnPath(path), info(), debugCells(fn), version.
 * Boxes that never block the grid: tag 'door', enabled === false at build time, dynamic: true, nav: false,
 * and anything entirely above or below the body span 0.1–1.7 m (lintels, hanging signs).
 */
export function createNav(world, opts = {}) {
  const cell = opts.cell > 0 ? +opts.cell : 0.4;
  const radius = Math.max(opts.radius >= 0 ? +opts.radius : 0.34, 1e-3);
  const snapDist = opts.snap > 0 ? +opts.snap : 1.5;
  const fixedBounds = opts.bounds || null;
  const auto = opts.auto !== false;
  const origin = opts.origin || null;

  const r2 = radius * radius;
  const rT = radius - 1e-6;                 // clearance a line must keep (tolerates rounding at waypoints)
  const rT2 = rT * rT;
  const halfDiag = cell * Math.SQRT1_2;
  const solid2 = radius > halfDiag ? (radius - halfDiag) * (radius - halfDiag) : -1;
  const lockR = radius + cell * 0.5;        // a blocked region swallows every waypoint this close to it
  const lockR2 = lockR * lockR;
  const half = cell * 0.5;

  // grid
  let ox = 0, oz = 0, cols = 0, rows = 0, n = 0;
  let flag = new Uint8Array(0);             // 0 blocked | FREE | NUDGED
  let wx = new Float64Array(0), wz = new Float64Array(0);   // waypoint of each cell
  let mask = new Uint8Array(0);             // verified links to the 8 neighbours
  let via = new Uint16Array(0);             // links that go round a bend: bit d → via (their x, our z), bit d+8 → via (our x, their z)
  let lock = new Uint8Array(0);             // > 0: inside a blocked region
  let outside = new Uint8Array(0);          // 1: outside the building (see markOutside)
  let outsideDirty = true;
  let compAll = new Int32Array(0), compOpen = new Int32Array(0);
  let compDirtyAll = true, compDirtyOpen = true;
  let mainOpen = -1;                        // label of the level's main area in compOpen
  let off = new Int32Array(8);

  // geometry snapshot
  let blk = [];                             // {minX, maxX, minZ, maxZ, src, _q}
  let blkMap = new Map();                   // src box → snapshot
  let bins = [], bcols = 0, brows = 0, bx0 = 0, bz0 = 0, bsize = BIN, binv = 1 / BIN;
  let qstamp = 0;
  const locks = new Map();                  // key (box) → {minX, maxX, minZ, maxZ}
  let lockList = [];
  let builtVersion = -1, built = false;
  let lastBounds = null;

  // A* scratch
  let gCost = new Float32Array(0), parent = new Int32Array(0), seen = new Uint32Array(0), closed = new Uint32Array(0);
  let searchId = 0;
  let hN = new Int32Array(1024), hF = new Float32Array(1024), hn = 0;
  let stack = new Int32Array(0);
  let px = [], pz = [], qx = [], qz = [];   // path point scratch
  let dqx = 0, dqz = 0;                     // result of depen()
  let nbx = 0, nbz = 0;                     // result of nearestBlocker() / blockerToward()
  const snapRes = { x: 0, z: 0, cell: -1 };
  const candC = [], candD = [];
  let lastExpanded = 0;

  /* --------------------------------------------------------------- geometry */

  function collect() {
    const list = [];
    const src = (world && world.boxes) || [];
    for (let i = 0; i < src.length; i++) {
      const b = src[i];
      if (!b || b.enabled === false || b.tag === 'door' || b.dynamic || b.nav === false) continue;
      const minY = b.minY === undefined ? 0 : b.minY, maxY = b.maxY === undefined ? 3 : b.maxY;
      if (!(maxY > BODY_MIN_Y && minY < BODY_MAX_Y)) continue;
      if (!(isFinite(b.minX) && isFinite(b.maxX) && isFinite(b.minZ) && isFinite(b.maxZ))) continue;
      list.push({ minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ, src: b, _q: 0 });
    }
    return list;
  }

  function setBlockers(list) {
    blk = list;
    blkMap = new Map();
    for (let i = 0; i < blk.length; i++) blkMap.set(blk[i].src, blk[i]);
    // lookup bins: each blocker is listed in every bin its footprint, grown by the radius, overlaps
    const pad = radius + 1e-3;
    let minX = ox, maxX = ox + cols * cell, minZ = oz, maxZ = oz + rows * cell;
    for (let i = 0; i < blk.length; i++) {
      const b = blk[i];
      if (b.minX - pad < minX) minX = b.minX - pad;
      if (b.maxX + pad > maxX) maxX = b.maxX + pad;
      if (b.minZ - pad < minZ) minZ = b.minZ - pad;
      if (b.maxZ + pad > maxZ) maxZ = b.maxZ + pad;
    }
    bsize = BIN;
    for (;;) {
      bcols = Math.floor((maxX - minX) / bsize) + 1;
      brows = Math.floor((maxZ - minZ) / bsize) + 1;
      if (bcols * brows <= 65536) break;
      bsize *= 2;
    }
    binv = 1 / bsize;
    bx0 = minX; bz0 = minZ;
    bins = new Array(bcols * brows).fill(null);
    for (let m = 0; m < blk.length; m++) {
      const b = blk[m];
      let i0 = Math.floor((b.minX - pad - bx0) * binv), i1 = Math.floor((b.maxX + pad - bx0) * binv);
      let k0 = Math.floor((b.minZ - pad - bz0) * binv), k1 = Math.floor((b.maxZ + pad - bz0) * binv);
      if (i0 < 0) i0 = 0;
      if (k0 < 0) k0 = 0;
      if (i1 >= bcols) i1 = bcols - 1;
      if (k1 >= brows) k1 = brows - 1;
      for (let k = k0; k <= k1; k++) {
        for (let i = i0; i <= i1; i++) {
          const c = k * bcols + i;
          if (bins[c]) bins[c].push(b); else bins[c] = [b];
        }
      }
    }
  }

  function binAt(x, z) {
    const i = Math.floor((x - bx0) * binv), k = Math.floor((z - bz0) * binv);
    if (i < 0 || k < 0 || i >= bcols || k >= brows) return null;
    return bins[k * bcols + i];
  }

  /** True when a circle of the nav radius at (x, z) touches no blocker. */
  function freeAt(x, z) {
    const list = binAt(x, z);
    if (!list) return true;
    for (let j = 0; j < list.length; j++) {
      const b = list[j];
      const ex = x < b.minX ? b.minX - x : x > b.maxX ? x - b.maxX : 0;
      const ez = z < b.minZ ? b.minZ - z : z > b.maxZ ? z - b.maxZ : 0;
      if (ex * ex + ez * ez < r2) return false;
    }
    return true;
  }

  /** Pushes (x, z) out of every blocker it is too close to → (dqx, dqz); false if it could not get free. */
  function depen(x, z) {
    for (let iter = 0; iter < 10; iter++) {
      const list = binAt(x, z);
      let best = null, bestPen = 0, bnx = 0, bnz = 0;
      if (list) {
        for (let j = 0; j < list.length; j++) {
          const b = list[j];
          const ex = x < b.minX ? x - b.minX : x > b.maxX ? x - b.maxX : 0;
          const ez = z < b.minZ ? z - b.minZ : z > b.maxZ ? z - b.maxZ : 0;
          const d2 = ex * ex + ez * ez;
          if (d2 > 1e-16) {
            if (d2 >= r2) continue;
            const d = Math.sqrt(d2);
            if (radius - d > bestPen) { best = b; bestPen = radius - d; bnx = ex / d; bnz = ez / d; }
          } else {
            const l = x - b.minX, r = b.maxX - x, u = z - b.minZ, dn = b.maxZ - z;
            let m = l, nx = -1, nz = 0;
            if (r < m) { m = r; nx = 1; nz = 0; }
            if (u < m) { m = u; nx = 0; nz = -1; }
            if (dn < m) { m = dn; nx = 0; nz = 1; }
            if (m + radius > bestPen) { best = b; bestPen = m + radius; bnx = nx; bnz = nz; }
          }
        }
      }
      if (!best) { dqx = x; dqz = z; return true; }
      x += bnx * (bestPen + 1e-4);
      z += bnz * (bestPen + 1e-4);
    }
    dqx = x; dqz = z;
    return freeAt(x, z);
  }

  function inLock(ax, az, bx, bz) {
    for (let i = 0; i < lockList.length; i++) {
      if (segBoxDist2(ax, az, bx, bz, lockList[i]) < r2) return true;
    }
    return false;
  }

  /**
   * True when a circle of the nav radius can be swept in a straight line from a to b without touching a
   * blocker (and, with useLocks, without entering a blocked region).
   */
  function clearLine(ax, az, bx, bz, useLocks) {
    if (useLocks && lockList.length && inLock(ax, az, bx, bz)) return false;
    if (!bcols) return true;
    const dx = bx - ax, dz = bz - az;
    const gx1 = bx0 + bcols * bsize, gz1 = bz0 + brows * bsize;
    let t0 = 0, t1 = 1;
    if (dx !== 0) {
      let ta = (bx0 - ax) / dx, tb = (gx1 - ax) / dx;
      if (ta > tb) { const s = ta; ta = tb; tb = s; }
      if (ta > t0) t0 = ta;
      if (tb < t1) t1 = tb;
    } else if (ax < bx0 || ax > gx1) return true;
    if (dz !== 0) {
      let ta = (bz0 - az) / dz, tb = (gz1 - az) / dz;
      if (ta > tb) { const s = ta; ta = tb; tb = s; }
      if (ta > t0) t0 = ta;
      if (tb < t1) t1 = tb;
    } else if (az < bz0 || az > gz1) return true;
    if (t0 > t1) return true;
    let ix = Math.floor((ax + dx * t0 - bx0) * binv), iz = Math.floor((az + dz * t0 - bz0) * binv);
    if (ix < 0) ix = 0; else if (ix >= bcols) ix = bcols - 1;
    if (iz < 0) iz = 0; else if (iz >= brows) iz = brows - 1;
    const stepX = dx > 0 ? 1 : -1, stepZ = dz > 0 ? 1 : -1;
    let tMaxX = dx > 0 ? (bx0 + (ix + 1) * bsize - ax) / dx : dx < 0 ? (bx0 + ix * bsize - ax) / dx : Infinity;
    let tMaxZ = dz > 0 ? (bz0 + (iz + 1) * bsize - az) / dz : dz < 0 ? (bz0 + iz * bsize - az) / dz : Infinity;
    const tDX = dx !== 0 ? bsize / Math.abs(dx) : Infinity, tDZ = dz !== 0 ? bsize / Math.abs(dz) : Infinity;
    const loX = (dx < 0 ? bx : ax) - radius, hiX = (dx < 0 ? ax : bx) + radius;
    const loZ = (dz < 0 ? bz : az) - radius, hiZ = (dz < 0 ? az : bz) + radius;
    const s = ++qstamp;
    for (;;) {
      const list = bins[iz * bcols + ix];
      if (list) {
        for (let j = 0; j < list.length; j++) {
          const b = list[j];
          if (b._q === s) continue;
          b._q = s;
          if (b.minX > hiX || b.maxX < loX || b.minZ > hiZ || b.maxZ < loZ) continue;
          if (segBoxDist2(ax, az, bx, bz, b) < rT2) return false;
        }
      }
      if (tMaxX < tMaxZ) {
        if (tMaxX > t1) break;
        ix += stepX;
        if (ix < 0 || ix >= bcols) break;
        tMaxX += tDX;
      } else {
        if (tMaxZ > t1) break;
        iz += stepZ;
        if (iz < 0 || iz >= brows) break;
        tMaxZ += tDZ;
      }
    }
    return true;
  }

  /* ------------------------------------------------------------- rasterise */

  function alloc(b) {
    ox = b.minX; oz = b.minZ;
    cols = Math.max(1, Math.ceil((b.maxX - b.minX) / cell - 1e-9));
    rows = Math.max(1, Math.ceil((b.maxZ - b.minZ) / cell - 1e-9));
    if (!(b.maxX > b.minX) || !(b.maxZ > b.minZ)) { cols = 0; rows = 0; }
    n = cols * rows;
    flag = new Uint8Array(n);
    wx = new Float64Array(n); wz = new Float64Array(n);
    mask = new Uint8Array(n);
    via = new Uint16Array(n);
    lock = new Uint8Array(n);
    outside = new Uint8Array(n);
    compAll = new Int32Array(n); compOpen = new Int32Array(n);
    gCost = new Float32Array(n); parent = new Int32Array(n);
    seen = new Uint32Array(n); closed = new Uint32Array(n);
    stack = new Int32Array(n);
    searchId = 0;
    off = Int32Array.from(DX.map((dx, d) => DZ[d] * cols + dx));
    lastBounds = { minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ };
  }

  function isClean(i, k) {
    if (i < 1 || k < 1 || i >= cols - 1 || k >= rows - 1) return false;
    const c = k * cols + i;
    return flag[c] === FREE && flag[c - 1] === FREE && flag[c + 1] === FREE &&
      flag[c - cols] === FREE && flag[c + cols] === FREE &&
      flag[c - cols - 1] === FREE && flag[c - cols + 1] === FREE &&
      flag[c + cols - 1] === FREE && flag[c + cols + 1] === FREE;
  }

  function bendClear(ax, az, vx, vz, bx, bz) {
    return freeAt(vx, vz) && clearLine(ax, az, vx, vz, false) && clearLine(vx, vz, bx, bz, false);
  }

  /** Squared distance from (x, z) to the nearest blocker listed around it; its surface point → (nbx, nbz). */
  function nearestBlocker(x, z) {
    const list = binAt(x, z);
    let best = Infinity;
    if (list) {
      for (let j = 0; j < list.length; j++) {
        const b = list[j];
        const cx = x < b.minX ? b.minX : x > b.maxX ? b.maxX : x;
        const cz = z < b.minZ ? b.minZ : z > b.maxZ ? b.maxZ : z;
        const d2 = (cx - x) * (cx - x) + (cz - z) * (cz - z);
        if (d2 < best) { best = d2; nbx = cx; nbz = cz; }
      }
    }
    return best;
  }

  /**
   * Finds a waypoint inside a cell whose centre is blocked: first any spot where the circle fits, then
   * that spot is walked away from the nearest surfaces until it has some air around it or sits midway
   * between them. In a narrow gap that puts every waypoint on the gap's centre line, so they line up.
   */
  function nudge(c, cx, cz) {
    let x = 0, z = 0, found = false;
    if (depen(cx, cz)) {
      const ax = dqx - cx, az = dqz - cz;
      if (ax >= -half && ax <= half && az >= -half && az <= half) { x = dqx; z = dqz; found = true; }
      else if (ax * ax + az * az > halfDiag * halfDiag + 1e-9) return false;   // nearest free point is beyond the cell
    }
    if (!found) {
      let best = Infinity;
      for (let a = -2; a <= 2; a++) {
        for (let b = -2; b <= 2; b++) {
          const d = a * a + b * b;
          if (d >= best || d === 0) continue;
          const sx = cx + a * cell * 0.2, sz = cz + b * cell * 0.2;
          if (freeAt(sx, sz)) { best = d; x = sx; z = sz; found = true; }
        }
      }
      if (!found) return false;
    }
    const want = (radius + AIR) * (radius + AIR);
    let d2 = nearestBlocker(x, z);
    for (let it = 0, step = cell * 0.2; it < 18 && d2 < want; it++, step *= 0.7) {
      const d = Math.sqrt(d2);
      if (!(d > 1e-9)) break;
      let tx = x + ((x - nbx) / d) * step, tz = z + ((z - nbz) / d) * step;
      if (tx < cx - half) tx = cx - half; else if (tx > cx + half) tx = cx + half;
      if (tz < cz - half) tz = cz - half; else if (tz > cz + half) tz = cz + half;
      const t2 = nearestBlocker(tx, tz);
      if (t2 > d2) { x = tx; z = tz; d2 = t2; }
      else nearestBlocker(x, z);                          // restore (nbx, nbz) for the next, shorter try
    }
    wx[c] = x; wz[c] = z;
    return true;
  }

  function raster(i0, k0, i1, k1) {
    if (!n) return;
    if (i0 < 0) i0 = 0;
    if (k0 < 0) k0 = 0;
    if (i1 >= cols) i1 = cols - 1;
    if (k1 >= rows) k1 = rows - 1;
    if (i0 > i1 || k0 > k1) return;
    for (let k = k0; k <= k1; k++) flag.fill(FREE, k * cols + i0, k * cols + i1 + 1);

    const invC = 1 / cell;
    for (let m = 0; m < blk.length; m++) {
      const b = blk[m];
      let a0 = Math.floor((b.minX - radius - ox) * invC), a1 = Math.floor((b.maxX + radius - ox) * invC);
      let c0 = Math.floor((b.minZ - radius - oz) * invC), c1 = Math.floor((b.maxZ + radius - oz) * invC);
      if (a0 < i0) a0 = i0;
      if (c0 < k0) c0 = k0;
      if (a1 > i1) a1 = i1;
      if (c1 > k1) c1 = k1;
      for (let k = c0; k <= c1; k++) {
        const z = oz + (k + 0.5) * cell;
        const ez = z < b.minZ ? b.minZ - z : z > b.maxZ ? z - b.maxZ : 0;
        const ez2 = ez * ez;
        if (ez2 >= r2) continue;
        const row = k * cols;
        for (let i = a0; i <= a1; i++) {
          const f = flag[row + i];
          if (f === 0) continue;
          const x = ox + (i + 0.5) * cell;
          const ex = x < b.minX ? b.minX - x : x > b.maxX ? x - b.maxX : 0;
          const d2 = ex * ex + ez2;
          if (d2 < solid2) flag[row + i] = 0;
          else if (d2 < r2) flag[row + i] = PARTIAL;
        }
      }
    }

    for (let k = k0; k <= k1; k++) {
      const row = k * cols, z = oz + (k + 0.5) * cell;
      for (let i = i0; i <= i1; i++) {
        const c = row + i, x = ox + (i + 0.5) * cell;
        if (flag[c] === FREE) { wx[c] = x; wz[c] = z; }
        else if (flag[c] === PARTIAL) flag[c] = nudge(c, x, z) ? NUDGED : 0;
        if (flag[c] === 0) { wx[c] = x; wz[c] = z; }
      }
    }

    // links: every link touching a cell of the region is recomputed
    const e0 = Math.max(0, i0 - 1), e1 = Math.min(cols - 1, i1 + 1);
    const f0 = Math.max(0, k0 - 1), f1 = Math.min(rows - 1, k1 + 1);
    for (let k = f0; k <= f1; k++) {
      for (let i = e0; i <= e1; i++) {
        const a = k * cols + i;
        const fa = flag[a];
        const cleanA = fa === FREE && isClean(i, k);
        for (let d = 0; d < 4; d++) {
          const ni = i + DX[d], nk = k + DZ[d];
          if (ni < 0 || ni >= cols || nk >= rows) continue;
          const b = nk * cols + ni;
          let pass = false, bend = 0;
          if (fa && flag[b]) {
            // deep inside open floor the link cannot touch anything; near geometry sweep the real circle
            pass = cleanA || isClean(ni, nk) || clearLine(wx[a], wz[a], wx[b], wz[b], false);
            if (!pass && (d & 1) === 0 && (fa === NUDGED || flag[b] === NUDGED)) {
              // a waypoint squeezed into a narrow gap often cannot be reached in a straight line from the
              // cell at the gap's mouth, but can by stepping sideways first: keep the link with its bend
              if (bendClear(wx[a], wz[a], wx[b], wz[a], wx[b], wz[b])) bend = 1;
              else if (bendClear(wx[a], wz[a], wx[a], wz[b], wx[b], wz[b])) bend = 2;
              pass = bend > 0;
            }
          }
          if (pass) { mask[a] |= 1 << d; mask[b] |= 1 << (d + 4); }
          else { mask[a] &= ~(1 << d); mask[b] &= ~(1 << (d + 4)); }
          via[a] &= ~((1 << d) | (1 << (d + 8)));
          via[b] &= ~((1 << (d + 4)) | (1 << (d + 12)));
          if (bend === 1) { via[a] |= 1 << d; via[b] |= 1 << (d + 12); }
          else if (bend === 2) { via[a] |= 1 << (d + 8); via[b] |= 1 << (d + 4); }
        }
      }
    }
    compDirtyAll = compDirtyOpen = outsideDirty = true;
  }

  /**
   * Flags the walkable cells that lie outside the building: everything that can be reached from the edge
   * of the grid without passing a wall or a door (open or shut). A level's bounding rectangle usually holds
   * such space — notches in the outline, the gap between two wings — and random wander points must not
   * land there. If nothing at all is enclosed (an open test floor) nothing counts as outside.
   */
  function markOutside() {
    outsideDirty = false;
    outside.fill(0);
    if (!n) return;
    const src = (world && world.boxes) || [];
    const invC = 1 / cell;
    for (let m = 0; m < src.length; m++) {
      const b = src[m];
      if (!b || b.tag !== 'door' || !(isFinite(b.minX) && isFinite(b.maxX) && isFinite(b.minZ) && isFinite(b.maxZ))) continue;
      let i0 = Math.floor((b.minX - lockR - ox) * invC) - 1, i1 = Math.floor((b.maxX + lockR - ox) * invC) + 1;
      let k0 = Math.floor((b.minZ - lockR - oz) * invC) - 1, k1 = Math.floor((b.maxZ + lockR - oz) * invC) + 1;
      if (i0 < 0) i0 = 0;
      if (k0 < 0) k0 = 0;
      if (i1 >= cols) i1 = cols - 1;
      if (k1 >= rows) k1 = rows - 1;
      for (let k = k0; k <= k1; k++) {
        for (let i = i0; i <= i1; i++) {
          const c = k * cols + i;
          if (flag[c] && pointBoxDist2(wx[c], wz[c], b) < lockR2) outside[c] = 2;   // a doorway: the flood stops here
        }
      }
    }
    let sp = 0;
    const seed = (c) => { if (flag[c] && !outside[c]) { outside[c] = 1; stack[sp++] = c; } };
    for (let i = 0; i < cols; i++) { seed(i); seed((rows - 1) * cols + i); }
    for (let k = 0; k < rows; k++) { seed(k * cols); seed(k * cols + cols - 1); }
    while (sp) {
      const c = stack[--sp];
      const m = mask[c];
      for (let d = 0; d < 8; d++) {
        if (!(m & (1 << d))) continue;
        const nb = c + off[d];
        if (outside[nb]) continue;
        outside[nb] = 1;
        stack[sp++] = nb;
      }
    }
    let inside = 0;
    for (let c = 0; c < n; c++) {
      if (outside[c] === 2) outside[c] = 0;
      else if (flag[c] && !outside[c]) inside++;
    }
    if (!inside) outside.fill(0);
  }

  function applyLocks() {
    lock.fill(0);
    lockList = [...locks.values()];
    const invC = 1 / cell;
    for (let m = 0; m < lockList.length; m++) {
      const b = lockList[m];
      let i0 = Math.floor((b.minX - lockR - ox) * invC) - 1, i1 = Math.floor((b.maxX + lockR - ox) * invC) + 1;
      let k0 = Math.floor((b.minZ - lockR - oz) * invC) - 1, k1 = Math.floor((b.maxZ + lockR - oz) * invC) + 1;
      if (i0 < 0) i0 = 0;
      if (k0 < 0) k0 = 0;
      if (i1 >= cols) i1 = cols - 1;
      if (k1 >= rows) k1 = rows - 1;
      for (let k = k0; k <= k1; k++) {
        for (let i = i0; i <= i1; i++) {
          const c = k * cols + i;
          if (flag[c] && pointBoxDist2(wx[c], wz[c], b) < lockR2) lock[c] = 1;
        }
      }
    }
    compDirtyOpen = true;
  }

  /** Rasterises the whole world again. Called on creation; call it after enabling/disabling non-door boxes. */
  function rebuild() {
    let b = fixedBounds || (world && typeof world.bounds === 'function' ? world.bounds() : null);
    if (!b || !isFinite(b.minX) || !isFinite(b.maxX) || !isFinite(b.minZ) || !isFinite(b.maxZ)) b = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
    alloc(b);
    setBlockers(collect());
    raster(0, 0, cols - 1, rows - 1);
    applyLocks();
    built = true;
    builtVersion = world && typeof world.version === 'number' ? world.version : -1;
    nav.version++;
  }

  /** Brings the grid up to date with the world: only the cells around added/removed/moved boxes are redone. */
  function sync() {
    if (!built) { rebuild(); return; }
    if (!auto || !world || typeof world.version !== 'number' || world.version === builtVersion) return;
    if (!fixedBounds) {
      const b = world.bounds();
      if (b.minX !== lastBounds.minX || b.maxX !== lastBounds.maxX || b.minZ !== lastBounds.minZ || b.maxZ !== lastBounds.maxZ) { rebuild(); return; }
    }
    const next = collect();
    const dirty = [];
    const still = new Set();
    for (let i = 0; i < next.length; i++) {
      const s = next[i], old = blkMap.get(s.src);
      if (!old) dirty.push(s);
      else {
        still.add(s.src);
        if (old.minX !== s.minX || old.maxX !== s.maxX || old.minZ !== s.minZ || old.maxZ !== s.maxZ) dirty.push(old, s);
      }
    }
    for (let i = 0; i < blk.length; i++) if (!still.has(blk[i].src) && !dirty.includes(blk[i])) dirty.push(blk[i]);
    builtVersion = world.version;
    outsideDirty = compDirtyOpen = true;                  // doors may have come or gone
    if (!dirty.length) return;
    setBlockers(next);
    const invC = 1 / cell, grow = radius + cell;
    for (let i = 0; i < dirty.length; i++) {
      const d = dirty[i];
      raster(Math.floor((d.minX - grow - ox) * invC), Math.floor((d.minZ - grow - oz) * invC),
             Math.floor((d.maxX + grow - ox) * invC), Math.floor((d.maxZ + grow - oz) * invC));
    }
    applyLocks();
    nav.version++;
  }

  /* ------------------------------------------------------------ components */

  function label(comp, useLocks) {
    if (outsideDirty) markOutside();
    comp.fill(-1);
    let id = 0, bestSize = 0, best = -1;
    for (let s = 0; s < n; s++) {
      if (!flag[s] || comp[s] >= 0 || (useLocks && lock[s])) continue;
      let sp = 0, size = 0;
      stack[sp++] = s;
      comp[s] = id;
      while (sp) {
        const c = stack[--sp];
        if (!outside[c]) size++;                          // the main area is the biggest one indoors
        const m = mask[c];
        for (let d = 0; d < 8; d++) {
          if (!(m & (1 << d))) continue;
          const nb = c + off[d];
          if (comp[nb] >= 0 || (useLocks && lock[nb])) continue;
          comp[nb] = id;
          stack[sp++] = nb;
        }
      }
      if (size > bestSize) { bestSize = size; best = id; }
      id++;
    }
    if (origin && n) {
      const c = cellAt(origin.x, origin.z);
      if (c >= 0 && comp[c] >= 0) best = comp[c];
    }
    return best;
  }

  function components(useLocks) {
    if (useLocks) {
      if (compDirtyOpen) { mainOpen = label(compOpen, true); compDirtyOpen = false; }
      return compOpen;
    }
    if (compDirtyAll) { label(compAll, false); compDirtyAll = false; }
    return compAll;
  }

  /* ------------------------------------------------------------------ snap */

  function cellAt(x, z) {
    const i = Math.floor((x - ox) / cell), k = Math.floor((z - oz) / cell);
    if (i < 0 || k < 0 || i >= cols || k >= rows) return -1;
    return k * cols + i;
  }

  /**
   * Ties a world point to the grid → snapRes {x, z, cell}: the point itself when a circle fits there (or the
   * nearest spot where it does) plus the walkable cell to enter the grid through. `comp`/`want` restrict
   * the cell to one connected region. Returns false when nothing walkable lies within the snap distance.
   */
  function snap(x, z, useLocks, comp, want) {
    let exact = true, sx = x, sz = z;
    if (!freeAt(x, z)) {
      if (depen(x, z) && (dqx - x) * (dqx - x) + (dqz - z) * (dqz - z) <= snapDist * snapDist) { sx = dqx; sz = dqz; }
      else exact = false;
    }
    if (!n) {
      if (!exact) return false;
      snapRes.x = sx; snapRes.z = sz; snapRes.cell = -1;
      return true;
    }
    if (exact) {
      const c = cellAt(sx, sz);
      if (c >= 0 && flag[c] && !(useLocks && lock[c]) && (want < 0 || comp[c] === want) &&
          clearLine(wx[c], wz[c], sx, sz, useLocks)) {
        snapRes.x = sx; snapRes.z = sz; snapRes.cell = c;
        return true;
      }
    }
    // every acceptable cell within reach of the original point
    const reach = Math.ceil(snapDist / cell) + 1;
    const ci = Math.floor((x - ox) / cell), ck = Math.floor((z - oz) / cell);
    const lim2 = (snapDist + 1e-9) * (snapDist + 1e-9);
    let m = 0, nearest = -1, nearD = Infinity;
    for (let k = Math.max(0, ck - reach); k <= Math.min(rows - 1, ck + reach); k++) {
      for (let i = Math.max(0, ci - reach); i <= Math.min(cols - 1, ci + reach); i++) {
        const c = k * cols + i;
        if (!flag[c] || (useLocks && lock[c]) || (want >= 0 && comp[c] !== want)) continue;
        const d2 = (wx[c] - x) * (wx[c] - x) + (wz[c] - z) * (wz[c] - z);
        if (d2 > lim2) continue;
        if (d2 < nearD) { nearD = d2; nearest = c; }
        candC[m] = c; candD[m] = (wx[c] - sx) * (wx[c] - sx) + (wz[c] - sz) * (wz[c] - sz); m++;
      }
    }
    if (!m) return false;
    let geo = -1;
    if (exact) {
      // nearest first: a cell the exact point can walk straight to
      for (let taken = 0; taken < m && taken < 24; taken++) {
        let bi = -1, bd = Infinity;
        for (let j = 0; j < m; j++) if (candD[j] < bd) { bd = candD[j]; bi = j; }
        if (bi < 0) break;
        const c = candC[bi];
        candD[bi] = Infinity;
        if (clearLine(wx[c], wz[c], sx, sz, useLocks)) {
          snapRes.x = sx; snapRes.z = sz; snapRes.cell = c;
          return true;
        }
        if (geo < 0 && useLocks && clearLine(wx[c], wz[c], sx, sz, false)) geo = c;
      }
    }
    // no straight walk from the point to any cell (it is inside something, or behind a locked door's
    // threshold): use a waypoint itself — one on our side of the walls if possible, else the nearest
    const c = geo >= 0 ? geo : nearest;
    snapRes.x = wx[c]; snapRes.z = wz[c]; snapRes.cell = c;
    return true;
  }

  /* -------------------------------------------------------------------- A* */

  function hpush(node, f) {
    if (hn === hN.length) {
      const nN = new Int32Array(hn * 2), nF = new Float32Array(hn * 2);
      nN.set(hN); nF.set(hF);
      hN = nN; hF = nF;
    }
    let i = hn++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (hF[p] <= f) break;
      hF[i] = hF[p]; hN[i] = hN[p];
      i = p;
    }
    hF[i] = f; hN[i] = node;
  }

  function hpop() {
    const top = hN[0];
    hn--;
    if (hn > 0) {
      const f = hF[hn], nd = hN[hn];
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= hn) break;
        if (c + 1 < hn && hF[c + 1] < hF[c]) c++;
        if (hF[c] >= f) break;
        hF[i] = hF[c]; hN[i] = hN[c];
        i = c;
      }
      hF[i] = f; hN[i] = nd;
    }
    return top;
  }

  /** A* over the verified links. Returns true and leaves the parent chain goal → start. */
  function astar(start, goal, useLocks) {
    if (++searchId >= 0xfffffff0) { seen.fill(0); closed.fill(0); searchId = 1; }
    const sid = searchId;
    // a route between two indoor points should stay indoors even where an outside door would let it out
    if (outsideDirty) markOutside();
    const indoors = !outside[start] && !outside[goal];
    const gx = wx[goal], gz = wz[goal];
    hn = 0;
    gCost[start] = 0; parent[start] = -1; seen[start] = sid;
    hpush(start, 0);
    lastExpanded = 0;
    while (hn > 0) {
      const c = hpop();
      if (closed[c] === sid) continue;
      closed[c] = sid;
      lastExpanded++;
      if (c === goal) return true;
      const m = mask[c], g = gCost[c], cx = wx[c], cz = wz[c], v = via[c];
      for (let d = 0; d < 8; d++) {
        if (!(m & (1 << d))) continue;
        const nb = c + off[d];
        if (closed[nb] === sid || (useLocks && lock[nb])) continue;
        const ex = wx[nb] - cx, ez = wz[nb] - cz;
        let step = v !== 0 && (v & (0x101 << d)) !== 0 ? Math.abs(ex) + Math.abs(ez) : Math.sqrt(ex * ex + ez * ez);
        if (indoors && outside[nb]) step *= OUTSIDE_COST;
        const ng = g + step;
        if (seen[nb] === sid && ng >= gCost[nb]) continue;
        seen[nb] = sid;
        gCost[nb] = ng;
        parent[nb] = c;
        let hx = wx[nb] - gx, hz = wz[nb] - gz;
        if (hx < 0) hx = -hx;
        if (hz < 0) hz = -hz;
        hpush(nb, ng + (hx > hz ? hx + OCT * hz : hz + OCT * hx) * 1.001);
      }
    }
    return false;
  }

  /* --------------------------------------------------------- path smoothing */

  /** Greedy string pull of px/pz[0..m) into qx/qz; returns the new count. */
  function pull(m, useLocks) {
    let k = 0, a = 0;
    qx[k] = px[0]; qz[k] = pz[0]; k++;
    for (let i = 2; i < m; i++) {
      if (!clearLine(px[a], pz[a], px[i], pz[i], useLocks)) {
        qx[k] = px[i - 1]; qz[k] = pz[i - 1]; k++;
        a = i - 1;
      }
    }
    qx[k] = px[m - 1]; qz[k] = pz[m - 1]; k++;
    return k;
  }

  function reverse(xs, zs, m) {
    for (let i = 0, j = m - 1; i < j; i++, j--) {
      const tx = xs[i]; xs[i] = xs[j]; xs[j] = tx;
      const tz = zs[i]; zs[i] = zs[j]; zs[j] = tz;
    }
  }

  /** Closest blocker surface point to (x, z) lying on the (dx, dz) side, within `maxD`; false if none. */
  function blockerToward(x, z, dx, dz, maxD) {
    let best = maxD * maxD, found = false;
    const i0 = Math.max(0, Math.floor((x - maxD - bx0) * binv)), i1 = Math.min(bcols - 1, Math.floor((x + maxD - bx0) * binv));
    const k0 = Math.max(0, Math.floor((z - maxD - bz0) * binv)), k1 = Math.min(brows - 1, Math.floor((z + maxD - bz0) * binv));
    for (let k = k0; k <= k1; k++) {
      for (let i = i0; i <= i1; i++) {
        const list = bins[k * bcols + i];
        if (!list) continue;
        for (let j = 0; j < list.length; j++) {
          const b = list[j];
          const cx = x < b.minX ? b.minX : x > b.maxX ? b.maxX : x;
          const cz = z < b.minZ ? b.minZ : z > b.maxZ ? b.maxZ : z;
          const ex = cx - x, ez = cz - z, d2 = ex * ex + ez * ez;
          if (d2 >= best || ex * dx + ez * dz <= 0) continue;
          best = d2; nbx = cx; nbz = cz; found = true;
        }
      }
    }
    return found;
  }

  /**
   * Tightens the corners of px/pz[0..m): each is dropped if its neighbours see each other, otherwise slid
   * toward their chord and then in against the obstacle it is rounding, as far as the geometry allows.
   */
  function tighten(m, useLocks, backward) {
    let i = backward ? m - 2 : 1;
    while (i >= 1 && i < m - 1) {
      const ax = px[i - 1], az = pz[i - 1], cx = px[i + 1], cz = pz[i + 1];
      if (clearLine(ax, az, cx, cz, useLocks)) {
        for (let j = i; j < m - 1; j++) { px[j] = px[j + 1]; pz[j] = pz[j + 1]; }
        m--;
        if (backward) i--;
        continue;
      }
      const ux = cx - ax, uz = cz - az, l2 = ux * ux + uz * uz;
      for (let round = 0; round < 2; round++) {
        const bx = px[i], bz = pz[i];
        // closest point of the chord a–c to the corner
        let t = l2 > 0 ? ((bx - ax) * ux + (bz - az) * uz) / l2 : 0;
        if (t < 0.02) t = 0.02; else if (t > 0.98) t = 0.98;
        let mx = ax + ux * t - bx, mz = az + uz * t - bz;
        if (mx * mx + mz * mz < 1e-6) break;
        if (round === 1) {
          // second move: straight in toward the obstacle on the inside of the turn, to touching distance
          if (!blockerToward(bx, bz, mx, mz, radius + cell * 2)) break;
          const ex = bx - nbx, ez = bz - nbz, d = Math.sqrt(ex * ex + ez * ez);
          if (d <= radius + 1e-3) break;
          const k = (radius + 3e-4) / d;
          mx = nbx + ex * k - bx; mz = nbz + ez * k - bz;
        }
        let lo = 0, hi = 1;
        for (let it = 0; it < 6; it++) {
          const s = it === 0 && round === 1 ? 1 : (lo + hi) * 0.5, x = bx + mx * s, z = bz + mz * s;
          if (clearLine(ax, az, x, z, useLocks) && clearLine(x, z, cx, cz, useLocks)) { lo = s; if (s === 1) break; } else hi = s;
        }
        if (lo > 0) {
          const x = bx + mx * lo, z = bz + mz * lo;
          const before = Math.hypot(bx - ax, bz - az) + Math.hypot(cx - bx, cz - bz);
          const after = Math.hypot(x - ax, z - az) + Math.hypot(cx - x, cz - z);
          if (after < before) { px[i] = x; pz[i] = z; }
        }
      }
      i += backward ? -1 : 1;
    }
    return m;
  }

  /** Drops every point of px/pz[0..m) whose neighbours can see each other. */
  function prune(m, useLocks) {
    for (let pass = 0; pass < 4 && m > 2; pass++) {
      let removed = false;
      for (let i = 1; i < m - 1;) {
        if (clearLine(px[i - 1], pz[i - 1], px[i + 1], pz[i + 1], useLocks)) {
          for (let j = i; j < m - 1; j++) { px[j] = px[j + 1]; pz[j] = pz[j + 1]; }
          m--;
          removed = true;
        } else i++;
      }
      if (!removed) break;
    }
    return m;
  }

  function buildPath(m, useLocks) {
    // m raw points in px/pz
    if (m > 2) {
      let k = pull(m, useLocks);
      reverse(qx, qz, k);
      for (let i = 0; i < k; i++) { px[i] = qx[i]; pz[i] = qz[i]; }
      k = pull(k, useLocks);
      reverse(qx, qz, k);
      for (let i = 0; i < k; i++) { px[i] = qx[i]; pz[i] = qz[i]; }
      m = k;
      if (m > 2) m = tighten(m, useLocks, false);
      if (m > 2) m = tighten(m, useLocks, true);
      if (m > 2) m = prune(m, useLocks);
    }
    const out = [{ x: px[0], z: pz[0] }];
    for (let i = 1; i < m; i++) {
      const last = out[out.length - 1];
      const ex = px[i] - last.x, ez = pz[i] - last.z;
      if (ex * ex + ez * ez < 1e-8 && i < m - 1) continue;     // drop duplicates (keep the final point)
      out.push({ x: px[i], z: pz[i] });
    }
    if (out.length > 2) {
      const a = out[out.length - 2], b = out[out.length - 1];
      if ((a.x - b.x) * (a.x - b.x) + (a.z - b.z) * (a.z - b.z) < 1e-8) out.splice(out.length - 2, 1);
    }
    if (out.length < 2) out.push({ x: out[0].x, z: out[0].z });
    return out;
  }

  /* ------------------------------------------------------------- public API */

  /**
   * Shortest walkable route from `from` to `to` (objects with x, z) for a circle of the nav radius.
   * Returns an array of fresh {x, z} points — the first is the start, the last the target, both moved to the
   * nearest walkable spot if needed (≤ 1.5 m) — or null when there is no route.
   *   allowLocked  true: regions blocked with setRegionBlocked() are passable
   *   partial      true: when the target cannot be reached, path to the reachable spot closest to it instead
   */
  function findPath(from, to, options) {
    if (!from || !to) return null;
    const fx = +from.x, fz = +from.z, tx = +to.x, tz = +to.z;
    if (!(isFinite(fx) && isFinite(fz) && isFinite(tx) && isFinite(tz))) return null;
    sync();
    const useLocks = !(options && options.allowLocked) && lockList.length > 0;
    lastExpanded = 0;

    // straight shot: nothing in the way at all
    if (freeAt(fx, fz) && freeAt(tx, tz) && clearLine(fx, fz, tx, tz, useLocks)) {
      return [{ x: fx, z: fz }, { x: tx, z: tz }];
    }
    if (!n) return null;

    const comp = components(useLocks);
    if (!snap(fx, fz, useLocks, comp, -1)) return null;
    const sx = snapRes.x, sz = snapRes.z, sc = snapRes.cell;
    let gx, gz, gc;
    if (snap(tx, tz, useLocks, comp, comp[sc])) {
      gx = snapRes.x; gz = snapRes.z; gc = snapRes.cell;
    } else if (options && options.partial) {
      // closest reachable waypoint to the target
      const want = comp[sc];
      let best = -1, bd = Infinity;
      for (let c = 0; c < n; c++) {
        if (comp[c] !== want) continue;
        const d = (wx[c] - tx) * (wx[c] - tx) + (wz[c] - tz) * (wz[c] - tz);
        if (d < bd) { bd = d; best = c; }
      }
      if (best < 0) return null;
      gx = wx[best]; gz = wz[best]; gc = best;
    } else return null;

    let m = 0;
    if (sc === gc) {
      px[m] = sx; pz[m] = sz; m++;
      px[m] = wx[sc]; pz[m] = wz[sc]; m++;
      px[m] = gx; pz[m] = gz; m++;
    } else {
      if (!astar(sc, gc, useLocks)) return null;
      // goal → start (reversed below), inserting the bend of every link that has one
      px[m] = gx; pz[m] = gz; m++;
      for (let c = gc; c >= 0; c = parent[c]) {
        px[m] = wx[c]; pz[m] = wz[c]; m++;
        const p = parent[c];
        if (p >= 0 && via[c] !== 0) {
          const step = p - c;
          for (let d = 0; d < 8; d++) {
            if (off[d] !== step) continue;
            if (via[c] & (1 << d)) { px[m] = wx[p]; pz[m] = wz[c]; m++; }
            else if (via[c] & (1 << (d + 8))) { px[m] = wx[c]; pz[m] = wz[p]; m++; }
            break;
          }
        }
      }
      px[m] = sx; pz[m] = sz; m++;
      reverse(px, pz, m);
    }
    return buildPath(m, useLocks);
  }

  /** Marks the cells around a box (a locked door) impassable for findPath unless allowLocked is set. */
  function setRegionBlocked(box, blocked) {
    if (!box) return;
    sync();
    if (blocked) {
      if (!(isFinite(box.minX) && isFinite(box.maxX) && isFinite(box.minZ) && isFinite(box.maxZ))) return;
      locks.set(box, { minX: Math.min(box.minX, box.maxX), maxX: Math.max(box.minX, box.maxX),
                       minZ: Math.min(box.minZ, box.maxZ), maxZ: Math.max(box.minZ, box.maxZ) });
    } else if (!locks.delete(box)) return;
    applyLocks();
  }

  /** The nearest spot to (x, z) where an actor fits: the point itself if it is free. null if none within 1.5 m. */
  function nearestFree(x, z) {
    if (!(isFinite(x) && isFinite(z))) return null;
    sync();
    if (!snap(+x, +z, false, null, -1)) return null;
    return { x: snapRes.x, z: snapRes.z };
  }

  /**
   * A random walkable point with comfortable clearance. With `near` ({x, z}) the point is reachable from
   * there without passing a blocked region and, with `maxDist`, no further away than that (straight line).
   * Without `near` it lies in the level's main connected area. Never outside the building (unless `near`
   * is). `rng` is a () → [0, 1) function (makeRng).
   */
  function randomPoint(rng, near, maxDist) {
    sync();
    const rnd = typeof rng === 'function' ? rng : Math.random;
    const hasNear = !!near && isFinite(near.x) && isFinite(near.z);
    const fallback = hasNear ? { x: +near.x, z: +near.z }
      : { x: ox + cols * cell * 0.5, z: oz + rows * cell * 0.5 };
    if (!n) return fallback;
    const comp = components(true);
    let want = mainOpen, indoors = true;
    if (hasNear && snap(+near.x, +near.z, true, comp, -1)) {
      want = comp[snapRes.cell];
      indoors = !outside[snapRes.cell];                   // someone standing outside may wander outside
      fallback.x = snapRes.x; fallback.z = snapRes.z;
    }
    if (want < 0) return fallback;
    let i0 = 0, i1 = cols - 1, k0 = 0, k1 = rows - 1, lim2 = Infinity;
    if (hasNear && maxDist > 0 && isFinite(maxDist)) {
      i0 = Math.max(0, Math.floor((near.x - maxDist - ox) / cell)); i1 = Math.min(cols - 1, Math.floor((near.x + maxDist - ox) / cell));
      k0 = Math.max(0, Math.floor((near.z - maxDist - oz) / cell)); k1 = Math.min(rows - 1, Math.floor((near.z + maxDist - oz) / cell));
      lim2 = maxDist * maxDist;
      if (i0 > i1 || k0 > k1) return fallback;
    }
    const good = (c) => flag[c] === FREE && !lock[c] && comp[c] === want && !(indoors && outside[c]) &&
      (lim2 === Infinity || (wx[c] - near.x) * (wx[c] - near.x) + (wz[c] - near.z) * (wz[c] - near.z) <= lim2);
    let pick = -1;
    for (let tries = 0; tries < 48 && pick < 0; tries++) {
      const i = i0 + Math.min(i1 - i0, Math.floor(rnd() * (i1 - i0 + 1)));
      const k = k0 + Math.min(k1 - k0, Math.floor(rnd() * (k1 - k0 + 1)));
      if (good(k * cols + i)) pick = k * cols + i;
    }
    if (pick < 0) {
      // sparse area: enumerate, then choose
      let count = 0;
      for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) if (good(k * cols + i)) count++;
      if (!count) {
        // relax "comfortable" to any walkable cell before giving up
        let best = -1, bd = Infinity;
        for (let k = k0; k <= k1; k++) {
          for (let i = i0; i <= i1; i++) {
            const c = k * cols + i;
            if (!flag[c] || lock[c] || comp[c] !== want || (indoors && outside[c])) continue;
            const d = hasNear ? (wx[c] - near.x) * (wx[c] - near.x) + (wz[c] - near.z) * (wz[c] - near.z) : rnd();
            if (d < bd && (lim2 === Infinity || !hasNear || d <= lim2)) { bd = d; best = c; }
          }
        }
        return best >= 0 ? { x: wx[best], z: wz[best] } : fallback;
      }
      let idx = Math.min(count - 1, Math.floor(rnd() * count));
      for (let k = k0; k <= k1 && pick < 0; k++) {
        for (let i = i0; i <= i1; i++) {
          if (good(k * cols + i) && idx-- === 0) { pick = k * cols + i; break; }
        }
      }
    }
    // scatter inside the cell so points do not line up on the grid
    const jx = wx[pick] + (rnd() - 0.5) * cell * 0.8, jz = wz[pick] + (rnd() - 0.5) * cell * 0.8;
    if (freeAt(jx, jz) && clearLine(wx[pick], wz[pick], jx, jz, true) &&
        (lim2 === Infinity || (jx - near.x) * (jx - near.x) + (jz - near.z) * (jz - near.z) <= lim2)) {
      return { x: jx, z: jz };
    }
    return { x: wx[pick], z: wz[pick] };
  }

  /** True when an actor can walk the straight line a → b (objects with x, z). */
  function publicClearLine(a, b, options) {
    sync();
    const useLocks = !(options && options.allowLocked) && lockList.length > 0;
    return freeAt(a.x, a.z) && freeAt(b.x, b.z) && clearLine(a.x, a.z, b.x, b.z, useLocks);
  }

  /** True when findPath(from, to) would succeed — without running the search. */
  function reachable(from, to, options) {
    if (!from || !to) return false;
    sync();
    const useLocks = !(options && options.allowLocked) && lockList.length > 0;
    if (freeAt(from.x, from.z) && freeAt(to.x, to.z) && clearLine(from.x, from.z, to.x, to.z, useLocks)) return true;
    if (!n) return false;
    const comp = components(useLocks);
    if (!snap(+from.x, +from.z, useLocks, comp, -1)) return false;
    return snap(+to.x, +to.z, useLocks, comp, comp[snapRes.cell]);
  }

  function pathLength(path) {
    let len = 0;
    if (path) for (let i = 1; i < path.length; i++) len += Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z);
    return len;
  }

  /**
   * The door boxes (tag 'door', open or closed) a path passes through, in walking order:
   * [{ box, owner, index (path segment), x, z (where the path meets the door) }].
   */
  function doorsOnPath(path) {
    const out = [];
    if (!path || !world || !world.boxes) return out;
    const src = world.boxes;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i];
      const first = out.length;
      for (let j = 0; j < src.length; j++) {
        const d = src[j];
        if (!d || d.tag !== 'door') continue;
        if (segBoxDist2(a.x, a.z, b.x, b.z, d) >= r2) continue;
        if (out.some((e) => e.box === d)) continue;
        // parameter of the closest approach to the door's centre
        const cx = (d.minX + d.maxX) * 0.5, cz = (d.minZ + d.maxZ) * 0.5;
        const ux = b.x - a.x, uz = b.z - a.z, l2 = ux * ux + uz * uz;
        let t = l2 > 0 ? ((cx - a.x) * ux + (cz - a.z) * uz) / l2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        out.push({ box: d, owner: d.owner === undefined ? null : d.owner, index: i - 1, t, x: a.x + ux * t, z: a.z + uz * t });
      }
      if (out.length - first > 1) {
        const part = out.splice(first).sort((p, q) => p.t - q.t);
        for (const e of part) out.push(e);
      }
    }
    return out;
  }

  const nav = {
    cell, radius,
    version: 0,
    rebuild, findPath, setRegionBlocked, nearestFree, randomPoint,
    clearLine: publicClearLine, reachable, pathLength, doorsOnPath,
    /** True when a circle of the nav radius fits at (x, z). */
    isFree(x, z) { sync(); return freeAt(x, z); },
    /** Grid facts for debugging and tests. */
    info() {
      sync();
      if (outsideDirty) markOutside();
      let free = 0, nudged = 0, locked = 0, out = 0;
      for (let c = 0; c < n; c++) { if (flag[c]) free++; if (flag[c] === NUDGED) nudged++; if (lock[c]) locked++; if (outside[c]) out++; }
      return { cols, rows, cell, radius, minX: ox, minZ: oz, cells: n, free, nudged, locked, outside: out, blockers: blk.length,
               regions: lockList.length, expanded: lastExpanded };
    },
    /** Calls fn(x, z, state, linkMask, locked, outside) for every walkable cell — state 1 centre, 2 nudged. */
    debugCells(fn) {
      sync();
      if (outsideDirty) markOutside();
      for (let c = 0; c < n; c++) if (flag[c]) fn(wx[c], wz[c], flag[c], mask[c], lock[c] > 0, outside[c] > 0);
    },
  };

  rebuild();
  return nav;
}
