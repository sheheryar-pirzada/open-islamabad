/** The models made by tools/build_kit.py, drawn many at a time. */
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export type Shapes = Map<string, THREE.BufferGeometry>

export const wind = { value: 0 }

export async function loadKit(): Promise<{ shapes: Shapes; material: THREE.Material }> {
  const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/city-kit.glb`)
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
  const material = new THREE.MeshLambertMaterial({ map, vertexColors: true, alphaTest: 0.45, side: THREE.DoubleSide })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.wind = wind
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
      // Smaller versions of the picture lose their leaf edges, so firm them up to keep trees full.
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec2 across = dFdx( vMapUv ) * 1024.0, down = dFdy( vMapUv ) * 1024.0;
        diffuseColor.a *= 1.0 + 0.3 * max( 0.0, 0.5 * log2( max( dot( across, across ), dot( down, down ) ) ) );`)
      // Leaves are lit as part of a rounded crown, whichever side is seen.
      .replace('#include <normal_fragment_begin>',
        THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'))
  }
  return { shapes, material }
}

/** Low blocks of masonry along the edge of a hill road, in metres. */
export const PARAPET = { length: 2, height: 0.8, sunk: 0.7, depth: 0.35 }

/** A run of kerb one metre long, half of it painted black. */
const makeKerb = (painted: boolean, u: number, v: number) =>
  makeBlock(painted ? ['#d8d4c8', '#33332f'] : ['#a5a198'], { length: 1, height: 0.14, sunk: 0.28, depth: 0.18 }, u, v)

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

export function blow(seconds: number) {
  wind.value = seconds * 1.1
}

/** Places for one shape: 16 numbers of position and 3 of colour for each. */
export class Places {
  matrices: number[] | Float32Array = []
  colours: number[] | Float32Array = []
  count = 0

  /** `rise` is how much higher one end along x is than the other. */
  add(x: number, y: number, z: number, turn: number, sx: number, sy: number, sz: number, colour: THREE.Color, rise = 0) {
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
    ;(this.matrices as number[]).push(cos * sx, rise, -sin * sx, 0, 0, sy, 0, 0, sin * sz, 0, cos * sz, 0, x, y, z, 1)
    ;(this.colours as number[]).push(colour.r, colour.g, colour.b)
    this.count++
  }

  pack() {
    this.matrices = new Float32Array(this.matrices)
    this.colours = new Float32Array(this.colours)
  }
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
    instanceMatrix.array.set((places.matrices as Float32Array).subarray(0, count * 16), this.used * 16)
    instanceColor!.array.set((places.colours as Float32Array).subarray(0, count * 3), this.used * 3)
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
