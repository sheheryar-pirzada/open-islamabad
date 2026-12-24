/** The person exploring, the ways they get around, and the camera that follows. */
import * as THREE from 'three'
import type { Look } from './avatar.ts'
import { BikeModel } from './bike.ts'
import { Car } from './car.ts'
import type { Drone, View } from './drone.ts'
import { Glider } from './glider.ts'
import { Jet, type Stunt } from './jet.ts'
import { EYE } from './jet-model.ts'
import { CarModel, MAKES } from './models.ts'
import type { Input } from './input.ts'
import type { Physics } from './physics.ts'
import type { Grounds } from './scenery.ts'
import type { City } from './tiles.ts'
import { Walker, wrap } from './walker.ts'
import type { Bus } from './buses.ts'
import type { Obstacle, Taxi } from './traffic.ts'
import type { World } from './world.ts'
import type { Hear } from './audio.ts'
import { leafy, underfoot, type Footing } from './footing.ts'

export type Mode = 'walk' | 'drive' | 'glide' | 'drone' | 'ride' | 'fly'
/** What there is to choose from. Driving is in either car or on the motorbike, and a ride is in someone else's taxi, or on the metro. */
export type Way = Mode | 'taxi' | 'metro' | 'motorbike'
export const WAYS: Record<string, Way> = { Digit1: 'walk', Digit2: 'drive', Digit3: 'glide', Digit4: 'drone', Digit5: 'taxi', Digit6: 'ride', Digit7: 'metro', Digit8: 'fly', Digit9: 'motorbike' }
const ORBIT = [1.5, 0.9] // radians a second round and over, from the keyboard
const REACH = 4 // how close to the car to get in
/** Somewhere to look out from, and the way to look to begin with. `back` is for the back part of a bus. */
interface Seat { at: THREE.Vector3; yaw: number; back?: boolean }
/** In a taxi: beside the driver, in the middle of the back, or from behind it. */
const TAXI_SEATS: (Seat | null)[] = [{ at: new THREE.Vector3(-0.3, 1.12, 0.2), yaw: 0 }, { at: new THREE.Vector3(-0.03, 1.14, 0.8), yaw: 0 }, null]
/** On a bus: by a window on the left, standing beside the driver, by a window on the right at the back, or from behind it. */
const BUS_SEATS: (Seat | null)[] = [
  { at: new THREE.Vector3(-0.92, 2.02, -5.7), yaw: 0.75 }, { at: new THREE.Vector3(-0.32, 2.2, -6.95), yaw: 0 },
  { at: new THREE.Vector3(0.92, 2.02, 4.95), yaw: -0.75, back: true }, null]
const TWIST = 2.3 // radians a passenger can look round either way
/** In the jet: from behind it, from the seat, or from somewhere that it goes past. */
const JET_VIEWS = ['chase', 'cockpit', 'passing'] as const
const STUNTS: Record<string, Stunt> = { KeyQ: 'left', KeyE: 'right', KeyR: 'loop', KeyV: 'turn' }
const LAUNCH = 450 // metres above the ground at which to start flying
const { lerp, clamp, smootherstep } = THREE.MathUtils
const COAST = { roll: 0, pull: 0, yaw: 0, throttle: 0, burner: false, brake: false }

export class Player {
  mode: Mode = 'drone'
  group = new THREE.Group()
  walker: Walker
  /** The car they are driving, or drove last: their own, the taxi, or the motorbike, which counts as one. */
  car: Car
  cars: { own: Car<CarModel>; cab: Car<CarModel>; bike: Car<BikeModel> }
  glider: Glider
  jet: Jet
  jetView: (typeof JET_VIEWS)[number] = 'chase'
  /** The taxi they are a passenger in. */
  taxi: Taxi | null = null
  /** Or the bus. */
  bus: Bus | null = null
  /** Where the player is: the person, the car, the pilot or the drone. */
  position = new THREE.Vector3()
  onMode: (mode: Mode) => void = () => {}
  /** Waiting for the jet to be fetched, which it is the first time. They carry on as they were until then. */
  awaitingJet = false
  /** Called if it could not be. */
  onNoJet: () => void = () => {}
  /** Called when the car is set down on a road, which should be clear. */
  onCar: (at: THREE.Vector3) => void = () => {}
  /** Taxis to ride in: the one close enough to get into, and what to do when hailing, getting in and getting out. */
  rank: { near: () => Taxi | null; hail: () => void; board: (taxi: Taxi) => void; leave: (taxi: Taxi) => void } | null = null
  /** The same for buses. `request` is to stop at the next stop, and `platform` is where to step off. */
  metro: {
    near: () => Bus | null; call: () => void; open: (bus: Bus) => boolean; request: () => void; asked: (bus: Bus) => boolean; leave: (bus: Bus) => void
    platform: (bus: Bus) => { at: THREE.Vector3; yaw: number }
  } | null = null
  /** Talking to someone on foot. */
  chat: { near: () => boolean; busy: boolean; start: () => void; more: () => void } | null = null
  private seat = 0
  private turned = { yaw: 0, pitch: 0, wheel: 0 }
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
  /** Waiting for the car to stop before getting out. */
  gettingOut = false
  private heard = new THREE.Vector3()
  private leafy = 0
  private leavesDue = 0
  private listening = false
  /** How the camera behind the jet is turned, which is a little after the jet, and which way the pilot looks from there. */
  private rig = new THREE.Quaternion()
  private glance = { yaw: 0, pitch: 0 }
  private setback = 0
  private post: THREE.Vector3 | null = null // where the camera stands as the jet goes past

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
    this.cars = {
      own: new Car(physics, world, city, new CarModel(shapes, MAKES.own)),
      cab: new Car(physics, world, city, new CarModel(shapes, MAKES.cab)),
      bike: new Car(physics, world, city, new BikeModel(shapes)),
    }
    this.car = this.cars.own
    this.glider = new Glider(physics, world, city)
    this.jet = new Jet(world, physics)
    this.walker.person.group.visible = false
    this.group.add(this.walker.person.group, ...Object.values(this.cars).map((car) => car.model.group), this.glider.wing.group, this.jet.model.group, this.jet.model.trails)
    input.onKey = (code) => {
      if (WAYS[code]) this.take(WAYS[code])
      else if (code === 'KeyF') this.act()
      else if (code === 'KeyR' && this.mode === 'drive') this.recover()
      else if (code === 'Space' && this.mode === 'walk') this.walker.wantJump()
      else if (this.mode === 'fly') {
        if (STUNTS[code]) this.jet.perform(STUNTS[code])
        else if (code === 'Space') this.jet.smoking = !this.jet.smoking
        else if (code === 'KeyC') this.changeSeat()
      }
    }
  }

  /** Change the look of the person, on foot, under the wing and at the wheel. */
  wear(look: Look) {
    this.walker.person.wear(look)
    for (const car of Object.values(this.cars)) car.model.driver.wear(look)
  }

  /** What F does here, if anything. */
  get action(): string {
    if (this.bus) return this.metro?.open(this.bus) ? 'Get off' : this.metro?.asked(this.bus) ? '' : 'Get off at the next stop'
    if (this.mode === 'drive' || this.mode === 'ride') return this.gettingOut ? '' : this.riding ? 'Get off' : 'Get out'
    if (this.mode === 'fly') return 'Eject'
    if (this.mode !== 'walk') return ''
    if (this.chat?.busy) return 'Ask more'
    const car = this.nearCar()
    return car ? car === this.cars.bike ? 'Get on' : 'Get in' : this.metro?.near() ? 'Get on the bus' : this.rank?.near() ? 'Get in the taxi' : this.chat?.near() ? 'Talk' : ''
  }

  get way(): Way {
    return this.bus ? 'metro' : this.riding ? 'motorbike' : this.mode === 'drive' && this.car === this.cars.cab ? 'taxi' : this.mode
  }

  /** Whether they are on the motorbike. */
  get riding(): boolean {
    return this.mode === 'drive' && this.car === this.cars.bike
  }

  /** The way they face as they go, and how fast, in metres a second. */
  get course(): { heading: number; pace: number } {
    if (this.mode === 'walk') return { heading: this.walker.yaw, pace: Math.hypot(this.walker.velocity.x, this.walker.velocity.z) }
    if (this.mode === 'glide') return { heading: this.glider.yaw, pace: this.glider.speed }
    if (this.mode === 'fly') return { heading: this.jet.heading, pace: this.jet.speed }
    if (this.mode === 'ride') return { heading: this.carriage.yaw, pace: this.carriage.speed }
    if (this.mode === 'drive') return { heading: this.car.yaw, pace: Math.abs(this.car.speed) }
    return { heading: this.drone.yaw, pace: this.drone.pace() }
  }

  /** What they are a passenger in. */
  private get carriage(): Taxi | Bus {
    return this.bus ?? this.taxi!
  }

  private get seats(): (Seat | null)[] {
    return this.bus ? BUS_SEATS : TAXI_SEATS
  }

  get altitude(): number {
    return this.position.y - this.world.ground(this.position.x, this.position.z, this.position.y)
  }

  act() {
    if (this.mode === 'drive' || this.mode === 'ride') {
      this.go('walk')
      return
    }
    if (this.mode === 'fly') {
      this.go('glide') // down under a canopy
      return
    }
    if (this.mode !== 'walk') return
    if (this.chat?.busy) {
      this.chat.more()
      return
    }
    const [car, bus, taxi] = [this.nearCar(), this.metro?.near(), this.rank?.near()]
    if (car) {
      this.car = car
      this.go('drive')
    } else if (bus) this.sit(null, bus)
    else if (taxi) {
      this.sit(taxi, null)
      this.rank?.board(taxi)
    } else this.chat?.start()
  }

  /** Start getting about some way. */
  take(way: Way) {
    if (way !== 'fly') this.awaitingJet = false
    if (way === 'metro') {
      this.metro?.call()
      return
    }
    if (way === 'ride') {
      if (!this.taxi) this.rank?.hail()
      return
    }
    if (way !== 'drive' && way !== 'taxi' && way !== 'motorbike') {
      this.go(way)
      return
    }
    const car = this.cars[({ taxi: 'cab', motorbike: 'bike', drive: 'own' } as const)[way]]
    const was = this.car
    this.car = car
    if (this.mode !== 'drive' || car === was) {
      this.go('drive')
      return
    }
    // Swap one car for the other, there on the road.
    const { x, z } = was.position
    was.remove()
    this.gettingOut = false
    this.bringCar(x, z, was.yaw)
    this.showDriver()
    this.startBlend(0.8)
    this.onMode('drive')
  }

  /** Get into a taxi, or on to a bus, as a passenger. */
  private sit(taxi: Taxi | null, bus: Bus | null) {
    this.taxi = taxi
    this.bus = bus
    this.carriage.ridden = true
    this.seat = 0
    this.enter('ride', this.carriage.yaw)
    // From the seat, the view is measured from the way it faces.
    this.yaw = this.seats[0]!.yaw
    this.pitch = 0
  }

  /** Stand somewhere at once, facing some way. */
  stand(at: THREE.Vector3, yaw: number) {
    this.walker.start(at, yaw)
    if (this.mode !== 'walk') this.enter('walk', yaw)
    this.yaw = yaw
    this.pitch = -0.1
    this.blend = null
    this.updatePosition()
  }

  /** Look out from somewhere else in the taxi, the bus or the jet. */
  changeSeat() {
    if (this.mode === 'fly') {
      this.jetView = JET_VIEWS[(JET_VIEWS.indexOf(this.jetView) + 1) % JET_VIEWS.length]
      this.glance = { yaw: 0, pitch: 0 }
      this.post = null
      this.rig.copy(this.jet.turn)
      if (this.jetView === 'chase') this.zoom = 1
      return
    }
    if (this.mode !== 'ride') return
    const { seats } = this
    const inside = !!seats[this.seat]
    this.seat = (this.seat + 1) % seats.length
    const seat = seats[this.seat]
    // The view from behind is measured from north, like the others.
    if (inside && !seat) [this.yaw, this.pitch] = [this.carriage.yaw, -0.17]
    else [this.yaw, this.pitch] = [seat?.yaw ?? 0, 0]
    this.zoom = 1
    this.startBlend(0.6)
  }

  private showDriver() {
    for (const car of Object.values(this.cars)) car.model.driver.group.visible = this.mode === 'drive' && car === this.car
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
        moving: speed > 0.35, running: speed > 4.4, tread: this.walker.person.tread, barefoot: this.walker.person.barefoot, footing: () => this.footing(), leaves: this.leaves(dt),
      }
    }
    if (this.mode === 'drive') {
      const speed = Math.abs(this.car.speed)
      return { mode: 'drive', speed, altitude: this.altitude, grounded: true, moving: speed > 0.4, running: false, tread: 0, leaves: this.riding ? this.leaves(dt) : 0, bike: this.riding ? { effort: this.car.effort } : undefined }
    }
    if (this.mode === 'ride') {
      const { speed } = this.carriage
      return { mode: 'ride', speed, altitude: this.altitude, grounded: true, moving: speed > 0.4, running: false, tread: 0, leaves: 0 }
    }
    if (this.mode === 'glide') {
      return { mode: 'glide', speed: this.glider.speed, altitude: this.altitude, grounded: false, moving: true, running: false, tread: 0, leaves: this.leaves(dt) }
    }
    if (this.mode === 'fly') {
      const { jet } = this
      return {
        mode: 'fly', speed: jet.held ? 0 : jet.speed, altitude: this.altitude, grounded: false, moving: true, running: false, tread: 0, leaves: 0,
        jet: { power: jet.held ? 0 : jet.thrust, burner: jet.held ? 0 : jet.afterburner, inside: this.jetView === 'cockpit', away: this.camera.position.distanceTo(jet.position) },
      }
    }
    const speed = Math.max(this.drone.pace(), moved)
    return { mode: 'drone', speed, altitude: this.altitude, grounded: false, moving: speed > 1, running: false, tread: 0, leaves: this.leaves(dt) }
  }

  /** What is under their feet. Floors, bridges and the grounds of landmarks are all paved. */
  private footing(): Footing {
    const { x, y, z } = this.walker.position
    if (this.grounds.contains(x, z) || Math.abs(y - this.world.bed(x, z)) > 1.5 || y - this.world.ground(x, z, y) > 0.3) return 'hard'
    return underfoot(this.city, this.world, x, z, this.physics.dressing?.patches(x, z) ?? [])
  }

  /** How many trees are about, looked at again every second. */
  private leaves(dt: number): number {
    this.leavesDue -= dt
    if (this.leavesDue <= 0) {
      this.leavesDue = 1
      this.leafy = leafy(this.city, this.world, this.position.x, this.position.z)
    }
    return this.leafy
  }

  /** Where the player is looking, for saving a visit. */
  view(): { yaw: number; pitch: number } {
    if (this.mode === 'drone') return { yaw: this.drone.yaw, pitch: this.drone.pitch }
    if (this.mode === 'ride') return this.look()
    if (this.mode === 'fly') return { yaw: this.jet.heading, pitch: 0 }
    return { yaw: this.yaw, pitch: this.pitch }
  }

  /** Put the player back where a previous visit left off. */
  restore(place: { mode: Mode; x: number; y: number; z: number; yaw: number; pitch: number }) {
    const { x, y, z, yaw, pitch } = place
    const mode = place.mode === 'fly' && !this.jet.model.ready ? 'drone' : place.mode // it could not be fetched
    this.drone.jump({ position: new THREE.Vector3(x, y, z), yaw, pitch })
    if (mode === 'drone') {
      this.updatePosition()
      return
    }
    if (mode === 'walk') this.walker.start(this.openSpot(x, z, y), yaw)
    else if (mode === 'drive') {
      this.physics.ensure(new THREE.Vector3(x, y, z))
      this.car.place(x, z, yaw, y)
    } else if (mode === 'fly') this.jet.start(new THREE.Vector3(x, Math.max(y, this.world.ground(x, z) + LAUNCH), z), yaw, 220)
    else this.glider.start(new THREE.Vector3(x, Math.max(y, this.world.ground(x, z) + 8), z), yaw, 12)
    this.enter(mode, yaw)
    this.yaw = yaw
    this.pitch = pitch
    this.blend = null
    this.updatePosition()
  }

  /** Take off once the jet is here, unless they have chosen something else by then. */
  private async callJet() {
    if (this.awaitingJet) return
    this.awaitingJet = true
    try {
      await this.jet.model.load()
      if (this.awaitingJet) this.go('fly')
    } catch (error) {
      console.error(error)
      if (this.awaitingJet) this.onNoJet()
    }
    this.awaitingJet = false
  }

  go(mode: Mode) {
    if (mode === 'fly' && !this.jet.model.ready) {
      void this.callJet()
      return
    }
    const from = this.mode
    if (mode === from) {
      this.gettingOut = false
      return
    }
    if (mode === 'walk' && this.bus && !this.metro?.open(this.bus)) {
      this.metro?.request()
      return
    }
    if (mode === 'walk' && (from === 'drive' || from === 'ride') && this.course.pace > (from === 'ride' ? 0.3 : 1.5)) {
      this.gettingOut = true // stop first
      if (this.taxi?.hire) this.taxi.hire.halt = true
      return
    }
    const heading = this.heading()
    const cameraWas = this.camera.position.clone()
    const spot = from === 'drone' ? this.belowDrone() : this.position.clone()
    let yaw = heading
    let out: number | null = null
    if (mode === 'walk') {
      if (from === 'drive') this.stepOut(this.car, this.car === this.cars.bike ? -0.8 : 1.45) // off a motorbike to the left, where its stand is
      else if (this.bus && this.metro) {
        const { at, yaw } = this.metro.platform(this.bus)
        this.walker.start(at, yaw)
        out = yaw
      } else if (from === 'ride') this.stepOut(this.taxi!, -1.25) // on to the kerb
      else {
        const p = this.openSpot(spot.x, spot.z)
        this.walker.start(p, heading)
      }
    } else if (mode === 'drive') {
      if (!(from === 'walk' && this.nearCar() === this.car)) this.bringCar(spot.x, spot.z, heading)
      yaw = this.car.yaw
    } else if (mode === 'fly') {
      const at = from === 'drone' ? cameraWas.clone() : spot.clone()
      at.y = Math.max(at.y, this.world.ground(at.x, at.z) + LAUNCH)
      this.jet.start(at, heading, 220)
    } else if (mode === 'glide') {
      const start = from === 'fly' ? spot.setY(Math.max(spot.y + 6, this.world.ground(spot.x, spot.z) + 70))
        : from === 'drone' && this.drone.altitude() > 25 ? cameraWas : spot.setY(this.groundUnder(spot) + (this.bus ? 4.5 : 1.3))
      const pace = from === 'drive' || from === 'ride' || from === 'fly' ? this.course.pace : from === 'drone' ? 15 : Math.hypot(this.walker.velocity.x, this.walker.velocity.z)
      this.glider.start(start, heading, pace)
    } else {
      // Rise gently out of the view the player already has.
      const forward = this.camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize()
      const { yaw: y, pitch } = this.look()
      this.drone.jump({ position: cameraWas, yaw: y, pitch })
      this.drone.flyTo({ position: cameraWas.clone().addScaledVector(forward, -18).setY(cameraWas.y + 22), yaw: y, pitch: Math.min(pitch, -0.3) })
    }
    this.enter(mode, yaw)
    if (out !== null) this.yaw = out // from the middle of the platform, not back through the glass
  }

  private enter(mode: Mode, yaw: number) {
    const from = this.mode
    this.mode = mode
    this.gettingOut = this.awaitingJet = false
    if (from === 'walk') this.walker.stop()
    if (from === 'ride' && this.taxi) {
      const { taxi } = this
      taxi.ridden = taxi.inside = false
      this.taxi = null
      this.rank?.leave(taxi)
    }
    if (from === 'ride' && this.bus) {
      const { bus } = this
      this.bus = null
      this.metro?.leave(bus)
    }
    if (from === 'glide') this.glider.stop()
    if (from === 'fly') this.jet.leave()
    this.walker.person.group.visible = mode === 'walk' || mode === 'glide'
    this.showDriver()
    this.input.capture = mode === 'walk'
    if (mode === 'fly') {
      this.rig.copy(this.jet.turn)
      this.glance = { yaw: 0, pitch: 0 }
      this.setback = this.idle = 0
      this.zoom = 1
      this.post = null
      if (this.jetView === 'passing') this.jetView = 'chase'
    } else if (mode !== 'drone') {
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
    if (this.mode === 'fly') return this.jet.heading
    if (this.mode === 'ride') return this.carriage.yaw
    return this.look().yaw
  }

  /** The closest of their cars, if near enough to get into. */
  private nearCar(): Car | null {
    const away = (car: Car) => (car.placed ? car.position.distanceTo(this.walker.position) : Infinity)
    const car = Object.values<Car>(this.cars).reduce((best, it) => (away(it) < away(best) ? it : best))
    return away(car) < REACH ? car : null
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

  /** Get out beside a car, by the door `side` metres to the right if there is room. */
  private stepOut(car: { position: THREE.Vector3; yaw: number }, side: number) {
    for (const [right, back] of [[side, 0], [-side, 0], [0, 2.8], [0, -2.8]]) {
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
    // The other one makes way, if it was standing there.
    for (const car of Object.values(this.cars)) if (car !== this.car && car.placed && car.position.distanceTo(this.car.position) < 6) car.remove()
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
    for (const [name, { placed, position: { x, y, z } }] of Object.entries(this.cars)) if (placed) out.push({ x, y, z, radius: name === 'bike' ? 0.7 : 1.3 })
    if (this.mode === 'walk') out.push({ x: this.walker.position.x, y: this.walker.position.y, z: this.walker.position.z, radius: 0.5 })
    return out
  }

  private updatePosition() {
    this.position.copy(this.mode === 'walk' ? this.walker.position : this.mode === 'drive' ? this.car.position
      : this.mode === 'glide' ? this.glider.position : this.mode === 'fly' ? this.jet.position : this.mode === 'ride' ? this.carriage.position : this.camera.position)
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
    // At speed, what is solid has to be worked out further ahead.
    if (mode === 'fly') {
      if (this.altitude < 400) this.physics.follow(this.position.clone().addScaledVector(this.jet.velocity, 0.45))
    } else if (mode !== 'drone' || this.drone.altitude() < 250) this.physics.follow(this.position)

    const cars = Object.values(this.cars)
    let lost = false
    this.physics.advance(dt, () => {
      if (this.mode === 'walk') this.walker.step(x, y, input.held('ShiftLeft', 'ShiftRight') || (input.touching && Math.hypot(x, y) > 0.95), this.yaw)
      for (const car of cars) {
        const driven = this.mode === 'drive' && car === this.car
        car.step(driven && !this.gettingOut ? { x, y, brake: input.held('Space') } : null)
        if (!car.after()) continue
        if (driven) lost = true
        else car.remove()
      }
    })
    if (lost) this.recover()
    for (const car of cars) car.draw(dt)
    if (mode === 'fly') {
      // The stick is pushed with the arrows, so back, or down, is up. The other hand has the throttle, and the feet the rudder.
      this.jet.update(dt, {
        roll: x, pull: -y, yaw: keys.x, throttle: keys.y, burner: input.held('ShiftLeft', 'ShiftRight'), brake: keys.y < 0,
      })
      this.updatePosition()
      this.escort(dt, look)
      return
    }
    this.jet.update(dt, COAST)

    if (mode === 'drone') {
      this.drone.update(dt, input, look, orbit)
      this.updatePosition()
      return
    }
    if (mode === 'walk') this.walker.draw(dt)
    this.walker.person.barefoot = mode === 'walk' && this.grounds.shoeless(this.walker.position)
    if (mode === 'glide') {
      const landed = this.glider.update(dt, x, y, input.held('Space'))
      this.glider.draw(this.walker.person)
      if (landed) this.touchDown()
    }
    if (this.gettingOut && this.course.pace < (mode === 'ride' ? 0.3 : 1.5)) this.go('walk')
    this.updatePosition()
    const turned = { yaw: look.yaw + orbit.yaw, pitch: look.pitch + orbit.pitch, wheel: look.wheel }
    if (this.mode === 'ride') this.turned = turned
    else this.follow(dt, turned)
  }

  /** Move with the taxi or bus they are in, once it has moved itself. */
  ride(dt: number) {
    if (this.mode !== 'ride') return
    this.updatePosition()
    this.follow(dt, this.turned)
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

  /** Go up again after flying into something. */
  relaunch() {
    const { x, y, z } = this.jet.position
    this.jet.start(new THREE.Vector3(x, Math.max(y, this.world.ground(x, z)) + LAUNCH, z), this.jet.heading, 220)
    this.rig.copy(this.jet.turn)
    this.post = this.blend = null
    this.updatePosition()
  }

  /** The views of the jet, which may be any way up. */
  private escort(dt: number, look: { yaw: number; pitch: number; wheel: number }) {
    const { camera, jet, glance, input } = this
    const ease = (rate: number) => 1 - Math.exp(-dt * rate)
    const inside = this.jetView === 'cockpit'
    glance.yaw += look.yaw
    glance.pitch += look.pitch
    if (inside) glance.yaw = clamp(glance.yaw, -TWIST, TWIST)
    glance.pitch = clamp(glance.pitch, inside ? -0.8 : -1.3, 1.3)
    this.zoom = clamp(this.zoom * Math.exp(look.wheel * 0.004), 0.75, 3)
    this.idle = look.yaw || look.pitch || input.touching ? 0 : this.idle + dt
    if (this.idle > 1.2) {
      glance.yaw = wrap(glance.yaw) * (1 - ease(3))
      glance.pitch *= 1 - ease(3)
    }
    jet.model.inside = inside && !this.blend
    const { speed, mach, load, afterburner } = jet
    const looking = new THREE.Quaternion().setFromEuler(new THREE.Euler(glance.pitch, glance.yaw, 0, 'YXZ'))
    // It shakes with the afterburner, in tight turns, near the speed of sound, and low down.
    const shake = jet.held ? 0 : 0.0012 * (afterburner + Math.max(load - 5, 0) * 0.5 + 2 * jet.model.pose.cone + Math.max(1 - jet.altitude / 150, 0) * mach * 1.5)
    const now = performance.now() / 1000
    looking.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(
      Math.sin(now * 47) * Math.sin(now * 13.3) * shake, Math.sin(now * 41) * Math.sin(now * 11.7) * shake, Math.sin(now * 37) * Math.sin(now * 9.1) * shake)))
    const rush = THREE.MathUtils.smoothstep(speed, 130, 420)

    if (this.jetView === 'passing') {
      this.watchPass()
      const turn = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(this.post!, jet.position, new THREE.Vector3(0, 1, 0)))
      const away = this.post!.distanceTo(jet.position)
      camera.position.copy(this.post!)
      camera.quaternion.copy(turn)
      camera.fov = clamp(THREE.MathUtils.radToDeg(Math.atan(19 / away) * 2), 9, 62)
      this.blend = null
    } else if (inside) {
      const turn = jet.turn.clone().multiply(looking)
      this.show(dt, EYE.clone().applyQuaternion(jet.turn).add(jet.position), turn, 68 + rush * 10)
    } else {
      this.rig.slerp(jet.turn, ease(5.2))
      const turn = this.rig.clone().multiply(looking)
      this.setback += (rush * 5 + afterburner * 3 - this.setback) * ease(1.6)
      const position = new THREE.Vector3(0, 0, (17 + this.setback) * this.zoom).applyQuaternion(turn)
        .add(new THREE.Vector3(0, 3.6, 0).applyQuaternion(this.rig)).add(jet.position)
      position.y = Math.max(position.y, this.world.ground(position.x, position.z, position.y) + 2)
      this.show(dt, position, turn, 58 + rush * 22 + afterburner * 5)
    }
    camera.near = jet.model.inside ? 0.2 : clamp(jet.altitude * 0.04, 0.5, 3)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }

  /** Stand somewhere ahead of the jet, and move on once it has gone by. */
  private watchPass() {
    const { jet, post } = this
    if (post) {
      const away = jet.position.clone().sub(post)
      if (away.length() < 500 || away.dot(jet.velocity) < 0 && away.length() < 1500) return
    }
    const way = jet.velocity.clone().normalize()
    const side = new THREE.Vector3(-way.z, 0, way.x).normalize().multiplyScalar(post && Math.random() < 0.5 ? -32 : 32)
    this.post = jet.position.clone().addScaledVector(way, jet.speed * 1.9).add(side)
    this.post.y = Math.max(this.post.y - 9, this.world.ground(this.post.x, this.post.z) + 14)
  }

  private follow(dt: number, look: { yaw: number; pitch: number; wheel: number }) {
    const { camera, mode } = this
    const ease = (rate: number) => 1 - Math.exp(-dt * rate)
    this.yaw += look.yaw
    this.pitch = clamp(this.pitch + look.pitch, -1.35, 0.7)
    this.zoom = clamp(this.zoom * Math.exp(look.wheel * 0.004), 0.45, 2.5)
    this.idle = look.yaw || look.pitch ? 0 : this.idle + dt

    const seat = this.seats[this.seat]
    if (mode === 'ride' && seat) {
      const { carriage } = this
      this.yaw = clamp(this.yaw, -TWIST, TWIST)
      this.pitch = clamp(this.pitch, -0.9, 0.6)
      const { at, sway } = this.berth(seat)
      const turn = sway.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ')))
      // The head moves over to look out of the window beside it.
      const position = seat.at.clone().add(new THREE.Vector3(Math.sign(seat.at.x) * 0.08 * Math.max(-Math.sin(this.yaw) * Math.sign(seat.at.x), 0), 0, 0)).applyQuaternion(sway).add(at)
      this.show(dt, position, turn, 68 / clamp(this.zoom ** -0.5, 0.8, 1.6))
      // The glass is left out once inside, so as not to look through it twice.
      carriage.inside = !this.blend || this.blend.t > 0.6
      camera.near = carriage.inside ? 0.12 : 0.3
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld()
      return
    }
    if (mode === 'ride') this.carriage.inside = false

    let [distance, height, rest, fov] = [4.2, 1.5, this.pitch, 60]
    if (mode === 'drive' || mode === 'ride') {
      const { pace } = this.course
      ;[distance, height, rest, fov] = this.bus ? [16, 3.9, -0.2, 60] : this.riding ? [4.6 + pace * 0.05, 1.05, -0.15, 60 + pace * 0.45] : [6.8 + pace * 0.05, 1.1, -0.17, 60 + pace * 0.35]
    } else if (mode === 'glide') {
      ;[distance, height, rest, fov] = [11, 1.6, -0.2, 62 + (this.glider.speed - 9) * 0.5]
    }
    // Swing round behind the car or the wing, unless the player is looking about.
    if (mode !== 'walk' && this.idle > 1.2 && !this.input.touching && (mode === 'glide' || this.course.pace > 2)) {
      const gentle = Math.min((this.idle - 1.2) * 2, 1)
      this.yaw += wrap(this.heading() - this.yaw) * ease(3.2 * gentle)
      this.pitch += (rest - this.pitch) * ease(1.6 * gentle)
    }

    const target = this.position.clone()
    target.y += height
    const roll = mode === 'glide' ? -this.glider.bank * 0.22 : this.riding ? this.cars.bike.model.lean * 0.16 * smootherstep(this.course.pace, 1, 6) : 0
    const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.pitch, this.yaw, roll, 'YXZ'))
    const back = new THREE.Vector3(0, 0, 1).applyQuaternion(turn)
    let room = distance * this.zoom
    const hit = this.physics.ray(target, back, room + 0.3)
    if (hit) room = Math.max(hit.distance - 0.3, 0.6)
    // Pull in at once when something is in the way, and ease back out.
    this.distance = room < this.distance ? room : lerp(this.distance, room, ease(4))
    const position = target.addScaledVector(back, this.distance)
    position.y = Math.max(position.y, this.world.ground(position.x, position.z, position.y) + 0.35)

    this.show(dt, position, turn, fov)
    camera.near = clamp((camera.position.y - this.world.ground(camera.position.x, camera.position.z, camera.position.y)) * 0.04, 0.3, 4)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }

  /** Where the part of the taxi or bus that a seat is in stands, and the way it leans, as its passengers do. */
  private berth(seat: Seat): { at: THREE.Vector3; sway: THREE.Quaternion } {
    const [at, sway] = [new THREE.Vector3(), new THREE.Quaternion()]
    if (this.bus) (seat.back ? this.bus.trailer : this.bus.front).decompose(at, sway, new THREE.Vector3())
    else {
      const { position, pitch, yaw, roll } = this.taxi!
      at.copy(position)
      sway.setFromEuler(new THREE.Euler(pitch, yaw, roll, 'YXZ'))
    }
    return { at, sway }
  }

  /** Put the camera somewhere, moving over to it smoothly after a change. */
  private show(dt: number, position: THREE.Vector3, turn: THREE.Quaternion, fov: number) {
    const { camera } = this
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
      camera.fov += (fov - camera.fov) * (1 - Math.exp(-dt * 4))
    }
  }
}
