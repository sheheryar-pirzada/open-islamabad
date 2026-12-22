/**
 * Metrobus stations, made by tools/build_metro.py. Each stands between the bus lanes of its avenue. Three
 * are modelled on the real ones. Every other stop has the same plain one, set down between the lanes there.
 */
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { BusRoute } from './buses.ts'
import { Landmark, mirror } from './landmark.ts'
import type { World } from './world.ts'

interface Site {
  model: string
  /** The name of the stop. */
  stop: string
  centre: [x: number, z: number]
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
  /** How far right of the middle its name is up, on both sides. */
  names: number[]
  /** How far to tilt a level model to its street, in radians. */
  tilt: number
  /** Metres from the middle that its grounds go. */
  deep: number
}

/** The ones with models of their own, by their names in OpenStreetMap. */
const SITES: (Omit<Site, 'centre' | 'tilt' | 'deep'> & { name: string })[] = [
  { model: 'metro-pims', stop: 'PIMS', names: [-3.8, 24.1], name: 'PIMS Metro Bus Station', facing: new THREE.Vector2(0.5257, 0.8507), street: 555.74, half: 70, middle: 0, beyond: 6, fall: -0.0143 },
  { model: 'metro-7th-avenue', stop: '7th Avenue', names: [-0.9, 27.8], name: 'Metro Bus Terminal 7th Avenue', facing: new THREE.Vector2(0.5232, 0.8522), street: 568.1, half: 75, middle: 7, beyond: 22, fall: -0.0181 },
  { model: 'metro-stock-exchange', stop: 'Stock Exchange', names: [-15.3, 13.1], name: 'Metro Bus Terminal Stock Exchange', facing: new THREE.Vector2(0.5308, 0.8475), street: 558.48, half: 66, middle: 1, beyond: 6, fall: 0.0096 },
]
const FLOOR = 0.45 // metres from the lanes up to the platform
const SEEN = 2600 // metres from which the plain ones are drawn

/** Level a plain station between the lanes at a stop. */
function plan(world: World, { length, points, stops }: BusRoute, stop: string): Site {
  const step = length / points.length
  const [there, back] = stops.filter(([name]) => name === stop).sort((a, b) => a[2] - b[2]).map(([, at]) => at)
  const at = (along: number) => points[(Math.round(along / step) + points.length) % points.length]
  /** Halfway to the other lane, from somewhere along this one. */
  const middle = (along: number): [number, number] => {
    const [x, z] = at(along)
    let best: [number, number] = [x, z]
    let near = Infinity
    for (let d = -80; d <= 80; d += step) {
      const [u, v] = at(back + d)
      const away = Math.hypot(u - x, v - z)
      if (away < near) [near, best] = [away, [(x + u) / 2, (z + v) / 2]]
    }
    return best
  }
  const [[ax, az], [bx, bz]] = [middle(there - 28), middle(there + 28)]
  const long = Math.hypot(bx - ax, bz - az)
  const [ux, uz] = [(bx - ax) / long, (bz - az) / long]
  const centre: [number, number] = [(ax + bx) / 2, (az + bz) / 2]
  const height = (right: number) => [-5.3, 5.3].reduce((sum, d) => sum + world.ground(centre[0] + ux * right + uz * d, centre[1] + uz * right - ux * d) / 2, 0)
  // The straight line that lies best on the street.
  const spots = Array.from({ length: 9 }, (_, i) => (i - 4) * 8)
  const heights = spots.map(height)
  const slope = spots.reduce((sum, d, i) => sum + d * heights[i], 0) / spots.reduce((sum, d) => sum + d * d, 0)
  return {
    model: 'metro-stop', stop, centre, facing: new THREE.Vector2(uz, -ux), street: heights.reduce((sum, h) => sum + h, 0) / heights.length,
    half: 33.5, middle: 0, beyond: 2, fall: 0, names: [-4.6, 4.6], tilt: Math.atan(slope), deep: 6.8,
  }
}

export class MetroStation extends Landmark {
  /** The platform, which cars keep off. */
  steps: { centre: THREE.Vector3; half: THREE.Vector3; angle: number }
  /** How far left and right people wait on it. */
  platform: [number, number]
  readonly stop: string
  private site: Site

  static async load(world: World, anisotropy: number, coming: Promise<BusRoute>): Promise<MetroStation[]> {
    const route = await coming
    const own = SITES.map((site): Site => {
      const place = world.info.landmarks[site.name]
      if (!place) throw new Error('The map is older than the metro stations. Run "npm run map" again.')
      return { ...site, centre: place.centre, tilt: 0, deep: 8.3 }
    })
    const others = [...new Set(route.stops.map(([name]) => name))].filter((name) => !own.some(({ stop }) => stop === name))
    const models = new Map(await Promise.all([...own.map(({ model }) => model), 'metro-stop'].map(async (model) =>
      [model, (await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/${model}.glb`)).scene] as const)))
    await document.fonts?.load('600 40px Oswald').catch(() => [])
    return [...own, ...others.map((name) => plan(world, route, name))].map((site) => new MetroStation(models.get(site.model)!, anisotropy, site))
  }

  private constructor(scene: THREE.Group, anisotropy: number, site: Site) {
    const { centre, facing, street, half, middle } = site
    super(scene, new THREE.Vector3(centre[0], street, centre[1]), facing, anisotropy, (material, surface) => {
      // Lit signs, and a ceiling that catches light from the floor.
      const glow = { yellow: 0.55, panel: 0.22, white: 0.12, posters: 0.3 }[surface]
      if (glow) Object.assign(material, { emissive: material.color.clone(), emissiveMap: material.map, emissiveIntensity: glow })
      if (surface !== 'clear') return
      Object.assign(material, { transparent: true, opacity: 0.22, depthWrite: false })
      mirror(material, 1, 1, 0.16)
    })
    this.site = site
    this.stop = site.stop
    this.group.rotation.z = site.tilt
    this.nameUp(anisotropy)
    this.platform = [middle - half + 14, middle + half - 14]
    // Its foot is just below the street, so that cars can pass under a station on a bridge.
    this.steps = { centre: this.place(middle, 0, 10.4), half: new THREE.Vector3(half, 12, 3.6), angle: this.group.rotation.y }
  }

  /** Put its name on the glass, to be read from a bus and from the platform. */
  private nameUp(anisotropy: number) {
    const canvas = document.createElement('canvas')
    canvas.width = 512
    canvas.height = 80
    const g = canvas.getContext('2d')!
    g.fillStyle = '#1b2023'
    g.fillRect(0, 0, 512, 80)
    g.fillStyle = '#f0bd35'
    g.font = '600 50px Oswald, "Arial Narrow", sans-serif'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(this.stop.toUpperCase(), 256, 43, 480)
    const map = new THREE.CanvasTexture(canvas)
    map.colorSpace = THREE.SRGBColorSpace
    map.anisotropy = anisotropy
    const material = new THREE.MeshLambertMaterial({ map, emissiveMap: map, emissive: '#ffffff', emissiveIntensity: 0.5 })
    for (const right of this.site.names) {
      for (const side of [-1, 1]) {
        for (const [out, turn] of [[3.56, side > 0 ? Math.PI : 0], [3.14, side > 0 ? 0 : Math.PI]]) {
          const board = new THREE.Mesh(BOARD, material)
          board.position.set(right, 2.12 + this.site.fall * right, -side * out)
          board.rotation.y = turn
          board.userData.solid = null
          this.group.add(board)
        }
      }
    }
  }

  /** Points along the middle of the platform. */
  get spine(): THREE.Vector3[] {
    const { middle, half } = this.site
    return Array.from({ length: Math.floor(half / 2) + 1 }, (_, i) => this.place(middle - half + 4 * i, 0, 0))
  }

  /** Leave the plain ones out when far off. */
  show(camera: THREE.Vector3) {
    this.group.visible = this.site.model !== 'metro-stop' || camera.distanceTo(this.group.position) < SEEN
  }

  /** Whether someone is standing on the platform. */
  aboard({ x, y, z }: THREE.Vector3): boolean {
    const [right, forward] = this.local(x, z)
    const { middle, half, fall, tilt } = this.site
    return Math.abs(right - middle) < half - 5 && Math.abs(forward) < 3.6 && Math.abs(y - this.group.position.y - (fall + Math.tan(tilt)) * right - FLOOR) < 1.2
  }

  /** Where to stand on the platform, across from a point in the lanes, and the way to face to see it. */
  edge(at: THREE.Vector3): { at: THREE.Vector3; yaw: number } {
    const [right, forward] = this.local(at.x, at.z)
    const [from, to] = this.platform
    const along = THREE.MathUtils.clamp(right, from, to)
    const side = Math.sign(forward) || 1
    return { at: this.place(along, side * 2.1, FLOOR + 0.03 + this.site.fall * along), yaw: this.group.rotation.y + (side > 0 ? 0 : Math.PI) }
  }

  /** The bus lanes too, so that taxis stay out of them. */
  contains(x: number, z: number): boolean {
    const [right, forward] = this.local(x, z)
    return Math.abs(right - this.site.middle) < this.site.half + this.site.beyond && Math.abs(forward) < this.site.deep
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

const BOARD = new THREE.PlaneGeometry(3.2, 0.5)
