/** Which sector, such as F-7, or quarter of one, such as F-7/2, a place is in. */
import type { World } from './world.ts'

export const SECTOR = /^[B-I][- ]\d+$/
export const QUARTER = /^[B-I][- ]\d+\/\d$/

type Ring = [x: number, z: number][]

function inside(ring: Ring, x: number, z: number) {
  let odd = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i]
    const [bx, bz] = ring[j]
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) odd = !odd
  }
  return odd
}

/** Metres to the edge of an outline, or 0 within it. */
function distanceTo(ring: Ring, x: number, z: number) {
  if (inside(ring, x, z)) return 0
  let nearest = Infinity
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i]
    const [dx, dz] = [ring[j][0] - ax, ring[j][1] - az]
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)))
    nearest = Math.min(nearest, Math.hypot(ax + dx * t - x, az + dz * t - z))
  }
  return nearest
}

/** The sector or quarter at a place, or '' away from all of them. */
export function sectorAt(sectors: World['info']['sectors'], x: number, z: number) {
  let whole = ''
  let quarter = ''
  let nearest = 120
  for (const [name, , rings] of sectors) {
    if (!QUARTER.test(name)) {
      if (!whole && rings.some((ring) => inside(ring, x, z))) whole = name
      continue
    }
    for (const ring of rings) {
      const d = distanceTo(ring, x, z)
      if (d < nearest) [quarter, nearest] = [name, d]
    }
  }
  // Streets along the edge belong to the quarter; the markaz in the middle only to the sector.
  return nearest < 40 ? quarter : whole || quarter
}

/** What to call a place: its sector, or else whatever is named nearby. */
export function nameOf({ sectors, places }: World['info'], x: number, z: number, reach = 2200): string {
  let best = sectorAt(sectors, x, z)
  let nearest = best ? 0 : reach
  for (const [name, kind, px, pz] of places) {
    if (['city', 'locality', 'square'].includes(kind)) continue
    const d = Math.hypot(px - x, pz - z)
    if (d < nearest) [best, nearest] = [name, d]
  }
  return best
}
