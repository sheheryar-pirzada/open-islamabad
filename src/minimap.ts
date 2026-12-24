/** A small round map of the streets nearby, which turns and moves with the player. */
import { Chart, LAND, type Sheet } from './chart.ts'
import { DESTINATIONS, DEST_ICONS, MODE_ICONS } from './hud.ts'
import { traceRoute } from './atlas.ts'
import type { Buses } from './buses.ts'
import type { Guide } from './guide.ts'
import type { Mode, Player } from './player.ts'
import type { City } from './tiles.ts'
import { timed } from './timing.ts'
import type { Traffic } from './traffic.ts'
import { wrap } from './walker.ts'
import type { World } from './world.ts'

const SPAN = 2.1 // how far the drawn map reaches, in views of the size it was drawn for
const SHARP = 2 // most pixels to draw for each one on the page
const SLICE = 1 // milliseconds a frame for drawing the map ahead of time
const HURRY = 4 // and when there is none to show

interface Landmark { name: string; x: number; z: number; badge: HTMLCanvasElement; label: HTMLCanvasElement; away: number }

const arrow = new Path2D('M0 -8.5 L6.2 6.5 L0 3.2 L-6.2 6.5 Z')

export class Minimap {
  private chart: Chart
  private player: Player
  private traffic: Traffic
  private buses: Buses
  private guide: Guide
  /** A taxi on its way to them. */
  private coming: () => { x: number; z: number } | null
  private onShown: (shown: boolean) => void
  private wanted: boolean
  private element = document.querySelector<HTMLElement>('#minimap')!
  private canvas = this.element.querySelector('canvas')!
  private g = this.canvas.getContext('2d')!
  private pixel = 1 // canvas pixels for each on the page
  private sheet: Sheet | null = null
  private spare: HTMLCanvasElement | null = null
  private drawing: { sheet: Sheet; steps: Generator<void> } | null = null
  private landmarks: Landmark[] = []
  private car = document.createElement('canvas')
  private cab = document.createElement('canvas')
  private bike = document.createElement('canvas')
  private flag = document.createElement('canvas')
  private north = document.createElement('canvas')
  private taken: number[] = []
  /** The way up the map faces, and metres from the middle to the rim. */
  private up = 0
  private view = 150
  private mode: Mode = 'drone'

  constructor(world: World, city: City, player: Player, traffic: Traffic, buses: Buses, guide: Guide, shown: boolean,
    onShown: (shown: boolean) => void, onOpen: () => void, coming: () => { x: number; z: number } | null) {
    this.chart = new Chart(city)
    this.player = player
    this.traffic = traffic
    this.buses = buses
    this.guide = guide
    this.coming = coming
    this.element.onclick = () => {
      this.element.blur()
      onOpen()
    }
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
    const { heading, pace } = player.course
    const driving = mode === 'drive' || mode === 'ride'
    const facing = mode === 'walk' ? player.view().yaw : heading
    const speed = mode === 'walk' ? 0 : pace
    const goal = mode === 'walk' ? 130 : driving ? Math.min(170 + speed * 11, 520) : mode === 'fly' ? Math.min(1100 + speed * 3, 2300) : Math.min(380 + player.altitude * 0.8, 800)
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
      this.drawing = { sheet, steps: this.chart.draw(sheet, this.pixel) }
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
    const { route, place, leg, along } = this.guide
    if (route && this.mode !== 'glide' && this.mode !== 'fly') {
      g.lineCap = g.lineJoin = 'round'
      traceRoute(g, route.legs, leg, along, (px, pz) => middle + across(px, pz), (px, pz) => middle + down(px, pz))
      g.lineWidth = 7 * pixel
      g.strokeStyle = '#06201a'
      g.stroke()
      g.lineWidth = 4.5 * pixel
      g.strokeStyle = '#4fc3ff'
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
    const { cars, car } = player
    if (place) pin(this.flag, place.x, place.z, true)
    for (const [it, image] of [[cars.own, this.car], [cars.cab, this.cab], [cars.bike, this.bike]] as const) {
      if (it.placed && !(this.mode === 'drive' && it === car)) pin(image, it.position.x, it.position.z, true)
    }
    const taxi = this.coming()
    if (taxi) pin(this.cab, taxi.x, taxi.z, true)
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
    badge(this.cab, MODE_ICONS.taxi, '#ffc94d')
    badge(this.bike, MODE_ICONS.motorbike, '#ffc94d')
    disc(this.flag, 18, '#e2442f', '#ffffff')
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
