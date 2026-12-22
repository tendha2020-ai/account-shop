// legacy.js — "the ward remembers you" and 03:07 (CONTRACT3, "Things that make this game its own", items 3 and 4).
//
// Finishing the game (any ending) stores a small record in localStorage (`dgit.legacy.v1`). Every later run:
//   * the title screen: Room 9's door, 40 m down the hall behind the menu, stands a little further open per completed
//     run (max 3) — it drifts open, slowly, every time the menu comes up;
//   * Night 1: the TIMEKEEPER adds one dim line under the usual Monday text ("previous holder of this badge: WREN, C.
//     — LEAVER"); at clock-in lamp 9 on the station's call panel is lit and one call bell buzzes once from the dark
//     east end (it is you, in Bed 9, from last time); the whiteboard carries a faint wiped ghost "WREN, C." on row 9.
//   Nothing explains any of it.
// If the device's real local time is 03:00–03:15 while the title screen is up, the tagline under the title reads
// "It is seven minutes past three. You should not be here." and the IN USE lamp over Room 9's door is lit behind the
// menu. G.scares reads `G.legacy.threeAm` for its +1 budget on the first night played.
//
// API  initLegacy() → G.legacy
//   runs            completed runs (endings reached), 0..∞          lastEnding   'bed9' | 'early' | … | null
//   names           names used (name field / everyone on the ward), newest last, ≤ 8      returning   runs ≥ 1
//   threeAm         live: device local time is 03:00–03:15
//   record(endingId)  count one finished run (once per night played; a second call in the same night is ignored)
//   applyTitle()      main.js calls it whenever the menu opens (door ajar per run, 03:07 tagline + lamp)
//   night1(ctx)       nights/night1.js calls it right after clock-in (lamp 9 + one buzz, whiteboard ghost row)
//   terminal(night)   the clock-in lines with the returning-player line added (Night 1 only), or null
//   reload()          read the record from storage again (tests)        reset()   forget everything (debug / tests)
// Testing: put a record in localStorage before load (`{"v":1,"runs":2,"lastEnding":"bed9","names":[]}`), and to fake
// 03:07 override Date in the page before the scripts run (Playwright addInitScript).

import { THREE, G, events } from './core.js';
import * as TEXT from './text.js';
import * as audio from './audio.js';

const KEY = 'dgit.legacy.v1';
const NAME_KEY = 'dgit.name.v1';
const TAGLINE_0307 = 'It is seven minutes past three. You should not be here.';
const BADGE_LINE = 'previous holder of this badge: WREN, C. \u2014 LEAVER';
const GHOST_INK = 'rgba(27,46,122,0.30)';            // what a dry wipe leaves behind (the same ink text.js boardLines uses)
const GHOST_SMUDGE = 'rgba(52,62,100,0.05)';
const AJAR = [0, 0.085, 0.17, 0.27];                  // per completed run (max 3); all below 0.5: the doorway stays shut
const R9_OUTER = 'd_9_outer', R9_INNER = 'd_9_inner';
const DOOR_SOUND_AT = { x: 47.7, y: 1.2, z: 13.5 };
const DOOR_AT = { x: 48, y: 1.15, z: 13.5 };

/**
 * Where across the screen (NDC x, -1..1) the title shot should put Room 9's door so that no menu text sits on it:
 * the centre of the widest horizontal band left clear by the logo and the menu list (those of them that cover the
 * middle of the screen, where the door is). Read from the HUD's real layout, so every breakpoint is right (800×450 and
 * 667×375 put the list on the right; 1280×720 stacks it under the logo). Cached for half a second; null when the
 * menu is not laid out (the aspect rule is used then).
 */
let gapCache = { t: -1e9, v: null, w: 0, h: 0 };
function menuGapNdc() {
  if (typeof document === 'undefined' || typeof window === 'undefined') return null;
  const now = performance.now(), W = window.innerWidth, H = window.innerHeight;
  if (now - gapCache.t < 500 && gapCache.w === W && gapCache.h === H) return gapCache.v;
  gapCache = { t: now, v: null, w: W, h: H };
  if (!(W > 0 && H > 0)) return null;
  const spans = [];
  const add = (r) => {
    if (!r || !(r.width > 0 && r.height > 0)) return;
    if (r.bottom < H * 0.3 || r.top > H * 0.62) return;            // not across the door's height (it sits mid-screen)
    spans.push([Math.max(0, r.left - W * 0.015), Math.min(W, r.right + W * 0.015)]);
  };
  // the words themselves (the list's items are full-width padded boxes: measure their text, not the boxes)
  for (const sel of ['.dg-menu .dg-title', '.dg-menu .dg-tagline', '.dg-menu .dg-menu__list']) {
    const el = document.querySelector(sel);
    if (!el) continue;
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const rg = document.createRange();
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (!n.nodeValue || !n.nodeValue.trim()) continue;
      rg.selectNodeContents(n);
      for (const r of rg.getClientRects()) add(r);
    }
  }
  // the logo's own door (its leaf and the light in the gap; not the light spilling across the floor)
  for (const sel of ['.dg-menu .dg-door__leaf', '.dg-menu .dg-door__light']) {
    const el = document.querySelector(sel);
    if (el) add(el.getBoundingClientRect());
  }
  if (!spans.length) return null;
  spans.sort((a, b) => a[0] - b[0]);
  let best = null, x = W * 0.03;
  const edge = W * 0.97;
  for (const [l, r] of spans) {
    if (l > x && (!best || l - x > best[1] - best[0])) best = [x, l];
    x = Math.max(x, r);
  }
  if (edge > x && (!best || edge - x > best[1] - best[0])) best = [x, edge];
  if (!best || best[1] - best[0] < W * 0.04) return null;         // nowhere clear: fall back to the aspect rule
  const v = ((best[0] + best[1]) / 2 / W) * 2 - 1;
  gapCache.v = Math.max(-0.8, Math.min(0.8, v));
  return gapCache.v;
}

let legacy = null;

/* ---------------------------------------------------------------- storage */

function cleanName(s) {
  return String(s == null ? '' : s).replace(/[^A-Za-z0-9 ]/g, '').replace(/\s+/g, ' ').trim().slice(0, 12);
}

function load() {
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { raw = null; }
  const r = raw && typeof raw === 'object' ? raw : {};
  const runs = Number.isFinite(+r.runs) ? Math.max(0, Math.min(999, Math.floor(+r.runs))) : 0;
  const names = Array.isArray(r.names) ? r.names.map(cleanName).filter(Boolean).slice(-8) : [];
  const lastEnding = typeof r.lastEnding === 'string' && r.lastEnding.length <= 24 ? r.lastEnding : null;
  const endings = r.endings && typeof r.endings === 'object' ? r.endings : {};
  return { v: 1, runs, lastEnding, names, endings, lastAt: +r.lastAt || 0 };
}

function persist(rec) {
  try { localStorage.setItem(KEY, JSON.stringify(rec)); return true; } catch { return false; }
}

/** 03:00–03:15 on the device's own clock. */
function isThreeAm(now = new Date()) {
  const h = now.getHours(), m = now.getMinutes();
  return h === 3 && m < 15;
}

/* ------------------------------------------------------------------- init */

export function initLegacy() {
  if (legacy) return legacy;
  let rec = load();
  let armed = true;                 // one record per night played (ending.js may call record twice: recordEnding + legacy)
  let titleOn = false;              // what applyTitle put on the ward behind the menu
  let taglineShown = null;
  let defaultTagline = null;        // fallback when the HUD has no setTagline yet
  let camNdc = null, camNdcT = 0;  // the door's eased place across the title shot (NDC x)
  let camReset = true, camT0 = 0;   // the title shot's slow creep starts again each time the menu opens

  const level = () => G.level || null;
  const door = () => { const l = level(); return (l && l.doors && l.doors.get(R9_OUTER)) || null; };

  function setTagline(text) {
    if (taglineShown === text) return;
    taglineShown = text;
    const h = G.hud;
    if (h && typeof h.setTagline === 'function') { try { h.setTagline(text); } catch (err) { console.warn('[legacy] setTagline', err); } return; }
    // the HUD's own setTagline is not there (yet): write the menu's tagline element directly, and put it back after
    const el = typeof document !== 'undefined' ? document.querySelector('.dg-tagline') : null;
    if (!el) return;
    if (defaultTagline == null) defaultTagline = el.textContent;
    el.textContent = text || defaultTagline;
    el.classList.toggle('is-0307', !!text);
  }

  function titleLamp(on) {
    const l = level();
    if (l && l.setLight) { try { l.setLight('R9_in_use', !!on, { instant: true }); } catch { /* no fixture */ } }
  }

  /** Put the ward back as the level built it: called the moment the menu is left (before a night arms its doors). */
  function clearTitle() {
    if (!titleOn) return;
    titleOn = false;
    const d = door();
    if (d) { try { d.setAjar(0, { instant: true }); d.close('script', { instant: true, silent: true }); } catch { /* gone */ } }
    const inner = level() && level().doors && level().doors.get(R9_INNER);
    if (inner) { try { inner.close('script', { instant: true, silent: true }); } catch { /* gone */ } }
    titleLamp(false);
  }

  function refreshThreeAm() {
    const on = isThreeAm();
    setTagline(on ? TAGLINE_0307 : null);
    titleLamp(on);
    if (on) api.threeAmSeen = true;
  }

  const api = {
    get runs() { return rec.runs; },
    get lastEnding() { return rec.lastEnding; },
    get names() { return rec.names.slice(); },
    get returning() { return rec.runs >= 1; },
    get threeAm() { return isThreeAm(); },
    /** True once this session's title screen has shown the 03:07 tagline. */
    threeAmSeen: false,

    record(endingId) {
      if (!armed) return false;
      const id = typeof endingId === 'string' && endingId ? endingId.slice(0, 24) : 'unknown';
      armed = false;
      rec = load();                                   // another tab may have written since boot
      rec.runs = Math.min(999, rec.runs + 1);
      rec.lastEnding = id;
      rec.endings[id] = (+rec.endings[id] || 0) + 1;
      rec.lastAt = Date.now();
      const seen = [];
      try { seen.push(cleanName(localStorage.getItem(NAME_KEY))); } catch { /* no storage */ }
      if (G.net && G.net.duo) {
        // every name on the ward (CONTRACT5: 2-4 players), in slot order; older net.js: the one partner
        const others = Array.isArray(G.net.peers) ? G.net.peers : (G.net.peer ? [G.net.peer] : []);
        seen.push(cleanName(G.net.me && G.net.me.name), ...others.map((q) => cleanName(q && q.name)));
      }
      for (const n of seen) {
        if (!n) continue;
        const i = rec.names.indexOf(n);
        if (i >= 0) rec.names.splice(i, 1);
        rec.names.push(n);
      }
      rec.names = rec.names.slice(-8);
      persist(rec);
      events.emit('legacy', { runs: rec.runs, ending: id });
      return true;
    },

    applyTitle() {
      titleOn = true;
      camReset = true;
      taglineShown = undefined;                       // the HUD may have rebuilt the menu: say it again
      const d = door();
      const k = AJAR[Math.min(3, rec.runs)];
      if (d) {
        try {
          d.setAjar(0, { instant: true });
          if (k > 0) {
            // Room 9's own door beyond the airlock stands open, so the gap shows a sliver of its lamp-warm light
            const inner = level().doors.get(R9_INNER);
            if (inner) inner.open('script', { instant: true, silent: true });
            d.setAjar(k, { side: 'b', speed: 0.05 });  // it drifts open while you read the menu
            try { audio.play('door_creak', { pos: DOOR_SOUND_AT, volume: 0.35 }); } catch { /* audio locked: fine */ }
          }
        } catch (err) { console.warn('[legacy] title door', err); }
      }
      refreshThreeAm();
    },

    /**
     * The menu camera (main.js placeMenuCamera asks first): standing in the hall, looking down it at Room 9's door,
     * which sits in the right-hand part of the frame (clear of the menu text) on any aspect. Drifts very slightly
     * and creeps a little closer the longer the menu is left open. Returns true when it placed the camera.
     */
    titleCamera(cam, t) {
      if (!cam) return false;
      const P = api.titlePose;
      if (camReset) { camT0 = t; camReset = false; }
      const creep = Math.min(P.creep, Math.max(0, t - camT0) * 0.02);
      const x = P.x + creep + Math.sin(t * 0.11) * 0.25;
      const z = P.z + Math.sin(t * 0.07) * 0.12;
      const y = P.y + Math.sin(t * 0.5) * 0.012;
      cam.position.set(x, y, z);
      // aim so the door lands at P.ndcX across the screen (landscape), centred on narrow screens
      const aspect = cam.aspect || 16 / 9;
      // (phones in landscape put the menu list on the right: there the door sits between the logo and the list)
      // the menu's real layout wins: the door goes in the widest clear band between the logo and the list
      const laid = menuGapNdc();
      const want = laid != null ? laid : aspect >= 1.95 ? P.ndcXPhone : aspect >= 1.2 ? P.ndcX : aspect >= 0.9 ? P.ndcX * 0.5 : 0;
      // eased, so a layout change (rotation, the menu sliding in) pans the shot instead of jumping it
      const snap = camNdc == null || t - camNdcT > 1 || t < camNdcT;
      camNdc = snap ? want : camNdc + (want - camNdc) * (1 - Math.exp(-(t - camNdcT) * 4));
      camNdcT = t;
      const ndcX = camNdc;
      const tanH = Math.tan(((cam.fov || 68) * Math.PI) / 360) * aspect;
      const off = Math.atan(ndcX * tanH);
      const dx = DOOR_AT.x - x, dz = DOOR_AT.z - z;
      const yaw = Math.atan2(-dx, -dz) + off;
      const pitch = Math.atan2(DOOR_AT.y - y, Math.hypot(dx, dz)) + P.pitch;
      cam.rotation.set(pitch + Math.sin(t * 0.23) * 0.008, yaw + Math.sin(t * 0.09) * 0.012, 0, 'YXZ');
      return true;
    },
    /** Tunables of the title shot (debug: change them live). */
    titlePose: { x: 39, z: 12.8, y: 1.5, creep: 1.5, ndcX: 0.35, ndcXPhone: 0.22, pitch: 0.0 },

    terminal(night = 1) {
      if (rec.runs < 1 || night !== 1) return null;
      const s = TEXT.TERMINAL.sections(1);
      return [...s.header, ...s.log, { text: BADGE_LINE, dim: true }, s.footer[0], { text: s.footer[1], dim: true }];
    },

    night1(ctx) {
      if (!ctx || rec.runs < 1) return;
      // lamp 9 on the call panel: lit as you clock in. The panel faces into the station (north); the lamp clicks off
      // once you have stood in front of it and looked at it for a moment (or after three minutes)
      const panel = ctx.api('call_panel');
      if (panel && panel.setLamp) {
        panel.setLamp(9, true);
        ctx.onCleanup(() => { try { panel.setLamp(9, false); } catch { /* gone */ } });
        const at = ctx.pos(['call_panel'], 0.85);
        const p = ctx.player;
        let seen = 0;
        ctx.until(() => {
          if (!at || !p) return true;
          const d = Math.hypot(p.pos.x - at.x, p.pos.z - at.z);
          const facing = p.pos.z < at.z - 0.2 && d < 3.2 && (!p.canSee || p.canSee(at, 4));
          seen = facing ? seen + G.dt : 0;
          return seen > 1.1;
        }, 180).then(() => {
          if (!panel.isLit || panel.isLit(9)) { panel.setLamp(9, false); if (at) ctx.sound('click', { pos: at, volume: 0.35 }); }
        });
      }
      // one buzz from the dark end, from behind Room 9's door
      ctx.after(1.6, () => {
        ctx.sound('call_buzz', { pos: new THREE.Vector3(48.6, 2.0, 13.5), volume: 0.55, duration: 0.5 });
        events.emit('legacy', { what: 'buzz' });
      });
      // the whiteboard: a faint wiped row 9 — WREN, C.
      const board = ctx.api('whiteboard');
      if (board && board.setLines) {
        const key = (ctx.state && ctx.state.board) || 1;
        board.setLines([...TEXT.boardLines(key), ...ghostRow()]);
        ctx.onCleanup(() => { try { board.setLines(TEXT.boardLines(key)); } catch { /* gone */ } });
      }
    },

    /** Read the record again from storage (tests write one and call this instead of reloading the page). */
    reload() { rec = load(); armed = true; return rec.runs; },
    reset() { rec = load(); rec.runs = 0; rec.lastEnding = null; rec.names = []; rec.endings = {}; persist(rec); armed = true; },
  };

  // a new night (re)arms record(); the menu being left puts the title dressing away
  events.on('story:state', () => { armed = true; });
  events.on('state', (e) => {
    if (!e) return;
    if (e.prev === 'menu' && e.state !== 'menu') clearTitle();
  });
  // the real clock can cross 03:00 / 03:15 while the menu sits there
  setInterval(() => { if (G.state === 'menu' && titleOn) refreshThreeAm(); }, 10000);

  legacy = api;
  G.legacy = api;
  return api;
}

/** Row 9's ghost: "WREN, C." wiped off with a dry cloth, after the red CLOSED — ESTATES (text.js boardLines geometry). */
function ghostRow() {
  const h = 683, w = 1024;
  const X_TEXT = 0.112, Y0 = 0.166, PITCH = 0.0745, SIZE = 0.052, px = SIZE * h;
  const y = Y0 + 8 * PITCH;
  const x = X_TEXT + (TEXT.handWidth('CLOSED \u2014 ESTATES', px) + px * 1.6) / w;
  const at = { hand: 1, x, y, size: SIZE };
  return [
    { ...at, text: '\u2014 WREN, C.', color: GHOST_SMUDGE, weight: 0.5 },
    { ...at, text: '\u2014 WREN, C.', color: GHOST_INK, faded: 1 },
  ];
}
