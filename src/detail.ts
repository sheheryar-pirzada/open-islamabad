/**
 * Sharp ground close to the player. The picture on each tile is about a metre
 * per pixel, which is fine from the air but a blur at walking height. This draws
 * a finer plan around the player, a little at a time so no frame is held up. It says
 * what each surface is, and the shader in ground.ts gives them their texture.
 */
import * as THREE from 'three'
import type { Dressing } from './dressing.ts'
import { REFLECT_PARS } from './daylight.ts'
import { areaSurface, groundUniforms, kerbed, prepareGround, roadside, SURFACE, SURFACE_PARS, WILD, type Patch } from './ground.ts'
import { CELL, type Cell, type City, type Tile } from './tiles.ts'

const SIZE = 420 // metres
const MOVE = 70 // redraw when the player is this far from the centre
const CEILING = 450 // no use above this height
const LANE = 3.5
const VERGE = 0.68 // thickness of the grass
const APRON = 7 // decimetres of paving round a building
const WATER = 8 // the kind of area

export const GROUND_PARS = `varying vec2 groundAt; varying float groundY;
  uniform float wet, seconds; uniform vec2 breeze; ${REFLECT_PARS}
  ${SURFACE_PARS}
  float grainHash( vec2 p ) { p = fract( p * vec2( 0.1031, 0.1030 ) ); p += dot( p, p.yx + 33.33 ); return fract( ( p.x + p.y ) * p.x ); }
  float grain( vec2 p ) {
    vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
    return mix( mix( grainHash( i ), grainHash( i + vec2( 1, 0 ) ), f.x ),
      mix( grainHash( i + vec2( 0, 1 ) ), grainHash( i + vec2( 1, 1 ) ), f.x ), f.y ) - 0.5;
  }`

export const GROUND_FRAGMENT = `diffuseColor.rgb *= vColor.rgb;
  vec3 natural = diffuseColor.rgb;
  float grainFar = length( vViewPosition );
  // Open ground is a patchwork of soil and dry grass, the same one that is drawn close up.
  vec2 broad = vec2( texture2D( groundNoise, patchAt( groundAt ) ).r, texture2D( groundNoise, clumpAt( groundAt ) ).r );
  float scrub = growth( 0.3, broad.x + 0.5 * grain( groundAt * 0.006 ), broad.y );
  float hillGreen = smoothstep( 1.0, 1.35, natural.g / max( natural.r, 0.01 ) );
  diffuseColor.rgb = mix( natural * ( 0.86 + 0.28 * broad.x ), turf( 0.3, broad.x, broad.y ) * 0.95, 0.75 * scrub * ( 1.0 - hillGreen ) );
  // Undergrowth on the hills: dark thickets, and paler grass between them.
  float thicket = smoothstep( -0.12, 0.22, grain( groundAt * 0.055 ) + 0.5 * grain( groundAt * 0.19 ) + 0.3 * ( broad.x - 0.5 ) );
  // Limestone shows through where the hills are steep, in rough beds.
  vec3 upward = inverseTransformDirection( normalize( vNormal ), viewMatrix );
  float outcrop = grain( groundAt * 0.045 ) + 0.6 * grain( groundAt * 0.16 ) + 0.35 * grain( vec2( groundY * 0.55, ( groundAt.x + groundAt.y ) * 0.02 ) );
  float rocky = hillGreen * smoothstep( 0.05, 0.3, outcrop + ( 0.83 - upward.y ) * 2.4 );
  float bed = grain( vec2( groundY * 1.3 + 2.0 * grain( groundAt * 0.1 ), 3.7 ) );
  vec3 stone = vec3( 0.27, 0.265, 0.225 ) * ( 0.8 + 0.5 * bed + 0.5 * grain( groundAt * 0.9 ) );
  #ifdef USE_MAP
    vec4 paint = texture2D( map, vMapUv );
    diffuseColor.rgb = diffuseColor.rgb * ( 1.0 - paint.a ) + paint.rgb;
    // Water and tarmac are known by their colour out here.
    float solid2 = step( 0.6, paint.a );
    watery = solid2 * ( 1.0 - smoothstep( 0.03, 0.07, distance( paint.rgb, vec3( 0.1095, 0.2122, 0.2705 ) ) ) );
    slick = solid2 * ( 1.0 - smoothstep( 0.02, 0.05, distance( paint.rgb, vec3( 0.085, 0.09, 0.097 ) ) ) );
    float planted = smoothstep( 1.02, 1.15, paint.g / max( paint.r, 0.01 ) ) * ( 1.0 - watery );
    float wild = mix( 1.0, planted, paint.a );
    rocky *= wild; hillGreen *= wild;
  #endif
  vec2 detailAt = planAt( groundAt );
  float edge = max( abs( detailAt.x - 0.5 ), abs( detailAt.y - 0.5 ) );
  float close = detailOn * ( 1.0 - smoothstep( 0.42, 0.49, edge ) );
  float farWater = watery, farSlick = slick;
  vec3 plan = texture2D( detailMap, detailAt ).rgb;
  vec3 sharp = surface( groundAt, plan, natural );
  watery = mix( farWater, watery, close );
  slick = mix( farSlick, slick, close );
  relief *= close;
  rocky *= 1.0 - close * max( max( plan.g, plan.b ), watery ); // not on roads
  hillGreen *= 1.0 - close * max( max( plan.g, plan.b ), watery );
  diffuseColor.rgb = mix( diffuseColor.rgb, sharp, close );
  diffuseColor.rgb *= mix( vec3( 1.0 ), mix( vec3( 1.16, 1.08, 0.95 ), vec3( 0.5, 0.6, 0.5 ), thicket ), hillGreen * smoothstep( 15.0, 90.0, grainFar ) );
  diffuseColor.rgb = mix( diffuseColor.rgb, stone, rocky );
  relief += rocky * ( 0.5 * bed + 0.25 * grain( groundAt * 0.9 ) ) * ( 1.0 - smoothstep( 60.0, 400.0, grainFar ) );
  // Rain darkens everything, hard ground most.
  diffuseColor.rgb *= 1.0 - wet * ( 0.25 + 0.3 * slick ) * ( 1.0 - watery );
  // Seen from afar, greenery breaks up into tree tops, where single trees are no longer drawn.
  float leafy = smoothstep( 1.06, 1.3, diffuseColor.g / max( diffuseColor.r, 0.01 ) ) * smoothstep( 500.0, 2200.0, grainFar ) * ( 1.0 - rocky );
  float tops = grain( groundAt * 0.07 ) + 0.6 * grain( groundAt * 0.031 );
  diffuseColor.rgb *= 1.0 - leafy * ( 0.2 - 0.75 * tops * ( 1.0 - 0.6 * smoothstep( 5000.0, 14000.0, grainFar ) ) );
  relief += hillGreen * thicket * 0.8 * smoothstep( 40.0, 120.0, grainFar ) * ( 1.0 - smoothstep( 400.0, 1500.0, grainFar ) );
  relief += leafy * 6.0 * tops * ( 1.0 - smoothstep( 4000.0, 12000.0, grainFar ) );
  // Fine unevenness, so that movement can be felt over plain ground.
  diffuseColor.rgb *= 1.0 + ( 1.0 - close ) * ( 0.16 * grain( groundAt * 2.3 ) * ( 1.0 - smoothstep( 15.0, 60.0, grainFar ) )
    + 0.12 * grain( groundAt * 0.35 ) * ( 1.0 - smoothstep( 80.0, 350.0, grainFar ) ) );`

interface Sheet { canvas: HTMLCanvasElement; texture: THREE.CanvasTexture }

export class Detail {
  dressing: Dressing | null = null
  private city: City
  private sheets: Sheet[]
  private shown = -1
  private centre = new THREE.Vector2(Infinity, Infinity)
  private job: { steps: Generator<void>; sheet: number; centre: THREE.Vector2 } | null = null

  constructor(city: City, anisotropy: number) {
    this.city = city
    const pixels = matchMedia('(pointer: coarse)').matches ? 1024 : 2048
    this.sheets = [0, 1].map(() => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = pixels
      const texture = new THREE.CanvasTexture(canvas)
      texture.anisotropy = anisotropy
      return { canvas, texture }
    })
    groundUniforms.detailMap.value = this.sheets[0].texture
    groundUniforms.detailSize.value = SIZE
    groundUniforms.detailTexel.value = SIZE / pixels
    prepareGround(anisotropy)
  }

  /** `ahead` is where the player will be shortly, so the sharp area leads them. */
  update(ahead: THREE.Vector3, altitude: number, dt: number, budget: number) {
    const { detailOn } = groundUniforms
    const wanted = altitude < CEILING && this.shown >= 0
    detailOn.value = THREE.MathUtils.clamp(detailOn.value + (wanted ? dt : -dt) * 3, 0, 1)
    if (altitude > CEILING) return
    const away = Math.max(Math.abs(ahead.x - this.centre.x), Math.abs(ahead.z - this.centre.y))
    if (!this.job && away > MOVE) this.begin(ahead)
    if (!this.job) return
    const start = performance.now()
    while (performance.now() - start < budget) {
      if (!this.job.steps.next().done) continue
      const { sheet, centre } = this.job
      this.job = null
      this.sheets[sheet].texture.needsUpdate = true
      groundUniforms.detailMap.value = this.sheets[sheet].texture
      groundUniforms.detailCentre.value.copy(centre)
      if (away > SIZE) detailOn.value = 0 // a jump, so fade in
      this.shown = sheet
      this.centre.copy(centre)
      return
    }
  }

  private begin(at: THREE.Vector3) {
    const tiles = new Set<Tile>()
    for (const dx of [-0.5, 0.5]) {
      for (const dz of [-0.5, 0.5]) {
        const tile = this.city.tileAt(at.x + dx * SIZE, at.z + dz * SIZE)
        if (tile && !tile.data) return // wait until it has loaded
        if (tile) tiles.add(tile)
      }
    }
    const sheet = this.shown === 0 ? 1 : 0
    const centre = new THREE.Vector2(at.x, at.z)
    this.job = { steps: draw(this.sheets[sheet].canvas, centre, tiles, this.city.tileSize, this.cells(at)), sheet, centre }
  }

  /** Every cell that shows on a sheet, with the drives and lawns in it. */
  private *cells(at: THREE.Vector3): Generator<Plan> {
    const rings = Math.ceil(SIZE / 2 / CELL)
    for (let v = -rings; v <= rings; v++) {
      for (let u = -rings; u <= rings; u++) {
        const [x, z] = [at.x + u * CELL, at.z + v * CELL]
        const cell = this.city.cellAt(x, z)
        if (cell) yield { cell, patches: this.dressing?.patches(x, z) ?? [] }
      }
    }
  }
}

interface Plan { cell: Cell; patches: Patch[] }

function* draw(canvas: HTMLCanvasElement, centre: THREE.Vector2, tiles: Set<Tile>, tileSize: number, cells: Generator<Plan>): Generator<void> {
  const g = canvas.getContext('2d')!
  const size = canvas.width
  const scale = size / (SIZE * 10) // map coordinates are decimetres
  g.setTransform(1, 0, 0, 1, 0, 0)
  g.fillStyle = SURFACE.grass(WILD)
  g.fillRect(0, 0, size, size)
  g.lineCap = g.lineJoin = 'round'
  const plans: Plan[] = []
  for (const plan of cells) {
    plans.push(plan)
    yield
  }
  for (const tile of tiles) {
    const { areas, lines } = tile.data!
    const [ox, oz] = [(tile.x - centre.x) * 10, (tile.z - centre.y) * 10]
    const reach = SIZE * 5 + 150
    const near = (p: Int16Array) => {
      let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity]
      for (let i = 0; i < p.length; i += 2) {
        x0 = Math.min(x0, p[i])
        x1 = Math.max(x1, p[i])
        z0 = Math.min(z0, p[i + 1])
        z1 = Math.max(z1, p[i + 1])
      }
      return x0 + ox < reach && x1 + ox > -reach && z0 + oz < reach && z1 + oz > -reach
    }
    // Neighbouring tiles overlap slightly, so each keeps to its own square.
    const half = tileSize * 5
    g.setTransform(scale, 0, 0, scale, size / 2 + ox * scale, size / 2 + oz * scale)
    g.save()
    g.beginPath()
    g.rect(-half, -half, half * 2, half * 2)
    g.clip()
    const visible: typeof lines = []
    for (let i = 0; i < lines.length; i++) {
      if (!lines[i].under && !lines[i].raised && near(lines[i].points)) visible.push(lines[i])
      if (i % 200 === 0) yield
    }
    const cut = new Set(visible.filter((line) => line.cut).map((line) => line.points))
    const stroke = (points: Int16Array, surface: string, width: number, offset = 0) => {
      g.lineCap = offset || cut.has(points) ? 'butt' : 'round'
      g.beginPath()
      trace(g, points, offset)
      g.strokeStyle = surface
      g.lineWidth = width
      g.stroke()
    }
    const gravel = (points: Int16Array, width: number) => {
      stroke(points, SURFACE.soil, width + 8)
      stroke(points, SURFACE.gravel, width)
    }
    const fill = function* (kinds: (kind: number) => boolean) {
      for (const { kind, rings } of areas) {
        if (!kinds(kind) || !near(rings[0])) continue
        g.beginPath()
        for (const ring of rings) {
          trace(g, ring)
          g.closePath()
        }
        g.fillStyle = areaSurface(kind)
        g.fill('evenodd')
        yield
      }
    }
    // One layer of strips at a time, so that a verge is never cut by the next road's footpath.
    const border = function* (early: boolean) {
      for (const layer of [0, 1]) {
        for (const [i, line] of visible.entries()) {
          const { kind, width, points } = line
          const hilly = tile.hilly(line)
          const strip = early === (kind === 2 && !hilly) && roadside(kind, width, hilly)[layer]
          if (strip) {
            const reach = (width + strip.out * 2) * 10
            if (strip.surface === 'gravel') gravel(points, reach)
            else stroke(points, strip.surface === 'paving' ? SURFACE.paving : SURFACE.grass(VERGE), reach)
          }
          if (i % 20 === 0) yield
        }
      }
    }
    // Markets are paved up to the street, but keep their distance from main roads.
    yield* fill((kind) => kind === 0)
    yield* border(true)
    yield* fill((kind) => kind > 0 && kind < WATER)
    yield* border(false)
    yield* fill((kind) => kind === WATER)
    // Front lawns, drives, and the paved edge round each building.
    for (const { cell, patches } of plans) {
      if (cell.tile !== tile) continue
      const { boxes, outlines } = tile.data!
      const block = (x: number, z: number, w: number, d: number, angle: number) => {
        const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
        g.save()
        g.transform(cos, -sin, sin, cos, x, z)
        g.fillRect(-w / 2, -d / 2, w, d)
        g.restore()
      }
      for (const { x, z, w, d, angle, surface } of patches) {
        g.fillStyle = surface
        block((x - tile.x) * 10, (z - tile.z) * 10, w * 10, d * 10, angle)
      }
      g.fillStyle = SURFACE.paving
      for (const i of cell.boxes) {
        const [x, z, w, d, angle] = boxes.subarray(i * 6, i * 6 + 5)
        block(x, z, w + APRON * 2, d + APRON * 2, angle / 10000)
      }
      for (const o of cell.outlines) {
        g.beginPath()
        trace(g, outlines[o].points)
        g.closePath()
        g.fill()
        g.strokeStyle = SURFACE.paving
        g.lineWidth = APRON * 2
        g.stroke()
      }
      yield
    }
    // Streams, railways and paths, then all the kerbs, so they never cut across a junction.
    for (const [i, line] of visible.entries()) {
      const { kind, width, points } = line
      const worn = width === 3 || width === 1.5
      if (kind === 5) stroke(points, SURFACE.water, width * 10)
      else if (kind === 4) stroke(points, SURFACE.soil, width * 10)
      // Tracks and hill paths are worn earth. Footways are paved.
      else if (kind === 3 && worn && tile.hilly(line)) gravel(points, width * 10)
      else if (kind === 3) stroke(points, worn ? SURFACE.soil : SURFACE.paving, width * 10)
      if (i % 20 === 0) yield
    }
    for (const [i, line] of visible.entries()) {
      const { kind, width, points } = line
      if (kerbed(kind, width, tile.hilly(line))) stroke(points, SURFACE.paving, width * 10 + 4)
      if (i % 20 === 0) yield
    }
    for (const [i, { kind, width, points }] of visible.entries()) {
      // Its edge is hidden under the raised kerb.
      if (kind < 3) stroke(points, SURFACE.asphalt, width * 10 + 2)
      if (i % 20 === 0) yield
    }
    g.setLineDash([30, 60])
    for (const { kind, width, points } of visible) {
      if (kind > 1) continue
      const lanes = Math.round(width / LANE)
      for (let n = 1; n < lanes; n++) stroke(points, SURFACE.marking, 3, (n / lanes - 0.5) * width * 10)
      yield
    }
    g.setLineDash([])
    g.lineCap = 'round'
    g.restore()
  }
}

/** Follow a line, or a parallel one `offset` to its side. */
function trace(g: CanvasRenderingContext2D, p: Int16Array, offset = 0) {
  for (let i = 0; i < p.length; i += 2) {
    const a = Math.max(i - 2, 0)
    const b = Math.min(i + 2, p.length - 2)
    const [dx, dz] = [p[b] - p[a], p[b + 1] - p[a + 1]]
    const k = offset / (Math.hypot(dx, dz) || 1)
    if (i === 0) g.moveTo(p[i] - dz * k, p[i + 1] + dx * k)
    else g.lineTo(p[i] - dz * k, p[i + 1] + dx * k)
  }
}
