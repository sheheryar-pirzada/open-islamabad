/**
 * Trees, boundary walls, roof tanks, street lights and the like. The map does not say where
 * these are, so they are worked out near the player from what it does say: parks, forests,
 * roads and houses. The same place always comes out the same.
 */
import * as THREE from 'three'
import { LAMPS } from './daylight.ts'
import { baysOf, floorHeight, floorsOf, FLATS, HOUSE, OFFICE, SHOPS } from './facade.ts'
import { kerbed, SURFACE, type Patch } from './ground.ts'
import { makeLamplight, PARAPET, Places, Pool, type Shapes } from './kit.ts'
import { CELL, type City, type Tile } from './tiles.ts'
import { timed } from './timing.ts'
import type { World } from './world.ts'

const BLOCK = 4 // cells along a side. Planting is worked out one block at a time.
const METRES = 2 // for each pixel of the plan used to keep things apart
const MARGIN = 10 // pixels round the plan

const PLANTS = ['shade', 'eucalyptus', 'pine', 'palm', 'shrub', 'thicket']
const [SHADE, EUCALYPTUS, PINE, PALM, SHRUB, THICKET] = [0, 1, 2, 3, 4, 5]
const PARTS = ['tank', 'cooler', 'dish', 'solar', 'stairhead', 'balcony', 'porch', 'gate', 'wall', 'lamp', 'kerb', 'edging', 'parapet']

const GRID = 7 // metres between places a plant might grow
/** Chance of a plant at each of those, for each kind of area on the map. */
const PLANTING = [0.3, 0.09, 0.06, 0.12, 0.36, 0.55, 0, 0, 0]
const HILLSIDE = 0.58
/** The scrub on the hills, which is nearly unbroken. Beyond where it is drawn, the ground is coloured to match. */
const SCRUB = { grid: 4.2, within: 1100, whole: 260, least: 0.25 } // metres, and the share of it left at the far edge
const ELSEWHERE = 0.07

const TRUNKS = [0.3, 0.25, 0.3, 0.28, 0, 0]
const TANKS = ['#2f64a8', '#3a72b8', '#e6e6e0', '#24282b', '#2f7d5b'].map((c) => new THREE.Color(c))
const GATES = ['#6d757d', '#9a6f52', '#4f8272', '#a9adae', '#b8955a', '#f4f0e6'].map((c) => new THREE.Color(c))
const WHITE = new THREE.Color('#ffffff')
const YELLOW = new THREE.Color('#d9b04c')
const KERB = 2 // metres in each piece
const PARAPET_EVERY = 2.9 // metres, which leaves gaps for people but not for cars
const DROP = 1.2 // metres of fall beyond a hill road that call for a parapet

/** Something thin that stops people and cars. A trunk has no depth, and its width is its radius. */
export interface Solid { x: number; z: number; w: number; d: number; angle: number; base: number; height: number }
/** A plant whose place is known. */
export interface Planted { kind: 'shade' | 'eucalyptus' | 'pine' | 'palm' | 'shrub'; x: number; z: number; size: number }
interface Plot { x: number; y: number; z: number; plants: Places[]; parts: Places[]; solids: Solid[]; patches: Patch[] }

export class Dressing {
  group = new THREE.Group()
  private world: World
  private city: City
  private avoid: (x: number, z: number) => boolean
  private planted: Planted[]
  private blocks = new Map<string, Plot[]>()
  private scrubby = new Set<string>() // blocks whose scrub has been worked out
  private plants: Pool[][]
  private parts: Pool[]
  private lamplight = makeLamplight()
  private pools: Pool
  private plan: CanvasRenderingContext2D
  private at = new THREE.Vector3(Infinity, 0, 0)
  private facing = new THREE.Vector3()
  private stale = true
  private wait = 0
  private reach: number

  constructor(world: World, city: City, shapes: Shapes, material: THREE.Material, lamp: THREE.Material, avoid: (x: number, z: number) => boolean, planted: Planted[] = []) {
    this.world = world
    this.city = city
    this.avoid = avoid
    this.planted = planted
    this.reach = matchMedia('(pointer: coarse)').matches ? 0.5 : 1
    this.plants = PLANTS.map((name) => [0, 1, 2].map((level) => new Pool(shapes.get(`${name}-${level}`)!, material, level < 2)))
    this.parts = PARTS.map((name) => new Pool(shapes.get(name)!, name === 'lamp' ? lamp : material, true))
    this.pools = new Pool(this.lamplight.geometry, this.lamplight.material, false)
    for (const pool of [...this.plants.flat(), ...this.parts, this.pools]) this.group.add(pool.group)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = (BLOCK * CELL) / METRES + MARGIN * 2
    this.plan = canvas.getContext('2d', { willReadFrequently: true })!
  }

  /** Thin solid things in one cell, for physics. */
  solids(ci: number, cj: number): Solid[] {
    const plots = this.block(Math.floor(ci / BLOCK), Math.floor(cj / BLOCK))
    return plots?.[(cj % BLOCK) * BLOCK + (ci % BLOCK)].solids ?? []
  }

  /** Drives and front lawns in the cell at a position. */
  patches(x: number, z: number): Patch[] {
    const { x0, z0 } = this.world.info
    const [ci, cj] = [Math.floor((x - x0) / CELL), Math.floor((z - z0) / CELL)]
    const plots = this.block(Math.floor(ci / BLOCK), Math.floor(cj / BLOCK))
    return plots?.[(cj % BLOCK) * BLOCK + (ci % BLOCK)].patches ?? []
  }

  /** Whether there is a trunk or a wall within `margin` metres. */
  blocked(x: number, z: number, margin: number): boolean {
    const { x0, z0 } = this.world.info
    return this.solids(Math.floor((x - x0) / CELL), Math.floor((z - z0) / CELL)).some((s) => {
      const [dx, dz] = [x - s.x, z - s.z]
      if (!s.d) return Math.hypot(dx, dz) < s.w + margin
      const [cos, sin] = [Math.cos(s.angle), Math.sin(s.angle)]
      return Math.abs(dx * cos - dz * sin) < s.w / 2 + margin && Math.abs(dx * sin + dz * cos) < s.d / 2 + margin
    })
  }

  update(view: THREE.Camera, dt: number) {
    const camera = view.position
    const facing = view.getWorldDirection(new THREE.Vector3())
    this.wait -= dt
    this.pools.group.visible = LAMPS.value > 0.01
    this.lamplight.material.opacity = LAMPS.value * 0.42
    const { x0, z0 } = this.world.info
    const size = BLOCK * CELL
    const far = 3000 * this.reach
    const height = camera.y - this.world.ground(camera.x, camera.z)
    // Work out one more block, the nearest that is missing.
    if (height < far) {
      const [bi, bj] = [Math.floor((camera.x - x0) / size), Math.floor((camera.z - z0) / size)]
      const rings = Math.ceil(far / size)
      let best: [number, number] | null = null
      let nearest = far
      for (let j = bj - rings; j <= bj + rings; j++) {
        for (let i = bi - rings; i <= bi + rings; i++) {
          if (this.blocks.has(`${i},${j}`)) continue
          const x = x0 + (i + 0.5) * size
          const z = z0 + (j + 0.5) * size
          const d = Math.max(Math.hypot(x - camera.x, z - camera.z) - size * 0.7, 0)
          if (d < nearest && this.city.tileAt(x, z)?.data) [best, nearest] = [[i, j], d]
        }
      }
      if (best) {
        this.block(...best)
        this.stale = true
      } else this.scrubNear(camera)
    }
    if (this.wait > 0 || (!this.stale && camera.distanceTo(this.at) < 10 + height * 0.03 && facing.dot(this.facing) > 0.96)) return
    this.wait = 0.08
    this.stale = false
    this.at.copy(camera)
    this.facing.copy(facing)
    this.show(camera, far)
  }

  /** Choose what to draw, and in how much detail. */
  private show(camera: THREE.Vector3, far: number) {
    const pools = [...this.plants.flat(), ...this.parts, this.pools]
    for (const pool of pools) pool.begin()
    const { x0, z0 } = this.world.info
    const size = BLOCK * CELL
    for (const [key, plots] of this.blocks) {
      const [i, j] = key.split(',').map(Number)
      const away = Math.hypot(x0 + (i + 0.5) * size - camera.x, z0 + (j + 0.5) * size - camera.z)
      if (away > far * 1.6) {
        this.blocks.delete(key)
        this.scrubby.delete(key)
      }
      if (away > far + size) continue
      for (const plot of plots) {
        const d = Math.max(Math.hypot(plot.x - camera.x, plot.y - camera.y, plot.z - camera.z) - 62, 0)
        if (d > far) continue
        // Leave out what is well outside the view. Nearby things stay, for their shadows.
        if (d > 130 && (plot.x - camera.x) * this.facing.x + (plot.y - camera.y) * this.facing.y +
          (plot.z - camera.z) * this.facing.z < (d + 62) * 0.3) continue
        const level = d < 32 ? 0 : d < 320 * this.reach ? 1 : 2
        // Thin them out in the distance. They are in no particular order, so this takes evenly.
        const share = Math.min(1, Math.max(0.12, 1.15 - d / 2200))
        plot.plants.forEach((places, k) => {
          if (k === SHRUB && d > 350) return
          if (k === THICKET) {
            const [whole, within] = [SCRUB.whole * this.reach, SCRUB.within * this.reach]
            if (d < within) this.plants[k][level].add(places, Math.ceil(places.count * THREE.MathUtils.mapLinear(Math.max(d, whole), whole, within, 1, SCRUB.least)))
            return
          }
          this.plants[k][level].add(places, Math.ceil(places.count * share))
        })
        plot.parts.forEach((places, k) => {
          const name = PARTS[k]
          const within = name === 'kerb' || name === 'edging' ? 150 : name === 'parapet' ? 500 : name === 'lamp' ? 700 : name === 'stairhead' || name === 'wall' || name === 'porch' ? 600 : name === 'tank' || name === 'solar' ? 380 : 170
          if (d >= within * this.reach) return
          this.parts[k].add(places)
          if (name === 'lamp') this.pools.add(places)
        })
      }
    }
    for (const pool of pools) pool.end()
  }

  /** Work out the scrub for the nearest block that lacks it. There is a lot, so only close to the player. */
  private scrubNear(camera: THREE.Vector3) {
    const { x0, z0 } = this.world.info
    const size = BLOCK * CELL
    let best: string | null = null
    let nearest = SCRUB.within * this.reach + size * 0.75
    for (const key of this.blocks.keys()) {
      const [i, j] = key.split(',').map(Number)
      const d = Math.hypot(x0 + (i + 0.5) * size - camera.x, z0 + (j + 0.5) * size - camera.z)
      if (this.scrubby.has(key)) {
        if (d < SCRUB.within * 2.5) continue
        for (const plot of this.blocks.get(key)!) plot.plants[THICKET] = new Places()
        this.scrubby.delete(key)
      } else if (d < nearest) [best, nearest] = [key, d]
    }
    if (!best) return
    this.scrubby.add(best)
    const [bi, bj] = best.split(',').map(Number)
    const [left, top] = [x0 + bi * size, z0 + bj * size]
    const tile = this.city.tileAt(left + size / 2, top + size / 2)
    if (tile?.data && timed('dressing scrub', () => this.scrub(tile, left, top, this.blocks.get(best)!, chances(bi * 6151 + bj * 49157 + 5)))) this.stale = true
  }

  /** Cover the slopes of a block in bushes that all but touch. */
  private scrub(tile: Tile, left: number, top: number, plots: Plot[], next: () => number): boolean {
    const { world } = this
    const size = BLOCK * CELL
    // How hilly and how steep it is, on the same grid as the terrain.
    const { cell } = world.info
    const cells = size / cell
    const slopes = Array.from({ length: cells * cells }, (_, k) => {
      const [x, z] = [left + ((k % cells) + 0.5) * cell, top + (Math.floor(k / cells) + 0.5) * cell]
      const slope = Math.hypot(world.bed(x + cell, z) - world.bed(x - cell, z), world.bed(x, z + cell) - world.bed(x, z - cell)) / (2 * cell)
      const height = world.bed(x, z)
      // The forest at the foot of the hills is as thick, though it is level.
      return { slope, hill: hilliness(height, slope), foot: 0.8 * THREE.MathUtils.smoothstep(height, 572, 594) }
    })
    if (!slopes.some(({ hill, foot }) => hill > 0.1 || foot > 0.1)) return false
    for (const plot of plots) plot.plants[THICKET] = new Places()
    const read = this.drawPlan(tile, left, top)
    const n = Math.floor(size / SCRUB.grid)
    const tint = new THREE.Color()
    for (const k of shuffled(n * n, next)) {
      const x = left + ((k % n) + next()) * (size / n)
      const z = top + (Math.floor(k / n) + next()) * (size / n)
      const [roll, big, tone, warm] = [next(), next(), next(), next()]
      const { slope, hill, foot } = slopes[Math.min(Math.floor((z - top) / cell), cells - 1) * cells + Math.min(Math.floor((x - left) / cell), cells - 1)]
      // Thinner at the foot of the hills, and on faces too steep to hold much soil.
      if (roll > 0.95 * Math.max(hill, foot) * (1 - 0.5 * THREE.MathUtils.smoothstep(slope, 1, 1.5))) continue
      const { area, open } = read(x, z)
      if (area !== 5 && roll > 0.95 * hill) continue
      if (!open || !(area < 0 || area === 3 || area === 5) || this.avoid(x, z)) continue
      // Only small bushes fit beside roads and trails.
      const roomy = read(x + 3, z).open && read(x - 3, z).open && read(x, z + 3).open && read(x, z - 3).open
      const s = roomy ? 0.78 + 0.55 * big * big : 0.32 + 0.16 * big
      const light = 0.98 + 0.5 * tone
      tint.setRGB(light * (0.82 + 0.26 * warm), light, light * (0.95 - 0.2 * warm))
      const plot = plots[Math.min(Math.floor((z - top) / CELL), BLOCK - 1) * BLOCK + Math.min(Math.floor((x - left) / CELL), BLOCK - 1)]
      plot.plants[THICKET].add(x, world.ground(x, z) - Math.min(slope, 1) * 0.9 * s, z, next() * 6.283, s, s * (0.85 + 0.4 * next()), s, tint)
    }
    for (const plot of plots) plot.plants[THICKET].pack()
    return true
  }

  private block(bi: number, bj: number): Plot[] | null {
    const key = `${bi},${bj}`
    const done = this.blocks.get(key)
    if (done) return done
    const { x0, z0 } = this.world.info
    const size = BLOCK * CELL
    const tile = this.city.tileAt(x0 + (bi + 0.5) * size, z0 + (bj + 0.5) * size)
    if (!tile?.data) return null
    const plots = timed('dressing block', () => this.plant(tile, x0 + bi * size, z0 + bj * size, chances(bi * 7919 + bj * 104729 + 17)))
    this.blocks.set(key, plots)
    return plots
  }

  private plant(tile: Tile, left: number, top: number, next: () => number): Plot[] {
    const { world } = this
    const size = BLOCK * CELL
    const plots = Array.from({ length: BLOCK * BLOCK }, (_, k): Plot => {
      const x = left + ((k % BLOCK) + 0.5) * CELL
      const z = top + (Math.floor(k / BLOCK) + 0.5) * CELL
      return { x, y: world.ground(x, z), z, plants: PLANTS.map(() => new Places()), parts: PARTS.map(() => new Places()), solids: [], patches: [] }
    })
    const plotAt = (x: number, z: number) => {
      const [i, j] = [Math.floor((x - left) / CELL), Math.floor((z - top) / CELL)]
      return i >= 0 && i < BLOCK && j >= 0 && j < BLOCK ? plots[j * BLOCK + i] : null
    }
    const read = timed('dressing plan', () => this.drawPlan(tile, left, top))
    const shade = new THREE.Color()

    const grow = (kind: number, x: number, z: number, scale: number, known = false) => {
      const plot = plotAt(x, z)
      if (!plot || (!known && this.avoid(x, z)) || world.underpasses.some((it) => it.within(x, z, 2))) return
      const s = scale * (0.75 + next() * 0.5)
      const warmth = next()
      shade.setRGB(0.95 + 0.4 * warmth, 1.02 + 0.25 * next(), 0.9 + 0.2 * (1 - warmth))
      plot.plants[kind].add(x, world.ground(x, z) - 0.1, z, next() * 6.283, s, s * (0.9 + next() * 0.25), s, shade)
      if (TRUNKS[kind]) plot.solids.push({ x, z, w: TRUNKS[kind] * s, d: 0, angle: 0, base: world.ground(x, z) - 0.5, height: 3.5 })
    }

    // Plants scattered over open ground, in a shuffled order so that any part of the list is spread out.
    const n = Math.floor(size / GRID)
    for (const k of shuffled(n * n, next)) {
      const x = left + ((k % n) + next()) * GRID
      const z = top + (Math.floor(k / n) + next()) * GRID
      const roll = next()
      if (roll > 0.6) continue // more than any chance below
      const { area, open } = read(x, z)
      if (!open) continue
      const height = world.ground(x, z)
      const slope = Math.hypot(world.ground(x + 30, z) - height, world.ground(x, z + 30) - height) / 30
      const hill = hilliness(height, slope)
      const chance = area < 0 ? Math.max(ELSEWHERE, HILLSIDE * hill) : area === 0 ? PLANTING[0] : Math.max(PLANTING[area], area === 5 || area === 3 ? HILLSIDE * hill : 0)
      if (roll > chance) continue
      const pick = next()
      const high = THREE.MathUtils.smoothstep(height, 680, 950)
      if (hill > 0.3) {
        // Low trees standing a little above the scrub, with pines in groves, and more of them higher up.
        const grove = THREE.MathUtils.smoothstep(Math.sin(x * 0.013 + 2 * Math.sin(z * 0.006)) * Math.sin(z * 0.011 + 1.7 * Math.sin(x * 0.005)), 0.1, 0.7)
        const pine = pick < 0.06 + 0.12 * high + (0.3 + 0.35 * high) * grove
        if (pine) grow(PINE, x, z, 0.68)
        else if (pick < 0.88) grow(SHADE, x, z, 0.6)
      }
      else if (area === 5) grow(pick < 0.55 ? SHADE : pick < 0.75 ? EUCALYPTUS : pick < 0.82 ? PINE : SHRUB, x, z, 0.95)
      else if (area === 0) grow(pick < 0.42 ? SHADE : pick < 0.5 ? PALM : pick < 0.56 ? EUCALYPTUS : SHRUB, x, z, 0.62)
      else if (area < 0 || area === 3) grow(pick < 0.35 ? SHADE : pick < 0.45 ? EUCALYPTUS : SHRUB, x, z, 0.85)
      else grow(pick < 0.5 ? SHADE : pick < 0.62 ? EUCALYPTUS : pick < 0.7 ? PINE : pick < 0.78 ? PALM : SHRUB, x, z, 0.95)
    }

    this.streets(tile, plotAt, read, grow, next)
    for (const { kind, x, z, size } of this.planted) grow(PLANTS.indexOf(kind), x, z, size, true)
    for (const plot of plots) this.dress(tile, plot, read, next)
    const drives = plots.flatMap((plot) => plot.patches).filter((patch) => patch.surface === SURFACE.paving)
    this.kerbs(tile, plotAt, read, drives)
    this.parapets(tile, plotAt, read, drives)
    for (const plot of plots) for (const places of [...plot.plants, ...plot.parts]) places.pack()
    return plots
  }

  /** Rows of trees and lights along the bigger roads. */
  private streets(tile: Tile, plotAt: (x: number, z: number) => Plot | null, read: Read,
    grow: (kind: number, x: number, z: number, scale: number) => void, next: () => number) {
    for (const line of tile.data!.lines) {
      const { kind, width, points: p } = line
      if (kind > 2 || width < 6 || line.under || (line.raised && kind)) continue
      const main = kind < 2
      const lit = main && !tile.hilly(line)
      const row = (Math.abs(p[0] * 31 + p[1] * 17) % 10) / 10 // each road has its own sort of tree
      const species = main ? (row < 0.25 ? PALM : row < 0.5 ? EUCALYPTUS : SHADE) : SHADE
      let tree = 5
      let light = 10
      for (let i = 0; i + 3 < p.length; i += 2) {
        const [ax, az] = [tile.x + p[i] / 10, tile.z + p[i + 1] / 10]
        const [dx, dz] = [p[i + 2] / 10 - p[i] / 10, p[i + 3] / 10 - p[i + 1] / 10]
        const length = Math.hypot(dx, dz)
        if (!length) continue
        const [ux, uz] = [dx / length, dz / length]
        for (; tree < length; tree += main ? 12 : 17) {
          const [x, z] = [ax + ux * tree, az + uz * tree]
          if (line.raised || !plotAt(x, z)) continue
          for (const side of [-1, 1]) {
            if (next() > (main ? 0.8 : 0.4)) continue
            const off = side * (width / 2 + (main ? 3.4 : 2.6) + next())
            if (read(x - uz * off, z + ux * off).open) grow(species, x - uz * off, z + ux * off, main ? 0.95 : 0.65)
          }
        }
        tree -= length
        if (!lit) continue
        for (; light < length; light += 34) {
          // On the left, which is the kerb side in Pakistan, or else the right. Neither will do where other roads run alongside.
          for (const side of [1, -1]) {
            const off = side * (width / 2 + (line.raised ? 0.45 : 1)) // on a flyover, in its wall
            const [x, z] = [ax + ux * light + uz * off, az + uz * light - ux * off]
            if (!line.raised && (read(x, z).built || this.avoid(x, z) || this.onRoad(x, z))) continue
            const plot = plotAt(x, z)
            if (!plot) break
            plot.parts[9].add(x, this.world.ground(x, z), z, Math.atan2(-uz * side, ux * side), 1, 1, 1, WHITE)
            plot.solids.push({ x, z, w: 0.12, d: 0, angle: 0, base: this.world.ground(x, z) - 0.3, height: 5 })
            break
          }
        }
        light -= length
      }
    }
  }

  /** Whether the foot of a lamp would be on a road or path, or right at its edge. */
  private onRoad(x: number, z: number): boolean {
    return [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]].some(([dx, dz]) => this.city.carriageway(x + dx, z + dz))
  }

  /** Raised kerbs, left out at junctions and across drives. */
  private kerbs(tile: Tile, plotAt: (x: number, z: number) => Plot | null, read: Read, drives: Patch[]) {
    const { world, city } = this
    for (const line of tile.data!.lines) {
      const { kind, width, points: p } = line
      if (kind > 2 || line.under || line.raised || !kerbed(kind, width, tile.hilly(line))) continue
      const places = PARTS.indexOf(kind < 2 ? 'kerb' : 'edging')
      for (const side of [-1, 1]) {
        const off = side * (width / 2 + 0.09)
        let from: [number, number] | null = null // where the next piece starts
        let last: [number, number] = [0, 0]
        for (let i = 0; i < p.length; i += 2) {
          const [a, b] = [Math.max(i - 2, 0), Math.min(i + 2, p.length - 2)]
          const [dx, dz] = [p[b] - p[a], p[b + 1] - p[a + 1]]
          const k = off / (Math.hypot(dx, dz) || 1)
          const to: [number, number] = [tile.x + p[i] / 10 - dz * k, tile.z + p[i + 1] / 10 + dx * k]
          if (!from) {
            from = last = to
            continue
          }
          const length = Math.hypot(to[0] - last[0], to[1] - last[1])
          const pieces = Math.max(1, Math.round(length / KERB))
          for (let n = 1; n <= pieces && length > 0.05; n++) {
            const [ax, az] = [last[0] + ((to[0] - last[0]) * (n - 1)) / pieces, last[1] + ((to[1] - last[1]) * (n - 1)) / pieces]
            const [bx, bz] = [ax + (to[0] - last[0]) / pieces, az + (to[1] - last[1]) / pieces]
            const [x, z] = [(ax + bx) / 2, (az + bz) / 2]
            const plot = plotAt(x, z)
            if (!plot || read(x, z).built || this.avoid(x, z) || city.carriageway(x, z) || crossed(drives, x, z)) continue
            const [ya, yb] = [world.ground(ax, az), world.ground(bx, bz)]
            if (Math.abs(yb - ya) > 1) continue // from an underpass to the bridge over it
            plot.parts[places].add(x, (ya + yb) / 2, z, Math.atan2(az - bz, bx - ax), length / pieces, 1, 1,
              kind === 0 ? YELLOW : WHITE, yb - ya)
          }
          last = to
        }
      }
    }
  }

  /** Low walls beside hill roads, wherever the ground falls away. */
  private parapets(tile: Tile, plotAt: (x: number, z: number) => Plot | null, read: Read, drives: Patch[]) {
    const { world, city } = this
    for (const line of tile.data!.lines) {
      const { kind, width, points: p } = line
      if (kind > 2 || width < 5 || !tile.hilly(line)) continue
      for (const side of [-1, 1]) {
        const off = side * (width / 2 + 1.2)
        let due = PARAPET_EVERY / 2 // metres to the next one
        for (let i = 0; i + 3 < p.length; i += 2) {
          const [ax, az] = [tile.x + p[i] / 10, tile.z + p[i + 1] / 10]
          const [dx, dz] = [(p[i + 2] - p[i]) / 10, (p[i + 3] - p[i + 1]) / 10]
          const length = Math.hypot(dx, dz)
          if (!length) continue
          const [ux, uz] = [dx / length, dz / length]
          for (; due < length; due += PARAPET_EVERY) {
            const [mx, mz] = [ax + ux * due, az + uz * due]
            const [x, z] = [mx - uz * off, mz + ux * off]
            const plot = plotAt(x, z)
            if (!plot) continue
            const beyond = off + side * 5
            if (world.ground(mx, mz) - world.ground(mx - uz * beyond, mz + ux * beyond) < DROP) continue
            // Clear of every road at both ends as well, so that none stands across a junction or a bend.
            const ends = [-1.2, 0, 1.2].map((t) => [x + ux * t, z + uz * t])
            if (read(x, z).built || this.avoid(x, z) || crossed(drives, x, z) || ends.some(([a, b]) => city.carriageway(a, b))) continue
            const [ya, yb] = [ends[0], ends[2]].map(([a, b]) => world.ground(a, b))
            const y = (ya + yb) / 2
            const turn = Math.atan2(-uz, ux)
            const { length: long, depth, height, sunk } = PARAPET
            plot.parts[PARTS.indexOf('parapet')].add(x, y, z, turn, 1, 1, 1, WHITE, (yb - ya) / 2.4)
            plot.solids.push({ x, z, w: long, d: depth, angle: turn, base: y - sunk, height: height + sunk })
          }
          due -= length
        }
      }
    }
  }

  /** The parts that turn boxes into houses, flats and shops. */
  private dress(tile: Tile, plot: Plot, read: Read, next: () => number) {
    const { world } = this
    const { x0, z0 } = world.info
    const put = (name: string, x: number, y: number, z: number, turn: number, colour = WHITE, sx = 1, sy = 1, sz = 1) =>
      plot.parts[PARTS.indexOf(name)].add(x, y, z, turn, sx, sy, sz, colour)
    const cell = tile.cell(
      Math.floor((plot.x - x0) / CELL) % (this.city.tileSize / CELL), Math.floor((plot.z - z0) / CELL) % (this.city.tileSize / CELL))
    for (const o of cell.outlines) {
      const { ring, top } = tile.outline(o)
      for (let k = 0; k < 2; k++) {
        // Near a corner, but in from both edges, which is on the roof whatever the shape.
        const c = ring[Math.floor(next() * ring.length)]
        const m = ring.reduce((s, p) => [s[0] + p.x / ring.length, s[1] + p.y / ring.length], [0, 0])
        const [x, z] = [c.x + (m[0] - c.x) * 0.3, c.y + (m[1] - c.y) * 0.3]
        if (read(tile.x + x, tile.z + z).built) put('tank', tile.x + x, top, tile.z + z, next() * 6.283, choose(TANKS, next()))
      }
    }
    for (const i of cell.boxes) {
      const { x: bx, z: bz, w, d, angle, top } = tile.box(i)
      if (w * d < 30) continue
      const [cx, cz] = [bx + tile.x, bz + tile.z]
      const { kind, colour } = tile.look(i)
      const height = tile.data!.boxes[i * 6 + 5] / 10
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
      const place = (u: number, v: number): [number, number] => [cx + u * cos + v * sin, cz - u * sin + v * cos]
      const on = (name: string, u: number, v: number, turn: number, tint = WHITE) => {
        const [x, z] = place(u, v)
        put(name, x, top, z, angle + turn, tint)
      }

      // The roof: stairs in one corner, tanks in another, and perhaps panels between.
      const [sx, sz] = [next() < 0.5 ? -1 : 1, next() < 0.5 ? -1 : 1]
      if (Math.min(w, d) > 5.5 && next() < 0.75) on('stairhead', sx * (w / 2 - 1.9), sz * (d / 2 - 2.2), sz > 0 ? Math.PI : 0, colour)
      const tanks = kind === HOUSE ? 1 + Number(next() < 0.35) : 2 + Math.floor(next() * 3)
      const tint = choose(TANKS, next())
      for (let k = 0; k < tanks && w > 3 + k * 1.4; k++) on('tank', -sx * (w / 2 - 1.1 - k * 1.4), sz * (d / 2 - 1), 0, tint)
      if (w > 7 && d > 9 && next() < 0.38) {
        // Panels face south, however the house stands.
        const quarter = Math.round(-angle / (Math.PI / 2)) * (Math.PI / 2)
        on('solar', 0, -sz * (d / 2 - 3.4) * Number(d > 11), quarter)
      }
      if (next() < 0.25) on('dish', -sx * (w / 2 - 1), -sz * (d / 2 - 1), next() * 1.2 - 0.6)
      if (kind === OFFICE) continue

      // Each side of the building: its outward direction, length, and how far to a road.
      const sides = [0, 1, 2, 3].map((k) => {
        const across = k % 2 === 1
        const [nu, nv] = [[0, 1], [1, 0], [0, -1], [-1, 0]][k]
        const half = (across ? w : d) / 2
        let road = Infinity
        for (let m = 1.5; m < 15; m += 1.5) {
          const seen = read(...place(nu * (half + m), nv * (half + m)))
          if (seen.road) road = m
          if (seen.road || (seen.built && m > 2)) break
        }
        return { nu, nv, half, road, length: across ? d : w, turn: (k * Math.PI) / 2 }
      })
      const ground = top - height
      const tall = floorHeight(height)
      const floors = floorsOf(height)
      const front = sides.reduce((a, b) => (b.road < a.road ? b : a))
      for (const side of sides) {
        const bays = baysOf(side.length)
        const wide = side.length / bays
        const fix = (name: string, bay: number, off: number, y: number, scale = 1) => {
          const along = (bay + 0.5) * wide - side.length / 2 + off
          const [x, z] = place(side.nu * side.half + side.nv * along, side.nv * side.half - side.nu * along)
          put(name, x, y, z, angle + side.turn, name === 'balcony' ? colour : WHITE, scale)
        }
        for (let floor = 1; floor < floors; floor++) {
          const balconies = side === front ? (kind === FLATS ? 0.6 : kind === SHOPS ? 0.3 : 0.45) : kind === FLATS ? 0.25 : 0
          for (let bay = 0; bay < bays; bay++) {
            if (next() < balconies && side.road > 2) fix('balcony', bay, 0, ground + floor * tall + 0.05, Math.min(1, (wide - 0.2) / 3))
          }
        }
        if (side.length > 5) {
          for (let k = 0; k < (kind === HOUSE ? 1 : floors); k++) {
            if (next() < 0.4) fix('cooler', Math.floor(next() * bays), wide / 2 - 0.02, ground + (Math.floor(next() * floors) + 0.62) * tall)
          }
        }
      }
      if (kind === HOUSE && front.road < 14 && w * d > 55) this.enclose(plot, place, front, angle, read, next, put)
    }
  }

  /** A front wall with a gate, joined back to the house. */
  private enclose(plot: Plot, place: (u: number, v: number) => [number, number],
    front: { nu: number; nv: number; half: number; road: number; length: number; turn: number }, angle: number,
    read: Read, next: () => number,
    put: (name: string, x: number, y: number, z: number, turn: number, colour?: THREE.Color, sx?: number) => void) {
    const { world } = this
    const out = Math.min(front.road - 1.6, 6.5)
    if (out < 1.8) return
    const span = front.length + 1.6
    // a is along the front, b is away from it.
    const at = (a: number, b: number) =>
      place(front.nu * (front.half + b) + front.nv * a, front.nv * (front.half + b) - front.nu * a)
    const plaster = new THREE.Color().setHSL(0.1, 0.12 + next() * 0.12, 0.72 + next() * 0.2)
    const run = (a0: number, b0: number, a1: number, b1: number) => {
      const length = Math.hypot(a1 - a0, b1 - b0)
      const pieces = Math.max(1, Math.round(length / 4)) // short enough to follow a slope
      for (let k = 0; k < pieces; k++) {
        const t = (k + 0.5) / pieces
        const [x, z] = at(a0 + (a1 - a0) * t, b0 + (b1 - b0) * t)
        const seen = read(x, z)
        if (seen.road || this.avoid(x, z)) continue
        const turn = angle + front.turn + (a0 === a1 ? Math.PI / 2 : 0)
        const y = world.ground(x, z)
        put('wall', x, y, z, turn, plaster, length / pieces + 0.1)
        plot.solids.push({ x, z, w: length / pieces, d: 0.24, angle: turn, base: y - 1, height: 2.9 })
      }
    }
    const half = span / 2
    const wide = span > 6.5
    const gate = wide ? (next() < 0.5 ? -1 : 1) * (half - 2.4) : 0
    const [gx, gz] = at(gate, out)
    if (this.avoid(gx, gz) || read(gx, gz).road) return
    put('gate', gx, world.ground(gx, gz), gz, angle + front.turn, choose(GATES, next()), 1)
    plot.solids.push({ x: gx, z: gz, w: 4, d: 0.2, angle: angle + front.turn, base: world.ground(gx, gz) - 1, height: 3.1 })
    // A lawn behind the wall, and a drive from the house out to the street.
    const slab = (a: number, b0: number, b1: number, w: number, surface: string) => {
      const [x, z] = at(a, (b0 + b1) / 2)
      plot.patches.push({ x, z, w, d: b1 - b0, angle: angle + front.turn, surface })
    }
    slab(0, 0, out, span, next() < 0.6 ? SURFACE.grass(0.95) : SURFACE.paving)
    slab(gate, 0, front.road + 1.5, 3.7, SURFACE.paving)
    if (gate - 2.05 > -half + 0.3) run(-half, out, gate - 2.05, out)
    if (gate + 2.05 < half - 0.3) run(gate + 2.05, out, half, out)
    run(-half, 0, -half, out)
    run(half, 0, half, out)
    if (out > 5.6 && wide) {
      const [x, z] = at(gate, 0)
      put('porch', x, world.ground(x, z), z, angle + front.turn, plaster)
    }
  }

  /** A small plan of the block, to look up what is at a place. */
  private drawPlan(tile: Tile, left: number, top: number): Read {
    const g = this.plan
    const pixels = g.canvas.width
    const data = tile.data!
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.globalCompositeOperation = 'source-over'
    g.fillStyle = '#000'
    g.fillRect(0, 0, pixels, pixels)
    const scale = 1 / (METRES * 10)
    const [ox, oz] = [MARGIN + (tile.x - left) / METRES, MARGIN + (tile.z - top) / METRES]
    g.setTransform(scale, 0, 0, scale, ox, oz)
    const trace = (p: Int16Array) => {
      g.moveTo(p[0], p[1])
      for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1])
    }
    for (const { kind, rings } of data.areas) { // red: kind of area
      g.beginPath()
      for (const ring of rings) {
        trace(ring)
        g.closePath()
      }
      g.fillStyle = `rgb(${(kind + 1) * 25},0,0)`
      g.fill('evenodd')
    }
    g.globalCompositeOperation = 'lighter'
    g.lineCap = g.lineJoin = 'round'
    for (const { kind, width, points, under } of data.lines) { // green: roads and tracks
      if (under) continue
      g.beginPath()
      trace(points)
      g.strokeStyle = kind < 3 ? '#00ff00' : '#006000'
      g.lineWidth = width * 10 + 14
      g.stroke()
    }
    g.fillStyle = '#0000ff' // blue: buildings
    for (const { points } of data.outlines) {
      g.beginPath()
      trace(points)
      g.fill()
    }
    const { boxes, boxCount } = data
    const reach = (pixels / 2) * METRES * 10 + 400
    const [mx, mz] = [(left - tile.x + (BLOCK * CELL) / 2) * 10, (top - tile.z + (BLOCK * CELL) / 2) * 10]
    for (let i = 0; i < boxCount * 6; i += 6) {
      if (Math.abs(boxes[i] - mx) > reach || Math.abs(boxes[i + 1] - mz) > reach) continue
      const cos = Math.cos(boxes[i + 4] / 10000) * scale
      const sin = -Math.sin(boxes[i + 4] / 10000) * scale
      g.setTransform(cos, sin, -sin, cos, ox + boxes[i] * scale, oz + boxes[i + 1] * scale)
      g.fillRect(-boxes[i + 2] / 2, -boxes[i + 3] / 2, boxes[i + 2], boxes[i + 3])
    }
    const seen = g.getImageData(0, 0, pixels, pixels).data
    return (x, z) => {
      const i = Math.floor((x - left) / METRES) + MARGIN
      const j = Math.floor((z - top) / METRES) + MARGIN
      if (i < 1 || j < 1 || i > pixels - 2 || j > pixels - 2) return { area: -1, road: false, built: false, open: false }
      const k = (j * pixels + i) * 4
      const clear = (o: number) => seen[k + o + 1] < 50 && seen[k + o + 2] < 50
      return {
        area: Math.round(seen[k] / 25) - 1,
        road: seen[k + 1] > 128,
        built: seen[k + 2] > 128,
        open: clear(0) && clear(4) && clear(-4) && clear(pixels * 4) && clear(-pixels * 4),
      }
    }
  }
}

type Read = (x: number, z: number) => { area: number; road: boolean; built: boolean; open: boolean }

/** Whether a drive runs through a position. */
const crossed = (drives: Patch[], x: number, z: number) => drives.some((p) => {
  const [dx, dz] = [x - p.x, z - p.z]
  const [cos, sin] = [Math.cos(p.angle), Math.sin(p.angle)]
  return Math.abs(dx * cos - dz * sin) < p.w / 2 + KERB / 2 && Math.abs(dx * sin + dz * cos) < p.d / 2 + 1
})

/** How far a place is hillside, from 0 to 1. */
const hilliness = (height: number, slope: number) =>
  Math.max(THREE.MathUtils.smoothstep(slope, 0.1, 0.28), THREE.MathUtils.smoothstep(height, 640, 760))

/** The numbers below `count`, in no particular order. */
function shuffled(count: number, next: () => number): number[] {
  const order = Array.from({ length: count }, (_, i) => i)
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1))
    ;[order[i], order[j]] = [order[j], order[i]]
  }
  return order
}

const choose = <T>(list: T[], r: number): T => list[Math.floor(r * list.length)]

/** Numbers that look random but are the same every time. */
function chances(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
