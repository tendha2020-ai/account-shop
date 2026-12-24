// probes.js — the light that has already bounced once.
//
// Real lamps light a room twice: straight from the tube, and again off the floor and the walls. This file keeps a
// small map of the whole building (one texel per half metre, both floors in one 128 x 72 map) that holds, for
// every spot, the bounced light of its own room, a little of the next room's through whatever door stands open, and
// the direct light of any lamp that did not win one of the few real light sources (render.js's pool). Every lit
// surface, every person and the haze in the air read it, so:
//   * a dark room beside a lit one stays dark, and a door opening lets the light in;
//   * all 46 m of the hall show their pools of light, however few real lights a phone can afford;
//   * a tube that flickers at the far end flickers on the walls there too.
//
// The map is filled in from plain sums (no rays at run time) and only when a lamp, a door or the pool changed.
//
//   buildProbes({ rooms, openings, windows })   level.js, once
//   updateProbes(fixtures, force?)              render.js, every frame   → true when the map changed
//   probeAt(x, z, out)                          { r, g, b } irradiance there (eye adaptation)
//   setSky(k)                                   lightning through the windows, 0..1
//   PROBE_GLSL                                  dgProbeAt(xz) for the shaders

import { THREE, clamp } from './core.js';

const W = 128, H = 72, CELL = 0.5, RANGE = 3.0;
const N = W * H;
const UNIT = 4.8;                      // = render.js LIGHT_UNIT (candela of a panel of intensity 1)

// the picture holds two maps, one above the other: light on surfaces (alpha: the share that comes straight down from
// lamps with no real light of their own), and light in the air (every lamp's own pool included: the haze glows in it)
const data = new Uint8Array(N * 4 * 2);
export const probeTexture = new THREE.DataTexture(data, W, H * 2, THREE.RGBAFormat, THREE.UnsignedByteType);
probeTexture.minFilter = probeTexture.magFilter = THREE.LinearFilter;
probeTexture.wrapS = probeTexture.wrapT = THREE.ClampToEdgeWrapping;
probeTexture.generateMipmaps = false;
probeTexture.colorSpace = THREE.NoColorSpace;
probeTexture.name = 'light_probes';
probeTexture.needsUpdate = true;

const colOf = (x) => (x > 80 ? x - 99 : x + 1) / CELL;
const rowOf = (x, z) => (x > 80 ? z + 18 : z - 5) / CELL;
const cellOf = (x, z) => {
  const c = Math.floor(colOf(x)), r = Math.floor(rowOf(x, z));
  return c < 0 || r < 0 || c >= W || r >= H ? -1 : r * W + c;
};

export const PROBE_GLSL = /* glsl */`
#ifndef DG_PROBE
#define DG_PROBE
uniform sampler2D dgProbe[ 1 ];
vec2 dgProbeUv( vec2 p ) {
	return ( p.x > 80.0 ? vec2( p.x - 99.0, p.y + 18.0 ) : vec2( p.x + 1.0, p.y - 5.0 ) ) * vec2( ${(1 / (W * CELL)).toFixed(6)}, ${(1 / (H * CELL * 2)).toFixed(6)} );
}
vec4 dgProbeAt( vec2 p ) {
	vec4 t = texture2D( dgProbe[ 0 ], dgProbeUv( p ) );
	return vec4( t.rgb * t.rgb * ${RANGE.toFixed(1)}, t.a );
}
vec3 dgAirAt( vec2 p ) {
	vec3 t = texture2D( dgProbe[ 0 ], dgProbeUv( p ) + vec2( 0.0, 0.5 ) ).rgb;
	return t * t * ${RANGE.toFixed(1)};
}
#endif
`;

let rooms = null;                      // [{ id, x, z, x1, z1, cells: Int32Array, tint, small }]
let byId = null;
let openings = [];                     // [{ get(), src, cells, k }]
let sky = [];                          // [{ cells, k }]
const sources = new Map();             // fixture → { room, bounce: Float32Array, direct: Float32Array, v, d, r, g, b }
const own = new Float32Array(N * 3);   // light of the room's own lamps
const sum = new Float32Array(N * 3);
const air = new Float32Array(N * 3);   // light in the air
const dir = new Float32Array(N);       // how much of it (luminance) comes straight from above
let skyK = 0, skyShown = -1;
let ready = false;
let doorSum = NaN;

const TINT = { wall_ward: [1.0, 1.0, 0.88], wall_plain: [1.0, 0.99, 0.92], wall_tile: [0.98, 1.0, 1.03], wall_room9: [1.06, 0.95, 0.8], wall_dark: [1.0, 0.94, 0.84], wall_steel: [0.98, 1.0, 1.02] };

export function buildProbes({ rooms: rs, openings: ops, windows }) {
  byId = new Map();
  rooms = rs.map((r) => {
    const cells = [];
    // texel centres inside the room, and the half-texel rim just outside it, so filtering never pulls black in
    for (let z = Math.floor(r.z / CELL) * CELL + CELL / 2; z < r.z + r.d; z += CELL) {
      for (let x = Math.floor(r.x / CELL) * CELL + CELL / 2; x < r.x + r.w; x += CELL) {
        const i = cellOf(x, z);
        if (i >= 0) cells.push(i, x, z);
      }
    }
    const n = cells.length / 3, idx = new Int32Array(n), px = new Float32Array(n), pz = new Float32Array(n);
    for (let k = 0; k < n; k++) { idx[k] = cells[k * 3]; px[k] = cells[k * 3 + 1]; pz[k] = cells[k * 3 + 2]; }
    const area = 2 * r.w * r.d + 2 * 2.8 * (r.w + r.d);
    const o = { id: r.id, idx, px, pz, tint: TINT[r.wall] || [1, 1, 0.95], small: clamp(Math.pow(110 / area, 0.4), 0.75, 1.7), floorArea: r.w * r.d };
    byId.set(r.id, o);
    return o;
  });
  openings = [];
  for (const o of ops) {
    for (const [from, to, s] of [[o.a, o.b, o.nb], [o.b, o.a, -o.nb]]) {
      const A = byId.get(from), B = byId.get(to);
      if (!A || !B) continue;
      // three texels just inside the lit room are what the opening "shows"; it shines like a dim panel of that colour
      const src = [];
      for (const q of [0.2, 0.5, 0.8]) {
        const al = o.a0 + (o.a1 - o.a0) * q, pp = o.c - s * 0.75;
        const i = o.axis === 'x' ? cellOf(al, pp) : cellOf(pp, al);
        if (i >= 0) src.push(i);
      }
      const mid = (o.a0 + o.a1) / 2, half = (o.a1 - o.a0) / 2, area = (o.a1 - o.a0) * Math.min(o.top, 2.4);
      const idx = [], k = [];
      for (let j = 0; j < B.idx.length; j++) {
        const al = o.axis === 'x' ? B.px[j] : B.pz[j], pp = o.axis === 'x' ? B.pz[j] : B.px[j];
        const da = Math.max(0, Math.abs(al - mid) - half * 0.8), dp = Math.max(0.05, (pp - o.c) * s);
        const d2 = da * da + dp * dp;
        if (d2 > 64) continue;
        const w = Math.min(0.75, (0.42 * area * (dp + 0.25) / Math.sqrt(d2 + 0.06)) / (d2 + 1.1)) * (1 - d2 / 64);
        if (w > 0.004) { idx.push(B.idx[j]); k.push(w); }
      }
      openings.push({ get: o.amount, src: Int32Array.from(src), idx: Int32Array.from(idx), k: Float32Array.from(k) });
    }
  }
  sky = [];
  for (const w of windows || []) {
    const R = byId.get(w.room);
    if (!R) continue;
    const idx = [], k = [];
    for (let j = 0; j < R.idx.length; j++) {
      const dx = R.px[j] - w.x, dz = R.pz[j] - w.z, d2 = dx * dx + dz * dz;
      if (d2 > 36) continue;
      idx.push(R.idx[j]); k.push((w.size || 1.5) * (1 - d2 / 36) / (d2 + 1.4));
    }
    sky.push({ idx: Int32Array.from(idx), k: Float32Array.from(k) });
  }
  sources.clear();
  ready = true;
}

function sourceOf(f) {
  let s = sources.get(f);
  if (s && s.x === f.pos.x && s.z === f.pos.z && s.dist === f.distance) return s;
  const R = byId.get(f.room);
  if (!R) return null;
  const n = R.idx.length, bounce = new Float32Array(n), direct = new Float32Array(n), panel = f._kind === 'tube';
  const drop = Math.max(0.6, f.pos.y - 0.9), reach2 = f.distance * f.distance;
  for (let j = 0; j < n; j++) {
    const dx = R.px[j] - f.pos.x, dz = R.pz[j] - f.pos.z, d2 = dx * dx + dz * dz;
    bounce[j] = UNIT * (panel ? 0.034 : 0.036) * R.small * (0.1 + 0.9 / (1 + d2 / 6));
    const q = d2 / reach2, win = q < 1 ? (1 - q * q) * (1 - q * q) : 0, d3 = d2 + drop * drop;
    direct[j] = UNIT * win * (panel ? 0.95 * drop / Math.sqrt(d3) : 0.6) / d3;
  }
  s = { R, bounce, direct, v: -1, d: -1, r: 0, g: 0, b: 0, x: f.pos.x, z: f.pos.z, dist: f.distance, panel };
  sources.set(f, s);
  return s;
}

/** Lightning (0..1): the windows light their rooms from outside for as long as it is held up. */
export function setSky(k) { skyK = clamp(k, 0, 1); }

const near = (a, b) => Math.abs(a - b) <= 0.004 + 0.012 * Math.max(a, b);

export function updateProbes(fixtures, force = false) {
  if (!ready) return false;
  let dirty = force || Math.abs(skyK - skyShown) > 0.01;
  for (let i = 0; i < fixtures.length; i++) {
    const f = fixtures[i], s = sourceOf(f);
    if (!s) continue;
    const v = f.intensity * f.level, d = v * (1 - (f._pool ? f._hz : 0));
    if (near(v, s.v) && near(d, s.d) && f.color.r === s.r && f.color.g === s.g && f.color.b === s.b) continue;
    s.v = v; s.d = d; s.r = f.color.r; s.g = f.color.g; s.b = f.color.b;
    dirty = true;
  }
  let ds = 0;
  for (let i = 0; i < openings.length; i++) ds += openings[i].get() * (i + 1);
  if (Math.abs(ds - doorSum) > 0.02 || doorSum !== doorSum) { doorSum = ds; dirty = true; }
  if (!dirty) return false;
  skyShown = skyK;

  own.fill(0); dir.fill(0); air.fill(0);
  for (const s of sources.values()) {
    if (s.gone || !(s.v > 0.0005)) continue;
    const idx = s.R.idx, t = s.R.tint, br = s.r * s.v * t[0], bg = s.g * s.v * t[1], bb = s.b * s.v * t[2];
    const lum = 0.3 * s.r + 0.6 * s.g + 0.1 * s.b, dv = s.d;
    for (let j = 0; j < idx.length; j++) {
      const o = idx[j] * 3, b = s.bounce[j], d = s.direct[j] * dv;
      own[o] += br * b + s.r * d; own[o + 1] += bg * b + s.g * d; own[o + 2] += bb * b + s.b * d;
      if (s.panel) dir[idx[j]] += d * lum;
      const a = s.direct[j] * s.v * 0.4;
      air[o] += s.r * a; air[o + 1] += s.g * a; air[o + 2] += s.b * a;
    }
  }
  // the moon, or the storm: a thin blue light from every window
  const m = 0.016 + 1.5 * skyK;
  for (let i = 0; i < sky.length; i++) {
    const w = sky[i];
    for (let j = 0; j < w.idx.length; j++) { const o = w.idx[j] * 3, k = w.k[j] * m; own[o] += 0.5 * k; own[o + 1] += 0.72 * k; own[o + 2] += 1.15 * k; }
  }
  sum.set(own);
  for (let i = 0; i < openings.length; i++) {
    const q = openings[i], a = q.get(), n = q.src.length;
    if (!(a > 0.004) || !n) continue;
    let r = 0, g = 0, b = 0;
    for (let j = 0; j < n; j++) { const o = q.src[j] * 3; r += own[o]; g += own[o + 1]; b += own[o + 2]; }
    // under a lamp the map holds what falls on the floor there; what comes through a door is what that lights up
    r *= a * 0.6 / n; g *= a * 0.6 / n; b *= a * 0.6 / n;
    if (r + g + b < 0.0015) continue;
    for (let j = 0; j < q.idx.length; j++) { const o = q.idx[j] * 3, k = q.k[j]; sum[o] += r * k; sum[o + 1] += g * k; sum[o + 2] += b * k; }
  }
  for (let i = 0, o = 0; i < N; i++, o += 3) {
    const r = sum[o], g = sum[o + 1], b = sum[o + 2], p = i * 4;
    data[p] = Math.min(255, 255 * Math.sqrt(r / RANGE) + 0.5);
    data[p + 1] = Math.min(255, 255 * Math.sqrt(g / RANGE) + 0.5);
    data[p + 2] = Math.min(255, 255 * Math.sqrt(b / RANGE) + 0.5);
    const l = 0.3 * r + 0.6 * g + 0.1 * b;
    data[p + 3] = l > 1e-4 ? Math.min(255, 255 * dir[i] / l) : 0;
  }
  for (let i = 0, o = 0; i < N; i++, o += 3) {
    const p = (i + N) * 4;
    data[p] = Math.min(255, 255 * Math.sqrt((air[o] + sum[o] * 0.6) / RANGE) + 0.5);
    data[p + 1] = Math.min(255, 255 * Math.sqrt((air[o + 1] + sum[o + 1] * 0.6) / RANGE) + 0.5);
    data[p + 2] = Math.min(255, 255 * Math.sqrt((air[o + 2] + sum[o + 2] * 0.6) / RANGE) + 0.5);
  }
  probeTexture.needsUpdate = true;
  return true;
}

/** A lamp taken out of the building stops shining. */
export function forgetSource(f) { sources.delete(f); doorSum = NaN; }

export function probeAt(x, z, out) {
  const i = ready ? cellOf(x, z) : -1;
  if (i < 0) { out.r = out.g = out.b = 0; return out; }
  out.r = sum[i * 3]; out.g = sum[i * 3 + 1]; out.b = sum[i * 3 + 2];
  return out;
}
