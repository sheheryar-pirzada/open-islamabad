/** The Centaurus, made by tools/build_centaurus.py: three towers standing through the wavy roof of the mall. */
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Landmark, mirror } from './landmark.ts'
import type { World } from './world.ts'

const FACING = new THREE.Vector2(0.5277, 0.8494) // the front looks across Jinnah Avenue
const FLOOR = 558.9 // metres above sea level: the forecourt, just clear of the ground at its highest

export class Centaurus extends Landmark {
  /** The steps and forecourt, which cars keep off. */
  steps: { centre: THREE.Vector3; half: THREE.Vector3; angle: number }

  static async load(world: World, anisotropy: number): Promise<Centaurus> {
    const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/centaurus.glb`)
    return new Centaurus(world, scene, anisotropy)
  }

  private constructor(world: World, scene: THREE.Group, anisotropy: number) {
    const site = world.info.landmarks['The Centaurus Mall']
    if (!site) throw new Error('The map is older than the Centaurus. Run "npm run map" again.')
    super(scene, new THREE.Vector3(site.centre[0], FLOOR, site.centre[1]), FACING, anisotropy, (material, name) => {
      if (name === 'glass') mirror(material, 8, 10, 0.3)
      if (name === 'hall') mirror(material, 4, 4, 0.22)
      // Shops and signs are lit. The pale forecourt throws light up at the front, which has its back to the sun.
      const glow = { shops: 0.5, posters: 0.25, gold: 0.6, white: 0.25, red: 0.3, green: 0.3, blue: 0.3, plum: 0.3, stone: 0.16 }[name]
      if (glow) {
        const emissive = material.map ? new THREE.Color('#fff1dc') : material.color.clone()
        Object.assign(material, { emissive, emissiveMap: material.map, emissiveIntensity: glow })
      }
    })
    this.steps = { centre: this.place(0, 44.5, 0), half: new THREE.Vector3(96, 12, 6), angle: this.group.rotation.y }
  }

  contains(x: number, z: number): boolean {
    const [right, forward] = this.local(x, z)
    // The steps come further out on the left, where the ground is lower.
    return right > -99 && right < 98 && forward > -41.5 && forward < (right > 0 ? 47.5 : 51.5)
  }

  roofed(x: number, z: number): boolean {
    const [right, forward] = this.local(x, z)
    return right > -98 && right < 96 && Math.abs(forward) < 40.5
  }
}
