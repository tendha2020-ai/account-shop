// surfaces.js — the scanned side of the material library: photographed colour, relief and gloss for walls, floors,
// ceilings, doors, cloth, wood, steel and paint. Used only by textures.js (nobody else imports it).
//
// How it fits together
//   * textures.js builds its painted canvases as before. fit() then gives a material the slots the scans will need
//     (normalMap, roughnessMap, and the dirt map in the unused aoMap slot), holding 1x1 stand-ins, plus a define the
//     shader patch below looks for. So the PROGRAM is final from the first frame, and a scan that arrives later only
//     changes what is in a texture: nothing recompiles, and a scan that never arrives leaves today's look.
//   * Files: assets/tex/h (big screens: colour + relief + gloss) and assets/tex/l (phones: colour and dirt only).
//     They come through G.assets ('core': what every night shows; 'n1'..'f': the rest, once, whichever is first).
//   * They are swapped in one per frame, and never in view: only on the title, on a night card or behind a black fade.
//
// What the patch adds to three's own Standard / Lambert shaders (only for materials with DG_SURF defined)
//   1 wall, 2 floor, 3 ceiling: the colour image is read twice with shifted offsets that change every metre or two
//       (whole tiles where there are tiles), so a stain or a chip never comes back in one view; a dirt map 8-12 m wide
//       (run-off from the ceiling, kicked-up grime, bumper lines, dried spills) is laid over it.
//   10 box: props have no useful UVs; the image is projected from the side the surface faces, at real scale.
//   DG_EDGE: chamfered corners (props.js) wear through to the metal.
//   DG_WINDOW: rain and the lit room on a dark pane (one unlit quad).

import { THREE, G, events } from './core.js';

const clock = new Float32Array(1);        // seconds, for the rain on the windows (a typed array: three copies uniforms, but shares these)

/* ------------------------------------------------------------------ shader */

let patched = false;
/** Extend three's shader chunks. Must run before anything compiles (initTextures does it). */
export function patchShader() {
  if (patched) return;
  patched = true;
  const C = THREE.ShaderChunk;
  C.uv_pars_vertex += `
#ifdef DG_SURF
	#if DG_SURF >= 10
		varying vec3 vDgP;
		varying vec3 vDgN;
		varying vec2 vDgS;
	#endif
#endif
#ifdef DG_WINDOW
	varying vec3 vDgP;
	varying vec2 vDgU;
#endif`;
  C.uv_vertex += `
#ifdef DG_SURF
	#if DG_SURF >= 10
		vDgP = position * vec3( length( modelMatrix[ 0 ].xyz ), length( modelMatrix[ 1 ].xyz ), length( modelMatrix[ 2 ].xyz ) );
		vDgN = normal;
		vDgS = vec2( 1.0, step( 4.0, uv.x ) );
		#ifdef USE_ROUGHNESSMAP
			vDgS.x = roughnessMapTransform[ 0 ][ 0 ];
		#elif defined( USE_AOMAP )
			vDgS.x = aoMapTransform[ 0 ][ 0 ];
		#elif defined( USE_MAP )
			vDgS.x = mapTransform[ 0 ][ 0 ];
		#endif
	#endif
#endif
#ifdef DG_WINDOW
	vDgP = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
	vDgU = uv;
#endif`;
  C.uv_pars_fragment += `
#ifdef DG_SURF
	vec3 dgM = vec3( 1.0, 0.5, 0.0 );
	vec4 dgO = vec4( 0.5, 1.0, 0.5, 1.0 );
	#if DG_SURF >= 10
		varying vec3 vDgP;
		varying vec3 vDgN;
		varying vec2 vDgS;
		vec2 dgUv;
		vec3 dgAx;
		#ifdef USE_NORMALMAP
			uniform mat3 normalMatrix;
		#endif
		#define vMapUv dgUv
		#define vAoMapUv dgUv
		#define vNormalMapUv dgUv
		#define vRoughnessMapUv dgUv
		#ifdef USE_ROUGHNESSMAP
			// a patch of paint 0.9 m wide must not come back on the next door along: two shifted reads, blended by soft noise
			vec2 dgOa, dgOb; float dgW;
			float dgH( vec2 p ) { p = fract( p * vec2( 0.1031, 0.1137 ) ); p += dot( p, p.yx + 33.33 ); return fract( ( p.x + p.y ) * p.x * 7.13 ); }
			float dgV( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( dgH( i ), dgH( i + vec2( 1.0, 0.0 ) ), f.x ), mix( dgH( i + vec2( 0.0, 1.0 ) ), dgH( i + vec2( 1.0, 1.0 ) ), f.x ), f.y ); }
		#endif
	#endif
	float dgRnd( float i ) { return fract( abs( sin( i * 12.9898 ) ) * 437.585 ); }
	vec2 dgOff( float i ) {
		vec2 r = vec2( dgRnd( i ), dgRnd( i * 1.7 ) );
		vec2 g = vec2( DG_GRID );
		return vec2( g.x > 50.0 ? r.x : floor( r.x * g.x ) / max( g.x, 1.0 ), g.y > 50.0 ? r.y : floor( r.y * g.y ) / max( g.y, 1.0 ) );
	}
#endif
#ifdef DG_WINDOW
	varying vec3 vDgP;
	varying vec2 vDgU;
	uniform float dgTime[1];
	float dgR( float i ) { return fract( sin( i * 91.345 ) * 4375.85 ); }
#endif`;
  C.clipping_planes_fragment = `
#ifdef DG_SURF
	#if DG_SURF >= 10
		{
			vec3 a = abs( vDgN );
			dgAx = a.y > 0.62 ? vec3( 0.0, 1.0, 0.0 ) : a.x > a.z ? vec3( 1.0, 0.0, 0.0 ) : vec3( 0.0, 0.0, 1.0 );
			dgUv = ( dgAx.y > 0.5 ? vDgP.zx : dgAx.x > 0.5 ? vDgP.zy : vDgP.xy ) * vDgS.x;
		}
	#endif
#endif
` + C.clipping_planes_fragment;
  C.map_fragment = `
#ifdef DG_SURF
	#ifdef USE_AOMAP
		dgM = texture2D( aoMap, vAoMapUv ).rgb;
	#endif
	#if DG_SURF >= 10 && defined( USE_ROUGHNESSMAP )
		{
			float k = dgV( dgUv * 0.9 + dgAx.xy * 7.0 + 40.0 ) * 6.0, i = floor( k );
			vec2 dx = dFdx( dgUv ), dy = dFdy( dgUv );
			dgOa = dgOff( i + 1.0 ); dgOb = dgOff( i + 2.0 ); dgW = smoothstep( 0.35, 0.65, k - i );
			dgO = mix( textureGrad( roughnessMap, dgUv + dgOa, dx, dy ), textureGrad( roughnessMap, dgUv + dgOb, dx, dy ), dgW );
		}
	#elif defined( USE_ROUGHNESSMAP )
		dgO = texture2D( roughnessMap, vRoughnessMapUv );
	#elif DG_SURF >= 10 && defined( USE_AOMAP )
		dgO.r = dgM.r;
	#endif
	#ifdef USE_MAP
		#if DG_SURF >= 10
			diffuseColor *= texture2D( map, vMapUv );
		#else
			{
				float dgK = dgM.b * 12.0, dgF = fract( dgK ), dgI = floor( dgK );
				vec2 dgDx = dFdx( vMapUv ), dgDy = dFdy( vMapUv );
				// one fetch wherever only one of the two shows (most of the picture)
				#ifdef DG_LOW
					const float dgLo = 0.44, dgHi = 0.56;
				#else
					const float dgLo = 0.26, dgHi = 0.74;
				#endif
				vec4 dgA, dgB;
				if ( dgF < dgHi ) dgA = textureGrad( map, vMapUv + dgOff( dgI ), dgDx, dgDy );
				if ( dgF > dgLo ) dgB = textureGrad( map, vMapUv + dgOff( dgI + 1.0 ), dgDx, dgDy );
				if ( dgF <= dgLo ) dgB = dgA;
				if ( dgF >= dgHi ) dgA = dgB;
				#ifdef DG_LOW
					diffuseColor *= mix( dgA, dgB, smoothstep( dgLo, dgHi, dgF ) );
				#else
					diffuseColor *= mix( dgA, dgB, smoothstep( 0.35, 0.65, dgF - 0.15 * dot( dgA.rgb - dgB.rgb, vec3( 1.0 ) ) ) );
				#endif
			}
		#endif
	#endif
	diffuseColor.rgb *= dgO.r * 2.0;
	#if DG_SURF < 10 && defined( USE_AOMAP )
		diffuseColor.rgb *= mix( vec3( DG_DIRT ), vec3( 1.0 ), clamp( 1.0 - ( 1.0 - dgM.r ) * aoMapIntensity, 0.0, 1.0 ) );
	#endif
	#ifdef DG_SEAM
		{	// vinyl comes 2 m wide and runs the length of the building: a welded joint every 2 m
			float s = abs( fract( vAoMapUv.y * 4.0 + 0.27 ) - 0.5 ) * 2.0, w = fwidth( s );
			float j = 1.0 - smoothstep( 0.0014, 0.0014 + max( w, 0.0012 ), abs( s ) );
			diffuseColor.rgb *= 1.0 - 0.38 * j * clamp( 0.01 / max( w, 0.0001 ), 0.0, 1.0 ) * step( 0.001, dgM.b );
		}
	#endif
	#ifdef DG_EDGE
		{
			float w = vDgS.y * smoothstep( 0.485, 0.40, dgO.r - 0.03 );
			diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.16, 0.145, 0.13 ), w * 0.75 );
		}
	#endif
#elif defined( DG_WINDOW )
	{
		vec3 V = normalize( vDgP - cameraPosition );
		vec3 Nw = normalize( cross( dFdx( vDgP ), dFdy( vDgP ) ) );
		vec3 T = normalize( cross( vec3( 0.0, 1.0, 0.0 ), Nw ) );
		float along = dot( vDgP, T );
		vec2 P = vec2( along, vDgP.y );
		// drops standing on the glass, and beads that run down in fits and starts
		vec3 st = texture2D( aoMap, P * 1.7 ).rgb;
		float col = floor( P.x * 13.0 ), rr = dgR( col );
		float t = dgTime[0] * ( 0.05 + 0.16 * rr ) + rr * 9.0; t += 0.35 * sin( t * 5.0 + rr * 6.0 ) / 5.0;
		vec2 q = vec2( fract( P.x * 13.0 ), fract( P.y * 0.62 + t ) );
		q.x += 0.10 * sin( P.y * 17.0 + rr * 20.0 );
		float head = q.y, w0 = 0.11 + 0.05 * rr;
		float trail = smoothstep( w0, w0 * 0.35, abs( q.x - 0.5 ) ) * smoothstep( 0.0, 0.03, head ) * pow( 1.0 - head, 2.2 ) * step( 0.35, rr );
		vec2 bd = ( q - vec2( 0.5, 0.03 ) ) * vec2( 1.0 / 13.0, 1.0 / 0.62 ) / 0.0085;
		float bead = smoothstep( 1.0, 0.6, length( bd ) ) * step( 0.35, rr );
		vec2 n = ( st.rg - 0.5 ) * 2.0 * st.b * ( 1.0 - trail * 0.9 ) + bd * bead * 0.9 + vec2( ( q.x - 0.5 ) * 3.0, 0.0 ) * trail;
		vec2 dir = vec2( dot( V, T ), V.y ) / max( abs( dot( V, Nw ) ), 0.25 );
		vec2 far = vec2( along * 0.15 + dir.x * 0.27, 0.30 + ( vDgP.y - 1.6 ) * 0.34 + dir.y * 0.42 ) - n * 0.24;
		vec3 outside = texture2D( map, vec2( fract( far.x ) * 0.96 + 0.02, 0.51 + 0.47 * clamp( far.y, 0.0, 1.0 ) ) ).rgb;
		// wet glass spreads every lamp into a soft smear
		outside += textureLod( map, vec2( fract( far.x + n.x * 0.1 ) * 0.96 + 0.02, 0.51 + 0.47 * clamp( far.y * 0.9, 0.0, 1.0 ) ), 3.6 ).rgb * 0.42;
		// the lit room behind you, as dark glass gives it back
		vec2 mir = vec2( along * 0.055 - dir.x * 0.14, 0.36 + ( vDgP.y - 1.5 ) * 0.10 - dir.y * 0.20 ) + n * 0.05;
		vec3 room = texture2D( map, vec2( fract( mir.x ) * 0.98 + 0.01, 0.01 + 0.47 * clamp( mir.y, 0.0, 1.0 ) ) ).rgb;
		float fr = 0.30 + 0.70 * pow( 1.0 - clamp( abs( dot( V, Nw ) ), 0.0, 1.0 ), 2.0 );
		vec2 e = min( vDgU, 1.0 - vDgU );
		float dirt = 1.0 - 0.45 * smoothstep( 0.14, 0.0, min( e.x, e.y ) );
		float glint = pow( clamp( n.y * 0.6 + n.x * 0.35, 0.0, 1.0 ), 2.0 );
		// diffuse = the pane's colour: 0.54 at rest, up to 3.7 in a lightning flash (only the sky takes that)
		float fl = max( diffuse.r - 0.54, 0.0 );
		diffuseColor.rgb = ( outside * ( 1.35 + fl * 1.8 ) + vec3( 0.20, 0.24, 0.34 ) * fl * smoothstep( 0.25, 0.7, far.y ) + room * fr * 0.55 + vec3( 0.50, 0.60, 0.72 ) * ( glint * 0.34 + trail * 0.05 ) * ( 1.0 + fl ) ) * dirt;
	}
#else
` + C.map_fragment + `
#endif`;
  C.roughnessmap_fragment = `
#ifdef DG_SURF
	float roughnessFactor = roughness;
	#ifdef USE_ROUGHNESSMAP
		roughnessFactor *= dgO.g;
	#endif
	#if DG_SURF < 10 && defined( USE_AOMAP )
		roughnessFactor += ( dgM.g - 0.5 ) * 0.26 * step( 0.001, dgM.b );
	#endif
	#ifdef DG_DADO
		roughnessFactor *= mix( 1.0, 0.50, step( vMapUv.y, 0.353 ) * step( 0.001, dgM.b ) );
	#endif
	roughnessFactor = clamp( roughnessFactor, 0.06, 1.0 );
#else
` + C.roughnessmap_fragment + `
#endif`;
  C.normal_fragment_maps = `
#if defined( DG_SURF ) && defined( USE_NORMALMAP_TANGENTSPACE )
	{
		#if DG_SURF >= 10 && defined( USE_ROUGHNESSMAP )
			vec2 dgX = dFdx( dgUv ), dgY = dFdy( dgUv );
			vec3 mapN = mix( textureGrad( normalMap, dgUv + dgOa, dgX, dgY ), textureGrad( normalMap, dgUv + dgOb, dgX, dgY ), dgW ).xyz * 2.0 - 1.0;
		#else
			vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
		#endif
		mapN.xy *= normalScale;
		#if DG_SURF >= 10
			vec3 s = sign( vDgN + 1e-4 );
			vec3 d = dgAx.y > 0.5 ? vec3( mapN.y, 0.0, mapN.x ) : dgAx.x > 0.5 ? vec3( 0.0, mapN.y, mapN.x ) : vec3( mapN.x, mapN.y, 0.0 );
			normal = normalize( normal * mapN.z + normalMatrix * d );
		#else
			normal = normalize( tbn * mapN );
		#endif
	}
#else
` + C.normal_fragment_maps + `
#endif`;
  C.aomap_fragment = `
#if ! defined( DG_SURF ) && ! defined( DG_WINDOW )
` + C.aomap_fragment + `
#endif`;
  // one shared clock for every pane
  const U = THREE.ShaderLib.basic.uniforms;
  U.dgTime = { value: clock };
}

/* ------------------------------------------------------------------- slots */

const pixel = (r, g, b) => {
  const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
};
/** An empty slot: a texture object that already has its final scale and wrapping, showing one pixel for now. */
function slot(rgb, metres, name) {
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  const x = c.getContext('2d');
  x.fillStyle = 'rgb(' + rgb.join(',') + ')';
  x.fillRect(0, 0, 1, 1);
  const t = new THREE.Texture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / metres[0], 1 / metres[1]);
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  t.name = 'scan:' + name;
  t.needsUpdate = true;
  return t;
}
void pixel;

// group: 'core'; 'cloth' (with the core on phones, where they are small; else with night 1); 'late' (tiles, the door:
// night 1); 'down' (inside Room 9, basement, lift: first needed on night 2)
const F = (id, group, low = true) => ({ id, group, low });
const FILES = Object.fromEntries([
  F('wall_ward', 'core'), F('wall_plain', 'core'), F('plaster_n', 'core', false), F('plaster_r', 'core', false),
  F('macro_wall', 'core'), F('macro_floor', 'core'), F('lino', 'core'), F('floor_n', 'core', false), F('floor_r', 'core'),
  F('ceiling', 'core'), F('ceiling_n', 'core', false), F('paint_n', 'core', false), F('paint_r', 'core', false), F('grime', 'core'),
  F('metal_n', 'core', false), F('metal_r', 'core', false), F('wood', 'core'), F('wood_n', 'core', false), F('wood_r', 'core', false),
  F('sheet', 'cloth'), F('sheet_n', 'cloth', false), F('blanket', 'cloth'), F('blanket_n', 'cloth', false),
  F('curtain', 'cloth'), F('curtain_n', 'cloth', false), F('door_birch', 'core'), F('door_teal', 'core'),
  F('window', 'core'), F('rain', 'core'),
  F('fabric_chair', 'late'), F('fabric_chair_n', 'late', false),
  F('wall_tile', 'late'), F('wall_tile_n', 'late', false), F('wall_tile_r', 'late', false),
  F('tile_floor', 'late'), F('tile_floor_n', 'late', false), F('tile_floor_r', 'late'),
  F('door_room', 'late'), F('door_room_n', 'late', false), F('wall_room9', 'down'), F('paper_n', 'down', false),
  F('mattress', 'down'), F('cardboard', 'down', false),
  F('wall_dark', 'down'), F('wall_dark_n', 'down', false), F('ceiling_bare', 'down'), F('wall_steel', 'down'), F('door_steel', 'down'),
].map((f) => [f.id, f]));

// What each library material wears. c / n / r = colour, relief, gloss file with the size of one image in metres;
// m = dirt map; mode, grid = see the patch; k = how dirty; ns = how deep the relief; box = projected (props).
const WALL_DIRT = '0.20, 0.155, 0.095', FLOOR_DIRT = '0.15, 0.135, 0.105';
const wall = (c, o = {}) => ({ mode: 1, grid: '99.0, 0.0', c, cm: [3, 3], n: 'plaster_n', nm: [1.5, 1.5], r: 'plaster_r', rm: [1.5, 1.5], m: 'macro_wall', mm: [12, 3], k: 1, ns: 0.72, dirt: WALL_DIRT, ...o });
const floor = (c, cm, o = {}) => ({ mode: 2, grid: '99.0, 99.0', c, cm, n: 'floor_n', nm: [1.7, 1.7], r: 'floor_r', rm: [1.7, 1.7], m: 'macro_floor', mm: [8, 8], k: 1.5, ns: 1, dirt: FLOOR_DIRT, floor: true, ...o });
const box = (c, m, n, r, o = {}) => ({ mode: 10, box: true, c, cm: [m, m], n, nm: [m, m], r, rm: [m, m], ns: 1, ...o });
export const SPEC = {
  wall_ward: wall('wall_ward', { dado: true }),
  wall_plain: wall('wall_plain'),
  wall_room9: wall('wall_room9', { grid: '3.0, 0.0', n: 'paper_n', nm: [1, 1], k: 0.45, ns: 1.2 }),
  wall_tile: wall('wall_tile', { grid: '8.0, 8.0', cm: [1.2, 1.2], n: 'wall_tile_n', nm: [1.2, 1.2], r: 'wall_tile_r', rm: [1.2, 1.2], k: 0.75 }),
  wall_dark: wall('wall_dark', { grid: '8.0, 0.0', n: 'wall_dark_n', nm: [3, 3], k: 1.15 }),
  wall_steel: { mode: 1, grid: '4.0, 0.0', c: 'wall_steel', cm: [3, 3], n: 'metal_n', nm: [0.6, 0.6], r: 'metal_r', rm: [0.6, 0.6], m: 'macro_wall', mm: [12, 3], k: 0.6, ns: 1, dirt: WALL_DIRT },
  lino: floor('lino', [1, 1], { seam: true }),
  lino_dark: floor('lino', [1, 1], { tint: 0x8f8d86, k: 1.8, seam: true }),
  lino_old: floor('lino', [1, 1], { tint: 0xc9b796, k: 2.3, ns: 1.7, seam: true }),
  tile_floor: floor('tile_floor', [1.2, 1.2], { grid: '12.0, 12.0', n: 'tile_floor_n', nm: [1.2, 1.2], r: 'tile_floor_r', rm: [1.2, 1.2], k: 1.7, kl: 0.8 }),
  ceiling: floor('ceiling', [3.6, 3.6], { mode: 3, grid: '6.0, 6.0', n: 'ceiling_n', nm: [3.6, 3.6], r: null, k: 0.55, floor: false }),
  ceiling_bare: floor('ceiling_bare', [2.4, 2.4], { mode: 3, grid: '0.0, 0.0', n: 'plaster_n', nm: [1.5, 1.5], r: 'plaster_r', rm: [1.5, 1.5], k: 0.7, floor: false }),
  // doors keep their 0..1 picture; relief from paint
  door_birch: { mode: 4, c: 'door_birch', n: 'wood_n', nm: [1, 0.5], r: 'wood_r', rm: [1, 0.5], ns: 1 },
  door_teal: { mode: 4, c: 'door_teal', n: 'paint_n', nm: [1, 0.5], r: 'paint_r', rm: [1, 0.5], ns: 0.8 },
  door_steel: { mode: 4, c: 'door_steel', n: 'metal_n', nm: [0.6, 0.3], r: 'metal_r', rm: [0.6, 0.3], ns: 1 },
  door_room: { mode: 4, c: 'door_room', n: 'door_room_n', nm: [1, 1], r: 'wood_r', rm: [1, 0.5], ns: 1.2 },
  // props
  steel: box(null, 0.6, 'metal_n', 'metal_r', { edge: false }), chrome: box(null, 0.6, 'metal_n', 'metal_r', { ns: 0.4 }), brass: box(null, 0.6, 'metal_n', 'metal_r', { ns: 0.5 }),
  metal_brushed: box('metal_brushed', 0.6, 'metal_n', 'metal_r'),
  wood_desk: box('wood', 1, 'wood_n', 'wood_r'), wood_dark: box('wood', 1, 'wood_n', 'wood_r'),
  sheet: box('sheet', 1, 'sheet_n', null, { ns: 0.34 }), blanket: box('blanket', 0.8, 'blanket_n', null, { ns: 0.55 }),
  mattress: box('mattress', 0.8, 'sheet_n', null, { ns: 0.3 }), fabric_chair: box('fabric_chair', 0.4, 'fabric_chair_n', null),
  cardboard: box('cardboard', 0.6, 'paint_n', null, { ns: 0.6 }),
  curtain: { mode: 4, c: 'curtain', n: 'curtain_n', nm: [1, 1], r: null, ns: 1 },
};

const pending = new Map();          // file id → [apply(img)]
const images = new Map();           // file id → HTMLImageElement, while something may still ask for it
let tierLow = false;
const onFile = (id, fn) => { let l = pending.get(id); if (!l) pending.set(id, (l = [])); l.push(fn); if (images.has(id)) queue.push([fn, images.get(id)]), pump(); };

/** Put a loaded picture into an existing texture object (clones and atlases that share the object follow). */
function setPicture(t, img, o = {}) {
  t.dispose();
  const src = sources.get(img) || new THREE.Source(img);
  sources.set(img, src);
  t.source = src;
  if (o.repeat) t.repeat.set(1 / o.repeat[0], 1 / o.repeat[1]);
  if (o.wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (o.flip) { t.repeat.x = -1; t.offset.x = 1; }
  t.needsUpdate = true;
  try { if (G.renderer && o.upload !== false) G.renderer.initTexture(t); } catch { /* it uploads when first drawn */ }
}
const sources = new WeakMap();

let half = false;                   // medium: the same files at half size once they are in (a quarter of the memory)
export function initSurfaces(low, medium) { tierLow = low; half = !!medium; patchShader(); }
function fitSize(img) {
  if (!half || Math.max(img.width, img.height) < 700) return img;
  const c = document.createElement('canvas');
  c.width = img.width >> 1; c.height = img.height >> 1;
  const x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

/** Which texture picture replaces the canvas called `name` (textures.js tells us about each colour texture it makes). */
const COLOR_FILE = { wood_desk: 'wood', lino_dark: 'lino', lino_old: 'lino' };
export function adoptColor(name, t, { flip = false, onSwap } = {}) {
  const spec = SPEC[name], id = COLOR_FILE[name] || name;
  if (!spec || !spec.c || !FILES[id]) return;
  if (tierLow && !FILES[id].low) return;
  onFile(id, (img) => { setPicture(t, img, { repeat: spec.cm, wrap: !!spec.cm || name === 'curtain', flip }); if (onSwap) onSwap(); });
}

/** Give a library material its slots and defines. `low`: phones (Lambert, colour and dirt only). */
export function fit(name, m) {
  const s = SPEC[name];
  if (!s) return m;
  const D = { DG_SURF: s.mode };
  if (tierLow) D.DG_LOW = '';
  if (s.grid) D.DG_GRID = s.grid; else D.DG_GRID = s.box ? '99.0, 99.0' : '0.0, 0.0';
  if (s.dirt) D.DG_DIRT = s.dirt; else D.DG_DIRT = '0.2, 0.17, 0.12';
  if (s.dado) D.DG_DADO = '';
  if (s.seam) D.DG_SEAM = '';
  if (s.box && !tierLow && s.edge) D.DG_EDGE = '';
  const std = m.isMeshStandardMaterial;
  const mk = (id, rgb, metres) => {
    const t = slot(rgb, metres, id);
    if (id && (!tierLow || FILES[id].low)) onFile(id, (img) => setPicture(t, img));
    return t;
  };
  if (s.box && m.map && s.cm) m.map.repeat.set(1 / s.cm[0], 1 / s.cm[1]);
  if (!tierLow) {
    if (s.n) { m.normalMap = mk(s.n, [128, 128, 255], s.nm); m.normalScale.set(s.ns ?? 1, s.ns ?? 1); }
    if (s.r && !m.roughnessMap) {
      // gloss lives in the map; the stand-in holds the old constant, so the factor can stay 1 for good
      m.roughnessMap = mk(s.r, [128, Math.round(255 * m.roughness), 128], s.rm);
      m.roughness = 1;
    } else if (s.r) {
      const old = m.roughnessMap;                     // the painted sheen map keeps working until the scan is in
      old.repeat.set(1 / old.userData.metres[0], 1 / old.userData.metres[1]);
      onFile(s.r, (img) => setPicture(old, img, { repeat: s.rm }));
    }
  } else if (std && m.roughnessMap && s.r && FILES[s.r].low) {
    onFile(s.r, (img) => setPicture(m.roughnessMap, img, { repeat: s.rm }));
  }
  if (s.m) { m.aoMap = mk(s.m, [255, 128, 0], s.mm); m.aoMapIntensity = tierLow && s.kl ? s.kl : s.k; }
  if (s.tint) onFile(COLOR_FILE[name] || s.c, () => m.color.setHex(s.tint));
  tag(m, D);
  return m;
}

/** Set defines that survive clone() (three's own copy() drops them). */
export function tag(m, defs) {
  m.defines = Object.assign(m.defines || {}, defs);
  const base = Object.getPrototypeOf(m).clone;
  m.clone = function () {
    const c = base.call(this);
    if (Object.hasOwn(this, 'onBeforeRender')) c.onBeforeRender = this.onBeforeRender;
    tag(c, defs);
    return c;
  };
  return m;
}

/** Paint and plastic that have no picture of their own (level.js merges them into a few vertex-coloured materials). */
export function fitPaint(m, metres = 0.9) {
  if (!m || (m.defines && m.defines.DG_SURF)) return m;
  if (tierLow) {
    m.aoMap = slot([128, 128, 128], [metres, metres], 'grime');
    const t = m.aoMap;
    onFile('grime', (img) => setPicture(t, img));
    return tag(m, { DG_SURF: 10, DG_GRID: '99.0, 99.0' });
  }
  if (!m.isMeshStandardMaterial) return m;
  m.normalMap = slot([128, 128, 255], [metres, metres], 'paint_n');
  m.roughnessMap = slot([128, Math.round(255 * m.roughness), 128], [metres, metres], 'paint_r');
  m.roughness = 1;
  const n = m.normalMap, r = m.roughnessMap, k = m.normalMap && m.name.includes('M') ? 0.6 : 0.45;
  m.normalScale.set(k, k);
  onFile('paint_n', (img) => setPicture(n, img));
  onFile('paint_r', (img) => setPicture(r, img));
  return tag(m, { DG_SURF: 10, DG_GRID: '99.0, 99.0', DG_EDGE: '' });
}

/** The pane of a night window: MeshBasic, map = outside (top half) over the lit room (bottom half), aoMap = drops. */
export function windowMaterial(painted) {
  const m = new THREE.MeshBasicMaterial({ color: 0x8a8a8a });
  m.map = slot([10, 13, 20], [1, 1], 'window');
  m.map.colorSpace = THREE.SRGBColorSpace;
  if (painted) m.map.image = painted;
  m.aoMap = slot([128, 128, 0], [1, 1], 'rain');
  const a = m.map, b = m.aoMap;
  onFile('window', (img) => setPicture(a, img));
  onFile('rain', (img) => setPicture(b, img));
  m.name = 'window_night';
  m.onBeforeRender = () => { clock[0] = (performance.now() / 1000) % 7200; };
  return tag(m, { DG_WINDOW: '' });
}

/* ----------------------------------------------------------------- loading */

const queue = [];                   // [apply, image]
let spinning = false;
/** Nothing may change under a player's eyes: the title, a night card, a black fade. */
function unseen() {
  if (G.debug || G.state === 'boot' || G.state === 'menu') return true;
  const f = G.render && G.render.fx;
  if (f && f.fade > 0.98) return true;
  return !!(G.story && G.story.cardUp);
}
function pump() {
  if (spinning || !queue.length) return;
  spinning = true;
  const step = () => {
    if (unseen()) do {
      const j = queue.shift();
      try { j[0](j[1]); } catch (err) { console.warn('[surfaces]', err); }
    } while (G.debug && queue.length);               // tests step time by hand: all at once there
    if (queue.length) requestAnimationFrame(step); else spinning = false;
  };
  requestAnimationFrame(step);
}
export const stats = G.surf = { asked: 0, got: 0, get queued() { return queue.length; } };

const done = new Set();
async function fetchGroup(load, tier, group) {
  const dir = tierLow || tier === 'low' ? 'l' : 'h';
  await Promise.all(Object.values(FILES).filter((f) => group.includes(f.group) && !done.has(f.id) && (dir === 'h' ? f.id !== 'grime' : f.low)).map(async (f) => {
    done.add(f.id);
    stats.asked++;
    const img = await load('tex/' + dir + '/' + f.id + '.webp', { as: 'image' });
    if (!img) { done.delete(f.id); return; }                          // the painted canvas stays; another night asks again
    stats.got++;
    const pic = fitSize(img);
    images.set(f.id, pic);
    for (const fn of pending.get(f.id) || []) queue.push([fn, pic]);
    pump();
  }));
}
let provided = false;
export function provideSurfaces() {
  const A = G.assets;
  if (provided || !A || !A.provide) return provided;
  provided = true;
  A.provide('core', 'surfaces', (load, tier) => fetchGroup(load, tier, tierLow ? ['core', 'cloth'] : ['core']));
  for (const g of ['n1', 'n2', 'n3', 'n4', 'n5', 'f']) A.provide(g, 'surfaces', (load, tier) => fetchGroup(load, tier, g === 'n1' ? ['core', 'cloth', 'late'] : ['core', 'cloth', 'late', 'down']));
  return true;
}
events.on('assets', provideSurfaces);
