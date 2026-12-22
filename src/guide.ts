/** Shows the way to a place: which way to turn next, how far is left, and a mark where it is. */
import * as THREE from 'three'
import type { Player } from './player.ts'
import { roomy } from './traffic.ts'
import type { Leg, RoadNet, Route } from './roads.ts'
import { wrap } from './walker.ts'
import type { World } from './world.ts'

export interface Place { name: string; x: number; z: number }

const LOST = 30 // metres off the route before looking for another
const THERE = 16 // metres from the end that count as being there
const SOON = 1500 // metres ahead to look for a turning
const ON_FOOT = 1.9 // metres a second

/** Facing -z at 0, turning left as it grows. */
const facing = ({ segment, way }: Leg) => Math.atan2((segment.ax - segment.bx) * way, (segment.az - segment.bz) * way)

export class Guide {
  group = new THREE.Group()
  place: Place | null = null
  route: Route | null = null
  /** Metres to go, by road where there is one. */
  left = 0
  /** The next turning: how far round it is, leftwards, and metres to it. */
  turn: { angle: number; away: number } | null = null
  /** The stretch of the route they are on, and how far along it. */
  leg = 0
  along = 0
  /** Called on getting there, unless someone else is seeing to that. */
  onArrive: (place: Place) => void = () => {}
  private held = false
  private world: World
  private player: Player
  private net: RoadNet
  private starts: number[] = []
  private due = 0 // seconds until it may look for a route again
  private lost = 0
  private ring: THREE.Mesh
  private mode = ''

  constructor(world: World, player: Player, net: RoadNet) {
    this.world = world
    this.player = player
    this.net = net
    // A band of light that fades as it rises.
    const band = new THREE.CylinderGeometry(3.4, 3.4, 2.6, 40, 1, true).translate(0, 1.3, 0)
    const shade = new Float32Array(band.attributes.position.count * 4)
    for (let i = 0; i < shade.length / 4; i++) shade.set([1, 0.79, 0.3, band.attributes.position.getY(i) > 1 ? 0 : 0.5], i * 4)
    band.setAttribute('color', new THREE.BufferAttribute(shade, 4))
    this.ring = new THREE.Mesh(band, new THREE.MeshBasicMaterial(
      { vertexColors: true, transparent: true, side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false }))
    this.ring.visible = false
    this.group.add(this.ring)
  }

  /** Show the way somewhere. `hold` leaves it up on arrival. A route already chosen is kept to. */
  set(place: Place, hold = false, route: Route | null = null) {
    this.place = place
    this.held = hold
    this.follow(route)
    this.due = 0
  }

  clear() {
    this.place = null
    this.follow(null)
    this.ring.visible = false
  }

  private follow(route: Route | null) {
    this.route = route
    this.leg = this.along = this.lost = 0
    this.turn = null
    this.starts = []
    let sum = 0
    for (const { from, length } of route?.legs ?? []) {
      this.starts.push(sum - from)
      sum += length - from
    }
  }

  /** The way there from here, as the player is getting about now. */
  plan(place: Place): Route | null {
    const { net, player, world } = this
    const { mode, position: { x, y, z } } = player
    const { heading, pace } = player.course
    const onFoot = mode === 'walk'
    const driving = mode === 'drive' || mode === 'ride'
    const raised = driving && (world.deck(x, z, y) ?? -Infinity) > world.street(x, z) + 1
    const under = driving && y < world.bed(x, z) - 1
    const from = net.snap(x, z, (s, oneWay) => s.raised === raised && s.under === under &&
      // Not the other side of a dual carriageway.
      (!driving || !oneWay || pace < 3 || Math.cos(facing({ segment: s, way: 1, from: 0, length: 0 }) - heading) > 0.2))
    const to = net.snap(place.x, place.z, onFoot ? undefined : roomy)
    return from && to && net.route(from, to, driving ? heading : undefined, onFoot)
  }

  update(dt: number) {
    const { place, player, net } = this
    if (!place) return
    const { mode, position: { x, z } } = player
    if (mode !== this.mode) {
      // Another way of getting about may go another way.
      if (this.mode && (mode !== 'ride' || player.bus)) this.follow(null)
      this.mode = mode
      this.due = 0
    }
    const direct = Math.hypot(place.x - x, place.z - z)
    const grounded = mode === 'walk' || mode === 'drive'
    this.due -= dt
    if (grounded && net.ready && this.due <= 0 && (!this.route || this.lost > 1.2)) {
      const route = this.plan(place)
      // On foot, the last of the way is across open ground.
      const gap = route ? Math.hypot(route.end.x - place.x, route.end.z - place.z) : 0
      this.follow(mode === 'walk' && direct < gap + 30 ? null : route)
      this.due = 2.5
    }
    this.left = direct
    this.turn = null
    if (this.route && mode !== 'drone' && mode !== 'glide' && mode !== 'fly') this.progress(this.route, x, z, dt)
    const { ring, route } = this
    const at = mode === 'drive' && route ? route.end : place
    ring.position.set(at.x, this.world.ground(at.x, at.z), at.z)
    ring.visible = mode !== 'ride'
    ring.scale.y = 1 + 0.12 * Math.sin(performance.now() / 350)
    if (this.held || player.bus) return // a bus may go close by on its way to a stop
    const there = mode === 'drive' && route ? Math.hypot(route.end.x - x, route.end.z - z) < THERE
      : direct < (mode === 'walk' ? THERE : mode === 'fly' ? 350 : 70) || (mode === 'walk' && route !== null && this.left < 3 && direct < 45)
    if (!there) return
    this.clear()
    this.onArrive(place)
  }

  private progress(route: Route, x: number, z: number, dt: number) {
    // Look along the next stretch of it for the closest point.
    let [best, leg, along] = [Infinity, this.leg, this.along]
    for (let i = Math.max(this.leg - 2, 0); i < route.legs.length; i++) {
      if (this.starts[i] - this.starts[this.leg] > 260 && i > this.leg + 1) break
      const { segment: s, way, from, length } = route.legs[i]
      const [dx, dz] = [((s.bx - s.ax) / length) * way, ((s.bz - s.az) / length) * way]
      const [ax, az] = way > 0 ? [s.ax, s.az] : [s.bx, s.bz]
      const at = Math.min(Math.max((x - ax) * dx + (z - az) * dz, from), length)
      const away = Math.hypot(ax + dx * at - x, az + dz * at - z) + Math.abs(i - this.leg) * 0.01
      if (away < best) [best, leg, along] = [away, i, at]
    }
    this.leg = leg
    this.along = along
    this.lost = best > LOST ? this.lost + dt : 0
    const done = this.starts[leg] + along
    this.left = route.length - done + (this.player.mode === 'walk' ? Math.hypot(route.end.x - this.place!.x, route.end.z - this.place!.z) : 0)
    // Facing the wrong way to begin with?
    const { heading } = this.player.course
    if (this.player.mode === 'drive' && Math.abs(wrap(facing(route.legs[leg]) - heading)) > 2.4) this.turn = { angle: Math.PI, away: 0 }
    else this.turn = this.next(route, done)
  }

  private next({ legs }: Route, done: number): Guide['turn'] {
    for (let i = this.leg; i < legs.length - 1; i++) {
      const at = this.starts[i] + legs[i].length
      if (at - done > SOON) return null
      if (!legs[i].fork) continue
      // How it lies once round the corner, which may be a rounded one.
      let after = i + 1
      while (after < legs.length - 1 && this.starts[after] + legs[after].length < at + 22) after++
      let before = i
      while (before > 0 && this.starts[before] + legs[before].from > at - 8) before--
      const angle = wrap(facing(legs[after]) - facing(legs[before]))
      if (Math.abs(angle) > 0.62) return { angle, away: Math.max(at - done, 0) }
    }
    return null
  }

  /** Seconds left, going the way they are. */
  get seconds(): number {
    const { route, left, player } = this
    if (player.mode === 'walk') return left / ON_FOOT
    if (player.mode === 'glide') return left / 11
    if (player.mode === 'fly') return left / player.course.pace
    return route ? (route.seconds * left) / Math.max(route.length, 1) : left / 12
  }

  /** What to do next, in words. */
  get words(): string {
    const { turn, player, place, route } = this
    if (turn && turn.away < 700) {
      if (Math.abs(turn.angle) > 2.5) return turn.away < 30 ? 'Turn round when you can' : `Turn round in ${far(turn.away)}`
      const side = turn.angle > 0 ? 'left' : 'right'
      return turn.away < 25 ? `Turn ${side}` : `${side === 'left' ? 'Left' : 'Right'} in ${far(turn.away)}`
    }
    if (route) return this.left < 60 && player.mode === 'drive' ? 'Stop just ahead' : 'Straight on'
    return player.mode === 'walk' || player.mode === 'drive' ? (this.net.ready ? 'Head for the mark' : 'Finding the way…') : `To ${place?.name ?? ''}`
  }

  /** Which way to point, leftwards from straight ahead. */
  get pointer(): number {
    const { turn, place, route, player: { position, course } } = this
    if (turn && turn.away < 700) return turn.angle
    if (route || !place) return 0
    return wrap(Math.atan2(position.x - place.x, position.z - place.z) - course.heading)
  }
}

/** A distance, to the nearest that anyone would say. */
export function far(metres: number): string {
  if (metres >= 950) return `${(metres / 1000).toFixed(metres < 9950 ? 1 : 0)} km`
  const step = metres < 100 ? 10 : 50
  return `${Math.max(Math.round(metres / step) * step, 10)} m`
}

export function lasting(seconds: number): string {
  const minutes = Math.max(Math.round(seconds / 60), 1)
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}
