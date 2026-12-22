/** Draws the streets as a flat map, from the same data as the city itself. For src/minimap.ts and src/atlas.ts. */
import type { City, Line, Tile, TileData } from './tiles.ts'

export const LAND = '#1d4a34'
const BUILDING = '#48735c'
/** By kind of area, as in tiles.ts: plots, paving, greenery, bare ground and water. */
const AREAS = ['#225139', '#2b5843', '#2b5843', '#2a6a43', '#2a6a43', '#256040', '#3b5a40', '#2a6a43', '#3d8db8']
/** By kind of line: colour, narrowest it is drawn in pixels, and the widest view it is drawn in. */
const LINES: [colour: string, thinnest: number, within: number][] = [
  ['#ffc94d', 3, Infinity], ['#f4f7f2', 2.4, Infinity], ['#b4cbbd', 1.3, 3200],
  ['#7fa78f', 0.8, 260], ['#10291d', 1.4, 6000], ['#3d8db8', 1.3, 6000],
]
/** The order to draw kinds of line in, so that main roads end up on top. */
const LAYERS = [5, 3, 4, 2, 1, 0]
const BUILDINGS_WITHIN = 420 // metres from the middle to the rim

interface Bounds { x0: number; z0: number; x1: number; z1: number }
interface Plan { lines: { line: Line; bounds: Bounds }[]; areas: Bounds[] }
/** A piece of the map, north up. `scale` is in pixels a metre. */
export interface Sheet { canvas: HTMLCanvasElement; x: number; z: number; view: number; scale: number; missing: Tile[] }

function boundsOf(points: Int16Array): Bounds {
  const out = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity }
  for (let i = 0; i < points.length; i += 2) {
    out.x0 = Math.min(out.x0, points[i])
    out.x1 = Math.max(out.x1, points[i])
    out.z0 = Math.min(out.z0, points[i + 1])
    out.z1 = Math.max(out.z1, points[i + 1])
  }
  return out
}

const layerOf = ({ kind, under, raised }: Line) => LAYERS.indexOf(kind) + (under ? -10 : raised ? 10 : 0)

export class Chart {
  private city: City
  private plans = new WeakMap<TileData, Plan>()

  constructor(city: City) {
    this.city = city
  }

  /** Draw one sheet, stopping often so that it can be spread over several frames. */
  *draw(sheet: Sheet, pixel: number): Generator<void> {
    const { canvas, scale } = sheet
    const g = canvas.getContext('2d')!
    const size = canvas.width
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.fillStyle = LAND
    g.fillRect(0, 0, size, size)
    g.lineCap = g.lineJoin = 'round'
    const half = this.city.tileSize / 2
    const reach = size / 2 / scale
    for (const tile of [...this.city.tiles]) {
      if (Math.abs(tile.x - sheet.x) > half + reach || Math.abs(tile.z - sheet.z) > half + reach) continue
      if (!tile.data) {
        sheet.missing.push(tile)
        continue
      }
      const plan = this.plans.get(tile.data) ?? (yield* this.sort(tile.data))
      // Neighbours overlap a little, so keep each to its own square. Whole pixels leave no seam.
      const across = (metres: number) => Math.round((metres - sheet.x) * scale + size / 2)
      const down = (metres: number) => Math.round((metres - sheet.z) * scale + size / 2)
      g.save()
      try {
        g.beginPath()
        g.rect(across(tile.x - half), down(tile.z - half), across(tile.x + half) - across(tile.x - half), down(tile.z + half) - down(tile.z - half))
        g.clip()
        // From here in decimetres from the middle of the tile, like the map data.
        const s = scale / 10
        g.setTransform(s, 0, 0, s, (tile.x - sheet.x) * scale + size / 2, (tile.z - sheet.z) * scale + size / 2)
        const [x, z, r] = [(sheet.x - tile.x) * 10, (sheet.z - tile.z) * 10, reach * 10]
        yield* this.chartTile(g, tile.data, plan, { x0: x - r, z0: z - r, x1: x + r, z1: z + r }, sheet, pixel / s)
      } finally {
        g.restore()
      }
    }
  }

  private *chartTile(g: CanvasRenderingContext2D, data: TileData, plan: Plan, window: Bounds, sheet: Sheet, pixel: number): Generator<void> {
    const seen = (b: Bounds, margin = 0) =>
      b.x1 + margin > window.x0 && b.x0 - margin < window.x1 && b.z1 + margin > window.z0 && b.z0 - margin < window.z1
    const trace = (p: Int16Array) => {
      g.moveTo(p[0], p[1])
      for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1])
    }
    // Plots lie under the parks, and water over both.
    for (const layer of [0, 1, 2]) {
      for (let i = 0; i < data.areas.length; i++) {
        const { kind, rings } = data.areas[i]
        if (layer !== (kind === 0 ? 0 : kind === 8 ? 2 : 1) || !seen(plan.areas[i])) continue
        g.beginPath()
        for (const ring of rings) {
          trace(ring)
          g.closePath()
        }
        g.fillStyle = AREAS[kind]
        g.fill('evenodd')
        yield
      }
    }
    if (sheet.view < BUILDINGS_WITHIN) {
      g.fillStyle = BUILDING
      const { boxes, boxCount, outlines } = data
      g.beginPath()
      for (let i = 0; i < boxCount; i++) {
        const k = i * 6
        const [x, z] = [boxes[k], boxes[k + 1]]
        if (x > window.x0 && x < window.x1 && z > window.z0 && z < window.z1) {
          const [cos, sin] = [Math.cos(boxes[k + 4] / 10000) / 2, -Math.sin(boxes[k + 4] / 10000) / 2]
          const [wx, wz, dx, dz] = [boxes[k + 2] * cos, boxes[k + 2] * sin, -boxes[k + 3] * sin, boxes[k + 3] * cos]
          g.moveTo(x - wx - dx, z - wz - dz)
          g.lineTo(x + wx - dx, z + wz - dz)
          g.lineTo(x + wx + dx, z + wz + dz)
          g.lineTo(x - wx + dx, z - wz + dz)
          g.closePath()
        }
        if (i % 200 === 199) {
          g.fill()
          yield
          g.beginPath()
        }
      }
      g.fill()
      for (let i = 0; i < outlines.length; i++) {
        const { points } = outlines[i]
        if (points[0] > window.x0 - 1500 && points[0] < window.x1 + 1500 && points[1] > window.z0 - 1500 && points[1] < window.z1 + 1500) {
          g.beginPath()
          trace(points)
          g.fill()
        }
        if (i % 50 === 49) yield
      }
    }
    let drawn = 0
    for (const { line, bounds } of plan.lines) {
      const [colour, thinnest, within] = LINES[line.kind]
      if (sheet.view > within || !seen(bounds, line.width * 5)) continue
      g.beginPath()
      trace(line.points)
      g.strokeStyle = colour
      g.lineWidth = Math.max(line.width * 10, thinnest * pixel)
      g.stroke()
      if (++drawn % 25 === 0) yield
    }
  }

  /** Note where each line and area of a tile lies, and put the lines in drawing order. */
  private *sort(data: TileData): Generator<void, Plan> {
    const plan: Plan = { lines: [], areas: [] }
    for (const { rings } of data.areas) {
      plan.areas.push(boundsOf(rings[0]))
      if (plan.areas.length % 100 === 0) yield
    }
    for (const line of data.lines) {
      plan.lines.push({ line, bounds: boundsOf(line.points) })
      if (plan.lines.length % 200 === 0) yield
    }
    plan.lines.sort((a, b) => layerOf(a.line) - layerOf(b.line))
    this.plans.set(data, plan)
    return plan
  }
}
