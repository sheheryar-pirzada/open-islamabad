/**
 * The small 70 cc motorbike that Pakistan rides, and people on it. Made by eye to its published size, without the
 * maker's name or badge. It faces -z and stands on the ground, like the cars.
 */
import type { BufferGeometry } from 'three'
import { BLACK, CHROME, PAINT, RUBBER, Shaping, STEEL, type Finish, type P } from './shaping.ts'

export const FRONT = -0.6
export const REAR = 0.58 // the axles
export const RADIUS = 0.285

const LENS: Finish = { colour: '#f3f1e4', shine: 1 }
const AMBER: Finish = { colour: '#e07a18', shine: 0.8 }
const RED: Finish = { colour: '#a8161a', shine: 0.8 }
const GOLD: Finish = { colour: '#e2b52a', shine: 0.6 }
const WHITE: Finish = { colour: '#eceded', shine: 0.7 }
const SEAT: Finish = { colour: '#1a1a1c', shine: 0.2 }
const ENGINE: Finish = { colour: '#a3a7a9', shine: 0.5 }
const SKIN: Finish = { colour: '#94664a', shine: 0.1 }
const HAIR: Finish = { colour: '#17130f', shine: 0.15 }
const SANDAL: Finish = { colour: '#4a2f1d', shine: 0.1 }

/** By name, as for the models from Blender. `solo` has a rider in a helmet, and `pair` two people in shalwar kameez. */
export function makeMotorbikes(): Map<string, BufferGeometry> {
  const shapes = new Map<string, BufferGeometry>()
  shapes.set('bike-wheel', wheel(new Shaping()).done())
  shapes.set('bike-fork', fork(new Shaping(), PAINT).done())
  const body = frame(new Shaping(), PAINT).done()
  for (const [name, riders] of [['solo', solo], ['pair', pair]] as const) {
    shapes.set(`${name}-body`, body)
    shapes.set(`${name}-riders`, riders(new Shaping()).done())
    // All of it in one, in which the clothes take the colour and the bike is red.
    const far = new Shaping(0.45)
    const red = { ...PAINT, colour: '#8c121c', paint: false }
    fork(frame(riders(far), red, true), red, true)
    for (const z of [FRONT, REAR]) far.hoop([0, RADIUS, z], [[-0.03, 0.22], [-0.03, 0.28], [0.03, 0.28], [0.03, 0.22]], 0, Math.PI * 2, RUBBER, 24)
    shapes.set(`${name}-far`, far.done())
  }
  return shapes
}

/** About the x axis, with its middle at 0. */
function wheel(s: Shaping): Shaping {
  const all = Math.PI * 2
  const tyre: [number, number][] = [[-0.026, 0.228], [-0.034, 0.25], [-0.027, 0.274], [-0.01, 0.285], [0.01, 0.285], [0.027, 0.274], [0.034, 0.25], [0.026, 0.228]]
  s.hoop([0, 0, 0], tyre, 0, all, RUBBER, 36)
  s.hoop([0, 0, 0], [[-0.027, 0.236], [-0.027, 0.222], [-0.012, 0.214], [0.012, 0.214], [0.027, 0.222], [0.027, 0.236]], 0, all, CHROME, 36)
  s.rod([-0.055, 0, 0], [0.055, 0, 0], 0.032, ENGINE, 0.032, 16)
  s.rod([-0.05, 0, 0], [0.01, 0, 0], 0.062, ENGINE, 0.062, 20)
  s.rod([-0.085, 0, 0], [0.085, 0, 0], 0.009, STEEL)
  for (let k = 0; k < 28; k++) {
    // Each leans the other way from the next, and they leave the two sides of the hub in turn.
    const [a, b] = [(k / 28) * all, (k / 28) * all + (k % 4 < 2 ? 0.42 : -0.42)]
    s.rod([k % 2 ? 0.035 : -0.035, Math.cos(b) * 0.04, Math.sin(b) * 0.04], [0, Math.cos(a) * 0.216, Math.sin(a) * 0.216], 0.0017, CHROME, 0.0017, 4)
  }
  return s
}

/** What turns with the front wheel. */
function fork(s: Shaping, paint: Finish, far = false): Shaping {
  const [top, axle]: P[] = [[0, 0.87, -0.345], [0, RADIUS, FRONT]]
  const along = (t: number, x: number): P => [x, top[1] + (axle[1] - top[1]) * t, top[2] + (axle[2] - top[2]) * t]
  s.both((side) => {
    s.rod(along(0, side * 0.075), along(0.55, side * 0.075), 0.022, paint)
    s.rod(along(0.52, side * 0.075), along(1.03, side * 0.075), 0.018, ENGINE)
  })
  s.hoop([0, RADIUS, FRONT], [[-0.05, 0.292], [-0.043, 0.312], [0, 0.32], [0.043, 0.312], [0.05, 0.292]], -1.5, 0.5, CHROME)
  // The headlamp, in a painted bowl with a bright rim.
  s.loft([{ z: -0.36, y: 0.8, wide: 0.035, high: 0.035 }, { z: -0.4, y: 0.8, wide: 0.072, high: 0.072 }, { z: -0.48, y: 0.8, wide: 0.085, high: 0.085 }], 2, paint, 18)
  s.loft([{ z: -0.478, y: 0.8, wide: 0.09, high: 0.09 }, { z: -0.5, y: 0.8, wide: 0.088, high: 0.088 }], 2, CHROME, 18)
  s.ball([0, 0.8, -0.497], [0.077, 0.077, 0.02], LENS, 16)
  // Bars, grips, mirrors and the dial.
  const bars: P[] = [[-0.34, 0.965, -0.2], [-0.2, 0.985, -0.27], [-0.09, 0.9, -0.335], [0.09, 0.9, -0.335], [0.2, 0.985, -0.27], [0.34, 0.965, -0.2]]
  s.pipe(bars, 0.011, CHROME)
  s.both((side) => {
    s.rod([side * 0.25, 0.98, -0.245], [side * 0.36, 0.963, -0.19], 0.017, BLACK)
    if (far) return
    s.rod([side * 0.24, 0.965, -0.285], [side * 0.36, 0.95, -0.245], 0.006, STEEL, 0.004, 6)
    s.rod([side * 0.21, 0.985, -0.265], [side * 0.27, 1.13, -0.3], 0.004, CHROME, 0.004, 6)
    s.ball([side * 0.28, 1.16, -0.3], [0.05, 0.04, 0.012], BLACK)
    s.ball([side * 0.28, 1.16, -0.291], [0.044, 0.034, 0.006], CHROME)
    s.rod([side * 0.07, 0.79, -0.42], [side * 0.15, 0.79, -0.42], 0.007, CHROME, 0.007, 6)
    s.ball([side * 0.165, 0.79, -0.425], [0.028, 0.028, 0.034], AMBER, 10)
  })
  s.ball([0, 0.915, -0.4], [0.055, 0.045, 0.04], BLACK, 12)
  if (!far) {
    s.box([-0.085, 0.085], [0.6, 0.68], [-0.505, -0.498], WHITE)
    for (const x of [-0.055, -0.025, 0.02, 0.05]) s.box([x - 0.009, x + 0.009], [0.622, 0.66], [-0.508, -0.504], BLACK)
  }
  return s
}

function frame(s: Shaping, paint: Finish, far = false): Shaping {
  // The tank, with a stripe along each side, and the seat.
  s.loft([{ z: -0.335, y: 0.775, wide: 0.045, high: 0.045 }, { z: -0.3, y: 0.785, wide: 0.085, high: 0.075 }, { z: -0.2, y: 0.79, wide: 0.115, high: 0.09 },
    { z: -0.08, y: 0.782, wide: 0.112, high: 0.085 }, { z: 0.03, y: 0.763, wide: 0.085, high: 0.066 }, { z: 0.09, y: 0.75, wide: 0.055, high: 0.045 }], 2.7, paint, 26)
  if (!far) {
    for (const [stripe, y, high, out] of [[WHITE, 0.788, 0.021, 0.0035], [GOLD, 0.788, 0.009, 0.0055]] as const) {
      s.loft([{ z: -0.27, y, wide: 0.1 + out, high: high * 0.4 }, { z: -0.2, y, wide: 0.115 + out, high }, { z: -0.08, y: y - 0.004, wide: 0.112 + out, high },
        { z: 0.0, y: y - 0.014, wide: 0.094 + out, high: high * 0.6 }], 6, stripe, 12)
    }
    s.rod([0, 0.86, -0.17], [0, 0.885, -0.17], 0.027, CHROME, 0.024, 14)
  }
  s.loft([{ z: 0.0, y: 0.795, wide: 0.075, high: 0.02 }, { z: 0.05, y: 0.79, wide: 0.105, high: 0.036 }, { z: 0.25, y: 0.772, wide: 0.122, high: 0.04 },
    { z: 0.5, y: 0.782, wide: 0.118, high: 0.042 }, { z: 0.64, y: 0.795, wide: 0.095, high: 0.034 }, { z: 0.665, y: 0.8, wide: 0.06, high: 0.02 }], 3.4, SEAT, 24)
  // The frame, side covers and mudguard.
  s.pipe([[0, 0.8, -0.34], [0, 0.7, -0.2], [0, 0.66, 0.1], [0, 0.7, 0.4], [0, 0.72, 0.62]], 0.032, paint)
  s.rod([0, 0.7, -0.25], [0, 0.4, -0.02], 0.022, paint)
  s.both((side) => {
    s.loft([{ z: 0.04, x: side * 0.085, y: 0.6, wide: 0.02, high: 0.03 }, { z: 0.1, x: side * 0.095, y: 0.58, wide: 0.028, high: 0.085 },
      { z: 0.24, x: side * 0.1, y: 0.59, wide: 0.028, high: 0.095 }, { z: 0.35, x: side * 0.09, y: 0.64, wide: 0.02, high: 0.04 }], 3, paint, 16)
    if (!far) s.box([side * 0.127 - 0.003, side * 0.127 + 0.003], [0.592, 0.606], [0.11, 0.25], GOLD)
  })
  s.hoop([0, RADIUS, REAR], [[-0.055, 0.29], [-0.05, 0.325], [0, 0.337], [0.05, 0.325], [0.055, 0.29]], -1.55, 0.75, CHROME)
  s.both((side) => {
    // Springs, and the arms that hold the wheel.
    const [low, high]: P[] = [[side * 0.115, 0.3, 0.57], [side * 0.115, 0.67, 0.43]]
    s.rod(low, high, 0.014, CHROME)
    for (let k = 0; !far && k < 9; k++) {
      const at = (t: number): P => [low[0], low[1] + (high[1] - low[1]) * t, low[2] + (high[2] - low[2]) * t]
      s.rod(at(0.3 + k * 0.06), at(0.335 + k * 0.06), 0.027, CHROME, 0.027, 12)
    }
    s.rod([side * 0.08, 0.32, 0.12], [side * 0.09, RADIUS, 0.6], 0.016, BLACK)
    s.rod([side * 0.1, 0.27, 0.06], [side * 0.23, 0.27, 0.06], 0.013, RUBBER)
    s.rod([side * 0.1, 0.33, 0.33], [side * 0.22, 0.33, 0.33], 0.012, RUBBER)
  })
  // The engine lies flat, with fins round the cylinder.
  s.loft([{ z: -0.13, y: 0.35, wide: 0.08, high: 0.06 }, { z: -0.09, y: 0.345, wide: 0.115, high: 0.085 }, { z: 0.1, y: 0.345, wide: 0.12, high: 0.095 }, { z: 0.17, y: 0.36, wide: 0.08, high: 0.06 }], 3.2, ENGINE)
  s.rod([0.118, 0.35, -0.02], [0.135, 0.35, -0.02], 0.075, ENGINE, 0.068, 18).rod([-0.118, 0.35, 0.0], [-0.135, 0.35, 0.0], 0.08, ENGINE, 0.07, 18)
  s.loft([{ z: -0.31, y: 0.375, wide: 0.05, high: 0.045 }, { z: -0.12, y: 0.36, wide: 0.055, high: 0.05 }], 3, STEEL, 12)
  for (let k = 0; !far && k < 7; k++) s.box([-0.075, 0.075], [0.3, 0.435], [-0.3 + k * 0.025, -0.292 + k * 0.025], ENGINE)
  s.loft([{ z: 0.12, x: -0.115, y: 0.32, wide: 0.014, high: 0.055 }, { z: 0.35, x: -0.115, y: 0.3, wide: 0.014, high: 0.042 }, { z: 0.62, x: -0.115, y: 0.285, wide: 0.014, high: 0.05 }], 4, paint, 14)
  // Exhaust on the right, and the bars that keep the legs safe.
  s.pipe([[0.04, 0.33, -0.27], [0.09, 0.25, -0.24], [0.125, 0.22, -0.05], [0.135, 0.225, 0.2]], 0.014, CHROME)
  s.loft([{ z: 0.15, x: 0.137, y: 0.225, wide: 0.018, high: 0.018 }, { z: 0.25, x: 0.142, y: 0.235, wide: 0.036, high: 0.036 }, { z: 0.72, x: 0.15, y: 0.29, wide: 0.04, high: 0.04 }, { z: 0.77, x: 0.15, y: 0.296, wide: 0.024, high: 0.024 }], 2, CHROME, 16)
  s.pipe([[0, 0.6, -0.24], [0.2, 0.58, -0.25], [0.27, 0.46, -0.25], [0.2, 0.33, -0.23], [0, 0.32, -0.2]], 0.01, CHROME)
  s.pipe([[0, 0.6, -0.24], [-0.2, 0.58, -0.25], [-0.27, 0.46, -0.25], [-0.2, 0.33, -0.23], [0, 0.32, -0.2]], 0.01, CHROME)
  // The back: a rail to hold, lamp, and plate.
  s.pipe([[-0.115, 0.72, 0.42], [-0.13, 0.8, 0.62], [-0.07, 0.84, 0.75], [0.07, 0.84, 0.75], [0.13, 0.8, 0.62], [0.115, 0.72, 0.42]], 0.009, CHROME)
  s.box([-0.05, 0.05], [0.63, 0.69], [0.82, 0.875], RED)
  s.rod([0, 0.67, 0.7], [0, 0.66, 0.84], 0.02, BLACK)
  s.box([-0.085, 0.085], [0.5, 0.6], [0.872, 0.88], WHITE)
  if (!far) for (const x of [-0.055, -0.025, 0.02, 0.05]) s.box([x - 0.009, x + 0.009], [0.525, 0.575], [0.88, 0.883], BLACK)
  s.both((side) => {
    s.ball([side * 0.14, 0.655, 0.8], [0.027, 0.027, 0.033], AMBER, 10)
    if (!far) s.rod([side * 0.03, 0.655, 0.8], [side * 0.13, 0.655, 0.8], 0.006, CHROME, 0.006, 6)
  })
  return s
}

/** Someone sitting with their hips `back` along the seat. */
function person(s: Shaping, back: number, { top, legs, helmet, hands, feet }: { top: Finish; legs: Finish; helmet: Finish | null; hands: P; feet: P }) {
  const [hips, chest] = [0.86, 1.22]
  const lean = back < 0.3 ? 0.07 : 0.04
  // The kameez hangs behind and over the thighs.
  s.loft([{ z: back - 0.13, y: hips + 0.0, wide: 0.15, high: 0.085 }, { z: back, y: hips, wide: 0.185, high: 0.11 }, { z: back + 0.12, y: hips - 0.02, wide: 0.14, high: 0.08 }], 2.4, top, 18)
  const slices: [number, number, number, number][] = [[hips - 0.02, 0, 0.165, 0.125], [1.0, 0.25, 0.155, 0.115], [chest, 0.75, 0.19, 0.118], [1.34, 1, 0.175, 0.095], [1.39, 1, 0.075, 0.065], [1.41, 1, 0.05, 0.05]]
  s.add(torso(slices.map(([y, t, wide, deep]) => ({ y, z: back - lean * t, wide, deep }))), top)
  const neck = back - lean
  s.rod([0, 1.38, neck], [0, 1.47, neck - 0.015], 0.05, SKIN, 0.047, 12)
  s.ball([0, 1.54, neck - 0.025], [0.077, 0.112, 0.095], SKIN, 18)
  s.ball([0, 1.525, neck - 0.12], [0.014, 0.022, 0.018], SKIN, 8)
  if (helmet) {
    s.ball([0, 1.56, neck - 0.012], [0.125, 0.128, 0.142], helmet, 20)
    s.loft([{ z: neck - 0.158, y: 1.545, wide: 0.075, high: 0.036 }, { z: neck - 0.115, y: 1.545, wide: 0.112, high: 0.046 }, { z: neck - 0.05, y: 1.55, wide: 0.126, high: 0.046 }], 3, BLACK, 16)
  } else {
    s.ball([0, 1.575, neck + 0.004], [0.086, 0.094, 0.1], HAIR, 16)
    s.ball([0, 1.478, neck - 0.045], [0.066, 0.052, 0.07], HAIR, 14) // a beard
  }
  s.both((side) => {
    const shoulder: P = [side * 0.185, 1.33, neck]
    const hand: P = [side * hands[0], hands[1], hands[2]]
    const elbow: P = [side * (Math.max(hands[0], 0.2) * 0.45 + 0.17), (shoulder[1] + hand[1]) / 2 - 0.06, (shoulder[2] + hand[2]) / 2 + 0.05]
    s.limb([shoulder, elbow, [(elbow[0] + hand[0] * 3) / 4, (elbow[1] + hand[1] * 3) / 4, (elbow[2] + hand[2] * 3) / 4]], [0.062, 0.05, 0.04], top)
    s.rod(elbow, hand, 0.03, SKIN, 0.028)
    s.ball(hand, [0.036, 0.034, 0.045], SKIN, 10)
    const foot: P = [side * feet[0], feet[1], feet[2]]
    const knee: P = [side * 0.215, 0.76, back - 0.38]
    s.limb([[side * 0.09, hips - 0.02, back - 0.02], knee, [foot[0], foot[1] + 0.09, foot[2] + 0.02]], [0.092, 0.07, 0.05], legs)
    s.loft([{ z: foot[2] - 0.17, x: foot[0], y: foot[1], wide: 0.035, high: 0.022 }, { z: foot[2] - 0.08, x: foot[0], y: foot[1] + 0.01, wide: 0.046, high: 0.032 },
      { z: foot[2] + 0.07, x: foot[0], y: foot[1] + 0.015, wide: 0.038, high: 0.038 }], 2.6, SANDAL, 12)
  })
  return s
}

/** Slices from the hips up, each `wide` and `deep` by half. */
function torso(slices: { y: number; z: number; wide: number; deep: number }[]): BufferGeometry {
  const s = new Shaping()
  // Made lying down, as slices run from front to back, and then stood up.
  s.loft(slices.map(({ y, z, wide, deep }) => ({ z: y, y: -z, wide, high: deep })), 2.5, PAINT, 20)
  const shape = s.done()
  return shape.rotateX(-Math.PI / 2)
}

const GRIP: P = [0.31, 0.985, -0.215]
const TROUSERS: Finish = { colour: '#2b3444', shine: 0.05 }
const cloth: Finish = { colour: '#ffffff', shine: 0.05, paint: true }

const solo = (s: Shaping) => person(s, 0.2, { top: cloth, legs: TROUSERS, helmet: { colour: '#1c1d20', shine: 0.9 }, hands: GRIP, feet: [0.17, 0.29, 0.03] })

function pair(s: Shaping): Shaping {
  person(s, 0.14, { top: cloth, legs: cloth, helmet: null, hands: GRIP, feet: [0.17, 0.29, 0.03] })
  const other: Finish = { colour: '#c9bfa6', shine: 0.05 }
  return person(s, 0.47, { top: other, legs: other, helmet: null, hands: [0.13, 0.98, 0.26], feet: [0.17, 0.35, 0.31] })
}
