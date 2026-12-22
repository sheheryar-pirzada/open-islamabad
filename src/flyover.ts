/**
 * A road raised over others: a ramp at each end, and piers between them with the street
 * running on beneath. There the ground has two levels. The model is made in deck.ts.
 */
import type { Point } from './underpass.ts'
import type { World } from './world.ts'

/** As measured from OpenStreetMap by tools/build_map.py. Offsets are metres right of the line from start to end, at each. */
export interface FlyoverInfo {
  name: string
  start: Point
  end: Point
  /** Length of the solid ramp at each end. */
  slope: number
  /** The two carriageways, and how wide each is. */
  roads: [Point, Point]
  width: number
  /** Where the bus lanes are mapped, which is not always between the carriageways. */
  bus: Point
  piers: [right: number, along: number][]
}

const RISE = 7
const CLIMB = 210 // metres to reach the top
/** From the road down to the underside. */
export const THICK = 1.2
const EDGE = 0.6 // from a carriageway to the outside of the wall

const smooth = (t: number) => {
  const u = Math.min(Math.max(t, 0), 1)
  return u * u * (3 - 2 * u)
}

export class Flyover {
  info: FlyoverInfo
  length: number
  private ux: number
  private uz: number
  private world: World

  constructor(world: World, info: FlyoverInfo) {
    this.world = world
    this.info = info
    const [dx, dz] = [info.end[0] - info.start[0], info.end[1] - info.start[1]]
    this.length = Math.hypot(dx, dz)
    this.ux = dx / this.length
    this.uz = dz / this.length
  }

  /** Metres right of the line, and along from the start. */
  local(x: number, z: number): [right: number, along: number] {
    const [dx, dz] = [x - this.info.start[0], z - this.info.start[1]]
    return [dz * this.ux - dx * this.uz, dx * this.ux + dz * this.uz]
  }

  at(right: number, along: number): Point {
    const { start } = this.info
    return [start[0] + this.ux * along - this.uz * right, start[1] + this.uz * along + this.ux * right]
  }

  private between([from, to]: Point, along: number): number {
    return from + ((to - from) * along) / this.length
  }

  /** The middle of each carriageway. */
  roads(along: number): [number, number] {
    return [this.between(this.info.roads[0], along), this.between(this.info.roads[1], along)]
  }

  /** The outsides of the walls. */
  sides(along: number): [number, number] {
    const [a, b] = this.roads(along)
    const out = this.info.width / 2 + EDGE
    return [a - out, b + out]
  }

  /** How far the bus lanes are moved to run between the carriageways, easing in from each end. */
  shift(along: number): number {
    const [a, b] = this.roads(along)
    return ((a + b) / 2 - this.between(this.info.bus, along)) * smooth(Math.min(along, this.length - along) / 60)
  }

  /** The middle of the bus lanes. */
  bus(along: number): number {
    return this.between(this.info.bus, along) + this.shift(along)
  }

  within(x: number, z: number, margin = 0): boolean {
    const [right, along] = this.local(x, z)
    if (along < -margin || along > this.length + margin) return false
    const [l, r] = this.sides(along)
    return right > l - margin && right < r + margin
  }

  /** Whether the street runs on beneath, and not a ramp. */
  open(along: number): boolean {
    return along > this.info.slope && along < this.length - this.info.slope
  }

  /** Height above the street. */
  rise(along: number): number {
    return RISE * smooth(Math.min(along, this.length - along) / CLIMB)
  }

  /** The road on top. */
  top(x: number, z: number): number {
    return this.world.bed(x, z) + this.rise(this.local(x, z)[1])
  }

  /** The ground for someone at height `y`, or null where that is the street. */
  ground(x: number, z: number, y: number): number | null {
    if (!this.within(x, z)) return null
    const top = this.top(x, z)
    return this.open(this.local(x, z)[1]) && y < top - THICK ? null : top
  }

  /** For the graphics card: whether a point is on the flyover, or beneath it. */
  shader(): string {
    const n = (v: number) => v.toFixed(5)
    const [a, b] = [this.sides(0), this.sides(this.length)]
    const [x, z] = this.info.start
    return `{ vec2 d = at - vec2( ${n(x)}, ${n(z)} ); float s = dot( d, vec2( ${n(this.ux)}, ${n(this.uz)} ) ); float r = dot( d, vec2( ${n(-this.uz)}, ${n(this.ux)} ) );
      float t = s / ${n(this.length)}; if ( t > 0.0 && t < 1.0 && r > mix( ${n(a[0])}, ${n(b[0])}, t ) && r < mix( ${n(a[1])}, ${n(b[1])}, t ) ) return true; }`
  }
}
