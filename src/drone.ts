/** A free-flying camera. */
import * as THREE from 'three'
import type { Input } from './input.ts'
import type { World } from './world.ts'

const CLEARANCE = 3
const UP = new THREE.Vector3(0, 1, 0)

export interface View { position: THREE.Vector3; yaw: number; pitch: number }

export class Drone {
  camera: THREE.PerspectiveCamera
  yaw = 0
  pitch = -0.25
  private world: World
  private velocity = new THREE.Vector3()
  private pivot: THREE.Vector3 | null = null // what it is going round
  private trip: { from: View; to: View; t: number; seconds: number; arc: number } | null = null

  constructor(world: World, camera: THREE.PerspectiveCamera) {
    this.world = world
    this.camera = camera
    camera.rotation.order = 'YXZ'
  }

  altitude(): number {
    const { x, y, z } = this.camera.position
    return y - this.world.ground(x, z, y)
  }

  pace(): number {
    return this.velocity.length()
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
    this.velocity.set(0, 0, 0)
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

  /** The spot on the ground in the middle of the view, or one some way ahead if that is only sky. */
  private lookingAt(): THREE.Vector3 {
    const from = this.camera.position
    const forward = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ'))
    const p = from.clone()
    for (let far = 0, n = 0; far < 6000 && n < 200; n++) {
      const above = p.y - this.world.ground(p.x, p.z, p.y)
      if (above < 0.5) return p
      far += Math.max(above * 0.6, 0.5)
      p.copy(from).addScaledVector(forward, far)
    }
    return p.copy(from).addScaledVector(forward, THREE.MathUtils.clamp(this.altitude() * 2, 30, 1500))
  }

  /** Go round the pivot, keeping it in the middle of the view and at the same distance. */
  private circle(yaw: number, pitch: number) {
    const { position } = this.camera
    this.pivot ??= this.lookingAt()
    const distance = position.distanceTo(this.pivot)
    const place = (y: number, p: number) => new THREE.Vector3(0, 0, distance)
      .applyEuler(new THREE.Euler(p, y, 0, 'YXZ')).add(this.pivot!)
    const clear = (p: THREE.Vector3) => p.y > this.world.ground(p.x, p.z, p.y) + CLEARANCE
    this.yaw += yaw
    // From nearly overhead down to the horizon. A view already past that is not jerked back.
    const wanted = THREE.MathUtils.clamp(this.pitch + pitch, Math.min(-1.5, this.pitch), Math.max(-0.02, this.pitch))
    if (pitch <= 0 || clear(place(this.yaw, wanted))) this.pitch = wanted
    // Rise over hills in the way.
    while (this.pitch > -1.5 && !clear(place(this.yaw, this.pitch))) this.pitch -= 0.01
    position.copy(place(this.yaw, this.pitch))
  }

  update(dt: number, controls: Input, look: { yaw: number; pitch: number; wheel: number }, orbit: { yaw: number; pitch: number }) {
    const { camera } = this
    const { x, y } = controls.move()
    const input = new THREE.Vector3(x, Number(controls.held('KeyE', 'Space')) - Number(controls.held('KeyQ', 'KeyC')), -y)
    const orbiting = orbit.yaw !== 0 || orbit.pitch !== 0
    if (input.lengthSq() > 0 || orbiting || look.yaw || look.pitch || look.wheel) this.trip = null
    // Anything else that moves the view changes what is in the middle of it.
    if (!orbiting || this.trip || look.yaw || look.pitch) this.pivot = null
    this.yaw += look.yaw
    this.pitch = THREE.MathUtils.clamp(this.pitch + look.pitch, -1.55, 1.2)
    if (look.wheel) {
      this.velocity.addScaledVector(camera.getWorldDirection(new THREE.Vector3()), -look.wheel * 0.02 * this.speed())
    }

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
      const boost = controls.held('ShiftLeft', 'ShiftRight') ? 3 : 1
      const vertical = input.y
      input.y = 0
      input.applyEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ')).addScaledVector(UP, vertical)
      this.velocity.lerp(input.multiplyScalar(this.speed() * boost), 1 - Math.exp(-dt * 4))
      const moved = this.velocity.clone().multiplyScalar(dt)
      camera.position.add(moved)
      this.pivot?.add(moved)
      if (orbiting) this.circle(orbit.yaw, orbit.pitch)
    }

    const { x0, z0 } = this.world.info
    const p = camera.position
    p.x = THREE.MathUtils.clamp(p.x, x0 + 500, -x0 - 500)
    p.z = THREE.MathUtils.clamp(p.z, z0 + 500, -z0 - 500)
    p.y = THREE.MathUtils.clamp(p.y, this.world.ground(p.x, p.z, p.y) + CLEARANCE, 9000)
    camera.rotation.set(this.pitch, this.yaw, 0)
    // Close up, show nearby things; high up, spend the depth range on the distance.
    camera.near = THREE.MathUtils.clamp(this.altitude() * 0.04, 0.4, 40)
    camera.fov += (60 - camera.fov) * (1 - Math.exp(-dt * 4))
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }
}
