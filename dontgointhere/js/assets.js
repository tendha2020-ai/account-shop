// assets.js — the one place files come in from after the code: sounds, music, voices, people, surfaces.
//
// The game never waits for a file it can do without. Every load() resolves, with null if the file did not come;
// owners keep a fallback for that. Groups: 'core' (any night), 'n1'..'n5', 'f' (the ending).
//
//   G.assets.provide('n2', 'my things', async (load, tier) => { const b = await load('sfx/x.mp3'); … }, { critical })
//   G.assets.want('n2')            start fetching the group (once); resolves { ok, failed }
//   G.assets.gate('n2', 6)         resolves when what the night cannot start without is in (core's too), or after 6 s
//   G.assets.release('n2')         owners drop what they decoded (event 'assets:release'); want() fetches it again
//
// Only main.js imports this file. Everybody else goes through G.assets?.
// URL switches for testing: ?noassets (every file fails) and ?slowassets=ms (every file is late).

import { G, events } from './core.js';

const ROOT = new URL('../assets/', import.meta.url);
const query = typeof location === 'undefined' ? '' : location.search + location.hash;
const NONE = /[?&#]noassets\b/.test(query);
const SLOW = Math.max(0, Number((/[?&#]slowassets=(\d+)/.exec(query) || [])[1]) || 0);
const TRIES = 3;                     // the first try and two more

const queue = [];                    // jobs waiting for a slot, any order (picked by priority, then age)
const flying = new Set();
const shared = new Map();            // 'as|path' → job still on its way
const groups = new Map();
let jobSeq = 0;
let slots = 6;
let tier = 'high';
let saver = false;

const total = { bytes: 0, files: 0, failed: 0 };
const failedPaths = [];

function groupOf(id) {
  let g = groups.get(id);
  if (!g) groups.set(id, (g = { id, providers: [], wanted: false, priority: 1, run: 0, promise: null, shown: 0, jobs: [], bytes: 0, files: 0, failed: 0, done: false }));
  return g;
}

/* ------------------------------------------------------------------ fetching */

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Fetch a file; gives up when NOTHING arrives for `stall` seconds (a slow line is not a dead one). */
async function fetchBytes(job) {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  let timer = 0;
  const alive = () => { clearTimeout(timer); timer = setTimeout(() => ctl?.abort(), job.stall * 1000); };
  alive();
  try {
    const res = await fetch(job.url, ctl ? { signal: ctl.signal } : undefined);
    if (!res.ok) { const e = new Error('HTTP ' + res.status); e.fatal = res.status === 404 || res.status === 403; throw e; }
    const size = Number(res.headers.get('content-length')) || 0;
    if (!res.body || !res.body.getReader) { const b = await res.arrayBuffer(); job.part = 1; return b; }
    const reader = res.body.getReader();
    const parts = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      alive();
      parts.push(value);
      got += value.byteLength;
      job.part = size > 0 ? Math.min(0.98, got / size) : got / (got + 60000);
    }
    const out = new Uint8Array(got);
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.byteLength; }
    return out.buffer;
  } finally { clearTimeout(timer); }
}

function decodeImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      const ok = () => resolve(img);
      if (img.decode) img.decode().then(ok, ok); else ok();
    };
    img.onerror = () => reject(new Error('not an image'));
    img.src = src;
  });
}

async function convert(job, buf) {
  if (job.as === 'json') return JSON.parse(new TextDecoder().decode(buf));
  if (job.as !== 'image') return buf;
  const type = /\.webp$/i.test(job.path) ? 'image/webp' : /\.png$/i.test(job.path) ? 'image/png' : 'image/jpeg';
  const url = URL.createObjectURL(new Blob([buf], { type }));
  try { return await decodeImage(url); } catch {
    return await decodeImage(job.url.href);          // a page policy may refuse blob: pictures; the cache has the file
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

async function runJob(job) {
  let data = null, err = null;
  for (let i = 0; i < TRIES; i++) {
    if (i) await wait(350 * i * i + Math.random() * 200);
    try {
      if (NONE) { await wait(0); const e = new Error('?noassets'); e.fatal = true; throw e; }
      if (SLOW) await wait(SLOW);
      const buf = await fetchBytes(job);
      job.bytes = buf.byteLength;
      data = await convert(job, buf);
      err = null;
      break;
    } catch (e) { err = e; job.part = 0; if (e && e.fatal) break; }
  }
  job.part = 1;
  if (err) {
    total.failed++;
    failedPaths.push(job.path);
    if (failedPaths.length > 60) failedPaths.shift();
    if (!NONE) console.warn('[assets] did not come: ' + job.path + ' (' + (err.message || err) + ')');
  } else { total.files++; total.bytes += job.bytes; }
  for (const g of job.groups) { if (err) g.failed++; else { g.files++; g.bytes += job.bytes; } }
  return data;
}

function pump() {
  while (queue.length && flying.size < slots) {
    let best = 0;
    for (let i = 1; i < queue.length; i++) {
      const a = queue[i], b = queue[best];
      if (a.priority > b.priority || (a.priority === b.priority && a.seq < b.seq)) best = i;
    }
    const job = queue.splice(best, 1)[0];
    flying.add(job);
    runJob(job).catch(() => null).then((data) => {
      flying.delete(job);
      shared.delete(job.key);
      job.resolve(data);
      touch(job);
      pump();
    });
  }
  busy();
}

function busy() {
  const on = queue.length > 0 || flying.size > 0;
  if (typeof window !== 'undefined') window.__dgAssetsBusy = on;
  return on;
}

function enqueue(path, opts, group) {
  const as = opts?.as || 'buffer';
  const priority = (opts?.priority ?? 1) * (group ? group.priority : 1);
  const key = as + '|' + path;
  let job = shared.get(key);
  if (!job) {
    job = { path, key, as, url: new URL(path, ROOT), own: opts?.priority ?? 1, priority, seq: jobSeq++, stall: opts?.timeout ?? 20, part: 0, bytes: 0, groups: [], users: 0, resolve: null, promise: null };
    job.promise = new Promise((r) => { job.resolve = r; });
    shared.set(key, job);
    queue.push(job);
  } else if (priority > job.priority) job.priority = priority;
  if (group && !job.groups.includes(group)) { job.groups.push(group); group.jobs.push(job); }
  const first = job.users++ === 0;
  pump();
  // an ArrayBuffer is used up by decodeAudioData: everyone after the first gets their own copy
  return as === 'buffer' && !first ? job.promise.then((b) => (b ? b.slice(0) : null)) : job.promise;
}

/* -------------------------------------------------------------------- groups */

function touch(job) {
  for (const g of job.groups) events.emit('assets', { group: g.id, progress: api.progress(g.id), done: g.done });
}

function start(g, p) {
  const run = g.run;
  p.done = false;
  p.failed = [];
  const load = (path, opts) => enqueue(path, opts, g).then((d) => { if (d == null) p.failed.push(path); return d; });
  p.promise = Promise.resolve().then(() => p.fn(load, tier)).catch((err) => { console.warn('[assets] ' + g.id + '/' + p.key, err); p.failed.push(p.key); })
    .then(() => { if (g.run === run) p.done = true; });
  return p.promise;
}

const api = {
  /** 'low' | 'high' — which size of file this machine gets; decided once, at boot. */
  get tier() { return tier; },
  /** The visitor asked for less data: nothing is fetched ahead of time. */
  get saver() { return saver; },
  get busy() { return busy(); },

  load(path, opts) { return enqueue(path, opts, null); },

  provide(group, key, fn, opts) {
    const g = groupOf(group);
    const p = { key, fn, critical: !!opts?.critical, promise: null, done: false, failed: [] };
    const i = g.providers.findIndex((q) => q.key === key);
    if (i >= 0) g.providers[i] = p; else g.providers.push(p);
    if (g.wanted) { g.done = false; start(g, p); }
  },

  want(group, priority = 1) {
    const g = groupOf(group);
    if (g.wanted) {
      if (priority > g.priority) {                      // it has become urgent: what is still queued moves up
        g.priority = priority;
        for (const j of g.jobs) j.priority = Math.max(j.priority, j.own * priority);
      }
      return g.promise;
    }
    g.wanted = true;
    g.priority = priority;
    g.done = false;
    g.shown = 0;
    g.jobs = [];
    const run = ++g.run;
    for (const p of g.providers) start(g, p);
    g.promise = (async () => {
      for (let i = 0; i < g.providers.length; i++) await g.providers[i].promise;      // (the list may grow meanwhile)
      const failed = g.providers.flatMap((p) => p.failed);
      if (g.run === run) {
        g.done = true;
        g.jobs = [];
        events.emit('assets', { group, progress: 1, done: true });
      }
      return { ok: failed.length === 0, failed };
    })();
    return g.promise;
  },

  gate(group, maxSeconds = 6) {
    const need = [groupOf('core'), groupOf(group)];
    for (const g of need) if (!g.wanted) api.want(g.id);
    const all = Promise.all(need.flatMap((g) => g.providers.filter((p) => p.critical).map((p) => p.promise))).then(() => true);
    return Promise.race([all, wait(maxSeconds * 1000).then(() => false)]);
  },

  /** 0..1, never backwards: what has arrived of the files asked for so far. */
  progress(group) {
    const g = groupOf(group);
    if (g.done) return 1;
    if (!g.wanted) return 0;
    let have = 0, of = 0;
    for (const j of g.jobs) { of++; have += j.part; }
    for (const p of g.providers) { of += 0.5; if (p.done) have += 0.5; }
    const v = of ? have / of : 0;
    if (v > g.shown) g.shown = Math.min(0.99, v);
    return g.shown;
  },

  release(group) {
    const g = groupOf(group);
    if (!g.wanted) return;
    g.wanted = false;
    g.done = false;
    g.run++;
    g.promise = null;
    // nobody waits for what is still in the queue: it goes to the back, behind the night that needs the line now
    for (const j of g.jobs) j.priority = Math.min(j.priority, 0.05);
    g.jobs = [];
    events.emit('assets:release', { group });
  },

  stats() {
    const byGroup = {};
    for (const g of groups.values()) byGroup[g.id] = { bytes: g.bytes, files: g.files, failed: g.failed, wanted: g.wanted, done: g.done };
    return { bytes: total.bytes, files: total.files, failed: total.failed, waiting: queue.length + flying.size, byGroup, failedPaths: failedPaths.slice() };
  },
};

G.assets = api;

/** main.js calls this once, as soon as the renderer has settled on a quality. */
export function initAssets(quality) {
  try { saver = !!navigator.connection?.saveData; } catch { saver = false; }
  tier = quality === 'low' || saver ? 'low' : 'high';
  slots = tier === 'low' ? 4 : 6;
  return api;
}

/**
 * The shift decides what is fetched and what is let go: a night's own files when it starts, the next night's two
 * minutes in (never for a visitor who saves data), and the night before is dropped. main.js calls tick(rdt) each frame.
 */
let nightNow = 0, nightT = 0;
const NIGHTS = ['n1', 'n2', 'n3', 'n4', 'n5', 'f'];
events.on('night:start', (e) => {
  const night = Math.max(1, Math.min(5, e?.night | 0));
  nightNow = night;
  nightT = 0;
  api.want('core');
  api.want('n' + night);
  for (const id of NIGHTS) if (id !== 'n' + night) api.release(id);
});
events.on('night:stop', () => { nightNow = 0; });
export function tick(rdt) {
  if (!nightNow || saver) return;
  const was = nightT;
  nightT += rdt;
  if (was < 120 && nightT >= 120) api.want(nightNow >= 5 ? 'f' : 'n' + (nightNow + 1), 0.1);
}

/** On the title: what every night needs, then (big screens only) tonight's files while the visitor reads the menu. */
export function fetchForMenu(night) {
  const core = api.want('core');
  if (tier === 'high' && !saver) core.then(() => { if (!nightNow) api.want('n' + night, 0.3); });
}
