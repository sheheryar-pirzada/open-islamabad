/** A free-flying camera. Mouse and keyboard, or touch: left half moves, right half looks. */
import * as THREE from 'three'
import type { World } from './world.ts'

const CLEARANCE = 3
const UP = new THREE.Vector3(0, 1, 0)

interface View { position: THREE.Vector3; yaw: number; pitch: number }

export class Drone {
  camera: THREE.PerspectiveCamera
  yaw = 0
  pitch = -0.25
  private world: World
  private velocity = new THREE.Vector3()
  private keys = new Set<string>()
  private pointers = new Map<number, { moves: boolean; x0: number; y0: number; x: number; y: number }>()
  private trip: { from: View; to: View; t: number; seconds: number; arc: number } | null = null

  constructor(world: World, camera: THREE.PerspectiveCamera, view: HTMLElement) {
    this.world = world
    this.camera = camera
    camera.rotation.order = 'YXZ'
    addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      this.keys.add(e.code)
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault()
    })
    addEventListener('keyup', (e) => this.keys.delete(e.code))
    addEventListener('blur', () => this.keys.clear())
    view.addEventListener('pointerdown', (e) => {
      view.setPointerCapture(e.pointerId)
      const moves = e.pointerType === 'touch' && e.clientX < innerWidth / 2
      this.pointers.set(e.pointerId, { moves, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY })
      this.trip = null
    })
    view.addEventListener('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId)
      if (!p) return
      if (!p.moves) {
        this.yaw += (e.clientX - p.x) * 0.0032
        this.pitch = THREE.MathUtils.clamp(this.pitch + (e.clientY - p.y) * 0.0032, -1.55, 1.2)
      }
      p.x = e.clientX
      p.y = e.clientY
    })
    const release = (e: PointerEvent) => this.pointers.delete(e.pointerId)
    view.addEventListener('pointerup', release)
    view.addEventListener('pointercancel', release)
    view.addEventListener('wheel', (e) => {
      e.preventDefault()
      this.trip = null
      const forward = camera.getWorldDirection(new THREE.Vector3())
      this.velocity.addScaledVector(forward, -THREE.MathUtils.clamp(e.deltaY, -60, 60) * 0.02 * this.speed())
    }, { passive: false })
  }

  altitude(): number {
    const { x, y, z } = this.camera.position
    return y - this.world.ground(x, z)
  }

  private speed(): number {
    return THREE.MathUtils.clamp(this.altitude() * 0.9, 18, 900)
  }

  /** The view of a target from `distance` away, `height` above it, on compass bearing `from`. */
  viewOf(x: number, z: number, distance: number, height: number, from: number): View {
    const a = THREE.MathUtils.degToRad(from)
    const target = this.world.ground(x, z)
    const position = new THREE.Vector3(x + Math.sin(a) * distance, 0, z - Math.cos(a) * distance)
    position.y = Math.max(target + height, this.world.ground(position.x, position.z) + 25)
    return { position, yaw: -a + Math.PI, pitch: Math.atan2(target + 15 - position.y, distance) }
  }

  jump(view: View) {
    this.camera.position.copy(view.position)
    this.yaw = view.yaw
    this.pitch = view.pitch
    this.trip = null
  }

  flyTo(view: View) {
    const from = { position: this.camera.position.clone(), yaw: this.yaw, pitch: this.pitch }
    const turn = Math.atan2(Math.sin(view.yaw - from.yaw), Math.cos(view.yaw - from.yaw))
    const distance = from.position.distanceTo(view.position)
    this.velocity.set(0, 0, 0)
    this.trip = {
      from,
      to: { ...view, yaw: from.yaw + turn },
      t: 0,
      seconds: THREE.MathUtils.clamp(distance / 1200, 1.5, 6),
      arc: Math.min(distance * 0.12, 900),
    }
  }

  update(dt: number) {
    const { camera, keys } = this
    const input = new THREE.Vector3(
      Number(keys.has('KeyD') || keys.has('ArrowRight')) - Number(keys.has('KeyA') || keys.has('ArrowLeft')),
      Number(keys.has('KeyE') || keys.has('Space')) - Number(keys.has('KeyQ') || keys.has('KeyC')),
      Number(keys.has('KeyS') || keys.has('ArrowDown')) - Number(keys.has('KeyW') || keys.has('ArrowUp')),
    )
    for (const p of this.pointers.values()) {
      if (!p.moves) continue
      input.x += THREE.MathUtils.clamp((p.x - p.x0) / 70, -1, 1)
      input.z += THREE.MathUtils.clamp((p.y - p.y0) / 70, -1, 1)
    }
    if (input.lengthSq() > 0) this.trip = null

    if (this.trip) {
      const trip = this.trip
      trip.t = Math.min(trip.t + dt / trip.seconds, 1)
      const s = trip.t * trip.t * trip.t * (trip.t * (trip.t * 6 - 15) + 10)
      camera.position.lerpVectors(trip.from.position, trip.to.position, s)
      camera.position.y += Math.sin(Math.PI * s) * trip.arc
      this.yaw = THREE.MathUtils.lerp(trip.from.yaw, trip.to.yaw, s)
      this.pitch = THREE.MathUtils.lerp(trip.from.pitch, trip.to.pitch, s)
      if (trip.t === 1) this.trip = null
    } else {
      if (input.lengthSq() > 1) input.normalize()
      const boost = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 3 : 1
      const vertical = input.y
      input.y = 0
      input.applyEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ')).addScaledVector(UP, vertical)
      this.velocity.lerp(input.multiplyScalar(this.speed() * boost), 1 - Math.exp(-dt * 4))
      camera.position.addScaledVector(this.velocity, dt)
    }

    const { x0, z0 } = this.world.info
    const p = camera.position
    p.x = THREE.MathUtils.clamp(p.x, x0 + 500, -x0 - 500)
    p.z = THREE.MathUtils.clamp(p.z, z0 + 500, -z0 - 500)
    p.y = THREE.MathUtils.clamp(p.y, this.world.ground(p.x, p.z) + CLEARANCE, 9000)
    camera.rotation.set(this.pitch, this.yaw, 0)
    // Close up, show nearby things; high up, spend the depth range on the distance.
    camera.near = THREE.MathUtils.clamp(this.altitude() * 0.04, 0.4, 40)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }
}
