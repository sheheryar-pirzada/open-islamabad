/**
 * Trees, boundary walls, roof tanks, street lights and the like. The map does not say where
 * these are, so they are worked out from what it does say: parks, forests, roads and houses.
 * The same place always comes out the same. This is slow, so a worker does nearly all of it.
 */
import * as THREE from 'three'
import { beside, CONSTITUTION, JINNAH, SEVENTH, VIEW } from './avenues.ts'
import { baysOf, floorHeight, floorsOf, FLATS, HOUSE, OFFICE, PLAZA, SHOPS } from './facade.ts'
import { kerbed, SURFACE, type Patch } from './ground.ts'
import { COOL, CROSSED, OUT, SODIUM } from './kit.ts'
import { pack, PARAPET, Places, type Block, type Packed, type Planted, type Plot, type Solid } from './planted.ts'
import { sectorAt } from './sectors.ts'
import { approachesOf, stand, type Approach } from './signals.ts'
import { boardColour, BOARD, GUIDE, guideNames, PLATE, PLATES, ROOF_TRADES, sectorNames } from './signs.ts'
import { plazaAt } from './markaz.ts'
import { BUSWAY, CELL, COMMERCIAL, nearest, type Parcel, type Survey } from './survey.ts'
import { timed } from './timing.ts'
import type { World } from './world.ts'

export const BLOCK = 4 // cells along a side. Planting is worked out one block at a time.
const METRES = 2 // for each pixel of the plan used to keep things apart
const MARGIN = 10 // pixels round the plan

export const PLANTS = ['shade', 'eucalyptus', 'pine', 'palm', 'shrub', 'thicket']
export const [SHADE, EUCALYPTUS, PINE, PALM, SHRUB, THICKET] = [0, 1, 2, 3, 4, 5]
export const PARTS = ['tank', 'cooler', 'dish', 'solar', 'stairhead', 'balcony', 'porch', 'gate', 'wall', 'lamp', 'kerb', 'edging', 'parapet', 'twin', 'board', 'post', 'curved', 'plate', 'stake', 'crossed', 'guide', 'roofsign', 'spill', 'saloon', 'family', 'hatch', 'bike']
/** Those that are parked, which parked.ts draws. */
export type Vehicle = 'saloon' | 'family' | 'hatch' | 'bike'
export const VEHICLES: Vehicle[] = ['saloon', 'family', 'hatch', 'bike']

const GRID = 7 // metres between places a plant might grow
/** Chance of a plant at each of those, for each kind of area on the map. */
const PLANTING = [0.3, 0.09, 0.06, 0.12, 0.36, 0.55, 0, 0, 0]
const HILLSIDE = 0.58
/** The scrub on the hills, which is nearly unbroken. Beyond where it is drawn, the ground is coloured to match. */
export const SCRUB = { grid: 4.2, within: 1100, whole: 260, least: 0.25 } // metres, and the share of it left at the far edge
const ELSEWHERE = 0.07

const TRUNKS = [0.3, 0.25, 0.3, 0.28, 0, 0]
const TANKS = ['#2f64a8', '#3a72b8', '#e6e6e0', '#24282b', '#2f7d5b'].map((c) => new THREE.Color(c))
const GATES = ['#6d757d', '#9a6f52', '#4f8272', '#a9adae', '#b8955a', '#f4f0e6'].map((c) => new THREE.Color(c))
const WHITE = new THREE.Color('#ffffff')
const YELLOW = new THREE.Color('#eeaa44')
const KERB = 2 // metres in each piece
const TWIN_EVERY = 34 // metres between lamps along a median
const CROSSED_NEEDS = 2.7 // metres of median for lamps on two poles
const DEAD = 0.1 // share of lamps that are out
const LAMP_CLEAR = 5 // metres between a street light and a traffic light
const NOSE_EVERY = 3 // metres between places looked at for the end of a median
const SIGHT = 34 // metres kept clear of trees in front of one of the larger signs
/** Parking outside shops, in metres from the wall to the middle of each row: motorbikes, then cars nose in, then two rows back to back. */
const ROWS = [{ off: 5.9, bikes: true }, { off: 10.3 }, { off: 21.6 }, { off: 26.8 }]
const BAY = { wide: 2.6, long: 5.2, full: 0.8 } // and the share that are taken
const BIKES_EVERY = 0.8
const LOT_LAMPS = 9 // bays from one lamp to the next, between the last two rows
const NEEDS = 11 // metres of shops for any of that
/** What people drive, going by I-8 Markaz from the air: nearly all of it white, grey or black. */
const DRIVEN = ['#eceded', '#eceded', '#f4f5f4', '#eceded', '#b4b8bb', '#b4b8bb', '#4d5257', '#101114', '#101114', '#eceded', '#8c121c', '#27507f'].map((c) => new THREE.Color(c))
const RIDDEN = ['#b3131a', '#b3131a', '#121315', '#b3131a', '#1a2fae'].map((c) => new THREE.Color(c))
const SPILT = [new THREE.Color('#fff0d6'), new THREE.Color('#6b6250')] // what plazas light the pavement with, and small shops
/** Roundabouts at least this many metres in radius have paths across. */
export const CROSSED_FROM = 12
const HEDGE = { in: 2.1, every: 1.15 } // metres from the edge, and between bushes
const BEFORE_EXIT = 45 // metres from a board to the exit it is for
const BOARDS_APART = 400 // metres, at least
/** What stands beside main roads on low posts. `apart` is metres between two of the same, at least, and `size` is
 * how many times larger than usual. */
const SIGNS = { limit: { apart: 700, size: 1 }, merge: { apart: 60, size: 1.7 }, yield: { apart: 30, size: 1 }, parking: { apart: 600, size: 1 } }
const SPACED = 25 // metres between any two signs
const PARAPET_EVERY = 2.9 // metres, which leaves gaps for people but not for cars
const DROP = 1.2 // metres of fall beyond a hill road that call for a parapet

/** Signs with a place of their own: roughly where, and the heading of the traffic they are for, from +x towards +z. The two on
 * Jinnah Avenue are in the order they are passed on the way to Blue Area, but just where they stand is a guess. */
const FIXED = [
  { name: 'uturn', x: -1900, z: -155, heading: -0.56 },
  { name: 'capital', x: -1560, z: -375, heading: -0.56 },
  { name: 'lodges', x: 3395, z: -3065, heading: -2.17 },
]

/** Where the post of a board stands, and which board it is. A `guide` is one of the larger signs, and stands in the middle. */
interface Board { x: number; z: number; turn: number; index: number; guide: boolean }
/** The same for a plate, which is one of those in signs.ts. */
interface Sign { x: number; z: number; turn: number; name: string; size: number }

/** From 0 to 1, always the same for one place. `salt` gives another for the same place. */
function noise(x: number, z: number, salt: number): number {
  const n = Math.sin(Math.round(x) * 12.9898 + Math.round(z) * 78.233 + salt * 37.719) * 43758.5453
  return n - Math.floor(n)
}

const minus = (foot: [number, number] | undefined, x: number, z: number) => foot ? [foot[0] - x, foot[1] - z] : [Infinity]

/** Whether a tree would stand between one of the larger signs and those driving up to it, who are a little to its right. */
function hides({ x, z, turn }: Board, tx: number, tz: number): boolean {
  const [dx, dz] = [tx - x, tz - z]
  const ahead = dx * Math.sin(turn) + dz * Math.cos(turn)
  return ahead > -2 && ahead < SIGHT && Math.abs(dx * Math.cos(turn) - dz * Math.sin(turn) - ahead * 0.08) < 3.5
}

/** One side of a building with shops: its middle, which way it faces, and its length. */
interface Side { x: number; z: number; nx: number; nz: number; length: number }

/** A cell while it is being worked out. */
interface Growing extends Omit<Plot, 'solids'> { solids: Solid[] }

export class Planting {
  private world: World
  private survey: Survey
  private avoid: (x: number, z: number) => boolean
  private planted: Planted[]
  private names: string[]
  private guides: string[]
  private signals: Approach[]
  private boarded = new Map<number, Board[]>() // on each tile
  private signed = new Map<number, Sign[]>()
  private plan: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

  constructor(world: World, survey: Survey, avoid: (x: number, z: number) => boolean, planted: Planted[]) {
    this.world = world
    this.survey = survey
    this.avoid = avoid
    this.planted = planted
    this.names = sectorNames(world.info)
    this.guides = guideNames(world.info)
    this.signals = approachesOf(world.info)
    const pixels = (BLOCK * CELL) / METRES + MARGIN * 2
    const canvas = typeof OffscreenCanvas === 'undefined'
      ? Object.assign(document.createElement('canvas'), { width: pixels, height: pixels }) : new OffscreenCanvas(pixels, pixels)
    this.plan = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
  }

  /** What stands in each cell of a block, or null if the map there has not come. */
  block(bi: number, bj: number): Block | null {
    const { x0, z0 } = this.world.info
    const size = BLOCK * CELL
    const tile = this.survey.tileAt(x0 + (bi + 0.5) * size, z0 + (bj + 0.5) * size)
    if (!tile?.data) return null
    const plots = timed('dressing block', () => this.grow(tile, x0 + bi * size, z0 + bj * size, chances(bi * 7919 + bj * 104729 + 17)))
    return {
      places: pack(plots.flatMap(({ plants, parts }) => [...plants, ...parts])),
      plots: plots.map(({ x, y, z, solids, patches }) => ({
        x, y, z, patches, solids: Float64Array.from(solids.flatMap(({ x, z, w, d, angle, base, height }) => [x, z, w, d, angle, base, height])),
      })),
    }
  }

  /** The scrub in each cell of a block, or null if there is none. There is a lot, so it is only wanted close to the player. */
  scrub(bi: number, bj: number): Packed | null {
    const { x0, z0 } = this.world.info
    const size = BLOCK * CELL
    const [left, top] = [x0 + bi * size, z0 + bj * size]
    const tile = this.survey.tileAt(left + size / 2, top + size / 2)
    const cover = tile?.data && timed('dressing scrub', () => this.bushes(tile, left, top, chances(bi * 6151 + bj * 49157 + 5)))
    return cover ? pack(cover) : null
  }

  /** Cover the slopes of a block in bushes that all but touch. */
  private bushes(tile: Parcel, left: number, top: number, next: () => number): Places[] | null {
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
    if (!slopes.some(({ hill, foot }) => hill > 0.1 || foot > 0.1)) return null
    const cover = Array.from({ length: BLOCK * BLOCK }, () => new Places())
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
      const places = cover[Math.min(Math.floor((z - top) / CELL), BLOCK - 1) * BLOCK + Math.min(Math.floor((x - left) / CELL), BLOCK - 1)]
      places.add(x, world.ground(x, z) - Math.min(slope, 1) * 0.9 * s, z, next() * 6.283, s, s * (0.85 + 0.4 * next()), s, tint)
    }
    return cover
  }

  private grow(tile: Parcel, left: number, top: number, next: () => number): Growing[] {
    const { world } = this
    const size = BLOCK * CELL
    const plots = Array.from({ length: BLOCK * BLOCK }, (_, k): Growing => {
      const x = left + ((k % BLOCK) + 0.5) * CELL
      const z = top + (Math.floor(k / BLOCK) + 0.5) * CELL
      return { x, y: world.ground(x, z), z, plants: PLANTS.map(() => new Places()), parts: PARTS.map(() => new Places()), solids: [] as Solid[], patches: [] }
    })
    const plotAt = (x: number, z: number) => {
      const [i, j] = [Math.floor((x - left) / CELL), Math.floor((z - top) / CELL)]
      return i >= 0 && i < BLOCK && j >= 0 && j < BLOCK ? plots[j * BLOCK + i] : null
    }
    const read = timed('dressing plan', () => this.drawPlan(tile, left, top))
    const shade = new THREE.Color()

    const guides = this.boardsOf(tile).filter((it) => it.guide)
    const grow = (kind: number, x: number, z: number, scale: number, known = false) => {
      const plot = plotAt(x, z)
      if (!plot || (!known && this.avoid(x, z)) || world.underpasses.some((it) => it.within(x, z, 2))) return
      if (!known && kind !== SHRUB && (VIEW.some((course) => beside(course, x, z)) || guides.some((it) => hides(it, x, z)))) return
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
    this.medians(tile, plotAt, chances(left * 31 + top * 17 + 3))
    this.boards(tile, plotAt)
    this.noses(tile, plotAt)
    this.poles(plotAt)
    this.islands(tile, plotAt)
    this.parking(tile, left, top, plotAt, read)
    return plots
  }

  /** Rows of trees and lights along the bigger roads. */
  private streets(tile: Parcel, plotAt: (x: number, z: number) => Growing | null, read: Read,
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
            // What is on the right may be the median, which has lamps of its own.
            if (side < 0 && !line.raised && this.survey.median(ax + ux * light, az + uz * light, ux, uz, width)) continue
            if (!line.raised && (read(x, z).built || this.avoid(x, z) || this.onRoad(x, z))) continue
            const plot = plotAt(x, z)
            if (!plot || this.signalled(x, z)) break
            plot.parts[PARTS.indexOf(beside(SEVENTH, x, z) ? 'curved' : 'lamp')].add(x, this.world.ground(x, z), z, Math.atan2(-uz * side, ux * side), 1, 1, 1, this.shine(x, z))
            plot.solids.push({ x, z, w: 0.12, d: 0, angle: 0, base: this.world.ground(x, z) - 0.3, height: 5 })
            break
          }
        }
        light -= length
      }
    }
  }

  /** Lamps and shrubs between the two carriageways of a main road. */
  private medians(tile: Parcel, plotAt: (x: number, z: number) => Growing | null, next: () => number) {
    const { world, survey } = this
    const ground = (x: number, z: number) => world.ground(x, z)
    for (const line of tile.data!.lines) {
      const { kind, width, points: p } = line
      if (kind > 1 || width < 6 || width === BUSWAY || line.under || line.raised || tile.hilly(line)) continue
      let [lamp, shrub] = [TWIN_EVERY / 2, 2]
      for (let i = 0; i + 3 < p.length; i += 2) {
        const [ax, az] = [tile.x + p[i] / 10, tile.z + p[i + 1] / 10]
        const [dx, dz] = [(p[i + 2] - p[i]) / 10, (p[i + 3] - p[i + 1]) / 10]
        const length = Math.hypot(dx, dz)
        if (!length) continue
        const [ux, uz] = [dx / length, dz / length]
        // Each strip is seen from the roads on both sides of it, so only one of them plants it.
        const mine = ux > 0 || (ux === 0 && uz > 0)
        /** The middle of the strip beside a place on this road, if it can hold something. */
        const middle = (along: number, least: number): [number, number] | null => {
          const [x, z] = [ax + ux * along, az + uz * along]
          if (!plotAt(x, z)) return null
          const strip = survey.median(x, z, ux, uz, width)
          if (!strip || strip.wide < least) return null
          const [mx, mz] = [x - uz * strip.off, z + ux * strip.off]
          return survey.carriageway(mx, mz) || this.avoid(mx, mz) || world.underpasses.some((it) => it.within(mx, mz, 2)) ? null : [mx, mz]
        }
        for (; lamp < length; lamp += TWIN_EVERY) {
          const roomy = mine && middle(lamp, CROSSED_NEEDS)
          const at = roomy || (mine && middle(lamp, 0.5))
          const plot = at && plotAt(...at)
          if (!at || !plot || this.signalled(...at)) continue
          const [x, z] = at
          const turn = Math.atan2(-uz, ux)
          if (!roomy || !(beside(JINNAH, x, z) || beside(CONSTITUTION, x, z))) {
            plot.parts[PARTS.indexOf('twin')].add(x, ground(x, z), z, turn, 1.1, 1.3, 1.1, this.shine(x, z))
            plot.solids.push({ x, z, w: 0.14, d: 0, angle: 0, base: ground(x, z) - 0.3, height: 6 })
            continue
          }
          plot.parts[PARTS.indexOf('crossed')].add(x, ground(x, z), z, turn, 1, 1, 1, this.shine(x, z))
          for (const side of [-CROSSED.foot, CROSSED.foot]) {
            plot.solids.push({ x: x - uz * side, z: z + ux * side, w: 0.1, d: 0, angle: 0, base: ground(x, z) - 0.3, height: 6 })
          }
          // Between the poles of every third one, a panel that can be read from both sides.
          const nth = Math.floor(noise(x, z, 5) * 6)
          if (nth < 2) {
            for (const way of [-1, 1]) {
              const [px, pz] = [x + ux * way * 0.02, z + uz * way * 0.02]
              plot.parts[PARTS.indexOf('guide')].add(px, ground(x, z) + 1.2, pz, Math.atan2(ux * way, uz * way), 0.8, 0.8, 1, boardColour(this.guides.indexOf(nth ? 'care' : 'city')))
            }
          }
        }
        lamp -= length
        for (; shrub < length; shrub += 2.4) {
          const [roll, size, turn, tone] = [next(), next(), next(), next()]
          const at = mine && roll < 0.75 && middle(shrub, 1.4)
          const plot = at && plotAt(...at)
          if (!at || !plot) continue
          const s = 0.3 + 0.22 * size
          plot.plants[SHRUB].add(at[0], ground(...at) - 0.05, at[1], turn * 6.283, s, s, s, new THREE.Color(1 + 0.3 * tone, 1.1, 0.95))
        }
        shrub -= length
      }
    }
  }

  /** Boards that name the sectors off the main roads, and the smaller signs. */
  private boards(tile: Parcel, plotAt: (x: number, z: number) => Growing | null) {
    const all = this.boardsOf(tile)
    let signs = this.signed.get(tile.index)
    if (!signs) this.signed.set(tile.index, signs = this.signs(tile, all))
    for (const { x, z, turn, name, size } of signs) {
      const plot = plotAt(x, z)
      if (!plot) continue
      const y = this.world.ground(x, z)
      plot.parts[PARTS.indexOf('plate')].add(x, y + PLATE.low, z, turn, size, size, 1, boardColour(PLATES.indexOf(name)))
      // Large ones have a post towards each side.
      for (const across of size > 1.3 ? [-0.35, 0.35] : [0]) {
        plot.parts[PARTS.indexOf('stake')].add(x + Math.cos(turn) * across, y, z - Math.sin(turn) * across, turn, 1, 1, 1, WHITE)
      }
      plot.solids.push({ x, z, w: 0.05, d: 0, angle: 0, base: y - 0.3, height: 3 })
    }
    for (const { x, z, turn, index, guide } of all) {
      const plot = plotAt(x, z)
      if (!plot) continue
      const y = this.world.ground(x, z)
      if (guide) {
        plot.parts[PARTS.indexOf('guide')].add(x, y, z, turn, 1, 1, 1, boardColour(index))
        for (const across of [-GUIDE.wide * 0.3, GUIDE.wide * 0.3]) {
          const [px, pz] = [x + Math.cos(turn) * across, z - Math.sin(turn) * across]
          plot.parts[PARTS.indexOf('stake')].add(px, this.world.ground(px, pz), pz, turn, 1.3, 1.4, 1.3, WHITE)
          plot.solids.push({ x: px, z: pz, w: 0.06, d: 0, angle: 0, base: y - 0.3, height: 4 })
        }
        continue
      }
      plot.parts[PARTS.indexOf('board')].add(x, y, z, turn, 1, 1, 1, boardColour(index))
      plot.parts[PARTS.indexOf('post')].add(x, y, z, turn, 1, 1, 1, WHITE)
      plot.solids.push({ x, z, w: 0.17, d: 0, angle: 0, base: y - 0.3, height: 6 })
    }
  }

  private boardsOf(tile: Parcel): Board[] {
    let all = this.boarded.get(tile.index)
    if (!all) this.boarded.set(tile.index, all = this.exits(tile))
    return all
  }

  /** Where on a tile a board is wanted: a little before each exit on the left of a main road into a sector. */
  private exits(tile: Parcel): Board[] {
    const { survey, world } = this
    const half = survey.tileSize / 2
    const found = this.fixed(tile)
    for (const line of tile.data!.lines) {
      const { kind, width, points: p } = line
      if (kind > 1 || width < 6 || width === BUSWAY || line.under || line.raised || tile.hilly(line)) continue
      let along = 0
      for (let i = 0; i + 3 < p.length; i += 2) {
        const [ax, az] = [tile.x + p[i] / 10, tile.z + p[i + 1] / 10]
        const [dx, dz] = [(p[i + 2] - p[i]) / 10, (p[i + 3] - p[i + 1]) / 10]
        const length = Math.hypot(dx, dz)
        if (!length) continue
        const [ux, uz] = [dx / length, dz / length]
        for (; along < length; along += 6) {
          const [x, z] = [ax + ux * along, az + uz * along]
          const guide = !beside(SEVENTH, x, z)
          const off = width / 2 + (guide ? 0.9 + GUIDE.wide / 2 : BOARD.foot + 1.2)
          const [bx, bz] = [x + uz * off, z - ux * off]
          if (Math.abs(bx - tile.x) > half || Math.abs(bz - tile.z) > half) continue
          const turn = Math.atan2(-ux, -uz) // facing those coming, and hung over the edge of the road
          if (found.some((it) => Math.hypot(it.x - bx, it.z - bz) < BOARDS_APART && Math.cos(it.turn - turn) > 0.5)) continue
          const [ex, ez] = [x + ux * BEFORE_EXIT, z + uz * BEFORE_EXIT]
          if (!this.leaves(ex, ez, ux, uz) || !survey.median(x, z, ux, uz, width)) continue
          const name = sectorAt(world.info.sectors, ex + uz * 160, ez - ux * 160).split('/')[0].replace(' ', '-')
          const index = this.names.indexOf(name)
          if (index < 0 || this.avoid(bx, bz) || this.onRoad(bx, bz) || survey.built(bx, bz, 1)) continue
          if (guide && [-1, 1].some((end) => this.onRoad(bx + uz * end * (GUIDE.wide / 2), bz - ux * end * (GUIDE.wide / 2)))) continue
          found.push({ x: bx, z: bz, turn, index, guide })
        }
        along -= length
      }
    }
    return found
  }

  /** The signs that have a place of their own, on the left of the road nearest to it. */
  private fixed(tile: Parcel): Board[] {
    const { survey } = this
    return FIXED.flatMap(({ name, x, z, heading }) => {
      if (survey.tileAt(x, z)?.index !== tile.index) return []
      const [hx, hz] = [Math.cos(heading), Math.sin(heading)]
      let [best, closest] = [null as Board | null, 60]
      for (const s of survey.segmentsNear(x, z)) {
        const long = Math.hypot(s.bx - s.ax, s.bz - s.az) || 1
        const [ux, uz] = [(s.bx - s.ax) / long, (s.bz - s.az) / long]
        if (s.kind > 1 || s.width < 6 || s.width === BUSWAY || s.under || s.raised || ux * hx + uz * hz < 0.8) continue
        const p = nearest(x, z, s.ax, s.az, s.bx, s.bz)
        // Or a little further along, if there is no room just there, or beyond another road beside it.
        for (const out of [0, 2, 4, 6, 8, 10, 12, 14, 16]) {
          for (const along of [0, 12, -12, 24, -24, 40, -40]) {
            const off = s.width / 2 + 0.9 + GUIDE.wide / 2 + out
            const [bx, bz] = [p.x + ux * along + uz * off, p.z + uz * along - ux * off]
            const score = p.distance + Math.abs(along) / 10 + out
            if (score >= closest || survey.tileAt(bx, bz)?.index !== tile.index || this.avoid(bx, bz) || survey.built(bx, bz, 1)) continue
            if ([-1, 0, 1].some((end) => this.onRoad(bx + uz * end * (GUIDE.wide / 2), bz - ux * end * (GUIDE.wide / 2)))) continue
            closest = score
            best = { x: bx, z: bz, turn: Math.atan2(-ux, -uz), index: this.guides.indexOf(name), guide: true }
          }
        }
      }
      return best ? [best] : []
    })
  }

  /** What sort of light a street light gives. The markets of F-6 and I-8 have the newer, whiter ones. */
  private shine(x: number, z: number): THREE.Color {
    if (noise(x, z, 1) < DEAD) return OUT
    return /^F[- ]6|^I[- ]8$/.test(sectorAt(this.world.info.sectors, x, z)) ? COOL : SODIUM
  }

  /** Whether there is a traffic light too close to a place for a street light as well. */
  private signalled(x: number, z: number): boolean {
    return this.signals.some((it) => Math.abs(it.x - x) < 20 && Math.abs(it.z - z) < 20 && Math.hypot(...minus(stand(this.survey, it)?.foot, x, z)) < LAMP_CLEAR)
  }

  /** The poles of traffic lights, which signals.ts draws. */
  private poles(plotAt: (x: number, z: number) => Growing | null) {
    for (const it of this.signals) {
      if (![[-20, -20], [20, -20], [-20, 20], [20, 20], [0, 0]].some(([dx, dz]) => plotAt(it.x + dx, it.z + dz))) continue
      const foot = stand(this.survey, it)?.foot
      const plot = foot && plotAt(...foot)
      if (plot) plot.solids.push({ x: foot[0], z: foot[1], w: 0.28, d: 0, angle: 0, base: this.world.ground(...foot) - 0.3, height: 6.5 })
    }
  }

  /** Boards in amber and black where a median starts, for whoever is driving up to it. */
  private noses(tile: Parcel, plotAt: (x: number, z: number) => Growing | null) {
    const { survey, world } = this
    const found: [number, number][] = []
    for (const { kind, width, points: p, under, raised } of tile.data!.lines) {
      if (kind > 1 || width < 7.1 || under || raised) continue
      let along = 0
      let open = 0 // places in a row with no median
      for (let i = 0; i + 3 < p.length; i += 2) {
        const [ax, az] = [tile.x + p[i] / 10, tile.z + p[i + 1] / 10]
        const [dx, dz] = [(p[i + 2] - p[i]) / 10, (p[i + 3] - p[i + 1]) / 10]
        const length = Math.hypot(dx, dz)
        if (!length) continue
        const [ux, uz] = [dx / length, dz / length]
        for (; along < length; along += NOSE_EVERY) {
          const [x, z] = [ax + ux * along, az + uz * along]
          // What is just outside this block matters too, or there would seem to be an end at its edge.
          if (![[-14, -14], [14, -14], [-14, 14], [14, 14]].some(([u, v]) => plotAt(x + u, z + v))) {
            open = 0
            continue
          }
          const strip = survey.median(x, z, ux, uz, width)
          const [mx, mz] = strip ? [x - uz * strip.off, z + ux * strip.off] : [x, z]
          if (!strip || strip.wide < 1.2 || survey.carriageway(mx, mz)) {
            open++
            continue
          }
          const starts = open >= 3
          open = 0
          const plot = starts && plotAt(mx, mz)
          if (!plot || this.avoid(mx, mz) || found.some(([a, b]) => Math.hypot(a - mx, b - mz) < 25)) continue
          found.push([mx, mz])
          const [y, turn] = [world.ground(mx, mz), Math.atan2(-ux, -uz)]
          plot.parts[PARTS.indexOf('plate')].add(mx, y + 0.45, mz, turn, 1.5, 1.5, 1, boardColour(PLATES.indexOf('hazard')))
          plot.parts[PARTS.indexOf('plate')].add(mx, y + 1.72, mz, turn, 0.8, 0.8, 1, boardColour(PLATES.indexOf('either')))
          plot.parts[PARTS.indexOf('stake')].add(mx, y, mz, turn, 1, 0.85, 1, WHITE)
          plot.solids.push({ x: mx, z: mz, w: 0.05, d: 0, angle: 0, base: y - 0.3, height: 2.5 })
        }
        along -= length
      }
    }
  }

  /** Where on a tile the smaller signs go, clear of the boards: limits and no parking now and then, and both roads warned
   * wherever a slip road joins. */
  private signs(tile: Parcel, boards: Board[]): Sign[] {
    const { survey } = this
    const found: Sign[] = []
    const half = survey.tileSize / 2
    /** Put one on the left of a road, `ux` and `uz` being the way it runs, unless there is no room. */
    const put = (kind: keyof typeof SIGNS, name: string, x: number, z: number, ux: number, uz: number, width: number) => {
      const { apart, size } = SIGNS[kind]
      const off = width / 2 + 0.7 + (PLATE.side * size) / 2
      const [sx, sz] = [x + uz * off, z - ux * off]
      if (Math.abs(sx - tile.x) > half || Math.abs(sz - tile.z) > half) return
      const turn = Math.atan2(-ux, -uz)
      if (found.some((it) => {
        const d = Math.hypot(it.x - sx, it.z - sz)
        return d < (it.name === name && Math.cos(it.turn - turn) > 0.5 ? apart : kind === 'yield' ? 5 : SPACED)
      })) return
      if (boards.some((it) => Math.hypot(it.x - sx, it.z - sz) < SPACED)) return
      if (this.avoid(sx, sz) || this.onRoad(sx, sz) || survey.built(sx, sz, 0.6)) return
      found.push({ x: sx, z: sz, turn, name, size })
    }
    // Slip roads first, as where those join is fixed.
    for (const joining of [true, false]) {
      for (const line of tile.data!.lines) {
        const { kind, width, points: p } = line
        if (kind > 1 || width < 6 || width === BUSWAY || line.under || line.raised || tile.hilly(line)) continue
        let along = 0
        for (let i = 0; i + 3 < p.length; i += 2) {
          const [ax, az] = [tile.x + p[i] / 10, tile.z + p[i + 1] / 10]
          const [dx, dz] = [(p[i + 2] - p[i]) / 10, (p[i + 3] - p[i + 1]) / 10]
          const length = Math.hypot(dx, dz)
          if (!length) continue
          const [ux, uz] = [dx / length, dz / length]
          for (; along < length; along += 6) {
            const [x, z] = [ax + ux * along, az + uz * along]
            // Only a road with another beside it, running back, is sure to be one-way.
            if (!survey.median(x, z, ux, uz, width)) continue
            if (!joining) {
              put('limit', kind === 0 ? '80' : '60', x, z, ux, uz, width)
              put('parking', 'parking', x, z, ux, uz, width)
              continue
            }
            const slip = this.joins(x, z, ux, uz)
            if (!slip) continue
            // Where the two are far enough apart to leave ground between them.
            for (const back of [30, 42, 54]) put('merge', 'merge', x - ux * back, z - uz * back, ux, uz, width)
            for (const back of [16, 24]) put('yield', 'yield', slip.x - slip.ux * back, slip.z - slip.uz * back, slip.ux, slip.uz, slip.width)
          }
          along -= length
        }
      }
    }
    return found
  }

  /** The slip road that comes in from the left at a place on a road, if one does: where it ends, and the way it runs. */
  private joins(x: number, z: number, ux: number, uz: number): { x: number; z: number; ux: number; uz: number; width: number } | null {
    for (const s of this.survey.segmentsNear(x, z)) {
      if (s.kind > 2 || s.width < 5 || s.width === BUSWAY || s.under || s.raised || Math.hypot(s.bx - x, s.bz - z) > 4) continue
      const long = Math.hypot(s.bx - s.ax, s.bz - s.az)
      if (!long) continue
      const [vx, vz] = [(s.bx - s.ax) / long, (s.bz - s.az) / long]
      // It runs much the same way, and what is behind it is on the left.
      if (vx * ux + vz * uz > 0.5 && vz * ux - vx * uz > 0.12) return { x: s.bx, z: s.bz, ux: vx, uz: vz, width: s.width }
    }
    return null
  }

  /** Whether a street starts at a place on a road and heads off to the left of it. */
  private leaves(x: number, z: number, ux: number, uz: number): boolean {
    return this.survey.segmentsNear(x, z).some((s) => {
      if (s.kind > 2 || s.width < 5 || s.width === BUSWAY || s.under || s.raised) return false
      return [[s.ax, s.az, s.bx, s.bz], [s.bx, s.bz, s.ax, s.az]].some(([px, pz, qx, qz]) =>
        Math.hypot(px - x, pz - z) < 4 && ((qx - px) * uz - (qz - pz) * ux) / (Math.hypot(qx - px, qz - pz) || 1) > 0.3)
    })
  }

  /** Whether the foot of a lamp would be on a road or path, or right at its edge. */
  private onRoad(x: number, z: number): boolean {
    return [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]].some(([dx, dz]) => this.survey.carriageway(x + dx, z + dz))
  }

  /** Raised kerbs, left out at junctions and across drives. */
  private kerbs(tile: Parcel, plotAt: (x: number, z: number) => Growing | null, read: Read, drives: Patch[]) {
    const { world, survey } = this
    for (const line of tile.data!.lines) {
      const { kind, width, points: p } = line
      if (kind > 2 || line.under || line.raised || !kerbed(kind, width, tile.hilly(line))) continue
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
            if (!plot || read(x, z).built || this.avoid(x, z) || survey.carriageway(x, z) || crossed(drives, x, z)) continue
            const [ya, yb] = [world.ground(ax, az), world.ground(bx, bz)]
            if (Math.abs(yb - ya) > 1) continue // from an underpass to the bridge over it
            const name = kind === 2 ? 'edging' : 'kerb'
            plot.parts[PARTS.indexOf(name)].add(x, (ya + yb) / 2, z, Math.atan2(az - bz, bx - ax), length / pieces, 1, 1,
              name === 'kerb' ? YELLOW : WHITE, yb - ya)
          }
          last = to
        }
      }
    }
  }

  /** Low walls beside hill roads, wherever the ground falls away. */
  private parapets(tile: Parcel, plotAt: (x: number, z: number) => Growing | null, read: Read, drives: Patch[]) {
    const { world, survey } = this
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
            if (read(x, z).built || this.avoid(x, z) || crossed(drives, x, z) || ends.some(([a, b]) => survey.carriageway(a, b))) continue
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
  private dress(tile: Parcel, plot: Growing, read: Read, next: () => number) {
    const { world } = this
    const { x0, z0 } = world.info
    const put = (name: string, x: number, y: number, z: number, turn: number, colour = WHITE, sx = 1, sy = 1, sz = 1) =>
      plot.parts[PARTS.indexOf(name)].add(x, y, z, turn, sx, sy, sz, colour)
    const cell = tile.cell(
      Math.floor((plot.x - x0) / CELL) % (this.survey.tileSize / CELL), Math.floor((plot.z - z0) / CELL) % (this.survey.tileSize / CELL))
    for (const o of cell.outlines) {
      const { ring, area, top } = tile.outline(o)
      const { kind } = tile.outlineLook(o, ring, area)
      if (kind === PLAZA || kind === SHOPS) this.frontage(sidesOf(tile, ring), kind, top, read, put)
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
      if (kind === PLAZA || kind === SHOPS) this.frontage(this.boxSides(tile, i), kind, top, read, put)
      if (kind === OFFICE || kind === PLAZA) continue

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

  /** The sides of one of the boxes. */
  private boxSides(tile: Parcel, i: number): Side[] {
    const { x, z, w, d, angle } = tile.box(i)
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
    return [[0, 1], [1, 0], [0, -1], [-1, 0]].map(([u, v]) => {
      const [nx, nz] = [u * cos + v * sin, v * cos - u * sin]
      const half = (u ? w : d) / 2
      return { x: tile.x + x + nx * half, z: tile.z + z + nz * half, nx, nz, length: u ? d : w }
    })
  }

  /** Letters on the roof, and the light that shops throw in front of them. */
  private frontage(sides: Side[], kind: number, top: number, read: Read,
    put: (name: string, x: number, y: number, z: number, turn: number, colour?: THREE.Color, sx?: number, sy?: number, sz?: number) => void) {
    const { world } = this
    const clear = ({ x, z, nx, nz }: Side, off: number) => !read(x + nx * off, z + nz * off).built
    for (const side of sides) {
      const { x, z, nx, nz, length } = side
      if (length < 3 || !clear(side, 3) || !clear(side, 6)) continue
      const y = Math.max(world.ground(x + nx, z + nz), world.ground(x + nx * 6, z + nz * 6))
      put('spill', x, y, z, Math.atan2(nx, nz), SPILT[kind === PLAZA ? 0 : 1], length, 1, kind === PLAZA ? 1 : 0.5)
    }
    if (kind !== PLAZA) return
    // The best place for a sign is over a road, or else where there is the most room to see it from.
    const seen = sides.filter((side) => side.length > 9).map((side) => {
      let view = 0
      for (let off = 3; off < 42 && clear(side, off); off += 3) view += read(side.x + side.nx * off, side.z + side.nz * off).road ? 4 : 1
      return { ...side, view: view + side.length * 0.1 }
    }).filter(({ view }) => view > 6).sort((a, b) => b.view - a.view)
    const [mx, mz] = sides.reduce(([a, b], { x, z }) => [a + x / sides.length, b + z / sides.length], [0, 0])
    const named = plazaAt(mx, mz)
    seen.slice(0, 2).forEach(({ x, z, nx, nz, length }, k) => {
      const count = length > 44 ? 2 : 1
      for (let n = 0; n < count; n++) {
        const roll = noise(x, z, 11 + n)
        const own = named >= 0 && !k && !n
        if (!own && roll < 0.25) continue
        const along = count > 1 ? (n - 0.5) * length * 0.5 : 0
        const size = Math.min(1.9, (length * (count > 1 ? 0.45 : 0.9)) / 8)
        const index = own ? named : ROOF_TRADES.first + Math.floor(noise(z, x, 17 + n) * ROOF_TRADES.count)
        put('roofsign', x - nx * 0.35 + nz * along, top - 0.1, z - nz * 0.35 - nx * along, Math.atan2(nx, nz), boardColour(index), size, size, 1)
      }
    })
  }

  /** Rows of cars and motorbikes in front of shops, wherever there is paving enough. */
  private parking(tile: Parcel, left: number, top: number, plotAt: (x: number, z: number) => Growing | null, read: Read) {
    const { world, survey } = this
    const size = BLOCK * CELL
    const cells = survey.tileSize / CELL
    const [ci, cj] = [Math.round((left - tile.x + survey.tileSize / 2) / CELL), Math.round((top - tile.z + survey.tileSize / 2) / CELL)]
    const sides: Side[] = []
    // Those of buildings just outside may face what is in this block.
    for (let j = Math.max(cj - 1, 0); j <= Math.min(cj + BLOCK, cells - 1); j++) {
      for (let i = Math.max(ci - 1, 0); i <= Math.min(ci + BLOCK, cells - 1); i++) {
        const cell = tile.cell(i, j)
        for (const o of cell.outlines) {
          const { ring, area } = tile.outline(o)
          if (tile.outlineLook(o, ring, area).kind === PLAZA) sides.push(...sidesOf(tile, ring))
        }
        for (const b of cell.boxes) if (tile.look(b).kind === PLAZA) sides.push(...this.boxSides(tile, b))
      }
    }
    const taken: { x: number; z: number; row: string }[] = []
    const open = (x: number, z: number) => {
      const { area, open, road } = read(x, z)
      return open && !road && area === COMMERCIAL && !this.avoid(x, z)
    }
    for (const [s, { x: mx, z: mz, nx, nz, length }] of sides.entries()) {
      if (length < NEEDS) continue
      const turn = Math.atan2(nx, nz)
      for (const { off, bikes } of ROWS) {
        const [every, half] = bikes ? [BIKES_EVERY, 1] : [BAY.wide, BAY.long / 2]
        const count = Math.floor((length - 2) / every)
        for (let k = 0; k < count; k++) {
          const along = (k - (count - 1) / 2) * every
          const [x, z] = [mx + nx * off + nz * along, mz + nz * off - nx * along]
          // Whatever crosses into the next block would not be seen from there.
          if (x < left + 3 || z < top + 3 || x > left + size - 3 || z > top + size - 3) continue
          const row = `${s} ${off}`
          const plot = plotAt(x, z)
          if (!plot || ![[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]].every(([u, v]) =>
            open(x + nx * half * v + nz * (every / 2) * u, z + nz * half * v - nx * (every / 2) * u))) continue
          if ([-1, 0, 1].some((v) => survey.built(x + nx * half * v, z + nz * half * v, bikes ? 0.6 : 1.7))) continue
          // Room to drive in behind, and nothing of another row there.
          if (!bikes && off > 11 && [-6, 6].some((v) => read(x + nx * v, z + nz * v).built)) continue
          const apart = bikes ? 3.4 : BAY.long - 0.1
          if (taken.some((it) => it.row !== row && Math.hypot(it.x - x, it.z - z) < (it.row.endsWith(` ${ROWS[0].off}`) ? 3.4 : apart))) continue
          if (plot.plants.some(({ data }) => { for (let i = 0; i < data.length; i += 12) if (Math.hypot(data[i + 6] - x, data[i + 8] - z) < (bikes ? 0.9 : 2.1)) return true })) continue
          const roll = noise(x * 3, z * 3, 21)
          if (bikes) {
            if (noise(mx + Math.floor(k / 14) * 7, mz, 23) < 0.35 || roll > 0.88) continue
            taken.push({ x, z, row })
            plot.parts[PARTS.indexOf('bike')].add(x, world.ground(x, z), z, turn + (noise(x * 5, z * 5, 3) - 0.5) * 0.2, 1, 1, 1, choose(RIDDEN, noise(x * 7, z * 7, 5)))
            plot.solids.push({ x, z, w: 0.5, d: 1.7, angle: turn, base: world.ground(x, z) - 0.3, height: 1.3 })
            continue
          }
          taken.push({ x, z, row })
          plot.patches.push({ x, z, w: BAY.wide + 0.1, d: BAY.long, angle: turn, surface: SURFACE.asphalt })
          for (const edge of [-1, 1]) {
            plot.patches.push({ x: x + nz * edge * (BAY.wide / 2), z: z - nx * edge * (BAY.wide / 2), w: 0.1, d: BAY.long - 0.4, angle: turn, surface: SURFACE.marking })
          }
          if (off === ROWS[3].off && k % LOT_LAMPS === 4) {
            const [lx, lz] = [x - nx * (BAY.long / 2) + nz * (BAY.wide / 2), z - nz * (BAY.long / 2) - nx * (BAY.wide / 2)]
            plotAt(lx, lz)?.parts[PARTS.indexOf('twin')].add(lx, world.ground(lx, lz), lz, turn, 1, 1, 1, this.shine(lx, lz))
            plotAt(lx, lz)?.solids.push({ x: lx, z: lz, w: 0.14, d: 0, angle: 0, base: world.ground(lx, lz) - 0.3, height: 6 })
          }
          if (roll > BAY.full) continue
          const kind = roll < 0.36 ? 'hatch' : roll < 0.6 ? 'saloon' : 'family'
          const facing = turn + (noise(x * 5, z * 5, 7) < 0.2 ? Math.PI : 0) + (noise(x * 5, z * 5, 9) - 0.5) * 0.07
          const [cx, cz] = [x + nx * (roll - 0.4) * 0.5, z + nz * (roll - 0.4) * 0.5]
          plot.parts[PARTS.indexOf(kind)].add(cx, world.ground(cx, cz), cz, facing, 1, 1, 1, choose(DRIVEN, noise(x * 7, z * 7, 13)))
          plot.solids.push({ x: cx, z: cz, w: 1.8, d: kind === 'hatch' ? 3.4 : 4.6, angle: facing, base: world.ground(cx, cz) - 0.3, height: 1.7 })
        }
      }
    }
  }

  /** A hedge round the garden in the middle of a roundabout, open where the paths are, and a lamp with four arms. */
  private islands(tile: Parcel, plotAt: (x: number, z: number) => Growing | null) {
    const { world } = this
    const shade = new THREE.Color(0.95, 1.08, 0.9)
    for (const [mx, mz, r] of tile.islands()) {
      const round = r - HEDGE.in
      const count = Math.floor((round * Math.PI * 2) / HEDGE.every)
      for (let k = 0; round > 2 && k < count; k++) {
        const angle = (k / count) * Math.PI * 2
        const [x, z] = [mx + Math.cos(angle) * round, mz + Math.sin(angle) * round]
        const plot = plotAt(x, z)
        const path = ((angle + Math.PI / 4) % (Math.PI / 2)) * round
        if (!plot || (r >= CROSSED_FROM && Math.min(path, (Math.PI / 2) * round - path) < 1.9) || this.onRoad(x, z) || this.avoid(x, z)) continue
        plot.plants[SHRUB].add(x, world.ground(x, z) - 0.1, z, angle * 7, 0.55, 0.62, 0.55, shade)
      }
      const plot = r >= CROSSED_FROM && !this.avoid(mx, mz) && !this.onRoad(mx, mz) && plotAt(mx, mz)
      if (!plot) continue
      for (const turn of [0, Math.PI / 2]) plot.parts[PARTS.indexOf('twin')].add(mx, world.ground(mx, mz), mz, turn, 1.2, 1.35, 1.2, this.shine(mx, mz))
      plot.solids.push({ x: mx, z: mz, w: 0.18, d: 0, angle: 0, base: world.ground(mx, mz) - 0.3, height: 8 })
    }
  }

  /** A front wall with a gate, joined back to the house. */
  private enclose(plot: Growing, place: (u: number, v: number) => [number, number],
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
  private drawPlan(tile: Parcel, left: number, top: number): Read {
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

/** The sides of an outlined building, whichever way round it was drawn. */
function sidesOf(tile: Parcel, ring: THREE.Vector2[]): Side[] {
  const way = THREE.ShapeUtils.isClockWise(ring) ? -1 : 1
  return ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length]
    const length = a.distanceTo(b) || 1
    return { x: tile.x + (a.x + b.x) / 2, z: tile.z + (a.y + b.y) / 2, nx: (way * (b.y - a.y)) / length, nz: (way * (a.x - b.x)) / length, length }
  })
}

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
