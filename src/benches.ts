/** Draws the ground that levels.ts makes level for hill roads, in place of the terrain there. */
import * as THREE from 'three'
import { Levels, N, SOLID_INDEX, SQUARE } from './levels.ts'
import { CELL, groundColour, type City, type Tile } from './tiles.ts'
import type { World } from './world.ts'

const SKIRT = 6

export class Benches extends Levels {
  private city: City
  private drawn = new Map<number, { mesh: THREE.Mesh; tile: Tile; slot: number }>()
  private near: number

  constructor(world: World, city: City) {
    super(world, city)
    this.city = city
    this.near = matchMedia('(pointer: coarse)').matches ? 250 : 450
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
