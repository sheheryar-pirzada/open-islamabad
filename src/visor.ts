/** What a pilot reads through the glass: speed, height, heading, and where the jet is pointing and going. */
import * as THREE from 'three'
import type { Player } from './player.ts'

const GREEN = '#a8ffc4'
const RED = '#ff6a55'
const FAR = 2000 // metres away, where the marks that belong to the world are put
const COMPASS = ['N', '', '', '3', '', '', '6', '', '', 'E', '', '', '12', '', '', '15', '', '', 'S', '', '', '21', '', '', '24', '', '', 'W', '', '', '30', '', '', '33', '', '']
const { degToRad, radToDeg, euclideanModulo } = THREE.MathUtils

export class Visor {
  private canvas = document.createElement('canvas')
  private g = this.canvas.getContext('2d')!
  private player: Player
  private camera: THREE.PerspectiveCamera
  private shown = true
  private at = new THREE.Vector3()

  constructor(player: Player, camera: THREE.PerspectiveCamera) {
    this.player = player
    this.camera = camera
    this.canvas.id = 'visor'
    this.canvas.setAttribute('aria-hidden', 'true')
    document.querySelector('#labels')!.after(this.canvas)
  }

  /** Where a direction from the camera is on the page, or null if it is behind. */
  private place(heading: number, pitch: number): [number, number] | null {
    const flat = Math.cos(pitch)
    return this.put(this.at.set(-Math.sin(heading) * flat, Math.sin(pitch), -Math.cos(heading) * flat))
  }

  private put(way: THREE.Vector3): [number, number] | null {
    const { camera } = this
    const p = this.at.copy(way).multiplyScalar(FAR).add(camera.position).applyMatrix4(camera.matrixWorldInverse)
    if (p.z > -1) return null
    p.applyMatrix4(camera.projectionMatrix)
    return [((p.x + 1) / 2) * innerWidth, ((1 - p.y) / 2) * innerHeight]
  }

  update() {
    const { canvas, g, player } = this
    const { jet, mode, jetView } = player
    const shown = mode === 'fly' && jetView !== 'passing' && !jet.held
    if (shown !== this.shown) canvas.hidden = !(this.shown = shown)
    if (!shown) return
    const pixel = Math.min(devicePixelRatio, 2)
    const [w, h] = [innerWidth, innerHeight]
    if (canvas.width !== Math.round(w * pixel) || canvas.height !== Math.round(h * pixel)) {
      canvas.width = Math.round(w * pixel)
      canvas.height = Math.round(h * pixel)
    }
    g.setTransform(pixel, 0, 0, pixel, 0, 0)
    g.clearRect(0, 0, w, h)
    g.lineWidth = 1.6
    g.strokeStyle = g.fillStyle = GREEN
    g.shadowColor = '#00140acc'
    g.shadowBlur = 3 * pixel
    g.textBaseline = 'middle'
    const small = w < 700 || h < 480
    const [cx, cy] = [w / 2, h / 2]
    const reach = small ? Math.min(w / 2 - 72, 210) : Math.min(w * 0.24, 330)

    if (jetView === 'cockpit') this.ladder()
    this.marks()
    // On a phone the street sign is in the way at the top, and on its side so is the map on the right.
    this.readings(cx - reach, cx + (h < 480 ? Math.min(reach, 125) : reach), h < 480 ? cy + 26 : cy, small)
    if (!small) this.compass(cx, 40)
    if (jet.warning) {
      g.font = `700 ${small ? 20 : 28}px Oswald, "Arial Narrow", sans-serif`
      g.textAlign = 'center'
      // The urgent ones flash.
      if (jet.warning === 'TURNING BACK' || performance.now() % 400 < 260) {
        g.fillStyle = jet.warning === 'TURNING BACK' ? GREEN : RED
        g.fillText(jet.warning, cx, cy - Math.min(h * 0.2, 150))
      }
    }
  }

  /** Lines that stay level with the horizon, every ten degrees up and down. */
  private ladder() {
    const { g, player: { jet } } = this
    const nose = new THREE.Vector3(0, 0, -1).applyQuaternion(jet.turn)
    const heading = Math.atan2(-nose.x, -nose.z)
    const here = radToDeg(Math.asin(THREE.MathUtils.clamp(nose.y, -1, 1)))
    g.font = '600 13px Barlow, sans-serif'
    g.textAlign = 'center'
    for (let pitch = -80; pitch <= 80; pitch += 10) {
      if (Math.abs(pitch - here) > 16) continue
      const p = degToRad(pitch)
      const wide = Math.min(0.13 / Math.cos(p), 1) * (pitch ? 1 : 1.7)
      const [a, b, c, d] = [wide, wide * 0.4, -wide * 0.4, -wide].map((it) => this.place(heading + it, p))
      if (!a || !b || !c || !d) continue
      g.setLineDash(pitch < 0 ? [7, 6] : [])
      g.beginPath()
      g.moveTo(...a)
      g.lineTo(...b)
      g.moveTo(...c)
      g.lineTo(...d)
      g.stroke()
      if (!pitch) continue
      const [dx, dy] = [d[0] - a[0], d[1] - a[1]]
      const long = Math.hypot(dx, dy) || 1
      g.fillText(String(Math.abs(pitch)), d[0] + (dx / long) * 14, d[1] + (dy / long) * 14)
      g.fillText(String(Math.abs(pitch)), a[0] - (dx / long) * 14, a[1] - (dy / long) * 14)
    }
    g.setLineDash([])
  }

  /** A cross where the nose points, and a small winged circle where it is really going. */
  private marks() {
    const { g, player: { jet } } = this
    const nose = this.put(new THREE.Vector3(0, 0, -1).applyQuaternion(jet.turn))
    if (nose) {
      const [x, y] = nose
      g.beginPath()
      for (const [a, b, c, d] of [[-11, 0, -4, 0], [4, 0, 11, 0], [0, -11, 0, -4], [0, 4, 0, 11]]) {
        g.moveTo(x + a, y + b)
        g.lineTo(x + c, y + d)
      }
      g.stroke()
    }
    const going = this.put(jet.velocity.clone().normalize())
    if (!going) return
    const [x, y] = going
    g.beginPath()
    g.arc(x, y, 6, 0, 7)
    g.moveTo(x - 6, y)
    g.lineTo(x - 17, y)
    g.moveTo(x + 6, y)
    g.lineTo(x + 17, y)
    g.moveTo(x, y - 6)
    g.lineTo(x, y - 13)
    g.stroke()
  }

  private readings(left: number, right: number, y: number, small: boolean) {
    const { g, player: { jet } } = this
    const box = (x: number, side: 1 | -1, value: string, unit: string, lines: string[]) => {
      const [wide, tall] = small ? [64, 26] : [88, 34]
      const start = side < 0 ? x - wide : x
      g.fillStyle = '#00140a55'
      g.fillRect(start, y - tall / 2, wide, tall)
      g.strokeRect(start, y - tall / 2, wide, tall)
      g.fillStyle = GREEN
      g.textAlign = 'right'
      g.font = `600 ${small ? 18 : 25}px Oswald, "Arial Narrow", sans-serif`
      g.fillText(value, start + wide - 8, y + 1)
      g.textAlign = side < 0 ? 'right' : 'left'
      g.font = `600 ${small ? 11 : 13}px Barlow, sans-serif`
      const edge = side < 0 ? start + wide : start
      g.fillText(unit, edge, y - tall / 2 - 10)
      lines.forEach((line, i) => g.fillText(line, edge, y + tall / 2 + 13 + i * (small ? 14 : 18)))
    }
    box(left, -1, String(Math.round(jet.speed * 3.6)), 'km/h', [`Mach ${jet.mach.toFixed(2)}`, `${jet.load.toFixed(1)} G`])
    const climb = Math.round(jet.velocity.y)
    box(right, 1, String(Math.round(jet.altitude)), 'm above ground', [`${climb > 0 ? '+' : ''}${climb} m/s`])

    // The throttle, with the afterburner past the end of it.
    const [tall, x] = [small ? 70 : 110, left - (small ? 80 : 112)]
    if (x < 14) return
    const foot = y + tall / 2
    g.strokeRect(x - 7, foot - tall, 7, tall)
    g.fillStyle = GREEN
    g.fillRect(x - 7, foot - tall * jet.thrust, 7, tall * jet.thrust)
    g.beginPath()
    g.moveTo(x - 12, foot - tall * jet.throttle)
    g.lineTo(x + 5, foot - tall * jet.throttle)
    g.stroke()
    if (jet.afterburner > 0.02) {
      g.fillStyle = '#ffb35c'
      g.fillRect(x - 7, foot - tall - 4 - 18 * jet.afterburner, 7, 18 * jet.afterburner)
    }
  }

  private compass(cx: number, y: number) {
    const { g, player: { jet } } = this
    const heading = euclideanModulo(-radToDeg(jet.heading), 360)
    const [half, step] = [150, 5]
    g.fillStyle = GREEN
    g.textAlign = 'center'
    g.font = '600 13px Barlow, sans-serif'
    g.beginPath()
    for (let mark = Math.ceil((heading - half / step) / 10) * 10; mark <= heading + half / step; mark += 10) {
      const x = cx + (mark - heading) * step
      const name = COMPASS[euclideanModulo(mark / 10, 36)]
      g.moveTo(x, y)
      g.lineTo(x, y + (name ? 9 : 5))
      if (name) g.fillText(name, x, y + 19)
    }
    g.moveTo(cx, y - 2)
    g.lineTo(cx - 5, y - 9)
    g.lineTo(cx + 5, y - 9)
    g.closePath()
    g.stroke()
  }
}
