// hud.js — every piece of DOM UI in "Dont Go In There": main menu, pause, settings, how to play,
// objective + checklist, prompt, reticle + hold ring, subtitles, thoughts, title cards, clock, stamina,
// items, waypoint, the document reader, the clock-in terminal, the clipping, the call bell, tutorial
// cards, the threat pulse, the locker slats, toasts, endings, credits, flash text and the debug line.
// Styles live in css/hud.css (class prefix "dg-"). Nothing here runs until initHud(root).
//
// API (G.hud): showMenu hideMenu showPause hidePause settingsPanel setObjective setChecklist setPrompt
//   setReticle setHold (= setHoldProgress) subtitle thought setSpeakers titleCard setClock setStamina
//   setItems setWaypoint showNote showTerminal showClipping showCallBell setThreat setSlats tutorial toast
//   showEnding showCredits flashText setVisible debug update — plus the extras at the bottom of the file.
//
// Overlays that are read while the game goes on (note, terminal, clipping) hold input off through
// input.setBlocked(), so a resume or a script calling setEnabled(true) cannot let the player walk off.
// They close on tap / click / E / Enter / Space / Esc; with the mouse captured, Esc reaches us as the
// 'pointerlock' event and any click closes.
//
// Timing: transient HUD text (subtitles, thoughts, title cards, toasts, flash text, typewriters) runs
// on real time but freezes while G.state === 'paused'. Menus, notes, endings and credits never freeze.
// hud.update(dt) drives it from the main loop; if the loop is not running a rAF watchdog takes over.

import { THREE, G, events, saveSettings, loadSave, clamp, clamp01 } from './core.js';

const TITLE = 'Dont Go In There';
const TAGLINE = 'You work nights. There is one rule.';
const SIGN_TEXT = 'Made by TENDHA, Lala & Angelina';          // signature.js SIGNATURE_TEXT (used if that module is missing)
const NAME_KEY = 'dgit.name.v1';                     // duo panel: the player's name
const NAME_DEFAULT = 'Birdie';                       // what the ward calls the new starter

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];   // nights 1..5 (design spec)

// Mirror of core's defaults for "Restore defaults" (only keys that exist in G.settings are touched).
const DEFAULTS = {
  quality: 'auto', sensitivity: 1, volume: 0.8, brightness: 1, invertY: false, headBob: true, leftHanded: false,
  subtitleSize: 1, reduceFlashes: false, vibration: true, waypoints: true, jumpscares: 'normal',
  character: 'casey', characterAsked: false, thirdPerson: false,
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
  'new starter': { name: 'New starter', color: '#c9cfc8' },
  '???': { name: '???', color: '#b9655e' },
  unknown: { name: '???', color: '#b9655e' },
};
// Muted, distinguishable tints for speakers nobody registered (picked by a hash of the id).
const SPEAKER_TINTS = ['#9fc7ad', '#cdbd8c', '#9db9cf', '#c9a09a', '#b5a8cf', '#a3c9c3', '#cfb49c', '#bcc98f'];

const ICONS = {
  keycard: '<rect x="2" y="3.5" width="12" height="9" rx="1"/><path d="M2 6.5h12M4.5 10h3"/>',
  key: '<circle cx="5" cy="8" r="2.6"/><path d="M7.6 8H14M11.5 8v2.4M13.4 8v1.8"/>',
  keys: '<circle cx="4.6" cy="9.6" r="2.3"/><path d="M6.9 9.6H13M10.8 9.6v2M12.4 9.6v1.5"/><circle cx="6.4" cy="4.6" r="1.9"/><path d="M8.3 4.6h5M11.6 4.6v1.6"/>',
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
// The things Casey actually carries (design spec I, "HUD"), drawn on a 20 px grid.
const ICONS20 = {
  badge: '<rect x="4.6" y="5.2" width="10.8" height="12.2" rx="1.2"/><path d="M8.3 5.2V3h3.4v2.2"/><circle cx="10" cy="9.7" r="1.9"/><path d="M7.1 14.3h5.8"/>',
  mint: '<ellipse cx="10" cy="10" rx="3.5" ry="3.1"/><path d="M6.5 10 2.5 7.1v5.8zM13.5 10l4-2.9v5.8z"/><path d="M8.5 8.3c.3 1.2.3 2.2 0 3.4M11.5 8.3c.3 1.2.3 2.2 0 3.4"/>',
  tray: '<path d="M2 11.8h16l-1.1 3.3a1.3 1.3 0 0 1-1.2.9H4.3a1.3 1.3 0 0 1-1.2-.9z"/><g transform="rotate(-22 9.4 7.2)"><rect x="6" y="6.1" width="6.6" height="2.3" rx=".5"/><path d="M12.6 7.25h2.6M4 7.25h2M4 6v2.5"/></g>',
  cup: '<path d="M5.7 7.6h8.6l-.9 8.9a1 1 0 0 1-1 .9H7.6a1 1 0 0 1-1-.9z"/><path d="M4.7 5h10.6v2.6H4.7z" fill="currentColor"/><path d="M8.4 5V3.6h3.2V5"/>',
  teeth: '<path d="M3.2 8.4c0-2.4 3-4 6.8-4s6.8 1.6 6.8 4v3c0 2.6-3 4.4-6.8 4.4s-6.8-1.8-6.8-4.4z"/><path d="M3.2 10h13.6M6.7 10V7.3M10 10V6.9M13.3 10V7.3M6.7 10v2.7M10 10v3.1M13.3 10v2.7"/>',
  biscuits: '<circle cx="8.4" cy="11.4" r="5.5"/><path d="M11.6 5.4a5.5 5.5 0 0 1 4.9 9.4"/><path d="M6.4 9.6h.01M10.2 9.8h.01M8.3 12.1h.01M6.2 13.7h.01M10.5 13.6h.01" stroke-width="1.8"/>',
  key: '<circle cx="5.9" cy="10" r="3.3"/><path d="M9.2 10h8.3M14.3 10v3M17 10v2.1"/><path d="M4.9 10h.01" stroke-width="1.8"/>',
  glasses: '<circle cx="5.7" cy="8.8" r="2.9"/><circle cx="14.3" cy="8.8" r="2.9"/><path d="M8.6 8.5c.9-.7 1.9-.7 2.8 0"/><path d="M2.9 9.6c-.4 4.6 3.4 7.4 7.1 7.4s7.5-2.8 7.1-7.4" stroke-dasharray=".9 1.9"/>',
  medal: '<path d="M5 2.4 10 8.8l5-6.4" stroke-dasharray=".9 1.9"/><circle cx="10" cy="13" r="4.4"/><circle cx="10" cy="11.6" r=".9"/><path d="M10 12.5v2.7M8.5 13.6h3"/>',
  slipper: '<rect x="2.2" y="13.2" width="15.6" height="2.8" rx="1.4"/><path d="M8.6 13.2c.5-3.3 2.6-5.4 5-5.4 2.3 0 3.9 2 4.1 5.4"/><circle cx="12.3" cy="10.7" r="1.1"/>',
  torch: '<path d="M2.4 8h7.3l3.1-2.3h4.8v8.6h-4.8L9.7 12H2.4z"/><path d="M5.3 10h2.3M12.8 5.7v8.6"/>',
};
// what each one is called when the caller gives no label
const ITEM_LABELS = {
  badge: 'Temp badge', mint: 'Mint', tray: 'Blue tray', cup: 'Black-lid cup', teeth: 'Teeth', biscuits: 'Biscuits',
  key: 'Lift key', glasses: 'Glasses', medal: 'Medal', slipper: 'Slipper', torch: 'Torch',
};
// other spellings the story may use (compared lower-case, letters only)
const ICON_ALIAS = {
  card: 'keycard', flashlight: 'torch', paper: 'note', chart: 'clipboard', liftkey: 'key', wardkeys: 'keys',
  tempbadge: 'badge', blacklidcup: 'cup', blacklid: 'cup', cupblack: 'cup', bluetray: 'tray', biscuit: 'biscuits',
  mints: 'mint', humbug: 'mint', teethcup: 'teeth', dentures: 'teeth', specs: 'glasses', glasseschain: 'glasses',
  stchristopher: 'medal', medalchain: 'medal', slippers: 'slipper', pinkslipper: 'slipper',
};
function iconName(icon) {
  const k = String(icon || '').toLowerCase().replace(/[^a-z]/g, '');
  if (ICONS20[k] || ICONS[k]) return k;
  return ICON_ALIAS[k] || '';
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
let U = null;                 // the under-layer (slats, threat): a sibling of #hud that sits BELOW the touch controls
const D = {};                 // element references
const mods = { render: null, input: null, audio: null, sig: null };   // optional neighbours, loaded lazily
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
  touch: false,               // touch layout (follows the device in use)
  clockMin: -1, clockDigits: null, clockAnims: [], clockPlain: false,
  term: null,                 // open terminal
  clip: null,                 // open clipping
  bell: null, bellAt: 0, bellLit: null,
  threatDir: '', threatK: -1,
  slats: false,
  tutQueue: [], tut: null,
  pauseMode: { duo: false, isGuest: false, size: 1 },
  partner: null,              // { name, connected } the first of the others (old callers; ping's default label)
  roster: [],                 // the others on the ward (setRoster): [{ id, name, slot, color, connected, host }]
  rosterT: 0,                 // distance / connection refresh timer
  rosterW: -1,                // the rows' width last written to --roster-w
  pings: [],                  // live ping diamonds
  lockHintT: 0, lockToast: false,
  holdIdle: false,
  ko: [], koAt: -1e9,         // keep-out rectangles for edge markers (subtitles, touch controls), refreshed ~5×/s
  wpBox: null,                // where the waypoint marker was drawn this frame (pings keep off it)
  wpTW: 0, wpTH: 0,           // size of the waypoint's label block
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
  const big = ICONS20[name];
  span.innerHTML = '<svg viewBox="0 0 ' + (big ? '20 20' : '16 16') + '" fill="none" stroke="currentColor" stroke-width="' +
    (big ? '1.35' : '1.2') + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    (big || ICONS[name] || ICONS.generic) + '</svg>';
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
  // through input.js when it is there: a release it did not expect reads as the player's Esc (= pause)
  try {
    if (mods.input && typeof mods.input.releaseLock === 'function') mods.input.releaseLock();
    if (document.pointerLockElement) document.exitPointerLock();
  } catch { /* refused: fine */ }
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
    if (tm.hold && tm.hold()) continue;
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
    // data-noscroll: presses on that control are its own; ="mouse": only the mouse's (a finger may scroll from it)
    const ns = e.target.closest ? e.target.closest('[data-noscroll]') : null;
    if (ns && (ns.dataset.noscroll !== 'mouse' || e.pointerType === 'mouse')) return;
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
  // the "more below" chevron is a hint, not a control (pointer-events: none in hud.css): a drag on the list, the
  // wheel or the keys scroll. A 44 px target there would sit on the last visible row's controls.
  more.setAttribute('aria-hidden', 'true');
  more.setAttribute('role', 'presentation');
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
  else if (s.name === 'ending') { try { item.scrollIntoView({ block: 'nearest' }); } catch { /* ignore */ } }
  if (s.onSelect) s.onSelect(item, quiet);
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
  // keys / pad only (pointers never move the selection this way): a text field takes the keyboard when reached
  if (items[i]._input) { try { items[i]._input.focus({ preventScroll: true }); } catch { /* ignore */ } }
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
const PANEL_SCREENS = new Set(['menu', 'pause', 'confirm', 'settings', 'how', 'duo', 'who']);
/** A panel over the running night (pause, or settings / how to play / a confirm from it): tutorial cards hold their time. */
function holdsTut() { return stack.some((x) => x.name === 'pause'); }
function syncModal() {
  const open = stack.length > 0;
  if (!R) return;
  if (R.classList.contains('has-modal') !== open) {
    R.classList.toggle('has-modal', open);
    events.emit('hud:modal', { open, screen: open ? stack[stack.length - 1].name : null });
  }
  R.classList.toggle('has-menu', isOpen(scr.menu));
  const top = open ? stack[stack.length - 1].name : '';
  R.dataset.screen = top;
  // full-screen covers (menu, ending, credits): the game's toasts and tutorial cards wait underneath
  R.classList.toggle('has-cover', stack.some((x) => x.name === 'ending' || x.name === 'credits' || x.name === 'menu'));
  // menus and panels (pause — also the duo "On break" one, where the night goes on — settings, how to play, a
  // confirm): subtitle lines, speaker names and tutorial cards stay beneath them; tutorial cards wait (holdsTut)
  R.classList.toggle('has-panel', stack.some((x) => PANEL_SCREENS.has(x.name)));
  // the ending and credits screens carry the makers' signature themselves, and a panel (settings, how to play,
  // clock in together, a confirm) needs its footer line: the fixed badge (signature.js) steps aside for both.
  // It stays on the menu and the pause screen themselves.
  try { document.body.classList.toggle('dg-own-sig', !!top && top !== 'menu' && top !== 'pause'); } catch { /* no body */ }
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
/** Keys pressed inside a text field (the duo panel's name and code): typing stays typing; only these navigate. */
function fieldKey(e, field) {
  const s = stack[stack.length - 1];
  const row = field.closest && field.closest('[data-nav]');
  switch (e.code) {
    case 'Escape':
      e.preventDefault();
      field.blur();
      if (s && row) select(s, row, true);
      return;
    case 'Enter': case 'NumpadEnter':
      e.preventDefault();
      if (row && row._enter) row._enter();
      else { field.blur(); if (s) moveSel(s, 1); }
      return;
    case 'ArrowUp': case 'ArrowDown': case 'Tab': {
      e.preventDefault();
      field.blur();
      if (s) moveSel(s, (e.code === 'ArrowUp' || (e.code === 'Tab' && e.shiftKey)) ? -1 : 1);
      return;
    }
    default: return;                              // letters, Backspace, arrows left/right: the field's own
  }
}
function isField(el) {
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable) && R && R.contains(el);
}
function onKeyDown(e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (isField(e.target)) { fieldKey(e, e.target); return; }
  if (!stack.length) { if (S.bell && bellKey(e)) e.preventDefault(); return; }
  // a text field's row is selected (by the mouse) and a letter is typed: it goes into the field
  const top = stack[stack.length - 1];
  if (top.sel && top.sel._input && e.key && e.key.length === 1 && e.key !== ' ' && !e.repeat) {
    try { top.sel._input.focus({ preventScroll: true }); } catch { /* ignore */ }
    return;
  }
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
  D.clockFace = h('span', 'dg-clock__face');
  D.clockCells = [];
  for (let i = 0; i < 4; i++) {
    const cell = h('span', 'dg-clock__d');
    cell.appendChild(h('b', null, '0'));
    D.clockCells.push(cell);
  }
  D.clockC = h('span', 'dg-clock__colon', ':');
  D.clockText = h('span', 'dg-clock__text');
  add(D.clockFace, D.clockCells[0], D.clockCells[1], D.clockC, D.clockCells[2], D.clockCells[3], D.clockText);
  add(D.clock, D.clockFace);
  D.items = h('ul', 'dg-items');
  // co-op: the others on the ward, one row each (setRoster / setPartner): colour dot, name, distance
  D.roster = h('div', 'dg-roster');
  D.rosterRows = [];
  for (let i = 0; i < 3; i++) {
    const row = h('div', 'dg-partner');
    row._dot = h('i', 'dg-partner__dot');
    row._name = h('span', 'dg-partner__name');
    row._dist = h('span', 'dg-partner__dist');
    row._state = h('span', 'dg-partner__state');
    add(row, row._dot, row._name, row._dist, row._state);
    row.hidden = true;
    D.rosterRows.push(row);
    D.roster.appendChild(row);
  }
  D.partner = D.rosterRows[0];
  // a small control that belongs in this corner (the ending's Skip chip, hud.cornerSlot()): under the clock, never on it
  D.trSlot = h('div', 'dg-tr__slot');
  add(tr, D.clock, D.trSlot, D.roster);
  D.pings = h('div', 'dg-pings');
  D.lockHint = add(h('div', 'dg-lockhint'), h('span', null, 'Click to look around'));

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
  D.wayText = h('div', 'dg-way__text');
  add(D.way, D.wayArrow, D.wayMark, add(D.wayText, D.wayLabel, D.wayDist));

  add(g, tl, tr, D.items, D.way, D.pings, D.reticle, D.prompt, D.stamina, D.lockHint);

  D.toasts = h('div', 'dg-toasts');

  // tutorial card (top centre, one at a time)
  D.tut = h('div', 'dg-tut');
  D.tutText = h('div', 'dg-tut__text');
  add(D.tut, h('i', 'dg-tut__mark'), D.tutText);

  // the last scene's only control
  D.bell = h('div', 'dg-bell');
  D.bell.setAttribute('role', 'button');
  D.bell.setAttribute('aria-label', 'Call bell');
  D.bell.dataset.ui = '';
  D.bellBtn = h('div', 'dg-bell__btn');
  D.bellBtn.innerHTML = '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"' +
    ' stroke-linejoin="round" aria-hidden="true"><path d="M24 9.5c-6.4 0-10.5 4.6-10.5 11v6.8L10 33h28l-3.5-5.7v-6.8c0-6.4-4.1-11-10.5-11z"/>' +
    '<path d="M20.2 36.8a4 4 0 0 0 7.6 0M24 6v3.5"/></svg>';
  D.bellKey = keycap('E', 'dg-bell__key');
  add(D.bell, add(h('div', 'dg-bell__ring'), D.bellBtn), add(h('div', 'dg-bell__label'), D.bellKey, h('span', null, 'Call bell')));
  const bellDown = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    pressBell();
  };
  D.bell.addEventListener('pointerdown', bellDown);
  D.bell.addEventListener('click', (e) => e.stopPropagation());

  // under-layer: what the player sees through / around, drawn below the touch controls
  D.slats = h('div', 'dg-slats');
  add(D.slats, h('i', 'dg-slats__bars'), h('i', 'dg-slats__shade'));
  D.threat = h('div', 'dg-threat');
  add(D.threat, h('i', 'dg-threat__l'), h('i', 'dg-threat__r'), h('i', 'dg-threat__b'));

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
  D.tagline = h('p', 'dg-tagline', TAGLINE);
  add(logo, add(h('div', 'dg-logo__mark'), title, door), D.tagline);

  const list = D.menuList = h('nav', 'dg-menu__list');
  // "Continue — Night n" (only with a save) → ui continue.  "Clock in" → ui start (a new week; asks first if one is running).
  D.miContinue = navItem('Continue', () => menuGo('continue'));
  D.miContinueNote = h('span', 'dg-item__note');
  D.miContinue.appendChild(D.miContinueNote);
  D.miNew = navItem('Clock in', onNewGame);
  D.miDuo = navItem('Clock in together', () => openDuo());
  D.miWho = navItem('Who\u2019s on shift?', () => { if (G.who) G.who.open({ from: 'menu' }).then(paintWho); });
  D.miWhoNote = h('span', 'dg-item__note');
  D.miWho.appendChild(D.miWhoNote);
  D.miSettings = navItem('Settings', () => openSettings());
  D.miHow = navItem('How to play', () => openHowTo());
  D.miCredits = navItem('Credits', () => { hud.showCredits(); });
  add(list, D.miContinue, D.miNew, D.miDuo, D.miWho, D.miSettings, D.miHow, D.miCredits);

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
    const ok = await confirmBox({ title: 'Start the week again?', text: 'You will clock in on Monday night. The week so far will be lost.', yes: 'Clock in', no: 'Cancel' });
    if (!ok) return;
  }
  // whose shift it is: asked once, the first time (whoscreen.js); Back is back to the title
  if (G.who && G.settings.character === 'casey' && !G.settings.characterAsked && !(await G.who.open({ from: 'start' }))) return;
  paintWho();
  menuGo('start');
}
function paintWho() { if (D.miWho) { D.miWho.hidden = !G.who; D.miWhoNote.textContent = G.who ? G.who.name(G.settings.character) : ''; } }

function buildPause() {
  const p = D.pause = h('div', 'dg-pause');
  const inner = h('div', 'dg-pause__inner');
  D.pauseSub = h('div', 'dg-pause__sub');
  D.pauseTask = h('div', 'dg-pause__task');
  D.pauseTaskText = h('div', 'dg-pause__tasktext');
  add(D.pauseTask, h('div', 'dg-pause__tasklabel', 'Current task'), D.pauseTaskText);
  const list = h('nav', 'dg-pause__list');
  D.piResume = navItem('Resume', () => ui('resume'));
  // duo (setPauseMode): the night goes on behind this menu; only the host may restart
  D.piRestart = navItem('Restart night', async () => {
    if (S.pauseMode.duo && S.pauseMode.isGuest) return;
    const duo = S.pauseMode.duo;
    if (await confirmBox({
      title: 'Restart the night?',
      text: !duo ? 'You will start this shift again from the beginning.'
        : wardSize() >= 3 ? 'Everyone starts this shift again from the beginning.' : 'You will both start this shift again from the beginning.',
      yes: 'Restart', no: 'Cancel',
    })) {
      dropNote();          // whatever the old night left on screen goes with it
      reset();
      ui('restart');
    }
  });
  D.piRestartNote = h('span', 'dg-item__note dg-item__note--why');
  D.piRestart.appendChild(D.piRestartNote);
  D.piQuit = navItem('Quit to menu', async () => {
    const duo = S.pauseMode.duo;
    if (await confirmBox(duo
      ? { title: 'Leave the ward?', text: wardSize() >= 3 ? 'The others will carry on the shift without you.' : 'Your partner will carry on the shift alone.', yes: 'Leave', no: 'Stay' }
      : { title: 'Quit to the menu?', text: 'Anything since your last checkpoint will be lost.', yes: 'Quit', no: 'Cancel' })) ui('quit');
  });
  add(list, D.piResume, navItem('Settings', () => openSettings()), navItem('Controls', () => openHowTo()), D.piRestart, D.piQuit);
  D.pauseTitle = h('h2', 'dg-h', 'Paused');
  D.pauseNote = h('div', 'dg-pause__note');
  D.pauseNote.hidden = true;
  add(inner, add(h('div', 'dg-pause__head'), D.pauseTitle, D.pauseSub, D.pauseNote), list, D.pauseTask);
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
  track.dataset.noscroll = 'mouse';      // a finger may still scroll the list from here (vertical swipe)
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
  // A finger that lands on the track has not chosen yet: sideways drags the knob, up/down scrolls the list (the
  // scroller sees the press too — data-noscroll="mouse"), a still tap sets the value where it lands. The mouse
  // grabs the knob at once, as before.
  let pend = null;
  const grab = (e) => {
    dragging = true;
    try { track.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    fromX(e.clientX);
    e.preventDefault();
  };
  track.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') { if (e.button === 0) grab(e); return; }
    pend = { id: e.pointerId, x: e.clientX, y: e.clientY };
  });
  track.addEventListener('pointermove', (e) => {
    if (dragging) { fromX(e.clientX); e.preventDefault(); e.stopPropagation(); return; }
    if (!pend || e.pointerId !== pend.id) return;
    const dx = Math.abs(e.clientX - pend.x), dy = Math.abs(e.clientY - pend.y);
    if (dx > 8 && dx > dy * 1.2) { pend = null; grab(e); e.stopPropagation(); }   // the list never sees this drag
    else if (dy > 7) pend = null;                                                    // the list's: a scroll
  });
  const up = (e) => {
    if (pend && e && e.type === 'pointerup' && e.pointerId === pend.id) {
      pend = null;
      fromX(e.clientX);
      queueSave(true);
      sfx('ui_click', 0.6);
      return;
    }
    pend = null;
    if (dragging) { dragging = false; queueSave(true); sfx('ui_click', 0.6); }
  };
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
    toggleRow('thirdPerson', 'See yourself', 'Third person: the camera stands behind you. V, VIEW or D-pad down does the same. Some moments are only seen from inside.'),
    toggleRow('headBob', 'Head bob', 'Camera sway while you walk. Turn it off if it makes you queasy.'),
    choiceRow('jumpscares', 'Jumpscares', [['off', 'Off'], ['normal', 'Normal'], ['more', 'More']],
      'Sudden scares that can come at any time between the story\u2019s own. Off leaves only the story. More: you were warned.'),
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
    for (const k of Object.keys(DEFAULTS)) if (k in G.settings && !/^character/.test(k)) G.settings[k] = DEFAULTS[k];      // (who you are is no setting of this page)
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
  if (U) U.classList.toggle('is-calm', !!G.settings.reduceFlashes);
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
    [['V'], 'See yourself, or look through your own eyes again.'],
    [['1', { t: 'or', s: 'to' }, '0', 'G'], 'Emotes: 1 to 0, any time. Tap G: the last one again. Hold G: all ten, let go on one. Any step ends one, but those marked » come with you: press again to end.'],
    [['Esc', or, 'P'], 'Pause.'],
  ], 'If the mouse cannot be captured, hold the mouse button and drag to look, or turn with the left and right arrows.');

  const touch = controlGroup('Touch', [
    [[zone('Left side')], 'Put your thumb down anywhere: a stick appears. Push it to the edge to run.'],
    [[zone('Everywhere else')], 'Drag to look around.'],
    [[zone('Big button')], 'Use what you are looking at. It shows what it will do. Some things you hold.'],
    [[zone('Torch')], 'Light.'],
    [[zone('Run')], 'Hold to run. You tire quickly.'],
    [[zone('View')], 'See yourself, or look through your own eyes again.'],
    [[zone('Emote')], 'Tap EMOTE, then one. While you dance, tap another below. Any step ends it, but those marked » come with you: tap again to end.'],
    [[zone('Top corner')], 'Pause.'],
  ], 'Left-handed? Swap the sides in Settings.');

  const pad = controlGroup('Gamepad', [
    [[zone('Left stick')], 'Walk.'],
    [[zone('Right stick')], 'Look around.'],
    [['A'], 'Use.'],
    [['Y'], 'Torch.'],
    [['LT', or, 'L3'], 'Run.'],
    [[zone('D-pad down')], 'See yourself, or look through your own eyes again.'],
    [[zone('D-pad up')], 'Emotes: hold up on the D-pad, right stick, let go. LB and RB change it. Any step ends it, but those marked » come with you: tap up to end.'],
    [['Start'], 'Pause.'],
  ]);

  const tips = h('section', 'dg-how__group dg-how__tips');
  add(tips, h('h3', 'dg-how__title', 'On shift'),
    add(h('ul', 'dg-how__list'),
      h('li', null, 'Your task is in the top corner.'),
      h('li', null, 'Lamps above the doors show where you\'re needed.'),
      h('li', null, 'When something can be used, the dot in the middle of the screen opens up. Some things you hold.'),
      h('li', null, 'Read what you find.'),
      h('li', null, 'Wear headphones. Listen.'),
      h('li', null, 'Sudden scares can come at any time. Settings \u203a Jumpscares turns them off, or up.')));

  const duo = h('section', 'dg-how__group dg-how__duo');
  add(duo, h('h3', 'dg-how__title', 'Playing together'),
    add(h('ul', 'dg-how__list'),
      h('li', null, 'Two to four of you, each on your own device.'),
      h('li', null, 'Choose \u201cClock in together\u201d. One of you starts a ward and reads out its four-letter code; up to three others join with it.'),
      h('li', null, 'Anyone can do any task. What one of you finishes is done for everyone.'),
      h('li', null, 'Use with nothing in front of you to leave a marker where you are looking. The others see it for a moment.'),
      h('li', null, 'The ward doesn\u2019t stop for you: pausing does not freeze the night.'),
      h('li', null, 'Not everything you see, they see.')));

  const grid = h('div', 'dg-how__grid');
  const last = add(h('div', 'dg-how__stack'), pad, tips);
  if (G.isTouch) add(grid, touch, desk, last, duo);
  else add(grid, desk, touch, last, duo);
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

/* ------------------------------------------------------ build: duo panel */

// "Clock in together". The panel shows state and emits ui events (duo:host / duo:join / duo:start / duo:leave);
// net.js does the networking and drives the panel back through hud.duo.set(). Without net.js the panel still
// works: it says playing together is not available instead of waiting for ever.
const DUO_PHASES = ['idle', 'hosting', 'joining', 'lobby', 'starting', 'error'];
const DUO = {
  phase: 'idle', view: 'idle',       // view = the phase, or 'join' (code entry) while idle
  code: null, me: null, peer: null, isHost: false, error: '', canContinue: false, continueNight: 0,
  roster: null,                       // net.js: everyone on the ward, me included [{ id, name, slot, color, host, you }]
  max: 4,                             // seats on a ward
  prev: null,                         // the ward as last drawn (Map id → name), for "Bo joined the ward." notices
  fresh: new Map(),                   // id → performance.now() of a row that just filled (it lights up)
  answered: 0,                        // performance.now() of the last hud.duo.set()
  watch: null, notice: '',
  last: null,                         // the last connection attempt { action: 'duo:host'|'duo:join', code } — Try again repeats it
  noRetry: false,                     // this error cannot be retried (Try again goes back to the Start / Join choice)
};

function cleanName(v) {
  return String(v == null ? '' : v).replace(/[^A-Za-z0-9 ]+/g, '').replace(/\s{2,}/g, ' ').replace(/^\s+/, '').slice(0, 12);
}
function cleanCode(v) { return String(v == null ? '' : v).toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4); }
function loadName() { try { return cleanName(localStorage.getItem(NAME_KEY) || '').trim(); } catch { return ''; } }
function saveName(n) { try { localStorage.setItem(NAME_KEY, n); } catch { /* private mode */ } }
function duoName() {
  const n = cleanName(D.duoName.value).trim();
  saveName(n);
  return n || NAME_DEFAULT;
}
function nameOf(x) { return cleanName(x && typeof x === 'object' ? x.name : x).trim(); }

function makeInput({ max, placeholder = '', cap = 'off', enter = 'next', label = '' }) {
  const inp = document.createElement('input');
  inp.type = 'text';
  inp.className = 'dg-input';
  inp.maxLength = max;
  inp.placeholder = placeholder;
  inp.autocomplete = 'off';
  inp.spellcheck = false;
  inp.setAttribute('autocapitalize', cap);
  inp.setAttribute('autocorrect', 'off');
  inp.setAttribute('enterkeyhint', enter);
  if (label) inp.setAttribute('aria-label', label);
  inp.dataset.noscroll = '';
  return inp;
}
/** A selectable row holding a text field: reached by keys it takes the keyboard; a tap focuses the field. */
function fieldRow(label, control, input, cls) {
  const row = h('div', 'dg-field' + (cls ? ' ' + cls : ''));
  row.dataset.nav = '';
  row.dataset.noscroll = '';
  row.tabIndex = -1;
  row._input = input;
  add(row, h('i', 'dg-item__mark'), h('span', 'dg-field__label', label), control);
  row.addEventListener('click', (e) => {
    e.stopPropagation();
    if (document.activeElement !== input) { try { input.focus({ preventScroll: true }); } catch { /* ignore */ } }
  });
  input.addEventListener('focus', () => {
    row.classList.add('is-focus');
    const s = scr.duo;
    if (s && isOpen(s) && s.sel !== row) select(s, row, true);
    // a phone keyboard takes half the screen: keep the field in sight
    afterReal(0.35, () => { if (s && s.scroller && document.activeElement === input) s.scroller.reveal(row); });
  });
  input.addEventListener('blur', () => row.classList.remove('is-focus'));
  return row;
}
function btnRow(...kids) { return add(h('div', 'dg-duo__btns'), ...kids); }

function buildDuo() {
  const p = panelShell('duo', 'Clock in together', () => duoBack());
  D.duo = p.el;
  const body = h('div', 'dg-duo');
  D.duoLead = h('p', 'dg-duo__lead', 'The night shift, two to four of you, each on your own device. One starts a ward; the others join it with its code.');

  D.duoName = makeInput({ max: 12, placeholder: NAME_DEFAULT, cap: 'words', enter: 'next', label: 'Your name' });
  D.duoName.value = loadName();
  D.duoName.addEventListener('input', () => {
    const v = cleanName(D.duoName.value);
    if (v !== D.duoName.value) D.duoName.value = v;
  });
  D.duoName.addEventListener('change', () => saveName(cleanName(D.duoName.value).trim()));
  D.duoNameRow = fieldRow('Your name', add(h('div', 'dg-field__box'), D.duoName), D.duoName, 'dg-field--name');

  const V = D.duoViews = {};
  const view = (name, ...kids) => { const v = add(h('div', 'dg-duo__view dg-duo__view--' + name), ...kids); v.hidden = true; V[name] = v; return v; };

  // idle: start or join
  D.duoHost = navItem('Start a ward', () => duoHost());
  D.duoHost.appendChild(h('span', 'dg-item__note', 'get a code'));
  D.duoJoinOpen = navItem('Join a ward', () => duoView('join', true));
  D.duoJoinOpen.appendChild(h('span', 'dg-item__note', 'have a code'));
  view('idle', add(h('nav', 'dg-duo__list'), D.duoHost, D.duoJoinOpen));

  // join: four big letters
  D.duoCode = makeInput({ max: 9, cap: 'characters', enter: 'go', label: 'Ward code' });
  D.duoCodeBoxes = [];
  const boxes = h('div', 'dg-code');
  boxes.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 4; i++) { const b = h('b', 'dg-code__c'); D.duoCodeBoxes.push(b); boxes.appendChild(b); }
  D.duoCodeRow = fieldRow('Ward code', add(h('div', 'dg-code__wrap'), boxes, D.duoCode), D.duoCode, 'dg-field--code');
  D.duoCodeRow._enter = () => duoJoin();
  D.duoCode.addEventListener('input', () => {
    const v = cleanCode(D.duoCode.value);
    if (v !== D.duoCode.value) D.duoCode.value = v;
    if (DUO.notice) duoNotice('');
    paintCode();
  });
  const caretEnd = () => { const n = D.duoCode.value.length; try { D.duoCode.setSelectionRange(n, n); } catch { /* ignore */ } paintCode(); };
  D.duoCode.addEventListener('focus', caretEnd);
  D.duoCode.addEventListener('click', caretEnd);
  D.duoCode.addEventListener('keyup', paintCode);
  D.duoCode.addEventListener('blur', paintCode);
  D.duoJoin = navItem('Join', () => duoJoin(), 'dg-item--inline dg-item--go');
  D.duoJoinBack = navItem('Back', () => duoView('idle'), 'dg-item--inline');
  view('join', D.duoCodeRow, btnRow(D.duoJoinBack, D.duoJoin));

  // hosting: the code to read out
  D.duoCodeBig = h('div', 'dg-duo__code');
  D.duoHostMsg = h('p', 'dg-duo__msg dg-duo__msg--host');
  D.duoHostWait = h('p', 'dg-duo__msg dg-duo__msg--sub dg-duo__msg--host is-wait');
  D.duoHostCancel = navItem('Cancel', () => duoLeave(), 'dg-item--inline');
  view('hosting', h('div', 'dg-duo__label', 'Your ward code'), D.duoCodeBig, D.duoHostMsg, D.duoHostWait, btnRow(D.duoHostCancel));

  // joining
  D.duoJoinMsg = h('p', 'dg-duo__msg is-wait');
  D.duoJoinCancel = navItem('Cancel', () => duoLeave(), 'dg-item--inline');
  view('joining', D.duoJoinMsg, btnRow(D.duoJoinCancel));

  // lobby: both names, the host clocks in
  D.duoRoster = h('ul', 'dg-duo__roster');
  D.duoCount = h('span', 'dg-duo__count');
  D.duoLobbyCode = h('p', 'dg-duo__wardcode');
  D.duoLobbyMsg = h('p', 'dg-duo__msg');
  D.duoCont = navItem('Continue', () => duoStart(true));
  D.duoContNote = h('span', 'dg-item__note');
  D.duoCont.appendChild(D.duoContNote);
  D.duoStart = navItem('Clock in', () => duoStart(false));
  D.duoStartNote = h('span', 'dg-item__note');
  D.duoStart.appendChild(D.duoStartNote);
  D.duoLeave = navItem('Leave the ward', () => duoLeave(), 'dg-item--small');
  view('lobby', add(h('div', 'dg-duo__label dg-duo__label--row'), h('span', null, 'On shift tonight'), D.duoCount),
    D.duoRoster, D.duoLobbyCode, D.duoLobbyMsg,
    add(h('nav', 'dg-duo__list'), D.duoCont, D.duoStart, D.duoLeave));

  // starting
  D.duoStartLeave = navItem('Leave', () => duoLeave(), 'dg-item--inline');
  view('starting', h('p', 'dg-duo__msg is-wait', 'Clocking in'), btnRow(D.duoStartLeave));

  // error
  D.duoErr = h('p', 'dg-duo__err');
  D.duoRetry = navItem('Try again', () => duoRetry(), 'dg-item--inline');
  // the panel's own "< Back" (header, Esc, B) closes it from here; one Back is enough
  view('error', D.duoErr, btnRow(D.duoRetry));

  D.duoNoticeEl = h('p', 'dg-duo__notice');
  D.duoNoticeEl.setAttribute('role', 'status');
  add(body, D.duoLead, D.duoNameRow, V.idle, V.join, V.hosting, V.joining, V.lobby, V.starting, V.error, D.duoNoticeEl);
  p.body.appendChild(body);
  D.duoHint = h('div', 'dg-panel__hint');
  p.foot.appendChild(D.duoHint);
  const s = makeScreen('duo', p.el, {
    back: () => duoBack(),
    scroller: p.sc,
    initial: () => duoInitial(),
  });
  s.sc = p.sc;
}

function paintCode() {
  const v = D.duoCode.value;
  const focus = document.activeElement === D.duoCode;
  for (let i = 0; i < 4; i++) {
    const b = D.duoCodeBoxes[i];
    b.textContent = v[i] || '';
    b.classList.toggle('is-next', focus && (i === v.length || (v.length === 4 && i === 3)));
  }
  D.duoCodeRow.classList.toggle('is-full', v.length === 4);
}
function duoNotice(text) {
  DUO.notice = text || '';
  if (D.duoNoticeEl) { D.duoNoticeEl.textContent = DUO.notice; D.duoNoticeEl.parentNode.classList.toggle('has-notice', !!DUO.notice); if (DUO.notice) D.duoNoticeEl.scrollIntoView({ block: 'nearest' }); }
}
function duoInitial() {
  switch (DUO.view) {
    case 'join': return D.duoCodeRow;
    case 'hosting': return D.duoHostCancel;
    case 'joining': return D.duoJoinCancel;
    case 'lobby': return DUO.isHost && wardCount() >= 2 ? (DUO.canContinue ? D.duoCont : D.duoStart) : D.duoLeave;
    case 'starting': return D.duoStartLeave;
    case 'error': return D.duoRetry;
    default: return D.duoHost;
  }
}
/** One entry of the ward, cleaned: { key, id, name, slot, color, host, you }. */
function wardEntry(o, i) {
  if (!o) return null;
  const e = typeof o === 'string' ? { name: o } : o;
  const name = nameOf(e.name);
  if (!name) return null;
  const slot = Number.isInteger(e.slot) && e.slot >= 0 && e.slot < MAX_WARD ? e.slot : null;
  const id = e.id != null ? String(e.id) : '';
  return { key: id || 'n:' + name + ':' + i, id, name, slot, color: e.color, ch: e.ch || 'casey', host: !!e.host, you: !!(e.you || e.me === true || e.local === true) };
}
/**
 * Who is on the ward, in slot order, as `DUO.max` places (null = free). From net.js's roster when it sends one, else
 * from G.net (me + peers) when it has a list, else the two-player fields (me / peer / isHost).
 */
function wardList() {
  const net = G.net;
  const max = Math.max(2, Math.min(MAX_WARD, DUO.max | 0 || MAX_WARD));
  let list = null;
  const netMeId = net && net.me && net.me.id != null ? String(net.me.id) : '';
  const hostId = net && net.hostId != null ? String(net.hostId) : '';
  if (Array.isArray(DUO.roster) && DUO.roster.length) {
    list = DUO.roster.map(wardEntry).filter(Boolean);
  } else if (net && Array.isArray(net.peers) && net.peers.length && net.me && nameOf(net.me.name)) {
    list = [wardEntry({ ...net.me, you: true }, 0), ...net.peers.map((p, i) => wardEntry(p, i + 1))].filter(Boolean);
  }
  if (list) {
    if (netMeId && !list.some((e) => e.you)) for (const e of list) if (e.id === netMeId) e.you = true;
    if (!list.some((e) => e.you)) {
      const me = nameOf(DUO.me);
      const m = list.find((e) => e.name === me);
      if (m) m.you = true;
    }
    if (!list.some((e) => e.host)) {
      const hh = (hostId && list.find((e) => e.id === hostId)) || (DUO.isHost && list.find((e) => e.you)) ||
        list.find((e) => e.slot === 0) || (!DUO.isHost && list.find((e) => !e.you));
      if (hh) hh.host = true;
    }
  } else {
    const me = wardEntry({ name: nameOf(DUO.me) || duoName(), slot: DUO.isHost ? 0 : 1, host: DUO.isHost, you: true }, 0);
    const peer = nameOf(DUO.peer) ? wardEntry({ name: nameOf(DUO.peer), slot: DUO.isHost ? 1 : 0, host: !DUO.isHost }, 1) : null;
    list = [me, peer].filter(Boolean);
  }
  // places by slot; an entry without one (or a clash) takes the lowest free place
  const out = new Array(max).fill(null);
  const later = [];
  for (const e of list) {
    if (e.slot != null && e.slot < max && !out[e.slot]) out[e.slot] = e;
    else later.push(e);
  }
  for (const e of later) {
    const i = out.indexOf(null);
    if (i < 0) break;
    out[i] = e;
  }
  return out;
}
function wardCount() { return DUO.view === 'lobby' || DUO.phase === 'lobby' ? wardList().filter(Boolean).length : 1; }
/** Lobby notices when net.js sends none: "Bo joined the ward." / "Bo left the ward. …". */
function wardNotices(wasPhase) {
  const ward = wardList().filter(Boolean);
  const prev = DUO.prev;
  DUO.prev = new Map(ward.map((e) => [e.key, e]));
  if (!prev || (wasPhase !== 'lobby' && wasPhase !== 'hosting')) return null;
  // by id, and by name too (net.js may send ids only once the roster exists): never about me
  const curNames = new Set(ward.map((e) => e.name));
  const prevNames = new Set([...prev.values()].map((e) => e.name));
  const joined = ward.filter((e) => !e.you && !prev.has(e.key) && !prevNames.has(e.name));
  const left = [...prev.values()].filter((e) => !e.you && !ward.some((c) => c.key === e.key) && !curNames.has(e.name)).map((e) => e.name);
  const now = performance.now();
  for (const e of joined) DUO.fresh.set(e.key, now);
  if (joined.length) return joined.map((e) => e.name).join(' and ') + ' joined the ward.';
  if (left.length) return left.join(' and ') + ' left the ward. They can join again with the same code.';
  return null;
}
function duoRender() {
  if (!D.duo) return;
  const v = DUO.view;
  for (const k of Object.keys(D.duoViews)) D.duoViews[k].hidden = k !== v;
  const editing = v === 'idle' || v === 'join';
  D.duoNameRow.hidden = !editing;
  D.duoLead.hidden = !editing;
  D.duo.dataset.view = v;
  let hint = '';
  if (v === 'idle') hint = 'You each need the game open on your own phone or computer, and the internet.';
  else if (v === 'join') { hint = 'Letters only. Spaces and capitals don\u2019t matter.'; paintCode(); }
  else if (v === 'hosting') {
    D.duoCodeBig.textContent = '';
    const code = cleanCode(DUO.code);
    D.duoCodeBig.classList.toggle('is-wait', !code);
    for (let i = 0; i < 4; i++) D.duoCodeBig.appendChild(h('span', null, code[i] || '\u00b7'));
    D.duoCodeBig.setAttribute('aria-label', code ? 'Ward code ' + code.split('').join(' ') : 'Opening a ward');
    D.duoHostMsg.textContent = code ? 'Read it out. Up to three people can join.' : 'Opening a ward';
    D.duoHostMsg.classList.toggle('is-wait', !code);
    D.duoHostWait.textContent = 'Waiting for someone to join';
    D.duoHostWait.hidden = !code;
    hint = 'Keep this screen open until everyone is in.';
  } else if (v === 'joining') {
    const code = cleanCode(DUO.code);
    D.duoJoinMsg.textContent = code ? 'Looking for ward ' + code : 'Looking for the ward';
    hint = 'If nothing happens, check the code with the host.';
  } else if (v === 'lobby') {
    const ward = wardList();
    const max = ward.length;
    const count = ward.filter(Boolean).length;
    const host = ward.find((p) => p && p.host);
    const now = performance.now();
    for (const [id, t] of DUO.fresh) if (now - t > 2500) DUO.fresh.delete(id);
    D.duoRoster.textContent = '';
    for (let i = 0; i < max; i++) {
      const p = ward[i];
      const li = h('li', 'dg-duo__who' + (p ? ' is-on' : ' is-free') + (p && p.you ? ' is-you' : '') + (p && DUO.fresh.has(p.key) ? ' is-new' : ''));
      const color = slotColor(i, p && p.color);
      li.style.setProperty('--pc', color);
      li.style.setProperty('--pcg', rgba(color, 0.6));
      add(li, h('i', 'dg-duo__dot'), h('span', 'dg-duo__name', p ? p.name : 'Free'),
        p && p.you ? h('span', 'dg-duo__you', 'you') : null,
        p && p.host ? h('span', 'dg-duo__role', 'host') : null,
        p && G.who ? h('span', 'dg-duo__ch', G.who.name(p.you ? G.settings.character : p.ch)) : null,
        p && p.you && G.who ? D.duoChange || (D.duoChange = navItem('Change', () => G.who.open({ from: 'lobby', onPick: () => duoRender() }).then(() => { if (scr.duo && isOpen(scr.duo) && itemsOf(scr.duo).includes(D.duoChange)) select(scr.duo, D.duoChange, true); }), 'dg-duo__change')) : null);
      D.duoRoster.appendChild(li);
    }
    D.duoCount.textContent = count + ' / ' + max;
    const code = cleanCode(DUO.code || (G.net && G.net.code));
    D.duoLobbyCode.textContent = '';
    if (count >= max) D.duoLobbyCode.textContent = 'The ward is full.';
    else if (code.length === 4) add(D.duoLobbyCode, h('span', 'dg-duo__wardcode-l', 'Ward code'), h('b', null, code));
    D.duoLobbyCode.hidden = !D.duoLobbyCode.textContent;
    const ready = DUO.isHost && count >= 2;
    D.duoStart.hidden = !ready;
    D.duoCont.hidden = !(ready && DUO.canContinue);
    const n = DUO.continueNight | 0;
    D.duoCont.querySelector('.dg-item__label').textContent = n >= 1 ? 'Continue \u2014 Night ' + n : 'Continue';
    D.duoContNote.textContent = n >= 1 && n <= DAYS.length ? DAYS[n - 1] : '';
    D.duoStart.querySelector('.dg-item__label').textContent = DUO.canContinue ? 'Clock in \u2014 Monday' : 'Clock in';
    D.duoStartNote.textContent = count + ' on shift';
    const hostName = host && !host.you ? host.name : nameOf(DUO.peer);
    D.duoLobbyMsg.textContent = DUO.isHost ? (ready ? '' : 'Waiting for someone to join') : 'Waiting for ' + (hostName || 'the host') + ' to clock in';
    D.duoLobbyMsg.classList.toggle('is-wait', !ready);
    D.duoLobbyMsg.hidden = ready;
    hint = !DUO.isHost ? 'The host clocks in for everyone.' : ready ? 'When you clock in, everyone starts.' : 'Read out the code. Up to three people can join.';
  } else if (v === 'error') {
    D.duoErr.textContent = DUO.error ? String(DUO.error) : 'Something went wrong.';
    D.duoRetry.querySelector('.dg-item__label').textContent = duoCanRetry() ? 'Try again' : 'Start again';
    hint = 'You can always clock in alone from the title screen.';
  } else if (v === 'starting') {
    hint = '';
  }
  D.duoHint.textContent = hint;
  duoNotice(DUO.notice);
  if (scr.duo && scr.duo.sc) scr.duo.sc.refresh();
}
/** Switch view and put the selection where it belongs. focusField: a tap on "Join a ward" brings up the keyboard. */
function duoView(v, focusField) {
  const was = DUO.view;
  DUO.view = v;
  if (v !== 'join' && v !== 'idle') DUO.phase = v;
  if (was !== v) duoNotice('');
  duoRender();
  const s = scr.duo;
  if (!s || !isOpen(s)) return;
  if (was !== v && s.sc) s.sc.to(0);
  const want = duoInitial();
  const items = itemsOf(s);
  select(s, items.includes(want) ? want : items[0] || null, true);
  if (focusField && v === 'join') { try { D.duoCode.focus({ preventScroll: true }); } catch { /* ignore */ } }
  else if (document.activeElement && document.activeElement.tagName === 'INPUT' && D.duo.contains(document.activeElement)) {
    document.activeElement.blur();
  }
}
/** Emit an action that net.js must answer; if nothing answers, say so rather than wait for ever. */
function duoAsk(action, extra, phase, seconds) {
  DUO.error = '';
  DUO.phase = phase;
  if (phase === 'joining') DUO.code = extra.code;
  if (phase === 'hosting') DUO.code = null;
  if (phase === 'hosting' || phase === 'joining') DUO.last = { action, code: phase === 'joining' ? extra.code : null };
  DUO.noRetry = false;
  const t0 = performance.now();
  DUO.watch = cancel(DUO.watch);
  duoView(phase);
  DUO.watch = afterReal(G.net ? seconds : 2.5, () => {
    DUO.watch = null;
    if (DUO.phase !== phase || !isOpen(scr.duo)) return;
    if (phase === 'starting') {
      if (G.state !== 'menu') return;
      duoView('lobby');
      duoNotice('The shift didn\u2019t start. Try again.');
      return;
    }
    if (DUO.answered >= t0) return;
    DUO.noRetry = !G.net;
    DUO.error = G.net
      ? 'No answer from the ward. Check your connection and try again.'
      : 'Playing together isn\u2019t available in this copy of the game. You can still clock in on your own.';
    duoView('error');
  });
  ui(action, extra);
}
function duoHost() {
  const name = duoName();
  duoAsk('duo:host', { name }, 'hosting', 25);
}
function duoJoin() {
  const code = cleanCode(D.duoCode.value);
  if (code.length < 4) {
    duoNotice('A ward code is four letters.');
    D.duoCodeRow.classList.remove('is-shake');
    void D.duoCodeRow.offsetWidth;
    D.duoCodeRow.classList.add('is-shake');
    try { D.duoCode.focus({ preventScroll: true }); } catch { /* ignore */ }
    return;
  }
  D.duoCode.blur();
  duoAsk('duo:join', { code, name: duoName() }, 'joining', 25);
}
function duoStart(cont) {
  if (!DUO.isHost || DUO.phase !== 'lobby') return;
  duoAsk('duo:start', { cont: !!cont }, 'starting', 20);
}
function duoLeave() {
  DUO.watch = cancel(DUO.watch);
  const was = DUO.phase;
  DUO.phase = 'idle';
  DUO.code = null; DUO.peer = null; DUO.isHost = false; DUO.error = ''; DUO.roster = null; DUO.prev = null;
  if (was !== 'idle' && was !== 'error') ui('duo:leave');
  duoView('idle');
}
function duoCanRetry() { return !DUO.noRetry && !!DUO.last && (DUO.last.action === 'duo:host' || cleanCode(DUO.last.code).length === 4); }
/** Try again: repeat the last host / join (net.js leaves any half-open attempt first); otherwise back to the choice. */
function duoRetry() {
  DUO.watch = cancel(DUO.watch);
  DUO.error = '';
  if (duoCanRetry()) {
    if (DUO.last.action === 'duo:host') duoHost();
    else duoAsk('duo:join', { code: cleanCode(DUO.last.code), name: duoName() }, 'joining', 25);
    return;
  }
  DUO.phase = 'idle';
  duoView('idle');
}
function duoBack() {
  if (DUO.view === 'join') { duoView('idle'); return; }
  if (DUO.phase === 'hosting' || DUO.phase === 'joining' || DUO.phase === 'lobby' || DUO.phase === 'starting') { duoLeave(); return; }
  closeDuo();
}
function openDuo() {
  if (!R) return;
  if (DUO.phase === 'error' || DUO.phase === 'idle') { DUO.phase = 'idle'; DUO.view = DUO.view === 'join' ? 'join' : 'idle'; }
  duoRender();
  if (!isOpen(scr.duo)) openScreen(scr.duo);
  scr.duo.sc.refresh();
}
function closeDuo() {
  if (!scr.duo) return;
  if (document.activeElement && D.duo.contains(document.activeElement)) { try { document.activeElement.blur(); } catch { /* ignore */ } }
  closeScreen(scr.duo);
}
// net.js refusals may come as a reason word instead of a sentence
const DUO_ERRORS = {
  full: 'That ward is full. Four people are already on shift.',
  started: 'That ward has already clocked in. Ask them to start a new one after this shift.',
  version: 'You and the host have different versions of the game. Both of you reload the page and try again.',
};
/**
 * hud.duo.set: net.js reports the state of the ward. Any field may be left out.
 * Ward fields: roster [{ id, name, slot, color, host, you }] (everyone, me included), max (seats, default 4); count is
 * accepted and ignored (the roster says it). Without a roster the two-player fields me / peer are used.
 */
function duoSet(o = {}) {
  if (!R || !o || typeof o !== 'object') return;
  DUO.answered = performance.now();
  const wasPhase = DUO.phase;
  const wasReady = DUO.isHost && wardCount() >= 2;
  for (const k of ['code', 'me', 'peer', 'isHost', 'error', 'canContinue', 'continueNight']) if (k in o) DUO[k] = o[k];
  if ('roster' in o) DUO.roster = Array.isArray(o.roster) ? o.roster.slice(0, MAX_WARD) : null;
  if ('max' in o && Number(o.max) >= 2) DUO.max = Math.min(MAX_WARD, Number(o.max) | 0);
  if (o.me && typeof o.me === 'object') DUO.me = o.me.name;
  if (o.peer && typeof o.peer === 'object') DUO.peer = o.peer.name;
  if (typeof DUO.error === 'string' && DUO_ERRORS[DUO.error]) DUO.error = DUO_ERRORS[DUO.error];
  DUO.isHost = !!DUO.isHost;
  DUO.canContinue = !!DUO.canContinue;
  const phase = o.phase && DUO_PHASES.includes(o.phase) ? o.phase : DUO.phase;
  if (phase === 'idle' || phase === 'error' || phase === 'joining') { DUO.prev = null; DUO.roster = null; }
  const auto = phase === 'lobby' || phase === 'hosting' ? wardNotices(wasPhase) : null;
  const notice = 'notice' in o ? o.notice : auto;
  const hasNotice = 'notice' in o || auto != null;
  if (o.phase && DUO_PHASES.includes(o.phase)) {
    // what Try again repeats (also when net.js began the attempt itself, e.g. the ?duo= test query)
    if (o.phase === 'hosting') DUO.last = { action: 'duo:host', code: null };
    else if (o.phase === 'joining' && cleanCode(DUO.code).length === 4) DUO.last = { action: 'duo:join', code: cleanCode(DUO.code) };
    DUO.noRetry = o.phase === 'error' && o.retry === false;
    if (o.phase !== DUO.phase && o.phase !== 'starting') DUO.watch = cancel(DUO.watch);
    if (o.phase === 'lobby' && DUO.phase !== 'lobby') sfx('ui_click', 0.8);
    DUO.phase = o.phase;
    // notice: a line in the panel (net.js: "Lala left the ward."); set after the view switch, which clears it
    if (!(o.phase === 'idle' && DUO.view === 'join')) {
      let keepSel = o.phase === DUO.view && isOpen(scr.duo) ? scr.duo.sel : null;
      if (keepSel === D.duoLeave && !wasReady) keepSel = null;     // Clock in just appeared: it takes the selection
      duoView(o.phase);
      if (hasNotice) duoNotice(notice);
      // a roster update in the lobby keeps the selection where the player left it (when it is still there)
      if (keepSel && keepSel !== scr.duo.sel && itemsOf(scr.duo).includes(keepSel)) select(scr.duo, keepSel, true);
      return;
    }
  }
  if (hasNotice) DUO.notice = notice || '';
  duoRender();
  // in the lobby, Clock in appears with the second player (it takes the selection from Leave) and goes with the last
  const s = scr.duo;
  if (DUO.view === 'lobby' && s && isOpen(s)) {
    const ready = DUO.isHost && wardCount() >= 2;
    const sel = s.sel;
    if ((ready && !wasReady && (!sel || sel === D.duoLeave)) || (sel && (sel.hidden || sel.closest('[hidden]')))) select(s, duoInitial(), true);
  }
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
/** Close (or, for a terminal still typing, finish) whatever is being read. force = close outright (Esc). */
function closeReader(force) {
  const top = stack[stack.length - 1];
  if (!top) return false;
  if (top === scr.note) { tryCloseNote(); return true; }
  if (top === scr.terminal) { terminalTap(!!force); return true; }
  if (top === scr.clipping) { tryCloseClipping(); return true; }
  return false;
}
// While the pointer is locked, clicks never reach an overlay: any click then means "close" (or rings the bell).
function onLockedMouseDown(e) {
  if (!document.pointerLockElement) return;
  if (closeReader(false)) return;
  if (S.bell && !stack.length && e.button === 0) pressBell();
}
// Esc is swallowed by the browser while the mouse is captured; input.js tells us the lock went instead.
function onPointerLock(e) {
  if (e && e.locked === false && e.byUser) closeReader(true);
  // the browser will not capture the mouse here (an embedded preview, a policy): say how to look instead, once
  if (e && e.denied && !S.lockToast && G.state === 'playing') {
    S.lockToast = true;
    hud.toast('The mouse can\u2019t be captured here. Hold the left button and drag to look.', 6);
  }
}

/**
 * Hold the player's input off while something is being read. input.setBlocked keeps it off even if the game calls
 * setEnabled(true) in the meantime (resume from pause); older input stand-ins fall back to setEnabled.
 */
const legacyBlocks = { n: 0, was: null };
function blockInput(key, on) {
  const inp = mods.input;
  if (!inp) return;
  try {
    if (typeof inp.setBlocked === 'function') { inp.setBlocked('hud:' + key, on); return; }
    if (typeof inp.setEnabled !== 'function') return;
    if (on) {
      if (legacyBlocks.n++ === 0) { legacyBlocks.was = !inp.input || !!inp.input.enabled; inp.setEnabled(false); inp.setTouchVisible?.(false); }
    } else if (legacyBlocks.n > 0 && --legacyBlocks.n === 0) {
      if (legacyBlocks.was && G.state !== 'paused' && G.state !== 'menu') inp.setEnabled(true);
      inp.setTouchVisible?.(null);
    }
  } catch { /* input is optional */ }
}

/* ------------------------------------------------- build: ending + credits */

function buildEnding() {
  const e = D.ending = h('div', 'dg-ending');
  const inner = h('div', 'dg-ending__inner');
  D.endSub = h('div', 'dg-ending__sub');
  D.endTitle = h('h2', 'dg-ending__title');
  D.endLines = h('div', 'dg-ending__lines');
  D.endBtns = h('div', 'dg-ending__btns');
  D.endSig = h('div', 'dg-ending__sig');
  add(inner, h('i', 'dg-ending__sliver'), D.endSub, D.endTitle, h('i', 'dg-ending__rule'), D.endLines, D.endBtns, D.endSig);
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
  R.classList.toggle('is-debug', !!G.debug);
  R.dataset.state = G.state;
  // Slats and the threat pulse belong to the view, not the interface: they live in a sibling layer that paints
  // under the touch controls (#touch is z-index 20, this is 10, #hud is 30).
  U = h('div', 'dg-under');
  U.setAttribute('aria-hidden', 'true');
  U.dataset.state = G.state;
  if (R.parentNode) R.parentNode.insertBefore(U, R); else document.body.appendChild(U);

  buildGameLayer();
  buildNote();
  buildTerminal();
  buildClipping();
  buildEnding();
  buildMenu();
  buildPause();
  buildSettings();
  buildHowTo();
  buildDuo();
  buildConfirm();

  // paint order = DOM order
  add(U, D.slats, D.threat);
  add(R, D.game, D.bell, D.tut, D.toasts, D.subs, D.card, D.flash, D.terminal, D.clipping, D.note, D.ending, D.credits,
    D.menu, D.duo, D.pause, D.settings, D.how, D.confirm, D.rotate, D.debug);

  hud.settingsPanel.el = D.settings;
  S.touch = null;
  syncTouch();
  paintSettings();

  events.on('state', onState);
  events.on('settings', () => paintSettings());
  events.on('inputmode', syncTouch);
  events.on('pointerlock', onPointerLock);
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
  grab('sig', './signature.js');

  S.last = performance.now();
  const watchdog = () => {
    S.raf = requestAnimationFrame(watchdog);
    if (performance.now() - S.lastUpdate > 250) tick();
  };
  S.raf = requestAnimationFrame(watchdog);

  G.hud = hud;
  return hud;
}

/** The touch layout follows the device in use (a touch laptop driven by its keyboard gets the desktop HUD). */
function syncTouch() {
  if (!R) return;
  const t = inputMode() === 'touch';
  if (t === S.touch) return;
  S.touch = t;
  R.classList.toggle('is-touch', t);
  if (U) U.classList.toggle('is-touch', t);
  D.prompt.classList.toggle('is-on', !!S.prompt && !t);
  if (S.term) paintTerminalHint();
  if (S.clip) paintClippingHint();
  updateItemsW();
}

function onState({ state, prev }) {
  if (!R) return;
  R.dataset.state = state;
  if (U) U.dataset.state = state;
  if (prev === 'paused' && state !== 'paused' && isOpen(scr.pause)) hud.hidePause();
  if ((state === 'playing' || state === 'cutscene') && isOpen(scr.menu)) hud.hideMenu();
  if (state === 'menu') { S.rotateT = 0; D.rotate.classList.remove('is-quiet'); }        // said once a sitting, not after every scene
}
function onResize() {
  for (const s of stack) if (s.scroller) s.scroller.refresh();
  updateItemsW();
  S.wpMode = '';
  if (S.term) measureTerminal();
}

/** Desktop: the mouse is not captured during play (the browser refused for a moment): say how to get it back. */
function updateLockHint(dt) {
  const inp = mods.input && mods.input.input;
  const want = !!inp && !G.isTouch && G.state === 'playing' && !stack.length && !S.bell && S.visible &&
    inp.mode === 'mouse' && !inp.locked && !inp.fallback;
  S.lockHintT = want ? S.lockHintT + dt : 0;
  const on = S.lockHintT > 0.9;
  if (on !== !!S.lockHintOn) { S.lockHintOn = on; D.lockHint.classList.toggle('is-on', on); }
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
    if (S.term && !S.term.done) runTerminal(dt);
  }
  syncTouch();
  updateStamina(dt);
  if (S.tut && (++tutN & 7) === 0) tutPlace();
  updateWaypoint();
  if (S.pings.length) updatePings(dt);
  if (S.roster.length) updateRoster(dt);
  updateLockHint(dt);
  if (stack.length) pollPad(dt);
  else if (S.bell) pollBell();
  if (G.isTouch && S.rotateT < 8 && (G.state === 'playing' || G.state === 'cutscene' || G.state === 'ending') && window.innerHeight > window.innerWidth) {
    S.rotateT += dt;
    if (S.rotateT >= 8) D.rotate.classList.add('is-quiet');
  }
}

/* ------------------------------------------------------------ api: screens */

// Endings already seen are shown as one faint line under the menu: their names, no counter (design spec).
const ENDING_NAMES = [
  [/bed.?9|bed_?nine|main|caught|f1\b/i, 'Bed 9'],
  [/went|early|rule|broke|room.?9|f2\b/i, 'You went in there'],
];
function endingName(id) {
  const str = String(id == null ? '' : id).trim();
  for (const [re, name] of ENDING_NAMES) if (re.test(str)) return name;
  return str.replace(/[_-]+/g, ' ');
}

/**
 * Main menu: "Continue — Night n" (only when canContinue; ui continue), "Clock in" (ui start; asks first when a week is
 * running), "Settings", "How to play", and "Credits" once `endings` is not empty. `night` (1..5) is the night to continue
 * (default: read from the save). Endings seen are named faintly at the bottom; there is no counter.
 */
function showMenu({ canContinue = false, endings = [], night = 0 } = {}) {
  if (!R) return;
  releasePointer();
  // anything modal or transient from the game goes away
  if (isOpen(scr.confirm)) confirmDone(false);
  if (G.who) G.who.close();
  paintWho();
  closeScreen(scr.settings);
  closeScreen(scr.how);
  closeDuo();
  closeScreen(scr.pause);
  dropNote();
  hideEnding(true);
  if (DUO.phase === 'starting') { DUO.watch = cancel(DUO.watch); DUO.phase = DUO.view = (G.net && G.net.duo) ? 'lobby' : 'idle'; }
  if (S.credits) creditsDone(true);
  reset();

  D.miContinue.hidden = !canContinue;
  let day = '';
  let n = 0;
  if (canContinue) {
    n = night | 0;
    if (!n) { try { const save = loadSave(); n = save ? save.night | 0 : 0; } catch { n = 0; } }
    if (n >= 1 && n <= DAYS.length) day = DAYS[n - 1];
  }
  D.miContinue.querySelector('.dg-item__label').textContent = n >= 1 ? 'Continue \u2014 Night ' + n : 'Continue';
  D.miContinueNote.textContent = day;
  const seen = [];
  for (const id of (Array.isArray(endings) ? endings : [])) {
    const name = endingName(id);
    if (name && !seen.includes(name)) seen.push(name);
  }
  D.miCredits.hidden = seen.length === 0;
  D.menuEndings.textContent = '';
  for (const name of seen) add(D.menuEndings, add(h('span', 'dg-menu__seen'), h('i'), h('span', null, name)));
  D.menuHint.textContent = '';
  if (inputMode() !== 'touch') {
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
    if (G.who) G.who.close();
    closeScreen(scr.settings);
    closeScreen(scr.how);
    closeDuo();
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

function speakerKey(id) { return String(id).trim().toLowerCase().replace(/[_\s]+/g, ' '); }
function speakerInfo(speaker) {
  const id = String(speaker).trim();
  const key = speakerKey(id);
  const known = SPEAKERS[key] || SPEAKERS[key.replace(/ /g, '')] || SPEAKERS[key.replace(/^(mr|mrs|ms)\.? /, '')];
  if (known) return known;
  // unregistered: show the id itself ("night_nurse" → "night nurse"; CSS upper-cases it)
  const info = { name: id.replace(/[_-]+/g, ' ').trim() || id, color: SPEAKER_TINTS[hashStr(key) % SPEAKER_TINTS.length] };
  SPEAKERS[key] = info;
  return info;
}
function autoSeconds(text) { return clamp(1.7 + text.length * 0.058, 2.4, 10); }
/**
 * Design rule: a subtitle card holds at most ~90 characters (two lines); longer lines become consecutive cards,
 * cut at sentence breaks. Among the breaks that fit, the one that shares the text most evenly between the cards
 * wins, so "Bed 1 … Go with it." and "Bed 2 … Go with that too." each get their own card.
 */
const isSentenceEnd = (c) => c === '.' || c === '!' || c === '?' || c === '\u2026';
const isClauseEnd = (c) => c === ',' || c === ';' || c === ':' || c === '\u2014';
function findBreak(rest, target, lo, hi, test) {
  let best = -1, bestD = Infinity;
  for (let i = Math.max(1, lo); i <= hi && i < rest.length; i++) {
    if (rest[i] !== ' ' || (test && !test(rest[i - 1]))) continue;
    const d = Math.abs(i - target);
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}
function splitCards(text, max = 90) {
  let rest = text.trim();
  if (rest.length <= max) return [rest];
  const out = [];
  while (rest.length > max) {
    const target = rest.length / Math.ceil(rest.length / max);
    let cut = findBreak(rest, target, Math.floor(max * 0.2), max, isSentenceEnd);
    if (cut < 0) cut = findBreak(rest, target, Math.floor(max * 0.45), max, isClauseEnd);
    if (cut < 0) cut = findBreak(rest, target, Math.floor(max * 0.45), max, null);
    if (cut < 0) cut = rest.lastIndexOf(' ', max);
    if (cut <= 0) cut = max;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}
/** How many lines `text` takes in this slot as it is styled right now (the slot must be laid out). */
function lineCount(slot, text) {
  const box = slot.onEl.parentNode;
  slot.onEl.textContent = '';
  slot.offEl.textContent = text;
  const lh = parseFloat(getComputedStyle(box).lineHeight);
  const hgt = box.getBoundingClientRect().height;
  return lh > 0 && hgt > 0 ? Math.round(hgt / lh) : 1;
}
/** Split at 90 characters, then keep tightening until no card needs a third line at this screen and text size. */
function fitCards(slot, text) {
  let max = 90;
  let cards = splitCards(text, max);
  for (let tries = 0; tries < 6; tries++) {
    let worst = 0;
    for (const c of cards) worst = Math.max(worst, lineCount(slot, c));
    if (worst <= 2 || max <= 34) break;
    max = Math.max(34, Math.floor(max * (worst > 3 ? 0.6 : 0.8)));
    cards = splitCards(text, max);
  }
  return cards;
}
/**
 * Subtitle styles. Accepts 'distant', 'small grey', ['small', 'grey'] or { small: true, grey: true, distant: true }:
 *   small    a size down                         grey     no speaker tint, grey text
 *   distant  dimmer (heard from far off)         muffled  = small + grey (the line through the wall)
 */
const STYLE_FLAGS = ['small', 'grey', 'distant'];
function styleFlags(style, into) {
  if (!style) return into;
  if (typeof style === 'string') {
    for (const w of style.toLowerCase().split(/[\s,+|]+/)) {
      if (w === 'muffled' || w === 'wall') { into.small = true; into.grey = true; }
      else if (w === 'gray') into.grey = true;
      else if (w === 'dim' || w === 'far') into.distant = true;
      else if (STYLE_FLAGS.includes(w)) into[w] = true;
    }
  } else if (Array.isArray(style)) {
    for (const w of style) styleFlags(w, into);
  } else if (typeof style === 'object') {
    for (const k of STYLE_FLAGS) if (style[k]) into[k] = true;
    if (style.muffled) { into.small = true; into.grey = true; }
    if (style.gray) into.grey = true;
  }
  return into;
}
/** subtitle(speaker, text, 4) or subtitle(speaker, text, { seconds, style, small, grey, distant }). */
function lineOpts(arg) {
  const o = { seconds: 0, small: false, grey: false, distant: false };
  if (typeof arg === 'number') { o.seconds = arg; return o; }
  if (arg && typeof arg === 'object') {
    if (arg.seconds > 0) o.seconds = Number(arg.seconds);
    styleFlags(arg, o);
    styleFlags(arg.style, o);
  }
  return o;
}
function showLine(slot, speaker, text, arg) {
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
  const o = lineOpts(arg);
  if (slot.name) {
    // "DANI (distant)" / "OKORO (pad)": the bracket is a stage direction, not part of the name
    let id = speaker != null ? String(speaker).trim() : '';
    const m = /^(.*?)\s*\(([^)]*)\)\s*$/.exec(id);
    if (m) {
      id = m[1];
      if (/distant|far|off/i.test(m[2])) o.distant = true;
      if (/muffled|wall/i.test(m[2])) { o.small = true; o.grey = true; }
    }
    const info = id !== '' ? speakerInfo(id) : null;
    slot.name.hidden = !info;
    if (info && !o.grey) slot.el.style.setProperty('--sp', info.color); else slot.el.style.removeProperty('--sp');
    if (info) slot.name.textContent = info.name;
    slot.el.classList.toggle('is-italic', !!(info && info.italic));
    slot.el.classList.toggle('is-system', !!(info && info.system));
  }
  slot.el.classList.toggle('is-small', o.small);
  slot.el.classList.toggle('is-grey', o.grey);
  slot.el.classList.toggle('is-distant', o.distant);
  if (slot.el.classList.contains('is-gone')) {
    slot.el.classList.remove('is-gone');
    void slot.el.offsetWidth;
  }
  typeDone(slot);
  slot.full = null;
  const cards = fitCards(slot, text);
  slot.offEl.textContent = '';
  let total = 0;
  if (o.seconds > 0) total = o.seconds; else for (const c of cards) total += autoSeconds(c);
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
/**
 * Spoken line. Resolves when its time is up or when another line replaces it. The third argument is seconds or
 * { seconds, style } (style: 'small' | 'grey' | 'distant' | 'muffled', combinable; or the flags directly:
 * { small: true, grey: true }). Time defaults from the length. At most two lines show at once: longer text is
 * split at sentence breaks into consecutive cards inside the one promise.
 */
function subtitle(speaker, text, opts) { return showLine(S.sub, speaker, text, opts); }
/** The player's own thought: italic, no speaker, shown above the spoken line. Second argument as for subtitle. */
function thought(text, opts) { return showLine(S.thought, null, text, opts); }
/** Register speakers in one go: { DANI: { name: 'Dani', color: '#ecd27c' }, … } (cast.js SPEAKERS). */
function setSpeakers(map) {
  if (!map || typeof map !== 'object') return;
  for (const id of Object.keys(map)) {
    const v = map[id];
    hud.registerSpeaker(id, typeof v === 'string' ? { color: v } : (v || {}));
  }
}

/** Card on black (with `until`: it stays up until that promise settles, a thin line showing `progress()` 0..1). style: 'night' (default) | 'time' | 'red' | 'quiet' | 'over' (no black). Resolves after `seconds`. */
function titleCard({ big = '', small = '', seconds = 4, style = 'night', until = null, progress = null } = {}) {
  if (!R) return Promise.resolve();
  let waiting = !!until;
  if (until) Promise.resolve(until).then(() => { waiting = false; }, () => { waiting = false; });
  if (!D.cardLine) { D.cardLine = document.createElement('i'); D.cardLine.className = 'dg-card__line'; D.cardLine.setAttribute('aria-hidden', 'true'); D.card.appendChild(D.cardLine); }
  D.cardLine.classList.remove('is-on');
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
    const close = () => {
      if (waiting && S.card === card) {
        const k = progress ? clamp01(+progress() || 0) : 0;
        D.cardLine.classList.add('is-on');
        D.cardLine.style.setProperty('--k', k.toFixed(3));
        card.hold = after(0.12, close);
        return;
      }
      D.cardLine.classList.remove('is-on');
      card.resolve = null;
      D.card.classList.remove('is-text');
      resolve();
      // stay black a moment longer so a following card or fade can take over without a flash of the scene
      card.out = after(0.45, () => {
        if (S.card === card) { S.card = null; D.card.classList.remove('is-on'); }
      });
    };
    card.hold = after(Math.max(0.5, seconds), close);
  });
}

/**
 * "02:14" top-right, or null to hide. A change of one minute rolls the digits that changed; a jump (a task
 * snapping the clock forward) spins every changed column through the digits in between over 0.6 s.
 */
function setClock(text) {
  if (!R) return;
  text = text == null || text === '' ? null : String(text);
  if (text === S.clock) return;
  const wasShown = !!S.clock;
  S.clock = text;
  D.clock.classList.toggle('is-on', !!text);
  if (!text) { S.clockMin = -1; return; }
  const m = /^(\d)(\d):(\d)(\d)$/.exec(text);
  if (!m) {                                        // not a time: show it as it is
    stopClockRoll();
    S.clockPlain = true; S.clockMin = -1; S.clockDigits = null;
    D.clock.classList.add('is-plain');
    D.clockText.textContent = text;
    return;
  }
  if (S.clockPlain) { S.clockPlain = false; D.clock.classList.remove('is-plain'); D.clockText.textContent = ''; }
  const digits = [m[1], m[2], m[3], m[4]];
  const minutes = (+m[1] * 10 + +m[2]) * 60 + (+m[3] * 10 + +m[4]);
  const prev = S.clockDigits;
  const delta = S.clockMin >= 0 ? (minutes - S.clockMin + 1440) % 1440 : 0;
  S.clockMin = minutes;
  S.clockDigits = digits;
  stopClockRoll();
  const still = !wasShown || !prev || document.hidden ||
    (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const jump = delta > 1 && delta < 1439;
  let lag = 0;
  for (let i = 3; i >= 0; i--) {                   // minutes first, like a counter
    const cell = D.clockCells[i];
    const to = digits[i];
    const from = prev ? prev[i] : to;
    if (still || from === to || typeof cell.animate !== 'function') { setClockCell(cell, to); continue; }
    // the strip of digits this column passes through, old at the top
    const seq = [from];
    if (jump) {
      const d = +from;
      const mod = CLOCK_MOD[i];                    // a tens-of-minutes wheel only carries 0..5
      const steps = (+to - d + mod) % mod || mod;
      const stride = steps > 5 ? 2 : 1;            // a long way round: every other digit is enough for the eye
      for (let k = stride; k < steps; k += stride) seq.push(String((d + k) % mod));
    }
    seq.push(to);
    cell.textContent = '';
    const strip = h('span', 'dg-clock__strip');
    for (const ch of seq) strip.appendChild(h('b', null, ch));
    cell.appendChild(strip);
    cell.classList.add('is-rolling');
    const dur = jump ? 600 : 300;
    const anim = strip.animate(
      [{ transform: 'translateY(0)' }, { transform: 'translateY(' + (-(seq.length - 1) / seq.length * 100).toFixed(3) + '%)' }],
      { duration: dur - lag, delay: lag, easing: jump ? 'cubic-bezier(.3, 0, .15, 1)' : 'cubic-bezier(.3, .7, .2, 1)', fill: 'both' });
    const rec = { anim, cell, to };
    anim.onfinish = () => {
      const k = S.clockAnims.indexOf(rec);
      if (k >= 0) S.clockAnims.splice(k, 1);
      setClockCell(cell, to);
    };
    S.clockAnims.push(rec);
    if (jump) lag += 45;
  }
  if (!still) {
    D.clock.classList.remove('is-tick');
    void D.clock.offsetWidth;
    D.clock.classList.add('is-tick');
  }
}
const CLOCK_MOD = [3, 10, 6, 10];
function setClockCell(cell, ch) {
  cell.classList.remove('is-rolling');
  if (cell.firstChild && cell.firstChild.nodeName === 'B' && cell.childNodes.length === 1) cell.firstChild.textContent = ch;
  else { cell.textContent = ''; cell.appendChild(h('b', null, ch)); }
}
function stopClockRoll() {
  const list = S.clockAnims.splice(0);
  for (const rec of list) {
    rec.anim.onfinish = null;
    try { rec.anim.cancel(); } catch { /* ignore */ }
    setClockCell(rec.cell, rec.to);
  }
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

/**
 * Held things: [{ id, label?, count? }]. `id` picks the drawn icon — badge, mint, tray, cup, teeth, biscuits, key,
 * glasses, medal, slipper, torch (plus keycard, keys, battery, note, pills, clipboard, phone, syringe) — and a default
 * label. `icon` is accepted in place of `id`; a 1–2 character string is shown as a glyph.
 */
function setItems(items) {
  if (!R) return;
  const list = Array.isArray(items) ? items.filter(Boolean) : [];
  const sig = list.map((it) => (it.id || '') + '|' + (it.icon || '') + '|' + (it.label || '') + '|' + (it.count ?? '')).join('\n');
  if (sig === S.itemsSig) return;
  const old = S.itemKeys || [];
  S.itemsSig = sig;
  const keys = [];
  D.items.textContent = '';
  for (const it of list) {
    const raw = String(it.icon || it.id || '');
    const known = iconName(raw) || iconName(it.id);
    const label = String(it.label || ITEM_LABELS[known] || String(it.id || '').replace(/[_-]+/g, ' '));
    const key = String(it.id || known || label);
    keys.push(key);
    const li = h('li', 'dg-items__i' + (old.includes(key) ? '' : ' is-new'));
    if (known || raw.length > 2 || !raw) li.appendChild(svgIcon(known));
    else li.appendChild(h('span', 'dg-ico dg-ico--glyph', raw));
    li.appendChild(h('span', 'dg-items__l', label));
    if (it.count != null && it.count !== 1) li.appendChild(h('span', 'dg-items__n', '\u00d7' + it.count));
    D.items.appendChild(li);
  }
  S.itemKeys = keys;
  D.items.classList.toggle('is-on', list.length > 0);
  updateItemsW();
}
/** Desktop: subtitles keep clear of the held-item column bottom-left (css: .has-items, --items-w). */
function updateItemsW() {
  if (!R) return;
  const on = D.items.classList.contains('is-on') && !S.touch;
  R.classList.toggle('has-items', on);
  if (on) R.style.setProperty('--items-w', Math.ceil(D.items.getBoundingClientRect().width) + 'px');
  // desktop call bell (bottom-right): how far in from the right edge it reaches (css: .has-bell, --bell-x)
  if (S.bell && !S.touch) {
    const r = D.bell.getBoundingClientRect();
    if (r.width) R.style.setProperty('--bell-x', Math.ceil(window.innerWidth - r.left) + 'px');
  }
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
/* Edge markers (objective waypoint, duo pings) keep off what the player needs to read or press: the subtitle lines
   on screen, the touch buttons and joystick, and each other. Rectangles are re-read about five times a second. */
function keepOuts() {
  const now = performance.now();
  if (now - S.koAt < 180) return S.ko;
  S.koAt = now;
  const out = S.ko;
  out.length = 0;
  const grab = (el, pad) => {
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return;
    out.push({ l: r.left - pad, t: r.top - pad, r: r.right + pad, b: r.bottom + pad });
  };
  if (!R.classList.contains('has-panel')) for (const slot of [S.sub, S.thought]) if (slot && slot.el.classList.contains('is-on')) grab(slot.el, 8);
  if (D.roster && D.roster.classList.contains('is-on')) grab(D.roster, 6);
  // touch: the held items' row (column in portrait) sits in the same corner as the edge markers
  if (S.touch && D.items && D.items.classList.contains('is-on') && D.items.children.length) grab(D.items, 6);
  if (S.touch) {
    const tc = typeof document !== 'undefined' ? document.getElementById('touch') : null;
    if (tc && tc.classList.contains('is-on')) for (const el of tc.querySelectorAll('.tc-btn:not(.is-gone), .tc-stick-rest, .tc-prompt')) grab(el, 6);
  }
  // the waypoint's label block, for its footprint
  if (D.wayText) { S.wpTW = D.wayText.offsetWidth; S.wpTH = D.wayText.offsetHeight; }
  for (const pg of S.pings) { const tb = pg.el.lastChild; pg.tw = tb.offsetWidth; pg.th = tb.offsetHeight; }
  return out;
}
function hits(x, y, f, k) { return x + f.r > k.l && x + f.l < k.r && y + f.b > k.t && y + f.t < k.b; }
/**
 * Move a marker at (x, y) with footprint f ({l,t,r,b} offsets around the point) the least distance that takes it
 * off every rectangle in `lists`, staying inside the screen and below `minY`. Returns [x, y]. A list marked
 * `.vert` (other markers) is only stepped over up or down, so two markers' labels never read as one line.
 */
function steerClear(x, y, f, lists, W, H, minY) {
  const firstHit = (px, py) => {
    for (const list of lists) for (const k of list) if (k && hits(px, py, f, k)) return { k, vert: !!list.vert };
    return null;
  };
  const inside = (px, py) => px + f.l >= 2 && px + f.r <= W - 2 && py >= minY && py + f.b <= H - 2;
  const around = (px, py, hit) => {
    const k = hit.k, c = [[px, k.t - f.b - 1], [px, k.b - f.t + 1]];
    if (!hit.vert) c.push([k.l - f.r - 1, py], [k.r - f.l + 1, py]);
    return c.filter(([cx, cy]) => inside(cx, cy));
  };
  const h0 = firstHit(x, y);
  if (!h0) return [x, y];
  // the nearest spot clear of everything: step around what is hit, then around what that lands on (3 levels deep)
  let frontier = around(x, y, h0), best = null, bestD = Infinity;
  for (let depth = 0; depth < 3 && frontier.length && !best; depth++) {
    const next = [];
    for (const [cx, cy] of frontier) {
      const d = Math.abs(cx - x) + Math.abs(cy - y);
      if (d >= bestD) continue;
      const hh = firstHit(cx, cy);
      if (!hh) { best = [cx, cy]; bestD = d; } else next.push(...around(cx, cy, hh));
    }
    frontier = next;
  }
  return best || [x, y];
}
function updateWaypoint() {
  const t = S.waypoint;
  S.wpBox = null;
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
  let ang = 0;
  if (p.behind) {
    // behind you: on the side to turn towards, a little below the middle — never down on the subtitles
    mode = 'edge';
    const left = x > cx;                              // projected through the camera, a point behind-right lands left
    x = left ? mx : W - mx;
    y = clamp(cy + (y - cy) * 0.15, top, H - bot);
    ang = left ? Math.PI : 0;
  } else if (x < mx || x > W - mx || y < top || y > H - bot) {
    mode = 'edge';
    const dx = x - cx, dy = y - cy;
    // pull the point in to the inset rectangle along the direction from the screen centre
    const sx = dx !== 0 ? (cx - mx) / Math.abs(dx) : Infinity;
    const sy = dy !== 0 ? (dy < 0 ? cy - top : cy - bot) / Math.abs(dy) : Infinity;
    const k = Math.min(sx, sy, 1);
    x = cx + dx * k;
    y = cy + dy * k;
    ang = Math.atan2(dy, dx);
  }
  const ko = keepOuts();
  const hw = Math.max(mode === 'edge' ? 17 : 7, S.wpTW / 2);
  const f = mode === 'edge'
    ? { l: -hw, t: -17, r: hw, b: 20 + S.wpTH }
    : { l: -hw, t: -7, r: hw, b: 14 + S.wpTH };
  // only a marker pinned to the edge moves; one drawn on its target stays on it
  if (mode === 'edge' && ko.length) [x, y] = steerClear(x, y, f, [ko], W, H, Math.min(top, H * 0.3));
  if (mode === 'edge') {
    const a = ang.toFixed(3);
    if (a !== S.wpAng) { S.wpAng = a; D.wayArrow.style.transform = 'rotate(' + a + 'rad)'; }
  }
  S.wpBox = { l: x + f.l, t: y + f.t, r: x + f.r, b: y + f.b };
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

  const note = S.note = { id, openedAt: performance.now(), resolve: null };
  // "pauses input": the player must not walk off while reading
  blockInput('note', true);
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
  dropNote();
  sfx('paper', 0.5);
  if (note.resolve) note.resolve();
}
/** Take the document away without waking whoever opened it (menu, restart: that script is gone). */
function dropNote() {
  const note = S.note;
  if (!note) return;
  S.note = null;
  closeScreen(scr.note);
  blockInput('note', false);
  events.emit('note:close', { id: note.id });
}

/* ----------------------------------------------------- api: ending/credits */

/**
 * Ending screen on black: sub, title, lines revealed one by one, then buttons. Resolves with the chosen button's action.
 * A line is a string or { text, terminal?, strong?, dim?, gap? } (terminal = green kiosk type with its spacing kept).
 * Without `buttons`: "Retry Night n" (action 'retry') + "Title" ('title') when `night` is given, else
 * "Clock in again" ('again') + "Title" ('title') — the labels of design spec F.
 */
function showEnding({ id = null, title = '', lines = [], sub = '', buttons = null, night = 0 } = {}) {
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
  D.endSig.textContent = '';
  D.endSig.appendChild(sigBadge());
  const list = Array.isArray(lines) ? lines : [lines];
  const btns = buttons && buttons.length ? buttons
    : night >= 1 ? [{ label: 'Retry Night ' + (night | 0), action: 'retry' }, { label: 'Title', action: 'title' }]
      : [{ label: 'Clock in again', action: 'again' }, { label: 'Title', action: 'title' }];
  D.endTitle.hidden = !title;
  D.endSub.hidden = !sub;
  D.ending.classList.toggle('no-title', !title);
  D.ending.classList.toggle('is-title', String(title).trim().toLowerCase() === TITLE.toLowerCase());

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
      const obj = line && typeof line === 'object' ? line : { text: line };
      const str = obj.text == null ? '' : String(obj.text);
      let cls = 'dg-ending__line';
      if (obj.terminal || obj.style === 'terminal') cls += ' is-terminal';
      if (obj.strong || obj.style === 'strong') cls += ' is-strong';
      if (obj.dim || obj.style === 'dim') cls += ' is-dim';
      if (obj.gap || str === '') cls += ' is-gap';
      const p = h('p', cls, str);
      D.endLines.appendChild(p);
      en.timers.push(afterReal(t, () => p.classList.add('is-on')));
      t += str === '' ? 0.3 : clamp(0.9 + str.length * 0.035, 1.2, 3.4);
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
  'A night shift for one. Or two.',
  '',
  { sig: true },
  '',
  { small: 'Made with' },
  'three.js',
  '',
  { small: 'The ward' },
  'was put together in your browser as you played.',
  'Voices are computer-generated.',
  { text: 'Sounds, instruments, faces and surfaces: public-domain recordings and scans. ', link: 'Full list', href: 'assets/CREDITS.md' },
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
  const list = Array.isArray(lines) && lines.length ? lines.slice() : DEFAULT_CREDITS;
  // the makers' signature is always in the credits
  const signed = list.some((l) => (l && typeof l === 'object' && l.sig) || /TENDHA/i.test(String(l && typeof l === 'object' ? (l.big || l.small || l.text || '') : l)));
  if (!signed) list.splice(Math.min(2, list.length), 0, '', { sig: true }, '');
  for (const line of list) {
    if (line && typeof line === 'object' && line.sig) {
      roll.appendChild(add(h('div', 'dg-credits__sig'), sigBadge()));
    } else if (line && typeof line === 'object' && line.href) {
      const a = h('a', 'dg-credits__link', line.link);
      a.href = new URL('../' + line.href, import.meta.url).href;
      a.target = '_blank'; a.rel = 'noopener';
      for (const e of ['click', 'pointerdown', 'touchstart']) a.addEventListener(e, (ev) => ev.stopPropagation(), { passive: true });     // (a tap anywhere else skips)
      const q = h('p', null, line.text || '');
      q.appendChild(a);
      roll.appendChild(q);
    } else if (line && typeof line === 'object') {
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

/* ----------------------------------------------------------- api: terminal */

// The TIMEKEEPER kiosk: green phosphor text typed line by line over the lower third of the view, the hall still
// visible above and behind it. On a wide screen the text sits in two columns — the header and the sign-off on the
// left, the door log on the right — so the log grows in the same place every night.

function buildTerminal() {
  const t = D.terminal = h('div', 'dg-term');
  D.termBand = h('div', 'dg-term__band');
  D.termGrid = h('div', 'dg-term__grid');
  D.termA = h('div', 'dg-term__a');
  D.termB = h('div', 'dg-term__b');
  D.termC = h('div', 'dg-term__c');
  D.termCur = h('i', 'dg-term__cur');
  D.termHint = h('div', 'dg-term__hint');
  add(D.termGrid, D.termA, D.termB, D.termC);
  add(D.termBand, h('i', 'dg-term__scan'), D.termGrid, D.termHint);
  add(t, D.termBand);
  t.addEventListener('click', () => terminalTap(false));
  makeScreen('terminal', t, {
    back: () => terminalTap(true),
    onKey: (action) => {
      if (action === 'ok' || action === 'use' || action === 'space') terminalTap(false);
      return action !== 'back';
    },
  });
}

const TERM_CLOSE_RE = /^\[[^\]]*\]$/;
const TERM_BODY_RE = /\bdoor\s+log\b/i;
const TERM_FOOT_RE = /^\s*(have a safe shift|thank you\b|goodbye\b)/i;

/** Sort the lines into header / body / sign-off. Blank lines split sections; otherwise the kiosk's own wording does. */
function terminalSections(list) {
  const rows = [];
  for (const raw of list) {
    if (raw == null) continue;
    const o = typeof raw === 'object' ? raw : { text: raw };
    const text = String(o.text == null ? '' : o.text).replace(/\s+$/, '');
    rows.push({ text, dim: !!o.dim, gap: text.trim() === '' });
  }
  while (rows.length && rows[rows.length - 1].gap) rows.pop();
  let close = null;
  if (rows.length && TERM_CLOSE_RE.test(rows[rows.length - 1].text.trim())) close = rows.pop().text.trim();
  while (rows.length && rows[rows.length - 1].gap) rows.pop();
  let a = [], b = [], c = [];
  if (rows.some((r) => r.gap)) {
    const parts = [[]];
    for (const r of rows) { if (r.gap) { if (parts[parts.length - 1].length) parts.push([]); } else parts[parts.length - 1].push(r); }
    a = parts[0] || [];
    b = parts[1] || [];
    c = [].concat(...parts.slice(2));
  } else {
    let i = rows.findIndex((r, k) => k > 0 && (r.dim || TERM_BODY_RE.test(r.text)));
    let j = rows.findIndex((r) => TERM_FOOT_RE.test(r.text));
    if (i < 0 && j > 0) i = j;
    if (i < 0) a = rows;
    else {
      if (j < i) j = rows.length;
      a = rows.slice(0, i); b = rows.slice(i, j); c = rows.slice(j);
    }
  }
  return { a, b, c, close };
}

/**
 * The clock-in terminal. `lines`: array of strings or { text, dim } (dim = the small grey line), or one string with
 * newlines. Typed line by line unless { typed: false }; a tap / click / E while it types finishes it, the next one
 * closes it (Esc closes at once). A last line in square brackets — "[TAP TO CLOSE]" — is the blinking close prompt
 * and is added when missing. Input is held off while it is up. Resolves when it closes.
 * Extra options: close: false (no prompt, not closable by the player — pair with hud.closeTerminal() or `seconds`),
 * seconds (close by itself that long after the last line), beep: false.
 */
function showTerminal(lines, { typed = true, close = true, seconds = 0, beep = true } = {}) {
  if (!R) return Promise.resolve();
  if (S.term) closeTerminal();
  if (S.note) hud.closeNote();
  const list = Array.isArray(lines) ? lines : String(lines == null ? '' : lines).replace(/\r/g, '').split('\n');
  const sec = terminalSections(list);
  const canClose = close !== false;
  const closeText = canClose ? (typeof close === 'string' ? close : sec.close || '[TAP TO CLOSE]') : null;

  const t = S.term = {
    rows: [], i: 0, acc: 0, wait: 0.5, done: false, canClose, seconds: Math.max(0, Number(seconds) || 0),
    openedAt: performance.now(), doneAt: 0, resolve: null, auto: null,
  };
  const fill = (el, rows, cps, pause) => {
    el.textContent = '';
    for (const r of rows) {
      const line = h('div', 'dg-term__line' + (r.dim ? ' is-dim' : '') + (r.close ? ' is-close' : ''));
      const on = h('span');
      const off = h('span', 'dg-ghost', r.text);
      add(line, on, off);
      el.appendChild(line);
      t.rows.push({ el: line, on, off, text: r.text, n: 0, cps: r.dim ? cps * 0.85 : cps, pause });
    }
    el.hidden = rows.length === 0;
  };
  const tail = sec.c.slice();
  if (closeText) tail.push({ text: closeText, close: true });
  // header quick (it is the same every night), the log deliberate, the sign-off in between
  fill(D.termA, sec.a, 95, 0.07);
  fill(D.termB, sec.b, 54, 0.2);
  fill(D.termC, tail, 70, 0.14);
  D.terminal.classList.toggle('is-cols', sec.b.length > 0 && sec.a.length > 0);
  D.terminal.classList.toggle('is-note', sec.b.length > 0 && sec.b.every((r) => r.dim));   // Night 1: one small grey line
  D.terminal.classList.remove('is-done');
  D.termCur.remove();
  paintTerminalHint();
  blockInput('terminal', true);
  openScreen(scr.terminal);
  measureTerminal();
  afterReal(0.05, measureTerminal);
  if (beep !== false) sfx('kiosk_beep', 0.8);
  const promise = new Promise((resolve) => { t.resolve = resolve; });
  if (!typed) finishTerminal();
  return promise;
}
function paintTerminalHint() {
  const t = S.term;
  D.termHint.textContent = '';
  if (!t || !t.canClose) return;
  const mode = inputMode();
  if (mode !== 'touch') add(D.termHint, keycap(mode === 'gamepad' ? 'A' : 'E'), h('span', null, 'close'));
}
function measureTerminal() {
  if (!S.term || !R) return;
  R.style.setProperty('--term-h', Math.round(D.termBand.getBoundingClientRect().height) + 'px');
}
function runTerminal(dt) {
  const t = S.term;
  if (t.wait > 0) { t.wait -= dt; if (t.wait > 0) return; }
  const row = t.rows[t.i];
  if (!row) { finishTerminal(); return; }
  if (row.n === 0 && t.acc === 0) {
    row.el.insertBefore(D.termCur, row.off);
    if (t.i > 0) sfx('ui_hover', 0.3);
  }
  t.acc += dt * row.cps;
  const n = Math.min(row.text.length, Math.max(1, t.acc | 0));
  if (n !== row.n) {
    row.n = n;
    row.on.textContent = row.text.slice(0, n);
    row.off.textContent = row.text.slice(n);
  }
  if (n >= row.text.length) {
    t.i++;
    t.acc = 0;
    t.wait = row.pause;
    if (t.i >= t.rows.length) finishTerminal();
  }
}
function finishTerminal() {
  const t = S.term;
  if (!t || t.done) return;
  t.done = true;
  t.doneAt = performance.now();
  for (const row of t.rows) { row.n = row.text.length; row.on.textContent = row.text; row.off.textContent = ''; }
  const last = t.rows[t.rows.length - 1];
  if (last) last.el.appendChild(D.termCur);
  D.terminal.classList.add('is-done');
  if (t.seconds > 0) t.auto = after(t.seconds, () => { if (S.term === t) closeTerminal(); });
}
function terminalTap(force) {
  const t = S.term;
  if (!t) return;
  const now = performance.now();
  if (!force && now - t.openedAt < 320) return;        // the press that opened it
  if (!t.canClose) { if (!t.done) finishTerminal(); return; }
  if (!t.done) {
    finishTerminal();
    if (!force) return;                                // first tap: show it all; the next one closes
  } else if (!force && now - t.doneAt < 380) return;
  closeTerminal();
}
/** Close the terminal (resolves showTerminal's promise). */
function closeTerminal() {
  const t = S.term;
  if (!t) return;
  dropTerminal();
  sfx('ui_click', 0.5);
  if (t.resolve) t.resolve();
}
function dropTerminal() {
  const t = S.term;
  if (!t) return;
  S.term = null;
  cancel(t.auto);
  closeScreen(scr.terminal);
  blockInput('terminal', false);
  R.style.removeProperty('--term-h');
}

/* ----------------------------------------------------------- api: clipping */

function buildClipping() {
  const c = D.clipping = h('div', 'dg-clip');
  const sheet = D.clipSheet = h('div', 'dg-clip__sheet');
  D.clipKicker = h('div', 'dg-clip__kicker');
  D.clipHead = h('h3', 'dg-clip__head');
  D.clipBody = h('div', 'dg-clip__body');
  add(sheet, D.clipKicker, D.clipHead, h('i', 'dg-clip__rule'), D.clipBody, h('i', 'dg-clip__next'));
  D.clipHint = h('div', 'dg-clip__hint');
  add(c, sheet, D.clipHint);
  c.addEventListener('click', () => tryCloseClipping());
  makeScreen('clipping', c, {
    back: () => tryCloseClipping(),
    onKey: (action) => {
      if (action === 'ok' || action === 'use' || action === 'space') tryCloseClipping();
      return action !== 'back';
    },
  });
}
/**
 * A newspaper cutting on black: { headline, body } (body: string, blank lines separate paragraphs). Optional `kicker`
 * is a small line above the headline. Tap / click / E to continue; resolves then. Input is held off while it is up.
 */
function showClipping({ headline = '', body = '', kicker = '' } = {}) {
  if (!R) return Promise.resolve();
  if (S.clip) closeClipping();
  D.clipKicker.textContent = kicker || '';
  D.clipKicker.hidden = !kicker;
  D.clipHead.textContent = String(headline || '');
  D.clipHead.hidden = !headline;
  D.clipBody.textContent = '';
  const text = Array.isArray(body) ? body.join('\n\n') : String(body == null ? '' : body);
  for (const para of text.replace(/\r/g, '').split(/\n\s*\n|\n/)) {
    if (para.trim()) D.clipBody.appendChild(h('p', null, para.trim()));
  }
  const clip = S.clip = { openedAt: performance.now(), resolve: null, ready: false, timer: null };
  D.clipping.classList.remove('is-ready');
  paintClippingHint();
  blockInput('clipping', true);
  openScreen(scr.clipping);
  sfx('paper', 0.8);
  // long enough to take in the headline before a stray tap can turn it over
  clip.timer = afterReal(1.4, () => { clip.ready = true; D.clipping.classList.add('is-ready'); });
  return new Promise((resolve) => { clip.resolve = resolve; });
}
function paintClippingHint() {
  D.clipHint.textContent = '';
  const mode = inputMode();
  if (mode === 'touch') add(D.clipHint, h('span', null, 'Tap to continue'));
  else add(D.clipHint, keycap(mode === 'gamepad' ? 'A' : 'E'), h('span', null, 'continue'));
}
function tryCloseClipping() {
  if (!S.clip || !S.clip.ready) return;
  closeClipping();
}
/** Put the cutting away (resolves showClipping's promise). */
function closeClipping() {
  const clip = S.clip;
  if (!clip) return;
  dropClipping();
  sfx('paper', 0.5);
  if (clip.resolve) clip.resolve();
}
function dropClipping() {
  const clip = S.clip;
  if (!clip) return;
  S.clip = null;
  cancel(clip.timer);
  closeScreen(scr.clipping);
  blockInput('clipping', false);
}

/* ---------------------------------------------------------- api: call bell */

/**
 * The last scene: one big CALL BELL button and nothing else. showCallBell(fn) shows it — fn runs on every press
 * (tap, click, E / Enter / Space, the interact button of whatever device is in use). showCallBell(null) removes it.
 * While it is up the touch controls shrink to "drag to look" (input.setTouchLayout('look')).
 */
function showCallBell(onPress) {
  if (!R) return;
  const on = typeof onPress === 'function' || onPress === true;
  S.bell = on ? (typeof onPress === 'function' ? onPress : () => {}) : null;
  D.bell.classList.toggle('is-on', on);
  R.classList.toggle('has-bell', on);
  if (!on) D.bell.classList.remove('is-lit');
  updateItemsW();   // measures the bell for the subtitle reserve
  try { mods.input?.setTouchLayout?.(on ? 'look' : 'full'); } catch { /* input is optional */ }
}
function pressBell() {
  if (!S.bell || G.state === 'paused' || G.state === 'menu') return;
  const now = performance.now();
  if (now - S.bellAt < 90) return;
  S.bellAt = now;
  D.bell.classList.remove('is-lit');
  void D.bell.offsetWidth;
  D.bell.classList.add('is-lit');
  cancel(S.bellLit);
  S.bellLit = afterReal(1.1, () => { S.bellLit = null; D.bell.classList.remove('is-lit'); });
  sfx('switch', 0.5);
  try { mods.input?.vibrate?.(14); } catch { /* ignore */ }
  const fn = S.bell;
  try { fn(); } catch (err) { console.error('[hud] call bell', err); }
  events.emit('callbell', {});
}
// The interact edge of the live input (E, captured mouse click, pad A). When input is off, keys come through onKeyDown.
function pollBell() {
  const inp = mods.input;
  if (!inp || typeof inp.pressed !== 'function' || !inp.input || !inp.input.enabled) return;
  if (inp.pressed('interact')) pressBell();
}
function bellKey(e) {
  if (!S.bell || e.repeat) return false;
  const code = e.code;
  if (code === 'Enter' || code === 'NumpadEnter' || code === 'Space') { pressBell(); return true; }
  const live = !!(mods.input && mods.input.input && mods.input.input.enabled);
  if (code === 'KeyE' && !live) { pressBell(); return true; }
  return false;
}

/* ------------------------------------------------- api: threat, slats, tips */

/**
 * Chase: a soft dark pulse at the screen edge the danger is on. dir: 'left' | 'right' | 'behind' | null,
 * strength 0..1 (how dark, and how fast it beats). Cheap to call every frame.
 */
function setThreat(dir, strength = 1) {
  if (!R) return;
  const d = dir === 'left' || dir === 'right' || dir === 'behind' ? dir : '';
  let k = Number(strength);
  if (!(k > 0) || !d) k = 0;
  k = Math.round(Math.min(1, k) * 20) / 20;
  const dd = k > 0 ? d : '';
  if (dd === S.threatDir && k === S.threatK) return;
  if (dd !== S.threatDir) { S.threatDir = dd; D.threat.dataset.dir = dd; }
  if (k !== S.threatK) {
    S.threatK = k;
    D.threat.style.setProperty('--k', k.toFixed(2));
    // four tempos only: changing the duration restarts the beat, so do it rarely
    D.threat.style.setProperty('--beat', (k > 0.8 ? 0.5 : k > 0.55 ? 0.66 : k > 0.3 ? 0.85 : 1.1) + 's');
  }
}

/** Hiding in a locker: the view through the door's louvres. */
function setSlats(on) {
  if (!R) return;
  on = !!on;
  if (on === S.slats) return;
  S.slats = on;
  D.slats.classList.toggle('is-on', on);
  R.classList.toggle('has-slats', on);       // css: the "Come out" prompt drops out of the middle of the louvres
}

// The spec's first-time cards are written for a phone. With a keyboard or a pad in the hand they name its controls.
const TUTORIAL_KEYS = {
  'left thumb: move. right thumb: look.': {
    mouse: [['W', 'A', 'S', 'D'], 'move.', ['Mouse'], 'look.'],
    gamepad: [['Left stick'], 'move.', ['Right stick'], 'look.'],
  },
  'torch: light.': { mouse: [['F'], 'Torch.'], gamepad: [['Y'], 'Torch.'] },
  'run: hold to run. running drains stamina.': {
    mouse: [['Shift'], 'Hold to run. Running drains stamina.'],
    gamepad: [['LT'], 'Hold to run. Running drains stamina.'],
  },
  'view: see yourself.': { mouse: [['V'], 'See yourself.'], gamepad: [['D-pad down'], 'See yourself.'] },
  'emote: any time. every move is yours.': { mouse: [['1'], 'to', ['0'], 'or', ['G'], 'Emotes: any time. Every move is yours.'], gamepad: [['D-pad up'], 'Emotes: any time. Every move is yours.'] },
};
function renderTutorial(text) {
  const el = D.tutText;
  el.textContent = '';
  const mode = inputMode();
  // Settings → Left-handed touch puts the joystick on the right and the look area on the left
  if (mode === 'touch' && G.settings && G.settings.leftHanded && text.trim().toLowerCase() === 'left thumb: move. right thumb: look.') text = 'Right thumb: move. Left thumb: look.';
  const variant = TUTORIAL_KEYS[text.trim().toLowerCase()];
  const parts = variant && variant[mode];
  if (parts) {
    for (const part of parts) {
      if (Array.isArray(part)) { const k = h('span', 'dg-tut__keys'); for (const key of part) k.appendChild(keycap(key)); el.appendChild(k); }
      else el.appendChild(h('span', null, part));
    }
    return;
  }
  // "TORCH: light." → the button's name as a tag, then what it does
  const m = /^([A-Z][A-Z ]{1,14}):\s+(\S.*)$/.exec(text);
  if (m) {
    let rest = m[2];
    if (m[1] === 'RUN' && mode === 'touch' && mods.input?.input?.runToggle) rest = rest.replace(/^hold to run/i, 'tap to run');
    add(el, h('span', 'dg-tut__tag', m[1]), h('span', null, rest));
  } else el.appendChild(h('span', null, text));
}
/**
 * Small first-time card, top centre. Cards queue and show one at a time for `seconds` each (frozen while paused).
 * Returns a promise that resolves when this card has gone. The same text is never queued twice at once.
 */
function tutorial(text, seconds = 5) {
  if (!R || text == null || text === '') return Promise.resolve();
  text = String(text);
  if ((S.tut && S.tut.text === text) || S.tutQueue.some((q) => q.text === text)) return Promise.resolve();
  return new Promise((resolve) => {
    S.tutQueue.push({ text, seconds: Math.max(1.5, Number(seconds) || 5), resolve, timer: null });
    if (!S.tut) nextTutorial();
  });
}
function nextTutorial() {
  const item = S.tutQueue.shift();
  if (!item) { S.tut = null; return; }
  S.tut = item;
  renderTutorial(item.text);
  void D.tut.offsetWidth;
  D.tut.classList.add('is-on');
  const over = () => {
    D.tut.classList.remove('is-on');
    item.timer = after(0.6, () => { item.resolve(); nextTutorial(); });
  };
  item.close = () => { if (!item.timer.hold) return; cancel(item.timer); over(); };
  item.timer = after(item.seconds, over);
  // under a menu (duo pause: the night goes on) and under the emote wheel the card keeps its time for later; an emote has its first two seconds to itself, but not in the chase
  item.timer.hold = () => holdsTut() || document.body.classList.contains('dg-wheel-open') || (danced() < 2 && !/drains stamina/i.test(item.text));
}
/** For how long the player has been dancing, s; a long time when not. */
let danceAt = -1e9, danceEnd = -1e9, tutN = 0;
events.on('emote:start', (e) => { if (e && e.local && performance.now() / 1000 - danceEnd > 0.3) { danceAt = performance.now() / 1000; tutPlace(); } });
events.on('emote:stop', (e) => { if (e && e.local) { danceEnd = performance.now() / 1000; danceAt = -1e9; tutPlace(); } });
function danced() { return performance.now() / 1000 - danceAt; }
/** While you dance a card stands under the objective (emotes.css): where that ends. A card that has to wait is not shown yet. */
function tutPlace() {
  if (!R || !D.tut) return;
  const b = D.tl.getBoundingClientRect();
  D.tut.style.setProperty('--tut-y', Math.round(b.bottom + 12) + 'px');
  D.tut.classList.toggle('is-waiting', !!S.tut && !!S.tut.timer && !!S.tut.timer.hold && !holdsTut() && S.tut.timer.hold());
}
/** What this card says has just been done: away with it. */
function tutorialDone(text) {
  for (let i = S.tutQueue.length; i--;) if (S.tutQueue[i].text === text) S.tutQueue.splice(i, 1)[0].resolve();
  if (S.tut && S.tut.text === text) S.tut.close();
}
function clearTutorials() {
  if (S.tut) cancel(S.tut.timer);
  S.tut = null;
  S.tutQueue.length = 0;
  if (D.tut) D.tut.classList.remove('is-on');
}

/** Hold ring around the reticle (and on the touch interact button): 0..1, or null / 0 to hide. */
/**
 * Hold ring around the reticle (and on the touch interact button): 0..1, or null / 0 to hide.
 * { idle: true } = progress kept on a hold the player is looking at but not holding: drawn dimmer, no pulse.
 */
function setHold(v, opts) {
  if (!R) return;
  v = v == null ? 0 : clamp01(Number(v) || 0);
  const idle = v > 0 && !!(opts && opts.idle);
  if (Math.abs(v - S.hold) < 0.008 && (v > 0) === (S.hold > 0) && idle === S.holdIdle) return;
  S.hold = v;
  S.holdIdle = idle;
  D.reticle.style.setProperty('--hold', v.toFixed(3));
  D.reticle.classList.toggle('is-holding', v > 0);
  D.reticle.classList.toggle('is-idle', idle);
  try { mods.input?.setInteractHold?.(v, idle); } catch { /* input is optional */ }
}

/* ---------------------------------------------------------- api: duo + misc */

// Slot colours (net.js SLOTS; this copy is the fallback when an entry comes without one). Index = slot.
const SLOT_COLORS = ['#9fe0b4', '#f2c46d', '#8fc3ff', '#f29bc0'];
const MAX_WARD = 4;
function slotColor(slot, color) {
  if (typeof color === 'string' && /^#[0-9a-f]{3,8}$/i.test(color)) return color;
  const n = Number(slot);
  return SLOT_COLORS[Number.isInteger(n) && n >= 0 && n < SLOT_COLORS.length ? n : 0];
}
/** '#rrggbb' → 'rgba(r, g, b, a)' (for glows; the colour itself is used as is). */
function rgba(hex, a) {
  let x = String(hex || '').replace('#', '');
  if (x.length === 3) x = x.split('').map((c) => c + c).join('');
  const v = parseInt(x.slice(0, 6), 16);
  if (!Number.isFinite(v)) return 'rgba(168, 236, 192, ' + a + ')';
  return 'rgba(' + ((v >> 16) & 255) + ', ' + ((v >> 8) & 255) + ', ' + (v & 255) + ', ' + a + ')';
}

/**
 * Co-op: the others on the ward, small, under the clock (touch: beside it with one, under the held items with more).
 * list: [{ id, name, slot, color, connected, host }] — everyone but me, at most 3 — or null / [] to remove.
 * Each row: a dot in the slot colour, the name, the distance (from G.players, by id), "connection lost" with a hollow
 * dot when connected is false or the player's view has been silent for over 3 s.
 */
function setRoster(list) {
  if (!R) return;
  const arr = Array.isArray(list) ? list : (list ? [list] : []);
  const clean = [];
  for (const p of arr) {
    if (!p) continue;
    const o = typeof p === 'string' ? { name: p } : p;
    clean.push({
      id: o.id != null ? String(o.id) : '',
      name: nameOf(o.name) || 'Partner',
      slot: Number.isInteger(o.slot) ? o.slot : null,
      color: slotColor(o.slot, o.color),
      connected: o.connected !== false,
      host: !!o.host,
    });
    if (clean.length >= MAX_WARD - 1) break;
  }
  if (clean.some((p) => p.slot != null)) clean.sort((a, b) => (a.slot ?? 9) - (b.slot ?? 9));
  S.roster = clean;
  S.partner = clean.length ? { name: clean[0].name, connected: clean[0].connected } : null;
  for (let i = 0; i < D.rosterRows.length; i++) {
    const row = D.rosterRows[i], p = clean[i];
    if (!p) {
      row.classList.remove('is-on');
      row.hidden = true;
      row._id = null;
      continue;
    }
    row.hidden = false;
    row._id = p.id;
    row._p = p;
    row._name.textContent = p.name;
    row.style.setProperty('--pc', p.color);
    row.style.setProperty('--pcg', rgba(p.color, 0.6));
    row._d = -2;
    row._lost = null;
    paintRosterRow(row, p, null);
    row.classList.add('is-on');
  }
  D.roster.classList.toggle('is-on', clean.length > 0);
  D.roster.classList.toggle('is-many', clean.length > 1);
  R.classList.toggle('has-roster-many', clean.length > 1);
  R.classList.toggle('has-roster', clean.length > 0);
  S.rosterT = 0;
  if (clean.length) updateRoster(1);
}
/** A row's distance and connection state. view: the player's G.players view, or null. */
function paintRosterRow(row, p, view) {
  const lost = !p.connected || !!(view && Number(view.age) > 3);
  if (lost !== row._lost) {
    row._lost = lost;
    row._state.textContent = lost ? 'connection lost' : '';
    row.classList.toggle('is-lost', lost);
  }
  let d = -1;
  const me = G.player && G.player.pos;
  if (!lost && view && view.pos && me) {
    const dx = view.pos.x - me.x, dz = view.pos.z - me.z;
    const m = Math.sqrt(dx * dx + dz * dz);
    if (Number.isFinite(m)) d = Math.round(m);
  }
  if (d !== row._d) { row._d = d; row._dist.textContent = d >= 0 ? d + ' m' : ''; }
}
function viewById(id) {
  if (!id) return null;
  try {
    const net = G.net;
    if (net && typeof net.viewOf === 'function') { const v = net.viewOf(id); if (v) return v; }
  } catch { /* fall through */ }
  const list = G.players;
  if (Array.isArray(list)) for (const v of list) if (v && !v.local && v.id === id) return v;
  return null;
}
function updateRoster(dt) {
  S.rosterT -= dt;
  if (S.rosterT > 0) return;
  S.rosterT = 0.25;
  const many = S.roster.length > 1;
  for (const row of D.rosterRows) {
    if (row.hidden || !row._p) continue;
    let view = viewById(row._id);
    // an entry without an id (old setPartner callers): the only other player in duo
    if (!view && !row._id && !many && Array.isArray(G.players) && G.players.length === 2 && G.players[1] && !G.players[1].local) view = G.players[1];
    paintRosterRow(row, row._p, view);
  }
  // desktop: toasts (top centre) keep clear of the rows' width (hud.css --roster-w)
  if (!S.touch) {
    const w = Math.ceil(D.roster.offsetWidth / 8) * 8;
    if (w !== S.rosterW) { S.rosterW = w; R.style.setProperty('--roster-w', w + 'px'); }
  }
}
/** Duo (old name): the partner, { name, connected } or a name, or null to remove. = setRoster([p]). */
function setPartner(p) {
  if (!R) return;
  setRoster(p ? [p] : null);
}

/**
 * Co-op: a diamond on a point in the world for `seconds` (default 3), tracked on screen and clamped to the edge
 * with an arrow when it is off screen. Options: { label (default: the partner's name when there is only one),
 * color (the sender's slot colour, also for your own; default mint / pale), mine (own ping: no label, drawn smaller,
 * hollow), silent }.
 */
function ping(world, seconds = 3, opts = {}) {
  if (!R || !world) return;
  const pos = new THREE.Vector3();
  if (world.isObject3D) world.getWorldPosition(pos); else pos.set(Number(world.x) || 0, Number(world.y) || 0, Number(world.z) || 0);
  if (!Number.isFinite(pos.x + pos.y + pos.z)) return;
  opts = opts || {};
  while (S.pings.length >= 4) dropPing(S.pings[0], true);
  const mine = !!opts.mine;
  const label = opts.label != null ? String(opts.label) : (mine || S.roster.length > 1 ? '' : (S.partner ? S.partner.name : ''));
  const el = h('div', 'dg-ping' + (mine ? ' is-mine' : ''));
  const pc = typeof opts.color === 'string' && /^#[0-9a-f]{3,8}$/i.test(opts.color) ? opts.color
    : (Number.isInteger(opts.slot) ? slotColor(opts.slot) : null);
  if (pc) {
    el.style.setProperty('--pc', pc);
    el.style.setProperty('--pcg', rgba(pc, 0.6));
    el.style.setProperty('--pcf', rgba(pc, 0.22));
  }
  const lab = h('span', 'dg-ping__label', label);
  lab.hidden = !label;
  const dist = h('span', 'dg-ping__dist');
  add(el, h('i', 'dg-ping__arrow'), h('i', 'dg-ping__ring'), h('i', 'dg-ping__mark'), add(h('div', 'dg-ping__text'), lab, dist));
  D.pings.appendChild(el);
  const pg = { el, dist, pos, t: Math.max(0.5, Number(seconds) || 3), mode: '', d: -1, x: -1e9, y: -1e9, out: { x: 0, y: 0, behind: false, dist: 0 } };
  S.pings.push(pg);
  if (!opts.silent) sfx('ui_hover', 0.8);
  const tb = el.lastChild;
  pg.tw = tb.offsetWidth; pg.th = tb.offsetHeight;
  placePing(pg);
  void el.offsetWidth;
  el.classList.add('is-on');
}
function dropPing(pg, now) {
  const i = S.pings.indexOf(pg);
  if (i >= 0) S.pings.splice(i, 1);
  if (now) { pg.el.remove(); return; }
  pg.el.classList.remove('is-on');
  pg.el.classList.add('is-out');
  afterReal(0.4, () => pg.el.remove());
}
function placePing(pg) {
  let p = null;
  try { p = project(pg.pos, pg.out); } catch { p = null; }
  if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) { pg.el.style.visibility = 'hidden'; return; }
  pg.el.style.visibility = '';
  const W = window.innerWidth, H = window.innerHeight;
  const mx = Math.min(56, W * 0.08), top = Math.min(64, H * 0.17), bot = Math.min(90, H * 0.22);
  const cx = W / 2, cy = H / 2;
  let x = p.x, y = p.y, mode = 'seen';
  if (p.behind) {
    // behind you: on the side to turn towards, a little below the middle (never down on the subtitles)
    mode = 'edge';
    const left = x > cx;                            // projected through the camera, a point behind-right lands left
    x = left ? mx : W - mx;
    y = clamp(cy + (y - cy) * 0.15, top, H - bot);
    pg.el.style.setProperty('--a', (left ? Math.PI : 0) + 'rad');
  } else if (x < mx || x > W - mx || y < top || y > H - bot) {
    mode = 'edge';
    const dx = x - cx, dy = y - cy;
    const sx = dx !== 0 ? (cx - mx) / Math.abs(dx) : Infinity;
    const sy = dy !== 0 ? (dy < 0 ? cy - top : cy - bot) / Math.abs(dy) : Infinity;
    const k = Math.min(sx, sy, 1);
    x = cx + dx * k; y = cy + dy * k;
    pg.el.style.setProperty('--a', Math.atan2(dy, dx).toFixed(3) + 'rad');
  }
  // pinned to the edge: keep off the subtitles, the touch buttons, the objective marker and the pings drawn before
  const tw = pg.tw || 40;
  const f = { l: -Math.max(22, tw / 2), t: -22, r: Math.max(22, tw / 2), b: 24 + Math.max(pg.th || 0, 28) };
  if (mode === 'edge') {
    const others = [];                                // with a small gap, so two markers never touch
    others.vert = true;
    const gap = (b) => ({ l: b.l - 6, t: b.t - 6, r: b.r + 6, b: b.b + 6 });
    if (S.wpBox) others.push(gap(S.wpBox));
    for (const o of S.pings) { if (o === pg) break; if (o.box) others.push(gap(o.box)); }
    [x, y] = steerClear(x, y, f, [keepOuts(), others], W, H, Math.min(top, H * 0.3));
  }
  pg.box = { l: x + f.l, t: y + f.t, r: x + f.r, b: y + f.b };
  // straight ahead the label would sit on the prompt: the diamond is enough
  const centre = mode === 'seen' && Math.abs(x - cx) < 130 && y - cy > -60 && y - cy < 100;
  if (centre !== pg.centre) { pg.centre = centre; pg.el.classList.toggle('is-centre', centre); }
  if (Math.abs(x - pg.x) > 0.2 || Math.abs(y - pg.y) > 0.2) {
    pg.x = x; pg.y = y;
    pg.el.style.transform = 'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,0)';
  }
  if (mode !== pg.mode) { pg.mode = mode; pg.el.classList.toggle('is-edge', mode === 'edge'); }
  const d = Math.round(p.dist);
  if (d !== pg.d) { pg.d = d; pg.dist.textContent = d + ' m'; }
}
function updatePings(dt) {
  for (let i = S.pings.length - 1; i >= 0; i--) {
    const pg = S.pings[i];
    pg.t -= dt;
    if (pg.t <= 0) { dropPing(pg); continue; }
    placePing(pg);
  }
}
function clearPings() { while (S.pings.length) dropPing(S.pings[0], true); }

/** Players on the ward, me included: what setPauseMode was last told (net.js re-tells it on every change), else the
 *  live net size. */
function wardSize() {
  if (S.pauseMode.duo && S.pauseMode.size >= 2) return S.pauseMode.size;
  const n = Number(G.net && G.net.size);
  return Number.isFinite(n) && n >= 1 ? n : 1;
}
/**
 * Pause-menu rules for co-op: { duo, isGuest, size }. Co-op: the night goes on behind the menu (a note says so, the
 * title reads "On break", quitting asks "Leave the ward?"); guest: "Restart night" greyed, "Only the host can
 * restart". size (players incl. me; default the net's): with 3 or more the confirm texts speak of everyone.
 */
function setPauseMode(m) {
  const duo = !!(m && m.duo);
  const guest = duo && !!m.isGuest;
  const size = duo ? Math.max(2, Math.min(MAX_WARD, Number(m.size) || Number(G.net && G.net.size) || 2)) : 1;
  S.pauseMode = { duo, isGuest: guest, size };
  if (!R) return;
  D.pause.classList.toggle('is-duo', duo);
  D.pauseTitle.textContent = duo ? 'On break' : 'Paused';
  D.pauseNote.textContent = duo ? 'The ward doesn\u2019t stop for you.' : '';
  D.pauseNote.hidden = !duo;
  D.piRestart.classList.toggle('is-disabled', guest);
  D.piRestart.setAttribute('aria-disabled', String(guest));
  D.piRestartNote.textContent = guest ? 'Only the host can restart' : '';
  D.piQuit.querySelector('.dg-item__label').textContent = duo ? 'Leave the ward' : 'Quit to menu';
  if (guest && isOpen(scr.pause) && scr.pause.sel === D.piRestart) select(scr.pause, D.piResume, true);
}

/** The line under the title on the title screen; null puts the usual one back (legacy.js: 03:07). */
function setTagline(text) {
  if (!R) return;
  const t = text == null || text === '' ? null : String(text);
  if ((D.tagline.dataset.alt || null) === t) return;
  if (t) D.tagline.dataset.alt = t; else delete D.tagline.dataset.alt;
  D.tagline.textContent = t || TAGLINE;
  D.tagline.classList.toggle('is-alt', !!t);
  D.tagline.classList.toggle('is-0307', !!t);
}

/** The makers' signature as a DOM badge (signature.js), or its text if that module is not there. */
function sigBadge() {
  try {
    const fn = mods.sig && mods.sig.signatureBadge;
    if (typeof fn === 'function') return fn();
  } catch { /* fall through */ }
  return h('div', 'dg-sigtext', SIGN_TEXT);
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
  setHold(null);
  dropTerminal();                          // like the lines above: whoever awaited these is gone
  dropClipping();
  showCallBell(null);
  setThreat(null);
  setSlats(false);
  clearTutorials();
  clearPings();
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
  subtitle, thought, titleCard, clearTutorials,
  setClock, setStamina, setItems, setWaypoint,
  showNote, toast, showEnding, showCredits, flashText,
  setVisible, debug, update,

  // --- contract addendum (wave 2) ---
  setHold,
  /** Alias of setHold (the wave-1 name). */
  setHoldProgress: setHold,
  showTerminal, showClipping, showCallBell, setThreat, setSlats, tutorial, tutorialDone, setSpeakers,

  // --- contract addendum 4 (wave 3) ---
  /** "Clock in together" panel. Emits ui duo:host {name} / duo:join {code, name} / duo:start {cont} / duo:leave. */
  duo: {
    open: () => openDuo(),
    close: () => { if (R) closeDuo(); },
    /** { phase: 'idle'|'hosting'|'joining'|'lobby'|'starting'|'error', code, me, peer, isHost, error, canContinue, continueNight, notice,
     *    retry, roster, max } — retry: false with phase 'error' when repeating the last host / join cannot help (its button reads
     *    "Start again"); roster: everyone on the ward incl. me [{ id, name, slot, color, host, you }]; max: seats (4); error may
     *    be a reason word ('full' | 'started' | 'version') */
    set: (o) => duoSet(o),
    get isOpen() { return isOpen(scr.duo); },
    get phase() { return DUO.phase; },
    /** The name in the field (what duo:host / duo:join send). */
    get name() { return D.duoName ? (cleanName(D.duoName.value).trim() || NAME_DEFAULT) : NAME_DEFAULT; },
  },
  setPartner, ping, setPauseMode, setTagline,

  // --- contract addendum 5 (co-op for 2-4) ---
  /** The others on the ward under the clock: [{ id, name, slot, color, connected, host }] or null. */
  setRoster,

  /** For whoscreen.js: this file's own widgets and screen rules, so that its screen behaves like every other. */
  kit: { h, add, navItem, makeScreen, openScreen, closeScreen, select, sfx: (n, v) => sfx(n, v), mount: (el) => R.insertBefore(el, D.confirm) },

  // --- extras ---
  /** Close the open document (resolves showNote's promise). */
  closeNote,
  /** Remove the ending screen without a choice (showMenu and a button press do this themselves). */
  hideEnding: () => hideEnding(false),
  /** End rolling credits now (resolves showCredits' promise); main.js uses it when a duo night begins under them. */
  skipCredits: () => { if (S.credits) creditsDone(true); },
  /** Open the how-to-play screen on top of whatever is showing. */
  showHowTo: () => { if (R) openHowTo(); },
  /** The top-right corner's box for one small control (e.g. the ending's Skip chip): append to it and it sits under
   *  the clock (touch: beside it, left of the pause button), takes clicks/taps, and hides with the game HUD (pause,
   *  menu). The caller removes what it put there. null before init. */
  cornerSlot: () => D.trSlot || null,
  /** Give a speaker id a display name and a colour: { name, color, italic, system }. Ids are case-insensitive. */
  registerSpeaker(id, { name, color, italic, system } = {}) {
    const key = speakerKey(id);
    const cur = SPEAKERS[key] || {};
    SPEAKERS[key] = {
      name: name || cur.name || String(id),
      color: color || cur.color || SPEAKER_TINTS[hashStr(key) % SPEAKER_TINTS.length],
      italic: italic ?? cur.italic ?? false,
      system: system ?? cur.system ?? false,
    };
  },
  /** Close the terminal / the clipping from a script (each resolves its show… promise). */
  closeTerminal, closeClipping,
  /** Override the world→screen projection: fn(vec3, out) → {x, y, behind, dist}. */
  setProjector(fn) { S.projector = typeof fn === 'function' ? fn : null; },
  /** Hand over neighbour modules explicitly (otherwise they are imported lazily): { render, input, audio }. */
  connect(m = {}) { for (const k of ['render', 'input', 'audio']) if (m[k]) mods[k] = m[k]; },
  /** Clear subtitles, cards, toasts, prompt and waypoint. */
  reset,
  /** True while a menu, note, ending or any other screen that needs the pointer is open. */
  isModalOpen: () => stack.length > 0,
  /** Name of the top screen ('menu' | 'pause' | 'settings' | 'how' | 'confirm' | 'note' | 'terminal' | 'clipping' | 'ending' | 'credits') or null. */
  topScreen: () => (stack.length ? stack[stack.length - 1].name : null),
  get noteOpen() { return !!S.note; },
  get terminalOpen() { return !!S.term; },
  get clippingOpen() { return !!S.clip; },
  get callBellShown() { return !!S.bell; },
};
