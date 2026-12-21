// remote.js — playing together, the game side ("sync"). net.js moves messages; this file makes them the game.
//
// CONTRACT3 "What is shared" / "Rules of the duo game" / "Code changes this implies". Two simulations, shared events:
// each browser runs the whole night; what keeps them together is listed here. In solo every hook below is inert and
// the game takes exactly the paths it took before duo existed.
//
// EXPORTS
//   initRemote() → remote (also G.remote). main.js calls it right after initNet(), BEFORE render.warmup(), because it
//                  reserves the partner's torch SpotLight in every mode (the light count must never change: a new
//                  light recompiles every shader).
//
// THE REMOTE OBJECT
//   remote.update(dt)          main loop (real time, every state): the avatar, the name tag, the pending-use queue
//   remote.avatar              { character, light, tag, visible }   (debug / tests)
//   remote.players()           ctx.players: solo [G.player] (unchanged); duo [localView, remoteView] where each is
//                              { local, id, name, pos, yaw, pitch, room, torch, hidden, seated, seat, canSee(v, d),
//                                isLookingAt(v, angle, dist), teleport? (local only) }
//   remote.views()             the raw G.players views ([] in solo)
//   remote.mark(label, night)  story.js: the host passed a beat (broadcast); called only when not fast-forwarding
//   remote.ping()              player.js: the interact button on nothing, in duo → a diamond where you look (1 / 2 s)
//   remote.pending             the pending-remote 'use' queue [{ id, at }] (debug)
//   remote.debug()             state for tests
//
// WHAT IS SENT (all guarded by G.net.duo)
//   use {id}         a story task interactable (ctx.tap, once: true → handle.share) completed locally → the peer
//                    fires the same id (interact.trigger(h, { remote: true }) never echoes). No enabled interactable
//                    with that id yet → queued until one appears (90 s, cleared at night start / stop).
//   door {id,action} the local player opened / closed a door (level.js door.open/close with by 'player') → the peer
//                    applies it with by 'remote' (never re-sent).
//   mark {label, night, i}   host only: the host's script passed a beat. A guest that has not passed it 6 s later
//                    calls story.skipTo(label) (same night only; at most one catch-up per 8 s).
//   clock {m, night} host → guest every 4 s: the guest's clock snaps to the host's when it is 2+ minutes off.
//   ending {id, variant, cause, line, called, catches, night}   whoever starts an ending tells the other, who runs
//                    the same one (endings are shared). Host-authoritative in the chase: the guest's Gideon is
//                    driven by the host there, so the catches that end the night happen on the host.
//   fx {k:'ping', x, y, z}   the ping diamond.     pause {on}   the partner opened / closed the pause menu (toast).
//   npc / caught     (actors.js) the killer during the chase, host-authoritative.
//
// The avatar: CAST.casey (cast.js) — a healthcare assistant in a pale-green tunic with a torch in the right hand,
// interpolated by net.js 120 ms behind real time and smoothed once more here; walk / run / idle / sit from the
// stream; a small floating name (fixed size on screen) 2.2–12 m away when the partner is lit, lit by their own torch
// or close (never through walls: the tag is depth-tested and needs a clear line), only in free play (no label in a
// cutscene, an ending, Room 9 / its airlock, or while the story holds you); the avatar is hidden while hiding, while
// sharing a seat with you, and whenever either of you is in Bed 9.

import { THREE, G, events, clamp, damp, angleDelta } from './core.js';
import { makeCastCharacter } from './cast.js';
import { makeHeldItem } from './characters.js';
import { getInteractable, listInteractables, trigger } from './interact.js';
import * as audio from './audio.js';
import { F as NF } from './net.js';

const NAME_DIST = 12;
const NAME_NEAR = 2.2;          // m: closer than this the partner is plainly there — no label (fades in to NAME_NEAR + 0.8)
const NAME_PX = 30;             // CSS px: the label's height on screen (the name itself is about half of it)
const NAME_FRAC = 0.042;        // …or this share of the screen height when that is larger (big monitors)
// rooms where the night is a scene, not a walk: the label would sit over the moment (Room 9 and its airlock)
const NAME_QUIET_ROOMS = new Set(['side_room_9', 'room9_lobby']);
const QUEUE_LIFE = 90;          // s a queued remote 'use' waits for its interactable
const DOOR_LIFE = 8;           // s a partner's door waits for this machine's story to unlock it (then dropped)
const MARK_GRACE = 6;           // s before a guest that has not passed the host's mark catches up
const CATCHUP_GAP = 8;          // s between two catch-ups
const PING_GAP = 2;             // s between two of your own pings
const CLOCK_EVERY = 4;          // s between host clock corrections
const TORCH_CD = 120;           // the partner's torch (a touch under the player's own 135 cd: it is not in your hand)
const nowS = () => performance.now() / 1000;

let remote = null;

export function initRemote() {
  if (remote) return remote;

  /* ------------------------------------------------------------ the avatar */

  let character = null;
  try { character = makeCastCharacter('casey'); } catch (err) { console.warn('[remote] no avatar', err); }
  const group = character ? character.group : new THREE.Group();
  group.name = 'remote:partner';
  group.visible = false;
  if (G.scene) G.scene.add(group);
  let torchItem = null;
  if (character && character.attach) {
    try { torchItem = makeHeldItem('flashlight'); character.attach(torchItem, 'handR'); } catch (err) { torchItem = null; }
  }
  // the partner's torch: reserved now, in every mode, and only ever dimmed (never added / removed / hidden)
  const light = new THREE.SpotLight(0xffe3bd, 0, 18, 0.5, 0.3, 2);
  light.name = 'remote_torch';
  light.userData.noShadow = true;          // render.js: only the local torch casts
  light.userData.noSpill = true;           // render.js: no ambient spill from a torch across the ward
  light.castShadow = false;
  if (G.scene) { G.scene.add(light); G.scene.add(light.target); }

  // the name tag: a depth-tested sprite (walls hide it), drawn small above the head
  let tag = null, tagName = null;
  function makeTag(name) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 64;
    const g = c.getContext('2d');
    g.clearRect(0, 0, 256, 64);
    g.font = '600 30px system-ui, -apple-system, "Segoe UI", sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    // a faint dark plate so the name still reads against a lit ceiling panel
    const tw = Math.min(244, g.measureText(String(name || 'Partner').toUpperCase().slice(0, 12)).width + 28);
    g.fillStyle = 'rgba(8, 14, 11, 0.42)';
    g.fillRect(128 - tw / 2, 14, tw, 40);
    g.shadowColor = 'rgba(0,0,0,0.85)'; g.shadowBlur = 8;
    g.fillStyle = 'rgba(214, 238, 220, 0.92)';
    g.fillText(String(name || 'Partner').toUpperCase().slice(0, 12), 128, 34);
    const tex = new THREE.CanvasTexture(c);
    if ('colorSpace' in tex && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    // fixed size on screen (sizeAttenuation off): a small label at any distance, never a wall of letters up close.
    // The scale is set every frame from the viewport (tagScale) so it reads the same on a phone and a monitor.
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: true, depthWrite: false, fog: true, sizeAttenuation: false });
    const s = new THREE.Sprite(mat);
    s.scale.set(0.24, 0.06, 1);
    s.name = 'remote_tag';
    s.renderOrder = 5;
    return s;
  }
  function setTag(name) {
    if (name === tagName && tag) return;
    if (tag) { tag.removeFromParent(); tag.material.map.dispose(); tag.material.dispose(); }
    tagName = name;
    tag = makeTag(name);
    tag.visible = false;
    if (G.scene) G.scene.add(tag);
  }

  const A = {                              // the smoothed avatar state
    has: false, x: 0, z: 0, yaw: 0, speed: 0, anim: 'idle', lx: 0, lz: 0, cullT: 0, culled: false, stepIdx: null,
    torch: 0,
  };
  const _v = new THREE.Vector3(), _d = new THREE.Vector3(), _h = new THREE.Vector3();

  function remoteView() {
    const net = G.net;
    if (!net || !net.duo || !Array.isArray(G.players)) return null;
    const r = G.players[1];
    return r && !r.local && r.pos ? r : null;
  }
  function localSeatId() { const p = G.player; return p && p.seated && p.seat ? (p.seat.id || 'seat') : null; }
  /** Hidden while hiding, while both of you sit on the same spot, and whenever either of you is in Bed 9. */
  function shouldHide(r) {
    if (!r) return true;
    if (r.age > 6) return true;
    if (r.hidden || r.anim === 'hide') return true;
    const mine = localSeatId();
    if (mine === 'bed9' || r.seat === 'bed9') return true;
    const p = G.player;
    if (mine && r.seated && p && Math.hypot(p.pos.x - r.pos.x, p.pos.z - r.pos.z) < 0.5) return true;
    return false;
  }
  /**
   * The label belongs to free play: not in a cutscene or an ending (Bed 9, the credits shots), not while the story
   * holds the local player (frozen, seated, walked by script), and not in Room 9 or its airlock (the Night 5 scene,
   * the early endings) — the moment is the picture there, and you are a step from each other anyway.
   */
  function tagAllowed(p, r) {
    if (G.state !== 'playing' && G.state !== 'paused') return false;
    if (p.frozen || p.seated || p.fallen) return false;
    if (NAME_QUIET_ROOMS.has(p.room) || NAME_QUIET_ROOMS.has(r.room)) return false;
    return true;
  }
  /** sizeAttenuation is off: scale is a share of the screen height × 2·tan(fov/2). Height = max(NAME_PX, NAME_FRAC·H). */
  function tagScale() {
    const cam = G.camera;
    const fov = cam && cam.fov ? cam.fov : 68;
    const hpx = Math.max(1, (typeof window !== 'undefined' && window.innerHeight) || 720);
    const frac = Math.max(NAME_PX / hpx, NAME_FRAC);
    const sy = frac * 2 * Math.tan((fov * Math.PI) / 360);
    tag.scale.set(sy * 4, sy, 1);                 // the canvas is 256 × 64
  }
  function lightAtSafe(x, z) { try { return G.level && G.level.lightAt ? G.level.lightAt(x, z) : 1; } catch { return 1; } }
  function clearLine(ax, az, bx, bz) { try { return !G.world || !G.world.segmentClear || G.world.segmentClear(ax, az, bx, bz); } catch { return true; } }

  function updateAvatar(dt) {
    const r = remoteView();
    const hide = shouldHide(r);
    if (!r || !character) {
      if (group.visible) group.visible = false;
      if (light.intensity !== 0) light.intensity = 0;
      if (tag) tag.visible = false;
      A.has = false;
      return;
    }
    // smooth once more (net already interpolates 120 ms behind): kills the last stutter of a jittery link
    if (!A.has || Math.hypot(r.pos.x - A.x, r.pos.z - A.z) > 3) { A.x = r.pos.x; A.z = r.pos.z; A.yaw = r.yaw; A.lx = A.x; A.lz = A.z; A.speed = 0; A.has = true; }
    else {
      A.x = damp(A.x, r.pos.x, 14, dt); A.z = damp(A.z, r.pos.z, 14, dt);
      A.yaw += angleDelta(A.yaw, r.yaw) * Math.min(1, dt * 12);
    }
    const inst = dt > 0 ? Math.hypot(A.x - A.lx, A.z - A.lz) / dt : 0;
    A.speed = damp(A.speed, Math.min(inst, 6), 8, dt);
    A.lx = A.x; A.lz = A.z;

    group.visible = !hide && !A.culled;
    group.position.set(A.x, 0, A.z);
    group.rotation.set(0, A.yaw, 0);

    // animation from the stream (walk / run speed-matched so the feet do not skate)
    let want = r.anim || 'idle';
    if (want === 'hide') want = 'idle';
    if (want === 'fall') want = 'slump';
    if ((want === 'walk' || want === 'run') && A.speed < 0.15) want = 'idle';
    if (want === 'idle' && A.speed > 0.6) want = A.speed > 3.4 ? 'run' : 'walk';
    if (want === 'walk' || want === 'run') {
      const ss = (character.strideSpeed && character.strideSpeed[want]) || (want === 'run' ? 3.5 : 1.3);
      character.setAnim(want, { speed: clamp(A.speed / ss, 0.35, 1.8), fade: 0.3 });
    } else if (character.anim !== want) character.setAnim(want, { fade: 0.35 });
    if (torchItem) torchItem.visible = !!r.torch || want === 'walk' || want === 'run' || want === 'idle';
    if (group.visible) character.update(Math.max(dt, 1e-3));
    // head follows the partner's pitch a little
    if (group.visible && character.bones && character.bones.head) {
      character.bones.head.rotation.x += clamp(-(r.pitch || 0) * 0.6, -0.5, 0.5);
    }

    // footsteps (the partner is heard before seen in the dark)
    const gait = character.anim === 'walk' || character.anim === 'run';
    if (gait && !hide && character.phase != null) {
      const idx = Math.floor(character.phase * 2);
      if (A.stepIdx !== null && idx !== A.stepIdx) {
        const p = G.player;
        const d = p ? Math.hypot(p.pos.x - A.x, p.pos.z - A.z) : 99;
        if (d < 22) { try { audio.play('step_npc', { pos: _v.set(A.x, 0.05, A.z), volume: character.anim === 'run' ? 0.85 : 0.6 }); } catch { /* no audio */ } }
      }
      A.stepIdx = idx;
    } else A.stepIdx = null;

    // the torch: from the right hand, along the partner's yaw / pitch
    const lit = !!r.torch && !hide;
    A.torch = damp(A.torch, lit ? 1 : 0, 18, dt);
    light.intensity = A.torch < 0.01 ? 0 : TORCH_CD * A.torch;
    const cy = Math.cos(r.pitch || 0), sy = Math.sin(r.pitch || 0);
    _d.set(-Math.sin(A.yaw) * cy, sy, -Math.cos(A.yaw) * cy);
    light.position.set(A.x - _d.x * 0.05 + Math.cos(A.yaw) * 0.2, 1.3, A.z - _d.z * 0.05 - Math.sin(A.yaw) * 0.2);
    light.target.position.set(light.position.x + _d.x * 6, light.position.y + _d.y * 6, light.position.z + _d.z * 6);
    light.target.updateMatrixWorld();

    // the name: 2.2–12 m, a clear line, and the partner visible (lit, their torch on, or close); never over a scene
    const p = G.player;
    setTag(r.name || (G.net && G.net.peer && G.net.peer.name) || 'Partner');
    if (tag) {
      let show = false, d = 99;
      if (p && group.visible && tagAllowed(p, r)) {
        d = Math.hypot(p.pos.x - A.x, p.pos.z - A.z);
        if (d < NAME_DIST && d > NAME_NEAR && clearLine(p.pos.x, p.pos.z, A.x, A.z)) {
          show = d < 4 || r.torch || lightAtSafe(A.x, A.z) > 0.12 || (p.flashlight && p.isLookingAt && p.isLookingAt(_h.set(A.x, 1.5, A.z), 0.45, 18));
        }
      }
      tag.visible = !!show;
      if (show) {
        character.headWorldPos(_h);
        tag.position.set(_h.x, _h.y + 0.36, _h.z);
        tagScale();
        tag.material.opacity = clamp((d - NAME_NEAR) / 0.8, 0, 1);
      }
    }

    // cull through walls (as actors.js does): skip drawing when no line from the camera for a while
    A.cullT -= dt;
    if (A.cullT <= 0 && G.camera) {
      A.cullT = 0.2;
      G.camera.getWorldPosition(_v);
      const d = Math.hypot(_v.x - A.x, _v.z - A.z);
      const seen = d < 5 || clearLine(_v.x, _v.z, A.x, A.z) || clearLine(_v.x, _v.z, A.x + Math.cos(A.yaw) * 0.4, A.z - Math.sin(A.yaw) * 0.4)
        || clearLine(_v.x, _v.z, A.x - Math.cos(A.yaw) * 0.4, A.z + Math.sin(A.yaw) * 0.4);
      A.culled = d > 64 || !seen;
    }
  }

  /* ------------------------------------------------------- shared events */

  const pending = [];                     // remote 'use' ids waiting for their interactable
  let lastPing = -1e9, lastCatchup = -1e9, clockT = 0;
  const markTimers = new Set();
  const stats = { useSent: 0, useRecv: 0, useApplied: 0, useQueued: 0, useExpired: 0, doorSent: 0, doorRecv: 0, marksSent: 0, marksRecv: 0, catchups: 0, endingsSent: 0, endingsRecv: 0, pings: 0 };
  const duo = () => !!(G.net && G.net.duo);
  const send = (t, d) => (duo() ? G.net.send(t, d) : false);

  // only shared story tasks (ctx.tap once → handle.share) are fired for the partner: doors, readables and standing
  // prompts are the local player's own (an honest peer never sends them; a desynced or stale one must not run them)
  function canFire(h) { return !!h && h.share === true && (h.canRemote ? !!h.canRemote() : false); }
  function applyUse(id) {
    let h = getInteractable(id);
    if (!h || !canFire(h)) h = listInteractables().find((x) => x.id === id && canFire(x)) || null;
    if (!h) return false;
    stats.useApplied++;
    return trigger(h, { remote: true });
  }
  function flushPending() {
    if (!pending.length) return;
    const t = nowS();
    for (let i = pending.length - 1; i >= 0; i--) {
      const q = pending[i];
      if (t - q.at > QUEUE_LIFE) { pending.splice(i, 1); stats.useExpired++; continue; }
      if (applyUse(q.id)) pending.splice(i, 1);
    }
  }
  // the partner's doors: mirror only what the local player could do here — never open a door this machine's story
  // keeps locked or refuses (canPlayerOpen), never move one it holds locked. A door the partner's script unlocked a
  // moment before this one's (the guest runs a little behind) waits DOOR_LIFE s for the local unlock, then is dropped.
  // Story doors whose opening is a task (Room 9's "Open it anyway") travel as the shared 'use' instead.
  const pendingDoors = new Map();          // door id → { action, at }
  function applyDoor(id, action) {
    const door = G.level && G.level.doors && G.level.doors.get(id);
    if (!door) return true;                // unknown door: nothing to wait for
    const close = action === 'close';
    if (close ? !door.isOpen : door.isOpen) return true;
    if (door.locked || door.exterior) return false;
    if (!close && door.canPlayerOpen) {
      let ok = false;
      try { ok = door.canPlayerOpen(door) === true; } catch { ok = false; }
      if (!ok) return false;
    }
    try { if (close) door.close('remote', {}); else door.open('remote', {}); } catch (err) { console.warn('[remote] door', err); }
    return true;
  }
  function flushDoors() {
    if (!pendingDoors.size) return;
    const t = nowS();
    for (const [id, q] of pendingDoors) {
      if (t - q.at > DOOR_LIFE) { pendingDoors.delete(id); continue; }
      if (applyDoor(id, q.action)) pendingDoors.delete(id);
    }
  }
  function clearPending() { pending.length = 0; pendingDoors.clear(); for (const tm of markTimers) clearTimeout(tm); markTimers.clear(); }

  // local completions → the peer (interact.js emits 'interact' { id, handle, remote })
  events.on('interact', (e) => {
    if (!e || e.remote || !duo()) return;
    const h = e.handle;
    if (!h || !h.share) return;
    if (send('use', { id: h.id })) stats.useSent++;
  });
  // the local player's doors (level.js emits 'door:player' { id, action } from door.open/close with by 'player')
  events.on('door:player', (e) => {
    if (!e || !duo() || !e.id) return;
    if (send('door', { id: e.id, action: e.action === 'close' ? 'close' : 'open' })) stats.doorSent++;
  });
  events.on('night:start', clearPending);
  events.on('night:stop', clearPending);

  function story() { return G.story || null; }

  function bindNet(net) {
    if (!net || net.__remoteBound) return;
    net.__remoteBound = true;
    // richer shapes for some messages (net.define): the night travels with marks / clock, endings carry their info
    try {
      const Fd = NF;
      if (Fd) {
        net.define('mark', { label: Fd.id, i: Fd.opt(Fd.int(0, 99999)), t: Fd.opt(Fd.num(0, 1e7)), night: Fd.opt(Fd.int(1, 5)) });
        net.define('clock', { m: Fd.num(0, 3000), night: Fd.int(1, 5) });
        net.define('ending', { id: Fd.id, variant: Fd.opt(Fd.strOrInt), cause: Fd.opt(Fd.str(16)), line: Fd.opt(Fd.str(16)), called: Fd.opt(Fd.bool), catches: Fd.opt(Fd.int(0, 9)), night: Fd.opt(Fd.int(1, 5)) });
        net.define('caught', { who: Fd.id, final: Fd.bool, count: Fd.opt(Fd.int(0, 9)) });
      }
    } catch (err) { console.warn('[remote] define', err); }

    net.on('use', (d) => {
      stats.useRecv++;
      if (!d || !d.id) return;
      if (!applyUse(d.id)) { pending.push({ id: d.id, at: nowS() }); stats.useQueued++; if (pending.length > 40) pending.shift(); }
    });
    net.on('door', (d) => {
      stats.doorRecv++;
      if (!d || !d.id) return;
      if (!applyDoor(d.id, d.action)) pendingDoors.set(d.id, { action: d.action, at: nowS() });
      else pendingDoors.delete(d.id);
    });
    net.on('mark', (d) => {
      stats.marksRecv++;
      if (!net.isGuest || !d || !d.label) return;
      const st = story();
      if (!st || !st.running) return;
      const night = d.night || G.night;
      const tm = setTimeout(() => {
        markTimers.delete(tm);
        const s = story();
        if (!s || !s.running || !G.net || !G.net.isGuest || G.night !== night) return;
        const ds = s.debugState ? s.debugState() : null;
        if (!ds || ds.skipping || ds.marks.includes(d.label)) return;
        if (G.state === 'ending' || G.state === 'menu') return;
        if (nowS() - lastCatchup < CATCHUP_GAP) return;
        lastCatchup = nowS();
        stats.catchups++;
        console.info('[remote] catching up with the host: skipTo(' + d.label + ')');
        try { s.skipTo(d.label, night); } catch (err) { console.warn('[remote] catch-up', err); }
      }, MARK_GRACE * 1000);
      markTimers.add(tm);
    });
    net.on('clock', (d) => {
      if (!net.isGuest || !d) return;
      const st = story();
      if (st && st.running && G.night === d.night && st.syncClock) st.syncClock(d.m);
    });
    net.on('ending', (d) => {
      stats.endingsRecv++;
      const st = story();
      if (!st || !d || !d.id) return;
      const opts = {};
      for (const k of ['variant', 'cause', 'line', 'called', 'catches', 'night']) if (d[k] != null) opts[k] = d[k];
      if (st.remoteEnding) st.remoteEnding(d.id, opts);
    });
    net.on('fx', (d) => {
      if (!d || d.k !== 'ping' || d.x == null || d.z == null) return;
      const h = G.hud;
      if (h && h.ping) { try { h.ping(new THREE.Vector3(d.x, d.y != null ? d.y : 1, d.z), 3); } catch { /* ignore */ } }
      try { audio.play('ui_hover', { volume: 0.5 }); } catch { /* ignore */ }
    });
    net.on('pause', (d) => {
      const h = G.hud;
      const who = (net.peer && net.peer.name) || 'Your partner';
      if (h && h.toast && G.state !== 'menu') h.toast(d && d.on === false ? who + ' is back.' : who + ' is on a break. The ward is not.', 3);
    });
    // the chase (actors.js): the host's killer drives the guest's copy; the host decides every catch
    net.on('npc', (d) => { if (net.isGuest && G.actors && G.actors.applyNet) G.actors.applyNet(d); });
    net.on('caught', (d) => {
      if (!net.isGuest || !d) return;
      const mine = d.who === (net.me && net.me.id);
      const g = G.actors && G.actors.get && G.actors.get('gideon');
      if (d.final && G.actors && G.actors.netRelease) G.actors.netRelease('gideon', 6);
      const p = G.player;
      if (mine || d.final) {
        events.emit('caught', { by: 'gideon', count: d.count || 1, final: !!d.final, hidden: mine && !!(p && p.hidden), spot: mine && p ? p.hideSpot || null : null, who: d.who, remote: !mine, net: true });
      } else if (g && p && Math.hypot(g.pos.x - p.pos.x, g.pos.z - p.pos.z) < 25) {
        try { audio.play('grab', { pos: new THREE.Vector3(g.pos.x, 1.2, g.pos.z), volume: 0.9 }); } catch { /* ignore */ }
      }
    });
    net.on('fx', (d) => { if (d && d.k === 'flush' && net.isHost && G.actors && G.actors.flushRemote) G.actors.flushRemote(d.e || 'gideon'); });
    net.on('peer:left', () => {
      clearPending();
      // the notice itself is net.js's (connectUi: in the duo panel at the title, a toast in a shift) — not repeated here
    });
  }

  /** Called by story.js ctx.mark when not fast-forwarding. Host only. */
  function mark(label, night, i) {
    if (!G.net || !G.net.isHost) return;
    if (send('mark', { label: String(label).slice(0, 64), night: night | 0 || 1, i: i | 0 })) stats.marksSent++;
  }

  /** The partner's ping, from where the local player looks. */
  function ping() {
    if (!duo()) return false;
    const t = nowS();
    if (t - lastPing < PING_GAP) return false;
    const cam = G.camera, w = G.world;
    if (!cam) return false;
    lastPing = t;
    cam.getWorldPosition(_v);
    cam.getWorldDirection(_d);
    let dist = 12;
    try { const hit = w && w.raycast ? w.raycast(_v, _d, 30, { sight: true }) : null; if (hit) dist = Math.max(0.6, hit.dist - 0.15); } catch { /* ignore */ }
    const p = _h.copy(_v).addScaledVector(_d, dist);
    p.y = clamp(p.y, 0.1, 2.6);
    const h = G.hud;
    if (h && h.ping) { try { h.ping(p.clone(), 3, { mine: true, silent: true }); } catch { /* ignore */ } }
    try { audio.play('ui_hover', { volume: 0.35 }); } catch { /* ignore */ }
    send('fx', { k: 'ping', x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2) });
    stats.pings++;
    return true;
  }

  /** ctx.players — solo: [G.player] exactly as before; duo: a view of each player. */
  function players() {
    const p = G.player;
    if (!duo() || !p) return p ? [p] : [];
    const out = [{
      local: true, id: G.net.me.id, name: G.net.me.name, pos: p.pos, yaw: p.yaw, pitch: p.pitch, room: p.room || null,
      torch: !!p.flashlight, hidden: !!p.hidden, seated: !!p.seated, seat: p.seat ? (p.seat.id || 'seat') : null,
      canSee: (v, d) => (p.canSee ? p.canSee(v, d) : true),
      isLookingAt: (v, a, d) => (p.isLookingAt ? p.isLookingAt(v, a, d) : false),
      teleport: (...a) => p.teleport(...a),
    }];
    const r = remoteView();
    if (r) out.push(remoteWrap(r));
    return out;
  }
  function remoteWrap(r) {
    const looks = (v, angle = 0.35, dist = 30) => remoteLooksAt(r, v, angle, dist);
    return {
      local: false, id: r.id, name: r.name, pos: r.pos.clone(), yaw: r.yaw, pitch: r.pitch, room: r.room || null,
      torch: !!r.torch, hidden: !!r.hidden, seated: !!r.seated, seat: r.seat || null,
      canSee: (v, d = 40) => remoteLooksAt(r, v, 1.0, d),
      isLookingAt: looks,
    };
  }
  /** Is the partner (view r) looking at point v (within `angle` of their view centre, `dist`, clear line)? */
  function remoteLooksAt(r, v, angle = 0.35, dist = 30) {
    if (!r || !v) return false;
    const ex = r.pos.x, ey = r.seated ? 1.2 : 1.6, ez = r.pos.z;
    const dx = v.x - ex, dy = (v.y != null ? v.y : 1.2) - ey, dz = v.z - ez;
    const d = Math.hypot(dx, dy, dz);
    if (d > dist) return false;
    if (d > 0.3) {
      const cp = Math.cos(r.pitch || 0);
      const fx = -Math.sin(r.yaw) * cp, fy = Math.sin(r.pitch || 0), fz = -Math.cos(r.yaw) * cp;
      const dot = (dx * fx + dy * fy + dz * fz) / d;
      if (Math.acos(clamp(dot, -1, 1)) > angle) return false;
    }
    return clearLine(ex, ez, v.x, v.z);
  }

  /* ------------------------------------------------------------ per frame */

  function update(dt) {
    if (G.net) bindNet(G.net);
    try { updateAvatar(dt); } catch (err) { if (G.debug) console.warn('[remote] avatar', err); }
    if (!duo()) { if (pending.length) pending.length = 0; if (pendingDoors.size) pendingDoors.clear(); return; }
    flushPending();
    flushDoors();
    // host: the clock, now and then
    clockT -= dt;
    if (clockT <= 0) {
      clockT = CLOCK_EVERY;
      const st = story();
      if (G.net.isHost && st && st.running && G.state !== 'ending' && st.clockMinutes != null) send('clock', { m: st.clockMinutes, night: G.night || 1 });
    }
  }

  remote = {
    update,
    get avatar() { return { character, light, tag, visible: group.visible, culled: A.culled, x: A.x, z: A.z, anim: character && character.anim, tag: !!(tag && tag.visible) }; },
    players,
    views: () => (duo() && Array.isArray(G.players) ? G.players : []),
    remoteLooksAt,
    mark,
    ping,
    pending,
    sendEnding(id, opts = {}) {
      if (!duo()) return false;
      const d = { id: String(id) };
      for (const k of ['variant', 'cause', 'line', 'called', 'catches', 'night']) if (opts[k] != null && (typeof opts[k] !== 'object')) d[k] = opts[k];
      const ok = send('ending', d);
      if (ok) stats.endingsSent++;
      return ok;
    },
    debug() { return { duo: duo(), pending: pending.map((q) => q.id), stats: { ...stats }, avatar: remote.avatar && { visible: group.visible, x: +A.x.toFixed(2), z: +A.z.toFixed(2), anim: character && character.anim, tag: !!(tag && tag.visible), torch: +light.intensity.toFixed(1) } }; },
  };
  G.remote = remote;
  return remote;
}
