/** What is on the map, tile by tile, and what is where. Nothing here draws, so the worker uses it too. */
import * as THREE from 'three'
import { lookOf, type Look } from './facade.ts'
import { CABINET, COURT, FOUNTAIN, GARDEN, PARLIAMENT, PRESIDENCY, within } from './keepout.ts'
import type { World } from './world.ts'

export const COMMERCIAL = 1
const ISLAND = 45 // metres of radius beyond which a roundabout is more than a garden
export const WATER = 8 // the last of these area kinds
export const BUSWAY = 7 // metres wide, which no other road of its kind is

interface Ring { points: Int16Array }
/** A line that is `under` passes below a bridge, so it is not drawn. Nor is one `raised` on a flyover, which has a model. One that is `cut` ends square, where that begins. */
export interface Line { kind: number; width: number; points: Int16Array; under: boolean; cut: boolean; raised: boolean; hilly?: boolean }
export interface Area { kind: number; rings: Int16Array[] }
export interface Outline extends Ring { height: number }

export interface TileData {
  /** x, z, width, depth, angle, height for each box, largest first. */
  boxes: Int16Array
  boxCount: number
  outlines: Outline[]
  lines: Line[]
  areas: Area[]
}

function parse(buffer: ArrayBuffer): TileData {
  const [boxCount, outlineCount, lineCount, areaCount] = new Uint32Array(buffer, 0, 4)
  const s = new Int16Array(buffer, 16)
  let p = boxCount * 6
  const take = (points: number) => s.subarray(p, (p += points * 2))
  const boxes = s.subarray(0, p)
  const outlines: Outline[] = []
  for (let i = 0; i < outlineCount; i++) {
    const height = s[p++] / 10
    outlines.push({ height, points: take(s[p++]) })
  }
  const lines: Line[] = []
  for (let i = 0; i < lineCount; i++) {
    const kind = s[p++]
    const width = s[p++] / 10
    lines.push({ kind: kind & 7, width, under: !!(kind & 8), cut: !!(kind & 16), raised: !!(kind & 32), points: take(s[p++]) })
  }
  const areas: Area[] = []
  for (let i = 0; i < areaCount; i++) {
    const kind = s[p++]
    const rings: Int16Array[] = []
    for (let n = s[p++]; n > 0; n--) rings.push(take(s[p++]))
    areas.push({ kind, rings })
  }
  return { boxes, boxCount, outlines, lines, areas }
}

/** Side of a cell, in metres. Physics and road lookups work one cell at a time. */
export const CELL = 125

/** A stretch of road, path, railway or stream, in world metres. */
export interface Segment { kind: number; width: number; under: boolean; raised: boolean; ax: number; az: number; bx: number; bz: number }
export interface RoadPoint { x: number; z: number; distance: number; segment: Segment }
export interface Cell { tile: Parcel; boxes: number[]; outlines: number[]; segments: Segment[] }
interface Box { x: number; z: number; w: number; d: number; angle: number; base: number; top: number }
interface Zone { x0: number; z0: number; x1: number; z1: number; rings: Int16Array[] }

/** The map of one tile. */
export class Parcel {
  /** Its place in the list of them all. */
  index: number
  x: number
  z: number
  data: TileData | null = null
  file: string
  protected world: World
  private cells: Cell[] | null = null
  private zones = new Map<number, Zone[]>()

  constructor(world: World, ix: number, iz: number) {
    const { tile, x0, z0 } = world.info
    this.world = world
    this.index = ix * world.info.nz + iz
    this.file = `t_${ix}_${iz}.bin`
    this.x = x0 + (ix + 0.5) * tile
    this.z = z0 + (iz + 0.5) * tile
  }

  /** Take on the map of this tile, but for what is modelled in place of it. */
  read(map: ArrayBuffer) {
    const data = parse(map)
    const kept = (x: number, z: number) => !within([COURT, PARLIAMENT, PRESIDENCY, CABINET, FOUNTAIN, GARDEN], this.x + x / 10, this.z + z / 10)
    data.outlines = data.outlines.filter(({ points }) => {
      const n = points.length / 2
      const [x, z] = [0, 1].map((k) => points.reduce((sum, p, i) => sum + (i % 2 === k ? p : 0), 0) / n)
      return kept(x, z)
    })
    const { boxes } = data
    const stay = Array.from({ length: data.boxCount }, (_, i) => i).filter((i) => kept(boxes[i * 6], boxes[i * 6 + 1]))
    if (stay.length < data.boxCount) {
      data.boxes = Int16Array.from(stay.flatMap((i) => [...boxes.subarray(i * 6, i * 6 + 6)]))
      data.boxCount = stay.length
    }
    this.data = data
  }

  /** Whether it is known what stands in each cell. */
  get sorted(): boolean {
    return this.cells !== null
  }

  /** Let go of what can be worked out again. */
  forget() {
    this.cells = null
    this.zones.clear()
  }

  /** Whether a road is up in the hills, where it has gravel shoulders in place of kerbs. */
  hilly(line: Line): boolean {
    if (line.hilly !== undefined) return line.hilly
    const { world } = this
    const { points: p } = line
    let sum = 0
    for (let i = 0; i < p.length; i += 2) {
      const [x, z] = [this.x + p[i] / 10, this.z + p[i + 1] / 10]
      const h = world.bed(x, z)
      const slope = Math.hypot(world.bed(x + 40, z) - world.bed(x - 40, z), world.bed(x, z + 40) - world.bed(x, z - 40)) / 80
      sum += Math.max(THREE.MathUtils.smoothstep(slope, 0.1, 0.28), THREE.MathUtils.smoothstep(h, 640, 760))
    }
    return (line.hilly = sum / (p.length / 2) > 0.4)
  }

  /** Building `i` from the list of boxes, relative to the tile centre. */
  box(i: number): Box {
    const { boxes } = this.data!
    const k = i * 6
    const [x, z, w, d] = [boxes[k] / 10, boxes[k + 1] / 10, boxes[k + 2] / 10, boxes[k + 3] / 10]
    const base = this.footing(x, z, Math.max(w, d) / 2)
    const top = this.world.bed(this.x + x, this.z + z) + boxes[k + 5] / 10
    return { x, z, w, d, angle: boxes[k + 4] / 10000, base, top }
  }

  /** Building `o` from the list of outlines, relative to the tile centre. */
  outline(o: number): { ring: THREE.Vector2[]; area: number; base: number; top: number } {
    const { points, height } = this.data!.outlines[o]
    let ring: THREE.Vector2[] = []
    for (let i = 0; i < points.length; i += 2) ring.push(new THREE.Vector2(points[i] / 10, points[i + 1] / 10))
    const area = THREE.ShapeUtils.area(ring)
    if (area < 0) ring = ring.reverse()
    const [cx, cz] = middle(ring)
    const radius = Math.max(...ring.map((p) => Math.max(Math.abs(p.x - cx), Math.abs(p.y - cz))))
    return {
      ring,
      area: Math.abs(area),
      base: this.footing(cx, cz, radius),
      top: this.world.bed(this.x + cx, this.z + cz) + height,
    }
  }

  /** What stands in cell (i, j) of this tile. Sorted out the first time it is needed. */
  cell(i: number, j: number): Cell {
    const n = this.world.info.tile / CELL
    this.cells ??= this.sortIntoCells(n)
    return this.cells[j * n + i]
  }

  private sortIntoCells(n: number): Cell[] {
    const { boxes, boxCount, outlines, lines } = this.data!
    const cells = Array.from({ length: n * n }, (): Cell => ({ tile: this, boxes: [], outlines: [], segments: [] }))
    const half = this.world.info.tile / 2
    const at = (metres: number) => THREE.MathUtils.clamp(Math.floor((metres + half) / CELL), 0, n - 1)
    for (let i = 0; i < boxCount; i++) cells[at(boxes[i * 6 + 1] / 10) * n + at(boxes[i * 6] / 10)].boxes.push(i)
    outlines.forEach((_, o) => {
      const [cx, cz] = middle(this.outline(o).ring)
      cells[at(cz) * n + at(cx)].outlines.push(o)
    })
    for (const { kind, width, under, raised, points: p } of lines) {
      for (let i = 0; i + 3 < p.length; i += 2) {
        const [ax, az, bx, bz] = [p[i] / 10, p[i + 1] / 10, p[i + 2] / 10, p[i + 3] / 10]
        const segment = { kind, width, under, raised, ax: ax + this.x, az: az + this.z, bx: bx + this.x, bz: bz + this.z }
        for (let v = at(Math.min(az, bz)); v <= at(Math.max(az, bz)); v++) {
          for (let u = at(Math.min(ax, bx)); u <= at(Math.max(ax, bx)); u++) cells[v * n + u].segments.push(segment)
        }
      }
    }
    return cells
  }

  /** The mapped areas of one kind. */
  private zonesOf(kind: number): Zone[] {
    let zones = this.zones.get(kind)
    if (zones) return zones
    zones = this.data!.areas.filter((area) => area.kind === kind).map(({ rings }) => {
      const zone = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity, rings }
      for (let i = 0; i < rings[0].length; i += 2) {
        zone.x0 = Math.min(zone.x0, rings[0][i])
        zone.x1 = Math.max(zone.x1, rings[0][i])
        zone.z0 = Math.min(zone.z0, rings[0][i + 1])
        zone.z1 = Math.max(zone.z1, rings[0][i + 1])
      }
      return zone
    })
    this.zones.set(kind, zones)
    return zones
  }

  /** Whether a world position is inside a mapped lake or pond. */
  wet(x: number, z: number): boolean {
    return this.within(WATER, x, z)
  }

  /** What sort of building box `i` is, and its colour. */
  look(i: number): Look {
    const { boxes } = this.data!
    const [x, z, w, d, , h] = boxes.subarray(i * 6, i * 6 + 6)
    const at: [number, number] = [this.x + x / 10, this.z + z / 10]
    return lookOf(x, z, (w * d) / 100, h / 10, this.within(COMMERCIAL, ...at), at)
  }

  /** The kind of mapped area at a world position, or -1. Small ones such as pitches count before what they lie in. */
  areaAt(x: number, z: number): number {
    return [7, 1, 4, 5, 3, 6, 2, 0].find((kind) => this.within(kind, x, z)) ?? -1
  }

  /** What sort of building an outline is. */
  outlineLook(o: number, ring: THREE.Vector2[], area: number): Look {
    const { points, height } = this.data!.outlines[o]
    const [mx, mz] = middle(ring)
    const at: [number, number] = [this.x + mx, this.z + mz]
    return lookOf(points[0], points[1], area, height, this.commercial(...at), at)
  }

  /** The gardens in the middle of roundabouts, those on this tile. */
  islands(): [x: number, z: number, radius: number][] {
    const half = this.world.info.tile / 2
    return (this.world.info.roundabouts ?? []).filter(([x, z, r]) => r < ISLAND && Math.abs(x - this.x) < half && Math.abs(z - this.z) < half)
  }

  /** Whether a world position is among shops and offices. */
  commercial(x: number, z: number): boolean {
    return this.within(COMMERCIAL, x, z)
  }

  protected within(kind: number, x: number, z: number): boolean {
    const px = (x - this.x) * 10
    const pz = (z - this.z) * 10
    return this.zonesOf(kind).some((w) => {
      if (px < w.x0 || px > w.x1 || pz < w.z0 || pz > w.z1) return false
      let inside = false
      for (const r of w.rings) {
        for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
          if (r[i + 1] > pz !== r[j + 1] > pz &&
            px < ((r[j] - r[i]) * (pz - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) inside = !inside
        }
      }
      return inside
    })
  }

  /** The lowest ground under a building, so none float on slopes. */
  private footing(x: number, z: number, r: number): number {
    x += this.x
    z += this.z
    const g = (dx: number, dz: number) => this.world.bed(x + dx * r, z + dz * r)
    // On a slope the ground may be dug away for a road, so go deeper.
    const slope = Math.hypot(this.world.bed(x + 20, z) - this.world.bed(x - 20, z),
      this.world.bed(x, z + 20) - this.world.bed(x, z - 20)) / 40
    return Math.min(g(0, 0), g(-1, -1), g(1, -1), g(-1, 1), g(1, 1)) - (slope > 0.05 ? 4 : 0.3)
  }
}

export function middle(ring: THREE.Vector2[]): [number, number] {
  let [x, z] = [0, 0]
  for (const p of ring) [x, z] = [x + p.x, z + p.y]
  return [x / ring.length, z / ring.length]
}

export function nearest(x: number, z: number, ax: number, az: number, bx: number, bz: number) {
  const [dx, dz] = [bx - ax, bz - az]
  const t = THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1)
  const [px, pz] = [ax + dx * t, az + dz * t]
  return { x: px, z: pz, distance: Math.hypot(x - px, z - pz) }
}

/** All the tiles, and what is where among them. */
export class Survey<T extends Parcel = Parcel> {
  protected world: World
  private grid: T[] = []

  constructor(world: World, make: (ix: number, iz: number) => T) {
    this.world = world
    for (let ix = 0; ix < world.info.nx; ix++) for (let iz = 0; iz < world.info.nz; iz++) this.grid.push(make(ix, iz))
  }

  /** Every tile, in an order that never changes. */
  get all(): readonly T[] {
    return this.grid
  }

  get tileSize(): number {
    return this.world.info.tile
  }

  tileAt(x: number, z: number): T | null {
    const { tile, x0, z0, nx, nz } = this.world.info
    const ix = Math.floor((x - x0) / tile)
    const iz = Math.floor((z - z0) / tile)
    return ix >= 0 && ix < nx && iz >= 0 && iz < nz ? this.grid[ix * nz + iz] : null
  }

  /** Whether the map has come for everything within `reach` metres each way, or as far as it goes. */
  known(x: number, z: number, reach: number): boolean {
    return [[-1, -1], [1, -1], [-1, 1], [1, 1]].every(([u, v]) => {
      const tile = this.tileAt(x + u * reach, z + v * reach)
      return !tile || tile.data !== null
    })
  }

  /** The cell holding a world position, or null if its tile has not loaded. */
  cellAt(x: number, z: number): Cell | null {
    const tile = this.tileAt(x, z)
    if (!tile?.data) return null
    const half = this.world.info.tile / 2
    return tile.cell(Math.floor((x - tile.x + half) / CELL), Math.floor((z - tile.z + half) / CELL))
  }

  /** The cells within `rings` of a position. */
  private *around(x: number, z: number, rings: number): Generator<Cell> {
    for (let v = -rings; v <= rings; v++) {
      for (let u = -rings; u <= rings; u++) {
        const cell = this.cellAt(x + u * CELL, z + v * CELL)
        if (cell) yield cell
      }
    }
  }

  /** Whether a building covers a position, or comes within `margin` metres of it. */
  built(x: number, z: number, margin: number): boolean {
    for (const { tile, boxes, outlines } of this.around(x, z, 2)) {
      const [px, pz] = [x - tile.x, z - tile.z]
      const b = tile.data!.boxes
      for (const i of boxes) {
        const [dx, dz] = [px - b[i * 6] / 10, pz - b[i * 6 + 1] / 10]
        const [cos, sin] = [Math.cos(b[i * 6 + 4] / 10000), Math.sin(b[i * 6 + 4] / 10000)]
        if (Math.abs(dx * cos - dz * sin) < b[i * 6 + 2] / 20 + margin &&
          Math.abs(dx * sin + dz * cos) < b[i * 6 + 3] / 20 + margin) return true
      }
      for (const o of outlines) {
        const p = tile.data!.outlines[o].points
        let inside = false
        for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
          const [ax, az, bx, bz] = [p[i] / 10, p[i + 1] / 10, p[j] / 10, p[j + 1] / 10]
          if (nearest(px, pz, ax, az, bx, bz).distance < margin) return true
          if (az > pz !== bz > pz && px < ((bx - ax) * (pz - az)) / (bz - az) + ax) inside = !inside
        }
        if (inside) return true
      }
    }
    return false
  }

  /** The closest point on a road that cars use, within about 500 m. Alleys and driveways count as further off.
   * Flyovers are left out unless `raised`, as those below cannot reach them. */
  nearestRoad(x: number, z: number, allowed: (x: number, z: number) => boolean, raised = false): RoadPoint | null {
    let best = null as RoadPoint | null
    for (const rings of [1, 4]) {
      for (const { segments } of this.around(x, z, rings)) {
        for (const segment of segments) {
          if (segment.kind > 2 || segment.under || (segment.raised && !raised)) continue
          const p = nearest(x, z, segment.ax, segment.az, segment.bx, segment.bz)
          if (segment.width < 5) p.distance += 40
          if (p.distance < (best?.distance ?? Infinity) && allowed(p.x, p.z)) best = { ...p, segment }
        }
      }
      if (best) break
    }
    return best
  }

  /** Whether a position is in open water, and not on a bridge or a causeway. */
  wet(x: number, z: number): boolean {
    const tile = this.tileAt(x, z)
    if (!tile?.data || !tile.wet(x, z)) return false
    return !this.onRoad(x, z, 3)
  }

  /** Whether a road, or a path if `kinds` allows, runs through a position. */
  onRoad(x: number, z: number, kinds: number): boolean {
    return !!this.cellAt(x, z)?.segments.some((s) =>
      s.kind <= kinds && nearest(x, z, s.ax, s.az, s.bx, s.bz).distance < s.width / 2 + 1.5)
  }

  /** The stretches of road, path and so on in the cell at a position. */
  segmentsNear(x: number, z: number): Segment[] {
    return this.cellAt(x, z)?.segments ?? []
  }

  /** The strip between a carriageway and the one coming the other way: metres from the middle of the first to the
   * middle of the strip, on its right, and how wide the strip is. `ux` and `uz` are the way the first one runs. */
  median(x: number, z: number, ux: number, uz: number, width: number): { off: number; wide: number } | null {
    let best: { off: number; wide: number } | null = null
    let closest = Infinity
    const cells = new Set([[-15, -15], [15, -15], [-15, 15], [15, 15]].map(([dx, dz]) => this.cellAt(x + dx, z + dz)))
    for (const cell of cells) {
      for (const s of cell?.segments ?? []) {
        if (s.kind > 1 || s.under || s.raised) continue
        const p = nearest(x, z, s.ax, s.az, s.bx, s.bz)
        const [dx, dz] = [p.x - x, p.z - z]
        const off = dz * ux - dx * uz // to the right
        if (off < width / 2 || off > closest || Math.abs(dx * ux + dz * uz) > 1) continue
        closest = off
        const long = Math.hypot(s.bx - s.ax, s.bz - s.az) || 1
        // One-way roads are mapped the way they run, so the other carriageway runs against this one. A slip road does not.
        const against = ((s.bx - s.ax) * ux + (s.bz - s.az) * uz) / long < -0.97
        const wide = off - (width + s.width) / 2
        best = against && s.width !== BUSWAY && wide < 14 ? { off: (off + width / 2 - s.width / 2) / 2, wide } : null
      }
    }
    return best
  }

  /** Whether a position is on the surface of a road, or of a path if `kinds` allows, away from its edges. */
  carriageway(x: number, z: number, kinds = 3): boolean {
    // A wide road can reach into a cell that its middle never enters.
    const cells = new Set([[-7, -7], [7, -7], [-7, 7], [7, 7]].map(([dx, dz]) => this.cellAt(x + dx, z + dz)))
    for (const cell of cells) {
      if (cell?.segments.some((s) => s.kind <= kinds && !s.under && !s.raised &&
        nearest(x, z, s.ax, s.az, s.bx, s.bz).distance < s.width / 2 - (s.kind < 3 ? 0.05 : -0.3))) return true
    }
    return false
  }
}
