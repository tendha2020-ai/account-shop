// pose_angelina.js — ANGELINA's still in the chooser: chin on a gloved fist, the smallest smile, the eyes on you.
// (whoscreen.js shows it for the first seconds after the card opens.)
import { registerAnims } from './characters.js';

const T = { arm: [0.030, 0.132, -0.104], pole: [0.2, -1, -0.3], hand: [-0.35, 0.55, 0], other: [0.05, 0.10, 0.12, 0.25], head: [-0.04, 0.05, 0.05] };
export const POSE = { anim: 'pose_angelina', face: 'angelina', yaw: -0.04, view: { top: 1.86, tall: 0.70, wide: 0.63, eye: 1.47, aside: 0 }, hands: { L: 'relax', R: 'fist' }, T };
registerAnims((P) => ({
  pose_angelina: { fn: (t) => {
    const k = P.C.k, b = Math.sin(t * 1.25), o = POSE.T;
    P.stand();
    P.hips(-0.012 * k, -0.005 * k, 0, 0, -0.02, -0.02); P.spine(-0.02, 0.02, 0.02); P.chest(0.02 + 0.008 * b, 0.02, 0.02);
    P.neck(0.02, 0, 0); P.head(o.head[0] - 0.004 * b, o.head[1], o.head[2]);
    P.arm(-1, o.other[0], o.other[1] + 0.004 * b, o.other[2], o.other[3]);
    P.armIK(1, o.arm[0] * k, (o.arm[1] - 0.0015 * b) * k, o.arm[2] * k, o.pole[0], o.pole[1], o.pole[2], o.hand[0], o.hand[1], o.hand[2]);
    P.W[P.at.LOOK] = 0.25; P.W[P.at.BREATH] = b;
  } },
}));
