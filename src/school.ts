/** Islamabad Model College for Boys, F-7/3, made by tools/build_school.py: the school, its two grounds and the wall round them. */
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { Planted } from './dressing.ts'
import { Landmark, mirror } from './landmark.ts'
import type { World } from './world.ts'

// These three are as in tools/build_school.py.
const ORIGIN = [33.7278167, 73.0586248] as const
const FLOOR = 580.6 // metres above sea level
const FACING = new THREE.Vector2(0.8315, -0.5555) // forward is from Street 1 to the playground

/** The wall round the grounds, in metres right and forward. */
const GROUNDS = [[-46, -39], [-51, 119], [-32, 134], [-3, 133], [35, 123], [83, 105], [98, 73], [115, 32], [119, -8], [149, -18], [160, -49]]
/** Buildings, as least and most right, then least and most forward. */
const ROOFS = [[-38, 26, -9, 30], [3, 25, -28, -9], [-27, -3, -34.5, -9], [-38, -27, -34, -9], [26, 42, -16, 27], [-51, -39, 49, 116], [60, 97, -39, -27], [120, 140, -47, -36], [50, 60, 18, 41], [77, 90, 31, 42], [95, 105, 28, 38], [63, 74, -17, 17]]

/** kind, right, forward, size. Tall pines in the front garden, and shade round the grounds. */
const TREES: [Planted['kind'], number, number, number][] = [
  ['pine', -1.5, -36, 0.85], ['pine', 21, -36, 0.9], ['pine', -31, -36.5, 1], ['shrub', 0.5, -31, 0.9], ['shrub', 12, -31, 0.8], ['shrub', 22, -31, 0.9],
  ['shade', -23, -36.5, 0.7], ['shrub', -8, 6, 0.9], ['shade', -14, 4, 0.6], ['shade', 14, 5, 0.6],
  ['shade', 78.5, 16, 1.1], ['shade', 78.5, 4, 1.2], ['shade', 78.5, -9, 1.1], ['eucalyptus', 54, -36, 1], ['eucalyptus', 42, -36.5, 0.9],
  ['shade', 112, -20, 1], ['shade', 116, -28, 1.1], ['shade', 143, -28, 1], ['eucalyptus', 146, -40, 1.1], ['shade', 113, 12, 1], ['shade', 111, 24, 1.1],
  ['shade', 66, 46, 1.2], ['shade', 72, 50, 1], ['eucalyptus', 95, 66, 1.1], ['eucalyptus', 90, 80, 1], ['shade', 82, 98, 1.2], ['eucalyptus', 70, 106, 1.1],
  ['shade', 58, 110, 1.1], ['eucalyptus', 45, 115, 1.2], ['shade', 32, 119, 1.1], ['eucalyptus', 18, 123, 1.1], ['shade', 5, 127, 1.2], ['eucalyptus', -9, 129, 1.1],
  ['shade', -23, 129, 1.1], ['shade', -35, 62, 0.55], ['shade', -35, 84, 0.6], ['shade', -35, 100, 0.55],
]

export class School extends Landmark {
  /** The hall and its steps, which cars keep off. */
  steps: { centre: THREE.Vector3; half: THREE.Vector3; angle: number }
  trees: Planted[]

  static async load(world: World, anisotropy: number): Promise<School> {
    const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/imcb-f73.glb`)
    return new School(world, scene, anisotropy)
  }

  private constructor(world: World, scene: THREE.Group, anisotropy: number) {
    // The map leaves the grounds clear of other buildings.
    if (!world.info.landmarks['Islamabad Model College for Boys F-7/3']) throw new Error('The map is older than the school. Run "npm run map" again.')
    const [x, z] = world.fromLatLon(...ORIGIN)
    super(scene, new THREE.Vector3(x, FLOOR, z), FACING, anisotropy, (material, name) => {
      if (name === 'window') mirror(material, 2, 2, 0.08)
      // The front has its back to the sun, so the sign is lifted a little.
      const glow = { blue: 0.25, white: 0.12, green: 0.2 }[name]
      if (glow) Object.assign(material, { emissive: material.color.clone(), emissiveIntensity: glow })
    })
    this.steps = { centre: this.place(17, -22, 0), half: new THREE.Vector3(20, 12, 11), angle: this.group.rotation.y }
    this.trees = TREES.map(([kind, right, forward, size]) => {
      const { x, z } = this.place(right, forward, 0)
      return { kind, x, z, size }
    })
  }

  contains(x: number, z: number): boolean {
    const [right, forward] = this.local(x, z)
    let inside = false
    GROUNDS.forEach(([ax, ay], i) => {
      const [bx, by] = GROUNDS[(i + 1) % GROUNDS.length]
      if (ay > forward !== by > forward && right < ((bx - ax) * (forward - ay)) / (by - ay) + ax) inside = !inside
    })
    return inside
  }

  roofed(x: number, z: number): boolean {
    const [right, forward] = this.local(x, z)
    return ROOFS.some(([x0, x1, y0, y1]) => right > x0 && right < x1 && forward > y0 && forward < y1)
  }
}
