/**
 * The Supreme Court on Constitution Avenue: white marble towers round a stepped portal, with a tall hall behind whose
 * roof slopes to the front. Built here from pictures of the front, both its corners and one side. The far side is taken
 * to match, and the offices behind are plain.
 */
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { COURT } from './keepout.ts'
import { floodlight, Landmark } from './landmark.ts'

const FLOOR = 575 // metres above sea level: the terrace, just clear of the ground behind
const DOWN = -9 // metres from the terrace to below the lowest ground
const PANEL = 6 // metres across one picture of marble
const STAIRS = { half: 9, top: 4, foot: 15.4, fall: 6.2 } // the main steps, in metres

type Side = 'front' | 'back' | 'left' | 'right'
type Range = [from: number, to: number]

/** Shapes of one surface. x is to the right of someone facing the front, y is up from the terrace, and z is out towards the avenue. */
class Surface {
  parts: THREE.BufferGeometry[] = []

  /** `picture` is how many metres one picture covers. */
  box([x0, x1]: Range, [y0, y1]: Range, [z0, z1]: Range, picture = PANEL) {
    const shape = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
    const { position, normal, uv } = shape.attributes
    for (let i = 0; i < position.count; i++) {
      const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)]
      const [u, v] = Math.abs(normal.getX(i)) > 0.5 ? [z, y] : Math.abs(normal.getY(i)) > 0.5 ? [x, z] : [x, y]
      uv.setXY(i, u / picture, v / picture)
    }
    this.parts.push(shape)
  }

  /** A whole picture on a wall, just clear of it. `at` is where the wall is, and `from` and `to` run along it. */
  sheet(side: Side, at: number, [from, to]: Range, [y0, y1]: Range, clear = 0.05) {
    const shape = new THREE.PlaneGeometry(to - from, y1 - y0)
    const middle = (from + to) / 2
    if (side === 'front') shape.translate(middle, 0, at + clear)
    if (side === 'back') shape.rotateY(Math.PI).translate(middle, 0, at - clear)
    if (side === 'left') shape.rotateY(-Math.PI / 2).translate(at - clear, 0, middle)
    if (side === 'right') shape.rotateY(Math.PI / 2).translate(at + clear, 0, middle)
    this.parts.push(shape.translate(0, (y0 + y1) / 2, 0))
  }

  /** A block whose top falls from `high` at the back to `low` at the front. */
  shed([x0, x1]: Range, y0: number, high: number, low: number, [z0, z1]: Range, picture = PANEL) {
    const outline = new THREE.Shape([[z0, y0], [z1, y0], [z1, low], [z0 + (z1 - z0) * 0.3, high], [z0, high]].map(([z, y]) => new THREE.Vector2(z, y)))
    const shape = new THREE.ExtrudeGeometry(outline, { depth: x1 - x0, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(x1, 0, 0)
    const { uv } = shape.attributes
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / picture, uv.getY(i) / picture)
    this.parts.push(shape)
  }

  mesh(name: string, material: THREE.MeshStandardMaterial): THREE.Mesh {
    // Landmarks have x to the right of someone looking out of the front, so go round to the other side.
    const shape = mergeGeometries(this.parts.map((part) => (part.index ? part.toNonIndexed() : part)))
    const mesh = new THREE.Mesh(shape.rotateY(Math.PI), material)
    mesh.name = material.name = name
    return mesh
  }
}

export class Court extends Landmark {
  /** The main steps, which cars keep off. */
  steps: { centre: THREE.Vector3; half: THREE.Vector3; angle: number }

  constructor(anisotropy: number) {
    const { x, z, facing, shape } = COURT
    super(build(), new THREE.Vector3(x, FLOOR, z), new THREE.Vector2(...facing), shape, anisotropy, (material, name) => {
      if (name === 'marble' || name === 'grille' || name === 'arch') floodlight(material, 0.62, FLOOR, 46)
    })
    this.steps = {
      centre: this.place(0, (STAIRS.top + STAIRS.foot) / 2, -STAIRS.fall / 2),
      half: new THREE.Vector3(STAIRS.half, 4, (STAIRS.foot - STAIRS.top) / 2), angle: this.group.rotation.y,
    }
  }

  /** Nobody can go in. */
  roofed(x: number, z: number): boolean {
    const [, forward] = this.local(x, z)
    return this.contains(x, z) && forward < 0
  }
}

function build(): THREE.Group {
  const [marble, dark, grille, arch, roof, lawn, door, iron, sign, flag, solid] = Array.from({ length: 11 }, () => new Surface())
  /** A mass of marble, which is also solid. */
  const mass = (xs: Range, ys: Range, zs: Range) => {
    marble.box(xs, ys, zs)
    solid.box(xs, ys, zs)
  }

  // The body, and the hall that rises at the back on the left.
  mass([-28, 28], [0, 23], [-62, -20])
  marble.shed([-27, -7], 20, 46, 33, [-62, -24])
  solid.box([-27, -7], [20, 40], [-62, -24])
  roofing(roof, [-26.4, -7.6], 46, 33, [-62, -24])

  // Towers at the front corners, the left one taller, each with a panel of pierced stone.
  mass([-30, -17.5], [0, 33.5], [-26, -12])
  mass([15.5, 29], [0, 27.6], [-26, -12])
  grille.sheet('front', -12, [-24.8, -22.6], [14, 30.5])
  grille.sheet('front', -12, [20.6, 24.4], [12.5, 25.5])
  // And at the back corners.
  for (const side of [-1, 1]) {
    const out: Range = side < 0 ? [-33, -20] : [20, 33]
    mass(out, [0, 29], [-62, -50])
    grille.sheet(side < 0 ? 'left' : 'right', side * 33, [-58.5, -54], [11, 26])
    // Between them on each side, two ribbed boxes that hang out over a dark, recessed foot.
    for (const [from, to, reach, top] of [[-38, -28.5, 34, 26.5], [-49, -39, 32.6, 25.5]]) {
      const box: Range = side < 0 ? [-reach, -27] : [27, reach]
      marble.box(box, [6.5, top], [from, to])
      solid.box(box, [0, top], [from, to])
      dark.box(side < 0 ? [-30, -28] : [28, 30], [0, 6.5], [from, to])
      for (let z = from + 0.3; z < to - 0.2; z += (to - from - 0.6) / 6) {
        marble.box(side < 0 ? [-reach - 0.7, -reach] : [reach, reach + 0.7], [6.5, top], [z - 0.22, z + 0.22])
      }
      marble.box(side < 0 ? [-reach - 0.75, -reach] : [reach, reach + 0.75], [top - 1, top], [from, to])
    }
  }

  // The portal: frame within frame, each lower and further in than the last.
  const [LAYERS, DEEP] = [8, 1.15]
  for (let k = 0; k < LAYERS; k++) {
    const [half, top, z] = [13.6 - k * 1.05, 22.3 - k * 1.45, -10.5 - k * DEEP]
    const zs: Range = [z - DEEP, z]
    for (const xs of [[-17.5, -half], [half, 16.2]] as Range[]) marble.box(xs, [0, 24], zs)
    marble.box([-half, half], [top, 24], zs)
    // A lip on each frame, to throw a line of shadow on the next.
    for (const xs of [[-half - 0.01, -half + 0.32], [half - 0.32, half + 0.01]] as Range[]) marble.box(xs, [0, top], [z - 0.4, z + 0.02])
    marble.box([-half, half], [top - 0.32, top + 0.01], [z - 0.4, z + 0.02])
  }
  const back = -10.5 - LAYERS * DEEP
  marble.box([-17.5, 16.2], [0, 24], [-20.5, back])
  dark.sheet('front', back, [-6.2, 6.2], [0, 5.5])
  solid.box([-17.5, -12], [0, 24], [-20, -10.5])
  solid.box([12, 16.2], [0, 24], [-20, -10.5])
  solid.box([-12, 12], [0, 24], [-20.5, back + 1])
  // The doorway stands forward of them.
  mass([-4, 4], [0, 13], [-16.5, -15])
  door.sheet('front', -15, [-4, 4], [0, 13])

  // Low rooms with slits for windows, in front of the towers.
  for (const [from, to] of [[-30.5, -17.6], [16.3, 29.5]]) {
    mass([from, to], [0, 6.4], [-12, -6.5])
    for (let k = 0; k < 5; k++) {
      const x = from + 1.9 + ((to - from - 3.8) * k) / 4
      dark.sheet('front', -6.5, [x - 0.55, x + 0.55], [1.5, 5.1])
    }
  }

  // A wing on each side with blind arches, joined to the rest by glass.
  for (const side of [-1, 1]) {
    const across = (near: number, far: number): Range => (side < 0 ? [-far, -near] : [near, far])
    mass(across(39, 64), [-1, 13], [-35, -1])
    dark.box(across(33, 39), [0, 9.5], [-32, -8])
    solid.box(across(28, 39), [0, 9.5], [-32, -8])
    marble.box(across(33, 39), [9.5, 10.4], [-32.3, -7.6])
    arch.sheet('front', -1, across(47.5, 55.5), [0.5, 11.5])
    for (const z of [-10, -26]) arch.sheet(side < 0 ? 'left' : 'right', side * 64, [z - 4, z + 4], [0.5, 11.5])
    marble.box(across(38.8, 64.2), [13, 13.5], [-35.2, -0.8])
  }

  // Judges' chambers and offices behind, in rows of windows.
  mass([-38, 26], [0, 15], [-76, -62])
  mass([-66, 55], [-1, 10.5], [-131, -75])
  mass([-49, 34], [-1, 10.5], [-176, -131])
  const rows: [Side, number, Range][] = [
    ['left', -66, [-130, -76]], ['right', 55, [-130, -76]], ['back', -131, [-65, -50]], ['back', -131, [35, 54]],
    ['left', -49, [-175, -132]], ['right', 34, [-175, -132]], ['back', -176, [-48, 33]], ['front', -75, [-65, -39]], ['front', -75, [27, 54]],
  ]
  for (const [side, at, [from, to]] of rows) {
    const n = Math.round((to - from) / 4)
    for (let k = 0; k < n; k++) {
      const middle = from + ((k + 0.5) * (to - from)) / n
      for (const y of [1, 5.6]) dark.sheet(side, at, [middle - 0.9, middle + 0.9], [y, y + 2.8])
    }
  }

  // The terrace all of it stands on, and the gardens that step down from it towards the avenue.
  mass([-69, 69], [DOWN, 0], [-179, STAIRS.top])
  for (const side of [-1, 1]) {
    const across = (near: number, far: number): Range => (side < 0 ? [-far, -near] : [near, far])
    const { half } = STAIRS
    marble.box(across(half + 0.8, 69), [0, 0.8], [STAIRS.top - 0.4, STAIRS.top])
    solid.box(across(half + 0.8, 69), [0, 0.8], [STAIRS.top - 0.4, STAIRS.top])
    lawn.box(across(half + 1.5, 68), [0, 0.06], [-5, STAIRS.top - 0.6])
    mass(across(half, 69), [DOWN, -2.4], [STAIRS.top, 9.4])
    lawn.box(across(half + 1, 68.4), [-2.4, -2.3], [STAIRS.top, 8.8])
    // A wall beside the steps.
    mass(across(half, half + 0.8), [DOWN, 0.4], [STAIRS.top - 0.4, 9.4])
    mass(across(half, half + 0.8), [DOWN, -3.4], [9.4, STAIRS.foot])
    // Railings along the front.
    const ends = across(half + 0.8, 69)
    for (const y of [-5.2, -3.6]) iron.box(ends, [y, y + 0.07], [14.9, 14.97])
    for (let x = ends[0]; x <= ends[1]; x += 0.22) iron.box([x - 0.015, x + 0.015], [DOWN, -3.45], [14.92, 14.95])
    solid.box(ends, [DOWN, -3.5], [14.85, 15])
  }
  const count = 36
  for (let k = 0; k < count; k++) {
    const z = STAIRS.top + ((STAIRS.foot - STAIRS.top) * k) / count
    const y = (-STAIRS.fall * (k + 1)) / count
    marble.box([-STAIRS.half, STAIRS.half], [y - 0.5, y], [z, z + (STAIRS.foot - STAIRS.top) / count + 0.05])
  }

  // The name in front, on black stone.
  dark.box([-32, -22], [DOWN, -3.6], [15.1, 15.5])
  solid.box([-32, -22], [DOWN, -3.6], [15.1, 15.5])
  sign.sheet('front', 15.5, [-31.8, -22.2], [-4.8, -3.75])
  // The flag over the portal.
  iron.box([-0.06, 0.06], [24, 34], [-14.06, -13.94])
  flag.sheet('front', -14, [0.06, 3.1], [31.7, 33.8], 0)

  const group = new THREE.Group()
  const plain = (colour: string) => new THREE.MeshStandardMaterial({ color: colour })
  const drawn = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) => new THREE.MeshStandardMaterial({ map: picture(w, h, draw) })
  group.add(
    marble.mesh('marble', drawn(512, 512, drawMarble)), dark.mesh('dark', plain('#3d3632')), grille.mesh('grille', drawn(128, 512, drawGrille)),
    arch.mesh('arch', drawn(256, 352, drawArch)), roof.mesh('roof', drawn(128, 128, drawRoof)), lawn.mesh('lawn', plain('#5c7a35')),
    door.mesh('arch', drawn(320, 520, drawDoor)), iron.mesh('iron', plain('#1d1f20')), sign.mesh('sign', drawn(1024, 112, drawSign)),
    flag.mesh('flag', drawn(192, 128, drawFlag)), solid.mesh('solid', plain('#fff')), ramp())
  return group
}

/** A smooth slope under the main steps, for walking on. */
function ramp(): THREE.Mesh {
  const { half, top, foot, fall } = STAIRS
  const slope = new THREE.Shape([[top - 0.3, 0], [foot, -fall], [foot, DOWN], [top - 0.3, DOWN]].map(([z, y]) => new THREE.Vector2(z, y)))
  const shape = new THREE.ExtrudeGeometry(slope, { depth: half * 2, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(half, 0, 0).rotateY(Math.PI)
  const mesh = new THREE.Mesh(shape, new THREE.MeshStandardMaterial())
  mesh.name = 'solid-steps'
  return mesh
}

/** Rows of tiles on the slope of the hall. */
function roofing(roof: Surface, [x0, x1]: Range, high: number, low: number, [z0, z1]: Range) {
  const from = z0 + (z1 - z0) * 0.3
  const long = Math.hypot(z1 - from, high - low)
  const shape = new THREE.PlaneGeometry(x1 - x0, long)
  const { uv } = shape.attributes
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * (x1 - x0)) / 2, (uv.getY(i) * long) / 2)
  roof.parts.push(shape.rotateX(Math.atan2(high - low, z1 - from) - Math.PI / 2).translate((x0 + x1) / 2, (high + low) / 2 + 0.12, (from + z1) / 2))
}

function picture(wide: number, tall: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = wide
  canvas.height = tall
  draw(canvas.getContext('2d')!)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  return texture
}

const STONE = '#e6e3da'

/** Slabs a metre and a half long, no two quite the same. */
function drawMarble(g: CanvasRenderingContext2D) {
  let seed = 11
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const [across, up] = [4, 8]
  const [w, h] = [512 / across, 512 / up]
  for (let j = 0; j < up; j++) {
    for (let i = 0; i < across; i++) {
      const tone = 218 + next() * 16
      g.fillStyle = `rgb(${tone + 3},${tone},${tone - 9})`
      g.fillRect(i * w, j * h, w, h)
      g.fillStyle = 'rgba(120,115,105,0.05)'
      for (let k = 0; k < 5; k++) g.fillRect(i * w + next() * w * 0.7, j * h + next() * h, next() * w * 0.4, 2)
    }
  }
  g.fillStyle = 'rgba(110,105,95,0.45)'
  for (let i = 0; i < across; i++) g.fillRect(i * w, 0, 2, 512)
  for (let j = 0; j < up; j++) g.fillRect(0, j * h, 512, 2)
}

/** Stone pierced in a lattice of diamonds. */
function drawGrille(g: CanvasRenderingContext2D) {
  g.fillStyle = '#b9b5ab'
  g.fillRect(0, 0, 128, 512)
  g.fillStyle = '#77736b'
  for (let j = 0; j < 32; j++) {
    for (let i = 0; i < 8; i++) {
      const [x, y] = [i * 16 + 8, j * 16 + 8]
      g.beginPath()
      for (const [u, v] of [[0, -6], [6, 0], [0, 6], [-6, 0]]) g.lineTo(x + u, y + v)
      g.fill()
    }
  }
  g.strokeStyle = STONE
  g.lineWidth = 8
  g.strokeRect(4, 4, 120, 504)
}

/** A pointed arch, from its foot to its tip. */
function pointed(g: CanvasRenderingContext2D, x: number, foot: number, half: number, tall: number) {
  const spring = foot - tall * 0.6
  g.beginPath()
  g.moveTo(x - half, foot)
  g.lineTo(x - half, spring)
  g.quadraticCurveTo(x - half * 0.85, foot - tall * 0.86, x, foot - tall)
  g.quadraticCurveTo(x + half * 0.85, foot - tall * 0.86, x + half, spring)
  g.lineTo(x + half, foot)
  g.closePath()
}

/** A blind arch in a frame within a frame, with a pierced window. */
function drawArch(g: CanvasRenderingContext2D) {
  g.fillStyle = STONE
  g.fillRect(0, 0, 256, 352)
  g.lineWidth = 3
  g.strokeStyle = 'rgba(110,105,95,0.6)'
  g.strokeRect(14, 14, 228, 326)
  g.fillStyle = '#d6d2c8'
  g.fillRect(52, 60, 152, 240)
  g.strokeRect(52, 60, 152, 240)
  g.fillStyle = STONE
  pointed(g, 128, 286, 60, 200)
  g.fill()
  g.stroke()
  g.fillStyle = '#8d8a83'
  pointed(g, 128, 250, 32, 130)
  g.fill()
  g.stroke()
}

/** The entrance: a dark door under a screen with the scales of justice on it. */
function drawDoor(g: CanvasRenderingContext2D) {
  g.fillStyle = '#efece4'
  g.fillRect(0, 0, 320, 520)
  g.strokeStyle = 'rgba(110,105,95,0.7)'
  g.lineWidth = 3
  g.strokeRect(12, 12, 296, 508)
  g.fillStyle = '#8f8a80'
  pointed(g, 160, 262, 86, 200)
  g.fill()
  g.stroke()
  g.fillStyle = '#f1eee6'
  g.beginPath()
  g.arc(160, 178, 34, 0, Math.PI * 2)
  g.fill()
  g.strokeStyle = g.fillStyle = '#5f5b53'
  g.lineWidth = 4
  g.beginPath()
  for (const [x, y] of [[160, 152], [160, 200]]) g.lineTo(x, y)
  g.moveTo(138, 162)
  g.lineTo(182, 162)
  g.stroke()
  for (const x of [140, 180]) {
    g.beginPath()
    g.arc(x, 176, 10, 0, Math.PI)
    g.fill()
  }
  g.fillRect(148, 198, 24, 5)
  g.fillStyle = '#26282b'
  g.fillRect(66, 292, 188, 228)
  g.fillStyle = '#efece4'
  g.fillRect(92, 320, 136, 200)
  g.fillStyle = '#17181a'
  pointed(g, 160, 520, 42, 172)
  g.fill()
}

/** Glazed tiles in raised rows. */
function drawRoof(g: CanvasRenderingContext2D) {
  g.fillStyle = '#7f8052'
  g.fillRect(0, 0, 128, 128)
  for (let j = 0; j < 4; j++) {
    for (let i = 0; i < 4; i++) {
      g.fillStyle = (i + j) % 2 ? '#92935f' : '#858656'
      g.fillRect(i * 32 + 2, j * 32 + 2, 28, 22)
    }
    g.fillStyle = '#4f5030'
    g.fillRect(0, j * 32 + 25, 128, 7)
  }
}

function drawSign(g: CanvasRenderingContext2D) {
  g.fillStyle = '#17181a'
  g.fillRect(0, 0, 1024, 112)
  g.fillStyle = '#f0eee8'
  g.font = 'bold 66px Arial, Helvetica, sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText('SUPREME COURT OF PAKISTAN', 512, 60, 980)
}

function drawFlag(g: CanvasRenderingContext2D) {
  g.fillStyle = '#f4f4f0'
  g.fillRect(0, 0, 192, 128)
  g.fillStyle = '#0b4a26'
  g.fillRect(48, 0, 144, 128)
  g.fillStyle = '#f4f4f0'
  g.beginPath()
  g.arc(118, 66, 36, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = '#0b4a26'
  g.beginPath()
  g.arc(128, 57, 33, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = '#f4f4f0'
  g.beginPath()
  for (let k = 0; k < 10; k++) {
    const [r, a] = [k % 2 ? 5 : 13, (k * Math.PI) / 5 - 0.9]
    g.lineTo(138 + r * Math.cos(a), 46 + r * Math.sin(a))
  }
  g.fill()
}
