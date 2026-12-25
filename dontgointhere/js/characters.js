// characters.js — procedural low-poly people and the pose/animation system that drives them.
//
// A character is a small skeleton of Object3D pivots (hips, spine, chest, neck, head, two-bone arms and legs)
// carrying lofted low-poly meshes. Animation is fully procedural: every named animation is a function that
// writes a POSE (hip transform, joint quaternions, foot targets in root space). Poses are cross-faded, the
// legs are solved with analytic two-bone IK from the blended foot targets (so feet stay planted and never
// sink through the floor while blending), and head tracking is layered on top.
//
// Conventions: metres, Y up, the character faces −Z at rotation.y = 0, its right hand is on +X.
// Root motion is never applied — actors.js moves `character.group`.
//
// Placement notes for scripted poses (all relative to character.group):
//   sit / type / slump : the pelvis is over the origin at seat height (character.seatHeight, 0.46 m); feet in front (−Z).
//   lie*               : the body is centred on the origin, lying along Z with the HEAD toward +Z and the feet
//                        toward −Z, back resting on local y = 0 — put group.position.y at the mattress top.
//   lean_wall          : the wall is 0.32 m behind the origin (+Z).
//   stand_face_wall    : the wall is ~0.3 m in front of the origin (−Z).
//   drag               : the body faces −Z but the gait is a backwards walk (move the group toward its +Z).
//   push               : hands close on a cart handle ~0.97 m high, ~0.45 m in front of the origin.
//   work_bent / stab   : the work is on a bed ~0.5 m in front of the origin (hands end ~0.8–0.9 m above the floor).
//                        `stab` turns the right wrist so an item attached with the default grip points down into the bed.
//   mop                : attach makeHeldItem('mop') to 'handR'; both hands follow its shaft.
//   point / reach      : aim at the lookAt() target when one is set, straight ahead otherwise.
//   still, slump, lie_dead, lie_side, cower, stand_face_wall ignore lookAt(); stand_stare follows it hardest.

import { THREE, clamp, clamp01, lerp, damp } from './core.js';
import { pumpDressing, undress, buildViewHands, dressPerson } from './people.js';
import { castKey, setArmband } from './avatars.js';

const PI = Math.PI, TAU = PI * 2;
const sin = Math.sin, cos = Math.cos;
const frac = (v) => v - Math.floor(v);
const ease = (u) => u * u * (3 - 2 * u);
const ease5 = (u) => u * u * u * (u * (u * 6 - 15) + 10);
const sstep = (a, b, v) => ease(clamp01((v - a) / (b - a)));
function hash1(n) { const s = sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
/** Smooth 1D value noise, −1..1. */
function vn(x) { const i = Math.floor(x), f = x - i; return lerp(hash1(i), hash1(i + 1), f * f * (3 - 2 * f)) * 2 - 1; }

/* ============================================================ array quaternion maths (no allocation) */

let _x = 0, _y = 0, _z = 0;   // vector results

function qXYZ(o, i, x, y, z) {
  const c1 = cos(x / 2), c2 = cos(y / 2), c3 = cos(z / 2), s1 = sin(x / 2), s2 = sin(y / 2), s3 = sin(z / 2);
  o[i] = s1 * c2 * c3 + c1 * s2 * s3; o[i + 1] = c1 * s2 * c3 - s1 * c2 * s3;
  o[i + 2] = c1 * c2 * s3 + s1 * s2 * c3; o[i + 3] = c1 * c2 * c3 - s1 * s2 * s3;
}
function qYXZ(o, i, x, y, z) {
  const c1 = cos(x / 2), c2 = cos(y / 2), c3 = cos(z / 2), s1 = sin(x / 2), s2 = sin(y / 2), s3 = sin(z / 2);
  o[i] = s1 * c2 * c3 + c1 * s2 * s3; o[i + 1] = c1 * s2 * c3 - s1 * c2 * s3;
  o[i + 2] = c1 * c2 * s3 - s1 * s2 * c3; o[i + 3] = c1 * c2 * c3 + s1 * s2 * s3;
}
function qMul(o, oi, a, ai, b, bi) {
  const ax = a[ai], ay = a[ai + 1], az = a[ai + 2], aw = a[ai + 3];
  const bx = b[bi], by = b[bi + 1], bz = b[bi + 2], bw = b[bi + 3];
  o[oi] = ax * bw + aw * bx + ay * bz - az * by;
  o[oi + 1] = ay * bw + aw * by + az * bx - ax * bz;
  o[oi + 2] = az * bw + aw * bz + ax * by - ay * bx;
  o[oi + 3] = aw * bw - ax * bx - ay * by - az * bz;
}
/** o = conj(a) * b */
function qConjMul(o, oi, a, ai, b, bi) {
  const ax = -a[ai], ay = -a[ai + 1], az = -a[ai + 2], aw = a[ai + 3];
  const bx = b[bi], by = b[bi + 1], bz = b[bi + 2], bw = b[bi + 3];
  o[oi] = ax * bw + aw * bx + ay * bz - az * by;
  o[oi + 1] = ay * bw + aw * by + az * bx - ax * bz;
  o[oi + 2] = az * bw + aw * bz + ax * by - ay * bx;
  o[oi + 3] = aw * bw - ax * bx - ay * by - az * bz;
}
function qRot(q, i, x, y, z) {
  const qx = q[i], qy = q[i + 1], qz = q[i + 2], qw = q[i + 3];
  const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  _x = x + qw * tx + qy * tz - qz * ty; _y = y + qw * ty + qz * tx - qx * tz; _z = z + qw * tz + qx * ty - qy * tx;
}
function qRotInv(q, i, x, y, z) {
  const qx = -q[i], qy = -q[i + 1], qz = -q[i + 2], qw = q[i + 3];
  const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  _x = x + qw * tx + qy * tz - qz * ty; _y = y + qw * ty + qz * tx - qx * tz; _z = z + qw * tz + qx * ty - qy * tx;
}
/** Quaternion from an orthonormal basis given as columns X, Y, Z. */
function qBasis(o, i, m11, m21, m31, m12, m22, m32, m13, m23, m33) {
  const tr = m11 + m22 + m33;
  if (tr > 0) {
    const s = 0.5 / Math.sqrt(tr + 1);
    o[i + 3] = 0.25 / s; o[i] = (m32 - m23) * s; o[i + 1] = (m13 - m31) * s; o[i + 2] = (m21 - m12) * s;
  } else if (m11 > m22 && m11 > m33) {
    const s = 2 * Math.sqrt(1 + m11 - m22 - m33);
    o[i + 3] = (m32 - m23) / s; o[i] = 0.25 * s; o[i + 1] = (m12 + m21) / s; o[i + 2] = (m13 + m31) / s;
  } else if (m22 > m33) {
    const s = 2 * Math.sqrt(1 + m22 - m11 - m33);
    o[i + 3] = (m13 - m31) / s; o[i] = (m12 + m21) / s; o[i + 1] = 0.25 * s; o[i + 2] = (m23 + m32) / s;
  } else {
    const s = 2 * Math.sqrt(1 + m33 - m11 - m22);
    o[i + 3] = (m21 - m12) / s; o[i] = (m13 + m31) / s; o[i + 1] = (m23 + m32) / s; o[i + 2] = 0.25 * s;
  }
}
/** Shortest rotation taking unit vector a to unit vector b. */
function qFromTo(o, i, ax, ay, az, bx, by, bz) {
  let w = 1 + ax * bx + ay * by + az * bz;
  let x, y, z;
  if (w < 1e-5) {            // opposite: any perpendicular axis
    w = 0;
    if (Math.abs(ax) > Math.abs(az)) { x = -ay; y = ax; z = 0; } else { x = 0; y = -az; z = ay; }
  } else { x = ay * bz - az * by; y = az * bx - ax * bz; z = ax * by - ay * bx; }
  const l = Math.hypot(x, y, z, w) || 1;
  o[i] = x / l; o[i + 1] = y / l; o[i + 2] = z / l; o[i + 3] = w / l;
}

const IQ1 = new Float32Array(4), IQ2 = new Float32Array(4), TQ = new Float32Array(4), TQ2 = new Float32Array(4);
const QX90 = new Float32Array([Math.SQRT1_2, 0, 0, Math.SQRT1_2]);

/**
 * Analytic two-bone IK. A = root joint, T = target for the end joint, P = direction the middle joint should
 * point toward. Results: IQ1 / IQ2 = orientation of the upper / lower bone in the space of the inputs.
 * Bones hang along −Y at identity. Legs flex with −X at the knee, arms with +X at the elbow.
 */
function limbIK(ax, ay, az, tx, ty, tz, px, py, pz, l1, l2, isArm) {
  let dx = tx - ax, dy = ty - ay, dz = tz - az;
  let d = Math.hypot(dx, dy, dz);
  if (d < 1e-5) { dx = 0; dy = -1; dz = 0; d = 1; }
  const nx = dx / d, ny = dy / d, nz = dz / d;
  const maxD = (l1 + l2) * 0.9985, minD = Math.abs(l1 - l2) + 0.02;
  const dd = d > maxD ? maxD : d < minD ? minD : d;
  const kk = px * nx + py * ny + pz * nz;
  let mx = px - nx * kk, my = py - ny * kk, mz = pz - nz * kk;
  let ml = Math.hypot(mx, my, mz);
  if (ml < 1e-4) {                       // pole parallel to the limb: pick a stable perpendicular
    if (Math.abs(ny) < 0.9) { mx = -nx * ny; my = 1 - ny * ny; mz = -nz * ny; } else { mx = -nx * nz; my = -ny * nz; mz = 1 - nz * nz; }
    ml = Math.hypot(mx, my, mz) || 1;
    if (!isArm) { mx = -mx; my = -my; mz = -mz; }
  }
  mx /= ml; my /= ml; mz /= ml;
  const ca = clamp((l1 * l1 + dd * dd - l2 * l2) / (2 * l1 * dd), -1, 1), sa = Math.sqrt(1 - ca * ca);
  const kx = (nx * ca + mx * sa) * l1, ky = (ny * ca + my * sa) * l1, kz = (nz * ca + mz * sa) * l1;   // middle joint − A
  const ex = nx * dd - kx, ey = ny * dd - ky, ez = nz * dd - kz;                                           // end − middle
  let hx, hy, hz;                         // hinge axis = bone X
  if (isArm) { hx = my * nz - mz * ny; hy = mz * nx - mx * nz; hz = mx * ny - my * nx; }
  else { hx = ny * mz - nz * my; hy = nz * mx - nx * mz; hz = nx * my - ny * mx; }
  let yx = -kx / l1, yy = -ky / l1, yz = -kz / l1;
  qBasis(IQ1, 0, hx, hy, hz, yx, yy, yz, hy * yz - hz * yy, hz * yx - hx * yz, hx * yy - hy * yx);
  const el = Math.hypot(ex, ey, ez) || 1;
  yx = -ex / el; yy = -ey / el; yz = -ez / el;
  qBasis(IQ2, 0, hx, hy, hz, yx, yy, yz, hy * yz - hz * yy, hz * yx - hx * yz, hx * yy - hy * yx);
}

/* ================================================================================ skeleton proportions */

// Normalised to a body whose chin is at CHIN (the head adds 1/7.5 of the height on top).
const B = {
  CHIN: 0.8667, ANKLE: 0.046, KNEE: 0.285, HIP: 0.53, SPINE: 0.605, CHEST: 0.715, SHOULDER: 0.812, NECK: 0.838,
  HIP_X: 0.05, SH_X: 0.108, UPPER: 0.165, FORE: 0.148, THIGH: 0.245, SHIN: 0.239,
  HEEL: 0.034, BALL: 0.112, TOE: 0.118,
};

/* ========================================================================================= pose buffer */

// Offsets into a pose (Float32Array).
const HP = 0, HQ = 3, SP = 7, CH = 11, NK = 15, HD = 19,
  SHL = 23, SHR = 35,                // shoulder, elbow (+4), wrist (+8)
  FLP = 47, FLQ = 50, FLK = 54,      // left foot: ankle position (root space), foot orientation, knee direction
  FRP = 57, FRQ = 60, FRK = 64,
  LOOK = 67, BREATH = 68, POSE_SIZE = 69;
const POSE_QUATS = [HQ, SP, CH, NK, HD, SHL, SHL + 4, SHL + 8, SHR, SHR + 4, SHR + 8, FLQ, FRQ];
const POSE_VECS = [HP, FLP, FLK, FRP, FRK];

/** Blend a → b. sgn[n] (±1 per quaternion, fixed when the fade starts) keeps each joint on one path for the whole fade. */
function blendPose(out, a, b, t, sgn) {
  const s = 1 - t;
  for (let n = 0; n < POSE_VECS.length; n++) {
    const o = POSE_VECS[n];
    out[o] = a[o] * s + b[o] * t; out[o + 1] = a[o + 1] * s + b[o + 1] * t; out[o + 2] = a[o + 2] * s + b[o + 2] * t;
  }
  out[LOOK] = a[LOOK] * s + b[LOOK] * t; out[BREATH] = a[BREATH] * s + b[BREATH] * t;
  for (let n = 0; n < POSE_QUATS.length; n++) {
    const o = POSE_QUATS[n];
    const tb = sgn[n] * t;
    const x = a[o] * s + b[o] * tb, y = a[o + 1] * s + b[o + 1] * tb, z = a[o + 2] * s + b[o + 2] * tb, w = a[o + 3] * s + b[o + 3] * tb;
    const l = Math.hypot(x, y, z, w) || 1;
    out[o] = x / l; out[o + 1] = y / l; out[o + 2] = z / l; out[o + 3] = w / l;
  }
}

/* ---- pose writers: every animation function writes into W for the character metrics C ---- */

let W = null, C = null;
let PW = 1;                 // posture weight (the "hunched" option) for the pose being written
let frameDirty = true;      // chest frame cache
const CFQ = new Float32Array(4), CFP = new Float32Array(3), FAQ = new Float32Array(8);

function hipsAbs(x, y, z, rx = 0, ry = 0, rz = 0) {
  W[HP] = x; W[HP + 1] = y; W[HP + 2] = z + C.hunchZ * PW; qYXZ(W, HQ, rx, ry, rz); frameDirty = true;
}
/** Hips relative to the standing position. */
function hips(dx, dy, dz, rx = 0, ry = 0, rz = 0) { hipsAbs(dx, C.hipY + dy, dz, rx, ry, rz); }
/** Hips for a body lying on its back (head toward +Z); rotations are in the body's own frame. */
function hipsLie(x, y, z, pitch = 0, roll = 0, bend = 0) {
  W[HP] = x; W[HP + 1] = y; W[HP + 2] = z; qXYZ(TQ, 0, pitch, roll, bend); qMul(W, HQ, QX90, 0, TQ, 0); frameDirty = true;
}
function spine(x, y = 0, z = 0) { qYXZ(W, SP, x + C.hSpine * PW, y, z); frameDirty = true; }
function chest(x, y = 0, z = 0) { qYXZ(W, CH, x + C.hChest * PW, y, z); frameDirty = true; }
function neck(x, y = 0, z = 0) { qYXZ(W, NK, x + C.hNeck * PW, y, z); }
function head(x, y = 0, z = 0) { qYXZ(W, HD, x + C.hHead * PW, y, z); }

/**
 * FK arm in anatomical terms (same numbers work for both sides): flex = swing forward, abd = away from the
 * body, rot = internal rotation, elbow = flexion, pron = forearm pronation, wFlex / wDev = wrist.
 */
function arm(side, flex, abd, rot, elbow, pron = 0, wFlex = 0, wDev = 0) {
  const s = side < 0 ? SHL : SHR;
  qXYZ(W, s, flex + C.hArm * PW, side * rot, side * (abd + (C.abd || 0)));
  qXYZ(W, s + 4, elbow, side * pron, 0);
  qXYZ(W, s + 8, wDev, 0, -side * wFlex);
}
/** IK arm: wrist target and elbow direction in CHEST space (metres from the chest pivot). */
function armIK(side, x, y, z, px, py, pz, pron = 0, wFlex = 0, wDev = 0) {
  const s = side < 0 ? SHL : SHR;
  limbIK(side * C.shX, C.shY, 0, x, y, z, px, py, pz, C.upper, C.fore, true);
  W[s] = IQ1[0]; W[s + 1] = IQ1[1]; W[s + 2] = IQ1[2]; W[s + 3] = IQ1[3];
  qConjMul(W, s + 4, IQ1, 0, IQ2, 0);
  if (pron) { qXYZ(TQ, 0, 0, side * pron, 0); qMul(W, s + 4, W, s + 4, TQ, 0); }
  qXYZ(W, s + 8, wDev, 0, -side * wFlex);
  const o = side < 0 ? 0 : 4;                     // remember the forearm orientation (chest space) for aimHand
  FAQ[o] = IQ2[0]; FAQ[o + 1] = IQ2[1]; FAQ[o + 2] = IQ2[2]; FAQ[o + 3] = IQ2[3];
  if (pron) qMul(FAQ, o, FAQ, o, TQ, 0);
}
function chestFrame() {
  if (!frameDirty) return;
  qRot(W, HQ, 0, C.spineOff, 0);
  let x = W[HP] + _x, y = W[HP + 1] + _y, z = W[HP + 2] + _z;
  qMul(CFQ, 0, W, HQ, W, SP);
  qRot(CFQ, 0, 0, C.chestOff, 0);
  CFP[0] = x + _x; CFP[1] = y + _y; CFP[2] = z + _z;
  qMul(CFQ, 0, CFQ, 0, W, CH);
  frameDirty = false;
}
/** IK arm with the wrist target and elbow direction in ROOT space (write hips/spine/chest first). */
function armIKRoot(side, x, y, z, px, py, pz, pron = 0, wFlex = 0, wDev = 0) {
  chestFrame();
  qRotInv(CFQ, 0, x - CFP[0], y - CFP[1], z - CFP[2]);
  const tx = _x, ty = _y, tz = _z;
  qRotInv(CFQ, 0, px, py, pz);
  armIK(side, tx, ty, tz, _x, _y, _z, pron, wFlex, wDev);
}
/** After an IK arm: turn the wrist so the hand's grip axis (thumb side, hand −Z) points along a ROOT-space direction. */
function aimHand(side, dx, dy, dz) {
  chestFrame();
  const o = side < 0 ? 0 : 4, s = side < 0 ? SHL : SHR;
  qMul(TQ, 0, CFQ, 0, FAQ, o);                    // forearm in root space
  qRot(TQ, 0, 0, 0, -1);
  const l = Math.hypot(dx, dy, dz) || 1;
  qFromTo(TQ2, 0, _x, _y, _z, dx / l, dy / l, dz / l);
  qMul(TQ2, 0, TQ2, 0, TQ, 0);                    // desired hand orientation in root space
  qConjMul(W, s + 8, TQ, 0, TQ2, 0);
}
/** Foot target: ankle position in root space (x is mirrored by side), pitch (+ toes up), toe-out, roll. */
function foot(side, xAbs, y, z, pitch = 0, toeOut = 0, roll = 0) {
  const o = side < 0 ? FLP : FRP;
  W[o] = side * xAbs; W[o + 1] = y; W[o + 2] = z;
  qYXZ(W, o + 3, pitch, -side * toeOut, roll);
}
function pole(side, x, y, z) {
  const o = side < 0 ? FLK : FRK, l = Math.hypot(x, y, z) || 1;
  W[o] = x / l; W[o + 1] = y / l; W[o + 2] = z / l;
}
/** FK leg (writes the equivalent foot target): flex = thigh forward, abd = outward, knee = flexion, footPitch relative to the shin. */
function legFK(side, flex, abd, knee, footPitch = 0, rot = 0) {
  const o = side < 0 ? FLP : FRP;
  qXYZ(TQ, 0, flex, side * rot, side * abd);
  qMul(TQ, 0, W, HQ, TQ, 0);                       // thigh in root space
  qRot(W, HQ, side * C.hipX, 0, 0);
  let x = W[HP] + _x, y = W[HP + 1] + _y, z = W[HP + 2] + _z;
  qRot(TQ, 0, 0, -C.thigh, 0); x += _x; y += _y; z += _z;
  qRot(TQ, 0, 0, 0, -1); pole(side, _x, _y, _z);
  qXYZ(TQ2, 0, -knee, 0, 0); qMul(TQ, 0, TQ, 0, TQ2, 0);   // shin in root space
  qRot(TQ, 0, 0, -C.shin, 0);
  W[o] = x + _x; W[o + 1] = y + _y; W[o + 2] = z + _z;
  qXYZ(TQ2, 0, footPitch, 0, 0); qMul(W, o + 3, TQ, 0, TQ2, 0);
}

/** The neutral standing pose every animation starts from. */
function stand(postureWeight = 1) {
  PW = postureWeight;
  const k = C.k;
  hips(0, -0.004 * k, 0);
  spine(-0.02); chest(-0.015); neck(-0.06); head(0.07);
  arm(-1, 0.0, 0.085, 0.18, 0.13); arm(1, 0.0, 0.085, 0.18, 0.13);
  foot(-1, C.footX, C.ankleY, -0.004 * k, 0, 0.11); foot(1, C.footX, C.ankleY, -0.004 * k, 0, 0.11);
  pole(-1, -0.1, 0, -1); pole(1, 0.1, 0, -1);
  W[LOOK] = 1; W[BREATH] = 0;
}

/* ============================================================================================== gaits */

// v = ground speed (m/s) the cycle matches at speed 1; CL = cycle length (two steps) in body units; st = stance
// fraction; u1/u2 = end of heel-strike roll / start of heel rise within the stance; strike/off = foot pitch at
// landing / leaving; F0 = where in the stance the ankle is under the hip.
const GAITS = {
  walk:  { v: 1.25, CL: 0.74, st: 0.62, u1: 0.14, u2: 0.52, strike: 0.32, off: 0.80, lift: 0.012, kickBack: 0, F0: 0.42, width: 0.046, toeOut: 0.10,
           drop: 0.018, bob: 0.011, bobPhase: 0, sway: 0.014, yaw: 0.10, roll: 0.045, lean: 0.05, hipZ: 0, headUp: 0,
           arms: 'swing', arm: 0.30, armBack: 0.8, armOff: 0.0, elbow: 0.16, elbowSw: 0.22, abd: 0.09, headBob: 0.012 },
  run:   { v: 3.3, CL: 1.30, st: 0.36, u1: 0.08, u2: 0.34, strike: 0.10, off: 0.95, lift: 0.15, kickBack: 0.16, F0: 0.30, width: 0.03, toeOut: 0.04,
           drop: 0.045, bob: 0.02, bobPhase: 0.18, sway: 0.008, yaw: 0.16, roll: 0.03, lean: 0.24, hipZ: 0.02, headUp: 0.16,
           arms: 'swing', arm: 0.80, armBack: 0.9, armOff: 0.10, elbow: 1.45, elbowSw: 0.15, abd: 0.12, headBob: 0.02 },
  creep: { v: 0.55, CL: 0.50, st: 0.70, u1: 0.22, u2: 0.60, strike: -0.20, off: 0.55, lift: 0.045, kickBack: 0, F0: 0.46, width: 0.06, toeOut: 0.16,
           drop: 0.05, bob: 0.008, bobPhase: 0, sway: 0.022, yaw: 0.07, roll: 0.03, lean: 0.22, hipZ: 0.02, headUp: 0.24,
           arms: 'creep', abd: 0.2, headBob: 0.006 },
  push:  { v: 1.0, CL: 0.62, st: 0.64, u1: 0.14, u2: 0.52, strike: 0.22, off: 0.70, lift: 0.01, kickBack: 0, F0: 0.40, width: 0.05, toeOut: 0.08,
           drop: 0.03, bob: 0.009, bobPhase: 0, sway: 0.012, yaw: 0.05, roll: 0.03, lean: 0.17, hipZ: 0.03, headUp: 0.12,
           arms: 'push', headBob: 0.008 },
  carry: { v: 1.1, CL: 0.66, st: 0.63, u1: 0.14, u2: 0.52, strike: 0.26, off: 0.75, lift: 0.011, kickBack: 0, F0: 0.42, width: 0.048, toeOut: 0.10,
           drop: 0.02, bob: 0.010, bobPhase: 0, sway: 0.013, yaw: 0.05, roll: 0.035, lean: 0.0, hipZ: 0, headUp: 0,
           arms: 'carry', headBob: 0.008 },
  drag:  { v: 0.6, CL: 0.50, st: 0.70, u1: 0.16, u2: 0.55, strike: 0.20, off: 0.50, lift: 0.02, kickBack: 0, F0: 0.50, width: 0.075, toeOut: 0.18,
           drop: 0.085, bob: 0.012, bobPhase: 0, sway: 0.02, yaw: 0.06, roll: 0.03, lean: 0.50, hipZ: 0.07, headUp: 0.10,
           arms: 'drag', back: true, headBob: 0.01 },
};
GAITS.walk_beside = { ...GAITS.walk, v: 0.95, CL: 0.62, arms: 'beside', arm: 0.18, lean: 0.03 };   // one hand on the arm of the chair

let fF = 0, fY = 0, fP = 0;   // footPath results: forward offset, ankle height, pitch

function stancePoint(u, g, D) {
  const k = C.k, ha = C.ankleY, hb = B.HEEL * k, fb = B.BALL * k;
  const fa = (g.F0 - u) * D;
  let p = 0, f = fa, y = ha;
  if (u < g.u1) {
    const e = 1 - u / g.u1;
    p = g.strike * e * e;
    const c = cos(p), s = sin(p);
    if (p > 0) { f = fa - hb + hb * c - ha * s; y = hb * s + ha * c; }           // rolling over the heel
    else if (p < 0) { f = fa + fb - fb * c - ha * s; y = -fb * s + ha * c; }     // toe-first landing
  } else if (u > g.u2) {
    const e = (u - g.u2) / (1 - g.u2);
    p = -g.off * e * e;
    const c = cos(p), s = sin(p);
    f = fa + fb - fb * c - ha * s; y = -fb * s + ha * c;                         // heel rises over the toe
  }
  fF = f; fY = y; fP = p;
}

function footPath(phi, g) {
  const k = C.k, D = g.st * g.CL * k;
  if (phi < g.st) { stancePoint(phi / g.st, g, D); return; }
  const v = (phi - g.st) / (1 - g.st);
  stancePoint(1, g, D); const f1 = fF, y1 = fY, p1 = fP;
  stancePoint(0, g, D); const f0 = fF, y0 = fY, p0 = fP;
  const s = lerp(v, ease(v), 0.75);
  const f = lerp(f1, f0, s) - g.kickBack * k * sin(PI * v) * (1 - v);
  let y = lerp(y1, y0, s) + g.lift * k * sin(PI * Math.pow(v, 0.75));
  const p = lerp(p1, p0, sstep(0.05, 0.85, v));
  // keep the toe and the heel clear of the floor through the swing
  const ha = C.ankleY, sp = sin(p), cp = cos(p);
  const low = Math.min(y + B.TOE * k * sp - ha * cp, y - B.HEEL * k * sp - ha * cp);
  const clr = (-0.004 + 0.022 * sin(PI * v)) * k;
  if (low < clr) y += clr - low;
  fF = f; fY = y; fP = p;
}

/** One leg's target and knee turned about the body's middle (gaitPose, side-steps). */
function turnLeg(side, a, toeOut) {
  const o = side < 0 ? FLP : FRP, c = cos(a), s = sin(a), x = W[o], z = W[o + 2], ko = side < 0 ? FLK : FRK;
  W[o] = x * c + z * s; W[o + 2] = z * c - x * s;
  qYXZ(W, o + 3, fP, a * 0.92 - side * toeOut, 0);
  const kc = cos(a * 0.85), ks = sin(a * 0.85), kx = W[ko], kz = W[ko + 2];
  W[ko] = kx * kc + kz * ks; W[ko + 2] = kz * kc - kx * ks;
}
/**
 * way (Character.setWay): which way the ground really goes by. The legs walk along it, forwards or in reverse, the
 * pelvis turns most of the way with them, and the back turns the shoulders to the front again.
 */
function gaitPose(g, phase, way = null) {
  stand();
  const k = C.k;
  const ph = way ? (way.rev ? way.off - phase : way.off + phase) : g.back ? -phase : phase;         // a backwards walk is a forwards walk played in reverse
  const wy = way ? way.yaw : 0, lean = way && way.rev ? -g.lean * 0.4 : g.lean;
  const c2 = cos(TAU * ph), s2 = sin(TAU * ph), c4 = cos(2 * TAU * (ph - g.bobPhase));
  hips(-g.sway * k * s2, -(g.drop + g.bob * c4) * k, g.hipZ * k, -lean * 0.4, -g.yaw * c2 + wy * 0.62, -g.roll * s2);
  spine(-lean * 0.35, g.yaw * 0.6 * c2 - wy * 0.27, g.roll * 0.5 * s2);
  chest(-lean * 0.25, g.yaw * c2 - wy * 0.27, g.roll * 0.4 * s2);
  const hb = g.headBob * cos(2 * TAU * ph + 1);
  neck(-0.07 + g.headUp * 0.4, -g.yaw * 0.3 * c2, -g.roll * 0.05 * s2);
  head(0.05 + g.headUp * 0.6 + hb, -g.yaw * 0.3 * c2, 0);
  for (let side = -1; side <= 1; side += 2) {
    footPath(frac(ph + (side < 0 ? 0 : 0.5)), g);
    foot(side, g.width * k * C.wS, fY, -fF + g.hipZ * k * 0.5, fP, g.toeOut);
    pole(side, side * (0.06 + g.toeOut * 0.6), 0, -1);
    if (wy) turnLeg(side, wy, g.toeOut);
  }
  if (g.arms === 'swing') {
    const a = cos(TAU * (ph - 0.04));
    const fr = g.armOff + g.arm * (a > 0 ? a : a * g.armBack), fl = g.armOff + g.arm * (a < 0 ? -a : -a * g.armBack);
    arm(1, fr, g.abd, 0.18, g.elbow + g.elbowSw * Math.max(0, a), 0.1, 0.08);
    arm(-1, fl, g.abd, 0.18, g.elbow + g.elbowSw * Math.max(0, -a), 0.1, 0.08);
  } else if (g.arms === 'beside') {
    const a = cos(TAU * (ph - 0.04));
    arm(-1, g.arm * (a < 0 ? -a : -a * 0.8), g.abd, 0.18, 0.2, 0.1, 0.08);
    armIKRoot(1, 0.17 * k, 0.53 * k, -0.17 * k, 0.7, -0.8, 0.6, 1.0, -0.3);
  } else if (g.arms === 'creep') {
    const a = cos(TAU * (ph - 0.06));
    arm(1, 0.34 + 0.07 * a, g.abd, 0.35, 0.55 + 0.06 * a, 0.3, 0.25);
    arm(-1, 0.34 - 0.07 * a, g.abd, 0.35, 0.55 - 0.06 * a, 0.3, 0.25);
  } else if (g.arms === 'push') {
    // a cart handle is the same height whoever pushes it (~0.97 m), only a little higher for tall people
    const hy = 0.97 * lerp(1, k / 1.72, 0.3) + 0.004 * k * c4;
    for (let side = -1; side <= 1; side += 2) armIKRoot(side, side * 0.125 * k, hy, -0.245 * k, side * 0.55, -1, 0.5, 0.9, -0.25);
  } else if (g.arms === 'carry') {
    arm(1, 0.10 + 0.02 * c4, 0.07, 0.10, 1.42, 0, 0); arm(-1, 0.10 + 0.02 * c4, 0.07, 0.10, 1.42, 0, 0);
  } else if (g.arms === 'drag') {
    const tug = 0.02 * k * s2;
    for (let side = -1; side <= 1; side += 2) armIKRoot(side, side * 0.07 * k, 0.27 * k + tug, -0.36 * k, side * 0.8, 0.1, 0.6, 0.6, 0.2);
    head(0.05 + g.headUp * 0.6 + hb - 0.25, -g.yaw * 0.3 * c2, 0);
    W[LOOK] = 0.3;
  }
}

/* ========================================================================================= animations */

function aIdle(t, ch) {
  stand();
  const k = C.k, o = ch.seed;
  // nobody stands on both feet for long: the weight settles on one hip, stays there a while, and goes over
  const n = vn(t * 0.105 + o) * 2.6, side = n / Math.sqrt(1 + n * n), free = Math.abs(side), fs = side > 0 ? -1 : 1;
  const br = sin(t * 1.3 + o), sw = side * 0.85 + 0.15 * sin(t * 0.43 + o * 1.7), tw = sin(t * 0.27 + o * 0.6);
  hips(0.024 * k * sw, -0.004 * k - 0.004 * k * free, 0.003 * k * tw, 0, 0.030 * sw + 0.012 * tw, 0.042 * sw);
  spine(-0.02 + 0.004 * br, -0.012 * sw - 0.006 * tw, -0.026 * sw);
  chest(-0.015 + 0.012 * br, -0.010 * sw, -0.020 * sw);
  neck(-0.06 - 0.006 * br, 0.05 * vn(t * 0.23 + o), 0.006 * sw);
  head(0.07 + 0.03 * vn(t * 0.17 + o * 3), 0.07 * vn(t * 0.21 + o * 5), 0.014 * sw + 0.015 * vn(t * 0.13 + o * 7));
  arm(1, 0.02 + 0.012 * br + 0.014 * tw, 0.085 + 0.006 * br + 0.015 * Math.max(0, -sw), 0.20, 0.17 + 0.03 * sin(t * 0.5 + o));
  arm(-1, 0.03 + 0.012 * br - 0.014 * tw, 0.085 + 0.006 * br + 0.015 * Math.max(0, sw), 0.20, 0.16 + 0.03 * sin(t * 0.46 + o * 2));
  // the resting leg: knee loose, foot a little ahead and turned out
  foot(fs, C.footX * (1 + 0.12 * free), C.ankleY, -0.004 * k - 0.030 * k * free, 0, 0.11 + 0.14 * free);
  W[BREATH] = br;
}

function aStill() { stand(); arm(-1, 0.02, 0.07, 0.2, 0.12); arm(1, 0.02, 0.07, 0.2, 0.12); W[LOOK] = 0; }

function aStare(t) {
  stand();
  // dead weight in the arms, chin slightly down so the eyes look out from under the brow; only the head moves
  arm(-1, 0.02, 0.07, 0.22, 0.10); arm(1, 0.02, 0.07, 0.22, 0.10);
  neck(-0.10); head(-0.03);
  W[LOOK] = 1.25; W[BREATH] = sin(t * 0.8) * 0.25;
}

function aHeadTilt(t) {
  stand();
  arm(-1, 0.02, 0.07, 0.22, 0.10); arm(1, 0.02, 0.07, 0.22, 0.10);
  const a = ease5(clamp01(t / 3.6));                       // slow, then it just stays there
  const tr = a * 0.004 * sin(t * 33) * (0.5 + 0.5 * vn(t * 1.3));
  neck(-0.07 - 0.04 * a, -0.05 * a, 0.20 * a);
  head(0.05 - 0.05 * a, -0.10 * a, 0.50 * a + tr);
  spine(0, 0, -0.02 * a); chest(0, 0, -0.03 * a);
  W[LOOK] = 0.6;
}

function aTwitch(t, ch) {
  aIdle(t * 0.6, ch);
  const slot = 0.85, n = Math.floor(t / slot), u = t - n * slot;
  const r = hash1(n * 3.1 + ch.seed), r2 = hash1(n * 7.7 + ch.seed * 2), r3 = hash1(n * 1.3 + 9);
  if (r < 0.62) {
    const e = Math.exp(-u * 9) * sin(u * 42) * (0.5 + r2);
    const dir = r3 < 0.5 ? -1 : 1;
    if (r < 0.25) {                                // head snap
      neck(-0.07, 0.25 * e * dir, 0.18 * e); head(0.05 + 0.1 * e, 0.3 * e * dir, 0.35 * e * dir);
    } else if (r < 0.45) {                         // shoulder jerk
      arm(dir, 0.04 + 0.35 * e, 0.085 + 0.3 * Math.abs(e), 0.18, 0.2 + 0.9 * Math.abs(e), 0, 0.5 * e);
      chest(0, 0.08 * e * dir, 0.07 * e * dir);
    } else {                                       // whole-spine shudder
      spine(-0.07 * Math.abs(e), 0.06 * e, 0.05 * e); chest(-0.06 * Math.abs(e), 0.08 * e, 0);
      head(0.05 - 0.15 * Math.abs(e), 0, 0.2 * e * dir);
      arm(1, 0.04, 0.085 + 0.1 * Math.abs(e), 0.18, 0.2 + 0.3 * Math.abs(e)); arm(-1, 0.04, 0.085 + 0.1 * Math.abs(e), 0.18, 0.2 + 0.3 * Math.abs(e));
    }
  }
}

function aFaceWall(t, ch) {
  stand();
  const sw = sin(t * 0.5 + ch.seed), k = C.k;
  hips(0.006 * k * sw, -0.004 * k, 0, 0, 0, 0.008 * sw);
  spine(-0.03, 0, -0.006 * sw); chest(-0.04, 0, 0);
  neck(-0.22); head(-0.16 + 0.01 * sin(t * 0.9), 0, 0.02 * sw);
  arm(-1, 0.03, 0.05, 0.25, 0.06); arm(1, 0.03, 0.05, 0.25, 0.06);
  W[LOOK] = 0; W[BREATH] = sin(t * 0.9) * 0.4;
}

/* ---- seated ---- */

function sitBase(t, ch, recline) {
  stand(0.5);
  const k = C.k, br = sin(t * 1.2 + ch.seed);
  const hy = C.seat + 0.05 * k * C.dz;
  hipsAbs(0, hy, 0.05 * k, recline, 0, 0);
  for (let side = -1; side <= 1; side += 2) {
    foot(side, 0.085 * k, C.ankleY, -0.215 * k, 0, 0.10);
    pole(side, side * 0.14, 0.35, -1);
  }
  W[BREATH] = br;
  return hy;
}

function aSit(t, ch) {
  const k = C.k, hy = sitBase(t, ch, 0.10), br = W[BREATH];
  spine(-0.10); chest(-0.04 + 0.01 * br); neck(-0.06, 0.03 * vn(t * 0.2 + ch.seed)); head(0.06 + 0.02 * vn(t * 0.15 + ch.seed * 2), 0.05 * vn(t * 0.18));
  for (let side = -1; side <= 1; side += 2) armIKRoot(side, side * 0.088 * k, hy + 0.078 * k * C.dz, -0.13 * k, side * 0.8, -0.5, 0.6, 0.9, -0.15);
}

function aType(t, ch) {
  const k = C.k;
  sitBase(t, ch, 0.04);
  const br = W[BREATH];
  spine(-0.12); chest(-0.07 + 0.008 * br); neck(-0.16, 0.02 * vn(t * 0.3)); head(-0.02 + 0.03 * vn(t * 0.21 + 4), 0.06 * vn(t * 0.26 + ch.seed));
  const burst = sstep(-0.2, 0.1, vn(t * 0.45 + ch.seed));           // typing comes in bursts
  for (let side = -1; side <= 1; side += 2) {
    const o = side * 17;
    const y = 0.775 + burst * 0.012 * Math.max(0, vn(t * 7.3 + o)) + 0.004 * vn(t * 1.1 + o);
    const x = side * 0.105 + burst * 0.03 * vn(t * 1.9 + o + 3), z = -0.36 + burst * 0.015 * vn(t * 1.4 + o);
    armIKRoot(side, x, y, z, side * 0.55, -1, 0.5, 1.35, -0.2 - burst * 0.12 * vn(t * 9 + o));
  }
}

function aSlump(t, ch) {
  const k = C.k, hy = sitBase(0, ch, 0.22);
  W[BREATH] = 0; W[LOOK] = 0;
  hipsAbs(0.02 * k, hy - 0.01 * k, 0.0, 0.22, 0.05, -0.06);
  spine(-0.30, 0.05, -0.10); chest(-0.34, 0.06, -0.08); neck(-0.50, 0.10, -0.12); head(-0.38, 0.22, -0.26);
  arm(1, 0.62, 0.34, 0.1, 0.10, 0.3, 0.3);                                         // one arm hangs dead outside the thigh
  armIKRoot(-1, -0.075 * k, hy + 0.062 * k * C.dz, -0.10 * k, -0.9, -0.4, 0.5, -0.9, 0.2);   // the other fell into the lap, palm up
  foot(-1, 0.13 * k, C.ankleY, -0.30 * k, 0.1, 0.45); foot(1, 0.11 * k, C.ankleY, -0.22 * k, 0, 0.30);
  pole(-1, -0.5, 0.3, -1); pole(1, 0.35, 0.3, -1);
}

/* ---- lying ---- */

function lieBase() {
  stand(0);
  const k = C.k, hz = -C.H / 2 + C.hipY, hy = 0.08 * k * C.dz;
  hipsLie(0, hy, hz);
  spine(0); chest(0); neck(-0.10); head(-0.04);
  for (let side = -1; side <= 1; side += 2) {
    const o = side < 0 ? FLP : FRP;
    W[o] = side * 0.075 * k; W[o + 1] = 0.05 * k; W[o + 2] = hz - (C.thigh + C.shin) * 0.992;
    qXYZ(W, o + 3, PI / 2, -side * 0.38, 0);
    pole(side, side * 0.25, 1, 0);
    arm(side, -0.13, 0.17, 0.1, 0.24, 0.6);
  }
  W[LOOK] = 0.8;
  return hz;
}

function aLie(t, ch) {
  lieBase();
  const br = sin(t * 1.05 + ch.seed);
  chest(0.012 * br); head(-0.04 + 0.01 * br, 0.05 * vn(t * 0.1 + ch.seed));
  W[BREATH] = br * 1.3;
}

function aLieDead(t, ch) {
  const hz = lieBase(), k = C.k;
  neck(0.02, 0.30, 0.05); head(0.20, 0.55, 0.12);
  arm(1, -0.16, 0.42, -0.3, 0.30, -0.9);
  armIK(-1, 0.025 * k, -0.115 * k, -0.082 * k * C.dz, -1, -0.3, -0.15, 0.2, 0.3);
  for (let side = -1; side <= 1; side += 2) {
    const o = side < 0 ? FLP : FRP;
    W[o] = side * (side < 0 ? 0.10 : 0.13) * k; W[o + 2] = hz - (C.thigh + C.shin) * (side < 0 ? 0.992 : 0.975);
    qXYZ(W, o + 3, PI / 2 - 0.25, -side * 0.75, 0);
    pole(side, side * 0.6, 1, 0);
  }
  W[LOOK] = 0; W[BREATH] = 0;
}

function aLieStruggle(t, ch) {
  const hz = lieBase(), k = C.k, o = ch.seed;
  // bursts of thrashing separated by short spent pauses
  const e = 0.25 + 0.75 * sstep(-0.35, 0.15, vn(t * 0.55 + o));
  const a = sin(t * 9.4), b = sin(t * 6.1 + 1.3), c = vn(t * 3.7 + o), d = vn(t * 2.9 + 11);
  const arch = e * (0.5 + 0.5 * sin(t * 4.3)) * (0.6 + 0.4 * c);
  hipsLie(0.02 * k * b * e, 0.08 * k * C.dz + 0.035 * k * arch, hz + 0.01 * k * a * e, 0.10 * arch, 0.26 * e * b, 0.10 * e * d);
  spine(0.14 * arch, -0.16 * e * b, 0.08 * e * c);
  chest(0.20 * arch + 0.03 * a * e, -0.14 * e * a, 0.06 * e * d);
  neck(0.05 + 0.2 * arch, 0.35 * e * vn(t * 4.4 + 2), 0.1 * e * c);
  head(0.10 + 0.25 * arch * d, 0.75 * e * vn(t * 3.9 + 5), 0.2 * e * vn(t * 3.1 + 8));
  for (let side = -1; side <= 1; side += 2) {
    // wrists are strapped to the bed rail: they barely move, the elbows and shoulders fight around them
    const j = e * vn(t * 6.3 + side * 4 + o);
    armIKRoot(side, side * (0.165 * k * C.wS + 0.012 * k * j), 0.045 * k + 0.015 * k * Math.abs(j), hz + 0.02 * k + 0.015 * k * vn(t * 5.1 + side),
      side * 0.9, 0.5 + 0.5 * j, 0.3, 0.3, 0.5 * j);
    // ankles strapped too; the knees pump as he pulls against them
    const pump = e * Math.max(0, sin(t * 5.2 + (side < 0 ? 0 : 2.4) + c));
    const fo = side < 0 ? FLP : FRP;
    W[fo] = side * (0.085 + 0.02 * j) * k; W[fo + 1] = 0.05 * k + 0.012 * k * pump;
    W[fo + 2] = hz - (C.thigh + C.shin) * (0.985 - 0.20 * pump);
    qXYZ(W, fo + 3, PI / 2 - 0.5 * pump, -side * (0.3 + 0.3 * j), 0);
    pole(side, side * (0.25 + 0.5 * pump * (0.5 + 0.5 * c)), 1, 0);
  }
  W[LOOK] = 0.25; W[BREATH] = sin(t * 5) * 1.5;
}

function aLieSide(t, ch) {
  stand(0);
  const k = C.k, br = sin(t * 1.05 + ch.seed);
  // on the right side, face toward +X, curled up
  W[HP] = -0.04 * k; W[HP + 1] = 0.105 * k * C.wS; W[HP + 2] = -0.07 * k;
  qXYZ(TQ, 0, 0.10, -PI / 2, 0); qMul(W, HQ, QX90, 0, TQ, 0); frameDirty = true;
  spine(-0.22, 0, 0.05); chest(-0.20 + 0.012 * br, 0.06, 0.04); neck(-0.18, 0, -0.12); head(-0.12, 0, -0.10);
  legFK(1, 0.85, 0.05, 1.25, 0.5); legFK(-1, 1.12, -0.04, 1.45, 0.5);
  arm(1, 1.05, 0.05, 0.5, 1.5, 0.4); arm(-1, 0.75, -0.10, 0.6, 1.15, 0.4);
  W[LOOK] = 0; W[BREATH] = br * 1.2;
}

/* ---- the killer's work ---- */

function aStab(t) {
  stand(0.6);
  const k = C.k, T = 1.75;
  const p = frac(t / T);
  let a, shock = 0;                                  // a: 1 = raised, 0 = buried
  if (p < 0.46) a = ease5(p / 0.46);                 // heavy raise
  else if (p < 0.60) a = 1 + 0.03 * sin((p - 0.46) / 0.14 * PI);   // gathered at the top
  else if (p < 0.69) { const u = (p - 0.60) / 0.09; a = 1 - u * u; }   // falls faster and faster
  else { const u = (p - 0.69) / 0.31; a = 0; shock = Math.exp(-u * 9) * cos(u * 22); }
  const d = 1 - a;
  hips(0, -(0.018 + 0.05 * d) * k + 0.012 * k * shock, (0.035 - 0.085 * d) * k, 0.10 * a - 0.25 * d, -0.06 * d, 0);
  spine(0.13 * a - 0.20 * d + 0.03 * shock, 0.04 * d); chest(0.16 * a - 0.16 * d, 0.05 * d);
  neck(-0.30 * a + 0.02 * d); head(-0.38 * a + 0.12 * d - 0.05 * shock);
  foot(-1, 0.085 * k, C.ankleY, -0.17 * k, 0, 0.04); foot(1, 0.10 * k, C.ankleY, 0.13 * k, 0, 0.38);
  pole(-1, -0.08, 0, -1); pole(1, 0.4, 0, -1);
  const psi = lerp(-0.42, 1.72, a), r = lerp(0.285, 0.245, a) * k;
  const y = C.shY + r * sin(psi), z = -r * cos(psi);
  for (let side = -1; side <= 1; side += 2) {
    armIK(side, side * 0.022 * k, y + side * 0.012 * k, z, side, -0.1 + 0.3 * d, -0.3 + 0.75 * d, 0.2, 0.25 * d);
  }
  // whatever is in the right hand points forward at the top of the swing and straight down into the bed at the bottom
  aimHand(1, 0, lerp(-0.95, 0.30, a), lerp(-0.30, -0.95, a));
  W[LOOK] = 0.2; W[BREATH] = a * 1.5;
}

function aWorkBent(t, ch) {
  stand(0.4);
  const k = C.k, o = ch.seed;
  const busy = sstep(-0.45, -0.1, vn(t * 0.33 + o));              // pauses now and then to look at the work
  const saw = sin(t * 9.5) * busy, rock = sin(t * 9.5 - 0.9) * busy;
  const up = (1 - busy) * 0.5;
  hips(0.01 * k * sin(t * 0.6), -0.045 * k, 0.075 * k, -0.42 + 0.14 * up + 0.012 * rock, 0.03 * rock, 0);
  spine(-0.26 + 0.10 * up, 0.05 * rock, 0); chest(-0.18 + 0.06 * up, 0.08 * rock, 0);
  neck(-0.16); head(0.02 - 0.12 * up + 0.02 * rock, 0, 0.10 * (1 - busy));
  foot(-1, 0.10 * k, C.ankleY, 0.03 * k, 0, 0.16); foot(1, 0.10 * k, C.ankleY, 0.06 * k, 0, 0.22);
  pole(-1, -0.2, 0, -1); pole(1, 0.2, 0, -1);
  const hy = 0.445 * k, hz = -0.25 * k;
  armIKRoot(1, 0.07 * k, hy + 0.012 * k * Math.abs(saw), hz + 0.045 * k * saw, 0.9, 0.25, 0.5, 0.7, 0.1);
  armIKRoot(-1, -0.10 * k, hy - 0.01 * k, hz - 0.03 * k + 0.004 * k * rock, -0.9, 0.2, 0.5, 1.1, -0.3);
  W[LOOK] = 0.15; W[BREATH] = sin(t * 2.2);
}

/* ---- gestures ---- */

function aWave(t, ch) {
  aIdle(t, ch);
  const k = C.k, w = sin(t * 7.2);
  armIK(1, (0.165 + 0.055 * w) * k, (0.245 - 0.012 * w * w) * k, -0.085 * k, 0.5, -1, 0.05, -1.2, 0.12 * w);
  chest(0, 0, -0.03);
}

/** Direction for point/reach in chest space from the smoothed aim angles (falls back to straight ahead). */
function aimDir(ch, pitchBias) {
  const yw = clamp(ch.aimYaw, -1.1, 1.1), pt = clamp(ch.aimPitch + pitchBias, -0.9, 0.9);
  _x = -sin(yw) * cos(pt); _y = sin(pt); _z = -cos(yw) * cos(pt);
}

function aPoint(t, ch) {
  aIdle(t, ch);
  const k = C.k, L = (C.upper + C.fore) * 0.985;
  aimDir(ch, -0.02);
  armIK(1, C.shX + _x * L - 0.02 * k, C.shY + _y * L - 0.005 * k, _z * L, 0.5, -1, 0.3, 0.3, 0, 0);
}

function aReach(t, ch) {
  stand();
  const k = C.k, L = (C.upper + C.fore), tr = 0.006 * k * vn(t * 6);
  hips(0, -0.012 * k, -0.02 * k, -0.10);
  spine(-0.08, 0.05); chest(-0.07, 0.10); neck(-0.02); head(0.12);
  aimDir(ch, 0.02);
  const s = 0.93 + 0.05 * sin(t * 1.1);
  armIK(1, C.shX + _x * L * s - 0.025 * k, C.shY + _y * L * s + tr, _z * L * s, 0.4, -1, 0.4, 0.8, -0.25 + 0.1 * sin(t * 2.3));
  arm(-1, 0.22, 0.10, 0.3, 0.55, 0.2, 0.2);
  foot(-1, C.footX, C.ankleY, -0.10 * k, 0, 0.08); foot(1, C.footX, C.ankleY, 0.09 * k, 0, 0.2);
  W[BREATH] = sin(t * 1.4);
}

function aBeckon(t, ch) {
  aIdle(t, ch);
  const k = C.k;
  const u = frac(t / 1.9), c = u < 0.45 ? ease(u / 0.45) : u < 0.6 ? 1 : 1 - ease((u - 0.6) / 0.4);   // curl in, hold, let out
  armIK(1, (0.105 - 0.01 * c) * k, (-0.015 + 0.10 * c) * k, (-0.255 + 0.11 * c) * k, 0.45, -1, 0.35, -1.45, 0.75 * c - 0.1);
}

function aPhone(t, ch) {
  aIdle(t, ch);
  const k = C.k, nod = 0.04 * Math.max(0, vn(t * 0.7 + ch.seed)) * sin(t * 5);
  armIK(1, 0.078 * k, 0.150 * k, -0.045 * k, 0.3, -1, -0.5, 0.3, 0.15);
  neck(-0.06, -0.05, -0.05); head(0.02 + nod, -0.08, -0.10);
}

function aCower(t, ch) {
  stand(0);
  const k = C.k, j = 0.004 * k, tr = vn(t * 13), tr2 = vn(t * 11 + 5);
  hipsAbs(j * tr, 0.235 * k + 0.004 * k * sin(t * 4.5), 0.13 * k + j * tr2, -0.30, 0, 0.02 * tr);
  spine(-0.50, 0.03 * tr2); chest(-0.44 + 0.03 * sin(t * 4.5)); neck(-0.30); head(-0.30 + 0.03 * tr, 0.05 * tr2);
  for (let side = -1; side <= 1; side += 2) {
    foot(side, 0.08 * k, C.ankleY, -0.04 * k, 0, 0.16);
    pole(side, side * 0.30, 0.2, -1);
    armIK(side, side * 0.05 * k, 0.225 * k, 0.005 * k + j * tr, side * 0.75, -0.25, -0.85, 0.5, 0.4);
  }
  W[LOOK] = 0; W[BREATH] = sin(t * 4.5) * 1.5;
}

function aLeanWall(t, ch) {
  stand(0.5);
  const k = C.k, o = ch.seed, br = sin(t * 1.2 + o);
  const hz = 0.32 - 0.083 * k * C.dz;
  hips(0, -0.058 * k, hz, 0.05, 0, 0.015);
  spine(0.03, 0, -0.01); chest(0.02 + 0.01 * br);
  neck(-0.20, 0.08 * vn(t * 0.16 + o)); head(-0.06 + 0.07 * vn(t * 0.12 + o * 2), 0.14 * vn(t * 0.14 + o * 3));
  foot(-1, 0.07 * k, C.ankleY, -0.16, 0, 0.06); foot(1, 0.085 * k, C.ankleY, -0.03, 0, 0.3);
  pole(-1, -0.06, 0, -1); pole(1, 0.35, 0, -1);
  const y = W[HP + 1] - 0.035 * k;
  armIKRoot(1, 0.03 * k, y, hz - 0.112 * k * C.dz, 0.9, -0.3, 0.5, 0.2, 0.3);
  armIKRoot(-1, -0.012 * k, y - 0.012 * k, hz - 0.130 * k * C.dz, -0.9, -0.3, 0.5, 0.2, 0.3);
  W[BREATH] = br;
}

const MOP_LEN = 1.45, MOP_GRIP = 0.45;     // shaft length; distance from the top end to the right-hand grip

function aMop(t, ch) {
  stand(0.5);
  const k = C.k, w = t * 2.1, sx = sin(w), cx2 = cos(w * 2);
  hips(0.02 * k * sx, -0.035 * k, 0.03 * k, -0.22, 0.10 * sx, 0.02 * sx);
  spine(-0.14, 0.10 * sx); chest(-0.10, 0.12 * sx); neck(-0.12, -0.12 * sx); head(-0.05, -0.10 * sx);
  foot(-1, 0.10 * k, C.ankleY, -0.10 * k, 0, 0.10); foot(1, 0.10 * k, C.ankleY, 0.10 * k, 0, 0.28);
  pole(-1, -0.1, 0, -1); pole(1, 0.3, 0, -1);
  // the mop head sweeps a flat figure-of-eight on the floor; the shaft runs from it up to the left hand
  const mx = 0.40 * sx, mz = -0.80 * k / 1.72 - 0.07 - 0.10 * cx2;
  const tx = -0.07 * k + 0.05 * sx, tz = -0.20 * k;
  const h = Math.hypot(mx - tx, mz - tz), ty = Math.sqrt(Math.max(0.3, MOP_LEN * MOP_LEN - h * h)) + 0.03;
  const dx = (mx - tx) / MOP_LEN, dy = -ty / MOP_LEN, dz = (mz - tz) / MOP_LEN;
  armIKRoot(1, tx + dx * MOP_GRIP, ty + dy * MOP_GRIP, tz + dz * MOP_GRIP, 0.8, -0.3, 0.6);
  aimHand(1, dx, dy, dz);
  armIKRoot(-1, tx + dx * 0.07, ty + dy * 0.07, tz + dz * 0.07, -0.9, -0.5, 0.3);
  aimHand(-1, dx, dy, dz);
  W[LOOK] = 0.4; W[BREATH] = sin(t * 1.6);
}

/* ---- at a bedside, and other small things two people do ---- */

function aComb(t, ch) {
  aIdle(t, ch);
  const k = C.k, u = frac(t / 2.6), c = u < 0.62 ? ease(u / 0.62) : 1 - ease((u - 0.62) / 0.38), out = u < 0.62 ? 0 : sin((u - 0.62) / 0.38 * PI);
  spine(-0.10); chest(-0.08, 0.06); neck(-0.14); head(-0.06, 0, 0.05);
  armIK(1, (0.03 + 0.03 * out) * k, (0.10 - 0.20 * c) * k, (-0.27 + 0.05 * out) * k, 0.6, -0.9, 0.3, 0.6, 0.1 - 0.4 * c);
  armIK(-1, -0.045 * k, (0.06 - 0.10 * c) * k, -0.275 * k, 0.6, -0.9, 0.3, 0.3, 0.1);
  W[LOOK] = 0.5;
}
function aOfferPalm(t, ch) {
  aIdle(t, ch);
  const k = C.k, br = W[BREATH];
  hips(0, -0.006 * k, -0.012 * k, -0.05); spine(-0.05); chest(-0.05, 0.10);
  armIK(1, 0.055 * k, (-0.075 + 0.003 * br) * k, -0.245 * k, 0.5, -1, 0.5, -1.35, -0.12);
}
function aHoldHand(t, ch) {
  stand(0.5);
  const k = C.k, br = sin(t * 1.2 + ch.seed);
  hips(0, -0.02 * k, 0.03 * k, -0.24); spine(-0.16); chest(-0.12 + 0.01 * br); neck(-0.04); head(0.04, 0, 0.05);
  armIKRoot(1, 0.055 * k, 0.505 * k, -0.27 * k, 0.8, -0.6, 0.5, -0.9, 0.1);
  armIKRoot(-1, -0.02 * k, 0.525 * k, -0.275 * k, 0.8, -0.6, 0.5, 1.1, 0.15 + 0.03 * sin(t * 1.7));
  W[BREATH] = br;
}
function aUnpick(t, ch) {
  aHoldHand(t, ch);
  const k = C.k, u = frac(t / 1.5), p = sin(u * PI), n = Math.floor(t / 1.5) % 4;
  armIKRoot(1, (0.045 - 0.012 * n + 0.012 * p) * k, (0.52 + 0.022 * p) * k, -0.265 * k, 0.8, -0.6, 0.5, 0.7, 0.35 - 0.5 * p);
  head(-0.10, 0, 0.03); W[LOOK] = 0.35;
}
function aPulse(t, ch) {
  stand(0.6);
  const k = C.k, br = sin(t * 1.1 + ch.seed), up = sstep(0.0, 0.5, vn(t * 0.28 + ch.seed));
  hips(0, -0.012 * k, 0.02 * k, -0.14); spine(-0.10); chest(-0.08 + 0.01 * br, 0.05); neck(-0.10); head(-0.10 + 0.14 * up);
  armIKRoot(-1, -0.03 * k, 0.53 * k, -0.27 * k, 0.8, -0.7, 0.5, 0.9, 0.1);
  armIK(1, 0.005 * k, (-0.005 + 0.01 * br) * k, -0.165 * k, 0.8, -0.7, 0.3, -0.6, 0.5);          // the fob watch, turned up to read
  W[LOOK] = 0.2; W[BREATH] = br;
}
function aNurseLean(t, ch) {
  stand(0.4);
  const k = C.k, br = sin(t * 1.2 + ch.seed);
  hips(0, -0.035 * k, 0.06 * k, -0.38); spine(-0.22); chest(-0.14 + 0.012 * br, 0.05); neck(0.05); head(0.16, 0, 0.07);
  foot(-1, 0.07 * k, C.ankleY, -0.04 * k, 0, 0.12); foot(1, 0.075 * k, C.ankleY, 0.08 * k, 0, 0.2);
  armIKRoot(1, 0.13 * k, 0.545 * k, -0.25 * k, 0.9, -0.2, 0.6, 1.2, -0.7);
  armIKRoot(-1, -0.13 * k, 0.545 * k, -0.25 * k, 0.9, -0.2, 0.6, 1.2, -0.7);
  W[BREATH] = br;
}
function aTuckHair(t, ch) {
  aIdle(t, ch);
  const k = C.k, u = t < 0.55 ? ease(t / 0.55) : t < 1.15 ? 1 : 1 - ease(clamp01((t - 1.15) / 0.75)), b = sstep(0.55, 1.05, t);
  if (u <= 0.001) return;
  const x = lerp(0.14, lerp(0.050, 0.066, b), u), y = lerp(-0.17, lerp(0.180, 0.160, b), u), z = lerp(-0.06, lerp(-0.055, 0.0, b), u);
  armIK(1, x * k, y * k, z * k - 0.05 * k * sin(u * PI), 0.75, -0.8, -0.1, 0.5 * u, 0.25 * u);
  neck(-0.06, 0, -0.04 * u); head(0.02, 0.06 * u, -0.09 * u);
}
function aHoldBadge(t, ch) {
  aIdle(t, ch);
  const k = C.k, r = 0.006 * sin(t * 2.1) * sstep(0, 0.4, vn(t * 0.5));
  armIK(1, (0.000 + r) * k, 0.012 * k, -0.110 * k, 0.8, -0.8, 0.2, 0.35, 0.55);
  chest(-0.03);
}
function aHandOnShoulder(t, ch) {
  aIdle(t, ch);
  const k = C.k, L = C.upper + C.fore, tap = 0.012 * Math.max(0, sin(t * 3)) * sstep(0.1, 0.4, vn(t * 0.6));
  hips(0, -0.006 * k, -0.02 * k, -0.06); spine(-0.05, 0.06); chest(-0.05, 0.14);
  aimDir(ch, -0.06);
  armIK(1, C.shX + _x * L * 0.86 - 0.03 * k, C.shY + _y * L * 0.86 + (0.012 + tap) * k, _z * L * 0.86, 0.5, -1, 0.2, 1.25, -0.35);
}
function aBulb(t, ch) {
  stand(0.4);
  const k = C.k, tw = sin(t * 2.6), br = sin(t * 1.4);
  hips(0, 0.004 * k, 0, 0.04); spine(0.05); chest(0.10 + 0.01 * br); neck(0.22); head(0.42);
  armIK(1, (0.024 + 0.008 * tw) * k, 0.40 * k, -0.075 * k, 0.8, -0.5, -0.3, -0.4 + 0.5 * tw, 0);
  armIK(-1, -0.028 * k, 0.385 * k, -0.075 * k, 0.8, -0.5, -0.3, 0.4, 0);
  W[LOOK] = 0; W[BREATH] = br;
}
function aTuckBlanket(t, ch) {
  stand(0.4);
  const k = C.k, u = frac(t / 3.4), p = sstep(0.05, 0.4, u) * (1 - sstep(0.75, 1, u)), x = sin(u * TAU);
  hips(0.012 * k * x, -0.04 * k, 0.07 * k, -0.42); spine(-0.24, 0.05 * x); chest(-0.16); neck(-0.02); head(0.04, 0.05 * x);
  foot(-1, 0.075 * k, C.ankleY, -0.02 * k, 0, 0.12); foot(1, 0.085 * k, C.ankleY, 0.07 * k, 0, 0.2);
  armIKRoot(1, (0.12 + 0.02 * x) * k, (0.485 - 0.03 * p) * k, (-0.25 - 0.045 * p) * k, 0.9, 0, 0.6, 1.2, -0.2 - 0.3 * p);
  armIKRoot(-1, (-0.12 + 0.02 * x) * k, (0.485 - 0.03 * p) * k, (-0.25 - 0.045 * p) * k, 0.9, 0, 0.6, 1.2, -0.2 - 0.3 * p);
  W[LOOK] = 0.6; W[BREATH] = sin(t * 1.4);
}
/** At the head of the bed, bent over whoever lies in it: their face comes in from the top, the wrong way up. */
function aUpsideLean(t, ch) {
  stand(0.3);
  const k = C.k, a = ease(clamp01(t / 2.2)), br = sin(t * 0.9 + ch.seed);
  hips(0, -0.02 * k - 0.02 * k * a, 0.09 * k * a, -0.55 * a); spine(-0.30 * a); chest(-0.26 * a + 0.01 * br); neck(-0.30 * a); head(-0.18 * a);
  arm(-1, 0.35 * a, 0.12, 0.2, 0.18); arm(1, 0.35 * a, 0.12, 0.2, 0.18);
  W[LOOK] = 0.25; W[BREATH] = br;
}
/** Looking down at what is on one's own feet. */
function aSlippers(t, ch) {
  aIdle(t, ch);
  const k = C.k, a = ease(clamp01(t / 0.9)), w = 0.10 * Math.max(0, sin(t * 2.2)) * sstep(0.1, 0.4, vn(t * 0.35));
  spine(-0.07 * a); chest(-0.12 * a); neck(-0.34 * a); head(-0.42 * a);
  foot(1, C.footX * 1.2, C.ankleY + 0.03 * k * w * a, -0.075 * k * a, w * 1.6 * a, 0.10);
  W[LOOK] = 0.1;
}

const ANIMS = {
  idle: { fn: aIdle }, still: { fn: aStill }, stand_stare: { fn: aStare }, head_tilt: { fn: aHeadTilt }, twitch: { fn: aTwitch },
  stand_face_wall: { fn: aFaceWall },
  walk: { gait: GAITS.walk }, run: { gait: GAITS.run }, creep: { gait: GAITS.creep }, push: { gait: GAITS.push },
  carry: { gait: GAITS.carry }, drag: { gait: GAITS.drag },
  sit: { fn: aSit }, type: { fn: aType }, slump: { fn: aSlump },
  lie: { fn: aLie }, lie_side: { fn: aLieSide }, lie_struggle: { fn: aLieStruggle }, lie_dead: { fn: aLieDead },
  stab: { fn: aStab }, work_bent: { fn: aWorkBent },
  wave: { fn: aWave }, point: { fn: aPoint }, beckon: { fn: aBeckon }, reach: { fn: aReach }, phone: { fn: aPhone },
  cower: { fn: aCower }, lean_wall: { fn: aLeanWall }, mop: { fn: aMop },
  comb_hair: { fn: aComb }, offer_palm: { fn: aOfferPalm }, hold_hand: { fn: aHoldHand }, unpick_fingers: { fn: aUnpick }, take_pulse: { fn: aPulse },
  nurse_lean: { fn: aNurseLean }, tuck_hair: { fn: aTuckHair }, hold_badge: { fn: aHoldBadge }, hand_on_shoulder: { fn: aHandOnShoulder },
  change_bulb: { fn: aBulb }, tuck_blanket: { fn: aTuckBlanket }, walk_beside: { gait: GAITS.walk_beside }, upside_lean: { fn: aUpsideLean }, slipper_look: { fn: aSlippers },
};
/** Every animation name setAnim() accepts. */
export const ANIM_NAMES = Object.keys(ANIMS);

/** The pose writers for animations written elsewhere (emotes.js): make(P) → { em_name: { fn(t, ch) }, … }. */
export function registerAnims(make) {
  const defs = make({
    stand, hips, hipsAbs, hipsLie, spine, chest, neck, head, arm, armIK, armIKRoot, aimHand, foot, legFK, pole,
    get C() { return C; },
    get W() { return W; },                       // the pose being written; offsets below
    at: { HP, HQ, SP, CH, NK, HD, SHL, SHR, FLP, FLQ, FLK, FRP, FRQ, FRK, LOOK, BREATH },
    /** The chest frame of the pose so far: { q: Float32Array(4), p: Float32Array(3) } in root space (live arrays). */
    frame() { chestFrame(); return FRAME; },
    qMul, qRot(q, i, x, y, z, out) { qRot(q, i, x, y, z); out[0] = _x; out[1] = _y; out[2] = _z; return out; },
    qRotInv(q, i, x, y, z, out) { qRotInv(q, i, x, y, z); out[0] = _x; out[1] = _y; out[2] = _z; return out; },
    qYXZ, touch() { frameDirty = true; },        // after hips, spine or chest have been changed by hand
  });
  for (const n in defs) if (!ANIMS[n]) { ANIMS[n] = defs[n]; ANIM_NAMES.push(n); }
}
const FRAME = { q: CFQ, p: CFP };

/* =========================================================================================== geometry */

const geoCache = new Map();
function geo(key, build) {
  let g = geoCache.get(key);
  if (!g) { g = build(); g.computeBoundingSphere(); g.computeBoundingBox(); geoCache.set(key, g); }
  return g;
}

/**
 * Loft a tube through rings stacked along Y. ring = [y, rx, rFront, rBack = rFront, cx = 0, cz = 0, power, halfArc].
 * The cross-section is a superellipse (front = −Z). opts: seg count is the 2nd argument; a0/a1 = arc as a fraction
 * of the circle (0 = back, 0.25 = +X, 0.5 = front), grow = radius offset, capTop/capBot, flip, n = default power.
 */
function loft(rings, seg, o = {}) {
  const a0 = o.a0 ?? 0, a1 = o.a1 ?? 1, n0 = o.n ?? 2.3, grow = o.grow ?? 0;
  const rows = rings.length, cols = seg + 1;
  const pos = [], uv = [], idx = [];
  const y0 = rings[0][0], y1 = rings[rows - 1][0];
  let full = a1 - a0 > 0.999;
  for (let j = 0; j < rows; j++) {
    const r = rings[j];
    const rx = Math.max(1e-4, r[1] + grow), rf = Math.max(1e-4, r[2] + grow), rb = Math.max(1e-4, (r[3] ?? r[2]) + grow);
    const cx = r[4] || 0, cz = r[5] || 0, e = 2 / (r[6] || n0);
    const b0 = r[7] != null ? 0.5 - r[7] : a0, b1 = r[7] != null ? 0.5 + r[7] : a1;
    if (r[7] != null) full = false;
    for (let i = 0; i < cols; i++) {
      const ang = (b0 + (b1 - b0) * i / seg) * TAU, s = sin(ang), c = cos(ang);
      pos.push(cx + rx * Math.sign(s) * Math.pow(Math.abs(s), e), r[0], cz + (c >= 0 ? rb : rf) * Math.sign(c) * Math.pow(Math.abs(c), e));
      uv.push(i / seg, (r[0] - y0) / ((y1 - y0) || 1));
    }
  }
  const flip = (y1 < y0) !== !!o.flip;
  const tri = (a, b, c) => { if (flip) idx.push(a, c, b); else idx.push(a, b, c); };
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < seg; i++) {
      const a = j * cols + i, b = a + 1, c = a + cols, d = c + 1;
      tri(a, b, c); tri(b, d, c);
    }
  }
  const cap = (j, top) => {            // flat disc with its own vertices so it does not bend the ring normals
    const r = rings[j], src = j * cols, base = pos.length / 3;
    for (let i = 0; i < cols; i++) { pos.push(pos[(src + i) * 3], pos[(src + i) * 3 + 1], pos[(src + i) * 3 + 2]); uv.push(i / seg, top ? 1 : 0); }
    const ci = pos.length / 3;
    pos.push(r[4] || 0, r[0], (r[5] || 0) + ((r[3] ?? r[2]) - r[2]) / 2); uv.push(0.5, top ? 1 : 0);
    for (let i = 0; i < seg; i++) { if (top) tri(ci, base + i, base + i + 1); else tri(ci, base + i + 1, base + i); }
  };
  if (o.capBot) cap(0, false);
  if (o.capTop) cap(rows - 1, true);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  if (full) {                                  // weld the normals across the seam at the back
    const nrm = g.attributes.normal;
    for (let j = 0; j < rows; j++) {
      const a = j * cols, b = a + seg;
      const x = nrm.getX(a) + nrm.getX(b), y = nrm.getY(a) + nrm.getY(b), z = nrm.getZ(a) + nrm.getZ(b), l = Math.hypot(x, y, z) || 1;
      nrm.setXYZ(a, x / l, y / l, z / l); nrm.setXYZ(b, x / l, y / l, z / l);
    }
  }
  return g;
}

/** Concatenate indexed geometries that all have position / normal / uv. */
function merge(list) {
  let nv = 0, ni = 0;
  for (const g of list) { nv += g.attributes.position.count; ni += g.index.count; }
  const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3), uv = new Float32Array(nv * 2);
  const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let vo = 0, io = 0;
  for (const g of list) {
    pos.set(g.attributes.position.array, vo * 3); nrm.set(g.attributes.normal.array, vo * 3); uv.set(g.attributes.uv.array, vo * 2);
    const src = g.index.array;
    for (let i = 0; i < src.length; i++) idx[io + i] = src[i] + vo;
    vo += g.attributes.position.count; io += src.length;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

function sided(side, g) { return side < 0 ? mirrorX(g) : g; }
function mirrorX(src) {
  const g = src.clone();
  const p = g.attributes.position, n = g.attributes.normal, ix = g.index.array;
  for (let i = 0; i < p.count; i++) { p.setX(i, -p.getX(i)); n.setX(i, -n.getX(i)); }
  for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; }
  return g;
}
/** A copy visible from the inside too (thin cloth panels). */
function doubleSided(src, inset = 0.0015) {
  const g = src.clone();
  const p = g.attributes.position, n = g.attributes.normal, ix = g.index.array;
  for (let i = 0; i < p.count; i++) {
    p.setXYZ(i, p.getX(i) - n.getX(i) * inset, p.getY(i) - n.getY(i) * inset, p.getZ(i) - n.getZ(i) * inset);
    n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
  }
  for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; }
  return merge([src, g]);
}
const xf = new THREE.Matrix4();
function moved(g, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  xf.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
  g.applyMatrix4(xf);
  return g;
}
function box(w, h, d, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) { return moved(new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz); }
function cyl(r0, r1, len, seg, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) { return moved(new THREE.CylinderGeometry(r0, r1, len, seg, 1), x, y, z, rx, ry, rz); }

/** Interpolated ring of a ring table at height y. */
function ringAt(rows, y) {
  let j = 0;
  while (j < rows.length - 2 && y > rows[j + 1][0]) j++;
  const a = rows[j], b = rows[j + 1], t = clamp01((y - a[0]) / ((b[0] - a[0]) || 1));
  return [y, lerp(a[1], b[1], t), lerp(a[2], b[2], t), lerp(a[3] ?? a[2], b[3] ?? b[2], t), lerp(a[4] || 0, b[4] || 0, t), lerp(a[5] || 0, b[5] || 0, t)];
}
/** Rings of a table at the given heights, optionally with a per-row half-arc (for front panels). */
function shellRings(rows, ys, arcs, extra) {
  return ys.map((y, i) => {
    const r = ringAt(rows, y);
    if (extra) { r[1] += extra[i] || 0; r[2] += extra[i] || 0; r[3] += extra[i] || 0; }
    if (arcs) { r[6] = undefined; r[7] = arcs[i]; }
    return r;
  });
}

/* ---- ring tables (body units; y relative to the bone) ---- */

const PELVIS = [
  [-0.082, 0.045, 0.045, 0.050, 0, 0.004], [-0.050, 0.094, 0.060, 0.070, 0, 0.004], [-0.010, 0.103, 0.064, 0.076],
  [0.040, 0.098, 0.064, 0.068], [0.085, 0.091, 0.062, 0.060],
];
const PELVIS_F = [
  [-0.082, 0.047, 0.045, 0.052, 0, 0.004], [-0.050, 0.099, 0.060, 0.074, 0, 0.004], [-0.010, 0.108, 0.064, 0.080],
  [0.040, 0.099, 0.062, 0.068], [0.085, 0.086, 0.058, 0.058],
];
const ABDOMEN = [
  [-0.085, 0.107, 0.070, 0.079], [-0.040, 0.101, 0.068, 0.070], [0.020, 0.095, 0.067, 0.062], [0.075, 0.096, 0.068, 0.063], [0.125, 0.096, 0.068, 0.063],
];
const ABDOMEN_F = [
  [-0.085, 0.111, 0.070, 0.082], [-0.040, 0.102, 0.066, 0.070], [0.020, 0.087, 0.062, 0.058], [0.075, 0.090, 0.068, 0.060], [0.125, 0.090, 0.070, 0.060],
];
const ABDOMEN_TUCK = [
  [-0.040, 0.094, 0.064, 0.062], [0.020, 0.095, 0.067, 0.062], [0.075, 0.096, 0.068, 0.063], [0.125, 0.096, 0.068, 0.063],
];
const CHESTR = [
  [-0.035, 0.0975, 0.0695, 0.0645], [0.015, 0.103, 0.076, 0.069], [0.060, 0.107, 0.074, 0.072], [0.090, 0.108, 0.062, 0.069],
  [0.108, 0.088, 0.051, 0.060], [0.120, 0.064, 0.044, 0.050], [0.128, 0.044, 0.039, 0.043],
];
const CHESTR_F = [
  [-0.035, 0.0915, 0.0695, 0.0615], [0.015, 0.096, 0.082, 0.066], [0.060, 0.099, 0.076, 0.069], [0.090, 0.100, 0.060, 0.066],
  [0.108, 0.082, 0.049, 0.058], [0.120, 0.060, 0.042, 0.048], [0.128, 0.041, 0.037, 0.041],
];
// head units (1 = head height), y from the head pivot (chin is at −0.22), already shifted so the pivot sits behind centre
const HEADR = [
  [0.000, 0.125, 0.075, 0.085, 0, -0.245, 2.7], [0.055, 0.215, 0.180, 0.200, 0, -0.165, 2.7], [0.170, 0.282, 0.290, 0.305, 0, -0.092, 2.6],
  [0.310, 0.305, 0.370, 0.410, 0, -0.030], [0.460, 0.325, 0.400, 0.455, 0, 0.000], [0.600, 0.330, 0.405, 0.470, 0, 0.010],
  [0.760, 0.312, 0.390, 0.440, 0, 0.030], [0.890, 0.245, 0.300, 0.340, 0, 0.050], [0.970, 0.130, 0.150, 0.180, 0, 0.060], [1.000, 0.030, 0.035, 0.040, 0, 0.060],
].map((r) => { const o = r.slice(); o[0] -= 0.22; o[5] -= 0.03; return o; });
const HY = (yc) => yc - 0.22;

const GEO = {
  pelvis: (f) => geo('pelvis' + f, () => loft(f ? PELVIS_F : PELVIS, 10, { capBot: true, capTop: true, n: 2.5 })),
  abdomen: (v) => geo('abdomen' + v, () => loft(v === 'f' ? ABDOMEN_F : v === 'tuck' ? ABDOMEN_TUCK : ABDOMEN, 10, { n: 2.5 })),
  chest: (f) => geo('chest' + f, () => loft(f ? CHESTR_F : CHESTR, 10, { capTop: true, n: 2.5 })),
  belt: () => geo('belt', () => loft(shellRings(PELVIS, [0.052, 0.058, 0.082, 0.088], null, [0.001, 0.006, 0.006, 0.001]), 10, { n: 2.5 })),
  neck: () => geo('neck', () => loft([[-0.022, 0.040, 0.036, 0.042], [0.022, 0.0315, 0.032, 0.034, 0, -0.003], [0.085, 0.032, 0.032, 0.034, 0, -0.006]], 8, {})),
  vneck: () => geo('vneck', () => loft(shellRings(CHESTR, [0.045, 0.058, 0.072, 0.086, 0.098, 0.108, 0.120, 0.1275], [0.002, 0.012, 0.023, 0.034, 0.045, 0.058, 0.085, 0.12]), 4, { grow: 0.0022 })),
  // (arm geometry is built for the right side: the shoulder cap leans in toward the neck)
  upperArm: (side) => geo('upperArm' + side, () => sided(side, loft([
    [-0.176, 0.0225, 0.0245], [-0.160, 0.0240, 0.0265], [-0.085, 0.0265, 0.030], [-0.022, 0.030, 0.034], [0.004, 0.0285, 0.032, 0.032, -0.003],
    [0.019, 0.021, 0.025, 0.025, -0.010], [0.026, 0.008, 0.012, 0.012, -0.018],
  ], 8, { capBot: true }))),
  sleeveShort: (side) => geo('sleeveShort' + side, () => sided(side, loft([
    [-0.110, 0.034, 0.038], [-0.086, 0.0315, 0.035], [-0.022, 0.0335, 0.0375], [0.004, 0.032, 0.0355, 0.0355, -0.003],
    [0.020, 0.024, 0.029, 0.029, -0.011], [0.029, 0.009, 0.014, 0.014, -0.021],
  ], 8, {}))),
  sleeveLong: (side) => geo('sleeveLong' + side, () => sided(side, loft([
    [-0.178, 0.0265, 0.0285], [-0.160, 0.0275, 0.030], [-0.085, 0.030, 0.0335], [-0.022, 0.0335, 0.0375], [0.004, 0.032, 0.0355, 0.0355, -0.003],
    [0.020, 0.024, 0.029, 0.029, -0.011], [0.029, 0.009, 0.014, 0.014, -0.021],
  ], 8, { capBot: true }))),
  forearm: () => geo('forearm', () => loft([
    [-0.150, 0.0165, 0.0185], [-0.140, 0.017, 0.0195], [-0.070, 0.0225, 0.0245], [-0.028, 0.0228, 0.0248], [0.012, 0.019, 0.021],
  ], 8, { capTop: true, capBot: true })),
  forearmSleeve: () => geo('forearmSleeve', () => loft([
    [-0.138, 0.0225, 0.0245], [-0.120, 0.0235, 0.0255], [-0.070, 0.026, 0.028], [-0.028, 0.0262, 0.0283], [0.012, 0.022, 0.024],
  ], 8, { capTop: true, capBot: true })),
  hand: (side, cuff) => geo('hand' + side + (cuff ? 'c' : ''), () => {
    const parts = [
      loft([
        [-0.105, 0.006, 0.012, 0.012, -0.016, -0.002], [-0.085, 0.009, 0.020, 0.019, -0.009, -0.002], [-0.055, 0.0115, 0.025, 0.022, -0.002, -0.002],
        [-0.022, 0.0125, 0.023, 0.020, 0, -0.001], [0.004, 0.0125, 0.018, 0.017],
      ], 7, { capTop: true, capBot: true, n: 2.6 }),
      moved(loft([[-0.044, 0.0045, 0.0055], [-0.026, 0.007, 0.008], [0, 0.008, 0.009]], 5, { capBot: true, capTop: true }), -0.005, -0.022, -0.017, 0.22, 0, -0.22),
    ];
    if (cuff) parts.push(loft([[-0.004, 0.020, 0.022], [0.014, 0.0245, 0.0265], [0.044, 0.0275, 0.0295]], 8, {}));
    const g = merge(parts);
    return side < 0 ? mirrorX(g) : g;
  }),
  thigh: (bare) => geo('thigh' + bare, () => loft(bare ? [
    [-0.254, 0.0305, 0.033, 0.032], [-0.235, 0.031, 0.034, 0.032], [-0.120, 0.039, 0.043, 0.043], [-0.025, 0.045, 0.049, 0.052], [0.020, 0.040, 0.043, 0.045],
  ] : [
    [-0.255, 0.0365, 0.0385, 0.0375], [-0.235, 0.037, 0.039, 0.038], [-0.120, 0.045, 0.049, 0.049], [-0.025, 0.050, 0.055, 0.058], [0.020, 0.044, 0.048, 0.050],
  ], 8, { capTop: true, capBot: true })),
  shin: (bare) => geo('shin' + bare, () => loft(bare ? [
    [-0.240, 0.017, 0.019, 0.019], [-0.200, 0.0185, 0.020, 0.021], [-0.140, 0.026, 0.024, 0.032], [-0.070, 0.0295, 0.028, 0.037], [-0.018, 0.029, 0.031, 0.030], [0.016, 0.026, 0.027, 0.026],
  ] : [
    [-0.232, 0.0315, 0.0315, 0.0315], [-0.150, 0.032, 0.031, 0.034], [-0.070, 0.034, 0.033, 0.038], [-0.018, 0.0345, 0.0365, 0.035], [0.016, 0.031, 0.032, 0.031],
  ], 8, { capTop: true, capBot: true })),
  shoe: () => geo('shoe', () => moved(loft([
    [-0.040, 0.016, 0.014, 0.014, 0, -0.030, 3.2], [-0.032, 0.025, 0.024, 0.024, 0, -0.022, 3.2], [0.000, 0.029, 0.030, 0.030, 0, -0.016, 3.2],
    [0.040, 0.031, 0.022, 0.022, 0, -0.024, 3.2], [0.080, 0.033, 0.016, 0.016, 0, -0.030, 3.2], [0.108, 0.028, 0.013, 0.013, 0, -0.033, 3.2],
    [0.120, 0.014, 0.008, 0.008, 0, -0.038, 3.2],
  ], 8, { capTop: true, capBot: true }), 0, 0, 0, -PI / 2, 0, 0)),
  bareFoot: () => geo('bareFoot', () => moved(loft([
    [-0.036, 0.013, 0.012, 0.012, 0, -0.033, 2.8], [-0.028, 0.021, 0.020, 0.022, 0, -0.026, 2.8], [0.000, 0.024, 0.024, 0.026, 0, -0.022, 2.8],
    [0.040, 0.027, 0.014, 0.016, 0, -0.032, 2.8], [0.080, 0.031, 0.009, 0.010, 0, -0.037, 2.8], [0.106, 0.029, 0.007, 0.007, 0, -0.039, 2.8],
    [0.116, 0.016, 0.005, 0.005, 0, -0.041, 2.8],
  ], 8, { capTop: true, capBot: true }), 0, 0, 0, -PI / 2, 0, 0)),

  head: (masked) => geo('head' + masked, () => {
    const parts = [loft(HEADR, 12, { capBot: true })];
    // ears
    for (let s = -1; s <= 1; s += 2) {
      parts.push(loft([
        [HY(0.365), 0.010, 0.025, 0.028, s * 0.318, 0.03], [HY(0.42), 0.028, 0.050, 0.060, s * 0.330, 0.04],
        [HY(0.52), 0.034, 0.055, 0.075, s * 0.336, 0.05], [HY(0.585), 0.014, 0.030, 0.040, s * 0.326, 0.05],
      ], 6, { capTop: true, capBot: true }));
    }
    // brow ridge: a soft shelf over the eye sockets
    parts.push(loft(shellRings(HEADR, [HY(0.548), HY(0.578), HY(0.612), HY(0.66)], [0.14, 0.15, 0.15, 0.14], [-0.006, 0.013, 0.012, -0.006]), 8, {}));
    if (!masked) {
      parts.push(loft([
        [HY(0.315), 0.040, 0.040, 0.030, 0, -0.430], [HY(0.355), 0.050, 0.088, 0.030, 0, -0.430], [HY(0.42), 0.036, 0.062, 0.030, 0, -0.430],
        [HY(0.52), 0.024, 0.032, 0.030, 0, -0.425], [HY(0.59), 0.020, 0.014, 0.030, 0, -0.420],
      ], 5, { capTop: true, capBot: true, a0: 0.2, a1: 0.8 }));
    }
    return merge(parts);
  }),
  eyes: (scale) => geo('eyes' + scale, () => {
    const parts = [];
    for (let s = -1; s <= 1; s += 2) {
      parts.push(moved(new THREE.SphereGeometry(1, 8, 5), s * 0.138, HY(0.498), -0.411, 0.08, -s * 0.34, s * 0.06, 0.072 * scale, 0.042 * scale, 0.03));
    }
    return merge(parts);
  }),
  mask: () => geo('mask', () => merge([
    loft([
      (() => { const r = ringAt(HEADR, HY(0.0)); r[0] = HY(-0.035); r[1] *= 0.7; r[2] *= 0.7; r[7] = 0.2; return r; })(),
      ...shellRings(HEADR, [HY(0.02), HY(0.10), HY(0.20), HY(0.31), HY(0.38), HY(0.445)], [0.2, 0.2, 0.2, 0.2, 0.2, 0.2], [0.03, 0.03, 0.032, 0.06, 0.075, 0.03]),
    ], 8, {}),
    loft(shellRings(HEADR, [HY(0.385), HY(0.40), HY(0.43), HY(0.445)], null, [0.004, 0.014, 0.014, 0.004]), 12, {}),
  ])),
  hair: (type) => geo('hair' + type, () => {
    const G = 0.024;
    const top = () => loft(shellRings(HEADR, [HY(0.685), HY(0.70), HY(0.76), HY(0.89), HY(0.97), HY(1.0)], null, [0.002, G, G + 0.004, G + 0.006, G + 0.006, G]), 12, { capTop: true });
    const brow = (a0, a1) => loft(shellRings(HEADR, [HY(0.580), HY(0.592), HY(0.606)], null, [0.011, 0.017, 0.011]), 3, { a0, a1 });
    const back = (ys, extra, arc) => loft(shellRings(HEADR, ys, null, extra), 12, { a0: -arc, a1: arc });
    if (type === 'cap') {
      const g = loft(shellRings(HEADR, [HY(0.555), HY(0.60), HY(0.80), HY(0.93), HY(1.0), HY(1.03)], null, [0.014, 0.03, 0.045, 0.05, 0.04, -0.02]), 12, { capTop: true });
      const p = g.attributes.position;           // tilt the rim: low on the nape, high on the forehead
      for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) - 0.24 * (p.getZ(i) - 0.05) * (1 - sstep(HY(0.62), HY(0.94), p.getY(i))));
      g.computeVertexNormals();
      return g;
    }
    if (type === 'peaked') {
      const band = loft([
        ...shellRings(HEADR, [HY(0.62), HY(0.66), HY(0.76)], null, [0.016, 0.03, 0.03]),
        (() => { const r = ringAt(HEADR, HY(0.78)); r[0] = HY(0.84); r[1] += 0.075; r[2] += 0.10; r[3] += 0.05; return r; })(),
        (() => { const r = ringAt(HEADR, HY(0.78)); r[0] = HY(0.93); r[1] += 0.065; r[2] += 0.09; r[3] += 0.04; return r; })(),
      ], 12, { capTop: true });
      const visor = loft([
        (() => { const r = ringAt(HEADR, HY(0.63)); r[0] = HY(0.655); r[7] = 0.17; return r; })(),
        (() => { const r = ringAt(HEADR, HY(0.63)); r[0] = HY(0.625); r[1] += 0.03; r[2] += 0.20; r[7] = 0.17; return r; })(),
        (() => { const r = ringAt(HEADR, HY(0.63)); r[0] = HY(0.605); r[1] += 0.03; r[2] += 0.20; r[7] = 0.17; return r; })(),
        (() => { const r = ringAt(HEADR, HY(0.63)); r[0] = HY(0.625); r[7] = 0.17; return r; })(),
      ], 8, {});
      return merge([band, visor]);
    }
    const parts = [top(), brow(0.355, 0.465), brow(0.535, 0.645)];
    if (type === 'long' || type === 'lank') {
      parts.push(loft([
        [HY(-0.80), 0.30, 0.10, 0.56, 0, 0.02], [HY(-0.42), 0.40, 0.12, 0.575, 0, 0.02], [HY(-0.05), 0.40, 0.16, 0.52, 0, 0.0],
        (() => { const r = ringAt(HEADR, HY(0.30)); r[1] += 0.045; r[3] += 0.05; return r; })(),
        (() => { const r = ringAt(HEADR, HY(0.55)); r[1] += 0.03; r[3] += 0.03; return r; })(),
        (() => { const r = ringAt(HEADR, HY(0.72)); r[1] += G; r[2] += G; r[3] += G; return r; })(),
      ], 12, { a0: -0.33, a1: 0.33 }));
      if (type === 'lank') {                      // wet strands hanging over one side of the face
        parts.push(loft([
          [HY(-0.30), 0.30, 0.40, 0.2, 0, -0.03], [HY(0.10), 0.33, 0.43, 0.2, 0, -0.03],
          ...shellRings(HEADR, [HY(0.45), HY(0.72)], null, [0.03, G]),
        ], 5, { a0: 0.30, a1: 0.47 }));
        parts.push(loft([
          [HY(-0.12), 0.30, 0.40, 0.2, 0, -0.03], [HY(0.20), 0.33, 0.42, 0.2, 0, -0.03],
          ...shellRings(HEADR, [HY(0.50), HY(0.72)], null, [0.028, G]),
        ], 4, { a0: 0.56, a1: 0.70 }));
      }
    } else {
      parts.push(back([HY(0.27), HY(0.36), HY(0.55), HY(0.72)], [0.006, G, G + 0.003, G], 0.305));
      if (type === 'bun') parts.push(moved(new THREE.SphereGeometry(1, 8, 6), 0, HY(0.80), 0.46, 0.4, 0, 0, 0.17, 0.15, 0.16));
    }
    return merge(parts);
  }),

  badge: () => geo('badge', () => merge([box(0.021, 0.029, 0.003, -0.052, 0.022, -0.0715, 0, 0.30, 0), box(0.009, 0.007, 0.004, -0.052, 0.040, -0.0715, 0, 0.30, 0)])),
  apronBib: (grow, f) => geo('apronBib' + grow + f, () => {
    const bib = loft(shellRings(f ? CHESTR_F : CHESTR, [-0.035, 0.02, 0.06, 0.086], [0.20, 0.185, 0.15, 0.105]), 8, { grow: 0.007 + grow, n: 2.5 });
    if (grow) return bib;
    const strap = loft([[0.098, 0.070, 0.050, 0.056], [0.112, 0.068, 0.049, 0.055]], 10, { grow: 0.004 });
    const p = strap.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + 0.33 * p.getZ(i) + 0.006);
    strap.computeVertexNormals();
    return merge([bib, strap]);
  }),
  apronMid: (f) => geo('apronMid' + f, () => merge([
    loft(shellRings(f ? ABDOMEN_F : ABDOMEN, [-0.085, -0.04, 0.02, 0.08, 0.125], [0.215, 0.21, 0.205, 0.20, 0.20]), 8, { grow: 0.008, n: 2.5 }),
    loft(shellRings(f ? ABDOMEN_F : ABDOMEN, [0.010, 0.014, 0.026, 0.030], null, [0.002, 0.007, 0.007, 0.002]), 8, { n: 2.5, a0: -0.31, a1: 0.31 }),
  ])),
  apronSkirt: (grow) => geo('apronSkirt' + grow, () => loft([
    [0.03, 0.112, 0.076, 0.076, 0, 0, 2.8, 0.215], [-0.10, 0.116, 0.081, 0.081, 0, 0, 2.8, 0.21], [-0.285, 0.122, 0.089, 0.089, 0, 0, 2.8, 0.20],
  ].reverse(), 8, { grow })),
  chestFront: (f) => geo('chestFront' + f, () => loft(shellRings(f ? CHESTR_F : CHESTR, [-0.035, 0.02, 0.06, 0.09], [0.21, 0.20, 0.18, 0.14]), 8, { grow: 0.003, n: 2.5 })),
  abdomenFront: (v) => geo('abdomenFront' + v, () => loft(shellRings(v === 'f' ? ABDOMEN_F : ABDOMEN, [-0.085, -0.04, 0.02, 0.08, 0.125], [0.2, 0.2, 0.2, 0.2, 0.2]), 8, { grow: 0.003, n: 2.5 })),
  skirtFront: (len, grow) => geo('skirtF' + len + '|' + grow, () => {
    const g = loft([
      [-len, 0.106 + len * 0.09, 0.074 + len * 0.07, 0.074, 0, 0, 2.6], [-len * 0.45, 0.110 + len * 0.03, 0.074 + len * 0.03, 0.074, 0, 0, 2.6], [0.035, 0.108, 0.070, 0.074, 0, 0, 2.6],
    ], 10, { a0: 0.225, a1: 0.775, grow });
    return grow ? g : doubleSided(g);
  }),
  skirtBack: (len) => geo('skirtB' + len, () => doubleSided(loft([
    [-len, 0.106 + len * 0.09, 0.074, 0.080 + len * 0.07, 0, 0, 2.6], [-len * 0.45, 0.110 + len * 0.03, 0.074, 0.082 + len * 0.03, 0, 0, 2.6], [0.035, 0.108, 0.070, 0.080, 0, 0, 2.6],
  ], 10, { a0: -0.275, a1: 0.275, grow: -0.002 }))),
};

/* ========================================================================================== materials */

let provider = null;
let lambert = false;
const matCache = new Map();
const warned = new Set();
function warnOnce(msg) { if (!warned.has(msg)) { warned.add(msg); console.warn('[characters] ' + msg); } }

// Names we are allowed to ask the shared material library for; everything coloured per character is made here.
const NAMED = {
  skin: [0xc49a80, 0.75, 0], skin_pale: [0xb3ada0, 0.8, 0], black: [0x0a0a0b, 0.9, 0], white: [0xd6d6cc, 0.8, 0],
  blood: [0x2b0406, 0.25, 0], steel: [0x8c9398, 0.4, 0.85], chrome: [0xc8ccd0, 0.2, 1], plastic_cream: [0xcfc8ae, 0.6, 0],
  plastic_dark: [0x1a1c1e, 0.55, 0], rubber: [0x141516, 0.85, 0], paper: [0xd9d6c4, 0.9, 0], wood_desk: [0x6b4f37, 0.7, 0],
};

/**
 * Wire the shared material library in: `setMaterialProvider(textures.mat)`. Only well-known names (skin, black,
 * steel, …) are requested from it; per-colour cloth materials are created and cached here. Without a provider
 * everything falls back to plain cached materials. `opts.lambert` forces the cheap material class for the
 * materials made here (auto-detected from the provider's `skin` material otherwise).
 */
export function setMaterialProvider(fn, opts = {}) {
  provider = typeof fn === 'function' ? fn : null;
  if (opts.lambert != null) lambert = !!opts.lambert;
  else if (provider) {
    try { const m = provider('skin'); if (m && m.isMaterial) lambert = !!m.isMeshLambertMaterial; } catch { /* keep */ }
  }
}

function colored(hex, rough = 0.85, metal = 0) {
  const key = hex + '|' + rough + '|' + metal + '|' + (lambert ? 'L' : 'S');
  let m = matCache.get(key);
  if (!m) {
    m = lambert && metal < 0.5 ? new THREE.MeshLambertMaterial({ color: hex })
      : new THREE.MeshStandardMaterial({ color: hex, roughness: rough, metalness: metal });
    m.name = 'char_' + hex.toString(16);
    matCache.set(key, m);
  }
  return m;
}
/** Cloth by colour: the shared library's per-colour scrubs material when a provider is wired in, else our own. */
function cloth(hex) {
  hex = (Number(hex) >>> 0) & 0xffffff;
  if (provider) {
    try {
      const m = provider('scrubs_' + hex.toString(16).padStart(6, '0'));
      if (m && m.isMaterial && m.name !== '__fallback' && m.color && m.color.getHex() === hex) return m;
    } catch (err) { /* fall through */ }
  }
  return colored(hex, 0.9);
}
function named(name) {
  if (provider) {
    try { const m = provider(name); if (m && m.isMaterial) return m; } catch (err) { warnOnce('material provider failed for "' + name + '"'); }
  }
  const d = NAMED[name] || NAMED.black;
  return colored(d[0], d[1], d[2]);
}
function basic(hex) {
  const key = 'basic' + hex;
  let m = matCache.get(key);
  if (!m) { m = new THREE.MeshBasicMaterial({ color: hex }); matCache.set(key, m); }
  return m;
}

let bloodTex = null;
function bloodTexture() {
  if (bloodTex || typeof document === 'undefined') return bloodTex;
  const S = 256, cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
  g.globalCompositeOperation = 'lighter';
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const blob = (x, y, r, a) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(255,255,255,' + a + ')'); gr.addColorStop(0.55, 'rgba(255,255,255,' + a * 0.45 + ')'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  };
  // canvas +y is down the body (flipY maps the canvas bottom to v = 0, the lowest ring of a panel)
  for (let i = 0; i < 9; i++) {                        // heavy soaked patches, mostly centre and low
    const x = S * (0.5 + (rnd() - 0.5) * 0.7), y = S * (0.25 + rnd() * 0.6), r = 26 + rnd() * 40;
    blob(x, y, r, 0.55 + rnd() * 0.4);
    for (let d = 0; d < 3; d++) {                      // runs
      const dx = x + (rnd() - 0.5) * r, len = 30 + rnd() * 90;
      for (let s = 0; s < len; s += 3) blob(dx + sin(s * 0.05) * 2, y + s, 5 + 4 * (1 - s / len), 0.22);
    }
  }
  for (let i = 0; i < 140; i++) blob(rnd() * S, rnd() * S, 2 + rnd() * rnd() * 12, 0.25 + rnd() * 0.5);   // spatter
  for (let i = 0; i < 5; i++) {                        // smeared hand wipes
    const x = S * (0.2 + rnd() * 0.6), y = S * (0.2 + rnd() * 0.6), a = rnd() * 3;
    for (let s = 0; s < 46; s += 2) blob(x + cos(a) * s, y + sin(a) * s * 0.6, 7, 0.10);
  }
  const img = g.getImageData(0, 0, S, S), px = img.data;
  for (let i = 0; i < px.length; i += 4) {
    const v = px[i], n = 200 + ((i * 2654435761) >>> 24) % 56;
    px[i] = px[i + 1] = px[i + 2] = n; px[i + 3] = v;
  }
  g.putImageData(img, 0, 0);
  bloodTex = new THREE.CanvasTexture(cv);
  bloodTex.colorSpace = THREE.SRGBColorSpace;
  return bloodTex;
}
const BLOOD_LEVELS = 5;
/** Blood overlay material for a 1..BLOOD_LEVELS coverage step (alpha-tested so the stains grow outward). */
function bloodOverlay(level) {
  const key = 'bloodOverlay' + level + (lambert ? 'L' : 'S');
  let m = matCache.get(key);
  if (!m) {
    const tex = bloodTexture();
    const opts = { color: 0x3a0508, map: tex, alphaTest: tex ? lerp(0.62, 0.07, (level - 1) / (BLOOD_LEVELS - 1)) : 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
    m = lambert ? new THREE.MeshLambertMaterial(opts) : new THREE.MeshStandardMaterial({ ...opts, roughness: 0.3, metalness: 0 });
    m.name = 'char_blood_' + level;
    matCache.set(key, m);
  }
  return m;
}

/* ========================================================================================== character */

const ROLE = {
  nurse:    { scrubs: 0x5f8b97, hair: 'bun', hairColor: 0x33241c, shoes: 0xc4c5bc, badge: true, female: true, sleeves: 'short', vneck: 'skin' },
  orderly:  { scrubs: 0x4c635b, hair: 'short', hairColor: 0x1d1a18, shoes: 0x141518, badge: true, sleeves: 'short', vneck: 'skin' },
  porter:   { scrubs: 0x55606c, pants: 0x23272d, hair: 'short', hairColor: 0x3b3027, shoes: 0x141518, sleeves: 'short', tucked: true, belt: true, vneck: 'skin' },
  doctor:   { scrubs: 0x5f7889, top: 0xcdcfc4, pants: 0x292d35, hair: 'short', hairColor: 0x4a4038, shoes: 0x141518, badge: true, sleeves: 'long', vneck: 'scrubs', skirt: 0.20 },
  patient:  { scrubs: 0xb1c0bb, pants: 'bare', hair: 'short', hairColor: 0x3a342f, shoes: 'bare', sleeves: 'short', vneck: 'skin', skirt: 0.235, skinName: 'skin_pale' },
  security: { scrubs: 0x1d2531, pants: 0x14171c, hair: 'cap', hairColor: 0x141a24, shoes: 0x0f1012, badge: true, badgeColor: 0xb59a48, sleeves: 'long', tucked: true, belt: true },
  surgeon:  { scrubs: 0x3d6a5d, hair: 'cap', hairColor: 0x3d6a5d, shoes: 0x9aa39c, mask: true, gloves: true, sleeves: 'long', skirt: 0.35 },
};

function resolveSpec(spec) {
  let role = spec.role;
  if (!ROLE[role]) { if (role) warnOnce('unknown role "' + role + '"'); role = 'orderly'; }
  const r = spec.gown && role !== 'patient' ? { ...ROLE[role], ...ROLE.patient, hair: ROLE[role].hair, hairColor: ROLE[role].hairColor, female: ROLE[role].female } : ROLE[role];
  const s = {
    id: spec.id ?? role, role,
    height: clamp(spec.height ?? 1.72, 1.2, 2.3), build: clamp(spec.build ?? 1, 0.6, 1.6),
    scrubs: spec.scrubs ?? r.scrubs, skin: spec.skin, skinName: r.skinName || 'skin',
    hair: spec.hair ?? r.hair, hairColor: spec.hairColor ?? r.hairColor,
    mask: spec.mask ?? !!r.mask, apron: !!spec.apron, gloves: spec.gloves ?? !!r.gloves, badge: spec.badge ?? !!r.badge,
    bloody: clamp01(spec.bloody ?? 0), gown: !!spec.gown || role === 'patient', glowEyes: !!spec.glowEyes,
    // extras beyond the contract
    posture: spec.posture || 'upright', armScale: spec.armScale ?? 1, headScale: spec.headScale ?? 1,
    female: spec.female ?? !!r.female, sleeves: spec.sleeves ?? r.sleeves, tucked: r.tucked, belt: r.belt, skirt: r.skirt || 0,
    vneck: r.vneck, shoes: spec.shoes ?? r.shoes, badgeColor: spec.badgeColor ?? r.badgeColor,
    apronColor: spec.apronColor ?? 0x8d8a6c, gloveColor: spec.gloveColor ?? (spec.apron ? 0x23292a : 0xa9bcc0),
    maskColor: spec.maskColor ?? 0xa7c2bf, seatHeight: spec.seatHeight ?? 0.46,
  };
  s.top = spec.top ?? r.top ?? s.scrubs;
  s.pants = spec.pants ?? r.pants ?? s.scrubs;
  if (s.hair === 'cap' && spec.hairColor == null && role !== 'security') s.hairColor = s.scrubs;
  return s;
}

function strHash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619); return (h >>> 0) / 4294967296; }

function buildMetrics(s) {
  const H = s.height;
  const headH = (1.72 / 7.5) * lerp(1, H / 1.72, 0.55) * s.headScale;
  const k = (H - headH) / B.CHIN;
  const w = s.build, wS = lerp(1, w, 0.6), wL = lerp(1, w, 0.85), dz = lerp(1, w, 0.75);
  const hunch = s.posture === 'hunched' ? 1 : 0;
  return {
    H, headH, k, w, wS, wL, dz,
    hipY: B.HIP * k, hipX: B.HIP_X * k * wS, shX: B.SH_X * k * wS, shY: (B.SHOULDER - B.CHEST) * k,
    spineOff: (B.SPINE - B.HIP) * k, chestOff: (B.CHEST - B.SPINE) * k, neckOff: (B.NECK - B.CHEST) * k,
    headOff: B.CHIN * k + 0.22 * headH - B.NECK * k,
    upper: B.UPPER * k * s.armScale, fore: B.FORE * k * s.armScale, thigh: B.THIGH * k, shin: B.SHIN * k,
    ankleY: B.ANKLE * k, footX: 0.058 * k * wS, seat: s.seatHeight,
    hSpine: -0.09 * hunch, hChest: -0.16 * hunch, hNeck: -0.21 * hunch, hHead: 0.28 * hunch, hArm: 0.23 * hunch, hunchZ: 0.028 * k * hunch,
  };
}

const _gz = new THREE.Vector3();
const _v = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const LQ = new Float32Array(4);

class Character {
  constructor(spec) {
    const s = this.spec = resolveSpec(spec || {});
    const m = this.m = buildMetrics(s);
    this.id = s.id;
    this.height = s.height;
    this.seatHeight = s.seatHeight;
    this.seed = strHash(String(s.id)) * 40;
    this.group = new THREE.Group();
    this.group.name = 'character:' + s.id;
    this.group.userData.character = this;

    this._buildSkeleton();
    this._buildBody();

    // animation state
    this.anim = 'idle';
    this._def = ANIMS.idle;
    this.speed = 1;
    this.t = 0;
    this.phase = this.seed;           // shared by all gaits so walk ↔ run keeps the feet in step
    this._cur = new Float32Array(POSE_SIZE);
    this._snap = new Float32Array(POSE_SIZE);
    this._tgt = new Float32Array(POSE_SIZE);
    this._prev = new Float32Array(POSE_SIZE);
    this._sgn = new Float32Array(POSE_QUATS.length).fill(1);
    this._fade = 0; this._fadeT = 0;
    this._posed = false;
    this._look = null; this._lookObj = null; this._lookPt = new THREE.Vector3();
    this.lookYaw = 0; this.lookPitch = 0;       // smoothed, radians, relative to the chest
    this.aimYaw = 0; this.aimPitch = 0;
    this.lookSpeed = 5;
    this.body = null;                            // the real body (people.js), once its file is in
    this._gaze = null; this._gazeT = 0; this._faceState = null;

    // ground speed (m/s) each gait matches at anim speed 1: strideSpeed.walk, strideSpeed('run'), or as a number
    // (valueOf) for the current gait — so `v / character.strideSpeed` and `v / character.strideSpeed[anim]` both work.
    const ch = this;
    const ss = function strideSpeed(name) { const g = GAITS[name ?? ch.anim]; return g ? g.v : 0; };
    for (const n in GAITS) ss[n] = GAITS[n].v;
    ss.valueOf = () => (GAITS[ch.anim] || GAITS.walk).v;
    ss.toString = () => String(ss.valueOf());
    this.strideSpeed = ss;

    this.setBloody(s.bloody);
    this._evaluate();
    this._cur.set(this._tgt);
    this._apply(0);
    this._posed = true;
  }

  _buildSkeleton() {
    const m = this.m, b = this.bones = {};
    const bone = (name, parent, x, y, z) => { const o = new THREE.Object3D(); o.name = name; o.position.set(x, y, z); parent.add(o); b[name] = o; return o; };
    bone('hips', this.group, 0, m.hipY, 0);
    bone('spine', b.hips, 0, m.spineOff, 0);
    bone('chest', b.spine, 0, m.chestOff, 0);
    bone('neck', b.chest, 0, m.neckOff, -0.004 * m.k);
    bone('head', b.neck, 0, m.headOff, 0.004 * m.k);
    for (const [sfx, side] of [['L', -1], ['R', 1]]) {
      bone('shoulder' + sfx, b.chest, side * m.shX, m.shY, 0);
      bone('elbow' + sfx, b['shoulder' + sfx], 0, -m.upper, 0);
      bone('hand' + sfx, b['elbow' + sfx], 0, -m.fore, 0);
      bone('thigh' + sfx, b.hips, side * m.hipX, 0, 0);
      bone('knee' + sfx, b['thigh' + sfx], 0, -m.thigh, 0);
      bone('foot' + sfx, b['knee' + sfx], 0, -m.shin, 0);
    }
    // attachment sockets
    const sk = this.sockets = {};
    for (const [sfx, side] of [['L', -1], ['R', 1]]) {
      const o = new THREE.Object3D(); o.name = 'socket:hand' + sfx;
      o.position.set(-side * 0.012 * m.k, -0.052 * m.k * this.spec.armScale, -0.004 * m.k);
      if (side < 0) o.scale.x = -1;                 // held items are modelled for the right hand
      b['hand' + sfx].add(o); sk['hand' + sfx] = o;
    }
    sk.back = new THREE.Object3D(); sk.back.name = 'socket:back'; sk.back.position.set(0, 0.03 * m.k, 0.078 * m.k * m.dz); b.chest.add(sk.back);
    sk.head = new THREE.Object3D(); sk.head.name = 'socket:head'; sk.head.position.set(0, 0.28 * m.headH, -0.03 * m.headH); b.head.add(sk.head);
  }

  _buildBody() {
    const s = this.spec, m = this.m, b = this.bones;
    const k = m.k, tx = k * m.w, tz = k * m.dz, lw = k * m.wL, arm = k * s.armScale;
    this.meshes = [];
    const part = (bone, g, mat, sx, sy, sz, cast = true) => {
      const mesh = new THREE.Mesh(g, mat);
      mesh.scale.set(sx, sy, sz);
      mesh.castShadow = cast;
      mesh.matrixAutoUpdate = false; mesh.updateMatrix();
      bone.add(mesh); this.meshes.push(mesh);
      return mesh;
    };
    const skin = s.skin != null ? colored(s.skin, 0.75) : named(s.skinName);
    const top = cloth(s.top), pantsBare = s.pants === 'bare', pants = pantsBare ? skin : cloth(s.pants);
    const f = s.female ? 'f' : '';
    this._skin = skin;

    // torso
    part(b.hips, GEO.pelvis(f), pantsBare ? top : pants, tx, k, tz);
    if (s.belt) part(b.hips, GEO.belt(), named('black'), tx, k, tz, false);
    part(b.spine, GEO.abdomen(s.tucked ? 'tuck' : f), top, tx, k, tz);
    this._chest = part(b.chest, GEO.chest(f), top, tx, k, tz);
    this._chest.matrixAutoUpdate = true;
    this._chestZ = tz;
    part(b.neck, GEO.neck(), skin, lw, k, lw, false);
    if (s.vneck) part(b.chest, GEO.vneck(), s.vneck === 'skin' ? skin : cloth(s.scrubs), tx, k, tz, false);

    // head
    const hh = m.headH, hw = hh * lerp(1, m.w, 0.3);
    part(b.head, GEO.head(s.mask ? 'm' : ''), skin, hw, hh, hh);
    this._eyes = part(b.head, GEO.eyes(1), named('black'), hw, hh, hh, false);
    this._glow = null; this._headScale = [hw, hh];
    if (s.glowEyes) this.setGlowEyes(true);
    if (s.mask) part(b.head, GEO.mask(), cloth(s.maskColor), hw, hh, hh, false);
    if (s.hair && s.hair !== 'bald') {
      const type = s.hair === 'cap' ? (s.role === 'security' ? 'peaked' : 'cap') : ['short', 'bun', 'long', 'lank'].includes(s.hair) ? s.hair : 'short';
      part(b.head, GEO.hair(type), type === 'cap' || type === 'peaked' ? cloth(s.hairColor) : colored(s.hairColor, 0.6), hw, hh, hh);
    }

    // arms
    const glove = s.gloves ? colored(s.gloveColor, 0.45) : skin;
    this._hands = [];
    for (const [sfx, side] of [['L', -1], ['R', 1]]) {
      if (s.sleeves === 'long') {
        part(b['shoulder' + sfx], GEO.sleeveLong(side), top, lw, arm, lw);
        part(b['elbow' + sfx], GEO.forearmSleeve(), top, lw, arm, lw);
      } else {
        part(b['shoulder' + sfx], GEO.upperArm(side), skin, lw, arm, lw);
        part(b['shoulder' + sfx], GEO.sleeveShort(side), top, lw, arm, lw, false);
        part(b['elbow' + sfx], GEO.forearm(), skin, lw, arm, lw);
      }
      this._hands.push(part(b['hand' + sfx], GEO.hand(side, s.gloves ? 1 : 0), glove, lw * 1.08, arm * 1.06, lw * 1.08));
    }
    this._handMat = glove;

    // legs
    const shoeBare = s.shoes === 'bare';
    for (const sfx of ['L', 'R']) {
      part(b['thigh' + sfx], GEO.thigh(pantsBare ? 1 : 0), pants, lw, k, lw);
      part(b['knee' + sfx], GEO.shin(pantsBare ? 1 : 0), pants, lw, k, lw);
      part(b['foot' + sfx], shoeBare ? GEO.bareFoot() : GEO.shoe(), shoeBare ? skin : colored(s.shoes, 0.5), lw, k, k);
    }

    // hanging cloth: panels on pivots at the hip line that follow the legs
    this._front = this._back = null;
    const pivot = (name) => { const o = new THREE.Object3D(); o.name = name; b.hips.add(o); return o; };
    this._bloodMeshes = [];
    const overlay = (bone, g, sx, sy, sz) => {
      const mesh = part(bone, g, bloodOverlay(1), sx, sy, sz, false);
      mesh.visible = false; this._bloodMeshes.push(mesh);
      return mesh;
    };
    if (s.skirt) {
      this._front = pivot('skirtFront'); this._back = pivot('skirtBack');
      part(this._front, GEO.skirtFront(s.skirt, 0), top, tx, k, tz);
      part(this._back, GEO.skirtBack(s.skirt), top, tx, k, tz);
    }
    if (s.apron) {
      const rubber = colored(s.apronColor, 0.38);
      if (!this._front) this._front = pivot('skirtFront');
      part(b.chest, GEO.apronBib(0, f), rubber, tx, k, tz, false);
      part(b.spine, GEO.apronMid(f), rubber, tx, k, tz, false);
      part(this._front, GEO.apronSkirt(0), rubber, tx, k, tz);
      overlay(b.chest, GEO.apronBib(0.003, f), tx, k, tz);
      overlay(this._front, GEO.apronSkirt(0.003), tx, k, tz);
    } else {
      overlay(b.chest, GEO.chestFront(f), tx, k, tz);
      if (s.skirt) overlay(this._front, GEO.skirtFront(s.skirt, 0.003), tx, k, tz);
      else overlay(b.spine, GEO.abdomenFront(f), tx, k, tz);
    }
    if (s.badge) part(b.chest, GEO.badge(), s.badgeColor != null ? colored(s.badgeColor, 0.4, 0.8) : named('white'), tx, k, tz * (s.apron ? 1.12 : 1), false);
  }

  /** Switch animation. opts: fade (s, default 0.25), speed (default 1), restart (re-trigger the same animation). */
  setAnim(name, opts = {}) {
    let def = ANIMS[name];
    if (!def) { warnOnce('unknown animation "' + name + '"'); name = 'idle'; def = ANIMS.idle; }
    const speed = opts.speed ?? 1;
    this.speed = speed;
    if (name === this.anim && !opts.restart) return this;
    const fade = opts.fade ?? 0.25;
    this.anim = name; this._def = def;
    this.t = 0;
    if (fade > 0 && this._posed) { this._snap.set(this._cur); this._fade = fade; this._fadeT = 0; } else { this._fade = 0; }
    this._evaluate();
    if (this._fade > 0) {                       // choose the short way round for every joint once, at the start of the fade
      const a = this._snap, b = this._tgt;
      for (let n = 0; n < POSE_QUATS.length; n++) {
        const o = POSE_QUATS[n];
        this._sgn[n] = a[o] * b[o] + a[o + 1] * b[o + 1] + a[o + 2] * b[o + 2] + a[o + 3] * b[o + 3] < 0 ? -1 : 1;
      }
    }
    if (!(this._fade > 0)) { this._cur.set(this._tgt); this._apply(0); }
    return this;
  }

  /**
   * Which way a gait carries this body, radians from where it faces (0 = ahead, + = to its left, ±PI = back; null = ahead
   * again). For whoever is moved by a player, who may back away or side-step; everybody else walks where they look.
   */
  setWay(a) {
    let w = this._way;
    if (a == null) { this._way = null; return this; }
    if (!w) w = this._way = { yaw: 0, to: 0, rev: false, off: 0 };
    const h = Math.abs(a), rev = w.rev ? h > 1.7 : h > 1.95;                  // (a pure side-step is walked forwards, whichever side)
    if (rev !== w.rev) { const at = w.rev ? w.off - this.phase : w.off + this.phase; w.rev = rev; w.off = rev ? at + this.phase : at - this.phase; }      // the feet stay where they are in the stride
    w.to = rev ? a - Math.sign(a) * PI : a;
    if (!this._def.gait) w.yaw = w.to;
    return this;
  }

  /** Put the running animation at time t (s) and pose it at once, without a restart: whatever hangs on the bones sees the same instant. */
  setAnimTime(t) {
    this.t = t;
    if (!this.group.visible) return this;
    this._evaluate();
    if (this._fade > 0) blendPose(this._cur, this._snap, this._tgt, ease(clamp01(this._fadeT / this._fade)), this._sgn);
    else this._cur.set(this._tgt);
    this._apply(0);
    return this;
  }

  /** Head (and a little torso) tracks a world point. Pass a Vector3 (copied), an Object3D (followed live) or null. */
  lookAt(target, opts) {
    if (!target) { this._look = null; this._lookObj = null; return this; }
    if (target.isObject3D) { this._lookObj = target; this._look = this._lookPt; }
    else if (opts && opts.live) { this._lookObj = null; this._look = target; }
    else { this._lookObj = null; this._look = this._lookPt.set(target.x, target.y, target.z); }
    return this;
  }

  /** 0..1 — blood on the apron / clothes front and, from about 0.4, the hands. */
  setBloody(v) {
    v = clamp01(v || 0);
    this.bloody = v;
    const level = Math.ceil(v * BLOOD_LEVELS - 1e-6);
    for (const mesh of this._bloodMeshes) {
      mesh.visible = level > 0;
      if (level > 0) mesh.material = bloodOverlay(level);
    }
    const hm = v >= 0.4 ? named('blood') : this._handMat;
    for (const h of this._hands) h.material = hm;
    if (this.body) this.body.setBlood(level);
    return this;
  }

  setVisible(b) { this.group.visible = !!b; return this; }

  /* ---- the face (people.js draws it; the plain figure has none, but remembers) ---- */

  /** neutral smile warm sad cry fear stern sorry asleep slack(left|right); k 0..1; fade in seconds. */
  setFace(name, k = 1, fade = 0.4) {
    this._faceState = { name: name || 'neutral', k };
    if (this.body) this.body.setFace(name, k, fade);
    return this;
  }
  /** The eyes only (Vector3 or Object3D, both followed live; null = wherever the head looks). The head comes after. */
  setGaze(target) {
    if ((target || null) !== this._gaze) this._gazeT = 0;
    this._gaze = target || null;
    return this;
  }
  /** How far the mouth is open right now, 0..1 (the loudness of this person's voice). */
  setMouth(v) { if (this.body) this.body.mouthTo = v > 0 ? Math.min(1, v) : 0; return this; }
  _gazePoint() {
    const g = this._gaze;
    if (g) return g.isObject3D ? g.getWorldPosition(_gz) : g;
    return this._look && this._cur[LOOK] > 0.15 ? this._look : null;
  }
  /** Co-op avatars (remote.js): the look of a ward slot, 0..3. Loads that person's file the first time. */
  wearSlot(slot, ch = 'casey') {
    const key = castKey(ch, slot);
    if (slot === this._slot && key === this._key) return;
    const same = key === this._key;
    this._slot = slot; this._key = key;
    setArmband(this, key === ch && ch !== 'casey' ? slot : null);
    if (!same) dressPerson(this, key, {}, null, true);
  }
  /** Another person's size (before their body is put on): the same skeleton, other lengths. */
  refit(height, build = 1) {
    if (!height || (Math.abs(height - this.height) < 1e-4 && Math.abs(build - this.spec.build) < 1e-4)) return;
    this.spec.height = this.height = height; this.spec.build = build;
    const m = Object.assign(this.m, buildMetrics(this.spec)), b = this.bones, sk = this.sockets;
    this._shoulders = false; m.abd = undefined;
    b.hips.position.y = m.hipY; b.spine.position.y = m.spineOff; b.chest.position.y = m.chestOff; b.neck.position.set(0, m.neckOff, -0.004 * m.k); b.head.position.set(0, m.headOff, 0.004 * m.k);
    for (const [S, side] of [['L', -1], ['R', 1]]) {
      b['shoulder' + S].position.set(side * m.shX, m.shY, 0); b['elbow' + S].position.y = -m.upper; b['hand' + S].position.y = -m.fore;
      b['thigh' + S].position.x = side * m.hipX; b['knee' + S].position.y = -m.thigh; b['foot' + S].position.y = -m.shin;
      sk['hand' + S].position.set(-side * 0.012 * m.k, -0.052 * m.k * this.spec.armScale, -0.004 * m.k);
    }
    sk.back.position.set(0, 0.03 * m.k, 0.078 * m.k * m.dz); sk.head.position.set(0, 0.28 * m.headH, -0.03 * m.headH);
    if (this._armband && this._armband.visible) setArmband(this, this._slot);           // it was put on with the other person's measurements
  }
  /** Fingers of one hand: null = by what the hand is doing, or a name of people.js's CURL table. */
  setHand(side, name) { if (this.body) this.body.handSet[side] = name || null; return this; }

  /** Two pale pinpoints in the eye sockets (unlit, so they show in total darkness). */
  setGlowEyes(on) {
    if (on && !this._glow) {
      const [hw, hh] = this._headScale;
      const mesh = this._glow = new THREE.Mesh(GEO.eyes(0.36), basic(0xf2ead0));
      mesh.scale.set(hw, hh, hh * 1.25); mesh.matrixAutoUpdate = false; mesh.updateMatrix();
      this.bones.head.add(mesh); if (!this.body) this.meshes.push(mesh);
    }
    if (this._glow) this._glow.visible = !!on;
    return this;
  }

  /**
   * Parent an object to a socket: 'handR' | 'handL' | 'back' | 'head'. Held items from makeHeldItem are modelled for
   * the right hand, business end along the thumb side (hammer grip). opts.grip = 'icepick' flips it for stabbing.
   */
  attach(object3d, slot = 'handR', opts = {}) {
    if (!object3d) return null;
    let sock = this.sockets[slot];
    if (!sock) { warnOnce('unknown attach slot "' + slot + '"'); sock = this.sockets.handR; }
    if ((opts.grip || object3d.userData?.grip) === 'icepick') object3d.rotation.set(PI, 0, 0);
    else if (opts.grip === 'hammer') object3d.rotation.set(0, 0, 0);
    sock.add(object3d);
    return object3d;
  }
  detach(object3d) { if (object3d && object3d.parent) object3d.parent.remove(object3d); return object3d; }

  /** World position of the middle of the head. */
  headWorldPos(out = new THREE.Vector3()) {
    const h = this.bones.head;
    h.updateWorldMatrix(true, false);
    return out.set(0, 0.28 * this.m.headH, -0.03 * this.m.headH).applyMatrix4(h.matrixWorld);
  }

  /** Ground speed (m/s) a gait animation matches at speed 1 (0 for non-gaits). */
  gaitSpeed(name = this.anim) { const g = GAITS[name]; return g ? g.v : 0; }

  _evaluate() {
    W = this._tgt; C = this.m; frameDirty = true;
    const def = this._def;
    if (def.gait) gaitPose(def.gait, this.phase, this._way);
    else def.fn(this.t, this);
    // keep every quaternion on the same hemisphere as last frame (IK results can flip sign) so fades stay continuous
    const T = this._tgt, Pv = this._prev;
    if (this._posed) {
      for (let n = 0; n < POSE_QUATS.length; n++) {
        const o = POSE_QUATS[n];
        if (T[o] * Pv[o] + T[o + 1] * Pv[o + 1] + T[o + 2] * Pv[o + 2] + T[o + 3] * Pv[o + 3] < 0) { T[o] = -T[o]; T[o + 1] = -T[o + 1]; T[o + 2] = -T[o + 2]; T[o + 3] = -T[o + 3]; }
      }
    }
    Pv.set(T);
  }

  /** Advance the animation by dt seconds of game time. */
  update(dt) {
    if (!(dt > 0)) return;
    pumpDressing();
    const def = this._def;
    this.t += dt * this.speed;
    if (def.gait) { this.phase += dt * this.speed * def.gait.v / (def.gait.CL * this.m.k); if (this._way) this._way.yaw = damp(this._way.yaw, this._way.to, 10, dt); }
    if (!this.group.visible) { if (this._fade > 0) this._fadeT += dt; return; }
    this._evaluate();
    if (this._fade > 0) {
      this._fadeT += dt;
      const u = this._fadeT / this._fade;
      if (u >= 1) { this._fade = 0; this._cur.set(this._tgt); }
      else blendPose(this._cur, this._snap, this._tgt, ease(u), this._sgn);
    } else this._cur.set(this._tgt);
    this._apply(dt);
    this._seen = true;
    if (this.body) this.body.tick(dt);
  }

  _apply(dt) {
    const P = this._cur, b = this.bones, m = this.m;
    b.hips.position.set(P[HP], P[HP + 1], P[HP + 2]);
    b.hips.quaternion.set(P[HQ], P[HQ + 1], P[HQ + 2], P[HQ + 3]);
    b.spine.quaternion.set(P[SP], P[SP + 1], P[SP + 2], P[SP + 3]);
    b.chest.quaternion.set(P[CH], P[CH + 1], P[CH + 2], P[CH + 3]);
    b.neck.quaternion.set(P[NK], P[NK + 1], P[NK + 2], P[NK + 3]);
    b.head.quaternion.set(P[HD], P[HD + 1], P[HD + 2], P[HD + 3]);
    b.shoulderL.quaternion.set(P[SHL], P[SHL + 1], P[SHL + 2], P[SHL + 3]);
    b.elbowL.quaternion.set(P[SHL + 4], P[SHL + 5], P[SHL + 6], P[SHL + 7]);
    b.handL.quaternion.set(P[SHL + 8], P[SHL + 9], P[SHL + 10], P[SHL + 11]);
    b.shoulderR.quaternion.set(P[SHR], P[SHR + 1], P[SHR + 2], P[SHR + 3]);
    b.elbowR.quaternion.set(P[SHR + 4], P[SHR + 5], P[SHR + 6], P[SHR + 7]);
    b.handR.quaternion.set(P[SHR + 8], P[SHR + 9], P[SHR + 10], P[SHR + 11]);

    // legs: two-bone IK from the blended foot targets
    let fwd = 0, back = 0;
    const sw = this._swing || (this._swing = [0, 0, 0, 0]);
    for (let side = -1; side <= 1; side += 2) {
      const o = side < 0 ? FLP : FRP, ko = side < 0 ? FLK : FRK;
      const th = side < 0 ? b.thighL : b.thighR, kn = side < 0 ? b.kneeL : b.kneeR, ft = side < 0 ? b.footL : b.footR;
      qRot(P, HQ, side * m.hipX, 0, 0);
      const ax = P[HP] + _x, ay = P[HP + 1] + _y, az = P[HP + 2] + _z;
      limbIK(ax, ay, az, P[o], P[o + 1], P[o + 2], P[ko], P[ko + 1], P[ko + 2], m.thigh, m.shin, false);
      qConjMul(LQ, 0, P, HQ, IQ1, 0); th.quaternion.set(LQ[0], LQ[1], LQ[2], LQ[3]);
      {
        // how far forward / back this leg reaches, seen from the pelvis (drives the hanging cloth)
        qRot(LQ, 0, 0, -1, 0);
        const a1 = Math.atan2(-_z, -_y);
        qRotInv(P, HQ, P[o] - ax, P[o + 1] - ay, P[o + 2] - az);
        const a2 = Math.atan2(-_z, -_y);
        const i = side < 0 ? 0 : 1;
        sw[i] = Math.max(a1, a2 * 0.9); sw[2 + i] = Math.min(a1, a2 * 0.9);
        fwd = Math.max(fwd, sw[i]); back = Math.min(back, sw[2 + i]);
      }
      qConjMul(LQ, 0, IQ1, 0, IQ2, 0); kn.quaternion.set(LQ[0], LQ[1], LQ[2], LQ[3]);
      qConjMul(LQ, 0, IQ2, 0, P, o + 3); ft.quaternion.set(LQ[0], LQ[1], LQ[2], LQ[3]);
    }
    if (this._front) this._front.rotation.x = clamp(fwd, 0, 1.75) * 0.88;
    if (this._back) this._back.rotation.x = clamp(back, -1.4, 0) * 0.88;

    // breathing
    const br = P[BREATH];
    this._chest.scale.z = this._chestZ * (1 + 0.022 * br);

    // head tracking, layered on the pose
    const w = P[LOOK];
    let ty = 0, tp = 0;
    if (this._lookObj && this._look) this._lookObj.getWorldPosition(this._lookPt);
    // the eyes are there first; the head turns after them, and not all the way
    let look = this._look, part = 1;
    if (!look && this._gaze && this.body) { this._gazeT += dt; if (this._gazeT > 0.25) { look = this._gazePoint(); part = 0.55; } }
    if (look && w > 0.01) {
      b.chest.updateWorldMatrix(true, false);
      _v.copy(look).applyMatrix4(_m.copy(b.chest.matrixWorld).invert());
      // (cast.js props a patient up after this: what they look at is judged from where the chest will be, or the chin ends up on it)
      const prop = this._prop || 0;
      if (prop) { const c = Math.cos(0.86 * prop), s = Math.sin(0.86 * prop), y = _v.y; _v.y = y * c - _v.z * s; _v.z = y * s + _v.z * c; }
      _v.y -= m.neckOff + m.headOff + 0.25 * m.headH;
      let yaw = Math.atan2(-_v.x, -_v.z);
      const pitch = Math.atan2(_v.y, Math.hypot(_v.x, _v.z)) + 0.36 * prop;
      // directly behind: keep turning the way we were already turned instead of flipping sides
      if (Math.abs(yaw) > 2.3 && yaw * this.lookYaw < 0) yaw = -yaw;
      this.aimYaw = damp(this.aimYaw, clamp(yaw, -1.2, 1.2), 6, dt || 1);
      this.aimPitch = damp(this.aimPitch, clamp(pitch, -1, 1), 6, dt || 1);
      const lim = 1.15 * Math.min(1.25, w);
      ty = clamp(yaw, -lim, lim) * Math.min(1, w) * part; tp = clamp(pitch, -0.6, 0.6) * Math.min(1, w) * part;
    } else if (!look) {
      this.aimYaw = damp(this.aimYaw, 0, 4, dt); this.aimPitch = damp(this.aimPitch, 0, 4, dt);
    }
    if (dt > 0) { this.lookYaw = damp(this.lookYaw, ty, this.lookSpeed, dt); this.lookPitch = damp(this.lookPitch, tp, this.lookSpeed, dt); }
    else if (!this._posed) { this.lookYaw = ty; this.lookPitch = tp; }
    const ly = this.lookYaw, lp = this.lookPitch;
    if (Math.abs(ly) > 1e-4 || Math.abs(lp) > 1e-4) {
      _q.setFromAxisAngle(_v.set(0, 1, 0), ly * 0.10); b.spine.quaternion.premultiply(_q);
      _q.setFromAxisAngle(_v, ly * 0.14); b.chest.quaternion.premultiply(_q);
      _q.setFromAxisAngle(_v, ly * 0.30); _q2.setFromAxisAngle(_v.set(1, 0, 0), lp * 0.4); b.neck.quaternion.premultiply(_q.multiply(_q2));
      _q.setFromAxisAngle(_v.set(0, 1, 0), ly * 0.46); _q2.setFromAxisAngle(_v.set(1, 0, 0), lp * 0.6); b.head.quaternion.premultiply(_q.multiply(_q2));
    }
  }

  /** Detach from the scene (geometries and materials are shared and stay alive). */
  dispose() { undress(this); if (this.group.parent) this.group.parent.remove(this.group); }
}

/**
 * makeCharacter(spec) → character.
 * spec: { id, role: 'nurse'|'orderly'|'porter'|'doctor'|'patient'|'security'|'surgeon', height = 1.72, build = 1,
 *         scrubs, skin, hair: 'short'|'bun'|'long'|'bald'|'cap' (+ 'lank'), hairColor, mask, apron, gloves, badge,
 *         bloody: 0..1, gown, glowEyes }
 * extras: posture: 'hunched', armScale, headScale, female, top, pants, shoes, apronColor, gloveColor, maskColor,
 *         sleeves: 'short'|'long', seatHeight.
 */
export function makeCharacter(spec) { return new Character(spec); }

/** First-person arms (contract 6, 3.4): { skin, sleeve } → rig. Empty (rig.empty) until the arms have been loaded. */
export function makeViewHands(opts = {}) { return buildViewHands({ torch: () => makeHeldItem('flashlight'), ...opts }); }

/* ========================================================================================= held items */

/**
 * makeHeldItem(type) → Object3D, modelled for the right-hand socket: grip at the origin, the business end
 * along −Z (the thumb side of the fist; forward when the arm hangs), −Y toward the fingers.
 * Types: 'scalpel' | 'bonesaw' | 'clipboard' | 'syringe' | 'flashlight' | 'keys' | 'mop' | 'tray' (+ 'knife').
 */
export function makeHeldItem(type) {
  const g = new THREE.Group();
  g.name = 'held:' + type;
  g.userData.type = type;
  const add = (key, build, material, cast = true) => {
    const mesh = new THREE.Mesh(geo('item:' + key, build), material);
    mesh.castShadow = cast;
    g.add(mesh);
    return mesh;
  };
  const steel = named('steel'), dark = named('plastic_dark');
  const blade = (w, h, len, z) => () => {            // a flat blade tapering to a point at −Z
    const b = new THREE.BoxGeometry(w, h, len), p = b.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getZ(i) < 0) p.setY(i, p.getY(i) * 0.12 - h * 0.42);
    b.computeVertexNormals();
    return moved(b, 0, 0, z);
  };
  switch (type) {
    case 'scalpel':
      add('scalpel_h', () => box(0.007, 0.010, 0.115, 0, 0, -0.012), steel);
      add('scalpel_b', blade(0.0016, 0.016, 0.055, -0.097), named('chrome'));
      break;
    case 'knife':
      add('knife_h', () => box(0.022, 0.028, 0.12, 0, 0, 0.0), dark);
      add('knife_g', () => box(0.012, 0.045, 0.012, 0, 0, -0.064), steel);
      add('knife_b', blade(0.003, 0.036, 0.27, -0.205), named('chrome'));
      break;
    case 'bonesaw':
      add('saw_h', () => merge([box(0.024, 0.034, 0.115, 0, 0, 0.0), box(0.022, 0.07, 0.022, 0, -0.03, 0.045)]), named('wood_desk'));
      add('saw_f', () => merge([
        box(0.007, 0.009, 0.36, 0, 0.052, -0.235), box(0.007, 0.075, 0.009, 0, 0.018, -0.412), box(0.007, 0.06, 0.009, 0, 0.026, -0.06),
      ]), steel);
      add('saw_b', () => box(0.0015, 0.03, 0.35, 0, -0.022, -0.235), named('chrome'));
      break;
    case 'clipboard':
      add('clip_b', () => box(0.006, 0.32, 0.23, 0.004, -0.115, -0.03), named('wood_desk'));
      add('clip_p', () => box(0.002, 0.285, 0.205, 0.0085, -0.125, -0.03), named('paper'), false);
      add('clip_c', () => box(0.012, 0.028, 0.09, 0.008, 0.03, -0.03), steel, false);
      break;
    case 'syringe':
      add('syr_b', () => cyl(0.0075, 0.0075, 0.085, 7, 0, 0, -0.03, PI / 2), named('plastic_cream'));
      add('syr_p', () => merge([cyl(0.003, 0.003, 0.05, 5, 0, 0, 0.035, PI / 2), cyl(0.011, 0.011, 0.004, 7, 0, 0, 0.06, PI / 2), cyl(0.012, 0.012, 0.004, 7, 0, 0, 0.012, PI / 2)]), named('white'), false);
      add('syr_n', () => cyl(0.0012, 0.0012, 0.05, 4, 0, 0, -0.097, PI / 2), named('chrome'), false);
      break;
    case 'flashlight':
      add('fl_b', () => merge([cyl(0.017, 0.017, 0.15, 16, 0, 0, 0.0, PI / 2), cyl(0.018, 0.026, 0.040, 16, 0, 0, -0.093, PI / 2), cyl(0.0275, 0.0275, 0.012, 16, 0, 0, -0.119, PI / 2), cyl(0.0185, 0.0185, 0.008, 16, 0, 0, 0.071, PI / 2)]), dark);
      add('fl_l', () => cyl(0.023, 0.023, 0.002, 16, 0, 0, -0.1252, PI / 2), basic(0xfff0c8), false);
      break;
    case 'keys':
      add('keys_r', () => moved(new THREE.TorusGeometry(0.018, 0.002, 4, 10), 0, -0.03, 0, 0, PI / 2, 0), steel, false);
      add('keys_k', () => merge([
        box(0.002, 0.05, 0.012, 0.003, -0.07, 0.004, 0.15, 0, 0.08), box(0.002, 0.045, 0.011, -0.003, -0.068, -0.005, -0.2, 0, -0.1), box(0.002, 0.04, 0.01, 0, -0.066, 0.0, 0.02),
      ]), steel, false);
      break;
    case 'mop':
      add('mop_s', () => cyl(0.013, 0.013, MOP_LEN, 6, 0, 0, MOP_GRIP - MOP_LEN / 2, PI / 2), named('wood_desk'));
      add('mop_h', () => merge([
        moved(new THREE.SphereGeometry(1, 8, 5), 0, 0, MOP_GRIP - MOP_LEN + 0.02, 0, 0, 0, 0.15, 0.15, 0.06),
        cyl(0.03, 0.05, 0.08, 6, 0, 0, MOP_GRIP - MOP_LEN + 0.07, PI / 2),
      ]), colored(0x86857a, 1));
      break;
    case 'tray':
      add('tray', () => merge([
        box(0.42, 0.30, 0.006, -0.19, -0.02, 0.014),
        box(0.42, 0.008, 0.022, -0.19, 0.13, 0.004), box(0.42, 0.008, 0.022, -0.19, -0.17, 0.004),
        box(0.008, 0.30, 0.022, 0.02, -0.02, 0.004), box(0.008, 0.30, 0.022, -0.40, -0.02, 0.004),
      ]), steel);
      break;
    default:
      warnOnce('unknown held item "' + type + '"');
  }
  return g;
}

/** Every type makeHeldItem() accepts. */
export const HELD_ITEM_TYPES = ['scalpel', 'bonesaw', 'clipboard', 'syringe', 'flashlight', 'keys', 'mop', 'tray', 'knife'];
