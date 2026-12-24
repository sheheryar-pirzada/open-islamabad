/** What the walls and roofs of ordinary buildings look like. Drawn in the shader, so all of them can have it. */
import * as THREE from 'three'
import { LAMPS, REFLECT, REFLECT_PARS } from './daylight.ts'
import { plazaAt, PLAZAS } from './markaz.ts'
import { SHOPFRONTS, shopSigns } from './signs.ts'

export const HOUSE = 0
export const FLATS = 1
export const SHOPS = 2
export const OFFICE = 3
/** Shops on the lower floors and offices above. Tenths say which style those are, as listed in markaz.ts. */
export const PLAZA = 4

const PARAPET = 0.8

/** How a wall is divided up. The shader does the same sums, so parts can be fixed to it. */
export const floorsOf = (height: number) => Math.max(1, Math.floor((height - PARAPET) / 3.3 + 0.5))
export const floorHeight = (height: number) => (height - PARAPET) / floorsOf(height)
export const baysOf = (length: number) => Math.max(1, Math.floor(length / 3.4 + 0.5))

const PLASTER = ['#dcd6c8', '#e4e0d6', '#d3c7b0', '#cfc9bd', '#d9c9ae', '#c9c4ba', '#dccfc0', '#bfb6a6', '#c7a48c', '#a8765c']
  .map((c) => new THREE.Color(c))
const STONE = ['#c9c6be', '#b9b5ab', '#d5d1c6', '#a9a9a6', '#c4b8a2'].map((c) => new THREE.Color(c))

/** `sort` is the kind as the shader takes it, with the style of a plaza. */
export interface Look { kind: number; sort: number; seed: number; colour: THREE.Color }

export function random(x: number, z: number): number {
  const r = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453
  return r - Math.floor(r)
}

/** `x` and `z` only have to be always the same for one building. `at` is where in the world it is. */
export function lookOf(x: number, z: number, area: number, height: number, commercial: boolean, at: [x: number, z: number]): Look {
  const seed = random(x, z)
  const kind = height > 17 || (area > 1200 && height > 9) ? commercial ? PLAZA : OFFICE : commercial ? SHOPS : area > 420 && height > 9 ? FLATS : HOUSE
  const list = kind >= OFFICE ? STONE : PLASTER
  // The last colours, brick and terracotta, are less common.
  const colour = list[Math.floor(seed ** 1.35 * list.length)].clone().multiplyScalar(0.8 + 0.2 * random(z, x))
  const style = kind === PLAZA ? PLAZAS[plazaAt(...at)]?.style ?? Math.floor(random(z, x + 7) * 3.4) : 0 // few have a lattice
  return { kind, sort: kind + style / 10, seed, colour }
}

/** Which part of them: whole ones that are boxes, or the walls and roofs of those with an outline. */
export type Wall = 'boxes' | 'walls' | 'roofs'
/** The sort is kept in a byte with the colour, as this many times what it is. */
export const SORTS = 50

/**
 * What each comes with, which is little, as there are so many. Lengths along the ground are in tenths of a metre.
 * - Boxes: the middle and size, then the angle and height, then the bottom, top and seed.
 * - Walls: the corners at each end, then the bottom, top, seed and height.
 * - Roofs: each corner, then the top and seed.
 */
const GIVEN: Record<Wall, string> = {
  boxes: 'attribute vec4 place; attribute vec2 turn; attribute vec3 rise;',
  walls: 'attribute vec4 ends, rise;',
  roofs: 'attribute vec2 rise;',
}
const SWING = 'float swing = turn.x / 10000.0; mat2 swung = mat2( cos( swing ), - sin( swing ), sin( swing ), cos( swing ) );'
/** Where that puts a corner. */
const PUT: Record<Wall, string> = {
  boxes: `vec3 size = vec3( place.z / 10.0, rise.y - rise.x, place.w / 10.0 ), transformed = position * size;
    transformed.xz = swung * transformed.xz + place.xy / 10.0; transformed.y += rise.x;`,
  // Picked rather than mixed, which can be a hair out and let light through the corners.
  walls: 'vec3 transformed = vec3( ( position.x > 0.5 ? ends.zw : ends.xy ) / 10.0, position.y > 0.5 ? rise.y : rise.x ).xzy;',
  roofs: 'vec3 transformed = vec3( position.x / 10.0, rise.x, position.y / 10.0 );',
}

/** What casts their shadows. */
export function wallShadows(of: Wall): THREE.MeshDepthMaterial {
  const material = new THREE.MeshDepthMaterial()
  material.customProgramCacheKey = () => `shadows-${of}`
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${GIVEN[of]}`)
      .replace('#include <begin_vertex>', `${of === 'boxes' ? SWING : ''}\n${PUT[of]}`)
  }
  return material
}

/** Walls work out where the windows go from their size. */
export function wallMaterial(of: Wall): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true })
  material.customProgramCacheKey = () => `walls-${of}`
  // Only boxes come with normals. Without this, shadows would fall on the others as if they had none.
  if (of !== 'boxes') material.defines = { HAS_NORMAL: '' }
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, REFLECT, { lamps: LAMPS, signs: { value: shopSigns() } })
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        ${GIVEN[of]}
        varying vec4 onWall; varying vec3 onLook; varying vec2 onRoof;`)
      .replace('#include <beginnormal_vertex>', {
        boxes: `${SWING}
        vec3 objectNormal = normal;
        objectNormal.xz = swung * normal.xz;`,
        walls: `
        float run = distance( ends.xy, ends.zw ) / 10.0;
        if ( run == 0.0 ) run = 1.0;
        vec3 objectNormal = vec3( ends.w - ends.y, 0.0, ends.x - ends.z ) / ( run * 10.0 );`,
        roofs: 'vec3 objectNormal = vec3( 0.0, 1.0, 0.0 );',
      }[of])
      .replace('#include <begin_vertex>', `${PUT[of]}
        float sort = floor( color.a * 255.0 + 0.5 ) / ${SORTS}.0;
        ${{
          // How far up a wall is from the ground, which is above the bottom of it on a slope.
          boxes: `
        float height = turn.y / 10.0;
        bool endWall = abs( normal.x ) > 0.5;
        float along = endWall ? size.z : size.x;
        onWall = vec4( ( ( endWall ? -sign( normal.x ) * position.z : sign( normal.z ) * position.x ) + 0.5 ) * along, position.y * size.y - ( size.y - height ), along, height );
        onRoof = position.xz * size.xz;
        onLook = vec3( sort, rise.z + ( endWall ? 0.31 : 0.0 ) + ( normal.x + normal.z ) * 0.07, normal.y );
        `, walls: `
        // Outlines go round so that their walls run from right to left, as seen from outside.
        onWall = vec4( position.x > 0.5 ? 0.0 : run, position.y > 0.5 ? rise.w : rise.x - ( rise.y - rise.w ), run, rise.w );
        onRoof = transformed.xz;
        onLook = vec3( sort, rise.z + fract( run * 7.31 ) * 0.4, 0.0 );
        `, roofs: `
        onWall = vec4( 0.0 );
        onRoof = transformed.xz;
        onLook = vec3( sort, rise.y, 1.0 );
        ` }[of]}`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${PARS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb = onLook.z > 0.5 ? roof( diffuseColor.rgb, length( vViewPosition ) ) : facade( diffuseColor.rgb );`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += roomLight * lamps;')
      .replace('#include <opaque_fragment>', GLASS)
  }
  return material
}

/** Windows reflect the sky, each pane hung a little differently. The houses opposite are left as a dark band. */
const GLASS = /* glsl */`
  if ( glazed.x > 0.01 ) {
    vec3 eye = normalize( vViewPosition );
    vec3 hung = normalize( normal + 0.03 * ( fract( glazed.y * vec3( 91.7, 53.3, 17.9 ) ) - 0.5 ) );
    vec3 way = inverseTransformDirection( reflect( - eye, hung ), viewMatrix );
    way.y -= 0.12 + 0.1 * fract( glazed.y * 7.7 );
    float mirror = 0.1 + 0.8 * pow( 1.0 - clamp( dot( hung, eye ), 0.0, 1.0 ), 4.0 );
    outgoingLight = mix( outgoingLight, skyLight( way, 500.0, 5.0 ), mirror * glazed.x );
  }
  #include <opaque_fragment>`

const PARS = /* glsl */`
  varying vec4 onWall; varying vec3 onLook; varying vec2 onRoof;
  uniform float lamps; uniform sampler2D signs; ${REFLECT_PARS}
  vec2 glazed = vec2( 0.0 ); // how much of this is glass, and a number of its own for each pane
  vec3 roomLight = vec3( 0.0 ); // from windows and shops, after dark
  float chance( vec2 p ) { p = fract( p * vec2( 0.1031, 0.1130 ) + 0.317 ); p += dot( p, p.yx + 33.33 ); return fract( ( p.x + p.y ) * p.x ); }
  float speckle( vec2 p ) {
    vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
    return mix( mix( chance( i ), chance( i + vec2( 1, 0 ) ), f.x ), mix( chance( i + vec2( 0, 1 ) ), chance( i + vec2( 1, 1 ) ), f.x ), f.y );
  }
  // 1 inside a rectangle, with an edge as soft as a pixel.
  float inside( vec2 p, vec2 halfSize, vec2 soft ) {
    vec2 e = clamp( ( halfSize - abs( p ) ) / soft + 0.5, 0.0, 1.0 ); return e.x * e.y;
  }
  vec3 roof( vec3 plaster, float far ) {
    float near = 1.0 - smoothstep( 60.0, 300.0, far );
    vec3 c = mix( vec3( 0.42, 0.40, 0.36 ), plaster, 0.3 );
    return c * ( 0.92 + 0.2 * speckle( onRoof * 0.4 + onLook.y * 50.0 ) + near * 0.12 * ( speckle( onRoof * 5.0 ) - 0.5 ) );
  }
  vec3 facade( vec3 plaster ) {
    float kind = floor( onLook.x + 0.5 ), seed = onLook.y, u = onWall.x, v = onWall.y, h = onWall.w;
    float floors = max( 1.0, floor( ( h - 0.8 ) / 3.3 + 0.5 ) ), tall = ( h - 0.8 ) / floors;
    float bays = max( 1.0, floor( onWall.z / 3.4 + 0.5 ) ), wide = onWall.z / bays;
    vec2 at = vec2( u / wide, v / tall ), id = floor( at ), m = ( at - id - vec2( 0.5, 0.52 ) ) * vec2( wide, tall );
    vec2 soft = max( fwidth( onWall.xy ), vec2( 0.004 ) );
    float blur = smoothstep( 0.35, 1.6, max( soft.x, soft.y ) ); // too far off to tell windows apart
    float r = chance( id + floor( seed * 977.0 ) ), s = chance( vec2( floor( seed * 1531.0 ), kind ) );
    bool office = kind > 2.5, plaza = kind > 3.5, shop = kind > 1.5 && ( plaza || ! office );
    float style = plaza ? floor( ( onLook.x - kind ) * 10.0 + 0.5 ) : -1.0;
    if ( plaza ) s = style == 1.0 ? 0.8 : 0.2;
    float selling = shop ? tall * ( plaza && floors > 2.5 ? 2.0 : 1.0 ) : 0.0; // height of the floors that are shops
    vec3 wall = plaster;
    wall *= 0.94 + 0.12 * speckle( onWall.xy * vec2( 0.5, 0.12 ) + seed * 90.0 );          // weathering
    wall *= 1.0 - 0.22 * ( 1.0 - smoothstep( 0.0, 1.3, v ) );                               // splashed at the bottom
    wall *= 1.0 - 0.16 * smoothstep( h - 2.6, h - 0.8, v ) * speckle( vec2( u * 1.7 + seed * 70.0, 0.5 ) ); // streaks from the roof
    if ( v > h - 0.8 ) {
      wall *= 1.06;
      return mix( wall * 0.72, wall, clamp( ( v - h + 0.8 ) / soft.y - 0.12 / soft.y + 0.5, 0.0, 1.0 ) );
    }
    vec2 size = office ? ( s < 0.45 ? vec2( wide * 0.5 - 0.06, tall * 0.34 ) : vec2( wide * 0.33, tall * 0.33 ) )
      : vec2( mix( 0.55, 0.95, s ), mix( 0.62, 0.8, fract( s * 7.0 ) ) );
    if ( style == 1.0 ) size = vec2( wide * 0.26, tall * 0.36 );
    if ( style > 1.5 ) size = vec2( wide * 0.5 - 0.03, tall * 0.5 - 0.03 );
    size.x = min( size.x, wide * 0.5 - ( style > 1.5 ? 0.03 : 0.05 ) );
    float there = office || onWall.z > 6.0 ? step( r, office ? 1.0 : 0.82 ) : step( r, 0.45 );
    vec3 glass = mix( vec3( 0.025, 0.034, 0.042 ), vec3( 0.15, 0.19, 0.22 ), 0.25 + 0.5 * fract( r * 13.0 ) + 0.35 * m.y / tall );
    if ( office ) glass = mix( glass, style == 2.0 ? vec3( 0.045, 0.15, 0.22 ) : vec3( 0.05, 0.085, 0.105 ), 0.7 );
    else if ( fract( r * 31.0 ) > 0.6 ) glass = mix( glass, vec3( 0.42, 0.37, 0.30 ), 0.45 ); // curtains
    float pane = inside( m, size, soft ) * there, frame = inside( m, size + 0.07, soft ) * there;
    // Glazing bars, and the shade a projecting slab throws over the top of the window.
    float bar = 1.0 - inside( vec2( abs( m.x ) - size.x * 0.5, 0.0 ), vec2( size.x * 0.5 - 0.025, 1.0 ), soft );
    vec3 c = wall;
    if ( ! office ) {
      float slab = inside( m - vec2( 0.0, size.y + 0.24 ), vec2( size.x + 0.28, 0.06 ), soft ) * there;
      float under = inside( m - vec2( 0.0, size.y - 0.02 ), vec2( size.x + 0.28, 0.2 ), soft ) * there;
      c *= 1.0 - 0.35 * under * ( 1.0 - blur );
      c = mix( c, plaster * 1.12, slab );
      glass *= 1.0 - 0.45 * under;
    }
    c = mix( c, vec3( s > 0.5 ? 0.5 : 0.09 ), frame );
    c = mix( c, mix( glass, vec3( s > 0.5 ? 0.5 : 0.09 ), bar * 0.8 ), pane );
    glazed = vec2( pane * ( 1.0 - bar ) * ( 1.0 - blur ), r );
    float cover = 4.0 * size.x * size.y / ( wide * tall ) * ( office ? 1.0 : onWall.z > 6.0 ? 0.82 : 0.45 );
    c = mix( c, mix( wall, vec3( 0.10, 0.12, 0.13 ), cover ), blur );
    // Some rooms have a light on, warm or white. Far off, where windows run together, whole bays do.
    float on = step( office ? 0.7 : 0.6, fract( r * 57.0 ) );
    vec3 bulb = mix( vec3( 1.0, 0.62, 0.28 ), vec3( 0.85, 0.92, 1.0 ), step( office ? 0.35 : 0.72, fract( r * 83.0 ) ) ) * ( 0.45 + 0.5 * fract( r * 19.0 ) );
    roomLight = bulb * on * mix( pane * ( 1.0 - bar * 0.8 ), cover, blur );
    // A line at each floor.
    float line = inside( vec2( 0.0, ( at.y - floor( at.y + 0.5 ) ) * tall ), vec2( 1.0, 0.07 ), soft );
    c = mix( c, wall * ( s > 0.4 ? 1.1 : 0.8 ), line * ( 1.0 - blur ) * step( tall * 0.5, v ) );
    if ( style == 1.0 ) {
      // Pilasters between the windows.
      float pier = inside( vec2( wide * 0.5 - abs( m.x ), 0.0 ), vec2( 0.24, 1.0 ), soft ) * ( 1.0 - blur );
      c = mix( c, wall * 1.1, pier );
      c *= 1.0 - 0.25 * inside( vec2( wide * 0.5 - abs( m.x ) - 0.28, 0.0 ), vec2( 0.04, 1.0 ), soft ) * ( 1.0 - blur );
    } else if ( style == 2.0 ) {
      // Bands of panels that climb a floor now and then. As they are a floor apart, they meet again where this starts over.
      float climb = tall * clamp( ( mod( u + seed * 26.0, 26.0 ) - 9.0 ) / 7.0, 0.0, 1.0 );
      float band = abs( fract( ( v + climb ) / tall ) - 0.5 ) * tall; // from the middle of the glass
      float panel = clamp( ( band - tall * 0.27 ) / soft.y + 0.5, 0.0, 1.0 );
      float seam = 1.0 - inside( vec2( mod( u, 1.7 ) - 0.85, 0.0 ), vec2( 0.835, 1.0 ), soft );
      c = mix( c, vec3( 0.36, 0.385, 0.40 ) * ( 0.94 + 0.12 * chance( floor( vec2( u / 1.7, ( v + climb ) / tall ) ) ) ) * ( 1.0 - 0.3 * seam * ( 1.0 - blur ) ), panel );
      glazed.x *= 1.0 - panel;
      roomLight *= 1.0 - panel;
    } else if ( style == 3.0 ) {
      vec2 grid = vec2( onWall.z / max( 1.0, floor( onWall.z / 1.7 + 0.5 ) ), tall * 0.5 );
      vec2 g = ( fract( onWall.xy / grid ) - 0.5 ) * grid;
      float lattice = 1.0 - inside( g, grid * 0.5 - 0.045, soft );
      c = mix( c, vec3( 0.27, 0.17, 0.085 ), lattice );
      glazed.x *= 1.0 - lattice;
      roomLight = mix( roomLight * 0.6, vec3( 1.25, 0.56, 0.12 ), lattice );
    }
    if ( shop && v < 0.0 ) {
      // Below the lowest floor, where the ground falls away.
      c = wall * 0.8;
      glazed = vec2( 0.0 );
      roomLight = vec3( 0.0 );
    } else if ( v < selling ) {
      float up = mod( v, tall ); // within its own floor
      // Shutters and lit shopfronts under a row of painted signs.
      vec3 paint = 0.5 + 0.5 * cos( 6.2832 * ( chance( id + seed * 311.0 ) + vec3( 0.0, 0.36, 0.64 ) ) );
      paint = mix( vec3( dot( paint, vec3( 0.333 ) ) ), paint, 0.75 ) * 0.42 + 0.03;
      vec2 q = vec2( m.x, up );
      float shut = plaza ? 0.12 : 0.45;
      float front = inside( q - vec2( 0.0, 1.25 ), vec2( wide * 0.5 - 0.14, 1.25 ), soft );
      float ribs = 0.8 + 0.2 * mix( cos( up * 48.0 ), 0.0, smoothstep( 0.02, 0.07, soft.y ) );
      // Behind the glass, goods on shelves under a row of lights, with a door in the middle.
      float fine = 1.0 - smoothstep( 0.06, 0.25, soft.x ), t = chance( id * 1.7 + floor( seed * 431.0 ) );
      vec2 shelf = q * vec2( 3.4 + 3.0 * t, 2.6 );
      float item = mix( 0.5, chance( floor( shelf ) + floor( r * 60.0 ) ), fine );
      vec3 goods = mix( vec3( 0.55, 0.5, 0.42 ), 0.5 + 0.5 * cos( 6.2832 * ( item * 1.7 + r + vec3( 0.0, 0.33, 0.67 ) ) ), 0.16 * fine );
      if ( t > 0.6 ) goods = mix( goods, vec3( 0.5, 0.42, 0.32 ) + 0.12 * speckle( q * 1.6 + r * 40.0 ), 0.75 ); // somewhere to eat, with no shelves
      goods *= mix( 0.6, ( 0.35 + 0.65 * mix( item, 0.75, step( 0.6, t ) ) ) * mix( 1.0, smoothstep( 0.05, 0.16, fract( shelf.y ) ), step( t, 0.6 ) ), fine ) * ( 0.55 + 0.45 * smoothstep( 0.3, 1.6, up ) );
      float way = inside( q - vec2( 0.0, 1.05 ), vec2( 0.52, 1.05 ), soft ) * step( v, tall );
      goods = mix( goods, vec3( 0.34, 0.31, 0.27 ) * ( 0.6 + 0.25 * up ), way );
      float tube = inside( q - vec2( 0.0, 2.3 ), vec2( wide * 0.36, 0.05 ), soft );
      float mullion = max( inside( vec2( abs( m.x ) - 0.55, 0.0 ), vec2( 0.03, 1.0 ), soft ), inside( vec2( 0.0, up - 2.12 ), vec2( 1.0, 0.03 ), soft ) );
      float plinth = ( 1.0 - way ) * inside( vec2( 0.0, up ), vec2( 1.0, 0.32 ), soft );
      vec3 metal = t < 0.4 ? vec3( 0.42, 0.43, 0.44 ) : vec3( 0.06 );
      vec3 behind = r < shut ? mix( vec3( 0.30, 0.31, 0.31 ), paint, 0.35 ) * ribs : mix( vec3( 0.03, 0.036, 0.04 ) + goods * 0.2, metal, mullion );
      behind = mix( behind, plaza ? vec3( 0.2, 0.19, 0.18 ) : wall * 0.7, plinth * step( shut, r ) );
      c = mix( wall * 0.85, behind, front );
      glazed = vec2( r < shut ? 0.0 : front * ( 1.0 - mullion ) * ( 1.0 - plinth ) * 0.8, r );
      vec3 lit = mix( vec3( 1.0, 0.74, 0.42 ), vec3( 0.9, 0.96, 1.0 ), smoothstep( 0.25, 0.6, fract( t * 7.3 ) ) );
      roomLight = r < shut ? vec3( 0.0 ) : lit * ( goods * ( plaza ? 1.25 : 0.9 ) + 0.05 + tube * 2.0 ) * front * ( 1.0 - 0.85 * mullion ) * ( 1.0 - 0.9 * plinth );
      // One of the painted signs in signs.ts.
      vec2 board = vec2( wide * 0.5 - 0.06, 0.36 ), p = q - vec2( 0.0, 2.62 + ( tall - 2.62 ) * 0.42 - 0.05 );
      float sign = inside( p, board, soft );
      vec2 cells = vec2( ${SHOPFRONTS.across}.0, ${SHOPFRONTS.down}.0 ), each = 1.0 / ( 2.0 * board * cells );
      float pick = floor( chance( id.yx + floor( seed * 613.0 ) ) * cells.x * cells.y );
      vec2 on2 = clamp( p / board * 0.5 + 0.5, 0.01, 0.99 );
      vec3 painted = textureGrad( signs, ( vec2( mod( pick, cells.x ), floor( pick / cells.x ) ) + on2 ) / cells, dFdx( onWall.xy ) * each, dFdy( onWall.xy ) * each ).rgb;
      c = mix( c, painted * 0.8, sign );
      if ( r >= shut ) roomLight = mix( roomLight, painted * ( plaza ? 1.5 : 1.0 ), sign );
    } else if ( ! office && v < 2.3 && abs( id.x - floor( fract( seed * 5.7 ) * bays ) ) < 0.5 ) {
      vec2 q = vec2( m.x, v - 1.1 );
      float door = inside( q, vec2( 0.55, 1.1 ), soft );
      c = mix( wall, vec3( 0.13, 0.08, 0.05 ), door );
      roomLight *= 1.0 - door;
      glazed.x *= 1.0 - door;
      c = mix( c, vec3( 0.2, 0.13, 0.085 ), inside( vec2( abs( q.x ) - 0.27, abs( q.y ) - 0.5 ), vec2( 0.18, 0.36 ), soft ) );
    }
    return c;
  }`
