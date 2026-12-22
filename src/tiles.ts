/** The city, in square tiles whose detail depends on distance from the camera. */
import * as THREE from 'three'
import { REFLECT, TIME, WET, WIND } from './daylight.ts'
import { GROUND_FRAGMENT, GROUND_PARS } from './detail.ts'
import { lookOf, type Look, wallMaterial } from './facade.ts'
import { FAR_GRAVEL, FAR_PAVING, FAR_VERGE, groundUniforms, RELIEF_FRAGMENT, roadside, SHINE_FRAGMENT } from './ground.ts'
import { timed } from './timing.ts'
import { trenchShader, type Underpass } from './underpass.ts'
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

export const LINE_COLOURS = ['#4b4f53', '#5a5e61', '#6d7072', '#a39e92', '#57504a', '#5d7f8e']
const COMMERCIAL = 1
const WATER = 8 // the last of these area kinds
export const AREA_COLOURS = ['#979a80', '#9b9a96', '#97938d', '#818d60', '#6f8450', '#617549', '#b9b09a', '#839a6b', '#5d7f8e']

interface Ring { points: Int16Array }
/** A line that is `under` passes below a bridge, so it is not drawn. Nor is one `raised` on a flyover, which has a model. One that is `cut` ends square, where that begins. */
export interface Line { kind: number; width: number; points: Int16Array; under: boolean; cut: boolean; raised: boolean; hilly?: boolean }
interface Area { kind: number; rings: Int16Array[] }
export interface Outline extends Ring { height: number }

export interface TileData {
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
    lines.push({ kind: kind & 7, width, under: !!(kind & 8), cut: !!(kind & 16), raised: !!(kind & 32), points: take(s[p++]) })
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

/** A unit box standing on the ground, without a bottom. */
function makeBox(): THREE.BufferGeometry {
  const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
  box.setIndex(Array.from(box.index!.array).filter((_, i) => i < 18 || i >= 24))
  return box
}

/** Side of a cell, in metres. Physics and road lookups work one cell at a time. */
export const CELL = 125

/** A stretch of road, path, railway or stream, in world metres. */
export interface Segment { kind: number; width: number; under: boolean; raised: boolean; ax: number; az: number; bx: number; bz: number }
export interface RoadPoint { x: number; z: number; distance: number; segment: Segment }
export interface Cell { tile: Tile; boxes: number[]; outlines: number[]; segments: Segment[] }
interface Box { x: number; z: number; w: number; d: number; angle: number; base: number; top: number }

const BOX = makeBox()
const BOX_WALLS = wallMaterial(true)
const OUTLINE_WALLS = wallMaterial(false)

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
const GREEN = new THREE.Color('#5c6f3c')
const ROCK = new THREE.Color('#8d897c')

/** Grey-tan plains, green Margalla slopes, bare rock where it is steepest. */
export function groundColour(out: THREE.Color, height: number, slope: number): THREE.Color {
  const hill = Math.max(THREE.MathUtils.smoothstep(slope, 0.08, 0.28), THREE.MathUtils.smoothstep(height, 640, 760))
  return out.copy(DRY).lerp(GREEN, hill).lerp(ROCK, THREE.MathUtils.smoothstep(slope, 0.95, 1.5) * 0.5)
}

/** The ground, painted with roads and parks, less any trenches cut through it. */
export function groundMaterial(trenches: Underpass[]): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true })
  material.customProgramCacheKey = () => `ground ${trenches.map(({ info }) => info.name).join()}`
  material.onBeforeCompile = (shader) => {
    // Paint sits over the natural ground colour, and close-up detail over that.
    Object.assign(shader.uniforms, groundUniforms, REFLECT, { wet: WET, seconds: TIME, breeze: { value: WIND } })
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 groundAt; varying float groundY;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 standing = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
        groundAt = standing.xz; groundY = standing.y;`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${GROUND_PARS}\n${trenches.length ? trenchShader(trenches) : ''}`)
      .replace('#include <map_fragment>', trenches.length ? `
        vec3 slab = inverseTransformDirection( normalize( cross( dFdx( vViewPosition ), dFdy( vViewPosition ) ) ), viewMatrix );
        if ( inTrench( groundAt, abs( slab.y ) < 0.5 ) ) discard;` : '')
      .replace('#include <color_fragment>', GROUND_FRAGMENT)
      .replace('#include <normal_fragment_maps>', RELIEF_FRAGMENT)
      .replace('#include <opaque_fragment>', SHINE_FRAGMENT)
  }
  return material
}

interface Zone { x0: number; z0: number; x1: number; z1: number; rings: Int16Array[] }

export class Tile {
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
  private cells: Cell[] | null = null
  private holes = new Set<number>()
  private zones = new Map<number, Zone[]>()
  private world: World

  constructor(world: World, ix: number, iz: number) {
    const { tile, x0, z0 } = world.info
    this.world = world
    this.file = `t_${ix}_${iz}.bin`
    this.x = x0 + (ix + 0.5) * tile
    this.z = z0 + (iz + 0.5) * tile
    this.centreHeight = world.bed(this.x, this.z)
    this.group.position.set(this.x, 0, this.z)
    const trenches = world.underpasses.filter(({ info: { start, end } }) =>
      Math.min(start[0], end[0]) < this.x + tile / 2 + 50 && Math.max(start[0], end[0]) > this.x - tile / 2 - 50 &&
      Math.min(start[1], end[1]) < this.z + tile / 2 + 50 && Math.max(start[1], end[1]) > this.z - tile / 2 - 50)
    this.terrain = new THREE.Mesh(new THREE.BufferGeometry(), groundMaterial(trenches))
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
    if (this.holes.size) this.cutHoles()
  }

  /** Leave a cell out of the terrain, or put it back, where finer ground is drawn instead. */
  cutOut(slot: number, out: boolean) {
    if (out) this.holes.add(slot)
    else this.holes.delete(slot)
    this.cutHoles()
  }

  private cutHoles() {
    if (this.terrainLevel !== 0) return
    const { geometry } = this.terrain
    const all = terrainIndex[0].attribute
    if (geometry.index === all) {
      geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(all.array.length), 1).setUsage(THREE.DynamicDrawUsage))
    }
    const index = geometry.index!
    const n = TERRAIN[0].segments
    const cells = this.world.info.tile / CELL
    let used = 0
    for (let k = 0; k < all.array.length; k += 6) {
      const square = k / 6 // those past n * n are the skirt
      const slot = Math.floor((Math.floor(square / n) * cells) / n) * cells + Math.floor(((square % n) * cells) / n)
      if (square < n * n && this.holes.has(slot)) continue
      index.array.set(all.array.subarray(k, k + 6), used)
      used += 6
    }
    index.needsUpdate = true
    geometry.setDrawRange(0, used)
  }

  /** Whether a road is up in the hills, where it has gravel shoulders in place of kerbs. */
  hilly(line: Line): boolean {
    if (line.hilly !== undefined) return line.hilly
    const { world } = this
    const { points: p } = line
    let sum = 0
    for (let i = 0; i < p.length; i += 2) {
      const [x, z] = [this.x + p[i] / 10, this.z + p[i + 1] / 10]
      const h = world.bed(x, z)
      const slope = Math.hypot(world.bed(x + 40, z) - world.bed(x - 40, z), world.bed(x, z + 40) - world.bed(x, z - 40)) / 80
      sum += Math.max(THREE.MathUtils.smoothstep(slope, 0.1, 0.28), THREE.MathUtils.smoothstep(h, 640, 760))
    }
    return (line.hilly = sum / (p.length / 2) > 0.4)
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
    g.lineCap = g.lineJoin = 'round'
    // Verges and footpaths, in the same order as the close-up plan in detail.ts.
    const border = (early: boolean) => {
      if (level > 2) return
      for (const layer of [0, 1]) {
        for (const line of data.lines) {
          const { kind, width, points } = line
          if (kind > 2 || line.under || line.raised) continue
          const hilly = this.hilly(line)
          if (early !== (kind === 2 && !hilly)) continue
          const strip = roadside(kind, width, hilly)[layer]
          if (!strip) continue
          g.beginPath()
          trace(points)
          g.strokeStyle = { paving: FAR_PAVING, verge: FAR_VERGE, gravel: FAR_GRAVEL }[strip.surface]
          g.lineWidth = (width + strip.out * 2) * 10
          g.lineCap = line.cut ? 'butt' : 'round'
          g.stroke()
        }
      }
    }
    const fill = (area: Area) => {
      g.beginPath()
      for (const ring of area.rings) {
        trace(ring)
        g.closePath()
      }
      g.fillStyle = AREA_COLOURS[area.kind]
      g.globalAlpha = area.kind === 0 ? 0.6 : 1
      g.fill('evenodd')
      g.globalAlpha = 1
    }
    const { areas } = data
    areas.filter(({ kind }) => kind === 0).forEach(fill)
    border(true)
    areas.filter(({ kind }) => kind > 0 && kind < WATER).forEach(fill)
    border(false)
    areas.filter(({ kind }) => kind === WATER).forEach(fill)
    const thinnest = 0.7 / scale // keep narrow streets visible from far away
    for (const line of data.lines) {
      if (line.under || line.raised) continue
      g.lineCap = line.cut ? 'butt' : 'round'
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

  /** Building `i` from the list of boxes, relative to the tile centre. */
  box(i: number): Box {
    const { boxes } = this.data!
    const k = i * 6
    const [x, z, w, d] = [boxes[k] / 10, boxes[k + 1] / 10, boxes[k + 2] / 10, boxes[k + 3] / 10]
    const base = this.footing(x, z, Math.max(w, d) / 2)
    const top = this.world.bed(this.x + x, this.z + z) + boxes[k + 5] / 10
    return { x, z, w, d, angle: boxes[k + 4] / 10000, base, top }
  }

  /** Building `o` from the list of outlines, relative to the tile centre. */
  outline(o: number): { ring: THREE.Vector2[]; area: number; base: number; top: number } {
    const { points, height } = this.data!.outlines[o]
    let ring: THREE.Vector2[] = []
    for (let i = 0; i < points.length; i += 2) ring.push(new THREE.Vector2(points[i] / 10, points[i + 1] / 10))
    const area = THREE.ShapeUtils.area(ring)
    if (area < 0) ring = ring.reverse()
    const [cx, cz] = middle(ring)
    const radius = Math.max(...ring.map((p) => Math.max(Math.abs(p.x - cx), Math.abs(p.y - cz))))
    return {
      ring,
      area: Math.abs(area),
      base: this.footing(cx, cz, radius),
      top: this.world.bed(this.x + cx, this.z + cz) + height,
    }
  }

  /** What stands in cell (i, j) of this tile. Sorted out the first time it is needed. */
  cell(i: number, j: number): Cell {
    const n = this.world.info.tile / CELL
    this.cells ??= this.sortIntoCells(n)
    return this.cells[j * n + i]
  }

  private sortIntoCells(n: number): Cell[] {
    const { boxes, boxCount, outlines, lines } = this.data!
    const cells = Array.from({ length: n * n }, (): Cell => ({ tile: this, boxes: [], outlines: [], segments: [] }))
    const half = this.world.info.tile / 2
    const at = (metres: number) => THREE.MathUtils.clamp(Math.floor((metres + half) / CELL), 0, n - 1)
    for (let i = 0; i < boxCount; i++) cells[at(boxes[i * 6 + 1] / 10) * n + at(boxes[i * 6] / 10)].boxes.push(i)
    outlines.forEach((_, o) => {
      const [cx, cz] = middle(this.outline(o).ring)
      cells[at(cz) * n + at(cx)].outlines.push(o)
    })
    for (const { kind, width, under, raised, points: p } of lines) {
      for (let i = 0; i + 3 < p.length; i += 2) {
        const [ax, az, bx, bz] = [p[i] / 10, p[i + 1] / 10, p[i + 2] / 10, p[i + 3] / 10]
        const segment = { kind, width, under, raised, ax: ax + this.x, az: az + this.z, bx: bx + this.x, bz: bz + this.z }
        for (let v = at(Math.min(az, bz)); v <= at(Math.max(az, bz)); v++) {
          for (let u = at(Math.min(ax, bx)); u <= at(Math.max(ax, bx)); u++) cells[v * n + u].segments.push(segment)
        }
      }
    }
    return cells
  }

  /** The mapped areas of one kind. */
  private zonesOf(kind: number): Zone[] {
    let zones = this.zones.get(kind)
    if (zones) return zones
    zones = this.data!.areas.filter((area) => area.kind === kind).map(({ rings }) => {
      const zone = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity, rings }
      for (let i = 0; i < rings[0].length; i += 2) {
        zone.x0 = Math.min(zone.x0, rings[0][i])
        zone.x1 = Math.max(zone.x1, rings[0][i])
        zone.z0 = Math.min(zone.z0, rings[0][i + 1])
        zone.z1 = Math.max(zone.z1, rings[0][i + 1])
      }
      return zone
    })
    this.zones.set(kind, zones)
    return zones
  }

  /** Whether a world position is inside a mapped lake or pond. */
  wet(x: number, z: number): boolean {
    return this.within(WATER, x, z)
  }

  /** What sort of building box `i` is, and its colour. */
  look(i: number): Look {
    const { boxes } = this.data!
    const [x, z, w, d, , h] = boxes.subarray(i * 6, i * 6 + 6)
    return lookOf(x, z, (w * d) / 100, h / 10, this.within(COMMERCIAL, this.x + x / 10, this.z + z / 10))
  }

  /** Whether a world position is among shops and offices. */
  commercial(x: number, z: number): boolean {
    return this.within(COMMERCIAL, x, z)
  }

  private within(kind: number, x: number, z: number): boolean {
    const px = (x - this.x) * 10
    const pz = (z - this.z) * 10
    return this.zonesOf(kind).some((w) => {
      if (px < w.x0 || px > w.x1 || pz < w.z0 || pz > w.z1) return false
      let inside = false
      for (const r of w.rings) {
        for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
          if (r[i + 1] > pz !== r[j + 1] > pz &&
            px < ((r[j] - r[i]) * (pz - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) inside = !inside
        }
      }
      return inside
    })
  }

  buildBoxes() {
    const { boxes, boxCount } = this.data!
    if (!boxCount) return
    const mesh = new THREE.InstancedMesh(BOX.clone(), BOX_WALLS, boxCount)
    const looks = new Float32Array(boxCount * 4)
    this.boxSizes = new Float32Array(boxCount)
    const matrix = new THREE.Matrix4()
    let low = Infinity
    let high = -Infinity
    for (let i = 0; i < boxCount; i++) {
      const { x, z, w, d, angle, base, top } = this.box(i)
      const cos = Math.cos(angle)
      const sin = Math.sin(angle)
      matrix.set(cos * w, 0, sin * d, x, 0, top - base, 0, base, -sin * w, 0, cos * d, z, 0, 0, 0, 1)
      mesh.setMatrixAt(i, matrix)
      const { kind, seed, colour } = this.look(i)
      const height = boxes[i * 6 + 5] / 10
      mesh.setColorAt(i, colour)
      looks.set([kind, seed, top - height - base, height], i * 4)
      this.boxSizes[i] = Math.sqrt(w * d) + boxes[i * 6 + 5] / 10
      low = Math.min(low, base)
      high = Math.max(high, top)
    }
    mesh.geometry.setAttribute('look', new THREE.InstancedBufferAttribute(looks, 4))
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
    const g = (dx: number, dz: number) => this.world.bed(x + dx * r, z + dz * r)
    // On a slope the ground may be dug away for a road, so go deeper.
    const slope = Math.hypot(this.world.bed(x + 20, z) - this.world.bed(x - 20, z),
      this.world.bed(x, z + 20) - this.world.bed(x, z - 20)) / 40
    return Math.min(g(0, 0), g(-1, -1), g(1, -1), g(-1, 1), g(1, 1)) - (slope > 0.05 ? 4 : 0.3)
  }

  buildOutlines() {
    const { outlines } = this.data!
    this.outlineSizes = new Float32Array(outlines.length)
    this.outlineEnds = new Uint32Array(outlines.length)
    const position: number[] = []
    const normal: number[] = []
    const colour: number[] = []
    const wall: number[] = []
    const looks: number[] = []
    const index: number[] = []
    outlines.forEach(({ points, height }, o) => {
      const { ring, area, base, top } = this.outline(o)
      const n = ring.length
      const [mx, mz] = middle(ring)
      const { kind, seed, colour: c } = lookOf(points[0], points[1], area, height,
        this.within(COMMERCIAL, this.x + mx, this.z + mz))
      const ground = top - height
      for (let i = 0; i < n; i++) {
        const a = ring[i]
        const b = ring[(i + 1) % n]
        const length = a.distanceTo(b) || 1
        const [nx, nz] = [(b.y - a.y) / length, (a.x - b.x) / length]
        const v = position.length / 3
        position.push(a.x, base, a.y, b.x, base, b.y, b.x, top, b.y, a.x, top, a.y)
        for (let k = 0; k < 4; k++) {
          normal.push(nx, 0, nz)
          colour.push(c.r, c.g, c.b)
          looks.push(kind, seed, 0, height)
          wall.push(k === 1 || k === 2 ? length : 0, k < 2 ? base - ground : height, length)
        }
        index.push(v, v + 2, v + 1, v, v + 3, v + 2)
      }
      const v = position.length / 3
      for (const p of ring) {
        position.push(p.x, top, p.y)
        normal.push(0, 1, 0)
        colour.push(c.r, c.g, c.b)
        looks.push(kind, seed, 0, height)
        wall.push(0, 0, 0)
      }
      for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(ring, [])) index.push(v + a, v + c, v + b)
      this.outlineSizes[o] = Math.sqrt(area) + height
      this.outlineEnds[o] = index.length
    })
    const geometry = new THREE.BufferGeometry()
    geometry.setIndex(index)
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3))
    geometry.setAttribute('wall', new THREE.Float32BufferAttribute(wall, 3))
    geometry.setAttribute('look', new THREE.Float32BufferAttribute(looks, 4))
    this.outlines = new THREE.Mesh(geometry, OUTLINE_WALLS)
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

function middle(ring: THREE.Vector2[]): [number, number] {
  let [x, z] = [0, 0]
  for (const p of ring) [x, z] = [x + p.x, z + p.y]
  return [x / ring.length, z / ring.length]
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

function nearest(x: number, z: number, ax: number, az: number, bx: number, bz: number) {
  const [dx, dz] = [bx - ax, bz - az]
  const t = THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1)
  const [px, pz] = [ax + dx * t, az + dz * t]
  return { x: px, z: pz, distance: Math.hypot(x - px, z - pz) }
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
  private world: World
  private grid: Tile[] = [] // never reordered, unlike `tiles`

  constructor(world: World, anisotropy: number) {
    this.anisotropy = anisotropy
    this.world = world
    for (let ix = 0; ix < world.info.nx; ix++) {
      for (let iz = 0; iz < world.info.nz; iz++) {
        const tile = new Tile(world, ix, iz)
        tile.buildTerrain(TERRAIN.length - 1)
        this.tiles.push(tile)
        this.grid.push(tile)
        this.group.add(tile.group)
      }
    }
  }

  get tileSize(): number {
    return this.world.info.tile
  }

  tileAt(x: number, z: number): Tile | null {
    const { tile, x0, z0, nx, nz } = this.world.info
    const ix = Math.floor((x - x0) / tile)
    const iz = Math.floor((z - z0) / tile)
    return ix >= 0 && ix < nx && iz >= 0 && iz < nz ? this.grid[ix * nz + iz] : null
  }

  /** The cell holding a world position, or null if its tile has not loaded. */
  cellAt(x: number, z: number): Cell | null {
    const tile = this.tileAt(x, z)
    if (!tile?.data) return null
    const half = this.world.info.tile / 2
    return tile.cell(Math.floor((x - tile.x + half) / CELL), Math.floor((z - tile.z + half) / CELL))
  }

  /** The cells within `rings` of a position. */
  private *around(x: number, z: number, rings: number): Generator<Cell> {
    for (let v = -rings; v <= rings; v++) {
      for (let u = -rings; u <= rings; u++) {
        const cell = this.cellAt(x + u * CELL, z + v * CELL)
        if (cell) yield cell
      }
    }
  }

  /** Whether a building covers a position, or comes within `margin` metres of it. */
  built(x: number, z: number, margin: number): boolean {
    for (const { tile, boxes, outlines } of this.around(x, z, 2)) {
      const [px, pz] = [x - tile.x, z - tile.z]
      const b = tile.data!.boxes
      for (const i of boxes) {
        const [dx, dz] = [px - b[i * 6] / 10, pz - b[i * 6 + 1] / 10]
        const [cos, sin] = [Math.cos(b[i * 6 + 4] / 10000), Math.sin(b[i * 6 + 4] / 10000)]
        if (Math.abs(dx * cos - dz * sin) < b[i * 6 + 2] / 20 + margin &&
          Math.abs(dx * sin + dz * cos) < b[i * 6 + 3] / 20 + margin) return true
      }
      for (const o of outlines) {
        const p = tile.data!.outlines[o].points
        let inside = false
        for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
          const [ax, az, bx, bz] = [p[i] / 10, p[i + 1] / 10, p[j] / 10, p[j + 1] / 10]
          if (nearest(px, pz, ax, az, bx, bz).distance < margin) return true
          if (az > pz !== bz > pz && px < ((bx - ax) * (pz - az)) / (bz - az) + ax) inside = !inside
        }
        if (inside) return true
      }
    }
    return false
  }

  /** The closest point on a road that cars use, within about 500 m. Alleys and driveways count as further off.
   * Flyovers are left out unless `raised`, as those below cannot reach them. */
  nearestRoad(x: number, z: number, allowed: (x: number, z: number) => boolean, raised = false): RoadPoint | null {
    let best = null as RoadPoint | null
    for (const rings of [1, 4]) {
      for (const { segments } of this.around(x, z, rings)) {
        for (const segment of segments) {
          if (segment.kind > 2 || segment.under || (segment.raised && !raised)) continue
          const p = nearest(x, z, segment.ax, segment.az, segment.bx, segment.bz)
          if (segment.width < 5) p.distance += 40
          if (p.distance < (best?.distance ?? Infinity) && allowed(p.x, p.z)) best = { ...p, segment }
        }
      }
      if (best) break
    }
    return best
  }

  /** Whether a position is in open water, and not on a bridge or a causeway. */
  wet(x: number, z: number): boolean {
    const tile = this.tileAt(x, z)
    if (!tile?.data || !tile.wet(x, z)) return false
    return !this.onRoad(x, z, 3)
  }

  /** Whether a road, or a path if `kinds` allows, runs through a position. */
  onRoad(x: number, z: number, kinds: number): boolean {
    return !!this.cellAt(x, z)?.segments.some((s) =>
      s.kind <= kinds && nearest(x, z, s.ax, s.az, s.bx, s.bz).distance < s.width / 2 + 1.5)
  }

  /** The stretches of road, path and so on in the cell at a position. */
  segmentsNear(x: number, z: number): Segment[] {
    return this.cellAt(x, z)?.segments ?? []
  }

  /** Whether a position is on the surface of a road, or of a path if `kinds` allows, away from its edges. */
  carriageway(x: number, z: number, kinds = 3): boolean {
    // A wide road can reach into a cell that its middle never enters.
    const cells = new Set([[-7, -7], [7, -7], [-7, 7], [7, 7]].map(([dx, dz]) => this.cellAt(x + dx, z + dz)))
    for (const cell of cells) {
      if (cell?.segments.some((s) => s.kind <= kinds && !s.under && !s.raised &&
        nearest(x, z, s.ax, s.az, s.bx, s.bz).distance < s.width / 2 - (s.kind < 3 ? 0.05 : -0.3))) return true
    }
    return false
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
        if (paint !== tile.paintLevel) work.push(() => timed(`paint ${PAINT[paint].pixels}`, () => tile.paint(paint, this.anisotropy)))
        if (!tile.boxes && tile.data.boxCount) work.push(() => tile.buildBoxes())
        if (!tile.outlines && tile.data.outlines.length && tile.distance < OUTLINES_WITHIN) {
          work.push(() => timed('outlines', () => tile.buildOutlines()))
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
