/** The models made by tools/build_kit.py, drawn many at a time. */
import * as THREE from 'three'
import { GLINT, LAMPS, POUR, SUN } from './daylight.ts'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { PARAPET, PLACE, type Places } from './planted.ts'
import { loadModel } from './load.ts'
import { BOARD, boardMaterial, guideMaterial, guideNames, makeBoard, makeGuide, makePlate, makeRoofSign, PLATE, plateMaterial, roofSignMaterial, sectorNames } from './signs.ts'
import type { MapInfo } from './world.ts'

export type Shapes = Map<string, THREE.BufferGeometry>

export const wind = { value: 0 }

export async function loadKit(info: MapInfo): Promise<{ shapes: Shapes; material: THREE.Material; lamp: THREE.Material; board: THREE.Material; plate: THREE.Material; guide: THREE.Material; roofsign: THREE.Material }> {
  const { scene } = await loadModel('city-kit')
  const shapes: Shapes = new Map()
  let map: THREE.Texture | null = null
  scene.traverse((part) => {
    if (!(part instanceof THREE.Mesh)) return
    shapes.set(part.name, part.geometry)
    map ??= part.material.map
  })
  const plain = shapes.get('wall')!.attributes.uv
  for (const painted of [true, false]) shapes.set(painted ? 'kerb' : 'edging', makeKerb(painted, plain.getX(0), plain.getY(0)))
  shapes.set('parapet', makeBlock(['#d5d1c5', '#33332f', '#d5d1c5'], PARAPET, plain.getX(0), plain.getY(0)))
  // Along medians, an arm over each carriageway.
  const lamp = withLens(shapes.get('lamp')!, (y, z) => Math.abs(z) > 1.75 && y < 8.96)
  shapes.set('lamp', lamp)
  shapes.set('twin', mergeGeometries([lamp, lamp.clone().rotateY(Math.PI)]))
  shapes.set('curved', withLens(makeCurvedLamp(plain.getX(0), plain.getY(0)), (y, z) => Math.abs(z) > 1.75 && y < 8.96))
  shapes.set('crossed', withLens(makeCrossedLamp(plain.getX(0), plain.getY(0)), (y, z) => Math.abs(z) > 4.5 && y < CROSSED.high - 0.05))
  const { wide, tall, foot, low } = BOARD
  const steel = { height: 0.12, sunk: 0, depth: 0.1 }
  const [u, v] = [plain.getX(0), plain.getY(0)]
  shapes.set('post', mergeGeometries([
    makeBlock(['#7f94a3'], { length: 0.24, height: low + tall + 0.15, sunk: 0.5, depth: 0.24 }, u, v),
    ...[low + 0.25, low + tall - 0.35].map((y) => makeBlock(['#7f94a3'], { ...steel, length: foot + wide }, u, v).translate((foot + wide) / 2, y, 0)),
    makeBlock(['#8c9296'], { length: wide, height: tall, sunk: 0, depth: 0.03 }, u, v).translate(foot + wide / 2, low, 0.05),
  ]))
  shapes.set('board', makeBoard())
  shapes.set('plate', makePlate())
  shapes.set('guide', makeGuide())
  shapes.set('roofsign', makeRoofSign())
  shapes.set('stake', makeBlock(['#a7acae'], { length: 0.07, height: PLATE.low + PLATE.side * 0.8, sunk: 0.4, depth: 0.07 }, u, v))
  return { shapes, material: kitMaterial(map), lamp: lampMaterial(map), board: boardMaterial(sectorNames(info)), plate: plateMaterial(), guide: guideMaterial(guideNames(info)), roofsign: roofSignMaterial() }
}

function kitMaterial(map: THREE.Texture | null): THREE.Material {
  const material = new THREE.MeshLambertMaterial({ map, vertexColors: true, alphaTest: 0.45, side: THREE.DoubleSide })
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { wind, glint: { value: GLINT }, sunward: { value: SUN } })
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float wind;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          // Leaves sway, and the solid parts, which use the plain corner of the picture, do not.
          if ( uv.x < 0.66 || uv.y < 0.5 ) {
            float phase = wind + instanceMatrix[ 3 ].x * 0.21 + instanceMatrix[ 3 ].z * 0.17;
            transformed.xz += ( vec2( sin( phase ), cos( phase * 0.83 ) ) * 0.006 * position.y
              + 0.035 * sin( phase * 2.7 + position.yx * 1.9 ) );
          }
        #endif`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 glint, sunward;')
      // Against the sun, leaves glow with the light coming through them.
      .replace('#include <emissivemap_fragment>', `if ( vMapUv.x < 0.66 || vMapUv.y < 0.5 ) {
        float against = max( dot( inverseTransformDirection( normalize( - vViewPosition ), viewMatrix ), sunward ), 0.0 );
        totalEmissiveRadiance += diffuseColor.rgb * vec3( 1.0, 1.05, 0.5 ) * glint * ( 0.12 + 0.75 * against * against * against
          // Straight against it they are lit through, the pale parts of each leaf most.
          + 1.5 * pow( against, 10.0 ) * smoothstep( 0.02, 0.16, diffuseColor.g ) );
      }`)
      // Smaller versions of the picture lose their leaf edges, so firm them up to keep trees full.
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec2 across = dFdx( vMapUv ) * 1024.0, down = dFdy( vMapUv ) * 1024.0;
        diffuseColor.a *= 1.0 + 0.3 * max( 0.0, 0.5 * log2( max( dot( across, across ), dot( down, down ) ) ) );`)
      // Leaves are lit as part of a rounded crown, whichever side is seen.
      .replace('#include <normal_fragment_begin>',
        THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'))
  }
  return material
}

/**
 * What sort of light a lamp gives, as the red of its colour: the amber of sodium, the cool white of the newer ones, or
 * none, as some are always out. Seen by night, the pools of amber along Jinnah Avenue have near darkness between them.
 */
export const [SODIUM, COOL, OUT] = [1, 0.97, 0.94].map((red) => new THREE.Color(red, 1, 1))
/** Picks between those in a shader, given a colour for each. */
const byLamp = (red: string, sodium: string, cool: string) => `( ${red} > 0.985 ? ${sodium} : ${red} > 0.955 ? ${cool} : vec3( 0.0 ) )`

/** Mark which corners of a lamp are its glass. */
function withLens(geometry: THREE.BufferGeometry, glass: (y: number, z: number) => boolean): THREE.BufferGeometry {
  const p = geometry.attributes.position
  geometry.setAttribute('lens', new THREE.Float32BufferAttribute(Array.from({ length: p.count }, (_, i) => Number(glass(p.getY(i), p.getZ(i)))), 1))
  return geometry
}

/** Street lights, whose heads are lit after dark. */
function lampMaterial(map: THREE.Texture | null): THREE.Material {
  const material = new THREE.MeshLambertMaterial({ map, vertexColors: true, side: THREE.DoubleSide })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.lamps = LAMPS
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float lens; varying float head; varying vec3 shine;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        head = lens;
        shine = vec3( 0.0 );
        #ifdef USE_INSTANCING_COLOR
          shine = ${byLamp('instanceColor.r', 'vec3( 3.4, 1.75, 0.55 )', 'vec3( 2.5, 2.85, 3.3 )')};
        #endif`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float head; varying vec3 shine; uniform float lamps;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += shine * smoothstep( 0.5, 1.0, head ) * lamps;')
  }
  return material
}

/** The light a street lamp throws on the road, laid just above it. One with two arms throws it both ways. */
export function makeLamplight(twin = false): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const g = canvas.getContext('2d')!
  const fade = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  for (const [at, tone] of [[0, '#fff'], [0.25, '#aaa'], [0.55, '#3c3c3c'], [0.8, '#0e0e0e'], [1, '#000']] as const) fade.addColorStop(at, tone)
  g.fillStyle = fade
  g.fillRect(0, 0, 128, 128)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  // Fog would show the square it is drawn on.
  const material = new THREE.MeshBasicMaterial({ map, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 })
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <color_vertex>', `#include <color_vertex>
      #ifdef USE_INSTANCING_COLOR
        vColor.rgb = ${byLamp('instanceColor.r', 'vec3( 1.0, 0.36, 0.055 )', 'vec3( 0.23, 0.31, 0.42 )')};
      #endif`)
  }
  return new THREE.Mesh(
    new THREE.PlaneGeometry(twin ? 30 : 26, twin ? 38 : 26).rotateX(-Math.PI / 2).translate(0, 0.22, twin ? 0 : 2.1),
    material)
}

/** What shops throw on the pavement in front of them: a metre along x, to be stretched, and out along +z. */
export function makeSpill(): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const g = canvas.getContext('2d')!
  const image = g.createImageData(64, 64)
  for (let j = 0; j < 64; j++) {
    for (let i = 0; i < 64; i++) {
      const [end, out] = [Math.min(1, (0.5 - Math.abs((i + 0.5) / 64 - 0.5)) * 14), (j + 0.5) / 64]
      image.data.fill(255 * end * (1 - out) ** 2 * Math.min(1, out * 12), (j * 64 + i) * 4, (j * 64 + i) * 4 + 3)
      image.data[(j * 64 + i) * 4 + 3] = 255
    }
  }
  g.putImageData(image, 0, 0)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  return new THREE.Mesh(
    new THREE.PlaneGeometry(1, 13).rotateX(-Math.PI / 2).translate(0, 0.2, 6.5),
    // Fog would show the square it is drawn on.
    new THREE.MeshBasicMaterial({ map, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }))
}

/** The haze of light round the head of a lamp, always facing the camera. `heads` is where those are on the lamp. */
export function makeHalo(heads: [x: number, y: number, z: number][]): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const geometry = mergeGeometries(heads.map(([x, y, z]) => {
    const quad = new THREE.PlaneGeometry(1, 1)
    quad.setAttribute('position', new THREE.Float32BufferAttribute([0, 1, 2, 3].flatMap(() => [x, y, z]), 3))
    return quad
  }))
  return new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), lamps: LAMPS },
    vertexShader: `uniform float lamps, fogDensity; varying vec2 across; varying vec3 glow;
      void main() {
        across = uv * 2.0 - 1.0;
        vec4 at = viewMatrix * modelMatrix * instanceMatrix * vec4( position, 1.0 );
        float far = length( at.xyz );
        glow = ${byLamp('instanceColor.r', 'vec3( 1.0, 0.4, 0.07 )', 'vec3( 0.42, 0.6, 0.95 )')} * lamps * exp( - pow( far * fogDensity, 2.0 ) );
        // As in a camera, it shrinks more slowly than the lamp does.
        at.xy += across * ( 1.5 + 0.012 * far );
        at.xyz *= 1.0 - min( 0.6 / far, 0.5 );
        gl_Position = projectionMatrix * at;
      }`,
    fragmentShader: `varying vec2 across; varying vec3 glow;
      void main() {
        float r = length( across );
        gl_FragColor = vec4( glow * ( 0.5 * pow( max( 1.0 - r, 0.0 ), 2.6 ) + 1.2 * ( 1.0 - smoothstep( 0.03, 0.13, r ) ) ), 1.0 );
        #include <colorspace_fragment>
      }`,
  }))
}

/** The air lit by each head of a lamp, as a cone down to the road. Rain shows it up more. */
export function makeShaft(heads: [x: number, y: number, z: number][]): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const geometry = mergeGeometries(heads.map(([x, y, z]) => new THREE.CylinderGeometry(0.16, 4.2, y, 20, 1, true).translate(x, y / 2, z)))
  return new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { lamps: LAMPS, pour: POUR },
    vertexShader: `uniform float lamps, pour; varying vec3 glow, face, toEye; varying float down;
      void main() {
        vec4 at = modelViewMatrix * instanceMatrix * vec4( position, 1.0 );
        float far = length( at.xyz );
        down = 1.0 - uv.y;
        face = normalize( mat3( modelViewMatrix ) * mat3( instanceMatrix ) * normal ); toEye = - at.xyz;
        glow = ${byLamp('instanceColor.r', 'vec3( 1.0, 0.42, 0.09 )', 'vec3( 0.45, 0.6, 0.85 )')} * lamps * ( 0.05 + 0.07 * pour )
          * ( 1.0 - smoothstep( 120.0, 260.0, far ) ) * smoothstep( 1.0, 7.0, far );
        gl_Position = far > 260.0 ? vec4( 0.0, 0.0, 2.0, 1.0 ) : projectionMatrix * at;
      }`,
    fragmentShader: `varying vec3 glow, face, toEye; varying float down;
      void main() {
        // Thickest through the middle, and spread thinner the wider it gets.
        float through = abs( dot( normalize( face ), normalize( toEye ) ) );
        gl_FragColor = vec4( glow * through * through * through * ( 0.12 + 1.6 * exp( - down * 5.0 ) ) * ( 1.0 - smoothstep( 0.7, 1.0, down ) ), 1.0 );
        #include <colorspace_fragment>
      }`,
  }))
}

/** A run of kerb, one metre long before it is stretched to about two. Painted ones stand higher, in half-metre blocks of
 * paint and black. */
const makeKerb = (painted: boolean, u: number, v: number) => painted
  ? makeBlock(['#f0ece2', '#33332f', '#f0ece2', '#33332f'], { length: 1, height: 0.26, sunk: 0.28, depth: 0.2 }, u, v)
  : makeBlock(['#a5a198'], { length: 1, height: 0.14, sunk: 0.28, depth: 0.18 }, u, v)

/** A long block painted in bands from end to end. `u` and `v` are a plain part of the picture. */
function makeBlock(bands: string[], { length, height, sunk, depth }: typeof PARAPET, u: number, v: number): THREE.BufferGeometry {
  const wide = length / bands.length
  return mergeGeometries(bands.map((band, i) => {
    const part = new THREE.BoxGeometry(wide, height + sunk, depth)
      .translate((i + 0.5) * wide - length / 2, (height - sunk) / 2, 0)
    const { count } = part.attributes.position
    const tone = new THREE.Color(band).toArray()
    part.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: count }, () => tone).flat(), 3))
    part.setAttribute('uv', new THREE.Float32BufferAttribute(Array.from({ length: count }, () => [u, v]).flat(), 2))
    return part
  }))
}

/** The lamps beside 7th Avenue, whose arm is held by a crescent behind the pole with holes cut in it. As with the plain
 * ones, the arm reaches towards +z, and what glows is the underside of its head. */
function makeCurvedLamp(u: number, v: number): THREE.BufferGeometry {
  const crescent = new THREE.Shape()
  crescent.moveTo(0, 9)
  crescent.quadraticCurveTo(1.35, 8.1, 0, 7.2)
  crescent.quadraticCurveTo(0.8, 8.1, 0, 9)
  for (const [x, y, r] of [[0.53, 8.1, 0.09], [0.49, 8.36, 0.075], [0.49, 7.84, 0.075], [0.37, 8.58, 0.05], [0.37, 7.62, 0.05]]) {
    crescent.holes.push(new THREE.Path().absarc(x, y, r, 0, Math.PI * 2, true))
  }
  /** A bar in the plane of the arm, from one place to another, each as metres out over the road and up. */
  const arm = (z0: number, y0: number, z1: number, y1: number, thick: number, wide = thick) =>
    new THREE.BoxGeometry(wide, thick, Math.hypot(z1 - z0, y1 - y0)).rotateX(-Math.atan2(y1 - y0, z1 - z0)).translate(0, (y0 + y1) / 2, (z0 + z1) / 2)
  const steel = [
    new THREE.CylinderGeometry(0.055, 0.1, 9.5, 8).translate(0, 4.45, 0),
    new THREE.BoxGeometry(0.4, 0.5, 0.4).translate(0, -0.05, 0),
    // Which has x backwards, behind the pole.
    new THREE.ExtrudeGeometry(crescent, { depth: 0.06, bevelEnabled: false, curveSegments: 8 }).translate(0, 0, -0.03).rotateY(Math.PI / 2),
    arm(0, 8.75, 1.75, 9.05, 0.08), arm(0, 9, 1.3, 9.35, 0.05), arm(0, 7.2, 0.5, 7.02, 0.05),
    arm(1.65, 9.03, 2.5, 9.09, 0.1, 0.26),
  ]
  const lens = new THREE.BoxGeometry(0.2, 0.05, 0.6).translate(0, 8.93, 2.1)
  return painted([...steel.map((part): [THREE.BufferGeometry, string] => [part, '#9097a0']), [lens, '#e8e4d8']], u, v)
}

/** In metres: how far each pole stands from the middle of the median, how high the lamps are and how far out. */
export const CROSSED = { foot: 1.05, high: 10.7, out: 5 }

/** Two thin poles side by side across a median, each bent over to light the road beyond the other, as along Jinnah and
 * Constitution Avenues. */
function makeCrossedLamp(u: number, v: number): THREE.BufferGeometry {
  const { foot, high, out } = CROSSED
  const parts = [-1, 1].flatMap((side): [THREE.BufferGeometry, string][] => {
    const z = side * -foot // from which it leans to `side`
    const path = new THREE.CurvePath<THREE.Vector3>()
    path.add(new THREE.LineCurve3(new THREE.Vector3(0, -0.4, z), new THREE.Vector3(0, 5, z)))
    path.add(new THREE.CubicBezierCurve3(new THREE.Vector3(0, 5, z), new THREE.Vector3(0, 8.6, z), new THREE.Vector3(0, high - 0.3, side * 1.3), new THREE.Vector3(0, high, side * (out - 0.35))))
    return [
      [new THREE.TubeGeometry(path, 22, 0.065, 6), '#a3a9ad'],
      [new THREE.CylinderGeometry(0.1, 0.11, 1.1, 8).translate(0, 0.5, z), '#8f959a'],
      [new THREE.BoxGeometry(0.5, 0.3, 0.5).translate(0, 0, z), '#a19c91'],
      [new THREE.BoxGeometry(0.27, 0.09, 0.8).translate(0, high + 0.03, side * out), '#3c4145'],
      [new THREE.BoxGeometry(0.2, 0.04, 0.6).translate(0, high - 0.08, side * out), '#e8e4d8'],
    ]
  })
  return painted(parts, u, v)
}

/** Parts each in one colour, joined. `u` and `v` are a plain part of the picture. */
function painted(parts: [THREE.BufferGeometry, string][], u: number, v: number): THREE.BufferGeometry {
  return mergeGeometries(parts.map(([part, colour]) => {
    const out = part.index ? part.toNonIndexed() : part
    const { count } = out.attributes.position
    const tone = new THREE.Color(colour).toArray()
    out.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: count }, () => tone).flat(), 3))
    out.setAttribute('uv', new THREE.Float32BufferAttribute(Array.from({ length: count }, () => [u, v]).flat(), 2))
    return out
  }))
}

/** Leaves and grass move faster in more wind, given in metres a second. */
export function blow(dt: number, speed: number) {
  wind.value += dt * Math.min(0.7 + speed * 0.16, 3)
}

/** One shape, drawn at a changing set of places. */
export class Pool {
  group = new THREE.Group()
  private mesh: THREE.InstancedMesh | null = null
  private used = 0
  private shape: THREE.BufferGeometry
  private material: THREE.Material
  private shadows: boolean

  constructor(shape: THREE.BufferGeometry, material: THREE.Material, shadows: boolean) {
    this.shape = shape
    this.material = material
    this.shadows = shadows
  }

  begin() {
    this.used = 0
  }

  /** Add the first `count` of some places. */
  add(places: Places, count = places.count) {
    if (!count) return
    this.reserve(this.used + count)
    const { instanceMatrix, instanceColor } = this.mesh!
    const [matrix, colour, { data }] = [instanceMatrix.array, instanceColor!.array, places]
    for (let i = 0, m = this.used * 16, c = this.used * 3; i < count * PLACE; i += PLACE, m += 16, c += 3) {
      matrix[m] = data[i]
      matrix[m + 1] = data[i + 1]
      matrix[m + 2] = data[i + 2]
      matrix[m + 5] = data[i + 3]
      matrix[m + 8] = data[i + 4]
      matrix[m + 10] = data[i + 5]
      matrix[m + 12] = data[i + 6]
      matrix[m + 13] = data[i + 7]
      matrix[m + 14] = data[i + 8]
      matrix[m + 15] = 1 // and the rest stay 0
      colour[c] = data[i + 9]
      colour[c + 1] = data[i + 10]
      colour[c + 2] = data[i + 11]
    }
    this.used += count
  }

  end() {
    if (!this.mesh) return
    const { mesh, used } = this
    mesh.count = used
    mesh.visible = used > 0
    for (const [attribute, size] of [[mesh.instanceMatrix, 16], [mesh.instanceColor!, 3]] as const) {
      attribute.clearUpdateRanges()
      attribute.addUpdateRange(0, used * size)
      attribute.needsUpdate = true
    }
  }

  private reserve(count: number) {
    const old = this.mesh
    if (old && old.instanceMatrix.count >= count) return
    const mesh = new THREE.InstancedMesh(this.shape, this.material, Math.max(64, Math.ceil(count * 1.6)))
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(mesh.instanceMatrix.count * 3), 3)
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    mesh.instanceColor.setUsage(THREE.DynamicDrawUsage)
    mesh.frustumCulled = false
    mesh.castShadow = this.shadows
    mesh.receiveShadow = true
    if (old) {
      mesh.instanceMatrix.array.set(old.instanceMatrix.array)
      mesh.instanceColor.array.set(old.instanceColor!.array)
      this.group.remove(old)
      old.dispose()
    }
    this.mesh = mesh
    this.group.add(mesh)
  }
}
