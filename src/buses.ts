/**
 * The Metrobus Red Line: articulated buses going round from Saddar to Pak Secretariat and back,
 * stopping at every station. They follow the mapped busway, traced by tools/build_route.py. All of
 * them are always on their way, however far off, so there is one every few minutes wherever you wait.
 * They can be ridden: src/line.ts sees to that.
 */
import RAPIER from '@dimforge/rapier3d-compat'
import * as THREE from 'three'
import type { Headlights } from './headlights.ts'
import type { MetroStation } from './metro.ts'
import { GROUPS, type Physics } from './physics.ts'
import { loadShapes, shiny, type Obstacle } from './traffic.ts'
import type { World } from './world.ts'

// Metres behind the nose, as in tools/build_bus.py.
const [AXLE_1, AXLE_2, JOINT, AXLE_3, LENGTH] = [2.9, 9.4, 11.6, 15.1, 18]
const HEAD = { x: 0.95, y: 0.75, z: -AXLE_2 - 0.02 }
const TAIL = { x: 1.05, y: 1, z: LENGTH - JOINT + 0.02 }
const [FRONT_END, TRAILER_START] = [10.9, 12.3]
const [TRACK, RADIUS] = [1.08, 0.48]
const FOLDS = 7

const HEADWAY = 150 // seconds between buses. The timetable says 2¼ to 3 minutes.
const FLEET = 68 // as many as there are
const PACE = 13 // metres a second
const [PULL, BRAKE, SWAY] = [0.9, 1.1, 1.1] // metres a second each second: speeding up, slowing, and in bends
const DWELL = 20 // seconds at a stop
const LAYOVER = 60 // and at each end of the line
const CLOSE_UP = 160 // metres within which the full model is drawn
const LEVELLED = 1200 // and within which the ground is worked out exactly
const SOLID = 60
const PATIENCE = 6 // seconds to wait for a taxi
const CROSSING = 45 // metres each side of where the lanes change over that are kept to one direction at a time

export interface BusRoute { length: number; points: [x: number, z: number][]; cross: [number, number]; stops: [name: string, along: number, way: number][] }
export interface BusStop {
  name: string
  at: number
  dwell: number
  /** 0 on the way to the Secretariat, and 1 to Saddar. */
  way: number
}

export interface Bus {
  /** Metres round the circuit of the front axle. */
  along: number
  speed: number
  /** The stop it is making for, or standing at. */
  stop: number
  standing: number // seconds left to wait there
  held: number // seconds spent behind a taxi
  spin: number
  steer: number
  /** Height of the road at each axle. */
  heights: [number, number, number]
  fresh: boolean
  yaw: number
  /** Whether the player is aboard, and looking out from the inside. */
  ridden: boolean
  inside: boolean
  position: THREE.Vector3
  front: THREE.Matrix4
  trailer: THREE.Matrix4
}

const { clamp, lerp } = THREE.MathUtils

export async function loadRoute(): Promise<BusRoute> {
  const answer = await fetch(`${import.meta.env.BASE_URL}routes/red-line.json`)
  if (!answer.ok) throw new Error('The Metrobus route is missing. Run "npm run route".')
  return await answer.json() as BusRoute
}

export class Buses {
  group = new THREE.Group()
  buses: Bus[] = []
  stops: BusStop[]
  /** Seconds to go all the way round. */
  lap: number
  private world: World
  private physics: Physics
  private length: number
  private step: number
  private x: Float64Array
  private z: Float64Array
  /** Height of the lanes at a modelled station, and how much that counts. */
  private deck: Float32Array
  private lift: Float32Array
  /** The most speed that still leaves room to slow for the next bend. */
  private limit: Float32Array
  /** Where the Secretariat is, beyond which buses are going to Saddar. */
  private half: number
  /** Where the two directions cross, as they keep right in Rawalpindi and left in Islamabad. */
  private cross: [number, number]
  /** Which points of the route are near each square of ground. */
  private near = new Map<number, number[]>()
  /** Seconds from setting out to each point of the route, and to each stop, with nothing in the way. */
  private reached: Float32Array
  private called: number[] = []
  private meshes: Record<string, THREE.InstancedMesh> = {}
  private bodies: { front: RAPIER.RigidBody; trailer: RAPIER.RigidBody; bus: Bus | null }[] = []

  static async load(world: World, physics: Physics, stations: MetroStation[], route: BusRoute): Promise<Buses> {
    return new Buses(world, physics, stations, await loadShapes('metro-bus'), route)
  }

  private constructor(world: World, physics: Physics, stations: MetroStation[], shapes: Map<string, THREE.BufferGeometry>, route: BusRoute) {
    this.world = world
    this.physics = physics
    const n = route.points.length
    this.length = route.length
    this.step = route.length / n
    this.cross = route.cross
    this.x = Float64Array.from(route.points, (p) => p[0])
    this.z = Float64Array.from(route.points, (p) => p[1])
    this.deck = new Float32Array(n)
    this.lift = new Float32Array(n)
    // The map is a metre or two out in places, so draw in alongside the platforms that are there to see.
    for (const station of stations) {
      for (let i = 0; i < n; i++) {
        const lane = station.lane(this.x[i], this.z[i])
        if (!lane) continue
        this.x[i] = lerp(this.x[i], lane.x, lane.pull)
        this.z[i] = lerp(this.z[i], lane.z, lane.pull)
        this.deck[i] = lane.y
        this.lift[i] = lane.lift
      }
    }
    // On a flyover they run between the carriageways.
    for (const flyover of world.flyovers) {
      for (let i = 0; i < n; i++) {
        if (!flyover.within(this.x[i], this.z[i])) continue
        const [right, along] = flyover.local(this.x[i], this.z[i])
        ;[this.x[i], this.z[i]] = flyover.at(right + flyover.shift(along), along)
      }
    }
    this.limit = this.limits()
    for (let i = 0; i < n; i++) {
      const squares = new Set([[-6, -6], [6, -6], [-6, 6], [6, 6]].map(([dx, dz]) => square(this.x[i] + dx, this.z[i] + dz)))
      for (const key of squares) this.near.set(key, [...(this.near.get(key) ?? []), i])
    }

    // Stand with the middle of the bus at the middle of the platform.
    this.stops = route.stops.map(([name, at, way]) => ({
      name, way, at: this.wrap(this.abreast(stations, at) + LENGTH / 2 - AXLE_1), dwell: name === 'Saddar' || name === 'Pak Secretariat' ? LAYOVER / 2 : DWELL,
    })).sort((a, b) => a.at - b.at)
    const ends = route.stops.filter(([name]) => name === 'Pak Secretariat').map(([, at]) => at)
    this.half = ends.reduce((sum, at) => sum + at, 0) / ends.length

    // Send one round alone, and set the rest out along its way, evenly in time.
    const scout = this.make()
    const log: [along: number, speed: number, stop: number, standing: number][] = []
    this.reached = new Float32Array(n)
    for (let gone = 0; gone < this.length;) {
      log.push([scout.along, scout.speed, scout.stop, scout.standing])
      const before = scout.along
      const waiting = scout.standing > 0
      this.advance(scout, Infinity, LOG)
      const time = log.length * LOG
      if (scout.standing > 0 && !waiting) this.called[scout.stop] = time
      for (let i = Math.ceil(gone / this.step); i * this.step < gone + this.wrap(scout.along - before) && i < n; i++) this.reached[i] = time
      gone += this.wrap(scout.along - before)
    }
    this.lap = log.length * LOG
    const count = Math.min(Math.round(this.lap / HEADWAY), FLEET)
    for (let i = 0; i < count; i++) {
      const bus = this.make()
      ;[bus.along, bus.speed, bus.stop, bus.standing] = log[Math.floor((i * log.length) / count)]
      this.buses.push(bus)
    }

    const [paint, glass, lit] = [shiny(false), shiny(true), new THREE.MeshBasicMaterial({ vertexColors: true })]
    const mesh = (name: string, most: number) => {
      const see = name.endsWith('glass')
      const made = new THREE.InstancedMesh(shapes.get(name)!, see ? glass : name.startsWith('sign') ? lit : paint, most)
      made.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      made.frustumCulled = false
      made.castShadow = !see && !name.startsWith('sign')
      made.receiveShadow = true
      made.count = 0
      this.meshes[name] = made
      this.group.add(made)
    }
    for (const part of ['front', 'trailer']) for (const kind of ['body', 'glass', 'far']) mesh(`${part}-${kind}`, count)
    mesh('sign-0', count)
    mesh('sign-1', count)
    mesh('wheel', count * 6)
    mesh('fold', count * FOLDS)

    // Something to bump into, for the few that are closest.
    for (let i = 0; i < 4; i++) {
      const body = (long: number, middle: number) => {
        const made = physics.sim.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased())
        physics.sim.createCollider(RAPIER.ColliderDesc.cuboid(1.27, 1.4, long / 2).setTranslation(0, 1.75, middle)
          .setCollisionGroups(GROUPS.solid).setFriction(0.2), made)
        made.setEnabled(false)
        return made
      }
      this.bodies.push({
        front: body(FRONT_END, FRONT_END / 2 - AXLE_2),
        trailer: body(LENGTH - FRONT_END, (LENGTH + FRONT_END) / 2 - JOINT), bus: null,
      })
    }
  }

  /** Where the middle of a modelled platform is, for a stop mapped somewhere along it. */
  private abreast(stations: MetroStation[], at: number): number {
    const far = (along: number, { x, z }: THREE.Vector3) => Math.hypot(this.sample(this.x, along) - x, this.sample(this.z, along) - z)
    const centre = stations.map(({ steps }) => steps.centre).find((it) => far(at, it) < 90)
    if (!centre) return at
    let best = at
    for (let along = at - 90; along <= at + 90; along++) if (far(along, centre) < far(best, centre)) best = along
    return best
  }

  private make(): Bus {
    return {
      along: 0, speed: 0, stop: 0, standing: 0, held: 0, spin: 0, steer: 0, heights: [0, 0, 0], fresh: true, yaw: 0, ridden: false, inside: false,
      position: new THREE.Vector3(), front: new THREE.Matrix4(), trailer: new THREE.Matrix4(),
    }
  }

  update(camera: THREE.Vector3, player: THREE.Vector3, people: Obstacle[], taxis: { position: THREE.Vector3; active: boolean }[], dt: number) {
    for (const [bus, gap] of this.spacing()) {
      let room = Math.min(gap - LENGTH - 3, this.crossing(bus))
      if (bus.position.distanceToSquared(player) < 400 * 400 && !bus.fresh) {
        room = Math.min(room, this.clear(bus, people))
        const behind = this.clear(bus, taxis.filter(({ active }) => active).map(({ position: { x, y, z } }) => ({ x, y, z, radius: 1 })))
        // A taxi may be waiting for the bus, so do not wait for ever.
        bus.held = behind < 6 && bus.speed < 0.5 ? bus.held + dt : behind < 25 ? bus.held : 0
        if (bus.held < PATIENCE) room = Math.min(room, behind)
      }
      this.advance(bus, room, this.early(bus, gap) ? 0 : dt)
      this.pose(bus, player, dt)
    }
    this.touch(player)
    this.draw(camera)
  }

  /** Let time go by on the line, all at once, until `done` or for a whole lap. */
  pass(done: () => boolean) {
    for (let time = 0; time < this.lap && !done(); time += LOG) {
      for (const [bus, gap] of this.spacing()) this.advance(bus, Math.min(gap - LENGTH - 3, this.crossing(bus)), this.early(bus, gap) ? 0 : LOG)
    }
    for (const bus of this.buses) {
      bus.fresh = true
      bus.held = 0
    }
  }

  /** Seconds until a bus gets to a stop, or 0 while it is standing there. */
  due(bus: Bus, stop: BusStop): number {
    const i = this.stops.indexOf(stop)
    if (bus.standing > 0 && bus.stop === i) return 0
    const time = bus.standing > 0 ? this.called[bus.stop] + this.stops[bus.stop].dwell - bus.standing : this.reached[Math.floor(bus.along / this.step) % this.reached.length]
    // One just pulling in may seem to be past it.
    const wait = this.called[i] - time
    return wait < -5 ? wait + this.lap : Math.max(wait, 1)
  }

  /** Metres until a bus gets to a stop. */
  left(bus: Bus, stop: BusStop): number {
    return this.wrap(stop.at - bus.along)
  }

  /** The next bus to come to a stop. */
  next(stop: BusStop): Bus {
    return this.buses.reduce((best, bus) => (this.due(bus, stop) < this.due(best, stop) ? bus : best))
  }

  /** Whether a point is within reach of the side of a bus. */
  beside(bus: Bus, at: THREE.Vector3, reach: number): boolean {
    for (const [half, from, to] of [[bus.front, -AXLE_2, JOINT - AXLE_2 + 0.5], [bus.trailer, 0, LENGTH - JOINT]] as const) {
      const { x, y, z } = SPOT.copy(at).applyMatrix4(BACK.copy(half).invert())
      if (Math.abs(x) < 1.275 + reach && z > from && z < to && Math.abs(y) < 3) return true
    }
    return false
  }

  /** The line on a map, from Saddar to the Secretariat. */
  get track(): [x: number, z: number][] {
    const out: [number, number][] = []
    for (let i = 0; i * this.step < this.half; i += 4) out.push([this.x[i], this.z[i]])
    return out
  }

  /** Each bus, and metres to the one in front. */
  private spacing(): [bus: Bus, gap: number][] {
    const order = [...this.buses].sort((a, b) => a.along - b.along)
    return order.map((bus, i) => [bus, this.wrap(order[(i + 1) % order.length].along - bus.along) || this.length])
  }

  /** Whether one that has caught up with the next should wait for it to get ahead again. */
  private early(bus: Bus, gap: number): boolean {
    return bus.standing > 0 && bus.standing < 2 && gap < (this.length / this.buses.length) * 0.3
  }

  /** Whether a bus going by would pass over a point, for keeping trees and lamps off the lanes. */
  passes(x: number, z: number): boolean {
    for (const i of this.near.get(square(x, z)) ?? []) {
      const j = (i + 1) % this.x.length
      const [dx, dz] = [this.x[j] - this.x[i], this.z[j] - this.z[i]]
      const t = clamp(((x - this.x[i]) * dx + (z - this.z[i]) * dz) / (dx * dx + dz * dz), 0, 1)
      if (Math.hypot(x - this.x[i] - dx * t, z - this.z[i] - dz * t) < 1.6) return true
    }
    return false
  }

  /** Circles that cover the buses near the player, for taxis to stop at. */
  inTheWay(player: THREE.Vector3): Obstacle[] {
    const out: Obstacle[] = []
    for (const bus of this.buses) {
      if (bus.position.distanceToSquared(player) > 1100 * 1100) continue
      for (let d = 1.3; d < LENGTH; d += 2.5) {
        const at = SPOT.set(0, 0, d - (d < JOINT ? AXLE_2 : JOINT)).applyMatrix4(d < JOINT ? bus.front : bus.trailer)
        out.push({ x: at.x, y: at.y, z: at.z, radius: 1.3 })
      }
    }
    return out
  }

  /** Whole metres round the circuit, however far that has gone. */
  private wrap(along: number): number {
    return ((along % this.length) + this.length) % this.length
  }

  private sample(from: ArrayLike<number>, along: number): number {
    const u = this.wrap(along) / this.step
    const i = Math.floor(u) % from.length
    return lerp(from[i], from[(i + 1) % from.length], u - Math.floor(u))
  }

  private limits(): Float32Array {
    const { x, z, step } = this
    const n = x.length
    const out = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const [a, b] = [(i - 2 + n) % n, (i + 2) % n]
      const [ux, uz, vx, vz] = [x[i] - x[a], z[i] - z[a], x[b] - x[i], z[b] - z[i]]
      const turn = Math.abs(Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz)) / (2 * step)
      out[i] = clamp(Math.sqrt(SWAY / Math.max(turn, 1e-5)), 3, PACE)
    }
    for (let k = 2 * n; k > 0; k--) { // twice round, as it has no beginning
      const i = k % n
      out[i] = Math.min(out[i], Math.sqrt(out[(i + 1) % n] ** 2 + 2 * BRAKE * step))
    }
    return out
  }

  /** Drive on, with `room` metres clear in front. */
  private advance(bus: Bus, room: number, dt: number) {
    if (bus.standing > 0) {
      bus.standing -= dt
      if (bus.standing > 0) return
      bus.stop = (bus.stop + 1) % this.stops.length
    }
    const stop = this.stops[bus.stop]
    const left = this.wrap(stop.at - bus.along)
    const want = Math.min(this.sample(this.limit, bus.along), Math.sqrt(2 * BRAKE * left), Math.sqrt(2 * BRAKE * Math.max(room - 2, 0)))
    bus.speed += clamp(want - bus.speed, -5 * dt, PULL * dt)
    const move = Math.min(Math.max(bus.speed, left < 1 && room > 3 ? 0.3 : 0) * dt, left)
    bus.along = this.wrap(bus.along + move)
    bus.spin -= move / RADIUS
    if (left - move < 0.05) {
      bus.speed = 0
      bus.standing = stop.dwell
    }
  }

  /** Metres to where the lanes cross, if a bus going the other way is there. */
  private crossing(bus: Bus): number {
    const way = this.wrap(bus.along) < this.half ? 0 : 1
    const left = this.cross[way] - CROSSING - bus.along
    if (left < 0 || left > 200) return Infinity
    const there = this.cross[1 - way]
    return this.buses.some(({ along }) => along > there - CROSSING && along < there + CROSSING + LENGTH) ? left : Infinity
  }

  /** Clear metres in front of the bumper. */
  private clear(bus: Bus, things: Obstacle[]): number {
    let room = Infinity
    BACK.copy(bus.front).invert()
    for (const { x, y, z, radius } of things) {
      const at = SPOT.set(x, y, z).applyMatrix4(BACK)
      const ahead = -at.z - AXLE_2 - radius
      if (ahead > 45 || at.z > -AXLE_2 + 1 || Math.abs(at.y) > 3.5) continue
      if (Math.abs(at.x) < 1.35 + radius) room = Math.min(room, Math.max(ahead, 0))
    }
    return room
  }

  /** Height of the road some way round. */
  private height(along: number, x: number, z: number, exact: boolean): number {
    const street = exact ? this.world.ground(x, z) : this.world.deck(x, z) ?? this.world.bed(x, z)
    const lift = this.sample(this.lift, along)
    if (!lift) return street
    // Next to where the lift ends there is no height to mix in, so take the nearer point's.
    const u = this.wrap(along) / this.step
    const [i, j] = [Math.floor(u) % this.deck.length, (Math.floor(u) + 1) % this.deck.length]
    const deck = !this.deck[i] ? this.deck[j] : !this.deck[j] ? this.deck[i] : lerp(this.deck[i], this.deck[j], u - Math.floor(u))
    return lerp(street, Math.max(street, deck), lift)
  }

  /** Put the axles on the road, and both halves on the axles. */
  private pose(bus: Bus, player: THREE.Vector3, dt: number) {
    const exact = !bus.fresh && bus.position.distanceToSquared(player) < LEVELLED * LEVELLED
    const ease = bus.fresh ? 1 : 1 - Math.exp(-dt * 12)
    const axles = [AXLE_1, AXLE_2, AXLE_3].map((d, i) => {
      const along = bus.along + AXLE_1 - d
      const [x, z] = [this.sample(this.x, along), this.sample(this.z, along)]
      bus.heights[i] += (this.height(along, x, z, exact) - bus.heights[i]) * ease
      return AXLES[i].set(x, bus.heights[i], z)
    })
    bus.fresh = false
    stand(bus.front, axles[1], WAY.subVectors(axles[0], axles[1]))
    const joint = SPOT.set(0, 0, JOINT - AXLE_2).applyMatrix4(bus.front)
    stand(bus.trailer, joint, WAY.subVectors(joint, axles[2]))
    bus.position.copy(axles[1])
    bus.yaw = Math.atan2(axles[1].x - axles[0].x, axles[1].z - axles[0].z)
    const [ax, az] = [this.sample(this.x, bus.along + 2) - this.sample(this.x, bus.along - 2), this.sample(this.z, bus.along + 2) - this.sample(this.z, bus.along - 2)]
    const [bx, bz] = [axles[0].x - axles[1].x, axles[0].z - axles[1].z]
    bus.steer += (Math.atan2(bz * ax - bx * az, ax * bx + az * bz) - bus.steer) * (1 - Math.exp(-dt * 6))
  }

  /** Move the solid shapes to the closest buses. */
  private touch(player: THREE.Vector3) {
    const near = this.buses
      .filter(({ position }) => position.distanceToSquared(player) < SOLID * SOLID)
      .sort((a, b) => a.position.distanceToSquared(player) - b.position.distanceToSquared(player))
      .slice(0, this.bodies.length)
    for (const slot of this.bodies) if (slot.bus && !near.includes(slot.bus)) slot.bus = null
    const added = near.filter((bus) => !this.bodies.some((slot) => slot.bus === bus))
    for (const slot of this.bodies) {
      const fresh = !slot.bus && added.length > 0
      if (fresh) slot.bus = added.pop()!
      const { bus } = slot
      for (const part of ['front', 'trailer'] as const) {
        const body = slot[part]
        if (body.isEnabled() !== !!bus) body.setEnabled(!!bus)
        if (!bus) continue
        bus[part].decompose(SPOT, TURN, SIZE)
        const at = this.physics.toLocal(SPOT)
        if (fresh) {
          body.setTranslation(at, false)
          body.setRotation(TURN, false)
        }
        body.setNextKinematicTranslation(at)
        body.setNextKinematicRotation(TURN)
      }
    }
  }

  light(lights: Headlights, camera: THREE.Vector3) {
    for (const { front, trailer } of this.buses) lights.add(front, HEAD, trailer, TAIL, camera)
  }

  private draw(camera: THREE.Vector3) {
    const used: Record<string, number> = {}
    const put = (name: string, matrix: THREE.Matrix4) => {
      used[name] ??= 0
      this.meshes[name].setMatrixAt(used[name]++, matrix)
    }
    for (const bus of this.buses) {
      const { front, trailer } = bus
      if (bus.position.distanceTo(camera) > CLOSE_UP) {
        put('front-far', front)
        put('trailer-far', trailer)
        continue
      }
      // The glass is left out for someone inside, so as not to look through it twice.
      for (const kind of bus.inside ? ['body'] : ['body', 'glass']) {
        put(`front-${kind}`, front)
        put(`trailer-${kind}`, trailer)
      }
      put(this.wrap(bus.along) < this.half ? 'sign-0' : 'sign-1', front)
      for (const [half, z] of [[front, AXLE_1 - AXLE_2], [front, 0], [trailer, AXLE_3 - JOINT]] as const) {
        for (const side of [-1, 1]) {
          // The hub faces outwards, so on the left the wheel is turned about and rolls the other way.
          EULER.set(side * bus.spin, (z < 0 ? bus.steer : 0) + (side < 0 ? Math.PI : 0), 0, 'YXZ')
          PART.compose(SPOT.set(side * TRACK, RADIUS, z), TURN.setFromEuler(EULER), ONE)
          put('wheel', PART.premultiply(half))
        }
      }
      // The bellows bend evenly from one half to the other, by way of the joint.
      const from = ENDS[0].set(0, 0, FRONT_END - AXLE_2).applyMatrix4(front)
      const via = ENDS[1].setFromMatrixPosition(trailer)
      const to = ENDS[2].set(0, 0, TRAILER_START - JOINT).applyMatrix4(trailer)
      const [a, b] = [TURN.setFromRotationMatrix(front), OTHER.setFromRotationMatrix(trailer)]
      for (let k = 0; k < FOLDS; k++) {
        const t = (k + 0.5) / FOLDS
        SPOT.copy(from).multiplyScalar((1 - t) ** 2).addScaledVector(via, 2 * t * (1 - t)).addScaledVector(to, t * t)
        put('fold', PART.compose(SPOT, BETWEEN.slerpQuaternions(a, b, t), ONE))
      }
    }
    for (const [name, mesh] of Object.entries(this.meshes)) {
      mesh.count = used[name] ?? 0
      mesh.visible = mesh.count > 0
      mesh.instanceMatrix.needsUpdate = true
    }
  }
}

const LOG = 0.25 // seconds
const square = (x: number, z: number) => Math.floor(x / 16) * 65536 + Math.floor(z / 16)
const [SPOT, WAY, RIGHT, UP, SIZE] = Array.from({ length: 5 }, () => new THREE.Vector3())
const AXLES = Array.from({ length: 3 }, () => new THREE.Vector3())
const ENDS = Array.from({ length: 3 }, () => new THREE.Vector3())
const [TURN, OTHER, BETWEEN] = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()]
const [PART, BACK, EULER, ONE] = [new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Euler(), new THREE.Vector3(1, 1, 1)]

/** Upright at a point, with -z facing along `way`. */
function stand(out: THREE.Matrix4, at: THREE.Vector3, way: THREE.Vector3) {
  way.normalize().negate()
  RIGHT.crossVectors(THREE.Object3D.DEFAULT_UP, way).normalize()
  UP.crossVectors(way, RIGHT)
  out.makeBasis(RIGHT, UP, way).setPosition(at)
}
