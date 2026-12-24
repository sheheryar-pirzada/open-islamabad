/** Work for whoever drives the taxi: people to pick up, take somewhere, and be paid by. */
import * as THREE from 'three'
import { Person, randomLook } from './avatar.ts'
import { far, type Guide, type Place } from './guide.ts'
import { DESTINATIONS } from './hud.ts'
import type { Physics } from './physics.ts'
import type { Player } from './player.ts'
import type { RoadNet } from './roads.ts'
import { nameOf } from './sectors.ts'
import { store } from './store.ts'
import type { City } from './tiles.ts'
import { roomy } from './traffic.ts'
import type { Card, Trip } from './trip.ts'
import { wrap } from './walker.ts'
import type { World } from './world.ts'

const NEXT = 3 // seconds between one fare and the next
const PICK_UP = [220, 1300] // metres by road
const JOURNEY = [1200, 7500]
const CLOSE = 13 // metres from the spot to stop within
const [FLAG, RATE] = [150, 65] // rupees to begin with, and for each kilometre
const TIP = 0.3 // of the fare, at best
const KNOCK = 3.5 // metres a second lost at once

interface Fare { from: Place; to: Place; yaw: number; pay: number; time: number }

const rupees = (sum: number) => `Rs ${Math.round(sum).toLocaleString('en-GB')}`

export class Jobs {
  group = new THREE.Group()
  /** What they are doing: nothing, waiting for a call, on the way to someone, letting them in, taking them, or seeing them off. */
  stage: 'off' | 'free' | 'fetch' | 'boarding' | 'carry' | 'paid' = 'off'
  earned = store.load().earned
  private world: World
  private city: City
  private physics: Physics
  private player: Player
  private guide: Guide
  private net: RoadNet
  private trip: Trip
  private person = new Person()
  private fare: Fare | null = null
  private clock = 0
  private knocks = 0
  private pace = 0
  private places: Place[]

  constructor(world: World, city: City, physics: Physics, player: Player, guide: Guide, net: RoadNet, trip: Trip) {
    this.world = world
    this.city = city
    this.physics = physics
    this.player = player
    this.guide = guide
    this.net = net
    this.trip = trip
    this.places = [
      ...DESTINATIONS.map(([name, lat, lon]) => ({ name, ...this.at(world.fromLatLon(lat, lon)) })),
      ...world.info.places.filter(([, kind]) => ['suburb', 'neighbourhood', 'quarter'].includes(kind)).map(([name, , x, z]) => ({ name, x, z })),
    ]
  }

  private at([x, z]: [number, number]) {
    return { x, z }
  }

  /** Whether someone is waiting for them, or aboard. */
  get busy(): boolean {
    return !!this.fare && this.stage !== 'paid'
  }

  update(dt: number) {
    const { player, stage } = this
    const working = player.way === 'taxi'
    this.clock += dt
    if (!working) {
      if (stage === 'paid') this.seeOff(dt)
      else if (stage !== 'off') this.stop()
      return
    }
    const pace = Math.abs(player.car.speed)
    if (stage === 'off') this.await(1)
    else if (stage === 'free' && this.clock > 0) this.look()
    else if (stage === 'fetch') this.fetch(dt, pace)
    else if (stage === 'boarding') this.boarding(dt)
    else if (stage === 'carry') this.carry(dt, pace)
    else if (stage === 'paid') this.seeOff(dt)
    this.pace = pace
  }

  /** Wait some seconds for the next call. */
  private await(seconds: number) {
    this.stage = 'free'
    this.fare = null
    this.clock = -seconds
    this.group.clear()
  }

  private stop() {
    if (this.stage === 'carry') this.trip.tell('Your passenger got out too', 'They will find another taxi')
    this.group.clear()
    this.person.group.removeFromParent()
    if (this.fare && this.ours) this.guide.clear()
    this.fare = null
    this.stage = 'off'
  }

  /** Whether the guide is showing the way for a fare, and not to somewhere they chose themselves. */
  private get ours(): boolean {
    const { place } = this.guide
    return !!place && (place === this.fare?.from || place === this.fare?.to)
  }

  /** Try somewhere at random. If it will not do, there is always the next frame. */
  private look() {
    const { net, player, city, world } = this
    if (!net.ready) return
    const { x, z } = player.position
    const [angle, out] = [Math.random() * Math.PI * 2, 180 + Math.random() * 620]
    const stop = net.snap(x + Math.sin(angle) * out, z + Math.cos(angle) * out, (s) => roomy(s) && s.kind > 0)
    if (!stop) return
    const way = this.guide.plan({ name: '', x: stop.x, z: stop.z })
    if (!way || way.length < PICK_UP[0] || way.length > PICK_UP[1]) return
    // They stand on the left, as traffic keeps to it.
    const last = way.legs[way.legs.length - 1]
    const { ax, az, bx, bz, width } = last.segment
    const yaw = Math.atan2((ax - bx) * last.way, (az - bz) * last.way)
    const aside = width / 2 + 1.1
    const [px, pz] = [stop.x - Math.cos(yaw) * aside, stop.z + Math.sin(yaw) * aside]
    if (city.built(px, pz, 0.6) || city.wet(px, pz) || city.carriageway(px, pz, 2) || this.physics.dressing?.blocked(px, pz, 0.4)) return
    const goal = this.places[Math.floor(Math.random() * this.places.length)]
    if (Math.hypot(goal.x - stop.x, goal.z - stop.z) > JOURNEY[1]) return
    const end = net.snap(goal.x, goal.z, roomy)
    const route = end && end.distance < 400 && net.route(stop, end)
    if (!route || route.length < JOURNEY[0] || route.length > JOURNEY[1]) return
    const pay = Math.round((FLAG + (RATE * route.length) / 1000) / 10) * 10
    this.fare = { from: { name: nameOf(world.info, px, pz) || 'the roadside', x: px, z: pz }, to: goal, yaw, pay, time: route.seconds * 1.7 + 30 }
    void this.person.wear(randomLook())
    const { group } = this.person
    group.scale.setScalar(1)
    group.position.set(px, world.ground(px, pz), pz)
    this.group.add(group)
    this.stage = 'fetch'
    this.guide.set(this.fare.from, true, way)
  }

  /** Stand facing the road until the taxi stops. */
  private fetch(dt: number, pace: number) {
    const { from } = this.fare!
    const { group } = this.person
    const { x, z } = this.player.car.position
    const away = Math.hypot(from.x - x, from.z - z)
    if (away < 90) group.position.y = this.physics.top(from.x, from.z, this.world.ground(from.x, from.z) + 1)
    // Look out for the taxi.
    const towards = Math.atan2(from.x - x, from.z - z)
    group.rotation.set(0, group.rotation.y + wrap(towards - group.rotation.y) * (1 - Math.exp(-dt * 4)), 0)
    this.person.move(dt, 0, false)
    if (away > CLOSE || pace > 0.6) return
    this.stage = 'boarding'
    this.clock = 0
  }

  /** The door they use: the back one on the near side. */
  private get door(): THREE.Vector3 {
    const { model, position } = this.player.car
    return new THREE.Vector3(-1.15, 0, 0.75).applyQuaternion(model.group.quaternion).add(position)
  }

  private boarding(dt: number) {
    const { person, player, fare } = this
    if (Math.abs(player.car.speed) > 1.5) {
      // Driven off without them.
      this.fare!.from = { ...fare!.from, x: person.group.position.x, z: person.group.position.z }
      this.guide.set(this.fare!.from, true)
      this.stage = 'fetch'
      return
    }
    if (!this.walk(this.door, dt) && this.clock < 9) return
    this.group.remove(person.group)
    player.cars.cab.model.carry(person)
    this.stage = 'carry'
    this.clock = this.knocks = 0
    this.guide.set(fare!.to, true)
  }

  /** Take a step towards a place. True once there. */
  private walk(to: THREE.Vector3, dt: number): boolean {
    const { group } = this.person
    const [dx, dz] = [to.x - group.position.x, to.z - group.position.z]
    const away = Math.hypot(dx, dz)
    const step = Math.min(away, 1.7 * dt)
    if (away > 0.05) {
      group.position.x += (dx / away) * step
      group.position.z += (dz / away) * step
      group.rotation.y += wrap(Math.atan2(-dx, -dz) - group.rotation.y) * (1 - Math.exp(-dt * 8))
    }
    const { x, z } = group.position
    group.position.y = this.physics.top(x, z, this.world.ground(x, z) + 0.6)
    this.person.move(dt, step / Math.max(dt, 0.001), false)
    return away < 0.3
  }

  private carry(dt: number, pace: number) {
    if (this.pace - pace > Math.max(KNOCK, dt * 30)) this.knocks++
    const { guide, fare, player } = this
    if (!this.ours && guide.place === null) guide.set(fare!.to, true)
    const end = this.ours && guide.route ? guide.route.end : fare!.to
    if (Math.hypot(end.x - player.position.x, end.z - player.position.z) > CLOSE + 5 || pace > 0.6) return
    const good = Math.max(0, 1 - this.knocks * 0.35) * (this.clock < fare!.time ? 1 : Math.max(0, 1 - (this.clock - fare!.time) / fare!.time))
    const tip = Math.round((fare!.pay * TIP * good) / 10) * 10
    this.earned += fare!.pay + tip
    store.saveEarned(this.earned)
    const why = this.knocks ? 'a bumpy ride' : this.clock > fare!.time ? 'a slow ride' : ''
    this.trip.tell(`${rupees(fare!.pay + tip)} earned`, tip ? `With a tip of ${rupees(tip)}${why && ` after ${why}`}` : `No tip after ${why}`, 5)
    if (this.ours) guide.clear()
    // Out by the same door.
    const { group } = this.person
    const at = this.door
    group.removeFromParent()
    group.scale.setScalar(1)
    group.position.copy(at).setY(this.world.ground(at.x, at.z))
    group.rotation.set(0, player.car.yaw + Math.PI, 0)
    this.group.add(group)
    this.leaveBy = new THREE.Vector3(-3.4, 0, 3.4).applyQuaternion(player.car.model.group.quaternion).add(player.position)
    this.stage = 'paid'
    this.clock = 0
  }

  private leaveBy = new THREE.Vector3()

  private seeOff(dt: number) {
    if (this.walk(this.leaveBy, dt) || this.clock > 4) this.await(NEXT)
  }

  get card(): Card | null {
    const { stage, fare, guide, net } = this
    if (stage === 'off') return null
    if (!fare || stage === 'paid') {
      return { pointer: null, title: net.ready ? 'Waiting for a call…' : 'Starting the taxi…', note: this.earned ? `${rupees(this.earned)} earned so far` : 'Someone will need a taxi soon', choices: [] }
    }
    if (stage === 'boarding') return { pointer: null, title: 'Letting them in…', note: `To ${fare.to.name}`, choices: [] }
    const at = this.ours ? far(guide.left) : far(Math.hypot(fare.to.x - this.player.position.x, fare.to.z - this.player.position.z))
    const [pointer, title] = [guide.pointer, guide.words]
    if (stage === 'fetch') {
      return { pointer, title, note: `Pick up in ${fare.from.name} · ${at}`, choices: [{ label: 'Skip this one', key: 'X', pick: () => this.skip() }] }
    }
    return { pointer, title, note: `To ${fare.to.name} · ${at} · ${rupees(fare.pay)}${this.clock > fare.time ? ' · Running late' : ''}`, choices: [] }
  }

  private skip() {
    if (this.ours) this.guide.clear()
    this.await(1.5)
  }
}
