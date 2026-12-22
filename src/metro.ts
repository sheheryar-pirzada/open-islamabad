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
  /** Metres above sea level of the street beside the middle of the platform. */
  street: number
  /** Half the length of the platform and its ramps. */
  half: number
}

const SITES: Site[] = [
  { model: 'metro-pims', name: 'PIMS Metro Bus Station', facing: new THREE.Vector2(0.5257, 0.8507), street: 555.74, half: 70 },
]

export class MetroStation extends Landmark {
  /** The platform, which cars keep off. */
  steps: { centre: THREE.Vector3; half: THREE.Vector3; angle: number }
  private half: number

  static load(world: World, anisotropy: number): Promise<MetroStation[]> {
    return Promise.all(SITES.map(async (site) => {
      const { scene } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/${site.model}.glb`)
      return new MetroStation(world, scene, anisotropy, site)
    }))
  }

  private constructor(world: World, scene: THREE.Group, anisotropy: number, { name, facing, street, half }: Site) {
    const place = world.info.landmarks[name]
    if (!place) throw new Error('The map is older than the metro stations. Run "npm run map" again.')
    super(scene, new THREE.Vector3(place.centre[0], street, place.centre[1]), facing, anisotropy, (material, surface) => {
      // Lit signs, and a ceiling that catches light from the floor.
      const glow = { yellow: 0.55, panel: 0.22, white: 0.12 }[surface]
      if (glow) Object.assign(material, { emissive: material.color.clone(), emissiveIntensity: glow })
      if (surface !== 'clear') return
      Object.assign(material, { transparent: true, opacity: 0.22, depthWrite: false })
      mirror(material, 1, 1, 0.16)
    })
    this.half = half
    this.steps = { centre: this.place(0, 0, 0), half: new THREE.Vector3(half, 12, 3.6), angle: this.group.rotation.y }
  }

  /** The bus lanes too, so that taxis stay out of them. */
  contains(x: number, z: number): boolean {
    const [right, forward] = this.local(x, z)
    return Math.abs(right) < this.half + 6 && Math.abs(forward) < 8.3
  }

  roofed(x: number, z: number): boolean {
    const [right, forward] = this.local(x, z)
    return Math.abs(right) < this.half && Math.abs(forward) < 5
  }
}
