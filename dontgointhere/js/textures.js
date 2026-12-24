// textures.js — every procedural canvas texture and the shared material library of
// "Dont Go In There", plus text textures (signs, whiteboards, memos), static-mesh merging and decals.
//
// Nothing here runs at import time: canvases are only created inside tex()/mat()/makeTextTexture().
//
// UV CONVENTIONS (read this if you build geometry):
//   * Floor, wall and ceiling textures expect UVs IN WORLD METRES (u along the surface, v up the wall).
//     Each texture carries its own `repeat` so that one image covers its real size (see TEX_INFO / texInfo):
//       floors   lino, lino_dark, tile_floor      image = 2.0 m x 2.0 m
//       walls    wall_ward, wall_plain, wall_tile, wall_dark, wall_room9, wall_steel
//                image = 3.0 m wide x 3.0 m tall, v = height
//                above the floor in metres (v = 0 floor, v = 3 ceiling). The dado rail of wall_ward is at
//                1.06..1.14 m, a coved skirting is painted into the lowest 0.10 m.
//       ceiling  image = 2.4 m x 2.4 m = 4 x 4 acoustic tiles of 0.6 m; the T-bar grid falls on multiples
//                of 0.6 m of whatever you feed as uv (use world x / z and panels line up with the grid).
//   * Door textures (door_birch, door_teal, door_steel, door_room) map 0..1 over one door face
//     (1.0 m x 2.1 m, v = 0 at the floor). A steel kick plate is painted into the lowest 12.5 % of
//     birch/teal doors. door_room has its scratches around a handle at u ~ 0.88, v ~ 0.48; use
//     mat('door_room_flip') (any door name + '_flip') for a mirrored leaf.
//   * Everything else (fabrics, metal, wood, paper, panels, screens) maps 0..1 to one image and repeats
//     beyond that; decals map 0..1 over their quad.
//
// EXPORTS: initTextures, tex, mat, matClone, matColor, makeTextTexture, updateTextTexture, mergeStatic, decal,
//          makeEcgScreen, drawEcgScreen, texInfo, TEX_INFO, TEXTURE_NAMES, DECAL_NAMES, disposeTextures.

import { THREE, G, makeRng, clamp, clamp01, lerp, smoothstep } from './core.js';
import { initSurfaces, provideSurfaces, adoptColor, fit, fitPaint, windowMaterial } from './surfaces.js';   // the scans

/* ------------------------------------------------------------------ state */

let quality = null;                 // 'low' | 'medium' | 'high' (set by initTextures)
const builds = new Map();           // texture name -> { color: canvas, rough?: canvas }
const texCache = new Map();         // key -> THREE.Texture
const matCache = new Map();         // name -> THREE.Material
const geoCache = new Map();         // decal plane geometries
const warned = new Set();
let envTex = null;

function warnOnce(key, msg) {
  if (warned.has(key)) return;
  warned.add(key);
  console.warn('[textures] ' + msg);
}

function q() {
  if (quality) return quality;
  const s = G.settings && G.settings.quality;
  return (s === 'low' || s === 'medium' || s === 'high') ? s : (G.isTouch ? 'low' : 'medium');
}

/** Call once at boot (after the renderer exists). Textures and materials are built lazily afterwards. */
export function initTextures(q_ = 'medium') {
  const next = (q_ === 'low' || q_ === 'medium' || q_ === 'high') ? q_ : 'medium';
  if (quality && quality !== next && (texCache.size || matCache.size)) {
    warnOnce('requality', 'initTextures called again with a different quality; already built textures/materials keep the old tier');
  }
  quality = next;
  initSurfaces(quality === 'low', quality === 'medium');      // the shader patch must be in before anything compiles
  provideSurfaces();
  return quality;
}

/* ---------------------------------------------------------------- helpers */

function newCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

const css = (c, a = 1) => 'rgba(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0) + ',' + a + ')';
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const b255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);

/**
 * Tileable fractal value noise, returned as a Float32Array(w*h) normalised to 0..1.
 * px/py = lattice cells across the image at the first octave (integers → seamless).
 */
function field(w, h, px, py, oct, seed, gain = 0.5) {
  const out = new Float32Array(w * h);
  let amp = 1;
  const x0 = new Int32Array(w), x1 = new Int32Array(w), fx = new Float32Array(w);
  for (let o = 0; o < oct; o++) {
    const cx = Math.max(1, px << o), cy = Math.max(1, py << o);
    const lat = new Float32Array(cx * cy);
    const r = makeRng((seed * 7919 + o * 104729 + 13) >>> 0);
    for (let i = 0; i < lat.length; i++) lat[i] = r();
    for (let x = 0; x < w; x++) {
      const u = x / w * cx, i = Math.floor(u);
      let f = u - i; f = f * f * (3 - 2 * f);
      x0[x] = i % cx; x1[x] = (i + 1) % cx; fx[x] = f;
    }
    for (let y = 0; y < h; y++) {
      const v = y / h * cy, j = Math.floor(v);
      let g = v - j; g = g * g * (3 - 2 * g);
      const r0 = (j % cy) * cx, r1 = ((j + 1) % cy) * cx, row = y * w;
      for (let x = 0; x < w; x++) {
        const a = lat[r0 + x0[x]], b = lat[r0 + x1[x]], c = lat[r1 + x0[x]], d = lat[r1 + x1[x]], f = fx[x];
        out[row + x] += amp * ((a + (b - a) * f) * (1 - g) + (c + (d - c) * f) * g);
      }
    }
    amp *= gain;
  }
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < out.length; i++) { const v = out[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
  const s = hi > lo ? 1 / (hi - lo) : 1;
  for (let i = 0; i < out.length; i++) out[i] = (out[i] - lo) * s;
  return out;
}

/** Run fn() with the context translated so a feature at (x, y) of radius r wraps across the tile borders. */
function wrapDraw(ctx, W, H, x, y, r, fn) {
  for (let ox = -W; ox <= W; ox += W) {
    if (x + ox + r < 0 || x + ox - r > W) continue;
    for (let oy = -H; oy <= H; oy += H) {
      if (y + oy + r < 0 || y + oy - r > H) continue;
      ctx.save(); ctx.translate(ox, oy); fn(); ctx.restore();
    }
  }
}

function softBlob(ctx, x, y, r, col, a) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, css(col, a));
  g.addColorStop(0.55, css(col, a * 0.55));
  g.addColorStop(1, css(col, 0));
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

/** Irregular soft stain made of a handful of overlapping blobs (tile-wrapped when wrap = true). */
function stain(ctx, W, H, rng, x, y, r, col, a, wrap = true, n = 7) {
  for (let i = 0; i < n; i++) {
    const ang = rng() * 6.283, d = rng() * r * 0.7;
    const bx = x + Math.cos(ang) * d, by = y + Math.sin(ang) * d, br = r * (0.3 + rng() * 0.6);
    if (wrap) wrapDraw(ctx, W, H, bx, by, br, () => softBlob(ctx, bx, by, br, col, a));
    else softBlob(ctx, bx, by, br, col, a);
  }
}

/** A jagged hairline crack with a few branches. */
function crack(ctx, rng, x, y, ang, len, w, col, a, depth = 0) {
  ctx.strokeStyle = css(col, a);
  ctx.lineWidth = w;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x, y);
  let px = x, py = y, d = 0;
  const branches = [];
  while (d < len) {
    const step = len * (0.05 + rng() * 0.09);
    ang += (rng() - 0.5) * 0.9;
    px += Math.cos(ang) * step; py += Math.sin(ang) * step; d += step;
    ctx.lineTo(px, py);
    if (depth < 1 && rng() < 0.13) branches.push([px, py, ang + (rng() < 0.5 ? 1 : -1) * (0.5 + rng() * 0.6)]);
  }
  ctx.stroke();
  for (const b of branches) crack(ctx, rng, b[0], b[1], b[2], len * (0.25 + rng() * 0.3), Math.max(0.5, w * 0.7), col, a * 0.8, depth + 1);
}

/** A small screw / rivet head. */
function screw(ctx, x, y, r, slot = true) {
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, 0, x, y, r);
  g.addColorStop(0, 'rgba(214,216,210,1)');
  g.addColorStop(0.7, 'rgba(120,124,122,1)');
  g.addColorStop(1, 'rgba(40,42,42,1)');
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.beginPath(); ctx.arc(x + r * 0.25, y + r * 0.3, r * 1.1, 0, 6.283); ctx.fill();
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill();
  if (slot && r >= 2) {
    ctx.strokeStyle = 'rgba(20,20,20,0.75)'; ctx.lineWidth = Math.max(1, r * 0.3);
    ctx.beginPath(); ctx.moveTo(x - r * 0.6, y - r * 0.25); ctx.lineTo(x + r * 0.6, y + r * 0.25); ctx.stroke();
  }
}

/* =================================================================== FLOORS */

function genLino(S, o) {
  const rng = makeRng(o.seed);
  const k = S / 512;
  const col = newCanvas(S, S), cx = col.getContext('2d');
  const rgh = newCanvas(S, S), rx = rgh.getContext('2d');
  const img = cx.createImageData(S, S), d = img.data;
  const rim = rx.createImageData(S, S), rd = rim.data;
  const big = field(S, S, 3, 3, 4, o.seed + 1);
  const wear = field(S, S, 2, 2, 5, o.seed + 2, 0.55);
  const [br, bg, bb] = o.base;
  for (let i = 0, p = 0; i < S * S; i++, p += 4) {
    let sh = 0.92 + big[i] * 0.16;
    const w = smoothstep(0.48, 0.82, wear[i]);         // worn, dull, greyer
    let r = br, g = bg, b = bb;
    const f = rng();
    if (f < 0.12) sh *= 0.66;                           // dark fleck
    else if (f < 0.21) { r += 50; g += 48; b += 36; }   // cream fleck
    else if (f < 0.27) { r -= 26; g -= 8; b -= 24; }    // green fleck
    else if (f < 0.285) sh *= 0.35;                     // black fleck
    sh += (rng() - 0.5) * 0.05;
    const grey = (r + g + b) / 3 + 10;
    r = lerp(r, grey, w * 0.4); g = lerp(g, grey, w * 0.4); b = lerp(b, grey, w * 0.4);
    d[p] = b255(r * sh); d[p + 1] = b255(g * sh); d[p + 2] = b255(b * sh); d[p + 3] = 255;
    const ro = o.rough + w * 0.2 + (rng() - 0.5) * 0.06 + (0.5 - big[i]) * 0.06;
    rd[p] = rd[p + 1] = rd[p + 2] = b255(ro * 255); rd[p + 3] = 255;
  }
  // chips: flecks a few millimetres across (2-3 texels), written straight into the pixels with wrap
  const chips = Math.round(S * S / 150);
  for (let n = 0; n < chips; n++) {
    const x = (rng() * S) | 0, y = (rng() * S) | 0, w = 1 + ((rng() * 2.2 * Math.max(1, k)) | 0), h = 1 + ((rng() * 1.6 * Math.max(1, k)) | 0);
    const t = rng();
    const m = t < 0.45 ? 0.6 : t < 0.8 ? 1.3 : 0.38;
    for (let yy = 0; yy <= h; yy++) for (let xx = 0; xx <= w; xx++) {
      if ((xx === 0 || xx === w) && (yy === 0 || yy === h) && rng() < 0.6) continue;
      const p = ((((y + yy) % S) * S) + ((x + xx) % S)) * 4;
      d[p] = b255(d[p] * m + (m > 1 ? 10 : 0)); d[p + 1] = b255(d[p + 1] * m + (m > 1 ? 10 : 0)); d[p + 2] = b255(d[p + 2] * m);
    }
  }
  cx.putImageData(img, 0, 0);
  rx.putImageData(rim, 0, 0);

  // mop swirls: only in the roughness, so the sheen breaks up in broad arcs
  for (let n = 0; n < 14; n++) {
    const x = rng() * S, y = rng() * S, r = (60 + rng() * 150) * k, a0 = rng() * 6.283, a1 = a0 + 0.8 + rng() * 1.6;
    const glossy = rng() < 0.55;
    rx.strokeStyle = glossy ? 'rgba(0,0,0,' + (0.07 + rng() * 0.09) + ')' : 'rgba(255,255,255,' + (0.05 + rng() * 0.07) + ')';
    rx.lineWidth = (14 + rng() * 34) * k; rx.lineCap = 'round';
    wrapDraw(rx, S, S, x, y, r + 50 * k, () => { rx.beginPath(); rx.arc(x, y, r, a0, a1); rx.stroke(); });
  }
  // old spills and stains
  cx.globalCompositeOperation = 'multiply';
  for (let n = 0; n < o.stains; n++) {
    const x = rng() * S, y = rng() * S, r = (30 + rng() * 80) * k;
    const c = rng() < 0.5 ? [170, 152, 124] : [150, 152, 140];
    const s2 = makeRng((o.seed * 31 + n * 977) >>> 0), s3 = makeRng((o.seed * 31 + n * 977) >>> 0);
    stain(cx, S, S, s2, x, y, r, c, 0.07 + rng() * 0.07);
    stain(rx, S, S, s3, x, y, r, rng() < 0.5 ? [255, 255, 255] : [0, 0, 0], 0.07);
  }
  cx.globalCompositeOperation = 'source-over';
  // seam: a heat-welded joint every 2 m
  const sx = Math.round(S * 0.5) + 0.5;
  cx.strokeStyle = 'rgba(20,26,20,0.42)'; cx.lineWidth = Math.max(1, 1.4 * k);
  cx.beginPath();
  for (let y = 0; y <= S; y += 8) cx.lineTo(sx + Math.sin(y / S * 6.283 * 3) * 0.6 * k, y);
  cx.stroke();
  cx.strokeStyle = 'rgba(210,216,200,0.10)'; cx.lineWidth = Math.max(1, k);
  cx.beginPath(); cx.moveTo(sx + 1.5 * k, 0); cx.lineTo(sx + 1.5 * k, S); cx.stroke();
  rx.strokeStyle = 'rgba(255,255,255,0.5)'; rx.lineWidth = Math.max(1, 1.6 * k);
  rx.beginPath(); rx.moveTo(sx, 0); rx.lineTo(sx, S); rx.stroke();
  // black rubber scuffs from shoes, trolley wheels and bed bumpers
  for (let n = 0; n < o.scuffs; n++) {
    const x = rng() * S, y = rng() * S, len = (8 + rng() * 26) * k, ang = rng() * 6.283, bend = (rng() - 0.5) * len * 0.35;
    const wide = (2 + rng() * 3.2) * k, a = 0.07 + rng() * 0.2, strands = 2 + (rng() * 3 | 0);
    const sr = makeRng((o.seed * 53 + n * 131) >>> 0);
    const draw = (ctx, style, wMul) => wrapDraw(ctx, S, S, x, y, len + 6, () => {
      ctx.lineCap = 'round';
      for (let s = 0; s < strands; s++) {
        const off = (s - strands / 2) * wide * 0.8;
        const ax = x + Math.cos(ang + 1.57) * off, ay = y + Math.sin(ang + 1.57) * off;
        const ex = ax + Math.cos(ang) * len * (0.7 + sr() * 0.3), ey = ay + Math.sin(ang) * len * (0.7 + sr() * 0.3);
        ctx.strokeStyle = style; ctx.lineWidth = wide * wMul * (0.5 + sr() * 0.6);
        ctx.beginPath(); ctx.moveTo(ax, ay);
        ctx.quadraticCurveTo((ax + ex) / 2 + Math.cos(ang + 1.57) * bend, (ay + ey) / 2 + Math.sin(ang + 1.57) * bend, ex, ey);
        ctx.stroke();
      }
    });
    draw(cx, 'rgba(14,14,13,' + a + ')', 1);
    draw(rx, 'rgba(255,255,255,' + (a * 0.9) + ')', 1.4);
  }
  // fine pale scratches
  for (let n = 0; n < o.scuffs * 2; n++) {
    const x = rng() * S, y = rng() * S, len = (8 + rng() * 50) * k, ang = rng() * 6.283;
    cx.strokeStyle = 'rgba(206,210,196,' + (0.06 + rng() * 0.10) + ')'; cx.lineWidth = Math.max(0.6, 0.8 * k);
    wrapDraw(cx, S, S, x, y, len, () => { cx.beginPath(); cx.moveTo(x, y); cx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len); cx.stroke(); });
  }
  return { color: col, rough: rgh };
}

function genTileFloor(S, o) {
  const N = 20, tp = S / N, k = tp / 48;              // 10 cm quarry tiles over 2 m
  const rng = makeRng(o.seed);
  const col = newCanvas(S, S), cx = col.getContext('2d');
  const rgh = newCanvas(S, S), rx = rgh.getContext('2d');
  const img = cx.createImageData(S, S), d = img.data;
  const rim = rx.createImageData(S, S), rd = rim.data;
  const dirt = field(S, S, 4, 4, 4, o.seed + 1);
  const mott = field(S, S, 40, 40, 2, o.seed + 2);
  const gw = Math.max(1, Math.round(tp * 0.045));
  const tint = new Float32Array(N * N), hue = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) { tint[i] = 0.94 + rng() * 0.09; hue[i] = (rng() - 0.5) * 5; }
  for (let y = 0; y < S; y++) {
    const ty = Math.floor(y / tp), ly = y - ty * tp;
    for (let x = 0; x < S; x++) {
      const tx = Math.floor(x / tp), lx = x - tx * tp, i = y * S + x, p = i * 4;
      const dv = dirt[i];
      let r, g, b, ro;
      const edge = Math.min(lx, ly, tp - 1 - lx, tp - 1 - ly);
      if (lx < gw || ly < gw) {                      // grout
        const gsh = 0.75 + rng() * 0.3 - dv * 0.3;
        r = 96 * gsh; g = 94 * gsh; b = 84 * gsh; ro = 0.92;
      } else {
        const t = tint[ty * N + tx], h = hue[ty * N + tx];
        let sh = t * (0.96 + mott[i] * 0.07) + (rng() - 0.5) * 0.035;
        if (lx < gw + 1.5 * k || ly < gw + 1.5 * k) sh *= 1.10;               // lit top/left arris
        else if (lx > tp - 1 - 1.5 * k || ly > tp - 1 - 1.5 * k) sh *= 0.80;  // shadowed bottom/right arris
        // dirt creeping in from the grout lines
        const creep = smoothstep(4 * k, 0, edge - gw) * (0.15 + dv * 0.6);
        sh *= 1 - creep * 0.45;
        sh *= 1 - smoothstep(0.55, 0.9, dv) * 0.28;
        r = (146 + h) * sh; g = 151 * sh; b = (143 - h) * sh;
        ro = 0.2 + creep * 0.4 + smoothstep(0.55, 0.9, dv) * 0.35 + (rng() - 0.5) * 0.05;
      }
      d[p] = b255(r); d[p + 1] = b255(g); d[p + 2] = b255(b); d[p + 3] = 255;
      rd[p] = rd[p + 1] = rd[p + 2] = b255(ro * 255); rd[p + 3] = 255;
    }
  }
  cx.putImageData(img, 0, 0);
  rx.putImageData(rim, 0, 0);
  // cracked tiles (cracks stay inside their tile)
  for (let n = 0; n < 7; n++) {
    const tx = rng.int(0, N - 1), ty = rng.int(0, N - 1);
    const seedC = (o.seed * 91 + n * 17) >>> 0;
    for (const [ctx, c, a] of [[cx, [24, 24, 20], 0.7], [rx, [255, 255, 255], 0.7]]) {
      const cr = makeRng(seedC);
      ctx.save();
      ctx.beginPath(); ctx.rect(tx * tp + gw, ty * tp + gw, tp - gw, tp - gw); ctx.clip();
      const side = cr() < 0.5;
      crack(ctx, cr, tx * tp + (side ? 0 : cr() * tp), ty * tp + (side ? cr() * tp : 0), side ? (cr() - 0.5) : 1.57 + (cr() - 0.5), tp * 1.5, Math.max(0.8, k), c, a);
      ctx.restore();
    }
  }
  // chipped corners
  for (let n = 0; n < 9; n++) {
    const tx = rng.int(0, N - 1), ty = rng.int(0, N - 1), s = (3 + rng() * 6) * k;
    const x = tx * tp + gw, y = ty * tp + gw;
    cx.fillStyle = 'rgba(70,66,58,0.9)';
    cx.beginPath(); cx.moveTo(x, y); cx.lineTo(x + s * (1 + rng()), y); cx.lineTo(x + s * 0.4, y + s * 0.5); cx.lineTo(x, y + s * (1 + rng())); cx.fill();
  }
  // stains: rust-brown rings near a drain, dark seepage
  cx.globalCompositeOperation = 'multiply';
  for (let n = 0; n < 6; n++) {
    const x = rng() * S, y = rng() * S, r = (20 + rng() * 55) * k;
    stain(cx, S, S, rng, x, y, r, rng() < 0.4 ? [120, 84, 60] : [96, 100, 90], 0.12 + rng() * 0.14);
  }
  cx.globalCompositeOperation = 'source-over';
  return { color: col, rough: rgh };
}

/* ==================================================================== WALLS */

// All wall images are 3 m x 3 m; canvas row 0 is the ceiling line, the last row is the floor.
function genWall(S, o) {
  const rng = makeRng(o.seed);
  const k = S / 512, ppm = S / 3;
  const c = newCanvas(S, S), ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S), d = img.data;
  const mott = field(S, S, 4, 4, 4, o.seed + 1);
  const streak = field(S, S, 64, 2, 2, o.seed + 2);
  const dirt = field(S, S, 5, 4, 5, o.seed + 3, 0.55);
  const up = o.upper, lo = o.lower, rail = o.rail || [62, 86, 78], gr = o.grime;
  const skirt = o.skirt || [44, 50, 46];
  for (let y = 0; y < S; y++) {
    const h = (1 - (y + 0.5) / S) * 3;
    for (let x = 0; x < S; x++) {
      const i = y * S + x, p = i * 4, dv = dirt[i];
      let base, sh = 0.93 + mott[i] * 0.12 + (streak[i] - 0.5) * 0.05 + (rng() - 0.5) * 0.06;
      let yellow = 0;
      if (h < 0.10) {                                   // coved skirting
        base = skirt;
        sh *= h > 0.085 ? 1.35 : 0.9 + (h / 0.1) * 0.25;
      } else if (lo && h >= 1.06 && h <= 1.14) {        // dado rail
        base = rail;
        const t = (h - 1.06) / 0.08;
        sh *= t > 0.78 ? 1.45 : t < 0.22 ? 0.62 : 1.0 + (t - 0.5) * 0.25;
      } else if (lo && h < 1.06) {
        base = lo;
        sh *= 1 - 0.42 * Math.pow(smoothstep(0.96, 1.06, h), 2);   // shadow under the rail
      } else {
        base = up;
        yellow = 0.35 + dv * 0.9;
        if (lo) sh *= 1 - 0.2 * smoothstep(1.24, 1.14, h) * (0.4 + dv);   // dust line on top of the rail
      }
      // grime: climbing from the floor, hanging from the ceiling, blotches everywhere
      const gf = smoothstep(0.85, 0.08, h);
      sh *= 1 - gr * (0.04 + 0.42 * gf * gf) * (0.4 + dv * 0.9);
      const gt = smoothstep(2.5, 3.0, h);
      sh *= 1 - gr * 0.3 * gt * (0.4 + dv);
      sh *= 1 - gr * 0.15 * smoothstep(0.45, 0.95, dv);
      const r = base[0] * sh, g = base[1] * sh * (1 - yellow * 0.02 * gr), b = base[2] * sh * (1 - yellow * 0.12 * gr);
      d[p] = b255(r); d[p + 1] = b255(g); d[p + 2] = b255(b); d[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const Y = (h) => (1 - h / 3) * S;

  // water stains bleeding down from the ceiling: a soft yellowed curtain, then a few darker rivulets
  ctx.globalCompositeOperation = 'multiply';
  for (let n = 0; n < o.leaks; n++) {
    const x0 = rng() * S, wdt = (0.15 + rng() * 0.5) * ppm, len = (0.3 + rng() * 1.1) * ppm;
    const strips = Math.max(4, Math.round(wdt / (5 * k)));
    for (let s = 0; s < strips; s++) {
      const t = rng(), env = Math.sin(t * Math.PI);
      const sx = x0 + (t - 0.5) * wdt, l = len * (0.2 + env * 0.8) * (0.5 + rng() * 0.6), sw = (4 + rng() * 16) * k;
      const a = (0.035 + rng() * 0.06) * gr;
      const g = ctx.createLinearGradient(0, 0, 0, l);
      g.addColorStop(0, css([150, 126, 84], a * 1.4)); g.addColorStop(0.75, css([156, 132, 90], a)); g.addColorStop(0.94, css([128, 100, 60], a * 1.5)); g.addColorStop(1, css([150, 126, 84], 0));
      ctx.fillStyle = g;
      wrapDraw(ctx, S, S, sx, 0, sw, () => ctx.fillRect(sx - sw / 2, 0, sw, l));
    }
    const riv = 2 + (rng() * 4 | 0);
    for (let s = 0; s < riv; s++) {
      const sx = x0 + (rng() - 0.5) * wdt * 0.8, l = len * (0.5 + rng() * 0.75), sw = (1.2 + rng() * 2.2) * k, a = (0.14 + rng() * 0.16) * gr;
      const g = ctx.createLinearGradient(0, 0, 0, l);
      g.addColorStop(0, css([116, 92, 54], a)); g.addColorStop(0.85, css([122, 98, 60], a * 0.8)); g.addColorStop(1, css([116, 92, 54], 0));
      ctx.fillStyle = g;
      wrapDraw(ctx, S, S, sx, 0, sw, () => ctx.fillRect(sx - sw / 2, 0, sw, l));
    }
  }
  // drips under the rail and from random points
  for (let n = 0; n < o.drips; n++) {
    const x = rng() * S, y = lo && rng() < 0.6 ? Y(1.05) : rng() * S * 0.8, l = (0.06 + rng() * 0.4) * ppm, sw = (1 + rng() * 1.6) * k;
    const g = ctx.createLinearGradient(0, y, 0, y + l);
    g.addColorStop(0, 'rgba(70,64,48,' + (0.2 * gr) + ')'); g.addColorStop(1, 'rgba(70,64,48,0)');
    ctx.fillStyle = g; ctx.fillRect(x, y, sw, l);
  }
  // damp blotches low down
  for (let n = 0; n < o.damp; n++) {
    const x = rng() * S, y = Y(0.1 + rng() * 0.7), r = (0.1 + rng() * 0.25) * ppm;
    stain(ctx, S, S, rng, x, y, r, [70, 78, 60], 0.16 * gr, true, 6);
  }
  ctx.globalCompositeOperation = 'source-over';

  if (lo) {
    // trolley and bed-bumper damage on the gloss dado: long horizontal scrapes, chips down to the plaster
    for (let n = 0; n < 14; n++) {
      const y = Y(0.3 + rng() * 0.68), x = rng() * S, len = (0.08 + rng() * rng() * 0.6) * ppm, dark = rng() < 0.45;
      ctx.strokeStyle = dark ? 'rgba(22,24,22,' + (0.1 + rng() * 0.2) + ')' : 'rgba(196,200,184,' + (0.12 + rng() * 0.2) + ')';
      ctx.lineWidth = (0.8 + rng() * 2.2) * k; ctx.lineCap = 'round';
      const dy = (rng() - 0.5) * 6 * k;
      wrapDraw(ctx, S, S, x + len / 2, y, len, () => { ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + len / 2, y + dy, x + len, y + dy * 0.3); ctx.stroke(); });
    }
    for (let n = 0; n < 15; n++) {
      const band = rng();
      const h = band < 0.5 ? 0.45 + rng() * 0.45 : band < 0.8 ? 1.06 + rng() * 0.08 : 0.1 + rng() * 0.9;
      const x = rng() * S, y = Y(h), r = (1.2 + rng() * rng() * 5.5) * k;
      wrapDraw(ctx, S, S, x, y, r * 2, () => {
        const pts = 5 + (rng() * 4 | 0);
        const path = (ox, oy, s) => { ctx.beginPath(); for (let j = 0; j < pts; j++) { const a = j / pts * 6.283, rr = r * s * (0.55 + ((Math.sin(j * 12.9898 + n * 78.233) * 43758.5453) % 1 + 1) % 1 * 0.6); ctx.lineTo(x + ox + Math.cos(a) * rr * 1.5, y + oy + Math.sin(a) * rr); } ctx.closePath(); };
        ctx.fillStyle = 'rgba(20,28,24,0.55)'; path(0.8 * k, 0.9 * k, 1.05); ctx.fill();
        ctx.fillStyle = css(mix3([176, 174, 158], [128, 124, 108], rng()), 0.9); path(0, 0, 1); ctx.fill();
      });
    }
  }
  // hairline cracks in the plaster (a light twin offset by a texel gives them depth)
  for (let n = 0; n < o.cracks; n++) {
    const x = rng() * S, y = rng() < 0.6 ? 0 : Y(1.2 + rng() * 1.2);
    const ang = 1.57 + (rng() - 0.5) * 0.8, len = (0.25 + rng() * 0.5) * ppm, lw = Math.max(0.7, 0.8 * k);
    const sd = (o.seed * 13 + n * 101) >>> 0;
    wrapDraw(ctx, S, S, x, y + len / 2, len, () => {
      ctx.save(); ctx.translate(0.9 * k, 0.9 * k);
      crack(ctx, makeRng(sd), x, y, ang, len, lw, [232, 230, 212], 0.16);
      ctx.restore();
      crack(ctx, makeRng(sd), x, y, ang, len, lw, [30, 30, 24], 0.34);
    });
  }
  // greasy hand-height smudges on the upper wall
  ctx.globalCompositeOperation = 'multiply';
  for (let n = 0; n < o.smudges; n++) {
    const x = rng() * S, y = Y(1.2 + rng() * 0.5), r = (0.06 + rng() * 0.16) * ppm;
    stain(ctx, S, S, rng, x, y, r, [128, 118, 96], 0.10 * gr, true, 5);
  }
  ctx.globalCompositeOperation = 'source-over';
  return { color: c };
}

function genWallTile(S, o) {
  const N = 20, tp = S / N, k = tp / 34;              // 15 cm tiles over 3 m
  const rng = makeRng(o.seed);
  const c = newCanvas(S, S), ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S), d = img.data;
  const dirt = field(S, S, 5, 4, 5, o.seed + 1, 0.55);
  const gw = Math.max(1, Math.round(tp * 0.06));
  const tint = new Float32Array(N * N), kind = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) { tint[i] = 0.93 + rng() * 0.1; kind[i] = rng() < 0.012 ? 1 : 0; }
  for (let y = 0; y < S; y++) {
    const ty = Math.floor(y / tp), ly = y - ty * tp, h = (1 - (y + 0.5) / S) * 3;
    const gf = smoothstep(1.0, 0.0, h), gt = smoothstep(2.4, 3.0, h);
    for (let x = 0; x < S; x++) {
      const tx = Math.floor(x / tp), lx = x - tx * tp, i = y * S + x, p = i * 4, dv = dirt[i];
      let r, g, b;
      if (lx < gw || ly < gw) {                       // grout: grey, mouldy toward the floor
        const sh = (0.7 + rng() * 0.25) * (1 - gf * 0.5 * (0.5 + dv)) * (1 - dv * 0.25);
        r = 122 * sh; g = 120 * sh * (1 + gf * 0.06); b = 106 * sh;
      } else if (kind[ty * N + tx] === 1) {           // missing tile: combed adhesive
        const sh = 0.75 + 0.2 * Math.sin(lx * 1.9 / k) + (rng() - 0.5) * 0.2;
        r = 92 * sh; g = 86 * sh; b = 72 * sh;
        if (lx < gw + 2 * k || ly < gw + 2 * k) { r *= 0.5; g *= 0.5; b *= 0.5; }
      } else {
        let sh = tint[ty * N + tx] + (rng() - 0.5) * 0.025;
        const fx = lx / tp, fy = ly / tp;
        sh *= 1.04 - 0.07 * (fx + fy) * 0.5;                                // soft glaze gradient
        if (lx < gw + 1.6 * k || ly < gw + 1.6 * k) sh *= 1.09;             // pillowed, lit edge
        else if (lx > tp - 1 - 1.6 * k || ly > tp - 1 - 1.6 * k) sh *= 0.84;
        sh *= 1 - (0.04 + gf * gf * 0.34) * (0.35 + dv * 0.9) * o.grime;
        sh *= 1 - gt * 0.22 * (0.4 + dv) * o.grime;
        sh *= 1 - smoothstep(0.5, 0.95, dv) * 0.12 * o.grime;
        r = 198 * sh; g = 203 * sh; b = 192 * sh * (1 - dv * 0.08);
      }
      d[p] = b255(r); d[p + 1] = b255(g); d[p + 2] = b255(b); d[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  // cracked tiles
  for (let n = 0; n < 9; n++) {
    const tx = rng.int(0, N - 1), ty = rng.int(0, N - 1);
    ctx.save();
    ctx.beginPath(); ctx.rect(tx * tp + gw, ty * tp + gw, tp - gw, tp - gw); ctx.clip();
    crack(ctx, rng, tx * tp + rng() * tp, ty * tp, 1.57 + (rng() - 0.5), tp * 1.4, Math.max(0.7, 0.8 * k), [40, 40, 34], 0.7);
    ctx.restore();
  }
  // rust and dirty water running down from grout joints
  ctx.globalCompositeOperation = 'multiply';
  for (let n = 0; n < 11; n++) {
    const x = rng.int(0, N - 1) * tp + gw / 2 + (rng() - 0.5) * 3 * k, y = rng.int(0, N - 2) * tp, l = (0.5 + rng() * 3.2) * tp, sw = (1.5 + rng() * 3.5) * k;
    const rust = rng() < 0.55;
    const g = ctx.createLinearGradient(0, y, 0, y + l);
    g.addColorStop(0, css(rust ? [140, 86, 48] : [100, 100, 84], 0.42 * o.grime)); g.addColorStop(1, css(rust ? [150, 100, 60] : [100, 100, 84], 0));
    ctx.fillStyle = g;
    wrapDraw(ctx, S, S, x, y, sw + 2, () => { ctx.fillRect(x - sw / 2, y, sw, l); ctx.fillRect(x - sw * 0.2, y, sw * 0.4, l * 1.25); });
  }
  ctx.globalCompositeOperation = 'source-over';
  return { color: c };
}

function genWallDark(S, o) {
  // painted concrete block: 8 blocks of 0.375 m x 15 courses of 0.2 m, dark institutional green-grey, damp
  const rng = makeRng(o.seed);
  const k = S / 512, ppm = S / 3;
  const c = newCanvas(S, S), ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S), d = img.data;
  const mott = field(S, S, 6, 6, 5, o.seed + 1, 0.6);
  const dirt = field(S, S, 4, 3, 5, o.seed + 2, 0.55);
  const pit = field(S, S, 96, 96, 1, o.seed + 3);
  const ch = S / 15, bl = S / 8, mw = Math.max(1, Math.round(2 * k));
  for (let y = 0; y < S; y++) {
    const cy = Math.floor(y / ch), ly = y - cy * ch, h = (1 - (y + 0.5) / S) * 3;
    const off = (cy & 1) ? bl / 2 : 0;
    for (let x = 0; x < S; x++) {
      const i = y * S + x, p = i * 4, dv = dirt[i];
      const xx = (x + off) % S, lx = xx - Math.floor(xx / bl) * bl;
      let sh = 0.8 + mott[i] * 0.34 + (rng() - 0.5) * 0.06;
      if (pit[i] > 0.86) sh *= 0.72;                                   // pores in the block
      if (lx < mw || ly < mw) sh *= 0.62;                              // recessed mortar joint
      else if (lx < mw + 1.5 * k || ly < mw + 1.5 * k) sh *= 1.12;
      const gf = smoothstep(1.1, 0.0, h);
      sh *= 1 - (0.1 + 0.5 * gf * gf) * (0.3 + dv);
      sh *= 1 - smoothstep(0.5, 0.9, dv) * 0.24;
      sh *= 1 - smoothstep(2.3, 3.0, h) * 0.3 * (0.5 + dv);
      let r = 78 * sh, g = 90 * sh, b = 82 * sh;
      // efflorescence: white salts blooming out of damp patches near the floor
      const salt = smoothstep(0.62, 0.85, mott[i]) * smoothstep(1.3, 0.2, h) * (0.12 + pit[i] * 0.3);
      r += salt * 90; g += salt * 92; b += salt * 84;
      d[p] = b255(r); d[p + 1] = b255(g); d[p + 2] = b255(b); d[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  ctx.globalCompositeOperation = 'multiply';
  for (let n = 0; n < 9; n++) {       // long dark tide marks from leaking pipes above
    const x = rng() * S, l = (0.5 + rng() * 2.2) * ppm, sw = (3 + rng() * 14) * k;
    const g = ctx.createLinearGradient(0, 0, 0, l);
    g.addColorStop(0, 'rgba(50,48,36,0.5)'); g.addColorStop(0.8, 'rgba(60,58,44,0.32)'); g.addColorStop(1, 'rgba(60,58,44,0)');
    ctx.fillStyle = g;
    wrapDraw(ctx, S, S, x, 0, sw, () => ctx.fillRect(x, 0, sw, l));
  }
  for (let n = 0; n < 7; n++) stain(ctx, S, S, rng, rng() * S, S * (0.5 + rng() * 0.5), (0.12 + rng() * 0.3) * ppm, [40, 52, 40], 0.22, true, 6);
  ctx.globalCompositeOperation = 'source-over';
  return { color: c };
}

/* ================================================================== CEILING */

function genCeiling(S, o) {
  const N = 4, tp = S / N, k = S / 512;
  const rng = makeRng(o.seed);
  const c = newCanvas(S, S), ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S), d = img.data;
  const mott = field(S, S, 8, 8, 4, o.seed + 1);
  const tb = Math.max(1, Math.round(3 * k));                 // half width of the T-bar
  const tint = new Float32Array(N * N), warm = new Float32Array(N * N), sag = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) { tint[i] = 0.9 + rng() * 0.12; warm[i] = rng() * 0.05; sag[i] = rng() < 0.2 ? 0.1 + rng() * 0.1 : 0; }
  const old = rng.int(0, N * N - 1); tint[old] = 0.84; warm[old] = 0.09;
  for (let y = 0; y < S; y++) {
    const ty = Math.floor(y / tp), ly = y - ty * tp;
    for (let x = 0; x < S; x++) {
      const tx = Math.floor(x / tp), lx = x - tx * tp, i = y * S + x, p = i * 4;
      const ex = Math.min(lx, tp - lx), ey = Math.min(ly, tp - ly), e = Math.min(ex, ey);
      let r, g, b;
      if (e < tb) {                                            // painted steel T-bar
        const sh = 0.86 + (rng() - 0.5) * 0.05 - (e < 1 ? 0.12 : 0);
        r = 178 * sh; g = 178 * sh; b = 166 * sh;
      } else {
        const t = ty * N + tx;
        let sh = tint[t] * (0.94 + mott[i] * 0.1) + (rng() - 0.5) * 0.05;
        if (e < tb + 2 * k) sh *= 0.62;                        // shadow where the tile sits in the grid
        else if (e < tb + 5 * k) sh *= 0.88;
        if (sag[t]) sh *= 1 - sag[t] * (1 - Math.min(1, e / (tp * 0.5))) * ((lx + ly) / tp * 0.5 + 0.3);
        r = 186 * sh; g = 184 * sh * (1 - warm[t] * 0.3); b = 170 * sh * (1 - warm[t]);
      }
      d[p] = b255(r); d[p + 1] = b255(g); d[p + 2] = b255(b); d[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  // fissures and pinholes of mineral-fibre tiles
  const per = Math.round(230 * Math.max(0.4, k * k));
  ctx.lineCap = 'round';
  for (let ty = 0; ty < N; ty++) for (let tx = 0; tx < N; tx++) {
    const x0 = tx * tp + tb + 3 * k, y0 = ty * tp + tb + 3 * k, sz = tp - 2 * tb - 6 * k;
    for (let n = 0; n < per; n++) {
      const x = x0 + rng() * sz, y = y0 + rng() * sz;
      if (rng() < 0.55) {
        ctx.fillStyle = 'rgba(40,38,30,' + (0.25 + rng() * 0.4) + ')';
        ctx.fillRect(x, y, Math.max(1, k), Math.max(1, k));
        ctx.fillStyle = 'rgba(255,255,245,0.10)'; ctx.fillRect(x + k, y + k, Math.max(1, k), Math.max(1, k));
      } else {
        const a = rng() * 3.1416, l = (1.5 + rng() * 5) * k;
        ctx.strokeStyle = 'rgba(46,44,34,' + (0.22 + rng() * 0.33) + ')'; ctx.lineWidth = (0.7 + rng() * 0.9) * k;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + Math.cos(a + 0.6) * l * 0.5, y + Math.sin(a + 0.6) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
      }
    }
  }
  // water stains, each clipped to its own tile (they stop at the grid, as real ones do)
  const stained = [];
  while (stained.length < o.stains) { const t = rng.int(0, N * N - 1); if (!stained.includes(t)) stained.push(t); }
  for (const t of stained) {
    const tx = t % N, ty = (t / N) | 0;
    ctx.save();
    ctx.beginPath(); ctx.rect(tx * tp + tb, ty * tp + tb, tp - 2 * tb, tp - 2 * tb); ctx.clip();
    const cxp = tx * tp + tp * (0.1 + rng() * 0.8), cyp = ty * tp + tp * (0.1 + rng() * 0.8);
    waterRing(ctx, rng, cxp, cyp, tp * (0.2 + rng() * 0.25), 0.3);
    ctx.restore();
  }
  return { color: c };
}

/** Brown water stain with darker tide-mark rims, drawn with multiply. */
function waterRing(ctx, rng, x, y, r, strength) {
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  const lobes = [];
  const n = 9;
  for (let i = 0; i < n; i++) lobes.push(0.7 + rng() * 0.5);
  const shape = (s) => {
    ctx.beginPath();
    for (let i = 0; i <= 48; i++) {
      const a = i / 48 * 6.283, f = a / 6.283 * n, i0 = Math.floor(f) % n, i1 = (i0 + 1) % n, t = f - Math.floor(f);
      const rr = r * s * lerp(lobes[i0], lobes[i1], t * t * (3 - 2 * t));
      ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.closePath();
  };
  for (let ring = 0; ring < 2; ring++) {
    const s = 1 - ring * 0.38;
    shape(s);
    ctx.fillStyle = css([168, 138, 86], strength * (0.34 + ring * 0.1)); ctx.fill();
    ctx.strokeStyle = css([110, 82, 40], strength * (ring ? 0.16 : 0.55)); ctx.lineWidth = Math.max(1, r * (ring ? 0.09 : 0.045)); ctx.stroke();
  }
  softBlob(ctx, x, y, r * 0.5, [120, 96, 54], strength * 0.5);
  ctx.restore();
}

/* ==================================================================== DOORS */

/** Fill ImageData pixels with wood grain. Tileable when o.rings is an integer. */
function woodPixels(d, W, H, o) {
  const vertical = o.vertical !== false;
  const warp = vertical ? field(W, H, 3, 1, 3, o.seed + 1) : field(W, H, 1, 3, 3, o.seed + 1);
  const fine = vertical ? field(W, H, 96, 2, 2, o.seed + 2) : field(W, H, 2, 96, 2, o.seed + 2);
  const rng = makeRng(o.seed + 3);
  const con = o.contrast ?? 1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, p = i * 4;
    const across = vertical ? x / W : y / H;
    const ring = 0.5 + 0.5 * Math.sin((across * o.rings + warp[i] * 2.6) * 6.283);
    const m = clamp01((ring * ring * 0.45 + fine[i] * 0.55) * con);
    const n = 1 + (rng() - 0.5) * 0.04;
    d[p] = b255(lerp(o.base[0], o.dark[0], m) * n);
    d[p + 1] = b255(lerp(o.base[1], o.dark[1], m) * n);
    d[p + 2] = b255(lerp(o.base[2], o.dark[2], m) * n);
    d[p + 3] = 255;
  }
}

/** Irregular paint chip showing what is underneath, with a hard shadow on the lower-right lip. */
function paintChip(ctx, rng, x, y, r, under, k) {
  const pts = 5 + (rng() * 5 | 0), rr = [];
  for (let j = 0; j < pts; j++) rr.push(0.5 + rng() * 0.7);
  const sx = 0.7 + rng() * 0.9;
  const path = (ox, oy, s) => { ctx.beginPath(); for (let j = 0; j < pts; j++) { const a = j / pts * 6.283; ctx.lineTo(x + ox + Math.cos(a) * r * s * rr[j] * sx, y + oy + Math.sin(a) * r * s * rr[j]); } ctx.closePath(); };
  ctx.fillStyle = 'rgba(240,240,225,0.35)'; path(-0.8 * k, -0.8 * k, 1.04); ctx.fill();
  ctx.fillStyle = 'rgba(10,14,12,0.6)'; path(0.8 * k, 0.9 * k, 1.03); ctx.fill();
  ctx.fillStyle = css(under, 0.95); path(0, 0, 1); ctx.fill();
}

/** Grime every used door collects: dark edges, greasy hand zones, dirt at the bottom, a few knocks. */
function doorWear(ctx, W, H, rng, k, amount = 1) {
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  let g = ctx.createLinearGradient(0, 0, W * 0.07, 0);
  g.addColorStop(0, 'rgba(60,52,38,' + 0.4 * amount + ')'); g.addColorStop(1, 'rgba(60,52,38,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W * 0.07, H);
  g = ctx.createLinearGradient(W, 0, W * 0.93, 0);
  g.addColorStop(0, 'rgba(60,52,38,' + 0.4 * amount + ')'); g.addColorStop(1, 'rgba(60,52,38,0)');
  ctx.fillStyle = g; ctx.fillRect(W * 0.93, 0, W * 0.07, H);
  g = ctx.createLinearGradient(0, 0, 0, H * 0.04);
  g.addColorStop(0, 'rgba(50,46,36,' + 0.35 * amount + ')'); g.addColorStop(1, 'rgba(50,46,36,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H * 0.04);
  g = ctx.createLinearGradient(0, H, 0, H * 0.72);
  g.addColorStop(0, 'rgba(44,40,30,' + 0.5 * amount + ')'); g.addColorStop(1, 'rgba(44,40,30,0)');
  ctx.fillStyle = g; ctx.fillRect(0, H * 0.72, W, H * 0.28);
  // hands: both stiles at handle height and the push zone in the middle
  const hy = H * 0.5;
  for (const [x, r, a] of [[W * 0.9, 34, 0.2], [W * 0.1, 30, 0.14], [W * 0.62, 44, 0.10], [W * 0.84, 22, 0.2]]) {
    stain(ctx, W, H, rng, x, hy + (rng() - 0.5) * 40 * k, r * k, [96, 84, 62], a * amount, false, 7);
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.lineCap = 'round';
  for (let n = 0; n < 26 * amount; n++) {
    const x = rng() * W, y = H * (0.3 + rng() * 0.6), len = (6 + rng() * 40) * k, a = (rng() - 0.5) * 0.9 + (rng() < 0.3 ? 1.57 : 0);
    ctx.strokeStyle = rng() < 0.5 ? 'rgba(20,18,14,' + (0.12 + rng() * 0.25) + ')' : 'rgba(236,232,212,' + (0.08 + rng() * 0.16) + ')';
    ctx.lineWidth = (0.6 + rng() * 1.2) * k;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); ctx.stroke();
  }
  ctx.restore();
}

/** Brushed steel kick plate painted into the lowest 12.5 % of a door. */
function kickPlate(ctx, W, H, rng, k) {
  const y0 = Math.round(H * 0.875), x0 = Math.round(W * 0.04), w = W - 2 * x0, h = H - y0 - Math.round(H * 0.012);
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.fillRect(x0 - 1, y0 - 2 * k, w + 3 * k, h + 4 * k);
  const g = ctx.createLinearGradient(0, y0, 0, y0 + h);
  g.addColorStop(0, '#a7adab'); g.addColorStop(0.45, '#858b89'); g.addColorStop(1, '#565a58');
  ctx.fillStyle = g; ctx.fillRect(x0, y0, w, h);
  ctx.beginPath(); ctx.rect(x0, y0, w, h); ctx.clip();
  for (let n = 0; n < 150; n++) {
    const y = y0 + rng() * h;
    ctx.strokeStyle = rng() < 0.5 ? 'rgba(255,255,255,' + (0.03 + rng() * 0.09) + ')' : 'rgba(0,0,0,' + (0.03 + rng() * 0.1) + ')';
    ctx.lineWidth = Math.max(0.5, 0.7 * k);
    const xa = x0 + rng() * w;
    ctx.beginPath(); ctx.moveTo(xa, y); ctx.lineTo(xa + (20 + rng() * 120) * k, y); ctx.stroke();
  }
  for (let n = 0; n < 22; n++) {         // boot and trolley marks
    const x = x0 + rng() * w, y = y0 + h * (0.2 + rng() * 0.8), len = (6 + rng() * 26) * k, a = (rng() - 0.5) * 1.2;
    ctx.strokeStyle = 'rgba(12,12,12,' + (0.15 + rng() * 0.35) + ')'; ctx.lineWidth = (1 + rng() * 3) * k; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); ctx.stroke();
  }
  for (let n = 0; n < 4; n++) {          // dents
    const x = x0 + rng() * w, y = y0 + rng() * h, r = (5 + rng() * 9) * k;
    softBlob(ctx, x + r * 0.2, y + r * 0.25, r, [0, 0, 0], 0.28); softBlob(ctx, x - r * 0.25, y - r * 0.3, r * 0.7, [255, 255, 255], 0.16);
  }
  ctx.globalCompositeOperation = 'multiply';
  const gd = ctx.createLinearGradient(0, y0 + h, 0, y0 + h * 0.4);
  gd.addColorStop(0, 'rgba(50,44,30,0.6)'); gd.addColorStop(1, 'rgba(50,44,30,0)');
  ctx.fillStyle = gd; ctx.fillRect(x0, y0, w, h);
  ctx.restore();
  ctx.fillStyle = 'rgba(236,242,236,0.6)'; ctx.fillRect(x0, y0, w, Math.max(1, k));
  ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(x0, y0 + h - Math.max(1, k), w, Math.max(1, k));
  const sr = Math.max(1.6, 2.4 * k), in_ = 7 * k;
  for (const fx of [0, 0.5, 1]) for (const fy of [0, 1]) screw(ctx, x0 + in_ + (w - 2 * in_) * fx, y0 + in_ + (h - 2 * in_) * fy, sr);
}

function genDoorBirch(W, H, o) {
  const rng = makeRng(o.seed), k = W / 256;
  const c = newCanvas(W, H), ctx = c.getContext('2d');
  const img = ctx.createImageData(W, H);
  woodPixels(img.data, W, H, { base: [198, 180, 142], dark: [150, 124, 86], seed: o.seed, rings: 5, vertical: true, contrast: 0.9 });
  ctx.putImageData(img, 0, 0);
  // book-matched veneer leaves: a faint joint down the middle and a slight tone step
  ctx.fillStyle = 'rgba(120,90,40,0.07)'; ctx.fillRect(W / 2, 0, W / 2, H);
  ctx.fillStyle = 'rgba(60,40,16,0.25)'; ctx.fillRect(W / 2 - 0.5, 0, Math.max(1, k), H);
  // yellowed lacquer, worn through to pale wood where hands and trolleys go
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = 'rgba(214,194,146,0.25)'; ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = 'source-over';
  for (let n = 0; n < 5; n++) stain(ctx, W, H, rng, W * (0.15 + rng() * 0.7), H * (0.6 + rng() * 0.24), (16 + rng() * 26) * k, [226, 212, 176], 0.10, false, 5);
  doorWear(ctx, W, H, rng, k, 1);
  // trolley rash just above the kick plate
  for (let n = 0; n < 22; n++) {
    const x = rng() * W, y = H * (0.66 + rng() * 0.2), len = (10 + rng() * 60) * k;
    ctx.strokeStyle = rng() < 0.6 ? 'rgba(28,22,14,' + (0.15 + rng() * 0.3) + ')' : 'rgba(236,226,196,' + (0.15 + rng() * 0.25) + ')';
    ctx.lineWidth = (0.7 + rng() * 1.8) * k; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + len, y + (rng() - 0.5) * 5 * k); ctx.stroke();
  }
  kickPlate(ctx, W, H, rng, k);
  return { color: c };
}

function genDoorTeal(W, H, o) {
  const rng = makeRng(o.seed), k = W / 256;
  const c = newCanvas(W, H), ctx = c.getContext('2d');
  const img = ctx.createImageData(W, H), d = img.data;
  const brush = field(W, H, 80, 2, 2, o.seed + 1);
  const mott = field(W, H, 3, 6, 4, o.seed + 2);
  for (let i = 0, p = 0; i < W * H; i++, p += 4) {
    const sh = 0.86 + mott[i] * 0.2 + (brush[i] - 0.5) * 0.09 + (rng() - 0.5) * 0.03;
    d[p] = b255(50 * sh); d[p + 1] = b255(108 * sh); d[p + 2] = b255(106 * sh * (1 - mott[i] * 0.06)); d[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // runs and sags in the gloss
  for (let n = 0; n < 9; n++) {
    const x = rng() * W, y = rng() * H * 0.7, l = (20 + rng() * 80) * k;
    const g = ctx.createLinearGradient(0, y, 0, y + l);
    g.addColorStop(0, 'rgba(120,180,170,0)'); g.addColorStop(0.9, 'rgba(120,180,170,0.14)'); g.addColorStop(1, 'rgba(10,30,30,0.2)');
    ctx.fillStyle = g; ctx.fillRect(x, y, (1.5 + rng() * 2) * k, l);
  }
  // chipped paint: edges, lock side, low down — cream primer, then bare wood in the bigger ones
  for (let n = 0; n < 60; n++) {
    const z = rng();
    let x, y;
    if (z < 0.4) { x = rng() < 0.5 ? rng() * W * 0.05 : W - rng() * W * 0.05; y = rng() * H; }
    else if (z < 0.75) { x = rng() * W; y = H * (0.6 + rng() * 0.27); }
    else { x = W * (0.7 + rng() * 0.3); y = H * (0.4 + rng() * 0.2); }
    const r = (1.2 + rng() * rng() * 9) * k;
    paintChip(ctx, rng, x, y, r, r > 5 * k ? [132, 104, 70] : [186, 180, 156], k);
    if (r > 5 * k) paintChip(ctx, rng, x + r * 0.2, y, r * 0.45, [96, 74, 48], k * 0.5);
  }
  doorWear(ctx, W, H, rng, k, 1.1);
  kickPlate(ctx, W, H, rng, k);
  return { color: c };
}

function genDoorSteel(W, H, o) {
  const rng = makeRng(o.seed), k = W / 256;
  const c = newCanvas(W, H), ctx = c.getContext('2d');
  const img = ctx.createImageData(W, H), d = img.data;
  const mott = field(W, H, 4, 8, 4, o.seed + 1);
  const rust = field(W, H, 5, 10, 5, o.seed + 2, 0.6);
  const brush = field(W, H, 2, 128, 2, o.seed + 3);
  // two pressed panels
  const panels = [[0.1, 0.06, 0.9, 0.46], [0.1, 0.54, 0.9, 0.94]];
  const bw = 4 * k;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, p = i * 4, v = y / H;
    let sh = 0.84 + mott[i] * 0.2 + (brush[i] - 0.5) * 0.08 + (rng() - 0.5) * 0.04;
    for (const pn of panels) {
      const dl = x - pn[0] * W, dr = pn[2] * W - x, dt = y - pn[1] * H, db = pn[3] * H - y, m = Math.min(dl, dr, dt, db);
      if (m >= 0 && m < bw) sh *= m === dt ? 0.66 : m === dl ? 0.84 : m === db ? 1.26 : 1.12;
      else if (m >= bw) sh *= 0.95;
    }
    let r = 112 * sh, g = 122 * sh, b = 120 * sh;
    // rust eating up from the bottom and blooming in patches
    const ru = clamp01(smoothstep(0.7, 0.9, rust[i] + smoothstep(0.62, 1.0, v) * 0.34 + smoothstep(0.06, 0, Math.min(x, W - 1 - x) / W) * 0.12));
    if (ru > 0) {
      const t = 0.55 + rust[i] * 0.6 + (rng() - 0.5) * 0.25;
      r = lerp(r, 80 * t, ru); g = lerp(g, 54 * t, ru); b = lerp(b, 38 * t, ru);
    }
    d[p] = b255(r); d[p + 1] = b255(g); d[p + 2] = b255(b); d[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // rivets round the frame, each weeping a little rust
  const rv = Math.max(1.6, 2.6 * k);
  const rivet = (x, y) => {
    if (rng() < 0.45) {
      const l = (8 + rng() * 46) * k, g = ctx.createLinearGradient(0, y, 0, y + l);
      g.addColorStop(0, 'rgba(96,54,28,0.4)'); g.addColorStop(1, 'rgba(96,54,28,0)');
      ctx.fillStyle = g; ctx.fillRect(x - rv * 0.6, y, rv * 1.2, l);
    }
    screw(ctx, x, y, rv, false);
  };
  for (let n = 0; n < 9; n++) { const y = H * (0.03 + n * 0.1175); rivet(W * 0.045, y); rivet(W * 0.955, y); }
  for (let n = 1; n < 4; n++) { const x = W * (0.045 + n * 0.2275); rivet(x, H * 0.03); rivet(x, H * 0.97); rivet(x, H * 0.5); }
  // dents and long gouges
  for (let n = 0; n < 5; n++) {
    const x = rng() * W, y = H * (0.3 + rng() * 0.6), r = (8 + rng() * 16) * k;
    softBlob(ctx, x + r * 0.2, y + r * 0.25, r, [0, 0, 0], 0.25); softBlob(ctx, x - r * 0.3, y - r * 0.3, r * 0.7, [255, 255, 255], 0.12);
  }
  doorWear(ctx, W, H, rng, k, 1.2);
  return { color: c };
}

// THE ROOM. An older, heavier, four-panel door: bone-white paint flaking away from a dark oxblood coat
// and bare wood, something dark wicking up from the threshold, a number plate that was taken off, and
// fingernail scratches around the handle (u ~ 0.88, v ~ 0.48) that run all the way down.
function genDoorRoom(W, H, o) {
  const rng = makeRng(o.seed), k = W / 256;
  const c = newCanvas(W, H), ctx = c.getContext('2d');
  const img = ctx.createImageData(W, H), d = img.data;
  const peelA = field(W, H, 2, 4, 3, o.seed + 1, 0.5), peelB = field(W, H, 7, 14, 4, o.seed + 6, 0.6);
  const peel = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) peel[i] = peelA[i] * 0.45 + peelB[i] * 0.55;
  const peel2 = field(W, H, 5, 10, 3, o.seed + 2);
  const brush = field(W, H, 72, 2, 2, o.seed + 3);
  const mott = field(W, H, 3, 5, 4, o.seed + 4);
  const grain = field(W, H, 90, 3, 2, o.seed + 5);
  const panels = [[0.12, 0.075, 0.455, 0.495], [0.545, 0.075, 0.88, 0.495], [0.12, 0.585, 0.455, 0.915], [0.545, 0.585, 0.88, 0.915]];
  const shade = new Float32Array(W * H).fill(1), mould = new Float32Array(W * H);
  const bw = 6 * k;
  for (const pn of panels) {
    const x0 = Math.round(pn[0] * W), x1 = Math.round(pn[2] * W), y0 = Math.round(pn[1] * H), y1 = Math.round(pn[3] * H);
    const pad = Math.round(bw * 1.5);
    for (let y = y0 - pad; y < y1 + pad; y++) for (let x = x0 - pad; x < x1 + pad; x++) {
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const i = y * W + x, dl = x - x0, dr = x1 - 1 - x, dt = y - y0, db = y1 - 1 - y, m = Math.min(dl, dr, dt, db);
      if (m < 0) { mould[i] = Math.max(mould[i], 1 + m / pad); continue; }
      mould[i] = Math.max(mould[i], 1 - Math.min(1, m / (bw * 3.5)));
      if (m < bw) shade[i] = m === dt ? 0.5 : m === dl ? 0.78 : m === db ? 1.3 : 1.14;          // moulding slopes inward
      else if (m < bw * 2.2) shade[i] = 0.9;                                                      // flat recess
      else if (m < bw * 3.2) shade[i] = m === dt ? 1.22 : m === dl ? 1.1 : m === db ? 0.66 : 0.84;  // raised field
      else shade[i] = 1.0;
    }
  }
  const T = 0.635;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, p = i * 4, v = y / H;
    const e = Math.min(x, W - 1 - x) / W;
    const m = peel[i] + 0.15 * smoothstep(0.10, 0, e) + 0.24 * smoothstep(0.7, 1, v) + 0.09 * mould[i] + 0.06 * smoothstep(0.05, 0, v);
    const xa = x > 0 ? i - 1 : i, xb = x < W - 1 ? i + 1 : i, ya = y > 0 ? i - W : i, yb = y < H - 1 ? i + W : i;
    const gx = peel[xb] - peel[xa], gy = peel[yb] - peel[ya];
    const s = -(gx * 0.6 + gy * 0.8) / (Math.hypot(gx, gy) + 1e-5);
    let r, g, b, sh;
    if (m <= T) {                                    // the top coat
      sh = 0.84 + mott[i] * 0.2 + (brush[i] - 0.5) * 0.08 + (rng() - 0.5) * 0.035;
      const yl = mott[i] * mott[i] * 0.6;
      r = lerp(176, 150, yl); g = lerp(172, 140, yl); b = lerp(148, 98, yl);
      if (m > T - 0.05) sh *= 1 + 0.34 * s * ((m - (T - 0.05)) / 0.05);    // curling lip of a flake
    } else {
      sh = 0.72 + mott[i] * 0.42 + (rng() - 0.5) * 0.06;
      if (peel2[i] > 0.6 && m > T + 0.025) {         // down to the wood
        const t = grain[i];
        r = lerp(92, 54, t); g = lerp(74, 42, t); b = lerp(54, 30, t);
      } else {                                       // the older colour
        r = 82; g = 25; b = 22;
        if (peel2[i] < 0.3) { r = 62; g = 18; b = 18; }
      }
      if (m < T + 0.04 && s < 0) sh *= 1 - 0.6 * (-s) * (1 - (m - T) / 0.04);   // shadow of the paint edge
    }
    sh *= shade[i];
    d[p] = b255(r * sh); d[p + 1] = b255(g * sh); d[p + 2] = b255(b * sh); d[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // crazed paint
  for (let n = 0; n < 46; n++) crack(ctx, rng, rng() * W, rng() * H, rng() * 6.283, (10 + rng() * 34) * k, Math.max(0.5, 0.6 * k), [52, 30, 22], 0.3);
  // the number plate that used to be here: unfaded old paint, two empty screw holes
  {
    const pw = W * 0.26, ph = H * 0.03, px = W / 2 - pw / 2, py = H * 0.022;
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(px - k, py - k, pw + 2 * k, ph + 2 * k);
    ctx.fillStyle = 'rgba(92,26,22,0.95)'; ctx.fillRect(px, py, pw, ph);
    ctx.fillStyle = 'rgba(230,226,200,0.35)'; ctx.fillRect(px, py + ph, pw, Math.max(1, k));
    for (const fx of [0.1, 0.9]) { ctx.fillStyle = '#0a0706'; ctx.beginPath(); ctx.arc(px + pw * fx, py + ph / 2, Math.max(1.2, 1.6 * k), 0, 6.283); ctx.fill(); }
  }
  // something dark wicking up from the threshold and in from the edges
  ctx.globalCompositeOperation = 'multiply';
  for (let x = 0; x < W;) {
    const sw = (2 + rng() * 8) * k, hgt = H * (0.05 + Math.pow(rng(), 1.6) * 0.34);
    const g = ctx.createLinearGradient(0, H, 0, H - hgt);
    g.addColorStop(0, 'rgba(26,18,12,0.8)'); g.addColorStop(0.5, 'rgba(40,26,16,0.42)'); g.addColorStop(1, 'rgba(40,26,16,0)');
    ctx.fillStyle = g; ctx.fillRect(x, H - hgt, sw + 1, hgt);
    x += sw;
  }
  let g = ctx.createLinearGradient(0, H, 0, H * 0.55);
  g.addColorStop(0, 'rgba(30,22,14,0.55)'); g.addColorStop(1, 'rgba(30,22,14,0)');
  ctx.fillStyle = g; ctx.fillRect(0, H * 0.55, W, H * 0.45);
  for (const [gx0, gx1] of [[0, W * 0.09], [W, W * 0.91]]) {
    g = ctx.createLinearGradient(gx0, 0, gx1, 0);
    g.addColorStop(0, 'rgba(40,30,20,0.6)'); g.addColorStop(1, 'rgba(40,30,20,0)');
    ctx.fillStyle = g; ctx.fillRect(Math.min(gx0, gx1), 0, Math.abs(gx1 - gx0), H);
  }
  g = ctx.createLinearGradient(0, 0, 0, H * 0.06);
  g.addColorStop(0, 'rgba(40,30,20,0.5)'); g.addColorStop(1, 'rgba(40,30,20,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H * 0.06);
  // long dirty runs from the mouldings
  for (let n = 0; n < 16; n++) {
    const pn = panels[n & 3], x = (pn[0] + rng() * (pn[2] - pn[0])) * W, y = pn[3] * H - 2 * k, l = (10 + rng() * 60) * k;
    const gg = ctx.createLinearGradient(0, y, 0, y + l);
    gg.addColorStop(0, 'rgba(48,36,22,0.45)'); gg.addColorStop(1, 'rgba(48,36,22,0)');
    ctx.fillStyle = gg; ctx.fillRect(x, y, (1 + rng() * 2.4) * k, l);
  }
  // years of hands at the lock rail
  const hx = W * 0.88, hy = H * 0.52;
  stain(ctx, W, H, rng, hx, hy, 46 * k, [70, 56, 38], 0.34, false, 9);
  stain(ctx, W, H, rng, hx - 30 * k, hy + 40 * k, 40 * k, [84, 66, 46], 0.2, false, 6);
  ctx.globalCompositeOperation = 'source-over';

  // scratches. Each is a gouge through the paint (dark core) with a pale burr on the upper-left edge.
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const gouge = (pts, w, a) => {
    const stroke = (ox, oy, style, lw) => {
      ctx.strokeStyle = style; ctx.lineWidth = lw;
      ctx.beginPath(); ctx.moveTo(pts[0][0] + ox, pts[0][1] + oy);
      for (let j = 1; j < pts.length; j++) ctx.lineTo(pts[j][0] + ox, pts[j][1] + oy);
      ctx.stroke();
    };
    stroke(-0.8 * k, -0.8 * k, 'rgba(226,222,196,' + (0.22 * a) + ')', w * 0.7);
    stroke(0, 0, 'rgba(30,12,10,' + a + ')', w);
  };
  const nails = (x, y, ang, len, fingers, spread, a) => {
    for (let f = 0; f < fingers; f++) {
      const off = (f - (fingers - 1) / 2) * spread;
      let px = x + Math.cos(ang + 1.57) * off + (rng() - 0.5) * 2 * k, py = y + Math.sin(ang + 1.57) * off + (rng() - 0.5) * 10 * k, aa = ang + (rng() - 0.5) * 0.05;
      const L = len * (0.7 + rng() * 0.4), steps = 8, w0 = (1.5 + rng() * 1.1) * k;
      for (let j = 0; j < steps; j++) {           // tapering: the nail digs in, then lifts
        const nx = px + Math.cos(aa) * L / steps, ny = py + Math.sin(aa) * L / steps;
        gouge([[px, py], [nx, ny]], w0 * (1 - 0.65 * j / steps), a * (0.75 + rng() * 0.25));
        px = nx; py = ny; aa += (rng() - 0.5) * 0.1;
      }
    }
  };
  for (let n = 0; n < 5; n++) nails(hx - (0.02 + rng() * 0.42) * W, hy - 0.07 * H + rng() * 0.12 * H, 1.57 + (rng() - 0.35) * 0.7, (40 + rng() * 70) * k, 4, (5.5 + rng() * 2) * k, 0.95);
  for (let n = 0; n < 26; n++) {                         // frantic, short, right at the handle
    const x = hx + (rng() - 0.75) * 56 * k, y = hy + (rng() - 0.5) * 64 * k, a = 0.9 + rng() * 1.4, l = (6 + rng() * 20) * k;
    gouge([[x, y], [x + Math.cos(a) * l * 0.5 + (rng() - 0.5) * 3, y + Math.sin(a) * l * 0.5], [x + Math.cos(a) * l, y + Math.sin(a) * l]], (0.9 + rng() * 0.9) * k, 0.6 + rng() * 0.4);
  }
  nails(W * 0.7, H * 0.6, 1.57 + 0.03, H * 0.3, 4, 6.5 * k, 0.85);      // dragged all the way down
  nails(W * 0.33, H * 0.64, 1.57 - 0.05, H * 0.22, 4, 6.5 * k, 0.6);
  nails(W * 0.2, H * 0.44, 1.57 + 0.5, 50 * k, 3, 5.5 * k, 0.5);
  return { color: c };
}

/* ====================================================== FABRIC, METAL, WOOD */

function genCurtain(S, o) {
  const rng = makeRng(o.seed);
  const c = newCanvas(S, S), ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S), d = img.data;
  const warp = field(S, S, 2, 2, 3, o.seed + 1);
  const fade = field(S, S, 3, 2, 3, o.seed + 2);
  const base = o.base;
  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const i = y * S + x, p = i * 4, u = x / S;
      const fold = Math.sin((u * 6 + warp[i] * 0.22) * 6.283), fold2 = Math.sin((u * 12 + warp[i] * 0.5) * 6.283 + 1.3);
      let sh = 0.8 + 0.17 * fold + 0.05 * fold2;
      sh *= ((x + y) & 1) ? 1.025 : 0.975;                      // weave
      sh *= 0.92 + fade[i] * 0.16;
      let r = base[0], g = base[1], b = base[2];
      const chk = (((x * 8 / S) | 0) + ((y * 8 / S) | 0)) & 1;  // faint woven check
      if (chk) { r *= 0.95; g *= 0.96; b *= 0.97; }
      if (v < 0.1) {                                            // open mesh band under the track
        const hole = ((x % 6) < 3) && ((y % 6) < 3);
        r = hole ? 40 : 170; g = hole ? 46 : 176; b = hole ? 44 : 164; sh = 0.7 + 0.2 * fold;
      } else if (v < 0.115) sh *= 0.7;
      sh *= 1 - smoothstep(0.86, 1, v) * 0.35;                  // dirty hem
      d[p] = b255(r * sh); d[p + 1] = b255(g * sh); d[p + 2] = b255(b * sh); d[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  ctx.globalCompositeOperation = 'multiply';
  for (let n = 0; n < 3; n++) stain(ctx, S, S, rng, rng() * S, S * (0.4 + rng() * 0.5), S * (0.05 + rng() * 0.08), [120, 110, 80], 0.14, true, 5);
  return { color: c };
}

/** Soft cloth lit from the upper left: sheet, blanket and mattress all start from this. */
function clothShade(S, seed, px, strength) {
  const h = field(S, S, px, px, 5, seed, 0.55);
  const out = new Float32Array(S * S), o2 = Math.max(1, Math.round(S / 128));
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const xa = (x + S - o2) % S, xb = (x + o2) % S, ya = (y + S - o2) % S, yb = (y + o2) % S;
    out[y * S + x] = 1 + ((h[y * S + xa] - h[y * S + xb]) * 0.6 + (h[ya * S + x] - h[yb * S + x]) * 0.8) * strength;
  }
  return out;
}

function genSheet(S, o) {
  const rng = makeRng(o.seed);
  const c = newCanvas(S, S), ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S), d = img.data;
  const sh0 = clothShade(S, o.seed + 1, 2, 2.6);
  for (let i = 0, p = 0; i < S * S; i++, p += 4) {
    const x = i % S, y = (i / S) | 0;
    const sh = sh0[i] * (((x ^ y) & 1) ? 1.012 : 0.988) + (rng() - 0.5) * 0.02;
    d[p] = b255(204 * sh); d[p + 1] = b255(205 * sh); d[p + 2] = b255(194 * sh); d[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  ctx.globalCompositeOperation = 'multiply';
  for (let n = 0; n < 2; n++) stain(ctx, S, S, rng, rng() * S, rng() * S, S * (0.06 + rng() * 0.08), [196, 184, 140], 0.16, true, 5);
  return { color: c };
}

function genBlanket(S, o) {
  const rng = makeRng(o.seed);
  const c = newCanvas(S, S), ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S), d = img.data;
  const sh0 = clothShade(S, o.seed + 1, 3, 3.5);
  const cell = S / 32;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x, p = i * 4;
    const lx = (x % cell) / cell, ly = (y % cell) / cell;
    const hole = Math.max(Math.abs(lx - 0.5), Math.abs(ly - 0.5)) < 0.27;      // cellular weave
    let sh = sh0[i] * (hole ? 0.72 : 1.04) + (rng() - 0.5) * 0.06;
    if (!hole && (lx < 0.12 || ly < 0.12)) sh *= 1.08;
    d[p] = b255(o.base[0] * sh); d[p + 1] = b255(o.base[1] * sh); d[p + 2] = b255(o.base[2] * sh); d[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return { color: c };
}

function genMattress(S, o) {
  const rng = makeRng(o.seed);
  const c = newCanvas(S, S), ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S), d = img.data;
  const sh0 = clothShade(S, o.seed + 1, 2, 3);
  const per = S / 8;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x, p = i * 4, lx = (x % per) / per;
    const stripe = (lx > 0.40 && lx < 0.47) || (lx > 0.53 && lx < 0.60) || (lx > 0.485 && lx < 0.515);   // ticking
    const sh = sh0[i] * ((y & 1) ? 1.02 : 0.98) + (rng() - 0.5) * 0.03;
    const b0 = stripe ? [86, 100, 122] : [196, 190, 166];
    d[p] = b255(b0[0] * sh); d[p + 1] = b255(b0[1] * sh); d[p + 2] = b255(b0[2] * sh); d[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // what a stripped hospital mattress looks like
  for (let n = 0; n < 3; n++) { const x = S * (0.2 + rng() * 0.6), y = S * (0.2 + rng() * 0.6); waterRing(ctx, rng, x, y, S * (0.1 + rng() * 0.1), 0.5); }
  ctx.globalCompositeOperation = 'multiply';
  stain(ctx, S, S, rng, S * 0.56, S * 0.6, S * 0.12, [92, 44, 30], 0.3, true, 8);
  ctx.globalCompositeOperation = 'source-over';
  for (const [fx, fy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {      // tufting
    const x = fx * S, y = fy * S, r = S * 0.035;
    softBlob(ctx, x, y, r * 1.6, [0, 0, 0], 0.3); softBlob(ctx, x + r * 0.3, y + r * 0.4, r, [255, 255, 255], 0.12);
    ctx.fillStyle = '#5a6068'; ctx.beginPath(); ctx.arc(x, y, r * 0.3, 0, 6.283); ctx.fill();
  }
  return { color: c };
}

function genMetal(S, o) {
  const rng = makeRng(o.seed);
  const c = newCanvas(S, S), ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S), d = img.data;
  const st = field(S, S, 2, 128, 3, o.seed + 1, 0.6), mott = field(S, S, 3, 3, 3, o.seed + 2);
  for (let i = 0, p = 0; i < S * S; i++, p += 4) {
    const v = 132 + (st[i] - 0.5) * 60 + (mott[i] - 0.5) * 26 + (rng() - 0.5) * 8;
    d[p] = b255(v * 0.97); d[p + 1] = b255(v); d[p + 2] = b255(v * 0.99); d[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  for (let n = 0; n < 24; n++) {
    const x = rng() * S, y = rng() * S, l = 6 + rng() * 40, a = rng() * 6.283;
    ctx.strokeStyle = rng() < 0.5 ? 'rgba(230,236,232,0.18)' : 'rgba(20,22,22,0.2)'; ctx.lineWidth = 0.7;
    wrapDraw(ctx, S, S, x, y, l, () => { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke(); });
  }
  return { color: c };
}

function genWood(S, o) {
  const c = newCanvas(S, S), ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S);
  woodPixels(img.data, S, S, { base: o.base, dark: o.dark, seed: o.seed, rings: 4, vertical: false, contrast: 1 });
  ctx.putImageData(img, 0, 0);
  const rng = makeRng(o.seed + 9);
  ctx.globalCompositeOperation = 'multiply';
  for (let n = 0; n < 4; n++) stain(ctx, S, S, rng, rng() * S, rng() * S, S * 0.12, [150, 130, 100], 0.16, true, 5);
  ctx.globalCompositeOperation = 'source-over';
  for (let n = 0; n < 3; n++) {     // mug rings
    const x = rng() * S, y = rng() * S, r = S * 0.05;
    ctx.strokeStyle = 'rgba(40,26,12,0.22)'; ctx.lineWidth = S * 0.006;
    wrapDraw(ctx, S, S, x, y, r * 1.2, () => { ctx.beginPath(); ctx.arc(x, y, r, rng() * 2, 4 + rng() * 2.2); ctx.stroke(); });
  }
  return { color: c };
}

function genWeave(S, o) {
  const rng = makeRng(o.seed);
  const c = newCanvas(S, S), ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S), d = img.data;
  const mott = field(S, S, 4, 4, 3, o.seed + 1);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const p = (y * S + x) * 4;
    const over = (((x >> 1) + (y >> 1)) & 1) === 0;
    const sh = (over ? 1.12 : 0.84) * (0.88 + mott[y * S + x] * 0.22) + (rng() - 0.5) * 0.14;
    d[p] = b255(o.base[0] * sh); d[p + 1] = b255(o.base[1] * sh); d[p + 2] = b255(o.base[2] * sh); d[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return { color: c };
}

function genFlat(S, o) {
  // paper / cardboard / noise: a flat tone with fibres or corrugation
  const rng = makeRng(o.seed);
  const c = newCanvas(S, S), ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S), d = img.data;
  const mott = field(S, S, o.cells || 4, o.cells || 4, 4, o.seed + 1);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x, p = i * 4;
    let sh = 1 - o.mottle / 2 + mott[i] * o.mottle + (rng() - 0.5) * o.grain;
    if (o.flute) sh *= 1 + Math.sin(y / S * 6.283 * o.flute) * 0.035;
    d[p] = b255(o.base[0] * sh); d[p + 1] = b255(o.base[1] * sh); d[p + 2] = b255(o.base[2] * sh); d[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  if (o.fibres) {
    for (let n = 0; n < o.fibres; n++) {
      const x = rng() * S, y = rng() * S, l = 2 + rng() * 6, a = rng() * 6.283;
      ctx.strokeStyle = rng() < 0.5 ? 'rgba(60,44,24,0.22)' : 'rgba(255,250,230,0.2)'; ctx.lineWidth = 0.6;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
    }
  }
  return { color: c };
}

/* ============================================= LIGHT PANELS, SIGNS, SCREENS */

function genPanel(W, H, o) {
  // the diffuser of a recessed fluorescent fitting, seen from below: prismatic acrylic, two tubes behind it
  const rng = makeRng(o.seed);
  const c = newCanvas(W, H), ctx = c.getContext('2d');
  const img = ctx.createImageData(W, H), d = img.data;
  const mott = field(W, H, 4, 2, 3, o.seed + 1);
  const fr = Math.max(2, Math.round(H * 0.045));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = (y * W + x) * 4, u = x / W, v = y / H;
    let r, g, b;
    if (x < fr || y < fr || x >= W - fr || y >= H - fr) {
      const sh = 0.2 + (rng() - 0.5) * 0.03; r = 255 * sh; g = 255 * sh; b = 245 * sh;
    } else {
      const t1 = Math.exp(-Math.pow((v - 0.3) / 0.11, 2)), t2 = Math.exp(-Math.pow((v - 0.7) / 0.11, 2));
      let sh = 0.56 + 0.44 * Math.max(t1, t2);
      const end = Math.min(u, 1 - u);
      sh *= 0.62 + 0.38 * smoothstep(0.02, 0.16, end);                    // blackened tube ends
      sh *= (((x >> 1) + (y >> 1)) & 1) ? 1.0 : 0.9;                      // prisms
      sh *= 0.9 + mott[y * W + x] * 0.14;
      const yel = smoothstep(0.55, 1, mott[y * W + x]) * 0.2 + smoothstep(0.16, 0.02, end) * 0.25;
      r = 255 * sh; g = 255 * sh * (1 - yel * 0.12); b = 250 * sh * (1 - yel * 0.5);
    }
    d[p] = b255(r); d[p + 1] = b255(g); d[p + 2] = b255(b); d[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // dead flies collected in the diffuser
  const fxp = W * (0.62 + rng() * 0.2), fyp = H * (0.5 + rng() * 0.2);
  for (let n = 0; n < 11; n++) {
    const x = fxp + (rng() - 0.5) * W * 0.2 * rng(), y = fyp + (rng() - 0.5) * H * 0.4 * rng();
    ctx.fillStyle = 'rgba(30,24,14,' + (0.5 + rng() * 0.4) + ')';
    ctx.beginPath(); ctx.ellipse(x, y, 1 + rng() * 1.6, 0.8 + rng(), rng() * 3, 0, 6.283); ctx.fill();
  }
  softBlob(ctx, W * 0.2, H * 0.6, H * 0.3, [120, 100, 40], 0.12);
  return { color: c };
}

function genExit(W, H, o) {
  const c = newCanvas(W, H), ctx = c.getContext('2d');
  ctx.fillStyle = '#0b5a2c'; ctx.fillRect(0, 0, W, H);
  // uneven backlight: two lamps behind the legend
  ctx.globalCompositeOperation = 'lighter';
  softBlob(ctx, W * 0.3, H * 0.5, H * 0.9, [30, 150, 70], 0.6);
  softBlob(ctx, W * 0.72, H * 0.5, H * 0.9, [30, 150, 70], 0.5);
  ctx.globalCompositeOperation = 'source-over';
  ctx.strokeStyle = 'rgba(235,255,240,0.9)'; ctx.lineWidth = Math.max(2, H * 0.03);
  ctx.strokeRect(H * 0.07, H * 0.07, W - H * 0.14, H - H * 0.14);
  ctx.fillStyle = '#f2fff4';
  ctx.font = '900 ' + Math.round(H * 0.56) + 'px "Arial Black", "Helvetica Neue", Helvetica, Arial, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(o.text || 'EXIT', W / 2, H * 0.53, W * 0.8);
  ctx.globalCompositeOperation = 'multiply';
  softBlob(ctx, W * 0.93, H * 0.8, H * 0.5, [60, 70, 40], 0.5);
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(0, H * 0.9, W, H * 0.1);
  return { color: c };
}

function genGlassWired(S, o) {
  const rng = makeRng(o.seed);
  const c = newCanvas(S, S), ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S), d = img.data;
  const dirt = field(S, S, 3, 3, 4, o.seed + 1);
  const cell = S / 16;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x, p = i * 4;
    const wire = (x % cell) < 1 || (y % cell) < 1;
    if (wire) { d[p] = 16; d[p + 1] = 20; d[p + 2] = 18; d[p + 3] = 235; }
    else {
      const dv = dirt[i];
      d[p] = 120 + dv * 40; d[p + 1] = 150 + dv * 30; d[p + 2] = 140 + dv * 20;
      // Clear glass scatters almost nothing: only the grime has coverage. (At the old 18–65 % coverage a lit pane —
      // torch close up — read as an opaque bright sheet and hid whatever was behind it, e.g. the N3 03:07 pass.)
      d[p + 3] = b255(10 + smoothstep(0.45, 0.95, dv) * 50 + rng() * 6);
    }
  }
  ctx.putImageData(img, 0, 0);
  return { color: c };
}

/** One heartbeat, p in 0..1 → deflection (−1..1, up positive). */
function ecgWave(p) {
  const bump = (c, w, a) => a * Math.exp(-Math.pow((p - c) / w, 2));
  return bump(0.18, 0.035, 0.12) - bump(0.335, 0.012, 0.16) + bump(0.36, 0.014, 1.0) - bump(0.39, 0.014, 0.28) + bump(0.6, 0.06, 0.22);
}

/**
 * Draw a patient-monitor screen. opts: { t = 0 (seconds), state = 'normal'|'fast'|'flat'|'off', bpm = 72 }.
 * A sweep bar travels left→right every 4 s, exactly like the real thing.
 */
export function drawEcgScreen(ctx, W, H, opts = {}) {
  const state = opts.state || 'normal', t = opts.t || 0;
  let bpm = opts.bpm ?? (state === 'fast' ? 148 : 72);
  ctx.globalCompositeOperation = 'source-over';
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#020a06'; ctx.fillRect(0, 0, W, H);
  if (state === 'off') { ctx.fillStyle = 'rgba(40,60,50,0.12)'; ctx.fillRect(0, 0, W, H * 0.5); return; }
  const k = W / 256, tw = W * 0.72, SWEEP = 4;
  ctx.strokeStyle = 'rgba(60,200,120,0.10)'; ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= tw; x += 16 * k) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, H); }
  for (let y = 0; y <= H; y += 16 * k) { ctx.moveTo(0, y + 0.5); ctx.lineTo(tw, y + 0.5); }
  ctx.stroke();
  const head = (t / SWEEP) % 1;
  const trace = (yc, amp, color, fn) => {
    ctx.strokeStyle = color; ctx.lineWidth = Math.max(1.2, 1.7 * k); ctx.lineJoin = 'round';
    ctx.shadowColor = color; ctx.shadowBlur = 5 * k;
    ctx.beginPath();
    let pen = false;
    for (let x = 0; x <= tw; x += Math.max(1, k)) {
      const u = x / tw;
      let age = head - u; if (age < 0) age += 1;              // sweeps since this column was drawn
      if (age > 0.94) { pen = false; continue; }              // the blank gap ahead of the sweep bar
      const tx = t - age * SWEEP;
      const y = yc - fn(tx) * amp;
      if (pen) ctx.lineTo(x, y); else { ctx.moveTo(x, y); pen = true; }
    }
    ctx.stroke();
    ctx.shadowBlur = 0;
  };
  const flat = state === 'flat';
  const beat = (tx) => {
    if (flat) return Math.sin(tx * 37) * 0.015;
    const ph = tx * bpm / 60, n = Math.floor(ph);
    const jit = state === 'fast' ? 0.8 + 0.4 * (((Math.sin(n * 12.9898) * 43758.5453) % 1 + 1) % 1) : 1;
    return ecgWave(ph - n) * jit + Math.sin(tx * 2.1) * 0.02;
  };
  trace(H * 0.36, H * 0.26, flat ? '#ff5040' : '#58ff8c', beat);
  trace(H * 0.74, H * 0.1, '#5ad8ff', (tx) => flat ? 0 : (0.6 * Math.sin(tx * bpm / 60 * 6.283) + 0.25 * Math.sin(tx * bpm / 60 * 12.566 + 1)));
  // numerics
  ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
  const mono = '"Courier New", Courier, "Liberation Mono", monospace';
  ctx.fillStyle = flat ? '#ff5040' : '#58ff8c';
  ctx.font = 'bold ' + Math.round(44 * k) + 'px ' + mono;
  const blink = flat && (Math.floor(t * 2) & 1);
  if (!blink) ctx.fillText(flat ? '---' : String(Math.round(bpm + Math.sin(t * 0.7) * 2)), W - 8 * k, H * 0.36);
  ctx.font = 'bold ' + Math.round(11 * k) + 'px ' + mono;
  ctx.fillText('HR', W - 8 * k, H * 0.12);
  ctx.fillStyle = '#5ad8ff';
  ctx.fillText('SpO2', W - 8 * k, H * 0.52);
  ctx.font = 'bold ' + Math.round(30 * k) + 'px ' + mono;
  ctx.fillText(flat ? '--' : (state === 'fast' ? '91' : '97'), W - 8 * k, H * 0.72);
  ctx.fillStyle = '#e8d870'; ctx.font = 'bold ' + Math.round(13 * k) + 'px ' + mono;
  ctx.fillText(flat ? '--/--' : (state === 'fast' ? '158/96' : '118/76'), W - 8 * k, H * 0.9);
  if (flat) { ctx.fillStyle = blink ? '#ff5040' : '#701810'; ctx.textAlign = 'left'; ctx.fillText('ASYSTOLE', 8 * k, H * 0.12); }
  // glass reflection
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, 'rgba(180,220,200,0.07)'); g.addColorStop(0.4, 'rgba(180,220,200,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
}

function genEcg(W, H) {
  const c = newCanvas(W, H);
  drawEcgScreen(c.getContext('2d'), W, H, { t: 2.6 });
  return { color: c };
}

function genNoise(S, o) {
  const c = newCanvas(S, S), ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S), d = img.data;
  const a = field(S, S, 4, 4, 5, o.seed + 1, 0.6), b = field(S, S, 16, 16, 3, o.seed + 2), rng = makeRng(o.seed);
  for (let i = 0, p = 0; i < S * S; i++, p += 4) {
    const v = b255((a[i] * 0.7 + b[i] * 0.2 + rng() * 0.1) * 255);
    d[p] = v; d[p + 1] = v; d[p + 2] = v; d[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return { color: c };
}

function genEnv() {
  // a dim equirectangular "hospital at night" for metal reflections: black, with a few sick ceiling panels
  const W = 64, H = 32, c = newCanvas(W, H), ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#0c100d'); g.addColorStop(0.45, '#070a08'); g.addColorStop(0.55, '#050705'); g.addColorStop(1, '#0a0e0b');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(190,235,205,0.85)';
  ctx.fillRect(6, 3, 7, 2); ctx.fillRect(38, 5, 9, 2);
  ctx.fillStyle = 'rgba(150,200,170,0.35)';
  ctx.fillRect(22, 8, 5, 1); ctx.fillRect(54, 7, 4, 1);
  ctx.fillStyle = 'rgba(60,80,66,0.5)'; ctx.fillRect(0, 26, W, 1);
  return c;
}

/* =================================================================== DECALS */
// All decals are written per pixel with straight alpha and the colour kept under the transparent
// texels too, so bilinear filtering and mipmaps never pull a pale or black fringe into the edge.

function decalPixels(W, H, fn) {
  const c = newCanvas(W, H), ctx = c.getContext('2d');
  const img = ctx.createImageData(W, H), d = img.data, out = [0, 0, 0, 0];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    out[3] = 0;
    fn(x, y, (x + 0.5) / W, (y + 0.5) / H, out);
    const p = (y * W + x) * 4;
    d[p] = b255(out[0]); d[p + 1] = b255(out[1]); d[p + 2] = b255(out[2]); d[p + 3] = b255(out[3] * 255);
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/** Nearly black-red where it pooled, redder where it was wiped thin. */
function bloodCol(t, out) {
  out[0] = lerp(104, 40, t); out[1] = lerp(9, 3, t); out[2] = lerp(9, 5, t);
}
const edgeFade = (u, v, m = 0.04) => smoothstep(0, m, Math.min(u, v, 1 - u, 1 - v));

function genBloodPool(S, o) {
  const rng = makeRng(o.seed), balls = [];
  balls.push([0.5, 0.5, 0.2]);
  for (let n = 0; n < 7; n++) { const a = rng() * 6.283, r = 0.08 + rng() * 0.13; balls.push([0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r * 0.9, 0.07 + rng() * 0.09]); }
  for (let n = 0; n < 3; n++) {                         // tongues running off along the floor's fall
    let a = rng() * 6.283, d0 = 0.2, r = 0.062;
    for (let j = 0; j < 6; j++) { balls.push([0.5 + Math.cos(a) * d0, 0.5 + Math.sin(a) * d0, r]); d0 += r * 0.85; r *= 0.76; a += (rng() - 0.5) * 0.3; }
  }
  for (let n = 0; n < 22; n++) { const a = rng() * 6.283, d0 = 0.3 + rng() * 0.15; balls.push([0.5 + Math.cos(a) * d0, 0.5 + Math.sin(a) * d0, 0.004 + rng() * rng() * 0.02]); }
  const noise = field(S, S, 6, 6, 4, o.seed + 1);
  const c = decalPixels(S, S, (x, y, u, v, out) => {
    let f = 0;
    for (let i = 0; i < balls.length; i++) {
      const b = balls[i], dx = u - b[0], dy = v - b[1], q2 = b[2] * b[2] / (dx * dx + dy * dy + 1e-7);
      f += q2 * q2;
    }
    f *= 0.75 + noise[y * S + x] * 0.5;
    const a = smoothstep(0.85, 1.2, f), t = clamp01((f - 1) / 6);
    bloodCol(clamp01(0.35 + t * 0.9), out);
    const rim = smoothstep(2.2, 1.0, f);                 // the coagulated, darker edge
    out[0] = lerp(out[0], 50, rim * 0.7); out[1] = lerp(out[1], 6, rim * 0.5); out[2] = lerp(out[2], 6, rim * 0.5);
    out[3] = a * (0.9 + 0.08 * t) * edgeFade(u, v, 0.03);
  });
  return { color: c };
}

function genBloodSmear(S, o) {
  // a wet hand (or a head) lands at the left and is wiped away to the right until it runs dry
  const streak = field(S, S, 2, 56, 3, o.seed + 1, 0.6), blot = field(S, S, 5, 5, 4, o.seed + 2);
  const rowLen = field(S, S, 1, 14, 2, o.seed + 3), edge = field(S, S, 6, 6, 3, o.seed + 4);
  const c = decalPixels(S, S, (x, y, u, v, out) => {
    const i = y * S + x;
    const cv = 0.5 + 0.1 * Math.sin(u * 3.4 - 0.5);                   // the arc of an arm
    const hw = 0.26 * (1 - 0.35 * u) * (0.8 + edge[i] * 0.4), dv = Math.abs(v - cv) / hw;
    const reach = 0.55 + rowLen[i] * 0.6;                             // every streak gives up at its own length
    const uu = clamp01((u - 0.1) / (0.86 * reach));
    const env = smoothstep(1.0, 0.6, dv) * smoothstep(0.04, 0.16, u) * smoothstep(1.0, 0.8, uu);
    const th = lerp(0.04, 0.7, Math.pow(uu, 1.5));
    let a = smoothstep(th, th + 0.18, streak[i]) * env;
    const bx = u - 0.21, by = v - cv, bd = Math.sqrt(bx * bx + by * by * 1.2);
    const blob = smoothstep(0.2, 0.12, bd * (0.7 + blot[i] * 0.7));  // where it first landed: fat and wet
    a = Math.max(a, blob);
    const thick = clamp01(blob * 0.85 + a * (1 - uu) * 0.55);
    bloodCol(thick, out);
    out[3] = a * (0.55 + 0.42 * thick) * edgeFade(u, v);
  });
  return { color: c };
}

function genBloodDrag(W, H, o) {
  // tiles along v: something heavy pulled along, heels trailing either side
  const streak = field(W, H, 28, 2, 3, o.seed + 1, 0.6), gaps = field(W, H, 2, 5, 3, o.seed + 2), blot = field(W, H, 4, 8, 3, o.seed + 3);
  const rng = makeRng(o.seed), pools = [];
  for (let n = 0; n < 3; n++) pools.push([0.4 + rng() * 0.2, (n + rng() * 0.6) / 3, 0.05 + rng() * 0.05]);
  const c = decalPixels(W, H, (x, y, u, v, out) => {
    const i = y * W + x, w1 = Math.sin(v * 6.283), w2 = Math.sin(v * 12.566 + 1.3);
    const cu = 0.5 + 0.05 * w1 + 0.025 * w2;
    const dv = Math.abs(u - cu) / 0.2;
    const th = 0.3 + gaps[i] * 0.35;
    let a = smoothstep(th, th + 0.2, streak[i]) * smoothstep(1.0, 0.5, dv);
    for (const s of [-1, 1]) {                                        // heel tracks, intermittent
      const hu = cu + s * (0.3 + 0.02 * w2), hd = Math.abs(u - hu) / 0.045;
      a = Math.max(a, smoothstep(1, 0.3, hd) * smoothstep(0.45, 0.6, gaps[(i + (s > 0 ? W * 40 : 0)) % (W * H)]) * (0.4 + streak[i] * 0.6));
    }
    let thick = a * 0.4;
    for (const p of pools) {
      for (let wv = -1; wv <= 1; wv++) {
        const dx = (u - p[0]), dy = (v - p[1] + wv) * (H / W), dd = Math.sqrt(dx * dx + dy * dy) * (0.8 + blot[i] * 0.5);
        const b = smoothstep(p[2] * 1.5, p[2] * 0.9, dd);
        if (b > 0) { a = Math.max(a, b); thick = Math.max(thick, b * 0.9); }
      }
    }
    bloodCol(clamp01(thick), out);
    out[3] = a * (0.7 + 0.27 * thick) * smoothstep(0, 0.06, Math.min(u, 1 - u));
  });
  return { color: c };
}

function genHandprint(S, o) {
  const fine = field(S, S, 40, 40, 2, o.seed + 1), patch = field(S, S, 6, 6, 3, o.seed + 2);
  const rng = makeRng(o.seed);
  const A = new Float32Array(S * S);
  const oy = -0.07;
  // [base x, base y, angle from vertical, length, radius]
  const fingers = [[0.40, 0.49, -0.17, 0.25, 0.033], [0.48, 0.47, -0.05, 0.28, 0.035], [0.56, 0.48, 0.08, 0.255, 0.033], [0.635, 0.52, 0.25, 0.19, 0.028], [0.365, 0.66, -0.98, 0.19, 0.036]];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = (x + 0.5) / S, v = (y + 0.5) / S - oy, i = y * S + x;
    let a = 0;
    // palm: heel and the pads under the knuckles print, the hollow does not
    const px = (u - 0.5) / 0.15, py = (v - 0.6) / 0.135;
    if (Math.abs(px) < 1.3 && Math.abs(py) < 1.3) {
      const pad = (cx_, cy_, rx, ry) => { const dx = (px - cx_) / rx, dy = (py - cy_) / ry; return smoothstep(1.0, 0.62, Math.sqrt(dx * dx + dy * dy)); };
      a = Math.max(pad(0.04, -0.58, 0.92, 0.42), pad(-0.5, 0.28, 0.46, 0.7) * 0.95, pad(0.52, 0.3, 0.42, 0.68) * 0.85, pad(0, 0.1, 0.7, 0.75) * 0.32);
    }
    for (const f of fingers) {
      const sx = Math.sin(f[2]), sy = -Math.cos(f[2]);
      const rx = u - f[0], ry = v - f[1];
      const s = clamp01((rx * sx + ry * sy) / f[3]);
      const dx = rx - sx * s * f[3], dy = ry - sy * s * f[3];
      const dist = Math.sqrt(dx * dx + dy * dy) / (f[4] * (1 - 0.18 * s));
      if (dist < 1.1) {
        const joints = 1 - 0.75 * Math.exp(-Math.pow((s - 0.36) / 0.045, 2)) - 0.75 * Math.exp(-Math.pow((s - 0.68) / 0.04, 2));
        const pad = 0.6 + 0.4 * smoothstep(0.7, 0.95, s);
        a = Math.max(a, smoothstep(1.03, 0.82, dist) * clamp01(joints) * pad);
      }
    }
    // skin never prints evenly
    a *= smoothstep(0.18, 0.5, fine[i] * 0.5 + patch[i] * 0.7);
    A[i] = a;
  }
  // the hand slid down the wall: every column drags its print downward and thins out
  const decay = new Float32Array(S);
  for (let x = 0; x < S; x++) decay[x] = 0;
  for (let n = 0; n < 34; n++) { const x = (S * (0.3 + rng() * 0.42)) | 0, w = 1 + (rng() * 3 | 0), dc = 0.93 + rng() * 0.058; for (let j = 0; j < w; j++) decay[Math.min(S - 1, x + j)] = dc; }
  const T = new Float32Array(S * S);
  for (let x = 0; x < S; x++) {
    let run = 0;
    for (let y = 0; y < S; y++) {
      const i = y * S + x;
      run = Math.max(A[i] * 0.9, run * decay[x]);
      T[i] = Math.max(A[i], run * 0.8);
    }
  }
  const c = decalPixels(S, S, (x, y, u, v, out) => {
    const a = T[y * S + x];
    bloodCol(clamp01(a * 0.85), out);
    out[3] = clamp01(a * 1.05) * 0.94 * edgeFade(u, v, 0.05);
  });
  return { color: c };
}

function genFootprints(W, H, o) {
  // two bloody shoe prints, walking toward +v (the top of the image)
  const fine = field(W, H, 30, 60, 2, o.seed + 1), patch = field(W, H, 3, 6, 3, o.seed + 2);
  const prints = [[0.3, 0.72, 1.0], [0.7, 0.28, 0.6]];          // [centre u, centre v (canvas), strength]
  const c = decalPixels(W, H, (x, y, u, v, out) => {
    let a = 0;
    for (const p of prints) {
      const lu = (u - p[0]) / 0.16, lv = (v - p[1]) / 0.2;       // local: −1..1 across, −1 (toe) .. 1 (heel)
      if (Math.abs(lu) > 1.2 || Math.abs(lv) > 1.2) continue;
      // sole: wide at the ball, narrow waist, then the heel
      const wid = lv < 0.25 ? 0.95 - 0.35 * Math.pow((lv + 0.35) / 0.65, 2) * (lv < -0.35 ? 2.2 : 0.4) : 0.7 - 0.5 * Math.pow((lv - 0.62) / 0.38, 2) * (lv > 0.62 ? 2.2 : 0.2);
      const inside = smoothstep(wid, wid - 0.12, Math.abs(lu)) * smoothstep(1.02, 0.9, Math.abs(lv));
      const waist = 1 - smoothstep(0.12, 0.2, lv) * smoothstep(0.42, 0.34, lv);     // the arch does not touch
      const tread = 0.45 + 0.55 * smoothstep(-0.2, 0.3, Math.sin(lv * 34 + lu * 2));
      a = Math.max(a, inside * waist * tread * p[2]);
    }
    a *= smoothstep(0.2, 0.55, fine[y * W + x] * 0.45 + patch[y * W + x] * 0.75);
    bloodCol(clamp01(a * 0.8), out);
    out[3] = a * 0.92 * edgeFade(u, v, 0.03);
  });
  return { color: c };
}

function genStainCeiling(S, o) {
  const rng = makeRng(o.seed), n = 11, lobes = [];
  for (let i = 0; i < n; i++) lobes.push(0.66 + rng() * 0.34);
  const noise = field(S, S, 8, 8, 4, o.seed + 1), speck = field(S, S, 40, 40, 3, o.seed + 2, 0.7);
  const c = decalPixels(S, S, (x, y, u, v, out) => {
    const dx = u - 0.5, dy = v - 0.5, r = Math.sqrt(dx * dx + dy * dy) / 0.46;
    const f = ((Math.atan2(dy, dx) / 6.283 + 1) % 1) * n, i0 = Math.floor(f) % n, t = f - Math.floor(f);
    const R = lerp(lobes[i0], lobes[(i0 + 1) % n], t * t * (3 - 2 * t)) * (0.74 + noise[y * S + x] * 0.52);
    const d = r / R;
    const ring = (c0, w) => Math.exp(-Math.pow((d - c0) / w, 2));
    // one tide mark that comes and goes, the ghost of an older one inside it, and a wash between: not a map's contour lines
    const br = speck[y * S + x], q = 0.5 + 0.5 * Math.sin(f / n * 6.283 * 2 + o.seed), old = 0.62 + 0.16 * Math.sin(f / n * 6.283 + 1.3);
    const rims = Math.max(ring(0.95, 0.05) * smoothstep(0.25, 0.75, br * 0.7 + q * 0.5), ring(old, 0.09) * 0.34 * smoothstep(0.35, 0.8, br * 0.6 + (1 - q) * 0.5));
    let a = smoothstep(1.05, 0.86, d) * (0.20 + 0.30 * noise[y * S + x] + 0.12 * br + 0.16 * smoothstep(0.7, 0, d)) + rims * 0.42 * smoothstep(1.08, 0.98, d);
    out[0] = lerp(132, 84, rims); out[1] = lerp(102, 58, rims); out[2] = lerp(52, 24, rims);
    // black mould at the wet heart of it
    const m = smoothstep(0.66, 0.8, speck[y * S + x]) * smoothstep(0.42, 0.1, d) * 0.7;
    if (m > 0) { out[0] = lerp(out[0], 26, m); out[1] = lerp(out[1], 30, m); out[2] = lerp(out[2], 20, m); a = Math.max(a, m * 0.85); }
    out[3] = clamp01(a) * edgeFade(u, v, 0.03);
  });
  return { color: c };
}

function genGrime(S, o) {
  const n1 = field(S, S, 4, 4, 5, o.seed + 1, 0.6), n2 = field(S, S, 24, 24, 2, o.seed + 2);
  const c = decalPixels(S, S, (x, y, u, v, out) => {
    const i = y * S + x, dx = u - 0.5, dy = v - 0.5, r = Math.sqrt(dx * dx + dy * dy) * 2;
    const a = smoothstep(0.3, 0.75, n1[i] + (1 - r) * 0.45 - 0.2) * smoothstep(1.0, 0.45, r) * (0.55 + n2[i] * 0.4);
    out[0] = 30 + n1[i] * 14; out[1] = 30 + n1[i] * 10; out[2] = 20 + n1[i] * 6;
    out[3] = a * 0.8;
  });
  return { color: c };
}

function genGrimeEdge(W, H, o) {
  // tiles along u. Dense at the bottom edge (v = 0), fading upward: skirting dirt, corner shadow.
  const n1 = field(W, H, 6, 3, 4, o.seed + 1, 0.6), drip = field(W, H, 10, 1, 3, o.seed + 2);
  const c = decalPixels(W, H, (x, y, u, v, out) => {
    const i = y * W + x, up = 1 - v;
    const reach = 0.4 + 0.6 * smoothstep(0.3, 0.9, drip[i]);
    const a = Math.pow(smoothstep(reach, 0, up), 1.5) * (0.5 + n1[i] * 0.6);
    out[0] = 24 + n1[i] * 14; out[1] = 26 + n1[i] * 12; out[2] = 18 + n1[i] * 6;
    out[3] = clamp01(a) * 0.86 * smoothstep(0, 0.06, v);
  });
  return { color: c };
}

function genMold(S, o) {
  // colonies of black mould: thousands of soft dots that crowd together and thin out at the edge
  const rng = makeRng(o.seed), mask = field(S, S, 3, 3, 4, o.seed + 2, 0.6);
  const c = newCanvas(S, S), ctx = c.getContext('2d'), k = S / 256;
  for (let n = 0; n < 5200; n++) {
    const a = rng() * 6.283, d = Math.pow(rng(), 0.7) * 0.46, x = (0.5 + Math.cos(a) * d) * S, y = (0.5 + Math.sin(a) * d) * S;
    const m = mask[Math.min(S - 1, y | 0) * S + Math.min(S - 1, x | 0)] + (0.46 - d) * 1.1 - 0.2;
    if (m < 0.42 + rng() * 0.25) continue;
    const r = (0.6 + rng() * rng() * 3.4) * k * (0.6 + m * 0.6);
    ctx.fillStyle = rng() < 0.8 ? 'rgba(20,24,17,' + (0.35 + rng() * 0.55) + ')' : 'rgba(46,58,34,' + (0.3 + rng() * 0.4) + ')';
    ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill();
  }
  return { color: c };
}

function genWaterStain(W, H, o) {
  // a leak running down a wall: starts at the top edge (v = 1), thins and stops
  const col = field(W, H, 40, 1, 2, o.seed + 1), n1 = field(W, H, 4, 6, 4, o.seed + 2);
  const c = decalPixels(W, H, (x, y, u, v, out) => {
    const i = y * W + x, env = Math.sin(clamp01(u) * Math.PI);
    const len = (0.25 + 0.75 * col[i]) * (0.3 + 0.7 * env);
    const d = v / len;
    let a = smoothstep(1.0, 0.9, d) * (0.3 + 0.25 * n1[i]) * smoothstep(0, 0.12, Math.min(u, 1 - u));
    const rim = Math.exp(-Math.pow((d - 0.94) / 0.05, 2)) * (d < 1.02 ? 1 : 0);
    a = Math.max(a, rim * 0.6 * env);
    out[0] = lerp(118, 78, rim); out[1] = lerp(92, 58, rim); out[2] = lerp(50, 28, rim);
    out[3] = clamp01(a) * smoothstep(0, 0.03, 1 - v);
  });
  return { color: c };
}

function genCeilingHole(S, o) {
  // a missing tile: the black void above the grid, a glimpse of hangers and cable
  const rng = makeRng(o.seed);
  const c = newCanvas(S, S), ctx = c.getContext('2d');
  ctx.fillStyle = '#030403'; ctx.fillRect(0, 0, S, S);
  const g = ctx.createLinearGradient(0, 0, S, S);
  g.addColorStop(0, 'rgba(60,62,54,0.5)'); g.addColorStop(0.25, 'rgba(20,22,18,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  ctx.lineCap = 'round';
  for (let n = 0; n < 3; n++) {
    ctx.strokeStyle = 'rgba(' + (40 + n * 14) + ',' + (42 + n * 12) + ',' + (36 + n * 8) + ',0.8)'; ctx.lineWidth = S * (0.012 + rng() * 0.012);
    ctx.beginPath(); ctx.moveTo(-5, S * (0.2 + rng() * 0.6));
    ctx.bezierCurveTo(S * 0.3, S * (0.2 + rng() * 0.9), S * 0.7, S * (rng() * 0.7), S + 5, S * (0.2 + rng() * 0.6)); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(70,72,66,0.7)'; ctx.lineWidth = S * 0.008;
  ctx.beginPath(); ctx.moveTo(S * 0.68, 0); ctx.lineTo(S * 0.64, S); ctx.stroke();
  // the broken lip of the neighbouring tiles and the grid
  ctx.strokeStyle = 'rgba(150,150,138,0.9)'; ctx.lineWidth = S * 0.03; ctx.strokeRect(0, 0, S, S);
  ctx.fillStyle = 'rgba(176,172,152,0.9)';
  ctx.beginPath(); ctx.moveTo(0, S); ctx.lineTo(0, S * 0.7);
  for (let x = 0; x <= S * 0.5; x += S * 0.05) ctx.lineTo(x, S * (0.72 + rng() * 0.08) + x * 0.55);
  ctx.lineTo(S * 0.5, S); ctx.fill();
  return { color: c };
}

function genScuffs(S, o) {
  const rng = makeRng(o.seed);
  const c = newCanvas(S, S), ctx = c.getContext('2d');
  ctx.lineCap = 'round';
  const main = rng() * 3.14;
  for (let n = 0; n < 22; n++) {
    const x = S * (0.2 + rng() * 0.6), y = S * (0.2 + rng() * 0.6), ang = main + (rng() - 0.5) * (rng() < 0.7 ? 0.5 : 3), len = S * (0.05 + rng() * 0.22);
    const strands = 2 + (rng() * 4 | 0), wide = S * (0.004 + rng() * 0.01), bend = (rng() - 0.5) * len * 0.5;
    for (let s = 0; s < strands; s++) {
      const off = (s - strands / 2) * wide * 0.9;
      const ax = x + Math.cos(ang + 1.57) * off, ay = y + Math.sin(ang + 1.57) * off, l2 = len * (0.6 + rng() * 0.4);
      ctx.strokeStyle = 'rgba(14,14,13,' + (0.2 + rng() * 0.5) + ')'; ctx.lineWidth = wide * (0.5 + rng() * 0.7);
      ctx.beginPath(); ctx.moveTo(ax, ay);
      ctx.quadraticCurveTo(ax + Math.cos(ang) * l2 / 2 + Math.cos(ang + 1.57) * bend, ay + Math.sin(ang) * l2 / 2 + Math.sin(ang + 1.57) * bend, ax + Math.cos(ang) * l2, ay + Math.sin(ang) * l2);
      ctx.stroke();
    }
  }
  return { color: c };
}

function genCrackDecal(S, o) {
  const c = newCanvas(S, S), ctx = c.getContext('2d');
  const sd = o.seed;
  const k = S / 256;
  const draw = (ox, col, a, w) => {
    const r = makeRng(sd);
    ctx.save(); ctx.translate(ox, ox);
    crack(ctx, r, S * 0.5, S * 0.06, 1.57, S * 0.8, w, col, a);
    crack(ctx, r, S * 0.5, S * 0.4, 0.4, S * 0.35, w * 0.8, col, a * 0.9);
    crack(ctx, r, S * 0.48, S * 0.55, 2.6, S * 0.3, w * 0.8, col, a * 0.9);
    ctx.restore();
  };
  draw(1.2 * k, [236, 234, 216], 0.4, 1.3 * k);
  draw(0, [14, 14, 10], 0.92, 1.6 * k);
  return { color: c };
}

function genScratchDecal(W, H, o) {
  // four fingernails, dragged down (toward v = 0)
  const rng = makeRng(o.seed), c = newCanvas(W, H), ctx = c.getContext('2d'), k = W / 128;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (let f = 0; f < 4; f++) {
    const pts = [];
    let x = W * (0.2 + f * 0.2) + (rng() - 0.5) * 6 * k, y = H * (0.06 + rng() * 0.08 + Math.abs(f - 1.5) * 0.03), a = 1.57 + (rng() - 0.5) * 0.1;
    const L = H * (0.62 + rng() * 0.22);
    for (let j = 0; j <= 12; j++) { pts.push([x, y]); a += (rng() - 0.5) * 0.12; x += Math.cos(a) * L / 12; y += Math.sin(a) * L / 12; }
    const stroke = (ox, style, lw) => {
      for (let j = 1; j < pts.length; j++) {
        ctx.strokeStyle = style; ctx.lineWidth = lw * (1 - 0.6 * j / pts.length);
        ctx.beginPath(); ctx.moveTo(pts[j - 1][0] + ox, pts[j - 1][1] + ox); ctx.lineTo(pts[j][0] + ox, pts[j][1] + ox); ctx.stroke();
      }
    };
    stroke(-1.1 * k, 'rgba(228,224,202,0.5)', 2.6 * k);
    stroke(0, 'rgba(24,14,10,0.92)', 2.8 * k);
  }
  return { color: c };
}

/* ===================================================================== TEXT */
// Signs use the system sans, typed memos a typewriter face. Handwriting does not rely on any font being
// installed: it is a single-stroke alphabet drawn with a wobbling felt-tip, so a whiteboard looks the
// same on every phone. Glyph grid: baseline y = 0, x-height 4, cap height 6, descenders to −2.
// Stroke prefixes: none = straight segments, '~' = smooth curve through a control polygon, '@' = closed loop.

const BOWL = '@1.2,4.1 2.4,4.1 3.3,3 3.3,1 2.4,-0.1 1.2,-0.1 0,1 0,3';
const OH = '@1.2,6.1 3,6.1 4.2,4.6 4.2,1.4 3,-0.1 1.2,-0.1 0,1.4 0,4.6';
const HAND_GLYPHS = {
  A: [4, '0,0 2,6 4,0|0.9,2.3 3.1,2.3'],
  B: [4, '0,0 0,6|~0,6 2,6 3.7,6 3.7,3.2 2,3.2 0,3.2|~0,3.2 2.2,3.2 4.1,3.2 4.1,0 2.2,0 0,0'],
  C: [4, '~3.9,4.8 3.4,6.1 0,6.2 0,-0.2 3.4,-0.1 4,1.2'],
  D: [4, '0,0 0,6|~0,6 1.6,6 4,6 4,0 1.6,0 0,0'],
  E: [3.6, '3.6,6 0,6 0,0 3.6,0|0,3.1 2.8,3.1'],
  F: [3.6, '3.6,6 0,6 0,0|0,3.1 2.6,3.1'],
  G: [4.2, '~3.9,4.8 3.4,6.1 0,6.2 0,-0.2 4,-0.2 4,2.6|4.1,2.7 2.2,2.7'],
  H: [4, '0,0 0,6|4,0 4,6|0,3.1 4,3.1'],
  I: [1.6, '0.8,0 0.8,6|0.1,6 1.5,6|0.1,0 1.5,0'],
  J: [3.4, '~3.2,6 3.2,1.5 3.2,-0.2 0.4,-0.2 0,1.6'],
  K: [4, '0,0 0,6|3.8,6 0,2.6|1.3,3.7 4,0'],
  L: [3.4, '0,6 0,0 3.4,0'],
  M: [5, '0,0 0,6 2.5,2 5,6 5,0'],
  N: [4, '0,0 0,6 4,0 4,6'],
  O: [4.2, OH],
  P: [3.8, '0,0 0,6|~0,6 2,6 3.8,6 3.8,2.8 2,2.8 0,2.8'],
  Q: [4.2, OH + '|2.6,1.6 4.5,-0.7'],
  R: [4, '0,0 0,6|~0,6 2,6 3.8,6 3.8,2.8 2,2.8 0,2.8|1.8,2.8 4,0'],
  S: [3.8, '~3.6,5 3.4,6.2 0.1,6.2 0.1,3.2 3.8,3 3.8,-0.2 0.2,-0.2 0,1.1'],
  T: [4, '0,6 4,6|2,6 2,0'],
  U: [4, '~0,6 0,2 0,-0.2 4,-0.2 4,2 4,6'],
  V: [4, '0,6 2,0 4,6'],
  W: [5.4, '0,6 1.3,0 2.7,4.4 4.1,0 5.4,6'],
  X: [4, '0,6 4,0|4,6 0,0'],
  Y: [4, '0,6 2,3 4,6|2,3 2,0'],
  Z: [3.8, '0,6 3.8,6 0,0 3.8,0'],
  a: [3.3, BOWL + '|3.3,4.1 3.3,0'],
  b: [3.3, '0,6.2 0,0|' + BOWL],
  c: [3, '~3,3.1 2.6,4.2 0,4.2 0,-0.2 2.6,-0.2 3,0.9'],
  d: [3.3, BOWL + '|3.3,6.2 3.3,0'],
  e: [3.2, '~0.1,2.1 3.2,2.1 3.2,4.2 0,4.2 0,-0.2 2.6,-0.2 3.1,0.8'],
  f: [2.4, '~2.4,5.6 2.2,6.4 0.9,6.4 0.9,4.5 0.9,0|0,3.9 2.1,3.9'],
  g: [3.3, BOWL + '|~3.3,4.1 3.3,0 3.3,-2.1 0.6,-2.1 0.2,-1.2'],
  h: [3.2, '0,6.2 0,0|~0,2.6 0.4,4.2 3.2,4.4 3.2,2.5 3.2,0'],
  i: [0.8, '0.4,4 0.4,0|0.4,5.5 0.45,5.6'],
  j: [1.6, '~1.2,4 1.2,0 1.2,-2.1 -0.2,-2.1 -0.4,-1.3|1.2,5.5 1.25,5.6'],
  k: [3.2, '0,6.2 0,0|2.9,4 0,1.6|1.1,2.5 3.2,0'],
  l: [0.8, '0.4,6.2 0.4,0'],
  m: [5, '0,4 0,0|~0,2.6 0.3,4.2 2.5,4.4 2.5,2.5 2.5,0|~2.5,2.6 2.8,4.2 5,4.4 5,2.5 5,0'],
  n: [3.2, '0,4 0,0|~0,2.6 0.4,4.2 3.2,4.4 3.2,2.5 3.2,0'],
  o: [3.3, BOWL],
  p: [3.3, '0,4.1 0,-2.1|' + BOWL],
  q: [3.3, BOWL + '|3.3,4.1 3.3,-2.1'],
  r: [2.4, '0,4 0,0|~0,2.4 0.4,4.1 1.8,4.3 2.4,3.5'],
  s: [2.8, '~2.7,3.3 2.5,4.2 0.1,4.2 0.1,2.1 2.8,2 2.8,-0.2 0.2,-0.2 0,0.8'],
  t: [2.4, '~0.9,5.6 0.9,1.2 0.9,-0.1 2,-0.1 2.4,0.5|0,3.9 2.2,3.9'],
  u: [3.2, '~0,4 0,1.2 0.2,-0.2 2.6,-0.2 3.2,1.6|3.2,4 3.2,0'],
  v: [3.2, '0,4 1.6,0 3.2,4'],
  w: [4.6, '0,4 1.1,0 2.3,3 3.5,0 4.6,4'],
  x: [3, '0,4 3,0|3,4 0,0'],
  y: [3.2, '0,4 1.6,0.2|3.2,4 1.3,-0.9 0.3,-2.1'],
  z: [3, '0,4 3,4 0,0 3,0'],
  0: [3.6, '@1,6.1 2.6,6.1 3.6,4.6 3.6,1.4 2.6,-0.1 1,-0.1 0,1.4 0,4.6'],
  1: [2.4, '0.2,4.6 1.4,6 1.4,0|0.3,0 2.4,0'],
  2: [3.6, '~0.1,4.8 0.4,6.2 3.6,6.3 3.6,3.6 1.6,1.8 0,0|0,0 3.6,0'],
  3: [3.6, '~0.2,5.2 0.6,6.2 3.5,6.3 3.5,3.3 1.4,3.2|~1.4,3.2 3.7,3.1 3.7,-0.2 0.6,-0.2 0,1'],
  4: [3.8, '2.8,0 2.8,6 0,1.9 3.8,1.9'],
  5: [3.6, '3.4,6 0.3,6 0.2,3.4|~0.2,3.4 1.4,4.1 3.7,4 3.7,-0.2 0.6,-0.2 0,1'],
  6: [3.6, '~3.2,5.9 1.4,5.6 0,3 0,1.6|@1,3.6 2.6,3.6 3.6,2.7 3.6,0.8 2.6,-0.1 1,-0.1 0,0.8 0,2.7'],
  7: [3.6, '0,6 3.6,6 1.3,0'],
  8: [3.6, '@1.1,6.1 2.5,6.1 3.3,5.3 3.3,4 2.5,3.2 1.1,3.2 0.3,4 0.3,5.3|@1,3.2 2.6,3.2 3.6,2.3 3.6,0.8 2.6,-0.1 1,-0.1 0,0.8 0,2.3'],
  9: [3.6, '@1,6.1 2.6,6.1 3.6,5.2 3.6,3.4 2.6,2.5 1,2.5 0,3.4 0,5.2|~3.6,4.4 3.6,2.4 2.4,0.3 0.5,0'],
  '.': [1, '0.4,0 0.5,0.1'],
  ',': [1, '0.6,0.3 0.2,-0.9'],
  ':': [1, '0.4,0 0.5,0.1|0.4,3 0.5,3.1'],
  ';': [1, '0.6,0.3 0.2,-0.9|0.5,3 0.6,3.1'],
  '!': [1, '0.5,6 0.5,1.8|0.5,0 0.55,0.1'],
  '?': [3, '~0,4.9 0.3,6.2 3,6.3 3,3.8 1.4,3.2 1.4,1.8|1.4,0 1.45,0.1'],
  '-': [2.6, '0.2,2.6 2.4,2.6'],
  '\u2013': [3.4, '0,2.6 3.4,2.6'],
  '\u2014': [4.4, '0,2.6 4.4,2.6'],
  _: [3.5, '0,-0.4 3.5,-0.4'],
  '+': [3, '0,2.8 3,2.8|1.5,4.3 1.5,1.3'],
  '=': [3, '0,3.6 3,3.6|0,2 3,2'],
  '/': [2.8, '0,-0.4 2.8,6.4'],
  '\\': [2.8, '0,6.4 2.8,-0.4'],
  '(': [1.6, '~1.6,6.6 0,4.5 0,1.5 1.6,-0.6'],
  ')': [1.6, '~0,6.6 1.6,4.5 1.6,1.5 0,-0.6'],
  '[': [1.6, '1.5,6.5 0.2,6.5 0.2,-0.5 1.5,-0.5'],
  ']': [1.6, '0.1,6.5 1.4,6.5 1.4,-0.5 0.1,-0.5'],
  "'": [0.8, '0.5,6.2 0.3,4.8'],
  '\u2019': [0.8, '0.5,6.2 0.3,4.8'],
  '"': [1.8, '0.4,6.2 0.2,4.8|1.5,6.2 1.3,4.8'],
  '#': [4, '1.4,6 0.8,0|3.2,6 2.6,0|0.2,4 4,4|0,2 3.8,2'],
  '&': [4.2, '~4,0 0.6,4.4 0.6,6.2 2.6,6.2 2.6,4.4 0,2.2 0,-0.2 2.4,-0.2 4,2.4'],
  '%': [4, '0.2,0 3.8,6|@0.1,6 1.5,6 1.5,4.2 0.1,4.2|@2.5,1.8 3.9,1.8 3.9,0 2.5,0'],
  '*': [2.6, '1.3,6 1.3,3.6|0.2,5.4 2.4,4.2|2.4,5.4 0.2,4.2'],
  '<': [3, '3,5 0,2.8 3,0.6'],
  '>': [3, '0,5 3,2.8 0,0.6'],
  '\u2192': [4.6, '0,2.8 4.4,2.8|3,4.2 4.4,2.8 3,1.4'],
  '\u2190': [4.6, '4.6,2.8 0.2,2.8|1.6,4.2 0.2,2.8 1.6,1.4'],
  '\u2191': [3, '1.5,0 1.5,5.8|0.1,4.4 1.5,5.8 2.9,4.4'],
  '\u2193': [3, '1.5,5.8 1.5,0|0.1,1.4 1.5,0 2.9,1.4'],
  '\u2713': [4.2, '0,2.4 1.4,0.4 4.2,5.6'],
  '\u2717': [3.6, '0,5 3.6,0.4|3.4,5.2 0.2,0.2'],
  '\u00d7': [3, '0,4.4 3,1.2|3,4.4 0,1.2'],
  '\u2022': [1.6, '@0.4,3.4 1.2,3.4 1.2,2.4 0.4,2.4|0.8,2.9 0.85,2.95'],
  '\u00b0': [1.6, '@0.2,6.2 1.4,6.2 1.4,4.8 0.2,4.8'],
  '@': [4.6, '~3.2,2.6 2.4,1.4 1.2,1.6 1.2,3.6 2.4,4 3.2,3.4 3.2,1.6 4.4,1.4 4.6,3.6 3.4,5.6 1.2,5.6 0,3.6 0.2,0.8 2,-0.4 3.8,0.2'],
  '$': [3.6, '~3.4,4.8 3.2,5.8 0.2,5.8 0.2,3.1 3.6,2.9 3.6,0.2 0.4,0.2 0,1.2|1.8,6.8 1.8,-0.8'],
};
let handParsed = null;

function handGlyph(ch) {
  if (!handParsed) {
    handParsed = new Map();
    for (const key of Object.keys(HAND_GLYPHS)) {
      const [w, src] = HAND_GLYPHS[key];
      const strokes = src.split('|').map((s) => {
        let mode = 'l';
        if (s[0] === '~') { mode = 's'; s = s.slice(1); } else if (s[0] === '@') { mode = 'c'; s = s.slice(1); }
        const pts = s.split(' ').map((p) => p.split(',').map(Number));
        return { mode, pts };
      });
      handParsed.set(key, { w, strokes });
    }
  }
  return handParsed.get(ch) || null;
}

const HAND_UNIT = 0.118;      // grid unit as a fraction of the nominal font size
const HAND_GAP = 1.15;        // letter gap in grid units
const HAND_SPACE = 2.7;

function measureHand(text, size) {
  let w = 0;
  for (const ch of text) {
    if (ch === ' ') { w += HAND_SPACE; continue; }
    const g = handGlyph(ch);
    w += (g ? g.w : 3.6) + HAND_GAP;
  }
  return Math.max(0, w - HAND_GAP) * size * HAND_UNIT;
}

function penPath(ctx, pts, mode) {
  const n = pts.length;
  ctx.beginPath();
  if (mode === 'c' && n >= 3) {
    ctx.moveTo((pts[n - 1][0] + pts[0][0]) / 2, (pts[n - 1][1] + pts[0][1]) / 2);
    for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; ctx.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); }
    ctx.closePath();
  } else if (mode === 's' && n >= 3) {
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < n - 2; i++) { const a = pts[i], b = pts[i + 1]; ctx.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); }
    ctx.quadraticCurveTo(pts[n - 2][0], pts[n - 2][1], pts[n - 1][0], pts[n - 1][1]);
  } else {
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < n; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  }
  ctx.stroke();
}

/**
 * Write `text` by hand with its left edge at x and its baseline at y. Returns the width used.
 * pen: { weight (line width / size), slant, wobble, drift, rng }
 */
function drawHand(ctx, text, x, y, size, color, pen) {
  const u = size * HAND_UNIT, rng = pen.rng;
  const lw = Math.max(1.1, size * pen.weight);
  ctx.strokeStyle = color; ctx.fillStyle = color;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  let penX = x, drift = 0;
  const tmp = [];
  for (const ch of text) {
    if (ch === ' ') { penX += HAND_SPACE * u * (0.85 + rng() * 0.35); continue; }
    const g = handGlyph(ch);
    drift += (rng() - 0.5) * pen.drift * u; drift *= 0.9;
    if (!g) {                                   // not in the alphabet: fall back to a font
      ctx.save();
      ctx.font = 'italic ' + Math.round(size * 0.95) + 'px "Segoe Print", "Bradley Hand", "Marker Felt", "Comic Sans MS", cursive';
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      ctx.fillText(ch, penX, y + drift);
      ctx.restore();
      penX += (3.6 + HAND_GAP) * u;
      continue;
    }
    const sx = 0.92 + rng() * 0.16, sy = 0.93 + rng() * 0.14, rot = (rng() - 0.5) * 0.09, cr = Math.cos(rot), sr = Math.sin(rot);
    const jit = pen.wobble * u;
    for (const st of g.strokes) {
      tmp.length = 0;
      for (const p of st.pts) {
        const gx = (p[0] + pen.slant * p[1]) * u * sx + (rng() - 0.5) * jit, gy = -p[1] * u * sy + (rng() - 0.5) * jit;
        tmp.push([penX + gx * cr - gy * sr, y + drift + gx * sr + gy * cr]);
      }
      ctx.lineWidth = lw * (0.88 + rng() * 0.24);
      if (tmp.length === 2 && Math.abs(tmp[0][0] - tmp[1][0]) + Math.abs(tmp[0][1] - tmp[1][1]) < u * 0.6) ctx.lineWidth = lw * 1.35;   // a dot
      penPath(ctx, tmp, st.mode);
    }
    penX += (g.w * sx + HAND_GAP * (0.8 + rng() * 0.4)) * u;
  }
  return penX - x;
}

/** A hand-drawn, slightly wandering line (strike-throughs, underlines, rules). */
function handLine(ctx, x0, y0, x1, y1, lw, color, rng, wobble) {
  const n = Math.max(3, Math.round(Math.hypot(x1 - x0, y1 - y0) / 40) + 2), pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push([lerp(x0, x1, t) + (rng() - 0.5) * wobble, lerp(y0, y1, t) + (rng() - 0.5) * wobble * (i === 0 || i === n ? 0.4 : 1)]);
  }
  ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  penPath(ctx, pts, 's');
}

/** Dry-marker streaks: knock thin slivers out of what was just written inside the box. */
function erodeInk(ctx, rng, x0, y0, x1, y1, amount, size) {
  const n = Math.min(2600, Math.round((x1 - x0) * (y1 - y0) / 34 * amount * Math.min(1, 40 / size)));
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const x = x0 + rng() * (x1 - x0), y = y0 + rng() * (y1 - y0), a = -0.6 + (rng() - 0.5) * 1.1, l = Math.min(16, size * (0.04 + rng() * 0.2));
    ctx.strokeStyle = 'rgba(0,0,0,' + (0.12 + rng() * 0.4) + ')'; ctx.lineWidth = 0.5 + rng() * 0.9;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
  }
  ctx.restore();
}

const INK = { blue: '#1b2e7a', black: '#15171b', red: '#a5161b', green: '#14603a', white: '#eef0e6', grey: '#5a5f60', pencil: '#4a4a4e' };
const FONT_STACK = {
  sans: '"Helvetica Neue", Helvetica, Arial, "Liberation Sans", "Inter", sans-serif',
  serif: 'Georgia, "Times New Roman", "Liberation Serif", serif',
  mono: '"Courier New", Courier, "Liberation Mono", "DejaVu Sans Mono", monospace',
};
const TEXT_STYLES = {
  sign:       { w: 512, h: 128, bg: '#d6d5c4', color: '#1b2824', font: 'sans', bold: true, align: 'center', valign: 'middle', fit: 'shrink', pad: 0.12, border: true, grime: 0.3, lh: 1.16 },
  sign_dark:  { w: 512, h: 128, bg: '#1c3a32', color: '#e6ead8', font: 'sans', bold: true, align: 'center', valign: 'middle', fit: 'shrink', pad: 0.12, border: true, grime: 0.3, lh: 1.16 },
  plate:      { w: 256, h: 80, bg: '#b5b3a2', color: '#16181a', font: 'sans', bold: true, align: 'center', valign: 'middle', fit: 'shrink', pad: 0.14, border: false, grime: 0.25, lh: 1.14 },
  whiteboard: { w: 1024, h: 512, bg: '#dde2da', color: INK.blue, font: 'hand', align: 'left', valign: 'top', fit: 'wrap', pad: 0.07, border: true, grime: 0.5, lh: 1.42, weight: 0.085, auto: 0.085 },
  paper:      { w: 512, h: 724, bg: '#e2ddc8', color: '#1c1c20', font: 'mono', align: 'left', valign: 'top', fit: 'wrap', pad: 0.09, border: false, grime: 0.35, lh: 1.36, weight: 0.05, auto: 0.034 },
  memo:       { w: 512, h: 724, bg: '#e2ddc8', color: '#1c1c20', font: 'mono', align: 'left', valign: 'top', fit: 'wrap', pad: 0.09, border: false, grime: 0.35, lh: 1.36, weight: 0.05, auto: 0.034, letterhead: true },
  chart:      { w: 512, h: 724, bg: '#dfe2d2', color: '#1c2430', font: 'mono', align: 'left', valign: 'top', fit: 'wrap', pad: 0.08, border: false, grime: 0.3, lh: 1.4, weight: 0.05, auto: 0.04, ruled: true },
  note:       { w: 512, h: 512, bg: '#d9cf9a', color: INK.black, font: 'hand', align: 'left', valign: 'top', fit: 'wrap', pad: 0.1, border: false, grime: 0.3, lh: 1.45, weight: 0.055, auto: 0.08 },
  transparent: { w: 512, h: 256, bg: null, color: '#e8e8dc', font: 'sans', bold: true, align: 'center', valign: 'middle', fit: 'shrink', pad: 0.06, border: false, grime: 0, lh: 1.2 },
};

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

function textBackground(ctx, W, H, st, o, rng) {
  const grime = o.grime ?? st.grime, bg = o.bg === undefined ? st.bg : o.bg;
  ctx.clearRect(0, 0, W, H);
  if (!bg || bg === 'transparent') return 0;
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  const m = Math.min(W, H);
  let frame = 0;
  const border = o.border === undefined ? st.border : o.border;
  if (st.kind === 'whiteboard') {
    // sheen, then everything that was ever written here and wiped with a sleeve
    let g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, 'rgba(255,255,255,0.16)'); g.addColorStop(0.5, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(70,80,70,0.12)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const ghostPen = { weight: 0.08, slant: 0.1, wobble: 0.3, drift: 0.3, rng };
    const words = ['BED 4 obs', 'Dr. on call', 'NBM', 'discharge', '0600 bloods', 'call porter', 'x2', 'fluids', 'Rm 9', 'check'];
    for (let n = 0; n < Math.round(12 * grime); n++) {
      ctx.globalAlpha = 0.018 + rng() * 0.03;
      drawHand(ctx, rng.pick(words), W * (0.04 + rng() * 0.7), H * (0.15 + rng() * 0.75), m * (0.06 + rng() * 0.05), rng.pick([INK.blue, INK.black, INK.red, INK.green]), ghostPen);
    }
    ctx.globalAlpha = 1;
    ctx.lineCap = 'round';
    for (let n = 0; n < Math.round(16 * grime); n++) {          // eraser swipes
      const x = rng() * W, y = rng() * H, l = m * (0.2 + rng() * 0.5), a = (rng() - 0.5) * 0.8;
      ctx.strokeStyle = rng() < 0.6 ? 'rgba(236,240,232,0.16)' : 'rgba(70,80,110,0.035)'; ctx.lineWidth = m * (0.05 + rng() * 0.08);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + Math.cos(a) * l * 0.5, y + Math.sin(a) * l * 0.5 + (rng() - 0.5) * 30, x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
    }
    ctx.globalCompositeOperation = 'multiply';
    for (let n = 0; n < Math.round(8 * grime); n++) stain(ctx, W, H, rng, rng() * W, rng() < 0.5 ? H * (0.85 + rng() * 0.15) : rng() * H, m * (0.06 + rng() * 0.12), [170, 176, 170], 0.1, false, 5);
    ctx.globalCompositeOperation = 'source-over';
    if (border) {
      frame = Math.round(m * 0.03);
      const bar = (x, y, w, h, vert) => {
        const gg = vert ? ctx.createLinearGradient(x, 0, x + w, 0) : ctx.createLinearGradient(0, y, 0, y + h);
        gg.addColorStop(0, '#b4b8b6'); gg.addColorStop(0.35, '#8d9290'); gg.addColorStop(1, '#55595a');
        ctx.fillStyle = gg; ctx.fillRect(x, y, w, h);
      };
      bar(0, 0, W, frame, false); bar(0, H - frame * 1.6, W, frame * 1.6, false); bar(0, 0, frame, H, true); bar(W - frame, 0, frame, H, true);
      ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(frame, frame, W - 2 * frame, 3); ctx.fillRect(frame, frame, 3, H - 2 * frame);
      for (const [cx_, cy_] of [[0, 0], [W - frame * 1.3, 0], [0, H - frame * 1.6], [W - frame * 1.3, H - frame * 1.6]]) { ctx.fillStyle = '#3a3d3e'; ctx.fillRect(cx_, cy_, frame * 1.3, frame * 1.6); }
    }
    return frame;
  }
  if (st.kind === 'paper') {
    for (let n = 0; n < W * H / 260; n++) {                     // fibres
      ctx.fillStyle = rng() < 0.5 ? 'rgba(255,255,245,0.25)' : 'rgba(120,110,80,0.10)';
      ctx.fillRect(rng() * W, rng() * H, 1 + rng() * 2, 1);
    }
    if (st.ruled) {
      ctx.strokeStyle = 'rgba(70,110,150,0.32)'; ctx.lineWidth = 1;
      const lh = H / 26;
      ctx.beginPath();
      for (let y = lh * 3; y < H - lh; y += lh) { ctx.moveTo(W * 0.05, Math.round(y) + 0.5); ctx.lineTo(W * 0.95, Math.round(y) + 0.5); }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(170,60,60,0.35)'; ctx.beginPath(); ctx.moveTo(W * 0.3, lh * 2.4); ctx.lineTo(W * 0.3, H - lh); ctx.stroke();
    }
    if (st.letterhead) {
      ctx.fillStyle = 'rgba(30,60,52,0.85)'; ctx.fillRect(W * 0.09, H * 0.075, W * 0.82, Math.max(2, H * 0.004));
      ctx.fillRect(W * 0.09, H * 0.082, W * 0.82, 1);
    }
    ctx.globalCompositeOperation = 'multiply';
    let g = ctx.createRadialGradient(W / 2, H / 2, m * 0.3, W / 2, H / 2, Math.hypot(W, H) * 0.56);
    g.addColorStop(0, 'rgba(150,130,90,0)'); g.addColorStop(1, 'rgba(150,130,90,' + (0.4 * grime) + ')');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    if (grime > 0.15) {
      const fy = H * (0.45 + rng() * 0.1);                      // it was folded once
      g = ctx.createLinearGradient(0, fy - 5, 0, fy + 5);
      g.addColorStop(0, 'rgba(120,110,90,0)'); g.addColorStop(0.5, 'rgba(120,110,90,' + (0.45 * grime) + ')'); g.addColorStop(1, 'rgba(120,110,90,0)');
      ctx.fillStyle = g; ctx.fillRect(0, fy - 5, W, 10);
      for (let n = 0; n < Math.round(4 * grime); n++) stain(ctx, W, H, rng, rng() * W, rng() * H, m * (0.05 + rng() * 0.12), [176, 150, 100], 0.22, false, 5);
      if (grime > 0.3) {                                        // somebody's mug
        const x = W * (0.6 + rng() * 0.25), y = H * (0.7 + rng() * 0.2), r = m * 0.085;
        ctx.strokeStyle = 'rgba(120,84,40,' + (0.5 * grime) + ')'; ctx.lineWidth = m * 0.008;
        ctx.beginPath(); ctx.arc(x, y, r, 0.4, 5.6); ctx.stroke();
        ctx.strokeStyle = 'rgba(120,84,40,' + (0.2 * grime) + ')'; ctx.lineWidth = m * 0.02;
        ctx.beginPath(); ctx.arc(x, y, r * 0.96, 1, 4.4); ctx.stroke();
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    return 0;
  }
  // signs and plates
  let g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, 'rgba(255,255,255,0.10)'); g.addColorStop(1, 'rgba(0,0,0,0.16)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  if (grime > 0) {
    ctx.globalCompositeOperation = 'multiply';
    for (let n = 0; n < Math.round(7 * grime) + 1; n++) stain(ctx, W, H, rng, rng() * W, rng() * H, m * (0.2 + rng() * 0.5), [130, 126, 102], 0.15 * grime, false, 4);
    for (let n = 0; n < Math.round(10 * grime); n++) {
      const x = rng() * W, l = H * (0.2 + rng() * 0.7), gg = ctx.createLinearGradient(0, 0, 0, l);
      gg.addColorStop(0, 'rgba(90,84,60,' + (0.3 * grime) + ')'); gg.addColorStop(1, 'rgba(90,84,60,0)');
      ctx.fillStyle = gg; ctx.fillRect(x, 0, 1 + rng() * 3, l);
    }
    ctx.globalCompositeOperation = 'source-over';
    for (let n = 0; n < Math.round(14 * grime); n++) {
      const x = rng() * W, y = rng() * H, l = m * (0.05 + rng() * 0.3), a = rng() * 6.283;
      ctx.strokeStyle = rng() < 0.5 ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.14)'; ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
    }
  }
  if (border) {
    const bw = typeof border === 'number' ? border : Math.max(2, Math.round(m * 0.03)), inset = Math.round(m * 0.07);
    ctx.strokeStyle = o.borderColor || st.color; ctx.globalAlpha = 0.85; ctx.lineWidth = bw;
    const r = m * 0.06, x = inset, y = inset, w = W - 2 * inset, h = H - 2 * inset;
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
    ctx.stroke(); ctx.globalAlpha = 1;
    frame = inset + bw;
  }
  ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(0, H - 2, W, 2); ctx.fillRect(W - 2, 0, 2, H);
  ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fillRect(0, 0, W, 2); ctx.fillRect(0, 0, 2, H);
  return frame;
}

function resolveTextStyle(lines, o) {
  let name = o.style;
  if (!name) name = Array.isArray(lines) && lines.some((l) => l && typeof l === 'object' && (l.hand || l.font === 'hand')) ? 'whiteboard' : 'sign';
  const base = TEXT_STYLES[name] || TEXT_STYLES.sign;
  const kind = name === 'whiteboard' ? 'whiteboard' : (name === 'paper' || name === 'memo' || name === 'chart' || name === 'note') ? 'paper' : 'sign';
  return { ...base, kind, name };
}

const fontCss = (ln, size) => (ln.italic ? 'italic ' : '') + (ln.bold ? '700 ' : '400 ') + Math.max(4, Math.round(size)) + 'px ' + (FONT_STACK[ln.font] || ln.font || FONT_STACK.sans);

function renderText(canvas, lines, o = {}) {
  const st = resolveTextStyle(lines, o);
  const W = canvas.width, H = canvas.height, ctx = canvas.getContext('2d'), m = Math.min(W, H);
  const src = typeof lines === 'string' ? lines.split('\n') : Array.isArray(lines) ? lines : [String(lines ?? '')];
  const rng = makeRng(o.seed ?? 7);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.shadowBlur = 0;
  const frame = textBackground(ctx, W, H, st, o, rng);
  const pad = Math.max(frame + m * 0.03, o.pad === undefined ? st.pad * m : (o.pad <= 1 ? o.pad * m : o.pad));
  const availW = W - 2 * pad, availH = H - 2 * pad;
  const frac = (v, full) => (v <= 1 && v >= 0 ? v * full : v);

  // normalise
  const items = [];
  for (const raw of src) {
    const l = (raw && typeof raw === 'object') ? raw : { text: String(raw ?? '') };
    const hand = !!l.hand || l.font === 'hand' || (!l.font && st.font === 'hand');
    items.push({
      text: String(l.text ?? ''), size: l.size, color: INK[l.color] || l.color || o.color || st.color,
      font: hand ? 'hand' : (l.font || st.font), hand, handId: typeof l.hand === 'number' ? l.hand : 1,
      bold: l.bold ?? (hand ? false : !!st.bold), italic: !!l.italic, align: l.align || o.align || st.align,
      x: l.x, y: l.y, strike: l.strike, underline: l.underline, circle: l.circle, faded: l.faded || 0, rotate: l.rotate || 0,
      rule: l.rule, vrule: l.vrule, w: l.w, h: l.h, weight: l.weight,
    });
  }
  const flow = items.filter((it) => !it.rule && !it.vrule);
  const measure = (it, text, size) => {
    if (it.hand) return measureHand(text, size);
    ctx.font = fontCss(it, size);
    return ctx.measureText(text).width;
  };
  // sizes
  const auto = st.fit === 'shrink'
    ? Math.min(availH / Math.max(1, flow.length) / st.lh, m * 0.5)
    : m * (st.auto || 0.05);
  const out = [];
  for (const it of items) {
    if (it.rule || it.vrule) { out.push(it); continue; }
    let size = it.size ? (it.size <= 1 ? it.size * H : it.size) : auto;
    const maxW = it.x !== undefined && it.align === 'left' ? W - pad - frac(it.x, W) : availW;
    if (st.fit === 'shrink' || it.x !== undefined) {
      const w = measure(it, it.text, size);
      if (w > maxW && w > 0) size = Math.max(6, size * maxW / w);
      out.push({ ...it, size });
    } else {
      const words = it.text.split(' ');
      let cur = '';
      const pieces = [];
      for (const wd of words) {
        const trial = cur ? cur + ' ' + wd : wd;
        if (cur && measure(it, trial, size) > maxW) { pieces.push(cur); cur = wd; } else cur = trial;
      }
      pieces.push(cur);
      pieces.forEach((p, i) => out.push({ ...it, text: p, size, cont: i > 0 }));
    }
  }
  // vertical placement
  const lhOf = (it) => it.size * st.lh * (it.hand ? 1.06 : 1);
  let total = 0;
  for (const it of out) if (!it.rule && !it.vrule && it.y === undefined) total += lhOf(it);
  let cy = st.valign === 'middle' ? Math.max(pad * 0.6, (H - total) / 2) : pad + (st.letterhead ? H * 0.03 : 0);

  // hand-written lines go through a scratch layer so the ink can be broken up like a tired marker
  let layer = null, lctx = null;
  const pens = {};
  const penFor = (it) => {
    const id = it.handId | 0;
    if (!pens[id]) {
      const pr = makeRng(977 + id * 131);
      pens[id] = { slant: 0.04 + pr() * 0.2 - (id % 3 === 0 ? 0.2 : 0), wobble: 0.16 + pr() * 0.14, drift: 0.2 + pr() * 0.25, scale: 0.92 + pr() * 0.2 };
    }
    return pens[id];
  };
  for (const it of out) {
    if (it.rule || it.vrule) {
      const x = frac(it.x ?? pad, W), y = frac(it.y ?? cy, H);
      const col = INK[it.color] || it.color || st.color, lw = Math.max(1.2, m * 0.0075);
      const r2 = makeRng(hashStr('rule' + x + ',' + y));
      if (it.rule) handLine(ctx, x, y, x + frac(it.w ?? (W - pad - x), W), y + (r2() - 0.5) * 4, lw, col, r2, m * 0.006);
      else handLine(ctx, x, y, x + (r2() - 0.5) * 4, y + frac(it.h ?? (H - pad - y), H), lw, col, r2, m * 0.006);
      continue;
    }
    const lh = lhOf(it);
    let top;
    if (it.y !== undefined) { top = frac(it.y, H); cy = top + lh; } else { top = cy; cy += lh; }
    if (!it.text) continue;
    const width = measure(it, it.text, it.size);
    let x;
    if (it.x !== undefined) { const ax = frac(it.x, W); x = it.align === 'center' ? ax - width / 2 : it.align === 'right' ? ax - width : ax; }
    else x = it.align === 'center' ? (W - width) / 2 : it.align === 'right' ? W - pad - width : pad;
    const base = top + (st.kind === 'sign' ? lh * 0.5 + it.size * 0.36 : it.size * (it.hand ? 0.86 : 0.8));
    const lr = makeRng(hashStr(it.text) ^ (Math.round(top) * 2654435761));
    let target = ctx;
    if (it.hand) {
      if (!layer) { layer = newCanvas(W, H); lctx = layer.getContext('2d'); }
      lctx.setTransform(1, 0, 0, 1, 0, 0); lctx.clearRect(0, 0, W, H);
      target = lctx;
    }
    target.save();
    if (it.rotate) { target.translate(x + width / 2, base); target.rotate(it.rotate * Math.PI / 180); target.translate(-(x + width / 2), -base); }
    let used = width;
    if (it.hand) {
      const p = penFor(it);
      const weight = it.weight ?? st.weight ?? 0.085;
      const slope = (lr() - 0.5) * 0.03;                       // nobody writes level on a wall
      target.translate(x, base); target.rotate(slope); target.translate(-x, -base);
      used = drawHand(target, it.text, x, base, it.size, it.color, { weight, slant: p.slant, wobble: p.wobble, drift: p.drift, rng: lr });
      if (it.underline) handLine(target, x - it.size * 0.1, base + it.size * 0.2, x + used + it.size * 0.1, base + it.size * 0.2 + (lr() - 0.5) * 3, it.size * weight, it.color, lr, it.size * 0.03);
      if (it.circle) {
        const cxp = x + used / 2, cyp = base - it.size * 0.3, rx = used / 2 + it.size * 0.4, ry = it.size * 0.75, pts = [];
        const a0 = lr() * 6.283;
        for (let j = 0; j < 11; j++) { const a = a0 + j / 9 * 6.283; pts.push([cxp + Math.cos(a) * rx * (1 + (lr() - 0.5) * 0.08 + j * 0.006), cyp + Math.sin(a) * ry * (1 + (lr() - 0.5) * 0.1)]); }
        target.strokeStyle = INK[it.circle] || (typeof it.circle === 'string' ? it.circle : it.color); target.lineWidth = it.size * weight;
        penPath(target, pts, 's');
      }
    } else {
      target.fillStyle = it.color; target.textBaseline = 'alphabetic'; target.textAlign = 'left';
      target.font = fontCss(it, it.size);
      if (it.font === 'mono' && st.kind === 'paper') {         // a typewriter with a worn ribbon
        const adv = target.measureText('M').width;
        let px = x;
        for (const ch of it.text) {
          if (ch !== ' ') {
            target.globalAlpha = 0.72 + lr() * 0.28;
            const dy = (lr() - 0.5) * it.size * 0.05;
            target.fillText(ch, px, base + dy);
            if (lr() < 0.12) { target.globalAlpha = 0.35; target.fillText(ch, px + 0.6, base + dy); }
          }
          px += adv;
        }
        target.globalAlpha = 1;
      } else {
        if (st.kind === 'sign' && it.bold) { target.fillStyle = 'rgba(0,0,0,0.25)'; target.fillText(it.text, x + 1, base + 1.5); target.fillStyle = it.color; }
        target.fillText(it.text, x, base);
      }
      if (it.underline) { target.fillRect(x, base + it.size * 0.12, width, Math.max(1, it.size * 0.06)); }
    }
    if (it.strike) {
      // always a human hand, even over typed text: a hard, slightly slanted line (two passes when angry)
      const col = INK[it.strike] || (typeof it.strike === 'string' && it.strike !== 'scribble' ? it.strike : (it.hand ? it.color : INK.black));
      const lw = it.size * (it.hand ? (it.weight ?? st.weight ?? 0.085) * 1.1 : 0.075);
      const ym = base - it.size * 0.27, ext = it.size * 0.22;
      const y0 = ym + (lr() - 0.5) * it.size * 0.12, y1 = ym + (lr() - 0.5) * it.size * 0.2;
      handLine(target, x - ext, y0, x + used + ext, y1, lw, col, lr, it.size * 0.05);
      if (it.strike === 2 || it.strike === 'scribble') {
        handLine(target, x + used + ext * 0.7, y1 + it.size * 0.12, x - ext * 0.6, y0 + it.size * 0.16, lw, col, lr, it.size * 0.07);
        handLine(target, x - ext * 0.3, y0 - it.size * 0.1, x + used + ext * 0.4, y1 - it.size * 0.14, lw * 0.9, col, lr, it.size * 0.07);
      }
    }
    target.restore();
    if (it.hand) {
      const erosion = (st.kind === 'whiteboard' ? 0.55 : 0.12) + it.faded * 2.2;
      erodeInk(lctx, lr, x - it.size, top - it.size * 0.4, x + used + it.size, top + lh + it.size * 0.4, erosion, it.size);
      if (it.faded) {                                           // half wiped with the side of a hand
        lctx.save(); lctx.globalCompositeOperation = 'destination-out'; lctx.lineCap = 'round';
        for (let n = 0; n < 3; n++) {
          lctx.strokeStyle = 'rgba(0,0,0,' + (0.25 * it.faded + lr() * 0.3 * it.faded) + ')'; lctx.lineWidth = it.size * (0.3 + lr() * 0.4);
          const yy = top + lh * (0.2 + lr() * 0.6);
          lctx.beginPath(); lctx.moveTo(x + used * lr() * 0.3, yy); lctx.lineTo(x + used * (0.6 + lr() * 0.5), yy + (lr() - 0.5) * it.size * 0.5); lctx.stroke();
        }
        lctx.restore();
      }
      ctx.globalAlpha = (st.kind === 'whiteboard' ? 0.9 : 0.96) * (1 - it.faded * 0.45);
      ctx.drawImage(layer, 0, 0);
      ctx.globalAlpha = 1;
    }
  }
  ctx.restore();
}

/**
 * Text on a surface → THREE.CanvasTexture (not cached; dispose it yourself).
 *   lines: 'EXIT' | 'a\nb' | [{ text, size (px, or 0..1 of the height), color (css or 'blue'|'black'|'red'|'green'),
 *            font ('sans'|'serif'|'mono'|'hand'|css family), align, x, y (px, or 0..1 of w/h; y = top of the line),
 *            strike (true | 2 | 'scribble' | colour), hand (true | writer number), bold, italic, underline,
 *            circle, faded (0..1 half-erased), rotate (degrees) } | { rule: true, x, y, w } | { vrule: true, x, y, h }]
 *   opts:  { w, h, bg (css | null = transparent), pad, grime (0..1), border,
 *            style: 'sign' | 'sign_dark' | 'plate' | 'whiteboard' | 'paper' | 'memo' | 'chart' | 'note' | 'transparent',
 *            color, align, seed }
 * With no style, lines containing `hand` make a whiteboard, anything else a sign.
 */
export function makeTextTexture(lines, opts = {}) {
  const st = resolveTextStyle(lines, opts);
  const w = clamp(Math.round(opts.w || st.w), 16, 1024), h = clamp(Math.round(opts.h || st.h), 16, 1024);
  const c = newCanvas(w, h);
  renderText(c, lines, opts);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.name = 'text:' + st.name;
  t.userData.text = { lines, opts: { ...opts } };
  return t;
}

/** Redraw a makeTextTexture() texture in place (same canvas, same size). opts are merged over the old ones. */
export function updateTextTexture(texture, lines, opts) {
  if (!texture || !texture.image || !texture.image.getContext) { warnOnce('utt', 'updateTextTexture: not a text texture'); return texture; }
  const prev = (texture.userData && texture.userData.text) || {};
  const o = { ...(prev.opts || {}), ...(opts || {}) };
  const ln = lines === undefined ? prev.lines : lines;
  renderText(texture.image, ln, o);
  texture.userData.text = { lines: ln, opts: o };
  texture.needsUpdate = true;
  return texture;
}

/* ============================================ WAVE 2: ROOM 9, LIFT CAR, BASEMENT */

/** A cabbage rose seen from the front: ragged outer petals, a tighter heart, a dark swirl. */
function paperRose(ctx, rng, x, y, r, pal) {
  const n = 6, a0 = rng() * 6.283;
  for (let i = 0; i < n; i++) {
    const a = a0 + i / n * 6.283 + (rng() - 0.5) * 0.3, d = r * 0.46;
    ctx.fillStyle = css(mix3(pal.light, pal.mid, 0.15 + rng() * 0.5), 0.96);
    ctx.beginPath(); ctx.ellipse(x + Math.cos(a) * d, y + Math.sin(a) * d, r * 0.6, r * 0.5, a, 0, 6.283); ctx.fill();
  }
  ctx.lineCap = 'round';
  for (let i = 0; i < n; i++) {                                   // shadow between the outer petals
    const a = a0 + (i + 0.5) / n * 6.283;
    ctx.strokeStyle = css(pal.dark, 0.3); ctx.lineWidth = Math.max(0.8, r * 0.07);
    ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * r * 0.42, y + Math.sin(a) * r * 0.42); ctx.lineTo(x + Math.cos(a) * r * 0.92, y + Math.sin(a) * r * 0.92); ctx.stroke();
  }
  for (let i = 0; i < 5; i++) {
    const a = a0 + 0.5 + i / 5 * 6.283, d = r * 0.24;
    ctx.fillStyle = css(mix3(pal.mid, pal.dark, rng() * 0.4), 0.95);
    ctx.beginPath(); ctx.ellipse(x + Math.cos(a) * d, y + Math.sin(a) * d, r * 0.36, r * 0.3, a, 0, 6.283); ctx.fill();
  }
  ctx.fillStyle = css(pal.dark, 0.95);
  ctx.beginPath(); ctx.arc(x, y, r * 0.22, 0, 6.283); ctx.fill();
  ctx.strokeStyle = css(pal.light, 0.75); ctx.lineWidth = Math.max(0.7, r * 0.07);
  ctx.beginPath(); ctx.arc(x + r * 0.03, y - r * 0.02, r * 0.3, a0, a0 + 3.6); ctx.stroke();
  ctx.beginPath(); ctx.arc(x - r * 0.02, y + r * 0.02, r * 0.14, a0 + 2.5, a0 + 6.6); ctx.stroke();
}

function paperLeaf(ctx, x, y, len, wd, ang, col, vein) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
  ctx.fillStyle = col;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(len * 0.45, -wd, len, 0); ctx.quadraticCurveTo(len * 0.45, wd, 0, 0); ctx.fill();
  ctx.strokeStyle = vein; ctx.lineWidth = Math.max(0.6, wd * 0.14);
  ctx.beginPath(); ctx.moveTo(len * 0.06, 0); ctx.lineTo(len * 0.9, 0); ctx.stroke();
  ctx.restore();
}

/** One sprig of the Room 9 wallpaper: kind 0 = a full rose with buds and leaves, kind 1 = a small spray of blossom. */
function paperSprig(ctx, rng, x, y, u, kind, pal) {
  const leaf = (dx, dy, len, wd, ang, t) => paperLeaf(ctx, x + dx * u, y + dy * u, len * u, wd * u, ang, css(mix3(pal.leaf, pal.leafDk, t), 0.95), css(pal.leafDk, 0.7));
  ctx.lineCap = 'round';
  if (kind === 0) {
    ctx.strokeStyle = css(pal.leafDk, 0.85); ctx.lineWidth = Math.max(0.8, u * 0.012);
    ctx.beginPath(); ctx.moveTo(x - u * 0.02, y + u * 0.05); ctx.quadraticCurveTo(x - u * 0.1, y + u * 0.16, x - u * 0.04, y + u * 0.27); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + u * 0.03, y); ctx.quadraticCurveTo(x + u * 0.13, y - u * 0.07, x + u * 0.15, y - u * 0.16); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x - u * 0.03, y); ctx.quadraticCurveTo(x - u * 0.14, y - u * 0.02, x - u * 0.17, y - u * 0.1); ctx.stroke();
    leaf(-0.05, 0.17, 0.11, 0.032, 2.5, 0.2); leaf(-0.06, 0.2, 0.1, 0.03, 0.6, 0.6); leaf(-0.04, 0.25, 0.07, 0.022, 1.9, 0.4);
    leaf(0.04, 0.03, 0.12, 0.035, 0.35, 0.5); leaf(-0.04, 0.04, 0.115, 0.034, 2.75, 0.1); leaf(0.02, -0.04, 0.1, 0.03, -1.15, 0.7); leaf(-0.03, 0.05, 0.1, 0.03, 1.75, 0.8);
    paperRose(ctx, rng, x, y, u * 0.082, pal);
    for (const [bx, by, br] of [[0.155, -0.175, 0.03], [-0.18, -0.115, 0.026]]) {       // buds
      leaf(bx - 0.005, by + 0.02, 0.05, 0.018, -1.2, 0.5); leaf(bx + 0.005, by + 0.02, 0.05, 0.018, -1.9, 0.3);
      ctx.fillStyle = css(pal.mid, 0.95); ctx.beginPath(); ctx.ellipse(x + bx * u, y + by * u, br * u * 0.75, br * u, 0.2, 0, 6.283); ctx.fill();
      ctx.fillStyle = css(pal.dark, 0.7); ctx.beginPath(); ctx.ellipse(x + (bx + 0.006) * u, y + (by + 0.004) * u, br * u * 0.3, br * u * 0.75, 0.2, 0, 6.283); ctx.fill();
    }
  } else {
    ctx.strokeStyle = css(pal.leafDk, 0.8); ctx.lineWidth = Math.max(0.7, u * 0.009);
    ctx.beginPath(); ctx.moveTo(x - u * 0.07, y + u * 0.09); ctx.quadraticCurveTo(x, y + u * 0.02, x + u * 0.07, y - u * 0.08); ctx.stroke();
    leaf(-0.06, 0.08, 0.075, 0.022, -0.3, 0.3); leaf(-0.02, 0.04, 0.07, 0.02, 2.6, 0.7); leaf(0.03, -0.02, 0.065, 0.02, 0.5, 0.4);
    for (const [fx, fy, fr, c] of [[0.07, -0.09, 0.026, 0], [0, 0.0, 0.022, 1], [-0.085, 0.1, 0.02, 0], [0.045, 0.03, 0.016, 1]]) {
      const cx = x + fx * u, cy = y + fy * u, r = fr * u, a0 = rng() * 6.283;
      for (let i = 0; i < 5; i++) {
        const a = a0 + i / 5 * 6.283;
        ctx.fillStyle = css(c ? pal.blue : mix3(pal.light, pal.mid, 0.3), 0.95);
        ctx.beginPath(); ctx.arc(cx + Math.cos(a) * r * 0.55, cy + Math.sin(a) * r * 0.55, r * 0.5, 0, 6.283); ctx.fill();
      }
      ctx.fillStyle = css(pal.gold, 0.95); ctx.beginPath(); ctx.arc(cx, cy, r * 0.28, 0, 6.283); ctx.fill();
    }
  }
}

function genWallRoom9(S, o) {
  // The one pretty wall in the building. 3 m x 3 m, v = height: cream skirting 0..0.13, sage tongue-and-groove
  // dado to 0.94, cream dado rail to 1.02, faded rose wallpaper to 2.42, a border strip to 2.56, cream above.
  const rng = makeRng(o.seed);
  const k = S / 512, ppm = S / 3;
  const c = newCanvas(S, S), ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S), d = img.data;
  const mott = field(S, S, 4, 4, 4, o.seed + 1);
  const fibre = field(S, S, 96, 3, 2, o.seed + 2);
  const age = field(S, S, 3, 3, 4, o.seed + 3, 0.55);
  const paper = [226, 211, 178], cream = [214, 202, 170], sage = [132, 148, 116], frieze = [220, 209, 180];
  const plank = S / 30;                                            // 0.1 m boards
  for (let y = 0; y < S; y++) {
    const h = (1 - (y + 0.5) / S) * 3;
    for (let x = 0; x < S; x++) {
      const i = y * S + x, p = i * 4;
      let base, sh = 0.95 + mott[i] * 0.08 + (rng() - 0.5) * 0.035;
      if (h < 0.13) {                                              // skirting board
        base = cream;
        sh *= h > 0.112 ? 1.16 : h > 0.095 ? 0.84 : 0.93 + h * 0.5;
        if (h < 0.012) sh *= 0.6;
      } else if (h < 0.94) {                                       // painted boards
        base = sage;
        const lx = x % plank, b = Math.floor(x / plank);
        sh *= 0.96 + ((b * 7919) % 13) / 13 * 0.07;
        if (lx < 1.2 * k) sh *= 0.6; else if (lx < 2.6 * k) sh *= 1.14; else if (lx > plank - 1.5 * k) sh *= 0.86;
        sh *= 1 - 0.3 * Math.pow(smoothstep(0.86, 0.94, h), 2);    // shadow under the rail
        sh *= 1 - 0.16 * smoothstep(0.5, 0.13, h) * (0.5 + age[i]); // a little scuffing low down
        sh += (fibre[i] - 0.5) * 0.03;
      } else if (h < 1.02) {                                       // dado rail
        base = cream;
        const t = (h - 0.94) / 0.08;
        sh *= t > 0.8 ? 1.2 : t < 0.2 ? 0.66 : t < 0.5 ? 0.9 : 1.04;
      } else if (h < 2.42) {                                       // wallpaper ground
        base = paper;
        sh += (fibre[i] - 0.5) * 0.035;
        sh *= 1 - 0.1 * smoothstep(1.16, 1.02, h);                 // dust above the rail
      } else if (h < 2.56) {
        base = mix3(paper, [196, 160, 132], 0.55);                 // border strip: a deeper, pinker ground
      } else {
        base = frieze;
        sh *= 1 - 0.1 * smoothstep(2.62, 3.0, h);
      }
      const a = age[i];
      d[p] = b255(base[0] * sh * (1 - a * 0.03)); d[p + 1] = b255(base[1] * sh * (1 - a * 0.05)); d[p + 2] = b255(base[2] * sh * (1 - a * 0.12)); d[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const Y = (h) => (1 - h / 3) * S;
  const pal = { light: [224, 168, 160], mid: [196, 118, 116], dark: [142, 70, 78], leaf: [128, 148, 100], leafDk: [84, 106, 74], blue: [136, 152, 176], gold: [206, 168, 96] };

  // the printed pattern goes on its own layer so it can be faded as a whole
  const lay = newCanvas(S, S), lx = lay.getContext('2d');
  const colW = S / 6, u = ppm;                                     // six 0.5 m columns → seamless in u
  lx.save();
  lx.beginPath(); lx.rect(0, Y(2.42), S, Y(1.02) - Y(2.42)); lx.clip();
  for (let col = 0; col < 6; col++) {                              // pinstripes between the columns
    const x = col * colW;
    lx.fillStyle = css(pal.gold, 0.4); lx.fillRect(x - 3.2 * k, 0, 1.4 * k, S); lx.fillRect(x + 1.8 * k, 0, 1.4 * k, S);
    lx.fillStyle = css(pal.mid, 0.28); lx.fillRect(x - 0.6 * k, 0, 1.2 * k, S);
  }
  for (let col = 0; col < 6; col++) {
    const xc = (col + 0.5) * colW;
    for (let row = -1; row < 5; row++) {
      const yc = Y(1.2 + row * 0.5 + (col & 1 ? 0.25 : 0));
      wrapDraw(lx, S, S, xc, yc, colW, () => paperSprig(lx, rng, xc + (rng() - 0.5) * k, yc, u, 0, pal));
      const y2 = Y(1.45 + row * 0.5 + (col & 1 ? 0.25 : 0));
      wrapDraw(lx, S, S, xc, y2, colW, () => paperSprig(lx, rng, xc, y2, u, 1, pal));
    }
  }
  lx.restore();
  // border strip: small roses nose to tail between two ruled lines
  lx.save();
  lx.beginPath(); lx.rect(0, Y(2.56), S, Y(2.42) - Y(2.56)); lx.clip();
  for (let n = 0; n < 12; n++) {
    const x = (n + 0.5) * S / 12, y = Y(2.49);
    paperLeaf(lx, x - 0.1 * u, y, 0.07 * u, 0.02 * u, 3.3, css(pal.leaf, 0.95), css(pal.leafDk, 0.7));
    paperLeaf(lx, x + 0.1 * u, y, 0.07 * u, 0.02 * u, -0.16, css(pal.leafDk, 0.95), css(pal.leafDk, 0.7));
    paperRose(lx, rng, x, y, 0.045 * u, pal);
  }
  lx.restore();
  lx.fillStyle = css(pal.dark, 0.7); lx.fillRect(0, Y(2.56), S, 1.5 * k); lx.fillRect(0, Y(2.42) - 1.5 * k, S, 1.5 * k);
  lx.fillStyle = css(pal.gold, 0.8); lx.fillRect(0, Y(2.56) + 2.5 * k, S, 1.2 * k); lx.fillRect(0, Y(2.42) - 4 * k, S, 1.2 * k);
  ctx.globalAlpha = 0.86;
  ctx.drawImage(lay, 0, 0);
  ctx.globalAlpha = 1;

  // thirty years of sun and one careful owner: bleached patches, butt joints between drops, a faint tide low down
  ctx.save();
  ctx.beginPath(); ctx.rect(0, Y(2.56), S, Y(1.02) - Y(2.56)); ctx.clip();
  for (let n = 0; n < 5; n++) stain(ctx, S, S, rng, rng() * S, Y(1.2 + rng() * 1.2), (0.25 + rng() * 0.3) * ppm, [236, 224, 196], 0.12, true, 6);
  ctx.globalCompositeOperation = 'multiply';
  for (let col = 0; col < 6; col++) { ctx.fillStyle = 'rgba(150,132,100,0.16)'; ctx.fillRect(col * colW + colW * 0.5 - 0.5 * k, 0, Math.max(1, k), S); }
  for (let n = 0; n < 3; n++) stain(ctx, S, S, rng, rng() * S, Y(1.05 + rng() * 0.3), (0.12 + rng() * 0.2) * ppm, [176, 150, 108], 0.1, true, 5);
  ctx.restore();
  ctx.globalCompositeOperation = 'multiply';
  const tea = ctx.createLinearGradient(0, Y(3), 0, Y(2.2));          // nicotine-warm toward the ceiling
  tea.addColorStop(0, 'rgba(196,170,120,0.22)'); tea.addColorStop(1, 'rgba(196,170,120,0)');
  ctx.fillStyle = tea; ctx.fillRect(0, 0, S, Y(2.2));
  ctx.globalCompositeOperation = 'source-over';
  // knocks on the boards from a bed and a wheelchair
  for (let n = 0; n < 7; n++) {
    const y = Y(0.3 + rng() * 0.5), x = rng() * S, len = (0.05 + rng() * 0.25) * ppm;
    ctx.strokeStyle = rng() < 0.5 ? 'rgba(40,48,36,0.2)' : 'rgba(214,214,190,0.22)'; ctx.lineWidth = (0.8 + rng() * 1.4) * k; ctx.lineCap = 'round';
    wrapDraw(ctx, S, S, x + len / 2, y, len, () => { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + len, y + (rng() - 0.5) * 3 * k); ctx.stroke(); });
  }
  return { color: c };
}

function genWallSteel(S, o) {
  // Bed-lift car lining: four brushed stainless panels per 3 m, a scuffed bumper band low down, greasy at hand height.
  const rng = makeRng(o.seed);
  const k = S / 512, ppm = S / 3;
  const c = newCanvas(S, S), ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S), d = img.data;
  const grain = field(S, S, 128, 2, 3, o.seed + 1, 0.6), mott = field(S, S, 3, 3, 4, o.seed + 2), dirt = field(S, S, 5, 4, 5, o.seed + 3, 0.55);
  const pw = S / 4, sw = Math.max(1, Math.round(1.6 * k));
  for (let y = 0; y < S; y++) {
    const h = (1 - (y + 0.5) / S) * 3;
    for (let x = 0; x < S; x++) {
      const i = y * S + x, p = i * 4, lx = x % pw, pn = Math.floor(x / pw);
      let v = 138 + (grain[i] - 0.5) * 46 + (mott[i] - 0.5) * 22 + (rng() - 0.5) * 7 + ((pn * 37) % 5 - 2) * 2.5;
      if (lx < sw) v *= 0.38; else if (lx < sw * 2.2) v *= 1.22; else if (lx > pw - sw * 1.5) v *= 0.8;      // panel joint
      if (h > 0.2 && h < 0.42) {                                    // bumper band, raised: lit top lip, dark under-lip
        v *= 0.9;
        if (h > 0.4) v *= 1.4; else if (h < 0.215) v *= 0.5;
        v -= smoothstep(0.45, 0.8, dirt[i]) * 30;
      } else if (h < 0.2) v *= 0.72 + h * 0.9;
      else if (h < 0.46) v *= 0.82;                                 // shadow above the band
      if (h > 2.02 && h < 2.045) v *= 0.5;                          // upper trim joint
      v *= 1 - 0.2 * smoothstep(0.5, 0.9, dirt[i]) * smoothstep(1.7, 0.9, h);
      v *= 1 - 0.22 * smoothstep(2.5, 3.0, h);
      d[p] = b255(v * 0.96); d[p + 1] = b255(v); d[p + 2] = b255(v * 0.97); d[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const Y = (h) => (1 - h / 3) * S;
  for (let pn = 0; pn < 4; pn++) for (const hh of [0.5, 1.98, 2.1, 2.72]) for (const sx of [0.06, 0.94]) screw(ctx, (pn + sx) * pw, Y(hh), 2.2 * k);
  // trolley rash on the band, long shallow scratches above it
  ctx.lineCap = 'round';
  for (let n = 0; n < 60; n++) {
    const band = n < 34, x = rng() * S, y = band ? Y(0.22 + rng() * 0.18) : Y(0.5 + rng() * rng() * 1.3), l = (band ? 0.04 + rng() * 0.3 : 0.05 + rng() * 0.5) * ppm;
    ctx.strokeStyle = rng() < 0.55 ? 'rgba(236,240,236,' + (0.1 + rng() * 0.2) + ')' : 'rgba(18,20,20,' + (0.12 + rng() * 0.22) + ')'; ctx.lineWidth = (0.6 + rng() * 1.1) * k;
    const dy = (rng() - 0.5) * (band ? 3 : 14) * k;
    wrapDraw(ctx, S, S, x + l / 2, y, l, () => { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + l, y + dy); ctx.stroke(); });
  }
  // dents: a dark crescent with a lit lip
  for (let n = 0; n < 5; n++) {
    const x = rng() * S, y = Y(0.55 + rng() * 0.7), r = (5 + rng() * 9) * k;
    wrapDraw(ctx, S, S, x, y, r * 2, () => { softBlob(ctx, x, y, r, [20, 22, 22], 0.3); softBlob(ctx, x + r * 0.35, y + r * 0.4, r * 0.7, [235, 240, 236], 0.2); });
  }
  ctx.globalCompositeOperation = 'multiply';
  for (let n = 0; n < 9; n++) stain(ctx, S, S, rng, rng() * S, Y(0.95 + rng() * 0.6), (0.06 + rng() * 0.14) * ppm, [150, 146, 128], 0.2, true, 5);   // palms, shoulders
  for (let n = 0; n < 6; n++) {                                     // something ran down from the ceiling vent
    const x = rng() * S, l = (0.3 + rng() * 1.2) * ppm, w = (1.5 + rng() * 5) * k;
    const g = ctx.createLinearGradient(0, 0, 0, l);
    g.addColorStop(0, 'rgba(96,84,60,0.34)'); g.addColorStop(1, 'rgba(96,84,60,0)');
    ctx.fillStyle = g; wrapDraw(ctx, S, S, x, 0, w, () => ctx.fillRect(x, 0, w, l));
  }
  ctx.globalCompositeOperation = 'source-over';
  return { color: c };
}

function genCeilingBare(S, o) {
  // Basement soffit, 2.4 m x 2.4 m: board-marked concrete, tie holes weeping rust, salts, and two surface
  // conduits running along u (the corridor's length) with one branch crossing them.
  const rng = makeRng(o.seed);
  const k = S / 512, ppm = S / 2.4;
  const c = newCanvas(S, S), ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S), d = img.data;
  const mott = field(S, S, 5, 5, 5, o.seed + 1, 0.6), damp = field(S, S, 3, 3, 5, o.seed + 2, 0.55), pit = field(S, S, 128, 128, 1, o.seed + 3), grainF = field(S, S, 3, 96, 2, o.seed + 4);
  const bw = S / 12;                                               // 0.2 m shutter boards, running along u
  for (let y = 0; y < S; y++) {
    const b = Math.floor(y / bw), ly = y - b * bw, tone = 0.94 + ((b * 5081) % 11) / 11 * 0.1;
    for (let x = 0; x < S; x++) {
      const i = y * S + x, p = i * 4;
      let sh = tone * (0.84 + mott[i] * 0.26) + (grainF[i] - 0.5) * 0.07 + (rng() - 0.5) * 0.05;
      if (ly < 1.3 * k) sh *= 0.66; else if (ly < 2.6 * k) sh *= 1.1;                      // fin between boards
      if (pit[i] > 0.9) sh *= 0.62;                                                         // blowholes
      const wet = smoothstep(0.52, 0.86, damp[i]);
      sh *= 1 - wet * 0.34;
      let r = 112 * sh, g = 113 * sh, bl = 104 * sh;
      const salt = smoothstep(0.42, 0.52, damp[i]) * smoothstep(0.62, 0.52, damp[i]) * (0.25 + pit[i] * 0.5);   // tide line round each damp patch
      r += salt * 70; g += salt * 72; bl += salt * 66;
      g += wet * 5;
      d[p] = b255(r); d[p + 1] = b255(g); d[p + 2] = b255(bl); d[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  // tie holes on a 0.6 m grid, some weeping
  for (let gy = 0; gy < 4; gy++) for (let gx = 0; gx < 4; gx++) {
    const x = (gx + 0.5) * S / 4, y = (gy + 0.25) * S / 4, r = 3 * k;
    if (rng() < 0.45) { ctx.globalCompositeOperation = 'multiply'; stain(ctx, S, S, rng, x + (rng() - 0.5) * 6 * k, y, (10 + rng() * 16) * k, [150, 96, 52], 0.3, true, 5); ctx.globalCompositeOperation = 'source-over'; }
    ctx.fillStyle = 'rgba(14,14,12,0.85)'; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill();
    ctx.strokeStyle = 'rgba(190,190,176,0.3)'; ctx.lineWidth = k; ctx.beginPath(); ctx.arc(x, y, r + k, 0.6, 2.6); ctx.stroke();
  }
  for (let n = 0; n < 3; n++) {
    const x = rng() * S, y = rng() * S, len = (0.4 + rng() * 0.7) * ppm, ang = rng() * 6.283, sd = (o.seed * 17 + n * 131) >>> 0;
    wrapDraw(ctx, S, S, x, y, len, () => crack(ctx, makeRng(sd), x, y, ang, len, Math.max(0.7, 0.9 * k), [16, 16, 14], 0.5));
  }
  // conduits: drop shadow, galvanised tube with a lit edge, saddle clips every 0.6 m
  const tube = (horizontal, at, w) => {
    const L = S;
    ctx.save();
    if (!horizontal) { ctx.translate(S, 0); ctx.rotate(Math.PI / 2); }
    ctx.fillStyle = 'rgba(0,0,0,0.42)'; ctx.fillRect(0, at + w * 0.45, L, w * 0.95);
    const g = ctx.createLinearGradient(0, at - w / 2, 0, at + w / 2);
    g.addColorStop(0, '#5c605c'); g.addColorStop(0.3, '#b2b6b0'); g.addColorStop(0.55, '#868a84'); g.addColorStop(1, '#3a3d3a');
    ctx.fillStyle = g; ctx.fillRect(0, at - w / 2, L, w);
    for (let n = 0; n < 4; n++) {
      const x = (n + 0.5) * S / 4 + (horizontal ? 0 : S / 8);
      ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.fillRect(x - 3.5 * k, at - w * 1.2 + 1.5 * k, 8 * k, w * 2.7);
      ctx.fillStyle = '#8f938d'; ctx.fillRect(x - 4 * k, at - w * 1.25, 8 * k, w * 2.5);
      ctx.fillStyle = '#c4c8c2'; ctx.fillRect(x - 4 * k, at - w * 1.25, 8 * k, 1.2 * k);
      screw(ctx, x, at - w * 0.95, 1.5 * k, false); screw(ctx, x, at + w * 0.95, 1.5 * k, false);
    }
    ctx.restore();
  };
  const c1 = S * 0.36, c2 = S * 0.36 + 13 * k;
  tube(false, S * 0.7, 5 * k);
  tube(true, c1, 6 * k); tube(true, c2, 4.5 * k);
  // junction box where the branch leaves
  const jx = S * 0.3, jy = c1 - 3 * k, js = 26 * k;
  ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(jx - js / 2 + 3 * k, jy - js / 2 + 4 * k, js, js);
  const jg = ctx.createLinearGradient(0, jy - js / 2, 0, jy + js / 2);
  jg.addColorStop(0, '#a4a8a2'); jg.addColorStop(1, '#666a66');
  ctx.fillStyle = jg; ctx.fillRect(jx - js / 2, jy - js / 2, js, js);
  ctx.strokeStyle = 'rgba(30,32,30,0.7)'; ctx.lineWidth = k; ctx.strokeRect(jx - js / 2 + 2.5 * k, jy - js / 2 + 2.5 * k, js - 5 * k, js - 5 * k);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) screw(ctx, jx + sx * js * 0.36, jy + sy * js * 0.36, 1.6 * k);
  // rust weeping from the clips, soot above where a lamp has hung
  ctx.globalCompositeOperation = 'multiply';
  for (let n = 0; n < 5; n++) stain(ctx, S, S, rng, rng() * S, c1 + (rng() - 0.3) * 30 * k, (8 + rng() * 14) * k, [140, 92, 54], 0.26, true, 5);
  stain(ctx, S, S, rng, S * 0.75, S * 0.2, 40 * k, [70, 68, 60], 0.3, true, 7);
  ctx.globalCompositeOperation = 'source-over';
  return { color: c };
}

/* ================================================================= REGISTRY */

// w/h: canvas size at full quality. low: size multiplier on the 'low' tier. metres: real size of one image
// (the texture's `repeat` is set to 1/metres so UVs can be fed in world metres). clamp: not tileable.
const TEX = {
  lino:        { w: 512, h: 512, low: 0.5, metres: [2, 2], aniso: 4, gen: (w) => genLino(w, { seed: 11, base: [126, 136, 121], rough: 0.3, stains: 5, scuffs: 13 }) },
  lino_dark:   { w: 512, h: 512, low: 0.5, metres: [2, 2], aniso: 4, gen: (w) => genLino(w, { seed: 23, base: [74, 80, 72], rough: 0.36, stains: 11, scuffs: 24 }) },
  lino_old:    { w: 512, h: 512, low: 0.5, metres: [2, 2], aniso: 4, gen: (w) => genLino(w, { seed: 29, base: [118, 112, 88], rough: 0.46, stains: 16, scuffs: 30 }) },
  tile_floor:  { w: 480, h: 480, low: 0.5, metres: [2, 2], aniso: 4, gen: (w) => genTileFloor(w, { seed: 31 }) },
  wall_ward:   { w: 512, h: 512, low: 0.5, metres: [3, 3], aniso: 4, gen: (w) => genWall(w, { seed: 41, upper: [201, 200, 182], lower: [92, 124, 108], rail: [58, 82, 74], grime: 1, leaks: 4, drips: 9, damp: 5, cracks: 2, smudges: 7 }) },
  wall_plain:  { w: 512, h: 512, low: 0.5, metres: [3, 3], aniso: 4, gen: (w) => genWall(w, { seed: 53, upper: [186, 186, 170], lower: null, grime: 1.1, leaks: 5, drips: 12, damp: 6, cracks: 3, smudges: 8 }) },
  wall_tile:   { w: 520, h: 520, low: 0.5, metres: [3, 3], aniso: 4, gen: (w) => genWallTile(w, { seed: 61, grime: 1 }) },
  wall_dark:   { w: 510, h: 510, low: 0.5, metres: [3, 3], aniso: 4, gen: (w) => genWallDark(w, { seed: 71 }) },
  ceiling:     { w: 512, h: 512, low: 0.5, metres: [2.4, 2.4], aniso: 2, gen: (w) => genCeiling(w, { seed: 83, stains: 1 }) },
  door_birch:  { w: 256, h: 512, clamp: true, aniso: 2, gen: (w, h) => genDoorBirch(w, h, { seed: 101 }) },
  door_teal:   { w: 256, h: 512, clamp: true, aniso: 2, gen: (w, h) => genDoorTeal(w, h, { seed: 113 }) },
  door_steel:  { w: 256, h: 512, clamp: true, aniso: 2, gen: (w, h) => genDoorSteel(w, h, { seed: 127 }) },
  door_room:   { w: 256, h: 512, clamp: true, aniso: 2, gen: (w, h) => genDoorRoom(w, h, { seed: 666 }) },
  metal_brushed: { w: 128, h: 128, gen: (w) => genMetal(w, { seed: 131 }) },
  curtain:     { w: 256, h: 256, low: 0.5, gen: (w) => genCurtain(w, { seed: 137, base: [112, 150, 142] }) },
  sheet:       { w: 256, h: 256, low: 0.5, gen: (w) => genSheet(w, { seed: 149 }) },
  blanket:     { w: 256, h: 256, low: 0.5, gen: (w) => genBlanket(w, { seed: 151, base: [112, 138, 150] }) },
  mattress:    { w: 256, h: 256, low: 0.5, gen: (w) => genMattress(w, { seed: 163 }) },
  wood_desk:   { w: 256, h: 256, low: 0.5, gen: (w) => genWood(w, { seed: 173, base: [134, 98, 62], dark: [80, 54, 32] }) },
  fabric_chair: { w: 128, h: 128, gen: (w) => genWeave(w, { seed: 181, base: [42, 64, 72] }) },
  paper:       { w: 128, h: 128, gen: (w) => genFlat(w, { seed: 191, base: [216, 212, 196], mottle: 0.06, grain: 0.03, fibres: 120 }) },
  cardboard:   { w: 128, h: 128, gen: (w) => genFlat(w, { seed: 193, base: [150, 118, 78], mottle: 0.14, grain: 0.07, fibres: 260, flute: 24 }) },
  emissive_panel: { w: 256, h: 128, clamp: true, gen: (w, h) => genPanel(w, h, { seed: 197 }) },
  exit_sign:   { w: 256, h: 128, clamp: true, gen: (w, h) => genExit(w, h, {}) },
  glass_wired: { w: 128, h: 128, gen: (w) => genGlassWired(w, { seed: 199 }) },
  screen_ecg:  { w: 256, h: 192, clamp: true, gen: (w, h) => genEcg(w, h) },
  noise:       { w: 128, h: 128, gen: (w) => genNoise(w, { seed: 211 }) },
  // decals (transparent)
  grime:         { w: 256, h: 256, clamp: true, decal: true, low: 0.5, gen: (w) => genGrime(w, { seed: 223 }) },
  contact:       { w: 128, h: 128, clamp: true, decal: true, low: 0.5, gen: (w) => ({ color: decalPixels(w, w, (x, y, u, v, out) => {   // the dark under a thing that stands there
    const dx = Math.max(0, Math.abs(u - 0.5) - 0.2) / 0.3, dy = Math.max(0, Math.abs(v - 0.5) - 0.2) / 0.3, r = Math.min(1, Math.hypot(dx, dy));
    out[0] = 6; out[1] = 7; out[2] = 6; out[3] = 0.62 * (1 - r) * (1 - r) * (1 + r);
  }) }) },
  grime_edge:    { w: 256, h: 128, decal: true, low: 0.5, gen: (w, h) => genGrimeEdge(w, h, { seed: 227 }) },
  mold:          { w: 256, h: 256, clamp: true, decal: true, low: 0.5, gen: (w) => genMold(w, { seed: 229 }) },
  blood_pool:    { w: 256, h: 256, clamp: true, decal: true, glossy: true, gen: (w) => genBloodPool(w, { seed: 233 }) },
  blood_smear:   { w: 256, h: 256, clamp: true, decal: true, glossy: true, gen: (w) => genBloodSmear(w, { seed: 239 }) },
  blood_drag:    { w: 128, h: 512, decal: true, glossy: true, gen: (w, h) => genBloodDrag(w, h, { seed: 241 }) },
  handprint:     { w: 256, h: 256, clamp: true, decal: true, glossy: true, gen: (w) => genHandprint(w, { seed: 251 }) },
  footprints:    { w: 128, h: 256, clamp: true, decal: true, glossy: true, gen: (w, h) => genFootprints(w, h, { seed: 257 }) },
  stain_ceiling: { w: 256, h: 256, clamp: true, decal: true, low: 0.5, gen: (w) => genStainCeiling(w, { seed: 263 }) },
  water_stain:   { w: 128, h: 256, clamp: true, decal: true, gen: (w, h) => genWaterStain(w, h, { seed: 269 }) },
  scuffs:        { w: 256, h: 256, clamp: true, decal: true, low: 0.5, gen: (w) => genScuffs(w, { seed: 271 }) },
  crack:         { w: 256, h: 256, clamp: true, decal: true, gen: (w) => genCrackDecal(w, { seed: 277 }) },
  scratches:     { w: 128, h: 256, clamp: true, decal: true, gen: (w, h) => genScratchDecal(w, h, { seed: 281 }) },
  ceiling_hole:  { w: 128, h: 128, clamp: true, decal: true, gen: (w) => genCeilingHole(w, { seed: 283 }) },
  // wave 2 (Room 9, the bed-lift car, the basement)
  wall_room9:    { w: 512, h: 512, metres: [3, 3], aniso: 4, gen: (w) => genWallRoom9(w, { seed: 907 }) },
  wall_steel:    { w: 512, h: 512, low: 0.5, metres: [3, 3], aniso: 4, gen: (w) => genWallSteel(w, { seed: 911 }) },
  ceiling_bare:  { w: 512, h: 512, low: 0.5, metres: [2.4, 2.4], aniso: 2, gen: (w) => genCeilingBare(w, { seed: 919 }) },
};

/** Every texture name tex() knows. */
export const TEXTURE_NAMES = Object.keys(TEX);
/** Names accepted by decal(). */
export const DECAL_NAMES = TEXTURE_NAMES.filter((n) => TEX[n].decal);
/** Real-world size in metres of one image of the tiling surface textures: { lino: [2, 2], wall_ward: [3, 3], … }. */
export const TEX_INFO = Object.fromEntries(TEXTURE_NAMES.filter((n) => TEX[n].metres).map((n) => [n, TEX[n].metres]));

/** { name, size: [w, h] px, metres: [u, v] | null, tiles: bool, decal: bool } or null for an unknown name. */
export function texInfo(name) {
  const s = TEX[name];
  if (!s) return null;
  const k = (q() === 'low' && s.low) ? s.low : 1;
  return { name, size: [Math.round(s.w * k), Math.round(s.h * k)], metres: s.metres || null, tiles: !s.clamp, decal: !!s.decal };
}

function build(name) {
  let b = builds.get(name);
  if (b) return b;
  const s = TEX[name];
  const k = (q() === 'low' && s.low) ? s.low : 1;
  try {
    b = s.gen(Math.round(s.w * k), Math.round(s.h * k));
  } catch (err) {
    console.error('[textures] failed to build "' + name + '"', err);
    const c = newCanvas(8, 8), x = c.getContext('2d');
    if (x) { x.fillStyle = s.decal ? 'rgba(0,0,0,0)' : '#777c76'; x.fillRect(0, 0, 8, 8); }
    b = { color: c };
  }
  builds.set(name, b);
  return b;
}

/**
 * Cached THREE.CanvasTexture by name. opts: { channel: 'color' (default) | 'rough', flip: bool (mirror in u) }.
 * Unknown names warn once and return the 'noise' texture. `name + '_flip'` is shorthand for { flip: true }.
 */
export function tex(name, opts) {
  let base = name, flip = !!(opts && opts.flip);
  const channel = opts && opts.channel === 'rough' ? 'rough' : 'color';
  if (!TEX[base]) {
    if (typeof name === 'string' && name.endsWith('_flip') && TEX[name.slice(0, -5)]) { base = name.slice(0, -5); flip = true; }
    else { warnOnce('tex:' + name, 'unknown texture "' + name + '"'); base = 'noise'; }
  }
  const key = base + '|' + channel + (flip ? '|f' : '');
  let t = texCache.get(key);
  if (t) return t;
  const s = TEX[base], b = build(base);
  let canvas = channel === 'rough' ? b.rough : b.color;
  if (!canvas) { warnOnce('rough:' + base, '"' + base + '" has no roughness channel'); canvas = b.color; }
  if (flip) {
    const c2 = newCanvas(canvas.width, canvas.height), x2 = c2.getContext('2d');
    x2.translate(canvas.width, 0); x2.scale(-1, 1); x2.drawImage(canvas, 0, 0);
    canvas = c2;
  }
  t = new THREE.CanvasTexture(canvas);
  t.name = key;
  t.colorSpace = channel === 'rough' ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = s.clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  if (s.metres) t.repeat.set(1 / s.metres[0], 1 / s.metres[1]);
  let aniso = s.aniso || 1;
  if (q() === 'low') aniso = Math.min(aniso, 2);
  const caps = G.renderer && G.renderer.capabilities;
  if (caps && caps.getMaxAnisotropy) aniso = Math.min(aniso, caps.getMaxAnisotropy() || 1);
  t.anisotropy = aniso;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.userData.metres = s.metres || null;
  texCache.set(key, t);
  if (channel === 'color') adoptColor(base, t, { flip, onSwap: () => builds.delete(base) });   // the scan takes its place when it is in
  return t;
}

/**
 * A live patient-monitor screen: { texture, canvas, update(t, state = 'normal'|'fast'|'flat'|'off', bpm) }.
 * Each call makes its own canvas (monitors run at different rates); call update() at ~10 Hz, not every frame.
 */
export function makeEcgScreen(w = 256, h = 192) {
  const canvas = newCanvas(w, h), ctx = canvas.getContext('2d');
  drawEcgScreen(ctx, w, h, { t: 0 });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  return {
    texture, canvas,
    update(t, state = 'normal', bpm) { drawEcgScreen(ctx, w, h, { t, state, bpm }); texture.needsUpdate = true; },
  };
}

/* ================================================================ MATERIALS */

function env() {
  if (!envTex) {
    envTex = new THREE.CanvasTexture(genEnv());
    envTex.mapping = THREE.EquirectangularReflectionMapping;
    envTex.colorSpace = THREE.SRGBColorSpace;
    envTex.name = 'env';
  }
  return envTex;
}

/** MeshStandardMaterial on medium/high; MeshLambertMaterial on low — except floors, which keep their sheen. */
function make(params, o = {}) {
  if (o.basic) return new THREE.MeshBasicMaterial(params);
  if (q() === 'low' && !o.floor) {
    const p = { ...params };
    if (p.metalness && p.color !== undefined) p.color = new THREE.Color(p.color).multiplyScalar(1 - p.metalness * 0.45);
    delete p.roughness; delete p.metalness; delete p.roughnessMap; delete p.metalnessMap; delete p.envMap; delete p.envMapIntensity;
    return new THREE.MeshLambertMaterial(p);
  }
  return new THREE.MeshStandardMaterial(params);
}

const surf = (name, rough, extra) => () => make({ map: tex(name), roughness: rough, metalness: 0, ...(extra || {}) });
const flat = (color, rough, extra) => () => make({ color, roughness: rough, metalness: 0, ...(extra || {}) });
const floorMat = (name) => () => make({ map: tex(name), roughnessMap: tex(name, { channel: 'rough' }), roughness: 1, metalness: 0 }, { floor: true });
const decalMat = (name) => () => make({
  map: tex(name), transparent: true, depthWrite: false, alphaTest: 0.02,
  polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  roughness: TEX[name].glossy ? 0.2 : 0.92, metalness: 0,
});
const metal = (color, metalness, rough, envI, extra) => () => make({ color, metalness, roughness: rough, envMap: env(), envMapIntensity: envI, ...(extra || {}) });

const SCRUBS = {
  teal: 0x3d7d78, blue: 0x4a6a98, navy: 0x25324c, green: 0x4c785a, white: 0xd4d4ca, maroon: 0x5a2530, burgundy: 0x5a2530,
  grey: 0x6a6f73, gray: 0x6a6f73, pink: 0xb58890, black: 0x17191b, surgical: 0x2f6660, surgeon: 0x2f6660, purple: 0x5b4a78,
  brown: 0x5e4a36, khaki: 0x8a8462, gown: 0xa9bcc0, patient: 0xa9bcc0, security: 0x1d2430, porter: 0x5d6a76, orderly: 0x8fa3a0,
  nurse: 0x4a6a98, doctor: 0xd4d4ca, bloody: 0x4a1a1c,
};

/** The window picture until the real one is in: top half the town at night, bottom half (the room in the glass) dark. */
function paintWindow() {
  const c = newCanvas(256, 256), full = c.getContext('2d');
  full.fillStyle = '#0a0d0c'; full.fillRect(0, 0, 256, 256);
  const c2 = newCanvas(256, 256), ctx = c2.getContext('2d'), w = 256, h = 256;
  const rng = makeRng(909);
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#0a1220'); sky.addColorStop(0.55, '#16223a'); sky.addColorStop(0.8, '#2a2a34'); sky.addColorStop(1, '#141418');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);
  // low cloud lit from below by the town
  for (let i = 0; i < 10; i++) {
    const x = rng() * w, y = h * (0.35 + rng() * 0.3), r = 40 + rng() * 60;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(120,96,70,0.16)'); g.addColorStop(1, 'rgba(120,96,70,0)');
    ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // the far wing of the hospital and the car park
  ctx.fillStyle = '#06080b';
  ctx.fillRect(0, h * 0.7, w, h * 0.3); ctx.fillRect(w * 0.08, h * 0.52, w * 0.4, h * 0.2); ctx.fillRect(w * 0.6, h * 0.6, w * 0.32, h * 0.12);
  ctx.fillRect(w * 0.2, h * 0.44, w * 0.05, h * 0.1);
  for (let i = 0; i < 9; i++) {
    if (rng() < 0.6) continue;
    ctx.fillStyle = rng() < 0.3 ? 'rgba(210,255,225,0.75)' : 'rgba(230,180,90,0.6)';
    ctx.fillRect(w * 0.1 + (i % 5) * w * 0.07, h * 0.55 + Math.floor(i / 5) * h * 0.07, w * 0.035, h * 0.028);
  }
  for (let i = 0; i < 5; i++) {
    const x = w * (0.1 + i * 0.2 + rng() * 0.06), y = h * (0.76 + rng() * 0.1), r = 16 + rng() * 14;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,170,70,0.95)'); g.addColorStop(0.2, 'rgba(255,150,60,0.4)'); g.addColorStop(1, 'rgba(255,140,50,0)');
    ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  full.drawImage(c2, 0, 0, 256, 128);
  return c;
}

const MATS = {
  window_night: () => windowMaterial(paintWindow()),
  lino_old: floorMat('lino_old'),
  lino: floorMat('lino'), lino_dark: floorMat('lino_dark'), tile_floor: floorMat('tile_floor'),
  wall_ward: surf('wall_ward', 0.72), wall_plain: surf('wall_plain', 0.85), wall_tile: surf('wall_tile', 0.34), wall_dark: surf('wall_dark', 0.9),
  ceiling: surf('ceiling', 1),
  door_birch: surf('door_birch', 0.5), door_teal: surf('door_teal', 0.42), door_steel: surf('door_steel', 0.5, { metalness: 0.25 }), door_room: surf('door_room', 0.78),
  metal_brushed: () => make({ map: tex('metal_brushed'), color: 0xd8dcdc, metalness: 0.55, roughness: 0.4, envMap: env(), envMapIntensity: 0.7 }),
  curtain: surf('curtain', 0.95, { side: THREE.DoubleSide }), sheet: surf('sheet', 0.95), blanket: surf('blanket', 1), mattress: surf('mattress', 0.8),
  wood_desk: surf('wood_desk', 0.5), fabric_chair: surf('fabric_chair', 1), paper: surf('paper', 0.9, { side: THREE.DoubleSide }), cardboard: surf('cardboard', 0.95),
  noise: surf('noise', 1),
  screen_ecg: () => make({ map: tex('screen_ecg') }, { basic: true }),
  steel: metal(0x8f9596, 0.55, 0.42, 0.7), chrome: metal(0xd0d4d6, 0.9, 0.16, 1.0), brass: metal(0x9a7a3a, 0.7, 0.35, 0.7),
  rust: flat(0x6a3a1c, 0.95), concrete: flat(0x70746c, 0.95),
  wood_dark: () => make({ map: tex('wood_desk'), color: 0x8a7462, roughness: 0.6, metalness: 0 }),
  plastic_cream: flat(0xc8c1a2, 0.5), plastic_dark: flat(0x22272a, 0.5), rubber: flat(0x101010, 0.95),
  glass: () => make({ color: 0x9fb8ae, transparent: true, opacity: 0.2, roughness: 0.06, metalness: 0, depthWrite: false, side: THREE.DoubleSide, envMap: env(), envMapIntensity: 0.9 }),
  glass_wired: () => make({ map: tex('glass_wired'), transparent: true, roughness: 0.12, metalness: 0, depthWrite: false, side: THREE.DoubleSide }),
  skin: flat(0xc09a80, 0.7), skin_pale: flat(0xb5b2a4, 0.7),
  emissive_panel: () => make({ color: 0x8c908a, map: tex('emissive_panel'), emissive: 0xdfffe8, emissiveMap: tex('emissive_panel'), emissiveIntensity: 1, roughness: 0.6, metalness: 0 }),
  exit_sign: () => make({ color: 0x1a1a1a, emissive: 0xffffff, emissiveMap: tex('exit_sign'), emissiveIntensity: 1.3, roughness: 0.6, metalness: 0 }),
  black: flat(0x060606, 0.9), white: flat(0xdcdcd2, 0.8),
  red_led: () => make({ color: new THREE.Color(0xff1408).multiplyScalar(1.25) }, { basic: true }),
  green_led: () => make({ color: new THREE.Color(0x18ff50).multiplyScalar(1.1) }, { basic: true }),
  blood: flat(0x4a0507, 0.12),
  water: () => make({ color: 0x0d1512, transparent: true, opacity: 0.6, roughness: 0.04, metalness: 0, depthWrite: false, envMap: env(), envMapIntensity: 1 }),
  // wave 2
  wall_room9: surf('wall_room9', 0.9),
  wall_steel: () => make({ map: tex('wall_steel'), metalness: 0.5, roughness: 0.46, envMap: env(), envMapIntensity: 0.55 }),
  ceiling_bare: surf('ceiling_bare', 1),
};

function parseColor(s) {
  if (SCRUBS[s] !== undefined) return SCRUBS[s];
  const m = /^(?:#|0x)?([0-9a-f]{6})$/i.exec(s);
  if (m) return parseInt(m[1], 16);
  if (/^\d+$/.test(s)) return Number(s) & 0xffffff;
  return null;
}

function buildMat(name) {
  if (typeof name !== 'string') return null;
  if (MATS[name]) return MATS[name]();
  if (TEX[name] && TEX[name].decal) return decalMat(name)();
  if (name.endsWith('_flip') && TEX[name.slice(0, -5)]) {
    const m = mat(name.slice(0, -5)).clone();
    m.map = tex(name);
    return m;
  }
  if (name === 'scrubs' || name.startsWith('scrubs_')) {
    let c = name === 'scrubs' ? SCRUBS.teal : parseColor(name.slice(7));
    if (c === null) { warnOnce('mat:' + name, 'unknown scrubs colour "' + name + '", using teal'); c = SCRUBS.teal; }
    return make({ color: c, roughness: 0.92, metalness: 0 });
  }
  if (TEX[name]) return surf(name, 0.85)();
  return null;
}

/**
 * Cached, shared material by name (never mutate it per mesh — use matClone for that).
 * Names: every texture name, plus steel, chrome, brass, plastic_cream, plastic_dark, rubber, glass, glass_wired,
 * skin, skin_pale, scrubs_<name|rrggbb>, emissive_panel, exit_sign, black, white, red_led, green_led, paper,
 * cardboard, wood_desk, wood_dark, fabric_chair, blood, water, rust, concrete, and `<door>_flip`.
 * Unknown names warn once and return a neutral grey.
 */
export function mat(name) {
  let m = matCache.get(name);
  if (m) return m;
  m = buildMat(name);
  if (!m) {
    warnOnce('mat:' + name, 'unknown material "' + name + '"');
    m = matCache.get('__fallback');
    if (!m) { m = make({ color: 0x7a7f7a, roughness: 0.85, metalness: 0 }); m.name = '__fallback'; matCache.set('__fallback', m); }
  } else {
    m.name = name;
    fit(name, m);
  }
  matCache.set(name, m);
  return m;
}

/** An unshared copy of a library material (fluorescent panels whose emissiveIntensity is driven per fixture). */
export function matClone(name) {
  const m = mat(name).clone();
  m.name = name + ':clone';
  return m;
}

/** Worn-paint relief and gloss for a plain opaque paint or plastic (level.js hands its merged flat materials to this). */
export const paintDetail = (m, metres) => fitPaint(m, metres);
G.paintDetail = paintDetail;      // level.js reaches it through G

/** Shared scrubs/cloth material for an arbitrary colour (cached per colour). */
export function matColor(colorHex) {
  const n = (Number(colorHex) >>> 0) & 0xffffff;
  return mat('scrubs_' + n.toString(16).padStart(6, '0'));
}

/** Free every cached texture and material (tests, hot reload). */
export function disposeTextures() {
  for (const t of texCache.values()) t.dispose();
  for (const m of matCache.values()) m.dispose();
  for (const g of geoCache.values()) g.dispose();
  if (envTex) envTex.dispose();
  envTex = null;
  texCache.clear(); matCache.clear(); geoCache.clear(); builds.clear();
}

/* ============================================================== mergeStatic */

class Grow {
  constructor(Type, n) { this.a = new Type(n); this.n = 0; }
  need(extra) {
    if (this.n + extra <= this.a.length) return;
    const b = new this.a.constructor(Math.max(this.a.length * 2, this.n + extra));
    b.set(this.a.subarray(0, this.n));
    this.a = b;
  }
}

/**
 * Bake every static Mesh under `group` into one mesh per material and return them in a NEW Group.
 * Vertices are transformed to world space (positions, normals; uvs are kept), so the returned group has an
 * identity transform and belongs directly in the scene. Pass { space: 'local' } to bake relative to `group`
 * instead (the result then copies group's position/rotation/scale and belongs under group's parent).
 *
 * Kept as they are: any descendant with userData.dynamic, a name listed in keepNames, visible === false, and
 * everything that is not a plain Mesh (lights, sprites, lines, points, skinned/instanced meshes). They are moved
 * into the new group and stay exactly where they were in the world; their own position/rotation/scale are NOT
 * rewritten (when their old parent had a transform they sit inside a frozen ':holder' group that carries it),
 * so use getWorldPosition() rather than .position if you need where they are. The source meshes are left
 * untouched; drop the old group afterwards. Result: group.userData.merge = { sources, meshes, kept, vertices, triangles }.
 */
export function mergeStatic(group, { keepNames = [], space = 'world' } = {}) {
  const out = new THREE.Group();
  if (!group || !group.isObject3D) return out;
  out.name = (group.name ? group.name + ':' : '') + 'merged';
  group.updateWorldMatrix(true, true);
  const keep = new Set(keepNames);
  const local = space === 'local';
  const rootInv = local ? new THREE.Matrix4().copy(group.matrixWorld).invert() : null;
  const M = new THREE.Matrix4(), N = new THREE.Matrix3();
  const buckets = new Map(), kept = [];
  let sources = 0;

  const mergeable = (o) => o.isMesh && !o.isSkinnedMesh && !o.isInstancedMesh && !o.isBatchedMesh && o.material &&
    o.geometry && o.geometry.attributes && o.geometry.attributes.position &&
    !(o.geometry.morphAttributes && Object.keys(o.geometry.morphAttributes).length);

  function addMesh(mesh) {
    const g = mesh.geometry, pos = g.attributes.position, uv = g.attributes.uv, col = g.attributes.color, idx = g.index;
    let nor = g.attributes.normal;
    if (!nor) { const cg = g.clone(); cg.computeVertexNormals(); nor = cg.attributes.normal; }
    if (local) M.multiplyMatrices(rootInv, mesh.matrixWorld); else M.copy(mesh.matrixWorld);
    N.getNormalMatrix(M);
    const e = M.elements, ne = N.elements, flip = M.determinant() < 0;
    const count = idx ? idx.count : pos.count;
    const mats = Array.isArray(mesh.material) ? mesh.material : null;
    const groups = mats ? (g.groups && g.groups.length ? g.groups : [{ start: 0, count, materialIndex: 0 }]) : [{ start: 0, count, materialIndex: 0 }];
    sources++;
    for (const gr of groups) {
      const material = mats ? mats[gr.materialIndex] : mesh.material;
      if (!material) continue;
      const key = material.uuid + '|' + (mesh.castShadow ? 1 : 0) + (mesh.receiveShadow ? 1 : 0) + '|' + (mesh.renderOrder || 0);
      let b = buckets.get(key);
      if (!b) {
        b = { material, cast: mesh.castShadow, receive: mesh.receiveShadow, order: mesh.renderOrder || 0,
          pos: new Grow(Float32Array, 3072), nor: new Grow(Float32Array, 3072), uv: new Grow(Float32Array, 2048),
          col: material.vertexColors ? new Grow(Float32Array, 3072) : null, idx: new Grow(Uint32Array, 4096), verts: 0 };
        buckets.set(key, b);
      }
      const remap = new Int32Array(pos.count).fill(-1);
      const start = Math.max(0, gr.start), end = Math.min(count, gr.start + gr.count);
      const tris = Math.floor((end - start) / 3);
      b.idx.need(tris * 3);
      for (let t = 0; t < tris; t++) {
        for (let c = 0; c < 3; c++) {
          const corner = flip ? (c === 1 ? 2 : c === 2 ? 1 : 0) : c;
          const v = idx ? idx.getX(start + t * 3 + corner) : start + t * 3 + corner;
          let nv = remap[v];
          if (nv < 0) {
            nv = remap[v] = b.verts++;
            const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v);
            b.pos.need(3);
            const pa = b.pos.a, pn = b.pos.n;
            pa[pn] = e[0] * x + e[4] * y + e[8] * z + e[12];
            pa[pn + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
            pa[pn + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
            b.pos.n += 3;
            const nx = nor.getX(v), ny = nor.getY(v), nz = nor.getZ(v);
            let ox = ne[0] * nx + ne[3] * ny + ne[6] * nz, oy = ne[1] * nx + ne[4] * ny + ne[7] * nz, oz = ne[2] * nx + ne[5] * ny + ne[8] * nz;
            const len = Math.hypot(ox, oy, oz) || 1;
            ox /= len; oy /= len; oz /= len;
            b.nor.need(3);
            const na = b.nor.a, nn = b.nor.n;
            na[nn] = ox; na[nn + 1] = oy; na[nn + 2] = oz;
            b.nor.n += 3;
            b.uv.need(2);
            b.uv.a[b.uv.n] = uv ? uv.getX(v) : 0; b.uv.a[b.uv.n + 1] = uv ? uv.getY(v) : 0;
            b.uv.n += 2;
            if (b.col) {
              b.col.need(3);
              const ca = b.col.a, cn = b.col.n;
              ca[cn] = col ? col.getX(v) : 1; ca[cn + 1] = col ? col.getY(v) : 1; ca[cn + 2] = col ? col.getZ(v) : 1;
              b.col.n += 3;
            }
          }
          b.idx.a[b.idx.n++] = nv;
        }
      }
    }
  }

  (function walk(o, isRoot) {
    if (!isRoot) {
      if ((o.userData && o.userData.dynamic) || keep.has(o.name) || o.visible === false) { kept.push(o); return; }
      const container = o.type === 'Group' || o.type === 'Object3D' || o.type === 'Scene';
      if (!container && !mergeable(o)) { kept.push(o); return; }
    }
    if (mergeable(o)) addMesh(o);
    for (let i = 0; i < o.children.length; i++) walk(o.children[i], false);
  })(group, true);

  let vertices = 0, triangles = 0;
  for (const b of buckets.values()) {
    if (!b.idx.n) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(b.pos.a.slice(0, b.pos.n), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(b.nor.a.slice(0, b.nor.n), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(b.uv.a.slice(0, b.uv.n), 2));
    if (b.col) geo.setAttribute('color', new THREE.BufferAttribute(b.col.a.slice(0, b.col.n), 3));
    geo.setIndex(new THREE.BufferAttribute(b.verts > 65535 ? b.idx.a.slice(0, b.idx.n) : new Uint16Array(b.idx.a.subarray(0, b.idx.n)), 1));
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, b.material);
    mesh.name = 'merged:' + (b.material.name || b.material.type);
    mesh.castShadow = b.cast; mesh.receiveShadow = b.receive; mesh.renderOrder = b.order;
    mesh.userData.merged = true;
    out.add(mesh);
    vertices += b.verts; triangles += b.idx.n / 3;
  }
  const meshes = out.children.length;

  // Dynamic children move across untouched: each keeps its own local position/rotation/scale (so a hinge that
  // animates rotation.y still swings in its old frame) inside a frozen holder that carries its old parent's
  // transform. Children whose parent chain was already identity are added to the new group directly.
  const holders = new Map();
  for (const o of kept) {
    const parent = o.parent;
    let holder = holders.get(parent);
    if (holder === undefined) {
      if (local) M.multiplyMatrices(rootInv, parent.matrixWorld); else M.copy(parent.matrixWorld);
      const me = M.elements;
      let identity = true;
      for (let i = 0; i < 16; i++) if (Math.abs(me[i] - (i % 5 === 0 ? 1 : 0)) > 1e-7) { identity = false; break; }
      if (identity) holder = null;
      else {
        holder = new THREE.Group();
        holder.name = (parent.name || 'static') + ':holder';
        holder.userData.holder = true;
        M.decompose(holder.position, holder.quaternion, holder.scale);
        holder.matrixAutoUpdate = false;        // exact, including any shear from non-uniform parent scales
        holder.matrix.copy(M);
        out.add(holder);
      }
      holders.set(parent, holder);
    }
    (holder || out).add(o);
  }
  if (local) { out.position.copy(group.position); out.quaternion.copy(group.quaternion); out.scale.copy(group.scale); }
  out.updateMatrixWorld(true);
  out.userData.merge = { sources, meshes, kept: kept.length, vertices, triangles };
  return out;
}

/* =================================================================== decal */

/**
 * A flat transparent decal: Mesh(PlaneGeometry(w, h)) lying in the XY plane facing +Z (rotate it −90° about X
 * to lay it on a floor), with a depth-write-free, polygon-offset material so it never z-fights its surface.
 * Names: DECAL_NAMES — grime, grime_edge, mold, blood_pool, blood_smear, blood_drag, handprint, footprints,
 * stain_ceiling, water_stain, scuffs, crack, scratches, ceiling_hole. Image "up" (v = 1) is the mesh's +Y.
 */
export function decal(name, w = 1, h = 1) {
  if (!TEX[name] || !TEX[name].decal) { warnOnce('decal:' + name, 'unknown decal "' + name + '", using grime'); name = 'grime'; }
  w = Math.max(0.001, Number(w) || 1); h = Math.max(0.001, Number(h) || 1);
  const key = Math.round(w * 1000) + 'x' + Math.round(h * 1000);
  let geo = geoCache.get(key);
  if (!geo) { geo = new THREE.PlaneGeometry(w, h); geoCache.set(key, geo); }
  const mesh = new THREE.Mesh(geo, mat(name));
  mesh.name = 'decal:' + name;
  mesh.renderOrder = 2;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.userData.decal = name;
  return mesh;
}
