/** The roads as a network, for finding the way from one place to another. */
import type { Segment, TileData } from './survey.ts'

/** Metres within which the end of one road joins another. */
const JOIN = 1.2
const SQUARE = 40 // metres, to look roads up by
const BUSWAY = 7 // metres wide, which no other road of its kind is
/** Metres a second on each kind of road, to judge which way is quickest. */
const PACE = [16, 12.5, 7.5]
const TURN = 5 // seconds lost at a sharp turn
const AROUND = 45 // and in turning round
const SHUT = 90 // and, so as to go another way if there is one, where a building stands on the road
const KEEP = 3 // metres from the middle of a road to the middle of a station, at least
const CLEAR = 1 // metres from the middle of a road to the nearest building, at least

/** A stretch of road to drive, from `from` metres along it. `way` is 1 if from a to b. */
export interface Leg {
  segment: Segment; way: number; from: number; length: number
  /** Known only on the way somewhere: whether it is one-way, and whether there is a choice of ways at its end. */
  oneWay?: boolean
  fork?: boolean
}
/** A place on the network. */
export interface Stop { edge: number; along: number; x: number; z: number; distance: number }
export interface Route { legs: Leg[]; length: number; seconds: number; end: Stop }

interface Square { x: number; z: number; data: TileData }
interface Style { kind: number; width: number; under: boolean; raised: boolean }

/** Lines by the hundred thousand, which would take up a great deal of memory as objects. */
interface Lines { ax: Float32Array; az: Float32Array; bx: Float32Array; bz: Float32Array; style: Uint16Array; count: number }

/** A network put together elsewhere: all that `build` works out. */
export interface Network {
  styles: Style[]; edges: Lines; lengths: Float32Array; oneWay: Uint8Array; shut: Uint8Array
  a: Int32Array; b: Int32Array; first: Int32Array; at: Int32Array; main: Uint8Array
  squares: { frame: Frame; first: Int32Array; items: Int32Array }
}

const flat = (it: Style) => !it.under && !it.raised

export class RoadNet {
  ready = false
  private styles: Style[] = []
  private edges = lines([], [], [], [], [])
  private lengths = new Float32Array(0)
  private oneWay = new Uint8Array(0)
  /** 1 where a building stands on the road, as the map now and then has it. */
  private shut = new Uint8Array(0)
  /** The nodes each edge runs between, and the edges at each node: those of n are from `first[n]` up to `first[n + 1]`. */
  private a = new Int32Array(0)
  private b = new Int32Array(0)
  private first = new Int32Array(1)
  private at = new Int32Array(0)
  private squares: Squares | null = null
  /** 1 for nodes that can be driven both to and from, which leaves out cut-off roads and those that leave the map. */
  private main = new Uint8Array(0)
  /** Kept between searches. Those of an earlier search have an older number in `seen`. */
  private search: { seen: Uint32Array; cost: Float32Array; came: Int32Array; number: number } | null = null

  get size() {
    return { edges: this.edges.count, nodes: this.main.length, main: this.main.reduce((sum, it) => sum + it, 0) }
  }

  /** What was built, to send from the worker. */
  pack(): Network {
    const { styles, edges, lengths, oneWay, shut, a, b, first, at, main } = this
    return { styles, edges, lengths, oneWay, shut, a, b, first, at, main, squares: this.squares!.pack() }
  }

  /** Take on a network built by the worker. */
  adopt({ styles, edges, lengths, oneWay, shut, a, b, first, at, main, squares }: Network) {
    Object.assign(this, { styles, edges, lengths, oneWay, shut, a, b, first, at, main, squares: Squares.from(squares) })
    this.ready = true
  }

  /** Put the network together, pausing often. `size` is the side of a tile, and `open` is false where no one may drive. */
  *build(tiles: Square[], size: number, open: (x: number, z: number) => boolean = () => true, posts: { x: number; z: number }[] = []): Generator<void> {
    // The roads of each tile, less the margin where it overlaps its neighbours.
    const [ax, az, bx, bz, style]: number[][] = [[], [], [], [], []]
    const known = new Map<string, number>()
    for (const { x, z, data } of tiles) {
      for (const { kind, width, under, raised, points: p } of data.lines) {
        if (kind > 2 || (kind === 1 && width === BUSWAY)) continue
        const name = `${kind} ${width} ${under} ${raised}`
        if (!known.has(name)) known.set(name, this.styles.push({ kind, width, under, raised }) - 1)
        for (let i = 0; i + 3 < p.length; i += 2) {
          const cut = clip(p[i] / 10, p[i + 1] / 10, p[i + 2] / 10, p[i + 3] / 10, size / 2)
          if (!cut || !open(x + (cut[0] + cut[2]) / 2, z + (cut[1] + cut[3]) / 2)) continue
          ax.push(x + cut[0])
          az.push(z + cut[1])
          bx.push(x + cut[2])
          bz.push(z + cut[3])
          style.push(known.get(name)!)
        }
      }
      yield
    }
    const raw = lines(ax, az, bx, bz, style)
    const frame = {
      x: Math.min(...tiles.map((it) => it.x)) - size / 2 - SQUARE, z: Math.min(...tiles.map((it) => it.z)) - size / 2 - SQUARE,
      wide: Math.ceil((Math.max(...tiles.map((it) => it.x)) - Math.min(...tiles.map((it) => it.x)) + size) / SQUARE) + 2,
      deep: Math.ceil((Math.max(...tiles.map((it) => it.z)) - Math.min(...tiles.map((it) => it.z)) + size) / SQUARE) + 2,
    }
    const near = new Squares(frame)
    yield* near.fill(raw, JOIN)
    const cuts = yield* this.crossings(raw, near)
    yield* this.join(raw, cuts, near, frame)
    this.squares = new Squares(frame)
    yield* this.squares.fill(this.edges, 0)
    yield* this.obstruct(tiles, this.squares, posts)
    yield* this.connect()
    this.ready = true
  }

  /** Where to cut each line: wherever another ends on it, or crosses it on the level. */
  private *crossings(raw: Lines, near: Squares): Generator<void, Map<number, number[]>> {
    const cuts = new Map<number, number[]>()
    const cut = (i: number, t: number, length: number) => {
      if (t * length < 0.7 || (1 - t) * length < 0.7) return
      const list = cuts.get(i)
      if (list) list.push(t)
      else cuts.set(i, [t])
    }
    for (let i = 0; i < raw.count; i++) {
      for (const [x, z] of [[raw.ax[i], raw.az[i]], [raw.bx[i], raw.bz[i]]]) {
        for (const j of near.around(x, z)) {
          if (j === i || !same(this.styles[raw.style[i]], this.styles[raw.style[j]])) continue
          const { t, distance, length } = closest(raw, j, x, z)
          if (distance < JOIN) cut(j, t, length)
        }
      }
      if (i % 500 === 0) yield
    }
    for (let square = 0; square < near.count; square++) {
      const here = near.within(square)
      for (let m = 0; m < here.length; m++) {
        const i = here[m]
        if (!flat(this.styles[raw.style[i]])) continue
        const [dx, dz] = [raw.bx[i] - raw.ax[i], raw.bz[i] - raw.az[i]]
        for (let n = m + 1; n < here.length; n++) {
          const j = here[n]
          const [ex, ez] = [raw.bx[j] - raw.ax[j], raw.bz[j] - raw.az[j]]
          const across = dx * ez - dz * ex
          if (!across || !flat(this.styles[raw.style[j]])) continue
          const [gx, gz] = [raw.ax[j] - raw.ax[i], raw.az[j] - raw.az[i]]
          const [t, u] = [(gx * ez - gz * ex) / across, (gx * dz - gz * dx) / across]
          if (t <= 0 || t >= 1 || u <= 0 || u >= 1 || near.square(raw.ax[i] + dx * t, raw.az[i] + dz * t) !== square) continue
          cut(i, t, Math.hypot(dx, dz))
          cut(j, u, Math.hypot(ex, ez))
        }
      }
      if (square % 500 === 0) yield
    }
    return cuts
  }

  /** Make the edges, and the nodes where they meet. */
  private *join(raw: Lines, cuts: Map<number, number[]>, near: Squares, frame: Frame): Generator<void> {
    const [ax, az, bx, bz, style]: number[][] = [[], [], [], [], []]
    const [from, to, one, x, z]: number[][] = [[], [], [], [], []]
    const latest = new Int32Array(frame.wide * frame.deep).fill(-1) // the last node in each square
    const before: number[] = [] // and the one before each
    const above: boolean[] = []
    const below: boolean[] = []
    const node = (px: number, pz: number, { under, raised }: Style): number => {
      for (const dx of [-JOIN, JOIN]) {
        for (const dz of [-JOIN, JOIN]) {
          for (let n = latest[near.square(px + dx, pz + dz)]; n >= 0; n = before[n]) {
            if (Math.hypot(x[n] - px, z[n] - pz) < JOIN && !(under && above[n]) && !(raised && below[n])) return n
          }
        }
      }
      const square = near.square(px, pz)
      before.push(latest[square])
      above.push(raised)
      below.push(under)
      z.push(pz)
      return (latest[square] = x.push(px) - 1)
    }
    for (let i = 0; i < raw.count; i++) {
      const look = this.styles[raw.style[i]]
      const oneWay = look.kind === 0 || (look.kind === 1 && this.paired(raw, near, i))
      const at = [0, ...(cuts.get(i) ?? []).sort((a, b) => a - b), 1]
      const [dx, dz] = [raw.bx[i] - raw.ax[i], raw.bz[i] - raw.az[i]]
      for (let k = 1; k < at.length; k++) {
        if ((at[k] - at[k - 1]) * Math.hypot(dx, dz) < 0.3) continue
        ax.push(raw.ax[i] + dx * at[k - 1])
        az.push(raw.az[i] + dz * at[k - 1])
        bx.push(raw.ax[i] + dx * at[k])
        bz.push(raw.az[i] + dz * at[k])
        style.push(raw.style[i])
        one.push(Number(oneWay))
        const last = ax.length - 1
        from.push(node(ax[last], az[last], look))
        to.push(node(bx[last], bz[last], look))
      }
      if (i % 200 === 0) yield
    }
    this.edges = lines(ax, az, bx, bz, style)
    this.oneWay = Uint8Array.from(one)
    this.a = Int32Array.from(from)
    this.b = Int32Array.from(to)
    yield
    this.lengths = Float32Array.from(ax, (_, i) => Math.hypot(bx[i] - ax[i], bz[i] - az[i]))
    // Sort the edges by node.
    this.first = new Int32Array(x.length + 1)
    for (const ends of [from, to]) for (const n of ends) this.first[n + 1]++
    yield
    for (let n = 0; n < x.length; n++) this.first[n + 1] += this.first[n]
    const filled = this.first.slice()
    this.at = new Int32Array(from.length * 2)
    for (const ends of [from, to]) {
      ends.forEach((n, e) => (this.at[filled[n]++] = e))
      yield
    }
  }

  /** Note which roads have a building on them, or one of some other places to keep clear of. */
  private *obstruct(tiles: Square[], squares: Squares, posts: { x: number; z: number }[]): Generator<void> {
    const { ax, az, bx, bz } = this.edges
    this.shut = new Uint8Array(this.edges.count)
    const near = new Set<number>()
    /** The edges that pass within some metres of a place. */
    const around = (x: number, z: number, reach: number) => {
      near.clear()
      for (let u = -reach; u < reach + SQUARE; u += SQUARE) {
        for (let v = -reach; v < reach + SQUARE; v += SQUARE) {
          for (const e of squares.around(x + Math.min(u, reach), z + Math.min(v, reach))) if (!this.shut[e] && flat(this.styles[this.edges.style[e]])) near.add(e)
        }
      }
      return near
    }
    for (const { x, z } of posts) {
      for (const e of around(x, z, KEEP)) if (clip(ax[e] - x, az[e] - z, bx[e] - x, bz[e] - z, KEEP)) this.shut[e] = 1
    }
    yield
    for (const { x, z, data: { boxes, boxCount, outlines } } of tiles) {
      for (let i = 0; i < boxCount; i++) {
        const [px, pz, wide, deep] = [x + boxes[i * 6] / 10, z + boxes[i * 6 + 1] / 10, boxes[i * 6 + 2] / 20 + CLEAR, boxes[i * 6 + 3] / 20 + CLEAR]
        const [cos, sin] = [Math.cos(boxes[i * 6 + 4] / 10000), Math.sin(boxes[i * 6 + 4] / 10000)]
        for (const e of around(px, pz, Math.hypot(wide, deep))) {
          const [ux, uz, vx, vz] = [ax[e] - px, az[e] - pz, bx[e] - px, bz[e] - pz]
          if (clip(ux * cos - uz * sin, ux * sin + uz * cos, vx * cos - vz * sin, vx * sin + vz * cos, wide, deep)) this.shut[e] = 1
        }
        if (i % 300 === 299) yield
      }
      for (const { points: p } of outlines) {
        let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity]
        for (let i = 0; i < p.length; i += 2) {
          x0 = Math.min(x0, p[i])
          x1 = Math.max(x1, p[i])
          z0 = Math.min(z0, p[i + 1])
          z1 = Math.max(z1, p[i + 1])
        }
        for (const e of around(x + (x0 + x1) / 20, z + (z0 + z1) / 20, Math.hypot(x1 - x0, z1 - z0) / 20)) {
          const steps = Math.ceil(this.lengths[e] / 3)
          for (let k = 0; k <= steps; k++) {
            const [px, pz] = [(ax[e] + ((bx[e] - ax[e]) * k) / steps - x) * 10, (az[e] + ((bz[e] - az[e]) * k) / steps - z) * 10]
            if (inside(p, px, pz)) this.shut[e] = 1
          }
        }
      }
      yield
    }
  }

  /** Whether a main road is half of a dual carriageway, with the other half running back alongside. As in src/traffic.ts. */
  private paired(raw: Lines, near: Squares, i: number): boolean {
    const [x, z] = [(raw.ax[i] + raw.bx[i]) / 2, (raw.az[i] + raw.bz[i]) / 2]
    const [dx, dz] = [raw.bx[i] - raw.ax[i], raw.bz[i] - raw.az[i]]
    const long = Math.hypot(dx, dz) || 1
    for (const u of [-SQUARE, 0, SQUARE]) {
      for (const v of [-SQUARE, 0, SQUARE]) {
        for (const j of near.around(x + u, z + v)) {
          if (this.styles[raw.style[j]].kind !== 1) continue
          const { t, distance, length } = closest(raw, j, x, z)
          if (distance < 5 || distance > 32 || t <= 0 || t >= 1) continue
          if ((dx * (raw.bx[j] - raw.ax[j]) + dz * (raw.bz[j] - raw.az[j])) / (long * length) < -0.95) return true
        }
      }
    }
    return false
  }

  /**
   * Find what can be driven both to and from, starting from a main road in the middle of the city. The two sides of a
   * hairpin look like a dual carriageway, so a road that would be cut off by being one-way is taken to go both ways.
   */
  private *connect(): Generator<void> {
    const { edges, a, b, oneWay } = this
    const count = this.first.length - 1
    let hub = 0
    for (let e = 0, nearest = Infinity; e < edges.count; e++) {
      const away = this.styles[edges.style[e]].kind === 1 && !oneWay[e] ? Math.hypot(edges.ax[e], edges.az[e]) : Infinity
      if (away < nearest) [hub, nearest] = [a[e], away]
    }
    for (let round = 0; round < 4; round++) {
      const reached = [new Uint8Array(count), new Uint8Array(count)]
      for (const back of [0, 1]) {
        const seen = reached[back]
        const queue = [hub]
        seen[hub] = 1
        for (let k = 0; k < queue.length; k++) {
          const n = queue[k]
          for (let i = this.first[n]; i < this.first[n + 1]; i++) {
            const e = this.at[i]
            const ahead = a[e] === n
            if (oneWay[e] && ahead === !!back) continue
            const other = ahead ? b[e] : a[e]
            if (seen[other]) continue
            seen[other] = 1
            queue.push(other)
          }
          if (k % 10000 === 0) yield
        }
      }
      this.main = reached[0].map((it, n) => it & reached[1][n])
      yield
      let changed = false
      for (let e = 0; e < edges.count; e++) {
        if (!oneWay[e] || this.styles[edges.style[e]].kind !== 1 || (this.main[a[e]] && this.main[b[e]])) continue
        oneWay[e] = 0
        changed = true
      }
      yield
      if (!changed) break
    }
  }

  private segment(e: number): Segment {
    const { ax, az, bx, bz, style } = this.edges
    return { ...this.styles[style[e]], ax: ax[e], az: az[e], bx: bx[e], bz: bz[e] }
  }

  /** The nearest place on a road that leads anywhere. `good` can turn some down, and by default does so to tunnels and flyovers. */
  snap(x: number, z: number, good: (segment: Segment, oneWay: boolean) => boolean = flat): Stop | null {
    if (!this.squares) return null
    let best = null as Stop | null
    for (let ring = 0; ring < 60; ring++) {
      if (best && best.distance < (ring - 1) * SQUARE) break
      for (let u = -ring; u <= ring; u++) {
        for (let v = -ring; v <= ring; v += Math.abs(u) === ring ? 1 : ring * 2) {
          for (const edge of this.squares.around(x + u * SQUARE, z + v * SQUARE)) {
            const { t, distance, length } = closest(this.edges, edge, x, z)
            if (distance >= (best?.distance ?? Infinity) || !this.main[this.a[edge]] || !this.main[this.b[edge]]) continue
            const s = this.segment(edge)
            if (good(s, !!this.oneWay[edge])) best = { edge, along: t * length, x: s.ax + (s.bx - s.ax) * t, z: s.az + (s.bz - s.az) * t, distance }
          }
        }
      }
    }
    return best
  }

  /**
   * The quickest way between two places. `heading` is the way a car faces, if turning round at once is best avoided.
   * On foot, every road goes both ways.
   */
  route(from: Stop, to: Stop, heading?: number, onFoot = false): Route | null {
    // Searched edge by edge, as turning takes time. Each edge is two states, one for each way along it.
    const { a, b, first, at: joined, edges, lengths } = this
    const states = edges.count * 2
    const search = this.search ??= { seen: new Uint32Array(states), cost: new Float32Array(states), came: new Int32Array(states), number: 0 }
    const { seen, cost, came } = search
    const now = (search.number += 2) // and one more is for those finished with
    const allowed = (state: number) => onFoot || !(state & 1 && this.oneWay[state >> 1])
    const angle = (state: number) => {
      const e = state >> 1
      const way = state & 1 ? -1 : 1
      return Math.atan2((edges.ax[e] - edges.bx[e]) * way, (edges.az[e] - edges.bz[e]) * way)
    }
    const seconds = (state: number) => {
      const { kind, width } = this.styles[edges.style[state >> 1]]
      return lengths[state >> 1] / (PACE[kind] * (width < 5 ? 0.6 : 1))
    }
    const endOf = (state: number) => (state & 1 ? a : b)[state >> 1]
    const quickest = (state: number) => {
      const e = state >> 1
      const [x, z] = state & 1 ? [edges.ax[e], edges.az[e]] : [edges.bx[e], edges.bz[e]]
      return Math.hypot(x - to.x, z - to.z) / PACE[0]
    }
    const along = (stop: Stop, state: number) => (state & 1 ? lengths[stop.edge] - stop.along : stop.along)
    const pay = (turn: number) => (onFoot ? 0 : turn > 2.4 ? AROUND : TURN * Math.max(0, turn - 0.5))
    const open = new Heap()
    /** Look down each road at the end of a stretch, `spent` seconds in. */
    const spread = (state: number, spent: number, mark: number) => {
      const node = endOf(state)
      const facing = angle(state)
      const [start, stop] = [first[node], first[node + 1]]
      for (let i = start; i < stop; i++) {
        const edge = joined[i]
        // Turn round only where the road runs out.
        if (edge === state >> 1 && stop - start > 1) continue
        const next = edge * 2 + (a[edge] === node ? 0 : 1)
        if (!allowed(next) || seen[next] === now + 1) continue
        const total = spent + pay(bend(angle(next) - facing)) + (this.shut[edge] ? SHUT : 0)
        if (seen[next] === now && total >= cost[next]) continue
        seen[next] = now
        cost[next] = total
        came[next] = mark
        const last = edge === to.edge
        open.push(next, total + (last ? seconds(next) * (along(to, next) / lengths[edge]) : seconds(next) + quickest(next)))
      }
    }
    for (const state of [from.edge * 2, from.edge * 2 + 1]) {
      if (!allowed(state)) continue
      const [here, there] = [along(from, state), along(to, state)]
      // On the same stretch, and further along it.
      if (from.edge === to.edge && there >= here) {
        return { legs: [this.leg(state, here, there)], length: there - here, seconds: seconds(state) * ((there - here) / lengths[from.edge]), end: to }
      }
      const start = heading === undefined ? 0 : pay(bend(angle(state) - heading))
      spread(state, start + seconds(state) * (1 - here / lengths[from.edge]), -1 - state)
    }
    let found = -1
    while (open.size && found < 0) {
      const state = open.pop()
      if (seen[state] === now + 1) continue
      seen[state] = now + 1
      if (state >> 1 === to.edge) found = state
      else spread(state, cost[state] + seconds(state), state)
    }
    if (found < 0) return null
    const path = [found]
    for (let state = came[found]; ; state = came[state]) {
      path.push(state < 0 ? -1 - state : state)
      if (state < 0) break
    }
    path.reverse()
    // Going past a building takes no longer. It is only to be avoided.
    const passed = path.reduce((sum, state, i) => sum + (i ? this.shut[state >> 1] : 0), 0) * SHUT
    const legs = path.map((state, i) => this.leg(state, i ? 0 : along(from, state), i === path.length - 1 ? along(to, state) : lengths[state >> 1]))
    return {
      legs, length: legs.reduce((sum, { from, length }) => sum + length - from, 0),
      seconds: cost[found] - passed + seconds(found) * (along(to, found) / lengths[to.edge]), end: to,
    }
  }

  /** One stretch, ending `to` metres along it. */
  private leg(state: number, from: number, to: number): Leg {
    const edge = state >> 1
    const whole = this.lengths[edge]
    const s = this.segment(edge)
    const way = state & 1 ? -1 : 1
    const oneWay = !!this.oneWay[edge]
    const end = (way > 0 ? this.b : this.a)[edge]
    if (to > whole - 0.05) return { segment: s, way, from: Math.min(from, whole), length: whole, oneWay, fork: this.first[end + 1] - this.first[end] > 2 }
    // Shorten it, so that the leg ends where the journey does.
    const long = Math.max(to, 0.1)
    const t = long / whole
    const [dx, dz] = [(s.bx - s.ax) * t, (s.bz - s.az) * t]
    const segment = way > 0 ? { ...s, bx: s.ax + dx, bz: s.az + dz } : { ...s, ax: s.bx - dx, az: s.bz - dz }
    return { segment, way, from: Math.min(from, long), length: long, oneWay }
  }
}

const bend = (angle: number) => Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle)))
const same = (a: Style, b: Style) => a.under === b.under && a.raised === b.raised

function lines(ax: number[], az: number[], bx: number[], bz: number[], style: number[]): Lines {
  return { ax: Float32Array.from(ax), az: Float32Array.from(az), bx: Float32Array.from(bx), bz: Float32Array.from(bz), style: Uint16Array.from(style), count: ax.length }
}

interface Frame { x: number; z: number; wide: number; deep: number }

/** Which lines pass near each square of the map. */
class Squares {
  count: number
  private frame: Frame
  private first: Int32Array
  private items: Int32Array = new Int32Array(0)

  constructor(frame: Frame) {
    this.frame = frame
    this.count = frame.wide * frame.deep
    this.first = new Int32Array(this.count + 1)
  }

  static from({ frame, first, items }: Network['squares']): Squares {
    const squares = new Squares(frame)
    squares.first = first
    squares.items = items
    return squares
  }

  pack(): Network['squares'] {
    const { frame, first, items } = this
    return { frame, first, items }
  }

  square(x: number, z: number): number {
    const { frame } = this
    const [u, v] = [Math.floor((x - frame.x) / SQUARE), Math.floor((z - frame.z) / SQUARE)]
    return u < 0 || v < 0 || u >= frame.wide || v >= frame.deep ? -1 : u * frame.deep + v
  }

  within(square: number): Int32Array {
    return this.items.subarray(this.first[square], this.first[square + 1])
  }

  around(x: number, z: number): Int32Array {
    const square = this.square(x, z)
    return square < 0 ? this.items.subarray(0, 0) : this.within(square)
  }

  *fill({ ax, az, bx, bz, count }: Lines, margin: number): Generator<void> {
    const { first, frame: { deep } } = this
    const each = (i: number, note: (square: number) => void) => {
      const from = this.square(Math.min(ax[i], bx[i]) - margin, Math.min(az[i], bz[i]) - margin)
      const to = this.square(Math.max(ax[i], bx[i]) + margin, Math.max(az[i], bz[i]) + margin)
      for (let u = Math.floor(from / deep); u <= Math.floor(to / deep); u++) for (let v = from % deep; v <= to % deep; v++) note(u * deep + v)
    }
    for (let i = 0; i < count; i++) {
      each(i, (square) => first[square + 1]++)
      if (i % 10000 === 0) yield
    }
    for (let square = 0; square < this.count; square++) first[square + 1] += first[square]
    this.items = new Int32Array(first[this.count])
    const filled = first.slice()
    yield
    for (let i = 0; i < count; i++) {
      each(i, (square) => (this.items[filled[square]++] = i))
      if (i % 10000 === 0) yield
    }
  }
}

function closest({ ax, az, bx, bz }: Lines, i: number, x: number, z: number) {
  const [dx, dz] = [bx[i] - ax[i], bz[i] - az[i]]
  const square = dx * dx + dz * dz || 1
  const t = Math.min(Math.max(((x - ax[i]) * dx + (z - az[i]) * dz) / square, 0), 1)
  return { t, distance: Math.hypot(x - ax[i] - dx * t, z - az[i] - dz * t), length: Math.sqrt(square) }
}

/** The part of a line within a square about the middle, or an oblong `deep` from its middle to its far side. */
function clip(ax: number, az: number, bx: number, bz: number, half: number, deep = half): [number, number, number, number] | null {
  let [t0, t1] = [0, 1]
  for (const [a, d, reach] of [[ax, bx - ax, half], [az, bz - az, deep]]) {
    if (!d) {
      if (Math.abs(a) > reach) return null
      continue
    }
    const [p, q] = [(-reach - a) / d, (reach - a) / d]
    t0 = Math.max(t0, Math.min(p, q))
    t1 = Math.min(t1, Math.max(p, q))
  }
  return t1 - t0 > 1e-6 ? [ax + (bx - ax) * t0, az + (bz - az) * t0, ax + (bx - ax) * t1, az + (bz - az) * t1] : null
}

function inside(ring: Int16Array, x: number, z: number): boolean {
  let odd = false
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    if (ring[i + 1] > z !== ring[j + 1] > z && x < ((ring[j] - ring[i]) * (z - ring[i + 1])) / (ring[j + 1] - ring[i + 1]) + ring[i]) odd = !odd
  }
  return odd
}

/** What to look at next: always the least. */
class Heap {
  private items: number[] = []
  private costs: number[] = []

  get size() {
    return this.items.length
  }

  push(item: number, cost: number) {
    let i = this.items.push(item) - 1
    this.costs.push(cost)
    while (i) {
      const up = (i - 1) >> 1
      if (this.costs[up] <= cost) break
      this.items[i] = this.items[up]
      this.costs[i] = this.costs[up]
      i = up
    }
    this.items[i] = item
    this.costs[i] = cost
  }

  pop(): number {
    const top = this.items[0]
    const item = this.items.pop()!
    const cost = this.costs.pop()!
    const n = this.items.length
    if (!n) return top
    let i = 0
    for (;;) {
      let down = i * 2 + 1
      if (down >= n) break
      if (down + 1 < n && this.costs[down + 1] < this.costs[down]) down++
      if (this.costs[down] >= cost) break
      this.items[i] = this.items[down]
      this.costs[i] = this.costs[down]
      i = down
    }
    this.items[i] = item
    this.costs[i] = cost
    return top
  }
}
