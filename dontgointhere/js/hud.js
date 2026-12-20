// hud.js — every piece of DOM UI in "Dont Go In There": main menu, pause, settings, how to play,
// objective + checklist, prompt, reticle, subtitles, thoughts, title cards, clock, stamina, items,
// waypoint, the document reader, toasts, endings, credits, flash text and the debug line.
// Styles live in css/hud.css (class prefix "dg-"). Nothing here runs until initHud(root).
//
// Timing: transient HUD text (subtitles, thoughts, title cards, toasts, flash text, typewriters) runs
// on real time but freezes while G.state === 'paused'. Menus, notes, endings and credits never freeze.
// hud.update(dt) drives it from the main loop; if the loop is not running a rAF watchdog takes over.

import { THREE, G, events, saveSettings, loadSave, clamp, clamp01 } from './core.js';

const TITLE = 'Dont Go In There';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];   // nights 1..5 (design spec)

// Mirror of core's defaults for "Restore defaults" (only keys that exist in G.settings are touched).
const DEFAULTS = {
  quality: 'auto', sensitivity: 1, volume: 0.8, brightness: 1, invertY: false, headBob: true, leftHanded: false,
  subtitleSize: 1, reduceFlashes: false, vibration: true, waypoints: true,
};

/**
 * Speaker id (any letter case) → { name, color, italic?, system? }. Colours follow the design spec: Casey white
 * italic, Dani warm yellow, Gideon grey-green, patients pale blue, PA / phone / terminal cyan.
 * Extend with hud.registerSpeaker(id, { name, color, italic, system }).
 */
const C_PATIENT = '#a9c9ea';
const C_SYSTEM = '#86d6dc';
const SPEAKERS = {
  casey: { name: 'Casey', color: '#f2f5ef', italic: true },
  you: { name: 'You', color: '#f2f5ef', italic: true },
  player: { name: 'You', color: '#f2f5ef', italic: true },
  dani: { name: 'Dani', color: '#ecd27c' },
  gideon: { name: 'Gideon', color: '#9dbb9f' },
  pym: { name: 'Mr. Pym', color: C_PATIENT },
  edie: { name: 'Edie', color: C_PATIENT },
  okoro: { name: 'Mr. Okoro', color: C_PATIENT },
  aggie: { name: 'Aggie', color: C_PATIENT },
  pa: { name: 'P.A.', color: C_SYSTEM, system: true },
  phone: { name: 'Phone', color: C_SYSTEM, system: true },
  terminal: { name: 'Terminal', color: C_SYSTEM, system: true },
  switchboard: { name: 'Switchboard', color: C_SYSTEM, system: true },
  security: { name: 'Security', color: C_SYSTEM, system: true },
  margaret: { name: 'Margaret', color: C_SYSTEM, system: true },   // only ever a voice on the phone
  '???': { name: '???', color: '#b9655e' },
  unknown: { name: '???', color: '#b9655e' },
};
// Muted, distinguishable tints for speakers nobody registered (picked by a hash of the id).
const SPEAKER_TINTS = ['#9fc7ad', '#cdbd8c', '#9db9cf', '#c9a09a', '#b5a8cf', '#a3c9c3', '#cfb49c', '#bcc98f'];

const ICONS = {
  keycard: '<rect x="2" y="3.5" width="12" height="9" rx="1"/><path d="M2 6.5h12M4.5 10h3"/>',
  key: '<circle cx="5" cy="8" r="2.6"/><path d="M7.6 8H14M11.5 8v2.4M13.4 8v1.8"/>',
  keys: '<circle cx="4.6" cy="9.6" r="2.3"/><path d="M6.9 9.6H13M10.8 9.6v2M12.4 9.6v1.5"/><circle cx="6.4" cy="4.6" r="1.9"/><path d="M8.3 4.6h5M11.6 4.6v1.6"/>',
  flashlight: '<path d="M2 6.5h6l3-2h3v7h-3l-3-2H2z"/><path d="M4.6 8h1.8"/>',
  battery: '<rect x="2" y="5" width="11" height="6" rx="1"/><path d="M14.5 7v2M4.3 7v2M6.5 7v2M8.7 7v2"/>',
  note: '<path d="M4 2h6l2.5 2.5V14H4z"/><path d="M10 2v2.5h2.5M6 7.2h4.5M6 9.4h4.5M6 11.6h3"/>',
  pills: '<g transform="rotate(-32 8 8)"><rect x="2.5" y="5.7" width="11" height="4.6" rx="2.3"/><path d="M8 5.7v4.6"/></g>',
  badge: '<rect x="3.5" y="3" width="9" height="11" rx="1"/><circle cx="8" cy="7.4" r="1.6"/><path d="M5.8 11.6h4.4M7 3V1.6h2V3"/>',
  clipboard: '<rect x="3.5" y="3" width="9" height="11" rx="1"/><path d="M6 3V2h4v1M5.8 7h4.4M5.8 9.4h4.4M5.8 11.6h2.6"/>',
  phone: '<rect x="5" y="2" width="6" height="12" rx="1"/><path d="M7.3 12h1.4"/>',
  syringe: '<path d="M3 13l3-3M5 8l3 3M6 9l5-5 2 2-5 5zM10.5 3.5l2 2M12 2l2 2"/>',
  generic: '<rect x="4" y="4" width="8" height="8"/>',
};
Object.assign(ICONS, {
  mint: '<circle cx="8" cy="8" r="2.6"/><path d="M5.4 8 2 6v4zM10.6 8 14 6v4z"/>',
  tray: '<rect x="1.8" y="9.4" width="12.4" height="2.4" rx=".6"/><path d="M4.6 9.4V7h2.6v2.4M9 9.4V5.8h2.2v3.6"/>',
  cup: '<path d="M4.6 6.2h6.8l-.8 7.3H5.4z"/><path d="M3.8 4.4h8.4v1.8H3.8z" fill="currentColor"/>',
  teeth: '<rect x="2.6" y="4.4" width="10.8" height="7.2" rx="2.6"/><path d="M2.6 8h10.8M5.6 8V6M8 8V5.8M10.4 8V6M5.6 8v2M8 8v2.2M10.4 8v2"/>',
  biscuits: '<circle cx="8" cy="8" r="5"/><path d="M6 6.4h.01M9.9 6.2h.01M8 8.6h.01M5.8 10h.01M10.2 9.8h.01" stroke-width="1.6"/>',
  glasses: '<circle cx="4.8" cy="9.2" r="2.3"/><circle cx="11.2" cy="9.2" r="2.3"/><path d="M7.1 9.2h1.8M2.6 8.6 3.7 5M13.4 8.6 12.3 5"/>',
});
// other spellings the story may use (compared lower-case, letters only)
const ICON_ALIAS = {
  card: 'keycard', torch: 'flashlight', paper: 'note', chart: 'clipboard', liftkey: 'key', wardkeys: 'keys',
  tempbadge: 'badge', blacklidcup: 'cup', blacklid: 'cup', bluetray: 'tray', biscuit: 'biscuits', mints: 'mint',
};
function iconName(icon) {
  const k = String(icon || '').toLowerCase().replace(/[^a-z]/g, '');
  return ICONS[k] ? k : (ICON_ALIAS[k] || '');
}

const KEYMAP = {
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  Enter: 'ok', NumpadEnter: 'ok', Space: 'space', Escape: 'back', Backspace: 'back',
  Tab: 'tab', KeyE: 'use', KeyP: 'pause', PageUp: 'pageup', PageDown: 'pagedown', Home: 'home', End: 'end',
};
const REPEATABLE = { up: 1, down: 1, left: 1, right: 1, pageup: 1, pagedown: 1, tab: 1 };

/* ------------------------------------------------------------ module state */

let R = null;                 // the #hud root; null until initHud
const D = {};                 // element references
const mods = { render: null, input: null, audio: null };   // optional neighbours, loaded lazily
const stack = [];             // open modal screens, top last
const gameTimers = [];        // freeze while paused
const realTimers = [];        // never freeze
const typers = [];            // active typewriters
const scr = {};               // screen descriptors by name
const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();
const wpOut = { x: 0, y: 0, behind: false, dist: 0 };

const S = {
  last: 0, lastUpdate: -1e9, raf: 0,
  visible: true,
  reticle: 'dot', prompt: null, promptKey: '',
  objective: null, objectiveSub: null,
  checklist: null,
  clock: null,
  stamina: 1, staminaShown: 1, staminaFull: 0,
  waypoint: null, wpLabel: '', wpMode: '', wpDist: -1, wpX: -1e9, wpY: -1e9,
  projector: null,
  note: null,
  ending: null,
  credits: null,
  card: null,
  flashTimer: null,
  menuBusyTimer: null,
  gestures: 0,
  saveDirty: false, saveTimer: null,
  padDir: '', padRepeat: 0, padHold: false, padDead: false,
  rotateT: 0,
  hold: 0,
  lastHover: 0,
  debugText: '',
};

/* ----------------------------------------------------------------- helpers */

function h(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function add(parent, ...kids) {
  for (const k of kids) if (k) parent.appendChild(k);
  return parent;
}
function svgIcon(name) {
  const span = h('span', 'dg-ico');
  span.innerHTML = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2"' +
    ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || ICONS.generic) + '</svg>';
  return span;
}
function sfx(name, volume = 1) {
  try { mods.audio?.play?.(name, { volume }); } catch { /* audio is optional */ }
}
function ui(action, extra) {
  events.emit('ui', extra ? { action, ...extra } : { action });
}
function hashStr(s) {
  let x = 2166136261;
  for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); }
  return x >>> 0;
}
function releasePointer() {
  try { if (document.pointerLockElement) document.exitPointerLock(); } catch { /* refused: fine */ }
}
function inputMode() {
  const m = mods.input?.input?.mode;
  if (m) return m;
  return G.isTouch ? 'touch' : 'mouse';
}

/** Timers. after(seconds, fn) freezes while paused; afterReal never does. Both return a handle for cancel(). */
function after(seconds, fn) { const t = { t: Math.max(0, seconds), fn, dead: false }; gameTimers.push(t); return t; }
function afterReal(seconds, fn) { const t = { t: Math.max(0, seconds), fn, dead: false }; realTimers.push(t); return t; }
function cancel(t) { if (t) t.dead = true; return null; }
function runTimers(list, dt) {
  for (let i = list.length - 1; i >= 0; i--) {
    const tm = list[i];
    if (tm.dead) { list.splice(i, 1); continue; }
    tm.t -= dt;
    if (tm.t <= 0) {
      list.splice(i, 1);
      tm.dead = true;
      try { tm.fn(); } catch (err) { console.error('[hud]', err); }
    }
  }
}

/** Typewriter: slot = { onEl, offEl }. The hidden remainder keeps the layout stable while typing. */
function typeInto(slot, text, cps) {
  slot.full = text; slot.n = 0; slot.acc = 0; slot.cps = cps;
  slot.onEl.textContent = '';
  slot.offEl.textContent = text;
  if (!typers.includes(slot)) typers.push(slot);
}
function typeDone(slot) {
  const i = typers.indexOf(slot);
  if (i >= 0) typers.splice(i, 1);
  if (slot.full != null) { slot.onEl.textContent = slot.full; slot.offEl.textContent = ''; }
}
function runTypers(dt) {
  for (let i = typers.length - 1; i >= 0; i--) {
    const s = typers[i];
    s.acc += dt * s.cps;
    const n = Math.min(s.full.length, s.acc | 0);
    if (n !== s.n) {
      s.n = n;
      s.onEl.textContent = s.full.slice(0, n);
      s.offEl.textContent = s.full.slice(n);
    }
    if (n >= s.full.length) typers.splice(i, 1);
  }
}

/* ------------------------------------------------------- scroller (custom) */

// Scrolling is done by hand (drag, wheel, keys, momentum) so it works under `touch-action: none`
// and whatever the touch-control layer does with touch events.
function makeScroller(extraClass) {
  const wrap = h('div', 'dg-scroll' + (extraClass ? ' ' + extraClass : ''));
  const view = h('div', 'dg-scroll__view');
  const bar = h('div', 'dg-scroll__bar');
  const thumb = h('i');
  const more = h('div', 'dg-scroll__more');
  add(bar, thumb);
  add(wrap, view, bar, more);

  let down = false, drag = false, startY = 0, startTop = 0, lastY = 0, lastT = 0, vel = 0, mom = 0, pid = -1;

  const max = () => Math.max(0, view.scrollHeight - view.clientHeight);
  function sync() {
    const m = max();
    const top = view.scrollTop;
    wrap.classList.toggle('can-scroll', m > 1);
    wrap.classList.toggle('at-top', top <= 1);
    wrap.classList.toggle('at-bottom', top >= m - 1);
    if (m > 1) {
      const ratio = view.clientHeight / view.scrollHeight;
      thumb.style.height = Math.max(8, ratio * 100) + '%';
      thumb.style.transform = 'translateY(' + ((top / m) * (1 / Math.max(0.08, ratio) - 1) * 100) + '%)';
    }
  }
  function set(y) { view.scrollTop = clamp(y, 0, max()); sync(); }
  function stopMomentum() { if (mom) { cancelAnimationFrame(mom); mom = 0; } }
  function momentum() {
    let prev = performance.now();
    const step = (now) => {
      const dt = Math.min(0.05, (now - prev) / 1000); prev = now;
      vel *= Math.exp(-4.5 * dt);
      const before = view.scrollTop;
      set(before + vel * dt);
      mom = (Math.abs(vel) > 12 && view.scrollTop !== before) ? requestAnimationFrame(step) : 0;
    };
    mom = requestAnimationFrame(step);
  }

  wrap.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.target.closest && e.target.closest('[data-noscroll]')) return;
    stopMomentum();
    down = true; drag = false; pid = e.pointerId;
    startY = lastY = e.clientY; startTop = view.scrollTop; lastT = performance.now(); vel = 0;
  });
  wrap.addEventListener('pointermove', (e) => {
    if (!down || e.pointerId !== pid) return;
    const dy = e.clientY - startY;
    if (!drag && Math.abs(dy) > 7 && max() > 1) {
      drag = true;
      wrap.classList.add('is-dragging');
      try { wrap.setPointerCapture(pid); } catch { /* ignore */ }
    }
    if (!drag) return;
    const now = performance.now();
    const dtm = Math.max(1, now - lastT);
    vel = vel * 0.6 + (-(e.clientY - lastY) / dtm * 1000) * 0.4;
    lastY = e.clientY; lastT = now;
    set(startTop - dy);
    e.preventDefault();
  });
  const end = (e) => {
    if (!down || (e && e.pointerId !== pid)) return;
    down = false;
    if (drag) {
      drag = false;
      wrap.classList.remove('is-dragging');
      try { wrap.releasePointerCapture(pid); } catch { /* ignore */ }
      wrap.dataset.dragged = String(performance.now());
      if (performance.now() - lastT < 80 && Math.abs(vel) > 60) momentum();
    }
  };
  wrap.addEventListener('pointerup', end);
  wrap.addEventListener('pointercancel', end);
  // A drag must not also "click" whatever was under the finger.
  wrap.addEventListener('click', (e) => {
    if (performance.now() - Number(wrap.dataset.dragged || 0) < 250) { e.stopPropagation(); e.preventDefault(); }
  }, true);
  wrap.addEventListener('wheel', (e) => {
    stopMomentum();
    set(view.scrollTop + (e.deltaMode === 1 ? e.deltaY * 28 : e.deltaY));
  }, { passive: true });

  return {
    el: wrap, view,
    refresh: sync,
    by(dy) { stopMomentum(); set(view.scrollTop + dy); },
    page(dir) { stopMomentum(); set(view.scrollTop + dir * Math.max(40, view.clientHeight * 0.8)); },
    to(y) { stopMomentum(); set(y); },
    toEnd() { stopMomentum(); set(max()); },
    atEnd() { return view.scrollTop >= max() - 1; },
    canScroll() { return max() > 1; },
    /** Scroll the least amount that brings `child` fully into view. */
    reveal(child) {
      if (!child || max() <= 1) return;
      const a = view.getBoundingClientRect();
      const b = child.getBoundingClientRect();
      const padY = 10;
      if (b.top < a.top + padY) set(view.scrollTop + (b.top - a.top - padY));
      else if (b.bottom > a.bottom - padY) set(view.scrollTop + (b.bottom - a.bottom + padY));
    },
  };
}

/* ---------------------------------------------------------- screen manager */

function makeScreen(name, el, opts = {}) {
  const s = {
    name, el, sel: null, openedAt: 0,
    back: opts.back || null,          // () => void     Escape / B
    onKey: opts.onKey || null,        // (action, e) => handled?
    initial: opts.initial || null,    // () => element to select first
    scroller: opts.scroller || null,
    horizontal: !!opts.horizontal,    // left/right move the selection
    onSelect: opts.onSelect || null,
  };
  el.classList.add('dg-screen');
  el.setAttribute('aria-hidden', 'true');
  el.dataset.ui = '';                 // input.js: clicks here are UI, not "the view"
  // One highlight shared by mouse, touch and keys. Only a mouse that really moved takes it:
  // browsers re-fire hover events when a screen changes under a resting cursor.
  el.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    if (e.clientX === S.mouseX && e.clientY === S.mouseY) return;
    S.mouseX = e.clientX; S.mouseY = e.clientY;
    const it = e.target.closest && e.target.closest('[data-nav]');
    if (it && it !== s.sel && el.contains(it) && !it.classList.contains('is-disabled')) select(s, it);
  });
  el.addEventListener('pointerdown', (e) => {
    const it = e.target.closest && e.target.closest('[data-nav]');
    if (it && it !== s.sel && el.contains(it) && !it.classList.contains('is-disabled')) select(s, it, true);
  });
  scr[name] = s;
  return s;
}
function itemsOf(s) {
  const out = [];
  const all = s.el.querySelectorAll('[data-nav]');
  for (let i = 0; i < all.length; i++) {
    const it = all[i];
    if (it.hidden || it.classList.contains('is-disabled') || it.offsetParent === null) continue;
    out.push(it);
  }
  return out;
}
function select(s, item, quiet) {
  if (s.sel && s.sel !== item) s.sel.classList.remove('is-sel');
  s.sel = item || null;
  if (!item) return;
  item.classList.add('is-sel');
  if (stack[stack.length - 1] === s) {
    try { item.focus({ preventScroll: true }); } catch { /* ignore */ }
  }
  if (s.scroller) s.scroller.reveal(item);
  if (s.onSelect) s.onSelect(item);
  if (!quiet) {
    const now = performance.now();
    if (now - S.lastHover > 60) { S.lastHover = now; sfx('ui_hover', 0.5); }
  }
}
function moveSel(s, dir) {
  const items = itemsOf(s);
  if (!items.length) return;
  let i = items.indexOf(s.sel);
  i = i < 0 ? (dir > 0 ? 0 : items.length - 1) : (i + dir + items.length) % items.length;
  select(s, items[i]);
}
function openScreen(s) {
  if (!s || stack.includes(s)) return;
  const prev = stack[stack.length - 1];
  stack.push(s);
  s.openedAt = performance.now();
  s.el.classList.add('is-open');
  s.el.classList.remove('is-under', 'is-dim');
  s.el.setAttribute('aria-hidden', 'false');
  // a confirm box leaves what is under it visible but dimmed; any other screen replaces it
  if (prev) prev.el.classList.add(s.name === 'confirm' ? 'is-dim' : 'is-under');
  S.padHold = true;
  if (s.scroller) { s.scroller.to(0); s.scroller.refresh(); }
  const items = itemsOf(s);
  const first = (s.initial && s.initial()) || items[0] || null;
  if (s.sel && s.sel !== first) s.sel.classList.remove('is-sel');
  select(s, first && items.includes(first) ? first : items[0] || null, true);
  syncModal();
}
function closeScreen(s) {
  if (!s) return;
  const i = stack.indexOf(s);
  if (i < 0) return;
  stack.splice(i, 1);
  s.el.classList.remove('is-open', 'is-under', 'is-dim');
  s.el.setAttribute('aria-hidden', 'true');
  const top = stack[stack.length - 1];
  if (top) {
    top.el.classList.remove('is-under', 'is-dim');
    S.padHold = true;
    const items = itemsOf(top);
    select(top, top.sel && items.includes(top.sel) ? top.sel : items[0] || null, true);
  } else if (document.activeElement && R.contains(document.activeElement)) {
    try { document.activeElement.blur(); } catch { /* ignore */ }
  }
  syncModal();
}
function isOpen(s) { return !!s && stack.includes(s); }
function syncModal() {
  const open = stack.length > 0;
  if (!R) return;
  if (R.classList.contains('has-modal') !== open) {
    R.classList.toggle('has-modal', open);
    events.emit('hud:modal', { open, screen: open ? stack[stack.length - 1].name : null });
  }
  R.classList.toggle('has-menu', isOpen(scr.menu));
  R.dataset.screen = open ? stack[stack.length - 1].name : '';
}

/** Keyboard / gamepad actions routed to the top screen. */
function act(action, e) {
  const s = stack[stack.length - 1];
  if (!s) return false;
  const fresh = performance.now() - s.openedAt < 260;   // the press that opened a screen must not also drive it
  if (fresh && (action === 'ok' || action === 'back' || action === 'use' || action === 'space' || action === 'pause')) return true;
  if (s.onKey && s.onKey(action, e)) return true;
  switch (action) {
    case 'up': moveSel(s, -1); return true;
    case 'down': moveSel(s, 1); return true;
    case 'tab': moveSel(s, e && e.shiftKey ? -1 : 1); return true;
    case 'left':
    case 'right': {
      const dir = action === 'left' ? -1 : 1;
      if (s.sel && s.sel._adjust) s.sel._adjust(dir);
      else if (s.horizontal) moveSel(s, dir);
      return true;
    }
    case 'ok':
    case 'space':
    case 'use':
      if (s.sel && !s.sel.classList.contains('is-disabled')) s.sel.click();
      return true;
    case 'back':
      if (s.back) { sfx('ui_click', 0.7); s.back(); }
      return true;
    case 'pageup': if (s.scroller) s.scroller.page(-1); return true;
    case 'pagedown': if (s.scroller) s.scroller.page(1); return true;
    default: return false;
  }
}
function onKeyDown(e) {
  if (!stack.length || e.ctrlKey || e.metaKey || e.altKey) return;
  const action = KEYMAP[e.code];
  if (!action) return;
  if (e.repeat && !REPEATABLE[action]) { e.preventDefault(); return; }
  if (act(action, e)) e.preventDefault();
}
function pollPad(dt) {
  if (!stack.length || S.padDead) return;
  let pads = null;
  try { pads = navigator.getGamepads ? navigator.getGamepads() : null; } catch { S.padDead = true; return; }
  if (!pads) return;
  let p = null;
  for (let i = 0; i < pads.length; i++) if (pads[i] && pads[i].connected) { p = pads[i]; break; }
  if (!p) return;
  const b = p.buttons, ax = p.axes;
  const on = (i) => !!(b[i] && b[i].pressed);
  const dir = (on(12) || ax[1] < -0.6) ? 'up' : (on(13) || ax[1] > 0.6) ? 'down'
    : (on(14) || ax[0] < -0.6) ? 'left' : (on(15) || ax[0] > 0.6) ? 'right'
      : on(0) ? 'ok' : on(1) ? 'back' : on(9) ? 'pause' : '';
  if (S.padHold) { if (!dir) S.padHold = false; S.padDir = dir; return; }
  if (dir !== S.padDir) {
    S.padDir = dir; S.padRepeat = 0.42;
    if (dir) act(dir, null);
  } else if (dir && REPEATABLE[dir]) {
    S.padRepeat -= dt;
    if (S.padRepeat <= 0) { S.padRepeat = 0.13; act(dir, null); }
  }
}

/* ------------------------------------------------------------ menu widgets */

function navItem(label, onClick, cls) {
  const b = h('div', 'dg-item' + (cls ? ' ' + cls : ''));
  b.setAttribute('role', 'button');
  b.tabIndex = 0;
  b.dataset.nav = '';
  add(b, h('i', 'dg-item__mark'), h('span', 'dg-item__label', label));
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    if (b.classList.contains('is-disabled')) return;
    sfx('ui_click');
    onClick(e);
  });
  return b;
}
function keycap(text, cls) { return h('kbd', 'dg-key' + (cls ? ' ' + cls : ''), text); }

function confirmBox({ title, text, yes = 'Yes', no = 'Cancel', danger = true }) {
  return new Promise((resolve) => {
    const s = scr.confirm;
    D.confirmTitle.textContent = title;
    D.confirmText.textContent = text || '';
    D.confirmYes.querySelector('.dg-item__label').textContent = yes;
    D.confirmNo.querySelector('.dg-item__label').textContent = no;
    D.confirmYes.classList.toggle('dg-item--danger', !!danger);
    if (s.resolve) { const r = s.resolve; s.resolve = null; r(false); }
    s.resolve = resolve;
    closeScreen(s);
    openScreen(s);
  });
}
function confirmDone(value) {
  const s = scr.confirm;
  const r = s.resolve;
  s.resolve = null;
  closeScreen(s);
  if (r) r(value);
}

/* -------------------------------------------------------------- build: HUD */

function buildGameLayer() {
  const g = D.game = h('div', 'dg-game');

  // top-left: objective + checklist
  const tl = D.tl = h('div', 'dg-tl');
  const obj = D.obj = h('div', 'dg-obj');
  D.objOn = h('span');
  D.objOff = h('span', 'dg-ghost');
  D.objText = add(h('div', 'dg-obj__text'), D.objOn, D.objOff);
  D.objSub = h('div', 'dg-obj__sub');
  add(obj, h('i', 'dg-obj__mark'), D.objText, D.objSub);
  S.objSlot = { onEl: D.objOn, offEl: D.objOff };
  const check = D.check = h('div', 'dg-check');
  D.checkTitle = h('span', 'dg-check__title', 'Shift tasks');
  D.checkCount = h('span', 'dg-check__count');
  D.checkList = h('ul', 'dg-check__list');
  add(check, h('i', 'dg-check__clip'), add(h('div', 'dg-check__head'), D.checkTitle, D.checkCount), D.checkList);
  add(tl, obj, check);

  // top-right: clock. Held items sit bottom-left (touch: under the clock, the thumbs own the bottom corners)
  const tr = D.tr = h('div', 'dg-tr');
  D.clock = h('div', 'dg-clock');
  D.clockH = h('span');
  D.clockC = h('span', 'dg-clock__colon', ':');
  D.clockM = h('span');
  add(D.clock, D.clockH, D.clockC, D.clockM);
  D.items = h('ul', 'dg-items');
  add(tr, D.clock);

  D.reticle = h('div', 'dg-reticle');
  D.reticle.dataset.mode = 'dot';
  add(D.reticle, h('b', 'dg-reticle__hold'), h('i'));

  D.prompt = h('div', 'dg-prompt');
  D.promptKey = keycap('E');
  D.promptText = h('span', 'dg-prompt__text');
  add(D.prompt, D.promptKey, D.promptText);

  D.stamina = add(h('div', 'dg-stamina'), D.staminaFill = h('i'));

  D.way = h('div', 'dg-way');
  D.wayArrow = h('i', 'dg-way__arrow');
  D.wayMark = h('i', 'dg-way__mark');
  D.wayLabel = h('span', 'dg-way__label');
  D.wayDist = h('span', 'dg-way__dist');
  add(D.way, D.wayArrow, D.wayMark, add(h('div', 'dg-way__text'), D.wayLabel, D.wayDist));

  add(g, tl, tr, D.items, D.way, D.reticle, D.prompt, D.stamina);

  D.toasts = h('div', 'dg-toasts');

  // subtitles: a thought line above a spoken line
  D.subs = h('div', 'dg-subs');
  S.thought = makeLine('dg-line dg-line--thought', false);
  S.sub = makeLine('dg-line dg-line--speech', true);
  add(D.subs, S.thought.el, S.sub.el);

  D.flash = add(h('div', 'dg-flash'), D.flashText = h('span'));

  D.card = h('div', 'dg-card');
  D.cardBig = h('div', 'dg-card__big');
  D.cardRule = h('i', 'dg-card__rule');
  D.cardOn = h('span');
  D.cardOff = h('span', 'dg-ghost');
  D.cardSmall = add(h('div', 'dg-card__small'), D.cardOn, D.cardOff);
  S.cardSlot = { onEl: D.cardOn, offEl: D.cardOff };
  add(D.card, add(h('div', 'dg-card__inner'), D.cardBig, D.cardRule, D.cardSmall));

  D.debug = h('div', 'dg-debug');

  D.rotate = h('div', 'dg-rotate');
  add(D.rotate, h('i', 'dg-rotate__ico'), h('span', null, 'Rotate your phone for the full view'));
}

function makeLine(cls, withName) {
  const el = h('div', cls);
  const name = withName ? h('div', 'dg-line__name') : null;
  const onEl = h('span');
  const offEl = h('span', 'dg-ghost');
  add(el, name, add(h('div', 'dg-line__text'), onEl, offEl));
  el.classList.add('is-gone');
  return { el, name, onEl, offEl, timer: null, gone: null, resolve: null };
}

/* ------------------------------------------------------------- build: menu */

function buildMenu() {
  const m = D.menu = h('div', 'dg-menu');
  const inner = h('div', 'dg-menu__inner');

  // logo lockup: the title lit from the side by a door left ajar
  const logo = h('div', 'dg-logo');
  const title = h('h1', 'dg-title');
  title.setAttribute('aria-label', TITLE);
  const words = TITLE.split(' ');
  const l1 = h('span', 'dg-title__l', words.slice(0, 2).join(' '));
  const l2 = h('span', 'dg-title__l', words.slice(2).join(' '));
  l1.dataset.text = l1.textContent;
  l2.dataset.text = l2.textContent;
  l1.setAttribute('aria-hidden', 'true');
  l2.setAttribute('aria-hidden', 'true');
  add(title, l1, l2);
  const door = h('div', 'dg-door');
  door.setAttribute('aria-hidden', 'true');
  add(door, h('i', 'dg-door__leaf'), h('i', 'dg-door__light'), h('i', 'dg-door__spill'));
  add(logo, add(h('div', 'dg-logo__mark'), title, door), h('p', 'dg-tagline', 'You work nights. There is one rule.'));

  const list = D.menuList = h('nav', 'dg-menu__list');
  // The spec's title screen says "Clock in": it continues the week if there is one, otherwise starts it.
  D.miContinue = navItem('Clock in', () => menuGo('continue'));
  D.miContinueNote = h('span', 'dg-item__note');
  D.miContinue.appendChild(D.miContinueNote);
  D.miNew = navItem('Clock in', onNewGame);
  D.miSettings = navItem('Settings', () => openSettings());
  D.miHow = navItem('How to play', () => openHowTo());
  D.miCredits = navItem('Credits', () => { hud.showCredits(); });
  add(list, D.miContinue, D.miNew, D.miSettings, D.miHow, D.miCredits);

  const foot = h('div', 'dg-menu__foot');
  D.menuEndings = h('div', 'dg-menu__endings');
  D.menuHint = h('div', 'dg-menu__hint');
  add(foot, D.menuEndings, D.menuHint);

  add(inner, logo, list);
  add(m, h('i', 'dg-menu__scan'), inner, foot);
  makeScreen('menu', m, { initial: () => (D.miContinue.hidden ? D.miNew : D.miContinue) });
}

function menuGo(action) {
  D.menu.classList.add('is-busy');
  cancel(S.menuBusyTimer);
  S.menuBusyTimer = afterReal(5, () => D.menu.classList.remove('is-busy'));   // safety: never stay locked
  ui(action);
}
async function onNewGame() {
  if (!D.miContinue.hidden) {
    const ok = await confirmBox({ title: 'Start over?', text: 'You will go back to Monday night. The week so far will be lost.', yes: 'Start over', no: 'Cancel' });
    if (!ok) return;
  }
  menuGo('start');
}

function buildPause() {
  const p = D.pause = h('div', 'dg-pause');
  const inner = h('div', 'dg-pause__inner');
  D.pauseSub = h('div', 'dg-pause__sub');
  D.pauseTask = h('div', 'dg-pause__task');
  D.pauseTaskText = h('div', 'dg-pause__tasktext');
  add(D.pauseTask, h('div', 'dg-pause__tasklabel', 'Current task'), D.pauseTaskText);
  const list = h('nav', 'dg-pause__list');
  D.piResume = navItem('Resume', () => ui('resume'));
  add(list,
    D.piResume,
    navItem('Settings', () => openSettings()),
    navItem('Controls', () => openHowTo()),
    navItem('Restart night', async () => {
      if (await confirmBox({ title: 'Restart the night?', text: 'You will start this shift again from the beginning.', yes: 'Restart', no: 'Cancel' })) ui('restart');
    }),
    navItem('Quit to menu', async () => {
      if (await confirmBox({ title: 'Quit to the menu?', text: 'Anything since your last checkpoint will be lost.', yes: 'Quit', no: 'Cancel' })) ui('quit');
    }));
  add(inner, add(h('div', 'dg-pause__head'), h('h2', 'dg-h', 'Paused'), D.pauseSub), list, D.pauseTask);
  add(p, inner);
  makeScreen('pause', p, {
    back: () => ui('resume'),
    initial: () => D.piResume,
    onKey: (action) => { if (action === 'pause') { ui('resume'); return true; } return false; },
  });
}

function buildConfirm() {
  const c = D.confirm = h('div', 'dg-confirm');
  const box = h('div', 'dg-confirm__box');
  D.confirmTitle = h('h3', 'dg-confirm__title');
  D.confirmText = h('p', 'dg-confirm__text');
  D.confirmNo = navItem('Cancel', () => confirmDone(false), 'dg-item--inline');
  D.confirmYes = navItem('Yes', () => confirmDone(true), 'dg-item--inline');
  add(box, D.confirmTitle, D.confirmText, add(h('div', 'dg-confirm__btns'), D.confirmNo, D.confirmYes));
  add(c, box);
  c.addEventListener('click', (e) => { if (e.target === c) confirmDone(false); });
  makeScreen('confirm', c, { back: () => confirmDone(false), horizontal: true, initial: () => D.confirmNo });
}

/* --------------------------------------------------------- build: settings */

const settingRows = [];

function panelShell(name, titleText, onBack) {
  const p = h('div', 'dg-panel dg-panel--' + name);
  const inner = h('div', 'dg-panel__inner');
  const head = h('div', 'dg-panel__head');
  const back = navItem('Back', onBack, 'dg-item--back');
  add(head, h('h2', 'dg-h', titleText), back);
  const sc = makeScroller('dg-panel__scroll');
  const foot = h('div', 'dg-panel__foot');
  add(inner, head, sc.el, foot);
  add(p, inner);
  return { el: p, head, back, sc, body: sc.view, foot };
}

function rowBase(key, label, hint) {
  const el = h('div', 'dg-row');
  el.dataset.nav = '';
  el.dataset.key = key;
  el.tabIndex = 0;
  const ctl = h('div', 'dg-row__ctl');
  add(el, h('i', 'dg-item__mark'), h('div', 'dg-row__label', label), ctl);
  const row = { key, el, ctl, hint, paint: () => {} };
  settingRows.push(row);
  return row;
}
function queueSave(now) {
  S.saveDirty = true;
  if (now) flushSave();
  else if (!S.saveTimer) S.saveTimer = afterReal(0.09, flushSave);
}
function flushSave() {
  S.saveTimer = cancel(S.saveTimer);
  if (!S.saveDirty) return;
  S.saveDirty = false;
  saveSettings();          // emits 'settings' → our own listener repaints + applies classes
}
function sliderRow(key, label, min, max, step, fmt, hint) {
  const row = rowBase(key, label, hint);
  const track = h('div', 'dg-slider');
  track.dataset.noscroll = '';
  const val = h('span', 'dg-row__val');
  add(track, h('i', 'dg-slider__fill'), h('i', 'dg-slider__knob'));
  add(row.ctl, track, val);
  row.el.setAttribute('role', 'slider');
  row.el.setAttribute('aria-label', label);
  row.el.setAttribute('aria-valuemin', String(min));
  row.el.setAttribute('aria-valuemax', String(max));
  row.paint = () => {
    const v = clamp(Number(G.settings[key]) || 0, min, max);
    track.style.setProperty('--p', String((v - min) / (max - min)));
    val.textContent = fmt(v);
    row.el.setAttribute('aria-valuenow', String(v));
  };
  const set = (v, commit) => {
    v = clamp(Math.round(v / step) * step, min, max);
    v = Number(v.toFixed(3));
    if (v !== G.settings[key]) { G.settings[key] = v; row.paint(); queueSave(false); }
    if (commit) queueSave(true);
    if (key === 'brightness') peek(1.2);
  };
  let dragging = false;
  const fromX = (x) => {
    const r = track.getBoundingClientRect();
    const pad = 9;   // half the knob, so the ends are reachable
    set(min + clamp01((x - r.left - pad) / Math.max(1, r.width - pad * 2)) * (max - min), false);
  };
  track.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    dragging = true;
    try { track.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    fromX(e.clientX);
    e.preventDefault();
  });
  track.addEventListener('pointermove', (e) => { if (dragging) { fromX(e.clientX); e.preventDefault(); } });
  const up = () => { if (dragging) { dragging = false; queueSave(true); sfx('ui_click', 0.6); } };
  track.addEventListener('pointerup', up);
  track.addEventListener('pointercancel', up);
  row.el._adjust = (dir) => { set(G.settings[key] + dir * step, true); sfx('ui_hover', 0.5); };
  return row;
}
/** Brightness is judged against the scene: while it changes, the menus get out of the way. */
function peek(seconds) {
  R.classList.add('is-peek');
  cancel(S.peekTimer);
  S.peekTimer = afterReal(seconds, () => { S.peekTimer = null; R.classList.remove('is-peek'); });
}
function toggleRow(key, label, hint, get, setv) {
  const row = rowBase(key, label, hint);
  const sw = h('div', 'dg-switch');
  add(sw, h('span', 'dg-switch__off', 'Off'), h('i', 'dg-switch__dot'), h('span', 'dg-switch__on', 'On'));
  add(row.ctl, sw);
  row.el.setAttribute('role', 'switch');
  row.el.setAttribute('aria-label', label);
  const read = get || (() => !!G.settings[key]);
  const write = setv || ((v) => { G.settings[key] = v; queueSave(true); });
  row.paint = () => {
    const v = !!read();
    sw.classList.toggle('is-on', v);
    row.el.setAttribute('aria-checked', String(v));
  };
  row.el.addEventListener('click', () => { sfx('ui_click'); write(!read()); row.paint(); });
  row.el._adjust = (dir) => { const want = dir > 0; if (want !== !!read()) { sfx('ui_click'); write(want); row.paint(); } };
  return row;
}
function choiceRow(key, label, options, hint) {
  const row = rowBase(key, label, hint);
  const seg = h('div', 'dg-seg');
  seg.dataset.noscroll = '';
  const btns = options.map(([value, text]) => {
    const b = h('span', 'dg-seg__opt', text);
    b.addEventListener('click', (e) => { e.stopPropagation(); pick(value); });
    seg.appendChild(b);
    return { value, b };
  });
  add(row.ctl, seg);
  row.el.setAttribute('aria-label', label);
  const pick = (value) => {
    if (G.settings[key] === value) return;
    sfx('ui_click');
    G.settings[key] = value;
    row.paint();
    queueSave(true);
  };
  row.paint = () => { for (const o of btns) o.b.classList.toggle('is-on', o.value === G.settings[key]); };
  const cycle = (dir, wrap) => {
    let i = options.findIndex(([v]) => v === G.settings[key]);
    if (i < 0) i = 0;
    i = wrap ? (i + dir + options.length) % options.length : clamp(i + dir, 0, options.length - 1);
    pick(options[i][0]);
  };
  row.el.addEventListener('click', () => cycle(1, true));
  row.el._adjust = (dir) => cycle(dir, false);
  return row;
}

function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
function fsSupported() {
  const d = document.documentElement;
  return !!(d.requestFullscreen || d.webkitRequestFullscreen) && document.fullscreenEnabled !== false;
}
function setFullscreen(on) {
  try {
    if (on) {
      const d = document.documentElement;
      const p = d.requestFullscreen ? d.requestFullscreen({ navigationUI: 'hide' }) : d.webkitRequestFullscreen();
      if (p && p.catch) p.catch(() => hud.toast('Fullscreen is not available here.'));
    } else if (fsElement()) {
      const p = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
      if (p && p.catch) p.catch(() => {});
    }
  } catch { hud.toast('Fullscreen is not available here.'); }
}

function buildSettings() {
  const p = panelShell('settings', 'Settings', () => closeSettings());
  D.settings = p.el;
  const pct = (v) => Math.round(v * 100) + '%';
  const rows = [
    choiceRow('quality', 'Graphics', [['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']],
      'Auto chooses for this device. Lower it if the game stutters.'),
    sliderRow('brightness', 'Brightness', 0.7, 1.6, 0.05, pct,
      'Raise it only until you can make out the corridor. The dark should stay dark.'),
    sliderRow('volume', 'Volume', 0, 1, 0.05, pct, 'Master volume. Headphones are recommended.'),
    sliderRow('subtitleSize', 'Subtitle size', 0.85, 1.5, 0.05, pct, 'Subtitles will be this size.'),
    sliderRow('sensitivity', 'Look sensitivity', 0.3, 2.5, 0.1, (v) => v.toFixed(1) + '\u00d7', 'How fast the view turns.'),
    toggleRow('invertY', 'Invert look', 'Push up to look down.'),
    toggleRow('headBob', 'Head bob', 'Camera sway while you walk. Turn it off if it makes you queasy.'),
    toggleRow('reduceFlashes', 'Reduce flashes', 'Softens lightning, flicker and the blackout.'),
    toggleRow('waypoints', 'Waypoint diamonds', 'Small markers with a distance for places you are needed.'),
    ('vibrate' in navigator || G.isTouch) ? toggleRow('vibration', 'Vibration', 'A pulse in the hand at certain moments, on phones that support it.') : null,
    toggleRow('leftHanded', 'Left-handed touch', 'Swaps the touch joystick and the buttons.'),
  ].filter((r) => {
    if (!r) return false;
    if (r.key in G.settings) return true;
    settingRows.splice(settingRows.indexOf(r), 1);       // core does not know this setting: leave it out
    return false;
  });
  if (fsSupported()) {
    rows.push(toggleRow('fullscreen', 'Fullscreen', 'Fill the whole screen.', () => !!fsElement(), (v) => setFullscreen(v)));
  }
  for (const r of rows) p.body.appendChild(r.el);
  const reset = navItem('Restore defaults', () => {
    for (const k of Object.keys(DEFAULTS)) if (k in G.settings) G.settings[k] = DEFAULTS[k];
    queueSave(true);
    hud.toast('Settings restored.');
  }, 'dg-item--small');
  p.body.appendChild(reset);
  D.settingsHint = h('div', 'dg-panel__hint');
  p.foot.appendChild(D.settingsHint);
  const s = makeScreen('settings', p.el, {
    back: () => closeSettings(),
    scroller: p.sc,
    initial: () => rows[0].el,
    onSelect: (item) => {
      const row = settingRows.find((r) => r.el === item);
      D.settingsHint.textContent = row && row.hint ? row.hint : '';
      D.settingsHint.classList.toggle('is-sample', !!row && row.key === 'subtitleSize');
    },
  });
  s.sc = p.sc;
}
function paintSettings() {
  for (const r of settingRows) r.paint();
  if (!R) return;
  R.classList.toggle('is-left', !!G.settings.leftHanded);
  R.classList.toggle('is-calm', !!G.settings.reduceFlashes);
  R.style.setProperty('--sub', String(clamp(Number(G.settings.subtitleSize) || 1, 0.7, 1.6)));
}
function openSettings() {
  paintSettings();
  openScreen(scr.settings);
  scr.settings.sc.refresh();
}
function closeSettings() {
  flushSave();
  closeScreen(scr.settings);
}

/* ------------------------------------------------------ build: how to play */

function controlGroup(titleText, rows, note) {
  const g = h('section', 'dg-how__group');
  g.appendChild(h('h3', 'dg-how__title', titleText));
  const table = h('div', 'dg-how__rows');
  for (const [keys, text] of rows) {
    const k = h('div', 'dg-how__keys');
    for (const part of keys) {
      if (typeof part === 'string') k.appendChild(keycap(part));
      else k.appendChild(h('span', 'dg-how__' + part.t, part.s));
    }
    add(table, k, h('div', 'dg-how__what', text));
  }
  g.appendChild(table);
  if (note) g.appendChild(h('p', 'dg-how__note', note));
  return g;
}
function buildHowTo() {
  const p = panelShell('how', 'How to play', () => closeScreen(scr.how));
  D.how = p.el;
  const or = { t: 'or', s: 'or' };
  const zone = (s) => ({ t: 'zone', s });

  const intro = h('section', 'dg-how__intro');
  add(intro,
    h('p', null, 'You work the night shift at the hospital. Clock in, do your rounds, clock out.'),
    h('p', 'dg-how__rule', 'There is one rule.'));

  const desk = controlGroup('Keyboard and mouse', [
    [['W', 'A', 'S', 'D'], 'Walk. The up and down arrows also walk.'],
    [[zone('Mouse')], 'Look around. Click the view once to capture the mouse.'],
    [['E', or, zone('Left click')], 'Use what you are looking at: doors, switches, papers.'],
    [['F'], 'Torch.'],
    [['Shift'], 'Hold to run. You tire quickly.'],
    [['C'], 'Crouch.'],
    [['Esc', or, 'P'], 'Pause.'],
  ], 'If the mouse cannot be captured, hold the mouse button and drag to look, or turn with the left and right arrows.');

  const touch = controlGroup('Touch', [
    [[zone('Left side')], 'Put your thumb down anywhere: a stick appears. Push it to the edge to run.'],
    [[zone('Everywhere else')], 'Drag to look around.'],
    [[zone('Big button')], 'Use what you are looking at. It shows what it will do.'],
    [[zone('Small buttons')], 'Torch, and run.'],
    [[zone('Top corner')], 'Pause.'],
  ], 'Left-handed? Swap the sides in Settings.');

  const pad = controlGroup('Gamepad', [
    [[zone('Left stick')], 'Walk.'],
    [[zone('Right stick')], 'Look around.'],
    [['A'], 'Use.'],
    [['Y'], 'Torch.'],
    [['LT', or, 'L3'], 'Run.'],
    [['Start'], 'Pause.'],
  ]);

  const tips = h('section', 'dg-how__group dg-how__tips');
  add(tips, h('h3', 'dg-how__title', 'On shift'),
    add(h('ul', 'dg-how__list'),
      h('li', null, 'Your task is in the top corner.'),
      h('li', null, 'Lamps above the doors show where you\'re needed.'),
      h('li', null, 'When something can be used, the dot in the middle of the screen opens up. Some things you hold.'),
      h('li', null, 'Read what you find.'),
      h('li', null, 'Wear headphones. Listen.')));

  const grid = h('div', 'dg-how__grid');
  const last = add(h('div', 'dg-how__stack'), pad, tips);
  if (G.isTouch) add(grid, touch, desk, last);
  else add(grid, desk, touch, last);
  add(p.body, intro, grid);
  const s = makeScreen('how', p.el, {
    back: () => closeScreen(scr.how),
    scroller: p.sc,
    onKey: (action) => {
      if (action === 'up') { p.sc.by(-70); return true; }
      if (action === 'down') { p.sc.by(70); return true; }
      if (action === 'space') { p.sc.page(1); return true; }
      if (action === 'home') { p.sc.to(0); return true; }
      if (action === 'end') { p.sc.toEnd(); return true; }
      return false;
    },
  });
  s.sc = p.sc;
}
function openHowTo() {
  openScreen(scr.how);
  scr.how.sc.refresh();
}

/* ------------------------------------------------------------ build: notes */

const KV_RE = /^([A-Za-z][A-Za-z0-9 .\/#&'-]{0,22}):[ \t]+(\S.*)$/;
const LOG_RE = /^\[?(\d{1,2}[:.]\d{2})\]?\s*[-\u2013\u2014|]?\s*(.*)$/;
const INLINE_RE = /(\[\[.+?\]\]|\{\{.+?\}\}|~[^~\s][^~]*~|\*[^*\s][^*]*\*)/g;

/** Inline markup: *underlined*, ~struck~, {{handwritten}}, [[redacted]]. Everything else is plain text. */
function inlineInto(parent, text) {
  const parts = String(text).split(INLINE_RE);
  for (const part of parts) {
    if (!part) continue;
    let cls = null, inner = part;
    if (part.length > 4 && part.startsWith('[[') && part.endsWith(']]')) { cls = 'dg-n-redact'; inner = part.slice(2, -2); }
    else if (part.length > 4 && part.startsWith('{{') && part.endsWith('}}')) { cls = 'dg-n-hand'; inner = part.slice(2, -2); }
    else if (part.length > 2 && part.startsWith('~') && part.endsWith('~')) { cls = 'dg-n-strike'; inner = part.slice(1, -1); }
    else if (part.length > 2 && part.startsWith('*') && part.endsWith('*')) { cls = 'dg-n-em'; inner = part.slice(1, -1); }
    if (cls) parent.appendChild(h('span', cls, inner));
    else parent.appendChild(document.createTextNode(part));
  }
  return parent;
}

/**
 * Body markup, one construct per line:
 *   "# Heading"   "> handwritten margin note"   "---" rule   "[ ] task" / "[x] task"   "" blank line
 *   chart/memo:  "Label: value" becomes a form row.     log: "02:14 text" gets a time column.
 */
function renderNoteBody(root, body, style) {
  root.textContent = '';
  const text = Array.isArray(body) ? body.join('\n') : String(body == null ? '' : body);
  const lines = text.replace(/\r/g, '').split('\n');
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '');
    if (!line.trim()) { root.appendChild(h('div', 'dg-n-gap')); continue; }
    if (style === 'terminal') { root.appendChild(h('p', 'dg-n-p', line)); continue; }   // verbatim: no markup on a screen
    if (/^-{3,}$/.test(line.trim())) { root.appendChild(h('hr', 'dg-n-rule')); continue; }
    if (line.startsWith('# ')) { root.appendChild(inlineInto(h('h4', 'dg-n-h'), line.slice(2))); continue; }
    if (line.startsWith('> ')) { root.appendChild(inlineInto(h('p', 'dg-n-scrawl'), line.slice(2))); continue; }
    const box = /^\[( |x|X)\]\s+(.*)$/.exec(line);
    if (box) {
      const p = h('p', 'dg-n-box' + (box[1] === ' ' ? '' : ' is-done'));
      add(p, h('i', 'dg-n-box__b'), inlineInto(h('span'), box[2]));
      root.appendChild(p);
      continue;
    }
    if (style === 'log') {
      const m = LOG_RE.exec(line);
      if (m) {
        const p = h('p', 'dg-n-log');
        add(p, h('span', 'dg-n-log__t', m[1].replace('.', ':')), inlineInto(h('span', 'dg-n-log__x'), m[2]));
        root.appendChild(p);
        continue;
      }
    }
    if (style === 'chart' || style === 'memo') {
      const m = KV_RE.exec(line);
      if (m) {
        const p = h('p', 'dg-n-kv');
        add(p, h('span', 'dg-n-kv__k', m[1]), inlineInto(h('span', 'dg-n-kv__v'), m[2]));
        root.appendChild(p);
        continue;
      }
    }
    root.appendChild(inlineInto(h('p', 'dg-n-p'), line));
  }
}

function buildNote() {
  const n = D.note = h('div', 'dg-note');
  const sheet = D.noteSheet = h('div', 'dg-note__sheet');
  D.noteKind = h('div', 'dg-note__kind');
  D.noteTitle = h('h3', 'dg-note__title');
  D.noteSub = h('div', 'dg-note__sub');
  const sc = makeScroller('dg-note__scroll');
  D.noteBody = h('div', 'dg-note__body');
  sc.view.appendChild(D.noteBody);
  add(sheet, h('i', 'dg-note__clip'), add(h('div', 'dg-note__head'), D.noteKind, D.noteTitle, D.noteSub), sc.el,
    h('i', 'dg-note__tray'));
  D.noteClose = h('div', 'dg-note__close');
  D.noteClose.setAttribute('role', 'button');
  D.noteClose.setAttribute('aria-label', 'Close');
  add(D.noteClose, h('i', 'dg-x'), h('span', null, 'Close'));
  D.noteHint = h('div', 'dg-note__hint');
  add(n, sheet, D.noteClose, D.noteHint);

  // Tap outside the sheet or on the close button; taps on the sheet are for scrolling.
  n.addEventListener('click', (e) => {
    if (e.target === n || (e.target.closest && e.target.closest('.dg-note__close'))) tryCloseNote();
    else if (n.dataset.style === 'terminal') tryCloseNote();      // "[TAP TO CLOSE]": anywhere on the screen
  });
  const s = makeScreen('note', n, {
    back: () => tryCloseNote(),
    scroller: sc,
    onKey: (action) => {
      switch (action) {
        case 'up': sc.by(-64); return true;
        case 'down': sc.by(64); return true;
        case 'space': case 'pagedown': if (sc.canScroll() && !sc.atEnd()) sc.page(1); else if (action === 'space') tryCloseNote(); return true;
        case 'pageup': sc.page(-1); return true;
        case 'home': sc.to(0); return true;
        case 'end': sc.toEnd(); return true;
        case 'ok': case 'use': tryCloseNote(); return true;
        case 'left': case 'right': case 'tab': return true;
        default: return false;
      }
    },
  });
  s.sc = sc;
}
function tryCloseNote() {
  if (!S.note) return;
  if (performance.now() - S.note.openedAt < 320) return;   // the press that opened it
  hud.closeNote();
}
// While the pointer is locked, clicks never reach the note: any click then means "close".
function onLockedMouseDown() {
  if (S.note && document.pointerLockElement) tryCloseNote();
}

/* ------------------------------------------------- build: ending + credits */

function buildEnding() {
  const e = D.ending = h('div', 'dg-ending');
  const inner = h('div', 'dg-ending__inner');
  D.endSub = h('div', 'dg-ending__sub');
  D.endTitle = h('h2', 'dg-ending__title');
  D.endLines = h('div', 'dg-ending__lines');
  D.endBtns = h('div', 'dg-ending__btns');
  add(inner, h('i', 'dg-ending__sliver'), D.endSub, D.endTitle, h('i', 'dg-ending__rule'), D.endLines, D.endBtns);
  add(e, inner);
  e.addEventListener('click', () => endingSkip());
  makeScreen('ending', e, {
    horizontal: true,
    onKey: (action) => {
      if (S.ending && !S.ending.ready) {
        if (action === 'ok' || action === 'space' || action === 'use' || action === 'back') endingSkip();
        return true;
      }
      if (action === 'up') { moveSel(scr.ending, -1); return true; }
      if (action === 'down') { moveSel(scr.ending, 1); return true; }
      return false;
    },
  });

  const c = D.credits = h('div', 'dg-credits');
  D.creditsRoll = h('div', 'dg-credits__roll');
  D.creditsSkip = h('div', 'dg-credits__skip');
  add(c, D.creditsRoll, D.creditsSkip);
  c.addEventListener('click', () => creditsDone());
  D.creditsRoll.addEventListener('animationend', (ev) => { if (ev.target === D.creditsRoll) creditsDone(true); });
  makeScreen('credits', c, {
    back: () => creditsDone(),
    onKey: (action) => { if (action === 'ok' || action === 'space' || action === 'use' || action === 'back') creditsDone(); return true; },
  });
}
function endingSkip() {
  const en = S.ending;
  if (!en || en.ready) return;
  if (performance.now() - en.openedAt < 500) return;
  for (const t of en.timers) cancel(t);
  en.timers.length = 0;
  D.endTitle.classList.add('is-on');
  D.endSub.classList.add('is-on');
  for (const p of D.endLines.children) p.classList.add('is-on');
  endingReady();
}
function endingReady() {
  const en = S.ending;
  if (!en || en.ready) return;
  en.ready = true;
  D.ending.classList.add('is-ready');
  const items = itemsOf(scr.ending);
  if (stack[stack.length - 1] === scr.ending) select(scr.ending, items[0] || null, true);
}
function creditsDone(natural) {
  const c = S.credits;
  if (!c) return;
  if (!natural && performance.now() - c.openedAt < 700) return;
  S.credits = null;
  D.credits.classList.remove('is-rolling');
  closeScreen(scr.credits);
  c.resolve();
}

/* --------------------------------------------------------------- lifecycle */

/** Build the UI inside `root` (default #hud), set G.hud and return the api. Safe to call twice. */
export function initHud(root) {
  if (R) return hud;
  R = root || document.getElementById('hud');
  if (!R) {
    R = h('div');
    R.id = 'hud';
    document.body.appendChild(R);
  }
  R.classList.add('dg-hud');
  R.classList.toggle('is-touch', !!G.isTouch);
  R.classList.toggle('is-debug', !!G.debug);
  R.dataset.state = G.state;

  buildGameLayer();
  buildNote();
  buildEnding();
  buildMenu();
  buildPause();
  buildSettings();
  buildHowTo();
  buildConfirm();

  // paint order = DOM order
  add(R, D.game, D.toasts, D.subs, D.card, D.flash, D.note, D.ending, D.credits, D.menu, D.pause,
    D.settings, D.how, D.confirm, D.rotate, D.debug);

  hud.settingsPanel.el = D.settings;
  paintSettings();

  events.on('state', onState);
  events.on('settings', () => paintSettings());
  window.addEventListener('keydown', onKeyDown);
  document.addEventListener('mousedown', onLockedMouseDown, true);
  document.addEventListener('fullscreenchange', paintSettings);
  document.addEventListener('webkitfullscreenchange', paintSettings);
  window.addEventListener('resize', onResize);

  // First real user gesture → main.js unlocks audio. Only activation-grade events count.
  const gesture = () => {
    if (S.gestures >= 3) return;
    S.gestures++;
    ui('gesture', { first: S.gestures === 1 });
  };
  for (const type of ['pointerup', 'touchend', 'mousedown', 'click', 'keydown']) {
    window.addEventListener(type, gesture, { capture: true, passive: true });
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (G.state === 'playing') ui('pause', { reason: 'hidden' });
    } else {
      S.gestures = 0;   // the browser may have suspended audio: forward the next gesture again
    }
  });

  // Optional neighbours. Missing files are fine (the HUD degrades), so these are dynamic.
  const grab = (key, path) => {
    import(path).then((m) => { if (!mods[key]) mods[key] = m; }).catch(() => {});
  };
  grab('render', './render.js');
  grab('input', './input.js');
  grab('audio', './audio.js');

  S.last = performance.now();
  const watchdog = () => {
    S.raf = requestAnimationFrame(watchdog);
    if (performance.now() - S.lastUpdate > 250) tick();
  };
  S.raf = requestAnimationFrame(watchdog);

  G.hud = hud;
  return hud;
}

function onState({ state, prev }) {
  if (!R) return;
  R.dataset.state = state;
  if (prev === 'paused' && state !== 'paused' && isOpen(scr.pause)) hud.hidePause();
  if ((state === 'playing' || state === 'cutscene') && isOpen(scr.menu)) hud.hideMenu();
  if (state !== 'playing') S.rotateT = 0;
  D.rotate.classList.remove('is-quiet');
}
function onResize() {
  for (const s of stack) if (s.scroller) s.scroller.refresh();
  S.wpMode = '';
}

function tick() {
  const now = performance.now();
  let dt = (now - S.last) / 1000;
  S.last = now;
  if (dt > 0.1) dt = 0.1; else if (dt < 0) dt = 0;
  runTimers(realTimers, dt);
  if (G.state !== 'paused') {
    runTimers(gameTimers, dt);
    if (typers.length) runTypers(dt);
  }
  updateStamina(dt);
  updateWaypoint();
  if (stack.length) pollPad(dt);
  if (G.isTouch && G.state === 'playing' && S.rotateT < 8) {
    S.rotateT += dt;
    if (S.rotateT >= 8) D.rotate.classList.add('is-quiet');
  }
}

/* ------------------------------------------------------------ api: screens */

/**
 * Main menu: "Clock in" (ui start, or ui continue when canContinue), "Start over" (only with a save; asks, then ui start),
 * Settings, How to play, and Credits once `endings` is not empty. Optional `night` (1..5) names the day to continue
 * (default: read from the save); optional `totalEndings` draws found/total marks.
 */
function showMenu({ canContinue = false, endings = [], totalEndings = 0, night = 0 } = {}) {
  if (!R) return;
  releasePointer();
  // anything modal or transient from the game goes away
  if (isOpen(scr.confirm)) confirmDone(false);
  closeScreen(scr.settings);
  closeScreen(scr.how);
  closeScreen(scr.pause);
  if (S.note) hud.closeNote();
  hideEnding(true);
  if (S.credits) creditsDone(true);
  reset();

  D.miContinue.hidden = !canContinue;
  D.miNew.querySelector('.dg-item__label').textContent = canContinue ? 'Start over' : 'Clock in';
  let day = '';
  if (canContinue) {
    let n = night | 0;
    if (!n) { try { const save = loadSave(); n = save ? save.night | 0 : 0; } catch { n = 0; } }
    if (n >= 1 && n <= DAYS.length) day = DAYS[n - 1] + ' night';
  }
  D.miContinueNote.textContent = day;
  const found = Array.isArray(endings) ? endings.length : 0;
  D.miCredits.hidden = found === 0;
  D.menuEndings.textContent = '';
  // The design has no endings counter; marks are drawn only when the caller asks for them with totalEndings.
  const total = Math.max(totalEndings | 0, 0);
  if (found > 0 && total >= found) {
    const marks = h('span', 'dg-menu__marks');
    for (let i = 0; i < total; i++) marks.appendChild(h('i', i < found ? 'is-on' : ''));
    add(D.menuEndings, h('span', 'dg-menu__endlabel', 'Endings found'), marks, h('span', 'dg-menu__endcount', found + '/' + total));
  }
  D.menuHint.textContent = '';
  if (!G.isTouch) {
    add(D.menuHint, keycap('\u2191'), keycap('\u2193'), h('span', null, 'select'), keycap('Enter'), h('span', null, 'confirm'));
  } else {
    add(D.menuHint, h('span', null, 'Headphones recommended'));
  }
  D.menu.classList.remove('is-busy');
  cancel(S.menuBusyTimer);
  closeScreen(scr.menu);
  openScreen(scr.menu);
}
/** Close the main menu and anything opened from it. */
function hideMenu() {
  if (!R) return;
  cancel(S.menuBusyTimer);
  if (isOpen(scr.menu)) {
    if (isOpen(scr.confirm)) confirmDone(false);
    closeScreen(scr.settings);
    closeScreen(scr.how);
    if (S.credits) creditsDone(true);
    closeScreen(scr.menu);
  }
  D.menu.classList.remove('is-busy');
}
/** Pause menu. Emits ui resume|restart|quit (restart and quit ask first). Esc / P / Start = resume. */
function showPause() {
  if (!R || isOpen(scr.pause)) return;
  releasePointer();
  const bits = [];
  if (G.night >= 1) bits.push(G.night <= DAYS.length ? DAYS[G.night - 1] + ' night' : 'Night ' + G.night);
  if (S.clock) bits.push(S.clock);
  D.pauseSub.textContent = bits.join('  \u00b7  ');
  D.pauseTask.hidden = !S.objective;
  D.pauseTaskText.textContent = S.objective || '';
  openScreen(scr.pause);
}
/** Close the pause menu and anything opened from it. */
function hidePause() {
  if (!R || !isOpen(scr.pause)) return;
  if (isOpen(scr.confirm)) confirmDone(false);
  closeScreen(scr.settings);
  closeScreen(scr.how);
  closeScreen(scr.pause);
}

/* -------------------------------------------------------- api: in-game HUD */

/** Objective line, top-left, typed in. null clears it. `sub` is a dimmer second line. */
function setObjective(text, { sub = null } = {}) {
  if (!R) return;
  text = text == null || text === '' ? null : String(text);
  sub = sub == null || sub === '' ? null : String(sub);
  if (text === S.objective && sub === S.objectiveSub) return;
  const changed = text !== S.objective;
  S.objective = text;
  S.objectiveSub = sub;
  D.objSub.textContent = sub || '';
  D.objSub.hidden = !sub;
  if (!text) {
    D.obj.classList.remove('is-on', 'is-new');
    typeDone(S.objSlot);
    return;
  }
  if (changed) {
    typeInto(S.objSlot, text, 38);
    D.obj.classList.remove('is-new');
    void D.obj.offsetWidth;                 // restart the highlight animation
    D.obj.classList.add('is-on', 'is-new');
  }
}

/** Shift task list under the objective: [{ text, done }] or null. Optional { title } renames the clipboard. */
function setChecklist(items, { title } = {}) {
  if (!R) return;
  if (title) D.checkTitle.textContent = title;
  if (!items || !items.length) {
    S.checklist = null;
    D.check.classList.remove('is-on');
    return;
  }
  const prev = S.checklist;
  const same = prev && prev.length === items.length && prev.every((p, i) => p.text === String(items[i].text));
  if (!same) {
    D.checkList.textContent = '';
    S.checklist = items.map((it) => {
      const li = h('li', 'dg-check__item' + (it.done ? ' is-done' : ''));
      add(li, h('i', 'dg-check__box'), h('span', 'dg-check__text', String(it.text)));
      D.checkList.appendChild(li);
      return { text: String(it.text), done: !!it.done, li };
    });
  } else {
    for (let i = 0; i < items.length; i++) {
      const p = prev[i];
      const done = !!items[i].done;
      if (p.done !== done) {
        p.done = done;
        p.li.classList.toggle('is-done', done);
        p.li.classList.toggle('is-fresh', done);
      }
    }
  }
  let n = 0;
  for (const p of S.checklist) if (p.done) n++;
  D.checkCount.textContent = n + '/' + S.checklist.length;
  D.check.classList.add('is-on');
  D.check.classList.toggle('is-complete', n === S.checklist.length);
}

function paintReticle() {
  const mode = S.reticle === 'none' ? 'none' : (S.reticle === 'active' || S.prompt) ? 'active' : 'dot';
  if (D.reticle.dataset.mode !== mode) D.reticle.dataset.mode = mode;
}
/** Interaction prompt under the reticle (hidden in touch mode). Optional { key } overrides or removes the key cap. */
function setPrompt(text, { key } = {}) {
  if (!R) return;
  text = text == null || text === '' ? null : String(text);
  const mode = inputMode();
  const cap = key !== undefined ? (key || '') : (mode === 'gamepad' ? 'A' : 'E');
  if (text === S.prompt && cap === S.promptKey) return;
  S.prompt = text;
  S.promptKey = cap;
  if (text) {
    D.promptText.textContent = text;
    D.promptKey.textContent = cap;
    D.promptKey.hidden = !cap;
  }
  D.prompt.classList.toggle('is-on', !!text && mode !== 'touch');
  paintReticle();
}
/** 'dot' | 'active' | 'none'. A visible prompt also shows the active reticle. */
function setReticle(mode) {
  if (!R) return;
  S.reticle = mode === 'active' || mode === 'none' ? mode : 'dot';
  paintReticle();
}

function speakerInfo(speaker) {
  const id = String(speaker).trim();
  const key = id.toLowerCase();
  const known = SPEAKERS[key];
  if (known) return known;
  // unregistered: show the id itself ("night_nurse" → "night nurse"; CSS upper-cases it)
  const info = { name: id.replace(/[_-]+/g, ' ').trim() || id, color: SPEAKER_TINTS[hashStr(key) % SPEAKER_TINTS.length] };
  SPEAKERS[key] = info;
  return info;
}
function autoSeconds(text) { return clamp(1.7 + text.length * 0.058, 2.4, 10); }
/** Design rule: a subtitle card holds at most ~90 characters (two lines); longer lines become consecutive cards. */
function splitCards(text, max = 90) {
  let rest = text.trim();
  if (rest.length <= max) return [rest];
  const out = [];
  while (rest.length > max) {
    let cut = -1;
    for (let i = max; i >= max * 0.4 && cut < 0; i--) {          // end of a sentence
      const c = rest[i - 1];
      if ((c === '.' || c === '!' || c === '?' || c === '\u2026') && rest[i] === ' ') cut = i;
    }
    for (let i = max; i >= max * 0.5 && cut < 0; i--) {          // a clause
      const c = rest[i - 1];
      if ((c === ',' || c === ';' || c === ':' || c === '\u2014') && rest[i] === ' ') cut = i;
    }
    if (cut < 0) cut = rest.lastIndexOf(' ', max);
    if (cut <= 0) cut = max;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}
function showLine(slot, speaker, text, seconds) {
  if (!R) return Promise.resolve();
  if (slot.resolve) { const r = slot.resolve; slot.resolve = null; r(); }   // replaced: release whoever waited
  slot.timer = cancel(slot.timer);
  slot.gone = cancel(slot.gone);
  text = text == null ? '' : String(text).trim();
  const hide = () => {
    slot.el.classList.remove('is-on');
    // once faded, stop taking up room so the other line sits at the bottom
    slot.gone = afterReal(0.45, () => { slot.gone = null; slot.el.classList.add('is-gone'); });
  };
  if (!text) {
    hide();
    return Promise.resolve();
  }
  if (slot.name) {
    const info = speaker != null && speaker !== '' ? speakerInfo(speaker) : null;
    slot.name.hidden = !info;
    if (info) {
      slot.name.textContent = info.name;
      slot.el.style.setProperty('--sp', info.color);
    } else {
      slot.el.style.removeProperty('--sp');
    }
    slot.el.classList.toggle('is-italic', !!(info && info.italic));
    slot.el.classList.toggle('is-system', !!(info && info.system));
  }
  const cards = splitCards(text);
  let total = 0;
  if (seconds > 0) total = seconds; else for (const c of cards) total += autoSeconds(c);
  if (slot.el.classList.contains('is-gone')) {
    slot.el.classList.remove('is-gone');
    void slot.el.offsetWidth;
  }
  slot.el.classList.add('is-on');
  let i = 0;
  return new Promise((resolve) => {
    slot.resolve = resolve;
    const next = () => {
      if (i >= cards.length) {
        slot.timer = null;
        slot.resolve = null;
        hide();
        resolve();
        return;
      }
      const card = cards[i++];
      typeInto(slot, card, 62);
      slot.timer = after(cards.length === 1 ? total : Math.max(1.2, total * card.length / text.length), next);
    };
    next();
  });
}
/** Spoken line. Resolves when its time is up or when another line replaces it. seconds defaults from the length. */
function subtitle(speaker, text, seconds) { return showLine(S.sub, speaker, text, seconds); }
/** The player's own thought: italic, no speaker, shown above the spoken line. */
function thought(text, seconds) { return showLine(S.thought, null, text, seconds); }

/** Card on black. style: 'night' (default) | 'time' | 'red' | 'quiet' | 'over' (no black). Resolves after `seconds`. */
function titleCard({ big = '', small = '', seconds = 4, style = 'night' } = {}) {
  if (!R) return Promise.resolve();
  const prev = S.card;
  if (prev) {
    cancel(prev.hold);
    cancel(prev.out);
    cancel(prev.type);
    if (prev.resolve) { const r = prev.resolve; prev.resolve = null; r(); }
  }
  const card = S.card = { hold: null, out: null, type: null, resolve: null };
  D.card.className = 'dg-card is-on dg-card--' + String(style || 'night').replace(/[^a-z0-9_-]/gi, '');
  D.cardBig.textContent = big || '';
  D.cardBig.hidden = !big;
  D.cardRule.hidden = !(big && small);
  D.cardSmall.hidden = !small;
  // restart the entrance animations
  D.card.classList.remove('is-text');
  void D.card.offsetWidth;
  D.card.classList.add('is-text');
  if (small) {
    S.cardSlot.full = null;
    D.cardOn.textContent = '';
    D.cardOff.textContent = small;
    card.type = after(big ? 1.0 : 0.35, () => typeInto(S.cardSlot, String(small), 26));
  } else {
    typeDone(S.cardSlot);
    D.cardOn.textContent = '';
  }
  return new Promise((resolve) => {
    card.resolve = resolve;
    card.hold = after(Math.max(0.5, seconds), () => {
      card.resolve = null;
      D.card.classList.remove('is-text');
      resolve();
      // stay black a moment longer so a following card or fade can take over without a flash of the scene
      card.out = after(0.45, () => {
        if (S.card === card) { S.card = null; D.card.classList.remove('is-on'); }
      });
    });
  });
}

/** "02:14" top-right, or null to hide. */
function setClock(text) {
  if (!R) return;
  text = text == null || text === '' ? null : String(text);
  if (text === S.clock) return;
  S.clock = text;
  D.clock.classList.toggle('is-on', !!text);
  if (!text) return;
  const i = text.indexOf(':');
  if (i > 0) {
    D.clockH.textContent = text.slice(0, i);
    D.clockC.hidden = false;
    D.clockM.textContent = text.slice(i + 1);
  } else {
    D.clockH.textContent = text;
    D.clockC.hidden = true;
    D.clockM.textContent = '';
  }
  D.clock.classList.remove('is-tick');
  void D.clock.offsetWidth;
  D.clock.classList.add('is-tick');
}

/** 0..1; the bar shows only while below 1. */
function setStamina(v) {
  S.stamina = clamp01(Number(v));
  if (Number.isNaN(S.stamina)) S.stamina = 1;
}
function updateStamina(dt) {
  if (!D.stamina) return;
  const v = S.stamina;
  if (v >= 0.995) S.staminaFull += dt; else S.staminaFull = 0;
  const show = S.staminaFull < 0.6;
  if (show !== S.staminaVis) {
    S.staminaVis = show;
    D.stamina.classList.toggle('is-on', show);
  }
  if (Math.abs(v - S.staminaShown) > 0.004) {
    S.staminaShown = v;
    D.staminaFill.style.transform = 'scaleX(' + v.toFixed(3) + ')';
    const low = v < 0.25;
    if (low !== S.staminaLow) { S.staminaLow = low; D.stamina.classList.toggle('is-low', low); }
  }
}

/** Held things: [{ icon, label, count? }]. icon: keycard|key|keys|flashlight|battery|note|pills|badge|clipboard|phone|syringe, or a 1-2 character glyph. */
function setItems(items) {
  if (!R) return;
  const list = Array.isArray(items) ? items : [];
  const sig = list.map((it) => (it.icon || '') + '|' + (it.label || '') + '|' + (it.count ?? '')).join('\n');
  if (sig === S.itemsSig) return;
  const old = S.itemLabels || [];
  S.itemsSig = sig;
  S.itemLabels = list.map((it) => String(it.label || ''));
  D.items.textContent = '';
  for (const it of list) {
    const label = String(it.label || '');
    const li = h('li', 'dg-items__i' + (old.includes(label) ? '' : ' is-new'));
    const icon = String(it.icon || '');
    const known = iconName(icon);
    if (known || icon.length > 2 || !icon) li.appendChild(svgIcon(known));
    else li.appendChild(h('span', 'dg-ico dg-ico--glyph', icon));
    li.appendChild(h('span', 'dg-items__l', label));
    if (it.count != null) li.appendChild(h('span', 'dg-items__n', '\u00d7' + it.count));
    D.items.appendChild(li);
  }
  D.items.classList.toggle('is-on', list.length > 0);
}

/** World → screen. Order: injected projector, render.worldToScreen, own projection through G.camera. */
function project(v, out) {
  if (S.projector) return S.projector(v, out) || out;
  const fn = mods.render && mods.render.worldToScreen;
  if (typeof fn === 'function') return fn(v, out) || out;
  const cam = G.camera;
  if (!cam) return null;
  tmpV2.setFromMatrixPosition(cam.matrixWorld);
  out.dist = tmpV2.distanceTo(v);
  tmpV2.copy(v).applyMatrix4(cam.matrixWorldInverse);
  out.behind = tmpV2.z > 0;
  tmpV2.applyMatrix4(cam.projectionMatrix);
  out.x = (tmpV2.x * 0.5 + 0.5) * window.innerWidth;
  out.y = (-tmpV2.y * 0.5 + 0.5) * window.innerHeight;
  return out;
}
/** Objective marker: a Vector3 / {x,y,z} / Object3D (followed live), or null. Clamps to the screen edge with an arrow. */
function setWaypoint(target, label) {
  if (!R) return;
  S.waypoint = target || null;
  const text = label == null ? '' : String(label);
  if (text !== S.wpLabel) { S.wpLabel = text; D.wayLabel.textContent = text; D.wayLabel.hidden = !text; }
  if (!target) { S.wpMode = ''; D.way.className = 'dg-way'; }
}
function updateWaypoint() {
  const t = S.waypoint;
  if (!t || !D.way) return;
  if (G.settings.waypoints === false) {                 // "Waypoint diamonds" switched off
    if (S.wpMode !== '') { S.wpMode = ''; D.way.className = 'dg-way'; }
    return;
  }
  if (t.isObject3D) t.getWorldPosition(tmpV); else tmpV.set(t.x || 0, t.y || 0, t.z || 0);
  let p = null;
  try { p = project(tmpV, wpOut); } catch { p = null; }
  if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) {
    if (S.wpMode !== '') { S.wpMode = ''; D.way.className = 'dg-way'; }
    return;
  }
  const W = window.innerWidth, H = window.innerHeight;
  const mx = Math.min(64, W * 0.09), top = Math.min(64, H * 0.16), bot = Math.min(96, H * 0.24);
  const cx = W / 2, cy = H / 2;
  let x = p.x, y = p.y;
  let mode = 'seen';
  if (p.behind || x < mx || x > W - mx || y < top || y > H - bot) {
    mode = 'edge';
    let dx = x - cx, dy = y - cy;
    if (p.behind) { dx = -dx; dy = -dy; if (Math.abs(dx) < 1 && Math.abs(dy) < 1) dy = 1; }
    // push the point out to the inset rectangle along the direction from the screen centre
    const hx = cx - mx, hyT = cy - top, hyB = cy - bot;
    const sx = dx !== 0 ? hx / Math.abs(dx) : Infinity;
    const sy = dy !== 0 ? (dy < 0 ? hyT : hyB) / Math.abs(dy) : Infinity;
    let k = Math.min(sx, sy);
    if (p.behind && k < 1) k = Math.min(sx, sy);   // behind: always on the rim
    if (!p.behind) k = Math.min(k, 1);
    x = cx + dx * k;
    y = cy + dy * k;
    D.wayArrow.style.transform = 'rotate(' + Math.atan2(dy, dx).toFixed(3) + 'rad)';
  }
  if (Math.abs(x - S.wpX) > 0.2 || Math.abs(y - S.wpY) > 0.2) {
    S.wpX = x; S.wpY = y;
    D.way.style.transform = 'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,0)';
  }
  const near = p.dist < 1.6;
  // looking straight at it: the label would sit on the prompt, and you do not need it
  const centred = mode === 'seen' && Math.abs(x - cx) < 120 && y - cy > -70 && y - cy < 90;
  const m = mode + (near ? ' is-near' : '') + (centred ? ' is-centre' : '');
  if (m !== S.wpMode) { S.wpMode = m; D.way.className = 'dg-way is-on is-' + m; }
  const d = Math.round(p.dist);
  if (d !== S.wpDist) { S.wpDist = d; D.wayDist.textContent = d + ' m'; }
}

/** Small transient notice, top centre. */
function toast(text, seconds = 2.5) {
  if (!R || text == null || text === '') return;
  while (D.toasts.children.length >= 3) D.toasts.removeChild(D.toasts.firstChild);
  const t = h('div', 'dg-toast', String(text));
  D.toasts.appendChild(t);
  void t.offsetWidth;
  t.classList.add('is-on');
  afterReal(Math.max(0.6, seconds), () => {
    t.classList.remove('is-on');
    afterReal(0.5, () => { if (t.parentNode) t.parentNode.removeChild(t); });
  });
}

/** One big jittering line in the middle of the screen. */
function flashText(text, seconds = 1.4) {
  if (!R) return;
  S.flashTimer = cancel(S.flashTimer);
  D.flash.classList.remove('is-on');
  if (text == null || text === '') return;
  D.flashText.textContent = String(text);
  void D.flash.offsetWidth;
  D.flash.classList.add('is-on');
  S.flashTimer = after(Math.max(0.1, seconds), () => { S.flashTimer = null; D.flash.classList.remove('is-on'); });
}

/** Show/hide the in-game HUD (objective, checklist, clock, items, reticle, prompt, stamina, waypoint). Subtitles and cards stay. */
function setVisible(visible) {
  S.visible = !!visible;
  if (D.game) D.game.classList.toggle('is-hidden', !S.visible);
}

/** Debug overlay line (only when G.debug). */
function debug(text) {
  if (!R || !G.debug) return;
  text = text == null ? '' : String(text);
  if (text === S.debugText) return;
  S.debugText = text;
  D.debug.textContent = text;
}

/** Call once per frame. The HUD keeps its own real-time clock, so the dt argument is not needed. */
function update() {
  if (!R) return;
  S.lastUpdate = performance.now();
  tick();
}

/* --------------------------------------------------------------- api: note */

// style → small heading above the title. 'terminal', 'hand', 'sticky' and 'sign' are extras beyond the contract.
const NOTE_KINDS = { paper: '', chart: 'Patient chart', memo: 'Memorandum', whiteboard: '', log: 'Log', terminal: '', hand: '', sticky: '', sign: '' };
const NOTE_ALIAS = { screen: 'terminal', reader: 'terminal', note: 'paper', handwritten: 'hand', pad: 'hand', notice: 'sign', board: 'whiteboard' };

/**
 * Document reader. style: 'paper' | 'chart' | 'memo' | 'whiteboard' | 'log', plus the extras 'terminal' (a screen:
 * text shown verbatim, tap anywhere to close), 'hand' (handwritten), 'sticky' (sticky note) and 'sign' (printed
 * notice). Unknown styles fall back to 'paper'. body: string (or string[]) with the line
 * markup described at renderNoteBody. Optional `sub` is a small line under the title. Disables input while open,
 * emits 'note' {id} on open and 'note:close' {id} on close; resolves when the player puts it down.
 */
function showNote({ id = null, title = '', body = '', style = 'paper', sub = '' } = {}) {
  if (!R) return Promise.resolve();
  if (S.note) hud.closeNote();
  style = NOTE_ALIAS[style] || style;
  const kind = Object.prototype.hasOwnProperty.call(NOTE_KINDS, style) ? style : 'paper';
  D.note.dataset.style = kind;
  D.noteKind.textContent = NOTE_KINDS[kind];
  D.noteKind.hidden = !NOTE_KINDS[kind];
  D.noteTitle.textContent = title || '';
  D.noteTitle.hidden = !title;
  D.noteSub.textContent = sub || '';
  D.noteSub.hidden = !sub;
  renderNoteBody(D.noteBody, body, kind);

  const mode = inputMode();
  D.noteHint.textContent = '';
  if (mode === 'touch') {
    add(D.noteHint, add(h('span', 'dg-note__more'), document.createTextNode('Drag to read  \u00b7  ')), h('span', null, 'tap outside to put it down'));
  }
  else {
    add(D.noteHint, keycap(mode === 'gamepad' ? 'A' : 'E'), h('span', null, 'put it down'));
    if (mode !== 'gamepad') {
      const more = h('span', 'dg-note__more');
      add(more, keycap('\u2191'), keycap('\u2193'), document.createTextNode(' read on'));
      add(D.noteHint, more);
    }
  }

  const note = S.note = { id, openedAt: performance.now(), resolve: null, inputWas: null };
  // "pauses input": the player must not walk off while reading
  const inp = mods.input;
  if (inp && inp.input && typeof inp.setEnabled === 'function') {
    note.inputWas = !!inp.input.enabled;
    try { inp.setEnabled(false); inp.setTouchVisible?.(false); } catch { /* ignore */ }
  }
  openScreen(scr.note);
  scr.note.sc.to(0);
  // layout settles after the open transition starts; measure again for the "more below" cue
  const measure = () => {
    if (S.note !== note) return;
    scr.note.sc.refresh();
    D.note.classList.toggle('no-scroll', !scr.note.sc.canScroll());
  };
  measure();
  afterReal(0.05, measure);
  sfx('paper', 0.8);
  events.emit('note', { id });
  return new Promise((resolve) => { note.resolve = resolve; });
}
/** Put the open document down (resolves showNote's promise). */
function closeNote() {
  const note = S.note;
  if (!note) return;
  S.note = null;
  closeScreen(scr.note);
  const inp = mods.input;
  if (note.inputWas !== null && inp && typeof inp.setEnabled === 'function') {
    try {
      if (note.inputWas && G.state !== 'paused' && G.state !== 'menu') inp.setEnabled(true);
      inp.setTouchVisible?.(null);        // back to automatic
    } catch { /* ignore */ }
  }
  sfx('paper', 0.5);
  events.emit('note:close', { id: note.id });
  if (note.resolve) note.resolve();
}

/* ----------------------------------------------------- api: ending/credits */

/** Ending screen on black: sub, title, lines revealed one by one, then buttons. Resolves with the chosen button's action. */
function showEnding({ id = null, title = '', lines = [], sub = '', buttons = null } = {}) {
  if (!R) return Promise.resolve(null);
  releasePointer();
  hideEnding(true);
  if (S.note) hud.closeNote();
  const en = S.ending = { id, openedAt: performance.now(), ready: false, timers: [], resolve: null };
  D.ending.classList.remove('is-ready', 'is-leaving');
  D.endSub.textContent = sub || '';
  D.endSub.classList.remove('is-on');
  D.endTitle.textContent = title || '';
  D.endTitle.classList.remove('is-on');
  D.endLines.textContent = '';
  D.endBtns.textContent = '';
  const list = Array.isArray(lines) ? lines : [lines];
  const btns = buttons && buttons.length ? buttons : [{ label: 'Main menu', action: 'menu' }];

  return new Promise((resolve) => {
    en.resolve = resolve;
    for (const b of btns) {
      D.endBtns.appendChild(navItem(String(b.label), () => {
        if (!en.ready || S.ending !== en) return;
        en.resolve = null;
        hideEnding(false);
        resolve(b.action);
      }, 'dg-item--inline'));
    }
    openScreen(scr.ending);
    select(scr.ending, null);
    // reveal: sub + title, then the lines one at a time, then the buttons
    let t = 1.1;
    en.timers.push(afterReal(t, () => { D.endSub.classList.add('is-on'); D.endTitle.classList.add('is-on'); }));
    t += 1.6;
    for (const line of list) {
      const p = h('p', 'dg-ending__line', String(line));
      D.endLines.appendChild(p);
      en.timers.push(afterReal(t, () => p.classList.add('is-on')));
      t += clamp(0.9 + String(line).length * 0.035, 1.2, 3.4);
    }
    en.timers.push(afterReal(t + 0.4, endingReady));
  });
}
function hideEnding(instant) {
  const en = S.ending;
  if (!en) return;
  S.ending = null;
  for (const t of en.timers) cancel(t);
  if (instant) D.ending.classList.add('is-leaving');
  closeScreen(scr.ending);
}

const DEFAULT_CREDITS = [
  { big: TITLE },
  '',
  'A night shift for one.',
  '',
  { small: 'Made with' },
  'three.js',
  '',
  { small: 'Everything you saw and heard' },
  'was built in your browser as you played.',
  'No models. No textures. No recordings.',
  '',
  '',
  'Thank you for covering the shift.',
  '',
  { small: 'You can clock out now.' },
];

/** Rolling credits; resolves at the end or when skipped. Optional { lines: [string | {big} | {small}] }. */
function showCredits({ lines = null } = {}) {
  if (!R) return Promise.resolve();
  releasePointer();
  if (S.credits) creditsDone(true);
  hideEnding(true);
  const roll = D.creditsRoll;
  roll.textContent = '';
  for (const line of (Array.isArray(lines) && lines.length ? lines : DEFAULT_CREDITS)) {
    if (line && typeof line === 'object') {
      roll.appendChild(h('p', line.big ? 'dg-credits__big' : 'dg-credits__small', String(line.big || line.small || line.text || '')));
    } else if (line === '' || line == null) {
      roll.appendChild(h('p', 'dg-credits__gap'));
    } else {
      roll.appendChild(h('p', null, String(line)));
    }
  }
  D.creditsSkip.textContent = '';
  if (G.isTouch) add(D.creditsSkip, h('span', null, 'Tap to skip'));
  else add(D.creditsSkip, keycap('Esc'), h('span', null, 'skip'));
  return new Promise((resolve) => {
    S.credits = { openedAt: performance.now(), resolve };
    D.credits.classList.remove('is-rolling');
    openScreen(scr.credits);
    const hRoll = roll.scrollHeight;
    const hView = D.credits.clientHeight || window.innerHeight;
    roll.style.setProperty('--from', hView + 'px');
    roll.style.setProperty('--to', -hRoll + 'px');
    roll.style.setProperty('--dur', ((hView + hRoll) / 46).toFixed(1) + 's');   // ~46 px per second
    void roll.offsetWidth;
    D.credits.classList.add('is-rolling');
  });
}

/* ------------------------------------------------------------- api: extras */

/** Clear everything transient (called by showMenu). Objective, checklist, clock and items are left to the story. */
function reset() {
  if (!R) return;
  for (const slot of [S.sub, S.thought]) {
    slot.timer = cancel(slot.timer);
    slot.resolve = null;                   // deliberately never resolved: the script that waited is dead
    slot.gone = cancel(slot.gone);
    slot.el.classList.remove('is-on');
    slot.el.classList.add('is-gone');
  }
  if (S.card) { cancel(S.card.hold); cancel(S.card.out); cancel(S.card.type); S.card = null; }
  D.card.classList.remove('is-on', 'is-text');
  flashText(null);
  D.toasts.textContent = '';
  setPrompt(null);
  setWaypoint(null);
  setStamina(1);
}

export const hud = {
  // --- contract ---
  showMenu, hideMenu, showPause, hidePause,
  /** The settings screen. open() / close() / refresh(); el is set by initHud. */
  settingsPanel: {
    el: null,
    open: () => { if (R) openSettings(); },
    close: () => { if (R) closeSettings(); },
    refresh: () => { if (R) paintSettings(); },
    get isOpen() { return isOpen(scr.settings); },
  },
  setObjective, setChecklist, setPrompt, setReticle,
  subtitle, thought, titleCard,
  setClock, setStamina, setItems, setWaypoint,
  showNote, toast, showEnding, showCredits, flashText,
  setVisible, debug, update,

  // --- extras ---
  /** Close the open document (resolves showNote's promise). */
  closeNote,
  /** Remove the ending screen without a choice (showMenu and a button press do this themselves). */
  hideEnding: () => hideEnding(false),
  /** Open the how-to-play screen on top of whatever is showing. */
  showHowTo: () => { if (R) openHowTo(); },
  /** Give a speaker id a display name and a colour: { name, color, italic, system }. Ids are case-insensitive. */
  registerSpeaker(id, { name, color, italic, system } = {}) {
    const key = String(id).trim().toLowerCase();
    const cur = SPEAKERS[key] || {};
    SPEAKERS[key] = {
      name: name || cur.name || String(id),
      color: color || cur.color || SPEAKER_TINTS[hashStr(key) % SPEAKER_TINTS.length],
      italic: italic ?? cur.italic ?? false,
      system: system ?? cur.system ?? false,
    };
  },
  /** Fill ring around the reticle for hold interactions: 0..1, or null/0 to hide. */
  setHoldProgress(v) {
    if (!R) return;
    v = v == null ? 0 : clamp01(Number(v) || 0);
    if (Math.abs(v - S.hold) < 0.008 && (v > 0) === (S.hold > 0)) return;
    S.hold = v;
    D.reticle.style.setProperty('--hold', v.toFixed(3));
    D.reticle.classList.toggle('is-holding', v > 0);
  },
  /** Override the world→screen projection: fn(vec3, out) → {x, y, behind, dist}. */
  setProjector(fn) { S.projector = typeof fn === 'function' ? fn : null; },
  /** Hand over neighbour modules explicitly (otherwise they are imported lazily): { render, input, audio }. */
  connect(m = {}) { for (const k of ['render', 'input', 'audio']) if (m[k]) mods[k] = m[k]; },
  /** Clear subtitles, cards, toasts, prompt and waypoint. */
  reset,
  /** True while a menu, note, ending or any other screen that needs the pointer is open. */
  isModalOpen: () => stack.length > 0,
  /** Name of the top screen ('menu' | 'pause' | 'settings' | 'how' | 'confirm' | 'note' | 'ending' | 'credits') or null. */
  topScreen: () => (stack.length ? stack[stack.length - 1].name : null),
  get noteOpen() { return !!S.note; },
};
