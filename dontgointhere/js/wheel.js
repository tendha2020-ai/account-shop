// wheel.js — the emote wheel (CONTRACT7 §7): five slices over the running night. It is no modal: time, sound and the ward
// go on, only looking is paused, and one step closes it.
//
//   initWheel()     makes G.wheel; builds nothing until it is opened
//   G.wheel         { open(), close(), isOpen, update(dt), choose(n), quietFor() }
//
// Keyboard: G opens and closes, 1-5 or the mouse's direction and a click pick. Touch: EMOTE, then a slice. Gamepad: D-pad
// up, right stick and A. What may be done and when is G.emotes.why()'s business; the moves are emotes.js's.
//
// Also here: the one quiet surprise that needs no other part (CONTRACT7 §6 a), "he knows this one".

import { THREE, G, events, saveSettings } from './core.js';
import { input, pressed, vibrate } from './input.js';
import { emotesOf, emoteById, loopSeconds } from './emotedata.js';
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
};
const LINE_CASEY = 'Casey is working. Choose TENDHA or LALA for emotes.';
const NAMES = { casey: 'CASEY', tendha: 'TENDHA', lala: 'LALA' };
const R = 200, R0 = 74, R1 = 196, STEP = 360 / 5;
const pt = (r, deg) => { const t = ((deg - 90) * Math.PI) / 180; return (R + r * Math.cos(t)).toFixed(1) + ' ' + (R + r * Math.sin(t)).toFixed(1); };
function sector(i) {
  const a0 = i * STEP - STEP / 2 + 0.9, a1 = i * STEP + STEP / 2 - 0.9;
  return 'M' + pt(R0, a0 + 0.6) + 'L' + pt(R1, a0) + 'A' + R1 + ' ' + R1 + ' 0 0 1 ' + pt(R1, a1) + 'L' + pt(R0, a1 - 0.6) + 'A' + R0 + ' ' + R0 + ' 0 0 0 ' + pt(R0, a0 + 0.6) + 'Z';
}

export function initWheel() {
  let root = null, els = null, isOpen = false, who = '', list = [], sel = -1, sx = 0, sy = 0, shut = 0, forWhom = '';

  function build() {
    if (root) return;
    root = document.createElement('div');
    root.id = 'wheel';
    root.className = 'dg-wheel';
    root.innerHTML = '<div class="dg-wheel__disc" role="menu" aria-label="Emotes"><svg class="dg-wheel__ring" viewBox="0 0 400 400" aria-hidden="true">'
      + [0, 1, 2, 3, 4].map((i) => '<path data-n="' + (i + 1) + '" d="' + sector(i) + '"/>').join('') + '</svg>'
      + [0, 1, 2, 3, 4].map((i) => { const [x, y] = pt((R0 + R1) / 2 + 3, i * STEP).split(' ').map(Number); return '<div class="dg-wheel__s" role="menuitem" style="left:' + x / 4 + '%;top:' + y / 4 + '%"><i></i><b></b><span></span></div>'; }).join('')
      + '<div class="dg-wheel__mid"><b></b><span></span></div></div><p class="dg-wheel__line"></p>';
    document.body.appendChild(root);
    els = { paths: [...root.querySelectorAll('path[data-n]')], slices: [...root.querySelectorAll('.dg-wheel__s')], who: root.querySelector('.dg-wheel__mid b'), hint: root.querySelector('.dg-wheel__mid span'), line: root.querySelector('.dg-wheel__line') };
    for (const p of els.paths) {
      const n = +p.dataset.n;
      p.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'touch') light(n - 1); });
      p.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); choose(n); });
    }
    // a touch on the wheel is the wheel's: it must not reach the canvas or make a ghost click
    root.addEventListener('touchstart', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
  }
  function fill(ch) {
    if (forWhom === ch) return;
    forWhom = ch;
    list = emotesOf(ch);
    root.classList.toggle('is-empty', !list.length);
    els.who.textContent = NAMES[ch] || '';
    els.line.textContent = list.length ? '' : LINE_CASEY;
    els.slices.forEach((s, i) => { const e = list[i]; s.style.display = e ? '' : 'none'; if (!e) return; s.children[0].textContent = i + 1; s.children[1].innerHTML = ICONS[e.id] || ''; s.children[2].textContent = e.name; s.setAttribute('aria-label', e.name); });
  }
  function light(i) {
    if (i === sel) return;
    sel = i;
    els.paths.forEach((p, k) => p.classList.toggle('is-on', k === i));
    els.slices.forEach((p, k) => p.classList.toggle('is-on', k === i));
    if (i >= 0) { try { audio.play('ui_hover', { volume: 0.35 }); } catch { /* no sound */ } }
  }
  /** The mouse's or the stick's movement, summed: which way from the middle. */
  function steer(dx, dy) {
    if (!isOpen || !list.length || (!dx && !dy)) return;
    sx += dx; sy += dy;
    const L = Math.hypot(sx, sy);
    if (L > 90) { sx *= 90 / L; sy *= 90 / L; }
    if (L < 26) return;
    light(Math.round((((Math.atan2(sx, -sy) * 180) / Math.PI + 360) % 360) / STEP) % 5);
  }
  function toast(t) { if (G.hud && G.hud.toast) G.hud.toast(t, 1.4); }
  function mayOpen() {
    const p = G.player;
    if (G.state !== 'playing' || !input.enabled || !p) return false;
    if (G.hud && G.hud.isModalOpen && G.hud.isModalOpen()) return false;
    return true;
  }
  const why = (space) => { try { return G.emotes && G.emotes.why ? G.emotes.why(space) || (tunes && tunes.tuneDanger && tunes.tuneDanger() ? 'busy' : null) : 'busy'; } catch { return 'busy'; } };      // (while his hum or his wheel can be heard nobody starts a tune)

  function open() {
    if (isOpen || !mayOpen()) return false;
    who = G.who ? G.who.current() : G.settings.character;
    if (emotesOf(who).length) {
      if (!G.emotes) { if (G.wantEmotes) G.wantEmotes(); toast('Not yet. In a moment.'); return false; }
      if (why(0) === 'busy') { toast(G.emotes.whyText(0)); return false; }
      try { if (G.view) G.view.ensureBody(); if (G.emotes.preload) G.emotes.preload(who); } catch (err) { console.warn('[wheel]', err); }
    }
    build(); fill(who); light(-1); sx = sy = 0; shut = list.length ? 0 : 3.2;
    els.hint.textContent = input.mode === 'touch' ? 'Tap one' : input.mode === 'gamepad' ? 'Right stick, A' : '1 - 5';
    isOpen = true;
    if (list.length) tell('emote');                                       // (the card has done its work)
    root.classList.add('is-open');
    document.body.classList.add('dg-wheel-open');
    const b = document.querySelector('.tc-emote'); if (b) b.classList.add('is-on');
    if (list.length) { input.grab = grab; input.lookTo = steer; }
    try { audio.play('ui_hover', { volume: 0.5 }); } catch { /* no sound */ }
    return true;
  }
  function close() {
    if (!isOpen) return;
    isOpen = false;
    root.classList.remove('is-open');
    document.body.classList.remove('dg-wheel-open');
    const b = document.querySelector('.tc-emote'); if (b) b.classList.remove('is-on');
    if (input.grab === grab) input.grab = null;
    if (input.lookTo === steer) input.lookTo = null;            // (in an emote view.js takes the look back by itself)
  }
  /** n = 1..5, or null: the slice that is lit. */
  function choose(n) {
    if (!isOpen) return false;
    const e = list[n == null ? sel : n - 1];
    if (!e) { if (n == null) close(); return false; }
    close();
    const w = why(e.space);
    if (w) { toast(G.emotes.whyText(e.space)); return false; }
    vibrate(12);
    let ok = false;
    try { ok = G.emotes.play(e.id) !== false; } catch (err) { console.warn('[wheel]', err); }
    return ok;
  }
  const grab = { pick: choose, close };

  let was = -1;
  function update(dt) {
    if (G.state === 'playing' && pressed('emote')) { if (isOpen) close(); else open(); }
    if (isOpen) {
      if (shut > 0) { shut -= dt; if (shut <= 0) { close(); return; } }
      if (!mayOpen() || Math.hypot(input.moveX, input.moveY) > 0.2 || (G.who && G.who.current() !== who)) close();
      else if (list.length && why(0) === 'busy') close();
      else if (G.view && list.length) { const b = G.view.ensureBody(); if (b && !G.view.bodyReady()) b.update(dt); }
    }
    surprises(dt);
    teach(dt);
    if (was !== (isOpen ? 1 : 0)) was = isOpen ? 1 : 0;
  }

  /** TENDHA and LALA only: two small cards, each once, the first time what they name can really be done. */
  let calm = 0;
  const CARD = { view: 'VIEW: see yourself.', emote: 'EMOTE: five moves, five tunes.' };
  const told = { get view() { return G.settings.toldView === true; }, get emote() { return G.settings.toldEmote === true; } };       // (kept with the settings: once is once)
  /** Known from now on: by the card (show), or because it has been done. */
  function tell(k, show) {
    const key = k === 'view' ? 'toldView' : 'toldEmote';
    if (show) G.hud.tutorial(CARD[k], 5); else if (G.hud.tutorialDone) G.hud.tutorialDone(CARD[k]);
    if (!G.settings[key]) { G.settings[key] = true; setTimeout(saveSettings, 300); }
  }
  events.on('emote:start', (e) => { if (e && e.local) tell('emote'); });
  events.on('view:toggle', () => tell('view'));
  function teach(dt) {
    if (told.view && told.emote || G.state !== 'playing' || !G.view || !G.emotes || !G.hud.tutorial || (G.who ? G.who.current() : 'casey') === 'casey') { calm = 0; return; }
    if ((calm += dt) < 0.5) return;
    calm = 0;
    if (G.view.third && !told.view) tell('view');
    if (!told.view && G.time > firstAt + 14 && !G.view.whyFirst()) tell('view', true); else if (told.view && !told.emote && why(0.6) === null) tell('emote', true);
  }
  let firstAt = 0; events.on('night:start', () => { firstAt = G.time; });

  /* ---------------------------------------------------------------- he knows this one */

  // And: a while after Founder's Statue, stone cracks once more, somewhere behind you (6 b). "It looked up" (6 c) is in emotes.js.
  // Never before night 2, never with Jumpscares off, at most one a night (More: two), only when the emote has gone round
  // twice, never within a minute of a scare or where G.emotes.why() says no. The tune sags and dies; a breath and a bit of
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
        if (!G.emotes || G.emotes.why(0) === 'busy') return;
        try { audio.play('hum_close', { pos: at, volume: 0.55 }); } catch { /* no sound */ }
        events.emit('emote:surprise', { id: 'knows' });
      }
      return;
    }
    const self = G.emotes && G.emotes.self;
    if (crack >= 0 && (crack -= dt) < 0) {
      crack = -1; const at = behind();
      if (at && !self && G.state === 'playing' && G.settings.jumpscares !== 'off' && G.emotes.why(0) !== 'busy') { try { audio.play('tile_smash', { pos: at, volume: 0.45, rate: 0.8 }); } catch { /* no sound */ } events.emit('emote:surprise', { id: 'crack' }); }
    }
    if (self) since = performance.now() / 1000 - startedAt;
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

  /** The Director leaves the first four seconds of an emote alone (main.js asks). */
  function quietFor() {
    const self = G.emotes && G.emotes.self;
    if (!self) return false;
    if (performance.now() / 1000 - startedAt >= 4) return false;
    return !(G.scares && G.scares.state && G.scares.state().running);
  }
  let startedAt = -1e9;
  events.on('emote:start', (e) => { if (e && e.local) { startedAt = performance.now() / 1000; close(); } });
  events.on('state', () => close());
  events.on('night:stop', () => close());

  const wheel = { open, close, get isOpen() { return isOpen; }, update, choose, quietFor, mayHaunt, get selected() { return sel; }, odds: null };
  G.wheel = wheel;
  return wheel;
}
