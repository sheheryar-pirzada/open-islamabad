/**
 * The painted trucks of Pakistan, after photographs of real ones: an old round-nosed cab, a crown that leans out over
 * it, carved doors, sides in tall arches with rails along them, hoops over the load, and a curtain of chains under the
 * bumper. There is no maker's name or real number. They face -z and stand on the ground, like the cars.
 */
import type { BufferGeometry } from 'three'
import { BLACK, CHROME, PAINT, RUBBER, Shaping, STEEL, type Finish, type P } from './shaping.ts'
import { BLANK, patch, TRUCKS, type Painting } from './truck-art.ts'

export const FRONT = -2.85
export const REAR = 1.95 // the axles
export const TRACK = 0.99
export const RADIUS = 0.51

const WIDE = 1.2 // half the body
const [FLOOR, TOP] = [1.3, 3.1]
const [AHEAD, BEHIND] = [-1.5, 3.85] // the ends of the body
const DOOR = -2.42 // where the wooden door begins
const BAYS = 7

const GLASS: Finish = { colour: '#1b262b', shine: 1 }
const LENS: Finish = { colour: '#eef1f0', shine: 1 }
const LAMP: Finish = { colour: '#a8161a', shine: 0.9 }
const AMBER: Finish = { colour: '#e07a18', shine: 0.8 }
const CLOTH: Finish = { colour: '#121214', shine: 0.05 }
const IRON: Finish = { colour: '#4d4238', shine: 0.35 }
const enamel = (colour: string): Finish => ({ colour, shine: 0.55 })
const [RED, GOLD, GREEN, BLUE, CREAM] = ['#b8221b', '#eeb222', '#12713f', '#17539f', '#f4ead0'].map(enamel)
const BRIGHT = [RED, CREAM, GREEN, GOLD, BLUE, CREAM]
/** For each truck: the ribs between the arches, the rails across them, the frame, the drum, and the wheels. */
const DRESS: Finish[][] = [[enamel('#8f1d1a'), GREEN, RED, GOLD], [enamel('#e0a323'), RED, enamel('#0f5f9c'), RED]]

/** By name, as for the models from Blender: truck-0 and truck-1. */
export function makeTrucks(): Map<string, BufferGeometry> {
  const shapes = new Map<string, BufferGeometry>()
  shapes.set('truck-wheel', wheel(new Shaping(1, BLANK)).done())
  for (let truck = 0; truck < TRUCKS; truck++) {
    shapes.set(`truck-${truck}-body`, body(new Shaping(1, BLANK), truck).done())
    const far = body(new Shaping(0.34, BLANK), truck, true)
    for (const z of [FRONT, REAR]) far.both((side) => far.rod([side * 0.76, RADIUS, z], [side * 1.12, RADIUS, z], RADIUS, RUBBER, RADIUS, 40))
    shapes.set(`truck-${truck}-far`, far.done())
  }
  return shapes
}

const all = Math.PI * 2
/** Its outer face points to +x. */
function wheel(s: Shaping): Shaping {
  s.hoop([0, 0, 0], [[-0.115, 0.27], [-0.14, 0.33], [-0.148, 0.4], [-0.135, 0.47], [-0.115, 0.5], [-0.075, 0.51], [-0.07, 0.495], [-0.045, 0.495], [-0.04, 0.511], [-0.006, 0.512], [-0.002, 0.496],
    [0.002, 0.496], [0.006, 0.512], [0.04, 0.511], [0.045, 0.495], [0.07, 0.495], [0.075, 0.51], [0.115, 0.5], [0.135, 0.47], [0.148, 0.4], [0.14, 0.33], [0.115, 0.27]], 0, all, RUBBER, 48, false)
  for (let k = 0; k < 40; k++) {
    // Blocks along the shoulders of the tread.
    const a = (k / 40) * all
    for (const side of [-1, 1]) s.block([side * 0.112, Math.cos(a) * 0.496, Math.sin(a) * 0.496], [0.03, 0.013, 0.024], a, RUBBER)
  }
  s.hoop([0, 0, 0], [[0.118, 0.285], [0.132, 0.277], [0.124, 0.262], [0.06, 0.245], [0.05, 0.225]], 0, all, GOLD, 36, false)
  s.hoop([0, 0, 0], [[0.03, 0.235], [0.075, 0.17], [0.085, 0.1], [0.085, 0.0]], 0, all, BLUE, 36, false)
  for (let k = 0; k < 6; k++) {
    // Slots, and then nuts.
    const [a, b] = [(k / 6) * all, ((k + 0.5) / 6) * all]
    s.rod([0.056, Math.cos(a) * 0.2, Math.sin(a) * 0.2], [0.062, Math.cos(a) * 0.2, Math.sin(a) * 0.2], 0.026, BLACK, 0.026, 12)
    s.rod([0.075, Math.cos(b) * 0.128, Math.sin(b) * 0.128], [0.105, Math.cos(b) * 0.128, Math.sin(b) * 0.128], 0.016, CHROME, 0.016, 6)
  }
  s.rod([0.08, 0, 0], [0.15, 0, 0], 0.078, RED, 0.066, 24).rod([0.15, 0, 0], [0.165, 0, 0], 0.045, GOLD, 0.035, 18)
  return s.rod([-0.12, 0, 0], [0.03, 0, 0], 0.24, BLACK, 0.24, 24)
}

const smooth = (from: number, to: number, x: number) => { const t = Math.min(Math.max((x - from) / (to - from), 0), 1); return t * t * (3 - 2 * t) }
const [LOW, BACK] = [1.08, -2.36] // the bottom and the back of the nose
/** The nose: two wings with a rounder bonnet between them, as one skin from the bumper over to the windscreen. */
function nose(u: number, up: number): P {
  const x = Math.abs(u)
  const front = -3.87 + 0.24 * x ** 3.4
  const angle = up * Math.PI * 0.5
  const [c, t] = [Math.max(Math.cos(angle), 0) ** 0.46, Math.sin(angle) ** 0.46]
  const z = BACK + (front - BACK) * c
  const along = (z - front) / (BACK - front)
  const wing = 1.3 + 0.34 * Math.sqrt(Math.max(1 - x ** 7, 0)) - 0.05 * along
  const bonnet = 1.66 + 0.25 * smooth(0, 0.85, along) - 0.1 * (x / 0.6) ** 2
  const high = wing + (bonnet - wing) * smooth(0.74, 0.46, x)
  return [-u * 1.13, LOW + (high - LOW) * t, z]
}

/** Up the front of the crown at one place across, from -1 to 1: an upright part, and a rounded one that leans out over it. */
const CROWN = { low: 3.02, ledge: 3.62 }
const brow = (u: number, up: number): P => [-u * (1.25 + 0.05 * up), CROWN.low + (CROWN.ledge - CROWN.low) * up, -2.74 - 0.3 * up + 0.06 * u * u]
const crest = (u: number, up: number): P => {
  const high = 0.42 + 0.34 * Math.sqrt(Math.max(1 - (u * 0.93) ** 2, 0))
  return [-u * (1.32 + 0.09 * up), CROWN.ledge + 0.08 + high * up, -3.14 - 0.5 * up ** 0.85 + 0.12 * u * u]
}

function body(s: Shaping, truck: number, far = false): Shaping {
  const art = (name: Painting, from = 0, to = 1) => patch(truck, name, from, to)
  const [RIB, RAIL, FRAME, DRUM] = DRESS[truck]
  const fine = (n: number) => (far ? Math.max(2, Math.round(n * 0.3)) : n)
  /** A picture on a side, as seen from there, from the front end to the back. */
  const beside = (side: number, x: number, [y0, y1]: [number, number], [z0, z1]: [number, number], name: Painting, from = 0, to = 1) => {
    s.panel(side < 0 ? [[-x, y0, z0], [-x, y0, z1], [-x, y1, z1], [-x, y1, z0]] : [[x, y0, z1], [x, y0, z0], [x, y1, z0], [x, y1, z1]], art(name, from, to))
  }
  /** One that faces forwards or back. */
  const facing = (way: 1 | -1, [x0, x1]: [number, number], [y0, y1]: [number, number], z: number, name: Painting, from = 0, to = 1) => {
    s.panel(way < 0 ? [[x1, y0, z], [x0, y0, z], [x0, y1, z], [x1, y1, z]] : [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], art(name, from, to))
  }

  // --- what it stands on
  s.both((side) => {
    s.box([side * 0.42 - 0.05, side * 0.42 + 0.05], [0.78, 1.02], [-3.75, 3.7], IRON)
    s.rod([side * 0.5, RADIUS, REAR], [side * 0.79, RADIUS, REAR], 0.495, RUBBER, 0.495, 30) // the inner of each pair of wheels behind
    // Springs over the axles.
    for (const z of [FRONT, REAR]) s.loft([{ z: z - 0.62, x: side * 0.55, y: 0.78, wide: 0.04, high: 0.02 }, { z, x: side * 0.55, y: 0.62, wide: 0.04, high: 0.055 }, { z: z + 0.62, x: side * 0.55, y: 0.78, wide: 0.04, high: 0.02 }], 4, BLACK, 8)
    // A painted drum for fuel, with bands.
    s.rod([side * 0.9, 0.72, -1.1], [side * 0.9, 0.72, 0.45], 0.23, DRUM, 0.23, 26)
    for (const [k, z] of [-1.04, -0.6, -0.08, 0.4].entries()) s.rod([side * 0.9, 0.72, z - 0.03], [side * 0.9, 0.72, z + 0.03], 0.238, k % 2 ? GREEN : BLUE, 0.238, 26)
    if (!far) for (const z of [-0.82, 0.16]) beside(side, 1.136, [0.64, 0.8], [z - 0.09, z + 0.09], 'mirror')
  })
  s.rod([-0.85, RADIUS, REAR], [0.85, RADIUS, REAR], 0.09, BLACK, 0.09, 12).ball([0, RADIUS, REAR], [0.17, 0.19, 0.19], BLACK, 14)
  s.rod([-0.85, RADIUS, FRONT], [0.85, RADIUS, FRONT], 0.055, BLACK, 0.055, 10)
  s.rod([0, 0.75, -2.4], [0, RADIUS, REAR], 0.05, IRON, 0.05, 10)

  // --- the nose
  s.skin((across, up) => nose(across * 2 - 1, up), [fine(44), fine(26)], PAINT)
  s.both((side) => {
    // The side of the wing, from its edge down to the arch over the wheel.
    const arch = (t: number, r = 0.61): [number, number] => { const a = 1.33 - t * 2.32; return [RADIUS + Math.cos(a) * r, FRONT - Math.sin(a) * r] }
    s.skin((across, up) => {
      const t = side < 0 ? across : 1 - across
      const [x, y, z] = nose(side < 0 ? 1 : -1, t)
      const [ay, az] = arch(t)
      return [x + (side * 1.145 - x) * (1 - up), ay + (y - ay) * up, az + (z - az) * up]
    }, [fine(24), 2], PAINT)
    s.hoop([side * 1.1, RADIUS, FRONT], side < 0 ? [[-0.06, 0.6], [-0.062, 0.635], [-0.03, 0.645], [0.0, 0.64]] : [[0, 0.64], [0.03, 0.645], [0.062, 0.635], [0.06, 0.6]], -0.99, 1.33, PAINT, 22)
    s.hoop([side * 0.86, RADIUS, FRONT], [[-0.26, 0.615], [0.26, 0.615]], -1.1, 1.45, BLACK, 16)
    s.box([side * 0.6 - 0.02, side * 0.6 + 0.02], [0.8, 1.5], [-3.5, -2.35], BLACK)
    // Lamps in the front of the wings, with a bright ring.
    const [lx, ly] = [side * 0.845, 1.4]
    const lz = nose(0.845 / 1.13, 0.1)[2] + 0.05
    s.rod([lx, ly, lz + 0.1], [lx, ly, lz - 0.035], 0.145, CHROME, 0.135, 28).rod([lx, ly, lz - 0.035], [lx, ly, lz - 0.05], 0.133, CHROME, 0.115, 28)
    s.ball([lx, ly, lz - 0.043], [0.113, 0.113, 0.035], LENS, 20)
    s.ball([side * 1.02, 1.66, -3.25], [0.05, 0.05, 0.05], AMBER, 14).rod([side * 1.02, 1.55, -3.25], [side * 1.02, 1.63, -3.25], 0.014, CHROME)
  })
  // The grille: slats in the colour of the cab, in a dark opening, with a small one on each side.
  const [g0, g1] = [1.2, 1.54]
  const fz = (x: number) => nose(-x / 1.13, 0.1)[2]
  for (const [x0, x1] of [[-0.43, 0.43], [-0.66, -0.47], [0.47, 0.66]]) {
    const z = fz((x0 + x1) / 2)
    s.box([x0, x1], [g0, g1], [z - 0.012, z + 0.1], { colour: '#0b0b0c', shine: 0.2 })
    for (let k = 0; k < (far ? 3 : 6); k++) {
      const y = g0 + ((k + 0.5) / (far ? 3 : 6)) * (g1 - g0)
      s.box([x0, x1], [y - 0.013, y + 0.013], [z - 0.03, z], PAINT)
    }
    for (const x of [x0, x1]) s.box([x - 0.014, x + 0.014], [g0 - 0.014, g1 + 0.014], [z - 0.034, z + 0.04], PAINT)
    for (const y of [g0, g1]) s.box([x0, x1], [y - 0.014, y + 0.014], [z - 0.034, z + 0.04], CHROME)
  }
  if (!far) {
    // Pressed tin flowers.
    for (const [x, y, r] of [[0, 1.5, 0.12], [-0.565, 1.38, 0.09], [0.565, 1.38, 0.09]]) {
      const z = fz(x)
      s.rod([x, y, z - 0.03], [x, y, z - 0.055], r * 0.75, CHROME, r * 0.72, 18).ball([x, y, z - 0.055], [r * 0.42, r * 0.42, 0.03], GOLD, 14)
      for (let n = 0; n < 12; n++) s.ball([x + Math.cos((n / 12) * all) * r * 0.86, y + Math.sin((n / 12) * all) * r * 0.86, z - 0.04], [r * 0.2, r * 0.2, 0.018], CHROME, 7)
    }
  }

  // --- the bumper, with a plate, a pair of eyes, and the chains
  s.loft([{ z: -4.0, y: 0.99, wide: 1.06, high: 0.075 }, { z: -3.98, y: 0.99, wide: 1.13, high: 0.09 }, { z: -3.84, y: 0.99, wide: 1.17, high: 0.095 }, { z: -3.72, y: 0.99, wide: 1.17, high: 0.085 }], 7, PAINT, 28)
  s.both((side) => {
    s.box([side * 1.02 - 0.12, side * 1.02 + 0.12], [0.93, 1.05], [-4.012, -3.9], RED)
    facing(-1, [side * 0.64 - 0.22, side * 0.64 + 0.22], [0.945, 1.035], -4.006, 'rope', side < 0 ? 0 : 0.2, side < 0 ? 0.2 : 0.4)
    s.rod([side * 1.02, 0.99, -4.012], [side * 1.02, 0.99, -4.025], 0.042, CHROME, 0.042, 16)
    s.box([side * 0.4 - 0.05, side * 0.4 + 0.05], [0.7, 0.93], [-3.9, -3.8], BLACK)
  })
  s.box([-0.24, 0.24], [0.87, 1.13], [-4.02, -3.95], IRON)
  facing(-1, [-0.25, 0.25], [0.86, 1.21], -4.028, 'plate')
  s.box([-0.62, 0.62], [0.64, 0.89], [-3.955, -3.93], RED)
  facing(-1, [-0.61, 0.61], [0.65, 0.88], -3.96, 'eyes')
  const strands = far ? 0 : 38
  for (let k = 0; k <= strands && strands; k++) {
    const x = -0.6 + (k / strands) * 1.2
    const low = 0.27 + 0.07 * Math.abs((k / strands) * 2 - 1) ** 2
    s.rod([x, 0.65, -3.945], [x, low, -3.945], 0.0065, k % 2 ? IRON : STEEL, 0.0065, 4)
    s.rod([x, low + 0.03, -3.945], [x, low - 0.035, -3.945], 0.008, GOLD, 0.017, 6)
  }
  for (let row = 0; row < 3 && !far; row++) s.pipe([[-0.6, 0.56 - row * 0.09, -3.95], [0, 0.52 - row * 0.09, -3.95], [0.6, 0.56 - row * 0.09, -3.95]], 0.006, STEEL, 4)

  // --- the windscreen, its brow, and the roof
  const screen = (out: number) => (across: number, up: number): P => {
    const u = across * 2 - 1
    const [x, y] = [-u * (0.95 - 0.1 * up + out), 1.76 - out + up * (0.68 + out * 2)]
    return [x, y, -2.62 + 0.23 * (x / 0.95) ** 2 + 0.29 * (y - 1.76) - (out ? 0 : 0.024)]
  }
  s.skin(screen(0.07), [18, 2], PAINT)
  s.skin(screen(0), [18, 2], GLASS)
  s.box([-0.012, 0.012], [1.76, 2.44], [-2.66, -2.42], PAINT)
  if (!far) {
    // Wipers, and tinsel hung inside the glass.
    s.both((side) => s.rod([side * 0.3, 1.79, -2.66], [side * 0.62, 2.0, -2.55], 0.007, BLACK, 0.005, 5))
    for (let k = 0; k <= 26; k++) {
      const u = (k / 26) * 2 - 1
      const [x, y, z] = screen(0)((u + 1) / 2, 0.93)
      s.ball([x, y - 0.045 * Math.abs(Math.sin(u * Math.PI * 3)), z - 0.02], [0.018, 0.018, 0.014], [GOLD, RED, CREAM, GREEN][k % 4], 6)
    }
  }
  s.sheet((across, up) => { const u = across * 2 - 1; return [-u * 1.0, 2.43 + up * 0.17, -2.62 - 0.12 * (1 - up) + 0.2 * u * u] }, [fine(16), 1], art('frill', 0, 0.5), RIB)
  for (let k = 0; k < 13 && !far; k++) {
    // A row of tin leaves along it, taller in the middle.
    const u = ((k + 0.5) / 13) * 2 - 1
    const h = 0.05 + 0.055 * (1 - u * u)
    s.loft([{ z: -2.62 + 0.2 * u * u - 0.012, x: -u * 0.96, y: 2.6 + h * 0.35, wide: 0.06, high: h }, { z: -2.62 + 0.2 * u * u, x: -u * 0.96, y: 2.6 + h * 0.35, wide: 0.06, high: h }], 1.7, [GOLD, RED, GREEN, GOLD, BLUE][k % 5], 12)
    s.ball([-u * 0.96, 2.6 + h * 0.5, -2.62 + 0.2 * u * u - 0.014], [0.02, 0.028, 0.01], CREAM, 8)
  }
  s.box([-1.0, 1.0], [2.42, 2.52], [-2.45, AHEAD], RIB)
  s.box([-1.14, 1.14], [1.0, 2.44], [-2.36, AHEAD], IRON)

  // --- between the roof and the crown, and a column of tin discs on each side of the glass
  facing(-1, [-0.96, 0.96], [2.55, CROWN.low], -2.46, 'recess')
  s.box([-1.2, 1.2], [2.5, CROWN.low], [-2.44, AHEAD], RIB)
  s.both((side) => {
    s.box([side * 1.07 - 0.12, side * 1.07 + 0.13], [1.28, CROWN.low], [-2.47, DOOR], RIB)
    for (let k = 0; k < 11; k++) {
      const y = 1.72 + k * 0.122
      s.rod([side * 1.07, y, -2.47], [side * 1.07, y, -2.49], 0.056, GOLD, 0.056, 14).rod([side * 1.07, y, -2.49], [side * 1.07, y, -2.5], 0.045, [CREAM, BLUE, AMBER, RED][k % 4], 0.04, 14)
    }
    // Strings of balls from the crown down to the wings.
    if (!far) for (let k = 0; k <= 17; k++) {
      const t = k / 17
      s.ball([side * (1.2 - 0.12 * t), 3.0 - 1.33 * t, -2.86 - 0.12 * Math.sin(t * Math.PI) - 0.08 * t], [0.04, 0.04, 0.04], k % 2 ? CREAM : RED, 9)
    }
    // The carved door, its little window, a tassel, and mirrors on a painted arm.
    s.box([side * 1.14 - 0.06, side * 1.14 + 0.06], [0.95, CROWN.low], [DOOR, AHEAD], RIB)
    beside(side, 1.206, [0.97, 2.96], [DOOR + 0.02, AHEAD - 0.02], 'door')
    s.box([side * 1.206 - 0.008, side * 1.206 + 0.008], [2.06, 2.52], [-2.18, -1.74], GLASS)
    for (const z of [DOOR, AHEAD]) s.box([side * 1.21 - 0.025, side * 1.21 + 0.025], [0.95, CROWN.low], [z - 0.022, z + 0.022], GOLD)
    if (far) return
    for (const [k, y] of [1.93, 1.83, 1.73].entries()) s.ball([side * 1.24, y, -2.3], [0.04, 0.05, 0.045], [GOLD, GREEN, RED][k], 9)
    s.rod([side * 1.24, 1.7, -2.3], [side * 1.24, 1.5, -2.3], 0.02, RED, 0.045, 9)
    s.pipe([[side * 1.1, 2.7, -2.46], [side * 1.42, 2.66, -2.74], [side * 1.46, 2.3, -2.8], [side * 1.42, 1.9, -2.76], [side * 1.14, 1.82, -2.5]], 0.02, RED, 8)
    for (const [y, tall] of [[2.42, 0.36], [2.05, 0.25]]) {
      s.box([side * 1.45 - 0.115, side * 1.45 + 0.115], [y - tall / 2, y + tall / 2], [-2.84, -2.8], RED)
      facing(-1, [side * 1.45 - 0.11, side * 1.45 + 0.11], [y - tall / 2 + 0.005, y + tall / 2 - 0.005], -2.843, 'mirror')
      s.box([side * 1.45 - 0.1, side * 1.45 + 0.1], [y - tall / 2 + 0.015, y + tall / 2 - 0.015], [-2.8, -2.796], CHROME)
    }
    s.pipe([[side * 1.2, 1.0, -2.38], [side * 1.22, 0.68, -2.1], [side * 1.22, 0.62, -1.85], [side * 1.2, 0.98, -1.55]], 0.013, CREAM, 6)
  })

  // --- the crown
  const across = (at: (u: number, up: number) => P) => (a: number, up: number) => at(a * 2 - 1, up)
  s.sheet(across(brow), [fine(16), 2], art('brow'), null)
  s.sheet(across(crest), [fine(28), fine(8)], art('crown'), null)
  // A ledge under each part, with a painted edge.
  for (const [y0, y1, at, wide, name] of [[2.94, 3.03, -2.84, 1.3, 'frill'], [3.61, 3.71, -3.2, 1.38, 'rope']] as const) {
    s.box([-wide, wide], [y0, y1], [at, -2.45], RIB)
    facing(-1, [-wide, wide], [y0, y1], at - 0.004, name)
    s.both((side) => beside(side, wide + 0.004, [y0, y1], [at, -2.45], name, 0, 0.2))
  }
  s.both((side) => {
    const u = side < 0 ? 1 : -1
    /** Its front edge, over both parts. */
    const edge = (up: number): P => (up < 0.42 ? brow(u, up / 0.42) : crest(u, (up - 0.42) / 0.58))
    s.sheet((a, up) => {
      const t = side < 0 ? a : 1 - a
      const [from, back] = [edge(up), [side * (WIDE + 0.03), 2.95 + up * 0.3, AHEAD]]
      return from.map((it, i) => it + (back[i] - it) * t) as P
    }, [fine(10), fine(12)], art('side'), RIB)
  })
  // Its back slopes down to the body.
  s.skin((a, up) => {
    const u = 1 - a * 2
    const [x, y, z] = crest(u, 1)
    const back: P = [-u * (WIDE + 0.03), 3.25, AHEAD]
    return [back[0] + (x - back[0]) * up, back[1] + (y - back[1]) * up, back[2] + (z - back[2]) * up]
  }, [fine(20), 3], FRAME, true)
  const rim = far ? 20 : 56
  for (let k = 0; k < rim; k++) {
    // A twisted edge of many colours.
    const [a, b] = [crest((k / rim) * 2 - 1, 1), crest(((k + 1) / rim) * 2 - 1, 1)]
    s.rod(a, b, 0.032, BRIGHT[k % 6], 0.032, far ? 12 : 8)
  }
  if (!far) {
    s.both((side) => {
      for (let k = 0; k < 9; k++) s.rod(crest(-side, k / 9), crest(-side, (k + 1) / 9), 0.028, BRIGHT[k % 6], 0.028, 8)
      // Black cloths, against the evil eye.
      for (const [x, y, z, long] of [[side * 1.42, 3.98, -3.5, 0.62], [side * 1.37, 3.62, -3.18, 0.5], [side * 0.46, 2.95, -2.86, 0.3]]) {
        s.skin((a, up) => [x + (a - 0.5) * 0.16 * (0.35 + 1.3 * up * (1.5 - up)), y - long * (1 - up), z - 0.03 - 0.035 * Math.sin(a * 9 + up * 2)], [8, 6], CLOTH, true)
      }
    })
    for (let k = 0; k < 24; k++) {
      // Drops that hang from the ledges.
      const x = -1.25 + (k / 23) * 2.5
      for (const [y, z] of [[2.94, -2.835], [3.61, -3.19]]) s.rod([x, y, z], [x, y - 0.05, z], 0.012, CHROME, 0.022, 6)
    }
  }

  // --- the body
  s.box([-WIDE, WIDE], [FLOOR - 0.14, FLOOR], [AHEAD, BEHIND], IRON)
  s.box([-WIDE, WIDE], [FLOOR, TOP + 0.12], [AHEAD, AHEAD + 0.06], FRAME)
  const bay = (BEHIND - AHEAD) / BAYS
  const well: [number, number] = [REAR - 0.72, REAR + 0.72] // left open for the wheels
  s.both((side) => {
    s.box([side * (WIDE - 0.03) - 0.03, side * (WIDE - 0.03) + 0.03], [FLOOR, TOP], [AHEAD, BEHIND], IRON)
    const face = WIDE + 0.004
    for (let k = 0; k < BAYS; k++) {
      const z: [number, number] = [AHEAD + k * bay + 0.03, AHEAD + (k + 1) * bay - 0.03]
      beside(side, face, [FLOOR, 2.64], z, (['bay0', 'bay1', 'bay2'] as const)[k % 3])
      beside(side, face, [2.72, TOP], z, (['top0', 'top1', 'top2'] as const)[(k + 1) % 3])
    }
    for (let k = 0; k <= BAYS; k++) {
      const z = AHEAD + k * bay
      const x = side * (WIDE + 0.035)
      s.box([x - 0.037, x + 0.037], [FLOOR, TOP + 0.1], [z - 0.032, z + 0.032], RIB)
      s.box([x + side * 0.037 - 0.006, x + side * 0.037 + 0.006], [FLOOR + 0.02, TOP + 0.08], [z - 0.012, z + 0.012], GOLD)
      if (!far) for (const y of [1.42, 1.9, 2.3, 2.9]) s.rod([x + side * 0.04, y, z], [x + side * 0.054, y, z], 0.02, CHROME, 0.014, 8)
    }
    // Rails, held off the ribs, and painted boards between.
    for (const [y, finish] of [[1.58, RAIL], [1.98, CREAM], [2.36, RAIL]] as const) s.rod([side * (WIDE + 0.1), y, AHEAD], [side * (WIDE + 0.1), y, BEHIND], 0.017, finish, 0.017, far ? 12 : 8)
    const half = (AHEAD + BEHIND) / 2
    for (const [y0, y1, name] of [[2.62, 2.73, 'frill'], [TOP, TOP + 0.13, 'rope']] as const) {
      s.box([side * (WIDE + 0.03) - 0.045, side * (WIDE + 0.03) + 0.045], [y0, y1], [AHEAD, BEHIND], RIB)
      for (const z of [[AHEAD, half], [half, BEHIND]] as [number, number][]) beside(side, WIDE + 0.079, [y0, y1], z, name)
    }
    // The belt along the bottom, cut away for the wheels, with petals hanging from it.
    s.box([side * (WIDE + 0.02) - 0.05, side * (WIDE + 0.02) + 0.05], [FLOOR - 0.13, FLOOR], [AHEAD, BEHIND], RED)
    beside(side, WIDE + 0.074, [FLOOR - 0.13, FLOOR], [AHEAD, half], 'frill')
    beside(side, WIDE + 0.074, [FLOOR - 0.13, FLOOR], [half, BEHIND], 'frill')
    for (const [z0, z1, from, to] of [[AHEAD, well[0], 0, 1], [well[1], BEHIND, 0, 0.42]] as const) {
      s.box([side * (WIDE + 0.01) - 0.045, side * (WIDE + 0.01) + 0.045], [0.9, FLOOR - 0.13], [z0, z1], RED)
      beside(side, WIDE + 0.059, [0.9, FLOOR - 0.13], [z0, z1], 'belt', side < 0 ? from : 1 - to, side < 0 ? to : 1 - from)
      const n = Math.round((z1 - z0) / 0.135)
      for (let k = 0; k < n; k++) {
        const z = z0 + ((k + 0.5) / n) * (z1 - z0)
        s.rod([side * (WIDE + 0.03), 0.9, z], [side * (WIDE + 0.045), 0.9, z], 0.066, BRIGHT[(k * 2) % 6], 0.066, far ? 16 : 10)
        if (!far) s.rod([side * (WIDE + 0.045), 0.895, z], [side * (WIDE + 0.052), 0.895, z], 0.035, BRIGHT[(k * 2 + 3) % 6], 0.035, 7)
      }
    }
    for (const [z, way] of [[well[0], 1], [well[1], -1]]) {
      // The corners of the opening are cut across.
      s.plate([[z, 0.9], [z + way * 0.2, FLOOR - 0.13], [z, FLOOR - 0.13]], side < 0 ? [-WIDE - 0.05, -WIDE + 0.03] : [WIDE - 0.03, WIDE + 0.05], RED, 0)
    }
    // Flaps behind the wheels, and lamps.
    facing(1, [side * 0.92 - 0.27, side * 0.92 + 0.27], [0.2, 0.82], 3.74, 'flap')
    s.box([side * 0.92 - 0.27, side * 0.92 + 0.27], [0.2, 0.84], [3.72, 3.736], BLACK)
    s.rod([side * 1.0, 0.99, 3.87], [side * 1.0, 0.99, 3.9], 0.065, CHROME, 0.06, 18).rod([side * 1.0, 0.99, 3.9], [side * 1.0, 0.99, 3.912], 0.052, LAMP, 0.045, 18)
    s.rod([side * 0.82, 0.99, 3.87], [side * 0.82, 0.99, 3.9], 0.05, CHROME, 0.046, 16).rod([side * 0.82, 0.99, 3.9], [side * 0.82, 0.99, 3.91], 0.04, AMBER, 0.034, 16)
  })

  // --- hoops over the top, striped, with ropes along them
  const hoop = (z: number, t: number): P => [Math.cos(Math.PI * (1 - t)) * WIDE, TOP + 0.1 + Math.sin(Math.PI * t) * 0.62, z]
  const pieces = far ? 7 : 18
  for (const z of [-0.6, 0.85, 2.3, BEHIND - 0.02]) for (let k = 0; k < pieces; k++) s.rod(hoop(z, k / pieces), hoop(z, (k + 1) / pieces), 0.034, BRIGHT[k % 6], 0.034, far ? 12 : 8)
  if (!far) for (const t of [0.22, 0.5, 0.78]) s.rod(hoop(AHEAD, t), hoop(BEHIND, t), 0.014, IRON, 0.014, 6)

  // --- the back, and the load
  facing(1, [-WIDE, WIDE], [FLOOR - 0.13, 2.2], BEHIND + 0.012, 'tail')
  s.box([-WIDE, WIDE], [FLOOR - 0.13, 2.2], [BEHIND - 0.06, BEHIND], RIB)
  s.box([-1.18, 1.18], [0.86, FLOOR - 0.13], [BEHIND - 0.05, BEHIND], RED)
  facing(1, [-0.7, 0.7], [0.9, FLOOR - 0.15], BEHIND + 0.012, 'tape')
  for (let k = 0; k < 17; k++) {
    const x = -1.1 + (k / 16) * 2.2
    s.rod([x, 0.86, BEHIND - 0.01], [x, 0.86, BEHIND + 0.012], 0.06, BRIGHT[(k * 2) % 6], 0.06, far ? 16 : 12)
  }
  s.box([-0.2, 0.2], [0.72, 0.88], [BEHIND, BEHIND + 0.02], IRON)
  facing(1, [-0.19, 0.19], [0.68, 0.94], BEHIND + 0.026, 'plate')
  s.both((side) => {
    s.box([side * (WIDE + 0.02) - 0.05, side * (WIDE + 0.02) + 0.05], [0.86, TOP + 0.13], [BEHIND - 0.04, BEHIND + 0.04], RIB)
    s.box([side * (WIDE + 0.02) - 0.02, side * (WIDE + 0.02) + 0.02], [0.9, TOP + 0.1], [BEHIND + 0.04, BEHIND + 0.048], GOLD)
    if (!far) for (const x of [0.35, 0.72]) s.skin((a, up) => [side * x + (a - 0.5) * 0.11, 0.83 - 0.42 * (1 - up), BEHIND + 0.03 + 0.02 * Math.sin(a * 8 + up * 3)], [6, 4], CLOTH, true)
  })
  const sack = (x: number, y: number, z: number, finish: Finish, turned = false) => {
    const n = far ? 12 : 14
    if (turned) s.loft([[-0.3, 0.24, 0.1], [0, 0.3, 0.145], [0.1, 0.295, 0.14], [0.17, 0.27, 0.12], [0.21, 0.2, 0.08], [0.225, 0.08, 0.03]].map(([d, wide, high]) => ({ z: z + d, x, y, wide: wide * 0.95, high })), 2.5, finish, n)
    else s.loft([[-0.4, 0.22, 0.05], [-0.3, 0.32, 0.13], [0, 0.36, 0.16], [0.3, 0.32, 0.13], [0.4, 0.22, 0.05]].map(([d, wide, high]) => ({ z: z + d, x, y, wide, high })), 2.6, finish, n)
  }
  if (!truck) {
    // Shut at the back, with a sheet tied down inside the hoops.
    facing(1, [-WIDE, WIDE], [2.2, TOP + 0.1], BEHIND + 0.012, 'gate')
    s.box([-WIDE, WIDE], [2.2, TOP + 0.1], [BEHIND - 0.06, BEHIND], RIB)
    const [u0, v0, u1, v1] = art('arch')
    const n = far ? 12 : 26
    for (let k = 0; k < n; k++) {
      const [a, b] = [hoop(0, k / n), hoop(0, (k + 1) / n)]
      const at = ([x, y]: P): [number, number] => [u0 + ((u1 - u0) * (x + WIDE)) / (WIDE * 2), v0 + ((v1 - v0) * (y - TOP - 0.1)) / 0.62]
      const corners: P[] = [[a[0], TOP + 0.1, BEHIND], [b[0], TOP + 0.1, BEHIND], [b[0], b[1], BEHIND], [a[0], a[1], BEHIND]]
      s.lettering((i, j) => corners[j ? (i ? 2 : 3) : i], (i, j) => at(corners[j ? (i ? 2 : 3) : i]))
    }
    const sheet: Finish = { colour: '#3f4c38', shine: 0.06 }
    s.skin((a, up) => {
      const [x, z] = [a * 2 - 1, BEHIND - 0.08 - up * (BEHIND - AHEAD - 0.1)]
      const lumps = 0.05 * Math.sin(z * 2.6 + x * 2) + 0.035 * Math.sin(z * 5.1 - x * 4)
      return [x * (WIDE - 0.05), TOP - 0.05 + (0.36 + lumps) * (1 - Math.abs(x) ** 4), z]
    }, [fine(14), fine(30)], sheet, true)
  } else {
    // Sacks of grain, up to the hoops, and on show at the back.
    const grain = [enamel('#d9b04a'), enamel('#cfa53f'), enamel('#e0bb5c')].map((it) => ({ ...it, shine: 0.12 }))
    for (let row = 0; row < 6; row++) for (const [k, [x, y]] of [[-0.8, 3.05], [0, 3.1], [0.8, 3.05], [-0.42, 3.33], [0.42, 3.33]].entries()) sack(x, y + ((row * 7 + k * 3) % 5) * 0.012, -1.02 + row * 0.86, grain[(row + k) % 3])
    s.box([-WIDE + 0.03, WIDE - 0.03], [2.2, 3.1], [BEHIND - 0.5, BEHIND - 0.45], grain[1])
    for (let row = 0; row < 5; row++) for (let k = 0; k < 4 - (row % 2); k++) sack(-0.87 + (row % 2) * 0.29 + k * 0.58, 2.33 + row * 0.235, BEHIND - 0.12, grain[(row * 2 + k) % 3], true)
  }
  return s
}
