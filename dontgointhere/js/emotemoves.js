// emotemoves.js — how the emotes move. Poses only: no three.js, no sound, no props (emoteprops.js), no game (emotes.js).
//
// A move is a table of keys on the beat (beat 1 = time 0, as in design/CONTRACT7 4) plus two small functions: `pre` changes
// the channels (bounce, wobble, circles), `post` puts hands onto things. A pose is a pure function of time.
//
// Lengths are in body units (1 = the body without its head, about the body's height); arms are in CHEST space, `out` is away
// from the body on both sides; feet are in STAGE space (the character's group: x right, z back, front = -z), signed x and yaw.
//   h hips [x, y, z] from standing   r hips turn [x, y, z]   b bend of the back   n neck and head (x + = up, y + = left)
//   L R wrist [out, y, z]   Lq Rq [pronation, wrist flex, wrist to the thumb]   Lp Rp where the elbow points [out, y, z]
//   Lf Rf foot [x, height, z]   Lt Rt foot [pitch, yaw, roll]   kn knees out [left, right]   ku knees up
//   g the whole trunk on the stage [yaw, x, y, z]   s shoulders up [left, right]   lk looks at the one who watches   br breath
// Every body can do every move: body units fit by themselves, and what is in metres (props, and the places hands take on them)
// was built for one body (`unit` of a move) and is scaled to the dancer (SC). Where there is little room a move gets smaller: sizeFor.
// A move with a `go(b, spb, G, w)` can be done on the way (emotedata.js says that it may): after the table and `pre` it changes the channels for a body
// that travels. G is what emotes.js knows of the way: v m/s, x z the same in the dancer's own frame (front = -z), turn rad/s (+ = to the left), free = metres
// in front of the chest, w = 0 on the spot … 1 under way. `under(b, spb, G, w, steps)` is the footwork: a foot that stands stays where it stands, whatever the
// speed. Post, faces, hands go on as always. `steps(was, b)` says which foot has just come down, for the ear.
// Key flags: 'x' = arrives at full speed, stops dead, shivers a little; otherwise curves are smooth and never overshoot.

import { handOnHair, POSE } from './still_tendha.js';
import { FIT } from './avatars.js';

const PI = Math.PI, TAU = PI * 2, sin = Math.sin, cos = Math.cos, abs = Math.abs;
const c01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ss = (a, b, v) => { const t = c01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
/** 0 before a, 1 between b and c, 0 after d. */
const win = (a, b, c, d, v) => ss(a, b, v) * (1 - ss(c, d, v));
const mix = (a, b, t) => a + (b - a) * t;
export { ss, win, mix, c01 };

const CHAN = {
  h: [0, 0, 0], r: [0, 0, 0], b: [0, 0, 0], n: [0, 0, 0],
  L: [0.125, -0.232, -0.025], R: [0.125, -0.232, -0.025], Lq: [0.1, 0.1, 0], Rq: [0.1, 0.1, 0], Lp: [0.5, -0.3, 1], Rp: [0.5, -0.3, 1],
  Lf: [-0.058, 0, 0], Rf: [0.058, 0, 0], Lt: [0, 0.11, 0], Rt: [0, -0.11, 0], Lw: [0, 0], Rw: [0, 0], kn: [0.1, 0.1], ku: [0, 0],
  g: [0, 0, 0, 0], s: [0, 0], lk: [0], br: [0],
};
const O = {}; let NC = 0; const DEF = [], LAG = [];
for (const n in CHAN) { O[n] = NC; for (const v of CHAN[n]) { DEF.push(v); LAG.push({ b: 0.025, n: 0.05, Lq: 0.035, Rq: 0.035 }[n] || 0); NC++; } }
export const AT = O;

/* ------------------------------------------------------------------------------------------------ the curves */

/** keys [[beat, { channel: [values or null] }, flag]] → one curve per number, periodic in `beats` (unless a key stands at the very end). */
function compile(keys, beats) {
  const cur = Array.from({ length: NC }, () => []);
  for (const [b, o, flag] of keys) for (const n in o) {
    if (!(n in O)) throw new Error('no channel ' + n);
    const v = Array.isArray(o[n]) ? o[n] : [o[n]];
    v.forEach((x, i) => { if (x != null) cur[O[n] + i].push([b, x, flag === 'x' ? 1 : 0]); });
  }
  return cur.map((k, c) => {
    k.sort((p, q) => p[0] - q[0]);
    for (let i = k.length - 1; i > 0; i--) if (abs(k[i][0] - k[i - 1][0]) < 1e-6) k.splice(i - 1, 1);     // the later line of the table wins
    if (!k.length) return null;
    const end = k[k.length - 1][0] >= beats + 1 - 1e-6, m = k.length;
    const prev = (i) => (i > 0 ? k[i - 1] : end ? null : [k[m - 1][0] - beats, k[m - 1][1], k[m - 1][2]]);
    const next = (i) => (i < m - 1 ? k[i + 1] : end ? null : [k[0][0] + beats, k[0][1], k[0][2]]);
    const T = [], V = [], IN = [], OUT = [], X = [];
    const add = (i, off) => {
      const p = prev(i), q = next(i), [t, v, x] = k[i];
      const a = p && t - p[0] > 1e-6 ? (v - p[1]) / (t - p[0]) : 0, b = q && q[0] - t > 1e-6 ? (q[1] - v) / (q[0] - t) : 0;
      let m0 = 0;
      if (p && q && a * b > 0) { const h0 = t - p[0], h1 = q[0] - t, w1 = 2 * h1 + h0, w2 = h1 + 2 * h0; m0 = (w1 + w2) / (w1 / a + w2 / b); }
      T.push(t + off); V.push(v); IN.push(x ? a * 2.4 : m0); OUT.push(x ? 0 : m0); X.push(x ? a : 0);
    };
    if (!end) { add(m - 1, -beats); }
    for (let i = 0; i < m; i++) add(i, 0);
    if (!end) { add(0, beats); if (m > 1) add(1, beats); }
    return { c, T: Float64Array.from(T), V: Float64Array.from(V), IN: Float64Array.from(IN), OUT: Float64Array.from(OUT), X: X.some(Boolean) ? Float64Array.from(X) : null };
  });
}
function at(q, b, spb) {
  const T = q.T, n = T.length;
  if (n === 1 || b <= T[0]) return q.V[0];
  let lo = 0, hi = n - 1;
  if (b >= T[hi]) return q.V[hi];
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (T[m] <= b) lo = m; else hi = m; }
  const d = T[hi] - T[lo], u = (b - T[lo]) / d, u2 = u * u, u3 = u2 * u;
  let v = (2 * u3 - 3 * u2 + 1) * q.V[lo] + (u3 - 2 * u2 + u) * d * q.OUT[lo] + (3 * u2 - 2 * u3) * q.V[hi] + (u3 - u2) * d * q.IN[hi];
  if (q.X && q.X[lo]) {                    // the shiver after a hard stop, gone before the next key moves on
    const s = (b - T[lo]) * spb, e = Math.exp(-9 * s) * (1 - u * u);
    v += q.X[lo] / spb * 0.020 * sin(26 * s) * e;
  }
  return v;
}

/* --------------------------------------------------------------------------------------------- building tables */

/**
 * Footwork: where the feet stand at beat 1 and every step after it. A foot that is not stepping cannot move.
 * start { L: [x, z, yaw], R: [...] }, steps [[side, from, to, x, z, yaw, lift = 0.05, height = 0, roll = 1]] (roll: how much heel and toe it uses).
 * twist: whatever else turns a foot (`Lt`, `Rt` keys) turns it on its ball. Lw / Rw = [the yaw it was put down with, 1]
 */
function feet(start, steps, twist = false) {
  const out = [], now = {};
  if (twist) for (const S of ['L', 'R']) out.push([1, { [S + 'w']: [start[S][2], 1] }]);
  for (const S of ['L', 'R']) { const [x, z, y] = start[S]; now[S] = [x, start[S][3] || 0, z, y]; out.push([1, { [S + 'f']: [x, now[S][1], z], [S + 't']: [0, y] }]); }
  for (const [S, a, b, x, z, y, lift = 0.05, up = 0, roll = 1] of steps) {
    const p = now[S], d = b - a, f = S + 'f', t = S + 't';
    out.push([a, { [f]: [p[0], p[1], p[2]], [t]: [0, p[3]] }]);
    out.push([a + d * 0.32, { [t]: [-0.5 * roll, null] }]);
    out.push([a + d * 0.52, { [f]: [null, Math.max(p[1], up) + lift, null] }]);
    out.push([a + d * 0.84, { [t]: [0.22 * roll, null] }]);
    out.push([b, { [f]: [x, up, z], [t]: [0, y] }]);
    if (twist) out.push([a, { [S + 'w']: [p[3], 1] }], [b, { [S + 'w']: [y, 1] }]);
    now[S] = [x, up, z, y];
  }
  return out;
}
const TZ = 1 / 1.848, LZ = 1 / 1.709;      // metres → body units for TENDHA (1.84 m) and LALA (1.73 m)

/* ------------------------------------------------------------------------------------------- what `post` can do */

let P = null, W = null, C = null, A = null;
const q0 = new Float32Array(4), q1 = new Float32Array(4), v0 = [0, 0, 0], keep = new Float32Array(12);
/** Joints on the stage (metres), filled after every pose: what emoteprops.js hangs things on. */
export const J = {
  hL: { p: new Float32Array(3), q: new Float32Array(4), e: new Float32Array(3) }, hR: { p: new Float32Array(3), q: new Float32Array(4), e: new Float32Array(3) },      // palm, its turn, and the elbow
  head: { p: new Float32Array(3), q: new Float32Array(4) }, chest: { p: new Float32Array(3), q: new Float32Array(4) }, hips: { p: new Float32Array(3), q: new Float32Array(4) },
  V: null, k: 1.72, b: 1, s: 1, ox: 0, oz: 0, turn: 0, real: 1.72,
};      // all of it in the metres of the body the props were built for: s = how much bigger the dancer is, ox oz = where the props' own middle stands (real metres), turn = how the stage is turned on the way (rad)
/** Where the palm is with the pose so far. */
function handAt(side, o) {
  const f = P.frame(), s = side < 0 ? A.SHL : A.SHR, q = o.q, p = o.p, arm = C.upper / (0.165 * C.k);
  P.qRot(f.q, 0, side * C.shX, C.shY + V[O.s + (side < 0 ? 0 : 1)] * C.k, 0, v0); p[0] = f.p[0] + v0[0]; p[1] = f.p[1] + v0[1]; p[2] = f.p[2] + v0[2];
  P.qMul(q, 0, f.q, 0, W, s); P.qRot(q, 0, 0, -C.upper, 0, v0); p[0] += v0[0]; p[1] += v0[1]; p[2] += v0[2]; if (o.e) o.e.set(p);
  P.qMul(q, 0, q, 0, W, s + 4); P.qRot(q, 0, 0, -C.fore, 0, v0); p[0] += v0[0]; p[1] += v0[1]; p[2] += v0[2];
  P.qMul(q, 0, q, 0, W, s + 8);
  P.qRot(q, 0, -side * 0.012 * C.k, -0.052 * C.k * arm, -0.004 * C.k, v0); p[0] += v0[0]; p[1] += v0[1]; p[2] += v0[2];
}
const GH = { p: new Float32Array(3), q: new Float32Array(4) };
/** Close the hand round a point of the stage (metres), thumb along (ax, ay, az); w = how much of it (0..1), the rest is the keyed arm. */
function grip(side, x, y, z, ax, ay, az, w = 1, px = 0.6, py = -0.8, pz = 0.4) {
  if (w <= 0.001) return;
  const s = side < 0 ? A.SHL : A.SHR;
  for (let i = 0; i < 12; i++) keep[i] = W[s + i];
  let tx = x, ty = y, tz = z;
  for (let i = 0; i < 4; i++) {
    P.armIKRoot(side, tx, ty, tz, side * px, py, pz);
    P.aimHand(side, ax, ay, az);
    if (i === 3) break;
    handAt(side, GH);
    tx += x - GH.p[0]; ty += y - GH.p[1]; tz += z - GH.p[2];
  }
  blend(s, w);
}
/** Chest space (body units, out positive) → stage metres, into v0. */
function fromChest(x, y, z) { const f = P.frame(), k = C.k; P.qRot(f.q, 0, x * k, y * k, z * k, v0); v0[0] += f.p[0]; v0[1] += f.p[1]; v0[2] += f.p[2]; return v0; }
/** Turn the finished pose as one piece about a point of the stage: yaw about Y, then pitch about the X axis of the turned frame. */
function rigid(yaw, pitch, cx, cy, cz, roll = 0) {
  if (!yaw && !pitch && !roll) return;
  P.qYXZ(q0, 0, pitch, yaw, roll);
  const pt = (o) => { P.qRot(q0, 0, W[o] - cx, W[o + 1] - cy, W[o + 2] - cz, v0); W[o] = v0[0] + cx; W[o + 1] = v0[1] + cy; W[o + 2] = v0[2] + cz; };
  const dir = (o) => { P.qRot(q0, 0, W[o], W[o + 1], W[o + 2], v0); W[o] = v0[0]; W[o + 1] = v0[1]; W[o + 2] = v0[2]; };
  pt(A.HP); P.qMul(W, A.HQ, q0, 0, W, A.HQ);
  for (const [f, q, k] of [[A.FLP, A.FLQ, A.FLK], [A.FRP, A.FRQ, A.FRK]]) { pt(f); P.qMul(W, q, q0, 0, W, q); dir(k); }
  P.touch();
}

/* -------------------------------------------------------------------------------------------- writing the pose */

const V = new Float64Array(NC);
function foot(side, o, t, kn, yaw, up) {
  const w0 = side < 0 ? O.Lw : O.Rw;
  if (V[w0 + 1]) { V[o] += 0.112 * (sin(V[t + 1]) - sin(V[w0])); V[o + 2] += 0.112 * (cos(V[t + 1]) - cos(V[w0])); }
  const k = C.k, s = side < 0 ? A.FLP : A.FRP, p = V[t], y = V[t + 1], ha = C.ankleY, hb = 0.034 * k, fb = 0.112 * k, c = cos(p), n = sin(p);
  let f = 0, u = ha;                                 // rolls over the ball of the foot or over the heel, so what touches the floor stays put
  if (p < 0) { f = fb - fb * c - ha * n; u = -fb * n + ha * c; } else if (p > 0) { f = -hb + hb * c - ha * n; u = hb * n + ha * c; }
  W[s] = V[o] * E.kx * k - sin(y) * f; W[s + 1] = V[o + 1] * k + u; W[s + 2] = (V[o + 2] * E.kz + E.z0) * k - cos(y) * f;
  P.qYXZ(W, s + 3, p, y, V[t + 2]);
  const x = -sin(y) - sin(yaw) + side * kn * cos(yaw), z = -cos(y) - cos(yaw) - side * kn * sin(yaw), l = Math.hypot(x, z) || 1;
  const q = side < 0 ? A.FLK : A.FRK;
  W[q] = x / l; W[q + 1] = up; W[q + 2] = z / l;
}
/** The room there is for this pose, and how much bigger the dancer is than the body the props of this move were built for. */
const WHOLE = { kx: 1, kz: 1, z0: 0, ox: 0, oz: 0, r: 9, k: 1, arm: 0 };
let E = WHOLE, SC = 1;
/** Little room: the hands stay within E.arm metres of the middle of the chest. */
function elbowsIn(a) {
  const m = E.arm / C.k, x = V[a], z = V[a + 2], d = Math.hypot(x, z), s = m * 0.6; if (d <= s) return;
  const e = s + (m - s) * (1 - Math.exp(-(d - s) / (m - s))), f = e / d; V[a] = x * f; V[a + 2] = z * f;
}
function write() {
  const k = C.k, v = V;
  if (E.arm) { elbowsIn(O.L); elbowsIn(O.R); }
  P.stand(0);
  const yaw = v[O.g], c = cos(yaw), s = sin(yaw), hx = v[O.h], hz = v[O.h + 2];
  P.hipsAbs((v[O.g + 1] + hx * c + hz * s) * E.kx * k, C.hipY + (v[O.h + 1] + v[O.g + 2]) * k, ((v[O.g + 3] - hx * s + hz * c) * E.kz + E.z0) * k, v[O.r], yaw + v[O.r + 1], v[O.r + 2]);
  const b = O.b, n = O.n;
  P.spine(-0.02 + 0.45 * v[b], 0.45 * v[b + 1], 0.45 * v[b + 2]); P.chest(-0.015 + 0.55 * v[b], 0.55 * v[b + 1], 0.55 * v[b + 2]);
  P.neck(-0.06 + 0.4 * v[n], 0.4 * v[n + 1], 0.4 * v[n + 2]); P.head(0.07 + 0.6 * v[n], 0.6 * v[n + 1], 0.6 * v[n + 2]);
  for (let side = -1; side <= 1; side += 2) {
    const S = side < 0 ? 'L' : 'R', a = O[S], q = O[S + 'q'], p = O[S + 'p'];
    P.armIK(side, side * v[a] * k, v[a + 1] * k, v[a + 2] * k, side * v[p], v[p + 1], v[p + 2], v[q], v[q + 1], v[q + 2]);
    foot(side, O[S + 'f'], O[S + 't'], v[O.kn + (side < 0 ? 0 : 1)], yaw + v[O.r + 1], v[O.ku + (side < 0 ? 0 : 1)]);
  }
  W[A.LOOK] = v[O.lk]; W[A.BREATH] = v[O.br];
}
function joints(b) {
  const f = P.frame(), k = C.k;
  J.b = b; J.real = k; J.k = k / SC; J.s = SC; J.V = V;
  J.chest.p.set(f.p); J.chest.q.set(f.q);
  J.hips.p[0] = W[A.HP]; J.hips.p[1] = W[A.HP + 1]; J.hips.p[2] = W[A.HP + 2]; for (let i = 0; i < 4; i++) J.hips.q[i] = W[A.HQ + i];
  handAt(-1, J.hL); handAt(1, J.hR);
  headAt(J.head);
  if (SC !== 1) { small(J.chest.p); small(J.hips.p); small(J.head.p); small(J.hL.p); small(J.hL.e); small(J.hR.p); small(J.hR.e); }
  // a move that is done off the middle of the floor comes to it when there is little room, props and all
  let x = J.ox = E.ox * SC, z = J.oz = E.oz * SC; const t = -stageTurn() * 2 / PI; J.turn = 0;
  if (t) {                                                                       // the trolley: under way it points where it goes, and its middle is where the dancer is
    const a = J.turn = stageTurn(), c = CART.z * SC, w = GO ? ss(0, 1, GO.w) : 0;
    x = mix(x, (GO ? 0.20 * beside(b) * w : 0) * SC, t); z = mix(z + c, w * Math.max(0, Math.min(0.55, CART.len / 2 * E.kx * SC + 0.08 - (GO ? GO.free : 9))), t);
    rigid(a, 0, 0, 0, c); z -= c; J.ox = x - sin(a) * c; J.oz = z + c - cos(a) * c;
  }
  if (x || z) for (const o of [A.HP, A.FLP, A.FRP]) { W[o] += x; W[o + 2] += z; }
}
const small = (p) => { p[0] /= SC; p[1] /= SC; p[2] /= SC; };
/** Where the head is with the pose so far. */
function headAt(h) {
  const f = P.frame(), k = C.k;
  P.qRot(f.q, 0, 0, C.neckOff, -0.004 * k, v0); h.p[0] = f.p[0] + v0[0]; h.p[1] = f.p[1] + v0[1]; h.p[2] = f.p[2] + v0[2];
  P.qMul(q1, 0, f.q, 0, W, A.NK); P.qRot(q1, 0, 0, C.headOff, 0.004 * k, v0); h.p[0] += v0[0]; h.p[1] += v0[1]; h.p[2] += v0[2];
  P.qMul(h.q, 0, q1, 0, W, A.HD);
}
/** A straight forefinger onto a point of the face (metres from the head joint); the hand keeps the turn it has in the table. tip: the fingertip from the wrist, measured on LALA. */
const TIP = [-0.0375, -0.160, -0.0326], HH = { p: new Float32Array(3), q: new Float32Array(4) };
function fingerTo(side, x, y, z, w) {
  if (w <= 0.001) return;
  const s = side < 0 ? A.SHL : A.SHR, S = side < 0 ? 'L' : 'R', q = O[S + 'q'], p = O[S + 'p'];
  headAt(HH); P.qRot(HH.q, 0, x, y, z, v0); const t = SC; const gx = HH.p[0] + v0[0], gy = HH.p[1] + v0[1], gz = HH.p[2] + v0[2];
  for (let i = 0; i < 12; i++) keep[i] = W[s + i];
  let tx = gx, ty = gy - 0.15, tz = gz - 0.05;
  for (let i = 0; i < 6; i++) {
    P.armIKRoot(side, tx, ty, tz, side * V[p], V[p + 1], V[p + 2], V[q], V[q + 1], V[q + 2]);
    if (i === 5) break;
    // the wrist, and the fingertip from there
    const f = P.frame(), o = GH;
    P.qRot(f.q, 0, side * C.shX, C.shY + V[O.s + (side < 0 ? 0 : 1)] * C.k, 0, v0); o.p[0] = f.p[0] + v0[0]; o.p[1] = f.p[1] + v0[1]; o.p[2] = f.p[2] + v0[2];
    P.qMul(o.q, 0, f.q, 0, W, s); P.qRot(o.q, 0, 0, -C.upper, 0, v0); o.p[0] += v0[0]; o.p[1] += v0[1]; o.p[2] += v0[2];
    P.qMul(o.q, 0, o.q, 0, W, s + 4); P.qRot(o.q, 0, 0, -C.fore, 0, v0); o.p[0] += v0[0]; o.p[1] += v0[1]; o.p[2] += v0[2];
    P.qMul(o.q, 0, o.q, 0, W, s + 8); P.qRot(o.q, 0, side * TIP[0] * t, TIP[1] * t, TIP[2] * t, v0);
    tx += gx - o.p[0] - v0[0]; ty += gy - o.p[1] - v0[1]; tz += gz - o.p[2] - v0[2];
  }
  blend(s, w);
}
/** `keep` is the arm as it was: w = how much of the new one. */
function blend(s, w) {
  if (w < 1) for (let j = 0; j < 12; j += 4) {
    const d = keep[j] * W[s + j] + keep[j + 1] * W[s + j + 1] + keep[j + 2] * W[s + j + 2] + keep[j + 3] * W[s + j + 3], g = d < 0 ? -w : w;
    let l = 0;
    for (let i = 0; i < 4; i++) { W[s + j + i] = keep[j + i] * (1 - w) + W[s + j + i] * g; l += W[s + j + i] ** 2; }
    l = Math.sqrt(l) || 1; for (let i = 0; i < 4; i++) W[s + j + i] /= l;
  }
}

/* =================================================================================================== the moves */

const hY = O.h + 1;
const add = (n, i, x) => { V[O[n] + i] += x; };
/** A small life of its own that comes round with the loop (n whole cycles in it). */
const live = (b, beats, k = 1) => {
  const u = (b - 1) / beats * TAU;
  add('br', 0, sin(u * 3) * k); add('b', 0, 0.010 * sin(u * 3) * k); add('n', 1, 0.020 * sin(u * 2 + 1) * k); add('n', 2, 0.012 * sin(u + 2) * k); add('h', 0, 0.003 * sin(u) * k);
};

export const MOVES = {};

/* ------------------------------------------------------------------------------------------------ on the way */

let GO = null, WAY = null;                           // the way of the body that is being posed, or null: it stands (WAY: also when it stands)
/** Footfalls [[side, first beat, beats on the floor, where its middle is under the body (metres, + = behind)], …] of a whole loop → what each foot does when. */
export function treads(beats, list) {
  const of = (S) => { const l = list.filter((q) => q[0] === S).map(([, a, d, z]) => ({ a, d, z })).sort((p, q) => p.a - q.a), n = l.length; return [{ ...l[n - 1], a: l[n - 1].a - beats }, ...l, { ...l[0], a: l[0].a + beats }]; };
  const o = { L: of('L'), R: of('R'), beats };
  /** The feet that came down between two moments: + right, − left, how hard (0 … 1). */
  o.heard = (was, b) => { let k = 0; const hit = (a) => (was <= b ? a > was && a <= b : a > was || a <= b); for (const [S, a, , , loud = 1] of list) if (hit(a > beats + 1 ? a - beats : a)) k = S === 'R' ? loud : -loud; return k; };
  return o;
}
const FA = { s: 0, at: 0, up: 0, pitch: 0, air: 0, p: null, q: null };
/** A foot of `treads` at beat b, D metres of way in a beat: how far behind the body (m), how high off the floor (0 … 1), its pitch, how far through the air (0 = down). */
function tread(l, b, D, spb) {
  let i = 0; while (i < l.length - 2 && b >= l[i + 1].a) i++;
  const p = FA.p = l[i], q = FA.q = l[i + 1], e = p.a + p.d;
  if (b < e) { FA.at = b - p.a - p.d / 2; FA.s = p.z + D * FA.at; FA.up = FA.air = 0; const u = (b - p.a) / p.d; FA.pitch = 0.18 * (1 - ss(0, 0.22, u)) - 0.62 * ss(0.58, 1, u); return FA; }
  const T = q.a - e, u = c01((b - e) / T), u2 = u * u, u3 = u2 * u, z0 = p.z + D * p.d / 2, z1 = q.z - D * q.d / 2, m0 = D * Math.min(T, 0.5) * 0.9, m1 = D * Math.min(T, 0.5) * 0.7;
  FA.s = (2 * u3 - 3 * u2 + 1) * z0 + (u3 - 2 * u2 + u) * m0 + (3 * u2 - 2 * u3) * z1 + (u3 - u2) * m1;
  FA.at = mix(p.d, -q.d, ss(0, 1, u)) / 2; FA.up = sin(PI * Math.pow(u, 0.85)); FA.air = Math.max(1e-4, u); FA.pitch = mix(-0.62, 0.18, ss(0.25, 0.95, u)) - 0.35 * sin(PI * c01(u * 1.6));
  return FA;
}
/** How far the stage itself has come round to the way: the trolley, whose bow is at the dancer's left on the spot. */
const stageTurn = () => (WAY && WAY.t ? -PI / 2 * ss(0, 1, WAY.t) : 0);
const near = (a, b) => { const d = (b - a) % TAU; return d > PI ? d - TAU : d < -PI ? d + TAU : d; };      // from a to b the short way round
const HOME = { x: 0, z: 0, yaw: 0 }, WP = { x: 0, z: 0, yaw: 0 }, WQ = { x: 0, z: 0, yaw: 0 };
/**
 * The footwork of the way into the channels, `w` of it. o: wide (body units from the middle line), lift, knee, out (yaw); tip: up on the toes, rad;
 * kick(a): the leg is thrown out in front before it comes down on beat a (0 … 1); path(b, o): where the trunk is on the stage (as `g`) and which way it looks
 * at a beat, for one that turns or keeps to one side on his way; side: the stage itself is turned that much against the way (rad).
 */
function under(b, spb, G, w, T, o) {
  const D = G.v * spb, k = C.k, v = Math.max(G.v, 0.05), co = cos(o.side || 0), so = sin(o.side || 0), tx = (G.x * co - G.z * so) / v, tz = (G.z * co + G.x * so) / v, brisk = 0.35 + 0.65 * c01(G.v / 1.6);
  for (const [S, s] of [['L', -1], ['R', 1]]) {
    const f = tread(T[S], b, D, spb), n = -G.turn * f.at * spb, cn = cos(n), sn = sin(n), ch = cos(n / 2), sh = sin(n / 2); let at = HOME, kick = 0;
    if (o.path) { at = o.path(f.p.a + f.p.d / 2, WP); if (f.air) { const q = o.path(f.q.a + f.q.d / 2, WQ), u = ss(0.05, 0.95, f.air); at.x = mix(at.x, q.x, u); at.z = mix(at.z, q.z, u); at.yaw = mix(at.yaw, q.yaw, u); } }
    if (o.kick && f.air) kick = o.kick(f.q.a) * swell(f.air * 0.5, 0.36, 0.16);
    const cy = cos(at.yaw), sy = sin(at.yaw), ax = E.ox * SC / k, az = E.oz * SC / k, x0 = at.x * E.kx + ax + s * o.wide * cy, z0 = at.z * E.kz + E.z0 + az - s * o.wide * sy, far = f.s - 0.17 * k * kick;
    const x1 = -tx * far / k, z1 = -tz * far / k, x = x0 * cn + z0 * sn + x1 * ch + z1 * sh - ax, z = -x0 * sn + z0 * cn + z1 * ch - x1 * sh - az, a = O[S + 'f'], t = O[S + 't'], i = s < 0 ? 0 : 1, up = (f.up * o.lift + 0.075 * kick) * brisk - x * G.lean;      // (in a curve the body turns over a foot that stands, and leans)
    V[a] = mix(V[a], x / E.kx, w); V[a + 1] = mix(V[a + 1], up, w); V[a + 2] = mix(V[a + 2], (0.012 + z - E.z0) / E.kz, w);
    V[t] = mix(V[t], (o.tip ? o.tip + 0.35 * f.pitch : f.pitch + 0.30 * kick) * brisk, w); V[t + 1] += w * near(V[t + 1], at.yaw - s * o.out + n); V[t + 2] *= 1 - w; V[O.ku + i] = mix(V[O.ku + i], o.knee * f.up * brisk * (1 - 0.7 * kick), w);
  }
}
const toward = (n, i, x, w) => { const c = O[n] + i; V[c] = mix(V[c], x, w); };
/**
 * What the trunk does over legs that walk. u: 0 when the right foot comes down, 0.5 the left one. o: keep (how much of the dance's own steps to and fro is
 * left), drop, bob, sway, yaw, roll (body units, rad), fore (leans into the way).
 */
function gait(u, G, w, o) {
  const k = 0.45 + 0.55 * c01(G.v / 1.2), s = sin(u * TAU) * k, c = cos(u * TAU) * k, c2 = cos(u * 2 * TAU) * k, q = o.keep, look = Math.max(-0.35, Math.min(0.35, G.turn * 0.13));
  for (let i = 0; i < 4; i++) toward('g', i, 0, w);
  toward('h', 0, V[O.h] * q + o.sway * s, w); toward('h', 1, V[hY] * q - o.drop * k - o.bob * c2, w); toward('h', 2, V[O.h + 2] * q, w);
  toward('r', 0, V[O.r] * q - o.fore * k, w); toward('r', 1, V[O.r + 1] * q + o.yaw * c, w); toward('r', 2, V[O.r + 2] * q + o.roll * s, w);
  add('b', 0, o.fore * 0.6 * k * w); add('b', 1, -o.yaw * 1.7 * c * w); add('b', 2, -o.roll * 1.6 * s * w); add('n', 1, (o.yaw * 0.7 * c + look) * w); add('n', 2, (o.roll * 0.6 * s - look * 0.25) * w);
  V[O.lk] *= 1 - 0.8 * w;
}
/** A bump of the beat that comes round: 1 at `at`, 0 half `wide` away. */
const swell = (u, at, wide) => { let d = abs(u - at) % 1; if (d > 0.5) d = 1 - d; return d >= wide ? 0 : 0.5 + 0.5 * cos(PI * d / wide); };

/* ------------------------------------------------------------------ TENDHA 1: Time of Death */
MOVES.watch = {
  beats: 16, bpm: 112,
  keys: [
    ...feet({ L: [-0.072, -0.045, 0.20], R: [0.062, 0.012, -0.24] }, []),
    [1, { h: [0.020, -0.007, 0], r: [0, -0.05, -0.035], b: [0.01, 0.02, 0.04], n: [-0.02, 0.05, 0], L: [0.112, -0.165, -0.050], Lq: [0.5, 0.35, 0], Lp: [1, -0.1, 0.7],
      R: [0.088, -0.145, -0.080], Rq: [0.6, 0.45, 0], Rp: [1, -0.2, 0.7], lk: 0, kn: [0.14, 0.1] }],
    [1.35, { R: [0.082, -0.165, -0.074], n: [-0.30, -0.18, 0], b: [-0.05, -0.05, 0.03] }],
    [2.0, { R: [0.115, -0.10, -0.135], n: [-0.28, -0.22, 0], Rq: [0.3, 0.1, 0] }],
    [2.75, { R: [0.215, -0.030, -0.120], Rq: [0.1, 0, 0], Rp: [0.8, -0.8, 0.5], n: [-0.02, -0.40, 0.04], b: [0.02, -0.06, 0.02] }],
    [3.6, { n: [0.10, -0.10, 0.02], b: [0.03, -0.02, 0.02] }], [5.0, { n: [0.12, 0.16, 0.03] }], [6.4, { n: [0.10, 0.02, 0], b: [0.03, 0, 0.02] }],
    [6.7, { h: [0.020, -0.007, 0], R: [0.215, -0.030, -0.120], Rq: [0.1, 0, 0] }],
    [7.22, { h: [0.020, -0.034, 0.004], R: [0.205, -0.125, -0.125], n: [0.12, -0.28, 0], b: [-0.05, -0.08, 0], Rq: [-0.6, 0.3, 0] }],
    [7.55, { h: [0.018, 0.002, 0], R: [0.190, 0.185, -0.150], b: [0.06, 0.03, 0.02], Rq: [-1.1, -0.5, 0] }, 'x'],
    [7.8, { n: [0.42, -0.26, 0] }], [8.05, { R: [0.205, 0.120, -0.110], n: [0.36, -0.10, 0] }],
    [8.0, { L: [0.112, -0.165, -0.050], Lq: [0.5, 0.35, 0], Lp: [1, -0.1, 0.7] }],
    [8.45, { n: [-0.16, 0.85, 0.08], b: [0.02, 0.14, 0.04], R: [0.215, -0.120, 0.030], L: [0.085, 0.050, -0.175], Lq: [-0.9, 0.5, 0], Lp: [0.6, -1, 0.1], Rq: [-0.6, 0, 0] }],
    [8.86, { R: [0.075, -0.115, 0.130], Rq: [-0.4, 0.2, 0], Rp: [1, 0.1, 0.7] }],
    [9.0, { R: [0.075, -0.115, 0.130], h: [0.020, -0.007, 0] }], [9.1, { R: [0.075, -0.150, 0.132], h: [0.020, -0.020, 0] }, 'x'],
    [9.45, { R: [0.075, -0.135, 0.130], h: [0.020, -0.007, 0], n: [-0.02, 0.62, 0.10], L: [0.085, 0.055, -0.175] }],
    [9.8, { n: [0.10, 0.35, 0.10], R: [0.080, -0.135, 0.128], L: [0.085, 0.055, -0.175], Lq: [-0.9, 0.5, 0], Lp: [0.6, -1, 0.1] }],
    [10.35, { R: [0.235, -0.110, 0.010], Rp: [1, -0.4, 0.5], Rq: [-0.4, 0, 0], L: [0.112, -0.165, -0.050], Lq: [0.5, 0.35, 0], Lp: [1, -0.1, 0.7], b: [0, 0, 0.03], n: [0, 0, 0.02] }],
    // palm down, the watch hanging from thumb and forefinger: first he reads it, then he turns it round and you may
    [10.95, { R: [0.030, 0.050, -0.190], Rq: [0.8, 0.10, -0.3], Rp: [1, -0.6, 0.3], n: [-0.34, -0.06, 0], b: [-0.06, 0, 0.02] }],
    [11.2, { Rq: [0.8, 0.28, -0.3] }], [11.45, { Rq: [0.8, 0, -0.3], R: [0.025, 0.062, -0.195] }, 'x'],
    [12.2, { R: [0.020, 0.068, -0.195], Rq: [0.8, 0.10, -0.3], n: [-0.40, -0.04, -0.05], b: [-0.08, 0, 0.02], h: [0.020, -0.007, 0] }],
    [12.9, { n: [-0.38, -0.04, -0.05], b: [-0.08, 0, 0.02], R: [0.020, 0.068, -0.195], lk: 0 }],
    [13.25, { n: [0.10, 0, 0.05], b: [0.04, 0, 0.01], R: [0.030, 0.085, -0.205], lk: 1 }], [13.95, { n: [0.08, 0, 0.05], lk: 1 }],
    [14.2, { n: [0.05, 0.24, 0.03] }], [14.52, { n: [0.04, -0.24, 0] }], [14.82, { n: [0.05, 0.15, 0.02], R: [0.035, 0.100, -0.205], Rq: [0.8, 0.25, -0.3] }],
    [15.1, { n: [0, 0, 0.02], R: [0.050, 0.045, -0.190], Rq: [0.8, -0.05, -0.3], h: [0.020, -0.018, 0], lk: 0.8 }, 'x'],
    [15.6, { h: [0.020, -0.007, 0], R: [0.075, -0.030, -0.165], Rq: [0.7, 0.1, -0.2], b: [0.02, 0, 0.03], lk: 0.3 }],
    [16.1, { n: [-0.24, -0.16, 0], R: [0.135, -0.105, -0.130], Rq: [0.2, 0.2, 0], Rp: [1, -0.4, 0.6], lk: 0 }],
    [16.6, { R: [0.092, -0.135, -0.090], n: [-0.18, -0.12, 0], Rq: [0.6, 0.45, 0], Rp: [1, -0.2, 0.7] }],
  ],
  pre(b) {
    live(b, 16);
    const w = win(2.9, 3.3, 6.7, 7.0, b), a = (b - 3) * TAU;                      // only the wrist drives the wheel
    add('R', 1, 0.010 * w * sin(a)); add('R', 2, -0.012 * w * cos(a)); add('Rq', 1, 0.22 * w * cos(a)); add('Rq', 2, 0.38 * w * sin(a));
    add('s', 1, 0.006 * w); add('h', 1, 0.003 * w * cos(a * 0.5));
  },
  face: [[1, 'calm'], [3, 'bored'], [7.3, 'calm'], [8.3, 'bored'], [9.15, 'smug'], [11.6, 'brow'], [13.1, 'stern'], [15.2, 'smug'], [16.3, 'calm']],
  HR: [[1, 'pinch'], [2.8, 'fist'], [7.5, 'open'], [8.7, 'cup'], [9.02, 'grip'], [10.6, 'pinch'], [15.7, 'grip'], [16.5, 'pinch']],
  HL: [[1, 'loose'], [8.1, 'claw'], [10, 'loose']],
};

/* ------------------------------------------------------------------ TENDHA 2: Founder's Statue */
export const PLINTH = { h: 0.20, z: -0.42, s: 0.56 };
const pH = PLINTH.h * TZ, pZ = PLINTH.z * TZ;
MOVES.statue = {
  beats: 16, bpm: 96,
  keys: [
    ...feet({ L: [-0.060, 0.0, 0.14], R: [0.060, 0.0, -0.16] }, [
      ['R', 1.05, 1.55, 0.052, pZ + 0.02, -0.18, 0.10, pH], ['L', 1.5, 2.05, -0.060, pZ + 0.02, 0.16, 0.10, pH],
      ['L', 4.78, 5.08, -0.040, pZ - 0.075, 0.10, 0.03, pH], ['R', 14.0, 14.24, 0.085, pZ + 0.03, -0.35, 0.035, pH, 0], ['L', 14.0, 14.24, -0.085, pZ - 0.02, 0.35, 0.035, pH, 0],
      ['L', 15.95, 16.45, -0.060, 0, 0.14, 0.05, 0, -0.6], ['R', 16.4, 16.95, 0.060, 0, -0.16, 0.05, 0, -0.6]]),
    [1, { h: [0, -0.006, 0], r: [0, 0, 0], b: [0, 0, 0], n: [0, 0, 0], L: [0.135, -0.225, -0.020], R: [0.135, -0.225, -0.020], Lq: [0.1, 0.1, 0], Rq: [0.1, 0.1, 0], Lp: [0.6, -0.3, 1], Rp: [0.6, -0.3, 1], lk: 0, kn: [0.12, 0.12] }],
    [1.25, { n: [-0.30, 0, 0], b: [-0.08, 0, 0] }],
    [1.55, { h: [0.036, -0.022, -0.115], b: [-0.20, 0, 0], L: [0.160, -0.200, -0.060], R: [0.150, -0.200, 0.030] }],
    [2.05, { h: [0, pH - 0.006, pZ], b: [0, 0, 0], n: [0, 0, 0] }],
    // the first idea
    [2.42, { R: [0.215, 0.290, -0.120], Rq: [0.2, 0.1, 0], Rp: [0.9, -0.4, 0.2], L: [0.140, -0.130, 0.020], Lq: [0.6, 0.9, 0], Lp: [1, 0, 0.6], b: [0.09, -0.16, -0.06], n: [0.24, -0.30, 0], h: [0.022, pH - 0.006, pZ], r: [0, -0.10, -0.03] }, 'x'],
    [3.0, { R: [0.215, 0.290, -0.120], Rq: [0.2, 0.1, 0], n: [0.24, -0.34, 0], b: [0.09, -0.16, -0.06] }],
    [3.3, { n: [0.34, -0.52, -0.05], b: [0.05, -0.16, -0.05] }], [3.5, { R: [0.215, 0.245, -0.130], Rq: [0.3, 1.25, 0] }, 'x'],
    [3.72, { n: [-0.05, 0.10, 0.10], b: [-0.06, 0, 0] }], [3.95, { R: [0.165, -0.120, -0.100], L: [0.165, -0.120, -0.060], Rq: [0, 0.2, 0], r: [0, 0, 0], h: [0, pH - 0.016, pZ], Rp: [0.8, -0.8, 0.5], Lp: [0.8, -0.8, 0.5] }],
    // the second, worse
    [4.25, { R: [0.215, 0.205, -0.010], L: [0.215, 0.205, -0.010], Rq: [-1.0, 0.7, 0], Lq: [-1.0, 0.7, 0], Rp: [1, -0.35, 0], Lp: [1, -0.35, 0], b: [0.02, 0.16, 0.18], n: [-0.02, -0.72, -0.20], h: [0.035, pH - 0.045, pZ], r: [0, 0.10, -0.08], kn: [0.55, 0.35] }, 'x'],
    [4.62, { R: [0.215, 0.205, -0.010], L: [0.215, 0.205, -0.010], n: [-0.02, -0.72, -0.20], b: [0.02, 0.16, 0.18] }],
    [4.80, { n: [-0.10, 0.10, 0], h: [0.022, pH - 0.018, pZ + 0.005], kn: [0.2, 0.2] }],
    // the right one
    [5.12, { R: [0.010, 0.000, -0.108], Rq: [0.2, 0.55, 0], Rp: [1, -0.45, 0.1], L: [0.030, -0.135, 0.120], Lq: [-0.2, 0.2, 0], Lp: [1, 0.1, 0.5], b: [0.11, 0.10, 0], n: [0.24, 0.24, -0.03], h: [0.018, pH - 0.008, pZ - 0.020], r: [0, 0.12, -0.03], kn: [0.12, 0.14] }, 'x'],
    [13.7, { R: [0.010, 0.000, -0.108], Rq: [0.2, 0.55, 0], Rp: [1, -0.45, 0.1], L: [0.030, -0.135, 0.120], Lq: [-0.2, 0.2, 0], Lp: [1, 0.1, 0.5], b: [0.11, 0.10, 0], n: [0.24, 0.24, -0.03], h: [0.018, pH - 0.008, pZ - 0.020], r: [0, 0.12, -0.03], kn: [0.12, 0.14] }],
    // out of it
    [13.98, { b: [-0.12, 0, 0], n: [-0.25, 0, 0], h: [0, pH - 0.050, pZ], R: [0.050, 0.020, -0.130], L: [0.050, 0.020, -0.130], r: [0, 0, 0], kn: [0.3, 0.3] }],
    [14.2, { b: [0.18, 0, 0], n: [0.26, 0, 0], h: [0, pH + 0.004, pZ], R: [0.285, 0.165, -0.030], L: [0.285, 0.165, -0.030], Rq: [-0.6, -0.3, 0], Lq: [-0.6, -0.3, 0], Rp: [0.8, -0.6, 0.2], Lp: [0.8, -0.6, 0.2] }, 'x'],
    [14.6, { b: [0.14, 0, 0], n: [0.18, 0, 0], h: [0, pH - 0.012, pZ], R: [0.270, 0.140, -0.040], L: [0.270, 0.140, -0.040] }],
    [14.95, { R: [-0.055, 0.105, -0.110], Rq: [0.7, 0.2, 0], Rp: [0.9, -0.5, -0.1], L: [0.125, -0.215, -0.030], Lq: [0.1, 0.1, 0], n: [-0.10, 0.55, 0.12], b: [0, 0.05, 0.02], h: [0.008, pH - 0.008, pZ], kn: [0.12, 0.12] }],
    [15.18, { R: [-0.120, 0.115, -0.125], Rq: [0.7, -0.6, 0] }, 'x'], [15.42, { R: [-0.055, 0.105, -0.110], Rq: [0.7, 0.2, 0] }], [15.62, { R: [-0.125, 0.115, -0.130], Rq: [0.7, -0.6, 0], n: [-0.10, 0.55, 0.12] }, 'x'],
    [16.0, { R: [0.150, -0.150, -0.070], Rq: [0.1, 0, 0], Rp: [0.6, -0.3, 1], n: [-0.22, 0.10, 0], h: [0.030, pH - 0.012, pZ + 0.02], b: [-0.06, 0, 0] }],
    [16.45, { h: [0.010, pH * 0.35 - 0.02, pZ * 0.40], b: [-0.12, 0, 0], L: [0.165, -0.190, -0.040], n: [-0.18, 0, 0] }], [16.95, { h: [0, -0.012, 0], b: [0, 0, 0] }],
  ],
  pre(b, spb) {
    live(b, 16, 1 - win(5.9, 6.4, 13.9, 14.1, b));
    const j = win(13.0, 13.9, 13.95, 14.05, b) * 0.012, t = b * spb;               // it does not hold him any more
    add('b', 2, j * sin(t * 71)); add('n', 1, j * 2 * sin(t * 83)); add('h', 0, j * 0.3 * sin(t * 64)); add('R', 0, j * sin(t * 77)); add('L', 1, j * sin(t * 90));
  },
  // only the eyes: they follow the pigeon over the forehead
  gaze(b) { const u = win(10.85, 11.05, 12.0, 12.3, b); return u > 0.3 ? [0.55 * sin((b - 10.9) * 3.4), 2.55, -1.4] : null; },
  face: [[1, 'calm'], [2.3, 'smile'], [3.2, 'stern'], [4.1, 'strain'], [4.7, 'stern'], [5.0, 'proud'], [14.05, 'grin'], [14.9, 'smug'], [16.2, 'calm']],
  HR: [[1, 'relax'], [2.2, 'point'], [3.45, 'relax'], [4.1, 'fist'], [4.8, 'flat'], [14, 'open'], [14.9, 'flat'], [15.9, 'relax']],
  HL: [[1, 'relax'], [2.2, 'fist'], [4.8, 'fist'], [14, 'open'], [14.9, 'relax']],
};

/* ------------------------------------------------------------------ TENDHA 3: Head of Department */
/** Where the chair is: a turn about its own middle, tipped back over its rear wheels. */
export const CHAIR = { z: 0.31, axleY: 0.29, axleZ: 0.43 };
export function chairAt(b, o) {
  o.yaw = TAU * ss(5.05, 8.9, b);
  let p = 0.33 * ss(9.05, 9.85, b) * (b < 13 ? 1 : 0);
  if (p) p += 0.028 * sin((b - 9.8) * 2.2) * ss(9.6, 10.2, b) + 0.012 * sin((b - 9.8) * 5.1) * ss(9.6, 10.2, b);
  if (b >= 13) { const u = (b - 13) / 0.24; p = u < 1 ? (0.33 + 0.026) * (1 - u * u) : 0.05 * Math.max(0, sin((b - 13.24) * 11)) * Math.exp(-(b - 13.24) * 5); }
  o.pitch = p; o.push = 0;
  return o;
}
const chair = { yaw: 0, pitch: 0 };
const sH = -0.2095, sZ = 0.300 * TZ;
MOVES.throne = {
  beats: 16, bpm: 104,
  keys: [
    ...feet({ L: [-0.055, -0.02, 0.10], R: [0.055, -0.02, -0.14] }, [
      ['L', 2.15, 2.6, -0.048, -0.120, 0.06, 0.035, 0.062], ['L', 16.0, 16.35, -0.055, -0.02, 0.10, 0.02, 0, -0.5]]),
    [2.05, { Rf: [0.055, 0, -0.02], Rt: [0, -0.14], ku: [0, 0], kn: [0.12, 0.12] }], [2.45, { Rf: [0.050, 0.200, -0.200], Rt: [-0.3, 0], ku: [0.8, 1.0] }],
    [2.85, { Rf: [-0.066, 0.158, -0.205], Rt: [-0.35, 0.22], kn: [0.10, -0.25], ku: [1, 1.3] }],
    [15.75, { Rf: [-0.066, 0.158, -0.205], Rt: [-0.35, 0.22], kn: [0.10, -0.25], ku: [1, 1.3] }], [16.0, { Rf: [0.045, 0.150, -0.180], Rt: [-0.2, 0], kn: [0.12, 0.1] }], [16.3, { Rf: [0.055, 0, -0.02], Rt: [0, -0.14], ku: [0.4, 0.4] }], [16.8, { ku: [0, 0], kn: [0.12, 0.12] }],
    [1, { h: [0, -0.006, 0], r: [0, 0, 0], b: [0.02, 0, 0], n: [0.05, 0, 0], L: [0.135, -0.225, -0.020], R: [0.135, -0.225, -0.020], Lq: [0.1, 0.1, 0], Rq: [0.1, 0.1, 0], Lp: [0.6, -0.3, 1], Rp: [0.6, -0.3, 1], lk: 0, s: [0, 0] }],
    [1.2, { h: [0, 0.002, -0.012], b: [0.05, 0, 0], n: [0.12, 0.25, 0] }],
    [1.6, { h: [0, -0.080, 0.060], r: [-0.30, 0, 0], b: [-0.22, 0, 0], n: [0.30, 0.10, 0], L: [0.170, -0.150, 0.010], R: [0.170, -0.150, 0.010] }],
    [2.05, { h: [0, sH - 0.012, sZ], r: [-0.10, 0, 0], b: [-0.16, 0, 0] }, 'x'],
    [2.6, { h: [0, sH, sZ + 0.012], r: [0.15, 0, 0], b: [-0.05, 0, 0.03], n: [0.02, 0.05, 0], L: [0.168, -0.118, -0.110], R: [0.168, -0.118, -0.110], Lq: [1.0, -0.1, 0], Rq: [1.0, -0.1, 0], Lp: [1, -0.6, 0.6], Rp: [1, -0.6, 0.6] }],
    // the wave: right, then left
    [3.0, { R: [0.150, 0.150, -0.110], Rq: [-1.1, 0, 0], Rp: [0.9, -1, 0.1], n: [0.06, -0.35, -0.06], b: [-0.04, -0.06, 0] }], [3.75, { R: [0.150, 0.150, -0.110], Rq: [-1.1, 0, 0], n: [0.06, -0.30, -0.06] }],
    [4.1, { R: [0.168, -0.118, -0.110], Rq: [1.0, -0.1, 0], Rp: [1, -0.6, 0.6], L: [0.150, 0.150, -0.110], Lq: [-1.1, 0, 0], Lp: [0.9, -1, 0.1], n: [0.06, 0.35, 0.06], b: [-0.04, 0.06, 0] }], [4.7, { L: [0.150, 0.150, -0.110], Lq: [-1.1, 0, 0], n: [0.06, 0.30, 0.06] }],
    [5.1, { L: [0.168, -0.118, -0.110], Lq: [1.0, -0.1, 0], Lp: [1, -0.6, 0.6], R: [0.185, -0.150, -0.060], Rq: [0.6, 0.3, 0.1], n: [0.08, 0, 0.02], b: [-0.03, 0, 0] }],
    [7, { n: [0.10, -0.12, 0.03] }], [8.7, { R: [0.185, -0.150, -0.060], Rq: [0.6, 0.3, 0.1], n: [0.06, 0, 0] }],
    // on the back wheels
    [9.0, { b: [-0.10, 0, 0], R: [0.185, -0.150, -0.020], L: [0.185, -0.150, -0.020], Rq: [0.3, 0.2, 0], Lq: [0.3, 0.2, 0] }],
    [9.5, { b: [0.05, 0, 0], n: [-0.18, 0, 0], R: [0.180, -0.150, -0.100], L: [0.180, -0.150, -0.100], r: [0.15, 0, 0] }],
    [10.3, { n: [-0.10, 0.18, 0.02], L: [0.168, -0.118, -0.110], Lq: [1.0, -0.1, 0], R: [0.168, -0.118, -0.110], b: [0.02, 0, 0] }],
    [11.0, { R: [0.055, 0.075, -0.170], Rq: [-1.0, 0.75, 0], Rp: [0.9, -1, 0.1], n: [-0.24, -0.10, 0] }],
    [11.7, { R: [0.075, 0.095, -0.185], Rq: [0.9, -0.4, 0], n: [-0.18, -0.16, -0.08] }], [12.4, { R: [0.055, 0.080, -0.165], Rq: [-1.0, 0.75, 0], n: [-0.26, -0.10, 0.03] }],
    [13.0, { R: [0.055, 0.080, -0.165], Rq: [-1.0, 0.75, 0], n: [-0.24, -0.10, 0.03], h: [0, sH, sZ + 0.012], b: [0.02, 0, 0] }],
    [13.28, { h: [0, sH - 0.016, sZ + 0.004], b: [-0.10, 0, 0], n: [-0.10, -0.06, 0], R: [0.065, 0.040, -0.170] }, 'x'],
    [13.6, { h: [0, sH, sZ + 0.012], b: [0, 0, 0], n: [0.02, 0, 0] }],
    // service!
    [13.82, { R: [0.120, 0.120, -0.150], Rq: [-0.5, 0.2, 0.2], Rp: [0.9, -1, 0.1], n: [0.06, 0, 0] }], [14.0, { R: [0.165, 0.205, -0.110], Rq: [-0.8, -0.3, 0], n: [0.10, 0.02, 0] }, 'x'],
    [14.7, { R: [0.165, 0.200, -0.110], n: [0.08, 0, 0], b: [0, 0, 0] }],
    [15.05, { n: [-0.04, -0.75, -0.04], b: [-0.02, -0.12, -0.03], R: [0.165, 0.190, -0.110] }], [15.4, { n: [-0.04, -0.72, -0.04], b: [-0.02, -0.12, -0.03] }],
    [15.72, { n: [-0.02, 0.62, 0.02], b: [-0.02, 0.08, 0.02], R: [0.165, 0.150, -0.120], Rq: [-0.8, 0.1, 0], L: [0.168, -0.118, -0.110], Lq: [1.0, -0.1, 0], s: [0, 0], Lp: [1, -0.6, 0.6] }],
    [16.05, { n: [0.04, 0.05, 0.14], b: [-0.05, 0, 0], R: [0.215, -0.020, -0.120], L: [0.215, -0.020, -0.120], Rq: [-1.5, -0.2, 0], Lq: [-1.5, -0.2, 0], Rp: [0.5, -1, 0.4], Lp: [0.5, -1, 0.4], s: [0.024, 0.024], h: [0, sH, sZ] }],
    [16.36, { h: [0, sH * 0.72, 0.070], r: [-0.34, 0, 0], b: [-0.24, 0, 0], n: [0.28, 0, 0.05], s: [0, 0], R: [0.190, -0.130, -0.090], L: [0.190, -0.130, -0.090], Rq: [0.1, 0, 0], Lq: [0.1, 0, 0] }],
    [16.75, { h: [0, -0.020, 0.006], r: [0, 0, 0], b: [0, 0, 0], Rp: [0.6, -0.3, 1], Lp: [0.6, -0.3, 1] }],
  ],
  pre(b) {
    live(b, 16);
    const w = win(2.95, 3.15, 3.6, 3.9, b), x = win(4.05, 4.2, 4.6, 4.9, b), q = sin((b - 3) * TAU * 1.5);
    add('Rq', 0, 0.55 * w * q); add('Rq', 1, 0.10 * w * q); add('Lq', 0, 0.55 * x * q); add('Lq', 1, 0.10 * x * q);
    const p = win(5.05, 5.3, 8.4, 8.8, b), r = sin((b - 5) * TAU);                  // one finger on the wheel
    add('R', 2, 0.022 * p * r); add('R', 1, -0.010 * p * cos((b - 5) * TAU));
  },
  post(b) { chairAt(b, chair); rigid(0, chair.pitch, 0, CHAIR.axleY * SC, CHAIR.axleZ * SC); rigid(chair.yaw, 0, 0, 0, CHAIR.z * SC); },
  face: [[1, 'bored'], [3, 'smile'], [5, 'bored'], [9.2, 'calm'], [11, 'brow'], [13.3, 'bored'], [13.9, 'smug'], [15, 'brow'], [15.6, 'stern'], [16, 'sorryish'], [16.8, 'bored']],
  HR: [[1, 'relax'], [2.4, 'loose'], [2.9, 'open'], [3.95, 'loose'], [5.0, 'point'], [8.8, 'grip'], [10.2, 'loose'], [10.8, 'claw'], [11.5, 'open'], [12.2, 'claw'], [13.7, 'pinch'], [14, 'snap'], [15.9, 'open'], [16.5, 'relax']],
  HL: [[1, 'relax'], [2.4, 'loose'], [4.0, 'open'], [4.9, 'loose'], [8.8, 'grip'], [10.2, 'loose'], [15.9, 'open'], [16.5, 'relax']],
};

/* ------------------------------------------------------------------ TENDHA 4: Pressed and Dressed */
const walkSpot = (n0, n1, first) => {                          // a step that lands on every beat from n0 to n1, on the spot
  const o = []; let s = first;
  for (let n = n0; n <= n1; n++, s = s === 'R' ? 'L' : 'R') o.push([s, n - 0.62, n - 0.06, s === 'R' ? 0.048 : -0.048, s === 'R' ? 0.004 : -0.004, s === 'R' ? -0.15 : 0.15, 0.045, 0, 1.5]);
  return o;
};
const HANG = [0.140, -0.225, -0.030];
MOVES.sharp = {
  beats: 16, bpm: 140,
  keys: [
    ...feet({ L: [-0.048, -0.004, 0.15], R: [0.048, 0.004, -0.15] }, [...walkSpot(2, 4, 'L'), ...walkSpot(9, 12, 'R'), ['R', 16.42, 16.96, 0.048, 0.004, -0.15, 0.045, 0, 1.5]]),
    [1, { h: [0.016, -0.008, 0], r: [0, 0.08, 0], b: [0.05, -0.10, 0], n: [0.10, 0, 0], L: [0.125, -0.190, -0.110], R: [0.150, -0.215, 0.040], Lq: [0.2, 0.2, 0], Rq: [0.2, 0.2, 0], Lp: [0.7, -0.3, 1], Rp: [0.7, -0.3, 1], lk: 0, s: [0, 0] }],
    // four steps; the fingers snap low on 2 and 4
    [1.55, { R: [0.105, -0.115, -0.150], Rq: [-0.2, 0.3, 0.2] }], [2.0, { R: [0.225, -0.185, -0.060], Rq: [0.3, -0.4, 0], L: [0.150, -0.215, 0.040], h: [-0.016, -0.008, 0], r: [0, -0.10, 0], b: [0.05, 0.14, 0.04], n: [0.10, -0.22, -0.05] }, 'x'],
    [3.0, { R: [0.140, -0.215, 0.020], Rq: [0.2, 0.2, 0], L: [0.130, -0.195, -0.090], h: [0.016, -0.008, 0], r: [0, 0.08, 0], b: [0.05, -0.08, 0], n: [0.10, 0.04, 0] }],
    [3.55, { L: [0.105, -0.115, -0.150], Lq: [-0.2, 0.3, 0.2] }], [4.0, { L: [0.225, -0.185, -0.060], Lq: [0.3, -0.4, 0], h: [-0.012, -0.008, 0], r: [0, 0.10, 0], b: [0.05, -0.14, -0.04], n: [0.10, 0.22, 0.05] }, 'x'],
    // the rolled sleeves, one tug each
    [4.1, { R: [0.150, -0.165, -0.120], Rq: [0.4, 0.2, 0] }],
    [4.72, { L: [0.140, -0.095, -0.150], Lq: [0.4, 0.1, 0], Lp: [1, -0.4, 0.3], R: [-0.085, -0.045, -0.135], Rq: [0.7, 0.3, 0], Rp: [1, -0.5, 0.1], n: [-0.18, 0.34, 0], b: [0.01, 0.10, 0], h: [0.016, -0.010, 0], r: [0, 0, 0] }],
    [5.12, { L: [0.145, -0.110, -0.145], R: [-0.080, -0.010, -0.138] }, 'x'],
    [5.72, { R: [0.140, -0.095, -0.150], Rq: [0.4, 0.1, 0], Rp: [1, -0.4, 0.3], L: [-0.085, -0.045, -0.135], Lq: [0.7, 0.3, 0], Lp: [1, -0.5, 0.1], n: [-0.18, -0.34, 0], b: [0.01, -0.10, 0], h: [-0.016, -0.010, 0] }],
    [6.12, { R: [0.145, -0.110, -0.145], L: [-0.080, -0.010, -0.138] }, 'x'],
    // the waistcoat, down and straight
    [6.72, { L: [0.040, 0.050, -0.120], R: [0.040, 0.050, -0.120], Lq: [0.3, 0.7, 0], Rq: [0.3, 0.7, 0], Lp: [1, -0.4, 0.1], Rp: [1, -0.4, 0.1], n: [-0.10, 0, 0], b: [-0.03, 0, 0], h: [0, -0.012, 0] }],
    [7.10, { L: [0.045, 0.010, -0.122], R: [0.045, 0.010, -0.122], b: [0.08, 0, 0], n: [0.12, 0, 0], h: [0, -0.002, 0] }, 'x'],
    [7.6, { L: [0.045, 0.012, -0.122], R: [0.045, 0.012, -0.122] }],
    [8.0, { L: HANG, R: HANG, Lq: [0.2, 0.1, 0], Rq: [0.2, 0.1, 0], Lp: [0.7, -0.3, 1], Rp: [0.7, -0.3, 1], n: [0.24, 0.30, -0.04], b: [0.10, 0.05, 0], h: [0.010, -0.004, 0] }, 'x'], [8.35, { n: [0.24, 0.30, -0.04], b: [0.10, 0.05, 0] }],
    // steps with the snap up high, the face the other way
    [8.6, { R: [0.090, 0.020, -0.170], Rp: [0.9, -0.8, 0.1], Rq: [-0.6, 0.3, 0] }], [9.0, { R: [0.205, 0.215, -0.080], Rq: [-0.8, -0.3, 0], n: [0.12, 0.55, 0.06], h: [0.016, -0.008, 0], b: [0.05, 0.10, -0.06], L: [0.150, -0.215, 0.030] }, 'x'],
    [9.6, { L: [0.090, 0.020, -0.170], Lp: [0.9, -0.8, 0.1], Lq: [-0.6, 0.3, 0] }], [10.0, { L: [0.205, 0.215, -0.080], Lq: [-0.8, -0.3, 0], n: [0.12, -0.55, -0.06], h: [-0.016, -0.008, 0], b: [0.05, -0.10, 0.06], R: [0.150, -0.205, 0.030], Rq: [0.2, 0.1, 0] }, 'x'],
    [10.6, { R: [0.090, 0.020, -0.170], Rq: [-0.6, 0.3, 0] }], [11.0, { R: [0.205, 0.215, -0.080], Rq: [-0.8, -0.3, 0], n: [0.12, 0.55, 0.06], h: [0.016, -0.008, 0], b: [0.05, 0.10, -0.06], L: [0.150, -0.205, 0.030], Lq: [0.2, 0.1, 0] }, 'x'],
    [11.6, { L: [0.090, 0.020, -0.170], Lq: [-0.6, 0.3, 0] }], [12.0, { L: [0.205, 0.215, -0.080], Lq: [-0.8, -0.3, 0], n: [0.12, -0.50, -0.06], h: [-0.012, -0.008, 0], b: [0.05, -0.10, 0.06] }, 'x'],
    // the golden hand: a look at it, then once over the hair (post: handOnHair), and the tie
    [12.62, { R: [0.070, 0.110, -0.215], Rq: [0.2, 0.2, 0], Rp: [1, -0.7, 0.1], n: [-0.06, -0.14, 0], b: [0, 0.05, 0], h: [0, -0.008, 0], r: [0, 0, 0], L: HANG, Lq: [0.2, 0.1, 0], Lp: [0.7, -0.3, 1] }],
    [13.08, { R: [0.110, 0.160, -0.210], Rq: [-1.0, -0.2, 0], n: [0.02, -0.24, 0.02], b: [0.03, -0.05, 0] }, 'x'],
    [13.6, { R: [0.150, 0.270, -0.090], Rq: [-0.4, 0, 0], Rp: [0.9, -0.5, -0.3], n: [0.06, 0.06, 0.12], b: [0.05, 0.16, 0.02], h: [-0.010, -0.006, 0] }], [14.45, { R: [0.150, 0.270, -0.050], Rq: [-0.4, 0, 0], Rp: [0.9, -0.5, -0.3], n: [0.16, 0.02, 0.10], b: [0.06, 0.16, 0.02] }],
    [14.75, { R: [0.190, 0.240, -0.040] }], [15.0, { R: [0.230, 0.150, -0.120], Rq: [-0.8, -0.4, 0], Rp: [0.8, -0.8, 0.2], n: [0.06, -0.12, 0] }, 'x'],
    [15.35, { R: [0.000, 0.080, -0.118], Rq: [0.4, 0.7, 0], Rp: [1, -0.4, 0], n: [-0.10, 0.06, 0], h: [0, -0.008, 0], b: [0, 0, 0] }], [15.6, { R: [0.000, 0.062, -0.116], lk: 0 }, 'x'],
    // over the shoulder
    [16.05, { r: [0, 0.42, 0], b: [0.05, 0.55, 0.02], n: [0.06, -0.62, -0.10], h: [-0.018, -0.006, 0], R: [0.130, -0.200, -0.060], Rq: [0.2, 0.1, 0], Rp: [0.7, -0.3, 1], L: [0.135, -0.210, 0.020], lk: 0.7 }, 'x'],
    [16.5, { r: [0, 0.42, 0], b: [0.05, 0.55, 0.02], n: [0.06, -0.62, -0.10], h: [-0.018, -0.006, 0], lk: 0.7 }],
  ],
  pre(b) {
    live(b, 16, 0.6);
    const w = win(1, 1.01, 4.2, 4.6, b) + win(8.5, 8.9, 12.2, 12.6, b), u = b - Math.floor(b);     // heavy on the heel: a short give as each one lands
    add('h', 1, -0.007 * w * Math.exp(-u * 6) * sin(Math.min(1, u * 3) * PI)); add('n', 0, 0.05 * w * cos(b * TAU));
  },
  post(b) {                                                     // flat on the hair as in his portrait, and slowly back over it
    const w = win(13.2, 13.62, 14.5, 14.85, b); if (w <= 0) return;
    for (let i = 0; i < 12; i++) keep[i] = W[A.SHR + i];
    handOnHair(P, undefined, FT.stroke + 0.035 * (1 - ss(13.3, 13.62, b)) + 0.03 * ss(14.4, 14.8, b), 0.075 * ss(13.75, 14.5, b)); blend(A.SHR, w);
  },
  face: [[1, 'smug'], [4.7, 'calm'], [7.1, 'smug'], [13, 'brow'], [13.6, 'tendha'], [15, 'calm'], [16, 'smug']],
  HR: [[1, 'relax'], [1.5, 'pinch'], [2, 'snap'], [2.7, 'relax'], [4.6, 'pinch'], [5.5, 'relax'], [6.5, 'pinch'], [7.7, 'relax'], [8.5, 'pinch'], [9, 'snap'], [10.5, 'pinch'], [11, 'snap'], [12.4, 'relax'], [13.0, 'open'], [13.35, POSE.hair], [14.75, 'open'], [15.2, 'pinch'], [15.7, 'relax']],
  HL: [[1, 'relax'], [3.5, 'pinch'], [4, 'snap'], [4.6, 'relax'], [5.5, 'pinch'], [6.5, 'pinch'], [7.7, 'relax'], [9.5, 'pinch'], [10, 'snap'], [11.5, 'pinch'], [12, 'snap'], [12.6, 'relax']],
};

/* ------------------------------------------------------------------ TENDHA 5: Last Waltz, Bed Twelve */
const DC = -0.27, DR = 0.25;                                  // metres: the middle of the couple, and how far each is from it
const D0 = 0.95;                                               // they stand turned like this, so that both can be seen
const turnAt = (n) => D0 + (TAU - D0) * n / 6;
const turn3 = (b) => {                                         // round in six steps, bars 3 and 4; the rest of it after the dip
  if (b <= 7) return D0; if (b >= 13) return TAU + D0 * ss(19.05, 20.15, b);
  const n = Math.floor(b - 7), u = b - 7 - n; return turnAt(n + ss(0.05, 0.9, u));
};
/** Body units: a place (x beside, z behind him) in his own frame when the couple is turned by a. */
const spot = (a, x, z) => [(DR * TZ + z) * sin(a) + x * cos(a), DC * TZ + (DR * TZ + z) * cos(a) - x * sin(a)];
const stepTo = (S, a, b, ang, x, z, yaw, ...rest) => { const p = spot(ang, x, z); return [S, a, b, p[0], p[1], ang + yaw, ...rest]; };
/** The partner: base on the floor, lean (rad) and which way, turn. */
export function dripAt(b, o, e = null) {
  const way = GO ? ss(0, 1, GO.w) : 0, a = couple(b), ko = e && e.away !== undefined ? e : null, kk = ko ? ko.kx : 1;      // (with little room: closer, not so far away, not so low)
  let x = -DR * sin(a) * kk, z = DC - DR * cos(a) * kk;
  const out = ss(13.0, 14.0, b) * (1 - ss(14.6, 15.8, b));
  x += -0.60 * out * (ko ? ko.away : 1); z += 0.16 * out * (ko ? ko.away : 1);                           // sent away on its tube and called back
  const dip = ss(16.15, 17.1, b) * (1 - ss(18.7, 19.7, b)) * (1 - 0.62 * way);
  x += 0.30 * kk * (1 - way) * ss(16.0, 16.7, b) * (1 - ss(19.0, 19.9, b)); z += 0.10 * dip * kk;
  o.x = x; o.z = z; o.yaw = a; o.dip = dip;
  o.lean = 0.94 * dip * (ko ? ko.low : 1) + 0.05 * win(4, 4.6, 6.4, 7, b) * sin((b - 4) * TAU / 3) + 0.10 * win(7, 7.4, 12.6, 13, b) * sin((b - 7) * TAU / 3)
    - 0.16 * win(13, 13.3, 13.8, 14.3, b) + 0.14 * win(14.6, 14.9, 15.5, 16, b) + 0.07 * win(20, 20.4, 21, 21.3, b) - 0.05 * win(24.1, 24.2, 24.3, 24.7, b);
  // leans towards its own left hand side: (cos, sin) of the turn
  o.dx = -cos(a); o.dz = sin(a);
  return o;
}
/** On the way they go round twice: when he has it in his arm, and again after the dip. For any beat, the next time round as well. */
const evenly = (a, z, b) => { const r = 0.2, u = c01((b - a) / (z - a)), k = 2 * r * (1 - r); return u < r ? u * u / k : u > 1 - r ? 1 - (1 - u) ** 2 / k : (u - r / 2) / (1 - r); };
const wayTurn = (b) => { const n = Math.floor((b - 1) / 24); b -= n * 24; return 0.42 + TAU * (2 * n + evenly(5.6, 13, b) + evenly(18.0, 24.9, b)); };
const couple = (b) => { const a = turn3(b); return GO ? a + near(a, wayTurn(b)) * ss(0, 1, GO.w) : a; };
const WALTZ = treads(24, Array.from({ length: 24 }, (_, i) => [i % 2 ? 'R' : 'L', i + 1, [1.10, 0.98, 0.92][i % 3], i % 3 ? 0 : -0.02, i % 3 ? 0.28 : 0.6]));
const drip = {};
const dripSteps = () => {
  const o = [];
  for (let n = 0; n < 6; n++) {
    const S = n % 2 ? 'R' : 'L', a = turnAt(n + 1), s = S === 'L' ? -1 : 1, k = TZ;
    const cx = DR * sin(a) * k, cz = (DC + DR * cos(a)) * k, w = 0.055, f = n === 0 || n === 3 ? 0.05 : 0;       // (a long step on the one)
    o.push([S, 7 + n + 0.02, 7 + n + 0.66, cx + s * w * cos(a) - f * sin(a), cz - s * w * sin(a) - f * cos(a), a - s * 0.12, 0.028, 0, 0.8]);
  }
  o.push(['L', 13.05, 13.6, -0.100, -0.030, TAU + 0.45, 0.03], ['R', 13.3, 13.8, 0.060, 0.020, TAU - 0.25, 0.02],
    ['L', 15.95, 16.55, -0.250, -0.080, TAU + 0.85, 0.045, 0, 1.2], ['R', 16.3, 16.7, 0.075, 0.030, TAU - 0.45, 0.02], stepTo('L', 19.1, 19.72, TAU + D0, -0.055, -0.005, 0.12, 0.05), stepTo('R', 19.70, 20.2, TAU + D0, 0.055, 0.005, -0.12, 0.03),
    stepTo('R', 20.95, 21.2, TAU + D0, 0.070, 0.055, -0.30, 0.03, 0, 0), stepTo('R', 22.6, 23.05, TAU + D0, 0.055, 0.005, -0.12, 0.03));
  return o;
};
const T2 = TAU;
MOVES.drip = {
  beats: 24, bpm: 132,
  keys: [
    ...feet({ L: [...spot(D0, -0.055, -0.005), D0 + 0.12], R: [...spot(D0, 0.055, 0.005), D0 - 0.12] }, dripSteps()),
    [25, { Lf: [spot(D0, -0.055, -0.005)[0], 0, spot(D0, -0.055, -0.005)[1]], Lt: [0, T2 + D0 + 0.12, 0], Rf: [spot(D0, 0.055, 0.005)[0], 0, spot(D0, 0.055, 0.005)[1]], Rt: [0, T2 + D0 - 0.12, 0] }],
    [1, { h: [0, -0.005, 0], r: [0, 0, 0], b: [0.04, 0, 0], n: [0.05, 0, 0], L: [0.135, -0.220, 0.010], R: [0.030, 0.010, -0.115], Lq: [0.1, 0.1, 0], Rq: [0.4, 0.4, 0], Lp: [0.6, -0.3, 1], Rp: [0.9, -0.5, 0.1], lk: 0, s: [0, 0] }],
    [1.3, { b: [0.10, 0, 0], n: [0.10, 0, 0] }],
    [2.25, { h: [0, -0.012, 0.045], r: [-0.42, 0, 0], b: [-0.42, 0, 0], n: [-0.10, 0, 0], L: [0.060, -0.110, 0.125], Lp: [1, 0.1, 0.5], R: [0.030, 0.000, -0.120] }],
    [2.75, { h: [0, -0.012, 0.045], r: [-0.42, 0, 0], b: [-0.40, 0, 0], n: [0.35, 0, 0], L: [0.060, -0.110, 0.125], R: [0.110, 0.075, -0.225], Rq: [-1.35, 0, 0], Rp: [0.6, -1, 0.3] }],
    [3.6, { h: [0, -0.005, 0], r: [0, 0, 0], b: [0.03, 0, 0], n: [0.02, 0.05, 0.05], R: [0.110, -0.010, -0.235], L: [0.150, -0.180, -0.060], Lp: [0.8, -0.8, 0.4] }],
    [4.1, { R: [0.060, -0.030, -0.200], Rq: [0.2, 0.1, 0], L: [0.235, 0.080, -0.150], Lq: [0.4, 0.1, 0], n: [0.06, 0.12, 0.04], h: [0, -0.005, 0] }],
    [5.0, { h: [-0.026, -0.012, 0], b: [0.03, 0.05, 0.05], n: [0.06, 0.18, 0.06] }], [6.0, { h: [0.026, -0.012, 0], b: [0.03, -0.05, -0.05], n: [0.06, -0.10, -0.05] }],
    [7.0, { h: [0, -0.018, 0], b: [0.06, 0, 0], n: [0.12, 0.35, 0.05] }], [12.8, { h: [0, -0.008, 0], b: [0.06, 0, 0], n: [0.12, 0.35, 0.05], L: [0.235, 0.080, -0.150], R: [0.060, -0.030, -0.200] }],
    // away, and back
    [13.7, { L: [0.290, 0.060, -0.100], Lq: [0.5, -0.1, 0], Lp: [0.6, -0.8, 0.3], R: [0.260, 0.120, 0.020], Rq: [-0.6, -0.2, 0], Rp: [0.7, -0.8, 0.3], h: [-0.030, -0.016, 0], b: [0.05, 0.22, 0.10], n: [0.08, 0.45, 0.05], r: [0, 0.18, 0] }],
    [14.35, { L: [0.295, 0.055, -0.095], R: [0.265, 0.130, 0.020], n: [0.10, 0.40, 0.08], b: [0.06, 0.22, 0.12], h: [-0.034, -0.018, 0] }],
    [15.1, { L: [0.080, -0.010, -0.170], Lp: [0.9, -0.6, 0.4], b: [0.04, -0.10, -0.02], n: [0.06, 0.30, 0], h: [0.018, -0.010, 0], r: [0, 0, 0] }],
    [15.8, { L: [0.180, 0.040, -0.180], R: [0.080, -0.060, -0.200], Rq: [0.2, 0.1, 0], Rp: [0.6, -0.8, 0.4], b: [0, 0, 0], n: [0.05, 0.05, 0], h: [0, -0.008, 0] }],
    // the dip: his left leg takes both of them
    [16.4, { h: [-0.040, -0.030, -0.020], b: [-0.05, 0.10, 0.05], n: [-0.05, 0.10, 0] }],
    [17.15, { h: [-0.125, -0.150, -0.055], r: [-0.16, 0.30, 0.10], b: [-0.34, 0.18, 0.22], n: [0.06, 0.12, 0.10], kn: [0.10, 0.25] }], [18.6, { h: [-0.128, -0.154, -0.055], r: [-0.16, 0.30, 0.10], b: [-0.37, 0.18, 0.22], n: [0.02, 0.14, 0.14], kn: [0.10, 0.25] }],
    [19.6, { h: [-0.010, -0.020, -0.010], r: [0, 0, 0], b: [0.02, 0, 0.02], n: [0.05, 0, 0], kn: [0.10, 0.10] }],
    // it whispers something
    [20.35, { h: [0.012, -0.020, -0.025], r: [-0.08, 0.10, 0], b: [-0.10, 0.12, -0.10], n: [0.02, 0.55, -0.24], L: [0.180, 0.020, -0.170], R: [0.070, -0.030, -0.200] }], [20.92, { n: [0, 0.55, -0.26], b: [-0.11, 0.12, -0.10], h: [0.012, -0.022, -0.027] }],
    [21.15, { h: [0.012, -0.004, 0.030], r: [0.02, 0, 0], b: [0.18, -0.05, 0.02], n: [0.16, 0.05, 0.05], R: [0.015, 0.030, -0.120], Rq: [0.5, 0.2, 0], Rp: [1, -0.4, 0], s: [0.014, 0.014], lk: 0 }, 'x'],
    [21.6, { n: [0.10, 0.02, 0.04], lk: 0.8, b: [0.14, -0.05, 0.02] }], [22.1, { n: [0.04, -0.50, 0], lk: 0, s: [0, 0], h: [0.010, -0.006, 0.020] }], [22.45, { n: [0.02, 0.50, 0], b: [0.05, 0, 0], R: [0.015, 0.030, -0.120], Rq: [0.5, 0.2, 0], Rp: [1, -0.4, 0] }],
    [23.0, { h: [0, -0.014, -0.045], r: [-0.18, 0, 0], b: [-0.20, 0, 0], n: [0.10, 0.05, 0.08], R: [0.070, -0.030, -0.200], Rq: [0.2, 0.1, 0], Rp: [0.6, -0.8, 0.4] }], [23.4, { h: [0, -0.014, -0.050], r: [-0.18, 0, 0], b: [-0.21, 0, 0], n: [0.10, 0.05, 0.08], L: [0.180, 0.020, -0.170] }],
    [24.1, { h: [0, -0.005, 0], r: [0, 0, 0], b: [0.05, 0, 0], n: [0.02, 0, 0], L: [0.150, -0.050, -0.160], R: [0.100, -0.020, -0.210] }],
    [24.6, { R: [0.040, 0.000, -0.140], L: [0.150, -0.170, -0.050], Lp: [0.6, -0.3, 1], Lq: [0.1, 0.1, 0] }],
  ],
  pre(b) {
    live(b, 24);
    const a = turn3(b), k = C.k / SC, w = win(6.8, 7.2, 12.8, 13.2, b), u = (b - 7) / 3;
    V[O.g] = a; V[O.g + 1] = DR * sin(a) / k; V[O.g + 3] = (DC + DR * cos(a) + 0.0) / k;
    add('b', 1, 0.20 * (win(3.7, 4.1, 13.0, 13.3, b) + win(19.8, 20.3, 20.9, 21.05, b)));                // the arm round its waist takes the shoulder along
    add('h', 1, 0.011 * w * -cos(u * TAU)); add('b', 2, 0.05 * w * sin(u * TAU)); add('n', 2, 0.04 * w * sin(u * TAU)); add('h', 0, 0.012 * w * sin(u * TAU));
  },
  steps: (was, b) => WALTZ.heard(was, b),
  go(b, spb, G, w) {
    const k = C.k / SC, a = couple(b), u = ((b - 1) / 3) % 1, rise = swell(u, 0.62, 0.40);
    V[O.g] = a; V[O.g + 1] = DR * sin(a) / k; V[O.g + 3] = (DC + DR * cos(a)) / k;
    under(b, spb, G, w, WALTZ, { wide: 0.050, lift: 0.045, knee: 0.25, out: 0.10, path: (q, o) => { const y = o.yaw = wayTurn(q); o.x = DR * sin(y) / k; o.z = (DC + DR * cos(y)) / k; return o; } });
    toward('h', 0, V[O.h] * 0.35, w); toward('h', 1, V[hY] * 0.2 - 0.052 + 0.036 * rise, w); toward('h', 2, V[O.h + 2] * 0.35, w);
    for (let i = 0; i < 3; i++) toward('r', i, V[O.r + i] * 0.45, w);
    toward('b', 0, V[O.b] * 0.65 + 0.03, w); add('b', 2, 0.05 * w * sin((b - 1) / 3 * PI)); add('n', 2, 0.04 * w * sin((b - 1) / 3 * PI)); V[O.lk] *= 1 - 0.8 * w; toward('kn', 0, 0.14, w); toward('kn', 1, 0.14, w);
  },
  post(b) {
    dripAt(b, drip, E);
    const s = sin(drip.lean), c = cos(drip.lean), ux = drip.dx * s, uz = drip.dz * s, on = (d, side, w, px, py, pz) => grip(side, (drip.x + ux * d) * SC, c * d * SC, (drip.z + uz * d) * SC, ux, c, uz, w, px, py, pz);
    // the right hand at its waist, the left on its tube or, when it matters, on the pole
    const r = win(3.7, 4.1, 13.0, 13.25, b) + win(15.7, 16.0, 20.9, 21.05, b) + win(22.5, 22.9, 24.15, 24.5, b), dipW = win(16.0, 16.5, 19.3, 19.9, b);
    on(mix(1.24, 0.93, dipW), 1, c01(r));
    on(1.36, -1, c01(dipW + win(22.7, 23.0, 24.2, 24.5, b) + (GO ? ss(0, 1, GO.w) * (b < 12 ? 1 - ss(3.7, 4.1, b) : ss(23.8, 24.2, b)) : 0)), 0.8, -0.5, 0.5);      // (on the way it does not roll by itself)
  },
  face: [[1, 'calm'], [2.5, 'warm'], [7, 'bliss'], [13.2, 'smug'], [15, 'brow'], [17, 'warm'], [20.2, 'brow'], [21.1, 'ooh'], [22.3, 'sorryish'], [22.9, 'kiss'], [23.6, 'warm'], [24.5, 'calm']],
  HR: [[1, 'flat'], [2.4, 'open'], [3.8, 'grip'], [13.1, 'open'], [15.7, 'grip'], [21, 'flat'], [22.7, 'grip'], [24.3, 'flat']],
  HL: [[1, 'relax'], [2, 'fist'], [3.6, 'cup'], [4, 'grip'], [21, 'open'], [22.7, 'grip'], [24.3, 'relax']],
};

/* ------------------------------------------------------------------ LALA 1: Crash Cart Surf */
export const CART = { z: -0.50, top: 0.50, w: 0.62, len: 1.62 };
const cT = CART.top * LZ, cZ = CART.z * LZ;
/** The trolley rocks along its length (rad about z) and shivers on its bad wheel. */
export function cartAt(b, o) {
  const on = ss(3.1, 3.4, b) * (1 - ss(23.9, 24.6, b)), hit = b > 3.3 && b < 4.6 ? Math.exp(-(b - 3.3) * 3) * sin((b - 3.3) * 15) : 0;
  const wob = win(11, 14.4, 14.9, 15.5, b);
  o.roll = on * (0.022 * sin((b - 3) * PI) + 0.012 * sin((b - 3) * TAU + 1)) + 0.05 * hit + wob * 0.060 * sin((b - 11) * PI * 1.5);
  o.y = -0.012 * Math.abs(hit) + (b > 20.9 && b < 22 ? -0.012 * Math.exp(-(b - 20.9) * 4) * Math.abs(sin((b - 20.9) * 9)) : 0);
  return o;
}
const cart = {};
/** On the way: a run beside it with a hand on its edge, three steps, and up again (24.4 to 2.6). 1 while she does. */
const beside = (b) => (WAY && WAY.tight ? 0 : b > 12 ? ss(24.25, 24.6, b) : 1 - ss(2.45, 2.95, b));
const PUSH = treads(24, [['L', 24.5, 0.42, 0, 0.9], ['R', 1.0, 0.72, 0, 0.9], ['L', 2.0, 0.70, 0, 1], ['R', 8, 1, 0, 0], ['L', 9, 1, 0, 0]]);
const RUN = [0.155, -0.060, -0.130];
MOVES.surf = {
  beats: 24, bpm: 160,
  keys: [
    ...feet({ L: [-0.052, 0, 0.08], R: [0.052, 0, -0.08] }, [['L', 1.0, 1.6, -0.052, 0, 0.08, 0.13, 0, 0.8], ['R', 1.5, 2.1, 0.052, 0, -0.08, 0.13, 0, 0.8],
      ['L', 2.62, 3.32, -0.165, cZ, 0.55, 0.12, cT, 0.5], ['R', 2.62, 3.32, 0.160, cZ + 0.02, -0.25, 0.10, cT, 0.5],
      ['R', 14.7, 15.05, -0.008, cZ + 0.080, -0.20, 0.05, cT, 0]]),
    [1, { g: [0, 0, 0, 0], h: [0, -0.012, 0], r: [-0.05, 0, 0], b: [-0.08, 0.15, 0], n: [0.10, 0, 0], L: [0.150, -0.100, 0.060], R: RUN, Lq: [0.1, 0, 0], Rq: [0.1, 0, 0], Lp: [0.7, -0.4, 1], Rp: [0.7, -0.4, 1], lk: 0, s: [0, 0], kn: [0.12, 0.12] }],
    [1.5, { L: RUN, R: [0.150, -0.100, 0.060], b: [-0.08, -0.15, 0] }], [2.05, { L: [0.150, -0.100, 0.060], R: RUN, b: [-0.08, 0.15, 0] }],
    [2.45, { h: [0, -0.095, 0.010], r: [-0.25, 0, 0], b: [-0.30, 0, 0], n: [0.30, 0, 0], L: [0.170, -0.150, 0.150], R: [0.170, -0.150, 0.150], g: [0, 0, 0, 0] }],
    [2.95, { h: [0, 0.300, -0.02], r: [0, 0.15, 0], b: [0.05, 0, 0], n: [0, 0.2, 0], L: [0.260, 0.160, -0.080], R: [0.260, 0.160, -0.040], Lp: [0.6, -1, 0.3], Rp: [0.6, -1, 0.3], g: [0, 0, 0, cZ * 0.6] }],
    // low, arms wide, eyes on the horizon
    [3.36, { g: [0, 0, 0, cZ], h: [-0.006, cT - 0.165, 0.02], r: [-0.14, 0.42, 0], b: [-0.22, 0.10, 0], n: [0.18, 0.62, 0.04], L: [0.285, 0.070, -0.090], R: [0.270, 0.110, 0.030], Lq: [0.9, -0.1, 0], Rq: [0.9, -0.1, 0], kn: [0.35, 0.35] }, 'x'],
    [5.2, { h: [-0.020, cT - 0.150, 0.02], n: [0.18, 0.80, 0.04], L: [0.285, 0.100, -0.070], R: [0.270, 0.070, 0.030], b: [-0.18, 0.12, 0.04] }], [7.0, { h: [0.012, cT - 0.168, 0.02], L: [0.285, 0.050, -0.090], R: [0.270, 0.130, 0.020], b: [-0.24, 0.08, -0.05] }],
    [8.5, { h: [0, cT - 0.150, 0.02], n: [0.16, 0.70, 0], b: [-0.20, 0.10, 0], r: [-0.14, 0.42, 0], R: [0.270, 0.110, 0.020], Rq: [0.9, -0.1, 0], Rp: [0.6, -1, 0.3] }],
    // land?
    [9.2, { h: [0, cT - 0.040, 0], r: [0, 0.20, 0], b: [0.02, 0.10, 0], n: [0.05, 0.70, 0], R: [0.050, 0.262, -0.135], Rq: [1.3, 0.1, 0], Rp: [1, 0.1, 0], L: [0.250, 0.010, -0.060], kn: [0.2, 0.2] }],
    [10.6, { h: [0, cT - 0.036, 0], r: [0, -0.10, 0], b: [0.02, -0.10, 0], n: [0.06, -0.62, 0], R: [0.050, 0.262, -0.135], Rq: [1.3, 0.1, 0], Rp: [1, 0.1, 0] }],
    // it grows
    [11.3, { h: [0, cT - 0.090, 0], r: [0, 0, 0], b: [-0.05, 0, 0], n: [-0.10, 0, 0], R: [0.260, 0.060, 0], L: [0.260, 0.060, 0], Rq: [0.5, 0, 0], Lq: [0.5, 0, 0], Rp: [0.6, -0.8, 0.3], Lp: [0.6, -0.8, 0.3], kn: [0.3, 0.3] }],
    [14.6, { h: [0, cT - 0.080, 0], b: [0, 0, 0], n: [-0.05, 0, 0], R: [0.260, 0.060, 0], L: [0.260, 0.060, 0] }],
    // saved, on one leg
    [14.7, { Lf: [-0.165, cT, cZ], Lt: [0, 0.55, 0] }], [15.05, { Lf: [-0.250, cT + 0.215, cZ - 0.02], Lt: [-0.3, 0.7, 0], ku: [0.2, 0] }, 'x'],
    [15.08, { h: [0.045, cT - 0.045, 0], r: [0, 0, -0.18], b: [0.02, 0, -0.32], n: [0.05, 0, 0.30], L: [0.265, 0.180, -0.020], R: [0.165, 0.075, -0.090], Rq: [0.9, -0.3, 0], Lq: [0.9, -0.3, 0], kn: [0.30, 0.15] }, 'x'],
    [16.5, { h: [0.045, cT - 0.045, 0], r: [0, 0, -0.18], b: [0.02, 0, -0.32], n: [0.05, 0, 0.30], L: [0.265, 0.180, -0.020], R: [0.165, 0.075, -0.090], Lf: [-0.250, cT + 0.215, cZ - 0.02], Lt: [-0.3, 0.7, 0], ku: [0.2, 0], g: [0, 0, 0, cZ], Rt: [0, -0.20, 0], Rf: [-0.008, cT, cZ + 0.080] }],
    // right round
    [17.0, { h: [0.014, cT - 0.070, 0], r: [0, -0.25, 0], b: [0, -0.35, 0], n: [0, 0.20, 0], R: [0.250, 0.050, 0.060], L: [0.100, 0.050, -0.200], g: [-0.10, 0, 0, cZ] }],
    [17.7, { h: [0.014, cT - 0.012, 0], r: [0, 0, 0], b: [0.05, 0, 0], n: [0.05, 0, 0], L: [0.040, 0.040, -0.200], R: [0.040, 0.040, -0.200], Lq: [0.3, 0.5, 0], Rq: [0.3, 0.5, 0], Lp: [1, -0.3, 0], Rp: [1, -0.3, 0] }],
    [19.3, { h: [0.014, cT - 0.010, 0], L: [0.045, 0.250, -0.150], R: [0.045, 0.250, -0.150], n: [0.10, 0, 0], g: [T2 - 0.25, 0, 0, cZ] }],
    [19.75, { g: [T2, 0, 0, cZ], h: [0, cT - 0.080, 0], b: [0, 0, 0], L: [0.260, 0.180, -0.040], R: [0.260, 0.180, -0.040], Lp: [0.6, -1, 0.3], Rp: [0.6, -1, 0.3], Lq: [0.4, 0, 0], Rq: [0.4, 0, 0], n: [0.16, 0, 0], kn: [0.25, 0.25] }, 'x'],
    // down on the mattress, feet to the bow
    [20.15, { h: [0, cT - 0.030, 0], g: [T2, 0, 0, cZ], r: [0, 0, 0] }], [20.58, { h: [0, cT - 0.190, -0.01], g: [T2 + 0.8, 0.0, 0, cZ], r: [0.15, 0, 0], b: [-0.25, 0, 0], ku: [0.8, 0.8] }],
    [21.0, { h: [0, cT + 0.058 - 0.53, 0.02], g: [T2 + PI / 2, -0.03, 0, cZ], r: [0.18, 0, 0], b: [-0.22, 0, 0], n: [0.05, 0, 0], L: [0.150, -0.150, 0.110], R: [0.150, -0.150, 0.110], Lq: [0.9, -0.8, 0], Rq: [0.9, -0.8, 0], Lp: [0.6, -0.2, 1], Rp: [0.6, -0.2, 1], ku: [1.5, 1.5], kn: [0.1, 0.1] }, 'x'],
    [21.9, { h: [0, cT + 0.058 - 0.53, 0.02], r: [0.24, 0, 0], b: [-0.18, 0, 0], n: [0.12, 0.35, 0], lk: 0.6, g: [T2 + PI / 2, -0.04, 0, cZ] }],
    [22.5, { r: [0.45, 0, 0], b: [-0.20, 0, 0], L: [0.150, -0.150, 0.110], R: [0.150, -0.150, 0.110], lk: 0 }],
    [23.05, { h: [0, cT + 0.060 - 0.53, 0.10], r: [1.46, 0, 0], b: [0, 0, 0], n: [-0.32, 0.10, 0], L: [0.075, 0.205, 0.075], R: [0.075, 0.205, 0.075], Lq: [-0.6, 0.4, 0], Rq: [-0.6, 0.4, 0], Lp: [1, 0.5, 0.2], Rp: [1, 0.5, 0.2], g: [T2 + PI / 2, -0.26, 0, cZ] }],
    [23.4, { h: [0, cT + 0.060 - 0.53, 0.10], r: [1.46, 0, 0], b: [0, 0, 0], n: [-0.32, 0.35, 0], L: [0.075, 0.205, 0.075], R: [0.075, 0.205, 0.075], g: [T2 + PI / 2, -0.26, 0, cZ], lk: 0.3, ku: [1.5, 1.5] }],
    // over the side
    [23.7, { L: [0.060, 0.020, -0.120], R: [0.060, 0.020, -0.120], Lp: [0.8, -0.6, 0.3], Rp: [0.8, -0.6, 0.3], Lq: [0.2, 0.2, 0], Rq: [0.2, 0.2, 0], lk: 0, n: [-0.10, 0, 0], h: [0, cT + 0.080 - 0.53, 0.10], g: [T2 + PI / 2, -0.24, 0, cZ + 0.10] }],
    [24.12, { h: [0, cT + 0.030 - 0.53, 0.10], r: [1.36, 0, 0], g: [T2 + PI / 2, -0.20, 0, cZ + 0.42], b: [-0.10, 0, 0] }],
    [24.62, { h: [0, -0.150, 0.0], r: [-0.20, 0, 0], g: [T2, 0, 0, 0], b: [-0.30, 0, 0], n: [0.25, 0, 0], L: [0.200, -0.100, -0.100], R: [0.200, -0.100, -0.100], ku: [0, 0], kn: [0.3, 0.3] }, 'x'],
    [25, { h: [0, -0.012, 0], r: [-0.05, 0, 0], g: [T2, 0, 0, 0], b: [-0.08, 0.15, 0], n: [0.10, 0, 0], L: [0.150, -0.100, 0.060], R: RUN, Lq: [0.1, 0, 0], Rq: [0.1, 0, 0], Lp: [0.7, -0.4, 1], Rp: [0.7, -0.4, 1], lk: 0, s: [0, 0], kn: [0.12, 0.12], ku: [0, 0] }],
  ],
  pre(b) {
    live(b, 24, 0.5);
    const k = C.k / SC, w = win(11.0, 13.6, 14.55, 14.95, b), a = (b - 11) * PI * 1.5, W2 = win(12.0, 13.4, 14.5, 14.9, b), q = (b - 12) * TAU * 1.25;
    add('h', 0, 0.050 * w * sin(a)); add('b', 2, -0.42 * w * sin(a - 0.5)); add('r', 2, 0.15 * w * sin(a)); add('n', 2, 0.25 * w * sin(a - 1)); add('b', 0, 0.22 * w * sin(a * 0.66));
    for (const [S, d] of [['L', 0], ['R', PI]]) {                                          // arms go round like a mill
      add(S, 0, -0.03 * W2); add(S, 1, (0.17 * sin(q + d) + 0.02) * W2); add(S, 2, 0.17 * cos(q + d) * W2); if (d) { add(S, 0, -0.085 * W2 * Math.max(0, sin(q + d))); add(S, 1, -0.05 * W2 * Math.max(0, sin(q + d))); }      // (the right one stays out of the sail)
    }
    // the pirouette: the free foot rides at the knee, the standing one turns on the sheet
    const g = V[O.g], p = win(16.7, 17.3, 19.35, 19.7, b);
    if (b > 16.5 && b < 20.3) {
      const x = -0.020, z = -0.085, y0 = cT + 0.235, c = cos(g), s = sin(g), land = ss(19.3, 19.75, b);
      const tx = (x * c + z * s), tz = cZ - x * s + z * c, u = ss(16.7, 17.3, b);
      V[O.Lf] = mix(mix(V[O.Lf], tx, u), -0.150, land); V[O.Lf + 1] = mix(mix(V[O.Lf + 1], y0, u), cT, land); V[O.Lf + 2] = mix(mix(V[O.Lf + 2], tz, u), cZ, land);
      V[O.Lt + 1] = mix(0.7, 0.9, u) + g * (1 - 0) - (u < 1 ? 0 : 0); V[O.Lt] = mix(-0.5, 0, land);
      const y = g - 0.20 + 0.10 * ss(16.5, 17, b), q = ss(19.4, 19.75, b);                       // on the ball of the foot, which stays where it is
      V[O.Rf] = mix(0.0143 + 0.112 * sin(y), 0.120, q); V[O.Rf + 1] = cT + 0.03 * sin(PI * c01((b - 19.4) / 0.35)); V[O.Rf + 2] = mix(cZ - 0.0298 + 0.112 * cos(y), cZ, q);
      V[O.Rt + 1] = y - 0.15 * q; V[O.Rt] = -0.42 * p; V[O.ku] = 0.7 * p; V[O.kn] = mix(V[O.kn], 1.5, p);
    }
    if (b >= 20.3 && b < 25) {
      // sitting and lying: legs along the bow, then over the edge with the rest of her
      const u = ss(20.35, 20.95, b), c = CART.z / k + V[O.g + 3] - cZ, down = ss(24.05, 24.6, b), kick = win(21.5, 21.8, 22.5, 22.9, b), f = (b - 21.6) * TAU * 1.5, lie = ss(22.7, 23.1, b);
      const place = (S, x0, z0, y0, yaw0, ph, x1, dz, hx, hz) => {
        const kx = x1 + 0.03 * kick, ky = cT + 0.012 + kick * (0.17 + 0.13 * sin(f + ph));
        const lx = mix(kx, S === 'L' ? -0.43 : -0.38, lie), ly = mix(ky, S === 'L' ? cT + 0.004 : cT + 0.200, lie);
        V[O[S + 'f']] = mix(mix(x0, lx, u), hx, down); V[O[S + 'f'] + 1] = mix(mix(y0, ly, u) + 0.05 * sin(PI * u), 0, down); V[O[S + 'f'] + 2] = mix(mix(z0, c + dz, u), hz, down);
        V[O[S + 't'] + 1] = T2 + mix(mix(yaw0, PI / 2, u), hx < 0 ? 0.08 : -0.08, down); V[O[S + 't']] = mix(mix(0, mix(0.75, 0.3, lie), u), 0, down);
      };
      place('L', -0.150, cZ, cT, 0.65, 0, -0.42, 0.05, -0.052, 0); place('R', 0.120, cZ, cT, -0.25, PI, -0.42, -0.05, 0.052, 0);
    }
    // everything that stands on the trolley goes with it
    cartAt(b, cart);
    const up = ss(3.2, 3.4, b) * (1 - ss(23.8, 24.2, b)), t = Math.tan(cart.roll);
    if (up > 0) { V[O.Lf + 1] += (V[O.Lf] * t + cart.y / k) * up; V[O.Rf + 1] += (V[O.Rf] * t + cart.y / k) * up; add('h', 1, (cart.y / k + V[O.h] * t) * up * 0.7); add('r', 2, cart.roll * 0.4 * up); }
  },
  steps: (was, b) => (WAY && WAY.tight || b > 3 && b < 24 ? 0 : PUSH.heard(was, b)),
  flow: (b) => (b < 3.3 ? 0.94 + 0.06 * ss(1, 3.3, b) : 1 - 0.13 * ss(5, 22, b) + 0.07 * ss(24.3, 25, b)),      // it runs out a little until the next push
  go(b, spb, G, w) {
    const fl = beside(b), f = b > 12 ? ss(24.30, 24.58, b) * (fl > 0 ? 1 : 0) : fl > 0 ? 1 - ss(2.62, 2.74, b) : 0, top = 1 - fl;
    if (fl > 0) {
      const y = b > 12 ? T2 + PI / 2 : PI / 2 * (1 - ss(2.60, 3.25, b)), up = b > 12 ? ss(24.0, 24.3, b) : 1, bob = f * w; toward('g', 0, y, w * up); toward('g', 1, 0.060, bob); toward('g', 3, 0.035, bob);
      under(b, spb, G, f * w, PUSH, { wide: 0.045, lift: 0.150, knee: 0.7, out: 0.06, side: stageTurn(), path: (q, o) => { o.x = 0.060; o.z = 0.035; o.yaw = PI / 2; return o; } });
      const c = cos(b * PI), r = O.L; toward('h', 0, 0, bob); toward('h', 1, -0.060 + 0.030 * sin((b - 0.25) * TAU), bob * (b > 12 ? 1 : 1 - ss(2.1, 2.4, b))); toward('r', 0, -0.20, bob); toward('b', 0, -0.12, bob); toward('b', 1, 0.12 * c, bob); toward('n', 0, 0.22, bob); toward('n', 1, 0, bob);
      V[r] = mix(V[r], 0.150, bob); V[r + 1] = mix(V[r + 1], -0.090, bob); V[r + 2] = mix(V[r + 2], -0.030 - 0.110 * c, bob);
    }
    // on top: into the curve, on her heels to the left and on her toes to the right; and the start leaves her a little behind
    const l = Math.max(-1, Math.min(1, G.turn * G.v * 0.17)) * top * w, up = b > 20.6 && b < 24.4 && !(WAY && WAY.tight) ? 0.3 : 1, q = Math.max(-1, Math.min(1, G.push * 0.16)) * top * w * up;
    add('h', 2, 0.050 * l * up); add('h', 1, -0.030 * abs(l) * up); add('r', 0, 0.16 * l * up); add('b', 0, 0.16 * l * up); add('n', 0, -0.10 * l); add('n', 1, 0.20 * Math.max(-1, Math.min(1, G.turn * 0.5)) * top * w * up);
    add('L', 1, 0.045 * abs(l) * up); add('R', 1, 0.045 * abs(l) * up); add('h', 0, 0.040 * q); add('b', 2, -0.12 * q); add('r', 2, 0.05 * q);
  },
  /** A lintel is lower than a girl on a trolley: down, and the arms in. */
  duck(G) {
    if (G.top > 2.6 || GO.w < 0.2) return;
    headAt(HH); const over = HH.p[1] + FT.crown[0] + 0.05 - G.top; if (over <= 0) return;
    const d = c01(over / 0.25), y = Math.min(over, 0.42) / C.k; V[hY] -= y * 0.62; add('b', 0, -1.1 * y); add('r', 0, -0.9 * y); add('n', 0, 1.6 * y); for (const S of ['L', 'R']) { V[O[S] + 1] = mix(V[O[S] + 1], Math.min(V[O[S] + 1], 0.02), d); V[O[S]] *= 1 - 0.15 * d; }
    write();
  },
  post(b) {
    if (WAY && WAY.w && b > 0.9 && b < 3 || WAY && b > 24) { const w = beside(b) * ss(0, 1, WAY.w) * (b > 12 ? ss(24.45, 24.75, b) : 1 - ss(2.40, 2.62, b)); if (w > 0) grip(1, -0.17 * SC, (CART.top + 0.035) * SC, (CART.z + CART.w / 2 * E.kz - 0.02) * SC, -1, 0.1, 0.1, w, 0.5, -0.4, 1); }
    if (b > 23.35 && b < 24.2 && (WAY ? WAY.flip : !E.up)) { const u = c01((b - 23.35) / 0.85); rigid(0, TAU * (u * u * (3 - 2 * u)), 0, W[A.HP + 1], W[A.HP + 2]); }
  },
  face: [[1, 'grin'], [2.4, 'strain'], [3.3, 'grin'], [9.1, 'brow'], [11.2, 'worry'], [12.5, 'terror'], [15.1, 'worry'], [16.0, 'grin'], [21, 'smile'], [23, 'bliss'], [24, 'worry'], [24.6, 'grin']],
  HR: [[1, 'fist'], [2.7, 'open'], [9, 'flat'], [11, 'open'], [17, 'relax'], [19.6, 'open'], [20.8, 'flat'], [22.8, 'cup'], [23.9, 'open'], [24.8, 'fist']],
  HL: [[1, 'fist'], [2.7, 'open'], [17, 'relax'], [19.6, 'open'], [20.8, 'flat'], [22.8, 'cup'], [23.9, 'open'], [24.8, 'fist']],
};

/* ------------------------------------------------------------------ LALA 2: Three Rounds, No Visitors */
export const BELL = { x: -0.52, y: 1.22, z: -0.10 };            // the kidney dish, metres
const GL = { L: [0.050, 0.130, -0.165], R: [0.040, 0.115, -0.125] }, GP = [0.55, -1, 0.15];
const fists = (b) => {                                          // eight in four beats: which hand, and how far out (0..1)
  const u = (b - 13) * 2 + 0.3, n = Math.floor(u), f = u - n; return n < 0 || n > 7 ? [0, 0] : [n % 2 ? 1 : -1, f < 0.3 ? (f / 0.3) ** 1.6 : (1 - (f - 0.3) / 0.7) ** 1.5];
};
MOVES.boxing = {
  beats: 32, bpm: 172,
  keys: [
    ...feet({ L: [-0.062, -0.090, -0.18], R: [0.080, 0.085, -0.85] }, [
      ['R', 12.0, 12.45, 0.085, 0.145, -0.85, 0.02, 0, 0], ['L', 12.3, 12.75, -0.055, -0.020, -0.18, 0.02, 0, 0], ['L', 16.55, 16.9, -0.062, -0.090, -0.18, 0.02, 0, 0], ['R', 17.1, 17.5, 0.090, 0.130, -0.80, 0.02, 0, 0],
      ['R', 20.9, 21.4, 0.095, 0.080, -0.80, 0.05], ['R', 25.2, 25.7, 0.065, 0.100, -0.20, 0.03], ['L', 28.7, 29.2, -0.060, -0.030, 0.10, 0.04], ['R', 29.0, 29.5, 0.065, 0.000, -0.10, 0.05],
      ['L', 29.7, 30.1, -0.075, -0.010, 0.55, 0.05], ['R', 30.2, 30.6, 0.050, 0.020, 0.30, 0.05], ['L', 30.7, 31.1, -0.050, -0.020, -0.25, 0.05], ['R', 31.2, 31.6, 0.075, 0.000, -0.60, 0.05],
      ['L', 31.8, 32.3, -0.062, -0.090, -0.18, 0.04], ['R', 32.3, 32.85, 0.080, 0.085, -0.85, 0.04]], true),
    [1, { h: [0, -0.045, 0], r: [-0.05, -0.50, 0], b: [-0.12, 0, 0], n: [0.02, 0.42, 0], L: [0.115, -0.060, -0.140], R: [0.115, -0.080, -0.120], Lq: [0, 0.1, 0], Rq: [0, 0.1, 0], Lp: [0.7, -1, 0.5], Rp: [0.7, -1, 0.5], lk: 0, s: [0, 0], kn: [0.12, 0.20], ku: [0, 0] }],
    [2.0, { n: [0.12, 0.40, 0.42], L: [0.125, -0.110, -0.110], R: [0.125, -0.120, -0.100] }], [2.6, { n: [0.36, 0.40, 0] }], [3.2, { n: [0.08, 0.40, -0.42], s: [0.012, 0.012] }], [3.8, { n: [-0.26, 0.42, 0], s: [0, 0], L: [0.115, -0.060, -0.140], R: [0.115, -0.080, -0.120] }],
    [4.5, { L: GL.L, R: GL.R, Lp: GP, Rp: GP, n: [0.02, 0.42, 0], b: [-0.14, 0.05, 0] }],
    // jab, jab, cross, hook
    [4.82, { L: [0.045, 0.120, -0.145], b: [-0.12, 0.14, 0] }], [5.0, { L: [0.185, 0.115, -0.275], Lq: [1.2, 0, 0], b: [-0.18, -0.24, 0], h: [0, -0.052, -0.020] }, 'x'], [5.45, { L: GL.L, Lq: [0, 0.1, 0], b: [-0.13, 0.08, 0], h: [0, -0.045, 0] }],
    [5.82, { L: [0.045, 0.120, -0.145], b: [-0.12, 0.14, 0] }], [6.0, { L: [0.185, 0.120, -0.275], Lq: [1.2, 0, 0], b: [-0.18, -0.24, 0], h: [0, -0.052, -0.022] }, 'x'], [6.42, { L: GL.L, Lq: [0, 0.1, 0], b: [-0.13, -0.12, 0], r: [-0.05, -0.62, 0], h: [0, -0.050, 0.010] }],
    [6.72, { R: [0.055, 0.100, -0.110], Rt: [0, -0.85] }],
    [7.0, { R: [-0.020, 0.125, -0.330], Rq: [1.2, 0, 0], Rp: [0.8, -0.6, 0.2], r: [-0.08, 0.12, 0], b: [-0.18, 0.42, 0], n: [0.02, -0.20, 0], h: [0, -0.050, -0.030], Rt: [-0.45, -0.30] }, 'x'],
    [7.5, { R: GL.R, Rq: [0, 0.1, 0], Rp: GP, r: [-0.05, 0.10, 0], b: [-0.14, 0.46, 0.05], n: [0.02, -0.18, 0], L: [0.170, 0.070, -0.080], Lp: [1, 0, 0.5] }],
    [8.0, { L: [0.010, 0.115, -0.240], Lq: [0.9, 0.2, 0], Lp: [1, 0.15, 0.1], r: [-0.05, -0.65, 0], b: [-0.14, -0.45, -0.06], n: [0.02, 0.70, 0], h: [0.010, -0.055, 0], Rt: [-0.15, -0.75] }, 'x'],
    [8.55, { L: GL.L, Lq: [0, 0.1, 0], Lp: GP, r: [-0.05, -0.50, 0], b: [-0.14, 0, 0], n: [0.02, 0.42, 0], h: [0, -0.050, 0], Rt: [0, -0.85] }],
    // slip, slip, up through the middle, back out
    [9.0, { h: [-0.040, -0.090, 0], b: [-0.24, 0.10, 0.34], n: [0.10, 0.35, -0.22] }, 'x'], [9.55, { h: [0, -0.115, 0], b: [-0.32, 0, 0], n: [0.22, 0.40, 0] }], [10.0, { h: [0.045, -0.085, 0], b: [-0.24, -0.20, -0.36], n: [0.10, 0.50, 0.22] }, 'x'],
    [10.6, { h: [0.040, -0.140, 0.010], r: [-0.05, -0.62, 0], b: [-0.34, -0.22, -0.16], R: [0.080, -0.100, -0.110], Rq: [-1.0, 0.2, 0], n: [0.28, 0.45, 0] }],
    [11.0, { h: [0.010, -0.010, -0.025], r: [0.02, 0.05, 0], b: [0.04, 0.34, 0], R: [-0.010, 0.245, -0.215], Rq: [-1.4, 0.2, 0], Rp: [0.4, -1, 0], n: [0.10, -0.10, 0], Rt: [-0.6, -0.35] }, 'x'],
    [11.6, { R: GL.R, Rq: [0, 0.1, 0], Rp: GP, Rt: [0, -0.85], r: [-0.05, -0.50, 0], b: [-0.12, 0, 0], n: [0.02, 0.42, 0], h: [0, -0.040, 0] }], [12.6, { h: [0.005, -0.050, 0.060], b: [-0.12, 0, 0] }],
    [13.0, { h: [0.005, -0.058, 0.055], b: [-0.20, 0, 0], L: GL.L, R: GL.R, n: [0, 0.42, 0], Lq: [0, 0.1, 0], Rq: [0, 0.1, 0] }], [16.8, { h: [0.005, -0.058, 0.040], b: [-0.20, 0, 0], L: GL.L, R: GL.R, n: [0, 0.42, 0], Lp: GP, Rp: GP, s: [0, 0] }],
    // and takes one, slowly
    [17.06, { n: [0.36, 0.95, 0.24], b: [0.16, 0.30, 0.10], h: [0.004, -0.050, 0.050] }, 'x'],
    [17.8, { n: [0.42, 0.75, 0.30], b: [0.24, 0.16, 0.12], h: [0.020, -0.070, 0.090], L: [0.200, -0.020, -0.130], R: [0.210, 0.000, -0.060], Lp: [0.7, -1, 0.4], Rp: [0.7, -1, 0.4], Lq: [0.5, -0.4, 0], Rq: [0.5, -0.4, 0], kn: [0.3, 0.3] }],
    [18.6, { n: [0.05, 0.30, -0.25], b: [0.02, 0.05, -0.12], h: [-0.020, -0.075, 0.030], L: [0.150, -0.170, -0.040], R: [0.150, -0.140, -0.080] }],
    // one moment
    [18.95, { n: [0.06, 0.20, 0.10], lk: 0.9, R: [0.150, 0.165, -0.190], Rq: [-1.3, 0, 0], Rp: [0.7, -1, 0.1], b: [0.02, 0.12, 0], h: [0, -0.050, 0.030], r: [0, -0.25, 0] }, 'x'],
    [19.35, { n: [0.04, 0.15, 0.10], lk: 0.6, R: [0.150, 0.160, -0.190], h: [0, -0.080, 0.030], Rt: [0, -0.80] }],
    [19.72, { h: [0.006, -0.265, 0.025], r: [-0.18, -0.10, 0], b: [-0.62, 0, 0], n: [-0.10, 0, 0], lk: 0, kn: [0.05, 0.10], ku: [0.6, 0], Rt: [-0.95, -0.35], R: [0.060, -0.180, -0.220], Rq: [0.6, 0.4, 0], L: [0.060, -0.180, -0.220], Lq: [0.6, 0.4, 0] }],
    [20.62, { h: [0.006, -0.265, 0.025], r: [-0.18, -0.10, 0], b: [-0.62, 0, 0], n: [-0.10, 0, 0], ku: [0.6, 0], Rt: [-0.95, -0.35], R: [0.060, -0.180, -0.220], L: [0.060, -0.180, -0.220] }],
    [20.9, { Rt: [-0.5, -0.80] }], [21.1, { h: [0, -0.060, 0.010], r: [-0.05, -0.50, 0], b: [-0.12, 0, 0], n: [0.02, 0.42, 0], ku: [0, 0], L: GL.L, R: GL.R, Lq: [0, 0.1, 0], Rq: [0, 0.1, 0], Lp: GP, Rp: GP, kn: [0.12, 0.20], Rt: [0, -0.80] }],
    // the last one comes from the cellar
    [22.2, { h: [0.040, -0.150, 0.030], r: [-0.10, -0.85, 0], b: [-0.34, -0.50, -0.20], n: [0.25, 0.85, 0.05], R: [0.150, -0.190, 0.020], Rq: [-0.6, 0.2, 0], Rp: [0.7, -0.6, 1], L: [0.080, 0.120, -0.180] }],
    [22.55, { h: [0.042, -0.158, 0.034], b: [-0.36, -0.54, -0.20], R: [0.155, -0.195, 0.035], Rt: [0, -0.80] }],
    [23.0, { h: [-0.010, 0.022, -0.035], r: [0.06, 0.25, 0], b: [0.16, 0.45, 0.10], n: [0.34, -0.15, 0], R: [0.040, 0.370, -0.085], Rq: [-1.4, 0.1, 0], Rp: [0.5, -1, 0.2], L: [0.160, -0.120, 0.060], Lp: [0.7, -0.3, 1], Rt: [-0.80, -0.20], s: [0, 0.018] }, 'x'],
    [24.2, { h: [-0.010, 0.012, -0.035], r: [0.06, 0.25, 0], b: [0.16, 0.45, 0.10], n: [0.38, -0.15, 0], R: [0.040, 0.368, -0.085], Rq: [-1.4, 0.1, 0], Rt: [-0.75, -0.20], L: [0.160, -0.120, 0.060], s: [0, 0.018] }],
    // the bell; and the count
    [24.65, { h: [0, -0.030, 0], r: [0, -0.10, 0], b: [-0.02, -0.20, 0], n: [0, 0.60, 0], R: [0.110, 0.020, -0.120], Rq: [0, 0.1, 0], Rp: GP, L: [0.040, 0.100, -0.160], Lp: [1, -0.3, 0], s: [0, 0], Rt: [0, -0.60] }],
    [25.0, { L: [0.280, 0.080, -0.090], Lq: [0.2, -0.3, 0], b: [0, 0.22, 0.05], n: [0.02, 0.75, 0] }, 'x'],
    [25.55, { h: [0, -0.120, 0.010], L: [0.140, -0.080, -0.140], b: [-0.30, 0, 0], n: [-0.10, 0, 0], r: [-0.10, 0, 0], Rt: [-0.3, -0.20], kn: [0.1, 0.1] }],
    [25.85, { h: [0.006, -0.265, 0.030], r: [-0.30, -0.10, 0], b: [-0.62, 0, 0], n: [0.06, 0, 0], Rt: [-0.95, -0.20], ku: [0.6, 0], L: [0.100, -0.120, -0.190], Lq: [0.9, 0, 0], Lp: [1, -0.2, 0.3], R: [0.120, -0.120, -0.200], Rq: [1.2, -0.6, 0] }],
    [28.35, { h: [0.006, -0.265, 0.030], r: [-0.30, -0.10, 0], b: [-0.62, 0, 0], n: [0.06, 0, 0], Rt: [-0.95, -0.20], ku: [0.6, 0], L: [0.100, -0.120, -0.190], R: [0.120, -0.120, -0.200] }],
    // and the winner
    [28.95, { h: [0, -0.060, 0.030], r: [-0.05, 0, 0], b: [-0.12, 0, 0], n: [0.05, 0, 0], Rt: [-0.2, -0.20], ku: [0, 0], R: [0.100, 0.150, -0.140], L: [-0.040, 0.120, -0.170], Lp: [0.6, -1, 0] }],
    [29.4, { h: [0, -0.008, 0], b: [0.10, 0, 0.06], n: [0.24, 0.10, 0], R: [0.055, 0.372, -0.075], Rq: [-0.6, 0, 0], Rp: [1, -0.2, -0.2], L: [-0.030, 0.312, -0.090], Lq: [0.4, 0.2, 0], Lp: [1, 0.1, -0.2], r: [0, 0, 0] }, 'x'],
    [30.3, { r: [0, 0.55, 0], n: [0.24, 0.20, 0.05], lk: 0 }], [31.5, { r: [0, -0.50, 0], n: [0.24, -0.20, -0.05] }], [31.9, { R: [0.055, 0.370, -0.075], L: [-0.030, 0.310, -0.090], h: [0, -0.008, 0], b: [0.10, 0, 0.06] }],
  ],
  pre(b, spb) {
    live(b, 32, 0.6);
    const w = win(1, 1.01, 12.8, 13, b) + win(21, 21.3, 21.7, 22, b) + win(32.4, 32.95, 33.1, 33.2, b) + 0.7 * win(29.3, 29.6, 32, 32.5, b), f = abs(sin(b * PI));       // always on the toes
    add('h', 1, 0.017 * w * f); V[O.Lt] -= 0.16 * w * f; V[O.Rt] -= 0.16 * w * f;
    if (b >= 12.8 && b < 17) {
      const [s, e] = fists(b), S = s < 0 ? 'L' : 'R', to = s < 0 ? [0.170, 0.120, -0.270] : [-0.030, 0.120, -0.320];
      for (let i = 0; i < 3; i++) V[O[S] + i] = mix(V[O[S] + i], to[i] + (i === 1 ? 0.03 * sin(b * 9) : 0), e);
      add(S + 'q', 0, 1.1 * e); add('b', 1, s * 0.34 * e); add('r', 1, s * 0.10 * e); add('h', 1, -0.006 * e);
    }
    const y = win(17.2, 17.9, 18.4, 18.9, b), t = (b - 17) * spb;                              // the floor is a boat
    add('h', 0, 0.030 * y * sin(t * 7)); add('b', 2, -0.16 * y * sin(t * 7 - 0.6)); add('n', 2, 0.2 * y * sin(t * 7 - 1.4));
    const c = win(29.4, 29.7, 31.8, 32.1, b); add('R', 1, 0.010 * c * sin(b * TAU)); add('L', 1, 0.010 * c * sin(b * TAU));
  },
  post(b) {
    const k = C.k, tie = win(19.55, 19.8, 20.55, 20.8, b), f = b * TAU * 1.1;                     // the lace of the left shoe
    const x = -0.062 * k, z = -0.170 * k, y = 0.075 * k;
    grip(-1, x - 0.035 - 0.030 * abs(sin(f)), y + 0.035 * abs(sin(f)), z, 0.2, 0.2, -1, tie, 1, -0.2, 0.2);
    grip(1, x + 0.035 + 0.030 * abs(sin(f)), y + 0.035 * abs(sin(f)), z, -0.2, 0.2, -1, tie, 1, -0.2, 0.2);
    grip(-1, ((E.bell || BELL.x) + 0.03) * SC, BELL.y * SC, BELL.z * SC, 0, 1, 0, win(24.75, 25.0, 25.0, 25.3, b), 1, -0.3, 0.3);
    if (b > 25.6 && b < 28.7) { const u = b - Math.floor(b), up = b < 26 ? 1 : u < 0.55 ? sin(PI * 0.5 * u / 0.55) : 1 - ((u - 0.55) / 0.45) ** 2.4; grip(1, 0.24, 0.035 + 0.30 * (b > 28 ? Math.min(1, u * 1.5) : up), -0.44 * Math.min(1, E.r / 0.6), -0.3, 0, -1, win(25.65, 25.9, 28.1, 28.6, b), 1, 0.4, 0.4); }
  },
  face: [[1, 'grin'], [4.6, 'strain'], [12.6, 'grin'], [13, 'strain'], [17.02, 'dizzy'], [18.9, 'brow'], [19.6, 'calm'], [21.2, 'strain'], [23.1, 'yell'], [24.6, 'grin'], [25.8, 'yell'], [29, 'grin']],
  HR: [[1, 'fist'], [17.6, 'loose'], [18.8, 'point'], [19.6, 'pinch'], [20.8, 'fist'], [25.6, 'flat'], [28.6, 'fist']],
  HL: [[1, 'fist'], [17.6, 'loose'], [19.6, 'pinch'], [20.8, 'fist'], [25.6, 'claw'], [28.8, 'grip'], [32, 'fist']],
};

/* ------------------------------------------------------------------ LALA 3: Do Not Wake Bay C */
const POCK = [0.108, -0.150, -0.072], PQ = [0.7, 0.55, 0], PP = [1, -0.1, 0.7];
const tapFeet = (n0, n1, amp, tip) => {                      // heel out in front and home again, left, right, left…; the other knee gives
  const o = [];
  for (let n = n0; n <= n1; n++) {
    const S = (n - n0) % 2 ? 'R' : 'L', s = S === 'L' ? -1 : 1, x = s * 0.056, f = S + 'f', t = S + 't', y = s * -0.12;
    o.push([n - 0.42, { [f]: [x, 0, 0], [t]: [tip, y] }], [n - 0.2, { [f]: [x + s * 0.02 * amp, 0.030 * amp, -0.03 * amp], [t]: [-0.1, y - s * 0.1] }],
      [n, { [f]: [x + s * 0.045 * amp, 0, -0.105 * amp], [t]: [tip ? tip * 0.6 : 0.42, y - s * 0.30 * amp] }, 'x'], [n + 0.22, { [f]: [x + s * 0.045 * amp, 0, -0.105 * amp], [t]: [tip ? tip * 0.6 : 0.36, y - s * 0.30 * amp] }],
      [n + 0.40, { [f]: [x + s * 0.015 * amp, 0.022 * amp, -0.03 * amp], [t]: [0.05, y] }], [n + 0.56, { [f]: [x, 0, 0], [t]: [tip, y] }]);
  }
  return o;
};
/* Two small steps to a beat, up on the toes, every foot lifted as if the floor were asleep too. */
const TIPTOE = treads(16, Array.from({ length: 32 }, (_, i) => [i % 2 ? 'L' : 'R', 1 + i / 2, 0.54, -0.02, 0]));
MOVES.quiet = {
  beats: 16, bpm: 84,
  keys: [
    ...feet({ L: [-0.056, 0, 0.12], R: [0.056, 0, -0.12] }, []),
    ...tapFeet(3, 8, 1, 0), [8.62, { Lf: [-0.056, 0, 0], Lt: [0, 0.12] }],
    [9.0, { Lf: [-0.075, 0.120, 0.130], Lt: [-0.55, 0.20], ku: [0.1, 0] }, 'x'], [11.95, { Lf: [-0.075, 0.120, 0.130], Lt: [-0.55, 0.20], ku: [0.1, 0] }], [12.6, { Lf: [-0.056, 0, 0], Lt: [0, 0.12], ku: [0, 0] }],
    [12.7, { Rt: [0, -0.12], Rf: [0.056, 0, 0] }], ...tapFeet(13, 15, 0.5, -0.45), [15.8, { Lt: [0, 0.12], Rt: [0, -0.12] }],
    [1, { h: [0, -0.014, 0], r: [0, 0, 0], b: [-0.05, 0, 0], n: [0.02, 0, 0], L: [0.130, -0.220, -0.040], R: [0.090, -0.050, -0.180], Lq: [0.1, 0.1, 0], Rq: [-0.4, 0.2, 0], Lp: [0.7, -0.3, 1], Rp: [0.8, -1, 0.2], lk: 0, s: [0, 0], kn: [0.15, 0.15], ku: [0, 0] }],
    [1.3, { R: [0.010, 0.072, -0.176], Rq: [-0.15, -0.20, 0.55], Rp: [0.35, -1, 0.05], h: [0, -0.030, -0.006], b: [-0.16, 0, 0], n: [0.06, 0, 0.08], s: [0.012, 0.012], lk: 0 }, 'x'],      // (no turning to the camera here: the finger would miss the mouth)
    [1.75, { R: [0.010, 0.072, -0.176], Rq: [-0.15, -0.20, 0.55], n: [0.06, 0, 0.08], lk: 0, h: [0, -0.030, -0.006], b: [-0.16, 0, 0] }],
    [2.1, { R: [0.078, 0.095, -0.115], L: [0.078, 0.095, -0.115], Rq: [0.2, 0.2, 0], Lq: [0.2, 0.2, 0], Rp: [0.8, -0.8, 0.2], Lp: [0.8, -0.8, 0.2], n: [-0.18, 0, 0], s: [0, 0], lk: 0, h: [0, -0.016, 0], b: [-0.05, 0, 0] }],
    [2.5, { R: [0.128, 0.205, -0.004], L: [0.128, 0.205, -0.004], Rp: [1, -0.4, 0.2], Lp: [1, -0.4, 0.2], n: [0.04, 0, 0] }, 'x'],
    [2.95, { L: POCK, R: POCK, Lq: PQ, Rq: PQ, Lp: PP, Rp: PP, n: [0.02, 0.05, 0] }], [8.5, { L: POCK, R: POCK, Lq: PQ, Rq: PQ, Lp: PP, Rp: PP, b: [-0.05, 0, 0], n: [0.02, 0.05, 0], h: [0, -0.016, 0], r: [0, 0, 0] }],
    // an elbow meets something that was asleep
    [8.72, { R: [0.140, -0.120, -0.090], b: [-0.02, 0.18, 0.08] }],
    [9.0, { R: [0.120, -0.040, -0.110], Rq: [0.6, 0.3, 0], Rp: [1, 0.35, 0.3], b: [0.02, -0.22, -0.20], n: [0.04, -0.12, 0.12], h: [0.036, -0.012, 0], r: [0, 0, -0.06], L: [0.170, -0.060, -0.130], Lq: [1.1, -0.5, 0], Lp: [0.9, -0.6, 0.4], s: [0.022, 0.022] }, 'x'],
    [11.9, { R: [0.120, -0.040, -0.110], Rq: [0.6, 0.3, 0], Rp: [1, 0.35, 0.3], b: [0.02, -0.22, -0.20], n: [0.04, -0.12, 0.12], h: [0.036, -0.012, 0], r: [0, 0, -0.06], L: [0.170, -0.060, -0.130], Lq: [1.1, -0.5, 0], Lp: [0.9, -0.6, 0.4], s: [0.022, 0.022], br: 0 }],
    [12.15, { s: [0.026, 0.026], br: 1.2 }], [12.62, { s: [-0.004, -0.004], b: [-0.18, 0, 0], n: [-0.12, 0, 0], h: [0, -0.034, 0], r: [0, 0, 0], R: [0.120, -0.200, -0.060], L: [0.120, -0.200, -0.060], Rq: [0.2, 0.2, 0], Lq: [0.2, 0.2, 0], Rp: [0.7, -0.3, 1], Lp: [0.7, -0.3, 1], br: -1 }],
    [12.95, { R: [0.140, -0.050, -0.190], L: [0.140, -0.050, -0.190], Rq: [1.3, -0.5, 0], Lq: [1.3, -0.5, 0], Rp: [1, -0.4, 0.4], Lp: [1, -0.4, 0.4], b: [-0.10, 0, 0], n: [-0.10, 0, 0], h: [0, 0.006, 0], br: 0, s: [0.010, 0.010] }],
    [13.4, { R: [0.140, -0.115, -0.180], L: [0.140, -0.115, -0.180] }], [13.8, { R: [0.140, -0.080, -0.185], L: [0.140, -0.080, -0.185] }], [14.2, { R: [0.135, -0.140, -0.160], L: [0.135, -0.140, -0.160], Rq: [1.3, -0.5, 0], Lq: [1.3, -0.5, 0] }],
    [14.8, { R: [0.125, -0.170, -0.120], L: [0.125, -0.170, -0.120], h: [0, 0.006, 0], b: [-0.08, 0, 0], n: [-0.02, 0, 0] }],
    [15.55, { R: [0.126, 0.205, -0.004], L: [0.126, 0.205, -0.004], Rq: [0.2, 0.2, 0], Lq: [0.2, 0.2, 0], Rp: [1, -0.4, 0.2], Lp: [1, -0.4, 0.2], h: [0, -0.014, 0], b: [-0.03, 0, 0], n: [-0.08, 0, 0], s: [0, 0] }],
    [15.95, { Rp: [0.8, -0.8, 0.2], Lp: [0.8, -0.8, 0.2], R: [0.078, 0.095, -0.115], L: [0.078, 0.095, -0.115], n: [-0.10, 0, 0] }],
    [16.35, { R: [0.110, 0.045, -0.240], Rq: [0.05, 0, 0.35], Rp: [0.6, -1, 0.3], L: [0.130, -0.200, -0.050], Lq: [0.1, 0.1, 0], Lp: [0.7, -0.3, 1], n: [0.06, -0.10, 0.06], b: [0, 0.08, 0], lk: 0.8 }, 'x'],
    [16.7, { R: [0.110, 0.045, -0.240], Rq: [0.05, 0, 0.35], n: [0.06, -0.10, 0.06], lk: 0.6 }],
  ],
  pre(b) {
    live(b, 16, 1 - win(8.9, 9, 11.9, 12, b));
    const w = win(2.7, 3, 8.5, 8.75, b) + 0.45 * win(12.8, 13.1, 15.1, 15.4, b), a = b * TAU, side = Math.floor(b + 0.42) % 2 ? 1 : -1;
    add('h', 1, -0.017 * w * (0.5 + 0.5 * cos(a))); add('n', 0, -0.11 * w * cos(a) - 0.045 * w * cos(a * 2)); add('b', 0, -0.03 * w * cos(a));
    const sw = win(2.8, 3.2, 8.3, 8.7, b); add('h', 0, 0.020 * sw * sin((b - 2.75) * PI)); add('b', 2, 0.10 * sw * sin((b - 2.6) * PI)); add('n', 2, -0.12 * sw * sin((b - 2.5) * PI)); add('b', 1, 0.10 * sw * sin((b - 2.6) * PI));
    add('kn', 0, 0.12 * w); add('kn', 1, 0.12 * w * (side > 0 ? 1 : 0.6));
    const y = win(8.95, 9.05, 11.9, 12.1, b); add('Lf', 1, 0.004 * y * sin(b * 21)); add('b', 2, 0.012 * y * sin(b * 9));    // she is not a statue either
  },
  go(b, spb, G, w) {
    const fr = win(8.8, 9.0, 11.95, 12.3, b);                                     // what was asleep: not a breath, only the toes go on
    under(b, spb, G, w, TIPTOE, { wide: 0.040, lift: 0.105, knee: 0.62, out: 0.05, tip: -0.46 });
    gait(b % 1, G, w, { keep: 0.4, drop: 0.012, bob: 0.007, sway: 0.012, yaw: 0.05, roll: 0.03, fore: 0.05 });
    add('b', 0, -0.10 * w * (1 - fr)); add('n', 0, 0.10 * w * (1 - fr)); add('h', 1, -0.012 * fr * w); toward('kn', 0, 0.22, w); toward('kn', 1, 0.22, w);
  },
  post(b) { fingerTo(1, 0, 0.010, FT.lips, win(1.02, 1.26, 1.80, 2.02, b)); },
  gaze(b) { const u = win(10.0, 10.1, 11.7, 11.9, b); return u > 0.4 ? [b < 10.9 ? -3 : 3, 1.5, -1.6] : null; },
  face: [[1, 'shush'], [1.9, 'calm'], [2.6, 'smile'], [4, 'bliss'], [8.98, 'terror'], [12.05, 'shush'], [12.7, 'warm'], [13, 'shush'], [15.4, 'calm'], [16.2, 'grin'], [16.9, 'shush']],
  HR: [[1, 'point'], [1.9, 'cup'], [2.7, 'loose'], [8.95, 'open'], [12.4, 'relax'], [12.8, 'flat'], [15.2, 'cup'], [16.1, 'thumb'], [16.85, 'point']],
  HL: [[1, 'relax'], [1.9, 'cup'], [2.7, 'loose'], [8.95, 'open'], [12.4, 'relax'], [12.8, 'flat'], [15.2, 'cup'], [16.1, 'relax']],
};

/* ------------------------------------------------------------------ LALA 4: Discharged! */
/** The jump: when it leaves the floor, when it lands, how high the hips go (metres above standing). */
export const AIR = { up: 12.02, down: 14.0, high: 0.43 };
const pogo = (b) => { const u = b - Math.floor(b); return b >= 17 && b < 21 && u > 0.16 ? 4 * ((u - 0.16) / 0.84) * (1 - (u - 0.16) / 0.84) : 0; };
MOVES.flip = {
  beats: 24, bpm: 184,
  keys: [
    ...feet({ L: [-0.056, 0, 0.12], R: [0.056, 0, -0.14] }, [['L', 4.35, 4.85, -0.125, -0.030, 0.30, 0.04], ['R', 4.7, 5.0, 0.115, 0.030, -0.35, 0.02, 0, 0], ['R', 9.9, 10.4, 0.060, 0.000, -0.10, 0.04], ['L', 10.3, 10.8, -0.060, 0.000, 0.10, 0.04],
      ['R', 21.0, 21.45, 0.060, 0.010, -0.20, 0.03], ['L', 22.45, 23.0, 0.020, -0.075, 0.35, 0.05], ['L', 24.15, 24.5, -0.056, 0, 0.12, 0.04], ['R', 24.35, 24.7, 0.056, 0, -0.14, 0.01]]),
    // the form is stamped on a raised knee
    [1, { Lf: [-0.055, 0, 0], Lt: [0, 0.12], ku: [0, 0] }], [1.5, { Lf: [-0.050, 0.235, -0.120], Lt: [-0.25, 0.05], ku: [0.7, 0] }], [3.55, { Lf: [-0.050, 0.235, -0.120], Lt: [-0.25, 0.05], ku: [0.7, 0] }], [4.1, { Lf: [-0.055, 0, 0], Lt: [0, 0.12], ku: [0, 0] }],
    [1, { h: [0.010, -0.012, 0], r: [0, 0, 0], b: [-0.05, 0, 0], n: [0, 0, 0], L: [0.085, -0.060, -0.170], R: [0.110, 0.000, -0.150], Lq: [-0.4, 0.3, 0], Rq: [0.2, 0.2, 0], Lp: [0.8, -0.8, 0.5], Rp: [0.8, -0.6, 0.5], lk: 0, s: [0, 0], kn: [0.14, 0.14] }],
    [1.55, { h: [0.034, -0.026, 0.010], b: [-0.18, 0, -0.04], n: [-0.24, 0.10, 0], L: [0.055, -0.150, -0.230], Lq: [-0.6, 0.2, 0], R: [0.150, 0.190, -0.130], Rq: [0.4, 0.2, 0], Rp: [1, -0.4, 0.3] }],
    [2.0, { R: [-0.030, -0.110, -0.225], Rq: [0.9, 0.4, 0], b: [-0.28, 0.10, -0.03], h: [0.034, -0.036, 0.010] }, 'x'], [2.5, { R: [0.100, 0.150, -0.150], Rq: [0.4, 0.2, 0], b: [-0.18, 0, -0.04], h: [0.034, -0.026, 0.010] }],
    [3.0, { R: [-0.030, -0.110, -0.225], Rq: [0.9, 0.4, 0], b: [-0.30, 0.10, -0.03], h: [0.034, -0.038, 0.010], L: [0.055, -0.150, -0.230] }, 'x'],
    // the wristband
    [3.6, { L: [0.020, 0.010, -0.220], Lq: [0.4, 0, 0], R: [-0.045, 0.040, -0.210], Rq: [0.6, 0.3, 0], Rp: [1, -0.4, 0.1], b: [-0.05, 0, 0], n: [-0.18, 0.10, 0], h: [0.006, -0.012, 0] }],
    [4.0, { R: [0.230, 0.130, -0.110], Rq: [0.2, -0.3, 0], b: [0.08, -0.25, 0], n: [0.14, -0.20, 0], L: [0.080, -0.010, -0.200], Rp: [0.8, -0.7, 0.3] }, 'x'],
    // a crutch has six strings
    [4.6, { R: [0.075, -0.035, -0.205], Rq: [0.3, 0.3, 0], L: [0.225, 0.070, -0.140], Lq: [-1.0, 0.3, 0], Lp: [0.7, -1, 0.2], h: [0, -0.040, 0], b: [0.06, -0.10, -0.08], n: [0.10, 0.20, 0], r: [0, -0.10, 0], kn: [0.3, 0.3] }],
    [8.55, { L: [0.225, 0.070, -0.140], Lq: [-1.0, 0.3, 0], h: [0, -0.040, 0], b: [0.10, -0.10, -0.08], n: [0.10, 0.20, 0], r: [0, -0.10, 0], R: [0.075, -0.035, -0.205], Rq: [0.3, 0.3, 0] }],
    [8.95, { L: [0.180, -0.020, -0.120], R: [-0.040, -0.030, -0.190], b: [-0.08, 0.35, 0.08], h: [-0.030, -0.060, 0], n: [0, 0.10, 0] }],
    [9.4, { R: [0.255, 0.180, -0.080], Rq: [0.2, -0.4, 0], Rp: [0.6, -0.9, 0.3], L: [0.140, -0.060, -0.130], Lq: [0.1, 0, 0], b: [0.06, -0.45, -0.10], h: [0.030, -0.012, 0], n: [0.14, -0.20, 0], r: [0, -0.15, 0] }, 'x'],
    [9.9, { n: [0.16, -0.22, 0], R: [0.250, 0.150, -0.080] }], [10.5, { h: [0, -0.012, 0], r: [0, 0, 0], b: [0.05, 0, 0], n: [0.10, 0, 0], R: [0.180, 0.050, -0.110], L: [0.180, 0.050, -0.110], Rq: [0.6, 0, 0], Lq: [0.6, 0, 0], lk: 0.6 }],
    // crouch
    [11.0, { h: [0, 0.004, -0.006], b: [0.05, 0, 0], n: [0.10, 0, 0], R: [0.120, 0.260, -0.140], L: [0.120, 0.260, -0.140], Rp: [0.7, -0.8, 0.3], Lp: [0.7, -0.8, 0.3], lk: 0, kn: [0.14, 0.14] }],
    [11.62, { h: [0, -0.175, 0.030], r: [-0.34, 0, 0], b: [-0.40, 0, 0], n: [0.35, 0, 0], R: [0.135, -0.170, 0.150], L: [0.135, -0.170, 0.150], Rp: [0.6, 0.2, 1], Lp: [0.6, 0.2, 1], Rq: [0.2, 0, 0], Lq: [0.2, 0, 0] }],
    [12.02, { h: [0, 0.030, 0], r: [0.12, 0, 0], b: [0.20, 0, 0], n: [0.20, 0, 0], R: [0.100, 0.335, -0.110], L: [0.100, 0.335, -0.110], Rp: [0.6, -1, 0.2], Lp: [0.6, -1, 0.2] }],
    [12.55, { b: [-0.50, 0, 0], n: [-0.30, 0, 0], r: [0, 0, 0], R: [0.090, -0.175, -0.190], L: [0.090, -0.175, -0.190], Rq: [0.6, 0.6, 0], Lq: [0.6, 0.6, 0], Rp: [1, -0.4, 0.3], Lp: [1, -0.4, 0.3] }], [13.3, { b: [-0.50, 0, 0], n: [-0.20, 0, 0], R: [0.090, -0.175, -0.190], L: [0.090, -0.175, -0.190] }],
    [13.8, { b: [0.02, 0, 0], h: [0, 0.010, 0], n: [-0.20, 0, 0], R: [0.260, 0.080, -0.060], L: [0.260, 0.080, -0.060] }],
    [14.0, { h: [0, -0.050, 0], b: [0, 0, 0], r: [0, 0, 0], n: [0.05, 0, 0], kn: [0.45, 0.45] }], [14.22, { h: [0, -0.092, 0], b: [0.06, 0, 0], n: [0.16, 0, 0], R: [0.265, 0.225, -0.030], L: [0.265, 0.225, -0.030], Rq: [-0.6, -0.2, 0], Lq: [-0.6, -0.2, 0], Rp: [0.6, -1, 0.2], Lp: [0.6, -1, 0.2], lk: 0.6 }, 'x'],
    [14.9, { h: [0, -0.072, 0], b: [0.10, 0, 0], kn: [0.35, 0.35] }], [16.75, { h: [0, -0.072, 0], b: [0.10, 0, 0], n: [0.16, 0, 0], R: [0.265, 0.225, -0.030], L: [0.265, 0.225, -0.030], lk: 0.6, kn: [0.35, 0.35] }],
    // paper weather
    [17.0, { h: [0, -0.050, 0], b: [0, 0, 0], n: [0.30, 0, 0], R: [0.110, 0.330, -0.080], L: [0.110, 0.330, -0.080], Rq: [-0.8, 0, 0], Lq: [-0.8, 0, 0], lk: 0, kn: [0.15, 0.15] }],
    [20.8, { h: [0, -0.050, 0], R: [0.110, 0.330, -0.080], L: [0.110, 0.330, -0.080], n: [0.30, 0, 0], Rq: [-0.8, 0, 0], Lq: [-0.8, 0, 0], b: [0, 0, 0] }],
    // without looking
    [21.35, { h: [-0.010, -0.014, 0], R: [0.255, 0.120, -0.050], Rq: [0, 0, 0], Rp: [0.6, -1, 0.3], L: [0.120, 0.150, -0.110], Lq: [-0.5, 0.3, 0], Lp: [0.9, -0.8, 0.1], n: [0.06, 0.70, 0.05], b: [0.04, 0.10, 0.03] }],
    [21.75, { R: [0.255, 0.060, -0.050], h: [-0.006, -0.026, 0], L: [0.060, 0.240, -0.070], n: [0.08, 0.72, 0.06] }, 'x'], [22.3, { R: [0.255, 0.070, -0.050], h: [-0.010, -0.012, 0], L: [0.075, 0.255, -0.010], Lp: [1, -0.2, 0], n: [0.10, 0.45, 0.06] }],
    // leans on it; it does not agree
    [23.0, { h: [0.060, -0.014, 0], r: [0, 0, -0.12], b: [0.03, 0, -0.20], n: [0.06, 0.10, 0.16], R: [0.180, -0.080, -0.030], L: [0.135, -0.140, 0.020], Lp: [1, 0, 0.6], Lq: [0.6, 0.9, 0], lk: 0.8, Rp: [0.8, -0.2, 0.8] }], [23.85, { h: [0.064, -0.016, 0], b: [0.03, 0, -0.22], n: [0.06, 0.10, 0.16], lk: 0.8, r: [0, 0, -0.12], L: [0.135, -0.140, 0.020] }],
    [24.14, { h: [0.082, -0.115, 0.010], r: [-0.05, 0, -0.26], b: [-0.05, 0, -0.10], n: [0.18, 0, 0.26], L: [0.270, 0.150, -0.080], Lq: [0.6, -0.4, 0], Lp: [0.6, -1, 0.2], lk: 0, kn: [0.4, 0.4], s: [0.02, 0.02] }, 'x'],
    [24.6, { h: [0.004, -0.014, 0], r: [0, 0, 0], b: [0.06, 0, 0.02], n: [0.14, 0, 0.05], L: [0.140, -0.120, 0.020], Lq: [0.6, 0.6, 0], Lp: [1, 0, 0.6], R: [0.150, -0.110, -0.110], s: [0, 0], kn: [0.14, 0.14], lk: 0.5 }],
  ],
  pre(b) {
    live(b, 24, 0.6);
    const w = win(4.7, 5, 8.5, 8.8, b), u = b - Math.floor(b), down = u < 0.35 ? 1 - Math.pow(1 - u / 0.35, 2) : 1 - ss(0.35, 1, u);      // big strums, one a beat
    add('R', 1, -0.180 * w * down); add('R', 0, -0.045 * w * down); add('n', 0, -0.32 * w * down + 0.14 * w); add('h', 1, -0.022 * w * down); add('b', 0, -0.10 * w * down); add('L', 2, 0.02 * w * Math.floor(b % 2));
    if (b > AIR.up && b < AIR.down) {                                                           // in the air: a true parabola, knees to the chest
      const v = (b - AIR.up) / (AIR.down - AIR.up), y = mix(0.030, -0.050, v) + AIR.high * SC / C.k * 4 * v * (1 - v) * 1.0, tuck = win(12.1, 12.5, 13.35, 13.95, b);
      V[hY] = y;
      for (const [S, s] of [['L', -1], ['R', 1]]) { V[O[S + 'f']] = s * mix(mix(0.060, 0.170, ss(13.3, 14, b)), 0.055, tuck); V[O[S + 'f'] + 1] = Math.max(0, y + mix(-0.030, 0.265, tuck) * (1 - ss(13.7, 14, b))); V[O[S + 'f'] + 2] = -0.100 * tuck; V[O[S + 't']] = -0.7 * (1 - ss(13.7, 14, b)); V[O[S + 't'] + 1] = -s * mix(0.12, 0.45, ss(13.3, 14, b)); }
      V[O.ku] = V[O.ku + 1] = 1.2 * tuck;
    } else if (b >= AIR.down && b < 17) { V[O.Lf] = -0.170; V[O.Rf] = 0.170; V[O.Lt + 1] = 0.45; V[O.Rt + 1] = -0.45; for (const S of ['Lf', 'Rf']) { V[O[S] + 1] = 0; V[O[S] + 2] = 0; } V[O.Lt] = V[O.Rt] = 0; }
    else if (b >= 17 && b < 21.2) {                                                             // four jumps, feet together
      const p = pogo(b), n = ss(17.16, 17.6, b), w = win(17, 17.35, 20.8, 21.2, b), e = ss(20.25, 20.8, b), v = b - Math.floor(b), c = v < 0.16 ? sin(v / 0.16 * PI) : 0;
      V[O.Lf] = mix(mix(-0.170, -0.045, n), -0.060, e); V[O.Rf] = mix(mix(0.170, 0.045, n), 0.060, e); V[O.Lf + 1] = V[O.Rf + 1] = 0.075 * p; V[O.Lf + 2] = V[O.Rf + 2] = 0;
      V[O.Lt] = V[O.Rt] = -0.5 * Math.min(1, p * 2); V[O.Lt + 1] = mix(0.45, 0.08, n); V[O.Rt + 1] = mix(-0.45, -0.08, n);
      add('h', 1, 0.095 * p - 0.035 * c); add('R', 1, -0.10 * (1 - p) * w); add('L', 1, -0.10 * (1 - p) * w); add('b', 2, 0.10 * (Math.floor(b) % 2 ? 1 : -1) * p); add('n', 2, 0.12 * (Math.floor(b) % 2 ? 1 : -1) * p);
    }
    if (b > 10.8 && b < AIR.up) { const u2 = ss(11.7, 12.0, b); V[O.Lt] -= 0.75 * u2; V[O.Rt] -= 0.75 * u2; }
  },
  post(b) {
    if (b > 12.05 && b < 13.95) { const u = (b - 12.05) / 1.9; const w = TAU * (0.35 * u + 0.65 * u * u * (3 - 2 * u)); if (E.round) rigid(w, 0, W[A.HP], 0, W[A.HP + 2]); else rigid(0, w, 0, W[A.HP + 1] + 0.10, W[A.HP + 2]); }
    crutchAt(b, crutch);
    if (crutch.hold > 0) grip(1, crutch.gx * SC, crutch.gy * SC, crutch.gz * SC, crutch.ux, crutch.uy, crutch.uz, crutch.hold, 0.8, -0.3, 0.7);
  },
  face: [[1, 'calm'], [2, 'strain'], [3.4, 'calm'], [4.0, 'grin'], [5, 'yell'], [9, 'grin'], [11.2, 'strain'], [14.1, 'grin'], [17, 'yell'], [21, 'smug'], [22.9, 'grin'], [24.05, 'terror'], [24.55, 'smug']],
  HR: [[1, 'grip'], [3.3, 'pinch'], [4.1, 'open'], [4.7, 'pinch'], [8.8, 'grip'], [9.4, 'open'], [11.5, 'fist'], [13.9, 'open'], [17, 'fist'], [21, 'open'], [21.7, 'grip']],
  HL: [[1, 'pinch'], [3.5, 'loose'], [4.5, 'claw'], [9.2, 'open'], [11.5, 'fist'], [13.9, 'open'], [17, 'fist'], [21, 'claw'], [22.6, 'fist'], [24, 'open'], [24.5, 'fist']],
};
/** The crutch while it stands on the floor and she leans on it: foot, direction, grip point (metres). */
const crutch = {};
export function crutchAt(b, o) {
  const slip = b > 24 ? ss(23.98, 24.14, b) * (1 - ss(24.25, 24.6, b)) : 0;
  const w = ss(22.3, 22.9, b), fx = mix(0.50, 0.42, w) + 0.22 * slip, fz = -0.06, tx = mix(0.44, 0.30, w) - 0.02 * slip, ty = mix(1.25, 1.12, w) - 0.10 * slip;
  const dx = tx - fx, dy = ty - 0.02, l = Math.hypot(dx, dy);
  o.fx = fx; o.fy = 0.02; o.fz = fz; o.ux = dx / l; o.uy = dy / l; o.uz = 0; o.gx = fx + dx / l * 0.80; o.gy = 0.02 + dy / l * 0.80; o.gz = fz;
  o.hold = win(22.25, 22.7, 24.7, 24.95, b);
  return o;
}

/* ------------------------------------------------------------------ LALA 5: Second Shadow */
const bump = (x, w) => { const u = abs(x) / w; return u >= 1 ? 0 : (1 - u * u) ** 2; };
const DOWN = [0.140, -0.215, -0.050];
MOVES.shadow = {
  beats: 16, bpm: 130, shade: 'em_shade',
  keys: [
    ...feet({ L: [-0.078, 0, 0.18], R: [0.078, 0, -0.18] }, [['R', 13.0, 13.4, 0.150, -0.020, -0.45, 0.05], ['R', 13.75, 14.05, 0.078, 0, -0.18, 0.04], ['L', 14.0, 14.4, -0.150, -0.020, 0.45, 0.05], ['L', 14.75, 15.05, -0.078, 0, 0.18, 0.04]]),
    [9.55, { Lf: [-0.078, 0, 0], Lt: [0, 0.18], ku: [0, 0] }], [10.0, { Lf: [-0.090, 0.110, -0.050], Lt: [-0.25, 0.20], ku: [0.4, 0] }], [11.5, { Lf: [-0.090, 0.110, -0.050], Lt: [-0.25, 0.20], ku: [0.4, 0] }], [11.9, { Lf: [-0.078, 0, 0], Lt: [0, 0.18], ku: [0, 0] }],
    [1, { h: [0, -0.022, 0], r: [0, 0, 0], b: [0, 0, 0], n: [0.02, 0, 0], L: DOWN, R: DOWN, Lq: [0.3, 0.1, 0], Rq: [0.3, 0.1, 0], Lp: [0.8, -0.3, 1], Rp: [0.8, -0.3, 1], lk: 0, s: [0, 0], kn: [0.2, 0.2] }],
    [4.6, { L: DOWN, R: DOWN, Lq: [0.3, 0.1, 0], Rq: [0.3, 0.1, 0], Lp: [0.8, -0.3, 1], Rp: [0.8, -0.3, 1] }],
    [5.1, { L: [0.305, 0.075, -0.040], R: [0.305, 0.075, -0.040], Lq: [1.3, 0, 0], Rq: [1.3, 0, 0], Lp: [0.1, -1, 0.6], Rp: [0.1, -1, 0.6], n: [0.02, 0.55, 0] }], [6.8, { n: [0.04, 0, 0] }],
    [8.6, { L: [0.305, 0.075, -0.040], R: [0.305, 0.075, -0.040], Lq: [1.3, 0, 0], Rq: [1.3, 0, 0], n: [0.02, -0.55, 0], Lp: [0.1, -1, 0.6], Rp: [0.1, -1, 0.6] }],
    // it did not stop
    [9.02, { L: [0.165, -0.200, -0.060], R: [0.165, -0.200, -0.060], Lp: [0.8, -0.3, 1], Rp: [0.8, -0.3, 1], n: [-0.10, 0, 0], h: [0, -0.012, 0] }, 'x'],
    [9.4, { n: [-0.62, 0, 0], b: [-0.12, 0, 0], L: [0.165, -0.185, -0.060], R: [0.165, -0.185, -0.060], Lq: [0.9, -0.4, 0], Rq: [0.9, -0.4, 0] }],
    [10.0, { h: [0.040, -0.016, 0], r: [0, 0, -0.05], b: [-0.14, 0, -0.06], n: [-0.62, 0, 0.08], L: [0.215, -0.120, -0.070], R: [0.215, -0.120, -0.070] }], [11.5, { h: [0.040, -0.016, 0], r: [0, 0, -0.05], b: [-0.14, 0, -0.06], n: [-0.62, 0.02, 0.10], L: [0.215, -0.120, -0.070], R: [0.215, -0.120, -0.070] }],
    [11.75, { h: [0, -0.012, 0], r: [0, 0, 0], b: [-0.02, -0.15, 0], R: [0.120, 0.080, -0.130], Rq: [0.3, 0.2, 0], Rp: [0.9, -0.6, 0.3], n: [-0.40, 0, 0] }],
    [12.0, { h: [0, -0.034, -0.010], b: [-0.22, 0.22, 0], R: [0.050, -0.070, -0.265], Rq: [0.6, 0, 0], Rp: [0.8, -0.4, 0.5], n: [-0.42, -0.05, 0.05], L: [0.140, -0.150, 0.010], Lq: [0.6, 0.8, 0], Lp: [1, 0, 0.6] }, 'x'],
    [12.7, { b: [-0.22, 0.22, 0], R: [0.050, -0.070, -0.265], n: [-0.42, -0.05, 0.05], h: [0, -0.034, -0.010] }],
    // the dance-off
    [13.0, { h: [0.010, -0.060, 0], b: [0.02, 0, 0], n: [-0.16, 0, 0], R: [0.215, 0.085, -0.100], L: [0.080, -0.060, -0.170], Rq: [0.6, 0, 0], Lq: [0.6, 0.2, 0], Rp: [0.9, -0.6, 0.3], Lp: [0.9, -0.6, 0.3], kn: [0.3, 0.3] }],
    [13.4, { h: [0.055, -0.075, 0], b: [0, 0, -0.20], n: [-0.12, -0.25, 0.15], R: [0.300, 0.120, -0.060], L: [0.040, 0.060, -0.180] }, 'x'],
    [13.9, { h: [0, -0.030, 0], b: [0, 0, 0], n: [-0.16, 0, 0], L: [0.215, 0.085, -0.100], R: [0.080, -0.060, -0.170] }], [14.4, { h: [-0.055, -0.075, 0], b: [0, 0, 0.20], n: [-0.12, 0.25, -0.15], L: [0.300, 0.120, -0.060], R: [0.040, 0.060, -0.180] }, 'x'],
    [14.85, { h: [0, -0.030, 0], b: [0.04, 0, 0], L: [0.120, -0.050, -0.150], R: [0.120, -0.050, -0.150], n: [-0.10, 0, 0] }],
    [15.15, { L: [0.140, 0.290, -0.090], R: [0.140, 0.290, -0.090], Rq: [-0.8, 0, 0], Lq: [-0.8, 0, 0], Rp: [0.9, -0.6, 0.1], Lp: [0.9, -0.6, 0.1], h: [0, 0.004, 0], b: [0.10, 0, 0], n: [0.10, 0, 0] }, 'x'],
    [15.5, { L: [0.190, 0.040, -0.170], R: [0.190, 0.040, -0.170], h: [0, -0.050, 0], n: [-0.10, 0, 0] }], [15.75, { h: [0, -0.014, 0], b: [0.02, 0, 0] }],
    [16.15, { h: [0, -0.024, 0.040], r: [-0.30, 0, 0], b: [-0.40, 0, 0], n: [-0.18, 0, 0], R: [0.010, -0.020, -0.140], Rq: [0.4, 0.4, 0], Rp: [1, -0.4, 0], L: [0.235, -0.060, 0.060], Lq: [-0.8, 0, 0], Lp: [0.6, -0.8, 0.5], kn: [0.2, 0.2] }],
    [16.45, { h: [0, -0.024, 0.040], r: [-0.30, 0, 0], b: [-0.40, 0, 0], n: [-0.18, 0, 0], R: [0.010, -0.020, -0.140], L: [0.235, -0.060, 0.060] }],
  ],
  pre(b) {
    live(b, 16, 0.6);
    if (b < 5) {                                                  // the shoulders: one, the other
      const n = Math.floor(b), u = b - n, e = Math.min(1, u * 6) * Math.exp(-Math.max(0, u - 0.17) * 4.2) * (1 - ss(0.75, 1, u)), s = n % 2 ? 0 : 1, d = s ? -1 : 1;
      add('s', s, 0.036 * e); add('s', 1 - s, -0.016 * e); add('b', 2, d * -0.13 * e); add('h', 0, d * 0.022 * e); add('h', 1, -0.012 * e); add('n', 2, d * 0.14 * e); add(s ? 'R' : 'L', 1, 0.030 * e); add(s ? 'R' : 'L', 0, 0.02 * e); add('kn', s, 0.2 * e);
    }
    const w = win(4.9, 5.2, 8.5, 8.9, b);
    if (w > 0) {                                                  // a wave through both arms, from one hand's fingers to the other's
      const x = mix(-1.25, 1.25, (b - 5.05) / 3.5) * w;
      for (const [S, s] of [['L', -1], ['R', 1]]) {
        const h = bump(x - s * 1.0, 0.42), e = bump(x - s * 0.66, 0.42), t = bump(x - s * 0.34, 0.42);
        add(S, 1, w * (0.085 * h - 0.060 * e + 0.02 * t)); add(S, 0, -0.055 * w * e); add(S + 'q', 1, w * (0.75 * h - 0.75 * e)); V[O[S + 'p'] + 1] += 2.6 * e * w; add('s', s < 0 ? 0 : 1, 0.034 * t * w);
      }
      const c = bump(x, 0.42); add('b', 0, 0.14 * c * w); add('h', 1, 0.012 * c * w - 0.012 * w); add('h', 0, -0.020 * x * w); add('b', 2, 0.10 * x * w);
    }
  },
  face: [[1, 'smug'], [5, 'bliss'], [8.8, 'smile'], [9.3, 'brow'], [10.2, 'worry'], [12, 'stern'], [13, 'grin'], [16, 'smile'], [16.6, 'smug']],
  HR: [[1, 'loose'], [4.8, 'flat'], [8.9, 'open'], [11.8, 'point'], [12.9, 'open'], [15.9, 'flat'], [16.7, 'loose']],
  HL: [[1, 'loose'], [4.8, 'flat'], [8.9, 'open'], [11.8, 'fist'], [12.9, 'open'], [15.9, 'open'], [16.7, 'loose']],
};
/** Which moment of the dance the shadow is in at beat b, and whether it does it the other way round. */
export function shadeAt(b, o) {
  o.mirror = false; o.bow = 0; o.b = b;
  if (b < 5) o.b = b - 0.25;
  else if (b < 9.2) { o.mirror = true; }                              // waves back from the other side
  else if (b < 10.3) { o.b = b < 9.9 ? Math.min(8.6, b - 0.9) : mix(8.6, 9.6, (b - 9.9) / 0.4); o.mirror = true; }     // stops a beat late
  else if (b < 11.9) { o.b = b - 0.25; o.mirror = true; }             // lifts the other foot
  else if (b < 13) { o.b = b - 0.15; }                                // points back
  else if (b < 16) { o.b = Math.max(12.85, b - 0.5); o.mirror = b > 13.5 && false; }
  else { o.b = b - 0.12; o.bow = ss(15.95, 16.3, b) * (1 - ss(16.55, 16.95, b)); }
  if (o.b < 1) o.b += 16;
  return o;
}
const shade = {}, swap = [];
function mirrorV() {
  const sw = (a, b, n) => { for (let i = 0; i < n; i++) { const x = V[O[a] + i]; V[O[a] + i] = V[O[b] + i]; V[O[b] + i] = x; } };
  for (const n of ['', 'q', 'p', 'f', 't']) sw('L' + n, 'R' + n, 3);
  for (const n of ['s', 'kn', 'ku']) { const x = V[O[n]]; V[O[n]] = V[O[n] + 1]; V[O[n] + 1] = x; }
  for (const i of [O.h, O.r + 1, O.r + 2, O.b + 1, O.b + 2, O.n + 1, O.n + 2, O.g, O.g + 1, O.Lf, O.Rf, O.Lt + 1, O.Rt + 1]) V[i] = -V[i];
}

/* ==================================================================================================== five for everybody (CONTRACT9 4) */

const U9 = 1.72, M9 = 1 / U9;                                    // built on Casey: metres → body units
const DOWNA = { L: [0.135, -0.215, -0.030], R: [0.135, -0.215, -0.030], Lq: [0.2, 0.1, 0], Rq: [0.2, 0.1, 0], Lp: [0.6, -0.3, 1], Rp: [0.6, -0.3, 1] };
const FOLD = { L: [0.004, 0.034, -0.168], R: [0.004, 0.066, -0.186], Lq: [0.1, -0.12, 0], Rq: [0.1, -0.12, 0], Lp: [1, 0.05, 0.1], Rp: [1, 0.15, 0.1] };
const WIDEA = { L: [0.375, 0.095, -0.030], R: [0.375, 0.095, -0.030], Lq: [0.5, -0.1, 0], Rq: [0.5, -0.1, 0], Lp: [0.8, -0.6, 0.3], Rp: [0.8, -0.6, 0.3] };
/** A place beside the middle, seen by somebody who has turned by `a`. */
const turned = (a, x, z, yaw) => [x * cos(a) + z * sin(a), -x * sin(a) + z * cos(a), a + yaw];
/** One foot: a key at a beat. pitch + = toes up. */
const ft = (S, b, x, up, z, pitch, yaw, flag) => [b, { [S + 'f']: [x, up, z], [S + 't']: [pitch, yaw] }, flag];
/** Joints of a leg, stage metres of the dancer: where the knee is with the pose so far, and which way the shin goes from it. */
const KN = { p: [0, 0, 0], d: [0, 0, 0] };
function kneeAt(side) {
  P.qRot(W, A.HQ, side * C.hipX, 0, 0, v0); const h = [W[A.HP] + v0[0], W[A.HP + 1] + v0[1], W[A.HP + 2] + v0[2]], f = side < 0 ? A.FLP : A.FRP, q = side < 0 ? A.FLK : A.FRK;
  let dx = W[f] - h[0], dy = W[f + 1] - h[1], dz = W[f + 2] - h[2]; const l = Math.min(Math.hypot(dx, dy, dz) || 1, (C.thigh + C.shin) * 0.999); dx /= l; dy /= l; dz /= l;
  const a = (C.thigh * C.thigh - C.shin * C.shin + l * l) / (2 * l), r = Math.sqrt(Math.max(0, C.thigh * C.thigh - a * a)), d = W[q] * dx + W[q + 1] * dy + W[q + 2] * dz;
  let px = W[q] - dx * d, py = W[q + 1] - dy * d, pz = W[q + 2] - dz * d; const m = Math.hypot(px, py, pz) || 1;
  KN.p[0] = h[0] + dx * a + px / m * r; KN.p[1] = h[1] + dy * a + py / m * r; KN.p[2] = h[2] + dz * a + pz / m * r;
  const sx = W[f] - KN.p[0], sy = W[f + 1] - KN.p[1], sz = W[f + 2] - KN.p[2], s = Math.hypot(sx, sy, sz) || 1; KN.d[0] = sx / s; KN.d[1] = sy / s; KN.d[2] = sz / s;
  return KN;
}
const hit = (b, at, up = 0.10, down = 0.45) => (b < at - up || b > at + down ? 0 : b < at ? (b - at + up) / up : (1 - (b - at) / down) ** 2);

/* ------------------------------------------------------------------ 11: Ward Round-Up */
/** The mop she rides: a point on it and its direction, from the hips (metres of whatever the hips are in). rear = up on its hind leg. */
export function mopAt(b, hx, hy, hz, yaw, k, o) {
  const rear = win(20.75, 21.05, 22.45, 22.95, b), pull = win(13.6, 14, 16.4, 17, b), n = Math.floor(b + 0.35), u = b - n, ride = b < 12.6 || b > 24.6 ? 1 : 0;
  let a = 0.74 + 0.36 * rear - 0.26 * pull + ride * 0.07 * sin((u + 0.35) * TAU + 0.6);
  if (GO) { const w = ss(0, 1, GO.w), g = 0.50 + 0.30 * rear - 0.12 * pull + 0.10 * cos((u - 0.42) * TAU), up = Math.acos(c01((GO.free - 0.14) / 0.86)); a = mix(a, Math.max(g, up), w); yaw += w * (0.24 * sin((b - 1) * PI / 2) + Math.max(-0.22, Math.min(0.22, GO.turn * 0.10))); }      // (under way it stretches its neck, looks left and right of its rider, and into a curve first; in front of a wall it throws its head up)
  const c = cos(a);
  o.x = hx; o.y = hy - 0.066 * k; o.z = hz; o.ux = -sin(yaw) * c; o.uy = sin(a); o.uz = -cos(yaw) * c;      // u: from the rear end to the mane
  return o;
}
/** A smaller horse where there is little room; on the way it is always the whole one. */
export const mopLen = () => mix(E.mop || 1, 1, GO ? ss(0, 1, GO.w) : 0);
const mop = {};
/* The gallop: one foot leads and comes down on the beat, the other closes up behind it just before the next (da-DUM), a little flight between the two.
   After eight beats the other foot leads: the beat before, the one behind does not close up but swings right through. */
const GALLOP = treads(24, (() => { const l = []; for (let n = 1; n <= 24; n++) { const S = n > 8 && n < 17 ? 'R' : 'L', o = S === 'L' ? 'R' : 'L'; l.push([S, n, 0.38, -0.050, 1]); if (n !== 8 && n !== 16) l.push([o, n + 0.61, 0.36, 0.070, 0.55]); } return l; })());
const RL = 0.085, REAR = { L: [0.300, 0.060, -0.030], R: [0.150, 0.345, 0.010] };
const canter = (b) => (b < 8.7 ? 1 : b < 12.64 ? 1 - 0.40 * ss(8.7, 9.2, b) : b < 24.64 ? 0 : 1);
MOVES.roundup = {
  beats: 24, bpm: 136, unit: U9, manner: true,
  keys: [
    ...feet({ L: [-RL, 0, 0.20], R: [RL, 0, -0.20] }, [
      ['R', 4.68, 5.55, ...turned(0.61, RL, 0, -0.20), 0, 0, 0], ['L', 5.68, 6.55, ...turned(0.61, -RL, 0, 0.20), 0, 0, 0], ['R', 6.68, 7.55, ...turned(-0.61, RL, 0, -0.20), 0, 0, 0], ['L', 7.68, 8.55, ...turned(-0.61, -RL, 0, 0.20), 0, 0, 0],
      ['R', 8.68, 9.55, RL, 0, -0.20, 0, 0, 0], ['L', 9.68, 10.55, -RL, 0, 0.20, 0, 0, 0],
      ['R', 12.66, 13.02, 0.105, -0.215, -0.10, 0.07, 0, 0.8], ['L', 13.45, 13.9, -0.100, 0.075, 0.30, 0.04], ['R', 16.75, 17.25, RL, 0, -0.20, 0.05], ['L', 17.2, 17.65, -RL, 0, 0.20, 0.05]]),
    [1, { g: [0, 0, 0, 0], h: [0, -0.030, 0.010], r: [0.06, 0, 0], b: [0.10, 0, 0], n: [0.10, 0, 0], L: [0.060, -0.110, -0.200], R: [0.060, -0.130, -0.170], Lq: [0.6, 0, 0], Rq: [0.6, 0, 0], Lp: [1, -0.1, 0.3], Rp: [1, -0.1, 0.3], lk: 0, s: [0, 0], kn: [0.40, 0.40] }],
    // left, right, and front again
    [4.55, { g: [0, 0, 0, 0], n: [0.10, 0, 0], b: [0.10, 0, 0] }], [4.85, { n: [0.08, 0.35, 0.05] }], [5.15, { g: [0.61, 0, 0, 0], b: [0.12, 0.05, -0.06] }], [5.6, { n: [0.10, -0.10, 0] }],
    [6.55, { g: [0.61, 0, 0, 0], n: [0.10, -0.10, 0], b: [0.12, 0, 0] }], [6.85, { n: [0.08, -0.45, -0.05] }], [7.15, { g: [-0.61, 0, 0, 0], b: [0.12, -0.05, 0.06] }], [7.6, { n: [0.10, 0.10, 0] }], [8.55, { g: [-0.61, 0, 0, 0], n: [0.10, 0.10, 0], b: [0.12, 0, 0] }], [9.15, { g: [0, 0, 0, 0] }],
    // the loop of drip tube
    [8.4, { R: [0.060, -0.130, -0.170], Rq: [0.6, 0, 0], Rp: [1, -0.1, 0.3] }], [9.1, { R: [0.135, 0.330, -0.030], Rq: [-0.2, 0.1, 0], Rp: [0.8, -0.5, 0.2], b: [0.10, 0, -0.05], n: [0.26, 0.05, 0.05], h: [0, -0.030, 0.010] }],
    [12.2, { R: [0.135, 0.330, -0.030], n: [0.22, 0.05, 0.05], b: [0.10, 0, -0.05], h: [0, -0.030, 0.010], r: [0.06, 0, 0], Rp: [0.8, -0.5, 0.2], Rq: [-0.2, 0.1, 0], kn: [0.40, 0.40] }],
    [12.65, { R: [0.170, 0.260, 0.100], b: [0.22, -0.35, -0.06], n: [0.06, 0.25, 0], h: [0, -0.045, 0.035], Rq: [-0.4, 0.5, 0] }],
    [13.0, { R: [0.055, 0.110, -0.285], Rq: [0.2, -0.3, 0], Rp: [0.8, -0.8, 0.2], b: [-0.26, 0.25, 0.04], n: [0.10, -0.15, 0], h: [0.010, -0.075, -0.075], r: [-0.22, 0.05, 0], L: [0.170, -0.060, -0.080], kn: [0.25, 0.25] }, 'x'],
    // got one. Lean back, and heave
    [13.4, { h: [0.010, -0.072, -0.070], b: [-0.24, 0.20, 0.04], n: [0.05, -0.10, 0] }],
    [13.95, { h: [0, -0.085, 0.035], r: [0.10, -0.10, 0], b: [0.14, -0.05, 0], n: [-0.16, -0.08, 0], R: [0.010, -0.020, -0.200], L: [0.000, -0.030, -0.262], Rq: [0.8, 0.1, 0], Lq: [0.8, 0.1, 0], Rp: [1, -0.5, 0.4], Lp: [1, -0.5, 0.3] }, 'x'],
    [14.55, { h: [0, -0.072, 0.015], b: [0.04, 0, 0], r: [0.02, -0.10, 0], R: [0.000, 0.000, -0.288], L: [0.010, -0.030, -0.235], Rt: [0, -0.10] }],
    [15.0, { h: [0, -0.125, 0.100], r: [0.20, -0.10, 0], b: [0.22, -0.05, 0], n: [-0.24, -0.05, 0.05], R: [0.030, -0.040, -0.165], L: [0.000, -0.020, -0.280], Rt: [0.24, -0.10] }, 'x'],
    [15.5, { h: [0, -0.095, 0.045], r: [0.08, 0, 0], b: [0.08, 0.05, 0], L: [0.000, 0.000, -0.292], R: [0.010, -0.035, -0.235], Rt: [0.06, -0.10] }],
    [16.0, { h: [0, -0.150, 0.140], r: [0.28, 0, 0], b: [0.28, 0.05, 0], n: [-0.30, 0.05, -0.05], L: [0.040, -0.040, -0.155], R: [0.000, -0.020, -0.280], Rt: [0.36, -0.10], s: [0.02, 0.02] }, 'x'], [16.5, { h: [0, -0.140, 0.125], r: [0.26, 0, 0], b: [0.26, 0, 0], Rt: [0.30, -0.10] }],
    [16.75, { Rt: [0, -0.10] }],
    // up it goes
    [17.2, { h: [0, -0.012, 0.010], r: [0, 0, 0], b: [0.10, 0, 0], n: [0.42, 0, 0], L: [0.200, -0.050, -0.150], R: [0.200, -0.030, -0.160], Lq: [-0.7, 0, 0], Rq: [-0.7, 0, 0], Lp: [0.7, -0.8, 0.4], Rp: [0.7, -0.8, 0.4], s: [0, 0], kn: [0.35, 0.35] }],
    [17.75, { h: [0, 0.000, 0], n: [0.46, 0, 0], b: [0.12, 0, 0], L: [0.215, 0.000, -0.150], R: [0.215, 0.010, -0.160] }],
    [18.0, { h: [0, -0.070, 0], b: [-0.06, 0, 0], n: [-0.08, 0, 0], L: [0.330, 0.010, -0.040], R: [0.330, 0.010, -0.040], Lq: [0.9, -0.7, 0], Rq: [0.9, -0.7, 0], s: [0.030, 0.030], kn: [0.5, 0.5] }, 'x'],
    [19.45, { h: [0, -0.066, 0], b: [-0.05, 0, 0], n: [-0.04, 0, 0], L: [0.330, 0.010, -0.040], R: [0.330, 0.010, -0.040], Lq: [0.9, -0.7, 0], Rq: [0.9, -0.7, 0], s: [0.030, 0.030], kn: [0.5, 0.5] }],
    // howdy
    [19.75, { h: [0, -0.030, 0], b: [-0.08, 0, 0], n: [-0.34, -0.05, 0], R: [0.170, 0.200, -0.140], Rq: [0.3, 0.3, 0], Rp: [1, -0.3, 0.1], L: [0.120, -0.110, -0.170], Lq: [0.6, 0, 0], Lp: [1, -0.1, 0.3], s: [0, 0] }],
    [20.0, { h: [-0.052, -0.022, 0], r: [0, 0.10, -0.12], b: [0.06, 0, 0.16], n: [-0.06, 0.05, -0.14], R: [0.130, 0.255, -0.120], kn: [0.35, 0.35], lk: 0.6 }, 'x'], [20.5, { h: [-0.052, -0.022, 0], r: [0, 0.10, -0.12], b: [0.06, 0, 0.16], n: [0.02, 0.05, -0.14], lk: 0.6, R: [0.130, 0.255, -0.120], Rq: [0.3, 0.3, 0], Rp: [1, -0.3, 0.1] }],
    ft('R', 20.55, RL, 0, 0, 0, -0.20), [20.75, { h: [-0.030, -0.080, -0.010], r: [-0.05, 0, 0], b: [-0.12, 0, 0], n: [-0.05, 0, 0], lk: 0, ku: [0, 0], R: [0.180, 0.100, -0.160] }],
    ft('R', 21.05, 0.085, 0.300, -0.190, -0.55, -0.15, 'x'), [21.05, { h: [-0.045, 0.004, -0.055], r: [0.24, 0, 0.04], b: [0.16, 0, -0.04], n: [0.12, 0, 0], ...{ R: REAR.R }, Rq: [-0.4, 0, 0], Rp: [0.9, -0.5, 0.2], ku: [0, 0.9], kn: [0.2, 0.35] }, 'x'],
    ft('R', 22.5, 0.085, 0.300, -0.190, -0.55, -0.15), [22.5, { h: [-0.045, 0.004, -0.055], r: [0.27, 0, 0.04], b: [0.18, 0, -0.04], n: [0.14, 0, 0], R: REAR.R, Rq: [-0.4, 0, 0], Rp: [0.9, -0.5, 0.2], ku: [0, 0.9], kn: [0.2, 0.35] }],
    ft('R', 22.98, RL, 0, 0, 0, -0.20, 'x'), [22.98, { h: [0, -0.105, 0], r: [-0.06, 0, 0], b: [-0.14, 0, 0], n: [-0.06, 0, 0], R: [0.060, -0.130, -0.170], Rq: [0.6, 0, 0], Rp: [1, -0.1, 0.3], L: [0.060, -0.110, -0.200], ku: [0, 0], kn: [0.55, 0.55] }, 'x'],
    [23.45, { h: [0, -0.060, 0], n: [0.02, 0.05, 0], b: [-0.05, 0, 0] }], [23.75, { n: [0.10, 0.45, 0], b: [0.02, 0.10, 0] }], [24.2, { n: [-0.16, 0.10, 0], h: [0, -0.040, 0.005], b: [0.05, 0, 0] }],
  ],
  pre(b, spb, bounce) {
    live(b, 24, 0.6);
    const n = Math.floor(b + 0.35), u = b - n, a = canter(b) * (b > 12.64 && b < 24.64 ? 0 : 1);
    if (a) {
      const S = ((n % 2) + 2) % 2 ? 'R' : 'L', s = S === 'R' ? 1 : -1, l = a * ss(-0.35, -0.04, u) * (1 - ss(0.14, 0.60, u)), yaw = V[O.g];
      V[O[S + 'f'] + 1] += 0.265 * l; V[O[S + 'f']] += (-sin(yaw) * 0.165 + s * 0.030 * cos(yaw)) * l; V[O[S + 'f'] + 2] += (-cos(yaw) * 0.165 - s * 0.030 * sin(yaw)) * l;
      V[O[S + 't']] += -0.45 * l; V[O.ku + (s > 0 ? 1 : 0)] += 0.7 * l;
      const d = win(-0.16, 0.02, 0.06, 0.42, u) * 0.026 + win(0.44, 0.60, 0.66, 0.90, u < -0.10 ? u + 1 : u) * 0.013;           // da-dum
      add('h', 1, -d * a * bounce); add('b', 0, 1.6 * d * a); add('n', 0, -2.2 * d * a); add('h', 0, -s * 0.020 * l); add('r', 2, s * 0.10 * l); add('b', 2, -s * 0.07 * l);
    }
    if (b > 8.9 && b < 12.8) { const w = win(8.9, 9.3, 12.2, 12.5, b), q = (b - 9) * TAU; add('R', 0, 0.040 * w * cos(q)); add('R', 2, -0.045 * w * sin(q)); }
    if (b > 21 && b < 22.7) { const w = win(21, 21.2, 22.3, 22.7, b); add('R', 0, 0.045 * w * sin((b - 21) * TAU)); add('Rq', 2, 0.30 * w * sin((b - 21) * TAU)); add('Rf', 1, 0.010 * w * sin((b - 21) * TAU * 1.5)); }
  },
  steps: (was, b) => GALLOP.heard(was, b),
  go(b, spb, G, w) {
    under(b, spb, G, w, GALLOP, { wide: 0.072, lift: 0.150, knee: 0.75, out: 0.08 });
    const u = b - Math.floor(b), M = MANNER[WHO] || MANNER.casey, k = 0.4 + 0.6 * c01(G.v / 2), fly = swell(u, 0.50, 0.34), rock = cos((u - 0.04) * TAU), lead = b > 8.5 && b < 16.5 ? 1 : -1;
    const to = (n, i, x) => { const c = O[n] + i; V[c] = mix(V[c], x, w); };
    to('g', 0, 0); to('g', 1, 0); to('g', 2, 0); to('g', 3, 0);
    to('h', 0, lead * 0.010); to('h', 1, -0.062 + (0.074 * fly + 0.016 * swell(u, 0.96, 0.14)) * k * M.bounce); to('h', 2, 0);
    to('r', 0, -0.06 - 0.075 * rock * k); to('r', 1, -lead * 0.10); to('r', 2, 0);
    to('b', 0, V[O.b] * 0.55 - 0.05 + 0.055 * rock * k); to('b', 1, V[O.b + 1] * 0.6 + lead * 0.08); to('b', 2, V[O.b + 2] * 0.5);
    add('n', 0, (0.05 + 0.04 * rock * k) * w); add('n', 1, Math.max(-0.35, Math.min(0.35, G.turn * 0.12)) * w); V[O.lk] *= 1 - 0.8 * w; to('kn', 0, 0.36); to('kn', 1, 0.36);
  },
  post(b) {
    mopAt(b, W[A.HP], W[A.HP + 1], W[A.HP + 2], V[O.g] + V[O.r + 1], C.k, mop);
    const n = Math.floor(b + 0.35), f = 0.55 * hit(b, n, 0.35, 0.6) * (b < 12.6 || b > 24.6 ? 1 : 0), ml = mopLen(), on = (side, d, w) => grip(side, mop.x + mop.ux * d * SC * ml, mop.y + mop.uy * d * SC * ml, mop.z + mop.uz * d * SC * ml, mop.ux, mop.uy, mop.uz, w, 1, -0.45 + f, 0.25);
    on(-1, 0.405, b < 13.5 ? 1 - ss(12.9, 13.35, b) : win(19.5, 19.9, 26, 27, b)); on(1, 0.305, b < 12 ? 1 - ss(8.45, 8.9, b) : ss(22.6, 22.98, b));
    if (b > 13.6 && b < 17.2) {                                                                              // hand over hand
      const w = win(13.6, 13.95, 16.6, 16.95, b); ropeAt(b, rope); for (const [side, S] of [[-1, 'L'], [1, 'R']]) {
        const c = fromChest(side * V[O[S]], V[O[S] + 1], V[O[S] + 2]), t = Math.max(0, (rope.z * SC - c[2]) / (rope.z * SC - rope.hz * SC)); const u = c01(1 - t), x = mix(rope.hx, rope.x, u), y = mix(rope.hy, rope.y, u), z = mix(rope.hz, rope.z, u), dx = rope.x - rope.hx, dy = rope.y - rope.hy, dz = rope.z - rope.hz, l = Math.hypot(dx, dy, dz);
        grip(side, x * SC, y * SC, z * SC, dx / l, dy / l, dz / l, w, 1, -0.6, 0.3);
      }
    }
    fingerTo(1, 0.085, FT.crown[0] - 0.030, -0.165, win(19.72, 19.98, 20.45, 20.7, b));
  },
  gaze: (b) => (b > 17 && b < 17.9 ? [0.1, 2.6, -0.3] : b > 18.6 && b < 19.6 ? [0, 2.6, -0.5] : b > 13 && b < 16.6 ? [0.2, 0, -0.9] : null),
  face: [[1, 'grin'], [9, 'ooh'], [12.6, 'strain'], [13.1, 'grin'], [13.9, 'strain'], [17, 'ooh'], [18, 'terror'], [18.6, 'worry'], [19.8, 'brow'], [20.1, 'grin'], [21, 'yell'], [23, 'strain'], [23.6, 'ooh'], [24.2, 'smile']],
  HR: [[1, 'grip'], [13, 'open'], [13.6, 'grip'], [17, 'open'], [19.6, 'two'], [20.6, 'open'], [21.1, 'loose'], [22.7, 'grip']],
  HL: [[1, 'grip'], [13, 'open'], [13.6, 'grip'], [17, 'open'], [19.6, 'grip']],
};
/** The tube from her hands (h) to the pan on the floor, metres: 13.4 to 17. */
const rope = {};
/** How far away the pan is, as a share of the full way: nearer in a small room, and when a wall comes nearer on the way. */
export const panNear = () => { const n = E.r < 1 ? Math.max(0.5, E.k) : 1; return GO ? mix(n, Math.max(0.42, Math.min(1, (GO.free - 0.16) / 0.95)), ss(0, 1, GO.w)) : n; };
export function ropeAt(b, o) {
  const p1 = ss(14.6, 15.0, b), p2 = ss(15.6, 16.0, b), near = panNear();
  o.x = 0.20; o.y = 0.10; o.z = -(0.855 - 0.09 * p1 - 0.11 * p2) * near; o.hx = 0.07 + 0.03 * p1; o.hy = 1.16 - 0.10 * p1 - 0.05 * p2; o.hz = 0.10 + 0.06 * p1 + 0.07 * p2;
  return o;
}

/* ------------------------------------------------------------------ 12: Knee-Jerk Reaction */
const KR = [0.060, 0.235, -0.205], KL = [-0.060, 0.235, -0.205], HX = 0.045;
const heelOut = (S, b0, b1) => { const s = S === 'R' ? 1 : -1; return [ft(S, b0 - 0.42, s * HX, 0, 0, 0, -s * 0.12), ft(S, b0 - 0.20, s * 0.13, 0.035, -0.03, 0.10, -s * 0.30), ft(S, b0, s * 0.205, 0, -0.075, 0.48, -s * 0.45, 'x'), ft(S, b1 - 0.45, s * 0.205, 0, -0.075, 0.48, -s * 0.45), ft(S, b1 - 0.22, s * 0.12, 0.035, -0.03, 0.10, -s * 0.28), ft(S, b1, s * HX, 0, 0, 0, -s * 0.12)]; };
const kicks = (b, S) => { let k = 0; for (let n = S === 'R' ? 11 : 12; n < 17; n += 2) k = Math.max(k, ss(-0.36, -0.03, b - n) * (1 - ss(0.20, 0.55, b - n))); return k; };
MOVES.reflex = {
  beats: 24, bpm: 144, unit: U9, manner: true,
  keys: [
    ...heelOut('R', 1, 1.75).slice(2), ...heelOut('R', 25, 26).slice(0, 3).map(([b, o, f]) => [b, o, f]), ...heelOut('L', 2, 2.55).slice(0, 5),
    [1, { h: [-0.018, -0.016, 0], r: [0, 0, 0], b: [0.04, 0, 0.05], n: [0.08, 0, 0.03], ...FOLD, lk: 0, s: [0, 0], kn: [0.2, 0.2], ku: [0, 0] }], [1.6, { h: [0, 0.000, 0], b: [0.04, 0, 0], n: [0.08, 0, 0] }], [2, { h: [0.018, -0.016, 0], b: [0.04, 0, -0.05], n: [0.08, 0, -0.03], R: FOLD.R, L: FOLD.L, Rq: FOLD.Rq, Rp: FOLD.Rp, Lq: FOLD.Lq, Lp: FOLD.Lp }],
    // the doctor is in: a hammer from behind the back
    [2.45, { R: [0.130, -0.190, 0.120], Rq: [0.6, 0.3, 0], Rp: [1, 0.1, 0.8], L: [0.170, -0.150, -0.040], Lq: [0.3, 0.2, 0], Lp: [0.8, -0.3, 0.8] }],
    ft('L', 2.55, -0.10, 0.045, -0.03, 0, 0.2), ft('L', 2.95, ...KL.slice(0, 1), KL[1], KL[2], -0.15, 0.05), ft('L', 4.72, KL[0], KL[1], KL[2], -0.15, 0.05),
    [3.1, { h: [0.036, -0.006, 0.012], r: [0, 0, 0], b: [-0.06, 0.05, -0.04], n: [-0.30, 0.18, 0], R: [0.150, 0.080, -0.160], Rq: [0.2, 0, 0], Rp: [0.9, -0.7, 0.2], ku: [0.8, 0], L: [0.200, -0.130, -0.010] }],
    [3.6, { R: [0.140, 0.130, -0.150], b: [-0.14, 0.05, -0.04], n: [-0.36, 0.18, 0] }], [4, { h: [0.036, -0.012, 0.030], b: [-0.34, 0.12, -0.02], n: [-0.30, 0.10, 0], R: [-0.020, -0.120, -0.220] }, 'x'],
    [4.4, { R: [0.110, 0.010, -0.180], b: [-0.18, 0.05, 0], n: [-0.34, 0.10, 0], h: [0.036, -0.010, 0.018] }], [4.72, { R: [0.140, -0.020, -0.150], L: [0.200, -0.130, -0.010], Lq: [0.3, 0.2, 0], Lp: [0.8, -0.3, 0.8], h: [0.036, -0.010, 0.018], b: [-0.14, 0, 0], n: [-0.30, 0.10, 0], ku: [0.8, 0] }],
    ft('L', 5, -0.055, 0.405, -0.425, 0.10, 0.05, 'x'), [5, { h: [0.034, -0.030, 0.045], r: [0.14, 0, 0], b: [0.18, 0, 0], n: [-0.30, 0.05, 0], R: [0.320, 0.060, 0.010], Rq: [0.8, -0.3, 0], Rp: [0.7, -0.7, 0.4], L: [0.320, 0.100, 0.020], Lq: [0.9, -0.4, 0], Lp: [0.7, -0.7, 0.4], s: [0.02, 0.02], ku: [0.3, 0] }, 'x'],
    ft('L', 5.55, -0.055, 0.405, -0.425, 0.10, 0.05), [5.55, { h: [0.034, -0.030, 0.045], r: [0.14, 0, 0], b: [0.18, 0, 0], n: [-0.30, 0.05, 0], R: [0.320, 0.060, 0.010], L: [0.320, 0.100, 0.020], s: [0.02, 0.02] }],
    ft('L', 5.95, -HX, 0, 0, 0, 0.12), [5.95, { h: [0, -0.014, 0], r: [0, 0, 0], b: [0, 0, 0], n: [0.02, 0, 0.10], R: [0.210, -0.050, -0.130], Rq: [-0.4, 0, 0], Rp: [0.6, -0.8, 0.4], L: [0.210, -0.050, -0.130], Lq: [-1.0, -0.2, 0], Lp: [0.6, -0.8, 0.4], s: [0.045, 0.045], lk: 1, ku: [0, 0] }, 'x'], [6.3, { s: [0.045, 0.045], lk: 1, n: [0.02, 0, 0.10], h: [0, -0.014, 0], L: [0.210, -0.050, -0.130] }],
    // the other one is worse
    ft('R', 6.2, HX, 0, 0, 0, -0.12), ft('R', 6.65, KR[0], KR[1], KR[2], -0.15, -0.05), ft('R', 7.70, KR[0], KR[1], KR[2], -0.15, -0.05),
    [6.68, { h: [-0.036, -0.006, 0.012], b: [-0.12, 0, 0.04], n: [-0.32, -0.12, 0], s: [0, 0], lk: 0, ku: [0, 0.8], R: [0.200, 0.120, -0.130], Rq: [0.2, 0, 0], Rp: [0.9, -0.7, 0.2], L: [0.180, -0.120, -0.030], Lq: [0.3, 0.2, 0], Lp: [0.8, -0.3, 0.8] }],
    [7.0, { h: [-0.036, -0.012, 0.030], b: [-0.32, -0.08, 0.02], n: [-0.30, -0.10, 0], R: [0.110, -0.100, -0.200] }, 'x'], [7.5, { R: [0.200, 0.040, -0.140], b: [-0.12, 0, 0], h: [-0.036, -0.055, 0.020], n: [-0.24, -0.08, 0], ku: [0, 0.8] }], [7.7, { h: [-0.036, -0.055, 0.020], L: [0.180, -0.120, -0.030] }],
    ft('R', 7.98, 0.055, 0.500, -0.405, 0.15, -0.05, 'x'), ft('L', 7.72, -HX, 0, 0, 0, 0.12), ft('L', 7.95, -HX, 0.045, 0, -0.45, 0.12), ft('L', 8.22, -HX, 0, 0.0, 0, 0.12),
    [7.98, { h: [-0.034, 0.038, 0.030], r: [0.22, 0, 0], b: [0.22, 0, 0], n: [-0.24, 0, 0], R: [0.330, 0.150, 0.000], Rq: [0.8, -0.3, 0], Rp: [0.7, -0.7, 0.4], L: [0.330, 0.170, 0.010], Lq: [0.9, -0.4, 0], Lp: [0.7, -0.7, 0.4], s: [0.03, 0.03], ku: [0, 0.3] }, 'x'],
    ft('R', 8.42, 0.055, 0.490, -0.405, 0.15, -0.05), [8.42, { h: [-0.034, -0.030, 0.040], r: [0.20, 0, 0], b: [0.20, 0, 0], n: [-0.20, 0, 0], R: [0.330, 0.110, 0.000], L: [0.330, 0.140, 0.010], s: [0.02, 0.02] }],
    // away with it
    ft('R', 8.78, HX, 0, 0, 0, -0.12), [8.78, { h: [0, -0.060, 0], r: [-0.05, 0, 0], b: [-0.12, 0, 0], n: [0.10, 0, 0], R: [0.130, -0.140, -0.170], Rq: [0.2, 0.2, 0], Rp: [0.8, -0.5, 0.5], L: [0.190, -0.130, 0.020], Lq: [0.3, 0, 0], Lp: [0.7, -0.4, 0.8], s: [0, 0], ku: [0, 0] }],
    [9.05, { h: [0, 0.012, 0], r: [0, 0, 0], b: [0.10, 0, 0], n: [0.42, 0, 0], R: [0.090, 0.385, -0.060], Rq: [-0.2, -0.2, 0], Rp: [0.8, -0.6, 0.2] }, 'x'], [9.55, { h: [0, 0.006, 0], b: [0.08, 0, 0], n: [0.44, 0, 0], R: [0.130, 0.280, -0.120], L: [0.150, -0.080, -0.110] }],
    // down, and there he sits
    ft('L', 9.62, -HX, 0, 0, 0, 0.12), ft('R', 9.62, HX, 0, 0, 0, -0.12), ft('L', 9.80, -HX, 0.055, 0.02, -0.35, 0.2), ft('R', 9.80, HX, 0.055, 0.02, -0.35, -0.2), ft('L', 9.99, -HX, 0, 0.030, -0.80, 0.28, 'x'), ft('R', 9.99, HX, 0, 0.030, -0.80, -0.28, 'x'), ft('L', 16.55, -HX, 0, 0.030, -0.80, 0.28), ft('R', 16.55, HX, 0, 0.030, -0.80, -0.28),
    [10, { h: [0, -0.245, 0.030], r: [-0.10, 0, 0], b: [0.02, 0, 0], n: [0.12, 0, 0], ...FOLD, kn: [0.45, 0.45], s: [0, 0] }, 'x'], [16.5, { h: [0, -0.235, 0.030], r: [-0.10, 0, 0], b: [0.02, 0, 0], n: [0.12, 0, 0], ...FOLD, kn: [0.45, 0.45] }],
    // half way up, heels and toes
    ft('L', 16.75, -HX, 0.045, 0.012, -0.60, 0.24), ft('R', 16.75, HX, 0.045, 0.012, -0.60, -0.24), ft('L', 16.95, -HX, 0, 0.0, -0.25, 0.20), ft('R', 16.95, HX, 0, 0.0, -0.25, -0.20), ft('L', 20.62, -HX, 0, 0.0, -0.25, 0.20), ft('R', 20.62, HX, 0, 0.0, -0.25, -0.20),
    [17, { h: [0, -0.080, 0], r: [-0.05, 0, 0], b: [0.05, 0, 0], n: [0.08, 0, 0], ...WIDEA, g: [0.35, 0, 0, 0], kn: [0.35, 0.35] }, 'x'], [16.6, { g: [0, 0, 0, 0] }], [17.5, WIDEA], [18, FOLD, 'x'], [18.5, { ...FOLD, g: [0.35, 0, 0, 0] }], [19, { ...WIDEA, g: [-0.35, 0, 0, 0] }, 'x'], [19.5, WIDEA], [20, { ...FOLD, h: [0, -0.080, 0], g: [-0.35, 0, 0, 0] }, 'x'],
    [20.4, { ...FOLD, h: [0, -0.080, 0], g: [-0.35, 0, 0, 0], b: [0.05, 0, 0], r: [-0.05, 0, 0] }], [20.66, { h: [0, -0.160, 0.010], g: [0, 0, 0, 0], b: [-0.16, 0, 0], r: [-0.12, 0, 0], n: [0.12, 0, 0], L: [0.170, -0.130, 0.020], R: [0.170, -0.130, 0.020], Lp: [0.7, -0.4, 0.8], Rp: [0.7, -0.4, 0.8] }],
    // a star, and the finish
    [21.04, { r: [0.04, 0, 0], b: [0.10, 0, 0], n: [0.14, 0, 0], L: [0.290, 0.255, -0.020], R: [0.290, 0.255, -0.020], Lq: [0, 0, 0], Rq: [0, 0, 0], Lp: [0.8, -0.8, 0.2], Rp: [0.8, -0.8, 0.2], kn: [0.2, 0.2] }, 'x'],
    [21.45, { L: [0.330, 0.190, -0.010], R: [0.330, 0.190, -0.010], b: [0.08, 0, 0] }],
    [21.62, { h: [0, -0.090, 0] }], [22, { h: [-0.020, -0.190, 0.040], r: [0.04, 0, 0], b: [0.10, 0, 0], n: [0.14, 0, 0], L: [0.350, 0.010, -0.050], R: [0.350, 0.010, -0.050], Lq: [-0.6, -0.4, 0], Rq: [-0.6, -0.4, 0], Lp: [0.7, -0.7, 0.4], Rp: [0.7, -0.7, 0.4], kn: [0.45, 0.2] }, 'x'],
    [22.55, { h: [-0.020, -0.180, 0.040], r: [0.04, 0, 0], b: [0.10, 0, 0], n: [0.14, 0, 0], L: [0.350, 0.010, -0.050], R: [0.350, 0.010, -0.050], Rq: [-0.6, -0.4, 0], Lq: [-0.6, -0.4, 0] }],
    ft('L', 21.6, -0.085, 0, 0.03, 0, 0.30), ft('R', 21.6, 0.120, 0, -0.03, 0, -0.30), ft('R', 21.8, 0.105, 0.045, -0.15, 0.2, -0.15), ft('R', 21.94, 0.085, 0.030, -0.300, 0.50, -0.08), ft('R', 22, 0.085, 0, -0.300, 0.50, -0.08), ft('R', 22.5, 0.085, 0, -0.300, 0.50, -0.08), ft('R', 22.72, 0.065, 0.045, -0.13, 0.1, -0.10), ft('R', 22.95, HX, 0, 0, 0, -0.12), ft('L', 22.95, -0.085, 0, 0.03, 0, 0.30), ft('L', 23.1, -0.065, 0.03, 0.015, -0.2, 0.2), ft('L', 23.3, -HX, 0, 0, 0, 0.12),
    // it comes down where he knew it would
    [22.95, { h: [0.010, -0.006, 0], r: [0, 0, 0], b: [0.05, 0, -0.03], n: [0.10, 0.45, 0.05], R: [0.270, 0.030, -0.130], Rq: [0.0, 0.1, 0], Rp: [0.6, -0.9, 0.3], L: [0.135, -0.150, 0.020], Lq: [0.6, 0.9, 0], Lp: [1, 0, 0.6], kn: [0.2, 0.2] }], [23.08, { R: [0.270, -0.010, -0.130], h: [0.010, -0.014, 0] }, 'x'], [23.45, { n: [0.08, 0.35, 0.05], R: [0.250, 0.050, -0.130], b: [0.03, 0, 0] }],
    [24, { h: [-0.020, -0.020, 0.010], b: [-0.20, 0, 0], n: [-0.10, 0, 0], R: [0.110, -0.170, -0.160], L: [0.135, -0.150, 0.020], Lq: [0.6, 0.9, 0], Lp: [1, 0, 0.6] }, 'x'],
    ft('R', 24.02, HX, 0, 0, 0, -0.12), ft('R', 24.16, HX + 0.005, 0.055, -0.075, 0.25, -0.12), ft('R', 24.36, HX, 0, 0, 0, -0.12),
    [24.45, { R: [0.130, -0.190, 0.120], Rq: [0.6, 0.3, 0], Rp: [1, 0.1, 0.8], b: [0.02, 0, 0], n: [0.06, 0, 0.05], L: [0.060, 0.000, -0.160], Lq: [0.7, 0.2, 0], Lp: [1, 0, 0.3] }],
  ],
  pre(b, spb, bounce) {
    live(b, 24, 0.5);
    if (b > 10.4 && b < 17) {                                                     // sitting on nothing: a tiny hop between the kicks, everything above stays level
      const hop = b > 10.5 && b < 16.5 ? sin(PI * c01((b - Math.floor(b - 0.5) - 0.5 - 0.02) / 0.42)) : 0;
      for (const [S, s] of [['L', -1], ['R', 1]]) {
        const k = kicks(b, S), o = O[S + 'f'], t = O[S + 't'];
        V[o] = mix(V[o], s * 0.262, k); V[o + 1] += 0.028 * hop * (1 - k) + 0.100 * k; V[o + 2] = mix(V[o + 2], -0.350, k); V[t] = mix(V[t], 0.50, k); V[t + 1] = mix(V[t + 1], -s * 0.50, k);
        add('h', 0, -s * 0.026 * k); add('kn', s < 0 ? 0 : 1, -0.30 * k); add('b', 2, -s * 0.03 * k); add('b', 0, 0.05 * k);
      }
      add('h', 1, 0.030 * hop * bounce);
    }
    if (b > 16.62 && b < 20.66) {                                                  // heel out on the beat for one, between the beats for the other
      const w = win(16.62, 16.92, 20.35, 20.60, b); if (b > 20.3) { const a = 0.030 * sin(PI * c01((b - 20.32) / 0.30)); V[O.Lf + 1] += a; V[O.Rf + 1] += a; }
      for (const [S, s, d] of [['R', 1, 0], ['L', -1, 0.5]]) {
        const u = (((b - d) % 1) + 1) % 1, out = ss(0.62, 0.98, u) + (1 - ss(0.12, 0.45, u)) * (u < 0.62 ? 1 : 0), air = sin(PI * c01((u - 0.60) / 0.38)) + sin(PI * c01((u - 0.12) / 0.34)), o = O[S + 'f'], t = O[S + 't'], k = w * (b < 17.4 && d ? 0 : 1) * c01(out);
        V[o] += s * 0.120 * k; V[o + 1] += 0.030 * c01(air) * w; V[o + 2] += -0.050 * k; V[t] = mix(V[t], 0.45, k); V[t + 1] = mix(V[t + 1] + s * 0.45 * w, -s * 0.35, k);
      }
      add('h', 1, -0.012 * cos((b - 17) * TAU * 2) * w * bounce); add('h', 0, 0.012 * sin((b - 17) * TAU) * w);
    }
    if (b > 20.66 && b < 21.62) {                                                 // off the floor for 0.3 s, no more than that lifts
      const u = c01((b - 20.80) / 0.80), y = 4 * u * (1 - u), o = ss(20.82, 21.05, b), land = ss(21.25, 21.60, b);
      V[hY] = b < 20.80 ? mix(-0.160, 0.0, ss(20.64, 20.80, b)) : b < 21.60 ? mix(0, -0.085, u * u) + 0.090 * y : V[hY];
      for (const [S, s] of [['L', -1], ['R', 1]]) { const f = O[S + 'f']; V[f] = s * mix(mix(HX, 0.225, o), S === 'L' ? 0.085 : 0.120, land); V[f + 1] = 0.105 * y; V[f + 2] = (S === 'L' ? 0.03 : -0.03) * land; V[O[S + 't']] = -0.55 * y; V[O[S + 't'] + 1] = -s * 0.30; }
    }
    add('h', 1, -0.012 * bounce * (hit(b, 1, 0.2) + hit(b, 2, 0.2)));
  },
  post(b) {
    // the little orange hammer meets the knee, just under the cap
    const w1 = win(3.72, 3.98, 4.06, 4.30, b), w2 = win(6.76, 6.98, 7.06, 7.30, b), w3 = win(23.7, 23.98, 24.04, 24.25, b), w = Math.max(w1, w2, w3);
    if (w > 0.001) {
      const left = w1 > 0, K = kneeAt(left ? -1 : 1), ax = left ? -0.62 : -0.50, ay = w3 > 0 ? -0.72 : -0.70, az = w3 > 0 ? -0.30 : -0.22, l = Math.hypot(ax, ay, az), h = 0.175 * SC;
      const back = 1 - w, x = K.p[0] + K.d[0] * 0.045 * SC - ax / l * (h + 0.05 * back), y = K.p[1] + K.d[1] * 0.045 * SC + 0.02 - ay / l * (h + 0.10 * back), z = K.p[2] + K.d[2] * 0.045 * SC - 0.072 * SC - az / l * h;
      grip(1, x, y, z, ax, ay, az, w, 0.9, -0.2, 0.5);
    }
  },
  gaze: (b) => (b > 9.0 && b < 9.8 ? [0.1, 2.6, -0.2] : b > 3 && b < 4.7 ? [-0.1, 0.8, -0.5] : b > 4.9 && b < 5.6 ? [-0.1, 0.9, -0.9] : b > 6.7 && b < 7.8 ? [0.1, 0.8, -0.5] : null),
  face: [[1, 'proud'], [2.6, 'calm'], [3.9, 'stern'], [4.95, 'terror'], [5.9, 'sorryish'], [6.6, 'stern'], [7.95, 'terror'], [8.9, 'brow'], [9.9, 'strain'], [10.6, 'proud'], [14, 'grin'], [20.7, 'strain'], [21, 'yell'], [22, 'proud'], [23.1, 'smug'], [24.5, 'proud']],
  HR: [[1, 'flat'], [2.3, 'grip'], [9.05, 'open'], [9.9, 'flat'], [16.9, 'open'], [17.9, 'flat'], [18.9, 'open'], [19.9, 'flat'], [20.8, 'open'], [23.0, 'grip'], [24.7, 'flat']],
  HL: [[1, 'flat'], [2.4, 'relax'], [4.9, 'open'], [6.6, 'relax'], [7.9, 'open'], [9.9, 'flat'], [16.9, 'open'], [17.9, 'flat'], [18.9, 'open'], [19.9, 'flat'], [20.8, 'open'], [22.9, 'fist'], [24.5, 'flat']],
};
/** The hammer's flight, metres: up on 9.05, down into the hand on 23.03. o.k = how much of it is there. */
export function hammerAt(b, o) {
  o.fly = b > 9.05 && b < 9.75 ? 1 : b > 22.45 && b < 23.03 ? 2 : 0; const u = o.fly === 1 ? (b - 9.05) / 0.62 : o.fly === 2 ? (23.03 - b) / 0.55 : 0;
  o.k = o.fly === 1 ? 1 - ss(0.72, 1, u) : o.fly === 2 ? 1 - ss(0.72, 1, u) : b < 9.1 ? ss(2.42, 2.62, b) : b > 23 ? 1 - ss(24.40, 24.52, b) : 0;
  o.u = u; return o;
}

/* ------------------------------------------------------------------ 13: Live Studio Patients */
const PX = 0.060, TOE = 0.212;
const toeOut = (S, n) => { const s = S === 'R' ? 1 : -1, y = -s * 0.15; return [ft(S, n - 0.44, s * PX, 0, 0, 0, y), ft(S, n - 0.22, s * 0.15, 0.030, -0.03, -0.30, y), ft(S, n - 0.07, s * TOE, 0.026, -0.055, -0.55, -s * 0.35), ft(S, n, s * TOE, 0, -0.055, -0.62, -s * 0.35), ft(S, n + 0.14, s * TOE, 0, -0.055, -0.62, -s * 0.35), ft(S, n + 0.34, s * 0.14, 0.028, -0.03, -0.30, y), ft(S, n + 0.54, s * PX, 0, 0, 0, y)]; };
const fa = (S, b, a, x, up, z, pitch, yaw) => { const p = turned(a, x, z, yaw); return ft(S, b, p[0], up, p[1], pitch, p[2]); };
const HIPL = { L: [0.135, -0.140, 0.020], Lq: [0.6, 0.9, 0], Lp: [1, 0, 0.6] };
MOVES.sitcom = {
  beats: 16, bpm: 116, unit: U9, manner: true,
  keys: [
    ...toeOut('R', 1).slice(3), ...toeOut('L', 2), ...toeOut('R', 3), ...toeOut('L', 4),
    [1, { g: [0, 0, 0, 0], h: [-0.045, -0.036, 0], r: [0, 0, 0.10], b: [0.04, 0, -0.14], n: [0.08, 0, 0.14], R: [0.170, 0.290, -0.040], L: [0.170, -0.170, 0.090], Lq: [0.2, 0, 0], Rq: [0.2, 0, 0], Lp: [0.8, -0.5, 0.5], Rp: [0.8, -0.5, 0.5], lk: 0.3, s: [0, 0], kn: [0.3, 0.3] }],
    [1.5, { h: [0, -0.046, 0] }], [2, { h: [0.045, -0.036, 0], r: [0, 0, -0.10], b: [0.04, 0, 0.14], n: [0.08, 0, -0.14] }], [2.5, { h: [0, -0.046, 0] }], [3, { h: [-0.045, -0.036, 0], r: [0, 0, 0.10], b: [0.04, 0, -0.14], n: [0.08, 0, 0.14] }], [3.5, { h: [0, -0.046, 0] }],
    [4, { h: [0.045, -0.036, 0], r: [0, 0, -0.10], b: [0.04, 0, 0.14], n: [0.08, 0, -0.14], lk: 0.3 }], [4.5, { h: [0, -0.050, 0], b: [0.02, 0, 0], n: [0.06, 0, 0], r: [0, 0, 0] }],
    // heels left, heels right
    [4.5, { Lw: [0.15, 0], Rw: [-0.15, 0] }], [4.55, { Lw: [0.15, 1], Rw: [-0.15, 1], Lt: [0, 0.15], Rt: [0, -0.15] }], [4.8, { Lt: [-0.22, 0.10], Rt: [-0.22, -0.10] }], [5, { Lt: [-0.12, 0.62], Rt: [-0.12, 0.34], h: [0.032, -0.045, 0], r: [0, 0.36, 0], b: [0, -0.40, 0.06], n: [0.06, 0.05, -0.08], R: [0.270, -0.120, -0.060], Rq: [0.3, 0.1, 0], Rp: [0.7, -0.6, 0.6], L: [0.120, -0.060, -0.140], Lq: [0.5, 0.1, 0], Lp: [0.8, -0.5, 0.5] }, 'x'],
    [5.35, { Lt: [-0.12, 0.62], Rt: [-0.12, 0.34], r: [0, 0.36, 0] }], [5.6, { L: [0.190, 0.120, -0.120], R: [0.190, -0.100, -0.080], h: [0, -0.050, 0] }], [6, { Lt: [-0.12, -0.34], Rt: [-0.12, -0.62], h: [-0.032, -0.030, 0], r: [0, -0.36, 0], b: [0.04, 0.40, -0.06], n: [0.12, 0.05, 0.08], L: [0.215, 0.270, -0.070], Lq: [0.2, 0.1, 0], Lp: [0.8, -0.7, 0.2], R: [0.120, -0.080, -0.130], Rq: [0.5, 0.1, 0] }, 'x'],
    [6.3, { Lt: [-0.12, -0.34], Rt: [-0.12, -0.62], r: [0, -0.36, 0], b: [0.04, 0.40, -0.06], g: [0, 0, 0, 0] }], [6.42, { Lt: [0, 0.15], Rt: [0, -0.15], Lw: [0.15, 1], Rw: [-0.15, 1] }], [6.45, { Lw: [0.15, 0], Rw: [-0.15, 0] }],
    // round we go
    ft('R', 6.46, PX, 0, 0, 0, -0.15), fa('R', 6.68, 1.1, PX, 0.060, -0.02, -0.2, -0.1), fa('R', 6.86, 2.2, PX, 0.032, 0, -0.1, -0.1), fa('R', 6.94, 2.2, PX, 0, 0, 0, -0.1), fa('L', 6.86, 0, -PX, 0, 0, 0, 0.15), fa('L', 7.06, 1.7, -PX, 0.060, 0, -0.2, 0), fa('L', 7.21, 3.4, -PX, 0.032, 0, -0.1, 0.15), fa('L', 7.29, 3.4, -PX, 0, 0, 0, 0.15), fa('R', 7.29, 2.2, PX, 0, 0, 0, -0.1), fa('R', 7.46, 3.9, PX, 0.060, 0, -0.2, 0), fa('R', 7.62, 5.6, PX, 0.032, 0, -0.1, -0.1), fa('R', 7.71, 5.6, PX, 0, 0, 0, -0.1), fa('L', 7.56, 3.4, -PX, 0, 0, 0, 0.15), fa('L', 7.78, 4.9, -PX, 0.060, 0, -0.2, 0), fa('L', 7.92, TAU, -0.085, 0.032, 0.02, 0, 0.25), fa('L', 7.99, TAU, -0.085, 0, 0.02, 0, 0.25),
    fa('R', 7.76, 5.6, PX, 0, 0, 0, -0.1), ft('R', 7.90, 0.085, 0.03, -0.05, 0.2, TAU - 0.15), ft('R', 8.03, 0.090, 0, -0.095, 0, TAU - 0.20, 'x'),
    [6.65, { b: [-0.02, 0.10, 0], n: [0.02, 0.35, 0], r: [0, 0, 0] }], [7.0, { g: [2.35, 0, 0, 0], h: [0, -0.022, 0], L: [0.030, -0.010, -0.150], R: [0.030, -0.030, -0.165], Lq: [0.6, 0.3, 0], Rq: [0.6, 0.3, 0], Lp: [1, -0.4, 0.2], Rp: [1, -0.4, 0.2], b: [-0.06, 0, 0], n: [-0.05, 0.10, 0], lk: 0 }], [7.3, { g: [3.2, 0, 0, 0], h: [0, -0.045, 0] }],
    [8, { g: [TAU, 0, 0, 0], h: [0.010, -0.016, -0.030], r: [0, 0, 0], b: [0.16, 0, -0.08], n: [0.20, 0, 0.06], R: [0.235, 0.275, -0.050], Rq: [-0.5, -0.2, 0], Rp: [0.8, -0.8, 0.2], L: [0.310, -0.060, -0.080], Lq: [-0.9, -0.3, 0], Lp: [0.6, -0.8, 0.4], lk: 0.4 }, 'x'],
    [8.55, { h: [0.010, -0.020, -0.030], b: [0.14, 0, -0.08], n: [0.18, 0, 0.06], R: [0.235, 0.275, -0.050], L: [0.310, -0.060, -0.080], Rq: [-0.5, -0.2, 0], Lq: [-0.9, -0.3, 0] }],
    // a hand on the hip, and: you
    ft('R', 8.55, 0.090, 0, -0.095, 0, TAU - 0.20), ft('R', 8.78, 0.105, 0.030, -0.06, -0.1, TAU - 0.28), ft('R', 9.0, 0.125, 0, -0.030, 0, TAU - 0.38),
    [9, { h: [-0.055, -0.016, 0], r: [0, -0.12, 0.13], b: [0.04, 0.05, -0.16], n: [0.04, -0.05, 0.10], ...HIPL, R: [0.120, 0.000, -0.090], Rq: [0.3, 0.3, 0], Rp: [0.9, -0.6, 0.4], lk: 0.8 }], [9.6, { R: [0.110, 0.030, -0.050], b: [0.08, -0.12, -0.16], n: [0.10, -0.05, 0.10], Rq: [0.2, 0.6, 0] }],
    [10, { R: [0.215, 0.030, -0.255], Rq: [-0.75, 0.0, 0], Rp: [0.8, -0.8, 0.2], h: [-0.060, -0.020, 0], r: [0, 0.10, 0.13], b: [0.02, 0.16, -0.16], n: [0.02, -0.10, 0.16], lk: 0.8 }, 'x'],
    [11.93, { ...HIPL, R: [0.215, 0.030, -0.255], Rq: [-0.75, 0, 0], Rp: [0.8, -0.8, 0.2], h: [-0.060, -0.020, 0], r: [0, 0.10, 0.13], b: [0.02, 0.16, -0.16], n: [0.02, -0.10, 0.16], lk: 0.8 }],
    // ...
    [12.12, { n: [0.02, 0, 0.02], b: [0, 0.05, -0.06], lk: 0, r: [0, 0, 0.05] }], [12.45, { L: DOWNA.L, Lq: DOWNA.Lq, Lp: DOWNA.Lp, R: [0.175, -0.180, -0.070], Rq: [0.3, 0.2, 0], Rp: DOWNA.Rp, h: [-0.030, -0.014, 0], b: [-0.12, -0.12, -0.04], n: [-0.46, -0.42, 0] }], [12.72, { n: [-0.48, -0.42, 0], b: [-0.13, -0.12, -0.04], h: [-0.030, -0.014, 0], L: DOWNA.L, R: [0.175, -0.180, -0.070], r: [0, 0, 0.05] }],
    [13.0, { h: [0, -0.062, 0.010], r: [-0.06, 0, 0], b: [-0.10, 0, 0], n: [0.04, 0, 0.10], L: [0.235, -0.040, -0.120], R: [0.235, -0.040, -0.120], Lq: [-1.3, -0.3, 0], Rq: [-1.3, -0.3, 0], Lp: [0.5, -0.9, 0.5], Rp: [0.5, -0.9, 0.5], s: [0.050, 0.050], lk: 1, kn: [0.4, 0.4] }, 'x'],
    [13.5, { h: [0, -0.062, 0.010], b: [-0.10, 0, 0], n: [0.04, 0, 0.10], s: [0.050, 0.050], L: [0.235, -0.040, -0.120], R: [0.235, -0.040, -0.120], Lq: [-1.3, -0.3, 0], Rq: [-1.3, -0.3, 0], lk: 1 }], [13.72, { s: [0, 0], h: [0, -0.050, 0.010], L: [0.160, -0.170, -0.060], R: [0.160, -0.130, -0.080], b: [-0.10, 0, 0], n: [-0.14, 0, 0], lk: 0.2 }],
    // shoulders first
    [14, { h: [0.036, -0.040, 0], b: [-0.02, -0.10, 0.10], n: [-0.02, 0, -0.08], s: [0.010, 0.034], R: [0.225, 0.020, -0.120], Rq: [0.2, 0.1, 0], Rp: [0.8, -0.7, 0.4], L: [0.130, -0.120, -0.100], Lq: [0.4, 0.1, 0], Lp: [0.8, -0.5, 0.6] }, 'x'], [14.5, { h: [0, -0.055, 0], s: [0, 0], R: [0.170, -0.080, -0.110], L: [0.170, -0.020, -0.130] }],
    [15, { h: [-0.040, -0.026, 0], b: [0.03, 0.12, -0.12], n: [0.06, 0, 0.10], s: [0.036, 0.010], L: [0.210, 0.200, -0.100], Lq: [0.2, 0.1, 0], Lp: [0.8, -0.8, 0.3], R: [0.150, -0.140, -0.080] }, 'x'], [15.5, { h: [0, -0.050, 0], s: [0, 0], lk: 0.2 }],
    ft('R', 15.35, 0.125, 0, -0.030, 0, TAU - 0.38), ft('R', 15.55, 0.09, 0.025, -0.01, -0.2, TAU - 0.2), ft('R', 15.75, PX, 0, 0, 0, TAU - 0.15), ft('L', 15.72, -0.085, 0, 0.02, 0, TAU + 0.25), ft('L', 15.9, -0.070, 0.025, 0.01, -0.2, TAU + 0.2), ft('L', 16.1, -PX, 0, 0, 0, TAU + 0.15),
    [16, { h: [0.030, -0.030, 0], b: [0.04, 0.08, 0.10], n: [0.08, 0, -0.10], L: [0.170, 0.250, 0.010], R: [0.180, -0.160, 0.060], Lq: [0.2, 0, 0], Rq: [0.2, 0, 0] }], [16.5, { h: [-0.010, -0.040, 0] }],
    ft('R', 16.56, PX, 0, 0, 0, TAU - 0.15), ft('R', 16.78, 0.15, 0.030, -0.03, -0.3, TAU - 0.15), ft('R', 16.93, TOE, 0.026, -0.055, -0.55, TAU - 0.35), ft('R', 17, TOE, 0, -0.055, -0.62, TAU - 0.35), ft('L', 17, -PX, 0, 0, 0, TAU + 0.15),
    [17, { g: [TAU, 0, 0, 0], h: [-0.045, -0.036, 0], r: [0, 0, 0.10], b: [0.04, 0, -0.14], n: [0.08, 0, 0.14], R: [0.170, 0.290, -0.040], L: [0.170, -0.170, 0.090], Lq: [0.2, 0, 0], Rq: [0.2, 0, 0], Lp: [0.8, -0.5, 0.5], Rp: [0.8, -0.5, 0.5], lk: 0.3, s: [0, 0], kn: [0.3, 0.3] }],
  ],
  pre(b, spb, bounce) {
    live(b, 16, 0.5);
    const c = b > 16 ? b - 16 : b, w = b > 15.9 ? ss(15.95, 16.5, b) : 1 - ss(4.35, 4.85, b);
    if (w > 0) for (const [S, d] of [['R', 0], ['L', PI]]) {                      // the mill: one arm comes over while the other goes under
      const q = (c - 1) * PI + d, e = q + 0.32 * sin(2 * q), o = O[S];
      V[o] = mix(V[o], 0.195 + 0.030 * sin(q), w); V[o + 1] = mix(V[o + 1], 0.070 + 0.275 * cos(e), w); V[o + 2] = mix(V[o + 2], -0.030 - 0.185 * sin(e), w);
    }
    const bop = (n, k) => { const e = hit(b, n, 0.25, 0.6); add('h', 1, -0.024 * k * e * bounce); add('n', 0, -0.07 * k * e); };
    for (const n of [1, 2, 3, 4, 14, 15, 16, 17]) bop(n, 1);
    if (w > 0) { const x = cos((c - 1) * PI) * w; add('h', 0, -0.014 * x); add('b', 2, -0.08 * x); add('r', 2, 0.04 * x); add('b', 1, 0.16 * sin((c - 1) * PI) * w); }
    for (const n of [5, 5.5, 6]) { const e = hit(b, n, 0.15, 0.4); add('s', 0, 0.028 * e * bounce); add('s', 1, 0.028 * e * bounce); }
  },
  post(b) { handOnHip(-1, win(8.65, 9.0, 11.95, 12.2, b)); },
  gaze: (b) => (b > 12.2 && b < 12.85 ? [0.35, 0.7, -0.3] : null),
  face: [[1, 'grin'], [7.9, 'yell'], [8.8, 'cheese'], [12.02, 'neutral'], [12.3, 'bored'], [13.0, 'worry'], [13.7, 'bored'], [14.1, 'calm'], [15, 'smile'], [15.8, 'grin']],
  faceOf: {
    tendha: [[1, 'smug'], [7.9, 'grin'], [8.8, 'cheese'], [12.02, 'calm'], [12.3, 'bored'], [13.0, 'brow'], [13.7, 'bored'], [14.1, 'calm'], [15, 'smug']],
    lala: [[1, 'grin'], [7.9, 'yell'], [8.8, 'cheese'], [12.02, 'ooh'], [12.35, 'worry'], [13.0, 'sorryish'], [14.1, 'smile'], [14.9, 'grin']],
  },
  HR: [[1, 'open'], [4.7, 'snap'], [5.0, 'fist'], [5.8, 'loose'], [7.8, 'open'], [9.2, 'gun'], [12.05, 'relax'], [12.8, 'open'], [13.7, 'snap'], [14.0, 'fist'], [14.6, 'loose'], [15.8, 'open']],
  HL: [[1, 'open'], [4.9, 'loose'], [5.7, 'snap'], [6.0, 'fist'], [6.6, 'loose'], [7.8, 'open'], [8.8, 'flat'], [12.1, 'relax'], [12.8, 'open'], [13.7, 'loose'], [14.6, 'snap'], [15.0, 'fist'], [15.8, 'open']],
};
/** The flat of a hand on the hip (stage metres of the dancer). */
function handOnHip(side, w) {
  if (w <= 0.001) return; const [y, x] = FT.belt; P.qRot(W, A.HQ, side * (x - 0.008), y + 0.02, -0.03 * SC, v0);
  const px = W[A.HP] + v0[0], py = W[A.HP + 1] + v0[1], pz = W[A.HP + 2] + v0[2], g = V[O.g] + V[O.r + 1], c = cos(g), s = sin(g);
  grip(side, px, py, pz, -s * 0.9 + side * -0.2 * c, 0.35, -c * 0.9, w, c * 1 + side * 0.5 * s, 0.05, 0.5 * c);
}

/* ------------------------------------------------------------------ 14: Consultant's Rounds */
/** Kick n: which leg, how big. The foot goes out with the heel first and comes down where it was. */
const STRUT = [[1, 1, 1], [2, -1, 1], [3, 1, 1], [4, -1, 1], [7, -1, 0.62], [13, 1, 1.18], [14, -1, 1.18], [17, 1, 1]];
const WB = 0.058, BROAD = 0.205;
/* The round: two long steps to a beat, heels first; where the dance kicks, every leg is thrown out on the way. */
const ROUND = treads(16, Array.from({ length: 32 }, (_, i) => [i % 2 ? 'L' : 'R', 1 + i / 2, 0.55, 0, i % 2 ? 0.75 : 1]));
const grand = (b) => (b < 6 ? 1 - ss(4.35, 4.85, b) : b < 16 ? win(12.55, 12.95, 14.45, 14.8, b) : ss(16.2, 16.75, b));
MOVES.consult = {
  beats: 16, bpm: 84, unit: U9, manner: true,
  keys: [
    ...feet({ L: [-WB, 0, 0.16], R: [WB, 0, -0.16] }, [['R', 4.62, 5.0, BROAD, -0.02, -0.34, 0.06], ['R', 12.62, 13.48, WB, 0, -0.16, 0, 0, 0]]),
    [1, { h: [0, -0.010, -0.020], r: [0.03, 0, 0], b: [0.12, 0, 0], n: [0.03, 0, 0], L: [0.080, -0.140, -0.150], R: [0.160, -0.180, 0.080], Lq: [0.3, 0, 0], Rq: [0.3, 0, 0], Lp: [0.9, -0.3, 0.6], Rp: [0.9, -0.3, 0.6], lk: 0.3, s: [0, 0], kn: [0.15, 0.15] }],
    [4.6, { h: [0, -0.010, -0.020], b: [0.12, 0, 0], n: [0.03, 0, 0], r: [0.03, 0, 0] }],
    // broad
    [5.0, { h: [0.070, -0.038, 0], b: [0.10, 0, 0], n: [0.08, 0, 0], L: [0.200, -0.175, -0.050], R: [0.200, -0.175, -0.050], Lp: [1, -0.1, 0.6], Rp: [1, -0.1, 0.6] }, 'x'], [5.5, { b: [0.10, -0.22, -0.08], n: [0.08, 0.20, 0.05] }], [6.0, { h: [0.070, -0.030, 0], b: [0.12, 0.02, 0], n: [0.08, 0, 0] }], [6.5, { b: [0.10, 0.22, 0.08], n: [0.08, -0.20, -0.05], L: [0.200, -0.175, -0.050], R: [0.200, -0.175, -0.050], Rq: [0.3, 0, 0], h: [0.072, -0.034, 0] }],
    // a hand out, not a look
    [7.0, { h: [0.110, -0.030, 0], b: [0.12, 0, 0.05], n: [0.12, 0.40, 0], R: [0.245, 0.010, -0.100], Rq: [-1.35, -0.1, 0], Rp: [0.6, -0.9, 0.3], lk: 0.5 }], [7.8, { h: [0.095, -0.030, 0], n: [0.12, 0.40, 0], R: [0.245, 0.016, -0.100], Rq: [-1.35, -0.1, 0], b: [0.12, 0, 0.05] }],
    [8.0, { R: [0.238, -0.050, -0.095], h: [0.080, -0.046, 0], n: [0.14, 0.36, 0.06], b: [0.12, 0, 0.02], lk: 0.8 }, 'x'], [8.45, { R: [0.235, -0.020, -0.105], Rq: [-1.35, -0.1, 0], h: [0.070, -0.030, 0], lk: 0.8, n: [0.14, 0.36, 0.06], L: [0.200, -0.175, -0.050], Lp: [1, -0.1, 0.6], Lq: [0.3, 0, 0] }],
    // signs whatever it is
    [8.95, { h: [-0.030, -0.030, 0], b: [0.08, -0.10, -0.04], n: [0.22, 0.10, 0.05], R: [0.085, -0.045, -0.215], Rq: [-0.8, 0, 0], Rp: [0.9, -0.7, 0.4], L: [0.040, 0.030, -0.235], Lq: [0.7, 0.3, 0], Lp: [1, -0.3, 0.2] }], [9.6, { h: [-0.034, -0.026, 0], n: [0.24, 0.15, 0.05] }],
    [9.82, { L: [0.030, 0.110, -0.215], n: [0.24, 0.15, 0.05], R: [0.085, -0.045, -0.215] }], [10.02, { L: [0.030, 0.020, -0.235], h: [-0.034, -0.038, 0], n: [0.18, 0.15, 0.05] }, 'x'], [10.4, { L: [0.060, 0.050, -0.215], h: [-0.030, -0.028, 0], b: [0.08, -0.10, -0.04], R: [0.085, -0.045, -0.215], Rq: [-0.8, 0, 0], Rp: [0.9, -0.7, 0.4], n: [0.12, 0.30, 0] }],
    [10.72, { R: [0.110, -0.120, -0.190], b: [0.04, -0.04, 0], n: [0.12, 0.50, 0] }], [11.0, { R: [0.115, 0.265, 0.060], Rq: [-0.4, -0.5, 0], Rp: [0.9, 0.2, 0], b: [0.12, -0.12, -0.04], n: [0.12, 0.55, 0], L: [0.190, -0.170, -0.020], Lq: [0.3, 0, 0], Lp: [0.9, -0.3, 0.6], lk: 0, h: [0.010, -0.018, 0] }, 'x'], [11.35, { R: [0.125, 0.240, 0.050], n: [0.12, 0.55, 0] }],
    [11.7, { R: [0.200, -0.120, -0.040], Rq: [0.3, 0, 0], L: [0.110, 0.040, -0.150], Lq: [0.0, 0.5, 0], Lp: [1, -0.4, 0.2], n: [0.10, 0.10, 0], h: [0.050, -0.028, 0] }],
    [12, { L: [0.215, 0.085, -0.225], Lq: [0.1, -0.7, 0], Lp: [0.9, -0.7, 0.2], n: [0.06, 0.12, 0], b: [0.10, -0.06, 0], R: [0.180, -0.185, 0.000], Rp: [0.9, -0.3, 0.6], h: [0.040, -0.030, 0], lk: 0.6 }, 'x'], [12.18, { n: [0.06, 0.24, 0] }], [12.36, { n: [0.06, -0.06, 0], L: [0.215, 0.085, -0.225], Lq: [0.1, -0.7, 0] }], [12.55, { n: [0.05, 0.06, 0], h: [-0.030, -0.020, 0], lk: 0.6 }],
    [13, { h: [0, -0.014, -0.030], r: [0.05, 0, 0], b: [0.17, 0, 0], n: [0.03, 0, 0], L: [0.090, -0.110, -0.160], R: [0.180, -0.170, 0.090], Lq: [0.3, 0, 0], Rq: [0.3, 0, 0], Lp: [0.9, -0.3, 0.6], Rp: [0.9, -0.3, 0.6], lk: 0.3 }], [14.5, { h: [0, -0.014, -0.030], r: [0.05, 0, 0], b: [0.17, 0, 0], n: [0.03, 0, 0], lk: 0.3 }],
    // and stop
    ft('R', 14.55, WB, 0, 0, 0, -0.16), ft('R', 14.8, 0.070, 0.050, -0.14, 0.20, -0.20), ft('R', 15, 0.085, 0, -0.235, 0.52, -0.24, 'x'), ft('R', 15.72, 0.085, 0, -0.235, 0.52, -0.24), ft('R', 15.95, 0.075, 0.035, -0.10, 0, -0.20), ft('R', 16.2, WB, 0, 0, 0, -0.16),
    [15, { h: [-0.030, -0.030, 0.045], r: [0.08, 0, 0.03], b: [0.16, 0, -0.03], n: [0.18, 0, 0], L: [0.130, -0.190, -0.090], R: [0.130, -0.190, -0.090], Lq: [0.4, 0, 0], Rq: [0.4, 0, 0], Lp: [1, 0.1, 0.4], Rp: [1, 0.1, 0.4], s: [0.012, 0.012] }, 'x'], [15.75, { h: [-0.030, -0.030, 0.045], r: [0.08, 0, 0.03], b: [0.16, 0, -0.03], n: [0.18, 0, 0], s: [0.012, 0.012], L: [0.130, -0.190, -0.090], R: [0.130, -0.190, -0.090] }],
    [16.1, { h: [0, -0.012, 0], n: [0.08, 0.70, 0], b: [0.10, 0.10, 0], r: [0.03, 0, 0], s: [0, 0] }], [16.35, { n: [0.08, 0.70, 0], b: [0.10, 0.10, 0] }],
  ],
  pre(b, spb, bounce) {
    live(b, 16, 0.5);
    for (const [n, s, a] of STRUT) {
      const u = b - n; if (u < -0.42 || u > 0.55) continue;
      const S = s > 0 ? 'R' : 'L', e = ss(-0.42, -0.02, u) * (1 - ss(0.10, 0.50, u)), o = O[S + 'f'], q = win(-0.42, -0.24, -0.2, 0, u);
      V[o] = mix(V[o], s * 0.085, e * (n === 7 ? 0 : 1)); V[o + 1] += (0.175 * e + 0.050 * q) * a; V[o + 2] += -0.300 * e * a; V[O[S + 't']] += 0.46 * e - 0.40 * q; add('ku', s > 0 ? 1 : 0, 0.45 * q);
      add('h', 0, -s * 0.040 * e); add('h', 1, -0.026 * e * a); add('b', 0, 0.08 * e * a); add('n', 0, -0.05 * e * a); add('r', 1, s * 0.14 * e); add('b', 1, -s * 0.30 * e * a); add('b', 2, s * 0.10 * e * a); add('n', 1, s * 0.16 * e * a); add('n', 2, -s * 0.08 * e * a);
    }
    // loose fists, the other way round than the legs
    const w = grand(b), c = cos((b - 1) * PI), big = b > 12 && b < 15 ? 1.2 : 1;
    if (w > 0) for (const [S, s] of [['L', 1], ['R', -1]]) { const f = c * s, o = O[S]; V[o] = mix(V[o], f > 0 ? 0.150 - 0.115 * f : 0.150 - 0.055 * f, w); V[o + 1] = mix(V[o + 1], -0.160 + (f > 0 ? 0.075 * f : -0.045 * f) * big, w); V[o + 2] = mix(V[o + 2], -0.040 - 0.130 * f * big, w); }
    // nods between the beats
    const nod = (n, k) => add('n', 0, -k * hit(b, n, 0.2, 0.35)); for (const n of [1.5, 2.5, 3.5, 4.5, 13.5, 14.5]) nod(n, 0.13);
    for (const n of [1.5, 2.5, 3.5, 4.5, 5, 13.5, 14.5]) add('h', 1, -0.022 * bounce * hit(b, n, 0.15, 0.4));
    // one shoulder, and the other
    for (const [n, i] of [[5.5, 1], [6.5, 0]]) { const u = (b - n) / 0.5; if (abs(u) < 1) { const e = (1 - u * u) ** 2, S = i ? 'R' : 'L', d = i ? 1 : -1, back = sin(u * PI) * e; add('s', i, 0.075 * e); add('s', 1 - i, -0.025 * e); add(S, 0, 0.055 * e); add(S, 1, 0.085 * e); add(S, 2, 0.070 * back); add('h', 0, d * 0.030 * e); add('b', 2, d * 0.13 * e); add('n', 2, -d * 0.16 * e); } }
  },
  steps: (was, b) => ROUND.heard(was, b),
  go(b, spb, G, w) {
    const g = grand(b), u = b % 1, c = cos(u * TAU), big = 0.75 + 0.35 * c01(G.v / 2);
    under(b, spb, G, w, ROUND, { wide: 0.040, lift: 0.060, knee: 0.30, out: 0.14, kick: (a) => 0.22 + 0.60 * grand(a > 17 ? a - 16 : a) });
    gait(u, G, w, { keep: 0.35, drop: 0.030, bob: 0.011, sway: 0.012, yaw: 0.11, roll: 0.035, fore: -0.02 });
    // fists the other way round than the legs, as wide as the corridor; when the hands have something to do they do it
    for (const [S, s] of [['L', 1], ['R', -1]]) { const f = c * s, o = O[S], q = g * w; V[o] = mix(V[o], f > 0 ? 0.150 - 0.100 * f : 0.150 - 0.050 * f, q); V[o + 1] = mix(V[o + 1], -0.160 + (f > 0 ? 0.085 * f : -0.050 * f) * big, q); V[o + 2] = mix(V[o + 2], -0.030 - 0.140 * f * big, q); }
    add('b', 0, 0.04 * w); toward('kn', 0, 0.12, w); toward('kn', 1, 0.12, w);
  },
  post(b) {
    const sign = win(8.75, 9.0, 10.2, 10.5, b);
    if (sign > 0) { boardAt(b, board); const [x, y] = penAt(b), q = board; grip(-1, (q.x + q.rx * x + q.ux * y + q.nx * 0.055) * SC + 0, (q.y + q.ry * x + q.uy * y + q.ny * 0.055) * SC, (q.z + q.rz * x + q.uz * y + q.nz * 0.055) * SC, -0.25, 0.55, 0.2, sign, 1, -0.2, 0.3); }
    const w = win(14.75, 15, 15.75, 16.05, b);
    if (w > 0) for (const s of [-1, 1]) { P.qRot(W, A.HQ, s * FT.belt[1] * 0.66, FT.belt[0] - 0.005, FT.belt[2] * 0.93 - 0.020, v0); grip(s, W[A.HP] + v0[0], W[A.HP + 1] + v0[1], W[A.HP + 2] + v0[2], -s * 0.35, 0.55, 0.5, w, 1, 0.0, 0.35); }
  },
  gaze: (b) => (b > 9 && b < 9.9 ? [-0.8, 1.7, -2] : null),
  face: [[1, 'smug'], [5, 'proud'], [7, 'bored'], [8.02, 'brow'], [9, 'bored'], [10.02, 'smug'], [11, 'bored'], [12, 'brow'], [12.6, 'smug'], [15, 'proud'], [16.1, 'smug']],
  faceOf: { casey: [[1, 'calm'], [2, 'smug'], [5, 'proud'], [7, 'bored'], [8.02, 'ooh'], [8.6, 'proud'], [10.02, 'smug'], [11, 'bored'], [12, 'brow'], [12.6, 'smug'], [15, 'proud'], [16.1, 'worry'], [16.5, 'calm']] },
  HR: [[1, 'loose'], [6.7, 'plate'], [8.02, 'held'], [8.7, 'cup'], [11.0, 'open'], [11.8, 'loose'], [14.8, 'thumb'], [15.9, 'loose']],
  HL: [[1, 'loose'], [8.6, 'pinch'], [10.7, 'loose'], [11.6, 'flat'], [12.6, 'loose'], [14.8, 'thumb'], [15.9, 'loose']],
};
/** The clipboard while it is written on: middle, right, up and towards the reader (metres). It lies on her right forearm and palm. */
const board = {};
export function boardAt(b, o) {
  handAt(1, GH); const k = SC, a = 0.72;
  o.x = GH.p[0] / k - 0.045; o.y = GH.p[1] / k + 0.045; o.z = GH.p[2] / k - 0.035;
  o.rx = 1; o.ry = 0; o.rz = 0; o.ux = 0; o.uy = sin(a); o.uz = -cos(a); o.nx = 0; o.ny = cos(a); o.nz = sin(a);
  return o;
}
/** The pen on the paper, from the middle of it: one huge loop, and the dot. */
export function penAt(b) {
  const u = c01((b - 9.0) / 0.78); if (b > 9.8) { const d = c01((b - 9.8) / 0.22); return [mix(0.075, 0.055, d), 0.02 + 0.05 * sin(d * PI)]; }
  return [-0.075 + 0.150 * u + 0.030 * sin(u * TAU), 0.010 + 0.055 * sin(u * TAU * 1.0) - 0.02 * sin(u * TAU * 3)];
}

/* ------------------------------------------------------------------ 15: Visiting Hours */
const vStep = (S, a, b, x, z, yaw, lift = 0.038, roll = 0.6) => [S, a, b, x, z, yaw, lift, 0, roll];
const V1 = 0.062, quarter = (a, S) => turned(a, S === 'L' ? -V1 : V1, 0, S === 'L' ? 0.14 : -0.14);
const CROSS = { L: [0.004, 0.050, -0.112], R: [0.004, 0.044, -0.134], Lq: [0.0, 0.30, 0], Rq: [0.0, 0.30, 0], Lp: [0.7, -1.1, 0.0], Rp: [0.7, -1.1, 0.0] };
MOVES.visit = {
  beats: 32, bpm: 112, unit: U9, manner: true,
  keys: [
    ...feet({ L: [-V1, 0, 0.14], R: [V1, 0, -0.14] }, [
      vStep('R', 1.05, 1.75, V1 + 0.09, -0.01, -0.2), vStep('L', 2.0, 2.7, -V1 + 0.07, 0, 0.14), vStep('L', 3.0, 3.75, -V1 - 0.09, -0.01, 0.2), vStep('R', 4.0, 4.7, V1 - 0.04, 0, -0.14), vStep('R', 4.75, 5.05, 0.085, 0, -0.22, 0.015), vStep('L', 5.4, 5.75, -0.085, 0, 0.22, 0.015),
      vStep('R', 8.75, 9.1, 0.105, -0.02, -0.2), vStep('L', 9.75, 10.1, -0.060, 0.0, 0.16),
      vStep('R', 14.55, 15.0, 0.040, -0.115, -0.10, 0.03), vStep('R', 16.6, 17.0, ...quarter(1.0, 'R'), 0.055), vStep('L', 17.3, 17.8, ...quarter(1.9, 'L'), 0.055), vStep('R', 18.2, 18.7, ...quarter(3.3, 'R'), 0.055), vStep('L', 18.9, 19.45, ...quarter(4.8, 'L'), 0.055), vStep('R', 19.55, 20.0, ...quarter(TAU, 'R'), 0.055), vStep('L', 20.2, 20.6, -V1, 0, TAU + 0.14, 0.03),
      vStep('R', 20.7, 21.05, 0.150, 0, TAU - 0.25), vStep('L', 21.65, 22.05, -0.120, 0, TAU + 0.25, 0.03), vStep('R', 22.5, 22.9, 0.030, -0.015, TAU - 0.10),
      vStep('R', 26.6, 27.0, 0.095, 0.02, TAU - 0.22), vStep('L', 27.6, 28.0, -0.050, 0.02, TAU + 0.10), vStep('R', 28.55, 28.95, 0.045, 0.02, TAU - 0.10), vStep('L', 31.0, 31.35, -V1, 0, TAU + 0.14, 0.02), vStep('R', 31.9, 32.3, V1, 0, TAU - 0.14, 0.02)]),
    // arms open from low
    [1, { g: [0, 0, 0, 0], h: [0, -0.022, 0], r: [0, 0, 0], b: [0, 0, 0], n: [0.02, 0, 0], L: [0.170, -0.200, -0.070], R: [0.170, -0.200, -0.070], Lq: [-0.6, 0, 0], Rq: [-0.6, 0, 0], Lp: [0.6, -0.6, 0.7], Rp: [0.6, -0.6, 0.7], lk: 0.5, s: [0, 0], kn: [0.15, 0.15], ku: [0, 0] }],
    [2, { h: [0.080, -0.012, 0], b: [0.04, 0, 0.13], n: [0.05, 0.08, -0.14], L: [0.215, -0.120, -0.120], R: [0.290, -0.060, -0.090] }], [2.9, { h: [0.040, -0.030, 0], n: [0.03, 0, 0] }], [4, { h: [-0.080, -0.012, 0], b: [0.07, 0, -0.13], n: [0.10, -0.08, 0.14], L: [0.365, 0.075, -0.060], R: [0.365, 0.075, -0.060], Lq: [-1.4, -0.2, 0], Rq: [-1.4, -0.2, 0], Lp: [0.4, -1, 0.4], Rp: [0.4, -1, 0.4] }],
    [4.6, { L: [0.360, 0.080, -0.055], R: [0.360, 0.080, -0.055], b: [0.09, 0, -0.03], n: [0.12, 0, 0.04] }],
    // sways
    [5.4, { h: [0.015, -0.040, 0], b: [0.02, 0, 0], n: [-0.02, 0, 0], L: [0.260, -0.075, -0.045], R: [0.260, -0.075, -0.045], Lq: [0.7, -0.5, 0], Rq: [0.7, -0.5, 0], Lp: [0.8, -0.5, 0.6], Rp: [0.8, -0.5, 0.6] }], [8.5, { h: [0, -0.040, 0], L: [0.260, -0.075, -0.045], R: [0.260, -0.075, -0.045], Lq: [0.7, -0.5, 0], Rq: [0.7, -0.5, 0], Lp: [0.8, -0.5, 0.6], Rp: [0.8, -0.5, 0.6], n: [-0.02, 0, 0], b: [0.02, 0, 0], lk: 0.5 }],
    // where did I put it
    [9, { h: [0.026, -0.018, 0], b: [-0.06, -0.10, 0.04], n: [-0.26, -0.24, 0], R: [0.120, -0.225, -0.080], Rq: [0.2, 0, 0], Rp: [1, 0, 0.7], L: [0.180, -0.150, -0.070], lk: 0 }, 'x'], [9.5, { R: [0.150, -0.205, -0.070] }], [10, { h: [-0.026, -0.018, 0], b: [-0.06, 0.10, -0.04], n: [-0.26, 0.24, 0], L: [0.120, -0.225, -0.080], Lq: [0.2, 0, 0], Lp: [1, 0, 0.7], R: [0.150, -0.190, -0.050] }, 'x'],
    [10.5, { R: [0.120, -0.175, 0.125], Rq: [0.7, 0.4, 0], Rp: [1, 0.1, 0.8], n: [0.06, 0, 0.08], b: [0.04, 0.06, 0], L: [0.160, -0.180, -0.070], h: [0, -0.014, 0] }],
    [11.05, { R: [0.170, 0.060, -0.200], Rq: [0.1, 0.1, 0], Rp: [0.8, -0.8, 0.4], n: [0.02, -0.12, 0], b: [0.04, 0, 0], h: [0, -0.012, 0], lk: 0 }, 'x'], [11.4, { R: [0.170, 0.050, -0.200], n: [0.02, -0.12, 0] }],
    // two breaths
    [11.7, { b: [0.14, 0, 0], n: [0.08, 0, 0], h: [0, -0.004, 0], R: [0.040, 0.080, -0.190], L: [0.045, 0.060, -0.185], Lq: [0.4, 0.2, 0], Rq: [0.4, 0.2, 0], Lp: [1, -0.6, 0.1], Rp: [1, -0.6, 0.1], s: [0.016, 0.016] }], [12.1, { b: [-0.16, 0, 0], n: [-0.02, 0, 0], h: [0, -0.030, 0.010], s: [0, 0] }], [12.65, { b: [0.14, 0, 0], n: [0.08, 0, 0], h: [0, -0.004, 0], s: [0.020, 0.020] }], [13.1, { b: [-0.20, 0, 0], n: [-0.02, 0, 0], h: [0, -0.036, 0.012], s: [0, 0] }], [13.6, { b: [0.02, 0, 0], n: [-0.16, 0, 0], h: [0, -0.014, 0], R: [0.035, -0.020, -0.215], L: [0.045, 0.020, -0.215] }],
    [14, { R: [0.080, -0.050, -0.205], L: [0.075, 0.020, -0.215], b: [0.02, 0, 0], n: [-0.16, 0, 0] }, 'x'], [14.4, { R: [0.070, -0.040, -0.205], L: [0.060, 0.020, -0.205], n: [-0.06, 0, 0] }],
    // for you
    [15, { h: [-0.012, -0.016, -0.030], r: [-0.05, 0, 0], b: [-0.08, 0.12, -0.03], n: [0.06, -0.08, -0.16], R: [0.235, -0.010, -0.235], Rq: [-0.3, 0, 0], Rp: [0.8, -0.8, 0.3], L: [0.110, -0.110, 0.070], Lq: [0.8, 0.5, 0], Lp: [1, 0, 0.7], lk: 1 }, 'x'], [16.4, { h: [-0.012, -0.016, -0.032], r: [-0.05, 0, 0], b: [-0.09, 0.12, -0.03], n: [0.06, -0.08, -0.20], R: [0.235, -0.004, -0.237], Rq: [-0.3, 0, 0], Rp: [0.8, -0.8, 0.3], L: [0.110, -0.110, 0.070], Lq: [0.8, 0.5, 0], Lp: [1, 0, 0.7], lk: 1, g: [0, 0, 0, 0] }],
    // round under its arm
    [17.1, { R: [0.130, 0.290, -0.150], Rq: [0, 0.2, 0], Rp: [0.9, -0.5, 0.2], h: [0, -0.012, 0], r: [0, 0, 0], b: [0.06, 0, -0.06], n: [0.20, -0.05, 0], lk: 0, L: [0.220, -0.100, 0.000], Lq: [0.8, -0.3, 0], Lp: [0.8, -0.5, 0.6], g: [0.75, 0, 0, 0] }], [18.0, { g: [2.2, 0, 0, 0], h: [0, 0.000, 0] }], [19.0, { g: [4.1, 0, 0, 0] }], [20.1, { g: [TAU, 0, 0, 0], R: [0.130, 0.280, -0.150], Rq: [0, 0.2, 0], Rp: [0.9, -0.5, 0.2], b: [0.06, 0, -0.06], n: [0.18, 0, 0], h: [0, -0.014, 0], L: [0.240, -0.090, -0.020] }],
    // right, left, and gone
    [21, { h: [0.070, -0.024, 0], b: [0.04, 0, 0.12], n: [0.14, -0.20, -0.08], R: [0.255, 0.140, -0.130], L: [0.200, -0.120, -0.040] }], [21.9, { h: [-0.060, -0.024, 0], b: [0.04, 0.05, -0.10], n: [0.12, 0.10, 0.08], R: [0.020, 0.150, -0.230], Rq: [0, 0, 0], L: [0.220, -0.110, -0.030], Lp: [0.8, -0.5, 0.6] }], [22.2, { R: [0.040, 0.100, -0.230], n: [0.06, 0, 0.05] }, 'x'], [22.5, { h: [-0.050, -0.040, 0], n: [0.20, 0, 0], b: [0, 0, 0] }],
    [23.1, { h: [-0.040, 0.022, -0.030], r: [-0.06, 0, 0], b: [0.00, 0.10, 0.02], n: [0.42, 0, 0], R: [0.120, 0.345, -0.160], Rq: [-0.2, 0, 0], Rp: [0.9, -0.5, 0.1], L: [0.200, -0.130, 0.040], Lq: [0.8, -0.4, 0], s: [0, 0.020] }], [25.4, { h: [-0.036, 0.036, -0.050], r: [-0.10, 0, 0], b: [-0.02, 0.14, 0.04], n: [0.46, 0, 0], R: [0.115, 0.350, -0.185], s: [0, 0.040], L: [0.200, -0.130, 0.040], Rq: [-0.2, 0, 0], Rp: [0.9, -0.5, 0.1] }],
    [26, { h: [-0.010, -0.030, 0], r: [0, 0, 0], b: [0.02, 0, 0], n: [0.24, 0, 0], R: [0.090, 0.310, -0.110], Rq: [-0.2, 0, 0], s: [0, 0] }, 'x'], [26.4, { h: [-0.010, -0.022, 0], n: [0.10, 0, 0.05], R: [0.090, 0.300, -0.115] }],
    // it rolls down into the arms
    [26.95, { h: [0.045, -0.030, 0], b: [-0.02, 0, 0.05], n: [-0.06, 0, 0], R: [0.020, 0.010, -0.215], L: [0.020, -0.020, -0.215], Lq: [0.8, 0, 0], Rq: [0.8, 0, 0], Lp: [1, -0.2, 0.1], Rp: [1, -0.2, 0.1] }], [28, { h: [-0.030, -0.040, 0.010], b: [-0.14, 0, -0.03], n: [-0.20, 0, 0], R: [0.010, 0.010, -0.195], L: [0.010, -0.010, -0.195] }],
    [28.95, { h: [0, -0.030, 0.012], r: [-0.04, 0, 0], b: [-0.18, 0, 0], n: [-0.42, 0, 0.06], ...CROSS, s: [0.012, 0.012], lk: 0 }], [30.4, { h: [0, -0.024, 0.012], r: [-0.04, 0, 0], b: [-0.15, 0, 0], n: [-0.40, 0, 0.08], ...CROSS, s: [0.016, 0.016] }],
    [31.1, { h: [0.030, -0.022, 0], r: [0, 0, 0], b: [0, 0, 0.05], n: [-0.02, 0, -0.08], L: CROSS.L, Lq: CROSS.Lq, Lp: CROSS.Lp, R: [0.180, -0.040, -0.180], Rq: [-0.9, 0, 0], Rp: [0.7, -0.8, 0.4], s: [0, 0], lk: 0.7 }],
    [31.6, { R: [0.215, 0.210, -0.110], Rq: [-0.4, -0.1, 0], L: [0.080, -0.090, -0.150] }], [32.3, { h: [-0.020, -0.022, 0], b: [0.02, 0, -0.04], n: [0.04, 0, 0.10], R: [0.215, 0.215, -0.110], Rq: [-0.4, -0.1, 0], Rp: [0.7, -0.8, 0.4], L: [0.165, -0.190, -0.070], Lq: [-0.4, 0, 0], Lp: [0.6, -0.6, 0.7], lk: 0.8 }], [32.55, { R: [0.215, 0.180, -0.110] }],
    [33, { g: [TAU, 0, 0, 0], h: [0, -0.022, 0], r: [0, 0, 0], b: [0, 0, 0], n: [0.02, 0, 0], L: [0.170, -0.200, -0.070], R: [0.170, -0.200, -0.070], Lq: [-0.6, 0, 0], Rq: [-0.6, 0, 0], Lp: [0.6, -0.6, 0.7], Rp: [0.6, -0.6, 0.7], lk: 0.5, s: [0, 0], kn: [0.15, 0.15], ku: [0, 0] }],
    ft('L', 33, -V1, 0, 0, 0, TAU + 0.14), ft('R', 33, V1, 0, 0, 0, TAU - 0.14),
  ],
  pre(b, spb, bounce) {
    live(b, 32, 1);
    const w = win(4.6, 5.3, 8.4, 8.9, b), q = (b - 5) * PI;                       // hips R L R L, and the hands trail behind
    if (w > 0) { const x = cos(q), y = sin(q - 0.6); add('h', 0, 0.072 * x * w); add('h', 1, 0.014 * cos(q * 2) * w * bounce); add('r', 2, -0.15 * x * w); add('r', 1, 0.12 * y * w); add('b', 2, 0.23 * x * w); add('b', 1, -0.14 * y * w); add('n', 2, -0.18 * cos(q - 0.5) * w); add('L', 0, -0.055 * y * w); add('R', 0, 0.055 * y * w); add('Lq', 2, 0.45 * y * w); add('Rq', 2, -0.45 * y * w); add('L', 1, 0.095 * x * w); add('R', 1, -0.095 * x * w); add('L', 2, -0.05 * y * w); add('R', 2, 0.05 * y * w); }
    const m = win(1, 1.6, 4.2, 4.8, b), z = (b - 1) * PI; add('b', 0, 0.13 * m * sin(z)); add('n', 0, 0.10 * m * sin(z - 0.9)); add('r', 0, -0.07 * m * sin(z + 0.7)); add('L', 1, 0.030 * m * sin(z - 1.2)); add('R', 1, 0.030 * m * sin(z - 1.9)); add('Lq', 1, 0.30 * m * sin(z - 0.4)); add('Rq', 1, 0.30 * m * sin(z - 1.1));      // a wave through the chest
    const knee = (n, k) => add('h', 1, -k * bounce * hit(b, n, 0.35, 0.6)); for (const n of [9, 10, 21, 22, 27, 28, 32]) knee(n, 0.012); for (const n of [17.8, 18.7, 19.5]) knee(n, 0.010);
    const r = win(26.6, 27.0, 28.5, 28.95, b);                                     // the forearms roll round each other, twice
    if (r > 0) { const t = (b - 26.95) * TAU, d = mix(0.075, 0.045, ss(27, 28.8, b)); for (const [S, p] of [['L', 0], ['R', PI]]) { add(S, 1, d * sin(t + p) * r); add(S, 2, d * cos(t + p) * r); } }
    if (b > 22.7 && b < 26) { const t = win(22.8, 23.2, 25.5, 25.9, b); V[O.Lt] += -0.45 * t; V[O.Rf + 1] += 0.085 * t; V[O.Rf + 2] += 0.110 * t; V[O.Rf] += -0.01 * t; V[O.Rt] += -0.75 * t; add('Rq', 2, 0.06 * t * sin((b - 23) * TAU)); }        // on the toes of one foot
    if (b > 31.5 && b < 32.7) { const t = win(31.55, 31.75, 32.35, 32.65, b); add('Rq', 2, 0.42 * t * sin((b - 31.6) * TAU * 2)); add('R', 0, 0.022 * t * sin((b - 31.6) * TAU * 2)); }
  },
  post(b) {
    // both hands to the mouth with it, and a knot
    const w = win(11.45, 11.75, 13.25, 13.55, b);
    if (w > 0) { headAt(HH); const f = FT.lips - 0.045 * SC; P.qRot(HH.q, 0, 0.022, -0.034, f, v0); const x = HH.p[0] + v0[0], y = HH.p[1] + v0[1], z = HH.p[2] + v0[2]; P.qRot(HH.q, 0, -0.026, -0.026, f - 0.005, v0); const X = HH.p[0] + v0[0], Y = HH.p[1] + v0[1], Z = HH.p[2] + v0[2]; grip(1, x, y, z, -0.35, 0.80, 0.25, w, 0.5, -1.4, 0.1); grip(-1, X, Y, Z, 0.35, 0.80, 0.25, w, 0.5, -1.4, 0.1); }
  },
  gaze: (b) => (b > 22.3 && b < 26.2 ? [0.1, 2.6, -0.4] : b > 13.4 && b < 14.6 ? [0, 1.1, -0.6] : b > 17 && b < 20 ? null : null),
  face: [[1, 'warm'], [5, 'bliss'], [8.8, 'brow'], [10.9, 'grin'], [11.65, 'ooh'], [11.95, 'puff'], [12.55, 'ooh'], [12.95, 'puff'], [13.5, 'strain'], [14.2, 'smile'], [15, 'warm'], [17, 'smile'], [22.15, 'ooh'], [25.9, 'sad'], [28, 'calm'], [29, 'bliss'], [31, 'warm'], [32, 'smile']],
  faceOf: { lala: [[1, 'warm'], [5, 'bliss'], [8.8, 'brow'], [10.9, 'grin'], [11.65, 'ooh'], [11.95, 'puff'], [12.55, 'ooh'], [12.95, 'puff'], [13.5, 'strain'], [14.2, 'grin'], [15, 'warm'], [17, 'grin'], [22.15, 'ooh'], [25.9, 'worry'], [28, 'calm'], [29, 'bliss'], [31, 'smile'], [32, 'grin']] },
  HR: [[1, 'open'], [8.7, 'flat'], [10.3, 'pinch'], [22.15, 'open'], [25.95, 'fist'], [26.7, 'loose'], [28.6, 'held'], [30.9, 'open'], [31.4, 'open']],
  HL: [[1, 'open'], [8.7, 'flat'], [10.3, 'relax'], [11.5, 'pinch'], [14.5, 'relax'], [16.9, 'open'], [26.6, 'loose'], [28.6, 'held'], [31.4, 'open']],
};

/* ==================================================================================================== ANGELINA's five (CONTRACT9 5) */

const UA = 1.683, MA = 1 / UA;                                   // built on her: metres → body units
/** Palm on something: the hand lies there flat, thumb inwards, fingers forward (stage metres of the dancer). */
const palmOn = (side, x, y, z, w, up = 0) => grip(side, x, y + 0.012 * SC, z, -side, up, 0, w, 0.9, 0.1, 0.5);
/** A point of the head, metres from its joint → stage, in v0. */
const onHead = (x, y, z) => { headAt(HH); P.qRot(HH.q, 0, x, y, z, v0); v0[0] += HH.p[0]; v0[1] += HH.p[1]; v0[2] += HH.p[2]; return v0; };

const QH = new Float32Array(4), QT = new Float32Array(4);
/** Turn a hand all the way: fingers along f, the thumb's side along t (stage directions); the twist goes into the forearm, where it belongs. */
function handTo(side, fx, fy, fz, tx, ty, tz, w) {
  if (w <= 0.001) return; const s = side < 0 ? A.SHL : A.SHR, f = P.frame(); for (let i = 0; i < 12; i++) keep[i] = W[s + i];
  let l = Math.hypot(fx, fy, fz), yx = -fx / l, yy = -fy / l, yz = -fz / l; const d = tx * yx + ty * yy + tz * yz; let zx = -(tx - d * yx), zy = -(ty - d * yy), zz = -(tz - d * yz); l = Math.hypot(zx, zy, zz) || 1; zx /= l; zy /= l; zz /= l;
  const xx = yy * zz - yz * zy, xy = yz * zx - yx * zz, xz = yx * zy - yy * zx, tr = xx + yy + zz, q = QH;
  if (tr > 0) { const r = 0.5 / Math.sqrt(tr + 1); q[3] = 0.25 / r; q[0] = (yz - zy) * r; q[1] = (zx - xz) * r; q[2] = (xy - yx) * r; } else if (xx > yy && xx > zz) { const r = 2 * Math.sqrt(1 + xx - yy - zz); q[3] = (yz - zy) / r; q[0] = 0.25 * r; q[1] = (yx + xy) / r; q[2] = (zx + xz) / r; } else if (yy > zz) { const r = 2 * Math.sqrt(1 + yy - xx - zz); q[3] = (zx - xz) / r; q[0] = (yx + xy) / r; q[1] = 0.25 * r; q[2] = (zy + yz) / r; } else { const r = 2 * Math.sqrt(1 + zz - xx - yy); q[3] = (xy - yx) / r; q[0] = (zx + xz) / r; q[1] = (zy + yz) / r; q[2] = 0.25 * r; }
  P.qMul(QT, 0, f.q, 0, W, s); P.qMul(QT, 0, QT, 0, W, s + 4); QT[0] = -QT[0]; QT[1] = -QT[1]; QT[2] = -QT[2]; P.qMul(QT, 0, QT, 0, q, 0);
  l = Math.hypot(QT[1], QT[3]) || 1; q[0] = q[2] = 0; q[1] = QT[1] / l; q[3] = QT[3] / l; P.qMul(W, s + 4, W, s + 4, q, 0); q[1] = -q[1]; P.qMul(W, s + 8, q, 0, QT, 0); blend(s, w);
}
/** Both hands together at a point of the stage: fingers up and a little towards each other, thumbs to the breast. */
function folded(x, y, z, lean, gap, w) {
  if (w <= 0.001) return; const l = Math.hypot(lean, 1, 0.12), r = 0.088 * SC;
  for (const s of [-1, 1]) {
    const o = s < 0 ? A.SHL : A.SHR; if (w < 1) for (let i = 0; i < 12; i++) both0[i] = W[o + i];
    const fx = -s * lean / l, fy = 1 / l, fz = -0.12 / l; P.armIKRoot(s, x + s * gap * SC - fx * r, y - fy * r, z - fz * r, s, -0.9, 0.05); handTo(s, fx, fy, fz, 0, 0.15, 1, 1);
    if (w < 1) { for (let i = 0; i < 12; i++) keep[i] = both0[i]; blend(o, w); }
  }
}
const both0 = new Float32Array(12);
/** A hand laid somewhere: the palm at a point of the stage, fingers along f, the thumb's side along t, the elbow towards (px out, py, pz). */
function layHand(side, x, y, z, fx, fy, fz, tx, ty, tz, w, px = 0.9, py = -0.5, pz = 0.1) {
  if (w <= 0.001) return; const o = side < 0 ? A.SHL : A.SHR, r = 0.088 * SC / (Math.hypot(fx, fy, fz) || 1); for (let i = 0; i < 12; i++) both0[i] = W[o + i];
  P.armIKRoot(side, x - fx * r, y - fy * r, z - fz * r, side * px, py, pz); handTo(side, fx, fy, fz, tx, ty, tz, 1); for (let i = 0; i < 12; i++) keep[i] = both0[i]; blend(o, w);
}

/* ------------------------------------------------------------------ 16: Bless Your Heart */
const CHINL = [0.030, 0.052, -0.128], CHINR = [0.030, 0.052, -0.128], CHQ = [0.1, 0.10, 0], CHP = [0.70, -1, 0.0];
const SKIRT = { L: [0.285, -0.130, -0.050], R: [0.285, -0.130, -0.050], Lq: [0.2, 0.35, 0], Rq: [0.2, 0.35, 0], Lp: [0.7, -0.35, 1], Rp: [0.7, -0.35, 1] };
const PXB = 0.052;
MOVES.bless = {
  beats: 16, bpm: 100, unit: UA, manner: true,
  shade: 'em_shade_bless',
  keys: [
    ft('L', 1, -PXB, 0, 0, 0, -0.20), ft('R', 1, PXB, 0, 0, 0, 0.20), ft('R', 2.55, PXB, 0, 0, 0, 0.20), ft('R', 2.66, 0.080, 0.030, 0.004, -0.10, 0.10), ft('R', 2.80, 0.100, 0.038, 0.030, -0.25, -0.10), ft('R', 3.15, 0.115, 0.016, 0.110, -0.45, -0.30), ft('R', 3.6, 0.010, 0.034, 0.165, -0.50, -0.20), ft('R', 3.86, -0.062, 0.022, 0.146, -0.54, -0.08), ft('R', 4.0, -0.075, 0, 0.140, -0.55, -0.05), ft('R', 7.95, -0.075, 0, 0.140, -0.55, -0.05), ft('R', 8.25, -0.02, 0.022, 0.120, -0.45, 0), ft('R', 8.6, 0.070, 0.022, 0.040, -0.20, 0.10), ft('R', 8.9, PXB + 0.012, 0, 0, 0, 0.12),
    [4.4, { Lt: [0, -0.20] }], ft('R', 13.4, PXB + 0.012, 0, 0, 0, 0.12), ft('R', 13.75, PXB + 0.012, 0, 0, -0.42, 0.12), ft('L', 13.4, -PXB, 0, 0, 0, -0.20), ft('L', 13.75, -PXB, 0, 0, -0.42, -0.20), ft('L', 15.85, -PXB, 0, 0, -0.42, -0.20), ft('L', 16.25, -PXB, 0, 0, 0, -0.20), ft('R', 15.85, PXB + 0.012, 0, 0, -0.42, 0.12), ft('R', 16.25, PXB + 0.012, 0, 0, 0, 0.12), ft('R', 16.4, PXB + 0.012, 0, 0, 0, 0.12), ft('R', 16.6, PXB + 0.006, 0.02, 0, -0.2, 0.16), ft('R', 16.8, PXB, 0, 0, 0, 0.20),
    [1, { h: [0.024, -0.012, 0], r: [0, 0, -0.03], b: [-0.02, 0, -0.03], n: [0.06, 0, 0.20], L: CHINL, R: CHINR, Lq: CHQ, Rq: CHQ, Lp: CHP, Rp: CHP, lk: 0.6, s: [0.014, 0.014], kn: [-0.12, -0.12], ku: [0, 0] }],
    [1.5, { h: [0, -0.024, 0] }], [2, { h: [-0.024, -0.012, 0], r: [0, 0, 0.03], b: [-0.02, 0, 0.03], n: [0.06, 0, -0.20], lk: 0.6 }], [2.45, { L: CHINL, R: CHINR, Lq: CHQ, Rq: CHQ, Lp: CHP, Rp: CHP, s: [0.014, 0.014], h: [-0.030, -0.018, 0], kn: [-0.12, -0.12] }],
    // the skirt that is not there
    [3.1, { h: [-0.044, -0.016, 0.010], b: [0.04, 0, 0], n: [-0.06, 0, -0.06], L: [0.190, -0.130, -0.110], R: [0.190, -0.130, -0.110], Lp: [0.8, -0.4, 0.7], Rp: [0.8, -0.4, 0.7], s: [0, 0], lk: 0.5 }],
    [4.0, { h: [-0.040, -0.022, 0.018], r: [0, 0, 0], b: [0.05, 0, 0], n: [-0.14, 0, 0.06], ...SKIRT, L: [0.225, -0.195, -0.030], R: [0.225, -0.195, -0.030], lk: 0.5, kn: [0.25, 0.25] }],
    [5.05, { h: [-0.034, -0.150, 0.030], r: [-0.10, 0, 0], b: [-0.10, 0, 0], n: [-0.14, 0, 0], ...SKIRT, lk: 0.2, kn: [0.85, 0.85] }, 'x'], [5.75, { h: [-0.034, -0.164, 0.032], r: [-0.16, 0, 0], b: [-0.24, 0, 0], n: [-0.42, 0, 0.05], lk: 0 }],
    [7.25, { h: [-0.034, -0.164, 0.032], r: [-0.16, 0, 0], b: [-0.24, 0, 0], n: [-0.42, 0, 0.05], ...SKIRT, kn: [0.85, 0.85], lk: 0 }],
    [8.05, { h: [-0.030, -0.024, 0.014], r: [0, 0, 0], b: [0.03, 0, 0], n: [0.08, 0, 0.12], L: [0.225, -0.185, -0.040], R: [0.225, -0.185, -0.040], kn: [0.10, 0.10], lk: 0.7 }],
    // hello, hello
    [8.95, { h: [0.036, -0.010, 0], r: [0, 0, -0.04], b: [0.03, 0, -0.06], n: [-0.02, 0, 0.18], R: [0.190, 0.150, -0.130], Rq: [-0.35, -0.1, 0], Rp: [0.6, -1, 0.3], L: [0.020, -0.040, -0.150], Lq: [0.3, 0.1, 0], Lp: [1, -0.4, 0.2], lk: 0.8, kn: [-0.05, -0.05] }],
    [9.35, { n: [-0.12, 0, 0.20] }], [9.8, { n: [0.04, 0, 0.18] }], [10.7, { R: [0.195, 0.152, -0.130], h: [0.036, -0.012, 0], b: [0.03, 0, -0.06], n: [0.04, 0, 0.18], lk: 0.8 }],
    [11.4, { h: [0.034, -0.014, 0], R: [0.190, 0.120, -0.130], n: [0.03, 0.10, 0.10], lk: 0.25 }], [11.62, { n: [0.02, 0.10, 0.06], b: [0.02, 0.03, -0.05], R: [0.186, 0.110, -0.130], h: [0.034, -0.014, 0], Rq: [-0.35, -0.1, 0], r: [0, 0, -0.04], lk: 0 }],
    // is there somebody
    [12, { h: [0.030, -0.018, 0], b: [0.00, 0.36, -0.03], r: [0, 0.10, -0.03], n: [-0.10, 0.95, 0.04], R: [0.120, 0.060, -0.150], Rq: [0.1, 0, 0], L: [0.020, -0.040, -0.150], Lq: [0.3, 0.1, 0], Lp: [1, -0.4, 0.2], s: [0.022, 0.022] }, 'x'], [12.5, { b: [0.00, 0.36, -0.03], n: [-0.14, 0.98, 0.04], r: [0, 0.10, -0.03], s: [0.022, 0.022] }],
    [13, { h: [-0.030, -0.014, 0], b: [0.04, 0, 0.04], r: [0, 0, 0.03], n: [0.08, 0, -0.10], R: [0.010, 0.032, -0.128], Rq: [0.2, 0.25, 0], Rp: [1, -0.5, 0.1], s: [0.020, 0.020], lk: 0.6 }], [13.35, { b: [-0.05, 0, 0.04], n: [-0.04, 0, -0.12], s: [0, 0], R: [0.010, 0.030, -0.130], L: [0.020, -0.040, -0.150], lk: 0.8 }],
    // and one for you
    [13.7, { h: [-0.012, -0.004, 0.006], r: [0, 0, 0], b: [0.05, 0, 0], n: [0.06, 0, 0], R: [0.040, 0.105, -0.176], Rq: [-0.5, -0.1, 0], Rp: [0.8, -0.9, 0.1], lk: 1 }], [14, { h: [0, 0.024, -0.020], b: [-0.13, 0, 0], n: [0.14, 0, 0.06], R: [0.070, 0.110, -0.215], Rq: [-1.5, -0.25, 0] }, 'x'], [14.55, { R: [0.115, 0.085, -0.275], Rq: [-1.5, -0.35, 0], h: [0, 0.026, -0.024], b: [-0.14, 0, 0], n: [0.14, 0, 0.06], L: [0.040, -0.060, -0.140], Lq: [0.3, 0.1, 0], Lp: [1, -0.4, 0.2], lk: 1 }],
    // the same sweet face
    [15, { h: [0.010, 0.024, -0.004], r: [0, 0, 0], b: [0.02, 0, 0.04], n: [0.02, 0, 0.26], L: [0.030, 0.056, -0.132], R: [0.030, 0.056, -0.132], Lq: CHQ, Rq: CHQ, Lp: CHP, Rp: CHP, lk: 0.8, s: [0.024, 0.024], kn: [-0.10, -0.10] }, 'x'], [15.85, { h: [0.010, 0.024, -0.004], b: [0.02, 0, 0.04], n: [0.02, 0, 0.26], L: [0.030, 0.056, -0.132], R: [0.030, 0.056, -0.132], lk: 0.8, s: [0.024, 0.024], kn: [-0.10, -0.10], r: [0, 0, 0] }], [16.3, { h: [0.006, -0.026, 0], n: [-0.02, 0, 0.06], s: [0.014, 0.014] }],
  ],
  pre(b, spb, bounce) {
    live(b, 16, 0.6 * (1 - win(4.9, 5.1, 7.2, 7.6, b)));
    const w = win(8.8, 9.0, 10.6, 11.6, b); add('Rq', 2, 0.10 * w * sin((b - 9) * TAU)); add('h', 1, -0.010 * bounce * (hit(b, 9, 0.2) + hit(b, 10, 0.2) + hit(b, 13, 0.2)));
  },
  post(b) {
    const m = win(13.42, 13.74, 14.55, 14.95, b); if (m > 0) { const u = ss(13.86, 14.08, b), v = ss(14.05, 14.6, b), k = SC; onHead((0.008 + 0.055 * u + 0.03 * v) * k, (-0.030 - 0.040 * u - 0.02 * v) * k, FT.lips - (0.030 + 0.150 * u + 0.05 * v) * k); layHand(1, v0[0], v0[1], v0[2], mix(-0.45, 0.05, u), mix(0.9, 0.22, u), mix(-0.05, -1, u), 1, 0.1, 0, m, 0.7, -0.8, 0.2); }
    const w = b < 4 ? 1 - ss(2.45, 2.85, b) : win(14.62, 14.97, 15.9, 16.4, b) + ss(16.0, 16.45, b) * (b > 16 ? 1 : 0); onHead(0, -0.118 * SC, -0.092 * SC); folded(v0[0], v0[1], v0[2], 0.55, 0.030, Math.min(1, w));
  },
  gaze: (b) => (b > 11.25 && b < 11.95 ? [-3, 1.4, -0.8] : b >= 11.95 && b < 12.8 ? [-1.6, 0.5, 2.2] : b > 15.05 && b < 15.9 ? null : null),
  face: [[1, 'sweet'], [2.6, 'warm'], [5.2, 'bliss'], [7.7, 'sweet'], [9, 'beam'], [11.2, 'sideeye'], [12, 'brow'], [12.7, 'warm'], [13.1, 'bliss'], [13.55, 'smooch'], [14.2, 'wink'], [14.75, 'sweet']],
  faceOf: { tendha: [[1, 'smug'], [5.2, 'calm'], [7.7, 'smug'], [9, 'warm'], [11.2, 'sideeye'], [12, 'brow'], [12.7, 'smug'], [13.55, 'smooch'], [14.2, 'wink'], [14.75, 'smug']], casey: [[1, 'warm'], [5.2, 'calm'], [7.7, 'sorryish'], [9, 'smile'], [11.2, 'worry'], [12, 'worry'], [12.7, 'calm'], [13.55, 'smooch'], [14.3, 'smile'], [15, 'warm']] },
  HR: [[1, 'relax'], [2.8, 'pinch'], [8.4, 'open'], [9.0, 'flat'], [9.25, 'loose'], [9.5, 'flat'], [9.75, 'loose'], [10.0, 'flat'], [10.25, 'loose'], [10.5, 'flat'], [10.8, 'loose'], [11.2, 'open'], [12, 'loose'], [12.7, 'flat'], [13.45, 'flat'], [14.8, 'relax']],
  HL: [[1, 'relax'], [2.8, 'pinch'], [8.4, 'relax']],
};
/** Her shadow: which moment of the dance it is in, how far it has sunk into the floor, and what grows on its head. */
export function blessShade(b, o) {
  o.b = b < 7.5 ? b : b < 8.45 ? 7.4 : b < 8.95 ? mix(7.4, 8.95, ss(8.45, 8.95, b)) : b; o.beck = win(9.55, 9.85, 11.45, 11.8, b);
  o.sink = 1 - ss(4.45, 4.95, b) * (1 - ss(16.15, 16.85, b));
  const pop = (a, z0, z1) => { const u = (b - a) / 0.14; return b < a ? 0 : (u < 1 ? u * (2 - u) * 1.0 : 1) + 0.28 * Math.exp(-(b - a) * 5) * sin(Math.min(1, u) * PI * 0.5 + (b - a) * 16) * (u > 0.5 ? 1 : 0) - ss(z0, z1, b); };
  o.horns = Math.max(0, b < 13 ? pop(6.95, 11.70, 11.92) : pop(14.96, 16.05, 16.45));
  return o;
}

/* ------------------------------------------------------------------ 17: Bedside Manner */
export const BED = { h: 0.80, z: -0.455 };                       // the table's top and its middle, metres
/** The blows: beat, side, how deep the pillow is afterwards. */
export const BLOWS = [[12, 1, 0.07, 0], [13, -1, -0.09, -0.02], [13.5, 1, 0.09, 0.02], [14, 1, 0.02, 0.01]];
/** Where the pillow lies when it is on the table (or, without a table, on the left arm): x y z of its underside, and a small turn. */
export function pillowBed(b, small, o) { o.x = 0; o.y = small ? 0.98 : BED.h; o.z = small ? -0.30 : BED.z; if (!small) o.y += tableHop(b); return o; }
export function tableHop(b) { let y = 0; for (const [n, , ,] of BLOWS) { const u = (b - n) / 0.36; if (u > 0 && u < 1) y += (n === 14 ? 0.034 : 0.024) * 4 * u * (1 - u); } return y; }
const PB = {};
const HUG = { L: [0.020, -0.050, -0.190], R: [0.020, 0.010, -0.205], Lq: [0.3, 0.3, 0], Rq: [0.3, 0.3, 0], Lp: [1, -0.5, 0.2], Rp: [1, -0.3, 0.2] };
const SOFTB = { L: [0.070, -0.110, -0.170], R: [0.070, -0.110, -0.170], Lq: [0.4, 0.1, 0], Rq: [0.4, 0.1, 0], Lp: [0.9, -0.3, 0.6], Rp: [0.9, -0.3, 0.6] };
MOVES.bedside = {
  beats: 16, bpm: 96, unit: UA, manner: true,
  keys: [
    ...feet({ L: [-0.060, 0.045, 0.14], R: [0.060, 0.045, -0.14] }, [['R', 2.35, 2.75, 0.060, -0.010, -0.14, 0.035], ['L', 2.7, 3.1, -0.060, -0.010, 0.14, 0.035], ['R', 10.45, 10.95, 0.100, 0.150, -0.45, 0.045], ['R', 15.6, 16.0, 0.060, 0.045, -0.14, 0.045], ['L', 15.95, 16.35, -0.060, 0.045, 0.14, 0.035]]),
    [1, { h: [0.026, -0.014, 0.040], r: [0, 0, -0.03], b: [0.06, 0, -0.07], n: [-0.10, 0.06, 0.46], ...HUG, lk: 0, s: [0.012, 0.012], kn: [0.12, 0.12] }],
    [2, { h: [-0.026, -0.014, 0.040], r: [0, 0, 0.03], b: [0.06, 0, 0.07], n: [-0.10, 0.06, 0.40] }], [2.35, { ...HUG, b: [0.03, 0, 0.03], n: [-0.14, 0, 0.16], s: [0.012, 0.012] }],
    // down it goes, and a stroke for each side
    [2.95, { h: [0, -0.022, 0.010], r: [-0.10, 0, 0], b: [-0.26, 0, 0], n: [-0.10, 0, 0], ...SOFTB, s: [0, 0], lk: 0 }], [3.5, { h: [0.014, -0.022, 0.006], b: [-0.24, -0.06, -0.06], n: [-0.10, -0.08, 0.08] }], [4.1, { h: [-0.014, -0.022, 0.006], b: [-0.24, 0.06, 0.06], n: [-0.10, 0.08, -0.08] }],
    [5, { h: [0, -0.026, 0.006], b: [-0.24, 0, 0], n: [-0.14, 0, 0.05], r: [-0.10, 0, 0] }], [6, { h: [0, -0.026, 0.006], b: [-0.22, 0, 0], n: [-0.14, 0, -0.05], r: [-0.10, 0, 0], ...SOFTB }],
    // hush
    [6.9, { h: [0.010, -0.016, 0.006], r: [0, 0, 0], b: [-0.05, 0.02, -0.04], n: [0.02, 0, 0.12], R: [0.010, 0.060, -0.170], Rq: [-0.15, -0.20, 0.55], Rp: [0.35, -1, 0.05], L: [0.070, -0.110, -0.170], lk: 0.6, s: [0.014, 0.014] }, 'x'], [7.65, { h: [0.010, -0.016, 0.006], b: [-0.06, 0.02, -0.04], n: [0.02, 0, 0.12], R: [0.010, 0.060, -0.170], Rq: [-0.15, -0.20, 0.55], Rp: [0.35, -1, 0.05], lk: 0.6, s: [0.014, 0.014] }],
    [8.1, { h: [-0.012, -0.012, 0.010], b: [0.05, 0, 0.03], n: [-0.10, 0, -0.18], R: [0.004, -0.045, -0.140], L: [0.004, -0.055, -0.128], Rq: [0.2, 0.2, 0], Lq: [0.2, 0.2, 0], Rp: [1, -0.4, 0.3], Lp: [1, -0.4, 0.3], s: [0.024, 0.024], lk: 0 }], [8.6, { b: [-0.02, 0, 0.03], n: [-0.14, 0, -0.18], s: [0, 0], h: [-0.012, -0.020, 0.010] }],
    // nobody? nobody
    [9, { h: [0, -0.014, 0.010], b: [0, 0.14, 0], n: [0.02, 0.62, 0.02], r: [0, 0, 0] }, 'x'], [9.6, { b: [0, 0.14, 0], n: [0.02, 0.66, 0.02], L: [0.004, -0.055, -0.128], Lq: [0.2, 0.2, 0], Lp: [1, -0.4, 0.3], R: [0.004, -0.045, -0.140], Rq: [0.2, 0.2, 0], Rp: [1, -0.4, 0.3] }],
    [10, { b: [0, -0.14, 0], n: [0.02, -0.62, -0.02], L: [0.030, 0.230, -0.150], Lq: [0.9, 0, 0], Lp: [1, -0.1, 0.1], R: [0.050, -0.060, -0.140] }, 'x'], [10.35, { b: [0, -0.14, 0], n: [0.02, -0.66, -0.02], L: [0.030, 0.230, -0.150], Lq: [0.9, 0, 0], Lp: [1, -0.1, 0.1], h: [0, -0.014, 0.010], r: [0, 0, 0] }],
    // ...
    [11, { h: [0.036, -0.070, 0.055], r: [0, -0.30, 0], b: [0.02, -0.42, -0.04], n: [-0.10, 0.60, 0], R: [0.225, 0.150, 0.080], Rq: [0.6, 0, 0], Rp: [1, 0.35, 0.7], L: [0.110, -0.020, -0.250], Lq: [0.5, 0, 0], Lp: [0.9, -0.8, 0.3], s: [0.020, 0.036], lk: 0, kn: [0.35, 0.30] }], [11.7, { h: [0.040, -0.082, 0.062], b: [0.03, -0.50, -0.05], n: [-0.10, 0.68, 0], R: [0.230, 0.185, 0.090], r: [0, -0.34, 0], kn: [0.35, 0.30], L: [0.110, -0.020, -0.250], s: [0.020, 0.040] }],
    [12, { h: [-0.010, -0.060, -0.045], r: [-0.12, 0.16, 0], b: [-0.44, 0.34, 0], n: [-0.06, -0.10, 0], R: [-0.050, -0.110, -0.260], Rq: [0.8, 0, 0], Rp: [0.9, 0.1, 0.4], L: [0.150, -0.050, -0.040], Lq: [0.4, 0, 0], Lp: [0.8, 0.2, 1], s: [0, 0.010] }, 'x'],
    [12.30, { b: [-0.40, 0.30, 0], h: [-0.006, -0.062, -0.040], R: [0.020, -0.070, -0.230] }], [12.68, { h: [0.012, -0.030, 0.012], b: [-0.02, 0.36, 0.05], r: [0, 0.10, 0], n: [-0.06, -0.20, 0], L: [0.215, 0.215, 0.010], Lq: [0.6, 0, 0], Lp: [1, 0.35, 0.6], R: [0.130, 0.010, -0.170] }],
    [13, { h: [0.010, -0.066, -0.040], r: [-0.12, -0.10, 0], b: [-0.46, -0.26, 0], n: [-0.06, 0.10, 0], L: [-0.030, -0.110, -0.250], Lq: [0.8, 0, 0], Lp: [0.9, 0.1, 0.4], R: [0.150, 0.010, -0.060] }, 'x'], [13.25, { h: [0, -0.036, 0], b: [-0.12, -0.24, -0.04], R: [0.215, 0.205, 0.000], Rp: [1, 0.35, 0.6] }],
    [13.5, { h: [-0.010, -0.070, -0.045], r: [-0.12, 0.14, 0], b: [-0.48, 0.30, 0], n: [-0.06, -0.10, 0], R: [-0.040, -0.110, -0.260], L: [0.150, -0.010, -0.060] }, 'x'],
    [13.78, { h: [0, -0.030, 0.010], r: [0, 0, 0], b: [0.05, -0.10, 0], n: [0.05, 0, 0], R: [0.110, 0.220, -0.090], Rq: [0.6, 0.4, 0], Rp: [0.9, 0.4, -0.2], L: [0.140, 0.040, -0.120] }],
    [14, { h: [0.006, -0.125, -0.010], r: [-0.34, 0.05, 0], b: [-0.70, 0.18, 0.05], n: [-0.18, 0, 0], R: [0.030, 0.060, -0.150], Rq: [0.6, 0.6, 0], Rp: [0.5, -0.8, -0.8], L: [0.200, -0.060, -0.100], Lp: [1, 0.1, 0.4], kn: [0.40, 0.40], lk: 0 }, 'x'],
    [14.6, { h: [0.004, -0.115, -0.008], r: [-0.32, 0, 0], b: [-0.62, 0, 0], n: [-0.30, 0, 0.03], ...SOFTB, s: [0, 0], kn: [0.35, 0.35] }], [15.1, { b: [-0.58, 0, 0], n: [-0.30, 0, 0.03], s: [0.030, 0.030], br: 1 }], [15.6, { h: [0, -0.090, 0], r: [-0.26, 0, 0], b: [-0.55, 0, 0], n: [-0.28, 0, 0.03], s: [0, 0], ...SOFTB, br: -0.6 }],
    [16, { h: [0, -0.016, 0.030], r: [0, 0, 0], b: [0.05, 0, 0], n: [0.04, 0, 0.24], L: [0.110, -0.030, -0.215], R: [0.110, -0.010, -0.215], Lq: [0.4, 0, 0], Rq: [0.4, 0, 0], Lp: [1, -0.4, 0.3], Rp: [1, -0.4, 0.3], lk: 0.9, s: [0.018, 0.018], kn: [0.12, 0.12], br: 0 }, 'x'], [16.45, { ...HUG, L: [0.040, -0.040, -0.200], R: [0.040, 0.010, -0.205], n: [-0.06, 0, 0.36], lk: 0.4, h: [0.010, -0.020, 0.040] }],
  ],
  pre(b, spb, bounce) {
    live(b, 16, 0.6);
    for (const n of [5, 6]) { const e = hit(b, n, 0.2, 0.4); add('h', 1, -0.008 * e * bounce); add('n', 0, -0.06 * e); }
    if (E.nt) { const w = win(2.6, 3.0, 15.6, 16, b); V[O.b] *= 1 - 0.55 * w; V[O.r] *= 1 - 0.6 * w; }                      // nothing to lean over
  },
  post(b) {
    const q = pillowBed(b, E.nt, PB), k = SC, top = pillowTop(b), y = (q.y + top) * k, z = q.z * k;
    const on = (side, x, dy, dz, w) => { if (w > 0) palmOn(side, (q.x + x) * k, y + dy * k, z + dz * k, w); };
    // held like a child: one arm under it, the other hand on its back
    { const w = b < 9 ? 1 - ss(2.35, 2.72, b) : ss(15.88, 16.02, b); if (w > 0) { fromChest(-0.035 * MA, 0.100 * MA, -0.262 * MA); layHand(1, v0[0], v0[1], v0[2], -0.9, 0.34, 0.10, 0.2, 0.95, 0, w, 1, -0.35, 0.1); fromChest(-0.03 * MA, -0.088 * MA, -0.200 * MA); layHand(-1, v0[0], v0[1], v0[2], 0.95, -0.22, -0.05, 0, 0.1, -1, w, 0.9, -0.7, 0.2); } }
    if (!E.nt) {
      // laid down with both hands, stroked, tucked in, patted
      const l = win(2.6, 2.95, 6.35, 6.75, b), pat = (n) => 0.085 * (1 - ss(0, 0.30, abs(b - n))), st = (b - 3.0);
      const sr = win(3.05, 3.2, 3.55, 3.75, b), sl = win(3.6, 3.75, 4.15, 4.35, b), up = win(4.35, 4.6, 6.2, 6.4, b);
      on(1, mix(0.155, 0.09, ss(3, 3.3, b)) + 0.07 * sr * sin((b - 3.15) * PI * 2), 0.012 + 0.05 * (1 - sr) * ss(3.05, 3.3, b) * (1 - up) * (1 - ss(4.3, 4.6, b)) + up * (0.075 - pat(5)), 0.02 - 0.03 * up, l);
      on(-1, mix(-0.155, -0.09, ss(3, 3.3, b)) - 0.07 * sl * sin((b - 3.7) * PI * 2), 0.012 + 0.05 * (1 - sl) * ss(3.05, 3.3, b) * (1 - up) * (1 - ss(4.3, 4.6, b)) + up * (0.075 - pat(6)), 0.02 - 0.03 * up, win(2.6, 2.95, 7.65, 7.95, b));
      // both palms on what is left of it
      const p = win(14.35, 14.65, 15.7, 15.95, b); on(1, 0.10, 0.004, 0.03, p); on(-1, -0.10, 0.004, 0.03, p);
    } else { const w = win(2.6, 2.95, 15.65, 16, b); if (w > 0) grip(-1, -0.02 * k, (q.y - 0.035) * k, z, 0, -0.1, -1, w, 1, -0.3, 0.3); const p = win(4.6, 4.9, 6.2, 6.5, b), pat = 0.08 * (1 - Math.max(1 - ss(0, 0.3, abs(b - 5)), 1 - ss(0, 0.3, abs(b - 6)))); on(1, 0.05, 0.01 + pat, 0, p); on(1, 0.05, 0.01, 0.02, win(14.35, 14.65, 15.7, 15.95, b)); }
    // the elbow comes down, fist by the cheek; the other hand holds on to the far end
    { const w = win(13.86, 13.98, 14.26, 14.56, b), dx = 0.055; if (w > 0) { const o = A.SHR; for (let i = 0; i < 12; i++) keep[i] = W[o + i]; P.armIKRoot(1, (dx + 0.075) * k, y + 0.045 * k + C.fore, z + 0.035 * k, 0.35, -1, -0.55, 0.9, 0.2, 0); blend(o, w); } if (!E.nt) on(-1, -0.165, 0.006, 0.03, w); }
    // the fists go where the dents are
    for (const [n, s, x, dz] of BLOWS) { if (n === 14 || (E.nt && s < 0)) continue; const w = win(n - 0.13, n - 0.01, n + 0.09, n + 0.34, b); if (w > 0) grip(s, (q.x + x) * k, (q.y + 0.055) * k, z + dz * k, -s * 0.9, 0.2, -0.2, w, 0.9, 0.2, 0.5); }
    fingerTo(1, 0, 0.010, FT.lips, win(6.55, 6.88, 7.62, 7.95, b));
    const sh = win(9.72, 9.98, 10.3, 10.6, b); if (sh > 0) { onHead(-0.045 * SC, FT.brow[0] + 0.010, FT.brow[1] - 0.030); grip(-1, v0[0], v0[1], v0[2], 0.15, -0.5, -0.8, sh, 1, 0.1, 0.1); }
  },
  gaze: (b) => (b > 2.7 && b < 6.4 ? [0, 0.85, -0.45] : b > 8.95 && b < 9.7 ? [-3, 1.4, -1.2] : b >= 9.95 && b < 10.6 ? [3, 1.4, -1.2] : b > 11 && b < 14.5 ? [0, 0.85, -0.45] : null),
  face: [[1, 'bliss'], [2.6, 'sweet'], [6.6, 'shush'], [7.8, 'bliss'], [8.9, 'sideeye'], [10.7, 'calm'], [11.4, 'focus'], [11.9, 'effort'], [14.6, 'focus'], [15.0, 'calm'], [15.9, 'beam'], [16.6, 'sweet']],
  faceOf: { lala: [[1, 'bliss'], [2.6, 'warm'], [6.6, 'shush'], [7.8, 'bliss'], [8.9, 'sideeye'], [10.7, 'grin'], [11.9, 'yell'], [14.6, 'dizzy'], [15.9, 'grin']], tendha: [[1, 'calm'], [2.6, 'proud'], [6.6, 'shush'], [7.8, 'calm'], [8.9, 'sideeye'], [10.7, 'proud'], [11.9, 'strain'], [14.6, 'calm'], [15.9, 'smug']], casey: [[1, 'bliss'], [2.6, 'warm'], [6.6, 'shush'], [7.8, 'calm'], [8.9, 'sideeye'], [10.7, 'worry'], [11.9, 'yell'], [14.6, 'dizzy'], [15.2, 'sorryish'], [15.9, 'smile'], [16.6, 'bliss']] },
  HR: [[1, 'flat'], [6.5, 'point'], [7.8, 'relax'], [10.6, 'fist'], [14.3, 'flat']],
  HL: [[1, 'flat'], [7.8, 'relax'], [9.7, 'flat'], [10.6, 'fist'], [14.3, 'flat']],
};
/** How high the pillow is right now, metres (full 0.115, flat 0.03). */
export function pillowTop(b) { return b < 12 || b > 15.9 ? 0.105 : b < 14 ? 0.052 : 0.032; }

/* ------------------------------------------------------------------ 18: Halo, Slightly Used */
export const HALO = { r: 0.11, up: 0.070 };
/** Halo and horns, in the space of the head (metres): where it is while nobody holds it, how it leans, and how far the horns are out. fit: a row of FIT; k: how much bigger the dancer is. */
export function haloAt(b, fit, k, o) {
  const c = fit.crown[0] / k, z = fit.crown[1] / k * 0.6 - 0.010, h = fit.horn, bob = 0.006 * sin((b - 1) * TAU);
  o.x = 0; o.y = c + HALO.up + bob; o.z = z; o.rx = 0.06; o.rz = 0; o.inHand = b < 9 ? win(2.92, 3.02, 7.80, 7.96, b) : 0;
  o.hr = b < 12 ? ss(10.80, 10.94, b) : 1 - ss(12.98, 13.18, b); o.hl = win(13.92, 14.04, 15.55, 15.8, b);
  if (b > 8.6 && b < 11) { const w = ss(8.6, 10.6, b); o.rz = w * (0.16 * sin((b - 8.6) * 5.2) - 0.10 * w); o.rx += 0.10 * w * sin((b - 8.6) * 4.1); if (b > 10.45) { const u = c01((b - 10.45) / 0.55); o.rz -= 0.55 * u; } }
  // it slides off to the right and hangs on the horn; then it goes up again as if nothing had happened
  const hx = h[0] / k + 0.004, hy = h[1] / k + 0.016, hz = h[2] / k - 0.004, sw = b > 11 ? 0.34 * Math.exp(-(b - 11) * 2.2) * sin((b - 11) * 9) : 0;
  const hang = b < 12 ? ss(10.62, 11.0, b) ** 2 : 1 - ss(13.10, 13.75, b);
  if (GO) { const w = ss(0, 1, GO.w) * (1 - hang), q = (b - 1) * PI; o.rx -= (0.10 + 0.03 * cos(q * 2)) * w; o.z += 0.012 * w; o.y += 0.004 * w * cos(q * 2 + 0.8); o.rz += (0.05 * sin(q) - Math.max(-0.25, Math.min(0.25, GO.turn * 0.09))) * w; }      // (it comes along a little late)
  if (hang > 0) { o.x = mix(o.x, hx + HALO.r * 0.62, hang); o.y = mix(o.y, hy - HALO.r * 0.74, hang); o.z = mix(o.z, hz, hang); o.rz = mix(o.rz, -0.98 + sw * 0.5, hang); o.rx = mix(o.rx, 0.10, hang); }
  return o;
}
const HA = {}, PRAY = { L: [0.006, 0.000, -0.150], R: [0.006, 0.000, -0.150], Lq: [0.0, -0.75, 0], Rq: [0.0, -0.75, 0], Lp: [1, -0.35, 0.1], Rp: [1, -0.35, 0.1] };
const tip = (b0, b1, b2, p = -0.38) => [[b0, { Lt: [0, 0.10], Rt: [0, -0.10] }], [b1, { Lt: [p, 0.10], Rt: [p, -0.10] }], [b2, { Lt: [0, 0.10], Rt: [0, -0.10] }]];
/* A step to a beat, one foot before the other as on a line. */
const STROLL = treads(16, Array.from({ length: 16 }, (_, i) => [i % 2 ? 'L' : 'R', i + 1, 1.16, 0, 0.35]));
MOVES.halo = {
  beats: 16, bpm: 104, unit: UA, manner: true,
  keys: [
    ...feet({ L: [-0.045, 0, 0.10], R: [0.045, 0, -0.10] }, []), ...tip(1.0, 1.42, 1.95), ...tip(2.0, 2.42, 2.9),
    [7.6, { Lt: [0, 0.10], Rt: [0, -0.10] }], [7.95, { Lt: [-0.42, 0.10], Rt: [-0.42, -0.10] }], [8.7, { Lt: [-0.42, 0.10], Rt: [-0.42, -0.10] }], [9.1, { Lt: [0, 0.10], Rt: [0, -0.10] }],
    [13.8, { Lf: [-0.045, 0, 0], Rf: [0.045, 0, 0], Lt: [0, 0.10], Rt: [0, -0.10] }], [13.92, { Lf: [-0.045, 0.014, 0], Rf: [0.045, 0.014, 0], Lt: [-0.16, 0.10], Rt: [-0.16, -0.10] }], [14.04, { Lf: [-0.045, 0, 0], Rf: [0.045, 0, 0], Lt: [0, 0.10], Rt: [0, -0.10] }],
    [1, { h: [0, -0.012, 0], r: [0, 0, 0], b: [0.05, 0, 0], n: [0.22, 0, 0.06], ...PRAY, lk: 0, s: [0, 0], kn: [0.02, 0.02] }], [1.42, { h: [0, 0.020, 0] }], [1.95, { h: [0, -0.012, 0] }], [2.42, { h: [0, 0.020, 0], b: [0.05, 0, 0], n: [0.24, 0, 0.06], ...PRAY }], [2.62, { h: [0.010, 0.006, 0] }],
    // down with it
    [3.0, { h: [0.030, -0.012, 0], b: [0.03, 0, -0.05], n: [0.10, 0, -0.16], R: [0.120, 0.290, -0.030], Rq: [0.2, 0.1, 0], Rp: [1, 0.1, 0.1], L: [0.030, -0.050, -0.150], Lq: [0.2, 0, 0], Lp: [1, -0.4, 0.2], s: [0, 0.030] }], [3.2, { R: [0.125, 0.290, -0.040], n: [0.10, 0, -0.14] }],
    [3.8, { h: [0.012, -0.014, 0], b: [0, 0, 0], n: [-0.12, 0, 0.02], R: [0.085, 0.075, -0.215], Rq: [0.0, 0, 0], Rp: [0.9, -0.7, 0.2], L: [0.070, 0.040, -0.190], Lq: [0.2, 0.1, 0], Lp: [1, -0.5, 0.2], s: [0.010, 0.010] }], [4.0, { b: [0.07, 0, 0], n: [-0.02, 0, 0.02], s: [0.022, 0.022] }], [4.35, { b: [-0.10, 0, 0], n: [-0.10, 0, 0.02], s: [0, 0], R: [0.085, 0.070, -0.215], h: [0.012, -0.020, 0] }],
    // rub, rub, rub
    [4.8, { b: [-0.06, 0, 0], n: [-0.32, 0, 0.05], R: [0.085, 0.000, -0.205], L: [0.030, 0.000, -0.190], h: [0, -0.014, 0] }], [7.0, { b: [-0.05, 0, 0], n: [-0.32, 0, 0.05], R: [0.085, 0.000, -0.205], Rq: [0, 0, 0], Rp: [0.9, -0.7, 0.2], L: [0.030, 0.000, -0.190], h: [0, -0.014, 0], lk: 0 }], [7.25, { n: [-0.10, 0, 0.10], b: [0.02, 0, 0], R: [0.110, 0.070, -0.215], L: [0.090, -0.040, -0.180] }],
    // good as new
    [7.72, { R: [0.120, 0.285, -0.070], Rq: [0.2, 0.1, 0], Rp: [1, 0.1, 0.1], L: [0.160, 0.080, -0.110], n: [0.06, 0, -0.10], s: [0, 0.030] }], [8.02, { h: [0, 0.026, 0], b: [0.10, 0, 0], n: [0.10, 0, 0.02], L: [0.205, 0.205, -0.070], R: [0.205, 0.205, -0.070], Lq: [-0.9, -0.5, 0], Rq: [-0.9, -0.5, 0], Lp: [0.8, -0.9, 0.2], Rp: [0.8, -0.9, 0.2], lk: 0.9, s: [0, 0] }, 'x'], [8.7, { h: [0, 0.026, 0], b: [0.10, 0, 0], n: [0.10, 0, 0.02], L: [0.205, 0.205, -0.070], R: [0.205, 0.205, -0.070], lk: 0.9 }],
    [9.3, { h: [0, -0.012, 0], b: [0.05, 0, 0], n: [0.02, 0, 0], L: [0.195, 0.150, -0.090], R: [0.195, 0.150, -0.090], lk: 0.8 }], [10.7, { h: [0, -0.012, 0], b: [0.04, 0, 0], n: [0.02, 0, 0], L: [0.190, 0.130, -0.095], R: [0.190, 0.130, -0.095], Lq: [-0.9, -0.5, 0], Rq: [-0.9, -0.5, 0], lk: 0.8, s: [0, 0] }],
    // clink
    [11, { h: [-0.008, -0.038, 0.006], b: [-0.04, 0, 0.04], n: [0.00, 0.02, 0.10], L: [0.195, 0.070, -0.110], R: [0.195, 0.070, -0.110], Lq: [-0.7, -0.6, 0], Rq: [-0.7, -0.6, 0], s: [0.050, 0.050], lk: 0.8, kn: [-0.12, -0.12] }, 'x'], [12.55, { h: [-0.008, -0.034, 0.006], b: [-0.03, 0, 0.04], n: [0.00, 0.02, 0.10], L: [0.195, 0.070, -0.110], R: [0.195, 0.070, -0.110], Lq: [-0.7, -0.6, 0], Rq: [-0.7, -0.6, 0], Lp: [0.8, -0.9, 0.2], Rp: [0.8, -0.9, 0.2], s: [0.044, 0.044], lk: 0.8, kn: [-0.12, -0.12] }],
    [12.95, { R: [0.130, 0.240, -0.120], Rq: [0.2, 0.3, 0], Rp: [1, -0.2, 0.2], n: [0.02, 0, 0.12], s: [0.020, 0.044], lk: 0.6 }], [13.25, { R: [0.130, 0.240, -0.120], n: [-0.04, 0, 0.14], h: [0, -0.030, 0.006], L: [0.165, -0.020, -0.130] }], [13.6, { R: [0.165, 0.040, -0.150], n: [0.04, 0, 0], b: [0.02, 0, 0], s: [0, 0], h: [0, -0.012, 0], lk: 0.7, kn: [0.02, 0.02] }],
    [14.02, { h: [0, 0.002, 0], b: [0.02, 0, 0], n: [0.06, -0.06, -0.08], L: [0.165, -0.050, -0.130], R: [0.165, 0.000, -0.150], Lp: [0.7, -1, 0.4], Rp: [0.7, -1, 0.4], s: [0.036, 0.036], lk: 0.7 }, 'x'], [14.5, { h: [0, -0.014, 0], n: [0.04, -0.04, -0.08] }],
    // nothing there
    [14.98, { h: [0, -0.040, 0], b: [-0.03, 0, 0.02], n: [0.04, 0, 0], L: [0.085, 0.310, -0.060], R: [0.085, 0.310, -0.060], Lq: [0.7, 0.4, 0], Rq: [0.7, 0.4, 0], Lp: [1, 0.1, 0.05], Rp: [1, 0.1, 0.05], s: [0.030, 0.030], lk: 1, kn: [-0.22, -0.22] }, 'x'], [15.55, { h: [0, -0.040, 0], b: [-0.03, 0, 0.02], n: [0.04, 0, 0], L: [0.085, 0.310, -0.060], R: [0.085, 0.310, -0.060], Lq: [0.7, 0.4, 0], Rq: [0.7, 0.4, 0], Lp: [1, 0.1, 0.05], Rp: [1, 0.1, 0.05], lk: 1, kn: [-0.22, -0.22], s: [0.030, 0.030] }],
    [15.95, { L: [0.165, 0.170, -0.045], R: [0.165, 0.170, -0.045], Lq: [0.5, 0.35, 0], Rq: [0.5, 0.35, 0], Lp: [1, -0.4, 0.2], Rp: [1, -0.4, 0.2], n: [0.12, 0, 0], h: [0, -0.016, 0], s: [0, 0], b: [0.02, 0, 0], lk: 0.2, kn: [0.02, 0.02] }], [16.4, { L: [0.140, 0.040, -0.120], R: [0.140, 0.040, -0.120], Lp: [1, -0.4, 0.2], Rp: [1, -0.4, 0.2], lk: 0, n: [0.20, 0, 0.03] }],
  ],
  pre(b, spb, bounce) {
    live(b, 16, 0.5 * (1 - win(10.9, 11, 12.6, 12.9, b)));
    for (const n of [5, 6, 7]) { const e = hit(b, n, 0.35, 0.5); add('h', 1, -0.014 * e * bounce); add('b', 2, (n === 6 ? -1 : 1) * 0.03 * e); }
    const w = win(15.0, 15.1, 15.4, 15.6, b); add('b', 2, 0.03 * w * sin(b * 24));                     // it wants out
  },
  steps: (was, b) => STROLL.heard(was, b),
  go(b, spb, G, w) {
    const joy = win(7.6, 7.95, 8.7, 9.2, b);
    under(b, spb, G, w, STROLL, { wide: 0.022, lift: 0.040 + 0.05 * joy, knee: 0.20 + 0.3 * joy, out: 0.07 });
    gait(((b - 1) / 2) % 1, G, w, { keep: 0.5, drop: 0.020, bob: 0.009, sway: 0.016, yaw: 0.09, roll: 0.055, fore: 0 });
    toward('kn', 0, 0.02, w); toward('kn', 1, 0.02, w);
  },
  post(b) {
    const o = haloAt(b, FT, SC, HA), k = SC;
    { const w = b < 4 ? 1 - ss(2.45, 2.8, b) : ss(16.25, 16.75, b); if (w > 0) { fromChest(0, 0.000, -0.150); folded(v0[0], v0[1], v0[2], 0.06, 0.016, w); } }
    // off its place, and back again: thumb and finger on the rim
    const w = Math.max(win(2.72, 2.96, 3.02, 3.22, b), win(7.55, 7.80, 7.86, 8.0, b));
    if (w > 0) { onHead((HALO.r * 0.92) * k, (o.y - 0.004) * k, (o.z - 0.03) * k); grip(1, v0[0], v0[1], v0[2], -0.75, 0.2, -0.5, w, 1, 0.15, 0.15); }
    // the left sleeve goes over it
    const r = win(4.6, 4.9, 7.0, 7.25, b); if (r > 0) { handAt(1, GH); const x = GH.p[0], y = GH.p[1], z = GH.p[2], u = (b - 4.5) * PI; const a = PI * 0.5 + 0.75 * cos(u); grip(-1, x + (-0.101 + HALO.r * cos(a)) * k, y + (0.030 + 0.098 * sin(a)) * k, z + (-0.012 - 0.055 * sin(a)) * k, 0.55, 0.8, 0.1, r, 1, -0.1, 0.25); }
    // one finger on the horn: in you go
    const f = win(12.62, 12.92, 13.15, 13.42, b); if (f > 0) { const h = FT.horn; fingerTo(1, h[0] + 0.024 * k * o.hr, h[1] + (0.012 + h[3] * 0.92 * o.hr) * 1, h[2] - 0.012 * k, f); }
    // and the hair stroked down
    { const w = win(15.74, 15.92, 16.22, 16.5, b), y = mix(0.150, 0.010, ss(15.78, 16.25, b)); if (w > 0) for (const s of [-1, 1]) { onHead(s * (FT.side + 0.022 * k), y * k, 0.010 * k); layHand(s, v0[0], v0[1], v0[2], s * 0.05, 0.75, 0.65, s * 0.1, -0.65, 0.75, w, 1, -0.45, -0.1); } }
    // like holding a hat in the wind
    const g = win(14.62, 14.96, 15.55, 15.85, b); if (g > 0) { const h = FT.horn; onHead(-h[0] * 1.02, h[1] + 0.045 * k, h[2] - 0.040 * k); grip(-1, v0[0], v0[1], v0[2], 0.5, -0.1, -0.85, g, 1, 0.1, 0.05); onHead(0.012 * k, Math.max(h[1] + 0.060 * k, FT.crown[0] + 0.012 * k), h[2] + 0.012 * k); grip(1, v0[0], v0[1], v0[2], -0.4, -0.1, -0.9, g, 1, 0.1, 0.05); }
  },
  gaze: (b) => (b < 2.7 || b > 16.3 ? [0, 4, -1.4] : b > 9.1 && b < 10.95 ? [0.05, 3.4, -0.9] : b > 11.3 && b < 12.7 ? [1.5, 3.0, -1.2] : b > 14.1 && b < 14.6 ? [-1.6, 3.0, -1.2] : null),
  face: [[1, 'sweet'], [2.8, 'calm'], [3.6, 'ooh'], [3.98, 'puff'], [4.6, 'focus'], [7.0, 'warm'], [8, 'beam'], [9.1, 'sweet'], [10.3, 'worry'], [11, 'stiff'], [12.85, 'wince'], [13.4, 'sweet'], [14.02, 'ooh'], [14.8, 'cheese'], [15.8, 'sweet']],
  faceOf: { tendha: [[1, 'calm'], [3.6, 'ooh'], [3.98, 'puff'], [4.6, 'proud'], [7, 'smug'], [9.1, 'calm'], [11, 'stiff'], [12.85, 'wince'], [13.4, 'smug'], [14.02, 'brow'], [14.8, 'cheese'], [15.8, 'calm']], lala: [[1, 'bliss'], [3.6, 'ooh'], [3.98, 'puff'], [4.6, 'warm'], [8, 'grin'], [9.1, 'smile'], [10.3, 'ooh'], [11, 'stiff'], [12.85, 'wince'], [13.4, 'grin'], [14.02, 'ooh'], [14.8, 'cheese'], [15.8, 'smile']] },
  HR: [[1, 'flat'], [2.7, 'pinch'], [7.92, 'open'], [12.6, 'point'], [13.3, 'open'], [14.6, 'held'], [15.7, 'flat']],
  HL: [[1, 'flat'], [2.8, 'relax'], [4.5, 'fist'], [7.1, 'loose'], [7.8, 'open'], [14.6, 'held'], [15.7, 'flat']],
};

/* ------------------------------------------------------------------ 19: Sugar, No Spice */
const SX = 0.045, SIDE = 0.165;
/** A foot out to the side, touched and taken back: down on beat n. */
const touch = (S, n) => { const s = S === 'R' ? 1 : -1, y = -s * 0.10; return [ft(S, n - 0.42, s * SX, 0, 0, 0, y), ft(S, n - 0.20, s * 0.11, 0.028, -0.010, -0.25, y), ft(S, n - 0.02, s * SIDE, 0, -0.020, -0.42, -s * 0.05, 'x'), ft(S, n + 0.16, s * SIDE, 0, -0.020, -0.42, -s * 0.05), ft(S, n + 0.36, s * 0.10, 0.024, -0.010, -0.25, y), ft(S, n + 0.56, s * SX, 0, 0, 0, y)]; };
const SWEET19 = { h: [0.018, -0.006, 0], r: [0, -0.06, -0.03], b: [0.03, -0.04, -0.05], n: [0.03, 0, 0.20], L: [0.030, 0.020, -0.200], R: [0.030, 0.020, -0.200], Lq: [0.2, 0.55, 0], Rq: [0.2, 0.55, 0], Lp: [1, -0.4, 0.2], Rp: [1, -0.4, 0.2], lk: 1, s: [0.016, 0.016], kn: [0.02, 0.02], ku: [0, 0] };
const OTHER = { h: [0, -0.150, 0.010], r: [-0.08, 0, 0], b: [-0.28, 0, -0.04], n: [0.18, 0, 0.44], L: [0.205, 0.140, -0.190], R: [0.205, 0.140, -0.190], Lq: [0.5, 0, 0], Rq: [0.5, 0, 0], Lp: [1, -0.5, 0.1], Rp: [1, -0.5, 0.1], lk: 0.6, s: [0.050, 0.050], kn: [0.75, 0.75], ku: [0, 0] };
const HEART = { L: [0.100, 0.330, -0.030], R: [0.100, 0.330, -0.030], Lq: [0.2, 0.4, 0], Rq: [0.2, 0.4, 0], Lp: [1, 0.10, 0], Rp: [1, 0.10, 0] };
const FEET16 = [[-0.052, 0.150, 0.150, -1.05, 0.10], [SX, 0, 0, 0, -0.10]], WIDE19 = [[-0.175, 0, 0, 0, 0.45], [0.175, 0, 0, 0, -0.45]];
const both = (b, F, up = 0, flag) => [ft('L', b, F[0][0], F[0][1] + up, F[0][2], F[0][3], F[0][4], flag), ft('R', b, F[1][0], F[1][1] + up, F[1][2], F[1][3], F[1][4], flag)];
const HOPS = [0, 0.95, 0, -0.95, 0, 0];                           // 8 … 13: which way she looks on each skip
const DIMPLE = { fist: [0.105, 0.120, -0.150], hip: HIPL.L };
MOVES.sugar = {
  beats: 24, bpm: 128, unit: UA, manner: true,
  keys: [
    ...touch('R', 1).slice(3), ...touch('L', 2), ...touch('R', 3), ...touch('L', 4), ...touch('R', 21), ...touch('L', 22),
    ...both(12.92, [[-SX, 0, 0, 0, 0.10], [SX, 0, 0, 0, -0.10]]), ...both(13.1, [[-SX, 0, 0, -0.42, 0.10], [SX, 0, 0, -0.42, -0.10]]), ...both(14.6, [[-SX, 0, 0, -0.42, 0.10], [SX, 0, 0, -0.42, -0.10]]), ...both(14.95, [[-SX, 0, 0, 0, 0.10], [SX, 0, 0, 0, -0.10]]),
    ft('L', 15.6, -SX, 0, 0, 0, 0.10), ft('L', 15.98, ...FEET16[0], 'x'), ft('L', 16.86, ...FEET16[0]), ft('R', 16.84, ...FEET16[1]), ...both(16.93, [[-0.12, 0.05, 0.05, -0.3, 0.3], [0.12, 0.03, 0, -0.2, -0.3]]), ...both(17.0, WIDE19), ...both(18.86, WIDE19), ...both(18.93, [[-0.12, 0.06, 0.06, -0.5, 0.3], [0.10, 0.03, 0, -0.2, -0.3]]), ...both(19.0, FEET16), ft('L', 19.7, ...FEET16[0]), ft('L', 19.98, -SX, 0, 0, 0, 0.10),
    [1, { g: [0, 0, 0, 0], h: [-0.020, -0.012, 0], r: [0, 0, 0.05], b: [0.02, 0.05, -0.05], n: [0.02, 0, -0.20], R: [0.115, 0.100, -0.150], Rq: [0.1, 0, 0], Rp: [1, -0.5, 0.1], ...HIPL, lk: 1, s: [0, 0.012], kn: [0.10, 0.10], ku: [0, 0] }], [1.55, { h: [0, -0.024, 0] }],
    [2, { h: [0.020, -0.012, 0], r: [0, 0, -0.05], b: [0.02, -0.05, 0.05], n: [0.02, 0, 0.20], L: [0.115, 0.100, -0.150], Lq: [0.1, 0, 0], Lp: [1, -0.5, 0.1], R: HIPL.L, Rq: HIPL.Lq, Rp: HIPL.Lp, s: [0.012, 0] }], [2.55, { h: [0, -0.024, 0] }],
    [3, { h: [-0.020, -0.012, 0], r: [0, 0, 0.05], b: [0.02, 0.05, -0.05], n: [0.02, 0, -0.20], R: [0.115, 0.100, -0.150], Rq: [0.1, 0, 0], Rp: [1, -0.5, 0.1], ...HIPL, s: [0, 0.012] }], [3.55, { h: [0, -0.024, 0] }],
    [4, { h: [0.020, -0.012, 0], r: [0, 0, -0.05], b: [0.02, -0.05, 0.05], n: [0.02, 0, 0.20], L: [0.115, 0.100, -0.150], Lq: [0.1, 0, 0], Lp: [1, -0.5, 0.1], R: HIPL.L, Rq: HIPL.Lq, Rp: HIPL.Lp, s: [0.012, 0] }], [4.3, { L: [0.115, 0.090, -0.150], R: HIPL.L, n: [0.02, 0, 0.16] }],
    // bump bump, bump bump, and round go the arms
    [4.8, { h: [0, -0.030, 0], L: [0.030, -0.085, -0.190], R: [0.030, -0.085, -0.190], Lq: [0.8, 0, 0], Rq: [0.8, 0, 0], Lp: [1, -0.1, 0.1], Rp: [1, -0.1, 0.1], n: [0.04, 0, 0], b: [-0.02, 0, 0], s: [0, 0], lk: 0.8 }], [6.5, { L: [0.030, -0.085, -0.190], R: [0.030, -0.085, -0.190] }], [7, { L: [0.030, 0.120, -0.190], R: [0.030, 0.120, -0.190], Lp: [1, -0.4, 0.1], Rp: [1, -0.4, 0.1], b: [0.05, 0, 0], h: [0, -0.024, 0] }], [8.35, { h: [0, -0.024, 0], r: [0, 0, 0], n: [0.04, 0, 0], L: [0.030, 0.120, -0.190], R: [0.030, 0.120, -0.190], Lq: [0.8, 0, 0], Rq: [0.8, 0, 0], b: [0.05, 0, 0], g: [0, 0, 0, 0], lk: 0.8 }],
    // off to her grandmother
    [8.95, { g: [HOPS[1], 0, 0, 0], h: [0, -0.020, 0], n: [0.06, -0.55, 0.10], b: [0.02, -0.18, 0], L: [0.070, -0.080, -0.155], Lq: [-0.6, 0, 0], Lp: [0.9, -0.3, 0.8], R: [0.150, -0.130, -0.130], Rq: [0.2, 0, 0], Rp: [0.6, -0.4, 1], lk: 0.6 }], [9.35, { g: [HOPS[1], 0, 0, 0], n: [0.06, -0.55, 0.10], b: [0.02, -0.18, 0] }], [9.95, { g: [0, 0, 0, 0], n: [0.06, 0, -0.10], b: [0.02, 0, 0] }], [10.35, { g: [0, 0, 0, 0], n: [0.06, 0, -0.10], b: [0.02, 0, 0] }], [10.95, { g: [HOPS[3], 0, 0, 0], n: [0.06, 0.55, 0.10], b: [0.02, 0.18, 0] }], [11.35, { g: [HOPS[3], 0, 0, 0], n: [0.06, 0.55, 0.10], b: [0.02, 0.18, 0] }], [11.95, { g: [0, 0, 0, 0], n: [0.06, 0, -0.08], b: [0.02, 0, 0] }],
    [12.45, { L: [0.070, -0.080, -0.155], Lq: [-0.6, 0, 0], Lp: [0.9, -0.3, 0.8], R: [0.150, -0.130, -0.130], Rq: [0.2, 0, 0], Rp: [0.6, -0.4, 1], h: [0, -0.024, 0], g: [0, 0, 0, 0], lk: 0.6 }],
    // a big one
    [13, { h: [0, 0.018, 0], r: [0, 0, 0.02], b: [0.03, 0, 0.08], n: [0.02, 0, 0.14], ...HEART, s: [0.010, 0.010], lk: 0.9, kn: [0.02, 0.02] }, 'x'], [13.75, { b: [0.03, 0, 0.08], n: [0.02, 0, 0.14], h: [0, 0.018, 0] }], [14.15, { b: [0.03, 0, -0.08], n: [0.02, 0, -0.14], h: [0, 0.018, 0] }],
    [14.55, { b: [0.03, 0, -0.08], n: [0.02, 0, -0.14], ...HEART, h: [0, 0.018, 0] }],
    // a small one
    [14.98, { ...SWEET19, h: [0, -0.024, 0], b: [-0.03, 0, 0], n: [-0.06, 0, 0.08], r: [0, 0, 0] }], [15.5, { ...SWEET19, h: [0, -0.024, 0], b: [-0.03, 0, 0], n: [-0.02, 0, 0.08], r: [0, 0, 0] }],
    [16, SWEET19, 'x'], [16.88, SWEET19],
    // the other one
    [17, OTHER, 'x'], [18.88, OTHER],
    // what?
    [19, SWEET19, 'x'], [19.7, SWEET19],
    [19.95, { h: [0, -0.014, 0], r: [0, 0, 0], b: [0, 0.06, 0], n: [-0.02, 0.50, 0.02], R: [0.040, 0.075, -0.165], Rq: [0.4, 0.1, 0], Rp: [1, -0.7, 0.1], L: [0.060, -0.030, -0.150], Lq: [0.3, 0.1, 0], Lp: [1, -0.4, 0.3], lk: 0 }], [20.2, { n: [-0.02, 0.52, 0.02] }], [20.5, { n: [-0.02, -0.50, -0.02], b: [0, -0.06, 0], R: [0.040, 0.075, -0.165], Rq: [0.4, 0.1, 0], h: [0, -0.014, 0] }], [20.68, { n: [-0.02, -0.50, -0.02], s: [0, 0], L: [0.060, -0.030, -0.150], b: [0, -0.06, 0] }],
    [21, { h: [-0.020, -0.012, 0], r: [0, 0, 0.05], b: [0.02, 0.05, -0.05], n: [0.02, 0, -0.20], R: [0.115, 0.100, -0.150], Rq: [0.1, 0, 0], Rp: [1, -0.5, 0.1], ...HIPL, lk: 1, s: [0, 0.012], kn: [0.10, 0.10] }], [21.55, { h: [0, -0.024, 0] }],
    [22, { h: [0.020, -0.012, 0], r: [0, 0, -0.05], b: [0.02, -0.05, 0.05], n: [0.02, 0, 0.20], L: [0.115, 0.100, -0.150], Lq: [0.1, 0, 0], Lp: [1, -0.5, 0.1], R: HIPL.L, Rq: HIPL.Lq, Rp: HIPL.Lp, s: [0.012, 0], lk: 1 }], [22.3, { L: [0.115, 0.090, -0.150], R: HIPL.L, h: [0.010, -0.020, 0], g: [0, 0, 0, 0], n: [0.02, 0, 0.12] }],
    // once round, on the toes of her left foot
    [22.72, { g: [0.35, 0, 0, 0], h: [0, -0.026, 0], b: [0, 0.14, 0], n: [0.02, -0.20, 0], L: [0.020, -0.010, -0.170], R: [0.020, 0.010, -0.185], Lq: [0.5, 0.2, 0], Rq: [0.5, 0.2, 0], Lp: [1, -0.4, 0.2], Rp: [1, -0.4, 0.2], r: [0, 0, 0], s: [0, 0], lk: 0.4 }], [23.0, { g: [1.7, 0, 0, 0], h: [0, 0.026, 0], n: [0.05, -0.30, 0], b: [0.02, 0.05, 0], lk: 0 }], [23.45, { g: [4.3, 0, 0, 0], h: [0, 0.026, 0], n: [0.05, 0.75, 0], L: [0.020, -0.010, -0.170], R: [0.020, 0.010, -0.185], lk: 0 }], [23.92, { g: [TAU, 0, 0, 0], h: [0, -0.030, 0], n: [0.04, 0.05, 0], b: [0, 0, 0] }],
    [24.05, { h: [0.014, -0.022, 0], r: [0, 0, -0.03], b: [0.03, 0, -0.04], n: [0.02, 0, 0.20], R: [0.190, 0.120, -0.150], Rq: [-0.3, 0, 0], Rp: [0.7, -1, 0.3], ...HIPL, lk: 1, kn: [0.05, -0.55], g: [TAU, 0, 0, 0], s: [0, 0.014] }], [24.42, { R: [0.190, 0.130, -0.150], n: [0.02, 0, 0.20], kn: [0.05, -0.55], h: [0.014, -0.022, 0] }],
    [24.75, { kn: [0.10, 0.10] }], ft('L', 24.4, -SX, 0, 0, 0, TAU + 0.10), ft('R', 22.55, SX, 0, 0, 0, -0.10), ft('R', 24.42, SX, 0, 0, -0.30, TAU - 0.10), ft('R', 24.7, 0.10, 0.026, -0.010, -0.25, TAU - 0.10), ft('R', 24.98, SIDE, 0, -0.020, -0.42, TAU - 0.05), ft('R', 25, SIDE, 0, -0.020, -0.42, TAU - 0.05), ft('L', 25, -SX, 0, 0, 0, TAU + 0.10),
    [25, { g: [TAU, 0, 0, 0], h: [-0.020, -0.012, 0], r: [0, 0, 0.05], b: [0.02, 0.05, -0.05], n: [0.02, 0, -0.20], R: [0.115, 0.100, -0.150], Rq: [0.1, 0, 0], Rp: [1, -0.5, 0.1], ...HIPL, lk: 1, s: [0, 0.012], kn: [0.10, 0.10], ku: [0, 0] }],
  ],
  pre(b, spb, bounce) {
    const quiet = win(16.8, 16.95, 18.9, 19.05, b); live(b, 24, 0.5 * (1 - quiet));
    // hips: R R, L L
    for (const [n, s] of [[5, 1], [6, 1], [7, -1], [8, -1]]) { const e = hit(b, n, 0.24, 0.50); add('h', 0, s * 0.060 * e); add('r', 2, s * 0.17 * e); add('r', 1, s * 0.12 * e); add('b', 2, -s * 0.22 * e); add('n', 2, s * 0.12 * e); add('h', 1, 0.010 * e * bounce); add(s > 0 ? 'kn' : 'kn', s > 0 ? 0 : 1, 0.15 * e); }
    const r = win(4.5, 4.85, 8.3, 8.75, b); if (r > 0) { const t = (b - 5) * TAU, d = 0.048 * r; for (const [S, p] of [['L', 0], ['R', PI]]) { add(S, 1, d * sin(t + p)); add(S, 2, d * cos(t + p)); } }
    // skipping: step and hop, left, right, left, right; nothing turns but what is in the air
    if (b > 8.55 && b < 12.95) skip(b, bounce);
    if (b > 12.2 && b < 13.0) add('h', 1, -0.030 * win(12.3, 12.6, 12.7, 12.95, b));
    const g = win(19.95, 20.1, 20.6, 20.8, b); add('s', 0, 0.016 * g * (0.5 + 0.5 * sin(b * 34))); add('s', 1, 0.016 * g * (0.5 + 0.5 * sin(b * 34))); add('b', 0, -0.03 * g);
    for (const n of [1, 2, 3, 4, 21, 22]) add('h', 1, -0.008 * bounce * hit(b, n + 0.5, 0.25, 0.3));
    add('b', 0, -0.014 * quiet * sin((b - 17) * TAU * 0.5)); 
    // the turn: the ball of the left foot stays where it is, the other foot is at its knee
    if (b > 22.55 && b < 24.4) {
      const G = V[O.g], u = win(22.6, 22.90, 23.62, 23.95, b), S = O.Lf, y0 = 0.10, i = 1 / E.kx, X = -SX - 0.112 * sin(y0) * i, Z = (-0.112 * cos(y0) + 0.012) * i, back = i - 1;
      if (b > 22.64) { V[O.Lt] = -0.52 * u; V[O.Lt + 1] = G + 0.10; V[O.Lw] = y0; V[O.Lw + 1] = 1; V[S] = -SX + 0.112 * (sin(G + y0) - sin(y0)) * back; V[S + 1] = 0; V[S + 2] = 0.112 * (cos(G + y0) - cos(y0)) * back; }
      V[O.g + 1] = X * u; V[O.g + 3] = Z * u;
      const c = turned(G, SX, 0, 0), p = turned(G, 0.026 * i, 0.070 * i, 0), f = O.Rf; if (b > 22.6) { V[f] = mix(b < 23.3 ? SX : c[0], X + p[0], u); V[f + 1] = 0.155 * u; V[f + 2] = mix(b < 23.3 ? 0 : c[1], Z + p[1], u); V[O.Rt] = -0.75 * u - 0.30 * ss(23.8, 24.0, b); V[O.Rt + 1] = G - 0.10; }
    }
  },
  post(b) {
    // the big heart: fingertips together over the head
    const o = win(12.7, 13.0, 14.5, 14.8, b); for (const s of [-1, 1]) { if (FT.skull && o > 0) { onHead(s * 0.038, FT.crown[0] + 0.024, FT.crown[1] - 0.085); layHand(s, v0[0], v0[1], v0[2], -s * 0.92, -0.40, 0.05, 0, 0.25, 1, o, 1, -0.15, 0); } else handTo(s, -s * 0.92, -0.40, 0.05, 0, 0.25, 1, o); }   // (over a bun: they meet above it)
    // the small heart, made of both hands before the breast: bent fingers above, the thumbs together below
    { const w = Math.max(win(14.68, 14.96, 16.72, 16.92, b), win(18.92, 19.05, 19.62, 19.82, b)); if (w > 0) for (const s of [-1, 1]) { fromChest(s * 0.040, 0.075, -0.170); layHand(s, v0[0], v0[1], v0[2], -s * 0.50, 0.86, -0.05, 0, 0.05, 1, w, 1, -0.45, 0.1); } }
    // claws, held up for you to see
    { const w = win(16.86, 17, 18.88, 18.99, b); if (w > 0) for (const s of [-1, 1]) { fromChest(s * 0.205, s > 0 ? 0.190 : 0.215, -0.190); layHand(s, v0[0], v0[1], v0[2], s * 0.22, 0.95, -0.22, -s, 0.2, -0.1, w, 1, -0.6, 0.15); } }
    // a finger in the dimple
    const c = (side, n) => win(n - 0.42, n - 0.06, n + 0.36, n + 0.62, b), dim = (side, w) => { if (w > 0) fingerTo(side, side * 0.047, 0.012, FT.lips + 0.028, w); };
    dim(1, Math.max(c(1, 1), c(1, 3), c(1, 21), c(1, 25))); dim(-1, Math.max(c(-1, 2), c(-1, 4), c(-1, 22)));
    handOnHip(-1, Math.max(c(-1, 1), c(-1, 3), c(-1, 21), win(23.92, 24.1, 25, 25.4, b))); handOnHip(1, Math.max(c(1, 2), c(1, 4), c(1, 22)));
    const g = win(19.75, 20.0, 20.55, 20.82, b); if (g > 0) { onHead(0.022 * SC, -0.002, FT.lips - (FT.skull ? 0.050 : 0.030)); grip(1, v0[0], v0[1], v0[2], -0.25, 0.85, 0.1, g, 0.8, -1, 0.1); }
  },
  gaze: (b) => (b > 19.95 && b < 20.3 ? [-3, 1.4, -1] : b >= 20.4 && b < 20.7 ? [3, 1.4, -1] : null),
  face: [[1, 'sweet'], [5, 'beam'], [9, 'grin'], [13, 'bliss'], [15, 'warm'], [16, 'wink'], [16.55, 'sweet'], [16.93, 'toowide'], [18.92, 'sweet'], [19.18, 'asleep'], [19.34, 'sweet'], [19.52, 'asleep'], [19.68, 'sweet'], [19.95, 'sideeye'], [20.6, 'beam'], [24, 'wink'], [24.5, 'sweet']],
  faceOf: { tendha: [[1, 'smug'], [5, 'smug'], [9, 'warm'], [13, 'bliss'], [15, 'calm'], [16, 'wink'], [16.55, 'smug'], [16.93, 'toowide'], [18.92, 'smug'], [19.18, 'asleep'], [19.34, 'calm'], [19.52, 'asleep'], [19.68, 'calm'], [19.95, 'sideeye'], [20.6, 'smug'], [24, 'wink'], [24.5, 'smug']] },
  HR: [[1, 'point'], [1.6, 'flat'], [2.6, 'point'], [3.6, 'flat'], [4.5, 'loose'], [8.6, 'relax'], [12.6, 'held'], [14.7, 'heart'], [16.95, 'claw'], [18.95, 'heart'], [19.8, 'flat'], [20.7, 'point'], [21.6, 'flat'], [22.5, 'relax'], [23.95, 'open'], [24.2, 'loose'], [24.4, 'open'], [24.65, 'point']],
  HL: [[1, 'flat'], [1.6, 'point'], [2.6, 'flat'], [3.6, 'point'], [4.5, 'loose'], [8.6, 'relax'], [12.6, 'held'], [14.7, 'heart'], [16.95, 'claw'], [18.95, 'heart'], [19.8, 'relax'], [20.7, 'flat'], [21.6, 'point'], [22.5, 'relax'], [23.95, 'flat']],
};
/** Step and hop on every beat; the foot stands in the direction she has turned to in the air. */
function skip(b, bounce) {
  const n = Math.floor(b + 0.05), u = b - n, w0 = ss(8.55, 8.75, b), w1 = 1 - ss(12.75, 12.92, b);
  for (const [S, s] of [['L', -1], ['R', 1]]) {
    // the beats this foot stands on: L 9 and 11, R 10 and 12
    const mine = (m) => (s < 0 ? m === 9 || m === 11 : m === 10 || m === 12), m = mine(n) ? n : n + 1, was = m - 2, f = O[S + 'f'], t = O[S + 't'], last = s < 0 ? 11 : 12;
    let x, z, y, up, pitch;
    const at = (q) => turned(HOPS[Math.max(0, Math.min(5, q - 8))], s * SX, 0, -s * 0.10);
    if (mine(n)) { const p = at(n), hop = c01((u - 0.34) / 0.34); x = p[0]; z = p[1]; y = p[2]; up = 0.040 * 4 * hop * (1 - hop); pitch = -0.30 * win(0.26, 0.36, 0.60, 0.70, u); if (n === last && n === 11 && b > 11.95) { /* goes home */ } }
    else {                                                                      // in the air: knee up, from the last place to the next
      const start = m > last ? last : was < 9 ? 8 : was, end = m > last ? 13 : m, v = ss(0.05, 0.92, m > last && s > 0 ? (b - 12.95) : u), a = at(start), c = at(end), e = win(-0.05, 0.30, 0.55, 0.95, u); const G = V[O.g];
      const k = turned(G, s * SX, -0.115, -s * 0.10); x = mix(mix(a[0], c[0], v), k[0], e); z = mix(mix(a[1], c[1], v), k[1], e); y = mix(a[2], c[2], v); up = 0.185 * e; pitch = -0.55 * e; add('ku', s > 0 ? 1 : 0, 0.35 * e);
    }
    if (b > 11.95 && s < 0) { const p = at(13), a = at(11), v = ss(12.0, 12.8, b), e = win(11.95, 12.3, 12.5, 12.9, b), k = turned(0, s * SX, -0.115, 0); x = mix(mix(a[0], p[0], v), k[0], e); z = mix(mix(a[1], p[1], v), k[1], e); y = mix(a[2], p[2], v); up = 0.185 * e; pitch = -0.55 * e; }
    const w = w0 * w1; V[f] = mix(V[f], x, w); V[f + 1] = mix(V[f + 1], up, w); V[f + 2] = mix(V[f + 2], z, w); V[t] = mix(V[t], pitch, w); V[t + 1] = mix(V[t + 1], y, w);
  }
  const hop = c01((u - 0.34) / 0.34), W2 = win(8.7, 9.0, 12.4, 12.7, b); add('h', 1, (0.052 * 4 * hop * (1 - hop) - 0.016 * (1 - ss(0, 0.3, u))) * W2);
  const sw = sin((b - 9) * PI) * W2; add('R', 2, -0.11 * cos((b - 9) * PI) * W2); add('R', 1, 0.035 * abs(sw) * W2 + 0.02 * W2); add('R', 0, 0.02 * W2); add('b', 2, 0.05 * cos((b - 9) * PI) * W2); add('n', 2, -0.08 * cos((b - 9) * PI) * W2);
}

/* ------------------------------------------------------------------ 20: Get Well Soon */
const BEHIND = { L: [0.020, -0.165, 0.118], R: [0.030, -0.150, 0.128], Lq: [0.6, 0.4, 0], Rq: [0.6, 0.4, 0], Lp: [1, 0.1, 0.5], Rp: [1, 0.1, 0.5] };
const OFFER = { L: [0.010, -0.060, -0.243], R: [0.012, -0.045, -0.250], Lq: [0.0, 0, 0], Rq: [0.0, 0, 0], Lp: [0.9, -0.8, 0.2], Rp: [0.9, -0.8, 0.2] };
const GX = 0.050;
MOVES.getwell = {
  beats: 16, bpm: 88, unit: UA, manner: true,
  keys: [
    ...feet({ L: [-GX, 0, 0.12], R: [GX, 0, -0.12] }, [['R', 2.62, 3.0, 0.056, -0.125, -0.08, 0.035], ['R', 6.45, 6.95, GX, 0, -0.12, 0.030, 0, -0.5], ['R', 8.6, 8.98, 0.056, -0.125, -0.08, 0.035], ['R', 15.55, 16.0, GX, 0, -0.12, 0.030, 0, -0.5]]),
    [1, { h: [0, -0.006, 0.018], r: [0, 0, 0], b: [0.04, 0.05, 0.03], n: [0.02, 0.32, 0.10], ...BEHIND, lk: 0, s: [0.020, 0.020], kn: [0.02, 0.02] }],
    [2, { h: [0, -0.006, 0.018], b: [0.04, -0.05, -0.03], n: [0.02, -0.32, -0.10] }], [2.5, { ...BEHIND, b: [0.02, 0, 0], n: [0, -0.10, 0], s: [0.020, 0.020] }],
    [3.05, { h: [0.012, -0.030, -0.040], r: [-0.04, 0, 0], b: [-0.12, 0.05, 0.03], n: [0.10, 0, 0.12], ...BEHIND, lk: 0.8, s: [0.028, 0.028] }], [3.55, { h: [0.010, -0.034, -0.036], b: [-0.12, 0.05, 0.03], n: [0.10, 0, 0.14], ...BEHIND, lk: 0.8, s: [0.028, 0.028] }], [3.76, { R: [0.190, -0.080, -0.040], L: [0.190, -0.090, -0.030], Rp: [1, -0.2, 0.5], Lp: [1, -0.2, 0.5] }],
    // for you!
    [4.0, { h: [0.004, 0.018, -0.044], r: [-0.05, 0, 0], b: [0.03, 0, 0], n: [0.06, 0, 0.10], ...OFFER, s: [0.024, 0.024], lk: 0.8 }, 'x'], [4.55, { h: [0.004, 0.018, -0.044], b: [0.02, 0, 0], n: [0.06, 0, 0.10], ...OFFER }], [4.75, { h: [0.004, -0.010, -0.044], b: [-0.02, 0, 0] }],
    [6.35, { h: [0.004, -0.010, -0.044], r: [-0.05, 0, 0], b: [-0.05, 0, 0], n: [0.05, 0, 0.10], ...OFFER, s: [0.010, 0.010], lk: 0.8 }],
    // mm
    [7.1, { h: [-0.018, -0.014, 0.012], r: [0, 0, 0], b: [0.05, 0, 0], n: [-0.24, 0, 0.05], L: [0.020, 0.000, -0.178], R: [0.020, 0.030, -0.184], Lp: [1, -0.6, 0.2], Rp: [1, -0.6, 0.2], s: [0.030, 0.030], lk: 0, br: 1 }], [7.7, { b: [0.10, 0, 0], n: [-0.06, 0, 0.08], s: [0.030, 0.030], L: [0.020, 0.000, -0.178], R: [0.020, 0.030, -0.184] }], [8.3, { b: [-0.02, 0, 0], n: [-0.02, 0, 0.12], s: [0, 0], h: [-0.018, -0.020, 0.012], L: [0.030, -0.020, -0.180], R: [0.020, 0.020, -0.190], br: -0.6 }],
    // take them
    [9, { h: [0.008, -0.012, -0.050], r: [-0.05, 0.05, 0], b: [-0.03, 0.12, 0], n: [0.06, -0.06, 0.12], R: [0.110, -0.040, -0.240], Rq: [0, 0, 0], Rp: [0.8, -0.8, 0.2], L: [0.110, -0.110, 0.080], Lq: [0.6, 0.5, 0], Lp: [1, 0, 0.6], lk: 0.9, br: 0 }, 'x'], [10.85, { h: [0.008, -0.014, -0.050], r: [-0.05, 0.05, 0], b: [-0.03, 0.12, 0], n: [0.06, -0.06, 0.12], R: [0.110, -0.044, -0.240], lk: 0.9, s: [0, 0] }],
    // oh
    [11.35, { n: [-0.24, 0, 0.04], lk: 0, b: [-0.05, 0.10, 0] }], [12.35, { n: [-0.26, 0, 0.04], lk: 0, R: [0.110, -0.030, -0.240], h: [0.008, -0.018, -0.046], b: [-0.06, 0.10, 0], r: [-0.05, 0.05, 0], L: [0.110, -0.110, 0.080], Lq: [0.6, 0.5, 0], Lp: [1, 0, 0.6] }], [12.62, { n: [0.02, -0.04, 0.10], lk: 1, R: [0.110, -0.024, -0.240] }], [12.88, { n: [0.00, -0.04, 0.10], lk: 1, R: [0.110, -0.024, -0.240], h: [0.008, -0.018, -0.046], b: [-0.06, 0.10, 0] }],
    // come on
    [13.0, { R: [0.110, 0.030, -0.236], n: [-0.18, 0, 0], lk: 0, h: [0.008, -0.026, -0.044] }, 'x'], [13.18, { R: [0.110, -0.050, -0.240] }], [13.5, { R: [0.110, 0.034, -0.236], n: [-0.18, 0, 0], h: [0.008, -0.030, -0.044] }, 'x'], [13.68, { R: [0.110, -0.040, -0.238], L: [0.120, -0.060, -0.080], Lq: [0.3, 0.1, 0], Lp: [1, -0.4, 0.4] }],
    [14.0, { R: [0.110, -0.045, -0.235], Rq: [0, 0, 0], L: [0.010, 0.050, -0.220], Lq: [0.3, 0, 0], Lp: [1, -0.5, 0.2], b: [-0.05, 0, 0], n: [-0.20, 0, 0.08], r: [0, 0, 0], h: [0.004, -0.016, -0.036] }], [14.5, { L: [0.010, 0.070, -0.215], R: [0.110, -0.045, -0.235], n: [-0.16, 0, 0.08], b: [-0.04, 0, 0] }], [14.72, { L: [0.070, 0.080, -0.200], n: [-0.20, 0, 0.04], b: [-0.04, 0, 0] }],
    // well.
    [15.0, { h: [0, -0.036, -0.020], b: [-0.02, 0, 0], n: [0.04, 0, 0.16], s: [0.054, 0.054], R: [0.130, -0.050, -0.220], L: [0.150, 0.020, -0.215], Lq: [1.2, -0.4, 0], Lp: [0.9, -0.5, 0.3], lk: 0.9, kn: [0.25, 0.25] }, 'x'], [15.35, { s: [0.010, 0.010], h: [0, -0.018, -0.016] }], [15.7, { h: [0, -0.012, -0.004], R: [0.120, -0.050, -0.180], Rp: [1, -0.4, 0.4], L: [0.150, 0.010, -0.210], Lq: [1.2, -0.4, 0], n: [0.03, 0, 0.12], lk: 0.8, s: [0, 0], kn: [0.02, 0.02] }],
    [16.15, { h: [0, -0.012, 0.004], R: [0.215, -0.130, -0.020], L: [0.205, -0.120, -0.050], Lq: [0.6, 0.2, 0], b: [0.02, 0, 0], n: [0.03, 0.05, 0.06], lk: 0.4 }], [16.55, { ...BEHIND, s: [0.014, 0.014], n: [0.02, 0.18, 0.08], lk: 0 }],
  ],
  pre(b, spb, bounce) {
    live(b, 16, 0.5);
    // heel to toe, heel to toe
    const w = 1 - ss(2.3, 2.6, b) + (b > 16.55 ? ss(16.55, 16.95, b) : 0), c = cos((b - 1) * TAU); if (w > 0) { const p = c > 0 ? 0.26 * c : 0.42 * c; add('Lt', 0, p * w); add('Rt', 0, p * w); add('h', 2, (c > 0 ? 0.014 * c : 0.034 * c) * w); add('h', 1, (c > 0 ? 0 : 0.026 * -c) * w); add('b', 0, -0.05 * c * w); }
    // on the toes when they come out
    const t = win(3.72, 3.98, 4.5, 4.78, b); V[O.Lt] += -0.50 * t; V[O.Rt] += -0.34 * t;
    for (const n of [5, 6]) { const e = hit(b, n, 0.35, 0.5); add('h', 1, -0.022 * e * bounce); add('L', 2, -0.024 * e); add('R', 2, -0.024 * e); add('n', 0, -0.12 * e); add('h', 2, -0.010 * e); }
    const f = win(8.8, 9.0, 15.4, 15.6, b) + win(2.9, 3.05, 6.4, 6.6, b); add('Lt', 0, -0.14 * f * (1 - t));                 // the back heel comes up a little
    const pat = win(15.0, 15.1, 15.6, 15.8, b); add('L', 1, -0.030 * pat * sin((b - 15.1) * TAU * 2));
  },
  post(b) {
    // both hands round the paper
    const g = win(3.72, 3.95, 15.75, 16.1, b); if (g > 0) { bunchAt(b, BU); grip(1, BU.x * SC, BU.y * SC, BU.z * SC, BU.ux, BU.uy, BU.uz, g, 0.9, -0.8, 0.25); }
    const w = win(3.80, 3.99, 7.9, 8.4, b); if (w > 0) { handAt(1, GH); grip(-1, GH.p[0] - 0.012 * SC, GH.p[1] - 0.066 * SC, GH.p[2] + 0.024 * SC, 0.30, 0.90, -0.3, w, 0.9, -0.8, 0.2); }
    const u = win(13.80, 14.05, 14.52, 14.66, b); if (u > 0) { bunchAt(b, BU); const q = stemAt(b, BU, 0, BU.s); fingerTip(-1, q[0] * SC - 0.012 * SC, q[1] * SC, q[2] * SC, u); }
  },
  gaze: (b) => (b > 0.9 && b < 1.6 ? [-2.4, 1.5, -1.4] : b > 1.6 && b < 2.6 ? [2.4, 1.5, -1.4] : b > 10.95 && b < 12.4 ? [0.08, 1.2, -0.55] : b > 12.95 && b < 14.8 ? [0.08, 1.25, -0.5] : null),
  face: [[1, 'secret'], [2.7, 'sweet'], [3.9, 'beam'], [6.9, 'bliss'], [8.7, 'beam'], [10.8, 'worry'], [12.5, 'stiff'], [12.95, 'frown'], [13.85, 'hope'], [14.62, 'worry'], [15, 'sorryish'], [15.9, 'sweet'], [16.6, 'secret']],
  faceOf: { tendha: [[1, 'smug'], [3.9, 'warm'], [6.9, 'bliss'], [8.7, 'smug'], [10.8, 'brow'], [12.5, 'stiff'], [12.95, 'stern'], [13.85, 'calm'], [14.62, 'brow'], [15, 'bored'], [15.9, 'smug']] },
  HR: [[1, 'grip']], HL: [[1, 'relax'], [3.9, 'grip'], [8.2, 'relax'], [13.7, 'point'], [14.9, 'flat'], [15.9, 'relax']],
};
const BU = { s: [0, 0, 0] };
/** The bunch: where it is held and which way it points (metres, builder's). */
const UPS = [[1, -0.35, -0.90, 0.25], [3.6, -0.35, -0.90, 0.25], [3.95, 0, 0.86, -0.50], [6.4, 0, 0.86, -0.50], [7.1, -0.10, 0.98, 0.02], [8.2, -0.05, 0.98, -0.10], [8.95, 0, 0.90, -0.42], [14.7, 0, 0.90, -0.42], [15.6, 0.15, 0.85, -0.50], [16.1, 0.75, -0.25, -0.60], [16.5, 0.2, -0.95, 0.25], [17, -0.35, -0.90, 0.25]];
export function bunchOf(b, h, k, o) {
  let i = 0; while (i < UPS.length - 2 && b > UPS[i + 1][0]) i++;
  const p = UPS[i], q = UPS[i + 1], u = ss(p[0], q[0], b), x = mix(p[1], q[1], u), y = mix(p[2], q[2], u), z = mix(p[3], q[3], u) * Math.min(1, E.k), l = Math.hypot(x, y, z) || 1;                 // (little room: straight up)
  o.x = h.p[0] * k; o.y = h.p[1] * k; o.z = h.p[2] * k; o.ux = x / l; o.uy = y / l; o.uz = z / l; return o;
}
function bunchAt(b, o) { handAt(1, GH); return bunchOf(b, GH, 1 / SC, o); }
/** How far flower i (0 … 6) has bowed its head: 0 fresh, 1 hanging over the fist. */
export function wilt(b, i) {
  if (b < 9.9) return 0; if (b > 16.4) return 1 - ss(16.55, 16.92, b);                   // (behind the back again)
  const from = i === 0 ? 10.0 : 10.75 + 0.16 * i, d = ss(from, from + (i === 0 ? 0.9 : 0.75), b);
  let u = d; if (i === 0 && b > 13.9) u = mix(1, 0.10, ss(13.98, 14.22, b)) + (b > 14.6 ? 0.90 * ss(14.6, 14.78, b) : 0);
  return u;
}
/** The head of flower i, metres. */
export function stemAt(b, o, i, out, u = 1) {
  const a = i === 0 ? 0 : (i - 1) * TAU / 6 + 0.35, sp = i === 0 ? 0 : 0.36, L = (i === 0 ? 0.265 : 0.235 - 0.012 * (i % 3)), w = wilt(b, i);
  // two directions square to the bunch
  let ax = 1 - o.ux * o.ux, ay = -o.ux * o.uy, az = -o.ux * o.uz; const l = Math.hypot(ax, ay, az) || 1; ax /= l; ay /= l; az /= l; const cx = o.uy * az - o.uz * ay, cy = o.uz * ax - o.ux * az, cz = o.ux * ay - o.uy * ax;
  const ca = cos(a) * sin(sp), sa = sin(a) * sin(sp), co = cos(sp), dx = o.ux * co + ax * ca + cx * sa, dy = o.uy * co + ay * ca + cy * sa, dz = o.uz * co + az * ca + cz * sa;
  // fresh: along its direction. wilted: up for a hand's breadth, over, and down
  const ox = i === 0 ? -0.35 : dx * 1.8, oz = (i === 0 ? -0.22 : dz * 1.1 - 0.08) * Math.min(1, E.k), m = Math.hypot(ox, oz) || 1, s = u * L, th = w * 2.90, F = 0.075, B = 0.60 * L, r = Math.max(1e-4, th) / (B - F * 0.6 * w), s0 = Math.min(s, F * 0.6 * w), sb = Math.max(0, Math.min(s, B) - s0), sl = Math.max(0, s - B), e = r * (B - F * 0.6 * w);
  const h = th < 0.01 ? 0 : (1 - cos(r * sb)) / r + sl * sin(e), v = th < 0.01 ? s : s0 + sin(r * sb) / r + sl * cos(e);
  out[0] = o.x + dx * v + ox / m * h; out[1] = o.y + dy * v - 0.10 * h; out[2] = o.z + dz * v + oz / m * h; return out;
}
/** A fingertip onto a point of the stage. */
function fingerTip(side, x, y, z, w) { grip(side, x - side * -0.02 * SC, y - 0.075 * SC, z + 0.045 * SC, 0.3, 0.5, 0.8, w, 0.9, -0.7, 0.3); }

/* ============================================================================================ little room */

const between = (r, t) => { let i = 0; while (i < t.length - 2 && r > t[i + 1][0]) i++; const a = t[i], b = t[i + 1], u = c01((r - a[0]) / (b[0] - a[0])); return mix(a[1], b[1], u); };
/**
 * What becomes of a move on `r` metres of floor (all of this is a pure function of r, so that friends see the same):
 *   kx kz: feet and trunk travel that much less; ox oz: the whole of it moves over (builder's metres), so that a chair or a trolley stands
 *   where the player stands; way: 1 = he is on his way; arm: how far from the chest a hand may go; and what each move's props need to know.
 */
const LITTLE = {
  statue(r, o) { o.kx = o.kz = Math.min(1, (r - 0.03) / 0.70); },                                     // the plinth gets smaller, he does not
  throne(r, o) { o.oz = -CHAIR.z; o.stool = r < 0.65; },                                             // no room for wheels: a stool that turns
  drip(r, o) { const k = o.kx = o.kz = between(r, [[0.35, 0.5], [0.45, 0.75], [0.6, 1]]); o.cz = DC; o.oz = -DC; o.away = between(r, [[0.35, 0.08], [0.45, 0.2], [0.6, 0.5], [0.8, 0.8]]); o.low = Math.asin(Math.min(0.8, (r - 0.03 + 0.30 * k) / 1.70)) / 0.94; },
  surf(r, o, way) { o.kx = between(r, [[0.35, 0.28], [0.45, 0.38], [0.6, 0.55], [0.8, 0.80], [1.2, 1]]); o.kz = between(r, [[0.35, 0.5], [0.45, 0.7], [0.6, 0.9], [0.8, 1]]); o.cz = CART.z; o.oz = -CART.z * c01((1.2 - r) / 0.4); o.up = o.kx < 0.9; if (way) { o.kx = mix(o.kx, Math.max(0.8, o.kx), way); o.kz = mix(o.kz, Math.max(0.9, o.kz), way); } },      // (on the way it stays a trolley)
  boxing(r, o) { o.nobell = r < 0.75; o.bell = o.nobell ? -Math.min(0.5, r) : BELL.x; o.ox = o.nobell ? 0 : 0.10 * c01((0.9 - r) / 0.1); },
  roundup(r, o) { o.kx = o.kz = Math.max(0.6, o.k); o.mop = between(r, [[0.35, 0.55], [0.6, 0.72], [0.9, 1]]); },     // a smaller horse
  bedside(r, o) { o.nt = r < 0.65; if (o.nt) o.kx = o.kz = Math.max(0.55, o.k); },                    // no table: the pillow stays on the left arm, and has it there
  flip(r, o) { o.kx = o.kz = Math.max(0.6, o.k); o.round = r < 0.75; },                              // no somersault under a wall: once round in the air instead
};
export function sizeFor(id, room, space, arms, o, way = 0) {
  if (room >= space - 1e-6 && !arms) return null;
  o.r = room; o.k = Math.min(1, room / space); o.kx = o.kz = 1; o.ox = o.oz = 0; o.cz = 0;
  o.arm = Math.max(0.22, Math.min(arms ? arms - 0.10 : 9, room < 0.75 ? room - 0.10 : 9)); if (o.arm > 2) o.arm = 0;
  if (room < space) { if (LITTLE[id]) LITTLE[id](room, o, way); else o.kx = o.kz = Math.max(0.5, o.k); }
  o.z0 = o.cz * (1 - o.kz) / MOVES[id].unit;
  return o;
}

/* ============================================================================================ registration */

for (const id in MOVES) { const m = MOVES[id]; m.id = id; m.spb = 60 / m.bpm; m.curves = null; if (!m.unit) m.unit = /^(watch|statue|throne|sharp|drip)$/.test(id) ? 1 / TZ : 1 / LZ; }

/** Channels of move m at beat b (1 .. beats + 1) into V. */
function channels(m, b) {
  if (!m.curves) m.curves = compile(m.keys, m.beats);
  for (let i = 0; i < NC; i++) {
    const q = m.curves[i];
    if (!q) { V[i] = DEF[i]; continue; }
    let t = b - LAG[i] / m.spb;
    if (t < 1) t = q.T[0] <= 1 - 1e-6 || q.T.length === 1 ? t : 1;
    V[i] = at(q, t, m.spb);
  }
  const M = m.manner ? MANNER[WHO] || MANNER.casey : null;
  if (m.pre) m.pre(b, m.spb, M ? M.bounce : 1);
  if (M && M.keep) M.keep(b);
}
/** Whose body it is: 'casey' (all four), 'tendha', 'lala' … */
export const keyOf = (ch) => (ch && ((ch._dressJob && ch._dressJob.key) || ch._key || (ch.spec && ch.spec.id))) || 'casey';
export const kindOf = (ch) => { const k = keyOf(ch); return k.startsWith('casey') ? 'casey' : k; };
export const fitOf = (ch) => FIT[keyOf(ch)] || FIT.casey;
let WHO = 'casey', FT = null;
/** Everybody does the new ones in their own manner: what is added to the keys all the time, and how much they bounce. */
const MANNER = {
  casey: { bounce: 1 },
  tendha: { bounce: 0.85, keep() { V[O.b] += 0.03; V[O.n] += 0.04; } },
  lala: { bounce: 1.20, keep() { V[O.b] -= 0.01; } },
  // upright, elbows in, and the head always a little to one side
  angelina: { bounce: 0.90, keep() { V[O.b] += 0.01; V[O.n + 2] += 0.05 * c01(abs(V[O.h]) * 40) * (V[O.h] < 0 ? -1 : 1); V[O.Lp] *= 0.88; V[O.Rp] *= 0.88; } },
};
/** No room to lie down on a short trolley: instead of that it surfs on, and jumps off. */
const V2 = new Float64Array(NC);
/** The surf for this body and this way: 1 on the spot (the whole of it, or the little one), and the one on the way. */
function surfAt(b) {
  const m = MOVES.surf, w = GO ? ss(0, 1, GO.w) : 0; if (WAY) { if (b < 23.1 || b > 24.4) WAY.flip = w > 0.5 ? !WAY.tight : !E.up; if (!w ? b > 19 || b < 4.3 : b > 4.3 && b < 19.4) WAY.tight = !!w && WAY.side < 0.80; }
  if (!w) return E.up ? littleSurf(b) : channels(m, b);
  const u = !WAY.tight ? 0 : b > 12 ? ss(19.6, 20.2, b) : 1 - ss(3.45, 4.2, b);
  if (u > 0) {                                                                   // no room beside it to jump off and on: she stays up, and looks out for land once more
    const T = b > 12 ? TAU : 0; channels(m, b > 12 ? b - 16 : b + 8); V3.set(V); V3[O.g] += T; V3[O.Lt + 1] += T; V3[O.Rt + 1] += T;
    if (u < 1) { channels(m, b); for (let i = 0; i < NC; i++) V3[i] = mix(V[i], V3[i], u); }
  } else { channels(m, b); V3.set(V); }
  if (w < 1 && (E.up || u > 0)) { if (E.up) littleSurf(b); else channels(m, b); for (let i = 0; i < NC; i++) V[i] = mix(V[i], V3[i], w); } else V.set(V3);
}
const V3 = new Float64Array(NC);
function littleSurf(b) {
  const m = MOVES.surf; if (b < 19.8 || b > 24.7) return channels(m, b);
  const u = 1 - win(19.8, 20.25, 24.0, 24.6, b);
  channels(m, b - 16); V2.set(V); V2[O.g] += TAU; V2[O.Lt + 1] += TAU; V2[O.Rt + 1] += TAU;
  if (u <= 0) { V.set(V2); return; }
  channels(m, b < 22 ? Math.min(b, 20) : Math.max(b, 24.62));
  for (let i = 0; i < NC; i++) V[i] = mix(V2[i], V[i], u);
  if (b > 22) { const h = 0.10 * sin(PI * u); V[O.Lf + 1] += h; V[O.Rf + 1] += h; V[hY] += h * 0.6; }
}
function pose(m, t, ch) {
  W = P.W; C = P.C;
  WHO = kindOf(ch); FT = fitOf(ch); E = (ch && ch.emo) || WHOLE; WAY = m.go && ch && ch.go || null; GO = WAY && WAY.w > 0 ? WAY : null;
  SC = C.k / m.unit; if (abs(SC - 1) < 0.003) SC = 1;
  const len = m.beats * m.spb; t = ((t % len) + len) % len;
  const b = 1 + t / m.spb;
  if (m === MOVES.surf) surfAt(b); else channels(m, b);
  if (GO) m.go(b, m.spb, GO, ss(0, 1, GO.w));
  write();
  if (GO && m.duck) m.duck(GO);
  if (m.post) m.post(b, m.spb);
  joints(b);
}
/** For registerAnims (characters.js). `em_shade` is the shadow of `em_shadow`, `em_shade_bless` that of `em_bless`. */
export function makeMoves(p) {
  P = p; A = p.at;
  const out = {};
  for (const id in MOVES) out['em_' + id] = { fn: (t, ch) => pose(MOVES[id], t, ch) };
  out.em_shade = { fn: (t, ch) => {
    GO = null; const m = MOVES.shadow, len = m.beats * m.spb, keepJ = J.b;
    W = P.W; C = P.C; E = (ch && ch.emo) || WHOLE; SC = 1;
    const s = shadeAt(1 + (((t % len) + len) % len) / m.spb, shade);
    channels(m, s.b);
    if (s.mirror) mirrorV();
    if (s.bow) { add('b', 0, -0.35 * s.bow); add('r', 0, -0.35 * s.bow); add('n', 0, -0.2 * s.bow); }
    write(); J.b = keepJ;
  } };
  out.em_shade_bless = { fn: (t, ch) => {
    GO = null; const m = MOVES.bless; W = P.W; C = P.C; E = (ch && ch.emo) || WHOLE; SC = C.k / m.unit; WHO = kindOf(ch);
    const s = blessShade(beatOf('bless', t), shade);
    channels(m, s.b);
    if (s.beck > 0) { const w = s.beck, u = sin((beatOf('bless', t) - 9.75) * TAU * 2); for (const [n, x] of [['R', [0.225, 0.130, -0.110]], ['Rq', [0.2, 0.25 + 0.35 * u, 0]], ['Rp', [0.6, -1, 0.3]]]) for (let i = 0; i < 3; i++) V[O[n] + i] = mix(V[O[n] + i], x[i], w); }
    write();
  } };
  return out;
}
/** Seconds into the move → beat (1-based). */
export const beatOf = (id, t) => { const m = MOVES[id], len = m.beats * m.spb; return 1 + (((t % len) + len) % len) / m.spb; };
/** The last entry of a [[beat, value]] track at beat b. */
export function track(list, b) { let v = list[0][1]; for (let i = 0; i < list.length; i++) if (list[i][0] <= b) v = list[i][1]; return v; }
/** How far the shoulders are lifted right now, metres [left, right]. */
export const shrug = (i) => J.V[O.s + i] * J.real;
