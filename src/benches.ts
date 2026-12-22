/**
 * Level roads on hillsides. The terrain is far coarser than a road, so a road laid on it tilts
 * with the hill. Here the ground near each hill road is worked out again on a finer grid, dug
 * away above the road and built up below it. World.ground, physics and the picture all use it.
 */
import * as THREE from 'three'
import { CELL, groundColour, type City, type Segment, type Tile } from './tiles.ts'
import type { World } from './world.ts'

const N = 48 // squares along a side of a cell. They fit exactly inside the terrain's own triangles.
const SQUARE = CELL / N
const REACH = 15 // metres beyond a road that digging and filling can spread
const BANK = 1 // steepest side of a cutting, as rise over run
const PIECE = 8 // metres of road worked out at a time
const KEEP = 1200 // cells to remember
const SKIRT = 6

interface Piece { ax: number; az: number; bx: number; bz: number; half: number; ha: number; hb: number; ka: number; kb: number }

export class Benches {
  private world: World
  private city: City
  private cells = new Map<number, Float32Array | null>()
  private drawn = new Map<number, { mesh: THREE.Mesh; tile: Tile; slot: number }>()
  private near: number

  constructor(world: World, city: City) {
    this.world = world
    this.city = city
    this.near = matchMedia('(pointer: coarse)').matches ? 250 : 450
    world.benches = this
  }

  /** Ground height where there is a hill road nearby, otherwise null. */
  height(x: number, z: number): number | null {
    const { x0, z0 } = this.world.info
    const [ci, cj] = [Math.floor((x - x0) / CELL), Math.floor((z - z0) / CELL)]
    const grid = this.grid(ci, cj)
    if (!grid) return null
    const u = Math.min(Math.max((x - x0 - ci * CELL) / SQUARE, 0), N - 1e-6)
    const v = Math.min(Math.max((z - z0 - cj * CELL) / SQUARE, 0), N - 1e-6)
    const [i, j] = [Math.floor(u), Math.floor(v)]
    const [a, b, k] = [u - i, v - j, j * (N + 1) + i]
    const [h10, h01] = [grid[k + 1], grid[k + N + 1]]
    if (a + b <= 1) return grid[k] + (h10 - grid[k]) * a + (h01 - grid[k]) * b
    const h = grid[k + N + 2]
    return h + (h01 - h) * (1 - a) + (h10 - h) * (1 - b)
  }

  /** The reshaped ground of a cell as triangles about its centre, or null if it is untouched. */
  solid(ci: number, cj: number): { points: Float32Array; index: Uint32Array } | null {
    const grid = this.grid(ci, cj)
    if (!grid) return null
    const points = new Float32Array(grid.length * 3)
    grid.forEach((h, k) => points.set([((k % (N + 1)) - N / 2) * SQUARE, h, (Math.floor(k / (N + 1)) - N / 2) * SQUARE], k * 3))
    return { points, index: SOLID_INDEX }
  }

  /** Show the finer ground around the camera, a cell at a time. */
  update(camera: THREE.Vector3) {
    const { x0, z0 } = this.world.info
    const [ci, cj] = [Math.floor((camera.x - x0) / CELL), Math.floor((camera.z - z0) / CELL)]
    const away = (i: number, j: number) => {
      const [x, z] = [x0 + (i + 0.5) * CELL, z0 + (j + 0.5) * CELL]
      return Math.hypot(x - camera.x, z - camera.z, camera.y - this.world.bed(x, z)) - CELL / 2
    }
    for (const [key, { mesh, tile, slot }] of this.drawn) {
      if (away(key % 4096, Math.floor(key / 4096)) < this.near * 1.2) continue
      tile.group.remove(mesh)
      mesh.geometry.dispose()
      tile.cutOut(slot, false)
      this.drawn.delete(key)
    }
    const rings = Math.ceil(this.near / CELL)
    for (let ring = 0; ring <= rings; ring++) {
      for (let j = cj - ring; j <= cj + ring; j++) {
        for (let i = ci - ring; i <= ci + ring; i++) {
          if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== ring) continue
          const key = j * 4096 + i
          if (this.drawn.has(key) || away(i, j) > this.near) continue
          const grid = this.grid(i, j)
          if (!grid) continue
          this.draw(key, i, j, grid)
          return
        }
      }
    }
  }

  private draw(key: number, ci: number, cj: number, grid: Float32Array) {
    const { x0, z0, tile: side } = this.world.info
    const [left, top] = [x0 + ci * CELL, z0 + cj * CELL]
    const tile = this.city.tileAt(left + 1, top + 1)!
    const count = grid.length + EDGE.length
    const [position, normal, colour] = [0, 0, 0].map(() => new Float32Array(count * 3))
    const uv = new Float32Array(count * 2)
    const c = new THREE.Color()
    const w = N + 1
    for (let k = 0; k < count; k++) {
      const from = k < grid.length ? k : EDGE[k - grid.length]
      const [i, j] = [from % w, Math.floor(from / w)]
      const [x, z] = [left + i * SQUARE - tile.x, top + j * SQUARE - tile.z]
      const at = (u: number, v: number) => u >= 0 && v >= 0 && u < w && v < w
        ? grid[v * w + u] : this.world.ground(left + u * SQUARE, top + v * SQUARE)
      const sx = (at(i + 1, j) - at(i - 1, j)) / (2 * SQUARE)
      const sz = (at(i, j + 1) - at(i, j - 1)) / (2 * SQUARE)
      const length = Math.hypot(sx, 1, sz)
      position.set([x, grid[from] - (from === k ? 0 : SKIRT), z], k * 3)
      normal.set([-sx / length, 1 / length, -sz / length], k * 3)
      groundColour(c, grid[from], Math.hypot(sx, sz)).toArray(colour, k * 3)
      uv.set([x / side + 0.5, 0.5 - z / side], k * 2)
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setIndex(DRAWN_INDEX)
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3))
    geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3))
    geometry.setAttribute('color', new THREE.BufferAttribute(colour, 3))
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    geometry.computeBoundingSphere()
    const mesh = new THREE.Mesh(geometry, tile.terrain.material)
    mesh.receiveShadow = true
    tile.group.add(mesh)
    const n = side / CELL
    const slot = (cj % n) * n + (ci % n)
    tile.cutOut(slot, true)
    this.drawn.set(key, { mesh, tile, slot })
  }

  private grid(ci: number, cj: number): Float32Array | null {
    const key = cj * 4096 + ci
    const known = this.cells.get(key)
    if (known !== undefined) return known
    const { x0, z0 } = this.world.info
    const tile = this.city.tileAt(x0 + (ci + 0.5) * CELL, z0 + (cj + 0.5) * CELL)
    if (!tile?.data) return null // not remembered, as the roads are still to come
    if (this.cells.size > KEEP) this.cells.clear()
    const grid = this.shape(tile, ci, cj)
    this.cells.set(key, grid)
    return grid
  }

  private shape(tile: Tile, ci: number, cj: number): Float32Array | null {
    const { world } = this
    const { x0, z0 } = world.info
    const [left, top] = [x0 + ci * CELL, z0 + cj * CELL]
    const pieces = this.pieces(tile, ci, cj, left, top)
    if (!pieces.length) return null
    const w = N + 1
    const grid = new Float32Array(w * w)
    const weights = new Float32Array(w * w)
    const sums = new Float32Array(w * w)
    for (let k = 0; k < grid.length; k++) grid[k] = world.bed(left + (k % w) * SQUARE, top + Math.floor(k / w) * SQUARE)
    for (const { ax, az, bx, bz, half, ha, hb, ka, kb } of pieces) {
      const reach = half + REACH
      const from = (a: number, b: number, o: number) => Math.max(0, Math.ceil((Math.min(a, b) - reach - o) / SQUARE))
      const to = (a: number, b: number, o: number) => Math.min(N, Math.floor((Math.max(a, b) + reach - o) / SQUARE))
      const [dx, dz] = [bx - ax, bz - az]
      const square = dx * dx + dz * dz || 1
      for (let j = from(az, bz, top); j <= to(az, bz, top); j++) {
        for (let i = from(ax, bx, left); i <= to(ax, bx, left); i++) {
          const [px, pz] = [left + i * SQUARE - ax, top + j * SQUARE - az]
          const t = Math.min(Math.max((px * dx + pz * dz) / square, 0), 1)
          const d = Math.hypot(px - dx * t, pz - dz * t)
          if (d >= reach) continue
          const out = Math.max(d - half, 0)
          const k = j * w + i
          const road = ha + (hb - ha) * t
          const cut = Math.min(Math.max(grid[k], road - out * BANK), road + out * BANK)
          // The closest road decides, and its effect fades out before the limit.
          const near = Math.max(d / half, 0.15)
          const weight = ((1 - out / REACH) / (near * near)) ** 2
          weights[k] += weight
          sums[k] += weight * (cut - grid[k]) * (ka + (kb - ka) * t)
        }
      }
    }
    for (let k = 0; k < grid.length; k++) grid[k] += sums[k] / (weights[k] + 0.004)
    return grid
  }

  /** Short lengths of road near a cell, with the height of each end and how much it needs levelling. */
  private pieces(tile: Tile, ci: number, cj: number, left: number, top: number): Piece[] {
    const n = this.city.tileSize / CELL
    const [i0, j0] = [ci % n, cj % n]
    const segments = new Set<Segment>()
    for (let j = Math.max(j0 - 1, 0); j <= Math.min(j0 + 1, n - 1); j++) {
      for (let i = Math.max(i0 - 1, 0); i <= Math.min(i0 + 1, n - 1); i++) {
        for (const segment of tile.cell(i, j).segments) if (segment.kind < 3) segments.add(segment)
      }
    }
    const pieces: Piece[] = []
    for (const { ax, az, bx, bz, width } of segments) {
      const half = width / 2 + 2.3
      const reach = half + REACH
      const count = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / PIECE))
      let last: { t: number; h: number; k: number } | null = null
      for (let s = 0; s < count; s++) {
        const [t, u] = [s / count, (s + 1) / count]
        const [px, pz, qx, qz] = [ax + (bx - ax) * t, az + (bz - az) * t, ax + (bx - ax) * u, az + (bz - az) * u]
        if (Math.max(px, qx) < left - reach || Math.min(px, qx) > left + CELL + reach ||
          Math.max(pz, qz) < top - reach || Math.min(pz, qz) > top + CELL + reach) continue
        const a: { t: number; h: number; k: number } = last?.t === s ? last : { t: s, ...this.line(px, pz) }
        const b = { t: s + 1, ...this.line(qx, qz) }
        last = b
        if (a.k || b.k) pieces.push({ ax: px, az: pz, bx: qx, bz: qz, half, ha: a.h, hb: b.h, ka: a.k, kb: b.k })
      }
    }
    return pieces
  }

  /** The height of a road through a point. It depends on nothing else, so that roads always meet. */
  private line(x: number, z: number): { h: number; k: number } {
    const g = (dx: number, dz: number) => this.world.bed(x + dx, z + dz)
    const middle = g(0, 0)
    // The steepest way off, rather than the slope across, which is nothing on top of a ridge.
    const steepest = Math.max(...[g(20, 0), g(-20, 0), g(0, 20), g(0, -20), g(14, 14), g(-14, -14), g(14, -14), g(-14, 14)]
      .map((h) => Math.abs(h - middle))) / 20
    return {
      h: (2 * middle + g(9, 0) + g(-9, 0) + g(0, 9) + g(0, -9) + g(6, 6) + g(-6, -6) + g(6, -6) + g(-6, 6)) / 10,
      k: THREE.MathUtils.smoothstep(steepest, 0.05, 0.11),
    }
  }
}

const SOLID_INDEX = new Uint32Array(N * N * 6)
for (let j = 0, k = 0; j < N; j++) {
  for (let i = 0; i < N; i++, k += 6) {
    const a = j * (N + 1) + i
    SOLID_INDEX.set([a, a + N + 1, a + 1, a + 1, a + N + 1, a + N + 2], k)
  }
}

/** The rim, which gets a skirt to hide the step down to coarser ground. */
const EDGE: number[] = []
for (let i = 0; i < N; i++) EDGE.push(i)
for (let j = 0; j < N; j++) EDGE.push(j * (N + 1) + N)
for (let i = N; i > 0; i--) EDGE.push(N * (N + 1) + i)
for (let j = N; j > 0; j--) EDGE.push(j * (N + 1))
const skirt = EDGE.flatMap((a, k) => {
  const m = (k + 1) % EDGE.length
  const [b, c, d] = [EDGE[m], (N + 1) ** 2 + k, (N + 1) ** 2 + m]
  return [a, b, c, b, d, c, a, c, b, b, c, d]
})
const DRAWN_INDEX = new THREE.BufferAttribute(new Uint16Array([...SOLID_INDEX, ...skirt]), 1)
