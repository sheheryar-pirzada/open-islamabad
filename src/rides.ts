/** Riding about the city in the back of a taxi, or the front. */
import type * as THREE from 'three'
import type { Atlas } from './atlas.ts'
import type { Fade } from './fade.ts'
import { far, lasting, type Guide, type Place } from './guide.ts'
import type { Player } from './player.ts'
import type { Leg, RoadNet, Route, Stop } from './roads.ts'
import { roomy, type Taxi, type Traffic } from './traffic.ts'
import type { Card, Trip } from './trip.ts'

const REACH = 2.6 // metres from the side of a taxi to get in
const TOO_FAR = 160 // metres from a road for a taxi to come
const PATIENCE = 90 // seconds a taxi waits
const [LONG, SHORT] = [900, 260] // metres left that are worth skipping, and that are left afterwards
const [WAIT, NEARLY] = [250, 70] // the same for one that is coming

export class Rides {
  private player: Player
  private traffic: Traffic
  private guide: Guide
  private net: RoadNet
  private atlas: Atlas
  private trip: Trip
  private camera: THREE.Camera
  private fade: Fade
  /** The taxi sent for, or got into. */
  private taxi: Taxi | null = null
  private stop: Stop | null = null
  private wanted = 0 // seconds spent looking for one
  private waited = 0
  private place: Place | null = null
  here = false
  /** One just got out of, and seconds until it drives off. */
  private leaving: { taxi: Taxi; seconds: number } | null = null

  constructor(player: Player, traffic: Traffic, guide: Guide, net: RoadNet, atlas: Atlas, trip: Trip, camera: THREE.Camera, fade: Fade) {
    this.player = player
    this.traffic = traffic
    this.guide = guide
    this.net = net
    this.atlas = atlas
    this.trip = trip
    this.camera = camera
    this.fade = fade
    player.rank = {
      near: () => traffic.stopped(player.position, REACH),
      hail: () => this.hail(),
      board: (taxi) => this.board(taxi),
      leave: (taxi) => this.leave(taxi),
    }
  }

  /** Send for a taxi to where the player is, on foot. */
  hail() {
    if (this.taxi || this.wanted) return
    if (this.player.mode !== 'walk') this.player.go('walk')
    this.wanted = 0.001
  }

  private cancel() {
    if (this.taxi) this.traffic.release(this.taxi)
    this.taxi = this.stop = null
    this.wanted = 0
  }

  private board(taxi: Taxi) {
    if (this.taxi && this.taxi !== taxi) this.traffic.release(this.taxi)
    if (this.leaving?.taxi === taxi) this.leaving = null
    this.taxi = taxi
    this.stop = null
    this.wanted = 0
    this.here = false
    this.traffic.hold(taxi)
    const { place } = this.guide
    if (place) this.go(place)
    else this.ask()
  }

  /** Ask where to go. */
  ask() {
    this.atlas.open({
      title: 'Where to?',
      choices: [{ label: 'Take me there', pick: (place) => this.go(place) }],
      other: { label: 'Just drive around', pick: () => this.wander() },
    })
  }

  private go(place: Place) {
    const { taxi, net, traffic, trip } = this
    if (!taxi || !this.player.taxi) return
    if (!net.ready) {
      this.place = place // and set off once there is a way
      return
    }
    const [from, to] = [traffic.whereabouts(taxi, net), net.snap(place.x, place.z, roomy)]
    const route = from && to && net.route(from, to, taxi.yaw)
    if (!route) {
      this.place = null
      trip.tell('No way there by road', 'Choose somewhere else, or just drive around')
      return
    }
    this.place = place
    this.here = false
    traffic.send(taxi, route.legs)
    this.guide.set(place, true, route)
  }

  /** Have the taxi they sent for come round the corner at once. */
  private hurry() {
    this.fade.through(() => {
      const { taxi, traffic, net, stop } = this
      const from = taxi && !this.player.taxi && !this.here && traffic.whereabouts(taxi, net)
      const route = from && stop && net.route(from, stop, taxi.yaw)
      if (!route || route.length < WAIT) return
      const rest = ending(route, NEARLY)
      traffic.setDown(taxi, rest.legs)
      traffic.clear(taxi.position)
      traffic.send(taxi, rest.legs)
    })
  }

  /** Go straight to the last of the way. */
  private skip() {
    this.fade.through(() => {
      const { taxi, traffic, guide, place } = this
      const { route } = guide
      if (!taxi || !this.player.taxi || !place || !route || guide.left < LONG) return
      const rest = ending(route, SHORT)
      traffic.setDown(taxi, rest.legs)
      traffic.clear(taxi.position)
      traffic.send(taxi, rest.legs)
      guide.set(place, true, rest)
    })
  }

  private wander() {
    if (!this.taxi) return
    this.place = null
    this.here = false
    this.guide.clear()
    this.taxi.hire = { legs: [], left: Infinity, halt: false, wander: true }
  }

  private leave(taxi: Taxi) {
    if (this.place && !this.here && this.guide.place === this.place) this.guide.set(this.place) // carry on some other way
    else this.guide.clear()
    this.traffic.hold(taxi)
    this.leaving = { taxi, seconds: 3.5 }
    this.taxi = this.place = null
    this.here = false
  }

  update(dt: number) {
    const { player, taxi, net, traffic, trip } = this
    if (this.leaving && (this.leaving.seconds -= dt) < 0) {
      traffic.release(this.leaving.taxi)
      this.leaving = null
    }
    if (this.wanted) this.look(dt)
    if (!taxi) return
    if (player.taxi) {
      const { hire } = taxi
      if (this.place && this.guide.route === null && net.ready) this.go(this.place)
      if (!this.place || this.here || !hire || hire.halt || hire.left > 2.5 || taxi.speed > 0.2) return
      this.here = true
      traffic.hold(taxi)
      return
    }
    // On the way to them, or waiting by the road.
    if (player.mode !== 'walk') {
      this.cancel()
      return
    }
    const away = taxi.position.distanceTo(player.position)
    const arrived = taxi.speed < 0.2 && (away < 9 || (taxi.hire?.left ?? 0) < 2.5)
    if (arrived) {
      if (!this.here) traffic.hold(taxi)
      this.here = true
      this.waited += dt
      if (this.waited > PATIENCE || away > 150) {
        this.cancel()
        trip.tell('The taxi has gone', 'Call another with 6')
      }
    } else if (this.stop && Math.hypot(player.position.x - this.stop.x, player.position.z - this.stop.z) > 90) {
      // They have walked on, so come to where they are now.
      const [from, to] = [traffic.whereabouts(taxi, net), net.snap(player.position.x, player.position.z, roomy)]
      const route = from && to && net.route(from, to, taxi.yaw)
      this.stop = to
      if (route) traffic.send(taxi, route.legs)
    }
  }

  private look(dt: number) {
    const { player, net, traffic, trip } = this
    this.wanted += dt
    if (!net.ready || player.mode !== 'walk') {
      if (net.ready && this.wanted > 12) this.wanted = 0
      return
    }
    const { x, z } = player.position
    const stop = net.snap(x, z, roomy)
    if (!stop || stop.distance > TOO_FAR) {
      this.wanted = 0
      trip.tell('No road near enough for a taxi', 'Go down to one and call again')
      return
    }
    const taxi = traffic.summon(net, stop, player.position, this.camera)
    if (!taxi) {
      if (this.wanted > 6) {
        this.wanted = 0
        trip.tell('No taxi can get here', 'Try from a bigger road')
      }
      return
    }
    this.taxi = taxi
    this.stop = stop
    this.wanted = this.waited = 0
    this.here = false
  }

  get card(): Card | null {
    const { taxi, player, guide, here, place } = this
    if (this.wanted) return { pointer: null, title: 'Looking for a taxi…', note: '', choices: [{ label: 'Cancel', key: 'X', pick: () => this.cancel() }] }
    if (!taxi) return null
    if (player.taxi) {
      const seat = { label: 'Change seat', key: 'C', pick: () => player.changeSeat() }
      const other = { label: place ? 'Go somewhere else' : 'Choose a place', key: 'G', pick: () => this.ask() }
      if (player.gettingOut) return { pointer: null, title: 'Pulling over…', note: '', choices: [] }
      if (here) return { pointer: null, title: 'Here you are', note: place?.name ?? '', choices: [seat, other] }
      if (place) return { pointer: null, title: `To ${place.name}`, note: guide.route ? `${far(guide.left)} · ${lasting(guide.seconds)}` : 'Finding the way…', choices: [seat, other, ...(guide.route && guide.left > LONG ? [{ label: 'Skip ahead', key: 'K', pick: () => this.skip() }] : [])] }
      if (taxi.hire?.wander) return { pointer: null, title: 'Out for a drive', note: 'Wherever the road goes', choices: [seat, other] }
      return { pointer: null, title: 'Where to?', note: 'The driver is waiting', choices: [other, { label: 'Just drive around', pick: () => this.wander() }] }
    }
    const { x, z } = player.position
    const pointer = Math.atan2(x - taxi.position.x, z - taxi.position.z) - player.view().yaw
    const left = taxi.hire?.left ?? Infinity
    const away = far(here || left === Infinity ? taxi.position.distanceTo(player.position) : left)
    const cancel = { label: 'Cancel', key: 'X', pick: () => this.cancel() }
    return here ? { pointer, title: 'Your taxi is here', note: player.action ? 'Get in, and say where to' : `Walk up to it to get in · ${away}`, choices: [cancel] }
      : { pointer, title: 'Your taxi is coming', note: `${away} away`, choices: [cancel, ...(left > WAIT && left < Infinity ? [{ label: 'Skip the wait', key: 'K', pick: () => this.hurry() }] : [])] }
  }

  /** Where the taxi they sent for is, for the map. */
  get coming(): THREE.Vector3 | null {
    const { taxi, player } = this
    return taxi && !player.taxi && taxi.position.distanceTo(player.position) > 15 ? taxi.position : null
  }
}

/** The last of a route, at least some metres long, starting out in the open. */
function ending({ legs, seconds, length, end }: Route, least: number): Route {
  let long = 0
  let i = legs.length
  while (i > 0 && (long < least || legs[i].segment.under || legs[i].segment.raised)) {
    i--
    long += legs[i].length - legs[i].from
  }
  const spare = long - least
  const first: Leg = { ...legs[i], from: legs[i].from + (spare > 0 && spare < legs[i].length - legs[i].from ? spare : 0) }
  const rest = [first, ...legs.slice(i + 1)]
  const left = rest.reduce((sum, { from, length: to }) => sum + to - from, 0)
  return { legs: rest, length: left, seconds: (seconds * left) / length, end }
}
