/** What the ground sounds like: what is underfoot, and whether there are trees about. It follows how detail.ts draws it. */
import * as THREE from 'three'
import { roadside, SURFACE, type Patch } from './ground.ts'
import { nearest } from './survey.ts'
import type { City } from './tiles.ts'
import type { World } from './world.ts'

/** Paving or asphalt, grass, or loose stones and bare earth. */
export type Footing = 'hard' | 'grass' | 'gravel'

const APRON = 0.7 // metres of paving round a building
const { smoothstep } = THREE.MathUtils

/** How far a place is up in the hills, from 0 to 1. */
function hills(world: World, x: number, z: number): number {
  const slope = Math.hypot(world.bed(x + 40, z) - world.bed(x - 40, z), world.bed(x, z + 40) - world.bed(x, z - 40)) / 80
  return Math.max(smoothstep(slope, 0.1, 0.28), smoothstep(world.bed(x, z), 640, 760))
}

export function underfoot(city: City, world: World, x: number, z: number, patches: Patch[]): Footing {
  if (city.carriageway(x, z, 2)) return 'hard'
  const hilly = hills(world, x, z) > 0.4
  // A wide road can reach into a cell that its middle never enters.
  const segments = new Set([[-7, -7], [7, -7], [-7, 7], [7, 7]].flatMap(([dx, dz]) => city.segmentsNear(x + dx, z + dz)))
  let strip: { surface: string; out: number } | null = null
  for (const { kind, width, under, raised, ax, az, bx, bz } of segments) {
    if (under || raised) continue
    const out = nearest(x, z, ax, az, bx, bz).distance - width / 2
    // Tracks and hill paths are worn earth, as railways are. Footways are paved.
    if (kind === 3 && out < 0.2) return width === 3 || width === 1.5 ? 'gravel' : 'hard'
    if (kind === 4 && out < 0) return 'gravel'
    // Each strip lies on top of the wider one before it.
    const beside = roadside(kind, width, hilly).filter((it) => out < it.out).pop()
    if (beside && (!strip || out < strip.out)) strip = { surface: beside.surface, out }
  }
  if (city.built(x, z, APRON)) return 'hard'
  for (const { x: px, z: pz, w, d, angle, surface } of patches) {
    const [dx, dz, cos, sin] = [x - px, z - pz, Math.cos(angle), Math.sin(angle)]
    if (Math.abs(dx * cos - dz * sin) < w / 2 && Math.abs(dx * sin + dz * cos) < d / 2) return surface === SURFACE.paving ? 'hard' : 'grass'
  }
  if (strip) return strip.surface === 'paving' ? 'hard' : strip.surface === 'gravel' ? 'gravel' : 'grass'
  const area = city.tileAt(x, z)?.data ? city.tileAt(x, z)!.areaAt(x, z) : -1
  // Markets are paved, and yards and sand are all but bare.
  return area === 1 ? 'hard' : area === 2 || area === 6 ? 'gravel' : 'grass'
}

/** How much there is to hear of trees, from 0 to 1. The whole city has some. */
export function leafy(city: City, world: World, x: number, z: number): number {
  const tile = city.tileAt(x, z)
  const area = tile?.data ? tile.areaAt(x, z) : -1
  return Math.max(area === 4 || area === 5 ? 1 : area === 1 || area === 2 ? 0.2 : 0.4, hills(world, x, z))
}
