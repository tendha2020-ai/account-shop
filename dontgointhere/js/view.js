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
const SWING = 0.6, BACKIN = 0.25;
const FRONT = 3.0, FRONT_Y = 1.35, CHEST = 1.12;
const NEARER = { watch: 2.1, sharp: 2.1, quiet: 2.1, statue: 2.5, throne: 2.6, boxing: 2.6 };                      // small gestures want a camera that is closer
/* What of an emote has to be in plain sight, in the dancer's own frame [right, up, back, weight]; ± = on both sides. */
const SHOW = [[0, 1.62, 0, 2], [0, 1.1, 0, 2], [0, 0.3, 0, 1]], ARMS = [[0.5, 1.2, 0, 1]];
const WIDE = { surf: [[1.04, 0.55, -0.85, 1.5], [1.04, 0.55, 0, 1], [1.04, 1.8, -0.42, 1.5]], throne: [[0.4, 0.4, 0.25, 1], [0.45, 1.5, 0.3, 1]], drip: [[0.75, 1, -0.2, 1]], flip: [[0.7, 1.2, 0, 1]], boxing: [[0.7, 1, 0, 1]], shadow: [[0.6, 0.1, 0, 1]] };
const AHEAD = { surf: 0.42 };                                 // m: this one is danced that far in front of where you stand
const BLINK = 0.45, STAY = 0.9;                               // s: a boom that is too short for a moment is put up with; once in first person it is for a while
const TRY = [0, 20, -20, 35, -35, 52, -52, 70, -70, 105, -105, 140, -140, 180].map((d) => (d * Math.PI) / 180);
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
  const em = { id: '', a0: 0, a: 0, to: 0, r: FRONT, want: FRONT, t: 0, drift: 1, orbit: 0, lift: 0, free: 0, look: 0, bad: 0 };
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
  /** Dressed in the file of the present choice, or waited long enough: then the plain figure is shown. */
  function bodyReady() {
    if (!body) return false;
    const j = body._dressJob, B = body.body;
    if (B && B.data && (!j || B.data.file === j.file)) return true;
    return performance.now() / 1000 - bodyAt > WAIT_BODY;
  }
  function plainShadows() {
    // the torch starts inside your own chest: your body must not throw its shadow over the whole room
    for (const m of body.meshes || []) if (m.castShadow) m.castShadow = false;
    if (item && !item.userData.quiet) { item.userData.quiet = true; item.traverse((o) => { o.castShadow = false; }); }
  }
  function stepBody(dt, show) {
    if (!body) return;
    const p = G.player, g = body.group, vel = p.vel, emoting = mode === 'emote' || !!(G.emotes && G.emotes.self);
    if (!show && !emoting && bodyReady() && !g.visible) return;
    g.visible = show;
    g.position.set(p.pos.x, p.pos.y || 0, p.pos.z);
    g.rotation.set(0, p.yaw, 0);
    if (!emoting) {
      const want = animOf(p), v = p.speed || 0;
      if (want === 'walk' || want === 'run') {
        const ss = (body.strideSpeed && body.strideSpeed[want]) || (want === 'run' ? 3.5 : 1.3);
        if (vel && Math.hypot(vel.x, vel.z) > 0.25) body.setWay(angleDelta(p.yaw, Math.atan2(-vel.x, -vel.z)));      // backing away and side-stepping are steps of their own
        body.setAnim(want, { speed: clamp(v / ss, 0.35, 1.8), fade: 0.25 });
      } else if (body.anim !== 'idle') body.setAnim('idle', { fade: 0.3 });
    }
    if (item) item.visible = !!p.hasFlashlight && !emoting;
    if (body.body) { plainShadows(); const k = emoting ? 0.075 : 0.045; for (const m of body.body.mats) if (m.emissiveMap && m.emissive.r !== k) m.emissive.setScalar(k); }      // a breath of light of your own: in the dark you are dim, not a hole
    if (show && body.lookAt && !emoting) body.lookAt(null);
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

  /* What the walls' boxes do not know: drawn curtains, patients sitting up in bed, the bath's hoist and its chair. A camera behind either sees nothing of you. */
  const RC = new THREE.Raycaster(), near = [], heads = [], hits = [], v1 = new THREE.Vector3(), v2 = new THREE.Vector3();
  const HOIST = [[0.9, 1.25, 0.18], [0.9, 0.95, 0.18], [0.45, 1.05, 0.3]];              // (as buildHoistBath of props2.js stands: mast, chair back)
  let cloths = [], hoists = [], clothAt = -1e9, nearAt = -1e9;
  function softNear(now = false) {
    seeFolk();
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
  let folk = [], minding = true, through = false;
  function seeFolk() {
    folk.length = 0;
    if (!G.net || !G.net.duo) return;
    const p = G.player.pos;
    for (const q of G.players || []) if (q && !q.local && q.pos && !q.hidden && !(q.age > 6) && Math.hypot(q.pos.x - p.x, q.pos.z - p.z) < 6) { const e = q.em ? EMOTES[q.em - 1] : null; folk.push({ x: q.pos.x, z: q.pos.z, r: e ? Math.max(0.36, e.space * 0.6) : 0.36 }); }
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
    if (near.length) {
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
    let free = cast2(c, bk, BACK + SKIN);
    for (let i = 0; i < 4; i++) {
      const u = i === 0 ? RING : i === 1 ? -RING : 0, v = i === 2 ? RING : i === 3 ? -RING : 0;
      P0.copy(bk).multiplyScalar(BACK).addScaledVector(a, u).addScaledVector(d, v);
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
    minding = true; seeFolk();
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
  /** How bad the picture from there would be, 0 = all of it in plain sight, from the front, at the wanted distance. */
  function cost(ang, r) {
    const p = G.player, y = p.yaw + ang, id = G.emotes && G.emotes.self ? G.emotes.self.id : '', cy = Math.cos(p.yaw), sy = Math.sin(p.yaw);
    eyeAt.set(p.pos.x - Math.sin(y) * r, FRONT_Y, p.pos.z - Math.cos(y) * r);
    let all = 0, lost = 0;
    const seen = (x, h, z, w) => {
      a.set(p.pos.x + x * cy + z * sy, h, p.pos.z - x * sy + z * cy).sub(eyeAt); const L = a.length(); a.divideScalar(L);
      all += w; if (cast2(eyeAt, a, L) < L - 0.12) lost += w;
    };
    for (const [x, h, z, w] of SHOW) seen(x, h, z - (AHEAD[id] || 0), w);
    for (const [x, h, z, w] of WIDE[id] || ARMS) { seen(x, h, z, w); seen(-x, h, z, w); }
    // a wall or a friend's back close to the lens covers the picture even if it hides nothing of you
    let near = 0; const half = Math.atan(Math.tan((G.camera.fov * Math.PI) / 360) * G.camera.aspect);
    for (let i = -3; i <= 3; i++) { const t = y + Math.PI + (i / 3) * half * 0.9; a.set(-Math.sin(t), 0, -Math.cos(t)); if (cast2(eyeAt, a, 1.1) < 1.1) near += 1 / 7; }
    for (const q of folk) if (Math.hypot(q.x - eyeAt.x, q.z - eyeAt.z) < q.r + 0.12) near += 1;
    return 4 * lost / all + 1.2 * near + 1.6 * Math.max(0, 1 - r / em.want) + 0.4 * Math.abs(angleDelta(0, ang)) + (id === 'surf' && angleDelta(0, ang) < -0.3 ? 0.9 : 0);      // (the sail is on that side)
  }
  /** The best place for the camera: straight ahead if that is any good, else round to a side, else nearer. */
  function bestView() {
    let best = 0, room = 0.5, least = 1e9;
    for (const t of TRY) {
      const f = Math.min(em.want, reach(t, em.want, FRONT_Y));
      for (const k of [1, 0.8, 0.65]) { const r = f * k; if (k < 1 && r < 1.3) break; const v = cost(t, r); if (v < least - 0.01) { least = v; best = t; room = r; } if (v < 0.4 * Math.abs(t) + 0.1) break; }
      if (least < 0.12) break;
    }
    return { a: best, r: room, v: least };
  }
  function startEmoteView() {
    const p = G.player, id = G.emotes && G.emotes.self ? G.emotes.self.id : '';
    em.want = NEARER[id] || FRONT; em.id = id;
    softNear(true);
    const { a: best, r: room } = bestView();
    lamp = lampSpot(p.pos.x, p.pos.z, p.yaw, best);
    em.a = em.to = best; em.r = room; em.t = 0; em.orbit = 0; em.lift = 0; em.drift = 1; em.free = room; em.look = 0; em.bad = 0;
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
    if (id !== em.id) { em.id = id; em.r = em.want = NEARER[id] || FRONT; em.look = 0; em.bad = 1; }
    if (!em.drift || blend < 1) return;                                                   // (you have it in hand yourself)
    em.look -= dt; if (em.look > 0) return;
    em.look = 0.5;
    if (Math.abs(angleDelta(em.a, em.to)) > 0.05) return;                                 // on its way
    const ang = em.a + em.orbit, now = cost(ang, Math.min(em.r, reach(ang, em.want, FRONT_Y)));
    if (now < 0.45) { em.bad = 0; return; }
    if (++em.bad < 2) return;                                                             // (somebody only walking past)
    em.bad = 0;
    const v = bestView();
    if (v.v < now - 0.2) { em.a = ang; em.orbit = 0; em.to = v.a; em.r = v.r; }
  }
  /** What the emote's camera looks at → P0. */
  function aimAt(y) { const p = G.player, f = (AHEAD[em.id] || 0) * Math.min(1, em.free / em.want); P0.set(p.pos.x - Math.sin(p.yaw) * f, y, p.pos.z - Math.cos(p.yaw) * f); }
  function orbit(dx, dy) {
    if (!dx && !dy) return;
    const s = 0.0024 * (G.settings.sensitivity || 1);
    em.orbit -= dx * s; em.lift = clamp(em.lift + dy * s * (G.settings.invertY ? -1 : 1), -0.75, 0.6);
    if (Math.abs(dx) + Math.abs(dy) > 1.5) em.drift = 0;
  }
  function emoteView(dt) {
    const p = G.player;
    em.t += dt;
    if (em.drift && soft()) em.orbit += (6 * Math.PI / 180 / 8) * dt;
    if (em.a !== em.to) { const by = angleDelta(em.a, em.to), s = 2.2 * dt; em.a = Math.abs(by) <= 0.002 ? em.to : em.a + clamp(by * Math.min(1, 4 * dt), -s, s); }
    let ang = em.a + em.orbit;
    if (polar && blend < 1) { const e = blend * blend * (3 - 2 * blend); ang = em.a0 + angleDelta(em.a0, ang) * e; }
    softNear();
    const h = clamp(FRONT_Y + em.lift * 1.6, 0.45, TOP);
    mindTheView(dt);
    const most = em.drift ? em.r : em.want;                                              // (nearer than wanted where that shows more; in your own hand it is the full distance)
    minding = false; const wall = Math.min(most, reach(ang, em.want, h)); minding = true;
    const f = folk.length ? Math.min(wall, reach(ang, em.want, h)) : wall;
    em.free = f < em.free ? Math.min(wall, damp(em.free, f, 9, dt)) : Math.min(f, em.free + 3 * dt);
    const y = p.yaw + ang;
    P1.set(p.pos.x - Math.sin(y) * em.free, FRONT_Y + (h - FRONT_Y) * (em.free / em.want), p.pos.z - Math.cos(y) * em.free);
    aimAt(CHEST); M.lookAt(P1, P0, UPV); Q1.setFromRotationMatrix(M);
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
    if (p.hasFlashlight) T.intensity = 120 * Math.min(1, (r * r + 1) / 3.6);                                             // (even if it was off in your hand: nobody dances unseen; player.js sets it anew every step)
    if (floorLamp) { floorLamp.position.set(P0.x, 0.05, P0.z); floorLamp.lookAt(p.pos.x, 0.5, p.pos.z); floorLamp.rotateY(floorLamp.userData.flip ? 0 : Math.PI); }
  }

  /* ----------------------------------------------------------------- frame */

  function change(next, seconds) {
    if (next === mode) return;
    from.copy(last); fromQ.copy(lastQ);
    const was = mode;
    mode = next;
    if (was === 'emote' && input.lookTo === orbit) input.lookTo = null;
    if (next === 'emote') startEmoteView();
    if (soft()) { blend = 0; blendT = seconds; } else { blend = 1; if (next === 'emote' || was === 'emote') wink(); }
    if (next !== 'emote') polar = false;
    document.body.classList.toggle('dg-emoting', next === 'emote');
    if (next === 'emote' || was === 'emote') putTorchDown(next === 'emote');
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
      away = false; auto = null; last.set(0, 0, 0); lastQ.copy(cam.quaternion);
      return;
    }
    auto = whyFirst();
    if (G.state !== 'playing' && G.state !== 'cutscene' && G.state !== 'paused') { leave(); return; }     // menus and endings own their camera: cut
    if (!(dt > 0)) return;
    P0.copy(cam.position); Q0.copy(cam.quaternion);
    const first = b.copy(P0).sub(e).lengthSq() > 1e-6;                                  // (a script has the camera already: leave it)
    // the first-person picture this step, kept as the fallback
    const ex = P0.x, ey = P0.y, ez = P0.z, qx = Q0.x, qy = Q0.y, qz = Q0.z, qw = Q0.w;
    let next = 'first';
    if ((busy || (wantEmote && !G.emotes)) && !auto) next = 'emote';
    else if (view.third && !auto && !first) {
      ensureBody();
      if (bodyReady()) next = 'third'; else body.update(dt);
    }
    if (next !== 'third') { close = true; boom = 0; }
    if (next === 'emote') { ensureBody(); if (mode !== 'emote') change('emote', SWING); else if (!input.grab && input.lookTo !== orbit) input.lookTo = orbit; emoteView(dt); putTorchDown(true); } else if (next === 'third') {
      const ok = third(dt);
      if (ok) change('third', BACKIN); else { auto = 'wall'; change('first', BACKIN); next = 'first'; }
    } else change('first', BACKIN);
    if (mode === 'first') { P1.set(ex, ey, ez); Q1.set(qx, qy, qz, qw); }
    if (blend < 1) {
      blend = Math.min(1, blend + dt / blendT);
      const k = blend * blend * (3 - 2 * blend);
      if (mode === 'emote' && polar) {
        // round, not through: the angle is walked in emoteView; here only the distance, the height and the turn of the head
        const r = Math.hypot(P1.x - p.pos.x, P1.z - p.pos.z), want = em.r0 + (r - em.r0) * k, s = Math.min(1, want / Math.max(r, 1e-3));
        P1.x = p.pos.x + (P1.x - p.pos.x) * s; P1.z = p.pos.z + (P1.z - p.pos.z) * s;
        P1.y = from.y + e.y + (P1.y - from.y - e.y) * k;
        aimAt(CHEST + (1.5 - CHEST) * (1 - k)); M.lookAt(P1, P0, UPV); Q0.setFromRotationMatrix(M);
        Q1.copy(fromQ).slerp(Q0, clamp(k * 2.5, 0, 1));
      } else {
        P0.copy(from).add(e); P1.lerpVectors(P0, P1, k);
        Q0.copy(fromQ).slerp(Q1, k); Q1.copy(Q0);
      }
    }
    away = mode !== 'first' || blend < 1;
    cam.position.copy(P1); cam.quaternion.copy(Q1);
    last.copy(P1).sub(e); lastQ.copy(Q1);
    const far = Math.hypot(P1.x - p.pos.x, P1.z - p.pos.z);
    stepBody(dt, away && far > (mode === 'emote' ? 0.62 : 0.5));
    if (!away) leave();
  }
  function leave() {
    if (mode !== 'first' || away) { mode = 'first'; document.body.classList.remove('dg-emoting'); }
    if (input.lookTo === orbit) input.lookTo = null;
    if (floorLamp && floorLamp.visible) floorLamp.visible = false;
    if (body) body.group.visible = false;
    away = false; blend = 1; polar = false; boom = 0; close = true; through = false; last.set(0, 0, 0);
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
    get orbiting() { return input.lookTo === orbit; },
    ensureBody, bodyReady, whyFirst, lampSpot, hides,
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
    debug() { return { mode, auto, away, boom: +boom.toFixed(2), side: +side.toFixed(2), lane, blend, emote: { ...em }, cam: G.camera ? G.camera.position.toArray().map((v) => +v.toFixed(3)) : null, ready: bodyReady(), real: !!(body && body.body) }; },
  };
  view.head.name = 'self:head';
  view.head.getWorldPosition = function (out) { return view.eye(out, null); };
  let saveT = 0;
  function save() { clearTimeout(saveT); saveT = setTimeout(saveSettings, 250); }

  events.on('state', (e) => { if (e && (e.state === 'menu' || e.state === 'ending')) leave(); refreshButton(); });
  events.on('night:start', () => { wantEmote = false; stayT = 0; leave(); if (G.settings.thirdPerson) ensureBody(); });
  events.on('night:stop', () => { wantEmote = false; leave(); });
  events.on('inputmode', refreshButton);
  G.view = view;
  return view;
}
