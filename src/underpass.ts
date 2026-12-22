/**
 * A road that dips under others. The ground has one height everywhere, so an underpass is a
 * straight trench cut out of it, with a floor of its own. Where bridges cross, the ground is
 * left whole to be the bridge, and there are two levels. The model is made in tunnel.ts.
 */
import type { Flyover } from './flyover.ts'
import type { World } from './world.ts'

/** As measured from OpenStreetMap by tools/build_map.py. */
export interface UnderpassInfo {
  name: string
  start: [number, number]
  end: [number, number]
  /** Metres from the middle to each wall. */
  half: number
  /** Length of the slope at each end. */
  ramp: number
  /** Where bridges cross, in metres from the start. */
  covers: [from: number, to: number][]
  /** Metres right of the middle at each end, and width, of each carriageway. */
  roads: { from: number; to: number; width: number }[]
}

export type Point = [x: number, z: number]
export type Range = [from: number, to: number]

const DEPTH = 6.2
/** From the street above down to the underside of a bridge. */
export const DECK = 1

export class Underpass {
  info: UnderpassInfo
  length: number
  /** The stretches open to the sky. */
  open: Range[]
  private ux: number
  private uz: number
  private world: World

  constructor(world: World, info: UnderpassInfo) {
    this.world = world
    this.info = info
    const [dx, dz] = [info.end[0] - info.start[0], info.end[1] - info.start[1]]
    this.length = Math.hypot(dx, dz)
    this.ux = dx / this.length
    this.uz = dz / this.length
    const edges = [0, ...info.covers.flat(), this.length]
    this.open = edges.flatMap((from, i): Range[] => (i % 2 ? [] : [[from, edges[i + 1]]]))
  }

  /** Metres right of the middle, and along from the start. */
  local(x: number, z: number): [right: number, along: number] {
    const [dx, dz] = [x - this.info.start[0], z - this.info.start[1]]
    return [dz * this.ux - dx * this.uz, dx * this.ux + dz * this.uz]
  }

  at(right: number, along: number): Point {
    const { start } = this.info
    return [start[0] + this.ux * along - this.uz * right, start[1] + this.uz * along + this.ux * right]
  }

  /** Whether a position is over the underpass, or within `margin` metres of it. */
  within(x: number, z: number, margin = 0): boolean {
    const [right, along] = this.local(x, z)
    return Math.abs(right) < this.info.half + margin && along > -margin && along < this.length + margin
  }

  private covered(along: number): boolean {
    return this.info.covers.some(([from, to]) => along >= from && along <= to)
  }

  /** Height of the road below. */
  floor(x: number, z: number): number {
    const { ramp } = this.info
    const [, along] = this.local(x, z)
    const t = Math.min(Math.max(Math.min(along, this.length - along) / ramp, 0), 1)
    return this.world.bed(x, z) - DEPTH * t * t * (3 - 2 * t)
  }

  /** The ground for someone at height `y`, or null where that is the street. */
  ground(x: number, z: number, y: number): number | null {
    if (!this.within(x, z)) return null
    if (this.covered(this.local(x, z)[1]) && y > this.world.bed(x, z) - DECK + 0.2) return null
    return this.floor(x, z)
  }

  /** Take the open trench out of some triangles, given in metres from `centre`. */
  punch(points: ArrayLike<number>, index: ArrayLike<number>, centre: Point): { points: Float32Array; index: Uint32Array } {
    const out: number[] = []
    for (let k = 0; k < index.length; k += 3) {
      const corners = [0, 1, 2].map((i) => [0, 1, 2].map((c) => points[index[k + i] * 3 + c]))
      const [a, b, c] = corners
      const [abx, abz, acx, acz] = [b[0] - a[0], b[2] - a[2], c[0] - a[0], c[2] - a[2]]
      const area = abx * acz - acx * abz
      const height = (x: number, z: number) => {
        const [px, pz] = [x - a[0], z - a[2]]
        return a[1] + ((px * acz - acx * pz) * (b[1] - a[1]) + (abx * pz - px * abz) * (c[1] - a[1])) / area
      }
      let left: Point[][] = [corners.map(([x, , z]) => [x + centre[0], z + centre[1]])]
      for (const range of this.open) left = left.flatMap((poly) => this.outside(poly, range))
      for (const poly of left) {
        for (let i = 1; i + 1 < poly.length; i++) {
          if (size([poly[0], poly[i], poly[i + 1]]) < 1e-3) continue
          for (const [x, z] of [poly[0], poly[i], poly[i + 1]]) out.push(x - centre[0], height(x - centre[0], z - centre[1]), z - centre[1])
        }
      }
    }
    return { points: new Float32Array(out), index: Uint32Array.from({ length: out.length / 3 }, (_, i) => i) }
  }

  /** The ground's own triangles over a stretch, cut into strips `step` metres long. */
  *pieces([from, to]: Range, step: number): Generator<Point[]> {
    const { cell, x0, z0 } = this.world.info
    const { half } = this.info
    const strips = Math.ceil((to - from) / step)
    for (let n = 0; n < strips; n++) {
      const strip: Range = [from + ((to - from) * n) / strips, from + ((to - from) * (n + 1)) / strips]
      const box = [-half, half].flatMap((right) => strip.map((along) => this.at(right, along)))
      const [i0, i1] = [Math.min(...box.map((p) => p[0])), Math.max(...box.map((p) => p[0]))].map((x) => Math.floor((x - x0) / cell))
      const [j0, j1] = [Math.min(...box.map((p) => p[1])), Math.max(...box.map((p) => p[1]))].map((z) => Math.floor((z - z0) / cell))
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const [l, t, r, b] = [x0 + i * cell, z0 + j * cell, x0 + (i + 1) * cell, z0 + (j + 1) * cell]
          for (const triangle of [[[l, t], [l, b], [r, t]], [[r, t], [l, b], [r, b]]] as Point[][]) {
            let poly = triangle
            for (const edge of this.edges(strip)) poly = split(poly, edge)[0]
            if (size(poly) > 1e-3) yield poly
          }
        }
      }
    }
  }

  /** Lines round a stretch as (x, z, distance), positive inside. */
  private edges([from, to]: Range): [number, number, number][] {
    const { ux, uz } = this
    const { half } = this.info
    const line = (nx: number, nz: number, [x, z]: Point): [number, number, number] => [nx, nz, nx * x + nz * z]
    return [line(-uz, ux, this.at(-half, 0)), line(uz, -ux, this.at(half, 0)), line(ux, uz, this.at(0, from)), line(-ux, -uz, this.at(0, to))]
  }

  private outside(poly: Point[], range: Range): Point[][] {
    const rest: Point[][] = []
    let inside = poly
    for (const edge of this.edges(range)) {
      const [within, beyond] = split(inside, edge)
      if (size(within) < 1e-6) return [poly]
      if (beyond.length > 2) rest.push(beyond)
      inside = within
    }
    return rest
  }

  /** The same for the graphics card: whether a point is in the open trench, give or take `margin`,
   * or anywhere in the underpass if it is on one of the flaps that hang where tiles join. */
  shader(margin = 0): string {
    const n = (v: number) => v.toFixed(5)
    const { start, half } = this.info
    // The far ends stop just short, so that ground and floor overlap there and leave no crack.
    const along = this.open.map(([from, to]) =>
      `( s > ${n(from - margin + (from ? 0 : 0.03))} && s < ${n(to + margin - (to === this.length ? 0.03 : 0))} )`).join(' || ')
    return `{ vec2 d = at - vec2( ${n(start[0])}, ${n(start[1])} ); float s = dot( d, vec2( ${n(this.ux)}, ${n(this.uz)} ) );
      if ( abs( dot( d, vec2( ${n(-this.uz)}, ${n(this.ux)} ) ) ) < ${n(half + margin)} && ( ${along} || flap && s > 0.0 && s < ${n(this.length)} ) ) return true; }`
  }
}

/** A GLSL function saying whether a point is in the open part of any of these, or at a flyover. */
export function trenchShader(underpasses: Underpass[], margin = 0, flyovers: Flyover[] = []): string {
  return `bool inTrench( vec2 at, bool flap ) { ${[...underpasses.map((u) => u.shader(margin)), ...flyovers.map((f) => f.shader())].join('\n')} return false; }`
}

/** Cut a convex shape along a line, into the part on its positive side and the rest. */
function split(poly: Point[], [nx, nz, d]: [number, number, number]): [Point[], Point[]] {
  const [inside, outside]: [Point[], Point[]] = [[], []]
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length]
    const [a, b] = [nx * p[0] + nz * p[1] - d, nx * q[0] + nz * q[1] - d]
    if (a >= 0) inside.push(p)
    if (a <= 0) outside.push(p)
    if (a * b < 0) {
      const t = a / (a - b)
      const cut: Point = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]
      inside.push(cut)
      outside.push(cut)
    }
  })
  return [inside, outside]
}

function size(poly: Point[]): number {
  let sum = 0
  for (let i = 1; i + 1 < poly.length; i++) {
    sum += (poly[i][0] - poly[0][0]) * (poly[i + 1][1] - poly[0][1]) - (poly[i + 1][0] - poly[0][0]) * (poly[i][1] - poly[0][1])
  }
  return Math.abs(sum) / 2
}
