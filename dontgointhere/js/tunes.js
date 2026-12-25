// tunes.js — the tunes that go with the emotes (CONTRACT7 §5, §6, §9.4; CONTRACT9 §1.3, §1.5, §2.6, §6). All composed for this game.
//
//   TUNES[id] = { file, gain, takes: [[start, length]] }    one file each, assets/emotes/, fetched when it is wanted and not before
//   loadTune(id)                 → Promise<boolean>          at most 4 stay decoded (3 on phones, none when the night's own sound needs the room), besides those that are playing
//   fetchTunes(ids)              the files only, one after the other, behind everything else. The first emote of a session does it by itself
//                                for the places of the wheel (1-5 on phones, 1-0 elsewhere); never for a visitor who saves data.
//   playTune(id, { pos = null, t0, volume = 1, fade })
//        → { stop(fade = 0.35), setPos(v), setVolume(v, ramp), setRate(r, ramp), phase(), ended }
//        pos null: your own, at your ears; else it comes from there. t0: when beat 1 is (performance.now() / 1000).
//        It may still be loading: it comes in later, at the right place. phase(): seconds into the tune that you hear now, or -1.
//        fade: how long it comes in (switching: 0.25). Without it beat 1 comes in hard, and any other place in 0.08 s.
//   focusTune(handle | null)     the one tune that is heard; the others go to nothing in 0.4 s
//   tuneDanger()                 his hum or his wheel can be heard from here, or he is after you (G.actors.threat). Every tune gives way by
//                                itself: nothing after 0.2 s, back 1.5 s after the last of it.
//   tuneHushed()                 true while they do (danger, a scare): nobody hears a tune now (G.emotes.noise)
//   setGive(db)                  every tune steps back by db more, until setGive(0). Under a voice or a cue it happens by itself: 12 dB in all.
//   sagTune(handle, { seconds = 1.5, to = 0.8 }) → Promise   the tape runs down and stops ("He knows this one")
//   heKnows(handle, pos)         → Promise                   sag, 1.2 s of nothing, then somebody hums, once, from pos (drip and quiet: that
//                                                         very tune; the others: what he always hums, up close)
//
// Without the file, or without sound: the same handle, silent, phase() = -1. The emote goes on by its own clock.

import { G, events, clamp } from './core.js';
import * as audio from './audio.js';
import { placesOf } from './emotedata.js';

const tune = (id, length, trim = 0) => ({ file: `emotes/${id}.mp3`, gain: LEVEL * Math.pow(10, trim / 20), takes: [[0.25, length]] });
const LEVEL = 0.5, OWN = 0.7;                     // three metres off: about -26 LUFS in the mix; at your own ears about -23 (the chase plays at -21)
export const TUNES = {
  watch: tune('watch', 17.14286), statue: tune('statue', 20), throne: tune('throne', 18.46154), sharp: tune('sharp', 20.57143), drip: tune('drip', 21.81818),
  surf: tune('surf', 18), boxing: tune('boxing', 22.32558), quiet: tune('quiet', 22.85714), flip: tune('flip', 15.65217), shadow: tune('shadow', 22.15385),
  roundup: tune('roundup', 21.17647), reflex: tune('reflex', 20), sitcom: tune('sitcom', 16.55172), consult: tune('consult', 22.85714), visit: tune('visit', 17.14286),
  bless: tune('bless', 19.2), bedside: tune('bedside', 20), halo: tune('halo', 18.46154), sugar: tune('sugar', 22.5), getwell: tune('getwell', 21.81818),
  // two of them he has picked up himself: once through, not a loop
  hums: { drip: { file: 'emotes/hum_drip.mp3', gain: 1, takes: [[0.15, 7.94]] }, quiet: { file: 'emotes/hum_quiet.mp3', gain: 1, takes: [[0.15, 10]] } },
};
const known = (id) => (id !== 'hums' && Object.prototype.hasOwnProperty.call(TUNES, id) ? TUNES[id] : null);

const now = () => performance.now() / 1000;
const small = () => !!(G.assets ? G.assets.tier === 'low' : G.isTouch);

/* ---- the files ---- */

const shelf = new Map();                         // id → { raw, bytes, buf, coming, used, failed }
const playing = new Set();                       // handles that have not ended

function shelfOf(id) { let e = shelf.get(id); if (!e) shelf.set(id, e = { raw: null, bytes: null, buf: null, coming: null, used: 0, failed: 0 }); return e; }

/** The file, from memory or fetched now; asked again more urgently it moves up. → Promise<ArrayBuffer | null> */
function fetchRaw(id, priority) {
  const e = shelfOf(id), def = known(id);
  if (e.raw) return Promise.resolve(e.raw);
  if (e.failed && now() - e.failed < 20) return Promise.resolve(null);            // not again for every dance
  if (e.bytes) { if (priority > e.prio && G.assets) { e.prio = priority; G.assets.load(def.file, { as: 'buffer', priority }); } return e.bytes; }
  e.prio = priority;
  return (e.bytes = fetchFile(def, priority).then((b) => { e.bytes = null; if (b) e.raw = b; else e.failed = now(); return b; }));
}
async function fetchFile(def, priority = 5) {
  try {
    let bytes = null;
    if (G.assets) bytes = await G.assets.load(def.file, { as: 'buffer', priority });
    else { const r = await fetch(new URL('../assets/' + def.file, import.meta.url)); if (r.ok) bytes = await r.arrayBuffer(); }
    return bytes && bytes.byteLength >= 2000 ? bytes : null;
  } catch (err) { return null; }
}
async function decodeTune(def, bytes) {
  const buf = bytes && await audio.decode(bytes.slice(0), { rate: small() ? 22050 : 32000 });
  return buf && buf.duration > def.takes[0][0] + def.takes[0][1] ? buf : null;
}

/** wanted: asked again when the file is here: whoever switched on in the meantime needs no decoding. */
export function loadTune(id, wanted = null) {
  const def = known(id);
  if (!def) return Promise.resolve(false);
  const e = shelfOf(id);
  e.used = now();
  if (e.buf) return Promise.resolve(true);
  return fetchRaw(id, 5).then((bytes) => {
    if (e.buf) return true;
    if (!bytes || (wanted && !wanted())) return false;
    if (e.coming) return e.coming;
    audio.makeRoom((def.takes[0][1] + 0.5) * (small() ? 22050 : 32000) * 4);       // (else a dance every few seconds went 7 MB over what the night's sound may take)
    return (e.coming = decodeTune(def, bytes).then((buf) => {
      e.coming = null; e.buf = buf; e.used = now();
      if (!buf) { e.failed = now(); e.raw = null; }
      tidy(id); audio.makeRoom();
      return !!buf;
    }));
  });
}
/** About 3 MB each when decoded (2 on a phone): put down the ones that were heard longest ago; `all`: every one that is not in use (the night's own sound needs the room). */
function tidy(keep, all) {
  const on = new Set([...playing].map((h) => h.id));
  if (all) { for (const [id, e] of shelf) if (e.buf && !on.has(id) && now() - e.used > 0.5) e.buf = null; return; }
  const idle = [...shelf].filter(([id, e]) => e.buf && id !== keep && !on.has(id)).sort((a, b) => a[1].used - b[1].used);
  let have = 0; for (const e of shelf.values()) if (e.buf) have++;
  while (have > (small() ? 3 : 4) && idle.length) { idle.shift()[1].buf = null; have--; }
}

audio.countGuests(() => { let n = 0; for (const e of shelf.values()) if (e.buf) n += e.buf.length * e.buf.numberOfChannels * 4; return n; }, () => tidy(null, true));

let ahead = Promise.resolve(), looked = false;
export function fetchTunes(ids) {
  if (G.assets && G.assets.saver) return ahead;
  for (const id of ids || []) if (known(id)) ahead = ahead.then(() => fetchRaw(id, 0.2)).then(() => {}, () => {});
  return ahead;
}
/** Somebody dances: the next one is likely to be on the wheel. */
function lookAhead() {
  if (looked) return;
  looked = true;
  const s = G.settings || {}, ch = s.character || 'casey';
  setTimeout(() => { try { fetchTunes(placesOf(ch, s.emotePlaces && s.emotePlaces[ch]).slice(0, small() ? 5 : 10)); } catch (err) { /* then when they are wanted */ } }, 1500);
}

/* ---- playing ---- */

let focus = null, timer = 0, danger = false, safeAt = 0, bang = -9, hushTo = 0;
let give = 1, extra = 1;                          // how far they step back: for a voice or a cue; because somebody asked (setGive)
const HUSH = 0.14, SPEECH = 12, BUS = [0, 7, 12];   // seconds to nothing; dB under a voice; what the bus they play on gives already (audio.js GIVE)

class Handle {
  constructor(id, def, o) {
    this.id = id; this.def = def; this.own = !o.pos;
    this.pos = o.pos ? { x: o.pos.x, y: o.pos.y, z: o.pos.z } : null;
    this.t0 = Number.isFinite(o.t0) ? o.t0 : now();
    this.vol = clamp(o.volume ?? 1, 0, 4); this.fade = Number.isFinite(o.fade) ? Math.max(0.004, o.fade) : 0;
    this.voice = null; this.out = false; this.dying = 1; this.checked = 0;
    this.rate = [1, 1, 0, 0]; this.at = 0; this.mark = 0;                          // rate: from, to, when, how long; `at` seconds into the tune at `mark`
    this.ended = new Promise((res) => { this.over = res; });
  }
  get aim() { return this.vol * (this.own ? OWN : 1) * this.dying * give * extra * (danger || (focus && focus !== this && !focus.out) ? 0 : 1); }
  begin() {
    if (this.out || this.voice) return;
    const e = shelf.get(this.id); if (!e || !e.buf) return;
    const len = this.def.takes[0][1];
    // where the tune ought to be when the first of it is heard; a blink late it is simply let off at the beginning
    const place = (heard) => { let p = heard - this.t0; if (p < 0.045) p = 0; return (p % len + len) % len; };
    const fresh = now() - this.t0 < 0.1;
    this.voice = audio.playLoopBuffer(e.buf, this.def, { pos: this.pos, volume: this.aim, fade: this.fade || (fresh ? 0.004 : 0.08), phase: place, wait: this.t0 - now() });
    if (!this.voice) return;                                                      // no sound yet (nobody has touched the page): the ticker tries again
    e.used = now(); this.at = this.voice.phase; this.mark = this.voice.t0; this.last = this.aim;
  }
  /** Seconds into the tune at moment t of the audio clock. */
  where(t) {
    const [a, b, from, dur] = this.rate, d = Math.max(0, t - this.mark);
    if (dur <= 0) return this.at + d * b;
    const u = clamp(t - from, 0, dur);
    return this.at + a * u + (b - a) * u * u / (2 * dur) + Math.max(0, t - from - dur) * b;
  }
  phase() {
    const v = this.voice; if (!v || this.out) return -1;
    const t = v.heard(); if (t === null || t < this.mark) return -1;
    const len = this.def.takes[0][1]; return this.where(t) % len;
  }
  apply(ramp) { const a = this.aim; if (this.voice && a !== this.last) { this.last = a; this.voice.level(a, ramp); } }
  setPos(p) { if (!p || !this.pos) return; this.pos.x = p.x; this.pos.z = p.z; if (typeof p.y === 'number') this.pos.y = p.y; if (this.voice) this.voice.setPos(p); }
  /** Beat 1 is at another moment (from the top again): the sound goes there in 0.15 s. */
  retime(t0) {
    if (!Number.isFinite(t0)) return;
    const far = Math.abs(t0 - this.t0) > 0.15;                                     // (less than that: the ticker looks whether it matters)
    this.t0 = t0; this.checked = 0;
    if (far && this.voice && !this.out) { this.voice.stop(0.15); this.voice = null; this.fade = 0.15; this.begin(); }
  }
  setVolume(v, ramp = 0.1) { this.vol = clamp(+v || 0, 0, 4); this.apply(ramp); }
  setRate(r, ramp = 0.05) {
    r = clamp(+r || 1, 0.25, 2);
    const v = this.voice; if (!v || this.out) { this.rate = [r, r, 0, 0]; return; }
    const t = v.time(), len = this.def.takes[0][1], u = this.rate[3] > 0 ? clamp((t - this.rate[2]) / this.rate[3], 0, 1) : 1, was = this.rate[0] + (this.rate[1] - this.rate[0]) * u;
    this.at = this.where(t) % len; this.mark = t; this.rate = [was, r, t, Math.max(0.01, ramp)];
    v.setRate(was, r, t, Math.max(0.01, ramp));
  }
  stop(fade = 0.35) {
    if (this.out) return;
    this.out = true; playing.delete(this);
    if (this.voice) this.voice.stop(fade);
    const e = shelf.get(this.id); if (e) e.used = now();
    if (focus === this) { focus = null; level(0.4); }
    if (!playing.size) { clearInterval(timer); timer = 0; }
    setTimeout(this.over, fade * 1000 + 40);
  }
}
/** A voice, or the score's own piece: 12 dB down in 0.12 s, back in 0.6. */
function yieldTo() {
  const k = audio.giving(), g = k || audio.cueOn() ? Math.pow(10, -(SPEECH - BUS[k]) / 20) : 1;
  if (g === give) return;
  const less = g < give; give = g; level(less || k ? 0.12 : 0.6);
}
audio.onGive(yieldTo);
export function setGive(db) { const g = Math.pow(10, -Math.max(0, +db || 0) / 20); if (g === extra) return; const less = g < extra; extra = g; level(less ? 0.12 : 0.6); }
// he starts after you: not even the twentieth of a second is waited for. A bang is heard alone, and so is what comes after it.
events.on('chase', (e) => { if (e && e.state === 'pursue' && playing.size) heed(true); });
events.on('scare', () => { bang = now(); hushTo = bang + 1; if (playing.size) heed(false); });
const level = (ramp) => { for (const h of playing) h.apply(ramp); };

/** Danger, or a scare: nothing is heard after 0.2 s. It comes back 1.5 s after the last of the danger, 1 s after the scare. */
function heed(on, t = now()) {
  if (on) safeAt = t + 1.5;
  if (t < hushTo) { safeAt = Math.max(safeAt, hushTo); on = true; }
  if (on) { if (!danger) { danger = true; level(HUSH); } } else if (danger && t > safeAt) { danger = false; level(1.2); }
}
/** Twenty times a second while there is music: does he need to be heard? */
function tick() {
  const t = now();
  if (G.scares && t < hushTo && t < bang + 4) { try { if (G.scares.state().running) hushTo = t + 1; } catch (err) { /* no scares */ } }
  heed(tuneDanger(), t);
  for (const h of [...playing]) {
    if (!h.voice) h.begin();
    else if (h.voice.dead()) { if (h.own) h.stop(0); else { h.voice = null; h.begin(); } }
    else if (!h.own && h.dying && h.rate[1] === 1 && t > h.checked) {              // a friend's: this machine's sound may have stood still for a while
      h.checked = t + 2; const p = h.phase(), len = h.def.takes[0][1]; if (p < 0) continue;
      let d = (t - h.t0 - p) % len; if (d > len / 2) d -= len; if (d < -len / 2) d += len;
      if (Math.abs(d) > 0.15) { h.voice.stop(0.15); h.voice = null; h.begin(); }
    }
  }
}

const SILENT = () => ({ stop() {}, setPos() {}, setVolume() {}, setRate() {}, retime() {}, phase: () => -1, ended: Promise.resolve(), out: true });

export function playTune(id, opts = {}) {
  const def = known(id);
  if (!def || typeof audio.playLoopBuffer !== 'function') return SILENT();
  const h = new Handle(id, def, opts || {});
  if (!playing.size) { danger = tuneDanger() || now() < hushTo; if (danger) safeAt = Math.max(hushTo, now() + 1.5); yieldTo(); }
  playing.add(h);
  if (h.own || !focus || focus.out) { focus = h; level(0.4); }                    // your own goes first, whoever is dancing next to you
  if (!timer) timer = setInterval(tick, 50);
  if (shelf.get(id)?.buf) { shelf.get(id).used = now(); h.begin(); } else loadTune(id, () => !h.out).then((ok) => { if (ok) h.begin(); });
  if (h.own) lookAhead();
  return h;
}

export function focusTune(handle) {
  const h = handle && playing.has(handle) ? handle : null;
  if (h === focus) return;
  focus = h; level(0.4);
}

export const tuneHushed = () => danger;

export function tuneDanger() {
  try { const a = G.actors && G.actors.threat && G.actors.threat(); if (a && a.state) return true; } catch (err) { /* nobody */ }
  if (typeof audio.dangerAudible !== 'function') return false;
  if (G.night !== 1) return audio.dangerAudible();
  // Night 1: the porter stands at the desk with a tune on his lips and means no harm. Only when he comes along with it is it a sign to heed.
  const g = G.actors && G.actors.get ? G.actors.get('gideon') : null, l = [];
  if (!audio.dangerAudible(l)) return false;
  return !g || g.speed > 0.1 || l.some((x) => x[0] !== 'hum_waltz' && x[1] > 0.05);
}

export async function sagTune(h, { seconds = 1.5, to = 0.8 } = {}) {
  if (!h || h.out || !h.apply) return;
  const wait = (s) => new Promise((r) => setTimeout(r, s * 1000));
  h.setRate(to, seconds);
  await wait(seconds * 0.8); if (h.out) return;
  h.setRate(0.25, seconds * 0.35); h.dying = 0; h.apply(seconds * 0.4);            // the last of it winds right down
  await wait(seconds * 0.4); h.stop(0.05);
}

export async function heKnows(h, pos) {
  const his = h && TUNES.hums[h.id], file = his ? fetchFile(his).then((b) => decodeTune(his, b)) : Promise.resolve(null);
  await sagTune(h);
  await new Promise((r) => setTimeout(r, 1200));
  const buf = await Promise.race([file, new Promise((r) => setTimeout(r, 300, null))]);
  if (G.state !== 'playing' || tuneDanger()) return false;
  const v = buf && audio.playLoopBuffer(buf, his, { pos, volume: 0.8, fade: 0.01, wet: 0.3 });
  if (v) setTimeout(() => v.stop(0.05), his.takes[0][1] * 1000 - 60); else audio.play('hum_close', { pos, volume: 0.8, maxDist: 40 });
  return true;
}

/** Tests. */
export const tunesDebug = () => ({ danger, give, extra, focus: focus && focus.id, held: [...shelf].filter(([, e]) => e.buf).map(([id]) => id), files: [...shelf].filter(([, e]) => e.raw).map(([id]) => id), playing: [...playing].map((h) => ({ id: h.id, own: h.own, aim: h.aim, phase: h.phase(), on: !!h.voice })) });
