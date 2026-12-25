// voices.js — what people say, out loud. Every spoken line of the script is a recorded clip (assets/voice/**, made
// offline; computer-generated voices). voices_data.js knows each clip's length and mouth before the file has arrived,
// so subtitles, waits and mouths are the same on every machine of a co-op ward, muted or not, file or no file.
//
//   G.voices.clip(who, text)   → { d, key, … } | null          (d = seconds). Keyed by speaker + text: changed text misses
//   G.voices.say(who, text, { mode, pos, actorId, volume })  → { stop(fade = 0.06), d }      one voice at a time
//        mode: near | distant | phone | pa | muffled | masked   (a whisper is recorded as one and plays as near)
//        the file is late by ≤ 0.25 s: from the top; later: joins where the line has got to; after 60 %: a breath
//   G.voices.prefetch([ids | {who, text}])   decode the next few lines before they are needed
//   G.voices.mouth(actorId)    0..1, now (characters open their mouths by it)
//   G.voices.speaking(actorId) true while that person's clip runs          G.voices.stop(fade)
//   G.voices.stats()           { clips, files, raw, decoded, decodedMB, played, late, missed, breaths }
//
// Files come through G.assets (group per night: 'core', 'n1'..'n5', 'f'); a line whose group is not here yet asks for
// its own file at once. Decoded clips: 8 at most (4 on a phone), the oldest goes first.

import { G, events } from './core.js';
import * as audio from './audio.js';
import * as TEXT from './text.js';
import { CLIPS, keyOf } from './voices_data.js';

const STEP = 0.05;                              // one mouth digit
const MIN_JOIN = 0.25;                          // s: up to this late a clip still starts from the top
const MODES = new Set(['near', 'distant', 'phone', 'pa', 'muffled', 'masked']);
const DIR = 'voice/';

const raw = new Map();                          // file → ArrayBuffer (the MP3 as it came)
const asking = new Map();                       // file → Promise<ArrayBuffer | null>
const decoded = new Map();                      // key → { p: Promise<AudioBuffer | null>, buf, used }
const count = { played: 0, late: 0, missed: 0, breaths: 0 };
let useSeq = 0;
let cur = null;                                 // the line being said

const safe = (fn, or) => { try { return fn(); } catch (err) { if (G.debug) console.warn('[voices]', err); return or; } };

/* --------------------------------------------------------- how fast game time runs (debug fast-forward: no voices) */

let rate = 1, lastReal = 0, lastGame = 0, lastWhere = 0;
function measure() {
  requestAnimationFrame(measure);
  const now = performance.now() / 1000, real = now - lastReal;
  if (cur && cur.pos && cur.actorId && now - lastWhere > 0.08) {       // the voice walks with the mouth it comes from
    lastWhere = now;
    const a = G.actors && G.actors.get ? G.actors.get(cur.actorId) : null;
    if (a && a.character && a.visible !== false) safe(() => a.character.headWorldPos(cur.pos));
  }
  if (real < 0.2) return;
  if (real < 2) rate = (G.time - lastGame) / real;
  lastReal = now; lastGame = G.time;
}
if (typeof requestAnimationFrame === 'function') measure();

/* ------------------------------------------------------------------------------------------------ files */

function clip(who, text) {
  if (!who || !text) return null;
  const key = keyOf(String(who).toUpperCase(), text);
  const c = Object.prototype.hasOwnProperty.call(CLIPS, key) ? CLIPS[key] : null;
  if (c && !c.key) Object.defineProperty(c, 'key', { value: key });
  return c;
}

function fetchFile(f, load, priority) {
  if (raw.has(f)) return Promise.resolve(raw.get(f));
  const as = load || (G.assets ? G.assets.load : null);
  if (!as) return Promise.resolve(null);
  // asked again more urgently: the loader keeps one job per path and lifts its priority
  const p = as(DIR + f, { as: 'buffer', priority: priority ?? 1 }).then((b) => {
    asking.delete(f);
    if (b && b.byteLength > 200) raw.set(f, b);
    return raw.get(f) || null;
  });
  if (!asking.has(f)) asking.set(f, p);
  return p;
}

const maxDecoded = () => (G.assets && G.assets.tier === 'low' ? 4 : 8);
function trim() {
  const over = decoded.size - maxDecoded();
  if (over <= 0) return;
  const old = [...decoded.entries()].filter(([k]) => !(cur && cur.c.key === k)).sort((a, b) => a[1].used - b[1].used);
  for (let i = 0; i < over && i < old.length; i++) decoded.delete(old[i][0]);
}

/** The clip's samples: from memory, or fetched now (priority) and decoded. Never rejects. */
function samples(c, priority = 6) {
  let e = decoded.get(c.key);
  if (e) { e.used = ++useSeq; return e.p; }
  e = { p: null, buf: null, used: ++useSeq };
  decoded.set(c.key, e);
  e.p = fetchFile(c.f, null, priority)
    .then((b) => (b && audio.decode ? audio.decode(b.slice(0), { rate: 44100 }) : null))
    .catch(() => null)
    .then((buf) => {
      e.buf = buf || null;
      if (!buf && decoded.get(c.key) === e) decoded.delete(c.key);          // try again next time
      return e.buf;
    });
  trim();
  return e.p;
}

/** Hand every group its files. `c.c` marks what Night 1 cannot start without. */
function register() {
  if (!G.assets || !G.assets.provide) return false;
  const groups = new Map();
  for (const key of Object.keys(CLIPS)) {
    const c = CLIPS[key], id = c.g + (c.c ? '!' : '');
    if (!groups.has(id)) groups.set(id, new Set());
    groups.get(id).add(c.f);
  }
  for (const [id, files] of groups) {
    const critical = id.endsWith('!'), g = critical ? id.slice(0, -1) : id;
    G.assets.provide(g, critical ? 'voices first' : 'voices',
      (load) => (critical ? Promise.all([...files].map((f) => fetchFile(f, load, 3))) : audio.behindCurtain(g === 'core' && G.assets.tier === 'low' ? 'any' : g, [...files], (f) => fetchFile(f, load, 1))), { critical });
  }
  return true;
}
events.on('assets:release', (e) => {
  const g = e && e.group;
  for (const key of Object.keys(CLIPS)) {
    if (CLIPS[key].g !== g) continue;
    raw.delete(CLIPS[key].f);
    if (!(cur && cur.c.key === key)) decoded.delete(key);
  }
});

/* --------------------------------------------------------------------------------------------- speaking */

function breath(l) {
  if (l.breath || l.stopped) return;
  l.breath = true;
  count.breaths++;
  const pos = l.pos || undefined;
  safe(() => {
    if (typeof audio.playVoiceBreath === 'function') audio.playVoiceBreath({ mode: l.mode, pos });
    else audio.play('breath_out', { pos, volume: 0.6 });
  });
}

function stop(fade = 0.06) {
  const l = cur;
  if (!l) return;
  cur = null;
  end(l, fade);
}
function end(l, fade) {
  if (l.stopped) return;
  l.stopped = true;
  if (l.timer) clearTimeout(l.timer);
  if (l.handle) safe(() => l.handle.stop(fade));
  l.handle = null;
}

function say(who, text, { mode = 'near', pos = null, actorId = null, volume = 1 } = {}) {
  const c = clip(who, text);
  stop();
  if (!c) { count.missed++; const l = { pos, mode, stopped: false }; breath(l); return { d: 0, stop() {} }; }
  const l = { c, who: String(who).toLowerCase().replace(/ /g, '_'), actorId, mode: MODES.has(mode) ? mode : 'near', pos, t0: G.time, stopped: false, handle: null, breath: false, timer: 0 };
  cur = l;
  const api = { d: c.d, stop(fade = 0.06) { if (cur === l) cur = null; end(l, fade); } };
  if (rate > 1.5) return api;                                    // fast-forward: the words only
  const go = (buf) => {
    if (l.stopped || l.breath || l.handle) return;
    if (!buf) { breath(l); return; }
    const late = G.time - l.t0;
    if (late > c.d * 0.6) { breath(l); return; }
    if (late > MIN_JOIN) count.late++;
    count.played++;
    if (l.timer) { clearTimeout(l.timer); l.timer = 0; }
    l.handle = safe(() => audio.playVoice(buf, { mode: l.mode, pos: pos || undefined, volume, offset: late > MIN_JOIN ? late : 0 }), null) || null;
  };
  const e = decoded.get(c.key);
  if (e && e.buf) { e.used = ++useSeq; go(e.buf); } else {
    l.timer = setTimeout(() => { if (!l.handle) breath(l); }, Math.max(600, c.d * 600));
    samples(c).then(go);
  }
  return api;
}

/** Open and shut, from the clip's own envelope. Runs on the line's clock, sound or no sound. */
function mouth(actorId) {
  const l = cur;
  if (!l || !l.c.m || !actorId || (l.actorId !== actorId && l.who !== actorId)) return 0;
  const t = (G.time - l.t0) / STEP;
  if (t < 0) return 0;
  const i = Math.floor(t), m = l.c.m;
  if (i >= m.length) return 0;
  const a = parseInt(m[i], 16) || 0, b = i + 1 < m.length ? parseInt(m[i + 1], 16) || 0 : 0;
  return (a + (b - a) * (t - i)) / 15;
}

function prefetch(list) {
  for (const it of list || []) {
    const e = typeof it === 'string' ? TEXT.line(it) : it;
    const c = e && e.text && e.note !== 'thought' && e.note !== 'pad' ? clip(e.who, e.text) : null;
    if (c) samples(c, 5);
  }
}

events.on('night:stop', () => stop(0.2));
events.on('state', (e) => { if (e && e.state === 'menu') stop(0.2); });

G.voices = {
  clip, say, prefetch, mouth, stop,
  speaking: (actorId) => !!(cur && (cur.actorId === actorId || cur.who === actorId) && G.time - cur.t0 < cur.c.d),
  stats() {
    let s = 0, bytes = 0;
    for (const e of decoded.values()) if (e.buf) s += e.buf.length * e.buf.numberOfChannels * 4;
    for (const b of raw.values()) bytes += b.byteLength;
    return { clips: Object.keys(CLIPS).length, files: raw.size, rawMB: +(bytes / 1048576).toFixed(2), decoded: decoded.size, decodedMB: +(s / 1048576).toFixed(2), rate: +rate.toFixed(2), now: cur ? cur.c.f : null, ...count };
  },
};
if (!register()) { const id = setInterval(() => { if (register()) clearInterval(id); }, 250); }
