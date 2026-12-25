// core.js — the shared spine of "Dont Go In There".
// Every other module imports THREE, G, events and the helpers from here.
// Nothing in this file touches the DOM beyond reading the URL and storage.

import * as THREE from '../vendor/three.module.min.js';
export { THREE };

/* ------------------------------------------------------------------ events */

const listeners = new Map();

export const events = {
  /** Subscribe. Returns an unsubscribe function. */
  on(name, fn) {
    let set = listeners.get(name);
    if (!set) listeners.set(name, (set = new Set()));
    set.add(fn);
    return () => set.delete(fn);
  },
  once(name, fn) {
    const off = events.on(name, (data) => { off(); fn(data); });
    return off;
  },
  off(name, fn) {
    const set = listeners.get(name);
    if (set) set.delete(fn);
  },
  emit(name, data) {
    const set = listeners.get(name);
    if (!set) return;
    for (const fn of [...set]) {
      try { fn(data); } catch (err) { console.error('[events]', name, err); }
    }
  },
};

/* ------------------------------------------------------------------- state */

const DEFAULT_SETTINGS = {
  quality: 'auto',     // 'auto' | 'low' | 'medium' | 'high'
  sensitivity: 1,      // look sensitivity multiplier, 0.3 .. 2.5
  volume: 0.8,         // master volume 0 .. 1
  brightness: 1,       // gamma-ish multiplier 0.7 .. 1.6
  invertY: false,
  headBob: true,
  leftHanded: false,   // swaps touch joystick / buttons
  subtitleSize: 1,     // 0.85 .. 1.5
  reduceFlashes: false, // softens lightning, flicker and the blackout
  vibration: true,
  waypoints: true,     // objective diamonds on / off
  jumpscares: 'normal', // 'off' | 'normal' | 'more' — the random Scare Director
  character: 'casey',  // 'casey' | 'tendha' | 'lala' | 'angelina' — whose body you wear (whoscreen.js); never in the save game
  characterAsked: false, // the chooser has been shown once after "Clock in"
  thirdPerson: false,  // see yourself (view.js)
  toldView: false, toldEmote: false, // the two small cards of wheel.js have been shown (or were not needed)
  toldAny: false,      // … and the one that says: any time, all of them
  emotePlaces: {},     // { casey: [10 emote ids], … } what lies on 1 to 0, where the player changed it (emotedata.js placesOf repairs it)
  emoteLast: {},       // { casey: id, … } what a tap on G does again
};

export const G = {
  THREE,
  events,
  version: '1.0.0',

  /** 'boot' | 'menu' | 'playing' | 'paused' | 'cutscene' | 'ending' */
  state: 'boot',

  time: 0,        // seconds of game time (does not advance while paused or in menus)
  realTime: 0,    // seconds since boot, always advances
  dt: 0,          // game dt of the current frame (0 while paused)
  frame: 0,

  night: 1,
  flags: Object.create(null),   // story flags, saved with the checkpoint

  isTouch: (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) ||
           (typeof window !== 'undefined' && 'ontouchstart' in window),
  debug: typeof location !== 'undefined' && /[?&#]debug\b/.test(location.href),

  settings: { ...DEFAULT_SETTINGS },

  // Filled in by the modules that own them (see each module):
  renderer: null,   // THREE.WebGLRenderer          (render.js)
  scene: null,      // THREE.Scene                  (render.js)
  camera: null,     // THREE.PerspectiveCamera      (render.js)
  world: null,      // collision world              (collide.js, created by level.js)
  nav: null,        // navigation grid              (nav.js, created by level.js)
  level: null,      // the built hospital           (level.js)
  player: null,     // first-person player          (player.js)
  actors: null,     // NPC registry                 (actors.js)
  story: null,      // night director               (story.js)
  net: null,        // playing together; inert solo (net.js)
  players: [],      // [localView, remoteView?]     (net.js, refreshed every frame)
};

export function setState(next) {
  const prev = G.state;
  if (prev === next) return;
  G.state = next;
  events.emit('state', { state: next, prev });
}

/* ----------------------------------------------------------------- storage */

const SETTINGS_KEY = 'dgit.settings.v1';
const SAVE_KEY = 'dgit.save.v1';

function readJSON(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}
function writeJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}

export function loadSettings() {
  const saved = readJSON(SETTINGS_KEY);
  if (saved && typeof saved === 'object') {
    for (const k of Object.keys(DEFAULT_SETTINGS)) {
      if (typeof saved[k] === typeof DEFAULT_SETTINGS[k]) G.settings[k] = saved[k];
      if (typeof DEFAULT_SETTINGS[k] === 'object') G.settings[k] = saved[k] && typeof saved[k] === 'object' && !Array.isArray(saved[k]) ? { ...saved[k] } : {};
    }
  }
  return G.settings;
}
export function saveSettings() {
  writeJSON(SETTINGS_KEY, G.settings);
  events.emit('settings', G.settings);
}

/** Checkpoint: { night, flags, endings: string[] } or null. */
export function loadSave() {
  const s = readJSON(SAVE_KEY);
  if (!s || typeof s !== 'object' || !(s.night >= 1)) return null;
  return { night: s.night | 0, flags: s.flags || {}, endings: Array.isArray(s.endings) ? s.endings : [] };
}
export function writeSave(patch = {}) {
  const prev = loadSave() || { night: 1, flags: {}, endings: [] };
  const next = { ...prev, night: G.night, flags: { ...G.flags }, ...patch };
  writeJSON(SAVE_KEY, next);
  return next;
}
export function clearSave({ keepEndings = true } = {}) {
  const prev = loadSave();
  try { localStorage.removeItem(SAVE_KEY); } catch { /* ignore */ }
  if (keepEndings && prev && prev.endings.length) writeJSON(SAVE_KEY, { night: 1, flags: {}, endings: prev.endings });
}
export function recordEnding(id) {
  const prev = loadSave() || { night: G.night, flags: {}, endings: [] };
  if (!prev.endings.includes(id)) prev.endings.push(id);
  writeJSON(SAVE_KEY, prev);
}

/* ------------------------------------------------------------------- maths */

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Frame-rate independent exponential approach of a toward b. lambda ~ speed (1/s). */
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
/** Shortest signed angle from a to b, radians, in (-PI, PI]. */
export function angleDelta(a, b) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d <= -Math.PI) d += Math.PI * 2;
  return d;
}
export const dampAngle = (a, b, lambda, dt) => a + angleDelta(a, b) * (1 - Math.exp(-lambda * dt));
export const dist2D = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** Small deterministic PRNG (mulberry32). rng() -> [0,1). */
export function makeRng(seed = 1) {
  let s = seed >>> 0;
  const rng = () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  rng.range = (a, b) => a + (b - a) * rng();
  rng.int = (a, b) => Math.floor(rng.range(a, b + 1));
  rng.pick = (arr) => arr[Math.floor(rng() * arr.length)];
  rng.chance = (p) => rng() < p;
  return rng;
}

/* ------------------------------------------------- game-time timers/scopes */

// Everything scripted (story beats, scares, NPC routines) waits on GAME time,
// so pausing the game pauses the script. A scope groups waits so a whole night
// can be cancelled at once: after scope.cancel() its promises never settle and
// its callbacks never fire.

const waiters = new Set();

/**
 * createScope() -> scope
 *   scope.sleep(seconds)            Promise, resolves after `seconds` of game time
 *   scope.until(fn, timeout?)       Promise<value>, resolves with fn()'s first truthy value
 *                                   (or false when `timeout` game-seconds pass first)
 *   scope.every(seconds, fn)        calls fn repeatedly; returns a stop function
 *   scope.after(seconds, fn)        calls fn once; returns a cancel function
 *   scope.event(name, filter?)      Promise<data>, resolves on the next matching event
 *   scope.on(name, fn)              events.on that is removed when the scope is cancelled
 *   scope.child()                   a sub-scope cancelled together with this one
 *   scope.cancel()                  cancels everything above
 *   scope.cancelled                 boolean
 */
export function createScope(parent = null) {
  const own = new Set();
  const offs = new Set();
  const children = new Set();
  const scope = {
    cancelled: false,
    sleep(seconds) {
      return new Promise((resolve) => {
        if (scope.cancelled) return;
        add({ t: Math.max(0, seconds), done: resolve });
      });
    },
    until(fn, timeout = Infinity) {
      return new Promise((resolve) => {
        if (scope.cancelled) return;
        add({ t: timeout, test: fn, done: resolve });
      });
    },
    after(seconds, fn) {
      if (scope.cancelled) return () => {};
      const w = add({ t: Math.max(0, seconds), done: () => fn() });
      return () => remove(w);
    },
    every(seconds, fn) {
      if (scope.cancelled) return () => {};
      // `repeat` (not `period`) marks a repeating timer, so every(0, fn) runs fn once per tick
      // instead of once and never again.
      const period = Math.max(0, Number(seconds) || 0);
      const w = add({ t: period, period, repeat: true, done: () => fn() });
      return () => remove(w);
    },
    event(name, filter) {
      return new Promise((resolve) => {
        if (scope.cancelled) return;
        const off = events.on(name, (data) => {
          if (filter && !filter(data)) return;
          off(); offs.delete(off); resolve(data);
        });
        offs.add(off);
      });
    },
    on(name, fn) {
      if (scope.cancelled) return () => {};
      const off = events.on(name, fn);
      offs.add(off);
      return () => { off(); offs.delete(off); };
    },
    child() {
      const c = createScope(scope);
      children.add(c);
      return c;
    },
    cancel() {
      if (scope.cancelled) return;
      scope.cancelled = true;
      for (const w of own) waiters.delete(w);
      own.clear();
      for (const off of offs) off();
      offs.clear();
      for (const c of children) c.cancel();
      children.clear();
    },
  };
  function add(w) { w.scope = scope; w.own = own; own.add(w); waiters.add(w); return w; }
  function remove(w) { own.delete(w); waiters.delete(w); }
  if (parent && parent.cancelled) scope.cancelled = true;
  return scope;
}

/** Called once per frame by main.js with the game dt (0 while paused). */
export function tickTimers(dt) {
  if (dt <= 0) return;
  for (const w of [...waiters]) {
    if (!waiters.has(w)) continue;           // cancelled during this tick
    if (w.test) {
      let v = false;
      try { v = w.test(); } catch (err) { console.error('[until]', err); }
      if (v) { finish(w, v); continue; }
      w.t -= dt;
      if (w.t <= 0) finish(w, false);
      continue;
    }
    w.t -= dt;
    if (w.t <= 0) {
      if (w.repeat) {
        // a period-0 (per-tick) timer restarts at 0; a long frame never queues a burst of calls
        w.t = w.period > 0 ? Math.max(w.t + w.period, 0) : 0;
        try { w.done(); } catch (err) { console.error('[every]', err); }
      } else {
        finish(w);
      }
    }
  }
}
function finish(w, value) {
  waiters.delete(w);
  w.own.delete(w);
  try { w.done(value); } catch (err) { console.error('[timer]', err); }
}

/** A scope that lives for the whole session (UI fades and the like). */
export const rootScope = createScope();
