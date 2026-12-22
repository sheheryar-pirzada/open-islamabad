/**
 * The player's own figure, put together from the choices made on the starting screen. It is built
 * in code, not Blender, so that any body, hair, beard and clothes go together. Faces -z.
 */
import * as THREE from 'three'

export const CHOICES = {
  body: { man: 'Man', woman: 'Woman' },
  skin: { fair: '#e2b08a', wheat: '#d39f74', tan: '#c48c60', brown: '#a5724a', deep: '#80553a', dark: '#5c3c2a' },
  glasses: { none: 'None', clear: 'Glasses', sun: 'Sunglasses' },
  hair: { short: 'Short', swept: 'Swept', curly: 'Curly', bob: 'Bob', long: 'Long', tail: 'Ponytail', bun: 'Bun', bald: 'Bald' },
  hairColour: { black: '#2b2422', brown: '#4a2f1e', chestnut: '#74431f', henna: '#8f3a14', grey: '#8b8a87', white: '#dcdad4' },
  beard: { none: 'None', stubble: 'Stubble', moustache: 'Moustache', short: 'Short beard', full: 'Full beard' },
  headwear: { none: 'None', topi: 'Topi', pakol: 'Pakol', sindhi: 'Sindhi topi', dupatta: 'Dupatta', hijab: 'Hijab', cap: 'Cap' },
  outfit: { shalwar: 'Shalwar kameez', kurta: 'Kurta and jeans', shirt: 'Shirt and trousers', tshirt: 'T-shirt and jeans' },
  top: {
    white: '#eeebe2', cream: '#d9c9a3', sky: '#8fb4cf', navy: '#22304f', green: '#1d6b48', maroon: '#6f1d2b',
    pink: '#d2668b', mustard: '#c9922b', grey: '#6d7277', black: '#1d1e21',
  },
  bottom: { match: 'match', white: '#eeebe2', denim: '#35507a', faded: '#7d97b5', khaki: '#a08a62', grey: '#4d5156', black: '#1d1e21' },
  over: { none: 'None', waistcoat: 'Waistcoat', shawl: 'Shawl' },
  extra: {
    black: '#1f2023', brown: '#5b4130', camel: '#a9824f', grey: '#73777b', navy: '#24345a', green: '#1c6a47',
    red: '#9c2430', pink: '#d77a9c', teal: '#1f7d80', white: '#ece9e0',
  },
} as const

export type Look = { [K in keyof typeof CHOICES]: string }

const PRESETS: Record<string, Look> = {
  man: {
    body: 'man', skin: 'tan', glasses: 'none', hair: 'short', hairColour: 'black', beard: 'short', headwear: 'none',
    outfit: 'shalwar', top: 'white', bottom: 'match', over: 'waistcoat', extra: 'black',
  },
  woman: {
    body: 'woman', skin: 'tan', glasses: 'none', hair: 'long', hairColour: 'black', beard: 'none', headwear: 'none',
    outfit: 'shalwar', top: 'green', bottom: 'white', over: 'shawl', extra: 'pink',
  },
}
export const DEFAULT_LOOK = PRESETS.man

/** What may be chosen, given the rest. */
export function allowed(look: Look, key: keyof Look): string[] {
  const all = Object.keys(CHOICES[key])
  const woman = look.body === 'woman'
  if (key === 'headwear') return all.filter((it) => !(woman ? ['topi', 'pakol', 'sindhi'] : ['dupatta', 'hijab']).includes(it))
  if (key === 'beard') return woman ? ['none'] : all
  if (key === 'bottom') return look.outfit === 'shalwar' ? all : all.filter((it) => it !== 'match')
  return all
}

/** The nearest look that makes sense, from anything: an old save, or a change of one part. */
export function mend(value: unknown): Look {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  const preset = PRESETS[raw.body === 'woman' ? 'woman' : 'man']
  const look = { ...preset }
  for (const key of Object.keys(CHOICES) as (keyof Look)[]) {
    const wish = raw[key]
    if (typeof wish === 'string' && Object.hasOwn(CHOICES[key], wish)) look[key] = wish
  }
  for (const key of ['headwear', 'beard'] as const) if (!allowed(look, key).includes(look[key])) look[key] = 'none'
  if (!allowed(look, 'bottom').includes(look.bottom)) look.bottom = look.outfit === 'shirt' ? 'khaki' : 'denim'
  return look
}

/** The same person in the other body, with hair and clothes to suit. */
export function swapBody(look: Look, body: string): Look {
  const { skin, hairColour, glasses } = look
  return { ...PRESETS[body === 'woman' ? 'woman' : 'man'], skin, hairColour, glasses }
}

export function randomLook(): Look {
  const one = (list: string[]) => list[Math.floor(Math.random() * list.length)]
  const look = { ...PRESETS[one(['man', 'woman'])] }
  for (const key of ['skin', 'hair', 'hairColour', 'beard', 'outfit', 'top', 'over', 'extra'] as const) look[key] = one(allowed(look, key))
  if (Math.random() < 0.6) look.hairColour = 'black'
  if (look.body === 'woman' && ['short', 'bald'].includes(look.hair)) look.hair = 'long'
  if (look.body === 'man' && !['short', 'swept', 'curly', 'bald'].includes(look.hair)) look.hair = 'swept'
  look.bottom = one(allowed(look, 'bottom'))
  look.headwear = Math.random() < 0.4 ? one(allowed(look, 'headwear')) : 'none'
  look.glasses = Math.random() < 0.3 ? one(['clear', 'sun']) : 'none'
  return mend(look)
}

// --- shapes --------------------------------------------------------------------------

/** One slice of a shape: height, half width, half depth, and how far back its middle is. */
type Ring = [y: number, x: number, z: number, back?: number]
type Point = [x: number, y: number, z: number]

const { lerp, clamp, smoothstep } = THREE.MathUtils

/** A slice of a set of rings at any height, along a smooth curve through them. */
function slice(rings: Ring[], t: number): Required<Ring> {
  const i = Math.min(Math.floor(t), rings.length - 2)
  const s = t - i
  const at = (n: number) => rings[clamp(n, 0, rings.length - 1)]
  const curve = (k: 1 | 2 | 3) => {
    const [a, b, c, d] = [at(i - 1)[k] ?? 0, at(i)[k] ?? 0, at(i + 1)[k] ?? 0, at(i + 2)[k] ?? 0]
    const smooth = b + 0.5 * s * (c - a + s * (2 * a - 5 * b + 4 * c - d + s * (3 * (b - c) + d - a)))
    return clamp(smooth, Math.min(b, c), Math.max(b, c))
  }
  return [lerp(at(i)[0], at(i + 1)[0], s), curve(1), curve(2), curve(3)]
}

function at(rings: Ring[], y: number): Required<Ring> {
  let i = 0
  while (i < rings.length - 2 && rings[i + 1][0] > y) i++
  return slice(rings, i + clamp((rings[i][0] - y) / (rings[i][0] - rings[i + 1][0]), 0, 1))
}

function build(points: number[], across: number, closed: boolean): THREE.BufferGeometry {
  const rows = points.length / 3 / across
  const index: number[] = []
  for (let i = 0; i < rows - 1; i++) {
    for (let k = 0; k < (closed ? across : across - 1); k++) {
      const [a, b] = [i * across + k, i * across + ((k + 1) % across)]
      index.push(a, a + across, b, b, a + across, b + across)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return geometry
}

/** Cloth or skin over rings, from the top down. `open` leaves out part of the front, by height. */
function loft(rings: Ring[], options: { from?: number; to?: number; open?: (y: number) => number; grow?: number; sides?: number } = {}) {
  const { from = 0, to = Math.PI * 2, open, grow = 0, sides = 28 } = options
  const closed = !open && to - from > 6.28
  const [rows, across] = [(rings.length - 1) * 4, closed ? sides : sides + 1]
  const points: number[] = []
  for (let i = 0; i <= rows; i++) {
    const [y, x, z, back] = slice(rings, i / 4)
    const gap = open ? open(y) : 0
    for (let k = 0; k < across; k++) {
      // 0 is the front, going round by the right.
      const a = lerp(from + gap, to - gap, k / sides)
      points.push(Math.sin(a) * (x + grow), y, back - Math.cos(a) * (z + grow))
    }
  }
  return build(points, across, closed)
}

/** Down the front of a set of rings, from one height to another. */
function strip(rings: Ring[], high: number, low: number, half: number, grow = 0.003) {
  const rows: Ring[] = []
  for (let i = 0; i <= 8; i++) rows.push(at(rings, lerp(high, low, i / 8)))
  const width = half / rows[4][1]
  return loft(rows, { from: -width, to: width, grow, sides: 4 })
}

/** A flat length of cloth along a path, facing away from the body. */
function drape(path: Point[], width: number, thick = 0.007) {
  const curve = new THREE.CatmullRomCurve3(path.map((p) => new THREE.Vector3(...p)))
  const points: number[] = []
  const [rows, across] = [48, 14]
  for (let i = 0; i <= rows; i++) {
    const p = curve.getPoint(i / rows)
    const along = curve.getTangent(i / rows)
    const out = new THREE.Vector3(p.x, Math.max(p.y - 1.36, 0) * 2.5, p.z).normalize()
    const side = new THREE.Vector3().crossVectors(along, out).normalize()
    out.crossVectors(side, along)
    for (let k = 0; k < across; k++) {
      const a = (k / across) * Math.PI * 2
      const fold = Math.cos(a) * width
      points.push(...p.clone().addScaledVector(side, fold).addScaledVector(out, Math.sin(a) * thick + 0.004 * Math.sin(fold * 130)).toArray())
    }
  }
  return build(points, across, true)
}

function tube(path: Point[], radius: number, sides = 6) {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path.map((p) => new THREE.Vector3(...p))), path.length * 4, radius, sides)
}

const blob = (x: number, y: number, z: number, sx: number, sy: number, sz: number) =>
  new THREE.SphereGeometry(1, 16, 12).scale(sx, sy, sz).translate(x, y, z)

// --- the head, about its middle ------------------------------------------------------------

const SKULL = [0.081, 0.122, 0.1]

/** A point on the head in a given direction. */
function skull(x: number, y: number, z: number, jaw: number): Point {
  const low = Math.max(-y, 0)
  const back = z > 0 ? 1 - 0.3 * low : 1
  const socket = z < 0 ? 0.006 * Math.exp(-(((Math.abs(x * SKULL[0]) - 0.031) / 0.016) ** 2) - ((y * SKULL[1] - 0.012) / 0.013) ** 2) : 0
  return [x * SKULL[0] * (1 - jaw * low ** 1.7), y * SKULL[1], z * SKULL[2] * back + socket - 0.008 * low * (z < 0 ? -z : 0)]
}

/** How far forward the face is at a point seen from the front. */
function faceAt(x: number, y: number, jaw: number): number {
  const v = y / SKULL[1]
  const u = x / (SKULL[0] * (1 - jaw * Math.max(-v, 0) ** 1.7))
  return skull(u, v, -Math.sqrt(Math.max(1 - u * u - v * v, 0)), jaw)[2]
}

/** Something that lies on the head, as thick as `depth` says. It sinks out of sight where that is below 0. */
function shell(jaw: number, depth: (round: number, y: number, x: number, z: number) => number, drop = 0, fine = 1): THREE.BufferGeometry {
  const [rows, across] = [56 * fine, 72 * fine]
  const points: number[] = []
  for (let i = 0; i <= rows; i++) {
    const v = (i / rows) * Math.PI
    for (let k = 0; k < across; k++) {
      const a = (k / across) * Math.PI * 2
      const [x, y, z] = [Math.sin(v) * Math.sin(a), Math.cos(v), -Math.sin(v) * Math.cos(a)]
      const p = skull(x, y, z, jaw)
      const out = Math.max(depth(Math.atan2(Math.abs(p[0]), -p[2]), p[1], p[0], p[2]), -0.008)
      points.push(p[0] + x * out, p[1] + y * out - drop * Math.max(out, 0) * Math.max(-y, 0), p[2] + z * out)
    }
  }
  return build(points, across, true)
}

/** Straight lines between [round the head, height] points. */
function line(points: [number, number][], round: number): number {
  for (let i = 1; i < points.length; i++) {
    const [[a, p], [b, q]] = [points[i - 1], points[i]]
    if (round <= b) return lerp(p, q, clamp((round - a) / (b - a), 0, 1))
  }
  return points[points.length - 1][1]
}

const HAIRLINE: [number, number][] = [[0, 0.077], [0.5, 0.073], [0.85, 0.05], [1.1, 0.018], [1.4, 0.002], [1.75, -0.02], [2.2, -0.055], [3.2, -0.07]]
const BEARDLINE: [number, number][] = [[0, -0.0325], [0.28, -0.0345], [0.45, -0.046], [0.65, -0.054], [0.85, -0.048], [1.05, -0.03], [1.2, -0.008], [1.35, 0.008], [1.5, 0.012]]
const edge = (distance: number, thick: number, soft = 0.012) => lerp(-0.008, thick, smoothstep(distance, 0, soft))

/** How far inside the bearded part of the face, in metres. */
function bearded(round: number, y: number, x: number): number {
  const lips = (Math.hypot(x / 0.027, (y + 0.0535) / 0.0095) - 1) * 0.009
  return Math.min(line(BEARDLINE, round) - y, lips, (1.5 - round) * 0.08)
}

// --- the figure ------------------------------------------------------------------------

const [UPPER, FORE] = [0.275, 0.325] // shoulder to elbow, and elbow to palm

interface Limb { root: THREE.Group; joint: THREE.Group }

export class Person {
  group = new THREE.Group()
  private figure = new THREE.Group()
  private arms: Limb[] = []
  private legs: Limb[] = []
  private flaps: THREE.Group[] = [] // the kameez below the hips, front and back
  private materials = new Map<string, THREE.Material>()

  constructor(look: Look = DEFAULT_LOOK) {
    this.group.add(this.figure)
    this.wear(look)
  }

  /** Change into another look. */
  wear(choice: Look) {
    const look = mend(choice)
    this.figure.traverse((it) => {
      if (it instanceof THREE.Mesh) it.geometry.dispose()
    })
    for (const material of this.materials.values()) material.dispose()
    this.materials.clear()
    this.figure.clear()
    this.arms = []
    this.legs = []
    this.flaps = []
    this.figure.scale.setScalar(look.body === 'woman' ? 0.945 : 1)
    this.dress(look)
    this.stride(0, 0, false)
  }

  private add(to: THREE.Object3D, geometry: THREE.BufferGeometry, colour: string, kind: 'plain' | 'painted' | 'clear' = 'plain') {
    const key = `${kind} ${colour}`
    let material = this.materials.get(key)
    if (!material) {
      material = new THREE.MeshLambertMaterial({
        color: colour, side: THREE.DoubleSide, vertexColors: kind === 'painted',
        ...(kind === 'clear' ? { transparent: true, opacity: 0.25 } : {}),
      })
      this.materials.set(key, material)
    }
    const mesh = new THREE.Mesh(geometry, material)
    mesh.castShadow = kind !== 'clear'
    to.add(mesh)
    return mesh
  }

  private dress(look: Look) {
    const woman = look.body === 'woman'
    const skin = CHOICES.skin[look.skin as 'tan']
    const top = CHOICES.top[look.top as 'white']
    const bottom = look.bottom === 'match' ? top : CHOICES.bottom[look.bottom as 'white']
    const extra = CHOICES.extra[look.extra as 'black']
    const long = look.outfit === 'shalwar' || look.outfit === 'kurta'
    const trim = '#' + new THREE.Color(top).lerp(new THREE.Color(new THREE.Color(top).getHSL({ h: 0, s: 0, l: 0 }).l > 0.4 ? '#4a4336' : '#e3c98a'), 0.45).getHexString()
    const { figure } = this

    const torso: Ring[] = woman
      ? [[1.485, 0.05, 0.05, 0.008], [1.46, 0.075, 0.062, 0.006], [1.435, 0.128, 0.078], [1.4, 0.165, 0.092], [1.33, 0.168, 0.112, -0.004], [1.255, 0.163, 0.13, -0.012],
        [1.17, 0.147, 0.112, -0.004], [1.08, 0.143, 0.105], [0.99, 0.168, 0.118, 0.004], [0.92, 0.183, 0.127, 0.006]]
      : [[1.49, 0.058, 0.057, 0.008], [1.465, 0.085, 0.07, 0.006], [1.44, 0.145, 0.088], [1.4, 0.186, 0.104], [1.32, 0.196, 0.122, -0.002], [1.23, 0.188, 0.124, -0.002],
        [1.12, 0.175, 0.118], [1.02, 0.174, 0.118], [0.92, 0.18, 0.122]]
    this.add(figure, loft(torso), top)
    this.add(figure, loft([[1.56, 0.048, 0.052, 0.012], [1.5, 0.05, 0.054, 0.01], [1.44, 0.064, 0.06, 0.006]]), skin)
    // Hips, behind the kameez or below the shirt.
    this.add(figure, loft([[0.97, 0.168, 0.112], [0.88, 0.176, 0.117], [0.8, 0.15, 0.108], [0.745, 0.02, 0.03]]), bottom)

    if (long) {
      const [wide, deep, hem] = woman ? [0.222, 0.165, 0.5] : [0.215, 0.158, 0.53]
      for (const side of [0, 1]) {
        const flap = new THREE.Group()
        flap.position.y = 0.95
        const last = torso[torso.length - 1]
        const rings: Ring[] = [[0.01, last[1] + 0.001, last[2] + 0.001, last[3]], [-0.09, last[1] + 0.014, last[2] + 0.012], [hem - 0.95, wide, deep]]
        const from = side ? Math.PI / 2 : -Math.PI / 2
        this.add(flap, loft(rings, { from, to: from + Math.PI, sides: 18 }), top)
        if (woman) this.add(flap, loft([[hem - 0.92, wide - 0.002, deep - 0.002], [hem - 0.951, wide, deep]], { from, to: from + Math.PI, sides: 18, grow: 0.003 }), trim)
        this.flaps.push(flap)
        figure.add(flap)
      }
      this.add(figure, strip(torso, 1.462, 1.17, 0.016), woman ? trim : top)
      this.add(figure, loft([[1.505, 0.056, 0.058, 0.008], [1.487, 0.06, 0.06, 0.008], [1.466, 0.078, 0.067, 0.006]], { open: () => 0.16 }), woman ? trim : top)
    } else {
      this.add(figure, loft([[0.94, 0.181, 0.123, 0.003], [0.87, 0.188, 0.128, 0.003]], { grow: 0.002 }), top)
      if (look.outfit === 'shirt') {
        this.add(figure, strip(torso, 1.455, 0.93, 0.014), top)
        this.add(figure, loft([[1.512, 0.056, 0.058, 0.01], [1.5, 0.064, 0.066, 0.008], [1.462, 0.092, 0.085, 0.004]], { open: (y) => (y > 1.49 ? 0.16 : 0.34) }), top)
      } else this.add(figure, loft([[1.497, 0.054, 0.056, 0.008], [1.478, 0.07, 0.064, 0.006]], { grow: 0.003 }), trim)
    }
    if (look.outfit !== 'tshirt') {
      for (let y = 1.43; y > (long ? 1.19 : 0.95); y -= 0.062) {
        const [, , z, back] = at(torso, y)
        this.add(figure, blob(0, y, back - z - 0.004, 0.0052, 0.0052, 0.003), trim)
      }
    }
    if (look.over === 'waistcoat') {
      const coat = torso.filter(([y]) => y < 1.47).map(([y, x, z, back]): Ring => [y === 0.92 ? 0.9 : y, x, z, back])
      const open = (y: number) => 0.035 + 0.42 * smoothstep(y, 1.27, 1.45)
      this.add(figure, loft(coat, { open, grow: 0.013, sides: 40 }), extra)
      for (const y of [1.24, 1.17, 1.1, 1.03]) {
        const [, , z, back] = at(torso, y)
        this.add(figure, blob(0.02, y, back - z - 0.015, 0.007, 0.007, 0.004), '#c9a35a')
      }
      const [, x, z] = at(torso, 1.3)
      this.add(figure, new THREE.BoxGeometry(0.07, 0.009, 0.004).rotateY(-0.55).translate(x * 0.52, 1.29, -z * 0.86 - 0.013), '#c9a35a')
    }
    if (look.over === 'shawl' || look.headwear === 'dupatta') {
      const [w, d] = woman ? [0.128, 0.118] : [0.145, 0.118]
      if (woman) {
        // Across the front, with both ends down the back.
        this.add(figure, drape([[-w, 0.98, d + 0.035], [-w, 1.25, d + 0.03], [-w + 0.005, 1.445, 0.035], [-w + 0.03, 1.4, -d + 0.002], [0, 1.325, -d - 0.037],
          [w - 0.03, 1.4, -d + 0.002], [w - 0.005, 1.445, 0.035], [w, 1.25, d + 0.03], [w, 0.98, d + 0.035]], 0.055), extra)
      } else {
        // Over one shoulder and round the other, as a chadar is worn.
        this.add(figure, drape([[-w, 0.86, -d - 0.04], [-w, 1.2, -d - 0.035], [-w + 0.005, 1.46, 0.0], [-0.05, 1.36, d + 0.02], [w - 0.02, 1.4, d - 0.02], [w, 1.462, 0.0],
          [w, 1.2, -d - 0.035], [w, 0.92, -d - 0.042]], 0.062), extra)
      }
    }

    for (const side of [-1, 1]) {
      this.arm(side, woman, look.outfit === 'tshirt' ? 'short' : 'long', top, skin)
      this.leg(side, look.outfit === 'shalwar', bottom, skin, long, woman)
    }
    const head = new THREE.Group()
    head.position.y = 1.622
    head.scale.setScalar(1.08)
    figure.add(head)
    this.head(head, look, skin, extra)
    if (look.headwear === 'hijab') {
      this.add(figure, loft([[1.58, 0.086, 0.094, 0.004], [1.52, 0.075, 0.084, 0.002], [1.47, 0.115, 0.093], [1.42, 0.178, 0.114], [1.35, 0.19, 0.142, -0.006], [1.27, 0.172, 0.146, -0.012]], { grow: 0.004 }), extra)
    }
  }

  private arm(side: number, woman: boolean, sleeve: 'short' | 'long', cloth: string, skin: string) {
    const root = new THREE.Group()
    root.position.set(side * (woman ? 0.158 : 0.182), 1.392, 0)
    const joint = new THREE.Group()
    joint.position.y = -0.275
    const slim = woman ? 0.86 : 1
    const ring = (y: number, x: number, z: number): Ring => [y, x * slim, z * slim]
    if (sleeve === 'long') {
      this.add(root, loft([ring(0.036, 0.001, 0.001), ring(0.033, 0.02, 0.026), ring(0.018, 0.042, 0.05), ring(-0.025, 0.053, 0.062), ring(-0.12, 0.055, 0.06), ring(-0.29, 0.048, 0.052)], { sides: 18 }), cloth)
      this.add(joint, loft([ring(0.035, 0.04, 0.044), ring(0, 0.048, 0.052), ring(-0.12, 0.045, 0.048), ring(-0.225, 0.041, 0.043), ring(-0.24, 0.037, 0.04)], { sides: 18 }), cloth)
    } else {
      this.add(root, loft([ring(0.036, 0.001, 0.001), ring(0.033, 0.02, 0.026), ring(0.018, 0.042, 0.05), ring(-0.025, 0.053, 0.062), ring(-0.1, 0.059, 0.064), ring(-0.17, 0.058, 0.063)], { sides: 18 }), cloth)
      this.add(root, loft([ring(-0.1, 0.044, 0.047), ring(-0.2, 0.042, 0.046), ring(-0.29, 0.036, 0.039)], { sides: 16 }), skin)
      this.add(joint, loft([ring(0.03, 0.03, 0.033), ring(0, 0.037, 0.04), ring(-0.07, 0.038, 0.041), ring(-0.24, 0.024, 0.028)], { sides: 16 }), skin)
    }
    this.add(joint, loft([ring(-0.215, 0.022, 0.026), ring(-0.255, 0.021, 0.031), ring(-0.3, 0.019, 0.042), ring(-0.345, 0.016, 0.04), ring(-0.39, 0.013, 0.036), ring(-0.413, 0.01, 0.027), ring(-0.422, 0.002, 0.006)], { sides: 14 }), skin)
    this.add(joint, tube([[-side * 0.002, -0.27, -0.022], [-side * 0.006, -0.3, -0.046], [-side * 0.008, -0.337, -0.053]], 0.0105 * slim), skin)
    root.add(joint)
    this.figure.add(root)
    this.arms.push({ root, joint })
  }

  private leg(side: number, baggy: boolean, cloth: string, skin: string, chappal: boolean, woman: boolean) {
    const root = new THREE.Group()
    root.position.set(side * 0.088, 0.88, 0)
    const joint = new THREE.Group()
    joint.position.y = -0.41
    if (baggy) {
      this.add(root, loft([[0.03, 0.08, 0.1], [-0.08, 0.097, 0.115], [-0.25, 0.1, 0.115], [-0.43, 0.092, 0.102]], { sides: 20 }), cloth)
      this.add(joint, loft([[0.06, 0.08, 0.088], [0, 0.092, 0.102], [-0.14, 0.089, 0.098], [-0.28, 0.072, 0.082], [-0.34, 0.057, 0.066], [-0.375, 0.058, 0.067]], { sides: 20 }), cloth)
    } else {
      this.add(root, loft([[0.03, 0.078, 0.1], [-0.1, 0.084, 0.098], [-0.28, 0.071, 0.081], [-0.43, 0.059, 0.066]], { sides: 20 }), cloth)
      this.add(joint, loft([[0.045, 0.052, 0.058], [0, 0.06, 0.067], [-0.12, 0.059, 0.069], [-0.28, 0.051, 0.06], [-0.395, 0.053, 0.064]], { sides: 20 }), cloth)
    }
    // Feet, as rings from heel to toe laid on their side. The ground is 0.47 below the knee.
    const along = (rings: [z: number, x: number, high: number][], low: number) =>
      loft(rings.map(([z, x, high]): Ring => [-z, x, high / 2, high / 2]), { sides: 16 }).applyMatrix4(
        new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, 1, low - 0.47, 0, -1, 0, 0, 0, 0, 0, 1))
    this.add(joint, loft([[-0.3, 0.036, 0.042], [-0.42, 0.032, 0.04, 0.004]], { sides: 14 }), skin)
    if (chappal) {
      const leather = woman ? '#8a5a2b' : '#4b2f1d'
      this.add(joint, along([[0.075, 0.012, 0.03], [0.055, 0.033, 0.06], [0, 0.036, 0.075], [-0.07, 0.042, 0.05], [-0.13, 0.043, 0.032], [-0.165, 0.026, 0.02], [-0.178, 0.006, 0.01]], 0.018), skin)
      this.add(joint, along([[0.092, 0.012, 0.022], [0.07, 0.036, 0.022], [-0.02, 0.038, 0.022], [-0.11, 0.05, 0.022], [-0.165, 0.036, 0.022], [-0.19, 0.008, 0.022]], 0), '#2a1d15')
      this.add(joint, along([[-0.055, 0.044, 0.062], [-0.085, 0.049, 0.054], [-0.125, 0.05, 0.043]], 0.014), leather)
      if (!woman) this.add(joint, loft([[-0.395, 0.037, 0.047, 0.012], [-0.415, 0.038, 0.049, 0.014]], { sides: 16 }), leather)
      else this.add(joint, along([[0.085, 0.02, 0.05], [0.06, 0.038, 0.055], [0.03, 0.04, 0.045]], 0.014), leather)
    } else {
      this.add(joint, along([[0.09, 0.012, 0.05], [0.075, 0.036, 0.085], [0.01, 0.043, 0.1], [-0.05, 0.046, 0.078], [-0.12, 0.05, 0.052], [-0.17, 0.038, 0.042], [-0.192, 0.008, 0.025]], 0.012), '#e9e8e4')
      this.add(joint, along([[0.098, 0.014, 0.026], [0.078, 0.041, 0.026], [-0.05, 0.048, 0.026], [-0.12, 0.054, 0.026], [-0.178, 0.04, 0.026], [-0.2, 0.01, 0.026]], 0), '#c9c7c0')
      for (const z of [-0.035, -0.06, -0.085]) this.add(joint, new THREE.BoxGeometry(0.045, 0.004, 0.009).rotateX(0.42).translate(0, -0.373 + z * 0.38, z), '#8f9499')
    }
    root.add(joint)
    this.figure.add(root)
    this.legs.push({ root, joint })
  }

  private head(head: THREE.Group, look: Look, skin: string, extra: string) {
    const woman = look.body === 'woman'
    const jaw = woman ? 0.4 : 0.27
    const hair = CHOICES.hairColour[look.hairColour as 'black']
    const covered = look.headwear !== 'none'
    const mix = (a: string, b: string, t: number) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString()

    // Skin, a little warmer in the cheeks, and darker where a beard is shaved.
    const face = shell(jaw, () => 0)
    const p = face.attributes.position
    const tint = new Float32Array(p.count * 3)
    const [base, blush, shade, c] = [new THREE.Color(skin), new THREE.Color(mix(skin, '#c0523c', 0.22)), new THREE.Color(mix(skin, hair, 0.55)), new THREE.Color()]
    for (let i = 0; i < p.count; i++) {
      const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)]
      c.copy(base)
      if (z < 0) c.lerp(blush, 0.8 * Math.exp(-(((Math.abs(x) - 0.045) / 0.02) ** 2) - ((y + 0.025) / 0.02) ** 2))
      if (look.beard === 'stubble') c.lerp(shade, 0.75 * smoothstep(bearded(Math.atan2(Math.abs(x), -z), y, x), -0.002, 0.012))
      c.toArray(tint, i * 3)
    }
    face.setAttribute('color', new THREE.BufferAttribute(tint, 3))
    this.add(head, face, '#ffffff', 'painted')

    for (const side of [-1, 1]) {
      const [x, y] = [side * 0.031, 0.012]
      const z = faceAt(x, y, jaw)
      if (!['hijab', 'dupatta'].includes(look.headwear)) this.add(head, blob(side * 0.082, -0.004, 0.012, 0.011, 0.027, 0.017).rotateY(side * 0.12), skin)
      this.add(head, blob(x, y, z + 0.003, 0.0145, 0.0085, 0.0075), '#f3f0ea')
      this.add(head, blob(x, y, z - 0.0025, 0.0068, 0.0072, 0.0035), '#2b1a10')
      this.add(head, blob(x + 0.002, y + 0.0025, z - 0.0058, 0.0016, 0.0016, 0.001), '#ffffff')
      // Lids and brows follow the face.
      const across = (points: [number, number][], out: number): Point[] => points.map(([u, v]) => [side * u, v, faceAt(side * u, v, jaw) - out])
      this.add(head, tube(across([[0.0155, 0.0125], [0.023, 0.0195], [0.032, 0.0215], [0.041, 0.0185], [0.0475, 0.0135]], 0.006), woman ? 0.0021 : 0.0016), '#1a120d')
      this.add(head, tube(across(woman ? [[0.015, 0.035], [0.027, 0.0405], [0.038, 0.0405], [0.049, 0.034]] : [[0.012, 0.0335], [0.025, 0.0385], [0.038, 0.0395], [0.05, 0.034]], 0.001),
        woman ? 0.0024 : 0.0033), look.hairColour === 'white' || look.hairColour === 'grey' ? hair : mix(hair, '#17130f', 0.4))
    }
    this.add(head, loft([[0.03, 0.006, 0.004, -0.093], [0.012, 0.0075, 0.009, -0.095], [-0.008, 0.0095, 0.0145, -0.0975], [-0.019, 0.0145, 0.0185, -0.0975], [-0.027, 0.0125, 0.0125, -0.0965],
      [-0.031, 0.003, 0.003, -0.095]], { sides: 16 }).scale(woman ? 0.86 : 1, 1, 1), skin)
    const lips = woman ? mix(skin, '#a32c3a', 0.55) : mix(skin, '#7e3a30', 0.4)
    const smile = (half: number, y: number, out: number): Point[] => [-1, -0.75, -0.4, 0, 0.4, 0.75, 1].map((t) => {
      const [x, v] = [t * half, y + 0.0042 * t * t]
      return [x, v, faceAt(x, v, jaw) - out]
    })
    this.add(head, tube(smile(0.015, -0.0508, -0.0012), 0.0031, 8), lips)
    this.add(head, tube(smile(0.0135, -0.0566, -0.001), 0.0037, 8), lips)
    this.add(head, tube(smile(0.0225, -0.0537, 0.0009), 0.0011), mix(lips, '#2a100a', 0.55))

    this.beard(head, look.beard, hair, jaw)
    this.hair(head, look, hair, jaw, covered)
    this.headwear(head, look.headwear, extra, jaw)
    if (look.glasses !== 'none') {
      const dark = look.glasses === 'sun'
      for (const side of [-1, 1]) {
        const z = -0.112
        this.add(head, new THREE.TorusGeometry(0.0205, 0.0017, 6, 28).scale(1.12, 0.92, 1).translate(side * 0.031, 0.01, z), '#17181a')
        this.add(head, new THREE.CircleGeometry(0.0205, 28).scale(1.12, 0.92, 1).translate(side * 0.031, 0.01, z), dark ? '#101214' : '#cfe2ea', dark ? 'plain' : 'clear')
        this.add(head, tube([[side * 0.053, 0.014, z], [side * 0.076, 0.014, -0.075], [side * 0.087, 0.012, 0.01]], 0.0016), '#17181a')
      }
      this.add(head, tube([[-0.0085, 0.013, -0.112], [0, 0.0155, -0.114], [0.0085, 0.013, -0.112]], 0.0016), '#17181a')
    }
  }

  private beard(head: THREE.Group, beard: string, hair: string, jaw: number) {
    if (beard === 'short' || beard === 'full') {
      const full = beard === 'full'
      this.add(head, shell(jaw, (round, y, x) => {
        const chin = full ? 0.013 + 0.02 * smoothstep(-y, 0.05, 0.11) : 0.0075
        return edge(bearded(round, y, x), chin + 0.0012 * Math.sin(x * 900) * Math.sin(y * 700), full ? 0.018 : 0.012)
      }, full ? 1.4 : 0, 2), hair)
    } else if (beard === 'moustache') {
      const path = [-0.033, -0.022, -0.01, 0, 0.01, 0.022, 0.033].map((x): Point => {
        const y = -0.0385 - 6.5 * x * x
        return [x, y, faceAt(x, y, jaw) - 0.002]
      })
      this.add(head, tube(path, 0.0052, 8), hair)
    }
  }

  private hair(head: THREE.Group, look: Look, hair: string, jaw: number, covered: boolean) {
    const { hair: style, headwear } = look
    if (style === 'bald' || headwear === 'hijab') return
    const thick = { short: 0.011, swept: 0.013, curly: 0.03, bob: 0.018, long: 0.016, tail: 0.011, bun: 0.011 }[style] ?? 0.012
    this.add(head, shell(jaw, (round, y, x, z) => {
      let deep = thick
      if (style === 'short') deep += 0.009 * smoothstep(y, 0.05, 0.1)
      if (style === 'swept') deep += 0.024 * smoothstep(y, 0.05, 0.1) * smoothstep(-z + x * 0.5, -0.05, 0.07)
      if (style === 'curly') deep += 0.007 * Math.sin(x * 210 + y * 60) * Math.sin(y * 190) * Math.sin(z * 200 + 1)
      else deep += 0.001 * Math.sin((x + (z > 0 ? 0 : z * 0.5)) * 520)
      if (covered) deep = Math.min(deep, 0.007)
      // A middle parting for longer hair.
      const parted = ['bob', 'long'].includes(style) ? 0.007 * Math.exp(-((x / 0.004) ** 2)) * smoothstep(y, 0.06, 0.09) : 0
      const low = ['bob', 'long'].includes(style) ? line([[0, 0.079], [0.4, 0.07], [0.75, 0.035], [1.0, -0.01], [1.3, -0.05], [3.2, -0.09]], round) : line(HAIRLINE, round)
      return edge(y - low, deep - parted, 0.014)
    }, 0, 2), hair)
    if (style === 'long' || style === 'bob') {
      const rings: Ring[] = style === 'long'
        ? [[0.03, 0.093, 0.1, 0.012], [-0.05, 0.096, 0.102, 0.014], [-0.13, 0.1, 0.094, 0.026], [-0.22, 0.113, 0.085, 0.052], [-0.31, 0.105, 0.075, 0.062], [-0.35, 0.09, 0.062, 0.066]]
        : [[0.03, 0.095, 0.104, 0.01], [-0.04, 0.1, 0.107, 0.01], [-0.095, 0.1, 0.1, 0.012], [-0.115, 0.093, 0.09, 0.012]]
      const open = (y: number) => 1.25 + (style === 'long' ? 0.35 * smoothstep(-y, 0.1, 0.25) : 0)
      this.add(head, loft(rings, { open }), hair)
      this.add(head, loft(rings.map(([y, x, z, back]): Ring => [y, x - 0.013, z - 0.013, back]), { open }), hair)
    } else if (style === 'bun' && !covered) this.add(head, blob(0, 0.05, 0.118, 0.04, 0.038, 0.034), hair)
    else if (style === 'tail') {
      this.add(head, tube([[0, 0.03, 0.09], [0, 0.035, 0.125], [0, -0.03, 0.15], [0, -0.13, 0.142], [0, -0.21, 0.128]], 0.02, 10).scale(1.15, 1, 1), hair)
      this.add(head, new THREE.TorusGeometry(0.02, 0.006, 6, 16).translate(0, 0.034, 0.112), '#8c2436')
    }
  }

  private headwear(head: THREE.Group, kind: string, extra: string, jaw: number) {
    if (kind === 'topi') {
      this.add(head, shell(jaw, (_, y, __, z) => edge(y - 0.063 + z * 0.12, 0.012, 0.004)), '#f1eee6')
    } else if (kind === 'sindhi') {
      const rings: Ring[] = [[0.13, 0.004, 0.004], [0.128, 0.05, 0.062], [0.119, 0.076, 0.092], [0.052, 0.09, 0.108, 0.002]]
      this.add(head, loft(rings), '#b3202c')
      const bands: [number, string][] = [[0.112, '#f0e8d2'], [0.095, '#1f2023'], [0.078, '#f0e8d2'], [0.062, '#d9a32b']]
      for (const [y, colour] of bands) {
        const [, x, z, back] = at(rings, y)
        this.add(head, loft([[y + 0.003, x, z, back], [y - 0.003, x + 0.0007, z + 0.0008, back]], { grow: 0.0015 }), colour)
        for (let k = 0; k < 14; k++) {
          const a = ((k + (y > 0.09 ? 0.5 : 0)) / 14) * Math.PI * 2
          this.add(head, blob(Math.sin(a) * (x + 0.002), y - 0.009, back - Math.cos(a) * (z + 0.002), 0.004, 0.004, 0.004), colour)
        }
      }
    } else if (kind === 'pakol') {
      this.add(head, loft([[0.137, 0.004, 0.004, 0.002], [0.134, 0.085, 0.1, 0.002], [0.126, 0.101, 0.118, 0.002], [0.115, 0.099, 0.116, 0.002], [0.08, 0.09, 0.107, 0.002]]), '#8b6f50')
      const roll = Array.from({ length: 24 }, (_, k) => {
        const a = (k / 24) * Math.PI * 2
        return new THREE.Vector3(Math.sin(a) * 0.091, 0.081 - Math.cos(a) * 0.004, 0.002 - Math.cos(a) * 0.108)
      })
      this.add(head, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(roll, true), 72, 0.0165, 10, true), '#7d6147')
    } else if (kind === 'cap') {
      this.add(head, shell(jaw, (_, y, __, z) => edge(y - 0.057 + z * 0.1, 0.014, 0.004)), extra)
      const peak: number[] = []
      for (let i = 0; i <= 6; i++) {
        for (let k = 0; k <= 16; k++) {
          const a = lerp(-1.02, 1.02, k / 16)
          const out = (i / 6) * 0.075 * Math.cos(a * 1.45) ** 0.6
          peak.push(Math.sin(a) * 0.09, 0.069 - out * 0.2 - 0.022 * Math.sin(a) ** 2, -Math.cos(a) * 0.107 - (Number.isFinite(out) ? out : 0))
        }
      }
      this.add(head, build(peak, 17, false), extra)
      this.add(head, blob(0, 0.137, 0, 0.007, 0.004, 0.007), extra)
    } else if (kind === 'hijab') {
      this.add(head, shell(jaw, (_, y, x, z) => {
        const oval = Math.hypot(x / 0.064, (y + 0.012) / 0.092) - 1
        return z < 0 ? edge(oval * 0.06, 0.013, 0.006) : 0.013
      }), extra)
    } else if (kind === 'dupatta') {
      // Set back on the hair, and falling to the shoulders.
      this.add(head, shell(jaw, (round, y) => edge(Math.min(round - 0.95 + smoothstep(y, 0.03, 0.12) * 0.9, 1) * 0.06, 0.021 + 0.0015 * Math.sin(round * 22), 0.008)), extra)
      this.add(head, loft([[0.03, 0.101, 0.118, 0.006], [-0.06, 0.106, 0.115, 0.014], [-0.14, 0.118, 0.108, 0.022], [-0.19, 0.15, 0.11, 0.02], [-0.26, 0.17, 0.13, 0.018], [-0.36, 0.165, 0.14, 0.02]],
        { open: (y) => 1.2 + 0.25 * smoothstep(-y, 0.05, 0.3) }), extra)
    }
  }

  /** `phase` runs through a stride; `effort` is 0 standing, 1 running. */
  stride(phase: number, effort: number, airborne: boolean) {
    const going = Math.min(effort * 6, 1)
    const swing = airborne ? 0.5 : Math.sin(phase) * (0.15 + 0.65 * effort) * going
    const bend = (0.45 + 0.9 * effort) * going // knees fold as the foot comes forward
    const lift = airborne ? [0.9, 0.5] : [Math.max(Math.cos(phase), 0) * bend, Math.max(-Math.cos(phase), 0) * bend]
    this.legs.forEach(({ root, joint }, i) => {
      root.rotation.set((i ? -swing : swing) + lift[i] * 0.3, 0, 0)
      joint.rotation.x = -lift[i]
    })
    this.arms.forEach(({ root, joint }, i) => {
      root.rotation.set((i ? swing : -swing) * 0.8, 0, (i ? 1 : -1) * (0.13 + 0.05 * effort))
      joint.rotation.x = 0.16 + 1.1 * effort * going + (airborne ? 0.4 : 0)
    })
    this.flap()
    this.group.rotation.x = -0.12 * effort
  }

  /** Sitting back in a harness, holding the brake lines. `pull` is -1 left to 1 right. */
  hang(pull: number) {
    for (const { root, joint } of this.legs) {
      root.rotation.x = 1.25
      joint.rotation.x = -0.75
    }
    this.arms.forEach(({ root, joint }, i) => {
      root.rotation.set(2.7 + Math.min(i ? -pull : pull, 0) * 0.7, 0, i ? 0.2 : -0.2)
      joint.rotation.x = 0.25
    })
    this.flap()
    this.group.rotation.x = 0.2
  }

  /** At the wheel: `hips` is where to sit, and `hands` where to hold on, left first. Both are beside `group`. */
  sit(hips: THREE.Vector3, hands: THREE.Vector3[]) {
    const { group, figure } = this
    group.rotation.set(0.24, 0, 0)
    const size = group.scale.x * figure.scale.x
    group.position.copy(hips).sub(new THREE.Vector3(0, 0.88 * size, 0).applyEuler(group.rotation))
    this.legs.forEach(({ root, joint }, i) => {
      root.rotation.set(1.57, 0, (i ? 1 : -1) * 0.06)
      joint.rotation.x = -1.05
    })
    const lean = group.quaternion.clone().invert()
    this.arms.forEach(({ root, joint }, i) => {
      const reach = hands[i].clone().sub(group.position).applyQuaternion(lean).divideScalar(size).sub(root.position)
      const far = clamp(reach.length(), 0.2, UPPER + FORE - 0.005)
      const bend = Math.acos(clamp((far * far - UPPER * UPPER - FORE * FORE) / (2 * UPPER * FORE), -1, 1))
      joint.rotation.x = bend
      // Point the hand the right way, and then let the elbow drop.
      const frame = (to: THREE.Vector3, elbow: THREE.Vector3) => {
        const a = to.clone().normalize()
        const b = elbow.clone().addScaledVector(a, -elbow.dot(a)).normalize()
        return new THREE.Matrix4().makeBasis(a, b, a.clone().cross(b))
      }
      const rest = frame(new THREE.Vector3(0, -UPPER - FORE * Math.cos(bend), -FORE * Math.sin(bend)), new THREE.Vector3(0, -1, 0))
      const held = frame(reach, new THREE.Vector3((i ? 1 : -1) * 0.45, -1, 0))
      root.quaternion.setFromRotationMatrix(held.multiply(rest.transpose()))
    })
    if (!this.flaps.length) return
    this.flaps[0].rotation.x = 1.42
    this.flaps[1].rotation.x = 1.3
  }

  /** The kameez goes with whichever leg is pushing it. */
  private flap() {
    if (!this.flaps.length) return
    const [a, b] = this.legs.map(({ root }) => root.rotation.x)
    this.flaps[0].rotation.x = Math.max(a, b, 0) * 0.9
    this.flaps[1].rotation.x = Math.min(a, b) > 0.8 ? 1 : Math.min(a, b, 0) * 0.9
  }
}
