// cast.js — the people of Larkspur Ward: looks (design spec section J), voices (spec I), and the small
// attachments characters.js has no option for (flat cap, glasses glints, the pen in Dani's bun, striped pyjamas,
// a grey bob, the red rucksack, blankets and pillows for patients in bed).
//
// EXPORTS
//   CAST                 character specs by key: dani, dani_n5, dani_end, gideon, gideon_r9, pym, edie, okoro,
//                        aggie, aggie_coat, unknown, new_starter   (each also carries `meta`: speaker, sounds, bed …)
//   SPEAKERS             subtitle names and colours per speaker id (spec G): { DANI: { name, color }, … }
//   VOICES               voice timbres registered with audio.registerVoice (spec I)
//   BED_POSES            names accepted by actor.setBedPose
//   BED_Y                mattress top (0.6)
//   spawnCast(id, variant?, anchor?) → actor
//        id 'dani' | 'gideon' | 'pym' | 'edie' | 'okoro' | 'aggie' | 'unknown' | 'new_starter' (or a full CAST key);
//        variant 'n5' | 'end' | 'r9' | 'coat' | null. The actor's id is always the base id ('dani', 'gideon', …), so
//        spawning another variant replaces the same person (and keeps their position when no anchor is given).
//        Patients with no anchor are put in their own bed (leveldata BEDS) in their signature pose.
//   makeCastCharacter(key) → character      (the dressed character without an actor — for props / photographs)
//
// The actor returned by spawnCast has, on top of the actors.js API:
//   actor.variant                    the CAST key in use
//   actor.items                      named attachments: cap, glasses, glints, pen, paper, pad, rucksack, handbag, bedding …
//   actor.inBed(bed = own, pose?)    place on a bed (number, 'bed4', anchor or Vector3) at mattress height
//   actor.outOfBed(anchorOrPos?, anim?, fade?)   standing again (bedding hidden); common.js getUp() does it in full view
//   actor.setBedPose(name)           'sleep' | 'hand_out' | 'sit_up' | 'wave' | 'read' | 'pad' | 'vent' | 'face_wall'
//   actor.bedPose                    current name (null when not in bed)
//   actor.headTurn                   radians; a sleeping head turned to one side (+ = to the patient's left)
//   actor.armsStill                  true → arms hang still while walking (Dani on Night 5)
//   actor.handsInPockets             true → the new starter's stance
//   actor.glint                      brightness multiplier of Gideon's glasses glints (1)
//   actor.farLight = true            (actors.js) cast members stay readable under a lit panel 30–46 m away
//
// Placement notes: bed poses are built on the characters.js 'lie' animation, so the actor is placed on the bed
// anchor at y = BED_Y with the anchor's yaw (head toward the bed head). 'sit_up' / 'wave' / 'read' / 'pad' bring
// their own pillows; the blanket hides the legs, which are then not drawn at all.
// A variant swap (spawnCast('dani', 'n5')) makes a NEW actor with the same id: re-issue follow() / startChase().

import { THREE, G, events } from './core.js';
import { makeCharacter } from './characters.js';
import { dressPerson } from './people.js';
import * as audio from './audio.js';
import { BEDS } from './leveldata.js';

const PI = Math.PI;
export const BED_Y = 0.6;

/* ------------------------------------------------------------------ specs */

const MUSTARD = 0xd2a01c, TUNIC = 0x9cc0dc, NAVY = 0x1c2842, NAVY_DARK = 0x18213a;
const COAT = 0x6d6353, CAP = 0x5d5f5c, GREY_HAIR = 0xa3a39c;

/**
 * Character specs (characters.js makeCharacter) for the whole cast. `meta` is ours:
 *   base (actor id), speaker, keys, limp, hum, walkSpeed, extras (attachments to build), bed, pose.
 */
export const CAST = {
  // Small, quick, upright. Light-blue tunic, navy trousers, the mustard cardigan; high bun with a pen through it.
  dani: {
    role: 'doctor', female: true, height: 1.60, build: 0.94, top: MUSTARD, scrubs: TUNIC, pants: NAVY, shoes: 0xc9cac0,
    hair: 'bun', hairColor: 0x2c1f18, mask: true, badge: true,
    meta: { base: 'dani', speaker: 'DANI', keys: 'dani', walkSpeed: 1.6, extras: ['pen', 'tunic'] },
  },
  // Night 5: plain dark navy scrubs, no cardigan, hair down, arms still. Briefly unrecognisable.
  dani_n5: {
    role: 'nurse', female: true, height: 1.60, build: 0.94, scrubs: NAVY_DARK, shoes: 0xc9cac0,
    hair: 'long', hairColor: 0x2c1f18, mask: true, badge: true,
    meta: { base: 'dani', speaker: 'DANI', keys: 'dani', walkSpeed: 1.15, armsStill: true, extras: [] },
  },
  // Ending: cardigan back on, hair up, pen in.
  dani_end: {
    role: 'doctor', female: true, height: 1.60, build: 0.94, top: MUSTARD, scrubs: TUNIC, pants: NAVY, shoes: 0xc9cac0,
    hair: 'bun', hairColor: 0x2c1f18, mask: true, badge: true,
    meta: { base: 'dani', speaker: 'DANI', keys: 'dani', walkSpeed: 1.6, extras: ['pen', 'tunic'] },
  },
  // Very tall, stooped, long arms. Knee-length grey-brown porter's coat, grey flat cap, mask under the chin, round glasses.
  gideon: {
    role: 'doctor', height: 1.95, build: 0.9, posture: 'hunched', armScale: 1.1, top: COAT, scrubs: 0x4a4740, pants: 0x34353a,
    shoes: 0x111113, hair: 'short', hairColor: GREY_HAIR, skin: 0xb9967f, mask: false, badge: false,
    meta: { base: 'gideon', speaker: 'GIDEON', keys: 'gideon', limp: true, walkSpeed: 1.1, extras: ['cap', 'glasses', 'chinmask'] },
  },
  // In Room 9: mask up, white plastic apron, pale blue gloves.
  gideon_r9: {
    role: 'doctor', height: 1.95, build: 0.9, posture: 'hunched', armScale: 1.1, top: COAT, scrubs: 0x4a4740, pants: 0x34353a,
    shoes: 0x111113, hair: 'short', hairColor: GREY_HAIR, skin: 0xb9967f, mask: true, maskColor: 0xb4cfd6, badge: false,
    apron: true, apronColor: 0xe6e9e4, gloves: true, gloveColor: 0x9fcbe6,
    meta: { base: 'gideon', speaker: 'GIDEON', keys: 'gideon', limp: true, walkSpeed: 1.1, extras: ['cap', 'glasses', 'gloveglow'] },
  },
  // js/scares.js only: the figure of the random jumpscares. Same man, mask up, pale gloves — but its own actor id
  // ('gideon_scare'), so it never replaces or moves the story's Gideon. No keys, no limp: it makes no sound of its own.
  gideon_scare: {
    role: 'doctor', height: 1.95, build: 0.9, posture: 'hunched', armScale: 1.1, top: COAT, scrubs: 0x4a4740, pants: 0x34353a,
    shoes: 0x111113, hair: 'short', hairColor: GREY_HAIR, skin: 0xb9967f, mask: true, maskColor: 0x8b9c9f, badge: false,
    gloves: true, gloveColor: 0x9fcbe6,
    meta: { base: 'gideon_scare', speaker: 'GIDEON', walkSpeed: 1.1, extras: ['cap', 'sockets', 'glasses'] },
  },
  // Bed 1. Bald, big ears, propped up, waves. Striped pyjama jacket.
  pym: {
    role: 'patient', height: 1.68, build: 0.9, hair: 'bald', scrubs: 0xb9c2c9,
    meta: { base: 'pym', speaker: 'PYM', walkSpeed: 0.6, extras: ['stripes', 'ears', 'bedding'], bed: 1, pose: 'sit_up' },
  },
  // Bed 2. Tiny; the only patient who stands and walks. Long white hair loose, pink nightdress, pink slippers.
  edie: {
    role: 'patient', female: true, height: 1.48, build: 0.84, hair: 'long', hairColor: 0xe9e7dc, scrubs: 0xd993a6, shoes: 0xd67f9a,
    meta: { base: 'edie', speaker: 'EDIE', walkSpeed: 0.55, softSteps: true, extras: ['nightdress', 'bedding'], bed: 2, pose: 'sleep' },
  },
  // Bed 4. Broad, still; one arm dead on the blanket, the other holds the pad at arm's length. Pale gown, dark skin.
  okoro: {
    role: 'patient', height: 1.80, build: 1.26, hair: 'short', hairColor: 0x7c7a74, skin: 0x4c3327, scrubs: 0xc3cdc6,
    meta: { base: 'okoro', speaker: 'OKORO', walkSpeed: 0.6, extras: ['pad', 'bedding'], bed: 4, pose: 'pad', slack: 'left' },
  },
  // Bed 6. Grey bob, glasses on a chain, newspaper held up like a shield. Oxygen tubing.
  aggie: {
    role: 'patient', female: true, height: 1.62, build: 0.96, hair: 'bald', scrubs: 0xb7bfd2,
    meta: { base: 'aggie', speaker: 'AGGIE', walkSpeed: 0.7, extras: ['bob', 'specs', 'cannula', 'paper', 'bedding'], bed: 6, pose: 'read' },
  },
  // Night 4: dressed to go home — the red outdoor coat and a handbag (she is wheeled past in the chair).
  aggie_coat: {
    role: 'doctor', female: true, height: 1.62, build: 0.96, hair: 'bald', top: 0xb01a1e, scrubs: 0xd9d3c2, pants: 0x2b2b31,
    shoes: 0x19191b, mask: false, badge: false, seatHeight: 0.5,
    meta: { base: 'aggie', speaker: 'AGGIE', walkSpeed: 0.7, extras: ['bob', 'specs', 'cannula', 'handbag'], bed: 6, pose: null },
  },
  // Bed 8. A young man's shape under a sheet to the chest; tube and tape hide the face; the chest rises to the ventilator.
  unknown: {
    role: 'patient', height: 1.82, build: 1.0, hair: 'short', hairColor: 0x221b16, mask: true, maskColor: 0xd9d5c6, scrubs: 0xc3cdc6,
    meta: { base: 'unknown', speaker: 'UNKNOWN', walkSpeed: 0.6, extras: ['tube', 'bedding'], bed: 8, pose: 'vent', sheet: true, asleep: true },
  },
  // Seen only from Bed 9, at 46 m: average height, hands in pockets, dark coat, red rucksack.
  new_starter: {
    role: 'doctor', height: 1.72, build: 1.0, top: 0x17191e, scrubs: 0x2a2d33, pants: 0x1b1d23, shoes: 0x101012,
    hair: 'short', hairColor: 0x3a2c22, mask: false, badge: false,
    meta: { base: 'new_starter', speaker: 'NEW STARTER', walkSpeed: 1.3, handsInPockets: true, extras: ['rucksack'] },
  },
  // Duo only (js/remote.js): how your partner looks to you — the other new healthcare assistant. Pale-green HCA
  // tunic, dark trousers, white clogs, ID badge, no mask; a torch in the right hand (remote.js adds it). Never spawned
  // as an actor: remote.js builds it with makeCastCharacter('casey').
  casey: {
    role: 'orderly', height: 1.72, build: 0.98, scrubs: 0x9fcdab, pants: 0x2c3438, shoes: 0xd6d8d0,
    hair: 'short', hairColor: 0x2b211a, mask: false, badge: true, sleeves: 'short',
    meta: { base: 'casey', speaker: 'CASEY', walkSpeed: 1.3, extras: [] },
  },
  // Co-op for 3-4 (CONTRACT5): the same HCA in the tunic of ward slots 1-3 (amber, sky, rose), so friends can tell
  // each other apart. Plain copies of casey with another scrubs colour (same material class: no new shader). The
  // tunics are a step deeper than the slot UI colours: the pale ones read as bare skin / a white shirt in a torch beam.
  casey_1: {
    role: 'orderly', height: 1.72, build: 0.98, scrubs: 0xd9963a, pants: 0x2c3438, shoes: 0xd6d8d0,
    hair: 'short', hairColor: 0x2b211a, mask: false, badge: true, sleeves: 'short',
    meta: { base: 'casey', speaker: 'CASEY', walkSpeed: 1.3, extras: [] },
  },
  casey_2: {
    role: 'orderly', height: 1.72, build: 0.98, scrubs: 0x6a9cd8, pants: 0x2c3438, shoes: 0xd6d8d0,
    hair: 'short', hairColor: 0x2b211a, mask: false, badge: true, sleeves: 'short',
    meta: { base: 'casey', speaker: 'CASEY', walkSpeed: 1.3, extras: [] },
  },
  casey_3: {
    role: 'orderly', height: 1.72, build: 0.98, scrubs: 0xd273a5, pants: 0x2c3438, shoes: 0xd6d8d0,
    hair: 'short', hairColor: 0x2b211a, mask: false, badge: true, sleeves: 'short',
    meta: { base: 'casey', speaker: 'CASEY', walkSpeed: 1.3, extras: [] },
  },
  // The makers' own two (js/avatars.js): bodies a player can choose. To the story they are Casey. Never spawned as actors.
  tendha: {
    role: 'doctor', height: 1.84, build: 0.94, top: 0x2e3843, scrubs: 0xdee0e2, pants: 0x252c35, shoes: 0x1a1d23,
    hair: 'short', hairColor: 0x26262a, skin: 0xc9c4c6, mask: false, badge: false,
    meta: { base: 'tendha', speaker: 'CASEY', walkSpeed: 1.3, extras: [], face: 'tendha' },
  },
  lala: {
    role: 'doctor', height: 1.73, build: 1.05, headScale: 1.08, top: 0x53556f, scrubs: 0x53556f, pants: 0x8d848d, shoes: 0x77211c,
    hair: 'short', hairColor: 0xbb7c7a, skin: 0xe2b795, mask: false, badge: false,
    meta: { base: 'lala', speaker: 'CASEY', walkSpeed: 1.3, extras: [], face: 'lala' },
  },
  angelina: {
    role: 'doctor', height: 1.70, build: 0.90, headScale: 1.06, top: 0x24262a, scrubs: 0x24262a, pants: 0x262629, shoes: 0x1e1f22,
    hair: 'bun', hairColor: 0x43403f, skin: 0xd08b6e, mask: false, badge: false,
    meta: { base: 'angelina', speaker: 'CASEY', walkSpeed: 1.3, extras: [], face: 'angelina' },
  },
};

const C_PATIENT = '#a9c9ea', C_SYSTEM = '#86d6dc';
/** Subtitle speakers (design spec G): Casey white italic, Dani warm yellow, Gideon grey-green, patients pale blue, systems cyan mono. */
export const SPEAKERS = {
  CASEY: { name: 'Casey', color: '#f2f5ef', italic: true },
  DANI: { name: 'Dani', color: '#ecd27c' },
  GIDEON: { name: 'Gideon', color: '#9dbb9f' },
  PYM: { name: 'Mr. Pym', color: C_PATIENT },
  EDIE: { name: 'Edie', color: C_PATIENT },
  OKORO: { name: 'Mr. Okoro', color: C_PATIENT },
  AGGIE: { name: 'Aggie', color: C_PATIENT },
  UNKNOWN: { name: 'Bed 8', color: C_PATIENT },
  'NEW STARTER': { name: 'New starter', color: '#d9dccf' },
  PA: { name: 'P.A.', color: C_SYSTEM, system: true },
  PHONE: { name: 'Phone', color: C_SYSTEM, system: true },
  TERMINAL: { name: 'Terminal', color: C_SYSTEM, system: true },
  SECURITY: { name: 'Security', color: C_SYSTEM, system: true },
  SWITCHBOARD: { name: 'Switchboard', color: C_SYSTEM, system: true },
  MARGARET: { name: 'Margaret', color: C_SYSTEM, system: true },
};

/** Voice timbres (design spec I: Dani 300 Hz triangle at 14/s, Gideon 105 Hz at 7/s, patients thin and breathy, Casey very quiet). */
export const VOICES = {
  casey: { freq: 165, rate: 10, wave: 'triangle', formant: 1.05, volume: 0.6 },
  dani: { freq: 300, rate: 14, wave: 'triangle', breath: 0.1, formant: 1.18, volume: 0.65 },
  gideon: { freq: 105, rate: 7, breath: 0.16, formant: 0.93 },
  pym: { freq: 132, rate: 8.2, breath: 0.5, thin: true, formant: 1.06, volume: 0.8 },
  edie: { freq: 250, rate: 7.8, breath: 0.6, thin: true, formant: 1.2, volume: 0.75 },
  okoro: { freq: 112, rate: 6, breath: 0.7, thin: true, formant: 0.98, volume: 0.6 },
  aggie: { freq: 212, rate: 9, breath: 0.6, thin: true, formant: 1.14, volume: 0.8 },
  'new starter': { freq: 232, rate: 11, wave: 'triangle', formant: 1.12, volume: 0.6 },
  new_starter: { freq: 232, rate: 11, wave: 'triangle', formant: 1.12, volume: 0.6 },
};

let registered = false;
function registerOnce() {
  if (registered) return;
  registered = true;
  try { for (const id in VOICES) audio.registerVoice && audio.registerVoice(id, VOICES[id]); } catch (err) { /* no audio: fine */ }
  try {
    const hud = G.hud;
    if (hud && hud.setSpeakers) hud.setSpeakers(SPEAKERS);
    else if (hud && hud.registerSpeaker) for (const id in SPEAKERS) hud.registerSpeaker(id, SPEAKERS[id]);
  } catch (err) { /* no hud: fine */ }
}

/* -------------------------------------------------------------- materials */

const mats = new Map();
/** Shared colour material of the same class the character itself uses (Lambert on low, Standard otherwise). */
function colorMat(ch, hex, { rough = 0.85, metal = 0, emissive = 0, emissiveIntensity = 1, vertexColors = false, side = THREE.FrontSide } = {}) {
  const lam = !!(ch && ch._skin && ch._skin.isMeshLambertMaterial);
  const key = [hex, rough, metal, emissive, emissiveIntensity, vertexColors, side, lam].join('|');
  let m = mats.get(key);
  if (!m) {
    const o = { color: hex, vertexColors, side };
    m = lam && metal < 0.5 ? new THREE.MeshLambertMaterial(o) : new THREE.MeshStandardMaterial({ ...o, roughness: rough, metalness: metal });
    if (emissive) { m.emissive = new THREE.Color(emissive); m.emissiveIntensity = emissiveIntensity; }
    m.name = 'cast_' + hex.toString(16);
    mats.set(key, m);
  }
  return m;
}
function texturedMat(ch, key, draw, repeatX = 1, repeatY = 1, size = 64, opts = {}) {
  const lam = !!(ch && ch._skin && ch._skin.isMeshLambertMaterial);
  const k = 'tex|' + key + '|' + lam;
  let m = mats.get(k);
  if (m) return m;
  let map = null;
  if (typeof document !== 'undefined') {
    const cv = document.createElement('canvas');
    cv.width = opts.w || size; cv.height = opts.h || size;
    draw(cv.getContext('2d'), cv.width, cv.height);
    map = new THREE.CanvasTexture(cv);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(repeatX, repeatY);
    map.anisotropy = 2;
  }
  const o = { color: map ? 0xffffff : (opts.fallback ?? 0xb9c2c9), map, side: opts.side ?? THREE.FrontSide };
  m = lam ? new THREE.MeshLambertMaterial(o) : new THREE.MeshStandardMaterial({ ...o, roughness: opts.rough ?? 0.9, metalness: 0 });
  m.name = 'cast_' + key;
  mats.set(k, m);
  return m;
}
let glintMat = null, socketMat = null;
function glintMaterial() {
  if (!glintMat) {
    // unlit and fog-free: two pale discs are the first thing seen of him in the dark
    glintMat = new THREE.MeshBasicMaterial({ color: 0xdfe6d2, fog: false });
    glintMat.name = 'cast_glint';
    glintMat.userData.base = new THREE.Color(0xdfe6d2);
  }
  return glintMat;
}

/* --------------------------------------------------------------- geometry */

const xf = new THREE.Matrix4(), _e = new THREE.Euler(), _qq = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
function moved(g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  xf.compose(_p.set(x, y, z), _qq.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
  g.applyMatrix4(xf);
  return g;
}
const box = (w, h, d, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => moved(new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz);
const cyl = (r0, r1, len, seg, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => moved(new THREE.CylinderGeometry(r0, r1, len, seg, 1), x, y, z, rx, ry, rz);
const ball = (rx, ry, rz, x = 0, y = 0, z = 0, ex = 0, ey = 0, ez = 0, ws = 8, hs = 6) => moved(new THREE.SphereGeometry(1, ws, hs), x, y, z, ex, ey, ez, rx, ry, rz);

/** Merge indexed/non-indexed geometries (position, normal, uv, optional color) into one. */
function merge(list, colors = null) {
  let nv = 0, ni = 0;
  for (const g of list) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
  const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3), uv = new Float32Array(nv * 2);
  const col = colors ? new Float32Array(nv * 3) : null;
  const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let vo = 0, io = 0;
  list.forEach((g, n) => {
    const p = g.attributes.position, nn = g.attributes.normal, u = g.attributes.uv;
    pos.set(p.array, vo * 3);
    if (nn) nrm.set(nn.array, vo * 3);
    if (u) uv.set(u.array, vo * 2);
    if (col) { const c = colors[n]; for (let i = 0; i < p.count; i++) { col[(vo + i) * 3] = c.r; col[(vo + i) * 3 + 1] = c.g; col[(vo + i) * 3 + 2] = c.b; } }
    if (g.index) for (let i = 0; i < g.index.count; i++) idx[io++] = g.index.array[i] + vo;
    else for (let i = 0; i < p.count; i++) idx[io++] = vo + i;
    vo += p.count;
  });
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (col) out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

/**
 * Loft through elliptical rings stacked along Y: ring = [y, rx, rFront, rBack = rFront, cx = 0, cz = 0].
 * Front is −Z. a0..a1 = arc as a fraction of the circle measured from the front (0 = front, 0.25 = +X, 0.5 = back).
 */
function loft(rings, seg = 12, { capTop = false, capBot = false, a0 = 0, a1 = 1 } = {}) {
  const full = a1 - a0 >= 0.999;
  const cols = seg + 1;
  const pos = [], uv = [], idx = [];
  rings.forEach((r, j) => {
    for (let i = 0; i <= seg; i++) {
      const t = a0 + (a1 - a0) * (i / seg), th = t * PI * 2;
      const s = Math.sin(th), c = Math.cos(th);
      pos.push((r[4] || 0) + r[1] * s, r[0], (r[5] || 0) - (c >= 0 ? r[2] : (r[3] ?? r[2])) * c);
      uv.push(i / seg, j / (rings.length - 1));
    }
  });
  for (let j = 0; j < rings.length - 1; j++) {
    for (let i = 0; i < seg; i++) {
      const a = j * cols + i, b = a + 1, c = a + cols, d = c + 1;
      idx.push(a, c, b, b, c, d);          // faces outward
    }
  }
  const cap = (j, up) => {
    const r = rings[j], base = pos.length / 3;
    pos.push(r[4] || 0, r[0], r[5] || 0); uv.push(0.5, up ? 1 : 0);
    for (let i = 0; i < seg; i++) { const a = j * cols + i, b = a + 1; if (up) idx.push(base, a, b); else idx.push(base, b, a); }
  };
  if (capTop && full) cap(rings.length - 1, true);
  if (capBot && full) cap(0, false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const geos = new Map();
function geo(key, build) {
  let g = geos.get(key);
  if (!g) { g = build(); g.computeBoundingSphere(); g.computeBoundingBox(); geos.set(key, g); }
  return g;
}

/** A mesh on the head bone in "head units" (1 = head height, origin at the head pivot, like characters.js builds hair). */
function onHead(ch, geometry, material, name) {
  const mesh = new THREE.Mesh(geometry, material);
  const hs = ch._headScale || [ch.m.headH, ch.m.headH];
  mesh.scale.set(hs[0], hs[1], hs[1]);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.matrixAutoUpdate = false; mesh.updateMatrix();
  ch.bones.head.add(mesh);
  return mesh;
}
/** A mesh on a body bone in body units (scaled like the torso meshes). */
function onBone(ch, bone, geometry, material, name, wide = true) {
  const mesh = new THREE.Mesh(geometry, material);
  const m = ch.m;
  if (wide) mesh.scale.set(m.k * m.w, m.k, m.k * m.dz); else mesh.scale.setScalar(m.k);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.matrixAutoUpdate = false; mesh.updateMatrix();
  ch.bones[bone].add(mesh);
  return mesh;
}

/* ------------------------------------------------------------ attachments */

const HY = (v) => v - 0.22;      // characters.js head rows are measured from the chin; the pivot is 0.22 above it

const EXTRAS = {
  /** Gideon's flat cap: a wide low crown pulled forward over a short stiff brim that shadows the face. */
  cap(ch, items) {
    const g = geo('cap', () => {
      const crown = loft([
        [0.49, 0.352, 0.44, 0.475, 0, 0.0], [0.535, 0.405, 0.53, 0.51, 0, -0.01], [0.63, 0.425, 0.585, 0.51, 0, -0.03],
        [0.745, 0.385, 0.55, 0.46, 0, -0.045], [0.83, 0.27, 0.40, 0.33, 0, -0.05], [0.865, 0.10, 0.16, 0.13, 0, -0.05],
      ], 14, { capTop: true });
      // the crown slopes down to the front, where it is stitched to the brim
      const p = crown.attributes.position;
      for (let i = 0; i < p.count; i++) { const z = p.getZ(i); p.setY(i, p.getY(i) + 0.20 * Math.min(0.12, z) - (z < -0.25 ? (-z - 0.25) * 0.12 : 0)); }
      crown.computeVertexNormals();
      const brim = moved(new THREE.CylinderGeometry(0.335, 0.335, 0.03, 14, 1, false, PI / 2, PI), 0, 0.405, -0.36, -0.20, 0, 0, 1, 1, 0.92);
      const button = ball(0.045, 0.02, 0.045, 0, 0.86, -0.06);
      return merge([crown, brim, button]);
    });
    items.cap = onHead(ch, g, colorMat(ch, CAP, { rough: 0.95 }), 'cap');
  },

  /** Round wire glasses; the lenses are two pale unlit discs. */
  glasses(ch, items) {
    const EX = 0.148, EY = HY(0.498) + 0.004, EZ = -0.468, R = 0.094;
    const frame = geo('glasses', () => {
      const parts = [];
      for (const s of [-1, 1]) {
        parts.push(moved(new THREE.TorusGeometry(R + 0.006, 0.012, 4, 14), s * EX, EY, EZ));
        parts.push(box(0.014, 0.018, 0.47, s * 0.292, EY + 0.012, EZ + 0.235, 0, s * 0.13, 0));      // temple arms back to the ears
        parts.push(box(0.05, 0.016, 0.016, s * (EX + R + 0.03), EY + 0.012, EZ + 0.004));
      }
      parts.push(box(2 * (EX - R) + 0.01, 0.014, 0.014, 0, EY + 0.02, EZ));
      return merge(parts);
    });
    items.glasses = onHead(ch, frame, colorMat(ch, 0x2a2a28, { rough: 0.5, metal: 0.6 }), 'glasses');
    const lens = geo('glints', () => merge([-1, 1].map((s) => moved(new THREE.CircleGeometry(R, 12), s * EX, EY, EZ - 0.004, 0, PI, 0))));
    items.glints = onHead(ch, lens, glintMaterial(), 'glints');
    items.glints.castShadow = false;
  },

  /** scares.js figure: deep shadow round the eyes (soft dark ovals on the face behind the lenses), so up close the
   *  face reads as sunken sockets with the glints in them, not a pale blank. Transparent: actors' far light skips it. */
  sockets(ch, items) {
    const EX = 0.148, EY = HY(0.498) + 0.004, EZ = -0.448;
    const g = geo('sockets', () => merge([-1, 1].map((s) => moved(new THREE.PlaneGeometry(0.30, 0.23), s * EX, EY + 0.008, EZ, 0, PI, s * 0.12))));
    if (!socketMat) {
      let tex = null;
      try {
        const c = document.createElement('canvas'); c.width = c.height = 64;
        const x = c.getContext('2d'); const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
        gr.addColorStop(0, 'rgba(255,255,255,0.97)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
        tex = new THREE.CanvasTexture(c);
      } catch (e) { /* no canvas: a flat oval is still better than nothing */ }
      socketMat = new THREE.MeshBasicMaterial({ color: 0x050403, alphaMap: tex, transparent: true, opacity: tex ? 1 : 0.7, depthWrite: false });
      socketMat.name = 'cast_sockets';
    }
    items.sockets = onHead(ch, g, socketMat, 'sockets');
    items.sockets.castShadow = false;
    items.sockets.renderOrder = 1;
  },

  /** Aggie's reading glasses on a chain (no glint). */
  specs(ch, items) {
    const EX = 0.145, EY = HY(0.498), EZ = -0.462;
    const g = geo('specs', () => {
      const parts = [];
      for (const s of [-1, 1]) {
        parts.push(box(0.18, 0.013, 0.013, s * EX, EY + 0.055, EZ), box(0.18, 0.013, 0.013, s * EX, EY - 0.055, EZ));
        parts.push(box(0.013, 0.11, 0.013, s * (EX - 0.09), EY, EZ), box(0.013, 0.11, 0.013, s * (EX + 0.09), EY, EZ));
        parts.push(box(0.014, 0.018, 0.46, s * 0.29, EY + 0.02, EZ + 0.23, 0, s * 0.13, 0));
        // the chain: from each temple tip down behind the jaw to the collar
        parts.push(box(0.01, 0.42, 0.01, s * 0.33, EY - 0.19, 0.02, 0.18, 0, s * 0.10));
      }
      parts.push(box(0.12, 0.014, 0.014, 0, EY + 0.02, EZ));
      return merge(parts);
    });
    items.specs = onHead(ch, g, colorMat(ch, 0x8a7a4a, { rough: 0.45, metal: 0.7 }), 'specs');
  },

  /** The mask pulled down under the chin (ward look). */
  chinmask(ch, items) {
    const g = geo('chinmask', () => merge([
      ball(0.17, 0.055, 0.13, 0, -0.275, -0.15, 0.45),
      box(0.012, 0.36, 0.012, -0.30, -0.08, -0.04, -0.5, 0, 0.10), box(0.012, 0.36, 0.012, 0.30, -0.08, -0.04, -0.5, 0, -0.10),
    ]));
    items.chinmask = onHead(ch, g, colorMat(ch, 0x7fa3ab, { rough: 0.9 }), 'chinmask');
  },

  /** His pale blue gloves read in the dark of Room 9: slightly emissive. (Also tucks the coat in under the apron.) */
  gloveglow(ch) {
    const m = ch._handMat;
    if (m && m.emissive) { m.emissive.setHex(0x9fcbe6); m.emissiveIntensity = 0.16; }
    const coat = ch._chest && ch._chest.material;
    if (ch._front) for (const mesh of ch._front.children) if (mesh.isMesh && mesh.material === coat) { mesh.scale.z *= 0.86; mesh.scale.x *= 0.97; mesh.updateMatrix(); }
  },

  /** The pen through Dani's bun. */
  pen(ch, items) {
    const g = geo('pen', () => merge([
      cyl(0.017, 0.017, 0.60, 6, 0.0, HY(0.80), 0.46, 0, 0, 1.12),
      cyl(0.022, 0.022, 0.16, 6, 0.236, HY(0.80) + 0.114, 0.46, 0, 0, 1.12),
    ]));
    items.pen = onHead(ch, g, colorMat(ch, 0x2a55c4, { rough: 0.4 }), 'pen');
  },

  /** The light-blue tunic showing down the open front of the cardigan. */
  tunic(ch, items) {
    const f = ch.spec.female;
    const chest = geo('tunicChest' + f, () => loft([
      [-0.035, 0.094, 0.073, 0.07], [0.02, 0.099, 0.0855, 0.07], [0.06, 0.102, 0.080, 0.07], [0.088, 0.103, 0.066, 0.07],
    ], 4, { a0: -0.042, a1: 0.042 }));
    const belly = geo('tunicBelly' + f, () => loft([
      [-0.085, 0.113, 0.0745, 0.08], [-0.04, 0.104, 0.0705, 0.07], [0.02, 0.090, 0.0665, 0.06], [0.075, 0.093, 0.0725, 0.06], [0.125, 0.093, 0.0745, 0.06],
    ], 4, { a0: -0.05, a1: 0.05 }));
    const mat = colorMat(ch, TUNIC, { rough: 0.9 });
    items.tunic = [onBone(ch, 'chest', chest, mat, 'tunic'), onBone(ch, 'spine', belly, mat, 'tunic')];
    for (const m of items.tunic) m.castShadow = false;
  },

  /** Mr. Pym's striped pyjama jacket: the top cloth is re-skinned with stripes. */
  stripes(ch) {
    const top = ch._chest && ch._chest.material;
    if (!top) return;
    const striped = texturedMat(ch, 'pyjama', (g, w, h) => {
      g.fillStyle = '#c9ccc4'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#51688c'; g.fillRect(0, 0, w * 0.28, h);
      g.fillStyle = '#8795ad'; g.fillRect(w * 0.5, 0, w * 0.07, h);
    }, 11, 1, 32, { fallback: 0x9aa6b8 });
    for (const mesh of ch.meshes) if (mesh.material === top) mesh.material = striped;
  },

  /** Big ears. */
  ears(ch, items) {
    const g = geo('ears', () => merge([-1, 1].map((s) => ball(0.035, 0.125, 0.085, s * 0.372, HY(0.47), 0.075, 0, s * 0.62, s * -0.12))));
    items.ears = onHead(ch, g, ch._skin, 'ears');
  },

  /** Aggie's grey bob: a cap of hair with a fringe, cut level with the jaw. */
  bob(ch, items) {
    const g = geo('bob', () => merge([
      loft([[HY(0.66), 0.352, 0.432, 0.482, 0, 0.0], [HY(0.78), 0.345, 0.43, 0.475, 0, 0.0], [HY(0.90), 0.285, 0.345, 0.385, 0, 0.02],
        [HY(0.985), 0.16, 0.19, 0.22, 0, 0.03], [HY(1.03), 0.02, 0.02, 0.02, 0, 0.03]], 14, {}),
      loft([[HY(0.20), 0.395, 0.30, 0.50, 0, 0.03], [HY(0.30), 0.405, 0.33, 0.515, 0, 0.02], [HY(0.50), 0.385, 0.40, 0.50, 0, 0.0], [HY(0.66), 0.352, 0.432, 0.482, 0, 0.0]],
        12, { a0: 0.115, a1: 0.885 }),
      loft([[HY(0.615), 0.34, 0.425, 0.44, 0, 0.0], [HY(0.66), 0.352, 0.438, 0.45, 0, 0.0]], 6, { a0: -0.115, a1: 0.115 }),      // fringe
    ]));
    items.bob = onHead(ch, g, colorMat(ch, 0x6c6f73, { rough: 0.6, side: THREE.DoubleSide }), 'bob');
  },

  /** Nasal oxygen tubing: across the lip, over the ears, down to the chest. */
  cannula(ch, items) {
    const g = geo('cannula', () => merge([
      box(0.40, 0.014, 0.014, 0, HY(0.33), -0.445),
      box(0.014, 0.014, 0.46, -0.27, HY(0.36), -0.215, 0.12, -0.33, 0), box(0.014, 0.014, 0.46, 0.27, HY(0.36), -0.215, 0.12, 0.33, 0),
      box(0.012, 0.5, 0.012, -0.30, HY(0.20), 0.02, 0.1, 0, -0.5), box(0.012, 0.5, 0.012, 0.30, HY(0.20), 0.02, 0.1, 0, 0.5),
      box(0.012, 0.3, 0.012, 0, -0.42, -0.1, 0.4),
    ]));
    items.cannula = onHead(ch, g, colorMat(ch, 0xbfe0d2, { rough: 0.4 }), 'cannula');
    items.cannula.castShadow = false;
  },

  /** The ventilator tube taped over the mouth. */
  tube(ch, items) {
    const g = geo('tube', () => merge([
      box(0.30, 0.10, 0.03, 0, HY(0.23), -0.455, 0.1),                                   // tape
      cyl(0.045, 0.045, 0.2, 7, 0, HY(0.22), -0.55, PI / 2),                              // mouthpiece
      cyl(0.055, 0.055, 0.14, 7, 0.0, HY(0.22), -0.68, PI / 2),
      cyl(0.04, 0.04, 0.55, 7, 0.24, HY(0.2), -0.70, 0, 0, PI / 2 - 0.22),                // hose off to the machine
      cyl(0.04, 0.04, 0.5, 7, 0.70, HY(0.02), -0.60, 0.5, 0, PI / 2 - 0.65),
    ]));
    items.tube = onHead(ch, g, colorMat(ch, 0xc9d6da, { rough: 0.5 }), 'tube');
  },

  /** Edie's nightdress: the gown lengthened to mid-shin (panels that follow the legs, like the gown's own). */
  nightdress(ch, items) {
    if (!ch._front || !ch._back) return;
    const m = ch.m;
    const top = colorMat(ch, ch.spec.top, { rough: 0.9, side: THREE.DoubleSide });
    const mk = (key, a0, a1) => geo('nightdress' + key, () => loft([
      [-0.42, 0.150, 0.118, 0.118], [-0.33, 0.141, 0.108, 0.110], [-0.22, 0.127, 0.094, 0.098],
    ], 8, { a0, a1 }));
    const f = new THREE.Mesh(mk('F', -0.275, 0.275), top), b = new THREE.Mesh(mk('B', 0.225, 0.775), top);
    for (const mesh of [f, b]) { mesh.scale.set(m.k * m.w, m.k, m.k * m.dz); mesh.castShadow = true; mesh.matrixAutoUpdate = false; mesh.updateMatrix(); }
    ch._front.add(f); ch._back.add(b);
    items.nightdress = [f, b];
  },

  /** Mr. Okoro's writing pad (in his good hand). The story may swap in the props2 `pad` with real text. */
  pad(ch, items) {
    let cv = null;
    const page = (lines) => {                              // big shaky capitals, as large as the page allows (the same words as on the pad on his table)
      const g = cv.getContext('2d'), n = lines.length;
      g.fillStyle = '#cfcbb9'; g.fillRect(0, 0, 192, 256); g.fillStyle = '#4a565b'; g.fillRect(176, 0, 16, 256);
      g.fillStyle = 'rgba(70,90,120,0.22)'; for (let y = 46; y < 250; y += 15) g.fillRect(0, y, 174, 1);
      g.fillStyle = '#17181c'; g.textAlign = 'center'; g.textBaseline = 'middle';
      lines.forEach((l, i) => {
        let z = Math.min(64, 176 / n); const font = () => { g.font = '700 ' + z + 'px "Segoe Print", "Bradley Hand", "Comic Sans MS", cursive'; };
        font(); z *= Math.min(1, 158 / Math.max(1, g.measureText(l).width)); font();
        g.save(); g.translate(87, 140 + (i - (n - 1) / 2) * Math.min(70, 190 / n)); g.rotate(-0.05 + 0.035 * (i % 2)); g.fillText(l, 0, 0); g.restore();
      });
    };
    const m = texturedMat(ch, 'okoro_pad', (g) => { cv = g.canvas; page(['YES', 'NO']); }, 1, 1, 64, { w: 192, h: 256, fallback: 0xcfcbb9 });
    cv = cv || (m.map && m.map.image);
    const g = geo('pad', () => {
      const b = box(0.012, 0.25, 0.19, 0.01, -0.03, -0.07), clip = box(0.018, 0.022, 0.12, 0.01, -0.147, -0.07);
      // the writing goes on the side away from the palm, the right way up when the fingers point up; the rest is plain board
      const u = b.attributes.uv, p = b.attributes.position, nn = b.attributes.normal;
      for (let i = 0; i < u.count; i++) { if (nn.getX(i) < -0.5) u.setXY(i, (0.025 - p.getZ(i)) / 0.19 * 0.905, (0.095 - p.getY(i)) / 0.25); else u.setXY(i, 0.01, 0.99); }
      for (let i = 0, c = clip.attributes.uv; i < c.count; i++) c.setXY(i, 0.96, 0.5);
      return merge([b, clip]);
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.name = 'pad';
    ch.attach(mesh, 'handR');
    mesh.position.set(-0.037, -0.095, 0.045);              // flat on the palm, the fingers behind it, the thumb in front
    mesh.visible = false;
    items.pad = mesh;
    items.padWrite = (t) => { if (cv && m.map) { page([].concat(t).filter(Boolean).flatMap((l) => (String(l).length > 9 ? String(l).split(' ') : [String(l)]))); m.map.needsUpdate = true; } };
  },

  /** Aggie's newspaper, held up like a shield (parented to the chest so it stays between her and you). */
  paper(ch, items) {
    const mat = texturedMat(ch, 'newspaper', (g, w, h) => {
      g.fillStyle = '#918e80'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#2b2b28'; g.fillRect(w * 0.06, h * 0.05, w * 0.88, h * 0.09);
      g.fillStyle = '#3d3d38';
      for (let c = 0; c < 4; c++) for (let r = 0; r < 26; r++) { if ((r + c * 3) % 9 === 0) continue; g.fillRect(w * (0.06 + c * 0.225), h * (0.2 + r * 0.029), w * (0.19 - ((r * 7 + c) % 4) * 0.012), h * 0.011); }
      g.fillStyle = '#5a5951'; g.fillRect(w * 0.285, h * 0.2, w * 0.19, h * 0.2); g.fillRect(w * 0.735, h * 0.5, w * 0.19, h * 0.16);
      g.fillStyle = 'rgba(60,50,30,0.18)'; g.fillRect(w * 0.495, 0, w * 0.012, h);
    }, 1, 1, 128, { w: 256, h: 192, side: THREE.DoubleSide, fallback: 0x918e80 });
    const g = geo('paper', () => merge([
      moved(new THREE.PlaneGeometry(0.30, 0.42), -0.148, 0, 0.012, 0, 0.16, 0), moved(new THREE.PlaneGeometry(0.30, 0.42), 0.148, 0, 0.012, 0, -0.16, 0),
    ]));
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = 'paper';
    mesh.visible = false;
    ch.bones.chest.add(mesh);
    items.paper = mesh;
  },

  /** The new starter's red rucksack: canvas, seams, a zip, webbing straps that go over the shoulders in a curve. */
  rucksack(ch, items) {
    const strap = (x) => {                                                                  // webbing, bent over the shoulder in short lengths
      const P = [[0.02, -0.20, 0.080], [0.03, 0.10, 0.055], [0.0, 0.196, 0.030], [0.0, 0.222, -0.050], [0.0, 0.206, -0.142], [0.004, 0.132, -0.222], [0.012, 0.010, -0.252], [0.030, -0.110, -0.236], [0.056, -0.195, -0.150]], out = [];
      for (let i = 0; i < P.length - 1; i++) {
        const [ax, ay, az] = P[i], [bx, by, bz] = P[i + 1], dy = by - ay, dz = bz - az, L = Math.hypot(dy, dz);
        out.push(box(0.044, L + 0.012, 0.012, Math.sign(x) * (Math.abs(x) + (ax + bx) / 2), (ay + by) / 2, (az + bz) / 2, Math.atan2(dz, dy)));
      }
      return out;
    };
    const g = geo('rucksack', () => {
      const parts = [
        moved(loft([[-0.262, 0.125, 0.030, 0.075], [-0.245, 0.150, 0.045, 0.112], [-0.17, 0.163, 0.050, 0.140], [-0.05, 0.164, 0.052, 0.146], [0.06, 0.158, 0.050, 0.138], [0.14, 0.142, 0.048, 0.118], [0.19, 0.112, 0.040, 0.086], [0.215, 0.066, 0.026, 0.046]], 16, { capTop: true, capBot: true }), 0, 0, 0.06),
        moved(loft([[-0.215, 0.092, 0.02, 0.030], [-0.19, 0.112, 0.02, 0.055], [-0.10, 0.114, 0.02, 0.058], [-0.045, 0.106, 0.02, 0.046], [-0.025, 0.088, 0.02, 0.022]], 12, { capTop: true, capBot: true }), 0, 0, 0.180),
        ...strap(-0.105), ...strap(0.105),
        box(0.05, 0.012, 0.012, 0, 0.232, 0.055), box(0.012, 0.03, 0.012, -0.026, 0.220, 0.055), box(0.012, 0.03, 0.012, 0.026, 0.220, 0.055),      // the loop it hangs by
      ];
      // every part gets its own corner of the picture: 0 body, 1 pocket, 2 webbing
      parts.forEach((p, i) => { const uv = p.attributes.uv; for (let k = 0; k < uv.count; k++) { const u = uv.getX(k), v = uv.getY(k); if (i === 0) uv.setXY(k, 0.02 + u * 0.96, 0.52 + v * 0.46); else if (i === 1) uv.setXY(k, 0.02 + u * 0.56, 0.04 + v * 0.42); else uv.setXY(k, 0.66 + u * 0.12, 0.06 + v * 0.38); } });
      return merge(parts);
    });
    const mat = texturedMat(ch, 'rucksack', (c, w, h) => {
      let sd = 7; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
      c.fillStyle = '#8e1a1a'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#5a1012'; c.fillRect(w * 0.62, h * 0.5, w * 0.38, h * 0.5);                          // webbing
      for (let i = 0; i < 900; i++) { const v = rnd(); c.fillStyle = v < 0.5 ? 'rgba(30,2,4,0.13)' : 'rgba(255,150,130,0.07)'; c.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 3, 1); }
      for (let i = 0; i < 26; i++) { const x = rnd() * w * 0.96, y = rnd() * h * 0.46; const g2 = c.createRadialGradient(x, y, 1, x, y, 10 + rnd() * 18); g2.addColorStop(0, i % 3 ? 'rgba(30,4,6,0.22)' : 'rgba(205,90,80,0.12)'); g2.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g2; c.fillRect(0, 0, w, h * 0.5); }
      const shade = (x, y, ww, hh) => { const q = c.createLinearGradient(0, y, 0, y + hh); q.addColorStop(0, 'rgba(10,0,2,0.05)'); q.addColorStop(0.7, 'rgba(10,0,2,0.05)'); q.addColorStop(1, 'rgba(10,0,2,0.5)'); c.fillStyle = q; c.fillRect(x, y, ww, hh); };
      shade(0, 0, w, h * 0.5); shade(0, h * 0.5, w * 0.6, h * 0.5);
      const seam = (x0, y0, x1, y1) => { c.strokeStyle = 'rgba(25,2,4,0.6)'; c.lineWidth = 2; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); c.strokeStyle = 'rgba(230,160,140,0.35)'; c.lineWidth = 1; c.setLineDash([3, 2]); c.beginPath(); c.moveTo(x0 + 2, y0 + 2); c.lineTo(x1 + 2, y1 + 2); c.stroke(); c.setLineDash([]); };
      seam(0, h * 0.13, w, h * 0.13); seam(0, h * 0.42, w, h * 0.42); for (const x of [0.24, 0.74]) seam(w * x, 0, w * x, h * 0.48);
      c.fillStyle = '#17181a'; c.fillRect(0, h * 0.075, w, h * 0.018); c.fillRect(0, h * 0.60, w * 0.6, h * 0.018);          // zips
      c.fillStyle = '#8c8f90'; for (let x = 0; x < w; x += 3) { c.fillRect(x, h * 0.081, 1, 2); if (x < w * 0.6) c.fillRect(x, h * 0.606, 1, 2); }
      for (let x = w * 0.62; x < w; x += 3) { c.fillStyle = 'rgba(0,0,0,0.22)'; c.fillRect(x, h * 0.5, 1, h * 0.5); }
    }, 1, 1, 128, { w: 256, h: 256, rough: 0.88, fallback: 0x8e1a1a });
    if (!mat.userData.red) { mat.userData.red = true; mat.emissive = new THREE.Color(0x2a0405); mat.emissiveIntensity = 0.35; }      // still the one red thing at the end of a dark hall
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = 'rucksack';
    mesh.castShadow = true;
    ch.attach(mesh, 'back');
    items.rucksack = mesh;
  },

  /** Aggie's handbag, held by its handles (rests on her lap when she sits): soft leather, a brass clasp. */
  handbag(ch, items) {
    const g = geo('handbag', () => {
      // loft runs upwards; the bag is thin in x and long in z
      const bag = moved(loft([[-0.300, 0.040, 0.112], [-0.292, 0.054, 0.128], [-0.24, 0.060, 0.136], [-0.17, 0.052, 0.128], [-0.12, 0.034, 0.112], [-0.095, 0.017, 0.100], [-0.088, 0.010, 0.094]], 16, { capTop: true, capBot: true, n: 3.2 }), 0, 0, -0.03);
      const parts = [bag], tint = [0x4a2c1c], col = new THREE.Color();
      for (const x of [-0.012, 0.012]) for (let i = 0; i < 8; i++) {                       // two arched handles
        const a0 = PI * i / 8, a1 = PI * (i + 1) / 8, z0 = -0.03 - Math.cos(a0) * 0.062, z1 = -0.03 - Math.cos(a1) * 0.062, y0 = -0.098 + Math.sin(a0) * 0.092, y1 = -0.098 + Math.sin(a1) * 0.092;
        parts.push(box(0.009, Math.hypot(z1 - z0, y1 - y0) + 0.004, 0.009, x, (y0 + y1) / 2, (z0 + z1) / 2, Math.atan2(z1 - z0, y1 - y0))); tint.push(0x2c1a11);
      }
      parts.push(box(0.030, 0.010, 0.196, 0, -0.090, -0.03)); tint.push(0x9a7a3c);                                 // the frame
      parts.push(ball(0.012, 0.009, 0.009, 0, -0.080, -0.022, 0, 0, 0, 6, 5), ball(0.012, 0.009, 0.009, 0, -0.080, -0.038, 0, 0, 0, 6, 5)); tint.push(0xb08c48, 0xb08c48);
      parts.forEach((p, i) => {
        const P = p.attributes.position, c = new Float32Array(P.count * 3);
        for (let k = 0; k < P.count; k++) { col.setHex(tint[i]); const y = P.getY(k), z = P.getZ(k); if (!i) col.multiplyScalar(0.62 + 0.42 * Math.min(1, Math.max(0, (y + 0.30) / 0.13)) + 0.12 * Math.sin(z * 70 + y * 40)); col.toArray(c, k * 3); }
        p.setAttribute('color', new THREE.BufferAttribute(c, 3));
      });
      return mergeColored(parts);
    });
    const mesh = new THREE.Mesh(g, colorMat(ch, 0xffffff, { rough: 0.5, vertexColors: true }));
    mesh.name = 'handbag';
    ch.attach(mesh, 'handL');
    items.handbag = mesh;
  },

  /** Blanket / sheet and pillows for a patient in bed (one draw call, vertex-coloured). Hidden until inBed(). */
  bedding(ch, items, meta) {
    const H = ch.height, dz = ch.m.dz;
    const mat = colorMat(ch, 0xffffff, { rough: 0.95, vertexColors: true, side: THREE.DoubleSide });
    const sheet = !!meta.sheet;
    const mk = (variant) => {
      const mesh = new THREE.Mesh(geo(['bedding', variant, H.toFixed(2), dz.toFixed(2), sheet].join('|'), () => beddingGeometry(H, dz, variant, sheet)), mat);
      mesh.name = 'bedding:' + variant;
      mesh.visible = false;
      mesh.castShadow = false; mesh.receiveShadow = true;
      ch.group.add(mesh);
      return mesh;
    };
    items.bedding = { chest: mk('chest'), lap: mk('lap'), mound: mk('mound') };
  },
};

const COL_BLANKET = new THREE.Color(0x8fa9a6), COL_SHEET = new THREE.Color(0xd3d6cc), COL_PILLOW = new THREE.Color(0xd9dbd2);

/**
 * Bedding in the character's lying frame: body along Z (head +Z), back on y = 0, centred on the origin.
 * 'chest' = flat, covers to the chest; 'lap' = sitting up against two pillows, covers to the waist;
 * 'mound' = curled on one side.
 */
function beddingGeometry(H, dz, variant, sheet) {
  const W = 0.44, foot = -H / 2 - 0.12;
  const hip = -H / 2 + 0.53 * (H * 0.86 / 0.8667);            // roughly where the hips lie
  const top = variant === 'lap' ? hip + 0.06 : variant === 'mound' ? H * 0.25 : H * 0.245;
  const xs = [-1, -0.82, -0.6, -0.36, -0.14, 0.14, 0.36, 0.6, 0.82, 1];
  const prof = (u) => { const a = Math.abs(u); if (a < 0.2) return 1; const t = (a - 0.2) / 0.8; return 1 - 0.95 * t * t * (3 - 2 * t); };
  // [z, height]
  let rows;
  if (variant === 'mound') {
    rows = [[foot + 0.25, 0.0], [foot + 0.33, 0.20], [hip - 0.42, 0.30], [hip - 0.15, 0.40], [hip + 0.1, 0.43], [top - 0.12, 0.40], [top, 0.33], [top + 0.02, 0.30]];
  } else {
    const k = 0.9 + 0.1 * dz;
    rows = [[foot, 0.0], [foot + 0.03, 0.27 * k], [foot + 0.16, 0.33 * k], [foot + 0.34, 0.20 * k], [hip - 0.48, 0.21 * k], [hip - 0.2, 0.265 * k], [hip, 0.285 * k]];
    if (variant === 'chest') rows.push([hip + 0.22, 0.30 * k], [top - 0.1, 0.305 * k], [top, 0.30 * k], [top + 0.015, 0.275 * k]);
    else rows.push([top - 0.04, 0.27 * k], [top, 0.22 * k], [top + 0.02, 0.12 * k]);
  }
  const pos = [], col = [], idx = [], uv = [];
  const cols = xs.length;
  rows.forEach((r, j) => {
    const fold = !sheet && j >= rows.length - (variant === 'chest' ? 3 : 2);       // the sheet turned back over the blanket
    const c = sheet || fold ? COL_SHEET : COL_BLANKET;
    for (let i = 0; i < cols; i++) {
      const u = xs[i];
      const side = variant === 'mound' ? (1 - Math.abs(u) ** 1.6) : prof(u);
      pos.push(u * W, Math.max(0.012, r[1] * Math.max(0.04, side)) + (Math.abs(u) === 1 ? -0.012 : 0), r[0]);
      col.push(c.r, c.g, c.b); uv.push(i / (cols - 1), j / (rows.length - 1));
    }
  });
  for (let j = 0; j < rows.length - 1; j++) for (let i = 0; i < cols - 1; i++) { const a = j * cols + i, b = a + 1, c = a + cols, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  if (variant !== 'lap') return g;
  // two pillows stacked into a backrest behind the raised torso
  const pz = hip + 0.46;
  const parts = [g, ball(0.33, 0.085, 0.25, 0, 0.085, pz + 0.36, 0.05, 0, 0, 10, 6), ball(0.325, 0.095, 0.33, 0, 0.26, pz + 0.185, -0.80, 0, 0, 10, 6),
    ball(0.31, 0.08, 0.2, 0, 0.47, pz + 0.37, -1.05, 0, 0, 10, 6)];
  for (const p of parts) if (!p.attributes.color) {
    const n = p.attributes.position.count, c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { c[i * 3] = COL_PILLOW.r; c[i * 3 + 1] = COL_PILLOW.g; c[i * 3 + 2] = COL_PILLOW.b; }
    p.setAttribute('color', new THREE.BufferAttribute(c, 3));
  }
  return mergeColored(parts);
}
function mergeColored(list) {
  let nv = 0, ni = 0;
  for (const g of list) { nv += g.attributes.position.count; ni += g.index.count; }
  const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), col = new Float32Array(nv * 3);
  const idx = new Uint16Array(ni);
  let vo = 0, io = 0;
  for (const g of list) {
    pos.set(g.attributes.position.array, vo * 3); nrm.set(g.attributes.normal.array, vo * 3);
    uv.set(g.attributes.uv.array, vo * 2); col.set(g.attributes.color.array, vo * 3);
    for (let i = 0; i < g.index.count; i++) idx[io++] = g.index.array[i] + vo;
    vo += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

/* ----------------------------------------------------------------- covers */

/** Blanket, sheet and pillow in one picture: a cellular hospital blanket on the left, cotton on the right. */
function linenMat(ch) {
  return texturedMat(ch, 'linen', (g, w, h) => {
    const px = g.createImageData(w, h), d = px.data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, n = (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1, half = w / 2;
      let r, q, b;
      if (x < half) {                                      // holes in rows, every second row moved over by half
        const cy = y / 8, cx = x / 8 + (Math.floor(cy) & 1 ? 0.5 : 0), u = cx - Math.floor(cx) - 0.5, v = cy - Math.floor(cy) - 0.5;
        const hole = Math.exp(-(u * u + v * v) * 26), rib = 0.5 + 0.5 * Math.cos(v * Math.PI * 2), m = 1 - 0.34 * hole - 0.07 * rib + 0.05 * n;
        r = 112 * m; q = 138 * m; b = 150 * m;
      } else {
        const m = 1 + 0.03 * n + 0.012 * Math.sin(x * 2.1) + 0.012 * Math.sin(y * 2.3);
        r = 206 * m; q = 207 * m; b = 198 * m;
      }
      d[i] = r; d[i + 1] = q; d[i + 2] = b; d[i + 3] = 255;
    }
    g.putImageData(px, 0, 0);
  }, 1, 1, 256, { side: THREE.DoubleSide, fallback: 0x9fb4b2, rough: 0.95 });
}

events.on('warmup', ({ set } = {}) => {
  if (!set) return;
  const low = (G.render?.getQuality?.() || G.settings?.quality) === 'low', g = new THREE.PlaneGeometry(0.01, 0.01);
  const linen = linenMat(low ? { _skin: { isMeshLambertMaterial: true } } : null);
  // (as they will be drawn: actors.js gives everything a patient has a faint light of its own, through the same picture)
  for (const side of [THREE.DoubleSide, THREE.FrontSide]) {
    const m = linen.clone(); m.side = side; m.emissive.set(0x000000); m.emissiveMap = m.map;
    const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = true; set.add(mesh);
  }
  // the old painted covers (EXTRAS.bedding): they show for as long as a patient's own file is not in
  const v = g.clone(); v.setAttribute('color', new THREE.BufferAttribute(new Float32Array(12), 3));
  const covers = new THREE.Mesh(v, colorMat(low ? { _skin: { isMeshLambertMaterial: true } } : null, 0xffffff, { rough: 0.95, vertexColors: true, side: THREE.DoubleSide }));
  covers.receiveShadow = true; set.add(covers);
});

const NX = 27, NZ = 40, HALF = 0.455;
/**
 * The covers of one patient: a cloth of NX × NZ points laid over the body as it lies (its own skinned vertices), so that
 * knees, feet and hands show through and nothing pokes out. Changing pose moves the cloth over in half a second.
 */
function makeDrape(ch, sheet) {
  const H = ch.height, foot = -H / 2 - 0.13, cloth = NX * (NZ + 1), pillow = 3 * 2 * 11 * 9, N = cloth + pillow;
  const now = new Float32Array(N * 3), goal = new Float32Array(N * 3), uv = new Float32Array(N * 2), idx = [];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(now, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX - 1; i++) { const a = j * NX + i, b = a + 1, c = a + NX, e = c + 1; idx.push(a, c, b, b, c, e); }
  for (let p = 0; p < 3; p++) for (let f = 0; f < 2; f++) for (let j = 0; j < 8; j++) for (let i = 0; i < 10; i++) {
    const o = cloth + (p * 2 + f) * 99, a = o + j * 11 + i, b = a + 1, c = a + 11, e = c + 1;
    if (f) idx.push(a, c, b, b, c, e); else idx.push(a, b, c, b, e, c);
  }
  g.setIndex(idx);
  const mesh = new THREE.Mesh(g, linenMat(ch));
  mesh.name = 'covers'; mesh.castShadow = false; mesh.receiveShadow = true; mesh.visible = false; mesh.raycast = () => {};
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.3, 0), 1.5);
  ch.group.add(mesh);
  const cache = new Map(), v = new THREE.Vector3(), m4 = new THREE.Matrix4(), inv = new THREE.Matrix4();
  let moving = 0, first = true;

  function lay(pose, kind) {
    const P = BED_POSES[pose] || {}, out = new Float32Array(N * 3), h = new Float32Array(NX * NZ), b = ch.body, geo = b.mesh.geometry;
    const hip = ch.bones.hips.position.z;
    const top = kind === 'lap' ? hip + 0.235 * ch.m.k / 1.72 : kind === 'mound' ? H * 0.27 : H * 0.235;
    const names = b.data.bones, on = (S) => { const a = P['arm' + S]; return !!a; };
    const skip = names.map((n) => { const S = n.slice(-1); return /^(head|neck|eye)/.test(n) || (/^(shoulder|elbow|foreTw|hand|th[ABC]|in[ABC]|mi[ABC]|ri[ABC]|pi[ABC])/.test(n) && on(S)); });
    const si = geo.attributes.skinIndex, dz = (top - foot) / (NZ - 1), dx = 2 * HALF / (NX - 1);
    ch.group.updateMatrixWorld(true); inv.copy(ch.group.matrixWorld).invert();
    b.skeleton.update();
    for (let i = 0; i < b.data.body.n; i++) {
      if (skip[si.getX(i)]) continue;
      b.mesh.getVertexPosition(i, v);
      const jz = Math.round((v.z - foot) / dz), ix = Math.round((v.x + HALF) / dx);
      if (jz < 0 || jz >= NZ || ix < 1 || ix >= NX - 1) continue;
      const c = jz * NX + ix; if (v.y > h[c]) h[c] = v.y;
    }
    // cloth has thickness, does not go into holes, and hangs in a line between two high places
    let a = h.slice();
    const at = (A, j, i) => A[Math.max(0, Math.min(NZ - 1, j)) * NX + Math.max(0, Math.min(NX - 1, i))];
    for (let j = 0; j < NZ; j++) for (let i = 1; i < NX - 1; i++) { let t = 0; for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) t = Math.max(t, at(h, j + y, i + x) - 0.012 * (x * x + y * y)); a[j * NX + i] = t; }
    for (let r = 0; r < 26; r++) {
      const s = a.slice();
      for (let j = 0; j < NZ; j++) for (let i = 1; i < NX - 1; i++) {
        const e = (at(s, j - 1, i) + at(s, j + 1, i) + at(s, j, i - 1) + at(s, j, i + 1)) / 4;
        a[j * NX + i] = r < 22 ? Math.max(a[j * NX + i], e - 0.0035) : Math.max(h[j * NX + i], s[j * NX + i] * 0.5 + e * 0.5);
      }
    }
    const sd = ch.seed;
    for (let j = 0; j <= NZ; j++) for (let i = 0; i < NX; i++) {
      const c = (j * NX + i) * 3, J = Math.min(j, NZ - 1), u = i / (NX - 1) * 2 - 1, z = foot + J * dz, up = a[J * NX + i];
      const edge = Math.min(1, (1 - Math.abs(u)) * 5), lift = Math.min(1, up * 9);
      const fold = (Math.sin(u * 7 + z * 9 + sd + 1.5 * Math.sin(z * 5 + sd)) * 0.5 + Math.sin(u * 15 - z * 13 + sd * 2) * 0.3 + Math.sin(z * 31 + u * 5 + Math.sin(u * 9) * 2) * 0.2) * 0.0075;
      const cuff = top - z < 0.15 ? 0.006 : 0;
      out[c] = u * HALF; out[c + 1] = Math.max(0.032, up + 0.013 + (fold + 0.004) * edge * lift + cuff * edge); out[c + 2] = z + (J === NZ - 1 ? 0.012 * Math.sin(u * 11 + sd) * lift : 0);
      if (j === NZ) { out[c + 1] = Math.max(0.0, out[c + 1] - 0.045); out[c + 2] -= 0.012; }                      // the edge turned under
    }
    // pillows: behind the shoulders, behind the head, and one underneath the two; none when lying flat (the bed has its own)
    for (let p = 0; p < 3; p++) for (let f = 0; f < 2; f++) for (let j = 0; j < 9; j++) for (let i = 0; i < 11; i++) {
      const c = (cloth + (p * 2 + f) * 99 + j * 11 + i) * 3, x = i / 5 - 1, y = j / 4 - 1;
      if (kind !== 'lap') { out[c] = 0; out[c + 1] = -0.02; out[c + 2] = H * 0.42; continue; }
      const t = Math.pow(Math.max(0, (1 - x * x) * (1 - y * y)), 0.5), pin = 1 - 0.07 * (1 - x * x) * y * y, cr = 1 - 0.17 * x * x * y * y;     // (corners drawn in, a full middle)
      const th = p === 1 ? 0.115 : 0.125, dent = p < 2 && f === 0 ? 0.062 * Math.exp(-(x * x * 7 + y * y * 3)) : 0;
      v.set(x * 0.325 * cr * (1 - 0.06 * (1 - y * y)), y * 0.215 * pin * cr, (f ? 1 : -1) * th * t + dent * t + 0.009 * Math.sin(x * 8 + y * 5 + p * 2 + sd) * (0.35 + 0.65 * t)
        + 0.045 * x * x + 0.075 * Math.max(0, y) * Math.max(0, y) + 0.02 * x * y);                                   // sagging: the sides and the top edge fall back
      const bone = p === 0 ? ch.bones.chest : p === 1 ? ch.bones.head : ch.bones.chest;
      m4.multiplyMatrices(inv, bone.matrixWorld);
      const off = p === 0 ? [0, -0.01, 0.175] : p === 1 ? [0.012, -0.035, 0.195] : [0, -0.13, 0.36];
      v.x += off[0]; v.y += off[1]; v.z += off[2]; v.applyMatrix4(m4);
      out[c] = v.x; out[c + 1] = Math.max(0.004, v.y); out[c + 2] = v.z;
    }
    return { pos: out, h: a, top, dz, dx };
  }
  function paint(L) {
    // texture: 16 × 32 blanket cells of 11 mm, square on the cloth: folded over every five columns (on a column, or the
    // weave smears), and along the bed by the length of the cloth itself, so that slopes do not pull it into dashes; the
    // turned-back sheet at the top (or all of it) is cotton
    for (let i = 0; i < NX; i++) {
      let run = 0;
      for (let j = 0; j <= NZ; j++) {
        const n = j * NX + i, c = n * 2, J = Math.min(j, NZ - 1), s = sheet || L.top - (foot + J * L.dz) < 0.15;
        if (j) run += Math.min(0.09, Math.hypot(L.pos[n * 3 + 1] - L.pos[(n - NX) * 3 + 1], L.pos[n * 3 + 2] - L.pos[(n - NX) * 3 + 2]));
        uv[c] = s ? 0.55 + 0.4 * i / (NX - 1) : 0.01 + 0.48 * Math.abs((((i + 2) / 5) % 2) - 1); uv[c + 1] = run * 2.84;
      }
    }
    for (let i = cloth; i < N; i++) { const n = i - cloth; uv[i * 2] = 0.55 + 0.4 * (n % 11) / 10; uv[i * 2 + 1] = 0.1 + 0.8 * ((n / 11 | 0) % 9) / 8; }
    g.attributes.uv.needsUpdate = true;
  }
  let L = null;
  return {
    mesh,
    cover(pose, kind) {
      if (!pose || !kind) { mesh.visible = false; ch._cover = null; first = true; return; }
      ch._cover = null;
      let c = cache.get(pose);
      if (!c) { ch._settle(() => { c = lay(pose, kind); }); if (!c) return; cache.set(pose, c); }
      L = c; goal.set(c.pos); paint(c);
      ch._cover = (x, z) => {
        const j = Math.max(0, Math.min(NZ - 1, Math.round((z - foot) / L.dz))), i = Math.max(0, Math.min(NX - 1, Math.round((x + HALF) / L.dx)));
        return L.h[j * NX + i] + 0.013;
      };
      if (first) { now.set(goal); g.attributes.position.needsUpdate = true; g.computeVertexNormals(); moving = 0; first = false; } else moving = 1;
      mesh.visible = true;
    },
    step(k, breath) {
      mesh.scale.y = 1 + breath * 0.45;
      if (!moving || !mesh.visible) return;
      let far = 0;
      for (let i = 0; i < now.length; i++) { const d = goal[i] - now[i]; now[i] += d * k; if (d > far) far = d; else if (-d > far) far = -d; }
      if (far < 0.0015) { now.set(goal); moving = 0; }
      g.attributes.position.needsUpdate = true; g.computeVertexNormals();
    },
    dispose() { g.dispose(); mesh.removeFromParent(); },
  };
}

/* ------------------------------------------------------------------ poses */

const AX = new THREE.Vector3(1, 0, 0), AY = new THREE.Vector3(0, 1, 0), AZ = new THREE.Vector3(0, 0, 1);
const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), qt = new THREE.Quaternion();
const _hv = new THREE.Vector3(), _hf = new THREE.Vector3();

/** Arm target as a shoulder + elbow quaternion pair: flex (forward), abd (out), twist (about the arm), elbow. */
function armQuat(out, side, flex, abd, twist) {
  return out.setFromAxisAngle(AX, flex).multiply(qt.setFromAxisAngle(AZ, side * abd)).multiply(qt.setFromAxisAngle(AY, side * twist));
}

// arm: [flex, abd, twist, elbow] (right-hand numbers; mirrored for the left)
// or a place for the wrist: { at: [out, up, ahead] from the chest pivot in body units, f: where the fingers point, t: where the
// thumb points, p: where the elbow goes } (x mirrored for the left; `lap: true` = up from the mattress and down the bed from the hips, on the covers or, with `over`, wherever `at` says)
const REST_LAP = { lap: true, at: [0.105, 0.215, -0.035], f: [-0.72, -0.10, -0.62], t: [-0.62, 0.25, 0.72], p: [1, -0.7, 0.5], fingers: 'relax' };
const DEAD = { lap: true, at: [0.19, 0.185, -0.03], f: [-0.10, -0.12, -1], t: [-1, 0.0, 0.1], p: [1, -0.6, 0.4], fingers: 'relax' };
const EDGE = { at: [0.186, 0.045, -0.225], f: [-0.62, 0.55, -0.55], t: [-0.42, 0.55, 0.72], p: [0.75, -1, 0.35] };
const SHOW = { at: [0.085, -0.035, -0.300], f: [-0.10, 1, -0.05], t: [-1, -0.08, 0.05], p: [0.7, -1, 0.3], fingers: 'plate' };
const OVER = { lap: true, at: [0.165, 0.185, 0.045], f: [-0.10, -0.10, -1], t: [-1, 0.0, 0.1], p: [0.6, -0.5, 0.3], fingers: 'relax' };
/** Poses for a patient in bed. raise = how far the torso is propped up; arms null = wherever the animation has them (under the covers). */
export const BED_POSES = {
  sleep: { anim: 'lie', raise: 0, cover: 'chest', asleep: true },
  hand_out: { anim: 'lie', raise: 0, cover: 'chest', armR: [0.42, 0.14, 1.45, 1.32] },
  sit_up: { anim: 'lie', raise: 1, cover: 'lap', armR: REST_LAP, armL: REST_LAP },
  wave: { anim: 'lie', raise: 1, cover: 'lap', armR: 'wave', armL: REST_LAP },
  read: { anim: 'lie', raise: 1, cover: 'lap', armR: EDGE, armL: EDGE, fingers: 'pinch', item: 'paper' },
  pad: { anim: 'lie', raise: 1, cover: 'lap', armR: SHOW, armL: DEAD, item: 'pad' },
  vent: { anim: 'lie', raise: 0, cover: 'chest', vent: true, armR: OVER, armL: OVER },
  face_wall: { anim: 'lie_side', raise: 0, cover: 'mound', armR: [0.75, 0.0, 0.3, 2.0], armL: [0.65, -0.05, 0.4, 1.8] },
};

const _T = new THREE.Vector3(), _P = new THREE.Vector3(), _D = new THREE.Vector3(), _X = new THREE.Vector3(), _Y = new THREE.Vector3(), _Z = new THREE.Vector3();
const _A = new THREE.Vector3(), _B = new THREE.Vector3(), _mm = new THREE.Matrix4(), _mc = new THREE.Matrix4(), qs = new THREE.Quaternion(), qe = new THREE.Quaternion(), qh = new THREE.Quaternion();
const basis = (out, y, z) => { _X.crossVectors(y, z).normalize(); _Z.crossVectors(_X, y).normalize(); return out.setFromRotationMatrix(_mm.makeBasis(_X, y, _Z)); };
/** One arm to a place: shoulder, elbow and wrist follow from where the hand is and how it is turned. */
function armTo(ch, side, S, w) {
  const b = ch.bones, m = ch.m, k = m.k, s = side > 0 ? 'R' : 'L';
  const vec = (out, a) => out.set(a[0] * side, a[1], a[2]);
  vec(_T, S.at).multiplyScalar(k); vec(_P, S.p); vec(_A, S.f).normalize(); vec(_B, S.t);
  if (S.lap) {                                            // from the mattress into the chest's own space
    if (ch._cover && !S.over) _T.y = ch._cover(_T.x, b.hips.position.z - (S.at[2] + 0.04) * k) + 0.030; else _T.y = S.at[1] * k;
    _T.z = b.hips.position.z - S.at[2] * k;
    _mc.compose(b.hips.position, b.hips.quaternion, ONE);
    for (const n of ['spine', 'chest']) _mc.multiply(_mm.compose(b[n].position, b[n].quaternion, ONE));
    _mc.invert(); _T.applyMatrix4(_mc);
    for (const v of [_P, _A, _B]) v.transformDirection(_mc);
  }
  const sh = b['shoulder' + s], up = m.upper, fo = m.fore;
  _D.copy(_T).sub(sh.position);
  const d = Math.min(Math.max(_D.length(), 0.1), (up + fo) * 0.995); _D.normalize();
  _P.addScaledVector(_D, -_P.dot(_D)).normalize();
  const c = Math.min(1, Math.max(-1, (up * up + d * d - fo * fo) / (2 * up * d))), sn = Math.sqrt(1 - c * c);
  const E = _hv.copy(_D).multiplyScalar(up * c).addScaledVector(_P, up * sn);                       // the elbow, from the shoulder
  const F = _hf.copy(_D).multiplyScalar(d).sub(E).normalize();                                       // along the forearm
  _Y.copy(E).normalize().negate();
  basis(qs, _Y, _D.copy(F).negate());                                                                // it bends toward its own -Z
  qe.copy(qs).invert(); F.applyQuaternion(qe); qe.setFromAxisAngle(AX, Math.atan2(-F.z, -F.y));
  basis(qh, _Y.copy(_A).negate(), _D.copy(_B).negate());
  qt.copy(qs).multiply(qe).invert(); qh.premultiply(qt);
  // the turning of the hand belongs to the forearm, the bending to the wrist
  const l = Math.hypot(qh.y, qh.w) || 1; qt.set(0, qh.y / l, 0, qh.w / l); if (qt.w < 0) qt.set(0, -qt.y, 0, -qt.w);
  qe.multiply(qt); qh.premultiply(qt.invert());
  sh.quaternion.slerp(qs, w); b['elbow' + s].quaternion.slerp(qe, w); b['hand' + s].quaternion.slerp(qh, w);
}
const ONE = new THREE.Vector3(1, 1, 1);

function makePoser(actor) {
  const st = {
    raise: 0, wR: 0, wL: 0, R: [0, 0, 0, 0], L: [0, 0, 0, 0], init: false,
    wave: 0, pockets: 0, still: 0, head: 0,
  };
  actor._castPose = st;
  return function postPose(ch, dt, t) {
    const b = ch.bones;
    const P = actor.bedPose ? BED_POSES[actor.bedPose] : null;
    const k = st.init ? 1 - Math.exp(-6 * dt) : 1;
    st.init = true;

    /* ---- in bed ---- */
    const raiseT = P ? P.raise : 0;
    st.raise += (raiseT - st.raise) * k; ch._prop = st.raise > 0.003 ? st.raise : 0;
    if (st.raise > 0.003) {
      const r = st.raise;
      b.spine.quaternion.multiply(qa.setFromAxisAngle(AX, -0.46 * r));
      b.chest.quaternion.multiply(qa.setFromAxisAngle(AX, -0.40 * r));
      b.neck.quaternion.multiply(qa.setFromAxisAngle(AX, -0.20 * r));
      b.head.quaternion.multiply(qa.setFromAxisAngle(AX, -0.16 * r));
    }
    for (const side of [1, -1]) {
      const spec = P ? (side > 0 ? P.armR : P.armL) : null;
      const cur = side > 0 ? st.R : st.L, H = side > 0 ? 'R' : 'L';
      let w = side > 0 ? st.wR : st.wL;
      // a place for the hand (or the tail of one that is being left)
      const place = spec && typeof spec === 'object' && !Array.isArray(spec) ? spec : null;
      let g = st['g' + H] || 0;
      if (place) st['at' + H] = place;
      g += ((place ? 1 : 0) - g) * k; st['g' + H] = g;
      if (ch.body) ch.body.handSet[H] = place ? P.fingers || place.fingers || null : null;
      if (place) { w += (0 - w) * k; if (side > 0) st.wR = w; else st.wL = w; if (g > 0.01) armTo(ch, side, place, g); continue; }
      let tgt = spec;
      if (spec === 'wave') {
        // upper arm out and up, forearm rocking from the elbow
        tgt = [0.45, 1.35, -PI / 2 + 0.1, 1.45 + 0.42 * Math.sin(t * 7.4)];
      }
      w += ((tgt ? 1 : 0) - w) * k;
      if (side > 0) st.wR = w; else st.wL = w;
      if (tgt) for (let i = 0; i < 4; i++) cur[i] += (tgt[i] - cur[i]) * (spec === 'wave' && i === 3 ? 1 - Math.exp(-14 * dt) : k);
      if (w > 0.01) {
        const sh = side > 0 ? b.shoulderR : b.shoulderL, el = side > 0 ? b.elbowR : b.elbowL;
        armQuat(qa, side, cur[0], cur[1], cur[2]);
        sh.quaternion.slerp(qa, w);
        el.quaternion.slerp(qb.setFromAxisAngle(AX, cur[3]), w);
      }
      if (g > 0.01 && st['at' + H]) armTo(ch, side, st['at' + H], g);
    }
    if (actor._drape) actor._drape.step(k, P && P.vent ? 0 : ch._chest && ch._chestZ ? ch._chest.scale.z / ch._chestZ - 1 : 0);
    if (P && P.vent && ch._chest) {
      // the machine breathes for him: a quick rise, a held top, a fall, a pause — every 4 s
      const u = (t % 4) / 4;
      const v = u < 0.22 ? u / 0.22 : u < 0.4 ? 1 : u < 0.62 ? 1 - (u - 0.4) / 0.22 : 0;
      const e = v * v * (3 - 2 * v);
      ch._chest.scale.z = (ch._chestZ || ch._chest.scale.z) * (1 + 0.085 * e);
      b.chest.quaternion.multiply(qa.setFromAxisAngle(AX, 0.03 * e));
      if (actor._drape) actor._drape.mesh.scale.y = 1 + 0.045 * e;
    }
    if (actor.bedPose && actor.headTurn) {
      st.head += (actor.headTurn - st.head) * k;
      b.neck.quaternion.multiply(qa.setFromAxisAngle(AY, st.head * 0.45));
      b.head.quaternion.multiply(qa.setFromAxisAngle(AY, st.head * 0.55));
    }
    if (actor.headRoll) b.head.quaternion.multiply(qa.setFromAxisAngle(AZ, actor.headRoll));   // scares.js: a cocked head

    /* ---- standing quirks ---- */
    const walking = ch.anim === 'walk' || ch.anim === 'creep';
    st.still += ((actor.armsStill && walking ? 1 : 0) - st.still) * k;
    if (st.still > 0.01) {
      for (const side of [1, -1]) {
        const sh = side > 0 ? b.shoulderR : b.shoulderL, el = side > 0 ? b.elbowR : b.elbowL;
        sh.quaternion.slerp(armQuat(qa, side, 0.03, 0.07, 0.15), st.still);
        el.quaternion.slerp(qb.setFromAxisAngle(AX, 0.16), st.still);
      }
    }
    st.pockets += ((actor.handsInPockets && !actor.bedPose && (ch.anim === 'idle' || ch.anim === 'still' || ch.anim === 'stand_stare' || walking) ? 1 : 0) - st.pockets) * k;
    if (st.pockets > 0.01) {
      for (const side of [1, -1]) {
        const sh = side > 0 ? b.shoulderR : b.shoulderL, el = side > 0 ? b.elbowR : b.elbowL, hd = side > 0 ? b.handR : b.handL;
        sh.quaternion.slerp(armQuat(qa, side, -0.10, 0.20, 0.55), st.pockets);
        el.quaternion.slerp(qb.setFromAxisAngle(AX, 0.62), st.pockets);
        hd.quaternion.slerp(qb.setFromAxisAngle(AX, 0.2), st.pockets);
      }
    }

    /* ---- the handbag: from her hand to her lap, upright between her arms, when she sits down ---- */
    const bag = actor.items.handbag;
    if (bag) {
      const sit = ch.anim === 'sit' && !actor.bedPose;
      if (sit !== !!bag.userData.lap) {
        bag.userData.lap = sit;
        if (sit) { bag.userData.hand = [bag.parent, bag.position.clone(), bag.quaternion.clone()]; ch.group.add(bag); bag.rotation.set(-0.16, PI / 2, 0, 'YXZ'); }
        else { const [p, at, q] = bag.userData.hand; p.add(bag); bag.position.copy(at); bag.quaternion.copy(q); }
      }
      if (sit) bag.position.set(b.hips.position.x + 0.03, b.hips.position.y + 0.375, b.hips.position.z - 0.235);
    }

    /* ---- glasses: brighter when he faces you, and when your torch is on him ---- */
    const gl = actor.items.glints;
    if (gl && gl.visible) {
      const cam = G.camera;
      let f = 1;
      if (cam && cam.isObject3D) {
        b.head.getWorldPosition(_hv);
        _hf.set(0, 0, -1).transformDirection(b.head.matrixWorld);
        cam.getWorldPosition(_p);
        _p.sub(_hv);
        const d = _p.length() || 1;
        const facing = Math.max(0, _hf.dot(_p) / d);
        f = (0.25 + 0.75 * facing * facing * facing) * (G.player && G.player.flashlight ? 1.7 : 1) * (1 + 0.06 * Math.sin(t * 2.3));
      }
      const m = gl.material;
      m.color.copy(m.userData.base).multiplyScalar(f * (actor.glint ?? 1));
    }
  };
}

/* ------------------------------------------------------------------ build */

function dress(ch, key, items = {}) {
  const def = CAST[key];
  for (const name of (def.meta.extras || [])) {
    const fn = EXTRAS[name];
    if (!fn) continue;
    try { fn(ch, items, def.meta); } catch (err) { console.warn('[cast] ' + name + ' failed for ' + key, err); }
  }
  return items;
}

/** The real body and the face this person has when nothing is said about it. */
function bringUp(ch, key, items) {
  const { meta } = CAST[key];
  if (meta.slack) { ch.slack = 1; ch.slackSide = meta.slack === 'left' ? -1 : 1; }
  ch.baseFace = meta.face || 'neutral';
  ch.setFace(ch.baseFace, 1, 0);
  dressPerson(ch, key, items, () => { if (ch._onBody) ch._onBody(); });
}

function resolveKey(id, variant) {
  id = String(id);
  if (variant && CAST[id + '_' + variant]) return id + '_' + variant;
  if (variant && CAST[variant] && CAST[variant].meta.base === (CAST[id] ? CAST[id].meta.base : id)) return variant;
  if (CAST[id]) return id;
  return null;
}

/** A fully dressed character (no actor): for photographs, corpses on trolleys and the like. */
export function makeCastCharacter(key) {
  const def = CAST[key];
  if (!def) { console.warn('[cast] unknown cast member "' + key + '"'); return makeCharacter({ id: key }); }
  const { meta, ...spec } = def;
  const ch = makeCharacter({ id: meta.base, ...spec });
  ch.userData = { items: dress(ch, key), key };
  bringUp(ch, key, ch.userData.items);
  return ch;
}

function bedAnchorName(bed) {
  if (typeof bed === 'number') return 'bed' + bed;
  if (typeof bed === 'string' && /^\d+$/.test(bed)) return 'bed' + bed;
  return bed;
}

/**
 * spawnCast(id, variant?, anchor?) → actor (see the header). Requires initActors() to have run.
 */
export function spawnCast(id, variant = null, anchor = null) {
  const actors = G.actors;
  if (!actors || !actors.spawn) { console.warn('[cast] spawnCast before initActors'); return null; }
  const key = resolveKey(id, variant);
  if (!key) { console.warn('[cast] unknown cast member "' + id + '"' + (variant ? ' / "' + variant + '"' : '')); return null; }
  registerOnce();
  const def = CAST[key];
  const { meta, ...spec } = def;
  const base = meta.base;

  // the same person in another outfit keeps their place
  const prev = actors.get(base);
  let keep = null;
  if (prev && anchor == null) keep = { x: prev.pos.x, z: prev.pos.z, yaw: prev.yaw, y: prev.y, placed: prev._placed, bedPose: prev.bedPose || null, visible: prev.visible };

  const ch = makeCharacter({ id: base, ...spec });
  const items = dress(ch, key);
  bringUp(ch, key, items);
  const actor = actors.spawn(base, ch, null);
  actor.variant = key;
  actor.items = items;
  actor.speaker = meta.speaker;
  actor.keys = meta.keys || null;
  actor.limp = !!meta.limp;
  actor.walkSpeed = meta.walkSpeed || 0;
  actor.softSteps = !!meta.softSteps;
  actor.armsStill = !!meta.armsStill;
  actor.handsInPockets = !!meta.handsInPockets;
  actor.bedPose = null;
  actor.headTurn = 0;
  actor.glint = 1;
  actor.farLight = true;            // readable at 30 m under a far panel (see actors.js "far light")
  actor.postPose = makePoser(actor);

  const legMeshes = [];
  for (const n of ['thighL', 'thighR', 'kneeL', 'kneeR', 'footL', 'footR']) for (const c of ch.bones[n].children) if (c.isMesh) legMeshes.push(c);
  for (const pv of [ch._front, ch._back]) if (pv) for (const c of pv.children) if (c.isMesh) legMeshes.push(c);
  const legsWere = legMeshes.map((mesh) => mesh.visible);
  const showBedding = (cover) => {
    const bd = items.bedding;
    if (bd) for (const k in bd) bd[k].visible = k === cover;
    // what the covers hide is not drawn at all (about ten draw calls per patient)
    if (ch.body && bd) {                      // the real body gets real covers, laid over it as it lies there
      if (!actor._drape) { actor._drape = makeDrape(ch, !!meta.sheet); ch._onUndress = () => { if (actor._drape) actor._drape.dispose(); actor._drape = null; }; }
      actor._drape.cover(cover ? actor.bedPose : null, cover);
      if (cover) bd[cover].visible = false;
    }
    legMeshes.forEach((mesh, i) => { mesh.visible = cover && bd ? false : legsWere[i]; });
    ch._legsHidden = !!(cover && bd);
    if (ch.body) ch.body.setPart('legs', !ch._legsHidden);
  };
  ch._onBody = () => { if (actor.bedPose) showBedding((BED_POSES[actor.bedPose] || {}).cover); };
  /** What the covers have to lie on: the body in its final pose, whatever is still moving. */
  ch._settle = (fn) => {
    const was = JSON.stringify(actor._castPose), turn = actor.headTurn;
    actor._castPose.init = false;
    const seen = ch.group.visible; ch.group.visible = true;       // (a hidden figure is not posed: without this the propping-up would be added twice)
    try { ch.update(1e-4); actor.postPose(ch, 1, 0); fn(); } catch (err) { console.warn('[cast] covers', err); }
    ch.group.visible = seen;
    Object.assign(actor._castPose, JSON.parse(was)); actor.headTurn = turn;
  };
  /** Change the pose of a patient who is in bed. */
  actor.setBedPose = (name) => {
    const P = BED_POSES[name];
    if (!P) { console.warn('[cast] unknown bed pose "' + name + '"'); return actor; }
    const was = actor.bedPose;
    actor.bedPose = name;
    actor.setAnim(P.anim, { fade: 0 });
    ch.setFace(P.asleep || meta.asleep ? 'asleep' : ch.baseFace, 1, was ? 0.5 : 0);
    showBedding(P.cover);
    if (items.paper) items.paper.visible = P.item === 'paper';
    if (items.pad) items.pad.visible = P.item === 'pad';
    if (items.paper && P.item === 'paper') {
      // up in front of the face, top edge tipped toward her
      const m = ch.m;
      items.paper.position.set(0, 0.115 * m.k, -0.262 * m.k);
      items.paper.rotation.set(-0.22, 0, 0);
    }
    return actor;
  };
  /** Put the actor on a bed: a bed number, 'bed4', an anchor name or a point. Defaults to their own bed and pose. */
  actor.inBed = (bed = meta.bed, pose = meta.pose || 'sleep') => {
    actor.place(bedAnchorName(bed), { y: BED_Y });
    actor.solid = false;
    actor.setBedPose(pose || 'sleep');
    return actor;
  };
  /** Up and about again. */
  actor.outOfBed = (where = null, anim = 'idle', fade = 0) => {
    actor.bedPose = null;
    ch.setFace(ch.baseFace, 1, 0);
    showBedding(null);
    if (items.paper) items.paper.visible = false;
    if (items.pad) items.pad.visible = false;
    actor.solid = true;
    actor.setAnim(anim, { fade });
    if (where != null) actor.teleport(where); else { actor.y = 0; actor._placed = false; }
    return actor;
  };

  if (anchor != null) {
    const name = bedAnchorName(anchor);
    if (typeof name === 'string' && /^bed\d+$/.test(name) && meta.bed != null) actor.inBed(name);
    else actor.teleport(anchor);
  } else if (keep) {
    if (keep.placed && keep.bedPose && meta.pose) { actor.place({ x: keep.x, z: keep.z }, { yaw: keep.yaw, y: keep.y }); actor.solid = false; actor.setBedPose(keep.bedPose); }
    else if (keep.placed && keep.bedPose) actor.teleport(meta.bed != null && BEDS[meta.bed] ? 'bed' + meta.bed + '_side' : { x: keep.x, z: keep.z });   // out of bed, dressed: beside it
    else if (keep.placed) actor.place({ x: keep.x, z: keep.z }, { yaw: keep.yaw, y: keep.y });
    else actor.teleport({ x: keep.x, z: keep.z }, keep.yaw);
    if (!keep.visible) actor.setVisible(false);
  } else if (meta.bed != null && BEDS[meta.bed] && meta.pose) {
    actor.inBed();
  }
  // settle the pose once so the first rendered frame is right
  try { ch.update(1e-3); actor.postPose(ch, 1e-3, 0); } catch (err) { /* ignore */ }
  return actor;
}

