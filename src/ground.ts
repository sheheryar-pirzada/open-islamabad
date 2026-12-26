/**
 * What the ground is made of. Near the player a plan of the surfaces is drawn (see detail.ts),
 * and the shader here turns it into grass, soil, paving and asphalt. Blades of grass stand on
 * the same plan, so they stop where the grass does.
 */
import * as THREE from 'three'
import { trenchShader } from './underpass.ts'
import { wind } from './kit.ts'
import { TRACE_PARS } from './reflections.ts'
import { loadPhotos, plainPhotos } from './photos.ts'
import type { World } from './world.ts'

/**
 * Surfaces as colours on the plan: red is how thick the grass is, green paving, blue asphalt,
 * white the lines painted on asphalt, magenta water, cyan gravel, and black bare soil.
 * The amber lines along the edges of main roads are a white with less green in it, so that
 * they blend into the asphalt beside them without looking like anything else on the way.
 * Gravel next to grass needs a little soil between, as red and cyan blend to look like a marking.
 */
export const SURFACE = {
  soil: '#000', paving: '#0f0', asphalt: '#00f', marking: '#fff', edge: '#f9f', water: '#f0f', gravel: '#0ff',
  grass: (thickness: number) => `rgb(${Math.round(thickness * 255)},0,0)`,
}
/** Thickness of grass where the map says nothing. */
export const WILD = 0.3
const AREA_GRASS = [0.42, 0, 0.12, 0.72, 0.95, 0.7, 0, 0.9, 0]
export const areaSurface = (kind: number) =>
  kind === 1 ? SURFACE.paving : kind === 8 ? SURFACE.water : SURFACE.grass(AREA_GRASS[kind])

const LUSH = '#697f49'
const DRY = '#8b8b60'
const SOIL = '#9c9176'
const PAVING = '#a29c91'
/** Sun-bleached and a little brown, going by dashcam pictures of Srinagar Highway and 7th Avenue. */
export const ASPHALT = '#726e65'
/** The paint along the edges of main roads. */
export const AMBER = '#dd9a35'
const WATER = '#5d7f8e'
const GRAVEL = '#9a8d74'
/** The same surfaces for the picture used further away. */
export const FAR_VERGE = '#7b8652'
export const FAR_PAVING = PAVING
export const FAR_GRAVEL = GRAVEL

/** What runs beside a road: strips reaching `out` metres from its edge, widest first. */
export interface Strip { surface: 'verge' | 'paving' | 'gravel'; out: number }
export function roadside(kind: number, width: number, hilly: boolean): Strip[] {
  if (hilly) return kind < 3 ? [{ surface: 'gravel', out: width < 5 ? 0.6 : 1.7 }] : []
  if (kind === 0) return [{ surface: 'paving', out: 7 }, { surface: 'verge', out: 5 }]
  if (kind === 1) return [{ surface: 'verge', out: 5 }, { surface: 'paving', out: 2.1 }]
  return kind === 2 && width >= 5 ? [{ surface: 'verge', out: 2.2 }] : []
}
export const kerbed = (kind: number, width: number, hilly: boolean) => !hilly && (kind < 2 || (kind === 2 && width >= 6))

/** A rectangle of drive or front lawn, in world metres. */
export interface Patch { x: number; z: number; w: number; d: number; angle: number; surface: string }

const NOISE = 256

/** Repeating noise. Red is broad and cloudy, green is grit, and blue is a mat of short blades. */
function makeNoise(anisotropy: number): THREE.DataTexture {
  let seed = 7
  const random = () => {
    seed = (seed + 0x6d2b79f5) >>> 0
    let t = Math.imul(seed ^ (seed >>> 15), seed | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const layers = [0, 1, 2].map(() => new Float32Array(NOISE * NOISE))
  const cloud = (out: Float32Array, cells: number, strength: number) => {
    const grid = Float32Array.from({ length: cells * cells }, random)
    const step = cells / NOISE
    const ease = (t: number) => t * t * (3 - 2 * t)
    for (let j = 0; j < NOISE; j++) {
      for (let i = 0; i < NOISE; i++) {
        const [u, v] = [Math.floor(i * step), Math.floor(j * step)]
        const [a, b] = [ease(i * step - u), ease(j * step - v)]
        const g = (x: number, y: number) => grid[((v + y) % cells) * cells + ((u + x) % cells)]
        out[j * NOISE + i] += strength * (g(0, 0) * (1 - a) * (1 - b) + g(1, 0) * a * (1 - b) + g(0, 1) * (1 - a) * b + g(1, 1) * a * b)
      }
    }
  }
  for (const [cells, strength] of [[4, 1], [8, 0.7], [16, 0.45], [32, 0.28], [64, 0.16]]) cloud(layers[0], cells, strength)
  for (const [cells, strength] of [[64, 0.6], [128, 1], [256, 0.8]]) cloud(layers[1], cells, strength)
  for (let blade = 0; blade < 9000; blade++) {
    const [x, y, turn, tone] = [random() * NOISE, random() * NOISE, random() * 6.283, 0.15 + (blade / 9000) * 0.4 + random() * 0.45]
    for (let k = 0; k < 9; k++) {
      const [i, j] = [Math.floor(x + Math.cos(turn) * k) & (NOISE - 1), Math.floor(y + Math.sin(turn) * k) & (NOISE - 1)]
      layers[2][j * NOISE + i] = tone * (0.6 + k * 0.05)
    }
  }
  const data = new Uint8Array(NOISE * NOISE * 4).fill(255)
  layers.forEach((layer, c) => {
    // Every layer averages one half, so nothing changes shade as it fades out with distance.
    const mean = layer.reduce((a, b) => a + b) / layer.length
    const spread = Math.sqrt(layer.reduce((a, b) => a + (b - mean) ** 2, 0) / layer.length)
    layer.forEach((v, i) => { data[i * 4 + c] = THREE.MathUtils.clamp(0.5 + ((v - mean) / spread) * 0.19, 0, 1) * 255 })
  })
  const texture = new THREE.DataTexture(data, NOISE, NOISE)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = anisotropy
  texture.needsUpdate = true
  return texture
}

/** Shared by the terrain and the blades standing on it. */
export const groundUniforms = {
  detailMap: { value: null as THREE.Texture | null },
  detailCentre: { value: new THREE.Vector2() },
  detailSize: { value: 1 }, // metres along a side
  detailTexel: { value: 0.2 }, // metres
  detailOn: { value: 0 },
  groundNoise: { value: null as THREE.Texture | null },
  groundPhotos: { value: plainPhotos() },
}

export function prepareGround(anisotropy: number) {
  groundUniforms.groundNoise.value = makeNoise(anisotropy)
  loadPhotos(anisotropy).then((photos) => {
    groundUniforms.groundPhotos.value.dispose()
    groundUniforms.groundPhotos.value = photos
  }).catch(console.warn) // and the ground stays plainer
}

const vec3 = (colour: string) => {
  const { r, g, b } = new THREE.Color(colour)
  return `vec3( ${r.toFixed(4)}, ${g.toFixed(4)}, ${b.toFixed(4)} )`
}

const SHARED = /* glsl */`
  uniform sampler2D detailMap, groundNoise;
  uniform vec2 detailCentre; uniform float detailOn, detailSize, detailTexel;
  vec2 planAt( vec2 at ) { vec2 p = ( at - detailCentre ) / detailSize; return vec2( p.x + 0.5, 0.5 - p.y ); }
  // Turned and sized so that the repeats of one layer never line up with another.
  vec2 patchAt( vec2 at ) { return mat2( 0.8, 0.6, -0.6, 0.8 ) * at / 61.0; }
  vec2 clumpAt( vec2 at ) { return mat2( 0.96, -0.28, 0.28, 0.96 ) * at / 13.0; }
  // How much of the soil is hidden by grass of some thickness.
  float growth( float thick, float patches, float clumps ) {
    return smoothstep( 0.2, 0.76, thick + ( patches - 0.5 ) * 0.9 + ( clumps - 0.5 ) * 0.8 );
  }
  vec3 turf( float thick, float patches, float clumps ) {
    return mix( ${vec3(DRY)}, ${vec3(LUSH)}, smoothstep( 0.25, 0.95, thick + ( patches - 0.5 ) * 0.5 + ( clumps - 0.5 ) * 0.4 ) );
  }
  // Hillsides are green in the wide view, so they are grassy close up too.
  float thickness( float mapped, vec3 natural ) {
    return max( mapped, 0.8 * smoothstep( 1.0, 1.35, natural.g / max( natural.r, 0.01 ) ) );
  }`

export const SURFACE_PARS = /* glsl */`${SHARED}
  ${TRACE_PARS}
  uniform highp sampler2DArray groundPhotos;
  float relief = 0.0; // height of the surface in metres, for the light to catch
  vec2 tilted = vec2( 0.0 ); // how far its grain leans east and south
  vec2 stepX, stepY; // metres to the next pixel, worked out before any choice is made
  float proud = 0.5; // how high its grain stands, from 0 to 1
  // One of the photographs, turned and laid so many metres wide: light, height and lean. They even out in the distance, where near reaches 0.
  vec4 photo( vec2 at, float which, float wide, mat2 turn, float near ) {
    mat2 lay = turn / wide;
    vec4 t = textureGrad( groundPhotos, vec3( lay * at, which ), lay * stepX, lay * stepY );
    return vec4( mix( 0.5, t.x, near ), mix( 0.5, t.y, near ), ( ( t.zw * 2.0 - 1.0 ) * turn ) * near );
  }
  // The same laid twice over, one way in some places and another in others, so that it is not seen to repeat.
  vec4 scattered( vec2 at, float which, float wide, float where, float near ) {
    float other = smoothstep( 0.42, 0.58, where );
    vec4 a = vec4( 0.0 ), b = vec4( 0.0 );
    if ( other < 1.0 ) a = photo( at, which, wide, mat2( 0.8, 0.6, -0.6, 0.8 ), near );
    if ( other > 0.0 ) b = photo( at + 0.37 * wide, which, wide, mat2( -0.28, 0.96, -0.96, -0.28 ), near );
    return mix( a, b, other );
  }
  // How much lighter or darker than usual. Pale stones are a little warmer than dark ones.
  vec3 toned( float light, float warmth ) { return 4.0 * light * light * ( 1.0 + warmth * ( light - 0.5 ) * vec3( 1.0, 0.1, -1.2 ) ); }
  vec2 ripple( vec2 p, vec2 e ) {
    return vec2( texture2D( groundNoise, p + e.xy ).r - texture2D( groundNoise, p - e.xy ).r, texture2D( groundNoise, p + e.yx ).r - texture2D( groundNoise, p - e.yx ).r );
  }
  float watery = 0.0, slick = 0.0; // how far it is open water, or hard ground that shines when wet
  // Between two surfaces the plan is a ramp one of its pixels wide. Cut it where they meet.
  float cut( float v, float middle, float zoom ) {
    float soft = clamp( zoom * 0.6, 0.04, 0.5 );
    return mix( smoothstep( middle - soft, middle + soft, v ), v, smoothstep( 0.6, 1.6, zoom ) );
  }
  float dice( vec2 p ) { p = fract( p * vec2( 0.1031, 0.1130 ) + 0.27 ); p += dot( p, p.yx + 33.33 ); return fract( ( p.x + p.y ) * p.x ); }
  bool tarred( vec2 at ) { vec3 p = textureLod( detailMap, planAt( at ), 0.0 ).rgb; return p.b - max( p.r, p.g ) > 0.75; }
  // Manhole covers, patches, oil and tyre marks. Each square of road has one of them at most, clear of its sides.
  vec3 marked( vec3 c, vec2 at, float grain2, float pixel, float near ) {
    mat2 grid = mat2( 0.8419, 0.5396, -0.5396, 0.8419 ); // as the streets are laid out
    vec2 g = grid * at / 11.0, id = floor( g );
    float luck = dice( id ), size = dice( id + 41.3 );
    if ( luck > 0.62 ) return c;
    vec2 middle = id + 0.34 + 0.32 * vec2( dice( id + 7.7 ), dice( id + 19.1 ) ), d = ( g - middle ) * 11.0;
    if ( max( abs( d.x ), abs( d.y ) ) > 3.6 ) return c;
    vec2 on = middle * 11.0 * grid;
    if ( ! tarred( on ) ) return c;
    if ( ! ( tarred( on + vec2( 7.0, 0.0 ) * grid ) && tarred( on - vec2( 7.0, 0.0 ) * grid ) ) ) d = d.yx; // along the road is x
    float soft = pixel + 0.006, rough = texture2D( groundNoise, at / 2.9 ).r - 0.5;
    if ( luck < 0.09 ) {
      float r = length( d ), cover = 1.0 - smoothstep( 0.32 - soft, 0.32 + soft, r );
      vec2 stud = abs( fract( d * 14.0 ) - 0.5 );
      float raised = smoothstep( 0.18, 0.3, max( stud.x, stud.y ) ) * ( 1.0 - smoothstep( 0.01, 0.04, pixel ) );
      vec3 iron = vec3( 0.105, 0.098, 0.09 ) * ( 0.75 + 0.55 * raised + 0.5 * rough );
      c = mix( c, c * 1.22, ( 1.0 - smoothstep( 0.5 - soft, 0.5 + soft, r ) ) * near ); // set in concrete
      c = mix( c, iron, cover * near );
      return c * ( 1.0 - 0.6 * near * ( 1.0 - smoothstep( 0.012, 0.03 + pixel, abs( r - 0.335 ) ) ) );
    }
    if ( luck < 0.3 ) {
      vec2 e = abs( d + 0.22 * rough * vec2( 1.0, -1.0 ) + 0.05 * grain2 ) - vec2( 0.7 + 1.9 * size, 0.5 + 0.7 * dice( id + 3.3 ) );
      float out2 = max( e.x, e.y ), laid = 1.0 - smoothstep( - soft - 0.03, soft + 0.03, out2 );
      c *= mix( 1.0, 0.8 + 0.14 * size, laid * near ); // newer, and darker for it
      return c * ( 1.0 - 0.3 * near * smoothstep( 0.35, 0.65, grain2 + rough ) * ( 1.0 - smoothstep( 0.0, 0.035, abs( out2 ) ) ) * ( 1.0 - smoothstep( 0.01, 0.04, pixel ) ) );
    }
    if ( luck < 0.5 ) return c * ( 1.0 - 0.5 * near * smoothstep( 0.1, 0.75, exp( - dot( d, d ) / ( 0.1 + 0.4 * size ) ) + rough * 0.8 ) );
    float bend = d.y + 0.03 * d.x * d.x * ( size - 0.5 ), tread = abs( abs( bend ) - 0.74 );
    float rubber = ( 1.0 - smoothstep( 0.05, 0.11 + pixel, tread ) ) * smoothstep( 3.5, 1.2, abs( d.x ) );
    return c * ( 1.0 - 0.42 * near * rubber * smoothstep( 0.15, 0.6, grain2 + rough ) );
  }
  vec3 surface( vec2 at, vec3 plan, vec3 natural ) {
    vec2 across = fwidth( at );
    float pixel = max( across.x, across.y ), zoom = pixel / detailTexel;
    float marking = min( plan.r, min( plan.g, plan.b ) );
    // Red and blue without green are water, but the amber lines have some green.
    float excess = min( plan.r, plan.b ) - marking, water = max( excess - 0.7 * marking, 0.0 );
    float amber = excess - water, painted = marking + amber;
    float gravel = min( plan.g, plan.b ) - marking;
    float road = plan.b - water - gravel, paved = plan.g - marking - gravel;
    float loose = max( 1.0 - road - paved - water - gravel, 0.02 );
    float thick = thickness( clamp( ( plan.r - marking - water ) / loose, 0.0, 1.0 ), natural );
    float patches = texture2D( groundNoise, patchAt( at ) ).r;
    vec4 clumps = texture2D( groundNoise, clumpAt( at ) );
    vec4 close = texture2D( groundNoise, at / 1.7 );

    float fine = 1.0 - smoothstep( 0.01, 0.06, pixel );
    // The photographs are looked at only where they can be seen, and only those of what is here.
    stepX = dFdx( at ); stepY = dFdy( at );
    float sharpest = min( length( stepX ), length( stepY ) ), near = 1.0 - smoothstep( 0.02, 0.06, sharpest );
    vec4 grit = vec4( 0.5, 0.5, 0.0, 0.0 );
    vec3 soil = mix( ${vec3(SOIL)}, natural, 0.35 ) * ( 0.84 + 0.38 * clumps.r );
    if ( near > 0.0 && loose > 0.03 && thick < 0.99 ) grit = scattered( at, 2.0, 3.0, clumps.g, near );
    soil *= toned( grit.x, 0.5 );
    vec3 grass = turf( thick, patches, clumps.r ) * ( 0.45 + 0.75 * close.b + 0.35 * clumps.g );
    float covered = growth( thick, patches, clumps.r );
    float hidden = smoothstep( 0.3, 0.7, covered + ( close.b - 0.5 ) * 0.9 * covered * ( 1.0 - covered ) * 4.0 );
    vec3 c = mix( soil, grass, hidden );
    tilted = grit.zw * ( 1.0 - hidden );
    proud = mix( grit.y, 0.5, hidden );

    relief = mix( 0.05 * clumps.r, 0.035 * close.b + 0.09 * clumps.r, covered );

    // Interlocking concrete pavers, square to the city's grid.
    vec4 block = vec4( 0.5, 0.5, 0.0, 0.0 );
    if ( near > 0.0 && paved > 0.01 ) block = photo( at, 1.0, 2.5, mat2( 0.8419, 0.5396, -0.5396, 0.8419 ), near );
    vec3 paving = ${vec3(PAVING)} * ( 0.8 + 0.4 * clumps.r ) * toned( block.x, 0.1 );
    float laid = cut( paved / max( paved + loose, 0.02 ), 0.5, zoom );
    c = mix( c, paving, laid );
    relief *= 1.0 - laid;
    tilted = mix( tilted, block.zw, laid );
    proud = mix( proud, block.y, laid );

    // Loose stones, thinning out unevenly into the grass.
    float strewn = gravel / max( gravel + loose, 0.02 );
    vec4 stones = vec4( 0.5, 0.5, 0.0, 0.0 );
    if ( near > 0.0 && gravel > 0.01 ) stones = scattered( at, 3.0, 2.6, clumps.g, near );
    vec3 shingle = ${vec3(GRAVEL)} * ( 0.8 + 0.45 * clumps.r ) * toned( stones.x, 0.5 );
    float loosely = smoothstep( 0.3, 0.7, strewn + ( stones.y - 0.5 ) * 1.2 * strewn * ( 1.0 - strewn ) * 4.0 );
    c = mix( c, shingle, loosely );
    relief *= 1.0 - loosely;
    tilted = mix( tilted, stones.zw, loosely );
    proud = mix( proud, stones.y, loosely );

    vec3 asphalt = ${vec3(ASPHALT)} * ( 0.81 + 0.38 * patches );
    vec4 tar = vec4( 0.5, 0.5, 0.0, 0.0 );
    if ( near > 0.0 && road > 0.01 ) tar = scattered( at, 0.0, 2.0, patches, near );
    asphalt *= toned( tar.x, 0.2 );
    // Cracks follow the contours of the noise. Dividing by its slope keeps them about a centimetre wide.
    float slope = max( length( vec2( dFdx( clumps.r ), dFdy( clumps.r ) ) ) / pixel, 0.02 );
    float crack = 1.0 - smoothstep( 0.004, 0.014 + pixel, abs( clumps.r - 0.5 + ( close.g - 0.5 ) * 0.012 ) / slope );
    crack *= smoothstep( 0.5, 0.64, texture2D( groundNoise, at / 6.7 + 0.21 ).r ); // in short lengths, and not all round like a map
    if ( near > 0.0 && road > 0.5 ) asphalt = marked( asphalt, at, tar.y, pixel, near );
    asphalt *= 1.0 - 0.3 * crack * smoothstep( 0.55, 0.7, patches ) * ( 1.0 - smoothstep( 0.02, 0.08, pixel ) );
    vec3 paint = mix( vec3( 0.55, 0.54, 0.5 ), ${vec3(AMBER)}, smoothstep( 0.1, 0.3, amber / max( painted, 0.01 ) ) );
    asphalt = mix( asphalt, paint, cut( painted, 0.5, zoom ) * ( 0.55 + 0.5 * close.g ) * ( 0.7 + 0.6 * tar.y ) ); // worn off the stones, and never in the pits
    float driven = cut( road, 0.5, zoom );
    c = mix( c, asphalt, driven );
    relief *= ( 1.0 - driven ) * fine;
    tilted = mix( tilted, tar.zw, driven );
    proud = mix( proud, tar.y, driven );
    slick = max( driven, laid * 0.7 );
    watery = cut( water, 0.5, zoom );
    return mix( c, ${vec3(WATER)}, watery );
  }`

const STEP = 0.19 // metres between tufts
const PATCH = 18 // points along a side of the height patch
const SPACING = 125 / 48 // metres between them, as in benches.ts

/** Four bent blades growing from one point. */
function makeTuft(): THREE.BufferGeometry {
  const position: number[] = []
  const index: number[] = []
  for (let blade = 0; blade < 4; blade++) {
    const turn = blade * 2.4
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
    const out = 0.03 + 0.022 * blade
    const tall = 1 - blade * 0.11
    const lean = 0.05 + 0.018 * blade
    const v = position.length / 3
    for (const [side, up] of [[-1, 0], [1, 0], [-0.7, 0.55], [0.7, 0.55], [0, 1]]) {
      const reach = out + lean * up * up
      position.push(cos * reach - sin * side * 0.007, up * tall, sin * reach + cos * side * 0.007)
    }
    index.push(v, v + 1, v + 2, v + 2, v + 1, v + 3, v + 2, v + 3, v + 4)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setIndex(index)
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(position.map((_, i) => Number(i % 3 === 1)), 3))
  return geometry
}

/** Grass around the camera. Each tuft has a fixed place in the world, worked out on the graphics card. */
export class Grass {
  mesh: THREE.Mesh
  private world: World
  private heights = new Float32Array(PATCH * PATCH)
  private uniforms
  private corner = ''

  constructor(world: World) {
    this.world = world
    const reach = matchMedia('(pointer: coarse)').matches ? 8 : 18
    const map = new THREE.DataTexture(this.heights, PATCH, PATCH, THREE.RedFormat, THREE.FloatType)
    this.uniforms = {
      wind,
      eye: { value: new THREE.Vector2() },
      reach: { value: reach },
      heightMap: { value: map },
      heightCorner: { value: new THREE.Vector2() },
      heightCell: { value: SPACING },
    }
    const spots: number[] = []
    const n = Math.ceil(reach / STEP)
    for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) if (Math.hypot(i, j) <= n) spots.push(i, j)
    const tuft = makeTuft()
    const geometry = new THREE.InstancedBufferGeometry()
    geometry.setIndex(tuft.index)
    geometry.setAttribute('position', tuft.attributes.position)
    geometry.setAttribute('normal', tuft.attributes.normal)
    geometry.setAttribute('spot', new THREE.InstancedBufferAttribute(new Float32Array(spots), 2))
    geometry.instanceCount = spots.length / 2
    const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide })
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, groundUniforms, this.uniforms)
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${GRASS_PARS}\n${trenchShader(world.underpasses, 2.7, world.flyovers)}`)
        .replace('#include <begin_vertex>', GRASS_VERTEX)
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 blade;')
        .replace('#include <color_fragment>', 'diffuseColor.rgb = blade;')
        // Lit like the ground beneath, whichever side is seen.
        .replace('#include <normal_fragment_begin>',
          THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'))
    }
    this.mesh = new THREE.Mesh(geometry, material)
    this.mesh.frustumCulled = false
    this.mesh.receiveShadow = true
  }

  update(camera: THREE.Vector3) {
    const { world, uniforms } = this
    this.mesh.visible = groundUniforms.detailOn.value > 0.5 &&
      camera.y - world.ground(camera.x, camera.z) < uniforms.reach.value * 0.8
    if (!this.mesh.visible) return
    uniforms.eye.value.set(camera.x, camera.z)
    const { x0, z0 } = world.info
    const [i, j] = [camera.x - x0, camera.z - z0].map((v) => Math.floor(v / SPACING) - PATCH / 2 + 1)
    if (this.corner === `${i},${j}`) return
    this.corner = `${i},${j}`
    for (let k = 0; k < PATCH * PATCH; k++) {
      this.heights[k] = world.ground(x0 + (i + (k % PATCH)) * SPACING, z0 + (j + Math.floor(k / PATCH)) * SPACING)
    }
    uniforms.heightCorner.value.set(x0 + i * SPACING, z0 + j * SPACING)
    uniforms.heightMap.value.needsUpdate = true
  }
}

const GRASS_PARS = /* glsl */`${SHARED}
  attribute vec2 spot; varying vec3 blade;
  uniform sampler2D heightMap; uniform vec2 eye, heightCorner; uniform float reach, heightCell, wind;
  vec2 scatter( vec2 p ) {
    vec3 q = fract( vec3( p.xyx ) * vec3( 0.1031, 0.1030, 0.0973 ) ); q += dot( q, q.yzx + 33.33 );
    return fract( ( q.xx + q.yz ) * q.zy );
  }
  // The same triangles as the ground, levelled or not.
  float heightAt( vec2 at ) {
    vec2 p = ( at - heightCorner ) / heightCell, i = floor( p ), f = p - i; ivec2 c = ivec2( i );
    float a = texelFetch( heightMap, c + ivec2( 1, 0 ), 0 ).r, b = texelFetch( heightMap, c + ivec2( 0, 1 ), 0 ).r;
    if ( f.x + f.y <= 1.0 ) { float h = texelFetch( heightMap, c, 0 ).r; return h + ( a - h ) * f.x + ( b - h ) * f.y; }
    float h = texelFetch( heightMap, c + ivec2( 1, 1 ), 0 ).r; return h + ( b - h ) * ( 1.0 - f.x ) + ( a - h ) * ( 1.0 - f.y );
  }`

const GRASS_VERTEX = /* glsl */`
  vec2 home = floor( eye / ${STEP.toFixed(2)} ) + spot, luck = scatter( home );
  vec2 at = ( home + luck ) * ${STEP.toFixed(2)};
  vec3 plan = textureLod( detailMap, planAt( at ), 0.0 ).rgb;
  float patches = textureLod( groundNoise, patchAt( at ), 0.0 ).r, clumps = textureLod( groundNoise, clumpAt( at ), 1.0 ).r;
  float grown = growth( plan.r, patches, clumps ) * ( 1.0 - smoothstep( 0.05, 0.3, max( plan.g, plan.b ) ) );
  float size = step( 0.25 + 0.5 * luck.x, grown ) * ( 1.0 - smoothstep( 0.6, 1.0, distance( at, eye ) / reach ) );
  if ( inTrench( at, false ) ) size = 0.0; // the heights there are too coarse to stand on
  // Parks are mown. Verges and rough ground are taller and more uneven.
  float tall = mix( 0.2, 0.1, smoothstep( 0.72, 0.9, plan.r ) ) * ( 0.55 + 0.9 * luck.y );
  float turn = luck.x * 40.0;
  vec2 flat2 = mat2( cos( turn ), sin( turn ), -sin( turn ), cos( turn ) ) * position.xz * size;
  float sway = position.y * position.y * tall * 0.25;
  flat2 += sway * vec2( sin( wind * 1.7 + at.x * 0.6 ), cos( wind * 1.3 + at.y * 0.5 ) );
  vec3 transformed = vec3( at.x + flat2.x, heightAt( at ) - 0.01 + position.y * tall * size, at.y + flat2.y );
  blade = turf( plan.r, patches, clumps ) * ( 0.55 + 0.85 * position.y ) * ( 0.85 + 0.3 * luck.y );`


/** Bends the way the ground faces to follow its relief. Goes after the normal is known. */
export const RELIEF_FRAGMENT = /* glsl */`
  {
    vec3 px = dFdx( vViewPosition ), py = dFdy( vViewPosition ); // these point away from the surface point, so signs cancel
    vec3 rx = cross( py, normal ), ry = cross( normal, px );
    float area = dot( px, rx );
    vec3 slope = sign( area ) * ( dFdx( relief ) * rx + dFdy( relief ) * ry );
    float size = max( length( slope ), 1e-6 );
    slope *= min( 1.0, 0.9 * abs( area ) / size ); // no steeper than the light can make sense of
    normal = normalize( abs( area ) * normal + slope );
    normal = normalize( normal + mat3( viewMatrix ) * vec3( tilted.x, 0.0, tilted.y ) );
  }`

/**
 * Roads and paving shine a little towards a low sun, as rough as they are. Goes after what works out the light, whose
 * plain surfaces are dull from every side.
 */
export const GLOSS_PARS = /* glsl */`
  void RE_Direct_Ground( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
    RE_Direct_Lambert( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
    float lit = saturate( dot( geometryNormal, directLight.direction ) );
    if ( slick < 0.01 || lit <= 0.0 ) return;
    vec3 between = normalize( directLight.direction + geometryViewDir );
    float rough = mix( 0.68, 0.4, wet ), a = rough * rough, a2 = a * a;
    float nh = saturate( dot( geometryNormal, between ) ), nv = max( dot( geometryNormal, geometryViewDir ), 0.02 );
    float d = nh * nh * ( a2 - 1.0 ) + 1.0;
    float seen = 0.5 / ( lit * sqrt( nv * nv * ( 1.0 - a2 ) + a2 ) + nv * sqrt( lit * lit * ( 1.0 - a2 ) + a2 ) );
    float fresnel = 0.04 + 0.96 * pow( 1.0 - saturate( dot( geometryViewDir, between ) ), 5.0 );
    reflectedLight.directDiffuse += directLight.color * lit * slick * fresnel * seen * a2 / ( PI * d * d );
  }
  #undef RE_Direct
  #define RE_Direct RE_Direct_Ground`

/** Lakes, streams and wet roads, which reflect the sky. Goes in place of the last step of lighting. */
export const SHINE_FRAGMENT = /* glsl */`
  {
    vec3 eye = normalize( vViewPosition );
    float off = length( vViewPosition );
    // Ripples: two sets crossing, calmer in the distance, where they are too small to see.
    float rough = clamp( 0.35 + 0.09 * length( breeze ), 0.35, 1.1 );
    vec2 along = normalize( breeze + 0.01 );
    vec2 one = groundAt / 9.0 - along * seconds * 0.045, two = mat2( 0.6, 0.8, -0.8, 0.6 ) * groundAt / 3.7 - along * seconds * 0.09;
    vec2 e = vec2( 0.012, 0.0 );
    // The nearer set fades out before its repeats line up in the distance, and a long swell takes over.
    vec2 three = mat2( 0.28, -0.96, 0.96, 0.28 ) * groundAt / 71.0 - along * seconds * 0.02;
    vec2 lean = ripple( one, e ) * ( 1.0 - 0.85 * smoothstep( 120.0, 700.0, off ) ) + 0.8 * ripple( two, e ) * ( 1.0 - smoothstep( 40.0, 260.0, off ) )
      + 0.4 * ripple( three, e );
    float calm = 1.0 / ( 1.0 + off * 0.0012 );
    // Gusts roughen the water in long streaks.
    float gust = texture2D( groundNoise, ( groundAt - along * seconds * 1.6 ) * mat2( along.x, along.y * 3.0, along.y, - along.x * 3.0 ) / 900.0 ).r;
    calm *= 0.5 + 1.1 * gust;
    // Puddles lie in the hollows of roads and pavements.
    float hollow = texture2D( groundNoise, groundAt / 23.0 ).r * 0.7 + texture2D( groundNoise, clumpAt( groundAt ) ).r * 0.3 + ( 0.5 - proud ) * 0.1;
    float puddle = slick * wet * smoothstep( 0.62 - 0.12 * wet, 0.68, hollow );
    // Rings spread from where the drops land, on puddles and open water alike.
    vec2 rings = pour > 0.01 && off < 26.0 ? ( ringed( groundAt * 3.1, 0.0 ) + ringed( groundAt * 2.3 + 7.7, 0.5 ) ) * pour * 0.2 * ( 1.0 - smoothstep( 8.0, 26.0, off ) ) : vec2( 0.0 );
    lean += rings / ( rough * calm * 2.4 );
    vec3 flat3 = normalize( ( viewMatrix * vec4( lean.x * rough * calm * 2.4, 1.0, lean.y * rough * calm * 2.4, 0.0 ) ).xyz );
    // A film of water evens out the grain beneath it, and lies almost flat in a puddle.
    vec3 filmed = normalize( mix( normal, normalize( vNormal ), 0.8 * slick * wet ) );
    vec3 facing = normalize( mix( filmed, normalize( mix( flat3, normalize( vNormal ), ( 1.0 - watery ) * ( 0.35 + 0.6 * smoothstep( 8.0, 60.0, off ) ) ) ), max( watery, puddle * 0.9 ) ) );
    vec3 way = inverseTransformDirection( reflect( - eye, facing ), viewMatrix );
    way.y = abs( way.y );
    float graze = pow( 1.0 - clamp( dot( facing, eye ), 0.0, 1.0 ), 5.0 );
    vec3 deep = vec3( 0.022, 0.05, 0.052 ) * ( 0.15 + 0.85 * day );
    outgoingLight = mix( outgoingLight, deep, watery * 0.86 );
    float mirror = max( watery * ( 0.03 + mix( 0.8, 0.5, gust ) * graze ), max( puddle * ( 0.05 + 0.75 * graze ), slick * wet * ( 0.03 + 0.42 * graze ) ) );
    if ( mirror > 0.004 ) {
      vec3 shown = skyLight( way, mix( 900.0, 160.0, min( off / 1500.0, 1.0 ) ), 7.0 * watery + 2.0 * puddle );
      if ( off < 1200.0 ) {
        vec4 found = traced( vec3( groundAt.x, groundY + 0.06, groundAt.y ), way, mix( 130.0, 900.0, watery ), 0.7 + 1.0 * ( 1.0 - max( watery, puddle ) ) );
        shown = mix( shown, found.rgb, found.a * ( 1.0 - smoothstep( 800.0, 1200.0, off ) ) );
      }
      outgoingLight = mix( outgoingLight, shown, mirror );
    }
  }
  #include <opaque_fragment>`
