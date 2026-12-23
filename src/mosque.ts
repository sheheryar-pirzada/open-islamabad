/** The Faisal Mosque, made by tools/build_mosque.py: the hall, its minarets, the courtyard and the steps up to it. */
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { daylit, floodlight, Landmark } from './landmark.ts'
import { served } from './served.ts'
import type { World } from './world.ts'

const FACING = new THREE.Vector2(0.9674, -0.2532) // out of the hall and across the courtyard, away from the qibla
const HALL = [2.8, -86.4] // the middle of the hall, right and forward of the middle of the mapped outline
const FLOOR = 607 // metres above sea level: the courtyard, with the sunken fountain court just clear of the ground

export class Mosque extends Landmark {
  /** The courtyard and the steps, which cars keep off. The drive passes under the porch at the far end. */
  steps: { centre: THREE.Vector3; half: THREE.Vector3; angle: number }

  static async load(world: World, anisotropy: number): Promise<Mosque> {
    const { scene } = await new GLTFLoader().loadAsync(served('models/faisal-mosque.glb'))
    return new Mosque(world, scene, anisotropy)
  }

  private constructor(world: World, scene: THREE.Group, anisotropy: number) {
    const [x, z] = world.info.landmarks['Faisal Mosque'].centre
    const [right, forward] = HALL
    const position = new THREE.Vector3(x + forward * FACING.x - right * FACING.y, FLOOR, z + forward * FACING.y + right * FACING.x)
    super(scene, position, FACING, { kind: 'mosque' }, anisotropy, (material, name) => {
      // The hall and the minarets are floodlit at night, and the courtyard catches some of it.
      const flood = { white: 0.62, panel: 0.75, roof: 0.6, bronze: 2, facade: 0.5, coffer: 0.4, terrace: 0.3, marble: 0.14, steps: 0.16, plinth: 0.2 }[name]
      if (flood) floodlight(material, flood, FLOOR, 76)
      if (name === 'daylight' || name === 'skylight') daylit(material)
      // Daylight comes in through the slits and the seams of the roof, and the pale floors throw it back up.
      // After dark the seams go dim, and the rest stands for the lamps inside.
      const glow = { inside: 0.6, daylight: 0.7, vault: 0.42, skylight: 0.15, screen: 0.16, carpet: 0.3, white: 0.13, gold: 0.4, tile: 0.2, panel: 0.1 }[name]
      if (!glow) return
      const emissive = material.map ? new THREE.Color('#fff4e2') : material.color.clone()
      Object.assign(material, { emissive, emissiveMap: material.map, emissiveIntensity: glow })
    })
    this.steps = { centre: this.place(15.5, 73, 0), half: new THREE.Vector3(104, 14, 143), angle: this.group.rotation.y }
  }

  roofed(x: number, z: number): boolean {
    const [right, forward] = this.local(x, z)
    const across = Math.abs(right)
    return (across < 42 && Math.abs(forward) < 42) || (across < 81 && forward > 41 && forward < 59) // the hall and its porch
      || (right < -62 && right > -81 && forward > 53 && forward < 204) || (across < 81 && forward > 190 && forward < 215) // the arcades
      || (right > 61 && right < 81 && forward > 41 && (forward < 105 || (forward > 144 && forward < 204)))
      || (across < 14.5 && forward > 151 && forward < 179) // the pavilion
  }

  /** From the top of the entrance steps on: the courtyard and the hall, and the two floors that lie lower. */
  shoeless(feet: THREE.Vector3): boolean {
    if (!this.contains(feet.x, feet.z)) return false
    const [right, forward] = this.local(feet.x, feet.z)
    const lowest = Math.abs(right) < 27 && Math.abs(forward - 124.7) < 27 ? -5.2 // the fountain court
      : right < -55 && forward < 44 ? -2.2 : 0 // the long pool towards the hills
    return feet.y > FLOOR + lowest - 0.3
  }
}
