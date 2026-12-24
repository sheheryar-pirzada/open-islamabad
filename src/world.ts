/** The files written by tools/build_map.py, and ground height lookups. */
import { Flyover, type FlyoverInfo } from './flyover.ts'
import type { Levels } from './levels.ts'
import { loadBuffer } from './load.ts'
import { Underpass, type UnderpassInfo } from './underpass.ts'

export interface MapInfo {
  tile: number
  nx: number
  nz: number
  x0: number
  z0: number
  cell: number
  horizon: { cell: number; halfX: number; halfZ: number }
  origin: [number, number]
  metresPerDegree: [number, number]
  landmarks: Record<string, { centre: [number, number]; rect: [number, number][] }>
  underpasses: UnderpassInfo[]
  flyovers: FlyoverInfo[]
  places: [name: string, kind: string, x: number, z: number][]
  /** Outlines of the sectors (F-7) and their quarters (F-7/2), with a point inside for the label. */
  sectors: [name: string, label: [x: number, z: number], rings: [x: number, z: number][][]][]
  /** Roads into junctions with traffic lights, and zebra crossings. Maps made before these were added have neither. */
  signals?: [x: number, z: number, heading: number, oneWay: number, junction: number, phase: number, phases: number][]
  crossings?: [x: number, z: number, heading: number][]
  roundabouts?: [x: number, z: number, radius: number][]
}

export function fetchBuffer(name: string): Promise<ArrayBuffer> {
  return loadBuffer(`map/${name}`, `Missing map file ${name}. Run "npm run data" and "npm run map" first.`)
}

export class World {
  info: MapInfo
  heights: Uint16Array
  horizon: Uint16Array
  cols: number
  rows: number
  /** Levelled ground along hill roads. */
  benches: Levels | null = null
  underpasses: Underpass[]
  flyovers: Flyover[]

  constructor(info: MapInfo, heights: Uint16Array, horizon: Uint16Array) {
    this.info = info
    this.heights = heights
    this.horizon = horizon
    this.cols = (info.nx * info.tile) / info.cell + 1
    this.rows = (info.nz * info.tile) / info.cell + 1
    if (!info.underpasses) throw new Error('The map is older than the underpass. Run "npm run map" again.')
    if (!info.flyovers) throw new Error('The map is older than the flyover. Run "npm run map" again.')
    if (!info.sectors) throw new Error('The map is older than the sector outlines. Run "npm run map" again.')
    this.flyovers = info.flyovers.map((it) => new Flyover(this, it))
    this.underpasses = info.underpasses.map((it) => new Underpass(this, it))
  }

  static async load(): Promise<World> {
    const [info, heights, horizon] = await Promise.all(['map.json', 'height.bin', 'horizon.bin'].map(fetchBuffer))
    return new World(JSON.parse(new TextDecoder().decode(info)), new Uint16Array(heights), new Uint16Array(horizon))
  }

  /** Height of grid point (i, j), clamped to the map. */
  at(i: number, j: number): number {
    i = Math.min(Math.max(i, 0), this.cols - 1)
    j = Math.min(Math.max(j, 0), this.rows - 1)
    return this.heights[j * this.cols + i] / 10
  }

  /** Ground height at a world position, as drawn close up. Under a bridge that depends on
   * whether `y` is below it. Without `y` it is the top. */
  ground(x: number, z: number, y = Infinity): number {
    return this.deck(x, z, y) ?? this.street(x, z, y)
  }

  /** The road on a flyover, or null where there is none, or for someone beneath it. */
  deck(x: number, z: number, y = Infinity): number | null {
    for (const flyover of this.flyovers) {
      const height = flyover.ground(x, z, y)
      if (height !== null) return height
    }
    return null
  }

  /** The ground without any flyover. */
  street(x: number, z: number, y = Infinity): number {
    for (const underpass of this.underpasses) {
      const height = underpass.ground(x, z, y)
      if (height !== null) return height
    }
    return this.benches?.height(x, z) ?? this.bed(x, z)
  }

  /** The same before roads were levelled, matching the full-detail terrain triangles. */
  bed(x: number, z: number): number {
    const u = (x - this.info.x0) / this.info.cell
    const v = (z - this.info.z0) / this.info.cell
    const i = Math.floor(u)
    const j = Math.floor(v)
    const a = u - i
    const b = v - j
    const h10 = this.at(i + 1, j)
    const h01 = this.at(i, j + 1)
    if (a + b <= 1) {
      const h = this.at(i, j)
      return h + (h10 - h) * a + (h01 - h) * b
    }
    const h = this.at(i + 1, j + 1)
    return h + (h01 - h) * (1 - a) + (h10 - h) * (1 - b)
  }

  fromLatLon(lat: number, lon: number): [number, number] {
    const { origin, metresPerDegree } = this.info
    return [(lon - origin[1]) * metresPerDegree[1], (origin[0] - lat) * metresPerDegree[0]]
  }
}
