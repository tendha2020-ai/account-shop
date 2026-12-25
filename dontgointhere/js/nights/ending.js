// nights/ending.js — the two bad endings of "Dont Go In There" (design spec F1, F2; every word from G6 / text.js).
//
//   run(ctx, { id: 'bed9' | 'early', variant, night })      called by story.js runEnding (ctx.ending(id, opts))
//
//   'bed9'   F1 "Bed 9". variant (optional) picks Dani's one line at the catch: 'beforeCall' | 'afterCall' |
//            'stoodStill' | 'refused' (text.js CATCH_LINES keys) or the line id itself ('F-02a' …). Without one:
//            F-02b when G.flags says the phone call happened (n5_call / n5:call / phoneCall / called), else F-02a.
//            The catch → black, wheel, two doors → waking in Bed 9 (look only, CALL BELL) → Dani F-04..F-17 with the
//            wristband, the syringe and the cardigan → Gideon F-18 → the doors a crack, 46 m of dark hall → 20:47 at
//            the kiosk (F-19..F-22) → the door (F-24) → 03:06 → Gideon, the mint, F-25/F-26, 03:07 → the long tone →
//            the TIMEKEEPER printout (the door log, every row in Casey's name) → the clipping → the title card →
//            credits ("Made by TENDHA, Lala & Angelina") → the ending screen: "Clock in again" (Night 1) / "Title".
//   'early'  F2 "You went in there" (variant = the night, 2..4). The lovely room, Gideon's shadow on the curtain, his
//            line for that night (N4: Aggie in the wheelchair first), the door clicks, Dani F2-05/F2-06, the hand,
//            the long tone → the printout → "YOU WENT IN THERE. Night n of 5." → "Retry Night n" / "Title".
//
// Both call recordEnding(id) and G.legacy?.record(id) at the point of no return (the long tone). The in-world part
// of an ending can be skipped ONLY on a repeat viewing (the ending is already in the save): a small "Skip" chip
// (tap / click) and the Tab key. Everything after it (printout, clipping, credits) is closed by tap / click / key
// as the HUD screens allow; nothing ever waits on the player except the final choice of button.
//
// Robustness: everything awaited goes through ctx (or w(), which also dies with a skip); DOM and settings changes
// are undone through ctx.onCleanup, so Title / Restart / Retry at any moment leave a clean world (story.stop()).

import { THREE, G, events, setState, recordEnding, loadSave, clearSave, clamp, clamp01, lerp } from '../core.js';
import * as TEXT from '../text.js';
import { makeProp } from '../props.js';
import { makeProp2, PROP2_TYPES } from '../props2.js';
import * as INPUT from '../input.js';
import { screenShake, fx as FX, setFog } from '../render.js';
import { signatureBadge, SIGNATURE_TEXT } from '../signature.js';
import { act, face, headOf, holdBeat, holdView, key, cue, sound, handTo, palm, narrow, reduceFlashes, reduceMotion } from './stage.js';

const { ENDING_TEXT, CATCH_LINES, EARLY_LINES, TERMINAL, DAYS } = TEXT;
const PI = Math.PI, W = PI / 2, E = -PI / 2, N = 0, S = PI;
const ABORT = Symbol('ending:skip');

// Side Room 9 (leveldata anchors; x = east, z = south). The pillow looks west down the whole hall.
const BED_EYE = { x: 58.35, z: 13.3 };
const SEAT_YAW = W + 0.05;                     // straight down the hall, toward the kiosk 46 m away
const GAP_FOG = 0.009;                         // fog density while the doors stand open (default 0.045)
const GAP_AJAR = 0.92;                         // how far both Room 9 doors stand open for the view down the hall (F1 7)
const DANI_SIT = { x: 56.98, z: 12.52, yaw: -0.55, y: 0.14 };      // the bed's north edge, to the player's right
const GIDEON_DRIP = { x: 56.55, z: 14.42, yaw: S - 0.25 };         // at the drip stand to the left, back turned
const DRIP_STAND = { x: 56.95, z: 14.2 };
const DRIP_WORK = { x: 56.45, z: 14.86 };                          // …where it stands while he works at it: in front of him, not behind him
const BEDSIDE_TOP = new THREE.Vector3(58.38, 0.79, 12.24);         // the bedside cabinet (r9_bedside top)
const GIDEON_MINT = { x: 57.55, z: 11.72, yaw: E + 0.5 };          // round the bed head, by the cabinet
const KIOSK = new THREE.Vector3(12, 1.2, 14.4);
const STATION_PANEL = new THREE.Vector3(10.7, 1.45, 10.4);
const NEW_STARTER_AT = { x: 12.35, z: 13.15, yaw: 0.35 };
const DANI_KIOSK = { x: 11.55, z: 12.85, yaw: -0.6 };

/* ================================================================================================ helpers */

const safe = (fn, fallback) => { try { return fn(); } catch (err) { if (G.debug) console.warn('[ending]', err); return fallback; } };
const lineOf = (id) => TEXT.line(id);

function propNew(type, opts = {}) {
  return safe(() => (PROP2_TYPES.includes(type) ? makeProp2(type, opts) : makeProp(type, opts)), null);
}

const HALL_EYES = new THREE.Vector3(47.2, 1.2, 13.4);
/** Held upright, the picture is taller than it is wide. */
const tall = () => !!G.camera && G.camera.aspect < 1;

/** A tiny tween runner on game time, driven by ctx.scope (dies with the ending). */
function perFrame(scope, fn) {
  let alive = true;
  scope.until(() => { if (!alive) return true; safe(() => fn(G.dt || 0)); return false; });
  return () => { alive = false; };
}

/**
 * Gideon at the drip while Dani talks, his back to you: never the same thing for long. The clamp, the bag, two taps on
 * the chamber, his gloves wiped down his apron, a look across at her. → { pause, stop() }
 */
function workTheDrip(ctx, K, g, dani) {
  const w = { pause: false, stop() {} };
  if (!g) return w;
  const at = DRIP_WORK, V3 = THREE.Vector3;
  const side = (s, y) => new V3(g.pos.x - 0.24 * s, y, g.pos.z + 0.06);                  // (he faces south: his right hand is on the west side)
  const on = (dx, y) => new V3(at.x + dx, y, at.z - 0.05);
  const STEPS = [
    { t: 6.5, R: on(-0.05, 1.24), L: on(0.07, 1.10), look: on(0, 1.2) },
    { t: 4.0, R: on(-0.09, 1.80), L: on(0.07, 1.14), look: on(-0.05, 1.86) },
    { t: 3.2, R: on(-0.07, 1.52), L: on(0.05, 1.42), look: on(0, 1.5), taps: [0.9, 1.25] },
    { t: 4.6, R: side(1, 0.92), L: on(0.06, 1.12), look: on(0, 0.4) },
    { t: 3.6, R: new V3(g.pos.x - 0.07, 1.04, g.pos.z + 0.27), L: new V3(g.pos.x + 0.07, 1.0, g.pos.z + 0.27), look: on(-0.1, 1.0), rub: true },
    { t: 5.0, R: on(-0.05, 1.26), L: side(-1, 0.94), look: 'dani' },
  ];
  const r = STEPS[0].R.clone(), l = STEPS[0].L.clone(), rr = new V3(), ll = new V3();
  let i = 0, t = 0, clock = 0, shown = -1, tapped = 0;
  const arms = [handTo(g, 'R', () => rr, { seconds: 0.1 }), handTo(g, 'L', () => ll, { seconds: 0.1 })];
  const tick = perFrame(K.sceneScope || ctx.scope, (dt) => {
    clock += dt; t += dt;
    if (t > STEPS[i].t) { t = 0; i = (i + 1) % STEPS.length; tapped = 0; }
    const s = STEPS[i], k = 1 - Math.exp(-3.2 * dt);
    r.lerp(s.R, k); l.lerp(s.L, k);
    rr.copy(r); ll.copy(l);
    rr.y += Math.sin(clock * 1.7) * 0.006;
    if (s.rub) { rr.y += Math.sin(clock * 7) * 0.03; ll.y -= Math.sin(clock * 7) * 0.03; }
    if (s.taps && t > 0.8 && t < 1.5) rr.x += Math.max(0, Math.sin((t - 0.8) * 18)) * 0.05;
    if (s.taps && tapped < s.taps.length && t > s.taps[tapped]) { tapped++; ctx.sound('click', { pos: on(0, 1.5), volume: 0.16 }); }
    if (!w.pause && shown !== i) { shown = i; safe(() => g.lookAt(s.look === 'dani' ? dani || null : s.look)); }
    if (w.pause) shown = -1;
  });
  let done = false;
  w.stop = () => { if (done) return; done = true; tick(); for (const a of arms) a.off(0.5); safe(() => g.lookAt(null)); };
  K.offs.push(w.stop);
  return w;
}

const CSS = `
.dge-skip { position: fixed; z-index: 96; top: calc(env(safe-area-inset-top, 0px) + 12px); right: calc(env(safe-area-inset-right, 0px) + 14px);
  min-width: 64px; min-height: 44px; padding: 0 16px; display: none; align-items: center; justify-content: center; gap: .6em;
  font: 600 13px/1 ui-monospace, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace; letter-spacing: .2em; text-transform: uppercase;
  color: rgba(220, 230, 218, .72); background: rgba(8, 10, 9, .55); border: 1px solid rgba(200, 215, 200, .25); border-radius: 4px;
  cursor: pointer; user-select: none; -webkit-user-select: none; touch-action: manipulation; transition: opacity .4s ease; opacity: 0; }
.dge-skip.on { display: inline-flex; opacity: 1; }
.dge-skip kbd { font: inherit; font-size: .85em; padding: .25em .45em; border: 1px solid rgba(200, 215, 200, .35); border-radius: 3px; color: rgba(230, 238, 228, .85); }
.dge-skip:hover, .dge-skip:focus-visible { color: #eef3ec; border-color: rgba(220, 235, 220, .55); outline: none; }
.dge-credits { position: fixed; inset: 0; z-index: 94; background: #000; display: flex; align-items: center; justify-content: center;
  color: #c9d2c7; font: 400 15px/1.55 ui-monospace, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace; letter-spacing: .08em;
  text-align: center; cursor: pointer; user-select: none; -webkit-user-select: none; touch-action: manipulation;
  padding: env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px) env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px); }
.dge-credits__card { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -46%); width: min(88vw, 680px);
  opacity: 0; transition: opacity 1.1s ease, transform 1.6s ease; }
.dge-credits__card.on { opacity: 1; transform: translate(-50%, -50%); }
.dge-credits__big { font: 300 clamp(28px, 6.2vw, 56px)/1.1 Georgia, "Times New Roman", serif; letter-spacing: .04em; color: #e8ede5; margin: 0 0 .5em; }
.dge-credits__small { font-size: .78em; letter-spacing: .32em; text-transform: uppercase; color: #77827a; margin: .9em 0 .35em; }
.dge-credits__line { margin: .2em 0; }
.dge-credits__sig { display: flex; justify-content: center; margin: .4em 0 .2em; }
.dge-credits__sig .sig { font-size: min(clamp(15px, 2.6vw, 22px), 3.1vw); }
.dge-credits__sig .sig-faces img { width: 3.4em; height: 3.4em; }
.dge-credits__made { margin-top: 1.1em; font-size: 1.05em; letter-spacing: .26em; text-transform: uppercase; color: #e2ebdf; }
.dge-credits__skip { position: absolute; right: calc(env(safe-area-inset-right, 0px) + 18px); bottom: calc(env(safe-area-inset-bottom, 0px) + 14px);
  font-size: 11px; letter-spacing: .24em; text-transform: uppercase; color: #59625b; opacity: 0; transition: opacity .6s ease; }
.dge-credits__skip.on { opacity: 1; }
@media (max-height: 430px) { .dge-credits { font-size: 13px; } .dge-credits__sig .sig { font-size: 14px; } }
`;
let cssDone = false;
function ensureCss() {
  if (cssDone || typeof document === 'undefined') return;
  cssDone = true;
  const st = document.createElement('style');
  st.id = 'dge-css';
  st.textContent = CSS;
  document.head.appendChild(st);
}

/* ===================================================================================== the door log printout */

const ROW = (when, who) => when.padEnd(17, ' ') + who;
const AMENDED = 'WREN C. *';

/** F1 step 13, with the door log above the status lines — every row in Casey's name, only the last one true. */
function bed9Printout() {
  const T = ENDING_TEXT.main.terminal || TERMINAL.ending;      // [name, 'WREN, C.', 'CLOCK OUT   SUN 03:07', shifts, entries, status]
  return [
    T[0], T[1], T[2], T[3],
    '',
    'SIDE RM 9 \u2014 DOOR LOG',
    ROW('LAST FRI 03:07', AMENDED), ROW('TUE 03:07', AMENDED), ROW('WED 03:07', AMENDED),
    ROW('THU 03:07', AMENDED), ROW('FRI 03:07', AMENDED), ROW('SUN 03:07', 'WREN C.'),
    { text: '* RECORD AMENDED', dim: true },
    '',
    T[4], T[5],
    '[TAP TO CONTINUE]',
  ];
}

/** F2 step 5: the early printout (text.js TERMINAL.early) with that night's door log, rewritten. */
function earlyPrintout(n) {
  const t = TERMINAL.early(n);                                   // ['WREN, C.', 'CLOCK OUT   THU 03:07', shifts, 'STATUS: LEAVER']
  // every 03:07 before Casey's own (text.js DAYS[n].leaver), so the log has no gap: n=2 → up to WED, n=4 → up to FRI
  const all = ['LAST FRI', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  const stop = all.indexOf(DAYS[n].leaver, 1);
  const days = all.slice(0, stop > 0 ? stop : n + 1).map((d) => d + ' 03:07');
  return [
    TERMINAL.name, t[0], t[1], t[2],
    '',
    'SIDE RM 9 \u2014 DOOR LOG',
    ...days.map((d) => ROW(d, AMENDED)),
    ROW(DAYS[n].leaver + ' 03:07', 'WREN C.'),
    { text: '* RECORD AMENDED', dim: true },
    '',
    t[3],
    '[TAP TO CONTINUE]',
  ];
}

/* ================================================================================================= run */

export async function run(ctx, info = {}) {
  ensureCss();
  const id = info.id === 'early' ? 'early' : 'bed9';
  const night = clamp(Math.round(Number(id === 'early' ? (info.variant ?? info.night ?? ctx.night) : (info.night ?? ctx.night))) || 5, 1, 5);
  const seen = safe(() => (loadSave()?.endings || []).includes(id), false);
  const E = makeKit(ctx, { id, seen });
  try { ctx.scares?.(false); } catch { /* scares are optional */ }
  safe(() => G.scares?.setOpen?.(false));
  events.emit('story:ending', { id, night, seen });

  if (id === 'early') await earlyEnding(ctx, E, clamp(night, 2, 4), info);
  else await bed9Ending(ctx, E, info);
}

/* ======================================================================================== shared kit */

function makeKit(ctx, { id, seen }) {
  const K = {
    id, seen,
    sceneScope: null,
    skipped: false,
    lookK: 1,                      // look-speed multiplier (sedation), applied to G.settings.sensitivity
    baseSens: null,
    dom: [],
    offs: [],
  };

  /* ---- the skippable in-world part ---- */
  let skipResolve = null;
  const skipPromise = new Promise((r) => { skipResolve = r; });
  K.skipPromise = skipPromise;

  /** Await p, but never come back once the scene was skipped (or the ending stopped). */
  K.w = (p, timeout) => new Promise((resolve) => {
    const sc = K.sceneScope;
    const done = (v) => { if (sc && sc.cancelled) return; if (K.skipped) return; resolve(v); };
    ctx.wait(p, timeout).then(done, () => done(undefined));
  });
  K.sleep = (s) => K.w(K.sceneScope ? K.sceneScope.sleep(s) : ctx.sleep(s));
  K.say = (lineId, o) => K.w(ctx.say(lineId, o));
  K.until = (fn, t) => K.w(K.sceneScope ? K.sceneScope.until(fn, t) : ctx.until(fn, t));

  /** Run fn(scene) as a skippable scene. Resolves 'done' or 'skipped'. */
  K.scene = async (fn) => {
    K.sceneScope = ctx.scope.child();
    K.skipped = false;
    if (seen) showSkip(true);
    const scenePromise = (async () => { await fn(); return 'done'; })().catch((err) => {
      if (err === ABORT) return 'skipped';
      console.error('[ending] scene failed', err);
      return 'done';
    });
    const r = await ctx.wait(Promise.race([scenePromise, skipPromise.then(() => 'skipped')]));
    showSkip(false);
    if (K.sceneScope) { K.sceneScope.cancel(); K.sceneScope = null; }
    K.setLook(1);
    FX.blur = 0;
    safe(() => G.player && G.player.lookTrack && G.player.lookTrack(null));
    return r;
  };
  K.doSkip = () => {
    if (!seen || !K.sceneScope || K.skipped) return;
    K.skipped = true;
    safe(() => G.hud?.closeTerminal?.());
    if (skipResolve) skipResolve();
  };

  /* ---- skip chip (repeat views only) ---- */
  let chip = null;
  function showSkip(on) {
    if (typeof document === 'undefined') return;
    if (on && !chip) {
      chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'dge-skip';
      chip.setAttribute('aria-label', 'Skip');
      const touch = G.isTouch || INPUT.input.mode === 'touch';
      chip.innerHTML = touch ? 'Skip &rsaquo;' : 'Skip <kbd>Tab</kbd>';
      const go = (e) => { e.preventDefault(); e.stopPropagation(); K.doSkip(); };
      chip.addEventListener('pointerdown', (e) => e.stopPropagation());
      chip.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
      chip.addEventListener('click', go);
      // into the HUD's top-right box (under the clock, hidden with the game HUD on pause); the body if it is missing
      (safe(() => G.hud?.cornerSlot?.(), null) || document.body).appendChild(chip);
      K.dom.push(chip);
    }
    if (chip) chip.classList.toggle('on', !!on);
  }
  const onKey = (e) => {
    if (e.repeat || !K.sceneScope || !seen) return;
    if (e.code === 'Tab') { e.preventDefault(); K.doSkip(); }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', onKey, true);
    K.offs.push(() => window.removeEventListener('keydown', onKey, true));
  }

  /* ---- look speed (sedation) — never saved: paused / menus see the player's own value ---- */
  const applySens = () => {
    if (!G.settings) return;
    if (K.baseSens == null) K.baseSens = typeof G.settings.sensitivity === 'number' ? G.settings.sensitivity : 1;
    const live = G.state === 'cutscene' || G.state === 'playing' || G.state === 'ending';
    G.settings.sensitivity = live ? Math.max(0.0001, K.baseSens * K.lookK) : K.baseSens;
  };
  K.setLook = (k) => { K.lookK = clamp(k, 0, 1); applySens(); };
  K.offs.push(events.on('state', () => { if (K.baseSens != null) applySens(); }));
  // the settings screen writes G.settings: keep the player's own sensitivity whatever they change there
  function onSettings(s) {
    if (K.baseSens == null || !s) return;
    if (G.state === 'paused' || G.state === 'menu') K.baseSens = typeof s.sensitivity === 'number' ? s.sensitivity : K.baseSens;
  }
  K.offs.push(events.on('settings', onSettings));

  K.cleanup = () => {
    for (const off of K.offs.splice(0)) safe(off);
    for (const el of K.dom.splice(0)) safe(() => el.remove());
    chip = null;
    if (K.baseSens != null && G.settings) { G.settings.sensitivity = K.baseSens; K.baseSens = null; }
    safe(() => G.hud?.showCallBell?.(null));
    const p = G.player;
    if (p) safe(() => { p.lookTrack && p.lookTrack(null); });
    FX.blur = 0;
    FX.red = 0;
    safe(() => setFog());                        // the gap scene thins the fog (step 7): always put it back
  };
  ctx.onCleanup(K.cleanup);

  /** Put the ward back (the night's actors, props, loops, doors, lights, HUD) — story.js hook; fallback by hand. */
  K.reset = () => {
    if (typeof ctx.resetWorld === 'function') {
      safe(() => ctx.resetWorld());
      ctx.onCleanup(K.cleanup);                  // resetWorld ran the cleanups registered so far (ours included)
      reinstallListeners();
      if (K.sceneScope && seen) showSkip(true);
      return;
    }
    for (const key of Object.keys(ctx.cast || {})) safe(() => ctx.despawn(key));
    safe(() => G.hud?.reset?.());
  };
  function reinstallListeners() {
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', onKey, true);
      K.offs.push(() => window.removeEventListener('keydown', onKey, true));
    }
    K.offs.push(events.on('state', () => { if (K.baseSens != null) applySens(); }));
    K.offs.push(events.on('settings', onSettings));
  }

  /** Camera-attached prop (things held in front of Casey's face). Returns { group, set(dx, dy, dist, rotY, rotX, rotZ), remove }. */
  K.faceProp = (type, opts) => {
    const g = propNew(type, opts);
    const cam = G.camera;
    if (!g || !cam) return null;
    g.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.frustumCulled = false; } });
    cam.add(g);
    const api = {
      group: g,
      set(dx, dy, dist, ry = 0, rx = 0, rz = 0) { g.position.set(dx, dy, -dist); g.rotation.set(rx, ry, rz); },
      remove() { safe(() => g.removeFromParent()); },
    };
    ctx.onCleanup(() => api.remove());
    return api;
  };

  /** A slow sedated blink: to black and back. */
  K.blink = async (down = 0.45, hold = 0.25, up = 0.7) => {
    await K.w(ctx.fade(1, down));
    await K.sleep(hold);
    await K.w(ctx.fade(0, up));
  };

  /** The point of no return: the ending counts. */
  K.record = () => {
    if (K.recorded) return;
    K.recorded = true;
    safe(() => recordEnding(id));
    safe(() => G.legacy?.record?.(id));
    events.emit('ending:recorded', { id });
  };

  /** The final screens' state: no world input, the HUD screens own the keys. */
  K.toScreens = () => {
    safe(() => G.hud?.showCallBell?.(null));
    safe(() => G.hud?.setVisible?.(true));
    const p = G.player;
    if (p) p.frozen = true;
    safe(() => INPUT.setEnabled(false));
    safe(() => INPUT.setTouchVisible(false));
    if (G.state !== 'ending') setState('ending');
  };

  /** The ending screen's button → what main.js does with it. */
  K.act = (action, n) => {
    K.cleanup();
    if (action === 'retry') {
      // the night again from clock-in, with the flags it started with (saved at the night's start)
      const save = safe(() => loadSave(), null);
      if (save && save.night === n) { G.flags = Object.assign(Object.create(null), save.flags || {}); }
      events.emit('ui', { action: 'retry', night: n });
    } else if (action === 'again') {
      events.emit('ui', { action: 'again' });
    } else {
      events.emit('ui', { action: 'title' });
    }
  };

  return K;
}

/* ================================================================================== the catch (F1 step 1) */

function catchLineId(info) {
  const v = info && info.variant;
  if (typeof v === 'string') {
    if (CATCH_LINES[v]) return CATCH_LINES[v];
    if (/^F-02[a-d]$/.test(v)) return v;
    const k = v.toLowerCase();
    if (k.includes('still')) return CATCH_LINES.stoodStill;
    if (k.includes('refus') || k.includes('rule')) return CATCH_LINES.refused;
    if (k.includes('after')) return CATCH_LINES.afterCall;
    if (k.includes('before')) return CATCH_LINES.beforeCall;
  }
  const f = G.flags || {};
  if (f.n5_refused || f['n5:refused'] || f.refused) return CATCH_LINES.refused;
  if (f.n5_stoodStill || f['n5:stoodStill'] || f.stoodStill) return CATCH_LINES.stoodStill;
  if (f.n5_call || f['n5:call'] || f.n5Call || f.phoneCall || f.called || f.n5_called) return CATCH_LINES.afterCall;
  return CATCH_LINES.beforeCall;
}

/** A clear spot about `dist` m from the player for Dani to walk in from, and the direction to look. */
function approachSpot(dist = 2.8) {
  const p = G.player, w = G.world;
  const base = p ? p.yaw : 0;
  for (const off of [0, 0.5, -0.5, 1.0, -1.0, 1.6, -1.6, PI]) {
    const yaw = base + off;
    const x = p.pos.x - Math.sin(yaw) * dist, z = p.pos.z - Math.cos(yaw) * dist;
    if (!w || !w.segmentClear || safe(() => w.segmentClear(p.pos.x, p.pos.z, x, z), true)) return { x, z, yaw };
  }
  return { x: p.pos.x - Math.sin(base) * 1.2, z: p.pos.z - Math.cos(base) * 1.2, yaw: base };
}

async function theCatch(ctx, K, info) {
  const p = G.player;
  const hud = G.hud;
  setState('cutscene');
  safe(() => hud?.setObjective?.(null));
  safe(() => hud?.clearTutorials?.());
  safe(() => hud?.setWaypoint?.(null));
  safe(() => hud?.setThreat?.(null));
  safe(() => hud?.setSlats?.(false));
  safe(() => INPUT.setRunToggle?.(false));
  if (p) {
    safe(() => { if (p.seated || p.hidden) p.stand(); });
    safe(() => p.stopWalk && p.stopWalk());
    p.frozen = true;
  }
  // night5_room.js hands over (info.cause set) 0.55 s after its own grab: Gideon already stands in front, reaching,
  // and the camera is on him; keep that framing and go straight to the needle. A bare ctx.ending('bed9') (debug,
  // or night5.js's fallback) stages the hand here: Gideon just behind, never seen.
  const handedOver = !!(info && info.cause);
  const gid = G.actors?.get?.('gideon');
  if (gid) safe(() => { gid.stopChase && gid.stopChase(); gid.stop && gid.stop(); });
  const spot = p ? approachSpot(2.9) : null;
  if (!handedOver) {
    if (gid && p) {
      const by = (spot ? spot.yaw : p.yaw);
      safe(() => gid.teleport({ x: p.pos.x + Math.sin(by) * 0.75, z: p.pos.z + Math.cos(by) * 0.75 }, by));
      safe(() => gid.setVisible && gid.setVisible(false));      // never seen: a hand and a voice
    }
    if (p && spot && !p.fallen) await K.w(ctx.wait(p.lookAt(new THREE.Vector3(spot.x, 1.0, spot.z), 0.35), 1));
    // the hand
    ctx.sound('grab', { volume: 0.9 });
    safe(() => screenShake(0.6, 0.45));
    safe(() => p && p.cameraKick && p.cameraKick(-0.05, 0.35));
    safe(() => INPUT.vibrate(80));
  }
  // integrate: no held-item list / objective over the fall (the room re-dress clears them again later)
  safe(() => G.hud?.setItems?.([]));
  safe(() => G.hud?.setObjective?.(null));
  // the red wash night5_room leaves on the screen drains away
  K.offs.push(perFrame(K.sceneScope || ctx.scope, (dt) => { if (FX.red > 0) FX.red = Math.max(0, FX.red - dt * 0.6); }));
  await K.sleep(0.25);
  ctx.sound('hiss_inject', { volume: 1 });
  safe(() => ctx.audio.setMuffle(0.7, 1.4));
  ctx.dreadSetup({ own: true });                           // the chase stops driving the heart: from here the scenes set it
  safe(() => ctx.audio.setHeartbeat(96, 0.9));
  const stopBlur = perFrame(K.sceneScope || ctx.scope, (dt) => { FX.blur = Math.min(0.7, (FX.blur || 0) + dt * 0.4); });
  K.offs.push(stopBlur);
  await K.sleep(0.45);
  // a second and a bit of falling, half a second of nothing
  if (p && !p.fallen) { safe(() => { const f = p.fall(1.2); if (f && f.catch) f.catch(() => {}); }); }
  await K.sleep(0.8);
  await K.w(ctx.fade(1, 0.35));
  stopBlur();
  await K.sleep(0.5);
  await theRide(ctx, K, info);
}

/**
 * On your back, going east at walking pace. The panels slide over and die behind you; the bay signs come past upside
 * down; Gideon's face is upside down above you, humming; Dani walks beside the bed and does not look. Thirteen seconds.
 * Reduced flashes or reduced motion: the same ride as three held pictures.
 */
async function theRide(ctx, K, info) {
  const p = G.player;
  if (!p) return;
  K.reset();                                             // (behind the black) the chase is over: the ward as it always was
  setState('cutscene');
  ctx.dreadSetup({ own: true });
  const X0 = 24.6, X1 = 54.2, V0 = 2.2, Z = 13.35;
  const held = reduceFlashes() || reduceMotion();
  safe(() => G.hud?.setClock?.(null));
  safe(() => G.hud?.setItems?.([]));
  safe(() => G.hud?.setObjective?.(null));
  safe(() => G.hud?.setReticle?.('none'));
  ctx.lights.setHall(0, 0, { instant: true });
  for (const i of [1, 2, 3, 4]) ctx.light('P' + i, false, { instant: true });
  for (let i = 5; i <= 10; i++) ctx.light('P' + i, true, { instant: true, intensity: 1.15 });
  ctx.light('R9_in_use', true, { instant: true });
  ctx.light('R9_lamp', true, { instant: true });
  ctx.door('d_9_outer', { locked: false, open: true, instant: true, silent: true });
  ctx.door('d_9_inner', { locked: false, open: true, instant: true, silent: true });
  { const c = ctx.api('r9_curtain'); if (c && c.setOpen) safe(() => c.setOpen(1, true)); }
  safe(() => ctx.audio.setWeather('dry', { seconds: 0.1 }));
  safe(() => ctx.audio.setAmbience('room', 0.5));
  safe(() => ctx.audio.setHeartbeat(72, 0.5));

  // the bed, and the two of them
  const bed = ctx.prop('body_trolley', { at: { x: X0, z: Z }, id: 'ride_bed', rot: W });
  const gideon = ctx.spawn('gideon', 'r9', { x: X0 - 1.2, z: Z });
  const dani = ctx.spawn('dani', 'n5', { x: X0 + 0.3, z: Z - 0.8 });
  for (const a of [gideon, dani]) if (a) { a.autoLook = false; a.solid = false; a.repose = false; }
  if (gideon) { act(gideon, 'upside_lean', 'push', { fade: 0 }); gideon.stoop = 0.15; safe(() => gideon.hum(true)); }
  if (dani) { act(dani, 'walk_beside', 'walk', { fade: 0 }); face(dani, 'sad', 0.8, 0); }
  // co-op: a friend's bed along the other wall, already still
  if (ctx.duo) {
    const n = Math.max(1, (ctx.size || 2) - 1);
    for (let i = 0; i < Math.min(3, n); i++) ctx.prop('sheet_body', { at: { x: 33.5 + 5.2 * i, z: 14.72 }, rot: W });
  }
  const S = { x: held ? 31.5 : X0, moving: !held, over: false, t: 0, lean: 0.36 };
  const at = new THREE.Vector3(S.x, 0, Z);
  const lie = { pitch: 1.9, roll: 0 };
  p.frozen = false; p.canRun = false; p.hasFlashlight = false;
  safe(() => p.setFlashlight && p.setFlashlight(false, { silent: true }));
  if (p.fallen) safe(() => p.teleport({ x: S.x, z: Z }, E));
  ctx.seat({ x: S.x, z: Z, yaw: E }, { id: 'ride', pos: at, yaw: E, pitch: 0, eyeY: 0.98, lie, shared: true, lookLimit: { yaw: 0.61, pitch: 0.3 }, canExit: false, allowInteract: true, hides: false, exitPrompt: '' });
  p.yaw = E; p.pitch = 0;
  safe(() => INPUT.setEnabled(true));
  safe(() => INPUT.setTouchVisible(true));
  K.setLook(0.55);

  // from under his chin, one side stronger: the face has a shape, the coat behind it is there, and the crown of the cap stays dark cloth
  const lamps = () => { faceLamp.set(S.x - 0.30, 0.98, Z - 0.46); fillLamp.set(S.x - 0.12, 0.92, Z + 0.52); };
  const faceLamp = new THREE.Vector3(), fillLamp = new THREE.Vector3(); lamps();
  const kl = gideon ? key(ctx, 'ride_face', { pos: faceLamp, color: 0xf2dcb8, intensity: 0.24, distance: 1.7, fade: 0 }) : null;
  const fl = gideon && key(ctx, 'ride_fill', { pos: fillLamp, color: 0xa9c2cc, intensity: 0.05, distance: 1.7, fade: 0 });
  const wheel = ctx.loop('wheel_loaded', { pos: at, volume: 0.75, rate: 0.9 });
  const head = new THREE.Vector3();
  const lit = new Set([5, 6, 7, 8, 9, 10]);
  const put = () => {
    at.set(S.x, 0, Z);
    if (bed) ctx.place(bed, S.x + 0.72, 0, Z, W);
    if (gideon) {
      // however tall he is and however he bends, his face hangs over yours: just behind the crown, well over half a metre up
      const h = safe(() => gideon.character.headWorldPos(_hd), null);
      if (h && S.t > 0) {
        const k = Math.min(1, (G.dt || 0) * 6);
        S.lean += (clamp(h.x - gideon.pos.x, 0.05, 1.15) - S.lean) * k;
        gideon.stoop = clamp((gideon.stoop || 0) + (h.y - 1.62) * 1.6 * (G.dt || 0), 0, 0.75);
      }
      gideon.place({ x: S.x + 0.02 - S.lean, z: Z }, { yaw: E, y: 0 });
      lamps();
      gideon.lookAt(head.set(S.x + 0.2, 0.95, Z));
    }
    if (dani) { dani.place({ x: S.x + 0.62, z: Z - 0.78 }, { yaw: E, y: 0 }); dani.lookAt(DANI_AHEAD.set(S.x + 9, 1.45, Z - 0.4)); }
    if (wheel && wheel.setPos) wheel.setPos(at);
    for (const i of [...lit]) if (S.x > 6 + 4 * i + 1.7) { lit.delete(i); ctx.light('P' + i, false, { instant: !held }); ctx.sound('light_tick', { pos: new THREE.Vector3(6 + 4 * i, 2.7, 13.5), volume: 0.45 }); }
  };
  put();
  const step = perFrame(K.sceneScope || ctx.scope, (dt) => {
    S.t += dt;
    if (S.moving) S.x = Math.min(X1, S.x + V0 * dt * (S.x > 52 ? Math.max(0.15, (X1 - S.x) / 2.2) : 1));
    // his face first; then what is coming; the wheels find every joint in the lino
    const over = S.t < 4.2 && gideon ? safe(() => gideon.character.headWorldPos(_hd), null) : null;      // while he bends down to you, you are looking at him
    const want = over ? clamp(Math.PI / 2 - 0.13 + Math.atan2(S.x - over.x, Math.max(0.3, over.y - 0.98)), 1.4, 2.0) : S.t < 8 ? 1.8 : 1.72;      // (never so far up that his face hangs there without shoulders)
    if (S.t < 0.2) lie.pitch = want; else lie.pitch += (want - lie.pitch) * (1 - Math.exp(-(over ? 3.5 : 0.9) * dt));
    lie.roll = held ? 0 : 0.008 * Math.sin(S.t * 2.1);
    FX.blur = Math.max(0.12, 0.5 - 0.12 * S.t);
    put();
  });
  K.offs.push(step);
  // the story's minutes go on; nobody on this bed can see a clock (nor in the black after it)
  const noClock = perFrame(K.sceneScope || ctx.scope, () => { safe(() => G.hud?.setClock?.(null)); });
  K.offs.push(noClock);
  cue(ctx, 'ride');
  safe(() => ctx.audio.setMuffle(0.25, 2));
  await K.w(ctx.fade(0, 0.6));

  const lines = (async () => {
    await K.sleep(1.1);
    await K.say(catchLineId(info));
    // her hand is on the rail beside yours
    const handAt = () => new THREE.Vector3(S.x + 0.52, 0.95, Z - 0.36);
    const dh = dani ? handTo(dani, 'R', handAt, { seconds: 0.6 }) : null;
    const r = await K.w(holdBeat(ctx, { id: 'ride_hand', at: handAt, prompt: TEXT.PROMPTS.squeezeHand, hold: 0.8, timeout: 5, radius: 4, angle: 3.2, los: false, enabled: () => !S.over, pose: 'hold_hand', side: 'L' }));
    if (r && r.ok) {
      if (r.mine) { safe(() => p.hands.pose('L', 'hold_hand')); safe(() => INPUT.vibrate([40, 90, 40])); }
      sound(ctx, ['sleeve', 'cloth'], { pos: handAt(), volume: 0.5 });
      if (dani) { dani.lookAt('player'); face(dani, 'cry', 0.8); }
      await K.say('F-27');                                // two fingers on the inside of your wrist
    }
    await K.say('F-03');
    if (dh) dh.off(0.8);
    safe(() => p.hands.pose('L', null));
  })();
  if (held) {
    await K.sleep(4.2);
    for (const x of [44.6, 53.6]) {
      await K.w(ctx.fade(1, 0.5));
      S.x = x; S.t = x > 50 ? 9 : 4.5; put();
      await K.w(ctx.fade(0, 0.7));
      await K.sleep(4.0);
    }
  } else await K.until(() => S.x > 52.6, 16);
  await K.w(ctx.wait(lines, 6));
  S.over = true;
  if (gideon) { safe(() => gideon.hum(false)); face(gideon, 'warm'); }
  ctx.say('F-01', { wait: false });
  ctx.sound('door_close', { pos: new THREE.Vector3(51, 1.2, 13.5), volume: 0.8 });
  await K.sleep(1.0);
  await K.w(ctx.fade(1, 1.3));
  step();
  if (wheel) wheel.stop(0.6);
  if (kl) kl.off(0); if (fl) fl.off(0);
  safe(() => p.hands.pose('L', null));
  FX.blur = 0;
  safe(() => p.seated && p.stand && p.stand());
  await K.sleep(1.4);
  noClock();
}
const DANI_AHEAD = new THREE.Vector3(), LOOK_DOWN = new THREE.Vector3(48, 1.3, 13.5), _near = new THREE.Vector3(), _hd = new THREE.Vector3();

/* ======================================================================================= F1 — "Bed 9" */

async function bed9Ending(ctx, K, info) {
  // debug (?debug): info.from = 'room' starts at the waking, 'finale' at the printout
  const from = G.debug ? info.from : null;
  const r = from === 'finale' ? 'skipped' : await K.scene(async () => {
    if (from !== 'room') await theCatch(ctx, K, info);
    await bed9Room(ctx, K);
  });
  // skipped (repeat view) or done: the same black, the same silence
  if (r === 'skipped') {
    safe(() => G.hud?.reset?.());
    await ctx.fade(1, 0.6);
    safe(() => ctx.audio.stopAll?.(0.8));
    await ctx.sleep(1.2);
  }
  await finale(ctx, K);
}

/** Steps 2–12: Side Room 9, lamp-warm. */
async function bed9Room(ctx, K) {
  const fxr = FX;
  // --- the world, re-dressed behind the black ---
  K.reset();
  setState('cutscene');
  const p = G.player;
  const hud = G.hud;
  safe(() => ctx.audio.stopAll?.(0.4));
  safe(() => ctx.audio.setMuffle(0.35, 0.1));
  safe(() => ctx.audio.setWeather('dry', { seconds: 0.1 }));        // the rain has stopped
  safe(() => ctx.audio.setAmbience('room', 2));
  ctx.clock('03:06');                                                // holds; hidden until step 10
  safe(() => hud?.setClock?.(null));
  safe(() => hud?.setItems?.([]));
  safe(() => hud?.setObjective?.(null));
  // the hall: dark, except the kiosk and the station at the far end
  ctx.lights.setHall(8, 0, { instant: true });
  for (const id of ['S1', 'S2', 'S3', 'S4', 'BA1', 'BA2', 'BB1', 'BB2', 'BC1', 'BC2', 'R8']) ctx.light(id, false, { instant: true });
  ctx.light('NS1', true, { instant: true, intensity: 1.15 });
  ctx.light('NS2', true, { instant: true, intensity: 1.15 });
  ctx.light('R9_lamp', true, { instant: true });
  ctx.light('R9_in_use', true, { instant: true });
  // the room
  const bed = ctx.api('r9_bed');
  if (bed) safe(() => { bed.setState && bed.setState('backrest'); bed.setOccupant && bed.setOccupant('legs'); });
  const curtain = ctx.api('r9_curtain');
  if (curtain && curtain.setOpen) safe(() => curtain.setOpen(1, true));     // bunched against the north wall: the view is open
  const stand = ctx.prop('iv_stand', { at: DRIP_WORK, rot: 0.4, opts: { bag: true, side: 'left' } });
  const mon = ctx.loop('monitor_beep', { at: 'r9_monitor', y: 1.1, bubble: true, rate: 64 / 60, volume: 0.55 });
  ctx.dreadSetup({ own: true });                         // (also when the scene is started from here: ?debug)
  safe(() => ctx.audio.setDread?.(0));
  safe(() => ctx.audio.setHeartbeat(64, 0.35));
  // Casey: in the bed, backrest up. Look only: ±40° yaw, ±20° pitch, slow
  // (a phone held upright sees a strip of the room: there the eyes drift to whoever has the scene, and a finger still moves them)
  const eyes = { on: null, was: null, at: new THREE.Vector3() };
  K.offs.push(perFrame(K.sceneScope || ctx.scope, () => {
    const w = p && tall() ? eyes.on : null;
    if (w && w.pos) eyes.at.copy(headOf(w, -0.14)); else if (w) eyes.at.copy(w);
    if (w !== eyes.was) { eyes.was = w; safe(() => p.lookTrack(w ? eyes.at : null, 0.2)); }
  }));
  if (p) {
    p.frozen = false;
    p.canRun = false; p.canInteract = false;
    safe(() => p.setFlashlight && p.setFlashlight(false, { silent: true }));
    p.hasFlashlight = false;
    if (p.fallen || p.getUp) safe(() => p.teleport({ x: BED_EYE.x, z: BED_EYE.z }, SEAT_YAW));
    ctx.seat({ x: BED_EYE.x, z: BED_EYE.z, yaw: SEAT_YAW }, {
      id: 'bed9', yaw: SEAT_YAW, pitch: -0.1, eyeY: 1.16, lookLimit: { yaw: tall() ? 1.0 : 0.70, pitch: 0.35 },
      canExit: false, allowInteract: false, hides: false, exitPrompt: '',
    });
    p.pitch = -0.1;
  }
  K.setLook(0.42);
  safe(() => INPUT.setEnabled(true));
  safe(() => INPUT.setTouchVisible(true));
  safe(() => hud?.setVisible?.(true));
  safe(() => hud?.setReticle?.('none'));
  // people: Dani on the bed edge (Night 5 look, the yellow cardigan in her lap); Gideon at the drip, back turned, humming
  const dani = ctx.spawn('dani', 'n5', { x: DANI_SIT.x, z: DANI_SIT.z });
  const lapCardigan = { g: null };
  if (dani) seatDani(ctx, dani, lapCardigan);
  const gideon = ctx.spawn('gideon', 'r9', { x: GIDEON_DRIP.x, z: GIDEON_DRIP.z });
  if (gideon) {
    safe(() => gideon.teleport({ x: GIDEON_DRIP.x, z: GIDEON_DRIP.z }, GIDEON_DRIP.yaw));
    safe(() => gideon.setAnim('idle', { fade: 0 }));
    gideon.autoLook = false;
    safe(() => gideon.hum(true));
  }
  const work = workTheDrip(ctx, K, gideon, dani);

  // --- the call bell: the only button on screen ---
  const bell = makeCallBell(ctx, K, dani);
  safe(() => hud?.showCallBell?.(() => bell.press()));

  // --- waking ---
  if (fxr) fxr.blur = 0.55;
  await K.w(ctx.fade(0.5, 0.9));
  await K.sleep(0.3);
  await K.w(ctx.fade(1, 0.5));
  await K.w(ctx.fade(0, 1.6));
  const unblur = perFrame(K.sceneScope || ctx.scope, (dt) => { if (fxr) fxr.blur = Math.max(0.08, (fxr.blur || 0) - dt * 0.12); });
  K.offs.push(unblur);
  safe(() => ctx.audio.setMuffle(0.15, 4));
  await K.sleep(0.8);

  // --- 3. Dani (F-04..F-11): something done with her hands every other line, never a speech ---
  const near = (dx, dy, dist) => () => {                                // a point in front of your own face
    const c = G.camera; return _near.set(dx, dy, -dist).applyQuaternion(c.quaternion).add(c.position);
  };
  const way = (x, y, z, v) => v.set(x, y, z).applyQuaternion(G.camera.quaternion), _wf = new THREE.Vector3(), _wp = new THREE.Vector3();
  // from the edge of the bed your face is beside her and out of her reach: to bend over you she gets up and turns to you
  let bend = 0, bendTo = 0;
  const bendOver = (on) => { bendTo = on ? 1 : 0; };
  if (dani) K.offs.push(perFrame(K.sceneScope || ctx.scope, (dt) => {
    if (bend === bendTo) return;
    bend = bendTo > bend ? Math.min(1, bend + dt / 0.7) : Math.max(0, bend - dt / 0.8);
    const e = bend * bend * (3 - 2 * bend);
    safe(() => dani.place({ x: lerp(DANI_SIT.x, 57.36, e), z: lerp(DANI_SIT.z, 12.50, e) }, { yaw: lerp(DANI_SIT.yaw, -1.95, e), y: lerp(DANI_SIT.y, 0, e) }));
    if (lapCardigan.g) lapCardigan.g.position.set(lerp(lapCardigan.at.x, 56.98, e), lapCardigan.at.y, lerp(lapCardigan.at.z, 12.92, e));      // laid on the blanket meanwhile
  }));
  if (dani) { safe(() => dani.lookAt('player')); face(dani, 'warm', 0.7); }
  eyes.on = dani;
  const l4 = K.say('F-04');
  await K.sleep(1.6);
  // she tucks your hair behind your ear
  let hand1 = null;
  if (dani) {
    bendOver(true); act(dani, 'nurse_lean', 'sit', { fade: 0.6 });
    hand1 = handTo(dani, 'R', near(0.03, 0.10, 0.30), { seconds: 0.9, turn: () => ({ fingers: way(-0.25, 0.35, 0.9, _wf), palm: way(0.8, -0.45, 0.1, _wp) }) });      // (the hand on your side of her: the other one came across her own chest, black against the lamp)
    sound(ctx, ['sleeve', 'cloth'], { volume: 0.3 });
  }
  await K.sleep(1.8);
  if (hand1) { hand1.to(near(-0.14, 0.02, 0.28)); await K.sleep(0.7); hand1.off(0.8); }
  await K.w(l4);
  bendOver(false);
  if (dani) { safe(() => dani.setAnim('sit', { fade: 0.6 })); face(dani, 'neutral'); }
  await K.say('F-06');
  // she looks at him; he does not turn round
  if (dani && gideon) safe(() => dani.lookAt(gideon));
  await K.sleep(0.5);
  if (dani) { safe(() => dani.lookAt('player')); face(dani, 'sad'); }
  await K.say('F-07');
  // and at your hand, which she takes
  let hand2 = null;
  if (dani) { hand2 = handTo(dani, 'R', near(0.12, -0.34, 0.5), { seconds: 0.7 }); face(dani, 'cry', 0.8); }
  await K.say('F-08');
  if (gideon) { safe(() => gideon.hum(false)); work.pause = true; safe(() => gideon.lookAt('player')); face(gideon, 'warm', 0.7); eyes.on = gideon; }
  await K.sleep(0.2);
  await K.say('F-09');
  eyes.on = dani;
  if (gideon) safe(() => gideon.lookAt(null));
  work.pause = false;
  if (dani) face(dani, 'stern', 0.6);
  await K.say('F-10');
  if (gideon) safe(() => gideon.hum(true));
  if (dani) face(dani, 'sorry');
  await K.say('F-11');
  if (hand2) hand2.off(0.7);
  await K.sleep(0.3);

  // --- 4. the band (DOC-15), fastened: click ---
  const doc15 = TEXT.DOCS?.['DOC-15'];
  const bandText = (doc15 && doc15.text) || 'WREN, CASEY \u2014 LARKSPUR 4E \u2014 BED 9 \u2014 printed MON 21:04';
  const band = K.faceProp('wristband', { text: bandText, flat: true });
  if (band) {
    const t0 = { k: 0 };
    const stop = perFrame(K.sceneScope || ctx.scope, (dt) => {
      t0.k = Math.min(1, t0.k + dt / 1.1);
      const e = t0.k * t0.k * (3 - 2 * t0.k);
      band.set(lerp(0.12, 0.0, e), lerp(-0.34, -0.03, e), lerp(0.34, 0.27, e), Math.PI, lerp(0.9, 1.32, e), 0.03);     // held to the lamp, close enough to read
    });
    K.offs.push(stop);
    ctx.sound('paper', { volume: 0.35 });
    if (dani) { bendOver(true); act(dani, 'nurse_lean', 'sit', { fade: 0.6 }); safe(() => dani.lookAt(near(0, -0.03, 0.27)().clone())); }
    await K.sleep(1.2);
    ctx.look(bandText, 4.2);
    await K.sleep(1.5);
    await K.say('F-12');
    bendOver(false);
    if (dani) safe(() => { dani.setAnim('sit', { fade: 0.6 }); dani.lookAt('player'); });
    stop();
    // fastened round the wrist: down out of view, click
    const t1 = { k: 0 };
    const stop2 = perFrame(K.sceneScope || ctx.scope, (dt) => {
      t1.k = Math.min(1, t1.k + dt / 0.8);
      const e = t1.k * t1.k;
      band.set(lerp(0.0, 0.16, e), lerp(-0.035, -0.42, e), 0.34, Math.PI, 1.25, 0.04);
    });
    K.offs.push(stop2);
    await K.sleep(0.8);
    stop2();
    band.remove();
    ctx.sound('click', { volume: 0.9 });
    safe(() => INPUT.vibrate(12));
    await K.sleep(0.8);
  } else {
    ctx.look(bandText, 4.2);
    await K.say('F-12');
  }

  // --- 5. the syringe: Casey's own hand rises into frame, closed round it ---
  const sock = safe(() => p.hands.socket('R'), null);          // the real hand when it has loaded, else the plain one
  const hand = sock ? null : K.faceProp('hand_rail', { pose: 'rest', side: 'right', sleeve: 0x9cc7a8, rail: false });
  const syr = K.faceProp('syringe', { cap: false, empty: false, scale: 1.0 });
  if (sock) {
    if (syr) { sock.add(syr.group); syr.group.position.set(-0.012, -0.02, -0.03); syr.group.rotation.set(0, -Math.PI / 2, 0); syr.group.scale.multiplyScalar(1.15); }
    p.hands.pose('R', 'reader');
    ctx.sound('cloth', { volume: 0.5 });
    await K.sleep(1.4);
    await K.say('F-13');
    ctx.sound('click', { volume: 0.4 });
    await K.sleep(0.4);
    if (syr) syr.remove();
    p.hands.pose('R', null);
    await K.sleep(1.0);
  } else if (hand) {
    const h0 = { k: 0 };
    const stop = perFrame(K.sceneScope || ctx.scope, (dt) => {
      h0.k = Math.min(1, h0.k + dt / 1.6);
      const e = h0.k * h0.k * (3 - 2 * h0.k);
      hand.set(lerp(0.34, 0.12, e), lerp(-0.5, -0.2, e), 0.42, -0.9, 0.25, 0.25);
      if (syr) syr.set(lerp(0.3, 0.07, e), lerp(-0.42, -0.135, e), 0.38, 0.35, 0.1, 0.2);
    });
    K.offs.push(stop);
    ctx.sound('cloth', { volume: 0.5 });
    await K.sleep(1.4);
    safe(() => hand.group.userData.api?.setPose?.('grip'));
    await K.say('F-13');
    ctx.sound('click', { volume: 0.4 });
    await K.sleep(0.4);
    stop();
    // she takes it away by the needle end; the hand goes back down
    if (syr) syr.remove();
    const h1 = { k: 0 };
    const stop2 = perFrame(K.sceneScope || ctx.scope, (dt) => {
      h1.k = Math.min(1, h1.k + dt / 1.3);
      const e = h1.k * h1.k;
      hand.set(lerp(0.12, 0.36, e), lerp(-0.2, -0.55, e), 0.42, -0.9, 0.25, 0.25);
    });
    K.offs.push(stop2);
    await K.sleep(1.3);
    stop2();
    hand.remove();
  } else {
    if (syr) syr.remove();
    await K.say('F-13');
  }
  // laid on the blanket
  ctx.prop('syringe', { at: { x: 57.45, z: 13.42 }, y: 0.72, rot: 0.3, opts: { cap: false, empty: true } });
  await K.sleep(0.5);

  // --- 6. the cardigan: over the chest, then back on her; hair pinned up with the pen ---
  if (lapCardigan.g) { ctx.removeProp(lapCardigan.g); lapCardigan.g = null; }
  const chest = K.faceProp('cardigan', { pose: 'lap' });
  if (chest) {
    const c0 = { k: 0 };
    const stop = perFrame(K.sceneScope || ctx.scope, (dt) => {
      c0.k = Math.min(1, c0.k + dt / 1.2);
      const e = c0.k * c0.k * (3 - 2 * c0.k);
      chest.set(0.02, lerp(-0.2, -0.46, e), 0.55, 0.1, lerp(0.2, 0.62, e), 0);
    });
    K.offs.push(stop);
    ctx.sound('cloth', { volume: 0.7 });
    await K.sleep(1.0);
  }
  await K.say('F-14');
  await K.sleep(0.5);
  // she stands
  if (dani) {
    safe(() => dani.setAnim('idle', { fade: 0.6 }));
    safe(() => dani.place({ x: 56.95, z: 12.2 }, { yaw: -0.4, y: 0 }));
  }
  await K.say('F-15');
  if (chest) {
    ctx.sound('cloth', { volume: 0.7 });
    const c1 = { k: 0 };
    const stop = perFrame(K.sceneScope || ctx.scope, (dt) => {
      c1.k = Math.min(1, c1.k + dt / 0.9);
      const e = c1.k * c1.k;
      chest.set(lerp(0.02, -0.3, e), lerp(-0.46, -0.1, e), 0.55, 0.1, 0.62, 0);
    });
    K.offs.push(stop);
    await K.sleep(0.9);
    stop();
    chest.remove();
  }
  // a slow blink — cardigan on, hair up, pen in
  await K.w(ctx.fade(1, 0.5));
  let daniEnd = dani;
  if (dani) {
    daniEnd = ctx.spawn('dani', 'end', { x: 56.95, z: 12.2 });
    if (daniEnd) { safe(() => daniEnd.teleport({ x: 56.95, z: 12.2 }, -0.45)); safe(() => daniEnd.lookAt('player')); bell.setDani(daniEnd); eyes.on = daniEnd; }
  }
  ctx.sound('cloth', { volume: 0.5 });
  await K.sleep(0.5);
  await K.w(ctx.fade(0, 0.9));
  await K.say('F-16');
  await K.sleep(0.4);
  await K.say('F-17');
  await K.sleep(0.5);

  // --- 7. the gap ---
  if (gideon) safe(() => gideon.hum(false));
  await K.say('F-18');
  if (gideon) safe(() => gideon.hum(true));
  eyes.on = HALL_EYES;                                               // from here the doorway is what there is to look at
  if (daniEnd) {
    safe(() => daniEnd.lookAt(null));
    await K.w(ctx.walk(daniEnd, 'r9_inner_in', { speed: 1.3, timeout: 9 }));
    await K.w(ctx.walk(daniEnd, { x: 46.6, z: 13.5 }, { speed: 1.3, timeout: 10 }));
  }
  // the inner and outer doors each wedged open; the curtain open a hand's width. Both leaves hinge at the north jamb
  // (z ≈ 14), so the gap is at the south side: from the pillow the line to the kiosk crosses the doors at z ≈ 13.5,
  // and a leaf must stand past ~0.7 of open before that line is clear of it (at 0.24 the leaf, seen edge-on from the
  // bed, still covers the whole doorway). 0.92 leaves room for two people side by side, lined up on the bed's sight line.
  ctx.door('d_9_outer', { locked: false, ajar: GAP_AJAR, side: 'b' });
  ctx.door('d_9_inner', { ajar: GAP_AJAR, side: 'b' });
  ctx.sound('door_close', { at: { x: 48, z: 13.5 }, volume: 0.4 });
  // the far end must read from the pillow, 46 m off: the ward's fog (density 0.045) swallows 98 % of the kiosk at
  // that range, so while the doors stand open it thins over 3 s to GAP_FOG (≈ 16 % at the kiosk); dark hall, lit end
  {
    const f0 = (G.scene && G.scene.fog && G.scene.fog.density) || 0.045;
    let k = 0;
    const stopFog = perFrame(K.sceneScope || ctx.scope, (dt) => { k = Math.min(1, k + dt / 3); safe(() => setFog(f0 + (GAP_FOG - f0) * k * k * (3 - 2 * k))); if (k >= 1) stopFog(); });
    K.offs.push(stopFog);
    // …and the far end is lit up a little brighter than the night (the kiosk panels and the station): small and bright
    for (const id of ['P1', 'P2']) ctx.light(id, true, { intensity: 1.7 });
    for (const id of ['NS1', 'NS2']) ctx.light(id, true, { intensity: 2.1 });
  }
  if (daniEnd) {
    // she walks off into the dark; we pick her up again in the light at the far end
    ctx.walk(daniEnd, { x: 40, z: 13.4 }, { speed: 1.5, timeout: 8 });
  }
  await K.sleep(5.5);
  if (daniEnd) safe(() => { daniEnd.stop(); daniEnd.teleport(DANI_KIOSK, DANI_KIOSK.yaw); });
  await K.sleep(2.5);

  // --- 8. 20:47 at the kiosk ---
  const starter = ctx.spawn('new_starter', null, { x: 9.6, z: 13.6 });
  if (starter) {
    safe(() => starter.teleport({ x: 9.6, z: 13.6 }, E));
    starter.farLight = true;
    if (daniEnd) daniEnd.farLight = true;
    await K.w(ctx.walk(starter, NEW_STARTER_AT, { speed: 1.2, timeout: 6 }));
  }
  ctx.sound('kiosk_beep', { pos: KIOSK, volume: 1, maxDist: 70 });
  safe(() => ctx.api('kiosk')?.setScreen?.(['NEW', 'STARTER', 'SAT 20:47']));
  bell.daniAtStation = true;
  await K.sleep(0.6);
  await K.say('F-19', { mode: 'distant' });
  if (starter) safe(() => starter.face(DANI_KIOSK.yaw + PI, 0.5));
  await K.say('F-20', { mode: 'distant' });
  if (daniEnd) safe(() => daniEnd.face(E, 0.6));
  // she points; they walk down to see it. The panels come on above them, one by one, as if the ward were pleased.
  const litUp = new Set([1, 2]);
  const lamps = perFrame(K.sceneScope || ctx.scope, () => {
    if (!starter) return;
    for (let i = 3; i <= 10; i++) if (!litUp.has(i) && starter.pos.x > 6 + 4 * i - 2.6) {
      litUp.add(i);
      ctx.light('P' + i, true, { intensity: 1.25 });
      ctx.sound('light_tick', { pos: new THREE.Vector3(6 + 4 * i, 2.7, 13.5), volume: 0.6, maxDist: 60 });
    }
  });
  K.offs.push(lamps);
  const l21 = K.say('F-21', { mode: 'distant' });
  if (daniEnd) act(daniEnd, 'point', 'point', { fade: 0.3 });
  if (starter) { safe(() => starter.face(E, 0.9)); safe(() => starter.lookAt(LOOK_DOWN)); }
  await K.sleep(1.6);
  const LINE = 46.55;                                       // the seam in the lino is at 47: ten metres from the pillow
  const w1 = starter ? ctx.walk(starter, { x: LINE, z: 13.2 }, { speed: 2.0, timeout: 24, arriveYaw: E, keepLook: true }) : null;
  const w2 = daniEnd ? (async () => { await ctx.sleep(0.5); await ctx.walk(daniEnd, { x: LINE - 0.3, z: 13.62 }, { speed: 2.0, timeout: 25, arriveYaw: E }); })() : null;
  bell.daniAtStation = false;
  bell.waiting = true;                                      // whatever you press from here on, they hear it
  // pressed while they are still on their way: they look up, and keep coming
  const lookUp = perFrame(K.sceneScope || ctx.scope, () => { if (bell.presses > seenPresses) { seenPresses = bell.presses; if (starter) safe(() => starter.lookAt('player')); } });
  let seenPresses = bell.presses;
  K.offs.push(lookUp);
  // the slot of light is all there is to look at, and it gets bigger the nearer they come
  let zoom = 0, close = 0, eyesOn = null;
  // (the closer the look, the less of the room round it: your eyes go to the two of them, or their heads are out of the picture)
  const lookClose = () => { close = 11; if (!eyesOn) eyesOn = holdView(ctx, new THREE.Vector3(47.2, 1.25, 13.4), 0.5); };
  const lean = perFrame(K.sceneScope || ctx.scope, (dt) => {
    const near = starter ? Math.min(1, Math.max(0, (starter.pos.x - 30) / 16)) : 0;
    zoom += ((bell.doorShut ? 0 : near * (reduceMotion() ? 8 : 24 + close)) - zoom) * (1 - Math.exp(-1.2 * dt));
    narrow(ctx, zoom);
    if (p) p.focus = zoom;                                  // (further in than a held look goes: they are ten metres off)
  });
  K.offs.push(() => { lean(); narrow(ctx, 0); if (eyesOn) eyesOn(); });
  await K.w(l21);
  if (w1) await K.w(ctx.wait(w1, 24));
  if (w2) await K.w(ctx.wait(w2, 3));
  if (starter) safe(() => { starter.setAnim('idle', { fade: 0.4 }); starter.lookAt('player'); });
  if (daniEnd) safe(() => daniEnd.lookAt('player'));
  face(starter, 'fear', 0.4);
  // they stand on the good side of the line and look at a door that is not quite shut. It is up to you.
  await K.sleep(0.6);
  if (!bell.presses) safe(() => hud?.showCallBell?.(() => bell.press()));
  const heard = await K.until(() => bell.presses > 0, 8);
  if (heard) {
    if (!bell.ringing) bell.press(true);
    await K.sleep(0.7);
    face(starter, 'fear', 0.8);
    // over the line
    lookClose();
    if (starter) ctx.walk(starter, { x: 47.45, z: 13.2 }, { speed: 0.8, timeout: 3, arriveYaw: E, keepLook: true });
    await K.say('F-28', { mode: 'distant' });
    await K.sleep(0.3);
    face(daniEnd, 'neutral');
    if (!bell.said) await K.say('F-23', { mode: 'distant' });        // (she has said it already, from the desk: this time there is nothing to say)
    else await K.sleep(0.9);
    if (daniEnd) {
      ctx.walk(daniEnd, { x: 47.18, z: 13.6 }, { speed: 1.2, timeout: 2, arriveYaw: E });
      await K.sleep(0.7);
      act(daniEnd, 'hand_on_shoulder', 'idle', { fade: 0.3 });
      if (starter) handTo(daniEnd, 'R', () => _near.set(starter.pos.x - 0.02, 1.38, starter.pos.z + 0.15), { seconds: 0.5 });
      sound(ctx, ['sleeve', 'cloth'], { pos: new THREE.Vector3(47, 1.4, 13.5), volume: 0.4 });
    }
    bell.silence();
  }
  await K.sleep(0.4);
  lookClose();
  if (daniEnd) { safe(() => daniEnd.lookAt('player')); face(daniEnd, 'sad', 0.8); }
  await K.say('F-22', { mode: 'distant' });
  await K.sleep(1.2);
  lookUp();
  // and they go back up the ward, talking, and the panels stay on for them
  if (starter) ctx.walk(starter, { x: 30, z: 13.3 }, { speed: 1.2, timeout: 20 });
  if (daniEnd) ctx.after(0.5, () => ctx.walk(daniEnd, { x: 30, z: 13.9 }, { speed: 1.2, timeout: 20 }));
  await K.sleep(1.4);

  // --- 10. the door ---
  if (gideon) {
    safe(() => gideon.hum(false));
    work.stop();
    await K.w(ctx.walk(gideon, { x: 52.1, z: 13.5 }, { speed: 1.0, timeout: 8, arriveYaw: W }));
  }
  ctx.door('d_9_inner', { open: false });
  ctx.sound('door_close', { at: { x: 51, z: 13.5 }, volume: 0.8 });
  bell.doorShut = true;
  if (eyesOn) { eyesOn(); eyesOn = null; }
  await K.say('F-24');
  await K.w(ctx.fade(1, 0.4));
  safe(() => setFog());                                              // (in the black) the room's own murk is back
  lamps();
  ctx.lights.setHall(8, 0, { instant: true });
  for (const id of ['P1', 'P2']) ctx.light(id, true, { instant: true, intensity: 1 });
  for (const id of ['NS1', 'NS2']) ctx.light(id, true, { instant: true, intensity: 1.15 });
  await K.sleep(1.5);
  work.stop();
  if (stand) safe(() => ctx.place(stand, DRIP_STAND.x, 0, DRIP_STAND.z));                 // (in the black: beside the bed, for what comes next)
  if (gideon) safe(() => { gideon.stop(); gideon.teleport({ x: GIDEON_DRIP.x, z: GIDEON_DRIP.z }, E + 0.25); gideon.setAnim('idle', { fade: 0 }); });
  for (const key of ['dani', 'new_starter']) safe(() => ctx.despawn(key));
  safe(() => hud?.setClock?.('03:06'));
  await K.w(ctx.fade(0, 1.0));
  await K.sleep(1.2);

  // --- 11. Gideon ---
  eyes.on = gideon;
  if (gideon) {
    safe(() => gideon.lookAt('player'));
    await K.w(ctx.walk(gideon, GIDEON_MINT, { speed: 0.9, timeout: 8 }));
    safe(() => gideon.setAnim('reach', { fade: 0.4 }));
    ctx.sound('wrapper', { at: BEDSIDE_TOP, volume: 0.9 });
    await K.sleep(1.2);
    ctx.prop('mint', { at: { x: BEDSIDE_TOP.x, z: BEDSIDE_TOP.z }, y: BEDSIDE_TOP.y, rot: 0.6, opts: { unwrapped: true } });
    await K.sleep(0.5);
    safe(() => gideon.setAnim('idle', { fade: 0.4 }));
    safe(() => gideon.lookAt('player'));
  }
  await K.say('F-25');
  await K.sleep(0.4);
  ctx.clock('03:07', { tick: true, gate: '03:08' });
  ctx.sound('clock_tick_loud', { at: 'r9_clock', y: 2.0, volume: 1 });
  await K.sleep(0.9);
  if (gideon) {
    await K.w(ctx.walk(gideon, { x: GIDEON_DRIP.x, z: GIDEON_DRIP.z }, { speed: 0.9, timeout: 8, arriveYaw: E + 0.4 }));
    safe(() => gideon.setAnim('reach', { fade: 0.4 }));
  }
  await K.say('F-26');
  ctx.sound('click', { at: DRIP_STAND, volume: 0.8 });
  // he connects the line. Look control fades to zero.
  const fade = { k: 0 };
  const stopLook = perFrame(K.sceneScope || ctx.scope, (dt) => {
    fade.k = Math.min(1, fade.k + dt / 4);
    K.setLook(0.42 * (1 - fade.k));
    if (fxr) fxr.blur = 0.08 + 0.5 * fade.k;
  });
  K.offs.push(stopLook);
  if (gideon && p && !tall()) safe(() => p.lookTrack(gideon.character.group, 0.25));
  safe(() => ctx.audio.setMuffle(0.45, 6));

  // --- 12. the beeps slow. One long tone, 6 s. Click. Black. The waltz, then nothing. ---
  for (const bpm of [56, 48, 40, 32, 24]) {
    mon.setRate(bpm / 60);
    safe(() => ctx.audio.setHeartbeat(bpm, 0.35));
    await K.sleep(2.2);
  }
  mon.stop(0.05);
  safe(() => ctx.audio.setHeartbeat(0, 0));
  K.record();
  safe(() => hud?.showCallBell?.(null));
  bell.off();
  const tone = ctx.loop('flatline', { at: 'r9_monitor', y: 1.1, bubble: true, volume: 0.7 });
  await K.sleep(6);
  tone.stop(0.02);
  ctx.sound('click', { volume: 0.9 });
  fxr && (fxr.blur = 0);
  safe(() => ctx.audio.setMuffle(0, 0.1));
  await K.w(ctx.fade(1, 0.05));
  stopLook();
  safe(() => p && p.lookTrack && p.lookTrack(null));
  safe(() => hud?.setClock?.(null));
  safe(() => ctx.audio.setAmbience('silence', 0.5));
  safe(() => ctx.audio.stopAll?.(0.3));
  await K.sleep(3.0);                                                 // three seconds of full silence
  // …and then the whole waltz, once, to the end, through everything that is printed after you
  if (typeof ctx.audio.cue === 'function') K.waltz = true;
  else {
    const waltz = ctx.loop('radio_waltz', { volume: 0.5, bubble: true });
    await K.sleep(7);
    waltz.stop(2.5);
    await K.sleep(2.5);
  }
}

/** Dani sits on the bed edge with the yellow cardigan in her lap. */
function seatDani(ctx, dani, lapCardigan) {
  safe(() => dani.teleport({ x: DANI_SIT.x, z: DANI_SIT.z }, DANI_SIT.yaw));
  safe(() => dani.place({ x: DANI_SIT.x, z: DANI_SIT.z }, { yaw: DANI_SIT.yaw, y: DANI_SIT.y }));
  safe(() => dani.setAnim('sit', { fade: 0 }));
  dani.solid = false;
  // the cardigan, loosely folded on her knees
  const fx = -Math.sin(DANI_SIT.yaw) * 0.32, fz = -Math.cos(DANI_SIT.yaw) * 0.32;
  lapCardigan.g = ctx.prop('cardigan', { at: { x: DANI_SIT.x + fx, z: DANI_SIT.z + fz }, y: 0.66, rot: DANI_SIT.yaw, opts: { pose: 'lap' } });
  if (lapCardigan.g) lapCardigan.at = lapCardigan.g.position.clone();
}

/**
 * Step 9: CALL BELL. Any press lights a pinpoint "9" on the far station panel with a distant buzz. The first time
 * Dani is at the station she reaches over without looking and cancels it (F-23); later presses are cancelled in
 * silence. Once the inner door is shut it still buzzes, far away, and nobody comes.
 */
function makeCallBell(ctx, K, daniActor) {
  let dani = daniActor;
  let lit = false, buzz = null, cancelAt = -1, said = false, offAt = -1, alive = true;
  const B = {
    daniAtStation: false, doorShut: false, presses: 0, waiting: false,
    get ringing() { return !!buzz; },
    get said() { return said; },
    /** Dani has dealt with it: the lamp goes, the buzz goes. */
    silence() { B.waiting = false; cancelAt = -1; lit = false; offAt = -1; said = true; safe(() => ctx.api('call_panel')?.cancel?.()); if (buzz) { buzz.stop(0.15); buzz = null; } },
    setDani(a) { dani = a; },
    press(again) {
      if (!alive) return;
      if (!again) B.presses++;
      const panel = ctx.api('call_panel');
      safe(() => panel && panel.setLamp && panel.setLamp(9, true));
      lit = true;
      if (!buzz) buzz = ctx.loop('call_buzz', { pos: STATION_PANEL, volume: 0.9, maxDist: 75, carry: 1, bubble: true });
      offAt = G.time + (B.waiting ? 30 : 2.6);              // once they are listening it rings until somebody deals with it
      if (B.daniAtStation && !B.doorShut && cancelAt < 0) cancelAt = G.time + 1.4;
      events.emit('ending:callbell', { presses: B.presses });
    },
    /** Wait (≤ seconds) for a pending cancel to play out. */
    async settle(seconds) { await K.until(() => cancelAt < 0 && !said || cancelAt < 0, seconds); },
    off() {
      alive = false;
      if (buzz) { buzz.stop(0.3); buzz = null; }
      safe(() => ctx.api('call_panel')?.cancel?.());
    },
  };
  const unhook = perFrame(K.sceneScope || ctx.scope, () => {
    if (!alive) return;
    // the buzz is a short burst per press
    if (buzz && offAt > 0 && G.time > offAt && !(B.daniAtStation && cancelAt > 0)) { buzz.stop(0.4); buzz = null; }
    // lit before Dani got there: she cancels it as soon as she is at the station
    if (lit && B.daniAtStation && !B.doorShut && cancelAt < 0) cancelAt = G.time + 1.4;
    if (cancelAt > 0 && G.time >= cancelAt) {
      cancelAt = -1;
      lit = false;
      safe(() => ctx.api('call_panel')?.cancel?.());
      if (buzz) { buzz.stop(0.15); buzz = null; }
      if (dani) safe(() => dani.setAnim('reach', { fade: 0.2 }));
      ctx.after(0.8, () => { if (dani) safe(() => dani.setAnim('idle', { fade: 0.3 })); });
      if (!said) { said = true; ctx.say('F-23', { mode: 'distant', wait: false }); }
    }
  });
  K.offs.push(unhook);
  ctx.onCleanup(() => B.off());
  return B;
}

/** Steps 13–15 + credits + the ending screen. */
async function finale(ctx, K) {
  const hud = G.hud;
  K.record();
  K.toScreens();
  safe(() => ctx.audio.stopAll?.(0.2));
  cue(ctx, 'waltz_full', { fade: 0.4 });
  ctx.fade(1, 0);
  safe(() => G.player && G.player.stand && G.player.seated && G.player.stand());
  // 13. the TIMEKEEPER printout, typed on black with the kiosk beep
  await ctx.sleep(0.6);
  if (hud && hud.showTerminal) await ctx.wait(hud.showTerminal(bed9Printout(), { typed: true }), 120);
  await ctx.sleep(0.5);
  // 14. the clipping
  if (hud && hud.showClipping) await ctx.wait(hud.showClipping(ENDING_TEXT.main.clipping || TEXT.CLIPPING), 150);
  safe(() => hud?.closeClipping?.());
  await ctx.sleep(0.6);
  // 15. a wheel squeaks. The title card; the new starter's clock-in beneath it, in terminal type
  ctx.sound('wheel_squeak', { volume: 0.8 });
  await ctx.sleep(1.1);
  const hum = ctx.loop('light_buzz', { volume: 0.45, bubble: true });
  if (hud && hud.titleCard) await ctx.wait(hud.titleCard({ big: TEXT.TITLE, small: ENDING_TEXT.main.newStarter, seconds: 5.5, style: 'quiet' }), 9);
  // credits over the fluorescent hum
  await credits(ctx, K);
  // bed 9 is the end of the week: the save goes back to Monday (endings kept)
  safe(() => clearSave({ keepEndings: true }));
  const action = hud && hud.showEnding
    ? await ctx.wait(hud.showEnding({
      id: 'bed9', title: ENDING_TEXT.main.title || TEXT.TITLE, sub: '',
      lines: ENDING_TEXT.main.lines, buttons: ENDING_TEXT.main.buttons,
    }))
    : 'title';
  hum.stop(0.4);
  K.act(action || 'title', 1);
}

/** Credits: four cards on black over the hum — the second is the makers' signature. Repeat views skip by tap / key. */
async function credits(ctx, K) {
  if (typeof document === 'undefined') return;
  const root = document.createElement('div');
  root.className = 'dge-credits';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Credits');
  const mk = (cls, text) => { const e = document.createElement('p'); e.className = cls; if (text != null) e.textContent = text; return e; };
  const card = (...kids) => { const c = document.createElement('div'); c.className = 'dge-credits__card'; for (const k of kids) c.appendChild(k); root.appendChild(c); return c; };
  const sigWrap = document.createElement('div');
  sigWrap.className = 'dge-credits__sig';
  sigWrap.setAttribute('aria-label', SIGNATURE_TEXT);
  sigWrap.appendChild(signatureBadge());
  const cards = [
    card(mk('dge-credits__big', TEXT.TITLE), mk('dge-credits__line', 'Five nights on Larkspur Ward.')),
    // the badge already reads "Made by TENDHA, Lala & Angelina"; SIGNATURE_TEXT stays as its accessible label only
    card(sigWrap),
    card(mk('dge-credits__small', 'The ward'), mk('dge-credits__line', 'was built in your browser as you played.'),
      mk('dge-credits__line', 'Voices are computer-generated.'),
      mk('dge-credits__line', 'Sounds, instruments, faces and surfaces: public-domain recordings and scans. Full list in assets/CREDITS.md.'), mk('dge-credits__small', 'Made with'), mk('dge-credits__line', 'three.js')),
    card(mk('dge-credits__line', 'Thank you for covering the shift.'), mk('dge-credits__small', 'You can clock out now.')),
  ];
  const skipHint = mk('dge-credits__skip', G.isTouch || INPUT.input.mode === 'touch' ? 'Tap to skip' : 'Click / Enter to skip');
  root.appendChild(skipHint);
  document.body.appendChild(root);
  K.dom.push(root);
  let skip = false;
  const canSkip = K.seen;
  const doSkip = () => { if (canSkip) skip = true; };
  root.addEventListener('click', doSkip);
  const onKey = (e) => {
    if (e.repeat) return;
    if (['Enter', 'NumpadEnter', 'Space', 'Escape', 'KeyE'].includes(e.code)) { e.preventDefault(); doSkip(); }
  };
  window.addEventListener('keydown', onKey, true);
  const off = () => window.removeEventListener('keydown', onKey, true);
  K.offs.push(off);
  if (canSkip) skipHint.classList.add('on');
  const HOLD = [3.6, 4.6, 6.4, 3.8];
  for (let i = 0; i < cards.length && !skip; i++) {
    cards[i].classList.add('on');
    await ctx.until(() => skip, HOLD[i]);
    cards[i].classList.remove('on');
    if (!skip) await ctx.until(() => skip, 1.0);
  }
  off();
  root.style.transition = 'opacity .6s ease';
  root.style.opacity = '0';
  await ctx.sleep(0.6);
  root.remove();
}

/* ========================================================================== F2 — "You went in there" */

async function earlyEnding(ctx, K, n, info = {}) {
  const r = G.debug && info.from === 'finale' ? 'skipped' : await K.scene(async () => {
    await earlyRoom(ctx, K, n);
  });
  if (r === 'skipped') {
    safe(() => G.hud?.reset?.());
    await ctx.fade(1, 0.6);
    safe(() => ctx.audio.stopAll?.(0.8));
    await ctx.sleep(1.0);
  }
  const hud = G.hud;
  K.record();
  K.toScreens();
  ctx.fade(1, 0);
  safe(() => G.player && G.player.seated && G.player.stand());
  await ctx.sleep(0.5);
  if (hud && hud.showTerminal) await ctx.wait(hud.showTerminal(earlyPrintout(n), { typed: true }), 120);
  await ctx.sleep(0.4);
  const T = ENDING_TEXT.early(n);
  const action = hud && hud.showEnding
    ? await ctx.wait(hud.showEnding({
      id: 'early', title: '', sub: '', night: n,
      lines: [T.found, '', { text: T.headline + ' ' + T.nightLine, strong: true }, T.last],
      buttons: T.buttons,
    }))
    : 'title';
  K.act(action || 'title', n);
}

async function earlyRoom(ctx, K, n) {
  const p = G.player;
  const hud = G.hud;
  // the ward as the level made it (the night is over) — but the doors stay as the player left them
  K.reset();
  setState('cutscene');
  ctx.door('d_9_outer', { locked: false, open: true, instant: true, silent: true });
  ctx.door('d_9_inner', { open: true, instant: true, silent: true });
  ctx.door('d_9_inner', { prompt: '', onUse: () => true });
  safe(() => hud?.setObjective?.(null));
  safe(() => hud?.setWaypoint?.(null));
  safe(() => hud?.setClock?.(null));
  // the night's clock keeps creeping (story.js re-shows it each new minute): keep it off the screen in here
  let shownMin = -1;
  K.offs.push(perFrame(K.sceneScope || ctx.scope, () => {
    const m = Math.floor(Number(ctx.minutes) || 0);
    if (m !== shownMin) { shownMin = m; safe(() => hud?.setClock?.(null)); }
  }));
  safe(() => ctx.audio.setAmbience('room', 1.5));
  safe(() => ctx.audio.setWeather('dry', { seconds: 1 }));
  ctx.light('R9_lamp', true, { instant: true });
  ctx.light('R9_in_use', true, { instant: true });
  // the same lovely room. Curtain drawn. Gideon's silhouette bent over the bed. He does not turn.
  const bed = ctx.api('r9_bed');
  if (bed) safe(() => { bed.setState && bed.setState(n === 4 ? 'made' : 'occupied'); if (n !== 4 && bed.setOccupant) bed.setOccupant(true); });
  const gideon = ctx.spawn('gideon', 'r9', 'r9_gideon_work');
  if (gideon) {
    safe(() => gideon.teleport('r9_gideon_work', S));
    safe(() => gideon.setAnim('work_bent', { fade: 0 }));
    gideon.autoLook = false;
    safe(() => gideon.hum(true));
  }
  const curtain = ctx.api('r9_curtain');
  if (curtain) {
    safe(() => curtain.setOpen && curtain.setOpen(0, true));
    safe(() => curtain.setLamp && curtain.setLamp(new THREE.Vector3(58.42, 1.12, 12.02)));
    safe(() => curtain.setProjector && curtain.setProjector(new THREE.Vector3(67, 1.1, 13.6)));
    const srcs = [ctx.propGroup('r9_bed'), gideon && gideon.character && gideon.character.group, ctx.propGroup('r9_drip'), ctx.propGroup('r9_monitor')].filter(Boolean);
    safe(() => curtain.setSources && curtain.setSources(srcs));
    safe(() => curtain.setLevel && curtain.setLevel(1));
  }
  const mon = ctx.loop('monitor_beep', { at: 'r9_monitor', y: 1.1, bubble: true, rate: 1.1, volume: 0.5 });
  let aggie = null;
  if (n === 4) {
    // Aggie is alive, in the wheelchair, in her coat
    ctx.prop('wheelchair', { at: { x: 55.3, z: 15.3 }, rot: W + 0.5, opts: { blanket: true } });
    aggie = ctx.spawn('aggie', 'coat', { x: 55.3, z: 15.3 });
    if (aggie) {
      safe(() => aggie.place({ x: 55.38, z: 15.25 }, { yaw: E - 0.5 + PI, y: 0.06 }));
      safe(() => aggie.setAnim('sit', { fade: 0 }));
      aggie.solid = false;
    }
  }
  // Casey steps in; the door clicks behind them
  if (p) {
    p.frozen = true;
    safe(() => p.setFlashlight && p.setFlashlight(false, { silent: true }));
    const walked = p.walkTo ? await K.w(ctx.wait(p.walkTo('r9_inner_in', { speed: 0.9, yaw: E }), 6)) : false;
    if (!walked) safe(() => p.teleport('r9_inner_in', E));
    p.frozen = false;
    ctx.seat('r9_inner_in', { yaw: E + 0.18, eyeY: 1.6, lookLimit: { yaw: 1.25, pitch: 0.45 }, canExit: false, allowInteract: false, hides: false, exitPrompt: '' });
  }
  safe(() => INPUT.setEnabled(true));
  await K.sleep(1.6);
  if (aggie) safe(() => aggie.lookAt('player'));
  for (const lid of EARLY_LINES[n] || []) {
    const isAggie = lid === 'F2-03';
    if (!isAggie && gideon) safe(() => gideon.hum(false));
    await K.say(lid, isAggie ? {} : { mode: 'muffled' });
  }
  if (gideon) safe(() => gideon.hum(true));
  await K.sleep(0.6);
  // the door clicks behind; Dani, out of breath
  ctx.door('d_9_inner', { open: false });
  ctx.sound('lock_click', { at: { x: 51, z: 13.5 }, volume: 1 });
  const dani = ctx.spawn('dani', null, { x: 51.45, z: 13.5 });
  if (dani) { safe(() => dani.teleport({ x: 51.45, z: 13.5 }, E)); safe(() => dani.lookAt('player')); }
  const breath = ctx.loop('breath_scared', { at: { x: 51.4, z: 13.5 }, y: 1.5, volume: 0.6 });
  await K.sleep(1.0);
  breath.stop(1.0);
  for (const lid of EARLY_LINES.dani) await K.say(lid);
  // a hand on the shoulder. Hiss. Black. A monitor's long tone. Click.
  ctx.sound('grab', { volume: 0.9 });
  safe(() => screenShake(0.5, 0.4));
  safe(() => p && p.cameraKick && p.cameraKick(-0.05, 0.3));
  safe(() => INPUT.vibrate(80));
  await K.sleep(0.25);
  ctx.sound('hiss_inject', { volume: 1 });
  safe(() => ctx.audio.setMuffle(0.8, 1.5));
  await K.w(ctx.fade(1, 1.4));
  mon.stop(0.05);
  if (gideon) safe(() => gideon.hum(false));
  K.record();
  const tone = ctx.loop('flatline', { volume: 0.6, bubble: true });
  await K.sleep(3.5);
  tone.stop(0.02);
  ctx.sound('click', { volume: 0.9 });
  safe(() => ctx.audio.setMuffle(0, 0.1));
  safe(() => ctx.audio.stopAll?.(0.2));
  await K.sleep(1.4);
}
