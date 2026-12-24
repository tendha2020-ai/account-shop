// blood.js — the blood of "Dont Go In There": what the ward shows of what happens at night, creeping in over the week.
//
// The owners asked for blood (not gore: no bodies opened, no organs, nothing cut off). It has to feel like a hospital
// where something terrible happens at night, and it escalates: Monday almost nothing (one dried spot under Room 9's
// door that only the torch finds), Friday a trail from the service lift to Room 9 and the room itself.
//
// EXPORTS
//   initBlood() → blood (also G.blood; a second call returns the same object)
//   bloodScares(helpers) → [scare defs]   the three blood scares, in scares.js's pool format (scares.js adds them)
//
// G.blood
//   apply(night)                the cumulative set-dressing for that night (called on night:start; clears first)
//   clear()                     every decal, drop and prop this module added (night:stop, the menu, restart)
//   splash(x, z, opts)          one fresh decal now → handle   opts { y, cell = 'splash', size, rot, age, wall, ceiling, grow }
//   trail(points, opts)         decals along a path → [handles]  opts { kind 'drops' | 'drag' | 'steps' | 'smear', age, width }
//   remove(handle)              take one dynamic decal away
//   beat(name, opts)            story hooks (night5_room.js): 'inject' (the drip from bed 9), 'round' (his apron)
//   update(dt)                  main.js, after the scares (animations, falling drops, the chase drips)
//   list                        debug: what is placed right now [{ id, night, cell, room, x, y, z, age }]
//   stats()                     debug: { static, dynamic, drops, layers, drawn }
//   CELLS                       atlas cell names
//
// HOW IT IS DRAWN (draw calls: phones run q=low with ≤ 200 a view)
//   Every decal is one instance of a quad in an InstancedMesh ("layer") that shares a single procedural atlas (colour,
//   normal map and a "grow/thickness" map, generated here once at boot). One layer per room (parented to the room's
//   group, so it is culled with the room), one per door leaf that carries blood (it swings with the leaf), one for
//   the dynamic decals of scares and the chase, one for falling drops. Per instance: atlas cell, growth (the reveal
//   threshold against the cell's arrival map: pools spread, prints slide down, stains bloom) and age (0 fresh: glossy
//   dark red; 1 old: matte brown — thin parts dry first, so a drying pool gets brown edges round a wet middle).
//   The material is MeshPhong (low) or MeshStandard (medium/high) with the atlas normal map, so fresh blood catches
//   the torch. A view of the hall end adds about 5 draw calls.
//
// Never on the eight WORLD_SIGNATURES wall spots (signature.js). settings.reduceFlashes keeps all of it (not a flash).

import { THREE, G, events, clamp, clamp01, lerp, smoothstep, makeRng } from './core.js';
import * as audio from './audio.js';
import { getQuality } from './render.js';
import { WORLD_SIGNATURES } from './signature.js';
import { BEDS } from './leveldata.js';

const PI = Math.PI;
const N = 0, W = PI / 2, E = -PI / 2, S = PI;
const safe = (fn, fb) => { try { return fn(); } catch (err) { if (G.debug) console.warn('[blood]', err); return fb; } };

let blood = null;

/* =================================================================================================== the atlas */
// Grid of 4 × 4 cells; [gx, gy, gw, gh] in cells, v up (gy 0 is the bottom row).
const CELLS = {
  pool: [0, 3, 1, 1], splash: [1, 3, 1, 1], smear: [2, 3, 1, 1], wiped: [3, 3, 1, 1],
  hand: [0, 2, 1, 1], handSmear: [1, 2, 1, 1], drips: [2, 1, 1, 2], drag: [3, 1, 1, 2],
  spatter: [0, 1, 1, 1], soak: [1, 1, 1, 1],
  drops: [0, 0, 1, 1], foot: [1, 0, 1, 1], ceil: [2, 0, 1, 1], water: [3, 0, 1, 1],
};

/* ---- noise (hash value noise, fbm) ---- */
function hash2(ix, iy, seed) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed + 1, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function vnoise(x, y, seed) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed), b = hash2(ix + 1, iy, seed), c = hash2(ix, iy + 1, seed), d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
function fbm(x, y, seed, oct = 4) {
  let s = 0, a = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { s += a * vnoise(x * f, y * f, seed + i * 31); n += a; a *= 0.5; f *= 2.03; }
  return s / n;
}
const edgeFade = (u, v, m = 0.035) => smoothstep(0, m, Math.min(u, v, 1 - u, 1 - v));

/**
 * A cell: W × H pixels, arrays (row 0 = v 0 at the bottom): A coverage, T thickness 0..1, R arrival 0..1 (growth
 * order), D dilution 0..1 (watery pink).
 */
function cell(Wp, Hp) {
  const n = Wp * Hp;
  return { W: Wp, H: Hp, A: new Float32Array(n), T: new Float32Array(n), R: new Float32Array(n), D: new Float32Array(n) };
}
function each(c, fn) {
  const { W: Wp, H: Hp } = c;
  for (let y = 0, i = 0; y < Hp; y++) for (let x = 0; x < Wp; x++, i++) fn((x + 0.5) / Wp, (y + 0.5) / Hp, i, x, y);
}
const put = (c, i, a, t, r = 0, d = 0) => {
  if (a > c.A[i]) { c.A[i] = a; c.R[i] = r; }
  if (t > c.T[i]) c.T[i] = t;
  if (d) c.D[i] = Math.max(c.D[i], d);
};

/* ---- the cells ---- */

function gPool(c, seed) {
  // a pool on a hard floor: one compact body whose outline wanders (radial noise on a warped domain — metaball lobes
  // read as a cartoon "cherry"), two or three tongues where the floor falls, a crisp grainy meniscus, thin bright-red
  // edges round a deep near-black middle, and the droplets that landed round it
  const rnd = makeRng(seed);
  const dirA = rnd() * PI * 2, tongues = [];
  for (let n = 0; n < 3; n++) tongues.push([dirA + (rnd() - 0.5) * 2.4, 0.04 + rnd() * 0.09, 0.22 + rnd() * 0.3]);
  const sats = [];
  for (let n = 0; n < 18; n++) { const a = rnd() * PI * 2, d0 = 0.34 + rnd() * 0.1; sats.push([0.5 + Math.cos(a) * d0, 0.5 + Math.sin(a) * d0, 0.005 + rnd() * rnd() * 0.014]); }
  for (const sa of sats) box(c, sa[0] - sa[2] * 1.5, sa[1] - sa[2] * 1.5, sa[0] + sa[2] * 1.5, sa[1] + sa[2] * 1.5, (u, v, i) => {
    const e = Math.hypot(u - sa[0], v - sa[1]) / sa[2];
    const a = smoothstep(1.1, 0.8, e) * edgeFade(u, v);
    if (a > 0.01) put(c, i, a, 0.45 + 0.3 * (1 - e), clamp01(Math.hypot(sa[0] - 0.5, sa[1] - 0.5) / 0.46));
  });
  each(c, (u, v, i) => {
    const wx = (fbm(u * 3 + 7, v * 3, seed + 21, 3) - 0.5) * 0.09, wy = (fbm(u * 3, v * 3 + 5, seed + 22, 3) - 0.5) * 0.09;
    const dx = u - 0.5 + wx, dy = v - 0.5 + wy, d = Math.hypot(dx, dy), th = Math.atan2(dy, dx);
    let rad = 0.27 * (0.76 + 0.34 * fbm(Math.cos(th) * 1.3 + 3, Math.sin(th) * 1.3 + 3, seed, 4));
    for (const t of tongues) {
      const da = Math.abs((((th - t[0]) % (PI * 2)) + PI * 3) % (PI * 2) - PI);
      const k = Math.max(0, 1 - da / t[2]);
      rad += t[1] * k * k * (0.7 + 0.3 * k);
    }
    rad = Math.min(rad, 0.44);
    const e = d - rad + (fbm(u * 30, v * 30, seed + 11, 2) - 0.5) * 0.014;
    const a = smoothstep(0.005, -0.005, e) * edgeFade(u, v);
    if (a <= 0) return;
    // a narrow meniscus (most of the rise in the outer 2 % of the cell), then a gentle deepening toward the middle:
    // a wide steep rim lit by the torch reads as a black outline round a sticker
    const t = clamp01(0.3 + 0.4 * smoothstep(0, 1, clamp01(-e / 0.02)) + 0.3 * smoothstep(0, 1, clamp01(-e / 0.14)));
    const r = clamp01(d / (rad + 1e-4) * 0.92 + (fbm(u * 5, v * 5, seed + 5, 3) - 0.5) * 0.15);
    put(c, i, a, t, r);
  });
}

function gSplash(c, seed) {
  // a drop that fell from height: a disc with a crown of spikes and the satellite droplets thrown past them
  const rnd = makeRng(seed), r0 = 0.12, spikes = [];
  for (let k = 0; k < 20; k++) spikes.push([rnd() * PI * 2, 0.06 + rnd() * 0.12, 0.02 + rnd() * rnd() * 0.12]);
  const sats = [];
  for (const s of spikes) {
    const n = (rnd() * 3) | 0;
    for (let j = 0; j < n; j++) { const dd = r0 + s[2] + 0.03 + rnd() * 0.18, a = s[0] + (rnd() - 0.5) * 0.08; sats.push([0.5 + Math.cos(a) * dd, 0.5 + Math.sin(a) * dd, 0.006 + rnd() * 0.016, a]); }
  }
  each(c, (u, v, i) => {
    const dx = u - 0.5, dy = v - 0.5, d = Math.hypot(dx, dy), th = Math.atan2(dy, dx);
    let rad = r0 * (0.9 + 0.2 * fbm(Math.cos(th) * 2 + 3, Math.sin(th) * 2 + 3, seed, 3));
    for (const s of spikes) {
      const da = Math.abs((((th - s[0]) % (PI * 2)) + PI * 3) % (PI * 2) - PI);
      const k = 1 - da / s[1] * 3;
      if (k > 0) rad += s[2] * k * k;
    }
    let a = smoothstep(rad + 0.008, rad - 0.004, d);
    let t = a * (0.55 + 0.35 * (1 - clamp01(d / r0)));
    for (const s of sats) {
      const ex = u - s[0], ey = v - s[1];
      const along = ex * Math.cos(s[3]) + ey * Math.sin(s[3]), across = -ex * Math.sin(s[3]) + ey * Math.cos(s[3]);
      const e = Math.hypot(along / 1.7, across) / s[2];
      const b = smoothstep(1.1, 0.8, e);
      if (b > a) { a = b; t = 0.65 * b; }
    }
    a *= edgeFade(u, v);
    if (a > 0) put(c, i, a, t, 0);
  });
}

function gSmear(c, seed) {
  // a wet hand lands at the left and is wiped away to the right: four finger tracks, dry-brushing out
  const offs = [-0.62, -0.2, 0.2, 0.6];
  each(c, (u, v, i) => {
    const cv = 0.5 + 0.08 * Math.sin(u * 3.2 - 0.6);
    const hw = 0.21 * (1 - 0.28 * u);
    const dv = (v - cv) / hw;
    const reach = 0.62 + 0.45 * fbm(1.3, v * 9, seed + 4, 2);
    const uu = clamp01((u - 0.1) / (0.84 * reach));
    if (Math.abs(dv) > 1.15) return;
    const env = smoothstep(1.1, 0.75, Math.abs(dv)) * smoothstep(0.05, 0.14, u) * smoothstep(1.0, 0.82, uu);
    let fing = 0;
    for (const o of offs) fing = Math.max(fing, Math.exp(-Math.pow((dv - o) / 0.17, 2)));
    const streak = fbm(u * 3, dv * 9, seed + 1, 3) * 0.7 + fbm(u * 1.2, dv * 26, seed + 2, 2) * 0.3;
    const thr = lerp(0.2, 0.78, Math.pow(uu, 1.25)) - fing * 0.22;
    let a = smoothstep(thr, thr + 0.12, streak) * env;
    const bx = u - 0.2, by = v - cv, bd = Math.hypot(bx, by * 1.15);
    const blob = smoothstep(0.17, 0.1, bd * (0.75 + fbm(u * 6, v * 6, seed + 6, 3) * 0.6));
    a = Math.max(a, blob);
    a *= edgeFade(u, v);
    if (a <= 0) return;
    const t = clamp01(blob * 0.8 + a * (1 - uu) * 0.55 + fing * 0.1);
    put(c, i, a * (0.6 + 0.4 * t), t, clamp01(uu * 0.95 + (blob > 0.5 ? -1 : 0)));
  });
}

function gWiped(c, seed) {
  // somebody mopped it: pink, watery arcs of the mop head, with the drops they missed
  const rnd = makeRng(seed), arcs = [];
  for (let k = 0; k < 6; k++) arcs.push([0.5 + (rnd() - 0.5) * 0.5, -0.35 - rnd() * 0.3, 0.55 + k * 0.1 + rnd() * 0.05, 0.05 + rnd() * 0.04]);
  const missed = [];
  for (let k = 0; k < 6; k++) missed.push([0.18 + rnd() * 0.64, 0.2 + rnd() * 0.6, 0.012 + rnd() * 0.022]);
  each(c, (u, v, i) => {
    let a = 0;
    for (const ar of arcs) {
      const d = Math.hypot(u - ar[0], v - ar[1]), ang = Math.atan2(v - ar[1], u - ar[0]);
      const k = Math.exp(-Math.pow((d - ar[2]) / ar[3], 2));
      if (k < 0.01) continue;
      const streak = fbm(ang * 40, d * 9, seed + 2, 3);
      a = Math.max(a, k * smoothstep(0.32, 0.7, streak) * 0.45);
    }
    a *= smoothstep(0.0, 0.25, fbm(u * 3, v * 3, seed + 7, 3) - 0.15);
    let t = a * 0.25, dl = 0.8;
    for (const m of missed) {
      const d = Math.hypot(u - m[0], (v - m[1]) * 0.8) / m[2];
      const b = smoothstep(1.4, 0.7, d * (0.8 + 0.5 * fbm(u * 30, v * 30, seed + 9, 2)));
      if (b > 0.01) { const bb = b * 0.75; if (bb > a) { a = bb; t = 0.45 * b; dl = 0.25; } }
    }
    a *= edgeFade(u, v, 0.08);
    if (a > 0.002) put(c, i, a, t, 0, dl);
  });
}

/** Palm pads + five fingers, v up, fingers pointing +v. Returns coverage 0..1 at (u, v) for a hand centred at (cx, cy). */
function handMask(u, v, cx, cy, sc, seed) {
  const x = (u - cx) / sc, y = (v - cy) / sc;
  let a = 0;
  // the palm: a soft rounded square, the heel a little narrower; the hollow in the middle prints thin
  const px = x / (0.145 - 0.02 * clamp01(-y / 0.15)), py = (y + 0.005) / 0.15;
  const sq = Math.pow(Math.abs(px), 2.6) + Math.pow(Math.abs(py), 2.6);
  if (sq < 1.6) {
    a = smoothstep(1.15, 0.8, sq);
    const hollow = Math.exp(-((x - 0.015) * (x - 0.015) + (y + 0.01) * (y + 0.01)) / 0.0035);
    a *= 1 - 0.5 * hollow * smoothstep(0.35, 0.65, fbm(u * 18, v * 18, seed + 7, 2) + 0.15);
  }
  // [base x, base y, angle from vertical (+ = toward +x), length, radius]
  const F = [[-0.1, 0.12, -0.2, 0.25, 0.034], [-0.035, 0.14, -0.06, 0.29, 0.036], [0.035, 0.135, 0.06, 0.27, 0.035], [0.098, 0.105, 0.22, 0.2, 0.03], [-0.15, -0.03, -1.0, 0.19, 0.038]];
  for (const f of F) {
    const sx = Math.sin(f[2]), sy = Math.cos(f[2]);
    const rx = x - f[0], ry = y - f[1];
    const s = clamp01((rx * sx + ry * sy) / f[3]);
    const dx = rx - sx * s * f[3], dy = ry - sy * s * f[3];
    const dist = Math.hypot(dx, dy) / (f[4] * (1 - 0.15 * s));
    if (dist < 1.1) {
      const joints = 1 - 0.55 * Math.exp(-Math.pow((s - 0.4) / 0.05, 2)) - 0.55 * Math.exp(-Math.pow((s - 0.72) / 0.045, 2));
      a = Math.max(a, smoothstep(1.03, 0.78, dist) * clamp01(joints) * (0.8 + 0.2 * smoothstep(0.7, 0.95, s)));
    }
  }
  // skin never prints evenly
  a *= smoothstep(0.22, 0.5, fbm(u * 24, v * 24, seed + 1, 2) * 0.45 + fbm(u * 6, v * 6, seed + 2, 3) * 0.7);
  return a;
}

function gHand(c, seed) {
  // the hand hit the wall and slid down: every column of the print drags downward and thins; two runs drip further
  const { W: Wp, H: Hp } = c, rnd = makeRng(seed);
  const P = new Float32Array(Wp * Hp);
  each(c, (u, v, i) => { P[i] = handMask(u, v, 0.5, 0.64, 1.0, seed); });
  const decay = new Float32Array(Wp).fill(0);
  for (let n = 0; n < 40; n++) { const x = (Wp * (0.3 + rnd() * 0.42)) | 0, w = 1 + ((rnd() * 4) | 0), dc = 0.93 + rnd() * 0.06; for (let j = 0; j < w; j++) decay[Math.min(Wp - 1, x + j)] = Math.max(decay[Math.min(Wp - 1, x + j)], dc); }
  for (let x = 0; x < Wp; x++) {
    let run = 0, bottom = -1;
    for (let y = Hp - 1; y >= 0; y--) {                      // top → bottom
      const i = y * Wp + x, v = (y + 0.5) / Hp, u = (x + 0.5) / Wp;
      const p = P[i];
      if (p > 0.3) bottom = v;
      run = Math.max(p * 0.92, run * decay[x]);
      const a = Math.max(p, run * 0.85) * edgeFade(u, v);
      if (a <= 0.01) continue;
      const r = p > 0.25 ? 0.02 : clamp01(0.1 + (bottom - v) / 0.55);
      put(c, i, a, clamp01(0.12 + p * 0.3 + run * 0.25), r);
    }
  }
  // drips from the heel of the hand
  for (let n = 0; n < 3; n++) {
    const x0 = 0.42 + rnd() * 0.18, y0 = 0.48, len = 0.18 + rnd() * 0.25, w = 0.006 + rnd() * 0.006;
    each(c, (u, v, i) => {
      if (v > y0 || v < y0 - len - 0.03) return;
      const xx = x0 + 0.004 * Math.sin(v * 40 + n);
      const k = (y0 - v) / len, wid = w * (1 + 0.4 * k);
      const dd = Math.abs(u - xx) / wid;
      let a = k <= 1 ? smoothstep(1.2, 0.7, dd) : 0;
      const bulb = Math.hypot((u - xx) / (wid * 1.7), (v - (y0 - len)) / (wid * 2.2));
      a = Math.max(a, smoothstep(1.1, 0.8, bulb));
      if (a > 0.02) put(c, i, a * 0.95, 0.5 + 0.4 * smoothstep(1.1, 0.5, bulb), clamp01(0.3 + k * 0.7));
    });
  }
}

function gHandSmear(c, seed) {
  // slapped, then dragged sideways (to +u) as it fell
  const { W: Wp, H: Hp } = c, rnd = makeRng(seed);
  const P = new Float32Array(Wp * Hp);
  each(c, (u, v, i) => { P[i] = handMask(u, v, 0.28, 0.55, 0.92, seed + 5); });
  const decay = new Float32Array(Hp);
  for (let y = 0; y < Hp; y++) decay[y] = 0.95 + 0.04 * vnoise(y * 0.35, 0, seed + 8);
  for (let y = 0; y < Hp; y++) {
    let run = 0, start = -1;
    for (let x = 0; x < Wp; x++) {
      const i = y * Wp + x, u = (x + 0.5) / Wp, v = (y + 0.5) / Hp;
      const p = P[i];
      if (p > 0.3 && start < 0) start = u;
      run = Math.max(p * 0.9, run * decay[y]);
      const streak = 0.6 + 0.4 * vnoise(u * 8, v * 70, seed + 2);
      const a = Math.max(p, run * 0.8 * streak) * edgeFade(u, v);
      if (a <= 0.01) continue;
      put(c, i, a, clamp01(0.12 + p * 0.3 + run * 0.25), p > 0.25 ? 0.02 : clamp01((u - Math.max(0, start)) / 0.6));
    }
  }
  void rnd;
}

function gDrips(c, seed) {
  // tall (1 × 2): a smear along the top, runs down from its lower edge, each ending in a heavy bead
  const rnd = makeRng(seed), runs = [];
  for (let k = 0; k < 11; k++) runs.push({ x: 0.1 + rnd() * 0.8, len: 0.25 + rnd() * rnd() * 1.35, w: 0.007 + rnd() * 0.016, ph: rnd() * 9 });
  each(c, (u, v, i) => {
    const y = v * 2;                                        // 0..2, square units
    // the smear the runs come from: a ragged top and sides, patchy (a straight-edged band read as a pale rectangle)
    const top = 1.8 + 0.16 * fbm(u * 6, 0, seed + 1, 3), bot = 1.58 + 0.14 * fbm(u * 5, 1, seed + 2, 3);
    let a = 0, t = 0, r = 0;
    if (y < top && y > bot) {
      const n = fbm(u * 10, y * 10, seed + 3, 3);
      const side = Math.min(u, 1 - u) + (fbm(1.7, y * 9, seed + 9, 3) - 0.5) * 0.16;
      a = (0.55 + 0.45 * n) * smoothstep(top, top - 0.05, y) * smoothstep(bot - 0.01, bot + 0.04, y) * smoothstep(0.04, 0.2, side)
        * smoothstep(0.22, 0.55, fbm(u * 7, y * 7, seed + 10, 3) + 0.12);
      t = 0.4 + n * 0.3;
      r = clamp01((top - y) / 1.9);
    }
    for (const rn of runs) {
      const y0 = 1.58 + 0.14 * fbm(rn.x * 5, 1, seed + 2, 3) + 0.02;
      if (y > y0 || y < y0 - rn.len - 0.06) continue;
      const k = (y0 - y) / rn.len;
      const xx = rn.x + 0.006 * Math.sin(y * 9 + rn.ph) + 0.003 * Math.sin(y * 31 + rn.ph);
      const wid = rn.w * (0.75 + 0.35 * k);
      let b = k <= 1 ? smoothstep(1.15, 0.65, Math.abs(u - xx) / wid) : 0;
      const bead = Math.hypot((u - xx) / (wid * 1.6), (y - (y0 - rn.len)) / (wid * 2.6));
      b = Math.max(b, smoothstep(1.1, 0.75, bead));
      if (b > a) { a = b; t = 0.4 + 0.5 * smoothstep(1.0, 0.3, bead); r = clamp01((top - y) / 1.9); }
    }
    a *= smoothstep(0, 0.03, v);
    if (a > 0.01) put(c, i, a, t, r);
  });
}

function gDrag(c, seed) {
  // tall: something heavy pulled along +v — a broad smeared band, streaked along its length, blots where it stopped,
  // and four thin lines at one side where fingers trailed
  const rnd = makeRng(seed), blots = [];
  for (let n = 0; n < 4; n++) blots.push([0.42 + rnd() * 0.16, 0.12 + n * 0.24 + rnd() * 0.06, 0.06 + rnd() * 0.05]);
  each(c, (u, v, i) => {
    const y = v * 2;
    const cu = 0.47 + 0.04 * Math.sin(y * 2.6) + 0.02 * Math.sin(y * 6.1 + 1.3);
    const hw = 0.2 + 0.04 * fbm(1, y * 2, seed + 6, 2);
    const dv = Math.abs(u - cu) / hw;
    const streak = fbm(u * 30, y * 1.2, seed + 1, 3), body = fbm(u * 3, y * 1.5, seed + 2, 3);
    const env = smoothstep(1.0, 0.55, dv + (streak - 0.5) * 0.6);
    const gaps = smoothstep(0.3, 0.55, fbm(u * 1.5, y * 3.2, seed + 8, 3));
    let a = env * smoothstep(0.32, 0.62, body * 0.5 + streak * 0.7) * (0.35 + 0.65 * gaps);
    let t = a * (0.2 + 0.3 * streak);
    for (let f = 0; f < 4; f++) {
      const fu = cu + hw + 0.05 + f * 0.026 + 0.006 * Math.sin(y * 5 + f);
      const k = smoothstep(1, 0.3, Math.abs(u - fu) / 0.0065) * smoothstep(0.4, 0.58, fbm(f * 3, y * 2.5, seed + 4, 2));
      if (k > a) { a = k * 0.85; t = 0.3; }
    }
    for (const b of blots) {
      const dd = Math.hypot(u - b[0], (y - b[1] * 2) * 0.8) * (0.8 + 0.5 * fbm(u * 8, y * 8, seed + 3, 2));
      const k = smoothstep(b[2] * 1.4, b[2] * 0.8, dd);
      if (k > 0) { a = Math.max(a, k * 0.85); t = Math.max(t, 0.3 + k * 0.35); }
    }
    a *= smoothstep(0, 0.05, Math.min(u, 1 - u)) * smoothstep(0, 0.02, Math.min(v, 1 - v));
    if (a > 0.01) put(c, i, a * (0.75 + 0.25 * t), t, clamp01(1 - v));
  });
}

/** Visit the pixels of a box (normalised coordinates, v up): fn(u, v, i). */
function box(c, u0, v0, u1, v1, fn) {
  const x0 = Math.max(0, Math.floor(u0 * c.W)), x1 = Math.min(c.W - 1, Math.ceil(u1 * c.W));
  const y0 = Math.max(0, Math.floor(v0 * c.H)), y1 = Math.min(c.H - 1, Math.ceil(v1 * c.H));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) fn((x + 0.5) / c.W, (y + 0.5) / c.H, y * c.W + x);
}

function gSpatter(c, seed) {
  // cast-off: a spray travelling +u, the big drops first, smaller and longer further on, the heavy ones running down
  const rnd = makeRng(seed), dots = [];
  for (let k = 0; k < 150; k++) {
    const s = Math.pow(rnd(), 0.8), x = 0.08 + s * 0.84, spread = 0.04 + s * 0.24;
    const y = 0.6 + (rnd() + rnd() + rnd() - 1.5) * spread * 0.9 - s * 0.1;
    const r = (0.004 + rnd() * rnd() * 0.03) * (1.2 - s * 0.8);
    dots.push([x, y, r, 1 + s * 2.2 + rnd() * 0.5, rnd() < 0.18 && r > 0.012 ? 0.05 + rnd() * 0.3 : 0]);
  }
  for (let k = 0; k < 260; k++) dots.push([0.1 + rnd() * 0.85, 0.6 + (rnd() - 0.5) * 0.55, 0.0018 + rnd() * 0.004, 1.2, 0]);
  for (const d of dots) {
    const [x0, y0, r, el, run] = d;
    box(c, x0 - r * 1.6, y0 - r * 1.6 - run, x0 + r * el * 1.8 + 0.006, y0 + r * 1.6, (u, v, i) => {
      const dx = u - x0, dy = v - y0;
      // body elongated along +u with a pointed head; a tiny satellite ahead
      const e = Math.hypot(dx > 0 ? dx / el : dx, dy) / r;
      let b = smoothstep(1.1, 0.75, e);
      const sx = dx - r * el * 1.35, se = Math.hypot(sx, dy) / (r * 0.35);
      b = Math.max(b, smoothstep(1.1, 0.7, se));
      if (run && dy < 0) {                                     // a run, straight down
        const k = -dy / run;
        if (k <= 1) b = Math.max(b, smoothstep(1.2, 0.6, Math.abs(dx) / (r * 0.42 * (1 - 0.3 * k))));
        b = Math.max(b, smoothstep(1.1, 0.8, Math.hypot(dx / (r * 0.6), (dy + run) / (r * 0.8))));
      }
      b *= edgeFade(u, v);
      if (b > 0.01) put(c, i, b, 0.4 + Math.min(0.5, r * 18), 0);
    });
  }
}

function gSoak(c, seed) {
  // into cotton: a feathered blot that wicks along the weave, the dark tide line at its edge
  each(c, (u, v, i) => {
    const dx = u - 0.5, dy = v - 0.5, th = Math.atan2(dy, dx);
    const rad = 0.33 * (0.72 + 0.5 * fbm(Math.cos(th) * 1.8 + 5, Math.sin(th) * 1.8 + 5, seed, 4));
    const weave = (vnoise(u * 110, v * 7, seed + 1) + vnoise(u * 7, v * 110, seed + 2) - 1) * 0.022;
    const d = Math.hypot(dx, dy) + weave + (fbm(u * 14, v * 14, seed + 3, 3) - 0.5) * 0.05;
    const a = smoothstep(rad + 0.006, rad - 0.018, d) * edgeFade(u, v);
    if (a <= 0.01) return;
    const tide = Math.exp(-Math.pow((rad - d) / 0.02, 2));
    const t = clamp01(0.22 + 0.55 * tide + (fbm(u * 9, v * 9, seed + 4, 3) - 0.5) * 0.3 + 0.2 * (1 - d / rad));
    put(c, i, a * 0.92, t, clamp01(d / 0.43), 0.08);
  });
}

function gDrops(c, seed) {
  // somebody walked along +v bleeding: round drops, stretched a little the way they went, spines forward
  const rnd = makeRng(seed), drops = [];
  for (let k = 0; k < 6; k++) drops.push([0.5 + (rnd() - 0.5) * 0.26, 0.1 + k * 0.155 + (rnd() - 0.5) * 0.04, 0.028 + rnd() * 0.04, rnd() * 9]);
  const specks = [];
  for (const d of drops) for (let j = 0; j < 4; j++) specks.push([d[0] + (rnd() - 0.5) * 0.1, d[1] + 0.03 + rnd() * 0.07, 0.003 + rnd() * 0.007]);
  each(c, (u, v, i) => {
    let a = 0, t = 0;
    for (const d of drops) {
      const dx = u - d[0], dy = v - d[1];
      if (Math.abs(dx) > d[2] * 2 || Math.abs(dy) > d[2] * 3) continue;
      const th = Math.atan2(dy, dx);
      const scal = 1 + 0.18 * Math.max(0, Math.sin(th)) * (0.5 + 0.5 * Math.sin(th * 7 + d[3]));
      const e = Math.hypot(dx, dy > 0 ? dy / 1.3 : dy) / (d[2] * scal);
      const b = smoothstep(1.08, 0.85, e);
      if (b > a) { a = b; t = 0.55 + 0.35 * (1 - e); }
    }
    for (const s of specks) { const b = smoothstep(1.1, 0.7, Math.hypot(u - s[0], v - s[1]) / s[2]); if (b > a) { a = b; t = 0.5; } }
    a *= edgeFade(u, v);
    if (a > 0.01) put(c, i, a, t, clamp01(v));
  });
}

function gFoot(c, seed) {
  // one bloody shoe print, toe toward +v: sole and heel with tread bars, printing patchily, heavier at the toe
  each(c, (u, v, i) => {
    const x = (u - 0.5) / 0.36, y = (v - 0.5) / 0.44;
    const fore = Math.hypot((x - 0.02) / 0.38, (y - 0.36) / 0.55), heel = Math.hypot((x + 0.04) / 0.31, (y + 0.62) / 0.3);
    let a = Math.max(smoothstep(1.04, 0.94, fore), smoothstep(1.04, 0.92, heel));
    if (a <= 0) return;
    const bars = smoothstep(0.25, 0.5, 0.5 + 0.5 * Math.sin(v * 70 + Math.abs(u - 0.5) * 24));
    a *= (0.35 + 0.65 * bars) * smoothstep(0.28, 0.55, fbm(u * 8, v * 8, seed + 1, 3) + (y > 0.2 ? 0.12 : 0));
    a *= edgeFade(u, v);
    if (a > 0.01) put(c, i, a * 0.92, 0.3 + 0.2 * a, 0);
  });
}

function gCeil(c, seed) {
  // through a ceiling tile: a stain that blooms outward in tide rings, the darkest where it is coming through
  each(c, (u, v, i) => {
    const dx = u - 0.5, dy = v - 0.5, th = Math.atan2(dy, dx);
    const rad = 0.38 * (0.75 + 0.4 * fbm(Math.cos(th) * 1.6 + 2, Math.sin(th) * 1.6 + 2, seed, 4));
    const d = Math.hypot(dx, dy) + (fbm(u * 12, v * 12, seed + 2, 3) - 0.5) * 0.06;
    const a = smoothstep(rad + 0.01, rad - 0.03, d) * edgeFade(u, v);
    if (a <= 0.01) return;
    const k = d / rad;
    const rings = 0.5 + 0.5 * Math.sin(k * 22 + fbm(u * 6, v * 6, seed + 5, 2) * 6);
    const core = smoothstep(0.35, 0.0, k);
    const t = clamp01(0.2 + 0.3 * Math.exp(-Math.pow((1 - k) / 0.06, 2)) + rings * 0.05 + core * 0.7);
    put(c, i, a * (0.6 + 0.4 * Math.max(core, 0.5 + rings * 0.15)), t, clamp01(k * 0.95), 0.3 * (1 - core));
  });
}

function gWater(c, seed) {
  each(c, (u, v, i) => {
    const n = fbm(u * 6, v * 6, seed, 3);
    put(c, i, 0.94 * smoothstep(0, 0.02, Math.min(u, v, 1 - u, 1 - v)), 0.4 + n * 0.3, 0, 0.45 + n * 0.15);
  });
}

/** Box blur (twice) of a W × H field. */
function blurred(src, Wp, Hp, r) {
  let a = src;
  for (let pass = 0; pass < 2; pass++) for (const [sx, sy] of [[1, 0], [0, 1]]) {
    const out = new Float32Array(a.length), n = 2 * r + 1, U = sx ? Hp : Wp, V = sx ? Wp : Hp, st = sx ? 1 : Wp, ln = sx ? Wp : 1;
    for (let u = 0; u < U; u++) {
      const at = (v) => a[u * ln + clamp(v, 0, V - 1) * st];
      let s = 0;
      for (let k = -r; k <= r; k++) s += at(k);
      for (let v = 0; v < V; v++) { out[u * ln + v * st] = s / n; s += at(v + r + 1) - at(v - r); }
    }
    a = out;
  }
  return a;
}
/** Distance to the nearest border between random cells (0 on the border): the pattern of drying cracks. */
function cellEdge(x, y, seed) {
  const ix = Math.floor(x), iy = Math.floor(y);
  let d1 = 9, d2 = 9;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const d = Math.hypot(ix + i + hash2(ix + i, iy + j, seed) - x, iy + j + hash2(ix + i, iy + j, seed + 5) - y);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return d2 - d1;
}

const GENS = {
  pool: gPool, splash: gSplash, smear: gSmear, wiped: gWiped, hand: gHand, handSmear: gHandSmear, drips: gDrips,
  drag: gDrag, spatter: gSpatter, soak: gSoak, drops: gDrops, foot: gFoot, ceil: gCeil, water: gWater,
};

const ATLAS = { size: 0, color: null, normal: null, grow: null, uv: {}, ms: {}, ready: false, genMs: 0, wait: {} };

/** Builds the atlas one cell per task (never one long block at boot); resolves when the textures are filled. */
async function buildAtlas(size, onCell) {
  const cs = size / 4;
  const col = new Uint8Array(size * size * 4), nor = new Uint8Array(size * size * 4), grw = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) { nor[i * 4] = 128; nor[i * 4 + 1] = 128; nor[i * 4 + 2] = 255; nor[i * 4 + 3] = 255; grw[i * 4] = 255; grw[i * 4 + 3] = 255; }
  // colour under the transparent texels too (no dark fringes from filtering)
  for (let i = 0; i < size * size; i++) { col[i * 4] = 70; col[i * 4 + 1] = 6; col[i * 4 + 2] = 6; }
  let seed = 7;
  const THIN = [138, 9, 9], THICK = [50, 2, 4], PINK = [182, 58, 52];   // deep red where it is thick (not black: spatter read as ink)
  const mk = (data, srgb) => {
    const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  };
  ATLAS.size = size;
  ATLAS.color = mk(col, true);
  ATLAS.normal = mk(nor, false);
  ATLAS.grow = mk(grw, false);
  ATLAS.color.name = 'blood_atlas';
  for (const [name, [gx, gy, gw, gh]] of Object.entries(CELLS)) {
    const inset = 1.5 / size;
    ATLAS.uv[name] = [gx / 4 + inset, gy / 4 + inset, gw / 4 - inset * 2, gh / 4 - inset * 2];
  }
  const t0 = performance.now();
  for (const [name, [gx, gy, gw, gh]] of Object.entries(CELLS)) {
    const tw = performance.now();
    await new Promise((r) => setTimeout(r, 0));
    ATLAS.wait[name] = Math.round(performance.now() - tw);
    const Wp = cs * gw, Hp = cs * gh;
    const c = cell(Wp, Hp);
    const tc = performance.now();
    GENS[name](c, (seed += 101));
    ATLAS.ms[name] = Math.round(performance.now() - tc);
    // height for the normal map: wet blood stands up off the floor, sharp at its meniscus, flat on top
    const Hh = new Float32Array(Wp * Hp);
    // (mostly the coverage edge: a 2–4 mm film whose slope is all at its meniscus; thickness only adds a little relief.
    //  Height from thickness made every pool a lit dome with a black far half.)
    for (let i = 0; i < Wp * Hp; i++) Hh[i] = c.A[i] * (0.85 + 0.15 * c.T[i]) * (1 - 0.85 * c.D[i]);
    const Hb = new Float32Array(Wp * Hp);
    for (let y = 0; y < Hp; y++) for (let x = 0; x < Wp; x++) {
      let s = 0, n = 0;
      for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
        const yy = y + j, xx = x + k;
        if (yy < 0 || yy >= Hp || xx < 0 || xx >= Wp) continue;
        s += Hh[yy * Wp + xx]; n++;
      }
      Hb[y * Wp + x] = s / n;
    }
    // what drying does: the pigment gathers at the edge (a dark ring), and thick blood shrinks and cracks like mud
    const ringR = Math.max(2, Math.round(cs / 90)), Ab = blurred(c.A, Wp, Hp, ringR);
    const crackS = 22 * gw, crackT = 22 * gh;
    const kN = 1.2 * (cs / 256);
    const x0 = gx * cs, y0 = gy * cs;
    for (let y = 0; y < Hp; y++) for (let x = 0; x < Wp; x++) {
      const i = y * Wp + x, o = ((y0 + y) * size + (x0 + x)) * 4;
      const a = clamp01(c.A[i]), t = clamp01(c.T[i]), d = clamp01(c.D[i]);
      const tt = Math.pow(t, 0.7), jit = 1 + (hash2(x, y, seed) - 0.5) * 0.08;
      let r = lerp(THIN[0], THICK[0], tt) * jit, g = lerp(THIN[1], THICK[1], tt), b = lerp(THIN[2], THICK[2], tt);
      r = lerp(r, PINK[0], d); g = lerp(g, PINK[1], d); b = lerp(b, PINK[2], d);
      col[o] = clamp(Math.round(r), 0, 255); col[o + 1] = clamp(Math.round(g), 0, 255); col[o + 2] = clamp(Math.round(b), 0, 255);
      col[o + 3] = Math.round(a * (1 - d * 0.45) * lerp(0.74, 1, smoothstep(0.05, 0.5, t)) * 255);       // a thin film: the floor shows through it
      const hx = (Hb[y * Wp + Math.min(Wp - 1, x + 1)] - Hb[y * Wp + Math.max(0, x - 1)]) * 0.5;
      const hy = (Hb[Math.min(Hp - 1, y + 1) * Wp + x] - Hb[Math.max(0, y - 1) * Wp + x]) * 0.5;
      let nx = -hx * kN * cs, ny = -hy * kN * cs, nz = 1;
      const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
      nor[o] = Math.round((nx * 0.5 + 0.5) * 255); nor[o + 1] = Math.round((ny * 0.5 + 0.5) * 255); nor[o + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      grw[o] = Math.round(clamp01(a > 0.01 ? c.R[i] : 1) * 255); grw[o + 1] = Math.round(t * 255); grw[o + 2] = Math.round(d * 255);
      const ring = clamp01((a - Ab[y * Wp + x]) * 2.6) * (1 - d), crack = t > 0.42 ? (1 - smoothstep(0.02, 0.09, cellEdge((x + 0.5) / Wp * crackS, (y + 0.5) / Hp * crackT, seed))) * smoothstep(0.42, 0.7, t) : 0;
      grw[o + 3] = Math.round((1 - Math.max(ring * 0.75, crack)) * 255);
    }
    if (onCell) onCell(name);
  }
  ATLAS.color.needsUpdate = ATLAS.normal.needsUpdate = ATLAS.grow.needsUpdate = true;
  ATLAS.ready = true;
  ATLAS.genMs = Math.round(performance.now() - t0);
}

/* ================================================================================================ the material */

const MATS = new Map();
function bloodMaterial(side = THREE.FrontSide) {
  const key = side === THREE.DoubleSide ? 'double' : 'front';
  if (MATS.has(key)) return MATS.get(key);
  const low = safe(() => getQuality(), 'medium') === 'low';
  const base = {
    map: ATLAS.color, normalMap: ATLAS.normal, normalScale: new THREE.Vector2(0.42, 0.42),
    transparent: true, depthWrite: false, alphaTest: 0.035, side,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  };
  const m = low
    ? new THREE.MeshPhongMaterial({ ...base, specular: 0x9a8a88, shininess: 56 })
    : new THREE.MeshStandardMaterial({ ...base, roughness: 0.13, metalness: 0 });
  m.name = 'blood:' + key;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uBloodGrow = { value: ATLAS.grow };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aCell;\nattribute vec2 aAge;\nvarying vec2 vBloodAge;')
      .replace('#include <uv_vertex>', [
        '#include <uv_vertex>',
        '#ifdef USE_MAP', 'vMapUv = aCell.xy + uv * aCell.zw;', '#endif',
        '#ifdef USE_NORMALMAP', 'vNormalMapUv = aCell.xy + uv * aCell.zw;', '#endif',
        'vBloodAge = aAge;',
      ].join('\n'));
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uBloodGrow;\nvarying vec2 vBloodAge;\nfloat bloodDry = 0.0;')
      .replace('#include <map_fragment>', [
        '#include <map_fragment>',
        'vec4 bloodG = texture2D(uBloodGrow, vMapUv);',
        // growth: shown where the arrival time is below the instance's growth
        'diffuseColor.a *= 1.0 - smoothstep(vBloodAge.x - 0.07, vBloodAge.x, bloodG.r);',
        // age: thin parts dry first; dried blood goes brown-black and matte
        'bloodDry = clamp(vBloodAge.y * 2.2 - bloodG.g * 0.75 - 0.02, 0.0, 1.0);',
        'float bloodLum = max(diffuseColor.r, 0.0008);',
        'vec3 bloodBrown = vec3(0.12, 0.026, 0.012) * clamp(bloodLum * 3.2, 0.5, 1.25) * mix(1.0, 0.3, smoothstep(0.35, 0.8, bloodG.g));',        // deep and clotted: nearly black
        'diffuseColor.rgb = mix(diffuseColor.rgb, bloodBrown, bloodDry * (1.0 - bloodG.b));',
        // on a wall it has run off and left a film: red, not a black blot with a pale rim
        'float bloodWall = 1.0 - smoothstep(0.35, 0.75, abs(dot(normalize(vNormal), viewMatrix[1].xyz)));',
        'diffuseColor.rgb = max(diffuseColor.rgb, vec3(0.135, 0.007, 0.007) * bloodWall * (1.0 - bloodDry * 0.6));',
        // the dark ring at the edge of a drying stain, and cracks across what was deep; fresh blood is deeper red where it is deep
        'diffuseColor.rgb *= 1.0 - (1.0 - bloodG.a) * smoothstep(0.35, 0.95, bloodDry) * 0.6;',
        'diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.98, 0.58, 0.58), (1.0 - bloodDry) * (1.0 - bloodG.b));',
      ].join('\n'))
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(roughnessFactor, 0.45, bloodWall), mix(0.92, 0.34, smoothstep(0.35, 0.8, bloodG.g) * (1.0 - smoothstep(0.75, 1.0, bloodDry))), bloodDry);')
      .replace('#include <specularmap_fragment>', '#include <specularmap_fragment>\nspecularStrength *= (1.0 - bloodDry * 0.92) * (1.0 - bloodWall * 0.7);')
      // wet sheen: a Fresnel glaze scaled by how lit the spot is (never glows in the dark), strongest on the normal-
      // mapped meniscus and at grazing angles — what makes a fresh pool read as liquid under the torch
      .replace('#include <opaque_fragment>', [
        '{',
        '  float bWet = (1.0 - bloodDry) * (1.0 - bloodG.b * 0.6) * diffuseColor.a * smoothstep(0.35, 0.75, bloodG.g) * (1.0 - bloodWall * 0.85);',   // a thin print is a matte film
        '  float bNV = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);',
        '  float bFr = pow(1.0 - bNV, 5.0);',
        '  float bLit = (reflectedLight.directDiffuse.r + reflectedLight.indirectDiffuse.r) / max(diffuseColor.r, 0.02);',
        '  outgoingLight += vec3(1.0, 0.9, 0.86) * bWet * min(bLit, 3.0) * bFr * 0.22;',
        '}',
        '#include <opaque_fragment>',
      ].join('\n'));
  };
  m.customProgramCacheKey = () => 'blood-v6-' + key + (low ? '-l' : '-s');
  MATS.set(key, m);
  return m;
}

/* =================================================================================================== layers */

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

/** An InstancedMesh of quads sharing the atlas. Entries carry a world (or parent-local) matrix, a cell, growth and age. */
class Layer {
  constructor(name, cap, parent, { side = THREE.FrontSide, dynamic = false, local = null } = {}) {
    const geo = new THREE.PlaneGeometry(1, 1);
    this.aCell = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    this.aAge = new THREE.InstancedBufferAttribute(new Float32Array(cap * 2), 2);
    if (dynamic) { this.aCell.setUsage(THREE.DynamicDrawUsage); this.aAge.setUsage(THREE.DynamicDrawUsage); }
    geo.setAttribute('aCell', this.aCell);
    geo.setAttribute('aAge', this.aAge);
    const mesh = this.mesh = new THREE.InstancedMesh(geo, bloodMaterial(side), cap);
    if (dynamic) mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.name = 'blood:' + name;
    mesh.count = 0;
    mesh.visible = false;
    mesh.renderOrder = 2;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = !dynamic;
    mesh.userData.blood = true;
    this.cap = cap; this.name = name; this.parent = parent; this.dynamic = dynamic;
    this.slots = [];            // entry | null
    this.free = [];
    if (parent) {
      if (local) { mesh.matrixAutoUpdate = false; mesh.matrix.copy(local); }
      parent.add(mesh);
    }
  }
  add(e) {
    let i = this.free.length ? this.free.pop() : this.slots.length;
    if (i >= this.cap) {                    // full: recycle the oldest dynamic entry
      if (!this.dynamic) return null;
      let oldest = 0, ot = Infinity;
      for (let k = 0; k < this.slots.length; k++) { const s = this.slots[k]; if (s && !s.keep && s.t < ot) { ot = s.t; oldest = k; } }
      i = oldest;
      if (this.slots[i]) this.slots[i].layer = null;
    }
    e.layer = this; e.i = i; e.t = G.time;
    this.slots[i] = e;
    this.write(e);
    this.mesh.count = Math.max(this.mesh.count, i + 1);
    this.mesh.visible = true;
    this.dirty();
    return e;
  }
  write(e) {
    const uv = ATLAS.uv[e.cell] || ATLAS.uv.splash;
    this.mesh.setMatrixAt(e.i, e.matrix);
    this.aCell.setXYZW(e.i, uv[0], uv[1], uv[2], uv[3]);
    this.aAge.setXY(e.i, e.grow, e.age);
  }
  setAge(e) { if (e.layer !== this) return; this.aAge.setXY(e.i, e.grow, e.age); this.aAge.needsUpdate = true; }
  remove(e) {
    if (!e || e.layer !== this) return;
    this.mesh.setMatrixAt(e.i, ZERO);
    this.aAge.setXY(e.i, -1, 0);
    this.slots[e.i] = null;
    this.free.push(e.i);
    e.layer = null;
    let n = this.slots.length;
    while (n > 0 && !this.slots[n - 1]) n--;
    if (n < this.slots.length) { this.slots.length = n; this.free = this.free.filter((k) => k < n); }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    this.dirty();
  }
  clear() {
    for (const s of this.slots) if (s) s.layer = null;
    this.slots.length = 0; this.free.length = 0;
    this.mesh.count = 0; this.mesh.visible = false;
  }
  dirty() {
    this.mesh.instanceMatrix.needsUpdate = true;
    this.aCell.needsUpdate = true; this.aAge.needsUpdate = true;
    if (!this.dynamic) this.mesh.boundingSphere = null;
  }
  dispose() { this.clear(); this.mesh.removeFromParent(); this.mesh.geometry.dispose(); }
}

/* ============================================================================================ placement maths */

let layerZ = 0;          // a hair of height per floor decal so overlapping ones never fight
function floorMatrix(x, y, z, w, h, rot) {
  layerZ = (layerZ + 1) % 24;
  _p.set(x, (y == null ? 0.003 : y) + layerZ * 0.00025, z);
  _e.set(-PI / 2, 0, rot || 0, 'XYZ');
  return new THREE.Matrix4().compose(_p, _q.setFromEuler(_e), _s.set(w, h, 1));
}
function ceilMatrix(x, y, z, w, h, rot) {
  _p.set(x, y, z);
  _e.set(PI / 2, 0, rot || 0, 'XYZ');
  return new THREE.Matrix4().compose(_p, _q.setFromEuler(_e), _s.set(w, h, 1));
}
/** On a wall: (x, z) on the face, nx/nz its normal into the room. */
function wallMatrix(x, y, z, nx, nz, w, h, rot) {
  layerZ = (layerZ + 1) % 24;
  const off = 0.005 + layerZ * 0.0002;
  _p.set(x + nx * off, y, z + nz * off);
  _e.set(0, Math.atan2(nx, nz), rot || 0, 'YXZ');
  return new THREE.Matrix4().compose(_p, _q.setFromEuler(_e), _s.set(w, h, 1));
}
const FACE = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] };   // the way the face LOOKS (its normal)
function onSignature(x, y, z) {
  for (const s of WORLD_SIGNATURES) if (Math.hypot(s.x - x, s.z - z) < 1.0 && Math.abs(s.y - y) < 1.2) return true;
  return false;
}
const yawAlong = (dx, dz) => Math.atan2(-dx, -dz);           // image +v along (dx, dz) on the floor

/* ================================================================================================ the nights */
// Each entry: { n (first night), id, cell, at: floor {x,z} | wall {x,z,y,face} | door {door,side,x,y} | ceil | top {x,y,z},
//               w, h, rot, age (on its own night: 0 fresh … 1 dried), dry (+age per later night) }
// Rooms: the hall corr_main (x 8..48, z 12..15; faces z 12.1 / 14.9), the airlock (48..51 × 12..15), Room 9 (51..59 ×
// 9..18), the service lobby (45..51 × 15..24). Room 9's outer door: pivot at the south jamb, latch 0.97 m north.

const SET = [];
const add = (n, id, cell, at, o = {}) => SET.push({ n, id, cell, at, w: 0.5, h: 0.5, rot: 0, age: 0.5, dry: 0.3, ...o });

// ---- Night 1: almost nothing. A dried spot that has crept out from under Room 9's door. You need the torch.
add(1, 'n1_door_spot', 'pool', { x: 47.93, z: 13.62 }, { w: 0.3, h: 0.24, rot: 2.2, age: 1, dry: 0 });
add(1, 'n1_door_fleck', 'drops', { x: 47.7, z: 13.44 }, { w: 0.12, h: 0.16, rot: 1.9, age: 1, dry: 0 });

// ---- Night 2: someone wiped the handle side of the door, and mopped a drop trail in the hall. Not well.
add(2, 'n2_wall_wipe', 'wiped', { x: 47.9, z: 12.55, y: 1.0, face: 'w' }, { w: 0.5, h: 0.5, rot: 0.5, age: 0.5 });
add(2, 'n2_door_smear', 'smear', { door: 'd_9_outer', side: 'a', x: 0.9, y: 0.93 }, { w: 0.26, h: 0.15, rot: -1.3, age: 0.45 });
add(2, 'n2_wall_smear', 'smear', { x: 47.9, z: 12.82, y: 0.88, face: 'w' }, { w: 0.34, h: 0.18, rot: -1.45, age: 0.5 });
add(2, 'n2_mop_a', 'wiped', { x: 47.1, z: 13.55 }, { w: 1.3, h: 1.1, rot: 0.6, age: 0.4 });
add(2, 'n2_mop_b', 'wiped', { x: 45.9, z: 13.25 }, { w: 1.2, h: 1.0, rot: 2.4, age: 0.4 });
for (let k = 0; k < 6; k++) {
  const x = 45.1 - k * 0.78, z = 13.3 + Math.sin(k * 1.7) * 0.18;
  add(2, 'n2_drops_' + k, 'drops', { x, z }, { w: 0.3, h: 0.8, rot: yawAlong(-1, Math.cos(k * 1.7) * 0.2) + PI, age: 0.65 });
}

// ---- Night 3: a hand on the inside of Room 8's window; drag marks into Room 9 under its door; the porter's bucket.
add(3, 'n3_r8_hand', 'hand', { door: 'd_room8', side: 'b', x: 0.52, y: 1.5 }, { w: 0.3, h: 0.3, rot: 0.12, age: 0.3, dbl: true });
add(3, 'n3_r8_hand2', 'handSmear', { door: 'd_room8', side: 'b', x: 0.36, y: 1.32 }, { w: 0.32, h: 0.32, rot: -1.2, age: 0.32, dbl: true });
add(3, 'n3_drag_a', 'drag', { x: 46.62, z: 13.52 }, { w: 0.62, h: 1.24, rot: yawAlong(1, 0) , age: 0.45 });
add(3, 'n3_drag_b', 'drag', { x: 47.5, z: 13.5 }, { w: 0.6, h: 1.0, rot: yawAlong(1, 0.05), age: 0.4 });
add(3, 'n3_bucket_floor', 'wiped', { x: 50.2, z: 15.75 }, { w: 0.9, h: 0.8, rot: 1.1, age: 0.35 });
add(3, 'n3_bucket_drops', 'drops', { x: 49.75, z: 15.6 }, { w: 0.2, h: 0.5, rot: yawAlong(-1, 0.3), age: 0.4 });

// ---- Night 4: it runs out from under Room 9's door; a hand on the staff-room glass; the trolley's way is smeared.
add(4, 'n4_door_runs', 'drips', { door: 'd_9_outer', side: 'a', x: 0.48, y: 0.3 }, { w: 0.62, h: 0.62 * 2, age: 0.12, dry: 0.25, yOff: -0.02 });
add(4, 'n4_door_pool', 'pool', { x: 47.66, z: 13.5 }, { w: 0.82, h: 0.7, rot: 0.8, age: 0.08 });
add(4, 'n4_door_splash', 'splash', { x: 47.25, z: 13.78 }, { w: 0.26, h: 0.26, rot: 1.0, age: 0.1 });
add(4, 'n4_staff_hand', 'hand', { door: 'd_staff', side: 'a', x: 0.973 - 0.19, y: 1.55 }, { w: 0.26, h: 0.26, rot: -0.15, age: 0.15, dbl: true });
add(4, 'n4_staff_smear', 'drips', { door: 'd_staff', side: 'a', x: 0.973 - 0.17, y: 1.0 }, { w: 0.22, h: 0.44, age: 0.2 });
for (let k = 0; k < 7; k++) {
  const x = 22 + k * 3.4 + Math.sin(k * 2.3) * 0.6;
  add(4, 'n4_route_' + k, k % 3 === 2 ? 'drops' : 'smear', { x, z: 14.35 + Math.sin(k) * 0.1 }, { w: k % 3 === 2 ? 0.36 : 1.2, h: k % 3 === 2 ? 0.9 : 0.3, rot: k % 3 === 2 ? yawAlong(1, 0) : (k % 2 ? 0 : PI) + Math.sin(k * 3) * 0.08, age: 0.2 });
}
add(4, 'n4_route_wall', 'handSmear', { x: 45.6, z: 14.9, y: 1.02, face: 'n' }, { w: 0.42, h: 0.42, rot: 0.15, age: 0.3 });
add(4, 'n4_route_turn', 'smear', { x: 46.3, z: 15.6 }, { w: 1.0, h: 0.26, rot: W + 0.3, age: 0.35 });

// ---- Night 5: the most. A trail from the service lift to Room 9, hands along the airlock walls, and the room itself.
{
  const path = [[51.0, 21.0], [50.0, 20.9], [49.0, 20.2], [48.1, 18.9], [47.5, 17.3], [47.1, 15.8], [46.9, 14.6], [47.35, 13.85], [47.9, 13.55]];
  let k = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const [ax, az] = path[i], [bx, bz] = path[i + 1];
    const len = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / len, dz = (bz - az) / len;
    for (let s = 0.2; s < len; s += 0.62) {
      const x = ax + dx * s, z = az + dz * s;
      const side = k % 2 ? 1 : -1;
      add(5, 'n5_trail_' + k, k % 4 === 3 ? 'drops' : 'foot', { x: x - dz * 0.13 * side, z: z + dx * 0.13 * side }, { w: k % 4 === 3 ? 0.32 : 0.16, h: k % 4 === 3 ? 0.8 : 0.34, rot: yawAlong(dx, dz) + side * 0.12, age: 0.25 });
      k++;
    }
    if (i % 3 === 1 || i === path.length - 2) add(5, 'n5_drag_' + i, 'drag', { x: (ax + bx) / 2, z: (az + bz) / 2 }, { w: 0.55, h: len + 0.15, rot: yawAlong(dx, dz) + PI, age: 0.4 });
  }
}
add(5, 'n5_air_n1', 'handSmear', { x: 48.7, z: 12.1, y: 1.15, face: 's' }, { w: 0.62, h: 0.62, rot: -0.15, age: 0.2 });
add(5, 'n5_air_n2', 'hand', { x: 50.4, z: 12.1, y: 1.32, face: 's' }, { w: 0.34, h: 0.34, rot: 0.25, age: 0.12 });
add(5, 'n5_air_n3', 'drips', { x: 50.42, z: 12.1, y: 0.82, face: 's' }, { w: 0.3, h: 0.6, age: 0.12 });
add(5, 'n5_air_s1', 'handSmear', { x: 49.3, z: 14.9, y: 1.05, face: 'n' }, { w: 0.9, h: 0.6, rot: 0.1, age: 0.18 });
add(5, 'n5_air_s2', 'hand', { x: 50.7, z: 14.9, y: 1.42, face: 'n' }, { w: 0.34, h: 0.34, rot: -0.1, age: 0.1 });
add(5, 'n5_air_s3', 'hand', { x: 48.45, z: 14.9, y: 0.7, face: 'n' }, { w: 0.3, h: 0.3, rot: 1.3, age: 0.15 });
add(5, 'n5_air_floor', 'pool', { x: 49.6, z: 13.4 }, { w: 0.6, h: 0.55, rot: 2.1, age: 0.2 });
add(5, 'n5_inner_door', 'handSmear', { door: 'd_9_inner', side: 'a', x: 0.75, y: 1.12 }, { w: 0.4, h: 0.4, rot: -0.4, age: 0.15 });
// inside Room 9 (the bed: head on the east wall at z 13.2, 1 m wide; the curtain track x = 54; the lamp at (58.4, 12))
add(5, 'n5_r9_pool', 'pool', { x: 57.3, z: 13.72 }, { w: 1.9, h: 1.5, rot: 0.6, age: 0.55 });
add(5, 'n5_r9_pool_old', 'pool', { x: 56.6, z: 12.7 }, { w: 1.1, h: 1.0, rot: 2.6, age: 0.95 });
add(5, 'n5_r9_wall_spray', 'spatter', { x: 58.9, z: 13.5, y: 1.42, face: 'w' }, { w: 1.3, h: 1.3, rot: 0.55, age: 0.25 });
add(5, 'n5_r9_wall_runs', 'drips', { x: 58.9, z: 13.9, y: 1.05, face: 'w' }, { w: 0.55, h: 1.1, age: 0.25 });
add(5, 'n5_r9_wall_hand', 'handSmear', { x: 58.9, z: 14.35, y: 0.95, face: 'w' }, { w: 0.45, h: 0.45, rot: -0.8, age: 0.3 });
// the floor beside the bed: drop impacts (the spatter cell is wall cast-off: its runs only make sense on a wall)
for (const [k, x, z, sz, rot] of [[0, 56.3, 13.85, 0.34, 0.3], [1, 56.62, 14.1, 0.22, 1.9], [2, 55.98, 13.66, 0.18, 4.0], [3, 56.78, 13.72, 0.27, 2.6], [4, 56.4, 14.28, 0.15, 5.1], [5, 55.85, 14.05, 0.12, 0.9]]) {
  add(5, 'n5_r9_floor_spl_' + k, 'splash', { x, z }, { w: sz, h: sz, rot, age: 0.3 });
}
add(5, 'n5_r9_syringe', 'smear', { x: 56.55, z: 14.45 }, { w: 0.32, h: 0.16, rot: 0.4, age: 0.15 });
add(5, 'n5_r9_syr_drops', 'drops', { x: 56.25, z: 14.6 }, { w: 0.18, h: 0.45, rot: yawAlong(-1, 0.4), age: 0.15 });
{
  const steps = [[56.6, 14.3], [55.4, 14.9], [54.2, 15.5], [53.0, 16.0], [52.0, 16.45]];
  for (let i = 0; i < steps.length; i++) {
    const [x, z] = steps[i], nx = i < steps.length - 1 ? steps[i + 1][0] - x : -1, nz = i < steps.length - 1 ? steps[i + 1][1] - z : 0.4;
    add(5, 'n5_r9_step_' + i, 'foot', { x, z }, { w: 0.15, h: 0.32, rot: yawAlong(nx, nz) + (i % 2 ? 0.1 : -0.1), age: 0.2 });
  }
}

/* ================================================================================================ the module */

export function initBlood() {
  if (blood) return blood;
  if (!G.scene || !G.level) return null;

  const low = safe(() => getQuality(), 'medium') === 'low';
  let pendingNight = 0;
  const atlasDone = buildAtlas(low ? 512 : 1024).then(() => { if (pendingNight && G.story && G.story.running) apply(pendingNight); pendingNight = 0; })
    .catch((err) => console.warn('[blood] atlas', err));

  // the first stain of the week must not cost a hitch: its shader is compiled with everything else, before the menu
  if (G.warmupSet) for (const side of [THREE.FrontSide, THREE.DoubleSide]) { const w = new Layer('warm', 1, G.warmupSet, { side }); w.mesh.count = 1; w.mesh.visible = true; }

  const L = () => G.level;
  const roomLayers = new Map();       // room id → Layer
  const doorLayers = new Map();       // 'door|side' → Layer
  const placed = [];                  // static entries this night (debug list)
  let dyn = null, props = [], curtainMesh = null;
  let night = 0;
  const anims = [];                   // { e, from, to, t0, dur, key: 'grow' | 'age' }
  const chase = { on: false, last: null, next: 1.8, gid: null };
  const dropsSys = makeDrops();

  function roomLayer(roomId) {
    let ly = roomLayers.get(roomId);
    if (ly) return ly;
    const r = L().rooms.get(roomId);
    const parent = (r && r.group) || G.scene;
    parent.updateWorldMatrix(true, false);
    const inv = parent === G.scene ? null : new THREE.Matrix4().copy(parent.matrixWorld).invert();
    ly = new Layer('room:' + roomId, 160, parent, { local: inv && !isIdentity(inv) ? inv : null });
    roomLayers.set(roomId, ly);
    return ly;
  }
  function doorLayer(doorId, side, dbl) {
    const key = doorId + '|' + side;
    let ly = doorLayers.get(key);
    if (ly) return ly;
    const d = L().doors.get(doorId);
    if (!d || !d._leaves || !d._leaves[0]) return null;
    ly = new Layer('door:' + key, 12, d._leaves[0].pivot, { side: dbl ? THREE.DoubleSide : THREE.FrontSide });
    if (dbl) ly.mesh.renderOrder = 4;          // on the far side of wired glass: drawn after the pane, or the pane hides it
    doorLayers.set(key, ly);
    return ly;
  }
  function dynLayer() {
    if (!dyn) { dyn = new Layer('dynamic', 64, G.scene, { side: THREE.DoubleSide, dynamic: true }); dyn.mesh.renderOrder = 4; }   // after glass panes (prints behind wired glass)
    return dyn;
  }

  /** Turn an entry into { layer, matrix } in that layer's space. */
  function resolve(en) {
    const at = en.at;
    if (at.door) {
      const d = L().doors.get(at.door);
      if (!d || !d._leaves) return null;
      const lf = d._leaves[0], th = (d._style && d._style.th) || 0.045;
      const zs = (at.side === 'b' ? -1 : 1) * (lf.zA || 1);
      const off = th / 2 + 0.004 + (en.yOff ? 0 : 0);
      _p.set(at.x != null ? at.x : (d._lw || lf.lw) / 2, at.y + (en.yOff || 0), zs * off);
      _e.set(0, zs > 0 ? 0 : PI, en.rot || 0, 'YXZ');
      const m = new THREE.Matrix4().compose(_p, _q.setFromEuler(_e), _s.set(en.w, en.h, 1));
      const ly = doorLayer(at.door, at.side || 'a', !!en.dbl);
      return ly ? { layer: ly, matrix: m, room: at.door } : null;
    }
    if (at.face) {
      const [nx, nz] = FACE[at.face];
      if (onSignature(at.x, at.y, at.z)) return null;
      const room = safe(() => L().roomAt(at.x + nx * 0.1, at.z + nz * 0.1), null);
      return { layer: roomLayer(room || 'corr_main'), matrix: wallMatrix(at.x, at.y, at.z, nx, nz, en.w, en.h, en.rot), room };
    }
    if (at.top) {
      const room = safe(() => L().roomAt(at.top.x, at.top.z), null);
      return { layer: roomLayer(room || 'corr_main'), matrix: floorMatrix(at.top.x, at.top.y, at.top.z, en.w, en.h, en.rot), room };
    }
    if (at.ceil) {
      const room = safe(() => L().roomAt(at.x, at.z), null);
      return { layer: roomLayer(room || 'corr_main'), matrix: ceilMatrix(at.x, at.ceil, at.z, en.w, en.h, en.rot), room };
    }
    const room = safe(() => L().roomAt(at.x, at.z), null);
    return { layer: roomLayer(room || 'corr_main'), matrix: floorMatrix(at.x, at.y, at.z, en.w, en.h, en.rot), room };
  }

  function clearStatic() {
    for (const ly of roomLayers.values()) ly.clear();
    for (const ly of doorLayers.values()) ly.clear();
    placed.length = 0;
    for (const p of props.splice(0)) safe(() => p.removeFromParent());
    curtainMesh = null; curtainFit = null;
  }
  function clearDynamic() {
    if (dyn) dyn.clear();
    anims.length = 0;
    dropsSys.clear();
    chase.on = false; chase.last = null; chase.gid = null;
    stopDrip();
  }
  function clear() { clearStatic(); clearDynamic(); night = 0; pendingNight = 0; }

  function apply(n) {
    clearStatic();
    night = n = clamp(n | 0, 0, 5);
    if (!n) return 0;
    if (!ATLAS.ready) { pendingNight = n; return 0; }      // a night started in the first second after boot
    for (const en of SET) {
      if (en.n > n) continue;
      const r = resolve(en);
      if (!r) continue;
      const age = clamp01(en.age + (n - en.n) * en.dry);
      const e = { id: en.id, cell: en.cell, matrix: r.matrix, grow: 2, age, night: en.n };
      if (r.layer.add(e)) {
        _p.setFromMatrixPosition(r.matrix);
        placed.push({ id: en.id, night: en.n, cell: en.cell, room: r.room, x: +_p.x.toFixed(2), y: +_p.y.toFixed(2), z: +_p.z.toFixed(2), age: +age.toFixed(2) });
      }
    }
    for (const ly of roomLayers.values()) if (ly.mesh.count) { ly.mesh.computeBoundingSphere(); }
    if (n >= 5) props.push(...safe(() => roomNine(), []));
    return placed.length;
  }

  /** The things that are not decals: the dropped syringe beside bed 9. */
  function roomNine() {
    const out = [];
    const room = L().rooms.get('side_room_9');
    const parent = (room && room.group) || G.scene;
    const syr = makeSyringe();
    syr.position.set(56.58, 0.012, 14.42);
    syr.rotation.set(0, 0.9, PI / 2);
    parent.add(syr);
    out.push(syr);
    const cur = curtainStain();            // a child of the cloth itself
    if (cur) out.push(cur);
    return out;
  }

  /**
   * The bed curtain is lit from behind (the lamp) and shows his shadow: blood on it is a dark red stain the light
   * comes through. It is painted on the cloth itself: a multiply pass that SHARES the cloth's geometry (a child of the
   * cloth mesh), so it follows every pleat and stays on the fabric when the curtain bunches up or sways — flat quads
   * in front of the cloth were cut into stripes by the pleats. The stain is found from the cloth's fabric uv (fitted
   * once to world z / y while the curtain is drawn). Hidden until that fit exists and while the curtain is open.
   */
  const CURTAIN_QUADS = [            // [cell, world z, y, w, h, rot] on the cloth at x = 54 (both faces: it soaks through)
    ['spatter', 12.45, 1.32, 1.25, 1.25, 2.5], ['spatter', 12.9, 0.95, 0.8, 0.8, 3.6], ['drips', 12.2, 1.0, 0.4, 0.8, 0.0],
  ];
  let curtainFit = null;             // { cloth } once the uv → (z, y) map is fitted
  let curtainMat = null;             // one material, reused (one curtain at a time)
  function curtainCloth() {
    const g = L().props && L().props.get('r9_curtain');
    const api = g && g.userData && g.userData.api;
    return { api, cloth: api && api.cloth && api.cloth.isMesh ? api.cloth : null };
  }
  /** Fit uv.x → world z and uv.y → world y from the cloth's vertices; only while it is drawn (spans its whole track). */
  function fitCurtain(mesh) {
    const cloth = mesh.parent;
    if (!cloth || !cloth.geometry) return false;
    const P = cloth.geometry.attributes.position, U = cloth.geometry.attributes.uv;
    if (!P || !U) return false;
    cloth.updateWorldMatrix(true, false);
    let n = 0, su = 0, sz = 0, suu = 0, suz = 0, sv = 0, sy = 0, svv = 0, svy = 0, zMin = Infinity, zMax = -Infinity;
    for (let i = 0; i < P.count; i++) {
      _p.fromBufferAttribute(P, i).applyMatrix4(cloth.matrixWorld);
      const u = U.getX(i), v = U.getY(i);
      n++; su += u; sz += _p.z; suu += u * u; suz += u * _p.z; sv += v; sy += _p.y; svv += v * v; svy += v * _p.y;
      zMin = Math.min(zMin, _p.z); zMax = Math.max(zMax, _p.z);
    }
    if (n < 8 || zMax - zMin < 3.0) return false;            // not drawn (bunched): try again later
    const du = n * suu - su * su, dv = n * svv - sv * sv;
    if (Math.abs(du) < 1e-9 || Math.abs(dv) < 1e-9) return false;
    const az = (n * suz - su * sz) / du, bz = (sz - az * su) / n, ay = (n * svy - sv * sy) / dv, by = (sy - ay * sv) / n;
    mesh.material.uniforms.uMap.value.set(az, bz, ay, by);
    curtainFit = { cloth };
    return true;
  }
  function curtainStain(clothMesh) {
    const cloth = clothMesh || curtainCloth().cloth;
    if (!cloth || !cloth.geometry) return null;
    const uQ = [], uC = [];
    for (const [cellName, z, y, w, h, rot] of CURTAIN_QUADS) {
      uQ.push(new THREE.Vector4(z, y, Math.cos(rot), Math.sin(rot)), new THREE.Vector4(1 / w, 1 / h, 0, 0));
      const r = ATLAS.uv[cellName], crop = cellName === 'drips' ? 0.78 : 1;   // drips: the runs only, not the smear band
      uC.push(new THREE.Vector4(r[0], r[1], r[2], r[3] * crop));
    }
    const m = curtainMat || (curtainMat = new THREE.ShaderMaterial({
      uniforms: { uAtlas: { value: ATLAS.color }, uMap: { value: new THREE.Vector4(0, 0, 0, 0) }, uQ: { value: uQ }, uC: { value: uC } },
      vertexShader: [
        'uniform vec4 uMap;', 'varying vec2 vS;',
        'void main() {',
        '  vS = vec2(uv.x * uMap.x + uMap.y, uv.y * uMap.z + uMap.w);',
        '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
        '}',
      ].join('\n'),
      fragmentShader: [
        'uniform sampler2D uAtlas;', 'uniform vec4 uQ[6];', 'uniform vec4 uC[3];', 'varying vec2 vS;',
        'void main() {',
        '  vec3 k = vec3(1.0);',
        '  for (int i = 0; i < 3; i++) {',
        '    vec4 q = uQ[i * 2], s = uQ[i * 2 + 1];',
        '    vec2 d = vS - q.xy;',
        '    vec2 l = vec2(d.x * q.z + d.y * q.w, -d.x * q.w + d.y * q.z) * s.xy + 0.5;',
        '    if (l.x <= 0.0 || l.y <= 0.0 || l.x >= 1.0 || l.y >= 1.0) continue;',
        '    vec4 c = texture2D(uAtlas, uC[i].xy + l * uC[i].zw);',
        '    vec3 tint = clamp(c.rgb * vec3(2.4, 5.0, 5.0), 0.0, 1.0);',
        '    k *= mix(vec3(1.0), tint, clamp(c.a * 1.15, 0.0, 1.0));',
        '  }',
        '  gl_FragColor = vec4(k, 1.0);',
        '}',
      ].join('\n'),
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.MultiplyBlending, premultipliedAlpha: true,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
    }));
    m.name = 'blood:through';
    const mesh = new THREE.Mesh(cloth.geometry, m);
    mesh.name = 'blood:curtain';
    mesh.renderOrder = 7;
    mesh.frustumCulled = false;          // the shared geometry's bounds follow the cloth; the cloth itself is culled with the room
    mesh.castShadow = false; mesh.receiveShadow = false;
    mesh.userData.blood = true;
    mesh.visible = false;                // until fitted
    cloth.add(mesh);
    curtainMesh = mesh; curtainFit = null;
    return mesh;
  }

  /* ---- dynamic decals ---- */
  function splash(x, z, o = {}) {
    const cell = o.cell || 'splash';
    const size = o.size || 0.3;
    const w = o.w || size, h = o.h || (CELLS[cell] && CELLS[cell][3] === 2 ? size * 2 : size);
    const rot = o.rot != null ? o.rot : Math.random() * PI * 2;
    let matrix;
    if (o.wall) matrix = wallMatrix(x, o.y != null ? o.y : 1.3, z, o.wall.nx, o.wall.nz, w, h, rot);
    else if (o.ceiling) matrix = ceilMatrix(x, o.y != null ? o.y : 2.795, z, w, h, rot);
    else if (o.matrix) matrix = o.matrix;
    else matrix = floorMatrix(x, o.y, z, w, h, rot);
    const e = { id: o.id || 'dyn', cell, matrix, grow: o.grow != null ? o.grow : 2, age: o.age != null ? o.age : 0, keep: !!o.keep };
    return dynLayer().add(e);
  }
  function trail(points, o = {}) {
    const kind = o.kind || 'drops', out = [];
    const spacing = o.spacing || (kind === 'steps' ? 0.62 : kind === 'drag' ? 0.95 : 0.6);
    let k = 0;
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i], b = points[i + 1];
      const ax = a.x != null ? a.x : a[0], az = a.z != null ? a.z : a[1], bx = b.x != null ? b.x : b[0], bz = b.z != null ? b.z : b[1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 1e-3) continue;
      const dx = (bx - ax) / len, dz = (bz - az) / len;
      for (let s = spacing * 0.5; s < len; s += spacing) {
        const x = ax + dx * s, z = az + dz * s, side = k++ % 2 ? 1 : -1;
        if (kind === 'steps') out.push(splash(x - dz * 0.13 * side, z + dx * 0.13 * side, { cell: 'foot', w: 0.15, h: 0.32, rot: yawAlong(dx, dz), age: o.age }));
        else if (kind === 'drag') out.push(splash(x, z, { cell: 'drag', w: o.width || 0.5, h: spacing * 1.15, rot: yawAlong(dx, dz) + PI, age: o.age }));
        else if (kind === 'smear') out.push(splash(x, z, { cell: 'smear', w: spacing * 1.2, h: 0.22, rot: yawAlong(dz, -dx), age: o.age }));
        else out.push(splash(x, z, { cell: 'drops', w: 0.2, h: spacing, rot: yawAlong(dx, dz), age: o.age }));
      }
    }
    return out.filter(Boolean);
  }
  function remove(e) { if (e && e.layer) e.layer.remove(e); for (let i = anims.length - 1; i >= 0; i--) if (anims[i].e === e) anims.splice(i, 1); }
  function animate(e, key, to, dur, from) {
    if (!e) return;
    if (from != null) { e[key] = from; e.layer && e.layer.setAge(e); }
    anims.push({ e, key, from: e[key], to, t0: G.time, dur: Math.max(0.01, dur) });
  }

  /* ---- falling drops (one InstancedMesh, one draw call) ---- */
  function makeDrops() {
    const cap = 24;
    const geo = new THREE.SphereGeometry(1, 6, 5);
    const lowQ = safe(() => getQuality(), 'medium') === 'low';
    const m = lowQ ? new THREE.MeshPhongMaterial({ color: 0x3a0306, specular: 0x886666, shininess: 120 }) : new THREE.MeshStandardMaterial({ color: 0x3a0306, roughness: 0.1, metalness: 0 });
    m.name = 'blood:drop';
    const mesh = new THREE.InstancedMesh(geo, m, cap);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0; mesh.visible = false; mesh.frustumCulled = false; mesh.castShadow = false;
    mesh.name = 'blood:drops';
    G.scene.add(mesh);
    const live = [];
    const sources = [];          // { x, y, z, toY, every, next, until, onLand, n }
    return {
      mesh, live, sources,
      source(o) { const s = { every: 0.5, next: 0, until: Infinity, toY: 0.004, ...o }; sources.push(s); return s; },
      /** purge: also drop the beads of that source still in the air (nothing of it lands after this). */
      stop(s, purge = false) {
        const i = sources.indexOf(s); if (i >= 0) sources.splice(i, 1);
        if (purge) for (let k = live.length - 1; k >= 0; k--) if (live[k].s === s) live.splice(k, 1);
      },
      clear() { live.length = 0; sources.length = 0; mesh.count = 0; mesh.visible = false; },
      update(dt) {
        for (let i = sources.length - 1; i >= 0; i--) {
          const s = sources[i];
          if (G.time > s.until) { sources.splice(i, 1); continue; }
          if (G.time >= s.next) {
            s.next = G.time + s.every * (0.7 + Math.random() * 0.6);
            if (live.length < cap) live.push({ x: s.x + (Math.random() - 0.5) * (s.jit || 0.02), y: s.y, z: s.z + (Math.random() - 0.5) * (s.jit || 0.02), vy: 0, toY: s.toY, s, hang: s.hang || 0 });
          }
        }
        for (let i = live.length - 1; i >= 0; i--) {
          const d = live[i];
          if (d.hang > 0) { d.hang -= dt; continue; }        // the bead swells before it lets go
          d.vy -= 9.8 * dt; d.y += d.vy * dt;
          if (d.y <= d.toY) {
            live.splice(i, 1);
            if (d.s.onLand) safe(() => d.s.onLand(d.x, d.z));
          }
        }
        mesh.count = live.length;
        mesh.visible = live.length > 0;
        for (let i = 0; i < live.length; i++) {
          const d = live[i], st = clamp(-d.vy * 0.012, 0, 0.05);
          _m.compose(_p.set(d.x, d.y, d.z), _q.identity(), _s.set(0.011, 0.011 + st, 0.011));
          mesh.setMatrixAt(i, _m);
        }
        if (live.length) mesh.instanceMatrix.needsUpdate = true;
      },
    };
  }

  /* ---- Night 5 beats ---- */
  let drip = null, dripLoop = null, dripPool = null;
  function stopDrip() {
    if (drip) dropsSys.stop(drip);
    drip = null;
    if (dripLoop) safe(() => dripLoop.stop(0.4));
    dripLoop = null; dripPool = null;
  }
  /** From the patient's hand on the south rail: drops, the fresh pool spreading under them. */
  function startBedDrip({ instant = false } = {}) {
    if (dripPool) return;
    const x = 57.8, z = 13.86;
    dripPool = splash(x + 0.1, z + 0.12, { cell: 'pool', size: 0.95, rot: 1.3, grow: instant ? 0.9 : 0.04, age: 0, keep: true });
    if (!instant) animate(dripPool, 'grow', 0.92, 34);
    let n = 0;
    drip = dropsSys.source({
      x, y: 0.93, z, every: 0.55, hang: 0.12, toY: 0.004, until: G.time + 180,
      onLand: (dx, dz) => { if (n++ < 10 || (n < 40 && Math.random() < 0.2)) splash(dx + (Math.random() - 0.5) * 0.06, dz + (Math.random() - 0.5) * 0.06, { cell: 'splash', size: 0.07 + Math.random() * 0.06, age: 0 }); },
    });
    dripLoop = safe(() => audio.loop('drip', { pos: new THREE.Vector3(x, 0.4, z), volume: 0.55, bubble: true, rate: 1.4 }), null);
  }
  function bloodyGideon(v) {
    const g = G.actors && G.actors.get && G.actors.get('gideon');
    const ch = g && g.character;
    if (ch && ch.setBloody && (ch.bloody || 0) < v) safe(() => ch.setBloody(v));
  }
  function beat(name, o = {}) {
    if (name === 'inject') startBedDrip();
    else if (name === 'round') bloodyGideon(o.v || 0.6);
    else if (name === 'chase') { startBedDrip({ instant: true }); bloodyGideon(0.75); chase.on = true; }
  }

  /** While he chases: every couple of metres, fresh drops where he has been (a ring of reused decals). */
  function updateChase() {
    if (!chase.on) return;
    const g = (G.actors && G.actors.chaser && G.actors.chaser()) || null;
    if (!g || !g.pos) return;
    const p = g.pos;
    if (!chase.last) { chase.last = { x: p.x, z: p.z }; return; }
    const d = Math.hypot(p.x - chase.last.x, p.z - chase.last.z);
    if (d < chase.next) return;
    const dx = (p.x - chase.last.x) / d, dz = (p.z - chase.last.z) / d;
    chase.last = { x: p.x, z: p.z };
    chase.next = 1.4 + Math.random() * 1.6;
    const side = Math.random() < 0.5 ? -0.16 : 0.16;
    const big = Math.random() < 0.3;
    splash(p.x - dz * side - dx * 0.2, p.z + dx * side - dz * 0.2, big
      ? { cell: 'splash', size: 0.16 + Math.random() * 0.1, age: 0 }
      : { cell: 'drops', w: 0.16, h: 0.42, rot: yawAlong(dx, dz), age: 0 });
  }

  /* ---- events ---- */
  events.on('night:start', (e) => { clearDynamic(); apply((e && e.night) || G.night || 1); });
  events.on('night:stop', () => clear());
  events.on('state', (e) => { if (e && e.state === 'menu') clear(); });
  events.on('story:mark', (e) => {
    if (!e || e.night !== 5) return;
    if (e.label === 'n5:chase') beat('chase');
    if (e.label === 'n5:inside') { /* the room is dressed by apply(5); the fresh drip waits for the injection */ }
  });

  function update(dt) {
    if (!night && !dropsSys.live.length) return;
    for (let i = anims.length - 1; i >= 0; i--) {
      const a = anims[i];
      if (!a.e.layer) { anims.splice(i, 1); continue; }
      const k = clamp01((G.time - a.t0) / a.dur);
      a.e[a.key] = lerp(a.from, a.to, 1 - Math.pow(1 - k, 1.6));
      a.e.layer.setAge(a.e);
      if (k >= 1) anims.splice(i, 1);
    }
    dropsSys.update(dt);
    updateChase();
    if (curtainMesh) {
      const { api } = curtainCloth();
      const drawn = !(api && typeof api.open === 'number' && api.open > 0.04);
      if (drawn && !curtainFit) safe(() => fitCurtain(curtainMesh));
      curtainMesh.visible = drawn && !!curtainFit;
    }
  }

  // shader warm-up: compile the blood programs against the real scene once the boot warm-up is done
  events.once('state', () => {
    safe(() => {
      const ly = dynLayer();
      const e = splash(0, -50, { y: -50, size: 0.01 });
      const d2 = new Layer('warm2', 1, G.scene, { side: THREE.DoubleSide });
      d2.add({ cell: 'pool', matrix: floorMatrix(0, -50, 0, 0.01, 0.01, 0), grow: 2, age: 0 });
      dropsSys.mesh.count = 1; dropsSys.mesh.visible = true;
      const cs = curtainStain(); if (cs) cs.visible = true;     // compiled on the cloth where it will be drawn
      const syr = makeSyringe(); syr.position.y = -50; G.scene.add(syr);
      const done = () => { ly.remove(e); d2.dispose(); dropsSys.mesh.count = 0; dropsSys.mesh.visible = false; if (cs) cs.removeFromParent(); syr.removeFromParent(); curtainMesh = null; curtainFit = null; };
      const r = G.renderer;
      if (r && G.camera) {
        try { r.compile(G.scene, G.camera); } catch (err) { /* compiled on first use instead */ }
      }
      done();
    });
  });

  blood = {
    apply, clear, splash, trail, remove, beat, update, animate, ready: atlasDone,
    /** Is (x, z) on blood that is still wet enough to hear and to walk through? → 'blood' | null */
    surfaceAt(x, z) {
      if (!ATLAS.ready || (!night && !dyn)) return null;
      const n = ATLAS.size, px = ATLAS.color.image.data;
      const hit = (e) => {
        if (!e || e.age > 0.6 || e.grow < 0.5) return false;
        const m = e.matrix.elements;
        if (m[9] < 0.9 || m[13] > 0.1 || m[13] < -0.1) return false;                     // floors only
        const dx = x - m[12], dz = z - m[14], u = (dx * m[0] + dz * m[2]) / (m[0] * m[0] + m[2] * m[2]) + 0.5, v = (dx * m[4] + dz * m[6]) / (m[4] * m[4] + m[6] * m[6]) + 0.5;
        if (!(u > 0 && u < 1 && v > 0 && v < 1)) return false;
        const uv = ATLAS.uv[e.cell]; if (!uv) return false;
        return px[(Math.floor((uv[1] + v * uv[3]) * n) * n + Math.floor((uv[0] + u * uv[2]) * n)) * 4 + 3] > 110;
      };
      for (const ly of roomLayers.values()) if (ly.mesh.visible && ly.slots.some(hit)) return 'blood';
      return dyn && dyn.mesh.visible && dyn.slots.some(hit) ? 'blood' : null;
    },
    get list() { return placed.slice(); },
    get night() { return night; },
    get isReady() { return ATLAS.ready; },
    drops: dropsSys,
    CELLS: Object.keys(CELLS),
    stats() {
      const all = [...roomLayers.values(), ...doorLayers.values()];
      return {
        genMs: ATLAS.genMs, ready: ATLAS.ready, atlas: ATLAS.size, cellMs: ATLAS.ms, waitMs: ATLAS.wait,
        static: all.reduce((s, l) => s + l.slots.filter(Boolean).length, 0),
        dynamic: dyn ? dyn.slots.filter(Boolean).length : 0,
        drops: dropsSys.live.length,
        layers: all.filter((l) => l.mesh.visible).map((l) => l.name),
        drawn: all.filter((l) => l.mesh.visible && isDrawn(l.mesh)).length + (dyn && dyn.mesh.visible ? 1 : 0) + (dropsSys.mesh.visible ? 1 : 0),
      };
    },
    _layers: { roomLayers, doorLayers, get dyn() { return dyn; } },
    /** debug: the atlas as a PNG data URL ('color' | 'normal' | 'grow'), on a dark-grey ground. */
    atlasURL(which = 'color') {
      const t = ATLAS[which], n = ATLAS.size, src = t.image.data;
      const c = document.createElement('canvas'); c.width = c.height = n;
      const g = c.getContext('2d'), img = g.createImageData(n, n);
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const i = ((n - 1 - y) * n + x) * 4, o = (y * n + x) * 4, a = which === 'color' ? src[i + 3] / 255 : 1;
        for (let k = 0; k < 3; k++) img.data[o + k] = Math.round(src[i + k] * a + 150 * (1 - a));
        img.data[o + 3] = 255;
      }
      g.putImageData(img, 0, 0);
      return c.toDataURL('image/png');
    },
  };
  G.blood = blood;
  return blood;
}

function isIdentity(m) { const e = m.elements; for (let i = 0; i < 16; i++) if (Math.abs(e[i] - (i % 5 === 0 ? 1 : 0)) > 1e-6) return false; return true; }
function isDrawn(o) { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; }

/** A small syringe lying on the floor, its barrel dark with what is in it (one merged mesh per material). */
function makeSyringe() {
  const g = new THREE.Group();
  g.name = 'blood:syringe';
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.09, 8), new THREE.MeshPhongMaterial({ color: 0xd8d4c8, transparent: true, opacity: 0.55, shininess: 80, depthWrite: false }));
  const fill = new THREE.Mesh(new THREE.CylinderGeometry(0.0068, 0.0068, 0.05, 8), new THREE.MeshPhongMaterial({ color: 0x4a0408, shininess: 60 }));
  fill.position.y = -0.018;
  const plunger = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.004, 8), new THREE.MeshLambertMaterial({ color: 0xe8e8e0 }));
  plunger.position.y = 0.06;
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.03, 5), plunger.material);
  rod.position.y = 0.045;
  const needle = new THREE.Mesh(new THREE.CylinderGeometry(0.0009, 0.0009, 0.045, 4), new THREE.MeshPhongMaterial({ color: 0xc8ccd0, shininess: 120 }));
  needle.position.y = -0.067;
  for (const m of [barrel, fill, plunger, rod, needle]) { m.castShadow = false; g.add(m); }
  return g;
}

/* ================================================================================================= the scares */
// Three scares in scares.js's pool format ({ id, tier, nights, where, fits(view, { force }), run(r, plan) }). scares.js
// hands over its helpers (it does not export them) and def()s what comes back. Every decal a scare adds is removed by
// r.undo or by an r.leftover test (never left into the next night: night:stop clears the dynamic layer anyway).

export function bloodScares(h) {
  const { P, aimAngle, flatAngle, glassCentre, doorObj, doorNormal, clear: clearSeg, lightAt, roomAt, snd, shake, kick, buzz, addDread, patientInBed, NO_SCARE_ROOMS, GLASS_DOORS, safe: hsafe } = h;
  const sf = hsafe || safe;
  const B = () => G.blood;
  const dist2 = (ax, az, bx, bz) => Math.hypot(bx - ax, bz - az);
  const fwd = (yaw) => ({ x: -Math.sin(yaw), z: -Math.cos(yaw) });
  const pitchOf = () => { const p = P(); return p ? (p.pitch || 0) : 0; };
  const defs = [];

  /* ---- 19. handprint_glass: a hand slaps the window of a door beside you; the print slides down; gone when you look again */
  defs.push({
    id: 'handprint_glass', tier: 2, nights: [2, 3, 4, 5], where: 'passing a closed door with glass, beside you',
    fits(v, o) {
      if (!B() || !B().isReady) return null;
      let best = null, bestD = Infinity;
      for (const id of GLASS_DOORS) {
        const d = doorObj(id);
        if (!d || !d.glass || d.amount > 0.03 || d.moving) continue;
        const gc = glassCentre(d, v.pos.x, v.pos.z);
        const dd = dist2(v.pos.x, v.pos.z, gc.x, gc.z);
        if (!o.force && (dd < 1.0 || dd > 3.6)) continue;
        const fa = flatAngle(v, gc.x, gc.z);
        if (!o.force && (fa < 0.75 || fa > 2.1)) continue;          // beside you: at the edge of sight, not behind
        const n = doorNormal(d);
        const s = (v.pos.x - d.x) * n.x + (v.pos.z - d.z) * n.z >= 0 ? 1 : -1;
        const back = roomAt(gc.x - n.x * s * 0.4, gc.z - n.z * s * 0.4);
        if (!back || back === v.room || NO_SCARE_ROOMS.has(back)) continue;
        if (!clearSeg(v.pos.x, v.pos.z, gc.x + n.x * s * 0.12, gc.z + n.z * s * 0.12)) continue;
        if (dd < bestD) { bestD = dd; best = { door: d, gc, n, s }; }
      }
      return best;
    },
    async run(r, plan) {
      const b = B(); if (!b) return 'aborted';
      const { gc, n, s, door } = plan;
      // the print is on the far side of the glass, facing you (you see the palm through the pane)
      const px = gc.x - n.x * s * 0.03, pz = gc.z - n.z * s * 0.03;
      await r.sleep(0.15);
      snd('glass_slap', { pos: new THREE.Vector3(gc.x, gc.y, gc.z), volume: 1.6 });
      const e = b.splash(px, pz, { wall: { nx: n.x * s, nz: n.z * s }, y: gc.y + 0.05, cell: 'hand', w: 0.27, h: 0.27, rot: (r.rng() - 0.5) * 0.5, grow: 0.12, age: 0, keep: true });
      if (!e) return 'aborted';
      r.undo(() => b.remove(e));
      shake(0.16, 0.25);
      buzz([50, 30, 50]);
      addDread(0.3);
      // it slides down the glass, slowly
      b.animate(e, 'grow', 1.02, 2.2);
      const seen = await r.until(() => aimAngle(gc.x, gc.y, gc.z) < 0.4, 6);
      if (seen) { r.fired(); snd('stinger_soft', { volume: 0.6 }); }
      else r.fired();
      // gone the next time you look: once seen, look away and back and it is clean glass
      const t0 = G.time;
      await r.until(() => aimAngle(gc.x, gc.y, gc.z) > 0.8 || door.amount > 0.05 || G.time - t0 > 12, 13);
      b.remove(e);
      await r.sleep(0.4);
      return 'fired';
    },
  });

  /* ---- 20. ceiling_drip: drops start falling in front of you; look up: a red stain spreading; look down: no drops */
  defs.push({
    id: 'ceiling_drip', tier: 1, nights: [2, 3, 4, 5], where: 'walking, open floor and plain ceiling ahead',
    fits(v, o) {
      if (!B() || !B().isReady || !v.local) return null;
      if (!v.room || /^b_|mortuary|lift/.test(v.room) || NO_SCARE_ROOMS.has(v.room)) return null;
      if (!o.force && v.speed < 0.4) return null;
      const f = fwd(v.yaw);
      for (const dd of [2.2, 1.8, 2.7, 1.5]) {
        const x = v.pos.x + f.x * dd, z = v.pos.z + f.z * dd;
        if (roomAt(x, z) !== v.room) continue;
        if (!clearSeg(v.pos.x, v.pos.z, x + f.x * 0.4, z + f.z * 0.4)) continue;
        const rm = G.level && G.level.rooms && G.level.rooms.get(v.room);
        let underLight = false;
        for (const l of (rm && rm.lights) || []) { const lp = l.pos || l; if (lp && lp.x != null && Math.abs(lp.x - x) < 0.8 && Math.abs(lp.z - z) < 0.8) { underLight = true; break; } }
        if (underLight && !o.force) continue;
        return { x, z };
      }
      return o.force ? { x: v.pos.x + f.x * 2, z: v.pos.z + f.z * 2 } : null;
    },
    async run(r, plan) {
      const b = B(); if (!b) return 'aborted';
      const p = P();
      const { x, z } = plan;
      const floorHits = [];
      let stain = null, puddle = null;
      const loop = sf(() => audio.loop('drip', { pos: new THREE.Vector3(x, 0.2, z), volume: 0.75, bubble: false, rate: 1.6 }), null);
      r.undo(() => { if (loop) sf(() => loop.stop(0.2)); });
      const src = b.drops.source({
        x, y: 2.79, z, every: 0.36, hang: 0.05, toY: 0.004, jit: 0.05,
        onLand: (dx, dz) => {
          const e = b.splash(dx + (Math.random() - 0.5) * 0.12, dz + (Math.random() - 0.5) * 0.12, { cell: 'splash', size: 0.13 + Math.random() * 0.1, age: 0 });
          if (e) floorHits.push(e);
          if (!puddle) { puddle = b.splash(x, z, { cell: 'pool', size: 0.42, grow: 0.08, age: 0, keep: true }); if (puddle) { floorHits.push(puddle); b.animate(puddle, 'grow', 0.75, 9); } }
        },
      });
      const cleanFloor = () => { for (const e of floorHits.splice(0)) b.remove(e); };
      r.undo(() => { b.drops.stop(src, true); cleanFloor(); if (stain) b.remove(stain); });
      // payoff: the drops in front of you (you notice them in the torch or the hall light)
      const seenDrops = await r.until(() => floorHits.length >= 2 && aimAngle(x, 0.3, z) < 0.6, 8);
      if (!seenDrops && floorHits.length < 2) return 'aborted';
      r.fired();
      addDread(0.15);
      // look up → the stain on the ceiling, spreading while you watch
      const up = await r.until(() => pitchOf() > 0.4 && (aimAngle(x, 2.8, z) < 0.75 || flatAngle({ pos: p.pos, yaw: p.yaw }, x, z) < 0.7), 10);
      if (up) {
        stain = b.splash(x, z, { ceiling: true, y: 2.795, cell: 'ceil', size: 0.85, grow: 0.08, age: 0.05, keep: true });
        b.animate(stain, 'grow', 0.96, 5.5);
        snd('stinger_soft', { volume: 0.5 });
        buzz([30, 60, 30]);
        // the drops stop the moment you are looking up; the floor is clean when you look down
        b.drops.stop(src, true);           // and the beads still falling: nothing lands after this
        if (loop) sf(() => loop.stop(0.1));
        await r.sleep(0.25);
        cleanFloor();
        await r.until(() => pitchOf() < 0.15 || aimAngle(x, 2.8, z) > 1.1, 12);
        // looking down: nothing on the floor. The ceiling is clean too, the next time you look.
        await r.until(() => aimAngle(x, 2.8, z) > 1.2 || dist2(p.pos.x, p.pos.z, x, z) > 6, 6);
        if (stain) { b.remove(stain); stain = null; }
      } else {
        b.drops.stop(src, true);
        await r.until(() => aimAngle(x, 0.3, z) > 1.0, 6);
        cleanFloor();
      }
      return 'fired';
    },
  });

  /* ---- 21. bed_stain: the clean sheet you just walked past has a stain on it now, spreading */
  const SHEETS = () => {
    const out = [{ id: 'hall_gurney', x: 42.6, z: 12.5, y: 0.885, yaw: W, room: 'corr_main', len: 1.8, wid: 0.62 }];
    for (const n of [1, 2, 3, 4, 5, 6]) {
      const bd = BEDS[n];
      if (!bd) continue;
      out.push({ id: 'bed' + n, bed: n, x: bd.x, z: bd.z + 0.25, y: 0.66, yaw: 0, room: bd.room, len: 1.6, wid: 0.8 });
    }
    return out;
  };
  defs.push({
    id: 'bed_stain', tier: 2, nights: [3, 4, 5], where: 'just past an empty made bed or the sheeted gurney',
    fits(v, o) {
      if (!B() || !B().isReady) return null;
      let best = null, bd = Infinity;
      for (const sh of SHEETS()) {
        if (sh.bed && patientInBed(sh.bed)) continue;
        const g = G.level && G.level.props && G.level.props.get(sh.id);
        if (!g || g.visible === false) continue;
        const api = g.userData && g.userData.api;
        if (sh.bed && api && api.state && !/made|rumpled|stripped|flat/.test(api.state)) continue;
        const d = dist2(v.pos.x, v.pos.z, sh.x, sh.z);
        if (!o.force && (d < 1.6 || d > 5.5)) continue;
        if (!o.force && flatAngle(v, sh.x, sh.z) < 1.7) continue;      // you have walked past it: it is behind you
        if (!o.force && v.room !== sh.room && !clearSeg(v.pos.x, v.pos.z, sh.x, sh.z)) continue;
        if (d < bd) { bd = d; best = sh; }
      }
      return best ? { sh: best } : null;
    },
    async run(r, plan) {
      const b = B(); if (!b) return 'aborted';
      const { sh } = plan;
      const g = G.level.props.get(sh.id);
      const api = g && g.userData && g.userData.api;
      const top = sh.bed && api && api.state === 'stripped' ? 0.635 : sh.y;
      const ox = sh.yaw ? 0.05 : (r.rng() - 0.5) * 0.25, oz = sh.yaw ? (r.rng() - 0.5) * 0.4 : 0.05;
      const e = b.splash(sh.x + ox, sh.z + oz, { y: top, cell: 'soak', size: 0.9, rot: r.rng() * 6.28, grow: 0.05, age: 0.05, keep: true });
      if (!e) return 'aborted';
      r.undo(() => b.remove(e));
      const drops = [];
      r.undo(() => { for (const d of drops) b.remove(d); });
      // turn round: it is there, and it grows while you look at it
      const seen = await r.until(() => aimAngle(sh.x, top, sh.z) < 0.45, 14);
      if (!seen) return 'aborted';
      r.fired();
      b.animate(e, 'grow', 0.97, 7.5);
      snd('stinger_soft', { volume: 0.55 });
      addDread(0.3);
      buzz([40, 80, 40]);
      // it soaks through: a drop, then another, onto the floor under the edge
      const edge = sh.yaw ? { x: sh.x + 0.05, z: sh.z + sh.wid / 2 + 0.03 } : { x: sh.x + sh.wid / 2 + 0.03, z: sh.z + oz };
      const src = b.drops.source({ x: edge.x, y: top - 0.04, z: edge.z, every: 0.9, hang: 0.3, toY: 0.004, until: G.time + 8,
        onLand: (dx, dz) => { const d = b.splash(dx, dz, { cell: 'splash', size: 0.08 + Math.random() * 0.05, age: 0 }); if (d) drops.push(d); } });
      r.undo(() => b.drops.stop(src, true));
      await r.sleep(2.5);
      // it stays until you are well away and not looking, then the sheet is clean again
      const p = P();
      await r.until(() => (aimAngle(sh.x, top, sh.z) > 1.1 && dist2(p.pos.x, p.pos.z, sh.x, sh.z) > 4) || dist2(p.pos.x, p.pos.z, sh.x, sh.z) > 9, 40);
      return 'fired';
    },
  });

  void lightAt; void kick;
  return defs;
}
