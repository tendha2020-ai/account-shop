// emoteprops.js — what the emotes are done with: a watch, a plinth, a throne, a dancing drip stand, a trolley to surf on …
// All of it is built here from boxes, tubes and lathes, painted in its vertices. Three materials for everything (warmed up
// before the menu shows): `solid`, `shiny`, and `fx` (soft unlit pictures). No lights, no shadows of its own.
//
//   takeProps(id) → kit | null   a set from the pool (or a new one): kit.group goes into the character's group
//   kit.step(b, s)               put everything where beat b wants it; s = { ch, dt, age, spb, sm }  (emotemoves.js J holds the joints; sm: what
//                                little room makes of it, null when there is enough)
//   kit.puff(at)                 dust, when it goes;  freeProps(kit) puts it back
// Most of it is a pure function of the beat; only ribbons and hanging things remember a quarter of a second.

import { THREE, G } from './core.js';
import { emoteMats } from './avatars.js';
import { J, ss, win, mix, c01, CHAIR, chairAt, dripAt, CART, cartAt, PLINTH, BELL, AIR, crutchAt, fitOf, AT, mopAt, mopLen, panNear, ropeAt, hammerAt, penAt, BED, BLOWS, pillowBed, tableHop, HALO, haloAt, bunchOf, stemAt, wilt } from './emotemoves.js';

const PI = Math.PI, TAU = PI * 2, sin = Math.sin, cos = Math.cos;
const hash = (n) => { const s = sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

/* ================================================================================================== materials */

const mats = emoteMats;                            // (avatars.js: they are warmed up before the menu shows, this file comes later)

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
      const S = k.S, F = k.F, spb = s.spb, n0 = s.sm ? s.sm.kz : 1, pz = PLINTH.z * n0; S.begin(); F.begin();
      k.base.scale.set(n0, 1, n0); k.base.position.z = pz;
      // folded from a discharge letter
      if (b > 7.05 && b < 14.6) {
        const fit = fitOf(s.ch), top = fit.crown[0] / J.s - (fit.skull ? 0.012 : 0.004), H = J.head; on(H, 0, top, fit.skull ? fit.crown[1] / J.s : -0.01); const hx = v3[0], hy = v3[1], hz = v3[2];
        let x = hx, y = hy, z = hz, yaw = 0.5, flap = 0, nod = 0, step = 0;
        if (b < 8) { const u = ss(7.05, 8.0, b), w = 1 - u; x = hx + 0.95 * w * n0; y = hy + 0.08 * w + 0.05 * sin(u * PI); z = hz - 0.75 * w * n0; yaw = 0.9; flap = Math.min(1, w * 3); }
        else if (b < 13.55) { const w = win(8.9, 9.1, 10.6, 10.9, b), u = (b - 9) * 2; x = hx + 0.035 * w * sin((b - 9) * PI); yaw = 0.5 + 1.9 * w * cos((b - 9) * PI) + (b > 11 ? -0.9 * ss(11, 11.3, b) : 0); step = w * Math.abs(sin(u * PI)); nod = w * Math.abs(sin(u * PI)) + win(11.6, 11.8, 12.4, 12.6, b) + win(12.9, 13.05, 13.6, 13.7, b) * 1.4; }
        else { const u = c01((b - 13.55) / 1.0); x = hx - 1.0 * u * n0; y = hy + 0.10 * sin(u * PI * 0.55) - 0.1 * u; z = hz - 0.55 * u * n0; yaw = -0.9 + 2 * u; flap = 1; }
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
        const d = Math.min(0.72, 0.14 + v * t) * n0, x = cos(a) * d; let y = y0 + vy * t - 4.9 * t * t; const z = pz + sin(a) * d * 0.75, down = y < r; if (down) y = r * 0.6; const g = (1 - ss(0.9, 1.15, t)) * r, sp = down ? i : t * (6 + i), c1 = cos(sp), s1 = sin(sp);
        S.quad(x - g * c1, y - g * s1, z - g, x + g * c1, y + g * s1, z - g, x + g * 0.7, y + g, z + g, x - g * 0.8, y + g * 0.8, z + g * 0.6, c); S.quad(x - g, y, z - g * c1, x + g, y, z + g * c1, x + g * s1, y + g * 1.1, z + g * 0.5, x - g * s1, y + g, z - g * 0.4, c);
      }
      S.end();
      dust(F, b, 14.05, spb, 0, PLINTH.h, pz, 8, 0.45, DUST, 3, 0.7); dust(F, b, 14.05, spb, 0, 1.15, pz, 7, 0.40, DUST, 9, 0.6);
      dust(F, b, 5.96, spb, 0, PLINTH.h, pz, 4, 0.25, DUST, 5, 0.35); dust(F, b, 15.2, spb, -0.24, 1.55, pz - 0.08, 3, 0.12, DUST, 7, 0.4); dust(F, b, 15.64, spb, -0.24, 1.55, pz - 0.08, 3, 0.12, DUST, 8, 0.4);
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
      // where there is no room for wheels: a stool that turns
      const l = [turn(v, [[0, 0.450], [0.165, 0.455], [0.178, 0.480], [0.170, 0.510], [0.10, 0.522], [0, 0.524]], 18), tor(BRASS, 0.176, 0.008, 0, 0.468, 0, PI / 2, 0, 0, 4, 18), rod(c, [0, 0.09, 0], [0, 0.46, 0], 0.022, 8)];
      for (let i = 0; i < 5; i++) { const a = i * TAU / 5; l.push(rod(c, [0, 0.11, 0], [sin(a) * 0.20, 0.062, cos(a) * 0.20], 0.012, 5), ball(RUBBER, 0.028, sin(a) * 0.20, 0.028, cos(a) * 0.20, 0.7, 1, 1, 7, 5)); }
      k.stool = k.mesh(l, true);
      k.soft(100); k.fx(14); k.o = {}; k.sw = 0; k.sv = 0;
    },
    step(k, b, s) {
      const o = chairAt(b, k.o), cy = cos(o.yaw), sy = sin(o.yaw), cp = cos(o.pitch), sp = sin(o.pitch), ay = CHAIR.axleY, az = CHAIR.axleZ - CHAIR.z;
      // chair space (its middle on the floor) → stage: tipped over the rear axle, then turned about the middle
      const at = (x, y, z) => { const y1 = ay + (y - ay) * cp - (z - az) * sp, z1 = az + (y - ay) * sp + (z - az) * cp; v3[0] = x * cy + z1 * sy; v3[1] = y1; v3[2] = CHAIR.z - x * sy + z1 * cy; return v3; };
      const set = (m, x, y, z, spin) => { at(x, y, z); m.position.set(v3[0], v3[1], v3[2]); m.quaternion.setFromEuler(_e.set(o.pitch + spin, o.yaw, 0, 'YXZ')); };
      set(k.frame, 0, 0, 0, 0); const roll = o.yaw * 0.305 / 0.29; set(k.wL, -0.305, ay, az, roll - o.pitch * 0); set(k.wR, 0.305, ay, az, -roll);
      const less = !!(s.sm && s.sm.stool); k.stool.visible = less; k.frame.visible = k.wL.visible = k.wR.visible = !less; set(k.stool, 0, 0, 0, 0);
      // the fringe between the posts: it is always a little behind
      const dt = Math.min(0.05, s.dt), want = -o.pitch + (b > 13 && b < 13.3 ? 0.9 : 0) + 0.10 * sin(b * 2.1); k.sv += ((want - k.sw) * 90 - k.sv * 5) * dt; k.sw += k.sv * dt; const sw = Math.max(-0.9, Math.min(0.9, k.sw));
      const S = k.S; S.begin(); const N = 22, gold = rgb(0xb18a3a), red = rgb(0x6b2030);
      if (!less) for (let i = 0; i < N; i++) {
        const x0 = -0.285 + 0.57 * i / N, x1 = -0.285 + 0.57 * (i + 1) / N, sag = (x) => 1.775 - 0.055 * (1 - (x / 0.285) ** 2), a = sw + 0.06 * sin(i * 1.7 + b * 3), l = 0.11 + 0.015 * (i % 2), y0 = sag(x0), y1 = sag(x1);
        const A = [...at(x0, y0 + 0.022, 0.25)], B = [...at(x1, y1 + 0.022, 0.25)], C = [...at(x1, y1 - 0.030, 0.25 + 0.012 * sin(a))], D = [...at(x0, y0 - 0.030, 0.25 + 0.012 * sin(a))], xm = (x0 + x1) / 2, E = [...at(xm + 0.008, (y0 + y1) / 2 - 0.03 - l * cos(a), 0.25 + l * sin(a))], F = [...at(xm - 0.008, (y0 + y1) / 2 - 0.03 - l * cos(a), 0.25 + l * sin(a))];
        S.quad(...D, ...C, ...B, ...A, red); S.quad(...F, ...E, ...C, ...D, gold, true, 0.8 + 0.3 * (i % 2));
      }
      S.end();
      const X = k.F; X.begin(); dust(X, b, 13.24, s.spb, 0, 0, CHAIR.z - 0.22, 8, 0.42, DUST, 4, 0.65); dust(X, b, 2.06, s.spb, 0, 0.45, CHAIR.z, 3, 0.25, DUST, 6, 0.25); on(J.hR, -0.01, -0.02, -0.04); spark(X, b, 14.0, s.spb, v3[0], v3[1], v3[2]); X.end();
    },
  },

  /* ------------------------------------------------------------------------------------------- only a glint of gold */
  sharp: {
    build(k) { k.fx(8); },
    step(k, b, s) {
      const F = k.F; F.begin();
      for (const [n, L] of [[2, 0], [4, 1], [9, 0], [10, 1], [11, 0], [12, 1]]) { on(L ? J.hL : J.hR, 0, -0.030, -0.045); spark(F, b, n, s.spb, v3[0], v3[1], v3[2], 0.085); }
      on(J.hR, 0.010, -0.070, -0.010); spark(F, b, 13.08, s.spb, v3[0], v3[1], v3[2], 0.10, [1, 0.86, 0.42], 0.4); spark(F, b, 14.62, s.spb, v3[0], v3[1], v3[2], 0.07, [1, 0.86, 0.42], 0.35);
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
      const o = dripAt(b, k.o, s.sm), sl = sin(o.lean), cl = cos(o.lean), ux = o.dx * sl, uy = cl, uz = o.dz * sl, m = k.stand;
      m.position.set(o.x, 0, o.z); _q.setFromUnitVectors(UP, _u.set(ux, uy, uz)); m.quaternion.setFromAxisAngle(_p.set(0, 1, 0), o.yaw).premultiply(_q);
      const dt = Math.min(0.05, s.dt), side = [cos(o.yaw), 0, -sin(o.yaw)];
      // bag and drink swing on their own
      const go = s.go && s.go.w ? s.go : null, acc = ((o.x - k.x) * side[0] + (o.z - k.z) * side[2]) / Math.max(0.008, dt) + (go ? (go.x * side[0] + go.z * side[2]) / J.s * 0.55 * go.w : 0); k.x = o.x; k.z = o.z; const push = Math.max(-0.35, Math.min(0.35, -acc * 0.25));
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
      for (const [at, i] of [[17.35, 0], [18.05, 1]]) { const t2 = (b - at) * s.spb, y0 = e[1] - 0.02, y = y0 - 4.9 * t2 * t2; const gx = go && t2 > 0 ? -go.x / J.s * t2 : 0, gz = go && t2 > 0 ? -go.z / J.s * t2 : 0; if (t2 > 0 && y > 0.01) { F.spot(e[0] + 0.01 * i + gx, y, e[2] + gz, 0.016, [0.95, 0.80, 0.45], 0.95, 0); F.spot(e[0] + 0.01 * i + gx, y + 0.02, e[2] + gz, 0.009, [0.95, 0.80, 0.45], 0.7, 0); } else { const t3 = t2 - Math.sqrt(Math.max(0, y0) / 4.9); if (t3 > 0 && t3 < 0.4) F.flat(e[0] + gx, 0.012, e[2] + gz, 0.02 + 0.16 * t3, 0.02 + 0.16 * t3, [0.9, 0.8, 0.55], 0.7 * (1 - t3 / 0.4), 0.7 * (1 - t3 / 0.4), 2); } }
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
    g.push(...bars(c, 0.010, [-L, T - 0.10, -W], [-L - 0.03, T + 0.13, -W], [-L - 0.03, T + 0.13, W], [-L, T - 0.10, W]));
    k.frame = k.mesh(g, true);
    k.poles = k.mesh([rod(c, [0.70, 0, -W], [0.70, 1.96 - T + 0.10, -W], 0.011), rod(c, [0.80, 0, W], [0.80, 1.96 - T + 0.10, W], 0.011), rod(c, [0.69, 1.92 - T + 0.10, -W - 0.04], [0.81, 1.92 - T + 0.10, W + 0.04], 0.010)], true);      // (they let themselves down: on the way the sail is low, and whoever follows sees her over it)
    k.bad = k.mesh([tor(RUBBER, 0.058, 0.017, 0, -0.055, 0, 0, 0, 0, 6, 14), rod(c, [0, 0, 0], [0, 0.08, 0], 0.013), box(c, 0.03, 0.085, 0.008, 0, -0.025, -0.026), box(c, 0.03, 0.085, 0.008, 0, -0.025, 0.026)], true);
    k.soft(110); k.fx(14); k.o = {}; k.P = new Float32Array(81 * 3); k.sp = k.wind = 0;
  },
  step(k, b, s) {
    const o = cartAt(b, k.o), co = cos(o.roll), si = sin(o.roll), S = k.S, W = CART.w / 2, KX = s.sm ? s.sm.kx : 1, KZ = s.sm ? s.sm.kz : 1;      // (a short trolley, if there is no room for a long one)
    const at = (x, y, z) => { x *= KX; z *= KZ; v3[0] = x * co - y * si; v3[1] = o.y + x * si + y * co; v3[2] = CART.z + z; return v3; };
    k.frame.position.set(0, o.y, CART.z); k.frame.scale.set(KX, 1, KZ); k.frame.quaternion.setFromEuler(_e.set(0, 0, o.roll));
    const Y = s.go && s.go.w ? s.go : null, way = Y ? ss(0, 1, Y.w) : 0, low = 0.80 * way, go = mix(ss(3.1, 4.0, b) * (1 - ss(22.6, 24, b)), Math.min(1, Y ? Y.v / 2 : 0), way);
    if (Y) { k.sp += way * (Math.min(0.6, Y.v * Y.h / 0.075) + 7.5 * (k.b9 === undefined || b < k.b9 ? 0 : b - k.b9)); k.wind += way * (Y.v * Y.h / 2.7 - 0.42 * Y.h / s.spb); } k.b9 = b; const roll = -b * 7.5 + k.sp;      // (under way the wheels turn as fast as the floor goes by)
    k.poles.position.fromArray(at(0, CART.top - 0.10, 0)); k.poles.scale.set(KX, 1 - low / (1.96 - CART.top + 0.10), KZ); k.poles.quaternion.copy(k.frame.quaternion);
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
      let x = mix(0.70, 0.80, u) - full * belly - fl; const y = 1.915 - low - v * (0.86 - 0.38 * way) + 0.035 * sin(PI * u) * v + 0.02 * sin(t * 11 + u * 9) * v * go, z = mix(-W - 0.02, W + 0.02, u) * (1 - 0.10 * v);
      // an arm that swings into it pushes it out (measured in the trolley's own frame, which hardly leans)
      if (push) for (let h = 0; h < 6; h++) { const e = AR[h * 3 + 1] - y, f = AR[h * 3 + 2] - CART.z - z * KZ, m = (AR[h * 3] + (h === 5 ? 0.05 : 0.075) - 3.2 * (e * e + f * f)) / KX; if (m > x) x += (m - x) * Math.min(1, v * 7); }
      at(x, y, z); const q = (j * (N + 1) + i) * 3; P[q] = v3[0]; P[q + 1] = v3[1]; P[q + 2] = v3[2];
    }
    const edge = (i, j) => j === N - 1 || i === 0; edge.c = tie; S.sheet(P, N, N, rgb(0xe9e3d3), edge);
    for (const [i, x, z] of [[N * (N + 1), 0.70, -W], [N * (N + 1) + N, 0.80, W]]) { const q = i * 3; at(x, 0.98 - low * 0.42, z); S.tube(hang(P[q], P[q + 1], P[q + 2], v3[0], v3[1], v3[2], 0.02, 4), 4, 0.004, tie); }
    S.end();
    const F = k.F; F.begin();
    for (let i = 0; i < 9; i++) {
      const v = 0.75 + 0.5 * hash(i), u = (((b * 0.42 + k.wind) * v + hash(i * 3)) % 1 + 1) % 1, a = go * 0.55 * sin(PI * u), z = CART.z + (i % 3 - 1) * 0.46 + 0.10 * (hash(i * 7) - 0.5), x = (-1.35 + 2.7 * u) * KX;
      F.flat(x, 0.012, z, 0.20 + 0.16 * hash(i * 5), 0.011, CREAMFX, a, a * 0.7, 3);
    }
    spark(F, b, 12.6, s.spb, k.bad.position.x, 0.03, k.bad.position.z - 0.03, 0.05); spark(F, b, 14.1, s.spb, k.bad.position.x, 0.03, k.bad.position.z - 0.03, 0.06);
    dust(F, b, 3.32, s.spb, Y ? way * Y.v / J.s * Math.max(0, b - 3.32) * s.spb : 0, CART.top, CART.z, 4, 0.3, DUST, 2, 0.35);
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
    k.stand.visible = k.dish.visible = !(s.sm && s.sm.nobell);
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
    for (const n of [26, 27, 28]) dust(F, b, n, s.spb, 0.24, 0, s.sm ? -0.44 * Math.min(1, s.sm.r / 0.6) : -0.44, 4, 0.16, DUST, n, 0.45);
    spark(F, b, 23.0, s.spb, J.hR.p[0], J.hR.p[1] + 0.05, J.hR.p[2] - 0.05, 0.14); spark(F, b, 25.0, s.spb, s.sm ? s.sm.bell || BELL.x : BELL.x, BELL.y, BELL.z - 0.05, 0.13);
    spark(F, b, 17.05, s.spb, J.head.p[0] - 0.09, J.head.p[1] + 0.02, J.head.p[2] - 0.08, 0.11, [1, 1, 1]);
    F.end();
  },
};

/* ------------------------------------------------------------------------------------ LALA 3: the headphones */
/** The band and the cups press the spikes down: which points of the hair, where they are and where they go (metres from the head joint). The numbers are those of the headphones in `step`. */
const BAND = { z: -0.006, y: 0.130, a: 0.104, b: 0.111, cup: 0.070, in: 0.096 };
function spikes(body) {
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
    k.rest = () => { press(k.spikes, 0); k.spikes = null; };
    const m = 0x7fd0b0, d = 0x2b3230, g = [tor(m, 0.092, 0.0085, 0, 0.030, 0, 0, 0, 0, 7, 20, PI)];
    for (const s of [-1, 1]) g.push(rod(m, [s * 0.092, 0.032, 0], [s * 0.093, -0.002, 0], 0.0075), turn(m, [[0, 0.018], [0.026, 0.017], [0.034, 0.008], [0.034, -0.002], [0.028, -0.010]], 16, s * 0.098, -0.016, 0, 0, 0, -s * PI / 2), turn(d, [[0.034, -0.002], [0.036, -0.012], [0.026, -0.019], [0, -0.016]], 16, s * 0.098, -0.016, 0, 0, 0, -s * PI / 2), box(0xf1e8d2, 0.003, 0.016, 0.016, s * 0.117, -0.016, 0, PI / 4));
    k.phones = k.mesh(g); k.soft(40); k.fx(16);
  },
  step(k, b, s) {
    const u = J.k / 1.709, up = ss(2.12, 2.5, b) * (1 - ss(15.55, 15.95, b)), W = k.phones, fit = fitOf(s.ch), own = fit.crown[0] > 0.26, fx = own ? 1 : (fit.side / J.s + 0.002) / 0.095, fy = own ? 1 : ((fit.skull || fit.crown[0]) / J.s - 0.063) / 0.155;
    // round the neck, the cups forward on the folds of the hood → over the spikes, on the ears
    const n = on(J.chest, 0, 0.158 * u, -0.045 * u), nx = n[0], ny = n[1], nz = n[2], h = on(J.head, 0, (own ? 0.088 : 0.075) * u, -0.006 * u), over = sin(up * PI) * 0.11;
    W.position.set(mix(nx, h[0], up), mix(ny, h[1], up) + over, mix(nz, h[2], up) + over * 0.4);
    _q.set(J.chest.q[0], J.chest.q[1], J.chest.q[2], J.chest.q[3]).multiply(_q2.setFromAxisAngle(_p.set(1, 0, 0), 1.35)); W.quaternion.set(J.head.q[0], J.head.q[1], J.head.q[2], J.head.q[3]); _q.slerp(W.quaternion, up); W.quaternion.copy(_q); if (fit.skull) W.quaternion.multiply(_q.setFromAxisAngle(_p.set(1, 0, 0), -0.30 * up));      // the band in front of a bun
    W.scale.setScalar(u * mix(1.12, 1.20, up)); W.scale.y *= (1 + 0.06 * up) * mix(1, fy, up); W.scale.x *= (1 + 0.38 * sin(up * PI)) * mix(1, fx, up);
    if (own && s.ch && s.ch.body && (!k.spikes || k.spikes.body !== s.ch.body)) k.spikes = spikes(s.ch.body);
    press(k.spikes, ss(0.45, 0.85, up));
    const S = k.S; S.begin(); _u.set(-0.095, -0.03, 0).applyQuaternion(W.quaternion).multiplyScalar(W.scale.x).add(W.position); on(J.chest, -0.115 * u, -0.15 * u, -0.085 * u);
    S.tube(hang(_u.x, _u.y, _u.z, v3[0], v3[1], v3[2], 0.10 * (1 - up) + 0.02, 7), 7, 0.0022, rgb(0x7fd0b0)); S.end();
    const F = k.F; F.begin();
    for (const [a, z, r] of [[3, 8, 0.30], [13, 15, 0.13]]) for (let i = a; i <= z; i++) {
      const t = (b - i) * s.spb, W = s.go && s.go.w ? s.go : null, way = W ? ss(0, 1, W.w) : 0, side = mix((i - a) % 2 ? 1 : -1, 0.42, way); if (t < 0 || t > 1.0) continue;      // (on the way it is the right foot that comes down on the beat; its rings stay there)
      const kr = s.sm ? s.sm.k : 1, x = side * 0.165 * u * kr, zz = -0.28 * (r > 0.2 ? 1 : 0.6) * u * kr, gx = W ? W.x / J.s * t : 0, gz = W ? W.z / J.s * t : 0;
      for (let j = 0; j < 2; j++) { const w = t - j * 0.16; if (w <= 0) continue; const e = 1 - (1 - w) ** 2, sm = r * kr * (b > 13 ? 1 - 0.75 * ss(13, 13.6, b) * (i < 9 ? 1 : 0) : 1), R = 0.03 + sm * e, al = 0.60 * (1 - w) ** 1.5; F.flat(x - gx, 0.012 + j * 0.001, zz - gz, R, R, MINT, al, al, 2); }
    }
    if (b > 9 && b < 9.9) { on(J.hR, 0, 0.22, 0.06); spark(F, b, 9.0, s.spb, v3[0] + 0.10, v3[1], v3[2], 0.10, [1, 1, 1], 0.4); }
    F.end();
  },
};

/* ------------------------------------------------------------------ LALA 4: a crutch, a form, a paper weather */
/** The crutch all the way round the loop: its foot, which way it points, its own turn. */
function crutchPath(b, o, tmp, near = 1) {
  crutchAt(Math.max(b, 23), tmp);
  const u = J.k, F = o.f, U = o.u; o.r = 0;
  const stand = (x, lean, ph) => { lean *= near; F[0] = Math.max(0.27, x * near); F[1] = 0.022; F[2] = -0.06; U[0] = sin(lean) * cos(ph); U[2] = sin(lean) * sin(ph); U[1] = cos(lean); };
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
    if (b > 20.75) { save(); F[0] = Math.max(0.27, 0.66 * near); F[1] = 0.022; F[2] = -0.06; const h = J.hR.p; let dx = h[0] - F[0], dy = h[1] - F[1], dz = h[2] - F[2]; const l = Math.hypot(dx, dy, dz) || 1; U[0] = dx / l; U[1] = dy / l; U[2] = dz / l; o.r = Math.round(G0[6] / TAU) * TAU; const v = c01((b - 20.75) / 0.93); blend(v * v, 0); }
  } else {
    // from her hand to the floor: it always goes through the hand that has it
    crutchAt(b, tmp); const w = ss(21.68, 22.6, b), h = J.hR.p; F[0] = mix(Math.max(0.27, 0.66 * near), tmp.fx, w); F[1] = 0.022; F[2] = -0.06;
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
    const near = s.sm ? s.sm.k : 1, o = crutchPath(b, k.o, k.tmp, near), F = o.f, U = o.u, C = k.crutch; C.position.set(F[0], F[1], F[2]);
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
      const v = 0.95 + 0.55 * hash(i + 9), ph = hash(i + 5) * TAU, y0 = Math.min(2.18, 2.27 / J.s), x0 = (hash(i * 3 + 2) - 0.5) * 2.0; let z0 = (hash(i * 3 + 4) - 0.55) * 1.7; if (Math.abs(x0) < 0.35 && Math.abs(z0) < 0.35) z0 = z0 < 0 ? z0 - 0.35 : z0 + 0.35;
      let y = y0 - v * t; const land = (y0 - 0.02) / v, down = t > land, tt = down ? land : t; if (down) y = 0.014 + 0.0012 * i;
      const x = x0 * near + 0.16 * sin(tt * 3.1 + ph), z = z0 * near + 0.10 * cos(tt * 2.6 + ph), tip = down ? 0 : 0.75 * cos(tt * 3.1 + ph) * Math.min(1, (land - tt) * 5), ya = ph + tt * 1.6, sc = ss(0, 0.12, t) * (1 - ss(24.3 + 0.5 * hash(i), 24.95, b)), a = 0.075 * sc, h = 0.105 * sc, c = cos(ya), n = sin(ya);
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

/* ==================================================================================================== five for everybody (CONTRACT9 7) */

/** A closed or open tube of `n` points written into BUF by `at(i, u)` → v3. */
const RING = 22;
KITS.roundup = {
  build(k) {
    const pole = 0xa98452, grey = 0x8f979b, g = [rod(pole, [0, -0.62, 0], [0, 0.60, 0], 0.0125, 8), ball(0x6b5230, 0.017, 0, -0.62, 0), rod(0x5f7f8c, [0, -0.60, 0], [0, -0.48, 0], 0.0150, 8)];
    // the clamp is a long face, and somebody has given it eyes (its nose points forward and down: −z here is up and ahead)
    const hd = 0x4f8a94, hd2 = 0x3a6a74, w = [rod(grey, [0, 0.50, 0], [0, 0.60, 0], 0.022, 8), part(new THREE.BoxGeometry(0.098, 0.150, 0.130), hd, 0, 0.655, -0.040, 0.62), part(new THREE.BoxGeometry(0.084, 0.092, 0.150), hd, 0, 0.622, -0.150, 0.62), part(new THREE.BoxGeometry(0.100, 0.082, 0.062), hd2, 0, 0.580, -0.222, 0.62), box(0x23343a, 0.070, 0.007, 0.050, 0, 0.553, -0.247, 0.62), ball(0x20262a, 0.0095, -0.026, 0.603, -0.250), ball(0x20262a, 0.0095, 0.026, 0.603, -0.250)];
    for (const s of [-1, 1]) w.push(ball(0xf3efe2, 0.033, s * 0.046, 0.704, -0.070, 0.65, 1, 1, 12, 9), ball(0x14161a, 0.016, s * 0.063, 0.706, -0.082, 0.6, 1, 1, 9, 7), part(new THREE.ConeGeometry(0.024, 0.095, 6), hd, s * 0.036, 0.775, 0.012, 0.30, 0, -s * 0.28));
    w.push(tor(0xb8892f, 0.062, 0.006, 0, 0.622, -0.160, 0.62, 0, 0, 4, 12)); g.push(...w);
    k.mop = k.mesh(g);
    // the bedpan, upside down it is a hat: rim, dome, and the handle for a brim
    k.pan = k.mesh([turn(CHROME, [[0, 0.004], [0.080, 0.006], [0.104, 0.022], [0.112, 0.072], [0.138, 0.080], [0.140, 0.074], [0.118, 0.066], [0.110, 0.016], [0.084, -0.002], [0, -0.004]], 16, 0, 0, 0, 0, 0, 0, 1, 1, 1.10), part(new THREE.BoxGeometry(0.150, 0.010, 0.100), CHROME, 0, 0.076, -0.185), part(new THREE.CylinderGeometry(0.075, 0.075, 0.010, 14), CHROME, 0, 0.076, -0.228), turn(0xa9b2b6, [[0, 0.007], [0.076, 0.010]], 14, 0, 0, 0, 0, 0, 0, 1, 1, 1.10)], true);
    k.soft(195); k.fx(24); k.dx = k.dz = 0; k.m = {}; k.r = {}; k.q0 = new THREE.Quaternion(); k.h = [0, 0, 0, 0, 0, 0, 0];
  },
  step(k, b, s) {
    const S = k.S, F = k.F, H = J.hips.p, near = panNear(), W = s.go && s.go.w ? s.go : null, way = W ? ss(0, 1, W.w) : 0, vx0 = W ? W.x * way / J.s : 0, vz0 = W ? W.z * way / J.s : 0, o = mopAt(b, H[0], H[1], H[2], J.V[AT.g] + J.V[AT.r + 1], J.k, k.m), m = k.mop, len = mopLen();
    const dst = (...r) => dustAt(F, W, ...r);
    m.position.set(o.x, o.y, o.z); m.scale.set(1, len, 1); _u.set(o.ux, o.uy, o.uz);
    const yaw = Math.atan2(-o.ux, -o.uz), pit = Math.atan2(Math.hypot(o.ux, o.uz), o.uy); m.quaternion.setFromEuler(_e.set(-pit, yaw, 0, 'YXZ'));
    const L = (x, y, z) => { _p.set(x, y * len, z).applyQuaternion(m.quaternion).add(m.position); return _p; };
    S.begin(); F.begin();
    // the mane: a row of cloth strands along the neck, always a little behind
    const dt = Math.min(0.05, s.dt), h = k.h, vx = (o.x + o.ux * 0.6 - h[0]) / Math.max(dt, 0.008), vy = (o.y + o.uy * 0.6 - h[1]) / Math.max(dt, 0.008), vz = (o.z + o.uz * 0.6 - h[2]) / Math.max(dt, 0.008); h[0] = o.x + o.ux * 0.6; h[1] = o.y + o.uy * 0.6; h[2] = o.z + o.uz * 0.6;
    if (h[3] && dt > 0.001) { const e = 1 - Math.exp(-9 * dt), c = (v) => Math.max(-1.6, Math.min(1.6, v)); h[4] += (c(vx) - h[4]) * e; h[5] += (c(vy) - h[5]) * e; h[6] += (c(vz) - h[6]) * e; } else if (!h[3]) { h[3] = 1; h[4] = h[5] = h[6] = 0; }
    const gx = W ? clip(vx0 - W.turn * 0.55, 3.2) * 0.050 : 0, gz = W ? clip(vz0, 3.2) * 0.050 : 0;                // the wind of the way in the mane; in a curve it swings out
    for (let i = 0; i < 22; i++) {
      const sd = i % 2 ? 1 : -1, y = 0.758 - 0.0125 * i, p = L(sd * 0.014, y, i < 6 ? -0.010 - 0.014 * (5 - i) : 0.036 - 0.0015 * i), x0 = p.x, y0 = p.y, z0 = p.z, ln = (i < 6 ? 0.045 : 0.20) + 0.06 * hash(i + 3), c = i % 3 ? MOPC : MOPD, w = 0.0095;
      const sx = cos(yaw) * sd, sz = -sin(yaw) * sd, bx = sin(yaw), bz = cos(yaw);
      for (let j = 0; j < 5; j++) { const u = j / 4, out = (i < 6 ? 0.045 : 0.068) * sin(u * 1.9) + 0.016 * hash(i), a = j * 3; BUF[a] = x0 + sx * out + bx * 0.030 * u - h[4] * 0.045 * u * u; BUF[a + 1] = y0 + 0.034 * sin(u * PI) - ln * u * u * 0.95 - h[5] * 0.050 * u * u; BUF[a + 2] = z0 + sz * out + bz * 0.030 * u - h[6] * 0.045 * u * u; if (way) { const f = u * u * way * (0.85 + 0.15 * sin(b * TAU + i)); BUF[a] -= gx * f; BUF[a + 1] += 0.045 * f * Math.min(1, Math.hypot(gx, gz) * 9); BUF[a + 2] -= gz * f; } }
      S.tube(BUF, 5, w, c, 0.93);
    }
    // the loop of drip tube
    const R = J.hR, rr = 0.38 * (near < 1 ? Math.max(0.62, near) : 1), top = Math.min(2.20, 2.25 / J.s); on(R, 0, -0.035, -0.020); const hx = v3[0], hy = v3[1], hz = v3[2];
    ropeAt(b, k.r); const P = k.r, grow = ss(8.75, 9.35, b);
    if (b > 8.75 && b < 13.45) {
      const q = (b - 9) * TAU, fly = c01((b - 12.93) / 0.47), f2 = fly * fly * (3 - 2 * fly), r = mix(rr * grow, 0.150, f2), cx = mix(hx * 0.35 - 0.02 * cos(q), P.x, f2), cy = mix(mix(hy, Math.min(top, hy + 0.13), grow), 0.075, fly) + 0.42 * near * fly * (1 - fly), cz = mix(hz * 0.35 + 0.02 * sin(q), P.z, f2), tl = 0.13 * (1 - f2);
      for (let i = 0; i <= RING; i++) { const a = i / RING * TAU + q, w = 0.018 * sin(a * 3 + b * 5) * (1 - f2); BUF[i * 3] = cx + cos(a) * r; BUF[i * 3 + 1] = cy + tl * sin(a - q * 0.98) * r / 0.38 + w; BUF[i * 3 + 2] = cz - sin(a) * r; }
      const kx = BUF[0], ky = BUF[1], kz = BUF[2]; S.tube(BUF, RING + 1, 0.0075, TUBE, 0.86);
      const e = hang(hx, hy, hz, kx, ky, kz, 0.03 + 0.25 * fly * (1 - fly), 8); S.tube(e, 8, 0.0070, TUBE, 0.86);
      if (fly === 0 && b > 9.2) for (let i = 0; i < 4; i++) { const a = q - 0.35 - i * 0.28; F.spot(cx + cos(a) * r, cy + 0.02, cz - sin(a) * r, 0.045 - 0.007 * i, [0.80, 0.95, 0.92], 0.16 - 0.035 * i, 0); }
    } else if (b >= 13.45 && b < 18) {
      const up = c01((b - 17) / 0.94), lk = J.hL; let ax = P.hx, ay = P.hy, az = P.hz, slack = 0.35 * (1 - ss(13.5, 13.95, b)) + 0.05 * ss(16.3, 16.9, b), th = 0.0075 * (1 - ss(17.4, 17.95, b)); const w = win(13.55, 13.95, 16.65, 17.0, b);
      { const n = lk.p[2] > R.p[2] ? lk.p : R.p, u = c01((az - n[2] - 0.05) / Math.max(0.1, az - P.z)); ax = mix(ax, P.x, u); ay = mix(ay, P.y, u); az = mix(az, P.z, u); }      // (it ends a thumb behind the rear hand)
      ax = mix(hx, ax, w); ay = mix(hy, ay, w); az = mix(hz, az, w);
      const pn = panAt(b, k, s, near);
      if (th > 0.0004) {
        if (up <= 0) { for (let i = 0; i <= RING; i++) { const a = i / RING * TAU; BUF[i * 3] = P.x + cos(a) * 0.128; BUF[i * 3 + 1] = 0.075 + 0.02 * sin(a * 2); BUF[i * 3 + 2] = pn[2] - sin(a) * 0.140; } S.tube(BUF, RING + 1, th, TUBE, 0.86); S.tube(hang(ax, ay, az, P.x, 0.090, pn[2] + 0.13, slack, 10), 10, th, TUBE, 0.86); }
        else { const y = Math.max(0.02, pn[1] - 0.05 - 0.9 * up); S.tube(hang(hx, hy, hz, mix(P.x, 0.26, up), Math.max(0.03, y * (1 - up)), mix(P.z, -0.30, up), 0.25, 10), 10, th, TUBE, 0.86); }
        if (w > 0.5) S.tube(hang(ax, ay, az, ax + 0.10, Math.max(0.35, ay - 0.45), az + 0.10, 0.06, 6), 6, th, TUBE, 0.86);
      }
    }
    // the pan; once it has fallen off it stays behind
    behind(k, s.go, 0, 0.5 * near, b >= 22.75);
    const pn = panAt(b, k, s, near); k.pan.visible = pn[3] > 0.02;
    if (k.pan.visible) { k.pan.position.set(pn[0], pn[1], pn[2]); k.pan.scale.setScalar(pn[3]); }
    S.end();
    dst(b, 12.80, s.spb, P.x, 0, -0.87 * near, 4, 0.14, DUST, 2, 0.35); dst(b, 13.02, s.spb, 0.17, 0, -0.34, 3, 0.12, DUST, 5, 0.3); for (const n of [15, 16]) { dst(b, n, s.spb, 0.17, 0, -0.40, 4, 0.16, DUST, n, 0.45); dst(b, n, s.spb, -0.17, 0, 0.05, 3, 0.14, DUST, n + 4, 0.35); }
    if (way > 0.3 && W.v > 1) for (let i = 0; i < 2; i++) { const n = Math.floor(b) - i; dst(b, n, s.spb, n > 8 && n < 17 ? 0.1 : -0.1, 0, -0.10, 2, 0.13, DUST, n * 3, 0.26 * way); }
    const c = J.head.p; spark(F, b, 18.0, s.spb, c[0] + 0.10, c[1] + 0.24, c[2] - 0.12, 0.13); spark(F, b, 20.05, s.spb, c[0] + 0.03, c[1] + 0.20, c[2] - 0.24, 0.10); dst(b, 22.98, s.spb, 0.14, 0, -0.05, 5, 0.24, DUST, 8, 0.5); dst(b, 23.5, s.spb, -0.05 + k.dx, 0, 0.42 * near + k.dz, 4, 0.18, DUST, 9, 0.4);
    F.end();
  },
};
const clip = (v, m) => (v > m ? m : v < -m ? -m : v);
/** What has been let go stays where it is in the world while its dancer goes on: k.dx, k.dz from the place (x, z) the table gives it. on: is it let go? */
function behind(k, W, x, z, on) {
  if (!W || !on) { k.dx = k.dz = 0; return; }
  const a = -W.turn * W.h, c = cos(a), q = sin(a), p = k.dx + x - W.x * W.h / J.s, r = k.dz + z - W.z * W.h / J.s; k.dx = p * c + r * q - x; k.dz = -p * q + r * c - z;
}
/** Dust in the kit's own frame stays where it was made. */
function dustAt(F, W, b, at, spb, x, y, z, ...r) { const t = (b - at) * spb; if (t >= 0 && t < 0.9) dust(F, b, at, spb, W ? x - W.x / J.s * t : x, y, W ? z - W.z / J.s * t : z, ...r); }
const MOPC = rgb(0xd9d4c4), MOPD = rgb(0xb9b3a2), TUBE = rgb(0xa9d8d2), PN = [0, 0, 0, 1];
/** Where the pan is and how it lies (its turn goes straight into the mesh). It lies open side up on the floor and open side down on the head. */
function panAt(b, k, s, near) {
  const q = k.pan.quaternion, P = k.r, fit = fitOf(s.ch), C0 = fit.crown[0] / J.s - (fit.crown[0] > 0.26 ? 0.095 : 0.070), C2 = Math.min(-0.012, fit.crown[1] / J.s * 0.7);
  PN[3] = ss(12.55, 12.80, b);
  if (b < 17) { PN[0] = P.x; PN[1] = 0.006 + 0.03 * Math.abs(sin((b - 12.6) * 9)) * Math.exp(-(b - 12.6) * 5); PN[2] = P.z; const j = b < 14 ? 0 : 0.10 * (hit9(b, 15) + hit9(b, 16)); PN[1] += j * 0.4; q.setFromEuler(_e.set(j * 1.5, 2.6, 0)); if (b < 12.5) PN[3] = 0; return PN; }
  // on the head: upside down, a little forward and to one side
  on(J.head, 0, C0 + 0.078, C2); const x = v3[0], y = v3[1], z = v3[2]; _q2.set(J.head.q[0], J.head.q[1], J.head.q[2], J.head.q[3]).multiply(_q.setFromEuler(_e.set(0.10, 0, PI + 0.07)));
  if (b < 18) { const u = (b - 17) / 1, v = c01(u), hgt = 2.02 - Math.max(0, J.s - 1) * 2.4; PN[0] = mix(P.x, x, v); PN[2] = mix(P.z, z, v); const y0 = 0.02; PN[1] = v < 0.62 ? mix(y0, hgt, 1 - (1 - v / 0.62) ** 2) : mix(hgt, y, ((v - 0.62) / 0.38) ** 2); q.setFromEuler(_e.set(-(TAU + PI) * v, 2.6 * (1 - v), 0)); _q.copy(q); q.slerp(_q2, ss(0.55, 1, v)); return PN; }
  const bump = b < 18.6 ? 0.012 * Math.exp(-(b - 18) * 6) * Math.abs(sin((b - 18) * 22)) : 0;
  if (b < 22.72) { PN[0] = x; PN[1] = y + bump; PN[2] = z; q.copy(_q2); const back = ss(21, 21.3, b) * 0.10; if (back) { on(J.head, 0, C0 + 0.078 - 0.02 * back, C2 + 0.35 * back); PN[0] = v3[0]; PN[1] = v3[1]; PN[2] = v3[2]; q.multiply(_q.setFromEuler(_e.set(back * 2.2, 0, 0))); } return PN; }
  // off behind, and rings on the floor
  const t = c01((b - 22.72) / 0.78), ring = Math.exp(-Math.max(0, b - 23.5) * 3.2), sp = (b - 23.5) * 15; on(J.head, 0, C0 + 0.07, C2 + 0.05);
  PN[0] = mix(v3[0], -0.06, t); PN[2] = mix(v3[2], 0.50 * near, t); PN[1] = Math.max(0.088, mix(k.offY = b < 22.8 ? v3[1] : k.offY || v3[1], 0.088, t * t)) + (b > 23.5 ? 0.030 * ring * Math.abs(sin(sp * 0.7)) : 0);
  q.setFromEuler(_e.set(0.2 + (TAU - 0.2) * t, 0.4 * t, PI)); if (t >= 1) q.setFromEuler(_e.set(0.20 * ring * sin(sp), 0.4, PI + 0.20 * ring * cos(sp)));
  PN[3] = 1 - ss(24.55, 24.95, b); PN[0] += k.dx; PN[2] += k.dz; return PN;
}
const hit9 = (b, n) => (b < n || b > n + 0.5 ? 0 : (1 - (b - n) / 0.5) ** 2 * Math.abs(sin((b - n) * 13)));

/* ------------------------------------------------------------------------------------------- a reflex hammer */
KITS.reflex = {
  build(k) {
    const g = [rod(CHROME, [0, 0, 0.055], [0, 0, -0.160], 0.0058, 7), rod(DARK, [0, 0, 0.062], [0, 0, -0.012], 0.0088, 8), part(new THREE.CylinderGeometry(0.0125, 0.034, 0.030, 3, 1), 0xe0641c, 0, -0.026, -0.172, PI, 0, 0, 1, 1, 0.62), part(new THREE.CylinderGeometry(0.034, 0.0125, 0.056, 3, 1), 0xe0641c, 0, 0.016, -0.172, PI, 0, 0, 1, 1, 0.62), rod(CHROME, [0, -0.012, -0.172], [0, 0.012, -0.172], 0.020, 10)];
    k.ham = k.mesh(g, true); k.fx(24); k.o = {}; k.f = [0, 0, 0];
  },
  step(k, b, s) {
    const o = hammerAt(b, k.o), m = k.ham, F = k.F, spb = s.spb; m.visible = o.k > 0.02; m.scale.setScalar(Math.max(0.01, o.k) * 1.12); put(m, J.hR, -0.010, -0.024, 0);
    if (o.fly) { on(J.hR, -0.010, -0.024, 0); const up = 2.08 - Math.max(0, J.s - 1) * 3.0 - v3[1], u = o.u; if (o.fly === 1 && b < 9.12) { k.f[0] = v3[0]; k.f[1] = v3[1]; k.f[2] = v3[2]; } const x = o.fly === 1 ? k.f[0] || v3[0] : v3[0], y0 = o.fly === 1 ? k.f[1] || v3[1] : v3[1], z = o.fly === 1 ? k.f[2] || v3[2] : v3[2]; m.position.set(x, Math.min(2.08 - Math.max(0, J.s - 1) * 3.0, y0 + (o.fly === 1 ? up * (1 - (1 - c01(u)) ** 2) : up * c01(u))), z); m.quaternion.multiply(_q.setFromEuler(_e.set(u * TAU * (o.fly === 1 ? 1.5 : 1), 0, 0))); }
    F.begin(); const big = !s.sm || s.sm.k > 0.75;
    for (const [n, a] of [[4, -1], [7, 1], [24, 1]]) if (b >= n && b < n + 0.6) { const x = m.position.x, y = m.position.y, z = m.position.z; rot(J.hR.q, 0, 0, -0.19); spark(F, b, n + 0.01, spb, x + v3[0], y + v3[1], z + v3[2] - 0.02, n === 24 ? 0.05 : 0.10, [1, 0.72, 0.42], 0.24); }
    // two streaks where the leg went
    if (big) for (const [n, sd] of [[5, -1], [7.98, 1]]) { const t = (b - n + 0.10) * spb; if (t > 0 && t < 0.22) { const a = 0.65 * (1 - t / 0.22), top = n < 6 ? 0.72 : 0.86, P = SP; for (const e of [0, 0.07]) for (let q = 0; q < 2; q++) { const u0 = q * 0.45, u1 = u0 + 0.45, at = (u, w, i) => { P[i] = sd * (0.10 + 0.5 * e); P[i + 1] = 0.40 - e + (top - 0.48) * u * u - w * 2; P[i + 2] = -0.42 - 0.34 * Math.sqrt(u) - e * 0.4 - w; }; at(u0, 0, 0); at(u1, 0, 3); at(u1, 0.012, 6); at(u0, 0.012, 9); F.raw(P, [0.95, 0.92, 0.80], a * u0 * 1.6, a * u1, 0); } } }
    spark(F, b, 23.03, spb, m.position.x, m.position.y, m.position.z - 0.03, 0.09);
    dust(F, b, 10, spb, 0, 0, 0, 5, 0.26, DUST, 3, 0.45); dust(F, b, 21.62, spb, 0, 0, 0, 6, 0.34, DUST, 6, 0.5); dust(F, b, 22, spb, 0.14, 0, -0.55 * (big ? 1 : 0.6), 3, 0.10, DUST, 8, 0.35);
    for (let n = 11; n < 17; n++) dust(F, b, n + 0.58, spb, n % 2 ? 0.08 : -0.08, 0, -0.05, 2, 0.12, DUST, n, 0.28);
    F.end();
  },
};

/* -------------------------------------------------------------------------------------------------- the pager */
KITS.sitcom = {
  build(k) {
    k.pager = k.mesh([box(0x23262b, 0.058, 0.040, 0.020, 0, 0, 0), box(0x7f927f, 0.036, 0.014, 0.003, -0.005, 0.007, -0.0105), box(0x3a3f46, 0.010, 0.050, 0.008, 0.012, 0.004, 0.012), box(0x4b5058, 0.007, 0.005, 0.003, -0.016, -0.011, -0.0105), box(0x4b5058, 0.007, 0.005, 0.003, -0.004, -0.011, -0.0105), box(0x6a1712, 0.009, 0.007, 0.005, 0.019, 0.013, -0.0105)]);
    k.pager.scale.setScalar(1.3); k.fx(8);
  },
  step(k, b, s) {
    const f = fitOf(s.ch), F = k.F, a = 0.95, x = f.belt[1] / J.s * 0.80, y = f.belt[0] / J.s, z = f.belt[2] / J.s * 0.72;
    put(k.pager, J.hips, x, y, z); k.pager.quaternion.multiply(_q.setFromEuler(_e.set(0, -a * 0.75, 0))); const jolt = (b > 12 && b < 12.9 ? sin(b * 130) * 0.0035 * (1 - ss(12.7, 12.9, b)) : 0); k.pager.position.y += jolt;
    F.begin();
    const on2 = b >= 12 && b < 12.28 ? 1 : b >= 12.5 && b < 12.80 ? 1 : 0; if (on2) { _p.set(0.025, 0.017, -0.026).applyQuaternion(k.pager.quaternion).add(k.pager.position); F.spot(_p.x, _p.y, _p.z, 0.075, [1.0, 0.13, 0.08], 0.85, 0); F.spot(_p.x, _p.y, _p.z, 0.022, [1.0, 0.55, 0.45], 1, 0); }
    on(J.head, 0.012, 0.012, f.lips / J.s - 0.012); spark(F, b, 10.03, s.spb, v3[0], v3[1], v3[2], 0.085, [1, 0.98, 0.90], 0.55);
    for (const [n, h] of [[5, J.hR], [6, J.hL], [14, J.hR], [15, J.hL]]) { on(h, 0, -0.06, -0.05); spark(F, b, n, s.spb, v3[0], v3[1], v3[2], 0.050, CREAMFX, 0.16); }
    F.end();
  },
};

/* ---------------------------------------------------------------------------------------------- clipboard and pen */
KITS.consult = {
  build(k) {
    const g = [box(0x8a6238, 0.225, 0.315, 0.008, 0, 0, 0), box(0xf0ecdf, 0.198, 0.272, 0.002, 0, -0.012, 0.0052), box(CHROME, 0.085, 0.026, 0.012, 0, 0.146, 0.008), rod(CHROME, [-0.03, 0.160, 0.008], [0.03, 0.160, 0.008], 0.006, 6)];
    for (let i = 0; i < 6; i++) g.push(box(0x8f949c, 0.150 - 0.03 * (i % 3), 0.004, 0.0012, -0.010 * (i % 3), 0.092 - i * 0.020, 0.0066)); g.push(box(0x2a3350, 0.150, 0.0022, 0.0012, 0, -0.060, 0.0066));
    k.board = k.mesh(g); k.pen = k.mesh([rod(0x1d2b52, [0, -0.060, 0], [0, 0.070, 0], 0.0048, 7), rod(BRASS, [0, -0.078, 0], [0, -0.060, 0], 0.0012, 6, 0.0046), rod(BRASS, [0, 0.060, 0], [0, 0.074, 0], 0.0053, 7)]);
    k.soft(28); k.S.thin = true; k.fx(12); k.o = {}; k.q1 = new THREE.Quaternion(); k.m4 = new THREE.Matrix4(); k.a = new THREE.Vector3(); k.b = new THREE.Vector3(); k.c = new THREE.Vector3(); k.dx = k.dz = 0;
  },
  step(k, b, s) {
    const B = k.board, F = k.F, S = k.S, near = s.sm ? s.sm.k : 1; F.begin(); S.begin(); behind(k, s.go, 0.23 * near, 0.44 * near, b > 11.02 && b < 12.6);
    B.visible = b > 7.45 && b < 12.4; k.pen.visible = b > 8.75 && b < 10.75;
    if (B.visible) {
      const R = J.hR.p, a = 0.72, o = k.o; o.x = R[0] - 0.045; o.y = R[1] + 0.045; o.z = R[2] - 0.035;                        // (the same as boardAt)
      const lay = mix(0.10, 0.72, ss(8.45, 8.95, b)), turnz = 0.35 * (1 - ss(8.4, 8.95, b)); k.q1.setFromEuler(_e.set(lay - PI / 2, 0, turnz, 'YXZ'));
      if (b < 8) { const u = c01((b - 7.45) / 0.55), top = Math.min(2.10, 2.12 / J.s); B.position.set(R[0] - 0.045, mix(top, R[1] + 0.030, u * u), R[2] - 0.035); B.quaternion.copy(k.q1).multiply(_q.setFromEuler(_e.set(0, (1 - u) * 2.4, 0))); B.scale.setScalar(ss(0, 0.25, u)); }
      else if (b < 11.02) { B.scale.setScalar(1); const w = ss(8.4, 8.95, b), fl = ss(10.6, 11.0, b); B.position.set(R[0] - 0.045, R[1] + mix(0.030, 0.045, w), R[2] - 0.035); B.quaternion.copy(k.q1); if (fl > 0) { put(k.pen, J.hR, 0, 0, 0); _q2.set(J.hR.q[0], J.hR.q[1], J.hR.q[2], J.hR.q[3]).multiply(_q.setFromEuler(_e.set(0, PI / 2, 0))); on(J.hR, -0.03, -0.14, -0.01); B.quaternion.slerp(_q2, fl); B.position.lerp(_p.set(v3[0], v3[1], v3[2]), fl); } k.p0 = k.p0 || new THREE.Vector3(); k.p0.copy(B.position); k.q0 = k.q0 || new THREE.Quaternion(); k.q0.copy(B.quaternion); }
      else {                                                                      // over the shoulder, spinning; it lands on 11.6 and slides
        const u = c01((b - 11.02) / 0.58), p0 = k.p0 || B.position, ex = 0.23 * near, ez = 0.44 * near, after = Math.max(0, b - 11.6), sl = 1 - Math.exp(-after * 5), top = Math.min(2.02, 2.05 / J.s);
        B.position.set(mix(p0.x, ex, u) + 0.05 * sl * near, u < 0.35 ? mix(p0.y, top, 1 - (1 - u / 0.35) ** 2) : mix(top, 0.030, ((u - 0.35) / 0.65) ** 2), mix(p0.z, ez, u) + 0.06 * sl * near); if (after) B.position.y = 0.012 + 0.05 * Math.exp(-after * 7) * Math.abs(sin(after * 16));
        _q2.setFromEuler(_e.set(-PI / 2, 0, 0.6)); if (u < 1) { B.quaternion.copy(k.q0 || k.q1).slerp(_q2, u).multiply(_q.setFromEuler(_e.set(0, 0, u * TAU * 2))).multiply(_q.setFromEuler(_e.set(sin(u * PI) * 2.2, 0, 0))); } else { B.quaternion.copy(_q2).multiply(_q.setFromEuler(_e.set(0.22 * Math.exp(-after * 7) * sin(after * 18), 0, 0))); }
        B.scale.setScalar(1 - ss(12.15, 12.4, b)); B.position.x += k.dx; B.position.z += k.dz;                 // (it stays where it falls)
      }
      if (b > 9 && b < 11) {                                                       // the signature: one huge loop, and a dot
        const ink = INKC, n = 14, end = c01((b - 9) / 0.78), at = (u) => { const p = penAt(9 + 0.78 * u); _p.set(p[0], p[1] - 0.030, 0.0095).applyQuaternion(B.quaternion).add(B.position); return [_p.x, _p.y, _p.z]; };
        for (let i = 0; i < n; i++) { const u0 = i / n, u1 = Math.min(end, (i + 1) / n); if (u1 <= u0) break; const p = at(u0), q = at(u1); _u.set(0, 0.0028, 0).applyQuaternion(B.quaternion); S.quad(p[0] - _u.x, p[1] - _u.y, p[2] - _u.z, q[0] - _u.x, q[1] - _u.y, q[2] - _u.z, q[0] + _u.x, q[1] + _u.y, q[2] + _u.z, p[0] + _u.x, p[1] + _u.y, p[2] + _u.z, ink); }
        if (b > 10.02) { const d = (x, y) => { _p.set(0.055 + x, -0.010 + y, 0.0095).applyQuaternion(B.quaternion).add(B.position); return [_p.x, _p.y, _p.z]; }; S.quad(...d(-0.005, -0.005), ...d(0.005, -0.005), ...d(0.005, 0.005), ...d(-0.005, 0.005), ink); }
      }
    }
    if (k.pen.visible) { on(J.hL, 0.012, -0.075, -0.030); k.pen.position.set(v3[0], v3[1], v3[2]); const p = penAt(b); _p.set(p[0], p[1] - 0.030, 0.012).applyQuaternion(B.quaternion).add(B.position); _u.set(v3[0] - _p.x, v3[1] - _p.y, v3[2] - _p.z).normalize(); if (b < 9 || b > 10.3) _u.lerp(UP, 0.4).normalize(); k.pen.quaternion.setFromUnitVectors(UP, _u); if (b > 8.95 && b < 10.3) k.pen.position.copy(_p).addScaledVector(_u, 0.078); k.pen.scale.setScalar(ss(8.75, 8.9, b) * (1 - ss(10.55, 10.75, b)) + 0.001); }
    S.end();
    spark(F, b, 8.0, s.spb, B.position.x, B.position.y + 0.03, B.position.z, 0.12); spark(F, b, 10.02, s.spb, B.position.x + 0.05, B.position.y + 0.02, B.position.z + 0.03, 0.07); dust(F, b, 11.6, s.spb, 0.23 * near + k.dx, 0, 0.44 * near + k.dz, 5, 0.22, DUST, 4, 0.45); dustAt(F, s.go, b, 15.0, s.spb, 0.15, 0, -0.38, 4, 0.14, DUST, 7, 0.4);
    F.end();
  },
};
const INKC = rgb(0x1b2a66);

/* ------------------------------------------------------------------------------------- a rubber glove full of air */
KITS.visit = {
  build(k) {
    const c = 0xb9dfe2, d = 0x9fcbd0, g = [ball(c, 0.075, 0, 0.115, 0, 1, 1.05, 0.72, 12, 8), turn(d, [[0, 0], [0.016, 0.000], [0.020, 0.010], [0.012, 0.022], [0.022, 0.034], [0.050, 0.060]], 10)];
    // four fingers and a thumb, fat ones
    for (let i = 0; i < 4; i++) { const a = -0.42 + i * 0.28, l = [0.075, 0.092, 0.090, 0.070][i], x = -0.048 + i * 0.032, y = 0.168 - Math.abs(i - 1.5) * 0.008; g.push(part(new THREE.CapsuleGeometry(0.0205, l, 2, 8), c, x + sin(a) * l * 0.55, y + cos(a) * l * 0.55, 0, 0, 0, -a)); }
    g.push(part(new THREE.CapsuleGeometry(0.0225, 0.055, 2, 8), c, 0.092, 0.122, 0, 0, 0, -1.05));
    k.glove = k.mesh(g, true); k.soft(24); k.fx(8); k.h = [0, 0, 0, 0, 0, 0, 0];
  },
  step(k, b, s) {
    const G1 = k.glove, S = k.S, F = k.F, h = k.h, dt = Math.min(0.05, s.dt); S.begin(); F.begin();
    const air = 0.16 + 0.42 * ss(11.98, 12.45, b) + 0.42 * ss(12.98, 13.45, b), full = b < 14 ? air : 1, cx = J.head.p[0], fade = (1 - 0.45 * ss(23.0, 24.9, b)) * (1 - ss(24.75, 25.05, b)), SZ = 1.02;
    G1.visible = b > 10.55 && b < 25.05; const R = J.hR; on(R, -0.004, -0.085, -0.040); const hx = v3[0], hy = v3[1], hz = v3[2];
    if (G1.visible) {
      if (b < 14.05) {
        // limp out of the pocket; then its neck is at the mouth and it stands up with every breath
        const up = ss(11.4, 11.75, b), big = ss(0.2, 0.7, air), lim = (1 - big); let x = hx, y = hy, z = hz;
        if (up > 0) { on(J.head, 0, -0.012 * 0, fitOf(s.ch).lips / J.s - 0.020); const w = up * (1 - ss(13.3, 13.65, b)); x = mix(x, v3[0], w); y = mix(y, v3[1], w); z = mix(z, v3[2], w); }
        G1.position.set(x, y, z); const wob = 0.10 * sin(b * 9) * (1 - lim); G1.quaternion.setFromEuler(_e.set(mix(-2.75, -1.05, big) + (b > 13.4 ? 0.75 * ss(13.4, 13.9, b) : 0) + wob * 0.4, 0, wob)); const w = mix(0.62, 1, big); G1.scale.set(SZ * mix(0.40, air, big) * w / 0.8 * 0.8, SZ * mix(0.62, air, big), SZ * mix(0.14, air, big));
        h[3] = 0;
      } else {
        // on its string: it follows the hand a little late
        const up = b > 22.18, top = Math.min(2.27, 2.27 / J.s) - 0.265 * SZ * (b > 22 ? fade : 1); let tx, ty, tz;
        const st = 0.30 * ss(14.05, 14.8, b) - 0.10 * win(14.2, 14.45, 14.7, 15.05, b), side = 0.20 * win(14.2, 14.5, 14.85, 15.2, b);      // (round the face, not across it)
        if (!up) { tx = hx * 0.94 + side; ty = Math.min(top, hy + st + 0.01); tz = hz * 0.94; } else { const u = c01((b - 22.18) / 2.6); const nr = s.sm ? s.sm.k : 1; tx = 0.24 + 0.04 * sin(b * 2.1); tz = (-0.52 - 0.22 * u) * nr + 0.03 * sin(b * 1.7); ty = mix(k.y1 || 1.7, top, ss(0, 1, u)); }
        if (!h[3]) { h[0] = tx; h[1] = ty; h[2] = tz; h[3] = 1; h[4] = h[5] = h[6] = 0; }
        const K = up ? 22 : 70, D = up ? 7 : 9; for (let i = 0; i < 2; i++) { const e = dt / 2; h[4] += ((tx - h[0]) * K - h[4] * D) * e; h[5] += ((ty - h[1]) * K - h[5] * D) * e; h[6] += ((tz - h[2]) * K - h[6] * D) * e; h[0] += h[4] * e; h[1] += h[5] * e; h[2] += h[6] * e; }
        h[1] = Math.min(h[1], top); if (!up) k.y1 = h[1]; const c = (v) => Math.max(-0.5, Math.min(0.5, v));
        G1.position.set(h[0], h[1], h[2]); const face = b > 14.5 && b < 17 ? 0 : 0.3 * sin(b * 0.9); G1.quaternion.setFromEuler(_e.set(c(-h[6] * 0.5), face, c(h[4] * 0.5) + 0.05 * sin(b * 3))); const sq = b < 14.4 ? 1 + 0.10 * sin((b - 14.05) * 26) * Math.exp(-(b - 14.05) * 9) : 1; G1.scale.set(SZ * sq * fade, SZ / sq * fade, SZ * fade); G1.visible = fade > 0.03;
        // the string: from the knot to the fingers, or hanging free
        const thin = 0.0026 * (fade > 0.1 ? 1 : 0), ex = up ? h[0] + 0.03 * sin(b * 4) : hx, ey = up ? h[1] - 0.30 * fade : hy, ez = up ? h[2] + 0.02 : hz;
        if (thin) { const l = Math.hypot(ex - h[0], ey - h[1], ez - h[2]), n = 9; hang(h[0], h[1] + 0.004, h[2], ex, ey, ez, Math.max(0, 0.31 - l) * (up ? 0 : 1), n); if (up) for (let i = 1; i < n; i++) BUF[i * 3] += 0.016 * sin(i * 0.9 + b * 5) * i / n; S.tube(BUF, n, thin, CREAM, 0.95); if (!up) S.tube(hang(hx, hy, hz, hx + 0.012, hy - 0.10, hz + 0.01, 0, 3), 3, thin, CREAM); }
      }
    }
    S.end();
    if (b > 11.9 && b < 13.5) for (const n of [12.0, 13.0]) { const t = (b - n) * s.spb; if (t > 0 && t < 0.3) { on(J.head, 0.075, 0, fitOf(s.ch).lips / J.s - 0.03 - t * 0.2); F.spot(v3[0], v3[1], v3[2], 0.02 + 0.10 * t, CREAMFX, 0.30 * (1 - t / 0.3), 0); } }
    spark(F, b, 14.0, s.spb, G1.position.x, G1.position.y + 0.02, G1.position.z, 0.07); spark(F, b, 15.05, s.spb, h[0] + 0.05, h[1] + 0.20, h[2] - 0.05, 0.08);
    F.end();
  },
};

/* ==================================================================================================== ANGELINA's five (CONTRACT9 7) */

const headOn = (x, y, z) => on(J.head, x, y, z);
const HORN = rgb(0x8f1526), HORNT = rgb(0xfaf0d8), WINE = rgb(0x5a0e1c), LIN = rgb(0xf3efe6), FEATHER = rgb(0xfbf8f1);
/** A horn into S: `at` its foot in the space of a joint, side ±1, `len` metres; out of the hair, out and in again. */
function horn(S, o, side, x, y, z, len, r) {
  if (len < 0.004) return; const N = 5, M = 6, at = (i, j) => { const t = i / N, a = j / M * TAU, q = r * (1 - t) ** 0.75 + 0.0006; on(o, side * (x + 0.45 * len * sin(t * 2.5) + cos(a) * q), y - 0.012 + (len + 0.012) * t, z - 0.10 * len * t + sin(a) * q); return [v3[0], v3[1], v3[2]]; };
  for (let i = 0; i < N; i++) { const c = [0, 1, 2].map((e) => mix(HORN[e], HORNT[e], ss(0.5, 0.9, i / (N - 1)))); for (let j = 0; j < M; j++) { const a = at(i, j), b = at(i, j + 1), d = at(i + 1, j), e = at(i + 1, j + 1); if (side > 0) S.quad(...a, ...d, ...e, ...b, c, false, 0.85 + 0.15 * cos(j)); else S.quad(...a, ...b, ...e, ...d, c, false, 0.85 + 0.15 * cos(j)); } }
}

/* --------------------------------------------------------------------- a kiss on its way (the horns lie on the floor: avatars.js makeShade) */
KITS.bless = {
  build(k) { k.fx(10); },
  step(k, b, s) {
    const F = k.F; F.begin();
    const u = (b - 14.05) / 1.15; if (u > 0 && u < 1) { headOn(0.07, -0.03, fitOf(s.ch).lips / J.s - 0.14); const e = 1 - (1 - u) ** 2, a = 0.95 * (1 - ss(0.6, 1, u)); for (let i = 0; i < 4; i++) { const w = Math.max(0, e - i * 0.07); F.spot(v3[0] + 0.16 * w + 0.03 * sin(w * 6), v3[1] + 0.14 * w + 0.03 * sin(w * 9), v3[2] - 0.05 - 0.34 * w, (0.050 - i * 0.009) * (0.6 + 0.6 * e), ROSE, a * (1 - i * 0.24), i ? 0 : 1, w * 2); } }
    dust(F, b, 5.05, s.spb, -0.05, 0, 0.10, 3, 0.12, DUST, 2, 0.22);
    F.end();
  },
};
const ROSE = [1.0, 0.36, 0.52];

/* --------------------------------------------------------------------------------- a bed table, a pillow, a blanket */
const PW = 9, PH = 7, PT = new Float32Array((PW + 1) * (PH + 1) * 3), PBT = new Float32Array((PW + 1) * (PH + 1) * 3), BL = new Float32Array(9 * 7 * 3), AXX = [1, 0, 0], AXZ = [0, 0, 1], AXN = [0, 1, 0], MID = [0, 0, 0], HEM = Object.assign((i, j) => j === 5, { c: CREAM });
KITS.bedside = {
  build(k) {
    const h = BED.h, wood = 0xc8b08a, edge = 0x8f7753;
    const g = [box(wood, 0.55, 0.016, 0.32, 0, h - 0.008, 0), box(edge, 0.562, 0.020, 0.332, 0, h - 0.021, 0), box(STEEL, 0.40, 0.022, 0.05, -0.05, h - 0.040, 0), rod(CHROME, [-0.225, 0.10, 0], [-0.225, h - 0.03, 0], 0.017, 9), rod(0xe4e0d4, [-0.225, 0.10, 0], [-0.225, 0.42, 0], 0.024, 9), box(0xd9d5c8, 0.045, 0.030, 0.30, -0.225, 0.085, 0), box(0xd9d5c8, 0.42, 0.024, 0.040, -0.02, 0.080, -0.13), box(0xd9d5c8, 0.42, 0.024, 0.040, -0.02, 0.080, 0.13)];
    for (const x of [-0.215, 0.175]) for (const z of [-0.13, 0.13]) g.push(tor(RUBBER, 0.022, 0.011, x, 0.033, z, 0, PI / 2, 0, 5, 10));
    k.table = k.mesh(g); k.soft(127); k.fx(12); k.o = {}; k.d = [0, 0, 0, 0];
  },
  step(k, b, s) {
    const S = k.S, F = k.F, spb = s.spb, less = !!(s.sm && s.sm.nt), P = pillowBed(b, less, k.o), hop = less ? 0 : tableHop(b); S.begin(); F.begin();
    k.table.visible = !less; k.table.position.set(0, hop, BED.z); k.table.rotation.z = hop * 0.55 * (b < 12.9 ? 1 : -1);
    // how it lies: in the arms against the cheek, or flat on the table
    const lay = less ? 1 : ss(2.50, 2.98, b) * (1 - ss(15.88, 16.05, b)), pop = b > 15.92 ? 1 + 0.22 * Math.exp(-(b - 15.98) * 4) * sin((b - 15.9) * 14) : 1;
    const q = J.chest.q, X = AXX, Z = AXZ, N = AXN, c = MID, rock = 0.10 * sin((b - 1) * PI);
    rot(q, cos(0.34 - rock), -sin(0.34 - rock), 0); X[0] = v3[0]; X[1] = v3[1]; X[2] = v3[2]; rot(q, sin(0.34 - rock), cos(0.34 - rock), 0.06); Z[0] = -v3[0]; Z[1] = -v3[1]; Z[2] = -v3[2];      // (its lower edge is the one that is nearer to her on the table)
    if (less) { const w = b < 9 ? 1 - ss(2.5, 2.95, b) : ss(15.9, 16.2, b); X[0] = mix(1, X[0], w); X[1] = mix(0, X[1], w); X[2] = mix(0, X[2], w); Z[0] = mix(0, Z[0], w); Z[1] = mix(0, Z[1], w); Z[2] = mix(1, Z[2], w); on(J.chest, -0.045, 0.085, -0.195); c[0] = mix(P.x, v3[0], w); c[1] = mix(P.y + 0.05, v3[1], w); c[2] = mix(P.z, v3[2], w); }
    else { X[0] = mix(X[0], 1, lay); X[1] *= 1 - lay; X[2] *= 1 - lay; Z[0] *= 1 - lay; Z[1] *= 1 - lay; Z[2] = mix(Z[2], 1, lay); on(J.chest, -0.045, 0.085, -0.195); c[0] = mix(v3[0], P.x, lay); c[1] = mix(v3[1], P.y + 0.05, lay) + 0.05 * sin(PI * lay) * (b < 9 ? 1 : 0.4); c[2] = mix(v3[2], P.z, lay); }
    let l = Math.hypot(...X); for (let i = 0; i < 3; i++) X[i] /= l; l = Z[0] * X[0] + Z[1] * X[1] + Z[2] * X[2]; for (let i = 0; i < 3; i++) Z[i] -= X[i] * l; l = Math.hypot(...Z); for (let i = 0; i < 3; i++) Z[i] /= l;
    N[0] = Z[1] * X[2] - Z[2] * X[1]; N[1] = Z[2] * X[0] - Z[0] * X[2]; N[2] = Z[0] * X[1] - Z[1] * X[0];
    // four blows, and what they leave: flat in the middle, a rim of down pushed outwards
    const D = k.d; let flat = 0; for (let i = 0; i < 4; i++) { const n = BLOWS[i][0]; D[i] = b < n - 0.03 || b > 15.95 ? 0 : (i === 3 ? 1 : 0.92) * ss(n - 0.03, n + 0.04, b); flat = Math.max(flat, D[i] * [0.35, 0.5, 0.6, 1][i]); }
    const HX = 0.215, HZ = less ? 0.13 : 0.145, H = 0.110 * mix(1, 0.42, flat) * pop, bed = 0.05;
    const pat = Math.max(1 - Math.abs(b - 5) / 0.16, 1 - Math.abs(b - 6) / 0.16, 0) * 0.16, pr = b > 14.35 && b < 15.9 ? 0.05 : 0;
    const top = (u, v) => { let t = H * Math.max(0, (1 - Math.abs(u) ** 3.2) * (1 - Math.abs(v) ** 3.2)) ** 0.42 * (1 - pat * (1 - u * u)); for (let i = 0; i < 4; i++) if (D[i]) { const dx = u - BLOWS[i][2] / HX * 0.95, dz = v - BLOWS[i][3] / HZ, g = Math.exp(-(dx * dx * 5.5 + dz * dz * 3.2)); t = mix(t, i === 3 ? 0.030 : 0.034, D[i] * g); } return Math.max(0.004, t) - pr * 0.1 * (1 - u * u); };
    const at = (u, v, h, A, o) => { const y = h - bed, w = 1 + 0.10 * flat + 0.03 * sin(u * 7 + v * 4) * flat - 0.05 * u * u * v * v, x = u * HX * w * (1 + 0.04 * (1 - v * v)), z = v * HZ * w; for (let i = 0; i < 3; i++) A[o + i] = c[i] + X[i] * x + Z[i] * z + N[i] * y; };
    for (let j = 0, o = 0; j <= PH; j++) for (let i = 0; i <= PW; i++, o += 3) { const u = i / PW * 2 - 1, v = j / PH * 2 - 1, e = i === 0 || i === PW || j === 0 || j === PH, t = e ? 0.030 : top(u, v); at(u, v, t, PT, o); at(u, v, e ? 0.030 : 0.030 - 0.028 * lay - (1 - lay) * 0.050 * ((1 - u ** 4) * (1 - v ** 4)) ** 0.5, PBT, o); }
    half(S, PT, PW, PH, LIN, false); half(S, PBT, PW, PH, LIN, true);
    // the little blanket: a folded strip on the near edge, over the pillow, pat, pat
    const un = ss(4.35, 4.95, b) * (1 - ss(15.62, 15.92, b)), bw = 8, bh = 6;
    if (lay > 0.98 || !less && b > 2.9 && b < 15.95) {
      const on1 = less ? un : 1; if (on1 > 0.02) {
        for (let j = 0, o = 0; j <= bh; j++) for (let i = 0; i <= bw; i++, o += 3) {
          const u = (i / bw * 2 - 1), f = j / bh, z = less ? mix(0.95, mix(0.95, -0.84, f), un) : mix(1.06, mix(1.10, -0.84, f), un), fold = (1 - un) * (0.010 + 0.004 * j), y = Math.abs(z) < 0.99 ? top(u * 0.98, z) : 0.012; at(u * 1.05, z, Math.max(fold, y * un) + 0.010 + 0.006 * un * u ** 4 + 0.003 * sin(u * 9 + j) * un - (Math.abs(u) > 0.99 ? 0.02 * un : 0), BL, o); }
        S.sheet(BL, bw, bh, MINT, HEM);
      }
    }
    // feathers
    for (const [n, m, sd] of [[12, 3, 1], [13.5, 4, 2], [14, 8, 3]]) for (let i = 0; i < m; i++) {
      const t = (b - n) * spb, life = 1.75 - (n - 12) * 0.25 + 0.35 * hash(i + sd * 9); if (t < 0 || t > life) continue;
      const a = hash(i * 3 + sd) * TAU, v = (0.16 + 0.24 * hash(i * 5 + sd)) * (s.sm ? 0.5 : 1), up = 0.45 + 0.55 * hash(i * 7 + sd), g = 1 - Math.exp(-t * 3), sw = 0.05 * sin(t * 5 + i), x = c[0] + cos(a) * v * g + sw, y = c[1] + 0.02 + up * g * 0.62 - 0.30 * t * t * 0.55 - 0.10 * t, z = c[2] + sin(a) * v * g * 0.7, r = 0.058 * Math.min(1, t * 10) * (1 - ss(life - 0.3, life, t)), w = t * 3 + i * 2, cx = cos(w), sx = sin(w), ti = 0.5 * sin(t * 4 + i);
      S.quad(x - r * cx, y - r * ti, z - r * sx, x + r * (0.3 * cx + 0.16 * sx), y + r * (0.3 * ti + 0.20), z + r * (0.3 * sx - 0.16 * cx), x + r * cx, y + r * ti, z + r * sx, x + r * (0.3 * cx - 0.16 * sx), y + r * (0.3 * ti - 0.16), z + r * (0.3 * sx + 0.16 * cx), FEATHER);
    }
    S.end();
    for (const [n] of BLOWS) dust(F, b, n, spb, c[0], c[1] - 0.02, c[2], n === 14 ? 6 : 3, n === 14 ? 0.34 : 0.22, CREAM, n * 2, n === 14 ? 0.5 : 0.35);
    spark(F, b, 16.02, spb, c[0] + 0.12, c[1] + 0.12, c[2] - 0.08, 0.08);
    F.end();
  },
};
/** One side of a closed sheet, smooth. */
function half(S, P, nx, ny, c, under) {
  const w = nx + 1, N = SN; for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const l = (j * w + Math.max(0, i - 1)) * 3, r = (j * w + Math.min(nx, i + 1)) * 3, u = (Math.max(0, j - 1) * w + i) * 3, d = (Math.min(ny, j + 1) * w + i) * 3, o = (j * w + i) * 3, ax = P[r] - P[l], ay = P[r + 1] - P[l + 1], az = P[r + 2] - P[l + 2], bx = P[d] - P[u], by = P[d + 1] - P[u + 1], bz = P[d + 2] - P[u + 2]; let x = by * az - bz * ay, y = bz * ax - bx * az, z = bx * ay - by * ax; const k = (under ? -1 : 1) / (Math.hypot(x, y, z) || 1); N[o] = x * k; N[o + 1] = y * k; N[o + 2] = z * k; }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { if (S.n >= S.max) return; const a = (j * w + i) * 3, d = a + w * 3, o = S.n++ * 12; QI[0] = a; QI[1] = under ? a + 3 : d; QI[2] = d + 3; QI[3] = under ? d : a + 3; for (let e = 0; e < 4; e++) for (let m = 0; m < 3; m++) { S.p[o + e * 3 + m] = P[QI[e] + m]; S.nn[o + e * 3 + m] = N[QI[e] + m] * 0.8 + (m === 1 ? 0.45 : 0); S.c[o + e * 3 + m] = c[m] * (under ? 0.90 : 1); } }
}

/* --------------------------------------------------------------------------------------- a halo on a wire, two horns */
KITS.halo = {
  build(k) {
    const R = HALO.r, g = 0xffcf4e;
    k.ring = k.mesh([tor(g, R, 0.0100, 0, 0, 0, PI / 2, 0, 0, 7, 24), ...bars(0xb9b2a0, 0.0028, [0, -0.002, R], [0, -0.030, R + 0.018], [0, -HALO.up - 0.02, R * 0.45])], true);
    k.soft(30); k.fx(10); k.o = {}; k.q1 = new THREE.Quaternion(); k.q2 = new THREE.Quaternion();
  },
  step(k, b, s) {
    const f = fitOf(s.ch), o = haloAt(b, f, J.s, k.o), S = k.S, F = k.F, m = k.ring, h = f.horn, spb = s.spb; S.begin(); F.begin();
    headOn(o.x, o.y, o.z); m.position.set(v3[0], v3[1], v3[2]); _q.set(J.head.q[0], J.head.q[1], J.head.q[2], J.head.q[3]); m.quaternion.copy(_q).multiply(_q2.setFromEuler(_e.set(o.rx, 0, o.rz)));
    if (o.inHand > 0) { const w = o.inHand, up = ss(3.1, 3.7, b) * (1 - ss(7.2, 7.75, b)), p = J.hR.p; _p.set(p[0] - HALO.r * 0.92, p[1] + 0.030 * up, p[2] - 0.012); m.position.lerp(_p, w); k.q1.setFromEuler(_e.set(1.05 * up, 0.12 * sin(b * PI) * win(4.8, 5, 7, 7.2, b), 0.10 * sin(b * TAU) * win(4.8, 5, 7, 7.2, b))); m.quaternion.slerp(k.q1, w); }
    m.visible = true;
    horn(S, J.head, 1, h[0] / J.s, h[1] / J.s, h[2] / J.s, h[3] / J.s * o.hr * (1 + 0.25 * bumpy(b, 10.94)), 0.0200); horn(S, J.head, -1, h[0] / J.s, h[1] / J.s, h[2] / J.s, h[3] / J.s * o.hl * (1 + 0.25 * bumpy(b, 14.04)), 0.0200);
    S.end();
    const x = m.position.x, y = m.position.y, z = m.position.z; F.spot(x, y, z, 0.20, [1.0, 0.80, 0.42], 0.16, 0);
    // a breath, a glint, a clink
    const u = (b - 3.98) / 0.55; if (u > 0 && u < 1) { headOn(0, 0, f.lips / J.s - 0.03); for (let i = 0; i < 2; i++) F.spot(mix(v3[0], x, u) + 0.02 * i, mix(v3[1], y, u) + 0.03 * u, mix(v3[2], z, u), 0.03 + 0.07 * u, CREAMFX, 0.35 * (1 - u), 0, i); }
    spark(F, b, 7.0, spb, x - 0.05, y + 0.08, z - 0.04, 0.12, GLINT, 0.36); spark(F, b, 8.0, spb, x + 0.08, y + 0.01, z - 0.08, 0.13, GLINT, 0.34); spark(F, b, 11.0, spb, x - 0.05, y + 0.06, z - 0.03, 0.10, GLINT, 0.24);
    F.end();
  },
};
const bumpy = (b, at) => (b < at ? 0 : Math.exp(-(b - at) * 7) * sin((b - at) * 18));

/* --------------------------------------------------------------------------------------------------- a small heart */
KITS.sugar = {
  build(k) {
    const sh = new THREE.Shape(); sh.moveTo(0, -0.95); sh.bezierCurveTo(-0.45, -0.55, -1.05, -0.10, -1.0, 0.38); sh.bezierCurveTo(-0.95, 0.90, -0.25, 0.95, 0, 0.42); sh.bezierCurveTo(0.25, 0.95, 0.95, 0.90, 1.0, 0.38); sh.bezierCurveTo(1.05, -0.10, 0.45, -0.55, 0, -0.95);
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.30, curveSegments: 4, bevelEnabled: true, bevelThickness: 0.14, bevelSize: 0.12, bevelSegments: 1, steps: 1 }); g.translate(0, 0, -0.15); if (!g.index) { const n = g.attributes.position.count, i = new Uint16Array(n); for (let q = 0; q < n; q++) i[q] = q; g.setIndex(new THREE.BufferAttribute(i, 1)); } g.userData.c = 0xf0567e;
    k.heart = k.mesh([g], true); k.fx(12);
  },
  step(k, b, s) {
    const m = k.heart, F = k.F, L = J.hL.p, R = J.hR.p; F.begin();
    // between the fingers from 15; off it goes on 16
    const x = (L[0] + R[0]) / 2, y = (L[1] + R[1]) / 2 + 0.095, z = Math.min(L[2], R[2]) - 0.050, u = (b - 16) / 0.98; let r = 0.054 * ss(14.92, 15.08, b) * (1 + 0.16 * bumpy(b, 15.05) * 2), px = x, py = y, pz = z, a = 0;
    if (u > 0) { const e = 1 - (1 - u) ** 2.2; px = x - 0.40 * e; py = Math.min(2.2 / J.s, y + 0.44 * e); pz = z + 0.14 * e; r = 0.054 * (1 + 0.55 * e) * (1 - ss(0.72, 1, u)); a = (1 - ss(0.55, 0.95, u)); }
    m.visible = b > 14.92 && b < 16.98 && r > 0.001; if (m.visible) { m.position.set(px, py, pz); m.scale.setScalar(r); m.rotation.set(0.05, 0.35 * sin(b * 3), 0.12 * sin(b * 5)); }
    if (u > 0.02 && a > 0) { const P = SP, w = 0.018, y0 = mix(y, py, 0.15); P[0] = px * 0.4 + x * 0.6 - w * 0.3; P[1] = y0; P[2] = pz; P[3] = px - w; P[4] = py - r; P[5] = pz; P[6] = px + w; P[7] = py - r; P[8] = pz; P[9] = px * 0.4 + x * 0.6 + w * 0.3; P[10] = y0; P[11] = pz; F.raw(P, ROSE, 0, 0.55 * a, 3); }
    spark(F, b, 16.0, s.spb, x, y, z, 0.12, ROSE, 0.26);
    // two steady points
    const e = s.ch.body && s.ch.body.x && s.ch.body.x.eyeL; if (e && b > 16.97 && b < 18.97) for (const n of ['eyeL', 'eyeR']) { const p = s.ch.body.x[n].position; headOn(p.x / J.s, p.y / J.s - 0.002, (p.z - 0.024) / J.s); F.spot(v3[0], v3[1], v3[2], 0.026, [1.0, 0.05, 0.03], 0.75, 0); F.spot(v3[0], v3[1], v3[2], 0.0075, [1.0, 0.42, 0.30], 1, 0); }
    dust(F, b, 17.02, s.spb, 0, 0, 0, 4, 0.34, DUST, 4, 0.25);
    F.end();
  },
};

/* ------------------------------------------------------------------------------------------------- seven flowers */
const BLOOM = [0xf6d24a, 0xf27fa0, 0xffffff, 0xf0607a, 0xc79be8, 0xffb27a, 0xf59ab8].map(rgb), LEAF = rgb(0x4f9a4c), LEAFD = rgb(0x8a8040), BROWN = rgb(0x9c7440), PAPER = rgb(0xe6c6d2), PAPERD = rgb(0xd49fb4), YOLK = rgb(0xd9a02c), YOLKD = rgb(0x4e3a20), mixc = (a, b, u) => [mix(a[0], b[0], u), mix(a[1], b[1], u), mix(a[2], b[2], u)];
KITS.getwell = {
  build(k) { k.soft(196); k.S.thin = true; k.fx(8); k.o = {}; k.h = [0, 0, 0, 0]; },
  step(k, b, s) {
    const S = k.S, F = k.F, o = bunchOf(b, J.hR, 1, k.o), p = [0, 0, 0], q = [0, 0, 0]; S.begin(); F.begin();
    if (b >= 13 && b < 14) { const w = Math.exp(-((b - 13) % 0.5) * 9) * sin((b - 13) % 0.5 * 30) * 0.30; o.ux += w; const l = Math.hypot(o.ux, o.uy, o.uz); o.ux /= l; o.uy /= l; o.uz /= l; }
    // two directions square to it
    let ax = 1 - o.ux * o.ux, ay = -o.ux * o.uy, az = -o.ux * o.uz; let l = Math.hypot(ax, ay, az) || 1; ax /= l; ay /= l; az /= l; const cx = o.uy * az - o.uz * ay, cy = o.uz * ax - o.ux * az, cz = o.ux * ay - o.uy * ax;
    // the paper: a cone open in front, its point under the fist
    const cone = (a, t, r) => [o.x + o.ux * t + (ax * cos(a) + cx * sin(a)) * r, o.y + o.uy * t + (ay * cos(a) + cy * sin(a)) * r, o.z + o.uz * t + (az * cos(a) + cz * sin(a)) * r], K = 9, a0 = 0.35;
    for (let i = 0; i < K; i++) { const u = a0 + i / K * (TAU - 0.0), v = a0 + (i + 1) / K * TAU, z0 = 0.080 + 0.018 * cos(u * 3), z1 = 0.080 + 0.018 * cos(v * 3); S.quad(...cone(u, -0.085, 0.014), ...cone(v, -0.085, 0.014), ...cone(v, 0.02, 0.030), ...cone(u, 0.02, 0.030), PAPERD); S.quad(...cone(u, 0.02, 0.030), ...cone(v, 0.02, 0.030), ...cone(v, z1, 0.070), ...cone(u, z0, 0.070), PAPER, true, i % 2 ? 1 : 0.93); }
    for (let i = 0; i < 7; i++) {
      const w = wilt(b, i), dead = b < 9.9 ? 0 : b > 16.4 ? w : ss(10.0 + (i ? 0.75 + 0.14 * i : 0.1), 11.9 + 0.06 * i, b), n = 7;
      for (let j = 0; j < n; j++) { stemAt(b, o, i, p, j / (n - 1)); BUF[j * 3] = p[0]; BUF[j * 3 + 1] = p[1]; BUF[j * 3 + 2] = p[2]; } S.tube(BUF, n, 0.0040, mixc(LEAF, LEAFD, dead), 0.9);
      // the way the head looks
      const e = (n - 1) * 3; let nx = BUF[e] - BUF[e - 3], ny = BUF[e + 1] - BUF[e - 2], nz = BUF[e + 2] - BUF[e - 1]; l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l; if (!w) { nz -= 0.55; l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l; }
      let rx = -nz, ry = 0, rz = nx; if (Math.abs(ny) > 0.95) { rx = 1; rz = 0; } l = Math.hypot(rx, ry, rz) || 1; rx /= l; rz /= l; const tx = ny * rz - nz * ry, ty = nz * rx - nx * rz, tz = nx * ry - ny * rx, X = BUF[e], Y = BUF[e + 1], Z = BUF[e + 2];
      const col = mixc(BLOOM[i], BROWN, dead * 0.85), R = (i ? 0.056 : 0.064) * (1 - 0.18 * dead), up = mix(0.10, -0.55, dead), N = 6, gone = i === 1 ? (b > 10.5 && b < 16.7) : i === 3 ? (b > 11 && b < 16.7) : i === 5 ? (b > 11.5 && b < 16.7) : i === 0 ? (b > 14.0 && b < 16.7) : false;
      const at = (a, r, h, out) => { const c = cos(a) * r, d = sin(a) * r; out[0] = X + rx * c + tx * d + nx * h; out[1] = Y + ry * c + ty * d + ny * h; out[2] = Z + rz * c + tz * d + nz * h; return out; };
      for (let j = 0; j < N; j++) { if (gone && j === 0) continue; const a = j * TAU / N + i, A = at(a, 0.006, 0.002, [0, 0, 0]), B = at(a - 0.50, R * 0.72, R * up * 0.7, [0, 0, 0]), C = at(a, R, R * up, [0, 0, 0]), D = at(a + 0.50, R * 0.72, R * up * 0.7, [0, 0, 0]); S.quad(...A, ...B, ...C, ...D, col, true, j % 2 ? 1 : 0.9); }
      { const A = at(0, 0.013, 0.008, [0, 0, 0]), B = at(PI / 2, 0.013, 0.008, [0, 0, 0]), C = at(PI, 0.013, 0.008, [0, 0, 0]), D = at(-PI / 2, 0.013, 0.008, [0, 0, 0]); S.quad(...A, ...B, ...C, ...D, mixc(i === 0 ? WINE : YOLK, YOLKD, dead), true); }
      if (i % 2) { stemAt(b, o, i, p, 0.60); stemAt(b, o, i, q, 0.86); const d = (i - 3.5) * 0.012; S.quad(p[0], p[1], p[2], (p[0] + q[0]) / 2 + 0.018, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2 - 0.01, q[0] + d + 0.02, q[1] + 0.005, q[2] - 0.03, (p[0] + q[0]) / 2 - 0.006, (p[1] + q[1]) / 2 + 0.01, (p[2] + q[2]) / 2 - 0.02, mixc(LEAF, LEAFD, dead)); }
    }
    // four petals
    [[10.5, 1], [11, 3], [11.5, 5], [14.0, 0]].forEach(([n, i], j) => {
      const t = (b - n) * s.spb; if (t < 0 || t > 1.75) return; stemAt(n, o, i, p); const y = Math.max(0.012, p[1] - 0.02 - 0.55 * t - 0.12 * t * t), down = y <= 0.013, g = 0.034 * (1 - ss(1.4, 1.75, t)), sw = down ? 0 : 0.045 * sin(t * 5 + j), x = p[0] + sw + (j - 1.5) * 0.03, z = p[2] - 0.04, ti = down ? 0 : 0.8 * cos(t * 5 + j), c = mixc(BLOOM[i], BROWN, 0.45);
      S.quad(x - g, y - g * ti * 0.6, z, x, y, z - g * 0.6, x + g, y + g * ti * 0.6, z, x, y + 0.002, z + g * 0.6, c);
    });
    S.end();
    stemAt(b, o, 0, p); spark(F, b, 4.0, s.spb, p[0] + 0.05, p[1] + 0.03, p[2] - 0.05, 0.13, GLINT, 0.34); const u = (b - 7.3) / 1; if (u > 0 && u < 1) for (let i = 0; i < 3; i++) F.spot(p[0] + 0.05 * (i - 1), p[1] + 0.02 + 0.12 * u, p[2], 0.03, ROSE, 0.35 * sin(u * PI), 0, i);
    F.end();
  },
};

/* =================================================================================================== the pool */

const pool = [];
class Kit {
  constructor(id) {
    this.id = id; this.group = new THREE.Group(); this.group.name = 'emote:' + id; this.meshes = []; this.S = null; this.F = null; this.dead = 0;
    KITS[id].build(this);
    if (!this.F) this.fx(8);
  }
  _add(g, m, name) { const q = new THREE.Mesh(g, m); q.name = name; q.castShadow = false; q.receiveShadow = m !== mats().fx; q.frustumCulled = false; q.raycast = () => {}; this.group.add(q); this.meshes.push(q); return q; }
  mesh(list, shiny = false) { const m = mats(); return this._add(bake(list), shiny ? m.shiny : m.solid, 'emote:part'); }
  soft(n) { this.S = new Soft(n * 2); this.S.thin = /surf|flip|statue/.test(this.id); this._add(this.S.g, mats().solid, 'emote:soft'); }
  fx(n) { this.F = new Fx(n); const q = this._add(this.F.g, mats().fx, 'emote:fx'); q.renderOrder = 8; }
  /** in: 0 … 1 how much of it is there */
  step(b, s, k = 1) {
    this.F.face(this.group); KITS[this.id].step(this, b, s);
    // built for one body, worn by all: the whole of it is as much bigger or smaller as the dancer, from the floor up
    const g = this.group, z = this._z = J.s; if (g.position.x !== J.ox || g.position.z !== J.oz || g.rotation.y !== J.turn) { g.position.set(J.ox, 0, J.oz); g.rotation.y = J.turn; }
    if (k * z !== this._k) { this._k = k * z; g.scale.setScalar(Math.max(0.001, k * z)); }
  }
  shrink(k) { this.group.scale.setScalar((this._z || 1) * k); this._k = -1; }
  /** Everything goes; a breath of dust stays for `t` (0 … 1). */
  puff(t) {
    for (const m of this.meshes) m.visible = m.name === 'emote:fx';
    this.group.scale.setScalar(this._z || 1); this._k = -1;
    const F = this.F; F.face(this.group); F.begin(); const o = 1 - (1 - t) ** 3;
    for (let i = 0; i < Math.min(F.max, 8); i++) { const a = i * 2.4 + 0.5, r = 0.18 + 0.30 * o; F.spot(cos(a) * r, 0.18 + 0.17 * i + 0.10 * o, sin(a) * r - 0.12, 0.09 + 0.15 * o, DUST, 0.42 * (1 - t) ** 1.5, 0, i); }
    F.end();
  }
  reset() { for (const m of this.meshes) m.visible = true; if (this.H) { this.H[0][3] = this.H[1][3] = 0; } if (this.h) this.h[3] = 0; this.sw = this.sv = this.a = this.v = this.sl = this.slv = 0; this._k = -1; }
}
/** A kit for this emote, from the pool. */
export function takeProps(id) {
  if (!KITS[id]) return null;
  const i = pool.findIndex((k) => k.id === id), k = i >= 0 ? pool.splice(i, 1)[0] : new Kit(id);
  k.reset(); return k;
}
/** One lying ready, if there is none. */
export function readyProps(id) { if (KITS[id] && !pool.some((k) => k.id === id)) freeProps(new Kit(id)); }
export function freeProps(k) {
  if (!k) return;
  k.group.removeFromParent();
  if (pool.includes(k)) return;
  pool.push(k);                                                                  // the last ones used stay, eight of them, two of a kind at most
  let same = 0; for (let i = pool.length; i--;) if (pool[i].id === k.id && ++same > 2) drop(i);
  while (pool.length > 8) drop(0);
}
const drop = (i) => { const [k] = pool.splice(i, 1); for (const m of k.meshes) m.geometry.dispose(); };
/** Triangles and draw calls of one kit (tests). */
export function weigh(id) { const k = takeProps(id); let tri = 0; for (const m of k.meshes) tri += m.geometry.index.count / 3; const r = { id, draws: k.meshes.length, tri }; freeProps(k); return r; }
