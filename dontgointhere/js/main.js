// main.js — boot, main loop, pause/menu flow and the debug API.

import {
  THREE, G, events, setState, loadSettings, loadSave, clearSave, tickTimers, clamp,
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
import { listInteractables, getInteractable, trigger, isEnabled, promptOf } from './interact.js';

const $ = (id) => document.getElementById(id);

let hud = null;
let timeScale = 1;
let lastNow = 0;
let pausedFrom = 'playing';
let menuT = 0;
let booted = false;

/* -------------------------------------------------------------------- boot */

function progress(p, text) {
  const bar = $('bootBar');
  if (bar) bar.style.width = Math.round(p * 100) + '%';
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

async function boot() {
  loadSettings();
  progress(0.08, 'Clocking in');
  await nextFrame();

  const canvas = $('view');
  render.initRenderer(canvas);
  textures.initTextures(render.getQuality());
  if (characters.setMaterialProvider) {
    try { characters.setMaterialProvider(textures.mat, { color: textures.matColor }); } catch (e) { console.warn(e); }
  }
  audio.initAudio();
  input.initInput(canvas, $('touch'));
  hud = initHud($('hud')) || G.hud;
  G.hud = hud;
  hud.connect?.({ render, input, audio });
  input.setTouchVisible(false);
  progress(0.3, 'Finding the ward');
  await nextFrame();

  buildLevel();
  progress(0.62, 'Changing into uniform');
  await nextFrame();

  initPlayer();
  initActors();
  initStory();
  progress(0.8, 'Reading the board');
  await nextFrame();

  placeMenuCamera(0);
  if (render.warmup) {
    try { await render.warmup(); } catch (e) { console.warn('[warmup]', e); }
  }
  progress(1, 'Clocking in');

  wireUi();
  installDebug();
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

function showMenu() {
  const save = loadSave();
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
}

function beginNight(night) {
  hud.hideMenu();
  hud.setVisible?.(true);
  input.setEnabled(true);
  input.setTouchVisible(true);
  setState('playing');
  if (!G.isTouch) input.requestLock();
  G.story.start(night);
}

function pause() {
  if (G.state !== 'playing' && G.state !== 'cutscene') return;
  pausedFrom = G.state;
  setState('paused');
  input.setEnabled(false);
  input.setTouchVisible(false);
  input.releaseLock();
  audio.suspend?.();
  hud.showPause();
}

function resume() {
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

function wireUi() {
  events.on('ui', (e) => {
    if (!e) return;
    switch (e.action) {
      case 'gesture':
        audio.unlockAudio();
        break;
      case 'start':
        audio.unlockAudio();
        tryFullscreen();
        clearSave({ keepEndings: true });
        G.flags = Object.create(null);
        beginNight(1);
        break;
      case 'continue': {
        audio.unlockAudio();
        tryFullscreen();
        const save = loadSave();
        G.flags = Object.assign(Object.create(null), save ? save.flags : {});
        beginNight(save ? save.night : 1);
        break;
      }
      case 'night':            // retry / jump to a given night (ending screens)
        audio.unlockAudio();
        hud.hidePause?.();
        audio.resume?.();
        beginNight(clamp(e.night | 0, 1, 5));
        break;
      case 'pause': pause(); break;
      case 'resume': resume(); break;
      case 'restart':
        hud.hidePause();
        audio.resume?.();
        setState('playing');
        input.setEnabled(true);
        input.setTouchVisible(true);
        if (!G.isTouch) input.requestLock();
        G.story.restartNight();
        break;
      case 'quit':
      case 'title':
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
    if (document.hidden) {
      if (G.state === 'playing' || G.state === 'cutscene') pause();
      else audio.suspend?.();
    } else if (G.state !== 'paused') {
      audio.resume?.();
    }
  });
  window.addEventListener('blur', () => { if (G.state === 'playing' && !G.debug) pause(); });
}

/* -------------------------------------------------------------- menu shot */

// Behind the title screen: standing at the west end of the hall, looking the
// whole 40 m toward the door at the far end, drifting very slightly.
function placeMenuCamera(dt) {
  menuT += dt;
  const cam = G.camera;
  if (!cam) return;
  const x = 10.2 + Math.sin(menuT * 0.11) * 0.5;
  const z = 13.5 + Math.sin(menuT * 0.07) * 0.25;
  cam.position.set(x, 1.5 + Math.sin(menuT * 0.5) * 0.012, z);
  cam.rotation.set(Math.sin(menuT * 0.23) * 0.012 - 0.01, -Math.PI / 2 + Math.sin(menuT * 0.09) * 0.035, 0);
}

/* -------------------------------------------------------------------- loop */

const camDir = new THREE.Vector3();

function frame(now) {
  requestAnimationFrame(frame);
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

  if (G.state === 'playing' && input.pressed('pause')) pause();

  if (dt > 0) {
    // large time scales (debug fast-forward) are sub-stepped so scripts and physics stay stable
    const steps = Math.max(1, Math.ceil(dt / 0.05));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      G.dt = h;
      tickTimers(h);
      G.story.update(h);
      G.player.update(h);
      G.actors.update(h);
      G.level.update(h);
    }
    G.dt = dt;
  } else if (G.state === 'menu') {
    placeMenuCamera(rdt);
    G.level.update(rdt);
  }

  const cam = G.camera;
  cam.getWorldDirection(camDir);
  audio.setListener(cam.position, Math.atan2(-camDir.x, -camDir.z));

  hud.update?.(rdt);
  if (G.debug && hud.debug) {
    const s = render.stats();
    hud.debug(`${s.fps | 0} fps  ${s.drawCalls} calls  ${(s.triangles / 1000) | 0}k tris  ${s.tier} x${(s.scale || 1).toFixed(2)}  ` +
      `${G.player.room || '-'}  ${G.player.pos.x.toFixed(1)},${G.player.pos.z.toFixed(1)}  ${G.state}`);
  }
  render.render(G.state === 'paused' ? 0 : rdt);
  input.endFrame();
}

/* ------------------------------------------------------------------- debug */

function installDebug() {
  const api = {
    G,
    render, audio, input,
    /** Teleport: anchor name or (x, z). */
    tp(a, b, c) {
      if (typeof a === 'string') G.player.teleport(a, b);
      else G.player.teleport(new THREE.Vector3(a, 0, b), c);
      return api.state();
    },
    start(night = 1) {
      if (G.state === 'menu') { audio.unlockAudio(); beginNight(night); } else {
        G.story.stop(); hud.hidePause?.(); setState('playing'); input.setEnabled(true); G.story.start(night);
      }
      return true;
    },
    skipTo(label) { return G.story.skipTo ? G.story.skipTo(label) : false; },
    /** Fire an interactable by id regardless of distance. */
    use(id) {
      const h = getInteractable(id);
      if (!h) return false;
      return trigger(h);
    },
    hold(id) { return api.use(id); },
    prompts() {
      return listInteractables().filter(isEnabled).map((h) => ({ id: h.id, prompt: promptOf(h), hold: h.hold }));
    },
    fast(mult = 1) { timeScale = clamp(+mult || 1, 0.1, 40); return timeScale; },
    menu() { G.story.stop(); showMenu(); },
    pause, resume,
    state() {
      const p = G.player;
      const st = G.story.debugState ? G.story.debugState() : {};
      return {
        state: G.state,
        night: G.night,
        time: +G.time.toFixed(2),
        room: p.room,
        pos: [+p.pos.x.toFixed(2), +p.pos.z.toFixed(2)],
        yaw: +p.yaw.toFixed(2),
        flags: { ...G.flags },
        actors: G.actors.all ? G.actors.all().map((a) => ({
          id: a.id, pos: [+a.pos.x.toFixed(2), +a.pos.z.toFixed(2)], anim: a.character && a.character.anim, visible: a.visible !== false,
        })) : [],
        stats: render.stats(),
        ...st,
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
