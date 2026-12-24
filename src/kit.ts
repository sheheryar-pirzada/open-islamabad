/** The models made by tools/build_kit.py, drawn many at a time. */
import * as THREE from 'three'
import { GLINT, LAMPS, SUN } from './daylight.ts'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { PARAPET, PLACE, type Places } from './planted.ts'
import { served } from './served.ts'
import { BOARD, boardMaterial, makeBoard, makePlate, PLATE, plateMaterial, sectorNames } from './signs.ts'
import type { MapInfo } from './world.ts'

export type Shapes = Map<string, THREE.BufferGeometry>

export const wind = { value: 0 }

export async function loadKit(info: MapInfo): Promise<{ shapes: Shapes; material: THREE.Material; lamp: THREE.Material; board: THREE.Material; plate: THREE.Material }> {
  const { scene } = await new GLTFLoader().loadAsync(served('models/city-kit.glb'))
  const shapes: Shapes = new Map()
  let map: THREE.Texture | null = null
  scene.traverse((part) => {
    if (!(part instanceof THREE.Mesh)) return
    shapes.set(part.name, part.geometry)
    map ??= part.material.map
  })
  const plain = shapes.get('wall')!.attributes.uv
  for (const painted of [true, false]) shapes.set(painted ? 'kerb' : 'edging', makeKerb(painted, plain.getX(0), plain.getY(0)))
  shapes.set('stone', makeBlock(['#a29c90', '#969085', '#a8a297', '#9c968a', '#a19a8d'], { length: 1, height: 0.3, sunk: 0.28, depth: 0.2 }, plain.getX(0), plain.getY(0), 0.012))
  shapes.set('parapet', makeBlock(['#d5d1c5', '#33332f', '#d5d1c5'], PARAPET, plain.getX(0), plain.getY(0)))
  // Along medians, an arm over each carriageway.
  const lamp = shapes.get('lamp')!
  shapes.set('twin', mergeGeometries([lamp, lamp.clone().rotateY(Math.PI)]))
  shapes.set('curved', makeCurvedLamp(plain.getX(0), plain.getY(0)))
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
  shapes.set('stake', makeBlock(['#a7acae'], { length: 0.07, height: PLATE.low + PLATE.side * 0.8, sunk: 0.4, depth: 0.07 }, u, v))
  return { shapes, material: kitMaterial(map), lamp: lampMaterial(map), board: boardMaterial(sectorNames(info)), plate: plateMaterial() }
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
        totalEmissiveRadiance += diffuseColor.rgb * vec3( 1.0, 1.05, 0.5 ) * glint * ( 0.12 + 0.75 * against * against * against );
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

/** Street lights, whose heads are lit after dark. */
function lampMaterial(map: THREE.Texture | null): THREE.Material {
  const material = new THREE.MeshLambertMaterial({ map, vertexColors: true, side: THREE.DoubleSide })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.lamps = LAMPS
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float head;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nhead = step( 1.75, abs( position.z ) ) * step( position.y, 8.96 );')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float head; uniform float lamps;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vec3( 3.0, 2.1, 1.1 ) * smoothstep( 0.5, 1.0, head ) * lamps;')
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
  return new THREE.Mesh(
    new THREE.PlaneGeometry(twin ? 30 : 26, twin ? 38 : 26).rotateX(-Math.PI / 2).translate(0, 0.22, twin ? 0 : 2.1),
    // Fog would show the square it is drawn on.
    new THREE.MeshBasicMaterial({ map, color: '#ffb669', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }))
}

/** A run of kerb, one metre long before it is stretched to about two. Painted ones stand higher, in half-metre blocks of
 * paint and black. */
const makeKerb = (painted: boolean, u: number, v: number) => painted
  ? makeBlock(['#f0ece2', '#33332f', '#f0ece2', '#33332f'], { length: 1, height: 0.26, sunk: 0.28, depth: 0.2 }, u, v)
  : makeBlock(['#a5a198'], { length: 1, height: 0.14, sunk: 0.28, depth: 0.18 }, u, v)

/** A long block painted in bands from end to end, or laid as separate stones `gap` apart. `u` and `v` are a plain part of the picture. */
function makeBlock(bands: string[], { length, height, sunk, depth }: typeof PARAPET, u: number, v: number, gap = 0): THREE.BufferGeometry {
  const wide = length / bands.length
  return mergeGeometries(bands.map((band, i) => {
    const part = new THREE.BoxGeometry(wide - gap, height + sunk, depth)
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
  return mergeGeometries([...steel.map((part) => [part, '#9097a0'] as const), [lens, '#e8e4d8'] as const].map(([part, colour]) => {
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
