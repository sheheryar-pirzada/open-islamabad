/** The person exploring, the four ways they get around, and the camera that follows. */
import * as THREE from 'three'
import type { Look } from './avatar.ts'
import { Car } from './car.ts'
import type { Drone, View } from './drone.ts'
import { Glider } from './glider.ts'
import type { Input } from './input.ts'
import type { Physics } from './physics.ts'
import type { Grounds } from './scenery.ts'
import type { City } from './tiles.ts'
import { Walker, wrap } from './walker.ts'
import type { Obstacle } from './traffic.ts'
import type { World } from './world.ts'
import type { Hear } from './audio.ts'

export type Mode = 'walk' | 'drive' | 'glide' | 'drone'
export const MODES: Record<string, Mode> = { Digit1: 'walk', Digit2: 'drive', Digit3: 'glide', Digit4: 'drone' }
const ORBIT = [1.5, 0.9] // radians a second round and over, from the keyboard
const REACH = 4 // how close to the car to get in
const { lerp, clamp, smootherstep } = THREE.MathUtils

export class Player {
  mode: Mode = 'drone'
  group = new THREE.Group()
  walker: Walker
  car: Car
  glider: Glider
  /** Where the player is: the person, the car, the pilot or the drone. */
  position = new THREE.Vector3()
  onMode: (mode: Mode) => void = () => {}
  /** Called when the car is set down on a road, which should be clear. */
  onCar: (at: THREE.Vector3) => void = () => {}
  private world: World
  private city: City
  private physics: Physics
  private input: Input
  private camera: THREE.PerspectiveCamera
  private drone: Drone
  private grounds: Grounds
  // The view behind the player.
  private yaw = 0
  private pitch = -0.2
  private zoom = 1
  private distance = 5
  private idle = 0
  private orbit = { yaw: 0, pitch: 0 } // radians a second
  private blend: { position: THREE.Vector3; turn: THREE.Quaternion; fov: number; t: number; seconds: number } | null = null
  private gettingOut = false
  private heard = new THREE.Vector3()
  private listening = false

  constructor(world: World, city: City, physics: Physics, input: Input, camera: THREE.PerspectiveCamera,
    drone: Drone, grounds: Grounds, shapes: Map<string, THREE.BufferGeometry>) {
    this.world = world
    this.city = city
    this.physics = physics
    this.input = input
    this.camera = camera
    this.drone = drone
    this.grounds = grounds
    this.walker = new Walker(physics, world, city)
    this.car = new Car(physics, world, city, shapes)
    this.glider = new Glider(physics, world, city)
    this.walker.person.group.visible = false
    this.group.add(this.walker.person.group, this.car.model.group, this.glider.wing)
    input.onKey = (code) => {
      if (MODES[code]) this.go(MODES[code])
      else if (code === 'KeyF') this.act()
      else if (code === 'KeyR' && this.mode === 'drive') this.recover()
      else if (code === 'Space' && this.mode === 'walk') this.walker.wantJump()
    }
  }

  /** Change the look of the person, on foot, under the wing and at the wheel. */
  wear(look: Look) {
    this.walker.person.wear(look)
    this.car.model.driver.wear(look)
  }

  /** What F does here, if anything. */
  get action(): string {
    if (this.mode === 'drive') return this.gettingOut ? '' : 'Get out'
    return this.mode === 'walk' && this.nearCar(REACH) ? 'Get in' : ''
  }

  get altitude(): number {
    return this.position.y - this.world.ground(this.position.x, this.position.z, this.position.y)
  }

  act() {
    if (this.mode === 'drive') this.go('walk')
    else if (this.action) this.go('drive')
  }

  /** Fly the drone to look at a place. */
  visit(view: View) {
    if (this.mode !== 'drone') this.go('drone')
    this.drone.flyTo(view)
  }

  /** What the soundscape needs: pace, footing, and whether this is a run. */
  listen(dt: number): Hear {
    if (!this.listening) {
      this.heard.copy(this.position)
      this.listening = true
    }
    const moved = this.position.distanceTo(this.heard) / Math.max(dt, 0.001)
    this.heard.copy(this.position)
    if (this.mode === 'walk') {
      const speed = Math.hypot(this.walker.velocity.x, this.walker.velocity.z)
      return {
        mode: 'walk', speed, altitude: this.altitude, grounded: this.walker.grounded,
        moving: speed > 0.35, running: speed > 4.4,
      }
    }
    if (this.mode === 'drive') {
      const speed = Math.abs(this.car.speed)
      return { mode: 'drive', speed, altitude: this.altitude, grounded: true, moving: speed > 0.4, running: false }
    }
    if (this.mode === 'glide') {
      return { mode: 'glide', speed: this.glider.speed, altitude: this.altitude, grounded: false, moving: true, running: false }
    }
    const speed = Math.max(this.drone.pace(), moved)
    return { mode: 'drone', speed, altitude: this.altitude, grounded: false, moving: speed > 1, running: false }
  }

  /** Where the player is looking, for saving a visit. */
  view(): { yaw: number; pitch: number } {
    if (this.mode === 'drone') return { yaw: this.drone.yaw, pitch: this.drone.pitch }
    return { yaw: this.yaw, pitch: this.pitch }
  }

  /** Put the player back where a previous visit left off. */
  restore(place: { mode: Mode; x: number; y: number; z: number; yaw: number; pitch: number }) {
    const { mode, x, y, z, yaw, pitch } = place
    this.drone.jump({ position: new THREE.Vector3(x, y, z), yaw, pitch })
    if (mode === 'drone') {
      this.updatePosition()
      return
    }
    if (mode === 'walk') this.walker.start(this.openSpot(x, z, y), yaw)
    else if (mode === 'drive') {
      this.physics.ensure(new THREE.Vector3(x, y, z))
      this.car.place(x, z, yaw, y)
    } else this.glider.start(new THREE.Vector3(x, Math.max(y, this.world.ground(x, z) + 8), z), yaw, 12)
    this.enter(mode, yaw)
    this.yaw = yaw
    this.pitch = pitch
    this.blend = null
    this.updatePosition()
  }

  go(mode: Mode) {
    const from = this.mode
    if (mode === from) {
      this.gettingOut = false
      return
    }
    if (from === 'drive' && mode === 'walk' && Math.abs(this.car.speed) > 1.5) {
      this.gettingOut = true // stop first
      return
    }
    const heading = this.heading()
    const cameraWas = this.camera.position.clone()
    const spot = from === 'drone' ? this.belowDrone() : this.position.clone()
    let yaw = heading
    if (mode === 'walk') {
      if (from === 'drive') this.stepOut()
      else {
        const p = this.openSpot(spot.x, spot.z)
        this.walker.start(p, heading)
      }
    } else if (mode === 'drive') {
      if (!(from === 'walk' && this.nearCar(REACH))) this.bringCar(spot.x, spot.z, heading)
      yaw = this.car.yaw
    } else if (mode === 'glide') {
      const start = from === 'drone' && this.drone.altitude() > 25 ? cameraWas : spot.setY(this.groundUnder(spot) + 1.3)
      const pace = from === 'drive' ? this.car.speed : from === 'drone' ? 15 : Math.hypot(this.walker.velocity.x, this.walker.velocity.z)
      this.glider.start(start, heading, pace)
    } else {
      // Rise gently out of the view the player already has.
      const forward = this.camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize()
      const { yaw: y, pitch } = this.look()
      this.drone.jump({ position: cameraWas, yaw: y, pitch })
      this.drone.flyTo({ position: cameraWas.clone().addScaledVector(forward, -18).setY(cameraWas.y + 22), yaw: y, pitch: Math.min(pitch, -0.3) })
    }
    this.enter(mode, yaw)
  }

  private enter(mode: Mode, yaw: number) {
    const from = this.mode
    this.mode = mode
    this.gettingOut = false
    if (from === 'walk') this.walker.stop()
    if (from === 'glide') this.glider.stop()
    this.walker.person.group.visible = mode === 'walk' || mode === 'glide'
    this.car.model.driver.group.visible = mode === 'drive'
    this.input.capture = mode === 'walk'
    if (mode !== 'drone') {
      const now = this.look()
      this.yaw = from === 'drone' || mode === 'walk' ? now.yaw : yaw + wrap(now.yaw - yaw)
      this.pitch = clamp(now.pitch, -0.6, 0.1)
      this.zoom = 1
      this.idle = 2 // let the view swing round behind at once
    }
    this.updatePosition()
    // The drone starts from the current view by itself, so only the others need a blend.
    const away = this.camera.position.distanceTo(this.position)
    this.blend = mode === 'drone' ? null : {
      position: this.camera.position.clone(),
      turn: this.camera.quaternion.clone(),
      fov: this.camera.fov,
      t: 0,
      seconds: clamp(0.7 + away / 220, 0.8, 2.8),
    }
    this.onMode(mode)
  }

  private look(): { yaw: number; pitch: number } {
    const f = this.camera.getWorldDirection(new THREE.Vector3())
    return { yaw: Math.atan2(-f.x, -f.z), pitch: Math.asin(clamp(f.y, -1, 1)) }
  }

  private heading(): number {
    if (this.mode === 'drive') return this.car.yaw
    if (this.mode === 'glide') return this.glider.yaw
    return this.look().yaw
  }

  private nearCar(reach: number): boolean {
    return this.car.placed && this.car.position.distanceTo(this.walker.position) < reach
  }

  /** The ground the drone is looking at, or a little way ahead if that is far off. */
  private belowDrone(): THREE.Vector3 {
    const { yaw, pitch } = this.look()
    const altitude = this.drone.altitude()
    const ahead = clamp(altitude / Math.tan(Math.max(-pitch, 0.05)), 3, clamp(altitude * 1.5, 12, 500))
    const { x, z } = this.camera.position
    return new THREE.Vector3(x - Math.sin(yaw) * ahead, 0, z - Math.cos(yaw) * ahead)
  }

  private groundUnder(p: THREE.Vector3): number {
    this.physics.ensure(p)
    return Math.max(this.world.ground(p.x, p.z, p.y), this.physics.top(p.x, p.z, p.y + 1))
  }

  /** The nearest place to stand that is outdoors and dry. Above and below a bridge, `y` tells which. */
  private openSpot(x: number, z: number, y?: number): THREE.Vector3 {
    let spot = new THREE.Vector3(x, 0, z)
    for (let n = 0; n < 500; n++) {
      const r = 0.6 * n ** 1.25
      const [px, pz] = [x + Math.cos(n * 2.4) * r, z + Math.sin(n * 2.4) * r]
      if (this.city.built(px, pz, 0.6) || this.city.wet(px, pz) || this.physics.dressing?.blocked(px, pz, 0.5) || this.grounds.roofed(px, pz)) continue
      spot = new THREE.Vector3(px, 0, pz)
      break
    }
    this.physics.ensure(spot)
    spot.y = (y === undefined ? this.physics.top(spot.x, spot.z) : this.groundUnder(spot.setY(y))) + 0.02
    return spot
  }

  private stepOut() {
    const { car } = this
    // Drivers sit on the right in Pakistan, so try that door first.
    for (const [right, back] of [[1.45, 0], [-1.45, 0], [0, 2.8], [0, -2.8]]) {
      const x = car.position.x + Math.cos(car.yaw) * right + Math.sin(car.yaw) * back
      const z = car.position.z - Math.sin(car.yaw) * right + Math.cos(car.yaw) * back
      if (this.city.built(x, z, 0.4) || this.city.wet(x, z) || this.physics.dressing?.blocked(x, z, 0.4)) continue
      this.walker.start(new THREE.Vector3(x, this.groundUnder(new THREE.Vector3(x, car.position.y, z)) + 0.02, z), car.yaw)
      return
    }
    this.walker.start(this.openSpot(car.position.x, car.position.z, car.position.y), car.yaw)
  }

  /** Put the car on the left of the nearest road, pointing the way the player faces. */
  private bringCar(x: number, z: number, heading: number) {
    this.findRoom(x, z, heading)
    this.onCar(this.car.position)
  }

  private findRoom(x: number, z: number, heading: number) {
    const road = this.city.nearestRoad(x, z, (a, b) => !this.grounds.contains(a, b) && !this.city.built(a, b, 1.2))
    if (!road) {
      const p = this.openSpot(x, z)
      this.car.place(p.x, p.z, heading)
      return
    }
    const { ax, az, bx, bz, width } = road.segment
    let yaw = Math.atan2(ax - bx, az - bz)
    if (Math.cos(yaw - heading) < 0) yaw += Math.PI
    // Not into a dead end, though.
    const leads = (way: number) => this.city.onRoad(road.x - Math.sin(way) * 12, road.z - Math.cos(way) * 12, 2)
    if (!leads(yaw) && leads(yaw + Math.PI)) yaw += Math.PI
    const left = width > 5 ? width / 4 : 0
    this.car.place(road.x - Math.cos(yaw) * left, road.z + Math.sin(yaw) * left, wrap(yaw))
  }

  private recover() {
    const { position, yaw } = this.car
    this.bringCar(position.x, position.z, yaw)
    if (this.mode === 'drive') this.startBlend(0.8)
  }

  private startBlend(seconds: number) {
    this.blend = {
      position: this.camera.position.clone(), turn: this.camera.quaternion.clone(), fov: this.camera.fov, t: 0, seconds,
    }
  }

  /** What other drivers need to stop for: the car, and the person if on foot. */
  inTheWay(): Obstacle[] {
    const out: Obstacle[] = []
    if (this.car.placed) out.push({ x: this.car.position.x, y: this.car.position.y, z: this.car.position.z, radius: 1.3 })
    if (this.mode === 'walk') out.push({ x: this.walker.position.x, y: this.walker.position.y, z: this.walker.position.z, radius: 0.5 })
    return out
  }

  private updatePosition() {
    this.position.copy(this.mode === 'walk' ? this.walker.position : this.mode === 'drive' ? this.car.position
      : this.mode === 'glide' ? this.glider.position : this.camera.position)
  }

  update(dt: number) {
    const { input, mode } = this
    const { x, y } = input.move()
    const look = input.take()
    const keys = input.orbit()
    const ease = 1 - Math.exp(-dt * 10)
    this.orbit.yaw += (keys.x * ORBIT[0] - this.orbit.yaw) * ease
    this.orbit.pitch += (-keys.y * ORBIT[1] - this.orbit.pitch) * ease
    if (!keys.x && Math.abs(this.orbit.yaw) < 0.01) this.orbit.yaw = 0
    if (!keys.y && Math.abs(this.orbit.pitch) < 0.01) this.orbit.pitch = 0
    const orbit = { yaw: this.orbit.yaw * dt, pitch: this.orbit.pitch * dt }
    if (mode !== 'drone' || this.drone.altitude() < 250) this.physics.follow(this.position)

    let lost = false
    this.physics.advance(dt, () => {
      if (this.mode === 'walk') this.walker.step(x, y, input.held('ShiftLeft', 'ShiftRight') || (input.touching && Math.hypot(x, y) > 0.95), this.yaw)
      this.car.step(this.mode === 'drive' && !this.gettingOut ? { x, y, brake: input.held('Space') } : null)
      lost = this.car.after() || lost
    })
    if (lost) this.recover()
    this.car.draw()

    if (mode === 'drone') {
      this.drone.update(dt, input, look, orbit)
      this.updatePosition()
      return
    }
    if (mode === 'walk') this.walker.draw(dt)
    if (mode === 'glide') {
      const landed = this.glider.update(dt, x, y, input.held('Space'))
      this.glider.draw(this.walker.person.group, (pull) => this.walker.person.hang(pull))
      if (landed) this.touchDown()
    }
    if (this.gettingOut && Math.abs(this.car.speed) < 1.5) this.go('walk')
    this.updatePosition()
    this.follow(dt, { yaw: look.yaw + orbit.yaw, pitch: look.pitch + orbit.pitch, wheel: look.wheel })
  }

  /** Land running, wherever the feet came down. */
  private touchDown() {
    const { position, yaw, speed } = this.glider
    const feet = position.clone()
    feet.y = this.groundUnder(feet) + 0.02
    if (this.grounds.roofed(feet.x, feet.z)) feet.copy(this.openSpot(feet.x, feet.z))
    const pace = Math.min(speed, 8)
    this.walker.start(feet, yaw, new THREE.Vector3(-Math.sin(yaw) * pace, 0, -Math.cos(yaw) * pace))
    this.walker.draw(0)
    this.enter('walk', yaw)
  }

  private follow(dt: number, look: { yaw: number; pitch: number; wheel: number }) {
    const { camera, mode } = this
    const ease = (rate: number) => 1 - Math.exp(-dt * rate)
    this.yaw += look.yaw
    this.pitch = clamp(this.pitch + look.pitch, -1.35, 0.7)
    this.zoom = clamp(this.zoom * Math.exp(look.wheel * 0.004), 0.45, 2.5)
    this.idle = look.yaw || look.pitch ? 0 : this.idle + dt

    let [distance, height, rest, fov] = [4.2, 1.5, this.pitch, 60]
    if (mode === 'drive') {
      const pace = Math.abs(this.car.speed)
      ;[distance, height, rest, fov] = [6.8 + pace * 0.05, 1.1, -0.17, 60 + pace * 0.35]
    } else if (mode === 'glide') {
      ;[distance, height, rest, fov] = [11, 1.6, -0.2, 62 + (this.glider.speed - 9) * 0.5]
    }
    // Swing round behind the car or the wing, unless the player is looking about.
    if (mode !== 'walk' && this.idle > 1.2 && !this.input.touching && (mode === 'glide' || Math.abs(this.car.speed) > 2)) {
      const gentle = Math.min((this.idle - 1.2) * 2, 1)
      this.yaw += wrap(this.heading() - this.yaw) * ease(3.2 * gentle)
      this.pitch += (rest - this.pitch) * ease(1.6 * gentle)
    }

    const target = this.position.clone()
    target.y += height
    const roll = mode === 'glide' ? -this.glider.bank * 0.22 : 0
    const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.pitch, this.yaw, roll, 'YXZ'))
    const back = new THREE.Vector3(0, 0, 1).applyQuaternion(turn)
    let room = distance * this.zoom
    const hit = this.physics.ray(target, back, room + 0.3)
    if (hit) room = Math.max(hit.distance - 0.3, 0.6)
    // Pull in at once when something is in the way, and ease back out.
    this.distance = room < this.distance ? room : lerp(this.distance, room, ease(4))
    const position = target.addScaledVector(back, this.distance)
    position.y = Math.max(position.y, this.world.ground(position.x, position.z, position.y) + 0.35)

    if (this.blend) {
      const { blend } = this
      blend.t = Math.min(blend.t + dt / blend.seconds, 1)
      const s = smootherstep(blend.t, 0, 1)
      camera.position.lerpVectors(blend.position, position, s)
      camera.quaternion.slerpQuaternions(blend.turn, turn, s)
      camera.position.y = Math.max(camera.position.y, this.world.ground(camera.position.x, camera.position.z, camera.position.y) + 0.35)
      camera.fov = lerp(blend.fov, fov, s)
      if (blend.t === 1) this.blend = null
    } else {
      camera.position.copy(position)
      camera.quaternion.copy(turn)
      camera.fov += (fov - camera.fov) * ease(4)
    }
    camera.near = clamp((camera.position.y - this.world.ground(camera.position.x, camera.position.z, camera.position.y)) * 0.04, 0.3, 4)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }
}
