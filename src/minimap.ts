/** A small round map of the streets nearby, which turns and moves with the player. */
import { DESTINATIONS, DEST_ICONS, MODE_ICONS } from './hud.ts'
import type { Buses } from './buses.ts'
import type { Mode, Player } from './player.ts'
import type { City, Line, Tile, TileData } from './tiles.ts'
import { timed } from './timing.ts'
import type { Traffic } from './traffic.ts'
import { wrap } from './walker.ts'
import type { World } from './world.ts'

const LAND = '#1d4a34'
const BUILDING = '#48735c'
/** By kind of area, as in tiles.ts: plots, paving, greenery, bare ground and water. */
const AREAS = ['#225139', '#2b5843', '#2b5843', '#2a6a43', '#2a6a43', '#256040', '#3b5a40', '#2a6a43', '#3d8db8']
/** By kind of line: colour, narrowest it is drawn in pixels, and the widest view it is drawn in. */
const LINES: [colour: string, thinnest: number, within: number][] = [
  ['#ffc94d', 3, Infinity], ['#f4f7f2', 2.4, Infinity], ['#b4cbbd', 1.3, Infinity],
  ['#7fa78f', 0.8, 260], ['#10291d', 1.4, Infinity], ['#3d8db8', 1.3, Infinity],
]
/** The order to draw kinds of line in, so that main roads end up on top. */
const LAYERS = [5, 3, 4, 2, 1, 0]
const BUILDINGS_WITHIN = 420 // metres from the middle to the rim
const SPAN = 2.1 // how far the drawn map reaches, in views of the size it was drawn for
const SHARP = 2 // most pixels to draw for each one on the page
const SLICE = 1 // milliseconds a frame for drawing the map ahead of time
const HURRY = 4 // and when there is none to show

interface Bounds { x0: number; z0: number; x1: number; z1: number }
interface Plan { lines: { line: Line; bounds: Bounds }[]; areas: Bounds[] }
/** A piece of the map, north up. `scale` is in pixels a metre. */
interface Sheet { canvas: HTMLCanvasElement; x: number; z: number; view: number; scale: number; missing: Tile[] }
interface Landmark { name: string; x: number; z: number; badge: HTMLCanvasElement; label: HTMLCanvasElement; away: number }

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

const arrow = new Path2D('M0 -8.5 L6.2 6.5 L0 3.2 L-6.2 6.5 Z')

export class Minimap {
  private city: City
  private player: Player
  private traffic: Traffic
  private buses: Buses
  private onShown: (shown: boolean) => void
  private wanted: boolean
  private element = document.querySelector<HTMLElement>('#minimap')!
  private canvas = this.element.querySelector('canvas')!
  private g = this.canvas.getContext('2d')!
  private pixel = 1 // canvas pixels for each on the page
  private sheet: Sheet | null = null
  private spare: HTMLCanvasElement | null = null
  private drawing: { sheet: Sheet; steps: Generator<void> } | null = null
  private plans = new WeakMap<TileData, Plan>()
  private landmarks: Landmark[] = []
  private car = document.createElement('canvas')
  private north = document.createElement('canvas')
  private taken: number[] = []
  /** The way up the map faces, and metres from the middle to the rim. */
  private up = 0
  private view = 150
  private mode: Mode = 'drone'

  constructor(world: World, city: City, player: Player, traffic: Traffic, buses: Buses, shown: boolean,
    onShown: (shown: boolean) => void) {
    this.city = city
    this.player = player
    this.traffic = traffic
    this.buses = buses
    this.wanted = shown
    this.onShown = onShown
    for (const [name, lat, lon] of DESTINATIONS) {
      const [x, z] = world.fromLatLon(lat, lon)
      this.landmarks.push({ name, x, z, badge: document.createElement('canvas'), label: document.createElement('canvas'), away: 0 })
    }
    new ResizeObserver(() => this.resize()).observe(this.element)
    document.fonts?.ready.then(() => this.drawBadges())
  }

  /** Show or hide it. The drone sees the city from above, so has no map. */
  toggle() {
    if (this.player.mode === 'drone') return
    this.wanted = !this.wanted
    this.onShown(this.wanted)
  }

  update(dt: number) {
    const { player } = this
    const { mode } = player
    const shown = this.wanted && mode !== 'drone'
    if (this.element.hidden === shown) this.element.hidden = !shown
    if (!shown || !this.canvas.width) {
      this.mode = 'drone'
      return
    }
    // On foot the map faces the way the player looks, as the arrow keys do. Otherwise it faces the way they travel.
    const heading = mode === 'walk' ? player.walker.yaw : mode === 'drive' ? player.car.yaw : player.glider.yaw
    const facing = mode === 'walk' ? player.view().yaw : heading
    const speed = mode === 'walk' ? 0 : mode === 'drive' ? Math.abs(player.car.speed) : player.glider.speed
    const goal = mode === 'walk' ? 130 : mode === 'drive' ? Math.min(170 + speed * 11, 520) : Math.min(380 + player.altitude * 0.8, 800)
    if (this.mode === 'drone') {
      this.up = facing
      this.view = goal
    }
    this.mode = mode
    this.up = wrap(this.up + wrap(facing - this.up) * (1 - Math.exp(-dt * 9)))
    this.view += (goal - this.view) * (1 - Math.exp(-dt * 0.9))
    this.prepare(goal, heading, speed)
    this.draw(heading)
  }

  /** Draw the next sheet of map, a little each frame, before the player runs off this one. */
  private prepare(goal: number, heading: number, speed: number) {
    const { x, z } = this.player.position
    const { view } = this
    const reaches = (it: Sheet, spare: number) => Math.max(Math.abs(x - it.x), Math.abs(z - it.z)) + view < it.view * (SPAN - spare)
    const fits = (it: Sheet) => reaches(it, 0.15) && view > it.view * 0.6 && view < it.view * 1.6 && !it.missing.some((tile) => tile.data)
    const usable = this.sheet !== null && reaches(this.sheet, 0)
    // Give up on one that the player has since jumped away from.
    if (this.drawing && !reaches(this.drawing.sheet, 0)) this.drop()
    if (!this.drawing && !(this.sheet && fits(this.sheet))) {
      const size = Math.ceil(this.canvas.width * SPAN)
      const canvas = this.spare ?? document.createElement('canvas')
      this.spare = null
      if (canvas.width !== size) canvas.width = canvas.height = size
      const wide = Math.min(Math.max(goal, view * 0.75), view * 1.4)
      const lead = Math.min(speed * 8, wide * 0.4)
      const sheet = {
        canvas, x: x - Math.sin(heading) * lead, z: z - Math.cos(heading) * lead,
        view: wide, scale: this.canvas.width / 2 / wide, missing: [],
      }
      this.drawing = { sheet, steps: this.chart(sheet) }
    }
    if (!this.drawing) return
    const { sheet, steps } = this.drawing
    timed('map', () => {
      const end = performance.now() + (usable ? SLICE : HURRY)
      while (performance.now() < end) {
        if (!steps.next().done) continue
        this.spare = this.sheet?.canvas ?? null
        this.sheet = sheet
        this.drawing = null
        return
      }
    })
  }

  private drop() {
    if (!this.drawing) return
    this.drawing.steps.return(undefined)
    this.spare = this.drawing.sheet.canvas
    this.drawing = null
  }

  /** Draw one sheet, stopping often so that it can be spread over several frames. */
  private *chart(sheet: Sheet): Generator<void> {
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
        yield* this.chartTile(g, tile.data, plan, { x0: x - r, z0: z - r, x1: x + r, z1: z + r }, sheet, this.pixel / s)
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

  private draw(heading: number) {
    const { g, sheet, up, pixel, player } = this
    const { x, z } = player.position
    const middle = this.canvas.width / 2
    const scale = middle / this.view
    const [cos, sin] = [Math.cos(up), Math.sin(up)]
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.fillStyle = LAND
    g.fillRect(0, 0, middle * 2, middle * 2)
    if (sheet) {
      const zoom = scale / sheet.scale
      g.setTransform(cos * zoom, sin * zoom, -sin * zoom, cos * zoom, middle, middle)
      const corner = sheet.canvas.width / 2
      g.drawImage(sheet.canvas, (sheet.x - x) * sheet.scale - corner, (sheet.z - z) * sheet.scale - corner)
      g.setTransform(1, 0, 0, 1, 0, 0)
    }
    // Places on the map, in pixels from the player.
    const across = (px: number, pz: number) => ((px - x) * cos - (pz - z) * sin) * scale
    const down = (px: number, pz: number) => ((px - x) * sin + (pz - z) * cos) * scale
    const dot = (px: number, pz: number, radius: number, colour: string) => {
      const [a, b] = [across(px, pz), down(px, pz)]
      if (a * a + b * b > middle * middle) return
      g.beginPath()
      g.arc(middle + a, middle + b, radius * pixel, 0, 7)
      g.fillStyle = colour
      g.fill()
      g.stroke()
    }
    g.lineWidth = pixel
    g.strokeStyle = '#06201a'
    for (const taxi of this.traffic.taxis) if (taxi.active) dot(taxi.position.x, taxi.position.z, 2.1, '#dfe9ff')
    for (const bus of this.buses.buses) dot(bus.position.x, bus.position.z, 3, '#ff6b57')

    // Badges sit where the places are, or on the rim if they are off the map. Nearer ones come first there.
    const rim = middle - 13 * pixel
    this.taken.length = 0
    this.taken.push(Math.atan2(sin, -cos))
    const pin = (image: HTMLCanvasElement, px: number, pz: number, always: boolean, label?: HTMLCanvasElement) => {
      let [a, b] = [across(px, pz), down(px, pz)]
      const far = Math.hypot(a, b)
      if (far > rim) {
        const angle = Math.atan2(a, b)
        if (!always && this.taken.some((it) => Math.abs(wrap(it - angle)) < (22 * pixel) / rim)) return
        this.taken.push(angle)
        a *= rim / far
        b *= rim / far
      } else if (far > rim * 0.75) {
        this.taken.push(Math.atan2(a, b)) // near enough to the rim to be in the way there
      } else if (label) {
        g.drawImage(label, Math.round(middle + a - label.width / 2), Math.round(middle + b + image.height / 2))
      }
      g.drawImage(image, middle + a - image.width / 2, middle + b - image.height / 2)
    }
    const { car } = player
    if (this.mode !== 'drive' && car.placed) pin(this.car, car.position.x, car.position.z, true)
    for (const it of this.landmarks) it.away = Math.hypot(it.x - x, it.z - z)
    this.landmarks.sort((a, b) => a.away - b.away)
    for (const it of this.landmarks) pin(it.badge, it.x, it.z, false, it.label)
    g.drawImage(this.north, middle + sin * rim - this.north.width / 2, middle - cos * rim - this.north.height / 2)

    const turn = up - heading
    g.setTransform(Math.cos(turn) * pixel, Math.sin(turn) * pixel, -Math.sin(turn) * pixel, Math.cos(turn) * pixel, middle, middle)
    g.lineJoin = 'round'
    g.lineWidth = 3.5
    g.strokeStyle = '#ffffff'
    g.stroke(arrow)
    g.fillStyle = '#e2442f'
    g.fill(arrow)
  }

  private resize() {
    const size = this.element.clientWidth
    if (!size) return // hidden
    const pixel = Math.min(devicePixelRatio, SHARP)
    const width = Math.round(size * pixel)
    if (width === this.canvas.width) return
    this.pixel = pixel
    this.canvas.width = this.canvas.height = width
    this.drop()
    this.sheet = this.spare = null
    this.drawBadges()
  }

  /** Draw the badges and names once, to be stamped on the map each frame. */
  private drawBadges() {
    const { pixel } = this
    const disc = (canvas: HTMLCanvasElement, size: number, colour: string, edge = '#0a3d22') => {
      canvas.width = canvas.height = Math.round(size * pixel)
      const g = canvas.getContext('2d')!
      g.scale(pixel, pixel)
      g.beginPath()
      g.arc(size / 2, size / 2, size / 2 - 0.75, 0, 7)
      g.fillStyle = colour
      g.fill()
      g.lineWidth = 1.5
      g.strokeStyle = edge
      g.stroke()
      return g
    }
    const badge = (canvas: HTMLCanvasElement, icon: string, colour: string) => {
      const g = disc(canvas, 20, colour)
      const image = new Image()
      image.onload = () => g.drawImage(image, 3.5, 3.5, 13, 13)
      image.src = `data:image/svg+xml,${encodeURIComponent(icon.replace('<svg ',
        '<svg xmlns="http://www.w3.org/2000/svg" width="52" height="52" fill="none" stroke="#0a3d22" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" '))}`
    }
    badge(this.car, MODE_ICONS.drive, '#ffc94d')
    const n = disc(this.north, 16, '#0a3d22', '#f4f7f2')
    n.font = '700 11px Oswald, "Arial Narrow", sans-serif'
    n.textAlign = 'center'
    n.textBaseline = 'middle'
    n.fillStyle = '#ffffff'
    n.fillText('N', 8, 8.6)
    for (const { name, badge: canvas, label } of this.landmarks) {
      badge(canvas, DEST_ICONS[name] ?? '', '#f4f7f2')
      const font = '600 11px Barlow, sans-serif'
      const g = label.getContext('2d')!
      g.font = font
      label.width = Math.ceil((g.measureText(name).width + 6) * pixel)
      label.height = Math.ceil(16 * pixel)
      g.scale(pixel, pixel)
      g.font = font
      g.textBaseline = 'middle'
      g.lineJoin = 'round'
      g.lineWidth = 3
      g.strokeStyle = '#06201a'
      g.strokeText(name, 3, 8)
      g.fillStyle = '#ffe9b8'
      g.fillText(name, 3, 8)
    }
  }
}
