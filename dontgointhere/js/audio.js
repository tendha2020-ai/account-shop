// audio.js — everything you hear in "Dont Go In There".
// The sounds are recordings (assets/sfx, assets/music; the list is samples.js): several takes of each, never the same
// one twice running, played in the room you are standing in. The score is written for this game and played by recorded
// instruments. The synthesiser this file began as is still here (section 4), but only for a file that did not come.
// Nothing is created until unlockAudio() runs inside a user gesture; without an
// AudioContext the whole module is a silent no-op with the same API.
//
// EXPORTS
//   initAudio()                      subscribe to settings; safe before any gesture
//   unlockAudio() → bool             call from a tap/click/key handler (idempotent; also resumes)
//   isAudioReady() → bool
//   setMasterVolume(v 0..1)          also follows the 'settings' event
//   setListener(pos, yaw)            every frame: camera position + yaw
//   play(name, opts) → handle        { stop(fade = 0.05), setVolume(v, ramp), setPos(vec3) }
//        opts: pos (Vector3 → spatial), volume = 1, rate = 1, delay = 0, maxDist (per sound, default 30),
//              muffled = false (behind a wall/door), occlude = true (auto-muffle behind walls via G.world),
//              wet (reverb send), carry 0..1 (how well it travels down the hall; per sound), ambient = false (ducks)
//   loop(name, opts) → handle        { setVolume(v, ramp = 0.3), setPos(vec3), setRate(r), stop(fade = 0.5) }
//        same opts, plus bubble (true: survives duck()). Safe before unlock: it starts when audio does.
//        rate = pitch, or event speed for rhythmic loops (wheel_*: speed / nominal speed; monitor_beep: bpm / 60 or bpm).
//   setAmbience(mood, seconds = 3)   'silence' | 'calm' | 'uneasy' | 'dread' | 'chase' | 'room' | 'ending'
//        calm → uneasy → dread: the same tired building getting worse (far doors, pipes, feet on another floor;
//        never a wheel, keys, a whisper or a scream: those belong to the story). chase has no beat of its own and
//        keeps out of the hum's register. room is Side Room 9: warm, close, quiet.
//   setWeather(kind, opts)           'dry' | 'drizzle' | 'rain' | 'storm'  { seconds = 4, volume = 1, thunder = true }
//   thunder(opts)                    emits 'thunder' { delay, intensity } now, plays the roll after `delay`
//   setHeartbeat(bpm, volume = 1)    0 = off; emits 'heartbeat' { bpm, volume } on every beat (also without audio)
//   setDread(v 0..1, opts)           one call: the score's three layers by level, heartbeat 60..130 bpm from 0.25,
//                                    breath above 0.6. opts { drone, heartbeat, breath } = false to leave one alone
//   step(who, opts) → handle         one footstep: { pos, surface, foot, gait, volume } (see FEET)
//   cue(name, { volume, fade })      a set piece of the score → { stop(fade), done }: title line dawn_1..4 found_1..4 promise reveal catch
//                                    ride waltz_full; or any recording, outside the world
//   playVoice(buffer, opts)          recorded speech { mode: near distant phone pa muffled masked, pos, volume, offset } → { stop(fade), ended }
//   playVoiceBreath({ mode, pos })   a breath where a line should have been
//   decode(bytes, { rate })          → Promise<AudioBuffer | null>; before the first gesture too
//   voice(speaker, text, opts) → Promise     no clip for this line: a breath, and the time it would have taken
//   registerVoice(id, cfg)           { rate, volume }: how fast a speaker talks (timing only)
//   duck(amount 0..1, seconds = 1)   the silence bubble: closes moods, weather, far events and background loops
//   muteAll(seconds = 3) → Promise   every bus to zero, then back
//   setMuffle(amount 0..1, seconds)  global low-pass over the world (sedation, hiding)
//   giving() → 0 | 1 | 2             somebody speaks: nobody | close by or on a wire | far off, behind glass or a mask (what gives way, GIVE)
//   cueOn() → bool                   a set piece of the score is playing (cue)
//   onGive(fn)                       fn() at once when giving() or cueOn() changes (tunes.js)
//   afterCurtain('n1') → Promise     when that night can be seen: what it does not need to begin waits for this
//   stopAll(fade = 0.5)              one-shots, loops, voice, heartbeat, dread, weather off; duck open; ambience → silence
//   suspend() / resume()             pause / tab hidden (UI sounds still play while suspended)
//   SOUND_NAMES, LOOP_NAMES, AMBIENCE_MOODS, audioDebug(), renderOffline(name, opts), createEngine(ctx)
//
// SOUND NAMES ((L) = loop; unknown names warn once and are silent; common synonyms are accepted, see ALIAS)
//   feet      step_tile step_run step_npc step_wet step_limp (Gideon: step + drag) step_drag step_shuffle (Edie)
//   doors     door_open door_close door_locked door_unlock door_creak door_slam door_heavy lock_click push_bar
//             knock bang locker_open drawer curtain
//   signature wheel_loaded(L) wheel_empty(L) wheel_squeak  hum_waltz(L) radio_waltz(L) hum_dani  keys_gideon keys_dani keys
//   ward      monitor_beep(L) monitor_alarm(L) flatline(L) beep  ventilator(L) oxygen_hiss(L) call_buzz(L)
//             light_buzz(L) light_tick light_pop switch  clock_tick(L) clock_tick_loud  vent(L) fridge_hum(L)
//             tv_static(L) static_burst  drip(L) tap_run(L) water_wash(L) bath_run(L)  wind_gap(L)
//   station   kiosk_beep reader_ok reader_deny printer clock_in  phone_ring(L) phone_pickup ringback(L) dial_tone(L)
//             ringtone_mobile(L)  pa_chime pa_voice pa_announce pa_open  kettle pour_tea cup_down
//   lift      elevator_ding elevator_door elevator_hum(L) lift_motor(L) lift_jolt
//   weather   rain_drizzle(L) rain(L) rain_storm(L) thunder        (normally through setWeather / thunder())
//   body      breath(L) breath_scared(L) breath_dread(L) slat_breath gasp heartbeat heart_stop tinnitus cough moan
//             whisper(L) whisper_one scream_far
//   hands     pickup paper page_turn cloth clap_tiny pills mop wrapper (mint) click grab hiss_inject chain_rattle metal_clatter
//             gurney_roll(L) drag(L) stab thud saw(L) pipe_knock scrape
//   score     stinger_soft stinger_hard stinger_reveal riser drone_low(L) hum_room(L) chime ui_click ui_hover
//
// THE SILENCE BUBBLE: duck() closes the background — moods, weather, far events and loops such as light_buzz,
// vent, monitor_beep, ventilator, oxygen_hiss, clock_tick, drip. One-shots, voices, the heartbeat and the loops
// that are an event or a person (wheel_*, hum_waltz, radio_waltz, ringtone_mobile, call_buzz, phone tones, taps,
// breath, flatline, monitor_alarm) stay. Override either way with { bubble: true | false }: Room 9's own
// monitor needs loop('monitor_beep', { pos, bubble: true }).
// DISTANCE: the signature sounds carry the length of the hall (wheel 70 m, hum 60 m, ringtone 70 m, far doors
// 60 m, keys 45–50 m) and fall off gently; everything else is gone by 30 m or less.
//
// NEW NAMES (recordings only): comb ring_down fob_watch knock_wall fingers_unpick mint_drop bulb_squeak trolley_hit chair_roll chair_hit
// lights_day breaker_trip marker badge_glass mic_feedback sheet_slide pencil sleeve torch_dead breath_hold breath_out breath_in
// breath_fast whimper gulp wood_creak thunder_near thunder_far hum_close hum_duet(L; pass { sync: the hum's handle })
//
// Layout of this file:
//   1. engine      createEngine(ctx): buses, the rooms' reverb, compressor, soft clip
//   2. Patch       a tiny node-graph builder every sound is written into (works on any BaseAudioContext)
//   3. fallback    the old synth kit and library: def(name, { make(p, opts) }), trims, reach and aliases
//   4. recordings  the bank (loading, takes, loops), layers, what a name means as recordings
//   5. building    the room's own air, far events, the score by dread, the chase, the heart
//   6. public API  play / loop / step / cue / playVoice / setAmbience / setDread / ...

import { G, events, clamp, clamp01 } from './core.js';
import { SAMPLES } from './samples.js';

const TAU = Math.PI * 2;
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
const chance = (p) => Math.random() < p;
const warned = new Set();
function warnOnce(msg) {
  if (warned.has(msg)) return;
  warned.add(msg);
  console.warn('[audio] ' + msg);
}

/* ================================================================== engine */

function noiseBuffer(ctx, kind, seconds) {
  const sr = ctx.sampleRate;
  const n = Math.floor(sr * seconds);
  const x = Math.floor(sr * 0.2);                 // overlap used to make the loop seamless
  const d = new Float32Array(n + x);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, br = 0;
  for (let i = 0; i < n + x; i++) {
    const w = Math.random() * 2 - 1;
    if (kind === 'pink') {
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.96900 * b2 + w * 0.1538520; b3 = 0.86650 * b3 + w * 0.3104856;
      b4 = 0.55000 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.0168980;
      d[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
      b6 = w * 0.115926;
    } else if (kind === 'brown') {
      br = (br + 0.02 * w) / 1.02;
      d[i] = br;
    } else {
      d[i] = w;
    }
  }
  const buf = ctx.createBuffer(1, n, sr);
  const out = buf.getChannelData(0);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    let v = d[i];
    if (i < x) {                                  // equal-power blend of the tail into the head
      const a = (i / x) * Math.PI * 0.5;
      v = v * Math.sin(a) + d[n + i] * Math.cos(a);
    }
    out[i] = v;
    sum += v * v;
  }
  const k = 0.25 / Math.sqrt(sum / n || 1);       // every noise colour has RMS 0.25
  for (let i = 0; i < n; i++) out[i] = clamp(out[i] * k, -1, 1);
  return buf;
}

/** Dust and a tired valve: sparse clicks of every size, a few of them doubled (looped under the radio). */
function crackleBuffer(ctx, seconds) {
  const sr = ctx.sampleRate, n = Math.floor(sr * seconds);
  const buf = ctx.createBuffer(1, n, sr), d = buf.getChannelData(0);
  const pop = (i, a) => {
    const w = 1 + ((Math.random() * 4) | 0), s = Math.random() < 0.5 ? -1 : 1;
    for (let k = 0; k < w && i + k < n; k++) d[i + k] += s * a * (1 - k / w);
    if (i + w < n) d[i + w] -= s * a * 0.35;                       // each click swings back once
  };
  for (let t = 0.01; t < seconds - 0.02;) {
    const big = Math.random() < 0.08;
    pop(Math.floor(t * sr), big ? rnd(0.4, 0.7) : rnd(0.04, 0.4) * rnd(0.3, 1));
    if (Math.random() < 0.2) pop(Math.floor((t + rnd(0.004, 0.02)) * sr), rnd(0.05, 0.3));
    t += -Math.log(1 - Math.random()) / 16;                        // about sixteen a second, bunched like real dust
  }
  return buf;
}

function softClipCurve() {
  // input u in [-1, 1] stands for a signal x = 2u; linear up to T, then tanh into a 0.97 ceiling
  const N = 4097, c = new Float32Array(N), T = 0.72, L = 0.97;
  for (let i = 0; i < N; i++) {
    const x = ((i / (N - 1)) * 2 - 1) * 2;
    const a = Math.abs(x);
    const y = a <= T ? a : T + (L - T) * Math.tanh((a - T) / (L - T));
    c[i] = x < 0 ? -y : y;
  }
  return c;
}

/* ---- rooms ---- */

// The reverb is the room you are standing in. No impulse response of a real ward is in the public domain, so
// these are worked out from the ward's own measurements: every wall reflection for the first 80 ms (mirror images of
// a source in a box that size), then a tail that dies at a different speed low, middle and high.
//   box [m], rt [s] low / middle / high, bounce (how much a wall gives back), wet (level of the return)
const ROOM_KINDS = {
  corridor: { box: [40, 3, 2.7], rt: [1.7, 1.75, 0.8], bounce: 0.86, wet: 1, seconds: 2.0 },
  tile: { box: [5, 6, 2.7], rt: [0.95, 1.35, 1.0], bounce: 0.93, wet: 1.15, seconds: 1.5 },
  soft: { box: [8, 6, 2.7], rt: [0.55, 0.38, 0.2], bounce: 0.6, wet: 0.5, seconds: 0.6 },
  low: { box: [20, 3, 2.4], rt: [2.7, 1.9, 0.7], bounce: 0.9, wet: 1.2, seconds: 2.4 },
  lift: { box: [2.6, 2.6, 2.3], rt: [0.5, 0.42, 0.3], bounce: 0.9, wet: 0.9, seconds: 0.6 },
};
const ROOM_KIND = {
  corr_main: 'corridor', corr_west: 'corridor', corr_south: 'corridor', bay_a: 'corridor', bay_b: 'corridor', bay_c: 'corridor',
  nurses_station: 'corridor', lift_lobby: 'low', service_lobby: 'low', b_corridor: 'low', lift_car: 'lift', b_lift_car: 'lift',
  sluice: 'tile', bathroom: 'tile', kitchen: 'tile', treatment_room: 'tile', mortuary: 'tile',
  staff_room: 'soft', day_room: 'soft', relatives_room: 'soft', side_room_8: 'soft', side_room_9: 'soft', room9_lobby: 'soft', store: 'soft',
};
const roomIdAt = (x, z) => { try { return (G.level && G.level.roomAt && G.level.roomAt(x, z)) || null; } catch (err) { return null; } };

function roomImpulse(ctx, spec, channels) {
  const sr = ctx.sampleRate, n = Math.floor(sr * spec.seconds), buf = ctx.createBuffer(channels, n, sr);
  const [X, Y, Z] = spec.box, src = [X * 0.42, Y * 0.35, 1.2], ear = [X * 0.52, Y * 0.6, 1.62], c = 343;
  for (let ch = 0; ch < channels; ch++) {
    const d = buf.getChannelData(ch), side = (ch ? 1 : -1) * (channels > 1 ? 0.09 : 0);
    // the first bounces
    const N = Math.min(12, Math.ceil(28 / Math.min(X, Y, Z)));
    for (let i = -N; i <= N; i++) for (let j = -N; j <= N; j++) for (let k = -3; k <= 3; k++) {
      const order = Math.abs(i) + Math.abs(j) + Math.abs(k);
      if (!order || Math.abs(i) * X + Math.abs(j) * Y > 34) continue;
      const x = (i % 2 ? X - src[0] : src[0]) + i * X - ear[0];
      const y = (j % 2 ? Y - src[1] : src[1]) + j * Y - ear[1] + side;
      const z = (k % 2 ? Z - src[2] : src[2]) + k * Z - ear[2];
      const r = Math.hypot(x, y, z), t = r / c;
      if (t > 0.085) continue;
      const a = Math.pow(spec.bounce, order) / Math.max(1, r) * 1.6 * (1 - t / 0.1), p = t * sr, m = p | 0, f = p - m;
      // each bounce takes a little off the top: spread over more samples the later it comes
      const w = Math.min(6, 1 + order);
      for (let q = 0; q < w && m + q + 1 < n; q++) { d[m + q] += (a * (1 - f)) / w; d[m + q + 1] += (a * f) / w; }
    }
    // then everything at once
    const k1 = 1 - Math.exp((-TAU * 350) / sr), k2 = 1 - Math.exp((-TAU * 2800) / sr);
    const dec = spec.rt.map((rt) => Math.exp(-6.91 / (rt * sr)));
    let e0 = 1, e1 = 1, e2 = 1, l1 = 0, l2 = 0;
    const from = Math.floor(0.012 * sr), full = Math.floor(0.07 * sr), k = 0.075 * Math.sqrt(24 / (X * Y));
    for (let i = from; i < n; i++) {
      const w = Math.random() * 2 - 1;
      l1 += k1 * (w - l1); l2 += k2 * (w - l2);
      e0 *= dec[0]; e1 *= dec[1]; e2 *= dec[2];
      d[i] += (l1 * 1.6 * e0 + (l2 - l1) * e1 + (w - l2) * 0.42 * e2) * Math.min(1, (i - from) / full) * k * 2;
    }
    let mean = 0;
    for (let i = 0; i < n; i++) mean += d[i];
    mean /= n;
    const fade = Math.floor(sr * 0.05);
    for (let i = 0; i < n; i++) d[i] = (d[i] - mean) * (n - i < fade ? (n - i) / fade : 1);
  }
  return buf;
}

/**
 * Build the mixer on any BaseAudioContext (the live one or an OfflineAudioContext for tests).
 *   one-shots → world ──────────────────────────┐
 *   people and events that loop → sig ──────────┤
 *   your own heart, breath and shoes → body ────┤
 *   loops → loopBus ┐                           │
 *   room, far life → amb ┴→ duck → side ────────┼→ mix → muffle (LP) → pause → pre → compressor → soft clip → master → out
 *   speech ─────────────────────────────────────┤                       │     │
 *   sends (→ duckSend → sideSend) → reverb ─────┘    stems → music → musicSide ┘     ui
 * duck() closes `duck`, `duckSend` and `music` (the silence bubble). Speech pushes everything but itself down (GIVE, speechOn): your own body most,
 *   because it is the loudest thing in a chase and tells you nothing you need; the slams and screams in HARD go through `hard`, which nothing pushes down.
 */
export function createEngine(ctx, { live = true, lite = false } = {}) {
  const g = (v) => { const n = ctx.createGain(); n.gain.value = v; return n; };
  const E = {
    ctx, live, sr: ctx.sampleRate,
    patches: new Set(), voices: new Set(), curves: new Map(),
    L: { x: 0, y: 1.62, z: 0, yaw: 0, sin: 0, cos: 1 },
  };
  // the fallback synth's raw material: made only if a file did not come
  const lazy = (key, make) => Object.defineProperty(E, key, { configurable: true, get() { const b = make(); Object.defineProperty(E, key, { value: b }); return b; } });
  lazy('white', () => noiseBuffer(ctx, 'white', 2));
  lazy('pink', () => noiseBuffer(ctx, 'pink', 4));
  lazy('brown', () => noiseBuffer(ctx, 'brown', 6));
  lazy('crackle', () => crackleBuffer(ctx, 4));
  E.waves = new Map();

  E.master = g(1);
  E.clip = ctx.createWaveShaper();
  E.clip.curve = softClipCurve();
  // The compressor only leans on the loud moments (slams, stingers); everyday sounds pass untouched,
  // so a footstep stays small and a scare stays big. The soft clip is the last line of defence.
  const clipIn = g(0.5 * COMP_TRIM);
  E.comp = ctx.createDynamicsCompressor();
  E.comp.threshold.value = -8; E.comp.knee.value = 8; E.comp.ratio.value = 3;
  E.comp.attack.value = 0.003; E.comp.release.value = 0.25;
  E.pre = g(1);
  E.pre.connect(E.comp); E.comp.connect(clipIn); clipIn.connect(E.clip); E.clip.connect(E.master);
  E.master.connect(ctx.destination);

  E.pause = g(1);
  E.muffle = ctx.createBiquadFilter();
  E.muffle.type = 'lowpass'; E.muffle.frequency.value = 20000; E.muffle.Q.value = -3;
  E.mix = g(1);
  E.mix.connect(E.muffle); E.muffle.connect(E.pause); E.pause.connect(E.pre);
  for (const k of ['world', 'body', 'hard', 'sig', 'speech', 'amb', 'ui', 'loopBus', 'duck', 'side', 'duckSend', 'sideSend', 'music', 'musicSide', 'cues']) E[k] = g(1);
  E.world.connect(E.mix); E.body.connect(E.mix); E.hard.connect(E.mix); E.sig.connect(E.mix); E.speech.connect(E.mix); E.ui.connect(E.pre);
  E.amb.connect(E.duck); E.loopBus.connect(E.duck); E.duck.connect(E.side); E.side.connect(E.mix);
  E.music.connect(E.musicSide); E.musicSide.connect(E.pause); E.cues.connect(E.musicSide);

  // the room: mono send → high-pass → convolver → return. Two convolvers cross over when you walk through a door.
  E.revIn = g(1);
  E.revIn.channelCount = 1; E.revIn.channelCountMode = 'explicit';
  const revHp = ctx.createBiquadFilter();
  revHp.type = 'highpass'; revHp.frequency.value = 160; revHp.Q.value = -3;
  E.revIn.connect(revHp);
  E.revOut = g(1);
  E.duckSend.connect(E.sideSend); E.sideSend.connect(E.revIn);
  E.lite = lite;
  E.revs = [];
  for (let i = 0; i < (lite ? 1 : 2); i++) {
    const c = ctx.createConvolver(), out = g(0);
    c.connect(out); out.connect(E.revOut);
    E.revs.push({ c, out, kind: null, fed: false });
  }
  E.impulses = new Map();
  E.room = null; E.revNow = 0;
  E.setRoom = (kind, instant = false) => {
    const spec = ROOM_KINDS[kind];
    if (!spec || kind === E.room) return;
    if (!E.impulses.has(kind)) E.impulses.set(kind, roomImpulse(ctx, spec, lite ? 1 : 2));
    const now = ctx.currentTime, old = E.revs[E.revNow], first = !E.room;
    E.room = kind;
    const feed = (r) => { if (!r.fed) { revHp.connect(r.c); r.fed = true; } };
    if (first || instant) { old.c.buffer = E.impulses.get(kind); old.out.gain.value = spec.wet; feed(old); return; }
    if (lite) {                                                    // one convolver: dip, change, come back
      old.out.gain.cancelScheduledValues(now); old.out.gain.setTargetAtTime(0, now, 0.03);
      clearTimeout(E.revT);
      E.revT = setTimeout(() => {
        try { old.c.buffer = E.impulses.get(E.room); old.out.gain.setTargetAtTime(ROOM_KINDS[E.room].wet, ctx.currentTime, 0.06); } catch (err) { /* closed */ }
      }, 130);
      return;
    }
    E.revNow ^= 1;
    const nu = E.revs[E.revNow];
    try { nu.c.buffer = E.impulses.get(kind); } catch (err) { /* keeps the last room */ }
    feed(nu);
    nu.out.gain.cancelScheduledValues(now); nu.out.gain.setTargetAtTime(spec.wet, now, 0.12);
    old.out.gain.cancelScheduledValues(now); old.out.gain.setTargetAtTime(0, now, 0.25);      // the old room rings out behind you
    clearTimeout(E.revT);
    E.revT = setTimeout(() => { if (E.revs[E.revNow] !== old && old.fed) { try { revHp.disconnect(old.c); } catch (err) { /* already */ } old.fed = false; } }, 2500);
  };
  E.setRoom('corridor', true);
  if (lite) {
    // phones: one mono convolution (a third of the cost), widened afterwards with a few short delays
    const m = ctx.createChannelMerger(2);
    const tap = (seconds, gain, ch) => {
      const d = ctx.createDelay(0.1), k = g(gain);
      d.delayTime.value = seconds;
      E.revOut.connect(d); d.connect(k); k.connect(m, 0, ch);
    };
    E.revOut.connect(m, 0, 0);
    tap(0.0173, 1, 1); tap(0.0311, -0.42, 0); tap(0.0437, 0.42, 1);
    m.connect(E.mix);
  } else E.revOut.connect(E.mix);
  return E;
}

const COMP_TRIM = 0.82;        // undoes the compressor's built-in make-up gain for quiet signals

/* =================================================================== Patch */

/**
 * A Patch is one sound being built: helpers create nodes, start sources relative to t0 and
 * remember them so the whole thing can be stopped and disconnected when it is over.
 */
class Patch {
  constructor(E, t0, rate = 1) {
    this.E = E; this.ctx = E.ctx; this.t0 = t0;
    this.rate = rate;          // pitch multiplier applied to oscillators and filters
    this.tempo = 1;            // event-rate multiplier for scheduled loops
    this.srcs = []; this.rated = []; this.extra = [];
    this.kids = null; this.parent = null; this.drifts = null;
    this.out = E.ctx.createGain();
    this.end = Infinity; this.dead = false; this.onDone = null;
    E.patches.add(this);
  }
  T(at) { return this.t0 + at; }
  gain(v = 1) { const n = this.ctx.createGain(); n.gain.value = v; return n; }
  osc(type, f, at = 0, dur = 0) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = f * this.rate;
    o.start(this.t0 + at);
    if (dur > 0) { o.stop(this.t0 + at + dur); o._st = true; }
    this.srcs.push(o);
    this.rated.push(o.frequency, f);
    return o;
  }
  /** Oscillator with a fixed harmonic recipe (harm[k] = level of partial k; cached per engine under `key`). */
  oscW(key, harm, f, at = 0, dur = 0) {
    let w = this.E.waves.get(key);
    if (!w) {
      const im = new Float32Array(harm.length);
      for (let k = 1; k < harm.length; k++) im[k] = harm[k];
      w = this.ctx.createPeriodicWave(new Float32Array(harm.length), im, { disableNormalization: true });
      this.E.waves.set(key, w);
    }
    const o = this.osc('sine', f, at, dur);
    o.setPeriodicWave(w);
    return o;
  }
  noise(kind = 'white', at = 0, dur = 0, rate = 1) {
    const s = this.ctx.createBufferSource();
    const b = this.E[kind] || this.E.white;
    s.buffer = b; s.loop = true; s.playbackRate.value = rate;
    s.start(this.t0 + at, Math.random() * (b.duration - 0.5));
    if (dur > 0) { s.stop(this.t0 + at + dur); s._st = true; }
    this.srcs.push(s);
    return s;
  }
  bq(type, f, q = 0, gainDb = 0) {
    const b = this.ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = Math.min(f * this.rate, this.E.sr * 0.45);
    b.Q.value = q; b.gain.value = gainDb;
    return b;
  }
  pan(v = 0) {
    if (!this.ctx.createStereoPanner) return this.gain(1);
    const n = this.ctx.createStereoPanner();
    n.pan.value = clamp(v, -1, 1);
    return n;
  }
  delay(t, max = 1) { const d = this.ctx.createDelay(max); d.delayTime.value = t; return d; }
  /** tanh waveshaper with drive k (cached per engine). */
  shape(k = 3) {
    const key = Math.round(k * 10);
    let c = this.E.curves.get(key);
    if (!c) {
      c = new Float32Array(1025);
      const norm = Math.tanh(k);
      for (let i = 0; i < 1025; i++) c[i] = Math.tanh(k * (i / 512 - 1)) / norm;
      this.E.curves.set(key, c);
    }
    const w = this.ctx.createWaveShaper();
    w.curve = c;
    return w;
  }
  /**
   * LFO with a random start phase on an AudioParam. Slow ones (< 0.6 Hz) are not oscillators at all:
   * they are short linear ramps scheduled a little ahead by drift(), which costs almost nothing.
   */
  lfo(freq, depth, param, at = 0) {
    const ph = Math.random() * TAU;
    if (freq < 0.6) {
      const d = { param, base: param.value, freq, depth, ph, next: this.t0 + at, step: Math.min(0.125 / freq, 2) };
      param.setValueAtTime(d.base + depth * Math.sin(ph), d.next);
      (this.drifts || (this.drifts = [])).push(d);
      return null;
    }
    const o = this.ctx.createOscillator();
    o.setPeriodicWave(this.ctx.createPeriodicWave(new Float32Array([0, Math.sin(ph)]), new Float32Array([0, Math.cos(ph)])));
    o.frequency.value = freq;
    const g = this.gain(depth);
    o.connect(g); g.connect(param);
    o.start(this.t0 + at);
    this.srcs.push(o);
    return o;
  }
  /** pts: [[t, value, mode]] — mode undefined = linear ramp, 'e' = exponential ramp, 's' = step. */
  env(param, at, pts, k = 1) {
    const t = this.t0 + at;
    for (let i = 0; i < pts.length; i++) {
      const [dt, v0, mode] = pts[i];
      const v = v0 * k;
      if (i === 0 || mode === 's') param.setValueAtTime(v, t + dt);
      else if (mode === 'e') param.exponentialRampToValueAtTime(Math.max(v, 1e-5), t + dt);
      else param.linearRampToValueAtTime(v, t + dt);
    }
  }
  /** Same as env() for frequencies: values follow the patch pitch. */
  fenv(param, at, pts) { this.env(param, at, pts, this.rate); }
  /** Percussive envelope: 0 → peak in `a`, exponential fall over `d`. */
  perc(param, at, peak, a, d) {
    const t = this.t0 + at;
    param.setValueAtTime(0, t);
    param.linearRampToValueAtTime(peak, t + a);
    param.exponentialRampToValueAtTime(Math.max(peak * 0.001, 1e-5), t + a + d);
    param.setValueAtTime(0, t + a + d + 0.002);
  }
  curve(param, at, dur, values) {
    try {
      param.setValueCurveAtTime(values, this.t0 + at, dur);
    } catch (err) {
      const n = values.length;
      param.setValueAtTime(values[0], this.t0 + at);
      for (let i = 1; i < n; i++) param.linearRampToValueAtTime(values[i], this.t0 + at + (dur * i) / (n - 1));
    }
  }
  /** Keep the slow LFOs scheduled up to absolute time `to` (called from the engine clock). */
  drift(to) {
    if (!this.drifts) return;
    for (const d of this.drifts) {
      while (d.next < to + 0.05) {
        d.next += d.step;
        d.param.linearRampToValueAtTime(d.base + d.depth * Math.sin(d.ph + TAU * d.freq * (d.next - this.t0)), d.next);
      }
    }
  }
  /** Child patch starting at absolute time t, mixed into `dest` (default: this patch's output). */
  at(t, dest = null) {
    const c = new Patch(this.E, t, this.rate);
    c.tempo = this.tempo;
    c.parent = this;
    (this.kids || (this.kids = new Set())).add(c);
    c.out.connect(dest || this.out);
    return c;
  }
  /** Stop every source `dur` seconds after t0 and free the nodes when they have ended. */
  finish(dur, extra = null) {
    if (extra) this.extra.push(...extra);
    const tEnd = this.t0 + dur;
    this.drift(tEnd);
    this.end = tEnd;
    let left = this.srcs.length;
    const done = () => { if (--left <= 0) this.dispose(); };
    for (const s of this.srcs) {
      if (!s._st) { try { s.stop(tEnd); } catch (err) { /* already stopped */ } s._st = true; }
      if (this.E.live) s.onended = done;
    }
  }
  /** Hard stop at absolute time `when` (after any fade the caller applied). */
  kill(when) {
    if (this.dead) return;
    if (this.kids) for (const c of [...this.kids]) c.kill(when);
    let left = this.srcs.length;
    const done = () => { if (--left <= 0) this.dispose(); };
    for (const s of this.srcs) {
      try { s.stop(when); } catch (err) { /* already stopped */ }
      s._st = true;
      if (this.E.live) s.onended = done;
    }
    this.end = when;                                               // (no sources of its own: the engine sweep frees it after the fade)
  }
  dispose() {
    if (this.dead) return;
    this.dead = true;
    try { this.out.disconnect(); } catch (err) { /* ignore */ }
    for (const n of this.extra) { try { n.disconnect(); } catch (err) { /* ignore */ } }
    this.E.patches.delete(this);
    if (this.parent && this.parent.kids) this.parent.kids.delete(this);
    if (this.kids) for (const c of [...this.kids]) c.dispose();
    this.srcs.length = 0; this.rated.length = 0; this.extra.length = 0; this.drifts = null;
    if (this.onDone) { const fn = this.onDone; this.onDone = null; fn(); }
  }
  /** Retune every oscillator created through osc() (loops: handle.setRate). */
  setRate(r, tc = 0.08) {
    this.rate = r;
    const t = this.ctx.currentTime;
    for (let i = 0; i < this.rated.length; i += 2) this.rated[i].setTargetAtTime(this.rated[i + 1] * r, t, tc);
  }
}

/** Connect nodes in series; returns the last one. */
function chain(...nodes) {
  for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]);
  return nodes[nodes.length - 1];
}

/* =============================================================== synth kit */

/** Sine that drops in pitch: the body of every thud, kick and knock. */
function thump(p, at, f0, f1, peak, dur, dest = null, type = 'sine') {
  const o = p.osc(type, f0, at, dur + 0.06), g = p.gain(0);
  p.fenv(o.frequency, at, [[0, f0], [dur * 0.7, f1, 'e']]);
  p.perc(g.gain, at, peak, 0.004, dur);
  chain(o, g, dest || p.out);
  return g;
}

/** Filtered noise burst. */
function nburst(p, at, kind, ftype, f, q, peak, a, d, dest = null) {
  const n = p.noise(kind, at, a + d + 0.06), fl = p.bq(ftype, f, q), g = p.gain(0);
  p.perc(g.gain, at, peak, a, d);
  chain(n, fl, g, dest || p.out);
  return fl;
}

/** One decaying partial. */
function ping(p, at, f, peak, d, dest = null, type = 'sine') {
  const o = p.osc(type, f, at, d + 0.06), g = p.gain(0);
  p.perc(g.gain, at, peak, 0.0015, d);
  chain(o, g, dest || p.out);
  return o;
}

/** Struck metal: a bank of inharmonic partials, the high ones dying first, plus the click of contact. */
function metal(p, at, base, ratios, peak, decay, dest = null) {
  for (let i = 0; i < ratios.length; i++) {
    const r = ratios[i];
    ping(p, at, base * r * rnd(0.995, 1.005), (peak / (1 + i * 0.55)) * rnd(0.7, 1), decay / (0.6 + r * 0.45), dest);
  }
  nburst(p, at, 'white', 'highpass', Math.min(base * 2.5, 6000), 0, peak * 1.1, 0.0008, 0.012, dest);
}
const R_PLATE = [1, 1.47, 2.09, 2.56, 3.91, 5.12];
const R_BELL = [1, 2.0, 2.76, 4.07, 5.4];
const R_PIPE = [1, 2.41, 4.39, 6.7];

/** Small latch / switch tick: a noise impulse ringing a tight resonance. */
function tik(p, at, f, peak, d = 0.02, dest = null) {
  nburst(p, at, 'white', 'bandpass', f, 4, peak * 11, 0.0008, d, dest);
  nburst(p, at, 'white', 'highpass', f * 0.7, 0, peak * 2.2, 0.0005, 0.003, dest);
  ping(p, at, f * 1.51, peak * 0.3, d * 1.5, dest);
}

/** Rubber/caster squeak: a narrow chirp with a fast wobble. */
function squeak(p, at, f, dur, peak, dest = null) {
  const o = p.osc('triangle', f, at, dur + 0.05), g = p.gain(0), b = p.bq('bandpass', f * 1.1, 3);
  p.fenv(o.frequency, at, [[0, f * 0.82], [dur * 0.35, f * 1.12], [dur, f * 0.93]]);
  const w = p.osc('sine', rnd(38, 60), at, dur + 0.05), wg = p.gain(f * 0.03 * p.rate);
  chain(w, wg, o.frequency);
  p.env(g.gain, at, [[0, 0], [dur * 0.15, peak], [dur * 0.7, peak * 0.8], [dur, 0]]);
  chain(o, b, g, dest || p.out);
}

/**
 * Stick-slip friction (hinges, dragged metal): a band-limited sawtooth whose rate wanders between
 * separate ticks (lo Hz) and a pitched groan (hi Hz), ringing a few body resonances; the same
 * sawtooth gates a band of noise so every slip has grit.
 */
function creak(p, at, dur, { lo = 14, hi = 110, peak = 0.3, res = [900, 1900, 3100], q = 14, arc = 1, dest = null } = {}) {
  const N = 40, fc = new Float32Array(N), ac = new Float32Array(N);
  let walk = 0, lump = 0.7;
  const ph = rnd(0, TAU), wob = rnd(5, 9);
  for (let i = 0; i < N; i++) {
    const u = i / (N - 1);
    walk = clamp(walk + rnd(-0.11, 0.11), -0.28, 0.28);
    lump = clamp(lump + rnd(-0.25, 0.25), 0.35, 1);
    const base = Math.pow(Math.sin(Math.PI * Math.min(1, u * arc)), 0.7) * (0.6 + 0.4 * Math.sin(u * wob + ph));
    fc[i] = lo * Math.pow(hi / lo, clamp01(base + walk)) * p.rate;
    ac[i] = lump * Math.min(1, u * 10, (1 - u) * 6);
  }
  ac[0] = 0; ac[N - 1] = 0;
  const o = p.osc('sawtooth', lo, at, dur + 0.05);
  p.curve(o.frequency, at, dur, fc);
  const edge = p.bq('highpass', 700, 0), amp = p.gain(0), mix = p.gain(peak);
  p.curve(amp.gain, at, dur, ac);
  o.connect(edge);
  for (let i = 0; i < res.length; i++) {
    const b = p.bq('bandpass', res[i] * rnd(0.94, 1.06), q), g = p.gain(2.2 / (1 + i * 0.5));
    chain(edge, b, g, amp);
  }
  // grit
  const n = p.noise('white', at, dur + 0.05), nb = p.bq('bandpass', res[1] || 2000, 1.2), ng = p.gain(0), og = p.gain(0.5);
  chain(o, og, ng.gain);
  chain(n, nb, ng, amp);
  chain(amp, mix, dest || p.out);
}

function lumps(n, lo, hi, step) {
  const c = new Float32Array(n);
  let v = rnd(lo, hi);
  for (let i = 0; i < n; i++) { v = clamp(v + rnd(-step, step), lo, hi); c[i] = v; }
  return c;
}

/* ---- a very small formant "speech" model (whispers, PA voice, dialogue murmur) ---- */

// vowels and sonorants: [F1, F2, F3, seconds, level]
const VOW = {
  a: [730, 1090, 2440, 0.13, 1], A: [660, 1720, 2410, 0.12, 1], e: [530, 1840, 2480, 0.11, 0.9],
  i: [290, 2250, 2900, 0.10, 0.8], I: [400, 1920, 2560, 0.08, 0.8], o: [500, 880, 2500, 0.13, 1],
  u: [320, 900, 2250, 0.11, 0.85], U: [640, 1190, 2390, 0.09, 0.9], R: [490, 1350, 1690, 0.12, 0.85],
  n: [250, 1400, 2500, 0.06, 0.32], m: [250, 1000, 2200, 0.06, 0.32], l: [360, 1100, 2700, 0.055, 0.5],
  w: [300, 700, 2200, 0.05, 0.5], r: [350, 1200, 1600, 0.055, 0.5], y: [280, 2200, 2900, 0.045, 0.5],
};
// fricatives and stops: [filter, Hz, Q, seconds, level, closure seconds]
const CON = {
  s: ['highpass', 5200, 0, 0.085, 0.55, 0], z: ['highpass', 4600, 0, 0.06, 0.35, 0],
  S: ['bandpass', 2900, 1.6, 0.09, 0.7, 0], f: ['highpass', 1900, 0, 0.07, 0.22, 0],
  T: ['highpass', 1500, 0, 0.06, 0.2, 0], h: ['bandpass', 1300, 0.6, 0.06, 0.3, 0],
  t: ['highpass', 3800, 0, 0.022, 0.7, 0.04], k: ['bandpass', 1900, 2.5, 0.028, 0.75, 0.045],
  p: ['lowpass', 900, 0, 0.018, 0.6, 0.04], d: ['highpass', 3200, 0, 0.016, 0.4, 0.02],
  g: ['bandpass', 1700, 2.5, 0.02, 0.45, 0.022], b: ['lowpass', 800, 0, 0.014, 0.4, 0.02],
};
const PAUSE = { _: 0.07, ',': 0.2, '.': 0.34, ':': 0.5 };

/**
 * Speak a token list through three formant resonators.
 *   voiced  false = whisper (noise source), true = glottal sawtooth at `pitch`
 *   speed   duration multiplier, shift = formant multiplier (smaller head → higher)
 *   contour (u 0..1, token index) → pitch multiplier
 * Returns the duration in seconds.
 */
function speak(p, at, tokens, { voiced = false, pitch = 120, speed = 1, shift = 1, peak = 1, breath = 0.1,
  contour = null, dest = null, fgain = null, wave = 'sawtooth' } = {}) {
  const out = dest || p.out;
  const src = p.gain(1), amp = p.gain(0);
  let osc = null;
  let total = 0;
  for (const tk of tokens) {
    total += VOW[tk] ? VOW[tk][3] : CON[tk] ? CON[tk][3] + CON[tk][5] : PAUSE[tk] || (typeof tk === 'number' ? tk : 0.05);
  }
  total = total * speed * 1.2 + 0.5;                              // vowels are stretched at random below: leave room
  if (voiced) {
    osc = p.osc(wave, pitch, at, total);
    const soft = wave === 'triangle' || wave === 'sine';                 // fewer overtones: drive the formants harder
    chain(osc, p.bq('lowpass', soft ? 4200 : 2600, 0), p.gain(soft ? 0.8 : 0.55), src);
    const jit = p.osc('sine', rnd(4.5, 6), at, total), jg = p.gain(pitch * 0.014 * p.rate);
    chain(jit, jg, osc.frequency);
    chain(p.noise('white', at, total), p.bq('highpass', 1500, 0), p.gain(breath * 2), src);
  } else {
    chain(p.noise('white', at, total), p.bq('lowpass', 7500, 0), p.gain(2.2), src);
  }
  const first = tokens.find((tk) => VOW[tk]);
  const f0 = first ? VOW[first] : VOW.a;
  const lv = fgain || (voiced ? [1, 0.7, 0.3] : [0.75, 1, 0.55]);
  const qs = voiced ? [5, 8, 9] : [4, 7, 8];
  const fs = [];
  for (let k = 0; k < 3; k++) {
    const b = p.bq('bandpass', f0[k] * shift, qs[k]);
    chain(src, b, p.gain(lv[k] * 2.4), amp);
    fs.push(b);
  }
  amp.connect(out);
  let t = at;
  const n = tokens.length;
  amp.gain.setValueAtTime(0, p.T(at));
  for (let i = 0; i < n; i++) {
    const tk = tokens[i];
    const v = VOW[tk], c = CON[tk];
    if (v) {
      const d = v[3] * speed * rnd(0.9, 1.15);
      for (let k = 0; k < 3; k++) fs[k].frequency.setTargetAtTime(v[k] * shift * p.rate, p.T(Math.max(at, t - 0.012)), 0.02);
      amp.gain.setTargetAtTime(v[4] * peak * rnd(0.8, 1), p.T(t), 0.016);
      if (osc) osc.frequency.setTargetAtTime(pitch * p.rate * (contour ? contour(i / n, i) : 1), p.T(t), 0.035);
      t += d;
    } else if (c) {
      if (tk !== 'h') amp.gain.setTargetAtTime(0, p.T(t), 0.012);
      t += c[5] * speed;
      nburst(p, t, 'white', c[0], c[1] * shift, c[2], c[4] * peak * (voiced ? 0.5 : 0.8), 0.004, c[3] * speed, out);
      t += c[3] * speed * 0.75;
    } else {
      amp.gain.setTargetAtTime(0, p.T(t), 0.02);
      t += (typeof tk === 'number' ? tk : PAUSE[tk] || 0.05) * (typeof tk === 'number' ? 1 : speed);
    }
  }
  amp.gain.setTargetAtTime(0, p.T(t), 0.03);
  return t - at + 0.16;
}

const WHISPERS = [
  'd o n t _ g o _ I n _ T e R', 'd o n t _ g o _ I n _ T e R', 'h i _ s i z _ y u', 'g e t _ a u t',
  'b i h a I n d _ y u', 'w e R _ a R _ y u', 's t e I _ k w a I e t', 'l U k _ A t _ m i',
  'I t s _ h i R', 'h i z _ k U m I n', 'n o t _ T e R', 'd o n t _ l U k',
].map((s) => s.split(' '));

/** One whispered phrase that almost resolves into words. Returns its duration. */
function whisperPhrase(p, at, { peak = 1, dest = null, phrase = null } = {}) {
  const toks = phrase || pick(WHISPERS);
  const hp = p.bq('highpass', 420, 0);                             // a whisper has no chest in it
  hp.connect(dest || p.out);
  dest = hp;
  const dur = speak(p, at, toks, { voiced: false, speed: rnd(0.95, 1.3), shift: rnd(0.95, 1.22), peak, dest });
  // the breath the words ride on
  const n = p.noise('pink', at, dur), b = p.bq('bandpass', rnd(1500, 2400), 0.8), g = p.gain(0);
  p.env(g.gain, at, [[0, 0], [dur * 0.25, 0.22 * peak], [dur * 0.8, 0.12 * peak], [dur, 0]]);
  chain(n, b, g, dest || p.out);
  return dur;
}

/** Crude letters → tokens for dialogue murmur: keeps rhythm, vowels and punctuation pauses. */
function textTokens(text) {
  const s = String(text || '').toLowerCase().replace(/\u2026/g, '...').replace(/[\u2014\u2013]/g, ',');
  const out = [];
  let words = 0;
  const vowel = { a: 'A', e: 'e', i: 'I', o: 'o', u: 'U', y: 'i' };
  const cons = { s: 's', c: 'k', x: 's', z: 'z', t: 't', d: 'd', k: 'k', g: 'g', q: 'k', p: 'p', b: 'b', f: 'f', v: 'f', h: 'h', m: 'm', n: 'n', l: 'l', r: 'r', w: 'w', j: 'S' };
  for (let i = 0; i < s.length; i++) {
    const ch = s[i], nx = s[i + 1];
    if (ch === '.' && nx === '.') { out.push(':'); while (s[i + 1] === '.') i++; continue; }
    if (ch === ' ') { if (out.length && out[out.length - 1] !== '_') out.push(0.035); words++; continue; }
    if (ch === ',' || ch === ';' || ch === ':') { out.push(','); continue; }
    if (ch === '.' || ch === '!' || ch === '?') { out.push('.'); continue; }
    if (ch === 't' && nx === 'h') { out.push('T'); i++; continue; }
    if ((ch === 's' || ch === 'c') && nx === 'h') { out.push('S'); i++; continue; }
    if (ch === 'e' && nx === 'e') { out.push('i'); i++; continue; }
    if (ch === 'o' && nx === 'o') { out.push('u'); i++; continue; }
    if (ch === 'o' && (nx === 'u' || nx === 'w')) { out.push('a'); i++; continue; }
    if (ch === 'e' && nx === 'r') { out.push('R'); i++; continue; }
    if (ch === 'a' && (nx === 'r' || nx === 'l' || nx === 'w')) { out.push('a'); continue; }
    if (vowel[ch]) {
      // a silent final "e" swallows itself
      if (ch === 'e' && (!nx || /[^a-z]/.test(nx)) && out.length > 1 && !VOW_SET.has(out[out.length - 1]) ) continue;
      out.push(vowel[ch]);
      continue;
    }
    if (cons[ch]) { if (ch === nx) continue; out.push(cons[ch]); continue; }
    if (ch >= '0' && ch <= '9') { out.push('o', 'n'); continue; }
  }
  return out;
}
const VOW_SET = new Set(['a', 'A', 'e', 'i', 'I', 'o', 'u', 'U', 'R']);

/* ================================================================== sounds */

// def(name, { make(p, opts) → seconds (one-shot) | { tick(to), setRate(r) } | null (loop),
//             loop, wet (reverb send 0..1), gain (trim), bus: 'ui', tempo (rate = event speed, not pitch),
//             maxDist (default audible radius), once (seconds when a loop is used through play()) })
const S = Object.create(null);
function def(name, d) { S[name] = { wet: 0.2, gain: 1, loop: false, ...d, name }; }

/* ---- footsteps ---- */

function footstep(p, at, { low = 105, body = 900, click = 0.5, weight = 1, toe = true, bright = 1 } = {}) {
  const v = rnd(0.92, 1.08);
  thump(p, at, low * v, low * 0.55 * v, 0.32 * weight, 0.06);
  thump(p, at, low * 3.2 * v, low * 2.3 * v, 0.2 * weight, 0.03, null, 'triangle');   // the knock of the sole: what a phone speaker can carry
  nburst(p, at, 'white', 'bandpass', body * v, 1.1, 4.6 * weight, 0.002, 0.04);
  nburst(p, at, 'white', 'highpass', 2600 * bright, 0, click * 1.5, 0.001, 0.012);
  if (toe) {
    const d = rnd(0.075, 0.105);
    nburst(p, at + d, 'white', 'bandpass', body * 1.4 * v, 0.9, 2.0 * weight, 0.004, 0.045);
    thump(p, at + d, low * 2.6, low * 1.9, 0.08 * weight, 0.03, null, 'triangle');
    thump(p, at + d, low * 0.9, low * 0.5, 0.1 * weight, 0.05);
  }
}
def('step_tile', { wet: 0.22, make(p) {
  footstep(p, 0);
  if (chance(0.12)) squeak(p, 0.03, rnd(1700, 2300), 0.05, 0.035);      // rubber soles on lino
  return 0.26;
} });
def('step_run', { wet: 0.26, make(p) {
  footstep(p, 0, { low: 122, body: 1100, click: 0.8, weight: 1.35, toe: false });
  nburst(p, 0.012, 'pink', 'bandpass', 2300, 0.7, 1.3, 0.008, 0.07);
  return 0.22;
} });
def('step_npc', { wet: 0.45, make(p) {
  // hard soles, heavy man, long corridor
  footstep(p, 0, { low: 80, body: 520, click: 1.1, weight: 1.5, bright: 0.75 });
  ping(p, 0, rnd(1120, 1280), 0.05, 0.05);
  return 0.32;
} });
def('step_wet', { wet: 0.25, make(p) {
  footstep(p, 0, { low: 95, body: 600, click: 0.15, weight: 0.9, toe: false });
  // the sole peeling off something sticky
  const n = p.noise('white', 0.02, 0.3), b = p.bq('bandpass', 500, 3.5), g = p.gain(0);
  p.fenv(b.frequency, 0.02, [[0, 420], [0.07, 1500, 'e'], [0.2, 800, 'e']]);
  p.env(g.gain, 0.02, [[0, 0], [0.012, 2.6], [0.08, 0.9], [0.22, 0]]);
  const am = p.osc('square', rnd(34, 48), 0.02, 0.3), ag = p.gain(1.1);
  chain(am, ag, g.gain);
  chain(n, b, g, p.out);
  ping(p, rnd(0.07, 0.12), rnd(500, 900), 0.08, 0.03);
  return 0.34;
} });

/* ---- doors ---- */

def('door_open', { wet: 0.3, make(p) {
  tik(p, 0, 2300, 0.22); tik(p, 0.06, 3100, 0.16);          // handle down, latch back
  thump(p, 0.062, 150, 95, 0.2, 0.05);
  const n = p.noise('pink', 0.06, 0.75), f = p.bq('lowpass', 400, 0), g = p.gain(0);   // air moved by the leaf
  p.fenv(f.frequency, 0.06, [[0, 300], [0.25, 950], [0.62, 320]]);
  p.env(g.gain, 0.06, [[0, 0], [0.2, 0.3], [0.62, 0]]);
  chain(n, f, g, p.out);
  creak(p, 0.12, rnd(0.4, 0.55), { lo: 26, hi: 85, peak: 0.3, res: [950, 1900, 3200] });
  return 0.85;
} });
def('door_close', { wet: 0.34, make(p) {
  thump(p, 0, 105, 58, 0.5, 0.13);
  thump(p, 0, 310, 200, 0.22, 0.04, null, 'triangle');
  nburst(p, 0, 'pink', 'lowpass', 900, 0, 2.6, 0.003, 0.09);
  nburst(p, 0, 'white', 'bandpass', 1500, 1.5, 3.2, 0.001, 0.03);
  tik(p, 0.045, 2600, 0.2); tik(p, 0.075, 1900, 0.1);        // latch drops into the strike plate
  return 0.5;
} });
def('door_locked', { wet: 0.28, make(p) {
  let t = 0;
  for (let i = 0; i < 4; i++) {
    tik(p, t, rnd(1700, 2100), 0.2); tik(p, t + 0.012, rnd(2800, 3400), 0.14);
    thump(p, t + 0.01, 130, 85, i % 2 ? 0.22 : 0.3, 0.05);       // the bolt holding against the frame
    nburst(p, t + 0.01, 'pink', 'bandpass', 420, 1.5, 1.2, 0.002, 0.05);
    t += rnd(0.085, 0.13);
  }
  return t + 0.3;
} });
def('door_unlock', { wet: 0.25, make(p) {
  tik(p, 0, 3400, 0.12); nburst(p, 0.02, 'white', 'bandpass', 2600, 2, 0.5, 0.01, 0.07);   // key turning
  tik(p, 0.13, 1500, 0.3); thump(p, 0.13, 170, 110, 0.3, 0.06);                             // bolt
  metal(p, 0.132, 880, R_PIPE, 0.05, 0.12);
  return 0.5;
} });
def('door_creak', { wet: 0.4, make(p) {
  const d = rnd(1.5, 2.1);
  creak(p, 0, d, { lo: 13, hi: 120, peak: 0.19, res: [820, 1750, 2900, 4300], q: 16 });
  creak(p, rnd(0.1, 0.3), d * 0.7, { lo: 20, hi: 70, peak: 0.07, res: [420, 1100], q: 10 });  // the wood answering
  return d + 0.3;
} });
def('door_slam', { wet: 0.75, make(p) {
  thump(p, 0, 85, 36, 1.0, 0.5);
  thump(p, 0, 170, 90, 0.5, 0.12, null, 'triangle');
  nburst(p, 0, 'white', 'lowpass', 1800, 0, 3.4, 0.0015, 0.16);
  nburst(p, 0, 'white', 'bandpass', 1100, 0.8, 3.0, 0.001, 0.07);
  nburst(p, 0, 'white', 'highpass', 2500, 0, 1.6, 0.001, 0.05);
  metal(p, 0.004, rnd(380, 460), R_PIPE, 0.16, 0.4);            // frame and glass rattling
  for (let i = 0; i < 4; i++) tik(p, 0.03 + i * rnd(0.022, 0.035), rnd(1400, 2600), 0.1 / (i + 1));
  return 1.1;
} });
def('door_heavy', { wet: 0.6, make(p) {
  // the weight of it: a slow steel groan, then the bolt. (About as long as level.js takes to swing a heavy leaf,
  // so the thud lands as the door does.)
  const d = rnd(1.05, 1.3);
  creak(p, 0, d, { lo: 8, hi: 46, peak: 0.55, res: [190, 430, 760, 1320], q: 12 });
  const n = p.noise('brown', 0, d), f = p.bq('lowpass', 160, 3), g = p.gain(0);
  p.env(g.gain, 0, [[0, 0], [d * 0.4, 0.8], [d, 0]]);
  chain(n, f, g, p.out);
  thump(p, d, 70, 34, 0.9, 0.45);
  metal(p, d, 152, [1, 2.03, 3.06, 5.38, 8.02], 0.26, 1.5);
  nburst(p, d, 'white', 'lowpass', 1200, 0, 2.0, 0.002, 0.1);
  return d + 1.6;
} });
def('knock', { wet: 0.4, make(p, o) {
  const n = o.count || 3;
  let t = 0;
  for (let i = 0; i < n; i++) {
    const a = i === 0 ? 1 : rnd(0.7, 0.9);
    thump(p, t, 190, 120, 0.42 * a, 0.045);
    nburst(p, t, 'white', 'bandpass', 330, 5, 3.5 * a, 0.001, 0.035);
    nburst(p, t, 'white', 'bandpass', 720, 6, 1.8 * a, 0.001, 0.025);
    nburst(p, t, 'white', 'highpass', 2000, 0, 0.25 * a, 0.0008, 0.008);
    t += rnd(0.19, 0.24);
  }
  return t + 0.25;
} });
def('bang', { wet: 0.7, make(p) {
  thump(p, 0, 95, 42, 1.0, 0.3);
  nburst(p, 0, 'white', 'lowpass', 1300, 0, 3.6, 0.0015, 0.12);
  nburst(p, 0, 'white', 'bandpass', 380, 4, 4.5, 0.001, 0.09);
  metal(p, 0.003, rnd(250, 320), R_PIPE, 0.12, 0.3);
  tik(p, 0.04, 1900, 0.1); tik(p, 0.075, 2400, 0.05);
  return 0.9;
} });

/* ---- lights, switches, machines (one-shots) ---- */

def('switch', { wet: 0.08, make(p) {
  tik(p, 0, 3200, 0.3, 0.012); nburst(p, 0, 'white', 'bandpass', 1150, 5, 2.4, 0.0008, 0.018);
  thump(p, 0, 320, 210, 0.1, 0.02);
  tik(p, 0.034, 2500, 0.16, 0.01);
  return 0.14;
} });
def('light_tick', { wet: 0.3, make(p) {
  // a tube trying to strike
  const k = rnd(1, 1.3);
  ping(p, 0, 4200 * k, 0.2, 0.05); ping(p, 0, 6850 * k, 0.12, 0.03); ping(p, 0, 2380 * k, 0.08, 0.03);
  nburst(p, 0, 'white', 'highpass', 4000, 0, 1.4, 0.0006, 0.006);
  thump(p, 0, 124, 98, 0.1, 0.035);
  if (chance(0.5)) { ping(p, rnd(0.05, 0.09), 4400 * k, 0.05, 0.03); nburst(p, 0.07, 'white', 'bandpass', 6500, 2, 0.5, 0.001, 0.02); }
  return 0.22;
} });
def('light_pop', { wet: 0.5, make(p) {
  nburst(p, 0, 'white', 'highpass', 1200, 0, 3.4, 0.0008, 0.035);       // the crack
  thump(p, 0, 220, 70, 0.6, 0.06);
  const n = p.noise('white', 0.01, 0.5), b = p.bq('bandpass', 5200, 1.5), g = p.gain(0);   // electric fizz
  const am = p.osc('square', 100, 0.01, 0.5), ag = p.gain(0.5);
  p.env(g.gain, 0.01, [[0, 0.9], [0.4, 0.001, 'e'], [0.42, 0, 's']]);
  chain(am, ag, g.gain); chain(n, b, g, p.out);
  for (let i = 0; i < 12; i++) ping(p, rnd(0.03, 0.75) * rnd(0.3, 1), rnd(3200, 9500), rnd(0.05, 0.14), rnd(0.05, 0.16));   // glass
  return 1.0;
} });
def('static_burst', { wet: 0.05, make(p, o) {
  const d = o.duration || rnd(0.18, 0.4);
  const n = p.noise('white', 0, d + 0.05), b = p.bq('bandpass', 2400, 0.4), g = p.gain(0);
  const c = lumps(24, 0.2, 1.3, 0.8); c[0] = 0; c[23] = 0;
  p.curve(g.gain, 0, d, c);
  chain(n, b, g, p.out);
  const o2 = p.osc('square', 50, 0, d), og = p.gain(0.06);
  chain(o2, og, p.out);
  return d + 0.05;
} });
def('beep', { wet: 0.25, make(p) { ecgBeep(p, 0, 0.35); return 0.25; } });
function ecgBeep(p, at, peak, hz = 880) {
  const g = p.gain(0), f = p.bq('lowpass', 3200, 0);
  const o = p.osc('square', hz, at, 0.16), o2 = p.osc('sine', hz, at, 0.16);
  chain(o, p.gain(0.22), f); chain(o2, p.gain(0.8), f);
  p.env(g.gain, at, [[0, 0], [0.004, peak], [0.085, peak], [0.1, 0]]);
  chain(f, g, p.out);
}
def('pa_chime', { wet: 0.75, make(p) { return paChime(p, 0); } });
function paSpeaker(p) {
  // horn loudspeaker in a hard corridor: narrow band, a little overdriven, slap echo
  const inp = p.gain(1), sh = p.shape(2.2), out = p.gain(1);
  const dl = p.delay(0.115), fb = p.gain(0.32), dlp = p.bq('lowpass', 1800, 0);
  chain(inp, p.bq('highpass', 480, 2), p.bq('lowpass', 2900, 2), sh, out);
  chain(sh, dl, dlp, fb, dl); chain(dlp, p.gain(0.5), out);
  out.connect(p.out);
  return inp;
}
function paChime(p, at) {
  const spk = paSpeaker(p);
  const notes = [[0, 659.3], [0.62, 523.3]];
  for (const [t, f] of notes) {
    ping(p, at + t, f, 0.24, 1.5, spk); ping(p, at + t, f * 2, 0.07, 0.9, spk);
    ping(p, at + t, f * 3.01, 0.028, 0.5, spk); ping(p, at + t, f * 4.2, 0.014, 0.2, spk);
  }
  return 2.6;
}
const PA_WORDS = [
  'd o k t R', 'n R s', 'p l i z', 'r I p o t', 't u', 'w a d', 's e v e n', 'k o d', 'b l u', 'i m R g e n s i',
  'A t e n S U n', 'S I f t', 's t a f', 'r u m', 'n a I n', 'I m i d i A t l i', 'T e R', 'I z', 'n o', 'w U n',
].map((s) => s.split(' '));
function paVoice(p, at, seconds) {
  const spk = paSpeaker(p);
  const toks = [];
  let est = 0;
  while (est < seconds - 0.5) {
    const w = pick(PA_WORDS);
    toks.push(...w, chance(0.22) ? ',' : '_');
    for (const tk of w) est += (VOW[tk] ? VOW[tk][3] : CON[tk] ? CON[tk][3] * 0.75 + CON[tk][5] : 0.05) * 0.95;
    est += 0.08;
  }
  // garble: the words pass through a wobbling comb so they never quite resolve
  const pre = p.gain(1), comb = p.delay(0.004, 0.05), cg = p.gain(0.55);
  p.lfo(rnd(1.3, 2.1), 0.0022, comb.delayTime, at);
  chain(pre, spk); chain(pre, comb, cg, spk);
  const pitch = rnd(176, 205);
  const d = speak(p, at, toks, {
    voiced: true, pitch, speed: 0.95, shift: 1.13, peak: 0.5, breath: 0.14, dest: pre,
    contour: (u, i) => 1.12 - 0.24 * u + 0.13 * Math.sin(i * 1.3) * Math.sin(i * 0.37 + 1),
  });
  return d + 0.7;
}
def('pa_voice', { wet: 0.8, make(p, o) {
  if (o.chime) { paChime(p, 0); return 1.7 + paVoice(p, 1.7, o.duration || 3); }
  return paVoice(p, 0, o.duration || 3);
} });
def('pa_announce', { wet: 0.8, make(p, o) { paChime(p, 0); return 1.7 + paVoice(p, 1.7, o.duration || 3); } });
def('phone_pickup', { wet: 0.12, make(p) {
  nburst(p, 0, 'white', 'bandpass', 850, 6, 2.6, 0.001, 0.02); tik(p, 0, 2100, 0.12, 0.01);
  nburst(p, 0.07, 'white', 'bandpass', 1500, 5, 1.6, 0.001, 0.018);
  nburst(p, 0.09, 'pink', 'bandpass', 3000, 0.7, 0.5, 0.03, 0.12);
  ping(p, 0.004, 2630, 0.02, 0.12);                               // the bell inside, disturbed
  return 0.35;
} });
def('elevator_ding', { wet: 0.6, make(p) {
  // two-tone: ding, dong
  for (const [t, f, a] of [[0, 1046.5, 1], [0.42, 784, 0.85]]) {
    metal(p, t, f, R_BELL, 0.3 * a, 2.0);
    ping(p, t, f, 0.16 * a, 1.7); ping(p, t, f * 1.004, 0.1 * a, 1.5);
  }
  return 2.6;
} });
def('elevator_door', { wet: 0.4, make(p) {
  const d = 1.7;
  const o = p.osc('sawtooth', 62, 0, d), f = p.bq('lowpass', 420, 4), g = p.gain(0);
  p.fenv(o.frequency, 0, [[0, 40], [0.25, 66], [d - 0.3, 64], [d, 36]]);
  p.env(g.gain, 0, [[0, 0], [0.1, 0.2], [d - 0.2, 0.18], [d, 0]]);
  chain(o, f, g, p.out);
  const n = p.noise('pink', 0, d), b = p.bq('bandpass', 900, 1.2), ng = p.gain(0);
  p.env(ng.gain, 0, [[0, 0], [0.15, 0.7], [d - 0.2, 0.6], [d, 0]]);
  chain(n, b, ng, p.out);
  thump(p, d, 90, 50, 0.6, 0.16); metal(p, d, 330, R_PIPE, 0.08, 0.3);
  return d + 0.5;
} });
def('clock_in', { wet: 0.25, make(p) {
  // card in, the stamp solenoid, the little bell
  nburst(p, 0, 'pink', 'bandpass', 2600, 0.8, 0.8, 0.02, 0.09);
  thump(p, 0.16, 140, 62, 0.7, 0.1);
  nburst(p, 0.16, 'white', 'lowpass', 2200, 0, 2.6, 0.001, 0.05);
  metal(p, 0.162, 610, R_PLATE, 0.09, 0.14);
  for (let i = 0; i < 5; i++) tik(p, 0.26 + i * 0.028, 2400 + i * 130, 0.09, 0.008);
  ping(p, 0.43, 2093, 0.1, 0.7); ping(p, 0.43, 2093 * 2.76, 0.03, 0.3);
  return 1.2;
} });

/* ---- stingers and tension ---- */

def('stinger_soft', { wet: 0.7, make(p) {
  // something breathed in behind you: a swell that is cut off, and a glass tone left hanging
  const mix = p.gain(0), f = p.bq('lowpass', 700, 0);
  for (const fr of [73.4, 77.8, 146.2, 155.9]) chain(p.osc('triangle', fr * rnd(0.997, 1.003), 0, 1.2), p.gain(0.22), f);
  p.env(mix.gain, 0, [[0, 0], [0.75, 1], [0.8, 0]]);
  p.fenv(f.frequency, 0, [[0, 200], [0.75, 1100, 'e']]);
  chain(f, mix, p.out);
  const n = p.noise('pink', 0, 1), nb = p.bq('bandpass', 900, 1.5), ng = p.gain(0);
  p.fenv(nb.frequency, 0, [[0, 400], [0.78, 2600, 'e']]);
  p.env(ng.gain, 0, [[0, 0], [0.76, 0.8], [0.8, 0]]);
  chain(n, nb, ng, p.out);
  for (const [fr, a] of [[1480, 0.05], [1571, 0.04], [2217, 0.016]]) {
    const o = p.osc('sine', fr, 0.5, 3), g = p.gain(0);
    p.env(g.gain, 0.5, [[0, 0], [0.3, a], [2.6, 0.0001, 'e']]);
    chain(o, g, p.out);
  }
  thump(p, 0.8, 60, 38, 0.3, 0.5);
  return 3.6;
} });
def('stinger_hard', { wet: 0.45, make(p) {
  thump(p, 0, 98, 30, 1.0, 0.95);
  nburst(p, 0, 'white', 'lowpass', 2600, 0, 3.6, 0.0015, 0.24);
  nburst(p, 0, 'white', 'highpass', 3000, 0, 1.4, 0.001, 0.55);
  // seven brass voices that do not agree
  const mix = p.gain(0), f = p.bq('lowpass', 400, 4);
  for (const fr of [73.4, 77.8, 110, 155.6, 220.7, 311.1, 466.2]) {
    chain(p.osc('sawtooth', fr * rnd(0.994, 1.006), 0, 3.3), p.gain(0.15), f);
  }
  p.fenv(f.frequency, 0, [[0, 500], [0.03, 5200], [0.5, 1700, 'e'], [3, 180, 'e']]);
  p.env(mix.gain, 0, [[0, 0], [0.008, 1], [0.35, 0.55], [3.1, 0.0001, 'e']]);
  chain(f, mix, p.out);
  // the shriek on top
  const car = p.osc('sawtooth', 1900, 0, 1.7), mod = p.osc('sine', 317, 0, 1.7), mg = p.gain(850 * p.rate);
  const sg = p.gain(0), sb = p.bq('bandpass', 2400, 1.1);
  chain(mod, mg, car.frequency);
  p.fenv(car.frequency, 0, [[0, 2350], [0.25, 1760, 'e'], [1.6, 1480]]);
  p.env(sg.gain, 0, [[0, 0], [0.01, 0.2], [0.3, 0.09], [1.6, 0.0001, 'e']]);
  chain(car, sb, sg, p.out);
  return 3.4;
} });
def('stinger_reveal', { wet: 0.6, make(p) {
  // realisation: strings crawl upward for a second, the floor drops out, a tritone is left ringing
  const R = 1.25;
  const sm = p.gain(0), sf = p.bq('lowpass', 900, 0);
  for (const fr of [196, 207.7, 277.2, 293.7, 392, 415.3]) {
    const o = p.osc('sawtooth', fr, 0, R + 0.3);
    p.fenv(o.frequency, 0, [[0, fr * 0.94], [R, fr * 1.06]]);
    const vib = p.osc('sine', rnd(5.5, 7), 0, R + 0.3);
    chain(vib, p.gain(fr * 0.008 * p.rate), o.frequency);
    chain(o, p.gain(0.1), sf);
  }
  p.fenv(sf.frequency, 0, [[0, 500], [R, 4200, 'e']]);
  p.env(sm.gain, 0, [[0, 0], [R * 0.6, 0.35], [R, 1], [R + 0.06, 0]]);
  chain(sf, sm, p.out);
  thump(p, R, 82, 27, 1.0, 1.3);
  nburst(p, R, 'white', 'lowpass', 1500, 0, 3.0, 0.002, 0.3);
  const dm = p.gain(0), df = p.bq('lowpass', 1400, 2);
  for (const fr of [55, 55.4, 77.8, 110.3, 155.6]) chain(p.osc('sawtooth', fr, R, 4.2), p.gain(0.16), df);
  p.fenv(df.frequency, R, [[0, 2600], [0.6, 700, 'e'], [4, 140, 'e']]);
  p.env(dm.gain, R, [[0, 0], [0.01, 0.9], [0.5, 0.5], [4, 0.0001, 'e']]);
  chain(df, dm, p.out);
  // a voice-like sigh sliding down
  const so = p.osc('triangle', 622, R, 2.6), sg = p.gain(0);
  p.fenv(so.frequency, R, [[0, 640], [2.5, 440, 'e']]);
  p.env(sg.gain, R, [[0, 0], [0.2, 0.06], [2.5, 0.0001, 'e']]);
  chain(so, sg, p.out);
  return R + 4.3;
} });
def('riser', { wet: 0.35, make(p, o) {
  const D = o.duration || 4;
  const mix = p.gain(0);
  p.env(mix.gain, 0, [[0, 0], [D * 0.5, 0.25], [D - 0.02, 1], [D + 0.015, 0]]);
  mix.connect(p.out);
  const n = p.noise('white', 0, D + 0.1), nb = p.bq('bandpass', 200, 1.5), ng = p.gain(1.6);
  p.fenv(nb.frequency, 0, [[0, 180], [D, 6500, 'e']]);
  nb.Q.setValueAtTime(1.2, p.T(0)); nb.Q.linearRampToValueAtTime(6, p.T(D));
  chain(n, nb, ng, mix);
  const trem = p.gain(0.7), tl = p.osc('sine', 3, 0, D + 0.1), tg = p.gain(0.3);
  tl.frequency.setValueAtTime(2.5, p.T(0)); tl.frequency.exponentialRampToValueAtTime(19, p.T(D));
  chain(tl, tg, trem.gain);
  const f = p.bq('lowpass', 600, 3);
  p.fenv(f.frequency, 0, [[0, 400], [D, 5200, 'e']]);
  for (const fr of [110, 116.5, 164.8, 233.1]) {
    const os = p.osc('sawtooth', fr, 0, D + 0.1);
    p.fenv(os.frequency, 0, [[0, fr], [D, fr * 2.6, 'e']]);
    chain(os, p.gain(0.09), f);
  }
  chain(f, trem, mix);
  const sub = p.osc('sine', 38, 0, D + 0.1), sg = p.gain(0);
  p.fenv(sub.frequency, 0, [[0, 34], [D, 62]]);
  p.env(sg.gain, 0, [[0, 0], [D, 0.5]]);
  chain(sub, sg, mix);
  return D + 0.06;
} });
def('tinnitus', { wet: 0, make(p, o) {
  const D = o.duration || 7;
  for (const [fr, a] of [[6180, 0.05], [6243, 0.035], [9120, 0.012], [3090, 0.008]]) {
    const os = p.osc('sine', fr, 0, D), g = p.gain(0);
    p.env(g.gain, 0, [[0, 0], [0.04, a], [D * 0.35, a * 0.8], [D, 0.00005, 'e']]);
    chain(os, g, p.out);
  }
  return D + 0.05;
} });
def('heart_stop', { wet: 0.1, make(p) {
  let t = 0;
  for (const [gap, a] of [[0, 1], [0.95, 0.9], [1.3, 0.75], [1.9, 0.55]]) {
    t += gap;
    heartHit(p, t, a, false); if (a > 0.6) heartHit(p, t + 0.27, a * 0.7, true);
  }
  // and then the place where the next one should be
  const o = p.osc('sine', 46, t + 0.4, 3), g = p.gain(0);
  p.fenv(o.frequency, t + 0.4, [[0, 46], [2.6, 24, 'e']]);
  p.env(g.gain, t + 0.4, [[0, 0], [0.5, 0.3], [2.7, 0.0001, 'e']]);
  chain(o, g, p.out);
  return t + 3.3;
} });
function heartHit(p, at, a, dub, dest = null) {
  const f = dub ? 74 : 58;
  thump(p, at, f, f * 0.62, 0.9 * a, dub ? 0.1 : 0.14, dest);
  // a second harmonic so small phone speakers still carry it
  thump(p, at, f * 2.02, f * 1.3, 0.22 * a, 0.07, dest, 'triangle');
  thump(p, at, f * 5.1, f * 3.6, 0.07 * a, 0.035, dest, 'triangle');
  nburst(p, at, 'brown', 'lowpass', 180, 0, 2.2 * a, 0.004, 0.08, dest);
}
def('heartbeat', { wet: 0, make(p) { heartHit(p, 0, 1, false); heartHit(p, 0.27, 0.7, true); return 0.6; } });

/* ---- bodies, voices ---- */

def('stab', { wet: 0.22, make(p) {
  nburst(p, 0, 'white', 'highpass', 4200, 0, 0.35, 0.015, 0.03);              // the arm coming down
  thump(p, 0.035, 96, 48, 0.85, 0.12);
  nburst(p, 0.035, 'pink', 'lowpass', 900, 2, 3.2, 0.002, 0.06);              // flesh
  const n = p.noise('white', 0.045, 0.3), b = p.bq('bandpass', 500, 4), g = p.gain(0);   // wet
  p.fenv(b.frequency, 0.045, [[0, 380], [0.06, 1700, 'e'], [0.2, 600, 'e']]);
  p.env(g.gain, 0.045, [[0, 0], [0.01, 2.2], [0.09, 0.8], [0.24, 0]]);
  const am = p.osc('square', rnd(36, 52), 0.045, 0.3), ag = p.gain(1.0);
  chain(am, ag, g.gain); chain(n, b, g, p.out);
  ping(p, rnd(0.1, 0.16), rnd(420, 700), 0.06, 0.03);
  return 0.42;
} });
def('thud', { wet: 0.4, make(p) {
  thump(p, 0, 70, 34, 1.0, 0.26);
  nburst(p, 0, 'brown', 'lowpass', 320, 0, 1.5, 0.004, 0.14);
  nburst(p, 0, 'pink', 'bandpass', 700, 0.8, 1.0, 0.003, 0.05);
  const t = rnd(0.1, 0.16);
  thump(p, t, 86, 44, 0.4, 0.14);
  nburst(p, t, 'pink', 'lowpass', 500, 0, 1.6, 0.004, 0.08);
  return 0.75;
} });
function scream(p, at, { f = 900, dur = 1.4, peak = 0.5, dest = null } = {}) {
  const o = p.osc('sawtooth', f, at, dur + 0.1);
  p.fenv(o.frequency, at, [[0, f * 0.6], [0.1, f * 0.98], [dur * 0.6, f * 1.06], [dur, f * 0.82]]);
  chain(p.osc('sine', rnd(6.5, 8), at, dur + 0.1), p.gain(f * 0.022 * p.rate), o.frequency);
  chain(p.noise('white', at, dur + 0.1), p.bq('lowpass', 60, 0), p.gain(f * 0.5 * p.rate), o.frequency);   // rasp
  const src = p.gain(1), amp = p.gain(0);
  chain(o, p.gain(0.5), src); chain(p.noise('white', at, dur + 0.1), p.gain(1.0), src);
  for (const [ff, q, a] of [[1050, 4, 1], [1750, 5, 0.8], [3100, 6, 0.5]]) chain(src, p.bq('bandpass', ff, q), p.gain(a * 1.6), amp);
  p.env(amp.gain, at, [[0, 0], [0.05, peak], [dur * 0.8, peak * 0.85], [dur, 0]]);
  chain(amp, dest || p.out);
}
def('scream_far', { wet: 1, make(p) {
  const d = rnd(1.1, 1.7);
  const f = p.bq('lowpass', 2300, 0);
  f.connect(p.out);
  scream(p, 0, { f: rnd(820, 1000), dur: d, peak: 0.3, dest: f });
  return d + 0.2;
} });
// --- js/scares.js (the Scare Director) — four stingers the library did not have ---
// scare_scream: the screamer, right in your face: a hit, a raw torn shriek, a brass cluster that will not agree.
def('scare_scream', { wet: 0.25, gain: 0.95, make(p) {
  thump(p, 0, 120, 34, 1.0, 0.5);
  nburst(p, 0, 'white', 'lowpass', 3800, 0, 3.2, 0.001, 0.35);
  const sh = p.shape(6), hp = p.bq('highpass', 260, 0.7), lp = p.bq('lowpass', 5200, 0.5);
  chain(sh, hp, lp, p.out);
  scream(p, 0.01, { f: rnd(1180, 1320), dur: 0.95, peak: 0.85, dest: sh });
  scream(p, 0.03, { f: rnd(820, 900), dur: 0.8, peak: 0.55, dest: sh });
  const mix = p.gain(0), f = p.bq('lowpass', 700, 3);
  for (const fr of [61.7, 65.4, 92.5, 138.6, 196, 293.7]) chain(p.osc('sawtooth', fr * rnd(0.99, 1.01), 0, 1.6), p.gain(0.16), f);
  p.fenv(f.frequency, 0, [[0, 900], [0.02, 6000], [0.4, 1400, 'e'], [1.5, 160, 'e']]);
  p.env(mix.gain, 0, [[0, 0], [0.006, 1], [0.3, 0.5], [1.5, 0.0001, 'e']]);
  chain(f, mix, p.out);
  return 1.7;
} });
// glass_slap: a flat palm on a door's glass, close: the slap, the pane buzzing in its beads.
def('glass_slap', { wet: 0.3, gain: 0.9, make(p) {
  thump(p, 0, 150, 70, 0.9, 0.12);
  nburst(p, 0, 'white', 'bandpass', 1500, 1.2, 4.0, 0.001, 0.07);
  nburst(p, 0.004, 'white', 'highpass', 3500, 0, 1.4, 0.001, 0.03);
  metal(p, 0.002, rnd(900, 1100), R_PLATE, 0.09, 0.5);
  for (let i = 0; i < 6; i++) tik(p, 0.03 + i * rnd(0.025, 0.045), rnd(2400, 4200), 0.05 * (1 - i / 7));
  return 0.8;
} });
// tile_smash: a ceiling tile hits the lino: a flat crack, grit, the bits skittering away.
def('tile_smash', { wet: 0.45, gain: 0.85, make(p) {
  thump(p, 0, 170, 60, 0.9, 0.09);
  nburst(p, 0, 'white', 'lowpass', 2400, 0, 3.6, 0.001, 0.1);
  nburst(p, 0.002, 'white', 'bandpass', 900, 1.5, 3.0, 0.002, 0.16);
  for (let i = 0; i < 14; i++) {
    const at = 0.04 + rnd(0, 0.55) * rnd(0.3, 1);
    nburst(p, at, 'white', 'bandpass', rnd(1800, 5200), 3, rnd(0.4, 1.1), 0.0008, rnd(0.008, 0.03));
  }
  nburst(p, 0.05, 'pink', 'lowpass', 900, 0, 0.5, 0.05, 0.9);     // dust settling
  return 1.2;
} });
// pa_scream: through the ceiling speakers — one syllable screamed into the microphone, band-limited and clipping.
def('pa_scream', { wet: 0.9, gain: 0.8, make(p) {
  const sh = p.shape(9), bp = p.bq('bandpass', 1300, 0.6), lp = p.bq('lowpass', 3200, 0.7);
  chain(sh, bp, lp, p.out);
  scream(p, 0, { f: rnd(640, 720), dur: 0.62, peak: 0.95, dest: sh });
  nburst(p, 0, 'white', 'bandpass', 2000, 0.8, 0.8, 0.002, 0.6, sh);
  // the mic overloads and feeds back for a moment
  const fb = p.osc('sine', 2730, 0.35, 0.9), fg = p.gain(0);
  p.env(fg.gain, 0.35, [[0, 0], [0.1, 0.05], [0.6, 0.0001, 'e']]);
  chain(fb, fg, p.out);
  tik(p, 0.98, 1800, 0.3, 0.012);                                // the mic switched off
  return 1.3;
} });
def('gasp', { wet: 0.12, make(p) {
  const n = p.noise('white', 0, 0.5), b = p.bq('bandpass', 900, 2.2), b2 = p.bq('bandpass', 2600, 3), g = p.gain(0);
  p.fenv(b.frequency, 0, [[0, 700], [0.3, 2100, 'e']]);
  p.env(g.gain, 0, [[0, 0], [0.05, 1.8], [0.26, 1.2], [0.36, 0]]);
  chain(n, b, g, p.out); chain(n, b2, p.gain(0.4), g);
  const o = p.osc('sawtooth', 300, 0, 0.4), og = p.gain(0), ob = p.bq('bandpass', 1000, 3);
  p.fenv(o.frequency, 0, [[0, 260], [0.25, 430]]);
  p.env(og.gain, 0, [[0, 0], [0.06, 0.14], [0.3, 0]]);
  chain(o, ob, og, p.out);
  return 0.42;
} });
def('cough', { wet: 0.5, make(p) {
  let t = 0;
  const n = chance(0.5) ? 2 : 3;
  for (let i = 0; i < n; i++) {
    const a = 1 - i * 0.25;
    for (const [f, q, g] of [[650, 2, 5], [1350, 2.5, 4.5], [2500, 2.5, 2.4]]) nburst(p, t, 'white', 'bandpass', f * rnd(0.9, 1.1), q, g * a, 0.006, rnd(0.09, 0.15));
    thump(p, t, 150, 90, 0.2 * a, 0.06);
    t += rnd(0.2, 0.3);
  }
  return t + 0.2;
} });
def('moan', { wet: 0.85, make(p) {
  const d = rnd(1.6, 2.4), f0 = rnd(86, 118);
  const o = p.osc('sawtooth', f0, 0, d + 0.1), src = p.gain(1), amp = p.gain(0);
  p.fenv(o.frequency, 0, [[0, f0 * 0.92], [d * 0.3, f0 * 1.05], [d, f0 * 0.8]]);
  chain(p.osc('sine', 4.6, 0, d + 0.1), p.gain(f0 * 0.02 * p.rate), o.frequency);
  chain(o, p.bq('lowpass', 1800, 0), src); chain(p.noise('white', 0, d + 0.1), p.gain(0.25), src);
  const b1 = p.bq('bandpass', 480, 5), b2 = p.bq('bandpass', 860, 6);
  p.fenv(b1.frequency, 0, [[0, 520], [d, 330]]); p.fenv(b2.frequency, 0, [[0, 900], [d, 720]]);
  chain(src, b1, amp); chain(src, b2, p.gain(0.6), amp);
  p.env(amp.gain, 0, [[0, 0], [d * 0.3, 1.1], [d * 0.7, 0.8], [d, 0]]);
  amp.connect(p.out);
  return d + 0.2;
} });
def('whisper_one', { wet: 0.45, make(p, o) {
  return whisperPhrase(p, 0, { peak: 0.9, phrase: o.phrase ? String(o.phrase).split(' ') : null });
} });

/* ---- small things in the hands ---- */

def('metal_clatter', { wet: 0.55, make(p) {
  // a steel tray dropped: bounces closing up, then the rattle to rest
  let t = 0, gap = rnd(0.16, 0.24), a = 1;
  const base = rnd(700, 1100);
  for (let i = 0; i < 7; i++) {
    metal(p, t, base * rnd(0.9, 1.25), R_PLATE, 0.2 * a, 0.3 * (0.5 + a * 0.5));
    thump(p, t, 240, 150, 0.25 * a, 0.03);
    t += gap; gap *= rnd(0.55, 0.72); a *= 0.78;
  }
  for (let i = 0; i < 6; i++) tik(p, t + i * rnd(0.012, 0.022), base * rnd(2, 3.2), 0.05 * (1 - i / 7), 0.01);
  return t + 0.7;
} });
def('pipe_knock', { wet: 0.8, make(p) {
  const n = chance(0.4) ? 1 : chance(0.5) ? 2 : 3, base = rnd(150, 230);
  let t = 0;
  for (let i = 0; i < n; i++) {
    metal(p, t, base, R_PIPE, 0.3 * (1 - i * 0.2), 0.7);
    thump(p, t, 120, 70, 0.3, 0.06);
    t += rnd(0.28, 0.6);
  }
  return t + 0.8;
} });
def('wheel_squeak', { wet: 0.4, make(p) {
  const f = rnd(2100, 2900);
  squeak(p, 0, f, rnd(0.12, 0.2), 0.16);
  if (chance(0.6)) squeak(p, rnd(0.2, 0.3), f * rnd(0.9, 1.08), rnd(0.07, 0.12), 0.1);
  return 0.5;
} });
def('cloth', { wet: 0.15, make(p) {
  const d = rnd(0.35, 0.5);
  const n = p.noise('pink', 0, d + 0.05), b = p.bq('bandpass', 3200, 0.7), g = p.gain(0);
  const c = lumps(20, 0.1, 1.6, 0.9); c[0] = 0; c[19] = 0;
  p.curve(g.gain, 0, d, c);
  p.fenv(b.frequency, 0, [[0, 2200], [d * 0.5, 4400], [d, 2600]]);
  chain(n, b, g, p.out);
  for (let i = 0; i < 3; i++) tik(p, rnd(0.02, d * 0.8), rnd(3800, 5200), 0.03, 0.008);    // curtain rings on the rail
  return d + 0.1;
} });
def('clap_tiny', { wet: 0.18, made: true, make(p) {                                 // fingertips on the back of a glove; there is no recording
  thump(p, 0, 190, 130, 0.22, 0.03);
  nburst(p, 0, 'pink', 'bandpass', 1250, 0.9, 0.9, 0.003, 0.045);
  return 0.2;
} });
def('paper', { wet: 0.1, make(p) {
  const d = rnd(0.28, 0.4);
  const n = p.noise('white', 0, d + 0.05), b = p.bq('highpass', 3200, 0), b2 = p.bq('peaking', 5200, 1.5, 8), g = p.gain(0);
  const c = new Float32Array(48);
  for (let i = 1; i < 47; i++) c[i] = chance(0.3) ? rnd(0.5, 1.2) : rnd(0, 0.18);          // crackle grains
  p.curve(g.gain, 0, d, c);
  chain(n, b, b2, g, p.out);
  return d + 0.08;
} });
def('pickup', { wet: 0.15, make(p) {
  thump(p, 0, 210, 120, 0.2, 0.04);
  nburst(p, 0, 'pink', 'bandpass', 2600, 0.8, 0.8, 0.008, 0.07);
  // the faintest confirmation, a muted two-note pluck
  const f = p.bq('lowpass', 1500, 0);
  f.connect(p.out);
  ping(p, 0.02, 440, 0.07, 0.22, f, 'triangle'); ping(p, 0.075, 659.3, 0.05, 0.28, f, 'triangle');
  return 0.45;
} });
def('chime', { wet: 0.5, make(p) {
  // objective updated: two low, soft bell tones
  const f = p.bq('lowpass', 2400, 0);
  f.connect(p.out);
  for (const [t, fr, a] of [[0, 392, 0.12], [0.16, 466.2, 0.09]]) {
    ping(p, t, fr, a, 1.3, f); ping(p, t, fr * 2.76, a * 0.22, 0.5, f); ping(p, t, fr * 2, a * 0.3, 0.8, f);
  }
  return 1.6;
} });
def('ui_click', { wet: 0, bus: 'ui', make(p) {
  ping(p, 0, 1250, 0.1, 0.05); nburst(p, 0, 'white', 'bandpass', 2800, 3, 0.9, 0.0008, 0.014);
  thump(p, 0, 260, 170, 0.1, 0.04);
  return 0.1;
} });
def('ui_hover', { wet: 0, bus: 'ui', make(p) {
  ping(p, 0, 1850, 0.035, 0.02); nburst(p, 0, 'white', 'bandpass', 4200, 4, 0.35, 0.0008, 0.008);
  return 0.05;
} });
def('keys', { wet: 0.2, make(p) {
  const ks = [rnd(2600, 3200), rnd(3400, 4300), rnd(4700, 5600), rnd(6000, 7200)];
  for (const t0 of [0, rnd(0.16, 0.24), rnd(0.36, 0.46)]) {
    for (let i = 0; i < 5; i++) {
      const t = t0 + rnd(0, 0.07), f = pick(ks) * rnd(0.98, 1.02);
      ping(p, t, f, rnd(0.03, 0.07), rnd(0.05, 0.16)); ping(p, t, f * 1.47, 0.02, 0.06);
      nburst(p, t, 'white', 'highpass', 5000, 0, 0.2, 0.0006, 0.005);
    }
  }
  return 0.75;
} });
def('mop', { wet: 0.25, make(p) {
  const d = rnd(0.75, 0.95);
  const n = p.noise('pink', 0, d + 0.05), b = p.bq('bandpass', 600, 1.1), g = p.gain(0);
  p.fenv(b.frequency, 0, [[0, 450], [d * 0.5, 1300], [d, 550]]);
  p.env(g.gain, 0, [[0, 0], [d * 0.35, 1.5], [d * 0.8, 0.8], [d, 0]]);
  chain(n, b, g, p.out);
  const w = p.noise('white', 0, d + 0.05), wb = p.bq('bandpass', 2400, 2), wg = p.gain(0);   // water in the strands
  const am = p.osc('sine', rnd(19, 27), 0, d + 0.05), ag = p.gain(0.35);
  p.env(wg.gain, 0, [[0, 0], [d * 0.3, 0.35], [d, 0]]);
  chain(am, ag, wg.gain); chain(w, wb, wg, p.out);
  if (chance(0.5)) thump(p, d * 0.95, 170, 110, 0.12, 0.04);
  return d + 0.1;
} });
def('pills', { wet: 0.12, make(p) {
  const body = rnd(850, 1000);
  for (const t0 of [0, rnd(0.13, 0.17), rnd(0.28, 0.34)]) {
    const n = t0 ? 5 : 7;
    for (let i = 0; i < n; i++) {
      const t = t0 + rnd(0, 0.06);
      nburst(p, t, 'white', 'bandpass', rnd(2600, 4200), 4, rnd(0.5, 1.2), 0.0006, 0.007);
      nburst(p, t, 'white', 'bandpass', body, 7, rnd(0.4, 0.9), 0.0008, 0.012);
    }
  }
  return 0.5;
} });
def('thunder', { wet: 0.7, make(p) {
  const d = rnd(5.5, 7.5);
  const n = p.noise('brown', 0, d + 0.2), f = p.bq('lowpass', 300, 0), g = p.gain(0);
  const N = 64, c = new Float32Array(N);
  let w = 0.6;
  for (let i = 1; i < N - 1; i++) {
    const u = i / (N - 1);
    w = clamp(w + rnd(-0.24, 0.24), 0.18, 1);
    c[i] = Math.pow(1 - u, 1.3) * Math.min(1, u / 0.03) * w * 7;
  }
  p.curve(g.gain, 0, d, c);
  p.fenv(f.frequency, 0, [[0, 1000], [0.35, 420, 'e'], [d, 85, 'e']]);
  chain(n, f, g, p.out);
  nburst(p, 0, 'pink', 'lowpass', 1500, 0, 1.6, 0.012, 0.4);
  thump(p, 0.03, 58, 27, 0.55, 1.8);
  return d + 0.25;
} });

/* ---- loops ---- */

// A loop's make() builds its continuous layer and may return { tick(to), setRate(r) }: tick schedules
// the loop's discrete events (beeps, drips, breaths…) up to absolute time `to`.

def('light_buzz', { loop: true, wet: 0.1, maxDist: 14, once: 1.5, make(p) {
  const mix = p.gain(1), flick = p.gain(1);
  // ballast: mains harmonics (the 100 Hz family, with the 120 family underneath so the two beat)
  // (kept to four oscillators: there may be one of these on every ceiling panel)
  chain(p.osc('sawtooth', 100), p.bq('lowpass', 520, 0), p.gain(0.2), mix);
  chain(p.osc('sine', 120.2), p.gain(0.04), mix); chain(p.osc('sine', 240.3), p.gain(0.022), mix);
  const sq = p.osc('square', 100);
  chain(sq, p.bq('bandpass', 2400, 3), p.gain(0.02), mix);
  // the gas itself: hiss chopped at twice the mains frequency
  const ng = p.gain(0.5);
  chain(sq, p.gain(0.42), ng.gain);
  chain(p.noise('white'), p.bq('bandpass', 6800, 1.4), ng, mix);
  chain(mix, flick, p.out);
  let next = p.t0 + rnd(1, 5);
  return { tick(to, now) {
    if (next < now - 0.1) next = now;
    while (next < to) {
      // the arc stumbles
      const n = chance(0.3) ? 3 : 1;
      let t = next;
      for (let i = 0; i < n; i++) {
        flick.gain.setValueAtTime(1, t); flick.gain.linearRampToValueAtTime(0.2, t + 0.012);
        flick.gain.linearRampToValueAtTime(1.25, t + 0.05); flick.gain.linearRampToValueAtTime(1, t + 0.09);
        const c = p.at(t);
        ping(c, 0, rnd(4000, 5200), 0.035, 0.04); nburst(c, 0, 'white', 'highpass', 5000, 0, 0.2, 0.0006, 0.006);
        c.finish(0.15);
        t += rnd(0.1, 0.22);
      }
      next = t + rnd(2.5, 9);
    }
  } };
} });

def('monitor_beep', { loop: true, tempo: true, wet: 0.22, maxDist: 26, once: 0.3, make(p) {
  let next = p.t0 + 0.03;
  return { tick(to, now) {
    if (next < now - 0.1) next = now;
    while (next < to) {
      const c = p.at(next);
      ecgBeep(c, 0, 0.32);
      c.finish(0.2);
      const bpm = p.tempo > 4 ? p.tempo : 60 * p.tempo;          // rate may be given as a multiplier or as bpm
      next += 60 / clamp(bpm, 20, 240);
    }
  } };
} });
def('flatline', { loop: true, wet: 0.22, maxDist: 26, once: 3, make(p) {
  const f = p.bq('lowpass', 3200, 0), g = p.gain(0);
  chain(p.osc('square', 880), p.gain(0.2), f); chain(p.osc('sine', 880), p.gain(0.8), f);
  chain(p.osc('sine', 881.3), p.gain(0.25), f);                  // a slow beat inside the tone
  p.env(g.gain, 0, [[0, 0], [0.006, 0.26]]);
  chain(f, g, p.out);
  return null;
} });

def('phone_ring', { loop: true, tempo: true, wet: 0.4, once: 1.3, make(p) {
  // a 1990 desk phone: two tones warbling at 20 Hz, brr-brr … brr-brr
  const st = { next: p.t0 + 0.05 };
  return { tick(to, now) {
    if (st.next < now - 0.1) st.next = now;
    cadence(p, to, st, 3, (c, at, d) => {
      const o = c.osc('square', 1060, at, d + 0.03), g = c.gain(0);
      const w = c.osc('square', 20, at, d + 0.03);
      chain(w, c.gain(140), o.frequency);                               // 920 ↔ 1200 Hz
      c.env(g.gain, at, [[0, 0], [0.006, 0.16], [d, 0.16], [d + 0.012, 0]]);
      chain(o, c.bq('bandpass', 2300, 1.1), g, c.out);
      chain(o, c.bq('bandpass', 1050, 2), c.gain(0.5), g);
    });
  } };
} });

function liftMotor(p) {
  const g = p.gain(0);
  p.env(g.gain, 0, [[0, 0], [0.4, 1]]);
  chain(p.osc('sawtooth', 49), p.bq('lowpass', 210, 2), p.gain(0.3), g);
  chain(p.osc('sine', 98.4), p.gain(0.1), g);
  const wh = p.osc('sine', 331), wg = p.gain(0.012);
  p.lfo(0.31, 4, wh.frequency);
  chain(wh, wg, g);
  const rb = p.gain(1.4);
  p.lfo(0.7, 0.4, rb.gain);
  chain(p.noise('brown'), p.bq('lowpass', 130, 0), rb, g);
  g.connect(p.out);
  let next = p.t0 + rnd(0.5, 2);
  return { tick(to, now) {
    if (next < now - 0.1) next = now;
    while (next < to) {                                            // cable and guide-rail ticks
      const c = p.at(next);
      tik(c, 0, rnd(900, 1600), 0.04, 0.02); thump(c, 0, 110, 70, 0.08, 0.04);
      c.finish(0.15);
      next += rnd(0.4, 2.2);
    }
  } };
}
def('elevator_hum', { loop: true, wet: 0.3, once: 3, make: liftMotor });
def('lift_motor', { loop: true, wet: 0.3, once: 3, make: liftMotor });

function droneLow(p, level) {
  // two sines three hertz apart (48 and 51): the beat is the dread
  const g = p.gain(0);
  p.env(g.gain, 0, [[0, 0], [1.5, level]]);
  for (const [f, a] of [[48, 0.5], [51, 0.5], [96.2, 0.1], [101.9, 0.1], [24.5, 0.25]]) {
    const og = p.gain(a);
    p.lfo(rnd(0.03, 0.08), a * 0.3, og.gain);
    chain(p.osc('sine', f), og, g);
  }
  // the same three-hertz throb carried up where a phone speaker can reach it
  for (const [f, a] of [[144, 0.05], [147, 0.05], [288, 0.024], [291, 0.024], [432, 0.009], [435, 0.009]]) chain(p.osc('sine', f), p.gain(a), g);
  const mid = p.bq('bandpass', 420, 1.2), mg = p.gain(0.06);
  p.lfo(0.031, 0.035, mg.gain); p.lfo(0.06, 120, mid.frequency);
  chain(p.osc('sawtooth', 96.1), mid); chain(p.osc('sawtooth', 152.9), mid);
  chain(mid, mg, g);
  const rb = p.gain(0.9);
  p.lfo(0.13, 0.4, rb.gain);
  chain(p.noise('brown'), p.bq('lowpass', 80, 0), rb, g);
  g.connect(p.out);
}
def('drone_low', { loop: true, wet: 0.15, once: 4, make(p) { droneLow(p, 1); return null; } });

def('whisper', { loop: true, tempo: true, wet: 0.5, once: 3, make(p) {
  let next = p.t0 + 0.05;
  return { tick(to, now) {
    if (next < now - 0.1) next = now;
    while (next < to) {
      const pn = p.pan(rnd(-0.9, 0.9));
      const c = p.at(next, pn);
      pn.connect(p.out);
      const d = whisperPhrase(c, 0, { peak: rnd(0.45, 0.9) });
      c.finish(d + 0.1, [pn]);
      next += d * rnd(0.35, 0.8) / p.tempo;                       // they talk over each other
    }
  } };
} });

function breathIn(p, at, dur, peak, f = 1900, dest = null) {
  const n = p.noise('white', at, dur + 0.1), b = p.bq('bandpass', f, 1.4), b2 = p.bq('bandpass', f * 2.3, 2), g = p.gain(0);
  p.env(g.gain, at, [[0, 0], [dur * 0.55, peak], [dur, 0]]);
  p.fenv(b.frequency, at, [[0, f * 0.8], [dur, f * 1.25]]);
  chain(n, b, g, dest || p.out); chain(n, b2, p.gain(0.3), g);
  return g;
}
function breathOut(p, at, dur, peak, f = 1000, dest = null) {
  const n = p.noise('pink', at, dur + 0.1), b = p.bq('bandpass', f, 1.1), b2 = p.bq('bandpass', f * 2.6, 2), g = p.gain(0);
  p.env(g.gain, at, [[0, 0], [dur * 0.2, peak], [dur, 0]]);
  p.fenv(b.frequency, at, [[0, f * 1.15], [dur, f * 0.7]]);
  chain(n, b, g, dest || p.out); chain(n, b2, p.gain(0.2), g);
  return g;
}
def('breath', { loop: true, tempo: true, wet: 0.05, once: 4.5, make(p) {
  let next = p.t0 + 0.1;
  return { tick(to, now) {
    if (next < now - 0.1) next = now;
    while (next < to) {
      const per = (4.3 / p.tempo) * rnd(0.93, 1.07);
      const c = p.at(next);
      breathIn(c, 0, per * 0.36, 0.5); breathOut(c, per * 0.43, per * 0.47, 1.1);
      c.finish(per + 0.1);
      next += per;
    }
  } };
} });
def('breath_scared', { loop: true, tempo: true, wet: 0.06, once: 3, make(p) {
  let next = p.t0 + 0.05;
  return { tick(to, now) {
    if (next < now - 0.1) next = now;
    while (next < to) {
      const per = (rnd(1.0, 1.35)) / p.tempo;
      const c = p.at(next);
      // the breath shakes on the way in and comes out through the teeth
      const gi = breathIn(c, 0, per * 0.42, 1.0, 2300);
      chain(c.osc('sine', rnd(9, 13), 0, per * 0.45), c.gain(0.45), gi.gain);
      breathOut(c, per * 0.48, per * 0.45, 1.6, 1400);
      if (chance(0.22)) {                                          // a small sound he did not mean to make
        const f = rnd(260, 340), o = c.osc('sawtooth', f, per * 0.5, per * 0.4), b = c.bq('bandpass', 900, 3), g = c.gain(0);
        c.fenv(o.frequency, per * 0.5, [[0, f * 1.1], [per * 0.35, f * 0.85]]);
        c.env(g.gain, per * 0.5, [[0, 0], [per * 0.08, 0.1], [per * 0.36, 0]]);
        chain(o, b, g, c.out);
      }
      c.finish(per + 0.1);
      next += per;
    }
  } };
} });

def('tv_static', { loop: true, wet: 0.08, maxDist: 20, once: 2, make(p) {
  const g = p.gain(0.42), bars = p.gain(1);
  chain(p.noise('white'), p.bq('highpass', 350, 0), p.bq('lowpass', 6500, 0), bars, g, p.out);
  chain(p.osc('sawtooth', 50), p.gain(0.3), bars.gain);            // the hum bar rolling through the picture
  p.lfo(0.37, 0.12, bars.gain);
  chain(p.osc('sine', 50), p.gain(0.02), p.out);
  chain(p.osc('sine', 15625), p.gain(0.003), p.out);               // line whistle
  let next = p.t0 + rnd(0.3, 2);
  return { tick(to, now) {
    if (next < now - 0.1) next = now;
    while (next < to) {                                            // the signal almost finding something
      g.gain.setValueAtTime(0.42, next); g.gain.linearRampToValueAtTime(rnd(0.1, 0.7), next + 0.02);
      g.gain.linearRampToValueAtTime(0.42, next + rnd(0.06, 0.2));
      next += rnd(0.4, 3.5);
    }
  } };
} });

def('gurney_roll', { loop: true, wet: 0.35, once: 2.5, make(p) {
  const g = p.gain(0);
  p.env(g.gain, 0, [[0, 0], [0.25, 1]]);
  chain(p.noise('brown'), p.bq('lowpass', 190, 2), p.gain(3.2), g);          // hard wheels on lino
  const rt = p.gain(0.5), rb = p.bq('bandpass', 1250, 1.6);
  const am = p.osc('sawtooth', 11.5), am2 = p.osc('sine', 7.3);
  chain(am, p.gain(0.4), rt.gain); chain(am2, p.gain(0.25), rt.gain);
  chain(p.noise('white'), rb, rt, g);                                         // the frame rattling
  chain(p.osc('triangle', 63), p.gain(0.08), g);
  g.connect(p.out);
  let next = p.t0 + rnd(0.2, 0.8);
  let speed = 1;
  return {
    setRate(r) { speed = clamp(r, 0.2, 3); rb.frequency.setTargetAtTime(1250 * (0.7 + 0.3 * speed), p.ctx.currentTime, 0.1); },
    tick(to, now) {
      if (next < now - 0.1) next = now;
      while (next < to) {                                          // one caster that needs oil
        const c = p.at(next);
        squeak(c, 0, rnd(2300, 2700), rnd(0.07, 0.12), rnd(0.03, 0.07));
        if (chance(0.35)) { tik(c, 0.05, rnd(1500, 2400), 0.05, 0.012); thump(c, 0.05, 140, 90, 0.12, 0.04); }
        c.finish(0.3);
        next += rnd(0.78, 0.9) / speed;
      }
    },
  };
} });

def('drip', { loop: true, tempo: true, wet: 0.55, maxDist: 16, once: 0.6, make(p) {
  let next = p.t0 + 0.05;
  return { tick(to, now) {
    if (next < now - 0.1) next = now;
    while (next < to) {
      const c = p.at(next), f = rnd(620, 900);
      // a bubble closing: the pitch runs upward as it shrinks
      const o = c.osc('sine', f, 0, 0.14), g = c.gain(0);
      c.fenv(o.frequency, 0, [[0, f], [0.035, f * 2.1, 'e'], [0.1, f * 2.3]]);
      c.perc(g.gain, 0, 0.3, 0.003, 0.085);
      chain(o, g, c.out);
      nburst(c, 0, 'white', 'highpass', 3500, 0, 0.3, 0.0006, 0.004);
      if (chance(0.3)) ping(c, rnd(0.09, 0.14), f * rnd(2.4, 3), 0.07, 0.035);
      c.finish(0.3);
      next += rnd(1.3, 2.7) / p.tempo;
    }
  } };
} });

def('drag', { loop: true, tempo: true, wet: 0.3, once: 2, make(p) {
  let next = p.t0 + 0.05;
  return { tick(to, now) {
    if (next < now - 0.1) next = now;
    while (next < to) {
      // heave, slide, stop. Heave, slide, stop.
      const c = p.at(next), d = rnd(0.7, 1.0) / p.tempo;
      const g = c.gain(0), b = c.bq('bandpass', 420, 0.9);
      c.fenv(b.frequency, 0, [[0, 300], [d * 0.4, 620], [d, 360]]);
      c.env(g.gain, 0, [[0, 0], [d * 0.18, 2.6], [d * 0.75, 1.6], [d, 0]]);
      chain(c.noise('pink', 0, d + 0.05), b, g, c.out);
      const hg = c.gain(0);
      c.env(hg.gain, 0, [[0, 0], [d * 0.2, 0.35], [d, 0]]);
      chain(c.noise('white', 0, d + 0.05), c.bq('bandpass', 3000, 0.8), hg, c.out);   // cloth on the floor
      chain(c.osc('sawtooth', rnd(17, 24), 0, d), c.gain(0.9), g.gain);               // stick-slip judder
      thump(c, d * 0.02, 80, 45, 0.3, 0.12);
      if (chance(0.3)) thump(c, d, 90, 50, 0.25, 0.1);                                 // a heel catching
      c.finish(d + 0.2);
      next += d + rnd(0.25, 0.6) / p.tempo;
    }
  } };
} });

def('vent', { loop: true, wet: 0.2, maxDist: 16, once: 3, make(p) {
  const g = p.gain(1);
  p.lfo(0.21, 0.12, g.gain);
  chain(p.noise('pink'), p.bq('lowpass', 650, 0), p.gain(0.9), g);
  chain(p.noise('pink'), p.bq('bandpass', 182, 6), p.gain(1.2), g);            // the duct singing
  chain(p.noise('pink'), p.bq('bandpass', 366, 9), p.gain(0.5), g);
  const fan = p.gain(0.03);
  p.lfo(1.7, 0.012, fan.gain);
  chain(p.osc('triangle', 87), fan, g); chain(p.osc('sine', 174.5), p.gain(0.01), g);
  g.connect(p.out);
  return null;
} });
def('fridge_hum', { loop: true, wet: 0.12, maxDist: 12, once: 3, make(p) {
  const g = p.gain(1);
  for (const [f, a] of [[50, 0.16], [49.7, 0.1], [100, 0.09], [150.3, 0.04], [200, 0.015]]) chain(p.osc('sine', f), p.gain(a), g);
  const rg = p.gain(0.25);
  chain(p.osc('sine', 50), p.gain(0.2), rg.gain);
  chain(p.noise('white'), p.bq('bandpass', 240, 5), rg, g);                    // a panel vibrating
  chain(p.noise('pink'), p.bq('highpass', 2000, 0), p.gain(0.03), g);
  g.connect(p.out);
  return null;
} });

def('saw', { loop: true, wet: 0.3, once: 2, make(p) {
  // oscillating bone saw: motor whirr, a blade whine riding it, grit when it bites
  const g = p.gain(0);
  p.env(g.gain, 0, [[0, 0], [0.12, 1]]);
  const motor = p.osc('sawtooth', 186), mf = p.bq('lowpass', 1500, 2);
  chain(motor, mf, p.gain(0.14), g);
  chain(p.osc('square', 372.5), p.bq('bandpass', 1900, 2), p.gain(0.05), g);
  const whine = p.osc('sawtooth', 2940), wm = p.gain(260);
  chain(p.osc('sine', 186), wm, whine.frequency);
  chain(whine, p.bq('bandpass', 3100, 2.5), p.gain(0.05), g);
  const grit = p.gain(0.12), gm = p.gain(0.12);
  chain(p.osc('square', 186), gm, grit.gain);
  chain(p.noise('white'), p.bq('bandpass', 4200, 1.2), grit, g);
  g.connect(p.out);
  let next = p.t0 + rnd(0.4, 1.2);
  return { tick(to, now) {
    if (next < now - 0.1) next = now;
    while (next < to) {
      // load: the motor bogs down and the grit comes up
      const d = rnd(0.4, 1.3), k = rnd(0.82, 0.93);
      for (const o of [motor, whine]) {
        const f = (o === motor ? 186 : 2940) * p.rate;
        o.frequency.setTargetAtTime(f * k, next, 0.05); o.frequency.setTargetAtTime(f, next + d, 0.09);
      }
      grit.gain.setTargetAtTime(0.45, next, 0.04); grit.gain.setTargetAtTime(0.12, next + d, 0.08);
      next += d + rnd(0.3, 1.6);
    }
  } };
} });

function humRoom(p, level) {
  // A fundamental too low to hear (27.5 Hz) implied by its upper partials, two of them a hair apart
  // so the whole thing leans in and out; a pressure you feel more than hear; one high partial drifting.
  const g = p.gain(0);
  p.env(g.gain, 0, [[0, 0], [1.2, level]]);
  for (const [f, a] of [[27.5, 0.5], [55, 0.4], [55.62, 0.32], [82.5, 0.16], [110, 0.07], [137.5, 0.05], [165.6, 0.03]]) {
    const og = p.gain(a);
    p.lfo(rnd(0.02, 0.07), a * 0.35, og.gain);
    chain(p.osc('sine', f), og, g);
  }
  const pr = p.gain(1.0);
  p.lfo(0.16, 0.8, pr.gain);
  chain(p.noise('brown'), p.bq('lowpass', 150, 4), pr, g);
  const hi = p.osc('sine', 5113), hg = p.gain(0.0035);
  p.lfo(0.011, 60, hi.frequency); p.lfo(0.07, 0.003, hg.gain);
  chain(hi, hg, g);
  g.connect(p.out);
  return g;
}
def('hum_room', { loop: true, wet: 0.1, once: 4, make(p) { humRoom(p, 1); return null; } });

/* ---- the design's three signatures: the wheel, the waltz, the keys ---- */

/**
 * One squeak per wheel revolution: a short FM chirp around 2.2 kHz.
 * bend > 0 flicks upward (a light wheel skipping), bend < 0 sags (rubber dragging under a weight);
 * growl adds the octave below, which is what a loaded bearing does.
 */
function wheelChirp(p, at, f, peak, { d = 0.15, bend = 0, growl = 0, dest = null } = {}) {
  const out = dest || p.out;
  const mod = p.osc('sine', f * 0.31, at, d + 0.03), mg = p.gain(0), g = p.gain(0);
  p.env(mg.gain, at, [[0, f * 0.5 * p.rate], [d, f * 0.08 * p.rate]]);
  mod.connect(mg);
  const shape = bend < 0
    ? [[0, 1.05], [d * 0.22, 1], [d, 1 + bend]]
    : [[0, 0.86], [Math.min(0.04, d * 0.4), 1.07], [d, 0.93 + bend]];
  const voice = (ff, a) => {
    const car = p.osc('sine', ff, at, d + 0.03);
    mg.connect(car.frequency);
    p.fenv(car.frequency, at, shape.map(([t, k]) => [t, ff * k]));
    chain(car, p.bq('bandpass', ff, 2.2), p.gain(a), g);
  };
  voice(f, 1);
  if (growl) voice(f * 0.5, growl);
  p.env(g.gain, at, bend < 0
    ? [[0, 0], [0.02, peak], [d * 0.5, peak * 0.7], [d, 0]]
    : [[0, 0], [0.008, peak], [d * 0.45, peak * 0.55], [d, 0]]);
  g.connect(out);
}
/** setRate(0) parks the wheel: the bed fades and no more squeaks are scheduled until it moves again. */
function wheelRolling(p, g, r, was) {
  const rolling = r > 0.06;
  if (rolling !== was) {
    const now = p.ctx.currentTime;
    g.gain.cancelScheduledValues(now); g.gain.setTargetAtTime(rolling ? 1 : 0, now, rolling ? 0.08 : 0.12);
  }
  return rolling;
}
// Loaded (someone in the chair, or the cage): low, slow, 0.95 s a turn, and the floor rumbles under it.
// You know which wheel it is before the first squeak: this one has weight in it.
def('wheel_loaded', { loop: true, tempo: true, wet: 0.45, once: 2.4, maxDist: 70, carry: 1, bubble: true, make(p) {
  const g = p.gain(0);
  p.env(g.gain, 0, [[0, 0], [0.3, 1]]);
  chain(p.noise('brown'), p.bq('lowpass', 170, 2), p.gain(0.42), g);           // the load, through the lino
  const rt = p.gain(0.2);
  chain(p.osc('triangle', 6.3), p.gain(0.12), rt.gain);
  chain(p.noise('pink'), p.bq('bandpass', 400, 1.2), rt, g);                   // the part of the rumble a phone can play
  g.connect(p.out);
  let next = p.t0 + 0.25, speed = 1, rolling = true;
  return {
    setRate(r) { rolling = wheelRolling(p, g, r, rolling); speed = clamp(r, 0.2, 3); },
    tick(to, now) {
      if (!rolling) { next = to + 0.15; return; }
      if (next < now - 0.1) next = now;
      while (next < to) {
        const c = p.at(next);
        // down a third under the weight, long, and it sags
        wheelChirp(c, 0, 2200 * 0.794 * rnd(0.985, 1.015), 0.3, { d: rnd(0.2, 0.25), bend: -0.13, growl: 0.5 });
        thump(c, 0.03, 84, 50, 0.16, 0.1);                                      // the axle taking it
        thump(c, 0.03, 212, 140, 0.05, 0.05, null, 'triangle');
        nburst(c, 0.03, 'brown', 'lowpass', 260, 0, 0.7, 0.006, 0.12);
        c.finish(0.45);
        next += (0.95 / speed) * rnd(0.97, 1.03);
      }
    },
  };
} });
// Empty: higher, faster, 0.7 s a turn, and everything on it rattles.
def('wheel_empty', { loop: true, tempo: true, wet: 0.45, once: 2.4, maxDist: 70, carry: 1, bubble: true, make(p) {
  const g = p.gain(0);
  p.env(g.gain, 0, [[0, 0], [0.2, 1]]);
  const jg = p.gain(0.05), jit = p.osc('square', 23);                           // a loose footplate chattering all the time
  chain(jit, p.gain(0.05), jg.gain);
  chain(p.noise('white'), p.bq('bandpass', 2700, 1.6), jg, g);
  chain(p.noise('pink'), p.bq('bandpass', 900, 0.8), p.gain(0.035), g);         // small hard tyres, nothing pressing them down
  g.connect(p.out);
  let next = p.t0 + 0.2, speed = 1, rolling = true;
  return {
    setRate(r) {
      rolling = wheelRolling(p, g, r, rolling); speed = clamp(r, 0.2, 3);
      jit.frequency.setTargetAtTime(23 * (0.6 + 0.4 * speed), p.ctx.currentTime, 0.2);
    },
    tick(to, now) {
      if (!rolling) { next = to + 0.15; return; }
      if (next < now - 0.1) next = now;
      while (next < to) {
        const c = p.at(next);
        wheelChirp(c, 0, 2200 * rnd(0.985, 1.015), 0.22, { d: rnd(0.085, 0.11), bend: 0.1 });
        // the rattle burst: one noise source gated into four to six knocks, ringing the loose metal
        const n = 4 + ((Math.random() * 3) | 0), rg = c.gain(0), src = c.noise('white', 0.08, 0.36);
        chain(src, c.bq('bandpass', rnd(1700, 2400), 7), c.gain(3.2), rg);
        chain(src, c.bq('bandpass', rnd(3300, 4100), 9), c.gain(1.6), rg);
        chain(src, c.bq('bandpass', rnd(580, 700), 4), c.gain(1.5), rg);
        chain(src, c.bq('highpass', 5000, 0), c.gain(0.25), rg);
        let t = c.T(0.09);
        rg.gain.setValueAtTime(0, t);
        for (let i = 0; i < n; i++) {
          const a = (1 - i / (n + 2)) * rnd(0.4, 0.6);
          rg.gain.setValueAtTime(0.0001, t); rg.gain.linearRampToValueAtTime(a, t + 0.0012);
          rg.gain.exponentialRampToValueAtTime(0.0008, t + rnd(0.018, 0.026));
          t += rnd(0.028, 0.05);
        }
        rg.gain.setValueAtTime(0, t);
        rg.connect(c.out);
        ping(c, 0.09, rnd(1900, 2500), 0.03, 0.08); ping(c, 0.12, rnd(2800, 3600), 0.02, 0.06);
        c.finish(0.55);
        next += (0.7 / speed) * rnd(0.97, 1.03);
      }
    },
  };
} });

// The waltz: E4 G4 B4 | A4 G4 E4, in three.
const WALTZ = [329.63, 392.0, 493.88, 440.0, 392.0, 329.63];
const cents = (c) => Math.pow(2, c / 1200);
// A closed mouth lets almost nothing out above the second partial.
const HUM_MAN = [0, 1, 0.74, 0.24, 0.1, 0.05, 0.03, 0.015];
const HUM_WOMAN = [0, 1, 0.32, 0.1, 0.04, 0.02];

/**
 * A hummed phrase as ONE continuous voice, the way a person hums: the pitch slides from note to note
 * and never sits quite still, each note is a soft push of air rather than a new attack, vibrato only
 * arrives on a note that is held, and the last note sags as the breath runs out.
 *   notes  [{ t, d, f, flat?, acc? }]  start, length (seconds), pitch (Hz), extra cents, loudness
 *   flat   cents under pitch for the whole phrase,  sag  extra cents lost over the final note
 * Returns the phrase length in seconds.
 */
function humLine(p, at, notes, { peak = 0.2, breath = 0.4, flat = 0, sag = 0, harm = HUM_MAN, key = 'hum_m', dest = null } = {}) {
  const out = dest || p.out, R = p.rate;
  const last = notes[notes.length - 1], total = last.t + last.d + 0.35;
  const o = p.oscW(key, harm, notes[0].f, at, total + 0.1);
  const F = o.frequency, g = p.gain(0), bg = p.gain(0);
  const vib = p.osc('sine', rnd(4.5, 5.1), at, total + 0.1), vg = p.gain(0);     // slow, and late
  chain(vib, vg, F);
  F.setValueAtTime(notes[0].f * cents(flat - rnd(55, 85)) * R, p.T(at));         // found from underneath
  g.gain.setValueAtTime(0, p.T(at)); bg.gain.setValueAtTime(0, p.T(at)); vg.gain.setValueAtTime(0, p.T(at));
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i], ts = at + n.t, fin = i === notes.length - 1;
    const f = n.f * cents(flat + (n.flat || 0) + rnd(-5, 5)) * R;
    const a = peak * (n.acc || 1) * rnd(0.92, 1.04);
    F.setTargetAtTime(f, p.T(ts - (i ? 0.03 : 0)), i ? rnd(0.026, 0.04) : 0.05);   // the slide into the note
    F.setTargetAtTime(f * cents(rnd(-7, 4)), p.T(ts + n.d * 0.5), 0.12);           // and it does not stay put
    if (i) {                                                                      // "mm-mm": the air dips between notes
      g.gain.setTargetAtTime(a * 0.5, p.T(ts - 0.055), 0.018);
      bg.gain.setTargetAtTime(breath * peak * 1.6, p.T(ts - 0.055), 0.02);
    }
    g.gain.setTargetAtTime(a, p.T(ts + (i ? 0.012 : 0)), i ? 0.04 : 0.07);
    bg.gain.setTargetAtTime(breath * peak, p.T(ts + 0.03), 0.05);
    vg.gain.setTargetAtTime(f * (n.d > 0.75 ? 0.011 : 0.003), p.T(ts + Math.min(0.35, n.d * 0.4)), 0.15);
    if (fin) {
      F.setTargetAtTime(f * cents(-sag), p.T(ts + n.d * 0.5), n.d * 0.3);
      g.gain.setTargetAtTime(a * 0.55, p.T(ts + n.d * 0.45), n.d * 0.22);
      g.gain.setTargetAtTime(0, p.T(ts + n.d - 0.12), 0.085);
      bg.gain.setTargetAtTime(0, p.T(ts + n.d - 0.1), 0.1);
      vg.gain.setTargetAtTime(0, p.T(ts + n.d - 0.1), 0.1);
    } else {
      vg.gain.setTargetAtTime(f * 0.002, p.T(ts + n.d - 0.08), 0.04);
    }
  }
  // nobody holds a pitch or a level dead still
  const wob = chain(p.noise('brown', at, total + 0.1, 0.5), p.bq('lowpass', 9, 0));
  chain(wob, p.gain(notes[0].f * 0.03 * R), F);
  chain(wob, p.gain(peak * 0.5), g.gain);
  // the head: a soft low-pass, the nose, and the air that leaks with the sound
  chain(o, p.bq('lowpass', 1150, 0.4), p.bq('peaking', 275, 1.6, 5), g, out);
  chain(p.noise('pink', at, total + 0.1), p.bq('bandpass', 1900, 1.1), bg, out);
  return total;
}

/** The six notes laid out in three-time with a human's idea of the beat. */
function waltzNotes(beat, { octave = 1, topFlat = 0, hold = 2.2 } = {}) {
  const notes = [];
  let t = 0;
  for (let i = 0; i < 6; i++) {
    const b = beat * rnd(0.965, 1.04) * (i % 3 === 0 ? 1.05 : 1);                  // leaning on the one
    const d = i === 5 ? beat * hold : b;
    notes.push({ t, d, f: WALTZ[i] * octave, flat: i === 2 ? topFlat : 0, acc: i % 3 === 0 ? 1 : i === 2 ? 0.94 : 0.84 });
    t += b;
  }
  return notes;
}

// Gideon. An old man humming to himself an octave under the tune, in no hurry, a shade under the
// note and never quite reaching the top one. It is the gentlest sound on the ward.
def('hum_waltz', { loop: true, tempo: true, wet: 0.55, once: 6.5, maxDist: 60, carry: 1, bubble: true, make(p) {
  let next = p.t0 + 0.12, n = 0;
  return { tick(to, now) {
    if (next < now - 0.1) next = now;
    while (next < to) {
      const beat = 0.68 / p.tempo, c = p.at(next);
      const notes = waltzNotes(beat, { octave: 0.5, topFlat: -17, hold: 2.3 });
      const start = n ? beat * 0.95 : 0.1;                                        // room for the breath
      if (n) breathIn(c, start - beat * 0.8, beat * 0.62, 0.1, 1250, c.out);      // in through the nose
      const d = humLine(c, start, notes, { peak: 0.2 * rnd(0.82, 1), breath: 0.34, flat: -17, sag: 30 });
      c.finish(start + d + 0.1);
      next += start + notes[5].t + notes[5].d + beat * rnd(0.1, 0.3);
      n++;
    }
  } };
} });
// Dani, once, making the tea: the same tune at pitch, quick and light and nearly in tune. Her father's daughter.
def('hum_dani', { wet: 0.3, make(p) {
  const notes = waltzNotes(0.5, { topFlat: -8, hold: 1.7 });
  return humLine(p, 0, notes, { peak: 0.17, breath: 0.26, flat: -4, sag: 12, harm: HUM_WOMAN, key: 'hum_w' }) + 0.1;
} });

/** One note of the band's lead (a violin, more or less). */
function radioNote(c, at, f, d, peak, dest = null) {
  const o = c.osc('sawtooth', f, at, d + 0.1), o2 = c.osc('sine', f * 1.0015, at, d + 0.1), g = c.gain(0), lp = c.bq('lowpass', 2400, 0);
  chain(c.osc('sine', 5.6, at, d + 0.1), c.gain(f * 0.007 * c.rate), o.frequency);
  c.env(g.gain, at, [[0, 0], [0.06, peak], [d * 0.8, peak * 0.85], [d, 0]]);
  chain(o, c.gain(0.45), lp); chain(o2, lp); chain(lp, g, dest || c.out);
}
// Rosa's valve radio: a small dance band playing the same six notes on a worn record, heard through
// a three-inch speaker — no bottom, no top, the pitch swimming a little, dust all the way through.
def('radio_waltz', { loop: true, tempo: true, wet: 0.2, once: 6.8, bubble: true, make(p) {
  const band = p.gain(1), wow = p.delay(0.012, 0.05), sat = p.shape(1.8), fade = p.gain(1);
  p.lfo(0.63, 0.0016, wow.delayTime);                                              // the turntable is not quite round
  p.lfo(0.17, 0.22, fade.gain);                                                    // and the station drifts
  chain(band, wow, p.bq('highpass', 480, 0), p.bq('highpass', 560, 1.2), p.bq('peaking', 1350, 1.2, 6), p.bq('lowpass', 2500, 1.2), sat, fade, p.out);
  // dust and a tired valve: clicks all the time, a fry of hiss under them
  const cr = p.noise('crackle', 0, 0, rnd(0.9, 1.1)), cg = p.gain(1.5);
  p.lfo(0.23, 0.45, cg.gain);
  chain(cr, p.bq('highpass', 900, 0), p.bq('lowpass', 5200, 0), cg, p.out);
  const hg = p.gain(0.055);
  p.lfo(0.11, 0.02, hg.gain);
  chain(p.noise('pink'), p.bq('bandpass', 2800, 0.7), hg, p.out);
  const bars = [[82.41, [196, 246.94, 329.63]], [110, [220, 261.63, 329.63]], [82.41, [196, 246.94, 329.63]], [123.47, [220, 246.94, 311.13]]];
  let next = p.t0 + 0.1, bar = 0;
  return { tick(to, now) {
    if (next < now - 0.1) next = now;
    while (next < to) {
      const beat = 0.56 / p.tempo, c = p.at(next, band), b = bars[bar % 4];
      // oom
      const bo = c.osc('triangle', b[0] * 2, 0, beat * 1.1), bg = c.gain(0);
      c.env(bg.gain, 0, [[0, 0], [0.02, 0.2], [beat * 0.9, 0.0005, 'e']]);
      chain(bo, bg, c.out);
      // pah pah
      for (const k of [1, 2]) for (const f of b[1]) {
        const o = c.osc('triangle', f * 2, k * beat, beat * 0.5), g = c.gain(0);
        c.env(g.gain, k * beat, [[0, 0], [0.015, 0.035], [beat * 0.4, 0.0005, 'e']]);
        chain(o, g, c.out);
      }
      // the tune on bars 1 and 2 (a violin, more or less), a held note on 3, nothing on 4
      const mel = bar % 4 === 0 ? WALTZ.slice(0, 3) : bar % 4 === 1 ? WALTZ.slice(3) : bar % 4 === 2 ? [WALTZ[5]] : [];
      mel.forEach((f, i) => radioNote(c, i * beat, f * 2, (bar % 4 === 2 ? 2.6 : 0.95) * beat, 0.12));
      c.finish(beat * 3.4);
      next += beat * 3; bar++;
    }
  } };
} });

function keyPings(p, at, lo, hi, peak, n = 4) {
  for (let i = 0; i < n; i++) {
    const t = at + i * rnd(0.018, 0.045), f = rnd(lo, hi);
    ping(p, t, f, peak * rnd(0.6, 1), rnd(0.05, 0.14)); ping(p, t, f * 1.48, peak * 0.3, 0.05);
    nburst(p, t, 'white', 'highpass', lo * 1.5, 0, peak * 3, 0.0005, 0.004);
  }
}
// Gideon: a heavy ring, low. Dani: a belt clip, bright, on every step.
def('keys_gideon', { wet: 0.35, make(p) { keyPings(p, 0, 2100, 3400, 0.08); thump(p, 0.01, 300, 200, 0.05, 0.03); return 0.35; } });
def('keys_dani', { wet: 0.25, make(p) { keyPings(p, 0, 4300, 7000, 0.06); return 0.3; } });

/* ---- ward machines ---- */

function tone(p, at, f, dur, peak, type = 'square', dest = null) {
  const o = p.osc(type, f, at, dur + 0.03), g = p.gain(0);
  p.env(g.gain, at, [[0, 0], [0.004, peak], [dur, peak], [dur + 0.012, 0]]);
  chain(o, g, dest || p.out);
  return o;
}
def('reader_ok', { wet: 0.2, make(p) {
  const f = p.bq('bandpass', 2900, 1.5);
  f.connect(p.out);
  tone(p, 0, 2350, 0.07, 0.25, 'square', f); tone(p, 0.11, 3140, 0.1, 0.25, 'square', f);
  tik(p, 0.26, 1400, 0.16); thump(p, 0.26, 150, 90, 0.3, 0.07);          // the maglock letting go
  const o = p.osc('sawtooth', 100, 0.27, 0.5), g = p.gain(0);
  p.env(g.gain, 0.27, [[0, 0], [0.01, 0.05], [0.4, 0.04], [0.45, 0]]);
  chain(o, p.bq('lowpass', 700, 0), g, p.out);
  return 0.85;
} });
def('reader_deny', { wet: 0.2, make(p) {
  const f = p.bq('bandpass', 1400, 1);
  f.connect(p.out);
  for (const t of [0, 0.19]) { tone(p, t, 392, 0.13, 0.2, 'square', f); tone(p, t, 415.3, 0.13, 0.16, 'square', f); }
  return 0.45;
} });
def('kiosk_beep', { wet: 0.3, make(p) {
  const f = p.bq('bandpass', 1900, 1.2);
  f.connect(p.out);
  tone(p, 0, 1318.5, 0.11, 0.25, 'square', f);
  return 0.2;
} });
def('printer', { wet: 0.2, make(p, o) {
  const lines = o.lines || 6;
  let t = 0;
  for (let i = 0; i < lines; i++) {
    const d = rnd(0.16, 0.3);
    const g = p.gain(0), n = p.noise('white', t, d + 0.05), b = p.bq('bandpass', 2100, 2.5);
    p.env(g.gain, t, [[0, 0], [0.006, 1.6], [d, 1.6], [d + 0.008, 0]]);
    const head = p.osc('square', rnd(170, 190), t, d + 0.05);              // the head stepping across
    chain(head, p.gain(0.9), g.gain);
    chain(n, b, g, p.out);
    chain(head, p.bq('bandpass', 900, 3), p.gain(0.02), g);
    t += d;
    tik(p, t + 0.012, 1500, 0.1, 0.012); thump(p, t + 0.012, 180, 120, 0.1, 0.03);     // line feed
    t += rnd(0.06, 0.1);
  }
  return t + 0.15;
} });
def('kettle', { wet: 0.15, make(p, o) {
  const D = o.duration || 5.5;
  // the element singing, the water coming up, the click
  const g = p.gain(0), f = p.bq('lowpass', 300, 2);
  p.fenv(f.frequency, 0, [[0, 220], [D, 900, 'e']]);
  p.env(g.gain, 0, [[0, 0], [D * 0.5, 0.8], [D, 2.4], [D + 0.9, 0.0005, 'e']]);
  const am = p.gain(0.6);
  chain(p.noise('brown', 0, D + 1, 0.6), p.bq('lowpass', 14, 0), p.gain(2.2), am.gain);   // lumpy boil
  chain(p.noise('brown', 0, D + 1), f, am, g, p.out);
  const hg = p.gain(0);
  p.env(hg.gain, 0, [[0, 0.02], [D, 0.4], [D + 0.5, 0.0005, 'e']]);
  chain(p.noise('white', 0, D + 1), p.bq('bandpass', 4200, 0.8), hg, p.out);
  const sing = p.osc('sine', 1150, 0, D * 0.6), sg = p.gain(0);
  p.env(sg.gain, 0, [[0, 0], [D * 0.15, 0.02], [D * 0.55, 0]]);
  chain(sing, sg, p.out);
  tik(p, D, 1800, 0.3); thump(p, D, 240, 150, 0.25, 0.04);
  return D + 1;
} });
def('pour_tea', { wet: 0.12, make(p, o) {
  const D = o.duration || 1.8;
  const g = p.gain(0), b = p.bq('bandpass', 700, 2.2);
  p.fenv(b.frequency, 0, [[0, 620], [D, 1500, 'e']]);                    // the cup filling
  p.env(g.gain, 0, [[0, 0], [0.08, 2.2], [D - 0.15, 1.8], [D, 0]]);
  chain(p.osc('sine', rnd(17, 23), 0, D), p.gain(0.7), g.gain);
  chain(p.noise('pink', 0, D + 0.05), b, g, p.out);
  const hg = p.gain(0);
  p.env(hg.gain, 0, [[0, 0], [0.08, 0.25], [D - 0.1, 0.2], [D, 0]]);
  chain(p.noise('white', 0, D + 0.05), p.bq('highpass', 3500, 0), hg, p.out);
  for (let i = 0; i < 5; i++) ping(p, rnd(0.1, D), rnd(500, 1100), 0.03, 0.03);
  ping(p, D + 0.05, rnd(900, 1300), 0.04, 0.04);
  return D + 0.2;
} });
function clockTick(p, at, f, peak) {
  nburst(p, at, 'white', 'bandpass', f, 6, peak * 9, 0.0006, 0.012);
  nburst(p, at, 'white', 'highpass', 3000, 0, peak * 1.2, 0.0005, 0.003);
  ping(p, at, f * 0.48, peak * 0.25, 0.03);
}
def('clock_tick', { loop: true, tempo: true, wet: 0.3, maxDist: 14, once: 1.1, make(p) {
  let next = p.t0 + 0.05, i = 0;
  return { tick(to, now) {
    if (next < now - 0.1) next = now;
    while (next < to) {
      const c = p.at(next);
      clockTick(c, 0, i++ % 2 ? 1750 : 2150, 0.1);
      c.finish(0.1);
      next += 1 / p.tempo;
    }
  } };
} });
def('clock_tick_loud', { wet: 0.7, make(p) {
  // 03:07
  clockTick(p, 0, 1900, 0.3);
  thump(p, 0, 210, 110, 0.5, 0.09);
  nburst(p, 0, 'white', 'bandpass', 640, 3, 4, 0.001, 0.05);
  metal(p, 0.002, 520, R_PIPE, 0.05, 0.25);
  return 0.5;
} });
def('tap_run', { loop: true, wet: 0.2, maxDist: 16, once: 2, make(p) {
  const g = p.gain(0);
  p.env(g.gain, 0, [[0, 0], [0.12, 1]]);
  const a = p.gain(1.4);
  p.lfo(0.31, 0.25, a.gain);
  chain(p.noise('white'), p.bq('highpass', 1500, 0), p.bq('bandpass', 3200, 0.7), a, g);
  chain(p.noise('pink'), p.bq('bandpass', 520, 1.6), p.gain(0.7), g);     // the basin
  const gl = p.gain(0.25);
  chain(p.osc('sine', 13), p.gain(0.2), gl.gain);
  chain(p.noise('pink'), p.bq('bandpass', 250, 4), gl, g);                // the plughole
  g.connect(p.out);
  return null;
} });
def('water_wash', { loop: true, wet: 0.2, maxDist: 16, once: 3, make(p) {
  const g = p.gain(0), a = p.gain(1.0);
  p.env(g.gain, 0, [[0, 0], [0.12, 1]]);
  chain(p.noise('white'), p.bq('highpass', 1500, 0), p.bq('bandpass', 3000, 0.7), a, g);
  chain(p.noise('pink'), p.bq('bandpass', 520, 1.6), p.gain(0.6), g);
  g.connect(p.out);
  let next = p.t0 + 0.3;
  return { tick(to, now) {
    if (next < now - 0.1) next = now;
    while (next < to) {
      // hands turning over under the stream: it is broken up, and slaps
      const d = rnd(0.25, 0.5);
      a.gain.setTargetAtTime(rnd(0.35, 0.6), next, 0.03); a.gain.setTargetAtTime(1.0, next + d, 0.06);
      const c = p.at(next);
      nburst(c, 0, 'pink', 'bandpass', rnd(900, 1500), 1.5, rnd(1.2, 2.4), 0.02, d * 0.8);
      if (chance(0.5)) nburst(c, d * 0.5, 'white', 'highpass', 2500, 0, 0.6, 0.004, 0.05);
      c.finish(d + 0.2);
      next += d + rnd(0.15, 0.5);
    }
  } };
} });
def('oxygen_hiss', { loop: true, wet: 0.1, maxDist: 14, once: 3, make(p) {
  const g = p.gain(0.5);
  p.lfo(0.4, 0.05, g.gain);
  chain(p.noise('white'), p.bq('bandpass', 6200, 1.6), g, p.out);
  chain(p.noise('white'), p.bq('highpass', 9000, 0), p.gain(0.12), p.out);
  let next = p.t0 + 0.2;
  return { tick(to, now) {
    if (next < now - 0.1) next = now;
    while (next < to) {                                                    // the humidifier bottle
      const c = p.at(next), f = rnd(380, 620);
      const o = c.osc('sine', f, 0, 0.07), og = c.gain(0);
      c.fenv(o.frequency, 0, [[0, f], [0.04, f * 1.5]]);
      c.perc(og.gain, 0, rnd(0.03, 0.07), 0.004, 0.045);
      chain(o, og, c.out);
      c.finish(0.1);
      next += rnd(0.06, 0.3);
    }
  } };
} });
def('ventilator', { loop: true, tempo: true, wet: 0.25, maxDist: 20, once: 4.2, make(p) {
  chain(p.osc('sine', 100), p.gain(0.02), p.out); chain(p.noise('pink'), p.bq('bandpass', 900, 0.6), p.gain(0.05), p.out);
  let next = p.t0 + 0.1;
  return { tick(to, now) {
    if (next < now - 0.1) next = now;
    while (next < to) {
      // 15 breaths a minute, none of them his
      const per = 4 / p.tempo, c = p.at(next), tin = per * 0.3, tout = per * 0.42;
      tik(c, 0, 1250, 0.07); thump(c, 0, 130, 85, 0.14, 0.05);            // valve
      const gi = c.gain(0), bi = c.bq('bandpass', 520, 1.3);
      c.fenv(bi.frequency, 0, [[0, 420], [tin, 980]]);
      c.env(gi.gain, 0, [[0, 0], [0.08, 1.3], [tin - 0.05, 1.6], [tin, 0]]);
      chain(c.noise('pink', 0, tin + 0.05), bi, gi, c.out);
      const bo = c.osc('sawtooth', 58, 0, tin), bog = c.gain(0);             // bellows motor
      c.fenv(bo.frequency, 0, [[0, 52], [tin, 71]]);
      c.env(bog.gain, 0, [[0, 0], [0.05, 0.1], [tin - 0.04, 0.1], [tin, 0]]);
      chain(bo, c.bq('lowpass', 500, 0), bog, c.out);
      tik(c, tin + 0.02, 1700, 0.06); thump(c, tin + 0.02, 150, 100, 0.1, 0.04);
      const go = c.gain(0), bx = c.bq('bandpass', 760, 1);
      c.fenv(bx.frequency, tin + 0.05, [[0, 900], [tout, 380]]);
      c.env(go.gain, tin + 0.05, [[0, 0], [0.06, 1.0], [tout, 0]]);
      chain(c.noise('pink', tin, tout + 0.15), bx, go, c.out);
      c.finish(per * 0.8 + 0.2);
      next += per;
    }
  } };
} });
function cadence(p, to, st, period, ring) {
  // UK double ring: 0.4 on, 0.2 off, 0.4 on, 2 s off
  while (st.next < to) {
    const c = p.at(st.next);
    ring(c, 0, 0.4); ring(c, 0.6, 0.4);
    c.finish(1.2);
    st.next += period / p.tempo;
  }
}
def('ringback', { loop: true, tempo: true, wet: 0, once: 3, make(p) {
  const st = { next: p.t0 + 0.05 };
  return { tick(to, now) {
    if (st.next < now - 0.1) st.next = now;
    cadence(p, to, st, 3, (c, at, d) => {
      const f = c.bq('bandpass', 1100, 0.8), g = c.gain(0);
      c.env(g.gain, at, [[0, 0], [0.01, 0.22], [d, 0.22], [d + 0.01, 0]]);
      chain(c.osc('sine', 400, at, d + 0.03), g); chain(c.osc('sine', 450, at, d + 0.03), g);
      chain(g, f, c.shape(1.5), c.out);
    });
  } };
} });
def('dial_tone', { loop: true, wet: 0, once: 2, make(p) {
  const g = p.gain(0);
  p.env(g.gain, 0, [[0, 0], [0.02, 0.2]]);
  chain(p.osc('sine', 350), g); chain(p.osc('sine', 450), g);
  chain(g, p.bq('bandpass', 1000, 0.8), p.out);
  chain(p.noise('pink'), p.bq('bandpass', 1800, 0.8), p.gain(0.02), p.out);
  return null;
} });
def('ringtone_mobile', { loop: true, tempo: true, wet: 0.2, once: 2.4, make(p) {
  const seq = [1318.5, 1568, 1975.5, 1568, 1318.5, 1568, 2349.3, 1975.5];
  let next = p.t0 + 0.05;
  return { tick(to, now) {
    if (next < now - 0.1) next = now;
    while (next < to) {
      const c = p.at(next), f = c.bq('bandpass', 2300, 0.9);
      f.connect(c.out);
      for (let r = 0; r < 2; r++) seq.forEach((n, i) => tone(c, r * 0.8 + i * 0.09, n, 0.07, 0.16, 'square', f));
      for (const t of [0, 0.8]) {                                           // and it buzzes against the table
        const o = c.osc('sawtooth', 165, t, 0.75), g = c.gain(0);
        c.env(g.gain, t, [[0, 0], [0.03, 0.05], [0.68, 0.05], [0.72, 0]]);
        chain(o, c.bq('lowpass', 600, 0), g, c.out);
      }
      c.finish(1.7);
      next += 2.6 / p.tempo;
    }
  } };
} });
def('call_buzz', { loop: true, tempo: true, wet: 0.35, once: 1.4, make(p) {
  let next = p.t0 + 0.05;
  return { tick(to, now) {
    if (next < now - 0.1) next = now;
    while (next < to) {
      const c = p.at(next), d = 0.42, g = c.gain(0), f = c.bq('bandpass', 1500, 0.9);
      c.env(g.gain, 0, [[0, 0], [0.008, 0.2], [d, 0.2], [d + 0.015, 0]]);
      chain(c.osc('square', 100, 0, d + 0.03), c.gain(0.5), g.gain);
      chain(c.osc('sawtooth', 587.3, 0, d + 0.03), g); chain(c.osc('sawtooth', 592, 0, d + 0.03), g);
      chain(g, f, c.out);
      c.finish(d + 0.1);
      next += 1.5 / p.tempo;
    }
  } };
} });

/* ---- weather ---- */

function rainBed(p, { level = 1, drops = [0.05, 0.3], dropLevel = 1, roof = 0.5, gust = 0 } = {}) {
  for (const side of [-1, 1]) {
    const g = p.gain(1.3 * level);
    p.lfo(rnd(0.05, 0.12), 0.3 * level, g.gain);
    const b = p.bq('bandpass', 1500, 0.4);
    if (gust) p.lfo(rnd(0.07, 0.13), 500 * gust, b.frequency);
    chain(p.noise('pink'), p.bq('highpass', 500, 0), b, g, p.pan(side * 0.75), p.out);
  }
  chain(p.noise('white'), p.bq('highpass', 5200, 0), p.gain(0.1 * level), p.out);
  chain(p.noise('brown'), p.bq('lowpass', 240, 0), p.gain(roof), p.out);  // the roof
  if (gust) {                                                              // wind leaning on the building
    const wg = p.gain(0.5 * gust), wb = p.bq('bandpass', 300, 1.2);
    p.lfo(0.09, 0.45 * gust, wg.gain); p.lfo(0.06, 130, wb.frequency);
    chain(p.noise('pink'), wb, wg, p.out);
  }
  const pans = [p.pan(-0.8), p.pan(0), p.pan(0.8)];
  for (const pn of pans) pn.connect(p.out);
  let next = p.t0 + 0.05;
  return { tick(to, now) {
    if (next < now - 0.1) next = now;
    while (next < to) {                                                    // single drops on glass and sill
      const c = p.at(next, pick(pans));
      nburst(c, 0, 'white', 'bandpass', rnd(2200, 6000), 6, rnd(2, 7) * dropLevel, 0.0008, rnd(0.008, 0.02));
      if (chance(0.3)) ping(c, 0, rnd(900, 1800), 0.02 * dropLevel, 0.03);
      c.finish(0.08);
      next += rnd(drops[0], drops[1]);
    }
  } };
}
def('rain', { loop: true, wet: 0.1, once: 5, make(p) { return rainBed(p); } });
def('rain_drizzle', { loop: true, wet: 0.1, once: 5, make(p) { return rainBed(p, { level: 0.3, drops: [0.12, 0.7], dropLevel: 0.7, roof: 0.12 }); } });
def('rain_storm', { loop: true, wet: 0.12, once: 5, make(p) { return rainBed(p, { level: 1.9, drops: [0.05, 0.2], dropLevel: 1.7, roof: 1.5, gust: 1 }); } });
def('wind_gap', { loop: true, wet: 0.3, maxDist: 18, once: 4, make(p) {
  // a window that does not quite shut
  const n = p.noise('pink');
  for (const [f, q, a] of [[640, 14, 2.2], [1310, 18, 0.9]]) {
    const b = p.bq('bandpass', f, q), g = p.gain(a * 0.5);
    p.lfo(rnd(0.08, 0.14), f * 0.22, b.frequency); p.lfo(rnd(0.11, 0.2), a * 0.45, g.gain);
    chain(n, b, g, p.out);
  }
  const lg = p.gain(0.5);
  p.lfo(0.13, 0.35, lg.gain);
  chain(p.noise('brown'), p.bq('lowpass', 200, 0), lg, p.out);
  return null;
} });

/* ---- the lift ---- */

def('lift_jolt', { wet: 0.6, make(p) {
  thump(p, 0, 75, 34, 0.9, 0.3);
  nburst(p, 0, 'white', 'lowpass', 1100, 0, 2.6, 0.002, 0.12);
  metal(p, 0.004, 196, [1, 2.05, 3.1, 4.4, 6.3], 0.16, 1.4);              // the cable
  for (let i = 0; i < 6; i++) tik(p, 0.08 + i * rnd(0.03, 0.06), rnd(900, 1900), 0.08 / (i + 1), 0.015);
  creak(p, 0.15, 0.7, { lo: 10, hi: 40, peak: 0.25, res: [240, 520, 1100], q: 10 });
  return 1.6;
} });

/* ---- small, close things ---- */

def('hiss_inject', { wet: 0.1, make(p) {
  tik(p, 0, 2600, 0.1, 0.008);
  const g = p.gain(0), b = p.bq('highpass', 3800, 2);
  p.fenv(b.frequency, 0.01, [[0, 5200], [0.4, 3200]]);
  p.env(g.gain, 0.01, [[0, 0], [0.012, 1.3], [0.12, 0.7], [0.42, 0.0005, 'e']]);
  chain(p.noise('white', 0.01, 0.5), b, g, p.out);
  return 0.5;
} });
def('chain_rattle', { wet: 0.45, make(p) {
  const n = 9 + ((Math.random() * 6) | 0), base = rnd(1500, 2100);
  let t = 0;
  for (let i = 0; i < n; i++) {
    metal(p, t, base * rnd(0.8, 1.5), [1, 1.61, 2.47, 3.3], rnd(0.05, 0.12) * (1 - i / (n * 1.6)), rnd(0.04, 0.1));
    t += rnd(0.02, 0.11);
  }
  thump(p, t * 0.5, 160, 100, 0.1, 0.05);
  return t + 0.3;
} });
def('page_turn', { wet: 0.1, make(p) {
  const d = rnd(0.28, 0.36), g = p.gain(0), b = p.bq('bandpass', 2600, 0.8);
  p.fenv(b.frequency, 0, [[0, 1800], [d * 0.6, 4800], [d, 3000]]);
  p.env(g.gain, 0, [[0, 0], [d * 0.45, 1.0], [d * 0.8, 0.5], [d, 0]]);
  chain(p.noise('white', 0, d + 0.05), b, g, p.out);
  nburst(p, d * 0.85, 'white', 'highpass', 3000, 0, 0.9, 0.001, 0.02);  // the flick as it lands
  thump(p, d * 0.85, 260, 180, 0.05, 0.03);
  return d + 0.12;
} });
def('slat_breath', { wet: 0.05, make(p) {
  // your own breath, an inch from painted steel
  const box = p.gain(1);
  chain(box, p.out);
  chain(box, p.bq('bandpass', 1180, 7), p.gain(1.6), p.out); chain(box, p.bq('bandpass', 2450, 9), p.gain(0.9), p.out);
  const gi = breathIn(p, 0, 0.8, 0.6, 2100), go = breathOut(p, 1.0, 1.1, 1.3, 1200);
  gi.disconnect(); go.disconnect(); gi.connect(box); go.connect(box);
  chain(p.osc('sine', rnd(8, 11), 0, 0.9), p.gain(0.25), gi.gain);
  return 2.3;
} });

/* ---- more of the ward: story beats that need a sound of their own ---- */

function footDrag(p, at, dur, peak) {
  const g = p.gain(0), b = p.bq('bandpass', 520, 0.9);
  p.fenv(b.frequency, at, [[0, 380], [dur * 0.5, 700], [dur, 420]]);
  p.env(g.gain, at, [[0, 0], [dur * 0.25, peak], [dur * 0.8, peak * 0.6], [dur, 0]]);
  chain(p.noise('pink', at, dur + 0.05), b, g, p.out);
  const hg = p.gain(0);
  p.env(hg.gain, at, [[0, 0], [dur * 0.3, peak * 0.12], [dur, 0]]);
  chain(p.noise('white', at, dur + 0.05), p.bq('bandpass', 3200, 0.8), hg, p.out);   // grit under the sole
  chain(p.osc('sawtooth', rnd(21, 29), at, dur), p.gain(peak * 0.35), g.gain);       // stick-slip
}
// Gideon's walk: the good foot lands, the other is brought up along the floor after it.
def('step_limp', { wet: 0.45, make(p) {
  footstep(p, 0, { low: 80, body: 520, click: 1.1, weight: 1.5, bright: 0.75 });
  footDrag(p, 0.2, rnd(0.3, 0.38), 1.5);
  thump(p, 0.56, 92, 60, 0.12, 0.05);
  return 0.78;
} });
def('step_drag', { wet: 0.45, make(p) { const d = rnd(0.3, 0.4); footDrag(p, 0, d, 2.2); return d + 0.1; } });
// Edie: slippers on lino.
def('step_shuffle', { wet: 0.3, make(p) {
  const d = rnd(0.16, 0.24), g = p.gain(0), b = p.bq('bandpass', 1100, 0.8);
  p.env(g.gain, 0, [[0, 0], [d * 0.3, 1.5], [d, 0]]);
  p.fenv(b.frequency, 0, [[0, 800], [d, 1500]]);
  chain(p.noise('pink', 0, d + 0.05), b, g, p.out);
  thump(p, d * 0.8, 120, 80, 0.07, 0.04);
  return d + 0.1;
} });
// A bedside monitor that wants somebody: three quick beeps, higher than the pulse tone, over and over.
def('monitor_alarm', { loop: true, tempo: true, wet: 0.3, once: 2.6, make(p) {
  let next = p.t0 + 0.05;
  return { tick(to, now) {
    if (next < now - 0.1) next = now;
    while (next < to) {
      const c = p.at(next);
      for (let i = 0; i < 3; i++) ecgBeep(c, i * 0.19, 0.32, 1046.5);
      c.finish(0.8);
      next += 1.25 / p.tempo;
    }
  } };
} });
/**
 * The PA with nobody talking (PA-4, and the refusal branch): chime, the key going down, `duration` seconds of
 * a room heard through a horn speaker, the key coming up. opts: { duration = 4, chime = true, squeak = true
 * (one wheel squeak in the room), waltz = false (the radio is playing there), tone = false (a monitor's long
 * tone from half way) }.
 */
def('pa_open', { wet: 0.8, make(p, o) {
  const D = o.duration || 4, t0 = o.chime === false ? 0 : 1.9;
  if (t0) paChime(p, 0);
  const spk = paSpeaker(p), g = p.gain(0);
  thump(p, t0, 180, 90, 0.5, 0.06, spk); nburst(p, t0, 'white', 'bandpass', 1500, 2, 2.5, 0.001, 0.03, spk);
  p.env(g.gain, t0, [[0, 0], [0.03, 1], [D, 1], [D + 0.012, 0]]);
  chain(p.noise('pink', t0, D + 0.1), p.bq('bandpass', 1100, 0.5), p.gain(0.14), g);       // room tone
  chain(p.osc('sawtooth', 100, t0, D + 0.1), p.bq('lowpass', 900, 0), p.gain(0.03), g);     // mains in the amplifier
  g.connect(spk);
  if (o.waltz) {
    const beat = 0.56, room = p.gain(0.7);
    chain(room, p.bq('lowpass', 1800, 0), g);
    for (let k = 0; t0 + 0.3 + k * beat < t0 + D - 0.2; k++) {
      const i = k % 9;
      if (i < 6) radioNote(p, t0 + 0.3 + k * beat, WALTZ[i] * 2, beat * (i === 5 ? 2.6 : 0.95), 0.12, room);
    }
  } else if (o.squeak !== false) {
    wheelChirp(p, t0 + D * rnd(0.45, 0.7), 2200 * rnd(0.99, 1.01), 0.3, { d: 0.1, bend: 0.1, dest: g });
  }
  if (o.tone) {
    const a = t0 + D * 0.5, tg = p.gain(0);
    p.env(tg.gain, a, [[0, 0], [0.01, 0.16], [D * 0.5, 0.16]]);
    chain(p.osc('sine', 880, a, D * 0.5 + 0.05), tg, g);
  }
  tik(p, t0 + D, 1700, 0.3, 0.02, spk); thump(p, t0 + D, 160, 90, 0.4, 0.05, spk);          // key up
  return t0 + D + 0.9;
} });
def('lock_click', { wet: 0.3, make(p) {
  tik(p, 0, 1500, 0.3); thump(p, 0, 170, 110, 0.3, 0.06); metal(p, 0.002, 880, R_PIPE, 0.05, 0.12);
  return 0.35;
} });
def('click', { wet: 0.1, make(p) { tik(p, 0, 2900, 0.25, 0.01); thump(p, 0, 300, 200, 0.06, 0.02); return 0.1; } });
def('wrapper', { wet: 0.08, make(p) {
  // a mint coming out of its cellophane: bright grains in two or three twists
  const d = rnd(0.55, 0.8), g = p.gain(0), c = new Float32Array(64), tw = rnd(2, 3);
  for (let i = 1; i < 63; i++) c[i] = (chance(0.4) ? rnd(0.5, 1.3) : rnd(0, 0.12)) * Math.pow(Math.abs(Math.sin((i / 63) * Math.PI * tw)), 0.6);
  p.curve(g.gain, 0, d, c);
  chain(p.noise('white', 0, d + 0.05), p.bq('highpass', 5200, 0), p.bq('peaking', 7500, 1.5, 8), g, p.out);
  return d + 0.08;
} });
def('push_bar', { wet: 0.5, make(p) {
  // a fire door's crash bar: the bar goes in, the rods drop
  thump(p, 0, 150, 80, 0.6, 0.09); nburst(p, 0, 'white', 'bandpass', 900, 1.5, 3, 0.001, 0.04);
  metal(p, 0.004, 310, R_PIPE, 0.14, 0.35);
  tik(p, 0.07, 1700, 0.2); tik(p, 0.1, 2300, 0.12);
  return 0.6;
} });
def('drawer', { wet: 0.15, make(p) {
  const d = rnd(0.3, 0.4), g = p.gain(0), b = p.bq('bandpass', 420, 1.2);
  p.fenv(b.frequency, 0, [[0, 330], [d, 620]]);
  p.env(g.gain, 0, [[0, 0], [0.04, 1.6], [d * 0.9, 1.2], [d, 0]]);
  chain(p.noise('pink', 0, d + 0.05), b, g, p.out);
  chain(p.osc('sawtooth', rnd(30, 38), 0, d), p.gain(0.6), g.gain);                        // runners
  thump(p, d, 130, 80, 0.35, 0.06); nburst(p, d, 'white', 'bandpass', 800, 2, 1.6, 0.001, 0.03);
  for (let i = 0; i < 4; i++) tik(p, d + rnd(0.01, 0.12), rnd(1800, 3600), 0.05, 0.01);   // what is in it
  return d + 0.3;
} });
def('locker_open', { wet: 0.4, make(p) {
  tik(p, 0, 1900, 0.25); thump(p, 0.01, 190, 120, 0.25, 0.05);
  metal(p, 0.012, rnd(300, 360), R_PLATE, 0.12, 0.5);                                      // sheet steel
  creak(p, 0.06, rnd(0.3, 0.42), { lo: 30, hi: 120, peak: 0.16, res: [1300, 2500, 3900], q: 14 });
  return 0.8;
} });
def('curtain', { wet: 0.2, make(p) {
  // a bed curtain pulled along its rail
  const d = rnd(0.6, 0.8), n = 9 + ((Math.random() * 5) | 0), g = p.gain(0);
  p.env(g.gain, 0, [[0, 0], [d * 0.3, 1.0], [d * 0.8, 0.6], [d, 0]]);
  chain(p.noise('pink', 0, d + 0.05), p.bq('bandpass', 2600, 0.7), g, p.out);
  for (let i = 0; i < n; i++) {
    const t = (i / n) * d * rnd(0.85, 1);
    tik(p, t, rnd(3600, 5200), 0.06, 0.008); ping(p, t, rnd(2400, 3100), 0.02, 0.05);
  }
  return d + 0.15;
} });
def('grab', { wet: 0.15, make(p) {
  thump(p, 0, 120, 60, 0.6, 0.1); nburst(p, 0, 'pink', 'bandpass', 900, 0.8, 2.2, 0.004, 0.09);
  nburst(p, 0.03, 'pink', 'bandpass', 3000, 0.7, 1.0, 0.02, 0.2);                          // a fistful of sleeve
  return 0.4;
} });
def('cup_down', { wet: 0.15, make(p) {
  const f = rnd(1700, 2100);
  ping(p, 0, f, 0.12, 0.09); ping(p, 0, f * 2.32, 0.05, 0.05); ping(p, 0, f * 3.9, 0.02, 0.03);
  thump(p, 0, 210, 140, 0.18, 0.04); nburst(p, 0, 'white', 'bandpass', 1200, 2, 1.0, 0.001, 0.015);
  return 0.25;
} });
def('bath_run', { loop: true, wet: 0.3, maxDist: 20, once: 3, make(p) {
  // both taps into a bath that is already full, and the water finding the floor
  const g = p.gain(0);
  p.env(g.gain, 0, [[0, 0], [0.2, 1]]);
  const body = p.gain(1.2);
  p.lfo(0.27, 0.2, body.gain);
  chain(p.noise('pink'), p.bq('bandpass', 420, 0.9), body, g);
  chain(p.noise('white'), p.bq('highpass', 1800, 0), p.bq('lowpass', 7000, 0), p.gain(0.5), g);
  const gl = p.gain(0.5);
  chain(p.osc('sine', 9), p.gain(0.3), gl.gain); chain(p.osc('sine', 14.3), p.gain(0.2), gl.gain);
  chain(p.noise('pink'), p.bq('bandpass', 210, 3), gl, g);                                  // air dragged under
  g.connect(p.out);
  let next = p.t0 + 0.2;
  return { tick(to, now) {
    if (next < now - 0.1) next = now;
    while (next < to) {                                                                     // over the rim, onto the tiles
      const c = p.at(next);
      nburst(c, 0, 'white', 'bandpass', rnd(1500, 3200), 2, rnd(0.8, 2), 0.003, rnd(0.03, 0.08));
      if (chance(0.4)) ping(c, 0.01, rnd(700, 1300), 0.04, 0.03);
      c.finish(0.15);
      next += rnd(0.05, 0.3);
    }
  } };
} });
// Your own breathing as the dread climbs (setDread drives it): rate 1 = uneasy, audible; rate 2 = fast,
// shaking on the way in, out through the teeth.
def('breath_dread', { loop: true, tempo: true, wet: 0.05, once: 5, make(p) {
  let next = p.t0 + 0.1;
  return { tick(to, now) {
    if (next < now - 0.1) next = now;
    while (next < to) {
      const k = clamp01(p.tempo - 1);
      const per = (2.9 - 1.75 * k) * rnd(0.93, 1.07), c = p.at(next);
      const gi = breathIn(c, 0, per * 0.4, 0.55 + 0.45 * k, 1900 + 400 * k);
      if (k > 0.15) chain(c.osc('sine', rnd(8.5, 12), 0, per * 0.42), c.gain(0.5 * k), gi.gain);
      breathOut(c, per * 0.46, per * 0.46, 1.0 + 0.6 * k, 1000 + 400 * k);
      c.finish(per + 0.1);
      next += per;
    }
  } };
} });

/* ================================================================ ambience */

// A mood is a continuous bed (make) plus a table of far-off events that happen somewhere else in
// the building: [weight, sound, volume lo, volume hi, low-pass Hz, extra].
// The final design shapes these tables: the killer is a man, so nothing here whispers, moans or screams;
// the wheel and the keys belong to Gideon alone, so no mood ever plays one; the PA and the lift are scripted.
// What is left is a big tired building: doors on other floors, pipes, a tube trying to strike, someone's feet.

function airBed(p, f, q, level, hiss = 0) {
  const g = p.gain(level);
  p.lfo(rnd(0.05, 0.09), level * 0.22, g.gain);
  chain(p.noise('pink'), p.bq('bandpass', f, q), p.bq('lowpass', f * 3, 0), g, p.out);
  if (hiss) chain(p.noise('pink'), p.bq('highpass', 2600, 0), p.gain(hiss), p.out);
}
/** Pipes and ducts singing somewhere: narrow resonances breathing in and out of a noise floor. */
function resonances(p, freqs, level, q = 45) {
  const n = p.noise('pink');
  for (const f of freqs) {
    const g = p.gain(level * 0.5);
    p.lfo(rnd(0.022, 0.085), level * 0.5, g.gain);
    const pn = p.pan(rnd(-0.85, 0.85));
    chain(n, p.bq('bandpass', f * rnd(0.985, 1.015), q), g, pn, p.out);
    chain(g, p.wet);
  }
}
function subRumble(p, f, level, rate = 0.11) {
  const g = p.gain(level * 0.6);
  p.lfo(rate, level * 0.4, g.gain);
  chain(p.noise('brown'), p.bq('lowpass', f, 0), g, p.out);
}
function cluster(p, list, type, dest) {
  for (const [f, a, lr = 0.05] of list) {
    const g = p.gain(a * 0.55);
    p.lfo(rnd(lr * 0.4, lr), a * 0.45, g.gain);
    chain(p.osc(type, f), g, dest);
  }
}

const MOODS = {
  silence: { make: () => null },

  // Early in the shift. Air handling, mains, a building doing ordinary things far away.
  calm: {
    level: 0.9, gap: [9, 22],
    events: [
      [3, 'door_close', 0.5, 0.9, 900], [1.6, 'cough', 0.2, 0.36, 1100], [1.5, 'steps', 0.25, 0.42, 1000],
      [1, 'pipe_knock', 0.12, 0.25, 1000], [0.6, 'door_open', 0.2, 0.35, 1200], [0.8, 'light_tick', 0.4, 0.7, 5000],
    ],
    make(p) {
      airBed(p, 280, 0.7, 0.3, 0.01);
      for (const [f, a] of [[50, 0.018], [100, 0.014], [150, 0.005], [120, 0.004]]) chain(p.osc('sine', f), p.gain(a), p.pan(-0.3), p.out);
      const f = p.bq('lowpass', 500, 0);
      cluster(p, [[110, 0.022, 0.05], [164.8, 0.014, 0.04], [220.4, 0.006, 0.06]], 'sine', f);   // an open fifth, barely there
      f.connect(p.out);
      return null;
    },
  },

  // Something is off. A second pitch that should not be there; the pipes have started to sing.
  uneasy: {
    level: 0.5, gap: [7, 16],
    events: [
      [2, 'pipe_knock', 0.2, 0.4, 1200], [0.7, 'metal_clatter', 0.1, 0.2, 1300], [1.6, 'door_creak', 0.2, 0.4, 1600],
      [1.6, 'steps', 0.3, 0.46, 900], [0.6, 'cough', 0.16, 0.28, 900], [1.4, 'door_close', 0.5, 0.85, 800],
      [1.2, 'light_tick', 0.5, 0.8, 5000], [0.6, 'scrape', 0.15, 0.28, 1200], [0.4, 'knock', 0.15, 0.3, 800],
    ],
    make(p) {
      airBed(p, 230, 0.7, 0.24, 0.02);
      const f = p.bq('lowpass', 190, 2);
      p.lfo(0.05, 55, f.frequency);
      cluster(p, [[55, 0.1, 0.06], [55.55, 0.1, 0.05], [82.1, 0.045, 0.04]], 'sawtooth', f);
      chain(f, p.out);
      cluster(p, [[58.27, 0.07, 0.03], [27.5, 0.1, 0.04]], 'sine', p.out);
      subRumble(p, 75, 0.7);
      resonances(p, [233, 391, 587, 1046], 0.9);
      return null;
    },
  },

  // It knows you are here.
  dread: {
    level: 0.5, gap: [6, 13],
    events: [
      [1.5, 'door_creak', 0.25, 0.45, 1500], [1.4, 'pipe_knock', 0.2, 0.4, 1000], [1.2, 'steps', 0.36, 0.52, 800],
      [1.1, 'door_close', 0.5, 0.85, 700], [1, 'scrape', 0.2, 0.35, 1400], [1, 'light_tick', 0.5, 0.8, 5000],
      [0.7, 'metal_clatter', 0.12, 0.22, 1300], [0.6, 'knock', 0.2, 0.35, 800], [0.4, 'bang', 0.1, 0.22, 600],
    ],
    make(p) {
      const f = p.bq('lowpass', 150, 3);
      p.lfo(0.037, 50, f.frequency);
      cluster(p, [[41.2, 0.14, 0.05], [41.52, 0.14, 0.04], [43.65, 0.1, 0.035], [82.9, 0.04, 0.06]], 'sawtooth', f);
      chain(f, p.out);
      cluster(p, [[58.27, 0.09, 0.03], [32.7, 0.16, 0.05]], 'sine', p.out);
      subRumble(p, 62, 1.0, 0.24);
      // glass: three neighbours a semitone apart, very high, very far
      const hi = p.gain(1);
      cluster(p, [[1244.5, 0.006, 0.04], [1318.5, 0.006, 0.033], [1396.9, 0.005, 0.027], [2217.5, 0.002, 0.05]], 'sine', hi);
      chain(hi, p.out); chain(hi, p.wet);
      // the walls breathing
      const b = p.bq('bandpass', 500, 2.2), bg = p.gain(0.16);
      p.lfo(0.09, 170, b.frequency); p.lfo(0.13, 0.14, bg.gain);
      chain(p.noise('pink'), b, bg, p.out);
      resonances(p, [147, 208, 311, 466], 1.0, 50);
      return null;
    },
  },

  // Run. No beat of its own: the pulse in the chase is your heart (setDread) and the only tune is his.
  // It stays under 450 Hz and above 900, so the hum, which is the whole mechanic, has the middle to itself.
  chase: {
    level: 0.7,
    make(p) {
      const drive = p.shape(4), f = p.bq('lowpass', 420, 4), trem = p.gain(0.7);
      chain(p.osc('sine', 6.3), p.gain(0.3), trem.gain);
      p.lfo(0.19, 130, f.frequency);
      cluster(p, [[55, 0.3, 0.3], [55.9, 0.3, 0.2], [110.5, 0.16, 0.25], [164.2, 0.08, 0.2]], 'sawtooth', drive);
      chain(drive, f, trem, p.gain(0.2), p.out);
      // strings held at the top of the neck, a long way off
      const sb = p.bq('bandpass', 1500, 0.9), sg = p.gain(0.018);
      p.lfo(0.23, 0.011, sg.gain);
      for (const fr of [932.3, 987.8, 1046.5, 1480]) {
        const o = p.osc('sawtooth', fr);
        chain(p.osc('sine', rnd(5.8, 7.2)), p.gain(fr * 0.007), o.frequency);
        chain(o, p.gain(0.3), sb);
      }
      chain(sb, sg, p.out); chain(sg, p.wet);
      subRumble(p, 70, 0.9, 0.4);
      let next = p.t0 + rnd(3, 6);
      return { tick(to, now) {
        if (next < now - 0.1) next = now;
        while (next < to) {                                          // the corridor drawing breath
          const c = p.at(next), d = rnd(1.6, 2.6);
          const b = c.bq('bandpass', 300, 2), g = c.gain(0);
          c.fenv(b.frequency, 0, [[0, 240], [d, 2600, 'e']]);
          c.env(g.gain, 0, [[0, 0], [d * 0.92, 0.45], [d, 0]]);
          chain(c.noise('pink', 0, d + 0.05), b, g, c.out); g.connect(p.wet);
          c.finish(d + 0.1);
          next += d + rnd(6, 13);
        }
      } };
    },
  },

  // Side Room 9. The one pleasant room in the building, and that is what is wrong with it: a close,
  // carpeted quiet behind two shut doors, a lamp, a radiator, and under it a pressure you could not
  // point to. Nothing whispers. (The radio, the monitor and the man are the story's to place.)
  room: {
    level: 0.3, gap: [14, 30],
    events: [[1, 'pipe_knock', 0.06, 0.12, 900, { dry: true }]],
    make(p) {
      airBed(p, 190, 0.7, 0.5);                                      // a soft, dead room: no hiss, no corridor
      for (const [f, a] of [[100, 0.03], [200, 0.008], [50, 0.02]]) chain(p.osc('sine', f), p.gain(a), p.out);   // the lamp, the valves warming
      humRoom(p, 0.2);
      return null;
    },
  },

  // After. A chord that finally resolves, and is no comfort.
  ending: {
    level: 1.6,
    make(p) {
      airBed(p, 600, 0.5, 0.1, 0.02);
      cluster(p, [[55, 0.035, 0.04], [110, 0.03, 0.05], [164.8, 0.016, 0.03]], 'sine', p.out);
      const notes = [110, 130.8, 164.8, 196, 220, 246.9, 261.6, 329.6, 392, 493.9];
      let next = p.t0 + 0.3;
      return { tick(to, now) {
        if (next < now - 0.1) next = now;
        while (next < to) {
          const f = pick(notes) * (chance(0.15) ? 2 : 1), pn = p.pan(rnd(-0.7, 0.7)), c = p.at(next, pn);
          const a = rnd(2, 3.5), r = rnd(4, 6.5), lv = rnd(0.02, 0.04) * Math.min(1, 300 / f);
          pn.connect(p.out);
          for (const [m, k, type] of [[1, 1, 'sine'], [1.003, 0.5, 'triangle'], [2.001, 0.15, 'sine']]) {
            const o = c.osc(type, f * m, 0, a + r + 0.1), g = c.gain(0);
            c.env(g.gain, 0, [[0, 0], [a, lv * k], [a + r, 0.00002, 'e']]);
            chain(o, g, c.out); g.connect(p.wet);
          }
          c.finish(a + r + 0.2, [pn]);
          next += rnd(1.6, 3.6);
        }
      } };
    },
  },
};

// extra one-shots only the ambience uses
def('scrape', { wet: 0.8, make(p) {
  const d = rnd(1.2, 2.2);
  creak(p, 0, d, { lo: 9, hi: 38, peak: 0.3, res: [330, 710, 1450], q: 9, arc: 0.8 });
  const g = p.gain(0);
  p.env(g.gain, 0, [[0, 0], [d * 0.3, 1.3], [d, 0]]);
  chain(p.noise('pink', 0, d + 0.05), p.bq('bandpass', 520, 1), g, p.out);
  return d + 0.2;
} });
def('drip1', { wet: 0.7, make(p) {
  const f = rnd(620, 900), o = p.osc('sine', f, 0, 0.14), g = p.gain(0);
  p.fenv(o.frequency, 0, [[0, f], [0.035, f * 2.1, 'e'], [0.1, f * 2.3]]);
  p.perc(g.gain, 0, 0.3, 0.003, 0.085);
  chain(o, g, p.out);
  return 0.3;
} });

// The mix: one trim per sound so the library sits at consistent levels (measured offline, see the test harness).
const TRIM = {
  step_tile: 0.41, step_run: 0.32, step_npc: 0.38, step_wet: 0.46, door_open: 0.83, door_close: 0.28,
  door_locked: 1.02, door_unlock: 0.78, door_creak: 3.86, door_slam: 0.6, door_heavy: 0.51, knock: 1.01, bang: 0.58,
  switch: 0.71, light_tick: 0.57, light_pop: 0.36, static_burst: 0.7, beep: 0.66, pa_chime: 0.4, pa_voice: 0.46,
  pa_announce: 0.42, phone_pickup: 1.18, elevator_ding: 0.36, elevator_door: 0.67, clock_in: 0.49,
  stinger_soft: 0.74, stinger_hard: 0.78, stinger_reveal: 0.71, riser: 0.93, tinnitus: 1.17, heart_stop: 0.6,
  heartbeat: 0.42, stab: 0.55, thud: 0.48, scream_far: 0.78, gasp: 0.96, cough: 0.48, moan: 0.6, whisper_one: 0.45,
  metal_clatter: 1.01, pipe_knock: 0.63, wheel_squeak: 1.3, cloth: 0.33, paper: 0.23, pickup: 0.67, chime: 1.5,
  ui_click: 1.87, ui_hover: 2.2, keys: 1.7, mop: 0.59, pills: 1.51, thunder: 0.18, light_buzz: 0.22,
  monitor_beep: 0.67, flatline: 0.33, phone_ring: 1.1, elevator_hum: 0.21, drone_low: 0.18, whisper: 0.45,
  breath: 0.45, breath_scared: 0.48, tv_static: 0.65, rain: 0.2, gurney_roll: 0.12, drip: 0.85, drag: 0.55,
  vent: 0.28, fridge_hum: 0.28, saw: 1.0, hum_room: 0.2, scrape: 0.86, drip1: 0.67,
  wheel_loaded: 0.55, wheel_empty: 1.4, hum_waltz: 0.32, hum_dani: 0.5, radio_waltz: 0.24, keys_gideon: 1.5,
  keys_dani: 1.3, reader_ok: 0.9, reader_deny: 0.9, printer: 0.55, kettle: 0.28, pour_tea: 0.45, clock_tick: 1.7,
  clock_tick_loud: 0.9, tap_run: 0.35, water_wash: 0.55, oxygen_hiss: 0.5, ventilator: 0.58, ringback: 0.45,
  dial_tone: 0.5, call_buzz: 0.3, rain_drizzle: 0.3, rain_storm: 0.14, wind_gap: 0.45, lift_motor: 0.21,
  lift_jolt: 0.8, hiss_inject: 0.45, chain_rattle: 1.5, page_turn: 0.55, slat_breath: 0.45,
  step_limp: 0.38, step_drag: 0.3, step_shuffle: 0.5, monitor_alarm: 0.6, pa_open: 0.42, lock_click: 0.8, click: 0.8,
  wrapper: 0.25, push_bar: 0.7, drawer: 0.6, locker_open: 0.85, curtain: 0.8, grab: 0.65, cup_down: 0.7,
  bath_run: 0.4, breath_dread: 0.5,
};
for (const k in TRIM) if (S[k]) S[k].gain = TRIM[k];

// Reach: [audible radius in metres, carry 0..1]. The hall is 46 m long and the design wants Gideon heard
// before he is seen, a far door heard from the staff room and a phone heard through a wall 38 m away.
const REACH = {
  wheel_squeak: [60, 0.8], keys_gideon: [50, 0.7], keys_dani: [45, 0.6], keys: [45, 0.6], hum_dani: [40, 0.5],
  step_npc: [45, 0.5], step_limp: [45, 0.5], step_drag: [45, 0.5], step_shuffle: [30, 0.3],
  door_open: [50, 0.5], door_close: [60, 0.7], door_slam: [70, 0.8], door_heavy: [70, 0.8], door_creak: [45, 0.5],
  door_locked: [40, 0.4], door_unlock: [40, 0.4], lock_click: [40, 0.4], push_bar: [50, 0.6], bang: [60, 0.7],
  knock: [45, 0.5], metal_clatter: [50, 0.6], chain_rattle: [40, 0.4], reader_ok: [60, 0.7], reader_deny: [60, 0.7],
  kiosk_beep: [70, 0.8], phone_ring: [60, 0.8], ringtone_mobile: [70, 1], call_buzz: [70, 0.9], monitor_alarm: [50, 0.7],
  elevator_ding: [60, 0.7], elevator_door: [45, 0.5], lift_jolt: [45, 0.5], scream_far: [70, 0.8],
};
for (const k in REACH) if (S[k]) { S[k].maxDist = REACH[k][0]; S[k].carry = REACH[k][1]; }
S.door_slam.flat = 0.4;                                           // a slam is meant for you: it loses less than half of what distance takes from other sounds
// Gideon's wheel, keys and shoes (and his hum, actors.js) add up when he passes at arm's length. Outside a chase none of them
// grows past its level at about four metres, so that walking by you is not as loud as a scare. In a chase they do.
const HIS_CEILING = 0.58;
for (const k of ['wheel_loaded', 'keys_gideon']) S[k].ceil = HIS_CEILING;
// Loops that are an event or a person, not part of the ward's background: duck() leaves these audible
// unless the caller says { bubble: false }. (Everything else that loops closes with the silence bubble.)
for (const k of ['wheel_loaded', 'wheel_empty', 'hum_waltz', 'radio_waltz', 'ringtone_mobile', 'call_buzz', 'ringback', 'dial_tone',
  'phone_ring', 'tap_run', 'water_wash', 'breath', 'breath_scared', 'breath_dread', 'flatline', 'monitor_alarm', 'saw', 'drag', 'whisper']) {
  if (S[k]) S[k].bubble = true;
}
// Other names people reach for.
const ALIAS = {
  step: 'step_tile', footstep: 'step_tile', step_player: 'step_tile', step_walk: 'step_tile', step_gideon: 'step_limp',
  step_dani: 'step_npc', step_edie: 'step_shuffle', step_slipper: 'step_shuffle', limp: 'step_limp',
  wheel: 'wheel_empty', squeak: 'wheel_squeak', hum: 'hum_waltz', waltz: 'radio_waltz', radio: 'radio_waltz',
  hum_gideon: 'hum_waltz', waltz_radio: 'radio_waltz', waltz_hum: 'hum_waltz', keys_jingle: 'keys',
  reader_beep: 'reader_ok', reader_accept: 'reader_ok', reader_denied: 'reader_deny', badge_ok: 'reader_ok', badge_deny: 'reader_deny',
  kiosk: 'kiosk_beep', terminal_beep: 'kiosk_beep', beep_kiosk: 'kiosk_beep', printer_band: 'printer', wristband_printer: 'printer',
  kettle_boil: 'kettle', pour: 'pour_tea', tea: 'pour_tea', tick: 'clock_tick', tick_loud: 'clock_tick_loud', clock_loud: 'clock_tick_loud',
  tap: 'tap_run', water: 'tap_run', wash: 'water_wash', hand_wash: 'water_wash', bath: 'bath_run', oxygen: 'oxygen_hiss',
  vent_machine: 'ventilator', ringtone: 'ringtone_mobile', mobile: 'ringtone_mobile', phone_mobile: 'ringtone_mobile',
  dialtone: 'dial_tone', ring_back: 'ringback', buzz: 'call_buzz', call_bell: 'call_buzz', nurse_call: 'call_buzz', buzzer: 'call_buzz',
  drizzle: 'rain_drizzle', storm: 'rain_storm', rain_heavy: 'rain_storm', rain_light: 'rain_drizzle',
  lift: 'lift_motor', lift_hum: 'lift_motor', lift_ding: 'elevator_ding', lift_door: 'elevator_door', lift_doors: 'elevator_door',
  ding: 'elevator_ding', jolt: 'lift_jolt', inject: 'hiss_inject', hiss: 'hiss_inject', syringe: 'hiss_inject',
  chain: 'chain_rattle', wind: 'wind_gap', page: 'page_turn', static: 'tv_static', tv: 'tv_static',
  monitor: 'monitor_beep', ecg: 'monitor_beep', flat: 'flatline', alarm: 'monitor_alarm', monitor_off: 'click',
  lock: 'lock_click', latch: 'lock_click', bolt: 'lock_click', mint: 'wrapper', mint_wrapper: 'wrapper', unwrap: 'wrapper',
  fire_door: 'push_bar', crash_bar: 'push_bar', drawer_open: 'drawer', drawer_close: 'drawer', locker: 'locker_open',
  locker_close: 'locker_open', cupboard: 'locker_open', curtain_open: 'curtain', curtain_close: 'curtain', curtain_pull: 'curtain',
  cup: 'cup_down', mug: 'cup_down', tray: 'pickup', sign: 'paper', sign_chart: 'paper', pen: 'paper', clipboard: 'paper',
  heart: 'heartbeat', drone: 'drone_low', dread_drone: 'drone_low', stinger: 'stinger_soft', objective: 'chime',
  torch: 'switch', torch_on: 'switch', torch_off: 'switch', flashlight: 'switch', light_switch: 'switch', lights: 'switch',
  body_fall: 'thud', fridge: 'fridge_hum', fridge_open: 'door_unlock', phone_hangup: 'phone_pickup', phone_down: 'phone_pickup', hangup: 'phone_pickup',
  pa: 'pa_announce', pa_mic: 'pa_open', open_mic: 'pa_open', fall: 'thud', sheet: 'cloth', blanket: 'cloth',
  strip_bed: 'cloth', coat: 'cloth', slam: 'door_slam', door_far: 'door_close', door_shut: 'door_close', wristband: 'click',
};
/** Audible radius: the caller's maxDist, except that a sound the design needs heard down the hall never gets less than its own. */
function reachOf(d, o) {
  const m = +(o.maxDist ?? d.maxDist ?? 30) || 30;
  return d.carry ? Math.max(m, d.maxDist || 0) : m;
}
/** Look a sound up by name (or by one of its other names). */
function soundDef(name) {
  return S[name] || (ALIAS[name] && S[ALIAS[name]]) || null;
}
const HEART_TRIM = 0.55;         // (the synthesised heart)
const FAR_GAIN = 1.2;        // far-off events are low-passed almost to nothing: bring them back up

/* =========================================================== the recordings */

// samples.js lists every file: its takes, its group, its level. A name that has no file yet plays another file of its
// family; failing that the old synthesiser (which is all it is for now: audioDebug().synthPlays counts it).
const bank = new Map();
const FAM = new Map();
const held = new Set();                         // groups this machine keeps in memory now
const count = { synth: 0, synthNames: {}, missing: {} };
for (const name of Object.keys(SAMPLES)) {
  const s = SAMPLES[name];
  const it = { name, ...s, groups: s.group.split(' '), family: s.family || null, buf: null, raw: null, waking: null, used: 0, woke: 0, on: 0, need: 0, shift: 0, state: 'idle', p: null, asked: 0, bag: [], last: -1, solo: [[name]] };
  bank.set(name, it);
  if (it.family && !it.loop) { if (!FAM.has(it.family)) FAM.set(it.family, []); FAM.get(it.family).push(it); }
  if (it.family && it.loop) { const f = 'loop:' + it.family; if (!FAM.has(f)) FAM.set(f, []); FAM.get(f).push(it); }
}
const isLow = () => !!(G.assets ? G.assets.tier === 'low' : G.isTouch);
const isHeld = (it) => it.groups.some((g) => held.has(g));

/** Every file starts with one click 30 ms in: where it lands tells how much silence this browser's decoder put in front. */
function clickShift(buf) {
  const d = buf.getChannelData(0), n = Math.min(d.length, Math.floor(buf.sampleRate * 0.125));
  let best = 0, at = 0;
  for (let i = 0; i < n; i++) { const a = Math.abs(d[i]); if (a > best) { best = a; at = i; } }
  return best > 0.1 ? clamp(at / buf.sampleRate - 0.0301, -0.03, 0.09) : 0;
}

// Beds and long pieces are kept as they came (small) and decoded when they are about to be heard; everything short,
// and everything that must answer at once, is decoded as soon as it arrives.
const AT_ONCE = new Set(['wheel_loaded', 'wheel_empty', 'rt_corridor', 'reveal', 'catch', 'stinger_hard', 'stinger_soft', 'line', 'heart_stop', 'riser', 'chime', 'hum_waltz', 'chase_a', 'chase_b']);
// On a small device that goes for everything that is not critical or sudden.
const BIG = new Set(['chase_a', 'chase_b', 'thunder_near']);         // sudden, but every caller can wait the moment they take
const isCold = (it) => (isLow() && BIG.has(it.name)) || !AT_ONCE.has(it.name) && (!!it.loop || it.family === 'music' || it.name.startsWith('hum_') || (isLow() && !it.crit && !HARD.has(it.name) && !/^(breath|st)_/.test(it.name)));
const LOW_STEM = /^n\d_low$/;                                       // (bowed low strings: nothing up there to keep)
const rateFor = (it) => (LOW_STEM.test(it.name) ? (isLow() ? 12000 : 16000) : isLow() ? 22050 : 32000);        // (no file holds more than 32 kHz)

/** Decode what has arrived. Resolves true / false. */
function wake(it) {
  if (it.buf) return Promise.resolve(true);
  if (it.waking) return it.waking;
  if (!it.raw) return Promise.resolve(false);
  it.used = realNow();
  it.waking = decode(it.raw.slice(0), { rate: rateFor(it) }).then((buf) => {
    it.waking = null;
    if (!buf || !it.raw) { if (it.raw) { it.state = 'failed'; it.raw = null; } return false; }
    it.shift = clickShift(buf); it.buf = buf; it.state = 'ready'; it.used = it.woke = realNow();
    trimBank();
    return true;
  });
  return it.waking;
}
/** Fetch one sound (and decode it, if it is one of the quick ones). Resolves true / false, never rejects. */
function loadSample(it, load, priority = 1) {
  if (it.raw) return isCold(it) ? Promise.resolve(true) : wake(it);
  if (it.p) { if (priority > 2 && G.assets) G.assets.load(it.files[0], { as: 'buffer', priority }); return it.p; }
  it.state = 'wait'; it.asked = realNow();
  const get = load || (G.assets ? G.assets.load : plainLoad);
  it.p = Promise.resolve(get(it.files[0], { as: 'buffer', priority })).catch(() => null).then((bytes) => {
    it.p = null;
    if (!bytes || bytes.byteLength < 200) { it.state = 'failed'; return false; }
    it.raw = bytes; it.state = 'here';
    return isCold(it) ? true : wake(it);
  });
  return it.p;
}
/** Put down what has not been played for a while. What is playing stays (`on`, and `used` lies ahead of now until a take is over). */
function sweepBank() {
  const now = realNow();
  for (const it of bank.values()) if (it.buf && it.raw && isCold(it) && !it.on && now - it.used > (isLow() ? 15 : 30)) putDown(it);
  trimBank();
}
const putDown = (it) => { it.buf = null; it.state = 'here'; };
const sizeOf = (it) => (it.buf ? it.buf.length * it.buf.numberOfChannels * 4 : 0);
let guestBytes = () => 0, dropGuests = () => {};
/** tunes.js: what it holds decoded (bytes), and how to make it put down what nobody dances to. It counts like the bank's own. */
export function countGuests(bytes, drop) { guestBytes = bytes; dropGuests = drop; }
const bankBytes = () => { let n = guestBytes(); for (const it of bank.values()) n += sizeOf(it); return n; };
/** Never more than the machine can spare (the spoken lines come on top: 5 MB on a phone, 10 elsewhere): what was heard longest ago goes first. */
function trimBank(coming = 0) {
  const max = (isLow() ? 31 : 85) * 1048576 - coming, now = realNow();
  let n = bankBytes();
  if (n > max && guestBytes()) { dropGuests(); n = bankBytes(); }
  if (n <= max) return;
  // (what was unpacked a moment ago is about to be played)
  const idle = [...bank.values()].filter((it) => it.buf && it.raw && !it.on && (isCold(it) || BIG.has(it.name)) && now - it.used > 0.3 && now - it.woke > 3);
  for (const it of idle.sort((a, b) => a.used - b.used)) {
    n -= sizeOf(it); putDown(it);
    if (n <= max) return;
  }
}
/** tunes.js: so many bytes are about to be unpacked, or have been. */
export const makeRoom = trimBank;
async function plainLoad(path) {
  try { const r = await fetch(new URL('../assets/' + path, import.meta.url)); return r.ok ? await r.arrayBuffer() : null; } catch (err) { return null; }
}
/** Something wants a sound whose night has not been fetched: get it now. */
function fetchNow(it) {
  if (it.raw) { if (!it.buf) wake(it); return; }
  if (it.state === 'idle' || (it.state === 'failed' && realNow() - it.asked > 20)) loadSample(it, null, 4).then((ok) => { if (ok) wake(it); });
}

/**
 * The line belongs to what a night cannot start without: other files are asked for when its picture is up (or after 45 s). Whatever is wanted
 * earlier comes at once (fetchNow). Phones only: on a big screen the surfaces would take the free line, and they are heavier than all sounds.
 * afterCurtain('n1'): waits while Night 1 is dark, and for nothing if that is not the night on.
 * 'core': while any night is dark. 'any': on the title as well, till there is a night to be seen.
 */
export function afterCurtain(group) {
  const all = group === 'any' || group === 'core', night = +String(group).slice(1);
  const wait = () => (G.state === 'playing' ? (all || G.night === night) && !!G.render && G.render.fx.fade > 0.3 : group === 'any' && (G.state === 'menu' || G.state === 'boot'));
  if (!isLow() || !wait()) return Promise.resolve();
  let n = 0;
  return new Promise((res) => { const id = setInterval(() => { if (!wait() || (G.state === 'playing' && ++n > 225)) { clearInterval(id); res(); } }, 200); });
}
/** get(item) for a whole list; on phones four at a time, each behind the curtain: what was begun on the title stops when a night is chosen. */
export function behindCurtain(group, list, get) {
  if (!isLow()) return Promise.all(list.map(get));
  let i = 0;
  const lane = async () => { for (;;) { if (i >= list.length) return; await afterCurtain(group); if (i < list.length) await get(list[i++]); } };
  return Promise.all([lane(), lane(), lane(), lane()]);
}
// Of the sounds any night can use, a phone fetches these ahead of the first picture, and what the night waits for; the rest when it can be
// seen, his own before all others. (Nobody hears him in the first seconds, and whatever is played before it is here comes at once.)
const EARLY = new Set(['ui_click', 'ui_hover', 'click', 'light_tick', 'elevator_ding', 'elevator_door']);
const HIS = new Set(['hum_waltz', 'wheel_loaded', 'wheel_empty', 'wheel_squeak', 'keys_gideon']);

function registerSounds() {
  const A_ = G.assets;
  if (!A_ || !A_.provide) return false;
  const groups = new Set();
  for (const it of bank.values()) for (const g of it.groups) if (g !== 'title') groups.add(g);
  for (const g of groups) {
    const mine = [...bank.values()].filter((it) => it.groups.includes(g));
    const all = (crit) => async (load) => {
      held.add(g);
      const get = (it) => (held.has(g) ? loadSample(it, load, it.crit ? 3 : it.family === 'music' ? 1.2 : 1.8) : null);
      const lean = isLow() && g === 'core', first = (it) => !!it.crit && !(lean && HIS.has(it.name));
      if (crit) return Promise.all(mine.filter(first).map(get));
      const rest = mine.filter((it) => !first(it)), early = lean ? rest.filter((it) => EARLY.has(it.name)) : [];
      await Promise.all(early.map(get));
      return behindCurtain(lean ? 'any' : g, rest.filter((it) => !early.includes(it)).sort((a, b) => (b.crit || 0) - (a.crit || 0)), get);
    };
    if (mine.some((it) => it.crit)) A_.provide(g, 'sounds first', all(true), { critical: true });
    A_.provide(g, 'sounds', all(false));
  }
  events.on('assets:release', (e) => {
    held.delete(e && e.group);
    for (const it of bank.values()) if (it.raw && !isHeld(it) && !it.groups.includes('title')) { it.buf = null; it.raw = null; it.state = 'idle'; it.bag.length = 0; }
  });
  return true;
}

/** Load whole groups without G.assets (test pages). */
export function loadSounds(groups = null) {
  return Promise.all([...bank.values()].filter((it) => !groups || it.groups.some((g) => groups.includes(g))).map((it) => loadSample(it, plainLoad).then(() => wake(it))));
}

/** The files cannot be had at all (offline, ?noassets): the synthesiser keeps the game readable. */
const filesDead = () => { const it = bank.get('st_soft'); return !it || it.state === 'failed'; };

/** A take that is not the one before it: a shuffled bag, refilled. */
function nextTake(it) {
  const n = it.takes.length;
  if (n < 2) return 0;
  if (!it.bag.length) {
    for (let i = 0; i < n; i++) it.bag.push(i);
    for (let i = n - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [it.bag[i], it.bag[j]] = [it.bag[j], it.bag[i]]; }
    if (it.bag[n - 1] === it.last) { it.bag[n - 1] = it.bag[0]; it.bag[0] = it.last; }
  }
  return (it.last = it.bag.pop());
}

const dbGain = (d) => Math.pow(10, d / 20);

/** One take of a recording inside a patch. Returns its length in seconds. */
function take(p, it, { at = 0, v = 1, rate = 1, dest = null, i = -1, plain = false, from = 0 } = {}) {
  it.used = realNow();
  if (!it.buf) { fetchNow(it); return it.takes[0][1]; }
  const k = i >= 0 ? i : nextTake(it), [off, len] = it.takes[k];
  const loose = !plain && it.family !== 'music' && len < 6;
  const r = rate * p.rate * (loose ? rnd(0.965, 1.035) : 1);
  const s = p.ctx.createBufferSource(), g = p.gain(it.gain * v * (loose ? dbGain(rnd(-1.5, 1.5)) : 1));
  s.buffer = it.buf; s.playbackRate.value = r;
  s.start(p.t0 + at, Math.max(0, off + it.shift + from), Math.max(0.01, len - from));
  s.connect(g); g.connect(dest || p.out);
  p.srcs.push(s); p.rated.push(s.playbackRate, r / (p.rate || 1));
  it.used = Math.max(it.used, realNow() + at + (len - from) / r);      // in use until it is over
  return at + (len - from) / r;
}

/** A recorded bed going round: the file carries 100 ms of itself on both sides of the seam. */
function bed(p, it, { v = 1, rate = 1, dest = null, phase = -1, at = 0 } = {}) {
  it.used = realNow();
  const [off, len] = it.takes[0], s = p.ctx.createBufferSource(), g = p.gain(it.gain * v), a = off + it.shift;
  s.buffer = it.buf; s.loop = true; s.loopStart = a; s.loopEnd = a + len; s.playbackRate.value = rate * p.rate;
  it.on++; s.addEventListener('ended', () => { it.on--; it.used = realNow(); });
  s.start(p.t0 + at, a + (phase >= 0 ? phase % len : Math.random() * len));
  s.connect(g); g.connect(dest || p.out);
  p.srcs.push(s); p.rated.push(s.playbackRate, rate);
  return { s, g };
}

// A name that is really several recordings: [file, volume, delay, rate].
const LAYERS = {
  step_tile: [['st_soft']], step_run: [['st_run']], step_npc: [['st_soft']], step_wet: [['st_soft', 0.7], ['st_wet', 0.8]],
  step_limp: [['st_leather'], ['st_drag', 0.6, 0.34]], step_drag: [['st_drag']], step_shuffle: [['st_slip']],
  heartbeat: [['hb_lub'], ['hb_dub', 0.8, 0.27]], stinger_reveal: [['reveal']], slat_breath: [['breath_out', 0.8], ['breath_in', 0.7, 0.9]],
  pa_voice: [['pa_open']], pa_announce: [['pa_chime'], ['pa_open', 0.7, 3.4]],
  door_slam: [['door_slam', 1.4], ['bang', 0.75, 0.012, 0.86], ['metal_clatter', 0.18, 0.05]], bang: [['bang'], ['door_locked', 0.3, 0.03]],
  light_pop: [['light_pop'], ['light_tick', 0.7, 0.02]], scare_scream: [['scare_scream'], ['gasp', 0.3]],
  lift_jolt: [['lift_jolt'], ['metal_clatter', 0.25, 0.08]], tile_smash: [['tile_smash'], ['thud', 0.5]],
  body_fall: [['thud'], ['cloth', 0.8]], grab: [['grab'], ['cloth', 0.6, 0.02]],
};
/** What to play for a name right now, or null. */
function layersFor(name) {
  const own = LAYERS[name], it = bank.get(own ? own[0][0] : name);
  if (!it) return null;
  let asleep = false;
  if (own) for (const l of own) { const x = bank.get(l[0]); if (x && !x.buf) { fetchNow(x); if (x.raw) asleep = true; } }
  if (it.buf && !asleep) return own || it.solo;
  fetchNow(it);
  if (it.family && !it.loop && !it.raw) for (const o of FAM.get(it.family) || []) if (o.buf) return o.solo;
  return null;
}
/** Its recording is on the way (or only has to be unpacked): a promise. null = there is none to wait for. */
function onItsWay(name) {
  const own = LAYERS[name], it = bank.get(own ? own[0][0] : name);
  if (!it) return null;
  const packed = (own || [[name]]).map((l) => bank.get(l[0])).filter((x) => x && x.raw && !x.buf);
  if (packed.length) return Promise.all(packed.map(wake)).then(() => !!it.buf);
  if (it.buf) return null;
  if (!it.p) return null;
  if (!it.need) it.need = realNow();
  return realNow() - it.need < 90 ? it.p.then((ok) => ok && wake(it)) : null;
}
/** A sound a moment late is still that sound; a sound seconds late is a mistake, and is left out. */
function later(d, o, coming) {
  const t0 = realNow(), limit = d.name.startsWith('hum_') || d.filesOnly ? 3 : 0.6, pos = o.pos ? { x: o.pos.x, y: o.pos.y, z: o.pos.z } : o.pos;
  let h = null, off = false, vol = -1;
  coming.then((ok) => {
    const late = realNow() - t0;
    if (off || !ok || late > limit + (+o.delay || 0)) return;
    h = play(d.name, { ...o, pos, delay: Math.max(0, (+o.delay || 0) - late) });
    if (vol >= 0) h.setVolume(vol);
  });
  return {
    stop(fade) { off = true; if (h) h.stop(fade); }, setVolume(v, ramp) { vol = v; if (h) h.setVolume(v, ramp); },
    setPos(p) { if (h) h.setPos(p); }, setRate() { /* as one-shots do */ },
  };
}
function playLayers(p, layers, opts = NO_OPTS) {
  let end = 0;
  for (const [n, v = 1, at = 0, rate = 1] of layers) {
    const it = bank.get(n);
    if (it && it.buf && !it.loop) end = Math.max(end, take(p, it, { at, v, rate, i: opts.take ?? -1 }));
  }
  return end;
}
function countSynth(name) {
  count.synth++; count.synthNames[name] = (count.synthNames[name] || 0) + 1;
  if (!filesDead()) warnOnce(`"${name}": no recording yet, the old synthesiser plays`);
}

/* ---- recorded loops ---- */

const readyLoop = (name) => {
  const it = bank.get(name);
  if (!it) return null;
  if (it.buf) return it;
  fetchNow(it);
  for (const o of FAM.get('loop:' + it.family) || []) if (o.buf) return o;
  return null;
};
const ready = (name) => { const it = bank.get(name); if (!it) return null; if (it.buf) { it.used = Math.max(it.used, realNow()); return it; } fetchNow(it); return null; };

/** Repeats a single recording: beat(p) → seconds to the next one; go(c, n) plays it into the child patch, returns its length. */
function pattern(p, first, beat, go) {
  let next = p.t0 + first, n = 0;
  return { tick(to, now) {
    if (next < now - 0.1) next = now;
    while (next < to) {
      const c = p.at(next);
      const d = go(c, n++);
      c.finish(d + 0.05);
      next += beat(p);
    }
  } };
}
const REST = (a, b) => (p) => rnd(a, b) / p.tempo;

function wheelLoop(name, turn, squeak, pitch) {
  return (p) => {
    const it = readyLoop(name);
    if (!it) return null;
    const g = p.gain(0);
    p.env(g.gain, 0, [[0, 0], [0.25, 1]]);
    g.connect(p.out);
    const b = bed(p, it, { dest: g });
    let speed = 1, rolling = true, next = p.t0 + rnd(0.2, 0.5);
    return {
      setRate(r) {
        rolling = wheelRolling(p, g, r, rolling); speed = clamp(r, 0.2, 3);
        b.s.playbackRate.setTargetAtTime(clamp(Math.sqrt(speed), 0.62, 1.4), p.ctx.currentTime, 0.12);
      },
      tick(to, now) {
        if (!rolling) { next = to + 0.15; return; }
        if (next < now - 0.1) next = now;
        while (next < to) {                                        // the bad wheel cries once a turn, never quite the same way
          const sq = bank.get('wheel_squeak');
          if (sq && sq.buf && !chance(0.12)) { const c = p.at(next); c.finish(take(c, sq, { v: squeak * rnd(0.65, 1), rate: pitch * rnd(0.985, 1.015) }) + 0.03); }
          next += (turn / speed) * rnd(0.96, 1.05);
        }
      },
    };
  };
}

// The hum is a man, not a loop: he takes the two phrases again, a little differently, and breathes between them.
function humChain(p, o) {
  if (!ready('hum_waltz')) return null;
  let next = p.t0 + 0.03, last = null, seen = -1;
  const starts = [], lead = leadOf(o);
  return { starts, tick(to, now) {
    // ({ sync }: he comes in on the bar somebody else is already humming, and keeps to it)
    const st = lead && lead() && lead().starts;
    if (st && st.length) {
      for (const [t, d] of st) {
        if (t <= seen + 0.01 || t + d < now + 0.5) continue;
        seen = t;
        const from = Math.max(0, now + 0.02 - t), c = p.at(Math.max(t, now + 0.02));
        take(c, bank.get('hum_waltz'), { plain: true, from });
        c.finish(d - from + 0.03);
        next = t + d;
      }
      return;
    }
    if (next < now - 0.3) next = now;
    while (next < to) {
      const pool = [];
      const add = (it) => { if (it && !it.buf) fetchNow(it); if (it && it.buf) for (let i = 0; i < it.takes.length; i++) pool.push([it, i]); };
      const L = p.E.L, near = o && o.pos && Math.hypot(o.pos.x - L.x, o.pos.z - L.z) < 2.2;
      if (near) add(bank.get('hum_close'));
      if (!pool.length) { add(bank.get('hum_waltz')); const b = bank.get('hum_waltz_b'); if (b && (b.raw || isHeld(b) || G.time > 60)) add(b); }      // (on Night 1 the second one, 123 KB, waits until the ward is in)
      let c = pick(pool);
      if (pool.length > 1) while (last && c[0] === last[0] && c[1] === last[1]) c = pick(pool);
      last = c;
      const k = p.at(next), d = take(k, c[0], { i: c[1], plain: true, rate: p.tempo > 0.5 && p.tempo < 2 ? p.tempo : 1 });
      k.finish(d + 0.03);
      starts.push([next, d]); if (starts.length > 4) starts.shift();
      next += d;
    }
  } };
}
/** What { sync } points at: the other loop's controller (opts come as given, or on the loop's own record). */
const leadOf = (o) => { const s = o && (o.sync || (o.o && o.o.sync)); return (s && s.ctl) || null; };
/** Another voice on the same tune, starting each phrase when the first one does ({ sync: handle }). */
function humSecond(p, o) {
  const it = ready('hum_duet');
  if (!it) return null;
  const lead = leadOf(o), starts = [];
  let seen = -1, next = p.t0 + 0.03;
  return { starts, tick(to, now) {
    const st = lead && lead() && lead().starts;
    if (!st) {
      while (next < to) { const t = Math.max(next, now), c = p.at(t), d = take(c, it, { plain: true }); c.finish(d + 0.03); starts.push([t, d]); if (starts.length > 4) starts.shift(); next = t + d; }
      return;
    }
    for (const [t, d] of st) {
      if (t <= seen + 0.01 || t + d < now + 0.5) continue;
      seen = t;
      const from = Math.max(0, now + 0.02 - t), c = p.at(Math.max(t, now + 0.02));
      take(c, it, { plain: true, from }); c.finish(d - from + 0.03);
    }
  } };
}

const breathing = (p) => {
  let next = p.t0 + 0.1;
  return { tick(to, now) {
    if (next < now - 0.1) next = now;
    while (next < to) {
      const per = (4.3 / p.tempo) * rnd(0.9, 1.1), c = p.at(next), a = bank.get('breath_in'), b = bank.get('breath_out');
      let d = 0.1;
      if (a.buf) d = take(c, a, { v: 0.6 });
      if (b.buf) d = Math.max(d, take(c, b, { at: per * 0.42, v: 0.8 }));
      c.finish(d + 0.05);
      next += per;
    }
  } };
};
/** k 0..1: from holding it together to not. */
const fastBreathing = (level) => (p) => {
  let next = p.t0 + 0.08;
  return { tick(to, now) {
    if (next < now - 0.1) next = now;
    while (next < to) {
      const k = level(p), per = (2.7 - 1.75 * k) * rnd(0.88, 1.12), c = p.at(next);
      let d = 0.1;
      const f = bank.get('breath_fast'), a = bank.get('breath_in'), b = bank.get('breath_out');
      if (k < 0.45 && a.buf && b.buf) { d = take(c, a, { v: 0.8, rate: 1.05 + 0.3 * k }); d = Math.max(d, take(c, b, { at: per * 0.42, v: 1, rate: 1.05 + 0.3 * k })); }
      else if (f.buf) { d = take(c, f, { v: 0.85, rate: 1.04 }); d = Math.max(d, take(c, f, { at: per * 0.5, v: 1.1, rate: 0.9 })); }
      const g = bank.get('gulp');
      if (g.buf && chance(0.05)) d = Math.max(d, take(c, g, { at: per * 0.86, v: 0.5 }));
      c.finish(d + 0.05);
      next += per;
    }
  } };
};
const stemName = (l) => `n${clamp(G.night || 1, 1, 5) | 0}_${l}`;

const beat1 = (name) => (c) => take(c, bank.get(name));
const RECORDED = {
  monitor_beep: (p) => ready('beep') && pattern(p, 0.03, (q) => 60 / clamp(q.tempo > 4 ? q.tempo : 60 * q.tempo, 20, 240), beat1('beep')),
  clock_tick: (p) => ready('clock_tick') && pattern(p, 0.05, (q) => 1 / q.tempo, (c, n) => take(c, bank.get('clock_tick'), { v: n % 2 ? 0.75 : 1, rate: n % 2 ? 0.93 : 1 })),
  drip: (p) => ready('drip1') && pattern(p, 0.05, REST(1.2, 3.1), beat1('drip1')),
  breath: (p) => ready('breath_in') && breathing(p),
  breath_scared: (p) => ready('breath_fast') && fastBreathing((q) => clamp01(0.75 + 0.2 * q.tempo))(p),
  breath_dread: (p) => ready('breath_fast') && fastBreathing((q) => clamp01(q.tempo - 1))(p),
  wheel_loaded: wheelLoop('wheel_loaded', 0.95, 0.75, 0.84),
  wheel_empty: wheelLoop('wheel_empty', 0.7, 0.6, 1.08),
  hum_waltz: humChain, hum_duet: humSecond,
  drone_low: (p) => { const it = ready(stemName('low')); return it && (bed(p, it), {}); },
};
const BEDS = { elevator_hum: 'lift_motor', hum_room: 'rt_soft', saw: 'drag', gurney_roll: 'wheel_loaded' };
// (these begin at the beginning: a phone does not start in the middle of a ring)
const FROM_TOP = new Set(['phone_ring', 'ringtone_mobile', 'ringback', 'dial_tone', 'call_buzz', 'monitor_alarm', 'flatline', 'drag', 'saw', 'ventilator', 'radio_waltz']);
/** Danger must be heard whatever the connection does: these do not wait for their file. */
const DANGER = new Set(['hum_waltz', 'wheel_loaded', 'wheel_empty']);

/** Build a loop from recordings into p. Returns its controller ({} for a plain bed) or null if the files are not here. */
function recordedLoop(p, name, o) {
  if (RECORDED[name]) return RECORDED[name](p, o) || null;
  const it = readyLoop(BEDS[name] || name);
  if (!it) return null;
  bed(p, it, { phase: FROM_TOP.has(name) ? 0 : -1 });
  return {};
}
/** 'yes' | 'wait' (its file is on the way) | 'no' */
function loopState(name) {
  const n = { monitor_beep: 'beep', drip: 'drip1', breath: 'breath_in', breath_scared: 'breath_fast', breath_dread: 'breath_fast', drone_low: stemName('low') }[name] || BEDS[name] || name;
  const it = bank.get(n);
  if (!it) return 'no';
  if (it.buf || (it.loop && readyLoop(n))) return 'yes';
  fetchNow(it);
  return it.waking || it.state === 'wait' ? 'wait' : 'no';
}

// Sounds that exist only as recordings: how wet, how far.
for (const [n, wet, maxDist, extra] of [
  ['comb', 0.15], ['ring_down', 0.2], ['fob_watch', 0.15], ['knock_wall', 0.5, 40, { carry: 0.5 }], ['fingers_unpick', 0.1], ['mint_drop', 0.35],
  ['bulb_squeak', 0.25], ['trolley_hit', 0.5, 50, { carry: 0.5 }], ['chair_roll', 0.4], ['chair_hit', 0.45], ['lights_day', 0.5, 70, { carry: 1 }],
  ['breaker_trip', 0.5, 60, { carry: 0.7 }], ['marker', 0.15], ['badge_glass', 0.25], ['mic_feedback', 0.6, 70, { carry: 1 }], ['sheet_slide', 0.2],
  ['pencil', 0.1], ['sleeve', 0.08], ['torch_dead', 0.05], ['breath_hold', 0.04], ['breath_out', 0.05], ['breath_in', 0.05], ['breath_fast', 0.05],
  ['whimper', 0.15], ['gulp', 0.03], ['wood_creak', 0.5], ['thunder_near', 0.35], ['thunder_far', 0.2], ['catch', 0.1], ['reveal', 0.1],
  ['hum_close', 0.2, 60, { carry: 1 }], ['st_soft', 0.35, 45, { carry: 0.5 }], ['st_run', 0.35, 45, { carry: 0.5 }], ['st_leather', 0.45, 55, { carry: 0.7 }],
  ['st_drag', 0.4, 50, { carry: 0.6 }], ['st_slip', 0.35, 30, { carry: 0.3 }], ['st_wet', 0.4], ['st_metal', 0.5], ['st_squeak', 0.35], ['hb_lub', 0], ['hb_dub', 0],
]) if (!S[n]) def(n, { wet, maxDist: maxDist || 30, filesOnly: true, make: () => 0, ...(extra || {}) });
for (const it of bank.values()) {
  if (S[it.name] || it.family === 'music' || it.groups.includes('title')) continue;
  def(it.name, { wet: 0.2, maxDist: 30, filesOnly: true, loop: !!it.loop, make: () => (it.loop ? null : 0) });
}
S.st_leather.ceil = S.st_drag.ceil = HIS_CEILING;
if (!S.hum_duet) def('hum_duet', { loop: true, filesOnly: true, make: () => null });
Object.assign(S.hum_duet, { loop: true, tempo: true, wet: 0.5, maxDist: 40, carry: 0.6, bubble: true });
/** The same definition with the synthesiser's trim taken out (a recording carries its own level). */
const recDefs = new Map();
function recDef(d) {
  let r = recDefs.get(d.name);
  if (!r) { r = Object.create(d); r.gain = 1; recDefs.set(d.name, r); }
  return r;
}
// A hard hit leaves a small hole in the room behind it.
const HARD = new Set(['door_slam', 'bang', 'stinger_hard', 'scare_scream', 'pa_scream', 'tile_smash', 'glass_slap', 'thunder_near', 'catch', 'light_pop', 'breaker_trip', 'metal_clatter']);
const BODY = new Set(['breath', 'breath_scared', 'breath_dread', 'breath_in', 'breath_out', 'gasp']);
function dip(E, amount = 0.6, hold = 0.3) {
  if (!E.live || E.talk) return;
  const now = E.ctx.currentTime;
  for (const n of [E.side, E.musicSide]) { n.gain.cancelScheduledValues(now); n.gain.setTargetAtTime(amount, now, 0.015); n.gain.setTargetAtTime(1, now + hold, 0.25); }
}

/** Play a library sound as if it happened far away in the building (ambience bus, mostly reverb). */
function farEvent(E, name, { vol = 0.3, lp = 1500, pan = rnd(-0.85, 0.85), wet = 0.9, rate = 1, at = 0, dry = false, opts = {} } = {}) {
  const d = S[name], layers = layersFor(name);
  if (!d || d.loop) return 0;
  if (!layers && !filesDead()) {                                    // its file is on the way, or asleep: it comes a little later
    const coming = E.live && !opts.again && onItsWay(name);
    if (coming) coming.then((ok) => { if (ok && A === E && layersFor(name)) farEvent(E, name, { vol, lp, pan, wet, rate, dry, opts: { ...opts, again: true } }); });
    return 0;
  }
  const p = new Patch(E, E.ctx.currentTime + 0.06 + at, rate);
  let dur;
  try { dur = layers ? playLayers(p, layers) : d.make(p, opts); } catch (err) { p.dispose(); return 0; }
  if (!layers) countSynth(name);
  const g = p.gain(vol * (layers ? 1 : d.gain) * FAR_GAIN), f = p.ctx.createBiquadFilter(), pn = p.pan(pan), send = p.gain(dry ? 0.25 : wet);
  f.type = 'lowpass'; f.frequency.value = lp; f.Q.value = -3;
  chain(p.out, f, g, pn, E.amb);
  chain(g, send, E.duckSend);
  p.finish(dur + 0.03, [f, g, pn, send]);
  return dur;
}

/* ---- the room you are in, and the rest of the building ---- */

// tone: level of the room's own air. floor: the least dread the score plays at. gap / events: the far life of the ward.
// The old rule stands: no far event is ever a wheel, keys, a whisper or a scream. Those belong to the story.
const MOOD = {
  silence: { tone: 0, score: 0, floor: 0 },
  calm: { tone: 1, score: 0.7, floor: 0, gap: [16, 34], events: [
    [1.4, 'door_close', 0.3, 0.5, 700], [1.1, 'pipe_knock', 0.2, 0.4, 1100], [1.2, 'cough', 0.12, 0.24, 1300], [1, 'steps', 0.3, 0.45, 900],
    [0.8, 'drawer', 0.15, 0.3, 1200], [0.7, 'light_tick', 0.4, 0.7, 5200], [0.5, 'elevator_ding', 0.08, 0.16, 1600], [0.5, 'cup_down', 0.15, 0.3, 1500]] },
  uneasy: { tone: 1, score: 1, floor: 0.2, gap: [11, 24], events: [
    [1.3, 'door_close', 0.4, 0.65, 700], [1.3, 'pipe_knock', 0.25, 0.45, 1100], [1.2, 'steps', 0.35, 0.5, 850], [1.1, 'wood_creak', 0.3, 0.55, 1700],
    [0.9, 'door_creak', 0.18, 0.32, 1400], [0.8, 'light_tick', 0.5, 0.8, 5200], [0.6, 'cough', 0.1, 0.2, 1100], [0.5, 'locker_open', 0.15, 0.3, 1100], [0.4, 'metal_clatter', 0.08, 0.16, 1200]] },
  dread: { tone: 1.15, score: 1, floor: 0.45, gap: [6, 14], events: [
    [1.5, 'door_creak', 0.25, 0.45, 1500], [1.4, 'pipe_knock', 0.3, 0.55, 1000], [1.2, 'steps', 0.4, 0.58, 800], [1.1, 'door_close', 0.5, 0.85, 700],
    [1, 'scrape', 0.2, 0.35, 1400], [1, 'light_tick', 0.5, 0.8, 5000], [0.9, 'wood_creak', 0.4, 0.7, 1700], [0.7, 'metal_clatter', 0.12, 0.22, 1300],
    [0.6, 'knock', 0.2, 0.35, 800], [0.4, 'bang', 0.1, 0.22, 600]] },
  chase: { tone: 0.55, score: 0, floor: 0, chase: true },
  room: { tone: 1, nine: true, score: 0.45, floor: 0.25, gap: [16, 34], events: [[1, 'pipe_knock', 0.08, 0.16, 900, { dry: true }], [0.6, 'wood_creak', 0.1, 0.2, 1200, { dry: true }]] },
  ending: { tone: 0.8, score: 0, floor: 0, end: true },
};
const TONE = { corridor: 'rt_corridor', tile: 'rt_tile', soft: 'rt_soft', low: 'rt_low', lift: 'rt_low', nine: 'rt_nine' };
const RAIN_IN = { corridor: 0.8, tile: 0.75, soft: 1.1, low: 0.3, lift: 0.12 };       // the windows are in the rooms

/** A bed on its own gain, faded by hand; removes itself when it has been silent for a while. */
function makeLayer(E, it, dest, phase = -1, at = 0) {
  const p = new Patch(E, E.ctx.currentTime + 0.02 + at), g = p.gain(0), node = bed(p, it, { phase });
  chain(p.out, g, dest); p.extra.push(g);
  const l = { it, p, g, node, to: 0, quiet: E.ctx.currentTime };
  l.set = (v, tc) => {
    if (Math.abs(v - l.to) < 0.004 && (v > 0) === (l.to > 0)) return;
    l.to = v; l.quiet = E.ctx.currentTime;
    g.gain.cancelScheduledValues(E.ctx.currentTime); g.gain.setTargetAtTime(v, E.ctx.currentTime, tc);
  };
  l.end = (tc = 0.3) => { l.set(0, tc); p.kill(E.ctx.currentTime + tc * 6); };
  return l;
}

function createBuilding(E) {
  const b = { mood: 'silence', nextEvent: Infinity, tone: null, stems: {}, v: 0, resting: false, turnAt: 0, chase: null, cues: 0, gone: 0, wet: 1 };
  const now0 = () => E.ctx.currentTime;

  b.set = (mood, seconds = 3) => {
    const m = MOOD[mood], now = now0();
    if (!m || (mood === b.mood)) return;
    b.mood = mood; b.fade = Math.max(0.05, seconds) / 3;
    b.nextEvent = m.gap ? now + rnd(m.gap[0] * 0.5, m.gap[1] * 0.6) : Infinity;
    b.resting = false; b.turnAt = now + rnd(60, 110);
    if (m.chase) { ready('chase_a'); ready('chase_b'); }             // unpacked before he starts to hum
    if (mood === 'silence') b.drop(b.fade);
    b.tick(now + 0.3, now, true);
  };
  b.drop = (tc = 0.3) => {
    if (b.tone) { b.tone.end(tc); b.tone = null; }
    for (const k in b.stems) { b.stems[k].end(tc); delete b.stems[k]; }
    stopChase(tc);
  };
  function stopChase(tc) { if (b.chase) { b.chase.a.end(tc); b.chase.b.end(tc); b.chase = null; } }

  b.event = (at) => {
    const m = MOOD[b.mood];
    if (!m || !m.events) return;
    let total = 0;
    for (const e of m.events) total += e[0];
    let r = Math.random() * total, ev = m.events[0];
    for (const e of m.events) { r -= e[0]; if (r <= 0) { ev = e; break; } }
    if (ev[1] === b.lastEvent) ev = pick(m.events);                  // not the same thing twice in a row, as a rule
    b.lastEvent = ev[1];
    const [, name, v0, v1, lp, extra] = ev;
    const vol = rnd(v0, v1), pan = rnd(-0.85, 0.85);
    if (name === 'steps') {                                          // someone walking, a floor away
      const n = 3 + ((Math.random() * 5) | 0), gap = rnd(0.5, 0.68);
      for (let i = 0; i < n; i++) {
        const k = Math.sin(((i + 0.5) / n) * Math.PI);               // they pass and are gone
        farEvent(E, 'step_npc', { vol: vol * (0.4 + 0.6 * k), lp, pan: clamp(pan + (i - n / 2) * 0.06, -1, 1), at: at + i * gap * rnd(0.97, 1.03), rate: 0.95 });
      }
    } else farEvent(E, name, { vol, lp, pan, at, rate: rnd(0.92, 1.06), ...(extra || {}) });
    if (weather.kind === 'storm' || weather.kind === 'rain') { if (chance(0.16) && ready('thunder_far')) farEvent(E, 'thunder_far', { vol: rnd(0.4, 0.8), lp: 900, wet: 0.3, at: at + rnd(1, 4), rate: rnd(0.9, 1) }); }
  };

  function toneTick(m) {
    const kind = m.nine ? 'nine' : E.room || 'corridor';
    if (b.tone && m.tone > 0 && b.tone.it.name === TONE[kind]) { b.tone.set(m.tone, 0.45); return; }
    const it = m.tone > 0 ? readyLoop(TONE[kind]) : null;
    if (b.tone && (!it || b.tone.it !== it)) { b.tone.end(b.fade && m.tone === 0 ? b.fade : 0.5); b.tone = null; }
    if (it && !b.tone) b.tone = makeLayer(E, it, E.amb);
    if (b.tone) b.tone.set(m.tone, 0.45);
  }

  // The score: three recordings of real instruments per night, long rests, faded by dread.
  function scoreTick(m, now, dt) {
    const live = m.score > 0 && G.state !== 'menu';
    const aim = live ? Math.max(m.floor, dread.v) : 0;
    b.v += (aim - b.v) * Math.min(1, dt / (aim > b.v ? 1.6 : 4));
    if (now > b.turnAt) { b.resting = !b.resting; b.turnAt = now + (b.resting ? rnd(35, 80) : rnd(80, 170)); }
    const v = b.v, hush = (b.resting && v < 0.5 ? 0 : 1) * (b.cues > 0 ? 0.25 : 1) * m.score;
    const lift = 0.8 + 0.35 * v;
    const want_ = live ? {
      air: hush * lift * clamp01(0.45 + v),
      low: hush * lift * clamp01((v - 0.08) / 0.35) * (m.nine ? 0 : 1),
      high: hush * lift * clamp01((v - 0.3) / 0.4),
    } : { air: 0, low: 0, high: 0 };
    for (const k of ['air', 'low', 'high']) {
      const name = stemName(k);
      let l = b.stems[k];
      if (l && l.it.name !== name) { l.end(1); l = null; delete b.stems[k]; }
      const to = want_[k];
      if (!l) { if (to < 0.02) continue; const it = ready(name); if (!it) continue; l = b.stems[k] = makeLayer(E, it, E.music, k === 'low' ? 0 : -1); }
      l.set(to, k === 'low' ? 1.6 : 2.4);
      if (to === 0 && now - l.quiet > (isLow() ? 12 : 20)) { l.end(0.1); delete b.stems[k]; }
    }
  }

  // The chase music is tied to his hum: he hums while he has you, and when the hum stops the music stops with it.
  function chaseTick(m, now) {
    let him = null;
    if (m.chase) for (const h of loops) if (h.name === 'hum_waltz' && !h.stopped && h.vol > 0.05) { him = h; break; }
    if (!him) { if (b.chase) stopChase(0.05); return; }
    if (!b.chase) {
      const a = ready('chase_a'), c = ready('chase_b');
      if (!a || !c) return;
      b.chase = { a: makeLayer(E, a, E.music, 0, 0.05), b: makeLayer(E, c, E.music, 0, 0.05), k: 0 };
      b.chase.a.set(1, 0.12);
    }
    const L = E.L, d = him.pos ? Math.hypot(him.pos.x - L.x, him.pos.z - L.z) : 9;
    b.chase.near = d;
    const on = d < (b.chase.k ? 9.5 : 8);
    if (on !== !!b.chase.k) b.chase.k = on ? 1 : 0;
    b.chase.b.set(b.chase.k ? 1 : 0, b.chase.k ? 0.25 : 1.2);
  }

  function endTick(m, now) {
    if (!m.end) return;
    if (!b.endAt) b.endAt = now + 2;
    if (now > b.endAt && b.cues === 0 && ready('waltz_full')) { b.endAt = now + 75; cue('waltz_full', { volume: 0.8, fade: 0.5 }); }
  }

  let last = 0, slow = 0;
  b.tick = (to, now = now0(), force = false) => {
    const m = MOOD[b.mood], dt = clamp(now - last, 0, 1);
    if (force || dt > 0.1) {
      last = now;
      if (now - slow > 0.3 || force) {
        slow = now;
        const kind = ROOM_KIND[roomIdAt(E.L.x, E.L.z)] || E.room || 'corridor';
        if (kind !== E.room) E.setRoom(kind);
        toneTick(m);
        rainTick();
      }
      scoreTick(m, now, dt); chaseTick(m, now); endTick(m, now);
    }
    if (b.nextEvent < now - 0.5) b.nextEvent = now;
    while (b.nextEvent < to) {
      if (!m.gap) { b.nextEvent = Infinity; break; }
      b.event(Math.max(0, b.nextEvent - now));
      const calmDown = 1 - 0.35 * dread.v;
      b.nextEvent += rnd(m.gap[0], m.gap[1]) * calmDown;
    }
  };
  function rainTick() {
    if (!weather.h) return;
    const f = b.mood === 'room' ? 0.45 : RAIN_IN[E.room] ?? 1;
    if (Math.abs(f - weather.room) > 0.01) { weather.room = f; weather.h.setVolume(weather.vol * f, 1.2); if (weather.wind) weather.wind.setVolume(weather.vol * f, 1.5); }
  }
  return b;
}

/** Recordings when they are there, the old synthesised moods when the files cannot be had at all. */
function createMoods(E) {
  const real = createBuilding(E), synth = createAmbience(E);
  const m = {
    real, get cur() { return real; },
    set(mood, seconds) { m.want = [mood, seconds]; real.set(mood, seconds); synth.set(filesDead() ? mood : 'silence', seconds); },
    tick(to, now) {
      if (m.want && filesDead() !== m.dead) { m.dead = filesDead(); if (synth.mood !== (m.dead ? m.want[0] : 'silence')) { if (m.dead) countSynth('mood ' + m.want[0]); synth.set(m.dead ? m.want[0] : 'silence', 2); } }
      real.tick(to, now); synth.tick(to, now);
    },
  };
  return m;
}

// The synthesised moods, for a game without files.
function createAmbience(E) {
  const amb = { mood: 'silence', cur: null, fading: [], nextEvent: Infinity };
  function fade(layer, to, seconds, now) {
    const tc = Math.max(0.01, seconds / 4);
    const v = layer.to + (layer.from - layer.to) * Math.exp(-(now - layer.t) / layer.tc);   // where the fade is right now
    for (const n of [layer.g, layer.wg]) {
      n.gain.cancelScheduledValues(now); n.gain.setValueAtTime(v, now); n.gain.setTargetAtTime(to, now, tc);
    }
    layer.from = v; layer.to = to; layer.t = now; layer.tc = tc;
  }
  amb.set = (mood, seconds = 3) => {
    const m = MOODS[mood];
    if (!m) { warnOnce(`unknown ambience "${mood}"`); return; }
    if (mood === amb.mood) return;
    const now = E.ctx.currentTime;
    seconds = Math.max(0.05, seconds);
    if (amb.cur) {
      const old = amb.cur;
      fade(old, 0, seconds, now);
      old.dieAt = now + seconds * 1.6 + 0.3;
      amb.fading.push(old);
    }
    amb.mood = mood; amb.cur = null;
    // a mood that is still fading out and is asked for again simply comes back
    const back = amb.fading.findIndex((l) => l.mood === mood);
    if (back >= 0) {
      amb.cur = amb.fading.splice(back, 1)[0];
      fade(amb.cur, m.level || 1, seconds, now);
    } else {
      const p = new Patch(E, now + 0.02);
      const layer = { mood, p, g: p.gain(0), wg: p.gain(0), from: 0, to: 0, t: now, tc: 1, ctl: null, dieAt: 0 };
      p.wet = p.gain(0.5);
      chain(p.out, layer.g, E.amb); chain(p.wet, layer.wg, E.duckSend);
      p.extra.push(layer.g, layer.wg, p.wet);
      try { layer.ctl = m.make(p) || null; } catch (err) { warnOnce(`ambience "${mood}" failed: ${err.message}`); }
      if (!p.srcs.length && !layer.ctl) { p.dispose(); } else { amb.cur = layer; fade(layer, m.level || 1, seconds, now); }
    }
    amb.nextEvent = m.gap ? now + rnd(m.gap[0] * 0.5, m.gap[1] * 0.6) : Infinity;
  };
  amb.event = (at) => {
    const m = MOODS[amb.mood];
    if (!m || !m.events) return;
    let total = 0;
    for (const e of m.events) total += e[0];
    let r = Math.random() * total, ev = m.events[0];
    for (const e of m.events) { r -= e[0]; if (r <= 0) { ev = e; break; } }
    const [, name, v0, v1, lp, extra] = ev;
    const vol = rnd(v0, v1), pan = rnd(-0.85, 0.85);
    if (name === 'steps') {                                          // someone walking, a floor away
      const n = 3 + ((Math.random() * 5) | 0), gap = rnd(0.5, 0.68);
      for (let i = 0; i < n; i++) {
        const k = Math.sin(((i + 0.5) / n) * Math.PI);               // they pass and are gone
        farEvent(E, 'step_npc', { vol: vol * (0.4 + 0.6 * k), lp, pan: clamp(pan + (i - n / 2) * 0.06, -1, 1), at: at + i * gap, rate: 0.95 });
      }
    } else {
      farEvent(E, name, { vol, lp, pan, at, rate: rnd(0.92, 1.06), ...(extra || {}) });
    }
  };
  amb.tick = (to, now = E.ctx.currentTime) => {
    if (amb.cur) { amb.cur.p.drift(to); if (amb.cur.ctl && amb.cur.ctl.tick) amb.cur.ctl.tick(to, now); }
    for (let i = amb.fading.length - 1; i >= 0; i--) {
      const l = amb.fading[i];
      if (now >= l.dieAt) { l.p.kill(now + 0.02); amb.fading.splice(i, 1); }
      else { l.p.drift(to); if (l.ctl && l.ctl.tick) l.ctl.tick(to, now); }
    }
    if (amb.nextEvent < now - 0.5) amb.nextEvent = now;
    while (amb.nextEvent < to) {
      const m = MOODS[amb.mood];
      if (!m || !m.gap) { amb.nextEvent = Infinity; break; }
      amb.event(Math.max(0, amb.nextEvent - now));
      amb.nextEvent += rnd(m.gap[0], m.gap[1]);
    }
  };
  return amb;
}

/* =============================================================== heartbeat */

function createHeart(E) {
  const h = { bpm: 0, vol: 0, next: 0, pending: [], out: E.ctx.createGain() };
  h.out.gain.value = 0;
  h.out.connect(E.body);
  h.set = (bpm, vol) => {
    const now = E.ctx.currentTime;
    if (bpm > 0 && !(h.bpm > 0)) h.next = now + 0.06;
    h.bpm = bpm > 0 ? clamp(bpm, 30, 220) : 0;
    if (vol !== h.vol) { h.vol = vol; h.out.gain.setTargetAtTime(vol * HEART_TRIM, now, 0.12); }
    if (!h.bpm) h.pending.length = 0;
  };
  h.tick = (to) => {
    if (!h.bpm) return;
    const now = E.ctx.currentTime;
    if (h.next < now - 0.1) h.next = now + 0.02;                     // we were suspended: do not replay the gap
    while (h.next < to) {
      const period = 60 / h.bpm;
      const p = new Patch(E, h.next);
      p.out.connect(h.out);
      const lub = ready('hb_lub'), dub = ready('hb_dub'), gap = Math.min(0.3, period * 0.33);
      if (lub && dub) {
        take(p, lub, { v: 1 / HEART_TRIM, rate: 0.96 + 0.05 * clamp01((h.bpm - 60) / 70) });
        take(p, dub, { v: 0.8 / HEART_TRIM, at: gap });
      } else {
        countSynth('heartbeat');
        heartHit(p, 0, 1, false); heartHit(p, gap, 0.68, true);
      }
      p.finish(0.65);
      h.pending.push(h.next);
      h.next += period * rnd(0.985, 1.015);
    }
  };
  return h;
}

/* ============================================================== public API */

let MAX_VOICES = 28;          // simultaneous one-shots (oldest is stolen); fewer on phones
let MAX_LOOPS = 12;           // simultaneous *spatial* loops actually synthesized (nearest/loudest win)
const LOOKAHEAD = 0.3;        // seconds of events scheduled ahead of the audio clock
const REF_DIST = 1.6;         // metres at which a spatial sound plays at its nominal level
const noop = () => {};
const NULL_HANDLE = Object.freeze({ stop: noop, setVolume: noop, setPos: noop, setRate: noop });
const NO_OPTS = Object.freeze({});

let A = null;                 // the live engine, created by unlockAudio()
let dead = false;             // no AudioContext on this device: everything is a no-op
let inited = false;
let timer = 0;
let masterVol = 0.8;
let softSuspended = false;
let resuming = false;
let suspendTimer = 0;
let lastTickReal = 0;
let lastLoopPass = -1;
let lastSweep = 0;
let line = null;              // the voice line being murmured
let duckAmt = 0;
const weather = { kind: 'dry', h: null, wind: null, vol: 1, room: 1, auto: true, nextThunder: 0 };
const loops = new Set();      // loop records, started or waiting (deferred until unlock / in range)
const want = { mood: 'silence', bpm: 0, hbVol: 1, beatAt: 0, muffle: 0 };
const listener = { x: 0, y: 1.62, z: 0, yaw: 0 };

const realNow = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
const volCurve = (v) => Math.pow(clamp01(+v || 0), 1.5);

/** Subscribe to settings; builds nothing audible. Safe before any user gesture. */
export function initAudio() {
  if (inited) return;
  inited = true;
  masterVol = G.settings?.volume ?? 0.8;
  events.on('settings', (s) => { if (s && typeof s.volume === 'number') setMasterVolume(s.volume); });
  registerSounds();
  events.on('state', (e) => titleMusic(!!e && e.state === 'menu'));
  events.on('night:start', () => titleMusic(false));
}

/** Call from a tap/click/key handler. Creates the AudioContext the first time, resumes it afterwards. Returns true when audio exists. */
export function unlockAudio() {
  if (dead) return false;
  if (!A) {
    const AC = typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null;
    if (!AC) { dead = true; return false; }
    try {
      let ctx;
      try { ctx = new AC({ latencyHint: 'interactive' }); } catch (err) { ctx = new AC(); }
      A = createEngine(ctx, { live: true, lite: !!G.isTouch });
      if (A.lite) { MAX_VOICES = 18; MAX_LOOPS = 8; }
      A.moods = createMoods(A);
      A.heart = createHeart(A);
    } catch (err) {
      A = null; dead = true;
      if (G.debug) console.info('[audio] unavailable:', err && err.message);
      return false;
    }
    A.master.gain.value = volCurve(masterVol);
    A.L.x = listener.x; A.L.y = listener.y; A.L.z = listener.z; A.L.yaw = listener.yaw;
    A.L.sin = Math.sin(listener.yaw); A.L.cos = Math.cos(listener.yaw);
    if (softSuspended) { A.pause.gain.value = 0; suspendTimer = setTimeout(hardSuspend, 60); }
    if (duckAmt) { A.duck.gain.value = A.duckSend.gain.value = A.music.gain.value = (1 - duckAmt) * (1 - duckAmt); }
    if (want.muffle) A.muffle.frequency.value = 20000 * Math.pow(0.02, want.muffle);
    A.moods.set(want.mood, 2);
    A.heart.set(want.bpm, want.hbVol);
    refreshLoops(A.ctx.currentTime);
    for (const c of [...live]) c.begin();
  }
  const ctx = A.ctx;
  if (!softSuspended && ctx.state !== 'running' && ctx.resume) {
    resuming = true;
    const settle = () => { resuming = false; };
    try { ctx.resume().then(settle, settle); } catch (err) { resuming = false; }
  }
  try {                                                            // iOS only opens the output for a source started in the gesture
    const s = ctx.createBufferSource();
    s.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
    s.connect(ctx.destination);
    s.start(0);
  } catch (err) { /* ignore */ }
  ensureTimer();
  return true;
}

/** True once an AudioContext exists and is running. */
export function isAudioReady() { return !!A && A.ctx.state === 'running'; }

/** 0..1. Also follows the 'settings' event. */
export function setMasterVolume(v) {
  masterVol = clamp01(+v || 0);
  if (A) A.master.gain.setTargetAtTime(volCurve(masterVol), A.ctx.currentTime, 0.03);
}

/** Each frame from main.js: camera position and yaw (yaw 0 looks toward −Z, positive turns left). */
export function setListener(pos, yaw = 0) {
  if (pos) { listener.x = pos.x; listener.y = pos.y; listener.z = pos.z; }
  listener.yaw = yaw;
  if (!A) return;
  const L = A.L;
  L.x = listener.x; L.y = listener.y; L.z = listener.z; L.yaw = yaw;
  L.sin = Math.sin(yaw); L.cos = Math.cos(yaw);
  const now = A.ctx.currentTime;
  for (const v of A.voices) {
    if (!v.spatial) continue;
    if (v.follow) { v.pos.x = v.follow.x; v.pos.z = v.follow.z; if (typeof v.follow.y === 'number') v.pos.y = v.follow.y; }
    updateVoice(A, v, now, false);
  }
  for (const h of loops) if (h.v && h.v.spatial) updateVoice(A, h.v, now, false);
  for (const v of guests) if (v.spatial) updateVoice(A, v, now, false);
  if (realNow() - lastTickReal > 0.015) tick();
}

/* ---- spatialisation ---- */

const SP = { d: 0, g: 1, l: 0.84, r: 0.84, cut: 20000, send: 1, itd: 0 };
const HEAD = 0.00062;           // seconds: how much later a sound from the side reaches the far ear

/**
 * Fill SP for a source: equal-power pan from the listener yaw, inverse-distance gain, distance low-pass.
 * carry 0..1 flattens the fall-off (1: about -15 dB at 35 m instead of -27) and keeps more of the top end,
 * for the sounds the design needs heard from one end of the 46 m hall to the other.
 */
function spatialise(E, pos, maxDist, muffled, occl, carry = 0) {
  const L = E.L;
  const dx = pos.x - L.x, dz = pos.z - L.z;
  const dy = (typeof pos.y === 'number' ? pos.y : L.y) - L.y;
  const h = Math.hypot(dx, dz), d = Math.hypot(h, dy);
  const near = clamp01(h / 1.2);                                   // right on top of you: no hard panning
  const right = h > 1e-4 ? (dx * L.cos - dz * L.sin) / h : 0;
  const front = h > 1e-4 ? (-dx * L.sin - dz * L.cos) / h : 1;
  const back = clamp01(-front) * near;
  let g = REF_DIST / (REF_DIST + Math.max(0, d - REF_DIST));
  if (carry) g = Math.pow(g, 1 - 0.42 * carry);                    // a sound that carries down a hard corridor
  const e = clamp01((maxDist - d) / (maxDist * 0.25));
  g *= e * e * (3 - 2 * e);
  let cut = 20000 / (1 + Math.pow(d / (9 + 13 * carry), 1.5));
  cut *= 1 - 0.45 * back;                                          // the head shadows what is behind it
  g *= 1 - 0.12 * back;
  let send = (0.4 + 0.6 * clamp01(d / 12)) * Math.sqrt(g);
  if (muffled) { cut = Math.min(cut * 0.2, 800 + 700 * carry); g *= 0.55 + 0.25 * carry; send *= 0.6; }
  else if (occl) { cut = Math.min(cut * 0.3, 2400); g *= 0.7; send *= 0.8; }
  const a = (right * near * 0.88 + 1) * Math.PI * 0.25;
  SP.d = d; SP.g = g; SP.cut = Math.max(180, cut); SP.send = send;
  SP.l = Math.cos(a) * 1.25; SP.r = Math.sin(a) * 1.25;
  SP.itd = right * near * HEAD;
}

/** A wall or a closed door between the listener and the source? (uses the collision world when it exists) */
function occluded(E, pos) {
  const w = G.world;
  if (!E.live || !w || typeof w.segmentClear !== 'function') return false;
  const L = E.L, dx = pos.x - L.x, dz = pos.z - L.z, h = Math.hypot(dx, dz);
  if (h < 1.3) return false;
  const k = (h - 0.55) / h;                                        // stop short: a door's own slab must not muffle the door
  try { return !w.segmentClear(L.x, L.z, L.x + dx * k, L.z + dz * k); } catch (err) { return false; }
}

/** p.out → volume → [low-pass → L/R gains → merger] → bus, plus a send to the corridor reverb. */
function routeVoice(E, p, d, o, isLoop = false) {
  const ctx = E.ctx;
  // loops are part of the ambient world and close with duck(); one-shots are not, unless flagged { ambient: true }
  const ducked = d.bus !== 'ui' && (o.ambient ?? (isLoop && !(o.bubble ?? d.bubble)));
  const mine = !o.pos && (o.body || BODY.has(d.name));             // your own body: it gives way when somebody speaks
  const bus = d.bus === 'ui' ? E.ui : d.bus === 'speech' ? E.speech : mine ? E.body : ducked ? E.loopBus : isLoop ? E.sig : HARD.has(d.name) ? E.hard : E.world;
  const revBus = mine ? E.sideSend : ducked ? E.duckSend : E.revIn;
  const vol = clamp(o.volume ?? 1, 0, 4);
  const v = {
    p, def: d, vol, spatial: !!o.pos, pos: null, maxDist: reachOf(d, o), carry: clamp01(o.carry ?? d.carry ?? 0),
    muffled: !!o.muffled, occlude: o.occlude !== false, occl: false, occlT: -1, flat: o.flat || d.flat || 1,
    ceil: o.ceil ?? d.ceil ?? 0, follow: o.follow && o.pos ? o.pos : null, dl: null, dr: null, ci: 9,
    vg: p.gain(vol * d.gain), lp: null, gl: null, gr: null, send: null, nodes: [],
    cg: -1, cl: -1, cr: -1, cc: -1, cs: -1,
  };
  (o.tail || p.out).connect(v.vg);
  v.nodes.push(v.vg);
  if (o.tail) v.nodes.push(o.tail);
  let tail = v.vg;
  if (v.spatial || v.muffled) {
    v.lp = ctx.createBiquadFilter();
    v.lp.type = 'lowpass'; v.lp.Q.value = -3; v.lp.frequency.value = v.muffled ? 700 : 20000;
    tail.connect(v.lp); tail = v.lp;
    v.nodes.push(v.lp);
  }
  const wet = o.wet ?? d.wet;
  if (wet > 0) {
    v.send = p.gain(wet * (v.muffled ? 0.6 : 1));
    tail.connect(v.send); v.send.connect(revBus);
    v.nodes.push(v.send);
  }
  if (v.spatial) {
    v.pos = { x: o.pos.x, y: typeof o.pos.y === 'number' ? o.pos.y : E.L.y, z: o.pos.z };
    v.lp.channelCount = 1; v.lp.channelCountMode = 'explicit';
    v.gl = p.gain(0); v.gr = p.gain(0);
    const m = ctx.createChannelMerger(2);
    tail.connect(v.gl); tail.connect(v.gr);
    if (E.lite) { v.gl.connect(m, 0, 0); v.gr.connect(m, 0, 1); } else {
      v.dl = p.delay(0, 0.002); v.dr = p.delay(0, 0.002);
      v.gl.connect(v.dl); v.gr.connect(v.dr); v.dl.connect(m, 0, 0); v.dr.connect(m, 0, 1);
      v.nodes.push(v.dl, v.dr);
    }
    m.connect(bus);
    v.nodes.push(v.gl, v.gr, m);
    v.wet = wet;
    updateVoice(E, v, ctx.currentTime, true);
  } else {
    tail.connect(bus);
  }
  return v;
}

function setP(param, value, now, instant) {
  if (instant) param.value = value;
  else param.setTargetAtTime(value, now, 0.045);
}
function updateVoice(E, v, now, instant) {
  if (v.occlude && !v.muffled && (instant || now - v.occlT > 0.3)) { v.occl = occluded(E, v.pos); v.occlT = now; }
  spatialise(E, v.pos, v.maxDist, v.muffled, v.occl, v.carry);
  if (v.flat !== 1) SP.g = Math.pow(SP.g, v.flat);                 // speech is lifted: the words matter more than the metres
  if (v.ceil && want.mood !== 'chase') SP.g = Math.min(SP.g, v.ceil);
  if (v.dl && (instant || Math.abs(SP.itd - v.ci) > 0.00004)) {
    v.ci = SP.itd;
    setP(v.dl.delayTime, Math.max(0, SP.itd), now, instant); setP(v.dr.delayTime, Math.max(0, -SP.itd), now, instant);
  }
  const l = SP.g * SP.l, r = SP.g * SP.r;
  if (instant || Math.abs(l - v.cl) > 0.003 + v.cl * 0.02) { setP(v.gl.gain, l, now, instant); v.cl = l; }
  if (instant || Math.abs(r - v.cr) > 0.003 + v.cr * 0.02) { setP(v.gr.gain, r, now, instant); v.cr = r; }
  if (instant || Math.abs(SP.cut - v.cc) > v.cc * 0.04) { setP(v.lp.frequency, SP.cut, now, instant); v.cc = SP.cut; }
  if (v.send) {
    const s = v.wet * SP.send;
    if (instant || Math.abs(s - v.cs) > 0.004 + v.cs * 0.03) { setP(v.send.gain, s, now, instant); v.cs = s; }
  }
}

function fadeKill(E, v, fade) {
  const now = E.ctx.currentTime;
  fade = Math.max(0.01, fade);
  v.vg.gain.cancelScheduledValues(now);
  v.vg.gain.setTargetAtTime(0, now, fade / 4);
  v.p.kill(now + fade + 0.03);
}

function canPlay(d) {
  if (!A || dead) return false;
  if (softSuspended) return d.bus === 'ui';
  return A.ctx.state === 'running' || resuming;
}

/* ---- one-shots ---- */

/**
 * Play a one-shot. opts: pos (Vector3 → spatial), volume = 1, rate = 1 (pitch), delay = 0 s,
 * maxDist = 30, muffled = false (behind a door), occlude = true (auto-muffle behind walls), wet (reverb send override).
 * ambient = false (true: belongs to the ambient world and closes with duck()); loops take bubble = false
 * (true: stays audible inside the silence bubble).
 * Returns a handle { stop(fade = 0.05), setVolume(v, ramp), setPos(vec3), setRate() }.
 */
export function play(name, opts = {}) {
  const d = soundDef(name);
  if (!d) { warnOnce(`unknown sound "${name}"`); return NULL_HANDLE; }
  const o = opts || {};
  if (!canPlay(d)) return NULL_HANDLE;
  if (softSuspended) wakeForUi();
  const E = A;
  if (d.loop) {                                                    // a loop used as a one-shot: a short burst of it
    const api = loop(d.name, o);
    for (const h of loops) if (h.api === api) h.dieAt = E.ctx.currentTime + (+o.delay || 0) + (o.duration ?? d.once ?? 2);
    return api;
  }
  const maxDist = reachOf(d, o);
  if (o.pos) {
    spatialise(E, o.pos, maxDist, false, false, 0);
    if (SP.d >= maxDist) return NULL_HANDLE;
  }
  const layers = layersFor(d.name);
  if (!layers) { const coming = onItsWay(d.name); if (coming) return later(d, o, coming); }
  if (!layers && d.filesOnly) { count.missing[d.name] = (count.missing[d.name] || 0) + 1; return NULL_HANDLE; }
  const p = new Patch(E, E.ctx.currentTime + 0.004 + Math.max(0, +o.delay || 0), clamp(+o.rate || 1, 0.25, 4));
  let dur;
  try { dur = layers ? playLayers(p, layers, o) : d.make(p, o); } catch (err) { warnOnce(`"${name}" failed: ${err && err.message}`); p.dispose(); return NULL_HANDLE; }
  if (!layers && !d.made) countSynth(d.name);
  if (HARD.has(d.name) && (o.volume ?? 1) > 0.5) dip(E);
  return launch(E, p, layers ? recDef(d) : d, o, dur);
}

/** Give a finished patch its place in the world and a handle. */
function launch(E, p, d, o, dur) {
  if (E.voices.size >= MAX_VOICES) {
    for (const old of E.voices) { if (old.speech) continue; E.voices.delete(old); fadeKill(E, old, 0.03); break; }
  }
  const v = routeVoice(E, p, d, o);
  p.onDone = () => E.voices.delete(v);
  p.finish(dur + 0.03, v.nodes);
  E.voices.add(v);
  return {
    stop(fade = 0.05) { if (!p.dead) { E.voices.delete(v); fadeKill(E, v, fade); } },
    setVolume(vol, ramp = 0.1) { if (!p.dead) v.vg.gain.setTargetAtTime(clamp(vol, 0, 4) * d.gain, E.ctx.currentTime, Math.max(0.005, ramp / 3)); },
    setPos(pos) { if (v.spatial && pos) { v.pos.x = pos.x; v.pos.z = pos.z; if (typeof pos.y === 'number') v.pos.y = pos.y; } },
    setRate: noop,
  };
}

/* ---- loops ---- */

/**
 * Start a looping source. Same opts as play(); `rate` is pitch, or event speed for rhythmic loops
 * (monitor_beep: 1 = 60 bpm, or pass the bpm itself; drip, breath, phone_ring…).
 * Spatial loops out of range cost nothing: they are only synthesized while audible.
 * sync: another loop's handle, for a second voice in step with it (hum_duet).
 * ceil: the loudest it may get by coming close (0..1), except in a chase.
 * Returns { setVolume(v, ramp = 0.3), setPos(vec3), setRate(r), stop(fade = 0.5) }. Safe before unlockAudio().
 */
export function loop(name, opts = {}) {
  const d = soundDef(name);
  if (!d) { warnOnce(`unknown sound "${name}"`); return NULL_HANDLE; }
  if (dead) return NULL_HANDLE;
  const o = opts || {};
  if (!d.loop) { warnOnce(`"${name}" is not a loop; playing it once`); return play(d.name, o); }
  const h = {
    name: d.name, def: d, o, vol: clamp(o.volume ?? 1, 0, 4), rate: clamp(+o.rate || 1, 0.05, 400), raw: o.rate === 0 ? 0 : undefined,
    pos: o.pos ? { x: o.pos.x, y: typeof o.pos.y === 'number' ? o.pos.y : undefined, z: o.pos.z } : null,
    maxDist: reachOf(d, o), carry: clamp01(o.carry ?? d.carry ?? 0),
    v: null, ctl: null, stopped: false, dieAt: Infinity, score: 0, startAt: 0, api: null,
  };
  h.api = {
    ctl: () => h.ctl,
    setVolume(vol, ramp = 0.3) {
      h.vol = clamp(+vol || 0, 0, 4);
      if (h.v && A) {
        const now = A.ctx.currentTime, g = h.v.vg.gain;
        h.v.vol = h.vol;
        g.cancelScheduledValues(now);                              // (the loop's own fade-in may still be ahead of us)
        g.setTargetAtTime(h.vol * h.v.def.gain, now, Math.max(0.005, ramp / 3));
      }
    },
    setPos(pos) {
      if (!pos) return;
      if (!h.pos) {                                                // becoming spatial: rebuild the route
        h.pos = { x: pos.x, y: pos.y, z: pos.z };
        if (h.v && A) { fadeKill(A, h.v, 0.1); h.v = null; h.ctl = null; refreshLoops(A.ctx.currentTime); }
        return;
      }
      h.pos.x = pos.x; h.pos.z = pos.z;
      if (typeof pos.y === 'number') h.pos.y = pos.y;
      if (h.v && h.v.pos) { h.v.pos.x = h.pos.x; h.v.pos.z = h.pos.z; if (typeof h.pos.y === 'number') h.v.pos.y = h.pos.y; }
    },
    setRate(r) {
      h.raw = Number.isFinite(+r) ? Math.max(0, +r) : 1;           // 0 reaches the synth as "stopped" (a parked wheel)
      h.rate = clamp(+r || 1, 0.05, 400);
      if (!h.v) return;
      if (d.tempo) h.v.p.tempo = h.rate; else h.v.p.setRate(h.rate);
      if (h.ctl && h.ctl.setRate) h.ctl.setRate(h.raw);
    },
    stop(fade = 0.5) {
      if (h.stopped) return;
      h.stopped = true;
      loops.delete(h);
      if (h.v && A) fadeKill(A, h.v, fade);
      h.v = null; h.ctl = null;
    },
  };
  loops.add(h);
  if (A) {
    h.startAt = A.ctx.currentTime + Math.max(0, +o.delay || 0);
    refreshLoops(A.ctx.currentTime);
  }
  return h.api;
}

function startLoop(E, h, first) {
  const now = E.ctx.currentTime;
  // its file is on the way: wait for it, unless not hearing this could cost you
  const state = loopState(h.name);
  if (state === 'wait' && (!DANGER.has(h.name) || now - (h.waiting ??= now) < 6)) return;
  if (state === 'no' && h.def.filesOnly) return;
  const p = new Patch(E, now + 0.01, h.def.tempo ? 1 : h.rate);
  p.tempo = h.def.tempo ? h.rate : 1;
  let ctl = null, rec = false, d = h.def;
  try {
    ctl = recordedLoop(p, h.name, h);
    rec = !!ctl;
    if (!rec) { if (d.filesOnly) { p.dispose(); return; } ctl = d.make(p, h.o) || null; countSynth(h.name); } else d = recDef(d);
  } catch (err) {
    warnOnce(`"${h.name}" failed: ${err && err.message}`);
    p.dispose(); h.stopped = true; loops.delete(h);
    return;
  }
  const v = routeVoice(E, p, d, { ...h.o, pos: h.pos, volume: h.vol, maxDist: h.maxDist, carry: h.carry }, true);
  p.extra.push(...v.nodes);
  v.vg.gain.value = 0;                                             // fade in (slower when re-entering earshot)
  v.vg.gain.setTargetAtTime(h.vol * d.gain, now + 0.01, first ? 0.012 : 0.09);
  p.drift(now + LOOKAHEAD);
  h.v = v; h.ctl = ctl; h.synth = !rec;
  if (ctl && ctl.setRate && (h.raw ?? h.rate) !== 1) ctl.setRate(h.raw ?? h.rate);
}

const loopSort = [];
/** Decide which loops are really running: everything non-spatial, plus the MAX_LOOPS most audible spatial ones in range. */
function refreshLoops(now) {
  if (!A) return;
  lastLoopPass = now;
  loopSort.length = 0;
  for (const h of loops) {
    if (now < h.startAt) continue;
    if (h.v && h.synth && !filesDead() && loopState(h.name) === 'yes') { fadeKill(A, h.v, 0.4); h.v = null; h.ctl = null; }   // its recording has arrived
    if (!h.pos) { if (!h.v) startLoop(A, h, true); continue; }
    spatialise(A, h.pos, h.maxDist * (h.v ? 1.08 : 1), false, false, h.carry);
    h.score = SP.g * (0.05 + h.vol) * (h.v ? 1.2 : 1) * (h.def.bubble ? 6 : 1);    // people and events before furniture
    if (SP.g > 0 && h.vol > 0.0005) loopSort.push(h);
    else if (h.v) { fadeKill(A, h.v, 0.2); h.v = null; h.ctl = null; }
  }
  if (loopSort.length > MAX_LOOPS) loopSort.sort((a, b) => b.score - a.score);
  for (let i = 0; i < loopSort.length; i++) {
    const h = loopSort[i];
    if (i < MAX_LOOPS) { if (!h.v) startLoop(A, h, h.startAt > now - 0.3); }
    else if (h.v) { fadeKill(A, h.v, 0.25); h.v = null; h.ctl = null; }
  }
}

/* ---- a loop from outside the bank (tunes.js) ---- */

const guests = new Set();
/** buffer: a file laid out like our own loops. it: { gain, takes }. phase(moment on the performance clock, in s, when it is first heard) → where in the loop to begin. */
export function playLoopBuffer(buffer, it, { pos = null, phase = () => 0, volume = 1, fade = 0.08, wait = 0, wet = 0.12, maxDist = 40, engine = A } = {}) {
  if (!buffer || !engine || dead || (engine === A && (softSuspended || A.ctx.state !== 'running'))) return null;
  const E = engine, late = (E.ctx.baseLatency || 0) + (E.ctx.outputLatency || 0), lead = Math.max(0.012, wait - late), from = E.ctx.currentTime;
  const p = new Patch(E, from + lead), at = phase(realNow() + lead + late);
  const { s } = bed(p, { takes: it.takes, buf: buffer, gain: 1, shift: clickShift(buffer), on: 0 }, { phase: at });
  const v = routeVoice(E, p, { gain: it.gain, wet, maxDist }, { pos, volume, maxDist, wet }, true), g = v.vg.gain, score = E.moods && E.moods.real;
  p.extra.push(...v.nodes); g.value = 0; g.setTargetAtTime(volume * it.gain, p.t0, fade / 4);
  let on = false;
  const heed = (x) => { if (score && x !== on) { on = x; score.cues += x ? 1 : -1; } };       // the score steps back, as for a cue
  heed(volume > 0); guests.add(v);
  p.onDone = () => { heed(false); guests.delete(v); };
  return {
    t0: p.t0, phase: at, dead: () => p.dead, time: () => E.ctx.currentTime, heard: () => (E.ctx.state === 'running' ? E.ctx.currentTime - late : null),
    level(x, ramp) {
      if (p.dead) return;
      const t = E.ctx.currentTime;
      g.cancelScheduledValues(t); g.setTargetAtTime(x * it.gain, t, Math.max(0.005, ramp / 4));
      if (!(x > 0)) g.setValueAtTime(0, t + Math.max(0.02, ramp));               // … and nothing means nothing, by then
      heed(x > 0);
    },
    setRate(a, b, t, ramp) { const r = s.playbackRate; r.cancelScheduledValues(t); r.setValueAtTime(a, t); r.linearRampToValueAtTime(b, t + ramp); },
    setPos(q) { if (v.pos) { v.pos.x = q.x; v.pos.z = q.z; if (typeof q.y === 'number') v.pos.y = q.y; } },
    stop(f) { if (!p.dead) { heed(false); fadeKill(E, v, f); } },
  };
}
/** His hum or his wheel, wherever it is, loud enough to be made out from here. */
export function dangerAudible(list = null) {
  let any = false;
  for (const h of loops) {
    if (!DANGER.has(h.name) || !h.v || h.raw === 0) continue;
    const k = h.vol * (h.v.spatial ? Math.max(h.v.cl, h.v.cr) : 1);
    if (list) list.push([h.name, +k.toFixed(3), +(h.raw ?? h.rate).toFixed(2), h.v.vol, h.v.muffled || h.v.occl]);
    if (k > 0.05) any = true;
  }
  return any;
}

/* ---- ambience, heartbeat ---- */

/** 'silence' | 'calm' | 'uneasy' | 'dread' | 'chase' | 'room' | 'ending' — crossfades over `seconds`. */
export function setAmbience(mood, seconds = 3) {
  if (!MOOD[mood]) { warnOnce(`unknown ambience "${mood}"`); return; }
  want.mood = mood;
  if (A) A.moods.set(mood, seconds);
}

/** bpm 0 = off. Emits 'heartbeat' { bpm, volume } on every beat, with or without sound. */
export function setHeartbeat(bpm, volume = 1) {
  bpm = +bpm > 0 ? clamp(+bpm, 30, 220) : 0;
  volume = clamp(+volume || 0, 0, 2);
  if (bpm > 0 && !(want.bpm > 0)) want.beatAt = realNow() + 0.06;
  want.bpm = bpm; want.hbVol = volume;
  if (A) A.heart.set(bpm, volume);
  if (bpm > 0) ensureTimer();
}

/* ---- the clock that schedules everything rhythmic ---- */

function ensureTimer() {
  if (timer || typeof setInterval !== 'function') return;
  timer = setInterval(tick, 50);
}

function tick() {
  lastTickReal = realNow();
  if (softSuspended) return;
  if (weather.kind === 'storm' && weather.auto && lastTickReal >= weather.nextThunder) {
    // not on top of somebody, nor in the breath between two lines
    if (A && (A.talk || A.ctx.currentTime - (A.saidAt ?? -9) < 3)) weather.nextThunder = lastTickReal + rnd(2, 6);
    else { weather.nextThunder = lastTickReal + rnd(22, 55); thunder(); }
  }
  if (!A || A.ctx.state !== 'running') {
    // no audio (yet, or ever): the heartbeat still drives the screen pulse
    if (want.bpm > 0) {
      if (want.beatAt < lastTickReal - 1) want.beatAt = lastTickReal;
      if (lastTickReal >= want.beatAt) {
        events.emit('heartbeat', { bpm: want.bpm, volume: want.hbVol });
        want.beatAt += 60 / want.bpm;
      }
    } else if (dead && timer) { clearInterval(timer); timer = 0; }
    return;
  }
  const E = A, now = E.ctx.currentTime, to = now + LOOKAHEAD;
  const heart = E.heart;
  heart.tick(to);
  const lat = (E.ctx.outputLatency || E.ctx.baseLatency || 0) - 0.012;
  while (heart.pending.length && heart.pending[0] + lat <= now) {
    heart.pending.shift();
    events.emit('heartbeat', { bpm: heart.bpm, volume: heart.vol });
  }
  for (const h of loops) {
    if (now >= h.dieAt) { h.api.stop(0.2); continue; }
    if (h.v) { h.v.p.drift(to); if (h.ctl && h.ctl.tick) h.ctl.tick(to, now); }
  }
  E.moods.tick(to, now);
  if (now - lastLoopPass > 0.25) refreshLoops(now);
  if (now - lastSweep > 2) {                                       // safety net for patches whose 'ended' never fired
    lastSweep = now;
    for (const p of E.patches) if (p.end < now - 1) p.dispose();
    sweepBank();
  }
}

/* ---- voices ---- */

// How long a line without a recording takes. rate (speaking speed, 1 = normal); the rest is what the old murmur used:
// pitch (Hz), formant (head size, > 1 smaller and brighter),
// wave (glottal oscillator), breath (0..1), thin (no chest), fx ('pa' | 'phone' | 'whisper'), volume.
// The cast comes from the design: nobody raises their voice in the whole game.
const VOICES = {
  default: { pitch: 120, rate: 1, formant: 1 },
  casey: { pitch: 165, rate: 1, formant: 1.05, wave: 'triangle', volume: 0.5 },           // very quiet, neutral
  dani: { pitch: 300, rate: 1.4, formant: 1.18, wave: 'triangle', breath: 0.1, volume: 0.65 },         // bright, quick
  gideon: { pitch: 105, rate: 0.7, formant: 0.93, breath: 0.16 },                          // slow, low, kind
  pym: { pitch: 132, rate: 0.82, formant: 1.06, breath: 0.5, thin: true, volume: 0.8 },
  edie: { pitch: 250, rate: 0.78, formant: 1.2, breath: 0.6, thin: true, volume: 0.75 },
  okoro: { pitch: 112, rate: 0.6, formant: 0.98, breath: 0.7, thin: true, volume: 0.6 },
  aggie: { pitch: 212, rate: 0.9, formant: 1.14, breath: 0.6, thin: true, volume: 0.8 },   // COPD: more air than voice
  pa: { pitch: 190, rate: 0.95, formant: 1.13, fx: 'pa', volume: 0.6 },
  phone: { pitch: 150, rate: 1, formant: 1.06, fx: 'phone', volume: 0.8 },
  margaret: { pitch: 228, rate: 0.95, formant: 1.16, fx: 'phone', volume: 0.75 },
  switchboard: { pitch: 205, rate: 1.1, formant: 1.14, fx: 'phone', volume: 0.75 },
  security: { pitch: 112, rate: 0.95, formant: 0.95, fx: 'phone' },
  terminal: { pitch: 120, rate: 1.4, formant: 1, volume: 0 },                              // text only: timed, silent
  '???': { pitch: 92, rate: 0.75, formant: 0.9, breath: 0.3 },
  unknown: { pitch: 92, rate: 0.75, formant: 0.9, breath: 0.3 },
  whisper: { pitch: 120, rate: 0.85, formant: 1.1, fx: 'whisper' },
  'new starter': { pitch: 245, rate: 1.1, formant: 1.16, wave: 'triangle', volume: 0.65 },   // "higher blip"
};
VOICES.new_starter = VOICES.newstarter = VOICES.starter = VOICES.stranger = VOICES['new starter'];
VOICES.you = VOICES.player = VOICES.me = VOICES.casey;
VOICES.intercom = VOICES.pa; VOICES.radio = VOICES.security;
const voiceKey = (id) => String(id ?? 'default').trim().toLowerCase();

/**
 * Give a speaker id its own voice. Accepts the design's shape { freq, rate, wave, breath } (rate in blips per
 * second: 10 is normal pace) as well as { pitch, rate (multiplier), formant, thin, fx: 'pa'|'phone'|'whisper', volume }.
 */
export function registerVoice(id, cfg = {}) {
  const key = voiceKey(id), old = Object.prototype.hasOwnProperty.call(VOICES, key) ? VOICES[key] : null;
  const c = cfg || {};
  const pitch = clamp(+(c.freq ?? c.pitch ?? (old && old.pitch)) || 120, 50, 600);
  let rate = +(c.rate ?? (old && old.rate)) || 1;
  if (rate > 3) rate /= 10;                                        // given as blips per second
  // a speaker the design already describes keeps what the new entry does not mention (thin, volume, fx…)
  VOICES[key] = {
    ...old, ...c, pitch, rate: clamp(rate, 0.4, 2.5),
    formant: c.formant ?? (old && Math.abs(old.pitch - pitch) < 25 ? old.formant : clamp(0.9 + ((pitch - 90) / 210) * 0.3, 0.85, 1.25)),
  };
}
function voiceFor(speaker) {
  const key = voiceKey(speaker);
  if (VOICES[key]) return VOICES[key];
  for (const k in VOICES) if (k.length > 3 && key.includes(k)) return (VOICES[key] = VOICES[k]);   // "dani_n5" → dani
  let hsh = 2166136261;
  for (let i = 0; i < key.length; i++) hsh = Math.imul(hsh ^ key.charCodeAt(i), 16777619);
  const u = ((hsh >>> 0) % 1000) / 1000, w = ((hsh >>> 10) % 1000) / 1000;
  return (VOICES[key] = { pitch: 88 + u * 125, rate: 0.86 + w * 0.26, formant: 0.9 + u * 0.28 });
}

function lineSeconds(toks, speed) {
  let est = 0.2;
  for (const tk of toks) {
    est += typeof tk === 'number' ? tk : (VOW[tk] ? VOW[tk][3] * 1.02 : CON[tk] ? CON[tk][3] * 0.75 + CON[tk][5] : PAUSE[tk] || 0.05) * speed;
  }
  return est;
}

function endLine(l) {
  if (!l || l.done) return;
  l.done = true;
  if (line === l) line = null;
  if (l.timer) clearTimeout(l.timer);
  l.resolve();
}

/**
 * A subtitle line that has no recording: whoever it is draws breath, and the promise takes as long as the words would.
 * (Recorded lines go through playVoice.) A new line cuts the previous one. opts: { mode, pos }.
 */
export function voice(speaker, text, opts = {}) {
  if (line) endLine(line);
  const o = opts || {}, toks = textTokens(text), cfg = voiceFor(speaker);
  const est = lineSeconds(toks, 0.8 / clamp(cfg.rate || 1, 0.4, 2.5));
  const l = { done: false, timer: 0, resolve: noop };
  const promise = new Promise((res) => { l.resolve = res; });
  line = l;
  l.timer = setTimeout(() => endLine(l), Math.min(est, 8) * 1000);
  if (toks.length && cfg.volume !== 0) playVoiceBreath({ mode: o.mode || 'near', pos: o.pos });
  return promise;
}

/* ---- global control ---- */

/** Stop every one-shot and loop, the voice line, the heartbeat and the weather, open the duck, fade the ambience to silence. */
export function stopAll(fade = 0.5) {
  for (const h of [...loops]) h.api.stop(fade);
  if (line) endLine(line);
  want.mood = 'silence'; want.bpm = 0;
  weather.kind = 'dry'; weather.h = null; weather.wind = null;
  for (const c of [...live]) c.api.stop(fade);
  title = null;
  dread.v = 0; dread.applied = -1; dread.drone = null; dread.breath = null; dread.heart = false;
  duck(0, fade);
  if (!A) return;
  for (const v of [...A.voices]) { A.voices.delete(v); fadeKill(A, v, fade); }
  for (const v of guests) fadeKill(A, v, fade);
  A.moods.set('silence', fade);
  A.heart.set(0, 0);
}

/**
 * The silence bubble: close the ambient world (mood beds, far events, weather and every loop) by `amount` 0..1.
 * One-shots, voices, the heartbeat and anything started with { bubble: true } stay audible.
 */
export function duck(amount, seconds = 1) {
  duckAmt = clamp01(+amount || 0);
  if (!A) return;
  const now = A.ctx.currentTime, v = (1 - duckAmt) * (1 - duckAmt), tc = Math.max(0.01, seconds / 4);
  for (const n of [A.duck, A.duckSend, A.music]) { n.gain.cancelScheduledValues(now); n.gain.setTargetAtTime(v, now, tc); }
}

/** Every bus to zero at once, then back after `seconds` (the three seconds of nothing). Resolves when sound returns. */
export function muteAll(seconds = 3) {
  seconds = Math.max(0.05, +seconds || 0);
  if (A) {
    const now = A.ctx.currentTime;
    A.pre.gain.cancelScheduledValues(now);
    A.pre.gain.setTargetAtTime(0, now, 0.012);
    A.pre.gain.setTargetAtTime(1, now + seconds, 0.12);
  }
  return new Promise((res) => setTimeout(res, seconds * 1000));
}

const WEATHER = { dry: null, drizzle: 'rain_drizzle', rain: 'rain', storm: 'rain_storm' };
/**
 * The weather outside, as a non-spatial bed: 'dry' | 'drizzle' | 'rain' | 'storm'.
 * opts: { seconds = 4 (crossfade), volume = 1, thunder = true (a storm thunders by itself every half minute or so) }.
 */
export function setWeather(kind, opts = {}) {
  if (!(kind in WEATHER)) { warnOnce(`unknown weather "${kind}"`); return; }
  const { seconds = 4, volume = 1, thunder: auto = true } = opts || {};
  weather.auto = auto;
  weather.vol = volume;
  if (kind === weather.kind) { if (weather.h) weather.h.setVolume(volume * weather.room, seconds); return; }
  if (weather.h) weather.h.stop(seconds);
  if (weather.wind) weather.wind.stop(seconds);
  weather.kind = kind; weather.h = null; weather.wind = null;
  if (WEATHER[kind]) {
    weather.h = loop(WEATHER[kind], { volume: 0 });
    weather.h.setVolume(volume * weather.room, seconds);
    if (kind === 'storm' && S.wind_low) { weather.wind = loop('wind_low', { volume: 0 }); weather.wind.setVolume(volume * weather.room, seconds); }
  }
  weather.nextThunder = realNow() + rnd(10, 25);
  if (kind === 'storm') ensureTimer();
}

/**
 * Lightning, then thunder. Emits 'thunder' { delay, intensity } at once (the flash) and plays the roll `delay`
 * seconds later. opts: { delay, intensity 0..1, volume }.
 */
export function thunder(opts = {}) {
  const o = opts || {};
  const delay = Math.max(0, o.delay ?? rnd(0.3, 1.8));
  const intensity = clamp01(o.intensity ?? rnd(0.6, 1));
  events.emit('thunder', { delay, intensity });
  const near = bank.get('thunder_near'), close = intensity > 0.82 && delay < 1.2 && !!(near && near.raw);      // (unpacked on the way, if need be)
  // near thunder is a crack over your head for five seconds: kept under the scares
  const volume = (o.volume ?? 1) * (0.45 + 0.55 * intensity) * (close ? 0.65 : 1);
  const h = play(close ? 'thunder_near' : 'thunder', { delay, volume, ambient: true });
  weather.roll = { h, volume };
  if (A && A.talk) hushThunder();
  return h;
}
/** Somebody speaks while it is still rolling: it moves off. */
function hushThunder() {
  if (weather.roll) { weather.roll.h.setVolume(weather.roll.volume * 0.35, 0.5); weather.roll = null; }
}

/**
 * Global low-pass over the world (not the UI): 0 = open, 1 = heavily muffled.
 * For hiding in a locker, being sedated, ears ringing after a bang.
 */
export function setMuffle(amount, seconds = 0.4) {
  const a = clamp01(+amount || 0);
  want.muffle = a;
  if (!A) return;
  const now = A.ctx.currentTime;
  A.muffle.frequency.cancelScheduledValues(now);
  A.muffle.frequency.setTargetAtTime(20000 * Math.pow(0.02, a), now, Math.max(0.01, seconds / 3));
}

/* ---- dread ---- */

const dread = { v: 0, applied: -1, drone: null, breath: null, heart: false };

/**
 * The design's dread value (0..1) as sound, all three outputs at once:
 *   the score      three layers of tonight's music fade in one after another (createBuilding); without files, the old drone
 *   the heartbeat  off below 0.25, then 60 bpm rising to 130 at 1.0, and louder ('heartbeat' events as usual)
 *   your breath    above 0.6, quickening and starting to shake toward 1.0
 * Cheap to call every frame. opts { drone, heartbeat, breath }: pass false to leave that part alone
 * (e.g. the ending drives setHeartbeat itself). { from = 0.25, breathFrom = 0.6 }: where the two begin. The score closes inside
 * the silence bubble; the heartbeat and the breath are yours and do not.
 */
export function setDread(v, opts = null) {
  v = clamp01(+v || 0);
  dread.v = v;
  const o = opts || NO_OPTS, from = o.from ?? 0.25, bFrom = o.breathFrom ?? 0.6;
  if (Math.abs(v - dread.applied) < 0.008 && (v > 0) === (dread.applied > 0) && from === dread.from) return;
  dread.applied = v; dread.from = from;
  if (o.drone !== false && (dread.drone || filesDead())) {
    const lv = 0.85 * Math.pow(v, 1.15);
    if (lv > 0.004) {
      if (!dread.drone) dread.drone = loop('drone_low', { volume: 0 });
      dread.drone.setVolume(lv, 1.2);
    } else if (dread.drone) { dread.drone.stop(2.5); dread.drone = null; }
  }
  if (o.heartbeat !== false) {
    const k = clamp01((v - from) / Math.max(0.05, 1 - from));
    if (v >= from) dread.heart = true; else if (v < from - 0.03) dread.heart = false;   // (a little hysteresis: no stutter at the threshold)
    if (dread.heart) setHeartbeat(60 + 70 * k, 0.3 + 0.7 * k); else setHeartbeat(0, 0);
  }
  if (o.breath !== false) {
    const k = clamp01((v - bFrom) / Math.max(0.05, 1 - bFrom));
    if (v > bFrom && !dread.breath) dread.breath = loop('breath_dread', { volume: 0, rate: 1 + k });
    if (dread.breath) {
      if (v < bFrom - 0.04) { dread.breath.stop(bFrom > 1 ? 0.5 : 1.5); dread.breath = null; }
      else { dread.breath.setVolume(0.24 + 0.52 * k, 0.8); dread.breath.setRate(1 + k); }
    }
  }
}

function wakeForUi() {
  // paused: let a menu click through without letting the world's audio move audibly
  clearTimeout(suspendTimer);
  if (A.ctx.state !== 'running' && A.ctx.resume) {
    resuming = true;
    const settle = () => { resuming = false; };
    try { A.ctx.resume().then(settle, settle); } catch (err) { resuming = false; }
  }
  suspendTimer = setTimeout(hardSuspend, 450);
}
function hardSuspend() {
  suspendTimer = 0;
  if (softSuspended && A && A.ctx.suspend) { try { A.ctx.suspend().catch(noop); } catch (err) { /* ignore */ } }
}

/** Pause all world audio (game paused / tab hidden). UI sounds still play. */
export function suspend() {
  softSuspended = true;
  if (!A) return;
  const now = A.ctx.currentTime;
  A.pause.gain.cancelScheduledValues(now);
  A.pause.gain.setTargetAtTime(0, now, 0.025);
  clearTimeout(suspendTimer);
  suspendTimer = setTimeout(hardSuspend, 170);
}

/** Undo suspend(). */
export function resume() {
  softSuspended = false;
  clearTimeout(suspendTimer); suspendTimer = 0;
  if (!A) { want.beatAt = realNow() + 0.1; return; }
  const ctx = A.ctx;
  if (ctx.state !== 'running' && ctx.resume) {
    resuming = true;
    const settle = () => { resuming = false; };
    try { ctx.resume().then(settle, settle); } catch (err) { resuming = false; }
  }
  const now = ctx.currentTime;
  A.pause.gain.cancelScheduledValues(now);
  A.pause.gain.setTargetAtTime(1, now, 0.06);
}

/* ---- introspection and tests ---- */

/** Every name play()/loop() accepts. */
export const SOUND_NAMES = [...new Set([...Object.keys(S), ...bank.keys()])].filter((n) => !n.startsWith('__') && S[n]);
export const LOOP_NAMES = SOUND_NAMES.filter((n) => S[n].loop);
export const AMBIENCE_MOODS = Object.keys(MOOD);
/** Set pieces for cue(). */
export const CUE_NAMES = [...bank.values()].filter((it) => it.files[0].startsWith('music/')).map((it) => it.name);

/** Counters for the debug overlay. */
export function audioDebug() {
  let real = 0;
  for (const h of loops) if (h.v) real++;
  let have = 0, bad = 0;
  for (const it of bank.values()) { if (it.raw) have++; if (!it.buf && it.state === 'failed') bad++; }
  const b = A && A.moods.real;
  if (A && !A.cap && A.ctx.renderCapacity) {                       // Chrome: share of the audio thread's budget in use
    A.cap = { load: 0, peak: 0, underruns: 0 };
    try {
      A.ctx.renderCapacity.addEventListener('update', (e) => { A.cap.load = e.averageLoad; A.cap.peak = e.peakLoad; A.cap.underruns = e.underrunRatio; });
      A.ctx.renderCapacity.start({ updateInterval: 1 });
    } catch (err) { /* not supported */ }
  }
  return {
    load: A && A.cap ? A.cap.load : 0, loadPeak: A && A.cap ? A.cap.peak : 0, underruns: A && A.cap ? A.cap.underruns : 0,
    available: !dead, unlocked: !!A, state: A ? A.ctx.state : 'none', suspended: softSuspended,
    voices: A ? A.voices.size : 0, loops: loops.size, loopsLive: real, patches: A ? A.patches.size : 0,
    synthPlays: count.synth, synthNames: { ...count.synthNames }, missing: { ...count.missing }, samples: have, samplesFailed: bad, decodedMB: +(bankBytes() / 1048576).toFixed(1),
    room: A ? A.room : null, tone: b && b.tone ? b.tone.it.name : null, stems: b ? Object.fromEntries(Object.values(b.stems).map((l) => [l.it.name, +l.to.toFixed(2)])) : {},
    chaseMusic: b && b.chase ? (b.chase.k ? 'near' : 'far') : null, cues: [...live].filter((c) => c.v).map((c) => c.name), talking: A ? A.talk || 0 : 0,
    mood: want.mood, bpm: want.bpm, weather: weather.kind, duck: duckAmt, dread: dread.v, muffle: want.muffle, sampleRate: A ? A.sr : 0,
  };
}

/**
 * Render something through the full mixer into an AudioBuffer (tests, debugging). Uses the recordings that are loaded.
 * kind: 'sound' (one-shot or loop) | 'step' (name = who, opts = step's) | 'speech' (opts.buffer) | 'cue' | 'far' (something elsewhere in the building) | 'ambience' (the fallback moods) | 'heartbeat'.
 * Resolves { buffer, dur, lead, synth }: dur is the sound's own length (one-shots); it starts `lead` seconds in
 * (0.3 s by default: Chrome's compressor fades in over its first 200 ms).
 */
export async function renderOffline(name, { kind = 'sound', seconds = 0, sampleRate = 44100, opts = {}, master = true, listener: lis = null, room = 'corridor', layers = null, lead = 0.3, synth = false } = {}) {
  const OAC = typeof window !== 'undefined' ? (window.OfflineAudioContext || window.webkitOfflineAudioContext) : null;
  if (!OAC) throw new Error('OfflineAudioContext unavailable');
  const d = kind === 'sound' ? soundDef(name) : null;
  if (kind === 'sound' && !d) throw new Error(`unknown sound "${name}"`);
  const len = seconds || (kind === 'speech' ? opts.buffer.duration + 2 : kind === 'cue' ? bank.get(name).takes[0][1] + 1 : d && !d.loop ? 9 : 6);
  const ctx = new OAC(2, Math.ceil(len * sampleRate), sampleRate);
  const E = createEngine(ctx, { live: false, lite: !!opts.lite });
  if (room !== 'corridor') E.setRoom(room, true);
  if (!master) { E.pre.disconnect(); E.pre.gain.value = 1; E.pre.connect(ctx.destination); }
  if (lis) { E.L.x = lis.x || 0; E.L.z = lis.z || 0; E.L.yaw = lis.yaw || 0; E.L.sin = Math.sin(E.L.yaw); E.L.cos = Math.cos(E.L.yaw); }
  const st = { dur: len, synth: false };
  const addSound = (def_, o, at) => {
    const p = new Patch(E, at, def_.tempo ? 1 : o.rate || 1);
    p.tempo = def_.tempo ? o.rate || 1 : 1;
    if (def_.loop) {
      let r = synth ? null : recordedLoop(p, def_.name, { pos: o.pos, o });
      const rec = !!r;
      if (!r) { r = def_.make(p, o); st.synth = true; }
      routeVoice(E, p, rec ? recDef(def_) : def_, o, true);
      if (r && r.setRate && o.rate) r.setRate(o.rate);
      if (r && r.tick) r.tick(len, 0);
      p.drift(len);
      return len;
    }
    const ls = synth ? null : layersFor(def_.name);
    const dur = ls ? playLayers(p, ls, o) : def_.make(p, o);
    if (!ls) st.synth = true;
    routeVoice(E, p, ls ? recDef(def_) : def_, o);
    p.finish(dur + 0.03);
    return dur;
  };
  if (kind === 'ambience') {
    const amb = createAmbience(E);
    amb.set(name, opts.fade ?? 0.5);
    amb.tick(len, 0);
  } else if (kind === 'heartbeat') {
    const heart = createHeart(E);
    heart.set(opts.bpm || 80, opts.volume ?? 1);
    heart.out.gain.value = (opts.volume ?? 1) * HEART_TRIM;
    heart.tick(len);
  } else if (kind === 'step') {
    const p = new Patch(E, lead), w = FEET[name] || FEET.dani, surface = opts.surface || 'lino';
    st.dur = stepInto(p, name, { ...opts, surface });
    routeVoice(E, p, recDef(S[w.walk[0]]), { pos: opts.pos, volume: opts.volume ?? 1, wet: w.wet * (surface === 'tile' ? 1.3 : surface === 'carpet' ? 0.4 : 1), maxDist: w.reach || 45, carry: w.carry ?? 0.5 });
    p.finish(st.dur + 0.03);
  } else if (kind === 'speech') {
    const p = new Patch(E, lead);
    speechInto(E, p, opts.buffer, opts);
    p.finish(opts.buffer.duration + 0.05);
    st.dur = opts.buffer.duration;
  } else if (kind === 'cue') {
    const p = new Patch(E, lead), it = bank.get(name), g = p.gain(opts.volume ?? 1);
    if (it.loop) bed(p, it, { phase: 0 }); else st.dur = take(p, it, { plain: true });
    chain(p.out, g, E.cues);
    p.finish(it.loop ? len : st.dur + 0.05);
  } else if (kind === 'far') {
    st.dur = farEvent(E, name, { ...opts, pan: opts.pan ?? 0.3, at: lead });
  } else st.dur = addSound(d, opts, d.loop ? 0.01 : lead);
  for (const l of layers || []) {                                  // extra sounds mixed in: [{ name, at, opts }]
    const ld = S[l.name];
    if (ld) addSound(ld, l.opts || {}, (l.at || 0.01) + (ld.loop ? 0 : lead));
  }
  const buffer = await ctx.startRendering();
  return { buffer, dur: st.dur, lead, synth: st.synth };
}

/* ---- contract 6 (3.3): speech, steps, cues ---- */

def('__speech', { wet: 0.12, gain: 1, maxDist: 90, carry: 1, bus: 'speech', flat: 0.42, make: () => 0 });

// What gives way while somebody speaks, in dB: [a voice close by, or on a wire; a voice far off, behind glass or a mask].
const GIVE = [['side', -7, -12], ['sideSend', -7, -12], ['musicSide', -6, -10], ['sig', -8, -8], ['world', -5, -10], ['body', -10, -15]];
function speechOn(E, on, faint) {
  E.talk = Math.max(0, (E.talk || 0) + (on ? 1 : -1));
  if (faint) E.faint = Math.max(0, (E.faint || 0) + (on ? 1 : -1));
  if (E.talk) hushThunder(); else E.saidAt = E.ctx.currentTime;
  const k = !E.talk ? 0 : E.faint ? 2 : 1;
  if (k === (E.give || 0)) return;
  E.give = k;
  if (E === A) gaveWay();
  const now = E.ctx.currentTime;
  for (const row of GIVE) {                                        // 120 ms in, 600 ms out; your own pulse takes a second to come back
    const n = E[row[0]];
    n.gain.cancelScheduledValues(now); n.gain.setTargetAtTime(k ? dbGain(row[k]) : 1, now, k ? 0.04 : row[0] === 'body' ? 0.35 : 0.2);
  }
}

let gaveWay = noop;
/** Who speaks, as far as the others have to give way: 0 nobody, 1 a voice close by or on a wire, 2 a faint one. */
export const giving = () => (A && A.give) || 0;
/** fn() is called at once whenever giving() or cueOn() changes. One listener: tunes.js. */
export function onGive(fn) { gaveWay = typeof fn === 'function' ? fn : noop; }

// What stands between the mouth and your ear. faint: the rest gives way further (GIVE); chase: he calls out over your running.
const SPEECH = {
  near: { gain: 0.8, wet: 0.1, make: (p, a) => chain(a, p.bq('highpass', 75, 0), p.out) },
  masked: { faint: true, flat: 0.3, gain: 0.88, wet: 0.12, make: (p, a) => chain(a, p.bq('highpass', 130, 0), p.bq('peaking', 700, 0.9, 2.5), p.bq('lowpass', 3200, -2), p.out) },
  phone: { gain: 0.35, wet: 0.02, make: (p, a) => chain(a, p.bq('highpass', 400, 0), p.bq('highpass', 380, 0), p.bq('peaking', 1900, 1, 4), p.shape(1.9), p.bq('lowpass', 3400, 0), p.bq('lowpass', 3500, 0), p.gain(0.7), p.out) },
  pa: { gain: 0.41, wet: 0.75, make: (p, a, pos) => {
    // one voice, several tired horns down a long corridor: the far ones are late
    const h = chain(a, p.bq('highpass', 380, 1), p.bq('peaking', 1500, 1.6, 6), p.shape(2.6), p.bq('lowpass', 4000, 0), p.gain(0.62));
    h.connect(p.out);
    if (!pos && !p.E.lite) for (const [t, g, pan] of [[0.052, 0.42, -0.6], [0.097, 0.3, 0.65]]) chain(h, p.delay(t, 0.2), p.bq('lowpass', 2400, 0), p.gain(g), p.pan(pan), p.out);
    return h;
  } },
  muffled: { faint: true, flat: 0.25, gain: 0.68, chase: 1.55, wet: 0.1, make: (p, a) => chain(a, p.bq('highpass', 150, 0), p.bq('lowpass', 2200, 0), p.bq('lowpass', 3300, 0), p.out) },
  distant: { faint: true, flat: 0.28, gain: 0.8, chase: 1.32, wet: 0.5, make: (p, a) => chain(a, p.bq('highpass', 170, 0), p.bq('lowpass', 3300, 0), p.out) },
};
const OVER = Object.freeze({ stop: noop, ended: Promise.resolve() });

function speechInto(E, p, buffer, { mode = 'near', pos = null, volume = 1, offset = 0 }) {
  const m = SPEECH[mode] || SPEECH.near, s = p.ctx.createBufferSource();
  s.buffer = buffer;
  s.start(p.t0, Math.max(0, offset));
  p.srcs.push(s);
  m.make(p, s, pos);
  const v = routeVoice(E, p, S.__speech, { pos, volume: volume * m.gain * (want.mood === 'chase' ? m.chase || 1 : 1), wet: m.wet, occlude: false, carry: 1, maxDist: 90, follow: true, flat: m.flat });
  v.faint = !!m.faint;
  return v;
}

/**
 * Speech: { mode: near | distant | phone | pa | muffled | masked, pos (followed while it speaks), volume = 1, offset = 0 s }.
 * → { stop(fade = 0.06), ended }. The room, the weather, the machines and the score step back while it lasts.
 */
export function playVoice(buffer, opts = {}) {
  const o = opts || {};
  if (!buffer || !canPlay(S.__speech)) return OVER;
  const E = A;
  let p, v;
  try { p = new Patch(E, E.ctx.currentTime + 0.015); v = speechInto(E, p, buffer, o); } catch (err) { warnOnce(`speech failed: ${err && err.message}`); if (p) p.dispose(); return OVER; }
  let over;
  const ended = new Promise((res) => { over = res; });
  let on = true;
  const end = () => { if (!on) return; on = false; E.voices.delete(v); speechOn(E, false, v.faint); over(); };
  p.onDone = end;
  speechOn(E, true, v.faint);
  p.finish(Math.max(0.05, buffer.duration - (o.offset || 0)) + 0.05, v.nodes);
  v.speech = true;
  E.voices.add(v);
  return { ended, stop(fade = 0.06) { if (p.dead || !on) return; fadeKill(E, v, fade); setTimeout(end, fade * 1000 + 40); } };
}
/** Someone draws breath where a line should have been. */
export function playVoiceBreath({ mode = 'near', pos = null } = {}) {
  return play(chance(0.6) ? 'breath_out' : 'breath_in', { pos: pos || undefined, volume: mode === 'near' ? 0.9 : 0.6, occlude: false });
}

const decoders = new Map();
/** ArrayBuffer → Promise<AudioBuffer | null>. Works before the first gesture, resamples to `rate`, never rejects. */
export function decode(bytes, { rate = 44100 } = {}) {
  return new Promise((res) => {
    try {
      const O = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      let c = decoders.get(rate);
      if (!c) { try { c = new O(1, 1, rate); } catch (err) { c = new O(1, 1, 44100); } decoders.set(rate, c); }
      const p = c.decodeAudioData(bytes, res, () => res(null));
      if (p && p.catch) p.catch(() => res(null));
    } catch (err) { res(null); }
  });
}

// Who is walking. You: rubber soles, close and nearly dry. Dani: the same shoes, quicker. A friend: lighter still.
// Gideon: leather, slow, all his weight on one side. Edie and the other patients: slippers that never leave the floor.
const FEET = {
  player: { walk: ['st_soft', 1, 1], run: ['st_run', 1, 1], rubber: true, wet: 0.16, cloth: 0.13 },
  dani: { walk: ['st_soft', 1.35, 1.08], run: ['st_run', 1.3, 1.06], rubber: true, wet: 0.35 },
  peer: { walk: ['st_soft', 0.95, 1.03], run: ['st_run', 0.9, 1.02], rubber: true, wet: 0.32, cloth: 0.08 },
  starter: { walk: ['st_soft', 0.9, 0.95], run: ['st_run', 0.9, 0.98], rubber: true, wet: 0.35 },
  gideon: { walk: ['st_leather', 1.15, 0.93], run: ['st_leather', 1.25, 1.02], wet: 0.5, reach: 60, carry: 0.75 },
  edie: { walk: ['st_slip', 0.9, 1], run: ['st_slip', 1.1, 1.1], wet: 0.3, reach: 32 },
};
const PATIENTS = new Set(['edie', 'pym', 'okoro', 'aggie', 'unknown', 'fake_aggie']);
const TILED = new Set(['sluice', 'bathroom', 'mortuary', 'kitchen', 'treatment_room']);

function surfaceUnder(x, z) {
  try { const s = G.blood && G.blood.surfaceAt && G.blood.surfaceAt(x, z); if (s) return s; } catch (err) { /* dry */ }
  try { if (G.level && G.level.surfaceAt) { const s = G.level.surfaceAt(x, z); if (s) return s; } } catch (err) { /* unknown */ }
  const r = roomIdAt(x, z);
  return !r ? 'lino' : TILED.has(r) ? 'tile' : r === 'b_corridor' ? 'concrete' : r === 'lift_car' || r === 'b_lift_car' ? 'metal' : 'lino';
}
/** Floor: a filter on the shoe, and what the shoe picks up. Returns the node the shoe plays into. */
function floorUnder(p, surface) {
  if (surface === 'tile') return tie(p, p.bq('highshelf', 2600, 0, 3.5), p.bq('peaking', 260, 0.8, -2.5));
  if (surface === 'carpet') return tie(p, p.bq('lowpass', 1300, 0), p.gain(0.8));
  if (surface === 'concrete') return tie(p, p.bq('peaking', 240, 0.8, 3), p.bq('lowpass', 6500, 0));
  if (surface === 'metal') return tie(p, p.bq('peaking', 420, 1.4, 4));
  if (surface === 'lino_old') return tie(p, p.bq('peaking', 180, 0.8, 3));
  return p.out;
}
function tie(p, ...n) { chain(...n, p.out); return n[0]; }

function stepInto(p, who, { surface = 'lino', foot = null, gait = 'walk', rate: hurry = 1 }) {
  const w = FEET[who] || FEET.dani, drag = gait === 'drag', wetFloor = surface === 'blood' || surface === 'water';
  const s = drag ? ['st_drag', 0.9, 1] : gait === 'shuffle' ? FEET.edie.walk : gait === 'run' ? w.run : w.walk;
  const it = layersFor(s[0]);
  if (!it) return 0;
  const dest = floorUnder(p, surface);
  let v = s[1], rate = s[2] * clamp(hurry || 1, 0.8, 1.25);
  // a limp: the good leg lands with all of him, the bad one is put down quickly
  if (gait === 'limp') { if (foot === 'L') { v *= 0.5; rate *= 1.07; } else v *= 1.1; }
  if (wetFloor) v *= 0.7;
  let d = take(p, bank.get(it[0][0]), { v, rate, dest });
  const add = (n, vol, at = 0, r = 1) => { const b = bank.get(n); if (b && !b.buf) fetchNow(b); if (b && b.buf) d = Math.max(d, take(p, b, { v: vol, at, rate: r, dest })); };
  if (wetFloor) add('st_wet', surface === 'blood' ? 1 : 0.8);
  if (surface === 'metal') add('st_metal', 0.6);
  if (surface === 'lino_old' && chance(0.06)) add('wood_creak', 0.12, 0.05);
  if (w.rubber && !drag && (surface === 'lino' || surface === 'tile') && chance(gait === 'run' ? 0.12 : 0.05)) add('st_squeak', 0.3, 0.02);
  if (w.cloth) add('cloth', w.cloth * (gait === 'run' ? 2 : 1) * rnd(0.6, 1.2), rnd(0, 0.06), 1.1);
  return d;
}

/**
 * One footstep. who: player | dani | gideon | edie | peer | starter (anyone else is a member of staff; patients wear slippers).
 * opts { pos, surface (default: asked from the floor), foot 'L' | 'R', gait walk | run | limp | shuffle | drag, volume }.
 */
export function step(who, opts = {}) {
  try { return stepNow(who, opts || NO_OPTS); } catch (err) { warnOnce(`step failed: ${err && err.message}`); return NULL_HANDLE; }
}
function stepNow(who, o) {
  if (!canPlay(S.st_soft)) return NULL_HANDLE;
  const id = FEET[who] ? who : PATIENTS.has(who) ? 'edie' : 'dani', w = FEET[id], own = id === 'player';
  const pos = own ? null : o.pos;
  const at = o.pos || listener, drag = o.gait === 'drag';
  const d = S[drag ? 'st_drag' : (w.walk[0])];
  if (pos) { spatialise(A, pos, w.reach || 45, false, false, 0); if (SP.d >= (w.reach || 45)) return NULL_HANDLE; }
  const first = bank.get(drag ? 'st_drag' : o.gait === 'run' ? w.run[0] : w.walk[0]);
  if (!first || !layersFor(first.name)) return play(drag ? 'cloth' : own ? (o.gait === 'run' ? 'step_run' : 'step_tile') : 'step_npc', { pos: pos || undefined, volume: o.volume });
  const E = A, p = new Patch(E, E.ctx.currentTime + 0.004);
  const surface = o.surface || surfaceUnder(at.x, at.z);
  const dur = stepInto(p, id, { ...o, surface });
  let tail;
  if (own && o.foot) tail = chain(p.out, p.pan(o.foot === 'L' ? -0.09 : 0.09));
  return launch(E, p, recDef(d), { pos: pos || undefined, volume: (o.volume ?? 1), wet: w.wet * (surface === 'tile' ? 1.3 : surface === 'carpet' ? 0.4 : 1), maxDist: w.reach || 45, carry: w.carry ?? 0.5, tail, body: own }, dur);
}

/* ---- the score's set pieces ---- */

const live = new Set();                         // cues that are playing (or waiting for the first gesture)
/** A set piece of the score can be heard. */
export function cueOn() { for (const c of live) if (c.v && !c.stopped) return true; return false; }
/**
 * A piece of the score, or any recording, outside the world: { volume = 1, fade = 0 s (in) } → { stop(fade = 0), done }.
 * title, chase_a, chase_b loop. stop(0) cuts dead. Unknown or not loaded: silent, `done` resolves (a loop waits for its file).
 */
export function cue(name, opts = {}) {
  const { volume = 1, fade = 0 } = opts || {};
  const it = bank.get(name);
  let over;
  const done = new Promise((res) => { over = res; });
  const c = { name, stopped: false, v: null, loop: !!(it && it.loop) };
  const end = () => { if (c.over) return; c.over = true; live.delete(c); if (c.counted && A) { c.counted = false; A.moods.real.cues--; } if (c.v) gaveWay(); over(); };
  const api = { done, stop(f = 0) {
    if (c.stopped) return;
    c.stopped = true;
    if (c.v && A) {
      const now = A.ctx.currentTime, g = c.v.g.gain;
      g.cancelScheduledValues(now);
      if (f > 0.02) { g.setTargetAtTime(0, now, f / 4); c.v.p.kill(now + f + 0.05); } else { g.setTargetAtTime(0, now, 0.002); c.v.p.kill(now + 0.03); }
    }
    end();
  } };
  c.api = api;
  if (!it) { warnOnce(`unknown cue "${name}"`); end(); return api; }
  c.begin = () => {
    if (c.stopped || c.v || !A || softSuspended || !it.buf) return;
    const E = A, p = new Patch(E, E.ctx.currentTime + 0.01), g = p.gain(fade > 0 ? 0 : volume);
    const d = it.loop ? (bed(p, it, { phase: 0 }), Infinity) : take(p, it, { plain: true });
    if (fade > 0) g.gain.setTargetAtTime(volume, p.t0, fade / 3);
    chain(p.out, g, E.cues); p.extra.push(g);
    p.onDone = end;
    if (!it.loop) p.finish(d + 0.05);
    c.v = { p, g };
    c.counted = true; E.moods.real.cues++; gaveWay();
    if (HARD.has(name)) dip(E, 0.5, 0.5);
  };
  live.add(c);
  if (it.buf && A) c.begin();
  else if (it.raw || it.loop) loadSample(it, null, 4).then((ok) => ok && wake(it)).then((ok) => { if (ok) c.begin(); else api.stop(); });
  else { fetchNow(it); c.stopped = true; end(); }
  return api;
}

/* ---- the menu has its own music: it is loaded when the menu shows and stops when you clock in ---- */
let title = null;
function titleMusic(on) {
  const it = bank.get('title');
  if (!it) return;
  if (on) { if (!title && !(G.assets && G.assets.saver)) title = cue('title', { volume: 1, fade: 2.5 }); return; }
  if (title) { title.stop(1.6); title = null; }
  if (it.buf) setTimeout(() => { if (!title) { it.buf = null; it.raw = null; it.state = 'idle'; } }, 2000);
}
