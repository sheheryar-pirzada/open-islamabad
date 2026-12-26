/** Photo mode: everything stands still while the camera is moved, focused and zoomed, and the picture can be kept. */
import * as THREE from 'three'
import type { Input } from './input.ts'
import type { World } from './world.ts'

const ROAM = 40 // metres from where it began
const TURN = 'YXZ'
const CREDIT = 'Open Islamabad · © OpenStreetMap contributors'
const { clamp } = THREE.MathUtils

export class Photo {
  on = false
  /** Where on the screen it is sharp, from the bottom left, and how wide the lens is open. */
  readonly focus = { x: 0.5, y: 0.42, open: 0.05 }
  private camera: THREE.PerspectiveCamera
  private input: Input
  private world: World
  private held = new Set<string>()
  private from = { position: new THREE.Vector3(), turn: new THREE.Quaternion(), fov: 60, capture: false }
  private look = new THREE.Euler(0, 0, 0, TURN)
  private bar = document.createElement('div')
  private ring = document.createElement('div')
  private lens = document.createElement('input')
  private wanted = false

  /** `able` is whether there is anything to photograph yet. */
  constructor(camera: THREE.PerspectiveCamera, input: Input, world: World, view: HTMLElement, able: () => boolean) {
    this.camera = camera
    this.input = input
    this.world = world
    this.build()
    // Ahead of everyone else who listens, so that no key does what it usually does.
    addEventListener('keydown', (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (!this.on) {
        if (event.code === 'KeyP' && !event.repeat && able()) this.start()
        return
      }
      if (event.code === 'Tab' || (event.target instanceof HTMLButtonElement && (event.code === 'Enter' || event.code === 'Space'))) return
      event.stopImmediatePropagation()
      if (event.target instanceof HTMLInputElement && event.code.startsWith('Arrow')) return
      event.preventDefault()
      this.held.add(event.code)
      if (event.repeat) return
      if (event.code === 'KeyP' || event.code === 'Escape') this.stop()
      if (event.code === 'Enter') this.wanted = true
    }, true)
    addEventListener('keyup', (event) => this.held.delete(event.code), true)
    addEventListener('blur', () => this.held.clear())
    let down = { x: 0, y: 0 }
    view.addEventListener('pointerdown', ({ clientX, clientY }) => { down = { x: clientX, y: clientY } })
    view.addEventListener('pointerup', ({ clientX, clientY }) => {
      if (!this.on || Math.hypot(clientX - down.x, clientY - down.y) > 5) return
      this.focus.x = clientX / innerWidth
      this.focus.y = 1 - clientY / innerHeight
      this.point()
    })
  }

  /** A button to start it. */
  mount(host: HTMLElement, able: () => boolean) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'sound'
    button.title = 'Photo mode (P)'
    button.setAttribute('aria-label', button.title)
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3.5L9 5.5h6L16.5 8H20v11H4Z"/><circle cx="12" cy="13" r="3.4"/></svg>'
    button.onclick = () => {
      button.blur()
      if (able()) this.start()
    }
    host.append(button)
  }

  start() {
    const { camera, input, from } = this
    this.on = true
    from.position.copy(camera.position)
    from.turn.copy(camera.quaternion)
    from.fov = camera.fov
    from.capture = input.capture
    input.capture = false
    input.take()
    document.exitPointerLock?.()
    this.look.setFromQuaternion(camera.quaternion, TURN)
    this.held.clear()
    Object.assign(this.focus, { x: 0.5, y: 0.42 })
    this.point()
    document.body.classList.add('photo')
  }

  stop() {
    const { camera, input, from } = this
    this.on = false
    camera.position.copy(from.position)
    camera.quaternion.copy(from.turn)
    camera.fov = from.fov
    camera.updateProjectionMatrix()
    input.capture = from.capture
    input.take()
    document.body.classList.remove('photo')
  }

  update(dt: number) {
    const { camera, held, look, from } = this
    const { yaw, pitch, wheel } = this.input.take()
    const zoom = camera.fov / 60
    look.y += yaw * zoom
    look.x = clamp(look.x + pitch * zoom, -1.55, 1.55)
    look.z = clamp(look.z + (Number(held.has('KeyZ')) - Number(held.has('KeyX'))) * dt * 0.5, -0.6, 0.6)
    const fov = clamp(camera.fov * Math.exp(wheel * 0.0016), 12, 85)
    const either = (...codes: string[]) => Number(codes.some((code) => held.has(code)))
    const move = new THREE.Vector3(either('ArrowRight', 'KeyD') - either('ArrowLeft', 'KeyA'), 0, either('ArrowDown', 'KeyS') - either('ArrowUp', 'KeyW'))
      .applyEuler(look)
    move.y += either('KeyE') - either('KeyQ')
    camera.position.addScaledVector(move, dt * (either('ShiftLeft', 'ShiftRight') ? 12 : 4))
    const away = camera.position.clone().sub(from.position)
    if (away.length() > ROAM) camera.position.copy(from.position).add(away.setLength(ROAM))
    const { x, y, z } = camera.position
    camera.position.y = Math.max(y, this.world.ground(x, z, y) + 0.25)
    camera.quaternion.setFromEuler(look)
    if (fov !== camera.fov) {
      camera.fov = fov
      camera.updateProjectionMatrix()
    }
    camera.updateMatrixWorld()
    this.focus.open = Number(this.lens.value) / 100
  }

  /** Keep the picture if they have asked to. It has to be done as soon as the canvas is drawn. */
  keep(canvas: HTMLCanvasElement) {
    if (!this.wanted) return
    this.wanted = false
    const out = document.createElement('canvas')
    out.width = canvas.width
    out.height = canvas.height
    const g = out.getContext('2d')!
    g.drawImage(canvas, 0, 0)
    // The map is free to use as long as this goes with it.
    const size = Math.max(11, Math.round(out.height / 75))
    g.font = `500 ${size}px system-ui, sans-serif`
    g.textAlign = 'right'
    g.shadowColor = '#000a'
    g.shadowBlur = size / 3
    g.fillStyle = '#ffffffcc'
    g.fillText(CREDIT, out.width - size, out.height - size)
    out.toBlob((blob) => {
      if (!blob) return
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = `islamabad-${new Date().toISOString().slice(0, 19).replaceAll(':', '-')}.png`
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 10000)
    }, 'image/png')
  }

  private point() {
    this.ring.style.left = `${this.focus.x * 100}%`
    this.ring.style.top = `${(1 - this.focus.y) * 100}%`
  }

  private build() {
    const { bar, ring, lens } = this
    bar.id = 'photo'
    ring.id = 'photo-focus'
    Object.assign(lens, { type: 'range', min: '0', max: '30', value: '5' })
    const label = document.createElement('label')
    label.append('Blur', lens)
    const button = (text: string, act: () => void) => {
      const it = document.createElement('button')
      it.type = 'button'
      it.textContent = text
      it.onclick = act
      return it
    }
    const help = document.createElement('span')
    help.textContent = 'Drag to look · Arrows to move · Q / E down and up · Z / X tilt · Scroll to zoom · Click to focus'
    bar.append(help, label, button('Save picture', () => { this.wanted = true }), button('Done', () => this.stop()))
    document.body.append(bar, ring)
  }
}
