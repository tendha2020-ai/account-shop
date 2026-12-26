// avatars.js — the makers' own two people you can play as: TENDHA and LALA.
// (Everybody in the story still says Casey: only the body, the hands and the emotes change.)
//
//   LOOKS                              sizes, files and colours
//   castKey(ch, slot)                  a choice ('casey' | 'tendha' | 'lala' | 'angelina') and a ward slot → the key in cast.js / people.js
//   preloadAvatar(ch, priority)        → Promise<boolean>: body and hands of that choice; never rejects
//   dressHands(hands, ch, slot)        the first-person arms: which file, skin, sleeve, cuff, and what is on the fingers
//   setArmband(character, slot)        a thin band in the slot's colour, so that two TENDHAs can be told apart (null = off)
//   makeHorns(character)               horns that are only in the shadow (ANGELINA)
//   setStone(character, k)             0 … 1: marble climbs from the shoes to the hair; that body's own, never shared
//   makeShade(character)               a second, black body lying on the floor from the feet out: a shadow with a will of its own
//
//   emoteMats()                        { solid, shiny, fx }: what emoteprops.js paints with; their programs are made with all the others
//
// No body here is loaded until somebody has chosen it.

import { THREE, G, events, clamp01 } from './core.js';
import { loadPerson, dressPerson, lastViewHands } from './people.js';
import { makeCharacter } from './characters.js';

export const LOOKS = {
  tendha: {
    key: 'tendha', name: 'TENDHA', height: 1.84, build: 0.94, file: 'tendha', face: 'tendha',
    hands: { file: 'hands_tendha', skin: 0xffeade, sleeve: null, cuff: null, extra: null },
    colors: { jacket: 0x232629, shirt: 0xece6da, trousers: 0x1b1b1e, shoes: 0x121214, hair: 0x2c2926 },
  },
  lala: {
    key: 'lala', name: 'LALA', height: 1.73, build: 0.99, file: 'lala', face: 'lala',
    hands: { file: 'hands_long', skin: 0xf6eae0, sleeve: 0x2e3447, cuff: 0x20242f, extra: null },
    colors: { jacket: 0x30333d, shirt: 0x30333d, trousers: 0x1e1f25, shoes: 0x7a1f1d, hair: 0xbb7c7a },
  },
  // ---- ANGELINA ----
  angelina: {
    key: 'angelina', name: 'ANGELINA', height: 1.70, build: 0.90, file: 'angelina', face: 'angelina',
    hands: { file: 'hands_angelina', skin: 0xffffff, sleeve: null, cuff: null, extra: null },
    colors: { jacket: 0x1e252a, shirt: 0x1e252a, trousers: 0x2c1f1d, shoes: 0x191c1d, hair: 0xe01b37 },
    band: { y: 0.60, z: 0, rx: 0.0318, rz: 0.0290 },                    // her bare upper arm, between shoulder and glove (setArmband)
    // head space, metres, R then L (measured)
    horns: [[0.058, 0.158, -0.035], [-0.058, 0.158, -0.035]], eyes: [[0.033, 0.066, -0.090], [-0.033, 0.066, -0.090]],
  },
};
const CASEY_SLEEVE = [0x9fcdab, 0xd9963a, 0x6a9cd8, 0xd273a5];          // = cast.js casey, casey_1 … casey_3
const SLOT_COLOR = [0x9fe0b4, 0xf2c46d, 0x8fc3ff, 0xf29bc0];              // = net.js

/**
 * Where things touch these bodies, measured on the fine meshes (metres): crown [y, z], brow [y, z], side x, back z and lips z
 * from the head joint, hair and all; belt [y, x, z] from the hips; chest z from the chest joint; knee z in front of its joint; thigh and sleeve
 * (forearm): radius; stroke: how far his golden hand has to stay off somebody else's hair in `sharp`. unit = the body without its head.
 */
const caseyFit = { unit: 1.720, crown: [0.200, -0.033], brow: [0.130, -0.134], side: 0.086, back: 0.072, lips: -0.105, belt: [0.040, 0.188, -0.154], chest: -0.163, knee: -0.103, thigh: 0.084, sleeve: 0.032, ears: [0.050, 0.086], horn: [0.060, 0.150, -0.078, 0.098], stroke: 0.010 };
export const FIT = {
  casey: caseyFit,
  casey_1: { ...caseyFit, crown: [0.202, -0.032], back: 0.075 },
  casey_2: { ...caseyFit, crown: [0.204, -0.039], side: 0.092, back: 0.078 },
  casey_3: { ...caseyFit, crown: [0.196, -0.036], side: 0.108, back: 0.088, ears: [0.050, 0.108] },
  tendha: { unit: 1.848, crown: [0.204, -0.066], brow: [0.130, -0.155], side: 0.093, back: 0.061, lips: -0.124, belt: [0.040, 0.170, -0.158], chest: -0.172, knee: -0.103, thigh: 0.082, sleeve: 0.030, ears: [0.050, 0.093], horn: [0.060, 0.152, -0.100, 0.096], stroke: 0 },
  lala: { unit: 1.709, crown: [0.272, -0.047], brow: [0.130, -0.170], side: 0.125, back: 0.088, lips: -0.137, belt: [0.040, 0.165, -0.156], chest: -0.155, knee: -0.100, thigh: 0.077, sleeve: 0.032, ears: [0.050, 0.098], horn: [0.076, 0.200, -0.088, 0.118], stroke: 0.030 },
  angelina: { unit: 1.699, crown: [0.235, 0.009], skull: 0.188, brow: [0.114, -0.135], side: 0.086, back: 0.078, lips: -0.099, belt: [0.040, 0.158, -0.134], chest: -0.142, knee: -0.092, thigh: 0.100, sleeve: 0.030, ears: [0.045, 0.091], horn: [0.056, 0.146, -0.035, 0.094], stroke: 0.030 },      // (crown: her bun; skull: the top of her head in front of it)
};

/** The one place that turns a choice into a person of cast.js. Anything unknown is Casey. */
export function castKey(ch, slot = 0) { return ch === 'tendha' || ch === 'lala' || ch === 'angelina' ? ch : slot > 0 ? 'casey_' + slot : 'casey'; }

export async function preloadAvatar(ch, priority = 2) {
  const L = LOOKS[ch];
  if (!L) return true;                                                   // (Casey's hands come with the first night)
  try { return (await Promise.all([loadPerson(L.key, priority), loadPerson(L.hands.file, priority)])).every(Boolean); } catch { return false; }
}

/** `hands` = player.hands or the rig itself. Until the long sleeves are there, the usual hands wear their colours. */
export function dressHands(hands, ch, slot = 0) {
  const L = LOOKS[ch], look = L ? { ...L.hands } : { file: 'hands', skin: 0xffffff, sleeve: CASEY_SLEEVE[slot] ?? CASEY_SLEEVE[0], cuff: null, extra: null };
  const rig = hands && hands.look ? hands : lastViewHands();
  if (rig) rig.look(look);
  if (hands && hands !== rig && hands.sleeve) hands.sleeve(look.sleeve);
}

/* --------------------------------------------------------------------------------------------- the armband */

let bandGeo = null;
export function setArmband(character, slot) {
  let b = character._armband;
  if (slot == null) { if (b) b.visible = false; return; }
  if (!b) {
    if (!bandGeo) {
      const pos = [], nor = [], idx = [], N = 14;
      for (let i = 0; i <= N; i++) for (const y of [-0.5, 0.5]) { const a = i / N * Math.PI * 2; pos.push(Math.cos(a), y, Math.sin(a)); nor.push(Math.cos(a), 0, Math.sin(a)); }
      for (let i = 0; i < N; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      bandGeo = new THREE.BufferGeometry();
      bandGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); bandGeo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      bandGeo.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(pos.length / 3 * 2).fill(0), 2)); bandGeo.setIndex(idx);
    }
    const low = G.assets && G.assets.tier === 'low', o = { color: 0xffffff };
    b = character._armband = new THREE.Mesh(bandGeo, low ? new THREE.MeshLambertMaterial(o) : new THREE.MeshStandardMaterial({ ...o, roughness: 0.9, metalness: 0 }));
    b.name = 'armband'; b.castShadow = false; b.receiveShadow = true; b.raycast = () => {};
    character.bones.shoulderL.add(b);
  }
  const k = character.m.k / 1.85, big = character.height > 1.75;
  b.position.set(big ? 0.008 : 0.004, -character.m.upper * (big ? 0.46 : 0.60), 0.002); b.scale.set((big ? 0.075 : 0.072) * k, 0.030, (big ? 0.082 : 0.077) * k);   // round the sleeve as measured (his is rolled up)
  if (character.height === LOOKS.lala.height) { b.position.z = -0.007; b.scale.set(0.080 * k, 0.030, 0.087 * k); }                       // a wide sleeve
  if (character.height === LOOKS.angelina.height) { const f = LOOKS.angelina.band; b.position.set(0, -character.m.upper * f.y, f.z); b.scale.set(f.rx, 0.030, f.rz); }   // her bare arm
  b.material.color.setHex(SLOT_COLOR[slot] ?? SLOT_COLOR[0]); b.visible = true;
}

/* ------------------------------------------------------------------------------- horns that only a lamp can see */

let hornGeo = null;
/** Two small horns on the head bone, 60 triangles: never drawn, they only cast (the solid program with colour and depth switched off). ANGELINA's glimpse (CONTRACT9 8.3). → { mesh, set(0 … 1), dispose() } */
export function makeHorns(character) {
  const at = LOOKS.angelina.horns;
  if (!hornGeo) {
    const pos = [], idx = [], N = 5, M = 3;
    for (const [i, sx] of [[0, 1], [1, -1]]) {
      const o = pos.length / 3;
      for (let j = 0; j < M; j++) for (let n = 0; n < N; n++) {                // out, then up and in: a small bull, not a goat
        const t = j / M, a = n / N * Math.PI * 2, r = 0.0165 * (1 - 0.72 * t), x = 0.030 * Math.sin(t * 2.2), y = 0.072 * t;
        pos.push(at[i][0] + sx * (j ? x : -0.030) + Math.cos(a) * (j ? r : 0.022), at[i][1] + (j ? y : -0.085), at[i][2] - 0.010 * t + Math.sin(a) * (j ? r : 0.022));   // rooted in the skull: thin hair casts little
      }
      pos.push(at[i][0] + sx * 0.020, at[i][1] + 0.075, at[i][2] - 0.012); pos.push(at[i][0] - sx * 0.030, at[i][1] - 0.089, at[i][2]);
      const tip = o + M * N, foot = tip + 1;
      for (let j = 0; j < M - 1; j++) for (let n = 0; n < N; n++) { const a = o + j * N + n, b = o + j * N + (n + 1) % N; idx.push(a, a + N, b, b, a + N, b + N); }
      for (let n = 0; n < N; n++) { const a = o + (M - 1) * N + n, b = o + (M - 1) * N + (n + 1) % N; idx.push(a, tip, b, o + n, o + (n + 1) % N, foot); }
    }
    hornGeo = new THREE.BufferGeometry(); hornGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); hornGeo.setIndex(idx); hornGeo.computeVertexNormals();
    hornGeo.setAttribute('color', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0), 3));
  }
  const m = emoteMats().solid.clone(); m.colorWrite = false; m.depthWrite = false;
  const mesh = new THREE.Mesh(hornGeo, m); mesh.name = 'horns'; mesh.castShadow = true; mesh.receiveShadow = false; mesh.raycast = () => {}; mesh.visible = false;
  character.bones.head.add(mesh);
  return {
    mesh,
    set(k) { mesh.visible = k > 0.01; const s = Math.max(0.01, k); mesh.scale.set(1, s, 1); mesh.position.y = at[0][1] * (1 - s); },   // they grow out of the hair
    dispose() { mesh.removeFromParent(); m.dispose(); },
  };
}

/* ------------------------------------------------------------------------------------------------- marble */

const veins = (x, y) => {
  const n = Math.sin(x * 0.021 + 2.6 * Math.sin(y * 0.013 + 1.3) + 1.1 * Math.sin(x * 0.047 + y * 0.031)) , m = Math.sin(y * 0.043 - x * 0.034 + 2 * Math.sin(x * 0.019));
  return Math.pow(1 - Math.abs(n), 9) * 0.55 + Math.pow(1 - Math.abs(m), 14) * 0.35;
};
/** The same picture in stone: its light and dark stay (folds, brows, buttons), its colours go. */
function stonePicture(img, S, hair, bare = null) {
  const cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, S, S);
  const im = g.getImageData(0, 0, S, S), a = im.data, f = 1024 / S;
  // each spot is judged against the light around it: a black shoe and a white cuff are the same stone
  const B = 24, bw = Math.ceil(S / B), av = new Float32Array(bw * bw), cn = new Float32Array(bw * bw);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const o = (y * S + x) * 4, i = (y / B | 0) * bw + (x / B | 0); av[i] += a[o] * 0.3 + a[o + 1] * 0.59 + a[o + 2] * 0.11; cn[i]++; }
  for (let i = 0; i < av.length; i++) av[i] = av[i] / cn[i] + 10;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const o = (y * S + x) * 4, u = Math.min(bw - 1.001, Math.max(0, x / B - 0.5)), v = Math.min(bw - 1.001, Math.max(0, y / B - 0.5)), i = u | 0, j = v | 0, p = u - i, q = v - j;
    const m = (av[j * bw + i] * (1 - p) + av[j * bw + i + 1] * p) * (1 - q) + (av[(j + 1) * bw + i] * (1 - p) + av[(j + 1) * bw + i + 1] * p) * q;
    let l = (a[o] * 0.3 + a[o + 1] * 0.59 + a[o + 2] * 0.11 + 10) / m;
    if (bare) l = 1 + (l - 1) * (1 - 0.92 * bare[o + 3] / 255);
    let w = (hair ? 150 : 196) * (0.52 + 0.48 * Math.min(1.35, Math.max(0.25, l)));
    w *= 1 - 0.42 * veins(x * f, y * f);
    a[o] = w * 1.0; a[o + 1] = w * 0.985; a[o + 2] = w * 0.95;
  }
  g.putImageData(im, 0, 0);
  return cv;
}
/** Where the picture shows his neck and his arms: ink is no relief, the marble there is plain. */
const INKED = /^(neck|shoulder|elbow|foreTw|hand|(th|in|mi|ri|pi)[AB])/;
/** and the pieces of his picture that are the neck up to the jaw: left, top, right, bottom */
const NECK = [[0.262, 0, 0.46, 0.385], [0.225, 0, 0.35, 0.1], [0.225, 0.3, 0.35, 0.39], [0.12, 0.345, 0.345, 0.46], [0.26, 0.45, 0.345, 0.66], [0.705, 0.545, 0.815, 0.725]];
function inkedSkin(data, S) {
  const idx = data.body.lods[0].idx, U = data.body.uv.array, si = data.body.skinIndex.array;
  const cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d', { willReadFrequently: true }), ink = data.bones.map((n) => INKED.test(n));
  const on = (i) => { const u = U[i * 2] / 65535, v = U[i * 2 + 1] / 65535; return ink[si[i * 4]] || NECK.some((r) => u > r[0] && v > r[1] && u < r[2] && v < r[3]); };
  g.lineWidth = 3; g.beginPath();
  for (let t = 0; t < idx.length; t += 3) {
    if (!on(idx[t]) || !on(idx[t + 1]) || !on(idx[t + 2])) continue;
    for (let c = 0; c < 3; c++) { const i = idx[t + c] * 2, x = U[i] / 65535 * S, y = U[i + 1] / 65535 * S; if (c) g.lineTo(x, y); else g.moveTo(x, y); }
    g.closePath();
  }
  g.fill(); g.stroke();
  return g.getImageData(0, 0, S, S).data;
}
const like = (t, img) => { const c = new THREE.CanvasTexture(img); c.flipY = false; c.colorSpace = t.colorSpace; c.anisotropy = t.anisotropy; return c; };
/** Everything the marble of one kind of body needs, made once and kept while somebody may turn to stone. */
const stones = new WeakMap();
function stoneOf(data) {
  let s = stones.get(data);
  if (s) return s;
  const S = data.low ? 512 : 1024, part = data.body, idx = part.lods[0].idx, uv = part.uv.array, pos = part.pos, H = data.head.H, n = idx.length / 3;
  const order = new Uint32Array(n), top = new Float32Array(n), low = new Float32Array(n), high = new Float32Array(pos.length / 3);      // how high each point is, with a little wave in it; `low` and `top` of each triangle
  for (let i = 0; i < high.length; i++) high[i] = pos[i * 3 + 1] / H + 0.012 * Math.sin(pos[i * 3] * 23 + pos[i * 3 + 2] * 17);
  for (let t = 0; t < n; t++) { const a = high[idx[t * 3]], b = high[idx[t * 3 + 1]], c = high[idx[t * 3 + 2]]; order[t] = t; top[t] = Math.max(a, b, c); low[t] = Math.min(a, b, c); }
  order.sort((a, b) => low[a] - low[b]);
  s = { S, body: stonePicture(data.map.image, S, false, data.file === 'tendha' ? inkedSkin(data, S) : null), hair: data.hairMap ? like(data.hairMap, stonePicture(data.hairMap.image, data.low ? 256 : 512, true)) : null, order, top, low, high, idx, uv };
  stones.set(data, s);
  return s;
}
/** Make the stone ready beforehand (a few milliseconds): the emote calls it when it is chosen, not on the beat. */
export function prepareStone(character) { if (character.body && typeof document !== 'undefined') try { own(character.body); } catch { /* no marble, then */ } }
function own(body) {
  if (body._stone) return body._stone;
  const s = stoneOf(body.data), cv = document.createElement('canvas'); cv.width = cv.height = s.S;
  const g = cv.getContext('2d'), st = body._stone = { s, cv, g, tex: null, done: 0, k: 0, was: null, pat: g.createPattern(s.body, 'no-repeat') };
  g.drawImage(body.data.map.image, 0, 0, s.S, s.S);
  st.tex = like(body.data.map, cv);
  if (G.renderer) try { G.renderer.initTexture(st.tex); if (s.hair) G.renderer.initTexture(s.hair); } catch { /* on first use, then */ }
  const drop = body.dispose.bind(body);
  body.dispose = () => { body.dispose = drop; st.tex.dispose(); body._stone = null; drop(); };
  return st;
}
export function setStone(character, k) {
  const body = character.body;
  k = clamp01(k);
  if (!body || (!k && !body._stone) || typeof document === 'undefined') return;
  let st;
  try { st = own(body); } catch { return; }
  k = Math.round(k * 16) / 16;                                             // sixteen steps are plenty for half a beat
  if (k === st.k) return;
  const M = body.mats[0], Hm = body.mats[1], s = st.s, S = s.S, g = st.g;
  if (!st.k) { st.was = { map: M.map, rough: M.roughness }; g.globalCompositeOperation = 'source-over'; g.drawImage(M.map.image || body.data.map.image, 0, 0, S, S); st.done = 0; st.lim = -9; }
  if (k < st.k && k > 0) { g.drawImage(st.was.map.image || body.data.map.image, 0, 0, S, S); st.done = 0; st.lim = -9; }
  st.k = k;
  if (k > 0) {
    // only the triangles the stone has reached since last time are painted
    const n = s.order.length, lim = k >= 1 ? 9 : k * 0.94;
    if (k >= 1 && st.done === 0) { g.drawImage(s.body, 0, 0); st.done = n; }
    g.fillStyle = g.strokeStyle = st.pat; g.lineWidth = 2.5; g.lineJoin = 'round';
    g.beginPath();
    let any = false, first = -1;
    for (let q = st.done; q < n && s.low[s.order[q]] < lim; q++) {
      const t = s.order[q], from = st.lim || -9; if (s.top[t] < from) continue;           // all stone already
      if (first < 0 && s.top[t] >= lim) first = q;
      let pen = false; any = true;
      // outside and lining lie on the same piece of the picture, one the other way round: all are drawn the same way round, or they cancel out
      const i0 = s.idx[t * 3] * 2, i1 = s.idx[t * 3 + 1] * 2, i2 = s.idx[t * 3 + 2] * 2, U = s.uv, w = (U[i1] - U[i0]) * (U[i2 + 1] - U[i0 + 1]) - (U[i2] - U[i0]) * (U[i1 + 1] - U[i0 + 1]) < 0 ? 2 : 1;
      for (let c = 0; c < 3; c++) {                                             // the part of the triangle under the line
        const a = s.idx[t * 3 + c * w % 3], b = s.idx[t * 3 + (c + 1) * w % 3], ha = s.high[a], hb = s.high[b], ax = s.uv[a * 2] / 65535 * S, ay = s.uv[a * 2 + 1] / 65535 * S;
        if (ha < lim) { if (pen) g.lineTo(ax, ay); else g.moveTo(ax, ay); pen = true; }
        if (ha < lim !== hb < lim) { const u = (lim - ha) / (hb - ha), x = ax + (s.uv[b * 2] / 65535 * S - ax) * u, y = ay + (s.uv[b * 2 + 1] / 65535 * S - ay) * u; if (pen) g.lineTo(x, y); else g.moveTo(x, y); pen = true; }
      }
      g.closePath(); if (first < 0) st.done = q + 1;
    }
    st.lim = lim;
    if (any) { g.fill(); g.stroke(); }
    st.tex.needsUpdate = true;
  }
  M.map = M.emissiveMap = k > 0 ? st.tex : st.was.map;
  if (M.roughness !== undefined) M.roughness = k >= 1 ? 0.62 : st.was.rough;
  if (Hm && s.hair) { const h = k > 0.92 ? s.hair : body.data.hairMap; Hm.map = Hm.emissiveMap = h; }
}

/* -------------------------------------------------------------------------------------- the second shadow */

const _hs = new THREE.Vector3();
/**
 * → { character, object, lay(o), dispose() }. `character` is posed like anybody else (setAnim, update …): it stands where the
 * other one stands, but what is drawn of it is its flat black print on the floor, starting at the feet.
 *   lay({ yaw, length = 1, floor, sink = 0, wide = 1 })   yaw: which way it falls (world, 0 = towards −Z); sink 0 … 1: it goes into the floor
 */
export function makeShade(character) {
  const src = character.body, sh = makeCharacter({ ...character.spec }), key = (src && character._dressJob && character._dressJob.key) || character.spec.id;      // (the person, not the file: CASEY's is called casey_0)
  const o = { yaw: 0, length: 1, floor: null, sink: 0, wide: 1 }, _F = new THREE.Matrix4();      // (_F: its own, the horns read it when they are drawn)
  sh.isShade = true;                                                       // (no contact patches for it: people.js)
  dressPerson(sh, key, {}, () => { if (sh.body) blacken(sh.body); }, true);
  if (!sh.body) for (const m of sh.meshes) m.visible = false;               // never the plain figure
  function blacken(body) {
    for (const m of [body.mesh, body.hair]) {
      if (!m) continue;
      const mat = m.material;
      mat.color.setRGB(0, 0, 0); mat.emissive.setRGB(0, 0, 0); if (mat.roughness !== undefined) mat.roughness = 1;
      mat.polygonOffset = true; mat.polygonOffsetFactor = -3; mat.polygonOffsetUnits = -3;
      m.castShadow = false; m.receiveShadow = false; m.frustumCulled = false; m.renderOrder = 7;
      m.bindMode = 'detached'; m.matrixWorldAutoUpdate = false;                // the bones stand in the world; the mesh only lays them down
    }
    place();
  }
  let horns = null, hk = 0;
  /** Two flat black horns on its head, k of them out (0 … a little over 1). */
  function grow(k) {
    hk = k; if (horns) { horns.visible = k > 0.02 && !!sh.body && o.sink < 0.9; return; } if (k <= 0.02) return;
    const f = FIT[key] || FIT.casey, h = f.horn, p = [], nn = [], idx = [], N = 7;
    // drawn long, straight back from whoever they belong to: seen flat from the front they stand up like horns
    for (const s of [1, -1]) for (let i = 0; i <= N; i++) { const t = i / N, w = 0.030 * (1 - t) ** 0.6, x = s * (f.side * 0.80 + 0.085 * Math.sin(t * 2.6)), y = -0.16 + 0.80 * t, j = p.length / 3; p.push(x - w, y, 0, x + w, y, 0); nn.push(0, 0, 1, 0, 0, 1); if (i < N) idx.push(j, j + 1, j + 3, j, j + 3, j + 2, j, j + 3, j + 1, j, j + 2, j + 3); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(new Array(p.length).fill(0), 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nn, 3)); geo.setIndex(idx);
    const m = emoteMats().solid.clone(); m.polygonOffset = true; m.polygonOffsetFactor = -3; m.polygonOffsetUnits = -3;
    horns = new THREE.Mesh(geo, m); horns.name = 'shade:horns'; horns.frustumCulled = false; horns.renderOrder = 7; horns.raycast = () => {}; horns.matrixAutoUpdate = horns.matrixWorldAutoUpdate = false; sh.group.add(horns);
    horns.onBeforeRender = () => {
      const e = sh.group.matrixWorld.elements, l = Math.hypot(e[0], e[2]) || 1, c = e[0] / l, d = e[2] / l, w = 1.15 * (1 - o.sink * 0.6), b = Math.max(0.01, hk) * (1 - o.sink);
      _hs.set(0, h[1], h[2]).applyMatrix4(sh.bones.head.matrixWorld).applyMatrix4(_F); horns.matrixWorld.set(c * w, -d * b, 0, _hs.x, 0, 0, 1, _hs.y, d * w, c * b, 0, _hs.z, 0, 0, 0, 1);
    };
  }
  function place() {
    const g = sh.group, x = g.position.x, z = g.position.z, y0 = o.floor ?? g.position.y, l = o.length * (1 - o.sink), dx = -Math.sin(o.yaw) * l, dz = -Math.cos(o.yaw) * l, w = o.wide * (1 - o.sink * 0.35);
    // (x, y, z) → feet + (offset on the floor) + direction * height; a hair of thickness keeps it the right way round
    _F.set(w, dx, 0, x - w * x - dx * g.position.y, 0, 0.0004, 0, y0 + 0.016 - 0.0004 * g.position.y, 0, dz, w, z - w * z - dz * g.position.y, 0, 0, 0, 1);
    const b = sh.body;
    if (b) for (const m of [b.mesh, b.hair]) if (m) { m.matrixWorld.copy(_F); m.visible = o.sink < 0.995; }
  }
  const up = sh.update.bind(sh);
  sh.update = (dt) => { up(dt); place(); };
  return { character: sh, object: sh.group, horns: grow, lay(p = {}) { Object.assign(o, p); place(); return this; }, dispose() { if (horns) { horns.removeFromParent(); horns.geometry.dispose(); horns.material.dispose(); } sh.dispose(); } };
}

/* ------------------------------------------------------------------------------- the emotes' three materials */

let M = null;
export function emoteMats() {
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
/** One of each, as they will be drawn, for render.warmup() (userData.draw: not only compiled but really drawn there, once: the first emote must not stop a friend's picture). */
events.on('warmup', ({ set } = {}) => {
  if (!set) return;
  const m = emoteMats(), g = new THREE.BufferGeometry(), z = (n, k) => new THREE.BufferAttribute(new Float32Array(n * k), k);
  g.setAttribute('position', z(3, 3)); g.setAttribute('normal', z(3, 3)); g.setAttribute('color', z(3, 3));
  for (const k of new Set([m.solid, m.shiny])) { const q = new THREE.Mesh(g, k); q.frustumCulled = false; q.receiveShadow = q.userData.draw = true; set.add(q); }
  for (const b of set.children.filter((o) => o.isSkinnedMesh)) {              // the second shadow: the same skin, laid down black
    const k = b.material.clone(), q = new THREE.SkinnedMesh(b.geometry, k); k.onBeforeCompile = b.material.onBeforeCompile; k.customProgramCacheKey = b.material.customProgramCacheKey;
    k.polygonOffset = true; k.polygonOffsetFactor = k.polygonOffsetUnits = -3; q.bind(b.skeleton, b.bindMatrix); q.frustumCulled = false; q.userData.draw = true; set.add(q);
  }
  const f = new THREE.BufferGeometry(); f.setAttribute('position', z(3, 3)); f.setAttribute('color', z(3, 4)); f.setAttribute('uv', z(3, 2));
  const q = new THREE.Mesh(f, m.fx); q.frustumCulled = false; q.userData.draw = true; set.add(q);
});
