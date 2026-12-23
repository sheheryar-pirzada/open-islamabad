/** The road, walls, underside and piers of a flyover. */
import * as THREE from 'three'
import { THICK, type Flyover } from './flyover.ts'
import { AMBER, ASPHALT } from './ground.ts'
import { concretePicture, Sheet, steps, type Corner } from './tunnel.ts'
import type { Range } from './underpass.ts'
import type { World } from './world.ts'

const STEP = 3 // metres of road in one piece
const PARAPET = 0.95
const WALL = 0.3 // how thick that is
const BUS = 7.4 // metres for both lanes
const LANE = 3.5
const LIFT = 0.03 // over the ground where a ramp begins

export function makeDeck(world: World, fly: Flyover): THREE.Group {
  const { info, length } = fly
  const [ox, oz] = info.start
  const group = new THREE.Group()
  group.position.set(ox, 0, oz)
  const top = (right: number, along: number) => fly.top(...fly.at(right, along)) + LIFT
  const street = (right: number, along: number) => world.bed(...fly.at(right, along))
  const corner = (right: number, along: number, y: number): Corner => {
    const [x, z] = fly.at(right, along)
    return [x - ox, y, z - oz]
  }
  const [concrete, road, lines, amber] = [0, 0, 0, 0].map(() => new Sheet())
  type Edge = (along: number) => number
  type Height = (right: number, along: number) => number
  /** A strip across the way, and one that stands along it. */
  const flat = (sheet: Sheet, l: Edge, r: Edge, a: number, b: number, y: Height) => sheet.quad(
    [corner(l(a), a, y(l(a), a)), corner(r(a), a, y(r(a), a)), corner(r(b), b, y(r(b), b)), corner(l(b), b, y(l(b), b))],
    [[l(a) / 6, a / 6], [r(a) / 6, a / 6], [r(b) / 6, b / 6], [l(b) / 6, b / 6]])
  const wall = (at: Edge, a: number, b: number, low: Height, high: Height) => {
    const [ra, rb] = [at(a), at(b)]
    const y = [low(ra, a), low(rb, b), high(rb, b), high(ra, a)]
    concrete.quad([corner(ra, a, y[0]), corner(rb, b, y[1]), corner(rb, b, y[2]), corner(ra, a, y[3])],
      [[a / 6, 0], [b / 6, 0], [b / 6, (y[2] - y[1]) / 6], [a / 6, (y[3] - y[0]) / 6]])
  }

  const half = info.width / 2
  // Everything across the road, from the left: where it starts, and whether it is driven on.
  const across: [Edge, boolean][] = [
    [(s) => fly.sides(s)[0], false],
    [(s) => fly.roads(s)[0] - half, true],
    [(s) => fly.roads(s)[0], true],
    [(s) => fly.roads(s)[0] + half, false],
    [(s) => fly.bus(s) - BUS / 2, true],
    [(s) => fly.bus(s) + BUS / 2, false],
    [(s) => fly.roads(s)[1] - half, true],
    [(s) => fly.roads(s)[1], true],
    [(s) => fly.roads(s)[1] + half, false],
    [(s) => fly.sides(s)[1], false],
  ]
  // Near the ends the bus lanes are still coming in, and must not fold over the road beside them.
  const edges = across.map(([edge], i): Edge => (i === 5 ? (s) => Math.min(edge(s), across[6][0](s)) : edge))
  const under: Height = (right, along) => top(right, along) - THICK
  const rail: Height = (right, along) => top(right, along) + PARAPET
  const ends = [0, info.slope, length - info.slope, length]
  for (const [k, range] of ends.slice(1).map((to, i): Range => [ends[i], to]).entries()) {
    const aloft = k === 1
    for (const [a, b] of steps(range, STEP)) {
      for (let i = 0; i + 1 < edges.length; i++) flat(across[i][1] ? road : concrete, edges[i], edges[i + 1], a, b, top)
      const walled = fly.rise((a + b) / 2) > 0.3
      for (const [side, inward] of [[0, 1], [1, -1]]) {
        const out: Edge = (s) => fly.sides(s)[side]
        const inside: Edge = (s) => out(s) + inward * WALL
        wall(out, a, b, aloft ? under : (r, s) => street(r, s) - 0.4, walled ? rail : top)
        if (!walled) continue
        wall(inside, a, b, top, rail)
        flat(concrete, out, inside, a, b, rail)
      }
      // Low walls keep the buses' lanes apart.
      if (walled) {
        for (const i of [3, 6]) {
          const from: Edge = (s) => edges[i](s) + (i === 3 ? 0.25 : -0.5)
          const to: Edge = (s) => from(s) + 0.25
          if (Math.abs(edges[i === 3 ? 4 : 5](a) - edges[i](a)) < 0.6) continue
          const curb: Height = (r, s) => top(r, s) + 0.6
          wall(from, a, b, top, curb)
          wall(to, a, b, top, curb)
          flat(concrete, from, to, a, b, curb)
        }
      }
      if (aloft) for (const [i, j] of [[0, 3], [3, 6], [6, 9]]) flat(concrete, edges[i], edges[j], a, b, under)
    }
  }
  // Where each ramp stops and the piers begin.
  for (const s of [info.slope, length - info.slope]) {
    const [l, r] = fly.sides(s)
    for (const [a, b] of steps([l, r], 3)) {
      concrete.quad([corner(a, s, street(a, s) - 0.4), corner(b, s, street(b, s) - 0.4), corner(b, s, under(b, s)), corner(a, s, under(a, s))],
        [[a / 6, 0], [b / 6, 0], [b / 6, 1], [a / 6, 1]])
    }
  }
  const block = (right: number, along: number, w: number, d: number, low: number, high: number) => {
    const ring = [[-w, -d], [w, -d], [w, d], [-w, d]].map(([r, s]) => [right + r / 2, along + s / 2])
    ring.forEach(([r0, s0], i) => {
      const [r1, s1] = ring[(i + 1) % 4]
      concrete.quad([corner(r0, s0, low), corner(r1, s1, low), corner(r1, s1, high), corner(r0, s0, high)], [[0, 0], [0.2, 0], [0.2, 0.9], [0, 0.9]])
    })
    concrete.quad(ring.map(([r, s]) => corner(r, s, low)) as [Corner, Corner, Corner, Corner])
  }
  for (const [right, along] of info.piers) {
    const high = under(right, along)
    block(right, along, 1.5, 1.5, street(right, along) - 0.6, high)
    block(right, along, 7, 1.9, high - 0.9, high + 0.1)
  }
  const mark = (at: Edge, wide: number, a: number, b: number, sheet = lines) =>
    flat(sheet, (s) => at(s) - wide / 2, (s) => at(s) + wide / 2, a, b, (r, s) => top(r, s) + 0.02)
  const lanes = Math.round(info.width / LANE)
  for (let a = 2; a + 3 < length; a += 7) {
    for (const k of [0, 1]) for (let n = 1; n < lanes; n++) mark((s) => fly.roads(s)[k] + (n / lanes - 0.5) * info.width, 0.3, a, a + 3)
    mark((s) => fly.bus(s), 0.2, a, a + 3)
  }

  for (const [a, b] of steps([0, length], STEP)) {
    for (const k of [0, 1]) for (const edge of [-1, 1]) mark((s) => fly.roads(s)[k] + edge * (half - 0.45), 0.2, a, b, amber)
  }

  const side = THREE.DoubleSide
  const paints = [[lines, '#c4c2ba'], [amber, AMBER]] as const
  const paint = paints.map(([sheet, color]) => sheet.mesh(new THREE.MeshLambertMaterial({ color, side, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })))
  for (const mesh of paint) {
    mesh.userData.solid = null
    mesh.castShadow = false
  }
  group.add(concrete.mesh(new THREE.MeshLambertMaterial({ map: concretePicture(), side })), road.mesh(new THREE.MeshLambertMaterial({ color: ASPHALT, side })), ...paint)
  return group
}
