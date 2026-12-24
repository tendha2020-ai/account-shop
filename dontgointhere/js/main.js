// main.js — boot, main loop, pause/menu flow and the debug API.

import {
  THREE, G, events, setState, loadSettings, loadSave, clearSave, tickTimers, clamp, createScope,
} from './core.js';
import * as render from './render.js';
import * as input from './input.js';
import * as audio from './audio.js';
import * as textures from './textures.js';
import * as characters from './characters.js';
import { initHud } from './hud.js';
import { buildLevel } from './level.js';
import { initPlayer } from './player.js';
import { initActors } from './actors.js';
import { initStory } from './story.js';
import { spawnCast } from './cast.js';
import * as signature from './signature.js';
import * as assets from './assets.js';            // files (G.assets): sounds, voices, people, surfaces
import './voices.js';                             // what people say (G.voices)
import { initLegacy } from './legacy.js';
import { initScares } from './scares.js';
import { initNet, connectUi } from './net.js';
import { initRemote } from './remote.js';
import { listInteractables, getInteractable, trigger, isEnabled, promptOf } from './interact.js';

const $ = (id) => document.getElementById(id);

let hud = null;
let timeScale = 1;
let lastNow = 0;
let pausedFrom = 'playing';
let menuT = 0;
let booted = false;
let demo = null;                 // the running window.__dgit.demo(), if any
const mirror = { subtitle: null, thought: null, objective: null, items: [], clock: null };   // what the HUD was last told (debug state)
const storyLog = [];             // the last 200 game events (window.__dgit.log)

/* -------------------------------------------------------------------- boot */

// The bar is honest: its first half is the code arriving (index.html counts the files as they land), the second half
// is the work below, each step moving it only once it is done.
function progress(p, text) {
  if (window.__bootShow) window.__bootShow(0.5 + 0.5 * p);
  if (text && $('bootText')) $('bootText').textContent = text;
}

function bootError(err) {
  console.error('[boot]', err);
  const t = $('bootText');
  if (t) {
    t.className = 'err';
    t.textContent = 'The game could not start.\n' + (err && err.message ? err.message : String(err));
  }
}

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

/** The makers' signature (signature.js) is decoration: it must never be able to stop the boot. */
function sign(step) {
  try { signature[step]?.(); } catch (err) { console.warn('[signature] ' + step, err); }
}

/** The emotes (emotes.js and what it needs: 60 KB) come when somebody can do them, behind what a night starts with. → Promise<module | null> */
let emotesIn = null;
function wantEmotes() {
  if (!emotesIn) emotesIn = import('./emotes.js').then((m) => { m.initEmotes(); events.emit('emotes', {}); return m; }).catch((err) => { emotesIn = null; console.warn('[initEmotes]', err); return null; });
  return emotesIn;
}

/** … a few seconds after you can walk: until then nobody can dance and the line has better things to do. */
function soon() { if (!emotesIn) setTimeout(G.state === 'playing' && !G.player.frozen ? wantEmotes : soon, 4000); }

async function boot() {
  loadSettings();
  sign('signBootScreen');
  progress(0.02, 'Clocking in');
  await nextFrame();

  const canvas = $('view');
  render.initRenderer(canvas);
  G.render = render;
  assets.initAssets(render.getQuality());        // before anybody can ask for a file
  progress(0.1);
  await nextFrame();
  textures.initTextures(render.getQuality());
  if (characters.setMaterialProvider) {
    try { characters.setMaterialProvider(textures.mat, { color: textures.matColor }); } catch (e) { console.warn(e); }
  }
  progress(0.2);
  await nextFrame();
  audio.initAudio();
  input.initInput(canvas, $('touch'));
  hud = initHud($('hud')) || G.hud;
  G.hud = hud;
  hud.connect?.({ render, input, audio });
  input.setTouchVisible(false);
  progress(0.3, 'Finding the ward');
  await nextFrame();

  buildLevel();
  sign('placeWorldSignatures');
  progress(0.62, 'Changing into uniform');
  await nextFrame();

  initPlayer();
  initActors();
  initStory();
  try { (await import('./blood.js')).initBlood(); } catch (err) { console.warn('[blood]', err); }   // the blood (blood.js)
  progress(0.72);
  await nextFrame();
  try { initLegacy(); } catch (err) { console.warn('[legacy]', err); }   // the ward remembers you (legacy.js)
  try { initScares(); } catch (err) { console.warn('[scares]', err); }   // the Scare Director (scares.js)
  try { initNet(); } catch (err) { console.warn('[net]', err); }         // playing together (net.js); inert in solo
  try { initRemote(); } catch (err) { console.warn('[remote]', err); }   // the shared game + the partner (remote.js); before warmup: it reserves a light
  // who you are, seeing yourself, the emotes (CONTRACT7). Each is an extra: the night runs without any of them.
  for (const [load, fn] of [[() => import('./whoscreen.js'), 'initWho'], [() => import('./view.js'), 'initView'], [() => import('./wheel.js'), 'initWheel']]) {
    try { (await load())[fn](); } catch (err) { console.warn('[' + fn + ']', err); }
  }
  G.wantEmotes = wantEmotes;
  events.on('night:start', ({ night } = {}) => { if (G.net?.duo || G.settings.character !== 'casey') G.assets.gate('n' + night, 60).then(soon); });
  progress(0.8, 'Reading the board');
  await nextFrame();

  placeMenuCamera(0);
  if (render.warmup) {
    try { await render.warmup(); } catch (e) { console.warn('[warmup]', e); }
  }
  progress(1, 'Clocking in');

  wireUi();
  try { connectUi({ startNight: duoBegin, loadSave, clearSave }); } catch (err) { console.warn('[net] ui', err); }
  installDebug();
  sign('mountSignature');
  showMenu();

  booted = true;
  window.__booted = true;
  clearTimeout(window.__bootTimer);
  const b = $('boot');
  if (b) { b.classList.add('done'); setTimeout(() => b.remove(), 1200); }

  lastNow = performance.now();
  requestAnimationFrame(frame);
}

/* ---------------------------------------------------------------- UI flow */

/** Put back to neutral everything a night may have bent (the story's stop() does its own tidying first). */
function neutral() {
  stopDemo();
  timeScale = 1;
  const fx = render.fx;
  fx.fear = 0; fx.red = 0; fx.glitch = 0; fx.blur = 0; fx.flash = 0; fx.exposure = 1;
  const p = G.player;
  if (p) {
    p.reset?.();
    p.setFlashlight?.(false, { silent: true });
    p.hasFlashlight = false;                     // as after a page load: each night's script hands the torch over (again)
    if (p.torch) p.torch.intensity = 0;          // player.update does not run behind the menu
  }
  input.setRunToggle?.(false);
  audio.setMuffle?.(0, 0.2);
  audio.setHeartbeat?.(0, 0);
  audio.setDread?.(0);
  hud.setObjective?.(null);
  hud.setChecklist?.(null);
  hud.setClock?.(null);
  hud.setItems?.([]);
}

function showMenu() {
  const save = loadSave();
  neutral();
  setState('menu');
  input.setEnabled(false);
  input.setTouchVisible(false);
  input.releaseLock();
  hud.setVisible?.(false);
  hud.showMenu({
    canContinue: !!(save && save.night > 1),
    night: save ? save.night : 1,
    endings: save ? save.endings : [],
  });
  render.fx.fade = 0;
  audio.setAmbience('calm', 2);
  assets.fetchForMenu(save ? save.night : 1);
  try { G.legacy?.applyTitle(); } catch (err) { console.warn('[legacy]', err); }   // Room 9's door, 03:07
}

function beginNight(night, opts) {
  hud.hideMenu();
  hud.setVisible?.(true);
  input.setEnabled(true);
  input.setTouchVisible(true);
  setState('playing');
  if (!G.isTouch) input.requestLock();
  G.story.start(night, opts);
}

/** Duo (net.js): begin night n together — from the lobby, or the host's restart / next night. The guest's save is not touched. */
function duoBegin(night, { flags, guest } = {}) {
  audio.unlockAudio();
  tryFullscreen();
  stopDemo();
  if (G.state !== 'menu') { G.story.stop(); hud.hidePause?.(); audio.resume?.(); }
  // whatever the last night left on screen goes: a break taken under the old night (else pause stays dead for the
  // whole new one), the ending card / credits / kiosk / note (else they sit over the new night, pointer captured)
  duoPaused = false;
  closeNightScreens();
  G.flags = Object.assign(Object.create(null), flags || {});
  beginNight(clamp(night | 0, 1, 5), guest ? { save: false } : undefined);
}

/** Close every end-of-night / in-night HUD screen (showMenu does the same through hud.showMenu). */
function closeNightScreens() {
  try { hud.hideEnding?.(); } catch (err) { console.warn('[hud] hideEnding', err); }
  try { hud.skipCredits?.(); } catch (err) { console.warn('[hud] skipCredits', err); }
  try { if (hud.terminalOpen) hud.closeTerminal?.(); } catch (err) { console.warn('[hud] closeTerminal', err); }
  try { if (hud.clippingOpen) hud.closeClipping?.(); } catch (err) { console.warn('[hud] closeClipping', err); }
  try { if (hud.noteOpen) hud.closeNote?.(); } catch (err) { console.warn('[hud] closeNote', err); }
}

/** Duo (CONTRACT3 "Time never stops"): the pause menu is only an overlay — G.time, the night and the audio go on. */
let duoPaused = false;
function duoPause() {
  if (duoPaused) return;
  duoPaused = true;
  input.setEnabled(false);
  input.setTouchVisible(false);
  input.releaseLock();
  hud.setPauseMode?.({ duo: true, isGuest: !!G.net?.isGuest, size: G.net?.size || 2 });   // size: CONTRACT5 pause texts
  hud.showPause();
  try { G.net?.send('pause', { on: true }); } catch { /* ignore */ }
}
function duoResume(silent) {
  if (!duoPaused) return;
  duoPaused = false;
  hud.hidePause?.();
  if (!silent) {
    input.setEnabled(true);
    input.setTouchVisible(true);
    if (!G.isTouch) input.requestLock();
  }
  try { G.net?.send('pause', { on: false }); } catch { /* ignore */ }
}

function pause() {
  if (G.state !== 'playing' && G.state !== 'cutscene') return;
  if (G.net?.duo) { duoPause(); return; }
  pausedFrom = G.state;
  setState('paused');
  input.setEnabled(false);
  input.setTouchVisible(false);
  input.releaseLock();
  audio.suspend?.();
  hud.showPause();
}

function resume() {
  if (duoPaused) { duoResume(); return; }
  if (G.state !== 'paused') return;
  hud.hidePause();
  audio.resume?.();
  setState(pausedFrom);
  input.setEnabled(true);
  input.setTouchVisible(true);
  if (!G.isTouch) input.requestLock();
}

function tryFullscreen() {
  if (!G.isTouch) return;
  const el = document.documentElement;
  try {
    if (!document.fullscreenElement && el.requestFullscreen) {
      const p = el.requestFullscreen({ navigationUI: 'hide' });
      if (p && p.catch) p.catch(() => {});
    }
  } catch { /* refused: fine */ }
  try {
    const o = screen.orientation;
    if (o && o.lock) { const p = o.lock('landscape'); if (p && p.catch) p.catch(() => {}); }
  } catch { /* refused: fine */ }
}

/**
 * Duo: the ending screens' Retry / Play again / a night belong to the host (they start it for both). The guest is
 * taken to the title to wait: the host's choice starts the guest's night from there; "Clock in" alone leaves the ward.
 */
function duoNotHost(e) {
  if (!G.net?.isGuest) return false;
  hud.hidePause?.();
  audio.resume?.();
  G.story.stop();
  audio.stopAll?.(0.4);
  showMenu();
  // The waiting is shown on the title itself: the duo panel's lobby view ("Waiting for <host> to clock in", with
  // Leave the ward) opens over the menu, so nobody presses a solo Clock in not knowing it drops the partner.
  // (A toast here sat under the menu cover and was never seen.)
  try {
    const n = G.net, host = (n.hostId && n.peerById?.(n.hostId)) || n.peer;
    const o = { phase: 'lobby', me: n.me?.name, peer: host?.name || null, isHost: false, code: n.code || null, canContinue: false, continueNight: 0 };
    // co-op (CONTRACT5): everyone on the ward, me included, when net.js has a roster
    if (Array.isArray(n.peers) && n.me) {
      o.roster = [{ id: n.me.id, name: n.me.name, slot: n.me.slot, color: n.me.color, ch: n.me.ch, host: false, you: true },
        ...n.peers.map((q) => ({ id: q.id, name: q.name, slot: q.slot, color: q.color, ch: q.ch, host: !!q.host || q.id === n.hostId, you: false }))]
        .sort((a, b) => (a.slot ?? 9) - (b.slot ?? 9));
    }
    hud.duo?.set?.(o);
    hud.duo?.open?.();
  } catch (err) { console.warn('[hud] duo waiting', err); }
  return true;
}

function wireUi() {
  // duo overlay pause: the night may end / quit under it
  events.on('state', (e) => { if (duoPaused && e && (e.state === 'ending' || e.state === 'menu')) duoResume(true); });
  // (co-op: only when the last other one has gone — 4 → 3 → 2 keeps the shared pause; at 1 it becomes solo's)
  events.on('net', (e) => {
    if (!duoPaused || !e || e.type !== 'peer:left') return;
    const left = typeof e.size === 'number' ? e.size : (G.net?.duo ? 2 : 1);
    if (left >= 2) { hud.setPauseMode?.({ duo: true, isGuest: !!G.net?.isGuest, size: left }); return; }
    duoPaused = false; hud.hidePause?.(); pause();
  });
  events.on('ui', (e) => {
    if (!e) return;
    switch (e.action) {
      case 'gesture':
        audio.unlockAudio();
        break;
      case 'start':
        if (G.net?.duo || G.net?.mode === 'guest') G.net.leave('quit');      // a solo shift from the title ends any ward
        audio.unlockAudio();
        tryFullscreen();
        clearSave({ keepEndings: true });
        G.flags = Object.create(null);
        beginNight(1);
        break;
      case 'continue': {
        if (G.net?.duo || G.net?.mode === 'guest') G.net.leave('quit');
        audio.unlockAudio();
        tryFullscreen();
        const save = loadSave();
        G.flags = Object.assign(Object.create(null), save ? save.flags : {});
        beginNight(save ? save.night : 1);
        break;
      }
      case 'night':            // retry / jump to a given night (ending screens)
        if (duoNotHost(e)) break;
        if (G.net?.isHost) G.net.startNight(clamp(e.night | 0, 1, 5), { ...G.flags });
        audio.unlockAudio();
        hud.hidePause?.();
        audio.resume?.();
        stopDemo();
        beginNight(clamp(e.night | 0, 1, 5));
        break;
      case 'pause': pause(); break;
      case 'resume': resume(); break;
      case 'restart':
        if (G.net?.isGuest) break;                                          // only the host restarts (the HUD greys it)
        duoPaused = false;
        hud.hidePause();
        audio.resume?.();
        setState('playing');
        input.setEnabled(true);
        input.setTouchVisible(true);
        if (!G.isTouch) input.requestLock();
        stopDemo();
        G.story.restartNight();
        if (G.net?.isHost) G.net.startNight(G.night || 1, { ...G.flags });   // the same night again, for both
        break;
      case 'retry':            // ending screens, if the story forwards their choice as a ui event
        if (duoNotHost(e)) break;
        if (G.net?.isHost) G.net.startNight(clamp((e.night | 0) || G.night || 1, 1, 5), { ...G.flags });
        audio.unlockAudio();
        hud.hidePause?.();
        audio.resume?.();
        stopDemo();
        beginNight(clamp((e.night | 0) || G.night || 1, 1, 5));
        break;
      case 'again':
        if (duoNotHost(e)) break;
        if (G.net?.isHost) G.net.startNight(1, {});
        audio.unlockAudio();
        hud.hidePause?.();
        audio.resume?.();
        stopDemo();
        clearSave({ keepEndings: true });
        G.flags = Object.create(null);
        beginNight(1);
        break;
      case 'quit':
      case 'title':
        duoPaused = false;
        hud.hidePause?.();
        audio.resume?.();
        G.story.stop();
        audio.stopAll?.(0.6);
        showMenu();
        break;
      default: break;
    }
  });

  // First gesture anywhere unlocks audio (the HUD also forwards one).
  const unlock = () => audio.unlockAudio();
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock);

  document.addEventListener('visibilitychange', () => {
    if (BG_TICK) return;
    if (document.hidden) {
      if (G.state === 'playing' || G.state === 'cutscene') pause();
      else audio.suspend?.();
    } else if (G.state !== 'paused') {
      audio.resume?.();
    }
  });
  window.addEventListener('blur', () => { if (G.state === 'playing' && !G.debug) pause(); });

  // Lightning: audio.thunder() announces the flash and the picture answers (barely at all with "Reduce flashes" on).
  // A double flicker, the second one weaker.
  events.on('thunder', (e) => {
    if (G.state !== 'playing' && G.state !== 'cutscene') return;
    const k = clamp(e && e.intensity != null ? e.intensity : 0.8, 0, 1) * (G.settings.reduceFlashes ? 0.2 : 1);
    // the light comes in through the windows and lights the rooms behind them; the screen itself hardly whitens
    const strike = (v) => {
      if (G.state !== 'playing' && G.state !== 'cutscene') return;
      render.lightningThroughWindows(v);
      try { G.level?.props?.get('window_bay_a')?.userData?.api?.flash?.(v); } catch { /* the panes share one sky */ }
      render.fx.flash = Math.max(render.fx.flash, 0.035 * v);
    };
    strike(k);
    setTimeout(() => strike(0.55 * k), 420);             // the second flicker: well under three a second
  });
}

/* -------------------------------------------------------------- menu shot */

// Behind the title screen: standing at the west end of the hall, looking the
// whole 40 m toward the door at the far end, drifting very slightly.
function placeMenuCamera(dt) {
  menuT += dt;
  const cam = G.camera;
  if (!cam) return;
  try { if (G.who?.camera(cam, dt)) return; } catch (err) { console.warn('[who]', err); }              // the chooser's stage
  try { if (G.legacy?.titleCamera?.(cam, menuT)) return; } catch { /* fall back to the old shot */ }   // legacy.js: down the hall at Room 9's door
  const x = 10.2 + Math.sin(menuT * 0.11) * 0.5;
  const z = 13.5 + Math.sin(menuT * 0.07) * 0.25;
  cam.position.set(x, 1.5 + Math.sin(menuT * 0.5) * 0.012, z);
  cam.rotation.set(Math.sin(menuT * 0.23) * 0.012 - 0.01, -Math.PI / 2 + Math.sin(menuT * 0.09) * 0.035, 0);
}

/* -------------------------------------------------------------------- loop */

const camDir = new THREE.Vector3(), earPos = new THREE.Vector3();

// Two-page duo tests (?debug&net=local): headless Chromium only gives animation frames to the front tab, so a page
// in the background is stepped by a timer instead (simulation only, no drawing) and is not paused when hidden.
const BG_TICK = G.debug && typeof location !== 'undefined' && /[?&]net=local\b/.test(location.search);
let lastRaf = 0;
function frame(now) {
  requestAnimationFrame(frame);
  lastRaf = performance.now();
  step(now, true);
}
if (BG_TICK) setInterval(() => { if (booted && document.hidden && performance.now() - lastRaf > 120) step(performance.now(), false); }, 33);

function step(now, draw) {
  let rdt = (now - lastNow) / 1000;
  lastNow = now;
  if (!(rdt > 0)) rdt = 0;
  if (rdt > 0.1) rdt = 0.1;          // tab was asleep: do not teleport the simulation
  G.realTime += rdt;
  G.frame++;

  const live = G.state === 'playing' || G.state === 'cutscene' || G.state === 'ending';
  const dt = live ? rdt * timeScale : 0;
  G.dt = dt;
  G.time += dt;

  input.updateInput?.();
  G.net?.update(rdt);              // duo: heartbeats, the 12 Hz avatar stream, G.players (real time: the ward never stops)
  G.remote?.update(rdt);           // duo: the partner's avatar, queued shared tasks, the host's clock
  G.wheel?.update(rdt);            // the emote wheel (an overlay: the night goes on)

  if ((G.state === 'playing' || G.state === 'cutscene') && !duoPaused && input.pressed('pause')) pause();

  if (dt > 0) {
    // large time scales (debug fast-forward) are sub-stepped so scripts and physics stay stable
    const steps = Math.max(1, Math.ceil(dt / 0.05));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      G.dt = h;
      tickTimers(h);
      G.story.update(h);
      G.scares?.update(h);
      G.blood?.update(h);
      G.player.update(h);
      G.emotes?.update?.(h);
      G.view?.update(h);           // last on the camera; actors and level cull by it
      G.actors.update(h);
      G.level.update(h);
      // a press (E, F) belongs to one step only: below 20 fps there are two steps per frame, and the torch
      // would otherwise be switched on and straight off again
      if (i === 0 && steps > 1) input.endFrame();
    }
    G.dt = dt;
  } else if (G.state === 'menu') {
    placeMenuCamera(rdt);
    G.level.update(rdt);
  }

  const cam = G.camera;
  if (G.view) G.view.ear(earPos, camDir); else { earPos.copy(cam.position); cam.getWorldDirection(camDir); }
  audio.setListener(earPos, Math.atan2(-camDir.x, -camDir.z));

  assets.tick(rdt);
  hud.update?.(rdt);
  if (G.debug && hud.debug) {
    const s = render.stats();
    hud.debug(`${s.fps | 0} fps  ${s.drawCalls} calls  ${(s.triangles / 1000) | 0}k tris  ${s.tier} x${(s.scale || 1).toFixed(2)}  ` +
      `${G.player.room || '-'}  ${G.player.pos.x.toFixed(1)},${G.player.pos.z.toFixed(1)}  ${G.state}`);
  }
  if (draw) render.render(G.state === 'paused' ? 0 : rdt);
  input.endFrame();
}

/* ------------------------------------------------------------------- debug */

const pad2 = (n) => String(n | 0).padStart(2, '0');
const r2 = (v) => +(+v || 0).toFixed(2);

// Events that fire many times a second and say nothing about the story.
const QUIET_EVENTS = new Set(['step', 'heartbeat', 'light:tick', 'settings', 'quality', 'pointerlock']);

function logEvent(name, data) {
  if (QUIET_EVENTS.has(name)) return;
  if (name === 'ui' && data && data.action === 'gesture') return;
  const rec = { t: r2(G.time), e: name };
  if (data && typeof data === 'object') {
    for (const k in data) {
      const v = data[k];
      if (v == null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') rec[k] = typeof v === 'number' ? r2(v) : v;
      else if (v && v.isVector3) rec[k] = [r2(v.x), r2(v.z)];
      else if (v && typeof v.id === 'string') rec[k] = v.id;
    }
  } else if (data !== undefined) rec.data = data;
  storyLog.push(rec);
  if (storyLog.length > 200) storyLog.splice(0, storyLog.length - 200);
}

/**
 * Debug mirrors: remember what the HUD was last told (subtitle, thought, objective, items, clock) and keep
 * a rolling log of game events. Nothing in the game reads these; they only feed window.__dgit.
 */
function installMirrors() {
  const wrap = (name, before, after) => {
    const raw = hud[name];
    if (typeof raw !== 'function') return;
    hud[name] = function (...args) {
      let token;
      try { token = before(...args); } catch { /* a mirror must never break the HUD */ }
      const out = raw.apply(this, args);
      if (after) { try { after(out, token); } catch { /* ignore */ } }
      return out;
    };
  };
  const line = (key) => [
    (a, b) => {
      const who = key === 'subtitle' ? a : null, text = key === 'subtitle' ? b : a;
      return (mirror[key] = text == null || text === '' ? null : { who: who == null ? null : String(who), text: String(text), t: r2(G.time) });
    },
    (out, rec) => { if (rec && out && out.then) out.then(() => { if (mirror[key] === rec) mirror[key] = null; }, () => {}); },
  ];
  wrap('subtitle', ...line('subtitle'));
  wrap('thought', ...line('thought'));
  wrap('setObjective', (text) => { mirror.objective = text == null || text === '' ? null : String(text); });
  wrap('setClock', (text) => { mirror.clock = text == null ? null : String(text); });
  wrap('setItems', (items) => {
    mirror.items = Array.isArray(items) ? items.map((i) => (i && (i.id || i.icon || i.label)) + (i && i.count > 1 ? ' x' + i.count : '')) : [];
  });

  const rawEmit = events.emit;
  events.emit = (name, data) => { try { logEvent(name, data); } catch { /* ignore */ } return rawEmit(name, data); };
}

/* ---- the demo: Dani and Gideon on the real ward (window.__dgit.demo()) ---- */

function stopDemo() {
  if (!demo) return false;
  const d = demo;
  demo = null;
  d.alive = false;
  d.scope.cancel();
  try { d.stopFollow?.(); } catch { /* gone */ }
  for (const id of d.actorIds) {
    const a = G.actors.get?.(id);
    if (!a) continue;
    try { a.hum?.(false); a.stopChase?.(); a.stop?.(); a.detachProp?.(); } catch { /* gone */ }
    G.actors.remove(id);
  }
  if (d.trolley) { try { G.level.removeProp(d.trolley); } catch { /* gone */ } }
  return true;
}

/** A free standing spot near the player and out of their way: behind them, else to one side, else the nearest free cell. */
function spotNearPlayer(dist) {
  const p = G.player, w = G.world;
  const bx = Math.sin(p.yaw), bz = Math.cos(p.yaw);            // unit vector pointing behind the player
  for (const [k, side] of [[dist, 0], [dist * 0.6, 0], [0.3, dist * 0.8], [0.3, -dist * 0.8], [0, 1.2], [0, -1.2]]) {
    const x = p.pos.x + bx * k + bz * side, z = p.pos.z + bz * k - bx * side;
    if (G.level.roomAt(x, z) && w.circleFree(x, z, 0.42) && w.segmentClear(p.pos.x, p.pos.z, x, z)) return { x, z };
  }
  return G.nav.nearestFree?.(p.pos.x + bx * 0.8, p.pos.z + bz * 0.8) || { x: p.pos.x, z: p.pos.z };
}

/**
 * Proof that actors + level + player work together, on whatever ward is loaded:
 *   - Gideon pushes a linen trolley up and down the hall, humming, keys on every step, calling at Side Room 8
 *     (he opens and closes its real door himself);
 *   - Dani follows the player about 3.5 m behind, stops when they stop, opens doors after them;
 *   - the player is handed the torch.
 * opts: { night = 1, chase = false (Gideon drops the trolley and hunts the player instead), patients = false,
 *         tp = anchor | [x, z] (where to put the player first) }.
 * Uses the cast ids 'dani' and 'gideon', so it REPLACES the story's own two if a real night is running: meant
 * for the empty ward (placeholder story) or for eyeballing. __dgit.demo(false) / demoStop() removes it again.
 */
function startDemo(opts = {}) {
  if (opts === false) return stopDemo();
  if (G.state === 'menu') { audio.unlockAudio(); beginNight(opts.night || 1); }
  stopDemo();
  const level = G.level, p = G.player;
  const scope = createScope();
  const d = demo = { alive: true, scope, actorIds: [], trolley: null, stopFollow: null, doors: [], laps: 0 };

  if (opts.tp) { if (typeof opts.tp === 'string') p.teleport(opts.tp); else p.teleport({ x: opts.tp[0], z: opts.tp[1] }, opts.tp[2]); }
  p.hasFlashlight = true;
  hud.setItems?.([{ id: 'badge' }, { id: 'torch' }]);
  hud.setClock?.('20:47');
  scope.on('door', (e) => { if (e && e.by !== 'player' && e.by !== 'script') d.doors.push(r2(G.time) + ' ' + e.by + ' ' + e.action + ' ' + e.id); });

  // --- Gideon and the trolley
  const gideon = spawnCast('gideon', null, { x: 13.3, z: 13.45 });
  d.actorIds.push('gideon');
  gideon.yaw = -Math.PI / 2;
  try {
    d.trolley = level.spawnProp('linen_trolley', { id: 'demo_trolley', room: 'corr_main', x: 14.25, z: 13.45, rot: -Math.PI / 2 });
  } catch (err) { console.warn('[demo] no trolley:', err); }

  if (opts.chase) {
    gideon.startChase(typeof opts.chase === 'object' ? opts.chase : {});
  } else {
    if (d.trolley) gideon.attachProp(d.trolley, { offset: { x: 0, z: -0.95 }, sound: 'wheel_loaded' });
    gideon.hum(true);
    (async () => {
      const anim = d.trolley ? 'push' : 'walk';
      const leg = async (to, o) => { if (!d.alive) return false; const ok = await gideon.goTo(to, o); if (d.alive) await scope.sleep(ok ? 0.4 : 1.5); return ok; };
      while (d.alive) {
        await leg('h_8', { anim });
        await leg('room8', { anim, closeDoors: true });
        if (d.alive) { gideon.hum(false); await scope.sleep(3); gideon.hum(true); }
        await leg('h_c', { anim, closeDoors: true });          // far enough past the door to pull it shut behind him
        await leg('h0', { anim });
        if (d.alive) await scope.sleep(2);
        d.laps++;
      }
    })().catch((err) => console.error('[demo]', err));
  }

  // --- Dani, at the player's shoulder
  const dani = spawnCast('dani', null, spotNearPlayer(2.4));
  d.actorIds.push('dani');
  dani.face?.('player', 0.01);
  d.stopFollow = dani.follow('player', { distance: 3.5, speed: 1.6, maxSpeed: 2.7, waitBeyond: 0 });

  if (opts.patients) {
    for (const id of ['pym', 'edie', 'okoro', 'aggie', 'unknown']) { if (spawnCast(id)) d.actorIds.push(id); }
  }
  return {
    gideon: [r2(gideon.pos.x), r2(gideon.pos.z)], dani: [r2(dani.pos.x), r2(dani.pos.z)], trolley: !!d.trolley,
    note: 'Gideon walks h0 <-> Side Room 8 with the trolley; Dani follows you. __dgit.demo(false) stops it.',
  };
}

function installDebug() {
  installMirrors();
  const api = {
    G,
    render, audio, input,
    /** Playing together (net.js): G.net — .debug() for its state. */
    get net() { return G.net; },
    /** Teleport: tp('anchor', yaw?) or tp(x, z, yaw?) or tp([x, z], yaw?). */
    tp(a, b, c) {
      if (typeof a === 'string') G.player.teleport(a, b);
      else if (Array.isArray(a)) G.player.teleport({ x: a[0], z: a[1] }, b);
      else if (a && typeof a === 'object') G.player.teleport(a, b);
      else G.player.teleport(new THREE.Vector3(a, 0, b), c);
      render.lights.snap?.();
      return api.state();
    },
    /** Start (or restart at) a night, from the menu or mid-game. */
    start(night = 1) {
      night = clamp(night | 0 || 1, 1, 5);
      if (G.state === 'menu') { audio.unlockAudio(); beginNight(night); } else {
        stopDemo();
        G.story.stop(); hud.hidePause?.(); audio.resume?.(); setState('playing');
        input.setEnabled(true); input.setTouchVisible(true);
        G.story.start(night);
      }
      return true;
    },
    /** Restart the night fast-forwarded to a ctx.mark('label') beat (story.js). */
    skipTo(label) { return G.story.skipTo ? G.story.skipTo(label) : false; },
    /** Fire an interactable by id regardless of distance. */
    use(id) {
      const h = getInteractable(id);
      if (!h) return false;
      return trigger(h);
    },
    /** Complete a hold interactable by id (same as use: the hold is skipped). */
    hold(id) { return api.use(id); },
    /** Enabled interactables with their prompt text. */
    prompts() {
      return listInteractables().filter(isEnabled).map((h) => ({ id: h.id, prompt: promptOf(h), hold: h.hold }));
    },
    /** Time scale (0.1 .. 40); the simulation is sub-stepped. */
    fast(mult = 1) { timeScale = clamp(+mult || 1, 0.1, 40); return timeScale; },
    /** The last 200 game events, oldest first: { t, e: eventName, …payload }. */
    log: storyLog,
    menu() { G.story.stop(); audio.stopAll?.(0.3); showMenu(); return true; },
    pause, resume,
    /** Dani + Gideon on the ward (see startDemo). demo(false) removes them. */
    demo: startDemo,
    demoStop: stopDemo,
    get demoInfo() { return demo ? { laps: demo.laps, doors: demo.doors.slice(), actors: demo.actorIds.slice() } : null; },
    /** Draw calls / triangles of the last frame and the rooms being drawn. */
    perf() {
      const s = render.stats();
      return { drawCalls: s.drawCalls, triangles: s.triangles, tier: s.tier, scale: s.scale, fps: Math.round(s.fps), rooms: G.level.visibleRooms ? G.level.visibleRooms() : [] };
    },
    state() {
      const p = G.player, st = G.story;
      const extra = st.debugState ? st.debugState() : {};
      const c = st.clock;
      const say = (m) => (m ? (m.who ? m.who + ': ' : '') + m.text : null);
      return {
        ...extra,                                   // whatever the night director wants to add
        state: G.state,
        night: G.night,
        clock: extra.clock || mirror.clock || (c && c.h != null ? pad2(c.h) + ':' + pad2(c.m) : null),
        objective: extra.objective ?? mirror.objective,
        room: p.room,
        pos: [r2(p.pos.x), r2(p.pos.z)],
        yaw: r2(p.yaw),
        pitch: r2(p.pitch),
        dread: r2(st.dread),
        flags: { ...G.flags },
        items: mirror.items.slice(),
        prompts: listInteractables().filter(isEnabled).map((h) => h.id),
        actors: G.actors.all ? G.actors.all().map((a) => ({
          id: a.id, pos: [r2(a.pos.x), r2(a.pos.z)], anim: a.character && a.character.anim, room: a.room || null, visible: a.visible !== false,
        })) : [],
        subtitle: say(mirror.subtitle),
        thought: say(mirror.thought),
        time: r2(G.time),
        torch: { has: !!p.hasFlashlight, on: !!p.flashlight },
        hidden: !!p.hidden,
        seated: !!p.seated,
        stats: render.stats(),
      };
    },
  };
  window.__dgit = api;
}

/* --------------------------------------------------------------------- go */

boot().catch((err) => {
  if (!booted) bootError(err);
  else console.error(err);
});
