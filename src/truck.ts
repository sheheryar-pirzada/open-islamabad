/**
 * The painted lorries of Pakistan: an old round-nosed cab, a carved crown over it, and wooden sides covered in
 * pictures, with chains hanging from the bumper. Made by eye, without a maker's name or a real number. They face -z and
 * stand on the ground, like the cars.
 */
import type { BufferGeometry } from 'three'
import { BLACK, CHROME, PAINT, RUBBER, Shaping, STEEL, type Finish, type P } from './shaping.ts'
import { BLANK, patch, TRUCKS, type Painting } from './truck-art.ts'

export const FRONT = -2.75
export const REAR = 1.9 // the axles
export const TRACK = 0.96
export const RADIUS = 0.5

const WIDE = 1.2 // half the body
const [FLOOR, TOP] = [1.15, 3.2]
const [AHEAD, BEHIND] = [-1.8, 3.85] // the ends of the body
const GLASS: Finish = { colour: '#1a2226', shine: 1 }
const WOOD: Finish = { colour: '#6b4a2d', shine: 0.1 }
const YELLOW: Finish = { colour: '#f1bd1c', shine: 0.6 }
const GOLD: Finish = { colour: '#e2b52a', shine: 0.7 }
const LENS: Finish = { colour: '#f3f1e4', shine: 1 }
const RED: Finish = { colour: '#a8161a', shine: 0.8 }

/** By name, as for the models from Blender: truck-0 and truck-1. */
export function makeTrucks(): Map<string, BufferGeometry> {
  const shapes = new Map<string, BufferGeometry>()
  shapes.set('truck-wheel', wheel(new Shaping(1, BLANK)).done())
  for (let truck = 0; truck < TRUCKS; truck++) {
    shapes.set(`truck-${truck}-body`, body(new Shaping(1, BLANK), truck).done())
    const far = body(new Shaping(0.3, BLANK), truck, true)
    for (const z of [FRONT, REAR]) far.both((side) => far.rod([side * 0.75, RADIUS, z], [side * 1.1, RADIUS, z], RADIUS, RUBBER, RADIUS, 40))
    shapes.set(`truck-${truck}-far`, far.done())
  }
  return shapes
}

/** Its outer face points to +x. */
function wheel(s: Shaping): Shaping {
  const all = Math.PI * 2
  s.hoop([0, 0, 0], [[-0.13, 0.3], [-0.15, 0.4], [-0.13, 0.48], [-0.08, 0.5], [0.08, 0.5], [0.13, 0.48], [0.15, 0.4], [0.13, 0.3]], 0, all, RUBBER, 36)
  s.hoop([0, 0, 0], [[0.125, 0.31], [0.13, 0.29], [0.07, 0.25]], 0, all, YELLOW, 30)
  s.rod([0.02, 0, 0], [0.075, 0, 0], 0.26, { colour: '#b3221f', shine: 0.6 }, 0.25, 30)
  s.rod([0.07, 0, 0], [0.16, 0, 0], 0.09, CHROME, 0.05, 16)
  for (let k = 0; k < 8; k++) {
    const [y, z] = [Math.cos((k / 8) * all) * 0.17, Math.sin((k / 8) * all) * 0.17]
    s.rod([0.07, y, z], [0.1, y, z], 0.018, CHROME, 0.018, 6)
  }
  return s
}

function body(s: Shaping, truck: number, far = false): Shaping {
  const art = (name: Painting, from = 0, to = 1) => patch(truck, name, from, to)
  /** A picture on a side, as seen from there, from the front end to the back. */
  const beside = (side: number, x: number, [y0, y1]: [number, number], [z0, z1]: [number, number], name: Painting, from = 0, to = 1) => {
    const corners: [P, P, P, P] = side < 0
      ? [[-x, y0, z0], [-x, y0, z1], [-x, y1, z1], [-x, y1, z0]]
      : [[x, y0, z1], [x, y0, z0], [x, y1, z0], [x, y1, z1]]
    s.panel(corners, art(name, from, to))
  }

  // What it all stands on.
  s.box([-0.45, 0.45], [0.75, 0.95], [-3.6, 3.75], BLACK)
  s.both((side) => {
    s.rod([side * 0.55, RADIUS, REAR], [side * 0.8, RADIUS, REAR], 0.48, RUBBER, 0.48, 28) // the inner of each pair of wheels behind
    s.loft([{ z: -0.7, x: side * 0.85, y: 0.72, wide: 0.22, high: 0.22 }, { z: 0.35, x: side * 0.85, y: 0.72, wide: 0.22, high: 0.22 }], 3, STEEL, 16)
  })
  s.rod([-0.8, RADIUS, REAR], [0.8, RADIUS, REAR], 0.1, BLACK).rod([-0.8, RADIUS, FRONT], [0.8, RADIUS, FRONT], 0.06, BLACK)

  // The cab.
  s.loft([{ z: -3.76, y: 1.32, wide: 0.6, high: 0.3 }, { z: -3.7, y: 1.36, wide: 0.72, high: 0.38 }, { z: -3.45, y: 1.41, wide: 0.8, high: 0.44 }, { z: -2.95, y: 1.45, wide: 0.92, high: 0.5 }], 3.6, PAINT, 28)
  s.loft([{ z: -3.08, y: 1.72, wide: 0.97, high: 0.74 }, { z: -3.0, y: 1.72, wide: 1.04, high: 0.8 }, { z: AHEAD, y: 1.72, wide: 1.05, high: 0.8 }], 9, PAINT, 32)
  s.both((side) => {
    s.hoop([side * 0.97, RADIUS, FRONT], [[-0.2, 0.55], [-0.19, 0.6], [0.17, 0.6], [0.2, 0.55]], -1.35, 1.45, PAINT)
    s.box([side * 0.49 - 0.43, side * 0.49 + 0.43], [1.86, 2.36], [-3.1, -3.06], GLASS)
    s.box([side * 1.052 - 0.012, side * 1.052 + 0.012], [1.86, 2.34], [-2.84, -2.12], GLASS)
    beside(side, 1.062, [1.02, 1.8], [-2.95, -2.0], 'door')
    // Headlamps stand on the wings.
    s.loft([{ z: -3.72, x: side * 0.86, y: 1.3, wide: 0.13, high: 0.13 }, { z: -3.52, x: side * 0.86, y: 1.3, wide: 0.07, high: 0.07 }], 2, CHROME, 18)
    s.ball([side * 0.86, 1.3, -3.72], [0.115, 0.115, 0.035], LENS)
    s.ball([side * 0.86, 1.09, -3.5], [0.05, 0.05, 0.05], { colour: '#e07a18', shine: 0.8 })
    if (!far) {
      s.pipe([[side * 1.05, 2.3, -2.95], [side * 1.32, 2.28, -3.12], [side * 1.34, 1.9, -3.12], [side * 1.05, 1.85, -2.98]], 0.012, CHROME)
      s.box([side * 1.34 - 0.1, side * 1.34 + 0.1], [1.93, 2.26], [-3.15, -3.12], CHROME)
    }
  })
  s.box([-0.5, 0.5], [1.12, 1.52], [-3.785, -3.74], BLACK)
  for (let k = 0; !far && k < 9; k++) s.box([-0.45 + k * 0.105, -0.4 + k * 0.105], [1.13, 1.51], [-3.8, -3.775], CHROME)
  s.box([-1.15, 1.15], [0.62, 0.9], [-3.98, -3.86], CHROME)
  s.panel([[1.13, 0.65, -3.985], [-1.13, 0.65, -3.985], [-1.13, 0.87, -3.985], [1.13, 0.87, -3.985]], art('tape'), 0.8)

  // The crown leans out over the cab, with a wing on each side running back to the body.
  const brow = (across: number, up: number): P => {
    const u = across * 2 - 1
    return [-u * (1.1 + 0.13 * up), 2.5 + up * (0.98 + 0.32 * Math.cos((u * Math.PI) / 2)), -3.12 - 0.62 * up + 0.2 * u * u]
  }
  s.sheet(brow, [18, 6], art('crown'), WOOD)
  s.both((side) => {
    s.sheet((across, up) => {
      // On the left the front is at the left of the picture, and on the right at the right.
      const edge = brow(side < 0 ? 1 : 0, up)
      const back: P = [side * WIDE, 2.5 + up * (TOP - 2.45), AHEAD]
      const t = side < 0 ? across : 1 - across
      return edge.map((from, i) => from + (back[i] - from) * t) as P
    }, [8, 3], art('wing'), WOOD)
  })
  s.box([-1.1, 1.1], [2.48, 2.55], [-3.1, AHEAD], WOOD)
  for (let k = 0; !far && k <= 12; k++) {
    const [x, y, z] = brow(k / 12, 1)
    s.rod([x, y - 0.02, z], [x, y + 0.13, z], 0.03, GOLD, 0.004, 8)
    s.ball([x, y + 0.03, z], [0.035, 0.035, 0.035], k % 2 ? RED : LENS, 8)
  }

  // The body: planks within, and pictures all over the outside.
  s.box([-WIDE, WIDE], [FLOOR - 0.12, FLOOR], [AHEAD, BEHIND], WOOD)
  s.box([-WIDE, WIDE], [FLOOR, TOP], [AHEAD, AHEAD + 0.07], WOOD).box([-WIDE, WIDE], [FLOOR, TOP], [BEHIND - 0.07, BEHIND], WOOD)
  const order: Painting[] = truck ? ['peacock', 'star', 'lake', 'vase', 'star', 'peacock'] : ['lake', 'vase', 'peacock', 'star', 'vase', 'lake']
  const n = 5
  const bay = (BEHIND - AHEAD) / n
  s.both((side) => {
    s.box([side * WIDE - 0.04, side * WIDE + 0.04], [FLOOR, TOP], [AHEAD, BEHIND], WOOD)
    const x = WIDE + 0.046
    for (let k = 0; k < n; k++) {
      const z: [number, number] = [AHEAD + k * bay + 0.045, AHEAD + (k + 1) * bay - 0.045]
      beside(side, x, [1.3, 2.12], z, order[k])
      beside(side, x, [2.26, 2.98], z, order[(k + 3) % order.length])
    }
    for (const [name, y0, y1] of [['border', FLOOR, 1.3], ['border', 2.12, 2.26], ['verse', 2.98, TOP + 0.02], ['skirt', 0.8, FLOOR]] as const) {
      const half = (AHEAD + BEHIND) / 2
      beside(side, x + 0.004, [y0, y1], side < 0 ? [AHEAD, half] : [half, BEHIND], name)
      beside(side, x + 0.004, [y0, y1], side < 0 ? [half, BEHIND] : [AHEAD, half], name)
    }
    s.box([side * WIDE - 0.02, side * WIDE + 0.045], [0.8, FLOOR], [AHEAD, BEHIND], WOOD)
    for (let k = 0; k <= n; k++) {
      const z = AHEAD + k * bay
      s.box([side * (WIDE + 0.06) - 0.03, side * (WIDE + 0.06) + 0.03], [FLOOR, TOP + 0.1], [z - 0.04, z + 0.04], YELLOW)
    }
    // Flaps behind the wheels.
    s.panel([[side * 0.9 - 0.27, 0.16, 3.7], [side * 0.9 + 0.27, 0.16, 3.7], [side * 0.9 + 0.27, 0.8, 3.7], [side * 0.9 - 0.27, 0.8, 3.7]], art('star'))
    s.box([side * 0.9 - 0.27, side * 0.9 + 0.27], [0.16, 0.8], [3.68, 3.695], BLACK)
    s.box([side * 1.0 - 0.1, side * 1.0 + 0.1], [0.92, 1.03], [3.85, 3.9], RED)
  })
  s.panel([[-1.18, 1.18, BEHIND + 0.012], [1.18, 1.18, BEHIND + 0.012], [1.18, TOP, BEHIND + 0.012], [-1.18, TOP, BEHIND + 0.012]], art('tail'))
  s.panel([[-1.18, 0.84, BEHIND + 0.012], [1.18, 0.84, BEHIND + 0.012], [1.18, 1.18, BEHIND + 0.012], [-1.18, 1.18, BEHIND + 0.012]], art('tape'), 0.8)
  s.box([-1.18, 1.18], [0.84, FLOOR], [BEHIND - 0.05, BEHIND], WOOD)

  // The load: a tied sheet on one, and sacks on the other.
  if (!truck) {
    const sheet: Finish = { colour: '#4d5a3c', shine: 0.05 }
    s.loft([[-1.7, 0.4], [-1.2, 0.62], [0.2, 0.7], [1.6, 0.6], [3.2, 0.66], [3.72, 0.42]].map(([z, high]) => ({ z, y: TOP - 0.1, wide: 1.12, high })), 2.8, sheet, 24)
    for (let z = -1.1; !far && z < 3.5; z += 0.9) s.pipe([[-1.24, 3.1, z], [-1.0, 3.55, z], [0, 3.84, z], [1.0, 3.55, z], [1.24, 3.1, z]], 0.012, { colour: '#c9b98d', shine: 0 })
  } else {
    const sack: Finish = { colour: '#cdbb92', shine: 0.02 }
    for (let row = 0; row < 7; row++) {
      for (const [x, y] of [[-0.76, 3.2], [0, 3.22], [0.76, 3.2], [-0.38, 3.5], [0.38, 3.5]]) {
        const z = -1.4 + row * 0.78
        s.loft([{ z: z - 0.36, x, y, wide: 0.26, high: 0.08 }, { z: z - 0.2, x, y, wide: 0.37, high: 0.18 }, { z: z + 0.2, x, y, wide: 0.37, high: 0.18 }, { z: z + 0.36, x, y, wide: 0.26, high: 0.08 }], 2.6, sack, 12)
      }
    }
  }

  // Chains that swing under the bumper.
  for (let k = 0; !far && k <= 34; k++) {
    const x = -1.12 + (k / 34) * 2.24
    const low = 0.34 - 0.06 * Math.abs(Math.sin((k / 34) * Math.PI * 4))
    s.rod([x, 0.63, -3.93], [x, low, -3.93], 0.006, k % 2 ? CHROME : BLACK, 0.006, 4)
    s.ball([x, low, -3.93], [0.018, 0.03, 0.008], GOLD, 6)
  }
  return s
}
