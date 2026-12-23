/** People out and about near the player: along the pavements, and around the landmarks. */
import RAPIER from '@dimforge/rapier3d-compat'
import * as THREE from 'three'
import { Crowd, type Figure } from './crowd.ts'
import type { Dressing } from './dressing.ts'
import type { Landmark } from './landmark.ts'
import { GROUPS, type Physics } from './physics.ts'
import type { Grounds } from './scenery.ts'
import type { City, Segment } from './tiles.ts'
import { type Who } from './talk.ts'
import type { Obstacle } from './traffic.ts'
import type { World } from './world.ts'

const FURTHEST = 170 // metres from the player that someone may appear
const GONE = 215
const HIDDEN = 95 // far enough off to appear in plain view
const CEILING = 320 // too high up to see them
const PAUSE = 14 // seconds before trying again for someone who chose to stay at home
const BUSWAY = 7 // metres wide, as in src/traffic.ts
const APART = 0.62 // metres between two people who are not together
const HILLS = 660 // metres above the sea, where roads have shoulders and no pavement

/** A side of a stretch of road, walked one way. */
interface Leg { segment: Segment; way: number; side: number; out: number; length: number }
/** Somewhere to stand at a landmark, and the ways on from it. */
interface Stop { at: THREE.Vector3; ways: Way[] }
interface Way { to: Stop; length: number; heights: number[] }

interface Place {
  mark: Landmark
  kind: 'mosque' | 'monument' | 'centaurus' | 'metro' | 'campus'
  /** Metres right and forward of its middle, and how far up to look down from. */
  area: [number, number, number, number]
  above: number
  /** How far below its middle people still go. */
  below: number
  most: number
  /** How likely someone is to stop at each place they come to, and for how many seconds. */
  linger: number
  wait: number
  stops: Stop[]
  /** Pairs of stops still to be tried. */
  tries: [Stop, Stop][] | null
}

interface Person extends Figure {
  active: boolean
  /** Seconds until an empty place is tried again. */
  rest: number
  pace: number
  speed: number
  leg: Leg | null
  along: number
  /** Metres to the left of the line they would walk, now and wanted, to get round things. */
  aside: number
  dodge: number | null
  /** How far out from the line they like to keep, where there is room. */
  drift: number
  /** Whoever they are walking with, and follow. */
  friend: Person | null
  /** Seconds left to stand still, and which way to face meanwhile. */
  standing: number
  facing: number
  /** Seconds spent waiting to cross. */
  waiting: number
  onRoad: boolean
  blocked: boolean
  /** Seconds left of jumping out of the way, and the way they jump. */
  fleeing: number
  away: THREE.Vector2
  place: Place | null
  stop: Stop | null
  route: Way | null
  tick: number
  /** Who they sound like when spoken to. */
  role: Who
  talking: boolean
}

/** Someone the player can walk up to. */
export interface Folk {
  active: boolean
  talking: boolean
  fleeing: number
  role: Who
  position: THREE.Vector3
}

/** Something on wheels to look out for. */
export interface Vehicle { position: THREE.Vector3; yaw: number; speed: number; wide: number; long: number }

const { clamp, smoothstep } = THREE.MathUtils
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle))
const chance = (share: number) => Math.random() < share
const between = (low: number, high: number) => low + Math.random() * (high - low)

export class Pedestrians {
  group: THREE.Group
  people: Person[] = []
  /** Cars standing still, to walk round. */
  private parked: Vehicle[] = []
  private crowd: Crowd
  private world: World
  private city: City
  private physics: Physics
  private dressing: Dressing
  private grounds: Grounds
  private places: Place[]
  private bodies: { body: RAPIER.RigidBody; person: Person | null }[] = []
  private usable = new WeakMap<Segment, Map<number, boolean>>()
  private was = new THREE.Vector3(Infinity, 0, 0)
  private settling = 0
  private frame = 0

  static async load(world: World, city: City, physics: Physics, dressing: Dressing, grounds: Grounds,
    marks: { mosque: Landmark; monument: Landmark; centaurus: Landmark; campus: Landmark; stations: (Landmark & { platform: [number, number] })[] }): Promise<Pedestrians> {
    const most = matchMedia('(pointer: coarse)').matches ? 50 : 220
    return new Pedestrians(world, city, physics, dressing, grounds, await Crowd.load(most), most, marks)
  }

  private constructor(world: World, city: City, physics: Physics, dressing: Dressing, grounds: Grounds, crowd: Crowd, most: number,
    { mosque, monument, centaurus, stations, campus }: Parameters<typeof Pedestrians.load>[5]) {
    this.world = world
    this.city = city
    this.physics = physics
    this.dressing = dressing
    this.grounds = grounds
    this.crowd = crowd
    this.group = crowd.group
    const place = (mark: Landmark, kind: Place['kind'], area: Place['area'], above: number, below: number, share: number, linger: number, wait: number): Place =>
      ({ mark, kind, area, above, below, most: Math.round(most * share), linger, wait, stops: [], tries: null })
    this.places = [
      place(mosque, 'mosque', [-84, 82, -68, 214], 2.4, 2.6, 0.26, 0.4, 16),
      place(monument, 'monument', [-30, 30, -36, 104], 3, 6.6, 0.14, 0.45, 18),
      place(centaurus, 'centaurus', [-96, 94, 41, 51], 3, 4, 0.16, 0.35, 12),
      place(campus, 'campus', [-150, -40, -75, 0], 3, 6, 0.24, 0.35, 14),
      ...stations.map((it) => place(it, 'metro', [it.platform[0], it.platform[1], -3.2, 3.2], 2.6, 1, 0.12, 0.85, 45)),
    ]
    for (let i = 0; i < most; i++) {
      this.people.push({
        ...crowd.dress(i), active: false, rest: 0, pace: 1.2, speed: 0, leg: null, along: 0, aside: 0, dodge: null, drift: 0, friend: null, standing: 0, facing: 0,
        waiting: 0, onRoad: false, blocked: false, fleeing: 0, away: new THREE.Vector2(), place: null, stop: null, route: null, tick: i % 12,
        role: 'anyone', talking: false,
      })
    }
    // Something to bump into, for the few that are closest.
    for (let i = 0; i < 8; i++) {
      const body = physics.sim.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased())
      physics.sim.createCollider(RAPIER.ColliderDesc.capsule(0.62, 0.22).setTranslation(0, 0.86, 0).setCollisionGroups(GROUPS.person), body)
      body.setEnabled(false)
      this.bodies.push({ body, person: null })
    }
  }

  /** `hour` is the time of day in Islamabad, and `rain` how hard it falls, 0 to 1. `cars` includes the player's, last, if they are driving. */
  update(camera: THREE.Camera, player: THREE.Vector3, onFoot: boolean, cars: Vehicle[], driving: Vehicle | null, hour: number, rain: number, dt: number) {
    const height = camera.position.y - this.world.bed(camera.position.x, camera.position.z)
    this.group.visible = height < CEILING
    if (!this.group.visible) {
      for (const it of this.people) this.leave(it, 0)
      this.touch(player)
      return
    }
    // After a jump, or on arriving, people may appear anywhere.
    if (this.was.distanceTo(player) > 150) this.settling = 1.5
    this.was.copy(player)
    this.settling -= dt
    this.frame++
    const out = busyness(hour) * (1 - 0.6 * smoothstep(rain, 0.02, 0.6))
    this.survey(player)
    let spare = this.settling > 0 ? 12 : 3
    for (const it of this.people) {
      if (it.active) {
        if (Math.hypot(it.position.x - player.x, it.position.z - player.z) > GONE) this.leave(it, 0)
      } else if ((it.rest -= dt * (this.settling > 0 ? 40 : 1)) <= 0 && spare > 0) {
        spare--
        if (!this.arrive(it, camera, player, out)) it.rest = between(0.3, 1.5)
      }
    }
    this.parked = cars.filter(({ speed }) => Math.abs(speed) < 0.3)
    for (const it of this.people) if (it.active) this.move(it, player, onFoot, cars, driving, rain, dt)
    this.touch(player)
    this.crowd.draw(this.out(), camera)
  }

  private *out() {
    for (const it of this.people) if (it.active) yield it
  }

  /** Those in the road, whom drivers must not run into. */
  inTheWay(): Obstacle[] {
    return this.people.filter((it) => it.active && it.onRoad)
      .map(({ position: { x, y, z } }) => ({ x, y, z, radius: 0.4 }))
  }

  /** The closest person near enough to talk to. */
  near(player: THREE.Vector3, reach = 3.4): Person | null {
    let best: Person | null = null
    let nearest = reach
    for (const it of this.people) {
      if (!it.active || it.fleeing > 0) continue
      const away = Math.hypot(it.position.x - player.x, it.position.z - player.z)
      if (away < nearest && Math.abs(it.position.y - player.y) < 2.2) [best, nearest] = [it, away]
    }
    return best
  }

  /** Keep them standing and looking at the player. */
  hold(it: Folk, player: THREE.Vector3) {
    const person = it as Person
    if (!person.active) return
    person.talking = true
    person.standing = 1
    person.speed = 0
    person.facing = Math.atan2(person.position.x - player.x, person.position.z - player.z)
    if (person.friend?.active) {
      person.friend.standing = Math.max(person.friend.standing, 1)
      person.friend.facing = Math.atan2(person.friend.position.x - player.x, person.friend.position.z - player.z)
    }
  }

  /** Let them go on their way. */
  release(it: Folk | null) {
    if (!it) return
    const person = it as Person
    person.talking = false
    if (person.friend) person.friend.standing = Math.min(person.friend.standing, 1.2)
    person.standing = Math.min(person.standing, 1.2)
  }

  private leave(it: Person, rest: number) {
    it.active = false
    it.rest = rest
    it.talking = false
    it.friend = it.leg = it.place = it.stop = it.route = null
    it.onRoad = false
  }

  // --- coming and going --------------------------------------------------------------------

  private arrive(it: Person, camera: THREE.Camera, player: THREE.Vector3, out: number): boolean {
    const hidden = (x: number, z: number) => {
      if (this.settling > 0) return true
      const [dx, dz] = [x - camera.position.x, z - camera.position.z]
      const away = Math.hypot(dx, dz)
      camera.getWorldDirection(LOOK)
      return away > HIDDEN || (away > 22 && dx * LOOK.x + dz * LOOK.z < 0)
    }
    for (const place of this.places) {
      if (!place.stops.length || place.tries?.length || place.mark.group.position.distanceTo(player) > FURTHEST) continue
      if (this.people.filter((other) => other.active && other.place === place).length >= place.most * Math.max(out, 0.12)) continue
      const stop = place.stops[Math.floor(Math.random() * place.stops.length)]
      if (!hidden(stop.at.x, stop.at.z) || this.crowded(stop.at.x, stop.at.z, 1)) return false
      this.begin(it, stop.at)
      it.place = place
      it.stop = stop
      it.role = this.roleOf(it)
      if (chance(place.linger)) this.stand(it, place)
      return true
    }

    const angle = Math.random() * Math.PI * 2
    const reach = FURTHEST * Math.random() ** 0.8 // thicker close by
    const [x, z] = [player.x + Math.sin(angle) * reach, player.z + Math.cos(angle) * reach]
    const near = this.city.segmentsNear(x, z).filter(walkable)
    if (!near.length) return false
    const segment = near[Math.floor(Math.random() * near.length)]
    const length = Math.hypot(segment.bx - segment.ax, segment.bz - segment.az)
    const leg = this.legOf(segment, chance(0.5) ? 1 : -1, chance(0.5) ? 1 : -1, length)
    const along = Math.random() * length
    const at = this.spot(leg, along, 0)
    const away = Math.hypot(at.x - player.x, at.z - player.z)
    if (length < 4 || away > FURTHEST || !hidden(at.x, at.z)) return false
    if (!chance(this.demand(segment, at.x, at.z) * out)) {
      it.rest = PAUSE * between(0.6, 1.4)
      return true
    }
    if (!this.clear(segment, leg.side) || this.crowded(at.x, at.z, 1.2) || this.dressing.blocked(at.x, at.z, 0.35)) return false
    this.begin(it, POINT.set(at.x, this.world.ground(at.x, at.z), at.z))
    it.leg = leg
    it.along = along
    it.drift = this.drift(leg)
    it.yaw = heading(leg)
    it.role = this.roleOf(it)
    // Some go about in twos, and some have stopped to talk.
    const other = chance(0.34) ? this.people.find((p) => !p.active && p !== it) : undefined
    if (other) {
      const [rx, rz] = [Math.cos(it.yaw), -Math.sin(it.yaw)]
      const side = chance(0.5) ? 0.68 : -0.68
      this.begin(other, POINT.set(at.x + rx * side, it.position.y, at.z + rz * side))
      other.yaw = it.yaw
      other.friend = it
      other.pace = it.pace
      other.role = this.roleOf(other)
      if (chance(0.3)) {
        it.standing = other.standing = between(15, 70)
        it.facing = Math.atan2(it.position.x - other.position.x, it.position.z - other.position.z)
        other.facing = wrap(it.facing + Math.PI)
        it.yaw = it.facing
        other.yaw = other.facing
      }
    }
    return true
  }

  private begin(it: Person, at: THREE.Vector3) {
    Object.assign(it, {
      active: true, pace: between(1.05, 1.55), speed: 0, leg: null, along: 0, aside: 0, dodge: null, drift: 0, friend: null, standing: 0,
      waiting: 0, onRoad: false, blocked: false, fleeing: 0, place: null, stop: null, route: null, talking: false, role: 'anyone',
    })
    it.position.copy(at)
    it.yaw = it.facing = Math.random() * Math.PI * 2
  }

  /** How likely anyone is to be about on a stretch of road, on an ordinary afternoon. */
  private demand(segment: Segment, x: number, z: number): number {
    const tile = this.city.tileAt(x, z)
    if (tile?.commercial(x, z)) return 1
    for (const { mark } of this.places) if (Math.hypot(mark.group.position.x - x, mark.group.position.z - z) < 190) return 0.75
    if (this.world.bed(x, z) > HILLS) return segment.kind === 3 ? 0.16 : 0.05
    if (!this.city.built(x, z, 28)) return segment.kind === 3 ? 0.22 : 0.07
    return segment.kind === 3 ? 0.4 : segment.kind === 2 ? 0.34 : 0.28
  }

  private crowded(x: number, z: number, apart: number): boolean {
    return this.people.some((it) => it.active && Math.hypot(it.position.x - x, it.position.z - z) < apart)
  }

  // --- the pavements -------------------------------------------------------------------------

  private legOf(segment: Segment, way: number, side: number, length: number): Leg {
    const { kind, width } = segment
    const hilly = this.world.bed(segment.ax, segment.az) > HILLS
    // On the paving beside a big road, the verge of a street, or the edge of a lane too small for one.
    const out = kind === 3 ? Math.min(width * 0.22, 0.8) : width < 5 ? width / 2 - 0.35
      : width / 2 + (hilly ? 0.8 : kind === 0 ? 5.9 : kind === 1 ? 1.15 : 1.05)
    return { segment, way, side, out, length }
  }

  /** Among the shops people spread out over the paving. */
  private drift({ segment: { ax, az, bx, bz } }: Leg): number {
    return this.city.tileAt(ax, az)?.commercial((ax + bx) / 2, (az + bz) / 2) ? Math.random() ** 1.5 * 3.2 : Math.random() * 0.4
  }

  /** A point some way along, and `left` metres to the left of the usual line. */
  private spot({ segment: { ax, az, bx, bz }, way, side, out, length }: Leg, along: number, left: number) {
    const [ux, uz] = [(bx - ax) / length, (bz - az) / length]
    const t = way > 0 ? along : length - along
    const off = side * out - left * way
    return { x: ax + ux * t - uz * off, z: az + uz * t + ux * off }
  }

  /** Whether one side of a stretch can be walked: no building, water or other road in the way. */
  private clear(segment: Segment, side: number): boolean {
    let known = this.usable.get(segment)
    if (!known) this.usable.set(segment, (known = new Map()))
    let open = known.get(side)
    if (open === undefined) {
      const length = Math.hypot(segment.bx - segment.ax, segment.bz - segment.az)
      const leg = this.legOf(segment, 1, side, length)
      const steps = Math.max(1, Math.ceil(length / 7))
      open = true
      for (let i = 0; i <= steps && open; i++) {
        const at = this.spot(leg, (length * i) / steps, 0)
        // Near its ends it meets other roads, as it should.
        const middle = (length * Math.min(i, steps - i)) / steps > 14
        // Nobody walks down through an underpass.
        open = this.world.ground(at.x, at.z, -Infinity) > this.world.bed(at.x, at.z) - 1.2 && !this.grounds.contains(at.x, at.z) && !this.city.built(at.x, at.z, 0.3) && !this.city.wet(at.x, at.z)
          && !(middle && segment.kind < 3 && segment.width >= 5 && this.city.carriageway(at.x, at.z, 2))
      }
      known.set(side, open)
    }
    return open
  }

  /** Choose where to go from the end of a leg. Going straight on is likeliest, and crossing a big road is rare. */
  private onward(it: Person): boolean {
    const { segment, way } = it.leg!
    const [x, z] = way > 0 ? [segment.bx, segment.bz] : [segment.ax, segment.az]
    const facing = heading(it.leg!)
    const choices: { leg: Leg; from: number; weight: number }[] = []
    for (const next of this.city.segmentsNear(x, z)) {
      if (!walkable(next)) continue
      const length = Math.hypot(next.bx - next.ax, next.bz - next.az)
      const t = clamp(((x - next.ax) * (next.bx - next.ax) + (z - next.az) * (next.bz - next.az)) / (length * length || 1), 0, 1)
      if (length < 1 || Math.hypot(next.ax + (next.bx - next.ax) * t - x, next.az + (next.bz - next.az) * t - z) > 1.2) continue
      for (const to of [1, -1]) {
        for (const side of [1, -1]) {
          const leg = this.legOf(next, to, side, length)
          let from = (to > 0 ? t : 1 - t) * length
          if (length - from < 0.8 || (next === segment && to === way)) continue
          const turn = Math.abs(wrap(heading(leg) - facing))
          // Join a road from the side a little way along it, clear of the one being left.
          if (turn > 0.6 && next !== segment) from = Math.min(from + it.leg!.out, length - 0.5)
          const at = this.spot(leg, from, 0)
          const far = Math.hypot(at.x - it.position.x, at.z - it.position.z)
          if (far > 45 || !this.clear(next, side)) continue
          let crossing = 1
          for (const share of [0.25, 0.5, 0.75]) {
            const [mx, mz] = [it.position.x + (at.x - it.position.x) * share, it.position.z + (at.z - it.position.z) * share]
            for (const s of far > 3 ? this.city.segmentsNear(mx, mz) : []) {
              if (s.kind < 3 && s.width >= 5 && away(s, mx, mz) < s.width / 2) crossing = Math.min(crossing, s.kind === 2 ? 0.45 : 0.04)
            }
          }
          choices.push({ leg, from, weight: crossing * Math.exp(-far / 9 - turn * 0.8) * (next === segment ? 0.02 : 1) + 1e-6 })
        }
      }
    }
    let pick = Math.random() * choices.reduce((sum, { weight }) => sum + weight, 0)
    const chosen = choices.find(({ weight }) => (pick -= weight) <= 0)
    if (!chosen) return false
    // The same spot, as seen from the new line.
    if (chosen.leg.side * chosen.leg.way !== it.leg!.side * way) it.aside = -it.aside
    it.leg = chosen.leg
    it.along = chosen.from
    it.drift = this.drift(it.leg)
    return true
  }

  // --- landmarks ----------------------------------------------------------------------------------

  /** Find where people can walk at the landmarks nearby, a little each frame. */
  private survey(player: THREE.Vector3) {
    for (const place of this.places) {
      const { mark, area: [left, right, back, front], stops } = place
      if (mark.group.position.distanceTo(player) > 420) continue
      if (!place.tries) {
        const middle = mark.group.position.y
        const wanted = clamp(((right - left) * (front - back)) / 90, 26, 110)
        for (let i = 0; i < 900 && stops.length < wanted; i++) {
          const at = mark.place(between(left, right), between(back, front), 0)
          if (!mark.contains(at.x, at.z) || stops.some((it) => Math.hypot(it.at.x - at.x, it.at.z - at.z) < 2.2)) continue
          const y = this.floor(at.x, at.z, middle + place.above, 22)
          if (y === null || y < middle - place.below || !this.roomy(at.x, y, at.z)) continue
          stops.push({ at: new THREE.Vector3(at.x, y, at.z), ways: [] })
        }
        place.tries = stops.flatMap((a, i) => stops.slice(i + 1).map((b): [Stop, Stop] => [a, b]).filter(([, b]) => a.at.distanceTo(b.at) < 24))
      }
      for (let i = 0; i < 6 && place.tries.length; i++) {
        const [a, b] = place.tries.pop()!
        const heights = a.ways.length > 5 && b.ways.length > 5 ? null : this.path(a.at, b.at)
        if (heights) {
          const length = Math.hypot(b.at.x - a.at.x, b.at.z - a.at.z)
          a.ways.push({ to: b, length, heights })
          b.ways.push({ to: a, length, heights: [...heights].reverse() })
        }
        if (!place.tries.length) place.stops = connected(stops)
      }
      return
    }
  }

  private floor(x: number, z: number, from: number, reach: number): number | null {
    const hit = this.physics.ray(new THREE.Vector3(x, from, z), DOWN, reach)
    return hit && hit.distance > 0.05 && hit.normal.y > 0.85 ? from - hit.distance : null
  }

  private roomy(x: number, y: number, z: number): boolean {
    return [0, 1, 2, 3, 4, 5].every((i) => !this.physics.ray(new THREE.Vector3(x, y + 1, z), new THREE.Vector3(Math.sin(i * 1.047), 0, Math.cos(i * 1.047)), 0.7))
  }

  /** The height of the floor each half metre from one place to another, or null if there is no walking it. */
  private path(a: THREE.Vector3, b: THREE.Vector3): number[] | null {
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.5))
    const heights = [a.y]
    const ahead = new THREE.Vector3(b.x - a.x, 0, b.z - a.z).normalize()
    for (let i = 1; i <= steps; i++) {
      const [x, z] = [a.x + ((b.x - a.x) * i) / steps, a.z + ((b.z - a.z) * i) / steps]
      const last = heights[i - 1]
      const y = this.floor(x, z, last + 0.9, 1.6)
      if (y === null || Math.abs(y - last) > 0.42) return null
      for (const side of [-0.3, 0.3]) {
        if (this.physics.ray(new THREE.Vector3(x - ahead.x * 0.5 - ahead.z * side, Math.max(y, last) + 0.75, z - ahead.z * 0.5 + ahead.x * side), ahead, 0.55)) return null
      }
      heights.push(y)
    }
    return Math.abs(heights[steps] - b.y) < 0.4 ? heights : null
  }

  private stand(it: Person, { wait }: Place) {
    it.standing = between(0.3, 1.7) * wait
    it.facing = Math.random() * Math.PI * 2
  }

  /** Who they sound like, from where they are and how they are dressed. */
  private roleOf(it: Person): Who {
    const woman = it.outfit.startsWith('woman')
    const { x, z } = it.position
    if (it.place?.kind === 'metro') return chance(0.72) ? 'metro' : woman ? 'anyone' : 'student'
    if (it.place?.kind === 'mosque' || it.place?.kind === 'monument') return chance(0.28) ? 'visitor' : 'anyone'
    if (it.place?.kind === 'campus') return chance(0.85) ? 'student' : 'anyone'
    if (it.place?.kind === 'centaurus') return chance(0.34) ? 'shop' : chance(0.4) ? 'student' : 'anyone'
    if (this.world.ground(x, z) > 680) return chance(0.62) ? 'hiker' : 'visitor'
    if (this.city.tileAt(x, z)?.commercial(x, z)) {
      const roll = Math.random()
      if (roll < 0.18) return 'shop'
      if (roll < 0.32) return 'chai'
      if (roll < 0.48) return woman ? 'anyone' : 'office'
      if (roll < 0.62) return 'student'
    }
    if (woman) return chance(0.38) ? 'auntie' : chance(0.12) ? 'visitor' : 'anyone'
    if (/shirt|tshirt|kurta/.test(it.outfit)) {
      if (chance(0.28)) return 'student'
      if (chance(0.22)) return 'office'
    }
    if (/waistcoat|shawl/.test(it.outfit) && chance(0.45)) return 'uncle'
    if (chance(0.08)) return 'taxi'
    if (chance(0.08)) return 'driver'
    if (chance(0.1)) return 'uncle'
    return 'anyone'
  }

  // --- moving --------------------------------------------------------------------------------------

  private move(it: Person, player: THREE.Vector3, onFoot: boolean, cars: Vehicle[], driving: Vehicle | null, rain: number, dt: number) {
    const { position: p } = it
    if (driving) this.beware(it, driving)
    if (it.fleeing > 0) {
      it.talking = false
      it.fleeing -= dt
      it.speed = 4.4
      this.face(it, Math.atan2(-it.away.x, -it.away.y), 14, dt)
      if (!this.shut(p.x + it.away.x * 0.5, p.z + it.away.y * 0.5)) {
        p.x += it.away.x * it.speed * dt
        p.z += it.away.y * it.speed * dt
      }
      this.finish(it, dt)
      return
    }
    if (it.talking) {
      it.standing = 1
      it.speed = 0
      this.face(it, it.facing, 6, dt)
      this.finish(it, dt)
      return
    }
    if (it.friend?.talking) {
      it.standing = Math.max(it.standing, 1)
      it.speed = 0
      this.face(it, it.facing, 5, dt)
      this.finish(it, dt)
      return
    }
    // Whoever they were with has gone.
    if (it.friend && (!it.friend.active || it.friend.position.distanceTo(p) > 12)) {
      it.leg = it.friend.active ? it.friend.leg : null
      it.along = it.friend.along
      it.friend = null
    }
    if (!it.leg && !it.place && !it.friend) return this.leave(it, 1)

    if (it.standing > 0) {
      it.standing -= dt
      it.speed = 0
      this.face(it, it.facing, 4, dt)
      this.finish(it, dt)
      return
    }
    if (it.place) this.visit(it, dt)
    else this.stroll(it, cars, rain, dt)
    if (!it.active) return
    this.giveRoom(it, player, onFoot, dt)
    this.finish(it, dt)
  }

  /** From one stop to the next at a landmark. */
  private visit(it: Person, dt: number) {
    const place = it.place!
    if (!it.route) {
      const { ways } = it.stop!
      it.route = ways[Math.floor(Math.random() * ways.length)]
      it.along = 0
    }
    const { to, length, heights } = it.route
    const from = it.stop!.at
    this.face(it, Math.atan2(from.x - to.at.x, from.z - to.at.z), 5, dt)
    it.speed += clamp(it.pace * 0.85 - it.speed, -3 * dt, 1.6 * dt)
    it.along += it.speed * dt
    const share = Math.min(it.along / length, 1)
    // Ease back to the line after stepping round someone.
    const ease = 1 - Math.exp(-dt * 2.5)
    const [x, z] = [from.x + (to.at.x - from.x) * share, from.z + (to.at.z - from.z) * share]
    it.position.x += (to.at.x - from.x) / length * it.speed * dt + (x - it.position.x) * ease
    it.position.z += (to.at.z - from.z) / length * it.speed * dt + (z - it.position.z) * ease
    const step = share * (heights.length - 1)
    const i = Math.min(Math.floor(step), heights.length - 2)
    it.position.y += (heights[i] + (heights[i + 1] - heights[i]) * (step - i) - it.position.y) * (1 - Math.exp(-dt * 14))
    if (share < 1) return
    it.stop = to
    it.route = null
    if (chance(place.linger)) this.stand(it, place)
  }

  /** Along the pavements. */
  private stroll(it: Person, cars: Vehicle[], rain: number, dt: number) {
    const { position: p } = it
    const lead = it.friend
    let goal: { x: number; z: number }
    let want = it.pace * (1 + 0.45 * smoothstep(rain, 0.05, 0.4)) // nobody dawdles in the rain
    if (lead) {
      const [fx, fz] = [-Math.sin(lead.yaw), -Math.cos(lead.yaw)]
      const side = this.people.indexOf(it) % 2 ? 0.7 : -0.7
      // Abreast, or behind where there is no room.
      const [right, ahead] = it.blocked ? [0, 0.1] : [side, 1.3]
      goal = { x: lead.position.x - fz * right + fx * ahead, z: lead.position.z + fx * right + fz * ahead }
      const behind = (goal.x - p.x) * fx + (goal.z - p.z) * fz - 1.3
      want = Math.max(0, lead.speed + clamp(behind, -0.8, 1.2) * 1.4)
      if (lead.standing > 0) want = 0
    } else {
      const leg = it.leg!
      goal = this.spot(leg, it.along, it.aside)
      for (let i = 0; i < 12 && Math.hypot(goal.x - p.x, goal.z - p.z) < 1.7; i++) {
        it.along += 0.25
        if (it.along >= it.leg!.length && !this.onward(it)) {
          // The end of the line. Turn round.
          it.leg = { ...it.leg!, way: -it.leg!.way }
          it.along = 0.1
        }
        goal = this.spot(it.leg!, it.along, it.aside)
      }
    }

    const home = it.leg ? -it.leg.side * it.leg.way * it.drift : 0
    // Look about a few times a second.
    if ((this.frame + it.tick) % 12 === 0) {
      const [fx, fz] = [-Math.sin(it.yaw), -Math.cos(it.yaw)]
      it.onRoad = this.city.carriageway(p.x, p.z, 2)
      it.blocked = [0.7, 1.5, 2.3].some((d) => this.shut(p.x + fx * d, p.z + fz * d))
      if (!lead) {
        if (it.blocked && it.dodge === null) {
          it.dodge = [0, 0.7, -0.7, 1.3, -1.3, 2, -2].find((left) =>
            [0.8, 1.6, 2.4].every((d) => {
              const at = this.spot(it.leg!, it.along + d - 1.7, left)
              return !this.shut(at.x, at.z)
            })) ?? 0
        } else if (!it.blocked && it.dodge !== null && ![0, 1, 2, 3].some((d) => {
          const at = this.spot(it.leg!, it.along + d - 1.7, home)
          return this.shut(at.x, at.z)
        })) it.dodge = null
      }
      // Stop at the kerb for anything coming.
      const [x, z] = [p.x + fx * 1.1, p.z + fz * 1.1]
      const stepping = !it.onRoad && this.city.carriageway(x, z, 2)
      if (stepping && it.waiting < 14 && cars.some((car) => reaches(car, p.x + fx * 3.5, p.z + fz * 3.5))) it.waiting = Math.max(it.waiting, 0.01)
      else it.waiting = 0
    }
    it.aside += clamp((it.dodge ?? home) - it.aside, -1.1 * dt, 1.1 * dt)
    if (it.waiting > 0) {
      it.waiting += dt
      want = 0
    } else if (it.onRoad && it.leg && it.leg.segment.width >= 5) want *= 1.25

    if (want > 0.05) this.face(it, Math.atan2(p.x - goal.x, p.z - goal.z), 5, dt)
    it.speed += clamp(want - it.speed, -4 * dt, 1.8 * dt)
    const [nx, nz] = [p.x - Math.sin(it.yaw) * it.speed * dt, p.z - Math.cos(it.yaw) * it.speed * dt]
    p.x = nx
    p.z = nz
    p.y = this.world.ground(p.x, p.z, p.y + 0.5)
  }

  private shut(x: number, z: number): boolean {
    return this.dressing.blocked(x, z, 0.22) || this.city.built(x, z, 0.15) || this.parked.some(({ position, yaw, wide, long }) => {
      const [dx, dz, sin, cos] = [x - position.x, z - position.z, Math.sin(yaw), Math.cos(yaw)]
      return Math.abs(dx * cos - dz * sin) < wide + 0.35 && Math.abs(dx * sin + dz * cos) < long + 0.35
    })
  }

  /** Step round other people, and round the player. */
  private giveRoom(it: Person, player: THREE.Vector3, onFoot: boolean, dt: number) {
    const { position: p } = it
    const shove = (x: number, z: number, apart: number, strength: number) => {
      const [dx, dz] = [p.x - x, p.z - z]
      const d = Math.hypot(dx, dz)
      if (d >= apart || d < 1e-4) return
      // Mostly sideways, so that two who meet head on pass each other on the left.
      const [rx, rz] = [Math.cos(it.yaw), -Math.sin(it.yaw)]
      const right = dx * rx + dz * rz
      const push = (1 - d / apart) * strength * dt
      const way = Math.abs(right) < 0.08 ? -1 : Math.sign(right)
      p.x += rx * way * push + (dx / d) * push * 0.35
      p.z += rz * way * push + (dz / d) * push * 0.35
    }
    for (const other of this.people) {
      if (other === it || !other.active || Math.abs(other.position.x - p.x) > 1.4 || Math.abs(other.position.z - p.z) > 1.4) continue
      const together = other.friend === it || it.friend === other
      shove(other.position.x, other.position.z, together ? 0.5 : APART + 0.5, 1.5)
    }
    if (onFoot && Math.abs(player.y - p.y) < 2) shove(player.x, player.z, 1.5, 2.6)
  }

  /** Jump clear of the player's car. Whatever happens, no one is ever run over. */
  private beware(it: Person, car: Vehicle) {
    const { position: p } = it
    const [dx, dz] = [p.x - car.position.x, p.z - car.position.z]
    if (Math.abs(dx) > 45 || Math.abs(dz) > 45 || Math.abs(p.y - car.position.y) > 2.5) return
    const way = Math.sign(car.speed) || 1
    const [fx, fz] = [-Math.sin(car.yaw), -Math.cos(car.yaw)]
    const ahead = (dx * fx + dz * fz) * way
    const right = -dx * fz + dz * fx
    const pace = Math.abs(car.speed)
    const side = right < 0 ? -1 : 1
    const [rx, rz] = [-fz * side, fx * side]
    if (pace > 1.5 && ahead > -car.long && ahead < car.long + 1.5 + pace * 1.3 && Math.abs(right) < car.wide + 0.9) {
      it.fleeing = Math.max(it.fleeing, 0.35)
      it.standing = 0
      it.away.set(rx, rz)
    }
    const over = car.wide + 0.32 - Math.abs(right)
    if (over > 0 && Math.abs(ahead) < car.long + 0.3) {
      p.x += rx * over
      p.z += rz * over
    }
  }

  private face(it: Person, yaw: number, quick: number, dt: number) {
    it.yaw = wrap(it.yaw + wrap(yaw - it.yaw) * (1 - Math.exp(-dt * quick)))
  }

  private finish(it: Person, dt: number) {
    it.barefoot = !!it.place?.mark.shoeless(it.position)
    if (it.fleeing > 0 && !it.place) it.position.y = this.world.ground(it.position.x, it.position.z, it.position.y + 0.5)
    this.crowd.step(it, it.speed, dt)
  }

  /** Move the solid shapes to the closest people. */
  private touch(player: THREE.Vector3) {
    const near = this.people.filter((it) => it.active && it.position.distanceToSquared(player) < 64)
      .sort((a, b) => a.position.distanceToSquared(player) - b.position.distanceToSquared(player)).slice(0, this.bodies.length)
    for (const slot of this.bodies) if (slot.person && !near.includes(slot.person)) slot.person = null
    for (const person of near) {
      if (this.bodies.some((slot) => slot.person === person)) continue
      const slot = this.bodies.find((it) => !it.person)!
      slot.person = person
      slot.body.setTranslation(this.physics.toLocal(person.position), false)
    }
    for (const { body, person } of this.bodies) {
      if (body.isEnabled() !== !!person) body.setEnabled(!!person)
      if (person) body.setNextKinematicTranslation(this.physics.toLocal(person.position))
    }
  }
}

const [LOOK, POINT, DOWN] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(0, -1, 0)]

const walkable = (s: Segment) => s.kind < 4 && !s.under && !s.raised && !(s.kind === 1 && s.width === BUSWAY)

/** Facing -z at 0, turning left as it grows. */
const heading = ({ segment: s, way }: Leg) => Math.atan2((s.ax - s.bx) * way, (s.az - s.bz) * way)

function away(s: Segment, x: number, z: number): number {
  const [dx, dz] = [s.bx - s.ax, s.bz - s.az]
  const t = clamp(((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1), 0, 1)
  return Math.hypot(x - s.ax - dx * t, z - s.az - dz * t)
}

/** Whether a vehicle will be at a place within the next few seconds. */
function reaches({ position, yaw, speed, long }: Vehicle, x: number, z: number): boolean {
  if (Math.abs(speed) < 0.8) return false
  const way = Math.sign(speed)
  const [dx, dz] = [x - position.x, z - position.z]
  const [fx, fz] = [-Math.sin(yaw) * way, -Math.cos(yaw) * way]
  const ahead = dx * fx + dz * fz
  return ahead > -2 && ahead < long + 3 + Math.abs(speed) * 3 && Math.abs(dx * fz - dz * fx) < 4
}

/** Leave out ledges and corners that are cut off from the rest. */
function connected(stops: Stop[]): Stop[] {
  const left = new Set(stops)
  const kept: Stop[] = []
  for (const first of stops) {
    if (!left.delete(first)) continue
    const part = [first]
    for (const { ways } of part) for (const { to } of ways) if (left.delete(to)) part.push(to)
    if (part.length > 6) kept.push(...part)
  }
  return kept
}

/** The share of people who are out at each hour. */
function busyness(hour: number): number {
  const curve: [number, number][] = [[0, 0.1], [4, 0.05], [6, 0.25], [8, 0.8], [12, 0.9], [17, 1], [20, 0.75], [22, 0.4], [24, 0.1]]
  const i = curve.findIndex(([h]) => h > hour)
  const [[a, low], [b, high]] = [curve[Math.max(i - 1, 0)], curve[i < 0 ? curve.length - 1 : i]]
  return low + ((high - low) * (hour - a)) / (b - a || 1)
}
