/** What planting.ts works out, packed small, as there is a lot of it and it comes from a worker. */
import type * as THREE from 'three'
import type { Patch } from './ground.ts'

/** Something thin that stops people and cars. A trunk has no depth, and its width is its radius. */
export interface Solid { x: number; z: number; w: number; d: number; angle: number; base: number; height: number }
export const SOLID = 7 // numbers for each, in that order

/** A plant whose place is known. */
export interface Planted { kind: 'shade' | 'eucalyptus' | 'pine' | 'palm' | 'shrub'; x: number; z: number; size: number }

/** Low blocks of masonry along the edge of a hill road, in metres. */
export const PARAPET = { length: 2, height: 0.8, sunk: 0.7, depth: 0.35 }

/** Numbers for each place: those of its matrix that are ever anything but 0 or 1, and then its colour. */
export const PLACE = 12

/** Places for one shape. */
export class Places {
  data: number[] | Float32Array = []
  count = 0

  /** `rise` is how much higher one end along x is than the other. */
  add(x: number, y: number, z: number, turn: number, sx: number, sy: number, sz: number, colour: THREE.Color, rise = 0) {
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
    ;(this.data as number[]).push(cos * sx, rise, -sin * sx, sy, sin * sz, cos * sz, x, y, z, colour.r, colour.g, colour.b)
    this.count++
  }
}

/** One cell of a block. */
export interface Plot { x: number; y: number; z: number; plants: Places[]; parts: Places[]; solids: Float64Array; patches: Patch[] }

/** Many lists of places as one list of numbers, and how many are in each. */
export interface Packed { counts: number[]; data: Float32Array }
/** A block as it is sent from the worker. The places are those of each plot in turn, plants and then parts. */
export interface Block { plots: Omit<Plot, 'plants' | 'parts'>[]; places: Packed }

export function pack(all: Places[]): Packed {
  const data = new Float32Array(all.reduce((sum, { count }) => sum + count, 0) * PLACE)
  let at = 0
  for (const places of all) {
    data.set(places.data, at)
    at += places.count * PLACE
  }
  return { data, counts: all.map(({ count }) => count) }
}

export function unpack({ data, counts }: Packed): Places[] {
  let at = 0
  return counts.map((count) => {
    const places = new Places()
    places.count = count
    places.data = data.subarray(at, (at += count * PLACE))
    return places
  })
}
