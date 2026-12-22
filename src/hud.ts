/** Place names, the current sector, and buttons for getting around. */
import * as THREE from 'three'
import type { Drone } from './drone.ts'
import { MODES, type Mode, type Player } from './player.ts'
import type { World } from './world.ts'

/** name, latitude, longitude, viewing distance, height, compass bearing to view from */
const DESTINATIONS: [string, number, number, number, number, number][] = [
  ['Faisal Mosque', 33.7299, 73.0372, 520, 190, 150],
  ['Daman-e-Koh', 33.7389, 73.0567, 700, 260, 335],
  ['Blue Area', 33.7135, 73.0605, 1100, 330, 235],
  ['The Centaurus', 33.7079, 73.0495, 520, 170, 200],
  ['Pakistan Monument', 33.69341, 73.06828, 230, 80, 200],
  ['Constitution Avenue', 33.7295, 73.0965, 1100, 330, 185],
  ['Saidpur Village', 33.7425, 73.0675, 600, 200, 170],
  ['Rawal Lake', 33.7015, 73.1255, 3200, 900, 200],
]

const NAMES: Record<Mode, string> = { walk: 'Walk', drive: 'Drive', glide: 'Paraglide', drone: 'Drone' }
const HELP: Record<Mode, string> = {
  walk: 'WASD to walk · Shift run · Space jump · Click to look with the mouse, Esc to release',
  drive: 'W / S go and brake · A / D steer · Space handbrake · F get out · R back to the road',
  glide: 'A / D turn · W faster · S slower · Space come down · Circle under the kites, or fly along the hills, to climb',
  drone: 'Drag to look · WASD to fly · E / Q up and down · Shift faster',
}

const $ = (id: string) => document.getElementById(id)!

interface Label { element: HTMLElement; position: THREE.Vector3; landmark: boolean }

export class Hud {
  private labels: Label[] = []
  private world: World
  private camera: THREE.PerspectiveCamera
  private player: Player
  private shown = true
  private named: World['info']['places']

  constructor(world: World, drone: Drone, player: Player) {
    this.world = world
    this.camera = drone.camera
    this.player = player
    for (const [name, lat, lon, distance, height, from] of DESTINATIONS) {
      const [x, z] = world.fromLatLon(lat, lon)
      const button = document.createElement('button')
      button.textContent = name
      button.onclick = () => {
        button.blur()
        player.visit(drone.viewOf(x, z, distance, height, from))
      }
      $('destinations').append(button)
      this.add(name, x, z, 60, true)
    }
    const sector = /^[D-I][- ]\d+$/
    for (const [name, , x, z] of world.info.places) {
      if (sector.test(name)) this.add(name.replace(' ', '-'), x, z, 40, false)
    }
    this.named = world.info.places.filter(([, kind]) => !['city', 'locality', 'square'].includes(kind))
    for (const [key, mode] of Object.entries(MODES)) {
      const button = document.createElement('button')
      const hint = document.createElement('kbd')
      hint.textContent = key.slice(-1)
      button.dataset.mode = mode
      button.append(hint, NAMES[mode])
      button.onclick = () => {
        button.blur()
        player.go(mode)
      }
      $('modes').append(button)
    }
    $('action').onclick = () => {
      $('action').blur()
      player.act()
    }
    player.onMode = (mode) => this.showMode(mode)
    this.showMode(player.mode)
    addEventListener('keydown', (e) => {
      if (e.code === 'KeyL' && !e.repeat) this.shown = !this.shown
    })
  }

  private showMode(mode: Mode) {
    for (const button of $('modes').querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(button.dataset.mode === mode))
    }
    $('help').textContent = `${HELP[mode]} · L labels`
  }

  private add(name: string, x: number, z: number, lift: number, landmark: boolean) {
    const element = document.createElement('span')
    element.textContent = name
    if (landmark) element.className = 'landmark'
    $('labels').append(element)
    this.labels.push({ element, position: new THREE.Vector3(x, this.world.ground(x, z) + lift, z), landmark })
  }

  update() {
    const { camera } = this
    const { altitude, action } = this.player
    if ($('action').dataset.does !== action) {
      $('action').dataset.does = action
      $('action').textContent = action && `${action} (F)`
    }
    const p = new THREE.Vector3()
    for (const { element, position, landmark } of this.labels) {
      const distance = camera.position.distanceTo(position)
      const reach = landmark ? 14000 : 9000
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
  updateText() {
    const { x, z } = this.player.position
    let best = ''
    let nearest = 2200
    for (const [name, , px, pz] of this.named) {
      const d = Math.hypot(px - x, pz - z)
      if (d < nearest) [best, nearest] = [name, d]
    }
    $('place').textContent = best || (this.world.ground(x, z) > 700 ? 'Margalla Hills' : 'Islamabad')
    $('altitude').textContent = this.status()
  }

  private status(): string {
    const { mode, car, glider, altitude, position } = this.player
    const kmh = (speed: number) => `${Math.round(Math.abs(speed) * 3.6)} km/h`
    if (mode === 'drive') return kmh(car.speed)
    if (mode === 'walk') return `${Math.round(this.world.ground(position.x, position.z))} m above the sea`
    const height = `${Math.round(altitude)} m above the ground`
    if (mode === 'drone') return height
    const climb = Math.abs(glider.climb) < 0.3 ? 'level' : `${glider.climb > 0 ? '▲' : '▼'} ${Math.abs(glider.climb).toFixed(1)} m/s`
    return `${height} · ${kmh(glider.speed)} · ${climb}`
  }
}

export function setStatus(text: string) {
  $('status').textContent = text
}
