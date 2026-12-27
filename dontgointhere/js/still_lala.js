// still_lala.js — LALA's still in the chooser: feet apart, arms a little off the body, the hands half closed, a calm mouth, the eyes on you.
// (whoscreen.js shows it for the first seconds after the card opens.)
import { registerAnims } from './characters.js';

/** foot: [side, height above the ankle's own, forward (−z), toes out]; arm: [forward, away from the body, turn, bend at the elbow] */
const T = { footR: [0.098, 0.085, 0.62], footL: [0.104, -0.075, 0.16], armR: [0.02, 0.165, 0.30, 0.30], armL: [0.05, 0.185, 0.34, 0.36] };
export const POSE = { anim: 'pose_lala', face: 'lala', yaw: -0.38, view: { top: 1.86, tall: 1.97, wide: 1.02, eye: 1.18, aside: 0 }, hands: { L: 'loose', R: 'loose' }, T };
registerAnims((P) => ({
  pose_lala: { fn: (t) => {
    const k = P.C.k, b = Math.sin(t * 1.25), o = POSE.T;
    P.stand();
    P.hips(0.002 * k, -0.022 * k, 0.004 * k, 0, 0.02, 0.012); P.spine(-0.02, 0.0, -0.008); P.chest(-0.02 + 0.010 * b, 0.02, -0.006);
    P.neck(-0.04, 0.08, 0.0); P.head(0.05 - 0.006 * b, 0.10, -0.01);
    P.arm(1, o.armR[0], o.armR[1] + 0.004 * b, o.armR[2], o.armR[3], 0.1, 0.05); P.arm(-1, o.armL[0], o.armL[1] + 0.004 * b, o.armL[2], o.armL[3], 0.1, 0.05);
    P.foot(1, o.footR[0] * k, P.C.ankleY, o.footR[1] * k, 0, o.footR[2]); P.foot(-1, o.footL[0] * k, P.C.ankleY, o.footL[1] * k, 0, o.footL[2]);
    P.pole(1, 0.45, 0, -1); P.pole(-1, -0.16, 0, -1);
    P.W[P.at.LOOK] = 0.25; P.W[P.at.BREATH] = b;
  } },
}));
