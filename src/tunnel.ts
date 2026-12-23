/** The floor, walls, bridge undersides, columns and lights of an underpass. */
import * as THREE from 'three'
import { AMBER, ASPHALT } from './ground.ts'
import { groundColour, groundMaterial, type City, type Tile } from './tiles.ts'
import { DECK, type Point, type Range, type Underpass } from './underpass.ts'
import type { World } from './world.ts'

const STEP = 3 // metres of wall in one piece
const PARAPET = 0.95
const THICK = 0.35
const LEDGE = 0.2 // height of the kerb beside the road under a bridge
const LANE = 3.5

export type Corner = [x: number, y: number, z: number]

export class Sheet {
  position: number[] = []
  uv: number[] = []

  quad(corners: [Corner, Corner, Corner, Corner], uv: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]]) {
    for (const k of [0, 1, 2, 0, 2, 3]) {
      this.position.push(...corners[k])
      this.uv.push(...uv[k])
    }
  }

  /** A flat convex shape, facing up or down. */
  fan(corners: Corner[], up: boolean) {
    for (let i = 1; i + 1 < corners.length; i++) {
      const [a, b, c] = [corners[0], corners[i], corners[i + 1]]
      const turned = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2]) < 0
      for (const p of turned === up ? [a, b, c] : [a, c, b]) {
        this.position.push(...p)
        this.uv.push(p[0] / 3, p[2] / 3)
      }
    }
  }

  mesh(material: THREE.Material): THREE.Mesh {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    geometry.computeVertexNormals()
    const mesh = new THREE.Mesh(geometry, material)
    mesh.castShadow = mesh.receiveShadow = true
    return mesh
  }
}

export function makeTunnel(world: World, city: City, pass: Underpass): THREE.Group {
  const { info } = pass
  const { half } = info
  const [ox, oz] = info.start
  const group = new THREE.Group()
  group.position.set(ox, 0, oz)
  const street = (right: number, along: number) => world.bed(...pass.at(right, along))
  const floor = (right: number, along: number) => pass.floor(...pass.at(right, along))
  const corner = (right: number, along: number, y: number): Corner => {
    const [x, z] = pass.at(right, along)
    return [x - ox, y, z - oz]
  }
  const [concrete, stripes, road, lines, amber, lamps] = [0, 0, 0, 0, 0, 0].map(() => new Sheet())
  const wall = (right: number, a: number, b: number, low: [number, number], high: [number, number]) =>
    concrete.quad([corner(right, a, low[0]), corner(right, b, low[1]), corner(right, b, high[1]), corner(right, a, high[0])],
      [[a / 6, low[0] / 6], [b / 6, low[1] / 6], [b / 6, high[1] / 6], [a / 6, high[0] / 6]])
  const flat = (r0: number, r1: number, a: number, b: number, y: (right: number, along: number) => number) =>
    concrete.quad([corner(r0, a, y(r0, a)), corner(r1, a, y(r1, a)), corner(r1, b, y(r1, b)), corner(r0, b, y(r0, b))],
      [[r0 / 6, a / 6], [r1 / 6, a / 6], [r1 / 6, b / 6], [r0 / 6, b / 6]])

  for (const range of pass.open) {
    for (const [a, b] of steps(range, STEP)) {
      const deep = street(0, (a + b) / 2) - floor(0, (a + b) / 2)
      const rise = deep > 0.25 ? PARAPET : 0
      for (const side of [-1, 1]) {
        const [near, far] = [side * half, side * (half + THICK)]
        const top = [street(near, a) + rise, street(near, b) + rise] as [number, number]
        wall(near, a, b, [floor(near, a) - 0.1, floor(near, b) - 0.1], top)
        if (!rise) continue
        wall(far, a, b, [street(far, a) - 0.3, street(far, b) - 0.3], top)
        flat(near, far, a, b, (_, along) => (along === a ? top[0] : top[1]))
      }
    }
  }

  for (const range of info.covers) {
    for (const [a, b] of steps(range, STEP)) {
      for (const side of [-1, 1]) {
        const [near, kerb] = [side * half, side * (half - 1.2)]
        wall(near, a, b, [floor(near, a) - 0.1, floor(near, b) - 0.1], [street(near, a) - DECK, street(near, b) - DECK])
        wall(kerb, a, b, [floor(kerb, a) - 0.1, floor(kerb, b) - 0.1], [floor(kerb, a) + LEDGE, floor(kerb, b) + LEDGE])
        flat(kerb, near, a, b, (right, along) => floor(right, along) + LEDGE)
      }
    }
    for (const poly of pass.pieces(range, STEP)) {
      concrete.fan(poly.map(([x, z]) => [x - ox, world.bed(x, z) - DECK, z - oz]), false)
      road.fan(poly.map(([x, z]) => [x - ox, pass.floor(x, z), z - oz]), true)
    }
    // The edge of the bridge, with a wall along the top and a striped lip to warn tall vehicles.
    for (const [end, inward] of [[range[0], 1], [range[1], -1]]) {
      for (const [l, r] of steps([-half - THICK, half + THICK], 2)) {
        const face = (sheet: Sheet, along: number, low: number, high: number, scale: number) => {
          const [yl, yr] = [street(l, end), street(r, end)]
          sheet.quad([corner(l, along, yl + low), corner(r, along, yr + low), corner(r, along, yr + high), corner(l, along, yl + high)],
            [[l / scale, 0], [r / scale, 0], [r / scale, (high - low) / scale], [l / scale, (high - low) / scale]])
        }
        const back = end + inward * THICK
        face(stripes, end, -DECK, -DECK + 0.4, 1.6)
        face(concrete, end, -DECK + 0.4, PARAPET, 6)
        face(concrete, back, -0.1, PARAPET, 6)
        flat(l, r, end, back, (right) => street(right, end) + PARAPET)
      }
    }
    // A row of columns between the two carriageways.
    for (const [a, b] of steps(range, 6)) {
      const along = (a + b) / 2
      const ring = [[-0.3, -0.45], [0.3, -0.45], [0.3, 0.45], [-0.3, 0.45]]
      ring.forEach(([r0, s0], k) => {
        const [r1, s1] = ring[(k + 1) % 4]
        concrete.quad([corner(r0, along + s0, floor(0, along) - 0.2), corner(r1, along + s1, floor(0, along) - 0.2),
          corner(r1, along + s1, street(0, along) - DECK), corner(r0, along + s0, street(0, along) - DECK)], [[0, 0], [0.12, 0], [0.12, 0.9], [0, 0.9]])
      })
    }
    for (const { from, to, width } of info.roads) {
      const middle = (along: number) => from + ((to - from) * along) / pass.length
      const patch = (sheet: Sheet, offset: number, wide: number, a: number, b: number, y: (right: number, along: number) => number) => {
        const spots = [[-1, a], [1, a], [1, b], [-1, b]].map(([side, along]): Corner => {
          const right = middle(along) + offset + (side * wide) / 2
          return corner(right, along, y(right, along))
        })
        sheet.quad(spots as [Corner, Corner, Corner, Corner])
      }
      const lanes = Math.round(width / LANE)
      for (let a = range[0] + 1; a + 3 < range[1]; a += 7) {
        for (let n = 1; n < lanes; n++) patch(lines, (n / lanes - 0.5) * width, 0.3, a, a + 3, (r, s) => floor(r, s) + 0.02)
      }
      for (const [a, b] of steps(range, 3)) {
        for (const edge of [-1, 1]) patch(amber, edge * (width / 2 - 0.45), 0.2, a, b, (r, s) => floor(r, s) + 0.02)
      }
      for (let a = range[0] + 3; a + 2 < range[1]; a += 7) patch(lamps, 0, 0.3, a, a + 1.8, (r, s) => street(r, s) - DECK - 0.03)
    }
  }

  const side = THREE.DoubleSide
  const solid = [
    concrete.mesh(new THREE.MeshLambertMaterial({ map: concretePicture(), side })),
    stripes.mesh(new THREE.MeshLambertMaterial({ map: stripedPicture(), side })),
    road.mesh(new THREE.MeshLambertMaterial({ color: ASPHALT, side })),
  ]
  const paint = (sheet: Sheet, color: string) =>
    sheet.mesh(new THREE.MeshLambertMaterial({ color, side, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }))
  const extras = [
    paint(lines, '#c4c2ba'),
    paint(amber, AMBER),
    lamps.mesh(new THREE.MeshBasicMaterial({ color: '#fff2cf', side })),
  ]
  for (const mesh of extras) {
    mesh.userData.solid = null
    mesh.castShadow = false
  }
  group.add(...solid, ...extras, ...openFloor(city, pass))
  return group
}

/** The open floor is drawn like the ground, so the picture of the road on each tile falls on it. */
function openFloor(city: City, pass: Underpass): THREE.Mesh[] {
  const [ox, oz] = pass.info.start
  const shapes = new Map<Tile, Point[][]>()
  for (const range of pass.open) {
    for (const piece of pass.pieces(range, STEP)) {
      // Cut where one tile's picture ends and the next begins.
      for (const poly of cutToTiles(piece, city)) {
        const [x, z] = [0, 1].map((k) => poly.reduce((sum, p) => sum + p[k], 0) / poly.length)
        const tile = city.tileAt(x, z)
        if (!tile) continue
        if (!shapes.has(tile)) shapes.set(tile, [])
        shapes.get(tile)!.push(poly)
      }
    }
  }
  return [...shapes].map(([tile, polys]) => {
    const [position, normal, colour, uv]: number[][] = [[], [], [], []]
    const c = new THREE.Color()
    for (const poly of polys) {
      for (let i = 1; i + 1 < poly.length; i++) {
        const [a, b, d] = [poly[0], poly[i], poly[i + 1]]
        const turned = (b[0] - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (b[1] - a[1]) < 0
        for (const [x, z] of turned ? [a, b, d] : [a, d, b]) {
          const y = pass.floor(x, z)
          position.push(x - ox, y, z - oz)
          const [sx, sz] = [(pass.floor(x + 1, z) - pass.floor(x - 1, z)) / 2, (pass.floor(x, z + 1) - pass.floor(x, z - 1)) / 2]
          normal.push(...new THREE.Vector3(-sx, 1, -sz).normalize().toArray())
          groundColour(c, y, 0).toArray(colour, colour.length)
          uv.push((x - tile.x) / city.tileSize + 0.5, 0.5 - (z - tile.z) / city.tileSize)
        }
      }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    const material = groundMaterial([])
    const mesh = new THREE.Mesh(geometry, material)
    mesh.receiveShadow = true
    // The tile repaints its picture as the camera comes and goes.
    mesh.onBeforeRender = () => {
      const { map } = tile.terrain.material
      if (material.map === map) return
      if (!material.map !== !map) material.needsUpdate = true
      material.map = map
    }
    return mesh
  })
}

function cutToTiles(poly: Point[], city: City): Point[][] {
  let parts = [poly]
  for (const axis of [0, 1]) {
    parts = parts.flatMap((part) => {
      const values = part.map((p) => p[axis])
      const line = Math.floor(Math.max(...values) / city.tileSize) * city.tileSize // tiles meet at whole multiples
      if (Math.min(...values) >= line || Math.max(...values) <= line) return [part]
      return [-1, 1].map((sign) => part.flatMap((p, i): Point[] => {
        const q = part[(i + 1) % part.length]
        const [a, b] = [(p[axis] - line) * sign, (q[axis] - line) * sign]
        const t = a / (a - b)
        const kept: Point[] = a >= 0 ? [p] : []
        if (a * b < 0) kept.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t])
        return kept
      })).filter((half) => half.length > 2)
    })
  }
  return parts
}

export function steps([from, to]: Range, step: number): Range[] {
  const n = Math.max(1, Math.round((to - from) / step))
  return Array.from({ length: n }, (_, k) => [from + ((to - from) * k) / n, from + ((to - from) * (k + 1)) / n])
}

function picture(size: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  draw(canvas.getContext('2d')!)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.anisotropy = 8
  return texture
}

/** Cast panels, streaked by rain. One picture covers six metres. */
export const concretePicture = () => picture(512, (g) => {
  g.fillStyle = '#a9a69d'
  g.fillRect(0, 0, 512, 512)
  let seed = 7
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let i = 0; i < 260; i++) {
    g.fillStyle = next() < 0.6 ? 'rgba(70,66,58,0.05)' : 'rgba(235,232,222,0.06)'
    g.fillRect(next() * 512, next() * 512, 2 + next() * 9, 40 + next() * 260)
  }
  for (let i = 0; i < 5000; i++) {
    g.fillStyle = next() < 0.5 ? 'rgba(40,38,34,0.08)' : 'rgba(255,255,250,0.08)'
    g.fillRect(next() * 512, next() * 512, 2, 2)
  }
  g.fillStyle = 'rgba(50,48,44,0.55)'
  for (const x of [0, 256]) g.fillRect(x, 0, 3, 512)
})

const stripedPicture = () => picture(128, (g) => {
  g.fillStyle = '#d9a514'
  g.fillRect(0, 0, 128, 128)
  g.fillStyle = '#1b1b1b'
  for (let k = -2; k < 3; k++) {
    g.beginPath()
    g.moveTo(k * 64, 0)
    g.lineTo(k * 64 + 32, 0)
    g.lineTo(k * 64 + 160, 128)
    g.lineTo(k * 64 + 128, 128)
    g.fill()
  }
})
