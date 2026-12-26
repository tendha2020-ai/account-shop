// player.js — the first-person body: movement, the camera, the torch, interaction, seats and hide spots,
// and the scripted camera moves the story borrows (forced looks, walks, kicks, the fall).
//
// EXPORTS
//   initPlayer() → player (also G.player; a second call returns the same object)
//   PLAYER — the feel constants (speeds, stamina, torch), exported for tests and tuning
//
// player (contract)
//   pos (Vector3, feet)  yaw  pitch  vel (Vector3, m/s)  room (id | null; emits 'room' { id, prev })
//   stamina 0..1   flashlight (switch state)   hasFlashlight (the story grants it)
//   frozen   canRun   canInteract   speedMul   autoOpenDoors
//   hidden   hideSpot
//   teleport(anchorName | Vector3 | {x, z, yaw}, yaw?)
//   lookAt(vec3 | Object3D, seconds = 0.6) → Promise          forced look, works while frozen
//   lookTrack(vec3 | Object3D | null, strength = 1)           soft pull of the view, null stops it
//   walkTo(anchorName | Vector3, speed = 1.3 | { speed, yaw }) → Promise<bool>   scripted walk along the nav path
//   setFlashlight(on, { silent }) → bool   flickerFlashlight(seconds)   killFlashlight(seconds)
//   isLookingAt(vec3 | Object3D, maxAngle = 0.35, maxDist = 30, needLOS = true) → bool
//   canSee(vec3 | Object3D, maxDist = 40) → bool   is it in the picture: the eyes', or the camera's while that is somewhere else (view.js)
//   led → '' | 'turn' | 'track'                    a script has hold of your head right now (lookAt / lookTrack)
//   hideCarried(on)                                what you carry is out of sight, and stays where it is (an emote does this by itself)
//   enterHide(spot) / exitHide()   sit(spot) / stand()      hideTaken({x, z}, r = 0.8) (co-op: someone else hides there)
//        spot { id, pos (feet), yaw, eyeY = 1.2, lookLimit: { yaw: 1.2, pitch: 0.6 } | number, exitTo?, canExit = true,
//               slats?, exitPrompt?, allowInteract?, hides?, roll?, pitch? }  — read live: the story may flip canExit later
//        Same camera, same clamped look, same exit. The ONE difference: enterHide() makes the player count as hidden
//        (player.hidden / hideSpot, event 'hide' { hidden, spot }, default exit prompt "Come out"); sit() does not —
//        NPCs still see, follow and avoid a seated player (player.seated / seat, event 'sit' { seated, spot },
//        default exit prompt "Stand up"). spot.hides = true | false overrides which of the two a spot is.
//        exitHide() and stand() are the same function.
//   holdItem(group | null)        a prop carried in the lower right of the view
//   cameraKick(pitchRad, seconds) → Promise      (positive = up)
//   fall(seconds) → Promise       collapse to the floor; stays down until getUp() / teleport() / reset()
//   movedRecently(seconds = 1) → bool
//   update(dt)
// Extras (not in the contract)
//   torchLit (the lamp is really emitting)   speed (m/s)   running   exhausted   seated   fallen   walking
//   eye (Vector3, camera position)   dir (Vector3, view direction)   seat (the spot being sat / hidden in)
//   getUp(seconds = 1.4) → Promise   stopWalk()   reset()   turnedRecently(seconds)   torch (the SpotLight)
//   focus (degrees the view narrows by, eased; 0 = off): "you cannot look away"
//   stumble(k = 1)   a foot catches: a small dip, a step, a hand to the wall (follows settings.headBob)
//   hands { pose(side 'L' | 'R', name | null, seconds = 0 (until cleared)), sleeve(hex | null), blood(k), tremble(k), real }
//        the first-person arms (characters.makeViewHands). The torch, a carried prop, a press and a hold pose them by
//        themselves; a script's pose() wins until it is cleared. Nothing is drawn while the rig is empty.
//
// Conventions: yaw 0 looks toward −Z, positive yaw turns left; pitch positive looks up. The camera always
// sits on the body's axis (± a few centimetres of bob), so with radius 0.30 and near 0.05 it cannot clip a wall.
// The torch is the scene's one SpotLight: it is never removed or hidden (that would recompile every shader),
// only dimmed to zero. render.js owns its shadow settings.

import { THREE, G, events, clamp, clamp01, lerp, damp, smoothstep, angleDelta, dampAngle } from './core.js';
import { input, consumeLook, pressed, held, setInteractLabel, vibrate } from './input.js';
import { findBest, trigger, holdTick, promptOf, interactablePos } from './interact.js';
import { fx, lights, screenShake, getQuality } from './render.js';
import { play, loop, step as footstep, setMuffle, SOUND_NAMES } from './audio.js';
import { makeViewHands } from './characters.js';
import { ROOMS, ANCHORS } from './leveldata.js';
import { mat as texMat } from './textures.js';

/** Co-op: the prompt on a hide spot another player is in (CONTRACT5 §4). */
const TAKEN_TEXT = 'Someone is already in there.';

/** Feel constants. Mutable on purpose (tests, tuning); read every frame. */
export const PLAYER = {
  eye: 1.62,
  radius: 0.30,
  walk: 2.4,
  run: 4.6,
  backMul: 0.8,            // back-pedalling
  strafeMul: 0.92,         // pure side-stepping
  accel: 13,               // m/s² toward the wanted velocity
  runAccel: 11,
  friction: 11,            // m/s² when the stick is let go
  staminaRun: 6,           // seconds of running in a full bar
  staminaRefill: 8,        // seconds from empty to full, including the pause below
  staminaPause: 0.8,       // seconds after running before the bar starts to refill
  staminaResume: 0.2,      // an emptied bar must refill to this before running again
  exhaustedMul: 0.92,
  lookRad: 0.0022,         // radians per look pixel at sensitivity 1 (see input.js TUNING)
  pitchMax: (80 * Math.PI) / 180,
  touchSmooth: 30,         // 1/s — touch look low-pass (≈ 33 ms)
  torchCd: 135,            // candela at the hot spot
  torchAngle: 0.5,         // SpotLight half-angle: hot spot 35° across inside a dim 57° spill
  torchFocus: 1.2,         // the cookie / shadow frustum is this much wider than the cone (see buildTorch)
  torchDist: 24,
  torchColor: 0xffe3bd,
};

const TAU = Math.PI * 2;
const STEP_PHASE_REST = 0.5;

let player = null;

/** Builds the player and puts it in G.player. Needs G.scene / G.camera for the visuals; works without them. */
export function initPlayer() {
  if (player) return player;

  const scene = G.scene || null;
  const cam = G.camera || new THREE.PerspectiveCamera(68, 16 / 9, 0.05, 90);
  cam.rotation.order = 'YXZ';
  if (scene && !cam.parent) scene.add(cam);

  /* ------------------------------------------------------------- scratch */
  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), v4 = new THREE.Vector3();
  const eye = new THREE.Vector3(0, PLAYER.eye, 0);
  const dir = new THREE.Vector3(0, 0, -1);
  const stepPos = new THREE.Vector3();
  const stepEvt = { who: 'player', run: false, pos: stepPos };
  const moveOut = { x: 0, z: 0, hit: false, hitBox: null, nx: 0, nz: 0 };
  const rayOut = {};
  const rayOpts = { out: rayOut };
  const sightRayOpts = { out: {}, sight: true };     // skips low furniture and people

  /* --------------------------------------------------------------- state */
  let clock = 0;                 // seconds of player time (sum of dt)
  let lastMoveAt = -1e9;
  let lastTurnAt = -1e9;
  let speed = 0;                 // measured horizontal speed, m/s
  let running = false;
  let exhausted = false;
  let wishX = 0, wishZ = 0;      // the velocity being asked for (input or script), m/s
  let sinceRun = 1e9;
  let exertion = 0;              // 0..1, how winded
  let runFov = 0;

  let stride = STEP_PHASE_REST;  // in steps; a footfall at every integer
  let bobAmt = 0;
  let stillFor = 0;
  let breath = Math.random();
  let rollLean = 0;
  let yawRate = 0;

  let lookPendX = 0, lookPendY = 0;   // touch smoothing reservoir (radians)
  let lookAX = 0, lookAY = 0;         // look applied this frame (radians; + = right / down)

  let forced = null;             // { target, fromYaw, fromPitch, toYaw, toPitch, t, dur, resolve }
  let track = null;              // { target, strength }
  let walk = null;               // scripted walk
  let kick = null;               // { amp, dur, t, roll, resolve }
  let kickPitch = 0, kickRoll = 0;

  let spot = null;               // seat / hide spot
  let spotHides = false;         // the current spot counts as hiding (enterHide) rather than sitting (sit)
  let spotReturn = null;         // where the body stood before
  const glide = { active: false, t: 1, dur: 0.5, from: new THREE.Vector3() };

  let fallen = false;
  let fall = null;               // { t, dur, dirSign, resolve, up }
  let fallAmt = 0;               // 0 standing … 1 on the floor
  let fallSide = 1;

  // interaction
  let lastPrompt, lastReticle, lastHold;
  let holdLatch = false;

  // torch
  let torch = null, cookie = null, dust = null, dustMat = null;
  let rigYaw = 0, rigPitch = 0, rigYawV = 0, rigPitchV = 0;
  let torchLevel = 0;            // smoothed 0..1
  let torchAdapt = 1;
  let torchSide = 1;             // +1 right hand … −1 left hand
  let flickerT = 0, flickerNext = 0, flickerMul = 1;
  let deadT = 0, deadIn = 0, reviveT = 0;
  let breathLoop = null, breathVol = 0, breathSetAt = 0;

  // held item
  let hand = null;
  let item = null;               // { group, saved: { parent, pos, quat, scale }, fit }
  let handRaise = 0;             // 0 down … 1 up
  let handSwayX = 0, handSwayY = 0, handNear = 0;

  // the arms in the picture
  let vh = null;
  const poseNow = { L: '', R: '' };
  const poseSet = { L: null, R: null };            // a script's pose: { name, until }
  let pressT = 0;                                  // the left hand after a tap
  let sleeveHex = null, trembleSet = 0, sleeveOn = -1, bloodSet = 0;
  let focusNow = 0;
  let bumpCool = 0;
  let holdingBreath = false;

  let doorT = 0;
  const doorCool = new Map();
  let warnedAnchor = false;

  /* -------------------------------------------------------------- helpers */

  const settings = () => G.settings || {};
  const hud = () => G.hud || null;

  function anchorOf(name) {
    const lv = G.level;
    let a = lv && lv.anchors && lv.anchors.get ? lv.anchors.get(name) : null;
    if (a && a.pos) return { x: a.pos.x, z: a.pos.z, yaw: a.yaw };
    a = ANCHORS[name];
    if (a) return a;
    if (!warnedAnchor) { warnedAnchor = true; console.warn('[player] unknown anchor "' + name + '"'); }
    return null;
  }

  /** anchor name | Vector3 | {x, z, yaw?} → {x, y, z, yaw | undefined} or null */
  function resolvePoint(p) {
    if (typeof p === 'string') {
      const a = anchorOf(p);
      return a ? { x: a.x, y: 0, z: a.z, yaw: a.yaw } : null;
    }
    if (p && p.pos && typeof p.pos.x === 'number') return { x: p.pos.x, y: p.pos.y || 0, z: p.pos.z, yaw: p.yaw };
    if (p && typeof p.x === 'number' && typeof p.z === 'number') return { x: p.x, y: p.y || 0, z: p.z, yaw: p.yaw };
    return null;
  }

  function roomAt(x, z) {
    const lv = G.level;
    if (lv && lv.roomAt) return lv.roomAt(x, z);
    for (let i = 0; i < ROOMS.length; i++) {
      const r = ROOMS[i];
      if (x >= r.x && x <= r.x + r.w && z >= r.z && z <= r.z + r.d) return r.id;
    }
    return null;
  }

  function roomRect(id) {
    const lv = G.level;
    const r = lv && lv.rooms && lv.rooms.get ? lv.rooms.get(id) : null;
    if (r && typeof r.w === 'number') return r;
    for (let i = 0; i < ROOMS.length; i++) if (ROOMS[i].id === id) return ROOMS[i];
    return null;
  }

  function setRoom(id) {
    if (id === player.room) return;
    const prev = player.room;
    player.room = id;
    events.emit('room', { id, prev });
  }

  function trackRoom(force) {
    const id = roomAt(player.pos.x, player.pos.z);
    if (id === player.room) return;
    if (force) { setRoom(id); return; }
    if (id == null) return;                       // in a wall line / outside: keep the last room
    // a little hysteresis so standing in an archway does not flap between two rooms
    const r = roomRect(id);
    if (r && player.room != null) {
      const m = 0.12;
      const x = player.pos.x, z = player.pos.z;
      if (x < r.x + m || x > r.x + r.w - m || z < r.z + m || z > r.z + r.d - m) return;
    }
    setRoom(id);
  }

  /** World position to aim the view at for a Vector3 / Object3D target. */
  function aimPoint(target, out) {
    if (typeof target === 'function') target = target();             // somebody's face, wherever it is by now
    if (!target) return null;
    if (target.isObject3D) {
      target.getWorldPosition(out);
      if (out.y < 0.3) {
        const ud = target.userData || {};
        out.y += typeof ud.lookY === 'number' ? ud.lookY : ud.collider && ud.collider.h ? ud.collider.h * 0.6 : 1.5;
      }
      return out;
    }
    if (typeof target.x === 'number') return out.set(target.x, target.y || 0, target.z);
    return null;
  }

  function yawPitchTo(p, out) {
    const dx = p.x - eye.x, dy = p.y - eye.y, dz = p.z - eye.z;
    const h = Math.hypot(dx, dz);
    out.yaw = h > 1e-4 ? Math.atan2(-dx, -dz) : player.yaw;
    out.pitch = clamp(Math.atan2(dy, Math.max(h, 1e-4)), -PLAYER.pitchMax, PLAYER.pitchMax);
    return out;
  }
  const yp = { yaw: 0, pitch: 0 };

  function wrapYaw() {
    if (player.yaw > Math.PI) player.yaw -= TAU;
    else if (player.yaw <= -Math.PI) player.yaw += TAU;
  }

  function sfx(name, opts) {
    try { return play(name, opts); } catch (err) { return null; }
  }

  /** A named sound that may not have been recorded yet, else the nearest thing the game has. */
  const has = (name) => SOUND_NAMES.includes(name);
  function sfxOr(name, other, opts, otherOpts) { return has(name) ? sfx(name, opts) : other ? sfx(other, otherOpts || opts) : null; }

  function buzz(ms) {
    if (settings().vibration === false) return;
    try { vibrate(ms); } catch (err) { /* no haptics */ }
  }

  /* ---------------------------------------------------------------- torch */

  /**
   * The beam's cross-section, projected by the SpotLight (light.map): a hot spot 35° across, a soft shoulder,
   * a thin brighter ring where the reflector's corona ends, and a dim warm spill out to the edge of the cone.
   */
  function makeCookie() {
    if (typeof document === 'undefined') return null;
    const S = 256, c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    if (!g) return null;
    const img = g.createImageData(S, S), d = img.data;
    const enc = (lin) => 255 * Math.pow(clamp01(lin), 1 / 2.2);
    // the texture spans the (wider) projector frustum; the cone's rim sits at this fraction of its half-size
    const R = (S / 2) * (Math.tan(PLAYER.torchAngle) / Math.tan(PLAYER.torchAngle * PLAYER.torchFocus));
    const cx = S / 2 + 1.8, cy = S / 2 - 1.2;                        // a little off-centre, like every cheap reflector
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
        const r = Math.hypot(x + 0.5 - S / 2, y + 0.5 - S / 2) / R;   // 0 centre … 1 edge of the cone
        const rh = Math.hypot(dx, dy) / R;                            // same, around the hot spot
        const th = Math.atan2(dy, dx);
        const hot = Math.pow(1 - smoothstep(0.14, 0.7, rh), 1.5);
        const spill = r >= 1 ? 0 : 0.21 * Math.pow(1 - smoothstep(0.42, 1, r), 1.6);       // fades to nothing: no hard rim
        const ring = 0.022 * Math.exp(-Math.pow((rh - 0.66) / 0.025, 2)) + 0.05 * Math.exp(-Math.pow(rh / 0.09, 2));
        const mottle = 1 + (0.035 * Math.sin(3 * th + 1.3) + 0.02 * Math.sin(7 * th + 0.4) * Math.sin(rh * 11)) * smoothstep(0.15, 0.55, rh);
        const v = (spill + (1 - spill) * hot + ring) * mottle;
        const warm = 0.12 + 0.88 * smoothstep(0.2, 0.75, rh);
        const i = (y * S + x) * 4;
        d[i] = enc(v); d[i + 1] = enc(v * (1 - 0.1 * warm)); d[i + 2] = enc(v * (1 - 0.36 * warm)); d[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.name = 'torch_cookie';
    return t;
  }

  function buildTorch() {
    if (!scene) return;
    torch = new THREE.SpotLight(PLAYER.torchColor, 0, PLAYER.torchDist, PLAYER.torchAngle, 0.22, 2);
    torch.name = 'torch';
    cookie = makeCookie();
    if (cookie) torch.map = cookie;
    // The projector frustum is kept wider than the cone and its near plane short: three.js lights a fragment at
    // full, unshaped strength wherever it falls outside that frustum, and its shadow normal-bias makes the frustum
    // look smaller on a wall a hand's width away. With the margin the cone's rim always lands inside the cookie.
    torch.shadow.camera.near = 0.1;
    torch.shadow.focus = PLAYER.torchFocus;
    torch.position.set(0, PLAYER.eye, 0);
    torch.target.position.set(0, PLAYER.eye, -1);
    scene.add(torch);
    scene.add(torch.target);
    buildDust();
  }

  function buildDust() {
    let tier = 'medium';
    try { tier = getQuality() || 'medium'; } catch (err) { /* renderer not up */ }
    const n = tier === 'low' ? 220 : 420;
    const pos = new Float32Array(n * 3), rnd = new Float32Array(n * 4);
    let s = 20231;
    const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (let i = 0; i < n; i++) {
      pos[i * 3] = r(); pos[i * 3 + 1] = r(); pos[i * 3 + 2] = r();
      rnd[i * 4] = r(); rnd[i * 4 + 1] = r(); rnd[i * 4 + 2] = r(); rnd[i * 4 + 3] = r();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aRnd', new THREE.BufferAttribute(rnd, 4));
    dustMat = new THREE.ShaderMaterial({
      uniforms: {
        uCam: { value: new THREE.Vector3() },
        uOrigin: { value: new THREE.Vector3() },
        uDir: { value: new THREE.Vector3(0, 0, -1) },
        uCos: { value: Math.cos(PLAYER.torchAngle * 0.66) },
        uInt: { value: 0 },
        uTime: { value: 0 },
        uPx: { value: 720 },
        uColor: { value: new THREE.Color(1.0, 0.9, 0.72) },
      },
      vertexShader: /* glsl */`
        uniform vec3 uCam, uOrigin, uDir;
        uniform float uCos, uInt, uTime, uPx;
        attribute vec4 aRnd;
        varying float vA;
        const vec3 BOX = vec3(8.0, 2.5, 8.0);
        void main() {
          vec3 p = position * BOX;
          float t = uTime;
          p.x += sin(t * (0.07 + 0.09 * aRnd.x) + aRnd.y * 6.283) * 0.35 + t * 0.012 * (aRnd.z - 0.5);
          p.z += cos(t * (0.06 + 0.08 * aRnd.z) + aRnd.x * 6.283) * 0.35;
          p.y += sin(t * (0.05 + 0.07 * aRnd.y) + aRnd.w * 6.283) * 0.2 - t * 0.008 * (0.4 + aRnd.w);
          vec3 c = vec3(uCam.x - BOX.x * 0.5, 0.12, uCam.z - BOX.z * 0.5);
          p = c + mod(p - c, BOX);
          vec3 d = p - uOrigin;
          float dist = length(d);
          float ca = dot(d / max(dist, 1e-3), uDir);
          float cone = smoothstep(uCos, mix(uCos, 1.0, 0.55), ca);
          float fall = smoothstep(0.3, 0.8, dist) * (1.0 - smoothstep(4.5, 7.0, dist)) / (1.0 + dist * dist * 0.06);
          float tw = 0.62 + 0.38 * sin(t * (0.6 + 2.2 * aRnd.y) + aRnd.x * 40.0);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float size = uPx * (0.0045 + 0.0075 * aRnd.w * aRnd.w) / max(-mv.z, 0.05);
          vA = cone * fall * uInt * tw * (0.45 + 0.55 * aRnd.z) * min(1.0, size * size * 0.25) / (1.0 + size * 0.22);
          gl_PointSize = clamp(size, 2.2, 5.0);
          gl_Position = vA > 0.002 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 uColor;
        varying float vA;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          float a = smoothstep(1.0, 0.15, r) * vA;
          gl_FragColor = vec4(uColor * a, 1.0);
        }`,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
      transparent: true,
      fog: false,
    });
    dust = new THREE.Points(geo, dustMat);
    dust.name = 'torch_dust';
    dust.frustumCulled = false;
    dust.renderOrder = 20;
    dust.visible = false;
    scene.add(dust);
  }

  function torchWanted() {
    return player.flashlight && player.hasFlashlight && (deadT <= 0 || deadIn > 0);   // deadIn: the stutter before it dies
  }

  function updateTorch(dt) {
    // forced outages
    if (deadIn > 0) { deadIn -= dt; if (deadIn <= 0) { deadIn = 0; } }
    if (deadT > 0 && deadIn <= 0) {
      deadT -= dt;
      if (deadT <= 0) { deadT = 0; if (player.flashlight && player.hasFlashlight) { reviveT = 0.45; flickerNext = 0; } }
    }
    const flick = flickerT > 0 || deadIn > 0 || reviveT > 0;
    if (flick) {
      if (flickerT > 0) flickerT -= dt;
      if (reviveT > 0) reviveT -= dt;
      flickerNext -= dt;
      if (flickerNext <= 0) {
        const soft = !!settings().reduceFlashes;
        const r = Math.random();
        if (soft) { flickerMul = 0.55 + 0.45 * r; flickerNext = 0.12 + Math.random() * 0.16; }
        else {
          flickerMul = r < 0.3 ? 0 : r < 0.5 ? 0.18 : r < 0.7 ? 0.55 : 1;
          flickerNext = flickerMul >= 0.5 ? 0.05 + Math.random() * 0.16 : 0.045 + Math.random() * 0.1;
          if (flickerMul === 0 && player.flashlight && Math.random() < 0.5) sfx('light_tick', { volume: 0.22, rate: 1.5 });
        }
      }
    } else flickerMul = 1;

    const want = torchWanted() ? flickerMul : 0;
    // a filament is not instant, but nearly
    torchLevel = damp(torchLevel, want, want > torchLevel ? 45 : 40, dt);
    if (torchLevel < 0.002 && want === 0) torchLevel = 0;
    player.torchLit = torchLevel > 0.05;

    if (!torch) return;
    // the hand: follows the view on a spring, sways with the stride, trembles a little when winded or afraid
    const fear = clamp01(fx.fear || 0);
    const runK = smoothstep(2.8, 4.4, speed);
    const sway = bobAmt * (1 + 1.7 * runK);
    const tremor = 1 + 2.2 * exertion + 2.5 * fear;
    const tYaw = player.yaw + Math.sin(stride * Math.PI) * 0.017 * sway +
      (Math.sin(clock * 0.93) * 0.0032 + Math.sin(clock * 2.31 + 1.3) * 0.0016) * tremor;
    const tPitch = player.pitch + kickPitch * 0.6 - Math.cos(stride * TAU) * 0.011 * sway +
      (Math.sin(clock * 1.13 + 2.1) * 0.0028 + Math.sin(clock * 2.9) * 0.0013) * tremor - fallAmt * 0.5;
    let left = dt;
    while (left > 1e-5) {
      const h = left > 1 / 90 ? 1 / 90 : left;
      left -= h;
      const K = 210, C = 21;
      rigYawV += (angleDelta(rigYaw, tYaw) * K - rigYawV * C) * h;
      rigPitchV += ((tPitch - rigPitch) * K - rigPitchV * C) * h;
      rigYaw += rigYawV * h;
      rigPitch += rigPitchV * h;
    }
    // never let the beam trail far behind a fast flick
    const ey = angleDelta(rigYaw, tYaw);
    if (Math.abs(ey) > 0.3) rigYaw = tYaw - Math.sign(ey) * 0.3;
    if (Math.abs(tPitch - rigPitch) > 0.3) rigPitch = tPitch - Math.sign(tPitch - rigPitch) * 0.3;

    // held low on the right; the beam converges on the middle of the view a few metres out
    const cy = Math.cos(player.yaw), sy = Math.sin(player.yaw);
    const down = lerp(0.2, 0.06, fallAmt);
    // (in the left hand while the right carries something, so the lamp never shines on the thing carried)
    // Never more than 0.17 m off the body's axis: with radius 0.30 the lamp stays clear of every wall.
    torchSide = damp(torchSide, item ? -1 : 1, 6, dt);
    const tx = torchSide > 0 ? 0.11 * torchSide : 0.16 * torchSide;
    torch.position.set(eye.x + cy * tx - sy * 0.04, eye.y - down, eye.z - sy * tx - cy * 0.04);
    const cp = Math.cos(rigPitch);
    v1.set(-Math.sin(rigYaw) * cp, Math.sin(rigPitch), -Math.cos(rigYaw) * cp);       // rig forward
    v2.copy(eye).addScaledVector(v1, 5.5);
    v2.y -= 0.26 * (1 - fallAmt);                                                     // a hand-held torch points a little low
    v2.sub(torch.position).normalize();                                              // aim
    torch.target.position.copy(torch.position).add(v2);
    // eyes adjust: right up against a wall the lamp would white the whole view out, so it reads dimmer there
    let adapt = 1;
    if (torchLevel > 0.01 && G.world && G.world.raycast) {
      const hit = G.world.raycast(torch.position, v2, 3.2, rayOpts);
      if (hit) adapt = clamp(Math.pow(Math.max(hit.dist, 0.05) / 3.2, 1.7), 0.05, 1);
    }
    torchAdapt = damp(torchAdapt, adapt, adapt < torchAdapt ? 7 : 3.5, dt);
    torch.intensity = PLAYER.torchCd * torchLevel * torchAdapt;

    if (dust) {
      const on = torchLevel > 0.01;
      if (dust.visible !== on) dust.visible = on;
      if (on) {
        const u = dustMat.uniforms;
        u.uCam.value.copy(eye);
        u.uOrigin.value.copy(torch.position);
        u.uDir.value.copy(v2);
        u.uInt.value = torchLevel * 2.7;
        u.uTime.value = clock;
        const r = G.renderer;
        if (r && r.domElement) u.uPx.value = r.domElement.height || 720;
      }
    }
  }

  function setFlashlight(on, opts) {
    on = !!on;
    const silent = !!(opts && opts.silent);
    if (on && !player.hasFlashlight) return false;
    if (on === player.flashlight) return on;
    player.flashlight = on;
    if (!silent) sfx('switch', { volume: 0.55, rate: on ? 1.25 : 1.1 });
    events.emit('flashlight', { on });
    return on;
  }

  /* ------------------------------------------------------------ held item */

  function buildHand() {
    hand = new THREE.Group();
    hand.name = 'held_item';
    hand.visible = false;
    cam.add(hand);
  }

  function restoreItem(it) {
    if (!it) return;
    const g = it.group, s = it.saved;
    if (g.parent !== hand) return;                // somebody already took it away: leave their transform alone
    hand.remove(g);
    g.position.copy(s.pos); g.quaternion.copy(s.quat); g.scale.copy(s.scale);
    if (s.parent) s.parent.add(g);                // back where it was picked up from, exactly as it was
  }

  /**
   * Carry a prop in the lower right of the view; null puts it away. Releasing is immediate: the group goes back
   * to its old parent with its old transform, so the caller can place it somewhere new on the very next line.
   */
  function holdItem(group) {
    if (!hand) buildHand();
    if (item && item.group === group) return;
    if (item) { restoreItem(item); item = null; }
    if (group && group.isObject3D) {
      const saved = { parent: group.parent, pos: group.position.clone(), quat: group.quaternion.clone(), scale: group.scale.clone() };
      // fit: nothing held is wider than a forearm
      group.updateWorldMatrix(true, true);
      const size = new THREE.Box3().setFromObject(group).getSize(new THREE.Vector3());
      const fit = Math.min(1, 0.27 / Math.max(size.x, size.z, 0.001));
      group.traverse((o) => { if (o.isMesh) o.castShadow = false; });   // it sits in front of the torch
      item = { group, saved, fit };
      hand.add(group);
      group.position.set(0, 0, 0);
      group.rotation.set(0, 0, 0);
      group.scale.copy(saved.scale).multiplyScalar(fit);
      group.visible = true;
      hand.visible = true;
      handRaise = 0;
      sfx('cloth', { volume: 0.25 });
    } else {
      hand.visible = false;
      handRaise = 0;
    }
  }

  /** What is carried is not to be seen: somebody asked for it, or you are dancing. Only our own holder goes dark; the story's group is not touched. */
  let carryOff = false;
  const dancing = () => !!(G.emotes && G.emotes.self);
  const handsFree = () => carryOff || dancing();
  function updateHand(dt, lookDX, lookDY) {
    if (!hand || !item) return;
    if (item.group.parent !== hand) { item = null; hand.visible = false; return; }   // taken out of our hand
    if (handsFree()) { hand.visible = false; handRaise = 0; return; }
    hand.visible = true;
    if (handRaise < 1) handRaise = Math.min(1, handRaise + dt / 0.32);

    // keep it out of walls: when something is right in front, the hands come down and in
    let near = 0;
    if (G.world && G.world.raycast) {
      const hit = G.world.raycast(eye, dir, 0.85, rayOpts);
      if (hit) near = 1 - smoothstep(0.42, 0.8, hit.dist);
    }
    handNear = damp(handNear, near, 10, dt);
    handSwayX = damp(handSwayX, clamp(lookDX * 0.9, -0.05, 0.05), 9, dt);
    handSwayY = damp(handSwayY, clamp(lookDY * 0.9, -0.04, 0.04), 9, dt);
    const e = handRaise * handRaise * (3 - 2 * handRaise);
    const runK = smoothstep(2.8, 4.4, speed);
    const bx = Math.sin(stride * Math.PI) * 0.012 * bobAmt * (1 + runK);
    const by = -Math.cos(stride * TAU) * 0.009 * bobAmt * (1 + 1.5 * runK);
    // lower right of the frame; further in on touch screens, where the corner belongs to the buttons
    const halfH = 0.56 * Math.tan(((cam.fov || 68) * Math.PI) / 360);
    const halfW = halfH * (cam.aspect || 1.6);
    const x = Math.min(halfW * (input.mode === 'touch' ? 0.28 : 0.4), 0.3);
    hand.position.set(
      x + bx + handSwayX - handNear * 0.05,
      -halfH * 0.84 + by + handSwayY - (1 - e) * 0.3 - handNear * 0.24 + Math.sin(breath * TAU) * 0.002,
      -0.56 + handNear * 0.14,
    );
    hand.rotation.set(0.16 + (1 - e) * 0.5 + handNear * 0.5 - by * 2, 0.2 - handSwayX * 2.5, -0.04 + bx * 3 + rollLean * 0.5);
    // real fingers: it sits in them
    if (vh && !vh.empty && vh.sockets && vh.group.visible) {
      const so = vh.sockets.R, flat = poseNow.R === 'tray', mug = /mug/.test((item.group.userData && item.group.userData.type) || '');
      hand.position.set(so.position.x + vh.group.position.x + (flat ? -0.115 : mug ? -0.05 : -0.008), so.position.y + vh.group.position.y + (flat ? 0.02 : -0.045) - (1 - e) * 0.2 - handNear * 0.1, so.position.z + (flat ? -0.05 : -0.012) + handNear * 0.08);
      hand.rotation.set(0.12 + (1 - e) * 0.4 - by * 2, 0.15 - handSwayX * 2, bx * 2);
    }
  }

  /* ---------------------------------------------------------- the two hands */

  let vhTorch = null;
  function buildViewHands() {
    try { vh = makeViewHands({}); } catch (err) { vh = null; return; }
    if (!vh || !vh.group) { vh = null; return; }
    vh.group.visible = false;
    cam.add(vh.group);
    if (!vh.sockets) return;
    // the torch itself: black rubber, a steel collar, a lens
    vhTorch = new THREE.Group();
    const tube = (r0, r1, len, z, m) => { const g = new THREE.CylinderGeometry(r0, r1, len, 14, 1); g.rotateX(-Math.PI / 2); g.translate(0, 0, z); const q = new THREE.Mesh(g, m); q.castShadow = false; vhTorch.add(q); };
    tube(0.0145, 0.0135, 0.125, 0.012, texMat('black'));
    tube(0.021, 0.0155, 0.032, -0.064, texMat('black'));
    tube(0.0218, 0.0218, 0.007, -0.082, texMat('steel'));
    vhTorch.visible = false;
    vh.group.add(vhTorch);
  }
  /** Carried things by prop type → the pose of the hand that holds them. */
  const CARRY = { blue_tray: 'tray', cup_lidded: 'cup', mug: 'cup', tea_mug: 'cup' };
  function poseFor(side) {
    const o = poseSet[side];
    if (o) { if (o.until > 0 && clock > o.until) poseSet[side] = null; else return o.name; }
    if (fallen) return 'none';
    // whatever is carried is in the right hand; the torch is in the right too, unless that one is taken
    const lit = player.flashlight && player.hasFlashlight && !(spot && spot.slats);
    const has = item && !handsFree();
    if (side === 'R') return has ? CARRY[item.group.userData && item.group.userData.type] || 'cup' : lit ? 'torch' : 'none';
    if (lit && has) return 'torch';
    if (lastHold != null && lastHold > 0) return 'reach';
    if (pressT > 0) return 'press';
    return 'none';
  }
  function updateViewHands(dt) {
    if (pressT > 0) pressT -= dt;
    if (!vh) return;
    const real = !vh.empty;
    player.hands.real = real;
    const show = real && G.state !== 'menu' && G.state !== 'ending' && !(G.view && G.view.away);
    if (vh.group.visible !== show) vh.group.visible = show;
    if (!real) { try { vh.update(dt); } catch (err) { /* the arms put themselves on when their file is in */ } return; }
    for (const side of ['L', 'R']) {
      const want = poseFor(side);
      if (want !== poseNow[side]) { poseNow[side] = want; try { vh.setPose(side, want, want === 'press' ? 0.08 : 0.2); } catch (err) { /* rig's problem */ } }
    }
    if (vhTorch) {
      const T = poseNow.R === 'torch' ? 'R' : poseNow.L === 'torch' ? 'L' : null;
      vhTorch.visible = !!T;
      if (T) { const so = vh.sockets[T]; vhTorch.position.set(so.position.x, so.position.y + 0.004, so.position.z - 0.02); vhTorch.rotation.set(0.10, (T === 'R' ? 0.10 : -0.10), 0); }
    }
    if (sleeveOn !== sleeveHex) { sleeveOn = sleeveHex; if (sleeveHex != null) try { vh.setSleeve(sleeveHex); } catch (err) { /* same */ } }
    try {
      vh.setTremble(clamp01(Math.max(trembleSet, holdingBreath ? 0.6 : 0, exertion * 0.5, ((fx.fear || 0) - 0.5) * 0.8)));
      vh.setBlood(bloodSet);
      vh.update(dt);
    } catch (err) { /* same */ }
    // the stride and the breath move them a little; a turn leaves them half a beat behind
    const runK = smoothstep(2.8, 4.4, speed);
    const on = settings().headBob !== false ? 1 : 0.25;
    vh.group.position.set(
      Math.sin(stride * Math.PI) * 0.010 * bobAmt * (1 + runK) * on + clamp(lookAX * 0.6, -0.03, 0.03),
      (-Math.cos(stride * TAU) * 0.008 * bobAmt * (1 + 1.5 * runK) + Math.sin(breath * TAU) * 0.0025 * (1 + 2 * exertion)) * on,
      0);
  }

  /**
   * He is right outside and you are in a locker: you stop breathing. It comes back when he has gone past.
   */
  function updateHeldBreath() {
    const ch = player.hidden && G.actors && G.actors.chaser ? G.actors.chaser() : null;
    const d = ch ? Math.hypot(ch.pos.x - player.pos.x, ch.pos.z - player.pos.z) : 99;
    if (!holdingBreath && ch && d < 3.4) {
      holdingBreath = true;
      if (breathLoop) { try { breathLoop.stop(0.15); } catch (err) { /* gone */ } breathLoop = null; breathVol = 0; }
      sfxOr('breath_hold', 'gasp', { volume: 0.4 }, { volume: 0.18, rate: 1.2 });
    } else if (holdingBreath && (!ch || d > 4.8)) {
      holdingBreath = false;
      sfxOr('breath_out', 'gasp', { volume: 0.5 }, { volume: 0.25, rate: 0.8 });
      exertion = Math.max(exertion, 0.45);
    }
  }

  /** A foot catches. Nothing is taken from the player but a step's worth of speed. */
  function stumble(k = 1) {
    if (player.frozen || spot || fallen) return;
    const soft = settings().headBob === false ? 0.3 : 1;
    player.vel.multiplyScalar(1 - 0.4 * clamp01(k));
    cameraKick(-0.04 * k * soft, 0.5);
    sfx('step_run', { volume: 0.9 });
    sfx('cloth', { volume: 0.5 });
    poseSet.L = { name: 'wall_palm', until: clock + 0.55, own: true };
    buzz(25);
  }

  /** Shoulder first into a wall or a door that will not give. */
  function bump(v) {
    if (bumpCool > 0 || v < 3.2) return;
    bumpCool = 1.4;
    const soft = settings().headBob === false ? 0.3 : 1;
    cameraKick(0.028 * soft, 0.35);
    sfx('thud', { volume: 0.32, rate: 1.25 });
    sfx('cloth', { volume: 0.45 });
    poseSet.L = { name: 'wall_palm', until: clock + 0.7, own: true };
    buzz(20);
  }

  /* ------------------------------------------------------------- stamina */

  function updateStamina(dt, isRunning) {
    if (isRunning) {
      sinceRun = 0;
      player.stamina = Math.max(0, player.stamina - dt / PLAYER.staminaRun);
      if (player.stamina <= 0 && !exhausted) {
        exhausted = true;
        sfx('gasp', { volume: 0.35 });
        stumble(0.7);
      }
    } else {
      sinceRun += dt;
      if (sinceRun >= PLAYER.staminaPause && player.stamina < 1) {
        player.stamina = Math.min(1, player.stamina + dt / (PLAYER.staminaRefill - PLAYER.staminaPause));
      }
      if (exhausted && player.stamina >= PLAYER.staminaResume) exhausted = false;
    }
    // how winded we sound: follows the missing stamina, a little slow to settle
    const want = clamp01((1 - player.stamina) * 1.2);
    exertion = damp(exertion, want, want > exertion ? 1.6 : 0.9, dt);

    const vol = holdingBreath ? 0 : smoothstep(0.22, 0.9, exertion) * 0.6;
    if (vol > 0.02 && !breathLoop) {
      try { breathLoop = loop('breath', { volume: vol, rate: 2.4 }); } catch (err) { breathLoop = null; }
      breathVol = vol; breathSetAt = clock;
    } else if (breathLoop) {
      if (vol < 0.01) {
        try { breathLoop.stop(0.8); } catch (err) { /* gone */ }
        breathLoop = null; breathVol = 0;
      } else if (clock - breathSetAt > 0.15) {
        breathSetAt = clock;
        if (Math.abs(vol - breathVol) > 0.015) {
          breathVol = vol;
          try { breathLoop.setVolume(vol, 0.3); breathLoop.setRate(2.4 + 1.8 * exertion); } catch (err) { /* gone */ }
        }
      }
    }
    const h = hud();
    if (h && h.setStamina) h.setStamina(player.stamina);
  }

  /* ------------------------------------------------------------ movement */

  function emitStep(run, soft) {
    stepPos.copy(player.pos);
    stepEvt.run = run;
    events.emit('step', stepEvt);
    const slow = clamp01(speed / PLAYER.walk);
    footstep('player', { pos: player.pos, foot: Math.floor(stride) & 1 ? 'R' : 'L', gait: run ? 'run' : 'walk', volume: run ? 0.86 : soft ? 0.3 : 0.4 + 0.22 * slow });
  }

  function approachVel(tx, tz, rate, dt) {
    const dx = tx - player.vel.x, dz = tz - player.vel.z;
    const len = Math.hypot(dx, dz), step = rate * dt;
    if (len <= step || len < 1e-6) { player.vel.x = tx; player.vel.z = tz; } else {
      player.vel.x += (dx / len) * step; player.vel.z += (dz / len) * step;
    }
  }

  function integrate(dt) {
    const W = G.world;
    const ox = player.pos.x, oz = player.pos.z;
    const dx = player.vel.x * dt, dz = player.vel.z * dt;
    if (dx !== 0 || dz !== 0) {
      if (W && W.moveCircle) {
        W.moveCircle(ox, oz, dx, dz, PLAYER.radius, moveOut);
        player.pos.x = moveOut.x; player.pos.z = moveOut.z;
        if (moveOut.hit) {
          // keep only what slides along the wall, so letting go does not "unstick" with stored speed
          const nx = moveOut.nx || 0, nz = moveOut.nz || 0;
          if (nx !== 0 || nz !== 0) {
            const vn = player.vel.x * nx + player.vel.z * nz;
            if (vn < -3.2) bump(-vn);
            if (vn < 0) { player.vel.x -= nx * vn; player.vel.z -= nz * vn; }
          } else {
            player.vel.x = (player.pos.x - ox) / dt; player.vel.z = (player.pos.z - oz) / dt;
          }
        }
      } else { player.pos.x += dx; player.pos.z += dz; }
    }
    speed = Math.hypot(player.pos.x - ox, player.pos.z - oz) / dt;
    if (speed > 0.3) lastMoveAt = clock;
  }

  function updateMove(dt) {
    let mx = 0, my = 0, wantRun = false;
    const free = !player.frozen && !spot && !fallen && !fall && !glide.active;
    const go = dancing() ? G.emotes.pace || 0 : 1, ride = go > 0 && dancing();      // (an emote that goes along: emotes.js says how fast just now; the others stand, and a key still held from before stops you)
    if (free && go > 0) { mx = input.moveX || 0; my = input.moveY || 0; wantRun = !ride && !!input.run; }
    let mag = Math.hypot(mx, my);
    if (mag > 1) { mx /= mag; my /= mag; mag = 1; }

    running = wantRun && player.canRun !== false && !exhausted && mag > 0.5 && my > 0.25 * mag;
    let top = running ? PLAYER.run * Math.max(mag, 0.92) : PLAYER.walk * mag;
    if (ride) top *= go;                                                      // (it turns to where it goes: no way is backwards)
    else if (mag > 0.001) {
      const back = Math.max(0, -my) / mag, side = Math.abs(mx) / mag;
      top *= 1 - (1 - PLAYER.backMul) * back * back - (1 - PLAYER.strafeMul) * side * side * (my >= 0 ? 1 : 0);
    }
    top *= (player.speedMul == null ? 1 : Math.max(0, player.speedMul)) * (exhausted ? PLAYER.exhaustedMul : 1);

    const sy = Math.sin(player.yaw), cy = Math.cos(player.yaw);
    let tx = 0, tz = 0;
    if (mag > 0.001) {
      const wx = (cy * mx - sy * my) / mag, wz = (-sy * mx - cy * my) / mag;
      tx = wx * top; tz = wz * top;
    }
    wishX = tx; wishZ = tz;
    approachVel(tx, tz, (mag > 0.001 ? (running ? PLAYER.runAccel : PLAYER.accel) : PLAYER.friction) * (ride ? 0.6 : 1), dt);
    integrate(dt);
    const reallyRunning = running && speed > PLAYER.walk * 0.6;
    updateStamina(dt, reallyRunning);
    player.running = reallyRunning;
  }

  /* ---------------------------------------------------------- scripted walk */

  function pathAhead(w, dist, out) {
    // the point `dist` metres further along the path than the body
    let px = player.pos.x, pz = player.pos.z, left = dist;
    for (let i = w.i; i < w.path.length; i++) {
      const p = w.path[i];
      const d = Math.hypot(p.x - px, p.z - pz);
      if (d >= left) { const k = left / Math.max(d, 1e-6); out.x = px + (p.x - px) * k; out.z = pz + (p.z - pz) * k; return out; }
      left -= d; px = p.x; pz = p.z;
    }
    out.x = px; out.z = pz;
    return out;
  }
  const ahead = { x: 0, z: 0 };

  function planWalk(w) {
    const from = { x: player.pos.x, z: player.pos.z };
    let path = null;
    const nav = G.nav;
    if (nav && nav.findPath) {
      try { path = nav.findPath(from, w.to); } catch (err) { path = null; }
      if (!path && nav.findPath) { try { path = nav.findPath(from, w.to, { allowLocked: true }); } catch (err) { path = null; } }
    }
    if (!path || path.length < 1) path = [from, { x: w.to.x, z: w.to.z }];
    w.path = path;
    w.i = path.length > 1 ? 1 : 0;
    w.stuckT = 0; w.sx = player.pos.x; w.sz = player.pos.z;
    if (!(w.budget > 0)) {
      let len = 0;
      for (let i = 1; i < path.length; i++) len += Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z);
      const mul = player.speedMul == null ? 1 : Math.max(0.2, player.speedMul);
      w.budget = (len / Math.max(0.2, w.speed * mul)) * 3 + 10;
    }
  }

  function endWalk(ok) {
    const w = walk;
    if (!w) return;
    walk = null;
    player.walking = false;
    if (w.resolve) w.resolve(!!ok);
  }

  function updateWalk(dt) {
    const w = walk;
    running = false; player.running = false;
    const last = w.path[w.path.length - 1];
    let p = w.path[w.i];
    let d = Math.hypot(p.x - player.pos.x, p.z - player.pos.z);
    while (w.i < w.path.length - 1 && d < 0.14) { w.i++; p = w.path[w.i]; d = Math.hypot(p.x - player.pos.x, p.z - player.pos.z); }
    const dEnd = Math.hypot(last.x - player.pos.x, last.z - player.pos.z);
    const atEnd = w.i === w.path.length - 1;

    if (atEnd && d < 0.05) {
      player.vel.set(0, 0, 0);
      // settle onto the final facing before letting the script go on
      if (w.yaw != null && Math.abs(angleDelta(player.yaw, w.yaw)) > 0.03 && w.settle < 1.2 && !track && !forced) {
        w.settle += dt;
        player.yaw = dampAngle(player.yaw, w.yaw, 6, dt);
        player.pitch = damp(player.pitch, 0, 5, dt);
        speed = 0;
        return;
      }
      endWalk(true);
      return;
    }

    const sp = w.speed * (player.speedMul == null ? 1 : Math.max(0.2, player.speedMul)) * clamp(dEnd / 0.55, 0.22, 1);
    const k = d > 1e-5 ? 1 / d : 0;
    wishX = (p.x - player.pos.x) * k * sp; wishZ = (p.z - player.pos.z) * k * sp;
    approachVel(wishX, wishZ, 6.5, dt);
    // do not overshoot the last point
    if (atEnd && Math.hypot(player.vel.x, player.vel.z) * dt > d) { player.vel.x = (p.x - player.pos.x) / dt; player.vel.z = (p.z - player.pos.z) / dt; }
    integrate(dt);
    autoOpen(dt, true);

    // the view follows the way we are going (unless a script or the player is steering it)
    if (!forced && !track) {
      pathAhead(w, 1.5, ahead);
      let want = Math.atan2(-(ahead.x - player.pos.x), -(ahead.z - player.pos.z));
      let rate = player.frozen ? 3.4 : 2.2;
      if (w.yaw != null && dEnd < 1.0) { want = w.yaw; rate = 4.5; } else if (dEnd < 0.3) rate = 0;
      if (!player.frozen && clock - lastTurnAt < 0.7) rate = 0;      // the player is looking around: let them
      if (rate > 0) {
        player.yaw = dampAngle(player.yaw, want, rate, dt);
        player.pitch = damp(player.pitch, -0.03, 2, dt);
      }
    }

    // stuck? (a door still swinging, an NPC in the way, a bad path) — try again a few times, then give up
    // honestly (false) so the script can cut instead of hanging
    w.stuckT += dt; w.elapsed += dt;
    if (w.stuckT > 1.1) {
      const moved = Math.hypot(player.pos.x - w.sx, player.pos.z - w.sz);
      if (moved < 0.08) {
        if (++w.tries > 3) { player.vel.set(0, 0, 0); endWalk(false); return; }
        planWalk(w);
      } else { w.tries = 0; w.stuckT = 0; w.sx = player.pos.x; w.sz = player.pos.z; }
    }
    if (w.elapsed > w.budget) { player.vel.set(0, 0, 0); endWalk(false); return; }
    updateStamina(dt, false);
  }

  function walkTo(target, opts) {
    const to = resolvePoint(target);
    if (walk) endWalk(false);
    if (!to) return Promise.resolve(false);
    if (spot) leaveSpot(false);
    const o = typeof opts === 'number' ? { speed: opts } : opts || {};
    return new Promise((resolve) => {
      walk = {
        to, speed: o.speed > 0 ? o.speed : 1.3,
        yaw: typeof o.yaw === 'number' ? o.yaw : typeof target === 'string' && o.yaw !== null ? to.yaw : null,
        path: null, i: 0, stuckT: 0, sx: 0, sz: 0, tries: 0, settle: 0, elapsed: 0, budget: 0, resolve,
      };
      player.walking = true;
      planWalk(walk);
    });
  }

  /* ------------------------------------------------------------ auto doors */

  function autoOpen(dt, force) {
    if (!force && !player.autoOpenDoors) return;
    doorT -= dt;
    if (doorT > 0) return;
    doorT = 0.07;
    const doors = G.level && G.level.doors;
    if (!doors || !doors.values) return;
    // where the player is trying to go, not where they got to: pressed against a shut door there is no speed left
    const sp = Math.hypot(wishX, wishZ);
    if (sp < 0.3) return;
    const reach = 1.25 + 0.4 * sp;
    for (const d of doors.values()) {
      if (!d || d.isOpen || d.locked || d.exterior || !d.pos || !d.open || d.kind === 'elevator' || d.onPlayerUse) continue;
      const dx = d.pos.x - player.pos.x, dz = d.pos.z - player.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > reach) continue;
      if (dist > 0.4 && (dx * wishX + dz * wishZ) / (dist * sp) < 0.35) continue;
      const cool = doorCool.get(d) || -1e9;
      if (clock - cool < 0.6) continue;
      if (typeof d.canPlayerOpen === 'function') {
        let r = false;
        try { r = d.canPlayerOpen(d); } catch (err) { r = false; }
        if (r !== true) continue;                 // false or a refusal string, exactly as level.js reads it
      }
      doorCool.set(d, clock);
      try { d.open('player', { speed: 1.8 }); } catch (err) { /* level's problem */ }
    }
  }

  /* ----------------------------------------------------- seats / hide spots */

  function spotLimits(s, out) {
    const l = s.lookLimit;
    if (typeof l === 'number') { out.yaw = l; out.pitch = Math.min(0.6, l); } else {
      out.yaw = l && typeof l.yaw === 'number' ? l.yaw : 1.2;
      out.pitch = l && typeof l.pitch === 'number' ? l.pitch : 0.6;
    }
    return out;
  }
  const lim = { yaw: 1.2, pitch: 0.6 };

  function spotCanExit(s) {
    const c = s.canExit;
    if (typeof c === 'function') { try { return !!c(s); } catch (err) { return true; } }
    return c === undefined ? true : !!c;
  }

  function spotExitPrompt(s) {
    const p = s.exitPrompt;
    if (typeof p === 'function') return p(s);
    if (typeof p === 'string') return p;
    return spotHides ? 'Come out' : 'Stand up';
  }

  function startGlide(seconds) {
    glide.from.copy(G.view && G.view.away ? eye : cam.position);          // (the camera may be behind you: view.js)
    glide.t = 0;
    glide.dur = Math.max(0.05, seconds);
    glide.active = true;
  }

  function enterSpot(s, viaSit) {
    if (!s || !s.pos) return false;
    if (spot === s) return true;
    // co-op: never into a hide spot someone else is in (the prompt already says so; this is the last word)
    if ((typeof s.hides === 'boolean' ? s.hides : !viaSit) && hideTaken(s.pos, s.takenR)) return false;
    if (walk) endWalk(false);
    if (spot) leaveSpot(false, true);
    spotReturn = { x: player.pos.x, y: player.pos.y, z: player.pos.z };
    spot = s;
    const far = Math.hypot(s.pos.x - player.pos.x, s.pos.z - player.pos.z);
    player.pos.set(s.pos.x, s.pos.y || 0, s.pos.z);
    player.vel.set(0, 0, 0);
    speed = 0;
    startGlide(far > 3.5 ? 0.05 : clamp(0.45 + far * 0.2, 0.5, 0.95));
    // turn to face the spot's way while moving into it
    const yawTo = typeof s.yaw === 'number' ? s.yaw : player.yaw;
    startForced(null, yawTo, typeof s.pitch === 'number' ? s.pitch : 0, glide.dur, null);
    // a seat is not a hiding place: only enterHide() (or spot.hides) makes the player count as hidden
    spotHides = typeof s.hides === 'boolean' ? s.hides : !viaSit;
    player.seated = true;
    player.seat = s;
    player.hidden = spotHides;
    player.hideSpot = spotHides ? s : null;
    trackRoom(true);
    sfx('cloth', { volume: 0.45 });
    const h = hud();
    if (s.slats) {
      if (h && h.setSlats) h.setSlats(true);
      try { setMuffle(0.35, 0.5); } catch (err) { /* no audio */ }
    }
    if (spotHides) events.emit('hide', { hidden: true, spot: s });
    else events.emit('sit', { seated: true, spot: s });
    return true;
  }

  function leaveSpot(animate, silent) {
    const s = spot;
    if (!s) return false;
    spot = null;
    let ex = resolvePoint(s.exitTo) || spotReturn || { x: s.pos.x, y: 0, z: s.pos.z };
    const W = G.world;
    if (W && W.circleFree && !W.circleFree(ex.x, ex.z, PLAYER.radius)) {
      const alt = spotReturn && W.circleFree(spotReturn.x, spotReturn.z, PLAYER.radius) ? spotReturn
        : G.nav && G.nav.nearestFree ? G.nav.nearestFree(ex.x, ex.z) : null;
      if (alt) ex = alt;
    }
    player.pos.set(ex.x, ex.y || 0, ex.z);
    player.vel.set(0, 0, 0);
    if (forced && !forced.resolve) forced = null;
    if (animate) startGlide(0.5); else glide.active = false;
    player.hidden = false;
    player.hideSpot = null;
    player.seated = false;
    player.seat = null;
    trackRoom(true);
    const h = hud();
    if (s.slats) {
      if (h && h.setSlats) h.setSlats(false);
      try { setMuffle(0, 0.4); } catch (err) { /* no audio */ }
    }
    if (!silent) sfx('cloth', { volume: 0.4 });
    if (spotHides) events.emit('hide', { hidden: false, spot: s });
    else events.emit('sit', { seated: false, spot: s });
    return true;
  }

  /* ------------------------------------------------------- forced camera */

  function startForced(target, yaw, pitch, seconds, resolve) {
    if (forced && forced.resolve) forced.resolve(false);
    forced = { target, fromYaw: player.yaw, fromPitch: player.pitch, toYaw: yaw, toPitch: pitch, t: 0, dur: Math.max(0.001, seconds), resolve };
  }

  function lookAt(target, seconds = 0.6) {
    const p = aimPoint(target, v3);
    if (!p) return Promise.resolve(false);
    yawPitchTo(p, yp);
    const keep = target && target.isObject3D ? target : null;
    return new Promise((resolve) => startForced(keep, yp.yaw, yp.pitch, seconds, resolve));
  }

  function updateForced(dt) {
    const f = forced;
    if (f.target) {
      const p = aimPoint(f.target, v3);
      if (p) { yawPitchTo(p, yp); f.toYaw = yp.yaw; f.toPitch = yp.pitch; }
    }
    f.t += dt;
    const k = clamp01(f.t / f.dur);
    const e = k * k * k * (k * (k * 6 - 15) + 10);
    player.yaw = f.fromYaw + angleDelta(f.fromYaw, f.toYaw) * e;
    player.pitch = lerp(f.fromPitch, f.toPitch, e);
    if (k >= 1) {
      forced = null;
      if (f.resolve) f.resolve(true);
    }
  }

  function cameraKick(pitchRad, seconds = 0.4) {
    if (kick && kick.resolve) kick.resolve(false);
    return new Promise((resolve) => {
      kick = { amp: +pitchRad || 0, dur: Math.max(0.05, +seconds || 0.4), t: 0, roll: (Math.random() < 0.5 ? -1 : 1) * 0.22, resolve };
    });
  }

  function updateKick(dt) {
    if (!kick) { kickPitch = damp(kickPitch, 0, 14, dt); kickRoll = damp(kickRoll, 0, 14, dt); return; }
    kick.t += dt;
    const k = clamp01(kick.t / kick.dur);
    // snatched in the first sixth, then let go slowly
    const shape = k < 0.16 ? 1 - Math.pow(1 - k / 0.16, 3) : 1 - smoothstep(0.16, 1, k);
    kickPitch = kick.amp * shape;
    kickRoll = kick.amp * kick.roll * shape;
    if (k >= 1) { const r = kick.resolve; kick = null; if (r) r(true); }
  }

  function startFall(seconds, up) {
    if (fall && fall.resolve) fall.resolve(false);
    if (walk) endWalk(false);
    return new Promise((resolve) => {
      if (!up) fallSide = Math.random() < 0.5 ? -1 : 1;
      fall = { t: 0, dur: Math.max(0.1, +seconds || 1.6), up: !!up, hit: false, resolve };
      if (!up) { fallen = true; player.fallen = true; player.vel.set(0, 0, 0); }
    });
  }

  function updateFall(dt) {
    const f = fall;
    f.t += dt;
    const k = clamp01(f.t / f.dur);
    if (f.up) {
      const e = k * k * (3 - 2 * k);
      fallAmt = 1 - e;
      if (k >= 1) { fall = null; fallen = false; player.fallen = false; fallAmt = 0; f.resolve(true); }
      return;
    }
    // knees first (a short sag), then the floor comes up fast, one small bounce
    if (k < 0.28) fallAmt = 0.1 * smoothstep(0, 0.28, k);
    else if (k < 0.72) { const u = (k - 0.28) / 0.44; fallAmt = 0.1 + 0.9 * u * u; }
    else { const u = (k - 0.72) / 0.28; fallAmt = 1 - 0.07 * Math.sin(u * Math.PI) * (1 - u); }
    if (!f.hit && k >= 0.72) {
      f.hit = true;
      sfx('thud', { volume: 0.8 });
      try { screenShake(0.5, 0.35); } catch (err) { /* no renderer */ }
      buzz(60);
    }
    if (k >= 1) { fall = null; fallAmt = 1; f.resolve(true); }
  }

  /* ----------------------------------------------------------------- look */

  function updateLook(dt) {
    const lk = consumeLook();
    let dx = lk.dx || 0, dy = lk.dy || 0;
    const prevYaw = player.yaw;
    const can = !player.frozen && !forced && !fall && !fallen;
    let ax = 0, ay = 0;
    if (can) {
      const st = settings();
      const sens = PLAYER.lookRad * clamp(typeof st.sensitivity === 'number' ? st.sensitivity : 1, 0.05, 5);
      ax = dx * sens;
      ay = dy * sens * (st.invertY ? -1 : 1);
      if (input.mode === 'touch') {
        // a finger is a noisy pointer: spread each sample over a few frames
        lookPendX += ax; lookPendY += ay;
        const k = 1 - Math.exp(-PLAYER.touchSmooth * dt);
        ax = lookPendX * k; ay = lookPendY * k;
        lookPendX -= ax; lookPendY -= ay;
      } else if (lookPendX !== 0 || lookPendY !== 0) { ax += lookPendX; ay += lookPendY; lookPendX = lookPendY = 0; }
      if (ax !== 0 || ay !== 0) {
        if (spot) {
          // soft stops: the last fifth of the range resists
          spotLimits(spot, lim);
          const rel = angleDelta(typeof spot.yaw === 'number' ? spot.yaw : player.yaw, player.yaw);
          const outY = -ax * Math.sign(rel || 1) > 0 ? clamp01((lim.yaw - Math.abs(rel)) / Math.max(lim.yaw * 0.22, 1e-3)) : 1;
          const relP = player.pitch - (spot.pitch || 0);
          const outP = -ay * Math.sign(relP || 1) > 0 ? clamp01((lim.pitch - Math.abs(relP)) / Math.max(lim.pitch * 0.22, 1e-3)) : 1;
          ax *= outY; ay *= outP;
        }
        player.yaw -= ax;
        player.pitch -= ay;
        if (Math.abs(ax) > 0.0006 || Math.abs(ay) > 0.0006) lastTurnAt = clock;
      }
    } else { lookPendX = lookPendY = 0; }

    if (forced) updateForced(dt);
    if (track && !forced) {
      const p = aimPoint(track.target, v3);
      if (p) {
        yawPitchTo(p, yp);
        const l = 6 * track.strength;
        player.yaw = dampAngle(player.yaw, yp.yaw, l, dt);
        player.pitch = damp(player.pitch, yp.pitch, l, dt);
      }
    }
    if (spot && !forced) {
      spotLimits(spot, lim);
      const base = typeof spot.yaw === 'number' ? spot.yaw : player.yaw;
      const rel = clamp(angleDelta(base, player.yaw), -lim.yaw, lim.yaw);
      player.yaw = base + rel;
      const bp = spot.pitch || 0;
      player.pitch = clamp(player.pitch, bp - lim.pitch, bp + lim.pitch);
    }
    player.pitch = clamp(player.pitch, -PLAYER.pitchMax, PLAYER.pitchMax);
    wrapYaw();
    const dyaw = angleDelta(prevYaw, player.yaw);
    yawRate = damp(yawRate, dt > 0 ? dyaw / dt : 0, 12, dt);
    lookAX = ax; lookAY = ay;
  }

  /* --------------------------------------------------------------- camera */

  function updateBob(dt) {
    const moving = speed > 0.25 && !spot;
    if (moving) {
      stillFor = 0;
      const stepLen = 0.7 + 0.2 * speed;
      const before = Math.floor(stride);
      stride += (speed * dt) / stepLen;
      if (Math.floor(stride) !== before && !dancing()) emitStep(speed > 3.5, false);      // (a dance that goes along has its own steps, on the beat)
      if (stride > 1000) stride -= 1000;
    } else {
      stillFor += dt;
      if (stillFor > 0.14 && stride !== STEP_PHASE_REST) {
        // the trailing foot comes to rest
        const frac = stride - Math.floor(stride);
        if (frac > 0.45 && frac < 0.9 && bobAmt > 0.2 && !spot && !dancing()) emitStep(false, true);
        stride = STEP_PHASE_REST;
      }
    }
    const want = moving ? clamp(speed / PLAYER.walk, 0.25, 1.15) : 0;
    bobAmt = damp(bobAmt, want, want > bobAmt ? 9 : 7, dt);
    breath += dt * (0.2 + 0.75 * exertion);
    if (breath > 1) breath -= 1;
  }

  const LIE_X = new THREE.Vector3(1, 0, 0), LIE_Y = new THREE.Vector3(0, 1, 0), LIE_Z = new THREE.Vector3(0, 0, 1), _lq = new THREE.Quaternion();
  function composeCamera(dt) {
    const on = settings().headBob !== false;
    const runK = smoothstep(2.8, 4.4, speed);
    const A = on ? lerp(0.019, 0.04, runK) * bobAmt : 0;          // vertical: ±1.9 cm walking, ±4 cm sprinting
    const B = on ? lerp(0.012, 0.024, runK) * bobAmt : 0;         // side to side, half the cadence
    const bobY = -Math.cos(stride * TAU) * A;
    const bobX = Math.sin(stride * Math.PI) * B;
    const calm = on ? 1 : 0.3;
    const brY = Math.sin(breath * TAU) * 0.0045 * (1 + 2.4 * exertion) * calm;
    const brP = Math.sin(breath * TAU + 1.1) * 0.0022 * (1 + 3 * exertion) * calm;

    // lean: into a strafe, and a trace of it into a turn
    const sy = Math.sin(player.yaw), cy = Math.cos(player.yaw);
    const side = player.vel.x * cy - player.vel.z * sy;            // + = moving right
    const wantRoll = on ? clamp(-side / PLAYER.walk, -1.4, 1.4) * 0.016 + clamp(yawRate * 0.004, -0.012, 0.012) : 0;
    rollLean = damp(rollLean, wantRoll, 7, dt);

    if (spot && spot.lie) player.pos.set(spot.pos.x, spot.pos.y || 0, spot.pos.z);          // carried along (the ride)
    const eyeH = spot ? (typeof spot.eyeY === 'number' ? spot.eyeY : 1.2) : PLAYER.eye;
    const fa = fallAmt;
    const h = lerp(eyeH, 0.2, fa) + (bobY + brY) * (1 - fa);
    const lat = bobX * (1 - fa) + fallSide * 0.14 * fa;
    eye.set(player.pos.x + cy * lat, player.pos.y + h, player.pos.z - sy * lat);

    if (glide.active) {
      glide.t += dt / glide.dur;
      if (glide.t >= 1) { glide.t = 1; glide.active = false; } else {
        const e = glide.t * glide.t * (3 - 2 * glide.t);
        const dip = Math.sin(glide.t * Math.PI) * -0.05;         // the little duck of sitting down / standing up
        eye.set(lerp(glide.from.x, eye.x, e), lerp(glide.from.y, eye.y, e) + dip, lerp(glide.from.z, eye.z, e));
      }
    }

    const pitch = player.pitch + brP + kickPitch - Math.cos(stride * TAU + 0.7) * A * 0.1 + fa * 0.16 * (1 - Math.abs(player.pitch));
    const roll = rollLean - bobX * 0.3 + kickRoll + (spot && typeof spot.roll === 'number' ? spot.roll : 0) + fallSide * 1.22 * fa * fa;
    cam.position.copy(eye);
    cam.rotation.set(pitch, player.yaw, roll, 'YXZ');

    const cp = Math.cos(player.pitch);
    dir.set(-sy * cp, Math.sin(player.pitch), -cy * cp);
    if (spot && spot.lie) {
      // on your back: feet toward spot.yaw, the eyes spot.lie.pitch above the way the feet point; the head turns on the pillow
      const base = typeof spot.yaw === 'number' ? spot.yaw : player.yaw;
      cam.quaternion.setFromAxisAngle(LIE_Y, base)
        .multiply(_lq.setFromAxisAngle(LIE_X, (spot.lie.pitch || 0) + brP * 2 + kickPitch))
        .multiply(_lq.setFromAxisAngle(LIE_Y, angleDelta(base, player.yaw)))
        .multiply(_lq.setFromAxisAngle(LIE_X, player.pitch))
        .multiply(_lq.setFromAxisAngle(LIE_Z, (spot.lie.roll || 0) + kickRoll));
      dir.set(0, 0, -1).applyQuaternion(cam.quaternion);
    }

    // sprinting opens the view a touch (zoom, so nobody else's fov is disturbed)
    runFov = damp(runFov, on && player.running ? 1 : 0, player.running ? 2.5 : 4, dt);
    // a script can narrow the view for a moment (never while running: the way out must stay wide)
    focusNow = damp(focusNow, player.running ? 0 : clamp(+player.focus || 0, 0, 36), 2.4, dt);
    if (focusNow < 0.02) focusNow = 0;
    const half = ((cam.fov || 68) * Math.PI) / 360;
    const zoom = (1 - 0.04 * runFov) * (focusNow > 0 ? Math.tan(half) / Math.tan(half - (focusNow * Math.PI) / 360) : 1);
    if (Math.abs(cam.zoom - zoom) > 0.0004) { cam.zoom = zoom; cam.updateProjectionMatrix(); }
  }

  /* ---------------------------------------------------------- interaction */

  // co-op (CONTRACT5 §4 "Hiding"): one person per hide spot. Another player whose view is hidden within r of the
  // spot (0.8 m; a narrower spot.takenR / handle.hideR for a row of lockers 0.45 m apart) has it: the prompt reads
  // "Someone is already in there." and the spot does not open. Solo: never (G.players is [the local view]).
  function hideTaken(at, r = 0.8) {
    if (!at || !G.net || !G.net.duo || !Array.isArray(G.players)) return false;
    const a = typeof at === 'function' ? at() : at;
    if (!a || typeof a.x !== 'number') return false;
    return G.players.some((q, i) => i > 0 && q && q.local !== true && q.hidden && q.pos && Math.hypot(q.pos.x - a.x, q.pos.z - a.z) <= r);
  }

  function showPrompt(text, active, none) {
    text = text == null || text === '' ? null : String(text);
    if (text !== lastPrompt) {
      lastPrompt = text;
      const h = hud();
      if (h && h.setPrompt) h.setPrompt(text);
      try { setInteractLabel(text); } catch (err) { /* no touch ui */ }
    }
    const mode = none ? 'none' : active ? 'active' : 'dot';
    if (mode !== lastReticle) {
      lastReticle = mode;
      const h = hud();
      if (h && h.setReticle) h.setReticle(mode);
    }
  }

  function showHold(v, idle = false) {
    const key = idle && v ? -v : v;             // kept progress (looking, not holding) is drawn idle by the HUD
    if (key === lastHold) return;
    lastHold = key;
    const h = hud();
    if (!h) return;
    if (h.setHold) h.setHold(v, idle ? { idle: true } : undefined);
    else if (h.setHoldProgress) h.setHoldProgress(v);
  }

  const reach = { h: null, t: 0 };
  function updateInteract(dt) {
    const can = player.canInteract !== false && !player.frozen && !fallen && !fall && !walk && !glide.active;
    const down = can && held('interact');
    const press = can && pressed('interact');
    if (!down) holdLatch = false;
    if (!can) { showPrompt(null, false, player.frozen || fallen || !!fall); showHold(null); return; }

    let best = null, text = null, exit = false;
    // out of a dance everything within reach can be used, wherever it is: the press ends the dance, turns you to it, and counts
    const dance = dancing();
    if (!spot || spot.allowInteract) best = dance && !(speed > 0.6 && G.emotes.riding) ? findBest(eye, dir, { round: true }) : findBest(eye, dir);      // (on the way it is what you look at, as when you walk)
    if (dance && press && best && !(best.hideAt && hideTaken(best.hideAt, best.hideR))) {
      G.emotes.stop('use');
      if (!dancing()) { lookAt(interactablePos(best, v4), 0.2); reach.h = best; reach.t = clock + 0.45; }
    }
    if (reach.h) { if (clock > reach.t || !down) reach.h = null; else if (best !== reach.h && findBest(eye, dir, { only: reach.h })) best = reach.h; }
    if (best) text = promptOf(best);
    if (best && best.hideAt && hideTaken(best.hideAt, best.hideR)) {
      // co-op: that hide spot is someone else's right now
      showPrompt(TAKEN_TEXT, false, false);
      showHold(null);
      return;
    }
    else if (spot && spotCanExit(spot)) { exit = true; text = spotExitPrompt(spot); }
    showPrompt(text, !!best || exit, !!spot && !best && !exit);

    if (exit) {
      showHold(null);
      if (press) { holdLatch = true; leaveSpot(true); }
      return;
    }
    if (!best) {
      showHold(null);
      // duo: the button on nothing drops a ping where you look (remote.js; at most one per 2 s)
      if (press && !holdLatch && !spot && G.net && G.net.duo && G.remote && G.remote.ping) { holdLatch = true; G.remote.ping(); }
      return;
    }
    if (best.hold > 0) {
      if (down && !holdLatch) {
        const done = holdTick(best, dt);
        if (done) { holdLatch = true; showHold(null); buzz(18); } else showHold(best.progress);
      } else showHold(best.progress > 0 ? best.progress : null, true);
    } else {
      showHold(null);
      if (press && !holdLatch) { holdLatch = true; pressT = 0.35; trigger(best); }
    }
  }

  /* ---------------------------------------------------------------- sight */

  function losTo(p, dist, slack) {
    const W = G.world;
    if (!W || !W.raycast) return true;
    const len = dist - slack;
    if (len <= 0.05) return true;
    v2.set(p.x - eye.x, p.y - eye.y, p.z - eye.z).multiplyScalar(1 / dist);
    return !W.raycast(eye, v2, len, sightRayOpts);
  }

  /** Is this point in the picture the camera makes, while the camera is not in your head? */
  const onScreen = (p, maxDist) => !!(G.view && G.view.away && G.view.cameraSees && G.view.cameraSees(p, maxDist));

  function isLookingAt(target, maxAngle = 0.35, maxDist = 30, needLOS = true) {
    if (!target) return false;
    // asked this wide it means "would you see it": somebody is about to be moved there or away. The camera's picture counts, too
    if (maxAngle >= 0.8 && needLOS && aimPoint(target, v3) && onScreen(v3, maxDist)) return true;
    let slack = 0.3;
    if (target.isObject3D) {
      target.getWorldPosition(v3);
      const ud = target.userData || {};
      if (v3.y < 0.3) {
        // floor-standing thing: any height along it counts — take the one nearest the view ray
        const top = v3.y + (ud.collider && ud.collider.h ? ud.collider.h : typeof ud.height === 'number' ? ud.height : 1.75);
        const hd = Math.hypot(v3.x - eye.x, v3.z - eye.z);
        v3.y = clamp(eye.y + Math.tan(player.pitch) * hd, v3.y + 0.1, top);
      }
      if (ud.collider) slack = Math.max(0.3, Math.hypot(ud.collider.w || 0, ud.collider.d || 0) * 0.5 + 0.2);
    } else if (typeof target.x === 'number') v3.set(target.x, target.y || 0, target.z);
    else return false;
    const dx = v3.x - eye.x, dy = v3.y - eye.y, dz = v3.z - eye.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > maxDist) return false;
    if (dist > 0.2) {
      const dot = (dx * dir.x + dy * dir.y + dz * dir.z) / dist;
      if (dot < Math.cos(maxAngle)) return false;
    }
    return needLOS ? losTo(v3, dist, slack) : true;
  }

  function canSee(target, maxDist = 40) {
    const p = aimPoint(target, v3);
    if (!p) return false;
    const dx = p.x - eye.x, dy = p.y - eye.y, dz = p.z - eye.z;
    const dist = Math.hypot(dx, dy, dz);
    if (onScreen(p, maxDist)) return true;
    if (dist > maxDist) return false;
    if (dist > 0.3 && (dx * dir.x + dy * dir.y + dz * dir.z) / dist < 0.52) return false;   // ≈ ±59°: the edge of the frame
    return losTo(p, dist, 0.3);
  }

  /* --------------------------------------------------------------- public */

  function teleport(target, yaw) {
    const p = resolvePoint(target);
    if (!p) return false;
    if (walk) endWalk(false);
    if (spot) leaveSpot(false);
    if (forced) { const f = forced; forced = null; if (f.resolve) f.resolve(false); }
    if (fall) { const f = fall; fall = null; if (f.resolve) f.resolve(false); }
    fallen = false; player.fallen = false; fallAmt = 0;
    glide.active = false;
    player.pos.set(p.x, p.y || 0, p.z);
    player.vel.set(0, 0, 0);
    if (typeof yaw === 'number') player.yaw = yaw;
    else if (typeof p.yaw === 'number') player.yaw = p.yaw;
    player.pitch = 0;
    wrapYaw();
    speed = 0; player.speed = 0; player.running = false; bobAmt = 0; stride = STEP_PHASE_REST; rollLean = 0; yawRate = 0;
    lookPendX = lookPendY = 0;
    rigYaw = player.yaw; rigPitch = 0; rigYawV = rigPitchV = 0;
    trackRoom(true);
    composeCamera(0);
    updateTorch(0);
    try { if (lights && lights.snap) lights.snap(); } catch (err) { /* renderer not up */ }
    return true;
  }

  function reset() {
    if (walk) endWalk(false);
    if (spot) leaveSpot(false);
    if (forced) { const f = forced; forced = null; if (f.resolve) f.resolve(false); }
    if (fall) { const f = fall; fall = null; if (f.resolve) f.resolve(false); }
    if (kick) { const k = kick; kick = null; if (k.resolve) k.resolve(false); }
    track = null;
    fallen = false; player.fallen = false; fallAmt = 0;
    kickPitch = kickRoll = 0;
    player.stamina = 1; exhausted = false; exertion = 0; sinceRun = 1e9;
    player.frozen = false; player.canRun = true; player.canInteract = true; player.speedMul = 1;
    player.autoOpenDoors = false;
    flickerT = deadT = deadIn = reviveT = 0; flickerMul = 1;
    player.focus = 0; focusNow = 0; holdingBreath = false;
    poseSet.L = poseSet.R = null; trembleSet = 0; bloodSet = 0; sleeveHex = null;
    holdItem(null); carryOff = false; reach.h = null;
    if (breathLoop) { try { breathLoop.stop(0.2); } catch (err) { /* gone */ } breathLoop = null; }
    player.vel.set(0, 0, 0);
    lastPrompt = lastReticle = lastHold = undefined;
    showPrompt(null, false, false);
    showHold(null);
  }

  function update(dt) {
    if (!(dt > 0)) return;
    if (dt > 0.1) dt = 0.1;
    clock += dt;
    if (bumpCool > 0) bumpCool -= dt;

    updateLook(dt);
    updateKick(dt);
    if (fall) updateFall(dt);

    if (walk) updateWalk(dt);
    else {
      updateMove(dt);
      autoOpen(dt, false);
    }
    if (!spot) trackRoom(false);
    player.speed = speed;
    player.exhausted = exhausted;

    updateBob(dt);
    composeCamera(dt);
    updateTorch(dt);
    updateHand(dt, lookAX, lookAY);
    updateHeldBreath();
    updateInteract(dt);
    updateViewHands(dt);

    // F: the torch
    if (!player.frozen && !fallen && pressed('flashlight') && player.hasFlashlight) setFlashlight(!player.flashlight);
  }

  player = {
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    yaw: 0,
    pitch: 0,
    room: null,
    stamina: 1,
    flashlight: false,
    hasFlashlight: false,
    torchLit: false,
    frozen: false,
    canRun: true,
    canInteract: true,
    speedMul: 1,
    autoOpenDoors: false,
    hidden: false,
    hideSpot: null,
    seated: false,
    seat: null,
    fallen: false,
    walking: false,
    running: false,
    exhausted: false,
    speed: 0,
    eye,
    dir,
    radius: PLAYER.radius,
    focus: 0,
    stumble,
    hands: {
      real: false,
      pose(side, name, seconds = 0) { poseSet[side === 'R' ? 'R' : 'L'] = name ? { name, until: seconds > 0 ? clock + seconds : 0 } : null; },
      sleeve(hex) { sleeveHex = hex == null ? null : hex; },
      blood(k) { bloodSet = clamp01(+k || 0); },
      tremble(k) { trembleSet = clamp01(+k || 0); },
      get rig() { return vh; },
      /** Where a thing in this hand sits (an Object3D that moves with it), or null while there are no real hands. */
      socket(side) { return vh && !vh.empty && vh.sockets ? vh.sockets[side === 'R' ? 'R' : 'L'] : null; },
      get poses() { return { ...poseNow }; },
      /** The story has a hand of yours in a pose right now (view.js: that is seen from inside). */
      get scripted() { for (const s in poseSet) { const o = poseSet[s]; if (o && !o.own && !(o.until > 0 && clock > o.until)) return true; } return false; },
      /** Where the palm of that hand is in the world, while there are hands to see (else null). */
      at(side, out = new THREE.Vector3()) { const so = vh && !vh.empty && vh.sockets && vh.sockets[side]; return so ? so.getWorldPosition(out) : null; },
    },
    get torch() { return torch; },
    /** A prop is in your hands (the torch does not count); a prompt is on the screen. */
    get carrying() { return !!item; },
    get prompting() { return lastReticle === 'active'; },
    get led() { return forced ? 'turn' : track ? 'track' : ''; },
    hideCarried(on) { carryOff = !!on; },

    teleport,
    lookAt,
    lookTrack(target, strength = 1) {
      track = target ? { target, strength: clamp(+strength || 0, 0, 1) } : null;
      if (track && track.strength <= 0) track = null;
    },
    walkTo,
    stopWalk() { if (walk) { player.vel.set(0, 0, 0); endWalk(false); } },
    setFlashlight,
    /** The torch stutters for `seconds`, then steadies. */
    flickerFlashlight(seconds = 0.6) { flickerT = Math.max(flickerT, +seconds || 0); flickerNext = 0; },
    /** Forced outage: a short stutter, dark for `seconds` (Infinity = until killFlashlight(0)), then it catches again. */
    killFlashlight(seconds = 3) {
      seconds = +seconds;
      if (!(seconds > 0)) { deadIn = 0; if (deadT > 0) deadT = 0.0001; return; }
      deadT = seconds;
      deadIn = torchLevel > 0.05 ? 0.28 : 0;
      flickerNext = 0;
    },
    isLookingAt,
    canSee,
    enterHide(s) { return enterSpot(s, false); },
    /** Co-op: is another player hidden at this spot ({x, z}; r = 0.8 m)? Solo: false. */
    hideTaken(at, r) { return hideTaken(at, r); },
    TAKEN_TEXT,
    exitHide() { return leaveSpot(true); },
    sit(s) { return enterSpot(s, true); },
    stand() { return leaveSpot(true); },
    holdItem,
    cameraKick,
    fall(seconds = 1.6) { return startFall(seconds, false); },
    getUp(seconds = 1.4) { return fallen || fall ? startFall(seconds, true) : Promise.resolve(true); },
    movedRecently(seconds = 1) { return clock - lastMoveAt <= seconds; },
    turnedRecently(seconds = 1) { return clock - lastTurnAt <= seconds; },
    reset,
    update,
  };

  buildTorch();
  buildHand();
  buildViewHands();

  events.on('heartbeat', (e) => {
    const v = e && typeof e.volume === 'number' ? e.volume : 1;
    fx.pulse = Math.max(fx.pulse || 0, clamp01(0.35 + 0.65 * v));
    const dread = G.story && typeof G.story.dread === 'number' ? G.story.dread : 0;
    if (dread > 0.8 && G.isTouch && G.state === 'playing') buzz(14);
  });
  events.on('state', (e) => {
    if (!e) return;
    if (e.state === 'menu') {
      lastPrompt = lastReticle = lastHold = undefined;
      showPrompt(null, false, false);
      showHold(null);
      if (breathLoop) { try { breathLoop.stop(0.3); } catch (err) { /* gone */ } breathLoop = null; }
    }
  });

  composeCamera(0);
  G.player = player;
  return player;
}
