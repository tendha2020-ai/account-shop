// nights/cold.js — twelve seconds before MONDAY, once, on the very first Clock in (solo; a tap or any key skips it).
// Somebody is lying in Side Room 9. A lamp. A pair of gloved hands puts an unwrapped mint down beside the pillow. The
// monitor slows, holds one note, and is switched off. Nobody is seen and nobody speaks: the player has the picture
// before they have a reason for it, and gets it back on Friday from the same pillow.
//
// story.js begin() awaits coldOpen(ctx) before the night card and before Night 1 dresses the ward. It leaves the
// picture black, the seat empty, nobody spawned and every lamp as lightsApi.eve() sets it (begin() calls that again).

import { THREE, G } from '../core.js';
import * as INPUT from '../input.js';
import { fx as FX } from '../render.js';
import { personReady } from '../people.js';
import { handTo, key, sound, narrow, reduceMotion } from './stage.js';

const SEEN = 'dgit.cold.v1';
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const safe = (fn, fb) => { try { return fn(); } catch (err) { if (G.debug) console.warn('[cold]', err); return fb; } };

/** First time ever, alone. The test bench (?debug) only sees it when it asks (?cold). */
export function wantsCold() {
  if (typeof location !== 'undefined' && /[?&]cold\b/.test(location.search)) return true;
  if (G.debug || (G.net && G.net.duo)) return false;
  return !safe(() => localStorage.getItem(SEEN), '1');
}

const PILLOW = { x: 58.28, z: 12.92 };                 // the head end of Bed 9
const TOP = V(58.40, 0.79, 12.17);                      // the edge of the bedside cabinet, nearest the pillow
const STANDS = { x: 57.98, z: 11.86 };                   // whoever it is

export async function coldOpen(ctx) {
  const p = G.player, hud = G.hud;
  if (!p) return;
  // whoever stands there must be himself: black, with the line that shows something is coming, for six seconds at most;
  // later than that and Monday simply begins (and this is shown the next time)
  const ready = () => safe(() => personReady('gideon_r9'), false);
  if (!ready()) {
    const t1 = performance.now(), waited = () => (performance.now() - t1) / 6000;
    const got = ctx.until(() => ready() || waited() >= 1, 8);
    if (hud && hud.titleCard) await hud.titleCard({ seconds: 0.5, until: got, progress: () => Math.min(1, waited()) }); else await got;
    if (!ready()) return;
  }
  safe(() => localStorage.setItem(SEEN, '1'));
  // a real tap or key, twice (the first one says so): a thumb that rests on the glass or drags is not a wish to leave
  let skip = false, asked = false, down = null;
  const t0 = performance.now();
  const onSkip = () => {
    if (performance.now() - t0 < 700) return;
    if (asked) { skip = true; return; }
    asked = true;
    safe(() => hud.toast(G.isTouch ? 'Tap again to skip' : 'Press again to skip', 2.5));
  };
  const listen = {
    keydown: (e) => { if (!e.repeat && e.key !== 'Escape') onSkip(); },
    pointerdown: (e) => { down = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() }; },
    pointerup: (e) => { const d = down; down = null; if (d && d.id === e.pointerId && performance.now() - d.t < 400 && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 14) onSkip(); },
  };
  for (const k in listen) window.addEventListener(k, listen[k], true);
  const offs = [() => { for (const k in listen) window.removeEventListener(k, listen[k], true); }];
  // nothing on the glass but the picture: no stick, no buttons, no "rotate your phone"
  const turn = typeof document !== 'undefined' ? document.querySelector('.dg-rotate') : null;
  const bare = () => { safe(() => INPUT.setTouchVisible(false)); if (turn) turn.classList.add('is-quiet'); };
  bare();
  // …and not before MONDAY has been and gone either: they come back with the ward, not on the black before the card
  const stopBare = ctx.every(0.25, bare);
  let given = false;
  const giveBack = () => {
    if (given) return;
    given = true;
    stopBare();
    safe(() => INPUT.setTouchVisible(true));
    if (turn) { turn.classList.remove('is-quiet'); setTimeout(() => turn.classList.add('is-quiet'), 8000); }
  };
  ctx.onCleanup(giveBack);
  offs.push(() => { Promise.resolve(ctx.cardDone).then(giveBack); });
  const drop = () => { while (offs.length) safe(offs.pop()); };
  ctx.onCleanup(drop);
  const sleep = async (s) => { const end = G.time + s; await ctx.until(() => skip || G.time >= end, s + 1); return !skip; };

  safe(() => hud.setClock(null));
  safe(() => hud.setReticle && hud.setReticle('none'));
  ctx.lights.setHall(10, 0, { instant: true });
  for (const id of ['S1', 'S2', 'S3', 'S4', 'R8', 'R9_in_use']) ctx.light(id, false, { instant: true });
  const lampWas = safe(() => G.level.lights.get('R9_lamp').on, false);
  ctx.light('R9_lamp', true, { instant: true, intensity: 0.3 });
  offs.push(() => ctx.light('R9_lamp', !!lampWas, { instant: true, intensity: 1 }));
  const bed = ctx.api('r9_bed');
  const bedWas = bed && bed.state;
  safe(() => { if (bed) { bed.setState && bed.setState('backrest'); bed.setOccupant && bed.setOccupant('legs'); } });
  offs.push(() => { if (bed) { bed.setOccupant && bed.setOccupant(false); bed.setState && bed.setState(bedWas || 'made'); } });
  const canRun = p.canRun, canInteract = p.canInteract, torch = p.hasFlashlight;
  p.canRun = false; p.canInteract = false; p.hasFlashlight = false;
  ctx.seat({ x: PILLOW.x, z: PILLOW.z, yaw: -0.08 }, { id: 'cold', yaw: -0.08, pitch: -0.24, eyeY: 1.06, lookLimit: { yaw: 0.3, pitch: 0.16 }, canExit: false, allowInteract: false, hides: false, exitPrompt: '' });
  p.yaw = -0.08; p.pitch = -0.24;
  if (!reduceMotion()) { narrow(ctx, 14); offs.push(() => narrow(ctx, 0)); }
  offs.push(() => { ctx.unseat(); p.canRun = canRun; p.canInteract = canInteract; p.hasFlashlight = torch; p.frozen = false; FX.blur = 0; });
  const who = ctx.spawn('gideon', 'r9', { x: STANDS.x, z: STANDS.z });
  if (who) {
    who.autoLook = false; who.solid = false; who.repose = false;
    safe(() => who.teleport({ x: STANDS.x, z: STANDS.z }, Math.PI - 0.2));
    safe(() => who.setAnim('idle', { fade: 0 }));
    offs.push(() => ctx.despawn(who));
  }
  const k = key(ctx, 'cold', { pos: V(58.9, 1.15, 12.6), color: 0xffcf95, intensity: 0.16, distance: 1.9, fade: 0 });
  offs.push(() => k.off(0));
  safe(() => ctx.audio.setMuffle(0.45, 0.05));
  offs.push(() => ctx.audio.setMuffle(0, 0.4));
  const beep = ctx.loop('monitor_beep', { pos: V(57.6, 1.1, 14.3), rate: 0.85, volume: 0.5, bubble: true });
  let flat = null;
  offs.push(() => { beep.stop(0); if (flat) flat.stop(0); });

  // the eyes come open, not all the way
  FX.blur = 0.8;
  const clear = ctx.every(0, () => { safe(() => hud.setClock(null)); FX.blur = Math.max(0.16, FX.blur - G.dt * 0.24); });
  offs.push(clear);
  run: {
    if (!await sleep(1.3)) break run;
    ctx.fade(0, 1.4);
    if (!await sleep(2.0)) break run;
    // two gloved fingers and a mint
    sound(ctx, ['sleeve', 'cloth'], { pos: TOP, volume: 0.35 });
    const mint = ctx.prop('mint', { at: { x: TOP.x, z: TOP.z }, y: TOP.y, id: 'cold_mint', rot: 0.4 });
    if (mint) { mint.visible = false; offs.push(() => ctx.removeProp(mint)); }
    const over = V(TOP.x - 0.04, TOP.y + 0.24, TOP.z - 0.06), down = V(TOP.x - 0.02, TOP.y + 0.1, TOP.z - 0.05);
    const arm = who ? handTo(who, 'L', over, { seconds: 1.0 }) : null;
    if (arm) offs.push(() => arm.off(0));
    if (!await sleep(1.3)) break run;
    if (arm) arm.to(down);
    if (!await sleep(0.55)) break run;
    if (mint) mint.visible = true;
    sound(ctx, ['mint_drop', 'click'], { pos: TOP, volume: 0.6 });
    beep.setRate(0.55);
    if (!await sleep(0.5)) break run;
    if (arm) arm.to(over);
    if (!await sleep(0.7)) break run;
    if (arm) arm.off(1.1);
    // you would like to look up
    if (!reduceMotion()) safe(() => p.lookAt(V(TOP.x, TOP.y + 0.12, TOP.z), 1.4));
    beep.setRate(0.36);
    if (!await sleep(2.3)) break run;
    beep.stop(0);
    flat = ctx.loop('flatline', { pos: V(57.6, 1.1, 14.3), volume: 0.4, bubble: true });
    const dim = ctx.every(0, () => { FX.fade = Math.min(0.8, FX.fade + G.dt * 0.34); });
    offs.push(dim);
    if (!await sleep(2.4)) break run;
    flat.stop(0);
    ctx.sound('click', { pos: V(57.6, 1.1, 14.3), volume: 1.0 });
  }
  FX.fade = 1;
  drop();
  if (!skip) await ctx.sleep(1.1);
}
