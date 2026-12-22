/** Keyboard, mouse and touch, shared by every way of getting around. */
import * as THREE from 'three'

const DRAG = 0.0032
const MOUSE = 0.0022
const STICK = 70 // pixels a thumb travels for full speed

export class Input {
  /** Called once for each key press, not for repeats. */
  onKey: (code: string) => void = () => {}
  /** Whether a mouse click should capture the pointer, as it does on foot. */
  capture = false
  private keys = new Set<string>()
  private pointers = new Map<number, { moves: boolean; x0: number; y0: number; x: number; y: number }>()
  private yaw = 0
  private pitch = 0
  private wheel = 0

  constructor(view: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      this.keys.add(e.code)
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault()
      if (!e.repeat) this.onKey(e.code)
    })
    addEventListener('keyup', (e) => this.keys.delete(e.code))
    addEventListener('blur', () => {
      this.keys.clear()
      this.pointers.clear()
    })
    view.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && this.capture) {
        // Browsers refuse this for a moment after Esc. Dragging still works then.
        Promise.resolve(view.requestPointerLock()).catch(() => {})
      }
      if (document.pointerLockElement !== view) view.setPointerCapture(e.pointerId)
      const moves = e.pointerType === 'touch' && e.clientX < innerWidth / 2
      this.pointers.set(e.pointerId, { moves, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY })
    })
    view.addEventListener('pointermove', (e) => {
      if (document.pointerLockElement === view) {
        this.yaw -= e.movementX * MOUSE
        this.pitch -= e.movementY * MOUSE
        return
      }
      const p = this.pointers.get(e.pointerId)
      if (!p) return
      if (!p.moves) {
        this.yaw += (e.clientX - p.x) * DRAG
        this.pitch += (e.clientY - p.y) * DRAG
      }
      p.x = e.clientX
      p.y = e.clientY
    })
    const release = (e: PointerEvent) => this.pointers.delete(e.pointerId)
    view.addEventListener('pointerup', release)
    view.addEventListener('pointercancel', release)
    view.addEventListener('wheel', (e) => {
      e.preventDefault()
      this.wheel += THREE.MathUtils.clamp(e.deltaY, -60, 60)
    }, { passive: false })
  }

  held(...codes: string[]): boolean {
    return codes.some((code) => this.keys.has(code))
  }

  /** True while a finger or mouse button is down on the view. */
  get touching(): boolean {
    return this.pointers.size > 0
  }

  /** The arrow keys or a thumb. x is right, y is forward, each from -1 to 1. */
  move(): { x: number; y: number } {
    let x = Number(this.held('ArrowRight')) - Number(this.held('ArrowLeft'))
    let y = Number(this.held('ArrowUp')) - Number(this.held('ArrowDown'))
    for (const p of this.pointers.values()) {
      if (!p.moves) continue
      x += (p.x - p.x0) / STICK
      y -= (p.y - p.y0) / STICK
    }
    return { x: THREE.MathUtils.clamp(x, -1, 1), y: THREE.MathUtils.clamp(y, -1, 1) }
  }

  /** WASD, which take the camera round what it looks at. x is to its right, y is up. */
  orbit(): { x: number; y: number } {
    return {
      x: Number(this.held('KeyD')) - Number(this.held('KeyA')),
      y: Number(this.held('KeyW')) - Number(this.held('KeyS')),
    }
  }

  /** How far the view has been turned and the wheel rolled since the last call. */
  take(): { yaw: number; pitch: number; wheel: number } {
    const { yaw, pitch, wheel } = this
    this.yaw = this.pitch = this.wheel = 0
    return { yaw, pitch, wheel }
  }
}
