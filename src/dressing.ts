/** Draws what planting.ts works out near the player, and answers for what of it is solid. */
import * as THREE from 'three'
import type { Crew } from './crew.ts'
import { LAMPS } from './daylight.ts'
import type { Patch } from './ground.ts'
import { CROSSED, makeHalo, makeLamplight, makeShaft, makeSpill, Pool, type loadKit } from './kit.ts'
import { Places, SOLID, unpack, type Block, type Packed, type Plot, type Solid } from './planted.ts'
import type { Parked } from './parked.ts'
import { BLOCK, PARTS, PLANTS, SCRUB, SHRUB, THICKET, VEHICLES, type Planting, type Vehicle } from './planting.ts'
import { CELL, type City } from './tiles.ts'
import type { World } from './world.ts'

const AHEAD = 3 // blocks to have the worker busy with. Few, so that it is soon on to the nearest after a turn.

/** Parts that are street lights, where their heads are, and whether those are over both carriageways. */
const LIT: Record<string, { heads: [x: number, y: number, z: number][]; both: boolean }> = {
  lamp: { heads: [[0, 8.9, 2.1]], both: false },
  curved: { heads: [[0, 8.9, 2.1]], both: false },
  twin: { heads: [[0, 8.9, 2.1], [0, 8.9, -2.1]], both: true },
  crossed: { heads: [[0, CROSSED.high - 0.1, CROSSED.out], [0, CROSSED.high - 0.1, -CROSSED.out]], both: true },
}

/** A block. `x` and `z` are its middle, and `scrub` is whether that is there or on its way. */
interface Planned { bi: number; bj: number; x: number; z: number; plots: Plot[]; scrub: boolean }

export class Dressing {
  group = new THREE.Group()
  private world: World
  private city: City
  private planting: Planting
  private crew: Crew | null
  private blocks = new Map<number, Planned>()
  private asked = new Set<number>()
  private plants: Pool[][]
  private parts: (Pool | null)[] // none for what is parked, which is drawn elsewhere
  private spill = makeSpill()
  private parked: Parked | null = null
  private lamplight = [makeLamplight(), makeLamplight(true)]
  private pools: Pool[]
  private halos: Record<string, Pool>
  /** Phones go without the air lit under the lamps. */
  private shafts: Record<string, Pool>
  private at = new THREE.Vector3(Infinity, 0, 0)
  private facing = new THREE.Vector3()
  private stale = true
  private wait = 0
  private reach: number

  constructor(world: World, city: City, { shapes, material, lamp, board, plate, guide, roofsign }: Awaited<ReturnType<typeof loadKit>>, planting: Planting, crew: Crew | null) {
    this.world = world
    this.city = city
    this.planting = planting
    this.crew = crew
    this.reach = matchMedia('(pointer: coarse)').matches ? 0.5 : 1
    this.plants = PLANTS.map((name) => [0, 1, 2].map((level) => new Pool(shapes.get(`${name}-${level}`)!, material, level < 2)))
    const special: Record<string, THREE.Material> = { board, plate, guide, roofsign }
    this.parts = PARTS.map((name) => VEHICLES.includes(name as Vehicle) ? null
      : name === 'spill' ? new Pool(this.spill.geometry, this.spill.material, false) : new Pool(shapes.get(name)!, name in LIT ? lamp : special[name] ?? material, true))
    this.pools = this.lamplight.map(({ geometry, material }) => new Pool(geometry, material, false))
    this.halos = Object.fromEntries(Object.entries(LIT).map(([name, { heads }]) => {
      const { geometry, material } = makeHalo(heads)
      return [name, new Pool(geometry, material, false)]
    }))
    this.shafts = Object.fromEntries((this.reach < 1 ? [] : Object.entries(LIT)).map(([name, { heads }]) => {
      const { geometry, material } = makeShaft(heads)
      return [name, new Pool(geometry, material, false)]
    }))
    for (const pool of this.all()) this.group.add(pool.group)
  }

  /** Have the cars and motorbikes outside shops drawn. */
  park(parked: Parked) {
    this.parked = parked
    this.stale = true
  }

  private all(): Pool[] {
    return [...this.plants.flat(), ...this.parts.filter((pool) => pool !== null), ...this.pools, ...Object.values(this.halos), ...Object.values(this.shafts)]
  }

  /** Whether what stands at a position is worked out, or never will be. If not, it is asked for. */
  planned(x: number, z: number): boolean {
    const [bi, bj] = this.blockAt(x, z)
    if (this.blocks.has(keyOf(bi, bj)) || !this.city.tileAt(x, z)?.data) return true
    if (this.working) this.ask(bi, bj)
    else this.block(bi, bj)
    return this.blocks.has(keyOf(bi, bj))
  }

  /** Thin solid things in one cell, for physics. */
  solids(ci: number, cj: number): Solid[] {
    const all = this.plot(ci, cj)?.solids ?? []
    return Array.from({ length: all.length / SOLID }, (_, k) => {
      const [x, z, w, d, angle, base, height] = all.slice(k * SOLID, (k + 1) * SOLID)
      return { x, z, w, d, angle, base, height }
    })
  }

  /** Drives and front lawns in the cell at a position. */
  patches(x: number, z: number): Patch[] {
    return this.plot(...this.cellAt(x, z))?.patches ?? []
  }

  /** Whether there is a trunk or a wall within `margin` metres. */
  blocked(x: number, z: number, margin: number): boolean {
    const all = this.plot(...this.cellAt(x, z))?.solids ?? []
    for (let k = 0; k < all.length; k += SOLID) {
      const [dx, dz, w, d] = [x - all[k], z - all[k + 1], all[k + 2], all[k + 3]]
      if (!d) {
        if (Math.hypot(dx, dz) < w + margin) return true
        continue
      }
      const [cos, sin] = [Math.cos(all[k + 4]), Math.sin(all[k + 4])]
      if (Math.abs(dx * cos - dz * sin) < w / 2 + margin && Math.abs(dx * sin + dz * cos) < d / 2 + margin) return true
    }
    return false
  }

  update(view: THREE.Camera, dt: number) {
    const camera = view.position
    const facing = view.getWorldDirection(new THREE.Vector3())
    this.wait -= dt
    for (const pool of [...this.pools, ...Object.values(this.halos), ...Object.values(this.shafts)]) pool.group.visible = LAMPS.value > 0.01
    for (const { material } of this.lamplight) material.opacity = LAMPS.value * 0.5
    this.spill.material.opacity = LAMPS.value * 0.62
    this.parts[PARTS.indexOf('spill')]!.group.visible = LAMPS.value > 0.01
    const far = 3000 * this.reach
    const height = camera.y - this.world.ground(camera.x, camera.z)
    if (height < far && this.asked.size < AHEAD) {
      const next = this.missing(camera, far)
      if (!next) this.scrubNear(camera)
      else if (this.working) this.ask(...next)
      else this.block(...next)
    }
    if (this.wait > 0 || (!this.stale && camera.distanceTo(this.at) < 10 + height * 0.03 && facing.dot(this.facing) > 0.96)) return
    this.wait = 0.08
    this.stale = false
    this.at.copy(camera)
    this.facing.copy(facing)
    this.show(camera, far)
  }

  /** The nearest block still to be worked out. */
  private missing(camera: THREE.Vector3, far: number): [bi: number, bj: number] | null {
    const size = BLOCK * CELL
    const [bi, bj] = this.blockAt(camera.x, camera.z)
    const rings = Math.ceil(far / size)
    let best: [number, number] | null = null
    let nearest = far
    for (let j = bj - rings; j <= bj + rings; j++) {
      for (let i = bi - rings; i <= bi + rings; i++) {
        const key = keyOf(i, j)
        if (this.blocks.has(key) || this.asked.has(key)) continue
        const [x, z] = this.middle(i, j)
        const d = Math.max(Math.hypot(x - camera.x, z - camera.z) - size * 0.7, 0)
        if (d < nearest && this.city.tileAt(x, z)?.data && this.reachable(x, z)) [best, nearest] = [[i, j], d]
      }
    }
    return best
  }

  /** Choose what to draw, and in how much detail. */
  private show(camera: THREE.Vector3, far: number) {
    const pools = this.all()
    this.parked?.begin()
    for (const pool of pools) pool.begin()
    const size = BLOCK * CELL
    for (const [key, { x, z, plots }] of this.blocks) {
      const away = Math.hypot(x - camera.x, z - camera.z)
      if (away > far * 1.6) this.blocks.delete(key)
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
          const within = name === 'kerb' || name === 'edging' ? 150 : name === 'parapet' ? 500 : name in LIT || name === 'roofsign' ? 700 : name === 'spill' ? 420 : VEHICLES.includes(name as Vehicle) ? (name === 'bike' ? 130 : 330) : name === 'board' || name === 'post' || name === 'guide' ? 450 : name === 'plate' || name === 'stake' ? 260 : name === 'stairhead' || name === 'wall' || name === 'porch' ? 600 : name === 'tank' || name === 'solar' ? 380 : 170
          if (d >= within * this.reach) return
          if (!this.parts[k]) {
            this.parked?.add(name as Vehicle, places)
            return
          }
          this.parts[k].add(places)
          if (!(name in LIT)) return
          this.pools[LIT[name].both ? 1 : 0].add(places)
          this.halos[name].add(places)
          if (d < 260) this.shafts[name]?.add(places)
        })
      }
    }
    for (const pool of pools) pool.end()
  }

  /** Have the scrub worked out for the nearest block that lacks it, and let go of what is far behind. */
  private scrubNear(camera: THREE.Vector3) {
    let best: Planned | null = null
    let nearest = SCRUB.within * this.reach + BLOCK * CELL * 0.75
    for (const block of this.blocks.values()) {
      const d = Math.hypot(block.x - camera.x, block.z - camera.z)
      if (block.scrub) {
        if (d < SCRUB.within * 2.5) continue
        for (const plot of block.plots) plot.plants[THICKET] = new Places()
        block.scrub = false
      } else if (d < nearest) [best, nearest] = [block, d]
    }
    if (!best) return
    const block = best
    block.scrub = true
    const cover = (found: Packed | null) => {
      if (!found || !block.scrub) return
      unpack(found).forEach((places, k) => { block.plots[k].plants[THICKET] = places })
      this.stale = true
    }
    if (this.working) this.crew!.ask({ type: 'scrub', bi: block.bi, bj: block.bj }).then(cover, () => { block.scrub = false })
    else cover(this.planting.scrub(block.bi, block.bj))
  }

  private get working(): boolean {
    return this.crew !== null && !this.crew.failed
  }

  private cellAt(x: number, z: number): [ci: number, cj: number] {
    const { x0, z0 } = this.world.info
    return [Math.floor((x - x0) / CELL), Math.floor((z - z0) / CELL)]
  }

  private blockAt(x: number, z: number): [bi: number, bj: number] {
    const [ci, cj] = this.cellAt(x, z)
    return [Math.floor(ci / BLOCK), Math.floor(cj / BLOCK)]
  }

  private middle(bi: number, bj: number): [x: number, z: number] {
    const { x0, z0 } = this.world.info
    return [x0 + (bi + 0.5) * BLOCK * CELL, z0 + (bj + 0.5) * BLOCK * CELL]
  }

  /** Whether the map has come for a block and for what is just over its edges, which can matter to it. */
  private reachable(x: number, z: number): boolean {
    return this.city.known(x, z, (BLOCK * CELL) / 2 + 60)
  }

  private plot(ci: number, cj: number): Plot | undefined {
    return this.block(Math.floor(ci / BLOCK), Math.floor(cj / BLOCK))?.plots[(cj % BLOCK) * BLOCK + (ci % BLOCK)]
  }

  /** A block, worked out here and now if it has to be. That takes long enough to notice, so only after a jump. */
  private block(bi: number, bj: number): Planned | null {
    const done = this.blocks.get(keyOf(bi, bj))
    if (done) return done
    const found = this.planting.block(bi, bj)
    return found && this.add(bi, bj, found)
  }

  /** Have the worker work out a block. */
  private ask(bi: number, bj: number) {
    const key = keyOf(bi, bj)
    if (this.asked.has(key) || !this.reachable(...this.middle(bi, bj))) return
    this.asked.add(key)
    this.crew!.ask({ type: 'plant', bi, bj }).then((found) => {
      if (found && !this.blocks.has(key)) this.add(bi, bj, found)
    }, () => {}).finally(() => this.asked.delete(key))
  }

  private add(bi: number, bj: number, { plots, places }: Block): Planned {
    const [x, z] = this.middle(bi, bj)
    const all = unpack(places)
    const each = PLANTS.length + PARTS.length
    const block = {
      bi, bj, x, z, scrub: false,
      plots: plots.map((plot, k) => ({ ...plot, plants: all.slice(k * each, k * each + PLANTS.length), parts: all.slice(k * each + PLANTS.length, (k + 1) * each) })),
    }
    this.blocks.set(keyOf(bi, bj), block)
    this.stale = true
    return block
  }
}

/** Some room below 0, as the player can be near the edge of the map. */
const keyOf = (bi: number, bj: number) => (bj + 64) * 4096 + bi + 64
