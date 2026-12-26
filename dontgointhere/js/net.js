// net.js — playing together (the "ward", 2-4 players): the transport, the lobby, the roster and the avatar stream.
//
// Model (CONTRACT3 "Duo", widened by CONTRACT5 "the ward"): each browser runs the whole game; a few small messages
// keep them together; the host decides. This file only moves messages. It knows nothing about the story;
// js/remote.js (sync) builds the shared game on top of it. In solo everything here is inert: send() is a no-op,
// G.players = [the local player].
//
// EXPORTS
//   initNet(opts?) → net (also G.net)          opts: { transport: 'mqtt' | 'local' } (default from ?net=, else mqtt)
//   connectUi({ startNight, loadSave, clearSave })   wires the HUD duo panel (ui duo:* actions) to the net (main.js)
//   VERSION  the protocol/game version sent in the handshake       MAX_PLAYERS = 4
//   SLOTS    [{ color, tunic, cast }] by slot (0 = the host at the start)
//   F        field descriptors for net.define()                   cleanCode(v)
//
// THE NET OBJECT
//   net.mode        'solo' | 'host' | 'guest'        (host/guest from host()/join() until leave() or the ward ends)
//   net.phase       'idle' | 'opening' | 'hosting' | 'joining' | 'lobby' | 'playing'
//   net.size        players on the ward including me (1 in solo / a host still alone)
//   net.me          { id, name, slot, color }
//   net.peers       [{ id, name, slot, color, host }] everyone but me, in slot order (a new array on every change)
//   net.hostId      the host's id | null              net.epoch   the roster epoch (+1 on every host migration)
//   net.peerById(id) → peer | null                    net.viewOf(id) → the G.players view | null
//   net.roster      [{ id, name, slot, color, host, you }] everyone incl. me, slot order (for the lobby panel)
//   net.code        'BCDF' | null                      net.started  true once the night has been started together
//   net.latency     round trip to net.peer, ms, smoothed (ping every 2 s; 0 until measured)
//   net.transport   'mqtt' | 'local'                   net.stats    counters, bytes, links
//   net.migrating   null | { prev, at, order }         (a guest between the host's loss and the new host's roster)
//   COMPAT (old single-partner code; do not use in new code):
//   net.duo         co-op active (≥ 1 peer): the guard everywhere, now means 2-4
//   net.connected   same as duo          net.isHost / net.isGuest   (true only while duo)
//   net.peer        guest: the host; host: the lowest-slot guest       net.remote  = G.players[1] | null
//
//   net.host(name, { code }?) → Promise<code>   open a ward and wait for people ('peer:joined'). Rejects Error(msg).
//   net.join(code, name) → Promise<bool>        true once the host welcomed us; false = no ward answered that code
//                                               in 12 s. Rejects Error(message) for transport failure / refusal.
//   net.leave(reason?)                          say bye, close the transport, back to solo. Safe to call any time.
//   net.send(type, data) → bool                 broadcast to every peer (false / no-op unless duo). ≤ 1 KB.
//   net.sendTo(id, type, data) → bool           addressed to one peer (others ignore it).
//   net.on(type, fn) → off                      fn(data, meta) for messages; meta = { from, n, t, at, to }.
//                                               net.peerById(meta.from) → the sender's name / slot.
//                                               Internal events on the same bus (no meta), also on
//                                               events.on('net', { type, … }):
//                                                 'peer:joined' { peer }
//                                                 'peer:left' { peer, reason: 'bye'|'lost'|'timeout'|'dropped'|'self',
//                                                               size, migrating? }
//                                                 'roster' { peers, hostId, epoch }
//                                                 'host:changed' { hostId, prev, me }
//                                                 'state' { mode, phase }    'latency' { ms, id }
//   net.define(type, schema)                    add / replace the validator of a message type (see SCHEMA below).
//   net.startNight(night, flags, { cont })      host: tell every guest to begin night n (resent until each acks;
//                                               a guest that never acks is dropped). Returns true; the caller
//                                               starts its own night. Guests: false.
//   net.update(dt)                              main loop: the 12 Hz avatar stream, interpolation, G.players.
//   net.avSource = () => av | null              what the local avatar stream sends (default reads G.player)
//
// MESSAGES ON THE WIRE: JSON { t: type, d: data, n: seq, id: senderId, to?: receiverId }, published on
//   dgit/v1/<code>/<senderId> (mqtt, QoS 0, two brokers at once, deduped by id + n) or posted on
//   BroadcastChannel('dgit-' + code) (?net=local). Every received message is size-checked, its type must have a
//   schema, every field is type-checked / clamped (positions to the level bounds), unknown fields are dropped.
//   Anything not from a current roster member is ignored, except hello / welcome / bye / roster. start, mark, clock,
//   npc, caught, scare are accepted only from net.hostId.
//
// G.players: [localView, ...remoteViews in slot order] refreshed every frame —
//   { local, id, name, slot, color, host, pos: Vector3, yaw, pitch, room, torch, hidden, seated, seat, anim, age? }
//   (localView.pos IS G.player.pos; a remote view is its player interpolated 120 ms behind real time and appears
//   after its first avatar frame).
//
// Timeouts: only the host times guests out (8 s in a night, 20 s in the lobby; every night start gives 30 s of
// grace; our own stalls are re-checked before blaming anyone). Guests never time each other out. A guest that has
// not heard the host for 10 s in a night (or got its bye / last will) starts a host migration: the lowest slot heard
// in the last 10 s takes over (epoch + 1); the others wait 5 s per candidate. In the lobby a silent / leaving host
// closes the ward. At 1 player the game goes on solo.

import { THREE, G, events, clamp } from './core.js';
import { CHARACTERS, EMOTES, tuneSeconds } from './emotedata.js';

export const VERSION = 'dgit-5';
export const MAX_PLAYERS = 4;
export const SLOTS = [                          // index = slot; colour for UI, tunic for the avatar (cast key)
  { color: '#9fe0b4', tunic: 0x9fcdab, cast: 'casey' },     // 0 mint (the host at start; = the duo partner look)
  { color: '#f2c46d', tunic: 0xd9963a, cast: 'casey_1' },   // 1 amber (tunics = cast.js casey_1..3 scrubs)
  { color: '#8fc3ff', tunic: 0x6a9cd8, cast: 'casey_2' },   // 2 sky
  { color: '#f29bc0', tunic: 0xd273a5, cast: 'casey_3' },   // 3 rose
];
const BROKERS = ['wss://broker.hivemq.com:8884/mqtt', 'wss://broker.emqx.io:8084/mqtt'];
const TOPIC = 'dgit/v1/';
const CODE_CHARS = 'BCDFGHJKLMNPQRSTVWXZ';     // no vowels (no words), no I/O/U/Y look-alikes
const MAX_BYTES = 1024;
const MAX_BYTES_BIG = 4096;                     // 'start' carries the story flags
const BIG_TYPES = new Set(['start']);
const OPEN_TYPES = new Set(['hello', 'welcome', 'bye', 'roster']);        // accepted from non-members
const HOST_ONLY = new Set(['start', 'mark', 'clock', 'npc', 'caught', 'scare']);   // only from net.hostId
const PING_EVERY = 2;                           // s
const PEER_TIMEOUT = 8;                         // s, host → a silent guest, during a night (CONTRACT3)
const LOBBY_TIMEOUT = 20;                       // s, in the lobby (a clean leave says bye at once anyway)
const HOST_SILENCE = 10;                        // s, guest → a silent host mid-night: migrate (longer on purpose)
const HEARD_RECENT = 10;                        // s, who counts as alive when choosing the successor
const MIGRATE_STEP = 5;                         // s each successor gets to announce itself
const ROSTER_EVERY = 5;                         // s, the host repeats the roster
const LINK_DOWN_MAX = 20;                       // s with every broker link down before we call ourselves gone
const START_GRACE = 30;                         // s without timeouts after a night starts (slow phones compile the night)
const ACK_DEADLINE = 10;                        // s for a guest to ack a start (extended while it is still heard, ≤ 30)
const JOIN_TIMEOUT = 12;                        // s without a welcome → join() resolves false
const OPEN_TIMEOUT = 9;                         // s for the first broker to connect
const AV_HZ = 12;
const AV_IDLE_HZ = 4;                           // an avatar that has not changed is repeated this often
const AV_DELAY = 0.12;                          // s of interpolation buffer
const MSG_WEB_ONLY = 'Playing together needs the website version of the game.';
const MSG_OFFLINE = 'You seem to be offline. Playing together needs the internet.';
// WebSocket works here but no broker answered: a network that blocks them (school / work wifi), or the brokers are down
const MSG_NO_SERVERS = 'Couldn\u2019t reach the game servers. Check your connection, or try another network (school and work wifi often block them).';
const MSG_FULL = 'That ward is full. Four people are already on shift.';
const MSG_STARTED = 'That shift has already started. Ask the host to open a new ward.';
const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

/* ------------------------------------------------------------------ validation */

// Field descriptors. Each takes the raw value and returns the clean one, or throws BAD to reject the message.
const BAD = new Error('bad message');
const fail = () => { throw BAD; };
const CTRL_RE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;
const ID_RE = /^[A-Za-z0-9_.:\-\/#]{1,64}$/;
const opt = (f) => (v) => (v === undefined || v === null ? null : f(v));
const num = (lo, hi) => (v) => { if (typeof v !== 'number' || !Number.isFinite(v)) fail(); return clamp(v, lo, hi); };
const int = (lo, hi) => (v) => { if (typeof v !== 'number' || !Number.isFinite(v)) fail(); return clamp(Math.round(v), lo, hi); };
const bool = (v) => !!v;
const str = (max) => (v) => { if (typeof v !== 'string') fail(); return v.replace(CTRL_RE, '').slice(0, max); };
const id = (v) => { if (typeof v !== 'string' || !ID_RE.test(v)) fail(); return v; };
const name = (v) => { if (typeof v !== 'string') fail(); return v.replace(/[^A-Za-z0-9 ]+/g, '').replace(/\s{2,}/g, ' ').trim().slice(0, 12); };
const angle = (v) => { if (typeof v !== 'number' || !Number.isFinite(v)) fail(); let a = v % (Math.PI * 2); if (a > Math.PI) a -= Math.PI * 2; if (a < -Math.PI) a += Math.PI * 2; return a; };
/** World x / z, clamped to the level's walls (+1 m), or to ±200 m before the level exists. */
const coord = (axis) => (v) => {
  if (typeof v !== 'number' || !Number.isFinite(v)) fail();
  let b = null;
  try { b = G.world && G.world.bounds ? G.world.bounds() : null; } catch { b = null; }
  if (!b) return clamp(v, -200, 200);
  return axis === 'x' ? clamp(v, b.minX - 1, b.maxX + 1) : clamp(v, b.minZ - 1, b.maxZ + 1);
};
/** Story flags: a flat object of primitives, ≤ 200 keys. */
const flags = (v) => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) fail();
  const out = {};
  let k = 0;
  for (const key of Object.keys(v)) {
    if (++k > 200) break;
    if (!ID_RE.test(key) || key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    const x = v[key];
    if (typeof x === 'boolean' || x === null) out[key] = x;
    else if (typeof x === 'number' && Number.isFinite(x)) out[key] = x;
    else if (typeof x === 'string') out[key] = x.replace(CTRL_RE, '').slice(0, 64);
  }
  return out;
};
/** Any JSON value, depth ≤ 3, strings ≤ 64, arrays ≤ 16 — for loosely shaped extras (already size-limited). */
const json = (v, depth = 0) => {
  if (v === null || typeof v === 'boolean') return v;
  if (typeof v === 'number') { if (!Number.isFinite(v)) fail(); return v; }
  if (typeof v === 'string') return v.replace(CTRL_RE, '').slice(0, 64);
  if (depth >= 3) fail();
  if (Array.isArray(v)) return v.slice(0, 16).map((x) => json(x, depth + 1));
  if (typeof v === 'object') {
    const out = {};
    for (const key of Object.keys(v).slice(0, 24)) {
      if (!ID_RE.test(key) || key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      out[key] = json(v[key], depth + 1);
    }
    return out;
  }
  return fail();
};
/** Who somebody plays as (emotedata.js); anything unknown is Casey. */
const chOf = (v) => (CHARACTERS.includes(v) ? v : 'casey');
const strOrInt = (v) => (typeof v === 'number' ? int(-99, 999)(v) : str(24)(v));
/** The roster list: 1-4 × { id, name, s: slot }, ids and slots unique. */
const rosterList = (v) => {
  if (!Array.isArray(v) || v.length < 1 || v.length > MAX_PLAYERS) fail();
  const ids = new Set(), slots = new Set();
  return v.map((x) => {
    if (!x || typeof x !== 'object' || Array.isArray(x)) fail();
    const o = { id: id(x.id), name: name(x.name) || 'Birdie', s: int(0, MAX_PLAYERS - 1)(x.s), ch: chOf(x.ch) };
    if (ids.has(o.id) || slots.has(o.s)) fail();
    ids.add(o.id); slots.add(o.s);
    return o;
  });
};
const epochOf = int(0, 1e6);
const rosterObj = (v) => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) fail();
  return { e: epochOf(v.e), h: id(v.h), l: rosterList(v.l) };
};

/** The descriptor helpers, for net.define(). */
export const F = { opt, num, int, bool, str, id, name, angle, x: coord('x'), z: coord('z'), flags, json, strOrInt };

// A schema = { field: descriptor }. Fields left out of the message are passed as undefined to the descriptor
// (so a non-opt descriptor rejects a message missing that field). Fields not in the schema are dropped.
const SCHEMA = {
  // lobby / link
  hello:   { name, v: str(16), game: opt(str(16)), ch: opt(str(12)) },
  look:    { ch: str(12) },                                      // to the host, in the lobby: somebody else's body, please
  welcome: { name, v: str(16), started: opt(bool), slot: opt(int(0, MAX_PLAYERS - 1)), roster: opt(rosterObj) },
  bye:     { reason: opt(str(16)) },
  roster:  { e: epochOf, h: id, l: rosterList },
  ping:    { k: num(0, 1e12) },
  pong:    { k: num(0, 1e12) },
  ack:     { k: int(0, 1e9) },
  start:   { night: int(1, 5), flags: opt(flags), k: int(0, 1e9), cont: opt(bool) },
  // the avatar, 12 Hz (false / null fields are left out on the wire)
  av:      { x: coord('x'), z: coord('z'), yaw: angle, pitch: num(-1.6, 1.6), torch: bool, anim: opt(str(12)),
             room: opt(id), seat: opt(id), hidden: opt(bool),
             ch: opt(str(12)), em: opt(int(0, EMOTES.length)), et: opt(int(0, 999)) },      // who, which emote (index + 1), its age in tenths of a second
  // the shared game (CONTRACT3 table; js/remote.js may net.define() richer shapes)
  use:     { id, extra: opt(json) },
  door:    { id, action: str(12) },
  mark:    { label: id, i: opt(int(0, 99999)), t: opt(num(0, 1e7)) },
  clock:   { h: opt(int(0, 47)), m: opt(num(0, 3000)), t: opt(num(0, 1e7)) },
  dread:   { v: num(0, 1) },
  npc:     { id, x: coord('x'), z: coord('z'), yaw: angle, anim: opt(str(16)), state: opt(str(16)) },
  caught:  { who: id, final: bool },
  ending:  { id, variant: opt(strOrInt), by: opt(id) },
  fx:      { k: str(12), x: opt(coord('x')), y: opt(num(-2, 6)), z: opt(coord('z')), e: opt(str(16)) },
  pause:   { on: opt(bool) },
  scare:   { id, target: id, seed: int(0, 4294967295) },
};

function validate(type, data) {
  const sch = SCHEMA[type];
  if (!sch) return null;
  if (data === undefined || data === null) data = {};
  if (typeof data !== 'object' || Array.isArray(data)) return null;
  const out = {};
  try {
    for (const k of Object.keys(sch)) out[k] = sch[k](data[k]);
  } catch { return null; }
  return out;
}

/* ------------------------------------------------------------------ helpers */

const nowS = () => performance.now() / 1000;
function randId(n = 10) {
  const a = 'abcdefghijkmnpqrstuvwxyz23456789';
  let s = '';
  const bytes = (globalThis.crypto && crypto.getRandomValues) ? crypto.getRandomValues(new Uint8Array(n)) : null;
  for (let i = 0; i < n; i++) s += a[(bytes ? bytes[i] : Math.floor(Math.random() * 256)) % a.length];
  return s;
}
function newCode() {
  let c = '';
  const bytes = (globalThis.crypto && crypto.getRandomValues) ? crypto.getRandomValues(new Uint8Array(4)) : null;
  for (let i = 0; i < 4; i++) c += CODE_CHARS[(bytes ? bytes[i] : Math.floor(Math.random() * 256)) % CODE_CHARS.length];
  return c;
}
export function cleanCode(v) { return String(v == null ? '' : v).toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4); }
const cleanName = (v) => { try { return name(String(v == null ? '' : v)); } catch { return ''; } };
const byteLen = (s) => (typeof TextEncoder === 'function' ? new TextEncoder().encode(s).length : s.length * 3);
const colorOf = (slot) => (SLOTS[slot] || SLOTS[0]).color;

/* ------------------------------------------------------------------ transports */

// A transport: { name, open() → Promise (resolves once it can send; rejects Error(player message)),
//                send(string), close(byeString), onMessage = fn(string, topicSuffix), links() }

function localTransport(code, me) {
  let bc = null;
  const t = {
    name: 'local',
    onMessage: null,
    async open() {
      if (typeof BroadcastChannel !== 'function') throw new Error(MSG_WEB_ONLY);
      bc = new BroadcastChannel('dgit-' + code);
      bc.onmessage = (e) => {
        const m = e && e.data;
        if (m && typeof m.s === 'string' && typeof m.from === 'string' && t.onMessage) t.onMessage(m.s, m.from);
      };
    },
    send(s) { if (bc) { try { bc.postMessage({ s, from: me }); } catch { /* closed */ } } },
    close(bye) {
      if (!bc) return;
      if (bye) t.send(bye);
      try { bc.close(); } catch { /* ignore */ }
      bc = null;
    },
    links: () => [{ url: 'BroadcastChannel dgit-' + code, up: !!bc }],
  };
  return t;
}

let mqttLib = null;
/** Load vendor/mqtt.min.js once (a classic UMD script: it defines the global `mqtt`). */
function loadMqtt() {
  if (mqttLib) return mqttLib;
  mqttLib = new Promise((resolve, reject) => {
    const have = () => {
      const m = window.mqtt;
      const connect = m && (typeof m.connect === 'function' ? m.connect : m.default && typeof m.default.connect === 'function' ? m.default.connect : null);
      return connect ? (url, o) => connect.call(m.default && m.default.connect === connect ? m.default : m, url, o) : null;
    };
    const ready = have();
    if (ready) { resolve(ready); return; }
    const s = document.createElement('script');
    s.src = new URL('../vendor/mqtt.min.js', import.meta.url).href;
    s.async = true;
    s.onload = () => { const c = have(); if (c) resolve(c); else reject(new Error(MSG_WEB_ONLY)); };
    s.onerror = () => reject(new Error(offline() ? MSG_OFFLINE : MSG_WEB_ONLY));
    document.head.appendChild(s);
  });
  mqttLib.catch(() => { mqttLib = null; });           // allow a retry after a failed load
  return mqttLib;
}

function mqttTransport(code, me, willPayload) {
  const base = TOPIC + code + '/';
  const clients = [];
  let closed = false;
  const t = {
    name: 'mqtt',
    onMessage: null,
    open() {
      return new Promise((resolve, reject) => {
        if (typeof WebSocket !== 'function') { reject(new Error(MSG_WEB_ONLY)); return; }
        loadMqtt().then((connect) => {
          if (closed) { reject(new Error('closed')); return; }
          let done = false, failed = 0;
          // A sandboxed preview blocks the sockets by policy (CSP connect-src → a securitypolicyviolation event, or a
          // SecurityError from the WebSocket constructor): that copy can never play together → MSG_WEB_ONLY.
          // Otherwise the brokers simply did not answer (offline, or a network that blocks them) → say so instead.
          let blocked = false;
          const blockedUrls = new Set();
          const onCsp = (e) => {
            if (!e || !(/^wss?:/i.test(String(e.blockedURI || '')) || /connect-src/i.test(String(e.effectiveDirective || '')))) return;
            blocked = true;
            blockedUrls.add(String(e.blockedURI || ''));
            // every broker refused by the policy: no point waiting out the timer
            if (BROKERS.every((u) => [...blockedUrls].some((b) => b && u.startsWith(b.replace(/\/+$/, ''))))) { clearTimeout(timer); giveUp('every broker blocked'); }
          };
          try { document.addEventListener('securitypolicyviolation', onCsp); } catch { /* ignore */ }
          const unCsp = () => { try { document.removeEventListener('securitypolicyviolation', onCsp); } catch { /* ignore */ } };
          const giveUp = (why) => {
            if (done) return;
            done = true;
            unCsp();
            t.close(null);
            reject(new Error(offline() ? MSG_OFFLINE : blocked ? MSG_WEB_ONLY : MSG_NO_SERVERS));
            if (why) console.warn('[net] mqtt:', why + (blocked ? ' (blocked by the page policy)' : ''));
          };
          const timer = setTimeout(() => giveUp('no broker reachable in ' + OPEN_TIMEOUT + ' s'), OPEN_TIMEOUT * 1000);
          BROKERS.forEach((url, i) => {
            let c;
            try {
              c = connect(url, {
                clientId: 'dgit_' + me + '_' + i,
                clean: true,
                keepalive: 20,
                connectTimeout: 7000,
                reconnectPeriod: 2500,
                protocolVersion: 4,
                will: { topic: base + me, payload: willPayload, qos: 0, retain: false },
              });
            } catch (err) {
              if (err && err.name === 'SecurityError') blocked = true;
              if (++failed >= BROKERS.length) { clearTimeout(timer); giveUp(err && err.message); }
              return;
            }
            const link = { url, c, up: false };
            clients.push(link);
            c.on('connect', () => {
              c.subscribe(base + '+', { qos: 0 }, (err) => {
                if (err) return;
                link.up = true;
                if (!done) { done = true; unCsp(); clearTimeout(timer); resolve(); }
              });
            });
            c.on('close', () => { link.up = false; });
            c.on('offline', () => { link.up = false; });
            c.on('error', () => { /* mqtt.js reconnects by itself */ });
            c.on('message', (topic, buf) => {
              if (closed || !t.onMessage || !buf || buf.length > MAX_BYTES_BIG + 64) return;
              if (typeof topic !== 'string' || !topic.startsWith(base)) return;
              let s;
              try { s = typeof buf === 'string' ? buf : buf.toString(); } catch { return; }
              t.onMessage(s, topic.slice(base.length));
            });
          });
        }, (err) => reject(err));
      });
    },
    send(s) {
      for (const l of clients) {
        if (l.up && l.c.connected) { try { l.c.publish(base + me, s, { qos: 0, retain: false }); } catch { /* ignore */ } }
      }
    },
    close(bye) {
      if (closed) return;
      closed = true;
      for (const l of clients) {
        try {
          if (bye && l.c.connected) l.c.publish(base + me, bye, { qos: 0, retain: false });
          l.c.end(false);
        } catch { /* ignore */ }
        l.up = false;
      }
    },
    links: () => clients.map((l) => ({ url: l.url, up: !!(l.up && l.c.connected) })),
  };
  return t;
}

/* ------------------------------------------------------------------ the net */

const qs = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();

export function initNet(opts = {}) {
  if (G.net && G.net.__isNet) return G.net;
  const handlers = new Map();
  const myId = randId(10);
  let transportKind = opts.transport || (qs.get('net') === 'local' ? 'local' : 'mqtt');

  let tr = null;                // the open transport
  let seq = 0;
  let lastPing = 0;
  let joinWait = null;          // { resolve, reject, timer, helloTimer }
  let pendingStart = null;      // host: { k, payload, tries, timer, at, waiting: Set<id> }
  let appliedStart = -1;        // guest: the last start key applied
  const seen = new Map();       // senderId → { set: Set<n>, order: [] }
  let avAcc = 0, lastAvSent = null, lastAvAt = -1;
  let tick = null;
  let confirming = false;       // a silence was seen; re-checked once queued messages have been handled
  let graceUntil = 0;           // no timeout before this (a night is loading on one of the machines)
  /** Everyone on the ward but me: id → { id, name, slot, lastHeard, latency, avBuf, lastAvN, view } */
  const members = new Map();
  let rosterN = -1;             // the sequence number of the last roster accepted from the current host
  let lastRosterSent = 0;
  let burstUntil = 0, lastBurst = 0;    // a new host repeats its roster every 1 s for 5 s
  let lastHostMark = null;      // guest: the newest mark the host sent (re-sent by a new host after a migration)
  let markSinceTakeover = false;
  let uiHook = null;            // connectUi's notifier (kind, info)
  let rosterSig = '';           // the last roster emitted as an event
  let lastBeat = 0;             // nowS() of the last heartbeat (a long gap = we were frozen ourselves)
  let downSince = 0;            // every link of our transport down since (mqtt reconnecting)
  let askedName = '';           // the name this guest asked for (before the host's dedupe), for a rejoin
  let rejoining = false;        // a guest dropped from the lobby is knocking again

  const localView = { local: true, id: myId, name: '', slot: 0, color: colorOf(0), host: false, pos: null, yaw: 0, pitch: 0, room: null, torch: false, hidden: false, seated: false, seat: null, anim: 'idle', ch: 'casey', em: 0, emT0: 0 };

  const net = {
    __isNet: true,
    mode: 'solo',
    phase: 'idle',
    connected: false,
    me: { id: myId, name: '', slot: 0, color: colorOf(0), ch: 'casey' },
    peer: null,
    peers: [],
    hostId: null,
    epoch: 0,
    code: null,
    latency: 0,
    started: false,
    remote: null,
    migrating: null,
    stats: { sent: 0, recv: 0, dup: 0, bad: 0, dropped: 0, bytesSent: 0, bytesRecv: 0, byType: {}, links: [] },
    avSource: defaultAv,
    get transport() { return transportKind; },
    set transport(v) { if (!tr && (v === 'local' || v === 'mqtt')) transportKind = v; },
    get duo() { return net.connected && members.size > 0; },
    get isHost() { return net.duo && net.mode === 'host'; },
    get isGuest() { return net.duo && net.mode === 'guest'; },
    get size() { return net.mode === 'solo' ? 1 : 1 + members.size; },
    get roster() {
      const l = [{ id: myId, name: net.me.name, slot: net.me.slot, color: colorOf(net.me.slot), ch: net.me.ch, host: net.hostId === myId, you: true }];
      for (const p of net.peers) l.push({ id: p.id, name: p.name, slot: p.slot, color: p.color, ch: p.ch, host: p.host, you: false });
      return l.sort((a, b) => a.slot - b.slot);
    },
    peerById(pid) { return net.peers.find((p) => p.id === pid) || null; },
    viewOf(pid) {
      if (pid === myId) return localView.pos ? localView : null;
      const m = members.get(pid);
      return m && m.avBuf.length ? m.view : null;
    },

    on(type, fn) {
      let set = handlers.get(type);
      if (!set) handlers.set(type, (set = new Set()));
      set.add(fn);
      return () => set.delete(fn);
    },
    define(type, schema) {
      if (typeof type !== 'string' || !/^[a-z][a-z0-9_:]{0,23}$/i.test(type) || !schema || typeof schema !== 'object') return false;
      SCHEMA[type] = schema;
      return true;
    },

    send(type, data = {}) {
      if (!net.duo || !tr) return false;
      if (type === 'mark') markSinceTakeover = true;
      return raw(type, data, null);
    },
    sendTo(pid, type, data = {}) {
      if (!net.duo || !tr || !members.has(pid)) return false;
      return raw(type, data, pid);
    },

    host(nm, o = {}) {
      return new Promise((resolve, reject) => {
        net.leave('restart');
        net.me.name = cleanName(nm) || 'Birdie';
        net.me.ch = myCh();
        const code = cleanCode(o.code).length === 4 ? cleanCode(o.code) : newCode();
        net.code = code;
        net.mode = 'host';
        net.hostId = myId;
        net.epoch = 1;
        setSlot(0);
        setPhase('opening');
        openTransport(code).then(() => {
          if (net.mode !== 'host' || net.code !== code) { reject(new Error('cancelled')); return; }
          setPhase('hosting');
          resolve(code);
        }, (err) => { reset(); reject(err); });
      });
    },

    join(code, nm) {
      return new Promise((resolve, reject) => {
        net.leave('restart');
        code = cleanCode(code);
        if (code.length !== 4) { reject(new Error('A ward code is four letters.')); return; }
        net.me.name = cleanName(nm) || 'Birdie';
        askedName = net.me.name;
        net.me.ch = myCh();
        net.code = code;
        net.mode = 'guest';
        setPhase('opening');
        openTransport(code).then(() => {
          if (net.mode !== 'guest' || net.code !== code) { reject(new Error('cancelled')); return; }
          setPhase('joining');
          const hello = () => raw('hello', { name: net.me.name, v: VERSION, game: G.version || '', ch: net.me.ch }, null);
          hello();
          joinWait = {
            resolve, reject,
            helloTimer: setInterval(hello, 1000),
            timer: setTimeout(() => { const w = joinWait; endJoinWait(); reset('no-answer'); if (w) w.resolve(false); }, JOIN_TIMEOUT * 1000),
          };
        }, (err) => { reset(); reject(err); });
      });
    },

    /** The local player wants another body (whoscreen.js): the ward hears of it while it is still in the lobby. */
    look(ch) {
      net.me.ch = chOf(ch);
      if (net.mode === 'solo' || net.started || !tr) return;
      if (net.mode === 'host') { rosterChanged(); broadcastRoster(); } else if (net.hostId) raw('look', { ch: net.me.ch }, net.hostId);
    },

    leave(reason = 'leave') {
      if (!tr && net.mode === 'solo') return;
      const wasDuo = net.duo;
      const gone = [...net.peers];
      if (tr) {
        let bye = null;
        try { bye = envelope('bye', { reason: String(reason).slice(0, 16) }, null); } catch { bye = null; }
        tr.close(bye);
      }
      const w = joinWait;
      endJoinWait();
      reset();
      if (w) w.reject(new Error('cancelled'));
      if (wasDuo) for (const peer of gone) emitBoth('peer:left', { peer, reason: 'self', size: 1 });
    },

    startNight(night, fl = {}, o = {}) {
      if (!net.isHost) return false;
      const k = (Date.now() % 1e9) | 0;
      let clean = {};
      try { clean = flags(fl || {}); } catch { clean = {}; }         // primitives only, as the guests would keep them
      const payload = { night: clamp(night | 0, 1, 5), flags: clean, k, cont: !!o.cont };
      if (pendingStart) clearInterval(pendingStart.timer);
      const ps = pendingStart = { k, payload, tries: 1, timer: null, at: nowS(), waiting: new Set(members.keys()) };
      raw('start', payload, null);
      ps.timer = setInterval(() => startResend(ps), 1000);
      net.started = true;
      net.grace(START_GRACE);
      setPhase('playing');
      return true;
    },

    /** Do not time anyone out for the next `seconds` (they may be loading). Called on every night start. */
    grace(seconds = PEER_TIMEOUT) { graceUntil = Math.max(graceUntil, nowS() + clamp(+seconds || 0, 0, 30)); },

    update(dt) {
      heartbeat();
      // G.players: the local view always; one per remote player with avatar frames, in slot order
      const p = G.player;
      if (p) {
        localView.pos = p.pos;
        localView.yaw = facing(p); localView.pitch = p.pitch; localView.room = p.room || null;
        localView.torch = !!p.flashlight;
        localView.hidden = !!p.hidden; localView.seated = !!p.seated; localView.seat = seatId(p.seat);
        localView.anim = animOf(p);
        const em = myEmote(); localView.ch = myCh(); localView.em = em; localView.emT0 = em ? G.emotes.self.t0 : 0;
      }
      localView.name = net.me.name;
      localView.slot = net.me.slot; localView.color = net.me.color;
      localView.host = net.duo && net.hostId === myId;
      const list = G.players || (G.players = []);
      list.length = 0;
      if (localView.pos) list.push(localView);
      if (net.duo) {
        for (const pr of net.peers) {
          const m = members.get(pr.id);
          if (!m || !m.avBuf.length) continue;
          sample(m);
          list.push(m.view);
        }
      }
      net.remote = list.length > 1 ? list[1] : null;

      // the avatar stream (time never stops in duo: sent in every live state, paused included)
      if (net.duo && dt >= 0) {
        avAcc += Math.max(dt, 0);
        const fresh = latchEmote(nowS());
        if (fresh) avAcc = Math.max(avAcc, 1 / AV_HZ);      // an emote starts, changes or ends: now, not in 80 ms
        if (avAcc >= 1 / AV_HZ) {
          avAcc %= 1 / AV_HZ;
          let av = null;
          try { av = net.avSource ? net.avSource() : null; } catch (err) { av = null; }
          if (av) {
            const t = nowS();
            const same = lastAvSent && avSame(av, lastAvSent);
            if (!same || fresh || t - lastAvAt >= 1 / AV_IDLE_HZ - 0.01) {
              if (raw('av', compactAv(av), null)) { lastAvSent = av; lastAvAt = t; }
            }
          }
        }
      }
    },

    /** Debug: the dedupe / validation counters, links, the roster. */
    debug() {
      const t = nowS();
      const host = net.hostId && members.get(net.hostId);
      const first = net.peers.length ? members.get(net.peers[0].id) : null;
      return {
        mode: net.mode, phase: net.phase, code: net.code, me: { ...net.me }, peer: net.peer && { ...net.peer },
        hostId: net.hostId, epoch: net.epoch, size: net.size,
        peers: net.peers.map((pr) => { const m = members.get(pr.id); return { ...pr, heardAgo: m ? +(t - m.lastHeard).toFixed(2) : null, latency: m ? Math.round(m.latency) : 0, avBuffered: m ? m.avBuf.length : 0, age: m && m.avBuf.length ? +m.view.age.toFixed(2) : null }; }),
        transport: transportKind, duo: net.duo, latency: Math.round(net.latency), started: net.started,
        migrating: net.migrating && { prev: net.migrating.prev && net.migrating.prev.name, ago: +(t - net.migrating.at).toFixed(2), order: [...net.migrating.order] },
        heardAgo: (host || first) ? +Math.max(0, t - (host || first).lastHeard).toFixed(2) : null,
        avBuffered: first ? first.avBuf.length : 0,
        stats: { ...net.stats, byType: { ...net.stats.byType }, links: tr ? tr.links() : [] },
        log: [...wlog],
      };
    },
    /** Tests: validate a message as the receiver would. */
    validate,
    /** Tests: inject a raw wire string as if it had arrived from the transport. */
    _inject(s, from) { receive(s, from); },
    /** Tests: pretend every broker link is down (a phone that lost its connection). */
    _linksDown: false,
    /** Tests: end the start grace now (so a silence can be judged without waiting 30 s). */
    _ungrace() { graceUntil = 0; },
    /** Tests: stop sending anything (simulates a frozen / vanished player that still receives). */
    _mute: false,
    /** connectUi's notifier. */
    set _ui(fn) { uiHook = typeof fn === 'function' ? fn : null; },
  };

  function emit(type, data, meta) {
    const set = handlers.get(type);
    if (!set) return;
    for (const fn of [...set]) {
      try { fn(data, meta); } catch (err) { console.error('[net] handler ' + type, err); }
    }
  }
  /** A short ring log of what happened to the ward (debug().log; tests and bug reports). */
  const wlog = [];
  function note(what) { wlog.push(+nowS().toFixed(2) + ' ' + what); if (wlog.length > 60) wlog.shift(); }
  function emitBoth(type, data) {
    if (type !== 'roster') note(type + ' ' + ((data.peer && data.peer.name) || data.hostId || '') + (data.reason ? ' ' + data.reason : '') + (data.size ? ' size ' + data.size : ''));
    else note('roster e' + data.epoch + ' ' + data.peers.map((q) => q.name + '#' + q.slot).join(','));
    emit(type, data);
    try { events.emit('net', { type, ...data }); } catch (err) { console.error('[net] events ' + type, err); }
  }
  function ui(kind, info) { note('ui ' + kind); if (uiHook) { try { uiHook(kind, info); } catch (err) { console.warn('[net] ui ' + kind, err); } } }
  function setPhase(ph) {
    if (net.phase === ph) return;
    net.phase = ph;
    emit('state', { mode: net.mode, phase: ph });
    events.emit('net', { type: 'state', mode: net.mode, phase: ph });
  }
  function setSlot(s) { net.me.slot = s; net.me.color = colorOf(s); }

  function envelope(type, data, to) {
    const m = { t: type, d: data, n: ++seq, id: myId };
    if (to) m.to = to;
    return JSON.stringify(m);
  }
  function raw(type, data, to) {
    if (!tr || net._mute) return false;
    let s;
    try { s = envelope(type, data, to); } catch (err) { console.warn('[net] cannot encode', type, err); return false; }
    const len = byteLen(s);
    if (len > (BIG_TYPES.has(type) ? MAX_BYTES_BIG : MAX_BYTES)) {
      net.stats.dropped++;
      console.warn('[net] message too big, not sent:', type, len, 'bytes');
      return false;
    }
    tr.send(s);
    net.stats.sent++;
    net.stats.bytesSent += len;
    const bt = net.stats.byType[type] || (net.stats.byType[type] = { n: 0, bytes: 0, max: 0 });
    bt.n++; bt.bytes += len; if (len > bt.max) bt.max = len;
    return true;
  }

  function openTransport(code) {
    const will = JSON.stringify({ t: 'bye', d: { reason: 'lost' }, n: 0, id: myId });
    const t = transportKind === 'local' ? localTransport(code, myId) : mqttTransport(code, myId, will);
    tr = t;
    t.onMessage = (s, from) => { if (tr === t) receive(s, from); };
    if (!tick) tick = setInterval(heartbeat, 1000);      // keeps beating while the tab is in the background
    return t.open().then(() => { if (tr !== t) throw new Error('cancelled'); }, (err) => { if (tr === t) tr = null; throw err; });
  }

  function reset(why) {
    if (tr && why) { try { tr.close(envelope('bye', { reason: why }, null)); } catch { /* ignore */ } }
    tr = null;
    if (pendingStart) { clearInterval(pendingStart.timer); pendingStart = null; }
    if (tick) { clearInterval(tick); tick = null; }
    net.mode = 'solo';
    net.connected = false;
    members.clear();
    net.hostId = null;
    net.epoch = 0;
    rosterN = -1;
    burstUntil = 0;
    net.migrating = null;
    lastHostMark = null;
    rosterSig = '';
    downSince = 0; lastBeat = 0;
    rebuildPeers();
    setSlot(0);
    net.code = null;
    net.latency = 0;
    net.started = false;
    graceUntil = 0;
    net.remote = null;
    lastAvSent = null;
    appliedStart = -1;
    seen.clear();
    setPhase('idle');
  }
  function endJoinWait() {
    if (!joinWait) return;
    clearTimeout(joinWait.timer);
    clearInterval(joinWait.helloTimer);
    joinWait = null;
  }

  /* --- the roster */

  function newMember(mid, nm, slot) {
    const t = nowS();
    return {
      id: mid, name: nm || 'Birdie', slot, lastHeard: t, latency: 0, avBuf: [], lastAvN: -1,
      view: { local: false, id: mid, name: nm || 'Birdie', slot, color: colorOf(slot), host: false, pos: new THREE.Vector3(), yaw: 0, pitch: 0, room: null, torch: false, hidden: false, seated: false, seat: null, anim: 'idle', age: 0, ch: 'casey', em: 0, emT0: 0 },
      ch: 'casey', et: 0, off: 0,
    };
  }
  /** net.peers / net.peer / net.connected from the members (call after every change). */
  function rebuildPeers() {
    const list = [...members.values()].sort((a, b) => a.slot - b.slot).map((m) => {
      m.view.name = m.name; m.view.slot = m.slot; m.view.color = colorOf(m.slot); m.view.host = m.id === net.hostId;
      return { id: m.id, name: m.name, slot: m.slot, color: colorOf(m.slot), ch: m.ch, host: m.id === net.hostId };
    });
    net.peers = list;
    net.connected = list.length > 0 && net.mode !== 'solo';
    // compat: the guest's partner is the host; the host's is the lowest-slot guest (old toasts / code)
    net.peer = (net.mode === 'guest' && list.find((p) => p.host)) || list[0] || null;
    const pm = net.peer && members.get(net.peer.id);
    net.latency = pm ? pm.latency : 0;
  }
  function rosterPayload() {
    const l = [{ id: myId, name: net.me.name, s: net.me.slot, ch: net.me.ch }];
    for (const m of members.values()) l.push({ id: m.id, name: m.name, s: m.slot, ch: m.ch });
    l.sort((a, b) => a.s - b.s);
    return { e: net.epoch, h: myId, l };
  }
  function broadcastRoster() {
    if (net.mode !== 'host' || !tr) return;
    lastRosterSent = nowS();
    raw('roster', rosterPayload(), null);
  }
  function rosterChanged() {
    rebuildPeers();
    rosterEvent();
  }
  function freeSlot() {
    const used = new Set([net.me.slot, ...[...members.values()].map((m) => m.slot)]);
    for (let s = 1; s < MAX_PLAYERS; s++) if (!used.has(s)) return s;
    for (let s = 0; s < MAX_PLAYERS; s++) if (!used.has(s)) return s;
    return -1;
  }
  /** The host dedupes names: "Birdie", "Birdie 2", … (the base cut to 10 characters). */
  function uniqueName(nm, exceptId) {
    const want = nm || 'Birdie';
    const taken = new Set([String(net.me.name).toLowerCase()]);
    for (const m of members.values()) if (m.id !== exceptId) taken.add(String(m.name).toLowerCase());
    if (!taken.has(want.toLowerCase())) return want;
    const base = want.slice(0, 10).trim() || 'Birdie';
    for (let i = 2; i < 10; i++) { const c = base + ' ' + i; if (!taken.has(c.toLowerCase())) return c; }
    return base + ' ' + randId(1);
  }

  /**
   * A member is gone (bye, last will, timeout, dropped). The ward goes on while 2+ remain; a host alone in the
   * lobby keeps the code open; otherwise back to solo (the code is dead once the night started).
   */
  function removeMember(mid, reason, extra = {}) {
    const m = members.get(mid);
    if (!m) return;
    const peer = net.peerById(mid) || { id: mid, name: m.name, slot: m.slot, color: colorOf(m.slot), host: mid === net.hostId };
    members.delete(mid);
    seen.delete(mid);
    if (pendingStart) pendingStart.waiting.delete(mid);
    if (members.size === 0 && !(net.mode === 'host' && !net.started && tr)) {
      // the last one gone in a night (or the guest's host): solo
      const w = joinWait; endJoinWait();
      if (tr) { try { tr.close(null); } catch { /* ignore */ } }
      reset();
      if (w) w.resolve(false);
      emitBoth('peer:left', { peer, reason, size: 1, ...extra });
      return peer;
    }
    if (members.size === 0) { net.connected = false; lastAvSent = null; setPhase('hosting'); }
    rosterChanged();
    if (net.mode === 'host') broadcastRoster();
    emitBoth('peer:left', { peer, reason, size: net.size, ...extra });
    return peer;
  }

  /* --- receiving */

  function isDup(from, n) {
    if (!(n > 0)) return false;                 // the last will (n 0) is idempotent anyway
    let r = seen.get(from);
    if (!r) { r = { set: new Set(), order: [] }; seen.set(from, r); if (seen.size > 16) seen.delete(seen.keys().next().value); }
    if (r.set.has(n)) return true;
    r.set.add(n); r.order.push(n);
    if (r.order.length > 600) r.set.delete(r.order.shift());
    return false;
  }

  function receive(s, from) {
    if (typeof s !== 'string' || s.length > MAX_BYTES_BIG + 64) { net.stats.bad++; return; }
    let m;
    try { m = JSON.parse(s); } catch { net.stats.bad++; return; }
    if (!m || typeof m !== 'object' || typeof m.t !== 'string' || typeof m.id !== 'string' || !ID_RE.test(m.id)) { net.stats.bad++; return; }
    if (m.id === myId) return;                                       // our own echo
    if (from && from !== m.id) { net.stats.bad++; return; }          // topic / channel sender must match
    if (m.to != null && m.to !== myId) return;                       // for someone else on this code
    const n = typeof m.n === 'number' && Number.isFinite(m.n) ? m.n : -1;
    if (n < 0) { net.stats.bad++; return; }
    const len = byteLen(s);
    if (!BIG_TYPES.has(m.t) && len > MAX_BYTES + 64) { net.stats.bad++; return; }
    if (isDup(m.id, n)) { net.stats.dup++; return; }
    const d = validate(m.t, m.d);
    if (!d) { net.stats.bad++; return; }
    net.stats.recv++;
    net.stats.bytesRecv += len;
    const meta = { from: m.id, n, t: m.t, at: nowS(), to: m.to || null };
    const mem = members.get(m.id);
    if (mem) mem.lastHeard = meta.at;

    // --- the lobby and the roster (also from people not on the ward yet)
    if (OPEN_TYPES.has(m.t)) {
      if (m.t === 'hello') onHello(m.id, d);
      else if (m.t === 'welcome') onWelcome(m.id, d, n);
      else if (m.t === 'bye') onBye(m.id, d, meta);
      else onRoster(m.id, d, n);
      return;
    }

    // everything else only from a member; the host's own messages only from the host
    if (!mem) return;
    if (HOST_ONLY.has(m.t) && m.id !== net.hostId) return;
    switch (m.t) {
      case 'ping': raw('pong', { k: d.k }, m.id); return;
      case 'pong': {
        const rtt = clamp(performance.now() - d.k, 0, 30000);
        mem.latency = mem.latency ? mem.latency * 0.7 + rtt * 0.3 : rtt;
        mem.way = Math.min(rtt / 2, mem.way === undefined ? 1e9 : mem.way * 1.05 + 2);       // the shortest way lately: a busy moment on either side is not distance
        if (net.peer && net.peer.id === m.id) net.latency = mem.latency;
        emit('latency', { ms: mem.latency, id: m.id });
        return;
      }
      case 'ack':
        if (pendingStart && d.k === pendingStart.k) {
          pendingStart.waiting.delete(m.id);
          if (!pendingStart.waiting.size) { clearInterval(pendingStart.timer); pendingStart = null; }
        }
        emit('ack', d, meta);
        return;
      case 'start':
        if (!net.isGuest) return;
        raw('ack', { k: d.k }, m.id);
        if (d.k === appliedStart) return;                            // a resend we already obeyed
        appliedStart = d.k;
        net.started = true;
        net.grace(START_GRACE);
        setPhase('playing');
        emit('start', d, meta);
        return;
      case 'av':
        if (n <= mem.lastAvN) return;                                // out of order (two brokers): stale
        mem.lastAvN = n;
        // frames that arrive together (we were busy, or the network bunched them) are one moment: keep the newest only,
        // or the interpolation would play back seconds-old frames that merely arrived late
        if (mem.avBuf.length && meta.at - mem.avBuf[mem.avBuf.length - 1].at < 0.02) mem.avBuf[mem.avBuf.length - 1] = { at: meta.at, ...d };
        else mem.avBuf.push({ at: meta.at, ...d });
        if (mem.avBuf.length > 24) mem.avBuf.splice(0, mem.avBuf.length - 24);
        heardEmote(mem, d, meta.at);
        emit('av', d, meta);
        return;
      case 'look':
        if (net.mode !== 'host' || net.started) return;
        mem.ch = chOf(d.ch); rosterChanged(); broadcastRoster();
        return;
      case 'mark':
        lastHostMark = d;
        emit(m.t, d, meta);
        return;
      default:
        emit(m.t, d, meta);
    }
  }

  function onHello(from, d) {
    if (net.mode !== 'host' || !tr) return;
    const known = members.get(from);
    if (known) {                                                     // our welcome was lost: say it again
      raw('welcome', { name: net.me.name, v: VERSION, started: net.started, slot: known.slot, roster: rosterPayload() }, from);
      return;
    }
    if (d.v !== VERSION) { note('refused ' + from + ' version'); raw('bye', { reason: 'version' }, from); if (!net.started) ui('refused', { name: cleanName(d.name) }); return; }
    if (net.started) { note('refused ' + from + ' started'); raw('bye', { reason: 'started' }, from); return; }
    const slot = members.size >= MAX_PLAYERS - 1 ? -1 : freeSlot();
    if (slot < 0) { note('refused ' + from + ' full'); raw('bye', { reason: 'full' }, from); return; }
    const m = newMember(from, uniqueName(d.name || 'Birdie', from), slot);
    m.ch = chOf(d.ch);
    members.set(from, m);
    rebuildPeers();
    raw('welcome', { name: net.me.name, v: VERSION, started: net.started, slot, roster: rosterPayload() }, from);
    broadcastRoster();
    setPhase('lobby');
    const peer = net.peerById(from);
    emitBoth('peer:joined', { peer: { ...peer } });
    rosterEvent();
    ui('joined', { peer });
    lastPing = 0;
  }
  function onWelcome(from, d, n) {
    if (net.mode !== 'guest' || !joinWait) return;
    if (d.v !== VERSION) { const w = joinWait; endJoinWait(); reset('version'); w.reject(new Error(VERSION_MSG)); return; }
    const r = d.roster || { e: 1, h: from, l: [{ id: from, name: d.name || 'Partner', s: 0 }, { id: myId, name: net.me.name, s: d.slot == null ? 1 : d.slot }] };
    if (r.h !== from || !r.l.some((x) => x.id === myId)) return;
    const w = joinWait;
    endJoinWait();
    net.hostId = from;
    net.epoch = r.e;
    rosterN = n;
    applyList(r.l, true);
    setPhase(d.started ? 'playing' : 'lobby');
    lastPing = 0;
    w.resolve(true);
  }
  /** Make the members match a roster list (the host's truth). initial: learned from the welcome (no notices). */
  function applyList(l, initial) {
    const mine = l.find((x) => x.id === myId);
    if (mine) { setSlot(mine.s); if (mine.name) net.me.name = mine.name; }
    if (mine && !net.started && net.mode === 'guest' && mine.ch !== net.me.ch) raw('look', { ch: net.me.ch }, net.hostId);      // the host has it otherwise: that message was lost
    const joined = [], left = [];
    for (const x of l) {
      if (x.id === myId) continue;
      const m = members.get(x.id);
      if (!m) { members.set(x.id, newMember(x.id, x.name, x.s)); joined.push(x.id); }
      else { m.name = x.name || m.name; m.slot = x.s; }
      members.get(x.id).ch = chOf(x.ch);
    }
    for (const mid of [...members.keys()]) if (!l.some((x) => x.id === mid)) left.push(mid);
    net.connected = true;
    for (const mid of left) {
      const peer = removeMember(mid, 'dropped');
      if (peer && !initial) ui('left', { peer, reason: 'dropped', size: net.size });
      if (net.mode === 'solo') return;
    }
    rebuildPeers();
    for (const mid of joined) {
      const peer = net.peerById(mid);
      if (!peer) continue;
      emitBoth('peer:joined', { peer: { ...peer }, initial: !!initial });
      if (!initial) ui('joined', { peer });
    }
    rosterEvent();
  }
  /** 'roster' only when something changed (the host repeats it every 5 s). */
  function rosterEvent(force) {
    const sig = net.epoch + '|' + net.hostId + '|' + net.me.slot + ':' + net.me.name + '|' + net.me.ch + net.peers.map((p) => p.id + ':' + p.slot + ':' + p.name + ':' + p.ch).join();
    if (!force && sig === rosterSig) return;
    rosterSig = sig;
    emitBoth('roster', { peers: net.peers, hostId: net.hostId, epoch: net.epoch });
  }
  function onRoster(from, r, n) {
    if (net.mode === 'solo' || !tr || joinWait) return;             // a joiner learns the roster from its welcome
    if (r.h !== from) { net.stats.bad++; return; }                   // a roster speaks for its own sender only
    if (!members.has(from)) return;
    const slotOf = (pid) => { const x = r.l.find((q) => q.id === pid); return x ? x.s : 99; };
    const curHostSlot = net.hostId === myId ? net.me.slot : (members.get(net.hostId) ? members.get(net.hostId).slot : 99);
    let accept = false;
    if (r.e > net.epoch) accept = true;
    else if (r.e === net.epoch) {
      if (from === net.hostId) accept = n > rosterN;
      else accept = slotOf(from) < curHostSlot;                      // two new hosts at once: the lower slot wins
    }
    if (!accept) {
      // an old host (lower epoch) or the loser of a tie: tell it who is in charge
      if (net.mode === 'host' && (r.e < net.epoch || r.e === net.epoch)) raw('roster', rosterPayload(), from);
      return;
    }
    const prevHost = net.hostId;
    const prevMember = prevHost && prevHost !== myId ? members.get(prevHost) : null;
    // a newer roster without me: I was dropped (or I am an old host that froze too long). On my own now.
    if (!r.l.some((x) => x.id === myId)) { dropMe(from); return; }
    const migrated = from !== prevHost;
    const wasMigrating = net.migrating;
    net.hostId = from;
    net.epoch = r.e;
    rosterN = n;
    net.mode = from === myId ? 'host' : 'guest';
    net.migrating = null;
    if (pendingStart && net.mode !== 'host') { clearInterval(pendingStart.timer); pendingStart = null; }
    burstUntil = 0;
    // a new host's roster before we noticed the old one was gone: drop the old one now (the toast says both)
    if (migrated && prevMember && !r.l.some((x) => x.id === prevMember.id)) removeMember(prevMember.id, 'lost', { migrating: true });
    if (net.mode === 'solo') return;
    applyList(r.l, false);
    if (net.mode === 'solo') return;
    if (migrated) {
      const prev = wasMigrating ? wasMigrating.prev : (prevMember ? { id: prevMember.id, name: prevMember.name } : null);
      emitBoth('host:changed', { hostId: from, prev: prev ? prev.id : prevHost, me: false });
      ui('hostChanged', { prev, host: net.peerById(from), me: false });
    }
  }
  function onBye(from, d, meta) {
    // a refusal while joining
    if (net.mode === 'guest' && joinWait) {
      const why = d.reason;
      if (meta.to === myId && (why === 'full' || why === 'started' || why === 'version')) {
        const w = joinWait; endJoinWait(); reset();
        w.reject(new Error(why === 'full' ? MSG_FULL : why === 'started' ? MSG_STARTED : VERSION_MSG));
      }
      return;
    }
    if (!members.has(from)) return;
    // the host sent me away (never acked a start, timed out): on my own
    if (meta.to === myId && from === net.hostId) { dropMe(from); return; }
    if (meta.to) return;
    const reason = d.reason === 'lost' ? 'lost' : 'bye';
    if (from === net.hostId && net.mode === 'guest') hostGone(reason);
    else memberLeft(from, reason);
  }
  /** I am off the ward (sent away, left out of a newer roster, or my own connection is gone): solo, one notice. */
  function dropMe(byId) {
    const gone = [...net.peers];
    const wasStarted = net.started;
    const wasGuest = net.mode === 'guest', code = net.code;
    const host = gone.find((p) => p.id === byId) || gone.find((p) => p.host) || null;
    if (tr) { try { tr.close(null); } catch { /* ignore */ } }
    const w = joinWait; endJoinWait();
    reset();
    if (w) w.resolve(false);
    for (const peer of gone) emitBoth('peer:left', { peer, reason: 'dropped', size: 1 });
    // a guest dropped from the LOBBY (its phone slept, its page stalled): the ward is still open, so knock again once
    if (wasGuest && !wasStarted && code && !rejoining) {
      rejoining = true;
      note('rejoin ' + code);
      net.join(code, askedName || net.me.name).then((ok) => {
        rejoining = false;
        if (ok) ui('rejoined', { host: net.peers.find((p) => p.host) || null });
        else ui('dropped', { started: false, host });
      }, (err) => {
        rejoining = false;
        if (err && err.message === 'cancelled') return;
        ui('dropped', { started: false, host, error: err && err.message });
      });
      return;
    }
    ui('dropped', { started: wasStarted, host });
  }
  /** Someone (not the host, from my point of view) left: gone for me at once. */
  function memberLeft(mid, reason) {
    const peer = removeMember(mid, reason);
    if (peer) ui('left', { peer, reason, size: net.size });
  }

  /* --- the host is gone (guests) */

  function hostGone(reason) {
    const prevId = net.hostId;
    const pm = members.get(prevId);
    if (!pm) return;
    const prev = { id: pm.id, name: pm.name, slot: pm.slot };
    if (!net.started) {
      // the lobby: the ward closes for everyone
      const gone = net.peers.filter((p) => p.id !== prevId);
      const hostPeer = net.peerById(prevId);
      if (tr) { try { tr.close(null); } catch { /* ignore */ } }
      const w = joinWait; endJoinWait();
      reset();
      if (w) w.resolve(false);
      for (const peer of gone) emitBoth('peer:left', { peer, reason: 'dropped', size: 1, quiet: true });
      emitBoth('peer:left', { peer: hostPeer, reason, size: 1, closed: true });
      ui('closed', { peer: hostPeer, reason });
      return;
    }
    // mid-night: choose the successor among those heard lately (me included); each waits its turn
    const t = nowS();
    const order = [...members.values()].filter((m) => m.id !== prevId && t - m.lastHeard <= HEARD_RECENT)
      .map((m) => ({ id: m.id, s: m.slot })).concat([{ id: myId, s: net.me.slot }])
      .sort((a, b) => a.s - b.s).map((x) => x.id);
    net.hostId = null;
    const lastOne = members.size === 1;
    if (!lastOne) net.migrating = { prev, at: t, order };
    const peer = removeMember(prevId, reason, lastOne ? {} : { migrating: true });
    if (lastOne) { ui('left', { peer, reason, size: 1 }); return; }
    checkMigration();
  }
  function checkMigration() {
    const mg = net.migrating;
    if (!mg || net.mode !== 'guest') return;
    const live = mg.order.filter((x) => x === myId || members.has(x));
    const idx = live.indexOf(myId);
    if (idx < 0) return;
    if (nowS() - mg.at >= idx * MIGRATE_STEP) takeOver();
  }
  function takeOver() {
    const mg = net.migrating;
    net.migrating = null;
    const t = nowS();
    // only those heard lately come along; if that is nobody, it is my connection that is gone: on my own
    const stale = [...members.values()].filter((m) => t - m.lastHeard > HEARD_RECENT);
    if (stale.length >= members.size) { dropMe(mg && mg.prev ? mg.prev.id : null); return; }
    const goneStale = stale.map((m) => net.peerById(m.id) || { id: m.id, name: m.name, slot: m.slot, color: colorOf(m.slot), host: false });
    for (const m of stale) { members.delete(m.id); seen.delete(m.id); }
    net.mode = 'host';
    net.hostId = myId;
    net.epoch += 1;
    rosterN = -1;
    markSinceTakeover = false;
    pendingStart = null;
    burstUntil = t + MIGRATE_STEP; lastBurst = t;
    rebuildPeers();
    broadcastRoster();
    for (const peer of goneStale) emitBoth('peer:left', { peer, reason: 'timeout', size: net.size });
    rosterEvent();
    emitBoth('host:changed', { hostId: myId, prev: mg && mg.prev ? mg.prev.id : null, me: true });
    ui('hostChanged', { prev: mg ? mg.prev : null, host: null, me: true });
    for (const peer of goneStale) ui('left', { peer, reason: 'timeout', size: net.size });
  }

  /* --- the start, until every guest acked */

  function startResend(ps) {
    if (pendingStart !== ps || !net.isHost) { clearInterval(ps.timer); if (pendingStart === ps) pendingStart = null; return; }
    ps.tries++;
    const t = nowS();
    if (t - ps.at >= ACK_DEADLINE) {
      // a guest that never acked is dropped — unless it is still heard (its page is busy loading): ≤ 30 s then
      for (const gid of [...ps.waiting]) {
        const m = members.get(gid);
        if (!m) { ps.waiting.delete(gid); continue; }
        if (t - m.lastHeard < 2 && t - ps.at < START_GRACE) continue;
        ps.waiting.delete(gid);
        raw('bye', { reason: 'started' }, gid);
        memberLeft(gid, 'dropped');
        if (!net.isHost) return;
      }
    }
    if (!ps.waiting.size) { clearInterval(ps.timer); if (pendingStart === ps) pendingStart = null; return; }
    raw('start', ps.payload, null);
  }

  /* --- heartbeat, timeouts */

  function silentMembers(t) {
    if (t <= graceUntil || downSince) return [];                     // loading, or our own link is down: judge no one
    const out = [];
    if (net.mode === 'host') {
      const lim = net.started ? PEER_TIMEOUT : LOBBY_TIMEOUT;
      for (const m of members.values()) if (t - m.lastHeard > lim) out.push(m.id);
    } else if (net.mode === 'guest' && !net.migrating) {
      const h = members.get(net.hostId);
      if (h && t - h.lastHeard > (net.started ? HOST_SILENCE : LOBBY_TIMEOUT)) out.push(h.id);
    }
    return out;
  }
  function heartbeat() {
    if (!tr) return;
    const t = nowS();
    // frozen ourselves (a sleeping phone, a long frame): the link may need a few seconds to come back first
    if (lastBeat && t - lastBeat > 3) net.grace(6);
    lastBeat = t;
    if (!members.size) { downSince = 0; return; }
    // every link down (mqtt reconnecting): nobody is judged; still down after 20 s → it is us, on our own
    const up = !net._linksDown && (!tr.links || tr.links().some((l) => l.up));
    if (!up) { if (!downSince) downSince = t; else if (t - downSince > LINK_DOWN_MAX) { dropMe(null); return; } }
    else if (downSince) { downSince = 0; net.grace(4); }
    if (net.migrating) checkMigration();
    if (!confirming && silentMembers(t).length) {
      // If we were frozen ourselves (a long frame, a sleeping tab), the others' messages are still queued behind
      // this task: look again once they have been handled before calling anyone gone.
      confirming = true;
      setTimeout(() => {
        confirming = false;
        if (!tr) return;
        for (const mid of silentMembers(nowS())) {
          if (!members.has(mid)) continue;
          if (net.mode === 'host') { raw('bye', { reason: 'dropped' }, mid); memberLeft(mid, 'timeout'); }
          else if (mid === net.hostId) hostGone('timeout');
          if (!tr) return;
        }
      }, 250);
    }
    if (net.mode === 'host' && members.size) {
      if (burstUntil && t >= burstUntil) {
        burstUntil = 0;
        // a new host: the newest beat once more (guests ignore one they already passed)
        if (lastHostMark && !markSinceTakeover) raw('mark', lastHostMark, null);
      }
      if (burstUntil && t - lastBurst >= 1) { lastBurst = t; broadcastRoster(); }
      else if (t - lastRosterSent >= ROSTER_EVERY) broadcastRoster();
    }
    if (t - lastPing >= PING_EVERY) {
      lastPing = t;
      raw('ping', { k: performance.now() }, null);
    }
  }

  function sample(m) {
    const buf = m.avBuf, v = m.view;
    const rt = nowS() - AV_DELAY;
    const first = buf[0], last = buf[buf.length - 1];
    let a = last, b = last, k = 0;
    if (rt <= first.at) { a = b = first; }
    else if (rt < last.at) {
      for (let i = 1; i < buf.length; i++) {
        if (buf[i].at > rt) { a = buf[i - 1]; b = buf[i]; k = clamp((rt - a.at) / Math.max(1e-3, b.at - a.at), 0, 1); break; }
      }
    }
    if (Math.hypot(b.x - a.x, b.z - a.z) > 4) k = 1;                // a teleport: no sliding through walls
    v.pos.set(a.x + (b.x - a.x) * k, 0, a.z + (b.z - a.z) * k);
    let dy = (b.yaw - a.yaw) % (Math.PI * 2);
    if (dy > Math.PI) dy -= Math.PI * 2; if (dy < -Math.PI) dy += Math.PI * 2;
    v.yaw = a.yaw + dy * k;
    v.pitch = a.pitch + (b.pitch - a.pitch) * k;
    const near = k < 0.5 ? a : b;
    v.torch = !!near.torch; v.anim = near.anim || 'idle'; v.room = near.room;
    v.seat = near.seat; v.seated = !!near.seat; v.hidden = !!near.hidden;
    v.name = m.name; v.slot = m.slot; v.color = colorOf(m.slot); v.host = m.id === net.hostId;
    v.age = nowS() - last.at;
    v.ch = chOf(last.ch);
    if (v.age > 2) v.em = 0;                                         // no word for two seconds: nobody dances on alone
  }

  /**
   * A friend's emote, on this machine's clock: t0 = when its first beat was. Set on a new emote (or the same one begun
   * again); after that it follows the quickest messages, so a slow one moves nothing.
   */
  function heardEmote(m, d, t) {
    const v = m.view, e = d.em ? EMOTES[d.em - 1] : null;
    if (!e) { v.em = 0; return; }                                    // (everybody can do every one of them)
    const L = tuneSeconds(e), raw = t - (d.et || 0) / 10, way = m.way === undefined ? 0.06 : Math.min(m.way, 400) / 1000;
    const near = (x) => ((((x - v.emT0) % L) + L * 1.5) % L) - L / 2;                      // how far off, whole tunes left out
    const again = (d.et || 0) < m.et - 2 && m.et / 10 < L - 1 && Math.abs(near(raw - way)) > 0.25;
    m.et = d.et || 0;
    if (v.em !== d.em || again) { v.em = d.em; v.emT0 = raw - way; m.heard = [{ t, raw }]; return; }
    // a message can only come late, never early: the earliest of the last two seconds is the one to go by
    const H = m.heard = (m.heard || []).filter((h) => t - h.t < 2); H.push({ t, raw });
    let by = Infinity; for (const h of H) by = Math.min(by, near(h.raw - way));
    by += 0.05 - 0.1 / (H.length + 1);                                                      // (the age comes in tenths, rounded: the earliest is a little too early)
    if (by < -0.04 || (by > 0.1 && t - H[0].t > 1)) v.emT0 += by;
  }

  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('pagehide', () => net.leave('closed'));
  }

  G.net = net;
  G.players = G.players || [];
  return net;
}

const VERSION_MSG = 'You and the host have different versions of the game. Both reload the page and try again.';

function seatId(s) {
  if (!s) return null;
  const v = typeof s.id === 'string' ? s.id : typeof s.anchor === 'string' ? s.anchor : typeof s.name === 'string' ? s.name : 'seat';
  return ID_RE.test(v) ? v : 'seat';
}
export function animOf(p) {
  if (p.hidden) return 'hide';
  if (p.seated) return 'sit';
  if (p.fallen) return 'fall';
  const v = p.speed || 0;
  return v > 3.2 || (p.running && v > 1) ? 'run' : v > 0.25 ? 'walk' : 'idle';
}
const myCh = () => chOf(G.who ? G.who.current() : G.settings.character);
/** The local player's emote as the wire has it: its place in EMOTES + 1, or 0. */
function myEmote() { const s = G.emotes && G.emotes.self; return s ? EMOTES.findIndex((e) => e.id === s.id) + 1 : 0; }
/**
 * What of it goes out: a change at once if the last one is a quarter of a second old, else the newest when it is. So
 * never more than four changes a second, and the last always arrives. The same one from the top is a change, too.
 * → true when something changed just now.
 */
const wire = { em: 0, t0: 0, at: -1e9 };
function latchEmote(t) {
  const em = myEmote(), t0 = em ? G.emotes.self.t0 : 0;
  if (em === wire.em) {
    if (!em) return false;
    const L = tuneSeconds(EMOTES[em - 1]); let d = Math.abs(t0 - wire.t0) % L; if (d > L / 2) d = L - d;
    if (d < 0.25) { wire.t0 = t0; return false; }                    // (it follows its loudspeaker by hundredths)
  }
  if (t - wire.at < 0.25) return false;
  wire.em = em; wire.t0 = t0; wire.at = t;
  return true;
}
/** Which way the body stands: in a dance that goes along (and for a moment after it) not where the player looks, but where it goes. */
function facing(p) { const h = G.emotes ? G.emotes.heading : null; return h == null ? p.yaw : h; }
function emoteAge(em) { const e = EMOTES[em - 1]; return e ? Math.round((Math.max(0, nowS() - wire.t0) % tuneSeconds(e)) * 10) : 0; }
function r2(v) { return Math.round(v * 100) / 100; }
/** The default avatar sample from the local player (1 cm / 0.01 rad is plenty after interpolation). */
function defaultAv() {
  const p = G.player;
  if (!p || !p.pos) return null;
  return {
    x: r2(p.pos.x), z: r2(p.pos.z), yaw: r2(facing(p)), pitch: r2(p.pitch),
    torch: !!p.flashlight, anim: animOf(p), room: p.room || null,
    seat: seatId(p.seat), hidden: !!p.hidden,
    ch: myCh() === 'casey' ? null : myCh(), em: wire.em || null, et: wire.em ? emoteAge(wire.em) : null,
  };
}
const AV_KEYS = ['x', 'z', 'yaw', 'pitch', 'torch', 'anim', 'room', 'seat', 'hidden', 'ch', 'em'];
function avSame(a, b) { for (const k of AV_KEYS) if (a[k] !== b[k]) return false; return true; }
/** On the wire: false / null / 'idle' fields left out (the receiver's schema fills them in). */
function compactAv(a) {
  const o = {};
  for (const k of Object.keys(a)) {
    const v = a[k];
    if (v === null || v === undefined || v === false) continue;
    if (k === 'anim' && v === 'idle') continue;
    o[k] = v;
  }
  if (o.x === undefined) o.x = 0;
  if (o.z === undefined) o.z = 0;
  if (o.yaw === undefined) o.yaw = 0;
  if (o.pitch === undefined) o.pitch = 0;
  return o;
}

/* ------------------------------------------------------------------ the HUD panel ↔ net (main.js calls this) */

/**
 * connectUi({ startNight(night, { flags, guest, cont }), loadSave(), clearSave() })
 *   Answers the duo panel's ui actions (duo:host / duo:join / duo:start / duo:leave) and keeps hud.duo,
 *   hud.setRoster (or the old hud.setPartner) and hud.setPauseMode in step with the net. startNight is main.js's way
 *   of beginning a night from the menu (it hides the menu and calls story.start). Also handles the
 *   ?net=local&duo=host|join&code=XXXX&auto=1&players=N test query (the host clocks in once N are on the ward,
 *   default 2). Returns { host(name), join(code, name), start(cont), leave() } (the same code paths).
 */
export function connectUi(hooks = {}) {
  const net = G.net || initNet();
  const hud = () => G.hud || {};
  const duoSet = (o) => { try { hud().duo?.set?.(o); } catch (err) { console.warn('[net] hud.duo.set', err); } };
  const toast = (t, s) => { try { hud().toast?.(t, s); } catch { /* ignore */ } };
  let auto = false;              // ?auto=1: the host clocks in as soon as enough people are in
  let fixedCode = null;          // ?code=: the ward code the test pages agreed on
  const want = clamp(parseInt(qs.get('players'), 10) || 2, 2, MAX_PLAYERS);
  let autoTimer = null;
  let lastHostName = '';         // a guest's host, for messages after the ward is gone

  const hostPeer = () => net.peers.find((p) => p.host) || null;
  const lobbyInfo = () => {
    const save = hooks.loadSave ? hooks.loadSave() : null;
    const canContinue = !!(net.isHost && save && save.night > 1);
    const h = hostPeer();
    if (h) lastHostName = h.name;
    return {
      me: net.me.name, peer: net.peer ? net.peer.name : null, host: net.mode === 'host' ? net.me.name : (h ? h.name : null),
      isHost: net.mode === 'host', code: net.code, canContinue, continueNight: canContinue ? save.night : 0,
      roster: net.roster, count: net.size, max: MAX_PLAYERS,
    };
  };
  const connectedOf = (p) => { const v = net.viewOf(p.id); return !(v && v.age > 3); };
  let lastSig = '';
  const partnerTag = () => {
    try {
      const h = hud();
      const list = net.duo ? net.peers.map((p) => ({ id: p.id, name: p.name, slot: p.slot, color: p.color, host: p.host, connected: connectedOf(p) })) : null;
      lastSig = list ? list.map((p) => p.id + (p.connected ? '+' : '-')).join() : '';
      if (typeof h.setRoster === 'function') h.setRoster(list);
      else if (h.setPartner) {
        const first = list ? (list.find((p) => p.host) || list[0]) : null;
        h.setPartner(first ? { name: first.name, connected: first.connected } : null);
      }
      h.setPauseMode?.({ duo: net.duo, isGuest: net.isGuest, size: net.size });
    } catch (err) { console.warn('[net] partner tag', err); }
  };
  // "connection lost" on a quiet avatar (> 3 s) and back: only redraw on a change
  setInterval(() => {
    if (!net.duo) return;
    const sig = net.peers.map((p) => p.id + (connectedOf(p) ? '+' : '-')).join();
    if (sig !== lastSig) partnerTag();
  }, 500);
  const inLobby = () => !net.started && G.state === 'menu';
  const refreshLobby = (notice) => {
    if (net.mode === 'solo') return;
    const o = { phase: net.size >= 2 ? 'lobby' : 'hosting', ...lobbyInfo() };
    if (notice !== undefined) o.notice = notice;
    duoSet(o);
  };
  const maybeAuto = () => {
    if (!auto || !net.isHost || net.started || net.size < want || autoTimer) return;
    autoTimer = setTimeout(() => { autoTimer = null; if (net.isHost && !net.started && net.size >= want) start(qs.get('cont') === '1'); }, 600);
  };

  function host(nm) {
    duoSet({ phase: 'hosting', code: null, isHost: true, error: '' });
    return net.host(nm, { code: fixedCode || undefined }).then((code) => {
      duoSet({ phase: 'hosting', code, isHost: true, me: net.me.name, roster: net.roster, count: net.size, max: MAX_PLAYERS });
      return code;
    }, (err) => {
      if (err && err.message === 'cancelled') return null;
      duoSet({ phase: 'error', error: err && err.message ? err.message : MSG_WEB_ONLY });
      return null;
    });
  }
  function join(code, nm) {
    duoSet({ phase: 'joining', code: cleanCode(code), isHost: false, error: '' });
    return net.join(code, nm).then((ok) => {
      if (ok) { duoSet({ phase: 'lobby', ...lobbyInfo() }); partnerTag(); return true; }
      if (hud().duo?.phase === 'joining') duoSet({ phase: 'error', error: 'No ward ' + cleanCode(code) + ' answered. Check the code, and that the host\u2019s screen still shows it.' });
      return false;
    }, (err) => {
      if (err && err.message === 'cancelled') return false;
      duoSet({ phase: 'error', error: err && err.message ? err.message : MSG_WEB_ONLY });
      return false;
    });
  }
  function start(cont) {
    if (!net.isHost) { if (net.mode !== 'solo') refreshLobby(); return false; }
    duoSet({ phase: 'starting' });
    let night = 1, fl = {};
    if (cont) {
      const save = hooks.loadSave ? hooks.loadSave() : null;
      if (save && save.night >= 1) { night = save.night; fl = save.flags || {}; }
    } else if (hooks.clearSave) hooks.clearSave({ keepEndings: true });
    net.startNight(night, fl, { cont: !!cont });
    hooks.startNight?.(night, { flags: fl, guest: false, cont: !!cont });
    return true;
  }
  function leave() { net.leave('leave'); duoSet({ phase: 'idle', code: null, peer: null, isHost: false, roster: null, count: 1 }); partnerTag(); }

  events.on('ui', (e) => {
    if (!e || typeof e.action !== 'string') return;
    switch (e.action) {
      case 'duo:host': host(e.name); break;
      case 'duo:join': join(e.code, e.name); break;
      case 'duo:start': start(!!e.cont); break;
      case 'duo:leave': leave(); break;
      case 'quit':
      case 'title':
        // leaving the shift: no rejoin mid-night; the others carry on without you
        if (net.started || net.duo) { net.leave('quit'); partnerTag(); duoSet({ phase: 'idle', code: null, peer: null, isHost: false, roster: null, count: 1 }); }
        break;
      default: break;
    }
  });

  net.on('peer:joined', () => { partnerTag(); maybeAuto(); });
  net.on('roster', () => {
    partnerTag();
    if (net.mode !== 'solo' && (inLobby() || (G.state === 'menu' && hud().duo?.isOpen))) refreshLobby();
    maybeAuto();
  });
  net.on('peer:left', () => partnerTag());
  net.on('host:changed', () => partnerTag());
  net.on('start', (d) => {
    hooks.startNight?.(d.night, { flags: d.flags || {}, guest: true, cont: !!d.cont });
  });

  /** What the net tells the player (CONTRACT5 §5). */
  net._ui = (kind, o) => {
    const nm = (p, dflt) => (p && p.name) || dflt;
    const atMenu = G.state === 'menu';
    const openPanel = () => { try { if (hud().duo && !hud().duo.isOpen) hud().duo.open?.(); } catch { /* ignore */ } };
    switch (kind) {
      case 'joined':
        if (atMenu || !net.started) refreshLobby(nm(o.peer, 'Someone') + ' joined the ward.');
        break;
      case 'refused':
        if (atMenu) refreshLobby(nm(o, 'Someone') + ' could not join: different versions of the game. Both reload the page.');
        break;
      case 'left': {
        const who = nm(o.peer, 'Someone');
        partnerTag();
        if (atMenu) {
          if (net.mode !== 'solo') {
            // the ward goes on (or a host alone keeps its code open)
            openPanel();
            refreshLobby((o.reason === 'timeout' ? 'Lost the connection to ' + who + '.' : who + ' left the ward.') + (net.started ? '' : ' They can join again with the same code.'));
          } else {
            // a shift that had started: the ward is over
            openPanel();
            duoSet({ phase: 'error', error: o.reason === 'timeout' ? 'Lost the connection to ' + who + '.' : who + ' left the ward.', retry: false });
          }
        } else {
          toast(who + ' has left the ward.', 4);
          if (net.mode === 'solo') duoSet({ phase: 'idle', code: null, peer: null, isHost: false, roster: null, count: 1 });   // fresh next time the menu opens
        }
        break;
      }
      case 'closed': {
        const who = nm(o.peer, 'The host');
        if (atMenu) {
          // at the title the menu covers toasts: say it in the duo panel (opened first if it was closed — opening
          // resets an idle / error panel, so the state goes in after). A lost connection can be retried.
          openPanel();
          duoSet({ phase: 'error', error: o.reason === 'timeout' ? 'Lost the connection to ' + who + '.' : who + ' closed the ward.', retry: o.reason === 'timeout' });
        } else {
          toast(who + ' has left the ward.', 4);
          duoSet({ phase: 'idle', code: null, peer: null, isHost: false, roster: null, count: 1 });
        }
        break;
      }
      case 'hostChanged': {
        const prev = nm(o.prev, 'The host');
        toast(prev + ' has left the ward. ' + (o.me ? 'You are the host now.' : nm(o.host, 'Someone else') + ' is the host now.'), 4);
        if (atMenu) refreshLobby();
        break;
      }
      case 'rejoined':
        partnerTag();
        if (atMenu || !net.started) refreshLobby();
        break;
      case 'dropped':
        partnerTag();
        if (atMenu) {
          openPanel();
          duoSet({ phase: 'error', error: o.error || ('Lost the connection to ' + ((o.host && o.host.name) || lastHostName || 'the ward') + '.'), retry: !o.started });
        } else {
          toast('Lost the connection to the ward. You are on your own.', 4);
          duoSet({ phase: 'idle', code: null, peer: null, isHost: false, roster: null, count: 1 });
        }
        break;
      default: break;
    }
  };

  // ?net=local&duo=host|join&code=XXXX&auto=1&players=N — automated multi-page tests
  const role = qs.get('duo');
  if (role === 'host' || role === 'join') {
    auto = qs.get('auto') === '1';
    const nm = cleanName(qs.get('name')) || (role === 'host' ? 'Host' : 'Guest');
    const code = cleanCode(qs.get('code')) || 'TEST';
    setTimeout(() => {
      try { hud().duo?.open?.(); } catch { /* ignore */ }
      if (role === 'host') { fixedCode = code; host(nm); } else join(code, nm);
    }, 50);
  }
  return { host, join, start, leave };
}
