/** The Pakistan Monument, made by tools/build_monument.py. */
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Landmark } from './landmark.ts'
import type { World } from './world.ts'

// Where the petals stand on the map, and the way the main steps go down, towards the museum.
const MIDDLE = [6.5, 0] // from the map's point for the monument
const FACING = new THREE.Vector2(0.758, 0.652)
const FLOOR = 578.4 // metres above sea level, which brings the last step to the ground

export class Monument extends Landmark {
  /** The main steps, which cars keep off. */
  steps: { centre: THREE.Vector3; half: THREE.Vector3; angle: number }

  static async load(world: World, anisotropy: number): Promise<Monument> {
    const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/monument.glb`)
    return new Monument(world, scene, anisotropy)
  }

  private constructor(world: World, scene: THREE.Group, anisotropy: number) {
    const [x, z] = world.info.landmarks['Pakistan Monument'].centre
    super(scene, new THREE.Vector3(x + MIDDLE[0], FLOOR, z + MIDDLE[1]), FACING, anisotropy, (material, name) => {
      // The pale floor throws light up under the petals.
      const glow = { mural: 0.34, cladding: 0.12, granite: 0.1 }[name]
      if (glow) Object.assign(material, { emissive: new THREE.Color('#fff1dc'), emissiveMap: material.map, emissiveIntensity: glow })
    })
    this.steps = { centre: this.place(0, 76, 0), half: new THREE.Vector3(20, 12, 26), angle: this.group.rotation.y }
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
