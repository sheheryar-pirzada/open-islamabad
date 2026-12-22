/** The whole city on a map, to choose somewhere to go. */
import './atlas.css'
import { Chart, LAND, type Sheet } from './chart.ts'
import { DESTINATIONS, DEST_ICONS, MODE_ICONS } from './hud.ts'
import { far, lasting, type Guide, type Place } from './guide.ts'
import type { Player } from './player.ts'
import type { Leg, Route } from './roads.ts'
import { nameOf, SECTOR } from './sectors.ts'
import type { City } from './tiles.ts'
import type { World } from './world.ts'

const SHARP = 1.75 // most pixels to draw for each one on the page
const SLACK = 1.35 // how much wider the drawn map is than the window on to it
const BUDGET = 7 // milliseconds a frame to spend drawing it
const [CLOSEST, WIDEST] = [260, 16000] // metres from the middle to the edge
const LISTED = 40
const TAP = 7 // pixels a finger may slip

interface Spot extends Place { kind: 'landmark' | 'sector' | 'place' | 'stop' }

export interface Question {
  title: string
  /** What can be done with the place chosen, the likeliest first. */
  choices: { label: string; pick: (place: Place) => void }[]
  /** What can be done without one. */
  other?: { label: string; pick: () => void }
  /** Only these to choose from, with what to say of each, a line to draw, and one that is chosen already. */
  spots?: Place[]
  detail?: (place: Place) => string
  track?: [x: number, z: number][]
  chosen?: Place
}

/** Draw a route, given how to get from metres to pixels. */
export function traceRoute(g: CanvasRenderingContext2D, legs: Leg[], from: number, along: number,
  across: (x: number, z: number) => number, down: (x: number, z: number) => number) {
  g.beginPath()
  for (let i = from; i < legs.length; i++) {
    const { segment: s, way, from: start, length } = legs[i]
    const [ax, az, bx, bz] = way > 0 ? [s.ax, s.az, s.bx, s.bz] : [s.bx, s.bz, s.ax, s.az]
    if (i === from) {
      const t = Math.min(Math.max(along, start) / length, 1)
      const [x, z] = [ax + (bx - ax) * t, az + (bz - az) * t]
      g.moveTo(across(x, z), down(x, z))
    }
    g.lineTo(across(bx, bz), down(bx, bz))
  }
}

export class Atlas {
  private world: World
  private player: Player
  private guide: Guide
  private chart: Chart
  private dialog = document.createElement('dialog')
  private canvas: HTMLCanvasElement
  private g: CanvasRenderingContext2D
  private search: HTMLInputElement
  private list: HTMLElement
  private question: Question = { title: '', choices: [] }
  private all: Spot[]
  private spots: Spot[]
  private chosen: Place | null = null
  private way: Route | null = null
  /** The middle of the view, and pixels on the page for each metre. */
  private x = 0
  private z = 0
  private scale = 0.05
  private sheet: Sheet | null = null
  private spare: HTMLCanvasElement | null = null
  private drawing: { sheet: Sheet; steps: Generator<void> } | null = null
  private fingers = new Map<number, { x: number; y: number }>()
  private slipped = 0

  constructor(world: World, city: City, player: Player, guide: Guide, stations: Place[]) {
    this.world = world
    this.player = player
    this.guide = guide
    this.chart = new Chart(city)
    const landmarks: Spot[] = DESTINATIONS.map(([name, lat, lon]) => {
      const [x, z] = world.fromLatLon(lat, lon)
      return { name, x, z, kind: 'landmark' }
    })
    const taken = new Set(landmarks.map(({ name }) => name))
    const others: Spot[] = []
    for (const [name, [x, z]] of world.info.sectors) {
      if (!taken.has(name)) others.push({ name, x, z, kind: SECTOR.test(name) ? 'sector' : 'place' })
      taken.add(name)
    }
    for (const [name, , x, z] of world.info.places) {
      if (!taken.has(name) && !taken.has(name.replace(' ', '-'))) others.push({ name, x, z, kind: SECTOR.test(name) ? 'sector' : 'place' })
      taken.add(name)
    }
    this.all = [...landmarks, ...others.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })),
      ...stations.map((it): Spot => ({ ...it, kind: 'stop' }))]
    this.spots = this.all

    this.dialog.id = 'atlas'
    this.dialog.setAttribute('aria-labelledby', 'atlas-title')
    this.dialog.innerHTML = `
      <div class="atlas-map"><canvas aria-label="Map of Islamabad. Tap a place to choose it."></canvas>
        <div class="atlas-zoom"><button type="button" aria-label="Closer">+</button><button type="button" aria-label="Further out">&minus;</button></div>
      </div>
      <section class="atlas-board">
        <header><h2 id="atlas-title" tabindex="-1"></h2><button type="button" class="atlas-close" aria-label="Close">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17"/></svg></button></header>
        <input type="search" placeholder="Search for a place or sector" aria-label="Search for a place or sector" autocomplete="off" spellcheck="false" />
        <div class="atlas-list"></div>
        <footer><p class="atlas-chosen" role="status"></p><div class="atlas-choices"></div></footer>
      </section>`
    const find = <T extends Element>(selector: string) => this.dialog.querySelector<T>(selector)!
    this.canvas = find('canvas')
    this.g = this.canvas.getContext('2d')!
    this.search = find('input')
    this.list = find('.atlas-list')
    this.search.oninput = () => this.fill()
    find<HTMLButtonElement>('.atlas-close').onclick = () => this.close()
    const [closer, further] = this.dialog.querySelectorAll<HTMLButtonElement>('.atlas-zoom button')
    closer.onclick = () => this.zoom(1.6)
    further.onclick = () => this.zoom(1 / 1.6)
    // Typing a name must not drive the car.
    const quiet = (event: Event) => {
      if (this.isOpen) event.stopPropagation()
    }
    this.dialog.addEventListener('keydown', quiet)
    this.search.onkeydown = (event) => {
      if (event.key === 'Enter') this.list.querySelector('button')?.click()
    }
    this.dialog.addEventListener('close', () => this.drop())
    this.bindMap()
    document.body.append(this.dialog)
  }

  get isOpen(): boolean {
    return this.dialog.open
  }

  open(question: Question) {
    if (this.isOpen || document.body.classList.contains('welcoming')) return
    document.exitPointerLock?.()
    this.question = question
    this.dialog.querySelector('h2')!.textContent = question.title
    this.search.value = ''
    this.dialog.showModal()
    this.spots = question.spots?.map((it) => ({ ...it, kind: 'stop' })) ?? this.all
    const place = question.spots ? question.chosen ?? null : this.guide.place
    this.search.hidden = !!question.spots
    this.x = this.player.position.x
    this.z = this.player.position.z
    this.scale = Math.min(this.canvas.clientWidth, this.canvas.clientHeight) / 2 / 1800
    this.fill()
    this.choose(place)
    if (place) this.frame()
    // On a phone, typing would bring up the keyboard over the map.
    if (matchMedia('(pointer: fine)').matches && !question.spots) this.search.focus()
    else this.dialog.querySelector('h2')!.focus()
  }

  close() {
    this.dialog.close()
  }

  // --- choosing ------------------------------------------------------------------------

  private fill() {
    const words = this.search.value.trim().toLowerCase().replace(/[\s-]+/g, ' ')
    const { x, z } = this.player.position
    const away = (it: Spot) => Math.hypot(it.x - x, it.z - z)
    const plain = (name: string) => name.toLowerCase().replace(/[\s-]+/g, ' ')
    const found = words ? this.spots.filter(({ name }) => plain(name).includes(words))
      .sort((a, b) => Number(plain(b.name).startsWith(words)) - Number(plain(a.name).startsWith(words)))
      : this.question.spots ? this.spots : this.spots.filter(({ kind }) => kind !== 'place' && kind !== 'stop').sort((a, b) => Number(b.kind === 'landmark') - Number(a.kind === 'landmark') || away(a) - away(b))
    this.list.replaceChildren(...found.slice(0, LISTED).map((spot) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.innerHTML = spot.kind === 'stop' ? MODE_ICONS.metro : DEST_ICONS[spot.name] ?? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s6.5-5.2 6.5-10.2A6.5 6.5 0 0 0 5.5 10.8C5.5 15.8 12 21 12 21Z"/><circle cx="12" cy="10.6" r="2.3"/></svg>'
      const [name, distance] = [document.createElement('span'), document.createElement('small')]
      name.textContent = spot.name
      distance.textContent = this.question.detail?.(spot) ?? far(away(spot))
      button.append(name, distance)
      button.onclick = () => {
        this.choose(spot)
        this.frame()
      }
      return button
    }))
    if (!found.length) {
      const none = document.createElement('p')
      none.textContent = 'Nothing by that name. Tap the map instead.'
      this.list.append(none)
    }
    this.list.scrollTop = 0
  }

  private choose(place: Place | null) {
    this.chosen = place
    const { question } = this
    this.way = place && !question.spots ? this.guide.plan(place) : null
    const text = this.dialog.querySelector('.atlas-chosen')!
    if (question.spots) text.textContent = place ? `${place.name} · ${question.detail?.(place) ?? ''}` : 'Choose a stop from the list or the map'
    else text.textContent = place ? `${place.name}${this.way ? ` · ${far(this.way.length)}${this.player.mode === 'walk' ? '' : `, about ${lasting(this.way.seconds)}`}` : ''}`
      : 'Choose from the list, or tap the map'
    const make = (label: string, pick: () => void, off = false) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = label
      button.disabled = off
      button.onclick = () => {
        this.close()
        pick()
      }
      return button
    }
    this.dialog.querySelector('.atlas-choices')!.replaceChildren(
      ...question.choices.map(({ label, pick }) => make(label, () => pick(place!), !place)),
      ...(question.other ? [make(question.other.label, question.other.pick)] : []))
  }

  /** Bring both the player and the chosen place into view. */
  private frame() {
    const { chosen, player: { position }, canvas } = this
    if (!chosen) return
    this.x = (chosen.x + position.x) / 2
    this.z = (chosen.z + position.z) / 2
    const [wide, deep] = [Math.abs(chosen.x - position.x) / 2, Math.abs(chosen.z - position.z) / 2]
    this.scale = Math.min(canvas.clientWidth / 2 / (wide * 1.35 + 300), canvas.clientHeight / 2 / (deep * 1.35 + 300))
  }

  // --- the map -------------------------------------------------------------------------

  private bindMap() {
    const { canvas, fingers } = this
    canvas.addEventListener('pointerdown', (event) => {
      canvas.setPointerCapture(event.pointerId)
      fingers.set(event.pointerId, { x: event.offsetX, y: event.offsetY })
      this.slipped = fingers.size > 1 ? Infinity : 0
    })
    canvas.addEventListener('pointermove', (event) => {
      const finger = fingers.get(event.pointerId)
      if (!finger) return
      const [dx, dy] = [event.offsetX - finger.x, event.offsetY - finger.y]
      const other = [...fingers].find(([id]) => id !== event.pointerId)?.[1]
      if (other) {
        // Two fingers stretch the map about a point between them.
        const [was, is] = [Math.hypot(finger.x - other.x, finger.y - other.y), Math.hypot(event.offsetX - other.x, event.offsetY - other.y)]
        this.zoom(is / Math.max(was, 1), (event.offsetX + other.x) / 2, (event.offsetY + other.y) / 2)
      }
      this.x -= dx / this.scale / fingers.size
      this.z -= dy / this.scale / fingers.size
      this.slipped += Math.hypot(dx, dy)
      finger.x = event.offsetX
      finger.y = event.offsetY
    })
    canvas.addEventListener('pointerup', (event) => {
      if (fingers.delete(event.pointerId) && this.slipped < TAP) this.tap(event.offsetX, event.offsetY)
    })
    canvas.addEventListener('pointercancel', (event) => fingers.delete(event.pointerId))
    canvas.addEventListener('wheel', (event) => {
      event.preventDefault()
      this.zoom(Math.exp(-Math.min(Math.max(event.deltaY, -60), 60) * 0.006), event.offsetX, event.offsetY)
    }, { passive: false })
  }

  /** Come closer, keeping what is under one point where it is. */
  private zoom(by: number, px = this.canvas.clientWidth / 2, py = this.canvas.clientHeight / 2) {
    const half = Math.max(this.canvas.clientWidth, this.canvas.clientHeight) / 2
    const scale = Math.min(Math.max(this.scale * by, half / WIDEST), half / CLOSEST)
    const [dx, dy] = [px - this.canvas.clientWidth / 2, py - this.canvas.clientHeight / 2]
    this.x += dx / this.scale - dx / scale
    this.z += dy / this.scale - dy / scale
    this.scale = scale
  }

  private tap(px: number, py: number) {
    const [x, z] = [this.x + (px - this.canvas.clientWidth / 2) / this.scale, this.z + (py - this.canvas.clientHeight / 2) / this.scale]
    if (this.question.spots) {
      const away = (it: Spot) => Math.hypot(it.x - x, it.z - z)
      const stop = this.spots.reduce((best, it) => (away(it) < away(best) ? it : best))
      if (away(stop) * this.scale < 40) this.choose(stop)
      return
    }
    const near = this.spots.find((it) => it.kind === 'landmark' && Math.hypot(it.x - x, it.z - z) * this.scale < 22)
    const name = nameOf(this.world.info, x, z)
    this.choose(near ?? { name: name ? `A spot in ${name}` : 'A spot on the map', x, z })
  }

  /** Draw it, while it is open. */
  update() {
    if (!this.isOpen) return
    const { canvas } = this
    const pixel = Math.min(devicePixelRatio, SHARP)
    const [width, height] = [Math.round(canvas.clientWidth * pixel), Math.round(canvas.clientHeight * pixel)]
    if (!width || !height) return
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
      this.drop()
      this.sheet = this.spare = null
    }
    const { info } = this.world
    this.x = Math.min(Math.max(this.x, info.x0), info.x0 + info.nx * info.tile)
    this.z = Math.min(Math.max(this.z, info.z0), info.z0 + info.nz * info.tile)
    this.prepare(pixel)
    this.draw(pixel)
  }

  /** Draw the map afresh, a little each frame, once the view has moved off it or come much closer. */
  private prepare(pixel: number) {
    const { canvas, x, z } = this
    const scale = this.scale * pixel
    const size = Math.ceil(Math.max(canvas.width, canvas.height) * SLACK)
    const covers = (it: Sheet) => {
      const spare = it.canvas.width / 2 / it.scale
      return Math.abs(x - it.x) + canvas.width / 2 / scale < spare && Math.abs(z - it.z) + canvas.height / 2 / scale < spare
    }
    const fits = (it: Sheet) => covers(it) && scale < it.scale * 1.5 && scale > it.scale * 0.72 && !it.missing.some((tile) => tile.data)
    if (this.drawing && !this.fingers.size && !covers(this.drawing.sheet)) this.drop()
    if (!this.drawing && !(this.sheet && fits(this.sheet))) {
      const paper = this.spare ?? document.createElement('canvas')
      this.spare = null
      if (paper.width !== size) paper.width = paper.height = size
      const sheet = { canvas: paper, x, z, view: Math.max(canvas.width, canvas.height) / 2 / scale, scale, missing: [] }
      this.drawing = { sheet, steps: this.chart.draw(sheet, pixel) }
    }
    if (!this.drawing) return
    const { sheet, steps } = this.drawing
    const end = performance.now() + BUDGET
    while (performance.now() < end) {
      if (!steps.next().done) continue
      this.spare = this.sheet?.canvas ?? null
      this.sheet = sheet
      this.drawing = null
      return
    }
  }

  private drop() {
    if (!this.drawing) return
    this.drawing.steps.return(undefined)
    this.spare = this.drawing.sheet.canvas
    this.drawing = null
  }

  private draw(pixel: number) {
    const { g, canvas, x, z, sheet, chosen, way, player, guide } = this
    const scale = this.scale * pixel
    const [mx, my] = [canvas.width / 2, canvas.height / 2]
    const across = (px: number) => mx + (px - x) * scale
    const down = (_: number, pz: number) => my + (pz - z) * scale
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.fillStyle = LAND
    g.fillRect(0, 0, canvas.width, canvas.height)
    // Until the new sheet is ready, stretch the old one.
    for (const it of [sheet, sheet ? null : this.drawing?.sheet]) {
      if (!it) continue
      const size = (it.canvas.width / it.scale) * scale
      g.drawImage(it.canvas, across(it.x) - size / 2, down(0, it.z) - size / 2, size, size)
    }
    g.lineCap = g.lineJoin = 'round'
    if (way) {
      const [leg, along] = way === guide.route ? [guide.leg, guide.along] : [0, 0]
      traceRoute(g, way.legs, leg, along, across, down)
      g.lineWidth = 8 * pixel
      g.strokeStyle = '#06201a'
      g.stroke()
      g.lineWidth = 5 * pixel
      g.strokeStyle = '#4fc3ff'
      g.stroke()
    }
    const { track } = this.question
    if (track) {
      g.beginPath()
      for (const [px, pz] of track) g.lineTo(across(px), down(px, pz))
      g.lineWidth = 7 * pixel
      g.strokeStyle = '#06201a'
      g.stroke()
      g.lineWidth = 4 * pixel
      g.strokeStyle = '#ff6b57'
      g.stroke()
      g.lineWidth = 2 * pixel
      for (const spot of this.spots) {
        g.beginPath()
        g.arc(across(spot.x), down(spot.x, spot.z), 5 * pixel, 0, 7)
        g.fillStyle = '#fff'
        g.fill()
        g.stroke()
      }
    }
    this.label(pixel, across, down)
    if (chosen) {
      const [px, py] = [across(chosen.x), down(0, chosen.z)]
      g.beginPath()
      g.arc(px, py - 17 * pixel, 10 * pixel, 2.6, 6.82)
      g.lineTo(px, py)
      g.closePath()
      g.fillStyle = '#e2442f'
      g.fill()
      g.lineWidth = 2 * pixel
      g.strokeStyle = '#fff'
      g.stroke()
    }
    // The player.
    const { position, course } = player
    g.setTransform(pixel, 0, 0, pixel, across(position.x), down(0, position.z))
    g.rotate(-course.heading)
    const arrow = new Path2D('M0 -10 L7.4 7.6 L0 3.8 L-7.4 7.6 Z')
    g.lineWidth = 4
    g.strokeStyle = '#fff'
    g.stroke(arrow)
    g.fillStyle = '#e2442f'
    g.fill(arrow)
    g.setTransform(1, 0, 0, 1, 0, 0)
  }

  /** Names, leaving out any that would lie over another. */
  private label(pixel: number, across: (x: number) => number, down: (x: number, z: number) => number) {
    const { g, canvas, spots, scale, question: { track } } = this
    g.textAlign = track ? 'left' : 'center'
    const taken: [number, number, number, number][] = []
    g.textBaseline = 'middle'
    for (const { name, x, z, kind } of spots) {
      if (((kind === 'place' || (kind === 'stop' && !track)) && scale < 0.11) || (kind === 'sector' && scale < 0.028)) continue
      // The names of stops go beside the line.
      const beside = track ? 14 * pixel : 0
      const [px, py] = [across(x), down(0, z)]
      if (px < -60 || py < -20 || px > canvas.width + 60 || py > canvas.height + 20) continue
      const size = kind === 'landmark' ? 14 : kind === 'sector' ? 15 : 12
      g.font = kind === 'sector' ? `600 ${size * pixel}px Oswald, "Arial Narrow", sans-serif` : `600 ${size * pixel}px Barlow, sans-serif`
      const [w, h] = [g.measureText(name).width / 2 + 5 * pixel, size * 0.75 * pixel]
      const middle = track ? px + beside + w : px
      if (taken.some(([a, b, c, d]) => Math.abs(a - middle) < c + w && Math.abs(b - py) < d + h)) continue
      taken.push([middle, py, w, h])
      g.lineWidth = 3.5 * pixel
      g.strokeStyle = '#06201ad0'
      g.strokeText(name, px + beside, py)
      g.fillStyle = kind === 'landmark' ? '#ffe9b8' : kind === 'sector' ? '#ffffff' : '#d5ebdc'
      g.fillText(name, px + beside, py)
    }
  }
}
