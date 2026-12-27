// still_tendha.js — TENDHA's still in the chooser: tall and straight, turned a little to the side, one golden hand raised with the fingers half open, the other one down, and that look.
// (whoscreen.js shows it for the first seconds after the card opens; the emote "sharp" ends with the hand on his hair: handOnHair.)
import { registerAnims } from './characters.js';

/** Head space, metres for a man of 1.84 m, from the head joint: where the wrist is, where the fingers point, where the palm looks; turn: how the head is held and pole: which way the elbow goes (stage). */
const T = { turn: [0.026, 0.030, 0.0, 0.9992], wrist: [0.149, 0.166, -0.115], fingers: [-0.8, 0.51, 0.3], palm: [-0.198, -0.980, 0.004], pole: [0.42, -0.81, -0.41], chest: [-0.03, 0.08, 0.03], neck: [-0.05, 0, 0], other: [0.05, 0.10, 0.2, 0.16], curl: [0.10, 0.14, 0.13, 0.17, 0.16, 0.20, 0.20, 0.24, -0.06, 0.08, -0.05, 0.05] };
/** The raised hand, metres on the stage for a man of 1.84 m: wrist, where the fingers point, where the palm looks, which way the elbow goes; how the head is held (over the chest); the fingers. */
const S = { wrist: [0.285, 1.365, -0.215], fingers: [0.40, 0.88, 0.0], palm: [-0.80, 0.25, -0.10], pole: [0.40, -0.90, 0.35], turn: [-0.055, 0.060, -0.015, 0.996], chest: [-0.02, 0.06, 0.015], curl: [0.22, 0.42, 0.38, 0.58, 0.50, 0.70, 0.60, 0.82, -0.50, 0.0, 0.0, 0.15] };
const v = [0, 0, 0], q = new Float32Array(4), h = new Float32Array(4), p = new Float32Array(3), a = new Float32Array(4), f3 = [0, 0, 0], p3 = [0, 0, 0], w3 = [0, 0, 0];
const unit = (o) => { const l = Math.hypot(o[0], o[1], o[2]) || 1; o[0] /= l; o[1] /= l; o[2] /= l; return o; };
/** The turn that takes −Y to the fingers and −Z to the thumb's side (right hand, palm along −X). */
function basis(out, f, n) {
  unit(f); const d = f[0] * n[0] + f[1] * n[1] + f[2] * n[2]; for (let i = 0; i < 3; i++) n[i] -= d * f[i]; unit(n);
  const X = [-n[0], -n[1], -n[2]], Y = [-f[0], -f[1], -f[2]], Z = [X[1] * Y[2] - X[2] * Y[1], X[2] * Y[0] - X[0] * Y[2], X[0] * Y[1] - X[1] * Y[0]], t = X[0] + Y[1] + Z[2];
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; out[3] = s / 4; out[0] = (Y[2] - Z[1]) / s; out[1] = (Z[0] - X[2]) / s; out[2] = (X[1] - Y[0]) / s; }
  else if (X[0] > Y[1] && X[0] > Z[2]) { const s = Math.sqrt(1 + X[0] - Y[1] - Z[2]) * 2; out[3] = (Y[2] - Z[1]) / s; out[0] = s / 4; out[1] = (Y[0] + X[1]) / s; out[2] = (Z[0] + X[2]) / s; }
  else if (Y[1] > Z[2]) { const s = Math.sqrt(1 + Y[1] - X[0] - Z[2]) * 2; out[3] = (Z[0] - X[2]) / s; out[0] = (Y[0] + X[1]) / s; out[1] = s / 4; out[2] = (Z[1] + Y[2]) / s; }
  else { const s = Math.sqrt(1 + Z[2] - X[0] - Y[1]) * 2; out[3] = (X[1] - Y[0]) / s; out[0] = (Z[0] + X[2]) / s; out[1] = (Z[1] + Y[2]) / s; out[2] = s / 4; }
}
/** The right hand turned as wished on the stage, whatever the forearm does. */
function setHand(P, f, n) {
  const W = P.W, s = P.at.SHR, g = P.frame();
  P.qMul(q, 0, g.q, 0, W, s); P.qMul(q, 0, q, 0, W, s + 4); q[0] = -q[0]; q[1] = -q[1]; q[2] = -q[2];
  basis(a, f, n); P.qMul(W, s + 8, q, 0, a, 0);
}
/** The right hand flat on the hair, with the pose of the head as it is; lift: metres away from it, back: metres over it towards the back of the head (it is a little higher there). */
export function handOnHair(P, o = T, lift = 0, back = 0) {
  const C = P.C, W = P.W, A = P.at, u = C.k / 1.848, f = P.frame();
  P.qRot(f.q, 0, 0, C.neckOff, -0.004 * C.k, v); p[0] = f.p[0] + v[0]; p[1] = f.p[1] + v[1]; p[2] = f.p[2] + v[2];
  P.qMul(q, 0, f.q, 0, W, A.NK); P.qRot(q, 0, 0, C.headOff, 0.004 * C.k, v); p[0] += v[0]; p[1] += v[1]; p[2] += v[2];
  P.qMul(h, 0, q, 0, W, A.HD);
  P.qRot(h, 0, o.wrist[0] * u, (o.wrist[1] + lift + 0.08 * back) * u, (o.wrist[2] + back) * u, w3); P.qRot(h, 0, o.fingers[0], o.fingers[1], o.fingers[2], f3); P.qRot(h, 0, o.palm[0], o.palm[1], o.palm[2], p3);
  P.armIKRoot(1, p[0] + w3[0], p[1] + w3[1], p[2] + w3[2], o.pole[0], o.pole[1], o.pole[2], 0.55);
  setHand(P, f3, p3);
}
/** The head turned as wished, whatever is under it. */
function hold(P, t) { const W = P.W, A = P.at; P.qMul(q, 0, P.frame().q, 0, W, A.NK); q[0] = -q[0]; q[1] = -q[1]; q[2] = -q[2]; a.set(t); P.qMul(W, A.HD, q, 0, a, 0); }
export const POSE = { anim: 'pose_tendha', face: 'stern', yaw: -0.36, view: { top: 1.99, tall: 1.40, wide: 0.98, eye: 1.32, aside: 0 }, hands: { L: 'relax', R: S.curl }, hair: T.curl, T, S };
registerAnims((P) => ({
  pose_tendha: { fn: (t) => {
    const k = P.C.k, u = k / 1.848, b = Math.sin(t * 1.25), c = Math.sin(t * 0.83 + 1);
    P.stand();
    P.hips(0.008 * k, -0.004 * k, 0, 0, 0.03, 0.02); P.spine(-0.03, 0.02, -0.01); P.chest(S.chest[0] + 0.010 * b, S.chest[1], S.chest[2]);
    P.neck(-0.03, 0, 0); hold(P, S.turn);
    P.arm(-1, 0.02, 0.10 + 0.004 * b, 0.20, 0.14);
    P.armIKRoot(1, S.wrist[0] * u, (S.wrist[1] + 0.006 * b) * u, (S.wrist[2] + 0.004 * c) * u, S.pole[0], S.pole[1], S.pole[2], 0.3);
    f3[0] = S.fingers[0] + 0.03 * c; f3[1] = S.fingers[1]; f3[2] = S.fingers[2]; p3[0] = S.palm[0]; p3[1] = S.palm[1]; p3[2] = S.palm[2];
    setHand(P, f3, p3);
    P.W[P.at.LOOK] = 0.0; P.W[P.at.BREATH] = b;
  } },
}));
