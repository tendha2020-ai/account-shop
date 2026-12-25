// pose_lala.js — LALA's still in the chooser: one hand behind the head, a small smile, the eyes on you.
// (whoscreen.js shows it for the first seconds after the card opens.)
import { registerAnims } from './characters.js';

const T = { arm: [-0.056, 0.212, 0.066], pole: [-1, 0.10, -0.15], hand: [-0.6, 0.35, 0], other: [0.03, 0.10, 0.2, 0.22] };
export const POSE = { anim: 'pose_lala', face: 'lala', yaw: -0.22, view: { top: 1.83, tall: 0.655, wide: 0.63, eye: 1.45, aside: 0.024 }, hands: { L: 'flat', R: 'loose' }, T };
registerAnims((P) => ({
  pose_lala: { fn: (t) => {
    const k = P.C.k, b = Math.sin(t * 1.25), o = POSE.T;
    P.stand();
    P.hips(0.014 * k, -0.005 * k, 0, 0, 0.02, 0.03); P.spine(-0.02, -0.02, -0.06); P.chest(-0.02 + 0.010 * b, -0.05, -0.07);
    P.neck(-0.03, 0.10, -0.13); P.head(0.02 - 0.006 * b, 0.12, -0.04);
    P.arm(1, o.other[0], o.other[1] + 0.004 * b, o.other[2], o.other[3]);
    P.armIK(-1, o.arm[0] * k, (o.arm[1] + 0.001 * b) * k, o.arm[2] * k, o.pole[0], o.pole[1], o.pole[2], o.hand[0], o.hand[1], o.hand[2]);
    P.W[P.at.LOOK] = 0.25; P.W[P.at.BREATH] = b;
  } },
}));
