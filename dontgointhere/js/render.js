// render.js — WebGL renderer, the single-pass post pipeline, the pooled light system and fades.
//
// Picture pipeline:  scene (linear HDR, fogged)  →  render target  →  one full-screen triangle that does
// lens (barrel + chromatic aberration + radial blur + glitch tearing), exposure, filmic tone map, the
// sick-green grade, vignette, animated grain and the flash / red / fade overlays, and writes sRGB.
//
// Lighting: the number of real lights never changes after init (changing it recompiles every shader).
// Fixtures are cheap descriptions of lamps; a fixed pool of PointLights is handed to the fixtures that
// matter most to the camera and cross-faded when it moves on.
//
// Contract API: initRenderer, setQuality, getQuality, resize, render, fx, fadeTo, setFog, lights,
//               screenShake, worldToScreen, stats.
// Extras:       warmup()                 precompile the scene's shaders against the real pipeline
//               qualityInfo()            { tier, shadows, shadowSize, poolSize, pixelRatio, scale }
//               setAmbient(mult)         scale the (near-zero) ambient term
//               setDynamicResolution(on, scale?)
//               lights.snap()            reassign the pool at once after a cut / teleport (also automatic > 5 m)
//               lights.isBlackout, lights.pool, lights.update(dt)
//               LIGHT_UNIT               candela of a fixture of intensity 1
//               events 'quality' (qualityInfo) and 'light:tick' ({ fixture, pos, level }, object is reused)
//               — a tube striking / strobing near the camera, for audio.
// Shadows: render.js owns the policy. Every SpotLight in G.scene (the flashlight) gets castShadow and its
// map size from the tier; set light.userData.noShadow = true to opt a spot out. No other light may cast.

import { THREE, G, events, clamp, clamp01, lerp, damp, smoothstep, makeRng } from './core.js';

/* ------------------------------------------------------------------ tuning */

const TIERS = {
  low:    { pool: 4, ratio: (dpr) => Math.min(dpr, 1) * 0.75, shadows: false, shadowSize: 0,    samples: 0 },
  medium: { pool: 6, ratio: (dpr) => Math.min(dpr, 1.5),      shadows: true,  shadowSize: 512,  samples: 2 },
  high:   { pool: 8, ratio: (dpr) => Math.min(dpr, 2),        shadows: true,  shadowSize: 1024, samples: 4 },
};

const FOG_COLOR = 0x050806;
const FOG_DENSITY = 0.045;

/** Candela of a fixture of intensity 1 (a 4-tube ceiling panel seen through this game's exposure). */
export const LIGHT_UNIT = 4.8;
const BASE_EXPOSURE = 1.0;
const AMBIENT_BASE = 0.034;        // hemisphere intensity in total darkness (barely-there silhouettes)
const AMBIENT_BOUNCE = 0.011;      // extra hemisphere per unit of nearby pool light (fake bounce)
const FLASHLIGHT_SPILL = 0.4;       // ambient added by a lit SpotLight, in the same units as a nearby panel (~1)
const BARREL = 0.055;              // lens distortion strength
const ABERRATION = 0.0045;         // base chromatic aberration (fraction of the half-diagonal, at the corner)
const XFADE = 0.125;               // seconds for a pool light to fade out (and again to fade in on its new fixture)
const FIXTURE_SLEEP_DIST = 48;     // fixtures farther than this skip their flicker simulation

/* --------------------------------------------------------- room light mask */
// Pool lights cast no shadows, so a lit room used to shine through its walls onto the faces of a dark room next
// door. Each pool light now carries the box of its fixture's room and up to MASK_OPS openings out of it (open
// doors, arches; refreshed every frame from level.js through lights.setMaskProvider). A fragment outside the box
// is lit only if the ray from the lamp leaves the room through one of those openings, below its head — so light
// still spills through an open door onto the corridor floor, and stops at a shut one. The pool light's slot is
// encoded in its `decay` (2 + (slot + 1) / 1024: invisible), so other point lights are never masked.
const MASK_SLOTS = 8, MASK_OPS = 4;
const maskBox = Array.from({ length: MASK_SLOTS }, () => new THREE.Vector4(0, 0, 0, 0));
const maskOps = Array.from({ length: MASK_SLOTS * MASK_OPS }, () => new THREE.Vector4(0, 0, 0, 0));
const maskNb = Array.from({ length: MASK_SLOTS * MASK_OPS }, () => new THREE.Vector4(0, 0, 0, 0));
let maskProvider = null;
let maskSlots = 0;                   // = the pool size once patched (0: no mask)
/** Patch the light chunks for a pool of n lights. Runs once, in initRenderer, before anything compiles. */
function patchLightMask(n) {
  const SC = THREE.ShaderChunk, SL = THREE.ShaderLib;
  if (!SC || !SL || SC.__dgMask) return;
  if (typeof location !== 'undefined' && /[?&]nomask\b/.test(location.search)) return;   // debug: compare without
  const call = 'getPointLightInfo( pointLight, geometryPosition, directLight );';
  if (!SC.lights_fragment_begin || !SC.lights_fragment_begin.includes(call) || !SC.lights_pars_begin) return;
  n = Math.max(1, Math.min(MASK_SLOTS, n | 0));
  SC.__dgMask = true;
  maskSlots = n;
  const no = n * MASK_OPS;
  SC.lights_pars_begin += `
#if NUM_POINT_LIGHTS > 0
uniform vec4 dgLBox[ ${n} ];
uniform vec4 dgLOps[ ${no} ];
uniform vec4 dgLNb[ ${no} ];
float dgLightMask( const in PointLight pl, const in vec3 vpos ) {
	int li = int( floor( ( pl.decay - 2.0 ) * 1024.0 + 0.5 ) ) - 1;
	if ( li < 0 || li >= ${n} ) return 1.0;
	vec4 b = dgLBox[ li ];
	if ( b.z <= b.x ) return 1.0;
	mat3 iv = transpose( mat3( viewMatrix ) );
	vec3 F = cameraPosition + iv * vpos;
	if ( F.x >= b.x && F.x <= b.z && F.z >= b.y && F.z <= b.w ) return 1.0;
	vec3 L = cameraPosition + iv * pl.position;
	vec2 d = F.xz - L.xz;
	float tx = d.x > 1e-5 ? ( b.z - L.x ) / d.x : d.x < -1e-5 ? ( b.x - L.x ) / d.x : 1e9;
	float tz = d.y > 1e-5 ? ( b.w - L.z ) / d.y : d.y < -1e-5 ? ( b.y - L.z ) / d.y : 1e9;
	vec3 E = L + ( F - L ) * clamp( min( tx, tz ), 0.0, 1.0 );
	float m = 0.0;
	for ( int k = 0; k < ${MASK_OPS}; k ++ ) {
		vec4 o = dgLOps[ li * ${MASK_OPS} + k ];
		if ( o.w == 0.0 ) continue;
		vec4 nb = dgLNb[ li * ${MASK_OPS} + k ];
		float al = o.w > 0.0 ? E.x : E.z, pp = o.w > 0.0 ? E.z : E.x;
		// through this opening, and the lit point is in the room on the other side of it
		if ( al >= o.x && al <= o.y && abs( pp - o.z ) < 0.2 && E.y < abs( o.w ) &&
			F.x >= nb.x && F.x <= nb.z && F.z >= nb.y && F.z <= nb.w ) m = 1.0;
	}
	return m;
}
#endif
`;
  SC.lights_fragment_begin = SC.lights_fragment_begin.replace(call, call + '\n\t\tdirectLight.color *= dgLightMask( pointLight, geometryPosition );');
  for (const k of ['lambert', 'phong', 'standard', 'physical', 'toon']) {
    const u = SL[k] && SL[k].uniforms;
    if (!u) continue;
    // UniformsUtils.clone() slices arrays, so every material shares these Vector4s: writing them updates all
    u.dgLBox = { value: maskBox.slice(0, n) };
    u.dgLOps = { value: maskOps.slice(0, no) };
    u.dgLNb = { value: maskNb.slice(0, no) };
  }
}
/**
 * The torch's cookie (SpotLight.map) is projected with the light's shadow matrix, and three drops the cookie for a
 * fragment outside that matrix's depth range — past the shadow camera's far plane the beam would turn into a plain
 * uncookied cone with a hard edge. The far plane is cut to SHADOW_FAR (fewer depth draws), so the cookie test looks
 * at the beam's cross-section only (in front of the lamp, inside the square), never at the depth.
 */
function patchSpotMap() {
  const SC = THREE.ShaderChunk;
  if (!SC || SC.__dgSpotMap || !SC.lights_fragment_begin) return;
  const test = 'inSpotLightMap = all( lessThan( abs( spotLightCoord * 2. - 1. ), vec3( 1.0 ) ) );';
  if (!SC.lights_fragment_begin.includes(test)) return;
  SC.__dgSpotMap = true;
  SC.lights_fragment_begin = SC.lights_fragment_begin.replace(test,
    'inSpotLightMap = vSpotLightCoord[ i ].w > 0.0 && all( lessThan( abs( spotLightCoord.xy * 2. - 1. ), vec2( 1.0 ) ) );');
  spotMapPatched = true;
}
let spotMapPatched = false;
const _maskOut = { box: [0, 0, 0, 0], ops: [] };
/** Fill slot i's mask for fixture f (no mask when f has no room or there is no provider). */
function setMask(i, f) {
  if (i >= maskSlots) return;
  const b = maskBox[i];
  b.set(0, 0, 0, 0);
  for (let k = 0; k < MASK_OPS; k++) { maskOps[i * MASK_OPS + k].set(0, 0, 0, 0); maskNb[i * MASK_OPS + k].set(0, 0, 0, 0); }
  if (!f || !maskProvider || f.room == null || f.noMask) return;
  _maskOut.ops.length = 0;
  let ok = false;
  try { ok = maskProvider(f.room, f.pos, _maskOut, MASK_OPS); } catch (err) { ok = false; }
  if (!ok) return;
  const bx = _maskOut.box;
  // a lamp outside (or on the edge of) its own room box is left alone
  if (!(f.pos.x > bx[0] && f.pos.x < bx[2] && f.pos.z > bx[1] && f.pos.z < bx[3])) return;
  b.set(bx[0], bx[1], bx[2], bx[3]);
  for (let k = 0; k < Math.min(MASK_OPS, _maskOut.ops.length); k++) {
    const o = _maskOut.ops[k];
    maskOps[i * MASK_OPS + k].set(o[0], o[1], o[2], o[3]);
    maskNb[i * MASK_OPS + k].set(o[4], o[5], o[6], o[7]);
  }
}

/* ------------------------------------------------------------------- state */

/** Plain numbers the game writes; see the contract. render() only decays `pulse` and `flash`. */
export const fx = {
  fear: 0,
  pulse: 0,
  grain: 1,
  vignette: 1,
  aberration: 1,
  desaturate: 0.25,
  flash: 0,
  red: 0,
  glitch: 0,
  blur: 0,
  fade: 0,
  exposure: 1,
};

let renderer = null;
let scene = null;
let camera = null;
let canvas = null;
let target = null;          // WebGLRenderTarget the scene is drawn into
let targetType = 0;
let postScene = null;
let postCamera = null;
let postMaterial = null;
let hemi = null;

let tier = 'medium';
let tierInfo = TIERS.medium;
let poolTier = 'medium';    // tier the pool was sized for (fixed at init)
let cssW = 1, cssH = 1;     // canvas size in CSS px
let pixelRatio = 1;         // canvas backing-store ratio (tier cap)
let contextLost = false;
let shadowsDirty = true;
const SHADOW_FAR = 11;      // metres: the torch's shadow camera stops here (see applyShadowSettings)
let sizeCheckT = 0;
let lastNow = 0;
let clock = 0;              // real seconds since init (grain / glitch animation)
let frameCount = 0;
let ambientMult = 1;
let noMsaa = false;
let spotScanT = 0;
const spots = [];            // SpotLights found in the scene (the flashlight)
let targetChecked = false;

// lens values of the last frame, kept on the CPU so worldToScreen can invert the distortion
let lensK = BARREL, lensNorm = 1 / (1 + BARREL), lensZoom = 1;

const dyn = {
  enabled: true,
  scale: 1,        // 0.5 .. 1 of the tier's ratio
  ms: 16.7,        // smoothed frame time
  slowT: 0,
  fastT: 0,
  raiseWait: 4,
  lastRaise: -1e9,
  vsync: 16.7,     // estimated display refresh interval
  warm: 3,         // seconds to ignore after init / resize (shader compiles)
};

const statsOut = { fps: 60, drawCalls: 0, triangles: 0, tier: 'medium', scale: 1 };

const fade = { active: false, from: 0, to: 0, t0: 0, dur: 0, resolve: null, timer: 0 };
const shake = { amount: 0, time: 0, dur: 0 };

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _camPos = new THREE.Vector3();
const _camDir = new THREE.Vector3();
const _savedPos = new THREE.Vector3();
const _col = new THREE.Color();
const _ambCol = new THREE.Color();
const _size = new THREE.Vector2();

/* ------------------------------------------------------------ post shader */

const POST_VERT = /* glsl */`
in vec3 position;
out vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const POST_FRAG = /* glsl */`
precision highp float;
precision highp sampler2D;

uniform sampler2D tScene;
uniform vec4 uRes;     // x,y output px   z aspect   w grain cell (px)
uniform vec4 uLens;    // x barrel k   y chromatic aberration   z zoom   w blur
uniform vec4 uGrade;   // x exposure   y desaturate   z display gamma   w contrast
uniform vec4 uFx;      // x grain   y vignette   z fear   w pulse
uniform vec4 uOver;    // x flash   y red   z glitch   w fade
uniform vec2 uClock;   // x seconds (wrapped)   y film frame index (wrapped)

in vec2 vUv;
out vec4 outColor;

float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// Narkowicz ACES fit with a slightly softened toe so near-black detail survives the grade.
vec3 tonemap(vec3 x) {
  x = max(x, vec3(0.0));
  vec3 a = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
  vec3 soft = x / (x + 0.42);
  return clamp(mix(a, soft, 0.22), 0.0, 1.0);
}
vec3 toDisplay(vec3 c) {
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(max(c, vec3(1e-5)), vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}

void main() {
  float fear = uFx.z;
  float pulse = uFx.w;
  float glitch = uOver.z;
  float aspect = uRes.z;
  vec2 uv = vUv;

  // ---- glitch: horizontal tearing, line jitter, the odd vertical roll
  float torn = 0.0;
  float staticBand = 0.0;
  float gq = 0.0;
  if (glitch > 0.002) {
    gq = floor(uClock.x * 18.0);
    float bands = mix(5.0, 26.0, hash11(gq * 0.37 + 1.7));
    float by = floor(uv.y * bands + hash11(gq) * 3.0);
    torn = step(1.0 - 0.5 * glitch, hash12(vec2(by, gq)));
    uv.x += torn * (hash12(vec2(by + 31.0, gq)) - 0.5) * 0.17 * glitch;
    float line = floor(uv.y * uRes.y / max(2.0, uRes.w * 2.0));
    uv.x += (hash12(vec2(line, gq + 3.0)) - 0.5) * 0.014 * glitch * glitch;
    float roll = step(0.84, hash11(gq * 0.71 + 5.0)) * glitch;
    uv.y = fract(uv.y + roll * 0.16 * (hash11(gq + 9.0) - 0.5));
    staticBand = step(1.0 - 0.16 * glitch, hash12(vec2(floor(uv.y * bands * 2.7), gq + 11.0)));
  }

  // ---- lens: barrel distortion, chromatic aberration, dizzy swim
  vec2 p = (uv * 2.0 - 1.0) * uLens.z;
  float blur = uLens.w;
  if (blur > 0.002) {
    p += blur * 0.014 * vec2(sin(uClock.x * 1.31 + p.y * 3.1), cos(uClock.x * 1.07 + p.x * 2.6));
  }
  vec2 q = p * vec2(aspect, 1.0) * inversesqrt(aspect * aspect + 1.0);
  float r2 = dot(q, q);
  float k = uLens.x;
  float ca = uLens.y + torn * 0.03 * glitch;
  float norm = 1.0 / (1.0 + k + abs(ca));
  vec2 uvG = p * ((1.0 + k * r2) * norm) * 0.5 + 0.5;
#ifdef LOW
  vec3 col = texture(tScene, uvG).rgb;
#else
  vec2 uvR = p * ((1.0 + (k + ca) * r2) * norm) * 0.5 + 0.5;
  vec2 uvB = p * ((1.0 + (k - ca) * r2) * norm) * 0.5 + 0.5;
  vec3 col = vec3(texture(tScene, uvR).r, texture(tScene, uvG).g, texture(tScene, uvB).b);
  if (blur > 0.002) {
    vec3 acc = col;
    vec2 d = uvG - 0.5;
    float jit = hash12(gl_FragCoord.xy + uClock.y) - 0.5;
    for (int i = 1; i <= 5; i++) {
      float s = 1.0 - blur * 0.05 * (float(i) + jit);
      acc += texture(tScene, 0.5 + d * s).rgb;
    }
    col = mix(col, acc / 6.0, clamp(blur * 1.6, 0.0, 1.0) * smoothstep(0.0, 0.5, r2 + blur * 0.35));
  }
#endif

  // ---- exposure, tone map, display encode
  col = tonemap(col * uGrade.x);
  col = toDisplay(col);

  // ---- grade: desaturate, split-tone (cold green shadows, sallow highlights), lifted green blacks
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(col, vec3(l), uGrade.y);
  col *= mix(vec3(0.86, 1.04, 0.95), vec3(1.045, 1.01, 0.87), smoothstep(0.0, 0.75, l));
  col = col * 0.975 + vec3(0.010, 0.021, 0.015);
  col = mix(col, col * col * (3.0 - 2.0 * col), uGrade.w);
  col = pow(max(col, vec3(0.0)), vec3(uGrade.z));

  // ---- vignette (tightens with fear, thumps with the heartbeat)
  vec2 vq = (vUv * 2.0 - 1.0) * vec2(mix(1.0, aspect, 0.55), 1.0);
  vq *= inversesqrt(mix(1.0, aspect, 0.55) * mix(1.0, aspect, 0.55) + 1.0);
  float vr = length(vq);
  float breathe = 0.5 + 0.5 * sin(uClock.x * 1.9);
  float inner = 0.42 - 0.27 * fear - 0.06 * pulse;
  float outer = 1.18 - 0.22 * fear - 0.05 * fear * breathe;
  float vamt = clamp(uFx.y * (0.62 + 0.3 * fear + 0.28 * pulse * (0.35 + fear)), 0.0, 1.0);
  float vig = smoothstep(inner, outer, vr);
  col *= 1.0 - vamt * vig * (0.75 + 0.25 * vig);
  col.r += pulse * fear * vig * 0.03;

  // ---- animated film grain (24 fps, heavier in the shadows and with fear)
  vec2 gp = floor(gl_FragCoord.xy / uRes.w);
  vec2 go = vec2(hash11(uClock.y * 1.37 + 0.11), hash11(uClock.y * 2.11 + 7.3)) * 517.0;
  float n1 = hash12(gp + go);
  float n2 = hash12(gp * 1.31 + go.yx + 19.19);
  float gl2 = dot(col, vec3(0.299, 0.587, 0.114));
  float gw = mix(1.0, 0.3, smoothstep(0.02, 0.85, gl2));
  float gamt = uFx.x * (0.068 + 0.08 * fear) * gw;
  col += (n1 + n2 - 1.0) * gamt + vec3(n2 - 0.5, 0.0, 0.5 - n2) * gamt * 0.22;

  // ---- glitch overlays: static bands, scanlines, level jitter
  if (glitch > 0.002) {
    float st = hash12(gp * 0.5 + go * 3.1);
    col = mix(col, vec3(st * 0.75), staticBand * 0.55 * glitch);
    col *= 1.0 - 0.18 * glitch * step(0.5, fract(gl_FragCoord.y / max(2.0, uRes.w * 2.0)));
    col *= 1.0 + (hash11(gq + 2.0) - 0.5) * 0.35 * glitch;
    col = mix(col, col.gbr * vec3(0.7, 1.1, 0.8), torn * 0.25 * glitch);
  }

  // ---- overlays
  float red = uOver.y;
  if (red > 0.001) {
    float rl = dot(col, vec3(0.45, 0.45, 0.1));
    vec3 rc = vec3(rl * 1.02 + 0.03, rl * 0.10, rl * 0.07) * (1.0 - 0.3 * vig);
    col = mix(col, rc, red * 0.92);
    col.r += red * vig * 0.07;
  }
  col = mix(col, vec3(0.97, 1.0, 0.97), clamp(uOver.x, 0.0, 1.0));
  col += (n1 - 0.5) / 255.0;                       // dither against banding in the dark
  col *= 1.0 - clamp(uOver.w, 0.0, 1.0);
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

/* ------------------------------------------------------------------- init */

function queryParam(name) {
  if (typeof location === 'undefined') return null;
  const m = new RegExp('[?&#]' + name + '=([^&#]*)').exec(location.href);
  return m ? decodeURIComponent(m[1]) : null;
}

function resolveTier(wanted) {
  const q = queryParam('q');
  if (q && TIERS[q]) return q;
  if (wanted && TIERS[wanted]) return wanted;
  return G.isTouch ? 'low' : 'medium';
}

/**
 * Create the renderer, scene, camera, post pipeline and light pool.
 * Sets G.renderer, G.scene, G.camera. Returns the WebGLRenderer.
 */
export function initRenderer(canvasEl) {
  if (renderer) return renderer;                       // one renderer per page
  canvas = canvasEl;
  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    alpha: false,
    depth: false,            // the scene is drawn into our own target; the screen pass needs no depth
    stencil: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: !!queryParam('shot'),
  });
  renderer.toneMapping = THREE.NoToneMapping;          // tone mapping and sRGB encoding happen in the post shader
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.info.autoReset = false;
  renderer.shadowMap.enabled = true;                   // only costs anything while a light has castShadow
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;               // render() asks for the shadow pass only while the torch is lit
  renderer.setClearColor(0x000000, 1);

  scene = new THREE.Scene();
  scene.background = new THREE.Color(FOG_COLOR);
  scene.fog = new THREE.FogExp2(FOG_COLOR, FOG_DENSITY);

  // The one ambient term. Its intensity follows the pool lights near the camera (cheap fake bounce),
  // falling to almost nothing in the dark.
  hemi = new THREE.HemisphereLight(0xb9d6c4, 0x6f8577, AMBIENT_BASE);
  hemi.name = 'ambient';
  scene.add(hemi);
  scene.userData.hemi = hemi;

  camera = new THREE.PerspectiveCamera(68, 16 / 9, 0.05, 90);
  camera.rotation.order = 'YXZ';
  camera.name = 'camera';
  scene.add(camera);

  tier = resolveTier(G.settings?.quality);
  tierInfo = TIERS[tier];
  poolTier = tier;

  // render target: half float when the device can render to it, else 8-bit with sRGB storage so the dark
  // end keeps its precision (the GPU encodes on write and decodes on read)
  const ext = renderer.extensions;
  const halfOK = renderer.capabilities.isWebGL2 !== false &&
    (ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float'));
  targetType = halfOK && !queryParam('ldr') ? THREE.HalfFloatType : THREE.UnsignedByteType;
  target = makeTarget(4, 4, sampleCount());

  postScene = new THREE.Scene();
  postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const tri = new THREE.BufferGeometry();
  tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  postMaterial = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: POST_VERT,
    fragmentShader: POST_FRAG,
    uniforms: {
      tScene: { value: target.texture },
      uRes: { value: new THREE.Vector4(1, 1, 1, 1) },
      uLens: { value: new THREE.Vector4(BARREL, ABERRATION, 1, 0) },
      uGrade: { value: new THREE.Vector4(1, 0.25, 1, 0.2) },
      uFx: { value: new THREE.Vector4(0.05, 1, 0, 0) },
      uOver: { value: new THREE.Vector4(0, 0, 0, 0) },
      uClock: { value: new THREE.Vector2(0, 0) },
    },
    defines: {},
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const quad = new THREE.Mesh(tri, postMaterial);
  quad.frustumCulled = false;
  postScene.add(quad);

  patchLightMask(TIERS[poolTier].pool);
  patchSpotMap();
  buildPool(TIERS[poolTier].pool);

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    contextLost = true;
  }, false);
  canvas.addEventListener('webglcontextrestored', () => {
    contextLost = false;
    targetChecked = false;
    shadowsDirty = true;
    dyn.warm = 3;
    resize();
  }, false);

  if (typeof window !== 'undefined') {
    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', () => { resize(); setTimeout(resize, 350); });
    window.visualViewport?.addEventListener?.('resize', resize);
  }
  events.on('settings', (s) => {
    const next = resolveTier(s?.quality);
    if (next !== tier) setQuality(next);
  });

  if (queryParam('dyn') === '0') dyn.enabled = false;

  G.renderer = renderer;
  G.scene = scene;
  G.camera = camera;

  lastNow = now();
  clock = 0;
  applyTier();
  resize();
  return renderer;
}

function now() {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function sampleCount() {
  if (noMsaa) return 0;
  if (queryParam('msaa') !== null) return Math.max(0, Number(queryParam('msaa')) | 0);
  if (G.isTouch) return 0;                             // dense screens hide the stair-steps; save the fill rate
  return Math.min(tierInfo.samples, renderer?.capabilities.maxSamples ?? 4);
}

/**
 * Some mobile drivers advertise float render targets they cannot actually complete. Checked once after
 * every (re)allocation: first drop multisampling, then fall back to the 8-bit sRGB target.
 */
function verifyTarget() {
  targetChecked = true;
  const gl = renderer.getContext();
  if (gl.isContextLost() || gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) return true;
  if (target.samples > 0) noMsaa = true;
  else if (targetType !== THREE.UnsignedByteType) targetType = THREE.UnsignedByteType;
  else return true;                                    // nothing left to try
  if (G.debug) console.warn('[render] scene target incomplete, falling back', { samples: sampleCount(), targetType });
  const old = target;
  target = makeTarget(old.width, old.height, sampleCount());
  postMaterial.uniforms.tScene.value = target.texture;
  old.dispose();
  targetChecked = false;
  return false;
}

function makeTarget(w, h, samples) {
  const rt = new THREE.WebGLRenderTarget(w, h, {
    type: targetType,
    format: THREE.RGBAFormat,
    colorSpace: targetType === THREE.UnsignedByteType ? THREE.SRGBColorSpace : THREE.LinearSRGBColorSpace,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    generateMipmaps: false,
    depthBuffer: true,
    stencilBuffer: false,
    samples,
  });
  rt.texture.name = 'scene';
  return rt;
}

/* ---------------------------------------------------------------- quality */

function applyTier() {
  tierInfo = TIERS[tier];
  statsOut.tier = tier;
  renderer.shadowMap.type = tier === 'high' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
  shadowsDirty = true;

  const samples = sampleCount();
  if (target.samples !== samples) {
    const old = target;
    target = makeTarget(old.width, old.height, samples);
    postMaterial.uniforms.tScene.value = target.texture;
    old.dispose();
    targetChecked = false;
  }
  const low = tier === 'low';
  if (!!postMaterial.defines.LOW !== low) {
    if (low) postMaterial.defines.LOW = 1; else delete postMaterial.defines.LOW;
    postMaterial.needsUpdate = true;
  }
}

/**
 * Shadow policy: only SpotLights (the flashlight) may cast. Applied to every SpotLight found in the scene
 * (re-scanned every couple of seconds and after each quality change, so a flashlight created late is still
 * picked up). A light with userData.noShadow is left off. The spots found also feed the ambient spill.
 */
function applyShadowSettings() {
  shadowsDirty = false;
  if (!scene) return;
  spots.length = 0;
  scene.traverse((o) => {
    if (!o.isLight) return;
    if (!o.isSpotLight) { if (o.castShadow) o.castShadow = false; return; }
    spots.push(o);
    const want = tierInfo.shadows && !o.userData.noShadow;
    if (o.castShadow !== want) o.castShadow = want;
    if (!want) return;
    const s = o.shadow;
    if (s.mapSize.x !== tierInfo.shadowSize) {
      s.mapSize.set(tierInfo.shadowSize, tierInfo.shadowSize);
      if (s.map) { s.map.dispose(); s.map = null; }
    }
    if (!s.userData) s.userData = {};
    if (!s.userData.farCap) {
      // the shadow camera reaches as far as the light (the torch: 24 m) — every bed, chair and character down the
      // hall went through the depth pass for a shadow too faint to see. Cap it; past SHADOW_FAR nothing is shadowed.
      s.userData.farCap = true;
      const orig = s.updateMatrices;
      s.updateMatrices = function (light) {
        const d = light.distance;
        if (spotMapPatched && (!(d > 0) || d > SHADOW_FAR)) light.distance = SHADOW_FAR;
        try { orig.call(this, light); } finally { light.distance = d; }
      };
    }
    if (s.bias === 0) s.bias = -0.0009;
    if (s.normalBias === 0) s.normalBias = 0.025;
    if (s.radius === 1) s.radius = tier === 'high' ? 2.5 : 1.6;
  });
}

/** 'low' | 'medium' | 'high'. Changes resolution, shadows and post taps; the light pool keeps its init size. */
export function setQuality(next) {
  if (!TIERS[next]) { console.warn('[render] unknown quality tier', next); return; }
  tier = next;
  if (!renderer) return;
  dyn.scale = 1;
  dyn.slowT = dyn.fastT = 0;
  dyn.warm = 3;
  applyTier();
  resize();
  events.emit('quality', qualityInfo());
}

/** Current tier string. */
export function getQuality() {
  return tier;
}

/** { tier, shadows, shadowSize, poolSize, pixelRatio, scale } — what the tier means right now. */
export function qualityInfo() {
  return {
    tier,
    shadows: tierInfo.shadows,
    shadowSize: tierInfo.shadowSize,
    poolSize: pool.length,
    pixelRatio,
    scale: dyn.scale,
  };
}

/** Turn the automatic resolution scaling on or off (off pins the scale at 1 unless `scale` is given). */
export function setDynamicResolution(on, scale) {
  dyn.enabled = !!on;
  dyn.slowT = dyn.fastT = 0;
  if (typeof scale === 'number') { dyn.scale = clamp(scale, 0.5, 1); applyTargetSize(); }
  else if (!on && dyn.scale !== 1) { dyn.scale = 1; applyTargetSize(); }
}

function applyTargetSize() {
  if (!renderer) return;
  renderer.getDrawingBufferSize(_size);
  const w = Math.max(2, Math.round(_size.x * dyn.scale));
  const h = Math.max(2, Math.round(_size.y * dyn.scale));
  if (target.width !== w || target.height !== h) target.setSize(w, h);
  statsOut.scale = dyn.scale;
}

/** Call on window resize / orientation change (initRenderer also registers the listeners itself). */
export function resize() {
  if (!renderer) return;
  const w = Math.max(1, canvas.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1) || 1);
  const h = Math.max(1, canvas.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 1) || 1);
  const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
  const ratio = tierInfo.ratio(dpr);
  if (w === cssW && h === cssH && ratio === pixelRatio && frameCount > 0) { applyTargetSize(); return; }
  cssW = w; cssH = h; pixelRatio = ratio;
  renderer.setPixelRatio(ratio);
  renderer.setSize(w, h, false);
  applyTargetSize();

  const aspect = w / h;
  camera.aspect = aspect;
  // keep a usable horizontal field of view on tall (portrait) screens
  const base = camera.userData.baseFov || 68;
  const tanHalf = Math.tan((base * Math.PI) / 360);
  camera.fov = aspect >= 1.25 ? base : clamp((Math.atan((tanHalf * 1.25) / aspect) * 360) / Math.PI, base, 100);
  camera.updateProjectionMatrix();

  renderer.getDrawingBufferSize(_size);
  // grain cell: about 1.3 CSS px, a whole number of device pixels so it never shimmers
  postMaterial.uniforms.uRes.value.set(_size.x, _size.y, aspect, Math.max(1, Math.round(ratio * 1.25)));
}

/** Fog density and colour (also the clear colour, so distance dissolves into it). */
export function setFog(density = FOG_DENSITY, colorHex = FOG_COLOR) {
  if (!scene) return;
  scene.fog.density = density;
  scene.fog.color.setHex(colorHex);
  scene.background.setHex(colorHex);
}

/** Base ambient multiplier (1 = default near-darkness). Story beats can drop it to 0 or lift it. */
export function setAmbient(mult = 1) {
  ambientMult = Math.max(0, mult);
}

/**
 * Compile every material in the scene against the real pipeline so the first visible frame does not hitch.
 * Call after the level is built (while the screen is still black). Resolves when done.
 */
export async function warmup() {
  if (!renderer || contextLost) return;
  if (shadowsDirty) applyShadowSettings();
  renderer.setRenderTarget(target);
  try {
    if (renderer.compileAsync && renderer.extensions.has('KHR_parallel_shader_compile')) await renderer.compileAsync(scene, camera);
    else renderer.compile(scene, camera);
  } catch (err) {
    if (G.debug) console.warn('[render] warmup', err);
  }
  renderer.setRenderTarget(null);
  dyn.warm = Math.max(dyn.warm, 2);
}

/* ------------------------------------------------------------- light pool */

const pool = [];            // { light, fixture }
const fixtures = [];
const ranked = [];          // scratch: the best pool.length + 1 fixtures this tick
let blackoutOn = false;
let lightClock = 0;         // game seconds as seen by the lights
let bounce = 0;             // smoothed nearby light energy → ambient
let hadCamPos = false;
const _lastCam = new THREE.Vector3();
const tickPayload = { fixture: null, pos: null, level: 0 };
let fixtureSeed = 1;

function buildPool(n) {
  for (let i = 0; i < n; i++) {
    const light = new THREE.PointLight(0xdfffe8, 0, 9, 2 + (i + 1) / 1024);   // decay carries the mask slot
    light.name = 'pool' + i;
    light.castShadow = false;
    light.position.set(0, -50, 0);
    scene.add(light);
    pool.push({ light, fixture: null });
  }
}

const KIND_ALIAS = { tube: 'tube', panel: 'tube', fluorescent: 'tube', bulb: 'bulb', lamp: 'bulb', surgical: 'bulb',
  led: 'led', red: 'led', exit: 'led' };

/** How a lamp switches: 'tube' strikes and flickers on, 'bulb' glows up and down, 'led' is instant. */
function lampKind(c, kind) {
  if (kind && KIND_ALIAS[kind]) return KIND_ALIAS[kind];
  if (c.r > 0.25 && c.g < c.r * 0.35 && c.b < c.r * 0.35) return 'led';
  if (c.r > c.g * 1.02 && c.r > c.b * 1.25) return 'bulb';
  return 'tube';
}

function startStrike(f, delay) {
  const r = f._rng;
  const s = f._seq;
  s.length = 0;
  if (f._kind !== 'tube' || f.broken) {
    if (delay > 0) s.push(delay, f._env);
    f._seqI = 0; f._seqT = 0;
    return;
  }
  // a fluorescent tube catching: blink, ember, blink, ember, (blink,) then it holds and warms up
  if (delay > 0) s.push(delay, f._env);
  s.push(r.range(0.03, 0.05), r.range(0.45, 0.7));
  s.push(r.range(0.07, 0.24), r.range(0.02, 0.06));
  s.push(r.range(0.03, 0.06), r.range(0.6, 0.9));
  s.push(r.range(0.04, 0.17), r.range(0.03, 0.08));
  if (r.chance(0.45)) {
    s.push(r.range(0.03, 0.05), r.range(0.5, 0.85));
    s.push(r.range(0.05, 0.3), r.range(0.03, 0.07));
  }
  s.push(0.001, 0.72);
  f._seqI = 0; f._seqT = 0;
}

function emitTick(f) {
  if (lightClock - f._tickT < 0.11) return;
  if (f._dist > 16) return;
  f._tickT = lightClock;
  tickPayload.fixture = f;
  tickPayload.pos = f.pos;
  tickPayload.level = f.level;
  events.emit('light:tick', tickPayload);
}

/** Advance one fixture's switch envelope + flicker; reports through onLevel when the level changes. */
function updateFixture(f, dt) {
  // ---- on/off envelope
  const tgt = f.on ? 1 : 0;
  if (f._seq.length) {
    if (!f.on) { f._seq.length = 0; }
    else {
      // steps are [duration, level] pairs; the level holds for its duration
      f._seqT += dt;
      f._env = f._seq[f._seqI + 1];
      while (f._seqT >= f._seq[f._seqI]) {
        f._seqT -= f._seq[f._seqI];
        f._seqI += 2;
        if (f._seqI >= f._seq.length) { f._seq.length = 0; f._seqI = 0; break; }
        f._env = f._seq[f._seqI + 1];
        if (f._env > 0.3) emitTick(f);
      }
    }
  }
  if (!f._seq.length && f._env !== tgt) {
    const lambda = f._kind === 'tube' ? (tgt ? 7 : 34) : f._kind === 'bulb' ? (tgt ? 11 : 9.5) : 40;
    f._env = damp(f._env, tgt, lambda, dt);
    if (Math.abs(f._env - tgt) < 0.004) f._env = tgt;
  }

  // ---- flicker
  let mul = 1;
  if (f._env > 0) {
    const r = f._rng;
    if (f.broken) {
      f._brT -= dt;
      if (f._brT <= 0) {
        // phase machine: dead → strobe / glow → …
        const roll = r();
        if (f._brPhase === 0) { f._brPhase = roll < 0.68 ? 1 : 2; }
        else if (f._brPhase === 1) { f._brPhase = roll < 0.6 ? 0 : 2; }
        else { f._brPhase = roll < 0.5 ? 1 : 0; }
        f._brT = f._brPhase === 0 ? r.range(0.5, 4.5) : f._brPhase === 1 ? r.range(0.18, 1.1) : r.range(0.3, 2.2);
        f._brStep = 0;
        if (f._brPhase === 0) f._brMul = 0;
      }
      if (f._brPhase === 1) {
        f._brStep -= dt;
        if (f._brStep <= 0) {
          f._brStep = r.range(0.028, 0.095);
          const up = f._brMul < 0.1;
          f._brMul = up ? r.range(0.35, 1) : 0;
          if (up) emitTick(f);
        }
      } else if (f._brPhase === 2) {
        f._brStep -= dt;
        if (f._brStep <= 0) { f._brStep = r.range(0.04, 0.14); f._brMul = r.range(0.1, 0.34); }
      }
      mul = f._brMul;
    } else {
      let strength = f.flicker;
      if (f._tmpT > 0) {
        f._tmpT -= dt;
        if (f._tmpFl > strength) strength = f._tmpFl;
        if (f._tmpT <= 0) { f._tmpFl = 0; f._flMul = 1; f._flT = 0; }
      }
      if (strength > 0.001) {
        f._flT -= dt;
        if (f._flT <= 0) {
          if (f._flMul < 0.999 && !(strength > 0.5 && r.chance(0.35 * strength))) {
            // recover, then wait for the next dip
            f._flMul = 1;
            f._flT = r.range(0.04, 1.5) / (0.25 + strength * 1.9);
            if (strength > 0.6) emitTick(f);
          } else {
            const s = Math.min(strength, 1.5);
            f._flMul = clamp01(1 - s * r.range(0.3, 1.05));
            f._flT = s > 0.7 && r.chance(0.14) ? r.range(0.18, 0.6) : r.range(0.028, 0.11);
          }
        }
        mul = f._flMul * (1 - 0.035 * Math.min(1, strength) * (0.5 + 0.5 * Math.sin(lightClock * 97 + f._phase)));
      } else {
        f._flMul = 1;
      }
    }
  }

  const level = f._env * mul;
  if (Math.abs(level - f.level) > 0.0015 || (level === 0) !== (f.level === 0)) report(f, level);
}

/** Store a fixture's level and tell its owner; a throwing callback must not take the frame down with it. */
function report(f, level) {
  f.level = level;
  if (!f.onLevel) return;
  try { f.onLevel(level); } catch (err) {
    if (!f._warned) { f._warned = true; console.error('[render] fixture onLevel failed', err); }
  }
}

function snapFixture(f) {
  // far away: no simulation, just hold the target state
  f._seq.length = 0;
  const lvl = f.on ? (f.broken ? 0 : 1) : 0;
  f._env = f.on ? 1 : 0;
  if (lvl !== f.level) report(f, lvl);
}

/**
 * Score every lit fixture against the camera. The best `pool.length` get a real light; the first one that
 * does not sets the horizon, and a fixture's share of brightness (`_hzT`) falls to zero as its score
 * approaches that horizon. So the fixture about to lose its light and the one about to gain it are both
 * already dark at the moment they trade places — nothing pops, however the camera moves.
 */
function rankFixtures() {
  const n = pool.length;
  ranked.length = 0;
  const playerRoom = G.player?.room ?? null;
  for (let i = 0; i < fixtures.length; i++) {
    const f = fixtures[i];
    f._hzT = 0;
    if (!(f.on || f.level > 0.01)) continue;
    const d = f._dist;
    if (d > 60) continue;
    // fixtures behind the camera count as farther away, unless they are right on top of it
    _v.subVectors(f.pos, _camPos);
    const dot = d > 0.001 ? _v.dot(_camDir) / d : 1;
    let eff = d * (1 + 0.8 * (0.5 - 0.5 * dot) * smoothstep(1.5, 5.5, d));
    eff /= clamp(Math.sqrt(f.intensity * 0.6 + 0.4), 0.75, 1.3);
    if (playerRoom !== null && f.room !== null && f.room !== playerRoom) eff *= 1.18;
    if (f.broken) eff *= 1.1;
    f._eff = eff;
    // insert into the short sorted list (best n + 1)
    let j = ranked.length;
    if (j < n + 1) ranked.push(f); else if (eff < ranked[j - 1]._eff) j--; else continue;
    while (j > 0 && ranked[j - 1]._eff > eff) { ranked[j] = ranked[j - 1]; j--; }
    ranked[j] = f;
  }
  const horizon = ranked.length > n ? ranked[n]._eff : Infinity;
  const m = Math.min(n, ranked.length);
  for (let i = 0; i < m; i++) {
    const f = ranked[i];
    f._hzT = horizon === Infinity ? 1 : 1 - smoothstep(horizon * 0.55, horizon, f._eff);
  }
}

function updateLights(dt, realDt) {
  if (!camera) return;
  lightClock += dt;
  camera.getWorldPosition(_camPos);
  camera.getWorldDirection(_camDir);

  // a cut or teleport must not show up as a quarter-second of darkness
  let snap = false;
  if (!hadCamPos || _lastCam.distanceToSquared(_camPos) > 25) snap = true;
  _lastCam.copy(_camPos);
  hadCamPos = true;

  // fixtures: envelopes + flicker
  for (let i = 0; i < fixtures.length; i++) {
    const f = fixtures[i];
    f._dist = f.pos.distanceTo(_camPos);
    if (f._dist > FIXTURE_SLEEP_DIST) snapFixture(f);
    else updateFixture(f, dt);
  }

  rankFixtures();

  // pool: each light follows its fixture's share, rate-limited so even a sudden change (a room switched
  // on, a fast turn) is a ~0.25 s cross-fade: the old fixture fades out, then the new one fades in
  const step = realDt / XFADE;
  let next = 0;
  let energy = 0;
  _ambCol.setRGB(0, 0, 0);
  for (let i = 0; i < pool.length; i++) {
    const p = pool[i];
    let f = p.fixture;
    if (f) {
      if (snap) f._hz = f._hzT;
      else if (f._hz < f._hzT) f._hz = Math.min(f._hzT, f._hz + step);
      else if (f._hz > f._hzT) f._hz = Math.max(f._hzT, f._hz - step);
      if (f._gone || (f._hz <= 0 && f._hzT <= 0)) { f._pool = null; f._hz = 0; p.fixture = f = null; }
    }
    if (!f) {
      while (next < ranked.length && (ranked[next]._hzT <= 0 || ranked[next]._pool)) next++;
      if (next < ranked.length) {
        f = ranked[next];
        p.fixture = f;
        f._pool = p;
        f._hz = snap ? f._hzT : Math.min(f._hzT, step);
      }
    }
    const light = p.light;
    setMask(i, f);
    if (!f) { light.intensity = 0; continue; }
    const e = f.intensity * f.level * f._hz;
    light.position.copy(f.pos);
    light.color.copy(f.color);
    light.distance = f.distance;
    light.intensity = e * LIGHT_UNIT;
    // how much of this light reaches the camera's surroundings (drives the fake bounce)
    const d = f._dist;
    const reach = e * clamp01(1 - d / (f.distance * 1.6)) / (1 + d * d * 0.045);
    energy += reach;
    _ambCol.r += f.color.r * reach; _ambCol.g += f.color.g * reach; _ambCol.b += f.color.b * reach;
  }

  // a torch spills a little light around its beam: enough to hint at what stands just outside it
  for (let i = 0; i < spots.length; i++) {
    const sp = spots[i];
    if (!sp.visible || !(sp.intensity > 0) || !sp.parent || sp.userData.noSpill) continue;   // noSpill: the duo partner's torch (remote.js)
    const spill = FLASHLIGHT_SPILL * (1 - Math.exp(-sp.intensity / 40));
    energy += spill;
    _ambCol.r += sp.color.r * spill; _ambCol.g += sp.color.g * spill; _ambCol.b += sp.color.b * spill;
  }

  // ambient: near zero in the dark, a soft fill when standing in lit space
  bounce = snap ? energy : damp(bounce, energy, 3.5, realDt);
  hemi.intensity = (AMBIENT_BASE + AMBIENT_BOUNCE * LIGHT_UNIT * Math.min(bounce, 2.2)) * ambientMult;
  if (energy > 0.0001) {
    const inv = 1 / energy;
    _col.setRGB(_ambCol.r * inv, _ambCol.g * inv, _ambCol.b * inv);
    const k = clamp01(bounce * 1.5);
    _ambCol.setRGB(lerp(0.49, _col.r, k * 0.7), lerp(0.66, _col.g, k * 0.7), lerp(0.55, _col.b, k * 0.7));
    hemi.color.lerp(_ambCol, snap ? 1 : clamp01(realDt * 3));
    hemi.groundColor.copy(hemi.color).multiplyScalar(0.55);
  }
}

export const lights = {
  /** Every registered fixture (read-only list; use addFixture / removeFixture). */
  fixtures,
  /**
   * fn(roomId, lampPos, out, maxOps) → true when it filled out.box = [minX, minZ, maxX, maxZ] (the room) and
   * out.ops (push up to maxOps [a0, a1, c, ±top, nbMinX, nbMinZ, nbMaxX, nbMaxZ]: an opening on the wall line c, spanning a0..a1
   * along it, light passes below |top| (top > 0 for a wall running along x, < 0 along z), into the room nb). level.js installs it. A fixture with
   * noMask = true is never masked.
   */
  setMaskProvider(fn) { maskProvider = typeof fn === 'function' ? fn : null; },
  /** The pooled THREE.PointLights (debug / tests). */
  pool,

  /**
   * Register a lamp. Returns the fixture object:
   *   pos (Vector3), color (Color), intensity, distance, room, on, level (0..1, after flicker),
   *   flicker (0 none … 1 violent), broken (bool), setOn(bool, {instant, delay}), onLevel(level) callback.
   * Optional `kind`: 'tube' | 'bulb' | 'led' — how it switches on (leveldata's 'panel' | 'lamp' | 'red' |
   * 'surgical' are understood too); guessed from the colour when omitted. `flicker` / `broken` may also be
   * passed here or set on the fixture later.
   */
  addFixture({ pos, color = 0xdfffe8, intensity = 1, distance = 9, room = null, on = true, onLevel = null,
               flicker = 0, broken = false, kind = null } = {}) {
    const c = color && color.isColor ? color.clone() : new THREE.Color(color);
    const seed = (fixtureSeed++ * 2654435761) >>> 0;
    const f = {
      pos: new THREE.Vector3(pos?.x || 0, pos?.y ?? 2.85, pos?.z || 0),
      color: c,
      intensity,
      distance,
      room,
      on: !!on,
      level: 0,
      flicker,
      broken: !!broken,
      onLevel,
      setOn(v, opts) {
        v = !!v;
        const instant = !!opts?.instant;
        if (f._saved !== undefined && !opts?._restore) f._saved = undefined;   // explicit switch beats blackout memory
        if (v === f.on && !instant) return f;
        f.on = v;
        f._seq.length = 0;
        if (instant) f._env = v ? 1 : 0;
        else if (v) startStrike(f, opts?.delay || 0);
        return f;
      },
      // internals
      _kind: lampKind(c, kind),
      _rng: makeRng(seed),
      _phase: (seed % 628) / 100,
      _env: on ? 1 : 0,
      _seq: [], _seqI: 0, _seqT: 0,
      _flMul: 1, _flT: 0, _tmpFl: 0, _tmpT: 0,
      _brPhase: 0, _brT: 0, _brStep: 0, _brMul: 0,
      _tickT: -1,
      _eff: Infinity, _dist: 0, _hz: 0, _hzT: 0, _pool: null, _gone: false,
      _saved: undefined, _warned: false,
    };
    f._brT = f._rng.range(0, 2.5);
    f.level = f.on && !f.broken ? 1 : 0;
    fixtures.push(f);
    if (blackoutOn) { f._saved = f.on; f.on = false; f._env = 0; f.level = 0; }
    report(f, f.level);
    return f;
  },

  removeFixture(f) {
    const i = fixtures.indexOf(f);
    if (i < 0) return;
    fixtures.splice(i, 1);
    f._gone = true;
  },

  /** Switch every fixture of a room. Tubes strike with a short random stagger unless `instant`. */
  setRoom(roomId, on, opts) {
    for (let i = 0; i < fixtures.length; i++) {
      const f = fixtures[i];
      if (f.room !== roomId) continue;
      if (opts?.instant) f.setOn(on, opts);
      else f.setOn(on, on ? { delay: f._rng.range(0, 0.28) } : undefined);
    }
  },

  /** Temporary flicker for a room's lit fixtures, then back to how they were. */
  flickerRoom(roomId, seconds = 1, strength = 1) {
    for (let i = 0; i < fixtures.length; i++) {
      const f = fixtures[i];
      if (roomId !== null && roomId !== undefined && f.room !== roomId) continue;
      f._tmpFl = strength;
      f._tmpT = seconds * f._rng.range(0.85, 1.1);
      f._flT = f._rng.range(0, 0.12);
    }
  },

  /** Power cut: every fixture off (state remembered) / power back with the tubes catching one by one. */
  blackout(on, opts) {
    on = !!on;
    if (on === blackoutOn) return;
    blackoutOn = on;
    for (let i = 0; i < fixtures.length; i++) {
      const f = fixtures[i];
      if (on) {
        const was = f.on;
        f.setOn(false, { instant: !!opts?.instant, _restore: true });
        f._saved = was;
      } else if (f._saved !== undefined) {
        const was = f._saved;
        f._saved = undefined;
        if (was) f.setOn(true, opts?.instant ? { instant: true } : { delay: f._rng.range(0.05, 0.9) });
      }
    }
  },

  /** True while a blackout is in force. */
  get isBlackout() { return blackoutOn; },

  /** Re-evaluate and reassign the pool immediately with no cross-fade (after a cut / teleport). */
  snap() { hadCamPos = false; },

  /** Advance fixtures + pool (render() calls this; exposed for tests). */
  update(dt, realDt = dt) { updateLights(dt, realDt); },
};

/* ------------------------------------------------------------ fades, shake */

/** Animate fx.fade to `value` over `seconds` of REAL time (works while paused). Resolves when done. */
export function fadeTo(value, seconds = 0) {
  value = clamp01(value);
  if (fade.resolve) { const r = fade.resolve; fade.resolve = null; clearTimeout(fade.timer); r(); }
  fade.active = false;
  if (!(seconds > 0) || Math.abs(value - fx.fade) < 0.0005) {
    fx.fade = value;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    fade.active = true;
    fade.from = fx.fade;
    fade.to = value;
    fade.t0 = now();
    fade.dur = seconds * 1000;
    fade.resolve = resolve;
    // safety net: if frames stop (hidden tab) the promise must still settle
    fade.timer = setTimeout(() => finishFade(), seconds * 1000 + 120);
  });
}

function finishFade() {
  if (!fade.active) return;
  fade.active = false;
  fx.fade = fade.to;
  clearTimeout(fade.timer);
  const r = fade.resolve;
  fade.resolve = null;
  if (r) r();
}

function updateFade(t) {
  if (!fade.active) return;
  const k = clamp01((t - fade.t0) / fade.dur);
  fx.fade = lerp(fade.from, fade.to, k * k * (3 - 2 * k));
  if (k >= 1) finishFade();
}

/** Decaying camera-space jitter, applied only while rendering (camera.position is never left changed). */
export function screenShake(amount = 0.5, seconds = 0.4) {
  const left = shake.dur > 0 ? shake.amount * (1 - shake.time / shake.dur) : 0;
  if (amount >= left) {
    shake.amount = amount;
    shake.dur = Math.max(0.01, seconds);
    shake.time = 0;
  }
}

/* --------------------------------------------------------------- utilities */

/**
 * Project a world point to CSS pixels (relative to the canvas, lens distortion included).
 * → { x, y, behind, dist }. When the point is behind the camera x/y are mirrored so an edge-clamped
 * arrow still points the right way. Pass `out` to avoid an allocation.
 */
export function worldToScreen(vec3, out = { x: 0, y: 0, behind: false, dist: 0 }) {
  if (!camera) { out.x = out.y = 0; out.behind = true; out.dist = 0; return out; }
  _v2.copy(vec3).applyMatrix4(camera.matrixWorldInverse);
  out.dist = _v2.length();
  const behind = _v2.z > -camera.near;
  out.behind = behind;
  const e = camera.projectionMatrix.elements;
  const z = behind ? Math.max(camera.near, Math.abs(_v2.z)) : -_v2.z;
  let sx = (e[0] * _v2.x) / z;
  let sy = (e[5] * _v2.y) / z;
  if (behind) { sx = -sx; sy = -sy; }
  // invert the post shader's barrel distortion: source = screen * zoom * (1 + k r²) * norm
  const a = camera.aspect;
  const inv = 1 / Math.sqrt(a * a + 1);
  let px = sx / (lensNorm * lensZoom), py = sy / (lensNorm * lensZoom);
  if (Math.abs(sx) < 3 && Math.abs(sy) < 3) {
    for (let i = 0; i < 4; i++) {
      const qx = px * lensZoom * a * inv, qy = py * lensZoom * inv;
      const s = lensNorm * lensZoom * (1 + lensK * (qx * qx + qy * qy));
      px = sx / s; py = sy / s;
    }
  }
  out.x = (px * 0.5 + 0.5) * cssW;
  out.y = (0.5 - py * 0.5) * cssH;
  return out;
}

/** { fps, drawCalls, triangles, tier, scale } for the debug overlay (same object every call). */
export function stats() {
  return statsOut;
}

/* ------------------------------------------------------------------ render */

function updateDynamicResolution(frameMs, t) {
  // smoothed frame time (time constant ~0.4 s)
  dyn.ms = lerp(dyn.ms, frameMs, 1 - Math.exp(-frameMs / 400));
  statsOut.fps = 1000 / dyn.ms;
  if (dyn.warm > 0) { dyn.warm -= frameMs / 1000; return; }
  if (!dyn.enabled || contextLost) return;
  if (typeof document !== 'undefined' && document.hidden) return;
  if (frameMs > 5 && dyn.ms < dyn.vsync) dyn.vsync = Math.max(6.9, dyn.ms);

  const sec = frameMs / 1000;
  // "fast" has to respect the display: at 60 Hz a frame can never be shorter than 16.7 ms
  const fastBelow = Math.max(13, dyn.vsync * 1.12);
  if (dyn.ms > 24) {
    dyn.fastT = 0;
    dyn.slowT += sec;
    if (dyn.slowT > 2 && dyn.scale > 0.5) {
      // a raise that had to be undone straight away was a mistake: wait longer before trying again
      if (t - dyn.lastRaise < 9000) dyn.raiseWait = Math.min(dyn.raiseWait * 2, 64);
      dyn.scale = Math.max(0.5, Math.round((dyn.scale - 0.1) * 10) / 10);
      dyn.slowT = 0;
      applyTargetSize();
    }
  } else if (dyn.ms < fastBelow) {
    dyn.slowT = 0;
    dyn.fastT += sec;
    if (dyn.fastT > dyn.raiseWait && dyn.scale < 1) {
      dyn.scale = Math.min(1, Math.round((dyn.scale + 0.1) * 10) / 10);
      dyn.fastT = 0;
      dyn.lastRaise = t;
      applyTargetSize();
    }
  } else {
    dyn.slowT = Math.max(0, dyn.slowT - sec * 0.5);
    dyn.fastT = 0;
  }
}

/**
 * Draw one frame. `dt` is the game delta (0 while paused): it drives light flicker and the pulse / flash
 * decay. Grain, fades, cross-fades and dynamic resolution run on real time so the picture stays alive.
 */
export function render(dt) {
  if (!renderer) return;
  const t = now();
  let frameMs = t - lastNow;
  lastNow = t;
  if (!(frameMs >= 0)) frameMs = 16.7;
  const hitch = frameMs > 250;
  const realDt = Math.min(frameMs, 100) / 1000;
  if (typeof dt !== 'number' || !(dt >= 0)) dt = realDt;
  dt = Math.min(dt, 0.1);
  clock += realDt;
  frameCount++;

  if (!hitch && frameCount > 2) updateDynamicResolution(frameMs, t);

  sizeCheckT -= realDt;
  if (sizeCheckT <= 0) {
    sizeCheckT = 0.5;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (w > 0 && h > 0 && (w !== cssW || h !== cssH)) resize();
  }

  // fx housekeeping
  updateFade(t);
  if (fx.pulse > 0) { fx.pulse *= Math.exp(-4 * dt); if (fx.pulse < 0.003) fx.pulse = 0; }
  if (fx.flash > 0) { fx.flash *= Math.exp(-3 * dt); if (fx.flash < 0.003) fx.flash = 0; }

  // lights
  updateLights(dt, realDt);

  // uniforms
  const fear = clamp01(+fx.fear || 0);                 // (a stray NaN from game code must not blank the screen)
  const pulse = clamp01(+fx.pulse || 0);
  const glitch = clamp01(+fx.glitch || 0);
  const blur = clamp01(+fx.blur || 0);
  const fadeV = clamp01(+fx.fade || 0);
  const u = postMaterial.uniforms;
  const ab = Math.max(0, +fx.aberration || 0);
  const ca = tier === 'low' ? 0 : ABERRATION * ab * (1 + 2.6 * fear + 1.2 * pulse * (0.3 + fear)) + blur * 0.006;
  lensK = BARREL * (1 + 0.5 * fear) + blur * 0.03;
  lensNorm = 1 / (1 + lensK + Math.abs(ca));
  lensZoom = (1 - pulse * 0.011 * (0.3 + fear)) * (1 - blur * 0.035);
  u.uLens.value.set(lensK, ca, lensZoom, blur);
  const bright = clamp(+G.settings?.brightness || 1, 0.4, 2.5);
  u.uGrade.value.set(
    BASE_EXPOSURE * Math.max(0, +fx.exposure || 0) * Math.sqrt(bright),
    clamp01((+fx.desaturate || 0) + 0.3 * fear),
    1 / Math.pow(bright, 0.85),
    0.22 + 0.2 * fear,
  );
  u.uFx.value.set(Math.max(0, +fx.grain || 0), Math.max(0, +fx.vignette || 0), fear, pulse);
  u.uOver.value.set(clamp01(+fx.flash || 0), clamp01(+fx.red || 0), glitch, fadeV);
  u.uClock.value.set(clock % 600, Math.floor(clock * 24) % 1024);

  if (contextLost) return;
  spotScanT -= realDt;
  if (shadowsDirty || spotScanT <= 0) { spotScanT = 2; applyShadowSettings(); }

  renderer.info.reset();
  // shadow pass only when a casting light can actually show it (an unlit torch keeps the old map, unused)
  let castNow = false;
  for (let i = 0; i < spots.length; i++) {
    const sp = spots[i];
    if (sp.castShadow && sp.intensity > 0.001 && sp.visible && sp.parent) { castNow = true; break; }
  }
  renderer.shadowMap.needsUpdate = castNow;
  if (fadeV < 0.999) {
    // camera-space shake, undone right after the scene pass
    let shaking = false;
    let ex = 0, ey = 0, ez = 0;
    if (shake.dur > 0) {
      shake.time += realDt;
      const k = 1 - shake.time / shake.dur;
      if (k <= 0) { shake.dur = 0; shake.amount = 0; }
      else {
        const a = shake.amount * k * k;
        const s = clock;
        const rx = a * 0.022 * (Math.sin(s * 71.3) + 0.6 * Math.sin(s * 113.7 + 1.3));
        const ry = a * 0.02 * (Math.sin(s * 63.1 + 2.1) + 0.6 * Math.sin(s * 127.3 + 0.4));
        const rz = a * 0.03 * (Math.sin(s * 47.9 + 4.2) + 0.5 * Math.sin(s * 89.9 + 2.9));
        _savedPos.copy(camera.position);
        ex = camera.rotation.x; ey = camera.rotation.y; ez = camera.rotation.z;
        _v.set(a * 0.018 * Math.sin(s * 57.7 + 1.1), a * 0.022 * Math.sin(s * 83.3 + 3.3), 0).applyQuaternion(camera.quaternion);
        camera.position.add(_v);
        camera.rotation.set(ex + rx, ey + ry, ez + rz);
        shaking = true;
      }
    }
    renderer.setRenderTarget(target);
    for (let i = 0; i < 3 && !targetChecked; i++) { if (!verifyTarget()) renderer.setRenderTarget(target); }
    renderer.render(scene, camera);
    if (shaking) {
      camera.position.copy(_savedPos);
      camera.rotation.set(ex, ey, ez);
    }
  }
  statsOut.drawCalls = renderer.info.render.calls;
  statsOut.triangles = renderer.info.render.triangles;

  renderer.setRenderTarget(null);
  renderer.render(postScene, postCamera);
}
