// tunes.js — the ten tunes that go with the ten emotes (CONTRACT7 §5, §6, §9.4). All composed for this game.
//
//   TUNES[id] = { file, gain, takes: [[start, length]] }    one file each, assets/emotes/, fetched when it is wanted and not before
//   loadTune(id)                 → Promise<boolean>          at most 3 stay decoded (2 on phones, none when the night's own sound needs the room), besides those that are playing
//   playTune(id, { pos = null, t0, volume = 1, fade = 0.08 })
//        → { stop(fade = 0.35), setPos(v), setVolume(v, ramp), setRate(r, ramp), phase(), ended }
//        pos null: your own, at your ears; else it comes from there. t0: when beat 1 is (performance.now() / 1000).
//        It may still be loading: it comes in later, at the right place. phase(): seconds into the tune that you hear now, or -1.
//   focusTune(handle | null)     the one tune that is heard; the others go to nothing in 0.4 s
//   tuneDanger()                 his hum or his wheel can be heard from here. Every tune gives way by itself (0.35 s) for as long as it can.
//   sagTune(handle, { seconds = 1.5, to = 0.8 }) → Promise   the tape runs down and stops ("He knows this one")
//   heKnows(handle, pos)         → Promise                   sag, 1.2 s of nothing, then somebody hums, once, from pos (drip and quiet: that
//                                                         very tune; the others: what he always hums, up close)
//
// Without the file, or without sound: the same handle, silent, phase() = -1. The emote goes on by its own clock.

import { G, clamp } from './core.js';
import * as audio from './audio.js';

const tune = (id, length, trim = 0) => ({ file: `emotes/${id}.mp3`, gain: LEVEL * Math.pow(10, trim / 20), takes: [[0.25, length]] });
const LEVEL = 0.5, OWN = 0.7;                     // three metres off: about -26 LUFS in the mix; at your own ears about -23 (the chase plays at -21)
export const TUNES = {
  watch: tune('watch', 17.14286), statue: tune('statue', 20), throne: tune('throne', 18.46154), sharp: tune('sharp', 20.57143), drip: tune('drip', 21.81818),
  surf: tune('surf', 18), boxing: tune('boxing', 22.32558), quiet: tune('quiet', 22.85714), flip: tune('flip', 15.65217), shadow: tune('shadow', 22.15385),
  // two of them he has picked up himself: once through, not a loop
  hums: { drip: { file: 'emotes/hum_drip.mp3', gain: 1, takes: [[0.15, 7.94]] }, quiet: { file: 'emotes/hum_quiet.mp3', gain: 1, takes: [[0.15, 10]] } },
};
const known = (id) => (id !== 'hums' && Object.prototype.hasOwnProperty.call(TUNES, id) ? TUNES[id] : null);

const now = () => performance.now() / 1000;
const small = () => !!(G.assets ? G.assets.tier === 'low' : G.isTouch);

/* ---- the files ---- */

const shelf = new Map();                         // id → { buf, coming, used, failed }
const playing = new Set();                       // handles that have not ended

export function loadTune(id) {
  const def = known(id);
  if (!def) return Promise.resolve(false);
  let e = shelf.get(id);
  if (!e) shelf.set(id, e = { buf: null, coming: null, used: 0, failed: 0 });
  e.used = now();
  if (e.buf) return Promise.resolve(true);
  if (e.coming) return e.coming;
  if (e.failed && now() - e.failed < 20) return Promise.resolve(false);           // not again for every dance
  return (e.coming = fetchTune(def).then((buf) => {
    e.coming = null; e.buf = buf; e.failed = buf ? 0 : now(); e.used = now();
    tidy(id);
    return !!buf;
  }));
}
async function fetchTune(def) {
  try {
    let bytes = null;
    if (G.assets) bytes = await G.assets.load(def.file, { as: 'buffer', priority: 5 });
    else { const r = await fetch(new URL('../assets/' + def.file, import.meta.url)); if (r.ok) bytes = await r.arrayBuffer(); }
    if (!bytes || bytes.byteLength < 2000) return null;
    const buf = await audio.decode(bytes, { rate: small() ? 22050 : 32000 });
    return buf && buf.duration > def.takes[0][0] + def.takes[0][1] ? buf : null;
  } catch (err) { return null; }
}
/** About 3 MB each when decoded (2 on a phone): put down the ones that were heard longest ago; `all`: every one that is not in use (the night's own sound needs the room). */
function tidy(keep, all) {
  const on = new Set([...playing].map((h) => h.id));
  if (all) { for (const [id, e] of shelf) if (e.buf && !on.has(id) && now() - e.used > 2) e.buf = null; return; }
  const idle = [...shelf].filter(([id, e]) => e.buf && id !== keep && !on.has(id)).sort((a, b) => a[1].used - b[1].used);
  let have = 0; for (const e of shelf.values()) if (e.buf) have++;
  while (have > (small() ? 2 : 3) && idle.length) { idle.shift()[1].buf = null; have--; }
}

audio.countGuests(() => { let n = 0; for (const e of shelf.values()) if (e.buf) n += e.buf.length * e.buf.numberOfChannels * 4; return n; }, () => tidy(null, true));

/* ---- playing ---- */

let focus = null, timer = 0, danger = false, safeAt = 0;

class Handle {
  constructor(id, def, o) {
    this.id = id; this.def = def; this.own = !o.pos;
    this.pos = o.pos ? { x: o.pos.x, y: o.pos.y, z: o.pos.z } : null;
    this.t0 = Number.isFinite(o.t0) ? o.t0 : now();
    this.vol = clamp(o.volume ?? 1, 0, 4); this.fade = o.fade ?? 0.08;
    this.voice = null; this.out = false; this.dying = 1; this.checked = 0;
    this.rate = [1, 1, 0, 0]; this.at = 0; this.mark = 0;                          // rate: from, to, when, how long; `at` seconds into the tune at `mark`
    this.ended = new Promise((res) => { this.over = res; });
  }
  get aim() { return this.vol * (this.own ? OWN : 1) * this.dying * (danger || (focus && focus !== this && !focus.out) ? 0 : 1); }
  begin() {
    if (this.out || this.voice) return;
    const e = shelf.get(this.id); if (!e || !e.buf) return;
    const len = this.def.takes[0][1];
    // where the tune ought to be when the first of it is heard; for the first tenth of a second it is simply let off at the beginning
    const place = (heard) => { let p = heard - this.t0; if (p < 0.12) p = 0; return (p % len + len) % len; };
    const fresh = now() - this.t0 < 0.1;
    this.voice = audio.playLoopBuffer(e.buf, this.def, { pos: this.pos, volume: this.aim, fade: fresh ? 0.004 : this.fade, phase: place, wait: this.t0 - now() });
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
  /** Beat 1 was at another moment (a friend started again): the next tick moves the sound there. */
  retime(t0) { if (Number.isFinite(t0)) { this.t0 = t0; this.checked = 0; } }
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
const level = (ramp) => { for (const h of playing) h.apply(ramp); };

/** Ten times a second while there is music: does he need to be heard? */
function tick() {
  const d = tuneDanger(), t = now();
  if (d) { safeAt = t + 1.5; if (!danger) { danger = true; level(0.35); } } else if (danger && t > safeAt) { danger = false; level(1.2); }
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
  if (!playing.size) danger = tuneDanger();
  playing.add(h);
  if (h.own || !focus || focus.out) { focus = h; level(0.4); }                    // your own goes first, whoever is dancing next to you
  if (!timer) timer = setInterval(tick, 100);
  if (shelf.get(id)?.buf) h.begin(); else loadTune(id).then((ok) => { if (ok) h.begin(); });
  return h;
}

export function focusTune(handle) {
  const h = handle && playing.has(handle) ? handle : null;
  if (h === focus) return;
  focus = h; level(0.4);
}

export function tuneDanger() {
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
  const his = h && TUNES.hums[h.id], file = his ? fetchTune(his) : Promise.resolve(null);
  await sagTune(h);
  await new Promise((r) => setTimeout(r, 1200));
  const buf = await Promise.race([file, new Promise((r) => setTimeout(r, 300, null))]);
  if (G.state !== 'playing' || tuneDanger()) return false;
  const v = buf && audio.playLoopBuffer(buf, his, { pos, volume: 0.8, fade: 0.01, wet: 0.3 });
  if (v) setTimeout(() => v.stop(0.05), his.takes[0][1] * 1000 - 60); else audio.play('hum_close', { pos, volume: 0.8, maxDist: 40 });
  return true;
}

/** Tests. */
export const tunesDebug = () => ({ danger, focus: focus && focus.id, held: [...shelf].filter(([, e]) => e.buf).map(([id]) => id), playing: [...playing].map((h) => ({ id: h.id, own: h.own, aim: h.aim, phase: h.phase(), on: !!h.voice })) });
