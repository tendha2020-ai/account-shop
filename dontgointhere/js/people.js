// people.js — the real bodies: skinned people with faces, hands and cloth, loaded from assets/people and assets/people2 and worn by the
// skeletons of characters.js. Until a file has come (or if it never does) the plain figure of characters.js stays.
//
//   initPeople()                      registers the files with G.assets and the warm-up materials (called by initActors)
//   dressPerson(ch, castKey, items)   gives a character its body as soon as that can happen without being seen
//   personReady(castKey)              the files are in
//   contacts.begin() / put(x, z, …) / end()     the dark patch under feet and wheels: one instanced draw call
//   buildViewHands(opts)              the player's own two arms (characters.makeViewHands)
//
// A person is one skinned mesh plus one hair mesh (2 draw calls). The face is morphed on the CPU: the face's vertices
// come first in the buffer, only those are re-uploaded, and only when something in the face moved. So every person,
// whatever they wear, uses the same two shader programs.

import { behindCurtain } from './audio.js';
import { THREE, G, events, clamp, clamp01, lerp, damp } from './core.js';
import { fx } from './render.js';
import { castKey, LOOKS } from './avatars.js';

const PI = Math.PI, HI = 0, FAR = 1;
const sst = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/* =================================================================================== who is in which file */

/** cast key → file, and which of the parts in it are worn ('main' always is). */
const WEAR = {
  dani: ['dani', ['mask_chin']], dani_end: ['dani', []], dani_n5: ['dani_n5', []],
  gideon: ['gideon', ['bare', 'mask_chin']], gideon_r9: ['gideon', ['gloves', 'mask_up', 'apron']], gideon_scare: ['gideon', ['gloves', 'mask_up']],
  pym: ['pym', ['legs']], edie: ['edie', ['legs']], okoro: ['okoro', ['legs']], aggie: ['aggie', ['legs']], aggie_coat: ['aggie_coat', []],
  unknown: ['unknown', ['legs']], new_starter: ['newstarter', []],
  casey: ['casey_0', []], casey_1: ['casey_1', []], casey_2: ['casey_2', []], casey_3: ['casey_3', []],
  tendha: ['tendha', []], lala: ['lala', []], angelina: ['angelina', []],
};
const GROUPS = {
  core: ['dani', 'gideon'], n1: ['pym', 'edie', 'okoro', 'aggie', 'unknown'], n2: ['edie', 'okoro', 'aggie', 'unknown'],
  n3: ['edie', 'okoro', 'aggie'], n4: ['okoro', 'aggie', 'aggie_coat'], n5: ['dani_n5', 'okoro'], f: ['newstarter'],
};
const LATER = new Set(['unknown']);                       // bed 8, behind a door of his own: the night does not wait for him
const BLOODY = /^(dani|dani_n5|gideon|casey_\d|hands|hands_long|hands_tendha|hands_angelina|tendha|lala|angelina)$/;
const REMADE = /^(hands|hands_long|hands_tendha|hands_angelina|tendha|lala|angelina)$/;        // their newest files are in assets/people2: a page still running the older scripts finds the older files in assets/people, and never a mix
const CHOSEN = /^(casey|tendha|lala|hands_long|hands_tendha|angelina|hands_angelina)/;        // the players' own bodies: in no night's group, fetched when somebody has chosen them
const HANDS = /^hands/;

const files = new Map();          // file → { state: 'loading' | 'ready' | 'failed', data, users, promise }
let started = false;
const tier = () => (G.assets && G.assets.tier === 'low' ? 'low' : 'high');

const nextFrame = () => new Promise((r) => { if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => r()); setTimeout(r, 120); });
let uploadChain = Promise.resolve();
/** One texture per frame goes to the graphics card. */
function upload(tex) {
  uploadChain = uploadChain.then(nextFrame).then(() => { try { if (G.renderer && tex.image) G.renderer.initTexture(tex); } catch (err) { /* it uploads on first use */ } });
  return uploadChain;
}

/** The same thing by hand, for browsers without DecompressionStream (Safari before 16.4): one gzip member, RFC 1951. */
export function inflate(src) {
  let at = 10, bits = 0, held = 0, o = 0;
  const f = src[3], n = src.length;
  if (f & 4) at += 2 + src[at] + src[at + 1] * 256;
  for (const b of [8, 16]) if (f & b) while (src[at++]);
  if (f & 2) at += 2;
  const out = new Uint8Array((src[n - 4] | src[n - 3] << 8 | src[n - 2] << 16) + src[n - 1] * 16777216);
  const need = (k) => { while (held < k) { bits |= (src[at++] || 0) << held; held += 8; } };
  const get = (k) => { if (!k) return 0; need(k); const v = bits & ((1 << k) - 1); bits >>>= k; held -= k; return v; };
  const table = (len) => {                                    // for every 15-bit window: symbol * 16 + how long its code is
    const count = new Uint16Array(16), next = new Uint16Array(16), t = new Uint16Array(32768);
    for (const l of len) if (l) count[l]++;
    for (let l = 1; l < 15; l++) next[l + 1] = (next[l] + count[l]) << 1;
    for (let s = 0; s < len.length; s++) {
      const l = len[s];
      if (!l) continue;
      let c = next[l]++, r = 0;
      for (let i = 0; i < l; i++) { r = r << 1 | (c & 1); c >>= 1; }
      for (let i = r; i < 32768; i += 1 << l) t[i] = s << 4 | l;
    }
    return t;
  };
  const sym = (t) => { need(15); const e = t[bits & 32767], l = e & 15; if (!l) throw new Error('bad gzip data'); bits >>>= l; held -= l; return e >> 4; };
  const LB = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258], LX = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  let fixed = null, last = 0;
  while (!last) {
    last = get(1);
    const kind = get(2);
    if (kind === 0) {
      bits = 0; at -= held >> 3; held = 0;
      const l = src[at] | src[at + 1] << 8; at += 4;
      out.set(src.subarray(at, at + l), o); at += l; o += l;
      continue;
    }
    if (kind === 3) throw new Error('bad gzip data');
    let lit, dist;
    if (kind === 1) {
      fixed = fixed || [table(Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8))), table(new Array(30).fill(5))];
      [lit, dist] = fixed;
    } else {
      const nl = get(5) + 257, nd = get(5) + 1, nc = get(4) + 4, cl = new Array(19).fill(0), len = [];
      for (let i = 0; i < nc; i++) cl[[16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15][i]] = get(3);
      const ct = table(cl);
      while (len.length < nl + nd) {
        const s = sym(ct);
        if (s < 16) { len.push(s); continue; }
        const v = s === 16 ? len[len.length - 1] : 0;
        for (let k = s === 16 ? 3 + get(2) : s === 17 ? 3 + get(3) : 11 + get(7); k > 0; k--) len.push(v);
      }
      lit = table(len.slice(0, nl)); dist = table(len.slice(nl));
    }
    for (;;) {
      const s = sym(lit);
      if (s < 256) { out[o++] = s; continue; }
      if (s === 256) break;
      const l = LB[s - 257] + get(LX[s - 257]), q = sym(dist), x = q < 4 ? 0 : (q >> 1) - 1;
      const d = (q < 4 ? q : (2 + (q & 1)) * (1 << x)) + 1 + get(x);
      for (let k = 0; k < l; k++, o++) out[o] = out[o - d];
    }
  }
  if (o !== out.length) throw new Error('bad gzip data');
  return out;
}

async function gunzip(buf) {
  if (new Uint8Array(buf, 0, 2)[0] !== 0x1f) return buf;
  if (typeof DecompressionStream !== 'function') { await nextFrame(); return inflate(new Uint8Array(buf)).buffer; }
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

function texture(img, srgb, name) {
  const t = new THREE.Texture(img);
  t.name = name; t.flipY = false; t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

async function loadFile(file, load, priority = 1) {
  let f = files.get(file);
  if (f && f.state !== 'failed') return f.promise;
  f = { file, state: 'loading', data: null, users: 0, promise: null };
  files.set(file, f);
  f.promise = (async () => {
    const lo = tier() === 'low', p = (REMADE.test(file) ? 'people2/' : 'people/') + file + '.', s = lo ? 'lo' : 'hi';
    const get = (n, as) => load(p + n, { as, priority });
    const [bin, c, n, r, h, b] = await Promise.all([
      get(s + '.bin', 'buffer'), get('c.' + s + '.webp', 'image'), lo ? null : get('n.hi.webp', 'image'), lo ? null : get('r.hi.webp', 'image'),
      HANDS.test(file) ? null : get('h.' + s + '.webp', 'image'), BLOODY.test(file) ? get('b.webp', 'image') : null,
    ]);
    if (!bin || !c || (!HANDS.test(file) && !h)) { f.state = 'failed'; again(); return null; }
    const data = parse(await gunzip(bin));
    data.file = file; data.low = lo; data.bloodMask = b; data.colorImage = b ? c : null;
    data.map = texture(c, true, 'p:' + file);
    data.normalMap = n ? texture(n, false, 'pn:' + file) : null;
    data.roughnessMap = r ? texture(r, false, 'pr:' + file) : null;
    data.hairMap = h ? texture(h, true, 'ph:' + file) : null;
    for (const t of [data.map, data.normalMap, data.roughnessMap, data.hairMap]) if (t) await upload(t);
    materialsFor(data);
    f.data = data; f.state = 'ready';
    events.emit('people:ready', { file });
    return data;
  })().catch((err) => { console.warn('[people] ' + file, err); f.state = 'failed'; again(); return null; });
  return f.promise;
}

/** The line dropped while somebody's file was on its way: ask again a little later, when the line is back, and at each night's start. */
let tries = 0, timer = 0;
function askAgain() {
  clearTimeout(timer); timer = 0;
  const need = new Set(['hands']);
  for (const g of wanted) for (const k of GROUPS[g] || []) need.add(k);
  for (const [k, f] of files) if (f.state === 'failed' && G.assets && (need.has(k) || [...waiting].some((j) => j.file === k))) loadFile(k, (p, o) => G.assets.load(p, o), k === 'dani' ? 3 : 2);
}
function again() { if (!timer && tries < 5) timer = setTimeout(askAgain, 8000 * 2 ** tries++); }
events.on('night:start', () => { tries = 0; askAgain(); });
addEventListener('online', () => { tries = 0; askAgain(); });

function freeFile(file) {
  const f = files.get(file);
  if (!f || f.state !== 'ready' || f.users > 0) return;
  files.delete(file);
  const d = f.data;
  for (const t of [d.map, d.normalMap, d.roughnessMap, d.hairMap]) if (t) t.dispose();
  d.body.dispose(); if (d.hair) d.hair.dispose();
  for (const [k, t] of [...bloodCanvases]) if (k.startsWith(file + '|')) { bloodCanvases.delete(k); if (t !== d.map) t.dispose(); }
}

/** Which files the nights now wanted need; everything else goes when nobody wears it. */
const wanted = new Set(['core']);
function sweep() {
  const need = new Set(['hands']);
  for (const g of wanted) for (const k of GROUPS[g] || []) need.add(k);
  for (const [k] of files) if (!need.has(k) && !CHOSEN.test(k)) freeFile(k);
  if (looked) spare();
}
/** Of the players' own files stay: my choice, everybody's on the line, whoever is worn or waited for. While "Who's on shift?" is open the one looked at stands in for my choice: two bodies in memory, not four. */
let looked = null, armsOf = 'hands';          // (armsOf: the file my first-person hands are made of)
function spare() {
  const ch = castKey(G.settings && G.settings.character), net = G.net, keep = new Set([looked || castKey(ch, (net && net.me && net.me.slot) || 0)]);
  for (const p of (net && net.mode !== 'solo' && net.peers) || []) keep.add(castKey(p.ch, p.slot));
  const stay = new Set([...keep].map((k) => (WEAR[k] || [k])[0]));
  for (const k of [ch, looked]) if (LOOKS[k]) stay.add(LOOKS[k].hands.file);
  stay.add(armsOf);
  for (const j of waiting) if (j.ch._dressJob === j) stay.add(j.file);
  for (const k of [...files.keys()]) if (CHOSEN.test(k) && !stay.has(k)) freeFile(k);
}
/** whoscreen.js: the cast.js key on the open card, or null when the chooser closes. */
export function lookAt(key) { looked = key; spare(); }

function provideAll() {
  if (started || !G.assets || !G.assets.provide) return;
  started = true;
  for (const g in GROUPS) {
    G.assets.provide(g, 'people', async (load) => {
      wanted.add(g);
      await Promise.all(GROUPS[g].filter((k) => !LATER.has(k)).map((k) => loadFile(k, load, k === 'dani' ? 3 : 2)));
    }, { critical: true });
    const later = GROUPS[g].filter((k) => LATER.has(k));
    if (later.length) G.assets.provide(g, 'people round the corner', (load) => behindCurtain(g, later, (k) => loadFile(k, load, 1.5)));
  }
  provideOwn();
  events.on('assets:release', (e) => { if (e && e.group) { wanted.delete(e.group); sweep(); } });
}
events.on('assets', provideAll);
/** Your own arms, and in third person your own body: before the others, and the night waits for them like for them. One pair of arms, not two. */
function provideOwn() {
  if (!started) return;
  G.assets.provide('core', 'yourself', async (load) => {
    const ch = castKey(G.settings && G.settings.character);
    if (ch === 'casey') return loadFile('hands', load, 2);
    const body = G.settings.thirdPerson ? loadFile(ch, load, 2.9) : null;
    if (!(await loadFile(LOOKS[ch].hands.file, load, 2.9))) await loadFile('hands', load, 3);       // (theirs did not come: the usual ones, in their colours)
    await body;
  }, { critical: true });
}
events.on('character', provideOwn);
/** Co-op: the others' files come while everybody waits in the lobby, so nobody has to change in front of you. */
events.on('net', () => {
  const net = G.net;
  if (!net || !G.assets) return;
  if (net.mode === 'solo') { spare(); return; }
  for (const p of net.peers || []) { const w = WEAR[castKey(p.ch, p.slot)]; if (w && !files.has(w[0])) loadFile(w[0], (q, o) => G.assets.load(q, o), 2); }
});

/** The makers' two (avatars.js): their files on request. → Promise<boolean> */
export function loadPerson(file, priority = 2) { return G.assets ? loadFile(WEAR[file] ? WEAR[file][0] : file, (p, o) => G.assets.load(p, o), priority).then((d) => !!d) : Promise.resolve(false); }

export function personReady(key) { const w = WEAR[key], f = w && files.get(w[0]); return !!(f && f.state === 'ready'); }

/* ============================================================================================ file format */

/** 'DGP2': the same file with every array sent as differences, one byte plane after another (a fifth smaller once zipped). */
function unfilter(buf) {
  const dv = new DataView(buf), n = dv.getUint32(4, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n)));
  const src = new Uint8Array(buf, 8 + n), body = new ArrayBuffer((h.size + 7) & ~3), out = new Uint8Array(body);
  let at = 0;
  for (const [off, cnt, c, w, delta] of h.s) {
    for (let i = 0; i < c; i++) {
      let last = 0;
      for (let k = 0; k < cnt; k++) {
        let v = 0;
        for (let b = 0; b < w; b++) v |= src[at + b * cnt + k] << (8 * b);
        if (delta) { if (w > 1) { v >>>= 0; v = (v >>> 1) ^ -(v & 1); } last = v = last + v; }
        const o = off + (k * c + i) * w;
        for (let b = 0; b < w; b++) out[o + b] = v >>> (8 * b);
      }
      at += cnt * w;
    }
  }
  return { h, body };
}

function parse(buf) {
  const dv = new DataView(buf);
  let packed = null;
  if (dv.getUint32(0, false) === 0x44475032) packed = unfilter(buf);
  if (!packed && dv.getUint32(0, false) !== 0x44475031) throw new Error('not a person file');       // 'DGP1'
  const n = packed ? 0 : dv.getUint32(4, true);
  const h = packed ? packed.h : JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n)));
  const base = packed ? 0 : 8 + n;
  if (packed) buf = packed.body;
  const out = { head: h, bones: h.bones, pos: h.pos, rot: h.rot, body: null, hair: null, lens: h.lens, lensr: h.lensr };
  for (const name in h.parts) {
    const p = h.parts[name], N = p.n;
    const q = new Uint16Array(buf, base + p.pos, N * 3), pos = new Float32Array(N * 3), k = p.size / 65535;
    for (let i = 0; i < N; i++) for (let c = 0; c < 3; c++) pos[i * 3 + c] = p.lo[c] + q[i * 3 + c] * k;
    const nn = new Int8Array(buf, base + p.nrm, N * 3), nrm = new Int8Array(N * 4);
    for (let i = 0; i < N; i++) for (let c = 0; c < 3; c++) nrm[i * 4 + c] = nn[i * 3 + c];
    const part = {
      n: N, nf: p.nf, pos,
      normal: new THREE.BufferAttribute(nrm, 4, true),
      uv: new THREE.BufferAttribute(new Uint16Array(buf, base + p.uv, N * 2).slice(), 2, true),
      skinIndex: new THREE.BufferAttribute(new Uint8Array(buf, base + p.si, N * 4).slice(), 4),
      skinWeight: new THREE.BufferAttribute(new Uint8Array(buf, base + p.sw, N * 4).slice(), 4, true),
      lods: p.lods.map((l) => ({ groups: l.groups, idx: N < 65536 ? new Uint16Array(buf, base + l.off, l.n).slice() : new Uint32Array(buf, base + l.off, l.n).slice() })),
      morphs: null, cache: new Map(), side: null,
      dispose() { this.cache.clear(); },
    };
    part.below = h.bones.map((b) => /^(th[LRM]|thigh|knee|foot|toe|sk)/.test(b) && !/^th[AB]/.test(b));
    if (p.nf) part.morphs = p.mo.map((o, i) => (o < 0 ? null : { k: p.ms[i] / 127, d: new Int8Array(buf, base + o, p.nf * 3).slice() }));
    out[name] = part;
  }
  return out;
}

/** The triangles of the parts that are worn, as one index buffer (shared by everybody dressed the same). */
function indexFor(part, lod, wear) {
  const l = part.lods[Math.min(lod, part.lods.length - 1)];
  const names = Object.keys(l.groups).filter((g) => g === 'main' || g === 'nobib' || wear.has(g));
  const cut = l.groups.legs && !wear.has('legs') && part.below;                 // in bed: nothing of what hangs from the legs either
  const key = lod + '|' + names.join(',') + (cut ? '|cut' : '');
  let a = part.cache.get(key);
  if (!a) {
    let n = 0;
    for (const g of names) n += l.groups[g][1];
    const out = new l.idx.constructor(n);
    let o = 0;
    for (const g of names) { const [s, c] = l.groups[g]; out.set(l.idx.subarray(s, s + c), o); o += c; }
    let use = out;
    if (cut) {
      const si = part.skinIndex.array, B = part.below;
      let m = 0;
      for (let i = 0; i < n; i += 3) if (!B[si[out[i] * 4]] && !B[si[out[i + 1] * 4]] && !B[si[out[i + 2] * 4]]) { out[m] = out[i]; out[m + 1] = out[i + 1]; out[m + 2] = out[i + 2]; m += 3; }
      use = out.slice(0, m);
    }
    a = new THREE.BufferAttribute(use, 1);
    part.cache.set(key, a);
  }
  return a;
}

/** The coat under the apron ('nobib'): how far each of its vertices moves in, toward the middle of the body. None at its edge, so nothing tears. */
function underApron(part) {
  if (part.under) return part.under;
  const inside = new Set(), rest = new Set(), rim = new Map(), P = part.pos, at = (i) => P[i * 3] + '|' + P[i * 3 + 1] + '|' + P[i * 3 + 2];
  for (const l of part.lods) for (const g in l.groups) { const [s, c] = l.groups[g]; for (let i = s; i < s + c; i++) { if (g === 'nobib') inside.add(l.idx[i]); else rest.add(at(l.idx[i])); } }
  for (const i of inside) { const k = at(i); if (rest.has(k)) rim.set(k, i); }
  const out = [];
  for (const i of inside) {
    if (i < part.nf || rim.has(at(i))) continue;
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    let near = 1;
    for (const j of rim.values()) near = Math.min(near, Math.hypot(P[j * 3] - x, P[j * 3 + 1] - y, P[j * 3 + 2] - z));
    const k = Math.min(0.03, near * 0.4) / Math.max(0.03, Math.hypot(x, z));
    out.push([i, x * k, z * k]);
  }
  return (part.under = out);
}
/** While the apron is worn that cloth lies a little further in: it cannot come through, and leaves no hole beside the apron when he bends. */
function tuckCoat(g, part, on) {
  const a = g.attributes.position, P = part.pos;
  if (a.array === P) return;                                    // (shared by everybody in this file; nobody with an apron has that)
  for (const [i, x, z] of underApron(part)) { a.array[i * 3] = P[i * 3] - (on ? x : 0); a.array[i * 3 + 2] = P[i * 3 + 2] - (on ? z : 0); }
  a.needsUpdate = true;
}

/* ============================================================================================== materials */

/** The darkest skins get more of the light that comes back off the room (fill): away from a lamp their faces were black shapes. A class, for the clones. */
const DARK_SKIN = { okoro: 0.6, casey_1: 1.1 };
/** Polished gold, and an eye that gives off light: for the files that have them (uGold), wherever their picture is that yellow or that white. The metal mirrors a dark room with two windows,
 *  drawn from the way the surface is turned, as bright as the light that falls on it and never quite black. In everybody's shader, so it is no program of its own. */
const GOLD = `
	if ( uGold > 2.5 ) {      // her long gloves, right before your eyes: dark leather keeps a sheen along its edges and from above, or the hands are black holes with fingers
		vec3 dgT = diffuseColor.rgb, dgE = ( reflectedLight.directDiffuse + reflectedLight.indirectDiffuse ) / max( dgT, vec3( 0.002 ) );
		float dgN = 1.0 - clamp( dot( normal, normalize( vViewPosition ) ), 0.0, 1.0 ), dgL = dot( dgE, vec3( 0.3, 0.6, 0.1 ) ), dgS = clamp( max( dgT.g, dgT.r * 0.5 ) / 0.0065, 0.4, 3.0 );      // dgS: painted folds and seams
		vec3 dgC = mix( mix( dgE, vec3( 0.92, 1.0, 1.10 ) * dgL, 0.6 ), vec3( 0.95, 0.07, 0.05 ) * dgL, smoothstep( 1.3, 2.4, dgT.r / max( dgT.g, 0.001 ) ) );      // (blood stays red)
		reflectedLight.directDiffuse += dgC / ( 1.0 + 24.0 * dgL ) * min( ( 0.13 + 0.62 * dgN * dgN + 0.17 * smoothstep( -0.2, 1.0, normal.y ) ) * dgS, 0.7 ) * ( 1.0 - smoothstep( 0.06, 0.16, dgT.r ) );
	} else if ( uGold > 1.5 ) {      // ANGELINA: her pale eye gives off a little light of its own (nothing else on her is that blue)
		vec3 dgT = diffuseColor.rgb;
		totalEmissiveRadiance += dgT * vec3( 0.55, 0.6, 0.6 ) * smoothstep( 0.03, 0.09, dgT.b ) * smoothstep( 3.0, 6.0, dgT.b / max( dgT.r, 0.003 ) );
	} else if ( uGold > 0.5 ) {
		vec3 dgC = diffuseColor.rgb;
		float dgM = ( 1.0 - smoothstep( 0.035, 0.10, dgC.b / max( dgC.r, 0.001 ) ) ) * smoothstep( 0.10, 0.20, dgC.g / max( dgC.r, 0.001 ) ) * smoothstep( 0.05, 0.14, dgC.r );
		float dgI = smoothstep( 0.62, 0.68, dgC.g / max( dgC.r, 0.001 ) ) * ( 1.0 - smoothstep( 0.16, 0.24, dgC.b / max( dgC.r, 0.001 ) ) ) * smoothstep( 0.4, 0.6, dgC.r );      // a golden eye is no metal
		dgM *= 1.0 - dgI;
		if ( dgM > 0.0 ) {
			vec3 dgV = normalize( vViewPosition ), dgR = reflect( - dgV, normal );
			float dgH = dgR.y * 0.82 - dgR.x * 0.58 + 0.10 * sin( dgR.x * 3.0 + dgR.z * 2.0 );      // a wide window above and to the left, a dim floor, a dark line between them
			float dgP = clamp( ( dgC.r - 0.25 ) / 0.75, 0.0, 1.0 );      // painted: bright along the backs of the fingers, deep in the creases and in the palm
			float dgA = 0.26 + 0.30 * ( 1.0 - smoothstep( -0.90, -0.20, dgH ) ) + 0.48 * smoothstep( 0.0, 0.55, dgH ), dgB = smoothstep( 0.60, 0.86, dgH ) * ( 0.35 + 0.65 * dgP );
			dgA *= 0.45 + 0.55 * smoothstep( 0.0, 0.35, dot( normal, dgV ) );
			float dgL = min( dot( reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3( 0.5, 0.4, 0.1 ) ) / max( 0.02, dot( dgC, vec3( 0.5, 0.4, 0.1 ) ) ), 1.0 );
			dgA = dgA * ( 0.68 + 0.47 * dgP ) + 0.30 * smoothstep( 0.72, 1.0, dgP );
			vec3 dgG = mix( mix( vec3( 0.034, 0.012, 0.0008 ), vec3( 0.52, 0.215, 0.007 ), smoothstep( 0.16, 0.66, dgA ) ), vec3( 1.20, 0.82, 0.17 ), smoothstep( 0.60, 0.98, dgA ) ) + vec3( 0.80, 0.68, 0.24 ) * dgB;      // dark brown in the creases, white-hot where a window shines in it
			reflectedLight.directDiffuse = mix( reflectedLight.directDiffuse, dgG * ( 0.035 + 1.20 * dgL ), dgM );
			reflectedLight.indirectDiffuse *= 1.0 - dgM;
			reflectedLight.directSpecular *= mix( vec3( 1.0 ), vec3( 2.2, 1.35, 0.35 ), dgM );
		}
		totalEmissiveRadiance += vec3( 0.95, 0.93, 0.86 ) * smoothstep( 0.86, 0.95, dgC.b ) + dgC * dgI * 0.42;
	}`;
const lifted = (Base) => class extends Base {
  copy(m) { super.copy(m); this.fill = m.fill; this.gold = m.gold; return this; }
  onBeforeCompile(sh) {
    sh.uniforms.uSkinFill = { value: this.fill || 0 }; sh.uniforms.uGold = { value: this.gold || 0 };
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uSkinFill;\nuniform float uGold;')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n\treflectedLight.indirectDiffuse *= 1.0 + uSkinFill * ( 1.0 - smoothstep( 0.10, 0.28, dot( diffuseColor.rgb, vec3( 0.3, 0.6, 0.1 ) ) ) );' + GOLD);
  }
  customProgramCacheKey() { return 'person-body'; }
};
const BodyLow = lifted(THREE.MeshLambertMaterial), BodyHigh = lifted(THREE.MeshStandardMaterial);
function bodyMaterial(map, normalMap, roughnessMap, low) {
  // emissiveMap from the start: the "far light" of actors.js sets one, and must not need another program
  const o = { map, emissiveMap: map, emissive: 0x000000 };
  const m = low ? new BodyLow(o)
    : new BodyHigh({ ...o, normalMap, roughnessMap, roughness: 1, metalness: 0 });
  if (!low) { m.normalScale.set(0.9, 0.9); m.color.setRGB(0.92, 0.98, 1.0); }
  else m.color.setRGB(0.84, 0.95, 1.0);                      // without the skin and cloth maps of the better tiers the ward's lamps burn everybody orange
  m.name = 'person';
  return m;
}
/** Hair takes the light of its outer side on both sides: the inside of a lock is not a black hole. (A class, so that clones keep it.) */
const thin = (Base) => class extends Base {
  onBeforeCompile(sh) {
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'))
      // and it shines strand by strand, not like a cap: the gaps between the strands stay dull
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
	#ifdef STANDARD
		float dgStrand = dot( diffuseColor.rgb, vec3( 1.0 ) ) / max( 0.02, dot( texture2D( map, vMapUv, 5.0 ).rgb, vec3( 1.0 ) ) );
		reflectedLight.directSpecular *= clamp( dgStrand * dgStrand * 0.55, 0.0, 1.6 );
	#endif`);
  }
  customProgramCacheKey() { return 'person-hair'; }
};
const HairLow = thin(THREE.MeshLambertMaterial), HairHigh = thin(THREE.MeshStandardMaterial);
function hairMaterial(map, low) {
  const o = { map, emissiveMap: map, emissive: 0x000000, alphaTest: low ? 0.40 : 0.32, side: THREE.DoubleSide };
  const m = low ? new HairLow(o) : new HairHigh({ ...o, roughness: 0.62, metalness: 0, alphaToCoverage: true });       // (soft ends where the picture has several samples a pixel)
  m.name = 'person_hair';
  return m;
}
function materialsFor(data) {
  data.matBody = bodyMaterial(data.map, data.normalMap, data.roughnessMap, data.low);
  data.matBody.fill = DARK_SKIN[data.file]; data.matBody.gold = /^(hands_)?tendha$/.test(data.file) ? 1 : data.file === 'angelina' ? 2 : data.file === 'hands_angelina' ? 3 : 0;
  data.matHair = data.hairMap ? hairMaterial(data.hairMap, data.low) : null;
  if (data.matHair && !data.low && /^(tendha|lala|angelina)$/.test(data.file)) data.matHair.roughness = 0.88;      // their dark hair went grey under the ceiling lamps
}

/** Tiny stand-ins with the same materials, so that their programs exist before the menu shows. */
let warmed = false;
export function initPeople() {
  provideAll();
  if (warmed || !G.warmupSet) return;
  warmed = true;
  const low = tier() === 'low', px = (r, g, b, srgb) => {
    const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1); t.needsUpdate = true;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const c = px(128, 128, 128, true), n = px(128, 128, 255, false), r = px(0, 200, 0, false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 0.001, 0, 0, 0, 0.001, 0]), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array([0, 0, 127, 0, 0, 0, 127, 0, 0, 0, 127, 0]), 4, true));
  g.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(6), 2, true));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array(12), 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(new Uint8Array([255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0]), 4, true));
  for (const m of [bodyMaterial(c, n, r, low), hairMaterial(c, low)]) {
    const bone = new THREE.Object3D(), mesh = new THREE.SkinnedMesh(g, m);
    mesh.add(bone); mesh.bind(new THREE.Skeleton([bone]), new THREE.Matrix4());
    mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true;
    G.warmupSet.add(mesh);
  }
  // blankets, sheets and the newspaper (cast.js): cloth seen from both sides
  const o = { map: c, side: THREE.DoubleSide }, cloth = new THREE.Mesh(g, low ? new THREE.MeshLambertMaterial(o) : new THREE.MeshStandardMaterial({ ...o, roughness: 0.95, metalness: 0 }));
  cloth.frustumCulled = false; cloth.receiveShadow = true;
  G.warmupSet.add(cloth);
  contacts.init();
}

/* ================================================================================================== hands */

// curl per finger [near, far] for index, middle, ring, little; then the thumb [near, far, across]
export const CURL = {
  relax: [0.22, 0.42, 0.30, 0.48, 0.36, 0.52, 0.40, 0.55, -0.12, -0.22, 0.10],
  flat: [0.02, 0.06, 0.02, 0.06, 0.03, 0.07, 0.04, 0.08, 0.0, -0.05, 0.0],
  open: [-0.08, 0.12, -0.04, 0.14, 0.0, 0.16, 0.02, 0.18, 0.15, -0.05, -0.1],
  grip: [1.05, 1.35, 1.15, 1.40, 1.20, 1.42, 1.22, 1.42, -0.50, -0.70, 0.40],
  loose: [0.70, 1.00, 0.78, 1.02, 0.84, 1.05, 0.90, 1.05, -0.30, -0.50, 0.30],
  point: [0.02, 0.05, 1.20, 1.45, 1.25, 1.45, 1.28, 1.45, -0.55, -0.75, 0.40],
  pinch: [0.62, 0.72, 0.70, 0.75, 0.55, 0.65, 0.50, 0.60, -0.30, -0.35, 0.35],
  cup: [0.75, 0.80, 0.80, 0.82, 0.86, 0.84, 0.92, 0.86, -0.20, -0.25, 0.40],
  fist: [1.35, 1.5, 1.4, 1.5, 1.42, 1.5, 1.45, 1.5, -0.60, -0.80, 0.40],
  plate: [-0.05, 0.08, -0.05, 0.08, -0.03, 0.10, 0.0, 0.12, -0.35, -0.25, 0.75],
  held: [0.28, 0.40, 0.30, 0.42, 0.34, 0.46, 0.40, 0.50, 0.15, -0.05, -0.10],
  claw: [0.45, 0.75, 0.42, 0.78, 0.45, 0.80, 0.50, 0.80, -0.10, -0.40, 0.2],
};
/* The players' own hands (their files have a third joint per finger: ..C). The fingers lie straight and side by side in the file, so these are the real angles of the joints:
   [knuckle, middle joint] for index, middle, ring, little; the thumb [root, joint, across the palm]; how far the fingers spread. The last joint follows the middle one. */
export const FINGERSET = {
  relax: [0.24, 0.32, 0.32, 0.40, 0.40, 0.46, 0.48, 0.50, 0.06, 0.22, 0.02, 0],
  flat: [0.03, 0.03, 0.03, 0.03, 0.04, 0.04, 0.05, 0.05, -0.02, 0.05, -0.05, 0.02],
  open: [-0.06, 0.08, -0.02, 0.10, 0.02, 0.13, 0.05, 0.16, -0.18, 0, -0.10, 0.15],
  grip: [1.02, 1.15, 1.10, 1.20, 1.16, 1.22, 1.20, 1.22, 0.29, 0.28, 0.13, 0],
  loose: [0.62, 0.80, 0.72, 0.86, 0.80, 0.90, 0.88, 0.90, 0.12, 0.25, -0.05, 0],
  point: [0, 0.04, 1.35, 1.55, 1.40, 1.55, 1.42, 1.50, 0.29, 0.52, -0.03, 0],
  pinch: [0.68, 1.02, 0.78, 1.00, 0.62, 0.70, 0.50, 0.58, 0.38, 0.03, 0.02, 0],
  cup: [0.52, 0.60, 0.58, 0.64, 0.64, 0.66, 0.70, 0.68, 0, 0.42, 0.02, 0],
  fist: [1.45, 1.62, 1.48, 1.64, 1.50, 1.62, 1.52, 1.55, 0.18, 0.67, -0.02, 0],
  plate: [-0.05, 0.08, -0.05, 0.08, -0.03, 0.10, 0, 0.12, -0.05, 0.10, 0.30, 0.12],
  held: [0.22, 0.30, 0.27, 0.34, 0.33, 0.38, 0.40, 0.42, -0.08, 0.10, -0.05, 0.02],
  claw: [0.28, 0.66, 0.28, 0.70, 0.32, 0.72, 0.38, 0.70, 0.05, 0.40, 0.05, 0.07],
  snap: [0.40, 0.80, 0.88, 1.05, 1.30, 1.45, 1.35, 1.45, 0.50, 0.22, 0.03, 0],
  gun: [0, 0.03, 1.40, 1.55, 1.42, 1.55, 1.45, 1.50, -0.35, -0.05, -0.25, 0],
  two: [0.02, 0.05, 0.02, 0.05, 1.40, 1.55, 1.42, 1.50, 0.53, 0.50, -0.10, 0.20],
  thumb: [1.45, 1.62, 1.48, 1.64, 1.50, 1.62, 1.52, 1.55, -0.80, -0.15, -0.30, 0],
  heart: [0.70, 0.95, 0.74, 0.97, 0.80, 1.00, 0.88, 1.02, -0.20, 0.05, 0.85, 0],
};
const ANIM_HANDS = {        // [left, right]
  push: ['grip', 'grip'], drag: ['grip', 'grip'], mop: ['grip', 'grip'], phone: ['relax', 'grip'], stab: ['grip', 'grip'],
  work_bent: ['open', 'pinch'], reach: ['relax', 'open'], wave: ['relax', 'open'], point: ['relax', 'point'], beckon: ['relax', 'relax'],
  type: ['claw', 'claw'], cower: ['claw', 'claw'], carry: ['cup', 'cup'], creep: ['claw', 'claw'], run: ['loose', 'loose'],
  sit: ['relax', 'relax'], lie: ['relax', 'relax'], lie_struggle: ['fist', 'fist'], stand_stare: ['relax', 'relax'],
  comb_hair: ['relax', 'pinch'], offer_palm: ['relax', 'open'], hold_hand: ['cup', 'cup'], unpick_fingers: ['pinch', 'pinch'],
  take_pulse: ['cup', 'pinch'], tuck_hair: ['relax', 'pinch'], hold_badge: ['relax', 'pinch'], hand_on_shoulder: ['relax', 'claw'],
  change_bulb: ['cup', 'cup'], tuck_blanket: ['pinch', 'pinch'], nurse_lean: ['flat', 'flat'], lean_wall: ['relax', 'relax'],
};
const FINGERS = ['in', 'mi', 'ri', 'pi'];

/* =================================================================================================== face */

const M = { blink: 0, open: 1, oo: 2, smile: 3, sad: 4, browUp: 5, browDown: 6, squint: 7 };
export const FACES = {
  neutral: { browUp: 0.20, sad: 0.10, smile: 0.08 }, smile: { smile: 0.95, squint: 0.30, browUp: 0.35 }, warm: { smile: 0.62, squint: 0.16, browUp: 0.45, sad: 0.10 },
  sad: { sad: 0.62, browUp: 0.75 }, cry: { sad: 0.9, browUp: 1, squint: 0.22, blink: 0.12, open: 0.12 }, fear: { browUp: 0.95, open: 0.22, blink: -0.22, sad: 0.2 },
  stern: { browDown: 1.15, sad: 0.30, squint: 0.28 }, sorry: { browUp: 0.7, sad: 0.32, smile: 0.08 }, asleep: { blink: 1, open: 0.05 },
  terror: { browUp: 1.6, sad: 0.35, open: 0.46, blink: -0.3 },      // held close, in bad light: it has to read through glasses
  slack: { slack: 1, open: 0.05 }, tendha: { smile: 0.05, browUp: 0.05 }, lala: { smile: -0.22, browDown: 0.10 }, angelina: { smile: 0.22, squint: 0.12, browUp: 0.08 },
};
const FACE_KEYS = [...Object.keys(M), 'slack', 'wink'];          // (wink: the lid of the right eye alone)

/* =================================================================================================== body */

/** How far relaxed shoulders hang below and inside the pose the skin was fitted in (parts of the body's length). TENDHA carries his broad and straight, LALA square. */
const SHOULDERS = { all: [0.028, 0.014], tendha: [0.021, 0.006], lala: [0.022, 0.008] };
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _qi = new THREE.Quaternion(), _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4();
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), AX = new THREE.Vector3(1, 0, 0), AY = new THREE.Vector3(0, 1, 0), AZ = new THREE.Vector3(0, 0, 1);
const HELPER_PARENT = (n) => {
  const s = n.slice(-1);
  if (n.startsWith('shMid')) return 'chest';
  if (n.startsWith('foreTw')) return 'shoulder' + s;
  if (n.startsWith('thMid') || n.startsWith('sk')) return 'hips';
  if (n.startsWith('toe')) return 'foot' + s;
  if (n.startsWith('eye') || n.startsWith('hr')) return 'head';
  if (/^(th|in|mi|ri|pi)A/.test(n)) return 'hand' + s;
  if (/^(th|in|mi|ri|pi)B/.test(n)) return n.slice(0, 2) + 'A' + s;
  if (/^(th|in|mi|ri|pi)C/.test(n)) return n.slice(0, 2) + 'B' + s;
  return null;
};

function restMatrix(data, i, out) {
  const r = data.rot[i], p = data.pos;
  return out.set(r[0], r[1], r[2], p[i * 3], r[3], r[4], r[5], p[i * 3 + 1], r[6], r[7], r[8], p[i * 3 + 2], 0, 0, 0, 1);
}

/** Bone list for a skeleton: the game's own pivots, plus helpers (fingers, eyes, half-turned joints, hanging cloth). */
function rig(data, own, holder) {
  const bones = [], inv = [], extra = {}, rest = {};
  data.bones.forEach((n, i) => {
    let b = own[n];
    restMatrix(data, i, _m);
    inv.push(new THREE.Matrix4().copy(_m).invert());
    if (!b) {
      const pn = HELPER_PARENT(n), pi = data.bones.indexOf(pn), parent = own[pn] || extra[pn] || holder;
      b = new THREE.Object3D(); b.name = n;
      if (pi >= 0) _m.premultiply(restMatrix(data, pi, _m2).invert());
      _m.decompose(b.position, b.quaternion, _v);
      if (n.startsWith('foreTw')) { b.position.copy(own['elbow' + n.slice(-1)].position); b.quaternion.identity(); }
      rest[n] = b.quaternion.clone();
      parent.add(b);
      extra[n] = b;
    } else if (/^(shoulder|elbow|hand)/.test(n)) {
      const pn = { s: 'chest', e: 'shoulder' + n.slice(-1), h: 'elbow' + n.slice(-1) }[n[0]];
      _m.premultiply(restMatrix(data, data.bones.indexOf(pn), _m2).invert());
      rest[n] = new THREE.Quaternion().setFromRotationMatrix(_m);
    }
    bones.push(b);
  });
  return { bones, inv, extra, rest };
}

function geometryFor(part) {
  const g = new THREE.BufferGeometry();
  const pos = new THREE.BufferAttribute(part.nf ? part.pos.slice() : part.pos, 3);
  if (part.nf) pos.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('position', pos);
  g.setAttribute('normal', part.normal); g.setAttribute('uv', part.uv);
  g.setAttribute('skinIndex', part.skinIndex); g.setAttribute('skinWeight', part.skinWeight);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.5);
  g.boundingBox = new THREE.Box3(new THREE.Vector3(-0.7, 0, -0.9), new THREE.Vector3(0.7, 2, 0.9));
  return g;
}
/** Shared buffers must outlive one person's geometry. */
function dropGeometry(g, part) {
  for (const n of ['normal', 'uv', 'skinIndex', 'skinWeight']) g.deleteAttribute(n);
  if (!part.nf) g.deleteAttribute('position');
  g.setIndex(null);
  g.dispose();
}

const bloodCanvases = new Map();        // file|level → texture (an evening has a handful at most)
function bloodMap(data, level) {
  const key = data.file + '|' + level;
  let t = bloodCanvases.get(key);
  if (t) return t;
  try {
    const S = data.low ? 512 : 1024, cv = document.createElement('canvas'); cv.width = cv.height = S;
    const g = cv.getContext('2d', { willReadFrequently: true });
    g.drawImage(data.colorImage, 0, 0, S, S);
    const mc = document.createElement('canvas'); mc.width = mc.height = S;
    const mg = mc.getContext('2d', { willReadFrequently: true });
    mg.imageSmoothingQuality = 'high'; mg.drawImage(data.bloodMask, 0, 0, S, S);
    const im = g.getImageData(0, 0, S, S), a = im.data, b = mg.getImageData(0, 0, S, S).data;
    const cut = lerp(0.80, 0.24, (level - 1) / 4);
    for (let i = 0; i < a.length; i += 4) {
      const v = b[i] / 255, e = clamp01((v - cut) / 0.05);
      if (e <= 0) continue;
      const deep = clamp01((v - cut) / 0.28), k = e * (0.80 + 0.18 * deep);
      const l = 0.55 + 0.45 * (a[i] + a[i + 1] + a[i + 2]) / 600;
      a[i] = lerp(a[i], lerp(112, 58, deep) * l, k); a[i + 1] = lerp(a[i + 1], lerp(14, 5, deep) * l, k); a[i + 2] = lerp(a[i + 2], lerp(12, 6, deep) * l, k);
    }
    g.putImageData(im, 0, 0);
    t = texture(cv, true, 'blood:' + key);
  } catch (err) { t = data.map; }
  bloodCanvases.set(key, t);
  if (bloodCanvases.size > 6) { const k = bloodCanvases.keys().next().value; const o = bloodCanvases.get(k); bloodCanvases.delete(k); if (o !== data.map && !o.inUse) o.dispose(); }
  return t;
}

class Body {
  constructor(ch, data, wear) {
    this.ch = ch; this.data = data; this.wear = new Set(wear);
    const R = rig(data, ch.bones, ch.group);
    // relaxed shoulders hang lower and closer than where the skin was fitted, with the arms held out
    if (!ch._shoulders) {
      ch._shoulders = true;
      const m = ch.m, [dy, dx] = SHOULDERS[data.file] || SHOULDERS.all; m.shY -= dy * m.k; m.shX -= dx * m.k; m.abd = 0.05;
      ch.bones.shoulderL.position.set(-m.shX, m.shY, 0); ch.bones.shoulderR.position.set(m.shX, m.shY, 0);
    }
    for (const S of ['L', 'R']) R.extra['shMid' + S].position.copy(ch.bones['shoulder' + S].position);
    this.x = R.extra; this.rest = R.rest;
    this.skeleton = new THREE.Skeleton(R.bones, R.inv);
    this.blinked = 0; this.short = data.file.startsWith('casey'); this.skirt = data.file === 'angelina'; this.long = /^(gideon|aggie_coat|newstarter|edie|okoro|unknown)$/.test(data.file); this.lod = -1; this.face = new Float32Array(FACE_KEYS.length); this.faceTo = new Float32Array(FACE_KEYS.length); this.faceRate = 3;
    this.w = new Float32Array(8); this.last = new Float32Array(10).fill(-9);
    this.blinkAt = 1 + Math.random() * 3; this.blinkT = -1; this.t = Math.random() * 100;
    this.eyeY = 0; this.eyeP = 0; this.sacY = 0; this.sacP = 0; this.sacAt = 0; this.mouth = 0; this.mouthTo = 0; this.oo = 0;
    this.curl = { L: new Float32Array(12), R: new Float32Array(12) }; this.curl.L.set(posesOf(this.x).relax); this.curl.R.set(this.curl.L); this.handSet = { L: null, R: null };
    this.breath = 0; this.kind = [];
    const make = (part, mat, name) => {
      const g = geometryFor(part), mesh = new THREE.SkinnedMesh(g, mat);
      mesh.name = name; mesh.frustumCulled = true;
      mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.85, 0), 1.55);
      mesh.boundingBox = g.boundingBox;
      mesh.raycast = () => {};
      mesh.matrixAutoUpdate = false;
      mesh.receiveShadow = true;
      ch.group.add(mesh);
      mesh.bind(this.skeleton, new THREE.Matrix4());
      return mesh;
    };
    this.mesh = make(data.body, data.matBody.clone(), 'person'); this.mesh.castShadow = true;
    this.hair = data.hair ? make(data.hair, data.matHair.clone(), 'person_hair') : null;
    this.mats = this.hair ? [this.mesh.material, this.hair.material] : [this.mesh.material];
    if (this.hair) this.hair.castShadow = false;
    const self = this;
    // the pose is final only now: scripts bend arms after the animation has been written
    this.mesh.updateMatrixWorld = function (force) { if (ch.group.visible) self.follow(); THREE.SkinnedMesh.prototype.updateMatrixWorld.call(this, force); };
    this.setLod(HI);
  }
  setLod(l) {
    if (l === this.lod) return;
    this.lod = l; this.redress();
  }
  redress() {
    const body = this.data.body, apron = this.wear.has('apron');
    this.mesh.geometry.setIndex(indexFor(body, this.lod, this.wear));
    this.ch.m.abd = apron ? 0.19 : this.data.file === 'lala' ? 0.15 : 0.05;                         // the skirt of the apron stands out: his hands hang beside it, not in it
    if (apron !== !!this.tucked && body.lods[0].groups.nobib) { this.tucked = apron; tuckCoat(this.mesh.geometry, body, apron); }
    if (this.hair) this.hair.geometry.setIndex(indexFor(this.data.hair, this.lod, this.wear));
  }
  /** Put a part on or take it off: 'mask_up', 'mask_chin', 'apron', 'gloves', 'bare', 'legs'. */
  setPart(name, on) {
    if (this.wear.has(name) === !!on) return;
    if (on) this.wear.add(name); else this.wear.delete(name);
    this.redress();
  }
  setBlood(level) {
    if (!this.data.bloodMask) return;
    level = Math.round(level);
    if (level === (this.blood || 0)) return;
    this.blood = level;
    const t = level > 0 ? bloodMap(this.data, level) : this.data.map;
    t.inUse = true;
    for (const m of [this.mats[0], this.mesh.material]) { m.map = t; m.emissiveMap = t; }      // (actors.js may have lent it a copy)
  }
  ownMaterials() { this.mesh.material = this.mats[0]; if (this.hair) this.hair.material = this.mats[1]; }
  setFace(name, k, fade) {
    let base = String(name || 'neutral'), side = 1;
    const m = /^slack\((left|right)\)$/.exec(base);
    if (m) { base = 'slack'; side = m[1] === 'left' ? -1 : 1; }
    const F = FACES[base] || FACES.neutral;
    this.slackSide = base === 'slack' ? side : (this.slackSide || 1);
    FACE_KEYS.forEach((key, i) => { this.faceTo[i] = (F[key] || 0) * k; });
    if (this.ch.slack) { this.faceTo[8] = Math.max(this.faceTo[8], this.ch.slack); this.slackSide = this.ch.slackSide || -1; }
    this.faceName = base;
    this.faceRate = fade > 0.01 ? 1 / fade : 1e6;
    if (!(fade > 0.01)) this.face.set(this.faceTo);
  }

  /** The face, the eyes, the fingers: once per frame. */
  tick(dt) {
    const ch = this.ch, F = this.face, T = this.faceTo;
    this.t += dt;
    const cam = G.camera;
    let dist = 0;
    if (cam) { _v.setFromMatrixPosition(cam.matrixWorld); _w.setFromMatrixPosition(ch.group.matrixWorld); dist = _v.distanceTo(_w); }
    const far = this.data.low ? 8.5 : 12.5;                       // (on a phone he is 70 pixels tall there)
    this.setLod(dist > (this.lod === FAR ? far - 1.5 : far) ? FAR : HI);
    const mv = Math.min(1, dt * this.faceRate * 1.6);
    for (let i = 0; i < F.length; i++) F[i] += (T[i] - F[i]) * mv;
    // breathing lifts the ribs (vent: the machine does it, through _chest)
    const br = ch._chest && ch._chestZ ? ch._chest.scale.z / ch._chestZ - 1 : 0;
    ch.bones.chest.scale.set(1 + br * 0.18, 1, 1 + br * 0.75);
    this.fingers(dt);
    if (dist > 14) { this.lids(0); return; }

    /* ---- eyes: they arrive before the head does ---- */
    let ty = 0, tp = 0, held = false;
    if (this.aim && F[0] < 0.6) { ty = this.aim.y; tp = this.aim.p; held = true; }
    if (this.t > this.sacAt) {           // the small jumps every living eye makes
      const wide = held ? 0.035 : 0.16;
      this.sacAt = this.t + (held ? 0.5 + Math.random() * 1.6 : 0.8 + Math.random() * 2.8);
      this.sacY = (Math.random() * 2 - 1) * wide; this.sacP = (Math.random() * 2 - 1) * wide * 0.5 - (held ? 0 : 0.03);
      if (!held && Math.random() < 0.3 && this.blinkT < 0 && this.t - this.blinked > 2) this.blinkAt = this.t;
    }
    const dead = ch.anim === 'lie_dead' || ch.anim === 'slump' || this.faceName === 'slack';
    const s = dt > 0 ? 1 - Math.exp(-38 * dt) : 1;
    this.eyeY += (ty + (dead ? 0 : this.sacY) - this.eyeY) * s; this.eyeP += (tp + (dead ? 0 : this.sacP) - this.eyeP) * s;
    for (const n of ['eyeL', 'eyeR']) this.x[n].quaternion.setFromAxisAngle(AY, this.eyeY).multiply(_q.setFromAxisAngle(AX, this.eyeP));

    /* ---- lids ---- */
    let shut = 0;
    if (!dead && F[0] < 0.7) {
      if (this.blinkT < 0 && this.t >= this.blinkAt) { this.blinkT = 0; }
      if (this.blinkT >= 0) {
        this.blinkT += dt;
        const u = this.blinkT;
        shut = u < 0.06 ? u / 0.06 : u < 0.10 ? 1 : 1 - (u - 0.10) / 0.12;
        if (u >= 0.22) { this.blinkT = -1; shut = 0; this.blinkAt = this.t + (Math.random() < 0.08 ? 0.25 : 2 + Math.random() * 4); this.blinked = this.t; }
      }
    }
    /* ---- mouth ---- */
    this.mouth += (this.mouthTo - this.mouth) * (1 - Math.exp(-(this.mouthTo > this.mouth ? 34 : 22) * dt));
    if (this.mouthTo > 0.04) this.oo = 0.5 + 0.5 * Math.sin(this.t * 9.7 + 2 * Math.sin(this.t * 4.3));
    this.lids(shut);
  }
  lids(shut) {
    const F = this.face, w = this.w, sp = this.mouth;
    for (let i = 0; i < 8; i++) w[i] = F[i];
    const look = clamp(-this.eyeP * 0.9, -0.12, 0.38);
    w[0] = clamp(Math.max(F[0] + look * (1 - clamp01(F[0])), shut * 1.02), -0.3, 1.02);
    w[1] = clamp(F[1] + sp * (0.62 - 0.22 * this.oo) - (this.data.low ? 0.07 : 0.02), -0.07, 0.85);
    w[2] = F[2] + sp * this.oo * 0.55;
    w[3] = F[3] * (1 - 0.35 * sp); w[4] = F[4] * (1 - 0.4 * sp);
    w[5] += sp * 0.10;
    if (this.data.file === 'lala') w[7] = Math.min(w[7], 0.16);           // narrower than that, her drawn upper lid breaks into pieces
    this.morph(w, F[8], Math.min(F[9], 1.02 - w[0]));
  }
  morph(w, slack, wink) {
    const L = this.last;
    let d = Math.max(Math.abs(slack - L[8]), Math.abs(wink - L[9]));
    for (let i = 0; i < 8; i++) d = Math.max(d, Math.abs(w[i] - L[i]));
    if (d < 0.004) return;
    L.set(w); L[8] = slack; L[9] = wink;
    apply(this.mesh.geometry.attributes.position, this.data.body, w, slack, this.slackSide, wink);
    if (this.hair) apply(this.hair.geometry.attributes.position, this.data.hair, w, slack, this.slackSide, wink);
  }
  fingers(dt) {
    const ch = this.ch, k = 1 - Math.exp(-9 * dt), A = ANIM_HANDS[ch.anim], P = posesOf(this.x);
    for (const S of ['L', 'R']) {
      const sock = ch.sockets['hand' + S];
      let name = this.handSet[S];
      if (!name) {
        let held = null;
        for (const c of sock.children) if (c.visible) { held = c; break; }
        name = held ? (held.name === 'pad' || held.name === 'paper' || held.userData?.type === 'clipboard' ? 'pinch' : 'grip') : A ? A[S === 'L' ? 0 : 1] : 'relax';
      }
      const to = Array.isArray(name) ? name : P[name] || P.relax, c = this.curl[S], n = name === 'relax' ? 0.04 : 0.015;
      for (let i = 0; i < 12; i++) c[i] += ((to[i] || 0) + (i > 10 ? 0 : n) * Math.sin(this.t * 0.7 + i * 1.7 + ch.seed) - c[i]) * k;
      curlHand(this.x, this.rest, S, c);
    }
  }
  /** Joints between joints, and cloth that hangs: read from the final pose. */
  follow() {
    const b = this.ch.bones, x = this.x, r = this.rest;
    for (const S of ['L', 'R']) {
      half(x['shMid' + S].quaternion, b['shoulder' + S].quaternion, r['shoulder' + S], 0.5);
      swing(x['foreTw' + S].quaternion, b['elbow' + S].quaternion, 0.25);
      x['thMid' + S].quaternion.identity().slerp(b['thigh' + S].quaternion, 0.5);
      // the toes stay on the floor while the heel comes up
      const f = b['foot' + S];
      _v.set(0, 0, -1).applyQuaternion(f.getWorldQuaternion(_q));
      const up = _v.y; _w.setFromMatrixPosition(f.matrixWorld); _v.setFromMatrixPosition(this.ch.group.matrixWorld);
      const low = 1 - sst(0.16, 0.30, _w.y - _v.y);
      x['toe' + S].rotation.x = clamp(Math.asin(clamp(-up, -1, 1)), 0, 0.95) * low;
    }
    if (this.skirt) {
      // ANGELINA's short skirt: its four bones hang from the hip joints. In front never behind a thigh, at the back never before it, sideways with the leg; the other leg pulls it along a little
      const L = b.thighL, R = b.thighR, l = pitch(L), rl = Math.asin(clamp(_v.x, -1, 1)), r_ = pitch(R), rr = Math.asin(clamp(_v.x, -1, 1));
      const lead = (a, o) => Math.min(a + 0.40, Math.max(a, o * 0.5)) + 0.03 - 0.11 * sst(0.6, 1.4, a), lag = (a, o) => Math.max(a - 0.10 - 0.20 * (1 - sst(0, 0.5, a)), Math.min(a, o * 0.5));
      x.skFL.rotation.set(lead(l, r_), 0, rl); x.skFR.rotation.set(lead(r_, l), 0, rr); x.skBL.rotation.set(lag(l, r_), 0, rl); x.skBR.rotation.set(lag(r_, l), 0, rr);
    } else if (this.ch._swing) {
      // hanging cloth: in front it lies on the thigh or falls straight, whichever is further forward; behind, the other way round
      const g = hangs(b.hips), l = pitch(b.thighL), r = pitch(b.thighR), top = Math.max(l, r);
      // seated: the back goes under them, not through the chair; and the front lies on the lap, not in it
      const under = this.long ? sst(0.9, 1.4, top) : 0, lap = 0.03 + (this.long ? 0.10 : 0.05) * sst(0.6, 1.3, top), seat = 0.10;
      x.skFL.rotation.x = clamp(Math.max(g, l, r * 0.5) + lap, 0, 1.8); x.skFR.rotation.x = clamp(Math.max(g, r, l * 0.5) + lap, 0, 1.8);
      // a short tunic does not go up with a lifted knee (it would fold into the belly and tear): the thigh comes out under it. Walking stays as it is.
      if (this.short) { const k = sst(0.45, 0.75, top), L = x.skFL.rotation, R = x.skFR.rotation; if (L.x > 0.3) L.x = lerp(L.x, 0.3, k); if (R.x > 0.3) R.x = lerp(R.x, 0.3, k); }
      x.skBL.rotation.x = clamp(lerp(Math.min(g, l, r * 0.5 + g * 0.5), l - seat, under), -1.3, 1.75);
      x.skBR.rotation.x = clamp(lerp(Math.min(g, r, l * 0.5 + g * 0.5), r - seat, under), -1.3, 1.75);
    }
    if (x.hrB) this.hairHangs(b.head, b.chest || b.spine);
    // where the eyes have to turn, seen from the head as it finally is
    const g = this.ch._gazePoint ? this.ch._gazePoint() : null, head = b.head;
    this.aim = null;
    if (g) {
      _v.copy(g).applyMatrix4(_m.copy(head.matrixWorld).invert());
      const e = x.eyeL.position, dy = _v.y - e.y, dz = -(_v.z - e.z), dx = _v.x;
      const yaw = Math.atan2(-dx, dz), pit = Math.atan2(dy, Math.hypot(dx, dz));
      if (Math.abs(yaw) < 1.9) this.aim = { y: clamp(yaw, -0.52, 0.52), p: clamp(pit, -0.40, 0.30) };
    }
    if (this.arcs) this.arcs();
    for (const n of MOVED) if (x[n]) x[n].updateMatrixWorld(true);        // they were visited before their joint had its final turn
  }
  /** Long hair: it hangs straight down whatever the head does, a little late, and never through the neck. On a pillow it falls back onto it. */
  hairHangs(head, back) {
    const x = this.x, dt = clamp(this.t - (this.hairT ?? this.t - 1), 0, 0.05), S = this.hang || (this.hang = { hrL: [0, 0, 0, 0], hrR: [0, 0, 0, 0], hrB: [0, 0, 0, 0] });
    const first = this.hairT == null || this.t - this.hairT > 0.4;   // new, or not drawn for a while: already settled
    this.hairT = this.t;
    _v.set(0, -1, 0).applyQuaternion(head.getWorldQuaternion(_q).invert());
    const held = /^lie/.test(this.ch.anim || '') || _v.z > 0.75, fore = held ? -0.8 : Math.atan2(-_v.z, -_v.y), side = held ? 0 : Math.atan2(_v.x, Math.hypot(_v.y, _v.z));
    // bowed over, the hair behind lies along the back and does not stand off it
    _v.set(0, -1, 0).applyQuaternion(back.getWorldQuaternion(_q2)).applyQuaternion(_q);
    const lies = held ? 0.12 : clamp(Math.atan2(-_v.z, -_v.y) - 0.1, 0.12, 1.2);
    for (const n in S) {
      const h = S[n], b = n === 'hrB';
      const tx = b ? (held ? 0 : clamp(fore, -1, lies)) : clamp(fore, held ? -0.8 : -0.5, 1.25), tz = b ? clamp(side, -0.5, 0.5) : n === 'hrL' ? clamp(side, -0.9, 0.12) : clamp(side, -0.12, 0.9);
      if (first) { h[0] = tx; h[2] = tz; h[1] = h[3] = 0; }
      h[1] += ((tx - h[0]) * 70 - h[1] * 10) * dt; h[0] += h[1] * dt;
      h[3] += ((tz - h[2]) * 70 - h[3] * 10) * dt; h[2] += h[3] * dt;
      x[n].quaternion.setFromAxisAngle(AX, h[0]).multiply(_q2.setFromAxisAngle(AZ, h[2]));
    }
  }
  dispose() {
    dropGeometry(this.mesh.geometry, this.data.body); if (this.hair) dropGeometry(this.hair.geometry, this.data.hair);
    this.skeleton.dispose(); for (const m of this.mats) m.dispose();
    this.mesh.removeFromParent(); if (this.hair) this.hair.removeFromParent();
    const f = files.get(this.data.file); if (f) { f.users--; if (f.users <= 0) sweep(); }
  }
}

function apply(attr, part, w, slack, side, wink) {
  if (!part.nf || !part.morphs) return;
  const a = attr.array, p = part.pos, n = part.nf * 3;
  for (let i = 0; i < n; i++) a[i] = p[i];
  for (let m = 0; m < 8; m++) {
    const s = part.morphs[m], k = s ? w[m] * s.k : 0;
    if (!s || Math.abs(w[m]) < 0.002) continue;
    const d = s.d;
    for (let i = 0; i < n; i++) a[i] += d[i] * k;
  }
  const lid = part.morphs[M.blink]; if (wink > 0.01 && lid) for (let i = 0; i < n; i += 3) if (p[i] > 0) for (let c = i; c < i + 3; c++) a[c] += lid.d[c] * lid.k * wink;
  if (slack > 0.01) {                       // one side of the face hangs: the corner of the mouth, the lid, the brow
    const sd = part.morphs[M.sad], bl = part.morphs[M.blink], br = part.morphs[M.browDown];
    for (let i = 0; i < part.nf; i++) {
      const q = clamp01(p[i * 3] * side / 0.018 + 0.25) * slack;
      if (q <= 0) continue;
      for (let c = 0; c < 3; c++) { const j = i * 3 + c; a[j] += q * ((sd ? sd.d[j] * sd.k * 1.15 : 0) + (bl ? bl.d[j] * bl.k * 0.42 : 0) + (br ? br.d[j] * br.k * 0.55 : 0)); }
    }
  }
  attr.clearUpdateRanges(); if (!attr.whole) attr.addUpdateRange(0, n); attr.needsUpdate = true;          // (whole: emoteprops.js has just moved the rest of it as well)
}

/** How far a thigh points forward (+) or back (-), seen from the pelvis; and which way down is for the cloth on it. */
function pitch(bone) { _v.set(0, -1, 0).applyQuaternion(bone.quaternion); return Math.atan2(-_v.z, -_v.y); }
function hangs(hips) {
  _v.set(0, -1, 0).applyQuaternion(_q.copy(hips.quaternion).invert());
  return -_v.y < 0.35 ? 0 : Math.atan2(-_v.z, -_v.y);         // (lying down: the bed holds it)
}
/** Half of the way a joint has turned since the pose the skin was fitted in. */
function half(out, cur, rest, k) {
  _q2.copy(rest).invert().premultiply(cur);             // cur * rest^-1
  if (_q2.w < 0) _q2.set(-_q2.x, -_q2.y, -_q2.z, -_q2.w);
  _qi.identity().slerp(_q2, k);
  return out.copy(_qi).multiply(rest);
}
/** The bend of an elbow without (most of) the turning of the wrist. */
function swing(out, q, keep) {
  const l = Math.hypot(q.y, q.w) || 1;
  _q.set(0, q.y / l, 0, q.w / l);
  if (_q.w < 0) _q.set(0, -_q.y, 0, -_q.w);
  _q2.copy(_q).invert();
  out.copy(q).multiply(_q2);
  return out.multiply(_qi.identity().slerp(_q, keep));
}
const posesOf = (x) => (x && x.inCR ? FINGERSET : CURL), FAN = [-1, -0.1, 0.75, 1.6], CLOSE = [-0.03, 0, 0.07, 0.17];
function curlHand(x, rest, S, c) {
  const sg = S === 'R' ? -1 : 1;
  if (x['inC' + S]) {
    FINGERS.forEach((f, i) => {
      const a = c[i * 2], b = c[i * 2 + 1];
      // spread first, then bend; bent fingers do not spread, they close towards the root of the thumb
      x[f + 'A' + S].quaternion.copy(rest[f + 'A' + S]).multiply(_q.setFromAxisAngle(AZ, FAN[i] * c[11])).multiply(_q.setFromAxisAngle(AY, sg * CLOSE[i] * Math.max(0, a))).multiply(_q.setFromAxisAngle(AX, sg * a));
      x[f + 'B' + S].quaternion.copy(rest[f + 'B' + S]).multiply(_q.setFromAxisAngle(AX, sg * b));
      x[f + 'C' + S].quaternion.copy(rest[f + 'C' + S]).multiply(_q.setFromAxisAngle(AX, sg * (b > 0 ? b * 0.62 : b * 0.3)));
    });
    // the root of the thumb: across the palm it turns its pulp to the fingers
    x['thA' + S].quaternion.copy(rest['thA' + S]).multiply(_q.setFromAxisAngle(AZ, -c[10])).multiply(_q.setFromAxisAngle(AY, sg * 0.75 * c[10])).multiply(_q.setFromAxisAngle(AX, sg * c[8]));
    x['thB' + S].quaternion.copy(rest['thB' + S]).multiply(_q.setFromAxisAngle(AX, sg * c[9] * 0.8));
    x['thC' + S].quaternion.copy(rest['thC' + S]).multiply(_q.setFromAxisAngle(AX, sg * c[9]));
    return;
  }
  FINGERS.forEach((f, i) => {
    x[f + 'A' + S].quaternion.copy(rest[f + 'A' + S]).multiply(_q.setFromAxisAngle(AX, sg * c[i * 2]));
    x[f + 'B' + S].quaternion.copy(rest[f + 'B' + S]).multiply(_q.setFromAxisAngle(AX, sg * c[i * 2 + 1]));
  });
  x['thA' + S].quaternion.copy(rest['thA' + S]).multiply(_q.setFromAxisAngle(AX, sg * c[8])).multiply(_q.setFromAxisAngle(AZ, c[10]));
  x['thB' + S].quaternion.copy(rest['thB' + S]).multiply(_q.setFromAxisAngle(AX, sg * c[9]));
}

/* ============================================================================== dressing, unseen by anybody */

const MOVED = ['shMidL', 'shMidR', 'foreTwL', 'foreTwR', 'thMidL', 'thMidR', 'toeL', 'toeR', 'skFL', 'skFR', 'skBL', 'skBR', 'hrL', 'hrR', 'hrB'];
const waiting = new Set();
const _fr = new THREE.Frustum(), _sp = new THREE.Sphere();
let frAt = -1;
/** Is this character out of every local view right now? */
function unseen(ch) {
  const g = ch.group;
  if (!g.visible || G.state === 'menu' || G.state === 'boot' || G.state === 'loading' || (fx.fade ?? 0) > 0.98) return true;
  let o = g; while (o.parent) { if (!o.visible) return true; o = o.parent; }
  if (o !== G.scene || !G.camera) return true;
  if (!ch._seen || ch.mine) return true;          // never drawn yet; or your own body (view.js): better a change in the middle of an emote than the plain figure to its end
  const now = G.time ?? performance.now();
  if (frAt !== now) { frAt = now; G.camera.updateMatrixWorld(); _fr.setFromProjectionMatrix(_m.multiplyMatrices(G.camera.projectionMatrix, _m2.copy(G.camera.matrixWorld).invert())); }
  _sp.center.setFromMatrixPosition(g.matrixWorld); _sp.center.y += 0.9; _sp.radius = 1.5;
  return !_fr.intersectsSphere(_sp);
}

/** Give `ch` the real body of `key`: at once if it is in memory, else as soon as it is and nobody is looking. */
export function dressPerson(ch, key, items = {}, onDone = null, now = false) {
  const w = WEAR[key];
  if (!w) return;
  provideAll();
  const job = { ch, key, file: w[0], wear: w[1], items, onDone };
  ch._dressJob = job;
  const f = files.get(job.file);
  if (f && f.state === 'ready') { finish(job); return; }
  waiting.add(job);
  if (now) askFor(job);
}
/** The co-op people are in no night's group: their files come when one of them is really there. */
function askFor(job) {
  const f = files.get(job.file);
  if (CHOSEN.test(job.file) && G.assets && (!f || (f.state === 'failed' && !job.asked))) { job.asked = true; loadFile(job.file, (p, o) => G.assets.load(p, o), 2); }
}
/** Undo (another body follows, or the person leaves). */
export function undress(ch) {
  if (ch._dressJob) waiting.delete(ch._dressJob);
  if (ch.body) { ch.body.dispose(); ch.body = null; }
  worn.delete(ch);
  if (ch._onUndress) { const f = ch._onUndress; ch._onUndress = null; f(); }
}

/** A body with proportions of its own brings its measurements along: the skeleton takes them over exactly. */
function measure(ch, given) {
  const m = Object.assign(ch.m, given), b = ch.bones, sk = ch.sockets;
  ch._shoulders = false; m.abd = undefined; ch.spec.build = -1;                                // (-1: whoever wears this skeleton next is measured again)
  b.hips.position.y = m.hipY; b.spine.position.y = m.spineOff; b.chest.position.y = m.chestOff; b.neck.position.set(0, m.neckOff, -0.004 * m.k); b.head.position.set(0, m.headOff, 0.004 * m.k);
  for (const [S, side] of [['L', -1], ['R', 1]]) {
    b['shoulder' + S].position.set(side * m.shX, m.shY, 0); b['elbow' + S].position.y = -m.upper; b['hand' + S].position.y = -m.fore;
    b['thigh' + S].position.x = side * m.hipX; b['knee' + S].position.y = -m.thigh; b['foot' + S].position.y = -m.shin;
    sk['hand' + S].position.set(-side * 0.012 * m.k, -0.052 * m.k, -0.004 * m.k);
  }
  sk.back.position.set(0, 0.03 * m.k, 0.072 * m.k); sk.head.position.set(0, 0.28 * m.headH, -0.03 * m.headH);
}

function finish(job) {
  const f = files.get(job.file), ch = job.ch;
  waiting.delete(job);
  if (ch._dressJob !== job || !f || !f.data) return;
  let body;
  if (ch.refit && CHOSEN.test(job.file)) ch.refit(f.data.head.H, f.data.head.build);          // (a pooled avatar may have been somebody of another size)
  if (ch.refit && f.data.head.m) measure(ch, f.data.head.m);
  try { body = new Body(ch, f.data, job.wear); } catch (err) { console.warn('[people] dress ' + job.key, err); return; }
  f.users++;
  if (ch.body) ch.body.dispose();
  // the plain figure goes: its meshes stay out of the scene, nothing else refers to them
  for (const m of ch.meshes) m.removeFromParent();
  const own = job.items;
  for (const n of ['cap', 'glasses', 'specs', 'chinmask', 'pen', 'ears', 'bob', 'cannula', 'tube', 'sockets']) if (own[n] && own[n].isObject3D) { own[n].removeFromParent(); }
  for (const n of ['tunic', 'nightdress']) if (Array.isArray(own[n])) own[n].forEach((m) => m.removeFromParent());
  ch.meshes = body.hair ? [body.mesh, body.hair] : [body.mesh];
  ch._skin = body.mesh.material; ch._hands = []; ch._bloodMeshes = [];
  ch.body = body; worn.add(ch);
  if (own.glints && f.data.lens) glints(ch, body, own.glints, f.data);
  const st = ch._faceState;
  if (st) body.setFace(st.name, st.k, 0);
  if (ch.bloody) body.setBlood(Math.ceil(ch.bloody * 5 - 1e-6));
  if (ch._legsHidden) body.setPart('legs', false);
  body.tick(1e-3); body.follow();
  if (job.onDone) try { job.onDone(body); } catch (err) { console.warn('[people]', err); }
}

/** Light on his glasses: a thin moving line on each lens, never a filled disc. */
function glints(ch, body, mesh, data) {
  const hi = data.bones.indexOf('head'), hp = new THREE.Vector3(data.pos[hi * 3], data.pos[hi * 3 + 1], data.pos[hi * 3 + 2]);
  const R = data.lensr * 0.86, arc = (() => {
    const pos = [], idx = [], n = 9;
    for (let s = 0; s < 2; s++) {
      const c = data.lens[s], o = pos.length / 3;
      for (let i = 0; i <= n; i++) {
        const u = i / n, a = 0.55 + u * 1.25, th = 0.00095 * Math.sin(PI * Math.min(1, u * 1.02 + 0.01)) + 0.0001;
        for (const r of [R - th, R + th]) pos.push(c[0] - hp.x + Math.cos(a) * r, c[1] - hp.y + Math.sin(a) * r, c[2] - hp.z - 0.0022);
      }
      for (let i = 0; i < n; i++) { const a = o + i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3, a, a + 1, a + 2, a + 1, a + 3, a + 2); }      // (seen from both sides without a two-sided material: that would be another program)
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)); g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  })();
  mesh.geometry = arc; mesh.scale.set(1, 1, 1); mesh.position.set(0, 0, 0); mesh.rotation.set(0, 0, 0);
  mesh.matrixAutoUpdate = true;
  if (mesh.parent !== ch.bones.head) ch.bones.head.add(mesh);
  // it slides a little across the glass as he or you move
  body.arcs = () => {
    if (!mesh.visible || !G.camera) return;
    _v.setFromMatrixPosition(G.camera.matrixWorld); ch.bones.head.worldToLocal(_v);
    const a = clamp(_v.x, -1.5, 1.5) * 0.0016;
    mesh.position.set(a, clamp(_v.y, -1, 1) * 0.0012, 0);
  };
}

let lastPump = -1;
/** Called for every character every frame: finishes what is waiting, one person per frame. */
export function pumpDressing() {
  const now = performance.now();
  if (now - lastPump < 12) return;
  lastPump = now;
  if (!waiting.size) return;
  for (const job of waiting) {
    if (job.ch._dressJob !== job) { waiting.delete(job); continue; }          // (they have been given somebody else's body since: nobody needs this file)
    const f = files.get(job.file);
    if (!f || f.state !== 'ready') { if (!f && job.ch._seen) askFor(job); continue; }
    if (!unseen(job.ch)) continue;
    finish(job);
    break;
  }
}
events.on('people:ready', (e) => {
  for (const job of [...waiting]) if (job.file === e.file && unseen(job.ch)) finish(job);
  if (CHOSEN.test(e.file)) spare();                                           // (somebody turned the cards faster than the files came)
});

/* ======================================================================================== contact patches */

export const contacts = (() => {
  const MAX = 40;
  let mesh = null, n = 0;
  const col = new THREE.Color(0, 0, 0), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
  return {
    init() {
      if (mesh || !G.scene) return;
      const S = 64, d = new Uint8Array(S * S * 4);
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const r = Math.hypot(x - 31.5, y - 31.5) / 31.5, a = Math.pow(clamp01(1 - r * r), 1.7);
        const o = (y * S + x) * 4; d[o] = d[o + 1] = d[o + 2] = Math.round(255 * a); d[o + 3] = 255;
      }
      const t = new THREE.DataTexture(d, S, S); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
      const g = new THREE.PlaneGeometry(1, 1); g.rotateX(-PI / 2);
      const mat = new THREE.MeshBasicMaterial({ map: t, transparent: true, toneMapped: false, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.ZeroFactor, blendDst: THREE.OneMinusSrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, fog: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      mat.name = 'contact';
      mesh = new THREE.InstancedMesh(g, mat, MAX);
      mesh.name = 'contacts'; mesh.frustumCulled = false; mesh.renderOrder = 6; mesh.count = 1;
      m4.makeScale(0, 0, 0); for (let i = 0; i < MAX; i++) { mesh.setMatrixAt(i, m4); mesh.setColorAt(i, col); }
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.raycast = () => {};
      G.scene.add(mesh);
      this.mesh = mesh;
    },
    begin() { n = 0; },
    /** A soft dark oval on the floor: centre, half sizes across and along, heading, how much light it takes (0..1). */
    put(x, z, rx, rz, yaw = 0, k = 1, y = 0.012) {
      if (!mesh || n >= MAX || k <= 0.02) return;
      q.setFromAxisAngle(AY, yaw);
      m4.compose(p.set(x, y + n * 0.0002, z), q, s.set(rx * 2, 1, rz * 2));
      mesh.setColorAt(n, col.setScalar(clamp01(k) * 0.72));
      mesh.setMatrixAt(n++, m4);
    },
    end() { if (!mesh) return; mesh.count = Math.max(1, n); if (!n) { m4.makeScale(0, 0, 0); mesh.setMatrixAt(0, m4); } mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true; },
    mesh: null,
  };
})();

const _l = new THREE.Vector3();
/** Under each foot, drifting away from the nearest lamp. Lying down: the bed does that. */
export function footContacts(ch, lamp = null) {
  const g = ch.group;
  if (!g.visible) return;
  _w.setFromMatrixPosition(g.matrixWorld);
  if (_w.y > 0.3) return;
  let ox = 0, oz = 0;
  if (lamp) { const dx = _w.x - lamp.x, dz = _w.z - lamp.z, l = Math.hypot(dx, dz) || 1, k = 0.06 * clamp01(l / 1.5); ox = dx / l * k; oz = dz / l * k; }
  const yaw = Math.atan2(-g.matrixWorld.elements[8], -g.matrixWorld.elements[10]) + PI;
  let mx = 0, mz = 0;
  for (const S of ['footL', 'footR']) {
    _l.setFromMatrixPosition(ch.bones[S].matrixWorld);
    const up = clamp01((_l.y - _w.y - ch.m.ankleY) / 0.16);
    contacts.put(_l.x + ox - Math.sin(yaw) * 0.065, _l.z + oz - Math.cos(yaw) * 0.065, 0.135, 0.235, yaw, 1 - up * 0.75, _w.y + 0.012);
    mx += _l.x / 2; mz += _l.z / 2;
  }
  contacts.put(mx + ox * 2, mz + oz * 2, 0.40, 0.40, yaw, 0.40, _w.y + 0.010);           // and the body above them takes light away too
}

const lampAt = { x: 0, z: 0 };
function nearestLamp(x, z) {
  const L = G.render && G.render.lights && G.render.lights.fixtures;
  let best = 5, hit = null;
  if (L) for (const f of L) { if (!(f.level > 0.25)) continue; const d = Math.abs(f.pos.x - x) + Math.abs(f.pos.z - z); if (d < best) { best = d; hit = f; } }
  if (!hit) return null;
  lampAt.x = hit.pos.x; lampAt.z = hit.pos.z;
  return lampAt;
}
/** Once per frame (actors.js): everybody's feet, the avatars' feet, and what is being pushed. */
export function stepContacts(list) {
  if (!contacts.mesh) return;
  const cam = G.camera ? _q3.setFromMatrixPosition(G.camera.matrixWorld) : null;
  contacts.begin();
  const near = (g) => { if (!cam) return true; const e = g.matrixWorld.elements; return Math.hypot(e[12] - cam.x, e[14] - cam.z) < 22; };
  const one = (ch) => { const g = ch.group; if (g.visible && g.parent && near(g)) footContacts(ch, nearestLamp(g.matrixWorld.elements[12], g.matrixWorld.elements[14])); };
  const done = new Set();
  for (const a of list) {
    done.add(a.character);
    if (!a.visible || a.bedPose) continue;
    one(a.character);
    const P = a._prop;
    if (P && P.group && P.group.visible && near(P.group)) {
      const e = P.group.matrixWorld.elements, h = P.half || 0.5;
      contacts.put(e[12], e[14], Math.min(0.55, h * 0.72), h * 1.15, Math.atan2(e[8], e[10]), 0.8, 0.012);
    }
  }
  for (const ch of worn) if (!done.has(ch) && !ch.isShade) one(ch);
  contacts.end();
}
const _q3 = new THREE.Vector3(), worn = new Set();

/* ============================================================================== the player's own two hands */

// hand position (camera space, metres, right hand: x mirrored for the left), rotation (x, y, z), fingers, extra
const D = PI / 180;
const VIEW = {
  none: { p: [0.30, -0.62, -0.22], r: [70 * D, 0, 0], c: 'relax' },
  torch: { p: [0.235, -0.205, -0.40], r: [50 * D, -13 * D, -16 * D], c: 'grip' },
  tray: { p: [0.17, -0.27, -0.42], r: [29 * D, -68 * D, -97 * D], c: 'cup' },
  cup: { p: [0.15, -0.235, -0.41], r: [84 * D, 10 * D, 8 * D], c: 'cup' },
  phone: { p: [0.205, -0.10, -0.27], r: [128 * D, 24 * D, -26 * D], c: 'grip' },
  reach: { p: [0.10, -0.16, -0.50], r: [44 * D, 126 * D, 119 * D], c: 'open' },
  press: { p: [0.045, -0.105, -0.50], r: [23 * D, 110 * D, 104 * D], c: 'point' },
  hold_hand: { p: [0.11, -0.215, -0.46], r: [86 * D, 14 * D, -58 * D], c: 'cup' },
  held: { p: [0.05, -0.17, -0.63], r: [0.28, -1.294, -1.675], c: 'held' },          // offered palm up, and somebody has it (higher: clear of the words)
  grip_rail: { p: [0.17, -0.225, -0.44], r: [9 * D, 104 * D, 99 * D], c: 'grip' },
  wall_palm: { p: [0.17, -0.10, -0.47], r: [-21 * D, 89 * D, 170 * D], c: 'flat' },
  wall_knock: { p: [0.10, -0.075, -0.46], r: [12 * D, 116 * D, 129 * D], c: 'fist' },
  ring_palm: { p: [0.075, -0.17, -0.40], r: [88 * D, 16 * D, -84 * D], c: 'open' },
  reader: { p: [0.085, -0.13, -0.50], r: [37 * D, 121 * D, 112 * D], c: 'pinch' },
};

/** The rig exists at once and is empty; the arms come into it when their file has. */
let lastRig = null;
export const lastViewHands = () => lastRig;
export function buildViewHands({ skin = 0xffffff, sleeve = null, torch = null } = {}) {
  const group = new THREE.Group(); group.name = 'viewhands';
  const sockets = { L: new THREE.Object3D(), R: new THREE.Object3D() };
  group.add(sockets.L, sockets.R);
  const st = {};
  for (const S of ['L', 'R']) {
    const v = VIEW.none;
    st[S] = { name: 'none', from: null, k: 1, rate: 5, p: new THREE.Vector3(), r: new THREE.Quaternion(), p0: new THREE.Vector3(), q0: new THREE.Quaternion(), p1: new THREE.Vector3(), q1: new THREE.Quaternion(), c: new Float32Array(12), t: Math.random() * 9 };
    target(st[S], S, v); st[S].p.copy(st[S].p1); st[S].r.copy(st[S].q1);
  }
  function target(s, S, v) {
    const sg = S === 'R' ? 1 : -1;
    s.p1.set(sg * v.p[0], v.p[1], v.p[2]);
    s.q1.setFromEuler(new THREE.Euler(v.r[0], sg * v.r[1], sg * v.r[2], 'YXZ'));
    s.curl = v.c;
  }
  let want = 'hands', from = null, cuffs = null, cuffHex = null, extra = null, arms = null, sleeves = null, lent = null, x = null, rest = null, own = null, blood = 0, bloodWas = -1, tremble = 0, time = 0, dataH = null, skel = null, disposed = false;
  let sleeveHex = sleeve, lamp = null;
  const rigApi = {
    group, sockets, empty: true,
    /** 'none torch tray cup phone reach press hold_hand grip_rail wall_palm wall_knock ring_palm reader' */
    setPose(side, name, fade = 0.2) {
      const s = st[side]; if (!s) return rigApi;
      const v = VIEW[name] || VIEW.none;
      s.name = VIEW[name] ? name : 'none';
      s.p0.copy(s.p); s.q0.copy(s.r); s.k = 0; s.rate = 1 / Math.max(0.02, fade);
      target(s, side, v);
      return rigApi;
    },
    get pose() { return { L: st.L.name, R: st.R.name }; },
    /** Whose arms (avatars.js dressHands): the file, the colours, and an extra part of the file, if it has one. The arms worn now stay until the new ones are in. */
    look(o = {}) {
      want = armsOf = o.file || 'hands'; if (o.skin != null) { skin = o.skin; if (arms) arms.material.color.setHex(skin); }
      if (o.cuff !== undefined) cuffHex = o.cuff;
      if (o.extra !== undefined && o.extra !== extra) { extra = o.extra; if (from === want) strip(); }
      if (cuffs && cuffHex != null) cuffs.material.color.setHex(cuffHex);
      loadPerson(want);
      return o.sleeve !== undefined ? rigApi.setSleeve(o.sleeve) : rigApi;
    },
    /** The colour of the sleeves, null = none. Arms that have no sleeve (his are bare) borrow the knitted ones of the usual hands (update). */
    setSleeve(hex) { sleeveHex = hex; if (sleeves) { sleeves.visible = hex != null; if (hex != null) sleeves.material.color.setHex(hex); } return rigApi; },
    setBlood(k) { blood = clamp01(k || 0); return rigApi; },
    setTremble(k) { tremble = clamp01(k || 0); return rigApi; },
    update,
    dispose() { disposed = true; group.removeFromParent(); strip(); },
  };
  lastRig = rigApi;
  function strip() {
    if (!arms) return;
    for (const m of [arms, sleeves, cuffs]) if (m) { m.removeFromParent(); dropGeometry(m.geometry, dataH.body); m.material.dispose(); }
    if (lent) { lent.dispose(); lent = null; const h = files.get('hands'); if (h) h.users--; }
    skel.dispose(); for (const b of loose) b.removeFromParent();
    const f = files.get(from); if (f) f.users--;
    arms = sleeves = cuffs = from = null; loose = []; bloodWas = -1; rigApi.empty = true;
  }
  let loose = [];
  function build(data, file) {
    if (disposed || arms) return;
    dataH = data; from = file; files.get(file).users++;
    own = {};
    for (const n of ['elbowL', 'elbowR', 'handL', 'handR']) { own[n] = new THREE.Object3D(); own[n].name = 'v' + n; group.add(own[n]); loose.push(own[n]); }
    // bones that these arms do not use sit on a dummy
    const idle = new THREE.Object3D(); group.add(idle); loose.push(idle);
    x = {}; rest = {};
    const bones = [], inv = [];
    data.bones.forEach((n, i) => {
      restMatrix(data, i, _m); inv.push(new THREE.Matrix4().copy(_m).invert());
      let b = own[n];
      if (!b && n.startsWith('foreTw')) { b = new THREE.Object3D(); group.add(b); loose.push(b); x[n] = b; }
      if (!b && /^(th|in|mi|ri|pi)[ABC]/.test(n)) {
        const pn = HELPER_PARENT(n);
        b = new THREE.Object3D(); b.name = 'v' + n;
        _m.premultiply(restMatrix(data, data.bones.indexOf(pn), _m2).invert());
        _m.decompose(b.position, b.quaternion, _v);
        rest[n] = b.quaternion.clone(); x[n] = b;
        (own[pn] || x[pn]).add(b);
      }
      bones.push(b || idle);
    });
    skel = new THREE.Skeleton(bones, inv);
    const mk = (g, col) => wearOn(data, skel, g, col);
    arms = mk('arms', skin); if (data.body.lods[0].groups.sleeve) { sleeves = mk('sleeve', sleeveHex ?? 0xffffff); sleeves.visible = sleeveHex != null; }
    if (data.body.lods[0].groups.cuff) cuffs = mk('cuff', cuffHex ?? 0xffffff);
    const L = (n) => { const i = data.bones.indexOf(n); return new THREE.Vector3(data.pos[i * 3], data.pos[i * 3 + 1], data.pos[i * 3 + 2]); };
    own.fore = L('handR').distanceTo(L('elbowR'));
    if (torch && !lamp) { lamp = torch(); lamp.traverse((o) => { o.castShadow = false; o.raycast = () => {}; }); lamp.rotation.x = -46 * D; lamp.position.set(-0.004, 0.012, 0.004); sockets.R.add(lamp); }
    rigApi.empty = false;
    update(1e-3);
  }
  function wearOn(data, bones, g, col) {
    const geo = geometryFor(data.body); geo.setIndex(indexFor(data.body, HI, new Set(g === 'cuff' ? [g, extra] : [g])));
    const mat = data.matBody.clone(); mat.color.setHex(col);
    const m = new THREE.SkinnedMesh(geo, mat);
    m.frustumCulled = false; m.castShadow = false; m.receiveShadow = false; m.raycast = () => {}; m.name = 'viewhands:' + g;
    m.bindMode = 'attached';
    group.add(m); m.bind(bones, new THREE.Matrix4());
    return m;
  }
  /** The knitted sleeves of the usual hands on these arms: the same joints, a little larger if the arms are. */
  function borrowSleeves() {
    const f = files.get('hands');
    if (!f) { loadPerson('hands'); return; }
    if (f.state !== 'ready' || !f.data.body.lods[0].groups.sleeve) return;
    const d = f.data, k = dataH.head.H / d.head.H, inv = d.bones.map((n, i) => new THREE.Matrix4().makeScale(k, k, k).multiply(restMatrix(d, i, _m).invert()));
    lent = new THREE.Skeleton(d.bones.map((n) => skel.bones[Math.max(0, dataH.bones.indexOf(n))]), inv);
    f.users++;
    sleeves = wearOn(d, lent, 'sleeve', sleeveHex);
  }
  function update(dt) {
    if (from !== want) {
      const f = files.get(want), h = files.get('hands');
      if (f && f.state === 'ready') { strip(); build(f.data, want); } else if (rigApi.empty && h && h.state === 'ready') build(h.data, 'hands');
    }
    if (rigApi.empty) return;
    if (!sleeves && sleeveHex != null) borrowSleeves();
    time += dt;
    if (lamp) lamp.visible = st.R.name === 'torch' && st.R.k > 0.35;
    const lv = Math.ceil(blood * 5 - 1e-6);
    if (lv !== bloodWas) { bloodWas = lv; if (dataH.bloodMask) { const t = lv > 0 ? bloodMap(dataH, lv) : dataH.map; arms.material.map = t; arms.material.emissiveMap = t; } }
    for (const S of ['L', 'R']) {
      const s = st[S], sg = S === 'R' ? 1 : -1;
      s.k = Math.min(1, s.k + dt * s.rate);
      const e = s.k * s.k * (3 - 2 * s.k);
      s.p.lerpVectors(s.p0, s.p1, e); s.r.copy(s.q0).slerp(s.q1, e);
      const n = tremble * 0.0035, h = own['hand' + S];
      h.position.set(s.p.x + n * Math.sin(time * 61 + sg) + 0.0016 * Math.sin(time * 1.1 + sg), s.p.y + n * Math.sin(time * 53 + sg * 2) + 0.0022 * Math.sin(time * 1.45), s.p.z);
      h.quaternion.copy(s.r).multiply(_q.setFromAxisAngle(AZ, tremble * 0.02 * Math.sin(time * 47)));
      // the forearm comes from an elbow below the edge of the picture
      _v.set(sg * 0.34, -0.50, -0.06); if (s.p.z > -0.3) _v.set(sg * 0.36, -0.36, 0.02); if (s.name === 'torch') _v.set(sg * 0.36, -0.36, 0.02);
      _w.copy(h.position).sub(_v).normalize();
      const el = own['elbow' + S];
      el.position.copy(h.position).addScaledVector(_w, -own.fore);
      // bone frame: -Y runs down the arm; the thumb side follows most of the way
      const zx = _l.set(0, 0, 1).applyQuaternion(h.quaternion).lerp(_v.set(0, 0, 1).applyQuaternion(_q2.identity()), 0.25);
      const Y = _v.copy(_w).negate(), X = new THREE.Vector3().crossVectors(Y, zx).normalize(), Z = new THREE.Vector3().crossVectors(X, Y);
      el.quaternion.setFromRotationMatrix(_m.makeBasis(X, Y, Z));
      x['foreTw' + S].position.copy(el.position); x['foreTw' + S].quaternion.copy(el.quaternion);
      const k = 1 - Math.exp(-14 * dt), P = posesOf(x), to = P[s.curl] || P.relax;
      for (let i = 0; i < 12; i++) s.c[i] += ((to[i] || 0) + (i > 10 ? 0 : 1) * (0.03 + tremble * 0.05) * Math.sin(time * (0.9 + tremble * 20) + i * 1.3 + sg) * 0.5 - s.c[i]) * k;
      curlHand(x, rest, S, s.c);
      // whatever is held sits in the palm
      const so = sockets[S];
      so.position.set(-sg * 0.020, -0.082, -0.006).applyQuaternion(h.quaternion).add(h.position); so.quaternion.copy(h.quaternion);
    }
  }
  return rigApi;
}
export const VIEW_POSES = Object.keys(VIEW);
