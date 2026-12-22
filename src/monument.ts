/** The Pakistan Monument, made by tools/build_monument.py. */
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Grounds } from './scenery.ts'
import type { World } from './world.ts'

// Where the petals stand on the map, and the way the main steps go down, towards the museum.
const MIDDLE = [6.5, 0] // from the map's point for the monument
const FACING = new THREE.Vector2(0.758, 0.652)
const FLOOR = 578.4 // metres above sea level, which brings the last step to the ground
const THIN = 700 // metres beyond which railings are too fine to draw

export class Monument implements Grounds {
  group = new THREE.Group()
  /** The main steps, which cars keep off. */
  steps: { centre: THREE.Vector3; half: THREE.Vector3; angle: number }

  static async load(world: World, anisotropy: number): Promise<Monument> {
    const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/monument.glb`)
    return new Monument(world, scene, anisotropy)
  }

  private constructor(world: World, scene: THREE.Group, anisotropy: number) {
    const [x, z] = world.info.landmarks['Pakistan Monument'].centre
    const { group } = this
    group.position.set(x + MIDDLE[0], FLOOR, z + MIDDLE[1])
    group.rotation.y = Math.atan2(-FACING.x, -FACING.y)
    scene.updateMatrixWorld(true)
    const solid: THREE.BufferGeometry[] = []
    const parts: THREE.Mesh[] = []
    scene.traverse((part) => {
      if (part instanceof THREE.Mesh) parts.push(part)
    })
    for (const part of parts) {
      if (part.name.startsWith('solid') || part.parent?.name.startsWith('solid')) {
        solid.push(plain(part))
        continue
      }
      const { color, map, name } = part.material as THREE.MeshStandardMaterial
      if (map) map.anisotropy = anisotropy
      const material = new THREE.MeshLambertMaterial({ color, map, side: THREE.DoubleSide })
      if (name === 'lamp') material.emissive.set('#8a7f63')
      // The pale floor throws light up under the petals.
      const glow = { mural: 0.34, cladding: 0.12, granite: 0.1 }[name]
      if (glow) Object.assign(material, { emissive: new THREE.Color('#fff1dc'), emissiveMap: map, emissiveIntensity: glow })
      const mesh = new THREE.Mesh(part.geometry, material)
      part.matrixWorld.decompose(mesh.position, mesh.quaternion, mesh.scale)
      mesh.castShadow = mesh.receiveShadow = true
      mesh.userData.solid = null
      if (name === 'iron') {
        const levels = new THREE.LOD()
        levels.addLevel(mesh, 0).addLevel(new THREE.Object3D(), THIN)
        group.add(levels)
      } else group.add(mesh)
    }
    const walk = new THREE.Mesh(mergeGeometries(solid))
    walk.visible = false
    group.add(walk)
    this.steps = { centre: this.place(0, 76, 0), half: new THREE.Vector3(20, 12, 26), angle: group.rotation.y }
  }

  /** From metres right, forward and up, as in the Blender file, to the world. */
  place(right: number, forward: number, up: number): THREE.Vector3 {
    return new THREE.Vector3(right, up, -forward).applyEuler(this.group.rotation).add(this.group.position)
  }

  private local(x: number, z: number): [right: number, forward: number] {
    const [dx, dz] = [x - this.group.position.x, z - this.group.position.z]
    const length = FACING.length()
    return [(dz * FACING.x - dx * FACING.y) / length, (dx * FACING.x + dz * FACING.y) / length]
  }

  contains(x: number, z: number): boolean {
    const [right, forward] = this.local(x, z)
    const across = Math.abs(right)
    return (across < 32 && forward > -38 && forward < 27) || (across < 23 && forward >= 27 && forward < 106)
      || Math.hypot(right - 0.9, forward + 58) < 20 || Math.hypot(right + 43.5, forward - 55) < 10
  }

  roofed(x: number, z: number): boolean {
    const [right, forward] = this.local(x, z)
    return Math.abs(right) < 28 && forward > -23 && forward < 20.5
  }
}

/** Just the triangles of a mesh, where they stand. */
function plain(mesh: THREE.Mesh): THREE.BufferGeometry {
  const { index, attributes: { position } } = mesh.geometry
  const points = new Float32Array(position.count * 3)
  const p = new THREE.Vector3()
  for (let i = 0; i < position.count; i++) p.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld).toArray(points, i * 3)
  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.BufferAttribute(points, 3))
  out.setIndex(Array.from(index?.array ?? points.slice(0, position.count).map((_, i) => i)))
  return out
}
