// still_angelina.js — ANGELINA's still in the chooser: arms crossed, the weight on one leg, the eyes on you.
// (whoscreen.js shows it for the first seconds after the card opens.)
import { registerAnims } from './characters.js';

const T = {
  // wrists in chest space (in units of k), where the elbows point, [turn of the forearm, bend, sideways] of the hand
  L: [0.036, 0.008, -0.150], pL: [-0.8, -0.5, 0.1], hL: [0.3, -0.58, 0.10],
  R: [-0.040, -0.004, -0.100], pR: [0.8, -0.5, 0.1], hR: [0.1, 0.80, 0.10],
  head: [-0.02, 0.10, 0.09],
  // foot: [side, height above the ankle's own, forward (−z), toes out]
  footR: [0.120, 0.050, 0.50], footL: [0.168, -0.050, 0.30],
  // the fingers a little spread, each one bent a bit more than the one before
  open: [0.05, 0.12, 0.10, 0.18, 0.16, 0.24, 0.24, 0.30, -0.10, 0.05, -0.05, 0.25],
};
export const POSE = { anim: 'pose_angelina', face: 'angelina', yaw: -0.40, view: { top: 1.86, tall: 1.40, wide: 0.88, eye: 1.30, aside: 0 }, hands: { L: T.open, R: T.open }, T };
registerAnims((P) => ({
  pose_angelina: { fn: (t) => {
    const k = P.C.k, b = Math.sin(t * 1.25), o = POSE.T, up = 0.0015 * b;
    P.stand();
    P.hips(0.014 * k, -0.030 * k, 0, 0, 0.06, 0.035); P.spine(-0.03, -0.03, -0.03); P.chest(-0.02 + 0.008 * b, -0.04, -0.03);
    P.neck(0.02, 0, 0); P.head(o.head[0] - 0.004 * b, o.head[1], o.head[2]);
    P.armIK(-1, o.L[0] * k, (o.L[1] + up) * k, o.L[2] * k, ...o.pL, ...o.hL);
    P.armIK(1, o.R[0] * k, (o.R[1] + up) * k, o.R[2] * k, ...o.pR, ...o.hR);
    P.foot(1, o.footR[0] * k, P.C.ankleY, o.footR[1] * k, 0, o.footR[2]); P.foot(-1, o.footL[0] * k, P.C.ankleY, o.footL[1] * k, 0, o.footL[2]);
    P.pole(1, 0.40, 0, -1); P.pole(-1, -0.25, 0, -1);
    P.W[P.at.LOOK] = 0.25; P.W[P.at.BREATH] = b;
  } },
}));
