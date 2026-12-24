/** Shapes for vehicles made in code, to be drawn with `shiny` in src/traffic.ts. */
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export type P = [x: number, y: number, z: number]
/** A colour, and how shiny it is: up to 1, and from there to 2 for metal. One called `paint` takes the colour of each vehicle. */
export interface Finish { colour: string; shine: number; paint?: boolean }
/** A slice across a shape: its middle, and half its width and height. */
export interface Slice { z: number; y: number; wide: number; high: number; x?: number }
/** Part of a picture, from 0 to 1 across and up. */
export type Patch = [u0: number, v0: number, u1: number, v1: number]
/** Where in the picture a place on a shape is. */
export type Onto = (x: number, y: number, z: number) => [u: number, v: number]

export const PAINT: Finish = { colour: '#ffffff', shine: 0.9, paint: true }
export const CHROME: Finish = { colour: '#c4c8cb', shine: 2 }
export const BLACK: Finish = { colour: '#17181a', shine: 0.35 }
export const RUBBER: Finish = { colour: '#1c1c1d', shine: 0.08 }
export const STEEL: Finish = { colour: '#8d9194', shine: 0.6 }

const v = (p: P) => new THREE.Vector3(...p)

export class Shaping {
  private parts: THREE.BufferGeometry[] = []
  /** Less than 1 for something seen from far away. */
  private detail: number
  /** Where the picture is clear, so that the paint shows. */
  private blank: [number, number]

  constructor(detail = 1, blank: [number, number] = [0, 0]) {
    this.detail = detail
    this.blank = blank
  }

  add(shape: THREE.BufferGeometry, { colour, shine, paint }: Finish, picture: boolean | Onto = false): this {
    const part = shape.index ? shape.toNonIndexed() : shape
    const { position, uv } = part.attributes
    const n = position.count
    const tone = new THREE.Color(colour)
    const [colours, gloss, seen] = [new Float32Array(n * 3), new Float32Array(n * 2), new Float32Array(n * 2)]
    for (let i = 0; i < n; i++) {
      tone.toArray(colours, i * 3)
      gloss.set([shine, paint ? 0 : 1], i * 2) // as in the models from Blender
      seen.set(typeof picture === 'function' ? picture(position.getX(i), position.getY(i), position.getZ(i)) : picture ? [uv.getX(i), uv.getY(i)] : this.blank, i * 2)
    }
    const out = new THREE.BufferGeometry()
    out.setAttribute('position', position)
    out.setAttribute('normal', part.attributes.normal)
    out.setAttribute('color', new THREE.BufferAttribute(colours, 3))
    out.setAttribute('uv', new THREE.BufferAttribute(gloss, 2))
    out.setAttribute('uv1', new THREE.BufferAttribute(seen, 2))
    this.parts.push(out)
    return this
  }

  private round(sides: number) {
    return Math.max(4, Math.round(sides * this.detail))
  }

  box([x0, x1]: [number, number], [y0, y1]: [number, number], [z0, z1]: [number, number], finish: Finish) {
    return this.add(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), finish)
  }

  /** A small block of a size, turned about the x axis. */
  block(at: P, size: P, turn: number, finish: Finish) {
    return this.add(new THREE.BoxGeometry(...size).rotateX(turn).translate(...at), finish)
  }

  /** The same on both sides. */
  both(each: (side: -1 | 1) => void) {
    each(-1)
    each(1)
    return this
  }

  ball(at: P, [x, y, z]: P, finish: Finish, sides = 14) {
    return this.add(new THREE.SphereGeometry(1, this.round(sides), this.round(sides * 0.7)).scale(x, y, z).translate(...at), finish)
  }

  /** A round bar from one place to another, which may taper. */
  rod(from: P, to: P, radius: number, finish: Finish, end = radius, sides = 8) {
    const [a, b] = [v(from), v(to)]
    const shape = new THREE.CylinderGeometry(end, radius, a.distanceTo(b), this.round(sides))
    shape.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()))
    return this.add(shape.translate(...a.add(b).multiplyScalar(0.5).toArray()), finish)
  }

  /** A bent tube through places. */
  pipe(through: P[], radius: number, finish: Finish, sides = 8) {
    const along = this.round(through.length * 5)
    return this.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(through.map(v), false, 'catmullrom', 0.5), along, radius, this.round(sides)), finish)
  }

  /** An arm or a leg: rods with round joints. */
  limb(through: P[], radii: number[], finish: Finish) {
    for (let i = 0; i + 1 < through.length; i++) this.rod(through[i], through[i + 1], radii[i], finish, radii[i + 1], 10)
    through.forEach((at, i) => this.ball(at, [radii[i], radii[i], radii[i]], finish, 10))
    return this
  }

  /** A smooth body through slices along it. `square` is 2 for round slices and more for boxy ones. */
  loft(through: Slice[], square: number, finish: Finish, sides = 20, picture: boolean | Onto = false) {
    const slices = [...through].sort((a, b) => a.z - b.z)
    const n = this.round(sides)
    const ring = ({ x = 0, y, z, wide, high }: Slice): P[] => Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2
      const [c, s] = [Math.cos(a), Math.sin(a)]
      return [x + Math.sign(c) * Math.abs(c) ** (2 / square) * wide, y + Math.sign(s) * Math.abs(s) ** (2 / square) * high, z]
    })
    const points = slices.flatMap(ring).flat()
    const [first, last] = [slices[0], slices[slices.length - 1]]
    const index: number[] = []
    for (let k = 0; k + 1 < slices.length; k++) {
      for (let i = 0; i < n; i++) {
        const [a, b] = [k * n + i, k * n + ((i + 1) % n)]
        index.push(a, b, a + n, b, b + n, a + n)
      }
    }
    // The ends have corners of their own, so that they stay flat.
    for (const [slice, way] of [[first, 1], [last, -1]] as const) {
      const start = points.length / 3
      points.push(...ring(slice).flat(), slice.x ?? 0, slice.y, slice.z)
      for (let i = 0; i < n; i++) {
        const [a, b] = [start + i, start + ((i + 1) % n)]
        if (way > 0) index.push(b, a, start + n)
        else index.push(a, b, start + n)
      }
    }
    const shape = new THREE.BufferGeometry()
    shape.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
    shape.setIndex(index)
    shape.computeVertexNormals()
    return this.add(shape, finish, picture)
  }

  /**
   * Part of a hoop about the x axis, like a mudguard. `outline` is x and distance from the middle, from left to right.
   * Angles are from the top, forwards. `under` also shows it from inside.
   */
  hoop(at: P, outline: [number, number][], from: number, to: number, finish: Finish, sides = 18, under = true) {
    const steps = this.round(sides)
    return this.skin((across, along) => {
      const place = across * (outline.length - 1)
      const [k, a] = [Math.min(Math.floor(place), outline.length - 2), from + (to - from) * along]
      const t = place - k
      const [x, r] = [0, 1].map((i) => outline[k][i] + (outline[k + 1][i] - outline[k][i]) * t)
      return [at[0] + x, at[1] + Math.cos(a) * r, at[2] - Math.sin(a) * r]
    }, [outline.length - 1, steps], finish, under)
  }

  /** Any curved surface. `at` gives the place for two numbers from 0 to 1, across and up as seen from its face. */
  skin(at: (across: number, up: number) => P, [nx, ny]: [number, number], finish: Finish, both = false, picture: boolean | Onto = false) {
    const points: number[] = []
    const [index, behind]: number[][] = [[], []]
    for (let j = 0; j <= ny; j++) {
      for (let i = 0; i <= nx; i++) {
        points.push(...at(i / nx, j / ny))
        if (i === nx || j === ny) continue
        const a = j * (nx + 1) + i
        index.push(a, a + 1, a + nx + 1, a + 1, a + nx + 2, a + nx + 1)
        behind.push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2)
      }
    }
    for (const order of both ? [index, behind] : [index]) {
      const shape = new THREE.BufferGeometry()
      shape.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
      shape.setIndex(order)
      shape.computeVertexNormals()
      this.add(shape, finish, picture)
    }
    return this
  }

  /** A picture on its own over the paint, by where it is across and up. */
  lettering(at: (across: number, up: number) => P, seen: (across: number, up: number) => [number, number]) {
    const shape = new THREE.BufferGeometry()
    const corners = [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]
    shape.setAttribute('position', new THREE.Float32BufferAttribute(corners.flatMap(([a, b]) => at(a, b)), 3))
    shape.setAttribute('uv', new THREE.Float32BufferAttribute(corners.flatMap(([a, b]) => seen(a, b)), 2))
    shape.computeVertexNormals()
    return this.add(shape, PAINT, true)
  }

  /** A flat plate seen from the side, by its outline as height and z, between two places across. */
  plate(outline: [z: number, y: number][], [x0, x1]: [number, number], finish: Finish, round = 0.006, picture: boolean | Onto = false) {
    const shape = new THREE.ExtrudeGeometry(new THREE.Shape(outline.map(([z, y]) => new THREE.Vector2(-z, y))),
      { depth: x1 - x0 - round * 2, bevelEnabled: round > 0, bevelThickness: round, bevelSize: round, bevelOffset: -round, bevelSegments: this.detail < 1 ? 1 : 2, steps: 1 })
    return this.add(shape.translate(0, 0, x0 + round).rotateY(Math.PI / 2), finish, picture)
  }

  /** A flat panel with part of the picture on it, by its corners: bottom left, bottom right, top right and top left as seen. */
  panel([a, b, c, d]: [P, P, P, P], [u0, v0, u1, v1]: Patch, shine = 0.5) {
    const shape = new THREE.BufferGeometry()
    shape.setAttribute('position', new THREE.Float32BufferAttribute([a, b, c, a, c, d].flat(), 3))
    shape.setAttribute('uv', new THREE.Float32BufferAttribute([u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1], 2))
    shape.computeVertexNormals()
    return this.add(shape, { colour: '#ffffff', shine }, true)
  }

  /** A curved panel with part of the picture on it. `at` gives the place for each point of the picture, from 0 to 1 across and up. */
  sheet(at: (across: number, up: number) => P, [nx, ny]: [number, number], [u0, v0, u1, v1]: Patch, back: Finish | null, shine = 0.5) {
    const [wide, tall] = [Math.max(2, this.round(nx)), Math.max(1, Math.round(ny * this.detail))]
    const [points, seen, index, behind]: number[][] = [[], [], [], []]
    for (let j = 0; j <= tall; j++) {
      for (let i = 0; i <= wide; i++) {
        points.push(...at(i / wide, j / tall))
        seen.push(u0 + ((u1 - u0) * i) / wide, v0 + ((v1 - v0) * j) / tall)
        if (i === wide || j === tall) continue
        const a = j * (wide + 1) + i
        index.push(a, a + 1, a + wide + 1, a + 1, a + wide + 2, a + wide + 1)
        behind.push(a, a + wide + 1, a + 1, a + 1, a + wide + 1, a + wide + 2)
      }
    }
    const make = (order: number[]) => {
      const shape = new THREE.BufferGeometry()
      shape.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
      shape.setAttribute('uv', new THREE.Float32BufferAttribute(seen, 2))
      shape.setIndex(order)
      shape.computeVertexNormals()
      return shape
    }
    if (back) this.add(make(behind), back)
    return this.add(make(index), { colour: '#ffffff', shine }, true)
  }

  done(): THREE.BufferGeometry {
    return mergeGeometries(this.parts)
  }
}
