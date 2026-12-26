/** The city, in square tiles whose detail depends on distance from the camera. */
import * as THREE from 'three'
import { POUR, REFLECT, TIME, WET, WIND } from './daylight.ts'
import { sizes } from './bc7.ts'
import type { Crew } from './crew.ts'
import { GROUND_FRAGMENT, GROUND_PARS } from './detail.ts'
import { SORTS, wallMaterial, wallShadows, type Wall } from './facade.ts'
import { GLOSS_PARS, groundUniforms, RELIEF_FRAGMENT, SHINE_FRAGMENT } from './ground.ts'
import { LAST } from './reflections.ts'
import { PAINT, paintGround } from './paint.ts'
import { timed } from './timing.ts'
import { trenchShader, type Underpass } from './underpass.ts'
import { CELL, Parcel, Survey } from './survey.ts'
import { fetchBuffer, World } from './world.ts'

export { CELL, type Cell, type Line, type Outline, type RoadPoint, type Segment, type TileData } from './survey.ts'

/** Segments per tile side at each terrain detail level, and the distance it is used up to. */
const TERRAIN = [
  { segments: 64, within: 3500 },
  { segments: 32, within: 8000 },
  { segments: 16, within: 16000 },
  { segments: 8, within: Infinity },
]
/** A building is drawn while its size is more than this fraction of its distance. */
const MIN_SIZE = 0.0022
const OUTLINES_WITHIN = 11000
const SHADOWS_WITHIN = 2500
/** Ground pictures are swapped for ones packed by the worker, a few at a time. */
const PACKING = 3
/** Tiles to keep sorted into cells. The farthest are let go of first. */
const SORTED = 40

/** A unit box standing on the ground, without a bottom. */
function makeBox(): THREE.BufferGeometry {
  const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
  box.setIndex(Array.from(box.index!.array).filter((_, i) => i < 18 || i >= 24))
  return box
}

const BOX = makeBox()
const LOOKS = { boxes: wallMaterial('boxes'), walls: wallMaterial('walls'), roofs: wallMaterial('roofs') }
const SHADOWS = { boxes: wallShadows('boxes'), walls: wallShadows('walls'), roofs: wallShadows('roofs') }
/** A wall one metre along x and one up, to be stretched between two corners. */
const WALL = new THREE.BufferGeometry()
WALL.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3))
WALL.setIndex([0, 2, 1, 0, 3, 2])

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
    Object.assign(shader.uniforms, groundUniforms, REFLECT, LAST, { wet: WET, pour: POUR, seconds: TIME, breeze: { value: WIND } })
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
      .replace('#include <lights_lambert_pars_fragment>', `#include <lights_lambert_pars_fragment>\n${GLOSS_PARS}`)
      .replace('#include <normal_fragment_maps>', RELIEF_FRAGMENT)
      .replace('#include <opaque_fragment>', SHINE_FRAGMENT)
  }
  return material
}

/** Let go of the copy in main memory once the graphics card has it. */
function release(this: THREE.BufferAttribute | THREE.InterleavedBuffer) {
  ;(this as { array: unknown }).array = null
}

/** A colour as three bytes, and what sort of building it is as another. */
function tint(out: Uint8Array, at: number, { r, g, b }: THREE.Color, sort: number) {
  out.set([Math.round(r * 255), Math.round(g * 255), Math.round(b * 255), Math.round(sort * SORTS)], at)
}

/** Ordinary buildings, or part of them. */
function wallMesh<T extends THREE.BufferGeometry>(geometry: T, of: Wall): THREE.Mesh<T> {
  const mesh = new THREE.Mesh(geometry, LOOKS[of])
  mesh.customDepthMaterial = SHADOWS[of]
  mesh.receiveShadow = true
  return mesh
}

export class Tile extends Parcel {
  centreHeight: number
  group = new THREE.Group()
  loading = false
  terrainLevel = -1
  paintLevel = -1
  /** Whether its ground picture is a packed one, and the level of one that is on its way. */
  packed = false
  packing = -1
  distance = Infinity
  private culledAt = -1
  terrain: THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>
  boxes: THREE.Mesh<THREE.InstancedBufferGeometry> | null = null
  boxSizes = new Float32Array(0)
  outlines: { walls: THREE.Mesh<THREE.InstancedBufferGeometry>; roofs: THREE.Mesh } | null = null
  outlineSizes = new Float32Array(0)
  private wallEnds = new Uint32Array(0)
  private roofEnds = new Uint32Array(0)
  private holes = new Set<number>()

  constructor(world: World, ix: number, iz: number) {
    super(world, ix, iz)
    const { tile } = world.info
    this.centreHeight = world.bed(this.x, this.z)
    this.group.position.set(this.x, 0, this.z)
    const trenches = world.underpasses.filter(({ info: { start, end } }) =>
      Math.min(start[0], end[0]) < this.x + tile / 2 + 50 && Math.max(start[0], end[0]) > this.x - tile / 2 - 50 &&
      Math.min(start[1], end[1]) < this.z + tile / 2 + 50 && Math.max(start[1], end[1]) > this.z - tile / 2 - 50)
    this.terrain = new THREE.Mesh(new THREE.BufferGeometry(), groundMaterial(trenches))
    this.terrain.receiveShadow = true
    this.group.add(this.terrain)
  }

  /** Have the graphics card take these in the next frame, so that they need not be kept here. A shape is
   * sent when it is first drawn, so this one is drawn once wherever it is. */
  private handOver(mesh: THREE.Mesh, ...attributes: (THREE.BufferAttribute | THREE.InterleavedBuffer)[]) {
    for (const it of attributes) it.onUpload(release)
    mesh.frustumCulled = false
    mesh.onAfterRender = () => {
      mesh.frustumCulled = true
      mesh.onAfterRender = () => {}
      this.culledAt = -1
    }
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
    this.handOver(this.terrain, ...Object.values(geometry.attributes) as THREE.BufferAttribute[])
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

  /** Draw the ground picture here and now. */
  paint(level: number, anisotropy: number) {
    const { pixels } = PAINT[level]
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = pixels
    paintGround(canvas.getContext('2d')!, this, this.world.info.tile, level, pixels)
    const texture = new THREE.CanvasTexture(canvas)
    texture.premultiplyAlpha = true
    // The picture lives on the graphics card from here, so free the canvas memory.
    texture.onUpdate = () => { canvas.width = canvas.height = 0; texture.onUpdate = null }
    this.wear(texture, level, anisotropy)
    this.packed = false
  }

  /** Put on a picture from the worker. */
  unpack(bytes: Uint8Array<ArrayBuffer>, level: number, anisotropy: number) {
    const { pixels } = PAINT[level]
    let at = 0
    const versions = sizes(pixels).map((length, i) => ({ data: bytes.subarray(at, (at += length)), width: pixels >> i, height: pixels >> i }))
    const texture = new THREE.CompressedTexture(versions, pixels, pixels, THREE.RGBA_BPTC_Format)
    texture.needsUpdate = true
    texture.onUpdate = () => { texture.mipmaps = []; texture.onUpdate = null }
    this.wear(texture, level, anisotropy)
    this.packed = true
  }

  private wear(texture: THREE.Texture, level: number, anisotropy: number) {
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = anisotropy
    const { material } = this.terrain
    if (material.map) material.map.dispose()
    else material.needsUpdate = true
    material.map = texture
    this.paintLevel = level
  }

  buildBoxes() {
    const { boxes, boxCount } = this.data!
    if (!boxCount) return
    const rise = new Float32Array(boxCount * 3)
    const colours = new Uint8Array(boxCount * 4)
    this.boxSizes = new Float32Array(boxCount)
    let low = Infinity
    let high = -Infinity
    for (let i = 0; i < boxCount; i++) {
      const { w, d, base, top } = this.box(i)
      const { sort, seed, colour } = this.look(i)
      rise.set([base, top, seed], i * 3)
      tint(colours, i * 4, colour, sort)
      this.boxSizes[i] = Math.sqrt(w * d) + boxes[i * 6 + 5] / 10
      low = Math.min(low, base)
      high = Math.max(high, top)
    }
    const shape = new THREE.InstancedBufferGeometry()
    shape.setIndex(BOX.index)
    for (const name of ['position', 'normal']) shape.setAttribute(name, BOX.attributes[name])
    // The rest is as it comes in the map.
    const map = new THREE.InstancedInterleavedBuffer(boxes, 6)
    const [heights, looks] = [new THREE.InstancedBufferAttribute(rise, 3), new THREE.InstancedBufferAttribute(colours, 4, true)]
    shape.setAttribute('place', new THREE.InterleavedBufferAttribute(map, 4, 0))
    shape.setAttribute('turn', new THREE.InterleavedBufferAttribute(map, 2, 4))
    shape.setAttribute('rise', heights)
    shape.setAttribute('color', looks)
    shape.boundingSphere = new THREE.Sphere(
      new THREE.Vector3(0, (low + high) / 2, 0),
      Math.hypot(this.world.info.tile * 0.75, (high - low) / 2),
    )
    this.boxes = wallMesh(shape, 'boxes')
    this.handOver(this.boxes, map, heights, looks)
    this.group.add(this.boxes)
  }

  buildOutlines() {
    const { outlines } = this.data!
    const n = outlines.length
    this.outlineSizes = new Float32Array(n)
    this.wallEnds = new Uint32Array(n)
    this.roofEnds = new Uint32Array(n)
    const points = outlines.reduce((sum, { points }) => sum + points.length / 2, 0)
    // One of each for a wall, which the graphics card makes into its four corners.
    const ends = new Int16Array(points * 4)
    const rise = new Float32Array(points * 4)
    // And one for each corner of a roof.
    const corners = new Int16Array(points * 2)
    const tops = new Float32Array(points * 2)
    const colours = new Uint8Array(points * 4) // for both
    const index = new (points > 65535 ? Uint32Array : Uint16Array)(points * 3)
    const box = new THREE.Box3()
    const [low, high] = [new THREE.Vector3(), new THREE.Vector3()]
    const tenths = (metres: number) => Math.round(metres * 10)
    let v = 0
    let used = 0
    outlines.forEach(({ height }, o) => {
      const { ring, area, base, top } = this.outline(o)
      const { sort, seed, colour } = this.outlineLook(o, ring, area)
      const first = v
      ring.forEach((a, i) => {
        const b = ring[(i + 1) % ring.length]
        ends.set([tenths(a.x), tenths(a.y), tenths(b.x), tenths(b.y)], v * 4)
        rise.set([base, top, seed, height], v * 4)
        corners.set([tenths(a.x), tenths(a.y)], v * 2)
        tops.set([top, seed], v * 2)
        tint(colours, v * 4, colour, sort)
        box.expandByPoint(low.set(a.x, base, a.y)).expandByPoint(high.set(a.x, top, a.y))
        v++
      })
      for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(ring, [])) {
        index[used++] = first + a
        index[used++] = first + c
        index[used++] = first + b
      }
      this.outlineSizes[o] = Math.sqrt(area) + height
      this.wallEnds[o] = v
      this.roofEnds[o] = used
    })
    const wallShape = new THREE.InstancedBufferGeometry()
    wallShape.setIndex(WALL.index)
    wallShape.setAttribute('position', WALL.attributes.position)
    const ofWalls = { ends: new THREE.InstancedBufferAttribute(ends, 4), rise: new THREE.InstancedBufferAttribute(rise, 4), color: new THREE.InstancedBufferAttribute(colours, 4, true) }
    const roofShape = new THREE.BufferGeometry()
    const triangles = new THREE.BufferAttribute(index.slice(0, used), 1)
    roofShape.setIndex(triangles)
    const ofRoofs = { position: new THREE.BufferAttribute(corners, 2), rise: new THREE.BufferAttribute(tops, 2), color: new THREE.BufferAttribute(colours, 4, true) }
    for (const [name, attribute] of Object.entries(ofWalls)) wallShape.setAttribute(name, attribute)
    for (const [name, attribute] of Object.entries(ofRoofs)) roofShape.setAttribute(name, attribute)
    wallShape.boundingSphere = box.getBoundingSphere(new THREE.Sphere())
    roofShape.boundingSphere = wallShape.boundingSphere.clone()
    const [walls, roofs] = [wallMesh(wallShape, 'walls'), wallMesh(roofShape, 'roofs')]
    this.handOver(walls, ...Object.values(ofWalls))
    this.handOver(roofs, triangles, ...Object.values(ofRoofs))
    this.outlines = { walls, roofs }
    this.group.add(walls, roofs)
  }

  dropOutlines() {
    if (!this.outlines) return
    for (const mesh of Object.values(this.outlines)) {
      this.group.remove(mesh)
      mesh.geometry.dispose()
    }
    this.outlines = null
  }

  /** Draw only the buildings big enough to see. Both lists run from large to small. */
  cull(changed = true) {
    // From a little nearer or further it is all but the same.
    if (!changed && Math.abs(this.distance - this.culledAt) < this.culledAt * 0.01) return
    this.culledAt = this.distance
    const smallest = this.distance * MIN_SIZE
    const shadows = this.distance < SHADOWS_WITHIN
    if (this.boxes) {
      const n = countAbove(this.boxSizes, smallest)
      this.boxes.geometry.instanceCount = n
      this.boxes.visible = n > 0 || !this.boxes.frustumCulled
      this.boxes.castShadow = shadows
    }
    if (this.outlines) {
      const n = countAbove(this.outlineSizes, smallest)
      const { walls, roofs } = this.outlines
      walls.geometry.instanceCount = n ? this.wallEnds[n - 1] : 0
      roofs.geometry.setDrawRange(0, n ? this.roofEnds[n - 1] : 0)
      // Those still to be handed over are drawn even when there are none to see.
      for (const it of [walls, roofs]) it.visible = n > 0 || !it.frustumCulled
      walls.castShadow = roofs.castShadow = shadows
    }
  }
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

export class City extends Survey<Tile> {
  group = new THREE.Group()
  tiles: Tile[] = []
  loaded = 0
  failed: Error | null = null
  /** Sends a picture to the graphics card. Otherwise that waits until its tile is seen, and the canvas is kept till then. */
  upload: ((texture: THREE.Texture) => void) | null = null
  /** Packs the pictures of distant tiles, where the graphics card can read them. */
  packer: Crew | null = null
  onTile: ((tile: Tile, map: ArrayBuffer) => void) | null = null
  private packing = 0
  private anisotropy: number
  private inFlight = 0

  constructor(world: World, anisotropy: number) {
    super(world, (ix, iz) => new Tile(world, ix, iz))
    this.anisotropy = anisotropy
    this.tiles = [...this.all]
    for (const tile of this.tiles) {
      tile.buildTerrain(TERRAIN.length - 1)
      this.group.add(tile.group)
      for (const event of ['childadded', 'childremoved'] as const) tile.group.addEventListener(event, () => { changed = true })
    }
    // Tiles never move, so there is only something to work out when they have something new on them.
    let changed = true
    const place = this.group.updateMatrixWorld.bind(this.group)
    this.group.updateMatrixWorld = () => {
      if (changed) place(true)
      changed = false
    }
  }

  /** Bring tiles to the right detail, nearest first, spending at most `budget` ms. Returns true when all are done. */
  update(camera: THREE.Vector3, budget: number): boolean {
    const start = performance.now()
    for (const tile of this.tiles) tile.measure(camera)
    this.tiles.sort((a, b) => a.distance - b.distance)
    let settled = true
    const packs = this.packer && !this.packer.failed
    let sorted = 0
    for (const tile of this.tiles) {
      if (!tile.data) {
        settled = false
        if (!tile.loading && this.inFlight < 8 && !this.failed) this.fetch(tile)
      }
      tile.cull(false)
      if (tile.sorted && ++sorted > SORTED) tile.forget()
      if (tile.outlines && tile.distance > OUTLINES_WITHIN * 1.15) tile.dropOutlines()
      const work: (() => void)[] = []
      const terrain = levelFor(TERRAIN, tile.distance, tile.terrainLevel)
      if (terrain !== tile.terrainLevel) work.push(() => tile.buildTerrain(terrain))
      if (tile.data) {
        const paint = levelFor(PAINT, tile.distance, tile.paintLevel)
        // The first picture, or a finer one, is drawn here and now. To replace one that is as fine or finer, a packed one can take its time.
        if (packs && tile.paintLevel >= 0 && paint >= tile.paintLevel) {
          if (paint !== tile.paintLevel || !tile.packed) this.pack(tile, paint)
        } else if (paint !== tile.paintLevel) {
          work.push(() => timed(`paint ${PAINT[paint].pixels}`, () => {
            tile.paint(paint, this.anisotropy)
            this.upload?.(tile.terrain.material.map!)
          }))
        }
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

  /** Have the worker make the picture of a tile, unless it is already busy enough. */
  private async pack(tile: Tile, level: number) {
    if (tile.packing >= 0 || this.packing >= PACKING) return
    tile.packing = level
    this.packing++
    try {
      const bytes = await this.packer!.ask({ type: 'picture', tile: tile.index, level })
      // It may have come close in the meantime, and been drawn finer.
      if (levelFor(PAINT, tile.distance, level) !== level) return
      tile.unpack(bytes, level, this.anisotropy)
      this.upload?.(tile.terrain.material.map!)
    } catch {
      // The worker has failed and said so. Pictures are drawn here from now on.
    } finally {
      tile.packing = -1
      this.packing--
    }
  }

  private async fetch(tile: Tile) {
    tile.loading = true
    this.inFlight++
    try {
      const map = await fetchBuffer(tile.file)
      this.onTile?.(tile, map)
      tile.read(map)
      this.loaded++
    } catch (error) {
      this.failed = error as Error
    } finally {
      tile.loading = false
      this.inFlight--
    }
  }
}
