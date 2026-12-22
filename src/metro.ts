/** Metrobus stations, made by tools/build_metro.py. Each stands between the bus lanes of its avenue. */
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Landmark, mirror } from './landmark.ts'
import type { World } from './world.ts'

interface Site {
  model: string
  /** Its name in OpenStreetMap. */
  name: string
  facing: THREE.Vector2
  /** Metres above sea level of the bus lanes, level with the mapped middle of the platform. */
  street: number
  /** Half the length of the platform and its ramps, and how far right of the mapped middle they are centred. */
  half: number
  middle: number
  /** How far beyond them the grounds go. */
  beyond: number
  /** How much the bus lanes climb for each metre to the right, as in tools/build_metro.py. */
  fall: number
}

const SITES: Site[] = [
  { model: 'metro-pims', name: 'PIMS Metro Bus Station', facing: new THREE.Vector2(0.5257, 0.8507), street: 555.74, half: 70, middle: 0, beyond: 6, fall: -0.0143 },
  { model: 'metro-7th-avenue', name: 'Metro Bus Terminal 7th Avenue', facing: new THREE.Vector2(0.5232, 0.8522), street: 568.1, half: 75, middle: 7, beyond: 22, fall: -0.0181 },
  { model: 'metro-stock-exchange', name: 'Metro Bus Terminal Stock Exchange', facing: new THREE.Vector2(0.5308, 0.8475), street: 558.48, half: 66, middle: 1, beyond: 6, fall: 0.0096 },
]

export class MetroStation extends Landmark {
  /** The platform, which cars keep off. */
  steps: { centre: THREE.Vector3; half: THREE.Vector3; angle: number }
  /** How far left and right people wait on it. */
  platform: [number, number]
  private site: Site

  static load(world: World, anisotropy: number): Promise<MetroStation[]> {
    return Promise.all(SITES.map(async (site) => {
      const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/${site.model}.glb`)
      return new MetroStation(world, scene, anisotropy, site)
    }))
  }

  private constructor(world: World, scene: THREE.Group, anisotropy: number, site: Site) {
    const { name, facing, street, half, middle } = site
    const place = world.info.landmarks[name]
    if (!place) throw new Error('The map is older than the metro stations. Run "npm run map" again.')
    super(scene, new THREE.Vector3(place.centre[0], street, place.centre[1]), facing, anisotropy, (material, surface) => {
      // Lit signs, and a ceiling that catches light from the floor.
      const glow = { yellow: 0.55, panel: 0.22, white: 0.12, posters: 0.3 }[surface]
      if (glow) Object.assign(material, { emissive: material.color.clone(), emissiveMap: material.map, emissiveIntensity: glow })
      if (surface !== 'clear') return
      Object.assign(material, { transparent: true, opacity: 0.22, depthWrite: false })
      mirror(material, 1, 1, 0.16)
    })
    this.site = site
    this.platform = [middle - half + 14, middle + half - 14]
    // Its foot is just below the street, so that cars can pass under a station on a bridge.
    this.steps = { centre: this.place(middle, 0, 10.4), half: new THREE.Vector3(half, 12, 3.6), angle: this.group.rotation.y }
  }

  /** The bus lanes too, so that taxis stay out of them. */
  contains(x: number, z: number): boolean {
    const [right, forward] = this.local(x, z)
    return Math.abs(right - this.site.middle) < this.site.half + this.site.beyond && Math.abs(forward) < 8.3
  }

  /** Where a bus passing (x, z) should be: alongside the platform, and level with it. `pull` and `lift`
   * go from 0 to 1 as that starts to matter. Null if the station is nowhere near. */
  lane(x: number, z: number): { x: number; y: number; z: number; pull: number; lift: number } | null {
    const [right, forward] = this.local(x, z)
    const past = Math.abs(right - this.site.middle) - this.site.half
    if (past > 45 || Math.abs(forward) > 14) return null
    const beside = this.place(right, Math.sign(forward) * THREE.MathUtils.clamp(Math.abs(forward), 5.1, 5.5), 0)
    const { smoothstep } = THREE.MathUtils
    return { x: beside.x, y: beside.y + this.site.fall * right, z: beside.z, pull: 1 - smoothstep(past, 5, 45), lift: 1 - smoothstep(past, 6, 22) }
  }

  roofed(x: number, z: number): boolean {
    const [right, forward] = this.local(x, z)
    return Math.abs(right - this.site.middle) < this.site.half && Math.abs(forward) < 5
  }
}
