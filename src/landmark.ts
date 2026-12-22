/** A building modelled on its own in Blender, set down on the map. */
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Grounds } from './scenery.ts'

const THIN = 700 // metres beyond which railings are too fine to draw

/** In the Blender file, x is right and y is forward for someone looking out of the front. */
export abstract class Landmark implements Grounds {
  group = new THREE.Group()
  private facing: THREE.Vector2

  /** `facing` is the way the front looks, east and south. `finish` can change how a surface is drawn. */
  protected constructor(scene: THREE.Group, position: THREE.Vector3, facing: THREE.Vector2, anisotropy: number,
    finish: (material: THREE.MeshLambertMaterial, name: string) => void) {
    const { group } = this
    this.facing = facing.clone().normalize()
    group.position.copy(position)
    group.rotation.y = Math.atan2(-facing.x, -facing.y)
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
      finish(material, name)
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
  }

  /** From metres right, forward and up, as in the Blender file, to the world. */
  place(right: number, forward: number, up: number): THREE.Vector3 {
    return new THREE.Vector3(right, up, -forward).applyEuler(this.group.rotation).add(this.group.position)
  }

  protected local(x: number, z: number): [right: number, forward: number] {
    const [dx, dz] = [x - this.group.position.x, z - this.group.position.z]
    const { facing } = this
    return [dz * facing.x - dx * facing.y, dx * facing.x + dz * facing.y]
  }

  abstract contains(x: number, z: number): boolean
  abstract roofed(x: number, z: number): boolean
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
