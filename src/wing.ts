/**
 * The paraglider: a wing of cells blown up by the wind, the lines down from it, and the harness the
 * pilot sits in. It faces -z. The brakes pull the back edge down, and the tips fold under to come down fast.
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Person } from './avatar.ts'
import { DAY } from './daylight.ts'

const { smoothstep, lerp } = THREE.MathUtils
const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)

const COLOURS = { cream: '#f1ece0', orange: '#e0562a', teal: '#1f7480', deep: '#123f49' }

// --- the shape of the wing ----------------------------------------------------------------

const CELLS = 42
const HALF = CELLS / 2
const [SPREAD, WIDE, TALL, BASE] = [1.1, 5.6, 5.1, 1.5] // the arch: how far round it goes, its two radii, and its middle above the pilot's chest
const CHORD = 2.75 // front to back, in the middle
const HINGE = 0.64 // where the tips fold, from the middle to the end
const MOUTH = [0.008, 0.085] // how far back the openings that let the air in begin and end
const GLSL = (x: number) => x.toFixed(4)

const angle = (t: number) => SPREAD * t * (1.08 - 0.08 * t * t)
const chord = (t: number) => CHORD * Math.sqrt(1 - 0.84 * t * t)
const centre = (t: number) => new THREE.Vector2(WIDE * Math.sin(angle(t)), BASE + TALL * Math.cos(angle(t)))
const outward = (t: number) => new THREE.Vector2(TALL * Math.sin(angle(t)), WIDE * Math.cos(angle(t))).normalize()

/** A place on the wing at rest: `t` from -1 at the left tip to 1, `v` from the front to the back, `off` metres out from the middle of it. */
function rest(t: number, v: number, off: number): THREE.Vector3 {
  const [c, n] = [centre(t), outward(t)]
  return at(c.x + n.x * off, c.y + n.y * off, (v - 0.4) * chord(t) + 0.3 * t ** 4)
}

/** How far a rib reaches above and below, as a share of its length. */
function rib(t: number, v: number, upper: boolean): number {
  const thick = 0.175 * (1 - 0.45 * t ** 4)
  const half = 5 * thick * (0.2969 * Math.sqrt(v) - 0.126 * v - 0.3516 * v ** 2 + 0.2843 * v ** 3 - 0.1036 * v ** 4)
  const camber = v < 0.35 ? (0.035 / 0.35 ** 2) * (0.7 * v - v * v) : (0.035 / 0.65 ** 2) * (0.3 + 0.7 * v - v * v)
  return camber + (upper ? half : -half)
}

/** What the brakes and the fold do to the wing. The same sum is done in `BEND` for the shader, so change both. */
interface Bend { left: number; right: number; fold: number }

function bend(p: THREE.Vector3, t: number, v: number, { left, right, fold }: Bend): THREE.Vector3 {
  const [s, side, n] = [Math.abs(t), Math.sign(t), outward(t)]
  const k = smoothstep(v, 0.6, 1)
  const down = (t < 0 ? left : right) * smoothstep(s, 0.02, 0.6) * (1 - 0.6 * smoothstep(s, 0.85, 1)) * k * k * 0.22 * chord(t)
  p.x -= n.x * down
  p.y -= n.y * down
  p.z -= down * 0.35 * k
  const over = fold * smoothstep(s, HINGE, HINGE + 0.07)
  if (over > 0) {
    const c = centre(t)
    const slack = ((p.x - c.x) * n.x + (p.y - c.y) * n.y) * 0.5 * over
    const [h, hn] = [centre(HINGE * side), outward(HINGE * side)]
    const [hx, hy] = [h.x - hn.x * 0.08, h.y - hn.y * 0.08]
    const [x, y, turn] = [p.x - n.x * slack - hx, p.y - n.y * slack - hy, -side * over * 1.75]
    p.x = hx + x * Math.cos(turn) - y * Math.sin(turn)
    p.y = hy + x * Math.sin(turn) + y * Math.cos(turn)
    p.z += 0.3 * over * (s - HINGE)
  }
  return p
}

const BEND = /* glsl */`
  attribute vec3 panel; uniform vec2 brake; uniform float fold, flap;
  float arcAngle( float t ) { return ${GLSL(SPREAD)} * t * ( 1.08 - 0.08 * t * t ); }
  vec2 arcCentre( float t ) { float a = arcAngle( t ); return vec2( ${GLSL(WIDE)} * sin( a ), ${GLSL(BASE)} + ${GLSL(TALL)} * cos( a ) ); }
  vec2 arcOut( float t ) { float a = arcAngle( t ); return normalize( vec2( ${GLSL(TALL)} * sin( a ), ${GLSL(WIDE)} * cos( a ) ) ); }
  void bend( inout vec3 p, inout vec3 facing ) {
    float t = panel.x / ${GLSL(HALF)}, v = panel.y, s = abs( t ), side = sign( t );
    vec2 n = arcOut( t );
    float k = smoothstep( 0.6, 1.0, v );
    float pull = ( t < 0.0 ? brake.x : brake.y ) * smoothstep( 0.02, 0.6, s ) * ( 1.0 - 0.6 * smoothstep( 0.85, 1.0, s ) );
    float down = pull * k * k * 0.22 * ${GLSL(CHORD)} * sqrt( 1.0 - 0.84 * t * t );
    p.xy -= n * down;
    p.z -= down * 0.35 * k;
    facing.z += dot( facing.xy, n ) * pull * k * 0.95;
    // The back edge is never quite still, and folded tips shake.
    float over = fold * smoothstep( ${GLSL(HINGE)}, ${GLSL(HINGE + 0.07)}, s );
    p.xy += n * sin( flap * 21.0 + panel.x * 1.9 ) * sin( flap * 8.3 - panel.x * 0.7 ) * ( 0.007 + 0.03 * over ) * smoothstep( 0.75, 1.0, v );
    if ( over > 0.0 ) {
      p.xy -= n * dot( p.xy - arcCentre( t ), n ) * 0.5 * over;
      vec2 hinge = arcCentre( ${GLSL(HINGE)} * side ) - arcOut( ${GLSL(HINGE)} * side ) * 0.08;
      float turn = - side * over * 1.75;
      mat2 swing = mat2( cos( turn ), sin( turn ), - sin( turn ), cos( turn ) );
      p.xy = hinge + swing * ( p.xy - hinge );
      p.z += 0.3 * over * ( s - ${GLSL(HINGE)} );
      facing.xy = swing * facing.xy;
    }
    facing = normalize( facing );
  }`

/**
 * The skin over every cell, open at the front, and the ribs between them. `panel` says where each corner
 * is, for the shader: the cell, counted from the middle, how far back, and 1 for skin or 0 for the ribs inside.
 */
function canopyGeometry(): THREE.BufferGeometry {
  const [position, panel, index]: number[][] = [[], [], []]
  const put = (p: THREE.Vector3, cell: number, v: number, skin: number) => {
    position.push(p.x, p.y, p.z)
    panel.push(cell, v, skin)
    return position.length / 3 - 1
  }
  const ACROSS = 6
  const curve = (n: number, f: (k: number) => number) => Array.from({ length: n + 1 }, (_, i) => f(i / n))
  // Closer together round the front, where it curves most. Over the top from the back, round the nose, and then from the openings to the back.
  const top = curve(22, (k) => (1 - k) ** 2).map((v) => [v, 1])
  const strips = [[...top, [MOUTH[0] * 0.4, -1], [MOUTH[0], -1]], curve(14, (k) => lerp(MOUTH[1], 1, k ** 1.3)).map((v) => [v, -1])]
  for (let c = 0; c < CELLS; c++) {
    for (const strip of strips) {
      const first = position.length / 3
      for (const [v, side] of strip) {
        for (let i = 0; i <= ACROSS; i++) {
          const cell = c - HALF + i / ACROSS
          const t = cell / HALF
          const round = 1 - (2 * i / ACROSS - 1) ** 2
          // Air pushes the skin out between the ribs, and only every other rib is held down by lines.
          const puff = (side > 0 ? 0.042 : 0.03) * round * (0.35 + 0.65 * (1 - v ** 3)) * smoothstep(v, -0.03, 0.06) * (1 - 0.35 * Math.abs(t))
          const held = Math.abs(cell) % 2
          const loose = 0.014 * (1 - Math.min(held, 2 - held)) * (1 - v)
          const off = rib(t, v, side > 0) * chord(t) + side * puff + loose
          put(rest(t, v === 1 ? 1 - 0.006 * round : v, off), cell, v, 1)
        }
      }
      const wide = ACROSS + 1
      for (let j = 0; j < strip.length - 1; j++) {
        for (let i = 0; i < ACROSS; i++) {
          const a = first + j * wide + i
          index.push(a, a + 1, a + wide, a + 1, a + wide + 1, a + wide)
        }
      }
    }
  }
  const skins = panel.length / 3
  // Ribs show in the openings, as far in as the light goes. The two at the ends close the tips.
  for (let c = -HALF; c <= HALF; c++) {
    const end = Math.abs(c) === HALF
    const t = c / HALF
    const along = curve(end ? 14 : 6, (k) => (end ? 1 : 0.4) * k ** 1.6)
    const first = position.length / 3
    for (const v of along) for (const upper of [true, false]) put(rest(t, v, rib(t, v, upper) * chord(t)), c, v, end ? 1 : 0)
    for (let j = 0; j < along.length - 1; j++) {
      const a = first + j * 2
      if (c < 0) index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
      else index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  geometry.setAttribute('panel', new THREE.Float32BufferAttribute(panel, 3))
  geometry.setIndex(index)
  geometry.computeVertexNormals() // corners are not shared between cells, so the seams stay sharp
  // A rib comes to a point at both ends, which faces no way at all, so say which way the whole of it does.
  for (let i = skins; i < panel.length / 3; i++) {
    const t = panel[i * 3] / HALF
    const n = outward(t)
    geometry.attributes.normal.setXYZ(i, n.y * (Math.sign(t) || 1), -n.x * (Math.sign(t) || 1), 0)
  }
  return geometry
}

type Uniforms = Record<string, { value: unknown }>

/** Thin cloth in coloured panels. Sunlight comes through to the underside, where the ribs show as shadows. */
function canopyMaterial(uniforms: Uniforms): THREE.Material {
  const material = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.52 })
  const tones = Object.fromEntries(Object.entries(COLOURS).map(([name, colour]) => [name, { value: new THREE.Color(colour) }]))
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, tones, { day: DAY })
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${BEND}\nvarying vec3 spot;`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normal, bent = position;\nbend( bent, objectNormal );\nspot = panel;')
      .replace('#include <begin_vertex>', 'vec3 transformed = bent;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        varying vec3 spot; uniform vec3 cream, orange, teal, deep; uniform float day;
        // Sharp edges and fine lines, however far away: a pixel is only covered as much as it should be.
        float past( float x ) { return clamp( x / max( fwidth( x ), 1e-5 ) + 0.5, 0.0, 1.0 ); }
        float thread( float away, float wide, float px ) { return ( 1.0 - smoothstep( wide, wide + px, away ) ) * min( 1.0, wide * 2.0 / px ); }`)
      .replace('#include <color_fragment>', /* glsl */`
        float s = abs( spot.x ) / ${GLSL(HALF)}, v = spot.y;
        bool inside = spot.z < 0.5 || ! gl_FrontFacing;
        float first = s - 0.24 - 0.2 * v, second = s - 0.82 + 0.27 * v;
        vec3 tone = mix( cream, deep, past( first + 0.026 ) );
        tone = mix( tone, orange, past( first ) );
        tone = mix( tone, cream, past( second + 0.024 ) );
        tone = mix( tone, teal, past( second ) );
        tone = mix( tone, deep, max( past( 0.075 - v ), past( v - 0.972 ) ) );
        // Seams along the ribs, and across the cloth.
        float cellPx = max( fwidth( spot.x ), 1e-4 ), backPx = max( fwidth( v ), 1e-5 );
        float seam = abs( fract( spot.x + 0.5 ) - 0.5 );
        float band = min( abs( v - 0.3 ), abs( v - 0.62 ) );
        float sewn = max( thread( seam, 0.02, cellPx ), 0.6 * thread( band, 0.0022, backPx ) );
        // The weave, close up.
        vec2 weave = abs( fract( vec2( spot.x * 14.0, v * 140.0 ) ) - 0.5 );
        float woven = max( weave.x, weave.y ) > 0.45 ? 1.0 : 0.0;
        woven *= 1.0 - smoothstep( 0.05, 0.25, max( cellPx * 14.0, backPx * 140.0 ) );
        if ( inside ) woven = 0.0;
        tone *= ( 1.0 - 0.3 * sewn ) * ( 1.0 - 0.07 * woven );
        if ( inside ) tone *= mix( 0.5, 0.1, smoothstep( 0.0, 0.2, v ) );
        diffuseColor.rgb = tone;`)
      .replace('#include <normal_fragment_maps>', /* glsl */`
        {
          // Small puckers where the skin is sewn to the ribs.
          float near = exp( - seam * 9.0 ) * ( 1.0 - smoothstep( 0.004, 0.012, backPx ) );
          float pucker = near * sin( v * 210.0 + sin( floor( spot.x + 0.5 ) * 7.3 ) * 9.0 ) * 0.0022;
          vec3 dx = dFdx( - vViewPosition ), dy = dFdy( - vViewPosition );
          vec3 rx = cross( dy, normal ), ry = cross( normal, dx );
          float det = dot( dx, rx ) * faceDirection;
          vec3 slope = sign( det ) * ( dFdx( pucker ) * rx + dFdy( pucker ) * ry );
          normal = normalize( abs( det ) * normal - slope );
        }`)
      .replace('#include <lights_fragment_end>', /* glsl */`#include <lights_fragment_end>
        if ( ! inside ) {
          float ribs = 1.0 - 0.5 * thread( seam, 0.07, cellPx ) - 0.18 * thread( band, 0.006, backPx );
          float glow = 0.3 * day;
          vec3 through = vec3( 0.0 );
          #if NUM_DIR_LIGHTS > 0
            through = directionalLights[ 0 ].color * smoothstep( 0.0, 0.9, - dot( normal, directionalLights[ 0 ].direction ) ) * 0.26;
          #endif
          // Going through the cloth twice makes its colour stronger.
          reflectedLight.directDiffuse += ( tone * glow + tone * mix( vec3( 1.0 ), tone, 0.35 ) * through ) * ribs;
        }`)
  }
  return material
}

/** For its shadow, which has to bend as it does. */
function shadowMaterial(uniforms: Uniforms): THREE.Material {
  const material = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide })
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${BEND}`)
      .replace('#include <begin_vertex>', 'vec3 transformed = position, unused = normal;\nbend( transformed, unused );')
  }
  return material
}

// --- the lines ------------------------------------------------------------------------------

/** The rows of lines: how far back on the wing, the colour, and how far back the strap they come down to is. The brakes are last. */
const ROWS = [
  { v: 0.1, colour: '#a8391f', z: -0.075 },
  { v: 0.33, colour: '#3a4148', z: -0.02 },
  { v: 0.6, colour: '#1b5a64', z: 0.035 },
]
/** The ribs each row holds, from the middle out, in the groups that meet on the way down. */
const HELD = [[[1, 3], [5, 7]], [[9, 11], [13, 15]], [[17, 19], [21]]]
const BRAKED = [[[4, 6], [8, 10], [12, 14, 17]]]
const YELLOW = '#d99a2b'
const TOP = 0.76 // of the straps, above the pilot's chest
const APART = 0.2 // and out to each side

/** Thin lines drawn as ribbons facing the camera. Where one is thinner than a pixel it is fainter instead, so it neither breaks up nor crawls. */
class Lines {
  readonly mesh: THREE.Mesh
  private ends: THREE.InstancedInterleavedBuffer
  private looks: number[] = []
  private used = 0
  private tones: THREE.InstancedBufferAttribute

  constructor(most: number) {
    const geometry = new THREE.InstancedBufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 0, 1, 0, 1, -1, 0, 1, 1, 0], 3))
    geometry.setIndex([0, 2, 1, 1, 2, 3])
    this.ends = new THREE.InstancedInterleavedBuffer(new Float32Array(most * 6), 6).setUsage(THREE.DynamicDrawUsage)
    geometry.setAttribute('from', new THREE.InterleavedBufferAttribute(this.ends, 3, 0))
    geometry.setAttribute('to', new THREE.InterleavedBufferAttribute(this.ends, 3, 3))
    this.tones = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4)
    geometry.setAttribute('tone', this.tones)
    this.mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { day: DAY, tall: { value: 720 } },
      vertexShader: /* glsl */`
        attribute vec3 from, to; attribute vec4 tone; uniform float tall; varying vec4 seen; varying float side;
        void main() {
          vec4 a = modelViewMatrix * vec4( from, 1.0 ), b = modelViewMatrix * vec4( to, 1.0 );
          vec4 here = mix( a, b, position.x );
          vec3 across = cross( b.xyz - a.xyz, here.xyz );
          across /= max( length( across ), 1e-6 );
          float px = max( - here.z, 0.05 ) * 2.0 / ( projectionMatrix[ 1 ][ 1 ] * tall ); // metres in a pixel
          float wide = max( tone.a, px * 1.4 );
          here.xyz += across * position.y * wide * 0.5;
          side = position.y;
          seen = vec4( tone.rgb, clamp( tone.a / wide, 0.3, 1.0 ) );
          gl_Position = projectionMatrix * here;
        }`,
      fragmentShader: /* glsl */`
        uniform float day; varying vec4 seen; varying float side;
        void main() {
          gl_FragColor = vec4( seen.rgb * ( 0.1 + 0.9 * day ) * ( 1.0 - 0.35 * side * side ), seen.a );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }))
    const { uniforms } = this.mesh.material as THREE.ShaderMaterial
    const size = new THREE.Vector2()
    this.mesh.onBeforeRender = (renderer) => {
      uniforms.tall.value = renderer.getRenderTarget()?.height ?? renderer.getDrawingBufferSize(size).y
    }
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 2
  }

  begin() {
    this.used = 0
  }

  /** One line, `wide` metres across. They have to be added in the same order each time. */
  add(from: THREE.Vector3, to: THREE.Vector3, colour: string, wide: number) {
    from.toArray(this.ends.array, this.used * 6)
    to.toArray(this.ends.array, this.used * 6 + 3)
    if (this.looks.length === this.used * 4) {
      const { r, g, b } = new THREE.Color(colour)
      this.looks.push(r, g, b, wide)
      this.tones.array.set([r, g, b, wide], this.used * 4)
      this.tones.needsUpdate = true
    }
    this.used++
  }

  end() {
    this.ends.needsUpdate = true
    ;(this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = this.used
  }
}

// --- the harness ------------------------------------------------------------------------------

const CLOTH = { shell: '#23282d', side: '#30373d', trim: COLOURS.orange, panel: COLOURS.teal, strap: '#15181b', metal: '#a9b0b5', handle: '#c22d22' }
/** Where the pilot's hips and shoulders are in a man's figure, as `Person.hang` holds it. A woman's is a little smaller. */
const HIPS = at(0, -0.289, -0.005)
const TORSO = 0.451
/** Where the straps clip on, on the right. This and all the harness is measured from the hips. */
const CLIP = at(0.205, 0.245, -0.085)

function painted(geometry: THREE.BufferGeometry, colour: string): THREE.BufferGeometry {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry
  const { count } = flat.attributes.position
  const { r, g, b } = new THREE.Color(colour)
  flat.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: count }, () => [r, g, b]).flat(), 3))
  flat.deleteAttribute('uv')
  return flat
}

/** Webbing through some places, lying flat against what is inside of `middle`. */
function strap(places: THREE.Vector3[], wide: number, colour: string, middle = at(0, 0.2, 0.08)): THREE.BufferGeometry {
  const path = new THREE.CatmullRomCurve3(places)
  const steps = places.length * 6
  const [position, index]: number[][] = [[], []]
  for (let i = 0; i <= steps; i++) {
    const p = path.getPoint(i / steps)
    const along = path.getTangent(i / steps)
    const out = p.clone().sub(middle)
    out.addScaledVector(along, -out.dot(along)).normalize()
    const across = along.clone().cross(out)
    for (const [x, y] of [[-1, 0], [-1, 1], [1, 1], [1, 0]]) position.push(...p.clone().addScaledVector(across, x * wide / 2).addScaledVector(out, y * 0.007).toArray())
    if (i === steps) continue
    for (let k = 0; k < 4; k++) {
      const [a, b] = [i * 4 + k, i * 4 + ((k + 1) % 4)]
      index.push(a, a + 4, b, b, a + 4, b + 4)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  geometry.setIndex(index)
  const flat = geometry.toNonIndexed()
  flat.computeVertexNormals()
  return painted(flat, colour)
}

/** The padded seat and back, from under the knees up to the shoulders: up, back, half the width, and how thick it is there. */
const SHELL = [
  [-0.150, -0.350, 0.185, 0.050], [-0.125, -0.335, 0.200, 0.120], [-0.120, -0.200, 0.212, 0.150], [-0.112, -0.020, 0.222, 0.170],
  [-0.050, 0.110, 0.226, 0.190], [0.090, 0.178, 0.220, 0.185], [0.270, 0.205, 0.200, 0.150], [0.430, 0.228, 0.172, 0.105],
  [0.540, 0.232, 0.140, 0.060], [0.565, 0.225, 0.115, 0.025],
]

function shell(): THREE.BufferGeometry {
  const path = new THREE.CatmullRomCurve3(SHELL.map(([y, z]) => at(0, y, z)))
  const sizes = new THREE.CatmullRomCurve3(SHELL.map(([, , wide, thick]) => at(wide, thick, 0)))
  const [LONG, ROUND] = [54, 40]
  const [position, index]: number[][] = [[], []]
  for (let i = 0; i <= LONG; i++) {
    const k = i / LONG
    const [p, along, { x: wide, y: thick }] = [path.getPoint(k), path.getTangent(k), sizes.getPoint(k)]
    const out = at(0, -along.z, along.y) // away from the pilot
    // Quilted into pads across the back.
    const pad = 1 - 0.09 * Math.exp(-(((k * 7) % 1 - 0.5) ** 2) * 160) * smoothstep(k, 0.1, 0.2) * (1 - smoothstep(k, 0.86, 0.95))
    for (let j = 0; j <= ROUND; j++) {
      const a = (j / ROUND) * Math.PI * 2
      const [c, s] = [Math.cos(a), Math.sin(a)]
      const x = Math.sign(c) * Math.abs(c) ** 0.55 * wide
      // The side towards the pilot is hollow, with its edges coming round the hips.
      const d = s > 0 ? s ** 0.7 * thick * pad : -0.075 * Math.abs(x / wide) ** 4 * (1 - Math.abs(c) ** 14) - 0.012 * -s
      position.push(...p.clone().addScaledVector(out, d).setX(x).toArray())
    }
  }
  const wide = ROUND + 1
  for (let i = 0; i < LONG; i++) for (let j = 0; j < ROUND; j++) {
    const a = i * wide + j
    index.push(a, a + 1, a + wide, a + 1, a + wide + 1, a + wide)
  }
  for (const [ring, turned] of [[0, true], [LONG, false]] as const) {
    const [a, middle] = [ring * wide, position.length / 3]
    position.push(...path.getPoint(ring / LONG).toArray())
    for (let j = 0; j < ROUND; j++) index.push(...(turned ? [middle, a + j + 1, a + j] : [middle, a + j, a + j + 1]))
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  const flat = painted(geometry, CLOTH.shell)
  // Panels are coloured a whole face at a time, for sharp edges. There are two triangles to each.
  const { color } = flat.attributes
  for (let i = 0; i < LONG; i++) for (let j = 0; j < ROUND; j++) {
    const [k, off] = [i / LONG, Math.abs(j + 0.5 - ROUND / 4)] // how far round from the middle of the back
    const inner = j >= ROUND / 2
    let colour = inner ? CLOTH.strap : off > 7 ? CLOTH.side : CLOTH.shell
    if (!inner && off > 6 && off < 7 && k > 0.08 && k < 0.93) colour = CLOTH.trim
    if (!inner && off < 4 && k > 0.655 && k < 0.8) colour = CLOTH.panel
    if (!inner && off < 4 && k > 0.8 && k < 0.82) colour = COLOURS.cream
    const { r, g, b } = new THREE.Color(colour)
    for (let n = 0; n < 6; n++) color.setXYZ((i * ROUND + j) * 6 + n, r, g, b)
  }
  return flat
}

/** Measured from the hips. */
function harnessGeometry(): THREE.BufferGeometry {
  const parts = [shell()]
  const turned = (geometry: THREE.BufferGeometry, x: number, y: number, z: number) => geometry.rotateX(x).rotateY(y).rotateZ(z)
  for (const side of [-1, 1]) {
    const p = (x: number, y: number, z: number) => at(x * side, y, z)
    const clip = p(CLIP.x, CLIP.y, CLIP.z)
    parts.push(
      // Over the shoulder and down the chest, and from the clip down to the seat, before and behind.
      strap([p(0.1, 0.5, 0.245), p(0.108, 0.545, 0.215), p(0.118, 0.54, 0.125), p(0.13, 0.46, 0.02), p(0.142, 0.36, -0.06), p(0.165, 0.27, -0.09), p(0.19, 0.235, -0.09)], 0.05, CLOTH.strap),
      strap([clip, p(0.218, 0.12, -0.075), p(0.224, -0.02, -0.075), p(0.214, -0.15, -0.08)], 0.045, CLOTH.strap, at(0, 0, -0.05)),
      strap([clip, p(0.232, 0.16, 0.0), p(0.226, 0.08, 0.1), p(0.2, 0.05, 0.16)], 0.035, CLOTH.strap),
      // The buckle on the shoulder strap, and the clip.
      painted(turned(new THREE.BoxGeometry(0.056, 0.03, 0.012), 0.9, 0, 0).translate(0.137 * side, 0.4, -0.036), CLOTH.metal),
      painted(new THREE.TorusGeometry(0.026, 0.006, 8, 20).scale(0.8, 1.6, 1).rotateY(Math.PI / 2).translate(clip.x, clip.y + 0.03, clip.z), CLOTH.metal),
    )
  }
  const chest = [at(-0.16, 0.29, -0.09), at(-0.07, 0.285, -0.125), at(0.07, 0.285, -0.125), at(0.16, 0.29, -0.09)]
  parts.push(
    strap(chest, 0.032, CLOTH.strap),
    painted(new THREE.BoxGeometry(0.06, 0.042, 0.016).translate(0, 0.285, -0.137), CLOTH.trim),
    // The handle of the spare parachute, on the right.
    strap([at(0.228, -0.02, 0.05), at(0.262, 0.0, 0.09), at(0.262, 0.05, 0.12), at(0.232, 0.085, 0.13)], 0.03, CLOTH.handle),
  )
  return mergeGeometries(parts.map((it) => (it.index ? it.toNonIndexed() : it)))!
}

// --- all of it -------------------------------------------------------------------------------

/** How it is flown at the moment. */
export interface Flown extends Bend {
  yaw: number
  bank: number
  /** How far it leans back, and how much of its width has opened, as it comes up. */
  lean: number
  open: number
  seconds: number
}

export class Wing {
  /** At the pilot's chest, and never turned. */
  group = new THREE.Group()
  private canopy = new THREE.Group()
  private seat: THREE.Mesh
  private lines = new Lines(180)
  private risers: THREE.Mesh[] = []
  private handles: THREE.Mesh[] = []
  private uniforms = { brake: { value: new THREE.Vector2() }, fold: { value: 0 }, flap: { value: 0 } }

  constructor() {
    const skin = new THREE.Mesh(canopyGeometry(), canopyMaterial(this.uniforms))
    skin.customDepthMaterial = shadowMaterial(this.uniforms)
    skin.castShadow = true
    skin.frustumCulled = false
    const webbing = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, side: THREE.DoubleSide })
    const mesh = (geometry: THREE.BufferGeometry) => {
      const it = new THREE.Mesh(geometry, webbing)
      it.castShadow = true
      it.frustumCulled = false
      this.group.add(it)
      return it
    }
    this.canopy.rotation.order = 'YXZ'
    this.canopy.add(skin, this.lines.mesh)
    this.group.add(this.canopy)
    this.seat = mesh(harnessGeometry())
    for (let i = 0; i < 2 * ROWS.length; i++) {
      this.risers.push(mesh(painted(new THREE.BoxGeometry(0.02, 1, 0.005).translate(0, 0.5, 0), [COLOURS.orange, CLOTH.strap, COLOURS.teal][i % 3])))
    }
    for (let i = 0; i < 2; i++) this.handles.push(mesh(painted(new THREE.TorusGeometry(0.042, 0.009, 8, 20).scale(1, 0.75, 1), CLOTH.trim)))
  }

  /** Where the lines go for the shape the wing has now, down to the straps and, for the brakes, to the hands. */
  private string(shape: Bend, hands: THREE.Vector3[]) {
    const { lines } = this
    lines.begin()
    for (const side of [-1, 1]) {
      const held = (n: number, v: number) => {
        const t = (n / HALF) * side
        return bend(rest(t, v, rib(t, v, false) * chord(t)), t, v, shape)
      }
      const middle = (some: THREE.Vector3[]) => some.reduce((sum, it) => sum.add(it), at(0, 0, 0)).divideScalar(some.length)
      /** Lines meet in twos and threes, and those again, so that only a few come all the way down. */
      const gather = (foot: THREE.Vector3, ribs: number[][], v: number, colour: string) => {
        const ends = ribs.map((some) => some.map((n) => held(n, v)))
        const joint = foot.clone().lerp(middle(ends.flat()), 0.6)
        lines.add(foot, joint, colour, 0.0085)
        for (const some of ends) {
          const fork = joint.clone().lerp(middle(some.map((it) => it.clone())), 0.5)
          lines.add(joint, fork, colour, 0.0065)
          for (const end of some) lines.add(fork, end, colour, 0.0045)
        }
      }
      for (const { v, colour, z } of ROWS) for (const ribs of HELD) gather(at(APART * side, TOP, z), ribs, v, colour)
      // The brake runs through a ring on the back strap, and then to the hand.
      const ring = at(APART * side, TOP - 0.04, ROWS[2].z + 0.012)
      for (const ribs of BRAKED) gather(ring, ribs, 1, YELLOW)
      lines.add(ring, hands[side < 0 ? 0 : 1], YELLOW, 0.0085)
    }
    lines.end()
  }

  /** Follow the pilot, who has already been put in place. */
  draw(position: THREE.Vector3, { yaw, bank, lean, open, seconds, ...shape }: Flown, person: Person) {
    const { group, canopy, seat, uniforms } = this
    group.position.copy(position)
    canopy.rotation.set(lean, yaw, -bank)
    canopy.scale.x = open
    uniforms.brake.value.set(shape.left, shape.right)
    uniforms.fold.value = shape.fold
    uniforms.flap.value = seconds % 1000

    // The harness is as big as the pilot, and hangs from the same place.
    const body = person.group
    const hips = person.joint('pelvis') ?? HIPS.clone().sub(at(0, -1.25, 0))
    const [left, right] = ['upperarm_l', 'upperarm_r'].map((name) => person.joint(name))
    const size = left && right ? left.add(right).multiplyScalar(0.5).distanceTo(hips) / TORSO : 1
    seat.scale.setScalar(size)
    seat.quaternion.copy(body.quaternion)
    seat.position.copy(hips).applyQuaternion(body.quaternion).add(body.position).sub(position)

    canopy.updateMatrix()
    const back = canopy.matrix.clone().invert()
    const hands = ['l', 'r'].map((name, i) => {
      const side = i ? 1 : -1
      const [wrist, knuckle] = [person.joint(`hand_${name}`), person.joint(`middle_01_${name}`)]
      const hand = wrist && knuckle ? knuckle.lerp(wrist, 0.1) : at(0.11 * side, 1.95, 0.1)
      hand.applyQuaternion(body.quaternion).add(body.position).sub(position)
      const handle = this.handles[i]
      handle.position.copy(hand)
      handle.quaternion.copy(body.quaternion)
      return hand.applyMatrix4(back)
    })
    this.string(shape, hands)

    // Straps from the clips up to where the lines meet.
    this.risers.forEach((riser, i) => {
      const side = i < ROWS.length ? -1 : 1
      const foot = at(CLIP.x * side, CLIP.y + 0.06, CLIP.z).multiplyScalar(size).applyQuaternion(seat.quaternion).add(seat.position)
      const head = at(APART * side, TOP, ROWS[i % ROWS.length].z).applyMatrix4(canopy.matrix)
      const up = head.sub(foot)
      riser.scale.y = up.length()
      riser.position.copy(foot)
      // Flat side out, and then along the strap.
      const y = up.normalize()
      const x = at(0, 0, 1).applyQuaternion(seat.quaternion)
      x.addScaledVector(y, -x.dot(y)).normalize()
      riser.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y)))
    })
  }
}
