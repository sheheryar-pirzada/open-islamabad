/** Place names, the current sector, and buttons for getting around. */
import * as THREE from 'three'
import type { Drone } from './drone.ts'
import { WAYS, type Player, type Way } from './player.ts'
import { nameOf, QUARTER, SECTOR } from './sectors.ts'
import type { Prefs } from './store.ts'
import type { World } from './world.ts'

/** name, latitude, longitude, viewing distance, height, compass bearing to view from */
export const DESTINATIONS: [string, number, number, number, number, number][] = [
  ['Faisal Mosque', 33.7299, 73.0372, 520, 190, 150],
  ['Daman-e-Koh', 33.7389, 73.0567, 700, 260, 335],
  ['Blue Area', 33.7135, 73.0605, 1100, 330, 235],
  ['The Centaurus', 33.7079, 73.0495, 520, 170, 200],
  ['IMCB F-7/3', 33.72755, 73.05915, 210, 75, 185],
  ['Pakistan Monument', 33.69341, 73.06828, 230, 80, 200],
  ['Constitution Avenue', 33.7295, 73.0965, 1100, 330, 185],
  ['Parliament House', 33.73015, 73.09698, 210, 60, 225],
  ['Presidency', 33.73204, 73.09828, 260, 70, 225],
  ['Supreme Court', 33.72778, 73.09802, 190, 60, 225],
  ['Saidpur Village', 33.7425, 73.0675, 600, 200, 170],
  ['COMSATS University', 33.64955, 73.15505, 300, 95, 325],
  ['Rawal Lake', 33.7015, 73.1255, 3200, 900, 200],
]

const NAMES: Record<Way, string> = { walk: 'Walk', drive: 'Drive', glide: 'Paraglide', drone: 'Drone', taxi: 'Drive a taxi', ride: 'Take a taxi', metro: 'Metro Bus', fly: 'Fly an F-16', motorbike: 'Motorbike' }
const HELP: Record<Way, string> = {
  walk: 'Arrows to walk · WASD orbit · Shift run · Space jump · F talk · Click to look with the mouse',
  drive: 'Arrows to go, brake and steer · WASD orbit · Space handbrake · F get out · R back to the road',
  taxi: 'Arrows to go, brake and steer · Stop beside your passenger · F get out · R back to the road',
  motorbike: 'Arrows to go, brake and lean · WASD orbit · Space back brake · F get off · R back to the road',
  ride: 'Drag or WASD to look about · C change seat · F get out · G go somewhere else',
  metro: 'Drag or WASD to look about · C change seat · F get off · G choose a stop',
  glide: '← / → turn · ↑ faster · ↓ slower · WASD orbit · Space come down · Circle under the kites, or fly along the hills, to climb',
  fly: '← / → roll · ↓ climb · ↑ dive · W / S faster, slower · Shift afterburner · Q / E barrel roll · R loop · V half a loop · Space smoke · C change view · F eject',
  drone: 'Drag to look · Arrows to fly · WASD orbit · E / Q up and down · Shift faster',
}

const TOUCH = matchMedia('(pointer: coarse)').matches
const $ = (id: string) => document.getElementById(id)!

export const DEST_ICONS: Record<string, string> = {
  'Faisal Mosque': '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 20h18"/><path d="M5 20V9l1.5-2L8 9v11"/><path d="M16 20V9l1.5-2L19 9v11"/><path d="M8 20v-6c0-3.2 1.8-5.5 4-5.5S16 10.8 16 14v6"/><path d="M12 8.5V6"/><path d="M10.5 20v-3.5h3V20"/></svg>',
  'Daman-e-Koh': '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 19h18"/><path d="m3.5 19 6-10 3 4.5L16 8l4.5 11"/><path d="M14.2 11.2h3.2v2.2h-3.2z"/></svg>',
  'Blue Area': '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 20h18"/><path d="M5 20V10h4v10"/><path d="M10 20V4h5v16"/><path d="M16 20V8h4v12"/><path d="M7 13h.01M12.5 8h.01M12.5 12h.01M18 12h.01"/></svg>',
  'The Centaurus': '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h16"/><path d="M8 20V7c0-2 1.6-3.5 4-3.5S16 5 16 7v13"/><path d="M8 10h8M8 14h8"/><path d="M12 3.5V20"/></svg>',
  'IMCB F-7/3': '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 20h18"/><path d="M5 20v-9l7-4 7 4v9"/><path d="M10 20v-4h4v4"/><path d="M8 13.5h.01M16 13.5h.01M12 12h.01"/><path d="M12 7V3l3 1-3 1"/></svg>',
  'Pakistan Monument': '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h16"/><path d="M12 19c-1.2-4.5-4.8-6.2-6.5-5.2C7 16.2 9.2 18.2 12 19Z"/><path d="M12 19c1.2-4.5 4.8-6.2 6.5-5.2C17 16.2 14.8 18.2 12 19Z"/><path d="M12 19c-2.2-5.8-1.4-10.2 0-12 1.4 1.8 2.2 6.2 0 12Z"/></svg>',
  'Parliament House': '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 20h20"/><path d="M3 20v-5h18v5"/><path d="M5 15v-4h4M15 11h4v4"/><path d="M9 15V7h6v8"/><path d="M12 7V3l3 1-3 1"/><path d="M6 17.5h.01M10 17.5h.01M14 17.5h.01M18 17.5h.01"/></svg>',
  'Presidency': '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 21h20M3 21v-6h18v6"/><path d="M4 11h16M6 11v4M10 11v4M14 11v4M18 11v4"/><path d="M7 7h10M9 7v4M15 7v4"/><path d="M12 7V2l3 1-3 1"/></svg>',
  'Supreme Court': '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v16M8 20h8"/><path d="M5 7h14"/><path d="M5 7 2.5 13h5L5 7Z"/><path d="M19 7l-2.5 6h5L19 7Z"/></svg>',
  'Constitution Avenue': '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 20h18"/><path d="M5 20V9h14v11"/><path d="M8 20v-7h3v7M13 20v-7h3v7"/><path d="M5 9 12 5l7 4"/></svg>',
  'Saidpur Village': '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 20h18"/><path d="m4 20 4.5-7 3.2 4.2L15 12l5 8"/><path d="M7 20v-3.5h2.6V20"/><path d="M14.2 20v-3h2.4v3"/></svg>',
  'COMSATS University': '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 20h18"/><path d="M4 20v-8h4M20 20v-8h-4"/><path d="M8 20V6h8v14"/><circle cx="12" cy="9.5" r="1.6"/><path d="M10.5 20v-4.5h3V20"/></svg>',
  'Rawal Lake': '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 16c1.8 0 1.8-1.8 3.6-1.8S8.4 16 10.2 16s1.8-1.8 3.6-1.8 1.8 1.8 3.6 1.8 1.8-1.8 3.6-1.8"/><path d="M3 20c1.8 0 1.8-1.8 3.6-1.8S8.4 20 10.2 20s1.8-1.8 3.6-1.8 1.8 1.8 3.6 1.8 1.8-1.8 3.6-1.8"/><path d="M4 13c2.2-3.6 5-5.5 8-5.5S17.8 9.4 20 13"/></svg>',
}

export const MODE_ICONS: Record<Way, string> = {
  taxi: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 17h16v-3.4L17.8 9.6H6.2L4 13.6V17Z"/><path d="M9.5 9.6V6.4h5v3.2"/><circle cx="7.5" cy="17" r="1.5"/><circle cx="16.5" cy="17" r="1.5"/><path d="M7 13.2h10"/></svg>',
  ride: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6.5" cy="5" r="2"/><path d="M6.5 21v-6l-2-2V9.5h3l4 2.5"/><path d="M13.5 21v-5.5l2-3.5H20"/><path d="M13.5 17.5H21"/></svg>',
  metro: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 17.5V6.5C4 5.4 4.9 4.5 6 4.5h12c1.1 0 2 .9 2 2v11H4Z"/><path d="M4 12.5h16M12 4.5v8"/><circle cx="8" cy="18" r="1.6"/><circle cx="16" cy="18" r="1.6"/></svg>',
  motorbike: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5.5" cy="16.5" r="3.3"/><circle cx="18.5" cy="16.5" r="3.3"/><path d="M5.5 16.5 8.4 11.6H14l1.6-2L18.5 16.5"/><path d="M8.4 11.6 11 16.5h3.4L14 11.6"/><path d="M4.6 11h4.6M13.2 7h2.6l-.2 2.6"/></svg>',
  walk: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="13" cy="5" r="2"/><path d="M8 21l2.2-6.2L8 12.5 10.5 9H14l2 3.5 3 1.5"/><path d="m10.2 14.8 3.3 1.4L16 21"/></svg>',
  drive: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 16h16v-3.2L17.5 9H6.5L4 12.8V16Z"/><path d="M7 16v2M17 16v2"/><circle cx="7.5" cy="16" r="1.4"/><circle cx="16.5" cy="16" r="1.4"/><path d="M7 12.2h10"/></svg>',
  glide: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 9.5c4-5.2 15-5.2 19 0"/><path d="M4.5 10 12 14.2 19.5 10"/><circle cx="12" cy="16.6" r="1.5"/><path d="M12 18.1V21"/></svg>',
  fly: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5 10.6 8v3L3.5 16v1.8l7.1-1.6.3 2.8-2.4 1.8v1.2L12 21l3.5 1v-1.2L13.1 19l.3-2.8 7.1 1.6V16l-7.1-5V8L12 2.5Z"/></svg>',
  drone: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="6" height="6" rx="1.2"/><path d="M9 12H5M15 12h4M12 9V5M12 15v4"/><circle cx="5" cy="12" r="2"/><circle cx="19" cy="12" r="2"/><circle cx="12" cy="5" r="2"/><circle cx="12" cy="19" r="2"/></svg>',
}

const ICONS = {
  height: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20V5"/><path d="m7.5 9.5 4.5-4.5 4.5 4.5"/><path d="M5 20h14"/></svg>',
  sea: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9.5c1.8 0 1.8-1.8 3.6-1.8S8.4 9.5 10.2 9.5s1.8-1.8 3.6-1.8 1.8 1.8 3.6 1.8 1.8-1.8 3.6-1.8"/><path d="M3 15c1.8 0 1.8-1.8 3.6-1.8S8.4 15 10.2 15s1.8-1.8 3.6-1.8 1.8 1.8 3.6 1.8 1.8-1.8 3.6-1.8"/><path d="M3 20.5c1.8 0 1.8-1.8 3.6-1.8s1.8 1.8 3.6 1.8 1.8-1.8 3.6-1.8 1.8 1.8 3.6 1.8 1.8-1.8 3.6-1.8"/></svg>',
  speed: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.2 16.8A8 8 0 1 1 18.8 16.8"/><path d="m12 13 4.2-4.2"/><circle class="fill" cx="12" cy="13" r="1.3"/></svg>',
  climb: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V6"/><path d="m7 11 5-5 5 5"/></svg>',
  drop: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v13"/><path d="m7 13 5 5 5-5"/></svg>',
  clock: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/></svg>',
  weather: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 18.5a4 4 0 0 1-.4-8 5.5 5.5 0 0 1 10.6 1.2 3.5 3.5 0 0 1-.4 6.8H7Z"/></svg>',
  level: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16"/><path d="m8 8-4 4 4 4"/><path d="m16 8 4 4-4 4"/></svg>',
} as const

/** For flying the jet without keys: what each button says, which key it stands for, and what it does. */
const PAD: [string, string, string][] = [
  ['−', 'KeyS', 'Slower'], ['+', 'KeyW', 'Faster'], ['Burner', 'ShiftLeft', 'Afterburner'], ['Roll', 'KeyE', 'Barrel roll'],
  ['Loop', 'KeyR', 'Loop'], ['Smoke', 'Space', 'Smoke'], ['View', 'KeyC', 'Change view'],
]

interface Label { element: HTMLElement; position: THREE.Vector3; landmark: boolean; reach: number }

function chip(icon: string, text: string) {
  const item = document.createElement('span')
  item.className = 'chip'
  item.innerHTML = icon
  const label = document.createElement('span')
  label.textContent = text
  item.append(label)
  return item
}

export class Hud {
  private labels: Label[] = []
  private world: World
  private camera: THREE.PerspectiveCamera
  private player: Player
  private shown = true
  private prefs: Prefs
  private onPrefs: (prefs: Prefs) => void

  constructor(world: World, drone: Drone, player: Player, prefs: Prefs, onPrefs: (prefs: Prefs) => void, onFind: () => void) {
    this.world = world
    this.camera = drone.camera
    this.player = player
    this.prefs = { ...prefs }
    this.onPrefs = onPrefs
    this.shown = prefs.labels
    const find = document.createElement('button')
    find.className = 'find'
    find.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 20V9.5C5 7 6.8 5.5 9 5.5h9"/><path d="m14.5 2 4 3.5-4 3.5"/></svg><span>Show me the way…</span>'
    find.onclick = () => {
      find.blur()
      onFind()
    }
    $('destinations').querySelector('.hud-panel-body')!.append(find)
    for (const [name, lat, lon, distance, height, from] of DESTINATIONS) {
      const [x, z] = world.fromLatLon(lat, lon)
      const button = document.createElement('button')
      button.innerHTML = DEST_ICONS[name] ?? ''
      const label = document.createElement('span')
      label.textContent = name
      button.append(label)
      button.onclick = () => {
        button.blur()
        player.visit(drone.viewOf(x, z, distance, height, from))
      }
      $('destinations').querySelector('.hud-panel-body')!.append(button)
      this.add(name, x, z, 60, true)
    }
    const labelled = new Set<string>()
    const mark = (name: string, x: number, z: number) => {
      if (labelled.has(name) || !(SECTOR.test(name) || QUARTER.test(name))) return
      labelled.add(name)
      this.add(name, x, z, 40, false, QUARTER.test(name) ? 2500 : 9000)
    }
    // The outlines place a quarter best, and the points a whole sector.
    for (const [name, [x, z]] of world.info.sectors) if (QUARTER.test(name)) mark(name, x, z)
    for (const [name, , x, z] of world.info.places) mark(name.replace(' ', '-'), x, z)
    for (const [name, [x, z]] of world.info.sectors) mark(name, x, z)
    for (const mode of Object.values(WAYS)) {
      const button = document.createElement('button')
      button.dataset.mode = mode
      button.innerHTML = MODE_ICONS[mode]
      const label = document.createElement('span')
      label.textContent = NAMES[mode]
      button.append(label)
      button.onclick = () => {
        button.blur()
        player.take(mode)
      }
      $('modes').querySelector('.hud-panel-body')!.append(button)
    }
    $('action').onclick = () => {
      $('action').blur()
      player.act()
    }
    if (TOUCH) this.addPad()
    player.onMode = () => this.showMode(player.way)
    this.showMode(player.way)
    this.bindSheets()
    addEventListener('keydown', (e) => {
      if (e.code === 'KeyL' && !e.repeat) {
        this.shown = !this.shown
        this.prefs.labels = this.shown
        this.onPrefs({ ...this.prefs })
      }
    })
  }

  private showMode(mode: Way) {
    document.body.dataset.mode = mode
    for (const button of $('modes').querySelectorAll('button[data-mode]')) {
      button.setAttribute('aria-pressed', String((button as HTMLButtonElement).dataset.mode === mode))
    }
    const fab = $('modes').querySelector('.hud-fab')
    if (fab) fab.innerHTML = MODE_ICONS[mode]
    $('help').textContent = `${HELP[mode]}${mode === 'drone' ? '' : ' · N map'}${mode === 'ride' || mode === 'metro' ? '' : ' · G go somewhere'} · L labels · M sound · T time of day${TOUCH ? '' : ' · P photo'}`
  }

  private addPad() {
    const pad = document.createElement('div')
    pad.id = 'pad'
    for (const [text, code, label] of PAD) {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = text
      button.setAttribute('aria-label', label)
      const press = (type: 'keydown' | 'keyup') => dispatchEvent(new KeyboardEvent(type, { code }))
      button.onpointerdown = (event) => {
        button.setPointerCapture(event.pointerId)
        press('keydown')
      }
      button.onpointerup = button.onpointercancel = () => press('keyup')
      button.oncontextmenu = (event) => event.preventDefault()
      pad.append(button)
    }
    $('action').before(pad)
  }

  private bindSheets() {
    const sheets = [...document.querySelectorAll<HTMLElement>('.hud-sheet')]
    const setOpen = (sheet: HTMLElement, open: boolean) => {
      const fab = sheet.querySelector<HTMLButtonElement>('.hud-fab')!
      const body = sheet.querySelector<HTMLElement>('.hud-panel-body')!
      if (open) sheet.style.setProperty('--panel-h', `${body.offsetHeight}px`)
      sheet.classList.toggle('open', open)
      fab.setAttribute('aria-expanded', String(open))
      fab.toggleAttribute('inert', open)
      body.toggleAttribute('inert', !open)
    }
    const closeAll = (except?: HTMLElement) => {
      for (const sheet of sheets) if (sheet !== except && sheet.classList.contains('open')) setOpen(sheet, false)
    }
    for (const sheet of sheets) {
      const fab = sheet.querySelector<HTMLButtonElement>('.hud-fab')!
      const fold = sheet.querySelector<HTMLButtonElement>('.hud-fold')!
      fab.onclick = () => {
        fab.blur()
        const open = !sheet.classList.contains('open')
        if (open) closeAll(sheet)
        setOpen(sheet, open)
      }
      fold.onclick = () => {
        fold.blur()
        setOpen(sheet, false)
        fab.focus()
      }
    }
    // On a phone the ways of getting about would cover what to press next.
    for (const button of document.querySelectorAll<HTMLButtonElement>(`#destinations .hud-panel-body > button${TOUCH ? ', #modes .hud-panel-body > button' : ''}`)) {
      const visit = button.onclick
      button.onclick = (event) => {
        visit?.call(button, event)
        const sheet = button.closest<HTMLElement>('.hud-sheet')
        if (sheet) setOpen(sheet, false)
      }
    }
    addEventListener('pointerdown', (event) => {
      if (!(event.target instanceof Node) || $('hud-right').contains(event.target)) return
      closeAll()
    })
    addEventListener('keydown', (event) => {
      if (event.code === 'Escape') closeAll()
    })
    const remeasure = () => {
      for (const sheet of sheets) {
        if (!sheet.classList.contains('open')) continue
        const body = sheet.querySelector<HTMLElement>('.hud-panel-body')!
        sheet.style.setProperty('--panel-h', `${body.offsetHeight}px`)
      }
    }
    addEventListener('resize', remeasure)
    document.fonts?.ready.then(remeasure)
  }

  private add(name: string, x: number, z: number, lift: number, landmark: boolean, reach = 14000) {
    const element = document.createElement('span')
    element.textContent = name
    if (landmark) element.className = 'landmark'
    $('labels').append(element)
    this.labels.push({ element, position: new THREE.Vector3(x, this.world.ground(x, z) + lift, z), landmark, reach })
  }

  update() {
    const { camera } = this
    const { altitude, action } = this.player
    if ($('action').dataset.does !== action) {
      $('action').dataset.does = action
      $('action').textContent = action && (TOUCH ? action : `${action} (F)`)
    }
    const p = new THREE.Vector3()
    for (const { element, position, landmark, reach } of this.labels) {
      const distance = camera.position.distanceTo(position)
      p.copy(position).project(camera)
      const visible = this.shown && p.z < 1 && Math.abs(p.x) < 1.1 && Math.abs(p.y) < 1.1 &&
        distance < reach && (landmark || altitude > 60)
      element.style.display = visible ? '' : 'none'
      if (!visible) continue
      element.style.opacity = String(Math.min(1, (1 - distance / reach) * 2.5))
      element.style.transform =
        `translate(${((p.x + 1) / 2) * innerWidth}px, ${((1 - p.y) / 2) * innerHeight}px) translate(-50%, -100%)`
    }
  }

  /** Slower-changing text; no need to do this every frame. */
  updateText({ time, weather }: { time: string; weather: string }) {
    const { x, z } = this.player.position
    $('place').textContent = nameOf(this.world.info, x, z) || (this.world.ground(x, z) > 700 ? 'Margalla Hills' : 'Islamabad')
    $('altitude').replaceChildren(...this.status())
    $('sky').replaceChildren(chip(ICONS.clock, time), ...(weather ? [chip(ICONS.weather, weather)] : []))
  }

  private status(): HTMLElement[] {
    const { mode, car, glider, altitude, position } = this.player
    const kmh = (speed: number) => `${Math.round(Math.abs(speed) * 3.6)} km/h`
    if (mode === 'drive') return [chip(ICONS.speed, kmh(car.speed))]
    if (mode === 'ride') return [chip(ICONS.speed, kmh(this.player.course.pace))]
    if (mode === 'walk') return [chip(ICONS.sea, `${Math.round(this.world.ground(position.x, position.z))} m above the sea`)]
    const height = chip(ICONS.height, `${Math.round(altitude)} m above the ground`)
    if (mode === 'drone') return [height]
    if (mode === 'fly') return [height, chip(ICONS.speed, kmh(this.player.jet.speed))]
    const climb = Math.abs(glider.climb) < 0.3
      ? chip(ICONS.level, 'level')
      : chip(glider.climb > 0 ? ICONS.climb : ICONS.drop, `${Math.abs(glider.climb).toFixed(1)} m/s`)
    return [height, chip(ICONS.speed, kmh(glider.speed)), climb]
  }
}

export function setStatus(text: string) {
  $('status').textContent = text
}
