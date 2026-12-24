/** Where nothing is planted: the grounds of landmarks, the bus lanes and flyovers. All plain data, so the worker can have it. */
import type { World } from './world.ts'

export type Ring = [right: number, forward: number][]
export type Shape = { kind: 'mosque' | 'monument' | 'centaurus' | 'school' | 'court' | 'parliament' | 'presidency' | 'cabinet' } | { kind: 'station'; middle: number; half: number; deep: number }
  | { kind: 'campus'; edge: Ring } | { kind: 'footbridge'; half: number }
  | { kind: 'fountain'; left: number; right: number; deep: number }
/** The grounds of a landmark: where they are, the way it faces as a direction one metre long, and their shape. */
export interface Plot { x: number; z: number; facing: [x: number, z: number]; shape: Shape }
/** The way the buses go round, and which points of it are near each square of ground. */
export interface Lanes { x: Float64Array; z: Float64Array; near: Map<number, number[]> }

// Maps come with plain blocks where these are, which are left out.
/** The Supreme Court, from its terrace to its railings. */
export const COURT: Plot = { x: 3494, z: -3039.5, facing: [-0.866, 0.5], shape: { kind: 'court' } }
/** Parliament House, from the back wall to the railings. */
export const PARLIAMENT: Plot = { x: 3428, z: -3344, facing: [-0.8577, 0.5141], shape: { kind: 'parliament' } }
/** The Presidency, whose narrow end faces the avenue. */
export const PRESIDENCY: Plot = { x: 3549, z: -3554, facing: [-0.8473, 0.5312], shape: { kind: 'presidency' } }
/** The Cabinet Secretariat, beside the way up to the Presidency. */
export const CABINET: Plot = { x: 3304.5, z: -3541, facing: [-0.8499, 0.527], shape: { kind: 'cabinet' } }
/** The fountain at the top of Jinnah Avenue, whose basin the map takes for offices, and the paving beside it, where the map has a tower. */
export const FOUNTAIN: Plot = { x: 3176.8, z: -3321.6, facing: [-0.8577, 0.5141], shape: { kind: 'fountain', left: 42, right: 24, deep: 26 } }
/** The one where the paths meet in the garden before the Presidency, which the map takes for a house. */
export const GARDEN: Plot = { x: 3366.7, z: -3438.8, facing: [-0.8473, 0.5312], shape: { kind: 'fountain', left: 9.4, right: 9.4, deep: 9.4 } }

/** The wall round the school, in metres right and forward. */
const SCHOOL: Ring = [[-46, -39], [-51, 119], [-32, 134], [-3, 133], [35, 123], [83, 105], [98, 73], [115, 32], [119, -8], [149, -18], [160, -49]]

export function inside(ring: Ring, right: number, forward: number): boolean {
  let found = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i]
    const [bx, by] = ring[j]
    if (ay > forward !== by > forward && right < ((bx - ax) * (forward - ay)) / (by - ay) + ax) found = !found
  }
  return found
}

/** Whether a place, in metres right and forward, is in the grounds. */
export function covers(shape: Shape, right: number, forward: number): boolean {
  const across = Math.abs(right)
  switch (shape.kind) {
    case 'mosque':
      return (right > -89 && right < 84 && forward > -71 && forward < 217) || (right > 45 && right < 122 && forward > 92 && forward < 158)
    case 'monument':
      return (across < 32 && forward > -38 && forward < 27) || (across < 23 && forward >= 27 && forward < 106)
        || Math.hypot(right - 0.9, forward + 58) < 20 || Math.hypot(right + 43.5, forward - 55) < 10
    case 'centaurus':
      // The steps come further out on the left, where the ground is lower.
      return right > -99 && right < 98 && forward > -41.5 && forward < (right > 0 ? 47.5 : 51.5)
    case 'court':
      return across < 70 && forward > -180 && forward < 16
    case 'cabinet':
      return across < 59.5 && Math.abs(forward) < 55.5
    case 'fountain':
      return right > -shape.left && right < shape.right && Math.abs(forward) < shape.deep
    case 'presidency':
      return across < 48 && Math.abs(forward) < 92
    case 'parliament':
      return across < 63 && forward > -60 && forward < 81.5
    case 'school':
      return inside(SCHOOL, right, forward)
    case 'campus':
      return inside(shape.edge, right, forward)
    case 'footbridge': // which runs forward, and has the road and its kerbs in the middle
      return across < 4 && Math.abs(forward) > 13.4 && Math.abs(forward) < shape.half
    case 'station':
      return Math.abs(right - shape.middle) < shape.half && Math.abs(forward) < shape.deep
  }
}

export function local({ x: px, z: pz, facing: [fx, fz] }: Plot, x: number, z: number): [right: number, forward: number] {
  const [dx, dz] = [x - px, z - pz]
  return [dz * fx - dx * fz, dx * fx + dz * fz]
}

export const within = (plots: Plot[], x: number, z: number) => plots.some((it) => covers(it.shape, ...local(it, x, z)))

export const square = (x: number, z: number) => Math.floor(x / 16) * 65536 + Math.floor(z / 16)

/** Whether a bus going by would pass over a point. */
export function passes({ x: lx, z: lz, near }: Lanes, x: number, z: number): boolean {
  for (const i of near.get(square(x, z)) ?? []) {
    const j = (i + 1) % lx.length
    const [dx, dz] = [lx[j] - lx[i], lz[j] - lz[i]]
    const t = Math.min(Math.max(((x - lx[i]) * dx + (z - lz[i]) * dz) / (dx * dx + dz * dz), 0), 1)
    if (Math.hypot(x - lx[i] - dx * t, z - lz[i] - dz * t) < 1.6) return true
  }
  return false
}

/** Whether to plant nothing at a place. */
export const keptClear = (world: World, plots: Plot[], lanes: Lanes) => (x: number, z: number) =>
  within(plots, x, z) || passes(lanes, x, z) || world.flyovers.some((it) => it.within(x, z, 0.5))
