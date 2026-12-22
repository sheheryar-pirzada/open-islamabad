/** Stopping someone on the pavement, and what they say. */
import { DESTINATIONS } from './hud.ts'
import type { Pedestrians, Folk } from './pedestrians.ts'
import type { Player } from './player.ts'
import { linesFor, SPEAKERS, type Line } from './talk.ts'
import type { Card } from './trip.ts'
import type { World } from './world.ts'

const REACH = 3.4 // metres, close enough to start talking
const KEEP = 6.5 // and how far they may wander before it ends
const HEARD = 48 // lines remembered, so the same one is not said twice in a row of talks

export class Chat {
  private people: Pedestrians
  private player: Player
  private world: World
  private person: Folk | null = null
  private line: Line | null = null
  private heard = new Set<string>()
  private place: string | undefined
  private turns = 0

  constructor(people: Pedestrians, player: Player, world: World) {
    this.people = people
    this.player = player
    this.world = world
    const chat = this
    player.chat = {
      near: () => !!chat.near(),
      get busy() { return chat.busy },
      start: () => chat.start(),
      more: () => chat.more(),
    }
  }

  get busy(): boolean {
    return !!this.person
  }

  /** Keep them facing the player, or let them go if the talk has broken. */
  update() {
    const { person, player } = this
    if (!person) return
    const away = Math.hypot(person.position.x - player.position.x, person.position.z - player.position.z)
    if (!person.active || person.fleeing > 0 || player.mode !== 'walk' || away > KEEP) this.end()
    else this.people.hold(person, player.position)
  }

  get card(): Card | null {
    if (!this.person || !this.line) return null
    return {
      pointer: null,
      title: SPEAKERS[this.person.role],
      note: this.line.say,
      choices: [
        { label: 'Ask more', pick: () => this.more() },
        { label: 'Bye', key: 'X', pick: () => this.end() },
      ],
    }
  }

  start() {
    if (this.player.mode !== 'walk' || this.person) return
    const person = this.near()
    if (!person) return
    this.person = person
    this.place = this.spot()
    this.turns = 0
    this.people.hold(person, this.player.position)
    this.more()
  }

  more() {
    if (!this.person) return
    this.line = this.next()
    this.turns++
  }

  end() {
    this.people.release(this.person)
    this.person = this.line = null
    this.place = undefined
    this.turns = 0
  }

  private near(): Folk | null {
    return this.people.near(this.player.position, REACH)
  }

  /** A landmark or the hills, if this talk is happening there. */
  private spot(): string | undefined {
    const { x, z } = this.player.position
    let best = ''
    let nearest = Infinity
    for (const [name, lat, lon, distance] of DESTINATIONS) {
      if (name === 'IMCB F-7/3') continue
      const [px, pz] = this.world.fromLatLon(lat, lon)
      const away = Math.hypot(px - x, pz - z)
      const reach = name === 'Blue Area' || name === 'Rawal Lake' || name === 'Constitution Avenue' ? distance : Math.max(distance, 280)
      if (away < reach && away < nearest) [best, nearest] = [name, away]
    }
    if (best) return best
    return this.world.ground(x, z) > 700 ? 'Daman-e-Koh' : undefined
  }

  private next(): Line {
    const who = this.person!.role
    const pool = linesFor(who, this.place)
    const unused = pool.filter((line) => !this.heard.has(line.say))
    const greetings = unused.filter((line) => line.topic === 'greeting')
    const rest = unused.filter((line) => line.topic !== 'greeting')
    const hello = pool.filter((line) => line.topic === 'greeting')
    const pick = this.turns === 0 && (greetings.length || hello.length) ? (greetings.length ? greetings : hello)
      : rest.length ? rest
      : unused.length ? unused
      : pool
    const line = pick[Math.floor(Math.random() * pick.length)]
    this.heard.add(line.say)
    if (this.heard.size > HEARD) this.heard.delete(this.heard.values().next().value!)
    return line
  }
}
