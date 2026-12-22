/** Riding the Metrobus: waiting on a platform, getting on, looking out, and getting off at a stop. */
import type { Atlas } from './atlas.ts'
import type { Bus, Buses, BusStop } from './buses.ts'
import type { Fade } from './fade.ts'
import type { Place } from './guide.ts'
import type { MetroStation } from './metro.ts'
import type { Player } from './player.ts'
import type { Card, Trip } from './trip.ts'

const REACH = 2.8 // metres from the side of a bus to get on
const ACROSS = 7.5 // and from the far side of the platform
const CLOSING = 0.5 // seconds before it leaves that the doors shut
const LONG = 25 // seconds that are worth skipping
const [SHORT, COMING] = [130, 70] // metres before a stop to skip to, on a bus and on the platform
const ENDS = ['Pak Secretariat', 'Saddar'] // by direction

export class Line {
  private player: Player
  private buses: Buses
  private stations: MetroStation[]
  private atlas: Atlas
  private trip: Trip
  private fade: Fade
  /** Where they want to get off. */
  private wanted: BusStop | null = null
  private track: [number, number][]

  constructor(player: Player, buses: Buses, stations: MetroStation[], atlas: Atlas, trip: Trip, fade: Fade) {
    this.player = player
    this.buses = buses
    this.stations = stations
    this.atlas = atlas
    this.trip = trip
    this.fade = fade
    this.track = buses.track
    player.metro = {
      near: () => this.near(),
      call: () => this.call(),
      open: (bus) => this.open(bus),
      request: () => {
        if (player.bus) this.wanted = this.following(player.bus)
      },
      asked: (bus) => this.wanted === this.following(bus),
      leave: (bus) => {
        bus.ridden = bus.inside = false
        this.wanted = null
      },
      platform: (bus) => this.station(this.buses.stops[bus.stop]).edge(bus.position),
    }
  }

  /** Go to the platform of the nearest station. */
  private call() {
    const { player, stations, trip } = this
    if (this.fade.busy || player.bus) return
    if (this.here()) {
      trip.tell('Wait for the bus here', 'Walk up to it when it stops, and get on')
      return
    }
    const { position } = player
    const away = (it: MetroStation) => it.group.position.distanceTo(position)
    const station = stations.reduce((best, it) => (away(it) < away(best) ? it : best))
    this.fade.through(() => {
      const [from, to] = station.platform
      const { at, yaw } = station.edge(station.place((from + to) / 2 + 3, 5, 0))
      player.stand(at, yaw)
    })
  }

  private station({ name }: BusStop): MetroStation {
    return this.stations.find(({ stop }) => stop === name)!
  }

  /** The station whose platform they are on. */
  private here(): MetroStation | null {
    const { player } = this
    return player.mode === 'walk' ? this.stations.find((it) => it.aboard(player.position)) ?? null : null
  }

  private open(bus: Bus): boolean {
    return bus.standing > CLOSING
  }

  private near(): Bus | null {
    const { player: { position }, buses } = this
    const reach = this.here() ? ACROSS : REACH
    const away = (bus: Bus) => (buses.beside(bus, position, REACH) ? 0 : 1)
    return buses.buses.filter((bus) => this.open(bus) && bus.position.distanceToSquared(position) < 900 && buses.beside(bus, position, reach))
      .sort((a, b) => away(a) - away(b))[0] ?? null
  }

  /** The stop that a bus is at with its doors open, or else is coming to. */
  private following(bus: Bus): BusStop {
    const { stops } = this.buses
    return stops[bus.standing > 0 && !this.open(bus) ? (bus.stop + 1) % stops.length : bus.stop]
  }

  /** Ask where to get off. */
  ask() {
    const { player, buses, stations } = this
    const { bus } = player
    if (!bus) return
    const first = (name: string) => {
      const now = this.open(bus) ? bus.stop + 1 : bus.stop // not where it is standing
      return Array.from(buses.stops, (_, i) => buses.stops[(now + i) % buses.stops.length]).find((it) => it.name === name)!
    }
    const spots = stations.map((it): Place => ({ name: it.stop, x: it.group.position.x, z: it.group.position.z }))
      .sort((a, b) => buses.due(bus, first(a.name)) - buses.due(bus, first(b.name)))
    this.atlas.open({
      title: 'Which stop?',
      spots,
      track: this.track,
      detail: ({ name }) => soon(buses.due(bus, first(name))),
      chosen: spots.find(({ name }) => name === this.wanted?.name),
      choices: [{ label: 'Get off there', pick: ({ name }) => {
        if (player.bus === bus) this.wanted = first(name)
      } }],
      other: { label: 'Just ride along', pick: () => { this.wanted = null } },
    })
  }

  update() {
    const { player, wanted, buses } = this
    const { bus } = player
    if (!bus || !wanted || this.fade.busy) return
    if (!this.open(bus) || buses.stops[bus.stop] !== wanted) return
    player.go('walk')
    this.trip.tell(wanted.name, 'This is your stop')
  }

  /** Let the time go by until just before the stop. */
  private skip(bus: Bus, stop: BusStop) {
    const { buses, player } = this
    this.fade.through(() => {
      if (player.bus !== bus) return
      buses.pass(() => buses.left(bus, stop) < SHORT)
    })
  }

  /** Let the time go by until a bus is coming in. */
  private wait(stops: BusStop[]) {
    const { buses } = this
    this.fade.through(() => buses.pass(() => buses.buses.some((bus) => bus.standing <= 0 && stops.some((stop) => buses.left(bus, stop) < COMING))))
  }

  get card(): Card | null {
    const { player, buses, wanted } = this
    const { bus } = player
    if (bus) {
      const next = this.following(bus)
      const at = this.open(bus) ? next : null
      const goal = wanted ?? (at ? buses.stops[(bus.stop + 1) % buses.stops.length] : next)
      const due = buses.due(bus, goal)
      const choices = [
        { label: 'Change seat', key: 'C', pick: () => player.changeSeat() },
        { label: wanted ? 'Change your stop' : 'Choose a stop', key: 'G', pick: () => this.ask() },
        ...(due > LONG && buses.left(bus, goal) > SHORT * 1.5 ? [{ label: 'Skip ahead', key: 'K', pick: () => this.skip(bus, goal) }] : []),
      ]
      const calls = (this.buses.stops.indexOf(goal) - buses.stops.indexOf(next) + buses.stops.length) % buses.stops.length
      if (wanted && !(at && goal === at)) {
        return { pointer: null, title: `Getting off at ${wanted.name}`, choices, note: `${calls ? `${at ? 'Now at' : 'Next'}: ${next.name} · ` : ''}${soon(due)}` }
      }
      if (at) return { pointer: null, title: at.name, note: 'The doors are open', choices }
      return { pointer: null, title: `Next: ${next.name}`, note: `${soon(due)} · towards ${ENDS[next.way]}`, choices }
    }
    const station = this.here()
    if (!station) return null
    // At each end of the line there is one way to go.
    const stops = buses.stops.filter(({ name, way }) => name === station.stop && ENDS[way] !== name)
    const near = this.near()
    if (near) {
      const { name, way } = buses.stops[near.stop]
      return { pointer: null, title: `Bus to ${ENDS[ENDS[way] === name ? 1 - way : way]}`, note: 'Get on, and choose where to get off', choices: [] }
    }
    const waits = stops.map((stop) => buses.due(buses.next(stop), stop))
    return {
      pointer: null, title: `${station.stop} station`,
      note: stops.map(({ way }, i) => `${ENDS[way]}: ${waits[i] ? soon(waits[i]) : 'here now'}`).join(' · '),
      choices: Math.min(...waits) > LONG ? [{ label: 'Skip the wait', key: 'K', pick: () => this.wait(stops) }] : [],
    }
  }
}

function soon(seconds: number): string {
  if (seconds < 55) return `${Math.max(Math.round(seconds / 10) * 10, 10)} sec`
  return `${Math.round(seconds / 60)} min`
}
