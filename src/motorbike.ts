/**
 * The small 70 cc motorbike that Pakistan rides. Its lines are measured from pictures of the real one, at its published
 * size, without the maker's name or badge. It faces -z and stands on the ground, like the cars. Riders are in src/riders.ts.
 */
import type { BufferGeometry, Matrix4 } from 'three'
import { CLEAR, LIVERY, NUMBER, seventy } from './motorbike-art.ts'
import { BLACK, CHROME, PAINT, RUBBER, Shaping, STEEL, type Finish, type P, type Slice } from './shaping.ts'

export const FRONT = -0.6
export const REAR = 0.6 // the axles
export const RADIUS = 0.27
const HEAD = -0.42 // where the steering turns, in metres behind the middle

const LENS: Finish = { colour: '#e9edf0', shine: 1 }
const AMBER: Finish = { colour: '#e8780f', shine: 0.9 }
const RED: Finish = { colour: '#b5101a', shine: 0.9 }
const SEAT: Finish = { colour: '#141416', shine: 0.3 }
const ALLOY: Finish = { colour: '#878c8f', shine: 1.22 }
const DARK: Finish = { colour: '#0d0e0f', shine: 0.3 }
const WIRE: Finish = { colour: '#b4b8ba', shine: 0.8 }

const all = Math.PI * 2
/** Slices by z, top and bottom, as read off a side view. */
const profile = (rows: [z: number, top: number, bottom: number, wide: number][]): Slice[] =>
  rows.map(([z, top, bottom, wide]) => ({ z, y: (top + bottom) / 2, high: (top - bottom) / 2, wide }))

/** Where the fork, the bars and the front wheel go as they turn to the left, by an angle in radians. */
export const turned = (angle: number, out: Matrix4) =>
  out.makeRotationY(angle).setPosition(-Math.sin(angle) * HEAD, 0, HEAD - Math.cos(angle) * HEAD)

/** By name, as for the models from Blender: the wheel, what steers, and the rest. */
export function makeMotorbikes(): Map<string, BufferGeometry> {
  return new Map([
    ['bike-wheel', wheel(new Shaping(1, CLEAR)).done()],
    ['bike-fork', fork(new Shaping(1, CLEAR)).done()],
    ['bike-body', frame(new Shaping(1, CLEAR)).done()],
  ])
}

/** All of it, for far away, painted in a colour of its own, or with `tinted` in that of each instance. */
export function farMotorbike(s: Shaping, colour: string, tinted = false): Shaping {
  const paint = { ...PAINT, colour, paint: tinted }
  s.loft(TANK, 2.8, paint, 14).loft(SADDLE, 3, SEAT, 12)
  s.both((side) => {
    s.plate(COVER, side < 0 ? [-0.115, -0.085] : [0.085, 0.115], paint, 0)
    s.rod([side * 0.085, 0.806, -0.34], [side * 0.085, RADIUS, FRONT], 0.022, STEEL)
    s.rod([side * 0.135, 0.64, 0.44], [side * 0.115, 0.29, 0.59], 0.024, CHROME)
  })
  s.box([-0.09, 0.09], [0.2, 0.42], [-0.2, 0.14], ALLOY)
  s.rod([0.13, 0.19, 0.2], [0.15, 0.235, 0.79], 0.035, CHROME)
  s.box([-0.065, 0.065], [0.76, 0.96], [-0.5, -0.38], BLACK)
  s.pipe([[-0.36, 0.967, -0.17], [-0.12, 0.93, -0.3], [0.12, 0.93, -0.3], [0.36, 0.967, -0.17]], 0.013, BLACK)
  for (const [z, from, to] of [[FRONT, -1.5, 0.76], [REAR, -1.25, 1.3]]) {
    s.hoop([0, RADIUS, z], [[-0.03, 0.2], [-0.03, 0.27], [0.03, 0.27], [0.03, 0.2]], 0, all, RUBBER, 24)
    s.hoop([0, RADIUS, z], [[-0.05, 0.3], [0, 0.33], [0.05, 0.3]], from, to, CHROME, 14)
  }
  return s.box([-0.045, 0.045], [0.607, 0.68], [0.82, 0.91], RED)
}

const TANK = profile([[0.17, 0.69, 0.636, 0.055], [0.147, 0.714, 0.634, 0.078], [0.09, 0.755, 0.631, 0.092], [0.034, 0.787, 0.627, 0.103], [-0.023, 0.804, 0.623, 0.112],
  [-0.121, 0.818, 0.616, 0.119], [-0.192, 0.814, 0.611, 0.118], [-0.248, 0.793, 0.609, 0.11], [-0.285, 0.758, 0.613, 0.096], [-0.308, 0.725, 0.635, 0.076], [-0.32, 0.7, 0.662, 0.045]])
const SADDLE = profile([[0.775, 0.79, 0.73, 0.075], [0.76, 0.814, 0.717, 0.1], [0.697, 0.826, 0.7, 0.122], [0.584, 0.802, 0.67, 0.13], [0.492, 0.794, 0.656, 0.131], [0.429, 0.784, 0.645, 0.13],
  [0.358, 0.772, 0.637, 0.127], [0.259, 0.768, 0.634, 0.12], [0.189, 0.77, 0.64, 0.112], [0.133, 0.773, 0.69, 0.106], [0.09, 0.776, 0.745, 0.092], [0.075, 0.773, 0.76, 0.07]])
const COVER: [number, number][] = [[0.443, 0.614], [0.013, 0.617], [0.008, 0.591], [0.045, 0.513], [0.147, 0.459], [0.259, 0.474], [0.316, 0.519]]

/** About the x axis, with its middle at 0. */
function wheel(s: Shaping): Shaping {
  // The tyre has grooves, and a line where the tread ends.
  s.hoop([0, 0, 0], [[-0.021, 0.198], [-0.029, 0.212], [-0.034, 0.233], [-0.0315, 0.25], [-0.026, 0.259], [-0.021, 0.265], [-0.018, 0.2675], [-0.015, 0.264], [-0.011, 0.264], [-0.008, 0.2695],
    [0.008, 0.2695], [0.011, 0.264], [0.015, 0.264], [0.018, 0.2675], [0.021, 0.265], [0.026, 0.259], [0.0315, 0.25], [0.034, 0.233], [0.029, 0.212], [0.021, 0.198]], 0, all, RUBBER, 44, false)
  s.hoop([0, 0, 0], [[-0.024, 0.201], [-0.025, 0.195], [-0.017, 0.188], [-0.012, 0.181], [0, 0.178], [0.012, 0.181], [0.017, 0.188], [0.025, 0.195], [0.024, 0.201]], 0, all, CHROME, 44)
  // The drum, with a flange on each side for the spokes.
  s.rod([-0.052, 0, 0], [0.052, 0, 0], 0.062, ALLOY, 0.062, 28)
  s.both((side) => {
    s.rod([side * 0.036, 0, 0], [side * 0.044, 0, 0], 0.074, ALLOY, 0.074, 28)
    s.rod([side * 0.05, 0, 0], [side * 0.06, 0, 0], 0.056, STEEL, 0.045, 24)
    s.rod([side * 0.05, 0, 0], [side * 0.078, 0, 0], 0.017, STEEL, 0.017, 12)
  })
  for (let k = 0; k < 36; k++) {
    // Each leans the other way from the next, and they leave the two sides of the hub in turn.
    const [a, b] = [(k / 36) * all, (k / 36) * all + (k % 4 < 2 ? 0.75 : -0.75)]
    s.rod([k % 2 ? 0.04 : -0.04, Math.cos(b) * 0.069, Math.sin(b) * 0.069], [k % 2 ? 0.006 : -0.006, Math.cos(a) * 0.183, Math.sin(a) * 0.183], 0.0016, WIRE, 0.0016, 4)
  }
  return s.rod([0.004, 0.18, 0], [0.004, 0.158, 0], 0.004, BLACK, 0.003, 6) // the valve
}

/** What turns with the front wheel. */
function fork(s: Shaping): Shaping {
  const [top, axle]: P[] = [[0, 0.806, -0.345], [0, RADIUS - 0.012, FRONT]]
  const along = (t: number, x: number): P => [x, top[1] + (axle[1] - top[1]) * t, top[2] + (axle[2] - top[2]) * t]
  s.both((side) => {
    const x = side * 0.083
    s.rod(along(-0.04, x), along(0.36, x), 0.027, PAINT, 0.025, 16)
    s.rod(along(0.36, x), along(0.385, x), 0.029, BLACK, 0.029, 16)
    s.rod(along(0.38, x), along(0.62, x), 0.0165, CHROME, 0.0165, 14)
    s.rod(along(0.6, x), along(1.0, x), 0.0215, ALLOY, 0.0195, 16)
    s.rod(along(0.595, x), along(0.625, x), 0.0245, ALLOY, 0.0245, 16)
    s.ball(along(1.0, x), [0.021, 0.027, 0.027], ALLOY, 14)
    s.rod([side * 0.095, RADIUS, FRONT], [side * 0.112, RADIUS, FRONT], 0.014, STEEL, 0.012, 8)
    s.box([side * 0.11 - 0.003, side * 0.11 + 0.003], [0.635, 0.665], [-0.468, -0.43], AMBER)
    // Stays that hold the mudguard.
    s.rod(along(0.66, side * 0.07), [side * 0.052, 0.565, -0.655], 0.006, CHROME, 0.006, 6)
    s.rod(along(0.68, side * 0.068), [side * 0.05, 0.5, -0.41], 0.006, CHROME, 0.006, 6)
  })
  s.box([-0.105, 0.105], [0.79, 0.812], [-0.385, -0.315], ALLOY)
  // Across the front, where the maker's name would be.
  s.loft([{ z: -0.5, y: 0.672, wide: 0.075, high: 0.017 }, { z: -0.485, y: 0.675, wide: 0.102, high: 0.026 }, { z: -0.41, y: 0.69, wide: 0.108, high: 0.028 }], 4, BLACK, 20)
  s.rod([0, 0.728, -0.44], [0, 0.72, -0.472], 0.036, BLACK, 0.036, 18).rod([0, 0.72, -0.47], [0, 0.719, -0.477], 0.031, CHROME, 0.026, 18) // the horn
  s.hoop([0, RADIUS, FRONT], [[-0.056, 0.283], [-0.057, 0.292], [-0.05, 0.306], [-0.032, 0.319], [0, 0.325], [0.032, 0.319], [0.05, 0.306], [0.057, 0.292], [0.056, 0.283]], -1.52, 0.78, CHROME, 26)
  s.skin((across, up) => [(across - 0.5) * (0.1 + 0.02 * (1 - up)), 0.18 + up * 0.125, -0.222 - up * 0.058], [2, 1], RUBBER, true)

  // A square lamp in a black bowl, and the dials in a box over it.
  s.loft([{ z: -0.375, y: 0.815, wide: 0.035, high: 0.03 }, { z: -0.395, y: 0.817, wide: 0.058, high: 0.047 }, { z: -0.44, y: 0.819, wide: 0.072, high: 0.058 }, { z: -0.492, y: 0.82, wide: 0.077, high: 0.063 }], 4.2, BLACK, 28)
  s.loft([{ z: -0.489, y: 0.82, wide: 0.0785, high: 0.0645 }, { z: -0.503, y: 0.82, wide: 0.079, high: 0.065 }, { z: -0.508, y: 0.82, wide: 0.074, high: 0.06 }], 4.6, CHROME, 32)
  s.loft([{ z: -0.505, y: 0.82, wide: 0.07, high: 0.056 }, { z: -0.514, y: 0.82, wide: 0.066, high: 0.052 }, { z: -0.52, y: 0.82, wide: 0.05, high: 0.038 }], 4.4, LENS, 28)
  s.loft([{ z: -0.33, y: 0.94, wide: 0.066, high: 0.03 }, { z: -0.35, y: 0.932, wide: 0.08, high: 0.043 }, { z: -0.42, y: 0.918, wide: 0.08, high: 0.043 }, { z: -0.446, y: 0.905, wide: 0.066, high: 0.03 }], 4.4, BLACK, 26)
  s.both((side) => {
    s.rod([side * 0.034, 0.948, -0.333], [side * 0.034, 0.952, -0.322], 0.027, CHROME, 0.027, 20)
    s.rod([side * 0.034, 0.951, -0.324], [side * 0.034, 0.9525, -0.3195], 0.024, { colour: '#dfe3e0', shine: 0.9 }, 0.024, 20)
  })

  // The bars, and what is on them.
  s.pipe([[-0.372, 0.966, -0.135], [-0.25, 0.969, -0.205], [-0.165, 0.955, -0.262], [-0.1, 0.88, -0.318], [-0.05, 0.845, -0.33], [0.05, 0.845, -0.33], [0.1, 0.88, -0.318], [0.165, 0.955, -0.262], [0.25, 0.969, -0.205], [0.372, 0.966, -0.135]], 0.011, CHROME, 12)
  s.both((side) => {
    const on = (t: number): P => [side * (0.25 + 0.122 * t), 0.969 - 0.003 * t, -0.205 + 0.07 * t]
    s.rod(on(0.08), on(1.02), 0.0165, RUBBER, 0.0165, 14).rod(on(0.0), on(0.08), 0.021, RUBBER, 0.021, 14).rod(on(0.98), on(1.04), 0.0195, RUBBER, 0.0195, 14)
    s.rod(on(-0.32), on(-0.02), 0.021, BLACK, 0.021, 12)
    s.ball(on(-0.2), [0.026, 0.024, 0.02], BLACK, 12)
    s.pipe([[side * 0.215, 0.965, -0.243], [side * 0.255, 0.958, -0.262], [side * 0.32, 0.952, -0.232], [side * 0.372, 0.953, -0.196]], 0.0055, ALLOY, 8)
    s.ball([side * 0.372, 0.953, -0.196], [0.008, 0.008, 0.008], ALLOY, 8)
    // Mirrors.
    s.pipe([[side * 0.21, 0.975, -0.24], [side * 0.215, 1.02, -0.248], [side * 0.25, 1.075, -0.262], [side * 0.285, 1.112, -0.27]], 0.0052, BLACK, 8)
    s.loft([{ z: -0.292, x: side * 0.325, y: 1.137, wide: 0.03, high: 0.02 }, { z: -0.284, x: side * 0.325, y: 1.137, wide: 0.052, high: 0.037 }, { z: -0.262, x: side * 0.325, y: 1.137, wide: 0.063, high: 0.045 }], 2.6, BLACK, 22)
    s.loft([{ z: -0.2625, x: side * 0.325, y: 1.137, wide: 0.057, high: 0.04 }, { z: -0.26, x: side * 0.325, y: 1.137, wide: 0.056, high: 0.039 }], 2.6, { colour: '#7f97a8', shine: 1 }, 22)
    // Indicators.
    s.rod([side * 0.07, 0.79, -0.445], [side * 0.115, 0.79, -0.447], 0.009, BLACK, 0.009, 8)
    s.loft([{ z: -0.478, x: side * 0.14, y: 0.79, wide: 0.024, high: 0.017 }, { z: -0.466, x: side * 0.14, y: 0.79, wide: 0.031, high: 0.023 }, { z: -0.44, x: side * 0.139, y: 0.79, wide: 0.027, high: 0.02 }], 3, AMBER, 16)
    // Cables to the engine and the front brake.
    s.pipe([[side * 0.2, 0.965, -0.255], [side * 0.13, 0.93, -0.36], [side * 0.05, 0.84, -0.375], [side * 0.03, 0.72, -0.35], [side * 0.03, 0.62, -0.28]], 0.0038, DARK, 6)
  })
  return s.pipe([[0.18, 0.96, -0.27], [0.11, 0.86, -0.39], [0.09, 0.66, -0.4], [0.075, 0.45, -0.42], [0.066, 0.3, -0.53]], 0.0042, DARK, 6)
}

function frame(s: Shaping): Shaping {
  s.loft(TANK, 2.8, PAINT, 44, LIVERY)
  s.rod([0, 0.812, -0.152], [0, 0.823, -0.152], 0.036, CHROME, 0.034, 22).rod([0, 0.823, -0.152], [0, 0.838, -0.152], 0.026, CHROME, 0.023, 22)
  s.loft(SADDLE, 3.1, SEAT, 34)
  // A strap across, and piping where the two halves of the seat meet.
  s.skin((across, up) => {
    const a = -0.25 + across * (Math.PI + 0.5)
    const [z, w, h] = [0.44 + up * 0.028, 0.1325, 0.0725]
    return [Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.645 * w, 0.7165 + Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** 0.645 * h, z]
  }, [26, 1], DARK, true)
  // The painted tail under the seat.
  s.loft(profile([[0.822, 0.755, 0.71, 0.06], [0.81, 0.765, 0.702, 0.084], [0.753, 0.735, 0.668, 0.107], [0.626, 0.7, 0.643, 0.113], [0.457, 0.66, 0.627, 0.108]]), 3.4, PAINT, 24)

  // The frame, which is a pressed spine that comes down behind the engine.
  s.loft(profile([[-0.33, 0.78, 0.68, 0.032], [-0.2, 0.68, 0.585, 0.035], [0, 0.66, 0.56, 0.035], [0.3, 0.66, 0.6, 0.035], [0.7, 0.72, 0.67, 0.035]]), 4, DARK, 12)
  s.rod([0, 0.835, -0.325], [0, 0.66, -0.4], 0.03, DARK, 0.03, 14)
  s.plate([[0.05, 0.6], [0.0, 0.58], [0.03, 0.41], [0.07, 0.3], [0.17, 0.25], [0.21, 0.29], [0.19, 0.45], [0.2, 0.6]], [-0.055, 0.055], DARK)
  s.both((side) => {
    const [a, b] = side < 0 ? [-0.118, -0.082] : [0.082, 0.118]
    s.plate(COVER, [a, b], PAINT, 0.011, LIVERY)
    s.lettering((t, u) => [side * 0.1185, 0.571 + u * 0.036, side > 0 ? 0.385 - t * 0.075 : 0.31 + t * 0.075], seventy)
    s.plate([[0.274, 0.482], [0.147, 0.462], [0.045, 0.517], [0.003, 0.592], [-0.006, 0.55], [0.013, 0.464], [0.041, 0.386], [0.189, 0.391]], [a + (side < 0 ? 0.008 : 0), b - (side < 0 ? 0 : 0.008)], BLACK, 0.006)
    s.rod([side * 0.117, 0.422, 0.115], [side * 0.12, 0.422, 0.115], 0.011, DARK, 0.011, 12)
    // Shock absorbers, painted above and bright below.
    const [high, low]: P[] = [[side * 0.137, 0.638, 0.445], [side * 0.118, 0.292, 0.592]]
    const at = (t: number): P => [high[0] + (low[0] - high[0]) * t, high[1] + (low[1] - high[1]) * t, high[2] + (low[2] - high[2]) * t]
    s.rod(at(0.0), at(0.42), 0.027, PAINT, 0.027, 18).rod(at(0.41), at(0.86), 0.0215, CHROME, 0.0215, 18).rod(at(0.86), at(1), 0.013, STEEL)
    s.rod([side * 0.1, 0.638, 0.445], [side * 0.17, 0.638, 0.445], 0.013, CHROME, 0.011, 14).rod([side * 0.09, 0.292, 0.592], [side * 0.142, 0.292, 0.592], 0.013, CHROME, 0.011, 14)
    // The arm that holds the wheel, and pegs.
    s.plate([[0.18, 0.31], [0.18, 0.272], [0.64, 0.246], [0.655, 0.27], [0.62, 0.3]], side < 0 ? [-0.093, -0.072] : [0.072, 0.093], DARK, 0.004)
    s.rod([side * 0.05, 0.226, 0.069], [side * 0.17, 0.23, 0.069], 0.011, BLACK, 0.011, 10).rod([side * 0.165, 0.232, 0.069], [side * 0.262, 0.236, 0.069], 0.02, RUBBER, 0.018, 12)
    s.rod([side * 0.09, 0.325, 0.385], [side * 0.15, 0.325, 0.385], 0.01, BLACK, 0.01, 10).rod([side * 0.145, 0.327, 0.385], [side * 0.25, 0.33, 0.385], 0.018, RUBBER, 0.016, 12)
  })
  s.hoop([0, RADIUS, REAR], [[-0.06, 0.286], [-0.061, 0.31], [-0.054, 0.33], [-0.034, 0.342], [0, 0.347], [0.034, 0.342], [0.054, 0.33], [0.061, 0.31], [0.06, 0.286]], -1.27, 1.33, CHROME, 30)
  s.skin((across, up) => [(across - 0.5) * (0.15 - 0.03 * up), 0.275 + up * 0.12, 0.99 - up * 0.066], [2, 1], RUBBER, true)

  engine(s)

  // Exhaust: down from the front of the engine, back below it, and out along the right.
  s.pipe([[0.0, 0.335, -0.205], [0.02, 0.27, -0.215], [0.055, 0.205, -0.17], [0.095, 0.178, -0.05], [0.122, 0.18, 0.08], [0.132, 0.19, 0.23]], 0.0145, CHROME, 14)
  s.loft([[0.2, 0.0155, 0.19], [0.26, 0.029, 0.196], [0.3, 0.031, 0.199], [0.7, 0.0375, 0.233], [0.712, 0.0395, 0.234], [0.76, 0.038, 0.238], [0.8, 0.026, 0.241], [0.806, 0.018, 0.241]]
    .map(([z, r, y]) => ({ z, x: 0.133 + (z - 0.2) * 0.03, y, wide: r, high: r })), 2, CHROME, 24)
  s.rod([0.152, 0.241, 0.8], [0.152, 0.241, 0.811], 0.012, DARK, 0.012, 12)

  // The back: a rail to hold, the lamp, and the plate.
  s.pipe([[-0.115, 0.615, 0.5], [-0.119, 0.632, 0.7], [-0.117, 0.69, 0.785], [-0.108, 0.8, 0.808], [-0.085, 0.855, 0.8], [0, 0.862, 0.795], [0.085, 0.855, 0.8], [0.108, 0.8, 0.808], [0.117, 0.69, 0.785], [0.119, 0.632, 0.7], [0.115, 0.615, 0.5]], 0.0098, CHROME, 12)
  s.loft([{ z: 0.755, y: 0.64, wide: 0.04, high: 0.024 }, { z: 0.8, y: 0.64, wide: 0.05, high: 0.032 }, { z: 0.83, y: 0.642, wide: 0.055, high: 0.036 }], 4, BLACK, 18)
  s.loft([{ z: 0.829, y: 0.643, wide: 0.058, high: 0.037 }, { z: 0.885, y: 0.648, wide: 0.057, high: 0.036 }, { z: 0.905, y: 0.65, wide: 0.05, high: 0.029 }], 4.4, RED, 24)
  s.plate([[0.79, 0.61], [0.85, 0.6], [0.885, 0.44], [0.875, 0.43], [0.83, 0.54]], [-0.022, 0.022], BLACK, 0.003)
  s.skin((across, up) => [(across - 0.5) * 0.15, 0.44 + up * 0.095, 0.891 - up * 0.018], [1, 1], PAINT, false, NUMBER)
  s.skin((across, up) => [(0.5 - across) * 0.15, 0.44 + up * 0.095, 0.887 - up * 0.018], [1, 1], BLACK)
  return s.both((side) => {
    s.rod([side * 0.03, 0.577, 0.825], [side * 0.105, 0.577, 0.84], 0.009, BLACK, 0.009, 8)
    s.loft([{ z: 0.822, x: side * 0.13, y: 0.577, wide: 0.026, high: 0.02 }, { z: 0.85, x: side * 0.131, y: 0.577, wide: 0.031, high: 0.023 }, { z: 0.862, x: side * 0.131, y: 0.577, wide: 0.024, high: 0.017 }], 3, AMBER, 16)
  })
}

/** It hangs from the frame, with its one cylinder lying almost flat. */
function engine(s: Shaping) {
  s.loft(profile([[-0.1, 0.38, 0.245, 0.055], [-0.078, 0.395, 0.222, 0.074], [0.0, 0.392, 0.205, 0.08], [0.11, 0.372, 0.21, 0.078], [0.145, 0.35, 0.235, 0.055]]), 4, ALLOY, 26)
  s.both((side) => {
    // The covers on each side, with a boss where the badge would be.
    const out = (from: number, to: number): [number, number] => (side < 0 ? [-to, -from] : [from, to])
    s.plate([[0.14, 0.355], [0.05, 0.383], [-0.05, 0.385], [-0.075, 0.36], [-0.077, 0.25], [-0.03, 0.217], [0.09, 0.208], [0.138, 0.24]], out(0.07, 0.101), ALLOY, 0.01)
    s.rod([side * 0.099, 0.3, -0.012], [side * 0.109, 0.3, -0.012], 0.052, ALLOY, 0.048, 28).rod([side * 0.108, 0.3, -0.012], [side * 0.111, 0.3, -0.012], 0.03, STEEL, 0.03, 22)
    for (const [z, y] of [[0.125, 0.34], [0.03, 0.372], [-0.06, 0.362], [-0.064, 0.255], [0.02, 0.222], [0.12, 0.235]]) s.rod([side * 0.099, y, z], [side * 0.105, y, z], 0.0065, STEEL, 0.0065, 6)
    s.rod([side * 0.053, 0.35, -0.216], [side * 0.063, 0.35, -0.216], 0.031, ALLOY, 0.026, 18)
  })
  // Fins, standing across the cylinder, and the head in front of them.
  const tilt = (z: number) => 0.352 - (z + 0.09) * 0.09
  s.rod([0, tilt(-0.08), -0.08], [0, tilt(-0.24), -0.24], 0.043, STEEL, 0.043, 18)
  for (let k = 0; k < 9; k++) {
    const z = -0.092 - k * 0.0125
    const [w, h] = k < 5 ? [0.063, 0.057] : [0.069, 0.06]
    s.loft([{ z: z + 0.002, y: tilt(z), wide: w, high: h }, { z: z - 0.002, y: tilt(z), wide: w, high: h }], 5, ALLOY, 20)
  }
  s.loft(profile([[-0.2, 0.412, 0.31, 0.056], [-0.232, 0.41, 0.314, 0.055], [-0.248, 0.395, 0.33, 0.042]]), 3.4, ALLOY, 22)
  s.rod([0, 0.42, -0.215], [0, 0.44, -0.222], 0.017, ALLOY, 0.015, 14).rod([0, 0.305, -0.2], [0, 0.29, -0.2], 0.017, ALLOY, 0.017, 14)
  // The carburettor, its pipe, and leads.
  s.rod([0, 0.44, -0.06], [0, 0.505, -0.075], 0.023, ALLOY, 0.019, 16).rod([0, 0.505, -0.075], [0, 0.53, -0.08], 0.021, BLACK, 0.015, 16)
  s.rod([0, 0.47, -0.02], [0, 0.468, -0.1], 0.02, STEEL, 0.02, 14)
  s.loft(profile([[-0.05, 0.455, 0.425, 0.021], [-0.09, 0.455, 0.425, 0.021]]), 4, ALLOY, 14)
  s.pipe([[0, 0.468, -0.1], [0, 0.472, -0.14], [0, 0.45, -0.175], [0, 0.405, -0.19]], 0.0145, ALLOY, 12)
  s.pipe([[0, 0.47, -0.02], [0, 0.48, 0.03], [0, 0.52, 0.06]], 0.02, RUBBER, 12)
  s.pipe([[0.03, 0.6, -0.1], [0.045, 0.55, -0.15], [0.058, 0.44, -0.2], [0.05, 0.38, -0.225]], 0.004, DARK, 6)
  s.rod([0.056, 0.375, -0.21], [0.078, 0.38, -0.212], 0.01, BLACK, 0.008, 10)
  // On the right a kick starter, and on the left the gear pedal, the case round the chain, and a stand.
  s.pipe([[0.1, 0.262, 0.105], [0.125, 0.262, 0.11], [0.142, 0.275, 0.16], [0.148, 0.315, 0.217]], 0.009, CHROME, 10).rod([0.145, 0.318, 0.219], [0.195, 0.322, 0.222], 0.012, RUBBER, 0.012, 12)
  s.pipe([[0.1, 0.225, 0.13], [0.135, 0.215, 0.05], [0.15, 0.215, -0.02]], 0.0075, CHROME, 10).rod([0.14, 0.216, -0.022], [0.19, 0.218, -0.026], 0.011, RUBBER, 0.011, 10)
  s.pipe([[-0.1, 0.24, 0.06], [-0.13, 0.222, 0.0], [-0.14, 0.222, -0.05]], 0.0075, CHROME, 10).rod([-0.135, 0.222, -0.05], [-0.19, 0.224, -0.05], 0.011, RUBBER, 0.011, 10)
  s.plate([[0.13, 0.355], [0.13, 0.225], [0.3, 0.215], [0.6, 0.205], [0.665, 0.222], [0.69, 0.265], [0.675, 0.315], [0.62, 0.342], [0.4, 0.348]], [-0.107, -0.088], ALLOY, 0.007)
  s.pipe([[-0.08, 0.21, 0.13], [-0.13, 0.17, 0.2], [-0.15, 0.155, 0.36], [-0.17, 0.16, 0.41]], 0.0095, BLACK, 10)
  s.pipe([[-0.06, 0.225, 0.2], [-0.09, 0.15, 0.32], [-0.11, 0.125, 0.4]], 0.0095, BLACK, 8).pipe([[0.06, 0.225, 0.2], [0.09, 0.15, 0.32], [0.11, 0.125, 0.4]], 0.0095, BLACK, 8)
}
