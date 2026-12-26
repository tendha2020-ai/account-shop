// wheelui.js — the emotes at hand (CONTRACT9 §2): ten places on two rings, a board with all of them, and on touch a strip to
// switch by while you dance. It is no modal: time, sound and the ward go on, only looking is paused, and one step closes it.
//
//   initWheel()     makes G.wheel (wheel.js calls it, once the title stands); builds nothing until it is opened
//   G.wheel         { open(), close(), isOpen, board, digit(n), tap(), step(d), places(), put(id, n), ownAgain(), stripTop(),
//                     quietFor(), mayHaunt(), update(dt) }
//
// Keyboard: 1-0 at any time; G short: the last one again; G held: the wheel, flick the mouse, let go; Tab or the mouse wheel:
// all of them, and there 1-0 keeps the one pointed at. Touch: EMOTE, then one; while it runs the strip; on the board a long
// press keeps one. Gamepad: D-pad up the same way with the right stick, LB / RB before and next, X all of them / keep.
// What may be done and when is G.emotes' business (play, why, whyText); the moves are emotes.js's.
//
// Also here: the one quiet surprise that needs no other part (CONTRACT7 §6 a), "he knows this one".

import { THREE, G, events, saveSettings } from './core.js';
import { input, pressed, released, held, heldFor, vibrate } from './input.js';
import { EMOTES, CHARACTERS, ownOf, placesOf, emoteById, loopSeconds, goes } from './emotedata.js';
import * as audio from './audio.js';

const S = (d) => '<svg viewBox="0 0 24 24" aria-hidden="true">' + d + '</svg>';
/** Ours, drawn for this wheel: one small line picture each. */
export const ICONS = {
  watch: S('<circle cx="12" cy="14.5" r="6"/><path d="M12 11v3.5l2.4 1.6"/><path d="M10.6 8.6V7h2.8v1.6"/><path d="M12 7c0-3 2.5-4.5 6-3.5"/>'),
  statue: S('<path d="M5 21h14M7 21v-3h10v3"/><path d="M8.5 18c0-3 1-4.3 2.4-4.8v-1.4a3.4 3.4 0 1 1 2.6 0v1.4c1.4.5 2.2 1.8 2.2 4.8"/><path d="m12.4 14.6-1 1.6 1.3 1.2"/>'),
  throne: S('<path d="M7.5 14.5V5l2 1.8L12 4l2.5 2.8 2-1.8v9.5"/><path d="M7 14.5h10"/><circle cx="8.5" cy="18.3" r="2.7"/><circle cx="16.3" cy="19.3" r="1.7"/>'),
  sharp: S('<path d="M5 20 8.5 6.5 12 9l3.5-2.5L19 20"/><path d="m12 9-1.3 3 1.3 7 1.3-7z"/><path d="M18.5 3.5v3M17 5h3"/>'),
  drip: S('<path d="M12 3v18M8 21h8M7 5c0-2.4 5-2.4 5 0"/><path d="M4.6 5.6h4.8v4.6L7 12.2l-2.4-2z"/><path d="M7 12.2c0 4 1.4 5.8 5 5.8"/>'),
  surf: S('<path d="M3 14.5h18l-1.5 2.5h-15z"/><circle cx="7" cy="19.6" r="1.4"/><circle cx="17" cy="19.6" r="1.4"/><path d="M12 14.5V4c3.8 1 5.6 4 5.6 7.5H12"/>'),
  boxing: S('<path d="M8 15.5V9.2C8 6.6 9.6 5 12.2 5h1.6C16.4 5 18 6.8 18 9.2v2.4c0 1.8-.8 2.8-1.6 3.9"/><path d="M8 11.5c-2.6 0-3.4-1-3.4-2.4S5.6 7 7 7c.6 0 1 .2 1.3.5"/><path d="M8 15.5h8.4V19H8z"/>'),
  quiet: S('<path d="M5 14v-2.5a7 7 0 0 1 14 0V14"/><path d="M5 13.5h2.6v5.3H6.4A1.4 1.4 0 0 1 5 17.4zM19 13.5h-2.6v5.3h1.2a1.4 1.4 0 0 0 1.4-1.4z"/><path d="M12 11v4.4M12 18.3v.1"/>'),
  flip: S('<path d="M19.5 12.5a7.5 7.5 0 1 1-3-6"/><path d="m16.8 2.8.2 4-4 .2"/><circle cx="12" cy="9.8" r="1.4"/><path d="M12 11.2v3M9.8 12.4h4.4M12 14.2l-1.8 2.4M12 14.2l1.8 2.4"/>'),
  shadow: S('<circle cx="8.5" cy="5" r="2"/><path d="M8.5 7v6l-2 5M8.5 13l2 5M5 11l3.5-2.6L12 11"/><path class="is-fill" d="M12.5 20.5 14 15l4.5-3.4 2 1.4-3 3.4 1.6 3.1z"/>'),
  roundup: S('<path d="M5.5 21 14 9.6"/><path d="m11.8 8 4.4 3.3"/><path d="M12.6 7c.1-2 .8-3.3 2.3-4.2M14.8 7.6c.8-2 2-3 3.7-3.3M16.8 10c1.3-1.4 2.6-1.9 4.2-1.7"/><ellipse cx="6.2" cy="7.2" rx="3.7" ry="2.3"/><path d="M9.2 8.6c1.3 1.7.7 3.6-.9 4.7"/>'),
  reflex: S('<path d="m13.4 3 6.6 3.8-4.6 3.8-4-2.3z"/><path d="M13.2 9.4 9.4 16"/><path d="M3 10.5h2.8M3.4 14l2.3-1M4.8 7l1.9 1.6"/><path d="M4 19.5h8.5c2 0 3 .8 3.6 2"/>'),
  sitcom: S('<rect x="3.8" y="8" width="16.4" height="12" rx="1.8"/><path d="M8.2 3.2 12 8l3.8-4.8"/><path d="M8.8 14.4c1.7 2.3 4.7 2.3 6.4 0"/><path d="M9.3 11.6v.1M14.7 11.6v.1"/>'),
  consult: S('<path d="M8 5H6.8A1.3 1.3 0 0 0 5.5 6.3v13.2a1.3 1.3 0 0 0 1.3 1.3h10.4a1.3 1.3 0 0 0 1.3-1.3V6.3A1.3 1.3 0 0 0 17.2 5H16"/><path d="M8.8 3.3h6.4v3.2H8.8z"/><path d="m8.6 11.8 1.5 1.6 2.7-3.2M8.6 17h6.8"/>'),
  visit: S('<path d="M8.2 14.6c-2.6-.6-4.2-2.3-4-3.7.2-1.2 1.9-1 3.2.1V5.6a1.3 1.3 0 0 1 2.6 0V4a1.3 1.3 0 0 1 2.6 0v1.3a1.3 1.3 0 0 1 2.6 0v1.6a1.3 1.3 0 0 1 2.6 0v4.2c0 2.2-1.7 3.7-4 3.7z"/><path d="M10 14.8l-.6 1.5h3l-.6-1.5M11 16.3c-1.6 2.2 1.7 3.2 0 5.5"/>'),
  bless: S('<circle cx="12" cy="4.6" r="2.2"/><path d="M12 7v4.4M12 11.4 6.6 18h10.8z"/><path d="M11.8 8.6 8 10.6l-2.6 3.8M12.2 8.6l3.8 2 2.6 3.8"/><path d="M10 18l-.8 3M14 18l1.6 2.4h2"/>'),
  bedside: S('<path d="M4.4 9.2c4.8 1.4 10.4 1.4 15.2 0-1.2 3.6-1.2 6.6 0 10-4.8-1.2-10.4-1.2-15.2 0 1.2-3.4 1.2-6.4 0-10z"/><path d="M9.4 14.6c1.6 1 3.6 1 5.2 0"/><path d="M13 3h3.6L13 6.8h3.6M18.4 5.2h2l-2 2.2h2"/>'),
  halo: S('<ellipse cx="13.4" cy="5.6" rx="5.6" ry="2" transform="rotate(14 13.4 5.6)"/><path d="M7.4 14.4a4.6 4.6 0 0 1 9.2 0 4.6 4.6 0 0 1-9.2 0z"/><path d="M4.6 21.6c.8-1.6 2.4-2.6 4.6-2.8M19.4 21.6c-.8-1.6-2.4-2.6-4.6-2.8"/><path d="M10.3 15.4c1 1 2.4 1 3.4 0"/>'),
  sugar: S('<path d="M8 12c0-3 1.6-4.8 4-4.8S16 9 16 12s-1.6 4.8-4 4.8S8 15 8 12z"/><path d="M8.2 11 3.6 7.8c.5 2.8.5 5.6 0 8.4L8.2 13M15.8 11l4.6-3.2c-.5 2.8-.5 5.6 0 8.4L15.8 13"/><path d="M13.6 7.6c-2 2.4-3 5.4-3.2 8.6"/>'),
  getwell: S('<path d="m7.4 13 4.6 8.4 4.6-8.4z"/><path d="M12 13.4V9.6M9.6 13 7.4 9.8M14.4 13l2.2-3.2"/><circle cx="12" cy="6.4" r="2.6"/><circle cx="5.8" cy="7.8" r="2"/><path d="M18.4 9.4c1.8 0 2.6 1.2 2.2 3-1.4 0-2.4-1-2.2-3z"/>'),
  all: S('<path d="M4.5 4.5h3.4v3.4H4.5zM10.3 4.5h3.4v3.4h-3.4zM16.1 4.5h3.4v3.4h-3.4zM4.5 10.3h3.4v3.4H4.5zM10.3 10.3h3.4v3.4h-3.4zM16.1 10.3h3.4v3.4h-3.4zM4.5 16.1h3.4v3.4H4.5zM10.3 16.1h3.4v3.4h-3.4zM16.1 16.1h3.4v3.4h-3.4z"/>'),
};
const ALONG = ', comes with you when you walk';                            // (and a small » at its picture)
const NAMES = { casey: 'CASEY', tendha: 'TENDHA', lala: 'LALA', angelina: 'ANGELINA' };
const ROWS = [...CHARACTERS.filter((c) => c !== 'casey').slice(0, 2), 'casey', ...CHARACTERS.filter((c) => c !== 'casey').slice(2)].map((ch) => [ch, ch === 'casey' ? 'EVERYBODY' : NAMES[ch]]);      // fixed for good: a hand learns where things are
/* The disc in units of 200: the middle, the inner ring (1-5), the outer ring (6-0). The same direction is the same column. */
const R = 200, MID = 50, RING = [[52, 122], [124, 198]], STEP = 72;
const HOLD = 0.22, KEEP = 0.5, WAIT = 4;                                    // s: G longer than this is the wheel; a finger this long keeps an emote; a wish is good for
const DEAD = 26, OUT = 95, MAX = 150;                                       // mouse: the way from the middle, px
const pt = (r, deg) => { const t = ((deg - 90) * Math.PI) / 180; return (R + r * Math.cos(t)).toFixed(1) + ' ' + (R + r * Math.sin(t)).toFixed(1); };
function sector(i) {
  const [a, b] = RING[i / 5 | 0], m = (i % 5) * STEP, g = 1.1, w = STEP / 2, d0 = w - (g / a) * 57.3, d1 = w - (g / b) * 57.3;
  return 'M' + pt(a, m - d0) + 'L' + pt(b, m - d1) + 'A' + b + ' ' + b + ' 0 0 1 ' + pt(b, m + d1) + 'L' + pt(a, m + d0) + 'A' + a + ' ' + a + ' 0 0 0 ' + pt(a, m - d0) + 'Z';
}
const key = (i) => (i < 0 ? '' : String((i + 1) % 10));
const now = () => performance.now() / 1000;
/** A name on short lines, as even as it goes. */
function halves(t) {
  let at = -1, best = 1e9;
  for (let i = 1; i < t.length; i++) if (t[i] === ' ') { const d = Math.max(i, t.length - i - 1); if (d < best) { best = d; at = i; } }
  if (at < 0) return t;
  const l = [t.slice(0, at), t.slice(at + 1)];
  return l.map((x) => (x.length > 12 ? x.replace(' ', '\n') : x)).join('\n');                // (one long name: three lines)
}

export function initWheel() {
  let root = null, els = null, isOpen = false, page = 'ring', keep = null, who = '', list = [], sel = -1, sx = 0, sy = 0;
  let hold = false, up = false, walked = false, wanted = null, forWhom = '', dirty = true, moved = false;
  const cur = () => (G.who ? G.who.current() : G.settings.character) || 'casey';
  const self = () => (G.emotes && G.emotes.self) || null;
  let fresh = '';                                                            // while the news of a switch goes round, `self` is still the old one
  const nowOn = () => fresh || (self() ? self().id : '');

  /* ------------------------------------------------------------ the ten places */

  let cache = null, cacheOf = '';
  function places() {
    const ch = cur();
    if (!cache || cacheOf !== ch) { cacheOf = ch; cache = placesOf(ch, G.settings.emotePlaces && G.settings.emotePlaces[ch]); }
    return cache;
  }
  function store(l) {
    const ch = cur(), all = { ...(G.settings.emotePlaces || {}) };
    if (l) all[ch] = l; else delete all[ch];
    G.settings.emotePlaces = all; cache = null; dirty = true;
    saveSettings(); refresh();
  }
  /** Emote `id` on place n (1..10). If it lies on another place already, the two change over. */
  function put(id, n) {
    if (!emoteById(id) || !(n >= 1 && n <= 10)) return false;
    const l = places().slice(), i = l.indexOf(id), o = l[n - 1];
    l[n - 1] = id; if (i >= 0) l[i] = o;
    store(l);
    return true;
  }
  const ownAgain = () => store(null);

  /* ------------------------------------------------------------------ the DOM */

  function build() {
    if (root) return;
    root = document.createElement('div');
    root.id = 'wheel'; root.className = 'dg-wheel'; root.dataset.ui = '';
    const ten = [...Array(10).keys()];
    root.innerHTML = '<div class="dg-wheel__disc" role="menu" aria-label="Emotes"><svg class="dg-wheel__ring" viewBox="0 0 400 400" aria-hidden="true">'
      + ten.map((i) => '<path data-i="' + i + '" d="' + sector(i) + '"/>').join('') + '<circle data-i="mid" cx="200" cy="200" r="' + MID + '"/></svg>'
      + ten.map((i) => { const [a, b] = RING[i / 5 | 0], [x, y] = pt((a + b) / 2 + (i === 7 || i === 8 ? 8 : i > 0 && i < 5 ? 3 : 0), (i % 5) * STEP).split(' ').map(Number); return '<div class="dg-wheel__s' + (i > 4 ? ' is-out' : '') + (i % 5 === 2 || i % 5 === 3 ? ' is-low' : i % 5 === 4 ? ' is-west' : '') + '" role="menuitem" style="left:' + x / 4 + '%;top:' + y / 4 + '%"><em><i></i><b></b></em><span></span></div>'; }).join('')
      + '<div class="dg-wheel__mid"><b></b><i>' + ICONS.all + '</i><span></span></div><div class="dg-wheel__dot"></div></div>'
      + '<div class="dg-all" role="menu" aria-label="All emotes">'
      + ROWS.filter(([ch]) => ownOf(ch).length).map(([ch, name]) => '<h4 data-ch="' + ch + '">' + name + '</h4><div class="dg-all__row">' + ownOf(ch).map((e) => '<div class="dg-all__c' + (e.go ? ' is-go' : '') + '" role="menuitem" data-id="' + e.id + '" aria-label="' + e.name + (e.go ? ALONG : '') + '"><i></i><b>' + (ICONS[e.id] || '') + '</b><span></span></div>').join('') + '</div>').join('')
      + '<p class="dg-all__tip"></p><div class="dg-all__foot"><div data-do="ring" role="button">Back to the ten</div><div data-do="own" role="button">Own five again</div></div><div class="dg-wheel__dot"></div></div>';
    document.body.appendChild(root);
    const $ = (q) => root.querySelector(q), $$ = (q) => [...root.querySelectorAll(q)];
    els = { disc: $('.dg-wheel__disc'), paths: $$('path[data-i]'), slices: $$('.dg-wheel__s'), mid: $('circle'), who: $('.dg-wheel__mid b'), hint: $('.dg-wheel__mid span'), midIcon: $('.dg-wheel__mid i'), dot: $('.dg-wheel__disc .dg-wheel__dot'),
      all: $('.dg-all'), cells: $$('.dg-all__c'), items: $$('.dg-all__c, .dg-all__foot div'), tip: $('.dg-all__tip'), cur: $('.dg-all .dg-wheel__dot'), heads: $$('.dg-all h4') };
    for (const c of els.cells) c.lastChild.textContent = emoteById(c.dataset.id).name;
    const over = (el, i) => { el.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'touch' && !input.locked) { moved = true; light(i); } }); el.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch' && !input.locked && sel === i) light(-1); }); };
    els.paths.forEach((p, i) => { over(p, i); p.addEventListener('pointerdown', (e) => { e.preventDefault(); take(i); }); });
    els.mid.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'touch' && !input.locked) light(-1); });
    els.mid.addEventListener('pointerdown', (e) => { e.preventDefault(); if (!keep) turn(); });
    // on the board a tap plays and half a second keeps; a finger that wandered off meant neither
    let press = null;
    const drop = () => { if (press) { clearTimeout(press.timer); press.el.classList.remove('is-down'); press = null; } };
    els.items.forEach((el, i) => {
      over(el, i);
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault(); drop();
        if (e.pointerType === 'mouse') { take(i); return; }
        el.classList.add('is-down');
        press = { el, id: e.pointerId, x: e.clientX, y: e.clientY, timer: el.dataset.id ? setTimeout(() => { if (press && isOpen) { drop(); vibrate(20); startKeep(el.dataset.id); } }, KEEP * 1000) : 0 };
      });
      el.addEventListener('pointermove', (e) => { if (press && e.pointerId === press.id && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) drop(); });
      el.addEventListener('pointerup', (e) => { if (press && e.pointerId === press.id) { drop(); take(i); } });
      el.addEventListener('pointercancel', drop);
    });
    // a touch on the wheel is the wheel's: it must not reach the canvas or make a ghost click
    root.addEventListener('touchstart', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
  }
  const text = (el, t) => { if (el.textContent !== t) el.textContent = t; };
  /** What lies where, what runs, and how the hand in use does it. */
  function refresh() {
    paintStrip();
    if (!root) return;
    const ch = cur(), l = places(), on = nowOn(), mode = input.mode;
    list = l;
    if (forWhom !== ch) { forWhom = ch; els.heads.forEach((h) => h.classList.toggle('is-own', h.dataset.ch === ch)); }
    els.slices.forEach((s, i) => { const e = emoteById(l[i]); if (s.dataset.id !== e.id) { s.dataset.id = e.id; s.querySelector('b').innerHTML = ICONS[e.id] || ''; text(s.lastChild, halves(e.name)); s.setAttribute('aria-label', e.name + (e.go ? ALONG : '')); s.classList.toggle('is-go', !!e.go); } text(s.querySelector('i'), key(i)); s.classList.toggle('is-now', e.id === on); });
    els.cells.forEach((c) => { text(c.firstChild, key(l.indexOf(c.dataset.id))); c.classList.toggle('is-now', c.dataset.id === on); });
    root.classList.toggle('is-keep', !!keep);
    text(els.who, keep ? 'Keep it' : NAMES[ch] || ''); text(els.hint, keep ? 'where?' : mode === 'gamepad' ? 'X: ALL' : 'ALL');
    const mi = keep || 'all'; if (els.midIcon.dataset.id !== mi) { els.midIcon.dataset.id = mi; els.midIcon.innerHTML = ICONS[mi] || ''; }
    text(els.tip, mode === 'touch' ? 'Tap one. Hold one to keep it on the wheel.' : mode === 'gamepad' ? 'A: start. X: keep it on the wheel.' : 'Click one, or press 1 to 0 to keep it there.');
  }
  function light(i) {
    if (i === sel) return;
    sel = i;
    const ring = page === 'ring';
    els.paths.forEach((p, k) => p.classList.toggle('is-on', ring && k === i));
    els.slices.forEach((p, k) => p.classList.toggle('is-on', ring && k === i));
    els.items.forEach((p, k) => p.classList.toggle('is-on', !ring && k === i));
    if (i >= 0) { try { audio.play('ui_hover', { volume: 0.35 }); } catch { /* no sound */ } }
  }
  function show(p) {
    page = p; light(-1); sx = sy = 0; moved = false;
    root.classList.toggle('is-all', p === 'all');
    document.body.classList.toggle('dg-wheel-all', p === 'all');
    els.dot.style.opacity = els.cur.style.opacity = '0';
    refresh();
  }

  /* ----------------------------------------------------- pointing without a pointer */

  /** The mouse while it is captured: on the disc its way from the middle, on the board an arrow of its own. */
  function move(dx, dy) {
    if (up) return;
    sx += dx; sy += dy;
    if (page === 'all') return arrow();
    const L = Math.hypot(sx, sy), k = L > MAX ? MAX / L : 1;
    sx *= k; sy *= k;
    const l = L * k, u = l < DEAD ? (l / DEAD) * MID : l < OUT ? 52 + ((l - DEAD) / (OUT - DEAD)) * 70 : 124 + ((l - OUT) / (MAX - OUT)) * 70;
    els.dot.style.opacity = '1';
    els.dot.style.left = 50 + (l ? (sx / l) * u : 0) / 4 + '%'; els.dot.style.top = 50 + (l ? (sy / l) * u : 0) / 4 + '%';
    light(l < DEAD ? -1 : sectorOf(sx, sy) + (l < OUT ? 0 : 5));
  }
  const sectorOf = (x, y) => Math.round((((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360) / STEP) % 5;
  function arrow() {
    const b = els.all.getBoundingClientRect();
    sx = Math.max(-b.width / 2, Math.min(b.width / 2, sx)); sy = Math.max(-b.height / 2, Math.min(b.height / 2, sy));
    const x = b.left + b.width / 2 + sx, y = b.top + b.height / 2 + sy;
    els.cur.style.opacity = '1'; els.cur.style.left = b.width / 2 + sx + 'px'; els.cur.style.top = b.height / 2 + sy + 'px';
    let hit = -1; els.items.forEach((el, i) => { const r = el.getBoundingClientRect(); if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) hit = i; });
    moved = true; light(hit);
  }
  /** The right stick, every frame: half way the inner ring, full the outer; what it pointed at stays when it springs back. */
  let was = 0, steady = 0, stepT = 0, stickAt = 0;
  function stick(x, y) {
    const t = now(), dt = Math.min(0.1, t - stickAt), L = Math.hypot(x, y), falling = L < was - 0.03; stickAt = t; was = L;
    if (up) return;
    if (page === 'all') {
      if (L < 0.4) { stepT = 0; return; }
      if ((stepT -= dt) > 0) return;
      stepT = stepT < -0.05 ? 0.32 : 0.16;
      if (Math.abs(x) > Math.abs(y)) step(x > 0 ? 1 : -1); else step(y > 0 ? 5 : -5);
      return;
    }
    steady = falling ? 0 : steady + dt;
    if (L < 0.3 || falling || (sel >= 5 && L < 0.85 && steady < 0.12)) return;
    light(sectorOf(x, y) + (L < 0.85 ? 0 : 5));
  }
  /** Before / next: on the open wheel what is pointed at; while you dance the emote itself. */
  function step(d) {
    if (isOpen) {
      const n = page === 'all' ? els.items.length : 10;
      moved = true;
      light(sel < 0 ? (page === 'all' ? Math.max(0, els.cells.findIndex((c) => c.classList.contains('is-now'))) : d > 0 ? 0 : n - 1) : page === 'all' ? Math.max(0, Math.min(n - 1, sel + d)) : (sel + d + n) % n);
      return true;
    }
    const s = self(); if (!s) return false;
    const l = places(), i = l.indexOf(s.id);
    return play(l[i < 0 ? (d > 0 ? 0 : 9) : (i + d + 10) % 10]);
  }

  /* ------------------------------------------------------------- open, turn, close */

  function mayOpen() {
    const p = G.player;
    if (G.state !== 'playing' || !input.enabled || !p) return false;
    if (G.hud && G.hud.isModalOpen && G.hud.isModalOpen()) return false;
    return true;
  }
  const walking = () => input.moveX * input.moveX + input.moveY * input.moveY > 0.04;
  function open() {
    if (isOpen || !mayOpen()) return false;
    who = cur(); build();
    if (!G.emotes && G.wantEmotes) G.wantEmotes();
    try { if (G.view) G.view.ensureBody(); if (G.emotes && G.emotes.preload) G.emotes.preload(who); } catch (err) { console.warn('[wheel]', err); }
    isOpen = true; keep = null; up = false; walked = walking(); was = steady = 0;              // (feet that move already go on: only a new step closes it)
    show('ring');
    root.classList.add('is-open');
    document.body.classList.add('dg-wheel-open');
    mark(true);
    input.grab = grab;
    try { audio.play('ui_hover', { volume: 0.5 }); } catch { /* no sound */ }
    return true;
  }
  const mark = (on) => { const b = document.querySelector('.tc-emote'); if (b) b.classList.toggle('is-on', on); };
  function close() {
    if (!isOpen) return;
    isOpen = false; keep = null; hold = false;                                // G still down does not open it again: that takes a new press
    root.classList.remove('is-open');
    document.body.classList.remove('dg-wheel-open', 'dg-wheel-all');
    mark(false);
    if (input.grab === grab) input.grab = null;
  }
  /** The ten, or all of them. */
  function turn() { if (!isOpen) return; keep = null; up = false; show(page === 'ring' ? 'all' : 'ring'); try { audio.play('ui_hover', { volume: 0.5 }); } catch { /* no sound */ } }
  function startKeep(id) { if (!id) return; show('ring'); keep = id; refresh(); }
  /** What is pointed at (i), taken. */
  function take(i) {
    if (!isOpen) return false;
    if (page === 'ring') {
      if (!(i >= 0)) { if (!keep) turn(); return false; }
      if (keep) { const id = keep; keep = null; put(id, i + 1); show('all'); flash(id); return true; }
      return play(list[i]);
    }
    const el = els.items[i]; if (!el) return false;
    if (el.dataset.id) return play(el.dataset.id);
    if (el.dataset.do === 'ring') turn(); else { ownAgain(); els.cells.forEach((c) => { if (places().includes(c.dataset.id)) flash(c.dataset.id); }); }
    return true;
  }
  function flash(id) { const c = els.cells.find((x) => x.dataset.id === id); if (!c) return; c.classList.remove('is-put'); void c.offsetWidth; c.classList.add('is-put'); }
  const grab = {
    pick: () => take(sel),
    close: () => { if (keep) { keep = null; show('all'); } else close(); },
    turn, step, move, stick,
    keep: () => { if (page === 'ring' && !keep) turn(); else if (page === 'all' && sel >= 0) startKeep(els.items[sel].dataset.id); },
    up: () => { if (hold) up = true; },
  };

  /* ------------------------------------------------------------------- do it */

  function toast(t) { if (t && G.hud && G.hud.toast) G.hud.toast(t, 1.4); }
  /** → 'on' | 'wait' | false. Nothing is lost by asking: what cannot be now, waits a moment (emotes.js). */
  function play(id) {
    hold = false; close();
    if (!emoteById(id)) return false;
    if (!G.emotes) {                                                         // its files are still on their way
      wanted = { id, till: now() + WAIT, still: !walking() }; if (G.wantEmotes) G.wantEmotes();
      toast('In a moment.');
      return 'wait';
    }
    wanted = null;
    if (goes(id) && self() && self().id === id && now() - startedAt > 0.7) { G.emotes.stop('key'); vibrate(12); return 'off'; }      // (one that goes along ends with no step: the same button again ends it)
    let r = false;
    try { r = G.emotes.play(id); } catch (err) { console.warn('[wheel]', err); }
    if (r && r !== 'wait') { vibrate(12); return 'on'; }
    try { toast(G.emotes.whyText()); } catch { /* gone */ }
    return r;
  }
  /** 1..10. On the board, with an emote pointed at: that one belongs on this place from now on. */
  function digit(n) {
    if (!(n >= 1 && n <= 10) || !mayOpen()) return false;
    if (isOpen && keep) return take(n - 1);
    const el = isOpen && page === 'all' && sel >= 0 ? els.items[sel] : null;
    if (el && el.dataset.id) { put(el.dataset.id, n); flash(el.dataset.id); return true; }
    return play(places()[n - 1]);
  }
  /** The last one again, from the top; one that goes along: its end. */
  function tap() {
    const id = self() ? self().id : (G.settings.emoteLast || {})[cur()];
    return emoteById(id) ? play(id) : open();
  }

  let saveT = 0;
  function began(e, turnedInto) {
    if (!e || !e.local) return;
    const ch = cur(), t = now();
    if (!turnedInto && t - endedAt >= 20) quietAt = t;                       // (one that follows another gives no new quiet)
    startedAt = t; since = 0; rolled = null; wanted = null; if (sag && !sag.dead) sag = null;
    if (!G.settings.emoteLast || G.settings.emoteLast[ch] !== e.id) { G.settings.emoteLast = { ...(G.settings.emoteLast || {}), [ch]: e.id }; clearTimeout(saveT); saveT = setTimeout(saveSettings, 1500); }
    tell('any'); close(); fresh = e.id; refresh(); showLit(); fresh = '';
  }
  events.on('emote:start', (e) => began(e, false));
  events.on('emote:switch', (e) => began(e && { id: e.id, local: e.local ?? !!(self() && self().id === e.id) }, true));
  events.on('emote:stop', (e) => { if (e && e.local) { endedAt = now(); refresh(); } });
  events.on('character', () => { cache = null; refresh(); });
  events.on('inputmode', () => refresh());
  events.on('state', () => { close(); hold = false; wanted = null; });
  events.on('night:start', () => { cache = null; });
  events.on('night:stop', () => { close(); wanted = null; });

  /* -------------------------------------------------------------- the strip (touch) */

  let strip = null, chips = [], stripOn = false, order = '', tapped = -9;
  function buildStrip() {
    strip = document.createElement('div');
    strip.id = 'strip'; strip.className = 'dg-strip'; strip.dataset.ui = '';
    strip.setAttribute('role', 'toolbar'); strip.setAttribute('aria-label', 'Emotes');
    document.body.appendChild(strip);
    let press = null;                                                        // sideways is the browser's (momentum, snap); a finger that moved is never a tap
    const drop = () => { if (press) { press.el.classList.remove('is-down'); press = null; } };
    strip.addEventListener('pointerdown', (e) => { const el = e.target.closest && e.target.closest('.dg-strip__b'); drop(); if (!el) return; press = { el, id: e.pointerId, x: e.clientX, y: e.clientY, s: strip.scrollLeft }; el.classList.add('is-down'); });
    let pull = null;                                                         // with the other thumb on the stick the browser does not scroll: then the finger pulls it itself
    strip.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') pull = { id: e.pointerId, x: e.clientX, s: strip.scrollLeft, on: false }; });
    const letGo = (e) => { if (pull && e.pointerId === pull.id) { if (pull.on) strip.style.scrollSnapType = ''; pull = null; } };
    strip.addEventListener('pointermove', (e) => { if (press && e.pointerId === press.id && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) drop(); if (pull && e.pointerId === pull.id && (pull.on || Math.abs(e.clientX - pull.x) > 10)) { if (!pull.on) { pull.on = true; pull.x = e.clientX; strip.style.scrollSnapType = 'none'; } strip.scrollLeft = pull.s + pull.x - e.clientX; } });
    strip.addEventListener('pointerup', letGo); strip.addEventListener('pointercancel', letGo); strip.addEventListener('pointercancel', drop);
    strip.addEventListener('pointerup', (e) => {
      if (!press || e.pointerId !== press.id) return;
      const { el, s } = press; drop();
      if (Math.abs(strip.scrollLeft - s) > 10 || !stripOn) return;
      tapped = now();
      if (el.dataset.id) play(el.dataset.id); else if (open()) turn();
    });
  }
  function paintStrip() {
    if (!stripOn) return;
    const l = places(), on = nowOn(), o = l.join();
    if (o !== order) {
      order = o;
      const rest = EMOTES.map((e) => e.id).filter((id) => !l.includes(id));
      strip.innerHTML = [...l, ...rest].map((id) => '<div class="dg-strip__b' + (goes(id) ? ' is-go' : '') + '" role="button" data-id="' + id + '" aria-label="' + emoteById(id).name + (goes(id) ? ALONG : '') + '">' + (ICONS[id] || '') + '</div>').join('') + '<div class="dg-strip__b is-all" role="button" aria-label="All emotes">' + ICONS.all + '<span>ALL</span></div>';
      chips = [...strip.children];
    }
    for (const c of chips) c.classList.toggle('is-now', !!on && c.dataset.id === on);
  }
  function showLit() {
    if (now() - tapped < 2) return;                                         // the buttons never move away under a finger that is tapping them
    const c = stripOn && chips.find((x) => x.classList.contains('is-now')); if (!c) return;
    const l = c.offsetLeft - strip.scrollLeft;
    if (l < 6 || l + c.offsetWidth > strip.clientWidth - 30) strip.scrollTo({ left: c.offsetLeft - (strip.clientWidth - c.offsetWidth) / 2, behavior: G.settings.headBob === false ? 'auto' : 'smooth' });
  }
  function stepStrip() {
    const want = input.mode === 'touch' && G.state === 'playing' && !!self();
    if (want === stripOn) return;
    if (want && !strip) buildStrip();
    stripOn = want;
    if (want) { paintStrip(); }
    strip.classList.toggle('is-on', want);
    document.body.classList.toggle('dg-strip-on', want);
    if (want) showLit();
  }
  /** How far up from the lower edge of the screen the strip reaches, px; 0 without it (view.js keeps the feet above it). */
  let topAt = -1e9, topPx = 0;
  function stripTop() { if (!stripOn) return 0; if (G.realTime - topAt > 0.5 || G.realTime < topAt) { topAt = G.realTime; topPx = innerHeight - strip.getBoundingClientRect().top; } return topPx; }

  /* ----------------------------------------------------------------- every frame */

  function keys() {
    if (hold && (released('emote') || !held('emote'))) {
      // let go: on a slice it starts, in the middle the wheel stays; before there was a wheel it was a tap
      hold = false;
      if (isOpen && sel < 0 && released('emote') && heldFor('emote') < HOLD) { close(); tap(); }              // (a short tap that a slow picture took for a long one)
      else if (isOpen) { if (released('emote') && sel >= 0 && (page === 'ring' || moved)) take(sel); up = false; } else if (released('emote') && heldFor('emote') < HOLD) tap(); else if (released('emote')) open();
      return;
    }
    if (hold && isOpen) return;
    if (G.state !== 'playing' || !pressed('emote')) { if (hold && !isOpen && heldFor('emote') >= HOLD && !open()) hold = false; return; }
    if (isOpen) { close(); return; }
    if (input.mode === 'touch') { open(); return; }
    if (held('emote')) hold = true; else if (heldFor('emote') < HOLD) tap(); else open();
  }
  /** input.js, at the first move of the mouse with G down for long enough: a slow machine must not lose the start of a flick. */
  function flick() { if (!isOpen && (hold || pressed('emote')) && open()) hold = true; return isOpen; }
  function update(dt) {
    keys();
    if (wanted) {
      if (walking()) { if (wanted.still) wanted = null; } else wanted.still = true;
      if (wanted && (now() > wanted.till || G.state !== 'playing')) wanted = null;
      if (wanted && G.emotes) { const { id } = wanted; wanted = null; play(id); }
    }
    if (isOpen) {
      if (!walking()) walked = false;
      if (!mayOpen() || (walking() && !walked) || cur() !== who) { keep = null; close(); }
      else if (G.view) { const b = G.view.ensureBody(); if (b && !G.view.bodyReady()) b.update(dt); }
    }
    stepStrip();
    surprises(dt);
    teach(dt);
  }

  /** Small cards, each once, the first time what they name can really be done: VIEW for whoever chose a body, EMOTE for everybody. */
  let calm = 0;
  const CARD = { view: 'VIEW: see yourself.', any: 'EMOTE: any time. Every move is yours.' }, KEY = { view: 'toldView', any: 'toldAny' };
  /** Known from now on: by the card (show), or because it has been done. */
  function tell(k, show) {
    if (show) G.hud.tutorial(CARD[k], 5); else if (G.hud && G.hud.tutorialDone) G.hud.tutorialDone(CARD[k]);
    if (!G.settings[KEY[k]]) { G.settings[KEY[k]] = true; setTimeout(saveSettings, 300); }
  }
  events.on('view:toggle', () => tell('view'));
  function teach(dt) {
    const v = G.settings.toldView === true || cur() === 'casey', a = G.settings.toldAny === true;
    if ((v && a) || G.state !== 'playing' || !G.view || !G.emotes || !G.hud.tutorial) { calm = 0; return; }
    if ((calm += dt) < 0.5) return;
    calm = 0;
    if (G.view.third && !v) tell('view');
    if (G.time < firstAt + 14) return;
    if (!v && !G.view.whyFirst()) tell('view', true); else if (v && !a && G.emotes.why() === null) tell('any', true);
  }
  let firstAt = 0; events.on('night:start', () => { firstAt = G.time; });

  /* ---------------------------------------------------------------- he knows this one */

  // And: a while after Founder's Statue, stone cracks once more, somewhere behind you (6 b). "It looked up" (6 c) is in emotes.js.
  // Never before night 2, never with Jumpscares off, at most one a night (More: two), only when the emote has gone round
  // twice, never within a minute of a scare or where the scare director keeps still. The tune sags and dies; a breath and a bit of
  // nothing; then somebody behind you hums four bars, once, and is not there. Only you hear it. It is no cue of a chase.
  let night = 0, done = 0, rolled = null, sag = null, crack = -1, lastScare = -1e9, tunes = null;
  events.on('emotes', () => { import('./tunes.js').then((m) => { tunes = m; }, () => { /* hum_close by hand, then */ }); });
  const place = new THREE.Vector3();
  for (const ev of ['scare', 'scare:fired', 'scare:start']) events.on(ev, () => { lastScare = G.time; });
  events.on('night:start', () => { night = 0; done = 0; rolled = null; sag = null; crack = -1; });
  events.on('emote:stop', (e) => {
    if (e && e.local && sag && !sag.dead) sag = null;
    if (e && e.local && e.id === 'statue' && e.reason === 'move' && since > 2 * loopSeconds(emoteById('statue')) && mayHaunt() && luck()) { done++; crack = 3; }
    since = 0;
  });
  events.on('emote:surprise', (e) => { if (e && e.id === 'looked') done++; });
  let since = 0;                                                          // how long this emote has gone on
  const luck = () => Math.random() < (wheel.odds ?? (G.settings.jumpscares === 'more' ? 0.2 : 0.12));
  /** One more small thing tonight? Together at most one a night (More: two), none near a scare. */
  function mayHaunt() {
    const mode = G.settings.jumpscares, n = G.night || 1;
    if (night !== n) { night = n; done = 0; }
    return n >= 2 && mode !== 'off' && done < (mode === 'more' ? 2 : 1) && G.time - lastScare >= 60 && !sag && crack < 0;
  }
  /** Where the scare director would keep still, so do these. */
  const badTime = () => { try { return !!(G.scares && G.scares.blockedWhy && G.scares.blockedWhy()); } catch { return true; } };
  function behind() {
    const p = G.player, w = G.world;
    if (!p || !w) return null;
    for (const [off, d] of [[0, 14], [0.5, 13], [-0.5, 13], [0.9, 12], [-0.9, 12], [0, 11], [0.4, 9.5], [-0.4, 9.5]]) {
      const y = p.yaw + Math.PI + off, x = p.pos.x - Math.sin(y) * d, z = p.pos.z - Math.cos(y) * d;
      if (G.level && G.level.roomAt && !G.level.roomAt(x, z)) continue;
      if (G.level && G.level.lightAt && G.level.lightAt(x, z) > 0.35) continue;        // from the dark
      if (w.circleFree && !w.circleFree(x, z, 0.3)) continue;
      return place.set(x, 1.55, z);
    }
    return null;
  }
  function surprises(dt) {
    if (sag) {
      sag.t += dt;
      if (!sag.dead && sag.t >= 1.5) { sag.dead = true; try { if (G.emotes.self) G.emotes.stop('surprise'); } catch { /* gone */ } }
      if (sag.dead && sag.t >= 2.7) {
        const { at, his } = sag; sag = null;
        if (his) { events.emit('emote:surprise', { id: 'knows' }); return; }
        if (!G.emotes || badTime()) return;
        try { audio.play('hum_close', { pos: at, volume: 0.55 }); } catch { /* no sound */ }
        events.emit('emote:surprise', { id: 'knows' });
      }
      return;
    }
    const self = G.emotes && G.emotes.self;
    if (crack >= 0 && (crack -= dt) < 0) {
      crack = -1; const at = behind();
      if (at && !self && G.state === 'playing' && G.settings.jumpscares !== 'off' && !badTime()) { try { audio.play('tile_smash', { pos: at, volume: 0.45, rate: 0.8 }); } catch { /* no sound */ } events.emit('emote:surprise', { id: 'crack' }); }
    }
    if (self) since = now() - startedAt;
    if (!self || G.state !== 'playing' || !mayHaunt()) { if (!self) rolled = null; return; }
    const e = emoteById(self.id);                                            // (one throw of the dice an emote)
    if (rolled === self || !e || performance.now() / 1000 - self.t0 < loopSeconds(e) * 2 - 2) return;
    rolled = self;
    if (!luck()) return;
    const at = behind();
    if (!at) return;
    done++;
    sag = { t: 0, dead: false, at: at.clone(), his: false };
    const tune = self.tune || (self.run && self.run.tune);
    if (tune && tunes && tunes.heKnows) { sag.his = true; tunes.heKnows(tune, sag.at).catch(() => {}); return; }      // (tunes.js has the tape, the pause and the humming)
    try { if (tune) { tune.setRate(0.8, 1.5); if (tune.setVolume) setTimeout(() => { try { tune.setVolume(0, 0.4); } catch { /* gone */ } }, 1050); } } catch { /* no tune: the silence is enough */ }
  }

  /** The Director leaves the first four seconds of an emote alone, if there was none for twenty before it (scares.js asks). */
  function quietFor() {
    if (!self() || now() - quietAt >= 4) return false;
    return !(G.scares && G.scares.state && G.scares.state().running);
  }
  let startedAt = -1e9, endedAt = -1e9, quietAt = -1e9;

  const wheel = { open, close, get isOpen() { return isOpen; }, get board() { return isOpen && page === 'all'; }, update, digit, choose: digit, tap, step, flick, places, put, ownAgain, stripTop, quietFor, mayHaunt, get selected() { return sel; }, odds: null };
  G.wheel = wheel;
  return wheel;
}
