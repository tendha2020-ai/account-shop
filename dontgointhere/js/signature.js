// signature.js — "Made by TENDHA, Lala & Angelina".
// The makers' signature: a badge in the menus, a small mark during play, and framed
// portraits on the walls of the ward. Self-contained (brings its own CSS).

import { THREE, G, events } from './core.js';

export const MAKERS = [
  { id: 'tendha', name: 'TENDHA', img: 'assets/tendha.jpg' },
  { id: 'lala', name: 'Lala', img: 'assets/lala.jpg' },
  { id: 'angelina', name: 'Angelina', img: 'assets/angelina.jpg' },
];
export const SIGNATURE_TEXT = 'Made by TENDHA, Lala & Angelina';

const assetUrl = (rel) => new URL('../' + rel, import.meta.url).href;

/* --------------------------------------------------------------------- DOM */

const CSS = `
.sig { display: inline-flex; align-items: center; gap: .7em; font: 500 12px/1.2 ui-monospace, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace;
  letter-spacing: .18em; text-transform: uppercase; color: #aeb9ad; white-space: nowrap; }
.sig-faces { display: inline-flex; }
.sig-faces img { width: 2.6em; height: 2.6em; border-radius: 50%; object-fit: cover; display: block;
  border: 1px solid rgba(190, 215, 190, .55); box-shadow: 0 0 0 2px rgba(0, 0, 0, .65), 0 0 14px rgba(150, 255, 190, .12);
  filter: saturate(.82) contrast(1.04); background: #0a0d0b; }
.sig-faces img + img { margin-left: -.55em; }
.sig-text b { font-weight: 700; color: #e2ebdf; }
.sig-text small { display: block; font-size: .72em; letter-spacing: .3em; color: #6f7a70; margin-bottom: .25em; }

#sigDock { position: fixed; z-index: 60; pointer-events: none; transition: opacity .6s ease; opacity: 0;
  left: calc(env(safe-area-inset-left, 0px) + 22px); bottom: calc(env(safe-area-inset-bottom, 0px) + 18px); }
#sigDock.on { opacity: 1; }
#sigDock.mode-play { left: 50%; bottom: auto; top: calc(env(safe-area-inset-top, 0px) + 6px); transform: translateX(-50%); }
#sigDock.mode-play.on { opacity: .34; }
#sigDock.mode-play .sig { font-size: 8px; gap: .6em; transition: font-size .5s ease; }
#sigDock.mode-play .sig-text small { display: none; }
/* looking at the makers' portraits on a ward wall: their faint mark at the top reads clearly for a moment */
#sigDock.mode-play.on.look { opacity: .92; }
#sigDock.mode-play.look .sig { font-size: 10px; }
#sigDock.mode-play.look .sig-text small { display: block; }
#sigDock.mode-pause { left: 50%; transform: translateX(-50%); }
#sigDock.mode-end { left: 50%; transform: translateX(-50%); }
@media (max-height: 430px) { #sigDock .sig { font-size: 10px; } #sigDock.mode-play .sig { font-size: 7px; } #sigDock.mode-play.look .sig { font-size: 9px; } }
@media (max-width: 350px) { #sigDock .sig { font-size: 10px; } }
#boot .sig { margin-top: 18px; font-size: 11px; opacity: .9; }
`;

let cssDone = false;
function ensureCss() {
  if (cssDone || typeof document === 'undefined') return;
  cssDone = true;
  const st = document.createElement('style');
  st.textContent = CSS;
  document.head.appendChild(st);
}

/** A DOM badge: the three portraits and "Made by TENDHA, Lala & Angelina". */
export function signatureBadge() {
  ensureCss();
  const el = document.createElement('div');
  el.className = 'sig';
  el.setAttribute('aria-label', SIGNATURE_TEXT);
  const faces = document.createElement('span');
  faces.className = 'sig-faces';
  for (const m of MAKERS) {
    const img = document.createElement('img');
    img.src = assetUrl(m.img);
    img.alt = m.name;
    img.draggable = false;
    faces.appendChild(img);
  }
  const text = document.createElement('span');
  text.className = 'sig-text';
  text.innerHTML = '<small>Made by</small><b>TENDHA</b>, <b>Lala</b> &amp; <b>Angelina</b>';
  el.append(faces, text);
  return el;
}

/** Put the badge on the loading screen (call as early as possible). */
export function signBootScreen() {
  const boot = typeof document !== 'undefined' && document.getElementById('boot');
  if (boot && !boot.querySelector('.sig')) boot.appendChild(signatureBadge());
}

/**
 * The signature that follows the player through every screen: large in the menu,
 * under the pause panel and the endings, and a faint mark at the top while playing.
 */
export function mountSignature() {
  ensureCss();
  if (document.getElementById('sigDock')) return;
  const dock = document.createElement('div');
  dock.id = 'sigDock';
  dock.appendChild(signatureBadge());
  document.body.appendChild(dock);
  const apply = () => {
    const s = G.state;
    const mode = s === 'menu' ? 'menu' : s === 'paused' ? 'pause' : s === 'ending' ? 'end' : s === 'boot' ? 'off' : 'play';
    dock.className = (mode === 'off' ? '' : 'on ') + 'mode-' + mode + (mode === 'play' && looking ? ' look' : '');
  };
  dockApply = apply;
  events.on('state', apply);
  apply();
}

/* ------------------------------------------------------------------- world */

// Framed portraits of the makers, hung around the ward like the "our founders" pictures
// every old hospital has. { x, z, face } — the wall position and the direction the frame
// faces ('n' | 's' | 'e' | 'w'); y is the centre height.
export const WORLD_SIGNATURES = [
  { room: 'lift_lobby', x: 4.2, z: 17.13, face: 's', y: 1.62 },      // the first wall you see on Monday
  { room: 'staff_room', x: 0.13, z: 14.6, face: 'e', y: 1.62 },
  { room: 'corr_main', x: 16.6, z: 14.87, face: 'n', y: 1.62 },      // opposite the nurses' station
  { room: 'corr_south', x: 23.2, z: 21.13, face: 's', y: 1.62 },
  { room: 'day_room', x: 17.4, z: 20.87, face: 'n', y: 1.62 },
  { room: 'relatives_room', x: 34.13, z: 19.2, face: 'e', y: 1.62 },
  { room: 'service_lobby', x: 45.13, z: 18.3, face: 'e', y: 1.62 },
  { room: 'b_corridor', x: 108.5, z: 14.87, face: 'n', y: 1.62 },
];

const FACE_YAW = { s: 0, n: Math.PI, e: Math.PI / 2, w: -Math.PI / 2 };   // PlaneGeometry faces +z at yaw 0

// The brass plate: big engraved letters that fill it (they have to read from a few metres on a phone screen).
let plaqueTex = null;
function plaqueTexture() {
  if (plaqueTex) return plaqueTex;
  const W = 1662, H = 200;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#a08d58'); grad.addColorStop(0.5, '#7a6a3b'); grad.addColorStop(1, '#584a27');   // dull brass: the letters keep their contrast in the torch beam
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(30,24,8,.75)'; g.lineWidth = 7; g.strokeRect(9, 9, W - 18, H - 18);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const engrave = (text, y, font, spacing) => {
    g.font = font;
    try { g.letterSpacing = spacing; } catch { /* older canvas: no spacing */ }
    g.fillStyle = 'rgba(255,240,190,.35)'; g.fillText(text, W / 2 + 1.5, y + 2);   // the cut's lit lower edge
    g.fillStyle = '#17130a'; g.fillText(text, W / 2, y);
  };
  engrave('MADE BY', 52, '700 40px Georgia, "Times New Roman", serif', '14px');
  engrave('TENDHA, Lala & Angelina', 128, '700 88px Georgia, "Times New Roman", serif', '3px');
  plaqueTex = new THREE.CanvasTexture(c);
  plaqueTex.colorSpace = THREE.SRGBColorSpace;
  plaqueTex.anisotropy = 8;
  return plaqueTex;
}

let shared = null;
function sharedParts() {
  if (shared) return shared;
  const loader = new THREE.TextureLoader();
  const photo = (rel) => {
    const t = loader.load(assetUrl(rel));
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    // lit like everything else on the ward (no glow of their own): in a dark room you need the torch to see them
    return new THREE.MeshStandardMaterial({ map: t, roughness: 0.55, metalness: 0 });
  };
  shared = {
    frameGeo: new THREE.BoxGeometry(0.44, 0.44, 0.035),
    mountGeo: new THREE.PlaneGeometry(0.39, 0.39),
    photoGeo: new THREE.PlaneGeometry(0.33, 0.33),
    plaqueGeo: new THREE.PlaneGeometry(1.08, 0.13),
    frameMat: new THREE.MeshStandardMaterial({ color: 0x2a1c12, roughness: 0.6, metalness: 0.05 }),
    mountMat: new THREE.MeshStandardMaterial({ color: 0xd8d2bd, roughness: 0.95 }),
    plaqueMat: new THREE.MeshStandardMaterial({ map: plaqueTexture(), roughness: 0.45, metalness: 0.25 }),
    photos: { tendha: photo('assets/tendha.jpg'), lala: photo('assets/lala.jpg'), angelina: photo('assets/angelina.jpg') },
  };
  return shared;
}

/** One wall piece: the framed portraits side by side over a brass plate. Faces +z, centred on its origin. */
export function makeSignatureFrames() {
  const s = sharedParts();
  const group = new THREE.Group();
  group.name = 'signature_frames';
  MAKERS.forEach((m, i) => {
    const x = (i - (MAKERS.length - 1) / 2) * 0.49;
    const frame = new THREE.Mesh(s.frameGeo, s.frameMat);
    frame.position.set(x, 0, 0.0175);
    frame.rotation.z = [0.012, -0.008, -0.013][i] || 0;                 // hung a little crooked
    const mount = new THREE.Mesh(s.mountGeo, s.mountMat);
    mount.position.set(0, 0, 0.0185);
    const pic = new THREE.Mesh(s.photoGeo, s.photos[m.id]);
    pic.position.set(0, 0, 0.0195);
    frame.add(mount, pic);
    group.add(frame);
  });
  const plaque = new THREE.Mesh(s.plaqueGeo, s.plaqueMat);
  plaque.position.set(0, -0.325, 0.006);
  group.add(plaque);
  group.userData.dynamic = true;
  return group;
}

/** Hang the portraits around the built ward. Call once after buildLevel(). */
export function placeWorldSignatures() {
  const placed = [];
  for (const w of WORLD_SIGNATURES) {
    const g = makeSignatureFrames();
    g.position.set(w.x, w.y, w.z);
    g.rotation.y = FACE_YAW[w.face] ?? 0;
    const room = G.level && G.level.rooms && G.level.rooms.get ? G.level.rooms.get(w.room) : null;
    const parent = (room && room.group) || G.scene;
    if (!parent) continue;
    if (parent !== G.scene) {
      // room groups may be transformed; keep the frames at their world position
      parent.updateWorldMatrix(true, false);
      g.applyMatrix4(new THREE.Matrix4().copy(parent.matrixWorld).invert());
    }
    parent.add(g);
    G.level?.bakeStatic?.(g, w.room);        // perf: drawn by the room batch (7 draw calls → shared bins)
    placed.push(g);
  }
  startLookWatch();
  return placed;
}

/* Looking at a portrait (a few metres, in front of it, roughly centred on screen): the faint "Made by" mark at the top
   of the screen reads clearly — the plate itself is small on a phone. Checked 5 times a second; costs nothing else. */
let looking = false, dockApply = null, lookTimer = 0;
const lookCam = new THREE.Vector3(), lookFwd = new THREE.Vector3(), lookTo = new THREE.Vector3();
function lookingAtPortrait() {
  const cam = G.camera;
  if (!cam || G.state !== 'playing') return false;
  if (G.view) G.view.eye(lookCam, lookFwd); else { cam.getWorldPosition(lookCam); cam.getWorldDirection(lookFwd); }
  const here = G.level && G.level.cameraRoom;
  for (const w of WORLD_SIGNATURES) {
    lookTo.set(w.x - lookCam.x, w.y - 0.08 - lookCam.y, w.z - lookCam.z);
    const d = lookTo.length();
    if (d > 4.2 || d < 0.3) continue;
    if (here && here !== w.room && d > 2.2) continue;                  // not through a wall
    const yaw = FACE_YAW[w.face] ?? 0;
    if (-(lookTo.x * Math.sin(yaw) + lookTo.z * Math.cos(yaw)) < 0.35) continue;   // in front of the frames
    if (lookFwd.dot(lookTo) / d > 0.94) return true;
  }
  return false;
}
function startLookWatch() {
  if (lookTimer || typeof setInterval !== 'function') return;
  lookTimer = setInterval(() => {
    let on = false;
    try { on = lookingAtPortrait(); } catch { on = false; }
    if (on !== looking) { looking = on; if (dockApply) dockApply(); }
  }, 200);
}
