// net.js — playing together ("duo"): the transport, the lobby handshake and the avatar stream.
//
// Model (CONTRACT3 "Duo"): each browser runs the whole game; the two stay together by trading a few small
// messages. This file only moves messages. It knows nothing about the story; js/remote.js (sync) builds the
// shared game on top of it. In solo everything here is inert: send() is a no-op, G.players = [the local player].
//
// EXPORTS
//   initNet(opts?) → net (also G.net)          opts: { transport: 'mqtt' | 'local' } (default from ?net=, else mqtt)
//   connectUi({ startNight, loadSave, clearSave })   wires the HUD duo panel (ui duo:* actions) to the net (main.js)
//   VERSION  the protocol/game version sent in the handshake
//
// THE NET OBJECT
//   net.mode        'solo' | 'host' | 'guest'        (host/guest from host()/join() until leave() or the peer is lost)
//   net.phase       'idle' | 'opening' | 'hosting' | 'joining' | 'lobby' | 'playing'
//   net.connected   true while a peer is paired      net.duo  same (connected with a peer)
//   net.isHost / net.isGuest                          (isHost/isGuest are true only while duo)
//   net.me          { id, name }                      net.peer { id, name } | null       net.code 'BCDF' | null
//   net.latency     round-trip ms, smoothed (ping every 2 s; 0 until measured)
//   net.transport   'mqtt' | 'local'                  net.started  true once the night has been started together
//   net.remote      the partner's interpolated avatar view (see G.players) or null
//   net.stats       { sent, recv, dup, bad, dropped, links: [{ url, up }] }
//
//   net.host(name, { code }?) → Promise<code>   open a ward (4 letters, no vowels / ambiguous letters) and wait for a
//                                               partner ('peer:joined'). Rejects Error(message for the player).
//   net.join(code, name) → Promise<bool>        true once the host welcomed us; false = no ward answered that code
//                                               in 12 s. Rejects Error(message) for transport failure / refusal.
//   net.leave(reason?)                          say bye, close the transport, back to solo. Safe to call any time.
//   net.send(type, data) → bool                 to the peer (no-op returning false unless duo). ≤ 1 KB (start ≤ 4 KB).
//   net.on(type, fn) → off                      fn(data, meta) for messages from the peer; meta = { from, n, t, at }.
//                                               Internal events on the same bus (no meta):
//                                                 'peer:joined' { peer }     'peer:left' { peer, reason }
//                                                 'state' { mode, phase }    'latency' { ms }
//   net.define(type, schema)                    add / replace the validator of a message type (see SCHEMA below).
//                                               A message whose type has no schema is dropped on receipt.
//   net.startNight(night, flags, { cont })      host: tell the guest to begin night n now (resent until acked) and
//                                               returns true; the caller starts its own night. Guests: false.
//   net.update(dt)                              main loop: the 12 Hz avatar stream, remote interpolation, G.players.
//   net.avSource = () => av | null              what the local avatar stream sends (default reads G.player)
//
// MESSAGES ON THE WIRE: JSON { t: type, d: data, n: seq, id: senderId, to?: receiverId }, published on
//   dgit/v1/<code>/<senderId> (mqtt, QoS 0, two brokers at once, deduped by id + n) or posted on
//   BroadcastChannel('dgit-' + code) (?net=local). Every received message is size-checked, its type must have a
//   schema, every field is type-checked / clamped (positions to the level bounds), unknown fields are dropped.
//
// G.players: [localView, remoteView?] refreshed every frame —
//   { local, id, name, pos: Vector3, yaw, pitch, room, torch, hidden, seated, seat, anim, age? }
//   (localView.pos IS G.player.pos; remoteView.pos is the partner interpolated 120 ms behind real time).
//
// Timeouts: peer silent for 8 s once the night has started (20 s in the lobby) → 'peer:left' { reason: 'timeout' }
// and back to solo (the code is dead). Our own stalls (long frames, a sleeping tab) are not counted against the
// peer, and every night start gives both sides a 30 s grace (loading).
// In the lobby a guest leaving does not close the ward: the host is 'hosting' again with the same code.

import { THREE, G, events, clamp } from './core.js';

export const VERSION = 'dgit-1';
const BROKERS = ['wss://broker.hivemq.com:8884/mqtt', 'wss://broker.emqx.io:8084/mqtt'];
const TOPIC = 'dgit/v1/';
const CODE_CHARS = 'BCDFGHJKLMNPQRSTVWXZ';     // no vowels (no words), no I/O/U/Y look-alikes
const MAX_BYTES = 1024;
const MAX_BYTES_BIG = 4096;                     // 'start' carries the story flags
const BIG_TYPES = new Set(['start']);
const PING_EVERY = 2;                           // s
const PEER_TIMEOUT = 8;                         // s, during a night (CONTRACT3)
const LOBBY_TIMEOUT = 20;                       // s, in the lobby (a clean leave says bye at once anyway)
const START_GRACE = 30;                         // s without timeouts after a night starts (slow phones compile the night)
const JOIN_TIMEOUT = 12;                        // s without a welcome → join() resolves false
const OPEN_TIMEOUT = 9;                         // s for the first broker to connect
const AV_HZ = 12;
const AV_DELAY = 0.12;                          // s of interpolation buffer
const MSG_WEB_ONLY = 'Playing together needs the website version of the game.';
const MSG_OFFLINE = 'You seem to be offline. Playing together needs the internet.';
// WebSocket works here but no broker answered: a network that blocks them (school / work wifi), or the brokers are down
const MSG_NO_SERVERS = 'Couldn\u2019t reach the game servers. Check your connection, or try another network (school and work wifi often block them).';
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
const strOrInt = (v) => (typeof v === 'number' ? int(-99, 999)(v) : str(24)(v));

/** The descriptor helpers, for net.define(). */
export const F = { opt, num, int, bool, str, id, name, angle, x: coord('x'), z: coord('z'), flags, json, strOrInt };

// A schema = { field: descriptor }. Fields left out of the message are passed as undefined to the descriptor
// (so a non-opt descriptor rejects a message missing that field). Fields not in the schema are dropped.
const SCHEMA = {
  // lobby / link
  hello:   { name, v: str(16), game: opt(str(16)) },
  welcome: { name, v: str(16), started: opt(bool) },
  bye:     { reason: opt(str(16)) },
  ping:    { k: num(0, 1e12) },
  pong:    { k: num(0, 1e12) },
  ack:     { k: int(0, 1e9) },
  start:   { night: int(1, 5), flags: opt(flags), k: int(0, 1e9), cont: opt(bool) },
  // the avatar, 12 Hz
  av:      { x: coord('x'), z: coord('z'), yaw: angle, pitch: num(-1.6, 1.6), torch: bool, anim: opt(str(12)),
             room: opt(id), seat: opt(id), hidden: opt(bool) },
  // the shared game (CONTRACT3 table; js/remote.js may net.define() richer shapes)
  use:     { id, extra: opt(json) },
  door:    { id, action: str(12) },
  mark:    { label: id, i: opt(int(0, 99999)), t: opt(num(0, 1e7)) },
  clock:   { h: opt(int(0, 47)), m: opt(num(0, 3000)), t: opt(num(0, 1e7)) },
  dread:   { v: num(0, 1) },
  npc:     { id, x: coord('x'), z: coord('z'), yaw: angle, anim: opt(str(16)), state: opt(str(16)) },
  caught:  { who: id, final: bool },
  ending:  { id, variant: opt(strOrInt) },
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
  let lastHeard = 0;            // nowS() of the last message from the peer
  let lastPing = 0;
  let joinWait = null;          // { resolve, reject, timer, helloTimer }
  let pendingStart = null;      // host: { k, payload, tries, timer }
  let appliedStart = -1;        // guest: the last start key applied
  const seen = new Map();       // senderId → { set: Set<n>, order: [] }
  let avAcc = 0, lastAvN = -1;
  const avBuf = [];             // [{ at, x, z, yaw, pitch, torch, anim, room, seat, hidden }]
  let tick = null;
  let confirming = false;       // a silence was seen; re-checked once queued messages have been handled
  let graceUntil = 0;           // no timeout before this (a night is loading on one of the two machines)

  const localView = { local: true, id: myId, name: '', pos: null, yaw: 0, pitch: 0, room: null, torch: false, hidden: false, seated: false, seat: null, anim: 'idle' };
  const remoteView = { local: false, id: '', name: '', pos: new THREE.Vector3(), yaw: 0, pitch: 0, room: null, torch: false, hidden: false, seated: false, seat: null, anim: 'idle', age: 0 };

  const net = {
    __isNet: true,
    mode: 'solo',
    phase: 'idle',
    connected: false,
    me: { id: myId, name: '' },
    peer: null,
    code: null,
    latency: 0,
    started: false,
    remote: null,
    stats: { sent: 0, recv: 0, dup: 0, bad: 0, dropped: 0, links: [] },
    avSource: defaultAv,
    get transport() { return transportKind; },
    set transport(v) { if (!tr && (v === 'local' || v === 'mqtt')) transportKind = v; },
    get duo() { return net.connected && !!net.peer; },
    get isHost() { return net.duo && net.mode === 'host'; },
    get isGuest() { return net.duo && net.mode === 'guest'; },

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
      return raw(type, data, net.peer.id);
    },

    host(nm, o = {}) {
      return new Promise((resolve, reject) => {
        net.leave('restart');
        net.me.name = cleanName(nm) || 'Birdie';
        const code = cleanCode(o.code).length === 4 ? cleanCode(o.code) : newCode();
        net.code = code;
        net.mode = 'host';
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
        net.code = code;
        net.mode = 'guest';
        setPhase('opening');
        openTransport(code).then(() => {
          if (net.mode !== 'guest' || net.code !== code) { reject(new Error('cancelled')); return; }
          setPhase('joining');
          const hello = () => raw('hello', { name: net.me.name, v: VERSION, game: G.version || '' }, null);
          hello();
          joinWait = {
            resolve, reject,
            helloTimer: setInterval(hello, 1000),
            timer: setTimeout(() => { const w = joinWait; endJoinWait(); reset('no-answer'); if (w) w.resolve(false); }, JOIN_TIMEOUT * 1000),
          };
        }, (err) => { reset(); reject(err); });
      });
    },

    leave(reason = 'leave') {
      if (!tr && net.mode === 'solo') return;
      const wasDuo = net.duo, peer = net.peer;
      if (tr) {
        let bye = null;
        try { bye = envelope('bye', { reason: String(reason).slice(0, 16) }, null); } catch { bye = null; }
        tr.close(bye);
      }
      const w = joinWait;
      endJoinWait();
      reset();
      if (w) w.reject(new Error('cancelled'));
      if (wasDuo && peer) emit('peer:left', { peer, reason: 'self' });
    },

    startNight(night, fl = {}, o = {}) {
      if (!net.isHost) return false;
      const k = (Date.now() % 1e9) | 0;
      let clean = {};
      try { clean = flags(fl || {}); } catch { clean = {}; }         // primitives only, as the guest would keep them
      const payload = { night: clamp(night | 0, 1, 5), flags: clean, k, cont: !!o.cont };
      if (pendingStart) clearInterval(pendingStart.timer);
      const ps = pendingStart = { k, payload, tries: 1, timer: null };
      net.send('start', payload);
      ps.timer = setInterval(() => {
        if (pendingStart !== ps || !net.duo || ++ps.tries > 6) { clearInterval(ps.timer); if (pendingStart === ps) pendingStart = null; return; }
        net.send('start', payload);
      }, 1000);
      net.started = true;
      net.grace(START_GRACE);
      setPhase('playing');
      return true;
    },

    /** Do not time the peer out for the next `seconds` (they may be loading). Called on every night start. */
    grace(seconds = PEER_TIMEOUT) { graceUntil = Math.max(graceUntil, nowS() + clamp(+seconds || 0, 0, 30)); },

    update(dt) {
      heartbeat();
      // G.players: the local view always; the remote one while duo
      const p = G.player;
      if (p) {
        localView.pos = p.pos;
        localView.yaw = p.yaw; localView.pitch = p.pitch; localView.room = p.room || null;
        localView.torch = !!p.flashlight;
        localView.hidden = !!p.hidden; localView.seated = !!p.seated; localView.seat = seatId(p.seat);
        localView.anim = animOf(p);
      }
      localView.name = net.me.name;
      const list = G.players || (G.players = []);
      list.length = 0;
      if (localView.pos) list.push(localView);
      if (net.duo && avBuf.length) {
        sampleRemote();
        net.remote = remoteView;
        list.push(remoteView);
      } else net.remote = null;

      // the 12 Hz avatar stream (time never stops in duo: sent in every live state, paused included)
      if (net.duo && dt >= 0) {
        avAcc += Math.max(dt, 0);
        if (avAcc >= 1 / AV_HZ) {
          avAcc %= 1 / AV_HZ;
          let av = null;
          try { av = net.avSource ? net.avSource() : null; } catch (err) { av = null; }
          if (av) net.send('av', av);
        }
      }
    },

    /** Debug: the dedupe / validation counters, links, buffer depth. */
    debug() {
      return {
        mode: net.mode, phase: net.phase, code: net.code, me: { ...net.me }, peer: net.peer && { ...net.peer },
        transport: transportKind, duo: net.duo, latency: Math.round(net.latency), started: net.started,
        heardAgo: lastHeard ? +Math.max(0, nowS() - lastHeard).toFixed(2) : null, avBuffered: avBuf.length,
        stats: { ...net.stats, links: tr ? tr.links() : [] },
      };
    },
    /** Tests: validate a message as the receiver would. */
    validate,
    /** Tests: inject a raw wire string as if it had arrived from the transport. */
    _inject(s, from) { receive(s, from); },
    /** Tests: stop sending pings and avatars (simulates a frozen / vanished peer). */
    _mute: false,
  };

  function emit(type, data, meta) {
    const set = handlers.get(type);
    if (!set) return;
    for (const fn of [...set]) {
      try { fn(data, meta); } catch (err) { console.error('[net] handler ' + type, err); }
    }
  }
  function setPhase(ph) {
    if (net.phase === ph) return;
    net.phase = ph;
    emit('state', { mode: net.mode, phase: ph });
    events.emit('net', { type: 'state', mode: net.mode, phase: ph });
  }

  function envelope(type, data, to) {
    const m = { t: type, d: data, n: ++seq, id: myId };
    if (to) m.to = to;
    return JSON.stringify(m);
  }
  function raw(type, data, to) {
    if (!tr || net._mute) return false;
    let s;
    try { s = envelope(type, data, to); } catch (err) { console.warn('[net] cannot encode', type, err); return false; }
    if (byteLen(s) > (BIG_TYPES.has(type) ? MAX_BYTES_BIG : MAX_BYTES)) {
      net.stats.dropped++;
      console.warn('[net] message too big, not sent:', type, byteLen(s), 'bytes');
      return false;
    }
    tr.send(s);
    net.stats.sent++;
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
    net.peer = null;
    net.code = null;
    net.latency = 0;
    net.started = false;
    graceUntil = 0;
    net.remote = null;
    avBuf.length = 0;
    lastAvN = -1;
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

  function isDup(from, n) {
    if (!(n > 0)) return false;                 // the last will (n 0) is idempotent anyway
    let r = seen.get(from);
    if (!r) { r = { set: new Set(), order: [] }; seen.set(from, r); if (seen.size > 8) seen.delete(seen.keys().next().value); }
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
    if (!BIG_TYPES.has(m.t) && byteLen(s) > MAX_BYTES + 64) { net.stats.bad++; return; }
    if (isDup(m.id, n)) { net.stats.dup++; return; }
    const d = validate(m.t, m.d);
    if (!d) { net.stats.bad++; return; }
    net.stats.recv++;
    const meta = { from: m.id, n, t: m.t, at: nowS() };

    // --- the lobby
    if (m.t === 'hello') { onHello(m.id, d); return; }
    if (m.t === 'welcome') { onWelcome(m.id, d); return; }
    if (m.t === 'bye') { onBye(m.id, d); return; }

    // everything else only from the paired peer
    if (!net.peer || m.id !== net.peer.id) return;
    lastHeard = nowS();
    switch (m.t) {
      case 'ping': raw('pong', { k: d.k }, net.peer.id); return;
      case 'pong': {
        const rtt = clamp(performance.now() - d.k, 0, 30000);
        net.latency = net.latency ? net.latency * 0.7 + rtt * 0.3 : rtt;
        emit('latency', { ms: net.latency });
        return;
      }
      case 'ack':
        if (pendingStart && d.k === pendingStart.k) { clearInterval(pendingStart.timer); pendingStart = null; }
        emit('ack', d, meta);
        return;
      case 'start':
        if (!net.isGuest) return;
        raw('ack', { k: d.k }, net.peer.id);
        if (d.k === appliedStart) return;                            // a resend we already obeyed
        appliedStart = d.k;
        net.started = true;
        net.grace(START_GRACE);
        setPhase('playing');
        emit('start', d, meta);
        return;
      case 'av':
        if (n <= lastAvN) return;                                    // out of order (two brokers): stale
        lastAvN = n;
        avBuf.push({ at: nowS(), ...d });
        if (avBuf.length > 24) avBuf.splice(0, avBuf.length - 24);
        emit('av', d, meta);
        return;
      default:
        emit(m.t, d, meta);
    }
  }

  function onHello(from, d) {
    if (net.mode !== 'host' || !tr) return;
    if (net.peer && net.peer.id !== from) { raw('bye', { reason: 'full' }, from); return; }
    if (net.started && !net.peer) { raw('bye', { reason: 'started' }, from); return; }
    if (d.v !== VERSION) { raw('bye', { reason: 'version' }, from); return; }
    const fresh = !net.peer;
    net.peer = { id: from, name: d.name || 'Partner' };
    net.connected = true;
    lastHeard = nowS();
    raw('welcome', { name: net.me.name, v: VERSION, started: net.started }, from);
    if (fresh) {
      remoteView.id = from; remoteView.name = net.peer.name;
      setPhase(net.started ? 'playing' : 'lobby');
      emit('peer:joined', { peer: { ...net.peer } });
      events.emit('net', { type: 'peer:joined', peer: { ...net.peer } });
      lastPing = 0;
    }
  }
  function onWelcome(from, d) {
    if (net.mode !== 'guest' || !joinWait) return;
    if (d.v !== VERSION) { const w = joinWait; endJoinWait(); reset('version'); w.reject(new Error(VERSION_MSG)); return; }
    const w = joinWait;
    endJoinWait();
    net.peer = { id: from, name: d.name || 'Partner' };
    net.connected = true;
    lastHeard = nowS();
    remoteView.id = from; remoteView.name = net.peer.name;
    setPhase('lobby');
    emit('peer:joined', { peer: { ...net.peer } });
    events.emit('net', { type: 'peer:joined', peer: { ...net.peer } });
    lastPing = 0;
    w.resolve(true);
  }
  function onBye(from, d) {
    // a refusal while joining
    if (net.mode === 'guest' && joinWait && !net.peer) {
      const why = d.reason;
      if (why === 'full' || why === 'started' || why === 'version') {
        const w = joinWait; endJoinWait(); reset();
        w.reject(new Error(why === 'full' ? 'That ward already has two people on shift.'
          : why === 'started' ? 'That shift has already started. Ask your partner to open a new ward.' : VERSION_MSG));
      }
      return;
    }
    if (!net.peer || from !== net.peer.id) return;
    peerGone(d.reason === 'lost' ? 'lost' : 'bye');
  }

  /** The partner is gone (bye, last will or silence). Lobby host: keep the ward open. Otherwise: solo. */
  function peerGone(reason) {
    const peer = net.peer;
    if (!peer) return;
    if (net.mode === 'host' && !net.started && tr) {
      net.peer = null;
      net.connected = false;
      avBuf.length = 0; lastAvN = -1;
      seen.delete(peer.id);
      setPhase('hosting');
    } else {
      if (tr) { try { tr.close(null); } catch { /* ignore */ } }
      const w = joinWait; endJoinWait();
      reset();
      if (w) w.resolve(false);
    }
    emit('peer:left', { peer, reason });
    events.emit('net', { type: 'peer:left', peer, reason });
  }

  const silent = (t) => t - lastHeard > (net.started ? PEER_TIMEOUT : LOBBY_TIMEOUT) && t > graceUntil;
  function heartbeat() {
    if (!tr || !net.peer) return;
    const t = nowS();
    if (silent(t) && !confirming) {
      // If we were frozen ourselves (a long frame, a sleeping tab), the peer's messages are still queued behind
      // this task: look again once they have been handled before calling the peer gone.
      confirming = true;
      setTimeout(() => {
        confirming = false;
        if (tr && net.peer && silent(nowS())) peerGone('timeout');
      }, 250);
    }
    if (t - lastPing >= PING_EVERY) {
      lastPing = t;
      raw('ping', { k: performance.now() }, net.peer.id);
    }
  }

  function sampleRemote() {
    const rt = nowS() - AV_DELAY;
    const first = avBuf[0], last = avBuf[avBuf.length - 1];
    let a = last, b = last, k = 0;
    if (rt <= first.at) { a = b = first; }
    else if (rt < last.at) {
      for (let i = 1; i < avBuf.length; i++) {
        if (avBuf[i].at > rt) { a = avBuf[i - 1]; b = avBuf[i]; k = clamp((rt - a.at) / Math.max(1e-3, b.at - a.at), 0, 1); break; }
      }
    }
    if (Math.hypot(b.x - a.x, b.z - a.z) > 4) k = 1;                // a teleport: no sliding through walls
    remoteView.pos.set(a.x + (b.x - a.x) * k, 0, a.z + (b.z - a.z) * k);
    let dy = (b.yaw - a.yaw) % (Math.PI * 2);
    if (dy > Math.PI) dy -= Math.PI * 2; if (dy < -Math.PI) dy += Math.PI * 2;
    remoteView.yaw = a.yaw + dy * k;
    remoteView.pitch = a.pitch + (b.pitch - a.pitch) * k;
    const near = k < 0.5 ? a : b;
    remoteView.torch = !!near.torch; remoteView.anim = near.anim || 'idle'; remoteView.room = near.room;
    remoteView.seat = near.seat; remoteView.seated = !!near.seat; remoteView.hidden = !!near.hidden;
    remoteView.name = net.peer ? net.peer.name : remoteView.name;
    remoteView.age = nowS() - last.at;
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => net.leave('closed'));
  }

  G.net = net;
  G.players = G.players || [];
  return net;
}

const VERSION_MSG = 'You and your partner have different versions of the game. Both reload the page and try again.';

function seatId(s) {
  if (!s) return null;
  const v = typeof s.id === 'string' ? s.id : typeof s.anchor === 'string' ? s.anchor : typeof s.name === 'string' ? s.name : 'seat';
  return ID_RE.test(v) ? v : 'seat';
}
function animOf(p) {
  if (p.hidden) return 'hide';
  if (p.seated) return 'sit';
  if (p.fallen) return 'fall';
  const v = p.speed || 0;
  return v > 3.2 || (p.running && v > 1) ? 'run' : v > 0.25 ? 'walk' : 'idle';
}
function r3(v) { return Math.round(v * 1000) / 1000; }
/** The default avatar sample from the local player. */
function defaultAv() {
  const p = G.player;
  if (!p || !p.pos) return null;
  return {
    x: r3(p.pos.x), z: r3(p.pos.z), yaw: r3(p.yaw), pitch: r3(p.pitch),
    torch: !!p.flashlight, anim: animOf(p), room: p.room || null,
    seat: seatId(p.seat), hidden: !!p.hidden,
  };
}

/* ------------------------------------------------------------------ the HUD panel ↔ net (main.js calls this) */

/**
 * connectUi({ startNight(night, { flags, guest, cont }), loadSave(), clearSave() })
 *   Answers the duo panel's ui actions (duo:host / duo:join / duo:start / duo:leave) and keeps hud.duo,
 *   hud.setPartner and hud.setPauseMode in step with the net. startNight is main.js's way of beginning a night
 *   from the menu (it hides the menu and calls story.start). Also handles the ?net=local&duo=host|join&code=XXXX
 *   &auto=1 test query. Returns { host(name), join(code, name), start(cont), leave() } (the same code paths).
 */
export function connectUi(hooks = {}) {
  const net = G.net || initNet();
  const hud = () => G.hud || {};
  const duoSet = (o) => { try { hud().duo?.set?.(o); } catch (err) { console.warn('[net] hud.duo.set', err); } };
  const toast = (t, s) => { try { hud().toast?.(t, s); } catch { /* ignore */ } };
  let auto = false;              // ?auto=1: the host clocks in as soon as the partner is in
  let fixedCode = null;          // ?code=: the ward code the test pages agreed on

  const lobbyInfo = () => {
    const save = hooks.loadSave ? hooks.loadSave() : null;
    const canContinue = !!(net.isHost && save && save.night > 1);
    return { me: net.me.name, peer: net.peer ? net.peer.name : null, isHost: net.mode === 'host', code: net.code, canContinue, continueNight: canContinue ? save.night : 0 };
  };
  const partnerTag = () => {
    try {
      hud().setPartner?.(net.duo ? { name: net.peer.name, connected: true } : null);
      hud().setPauseMode?.({ duo: net.duo, isGuest: net.isGuest });
    } catch { /* ignore */ }
  };

  function host(nm) {
    duoSet({ phase: 'hosting', code: null, isHost: true, error: '' });
    return net.host(nm, { code: fixedCode || undefined }).then((code) => {
      duoSet({ phase: 'hosting', code, isHost: true, me: net.me.name });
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
      if (hud().duo?.phase === 'joining') duoSet({ phase: 'error', error: 'No ward ' + cleanCode(code) + ' answered. Check the code with your partner, and that their screen still shows it.' });
      return false;
    }, (err) => {
      if (err && err.message === 'cancelled') return false;
      duoSet({ phase: 'error', error: err && err.message ? err.message : MSG_WEB_ONLY });
      return false;
    });
  }
  function start(cont) {
    if (!net.isHost) { duoSet({ phase: 'lobby', ...lobbyInfo() }); return false; }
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
  function leave() { net.leave('leave'); duoSet({ phase: 'idle', code: null, peer: null, isHost: false }); partnerTag(); }

  events.on('ui', (e) => {
    if (!e || typeof e.action !== 'string') return;
    switch (e.action) {
      case 'duo:host': host(e.name); break;
      case 'duo:join': join(e.code, e.name); break;
      case 'duo:start': start(!!e.cont); break;
      case 'duo:leave': leave(); break;
      case 'quit':
      case 'title':
        // leaving the shift ends the ward (no rejoin mid-night; the partner carries on solo)
        if (net.started || net.duo) { net.leave('quit'); partnerTag(); duoSet({ phase: 'idle', code: null, peer: null, isHost: false }); }
        break;
      default: break;
    }
  });

  net.on('peer:joined', () => {
    partnerTag();
    if (net.mode === 'host' && !net.started) {
      duoSet({ phase: 'lobby', ...lobbyInfo() });
      if (auto) setTimeout(() => { if (net.isHost && !net.started) start(qs.get('cont') === '1'); }, 600);
    }
  });
  net.on('peer:left', ({ peer, reason }) => {
    partnerTag();
    if (reason === 'self') return;
    const who = (peer && peer.name) || 'Your partner';
    if (G.state === 'menu') {
      // at the title the menu covers toasts: say it in the duo panel (opened first if it was closed — opening
      // resets an idle / error panel, so the state goes in after)
      try { if (hud().duo && !hud().duo.isOpen) hud().duo.open?.(); } catch { /* ignore */ }
      if (net.mode === 'host') duoSet({ phase: 'hosting', code: net.code, peer: null, isHost: true, notice: (reason === 'timeout' ? 'Lost the connection to ' + who + '.' : who + ' left the ward.') + ' They can join again with the same code.' });
      // a lost connection can be retried with the same code; a ward the host closed is gone (Try again → the choice)
      else duoSet({ phase: 'error', error: reason === 'timeout' ? 'Lost the connection to ' + who + '.' : who + ' closed the ward.', retry: reason === 'timeout' });
    } else {
      toast(who + ' has left the ward.', 4);
      duoSet({ phase: 'idle', code: null, peer: null, isHost: false });   // the panel is fresh next time the menu opens
    }
  });
  net.on('start', (d) => {
    hooks.startNight?.(d.night, { flags: d.flags || {}, guest: true, cont: !!d.cont });
  });

  // ?net=local&duo=host|join&code=XXXX&auto=1 — automated two-page tests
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
