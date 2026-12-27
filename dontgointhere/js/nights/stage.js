// nights/stage.js — the small tools the big moments are built from: one shared "hold" the script never waits on for
// ever, a face, a gaze, a borrowed light, a cue of music, a hand in the picture. Nothing in here changes what a night
// means; every helper is safe while fast-forwarding, and everything it switches on is switched off with the night.
//
//   holdBeat(ctx, { id, at, prompt, hold = 1.2, timeout = 8, radius, y, angle, enabled, los, pose, side, ref })
//        ref: an object that gets .cancel() (the offer is withdrawn: ok is false)
//        → Promise<{ ok, mine, by }>   ok: somebody did it. mine: it was THIS player (co-op: only the owner's camera moves).
//          by: the id of the friend whose hand it was (else null)
//   act(actor, anim, fallback = 'idle', opts)     an animation that may not have been made yet
//   face(actor, name, k, fade)   gaze(actor, target)
//   key(ctx, id, opts) → { off(fade) }            one borrowed light on somebody's face (at most two at a time)
//   cue(ctx, name, opts) → { stop(fade) }         a piece of music that ends with the night
//   sound(ctx, names, opts)                       the first of several names that has been recorded
//   prop(ctx, types, opts)                        the first of several props that can be built
//   handTo(actor, 'L' | 'R', target, { seconds, dir }) → { to(target), off(seconds) }   a hand really reaches a place
//        (two-bone reach on top of whatever the body is doing; target: Vector3 | () => Vector3)
//   palm(side, ahead, down)                       where the player's own hand is, in the world
//   clasp(actor, side, mySide)                    for handTo(): that actor's hand in the player's
//   narrow(ctx, deg)                              the view closes in by a few degrees (0 lets go)
//   holdView(ctx, target, strength)               the eyes stay on something; returns release()
//   silence(ctx, seconds)                         nothing at all, then the ward again
//   mine(ctx)                                     co-op: is this game the host's? (solo: true)

import { THREE, G, clamp } from '../core.js';
import { ANIM_NAMES } from '../characters.js';
import { PROP_TYPES } from '../props.js';
import { PROP2_TYPES } from '../props2.js';
import { fx } from '../render.js';

const safe = (fn, fb = null) => { try { return fn(); } catch (err) { if (G.debug) console.warn('[stage]', err); return fb; } };
export const V = (x, y, z) => new THREE.Vector3(x, y, z);
export const reduceFlashes = () => !!(G.settings && G.settings.reduceFlashes);
export const reduceMotion = () => reduceFlashes() || (G.settings && G.settings.headBob === false)
  || !!safe(() => matchMedia('(prefers-reduced-motion: reduce)').matches, false);

export function hasAnim(name) { return ANIM_NAMES.includes(name); }
export function act(actor, name, fallback = 'idle', opts) {
  if (!actor || !actor.setAnim) return;
  safe(() => actor.setAnim(hasAnim(name) ? name : fallback, opts));
}
export function face(actor, name, k = 1, fade = 0.4) { const c = actor && (actor.character || actor); if (c && c.setFace) safe(() => c.setFace(name, k, fade)); }
export function gaze(actor, target) { const c = actor && (actor.character || actor); if (c && c.setGaze) safe(() => c.setGaze(target === 'player' ? G.player && G.player.eye : target)); }
/** Where somebody's head is (world), a little in front of the neck. */
export function headOf(actor, dy = 0) {
  const v = actor && actor.character ? safe(() => actor.character.headWorldPos(new THREE.Vector3())) : null;
  if (v) { v.y += dy; return v; }
  return actor ? V(actor.pos.x, 1.6 + dy, actor.pos.z) : V(0, 1.6, 0);
}

export async function holdBeat(ctx, { id, at, prompt, hold = 1.2, timeout = 8, radius = 2.2, y, angle = 0.75, enabled = true, los = false, priority = 8, pose = 'hold_hand', side = 'L', remoteOk = null, ref = null } = {}) {
  if (ctx.skipping) return { ok: true, mine: true, by: null };
  let mine = true, by = null, follow = () => {};
  if (typeof at === 'function') {                                  // a place that moves (a hand): the prompt goes with it
    const fn = at, o = new THREE.Object3D(), put = () => { const v = fn(); if (v) { o.position.copy(v); o.updateMatrixWorld(true); } };
    put(); follow = ctx.every(0.06, put); at = o;
  }
  const off = ctx.on('interact', (e) => { if (e && e.id === id) { mine = !e.remote; by = e.from || null; } });
  const t = ctx.tap({ id, at, prompt, hold, timeout, radius, y, angle, enabled, los, priority, remoteOk });
  // the hand goes out as soon as the button is down
  if (ref) ref.cancel = () => t.cancel();                          // the moment can go by without anybody taking it
  const h = t.handle, hands = G.player && G.player.hands;
  if (hands && ctx.onCleanup) ctx.onCleanup(() => hands.pose(side, null));      // quit half way: no hand left in the air
  let out = false;
  const stop = h && hands ? ctx.every(0.05, () => {
    const want = h.progress > 0 && !t.done;
    if (want !== out) { out = want; hands.pose(side, want ? pose : null); }
  }) : () => {};
  const ok = await t;
  stop(); off(); follow();
  if (hands && out) hands.pose(side, null);
  return { ok: !!ok, mine: !!ok && mine, by: mine ? null : by };
}

const NONE = { set() {}, off() {} };
export function key(ctx, id, opts = {}) {
  const lights = G.render && G.render.lights;
  // an actor's light stands where he stands: offset x to his right, y from the floor, z in front of him
  const a = opts.actor && opts.actor.pos ? opts.actor : null;
  let stop = null;
  if (a) {
    const o = opts.offset || {}, v = new THREE.Vector3();
    const put = () => { const s = Math.sin(a.yaw || 0), c = Math.cos(a.yaw || 0), x = o.x || 0, z = o.z || 0; v.set(a.pos.x + c * x - s * z, (a.pos.y || 0) + (o.y ?? 1.55), a.pos.z - s * x - c * z); };
    put(); stop = ctx.every(0, put);
    opts = { ...opts, pos: v }; delete opts.actor; delete opts.offset;
  }
  const h = lights && lights.key ? safe(() => lights.key(id, opts)) : null;
  if (!h) { if (stop) stop(); return NONE; }
  let on = true;
  const off = (fade) => { if (!on) return; on = false; if (stop && !fade) stop(); safe(() => h.off(fade)); };
  ctx.onCleanup(() => { off(0); if (stop) stop(); });
  return { set: (o) => { if (on) safe(() => h.set(o)); }, off };
}
export function cue(ctx, name, opts = {}) {
  const a = ctx.audio;
  if (ctx.skipping || !a || !a.cue) return { stop() {} };
  const h = safe(() => a.cue(name, opts));
  let on = !!h;
  const stop = (fade = 0) => { if (!on) return; on = false; safe(() => h.stop(fade)); };
  ctx.onCleanup(() => stop(0.4));
  return { stop };
}
/** Sound names may still be missing: the first one the game knows plays. */
export function sound(ctx, names, opts = {}) {
  const list = Array.isArray(names) ? names : [names];
  const all = (ctx.audio && ctx.audio.SOUND_NAMES) || [];
  const n = list.find((x) => all.includes(x));
  return n ? ctx.sound(n, opts) : null;
}
export function prop(ctx, types, opts = {}) {
  for (const t of Array.isArray(types) ? types : [types]) {
    if (!PROP_TYPES.includes(t) && !PROP2_TYPES.includes(t)) continue;
    const g = ctx.prop(t, opts);
    if (g) return g;
  }
  return null;
}
export function narrow(ctx, deg) {
  const p = ctx.player;
  if (!p) return;
  p.focus = clamp(+deg || 0, 0, 24);
  if (deg && !ctx._narrowed) { ctx._narrowed = true; ctx.onCleanup(() => { ctx._narrowed = false; p.focus = 0; }); }
}
export function holdView(ctx, target, strength = 0.8) {
  const p = ctx.player;
  if (!p || !p.lookTrack || ctx.skipping) return () => {};
  p.lookTrack(target, strength);
  const release = () => p.lookTrack(null);
  ctx.onCleanup(release);
  return release;
}
export async function silence(ctx, seconds) {
  if (ctx.skipping) return;
  safe(() => ctx.audio.duck(1, 0.05));
  safe(() => ctx.audio.muteAll(seconds));
  await ctx.sleep(seconds);
  safe(() => ctx.audio.duck(0, 0.4));
}
export function mine(ctx) { return !ctx.duo || !!(G.net && G.net.isHost); }
/** A person walks beside / to a spot and faces a point; short-hand for the many "she stops here" moments. */
export async function standAt(ctx, actor, x, z, yaw, opts = {}) {
  if (!actor) return false;
  return ctx.walk(actor, { x, z }, { arriveYaw: yaw, ...opts });
}
/** Flatten a bone animation: run fn(k 0..1) over `seconds` of game time. */
export async function over(ctx, seconds, fn) {
  if (ctx.skipping) { safe(() => fn(1)); return; }
  let t = 0;
  await ctx.until(() => { t += G.dt; const k = clamp(t / seconds, 0, 1); safe(() => fn(k)); return k >= 1; }, seconds + 1);
}
export { fx };

/* ------------------------------------------------------------------ a hand that really touches something */

const _s = new THREE.Vector3(), _t = new THREE.Vector3(), _e = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3(), _c = new THREE.Vector3();
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _q0 = new THREE.Quaternion();
/** Turn `bone` (its limb runs along -Y) so that it points at `to`, by `k`. */
function aimBone(bone, tip, to, k) {
  bone.updateWorldMatrix(true, false);
  bone.getWorldPosition(_s);
  tip.getWorldPosition(_c);
  _c.sub(_s).normalize();
  _p.copy(to).sub(_s).normalize();
  _q1.setFromUnitVectors(_c, _p);
  bone.getWorldQuaternion(_q2);
  _q1.multiply(_q2);                                              // wanted, in the world
  bone.parent.getWorldQuaternion(_q3).invert();
  _q1.premultiply(_q3);
  _q0.copy(bone.quaternion);
  bone.quaternion.copy(_q0).slerp(_q1, k);
  bone.updateMatrixWorld(true);
}
export function handTo(actor, side, target, { seconds = 0.6, elbow = 0.35, turn = null } = {}) {
  if (!actor || !actor.character || !actor.character.bones) return { to() {}, off() {} };
  const prev = actor.postPose;
  let aim = target, k = 0, want = 1, rate = 1 / Math.max(0.05, seconds), dead = false;
  const smooth = new THREE.Vector3();
  let started = false;
  const mine2 = (ch, dt, t) => {
    if (prev) prev(ch, dt, t);
    if (dead) return;
    k = want > k ? Math.min(want, k + dt * rate) : Math.max(want, k - dt * rate);
    if (k <= 0 && want <= 0) { dead = true; if (actor.postPose === mine2) actor.postPose = prev; return; }
    const b = ch.bones, sh = b['shoulder' + side], el = b['elbow' + side], ha = b['hand' + side];
    const v = typeof aim === 'function' ? aim() : aim;
    if (!sh || !el || !ha || !v) return;
    if (!started) { smooth.copy(v); started = true; } else smooth.lerp(v, 1 - Math.exp(-14 * Math.max(dt, 1e-3)));
    sh.updateWorldMatrix(true, true);
    sh.getWorldPosition(_s); el.getWorldPosition(_e); ha.getWorldPosition(_t);
    const a = _s.distanceTo(_e), c = _e.distanceTo(_t);
    _d.copy(smooth).sub(_s);
    const dist = clamp(_d.length(), 0.12, (a + c) * 0.985);
    _d.normalize();
    const ca = clamp((a * a + dist * dist - c * c) / (2 * a * dist), -1, 1), h = a * Math.sqrt(1 - ca * ca);
    // the elbow hangs down and a little out
    const yaw = actor.yaw || 0, out = side === 'R' ? 1 : -1;
    _p.set(Math.cos(yaw) * elbow * out, -1, -Math.sin(yaw) * elbow * out);
    _p.addScaledVector(_d, -_p.dot(_d)).normalize();
    const E2 = _e.copy(_s).addScaledVector(_d, a * ca).addScaledVector(_p, h).clone();
    const T2 = _t.copy(_s).addScaledVector(_d, dist).clone();
    const e = k * k * (3 - 2 * k);
    aimBone(sh, el, E2, e);
    aimBone(el, ha, T2, e);
    const w = turn && turn();
    if (w) turnHand(side, el, ha, w.fingers, w.palm, e);
  };
  actor.postPose = mine2;
  return {
    to(v, t) { aim = v; if (t !== undefined) turn = t; },
    off(s = 0.5) { want = 0; rate = 1 / Math.max(0.05, s); },
    get k() { return k; },
  };
}
/** The hand itself: which way its fingers point and which way its palm faces (world). The forearm takes most of the twist. */
const _hx = new THREE.Vector3(), _hy = new THREE.Vector3(), _hz = new THREE.Vector3(), _hm = new THREE.Matrix4(), _hq = new THREE.Quaternion(), _hr = new THREE.Quaternion(), _ht = new THREE.Quaternion(), UPY = new THREE.Vector3(0, 1, 0);
function handQ(side, fingers, palmDir, out) {
  _hy.copy(fingers).normalize().negate();                         // the bone runs along -Y to the fingers; the right palm is -X, the left +X
  _hx.copy(palmDir).multiplyScalar(side === 'R' ? -1 : 1);
  _hx.addScaledVector(_hy, -_hx.dot(_hy)).normalize();
  _hz.crossVectors(_hx, _hy);
  return out.setFromRotationMatrix(_hm.makeBasis(_hx, _hy, _hz));
}
function turnHand(side, el, ha, fingers, palmDir, k) {
  handQ(side, fingers, palmDir, _hq);
  _hr.copy(el.getWorldQuaternion(_ht).invert()).multiply(_hq);
  let a = 2 * Math.atan2(_hr.y, _hr.w);
  if (a > Math.PI) a -= 2 * Math.PI; else if (a < -Math.PI) a += 2 * Math.PI;
  el.quaternion.multiply(_ht.setFromAxisAngle(UPY, a * 0.7 * k));
  el.updateWorldMatrix(false, false);
  _hr.copy(el.getWorldQuaternion(_ht).invert()).multiply(_hq);
  ha.quaternion.slerp(_hr, k);
  ha.updateMatrixWorld(true);
}
/** For handTo(): where the wrist has to be for this hand's finger and thumb to meet at `point` ({ fingers, palm }: how it is turned). */
export function pinchAt(actor, side, point, way, out = new THREE.Vector3()) {
  const ha = actor && actor.character && actor.character.bones && actor.character.bones['hand' + side];
  const a = fingertip(actor, side, 'in', _pa), b = fingertip(actor, side, 'th', _pb);
  if (!ha || !a || !b) return out.copy(point);
  ha.worldToLocal(a.add(b).multiplyScalar(0.5));
  return out.copy(point).sub(a.applyQuaternion(handQ(side, way.fingers, way.palm, _hq)));
}
const _pa = new THREE.Vector3(), _pb = new THREE.Vector3();
/** The end of one of somebody's fingers ('in' 'mi' 'ri' 'pi' 'th'), in the world; null while they have no hands to speak of. */
export function fingertip(actor, side, finger, out = new THREE.Vector3()) {
  const x = actor && actor.character && actor.character.body && actor.character.body.x, b = x && (x[finger + 'C' + side] || x[finger + 'B' + side]);
  return b ? b.localToWorld(out.set(0, -0.022, 0)) : null;
}
const _pp = new THREE.Vector3();
export function palm(side = 'L', ahead = 0.42, down = 0.36, across = 0.1) {
  const p = G.player, s = side === 'L' ? -1 : 1;
  const real = p.hands && p.hands.at ? p.hands.at(side, _pp) : null;             // the hand that is in the picture, wherever the eyes point
  if (real) return real;
  const fx0 = -Math.sin(p.yaw), fz0 = -Math.cos(p.yaw);
  return _pp.set(p.eye.x + fx0 * ahead - fz0 * across * s, p.eye.y - down, p.eye.z + fz0 * ahead + fx0 * across * s);
}

/** For handTo(): the wrist, when somebody's hand (theirs) has hold of the player's: palm on palm, not wrist on palm. */
export function clasp(actor, side = 'R', mySide = 'L', back = 0.07, up = -0.045) {
  const v = new THREE.Vector3(), s = new THREE.Vector3();
  return () => {
    v.copy(palm(mySide));
    const b = actor && actor.character && actor.character.bones && actor.character.bones['shoulder' + side];
    if (b) { b.getWorldPosition(s).sub(v); const d = s.length() || 1; v.addScaledVector(s, back / d); }
    v.y += up;
    return v;
  };
}

/** Put a small thing in somebody's hand. Returns take-away(). */
export function inHand(ctx, actor, side, obj, { x = 0, y = -0.05, z = -0.03, rx = 0, ry = 0, rz = 0 } = {}) {
  const sock = obj && actor && actor.character && actor.character.sockets && actor.character.sockets['hand' + side];
  if (!sock) return () => {};
  safe(() => { sock.add(obj); obj.position.set(x, y, z); obj.rotation.set(rx, ry, rz); obj.visible = true; });
  let on = true;
  const off = () => { if (!on) return; on = false; safe(() => ctx.removeProp(obj)); safe(() => obj.removeFromParent()); };
  ctx.onCleanup(off);
  return off;
}
/** In front of somebody: `side` metres to their right, `y` up, `ahead` metres out. */
export function before(actor, side, y, ahead, out = new THREE.Vector3()) {
  const yw = (actor.character && actor.character.root ? actor.yaw : actor.yaw) || 0;
  return out.set(actor.pos.x - Math.sin(yw) * ahead + Math.cos(yw) * side, y, actor.pos.z - Math.cos(yw) * ahead - Math.sin(yw) * side);
}
/**
 * The last thing you see through the porthole: she thinks you have gone. Out of her pocket comes something small; she
 * looks at it; it goes back.
 */
export async function fromHerPocket(ctx, dani, types, { opts = {}, hold = 2.0, y = 1.22, pose = {} } = {}) {
  if (!dani) return;
  dani.setAnim('still', { fade: 0.6 });
  dani.lookAt(null);
  face(dani, 'neutral', 1, 0.7);
  await ctx.sleep(0.7);
  const at = V(0, 0, 0);
  let high = 0;
  // up under her chin, never in front of her face: the glass shows her from the collar to the hair and nothing below that
  const o0 = V(0, 0, 0), f0 = V(0, 0, 0), p0 = V(0, 0, 0);
  const way = (x, dy, z, v) => { before(dani, x, dy, z, v); return v.sub(before(dani, 0, 0, 0, o0)); };
  const arm = handTo(dani, 'R', () => before(dani, 0.17 - 0.03 * high, 0.86 + (y - 0.86) * high, 0.14 + 0.10 * high, at), {
    seconds: 0.5, turn: () => (high > 0 ? { fingers: way(-0.75 * high, -1 + 1.18 * high, 0.30 * high, f0), palm: way(-0.4 * (1 - high), 0.5 * high, -0.85 * high - 0.1, p0) } : null),
  });
  sound(ctx, ['sleeve', 'cloth'], { pos: V(dani.pos.x, 1, dani.pos.z), volume: 0.4 });
  await ctx.sleep(0.55);
  const obj = prop(ctx, types, { at: { x: dani.pos.x, z: dani.pos.z }, y: 1, opts });
  const away = inHand(ctx, dani, 'R', obj, pose);
  await over(ctx, 0.8, (k) => { high = k; });
  dani.lookAt(before(dani, 0.05, y - 0.02, 0.30, _pp2));
  gaze(dani, null);
  face(dani, 'sad', 0.8, 0.8);
  await ctx.sleep(hold);
  await over(ctx, 0.7, (k) => { high = 1 - k; });
  away();
  arm.off(0.5);
  dani.lookAt(null);
  face(dani, 'neutral', 1, 0.4);
}
const _pp2 = new THREE.Vector3();
