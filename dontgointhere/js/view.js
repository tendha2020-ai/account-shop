// view.js — seeing yourself: the third-person view, the camera of an emote, and your own body (CONTRACT7 §3).
//
//   initView()            makes G.view; loads nothing
//   G.view.third          the player asked for third person (settings.thirdPerson)
//   G.view.mode           'first' | 'third' | 'emote' | 'preview' (the chooser owns the camera)
//   G.view.toggle()       V, the VIEW button, D-pad down
//   G.view.emote(on)      emotes.js: the camera comes round to the front (it also follows G.emotes.self by itself)
//   G.view.update(dt)     right after the player and the emotes, before actors.js and level.js (they cull by the camera)
//   G.view.eye(pos, dir)  where the player's head really is and looks: sight, prompts and head-turns never use the camera
//   G.view.ear(pos, dir)  the same for the sound; in an emote the ears turn with the camera
//   G.view.body           your own Character (made when first asked for in a night), else null
//   G.view.auto           why the view is in first person by itself just now, or null
//   G.view.cameraSees(v)  is that point in the camera's picture while the camera is not in your head (player.canSee asks: nobody goes in plain view)
//   G.view.look()         { yaw, pitch } of the camera of an emote, or null: an emote that goes along (emotes.js `riding`) walks by it from then on, and
//                         the camera follows from behind; the player looks round with it as in third person (rideView)
//   G.view.mate           somebody { x, z } who belongs in the picture of your emote as well (glimpse.js: the other one of a dance-off), or null
//   G.view.whyEyes()      why an emote is seen through your own eyes just now ('threat', 'scare', 'led', …), or null; whyFirst(): the same for third person
//
// Third person is a camera and nothing else. player.js composes its first-person camera every step exactly as before;
// this file runs after it and moves the camera away from the eye. Aim, torch, prompts and collisions stay the eye's.

import { THREE, G, events, saveSettings, clamp, damp, angleDelta } from './core.js';
import { input, pressed } from './input.js';
import { makeCastCharacter } from './cast.js';
import { makeHeldItem } from './characters.js';
import { castKey, preloadAvatar } from './avatars.js';
import { animOf } from './net.js';
import { EMOTES } from './emotedata.js';

const BACK = 2.3, SIDE = 0.45, SIDE_AIM = 0.78, UP = 0.12;   // the boom, m (SIDE_AIM: while a prompt shows, so you do not stand in front of it)
const SKIN = 0.2, RING = 0.18;                                // how far the camera keeps off a wall; the fatness of the check
const NEAR_OUT = 0.8, NEAR_IN = 1.1;                          // boom shorter than this: first person, until it is this long again
const TOP = 2.3, LOW = 0.3;
const RIDE = 2.7, RIDE_SIDE = 0.50, RIDE_DOWN = 0.21, RIDE_OUT = 1.0, RIDE_MIN = 0.32;      // the camera of an emote that goes along: its boom, a little to one side, looking a little down (rad); it gets as near as RIDE_MIN, looking down from above; nearer than that: your own eyes, until RIDE_OUT
const SWING = 0.6, BACKIN = 0.25;
const FRONT = 3.0, FRONT_Y = 1.35, CHEST = 1.12;
const NEARER = { watch: 2.1, sharp: 2.1, quiet: 2.1, statue: 2.5, throne: 2.6, boxing: 2.6, sitcom: 2.6, consult: 2.6, bless: 2.4, bedside: 2.6, halo: 2.1, getwell: 2.5 };                      // small gestures want a camera that is closer
/* What of an emote has to be in plain sight, in the dancer's own frame [right, up, back, weight]; ± = on both sides. */
const SHOW = [[0, 1.62, 0, 2], [0, 1.1, 0, 2], [0, 0.3, 0, 2.5]], ARMS = [[0.5, 1.2, 0, 1]];
const WIDE = { surf: [[1.04, 0.55, -0.85, 1.5], [1.04, 0.55, 0, 1], [1.04, 1.8, -0.42, 1.5]], throne: [[0.4, 0.4, 0.25, 1], [0.45, 1.5, 0.3, 1]], drip: [[0.75, 1, -0.2, 1]], flip: [[0.7, 1.2, 0, 1]], boxing: [[0.7, 1, 0, 1]], shadow: [[0.6, 0.1, 0, 1]], roundup: [[0.6, 1.9, 0, 1]], reflex: [[0.8, 1.35, 0, 1]], visit: [[0.8, 1.35, 0, 1]], sitcom: [[0.7, 1.5, 0, 1]], bless: [[0.7, 0.1, 0.5, 1]], sugar: [[0.7, 1.4, 0, 1]], getwell: [[0.45, 1.1, -0.45, 1]] };
const HEADROOM = { surf: 2.55, statue: 2.4, throne: 2.25, roundup: 2.25, visit: 2.25, flip: 2.25, drip: 2.2 };             // m: how high up the picture has to reach (others 2.05)
const CLOSEST = 0.9, HIGH = 2.12, HIGH_IN = 0.45, HIGH_OUT = 1.5;                    // no 0.9 m on any side: from above, out of a corner, that near and that far
const WIDEST = 0.7, NARROWEST = 1.5;                                                 // the lens in a small room, and on a tall screen, where the picture is wide enough without
const EYES_STAY = { threat: 1.5, scare: 1, led: 0.5 };                               // s: seen through your own eyes for that much longer
const AHEAD = { surf: 0.42, statue: 0.42 };                              // m: this one is danced that far in front of where you stand
const BLINK = 0.45, STAY = 0.9;                               // s: a boom that is too short for a moment is put up with; once in first person it is for a while
const SIDES = [0, 0.32, -0.32];
const SOON = [0.12, 0.25, 0.4, 0.55, 0.75], CLOSER = 1.8, FASTEST = 4.5;      // s: how far ahead it looks where the boom will be; how fast it comes in for that, and at most, m/s
const BELOW = 1.87;                                           // m: as high as the end of the boom may be where it goes through a door
const WHISK = [[0.22, 0.5], [0.45, 1.1], [0.75, 1.9]];         // rad beside the boom, and how much longer it may be than the way there
const TRY = [0, 20, -20, 35, -35, 52, -52, 70, -70, 105, -105, 140, -140, 180].map((d) => (d * Math.PI) / 180);
const TRY2 = [40, -40, 60, -60, 80, -80, 100, -100, 120, -120, 138, -138, 152, -152, 164, -164].map((d) => (d * Math.PI) / 180);      // both of you: from the side, or past one of you
const WAIT_BODY = 6;                                          // s: a body file that does not come: the plain figure will do
const ROOMS = new Set(['lift_car', 'b_lift_car', 'side_room_9', 'room9_lobby']);

export function initView() {
  const P0 = new THREE.Vector3(), Q0 = new THREE.Quaternion(), P1 = new THREE.Vector3(), Q1 = new THREE.Quaternion();
  const from = new THREE.Vector3(), fromQ = new THREE.Quaternion();          // the picture a change of view started from (relative to the eye)
  const last = new THREE.Vector3(), lastQ = new THREE.Quaternion();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), d = new THREE.Vector3(), piv = new THREE.Vector3();
  const E = new THREE.Euler(0, 0, 0, 'YXZ'), M = new THREE.Matrix4(), UPV = new THREE.Vector3(0, 1, 0);
  const ray = { sight: false, out: { dist: 0, box: null, point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 0 } } };

  let mode = 'first', away = false;               // away: the camera is not in the player's head right now
  let boom = 0, side = SIDE, aimK = 0, aimD = 4, close = true;
  let blend = 1, blendT = BACKIN, polar = false;
  let wantEmote = false, body = null, item = null, bodyAt = 0, bodyKey = '';
  const em = { id: '', a0: 0, a: 0, to: 0, r: FRONT, want: FRONT, t: 0, drift: 1, orbit: 0, lift: 0, free: 0, look: 0, bad: 0, high: false, none: false, zoom: 1, aim: CHEST, yaw: 0, side: 0 };
  let mate = null, mated = false;
  let eyesWhy = null, eyesT = 0, zoomWas = 1, zoomNow = 1, lampOn = true, lampWas = false;
  const eyeP = new THREE.Vector3(), eyeQ = new THREE.Quaternion();          // the picture of your own eyes this step
  let floorLamp = null, cut = null, cutT = 0, auto = null;

  const cast = (o, dir, max) => { const w = G.world; const h = w && w.raycast ? w.raycast(o, dir, max, ray) : null; return h ? h.dist : max; };
  const soft = () => G.settings.headBob !== false;
  const mySlot = () => (G.net && G.net.duo && G.net.me && G.net.me.slot) || 0;
  const chosen = () => (G.who ? G.who.current() : G.settings.character || 'casey');

  /* ------------------------------------------------------------ your body */

  /** Your own body in the scene (hidden until a camera can see it). Its file loads now if it is not in memory. */
  function ensureBody() {
    const ch = chosen(), slot = mySlot(), key = castKey(ch, slot);
    if (!body) {
      try { body = makeCastCharacter(key); } catch (err) { console.warn('[view] no body', err); return null; }
      body.group.name = 'self'; body.mine = true;
      body.group.visible = false;
      if (G.scene) G.scene.add(body.group);
      try { item = makeHeldItem('flashlight'); body.attach(item, 'handR'); } catch { item = null; }
      bodyKey = '';
    }
    if (bodyKey !== key + slot) {
      bodyKey = key + slot; bodyAt = performance.now() / 1000;
      body._slot = undefined;
      try { preloadAvatar(ch, 3); body.wearSlot(slot, ch); if (!G.net || !G.net.duo) hideBand(); } catch (err) { console.warn('[view] body', err); }
    }
    return body;
  }
  function hideBand() { if (body && body._armband) body._armband.visible = false; }        // alone nobody needs telling apart
  /** Dressed in the file of the present choice, or waited long enough: then the plain figure is shown (never somebody else's body, however long it takes). */
  function bodyReady() {
    if (!body) return false;
    const j = body._dressJob, B = body.body;
    if (B && B.data && (!j || B.data.file === j.file)) return true;
    return !B && performance.now() / 1000 - bodyAt > WAIT_BODY;
  }
  function plainShadows() {
    // the torch starts inside your own chest: your body must not throw its shadow over the whole room
    for (const m of body.meshes || []) if (m.castShadow) m.castShadow = false;
    if (item && !item.userData.quiet) { item.userData.quiet = true; item.traverse((o) => { o.castShadow = false; }); }
  }
  function stepBody(dt, show) {
    if (!body) return;
    const p = G.player, g = body.group, vel = p.vel, emoting = mode === 'emote' || !!(G.emotes && G.emotes.self);
    if (!show && !emoting && bodyReady() && !g.visible) { g.rotation.z = 0; return; }
    g.visible = show;
    g.position.set(p.pos.x, p.pos.y || 0, p.pos.z);
    const E0 = G.emotes, way = E0 ? E0.heading : null, face = way == null ? p.yaw : way; g.rotation.set(0, face, way == null ? 0 : E0.roll);
    if (!emoting) {
      const want = animOf(p), v = p.speed || 0;
      if (want === 'walk' || want === 'run') {
        const ss = (body.strideSpeed && body.strideSpeed[want]) || (want === 'run' ? 3.5 : 1.3);
        if (vel && Math.hypot(vel.x, vel.z) > 0.25) body.setWay(angleDelta(face, Math.atan2(-vel.x, -vel.z)));      // backing away and side-stepping are steps of their own
        body.setAnim(want, { speed: clamp(v / ss, 0.35, 1.8), fade: 0.25 });
      } else if (body.anim !== 'idle') body.setAnim('idle', { fade: 0.3 });
    }
    if (item) item.visible = !!p.hasFlashlight && !emoting;
    if (body.body) { plainShadows(); const k = emoting ? 0.075 : 0.045; for (const m of body.body.mats) if (m.emissiveMap && m.emissive.r !== k) m.emissive.setScalar(k); }      // a breath of light of your own: in the dark you are dim, not a hole
    if (show && body.lookAt && !emoting && !body.glance) body.lookAt(null);
    body.update(Math.max(dt, 1e-3));
    if (show && !emoting && body.bones && body.bones.head) body.bones.head.rotation.x += clamp(-p.pitch * 0.6, -0.5, 0.5);
  }

  /* ------------------------------------------------------------- when not */

  /** Why the picture belongs in the player's own head right now (a string), or null. */
  function whyFirst() {
    const p = G.player, h = G.hud;
    if (!p) return 'none';
    if (G.state !== 'playing') return 'state';
    if (p.frozen) return 'frozen';
    if (p.seated) return 'seated';
    if (p.hidden) return 'hidden';
    if (p.fallen) return 'fallen';
    if (p.walking) return 'walking';
    if (G.actors && G.actors.chaser && G.actors.chaser()) return 'chase';
    if (p.focus > 0.05) return 'focus';
    if (p.hands && p.hands.scripted) return 'hands';
    if (p.carrying) return 'carrying';
    if (h && (h.noteOpen || h.terminalOpen || h.clippingOpen || h.phoneOpen)) return 'reading';
    if (G.scares && G.scares.runningId === 'behind_you') return 'behind';               // (she is where the camera would be)
    if (ROOMS.has(p.room)) return 'room';
    if (G.level && G.level.zoneContains && G.level.zoneContains('airlock', p.pos.x, p.pos.z)) return 'airlock';
    return null;
  }

  /** Why an emote is seen through your own eyes just now: something looks for you, wants to be looked at, or a script has your head. A narrowed view, a room, something carried are no reasons. */
  function eyesNow() {
    const p = G.player, h = G.hud;
    if (!p) return 'none';
    if (G.state !== 'playing') return 'state';
    if (p.frozen) return 'frozen';
    if (p.seated) return 'seated';
    if (p.hidden) return 'hidden';
    if (p.fallen) return 'fallen';
    if (p.walking) return 'walking';
    if (p.hands && p.hands.scripted) return 'hands';
    if (h && (h.noteOpen || h.terminalOpen || h.clippingOpen || h.phoneOpen)) return 'reading';
    if (G.actors && G.actors.threat && G.actors.threat()) return 'threat';
    if (G.scares && (G.scares.mustSee || G.scares.runningId === 'behind_you')) return 'scare';
    if (p.led) return 'led';
    return null;
  }
  function stepEyes(dt) {
    const w = eyesNow();
    if (w) { eyesWhy = w; eyesT = EYES_STAY[w] || 0; } else if (eyesT > 0) eyesT -= dt; else eyesWhy = null;
    return eyesWhy;
  }
  const whyEyes = () => eyesNow() || (eyesT > 0 ? eyesWhy : null);
  /** The hunt begins (actors.js, after the camera has been placed): the same picture already comes out of your own eyes. */
  function toEyes(why) {
    if (mode !== 'emote' || !G.camera) return;
    eyesWhy = why; eyesT = EYES_STAY[why] || 0;
    change('first', 0, true);
    G.camera.position.copy(eyeP); G.camera.quaternion.copy(eyeQ); lens(1);
    leave();
  }

  const s1 = new THREE.Vector3(), s2 = new THREE.Vector3(), s3 = new THREE.Vector3(), sq = new THREE.Quaternion(), sray = { sight: true, out: { dist: 0, box: null, point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 0 } } };
  /** Is this point (somebody's middle, as a rule) in the camera's picture? With half a body to spare all round. Only while the camera is not in your head. */
  function cameraSees(v, max = 60) {
    const cam = G.camera;
    if (!away || !cam || !v) return false;
    s1.set(v.x, v.y || 0, v.z).sub(cam.position);
    const L = s1.length(); if (L > max) return false;
    if (L < 0.4) return true;
    s2.copy(s1).applyQuaternion(sq.copy(cam.quaternion).conjugate());
    const z = -s2.z, t = Math.tan((cam.fov * Math.PI) / 360) / (cam.zoom || 1);
    if (z < 0.05 || Math.abs(s2.x) > z * t * cam.aspect + 0.45 || Math.abs(s2.y) > z * t + 1.1) return false;
    const w = G.world; if (!w || !w.raycast) return true;
    s3.set(-s1.z, 0, s1.x).normalize();                                                  // (sideways)
    for (const side of SIDES) {
      s2.copy(s1).addScaledVector(s3, side); const l = s2.length();
      if (!w.raycast(cam.position, s2.divideScalar(l), Math.max(0.05, l - 0.3), sray)) return true;
    }
    return false;
  }

  /* What the walls' boxes do not know: drawn curtains, patients sitting up in bed, the bath's hoist and its chair. A camera behind either sees nothing of you. */
  const RC = new THREE.Raycaster(), near = [], heads = [], hits = [], v1 = new THREE.Vector3(), v2 = new THREE.Vector3();
  const HOIST = [[0.9, 1.25, 0.18], [0.9, 0.95, 0.18], [0.45, 1.05, 0.3]];              // (as buildHoistBath of props2.js stands: mast, chair back)
  let cloths = [], hoists = [], clothAt = -1e9, nearAt = -1e9;
  function softNear(now = false) {
    seeFolk(!!(G.emotes && G.emotes.self));
    const t = G.time || 0, p = G.player.pos;
    if (now || t - clothAt > 4 || t < clothAt) { clothAt = t; cloths = []; hoists = []; if (G.level && G.level.props) for (const g of G.level.props.values()) { const m = g && g.userData && g.userData.api && g.userData.api.cloth; if (m && m.isMesh) cloths.push(m); if (g && g.userData && g.userData.type === 'hoist_bath') hoists.push(g); } }
    if (!now && t - nearAt < 0.2 && t >= nearAt) return;
    nearAt = t; near.length = heads.length = 0;
    for (const m of cloths) { const s = m.geometry.boundingSphere; if (!s) continue; v1.copy(s.center).applyMatrix4(m.matrixWorld); if (Math.hypot(v1.x - p.x, v1.z - p.z) < s.radius + 3.6) near.push(m); }
    for (const g of hoists) if (Math.hypot(g.position.x - p.x, g.position.z - p.z) < 5) for (const [x, y, r] of HOIST) heads.push([new THREE.Vector3(x, y, 0).applyMatrix4(g.matrixWorld), r]);
    let all = []; try { all = G.actors.all(); } catch { /* nobody */ }
    for (const q of all) {
      const ch = q && q.visible !== false && q.pos && (q.bedPose || (q.character && q.character.anim === 'sit')) ? q.character : null;
      if (!ch || !ch.bones || Math.hypot(q.pos.x - p.x, q.pos.z - p.z) > 5) continue;
      for (const [n, r] of [['head', 0.24], ['chest', 0.36], ['hips', 0.34]]) heads.push([ch.bones[n].getWorldPosition(new THREE.Vector3()), r]);
    }
  }
  /* Friends (co-op) stand where a camera wants to be: upright posts, wider while they dance with something. */
  let folk = [], minding = true, through = false, drapes = true;
  const pool = [];                                                                        // (their places are used again: nothing new per frame)
  const mind = (x, z, r) => { const n = folk.length, f = pool[n] || (pool[n] = { x: 0, z: 0, r: 0 }); f.x = x; f.z = z; f.r = r; folk.push(f); };
  function seeFolk(everybody = false) {
    folk.length = 0;
    const p = G.player.pos;
    // an emote's camera minds whoever stands about on the ward as well: never in somebody, never behind somebody
    if (everybody && G.actors && G.actors.all) for (const q of G.actors.all()) if (q && q.visible !== false && q.pos && !q.bedPose && !(q.character && q.character.anim === 'sit') && Math.hypot(q.pos.x - p.x, q.pos.z - p.z) < 6) mind(q.pos.x, q.pos.z, 0.34);
    if (!G.net || !G.net.duo) return;
    for (const q of G.players || []) if (q && !q.local && q.pos && !q.hidden && !(q.age > 6) && Math.hypot(q.pos.x - p.x, q.pos.z - p.z) < 6) { const e = q.em ? EMOTES[q.em - 1] : null; mind(q.pos.x, q.pos.z, e && !(mate && Math.hypot(q.pos.x - mate.x, q.pos.z - mate.z) < 0.05) ? Math.max(0.36, e.space * 0.6) : 0.36); }
  }
  /** Free way along a ray, m: walls, doors and furniture; cloth, people in bed and friends as well. */
  function cast2(o, dir, max) {
    let f = cast(o, dir, max);
    if (minding) for (const q of folk) {
      const x = o.x - q.x, z = o.z - q.z, A = dir.x * dir.x + dir.z * dir.z, B = x * dir.x + z * dir.z, C = x * x + z * z - q.r * q.r;
      if (C <= 0 || B >= 0 || A < 1e-6) continue;                                       // (in him already, or past him)
      const D = B * B - A * C; if (D <= 0) continue;
      const t = (-B - Math.sqrt(D)) / A; if (t < f && o.y + dir.y * t < 1.95) f = t;
    }
    for (const [c, r] of heads) {
      v1.copy(c).sub(o); const t = v1.dot(dir), q = v1.lengthSq();
      if (t <= 0 || q < r * r) continue;
      const h = r * r - (q - t * t); if (h > 0) f = Math.min(f, t - Math.sqrt(h));
    }
    if (near.length && drapes) {                                                         // (dear: not for where it might be in a moment)
      RC.ray.origin.copy(o); RC.ray.direction.copy(dir); RC.near = 0; RC.far = f; hits.length = 0;
      for (const m of near) m.raycast(RC, hits);
      for (const h of hits) if (h.distance < f) f = h.distance;
    }
    return f;
  }

  /* ----------------------------------------------------------- the boom */

  let lane = 1, laneT = 0, shortT = 0, stayT = 0;
  const bk = new THREE.Vector3();
  /** How far sideways there is room, on that side. */
  function shoulder(sign, want) { if (!sign) return 0; b.copy(a).multiplyScalar(sign); return clamp(cast2(piv, b, want + SKIN + 0.05) - SKIN - 0.05, 0, want); }
  let back = BACK;                                                                         // (how long the boom would like to be)
  function camAt(s, len, out) { out.copy(piv).addScaledVector(a, s).addScaledVector(bk, len); out.y = clamp(out.y + UP * clamp(len / BACK, 0, 1), LOW, TOP); return out; }
  /** Is your head in plain sight from there? */
  function sees(s, len) {
    camAt(s, len, v2);
    for (let i = -1; i <= 1; i += 2) { c.copy(piv).addScaledVector(a, i * 0.12); P0.copy(v2).addScaledVector(a, i * 0.14).sub(c); const L = P0.length(); if (L < 0.05) return true; P0.divideScalar(L); if (cast2(c, P0, L + 0.06) < L + 0.05) return false; }
    return true;
  }
  /** The longest boom over that shoulder: a fat ray back (the middle and four round it), and from its end you must still be seen. */
  function boomAt(s) {
    c.copy(piv).addScaledVector(a, s);
    let free = cast2(c, bk, back + SKIN);
    for (let i = 0; i < 4; i++) {
      const u = i === 0 ? RING : i === 1 ? -RING : 0, v = i === 2 ? RING : i === 3 ? -RING : 0;
      P0.copy(bk).multiplyScalar(back).addScaledVector(a, u).addScaledVector(d, v);
      const L = P0.length(); P0.divideScalar(L);
      free = Math.min(free, cast2(c, P0, L + SKIN));
    }
    const len = Math.max(0, free - SKIN);
    if (len < NEAR_OUT || sees(s, len)) return len;
    let lo = 0, hi = len;
    for (let i = 0; i < 5; i++) { const m = (lo + hi) / 2; if (sees(s, m)) lo = m; else hi = m; }
    return lo;
  }

  /** A friend (his place) that is not drawn just now: he stands in your camera, or right in front of it. */
  function hides(x, z) {
    if (!through || mode !== 'third' || !G.camera) return false;
    const c = G.camera.position, p = G.player.pos, dx = p.x - c.x, dz = p.z - c.z, L = dx * dx + dz * dz || 1, t = clamp(((x - c.x) * dx + (z - c.z) * dz) / L, 0, 0.75);
    return Math.hypot(x - c.x - dx * t, z - c.z - dz * t) < 0.62;
  }
  /** The third-person picture into (P1, Q1); false when there is no room behind you. A friend at your heels is no wall: rather than lose the view, you look through him. */
  function third(dt) {
    minding = true; back = BACK; seeFolk();
    if (folk.length) {
      const p = G.player, sy = Math.sin(p.yaw), cy = Math.cos(p.yaw), far = through ? 2.3 : 1.7;      // (once through, it stays so until he is well away)
      through = folk.some((q) => { const x = q.x - p.pos.x, z = q.z - p.pos.z, back = x * sy + z * cy, off = Math.abs(x * cy - z * sy); return back > 0 && back < far && off < q.r + 0.75; });
      minding = !through;
    } else through = false;
    const ok = boomView(dt);
    minding = true;
    return ok;
  }
  function boomView(dt) {
    const p = G.player, eye = p.eye, yaw = p.yaw, pitch = clamp(p.pitch, -0.7, 0.6);
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    // smooth: the stride of the first-person view is not wanted here
    piv.set(p.pos.x, damp(piv.y || eye.y, clamp(eye.y, 1.0, 1.75), 10, dt || 0.016), p.pos.z);
    a.set(cy, 0, -sy);                                                      // right
    bk.set(sy * cp, -sp, cy * cp);                                          // straight back along the look
    d.crossVectors(bk, a).normalize();
    softNear();
    // over one shoulder: the usual one; the other, or straight behind you, where from the first there is no room or no sight of you
    const pref = G.settings.leftHanded ? -1 : 1;
    const want = p.prompting ? SIDE_AIM : SIDE;
    let r = shoulder(lane, want), len = r < 0.18 && lane ? 0 : boomAt(lane * r);
    laneT += dt || 0;
    if (close || len < 1.7 || (lane !== pref && laneT > 0.5)) {
      let best = lane, bl = len, br = r;
      for (const l of [pref, -pref, 0]) {
        if (l === lane) continue;
        const r2 = shoulder(l, want), l2 = r2 < 0.18 && l ? 0 : boomAt(l * r2);
        if (l === pref ? l2 >= 1.95 || (l2 >= bl - 0.05 && r2 >= want - 0.02) : l2 > bl + 0.5) { best = l; bl = l2; br = r2; if (l2 >= 1.7) break; }
      }
      if (best !== lane) {
        lane = best; r = br; len = bl; side = lane * r; laneT = 0;
        if (!close && mode === 'third' && len >= NEAR_OUT) { boom = len; if (soft()) { from.copy(last); fromQ.copy(lastQ); blend = 0; blendT = 0.35; } }
      }
    }
    if (close) side = lane * r;
    else { const to = lane * r; side = Math.abs(side) > r && side * lane >= 0 ? to : damp(side, to, 5, dt); if (Math.abs(side - to) > 0.01) len = boomAt(side); }
    stayT = Math.max(0, stayT - (dt || 0));
    if (close) { if (len < NEAR_IN || stayT > 0) return false; close = false; boom = len; shortT = 0; }          // (the change of view covers the way out)
    else if (len < NEAR_OUT) { shortT += dt || 0; if (len < 0.4 || shortT > BLINK) { close = true; stayT = STAY; return false; } } else shortT = Math.max(0, shortT - (dt || 0));
    boom = len < boom ? len : Math.min(len, boom + 3 * dt);
    camAt(side, boom, P1);
    // the look: the eye's own, turned a little inwards while something can be used, so that the dot lies on the thing
    aimK = damp(aimK, p.prompting ? 1 : 0, 8, dt);
    E.set(p.pitch, yaw, 0); Q1.setFromEuler(E);
    if (aimK > 0.01) {
      if (p.prompting) aimD = damp(aimD, clamp(cast(eye, p.dir, 3.5), 0.35, 3.5), 10, dt);
      P0.copy(eye).addScaledVector(p.dir, aimD);
      M.lookAt(P1, P0, UPV); Q0.setFromRotationMatrix(M);
      Q1.slerp(Q0, aimK);
    }
    return true;
  }

  /* ------------------------------------------------------- the emote's camera */

  function reach(ang, want, h) {
    const p = G.player, y = p.yaw + ang;
    P0.set(p.pos.x, FRONT_Y, p.pos.z);
    a.set(-Math.sin(y) * want, h - FRONT_Y, -Math.cos(y) * want);
    const L = a.length(); a.divideScalar(L);
    let f = cast2(P0, a, L + SKIN);
    d.set(Math.cos(y), 0, -Math.sin(y));
    for (let s = -1; s <= 1; s += 2) { b.copy(a).multiplyScalar(L).addScaledVector(d, RING * s); const l = b.length(); b.divideScalar(l); f = Math.min(f, cast2(P0, b, l + SKIN)); }
    return Math.max(0.5, (f - SKIN) * (want / L));
  }
  const eyeAt = new THREE.Vector3();
  /** The small version of an emote is as much narrower. */
  const small = () => { const s = G.emotes ? G.emotes.small : 1; return s > 0 && s < 1 ? s : 1; };
  /** From a camera r off at that angle to somebody who dances f in front of his place. */
  const off = (r, ang, f) => Math.hypot(r * Math.cos(ang) - f, r * Math.sin(ang));
  /** How bad the picture from there would be, 0 = all of it in plain sight, from the front, at the wanted distance. */
  function cost(ang, r, up = FRONT_Y) {
    const p = G.player, y = p.yaw + ang, id = G.emotes && G.emotes.self ? G.emotes.self.id : '', cy = Math.cos(p.yaw), sy = Math.sin(p.yaw), sm = small();
    eyeAt.set(p.pos.x - Math.sin(y) * r, up, p.pos.z - Math.cos(y) * r);
    let all = 0, lost = 0;
    const seen = (x, h, z, w) => {
      a.set(p.pos.x + x * cy + z * sy, h, p.pos.z - x * sy + z * cy).sub(eyeAt); const L = a.length(); a.divideScalar(L);
      all += w; if (cast2(eyeAt, a, L) < L - 0.12) lost += w;
    };
    for (const [x, h, z, w] of SHOW) seen(x, h, z - (AHEAD[id] || 0) * sm, w);
    for (const [x, h, z, w] of WIDE[id] || ARMS) { seen(x * sm, h, z * sm, w); seen(-x * sm, h, z * sm, w); }
    // a wall or a friend's back close to the lens covers the picture even if it hides nothing of you
    let near = 0; const half = Math.atan(Math.tan((G.camera.fov * Math.PI) / 360) * G.camera.aspect);
    for (let i = -3; i <= 3; i++) { const t = y + Math.PI + (i / 3) * half * 0.9; a.set(-Math.sin(t), 0, -Math.cos(t)); if (cast2(eyeAt, a, 1.1) < 1.1) near += 1 / 7; }
    for (const q of folk) if (Math.hypot(q.x - eyeAt.x, q.z - eyeAt.z) < q.r + 0.12) near += 1;
    return (mate ? both(half) : 0) + 4 * lost / all + 1.2 * near + 1.6 * Math.max(0, 1 - r / em.want) + 1.5 * Math.max(0, 0.95 - off(r, ang, (AHEAD[id] || 0) * sm)) + (mate ? 0.2 : 0.4) * Math.abs(angleDelta(0, ang)) + (id === 'surf' && angleDelta(0, ang) < -0.3 ? 0.9 : 0);      // (the sail is on that side)
  }
  /** Seen from `from`: where the other one stands, counted from you, and how wide the two of you are. → [angle, half your width, half theirs] */
  const two = [0, 0, 0];
  function pairFrom(o) {
    const p = G.player.pos, x = p.x - o.x, z = p.z - o.z, X = mate.x - o.x, Z = mate.z - o.z;
    two[0] = angleDelta(Math.atan2(-x, -z), Math.atan2(-X, -Z)); two[1] = Math.atan(0.6 / Math.max(0.6, Math.hypot(x, z))); two[2] = Math.atan(0.5 / Math.max(0.6, Math.hypot(X, Z)));
    return two;
  }
  /** cost(), the part of the other one: out of the picture, or behind you or something else. */
  function both(half) {
    const [by, me, him] = pairFrom(eyeAt), p = G.player.pos, wide = Math.abs(by) + me + him;
    let hid = 0;
    for (const h of [1.6, 1.05, 0.35]) {
      a.set(mate.x, h, mate.z).sub(eyeAt); const L = a.length(); a.divideScalar(L);
      const n = folk.findIndex((q) => Math.hypot(q.x - mate.x, q.z - mate.z) < 0.05), q = n < 0 ? null : folk[n]; if (q) q.x += 1e3;      // (not his own back)
      if (cast2(eyeAt, a, L) < L - 0.12) hid += 0.5; if (q) q.x -= 1e3;
    }
    // you in front of him: your shoulders and his do not overlap by much
    if (Math.hypot(mate.x - eyeAt.x, mate.z - eyeAt.z) > Math.hypot(p.x - eyeAt.x, p.z - eyeAt.z)) hid += 1.5 * clamp(1.15 - Math.abs(by) / (0.62 * (me + him)), 0, 1);
    return hid + 2.5 * clamp(wide / (2 * half) - 1, 0, 1) + 0.5 * clamp(wide / 1.2 - 1, 0, 1);
  }
  /** The best place for the camera: straight ahead if that is any good, else round to a side, else nearer. */
  function bestView() {
    let best = 0, room = 0.5, least = 1e9;
    for (const t of mate ? TRY2 : TRY) {
      const f = Math.min(em.want, reach(t, em.want, FRONT_Y));
      if (f < CLOSEST) continue;
      for (const k of [1, 0.8, 0.65]) { const r = f * k; if (k < 1 && r < 1.3) break; const v = cost(t, r); if (v < least - 0.01) { least = v; best = t; room = r; } if (v < (mate ? 0.2 : 0.4) * Math.abs(t) + 0.1) break; }
      if (least < 0.12) break;
    }
    if (least < 2.6) return { a: best, r: room, v: least, high: false, none: false };
    // too small, or something in the way on every side: out of a corner, from above
    let hv = 1e9, ha = 0, hr = 0;
    for (const t of TRY) { const r = overhead(t); if (r < HIGH_IN) continue; const v = cost(t, r, HIGH); if (v < hv - 0.01) { hv = v; ha = t; hr = r; } }
    if (hv < 3.4 && hv < least + 0.4) return { a: ha, r: hr, v: hv, high: true, none: false };
    if (least < 3.4) return { a: best, r: room, v: least, high: false, none: false };
    if (mate) { const q = mate; mate = null; try { return bestView(); } finally { mate = q; } }      // (no place for the two of you: then you alone)
    return { a: 0, r: CLOSEST, v: 9, high: false, none: true };                          // nothing to be seen from anywhere: your own eyes
  }
  /** Free way outwards at the height of the high shot, m, with the dancer still in sight from there. */
  function overhead(ang) {
    const p = G.player, y = p.yaw + ang;
    P0.set(p.pos.x, HIGH, p.pos.z); a.set(-Math.sin(y), 0, -Math.cos(y));
    let r = Math.min(HIGH_OUT, cast2(P0, a, HIGH_OUT + SKIN) - SKIN);
    d.set(Math.cos(y), 0, -Math.sin(y));
    for (let s = -1; s <= 1; s += 2) { b.copy(a).multiplyScalar(HIGH_OUT).addScaledVector(d, RING * s); const l = b.length(); r = Math.min(r, cast2(P0, b.divideScalar(l), HIGH_OUT + SKIN) - SKIN); }
    return r;
  }
  /**
   * The lens, and the height it looks at, for a camera at height y that is r metres off: the feet stand above the strip of
   * buttons, the head and what is done over it fit in, a small room gets a wider lens. If it cannot be all, it is the head.
   */
  function frame(r, y, ang) {
    const cam = G.camera, t0 = Math.tan((cam.fov * Math.PI) / 360), asp = cam.aspect, sm = small(), W = WIDE[em.id];
    r = Math.max(0.35, off(r, ang, (AHEAD[em.id] || 0) * sm));
    const lo = 1 - 2 * Math.max(0.05, stripTop() + 0.025), up = 0.94, foot = Math.atan2(y, r), head = Math.atan2(y - (HEADROOM[em.id] || 2.05), r);
    let wide = 0.55; if (W) for (const q of W) wide = Math.max(wide, q[0]);
    let a0 = 0.2, a1 = 3; for (let i = 0; i < 12; i++) { const t = (a0 + a1) / 2; if (Math.atan(t * lo) + Math.atan(t * up) < foot - head) a0 = t; else a1 = t; }
    let half = (wide * sm + 0.18) / (r * asp); if (mated) { const [by, me, him] = pairFrom(P1); half = Math.max(half, Math.tan(Math.min(1.2, (Math.abs(by) + me + him) / 2)) / asp); }
    em.zoom = clamp(t0 / Math.max(a1, half), WIDEST, asp < 1 ? NARROWEST : 1);
    const t = t0 / em.zoom, down = Math.min(head + Math.atan(t * up), Math.max(foot - Math.atan(t * lo), Math.atan2(y - CHEST, r)));
    em.aim = y - r * Math.tan(clamp(down, -1.2, 1.4));
  }
  /** The strip of emotes along the lower edge (touch): its upper edge, as a share of the screen from below. */
  const stripTop = () => (G.wheel && G.wheel.stripTop ? clamp(G.wheel.stripTop() / (window.innerHeight || 1), 0, 0.45) : 0);
  function startEmoteView() {
    const p = G.player, id = G.emotes && G.emotes.self ? G.emotes.self.id : '';
    em.want = NEARER[id] || FRONT; em.id = id;
    softNear(true);
    const { a: best, r: room, high, none } = bestView();
    em.high = high; em.none = none; em.zoom = 1; em.aim = CHEST; lampOn = true; lampWas = p.flashlight;
    lamp = lampSpot(p.pos.x, p.pos.z, p.yaw, best);
    em.a = em.to = best; em.r = room; em.t = 0; em.orbit = 0; em.lift = 0; em.drift = 1; em.free = room; em.look = 0; em.bad = 0; em.yaw = p.yaw; em.side = 0;
    // come round from where the picture is now
    const dx = last.x, dz = last.z, r = Math.hypot(dx, dz);
    polar = r > 0.6;
    em.a0 = polar ? angleDelta(p.yaw, Math.atan2(-dx, -dz)) : best;
    em.r0 = r;
    input.lookTo = orbit;
  }
  /** Another emote straight after, or somebody walked in between: twice a second, is there a better place? */
  function mindTheView(dt) {
    const id = G.emotes && G.emotes.self ? G.emotes.self.id : em.id;
    if (id !== em.id) { em.id = id; em.want = NEARER[id] || FRONT; if (!em.high) em.r = em.want; em.look = 0; em.bad = 1; }
    if (!em.drift || blend < 1) return;                                                   // (you have it in hand yourself)
    em.look -= dt; if (em.look > 0) return;
    em.look = 0.5;
    if (Math.abs(angleDelta(em.a, em.to)) > 0.05) return;                                 // on its way
    const ang = em.a + em.orbit, now = em.high ? cost(ang, Math.min(em.r, overhead(ang)), HIGH) + 1 : cost(ang, Math.min(em.r, reach(ang, em.want, FRONT_Y)));      // (from above only for as long as there is nothing better)
    if (now < 0.45) { em.bad = 0; return; }
    if (++em.bad < 2) return;                                                             // (somebody only walking past)
    em.bad = 0;
    const v = bestView();
    if (v.none) { em.none = true; return; }
    if (v.v < now - 0.2) { if (v.high !== em.high) { change('emote', 0.45, false, true); em.high = v.high; em.a = em.to = v.a; em.free = v.r; } else { em.a = ang; em.to = v.a; } em.orbit = 0; em.r = v.r; }
  }
  /** What the emote's camera looks at → P0. */
  function aimAt(y) { const p = G.player, f = (AHEAD[em.id] || 0) * small(); P0.set(p.pos.x - Math.sin(p.yaw) * f, y, p.pos.z - Math.cos(p.yaw) * f); if (em.side) { const x = P0.x - P1.x, z = P0.z - P1.z, cs = Math.cos(em.side), sn = Math.sin(em.side); P0.x = P1.x + x * cs + z * sn; P0.z = P1.z + z * cs - x * sn; } }
  function orbit(dx, dy) {
    if (!dx && !dy) return;
    const s = 0.0024 * (G.settings.sensitivity || 1);
    em.orbit -= dx * s; em.lift = clamp(em.lift + dy * s * (G.settings.invertY ? -1 : 1), -0.75, 0.6);
    if (Math.abs(dx) + Math.abs(dy) > 1.5) em.drift = 0;
  }
  function emoteView(dt) {
    const p = G.player;
    em.t += dt;
    // a dance-off: you turn to the other one, the camera stays where it is, and then goes where both of you are seen
    if (mate) { const by = angleDelta(em.yaw, p.yaw); em.a -= by; em.to -= by; em.a0 -= by; if (Math.abs(by) > 1e-5) em.look = 0.1; }
    if (mated !== !!mate) { mated = !!mate; em.look = 0.1; em.bad = 1; }
    em.yaw = p.yaw;
    if (em.drift && soft() && !mate) em.orbit += (6 * Math.PI / 180 / 8) * dt;
    if (em.a !== em.to) { const by = angleDelta(em.a, em.to), s = 2.2 * dt; em.a = Math.abs(by) <= 0.002 ? em.to : em.a + clamp(by * Math.min(1, 4 * dt), -s, s); }
    let ang = em.a + em.orbit;
    if (polar && blend < 1) { const e = blend * blend * (3 - 2 * blend); ang = em.a0 + angleDelta(em.a0, ang) * e; }
    softNear();
    const h = clamp((em.high ? HIGH : FRONT_Y) + em.lift * 1.6, 0.45, TOP);
    mindTheView(dt);
    const most = em.drift ? em.r : em.want;                                              // (nearer than wanted where that shows more; in your own hand it is the full distance)
    const far = em.high ? overhead : (q) => reach(q, em.want, h);
    minding = false; const wall = Math.min(most, far(ang)); minding = true;
    const f = folk.length ? Math.min(wall, far(ang)) : wall;
    em.free = f < em.free ? Math.min(wall, damp(em.free, f, 9, dt)) : Math.min(f, em.free + 3 * dt);
    const y = p.yaw + ang;
    P1.set(p.pos.x - Math.sin(y) * em.free, em.high ? h : FRONT_Y + (h - FRONT_Y) * (em.free / em.want), p.pos.z - Math.cos(y) * em.free);
    const z0 = em.zoom, a0 = em.aim; frame(em.free, P1.y, ang);
    if (em.t > 0.1) { em.zoom = damp(z0, em.zoom, 6, dt); em.aim = damp(a0, em.aim, 6, dt); }
    if (mate && em.drift && !em.high) { const [by, me, him] = pairFrom(P1); em.side = damp(em.side, (by + Math.sign(by) * (him - me)) / 2, 5, dt); } else if (em.side) { em.side = damp(em.side, 0, 5, dt); if (Math.abs(em.side) < 1e-4) em.side = 0; }
    aimAt(em.aim); M.lookAt(P1, P0, UPV); Q1.setFromRotationMatrix(M);
  }

  /* ------------------------------------------- the camera of an emote that goes along */

  let RL = RIDE, RY = 0;                                                       // the boom of this ride, and how much higher it is looked at (emotedata.js far, over)
  const pv0 = new THREE.Vector3(), rv = { on: false, x: 0, z: 0, len: RIDE, want: RIDE, side: 0, up: 0, shortT: 0, closed: false, lamp: 0 };
  const riding = () => !!(G.emotes && G.emotes.riding);
  function startRide(fresh) {
    const p = G.player;
    rv.on = true; rv.x = p.pos.x; rv.z = p.pos.z; rv.side = 0; rv.up = 0; rv.shortT = 0; rv.want = RL; rv.len = RL; rv.first = true; rv.lamp = fresh ? 1 : 0;
    lampOn = fresh ? true : lampOn; lampWas = p.flashlight; polar = false;
    if (input.lookTo === orbit) input.lookTo = null;
  }
  /** Free way straight back from the pivot at that angle beside the boom, m. */
  function whisker(ang) { const c0 = Math.cos(ang), s0 = Math.sin(ang); P0.set(bk.x * c0 + bk.z * s0, bk.y, bk.z * c0 - bk.x * s0); return cast2(piv, P0, RL + SKIN) - SKIN; }
  /** How high it is over the boom, and just ahead of you: a high camera comes down for a lintel in good time, and stays down until it is through. */
  function headroom(p) {
    const sy = Math.sin(p.yaw), cy = Math.cos(p.yaw), v = p.vel || pv0.set(0, 0, 0); let h = 3; b.set(0, 1, 0);
    for (const t of [0, 0.3, 0.6, 0.9]) { P0.set(rv.x + sy * rv.len * t, 1.3, rv.z + cy * rv.len * t); h = Math.min(h, 1.3 + cast(P0, b, 1.7)); }
    for (const t of [0.2, 0.45]) { P0.set(rv.x + v.x * t, 1.3, rv.z + v.z * t); h = Math.min(h, 1.3 + cast(P0, b, 1.7)); }
    return h;
  }
  /** The boom's three directions for a look (yaw, pitch): bk back along it, a to the right, d across both. */
  function boomTo(yaw, pitch) { const cp = Math.cos(pitch), cy = Math.cos(yaw), sy = Math.sin(yaw); a.set(cy, 0, -sy); bk.set(sy * cp, -Math.sin(pitch), cy * cp); d.crossVectors(bk, a).normalize(); }
  /** Which share of the way from the head to the camera is really free (a thin line): farther out it never is, not for one frame. */
  function tight() {
    P0.copy(a).multiplyScalar(rv.side).addScaledVector(bk, rv.len); const L = P0.length(); if (L < 0.05) return 1; P0.divideScalar(L);
    let f = cast(piv, P0, L + 0.12); c.copy(P0);
    for (let i = 0; i < 4; i++) { P0.copy(c).multiplyScalar(L).addScaledVector(i < 2 ? a : d, i & 1 ? -0.07 : 0.07); const l = P0.length(); f = Math.min(f, cast(piv, P0.divideScalar(l), L + 0.12)); }
    return clamp((f - 0.12) / L, 0, 1);
  }
  /**
   * From behind, over the head of the one who goes: the player looks (yaw, pitch), the camera is at the end of a boom behind that look. What is about to
   * come between is met before it does (SOON): under a lintel, past a door post, else nearer; only a wall that is there already (tight) counts at once.
   * It gets longer again slowly. Where it is short the camera rises and looks down.
   */
  function rideView(dt) {
    const p = G.player, yaw = p.yaw, look = clamp(p.pitch - RIDE_DOWN, -0.95, 0.42);
    if (!rv.on) rv.first = true;
    if (rv.first || Math.hypot(p.pos.x - rv.x, p.pos.z - rv.z) > 1.5) { rv.x = p.pos.x; rv.z = p.pos.z; }
    rv.x = damp(rv.x, p.pos.x, 14, dt); rv.z = damp(rv.z, p.pos.z, 14, dt);
    const go = (EMOTES.find((e) => G.emotes.self && e.id === G.emotes.self.id) || EMOTES[0]).go || {}; RL = rv.first ? RIDE + (go.far || 0) : damp(RL, RIDE + (go.far || 0), 4, dt); const ov = go.over ? Math.min(go.over, headroom(p) - 2.2) : 0, to = Math.max(0, ov); RY = rv.first ? to : damp(RY, to, to < RY ? 9 : 2, dt);
    piv.set(rv.x, 1.45 + RY, rv.z); softNear(); back = RL;
    const pref = G.settings.leftHanded ? -1 : 1, low = Math.max(look, -Math.asin(clamp((BELOW - piv.y) / RL, 0, 1)));
    if (rv.first) { rv.dip = rv.v = rv.sv = rv.turn = 0; rv.yaw = yaw; }
    const by = dt > 0 ? clamp(angleDelta(rv.yaw, yaw) / dt, -4, 4) : 0; rv.yaw = yaw; if (dt > 0.002) rv.turn = damp(rv.turn, by, 20, dt);
    let pitch = look + (low - look) * rv.dip; boomTo(yaw, pitch);
    // walls and doors now, and where the boom will be in a moment (he walks on, the look turns on): it comes in, down or to the middle in good time for them, not with a jump
    minding = false;
    const vx = p.vel ? p.vel.x : 0, vz = p.vel ? p.vel.z : 0, sp = Math.hypot(vx, vz), s1 = rv.first ? pref * RIDE_SIDE : rv.side; let r = shoulder(pref, RIDE_SIDE);
    pv0.copy(piv); let on = 0; if (sp > 0.3) { v1.set(vx / sp, 0, vz / sp); on = Math.max(0, cast(piv, v1, sp * SOON[4] + 0.3) - 0.3); }
    const ahead = (t, pt) => { const k = sp > 0.3 ? Math.min(on, sp * t) / sp : 0; piv.set(pv0.x + vx * k, pv0.y, pv0.z + vz * k); boomTo(yaw + clamp(rv.turn * t, -0.9, 0.9), pt); };
    if (rv.first) rv.side = pref * r;
    const at = rv.first ? rv.side : s1, now2 = boomAt(at); let len = now2, dip = 0;
    if (now2 < RL - 0.25 && low > look + 0.01) { boomTo(yaw, low); if (boomAt(at) > now2 + 0.15) dip = 1; boomTo(yaw, pitch); }
    drapes = false;
    for (const t of SOON) {
      ahead(t, pitch); const m0 = Math.abs(at), rt = shoulder(pref, RIDE_SIDE), m1 = Math.max(0, m0 - 1.6 * t); r = Math.min(r, rt + t * 0.9);
      let st = pref * Math.max(m1, Math.min(m0, rt)), f = boomAt(st);
      if (f < RL - 0.25 && Math.abs(st) > m1 + 0.03) { const q = boomAt(pref * m1); if (q > f + 0.2) { f = q; st = pref * m1; r = Math.min(r, m1 + t * 0.5); } }      // (a door post: past it, nearer to the middle)
      if (low > look + 0.01 && (rv.dip > 0.02 || f < RL - 0.25)) { if (rv.dip > 0.02) ahead(t, look); const hi = rv.dip > 0.02 ? boomAt(st) : f; if (hi < RL - 0.25) { ahead(t, low); const lo = boomAt(st); if (lo > hi + 0.15) { dip = 1; f = Math.max(f, lo); } } }      // (a lintel: under it)
      len = Math.min(len, f + t * CLOSER);
    }
    piv.copy(pv0); boomTo(yaw, pitch);
    rv.dip = rv.first ? dip : damp(rv.dip, dip, dip ? 9 : 2.2, dt); if (rv.dip < 0.003) rv.dip = 0;
    // over the shoulder, nearer to the middle where that shows more of the way back (a door post)
    let want = r; if (len < RL - 0.3) for (const s of [0.5, 0.15]) if (s * RIDE_SIDE < want) { const h = boomAt(pref * s * RIDE_SIDE); if (h > Math.max(len, now2) + 0.3) { want = s * RIDE_SIDE; break; } }
    if (!rv.first) { const was = Math.abs(rv.side), k = clamp((want - was) * (want < was ? 9 : 2.5), -1.8, 0.6); rv.sv = damp(rv.sv, k, 14, dt); let s = clamp(was + rv.sv * dt, 0, RIDE_SIDE); if (s > was && boomAt(pref * s) < Math.min(rv.len, now2) - 0.05) { s = was; rv.sv = 0; } rv.side = pref * s; }      // (out to the side again only where that does not put a door post in between)
    for (const [t, k] of WHISK) len = Math.min(len, whisker(t) + k, whisker(-t) + k);      // (what is beside the boom, should the look turn)
    minding = drapes = true;
    if (folk.length) len = Math.min(len, Math.max(1.3, boomAt(rv.side)));
    rv.want = len;
    if (rv.first) rv.len = Math.min(now2, Math.max(1.4, len));
    else { const w = Math.abs(rv.turn), by2 = len - rv.len, v = by2 < 0 ? Math.max(-FASTEST - 2.4 * w, by2 * (14 + 2 * w)) : Math.min(2.2, by2 * 2.4); rv.v += clamp(v - rv.v, -(45 + 40 * w) * dt, (rv.v < 0 ? 45 + 40 * w : 9) * dt); rv.len = clamp(rv.len + rv.v * dt, 0, RL); if (rv.v > 0 && by2 >= 0 && rv.len > len) { rv.len = len; rv.v = 0; } else if (by2 < 0 && rv.len < len) rv.len = len; }
    const hard = now2, f = tight(); rv.f = f; if (f < 1) { rv.len *= f; rv.side *= f; if (rv.v > 0) rv.v = 0; }
    if (rv.first && hard < RIDE_MIN) { rv.closed = true; rv.shortT = 0; } rv.first = false;
    // not even that much room: your own eyes, until there is some again
    if (rv.closed) { if (hard < RIDE_OUT) rv.shortT = 0.3; else rv.shortT -= dt; if (rv.shortT > 0) return false; rv.closed = false; rv.shortT = 0; rv.v = 0; rv.len = Math.min(hard, Math.max(1.0, len)); }
    else if (rv.len < RIDE_MIN) { rv.closed = true; rv.shortT = 0.3; return false; }
    P1.copy(piv).addScaledVector(a, rv.side).addScaledVector(bk, rv.len);
    // short: up and over (never into a lintel)
    const over = clamp((2.1 - rv.len) / 1.2, 0, 1); let up = 0.62 * over * over * (3 - 2 * over) + 0.5 * clamp((0.9 - rv.len) / 0.5, 0, 1);
    P1.y = clamp(P1.y, LOW, TOP + 0.3 * RY); if (up > 0.01) { b.set(0, 1, 0); const most = up + 0.15; up = Math.min(up, TOP + 0.12 + 0.3 * RY - P1.y, cast(P1, b, most) - 0.15); for (const t of SOON) { v2.set(P1.x + vx * t, P1.y, P1.z + vz * t); up = Math.min(up, cast(v2, b, most) - 0.15 + t * 0.7); } up = Math.max(0, up); }
    rv.up = damp(rv.up, up, up < rv.up ? 10 : 5, dt); P1.y += Math.min(rv.up, Math.max(0, cast(P1, b.set(0, 1, 0), rv.up + 0.1) - 0.1));
    // under a sign that hangs from the ceiling, not through it, as long as it is anywhere between you two
    let lo = 9; const L = G.level; if (L && L.signOver) for (const t of [-0.1, 0.12, 0.34, 0.56, 0.78, 1]) lo = Math.min(lo, L.signOver(P1.x + (rv.x - P1.x) * t, P1.z + (rv.z - P1.z) * t, 0.4));
    const under = Math.max(0, P1.y - lo + 0.25); rv.under = damp(rv.under || 0, under, under > (rv.under || 0) ? 9 : 2.5, dt); if (rv.under < 1e-3) rv.under = 0; P1.y -= rv.under;
    // the feet stay above the strip of buttons, and in the picture at all
    const strip = stripTop(), t0 = Math.tan((G.camera.fov * Math.PI) / 360), foot = Math.atan2(P1.y, Math.max(0.5, Math.hypot(P1.x - rv.x, P1.z - rv.z))), lowest = Math.atan(t0 * (1 - 2 * (strip + 0.03)));
    const steep = look + Math.max(0, pitch - look - 0.12); let down = -steep + Math.atan2(rv.up, Math.max(0.6, rv.len)) * 0.75; if (over < 0.5) down = Math.max(down, Math.min(foot - lowest, down + 0.16));
    rv.down = rv.down === undefined || blend < 0.05 ? down : damp(rv.down, down, 14, dt);
    E.set(-rv.down, yaw, 0); Q1.setFromEuler(E);
    return true;
  }
  /** On the way your torch shines past you from behind, as if held up there: it lights you, and the way. */
  function carryLamp(dt) {
    const p = G.player, T = p.torch; rv.lamp = Math.min(1, rv.lamp + dt / 0.5);
    if (floorLamp) floorLamp.visible = false;
    if (!T) return;
    if (p.flashlight !== lampWas) lampOn = lampWas = p.flashlight;
    const k = rv.lamp * rv.lamp * (3 - 2 * rv.lamp), fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    v1.set(P1.x, Math.min(P1.y + 0.05, TOP), P1.z); v2.set(p.pos.x + fx * 3.2, 0.75, p.pos.z + fz * 3.2);
    if (k < 1 && lamp) { P0.set(p.pos.x - Math.sin(lamp.y) * lamp.r, 0.14, p.pos.z - Math.cos(lamp.y) * lamp.r); v1.lerpVectors(P0, v1, k); P0.set(p.pos.x, 1.25, p.pos.z); v2.lerpVectors(P0, v2, k); }
    T.position.copy(v1); T.target.position.copy(v2); T.target.updateMatrixWorld();
    if (p.hasFlashlight) T.intensity = lampOn ? 150 * clamp(Math.pow(rv.len / RL, 1.7), 0.08, 1) : 0;
  }
  /** Where on the floor a torch lights somebody standing at (x, z): on the free floor in front, nothing between it and them. → { y, r } */
  function lampSpot(x, z, yaw, ang = 0) {
    const chest = v1.set(x, CHEST, z).clone(), foot = new THREE.Vector3(x, 0.14, z), dir = new THREE.Vector3();
    let best = null, most = -1;
    for (const t of [0.62, -0.62, 0.3, -0.3, 1, -1, 1.5, -1.5]) {
      const y = yaw + ang + t;
      dir.set(-Math.sin(y), 0, -Math.cos(y));
      const r = Math.min(1.75, cast2(foot, dir, 2.1) - 0.2);
      if (r < 0.45 || r < most + 0.15) continue;
      dir.multiplyScalar(r).setY(0.14 - CHEST); const L = dir.length();
      if (cast2(chest, dir.divideScalar(L), L) < L - 0.02) continue;
      best = { y, r }; most = r;
      if (r >= 1.25) break;
    }
    return best || { y: yaw + ang + 0.62, r: 0.5 };
  }
  let lamp = null;
  /** Your torch goes on the floor in front and lights you: the same lamp, put down. */
  function putTorchDown(on) {
    const p = G.player, T = p.torch;
    if (on && !floorLamp) { try { floorLamp = makeHeldItem('flashlight'); floorLamp.traverse((o) => { o.castShadow = false; }); floorLamp.name = 'self:torch'; if (G.scene) G.scene.add(floorLamp); } catch { floorLamp = null; } }
    if (floorLamp) floorLamp.visible = !!on && !!p.hasFlashlight;
    if (!on || !T || !lamp) return;
    const { y, r } = lamp;
    P0.set(p.pos.x - Math.sin(y) * r, 0.14, p.pos.z - Math.cos(y) * r);
    T.position.copy(P0); T.target.position.set(p.pos.x, 1.25, p.pos.z); T.target.updateMatrixWorld();
    if (p.flashlight !== lampWas) lampOn = lampWas = p.flashlight;                                                        // (F switches it, and the dance goes on)
    if (p.hasFlashlight) T.intensity = lampOn ? 120 * Math.min(1, (r * r + 1) / 3.6) : 0;                                             // (even if it was off in your hand: nobody dances unseen; player.js sets it anew every step)
    if (floorLamp) { floorLamp.position.set(P0.x, 0.05, P0.z); floorLamp.lookAt(p.pos.x, 0.5, p.pos.z); floorLamp.rotateY(floorLamp.userData.flip ? 0 : Math.PI); }
  }

  /* ----------------------------------------------------------------- frame */

  /** The lens: 1 is the usual one. player.js sets its own every step, before this. */
  function lens(z) { const cam = G.camera; zoomNow = z; if (Math.abs(cam.zoom - z) > 0.0004) { cam.zoom = z; cam.updateProjectionMatrix(); } }
  function change(next, seconds, sharp = false, again = false) {
    if (next === mode) { if (again) { from.copy(last); fromQ.copy(lastQ); zoomWas = zoomNow; polar = false; if (soft()) { blend = 0; blendT = seconds; } else { blend = 1; wink(); } } return; }
    from.copy(last); fromQ.copy(lastQ); zoomWas = zoomNow;
    const was = mode;
    mode = next;
    if (was === 'emote' && input.lookTo === orbit) input.lookTo = null;
    if (next === 'emote') { if (riding()) startRide(true); else startEmoteView(); } else rv.on = false;
    if (sharp) blend = 1; else if (soft()) { blend = 0; blendT = seconds; } else { blend = 1; if ((next === 'emote' && !rv.closed) || was === 'emote') wink(); }
    if (next !== 'emote') polar = false;
    document.body.classList.toggle('dg-emoting', next === 'emote');
    if (next !== 'emote' || !rv.on) { if (next === 'emote' || was === 'emote') putTorchDown(next === 'emote'); }
    refreshButton();
  }
  /** "Head bob" off: a quarter of a second through black instead of a swing. */
  function wink() {
    if (!cut) { cut = document.createElement('div'); cut.className = 'dg-viewcut'; document.body.appendChild(cut); }
    cut.style.transition = 'none'; cut.style.opacity = '1'; cutT = 0.08;
  }
  function refreshButton() { const el = document.querySelector('.tc-view'); if (el) el.classList.toggle('is-on', view.third); }

  function update(dt) {
    const cam = G.camera, p = G.player;
    if (cutT > 0) { cutT -= dt; if (cutT <= 0 && cut) { cut.style.transition = 'opacity .17s linear'; cut.style.opacity = '0'; } }
    if (!cam || !p) return;
    if (G.state === 'playing' && pressed('view')) view.toggle();
    const e = p.eye, busy = G.emotes && G.emotes.self;
    if (!wantEmote && !busy && !view.third && mode === 'first' && blend >= 1) {        // the usual case: not one line more
      if (body && body.group.visible) stepBody(dt, false);
      away = false; auto = null; eyesWhy = null; eyesT = 0; zoomNow = 1; last.set(0, 0, 0); lastQ.copy(cam.quaternion);
      return;
    }
    auto = whyFirst();
    if (G.state !== 'playing' && G.state !== 'cutscene' && G.state !== 'paused') { leave(); return; }     // menus and endings own their camera: cut
    if (!(dt > 0)) return;
    P0.copy(cam.position); Q0.copy(cam.quaternion); eyeP.copy(P0); eyeQ.copy(Q0);
    const first = b.copy(P0).sub(e).lengthSq() > 1e-6;                                  // (a script has the camera already: leave it)
    // the first-person picture this step, kept as the fallback
    const ex = P0.x, ey = P0.y, ez = P0.z, qx = Q0.x, qy = Q0.y, qz = Q0.z, qw = Q0.w;
    let next = 'first';
    const dance = busy || (wantEmote && !G.emotes), eyes = dance ? stepEyes(dt) : null, own = cam.zoom;
    if (dance) { auto = eyes; if (!eyes && (riding() || !(em.none && mode !== 'emote' && !roomNow(dt)))) next = 'emote'; }
    else if (view.third && !auto && !first) {
      ensureBody();
      if (bodyReady()) next = 'third'; else body.update(dt);
    }
    if (next !== 'third') { close = true; boom = 0; }
    if (next === 'emote' && riding()) {
      ensureBody();
      const was = mode === 'emote' && !rv.on;
      if (was) { change('emote', 0.7, false, true); if (!soft()) { blend = 0; blendT = 0.35; if (cut) cut.style.opacity = '0'; cutT = 0; } startRide(false); }      // from the front to behind it goes with the look it has: no swing
      if (rideView(dt)) { if (mode !== 'emote') { change('emote', SWING * 0.8); rideView(0.001); } carryLamp(dt); } else { change('first', BACKIN); next = 'first'; }
    } else if (next === 'emote') { ensureBody(); if (rv.on) fromRide(); if (mode !== 'emote') change('emote', SWING); else if (!input.grab && input.lookTo !== orbit) input.lookTo = orbit; emoteView(dt); em.look = Math.atan2(P1.x - p.pos.x, P1.z - p.pos.z); if (em.none) { change('first', BACKIN); next = 'first'; } else putTorchDown(true); } else if (next === 'third') {
      const ok = third(dt);
      if (ok) change('third', BACKIN); else { auto = 'wall'; change('first', BACKIN); next = 'first'; }
    } else change('first', BACKIN, eyes === 'threat' || eyes === 'scare');
    if (mode === 'first') { P1.set(ex, ey, ez); Q1.set(qx, qy, qz, qw); }
    if (blend < 1) {
      blend = Math.min(1, blend + dt / blendT);
      const k = blend * blend * (3 - 2 * blend);
      if (mode === 'emote' && polar) {
        // round, not through: the angle is walked in emoteView; here only the distance, the height and the turn of the head
        const r = Math.hypot(P1.x - p.pos.x, P1.z - p.pos.z), want = em.r0 + (r - em.r0) * k, s = Math.min(1, want / Math.max(r, 1e-3));
        P1.x = p.pos.x + (P1.x - p.pos.x) * s; P1.z = p.pos.z + (P1.z - p.pos.z) * s;
        P1.y = from.y + e.y + (P1.y - from.y - e.y) * k;
        aimAt(em.aim + (1.5 - em.aim) * (1 - k)); M.lookAt(P1, P0, UPV); Q0.setFromRotationMatrix(M);
        Q1.copy(fromQ).slerp(Q0, clamp(k * 2.5, 0, 1));
      } else {
        P0.copy(from).add(e); P1.lerpVectors(P0, P1, k);
        Q0.copy(fromQ).slerp(Q1, k); Q1.copy(Q0);
      }
    }
    away = mode !== 'first' || blend < 1;
    { const z = mode === 'emote' && !rv.on ? em.zoom : own; lens(blend < 1 ? zoomWas + (z - zoomWas) * blend * blend * (3 - 2 * blend) : z); }
    cam.position.copy(P1); cam.quaternion.copy(Q1);
    last.copy(P1).sub(e); lastQ.copy(Q1);
    const far = Math.hypot(P1.x - p.pos.x, P1.z - p.pos.z);
    stepBody(dt, away && far > (rv.on ? 0.24 : mode === 'emote' ? 0.62 : 0.5));
    if (!away) leave();
  }
  /** There was no place for a camera when the emote began: once a second, is there one now? */
  let roomT = 0;
  /** From one that goes along to one that stands: the camera is where it is, and goes round to the front from there. */
  function fromRide() { rv.on = false; change('emote', 0.4, false, true); const f = from.clone(), q = fromQ.clone(); startEmoteView(); from.copy(f); fromQ.copy(q); em.a = em.a0; polar = false; }
  function roomNow(dt) { roomT -= dt; if (roomT > 0) return false; roomT = 1; em.want = NEARER[G.emotes && G.emotes.self ? G.emotes.self.id : ''] || FRONT; softNear(true); if (bestView().none) return false; em.none = false; return true; }
  function leave() {
    if (G.emotes == null || !G.emotes.self) rv.closed = false;
    rv.on = false; if (mode !== 'first' || away) { mode = 'first'; document.body.classList.remove('dg-emoting'); }
    if (input.lookTo === orbit) input.lookTo = null;
    if (floorLamp && floorLamp.visible) floorLamp.visible = false;
    if (body) { body.group.visible = false; body.group.rotation.z = 0; }
    away = false; blend = 1; polar = false; mate = null; boom = 0; close = true; through = false; last.set(0, 0, 0);
    if (G.camera) lastQ.copy(G.camera.quaternion);
  }

  const shot = new THREE.Vector3();
  const view = {
    get third() { return G.settings.thirdPerson === true; },
    get mode() { return G.who && G.who.isOpen ? 'preview' : mode; },
    get auto() { return auto; },
    /** The camera is not in the player's head: view hands stay down (player.js). */
    get away() { return away; },
    get body() { return body || (G.state === 'playing' ? ensureBody() : null); },
    get mate() { return mate; }, set mate(q) { mate = q || null; },
    get orbiting() { return input.lookTo === orbit; },
    look() { if (mode !== 'emote' || !away || rv.on || blend < 0.5) return null; v1.set(0, 0, -1).applyQuaternion(lastQ); return { yaw: blend < 1 ? em.look : Math.atan2(-v1.x, -v1.z), pitch: clamp(Math.asin(clamp(v1.y, -1, 1)) + RIDE_DOWN, -0.35, 0.3) }; },
    ensureBody, bodyReady, whyFirst, whyEyes, cameraSees, lampSpot, hides,
    toggle() {
      G.settings.thirdPerson = !G.settings.thirdPerson;
      try { events.emit('view:toggle', { third: G.settings.thirdPerson }); } catch { /* fine */ }
      if (G.settings.thirdPerson) { const w = whyFirst(); if (w && w !== 'state' && G.hud && G.hud.toast) G.hud.toast('You will see yourself in a moment.', 1.8); if (G.state === 'playing') ensureBody(); }
      save();
      refreshButton();
      return G.settings.thirdPerson;
    },
    emote(on) { wantEmote = !!on; },
    /** Where the picture of you was last taken from (null in first person): the player puts the camera back into the eyes before the emotes run. */
    get shot() { return away ? shot : null; },
    update(dt) { update(dt); if (away) shot.copy(G.camera.position); },
    eye(pos, dir) {
      const p = G.player, cam = G.camera;
      if (away && p && p.eye) { if (pos) pos.copy(p.eye); if (dir) dir.copy(p.dir); return pos; }
      if (cam) { if (pos) cam.getWorldPosition(pos); if (dir) cam.getWorldDirection(dir); }
      return pos;
    },
    ear(pos, dir) {
      view.eye(pos, dir);
      if (away && mode === 'emote' && G.camera) G.camera.getWorldDirection(dir);
      return pos;
    },
    /** An Object3D at the player's head, for whatever follows the camera to look at the player (actors.js). */
    head: new THREE.Object3D(),
    leave,
    debug() { return { mode, auto, away, boom: +boom.toFixed(2), side: +side.toFixed(2), lane, blend, emote: { ...em }, ride: { ...rv }, eyes: eyesWhy, cam: G.camera ? G.camera.position.toArray().map((v) => +v.toFixed(3)) : null, ready: bodyReady(), real: !!(body && body.body) }; },
  };
  view.head.name = 'self:head';
  view.head.getWorldPosition = function (out) { return view.eye(out, null); };
  let saveT = 0;
  function save() { clearTimeout(saveT); saveT = setTimeout(saveSettings, 250); }

  events.on('state', (e) => { if (e && (e.state === 'menu' || e.state === 'ending')) leave(); if (e && e.state === 'menu' && G.camera) lens(1); refreshButton(); });
  events.on('night:start', () => { wantEmote = false; stayT = 0; leave(); if (G.settings.thirdPerson) ensureBody(); });
  events.on('night:stop', () => { wantEmote = false; leave(); });
  events.on('chase', (e) => { if (e && e.state === 'pursue') toEyes('threat'); });
  events.on('inputmode', refreshButton);
  G.view = view;
  return view;
}
