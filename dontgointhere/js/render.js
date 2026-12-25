// render.js — WebGL renderer, the light in the picture, the lens and the eye.
//
// Picture pipeline (one scene pass, then a few small screen passes):
//   scene (linear HDR, fogged, its own bounce light and haze: see patchChunks)
//     → [medium / high] a blur chain, then one half-size pass: ambient occlusion + the polished floor's mirror
//     → final pass: glow, exposure (the eye adapts), AgX tone curve, colour grade, vignette, a little grain, overlays.
//   Low has no depth texture: the floor still mirrors the ceiling lamps (worked out in the floor material itself) and
//   the dark contact patches are baked (level.js), so it keeps the same light, only without the screen passes.
//
// Lighting: the number of real lights never changes after init (changing it recompiles every shader).
// Fixtures are cheap descriptions of lamps; a fixed pool of PointLights is handed to the fixtures that
// matter most to the camera and cross-faded when it moves on.
//
// Contract API: initRenderer, setQuality, getQuality, resize, render, fx, fadeTo, setFog, lights,
//               screenShake, worldToScreen, stats, setGrade.
// Extras:       warmup()                 precompile the scene's shaders against the real pipeline
//               qualityInfo()            { tier, shadows, shadowSize, poolSize, pixelRatio, scale }
//               setAmbient(mult)         scale the (near-zero) ambient term
//               setDynamicResolution(on, scale?)
//               lights.key(id, { pos | actor, offset, color, intensity, distance, fade }) → { set, off }: a face light that
//                                      always wins a pool slot (two at most; cleared when a night stops)
//               lights.snap()            reassign the pool at once after a cut / teleport (also automatic > 5 m)
//               lights.isBlackout, lights.pool, lights.update(dt)
//               LIGHT_UNIT               candela of a fixture of intensity 1
//               events 'quality' (qualityInfo) and 'light:tick' ({ fixture, pos, level }, object is reused)
//               — a tube striking / strobing near the camera, for audio.
// Shadows: render.js owns the policy. Every SpotLight in G.scene (the flashlight) gets castShadow and its
// map size from the tier; set light.userData.noShadow = true to opt a spot out. No other light may cast.

import { THREE, G, events, clamp, clamp01, lerp, damp, smoothstep, makeRng } from './core.js';
import { probeTexture, updateProbes, probeAt, setSky, forgetSource, PROBE_GLSL } from './probes.js';

/* ------------------------------------------------------------------ tuning */

const TIERS = {
  low:    { pool: 4, ratio: (dpr) => Math.min(dpr, 1) * 0.85, shadows: false, shadowSize: 0,    samples: 0, panels: 4, haze: 1, men: 2 },
  medium: { pool: 6, ratio: (dpr) => Math.min(dpr, 1.5),      shadows: true,  shadowSize: 512,  samples: 2, panels: 8, haze: 3, men: 4 },
  high:   { pool: 8, ratio: (dpr) => Math.min(dpr, 2),        shadows: true,  shadowSize: 1024, samples: 4, panels: 10, haze: 5, men: 4 },
};
const DYN_MIN = 0.5;               // the picture may shrink to this share of the tier's size when frames run late

const FOG_COLOR = 0x040506;
const FOG_DENSITY = 0.045;

/** Candela of a fixture of intensity 1 (a 4-tube ceiling panel seen through this game's exposure). */
export const LIGHT_UNIT = 4.8;
const BASE_EXPOSURE = 1.65;
const AMBIENT_BASE = 0.045;        // hemisphere intensity in total darkness (barely-there silhouettes)
const BARREL = 0.018;              // lens distortion strength at rest (fear and shocks add to it)
const ABERRATION = 0.0045;         // chromatic aberration in a shock (none at rest)
const XFADE = 0.125;               // seconds for a pool light to fade out (and again to fade in on its new fixture)
const FLASH_GAP = 0.36;            // seconds between two flashes of one lamp: never more than three a second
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

/* ------------------------------------------------------- the light in the shaders */
// Everything below is spliced into three's own shader chunks once, before the first material compiles, so every
// lit thing in the game (walls, people, props, blood) shares it and nobody has to use a special material:
//   * a ceiling panel shines DOWN (a cosine lobe), not in all directions: pools of light with dark between them,
//     and a ceiling that is lit by the floor instead of by its own lamps;
//   * bounced light comes from the probe map (probes.js), plus one soft light where the torch beam lands;
//   * the torch is held under a knee, so an apron at 3 m keeps its folds;
//   * torch shadows are sharp where a thing touches the wall and soft further off (the size of a torch lens);
//   * floors (material.defines.DG_FLOOR) mirror the ceiling panels of their own room, blurred by their roughness;
//   * the fog is lit: haze glows under the lamps that are on.
const lampKindV = Array.from({ length: MASK_SLOTS }, () => new THREE.Vector4(0, 0, 0, 0));      // x: 1 = ceiling panel
const torchBounce = [new THREE.Vector4(0, -50, 0, 1), new THREE.Vector4(0, 0, 0, 0)];             // where, how much
const hazeV = [new THREE.Vector4(0.011, 0, 0, 0)];                                                 // x: scattering per metre
const PANELS_MAX = 10;
const panV = Array.from({ length: PANELS_MAX }, () => new THREE.Vector4(0, 0, 0.1, 0.1));         // x, z, half sizes
const panC = Array.from({ length: PANELS_MAX }, () => new THREE.Vector4(0, 0, 0, 0));             // radiance
const panB = Array.from({ length: PANELS_MAX }, () => new THREE.Vector4(1, 1, 0, 0));             // its room
let panelSlots = 0;
// whoever stands on a polished floor stands between it and the lamps behind them: the nearest few cut the reflections
const MEN_MAX = 4;
const men = Array.from({ length: MEN_MAX }, () => new THREE.Vector4(0, 0, 0, 0));                  // x, z, half width, height

function patchChunks(n, info) {
  const SC = THREE.ShaderChunk, SL = THREE.ShaderLib;
  if (!SC || !SL || SC.__dgMask) return;
  const call = 'getPointLightInfo( pointLight, geometryPosition, directLight );';
  if (!SC.lights_fragment_begin || !SC.lights_fragment_begin.includes(call) || !SC.lights_pars_begin) { console.warn('[render] unknown three.js build: plain lighting'); return; }
  n = Math.max(1, Math.min(MASK_SLOTS, n | 0));
  SC.__dgMask = true;
  maskSlots = n;
  const no = n * MASK_OPS, np = panelSlots = Math.min(PANELS_MAX, info.panels), hz = info.haze;

  SC.lights_pars_begin += PROBE_GLSL + `
uniform vec4 dgTB[ 2 ];
vec3 dgIndirect( const in vec3 P, const in vec3 N ) {
	vec4 t = dgProbeAt( P.xz + N.xz * 0.35 );
	vec3 e = t.rgb * mix( 0.8 - 0.2 * N.y, max( 0.0, 0.32 + 0.68 * N.y ), t.a );
	vec3 L = dgTB[ 0 ].xyz - P;
	float d2 = dot( L, L ), w = max( 0.0, 1.0 - d2 * dgTB[ 0 ].w );
	return e + dgTB[ 1 ].rgb * w * w * max( 0.0, 0.35 + 0.65 * dot( N, L ) * inversesqrt( d2 + 1e-3 ) ) / ( d2 + 0.55 );
}
// by distance alone, so the beam keeps its shape: held at arm's length or at 3 m, hot spot and spill stay five to one
#if NUM_SPOT_LIGHTS > 0
float dgKnee( const in SpotLight s, const in vec3 P ) {
	return 1.0 / ( 1.0 + 0.55 * max( s.color.r, max( s.color.g, s.color.b ) ) * getDistanceAttenuation( length( s.position - P ), s.distance, s.decay ) );
}
#endif
#if NUM_POINT_LIGHTS > 0
uniform vec4 dgLBox[ ${n} ];
uniform vec4 dgLOps[ ${no} ];
uniform vec4 dgLNb[ ${no} ];
uniform vec4 dgLKind[ ${n} ];
float dgLightMask( const in PointLight pl, const in vec3 F, const in mat3 iv ) {
	int li = int( floor( ( pl.decay - 2.0 ) * 1024.0 + 0.5 ) ) - 1;
	if ( li < 0 || li >= ${n} ) return 1.0;
	vec3 L = cameraPosition + iv * pl.position;
	vec3 D = F - L;
	float m = 1.0;
	if ( dgLKind[ li ].x > 0.5 ) {
		float c = - D.y * inversesqrt( dot( D, D ) + 1e-4 );
		m = 0.02 + 1.3 * smoothstep( -0.16, 1.0, c );
	}
	vec4 b = dgLBox[ li ];
	if ( b.z <= b.x ) return m;
	if ( F.x >= b.x && F.x <= b.z && F.z >= b.y && F.z <= b.w ) return m;
	vec2 d = D.xz;
	float tx = d.x > 1e-5 ? ( b.z - L.x ) / d.x : d.x < -1e-5 ? ( b.x - L.x ) / d.x : 1e9;
	float tz = d.y > 1e-5 ? ( b.w - L.z ) / d.y : d.y < -1e-5 ? ( b.y - L.z ) / d.y : 1e9;
	vec3 E = L + D * clamp( min( tx, tz ), 0.0, 1.0 );
	float s = 0.0;
	for ( int k = 0; k < ${MASK_OPS}; k ++ ) {
		vec4 o = dgLOps[ li * ${MASK_OPS} + k ];
		if ( o.w == 0.0 ) continue;
		vec4 nb = dgLNb[ li * ${MASK_OPS} + k ];
		float al = o.w > 0.0 ? E.x : E.z, pp = o.w > 0.0 ? E.z : E.x;
		// through this opening, and the lit point is in the room on the other side of it (a panel is not a point:
		// the edge of the light it throws through a doorway is as soft as the doorway is far from what it falls on)
		if ( al >= o.x - 0.3 && al <= o.y + 0.3 && abs( pp - o.z ) < 0.2 &&
			F.x >= nb.x && F.x <= nb.z && F.z >= nb.y && F.z <= nb.w ) {
			float soft = 0.02 + 0.09 * length( F.xz - E.xz );
			s = max( s, smoothstep( o.x - soft, o.x + soft, al ) * ( 1.0 - smoothstep( o.y - soft, o.y + soft, al ) ) *
				( 1.0 - smoothstep( abs( o.w ) - soft, abs( o.w ) + soft * 0.4, E.y ) ) );
		}
	}
	return m * s;
}
#endif
#ifdef DG_FLOOR
uniform vec4 dgPan[ ${np} ];
uniform vec4 dgPanC[ ${np} ];
uniform vec4 dgPanB[ ${np} ];
uniform vec4 dgMen[ ${info.men} ];
vec3 dgMirror( const in vec3 P, const in vec3 V, const in vec3 N, const in float rough ) {
	vec3 R = reflect( - V, N );
	if ( R.y < 0.015 ) return vec3( 0.0 );
	float t = ( 2.78 - P.y ) / R.y;
	vec2 h = P.xz + R.xz * t;
	vec2 dv = normalize( V.xz + vec2( 1e-4, 0.0 ) );
	float g = clamp( rough * 0.46, 0.2, 0.36 ), wd = 0.09 + t * g * g * 0.8, lg = ( 0.16 + wd * 1.5 ) / clamp( V.y * 1.35, 0.11, 1.0 );
	vec3 sum = vec3( 0.0 );
	for ( int i = 0; i < ${np}; i ++ ) {
		vec4 b = dgPanB[ i ];
		if ( P.x < b.x || P.x > b.z || P.z < b.y || P.z > b.w ) continue;
		vec4 q = dgPan[ i ];
		vec2 o = h - q.xy;
		float ha = abs( dv.x ) * q.z + abs( dv.y ) * q.w, hp = abs( dv.y ) * q.z + abs( dv.x ) * q.w;
		// worn polish: the lamp is drawn out towards you into a streak with no end to it, and is soft at the sides
		float e = max( 0.0, abs( dot( o, dv ) ) - ha * 0.45 ) / lg, a = min( 1.0, 1.15 * ha / lg ) / ( 1.0 + e * e * ( 1.0 + 0.6 * e * e ) );
		float c = ( 1.0 - smoothstep( hp * 0.55 - wd, hp + wd * 1.25, abs( dot( o, vec2( - dv.y, dv.x ) ) ) ) ) * min( 1.0, hp / wd );
		sum += dgPanC[ i ].rgb * a * c;
	}
	if ( sum.r + sum.g + sum.b > 0.001 ) for ( int i = 0; i < ${info.men}; i ++ ) {
		vec4 m = dgMen[ i ];
		if ( m.z <= 0.0 ) continue;
		vec2 d = m.xy - P.xz;
		float k = max( 0.0, dot( d, R.xz ) / max( dot( R.xz, R.xz ), 1e-4 ) ), so = 0.05 + 0.07 * k;
		sum *= 1.0 - 0.94 * ( 1.0 - smoothstep( m.z - so, m.z + so, length( d - R.xz * k ) ) ) * ( 1.0 - smoothstep( m.w - so, m.w + so, P.y + R.y * k ) );
	}
	float f = 1.0 - clamp( V.y, 0.0, 1.0 );
	return sum * ( 0.05 + 0.95 * f * f * f * f * f ) * ( 1.25 - g );
}
#endif
`;
  let L = SC.lights_fragment_begin;
  L = L.replace('IncidentLight directLight;', `IncidentLight directLight;
mat3 dgIV = transpose( mat3( viewMatrix ) );
vec3 dgF = cameraPosition + dgIV * geometryPosition;
vec3 dgN = dgIV * geometryNormal;`);
  L = L.replace(call, call + '\n\t\tif ( directLight.visible ) directLight.color *= dgLightMask( pointLight, dgF, dgIV );');
  // a floor mirrors the panel itself (below), so the highlight of the point standing in for it goes
  const re = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
  L = L.replace(re, `#ifdef DG_FLOOR
		dgSpec = reflectedLight.directSpecular;
		#endif
		if ( dot( directLight.color, vec3( 1.0 ) ) > 1e-4 ) { ` + re + ` }
		#ifdef DG_FLOOR
		reflectedLight.directSpecular = dgSpec;
		#endif`);
  L = L.replace('PointLight pointLight;', 'PointLight pointLight;\n\t#ifdef DG_FLOOR\n\tvec3 dgSpec;\n\t#endif');
  const at = L.indexOf('SpotLight spotLight;');
  if (at > 0) L = L.slice(0, at) + L.slice(at).replace(re, 'directLight.color *= dgKnee( spotLight, geometryPosition ) * vec3( 0.97, 1.0, 1.14 );\n\t\tif ( dot( directLight.color, vec3( 1.0 ) ) > 1e-4 ) { ' + re + ' }');
  L = L.replace('vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );', 'vec3 irradiance = getAmbientLightIrradiance( ambientLightColor ) + dgIndirect( dgF, dgN );');
  SC.lights_fragment_begin = L;
  SC.lights_fragment_end += `
#ifdef DG_FLOOR
	{
		vec3 dgGN = normalize( dgIV * nonPerturbedNormal );
		vec3 dgV = normalize( cameraPosition - dgF );
		reflectedLight.directSpecular += dgMirror( dgF, dgV, normalize( mix( dgGN, dgN, 0.16 * clamp( dgV.y * 1.6, 0.03, 1.0 ) ) ), material.roughness );
	}
#endif
`;

  // the haze: light scattered towards the eye along the way, read off the probe map
  SC.fog_pars_vertex = '#ifdef USE_FOG\n\tvarying float vFogDepth;\n\tvarying vec3 dgVP;\n#endif\n';
  SC.fog_vertex = '#ifdef USE_FOG\n\tvFogDepth = - mvPosition.z;\n\tdgVP = mvPosition.xyz;\n#endif\n';
  SC.fog_pars_fragment = SC.fog_pars_fragment + `
#ifdef USE_FOG
varying vec3 dgVP;
uniform vec4 dgHaze[ 1 ];
${PROBE_GLSL}
vec3 dgScatter() {
	float len = length( dgVP );
	vec3 rd = transpose( mat3( viewMatrix ) ) * dgVP * min( 1.0, 20.0 / max( len, 0.01 ) );
	len = min( len, 20.0 );
	float j = ${hz > 1 ? 'fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) )' : '0.5'};
	vec3 acc = vec3( 0.0 );
	for ( int i = 0; i < ${hz}; i ++ ) {
		float k = ( float( i ) + j ) * ${(1 / hz).toFixed(5)};
		vec3 p = cameraPosition + rd * k;
		acc += dgAirAt( p.xz ) * ( 0.45 + 0.45 * clamp( p.y, 0.0, 2.8 ) );
	}
	return acc * ( len * dgHaze[ 0 ].x * ${(1 / hz).toFixed(5)} );
}
#endif
`;
  SC.fog_fragment = SC.fog_fragment.replace('gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );', 'gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor ) + dgScatter();');

  // torch shadows: how far the thing stands off the wall decides how soft its edge is (a 6 cm lens)
  const pcf = SC.shadowmap_pars_fragment;
  const p0 = pcf.indexOf('#if defined( SHADOWMAP_TYPE_PCF )'), p1 = pcf.indexOf('#elif defined( SHADOWMAP_TYPE_PCF_SOFT )', p0);
  if (p0 > 0 && p1 > p0) {
    const taps = tier === 'high' ? 12 : 8;
    SC.shadowmap_pars_fragment = pcf.slice(0, p0) + `#if defined( SHADOWMAP_TYPE_PCF )
			float dgA = 6.2831853 * fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
			float dgZr = 1.1 / ( 11.0 - shadowCoord.z * 10.9 ), dgZb = 0.0, dgNb = 0.0;
			for ( int i = 0; i < 5; i ++ ) {
				float r = sqrt( ( float( i ) + 0.5 ) / 5.0 ) * 0.02, a = dgA + float( i ) * 2.39996;
				float z = unpackRGBAToDepth( texture2D( shadowMap, shadowCoord.xy + vec2( cos( a ), sin( a ) ) * r ) );
				if ( z < shadowCoord.z ) { dgZb += 1.1 / ( 11.0 - z * 10.9 ); dgNb += 1.0; }
			}
			dgZb = dgNb > 0.0 ? dgZb / dgNb : dgZr;
			float dgR = 1.3 / shadowMapSize.x + min( 0.03, 0.045 * ( dgZr - dgZb ) / max( dgZb, 0.2 ) / ( 1.37 * dgZr ) );
			shadow = 0.0;
			for ( int i = 0; i < ${taps}; i ++ ) {
				float r = sqrt( ( float( i ) + 0.5 ) / ${taps}.0 ) * dgR, a = dgA + float( i ) * 2.39996;
				shadow += texture2DCompare( shadowMap, shadowCoord.xy + vec2( cos( a ), sin( a ) ) * r, shadowCoord.z );
			}
			shadow *= ${(1 / taps).toFixed(6)};
		` + pcf.slice(p1);
  }

  for (const k in SL) {
    const u = SL[k] && SL[k].uniforms;
    if (!u) continue;
    // UniformsUtils.clone() slices arrays, so every material shares these very objects: writing them updates all
    if (u.fogColor || u.pointLights) u.dgProbe = { value: [probeTexture] };
    if (u.fogColor) u.dgHaze = { value: hazeV.slice() };
    if (!u.pointLights) continue;
    u.dgTB = { value: torchBounce.slice() };
    u.dgLBox = { value: maskBox.slice(0, n) };
    u.dgLOps = { value: maskOps.slice(0, no) };
    u.dgLNb = { value: maskNb.slice(0, no) };
    u.dgLKind = { value: lampKindV.slice(0, n) };
    u.dgPan = { value: panV.slice(0, np) };
    u.dgPanC = { value: panC.slice(0, np) };
    u.dgPanB = { value: panB.slice(0, np) };
    u.dgMen = { value: men.slice(0, info.men) };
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
  lampKindV[i].x = f && f._kind === 'tube' ? 1 : 0;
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
  desaturate: 0,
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
let post = null;            // the small passes between the scene and the screen (buildPost)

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
let noDepth = false;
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
const shock = { fear: 0, k: 0 };
let snapped = false;        // the camera cut this frame: grade and eye follow at once

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _camPos = new THREE.Vector3();
const _camDir = new THREE.Vector3();
const _savedPos = new THREE.Vector3();
const _col = new THREE.Color();
const _size = new THREE.Vector2();

/* ------------------------------------------------------------ post shader */

const SCREEN_VERT = /* glsl */`
in vec3 position;
out vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

// Halving blur (5 taps); the first step also tames single hot pixels so lamps do not sparkle.
const DOWN_FRAG = /* glsl */`
precision highp float;
uniform sampler2D tSrc;
uniform vec4 uStep;    // xy half a source texel   z 1 = first step
in vec2 vUv;
out vec4 outColor;
vec4 tap(vec2 o) {
  vec4 c = max(texture(tSrc, vUv + o * uStep.xy), vec4(0.0));
  float w = uStep.z > 0.5 ? 1.0 / (1.0 + max(c.r, max(c.g, c.b))) : 1.0;
  return vec4(min(c.rgb, vec3(24.0)) * w, w);
}
void main() {
  vec4 s = tap(vec2(0.0)) * 4.0 + tap(vec2(-1.0, -1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0, 1.0));
  outColor = vec4(s.rgb / max(s.a, 1e-4), 1.0);
}`;

// Doubling blur (8 taps), added on top of the sharper level it is drawn into.
const UP_FRAG = /* glsl */`
precision highp float;
uniform sampler2D tSrc;
uniform vec4 uStep;    // xy half a source texel   z gain
in vec2 vUv;
out vec4 outColor;
void main() {
  vec2 h = uStep.xy;
  vec3 s = texture(tSrc, vUv + vec2(-h.x * 2.0, 0.0)).rgb + texture(tSrc, vUv + vec2(h.x * 2.0, 0.0)).rgb +
           texture(tSrc, vUv + vec2(0.0, h.y * 2.0)).rgb + texture(tSrc, vUv + vec2(0.0, -h.y * 2.0)).rgb;
  s += 2.0 * (texture(tSrc, vUv + vec2(-h.x, h.y)).rgb + texture(tSrc, vUv + h).rgb +
              texture(tSrc, vUv + vec2(h.x, -h.y)).rgb + texture(tSrc, vUv - h).rgb);
  outColor = vec4(s * uStep.z / 12.0, 1.0);
}`;

// Half-size pass off the depth buffer: rgb = what the polished floor mirrors, a = how open each spot is to the
// light around it (ambient occlusion). The floor is the plane y = 0, so its mirror is exact in direction; only what
// is on the screen can be mirrored (ceiling lamps, on or off the screen, are done in the floor material).
const SPACE_FRAG = /* glsl */`
precision highp float;
precision highp sampler2D;
uniform sampler2D tDepth;
uniform sampler2D tD1;
uniform sampler2D tD2;
uniform sampler2D tD3;
uniform vec4 uProj;    // proj[0][0], proj[1][1], near, far
uniform vec4 uTexel;   // xy one depth texel   z ao strength   w mirror strength
uniform mat4 uCamW;    // camera → world
in vec2 vUv;
out vec4 outColor;
float lin(float d) { return 2.0 * uProj.z * uProj.w / (uProj.w + uProj.z - (d * 2.0 - 1.0) * (uProj.w - uProj.z)); }
float zAt(vec2 uv) { return lin(texture(tDepth, uv).r); }
vec3 posAt(vec2 uv) { float z = zAt(uv); return vec3((uv * 2.0 - 1.0) / uProj.xy * z, -z); }
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), f.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + 1.0), f.x), f.y);
}
void main() {
  vec3 c = posAt(vUv);
  vec2 e = uTexel.xy * 1.5;
  vec3 l = posAt(vUv - vec2(e.x, 0.0)), r = posAt(vUv + vec2(e.x, 0.0)), b = posAt(vUv - vec2(0.0, e.y)), t = posAt(vUv + vec2(0.0, e.y));
  vec3 dx = abs(l.z - c.z) < abs(r.z - c.z) ? c - l : r - c;
  vec3 dy = abs(b.z - c.z) < abs(t.z - c.z) ? c - b : t - c;
  vec3 n = normalize(cross(dx, dy));
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float z = -c.z;

  // ---- occlusion: spiral taps inside 0.5 m
  float occ = 0.0;
  if (z < 26.0) {
    float R = 0.5, px = min(0.5 * R * uProj.y / z, 0.22);
    vec2 asp = vec2(uTexel.x / uTexel.y, 1.0);
    for (int i = 0; i < AO_TAPS; i++) {
      float k = (float(i) + 0.3 + 0.7 * ign) / float(AO_TAPS), a = float(i) * 2.39996 + ign * 6.2831853;
      vec3 v = posAt(vUv + vec2(cos(a), sin(a)) * asp * k * px) - c;
      float vv = dot(v, v), vn = dot(v, n) - 0.012 - 0.0012 * z;
      float f = max(0.0, 1.0 - vv / (R * R));
      occ += f * max(0.0, vn) * inversesqrt(vv + 0.0006);
    }
    occ = clamp(occ / float(AO_TAPS) * uTexel.z, 0.0, 1.0) * (1.0 - smoothstep(16.0, 26.0, z));
  }
  float open = 1.0 - occ * occ * 0.35 - occ * 0.65;

  // ---- the floor's mirror
  vec3 refl = vec3(0.0);
  vec3 wp = (uCamW * vec4(c, 1.0)).xyz, wn = mat3(uCamW) * n;
  if (uTexel.w > 0.0 && abs(wp.y) < 0.02 + 0.002 * z && wn.y > 0.86 && z < 24.0) {
    vec3 up = transpose(mat3(uCamW)) * vec3(0.0, 1.0, 0.0);
    vec3 v = normalize(c), rd = reflect(v, up);
    float cosv = max(0.0, -dot(v, up));
    // mopped lino: polished lanes and dull ones
    float gloss = 0.45 + 0.75 * noise(wp.xz * vec2(0.55, 1.7)) * (0.6 + 0.4 * noise(wp.xz * 7.0));
    float t0 = 0.0, hit = -1.0, len = min(9.0, 1.2 + z * 1.1);
    vec2 huv = vec2(0.0);
    for (int i = 0; i < SSR_STEPS; i++) {
      float q = (float(i) + 0.35 + ign) / float(SSR_STEPS), tt = len * q * q + 0.03;
      vec3 p = c + rd * tt;
      if (p.z > -0.05) break;
      vec2 uv = p.xy * uProj.xy / -p.z * 0.5 + 0.5;
      if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) break;
      float d = -p.z - zAt(uv);
      if (d > 0.0) {
        float thick = 0.12 + (tt - t0) * 1.6;
        if (d < thick) {
          float a = t0, bb = tt;
          for (int j = 0; j < 4; j++) {
            float m = 0.5 * (a + bb);
            vec3 pm = c + rd * m;
            vec2 um = pm.xy * uProj.xy / -pm.z * 0.5 + 0.5;
            if (-pm.z - zAt(um) > 0.0) { bb = m; huv = um; } else a = m;
          }
          hit = bb;
          if (huv == vec2(0.0)) huv = uv;
          break;
        }
      }
      t0 = tt;
    }
    if (hit > 0.0) {
      float hy = (uCamW * vec4(c + rd * hit, 1.0)).y;
      vec2 ed = smoothstep(vec2(0.0), vec2(0.09), min(huv, 1.0 - huv));
      float w = ed.x * ed.y * (1.0 - smoothstep(2.62, 2.74, hy)) * (1.0 - smoothstep(len * 0.6, len, hit)) * (1.0 - smoothstep(14.0, 24.0, z));
      float blurK = clamp(hit * 0.55 / (0.4 + z * 0.12), 0.0, 2.0);
      vec3 s1 = texture(tD1, huv).rgb, s2 = texture(tD2, huv).rgb, s3 = texture(tD3, huv).rgb;
      vec3 sc = blurK < 1.0 ? mix(s1, s2, blurK) : mix(s2, s3, blurK - 1.0);
      float f = 1.0 - cosv, F = (0.045 + 0.95 * f * f * f * f * f) * gloss * uTexel.w;
      refl = min(sc, vec3(6.0)) * w * min(F, 0.75);
      open *= 1.0 - w * min(0.6, F * 1.2) * 0.8;       // what stands in the way of a mirrored lamp hides it
    }
  }
  outColor = vec4(refl, open);
}`;

const POST_FRAG = /* glsl */`
precision highp float;
precision highp sampler2D;

uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform sampler2D tSpace;
uniform vec4 uRes;     // x,y output px   z aspect   w grain cell (px)
uniform vec4 uLens;    // x barrel k   y chromatic aberration   z zoom   w blur
uniform vec4 uGrade;   // x exposure   y saturation   z display gamma   w contrast
uniform vec4 uFx;      // x grain   y vignette   z fear   w pulse
uniform vec4 uOver;    // x flash   y red   z glitch   w fade
uniform vec3 uShade;   // tint of the darks
uniform vec3 uLightT;  // tint of the lights
uniform float uBloomN; // 1 / the glow chain's own gain
uniform vec4 uGlow;    // x glow share   y on   zw one half-size texel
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

// AgX (Troy Sobotka's curve, Benjamin Wrensch's polynomial fit, MIT): colours keep their hue as they get bright and
// roll off to white slowly, like film. Returns display-encoded values.
vec3 agx(vec3 c) {
  c = mat3(0.842479062253094, 0.0423282422610123, 0.0423756549057051,
           0.0784335999999992, 0.878468636469772, 0.0784336,
           0.0792237451477643, 0.0791661274605434, 0.879142973793104) * max(c, vec3(1e-6));
  vec3 x = clamp((log2(max(c, vec3(1e-7))) + 12.47393) / 16.5, 0.0, 1.0);
  vec3 x2 = x * x, x4 = x2 * x2;
  x = 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
  return x;
}
vec3 agxOut(vec3 x) {
  return clamp(mat3(1.19687900512017, -0.0528968517574562, -0.0529716355144438,
              -0.0980208811401368, 1.15190312990417, -0.0980434501171241,
              -0.0990297440797205, -0.0989611768448433, 1.15107367264116) * x, 0.0, 1.0);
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

  // ---- lens: a trace of barrel distortion; colour fringes and swim only in a shock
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
  vec3 col = texture(tScene, uvG).rgb;
#ifndef LOW
  if (ca > 0.0003) {
    vec2 uvR = p * ((1.0 + (k + ca) * r2) * norm) * 0.5 + 0.5;
    vec2 uvB = p * ((1.0 + (k - ca) * r2) * norm) * 0.5 + 0.5;
    col.r = texture(tScene, uvR).r;
    col.b = texture(tScene, uvB).b;
  }
  if (uGlow.y > 0.5) {
    vec4 s = texture(tSpace, uvG + uGlow.zw * vec2(-0.5, 0.75)) + texture(tSpace, uvG + uGlow.zw * vec2(0.75, 0.5)) +
             texture(tSpace, uvG + uGlow.zw * vec2(0.5, -0.75)) + texture(tSpace, uvG + uGlow.zw * vec2(-0.75, -0.5));
    s *= 0.25;
    float lum = max(col.r, max(col.g, col.b));
    col = col * mix(s.a, 1.0, smoothstep(0.7, 2.4, lum)) + s.rgb;
  }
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
  // ---- glow: light spilling in the eye and in the damp air round the lamps
  col = mix(col, texture(tBloom, uvG).rgb * uBloomN, uGlow.x);

  // ---- exposure, tone curve
  col = agx(col * uGrade.x);
  // the look: contrast round the middle, tinted darks and lights, saturation (all before the curve's outset)
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = pow(max(col, vec3(0.0)) * 1.1, vec3(uGrade.w));
  col *= mix(uShade, uLightT, smoothstep(0.02, 0.6, l));
  l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = max(vec3(0.0), mix(vec3(l), col, uGrade.y));
  col = agxOut(col);
  // the curve and the contrast above push warm colours toward orange: skin (and a little less, wool and wood) comes back
  // to what the lamp would give it. Blood (no more green than blue) and everything green or blue is left alone.
  float hiC = max(col.r, max(col.g, col.b)), loC = min(col.r, min(col.g, col.b)), sat = (hiC - loC) / max(hiC, 1e-3);
  float hueY = (col.g - col.b) / max(col.r - col.b, 1e-3), warm = step(col.g, col.r) * step(col.b, col.g) * smoothstep(0.06, 0.24, hueY);
  col = mix(vec3(hiC), col, 1.0 - warm * mix(0.62, 0.28, smoothstep(0.40, 0.62, hueY)) * max(0.0, sat - 0.28) / max(sat, 1e-3));
  col = pow(col, vec3(uGrade.z));

  // ---- vignette (tightens with fear, thumps with the heartbeat)
  vec2 vq = (vUv * 2.0 - 1.0) * vec2(mix(1.0, aspect, 0.55), 1.0);
  vq *= inversesqrt(mix(1.0, aspect, 0.55) * mix(1.0, aspect, 0.55) + 1.0);
  float vr = length(vq);
  float breathe = 0.5 + 0.5 * sin(uClock.x * 1.9);
  float inner = 0.5 - 0.3 * fear - 0.06 * pulse;
  float outer = 1.22 - 0.22 * fear - 0.05 * fear * breathe;
  float vamt = clamp(uFx.y * (0.4 + 0.26 * fear + 0.28 * pulse * (0.35 + fear)), 0.0, 1.0);
  float vig = smoothstep(inner, outer, vr);
  col *= 1.0 - vamt * vig * (0.75 + 0.25 * vig);
  col.r += pulse * fear * vig * 0.03;

  // ---- a little grain (24 fps, the same in light and shade; a shock doubles it for a moment)
  vec2 gp = floor(gl_FragCoord.xy / uRes.w);
  vec2 go = vec2(hash11(uClock.y * 1.37 + 0.11), hash11(uClock.y * 2.11 + 7.3)) * 517.0;
  float n1 = hash12(gp + go);
  float n2 = hash12(gp * 1.31 + go.yx + 19.19);
  float gamt = uFx.x * 0.021;
  col += (n1 + n2 - 1.0) * gamt;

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
  col = mix(col, vec3(0.96, 0.98, 1.0), clamp(uOver.x, 0.0, 1.0));
  col += (n1 - 0.5) / 255.0;                       // dither against banding in the dark
  col *= 1.0 - clamp(uOver.w, 0.0, 1.0);
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

/* -------------------------------------------------- the small passes */

function rt(w, h, name) {
  const t = new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), {
    type: targetType, format: THREE.RGBAFormat, colorSpace: THREE.LinearSRGBColorSpace,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, depthBuffer: false, stencilBuffer: false,
  });
  t.texture.name = name;
  return t;
}
function screenMat(frag, uniforms, extra) {
  return new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: SCREEN_VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...extra });
}
/** Buffers and materials for the passes between the scene and the screen. Rebuilt never; resized with the picture. */
function buildPost(tri) {
  post = {
    low: tier === 'low',
    d: [1, 2, 3, 4].map((i) => rt(4, 4, 'blur' + i)),
    space: rt(4, 4, 'space'),
    down: screenMat(DOWN_FRAG, { tSrc: { value: null }, uStep: { value: new THREE.Vector4() } }),
    up: screenMat(UP_FRAG, { tSrc: { value: null }, uStep: { value: new THREE.Vector4() } }, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation }),
    see: screenMat(SPACE_FRAG, {
      tDepth: { value: null }, tD1: { value: null }, tD2: { value: null }, tD3: { value: null },
      uProj: { value: new THREE.Vector4() }, uTexel: { value: new THREE.Vector4() }, uCamW: { value: new THREE.Matrix4() },
    }, { defines: { AO_TAPS: tier === 'high' ? 12 : 8, SSR_STEPS: tier === 'high' ? 22 : 14 } }),
    scene: new THREE.Scene(), quad: null, w: 0, h: 0,
  };
  post.quad = new THREE.Mesh(tri, post.down);
  post.quad.frustumCulled = false;
  post.scene.add(post.quad);
}
function sizePost() {
  if (!post) return;
  const w = target.width, h = target.height;
  if (post.w === w && post.h === h && post.low === (tier === 'low')) return;
  post.w = w; post.h = h; post.low = tier === 'low';
  for (let i = 0; i < 4; i++) {
    const off = post.low && (i === 0 || i === 3), s = 2 << i;       // phones: quarter and eighth size only
    post.d[i].setSize(off ? 1 : Math.max(1, Math.round(w / s)), off ? 1 : Math.max(1, Math.round(h / s)));
  }
  post.space.setSize(post.low ? 1 : Math.max(1, w >> 1), post.low ? 1 : Math.max(1, h >> 1));
}
function pass(material, out) {
  post.quad.material = material;
  renderer.setRenderTarget(out);
  renderer.render(post.scene, postCamera);
}
/** Blur chain, occlusion and mirror, glow. Leaves the results where the final pass looks for them. */
function runPost() {
  const d = post.d, dn = post.down.uniforms, up = post.up.uniforms, low = post.low;
  let src = target;
  for (let i = low ? 1 : 0; i < (low ? 3 : 4); i++) {
    dn.tSrc.value = src.texture;
    // a quarter-size step straight from the full picture needs its taps further apart
    const k = low && i === 1 ? 1 : 0.5;
    dn.uStep.value.set(k / src.width * (low && i === 1 ? 1 : 1), k / src.height, src === target ? 1 : 0, 0);
    pass(post.down, d[i]);
    src = d[i];
  }
  if (!low && target.depthTexture) {
    const u = post.see.uniforms, e = camera.projectionMatrix.elements;
    u.tDepth.value = target.depthTexture;
    u.tD1.value = d[0].texture; u.tD2.value = d[1].texture; u.tD3.value = d[2].texture;
    u.uProj.value.set(e[0], e[5], camera.near, camera.far);
    u.uTexel.value.set(1 / target.width, 1 / target.height, 2.6, 1);
    u.uCamW.value.copy(camera.matrixWorld);
    pass(post.see, post.space);
  }
  // back up: each level added to the sharper one
  for (let i = low ? 2 : 3; i > 1; i--) {
    up.tSrc.value = d[i].texture;
    up.uStep.value.set(0.5 / d[i].width, 0.5 / d[i].height, 0.8, 0);
    pass(post.up, d[i - 1]);
  }
}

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
  renderer.shadowMap.type = THREE.PCFShadowMap;        // on every tier: its body is ours (patchChunks), and a change would recompile
  renderer.shadowMap.autoUpdate = false;               // render() asks for the shadow pass only while the torch is lit
  renderer.setClearColor(0x000000, 1);

  scene = new THREE.Scene();
  scene.background = new THREE.Color(FOG_COLOR);
  scene.fog = new THREE.FogExp2(FOG_COLOR, FOG_DENSITY);

  // What is left when every lamp is off: barely-there silhouettes. The light of a lit room comes from the probe
  // map (probes.js), spot by spot, not from here.
  hemi = new THREE.HemisphereLight(0x9fb4d0, 0x4c5560, AMBIENT_BASE);
  hemi.name = 'ambient';
  scene.add(hemi);
  scene.userData.hemi = hemi;

  camera = new THREE.PerspectiveCamera(68, 16 / 9, 0.05, 90);
  camera.rotation.order = 'YXZ';
  camera.name = 'camera';
  scene.add(camera);

  // Things that only appear later (a face, a hand, a contact patch) hang one of each in here before the menu
  // shows, so warmup() compiles their shaders with everything else. Never drawn.
  G.warmupSet = new THREE.Group();
  G.warmupSet.name = 'warmupSet';
  G.warmupSet.visible = false;
  scene.add(G.warmupSet);
  // shafts, door glows and thin shadows made by the nights (plain additive or dark planes, one- and two-sided)
  {
    const g = new THREE.PlaneGeometry(0.01, 0.01);
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(12), 3));
    for (const vertexColors of [false, true]) for (const side of [THREE.FrontSide, THREE.DoubleSide]) {
      G.warmupSet.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0, vertexColors, side, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })));
    }
  }

  tier = resolveTier(G.settings?.quality);
  dyn.scale = startScale();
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
    vertexShader: SCREEN_VERT,
    fragmentShader: POST_FRAG,
    uniforms: {
      tScene: { value: target.texture },
      uRes: { value: new THREE.Vector4(1, 1, 1, 1) },
      uLens: { value: new THREE.Vector4(BARREL, ABERRATION, 1, 0) },
      tBloom: { value: null },
      tSpace: { value: null },
      uBloomN: { value: 1 },
      uShade: { value: new THREE.Vector3(1, 1, 1) },
      uLightT: { value: new THREE.Vector3(1, 1, 1) },
      uGlow: { value: new THREE.Vector4(0.06, 0, 0, 0) },
      uGrade: { value: new THREE.Vector4(1, 1, 1, 1) },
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

  buildPost(tri);
  patchChunks(TIERS[poolTier].pool, TIERS[poolTier]);
  patchSpotMap();
  buildPool(TIERS[poolTier].pool);
  buildKeys();
  events.on('night:stop', () => { clearKeys(); setGrade(null); });
  events.on('night:start', clearKeys);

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
  if (target.depthTexture) noDepth = true;             // no occlusion and mirror passes on this machine
  else if (target.samples > 0) noMsaa = true;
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
  if (tier !== 'low' && !noDepth) {
    rt.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    rt.depthTexture.minFilter = rt.depthTexture.magFilter = THREE.NearestFilter;
  }
  return rt;
}

/* ---------------------------------------------------------------- quality */

function applyTier() {
  tierInfo = TIERS[tier];
  statsOut.tier = tier;
  shadowsDirty = true;

  const samples = sampleCount();
  if (target.samples !== samples || !!target.depthTexture !== (tier !== 'low' && !noDepth)) {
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
  sizePost();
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

// a small phone starts with a smaller picture and is given more when it proves quick enough
const startScale = () => (tier === 'low' && typeof navigator !== 'undefined' && (navigator.deviceMemory <= 3 || navigator.hardwareConcurrency <= 4) ? 0.8 : 1);
/** 'low' | 'medium' | 'high'. Changes resolution, shadows and post taps; the light pool keeps its init size. */
export function setQuality(next) {
  if (!TIERS[next]) { console.warn('[render] unknown quality tier', next); return; }
  tier = next;
  if (!renderer) return;
  dyn.scale = startScale();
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
  sizePost();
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
 * What throws a shadow is drawn once more with programs of its own, and compile() above knows nothing of them: the first
 * torch and the first emote (its lamp on the floor) used to stop the picture. One of each kind of caster is compiled here
 * with the material the shadow pass will make for it (three.js getDepthMaterial): no fog, into a render target.
 */
const DEPTH_SIDE = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide };
function warmShadows() {
  if (!tierInfo.shadows) return;
  const kinds = new Map(), fog = scene.fog;
  scene.traverse((o) => {
    if (!o.isMesh || !o.castShadow) return;
    for (const m of [].concat(o.material)) {
      const side = m.shadowSide ?? DEPTH_SIDE[m.side], cut = m.alphaTest > 0, k = [o.isBatchedMesh, o.isInstancedMesh, o.isSkinnedMesh, side, !!m.map, cut, !!m.alphaMap].join();
      if (!kinds.has(k)) kinds.set(k, [o, { depthPacking: THREE.RGBADepthPacking, side, map: m.map, alphaMap: m.alphaMap, alphaTest: cut ? m.alphaTest : 0 }]);
    }
  });
  try {
    scene.fog = null;
    for (const [o, p] of kinds.values()) {
      const own = o.material;
      o.material = new THREE.MeshDepthMaterial(p);
      try { renderer.compile({ traverse: (f) => f(o), traverseVisible() {} }, camera, scene); } finally { o.material = own; }
    }
  } finally { scene.fog = fog; }
}

/** Some drivers finish a program only when something is drawn with it. What asked for it (userData.draw) is in one picture that nobody sees. */
function warmDraw() {
  const set = G.warmupSet, hid = [];
  if (!set || !set.children.some((o) => o.userData.draw)) return;
  for (const o of set.children) if (o.visible && !o.userData.draw) { o.visible = false; hid.push(o); }
  try { renderer.setRenderTarget(target); renderer.render(scene, camera); } finally { for (const o of hid) o.visible = true; }
}

/**
 * Compile every material in the scene against the real pipeline so the first visible frame does not hitch.
 * Call after the level is built (while the screen is still black). Resolves when done.
 */
let warmupAsked = false;
export async function warmup() {
  if (!renderer || contextLost) return;
  if (shadowsDirty) applyShadowSettings();
  renderer.setRenderTarget(target);
  if (!warmupAsked) { warmupAsked = true; events.emit('warmup', { set: G.warmupSet }); }       // (cast.js and props2.js hang in what a night will bring out later)
  if (G.warmupSet) { G.warmupSet.visible = true; G.warmupSet.updateMatrixWorld(true); }
  try {
    if (renderer.compileAsync && renderer.extensions.has('KHR_parallel_shader_compile')) await renderer.compileAsync(scene, camera);
    else renderer.compile(scene, camera);
    warmShadows();
    warmDraw();
  } catch (err) {
    if (G.debug) console.warn('[render] warmup', err);
  }
  if (G.warmupSet) G.warmupSet.visible = false;
  renderer.setRenderTarget(null);
  dyn.warm = Math.max(dyn.warm, 2);
}

/**
 * three.js throws a shader program away with the last material that used it, and compiles it again when the next
 * prop of that kind turns up: a hitch in the middle of a scene. There are only about ninety, so each is kept once built.
 */
let kept = null, keptN = 0;
function keepPrograms() {
  const list = renderer.info.programs;
  if (!list || (list === kept && list.length === keptN)) return;
  if (list !== kept) { kept = list; keptN = 0; }           // (a restored context starts a new list)
  for (; keptN < list.length && keptN < 150; keptN++) list[keptN].usedTimes++;
  keptN = list.length;
}

/** While the picture is black between scenes, compile what the new scene brought (no hitch when it is first seen). */
let blackT = 0, blackN = 0;
function warmInTheDark(dt) {
  if (!(fx.fade > 0.98)) { blackT = 0; blackN = 0; return; }
  blackT += dt;
  if (blackN > 1 || blackT < (blackN ? 0.9 : 0.1)) return;
  blackN++;
  try { renderer.setRenderTarget(target); renderer.compile(scene, camera); } catch (err) { if (G.debug) console.warn('[render] warm', err); }
  renderer.setRenderTarget(null);
  dyn.warm = Math.max(dyn.warm, 0.5);
}

/* ------------------------------------------------------------- light pool */

const pool = [];            // { light, fixture }
const fixtures = [];
const ranked = [];          // scratch: the best pool.length + 1 fixtures this tick
let blackoutOn = false;
let lightClock = 0;         // game seconds as seen by the lights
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

  let level = f._env * mul;
  if (f._pulse && sway.k < 1) level *= sway.k;
  // photosensitivity: lamps may dip as they like, but a room flashes up at most about three times a second (lamps
  // that come up within the same blink count as one flash)
  if (level > f.level + 0.16) {
    const since = lightClock - (roomFlash.get(f.room) ?? -9);
    if (since > 0.05 && since < FLASH_GAP) level = f.level;
    else if (since >= FLASH_GAP) roomFlash.set(f.room, lightClock);
  }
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
  for (let i = 0; i < keys.length; i++) {              // a face light never competes: it is there or it is not
    const f = keys[i];
    f._hzT = 0;
    if (f.on || f.level > 0.01) { f._eff = 0; f._hzT = 1; ranked.push(f); }
  }
  const nk = ranked.length;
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
    while (j > nk && ranked[j - 1]._eff > eff) { ranked[j] = ranked[j - 1]; j--; }
    ranked[j] = f;
  }
  const horizon = ranked.length > n ? ranked[n]._eff : Infinity;
  const m = Math.min(n, ranked.length);
  for (let i = nk; i < m; i++) {
    const f = ranked[i];
    f._hzT = horizon === Infinity ? 1 : 1 - smoothstep(horizon * 0.55, horizon, f._eff);
  }
}

/* a room whose lamps keep time with a dance (CONTRACT9 8.4): they dip and come back, never above what they are */
const sway = { room: null, every: 1, depth: 0, t0: 0, k: 1, beat: null, at: -9, asked: -9, lamps: [] };
/** A lamp somebody else has in hand (it switches, flickers, was set anew, or a scene has a light of its own): not ours. */
const untouched = (f) => f.on && f._env >= 1 && !f._seq.length && !(f._tmpT > 0) && !f.broken && !(f.flicker > 0.001) && f.intensity === f._pulse;
function endPulse() { for (const f of sway.lamps) f._pulse = 0; sway.lamps.length = 0; sway.room = null; sway.k = 1; }
function stepPulse() {
  const t = performance.now() / 1000, p = sway;
  if (t - p.asked > 0.3 || blackoutOn || keys.some((f) => f.on) || (G.settings && G.settings.reduceFlashes) || !p.lamps.every(untouched)) { endPulse(); return; }
  const n = Math.floor((t - p.t0) / p.every);
  if (n !== p.beat) { if (t - p.at < 0.4) { p.k = 1; return; } p.beat = n; p.at = t; }
  const u = clamp01((t - p.t0 - n * p.every) / 0.18);
  p.k = 1 - p.depth * Math.min(1, u * 5, (1 - u) * 2.5);
}

function updateLights(dt, realDt) {
  if (!camera) return;
  lightClock += dt;
  camera.getWorldPosition(_camPos);
  camera.getWorldDirection(_camDir);

  // a cut or teleport must not show up as a quarter-second of darkness
  let snap = false;
  if (!hadCamPos || _lastCam.distanceToSquared(_camPos) > 25) snap = true;
  snapped = snap;
  _lastCam.copy(_camPos);
  hadCamPos = true;

  if (sway.room !== null) stepPulse();
  // fixtures: envelopes + flicker
  for (let i = 0; i < fixtures.length; i++) {
    const f = fixtures[i];
    f._dist = f.pos.distanceTo(_camPos);
    if (f._dist > FIXTURE_SLEEP_DIST) snapFixture(f);
    else updateFixture(f, dt);
  }

  updateKeys(realDt);
  for (let i = 0; i < keys.length; i++) keys[i]._dist = keys[i].pos.distanceTo(_camPos);
  rankFixtures();

  // pool: each light follows its fixture's share, rate-limited so even a sudden change (a room switched
  // on, a fast turn) is a ~0.25 s cross-fade: the old fixture fades out, then the new one fades in
  const step = realDt / XFADE;
  let next = 0;
  let energy = 0;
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
    // how much of this light reaches the camera's surroundings (the eye adapts to it)
    const d = f._dist;
    const reach = e * clamp01(1 - d / (f.distance * 1.6)) / (1 + d * d * 0.045);
    energy += reach;
  }

  energy = updateTorches(realDt, snap) + energy;
  updateMen();
  updatePanels();
  if (Math.abs(skyT) > 0) { skyT = Math.max(0, skyT - realDt); setSky(skyT > 0 ? skyPeak * Math.min(1, skyT / 0.16) : 0); }
  updateProbes(fixtures, snap);

  hemi.intensity = AMBIENT_BASE * ambientMult * LIGHT_UNIT * (1 + 0.8 * clamp01(1 - eyeLight * 2.5));      // a blackout is dark, never a black screen: you must find the door on a phone in daylight
  updateEye(realDt, snap, energy);
}

/* ---- the torch: what it throws back into the room, and a limit on how fast it may blink ---- */

const torchLim = { peak: 0, shown: 1, up: -1 };
const _tDir = new THREE.Vector3();
const _tHit = new THREE.Vector3();
let torchK = 0;                      // how much torch light the eye sees around it (adaptation)
function updateTorches(dt, snap) {
  let sp = null;
  for (let i = 0; i < spots.length; i++) if (!spots[i].userData.noSpill) { sp = spots[i]; break; }
  if (!sp || !sp.visible || !(sp.intensity > 0) || !sp.parent) {
    torchBounce[1].multiplyScalar(snap ? 0 : Math.exp(-14 * dt));
    torchK = 0;
    return 0;
  }
  // blink limiter (see FLASH_GAP): the hand's own wobble and the wall dimming are slow and pass untouched
  const L = torchLim;
  L.peak = Math.max(L.peak * Math.exp(-dt / 6), sp.intensity);
  let v = sp.intensity / L.peak;
  if (v > L.shown + 0.25) { if (lightClock - L.up < FLASH_GAP) v = L.shown; else L.up = lightClock; }
  L.shown = v;
  sp.intensity = L.peak * v;

  _tDir.subVectors(sp.target.position, sp.position).normalize();
  let d = 11, wall = null;
  if (_tDir.y < -1e-3) d = Math.min(d, (0.0 - sp.position.y) / _tDir.y);
  else if (_tDir.y > 1e-3) d = Math.min(d, (2.8 - sp.position.y) / _tDir.y);
  try { const h = G.world?.raycast?.(sp.position, _tDir, d, { ignore: null }); if (h && h.dist < d) { d = h.dist; wall = h; } } catch { /* no world yet */ }
  const back = Math.min(0.45, d * 0.35);
  _tHit.copy(sp.position).addScaledVector(_tDir, Math.max(0, d - back));
  const B = torchBounce;
  const k = snap ? 1 : 1 - Math.exp(-16 * dt);
  B[0].x += (_tHit.x - B[0].x) * k; B[0].y += (_tHit.y - B[0].y) * k; B[0].z += (_tHit.z - B[0].z) * k;
  B[0].w = 1 / 49;                                   // it reaches 7 m
  // light on the patch = I * solid angle; about half comes back, into a hemisphere, in the colour of what it hit:
  // cream paint above the rail, green below it, grey lino
  const y = sp.position.y + _tDir.y * d, power = sp.intensity / (1 + 0.55 * sp.intensity / Math.max(0.1, d * d)) * 0.36 * 0.5 / Math.PI * (d > 9 ? 0.4 : 1);     // (under the same knee as the beam)
  const r = wall && y < 1.05 ? 0.55 : 0.95, g = wall && y < 1.05 ? 0.8 : 0.9, b = wall && y < 1.05 ? 0.62 : 0.72;
  B[1].x += (power * sp.color.r * r - B[1].x) * k; B[1].y += (power * sp.color.g * g - B[1].y) * k; B[1].z += (power * sp.color.b * b - B[1].z) * k;
  torchK = clamp01(sp.intensity / 90);
  return 0.5 * torchK;
}

/* ---- the ceiling panels a floor can mirror: the nearest lit ones ---- */

const panPick = [];
let feet = null, feetT = 0;
/** Where people stand: read off the patches people.js lays under every body (each 0.8 m across), nearest first. */
function updateMen() {
  if ((!feet || !feet.parent) && --feetT <= 0) { feetT = 60; feet = scene.getObjectByName('contacts') || null; }
  for (let i = 0; i < MEN_MAX; i++) men[i].set(0, 0, 0, 0);
  if (!feet || !feet.isInstancedMesh) return;
  const a = feet.instanceMatrix.array;
  let n = 0;
  for (let i = 0; i < feet.count; i++) {
    const o = i * 16;
    if (Math.abs(Math.hypot(a[o], a[o + 2]) - 0.8) > 0.01 || Math.abs(Math.hypot(a[o + 8], a[o + 10]) - 0.8) > 0.01) continue;
    const x = a[o + 12], z = a[o + 14], d = Math.hypot(x - _camPos.x, z - _camPos.z);
    let j = n < MEN_MAX ? n++ : MEN_MAX - 1;
    if (men[j].z > 0 && Math.hypot(men[j].x - _camPos.x, men[j].y - _camPos.z) <= d) continue;
    while (j > 0 && Math.hypot(men[j - 1].x - _camPos.x, men[j - 1].y - _camPos.z) > d) { men[j].copy(men[j - 1]); j--; }
    men[j].set(x, z, 0.23, 1.7);
  }
}
function updatePanels() {
  if (!panelSlots) return;
  panPick.length = 0;
  for (let i = 0; i < fixtures.length; i++) {
    const f = fixtures[i];
    if (!f.panel || f.level < 0.004 || f._dist > 45) continue;
    // the room you stand in first, then what is ahead; a lamp behind you mirrors in nothing you can see
    const q = f.panel.box, own = _camPos.x > q[0] && _camPos.x < q[2] && _camPos.z > q[1] && _camPos.z < q[3];
    const ahead = (f.pos.x - _camPos.x) * _camDir.x + (f.pos.z - _camPos.z) * _camDir.z;
    f._pd = f._dist + (own ? 0 : 12) + (ahead < -1.5 ? 30 : 0);
    let j = panPick.length;
    if (j < panelSlots) panPick.push(f); else if (f._pd < panPick[j - 1]._pd) j--; else continue;
    while (j > 0 && panPick[j - 1]._pd > f._pd) { panPick[j] = panPick[j - 1]; j--; }
    panPick[j] = f;
  }
  for (let i = 0; i < panelSlots; i++) {
    const f = panPick[i];
    if (!f) { panC[i].set(0, 0, 0, 0); panB[i].set(1, 1, 0, 0); continue; }
    const q = f.panel;                                  // { hx, hz, box: [x0, z0, x1, z1] } (level.js)
    const e = 4.4 * f.level * Math.pow(Math.max(0, f.intensity), 0.7);
    panV[i].set(f.pos.x, f.pos.z, q.hx, q.hz);
    panC[i].set(f.color.r * e, f.color.g * e, f.color.b * e, 0);
    panB[i].set(q.box[0], q.box[1], q.box[2], q.box[3]);
  }
}

/* ---- the eye: opens in the dark (slowly), closes in the light (quickly) ---- */

let eye = 1, skyT = 0, skyPeak = 0, eyeLight = 0;
const _pr = { r: 0, g: 0, b: 0 };
function updateEye(dt, snap, energy) {
  // what it looks at counts more than what it stands in
  let l = 0;
  for (let i = 0; i < 3; i++) {
    const q = i * 2.4;
    probeAt(_camPos.x + _camDir.x * q, _camPos.z + _camDir.z * q, _pr);
    l += (0.3 * _pr.r + 0.6 * _pr.g + 0.1 * _pr.b) / 3;
  }
  eyeLight = l * 1.6 + energy * 0.2 + torchK * 0.12;
  const want = clamp(Math.pow(0.6 / (eyeLight + 0.12), 0.38), 0.9, 1.8);
  if (snap || !(eye > 0)) eye = want;
  else eye = damp(eye, want, want > eye ? 0.55 : 2.6, dt);
}
/** Lightning: the windows light the rooms behind them (the flash itself is main.js's). */
export function lightningThroughWindows(k = 1) { skyPeak = clamp01(k); skyT = 0.2; }

/* ---- colour: which film is in the camera tonight ---- */

// sh / hi: tint of the darks and the lights.  sat, con: saturation, contrast.  haze: scattering per metre.  ex: exposure.
// Green lives in the lamps (leveldata.js), never in here.
const GRADES = {
  menu:   { sh: [0.96, 0.98, 1.1], hi: [1.05, 0.985, 0.96], sat: 1.1, con: 1.42, haze: 0.0016, ex: 1.0 },
  n1:     { sh: [0.98, 0.985, 1.06], hi: [1.035, 0.995, 0.965], sat: 1.06,  con: 1.38, haze: 0.0009, ex: 1.08 },   // Monday: a hospital, nearly friendly
  n2:     { sh: [0.97, 0.985, 1.08], hi: [1.03, 0.995, 0.965], sat: 1.04, con: 1.4, haze: 0.0012, ex: 1.04 },
  n3:     { sh: [0.9, 0.99, 1.1],  hi: [1.0, 1.0, 0.97],  sat: 0.98, con: 1.43, haze: 0.0015, ex: 1.0 },    // colder
  n4:     { sh: [0.9, 0.98, 1.12], hi: [1.02, 0.99, 0.95], sat: 0.9, con: 1.48, haze: 0.0018, ex: 0.98 },  // the colour goes
  n5:     { sh: [0.86, 0.96, 1.14], hi: [1.05, 0.99, 0.92], sat: 0.88, con: 1.44, haze: 0.0023, ex: 1.42 },
  room9:  { sh: [0.98, 0.98, 1.04], hi: [1.0, 1.0, 1.0], sat: 0.98, con: 1.42, haze: 0.0027, ex: 0.86 },
  clinic: { sh: [0.95, 1.0, 1.06], hi: [0.99, 1.0, 1.01], sat: 1.0, con: 1.4, haze: 0.0007, ex: 1.1 },   // tile and steel
  base:   { sh: [0.92, 0.98, 1.1], hi: [1.05, 1.0, 0.9],  sat: 1.0, con: 1.46, haze: 0.0030, ex: 1.25 },   // under the building
  f:      { sh: [1.0, 1.0, 1.05],  hi: [1.05, 1.0, 0.93], sat: 1.0, con: 1.25, haze: 0.0084,  ex: 1.1 },    // Bed 9: milk
};
const CLINIC = { treatment_room: 1, bathroom: 1, sluice: 1, mortuary: 1, kitchen: 1 };
const grade = { sh: [1, 1, 1], hi: [1, 1, 1], sat: 1, con: 1.2, haze: 0.01, ex: 1 };
let gradeForced = null, gradeCut = true;
/** Hold one colour grade ('menu' 'n1'…'n5' 'room9' 'clinic' 'base' 'f', or your own { sh, hi, sat, con, haze, ex }); null: back to night and room. */
export function setGrade(name = null, { cut = false } = {}) {
  gradeForced = name && typeof name === 'object' ? { ...GRADES.n1, ...name } : GRADES[name] ? GRADES[name] : null;
  if (cut) gradeCut = true;
}
function gradeWanted() {
  if (gradeForced) return gradeForced;
  if (G.state === 'menu' || G.state === 'boot') return GRADES.menu;
  if (G.state === 'ending') return GRADES.f;
  const room = G.level?.cameraRoom;
  if (room === 'side_room_9') return GRADES.room9;
  if (_camPos.x > 90 && room !== 'mortuary') return GRADES.base;
  if (room && CLINIC[room]) return GRADES.clinic;
  return GRADES['n' + clamp(G.night | 0, 1, 5)];
}
function updateGrade(dt, snap) {
  const w = gradeWanted(), k = snap || gradeCut ? 1 : 1 - Math.exp(-1.6 * dt);
  gradeCut = false;
  for (let i = 0; i < 3; i++) { grade.sh[i] += (w.sh[i] - grade.sh[i]) * k; grade.hi[i] += (w.hi[i] - grade.hi[i]) * k; }
  grade.sat += (w.sat - grade.sat) * k; grade.con += (w.con - grade.con) * k;
  grade.haze += (w.haze - grade.haze) * k; grade.ex += (w.ex - grade.ex) * k;
  hazeV[0].x = grade.haze;
}

/* ---- face lights (lights.key) ---- */

const roomFlash = new Map();          // room → when it last flashed up (lightClock)
const keys = [];                     // two fixtures made at boot; they are only ever switched, moved and tinted
function buildKeys() {
  for (let i = 0; i < 2; i++) {
    const f = makeFixture({ pos: { x: 0, y: -40, z: 0 }, color: 0xffffff, intensity: 0, distance: 4, on: false, kind: 'bulb' });
    f.isKey = true; f.noMask = true; f.id = null;           // (a face half in a doorway must not be cut in two by the room's edge)
     f.follow = null; f.off3 = new THREE.Vector3(); f.gain = 0; f.gainT = 0; f.rate = 2.5; f.want = 0;
    keys.push(f);
  }
}
function placeKey(f) {
  const a = f.follow;
  if (a) {
    const p = a.isVector3 ? a : a.pos || a.position || a;
    const y = a.isVector3 || !a.pos ? (p.y || 0) : (p.y || 0) + 1.55;       // an actor: their face
    f.pos.set(p.x + f.off3.x, y + f.off3.y, p.z + f.off3.z);
  }
}
function setKey(f, o) {
  if (o.color !== undefined) f.color.set(o.color);
  if (o.distance !== undefined) f.distance = o.distance;
  if (o.intensity !== undefined) f.want = o.intensity;
  if (o.offset) { const q = o.offset; if (Array.isArray(q)) f.off3.set(q[0] || 0, q[1] || 0, q[2] || 0); else f.off3.set(q.x || 0, q.y || 0, q.z || 0); }
  if (o.actor !== undefined || o.pos !== undefined) {
    let a = o.actor !== undefined ? o.actor : o.pos;
    if (typeof a === 'string') a = G.actors?.get?.(a) || G.level?.anchor?.(a)?.pos || null;
    if (Array.isArray(a)) a = new THREE.Vector3(a[0], a[1], a[2]);
    f.follow = a;
  }
  placeKey(f);
}
function updateKeys(dt) {
  for (let i = 0; i < keys.length; i++) {
    const f = keys[i];
    if (!f.on && f.gain <= 0) continue;
    const d = f.rate * dt;
    f.gain = f.gain < f.gainT ? Math.min(f.gainT, f.gain + d) : Math.max(f.gainT, f.gain - d);
    f.intensity = f.want * f.gain * f.gain * (3 - 2 * f.gain);
    f.level = f.gain > 0 ? 1 : 0;
    placeKey(f);
    if (f.gain <= 0 && f.gainT <= 0) { f.on = false; f.id = null; f.follow = null; }
  }
}
function clearKeys() { for (const f of keys) { f.on = false; f.id = null; f.follow = null; f.gain = f.gainT = 0; f.level = 0; f.intensity = 0; } }

function makeFixture({ pos, color = 0xdfffe8, intensity = 1, distance = 9, room = null, on = true, onLevel = null,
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
    _saved: undefined, _warned: false, _pulse: 0,
  };
  return f;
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
  addFixture(o) {
    const f = makeFixture(o);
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
    forgetSource(f);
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

  /**
   * The lamps of a room dip by `depth` for 0.18 s every `every` seconds, on the beat that began at t0 (performance.now() / 1000).
   * Only what is on and steady; `start` once, then ask again on every frame: it ends by itself 0.3 s after the last call. → false
   * when it may not be, or not any more: power cut, a scene's own light, "Reduce flashes", or somebody else has switched or set one of these lamps meanwhile.
   */
  pulseRoom(room, every, depth, t0, start = false) {
    const p = sway, t = performance.now() / 1000;
    if (p.room !== room || start) {
      endPulse();
      if (!start || room == null) return false;
      for (const f of fixtures) if (f.room === room) { f._pulse = f.intensity; if (f.intensity > 0 && untouched(f)) p.lamps.push(f); else f._pulse = 0; }
      p.room = room; p.beat = null; p.asked = t; stepPulse();
      if (p.room === null || !p.lamps.length) { endPulse(); return false; }
    }
    p.every = Math.max(0.4, every); p.depth = clamp01(depth); p.t0 = t0; p.asked = t;
    return true;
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

  /**
   * A light for a face: key('n4_promise', { actor: 'gideon', offset: [-0.6, 0.1, 0.5], color: 0xffd9a8, intensity: 0.5,
   * distance: 3.5, fade: 0.4 }) → { set(o), off(fade) }. It takes one of the pool's lights, so the light count stays as
   * it is. Same id again: the same light, changed. At most two at once (the older one gives way).
   */
  key(id, o = {}) {
    let f = keys.find((q) => q.on && q.id === id) || keys.find((q) => !q.on) || keys[0];
    if (!f) return { set() {}, off() {} };
    if (f.id !== id) { f.gain = 0; f.follow = null; f.off3.set(0, 0, 0); f.want = 0.5; f.distance = 4; f.color.set(0xffffff); }
    if (f !== keys[keys.length - 1]) { keys.splice(keys.indexOf(f), 1); keys.push(f); }
    f.id = id; f.on = true; f.gainT = 1;
    const fade = o.fade ?? 0.4;
    f.rate = fade > 0 ? 1 / fade : 1000;
    setKey(f, o);
    f.room = G.level?.roomAt?.(f.pos.x, f.pos.z) ?? null;
    return {
      set(p = {}) { if (f.id === id) setKey(f, p); return this; },
      off(t = 0.4) { if (f.id !== id) return; f.gainT = 0; f.rate = t > 0 ? 1 / t : 1000; },
    };
  },
  clearKeys,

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

/** { fps, drawCalls, triangles, tier, scale, programs, texMB, eye } for the debug overlay (same object every call). */
let auditT = -1e9;
export function stats() {
  if (clock - auditT > 2) { auditT = clock; statsOut.texMB = audit().texMB; }      // what the scene's pictures take on the GPU
  statsOut.programs = renderer?.info.programs?.length || 0;
  statsOut.eye = +eye.toFixed(2);
  return statsOut;
}
/** A slow look through the scene (tests, not every frame): { lights, programs, textures, texMB, targetsMB }. */
export function audit(list) {
  const seen = new Set();
  let L = 0, px = 0;
  const add = (t) => {
    if (!t || !t.isTexture || seen.has(t.source.uuid) || !renderer.properties.get(t).__webglTexture) return;      // (only what is on the GPU)
    seen.add(t.source.uuid);
    const im = t.image;
    if (!im || !im.width) return;
    const n = im.width * im.height * (t.generateMipmaps ? 1.33 : 1);
    px += n;
    if (list) list.push([+(n * 4 / 1048576).toFixed(2), im.width + 'x' + im.height, t.name || String(im.src || '').split('/').pop()]);
  };
  const uni = (u) => { for (const k in u) { const v = u[k] && u[k].value; if (v && v.isTexture) add(v); else if (Array.isArray(v)) v.forEach(add); } };
  scene.traverse((o) => {
    if (o.isLight) { L++; if (o.map) add(o.map); }
    for (const m of [].concat(o.material || [])) { for (const k in m) add(m[k]); uni(renderer.properties.get(m).uniforms); }
  });
  let rtpx = target.width * target.height * (8 + 4) * (1 + (target.samples || 0));
  for (const t of [...post.d, post.space]) rtpx += t.width * t.height * 8;
  return { lights: L, programs: renderer.info.programs.length, textures: renderer.info.memory.textures, seen: seen.size, texMB: +(px * 4 / 1048576).toFixed(1), targetsMB: +(rtpx / 1048576).toFixed(1) };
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
    const bad = dyn.ms > 38;                 // far too slow: get there in two or three big steps, not in ten seconds
    if (dyn.slowT > (bad ? 0.9 : 2) && dyn.scale > DYN_MIN) {
      // a raise that had to be undone straight away was a mistake: wait longer before trying again
      if (t - dyn.lastRaise < 9000) dyn.raiseWait = Math.min(dyn.raiseWait * 2, 64);
      dyn.scale = Math.max(DYN_MIN, Math.round((dyn.scale - (bad ? 0.2 : 0.1)) * 10) / 10);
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
  warmInTheDark(realDt);

  // uniforms
  const fear = clamp01(+fx.fear || 0);                 // (a stray NaN from game code must not blank the screen)
  const pulse = clamp01(+fx.pulse || 0);
  const glitch = clamp01(+fx.glitch || 0);
  const blur = clamp01(+fx.blur || 0);
  const fadeV = clamp01(+fx.fade || 0);
  const u = postMaterial.uniforms;
  const ab = Math.max(0, +fx.aberration || 0);
  updateGrade(realDt, snapped);
  // a shock: fear that has just jumped, a heartbeat thump, a glitch. The lens shows it for a few seconds, then settles
  shock.fear = damp(shock.fear, fear, fear > shock.fear ? 0.6 : 3, realDt);
  shock.k = Math.max(shock.k - realDt / 3.5, clamp01((fear - shock.fear) * 2.2), glitch, pulse * fear);
  const sk = clamp01(shock.k);
  const ca = tier === 'low' ? 0 : ABERRATION * ab * (1.6 * sk) + blur * 0.006;
  lensK = BARREL * (1 + 1.6 * sk) + blur * 0.03;
  lensNorm = 1 / (1 + lensK + Math.abs(ca));
  lensZoom = (1 - pulse * 0.011 * (0.3 + fear)) * (1 - blur * 0.035);
  u.uLens.value.set(lensK, ca, lensZoom, blur);
  const bright = clamp(+G.settings?.brightness || 1, 0.4, 2.5);
  const phone = tier === 'low' ? 1.12 : 1;                // small screens are looked at in lit rooms
  u.uGrade.value.set(
    BASE_EXPOSURE * eye * grade.ex * phone * Math.max(0, +fx.exposure || 0) * Math.sqrt(bright),
    Math.max(0, grade.sat * (1 - clamp01((+fx.desaturate || 0) + 0.22 * fear))),
    1 / Math.pow(bright, 0.85),
    grade.con + 0.12 * fear,
  );
  u.uShade.value.fromArray(grade.sh);
  u.uLightT.value.fromArray(grade.hi);
  const small = tier === 'low';
  u.uGlow.value.set(small ? 0.09 : 0.1, !small && target.depthTexture ? 1 : 0, 1 / post.space.width, 1 / post.space.height);
  u.uBloomN.value = small ? 1 / 1.8 : 1 / 2.44;
  u.tBloom.value = post.d[1].texture;
  u.tSpace.value = post.space.texture;
  u.uFx.value.set(Math.max(0, +fx.grain || 0) * (1 + sk), Math.max(0, +fx.vignette || 0), fear, pulse);
  u.uOver.value.set(clamp01(+fx.flash || 0), clamp01(+fx.red || 0), glitch, fadeV);
  u.uClock.value.set(clock % 600, Math.floor(clock * 24) % 1024);

  if (contextLost) return;
  spotScanT -= realDt;
  if (shadowsDirty || spotScanT <= 0) { spotScanT = 2; applyShadowSettings(); }

  keepPrograms();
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
  if (fadeV < 0.999) runPost();

  renderer.setRenderTarget(null);
  renderer.render(postScene, postCamera);
}
