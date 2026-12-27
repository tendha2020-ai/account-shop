// whoscreen.js — "Who's on shift?": choosing the body you wear (CONTRACT7 §2). Everybody in the story still says Casey.
//
//   initWho()                    makes G.who and the little stage (a dark floor far outside the ward); loads no body
//   G.who.open({ from, onPick }) from 'menu' | 'start' (after "Clock in": resolves the choice) | 'lobby'; → Promise<ch | null>
//   G.who.current()              'casey' | 'tendha' | 'lala' | 'angelina'; it does not change in the middle of a night
//   G.who.set(ch)                keeps the choice (settings, at once), tells the lobby, fetches the body
//   G.who.camera(cam, dt)        main.js, title state: true while the chooser has the camera
//   G.who.dress(slot)            story.js, as a night starts: the first-person sleeves
//
// The preview is the game's own picture: the menu's camera goes to the stage, two partner lamps and the torch (all there
// since boot, dark in the menu) are lent to it, and one live body stands in the open card.

import { THREE, G, events, saveSettings, clamp } from './core.js';
import { makeCastCharacter } from './cast.js';
import { lookAt } from './people.js';
import { castKey, preloadAvatar, dressHands, LOOKS } from './avatars.js';
import { CHARACTERS, emotesOf, emoteById, loopSeconds, tuneSeconds } from './emotedata.js';

const STAGE = new THREE.Vector3(40, 0, -140);             // further off than any room is drawn
const CARD = {
  casey: { name: 'CASEY', line: 'Orderly. Tired. You, normally.' },
  tendha: { name: 'TENDHA', line: 'Runs the night like a hotel.' },
  lala: { name: 'LALA', line: 'Has never once walked to an emergency.' },
  angelina: { name: 'ANGELINA', line: 'Remembers everybody\'s birthday.' },
};
const HEIGHT = { casey: 1.75, tendha: LOOKS.tendha.height, lala: LOOKS.lala.height, angelina: LOOKS.angelina.height };
const TALL = 2.2;                                         // m of picture for the body: a hand over the tallest head
const WIDE = 1.25;                                        // … and across, on a narrow card
/** What the emotes need instead (measured, and a little more for what comes towards the camera). */
const SPACE = { watch: [2.6, 1.9], statue: [2.5, 2.2], throne: [2.3, 2.7], sharp: [2.2, 1.6], drip: [2.2, 2.4], surf: [2.75, 3.2], boxing: [2.3, 2.1], quiet: [2.2, 1.3], flip: [2.5, 2.0], shadow: [2.2, 1.9],
  roundup: [2.75, 2.1], reflex: [2.3, 2.0], sitcom: [2.35, 2.0], consult: [2.25, 1.7], visit: [2.65, 2.2],
  bless: [2.25, 1.9], bedside: [2.2, 1.8], halo: [2.35, 1.6], sugar: [2.4, 1.95], getwell: [2.3, 1.9] };
const TURN = 0.35, IDLE = 4, WALK = 4, FILL = 0.16;
/** How somebody stands for the first seconds after the card opens: a module with POSE { anim, face, yaw, hands }; view { top, tall, wide, eye, aside } (metres), if there is one: a portrait first, then the step back. */
const STILL = { tendha: () => import('./still_tendha.js'), lala: () => import('./still_lala.js'), angelina: () => import('./still_angelina.js') }, stills = {}, HOLD = 5;
const known = (ch) => (CHARACTERS.includes(ch) ? ch : 'casey');
const now = () => performance.now() / 1000;

export function initWho() {
  let el = null, scr = null, kit = null, cards = [], opened = null, at = 0, open_ = false, latched = null, dressed = false;
  let stage = null, body = null, bodyKey = '', bodyAt = 0, act = null, actT = 0, yaw = 0, dragging = false, playing = null, startEmote, tapped = null, space = 0, base = 0, eyeY = 1.2, aside = 0;
  let shift = null, posing = null, laid = null;

  /* ------------------------------------------------------------ the choice */

  const current = () => known(latched || G.settings.character);
  function set(ch) {
    ch = known(ch);
    const changed = ch !== G.settings.character;
    G.settings.character = ch;
    G.settings.characterAsked = true;
    saveSettings();
    if (ch !== 'casey') preloadAvatar(ch, 2);
    if (changed) { events.emit('character', { ch }); if (G.net && G.net.look) G.net.look(ch); }
  }
  function dress(slot = 0) {
    const ch = current(), p = G.player;
    if (!p || !p.hands || (ch === 'casey' && !dressed)) return;             // (Casey's own sleeves are story.js's business, as ever)
    dressed = ch !== 'casey';
    try { dressHands(p.hands, ch, slot); } catch (err) { console.warn('[who] hands', err); }
  }
  events.on('night:start', () => { latched = known(G.settings.character); });
  events.on('night:stop', () => { latched = null; });
  events.on('state', (e) => {
    if (!e || e.state !== 'menu') return;
    latched = null;
    const ch = known(G.settings.character);
    if (ch !== 'casey') setTimeout(() => { if (known(G.settings.character) === ch) preloadAvatar(ch, 1); }, 1500);
  });

  /* ------------------------------------------------------------- the stage */

  function buildStage() {
    if (stage) return;
    const low = G.assets && G.assets.tier === 'low', o = { color: 0x23241f };
    const mat = low ? new THREE.MeshLambertMaterial(o) : new THREE.MeshStandardMaterial({ ...o, roughness: 0.9, metalness: 0 });
    const geo = new THREE.CircleGeometry(7, 40); geo.rotateX(-Math.PI / 2);
    const floor = new THREE.Mesh(geo, mat);
    floor.receiveShadow = true;
    floor.position.copy(STAGE);
    floor.visible = false;
    floor.name = 'who:floor';
    G.scene.add(floor);
    if (G.warmupSet) { const w = new THREE.Mesh(geo, mat); w.receiveShadow = true; G.warmupSet.add(w); }
    stage = { floor };
  }
  buildStage();

  function wear(ch) {
    const key = castKey(ch, 0);
    if (!body) {
      try { body = makeCastCharacter(key); } catch (err) { console.warn('[who] no body', err); body = null; return; }
      body.group.name = 'who:body';
      body.group.position.copy(STAGE);
      G.scene.add(body.group);
    }
    if (bodyKey === key) return;
    stopAct(0); stepTail(0); unpose();
    if (STILL[ch] && !stills[ch]) { stills[ch] = {}; STILL[ch]().then((m) => { stills[ch] = m.POSE; }, () => {}); }
    bodyKey = key; bodyAt = now(); space = 0; body._slot = undefined; body.group.visible = false;
    try { lookAt(key); preloadAvatar(ch, 3); body.wearSlot(0, ch); if (body._armband) body._armband.visible = false; } catch (err) { console.warn('[who]', err); }
    act = null; tapped = null; yaw = -0.6;
  }
  function ready() {
    if (!body) return false;
    const j = body._dressJob, B = body.body;
    return !!(B && B.data && (!j || B.data.file === j.file)) || (!B && now() - bodyAt > 6);                  // (the plain figure will do then, not the last card's person)
  }
  const tail = [];                                                          // over, but its props are still going
  function stopAct(fade = 0.2) { if (playing) { try { playing.stop(fade); if (!playing.done) tail.push(playing); } catch { /* gone */ } playing = null; } }
  function stepTail(dt) { for (let i = tail.length; i--;) { try { if (dt) tail[i].update(dt); else tail[i].stop(0); } catch { tail[i].done = true; } if (tail[i].done || !dt) tail.splice(i, 1); } }
  function start(id, music) {
    stopAct();
    if (startEmote === undefined) { startEmote = null; import('./emotes.js').then((m) => { startEmote = m.startEmote || null; }, () => {}); }
    if (!startEmote || !body) return false;
    try { playing = startEmote(body, id, { t0: now() + 0.05, local: false, preview: true, music: !!music }); } catch (err) { console.warn('[who] emote', err); playing = null; }
    return !!playing;
  }
  function pose(P) {
    posing = P; yaw = P.yaw;
    laid = null; body.setAnim(P.anim, { fade: 0 }); body.setFace(P.face, 1, 0); for (const S of ['L', 'R']) body.setHand(S, P.hands[S]);
    body.lookAt(G.camera.getWorldPosition(new THREE.Vector3()));
  }
  function unpose() {
    if (!posing) return; posing = null;
    if (body) { body.lookAt(null); body.setHand('L', null); body.setHand('R', null); }
  }
  /** The still first, where there is one; 4 s standing, 4 s walking, then the first emote, round and round; a tapped emote comes at once, with its tune. */
  function stepAct(dt) {
    const ch = CHARACTERS[at], list = emotesOf(ch);
    actT -= dt;
    if (act === null && stills[ch] && stills[ch].anim) { act = 'still'; actT = HOLD; pose(stills[ch]); }
    if (act === null || actT <= 0) {
      if (act === 'emote') stopAct();
      unpose();
      act = act === null || act === 'still' || act === 'emote' ? 'idle' : act === 'idle' ? 'walk' : 'emote';
      tapped = null; paint();
      if (act === 'emote') { if (start(list[0].id, false)) { actT = loopSeconds(list[0]); } else { act = 'idle'; actT = IDLE; } }
      if (act === 'idle') { body.setAnim('idle', { fade: 0.35 }); actT = IDLE; }
      if (act === 'walk') { body.setAnim('walk', { fade: 0.35, speed: 1 }); actT = WALK; }
    }
    if (playing) { try { playing.update(dt); if (playing.done) { playing = null; actT = 0; } } catch (err) { console.warn('[who]', err); playing = null; actT = 0; } }
  }
  function tap(id) {
    const e = emoteById(id);
    if (!e) return;
    if (tapped === id) { actT = 0; act = 'emote'; return; }                  // again: enough of it
    unpose();
    if (!start(id, true)) return;
    tapped = id; act = 'emote'; actT = tuneSeconds(e); yaw = 0; paint();
  }

  function lights(on) {
    const T = G.player && G.player.torch, A = G.scene.getObjectByName('remote_torch'), B = G.scene.getObjectByName('remote_torch_2');
    const put = (L, x, y, z, tx, ty, tz, i) => { if (!L) return; L.intensity = on ? i : 0; if (!on) return; L.position.set(STAGE.x + x, y, STAGE.z + z); L.target.position.set(STAGE.x + tx, ty, STAGE.z + tz); L.target.updateMatrixWorld(); L.updateMatrixWorld(); };
    put(T, -1.5, 2.7, 3.6, 0, 0.75, 0, 135);           // the key, from the front left (it throws the shadow, where shadows are)
    put(A, 2.9, 2.3, -2.3, 0, 1.0, 0, 150);             // a rim from behind
    put(B, -2.7, 2.0, -2.5, 0, 1.0, 0, 95);
  }

  function camera(cam, dt) {
    if (!open_ || !body) return false;
    dt = Math.min(dt || 0, 0.1);
    // the body stands where the open card leaves room for it: a shifted lens, not a turned head, so nobody is skewed
    const W = Math.max(1, innerWidth), H = Math.max(1, innerHeight), r = cards[at].room.getBoundingClientRect();
    const h = Math.max(60, r.height), cx = r.left + r.width / 2, foot = r.bottom;
    const zoom = 2, half = Math.tan(((cam.fov || 68) * Math.PI) / 360) / zoom;
    const still = stills[CHARACTERS[at]], near = (posing || (act === null && still && still.anim && still)) || null, view = near && near.view;
    const [tall, wide] = (playing && SPACE[playing.id]) || (view ? [view.tall, view.wide] : [TALL, WIDE]);
    const goal = Math.max(tall, (wide * h) / Math.max(60, r.width));             // a narrow card: further off, so that arms fit
    const low = view ? Math.max(0, view.top - goal) : 0, eye = view ? view.eye : 1.2, ease = !space || view ? 1 : Math.min(1, dt * (goal - space > 0.6 ? 3 : 6));
    space += (goal - space) * ease; base += (low - base) * ease; eyeY += (eye - eyeY) * ease; aside += ((view && view.aside || 0) - aside) * ease;         // (a step back when something big begins)
    if (Math.abs(goal - space) < 0.004) { space = goal; base = low; eyeY = eye; aside = view && view.aside || 0; }
    const need = space;
    const D = (need / (2 * half)) * (H / h);
    const pxm = h / need;                                                   // pixels per metre at the body
    cam.position.set(STAGE.x, eyeY, STAGE.z + D);
    cam.rotation.set(0, 0, 0, 'YXZ');
    const x = Math.round(W / 2 - cx + aside * pxm), y = Math.round(H / 2 - (foot - 0.055 * h * Math.max(0, 1 - base * 2) - (eyeY - base) * pxm));
    const key = W + ',' + H + ',' + x + ',' + y;
    if (shift !== key) { shift = key; cam.zoom = zoom; cam.setViewOffset(W, H, x, y, W, H); }
    stage.floor.visible = true;
    if (cards[at].fade < 1) cards[at].fade = Math.min(1, cards[at].fade + dt * 3);
    if (!dragging && !posing) yaw += TURN * dt * (tapped ? 0 : 1);
    const ok = ready();
    body.group.visible = ok;
    for (let i = 0; i < cards.length; i++) cards[i].el.classList.toggle('is-loading', i === at && !ok);
    el.classList.toggle('is-near', base > 0.05);
    body.group.rotation.set(0, Math.PI + yaw, 0);                             // (a body looks along -z: the picture is taken from +z)
    if (ok) stepAct(dt);
    stepTail(dt);
    if (posing && body.body && laid !== body.body) { laid = body.body; for (const S of ['L', 'R']) { body.setHand(S, posing.hands[S]); if (Array.isArray(posing.hands[S])) laid.curl[S].set(posing.hands[S]); } }      // fingers laid on something lie there from the first picture, also when the real body comes late
    body.update(Math.max(dt, 1e-3));
    if (body.body) for (const m of body.body.mats) if (m.emissiveMap && m.emissive.r !== FILL) m.emissive.setScalar(FILL);      // (its own materials, and gone with it)
    lights(true);
    return true;
  }
  function leaveStage() {
    open_ = false; stopAct(0); stepTail(0);
    lights(false);
    stage.floor.visible = false;
    if (body) { const b = body; body = null; bodyKey = ''; try { b.group.removeFromParent(); b.dispose(); } catch (err) { console.warn('[who]', err); } }
    const cam = G.camera;
    if (cam && shift !== null) { shift = null; cam.clearViewOffset(); cam.zoom = 1; cam.updateProjectionMatrix(); }
  }

  /* ------------------------------------------------------------ the screen */

  function build() {
    if (el) return true;
    kit = G.hud && G.hud.kit;
    if (!kit) return false;
    const { h, add, navItem, makeScreen } = kit;
    el = h('div', 'dg-who');
    const head = h('div', 'dg-who__head');
    add(head, h('h2', 'dg-h', 'Who\u2019s on shift?'), navItem('Back', () => done(null), 'dg-item--back'));
    const row = h('div', 'dg-who__cards');
    cards = CHARACTERS.map((ch, i) => {
      const c = CARD[ch], card = h('section', 'dg-who__card');
      card.dataset.ch = ch;
      const room = h('div', 'dg-who__room'), text = h('div', 'dg-who__text');
      room.dataset.noscroll = '';
      add(text, h('h3', 'dg-who__name', c.name), h('p', 'dg-who__line', c.line));
      const em = h('div', 'dg-who__emotes');
      const btn = {};
      const list = emotesOf(ch);
      for (const e of list) { const b = navItem(e.name, () => tap(e.id), 'dg-who__emote'); btn[e.id] = b; em.appendChild(b); }
      em.appendChild(h('p', 'dg-who__none', 'And everybody can do all the others.'));
      const take = navItem('Choose ' + c.name, () => done(ch), 'dg-item--inline dg-who__take');
      add(text, em, take);
      const small = h('div', 'dg-who__small');
      small.innerHTML = FIGURE[ch];
      add(card, room, small, text);
      card.addEventListener('click', () => { if (i !== at) { kit.sfx('ui_click'); turn(i - at); } });
      drag(room);
      row.appendChild(card);
      return { ch, el: card, room, take, btn, fade: 0 };
    });
    const foot = h('div', 'dg-who__foot');
    const prev = h('div', 'dg-who__arrow is-prev'), next = h('div', 'dg-who__arrow is-next');
    for (const [b, d, label] of [[prev, -1, 'Previous'], [next, 1, 'Next']]) { b.setAttribute('role', 'button'); b.setAttribute('aria-label', label); b.innerHTML = '<svg viewBox="0 0 24 24"><path d="' + (d < 0 ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7') + '"/></svg>'; b.addEventListener('click', (e) => { e.stopPropagation(); kit.sfx('ui_click'); turn(d); }); }
    const dots = h('div', 'dg-who__dots');
    for (const ch of CHARACTERS) dots.appendChild(h('i'));
    add(foot, prev, dots, next, h('p', 'dg-who__note', 'Only the look changes. Everyone on the ward will still call you Casey.'));
    add(el, head, row, foot);
    swipe(row);
    scr = makeScreen('who', el, {
      back: () => done(null),
      initial: () => cards[at].take,
      onKey: (action) => { if (action === 'left' || action === 'right') { turn(action === 'left' ? -1 : 1); return true; } return false; },
    });
    kit.mount(el);
    return true;
  }
  function paint() {
    if (!el) return;
    cards.forEach((c, i) => {
      c.el.classList.toggle('is-open', i === at);
      for (const id in c.btn) c.btn[id].classList.toggle('is-playing', tapped === id);
      c.take.classList.toggle('is-now', CHARACTERS[i] === G.settings.character && !(opened && opened.from === 'start'));
      c.take.querySelector('.dg-item__label').textContent = (opened && opened.from === 'start' ? 'Clock in as ' : 'Choose ') + CARD[CHARACTERS[i]].name;
    });
    el.querySelectorAll('.dg-who__dots i').forEach((d, i) => d.classList.toggle('is-on', i === at));
  }
  function turn(d) {
    const next = clamp(at + d, 0, CHARACTERS.length - 1);
    if (next === at) return;
    at = next; tapped = null; cards[at].fade = 0;
    wear(CHARACTERS[at]); paint();
    kit.select(scr, cards[at].take, false);
  }
  function drag(room) {
    let id = null, x = 0;
    room.addEventListener('pointerdown', (e) => { id = e.pointerId; x = e.clientX; dragging = true; try { room.setPointerCapture(id); } catch { /* fine */ } });
    room.addEventListener('pointermove', (e) => { if (e.pointerId !== id) return; yaw += (e.clientX - x) * 0.011; x = e.clientX; });
    const end = (e) => { if (e.pointerId === id) { id = null; dragging = false; } };
    room.addEventListener('pointerup', end); room.addEventListener('pointercancel', end);
  }
  function swipe(row) {
    let id = null, x = 0, y = 0;
    row.addEventListener('pointerdown', (e) => { if (e.target.closest && e.target.closest('.dg-who__room')) return; id = e.pointerId; x = e.clientX; y = e.clientY; });
    row.addEventListener('pointerup', (e) => { if (e.pointerId !== id) return; id = null; const dx = e.clientX - x; if (Math.abs(dx) > 46 && Math.abs(dx) > 1.6 * Math.abs(e.clientY - y)) turn(dx < 0 ? 1 : -1); });
    row.addEventListener('pointercancel', () => { id = null; });
  }

  /** → Promise: the choice, or null (Back). */
  function open({ from = 'menu', onPick = null } = {}) {
    if (!build() || G.state !== 'menu') return Promise.resolve(from === 'start' ? current() : null);
    if (open_) return Promise.resolve(null);
    return new Promise((resolve) => {
      opened = { from, onPick, resolve };
      at = Math.max(0, CHARACTERS.indexOf(known(G.settings.character)));
      open_ = true;
      startEmote === undefined && import('./emotes.js').then((m) => { startEmote = m.startEmote || null; }, () => { startEmote = null; });
      wear(CHARACTERS[at]); paint();
      kit.openScreen(scr);
    });
  }
  function done(ch) {
    if (!opened) return;
    const o = opened; opened = null;
    leaveStage();
    kit.closeScreen(scr);
    if (ch) set(ch);
    else if (G.settings.character !== 'casey') preloadAvatar(known(G.settings.character), 2);         // (Back: my own again, if the cards took it)
    lookAt(null);
    if (ch) { if (o.onPick) try { o.onPick(ch); } catch (err) { console.warn('[who]', err); } }
    o.resolve(ch);
  }

  const who = {
    open, current, set, dress, camera,
    close: () => done(null),
    get isOpen() { return open_; },
    name: (ch) => CARD[known(ch)].name,
    /** For tests. */
    debug: () => ({ at: CHARACTERS[at], act, tapped, ready: ready(), real: !!(body && body.body), yaw, body }),
  };
  G.who = who;
  return who;
}

/** The closed cards: small figures, ours. */
const F = (d) => '<svg viewBox="0 0 60 120" aria-hidden="true">' + d + '</svg>';
const FIGURE = {
  casey: F('<path d="M30 8c6 0 9 4 9 10s-3 11-9 11-9-5-9-11 3-10 9-10z"/><path d="M17 34h26c4 1 6 4 7 9l4 26-6 1-6-20v22H18V50l-6 20-6-1 4-26c1-5 3-8 7-9z"/><path d="M18 74h24l1 41H33l-3-30-3 30H17z"/>'),
  tendha: F('<path d="M21 13c0-6 5-9 10-9 5 0 9 3 9 8l-1 3c0 6-4 11-9 11s-9-5-9-11z"/><path d="M22 32h16c5 1 8 4 9 9l3 30-5 1-5-19 2 25H18l1-25-3 8c-1 3-5 4-7 1L4 42l-3-9 2-7 2 4 1-6 2 6 3-4 0 6-2 4 5 14 3-10c1-4 2-7 5-8z"/><path d="M19 77h22l1 39h-9l-3-32-3 32h-9z"/>'),
  lala: F('<path d="M20 22l-6-1 5-4-5-4 7 0-4-6 7 3-1-7 5 5 2-7 3 7 5-6-1 7 7-3-4 6 7 0-5 4 5 4-6 1c0 6-4 11-10 11s-11-5-11-10z"/><path d="M19 32c4 4 18 4 22 0l4 4c5 2 7 5 8 10l3 26-8 2-3-18v22H15V56l-3 18-8-2 3-26c1-5 3-8 8-10z"/><path d="M17 80h26l-1 28H32l-2-22-2 22H18zM16 110h12v6H15zM32 110h12l1 6H32z"/>'),
  angelina: F('<path d="M30 2c6 0 9 3 9 7l-1 4c3 2 5 5 5 9l-1 5h-3c0 5-4 9-9 9s-9-4-9-9h-3l-1-5c0-4 2-7 5-9l-1-4c0-4 3-7 9-7z"/><path d="M16 28l2 6-2 6-2-6zM44 28l2 6-2 6-2-6z"/><path d="M22 37h16l5 4c3 6 5 13 6 20l1 14-6 1-3-14-2-7v7l3 20H18l3-20v-7l-2 7-3 14-6-1 1-14c1-7 3-14 6-20z"/><path d="M20 84h9l-1 32H17v-5l3-3zM31 84h9v24l3 3v5H32z"/>'),
};
