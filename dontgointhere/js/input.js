// input.js — keyboard, mouse (pointer lock + drag-look fallback), touch controls and gamepad.
// Everything the game reads goes through `input`, consumeLook(), pressed() and held().
// DOM events arrive between frames, so an edge set by an event is visible for the whole
// next frame and cleared by endFrame(). Polled devices (gamepad) are sampled in endFrame()
// for the same reason. Nothing here runs until initInput() is called.
//
// EXPORTS (contract): initInput, input, consumeLook, pressed, held, released, heldFor, endFrame, requestLock, releaseLock,
//   setEnabled, setInteractLabel, setTouchVisible, vibrate, setRunToggle.
// Extras: setBlocked(key, on) / isBlocked()   modal overlays (HUD notes, terminal) hold input off without touching
//                                             what the game asked for with setEnabled
//         setInteractHold(v | null)           fills the ring on the touch interact button (hold interactions)
//         setTouchLayout('full' | 'look')     'look': no stick, no buttons, the whole screen drags the view (Bed 9)
//         setTouchButton, updateInput, disposeInput, TUNING
// The emotes: digits 1-0 go to G.wheel.digit() at any time in play; while the wheel is open (input.grab) the mouse, the right
// stick, Esc, Tab, the mouse wheel, E / click / A and X go to it.
// Events: 'inputmode' { mode }, 'pointerlock' { locked, denied, byUser } (byUser: the player pressed Esc / the
//         browser took the lock away — not a releaseLock() call).

import { G, events } from './core.js';

/* ----------------------------------------------------------------- tuning */

/** Feel constants. Look deltas are "mouse pixels"; player.js scales them by sensitivity. */
export const TUNING = {
  touchLook: 1.55,      // look pixels per CSS pixel dragged on a touch screen
  dragLook: 1.0,        // same, for the hold-and-drag mouse fallback
  keyTurn: 820,         // look pixels per second while an arrow key is held
  padLook: 1150,        // look pixels per second at full right-stick deflection
  padLookY: 0.68,       // vertical look is slower than horizontal on a stick
  stickZone: 0.45,      // fraction of the screen width that spawns the joystick
  stickDead: 0.14,      // joystick dead zone (fraction of the radius)
  stickRunOn: 0.92,     // pushed past this → run …
  stickRunOff: 0.8,     // … until it comes back under this
  padDead: 0.16,
  clickSlop: 6,         // px a fallback click may wander and still count as a click
  clickTime: 0.6,       // seconds
  haptics: true,        // tiny vibration tick on touch buttons
};

const ACTIONS = ['interact', 'flashlight', 'pause', 'crouch', 'run', 'view', 'emote'];
const SRC_KEY = 1, SRC_MOUSE = 2, SRC_TOUCH = 4, SRC_PAD = 8;

const KEY_ACTION = {
  KeyE: 'interact',
  KeyF: 'flashlight',
  KeyC: 'crouch',
  KeyP: 'pause',
  KeyV: 'view',
  KeyG: 'emote',
  Escape: 'pause',
  ShiftLeft: 'run',
  ShiftRight: 'run',
};
const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
const GAME_KEYS = new Set([...MOVE_KEYS, ...Object.keys(KEY_ACTION)]);
// For the rare keyboard that reports no `code`.
const KEY_FALLBACK = {
  w: 'KeyW', a: 'KeyA', s: 'KeyS', d: 'KeyD', e: 'KeyE', f: 'KeyF', c: 'KeyC', p: 'KeyP', v: 'KeyV', g: 'KeyG',
  shift: 'ShiftLeft', escape: 'Escape', esc: 'Escape',
  arrowup: 'ArrowUp', arrowdown: 'ArrowDown', arrowleft: 'ArrowLeft', arrowright: 'ArrowRight',
  up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight',
};

/* ------------------------------------------------------------------ state */

let enabledFlag = true;       // effective: wanted and not blocked
let wantEnabled = true;       // what the game asked for with setEnabled()
const blocks = new Set();     // reasons input is held off regardless (open HUD overlays)
let enabledAt = -1e9;          // performance.now() of the last disabled → enabled switch
let canvasEl = null;
let rootEl = null;
let inited = false;
const disposers = [];

const keys = new Set();        // KeyboardEvent.code currently down
const edge = { interact: false, flashlight: false, pause: false, crouch: false, run: false, view: false, emote: false };
const upEdge = { interact: false, flashlight: false, pause: false, crouch: false, run: false, view: false, emote: false };
const mask = { interact: 0, flashlight: 0, pause: 0, crouch: 0, run: 0, view: 0, emote: 0 };   // which sources hold it
const downAt = { interact: 0, flashlight: 0, pause: 0, crouch: 0, run: 0, view: 0, emote: 0 }, heldMs = { ...downAt };
const warned = new Set();

let lookX = 0, lookY = 0;
const lookOut = { dx: 0, dy: 0 };
let lastLookT = 0;
let turnVel = 0;               // eased −1..1 for arrow-key turning
let lastPauseAt = -1e9;
let lastTouchAt = -1e9;        // to ignore the mouse events browsers synthesise after a tap
let frameNo = 0;
let lastTurnAt = -1e9;         // the mouse wheel turns the emote wheel over once a push, not once a notch

// pointer lock
let lockPending = null;
let lockDenied = false;
let expectUnlock = false;
let lastUnlockAt = -1e9;

// mouse drag-look fallback
const drag = { active: false, x: 0, y: 0, moved: 0, t0: 0, click: false, button: 0 };

// touch
let touchBuilt = false;
let touchWanted = null;        // null = automatic (visible while playing), true / false = explicit
let touchShown = false;
let touchPassive = false;      // cutscenes: only the pause button stays
let labelText = null;
let runToggleMode = false;     // false: RUN is held; true (the chase): RUN is a tap-to-toggle latch
let runLatch = false;
let holdValue = 0;             // 0..1 ring on the interact button
let holdIdle = false;          // the ring shows kept progress on a hold that is not being held right now
let lastHasTorch = null;       // G.player.hasFlashlight / flashlight as last drawn on the TORCH button
let lastTorchOn = null;
let touchLayout = 'full';      // 'full' | 'look'
const touches = new Map();     // identifier → record
const stick = { id: null, x: 0, y: 0, run: false, bx: 0, by: 0, R: 56 };
let lookTouchId = null;
const els = { stick: null, knob: null, rest: null, prompt: null, promptText: null, btn: {} };
const btnForced = { flashlight: null, run: null, crouch: false, interact: null, pause: null, view: null, emote: null };
const rootRect = { left: 0, top: 0, width: 1, height: 1 };

// gamepad
const pad = { count: 0, mx: 0, my: 0, rx: 0, ry: 0, prev: 0, runToggle: false, broken: false, ref: null };

/**
 * The live input state. `enabled` is an accessor: writing it is the same as setEnabled().
 * Extra fields beyond the contract: `fallback` (mouse look works by hold-and-drag because
 * pointer lock was refused or does not exist).
 */
export const input = {
  moveX: 0,
  moveY: 0,
  run: false,
  runKey: false,      // the run key or button itself (a touch stick pushed to its edge is `run`, but not this)
  mode: 'mouse',      // 'mouse' | 'touch' | 'gamepad' — whichever device was used last
  locked: false,
  fallback: false,
  get enabled() { return enabledFlag; },
  set enabled(v) { setEnabled(v); },
  /** Extra, read-only: true while the touch RUN button is a toggle (setRunToggle). */
  get runToggle() { return runToggleMode; },
  /** Extra: a function (dx, dy) that takes the look instead of the player's head (view.js orbit); null = normal. */
  lookTo: null,
  /** Extra, while the emote wheel is open (wheel.js): { pick(null) click / E / A, close() Esc / B / a tap beside, turn() Tab / mouse wheel,
   *  keep() X, step(d) left and right arrow, move(dx, dy) the mouse, stick(x, y) the right stick, up() the emote key let go }. */
  grab: null,
};

/* ---------------------------------------------------------------- helpers */

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

function listen(target, type, fn, opts) {
  if (!target || !target.addEventListener) return;
  target.addEventListener(type, fn, opts);
  disposers.push(() => target.removeEventListener(type, fn, opts));
}

/** An event is stale when it is the very event that (through someone else's handler) re-enabled input. */
function fresh(e) {
  if (!e || typeof e.timeStamp !== 'number' || e.timeStamp <= 0) return now() > enabledAt + 2;
  return e.timeStamp > enabledAt + 2;
}

function knownAction(action) {
  if (action in edge) return true;
  if (!warned.has(action)) {
    warned.add(action);
    console.warn('[input] unknown action "' + action + '" (known: ' + ACTIONS.join(', ') + ')');
  }
  return false;
}

/** A source starts or stops holding an action; a fresh start while enabled is an edge. */
/** When it really happened: on a slow machine the handler can run a quarter of a second later, and a tap would count as held. */
function when(e) { const n = now(), t = e && e.timeStamp; return t > 0 && t <= n && n - t < 3000 ? t : n; }
function setHeld(action, src, down, e) {
  if (down && input.grab && enabledFlag && fresh(e)) {
    if (action === 'interact') { if (src !== SRC_TOUCH) { input.grab.pick(null); return; } input.grab.close(); }
    if ((action === 'pause' && src === SRC_KEY) || (action === 'crouch' && src === SRC_PAD)) { input.grab.close(); lastPauseAt = now(); return; }
  }
  const m = mask[action];
  if (down) {
    if (m & src) return;
    mask[action] = m | src;
    if (!m) downAt[action] = when(e);
    if (enabledFlag && fresh(e)) {
      if (action === 'pause') pressPause(); else edge[action] = true;
    }
  } else {
    mask[action] = m & ~src;
    if (m && !mask[action]) {
      heldMs[action] = Math.max(0, when(e) - downAt[action]);
      if (enabledFlag) upEdge[action] = true;
      if (action === 'emote' && input.grab && input.grab.up) input.grab.up();       // (what the mouse does after this counts no more)
    }
  }
}

/** One pause edge, de-duplicated: Esc can arrive as a key AND as a lost pointer lock. */
function pressPause() {
  if (!enabledFlag) return;
  const t = now();
  if (t - lastPauseAt < 300) return;
  lastPauseAt = t;
  edge.pause = true;
}

function setMode(mode) {
  if (input.mode === mode) return;
  input.mode = mode;
  refreshTouch();
  updateCursor();
  events.emit('inputmode', { mode });
}

function recompute() {
  if (!enabledFlag) {
    input.moveX = 0; input.moveY = 0; input.run = input.runKey = false;
    return;
  }
  let x = 0, y = 0;
  if (keys.has('KeyD')) x += 1;
  if (keys.has('KeyA')) x -= 1;
  if (keys.has('KeyW') || keys.has('ArrowUp')) y += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) y -= 1;
  if (x !== 0 && y !== 0) { x *= Math.SQRT1_2; y *= Math.SQRT1_2; }
  x += stick.x + pad.mx;
  y += stick.y + pad.my;
  const m = Math.hypot(x, y);
  if (m > 1) { x /= m; y /= m; }
  input.moveX = x;
  input.moveY = y;
  input.runKey = mask.run !== 0 || runLatch || pad.runToggle;
  input.run = input.runKey || stick.run;
}

function clearEdges() {
  for (let i = 0; i < ACTIONS.length; i++) edge[ACTIONS[i]] = upEdge[ACTIONS[i]] = false;
}

function applyEnabled(on) {
  if (on === enabledFlag) return;
  enabledFlag = on;
  clearEdges();
  lookX = lookY = 0;
  turnVel = 0;
  drag.active = false;
  if (on) {
    enabledAt = now();
    lastLookT = enabledAt;
    // A button still down from before (the E that closed a document) must be let go and pressed again before it
    // counts as held: otherwise it would start filling the next hold interaction by itself. Movement and run resume.
    mask.interact = 0; mask.flashlight = 0; mask.crouch = 0; mask.pause = 0; mask.view = 0; mask.emote = 0;
  } else {
    resetTouches();
  }
  recompute();
  refreshTouch();
  updateCursor();
}

function isEditable(el) {
  if (!el || !el.tagName) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable === true;
}

function isUiTarget(el) {
  return !!(el && el.closest && el.closest('button, a, input, select, textarea, label, summary, [role="button"], [data-ui]'));
}

/* --------------------------------------------------------------- keyboard */

function codeOf(e) {
  if (e.code) return e.code === 'NumpadEnter' ? 'Enter' : e.code;
  const k = typeof e.key === 'string' ? e.key.toLowerCase() : '';
  return KEY_FALLBACK[k] || (/^[0-9]$/.test(k) ? 'Digit' + k : '');
}

function anyKeyFor(action) {
  for (const code in KEY_ACTION) if (KEY_ACTION[code] === action && keys.has(code)) return true;
  return false;
}

function onKeyDown(e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (isEditable(e.target)) return;
  const code = codeOf(e);
  const dg = /^(?:Digit|Numpad)([0-9])$/.exec(code);
  if (dg) {                                                          // the ten places of the emotes: any time in play, no paper and no menu open
    if (e.repeat || !enabledFlag || G.state !== 'playing' || !G.wheel || (G.hud && G.hud.isModalOpen && G.hud.isModalOpen())) return;
    setMode('mouse');
    G.wheel.digit(+dg[1] || 10);
    return;
  }
  if (input.grab && enabledFlag) {
    const g = input.grab;
    if (code === 'Tab') { e.preventDefault(); if (!e.repeat) g.turn(); return; }
    if (code === 'Enter') { if (!e.repeat) g.pick(null); return; }
    if (code === 'ArrowLeft' || code === 'ArrowRight') { e.preventDefault(); g.step(code === 'ArrowLeft' ? -1 : 1); return; }
  }
  if (!GAME_KEYS.has(code)) return;
  if (enabledFlag && code.startsWith('Arrow')) e.preventDefault();   // never scroll the page
  if (e.repeat || keys.has(code)) return;
  setMode('mouse');
  keys.add(code);
  const action = KEY_ACTION[code];
  if (action) setHeld(action, SRC_KEY, true, e);
  recompute();
}

function onKeyUp(e) {
  const code = codeOf(e);
  keys.delete(code);
  // Releasing one Shift while the other was down is reported inconsistently across platforms.
  if (e.key === 'Shift' && !e.shiftKey) { keys.delete('ShiftLeft'); keys.delete('ShiftRight'); }
  const action = KEY_ACTION[code];
  if (action && !anyKeyFor(action)) setHeld(action, SRC_KEY, false, e);
  recompute();
}

function releaseAllKeys() {
  keys.clear();
  for (const a of ACTIONS) mask[a] &= ~(SRC_KEY | SRC_MOUSE);
  drag.active = false;
  turnVel = 0;
  recompute();
  updateCursor();
}

/* ------------------------------------------------------------------ mouse */

function lockSupported() {
  return !!(canvasEl && typeof canvasEl.requestPointerLock === 'function' && typeof document !== 'undefined');
}

function isSyntheticMouse(e) {
  if (now() - lastTouchAt < 1000) return true;
  return !!(e.sourceCapabilities && e.sourceCapabilities.firesTouchEvents);
}

function onMouseDown(e) {
  if (isSyntheticMouse(e)) return;
  setMode('mouse');
  if (input.locked) {
    if (e.button === 0) setHeld('interact', SRC_MOUSE, true, e);
    return;
  }
  // Anything that is not a UI control counts as "the view" (HUD overlays sit on top of the canvas).
  if (!enabledFlag || isUiTarget(e.target)) return;
  if (e.button !== 0 && e.button !== 2) return;
  if (input.grab) { input.grab.close(); return; }                    // a click beside the emote wheel
  // Take the lock with this click if we can. The click that takes it is never an interact.
  let mayClick = true;
  if (e.button === 0 && G.state === 'playing' && lockSupported() && !lockDenied) {
    mayClick = false;
    requestLockInternal(true);
  }
  // Until (unless) the lock arrives, holding the button and dragging looks around.
  drag.active = true;
  drag.x = e.clientX; drag.y = e.clientY;
  drag.moved = 0;
  drag.t0 = now();
  drag.button = e.button;
  // Only the fallback turns a still click into an interact; with a lock available, clicks belong to the lock.
  drag.click = mayClick && input.fallback && e.button === 0 && G.state === 'playing' && fresh(e);
  updateCursor();
}

function onMouseMove(e) {
  if (input.locked) {
    const mx = e.movementX || 0, my = e.movementY || 0;
    // Chrome occasionally reports one absurd delta when the lock engages or the window regains focus.
    if (!enabledFlag || mx > 600 || mx < -600 || my > 600 || my < -600) return;
    if (!input.grab && (mask.emote & SRC_KEY) && now() - downAt.emote >= 220 && G.wheel && G.wheel.flick) G.wheel.flick();
    if (input.grab) { if (input.mode !== 'mouse') setMode('mouse'); input.grab.move(mx, my); return; }
    lookX += mx;
    lookY += my;
    if (input.mode !== 'mouse') setMode('mouse');
    return;
  }
  if (drag.active) {
    if (e.buttons === 0) { endDrag(false); return; }      // released outside the window
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX; drag.y = e.clientY;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    if (enabledFlag) {
      lookX += dx * TUNING.dragLook;
      lookY += dy * TUNING.dragLook;
    }
    return;
  }
  if (input.mode !== 'mouse' && (e.movementX || e.movementY) && !isSyntheticMouse(e)) setMode('mouse');
}

function endDrag(allowClick, e) {
  if (!drag.active) return;
  drag.active = false;
  if (allowClick && drag.click && enabledFlag && !input.locked &&
      drag.moved <= TUNING.clickSlop && now() - drag.t0 <= TUNING.clickTime * 1000 && fresh(e)) {
    if (input.grab) input.grab.pick(null); else edge.interact = true;
  }
  updateCursor();
}

/** The mouse wheel turns the emote wheel over: the ten, and all of them. */
function onWheel(e) {
  if (!input.grab || !enabledFlag || Math.abs(e.deltaY) < 2) return;
  const t = now(), first = t - lastTurnAt > 220;
  lastTurnAt = t;
  if (first) input.grab.turn();
}

function onMouseUp(e) {
  if (e.button === 0) setHeld('interact', SRC_MOUSE, false);
  if (drag.active && e.button === drag.button) endDrag(true, e);
}

function updateCursor() {
  if (!canvasEl || !canvasEl.style) return;
  let c = '';
  if (input.mode === 'mouse' && !input.locked && input.fallback && enabledFlag && G.state === 'playing') {
    c = drag.active ? 'grabbing' : 'grab';
  }
  if (canvasEl.style.cursor !== c) canvasEl.style.cursor = c;
}

function onLockChange() {
  const was = input.locked;
  input.locked = !!canvasEl && document.pointerLockElement === canvasEl;
  if (input.locked === was) return;
  let byUser = false;
  if (input.locked) {
    lockDenied = false;
    input.fallback = false;
    drag.active = false;
    lookX = lookY = 0;                 // swallow whatever the click-drag produced
  } else {
    lastUnlockAt = now();
    mask.interact &= ~SRC_MOUSE;
    byUser = !expectUnlock;
    // Esc is eaten by the browser while locked: losing the lock mid-game IS the pause key.
    // (While a HUD overlay blocks input the HUD takes the same event as "close".)
    if (byUser && input.grab) { input.grab.close(); lastPauseAt = now(); }
    if (byUser && enabledFlag && G.state === 'playing') pressPause();
    expectUnlock = false;
  }
  updateCursor();
  events.emit('pointerlock', { locked: input.locked, denied: lockDenied, byUser });
}

function lockFailed(conclusive) {
  // Chrome refuses a re-lock for about a second after the player pressed Esc; that is not a real refusal.
  if (!conclusive || now() - lastUnlockAt < 1500) return;
  if (!lockDenied) {
    lockDenied = true;
    input.fallback = true;
    updateCursor();
    events.emit('pointerlock', { locked: false, denied: true, byUser: false });
  }
}

function requestLockInternal(fromGesture) {
  if (input.locked) return Promise.resolve(true);
  if (!lockSupported()) {
    if (inited && !G.isTouch) { lockDenied = true; input.fallback = true; updateCursor(); }
    return Promise.resolve(false);
  }
  if (input.mode === 'touch') return Promise.resolve(false);
  if (lockPending) return lockPending;
  const ua = typeof navigator !== 'undefined' ? navigator.userActivation : null;
  const conclusive = fromGesture || !!(ua && ua.isActive);
  lockPending = new Promise((resolve) => {
    let done = false;
    let timer = 0;
    const finish = (ok) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      document.removeEventListener('pointerlockchange', onChange);
      document.removeEventListener('pointerlockerror', onError);
      lockPending = null;
      const got = ok && document.pointerLockElement === canvasEl;
      if (got) onLockChange(); else lockFailed(conclusive);
      resolve(got);
    };
    const onChange = () => finish(document.pointerLockElement === canvasEl);
    const onError = () => finish(false);
    document.addEventListener('pointerlockchange', onChange);
    document.addEventListener('pointerlockerror', onError);
    timer = setTimeout(() => finish(document.pointerLockElement === canvasEl), 1500);
    try {
      const r = canvasEl.requestPointerLock();
      if (r && typeof r.then === 'function') r.then(() => finish(true), () => finish(false));
    } catch (err) {
      finish(false);
    }
  });
  return lockPending;
}

/** Try to take pointer lock. Call from a click/key handler. Resolves true when held, false on refusal. */
export function requestLock() {
  return requestLockInternal(false);
}

/** Give the mouse back (menus). Does not raise a pause edge. */
export function releaseLock() {
  if (typeof document === 'undefined') return;
  if (document.pointerLockElement && document.pointerLockElement === canvasEl) {
    expectUnlock = true;
    try { document.exitPointerLock(); } catch (err) { expectUnlock = false; }
  }
}

/* ------------------------------------------------------------------ touch */

const ICONS = {
  interact:
    '<svg viewBox="0 0 24 24" aria-hidden="true">' +
    '<path d="M7.6 13.4V6.3a1.55 1.55 0 0 1 3.1 0v5"/>' +
    '<path d="M10.7 11V4.3a1.55 1.55 0 0 1 3.1 0V11"/>' +
    '<path d="M13.8 11.2V5.6a1.55 1.55 0 0 1 3.1 0v6"/>' +
    '<path d="M16.9 12.2V8.5a1.55 1.55 0 0 1 3.1 0V15a7 7 0 0 1-7 7h-1.3c-2.3 0-3.9-.9-5.2-2.4l-3.2-3.8a1.6 1.6 0 0 1 2.4-2.1l1.9 2"/>' +
    '</svg>',
  flashlight:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><g transform="rotate(-38 12 12)">' +
    '<rect x="2.2" y="9.6" width="10" height="4.8" rx="1"/>' +
    '<path d="M12.2 9.2 17 6.6v10.8l-4.8-2.6z"/>' +
    '<path d="M5.4 12h2.6"/>' +
    '<g class="tc-rays"><path d="M19.6 12h2.6"/><path d="M19.3 8.4l2.1-1.4"/><path d="M19.3 15.6l2.1 1.4"/></g>' +
    '</g></svg>',
  run:
    '<svg viewBox="0 0 24 24" aria-hidden="true">' +
    '<path d="M6.5 12 12 6.5 17.5 12"/><path d="M6.5 17.8 12 12.3l5.5 5.5"/>' +
    '</svg>',
  crouch:
    '<svg viewBox="0 0 24 24" aria-hidden="true">' +
    '<path d="M6.5 7.5 12 13l5.5-5.5"/><path d="M6 18h12"/>' +
    '</svg>',
  view:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="7.5" r="2.6"/><path d="M4 18.5c0-3.6 2.2-5.6 5-5.6s5 2 5 5.6"/><path d="M15.5 9.5 20 7v7l-4.5-2.5z"/></svg>',
  emote:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="2.2"/><path d="M5 5.5 9.5 10h5L19 5.5"/><path d="M10 10v5l-3 5"/><path d="M14 10v5l3 5"/></svg>',
  pause:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6.5v11"/><path d="M15 6.5v11"/></svg>',
  ticks:
    '<svg class="tc-ticks" viewBox="0 0 112 112" aria-hidden="true">' +
    '<path d="M52 11.5l4-4 4 4"/><path d="M52 100.5l4 4 4-4"/>' +
    '<path d="M11.5 52l-4 4 4 4"/><path d="M100.5 52l4 4-4 4"/>' +
    '</svg>',
};

function el(cls, html) {
  const d = document.createElement('div');
  d.className = cls;
  if (html) d.innerHTML = html;
  return d;
}

function makeButton(name, label, caption) {
  const b = el('tc-btn tc-' + name, ICONS[name]);
  b.dataset.tc = name;
  b.setAttribute('role', 'button');
  b.setAttribute('aria-label', label);
  if (caption) {
    const cap = document.createElement('span');
    cap.className = 'tc-cap';
    cap.textContent = caption;
    b.appendChild(cap);
    b.classList.add('has-cap');
  }
  els.btn[name] = b;
  return b;
}

function buildTouch() {
  if (touchBuilt || !rootEl || typeof document === 'undefined') return;
  touchBuilt = true;
  rootEl.textContent = '';
  rootEl.classList.add('tc');
  rootEl.setAttribute('aria-hidden', 'true');

  // The resting ghost shows where the thumb goes; the live stick appears under the thumb.
  els.rest = el('tc-stick-rest', '<div class="tc-ring"></div>' + ICONS.ticks + '<div class="tc-knob"></div>');
  els.stick = el('tc-stick', '<div class="tc-ring"></div>' + ICONS.ticks + '<div class="tc-knob"></div>');
  els.knob = els.stick.querySelector('.tc-knob');

  els.prompt = el('tc-prompt');
  els.promptText = document.createElement('span');
  els.prompt.appendChild(els.promptText);

  rootEl.append(
    els.rest, els.stick, els.prompt,
    makeButton('interact', 'Interact'),
    makeButton('flashlight', 'Torch', 'TORCH'),
    makeButton('run', 'Run', 'RUN'),
    makeButton('crouch', 'Crouch'),
    makeButton('pause', 'Pause'),
    makeButton('view', 'See yourself', 'VIEW'),
    makeButton('emote', 'Emotes', 'EMOTE'),
  );
  els.btn.interact.insertAdjacentHTML('beforeend', '<i class="tc-hold"></i><i class="tc-pulse"></i>');

  const o = { passive: false };
  listen(rootEl, 'touchstart', onTouchStart, o);
  listen(rootEl, 'touchmove', onTouchMove, o);
  listen(rootEl, 'touchend', onTouchEnd, o);
  listen(rootEl, 'touchcancel', onTouchEnd, o);
  listen(rootEl, 'contextmenu', prevent);
  listen(rootEl, 'selectstart', prevent);
  listen(rootEl, 'dragstart', prevent);

  applyHand();
  applyButtons();
  applyLabel();
  applyHold();
  rootEl.classList.toggle('tc--look', touchLayout === 'look');
  rootEl.classList.toggle('tc--runtoggle', runToggleMode);
  measure();
  refreshTouch();
}

function prevent(e) { e.preventDefault(); }

function measure() {
  if (!rootEl || !rootEl.getBoundingClientRect) return;
  const r = rootEl.getBoundingClientRect();
  rootRect.left = r.left; rootRect.top = r.top;
  rootRect.width = r.width || (typeof innerWidth === 'number' ? innerWidth : 1);
  rootRect.height = r.height || (typeof innerHeight === 'number' ? innerHeight : 1);
  if (els.rest && els.rest.offsetWidth) stick.R = els.rest.offsetWidth / 2;
}

function applyHand() {
  if (!touchBuilt) return;
  const left = !!(G.settings && G.settings.leftHanded);
  rootEl.classList.toggle('tc--left', left);
  rootEl.classList.toggle('tc--right', !left);
}

function applyButtons() {
  if (!touchBuilt) return;
  for (const name in els.btn) {
    let show = btnForced[name];
    if (show === null || show === undefined) {
      // Automatic: the flashlight button waits until the story has handed the flashlight over.
      show = !(name === 'flashlight' && G.player && G.player.hasFlashlight === false);
    }
    els.btn[name].classList.toggle('is-gone', !show);
  }
  const fl = !!(G.player && G.player.flashlight);
  els.btn.flashlight.classList.toggle('is-on', fl);
}

function applyLabel() {
  if (!touchBuilt) return;
  const has = !!labelText;
  if (has) els.promptText.textContent = labelText;
  rootEl.classList.toggle('has-prompt', has);
}

function applyHold() {
  if (!touchBuilt || !els.btn.interact) return;
  els.btn.interact.style.setProperty('--hold', holdValue.toFixed(3));
  els.btn.interact.classList.toggle('is-holding', holdValue > 0);
  els.btn.interact.classList.toggle('is-idle', holdIdle);
}

function touchShouldShow() {
  if (!touchBuilt || input.mode !== 'touch' || !enabledFlag || touchWanted === false) return false;
  const s = G.state;
  if (s === 'menu' || s === 'paused') return false;                     // a full-screen menu owns the screen
  if (touchLayout === 'look') return true;                              // Bed 9: the view is all that is left
  if (s === 'ending') return false;
  if (touchWanted === true) return true;
  return s === 'playing' || s === 'cutscene';
}

function refreshTouch() {
  if (!touchBuilt) return;
  const show = touchShouldShow();
  // In a cutscene there is nothing to steer: everything but the pause button fades and stops taking touches.
  const passive = show && G.state === 'cutscene' && touchLayout !== 'look';
  if (passive !== touchPassive) {
    touchPassive = passive;
    rootEl.classList.toggle('tc--passive', passive);
    if (passive) resetTouches();
  }
  if (show === touchShown) return;
  touchShown = show;
  rootEl.classList.toggle('is-on', show);
  if (show) measure(); else resetTouches();
}

function haptic() {
  if (!TUNING.haptics || (G.settings && G.settings.vibration === false)) return;
  try { if (navigator.vibrate) navigator.vibrate(8); } catch (err) { /* not allowed here */ }
}

function resetTouches() {
  for (const rec of touches.values()) releaseTouch(rec, true);
  touches.clear();
  stick.id = null; stick.x = 0; stick.y = 0; stick.run = false;
  lookTouchId = null;
  runLatch = false;
  for (const a of ACTIONS) mask[a] &= ~SRC_TOUCH;
  if (touchBuilt) {
    els.stick.classList.remove('is-live', 'is-run');
    rootEl.classList.remove('is-steering');
    els.btn.run.classList.remove('is-on');
    for (const name in els.btn) els.btn[name].classList.remove('is-down');
  }
  recompute();
}

function inStickZone(x) {
  if (touchLayout === 'look') return false;
  const f = (x - rootRect.left) / rootRect.width;
  return rootEl.classList.contains('tc--left') ? f > 1 - TUNING.stickZone : f < TUNING.stickZone;
}

function placeStick() {
  els.stick.style.transform = 'translate3d(' + (stick.bx - rootRect.left).toFixed(1) + 'px,' +
    (stick.by - rootRect.top).toFixed(1) + 'px,0)';
}

function stickUpdate(cx, cy) {
  let dx = cx - stick.bx, dy = cy - stick.by;
  const d = Math.hypot(dx, dy), R = stick.R;
  if (d > R) {
    // The base follows a thumb that slides past the rim, so the stick never "runs out".
    const k = (d - R) / d;
    stick.bx += dx * k; stick.by += dy * k;
    dx -= dx * k; dy -= dy * k;
    placeStick();
  }
  const m = Math.min(1, d / R);
  const dead = TUNING.stickDead;
  if (m <= dead) {
    stick.x = 0; stick.y = 0;
  } else {
    // (dx, dy) is rim-clamped: its length is m * R. Rescale so the dead zone edge is 0 and the rim is 1.
    const out = (m - dead) / (1 - dead) / (m * R);
    stick.x = dx * out;
    stick.y = -dy * out;
  }
  const run = stick.run ? m > TUNING.stickRunOff : m > TUNING.stickRunOn;
  if (run !== stick.run) {
    stick.run = run;
    els.stick.classList.toggle('is-run', run);
    if (run) { edge.run = enabledFlag; haptic(); }
  }
  els.knob.style.transform = 'translate3d(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px,0)';
}

function pressButton(name, e) {
  const b = els.btn[name];
  b.classList.add('is-down');
  switch (name) {
    case 'interact': setHeld('interact', SRC_TOUCH, true, e); break;
    case 'flashlight': setHeld('flashlight', SRC_TOUCH, true, e); break;
    case 'crouch': setHeld('crouch', SRC_TOUCH, true, e); break;
    case 'pause': case 'view': case 'emote': setHeld(name, SRC_TOUCH, true, e); break;
    case 'run':
      if (runToggleMode) {
        runLatch = !runLatch;
        b.classList.toggle('is-on', runLatch);
        if (runLatch && enabledFlag) edge.run = true;
      } else {
        setHeld('run', SRC_TOUCH, true, e);
        b.classList.add('is-on');
      }
      break;
    default: break;
  }
  haptic();
}

function releaseTouch(rec, silent) {
  if (rec.kind === 'btn') {
    const b = els.btn[rec.name];
    if (b) b.classList.remove('is-down');
    if (rec.name in mask) setHeld(rec.name, SRC_TOUCH, false);
    if (rec.name === 'run' && !runToggleMode && b) b.classList.remove('is-on');
  } else if (rec.kind === 'stick') {
    stick.id = null; stick.x = 0; stick.y = 0; stick.run = false;
    els.stick.classList.remove('is-live', 'is-run');
    rootEl.classList.remove('is-steering');
  } else if (rec.kind === 'look') {
    lookTouchId = null;
  }
  if (!silent) recompute();
}

function reconcile(list) {
  // A touchend can go missing (system gesture, alert, app switch). Drop any record the browser no longer reports.
  if (touches.size === 0) return;
  for (const [id, rec] of touches) {
    let alive = false;
    for (let i = 0; i < list.length; i++) if (list[i].identifier === id) { alive = true; break; }
    if (!alive) { releaseTouch(rec, true); touches.delete(id); }
  }
}

function onTouchStart(e) {
  if (e.cancelable) e.preventDefault();
  lastTouchAt = now();
  if (!touchShown) return;
  reconcile(e.touches);
  for (let i = 0; i < e.changedTouches.length; i++) {
    const t = e.changedTouches[i];
    if (touches.has(t.identifier)) continue;
    const target = t.target && t.target.closest ? t.target.closest('[data-tc]') : null;
    let rec;
    if (!target && input.grab) input.grab.close();            // a tap beside the wheel puts it away (and still steers)
    if (target && !target.classList.contains('is-gone')) {
      rec = { kind: 'btn', name: target.dataset.tc, x: t.clientX, y: t.clientY };
      pressButton(rec.name, e);
    } else if (touchPassive) {
      rec = { kind: 'idle', name: '', x: t.clientX, y: t.clientY };
    } else if (stick.id === null && inStickZone(t.clientX)) {
      rec = { kind: 'stick', name: '', x: t.clientX, y: t.clientY };
      stick.id = t.identifier;
      stick.bx = t.clientX; stick.by = t.clientY;
      stick.x = 0; stick.y = 0; stick.run = false;
      placeStick();
      els.knob.style.transform = 'translate3d(0,0,0)';
      els.stick.classList.add('is-live');
      rootEl.classList.add('is-steering');
    } else if (lookTouchId === null) {
      rec = { kind: 'look', name: '', x: t.clientX, y: t.clientY };
      lookTouchId = t.identifier;
    } else {
      rec = { kind: 'idle', name: '', x: t.clientX, y: t.clientY };
    }
    touches.set(t.identifier, rec);
  }
  recompute();
}

function onTouchMove(e) {
  if (e.cancelable) e.preventDefault();
  lastTouchAt = now();
  let moved = false;
  for (let i = 0; i < e.changedTouches.length; i++) {
    const t = e.changedTouches[i];
    const rec = touches.get(t.identifier);
    if (!rec) continue;
    if (rec.kind === 'stick') {
      stickUpdate(t.clientX, t.clientY);
      moved = true;
    } else if (rec.kind === 'look') {
      if (enabledFlag) {
        lookX += (t.clientX - rec.x) * TUNING.touchLook;
        lookY += (t.clientY - rec.y) * TUNING.touchLook;
      }
      rec.x = t.clientX; rec.y = t.clientY;
    }
  }
  if (moved) recompute();
}

function onTouchEnd(e) {
  if (e.cancelable) e.preventDefault();
  lastTouchAt = now();
  for (let i = 0; i < e.changedTouches.length; i++) {
    const t = e.changedTouches[i];
    const rec = touches.get(t.identifier);
    if (!rec) continue;
    releaseTouch(rec, true);
    touches.delete(t.identifier);
  }
  recompute();
}

/** Any touch anywhere on the page: remember it (ghost-mouse filter) and switch to touch mode. */
function onAnyTouch() {
  lastTouchAt = now();
  if (!touchBuilt) buildTouch();
  if (input.mode !== 'touch') setMode('touch');
}

/* ---------------------------------------------------------------- gamepad */

function axis(v) { return typeof v === 'number' && v === v ? v : 0; }

function samplePad() {
  if (pad.broken || pad.count <= 0) return;
  let list = null;
  try { list = navigator.getGamepads ? navigator.getGamepads() : null; } catch (err) { pad.broken = true; }
  let gp = null;
  if (list) {
    for (let i = 0; i < list.length; i++) {
      const g = list[i];
      if (g && g.connected && g.axes && g.axes.length >= 2 && g.buttons) { gp = g; if (g.mapping === 'standard') break; }
    }
  }
  pad.ref = gp;
  if (!gp) { padReset(); return; }
  const dead = TUNING.padDead;
  let active = false;

  let lx = axis(gp.axes[0]), ly = axis(gp.axes[1]);
  let m = Math.hypot(lx, ly);
  if (m > dead) {
    const k = Math.min(1, (m - dead) / (1 - dead)) / m;
    pad.mx = lx * k; pad.my = -ly * k;
    active = true;
  } else {
    pad.mx = 0; pad.my = 0;
    pad.runToggle = false;            // L3 sprint latch drops when the stick comes home
  }

  let rx = axis(gp.axes[2]), ry = axis(gp.axes[3]);
  m = Math.hypot(rx, ry);
  if (m > dead) {
    const n = Math.min(1, (m - dead) / (1 - dead));
    const k = n * n / m;              // squared response: fine aim near the centre
    pad.rx = rx * k; pad.ry = ry * k;
    active = true;
  } else {
    pad.rx = 0; pad.ry = 0;
  }
  if (input.grab && enabledFlag) { input.grab.stick(rx, ry); pad.rx = 0; pad.ry = 0; }        // (the wheel is open: the head stays still)

  const b = gp.buttons;
  let bits = 0;
  if (down(b[0])) bits |= 1;          // A      interact
  if (down(b[3])) bits |= 2;          // Y      flashlight
  if (down(b[9])) bits |= 4;          // Start  pause
  if (down(b[1])) bits |= 8;          // B      crouch
  if (down(b[10])) bits |= 16;        // L3     run (latched)
  if (b[6] && (b[6].pressed || b[6].value > 0.35)) bits |= 32;   // LT run (held)
  if (down(b[13])) bits |= 64;        // D-pad down  view
  if (down(b[12])) bits |= 128;       // D-pad up    the last emote again; held: the wheel
  if (down(b[4])) bits |= 256;        // LB     the emote before
  if (down(b[5])) bits |= 512;        // RB     the next one
  if (down(b[2])) bits |= 1024;       // X      on the wheel: all of them; there: keep this one
  const changed = bits ^ pad.prev;
  if (changed) {
    if (changed & 1) setHeld('interact', SRC_PAD, (bits & 1) !== 0);
    if (changed & 2) setHeld('flashlight', SRC_PAD, (bits & 2) !== 0);
    if (changed & 4) setHeld('pause', SRC_PAD, (bits & 4) !== 0);
    if (changed & 8) setHeld('crouch', SRC_PAD, (bits & 8) !== 0);
    if ((changed & 16) && (bits & 16)) { pad.runToggle = !pad.runToggle; if (pad.runToggle && enabledFlag) edge.run = true; }
    if (changed & 32) setHeld('run', SRC_PAD, (bits & 32) !== 0);
    if (changed & 64) setHeld('view', SRC_PAD, (bits & 64) !== 0);
    if (changed & 128) setHeld('emote', SRC_PAD, (bits & 128) !== 0);
    if (enabledFlag && G.wheel) {
      if (changed & bits & 256) G.wheel.step(-1);
      if (changed & bits & 512) G.wheel.step(1);
      if ((changed & bits & 1024) && input.grab) input.grab.keep();
    }
    pad.prev = bits;
  }
  if (bits) active = true;
  if (active && input.mode !== 'gamepad') setMode('gamepad');
  recompute();
}

function down(btn) { return !!btn && (btn.pressed || btn.value > 0.5); }

function padReset() {
  pad.ref = null;
  if (!(pad.mx || pad.my || pad.rx || pad.ry || pad.prev || pad.runToggle)) return;
  pad.mx = pad.my = pad.rx = pad.ry = 0; pad.prev = 0; pad.runToggle = false;
  for (const a of ACTIONS) mask[a] &= ~SRC_PAD;
  recompute();
}

/* ------------------------------------------------------------ frame hooks */

function integrateLook() {
  const t = now();
  let dt = (t - lastLookT) / 1000;
  lastLookT = t;
  if (!(dt > 0)) return;
  if (dt > 0.1) dt = 0.1;
  if (!enabledFlag) { turnVel = 0; return; }
  const dir = input.grab ? 0 : (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0);
  if (dir === 0) {
    turnVel = 0;
  } else {
    // A tap nudges, a hold sweeps: start at 40 % and ease to full speed.
    if (turnVel * dir <= 0) turnVel = dir * 0.4;
    turnVel += (dir - turnVel) * (1 - Math.exp(-7 * dt));
    lookX += turnVel * TUNING.keyTurn * dt;
  }
  if (pad.rx !== 0 || pad.ry !== 0) {
    lookX += pad.rx * TUNING.padLook * dt;
    lookY += pad.ry * TUNING.padLook * TUNING.padLookY * dt;
  }
}

/**
 * Accumulated look delta in "pixels" since the last call, then zeroed.
 * Positive dx = turn right, positive dy = look down. The returned object is reused.
 * (settings.invertY and settings.sensitivity are applied by player.js, not here.)
 */
export function consumeLook() {
  integrateLook();
  if (enabledFlag) { lookOut.dx = lookX; lookOut.dy = lookY; } else { lookOut.dx = 0; lookOut.dy = 0; }
  lookX = 0; lookY = 0;
  if (input.lookTo) { input.lookTo(lookOut.dx, lookOut.dy); lookOut.dx = 0; lookOut.dy = 0; }
  return lookOut;
}

/** Edge: true during the one frame after the action was pressed. 'interact' | 'flashlight' | 'pause' | 'crouch' (| 'run'). */
export function pressed(action) {
  return knownAction(action) && enabledFlag && edge[action];
}

/** True while the action's key / button is down. */
export function held(action) {
  if (!knownAction(action) || !enabledFlag) return false;
  if (action === 'run') return input.run;
  return mask[action] !== 0;
}

/** Edge: true during the one frame after the action was let go (all of its keys and buttons). */
export function released(action) {
  return knownAction(action) && enabledFlag && upEdge[action];
}

/** Extra: how long it has been held, or was held the last time, in seconds; by the time of the events, not of the frames. */
export function heldFor(action) {
  if (!knownAction(action)) return 0;
  return (mask[action] ? now() - downAt[action] : heldMs[action]) / 1000;
}

/** Clears the edges and samples polled devices for the next frame. main.js calls it last each frame. */
export function endFrame() {
  clearEdges();
  if (pad.count > 0) samplePad();
  if (touchBuilt) {
    // the TORCH button follows the moment the story hands the torch over (not up to 16 frames later)
    const p = G.player;
    const has = p ? p.hasFlashlight !== false : true;
    const on = !!(p && p.flashlight);
    if (has !== lastHasTorch || on !== lastTorchOn || (++frameNo & 15) === 0) {
      lastHasTorch = has; lastTorchOn = on;
      applyButtons();
    }
  }
}

/** Optional: sample polled devices now (endFrame already does this once per frame). */
export function updateInput() {
  if (pad.count > 0) samplePad();
}

/**
 * Ask for input on or off. The effective state (`input.enabled`) is also off while anything holds a block
 * (setBlocked): an open document or terminal keeps the player still even if the game re-enables input on resume.
 */
export function setEnabled(on) {
  wantEnabled = !!on;
  applyEnabled(wantEnabled && blocks.size === 0);
}

/**
 * Extra: hold input off for a reason (`key`, any string) until the same key is released. Used by the HUD for
 * overlays that are read while the game goes on (notes, the clock-in terminal, the clipping).
 */
export function setBlocked(key, on) {
  const k = String(key || 'modal');
  if (on) blocks.add(k); else blocks.delete(k);
  applyEnabled(wantEnabled && blocks.size === 0);
}

/** Extra: true while any setBlocked() reason is active. */
export function isBlocked() {
  return blocks.size > 0;
}

/**
 * Touch RUN button: false (default) = hold to run; true = tap to toggle (the chase), and it stays latched until
 * tapped again. Pushing the stick to its rim runs in both modes; Shift is always a hold.
 */
export function setRunToggle(on) {
  on = !!on;
  if (on === runToggleMode) return;
  runToggleMode = on;
  runLatch = false;
  mask.run &= ~SRC_TOUCH;
  if (touchBuilt) {
    rootEl.classList.toggle('tc--runtoggle', on);
    els.btn.run.classList.remove('is-on');
  }
  recompute();
}

/** Extra: progress ring on the touch interact button for hold interactions (0..1; null / 0 hides it). */
export function setInteractHold(v, idle = false) {
  v = v == null ? 0 : Math.min(1, Math.max(0, Number(v) || 0));
  idle = v > 0 && !!idle;
  if (Math.abs(v - holdValue) < 0.008 && (v > 0) === (holdValue > 0) && idle === holdIdle) return;
  holdValue = v;
  holdIdle = idle;
  applyHold();
}

/**
 * Extra: 'full' (default) or 'look' — no joystick and no buttons, every touch drags the view. In 'look' the layer
 * also stays up in the cutscene and ending states (the last scene is look-only with a single HUD button).
 */
export function setTouchLayout(layout) {
  const next = layout === 'look' ? 'look' : 'full';
  if (next === touchLayout) return;
  touchLayout = next;
  if (touchBuilt) {
    rootEl.classList.toggle('tc--look', next === 'look');
    resetTouches();
  }
  refreshTouch();
}

/** Touch: the prompt shown beside the interact button ("Open door"); null dims the button. */
export function setInteractLabel(text) {
  let s = text == null ? null : String(text).replace(/^\s*\[[^\]]*\]\s*/, '').trim();
  if (s === '') s = null;
  if (s === labelText) return;
  labelText = s;
  applyLabel();
}

/**
 * Show / hide the on-screen controls. Whatever is asked, they hide by themselves in the menu / pause / ending
 * states and while input is disabled, and shrink to just the pause button in the 'cutscene' state.
 * Never called (or called with null) = automatic: shown while playing.
 */
export function setTouchVisible(on) {
  touchWanted = on == null ? null : !!on;
  refreshTouch();
}

/**
 * Extra: show or hide one touch button. name: 'crouch' (hidden by default) | 'flashlight' | 'run' | 'interact' | 'pause'.
 * Pass null to return a button to automatic behaviour (the flashlight button follows G.player.hasFlashlight).
 */
export function setTouchButton(name, visible) {
  if (!(name in btnForced)) {
    if (!warned.has('btn:' + name)) { warned.add('btn:' + name); console.warn('[input] unknown touch button "' + name + '"'); }
    return;
  }
  btnForced[name] = visible == null ? (name === 'crouch' ? false : null) : !!visible;
  applyButtons();
}

/** Haptic buzz: phone vibration, plus controller rumble when a gamepad is the active device. Off with settings.vibration. */
export function vibrate(ms) {
  try {
    if (typeof navigator === 'undefined') return false;
    if (G.settings && G.settings.vibration === false) return false;      // Settings → Vibration
    if (input.mode === 'gamepad' && pad.ref && pad.ref.vibrationActuator && pad.ref.vibrationActuator.playEffect) {
      const d = Array.isArray(ms) ? ms.reduce((a, b) => a + b, 0) : ms;
      pad.ref.vibrationActuator.playEffect('dual-rumble', { startDelay: 0, duration: Math.max(20, d | 0), weakMagnitude: 0.8, strongMagnitude: 0.55 })
        .catch(() => {});
      return true;
    }
    if (typeof navigator.vibrate === 'function') return !!navigator.vibrate(ms);
  } catch (err) { /* blocked in this frame */ }
  return false;
}

/* ------------------------------------------------------------------- init */

function onState(e) {
  const s = e && e.state;
  // Menus need the cursor back; whatever look built up belongs to the previous state.
  if (s === 'paused' || s === 'menu' || s === 'ending') releaseLock();
  lookX = lookY = 0;
  lastLookT = now();
  drag.active = false;
  refreshTouch();
  updateCursor();
}

function onVisibility() {
  if (typeof document === 'undefined' || !document.hidden) return;
  releaseAllKeys();
  resetTouches();
  if (enabledFlag && G.state === 'playing') pressPause();   // seen on the first frame back
}

function onBlur() {
  releaseAllKeys();
  resetTouches();
}

/**
 * Wire everything up. `canvas` is the game view (pointer lock target), `touchRoot` the #touch element
 * that receives the on-screen controls when G.isTouch (they are also built on the first real touch).
 */
export function initInput(canvas, touchRoot) {
  if (inited) disposeInput();
  inited = true;
  canvasEl = canvas || null;
  rootEl = touchRoot || null;
  enabledFlag = true;
  wantEnabled = true;
  blocks.clear();
  input.mode = G.isTouch ? 'touch' : 'mouse';
  input.locked = false;
  input.fallback = false;
  lockDenied = false;
  lastLookT = now();
  if (typeof window === 'undefined' || typeof document === 'undefined') return input;

  if (!G.isTouch && !lockSupported()) { lockDenied = true; input.fallback = true; }

  listen(window, 'keydown', onKeyDown);
  listen(window, 'keyup', onKeyUp);
  listen(window, 'blur', onBlur);
  listen(document, 'visibilitychange', onVisibility);

  listen(window, 'mousedown', onMouseDown);
  listen(window, 'mousemove', onMouseMove);
  listen(window, 'mouseup', onMouseUp);
  listen(window, 'wheel', onWheel, { passive: true });
  listen(canvasEl, 'contextmenu', prevent);
  listen(document, 'pointerlockchange', onLockChange);

  const passiveCapture = { capture: true, passive: true };
  listen(window, 'touchstart', onAnyTouch, passiveCapture);
  listen(window, 'touchend', onAnyTouch, passiveCapture);
  listen(document, 'gesturestart', prevent, { passive: false });   // iOS pinch

  listen(window, 'gamepadconnected', () => { pad.count++; pad.broken = false; });
  listen(window, 'gamepaddisconnected', () => { pad.count = Math.max(0, pad.count - 1); if (pad.count === 0) padReset(); });
  try {
    const list = navigator.getGamepads ? navigator.getGamepads() : null;
    if (list) for (let i = 0; i < list.length; i++) if (list[i]) pad.count++;
  } catch (err) { pad.broken = true; }

  listen(window, 'resize', measure);
  listen(window, 'orientationchange', () => { measure(); if (touchBuilt) resetTouches(); });

  disposers.push(events.on('state', onState));
  disposers.push(events.on('settings', () => { applyHand(); measure(); }));
  disposers.push(events.on('flashlight', () => applyButtons()));

  if (G.isTouch) buildTouch();
  updateCursor();
  return input;
}

/** Extra: remove every listener and the touch controls (tests, hot reload). */
export function disposeInput() {
  while (disposers.length) { try { disposers.pop()(); } catch (err) { /* ignore */ } }
  if (touchBuilt && rootEl) {
    rootEl.textContent = '';
    rootEl.classList.remove('tc', 'tc--left', 'tc--right', 'tc--passive', 'tc--look', 'tc--runtoggle', 'is-on', 'has-prompt', 'is-steering');
  }
  touchBuilt = false; touchShown = false; touchPassive = false; touchWanted = null;
  touches.clear(); keys.clear();
  for (const a of ACTIONS) { mask[a] = 0; edge[a] = false; }
  stick.id = null; stick.x = stick.y = 0; stick.run = false; lookTouchId = null; runLatch = false;
  runToggleMode = false; holdValue = 0; touchLayout = 'full'; blocks.clear(); wantEnabled = true;
  pad.count = 0; pad.mx = pad.my = pad.rx = pad.ry = 0; pad.prev = 0; pad.runToggle = false; pad.ref = null;
  lookX = lookY = 0; drag.active = false; lockPending = null; expectUnlock = false;
  els.btn = {};
  if (canvasEl && canvasEl.style) canvasEl.style.cursor = '';
  input.moveX = input.moveY = 0; input.run = input.runKey = false; input.locked = false;
  inited = false;
}
