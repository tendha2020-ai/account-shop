// remote.js — playing together, the game side ("sync"). net.js moves messages; this file makes them the game.
//
// CONTRACT3 (duo) widened by CONTRACT5 (a ward of 2-4): every browser runs the whole night; a few small messages keep
// them together; the host decides. In solo every hook below is inert and the game takes exactly the paths it took
// before co-op existed.
//
// EXPORTS
//   initRemote() → remote (also G.remote). main.js calls it right after initNet(), BEFORE render.warmup(), because it
//                  reserves the partners' torch SpotLights in every mode (the light count must never change: a new
//                  light recompiles every shader) and builds the first avatar, its name tag and its fake beam (so the
//                  warmup compiles their programs).
//
// THE REMOTE OBJECT
//   remote.update(dt)          main loop (real time, every state): avatars, name tags, torches, the pending-use queue
//   remote.avatar              the first partner's avatar { character, light, tag, visible, … } (debug / old tests)
//   remote.avatars             every built avatar (debug / tests)
//   remote.players()           ctx.players: solo [G.player] (unchanged); co-op [localView, ...remoteViews] in slot
//                              order, each { local, id, name, slot, color, host, pos, yaw, pitch, room, torch, hidden,
//                              seated, seat, canSee(v, d), isLookingAt(v, angle, dist), teleport? (local only) }
//   remote.views()             the raw G.players views ([] in solo)
//   remote.mark(label, night)  story.js: the host passed a beat (broadcast); called only when not fast-forwarding
//   remote.ping()              player.js: the interact button on nothing, in co-op → a diamond where you look (1 / 2 s)
//   remote.pending             the pending-remote 'use' queue [{ id, at }] (debug)
//   remote.sendEnding(id, o)   story.js: an ending started here → everyone (with `by`, the starter's id)
//   remote.debug()             state for tests
//
// WHAT IS SENT (all guarded by G.net.duo, which means "co-op with 1-3 others"; net.send broadcasts to the ward)
//   use {id}         a story task interactable (ctx.tap, once: true → handle.share) completed locally → every other
//                    game fires the same id (interact.trigger(h, { remote: true }) never echoes). No enabled
//                    interactable with that id yet → queued until one appears (90 s, cleared at night start / stop).
//   door {id,action} the local player opened / closed a door (level.js door.open/close with by 'player') → the others
//                    apply it with by 'remote' and { from: the sender's position } (never re-sent).
//   mark {label, night, i}   host only: the host's script passed a beat. A guest that has not passed it 6 s later
//                    calls story.skipTo(label) (same night only; at most one catch-up per 8 s).
//   clock {m, night} host → all every 4 s: a guest's clock snaps to the host's when it is 2+ minutes off.
//   ending {id, variant, cause, line, called, catches, night, by}   whoever starts an ending tells the others, who
//                    run the same one (deduped by id in story.js).
//   fx {k:'ping', x, y, z}   the ping diamond, drawn in the sender's slot colour with their name.
//   pause {on}       the sender opened / closed the pause menu (toast with the sender's name).
//   npc / caught     (actors.js) the killer during the chase, host-authoritative.
//   Host-only messages (mark, clock, npc, caught) are taken only from net.hostId (old net: the one peer).
//
// AVATARS (CONTRACT5 §3). Up to 3, pooled, never disposed: avatar 0 is built at init (warmup compiles it), the others
// on 'peer:joined' (the lobby). Each is tied to one peer id while that peer is on the ward and wears the tunic of the
// peer's slot (cast.js casey / casey_1..3; the tunic material is the avatar's own, recoloured if a pooled avatar is
// handed to another slot — same program, no recompile). Interpolated by net.js 120 ms behind real time and smoothed
// once more here; walk / run / idle / sit from the stream; a small floating name in the slot colour (fixed size on
// screen) 2.2–12 m away when the partner is lit, lit by their own torch or close (never through walls: the tag is
// depth-tested and needs a clear line), only in free play; the avatar is hidden while hiding, while sharing a seat with
// someone, and whenever anyone is in Bed 9.
//
// TORCHES. Exactly PARTNER_SPOTS (2) SpotLights are reserved at init in every mode (intensity 0 when unused, noShadow,
// noSpill); they are never added, removed or hidden. With up to two lit partners each has a real light. With three,
// the two best (distance from the camera, −6 m on screen, −3 m for the current holder) hold the spots; the third shows
// a fake beam (an additive cone with fog and a small lens glow, built hidden at init). A swap fades over ~0.15 s.
//
// DRAW CALLS. A duo partner is the full character (~25 meshes). With 3-4 players (MERGE_FROM partners or more) each
// partner is drawn as one merged, vertex-coloured SkinnedMesh on the same bones (1 draw + 1 shadow draw), built
// hidden with the avatar so no program is compiled mid-night.

import { THREE, G, events, clamp, damp, angleDelta } from './core.js';
import { makeCastCharacter, CAST } from './cast.js';
import { makeHeldItem } from './characters.js';
import { getInteractable, listInteractables, trigger } from './interact.js';
import * as audio from './audio.js';
import { F as NF } from './net.js';
import * as NETM from './net.js';
import { EMOTES, tuneSeconds } from './emotedata.js';

const NAME_DIST = 12;
const NAME_NEAR = 2.2;          // m: closer than this the partner is plainly there — no label (fades in to NAME_NEAR + 0.8)
const NEAR_HIDE = 0.45;         // m from your camera: nearer than this a partner's body is not drawn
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
const TORCH_CD = 120;           // a partner's torch (a touch under the player's own 135 cd: it is not in your hand)
const MAX_PARTNERS = 3;         // a ward is at most 4
// CONTRACT5 §3: real partner spots, reserved at init in every mode. If the solo perf gate fails, set to 1 (3p then
// gets one real spot and one fake beam).
const PARTNER_SPOTS = 2;
const SPOT_FADE = 20;           // 1/s: a spot swap fades out and in again in about 0.15 s
const BEAM_LEN = 5;             // m: the fake beam
const BEAM_OPACITY = 0.09;
const MERGE_FROM = 2;           // partners on the ward (3-4 players): from this many on, each is drawn as one merged mesh
const FAR_DETAIL = 9.5;         // m (3-4 players): beyond this a partner's small detail meshes are not drawn
const DRAW_DIST = 36;           // m: a partner's body further off is not drawn (fog leaves < 10% of it; ~25 draw calls each)
const nowS = () => performance.now() / 1000;

// CONTRACT5 §2 (net.js exports SLOTS; this copy is used until / unless it does)
const SLOTS_FALLBACK = [
  { color: '#9fe0b4', tunic: 0x9fcdab, cast: 'casey' },
  { color: '#f2c46d', tunic: 0xd8c48f, cast: 'casey_1' },
  { color: '#8fc3ff', tunic: 0x9fb8d8, cast: 'casey_2' },
  { color: '#f29bc0', tunic: 0xd2a3b6, cast: 'casey_3' },
];
const SLOT_LIST = () => (Array.isArray(NETM.SLOTS) && NETM.SLOTS.length ? NETM.SLOTS : SLOTS_FALLBACK);
function slotInfo(s) {
  const L = SLOT_LIST();
  const i = clamp(Number.isFinite(+s) ? Math.round(+s) : 0, 0, L.length - 1);
  const o = L[i] || SLOTS_FALLBACK[i] || SLOTS_FALLBACK[0];
  // the avatar's tunic is the slot's cast colour (cast.js casey_1..3 are a step deeper than SLOTS.tunic so that they
  // still read as clothes in a torch beam); SLOTS.tunic only when the cast key is unknown
  const key = o.cast || (i > 0 ? 'casey_' + i : 'casey');
  const def = CAST && CAST[key];
  return { color: o.color, cast: key, tunic: def && def.scrubs != null ? def.scrubs : o.tunic };
}

/* -------------------------------------------------------------- ward helpers (old net.js and new alike) */

function peersOf(net) { return net ? (Array.isArray(net.peers) ? net.peers : (net.peer ? [net.peer] : [])) : []; }
function peerFrom(net, id) {
  if (!net || !id) return null;
  if (typeof net.peerById === 'function') { try { const p = net.peerById(id); if (p) return p; } catch { /* fall through */ } }
  return peersOf(net).find((p) => p && p.id === id) || null;
}
/** Is this message from the ward's host? (old net.js: a guest has one peer, the host) */
function fromHost(net, meta) {
  if (!net) return false;
  if (!meta || !meta.from) return true;                       // internal
  if (net.hostId) return meta.from === net.hostId;
  return !!net.isGuest && (!net.peer || meta.from === net.peer.id);
}
function senderName(net, meta) {
  const p = peerFrom(net, meta && meta.from);
  return (p && p.name) || (net && net.peer && net.peer.name) || 'Your partner';
}
/** A view's slot: view.slot, else (old net.js) the guest's only peer is the host (0) and the host's are 1, 2, 3. */
function viewSlot(v, i) {
  if (v && v.slot != null && Number.isFinite(+v.slot)) return +v.slot;
  if (v && v.host) return 0;
  return G.net && G.net.isGuest ? (i === 0 ? 0 : i + 1) : i + 1;
}
function mySlot() {
  const net = G.net;
  if (net && net.me && net.me.slot != null) return net.me.slot;
  return net && net.isGuest ? 1 : 0;
}

let remote = null;

export function initRemote() {
  if (remote) return remote;

  const _v = new THREE.Vector3(), _d = new THREE.Vector3(), _h = new THREE.Vector3(), _c = new THREE.Vector3();
  const _frustum = new THREE.Frustum(), _pm = new THREE.Matrix4();

  /* ---------------------------------------------------------- the torches */

  // reserved now, in every mode, and only ever dimmed (never added / removed / hidden)
  const spots = [];
  for (let i = 0; i < PARTNER_SPOTS; i++) {
    const light = new THREE.SpotLight(0xffe3bd, 0, 18, 0.5, 0.3, 2);
    light.name = i === 0 ? 'remote_torch' : 'remote_torch_' + (i + 1);
    light.userData.noShadow = true;          // render.js: only the local torch casts
    light.userData.noSpill = true;           // render.js: no ambient spill from a torch across the ward
    light.castShadow = false;
    if (G.scene) { G.scene.add(light); G.scene.add(light.target); }
    spots.push({ light, owner: null, next: null, w: 0 });
  }

  // the fake beam's shared look: an open cone, bright at the lens and gone by its far end (vertex colours × additive)
  let beamGeo = null, glowTex = null, beamTex = null;
  // the fake beam: three crossed quads along the torch axis with a soft wedge texture (narrow and bright at the lens,
  // wide and gone at the far end, soft at the sides), so it reads as haze from any side instead of a hard-edged cone
  function beamGeometry() {
    if (beamGeo) return beamGeo;
    const r = Math.tan(0.24) * BEAM_LEN;
    const pos = [], uv = [], idx = [];
    for (let k = 0; k < 3; k++) {
      const a = (k * Math.PI) / 3, cx = Math.cos(a) * r, cy = Math.sin(a) * r, b = k * 4;
      pos.push(-cx, -cy, 0, cx, cy, 0, cx, cy, BEAM_LEN, -cx, -cy, BEAM_LEN);
      uv.push(0, 0, 1, 0, 1, 1, 0, 1);
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeBoundingSphere();
    beamGeo = g;
    return g;
  }
  function beamTexture() {
    if (beamTex) return beamTex;
    const c = document.createElement('canvas');
    c.width = 32; c.height = 64;
    const g = c.getContext('2d'), img = g.createImageData(32, 64), d = img.data;
    for (let y = 0; y < 64; y++) for (let x = 0; x < 32; x++) {
      const v = y / 63, u = Math.abs(x / 31 - 0.5) * 2;           // v: 0 at the lens, 1 at the far end
      const half = 0.1 + 0.9 * v;
      const side = clamp(1 - u / half, 0, 1);
      const a = side * side * Math.pow(1 - v, 1.7);
      const o = (y * 32 + x) * 4;
      d[o] = 255; d[o + 1] = 240; d[o + 2] = 214; d[o + 3] = Math.round(255 * a);
    }
    g.putImageData(img, 0, 0);
    beamTex = new THREE.CanvasTexture(c);
    if ('colorSpace' in beamTex && THREE.SRGBColorSpace) beamTex.colorSpace = THREE.SRGBColorSpace;
    return beamTex;
  }
  function glowTexture() {
    if (glowTex) return glowTex;
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    gr.addColorStop(0, 'rgba(255,240,215,1)'); gr.addColorStop(0.35, 'rgba(255,228,190,0.45)'); gr.addColorStop(1, 'rgba(255,220,180,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 32, 32);
    glowTex = new THREE.CanvasTexture(c);
    if ('colorSpace' in glowTex && THREE.SRGBColorSpace) glowTex.colorSpace = THREE.SRGBColorSpace;
    return glowTex;
  }
  function makeBeam(i) {
    const grp = new THREE.Group();
    grp.name = 'remote_beam' + (i ? '_' + i : '');
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, map: beamTexture(), transparent: true, opacity: BEAM_OPACITY, blending: THREE.AdditiveBlending, depthWrite: false, fog: true, side: THREE.DoubleSide });
    mat.name = 'remote_beam';
    const cone = new THREE.Mesh(beamGeometry(), mat);
    cone.name = 'remote_beam_cone';
    cone.renderOrder = 4;
    cone.frustumCulled = true;
    const gmat = new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffffff, transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, fog: true, opacity: 0.9 });
    gmat.name = 'remote_glow';
    const glow = new THREE.Sprite(gmat);
    glow.name = 'remote_beam_glow';
    glow.scale.set(0.16, 0.16, 1);
    glow.renderOrder = 4;
    grp.add(cone, glow);
    grp.visible = false;
    if (G.scene) G.scene.add(grp);
    return { grp, cone, glow, mat, gmat };
  }

  /* ---------------------------------------------------------- the name tags */

  function drawTag(c, name, color) {
    const g = c.getContext('2d');
    g.clearRect(0, 0, 256, 64);
    g.font = '600 30px system-ui, -apple-system, "Segoe UI", sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const text = String(name || 'Partner').toUpperCase().slice(0, 12);
    // a faint dark plate so the name still reads against a lit ceiling panel; a dot of the slot colour on its left
    const tw = Math.min(244, g.measureText(text).width + 46);
    g.fillStyle = 'rgba(8, 14, 11, 0.46)';
    g.fillRect(128 - tw / 2, 14, tw, 40);
    g.fillStyle = color || '#d6eedc';
    g.beginPath(); g.arc(128 - tw / 2 + 14, 34, 5.5, 0, Math.PI * 2); g.fill();
    g.shadowColor = 'rgba(0,0,0,0.85)'; g.shadowBlur = 8;
    g.fillStyle = color || 'rgba(214, 238, 220, 0.92)';
    g.globalAlpha = 0.95;
    g.fillText(text, 128 + 9, 34);
    g.globalAlpha = 1;
  }
  function makeTag(i) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 64;
    drawTag(c, '', null);
    const tex = new THREE.CanvasTexture(c);
    if ('colorSpace' in tex && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    // fixed size on screen (sizeAttenuation off): a small label at any distance, never a wall of letters up close.
    // The scale is set every frame from the viewport (tagScale) so it reads the same on a phone and a monitor.
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: true, depthWrite: false, fog: true, sizeAttenuation: false });
    mat.name = 'remote_tag';
    const s = new THREE.Sprite(mat);
    s.scale.set(0.24, 0.06, 1);
    s.name = i ? 'remote_tag_' + i : 'remote_tag';
    s.renderOrder = 5;
    s.visible = false;
    s.userData.canvas = c;
    if (G.scene) G.scene.add(s);
    return s;
  }

  /* ---------------------------------------------------------- the avatars */

  let startEmote = null, emAsked = -1e9;     // emotes.js, once it is in: asked for in the lobby (friends stand still until then)
  const askEmotes = () => { const t = performance.now(); if (startEmote || !G.wantEmotes || t - emAsked < 5000) return; emAsked = t; G.wantEmotes().then((m) => { startEmote = (m && m.startEmote) || null; }); };
  events.on('net', () => { if (G.net && G.net.duo) askEmotes(); });
  const avatars = [];                      // pooled, index = build order; av.id = the peer it shows ('' = free)
  const mergedMats = {};                   // the merged bodies' shared material, by class (one program)
  let warmDepth = null, depthWarmed = false;
  function ownTunic(character, hex) {
    // the tunic material(s) of this character become its own (so a pooled avatar can be recoloured for another slot)
    const mats = [];
    if (!character || !character.group) return mats;
    const seen = new Map();
    character.group.traverse((o) => {
      if (!o.isMesh || !o.material || Array.isArray(o.material)) return;
      const m = o.material;
      if (!m.color || m.color.getHex() !== hex) return;
      let own = seen.get(m);
      if (!own) { own = m.clone(); own.name = (m.name || 'tunic') + ':own'; seen.set(m, own); mats.push(own); }
      o.material = own;
    });
    return mats;
  }
  // THE MERGED BODY (3-4 players; playtest p4: ~25 draw calls per partner, twice that under your torch's shadow pass).
  // Every rigid part of the character (and the torch it holds) is baked into ONE vertex-coloured SkinnedMesh, each
  // vertex weighted 1.0 to the bone it hangs from: one draw call and one shadow draw per partner, same pose, same
  // colours. Built hidden with every avatar (avatar 0 at init, so the warmup compiles its program; the skinned
  // shadow-depth program is compiled in the lobby by warmMerged()). Drawn instead of the parts while MERGE_FROM+
  // partners are on the ward;
  // a duo always draws the full character, as before.
  function mergedMaterial(standard) {
    const k = standard ? 's' : 'l';
    let m = mergedMats[k];
    if (!m) {
      m = standard ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 }) : new THREE.MeshLambertMaterial({ vertexColors: true });
      m.name = 'remote:merged';
      mergedMats[k] = m;
    }
    return m;
  }
  function buildMerged(character, group, torchItem, tunicMats) {
    if (!character || !character.group) return null;
    const parts = [];
    group.traverse((o) => {
      if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh || !o.visible || !o.geometry || !o.geometry.attributes.position) return;
      const m = o.material;
      if (!m || Array.isArray(m) || m.map || m.transparent || !m.color) return;
      for (let q = o.parent; q && q !== group; q = q.parent) if (!q.visible) return;
      parts.push(o);
    });
    if (!parts.length) return null;
    let torchBone = null;
    if (torchItem) { torchBone = new THREE.Object3D(); torchBone.name = 'remote:torchBone'; torchItem.add(torchBone); }
    group.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
    const bones = [], boneIdx = new Map();
    let nv = 0, ni = 0;
    for (const o of parts) {
      const g = o.geometry;
      nv += g.attributes.position.count;
      ni += g.index ? g.index.count : g.attributes.position.count;
    }
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3);
    const sIdx = new Uint16Array(nv * 4), sW = new Float32Array(nv * 4);
    const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    const M = new THREE.Matrix4(), N = new THREE.Matrix3(), p = new THREE.Vector3(), n = new THREE.Vector3();
    const tunicRanges = [];
    let v0 = 0, i0 = 0;
    for (const o of parts) {
      const g = o.geometry, P = g.attributes.position, Nr = g.attributes.normal, cnt = P.count;
      let bone = o.parent;
      if (torchItem && torchBone) { for (let q = o.parent; q && q !== group; q = q.parent) if (q === torchItem) { bone = torchBone; break; } }
      let bi = boneIdx.get(bone);
      if (bi === undefined) { bi = bones.length; bones.push(bone); boneIdx.set(bone, bi); }
      M.multiplyMatrices(inv, o.matrixWorld);
      N.getNormalMatrix(M);
      const c = o.material.color;
      for (let v = 0; v < cnt; v++) {
        p.fromBufferAttribute(P, v).applyMatrix4(M);
        pos[(v0 + v) * 3] = p.x; pos[(v0 + v) * 3 + 1] = p.y; pos[(v0 + v) * 3 + 2] = p.z;
        if (Nr) n.fromBufferAttribute(Nr, v).applyMatrix3(N).normalize(); else n.set(0, 1, 0);
        nor[(v0 + v) * 3] = n.x; nor[(v0 + v) * 3 + 1] = n.y; nor[(v0 + v) * 3 + 2] = n.z;
        col[(v0 + v) * 3] = c.r; col[(v0 + v) * 3 + 1] = c.g; col[(v0 + v) * 3 + 2] = c.b;
        sIdx[(v0 + v) * 4] = bi; sW[(v0 + v) * 4] = 1;
      }
      const flip = M.determinant() < 0;
      if (g.index) {
        const I = g.index;
        for (let t = 0; t + 2 < I.count; t += 3) {
          const a = I.getX(t), b = I.getX(t + 1), d = I.getX(t + 2);
          idx[i0 + t] = v0 + a; idx[i0 + t + 1] = v0 + (flip ? d : b); idx[i0 + t + 2] = v0 + (flip ? b : d);
        }
        i0 += I.count - (I.count % 3);
      } else {
        for (let t = 0; t + 2 < cnt; t += 3) { idx[i0 + t] = v0 + t; idx[i0 + t + 1] = v0 + t + (flip ? 2 : 1); idx[i0 + t + 2] = v0 + t + (flip ? 1 : 2); }
        i0 += cnt - (cnt % 3);
      }
      if (tunicMats.includes(o.material)) tunicRanges.push([v0, cnt, o.material]);
      v0 += cnt;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(sIdx, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(sW, 4));
    geo.setIndex(new THREE.BufferAttribute(i0 < idx.length ? idx.slice(0, i0) : idx, 1));
    const standard = !!(character._skin && character._skin.isMeshStandardMaterial);
    const mesh = new THREE.SkinnedMesh(geo, mergedMaterial(standard));
    mesh.name = 'remote:merged';
    mesh.castShadow = true;
    mesh.visible = false;
    group.add(mesh);
    group.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(bones);
    mesh.bind(skeleton, mesh.matrixWorld);
    // a fixed sphere round the whole body in any pose (sitting, slumped, reaching), in the avatar's own frame
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.85, 0), 1.6);
    if (!warmDepth) {
      // a twin with the shadow pass's own material, never in the scene: warmMerged() compiles the skinned depth program
      const dm = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
      dm.side = THREE.BackSide;            // what the shadow pass uses for a front-sided material
      dm.name = 'remote:merged-depth';
      warmDepth = new THREE.SkinnedMesh(geo, dm);
      warmDepth.name = 'remote:warmDepth';
      warmDepth.bind(skeleton, mesh.matrixWorld);
    }
    return { mesh, parts, tunicRanges, torchBone, verts: nv, bones: bones.length };
  }
  /**
   * Lobby, once a ward of 3+ forms: compile the program the torch's shadow pass will use for a merged body (q=medium /
   * high; low has no shadows), so the first night with it does not stall. The shadow pass draws with no fog and into a
   * render target, so the compile sees the scene's own lights, no fog and a render target too.
   */
  function warmMerged() {
    const r = G.renderer, sc = G.scene, cam = G.camera;
    if (depthWarmed || !warmDepth || !r || !sc || !cam || !r.shadowMap || !r.shadowMap.enabled) return;
    let cast = false;                      // q=low: no light casts, so there is nothing to warm
    sc.traverse((o) => { if (o.isSpotLight && o.castShadow) cast = true; });
    if (!cast) return;
    depthWarmed = true;
    const rt = new THREE.WebGLRenderTarget(1, 1), prevRT = r.getRenderTarget(), fog = sc.fog, tmp = new THREE.Scene();
    tmp.add(warmDepth);
    try { sc.fog = null; r.setRenderTarget(rt); r.compile(tmp, cam, sc); } catch (err) { console.warn('[remote] warm', err); }
    finally { sc.fog = fog; r.setRenderTarget(prevRT); tmp.remove(warmDepth); rt.dispose(); }
  }
  function recolorMerged(av) {
    const mg = av.mg;
    if (!mg || !mg.tunicRanges.length) return;
    const a = mg.mesh.geometry.attributes.color;
    for (const [v0, cnt, m] of mg.tunicRanges) for (let v = v0; v < v0 + cnt; v++) a.setXYZ(v, m.color.r, m.color.g, m.color.b);
    a.needsUpdate = true;
  }
  /** Merged body on / off: the parts are hidden while it draws (the far-detail cut applies to the parts only). */
  function setMerged(av, on) {
    if (av.character && av.character.body) on = false;      // the real body is already one mesh (people.js)
    if (!av.mg || av.merged === on) return;
    av.merged = on;
    if (!on) av.far = false;
    for (const o of av.mg.parts) o.visible = !on;
    av.mg.mesh.visible = on;
  }
  function buildAvatar(slot) {
    const i = avatars.length;
    const info = slotInfo(slot);
    const key = info.cast || (slot > 0 ? 'casey_' + slot : 'casey');
    let character = null;
    try { character = makeCastCharacter(key); } catch (err) { console.warn('[remote] no avatar', err); }
    if (!character && key !== 'casey') { try { character = makeCastCharacter('casey'); } catch { character = null; } }
    const group = character ? character.group : new THREE.Group();
    group.name = i ? 'remote:partner_' + i : 'remote:partner';
    group.visible = false;
    if (G.scene) G.scene.add(group);
    let torchItem = null;
    if (character && character.attach) {
      try { torchItem = makeHeldItem('flashlight'); character.attach(torchItem, 'handR'); } catch (err) { torchItem = null; }
    }
    const tunic = ownTunic(character, info.tunic);
    // small details (eyes and brows, the badge, the V-neck, the torch lens): left out beyond FAR_DETAIL m when two or
    // more partners are about (each is a draw call, a pixel or two at that distance)
    const detail = [];
    if (character && character.group) {
      character.group.traverse((o) => {
        if (!o.isMesh || !o.material || Array.isArray(o.material) || !o.visible) return;
        const g = o.geometry, mn = o.material.name || '';
        if (g && !g.boundingSphere) g.computeBoundingSphere();
        const r = g && g.boundingSphere ? g.boundingSphere.radius : 1;
        if (mn === 'black' || mn === 'white' || r < 0.03 || (mn === 'skin' && o.parent && o.parent.name === 'chest')) detail.push(o);
      });
    }
    let mg = null;
    try { mg = buildMerged(character, group, torchItem, tunic); } catch (err) { console.warn('[remote] no merged body', err); mg = null; }
    const av = {
      i, id: '', slot, tunicHex: info.tunic, tunic, character, group, torchItem, detail, far: false, mg, merged: false, torchShown: true,
      tag: makeTag(i), tagName: null, tagColor: null, beam: makeBeam(i),
      // the smoothed state
      has: false, x: 0, z: 0, yaw: 0, pitch: 0, speed: 0, vx: 0, vz: 0, lampAt: null, lx: 0, lz: 0, cullT: i * 0.07, culled: false, stepIdx: null,
      torch: 0, lit: false, hide: true, beamW: 0, seen: false, used: false,
      lp: new THREE.Vector3(), ld: new THREE.Vector3(0, 0, -1),
    };
    avatars.push(av);
    return av;
  }
  function setSlot(av, slot) {
    if (av.slot === slot) return;
    av.slot = slot;
    const info = slotInfo(slot);
    if (av.tunicHex !== info.tunic) { for (const m of av.tunic) m.color.setHex(info.tunic); av.tunicHex = info.tunic; recolorMerged(av); }
    av.tagColor = null;                    // redraw the tag in the new colour
  }
  function setTag(av, name, color) {
    if (name === av.tagName && color === av.tagColor) return;
    av.tagName = name; av.tagColor = color;
    drawTag(av.tag.userData.canvas, name, color);
    av.tag.material.map.needsUpdate = true;
  }
  /** A friend's emote (net.js: r.em, r.emT0), with its tune. Nothing of it is left when it ends, or when the friend is not drawn at all. */
  const emTail = [];                       // runs that are over but still puff their props away: one for each friend, no more
  function leaveEmote(run) {
    if (!run || run.done) return;
    for (let i = emTail.length; i--;) if (emTail[i] !== run && emTail[i].character === run.character) { try { emTail[i].stop(0); if (!emTail[i].done && emTail[i].finish) emTail[i].finish(); } catch { /* gone */ } emTail.splice(i, 1); }
    if (!emTail.includes(run)) emTail.push(run);
  }
  function stepEmote(av, r, dt) {
    const e = r && r.em && !av.hide && av.character ? EMOTES[r.em - 1] : null;
    if (av.run && av.run.done) av.run = null;
    if (av.run && !e) { try { av.run.stop(r && !av.hide ? 0.25 : 0); leaveEmote(av.run); } catch (err) { console.warn('[remote] emote', err); } av.run = null; }
    if (!e) { av.emFail = 0; return; }
    if (!startEmote) askEmotes();
    // another one, or the same one from the top: from the pose shown now straight into the new one (startEmote hands the body over)
    const len = tuneSeconds(e), off = av.run ? Math.abs(av.run.t0 - r.emT0) % len : 0;
    const fresh = !av.run || av.run.id !== e.id || (av.emT !== r.emT0 && Math.min(off, len - off) > 0.25);
    if (fresh && startEmote && av.emFail !== r.em) {
      const old = av.run;
      try { av.run = startEmote(av.character, e.id, { t0: r.emT0, local: false }); } catch (err) { console.warn('[remote] emote', err); av.run = null; }
      if (!av.run) { av.emFail = r.em; if (old && !old.done) { try { old.stop(0.25); leaveEmote(old); } catch { /* gone */ } } }      // (else the new one sees the old one off)
    }
    if (!av.run) return;
    if (Math.abs(av.run.t0 - r.emT0) > 0.02 && av.emT !== r.emT0) { try { av.run.retime(r.emT0); } catch { /* it keeps its own time */ } }
    av.emT = r.emT0;
    try { av.run.update(dt); } catch (err) { console.warn('[remote] emote', err); try { av.run.stop(0); } catch { /* gone */ } av.run = null; av.emFail = r.em; }
  }
  function freeAvatar(av) {
    stepEmote(av, null, 0);
    av.id = ''; av.has = false; av.used = false; av.act = null;
    if (av.far) { av.far = false; if (!av.merged) for (const o of av.detail) o.visible = true; }
    av.group.visible = false; av.tag.visible = false; av.beam.grp.visible = false; av.beamW = 0; av.torch = 0; av.lit = false;
    for (const s of spots) { if (s.owner === av) s.owner = null; if (s.next === av) s.next = null; }
  }
  /** The avatar showing peer `id` (slot `slot`): its own, else a free pooled one, else a new one (≤ MAX_PARTNERS). */
  function avatarFor(id, slot) {
    let av = avatars.find((a) => a.id === id);
    if (av) { setSlot(av, slot); return av; }
    av = avatars.find((a) => !a.id && a.slot === slot) || avatars.find((a) => !a.id);
    if (!av && avatars.length < MAX_PARTNERS) av = buildAvatar(slot);
    if (!av) return null;
    av.id = id; av.has = false; av.culled = false; av.cullT = 0;
    setSlot(av, slot);
    return av;
  }
  // avatar 0 now (before warmup), in every mode
  buildAvatar(0);
  /** The lobby: build the pooled avatars for everyone already on the ward, so a night never builds one. */
  function prebuild() {
    const net = G.net;
    if (!net) return;
    const n = Math.min(MAX_PARTNERS, peersOf(net).length);
    if (n >= MERGE_FROM) warmMerged();
    while (avatars.length < n) {
      const used = new Set(avatars.map((a) => a.slot));
      const p = peersOf(net).find((q) => q && q.slot != null && !used.has(q.slot));
      buildAvatar(p ? p.slot : avatars.length + 1);
    }
  }

  function remoteViews() {
    const net = G.net;
    if (!net || !net.duo || !Array.isArray(G.players)) return [];
    const out = [];
    for (let i = 0; i < G.players.length && out.length < MAX_PARTNERS; i++) {
      const v = G.players[i];
      if (v && !v.local && v.pos) out.push(v);
    }
    return out;
  }
  function localSeatId() { const p = G.player; return p && p.seated && p.seat ? (p.seat.id || 'seat') : null; }
  /**
   * Hidden while hiding, after 6 s of silence, whenever anyone is in Bed 9, and while sharing a seat with you (or, for
   * the higher slot, with another partner: slot 3 sits on the spot itself when no other place is free).
   */
  function shouldHide(r, slot, views, bed9) {
    if (!r) return true;
    if (r.age > 6) return true;
    if (r.hidden || r.anim === 'hide') return true;
    if (bed9) return true;
    if (r.seated) {
      const p = G.player;
      if (localSeatId() && p && Math.hypot(p.pos.x - r.pos.x, p.pos.z - r.pos.z) < 0.5) return true;
      for (let j = 0; j < views.length; j++) {
        const o = views[j];
        if (o === r || !o.seated || !(viewSlot(o, j) < slot)) continue;
        if (Math.hypot(o.pos.x - r.pos.x, o.pos.z - r.pos.z) < 0.5) return true;
      }
    }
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
  function tagScale(tag) {
    const cam = G.camera;
    const fov = cam && cam.fov ? cam.fov : 68;
    const hpx = Math.max(1, (typeof window !== 'undefined' && window.innerHeight) || 720);
    const frac = Math.max(NAME_PX / hpx, NAME_FRAC);
    const sy = frac * 2 * Math.tan((fov * Math.PI) / 360);
    tag.scale.set(sy * 4, sy, 1);                 // the canvas is 256 × 64
  }
  function lightAtSafe(x, z) { try { return G.level && G.level.lightAt ? G.level.lightAt(x, z) : 1; } catch { return 1; } }
  function clearLine(ax, az, bx, bz) { try { return !G.world || !G.world.segmentClear || G.world.segmentClear(ax, az, bx, bz); } catch { return true; } }

  function stepAvatar(av, r, hide, dt) {
    const character = av.character;
    av.hide = hide;
    // smooth once more (net already interpolates 120 ms behind): kills the last stutter of a jittery link
    if (!av.has || Math.hypot(r.pos.x - av.x, r.pos.z - av.z) > 3) { av.x = r.pos.x; av.z = r.pos.z; av.yaw = r.yaw; av.lx = av.x; av.lz = av.z; av.speed = 0; av.vx = av.vz = 0; av.has = true; }
    else {
      av.x = damp(av.x, r.pos.x, 14, dt); av.z = damp(av.z, r.pos.z, 14, dt);
      av.yaw += angleDelta(av.yaw, r.yaw) * Math.min(1, dt * 12);
    }
    av.pitch = r.pitch || 0;
    const inst = dt > 0 ? Math.hypot(av.x - av.lx, av.z - av.lz) / dt : 0;
    av.speed = damp(av.speed, Math.min(inst, 6), 8, dt);
    if (dt > 0) { const k = Math.min(1, dt * 10); av.vx += (clamp((av.x - av.lx) / dt, -6, 6) - av.vx) * k; av.vz += (clamp((av.z - av.lz) / dt, -6, 6) - av.vz) * k; }
    av.lx = av.x; av.lz = av.z;

    const group = av.group;
    // a friend standing where your own eyes are is not drawn: from in there a head is teeth and eyeballs
    const cp = G.camera ? G.camera.getWorldPosition(_v) : null, dq = cp ? Math.hypot(cp.x - av.x, cp.z - av.z) : 9;
    av.atEye = dq < (av.atEye ? NEAR_HIDE + 0.08 : NEAR_HIDE);
    group.visible = !hide && !av.culled && !av.atEye && !!character && !(G.view && G.view.hides && G.view.hides(av.x, av.z));      // (or in the line of your third-person camera: view.js)
    group.position.set(av.x, 0, av.z);
    group.rotation.set(0, av.yaw, av.lean = av.run ? av.run.roll : Math.abs(av.lean) > 0.002 ? damp(av.lean, 0, 12, dt) : 0);

    if (character) {
      // animation from the stream (walk / run speed-matched so the feet do not skate); only while drawn
      let want = r.anim || 'idle';
      if (want === 'hide') want = 'idle';
      if (want === 'fall') want = 'slump';
      if ((want === 'walk' || want === 'run') && av.speed < 0.15) want = 'idle';
      if (want === 'idle' && av.speed > 0.6) want = av.speed > 3.4 ? 'run' : 'walk';
      stepEmote(av, r, dt);
      if (av.run) { /* emotes.js has the body */ } else if (av.act) { if (character.anim !== av.act) character.setAnim(av.act, { fade: 0.15 }); } else if (want === 'walk' || want === 'run') {
        const ss = (character.strideSpeed && character.strideSpeed[want]) || (want === 'run' ? 3.5 : 1.3);
        if (character.setWay && Math.hypot(av.vx, av.vz) > 0.3) character.setWay(angleDelta(av.yaw, Math.atan2(-av.vx, -av.vz)));      // backing away and side-stepping are steps of their own
        character.setAnim(want, { speed: clamp(av.speed / ss, 0.35, 1.8), fade: 0.3 });
      } else if (character.anim !== want) character.setAnim(want, { fade: 0.35 });
      if (av.torchItem) {
        const shown = !av.run && (!!r.torch || want === 'walk' || want === 'run' || want === 'idle');
        av.torchItem.visible = shown;
        // the merged body carries the torch too: its bone collapses to nothing while the torch is put away
        if (av.mg && av.mg.torchBone && shown !== av.torchShown) { av.torchShown = shown; av.mg.torchBone.scale.setScalar(shown ? 1 : 1e-4); }
      }
      if (group.visible) {
        character.update(Math.max(dt, 1e-3));
        // head follows the partner's pitch a little
        if (!av.run && character.bones && character.bones.head) character.bones.head.rotation.x += clamp(-(r.pitch || 0) * 0.6, -0.5, 0.5);
      }
      // footsteps (a partner is heard before seen in the dark), within 22 m
      const gait = character.anim === 'walk' || character.anim === 'run';
      if (gait && !hide && character.phase != null) {
        const idx = Math.floor(character.phase * 2);
        if (av.stepIdx !== null && idx !== av.stepIdx) {
          const p = G.player;
          const d = p ? Math.hypot(p.pos.x - av.x, p.pos.z - av.z) : 99;
          if (d < 22) { try { audio.step('peer', { pos: _v.set(av.x, 0.05, av.z), foot: idx & 1 ? 'R' : 'L', gait: character.anim === 'run' ? 'run' : 'walk', volume: character.anim === 'run' ? 0.85 : 0.6 }); } catch { /* no audio */ } }
        }
        av.stepIdx = idx;
      } else av.stepIdx = null;
    }

    // the torch pose: from the right hand, along the partner's yaw / pitch (a real spot or the fake beam uses it)
    av.lit = !!r.torch && !hide;
    av.torch = damp(av.torch, av.lit ? 1 : 0, 18, dt);
    if (av.torch < 0.01 && !av.lit) av.torch = 0;
    const cy = Math.cos(av.pitch), sy = Math.sin(av.pitch);
    av.ld.set(-Math.sin(av.yaw) * cy, sy, -Math.cos(av.yaw) * cy);
    av.lp.set(av.x - av.ld.x * 0.05 + Math.cos(av.yaw) * 0.2, 1.3, av.z - av.ld.z * 0.05 - Math.sin(av.yaw) * 0.2);
    const way = av.run && av.run.go ? av.run.go.w : 0;                       // (on the way they carry it)
    if (way >= 1) av.lampAt = null;
    else if (av.run) {                              // the torch is put down in front and lights them (as view.js does with your own)
      const L = av.lampAt && av.lampAt.run === av.run ? av.lampAt : (av.lampAt = { run: av.run, y: av.yaw + 0.62, r: 1.6, ...(G.view && G.view.lampSpot ? G.view.lampSpot(av.x, av.z, av.yaw) : null) });
      const k = 1 - way * way * (3 - 2 * way);
      av.lp.lerp(_v.set(av.x - Math.sin(L.y) * L.r, 0.14, av.z - Math.cos(L.y) * L.r), k);
      av.ld.lerp(_v.set(Math.sin(L.y) * L.r, 0.9, Math.cos(L.y) * L.r).normalize(), k).normalize();
    }

    // the name: 2.2–12 m, a clear line, and the partner visible (lit, their torch on, or close); never over a scene
    const p = G.player;
    const net = G.net;
    const peer = peerFrom(net, r.id);
    const color = r.color || (peer && peer.color) || slotInfo(av.slot).color;
    setTag(av, r.name || (peer && peer.name) || 'Partner', color);
    let show = false, d = 99;
    if (p && group.visible && tagAllowed(p, r)) {
      d = Math.hypot(p.pos.x - av.x, p.pos.z - av.z);
      if (d < NAME_DIST && d > NAME_NEAR && clearLine(p.pos.x, p.pos.z, av.x, av.z)) {
        show = d < 4 || r.torch || lightAtSafe(av.x, av.z) > 0.12 || (p.flashlight && p.isLookingAt && p.isLookingAt(_h.set(av.x, 1.5, av.z), 0.45, 18));
      }
    }
    av.tag.visible = !!show;
    if (show && character) {
      character.headWorldPos(_h);
      av.tag.position.set(_h.x, _h.y + 0.36, _h.z);
      tagScale(av.tag);
      av.tag.material.opacity = clamp((d - NAME_NEAR) / 0.8, 0, 1);
    }

    // cull through walls (as actors.js does): skip drawing when no line from the camera for a while
    av.cullT -= dt;
    if (av.cullT <= 0 && G.camera) {
      av.cullT = 0.2;
      G.camera.getWorldPosition(_v);
      const dc = Math.hypot(_v.x - av.x, _v.z - av.z);
      const seen = dc < 5 || clearLine(_v.x, _v.z, av.x, av.z) || clearLine(_v.x, _v.z, av.x + Math.cos(av.yaw) * 0.4, av.z - Math.sin(av.yaw) * 0.4)
        || clearLine(_v.x, _v.z, av.x - Math.cos(av.yaw) * 0.4, av.z + Math.sin(av.yaw) * 0.4);
      av.culled = dc > DRAW_DIST || !seen;
      const far = remoteCount > 1 && (av.far ? dc > FAR_DETAIL - 1 : dc > FAR_DETAIL);
      if (far !== av.far) { av.far = far; if (!av.merged) for (const o of av.detail) o.visible = !far; }
    }
  }

  /** Who holds the real spots (CONTRACT5 §3), the fades, and the fake beams of the others. */
  function stepLights(dt) {
    const cam = G.camera;
    let camOk = false;
    if (cam) {
      cam.getWorldPosition(_c);
      cam.updateMatrixWorld();
      _pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      _frustum.setFromProjectionMatrix(_pm);
      camOk = true;
    }
    // the candidates: partners whose torch is on (or still fading out)
    const lit = [];
    for (const av of avatars) {
      if (!av.id || !av.has) continue;
      if (!av.lit && av.torch <= 0) continue;
      let score = camOk ? Math.hypot(av.x - _c.x, av.z - _c.z) : 0;
      if (camOk && _frustum.containsPoint(_h.set(av.x, 1.2, av.z)) && !av.culled) score -= 6;
      if (spots.some((s) => s.owner === av && (s.next == null || s.next === av))) score -= 3;      // hysteresis
      if (!av.lit) score += 50;                                                                    // fading out: last
      av.score = score;
      lit.push(av);
    }
    lit.sort((a, b) => a.score - b.score);
    const want = remote && remote.debugBeams ? [] : lit.slice(0, spots.length);     // debugBeams (tests): every lit partner gets the fake beam
    // keep the spots that already serve a wanted avatar; hand the others over (fade out → move → fade in)
    for (const s of spots) {
      if (s.owner && !s.owner.id) s.owner = null;
      if (s.owner && want.includes(s.owner)) s.next = null;
      else if (s.next && (!s.next.id || !want.includes(s.next))) s.next = null;
    }
    for (const av of want) {
      if (spots.some((s) => (s.owner === av && !s.next) || s.next === av)) continue;
      const free = spots.find((s) => !s.owner)
        || spots.find((s) => !want.includes(s.owner) && !s.next)
        || spots.find((s) => !want.includes(s.owner));
      if (!free) continue;
      if (!free.owner) { free.owner = av; free.w = 0; } else free.next = av;
    }
    for (const s of spots) {
      const L = s.light;
      const keep = !!s.owner && !s.next && want.includes(s.owner);
      s.w = damp(s.w, keep ? 1 : 0, SPOT_FADE, dt);
      if (!keep && s.w < 0.03) { s.w = 0; s.owner = s.next || null; s.next = null; }
      const o = s.owner;
      if (!o || !o.id) { if (L.intensity !== 0) L.intensity = 0; continue; }
      const k = o.torch * s.w;
      L.intensity = k < 0.01 ? 0 : TORCH_CD * k;
      L.position.copy(o.lp);
      L.target.position.set(o.lp.x + o.ld.x * 6, o.lp.y + o.ld.y * 6, o.lp.z + o.ld.z * 6);
      L.target.updateMatrixWorld();
    }
    // the fake beam: every lit partner without a real spot at full strength
    for (const av of avatars) {
      let real = 0;
      for (const s of spots) if (s.owner === av) real = Math.max(real, s.w);
      const target = av.id && av.lit && !av.hide ? 1 - real : 0;
      av.beamW = damp(av.beamW, target, SPOT_FADE, dt);
      if (av.beamW < 0.02 && target === 0) av.beamW = 0;
      const b = av.beam;
      const on = av.beamW > 0 && !av.culled;
      if (b.grp.visible !== on) b.grp.visible = on;
      if (!on) continue;
      b.grp.position.copy(av.lp);
      b.grp.lookAt(_v.set(av.lp.x + av.ld.x, av.lp.y + av.ld.y, av.lp.z + av.ld.z));
      b.mat.opacity = BEAM_OPACITY * av.beamW * av.torch;
      b.gmat.opacity = 0.9 * av.beamW * av.torch;
    }
  }

  let remoteCount = 0;
  function updateAvatars(dt) {
    const views = remoteViews();
    remoteCount = views.length;
    for (let i = emTail.length; i--;) { try { emTail[i].update(dt); } catch { emTail[i].done = true; } if (emTail[i].done) emTail.splice(i, 1); }
    for (const av of avatars) av.used = false;
    if (views.length) {
      const inBed = (s) => s === 'bed9' || s === 'ride', bed9 = inBed(localSeatId()) || views.some((v) => inBed(v.seat));      // (everybody rides the same bed)
      for (let i = 0; i < views.length; i++) {
        const r = views[i];
        const slot = viewSlot(r, i);
        const av = avatarFor(r.id || ('peer' + i), slot);
        if (!av) continue;
        av.used = true;
        if (av.character && av.character.wearSlot) av.character.wearSlot(slot, r.ch);
        setMerged(av, views.length >= MERGE_FROM);
        stepAvatar(av, r, shouldHide(r, slot, views, bed9), dt);
      }
    }
    for (const av of avatars) if (!av.used && (av.id || av.group.visible || av.tag.visible || av.beam.grp.visible)) freeAvatar(av);
    stepLights(dt);
    if (views.length || glimpse) stepGlimpse(dt, views);
  }
  /** While ANGELINA is here, a few small things (glimpse.js); nobody else fetches it. */
  let glimpse = null, glimpseT = 0;
  function stepGlimpse(dt, views) {
    if (glimpse) { glimpse.step(dt, avatars, G.players); return; }
    if ((glimpseT -= dt) > 0) return;
    glimpseT = 2;
    const mine = G.who ? G.who.current() : 'casey';
    if (!views.some((v) => v.ch === 'angelina' || (mine === 'angelina' && v.ch === 'lala'))) return;
    glimpseT = 1e9; import('./glimpse.js').then((m) => { glimpse = m.makeGlimpse(); }, () => { glimpseT = 20; });
  }

  /* ------------------------------------------------------- shared events */

  const pending = [];                     // remote 'use' ids waiting for their interactable
  let lastPing = -1e9, lastCatchup = -1e9, clockT = 0;
  const markTimers = new Set();
  const stats = { useSent: 0, useRecv: 0, useApplied: 0, useQueued: 0, useExpired: 0, doorSent: 0, doorRecv: 0, marksSent: 0, marksRecv: 0, catchups: 0, endingsSent: 0, endingsRecv: 0, pings: 0, pingsRecv: 0, ignored: 0 };
  const duo = () => !!(G.net && G.net.duo);
  const send = (t, d) => (duo() ? G.net.send(t, d) : false);

  // only shared story tasks (ctx.tap once → handle.share) are fired for a partner: doors, readables and standing
  // prompts are the local player's own (an honest peer never sends them; a desynced or stale one must not run them)
  function canFire(h) { return !!h && h.share === true && (h.canRemote ? !!h.canRemote() : false); }
  function applyUse(id, from = null) {
    let h = getInteractable(id);
    if (!h || !canFire(h)) h = listInteractables().find((x) => x.id === id && canFire(x)) || null;
    if (!h) return false;
    stats.useApplied++;
    return trigger(h, { remote: true, from });
  }
  function flushPending() {
    if (!pending.length) return;
    const t = nowS();
    for (let i = pending.length - 1; i >= 0; i--) {
      const q = pending[i];
      if (t - q.at > QUEUE_LIFE) { pending.splice(i, 1); stats.useExpired++; continue; }
      if (applyUse(q.id, q.from)) pending.splice(i, 1);
    }
  }
  // a partner's doors: mirror only what the local player could do here — never open a door this machine's story
  // keeps locked or refuses (canPlayerOpen), never move one it holds locked. A door a partner's script unlocked a
  // moment before this one's (a guest runs a little behind) waits DOOR_LIFE s for the local unlock, then is dropped.
  // Story doors whose opening is a task (Room 9's "Open it anyway") travel as the shared 'use' instead.
  const pendingDoors = new Map();          // door id → { action, at, from }
  function applyDoor(id, action, from) {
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
    const opts = from ? { from } : {};
    try { if (close) door.close('remote', opts); else door.open('remote', opts); } catch (err) { console.warn('[remote] door', err); }
    return true;
  }
  function flushDoors() {
    if (!pendingDoors.size) return;
    const t = nowS();
    for (const [id, q] of pendingDoors) {
      if (t - q.at > DOOR_LIFE) { pendingDoors.delete(id); continue; }
      if (applyDoor(id, q.action, q.from)) pendingDoors.delete(id);
    }
  }
  function clearPending() { pending.length = 0; pendingDoors.clear(); for (const tm of markTimers) clearTimeout(tm); markTimers.clear(); catchups.clear(); }
  /**
   * A guest behind the host's beat `label` catches up (story.skipTo) once it has had `delay` s to get there itself.
   * Busy (already fast-forwarding, or a catch-up a moment ago) → it looks again 2 s later (≤ 12 times). Each label is
   * skipped to at most once a night: skipTo restarts the night, so a label this game never reaches must not loop.
   */
  const catchups = new Map();              // label → timer
  const tried = new Set();                 // night:label already skipped to
  function scheduleCatchup(label, night, delay, tries = 0) {
    if (catchups.has(label)) return;
    const tm = setTimeout(() => {
      markTimers.delete(tm);
      catchups.delete(label);
      const s = story();
      if (!s || !s.running || !G.net || !G.net.isGuest || G.night !== night) return;
      const ds = s.debugState ? s.debugState() : null;
      if (!ds || ds.marks.includes(label)) return;
      if (G.state === 'ending' || G.state === 'menu') return;
      if (s.endingId) return;                                     // a shared ending has the night (early, bed9)
      if (tried.has(night + ':' + label)) return;
      if (ds.skipping || nowS() - lastCatchup < CATCHUP_GAP) { if (tries < 12) scheduleCatchup(label, night, 2, tries + 1); return; }
      lastCatchup = nowS();
      tried.add(night + ':' + label);
      stats.catchups++;
      console.info('[remote] catching up with the host: skipTo(' + label + ')');
      try { s.skipTo(label, night); } catch (err) { console.warn('[remote] catch-up', err); }
    }, delay * 1000);
    catchups.set(label, tm);
    markTimers.add(tm);
  }
  /** Where the sender of a message stands now (their interpolated view), for door sides. */
  function senderPos(net, meta) {
    const id = meta && meta.from;
    if (!id) return null;
    let v = null;
    try { v = typeof net.viewOf === 'function' ? net.viewOf(id) : null; } catch { v = null; }
    if (!v && Array.isArray(G.players)) v = G.players.find((q) => q && !q.local && q.id === id) || null;
    return v && v.pos ? { x: v.pos.x, z: v.pos.z } : null;
  }

  // local completions → the ward (interact.js emits 'interact' { id, handle, remote })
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
  events.on('night:start', () => { clearPending(); tried.clear(); });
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
        net.define('clock', { m: Fd.num(0, 3000), night: Fd.int(1, 5), mk: Fd.opt(Fd.id) });
        net.define('ending', { id: Fd.id, variant: Fd.opt(Fd.strOrInt), cause: Fd.opt(Fd.str(16)), line: Fd.opt(Fd.str(16)), called: Fd.opt(Fd.bool), catches: Fd.opt(Fd.int(0, 9)), night: Fd.opt(Fd.int(1, 5)), by: Fd.opt(Fd.id) });
        net.define('caught', { who: Fd.id, final: Fd.bool, count: Fd.opt(Fd.int(0, 9)) });
      }
    } catch (err) { console.warn('[remote] define', err); }

    net.on('use', (d, meta) => {
      stats.useRecv++;
      if (!d || !d.id) return;
      const from = (meta && meta.from) || null;             // whose hand it was
      if (!applyUse(d.id, from)) { pending.push({ id: d.id, at: nowS(), from }); stats.useQueued++; if (pending.length > 40) pending.shift(); }
    });
    net.on('door', (d, meta) => {
      stats.doorRecv++;
      if (!d || !d.id) return;
      const from = senderPos(net, meta);
      if (!applyDoor(d.id, d.action, from)) pendingDoors.set(d.id, { action: d.action, at: nowS(), from });
      else pendingDoors.delete(d.id);
    });
    net.on('mark', (d, meta) => {
      stats.marksRecv++;
      if (!net.isGuest || !d || !d.label) return;
      if (!fromHost(net, meta)) { stats.ignored++; return; }
      const st = story();
      if (!st || !st.running) return;
      scheduleCatchup(d.label, d.night || G.night, MARK_GRACE);
    });
    net.on('clock', (d, meta) => {
      if (!net.isGuest || !d) return;
      if (!fromHost(net, meta)) { stats.ignored++; return; }
      const st = story();
      if (st && st.running && G.night === d.night && st.syncClock) st.syncClock(d.m);
      // the host's latest beat rides along: a guest that missed (or could not act on) the mark catches up from it
      if (d.mk && st && st.running && G.night === d.night && !catchups.has(d.mk) && !tried.has(d.night + ':' + d.mk)) {
        const ds = st.debugState ? st.debugState() : null;
        if (ds && !ds.skipping && !ds.marks.includes(d.mk)) scheduleCatchup(d.mk, d.night, MARK_GRACE);
      }
    });
    net.on('ending', (d, meta) => {
      stats.endingsRecv++;
      const st = story();
      if (!st || !d || !d.id) return;
      const opts = {};
      for (const k of ['variant', 'cause', 'line', 'called', 'catches', 'night', 'by']) if (d[k] != null) opts[k] = d[k];
      if (opts.by == null && meta && meta.from) opts.by = meta.from;
      if (st.remoteEnding) st.remoteEnding(d.id, opts);
    });
    net.on('fx', (d, meta) => {
      if (!d || d.k !== 'ping' || d.x == null || d.z == null) return;
      stats.pingsRecv++;
      const h = G.hud;
      const peer = peerFrom(net, meta && meta.from);
      let slot = peer && peer.slot != null ? peer.slot : null;
      if (slot == null && meta && meta.from && Array.isArray(G.players)) {
        const views = remoteViews(); const k = views.findIndex((v) => v.id === meta.from);
        if (k >= 0) slot = viewSlot(views[k], k);
      }
      const color = (peer && peer.color) || (slot != null ? slotInfo(slot).color : null);
      const label = (peer && peer.name) || (net.peer && net.peer.name) || '';
      const opts = { label };
      if (color) opts.color = color;
      if (h && h.ping) { try { h.ping(new THREE.Vector3(d.x, d.y != null ? d.y : 1, d.z), 3, opts); } catch { /* ignore */ } }
      try { audio.play('ui_hover', { volume: 0.5 }); } catch { /* ignore */ }
    });
    net.on('pause', (d, meta) => {
      const h = G.hud;
      const who = senderName(net, meta);
      if (h && h.toast && G.state !== 'menu') h.toast(d && d.on === false ? who + ' is back.' : who + ' is on a break. The ward is not.', 3);
    });
    // the chase (actors.js): the host's killer drives every guest's copy; the host decides every catch
    net.on('npc', (d, meta) => {
      if (!net.isGuest) return;
      if (!fromHost(net, meta)) { stats.ignored++; return; }
      if (G.actors && G.actors.applyNet) G.actors.applyNet(d);
    });
    net.on('caught', (d, meta) => {
      if (!net.isGuest || !d) return;
      if (!fromHost(net, meta)) { stats.ignored++; return; }
      const mine = d.who === (net.me && net.me.id);
      const g = G.actors && G.actors.get && G.actors.get('gideon');
      // the ward's catch count travels with every catch: a guest that becomes the host carries on from it
      if (G.actors && G.actors.netCatches) G.actors.netCatches('gideon', d.count || 1);
      if (d.final && G.actors && G.actors.netRelease) G.actors.netRelease('gideon', 6);
      const p = G.player;
      if (mine || d.final) {
        events.emit('caught', { by: 'gideon', count: d.count || 1, final: !!d.final, hidden: mine && !!(p && p.hidden), spot: mine && p ? p.hideSpot || null : null, who: d.who, remote: !mine, net: true });
      } else if (g && p && Math.hypot(g.pos.x - p.pos.x, g.pos.z - p.pos.z) < 25) {
        try { audio.play('grab', { pos: new THREE.Vector3(g.pos.x, 1.2, g.pos.z), volume: 0.9 }); } catch { /* ignore */ }
      }
      if (!mine && !d.final) events.emit('caught:remote', { by: 'gideon', count: d.count || 1, final: false, who: d.who });      // (as on the host's screen: glimpse.js)
    });
    // a guest's Gideon asked for the PA flush of that guest's hiding place: the host's brain does it
    net.on('fx', (d, meta) => { if (d && d.k === 'flush' && net.isHost && G.actors && G.actors.flushRemote) G.actors.flushRemote(d.e || 'gideon', meta && meta.from); });
    net.on('peer:joined', () => { try { prebuild(); } catch (err) { console.warn('[remote] avatar', err); } });
    net.on('roster', () => { try { prebuild(); } catch (err) { console.warn('[remote] avatar', err); } });
    net.on('peer:left', () => {
      // back to solo: nothing shared is pending any more. With others still on the ward, a leaver's queued tasks are
      // still real (they were done) and stay queued. The notice itself is net.js's (connectUi).
      if (!duo()) clearPending();
    });
    // a guest that becomes the host mid-night (CONTRACT5 migration) tells the ward where the night is at once
    net.on('host:changed', (e) => {
      if (!e || !e.me) return;
      clockT = 0;
      const st = story();
      if (!st || !st.running) return;
      const ds = st.debugState ? st.debugState() : null;
      if (ds && ds.mark && !ds.skipping) mark(ds.mark, G.night || 1, (ds.marks || []).length);
    });
  }

  /** Called by story.js ctx.mark when not fast-forwarding. Host only. */
  function mark(label, night, i) {
    if (!G.net || !G.net.isHost) return;
    if (send('mark', { label: String(label).slice(0, 64), night: night | 0 || 1, i: i | 0 })) stats.marksSent++;
  }

  /** The local player's ping, from where they look. */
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
    const me = G.net.me || {};
    const color = me.color || slotInfo(mySlot()).color;
    if (h && h.ping) { try { h.ping(p.clone(), 3, { mine: true, silent: true, color }); } catch { /* ignore */ } }
    try { audio.play('ui_hover', { volume: 0.35 }); } catch { /* ignore */ }
    send('fx', { k: 'ping', x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2) });
    stats.pings++;
    return true;
  }

  /** ctx.players — solo: [G.player] exactly as before; co-op: a view of each player, local first, then slot order. */
  function players() {
    const p = G.player;
    if (!duo() || !p) return p ? [p] : [];
    const net = G.net;
    const me = net.me || {};
    const slot = mySlot();
    const out = [{
      local: true, id: me.id, name: me.name, slot, color: me.color || slotInfo(slot).color, host: !!net.isHost,
      pos: p.pos, yaw: p.yaw, pitch: p.pitch, room: p.room || null,
      torch: !!p.flashlight, hidden: !!p.hidden, seated: !!p.seated, seat: p.seat ? (p.seat.id || 'seat') : null,
      canSee: (v, d) => (p.canSee ? p.canSee(v, d) : true),
      isLookingAt: (v, a, d) => (p.isLookingAt ? p.isLookingAt(v, a, d) : false),
      teleport: (...a) => p.teleport(...a),
    }];
    const views = remoteViews();
    const wrapped = views.map((r, i) => remoteWrap(r, viewSlot(r, i)));
    wrapped.sort((a, b) => a.slot - b.slot);
    for (const w of wrapped) out.push(w);
    return out;
  }
  function remoteWrap(r, slot) {
    const net = G.net;
    const host = r.host != null ? !!r.host : (net.hostId ? r.id === net.hostId : !!net.isGuest);
    return {
      local: false, id: r.id, name: r.name, slot, color: r.color || slotInfo(slot).color, host,
      pos: r.pos.clone(), yaw: r.yaw, pitch: r.pitch, room: r.room || null,
      torch: !!r.torch, hidden: !!r.hidden, seated: !!r.seated, seat: r.seat || null, age: r.age,
      canSee: (v, d = 40) => remoteLooksAt(r, v, 1.0, d),
      isLookingAt: (v, angle = 0.35, dist = 30) => remoteLooksAt(r, v, angle, dist),
    };
  }
  /** Is the partner (view r) looking at point v (within `angle` of their view centre, `dist`, clear line)? */
  function remoteLooksAt(r, v, angle = 0.35, dist = 30) {
    if (!r || !v) return false;
    const ex = r.pos.x, ey = r.seated ? 1.2 : 1.6, ez = r.pos.z;
    const dx = v.x - ex, dy = (v.y != null ? v.y : 1.2) - ey, dz = v.z - ez;
    const d = Math.hypot(dx, dy, dz);
    if (d > dist) return false;
    if (d > 0.3 && !(r.em && angle >= 0.8)) {                    // (asked this wide it means "would they see it": the camera of somebody who dances may look anywhere)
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
    try { updateAvatars(dt); } catch (err) { if (G.debug) console.warn('[remote] avatar', err); }
    if (!duo()) { if (pending.length) pending.length = 0; if (pendingDoors.size) pendingDoors.clear(); return; }
    flushPending();
    flushDoors();
    // host: the clock, now and then
    clockT -= dt;
    if (clockT <= 0) {
      clockT = CLOCK_EVERY;
      const st = story();
      if (G.net.isHost && st && st.running && G.state !== 'ending' && st.clockMinutes != null) {
        const ds = st.debugState ? st.debugState() : null;
        const c = { m: st.clockMinutes, night: G.night || 1 };
        if (ds && ds.mark && !ds.skipping) c.mk = String(ds.mark).slice(0, 64);
        send('clock', c);
      }
    }
  }

  function avDebug(av) {
    let spot = -1;
    spots.forEach((s, k) => { if (s.owner === av && s.w > 0.5) spot = k; });
    return {
      i: av.i, id: av.id, slot: av.slot, tunic: '#' + av.tunicHex.toString(16).padStart(6, '0'), name: av.tagName, color: av.tagColor,
      visible: av.group.visible, culled: av.culled, x: +av.x.toFixed(2), z: +av.z.toFixed(2), anim: av.character && av.character.anim,
      tag: !!av.tag.visible, lit: av.lit, merged: !!av.merged, spot, beam: av.beam.grp.visible ? +av.beamW.toFixed(2) : 0,
      torch: spot >= 0 ? +spots[spot].light.intensity.toFixed(1) : 0,
    };
  }
  function firstAvatar() { return avatars.find((a) => a.id) || avatars[0]; }

  remote = {
    update,
    get avatar() {
      const av = firstAvatar();
      const s = spots.find((q) => q.owner === av) || spots[0];
      return { character: av.character, light: s.light, tag: av.tag, visible: av.group.visible, culled: av.culled, x: av.x, z: av.z, anim: av.character && av.character.anim, tagShown: !!av.tag.visible };
    },
    get avatars() { return avatars.map(avDebug); },
    get spots() { return spots.map((s) => s.light); },
    debugBeams: false,
    _avatarsRaw: () => avatars,
    _warmMerged: () => warmMerged(),
    players,
    views: () => (duo() && Array.isArray(G.players) ? G.players : []),
    remoteLooksAt,
    mark,
    ping,
    pending,
    sendEnding(id, opts = {}) {
      if (!duo()) return false;
      const d = { id: String(id) };
      for (const k of ['variant', 'cause', 'line', 'called', 'catches', 'night', 'by']) if (opts[k] != null && (typeof opts[k] !== 'object')) d[k] = opts[k];
      if (d.by == null && G.net.me && G.net.me.id) d.by = G.net.me.id;
      const ok = send('ending', d);
      if (ok) stats.endingsSent++;
      return ok;
    },
    debug() {
      const av = firstAvatar();
      const a0 = avDebug(av);
      return {
        duo: duo(), pending: pending.map((q) => q.id), stats: { ...stats },
        // the first partner, as before (old harnesses): torch = the real light on them, else the beam's share
        avatar: { visible: a0.visible, x: a0.x, z: a0.z, anim: a0.anim, tag: a0.tag, torch: a0.torch || (a0.beam ? +(TORCH_CD * a0.beam).toFixed(1) : 0) },
        avatars: avatars.map(avDebug),
        spots: spots.map((s) => ({ owner: s.owner ? s.owner.id : null, next: s.next ? s.next.id : null, w: +s.w.toFixed(2), I: +s.light.intensity.toFixed(1) })),
      };
    },
  };
  G.remote = remote;
  return remote;
}
