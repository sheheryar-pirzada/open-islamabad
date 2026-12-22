/** The city, in square tiles whose detail depends on distance from the camera. */
import * as THREE from 'three'
import { fetchBuffer, World } from './world.ts'

/** Segments per tile side at each terrain detail level, and the distance it is used up to. */
const TERRAIN = [
  { segments: 64, within: 3500 },
  { segments: 32, within: 8000 },
  { segments: 16, within: 16000 },
  { segments: 8, within: Infinity },
]
/** Ground picture sizes, in pixels per tile side. */
const PAINT = [
  { pixels: 2048, within: 1200 },
  { pixels: 1024, within: 3500 },
  { pixels: 512, within: 9000 },
  { pixels: 256, within: Infinity },
]
/** A building is drawn while its size is more than this fraction of its distance. */
const MIN_SIZE = 0.0022
const OUTLINES_WITHIN = 11000
const SHADOWS_WITHIN = 2500

const LINE_COLOURS = ['#4b4f53', '#5a5e61', '#6d7072', '#a39e92', '#57504a', '#5d7f8e']
const AREA_COLOURS = ['#a5a49d', '#9b9a96', '#97938d', '#8c9a78', '#74895f', '#5f7651', '#b9b09a', '#839a6b', '#5d7f8e']

interface Ring { points: Int16Array }
interface Line { kind: number; width: number; points: Int16Array }
interface Area { kind: number; rings: Int16Array[] }
interface Outline extends Ring { height: number }

interface TileData {
  /** x, z, width, depth, angle, height for each box, largest first. */
  boxes: Int16Array
  boxCount: number
  outlines: Outline[]
  lines: Line[]
  areas: Area[]
}

function parse(buffer: ArrayBuffer): TileData {
  const [boxCount, outlineCount, lineCount, areaCount] = new Uint32Array(buffer, 0, 4)
  const s = new Int16Array(buffer, 16)
  let p = boxCount * 6
  const take = (points: number) => s.subarray(p, (p += points * 2))
  const boxes = s.subarray(0, p)
  const outlines: Outline[] = []
  for (let i = 0; i < outlineCount; i++) {
    const height = s[p++] / 10
    outlines.push({ height, points: take(s[p++]) })
  }
  const lines: Line[] = []
  for (let i = 0; i < lineCount; i++) {
    const kind = s[p++]
    const width = s[p++] / 10
    lines.push({ kind, width, points: take(s[p++]) })
  }
  const areas: Area[] = []
  for (let i = 0; i < areaCount; i++) {
    const kind = s[p++]
    const rings: Int16Array[] = []
    for (let n = s[p++]; n > 0; n--) rings.push(take(s[p++]))
    areas.push({ kind, rings })
  }
  return { boxes, boxCount, outlines, lines, areas }
}

/** A unit box standing on the ground, without a bottom. Walls darken towards the street. */
function makeBox(): THREE.BufferGeometry {
  const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
  box.setIndex(Array.from(box.index!.array).filter((_, i) => i < 18 || i >= 24))
  const pos = box.attributes.position
  const colours = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) colours.fill(pos.getY(i) > 0.5 ? 1 : 0.72, i * 3, i * 3 + 3)
  box.setAttribute('color', new THREE.BufferAttribute(colours, 3))
  return box
}

const BOX = makeBox()
const WALLS = new THREE.MeshLambertMaterial({ vertexColors: true })

const terrainIndex = TERRAIN.map(({ segments: n }) => {
  const index: number[] = []
  const w = n + 1
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * w + i
      index.push(a, a + w, a + 1, a + 1, a + w, a + w + 1)
    }
  }
  // The skirt hides cracks between neighbours with different detail. It is
  // two-sided because which side is seen depends on where the camera is.
  const edge: number[] = []
  for (let i = 0; i < n; i++) edge.push(i)
  for (let j = 0; j < n; j++) edge.push(j * w + n)
  for (let i = n; i > 0; i--) edge.push(n * w + i)
  for (let j = n; j > 0; j--) edge.push(j * w)
  for (let k = 0; k < edge.length; k++) {
    const m = (k + 1) % edge.length
    const [a, b, c, d] = [edge[k], edge[m], w * w + k, w * w + m]
    index.push(a, b, c, b, d, c, a, c, b, b, c, d)
  }
  return { attribute: new THREE.BufferAttribute(new Uint16Array(index), 1), edge }
})

const DRY = new THREE.Color('#a09c8d')
const GREEN = new THREE.Color('#66775a')
const ROCK = new THREE.Color('#8d897c')

/** Grey-tan plains, green Margalla slopes, bare rock where it is steepest. */
export function groundColour(out: THREE.Color, height: number, slope: number): THREE.Color {
  const hill = Math.max(THREE.MathUtils.smoothstep(slope, 0.08, 0.28), THREE.MathUtils.smoothstep(height, 640, 760))
  return out.copy(DRY).lerp(GREEN, hill).lerp(ROCK, THREE.MathUtils.smoothstep(slope, 0.75, 1.2) * 0.6)
}

class Tile {
  x: number
  z: number
  centreHeight: number
  group = new THREE.Group()
  data: TileData | null = null
  loading = false
  terrainLevel = -1
  paintLevel = -1
  distance = Infinity
  terrain: THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>
  boxes: THREE.InstancedMesh | null = null
  boxSizes = new Float32Array(0)
  outlines: THREE.Mesh | null = null
  outlineSizes = new Float32Array(0)
  outlineEnds = new Uint32Array(0)
  file: string
  private world: World

  constructor(world: World, ix: number, iz: number) {
    const { tile, x0, z0 } = world.info
    this.world = world
    this.file = `t_${ix}_${iz}.bin`
    this.x = x0 + (ix + 0.5) * tile
    this.z = z0 + (iz + 0.5) * tile
    this.centreHeight = world.ground(this.x, this.z)
    this.group.position.set(this.x, 0, this.z)
    const material = new THREE.MeshLambertMaterial({ vertexColors: true })
    material.onBeforeCompile = (shader) => {
      // Paint sits over the natural ground colour. It is premultiplied.
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <map_fragment>', '')
        .replace('#include <color_fragment>', `diffuseColor.rgb *= vColor.rgb;
          #ifdef USE_MAP
            vec4 paint = texture2D( map, vMapUv );
            diffuseColor.rgb = diffuseColor.rgb * ( 1.0 - paint.a ) + paint.rgb;
          #endif`)
    }
    this.terrain = new THREE.Mesh(new THREE.BufferGeometry(), material)
    this.terrain.receiveShadow = true
    this.group.add(this.terrain)
  }

  measure(camera: THREE.Vector3) {
    const half = this.world.info.tile / 2
    const dx = Math.max(Math.abs(camera.x - this.x) - half, 0)
    const dz = Math.max(Math.abs(camera.z - this.z) - half, 0)
    this.distance = Math.hypot(dx, dz, Math.max(camera.y - this.centreHeight, 0))
  }

  buildTerrain(level: number) {
    const { world } = this
    const { tile, cell, x0, z0 } = world.info
    const n = TERRAIN[level].segments
    const step = tile / cell / n
    const i0 = (this.x - tile / 2 - x0) / cell
    const j0 = (this.z - tile / 2 - z0) / cell
    const { attribute, edge } = terrainIndex[level]
    const count = (n + 1) ** 2 + edge.length
    const position = new Float32Array(count * 3)
    const normal = new Float32Array(count * 3)
    const colour = new Float32Array(count * 3)
    const uv = new Float32Array(count * 2)
    const c = new THREE.Color()
    let k = 0
    for (let j = 0; j <= n; j++) {
      for (let i = 0; i <= n; i++, k++) {
        const gi = i0 + i * step
        const gj = j0 + j * step
        const h = world.at(gi, gj)
        const sx = (world.at(gi + 1, gj) - world.at(gi - 1, gj)) / (2 * cell)
        const sz = (world.at(gi, gj + 1) - world.at(gi, gj - 1)) / (2 * cell)
        const length = Math.hypot(sx, 1, sz)
        position.set([(i / n - 0.5) * tile, h, (j / n - 0.5) * tile], k * 3)
        normal.set([-sx / length, 1 / length, -sz / length], k * 3)
        groundColour(c, h, Math.hypot(sx, sz)).toArray(colour, k * 3)
        uv.set([i / n, 1 - j / n], k * 2)
      }
    }
    const drop = 6 * step
    for (const from of edge) {
      position.set([position[from * 3], position[from * 3 + 1] - drop, position[from * 3 + 2]], k * 3)
      normal.copyWithin(k * 3, from * 3, from * 3 + 3)
      colour.copyWithin(k * 3, from * 3, from * 3 + 3)
      uv.copyWithin(k * 2, from * 2, from * 2 + 2)
      k++
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setIndex(attribute)
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3))
    geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3))
    geometry.setAttribute('color', new THREE.BufferAttribute(colour, 3))
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    geometry.computeBoundingSphere()
    this.terrain.geometry.dispose()
    this.terrain.geometry = geometry
    this.terrainLevel = level
  }

  /** Draw roads, parks, water and building plots into the ground picture. */
  paint(level: number, anisotropy: number) {
    const data = this.data!
    const { tile } = this.world.info
    const size = PAINT[level].pixels
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const g = canvas.getContext('2d')!
    const scale = size / (tile * 10) // map coordinates are decimetres
    g.setTransform(scale, 0, 0, scale, size / 2, size / 2)
    const trace = (p: Int16Array) => {
      g.moveTo(p[0], p[1])
      for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1])
    }
    for (const area of data.areas) {
      g.beginPath()
      for (const ring of area.rings) {
        trace(ring)
        g.closePath()
      }
      g.fillStyle = AREA_COLOURS[area.kind]
      g.globalAlpha = area.kind === 0 ? 0.6 : 1
      g.fill('evenodd')
    }
    g.globalAlpha = 1
    g.lineCap = g.lineJoin = 'round'
    const thinnest = 0.7 / scale // keep narrow streets visible from far away
    for (const line of data.lines) {
      g.beginPath()
      trace(line.points)
      g.strokeStyle = LINE_COLOURS[line.kind]
      g.lineWidth = Math.max(line.width * 10, line.kind < 3 ? thinnest : 0)
      g.stroke()
    }
    if (level >= 2) {
      // Far away the smallest buildings are not drawn, so show their roofs here.
      g.fillStyle = '#c3c1bb'
      const { boxes, boxCount } = data
      for (let i = 0; i < boxCount * 6; i += 6) {
        const cos = Math.cos(boxes[i + 4] / 10000) * scale
        const sin = -Math.sin(boxes[i + 4] / 10000) * scale
        g.setTransform(cos, sin, -sin, cos, size / 2 + boxes[i] * scale, size / 2 + boxes[i + 1] * scale)
        g.fillRect(-boxes[i + 2] / 2, -boxes[i + 3] / 2, boxes[i + 2], boxes[i + 3])
      }
    }
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.premultiplyAlpha = true
    texture.anisotropy = anisotropy
    // The picture lives on the graphics card from here, so free the canvas memory.
    texture.onUpdate = () => { canvas.width = canvas.height = 0; texture.onUpdate = null }
    const { material } = this.terrain
    if (material.map) material.map.dispose()
    else material.needsUpdate = true
    material.map = texture
    this.paintLevel = level
  }

  buildBoxes() {
    const { boxes, boxCount } = this.data!
    if (!boxCount) return
    const mesh = new THREE.InstancedMesh(BOX, WALLS, boxCount)
    this.boxSizes = new Float32Array(boxCount)
    const matrix = new THREE.Matrix4()
    const colour = new THREE.Color()
    let low = Infinity
    let high = -Infinity
    for (let i = 0; i < boxCount; i++) {
      const [x, z, w, d, angle, h] = boxes.subarray(i * 6, i * 6 + 6)
      const cos = Math.cos(angle / 10000)
      const sin = Math.sin(angle / 10000)
      const base = this.footing(x / 10, z / 10, Math.max(w, d) / 20)
      const top = this.world.ground(this.x + x / 10, this.z + z / 10) + h / 10
      const [sx, sy, sz] = [w / 10, top - base, d / 10]
      matrix.set(cos * sx, 0, sin * sz, x / 10, 0, sy, 0, base, -sin * sx, 0, cos * sz, z / 10, 0, 0, 0, 1)
      mesh.setMatrixAt(i, matrix)
      mesh.setColorAt(i, colour.setScalar(shade(x, z)))
      this.boxSizes[i] = Math.sqrt(sx * sz) + h / 10
      low = Math.min(low, base)
      high = Math.max(high, top)
    }
    mesh.boundingSphere = new THREE.Sphere(
      new THREE.Vector3(0, (low + high) / 2, 0),
      Math.hypot(this.world.info.tile * 0.75, (high - low) / 2),
    )
    mesh.receiveShadow = true
    this.boxes = mesh
    this.group.add(mesh)
  }

  /** The lowest ground under a building, so none float on slopes. */
  private footing(x: number, z: number, r: number): number {
    x += this.x
    z += this.z
    const g = (dx: number, dz: number) => this.world.ground(x + dx * r, z + dz * r)
    return Math.min(g(0, 0), g(-1, -1), g(1, -1), g(-1, 1), g(1, 1)) - 0.3
  }

  buildOutlines() {
    const { outlines } = this.data!
    this.outlineSizes = new Float32Array(outlines.length)
    this.outlineEnds = new Uint32Array(outlines.length)
    const position: number[] = []
    const normal: number[] = []
    const colour: number[] = []
    const index: number[] = []
    outlines.forEach(({ points, height }, o) => {
      let ring: THREE.Vector2[] = []
      for (let i = 0; i < points.length; i += 2) ring.push(new THREE.Vector2(points[i] / 10, points[i + 1] / 10))
      const area = THREE.ShapeUtils.area(ring)
      if (area < 0) ring = ring.reverse()
      const n = ring.length
      const cx = ring.reduce((s, p) => s + p.x, 0) / n
      const cz = ring.reduce((s, p) => s + p.y, 0) / n
      const radius = Math.max(...ring.map((p) => Math.max(Math.abs(p.x - cx), Math.abs(p.y - cz))))
      const base = this.footing(cx, cz, radius)
      const top = this.world.ground(this.x + cx, this.z + cz) + height
      const s = shade(points[0], points[1])
      for (let i = 0; i < n; i++) {
        const a = ring[i]
        const b = ring[(i + 1) % n]
        const length = a.distanceTo(b) || 1
        const [nx, nz] = [(b.y - a.y) / length, (a.x - b.x) / length]
        const v = position.length / 3
        position.push(a.x, base, a.y, b.x, base, b.y, b.x, top, b.y, a.x, top, a.y)
        for (let k = 0; k < 4; k++) {
          normal.push(nx, 0, nz)
          const c = k < 2 ? s * 0.72 : s
          colour.push(c, c, c)
        }
        index.push(v, v + 2, v + 1, v, v + 3, v + 2)
      }
      const v = position.length / 3
      for (const p of ring) {
        position.push(p.x, top, p.y)
        normal.push(0, 1, 0)
        colour.push(s, s, s)
      }
      for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(ring, [])) index.push(v + a, v + c, v + b)
      this.outlineSizes[o] = Math.sqrt(Math.abs(area)) + height
      this.outlineEnds[o] = index.length
    })
    const geometry = new THREE.BufferGeometry()
    geometry.setIndex(index)
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3))
    this.outlines = new THREE.Mesh(geometry, WALLS)
    this.outlines.receiveShadow = true
    this.group.add(this.outlines)
  }

  dropOutlines() {
    if (!this.outlines) return
    this.group.remove(this.outlines)
    this.outlines.geometry.dispose()
    this.outlines = null
  }

  /** Draw only the buildings big enough to see. Both lists run from large to small. */
  cull() {
    const smallest = this.distance * MIN_SIZE
    const shadows = this.distance < SHADOWS_WITHIN
    if (this.boxes) {
      this.boxes.count = countAbove(this.boxSizes, smallest)
      this.boxes.visible = this.boxes.count > 0
      this.boxes.castShadow = shadows
    }
    if (this.outlines) {
      const n = countAbove(this.outlineSizes, smallest)
      this.outlines.visible = n > 0
      this.outlines.geometry.setDrawRange(0, n ? this.outlineEnds[n - 1] : 0)
      this.outlines.castShadow = shadows
    }
  }
}

/** A light grey that varies a little from one building to the next. */
function shade(x: number, z: number): number {
  const r = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1
  return 0.56 + r * 0.16
}

function countAbove(sorted: Float32Array, limit: number): number {
  let lo = 0
  let hi = sorted.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (sorted[mid] > limit) lo = mid + 1
    else hi = mid
  }
  return lo
}

const levelFor = (levels: { within: number }[], distance: number, current: number) =>
  // Hold on to the current level a little longer, so tiles on a boundary do not flicker.
  levels.findIndex((l, i) => distance < l.within * (i === current ? 1.12 : 1))

export class City {
  group = new THREE.Group()
  tiles: Tile[] = []
  loaded = 0
  failed: Error | null = null
  private anisotropy: number
  private inFlight = 0

  constructor(world: World, anisotropy: number) {
    this.anisotropy = anisotropy
    for (let ix = 0; ix < world.info.nx; ix++) {
      for (let iz = 0; iz < world.info.nz; iz++) {
        const tile = new Tile(world, ix, iz)
        tile.buildTerrain(TERRAIN.length - 1)
        this.tiles.push(tile)
        this.group.add(tile.group)
      }
    }
  }

  /** Bring tiles to the right detail, nearest first, spending at most `budget` ms. Returns true when all are done. */
  update(camera: THREE.Vector3, budget: number): boolean {
    const start = performance.now()
    for (const tile of this.tiles) tile.measure(camera)
    this.tiles.sort((a, b) => a.distance - b.distance)
    let settled = true
    for (const tile of this.tiles) {
      if (!tile.data) {
        settled = false
        if (!tile.loading && this.inFlight < 8 && !this.failed) this.fetch(tile)
      }
      tile.cull()
      if (tile.outlines && tile.distance > OUTLINES_WITHIN * 1.15) tile.dropOutlines()
      const work: (() => void)[] = []
      const terrain = levelFor(TERRAIN, tile.distance, tile.terrainLevel)
      if (terrain !== tile.terrainLevel) work.push(() => tile.buildTerrain(terrain))
      if (tile.data) {
        const paint = levelFor(PAINT, tile.distance, tile.paintLevel)
        if (paint !== tile.paintLevel) work.push(() => tile.paint(paint, this.anisotropy))
        if (!tile.boxes && tile.data.boxCount) work.push(() => tile.buildBoxes())
        if (!tile.outlines && tile.data.outlines.length && tile.distance < OUTLINES_WITHIN) {
          work.push(() => tile.buildOutlines())
        }
      }
      for (const job of work) {
        if (performance.now() - start > budget) {
          settled = false
          break
        }
        job()
        tile.cull()
      }
    }
    return settled
  }

  private async fetch(tile: Tile) {
    tile.loading = true
    this.inFlight++
    try {
      tile.data = parse(await fetchBuffer(tile.file))
      this.loaded++
    } catch (error) {
      this.failed = error as Error
    } finally {
      tile.loading = false
      this.inFlight--
    }
  }
}
