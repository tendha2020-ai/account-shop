// contact.js — the dark where things meet: under a chair leg, along the skirting, beneath a bed, in a corner.
//
// Light from a ceiling full of panels reaches everywhere except where something is in the way close by, and that thin
// line of dark is what tells the eye a thing stands ON the floor. It is baked here as soft-edged black quads, worked
// out in the fragment shader (no textures): one mesh per floor of the building, one draw call, on every tier.
//
//   const c = createContact(parent)
//   c.wall(axis, k, a0, a1, side, yTop)   a wall face: its foot, its top, the floor and the ceiling next to it
//                                         (the last argument false: only its top, for the wall over a door)
//   c.corner(x, z, sx, sz, yTop)          an inner corner
//   c.finish()                            uploads the walls, makes room for the props
//   c.add(part)                           a prop: reads part.group.userData.contact, or measures the prop itself
//   c.follow(part)  c.drop(part)          it may have moved / it is gone (level.js calls these)
//
// A prop builder that knows better writes  group.userData.contact = [{ x, z, w, d, k = 0.35, r = 0.08 }]  in the
// prop's own space (metres; k: how dark, r: how soft), or  = false  for none.

import { THREE, G, clamp } from './core.js';

const SPARE = 420;                 // quads kept free per floor for props that arrive later

const VERT = /* glsl */`
attribute vec4 aBox;
attribute vec2 aSoft;
varying vec4 vBox;
varying vec2 vSoft;
varying float vD;
void main() {
  vBox = aBox; vSoft = aSoft;
  vec4 mv = viewMatrix * vec4(position, 1.0);
  vD = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = /* glsl */`
varying vec4 vBox;
varying vec2 vSoft;
varying float vD;
uniform float uK;
void main() {
  vec2 s = 1.0 - smoothstep(vBox.zw - vSoft.x * 0.6, vBox.zw + vSoft.x, abs(vBox.xy));
  float a = s.x * s.y;
  a = min(0.93, vSoft.y * uK * a * mix(a, 1.0, 0.4)) * (1.0 - smoothstep(26.0, 40.0, vD));
  if (a < 0.004) discard;
  gl_FragColor = vec4(0.0, 0.0, 0.0, a);
}`;

export function createContact(parent) {
  const material = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, uniforms: { uK: { value: 1.5 } }, transparent: true, depthWrite: false,
    side: THREE.DoubleSide, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
  });
  material.name = 'level:contact';
  material.forceSinglePass = true;
  const floors = [mk('contact:ward', 0), mk('contact:basement', 1)];
  function mk(name, id) { return { name, id, pos: [], box: [], soft: [], n: 0, cap: 0, top: 0, mesh: null, P: null, B: null, S: null, free: new Map() }; }
  const floorOf = (x) => floors[x > 80 ? 1 : 0];
  // four corners, their box coordinates, the box's half sizes, softness and strength
  function quad(f, c, uv, hx, hz, r, k) {
    for (let i = 0; i < 4; i++) {
      f.pos.push(c[i * 3], c[i * 3 + 1], c[i * 3 + 2]);
      f.box.push(uv[i * 2], uv[i * 2 + 1], hx, hz);
      f.soft.push(r, k);
    }
    f.n++;
  }
  const E = 0.0045;
  // a gradient that starts at an edge: u runs 0..1 along it (never fades), v = metres away from it
  function edge(f, c, w, k) { quad(f, c, [0, 0, 0, 0, 0, w, 0, w], 50, 0, w, k); }

  function wall(axis, k, a0, a1, side, top = 2.8, foot = true) {
    const f = floorOf(axis === 'x' ? a0 : k), e = k + side * E, P = (a, y, p) => (axis === 'x' ? [a, y, p] : [p, y, a]);
    const w1 = 0.42, w2 = 0.3, w3 = 0.5;
    if (foot) edge(f, [...P(a0, E, k), ...P(a1, E, k), ...P(a1, E, k + side * w1), ...P(a0, E, k + side * w1)], w1, 0.95);
    if (foot) edge(f, [...P(a0, 0, e), ...P(a1, 0, e), ...P(a1, w2, e), ...P(a0, w2, e)], w2, 0.6);
    edge(f, [...P(a0, top, e), ...P(a1, top, e), ...P(a1, top - w3, e), ...P(a0, top - w3, e)], w3, 0.8);
    edge(f, [...P(a0, top - E, k), ...P(a1, top - E, k), ...P(a1, top - E, k + side * w3), ...P(a0, top - E, k + side * w3)], w3, 0.8);
  }
  function corner(x, z, sx, sz, top = 2.8) {
    const f = floorOf(x), w = 0.55;
    edge(f, [x, 0, z + sz * E, x, top, z + sz * E, x + sx * w, top, z + sz * E, x + sx * w, 0, z + sz * E], w, 0.62);
    edge(f, [x + sx * E, 0, z, x + sx * E, top, z, x + sx * E, top, z + sz * w, x + sx * E, 0, z + sz * w], w, 0.62);
  }

  function finish() {
    for (const f of floors) {
      f.cap = f.n + SPARE + (f.id ? 0 : 1400);
      f.P = new Float32Array(f.cap * 12); f.B = new Float32Array(f.cap * 16); f.S = new Float32Array(f.cap * 8);
      f.P.set(f.pos); f.B.set(f.box); f.S.set(f.soft);
      f.top = f.n; f.pos = f.box = f.soft = null;
      const idx = new Uint32Array(f.cap * 6);
      for (let i = 0; i < f.cap; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
      const g = new THREE.BufferGeometry();
      const at = (n, a, s) => { const b = new THREE.BufferAttribute(a, s); b.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, b); };
      at('position', f.P, 3); at('aBox', f.B, 4); at('aSoft', f.S, 2);
      g.setIndex(new THREE.BufferAttribute(idx, 1));
      g.setDrawRange(0, f.top * 6);
      f.mesh = new THREE.Mesh(g, material);
      f.mesh.name = f.name;
      f.mesh.frustumCulled = false;
      f.mesh.matrixAutoUpdate = false;
      f.mesh.renderOrder = 1;
      f.mesh.userData.dynamic = true;
      parent.add(f.mesh);
    }
  }
  function dirty(f, at, n) {
    const a = f.mesh.geometry.attributes;
    for (const [k, s] of [['position', 12], ['aBox', 16], ['aSoft', 8]]) { a[k].addUpdateRange(at * s, n * s); a[k].needsUpdate = true; }
  }
  function alloc(f, n) {
    const l = f.free.get(n);
    if (l && l.length) return l.pop();
    if (f.top + n > f.cap) return -1;
    const at = f.top;
    f.top += n;
    f.mesh.geometry.setDrawRange(0, f.top * 6);
    return at;
  }

  const _m = new THREE.Matrix4(), _inv = new THREE.Matrix4(), _v = new THREE.Vector3();
  /** Where does this prop touch the floor, and how much of the floor does it cover? → contact rects in its own space. */
  function measure(part) {
    const g = part.group, list = [];
    g.updateWorldMatrix(true, true);
    const plain = (o) => o.isMesh && !o.isSkinnedMesh && !o.isInstancedMesh && !o.isBatchedMesh && o.geometry && o.geometry.attributes.position &&
      !o.userData.decal && !(o.material && (o.material.transparent || o.material.polygonOffset));      // a stain lies on the floor, it does not stand on it
    for (let i = 0; i < part.meshes.length; i++) if (plain(part.meshes[i])) list.push([part.meshes[i].geometry, part.mats[i]]);
    g.traverse((o) => { if (plain(o) && o.visible) list.push([o.geometry, o.matrixWorld]); });
    if (!list.length) return null;
    const s = g.scale.x || 1, gy = g.matrixWorld.elements[13];
    _inv.copy(g.matrixWorld).invert();
    const C = 0.05, cells = new Map(), tri = new Float32Array(9);
    let tall = 0, cov = 0, covH = 0, x0 = 9, x1 = -9, z0 = 9, z1 = -9;
    const mark = (x, z) => { const a = Math.round(x / C), b = Math.round(z / C); cells.set(a * 4096 + b, [a, b]); };
    for (const [geo, mw] of list) {
      const p = geo.attributes.position, ix = geo.index, n = ix ? ix.count : p.count;
      _m.multiplyMatrices(_inv, mw);
      for (let i = 0; i + 2 < n; i += 3) {
        let lo = 9, hi = -9;
        for (let j = 0; j < 3; j++) {
          _v.fromBufferAttribute(p, ix ? ix.getX(i + j) : i + j).applyMatrix4(_m);
          tri[j * 3] = _v.x; tri[j * 3 + 1] = _v.y * s + gy; tri[j * 3 + 2] = _v.z;
          lo = Math.min(lo, tri[j * 3 + 1]); hi = Math.max(hi, tri[j * 3 + 1]);
        }
        if (lo > 1.05) continue;
        tall = Math.max(tall, hi);
        if (lo < 0.05) for (let j = 0; j < 3; j++) {
          const a = j * 3, b = ((j + 1) % 3) * 3;
          if (tri[a + 1] > 0.05 || tri[b + 1] > 0.05) { if (tri[a + 1] < 0.05) mark(tri[a], tri[a + 2]); continue; }
          const dx = tri[b] - tri[a], dz = tri[b + 2] - tri[a + 2], m = Math.min(80, Math.ceil(Math.hypot(dx, dz) / C));
          for (let q = 0; q <= m; q++) mark(tri[a] + dx * q / (m || 1), tri[a + 2] + dz * q / (m || 1));
        }
        // what faces down (or up) and hangs over the floor
        if (hi < 1.05 && lo > 0.02) {
          const ax = tri[3] - tri[0], az = tri[5] - tri[2], bx = tri[6] - tri[0], bz = tri[8] - tri[2], area = Math.abs(ax * bz - az * bx) / 2;
          if (area > 1e-5) {
            const h = (lo + hi) / 2, w = area * 0.5;               // a slab has a top and an underside
            cov += w; covH += w * h;
            for (let j = 0; j < 9; j += 3) { x0 = Math.min(x0, tri[j]); x1 = Math.max(x1, tri[j]); z0 = Math.min(z0, tri[j + 2]); z1 = Math.max(z1, tri[j + 2]); }
          }
        }
      }
    }
    if (tall < 0.06) return null;                                    // paper, a drain, a mat
    const out = [];
    // feet: connected cells become one rectangle each
    const left = new Set(cells.keys()), rects = [];
    while (left.size) {
      const k0 = left.values().next().value; left.delete(k0);
      let [a0, b0] = cells.get(k0), a1 = a0, b1 = b0;
      const st = [k0];
      while (st.length) {
        const [a, b] = cells.get(st.pop());
        a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b);
        for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const q = (a + i) * 4096 + b + j; if (left.delete(q)) st.push(q); }
      }
      rects.push({ x: (a0 + a1) / 2 * C, z: (b0 + b1) / 2 * C, w: (a1 - a0) * C + 0.02, d: (b1 - b0) * C + 0.02 });
    }
    if (rects.length > 9) rects.length = 9;
    for (const r of rects) out.push({ ...r, k: 0.62, r: 0.05 + 0.05 * Math.min(1, Math.max(r.w, r.d)) });
    // body: the light it keeps off the floor under it
    const w = x1 - x0, d = z1 - z0;
    if (w > 0.12 && d > 0.12 && w < 4 && d < 4 && cov > 0) {
      const h = covH / cov, c = Math.min(1, cov / (w * d));
      const k = clamp(0.85 * c * (1.2 - h), 0, 0.62);
      if (k > 0.05) out.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: w * 0.96, d: d * 0.96, k, r: 0.1 + 0.34 * h });
    }
    return out.length ? out : null;
  }

  function write(part) {
    const c = part.contact, g = part.group, f = c.f, P = f.P, e = g.matrixWorld.elements;
    const up = part.baked || (g.visible && g.parent !== null) ? 1 : 0;
    const fade = up * clamp(1 - (e[13] - c.y0) / 0.35, 0, 1) * (e[5] / (Math.hypot(e[4], e[5], e[6]) || 1) > 0.9 ? 1 : 0);
    for (let i = 0; i < c.list.length; i++) {
      const q = c.list[i], at = c.at + i, hx = q.w / 2 + q.r, hz = q.d / 2 + q.r;
      for (let j = 0; j < 4; j++) {
        const lx = q.x + (j === 1 || j === 2 ? hx : -hx), lz = q.z + (j > 1 ? hz : -hz), o = at * 12 + j * 3;
        P[o] = e[0] * lx + e[8] * lz + e[12]; P[o + 1] = 0.0042 + (i % 4) * 0.0003; P[o + 2] = e[2] * lx + e[10] * lz + e[14];
        const b = at * 16 + j * 4;
        f.B[b] = lx - q.x; f.B[b + 1] = lz - q.z; f.B[b + 2] = q.w / 2; f.B[b + 3] = q.d / 2;
        f.S[at * 8 + j * 2] = q.r; f.S[at * 8 + j * 2 + 1] = q.k * fade;
      }
    }
    dirty(f, c.at, c.list.length);
    c.sig = sigOf(part);
  }
  const sigOf = (part) => {
    const g = part.group, e = g.matrixWorld.elements;
    return (g.visible ? 1 : 0) + e[12] * 3.1 + e[13] * 7.7 + e[14] * 13.3 + e[0] * 0.71 + e[2] * 1.93 + (g.parent === null ? 0.37 : 0) + (part.holder && g.parent !== part.holder ? 0.11 : 0);
  };

  function add(part) {
    const g = part.group;
    if (!g || part.contact || !floors[0].mesh) return;
    let list = g.userData.contact;
    if (list === false) return;
    if (!Array.isArray(list)) {
      if (g.userData.wall || g.userData.mount) return;
      list = measure(part);
    } else g.updateWorldMatrix(true, false);
    if (!list || !list.length) return;
    list = list.map((q) => ({ x: q.x || 0, z: q.z || 0, w: q.w || 0.1, d: q.d || 0.1, k: q.k ?? 0.35, r: q.r ?? 0.08 }));
    const e = g.matrixWorld.elements, f = floorOf(e[12]), at = alloc(f, list.length);
    if (at < 0) return;
    part.contact = { f, at, list, sig: 0, y0: Math.min(0.12, Math.max(0, e[13])) };
    write(part);
  }
  function drop(part) {
    const c = part.contact;
    if (!c) return;
    part.contact = null;
    for (let i = 0; i < c.list.length * 8; i += 2) c.f.S[c.at * 8 + i + 1] = 0;
    dirty(c.f, c.at, c.list.length);
    let l = c.f.free.get(c.list.length);
    if (!l) c.f.free.set(c.list.length, (l = []));
    l.push(c.at);
  }
  /** Call for props that are free to move; cheap when they have not. */
  function follow(part) {
    if (part.contact && Math.abs(sigOf(part) - part.contact.sig) > 2e-4) write(part);
  }
  function update() {
    const x = G.camera ? G.camera.position.x : 0;
    floors[0].mesh.visible = x < 80; floors[1].mesh.visible = x >= 80;
  }
  return { wall, corner, finish, add, drop, follow, update, material, floors };
}
