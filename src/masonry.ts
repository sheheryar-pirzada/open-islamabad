/** What buildings made in code are put together from. */
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export type Side = 'front' | 'back' | 'left' | 'right'
export type Range = [from: number, to: number]

/** Shapes of one surface. x is to the right of someone facing the front, y is up from the terrace, and z is out towards the avenue. */
export class Surface {
  parts: THREE.BufferGeometry[] = []

  /** `picture` is how many metres one picture covers. */
  box([x0, x1]: Range, [y0, y1]: Range, [z0, z1]: Range, picture = 6) {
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
  shed([x0, x1]: Range, y0: number, high: number, low: number, [z0, z1]: Range, picture = 6) {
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

const PILLARS = 3.4 // metres from one to the next

/** One floor: a pale band, windows set back behind pillars, and a deeper band over them. */
export interface Storey { x: Range; z: Range; foot: number; sill: number; head: number; top: number }
export interface Surfaces { wall: Surface; glass: Surface; solid: Surface }

export function storey({ wall, glass, solid }: Surfaces, { x: [x0, x1], z: [z0, z1], foot, sill, head, top }: Storey) {
  solid.box([x0, x1], [foot, top], [z0, z1])
  glass.box([x0 + 1.1, x1 - 1.1], [sill, head], [z0 + 1.1, z1 - 1.1])
  wall.box([x0, x1], [foot, sill], [z0, z1])
  wall.box([x0, x1], [head, top], [z0, z1])
  for (const [from, to, along] of [[x0, x1, true], [z0, z1, false]] as const) {
    const n = Math.round((to - from) / PILLARS)
    for (let k = 0; k <= n; k++) {
      const at = from + 0.45 + ((to - from - 0.9) * k) / n
      for (const [near, far] of (along ? [[z1 - 1.2, z1 - 0.15], [z0 + 0.15, z0 + 1.2]] : [[x1 - 1.2, x1 - 0.15], [x0 + 0.15, x0 + 1.2]]) as Range[]) {
        const [across, out]: Range[] = [[at - 0.42, at + 0.42], [near, far]]
        wall.box(along ? across : out, [sill, head], along ? out : across)
      }
    }
  }
}

export const plain = (colour: string) => new THREE.MeshStandardMaterial({ color: colour })

/** A surface with a picture on it, `wide` by `tall` pixels. */
export const drawn = (wide: number, tall: number, draw: (g: CanvasRenderingContext2D) => void) =>
  new THREE.MeshStandardMaterial({ map: picture(wide, tall, draw) })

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

/** The flag of Pakistan, with the pole on the left. */
export function drawFlag(g: CanvasRenderingContext2D) {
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

/** White paint, a little weathered. */
export function drawPaint(g: CanvasRenderingContext2D) {
  let seed = 11
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  g.fillStyle = '#ecebe3'
  g.fillRect(0, 0, 256, 256)
  g.fillStyle = 'rgba(120,112,95,0.05)'
  for (let k = 0; k < 40; k++) g.fillRect(next() * 256, next() * 256, 1 + next() * 4, 15 + next() * 60)
}
