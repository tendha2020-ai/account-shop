// propkit.js — shapes shared by props.js and props2.js that a plain box or grid cannot give:
// chamfered boxes (nothing real has a razor edge) and cloth that hangs, puckers and creases.
// Pure geometry: no materials, no state but a cache-free set of builders. Only props.js / props2.js import it.

import { THREE, G, clamp, clamp01, lerp, makeRng } from './core.js';

const fine = () => (G.render && G.render.getQuality ? G.render.getQuality() !== 'low' : !G.isTouch);

/* ---------------------------------------------------------- chamfered boxes */

const SOLID = new Set(['steel', 'chrome', 'brass', 'metal_brushed', 'wood_desk', 'wood_dark', 'plastic_cream', 'plastic_dark', 'white', 'black', 'rubber']);
/** Would a box of this size and material gain from bevelled edges? (big enough to see, no picture mapped 0..1 on it) */
export function wantsChamfer(m, w, h, d) {
  if (!(typeof m === 'number' || (m && m.isPaint) || SOLID.has(m))) return false;
  const lo = Math.min(w, h, d), hi = Math.max(w, h, d);
  return lo >= 0.011 && hi >= 0.09 && w * h + h * d + w * d > 0.006 && fine();
}
/**
 * A UNIT box to be scaled to (w, h, d): its corners are cut so that, once scaled, every edge has the same small
 * bevel. The bevel strips carry uv + 5, which tells the surface shader (surfaces.js, DG_EDGE) that the paint there is worn.
 */
export function chamferBox(w, h, d) {
  const S = [w, h, d], c = clamp(Math.min(w, h, d) * 0.2, 0.0015, 0.006), f = S.map((s) => 0.5 - c / s);
  const pos = [], nor = [], uv = [], idx = [];
  const put = (p, n, u, v) => {
    pos.push(p[0], p[1], p[2]);
    const a = n[0] * S[0], b = n[1] * S[1], e = n[2] * S[2], l = Math.hypot(a, b, e) || 1;     // undone by the scale
    nor.push(a / l, b / l, e / l); uv.push(u, v);
    return pos.length / 3 - 1;
  };
  const tri = (a, b, e, out) => {                                                            // wind it to face `out`
    const P = (i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]], A = P(a), B = P(b), E = P(e);
    const x = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], y = [E[0] - A[0], E[1] - A[1], E[2] - A[2]];
    const n = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
    if (n[0] * out[0] + n[1] * out[1] + n[2] * out[2] >= 0) idx.push(a, b, e); else idx.push(a, e, b);
  };
  const N = (k, s) => { const n = [0, 0, 0]; n[k] = s; return n; };
  for (let k = 0; k < 3; k++) for (const s of [-1, 1]) {
    const i = (k + 1) % 3, j = (k + 2) % 3, q = [], n = N(k, s);
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const p = [0, 0, 0]; p[k] = s * 0.5; p[i] = a * f[i]; p[j] = b * f[j]; q.push(put(p, n, (a + 1) / 2, (b + 1) / 2)); }
    tri(q[0], q[1], q[2], n); tri(q[0], q[2], q[3], n);
  }
  for (let k = 0; k < 3; k++) {                                                              // edges running along axis k
    const i = (k + 1) % 3, j = (k + 2) % 3;
    for (const a of [-1, 1]) for (const b of [-1, 1]) {
      const v = (t, onI) => { const p = [0, 0, 0]; p[k] = t * f[k]; p[i] = a * (onI ? 0.5 : f[i]); p[j] = b * (onI ? f[j] : 0.5); return put(p, onI ? N(i, a) : N(j, b), 5 + (t + 1) / 2, onI ? 5 : 6); };
      const A = v(-1, true), B = v(1, true), C = v(1, false), D = v(-1, false), out = [0, 0, 0]; out[i] = a; out[j] = b;
      tri(A, B, C, out); tri(A, C, D, out);
    }
  }
  for (const a of [-1, 1]) for (const b of [-1, 1]) for (const e of [-1, 1]) {
    const s = [a, b, e], q = [0, 1, 2].map((k) => put([0, 1, 2].map((m) => s[m] * (m === k ? 0.5 : f[m])), N(k, s[k]), 5.5, 5.5));
    tri(q[0], q[1], q[2], s);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.userData.once = true;                            // made for one mesh: do not cache copies of it
  return g;
}

/* -------------------------------------------------------------------- cloth */

const fract = (v) => v - Math.floor(v);
const hash = (x, y, s) => fract(Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453);
const soft = (t) => t * t * (3 - 2 * t);
function vnoise(x, y, s) {
  const i = Math.floor(x), j = Math.floor(y), a = soft(x - i), b = soft(y - j);
  return lerp(lerp(hash(i, j, s), hash(i + 1, j, s), a), lerp(hash(i, j + 1, s), hash(i + 1, j + 1, s), a), b);
}
/** A crease: a sharp ridge with soft flanks, 0..1. */
const ridge = (x, y, s) => { const n = 1 - Math.abs(vnoise(x, y, s) * 2 - 1); return n * n * n; };

/**
 * Cloth draped over a slab: w wide (X), from z0 to z1, lying at y = top + height(x, z); the long edges hang down by
 * `drop`, and so do the ends when end0 / end1 are set. height() is blurred so the cloth tents between high points.
 * The hanging sides fall in folds with an uneven hem; the top has creases that run off a body and out of the corners.
 * On phones the grid is the one asked for; elsewhere it is about twice as fine.
 */
export function drapeGeometry({ w, z0, z1, top, drop = 0.15, nx = 8, nz = 10, height = null, end0 = true, end1 = false, over = 0.014, blur = 1, uv = 1.3, wrinkle = 0.004, seed = 3 }) {
  const hq = fine(), hw = w / 2, len = z1 - z0;
  if (hq) { nx = Math.max(nx, 10, Math.min(16, Math.round(nx * 1.4))); nz = clamp(Math.round(len / 0.055), Math.max(4, nz), 40); }
  const falls = hq ? [[0.35, 0.026], [0.8, 0.34], [1, 0.7], [1, 1]] : [[0.55, 0.028 / drop], [1, 1]];    // [how far out, how far down]
  const xs = [], xd = [], zs = [], zd = [];
  const side = (arr, dn, edge, s) => { const f = falls.map(([o, k], i) => [edge + s * over * o, i === 0 ? (hq ? 0.012 : 0.028) : drop * k]); if (s < 0) f.reverse(); for (const [a, b] of f) { arr.push(a); dn.push(b); } };
  side(xs, xd, -hw, -1);
  for (let i = 0; i <= nx; i++) { xs.push(lerp(-hw + 0.025, hw - 0.025, i / nx)); xd.push(0); }
  side(xs, xd, hw, 1);
  if (end0) side(zs, zd, z0, -1);
  for (let j = 0; j <= nz; j++) { zs.push(lerp(z0 + (end0 ? 0.025 : 0), z1 - (end1 ? 0.025 : 0), j / nz)); zd.push(0); }
  if (end1) side(zs, zd, z1, 1);
  const NX = xs.length, NZ = zs.length;
  let hf = new Float32Array(NX * NZ);
  if (height) for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) hf[j * NX + i] = Math.max(0, height(clamp(xs[i], -hw, hw), clamp(zs[j], z0, z1)));
  for (let pass = 0; pass < (hq && blur ? blur + 1 : blur); pass++) {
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
  const rng = makeRng(seed), pos = new Float32Array(NX * NZ * 3), uvs = new Float32Array(NX * NZ * 2);
  const run = (p, dn) => { const o = [0]; for (let i = 1; i < p.length; i++) o.push(o[i - 1] + Math.abs(p[i] - p[i - 1]) + Math.abs(dn[i] - dn[i - 1])); return o; };
  const us = run(xs, xd), vs = run(zs, zd), amp = wrinkle * (hq ? 2.6 : 2);
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const k = j * NX + i, dr = Math.max(xd[i], zd[j]), hang = clamp01(dr / drop);
    let x = xs[i], z = zs[j], y = top + hf[k] * (hang > 0.5 ? 0.15 : dr > 0 ? 0.85 : 1) - dr;
    if (hq) {
      const onX = xd[i] >= zd[j], along = onX ? z : x;
      if (dr > 0) {
        // folds: deeper toward the hem, never through the mattress side
        const f = soft(vnoise(along * 7.5 + seed * 3.7, onX ? Math.sign(x) * 5 : 11, seed)) * 0.7 + vnoise(along * 19, seed, 4) * 0.3;
        const push = hang * hang * drop * 0.16 * f;
        if (xd[i] > 0) x += Math.sign(x) * push;
        if (zd[j] > 0) z += (z < 0 ? -1 : 1) * push;
        y += hang > 0.9 ? (vnoise(along * 3.1, 3, seed) - 0.5) * 0.034 + (f - 0.5) * 0.012 : 0;
      } else {
        const edge = clamp01((Math.min(hw - Math.abs(x), 0.2)) / 0.05);           // the tuck at the edge stays put
        const c = ridge(x * 3.2 + z * 1.6, z * 2.1 - x * 1.1, seed) * 1.5 + ridge(x * 6.5 - z * 2.4, z * 5.2, seed + 9) * 0.7;
        y += amp * edge * c * (1 + Math.min(1, hf[k] * 9));
      }
    } else if (dr > 0.1) y += (rng() - 0.5) * 0.02; else y += (rng() - 0.5) * 2 * wrinkle;
    pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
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
}

/** A hospital pillow, filling −0.5..0.5 on every axis: thin at the seams, corners like ears, a dent where a head has been. */
export function pillowGeometry() {
  const hq = fine(), n = hq ? 16 : 9, m = hq ? 11 : 6, pos = [], uv = [], idx = [];
  for (const s of [1, -1]) {
    const base = pos.length / 3;
    for (let j = 0; j <= m; j++) for (let i = 0; i <= n; i++) {
      const a = i / n * 2 - 1, b = j / m * 2 - 1;                     // −1..1 across the ticking
      const e = Math.sqrt(Math.max(0, (1 - a ** 4) * (1 - b ** 4)));
      const px = a * (0.5 - 0.035 * (1 - b * b)), pz = b * (0.5 - 0.05 * (1 - a * a));      // sides pulled in, corners left out
      let y = 0.5 * Math.pow(e, 0.8);
      if (s > 0) {
        y *= 1 - 0.40 * Math.exp(-(px * px * 2.4 + pz * pz * 3) / 0.10);
        y += 0.05 * e * (ridge(px * 4 + 2, pz * 6, 5) - 0.3) + 0.035 * e * ridge(px * 9, pz * 4 + 3, 8);
      }
      pos.push(px, s * y, pz); uv.push(px * 0.8, pz * 0.5);
      if (i < n && j < m) { const q = base + j * (n + 1) + i, r = q + 1, t = q + n + 1, u = t + 1; if (s > 0) idx.push(q, t, r, r, t, u); else idx.push(q, r, t, r, u, t); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Rows a hanging curtain needs (header tape, body, hem) and how its pleats differ from each other. */
export const clothRows = () => (fine() ? 9 : 4);
export const pleat = (i, f) => 0.62 + 0.75 * hash(i, 1, 2) + 0.25 * Math.sin(i * 0.9 + f * 5.5);
