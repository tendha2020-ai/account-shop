// emoteprops.js — what the emotes are done with: a watch, a plinth, a throne, a dancing drip stand, a trolley to surf on …
// All of it is built here from boxes, tubes and lathes, painted in its vertices. Three materials for everything (warmed up
// before the menu shows): `solid`, `shiny`, and `fx` (soft unlit pictures). No lights, no shadows of its own.
//
//   takeProps(id) → kit | null   a set from the pool (or a new one): kit.group goes into the character's group
//   kit.step(b, s)               put everything where beat b wants it; s = { ch, dt, age, k }  (emotemoves.js J holds the joints)
//   kit.puff(at)                 dust, when it goes;  freeProps(kit) puts it back
// Most of it is a pure function of the beat; only ribbons and hanging things remember a quarter of a second.

import { THREE, G } from './core.js';
import { J, ss, win, mix, c01, CHAIR, chairAt, dripAt, CART, cartAt, PLINTH, BELL, AIR, crutchAt } from './emotemoves.js';

const PI = Math.PI, TAU = PI * 2, sin = Math.sin, cos = Math.cos;
const hash = (n) => { const s = sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

/* ================================================================================================== materials */

let M = null;
function mats() {
  if (M) return M;
  const low = (G.assets && G.assets.tier === 'low') || (G.render?.getQuality?.() || G.settings?.quality) === 'low';
  const o = { color: 0xffffff, vertexColors: true };
  const solid = low ? new THREE.MeshLambertMaterial(o) : new THREE.MeshStandardMaterial({ ...o, roughness: 0.82, metalness: 0 });
  const shiny = low ? solid : new THREE.MeshStandardMaterial({ ...o, roughness: 0.30, metalness: 0.35 });
  const fx = new THREE.MeshBasicMaterial({ vertexColors: true, map: fxAtlas(), transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false });
  solid.name = 'emote_solid'; shiny.name = 'emote_shiny'; fx.name = 'emote_fx';
  return (M = { solid, shiny, fx });
}
/** Four soft white pictures in one 128 px square: a dot, a star, a ring, a streak. */
function fxAtlas() {
  const S = 128, H = 64, d = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = ((x % H) + 0.5) / H * 2 - 1, v = ((y % H) + 0.5) / H * 2 - 1, r = Math.hypot(u, v), n = (x >= H ? 1 : 0) + (y >= H ? 2 : 0);
    let a = 0;
    if (n === 0) a = Math.max(0, 1 - r) ** 1.4;
    else if (n === 1) a = Math.min(1, Math.max(0, 1 - r) ** 3 * 1.5 + Math.max(0, 1 - Math.abs(u) * 14 - Math.abs(v)) + Math.max(0, 1 - Math.abs(v) * 14 - Math.abs(u)));
    else if (n === 2) a = Math.max(0, 1 - Math.abs(r - 0.80) / 0.14) ** 1.2;
    else a = Math.max(0, 1 - v * v) * Math.max(0, 1 - u * u) ** 0.6;
    const o = (y * S + x) * 4; d[o] = d[o + 1] = d[o + 2] = 255; d[o + 3] = Math.round(255 * Math.min(1, a));
  }
  const t = new THREE.DataTexture(d, S, S); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; t.name = 'emote_fx';
  return t;
}
/** One of each, as they will be drawn, for render.warmup(). */
export function warmProps(set) {
  const m = mats(), g = new THREE.BufferGeometry(), z = (n, k) => new THREE.BufferAttribute(new Float32Array(n * k), k);
  g.setAttribute('position', z(3, 3)); g.setAttribute('normal', z(3, 3)); g.setAttribute('color', z(3, 3));
  for (const k of new Set([m.solid, m.shiny])) { const q = new THREE.Mesh(g, k); q.frustumCulled = false; q.receiveShadow = true; set.add(q); }
  const f = new THREE.BufferGeometry(); f.setAttribute('position', z(3, 3)); f.setAttribute('color', z(3, 4)); f.setAttribute('uv', z(3, 2));
  const q = new THREE.Mesh(f, m.fx); q.frustumCulled = false; set.add(q);
}

/* ============================================================================================ painted shapes */

const _c = new THREE.Color(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _u = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), _q2 = new THREE.Quaternion();
const part = (g, c, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => { g.applyMatrix4(_m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz))); g.userData.c = c; return g; };
const box = (c, w, h, d, x, y, z, rx, ry, rz) => part(new THREE.BoxGeometry(w, h, d), c, x, y, z, rx, ry, rz);
const ball = (c, r, x, y, z, sx, sy, sz, a = 10, b = 7) => part(new THREE.SphereGeometry(r, a, b), c, x, y, z, 0, 0, 0, sx, sy, sz);
const tor = (c, R, r, x, y, z, rx, ry, rz, a = 6, b = 20, arc = TAU) => part(new THREE.TorusGeometry(R, r, a, b, arc), c, x, y, z, rx, ry, rz);
/** A turned shape. The outside has to be out, whichever way round the profile was written down. */
const turn = (c, pts, seg = 16, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => part(new THREE.LatheGeometry((pts.reduce((v, p, i) => (i ? v + (p[0] * p[0] + p[0] * pts[i - 1][0] + pts[i - 1][0] ** 2) * (p[1] - pts[i - 1][1]) : 0), 0) < 0 ? [...pts].reverse() : pts).map((p) => new THREE.Vector2(p[0], p[1])), seg), c, x, y, z, rx, ry, rz, sx, sy, sz);
/** A round bar from a to b. */
function rod(c, a, b, r, seg = 7, r2 = r) {
  _u.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]); const l = _u.length();
  const g = new THREE.CylinderGeometry(r2, r, l, seg, 1);
  g.applyMatrix4(_m.compose(_p.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), _q.setFromUnitVectors(UP, _u.normalize()), _s.set(1, 1, 1))); g.userData.c = c;
  return g;
}
const bars = (c, r, ...pts) => { const o = []; for (let i = 0; i < pts.length - 1; i++) o.push(rod(c, pts[i], pts[i + 1], r, 6)); return o; };
/** Everything into one geometry; undersides and hollows a little darker, so that it sits in the room without a shadow map. */
function bake(list) {
  list = list.flat(9);
  let n = 0, m = 0;
  for (const g of list) { n += g.attributes.position.count; m += g.index.count; }
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), idx = n > 65535 ? new Uint32Array(m) : new Uint16Array(m);
  let o = 0, k = 0;
  for (const g of list) {
    const P = g.attributes.position, N = g.attributes.normal; _c.setHex(g.userData.c);
    for (let i = 0; i < P.count; i++) {
      const a = (o + i) * 3, ny = N.getY(i), w = (0.80 + 0.20 * (0.5 + 0.5 * ny)) * (g.userData.k ? g.userData.k[i] : 0.94 + 0.10 * hash(o * 0.37 + i * 1.7));
      pos[a] = P.getX(i); pos[a + 1] = P.getY(i); pos[a + 2] = P.getZ(i); nor[a] = N.getX(i); nor[a + 1] = ny; nor[a + 2] = N.getZ(i);
      col[a] = _c.r * w; col[a + 1] = _c.g * w; col[a + 2] = _c.b * w;
    }
    for (let i = 0; i < g.index.count; i++) idx[k++] = g.index.getX(i) + o;
    o += P.count; g.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

/* ====================================================================== meshes that are written every frame */

const rgb = (hex) => { _c.setHex(hex); return [_c.r, _c.g, _c.b]; };
/** Lit quads: cloth, chains, paper, chips. */
class Soft {
  constructor(max) {
    const g = this.g = new THREE.BufferGeometry(), idx = new Uint16Array(max * 6);
    this.p = new Float32Array(max * 12); this.nn = new Float32Array(max * 12); this.c = new Float32Array(max * 12); this.max = max; this.n = 0;
    for (let i = 0; i < max; i++) { const o = i * 4; idx.set([o, o + 1, o + 2, o, o + 2, o + 3], i * 6); }
    for (const [n, a] of [['position', this.p], ['normal', this.nn], ['color', this.c]]) { const b = new THREE.BufferAttribute(a, 3); b.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, b); }
    g.setIndex(new THREE.BufferAttribute(idx, 1));
  }
  /** a b c d go round; the side they go round anti-clockwise is the front. Both sides are drawn when two is set. */
  quad(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, c, two = true, l = 1) {
    if (this.n >= this.max) return;
    const p = this.p, o = this.n * 12;
    const ux = cx - ax, uy = cy - ay, uz = cz - az, vx = dx - bx, vy = dy - by, vz = dz - bz;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const k = 1 / (Math.hypot(nx, ny, nz) || 1); nx *= k; ny *= k; nz *= k; if (this.thin && ny < 0) { nx = -nx; ny = -ny; nz = -nz; }      // paper and linen: the light comes through
    p[o] = ax; p[o + 1] = ay; p[o + 2] = az; p[o + 3] = bx; p[o + 4] = by; p[o + 5] = bz; p[o + 6] = cx; p[o + 7] = cy; p[o + 8] = cz; p[o + 9] = dx; p[o + 10] = dy; p[o + 11] = dz;
    for (let i = 0; i < 12; i += 3) { this.nn[o + i] = nx; this.nn[o + i + 1] = ny; this.nn[o + i + 2] = nz; this.c[o + i] = c[0] * l; this.c[o + i + 1] = c[1] * l; this.c[o + i + 2] = c[2] * l; }
    this.n++;
    if (two) this.quad(ax, ay, az, dx, dy, dz, cx, cy, cz, bx, by, bz, c, false, l);
  }
  /** A thin three-sided tube through n points of a flat array; every other link of it darker by `alt`. */
  tube(P, n, r, c, alt = 1) {
    let sx = 1, sy = 0, sz = 0;
    for (let i = 0; i < n - 1; i++) {
      const a = i * 3, dx = P[a + 3] - P[a], dy = P[a + 4] - P[a + 1], dz = P[a + 5] - P[a + 2], l = Math.hypot(dx, dy, dz) || 1e-6;
      if (Math.abs(dy) / l > 0.9) { sx = 1; sy = 0; sz = 0; } else { sx = -dz / l; sy = 0; sz = dx / l; const h = Math.hypot(sx, sz) || 1; sx /= h; sz /= h; }
      const tx = (dy * sz - dz * sy) / l, ty = (dz * sx - dx * sz) / l, tz = (dx * sy - dy * sx) / l;
      for (let j = 0; j < 3; j++) {
        const u = j * TAU / 3, v = (j + 1) * TAU / 3, c0 = cos(u) * r, s0 = sin(u) * r, c1 = cos(v) * r, s1 = sin(v) * r;
        const ox = sx * c0 + tx * s0, oy = sy * c0 + ty * s0, oz = sz * c0 + tz * s0, qx = sx * c1 + tx * s1, qy = sy * c1 + ty * s1, qz = sz * c1 + tz * s1;
        this.quad(P[a] + ox, P[a + 1] + oy, P[a + 2] + oz, P[a] + qx, P[a + 1] + qy, P[a + 2] + qz, P[a + 3] + qx, P[a + 4] + qy, P[a + 5] + qz, P[a + 3] + ox, P[a + 4] + oy, P[a + 5] + oz, c, false, i % 2 ? alt : 1);
      }
    }
  }
  /** A sheet of nx × ny quads from a flat array of points, both sides, smooth. Linen: a little of the light from above comes through on either side. */
  sheet(P, nx, ny, c, stripe = null) {
    const w = nx + 1, N = SN, p = this.p, q = this.nn, C = this.c;
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
      const l = (j * w + Math.max(0, i - 1)) * 3, r = (j * w + Math.min(nx, i + 1)) * 3, u = (Math.max(0, j - 1) * w + i) * 3, d = (Math.min(ny, j + 1) * w + i) * 3, o = (j * w + i) * 3;
      const ax = P[r] - P[l], ay = P[r + 1] - P[l + 1], az = P[r + 2] - P[l + 2], bx = P[d] - P[u], by = P[d + 1] - P[u + 1], bz = P[d + 2] - P[u + 2];
      const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, k = 1 / (Math.hypot(x, y, z) || 1); N[o] = x * k; N[o + 1] = y * k; N[o + 2] = z * k;
    }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const a = (j * w + i) * 3, d = a + w * 3, co = stripe && stripe(i, j) ? stripe.c : c;
      for (let side = 0; side < 2; side++) {
        if (this.n >= this.max) return;
        const o = this.n++ * 12, s = side ? -1 : 1; QI[0] = a; QI[1] = side ? d : a + 3; QI[2] = d + 3; QI[3] = side ? a + 3 : d;
        for (let e = 0; e < 4; e++) { const f = QI[e], g = o + e * 3; for (let m = 0; m < 3; m++) { p[g + m] = P[f + m]; q[g + m] = N[f + m] * s * 0.75 + (m === 1 ? 0.55 : 0); C[g + m] = co[m]; } }
      }
    }
  }
  begin() { this.n = 0; }
  end() {
    const g = this.g; g.setDrawRange(0, this.n * 6);
    for (const n of ['position', 'normal', 'color']) { const a = g.attributes[n]; a.clearUpdateRanges(); a.addUpdateRange(0, this.n * 12); a.needsUpdate = true; }
  }
}
/** Unlit soft pictures, at most 24: dust, glints, rings, ribbons. */
class Fx {
  constructor(max = 24) {
    const g = this.g = new THREE.BufferGeometry(), idx = new Uint16Array(max * 6);
    this.p = new Float32Array(max * 12); this.c = new Float32Array(max * 16); this.u = new Float32Array(max * 8); this.max = max; this.n = 0;
    for (let i = 0; i < max; i++) { const o = i * 4; idx.set([o, o + 1, o + 2, o, o + 2, o + 3], i * 6); }
    for (const [n, a, k] of [['position', this.p, 3], ['color', this.c, 4], ['uv', this.u, 2]]) { const b = new THREE.BufferAttribute(a, k); b.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, b); }
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.rx = 1; this.rz = 0; this.ux = 0; this.uy = 1; this.uz = 0;
  }
  /** Which way the watcher looks, in the group's own space. */
  face(group) {
    const cam = G.camera; if (!cam) return;
    const e = cam.matrixWorld.elements, g = group.matrixWorld.elements, d = (x, y, z, i) => (x * g[i] + y * g[i + 1] + z * g[i + 2]);
    this.r = [d(e[0], e[1], e[2], 0), d(e[0], e[1], e[2], 4), d(e[0], e[1], e[2], 8)]; this.t = [d(e[4], e[5], e[6], 0), d(e[4], e[5], e[6], 4), d(e[4], e[5], e[6], 8)];
  }
  raw(P, c, a0, a1, kind) {
    if (this.n >= this.max || (a0 <= 0.004 && a1 <= 0.004)) return;
    const o = this.n * 12, r = kind === 4, u = r ? 0.24 : kind & 1 ? 0.5 : 0, v = r ? 0 : kind & 2 ? 0.5 : 0, e = 0.012;
    for (let i = 0; i < 12; i++) this.p[o + i] = P[i];
    const u1 = r ? 0.26 : u + 0.5 - e, u0 = r ? u : u + e, v0 = r ? 0.10 : v + e, v1 = r ? 0.40 : v + 0.5 - e, U = this.u, q = this.n * 8;
    U[q] = u0; U[q + 1] = v0; U[q + 2] = u1; U[q + 3] = v0; U[q + 4] = u1; U[q + 5] = v1; U[q + 6] = u0; U[q + 7] = v1;
    for (let i = 0; i < 4; i++) { const q2 = this.n * 16 + i * 4; this.c[q2] = c[0]; this.c[q2 + 1] = c[1]; this.c[q2 + 2] = c[2]; this.c[q2 + 3] = i === 0 || i === 3 ? a0 : a1; }
    this.n++;
  }
  /** kind: 0 dot, 1 star, 2 ring, 3 streak; turned to the watcher. */
  spot(x, y, z, r, c, a, kind = 0, rot = 0) {
    const R = this.r || [1, 0, 0], T = this.t || [0, 1, 0], co = cos(rot) * r, si = sin(rot) * r, P = SP;
    for (let i = 0; i < 4; i++) { const u = i === 0 || i === 3 ? -1 : 1, v = i < 2 ? -1 : 1, p = u * co - v * si, q = u * si + v * co; P[i * 3] = x + R[0] * p + T[0] * q; P[i * 3 + 1] = y + R[1] * p + T[1] * q; P[i * 3 + 2] = z + R[2] * p + T[2] * q; }
    this.raw(P, c, a, a, kind);
  }
  /** Flat on the floor. */
  flat(x, y, z, rx, rz, c, a0, a1, kind = 2) { const P = SP; P[0] = x - rx; P[2] = z - rz; P[3] = x + rx; P[5] = z - rz; P[6] = x + rx; P[8] = z + rz; P[9] = x - rx; P[11] = z + rz; P[1] = P[4] = P[7] = P[10] = y; this.raw(P, c, a0, a1, kind); }
  begin() { this.n = 0; }
  end() { const g = this.g; g.setDrawRange(0, this.n * 6); for (const n of ['position', 'color', 'uv']) { const a = g.attributes[n]; a.clearUpdateRanges(); a.addUpdateRange(0, this.n * 4 * a.itemSize); a.needsUpdate = true; } }
}
const SN = new Float32Array(100 * 3), QI = [0, 0, 0, 0], SP = new Float32Array(12), BUF = new Float32Array(64 * 3), v3 = [0, 0, 0];

/* =================================================================================================== the kits */

const DUST = rgb(0xbfb6a4), CREAM = rgb(0xf1e8d2), MINT = rgb(0x8fe3c0), BRASS = 0xb8892f, BRASSC = rgb(0xc79a3e), GLINT = [1.0, 0.92, 0.70];
const STEEL = 0x9aa3a8, CHROME = 0xb9c0c4, DARK = 0x1b1d20, RUBBER = 0x16181a;
const rot = (q, x, y, z) => { const qx = q[0], qy = q[1], qz = q[2], qw = q[3], tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x); v3[0] = x + qw * tx + qy * tz - qz * ty; v3[1] = y + qw * ty + qz * tx - qx * tz; v3[2] = z + qw * tz + qx * ty - qy * tx; return v3; };
const on = (o, x, y, z) => { rot(o.q, x, y, z); v3[0] += o.p[0]; v3[1] += o.p[1]; v3[2] += o.p[2]; return v3; };
const put = (mesh, o, x = 0, y = 0, z = 0) => { on(o, x, y, z); mesh.position.set(v3[0], v3[1], v3[2]); mesh.quaternion.set(o.q[0], o.q[1], o.q[2], o.q[3]); };
/** A hanging line from a to b, `slack` metres longer than straight. */
function hang(ax, ay, az, bx, by, bz, slack, n) {
  const sag = Math.sqrt(Math.max(0, slack)) * 0.55;
  for (let i = 0; i < n; i++) { const u = i / (n - 1); BUF[i * 3] = mix(ax, bx, u); BUF[i * 3 + 1] = mix(ay, by, u) - sag * 4 * u * (1 - u) * 0.5; BUF[i * 3 + 2] = mix(az, bz, u) ; }
  return BUF;
}
/** Dust from a beat: n soft spots going out along the floor. */
function dust(fx, b, at, spb, x, y, z, n = 6, r = 0.35, c = DUST, seed = 1, a = 0.5) {
  const t = (b - at) * spb; if (t < 0 || t > 0.9) return;
  const u = t / 0.9, o = 1 - (1 - u) ** 3;
  for (let i = 0; i < n; i++) { const g = (i + hash(seed + i) * 0.7) / n * TAU, d = r * (0.6 + 0.6 * hash(seed + i * 3)) * o; fx.spot(x + cos(g) * d, y + 0.03 + 0.13 * o * hash(seed + i * 7), z + sin(g) * d * 0.8, 0.05 + 0.11 * o, c, a * (1 - u) ** 1.6, 0, i); }
}
const spark = (fx, b, at, spb, x, y, z, r = 0.09, c = GLINT, len = 0.26) => { const t = (b - at) * spb; if (t < 0 || t > len) return; const u = t / len, a = (1 - u) ** 1.3; fx.spot(x, y, z, r * (0.45 + 0.9 * u), c, a, 1, u * 0.9); fx.spot(x, y, z, r * 0.5, c, a * 0.7, 0); };

const KITS = {
  /* ------------------------------------------------------------------------------------------- the pocket watch */
  watch: {
    build(k) {
      const R = 0.034;
      k.watch = k.mesh([turn(BRASS, [[0, -0.006], [R * 0.7, -0.0065], [R, -0.003], [R, 0.003], [R * 0.93, 0.0045], [R * 0.88, 0.0030], [0, 0.0032]], 22, 0, 0, 0, PI / 2), turn(0xe9e0c6, [[0.029, 0.0036], [0, 0.0042]], 20, 0, 0, 0, PI / 2),
        box(0x17130c, 0.0022, 0.019, 0.001, 0, 0.009, 0.0052), box(0x17130c, 0.0026, 0.013, 0.001, 0.0055, 0.003, 0.0052, 0, 0, -1.1), ...[0, 1, 2, 3].map((i) => box(0x2a2115, 0.0022, 0.005, 0.0008, sin(i * PI / 2) * 0.024, cos(i * PI / 2) * 0.024, 0.0050, 0, 0, -i * PI / 2)),
        rod(BRASS, [0, R, 0], [0, R + 0.009, 0], 0.005), tor(BRASS, 0.0075, 0.0018, 0, R + 0.015, 0, 0, 0, 0, 5, 12)], true);
      k.lid = k.mesh([turn(BRASS, [[0, 0.006], [R * 0.6, 0.0052], [R * 0.95, 0.0025], [R, 0], [R * 0.95, 0.0008], [0, 0.0040]], 22, 0, R, 0, PI / 2)], true);      // hinged at the bottom, away from the fingers
      k.soft(140); k.fx(6);
    },
    step(k, b, s) {
      const H = J.hR, u = J.k, W = k.watch, L = 0.27, spb = s.spb;
      const [px, py, pz] = on(J.chest, 0.060 * u, -0.125 * u, -0.080 * u);      // where the chain goes into the waistcoat
      on(H, -0.012, 0.004, -0.004); const hx = v3[0], hy = v3[1], hz = v3[2];
      let x = hx, y = hy, z = hz, tail = 0, open = 0, held = 1;
      const q = W.quaternion.set(H.q[0], H.q[1], H.q[2], H.q[3]);
      const drop = ss(2.72, 3.0, b) * (1 - ss(6.95, 7.35, b));
      if (drop > 0 && b < 7.55) {                                                  // on its chain: four wheels beside him, square to whoever watches
        const a = b < 3 ? 0 : b < 7 ? (b - 3) * TAU + 0.35 * sin((b - 3) * TAU) : 0, l = L * drop;
        x = hx + sin(a) * l; y = hy - cos(a) * l; z = hz - 0.05 * drop; held = 0;
        q.setFromEuler(_e.set(0.15, 0.7 * sin(b * 5), a, 'ZYX'));
      } else if (b >= 7.55 && b < 9.04) {                                          // up, over the shoulder, and down behind his back
        const t = (b - 7.55) / 1.49, x0 = 0.37 * u / 1.848, y0 = 1.62, z0 = -0.27, x1 = 0.10, y1 = 1.02, z1 = 0.245;
        x = mix(x0, x1, ss(0.45, 1.05, t)); y = mix(y0, y1, t) + 3.15 * t * (1 - t); z = mix(z0, z1, ss(0, 0.8, t));
        if (t < 0.12) { const w = 1 - t / 0.12; x = mix(x, hx, w * w); y = mix(y, hy, w * w); z = mix(z, hz, w * w); } else if (t > 0.86) { const w = (t - 0.86) / 0.14; x = mix(x, hx, w); y = mix(y, hy, w); z = mix(z, hz, w); }
        q.setFromEuler(_e.set(t * 21, 0.4, t * 5, 'XYZ')); held = 0; tail = 1;
      } else if (b >= 10.6 && b < 16.2) {                                         // by its ring from thumb and forefinger, clear of the hand: its face to his, then to yours
        open = ss(11.2, 11.42, b) * (1 - ss(15.02, 15.10, b));
        const w = win(10.6, 10.95, 15.3, 16.0, b), you = ss(13.02, 13.34, b), sw = b > 13.34 ? 0.16 * Math.exp(-(b - 13.34) * 3) * sin((b - 13.34) * 11) : b > 11.42 ? 0.12 * Math.exp(-(b - 11.42) * 3) * sin((b - 11.42) * 11) : 0;
        _q.setFromEuler(_e.set(mix(-0.42, -0.10, you) + sw, PI * you, 0, 'YXZ')); _p.set(0, -0.052, 0).applyQuaternion(_q);
        on(H, -0.050, -0.020, -0.024); x = mix(hx, v3[0] + _p.x, w); y = mix(hy, v3[1] + _p.y, w); z = mix(hz, v3[2] + _p.z, w); q.slerp(_q, w);
      }
      W.position.set(x, y, z); W.visible = b > 1.45 && b < 16.72;
      k.lid.visible = W.visible; k.lid.quaternion.copy(q).multiply(_q.setFromAxisAngle(_p.set(1, 0, 0), open * 2.0));
      k.lid.position.set(0, 0, 0.004).applyQuaternion(q); _p.set(0, -0.034, 0).applyQuaternion(q); k.lid.position.add(_p).add(W.position);
      _p.set(0, 0.050, 0).applyQuaternion(q); const bx = x + _p.x, by = y + _p.y, bz = z + _p.z;
      const S = k.S; S.begin();
      if (!W.visible) { on(J.chest, -0.02 * u, -0.085 * u, -0.088 * u); S.tube(hang(px, py, pz, v3[0], v3[1], v3[2], 0.02, 9), 9, 0.0026, BRASSC, 0.55); }
      else if (b < 2.72 || (b >= 10.4)) { const d = Math.hypot(bx - px, by - py, bz - pz), sl = b < 2.72 ? 0.004 : Math.max(0.004, 0.42 - d); S.tube(hang(px, py, pz, bx, by, bz, sl, 18), 18, 0.0026, BRASSC, 0.55); }
      else if (!held && !tail) S.tube(hang(hx, hy, hz, bx, by, bz, 0.0005, 14), 14, 0.0028, BRASSC, 0.55);
      else if (tail) { for (let i = 0; i < 12; i++) { const f = i / 11; BUF[i * 3] = bx + 0.03 * sin(b * 30 + f * 9) * f; BUF[i * 3 + 1] = by - 0.20 * f * cos(b * 13 + f * 2.5); BUF[i * 3 + 2] = bz + 0.10 * f * sin(b * 13 + f * 2.5); } S.tube(BUF, 12, 0.0028, BRASSC, 0.55); }
      S.end();
      const F = k.F; F.begin();
      if (!held && b < 7) { const a = ((b - 3) % 1 + 1) % 1; if (Math.abs(a - 0.62) < 0.10) F.spot(x, y, z, 0.05, GLINT, 0.8 * (1 - Math.abs(a - 0.62) / 0.10), 1, a * 9); }
      spark(F, b, 7.95, spb, x, y, z, 0.07); spark(F, b, 15.08, spb, x, y, z - 0.05, 0.13, GLINT, 0.34);
      F.end();
    },
  },

  /* -------------------------------------------------------------------------------- the plinth, and the pigeon */
  statue: {
    build(k) {
      const h = PLINTH.h, s = PLINTH.s, c = 0x9d978a, d = 0x8b8579;
      k.base = k.mesh([box(d, s, 0.05, s, 0, 0.025, 0), box(c, s * 0.93, h - 0.09, s * 0.93, 0, h / 2, 0), box(d, s * 0.965, 0.018, s * 0.965, 0, 0.058, 0), box(c, s, 0.042, s, 0, h - 0.021, 0), box(BRASS, 0.20, 0.052, 0.006, 0, h * 0.49, -s * 0.465 - 0.003), ...[-0.055, -0.02, 0.018, 0.05].map((x, i) => box(0x4a3512, 0.022 - i * 0.002, 0.005, 0.002, x, h * 0.49 + (i % 2 ? 0.006 : -0.004), -s * 0.465 - 0.007))]);
      k.base.position.z = PLINTH.z; k.soft(130); k.fx(24);
    },
    step(k, b, s) {
      const S = k.S, F = k.F, spb = s.spb; S.begin(); F.begin();
      // folded from a discharge letter
      if (b > 7.05 && b < 14.6) {
        const top = 0.200, H = J.head; on(H, 0, top, -0.01); const hx = v3[0], hy = v3[1], hz = v3[2];
        let x = hx, y = hy, z = hz, yaw = 0.5, flap = 0, nod = 0, step = 0;
        if (b < 8) { const u = ss(7.05, 8.0, b), w = 1 - u; x = hx + 0.95 * w; y = hy + 0.08 * w + 0.05 * sin(u * PI); z = hz - 0.75 * w; yaw = 0.9; flap = Math.min(1, w * 3); }
        else if (b < 13.55) { const w = win(8.9, 9.1, 10.6, 10.9, b), u = (b - 9) * 2; x = hx + 0.035 * w * sin((b - 9) * PI); yaw = 0.5 + 1.9 * w * cos((b - 9) * PI) + (b > 11 ? -0.9 * ss(11, 11.3, b) : 0); step = w * Math.abs(sin(u * PI)); nod = w * Math.abs(sin(u * PI)) + win(11.6, 11.8, 12.4, 12.6, b) + win(12.9, 13.05, 13.6, 13.7, b) * 1.4; }
        else { const u = c01((b - 13.55) / 1.0); x = hx - 1.0 * u; y = hy + 0.10 * sin(u * PI * 0.55) - 0.1 * u; z = hz - 0.55 * u; yaw = -0.9 + 2 * u; flap = 1; }
        const c = cos(yaw), n = sin(yaw), P = (a, h, f) => [x + a * c - f * n, y + 0.010 + h + 0.006 * step, z - a * n - f * c], w = flap ? sin(b * spb * 55) * 0.075 * flap : -0.012, W0 = flap ? 0.095 : 0.030, wp = rgb(0xe8e4d6), wd = rgb(0xc9c4b2);
        const T = (a, d, e, col) => S.quad(...a, ...d, ...e, ...e, col);
        const tail = P(0, 0.022, -0.085), back = P(0, 0.042, -0.01), chest = P(0, 0.006, 0.045), bl = P(-0.020, 0.012, -0.005), br = P(0.020, 0.012, -0.005), nk = P(0, 0.078 - 0.026 * nod, 0.055 + 0.014 * nod), bk = P(0, 0.066 - 0.040 * nod, 0.088 + 0.010 * nod);
        T(tail, bl, back, wp); T(tail, br, back, wd); T(bl, chest, back, wp); T(br, chest, back, wd); T(tail, bl, br, wd); T(bl, br, chest, wd);
        T(back, chest, nk, wp); T(nk, bk, P(0.004, 0.066 - 0.02 * nod, 0.052), wd);
        T(back, P(-W0, 0.036 + w, -0.030), P(-W0 * 0.55, 0.030 + w * 0.6, 0.026), wp); T(back, P(W0, 0.036 + w, -0.030), P(W0 * 0.55, 0.030 + w * 0.6, 0.026), wp);
      }
      // it cracks: dark lines run over the front of him
      const cr = b > 13 && b < 14.05 ? c01((b - 13) / 0.85) : 0;
      if (cr > 0) for (let i = 0; i < 9; i++) {
        if (hash(i + 3) > cr * 1.25) continue;
        const o = i < 6 ? J.chest : J.hips, x0 = (hash(i * 5) - 0.5) * 0.20, y0 = (hash(i * 7) - 0.35) * 0.30, a = hash(i * 11) * PI, l = 0.05 + 0.08 * hash(i * 13), P = SP, w = 0.004;
        for (let j = 0; j < 4; j++) { const e = j === 0 || j === 3 ? -1 : 1, d = j < 2 ? -1 : 1; on(o, x0 + cos(a) * l * e - sin(a) * w * d, y0 + sin(a) * l * e + cos(a) * w * d, -0.150); P[j * 3] = v3[0]; P[j * 3 + 1] = v3[1]; P[j * 3 + 2] = v3[2]; }
        F.raw(P, [0.02, 0.02, 0.02], 0.9, 0.9, 3);
      }
      const t = (b - 14.05) * spb;
      if (t > 0 && t < 1.15) for (let i = 0; i < 16; i++) {                       // sixteen chips
        const a = hash(i) * TAU, v = 0.7 + 1.0 * hash(i + 20), y0 = 0.45 + 1.35 * hash(i + 40), vy = 0.9 + 1.4 * hash(i + 60), r = 0.014 + 0.022 * hash(i + 80), c = rgb(i % 3 ? 0xcfc9bb : 0xb5afa2);
        const d = Math.min(0.72, 0.14 + v * t), x = cos(a) * d; let y = y0 + vy * t - 4.9 * t * t; const z = PLINTH.z + sin(a) * d * 0.75, down = y < r; if (down) y = r * 0.6; const g = (1 - ss(0.9, 1.15, t)) * r, sp = down ? i : t * (6 + i), c1 = cos(sp), s1 = sin(sp);
        S.quad(x - g * c1, y - g * s1, z - g, x + g * c1, y + g * s1, z - g, x + g * 0.7, y + g, z + g, x - g * 0.8, y + g * 0.8, z + g * 0.6, c); S.quad(x - g, y, z - g * c1, x + g, y, z + g * c1, x + g * s1, y + g * 1.1, z + g * 0.5, x - g * s1, y + g, z - g * 0.4, c);
      }
      S.end();
      dust(F, b, 14.05, spb, 0, PLINTH.h, PLINTH.z, 8, 0.45, DUST, 3, 0.7); dust(F, b, 14.05, spb, 0, 1.15, PLINTH.z, 7, 0.40, DUST, 9, 0.6);
      dust(F, b, 5.96, spb, 0, PLINTH.h, PLINTH.z, 4, 0.25, DUST, 5, 0.35); dust(F, b, 15.2, spb, -0.24, 1.55, PLINTH.z - 0.08, 3, 0.12, DUST, 7, 0.4); dust(F, b, 15.64, spb, -0.24, 1.55, PLINTH.z - 0.08, 3, 0.12, DUST, 8, 0.4);
      F.end();
    },
  },

  /* ------------------------------------------------------------------------------------------------ the throne */
  throne: {
    build(k) {
      const c = CHROME, v = 0x4e1822, vd = 0x3a1119, g = [];
      for (const s of [-1, 1]) {
        const x = s * 0.255;
        g.push(...bars(c, 0.012, [x, 0.12, -0.24], [x, 0.50, -0.24], [x, 0.695, -0.20], [x, 0.695, 0.16]), ...bars(c, 0.012, [x, 0.22, 0.20], [x, 1.00, 0.23]), ...bars(c, 0.010, [x, 0.30, -0.24], [x, 0.30, 0.20]), ...bars(c, 0.010, [x, 0.47, -0.24], [x, 0.47, 0.21]));
        g.push(rod(c, [x, 1.00, 0.23], [x, 1.00, 0.36], 0.012), rod(RUBBER, [x, 1.00, 0.29], [x, 1.00, 0.385], 0.018), box(v, 0.062, 0.034, 0.30, x, 0.715, -0.02), box(vd, 0.016, 0.20, 0.36, s * 0.268, 0.59, 0));
        g.push(rod(c, [x * 0.9, 0.36, -0.24], [x * 0.75, 0.10, -0.40], 0.010), box(DARK, 0.15, 0.016, 0.13, s * 0.105, 0.092, -0.44, 0.15), tor(RUBBER, 0.062, 0.014, s * 0.25, 0.076, -0.23, 0, PI / 2, 0, 5, 12), rod(c, [s * 0.235, 0.076, -0.23], [s * 0.265, 0.076, -0.23], 0.014));
        // the drip poles stand up behind like bedposts
        g.push(rod(STEEL, [s * 0.285, 0.30, 0.25], [s * 0.285, 1.86, 0.25], 0.011), ball(BRASS, 0.026, s * 0.285, 1.88, 0.25), ...bars(STEEL, 0.006, [s * 0.285, 1.80, 0.25], [s * 0.225, 1.835, 0.25], [s * 0.215, 1.80, 0.25]));
      }
      g.push(box(v, 0.50, 0.07, 0.46, 0, 0.485, -0.01), box(v, 0.50, 0.62, 0.045, 0, 0.84, 0.215, -0.05), ...[-0.18, -0.09, 0, 0.09, 0.18].map((x) => box(vd, 0.008, 0.60, 0.006, x, 0.84, 0.190, -0.05)), rod(BRASS, [-0.26, 1.155, 0.235], [0.26, 1.155, 0.235], 0.014), box(vd, 0.50, 0.17, 0.014, 0, 0.40, -0.245), box(v, 0.55, 0.95, 0.014, 0, 0.72, 0.262));
      // a bedpan for a crest, in a wreath of tubing
      g.push(turn(CHROME, [[0, 0.004], [0.070, 0.006], [0.092, 0.020], [0.112, 0.030], [0.118, 0.022], [0.080, 0.000], [0, -0.004]], 16, 0, 1.31, 0.225, -PI / 2, 0, 0, 1, 1, 1.12), tor(BRASS, 0.138, 0.009, 0, 1.31, 0.232, 0, 0, 0, 4, 16), box(CHROME, 0.055, 0.075, 0.016, 0, 1.455, 0.225));
      k.frame = k.mesh(g, true);
      for (const s of [-1, 1]) { const w = [tor(RUBBER, 0.278, 0.014, 0, 0, 0, 0, PI / 2, 0, 5, 20), tor(c, 0.250, 0.006, s * 0.022, 0, 0, 0, PI / 2, 0, 3, 16), rod(c, [-0.02, 0, 0], [0.02, 0, 0], 0.024, 8)]; for (let i = 0; i < 9; i++) { const a = i * TAU / 9; w.push(rod(c, [0, 0, 0], [0, cos(a) * 0.272, sin(a) * 0.272], 0.0032, 3)); } k[s < 0 ? 'wL' : 'wR'] = k.mesh(w, true); }
      k.soft(100); k.fx(14); k.o = {}; k.sw = 0; k.sv = 0;
    },
    step(k, b, s) {
      const o = chairAt(b, k.o), cy = cos(o.yaw), sy = sin(o.yaw), cp = cos(o.pitch), sp = sin(o.pitch), ay = CHAIR.axleY, az = CHAIR.axleZ - CHAIR.z;
      // chair space (its middle on the floor) → stage: tipped over the rear axle, then turned about the middle
      const at = (x, y, z) => { const y1 = ay + (y - ay) * cp - (z - az) * sp, z1 = az + (y - ay) * sp + (z - az) * cp; v3[0] = x * cy + z1 * sy; v3[1] = y1; v3[2] = CHAIR.z - x * sy + z1 * cy; return v3; };
      const set = (m, x, y, z, spin) => { at(x, y, z); m.position.set(v3[0], v3[1], v3[2]); m.quaternion.setFromEuler(_e.set(o.pitch + spin, o.yaw, 0, 'YXZ')); };
      set(k.frame, 0, 0, 0, 0); const roll = o.yaw * 0.305 / 0.29; set(k.wL, -0.305, ay, az, roll - o.pitch * 0); set(k.wR, 0.305, ay, az, -roll);
      // the fringe between the posts: it is always a little behind
      const dt = Math.min(0.05, s.dt), want = -o.pitch + (b > 13 && b < 13.3 ? 0.9 : 0) + 0.10 * sin(b * 2.1); k.sv += ((want - k.sw) * 90 - k.sv * 5) * dt; k.sw += k.sv * dt; const sw = Math.max(-0.9, Math.min(0.9, k.sw));
      const S = k.S; S.begin(); const N = 22, gold = rgb(0xb18a3a), red = rgb(0x6b2030);
      for (let i = 0; i < N; i++) {
        const x0 = -0.285 + 0.57 * i / N, x1 = -0.285 + 0.57 * (i + 1) / N, sag = (x) => 1.775 - 0.055 * (1 - (x / 0.285) ** 2), a = sw + 0.06 * sin(i * 1.7 + b * 3), l = 0.11 + 0.015 * (i % 2), y0 = sag(x0), y1 = sag(x1);
        const A = [...at(x0, y0 + 0.022, 0.25)], B = [...at(x1, y1 + 0.022, 0.25)], C = [...at(x1, y1 - 0.030, 0.25 + 0.012 * sin(a))], D = [...at(x0, y0 - 0.030, 0.25 + 0.012 * sin(a))], xm = (x0 + x1) / 2, E = [...at(xm + 0.008, (y0 + y1) / 2 - 0.03 - l * cos(a), 0.25 + l * sin(a))], F = [...at(xm - 0.008, (y0 + y1) / 2 - 0.03 - l * cos(a), 0.25 + l * sin(a))];
        S.quad(...D, ...C, ...B, ...A, red); S.quad(...F, ...E, ...C, ...D, gold, true, 0.8 + 0.3 * (i % 2));
      }
      S.end();
      const X = k.F; X.begin(); dust(X, b, 13.24, s.spb, 0, 0, CHAIR.z - 0.22, 8, 0.42, DUST, 4, 0.65); dust(X, b, 2.06, s.spb, 0, 0.45, CHAIR.z, 3, 0.25, DUST, 6, 0.25); on(J.hR, -0.01, -0.02, -0.04); spark(X, b, 14.0, s.spb, v3[0], v3[1], v3[2]); X.end();
    },
  },

  /* ----------------------------------------------------------------------------------- a square of cream silk */
  sharp: {
    build(k) { k.soft(80); k.fx(8); k.h = [0, 0, 0, 0, 0, 0]; k.P = new Float32Array(36 * 3); },
    step(k, b, s) {
      const S = k.S, N = 5, P = k.P, H = J.hR; S.begin();
      if (b > 12.72 && b < 15.62) {
        const out = ss(12.72, 13.0, b) * (1 - ss(15.3, 15.6, b)), rub = win(13.5, 13.75, 14.4, 14.65, b), t = b * s.spb;
        on(H, -0.012, -0.030, -0.030); const x = v3[0], y = v3[1], z = v3[2];
        // it trails behind the hand
        if (s.dt > 0.099 || !k.h[3]) { k.h[0] = x; k.h[1] = y; k.h[2] = z; k.h[3] = 1; } const e = 1 - Math.exp(-s.dt * 11); k.h[0] += (x - k.h[0]) * e; k.h[1] += (y - k.h[1]) * e; k.h[2] += (z - k.h[2]) * e;
        const lx = Math.max(-0.16, Math.min(0.16, (k.h[0] - x) * 1.6)), ly = Math.max(-0.05, Math.min(0.16, (k.h[1] - y) * 1.4)), lz = Math.max(-0.16, Math.min(0.16, (k.h[2] - z) * 1.6)), l = 0.23 * out * (1 - 0.62 * rub);
        for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
          const u = i / N, v = j / N, d = (u + v) / 2, w = (u - v), o = (j * (N + 1) + i) * 3;         // held by a corner, it hangs in folds
          P[o] = x + w * l * 0.62 * (0.35 + 0.65 * d) + lx * d * d + 0.012 * sin(w * 9 + t * 9) * d; P[o + 1] = y - d * l * 1.25 + ly * d * d; P[o + 2] = z + lz * d * d + 0.030 * sin(w * 7 + d * 3 + t * 7) * d * out - rub * 0.015;
        }
        const edge = (i, j) => i === 0 || j === 0 || i === N - 1 || j === N - 1; edge.c = rgb(0xc9b48a); S.sheet(P, N, N, CREAM, edge);
      } else k.h[3] = 0;
      S.end();
      const F = k.F; F.begin();
      for (const [n, L] of [[2, 0], [4, 1], [9, 0], [10, 1], [11, 0], [12, 1]]) { on(L ? J.hL : J.hR, 0, -0.030, -0.045); spark(F, b, n, s.spb, v3[0], v3[1], v3[2], 0.085); }
      on(J.head, 0.035, 0.030, -0.125); spark(F, b, 14.62, s.spb, v3[0], v3[1], v3[2], 0.07, [1, 1, 0.95], 0.35);
      F.end();
    },
  },

  /* ----------------------------------------------------------------------------------------------- the partner */
  drip: {
    build(k) {
      const c = CHROME, g = [];
      for (let i = 0; i < 5; i++) { const a = i * TAU / 5 + 0.3, x = sin(a), z = cos(a); g.push(rod(c, [0, 0.105, 0], [x * 0.20, 0.066, z * 0.20], 0.013, 6), ball(RUBBER, 0.030, x * 0.20, 0.030, z * 0.20, 0.6, 1, 1, 8, 6)); }
      g.push(rod(c, [0, 0.06, 0], [0, 0.95, 0], 0.016, 8), rod(c, [0, 0.93, 0], [0, 1.60, 0], 0.011, 8), rod(DARK, [0, 0.90, 0], [0, 0.97, 0], 0.024, 8), ball(DARK, 0.016, 0.03, 0.935, 0));
      g.push(...bars(c, 0.006, [-0.13, 1.625, 0], [-0.12, 1.595, 0], [0, 1.60, 0], [0.12, 1.595, 0], [0.13, 1.625, 0]));
      // its paper cap, elastic and all
      g.push(turn(0x9fc3bd, [[0.088, 1.605], [0.100, 1.620], [0.104, 1.650], [0.088, 1.690], [0.050, 1.712], [0, 1.718]], 14), tor(0xd8e6e2, 0.090, 0.007, 0, 1.608, 0, PI / 2, 0, 0, 5, 16), box(0x9fc3bd, 0.014, 0.10, 0.004, 0.022, 1.57, 0.095, 0.2, 0, 0.25), box(0x9fc3bd, 0.014, 0.09, 0.004, -0.020, 1.575, 0.095, 0.2, 0, -0.25));
      // the pump on its hip
      g.push(box(0xcfd2c6, 0.105, 0.13, 0.075, 0, 1.13, 0.055), box(0x20302c, 0.075, 0.040, 0.004, 0, 1.155, 0.094), box(0x9b3b34, 0.018, 0.012, 0.005, -0.02, 1.10, 0.094), box(0x3f7d5a, 0.018, 0.012, 0.005, 0.012, 1.10, 0.094));
      k.stand = k.mesh(g, true); k.soft(120); k.fx(8); k.o = {}; k.a = 0; k.v = 0; k.sl = 0; k.slv = 0; k.x = 0; k.z = 0;
    },
    step(k, b, s) {
      const o = dripAt(b, k.o), sl = sin(o.lean), cl = cos(o.lean), ux = o.dx * sl, uy = cl, uz = o.dz * sl, m = k.stand;
      m.position.set(o.x, 0, o.z); _q.setFromUnitVectors(UP, _u.set(ux, uy, uz)); m.quaternion.setFromAxisAngle(_p.set(0, 1, 0), o.yaw).premultiply(_q);
      const dt = Math.min(0.05, s.dt), side = [cos(o.yaw), 0, -sin(o.yaw)];
      // bag and drink swing on their own
      const acc = ((o.x - k.x) * side[0] + (o.z - k.z) * side[2]) / Math.max(0.008, dt); k.x = o.x; k.z = o.z; const push = Math.max(-0.35, Math.min(0.35, -acc * 0.25));
      k.v += ((o.lean * (o.dx * side[0] + o.dz * side[2] > 0 ? -1 : -1) * 0 + push - k.a) * 70 - k.v * 5) * dt; k.a += k.v * dt; k.slv += ((push * 1.4 - k.a - k.sl) * 110 - k.slv * 3) * dt; k.sl += k.slv * dt;
      // the bag hangs from the left hook, straight down whatever the pole does
      on({ p: [o.x, 0, o.z], q: m.quaternion.toArray(QA) }, -0.125, 1.600, 0); const hx = v3[0], hy = v3[1], hz = v3[2], a = k.a, dx = sin(a), dy = -cos(a), S = k.S; S.begin();
      const X = (w, h, f) => { const sx = side[0], sz = side[2]; return [hx + sx * (w * cos(a) + dx * h * 1) + sz * -f, hy + dy * h + w * sin(a), hz + sz * (w * cos(a) + dx * h) + sx * f]; };
      const clear = rgb(0xb9c9cc), wet = rgb(0xd9b765), lab = rgb(0xe8e6dc), ink = rgb(0x2b3a4a), W = 0.062, D = 0.020, h0 = 0.035, h1 = 0.245, lv = 0.135, t = Math.max(-0.5, Math.min(0.5, k.sl)) * 0.062;
      for (const f of [-1, 1]) {
        const F = f * D, q = (A, B, C, E, c, l) => (f > 0 ? S.quad(...A, ...B, ...C, ...E, c, false, l) : S.quad(...E, ...C, ...B, ...A, c, false, l));
        q(X(-W, lv - t, F), X(W, lv + t, F), X(W * 0.82, h0, F * 0.4), X(-W * 0.82, h0, F * 0.4), clear, 0.9); q(X(-W * 0.55, h1, F * 0.5), X(W * 0.55, h1, F * 0.5), X(W, lv + t, F), X(-W, lv - t, F), wet, 1);
        q(X(-W * 0.60, 0.175, F * 1.08), X(W * 0.60, 0.175, F * 1.08), X(W * 0.60, 0.085, F * 1.12), X(-W * 0.60, 0.085, F * 1.12), lab, 1); q(X(-W * 0.45, 0.112, F * 1.2), X(W * 0.30, 0.112, F * 1.2), X(W * 0.30, 0.104, F * 1.2), X(-W * 0.45, 0.104, F * 1.2), ink, 1); q(X(-W * 0.45, 0.135, F * 1.2), X(W * 0.45, 0.135, F * 1.2), X(W * 0.45, 0.128, F * 1.2), X(-W * 0.45, 0.128, F * 1.2), ink, 1);
      }
      for (const f of [-1, 1]) { const A = X(f * W, lv + f * t, -D), B = X(f * W, lv + f * t, D); S.quad(...X(f * W * 0.82, h0, -D * 0.4), ...X(f * W * 0.82, h0, D * 0.4), ...B, ...A, clear, true, 0.8); S.quad(...A, ...B, ...X(f * W * 0.55, h1, D * 0.5), ...X(f * W * 0.55, h1, -D * 0.5), wet, true, 0.85); }
      S.quad(...X(-0.008, 0, 0), ...X(0.008, 0, 0), ...X(0.012, h0, 0), ...X(-0.012, h0, 0), clear);
      // the line: into the hand that holds it, else to the pump
      const e = X(0, h1 + 0.02, 0), w = win(3.75, 4.15, 21.0, 21.2, b); on(J.hL, 0.01, 0.0, 0.01); const lx = v3[0], ly = v3[1], lz = v3[2]; on({ p: [o.x, 0, o.z], q: QA }, 0.03, 1.19, 0.055);
      const ex = mix(v3[0], lx, w), ey = mix(v3[1], ly, w), ez = mix(v3[2], lz, w), far = Math.hypot(ex - e[0], ey - e[1], ez - e[2]);
      S.quad(...X(-0.006, h1, 0), ...X(0.006, h1, 0), ...X(0.006, h1 + 0.04, 0), ...X(-0.006, h1 + 0.04, 0), clear);
      S.tube(hang(...e, ex, ey, ez, Math.max(0.0, 0.72 - far) * 0.35, 14), 14, 0.0032, rgb(0xcfd8d4)); if (w > 0.5) { for (let i = 0; i < 6; i++) { const u = i / 5; BUF[i * 3] = lx + 0.02 * u + 0.01 * sin(b * 4 + u * 3); BUF[i * 3 + 1] = ly - 0.17 * u; BUF[i * 3 + 2] = lz + 0.01 * u; } S.tube(BUF, 6, 0.0032, rgb(0xcfd8d4)); }
      S.end();
      const F = k.F; F.begin();
      for (const [at, i] of [[17.35, 0], [18.05, 1]]) { const t2 = (b - at) * s.spb, y0 = e[1] - 0.02, y = y0 - 4.9 * t2 * t2; if (t2 > 0 && y > 0.01) { F.spot(e[0] + 0.01 * i, y, e[2], 0.016, [0.95, 0.80, 0.45], 0.95, 0); F.spot(e[0] + 0.01 * i, y + 0.02, e[2], 0.009, [0.95, 0.80, 0.45], 0.7, 0); } else { const t3 = t2 - Math.sqrt(Math.max(0, y0) / 4.9); if (t3 > 0 && t3 < 0.4) F.flat(e[0], 0.012, e[2], 0.02 + 0.16 * t3, 0.02 + 0.16 * t3, [0.9, 0.8, 0.55], 0.7 * (1 - t3 / 0.4), 0.7 * (1 - t3 / 0.4), 2); } }
      F.end();
    },
  },
};
const QA = [0, 0, 0, 1], AR = new Float32Array(18);

/* ---------------------------------------------------------------- LALA 1: a trolley with a sheet for a sail */
const CREAMFX = [0.95, 0.90, 0.78];
KITS.surf = {
  build(k) {
    const g = [], T = CART.top, L = CART.len / 2, W = CART.w / 2, c = CHROME;
    // mattress, sheet over it, and the frame under it
    g.push(box(0xb9c6c2, CART.len, 0.085, CART.w, 0, T - 0.0425, 0), box(0xe6e0cf, CART.len * 0.80, 0.012, CART.w + 0.012, -0.04, T - 0.004, 0), box(0xe6e0cf, CART.len * 0.80, 0.075, 0.008, -0.04, T - 0.045, -W - 0.006), box(0xe6e0cf, CART.len * 0.80, 0.075, 0.008, -0.04, T - 0.045, W + 0.006),
      box(0xd8d2c0, 0.30, 0.055, 0.44, 0.58, T + 0.022, 0), box(STEEL, CART.len, 0.03, CART.w * 0.96, 0, T - 0.10, 0));
    for (const s of [-1, 1]) g.push(rod(c, [-L, T - 0.10, s * W], [L, T - 0.10, s * W], 0.014), rod(c, [-0.62, T - 0.11, s * W * 0.8], [0.30, 0.20, s * W * 0.8], 0.012), rod(c, [0.62, T - 0.11, s * W * 0.8], [-0.30, 0.20, s * W * 0.8], 0.012), rod(c, [-0.66, 0.20, s * W * 0.8], [0.66, 0.20, s * W * 0.8], 0.014));
    for (const [x, z] of [[-0.62, -0.25], [0.62, 0.25], [0.62, -0.25]]) g.push(tor(RUBBER, 0.058, 0.017, x, 0.075, z, 0, 0, 0, 6, 14), rod(c, [x, 0.13, z], [x, 0.21, z], 0.013), box(c, 0.03, 0.085, 0.008, x, 0.105, z - 0.026), box(c, 0.03, 0.085, 0.008, x, 0.105, z + 0.026));
    // two drip poles and a crossbar
    g.push(rod(c, [0.70, T - 0.10, -W], [0.70, 1.96, -W], 0.011), rod(c, [0.80, T - 0.10, W], [0.80, 1.96, W], 0.011), rod(c, [0.69, 1.92, -W - 0.04], [0.81, 1.92, W + 0.04], 0.010), ...bars(c, 0.010, [-L, T - 0.10, -W], [-L - 0.03, T + 0.13, -W], [-L - 0.03, T + 0.13, W], [-L, T - 0.10, W]));
    k.frame = k.mesh(g, true);
    k.bad = k.mesh([tor(RUBBER, 0.058, 0.017, 0, -0.055, 0, 0, 0, 0, 6, 14), rod(c, [0, 0, 0], [0, 0.08, 0], 0.013), box(c, 0.03, 0.085, 0.008, 0, -0.025, -0.026), box(c, 0.03, 0.085, 0.008, 0, -0.025, 0.026)], true);
    k.soft(110); k.fx(14); k.o = {}; k.P = new Float32Array(81 * 3);
  },
  step(k, b, s) {
    const o = cartAt(b, k.o), co = cos(o.roll), si = sin(o.roll), S = k.S, W = CART.w / 2;
    const at = (x, y, z) => { v3[0] = x * co - y * si; v3[1] = o.y + x * si + y * co; v3[2] = CART.z + z; return v3; };
    k.frame.position.set(0, o.y, CART.z); k.frame.quaternion.setFromEuler(_e.set(0, 0, o.roll));
    const go = ss(3.1, 4.0, b) * (1 - ss(22.6, 24, b)), roll = -b * 7.5;
    at(-0.62, 0.13, W * 0.8); k.bad.position.set(v3[0], v3[1], v3[2]); k.bad.quaternion.setFromEuler(_e.set(0, go * (0.55 * sin(b * 19) + 0.2 * sin(b * 31)), o.roll));
    S.begin();
    const pale = rgb(0xd7dbd8), tie = rgb(0xb9b098);
    for (const [x, z] of [[-0.62, -0.25], [0.62, 0.25], [0.62, -0.25]]) for (let i = 0; i < 2; i++) { const a = roll * go + i * PI / 2, c = cos(a) * 0.045, d = sin(a) * 0.045, e = -d * 0.22, f = c * 0.22, A = [...at(x - c - e, 0.075 - d - f, z - 0.019)], B = [...at(x + c - e, 0.075 + d - f, z - 0.019)], C = [...at(x + c + e, 0.075 + d + f, z - 0.019)], D = [...at(x - c + e, 0.075 - d + f, z - 0.019)]; S.quad(...A, ...B, ...C, ...D, pale); }
    // the sheet fills, and flaps along its free edge
    const push = b > 3 && b < 21, e0 = J.hR.e, h0 = J.hR.p;                       // her right arm: elbow … wrist … fingertips
    if (push) for (let h = 0; h < 6; h++) { const u = h * 0.28, cx = mix(e0[0], h0[0], u), cy = mix(e0[1], h0[1], u) - o.y; AR[h * 3] = cx * co + cy * si; AR[h * 3 + 1] = cy * co - cx * si; AR[h * 3 + 2] = mix(e0[2], h0[2], u); }
    const N = 8, P = k.P, full = 0.10 + 0.12 * go + 0.03 * sin(b * PI), t = b * s.spb;
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
      const u = i / N, v = j / N, belly = sin(PI * (0.12 + 0.88 * v) * 0.96) * (0.45 + 0.55 * sin(PI * u)), fl = v * v * 0.055 * sin(t * 17 + u * 6 - v * 4) * (0.3 + go);
      let x = mix(0.70, 0.80, u) - full * belly - fl; const y = 1.915 - v * 0.86 + 0.035 * sin(PI * u) * v + 0.02 * sin(t * 11 + u * 9) * v * go, z = mix(-W - 0.02, W + 0.02, u) * (1 - 0.10 * v);
      // an arm that swings into it pushes it out (measured in the trolley's own frame, which hardly leans)
      if (push) for (let h = 0; h < 6; h++) { const e = AR[h * 3 + 1] - y, f = AR[h * 3 + 2] - CART.z - z, m = AR[h * 3] + (h === 5 ? 0.05 : 0.075) - 3.2 * (e * e + f * f); if (m > x) x += (m - x) * Math.min(1, v * 7); }
      at(x, y, z); const q = (j * (N + 1) + i) * 3; P[q] = v3[0]; P[q + 1] = v3[1]; P[q + 2] = v3[2];
    }
    const edge = (i, j) => j === N - 1 || i === 0; edge.c = tie; S.sheet(P, N, N, rgb(0xe9e3d3), edge);
    for (const [i, x, z] of [[N * (N + 1), 0.70, -W], [N * (N + 1) + N, 0.80, W]]) { const q = i * 3; at(x, 0.98, z); S.tube(hang(P[q], P[q + 1], P[q + 2], v3[0], v3[1], v3[2], 0.02, 4), 4, 0.004, tie); }
    S.end();
    const F = k.F; F.begin();
    for (let i = 0; i < 9; i++) {
      const v = 0.75 + 0.5 * hash(i), u = ((b * 0.42 * v + hash(i * 3)) % 1 + 1) % 1, a = go * 0.55 * sin(PI * u), z = CART.z + (i % 3 - 1) * 0.46 + 0.10 * (hash(i * 7) - 0.5), x = -1.35 + 2.7 * u;
      F.flat(x, 0.012, z, 0.20 + 0.16 * hash(i * 5), 0.011, CREAMFX, a, a * 0.7, 3);
    }
    spark(F, b, 12.6, s.spb, k.bad.position.x, 0.03, k.bad.position.z - 0.03, 0.05); spark(F, b, 14.1, s.spb, k.bad.position.x, 0.03, k.bad.position.z - 0.03, 0.06);
    dust(F, b, 3.32, s.spb, 0, CART.top, CART.z, 4, 0.3, DUST, 2, 0.35);
    F.end();
  },
};

/* --------------------------------------------------------------------------- LALA 2: a ring with one corner */
/** One length of bandage wound round the fist, from the knuckles to the wrist: each turn lies over the edge of the one before. */
const FIST = [[-0.034, 0.010, 0.020, 0], [-0.026, 0.021, 0.034, 0], [-0.012, 0.0275, 0.042, 0], [0.010, 0.029, 0.044, 0], [0.034, 0.029, 0.043, 0.001], [0.052, 0.0285, 0.039, 0.004], [0.068, 0.0265, 0.034, 0.008], [0.084, 0.0255, 0.031, 0.010], [0.104, 0.0265, 0.031, 0.010]];   // y, half thickness, half width, sideways
const fistAt = (y, i) => { let n = 0; while (n < FIST.length - 2 && y > FIST[n + 1][0]) n++; const a = FIST[n], b = FIST[n + 1]; return mix(a[i], b[i], c01((y - a[0]) / (b[0] - a[0]))); };
function winding(side) {
  const g = [], TURNS = 6.6, SEG = 14, n = Math.round(TURNS * SEG), W = 0.0125;
  const strip = (m, f) => {                                                       // f(i, edge) → [x, y, z, nx, ny, nz, shade]
    const q = new THREE.BufferGeometry(), P = [], N = [], K = [], I = [];
    for (let i = 0; i <= m; i++) for (let e = 0; e < 2; e++) { const r = f(i / m, e); P.push(r[0], r[1], r[2]); N.push(r[3], r[4], r[5]); K.push(r[6]); }
    for (let i = 0; i < m; i++) { const a = i * 2; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    // the front is where the normals point
    const v = (i) => new THREE.Vector3(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]), A = v(0), B = v(1).sub(A), C = v(2).sub(A);
    if (B.cross(C).dot(new THREE.Vector3(N[0], N[1], N[2])) < 0) for (let i = 0; i < I.length; i += 3) { const h = I[i + 1]; I[i + 1] = I[i + 2]; I[i + 2] = h; }
    q.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); q.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); q.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(P.length / 3 * 2), 2)); q.setIndex(I); q.userData.c = 0xe6dcc3; q.userData.k = K; return q;
  };
  const skin = (y, a, up) => { const c = cos(a), s = sin(a), hx = fistAt(y, 1), hz = fistAt(y, 2); return [side * fistAt(y, 3) + c * (hx + up), y, s * (hz + up), c / hx, 0, s / hz]; };
  g.push(strip(n, (t, e) => {
    const a = t * TURNS * TAU * side, y = mix(-0.013, 0.092, t) + (e ? W : -W) + 0.0045 * sin(a + 0.8) + 0.002 * sin(a * 2.3), r = skin(y, a, (e ? 0.0004 : 0.0036) + 0.0008 * sin(a * 1.7)), l = Math.hypot(r[3], r[5]);
    return [r[0], r[1], r[2], r[3] / l * 0.92, y < -0.02 ? -0.5 : 0.12, r[5] / l * 0.92, e ? 0.60 : 1.02 + 0.05 * hash(Math.floor(t * TURNS))];
  }));
  // the knuckles: a rounded, closed end, and twice over it crosswise
  const HX = 0.0305, HZ = 0.0455, HY = 0.040, Y0 = 0.004, E = 2.6;
  const end = (dx, dy, dz, up) => {
    const p = Math.abs(dx) ** E + Math.abs(dy) ** E + Math.abs(dz) ** E, r = p ** (-1 / E), nx = Math.sign(dx) * (Math.abs(dx) * r) ** (E - 1) / HX, ny = Math.sign(dy) * (Math.abs(dy) * r) ** (E - 1) / HY, nz = Math.sign(dz) * (Math.abs(dz) * r) ** (E - 1) / HZ, l = Math.hypot(nx, ny, nz) || 1;
    return [dx * r * HX + nx / l * up, Y0 + dy * r * HY + ny / l * up, dz * r * HZ + nz / l * up, nx / l, ny / l, nz / l];
  };
  const cap = new THREE.SphereGeometry(1, 16, 6, 0, TAU, PI / 2, PI / 2), P = cap.attributes.position, N = cap.attributes.normal; cap.userData.c = 0xe6dcc3; cap.userData.k = [];
  for (let i = 0; i < P.count; i++) { const r = end(P.getX(i), P.getY(i), P.getZ(i), 0); P.setXYZ(i, r[0], r[1], r[2]); N.setXYZ(i, r[3], r[4], r[5]); cap.userData.k.push(0.86); }
  g.push(cap);
  for (const [x, w, up] of [[-0.42, 0.36, 0.0012], [0.34, 0.38, 0.0024]]) g.push(strip(14, (t, e) => { const a = (t - 0.5) * 3.0; return [...end(x + (e ? w : -w) + 0.10 * a, -cos(a), sin(a), up), e ? 0.72 : 1.03]; }));
  return g;
}
KITS.boxing = {
  build(k) {
    const c = CHROME, x = BELL.x - 0.13, z = BELL.z + 0.02, g = [];
    for (let i = 0; i < 5; i++) { const a = i * TAU / 5 + 0.9, dx = sin(a) * 0.21, dz = cos(a) * 0.21; g.push(rod(c, [x, 0.10, z], [x + dx, 0.055, z + dz], 0.012, 6), ball(RUBBER, 0.026, x + dx, 0.026, z + dz, 0.6, 1, 1, 8, 6)); }
    g.push(rod(c, [x, 0.05, z], [x, 1.70, z], 0.013, 8), ball(c, 0.02, x, 1.71, z), ...bars(c, 0.007, [x, 1.66, z], [x + 0.13, 1.69, z - 0.02], [x + 0.155, 1.665, z - 0.024]), box(0xb23a34, 0.10, 0.05, 0.004, x, 1.50, z - 0.018), box(0xf1e8d2, 0.075, 0.008, 0.002, x, 1.507, z - 0.021), box(0xf1e8d2, 0.055, 0.008, 0.002, x, 1.492, z - 0.021));
    k.stand = k.mesh(g, true);
    // the kidney dish hangs by its rim; its middle is where the fist lands
    const d = turn(0xc3cacd, [[0, 0.030], [0.060, 0.028], [0.078, 0.010], [0.086, -0.014], [0.094, -0.016], [0.090, -0.008], [0.082, 0.018], [0.064, 0.036], [0, 0.038]], 22, 0, 0, 0, PI / 2);
    { const P = d.attributes.position; for (let i = 0; i < P.count; i++) { const a = P.getX(i), y = P.getY(i); P.setXYZ(i, a * 0.80 + 0.030 * (1 - (y / 0.14) ** 2) - 0.015, y * 1.55, P.getZ(i)); } d.computeVertexNormals(); }
    k.dish = k.mesh([d.applyMatrix4(_m.makeTranslation(0, -0.42, 0)), rod(0xd9cdb0, [0, 0, 0], [0, -0.285, 0], 0.0035, 5)], true);
    k.gL = k.mesh(winding(-1)); k.gR = k.mesh(winding(1));
    k.fx(24); k.H = [new Float32Array(11 * 4), new Float32Array(11 * 4)]; k.at = -1; k.now = 0;
  },
  step(k, b, s) {
    const t = (b - 25.0) * s.spb, hit = t > 0 ? Math.exp(-t * 1.6) * sin(t * 13) * 0.42 : 0.02 * sin(b * 0.7);
    k.dish.position.set(BELL.x + 0.025, BELL.y + 0.43, BELL.z - 0.004); k.dish.quaternion.setFromEuler(_e.set(0, t > 0 ? 0.5 * Math.exp(-t * 2) * sin(t * 9) : 0, -Math.abs(hit) - 0));
    put(k.gL, J.hL, -0.009, 0, 0.009); put(k.gR, J.hR, 0.009, 0, 0.009);
    const F = k.F; F.begin(); k.now += s.dt; const db = Math.abs(b - k.b0), jump = !(Math.min(db, 32 - db) * s.spb < 0.12); k.b0 = b;      // (s.dt stops at 0.1: on a slow machine only the beat tells how far the hand really went)
    for (let h = 0; h < 2; h++) {                                                 // a quarter of a second of where the glove has been
      const H = k.H[h], o = h ? J.hR : J.hL, c = h ? CREAM : MINT; on(o, 0, 0.055, 0);
      if (jump || !H[3]) for (let i = 0; i < 11; i++) { H[i * 4] = v3[0]; H[i * 4 + 1] = v3[1]; H[i * 4 + 2] = v3[2]; H[i * 4 + 3] = k.now - i * 0.025; }
      else if (k.now - H[7] >= 0.025) { H.copyWithin(4, 0, 40); }
      H[0] = v3[0]; H[1] = v3[1]; H[2] = v3[2]; H[3] = k.now;
      for (let i = 0; i < 10; i++) {
        const a = i * 4, e = a + 4, u = Math.min(1, (k.now - H[a + 3]) / 0.25), w = Math.min(1, (k.now - H[e + 3]) / 0.25); if (u >= 1) break;
        const d = Math.hypot(H[a] - H[e], H[a + 1] - H[e + 1], H[a + 2] - H[e + 2]); if (d < 0.003) continue;
        const w0 = 0.034 * (1 - 0.6 * u), w1 = 0.034 * (1 - 0.6 * w), P = SP, y0 = 0.018 * sin(k.now * 9 + i), y1 = 0.018 * sin(k.now * 9 + i + 1), al = Math.min(1, d / 0.02);
        P[0] = H[a]; P[1] = H[a + 1] - w0 + y0 * u; P[2] = H[a + 2]; P[3] = H[e]; P[4] = H[e + 1] - w1 + y1 * w; P[5] = H[e + 2]; P[6] = H[e]; P[7] = H[e + 1] + w1 + y1 * w; P[8] = H[e + 2]; P[9] = H[a]; P[10] = H[a + 1] + w0 + y0 * u; P[11] = H[a + 2];
        F.raw(P, c, 0.85 * (1 - u) * al, 0.85 * (1 - w) * al, 4);
      }
    }
    for (const n of [26, 27, 28]) dust(F, b, n, s.spb, 0.24, 0, -0.44, 4, 0.16, DUST, n, 0.45);
    spark(F, b, 23.0, s.spb, J.hR.p[0], J.hR.p[1] + 0.05, J.hR.p[2] - 0.05, 0.14); spark(F, b, 25.0, s.spb, BELL.x, BELL.y, BELL.z - 0.05, 0.13);
    spark(F, b, 17.05, s.spb, J.head.p[0] - 0.09, J.head.p[1] + 0.02, J.head.p[2] - 0.08, 0.11, [1, 1, 1]);
    F.end();
  },
};

/* ------------------------------------------------------------------------------------ LALA 3: her headphones */
/** The band and the cups press her curls down: which points of the hair, where they are and where they go (metres from the head joint). The numbers are those of the headphones in `step`. */
const BAND = { z: -0.006, y: 0.136, a: 0.130, b: 0.142, cup: 0.062, in: 0.116 };
function curls(body) {
  const h = body && body.hair; if (!h) return null;
  const sk = body.skeleton, m = sk.boneInverses[sk.bones.findIndex((b) => b.name === 'head')], attr = h.geometry.attributes.position, P = body.data.hair.pos, I = [], D = []; if (!m || attr.array === P) return null;
  for (let i = body.data.hair.nf; i < attr.count; i++) {
    _p.fromArray(P, i * 3).applyMatrix4(m); const x = _p.x, y = _p.y, ax = Math.abs(x), dz = Math.abs(_p.z - BAND.z); let nx = x, ny = y;
    const w = 1 - ss(0.018, 0.058, dz), n = y > BAND.y ? Math.hypot(x / BAND.a, (y - BAND.y) / BAND.b) : ax / BAND.a;
    if (w > 0 && n > 1) { nx = mix(x, x / n, w); if (y > BAND.y) ny = mix(y, BAND.y + (y - BAND.y) / n, w); }
    const c = 1 - ss(0.058, 0.090, Math.hypot(y - BAND.cup, dz)); if (c > 0 && Math.abs(nx) > BAND.in) nx = mix(nx, Math.sign(x) * BAND.in, c);
    if (Math.abs(nx - x) + Math.abs(ny - y) > 0.0005) { I.push(i * 3); D.push(nx - x, ny - y); }                 // (the bones' rest pose has no turns in it)
  }
  attr.onUpload(() => { attr.whole = false; });
  return { body, attr, P, I: Uint32Array.from(I), D: Float32Array.from(D), at: 0 };
}
function press(c, k) {
  if (!c || Math.abs(k - c.at) < 0.01 && k !== 0 && k !== 1 || k === c.at) return; c.at = k;
  const a = c.attr.array; for (let n = 0; n < c.I.length; n++) { const i = c.I[n]; a[i] = c.P[i] + c.D[n * 2] * k; a[i + 1] = c.P[i + 1] + c.D[n * 2 + 1] * k; }
  c.attr.whole = true; c.attr.clearUpdateRanges(); c.attr.needsUpdate = true;
}
KITS.quiet = {
  build(k) {
    k.rest = () => { press(k.curls, 0); k.curls = null; };
    const m = 0x7fd0b0, d = 0x2b3230, g = [tor(m, 0.092, 0.0085, 0, 0.030, 0, 0, 0, 0, 7, 20, PI)];
    for (const s of [-1, 1]) g.push(rod(m, [s * 0.092, 0.032, 0], [s * 0.093, -0.002, 0], 0.0075), turn(m, [[0, 0.018], [0.026, 0.017], [0.034, 0.008], [0.034, -0.002], [0.028, -0.010]], 16, s * 0.098, -0.016, 0, 0, 0, -s * PI / 2), turn(d, [[0.034, -0.002], [0.036, -0.012], [0.026, -0.019], [0, -0.016]], 16, s * 0.098, -0.016, 0, 0, 0, -s * PI / 2), box(0xf1e8d2, 0.003, 0.016, 0.016, s * 0.117, -0.016, 0, PI / 4));
    k.phones = k.mesh(g); k.soft(40); k.fx(16);
  },
  step(k, b, s) {
    const u = J.k / 1.656, up = ss(2.12, 2.5, b) * (1 - ss(15.55, 15.95, b)), W = k.phones;
    // round the neck, the cups forward on the collar → over the curls, on the ears
    const n = on(J.chest, 0, 0.150 * u, -0.030 * u), nx = n[0], ny = n[1], nz = n[2], h = on(J.head, 0, 0.088 * u, -0.006 * u), over = sin(up * PI) * 0.11;
    W.position.set(mix(nx, h[0], up), mix(ny, h[1], up) + over, mix(nz, h[2], up) + over * 0.4);
    _q.set(J.chest.q[0], J.chest.q[1], J.chest.q[2], J.chest.q[3]).multiply(_q2.setFromAxisAngle(_p.set(1, 0, 0), 1.35)); W.quaternion.set(J.head.q[0], J.head.q[1], J.head.q[2], J.head.q[3]); _q.slerp(W.quaternion, up); W.quaternion.copy(_q);
    W.scale.setScalar(u * mix(0.92, 1.52, up)); W.scale.y *= 1 + 0.06 * up; W.scale.x *= 1 + 0.38 * sin(up * PI);
    if (s.ch && s.ch.body && (!k.curls || k.curls.body !== s.ch.body)) k.curls = curls(s.ch.body);
    press(k.curls, ss(0.45, 0.85, up));
    const worn = up <= 0.10; W.visible = !worn; if (s.ch && s.ch.body && s.ch.body.data.file === 'lala') s.ch.body.setPart('phones', worn);          // round the neck they are the ones of her own body
    const S = k.S; S.begin(); _u.set(-0.095, -0.03, 0).applyQuaternion(W.quaternion).multiplyScalar(W.scale.x).add(W.position); on(J.chest, -0.115 * u, -0.15 * u, -0.085 * u);
    if (!worn) S.tube(hang(_u.x, _u.y, _u.z, v3[0], v3[1], v3[2], 0.10 * (1 - up) + 0.02, 7), 7, 0.0022, rgb(0x7fd0b0)); S.end();
    const F = k.F; F.begin();
    for (const [a, z, r] of [[3, 8, 0.30], [13, 15, 0.13]]) for (let i = a; i <= z; i++) {
      const t = (b - i) * s.spb, side = (i - a) % 2 ? 1 : -1; if (t < 0 || t > 1.0) continue;
      const x = side * 0.165 * u, zz = -0.28 * (r > 0.2 ? 1 : 0.6) * u;
      for (let j = 0; j < 2; j++) { const w = t - j * 0.16; if (w <= 0) continue; const e = 1 - (1 - w) ** 2, sm = r * (b > 13 ? 1 - 0.75 * ss(13, 13.6, b) * (i < 9 ? 1 : 0) : 1), R = 0.03 + sm * e, al = 0.60 * (1 - w) ** 1.5; F.flat(x, 0.012 + j * 0.001, zz, R, R, MINT, al, al, 2); }
    }
    if (b > 9 && b < 9.9) { on(J.hR, 0, 0.22, 0.06); spark(F, b, 9.0, s.spb, v3[0] + 0.10, v3[1], v3[2], 0.10, [1, 1, 1], 0.4); }
    F.end();
  },
};

/* ------------------------------------------------------------------ LALA 4: a crutch, a form, a paper weather */
/** The crutch all the way round the loop: its foot, which way it points, its own turn. */
function crutchPath(b, o, tmp) {
  crutchAt(Math.max(b, 23), tmp);
  const u = J.k, F = o.f, U = o.u; o.r = 0;
  const stand = (x, lean, ph) => { F[0] = x; F[1] = 0.022; F[2] = -0.06; U[0] = sin(lean) * cos(ph); U[2] = sin(lean) * sin(ph); U[1] = cos(lean); };
  const play = () => {                                                       // the foot end is the neck, her hip has the rest
    const c = on(J.chest, 0.075 * u, -0.175 * u, -0.135 * u), x = c[0], y = c[1], z = c[2], L = J.hL.p; let dx = x - L[0], dy = y - L[1], dz = z - L[2]; const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
    U[0] = dx; U[1] = dy; U[2] = dz; F[0] = L[0] - dx * 0.16; F[1] = L[1] - dy * 0.16; F[2] = L[2] - dz * 0.16; o.r = PI / 2;
  };
  const blend = (w, x) => { for (let i = 0; i < 3; i++) { F[i] = mix(G0[i], F[i], w); U[i] = mix(G0[i + 3], U[i], w); } const l = Math.hypot(U[0], U[1], U[2]) || 1; U[0] /= l; U[1] /= l; U[2] /= l; o.r = mix(G0[6], o.r, w); F[1] += x; };
  const save = () => { G0[0] = F[0]; G0[1] = F[1]; G0[2] = F[2]; G0[3] = U[0]; G0[4] = U[1]; G0[5] = U[2]; G0[6] = o.r; };
  if (b < 4.62) {
    crutchAt(24.99, tmp); F[0] = tmp.fx; F[1] = tmp.fy; F[2] = tmp.fz; U[0] = tmp.ux; U[1] = tmp.uy; U[2] = tmp.uz; save();
    stand(0.42, 0.03 + 0.03 * ss(2.8, 3.8, b), b * 2.6); blend(ss(1, 1.7, b), 0);
    if (b > 4.0) { save(); const l = Math.hypot(...U); play(); blend(ss(4.0, 4.6, b), 0.10 * sin(PI * c01((b - 4) / 0.6)) * l); }
  } else if (b < 9.32) play();
  else if (b < 21.68) {
    // thrown aside: it lands on its foot and spins there, more or less
    const w = c01((b - 9.32) / 1.15), hop = b >= 17 && b < 21 ? 0.05 * Math.abs(sin((b - 17) * PI)) : 0, late = ss(18.6, 20.8, b), a = 0.05 + 0.30 * Math.exp(-(b - 10.4) * 0.55) + 0.12 * late;
    play(); save(); stand(0.80, a, b * (3.2 + 1.2 * late)); const spin = o.r = PI / 2 + (b - 9.32) * 5.2; blend(ss(0, 1, w), 0.30 * 4 * w * (1 - w)); o.r = spin; F[1] += hop;
    if (b > 20.75) { save(); F[0] = 0.66; F[1] = 0.022; F[2] = -0.06; const h = J.hR.p; let dx = h[0] - F[0], dy = h[1] - F[1], dz = h[2] - F[2]; const l = Math.hypot(dx, dy, dz) || 1; U[0] = dx / l; U[1] = dy / l; U[2] = dz / l; o.r = Math.round(G0[6] / TAU) * TAU; const v = c01((b - 20.75) / 0.93); blend(v * v, 0); }
  } else {
    // from her hand to the floor: it always goes through the hand that has it
    crutchAt(b, tmp); const w = ss(21.68, 22.6, b), h = J.hR.p; F[0] = mix(0.66, tmp.fx, w); F[1] = 0.022; F[2] = -0.06;
    if (b < 24.75) { const dx = h[0] - F[0], dy = h[1] - F[1], dz = h[2] - F[2], l = Math.hypot(dx, dy, dz) || 1; U[0] = dx / l; U[1] = dy / l; U[2] = dz / l; } else { U[0] = tmp.ux; U[1] = tmp.uy; U[2] = tmp.uz; }
  }
  return o;
}
const G0 = new Float64Array(8);
KITS.flip = {
  build(k) {
    const c = 0xb08a55, d = 0x8d6a3c, g = [];
    g.push(rod(RUBBER, [0, -0.02, 0], [0, 0.05, 0], 0.021, 8), rod(c, [0, 0.03, 0], [0, 0.42, 0], 0.014, 8), box(d, 0.055, 0.05, 0.024, 0, 0.42, 0));
    for (const s of [-1, 1]) g.push(...bars(c, 0.011, [s * 0.014, 0.40, 0], [s * 0.058, 0.62, 0], [s * 0.072, 1.10, 0]));
    g.push(rod(0xe0d3b4, [-0.066, 0.80, 0], [0.066, 0.80, 0], 0.016, 8), box(0x5b3f8c, 0.20, 0.045, 0.046, 0, 1.115, 0), ball(0x5b3f8c, 0.030, -0.10, 1.115, 0, 0.8, 0.8, 0.8, 8, 6), ball(0x5b3f8c, 0.030, 0.10, 1.115, 0, 0.8, 0.8, 0.8, 8, 6));
    k.crutch = k.mesh(g);
    k.stamp = k.mesh([ball(0x5a2d1c, 0.020, 0, 0.050, 0, 1, 1, 1, 10, 7), rod(0x5a2d1c, [0, 0, 0], [0, 0.045, 0], 0.010, 8, 0.008), box(0x5a2d1c, 0.055, 0.020, 0.035, 0, -0.008, 0), box(0x8f1f1f, 0.050, 0.006, 0.031, 0, -0.020, 0)]);
    k.soft(110); k.fx(14); k.tmp = {}; k.o = { f: [0, 0, 0], u: [0, 1, 0], r: 0 };
  },
  step(k, b, s) {
    const o = crutchPath(b, k.o, k.tmp), F = o.f, U = o.u, C = k.crutch; C.position.set(F[0], F[1], F[2]);
    C.quaternion.setFromUnitVectors(UP, _u.set(U[0], U[1], U[2]).normalize()).multiply(_q.setFromAxisAngle(_p.set(0, 1, 0), o.r));
    // the stamp comes down square on the knee
    const st = k.stamp; st.visible = b < 3.42; put(st, J.hR, -0.012, -0.022, -0.020); const flat = win(1.7, 1.95, 2.1, 2.35, b) + win(2.7, 2.95, 3.1, 3.35, b); _q.setFromEuler(_e.set(0.45, 0, 0)); st.quaternion.slerp(_q, 0.35 + 0.65 * flat);
    const S = k.S; S.begin(); const paper = rgb(0xf0ebdc), paper2 = rgb(0xd9d3c0), red = rgb(0xa52a2a), ink = rgb(0x6a6f78);
    if (b > 1.25 && b < 5.6) {                                                  // the form: in her left hand on the raised knee, then it may go
      const out = ss(1.25, 1.5, b), go = Math.max(0, b - 3.95), H = on(J.hL, 0.010, -0.050, -0.020), hx = H[0], hy = H[1], hz = H[2], sc = out * (1 - ss(5.2, 5.6, b)), px = hx + 0.105 - go * 0.30, py = Math.max(0.02, hy + 0.015 - go * go * 0.20), pz = hz + 0.01 - go * 0.10, tl = 0.45 + go * 1.3, hw = 0.095 * sc, hh = 0.130 * sc, cz = cos(tl), sz = sin(tl), ro = go * 1.2;
      const p = (a, c, up = 0) => { const x = a * hw * cos(ro) - c * hh * sin(ro), z = a * hw * sin(ro) + c * hh * cos(ro); return [px + x, py - z * sz + up * cz, pz + z * cz + up * sz]; };
      S.quad(...p(-1, 1), ...p(1, 1), ...p(1, -1), ...p(-1, -1), paper);
      for (let i = 0; i < 4; i++) S.quad(...p(-0.75, -0.62 + i * 0.22 + 0.05, 0.002), ...p(0.75 - 0.25 * (i % 2), -0.62 + i * 0.22 + 0.05, 0.002), ...p(0.75 - 0.25 * (i % 2), -0.62 + i * 0.22, 0.002), ...p(-0.75, -0.62 + i * 0.22, 0.002), ink, false);
      for (const [n, x, z] of [[2.0, -0.15, 0.45], [3.0, 0.38, 0.35]]) if (b > n) S.quad(...p(x - 0.36, z + 0.20, 0.003), ...p(x + 0.36, z + 0.26, 0.003), ...p(x + 0.36, z - 0.14, 0.003), ...p(x - 0.36, z - 0.20, 0.003), red, false);
    }
    if (b < 5.2) {                                                               // the wristband goes the way of all wristbands
      const t = Math.max(0, b - 4.05) * s.spb, own = b < 3.9, H = own ? on(J.hL, 0, 0.052 * J.k + 0.012, 0) : on(J.hR, -0.01, -0.05, -0.02), x = H[0] + t * 1.4, y = H[1] + t * 0.9 - 4.9 * t * t, z = H[2] - t * 0.5, w = rgb(0xe8a9a0);
      if (y > 0.02) { const q = own ? J.hL.q : J.hR.q; for (let i = 0; i < 8; i++) { const a = i * TAU / 8, e = a + TAU / 8, sp = t * 12; const P = (g, h) => { rot(q, cos(g + sp) * (own ? 0.0300 : 0.022), h, sin(g + sp) * (own ? 0.034 : 0.030)); return [v3[0] + x, v3[1] + y, v3[2] + z]; }; S.quad(...P(a, -0.009), ...P(e, -0.009), ...P(e, 0.009), ...P(a, 0.009), w); } }
    }
    if (b > 14.1) for (let i = 0; i < 24; i++) {                                // twenty-four sheets of discharge
      const t0 = 14.15 + 5.2 * hash(i + 1), t = (b - t0) * s.spb; if (t < 0) continue;
      const v = 0.95 + 0.55 * hash(i + 9), ph = hash(i + 5) * TAU, y0 = 2.18, x0 = (hash(i * 3 + 2) - 0.5) * 2.0; let z0 = (hash(i * 3 + 4) - 0.55) * 1.7; if (Math.abs(x0) < 0.35 && Math.abs(z0) < 0.35) z0 = z0 < 0 ? z0 - 0.35 : z0 + 0.35;
      let y = y0 - v * t; const land = (y0 - 0.02) / v, down = t > land, tt = down ? land : t; if (down) y = 0.014 + 0.0012 * i;
      const x = x0 + 0.16 * sin(tt * 3.1 + ph), z = z0 + 0.10 * cos(tt * 2.6 + ph), tip = down ? 0 : 0.75 * cos(tt * 3.1 + ph) * Math.min(1, (land - tt) * 5), ya = ph + tt * 1.6, sc = ss(0, 0.12, t) * (1 - ss(24.3 + 0.5 * hash(i), 24.95, b)), a = 0.075 * sc, h = 0.105 * sc, c = cos(ya), n = sin(ya);
      const P = (e, f) => [x + e * a * cos(tip) * c - f * h * n, y + e * a * sin(tip) + (down ? 0 : 0.012 * f * f), z + e * a * cos(tip) * n + f * h * c];
      S.quad(...P(-1, 1), ...P(1, 1), ...P(1, -1), ...P(-1, -1), i % 4 ? paper : paper2);
    }
    S.end();
    const X = k.F; X.begin();
    dust(X, b, AIR.down, s.spb, 0, 0, 0, 7, 0.40, DUST, 12, 0.6); for (let n = 17; n < 21; n++) dust(X, b, n + 0.02, s.spb, 0, 0, 0, 3, 0.2, DUST, n, 0.28);
    dust(X, b, 12.05, s.spb, 0, 0, 0, 4, 0.25, DUST, 15, 0.4); spark(X, b, 21.7, s.spb, J.hR.p[0], J.hR.p[1], J.hR.p[2] - 0.04, 0.09);
    if (b > 4.7 && b < 9) { const n = Math.floor(b); on(J.hR, 0, -0.03, -0.04); spark(X, b, n + 0.02, s.spb, v3[0], v3[1], v3[2], 0.055, CREAMFX, 0.16); }
    X.end();
  },
};

/* ------------------------------------------------------------- LALA 5: nothing but her own shadow (emotes.js) */
KITS.shadow = {
  build(k) { k.fx(12); },
  step(k, b, s) {
    const F = k.F; F.begin();
    if (b >= 11.95 && b < 13) { on(J.hR, 0, -0.09, 0); spark(F, b, 12.0, s.spb, v3[0], v3[1], v3[2], 0.08, [0.75, 0.70, 1.0], 0.3); }
    dust(F, b, 13.4, s.spb, 0.25, 0, -0.03, 3, 0.14, DUST, 1, 0.3); dust(F, b, 14.4, s.spb, -0.25, 0, -0.03, 3, 0.14, DUST, 2, 0.3);
    F.end();
  },
};

/* =================================================================================================== the pool */

const pool = new Map();
class Kit {
  constructor(id) {
    this.id = id; this.group = new THREE.Group(); this.group.name = 'emote:' + id; this.meshes = []; this.S = null; this.F = null; this.dead = 0;
    KITS[id].build(this);
    if (!this.F) this.fx(8);
  }
  _add(g, m, name) { const q = new THREE.Mesh(g, m); q.name = name; q.castShadow = false; q.receiveShadow = m !== M.fx; q.frustumCulled = false; q.raycast = () => {}; this.group.add(q); this.meshes.push(q); return q; }
  mesh(list, shiny = false) { const m = mats(); return this._add(bake(list), shiny ? m.shiny : m.solid, 'emote:part'); }
  soft(n) { this.S = new Soft(n * 2); this.S.thin = /surf|flip|sharp|statue/.test(this.id); this._add(this.S.g, mats().solid, 'emote:soft'); }
  fx(n) { this.F = new Fx(n); const q = this._add(this.F.g, mats().fx, 'emote:fx'); q.renderOrder = 8; }
  /** in: 0 … 1 how much of it is there */
  step(b, s, k = 1) {
    this.F.face(this.group); KITS[this.id].step(this, b, s);
    if (k !== this._k) { this._k = k; this.group.scale.setScalar(Math.max(0.001, k)); }
  }
  /** Everything goes; a breath of dust stays for `t` (0 … 1). */
  puff(t) {
    for (const m of this.meshes) m.visible = m.name === 'emote:fx';
    this.group.scale.setScalar(1); this._k = 1;
    const F = this.F; F.face(this.group); F.begin(); const o = 1 - (1 - t) ** 3;
    for (let i = 0; i < Math.min(F.max, 8); i++) { const a = i * 2.4 + 0.5, r = 0.18 + 0.30 * o; F.spot(cos(a) * r, 0.18 + 0.17 * i + 0.10 * o, sin(a) * r - 0.12, 0.09 + 0.15 * o, DUST, 0.42 * (1 - t) ** 1.5, 0, i); }
    F.end();
  }
  reset() { for (const m of this.meshes) m.visible = true; if (this.H) { this.H[0][3] = this.H[1][3] = 0; } if (this.h) this.h[3] = 0; this.sw = this.sv = this.a = this.v = this.sl = this.slv = 0; this._k = -1; }
}
/** A kit for this emote, from the pool. */
export function takeProps(id) {
  if (!KITS[id]) return null;
  const free = pool.get(id), k = free && free.length ? free.pop() : new Kit(id);
  k.reset(); return k;
}
export function freeProps(k) {
  if (!k) return;
  k.group.removeFromParent();
  const l = pool.get(k.id) || []; if (!pool.has(k.id)) pool.set(k.id, l);
  if (l.includes(k)) return;
  if (l.length < 2) l.push(k); else for (const m of k.meshes) m.geometry.dispose();
}
/** Triangles and draw calls of one kit (tests). */
export function weigh(id) { const k = takeProps(id); let tri = 0; for (const m of k.meshes) tri += m.geometry.index.count / 3; const r = { id, draws: k.meshes.length, tri }; freeProps(k); return r; }
