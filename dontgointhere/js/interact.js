// interact.js — registry of things the player can use with the one context button.
// level.js registers doors and props, story scripts register task objects.
// player.js asks findBest() every frame, shows the prompt and fires onInteract.

import { THREE, G, events } from './core.js';

const all = new Set();
const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();
const NO_OPTS = {};

/**
 * addInteractable(def) -> handle (the same object, mutable)
 *   id         string, unique enough for scripting ("door:room_7", "task:meds_cart")
 *   pos        THREE.Vector3 | THREE.Object3D | () => THREE.Vector3   world position to aim at
 *   radius     max distance from the camera, metres (default 1.9)
 *   angle      max angle off the view centre, radians (default 0.42; touch gets a little more)
 *   prompt     string | () => string | null      text after the key hint, e.g. "Open door"
 *   enabled    boolean | () => boolean           (default true)
 *   needsLOS   boolean, blocked by walls/closed doors (default true)
 *   priority   number, higher wins ties (default 0)
 *   hold       seconds the button must be held (default 0 = a tap). Progress is kept if the
 *              player lets go (handle.progress 0..1) and only resets when the hold completes.
 *   onInteract (handle) => void
 */
export function addInteractable(def) {
  const h = {
    id: def.id || 'thing',
    pos: def.pos,
    radius: def.radius ?? 1.9,
    angle: def.angle ?? 0.42,
    prompt: def.prompt ?? 'Use',
    enabled: def.enabled ?? true,
    needsLOS: def.needsLOS ?? true,
    priority: def.priority ?? 0,
    hold: def.hold ?? 0,
    progress: 0,
    onInteract: def.onInteract || null,
    data: def.data || null,
  };
  all.add(h);
  return h;
}

export function removeInteractable(handle) {
  if (handle) all.delete(handle);
}

export function getInteractable(id) {
  for (const h of all) if (h.id === id) return h;
  return null;
}

export function listInteractables() {
  return [...all];
}

export function interactablePos(h, out = new THREE.Vector3()) {
  const p = h.pos;
  if (!p) return out.set(0, -999, 0);
  if (typeof p === 'function') return out.copy(p());
  if (p.isObject3D) return p.getWorldPosition(out);
  return out.copy(p);
}

export function isEnabled(h) {
  return typeof h.enabled === 'function' ? !!h.enabled() : !!h.enabled;
}

export function promptOf(h) {
  return typeof h.prompt === 'function' ? h.prompt() : h.prompt;
}

/**
 * Best interactable for a camera at camPos looking along camDir (unit vector).
 * Returns the handle or null.
 * round: whichever way you look (during an emote): the highest priority, then the nearest. only: this one or none.
 */
export function findBest(camPos, camDir, { round = false, only = null } = NO_OPTS) {
  let best = null;
  let bestScore = -Infinity;
  const slack = G.isTouch ? 1.35 : 1;
  for (const h of all) {
    if ((only && h !== only) || !isEnabled(h)) continue;
    interactablePos(h, tmp);
    tmp2.subVectors(tmp, camPos);
    const d = tmp2.length();
    if (d > h.radius) continue;
    let ang = 0;
    if (d > 0.25) {
      tmp2.multiplyScalar(1 / d);
      ang = Math.acos(Math.min(1, Math.max(-1, tmp2.dot(camDir))));
      if (round || only) ang = 0; else if (ang > h.angle * slack) continue;
    }
    if (h.needsLOS && G.world && d > 0.3) {
      // walls and closed doors block; aim slightly short so a door's own slab doesn't block itself
      const hit = G.world.raycast(camPos, tmp2, d - 0.25);
      if (hit && hit.box && hit.box.owner !== h && hit.box.interactId !== h.id) continue;
    }
    const score = h.priority * 10 - ang * 3 - d * 0.5;
    if (score > bestScore) { bestScore = score; best = h; }
  }
  return best;
}

/**
 * Fire an interactable as if the player pressed the button on it.
 * opts.remote (duo, js/remote.js): the partner completed it on their machine — the local player's distance / line of
 * sight do not matter (handle.canRemote() decides when present) and the 'interact' event carries remote: true so it is
 * never sent back. Shared handles (handle.share, set by story.js ctx.tap for task interactables) are what remote.js
 * sends to the partner when they are fired locally.
 */
export function trigger(handle, opts) {
  const remote = !!(opts && opts.remote);
  if (!handle) return false;
  // remote: only shared tasks, and only when their canRemote() agrees (never a door / readable / standing prompt)
  if (remote ? !(handle.share === true && (handle.canRemote ? handle.canRemote() : isEnabled(handle))) : !isEnabled(handle)) return false;
  handle.progress = 0;
  if (handle.onInteract) {
    try { handle.onInteract(handle); } catch (err) { console.error('[interact]', handle.id, err); }
  }
  events.emit('interact', remote ? { id: handle.id, handle, remote: true, from: opts.from || null } : { id: handle.id, handle });
  return true;
}

/**
 * Advance a hold interactable while the button is down. Returns true on the frame it completes
 * (and fires it). player.js calls this every frame the button is held on `handle`.
 */
export function holdTick(handle, dt) {
  if (!handle || !isEnabled(handle)) return false;
  if (!(handle.hold > 0)) return false;
  handle.progress = Math.min(1, handle.progress + dt / handle.hold);
  if (handle.progress >= 1) { trigger(handle); return true; }
  return false;
}
