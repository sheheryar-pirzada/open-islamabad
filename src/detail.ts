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
import { CROSSED_FROM } from './planting.ts'
import type { Signals, Standing, Zebra } from './signals.ts'
import { BUSWAY } from './survey.ts'
import { CELL, type Cell, type City, type Tile } from './tiles.ts'

const SIZE = 420 // metres
const MOVE = 70 // redraw when the player is this far from the centre
const CEILING = 450 // no use above this height
const LANE = 3.5
const DASH = [30, 40] // decimetres of paint, and then of road, between lanes
const EDGE = 4.5 // decimetres from the edge of a main road to the middle of the line along it
const LINE = 3 // decimetres across. Any thinner and it breaks up, as the plan has only one pixel in two decimetres.
/** Zebra crossings, in decimetres: how long and wide each bar is, the gap between them, and how far they lie beyond the line where cars stop. */
const ZEBRA = { long: 30, bar: 5, gap: 6, beyond: 14 }
const LAWN = 0.95
const VERGE = 0.68 // thickness of the grass
const APRON = 7 // decimetres of paving round a building
const WATER = 8 // the kind of area

export const GROUND_PARS = `varying vec2 groundAt; varying float groundY;
  uniform float wet, pour, seconds; uniform vec2 breeze; ${REFLECT_PARS}
  ${SURFACE_PARS}
  float grainHash( vec2 p ) { p = fract( p * vec2( 0.1031, 0.1030 ) ); p += dot( p, p.yx + 33.33 ); return fract( ( p.x + p.y ) * p.x ); }
  float grain( vec2 p ) {
    vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
    return mix( mix( grainHash( i ), grainHash( i + vec2( 1, 0 ) ), f.x ),
      mix( grainHash( i + vec2( 0, 1 ) ), grainHash( i + vec2( 1, 1 ) ), f.x ), f.y ) - 0.5;
  }
  // Rounded crowns packed side by side: how high the nearest one is here, from 0 in the gaps to 1, and a number of its own.
  vec2 crowns( vec2 p ) {
    vec2 i = floor( p ), f = p - i; vec2 best = vec2( 9.0, 0.0 );
    for ( int y = -1; y <= 1; y ++ ) for ( int x = -1; x <= 1; x ++ ) {
      vec2 o = vec2( x, y ), id = i + o; float one = grainHash( id ), two = grainHash( id + 57.3 );
      vec2 to = o + 0.15 + 0.7 * vec2( one, two ) - f;
      float d = dot( to, to ) * ( 0.8 + 0.6 * two );
      if ( d < best.x ) best = vec2( d, fract( one * 7.0 + two * 3.0 ) );
    }
    return vec2( clamp( 1.0 - 1.5 * best.x, 0.0, 1.0 ), best.y );
  }
  // How a ring spreading on water leans here. One drop lands in each square, again and again, each time in a new place.
  vec2 ringed( vec2 p, float late ) {
    vec2 id = floor( p ); float turn = seconds * 1.4 + late + grainHash( id ) * 7.0, age = fract( turn );
    id += floor( turn ) * 13.0;
    vec2 to = p - floor( p ) - 0.3 - 0.4 * vec2( grainHash( id ), grainHash( id + 31.7 ) );
    float d = length( to ), x = ( d - 0.3 * age ) * 42.0;
    return to / max( d, 0.01 ) * sin( x ) * exp( - x * x * 0.12 ) * ( 1.0 - age ) * 0.5;
  }`

export const GROUND_FRAGMENT = `diffuseColor.rgb *= vColor.rgb;
  vec3 natural = diffuseColor.rgb;
  float grainFar = length( vViewPosition );
  // Open ground is a patchwork of soil and dry grass, the same one that is drawn close up.
  vec2 broad = vec2( texture2D( groundNoise, patchAt( groundAt ) ).r, texture2D( groundNoise, clumpAt( groundAt ) ).r );
  float scrub = growth( 0.3, broad.x + 0.5 * grain( groundAt * 0.006 ), broad.y );
  float hillGreen = smoothstep( 1.0, 1.35, natural.g / max( natural.r, 0.01 ) );
  diffuseColor.rgb = mix( natural * ( 0.86 + 0.28 * broad.x ), turf( 0.3, broad.x, broad.y ) * 0.95, 0.75 * scrub * ( 1.0 - hillGreen ) );
  // Limestone shows through where the hills are steep, in rough beds.
  vec3 upward = inverseTransformDirection( normalize( vNormal ), viewMatrix );
  float outcrop = grain( groundAt * 0.045 ) + 0.6 * grain( groundAt * 0.16 ) + 0.35 * grain( vec2( groundY * 0.55, ( groundAt.x + groundAt.y ) * 0.02 ) );
  float rocky = hillGreen * smoothstep( 0.3, 0.5, outcrop + ( 0.76 - upward.y ) * 2.4 );
  float bed = grain( vec2( groundY * 1.3 + 2.0 * grain( groundAt * 0.1 ), 3.7 ) );
  vec3 stone = vec3( 0.27, 0.265, 0.225 ) * ( 0.8 + 0.5 * bed + 0.5 * grain( groundAt * 0.9 ) );
  float wild = 1.0;
  #ifdef USE_MAP
    vec4 paint = texture2D( map, vMapUv );
    diffuseColor.rgb = diffuseColor.rgb * ( 1.0 - paint.a ) + paint.rgb;
    // Water and tarmac are known by their colour out here.
    float solid2 = step( 0.6, paint.a );
    watery = solid2 * ( 1.0 - smoothstep( 0.03, 0.07, distance( paint.rgb, vec3( 0.1095, 0.2122, 0.2705 ) ) ) );
    slick = solid2 * ( 1.0 - smoothstep( 0.02, 0.05, distance( paint.rgb, vec3( 0.085, 0.09, 0.097 ) ) ) );
    float planted = smoothstep( 1.02, 1.15, paint.g / max( paint.r, 0.01 ) ) * ( 1.0 - watery );
    wild = mix( 1.0, planted, paint.a );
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
  tilted *= close;
  proud = mix( 0.5, proud, close );
  wild = mix( wild, 1.0, close ); // the plan knows better
  rocky *= wild; hillGreen *= wild;
  rocky *= 1.0 - close * max( max( plan.g, plan.b ), watery ); // not on roads
  hillGreen *= 1.0 - close * max( max( plan.g, plan.b ), watery );
  diffuseColor.rgb = mix( diffuseColor.rgb, sharp, close );
  // The hills are covered in scrub. Near by it is modelled, by dressing.ts, and the ground beneath is in its shade.
  // Further off the ground itself takes on the look of it.
  float canopy = 0.0;
  if ( hillGreen > 0.01 ) {
    vec2 px2 = dFdx( groundAt ), py2 = dFdy( groundAt );
    float pixel2 = sqrt( abs( px2.x * py2.y - px2.y * py2.x ) ); // metres, the mean of both ways on a slope seen edge on
    // Each size of crown gives way to its average before it is too small to see.
    vec4 seen2 = 1.0 - smoothstep( vec4( 1.5, 3.5, 7.0, 18.0 ), vec4( 5.0, 13.0, 26.0, 60.0 ), vec4( pixel2 ) );
    vec2 bush = mix( vec2( 0.6, 0.5 ), crowns( groundAt / 5.2 ), seen2.x );
    vec2 tree = mix( vec2( 0.55, 0.5 ), crowns( mat2( 0.8, 0.6, -0.6, 0.8 ) * groundAt / 12.5 ), seen2.y );
    float clump = 0.55 * ( tree.x - 0.55 ) + 0.35 * ( tree.y - 0.5 ) + 0.9 * seen2.z * grain( groundAt * 0.037 + 5.0 );
    float stand = seen2.w * ( grain( groundAt * 0.021 ) + 0.5 * grain( groundAt * 0.0093 ) );
    vec3 leaves = mix( vec3( 0.082, 0.132, 0.036 ), vec3( 0.136, 0.18, 0.054 ), clamp( 0.5 + 0.8 * stand + 0.5 * ( bush.y - 0.5 ), 0.0, 1.0 ) );
    leaves *= ( 0.3 + 0.95 * bush.x ) * ( 0.85 + 0.3 * bush.y ) * clamp( 0.92 + 1.25 * clump + 0.45 * stand, 0.3, 1.6 );
    vec3 shaded = mix( diffuseColor.rgb * 0.72, vec3( 0.05, 0.072, 0.024 ), 0.42 );
    canopy = hillGreen * smoothstep( 140.0, 520.0, grainFar );
    diffuseColor.rgb = mix( diffuseColor.rgb, mix( shaded, leaves, canopy ), hillGreen );
    canopy *= 1.0 - rocky;
    relief += canopy * ( 1.8 * bush.x * seen2.x + 6.0 * clump );
  }
  diffuseColor.rgb = mix( diffuseColor.rgb, stone, rocky );
  tilted *= ( 1.0 - rocky ) * ( 1.0 - watery );
  relief += rocky * ( 0.5 * bed + 0.25 * grain( groundAt * 0.9 ) ) * ( 1.0 - smoothstep( 60.0, 400.0, grainFar ) );
  // Rain darkens everything, hard ground most.
  diffuseColor.rgb *= 1.0 - wet * ( 0.25 + 0.3 * slick ) * ( 1.0 - watery );
  // Seen from afar, greenery breaks up into tree tops, where single trees are no longer drawn.
  float leafy = smoothstep( 1.06, 1.3, diffuseColor.g / max( diffuseColor.r, 0.01 ) ) * smoothstep( 500.0, 2200.0, grainFar ) * ( 1.0 - rocky ) * ( 1.0 - canopy );
  float tops = grain( groundAt * 0.07 ) + 0.6 * grain( groundAt * 0.031 );
  diffuseColor.rgb *= 1.0 - leafy * ( 0.2 - 0.75 * tops * ( 1.0 - 0.6 * smoothstep( 5000.0, 14000.0, grainFar ) ) );
  relief += leafy * 6.0 * tops * ( 1.0 - smoothstep( 4000.0, 12000.0, grainFar ) );
  // Fine unevenness, so that movement can be felt over plain ground.
  diffuseColor.rgb *= 1.0 + ( 1.0 - close ) * ( 0.16 * grain( groundAt * 2.3 ) * ( 1.0 - smoothstep( 15.0, 60.0, grainFar ) )
    + 0.12 * grain( groundAt * 0.35 ) * ( 1.0 - smoothstep( 80.0, 350.0, grainFar ) ) );`

interface Sheet { canvas: HTMLCanvasElement; texture: THREE.CanvasTexture }

export class Detail {
  dressing: Dressing | null = null
  signals: Signals | null = null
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
    // Lawns and drives come from the worker. Ask for them all before giving up for now.
    let planned = true
    for (const [x, z] of around(at)) planned = (this.dressing?.planned(x, z) ?? true) && planned
    if (!planned) return
    const sheet = this.shown === 0 ? 1 : 0
    const centre = new THREE.Vector2(at.x, at.z)
    this.job = { steps: draw(this.sheets[sheet].canvas, centre, tiles, this.city.tileSize, this.cells(at),
      this.signals?.around(at.x, at.z, SIZE / 2 + 20) ?? [], this.signals?.zebras(at.x, at.z, SIZE / 2 + 20) ?? []), sheet, centre }
  }

  /** Every cell that shows on a sheet, with the drives and lawns in it. */
  private *cells(at: THREE.Vector3): Generator<Plan> {
    for (const [x, z] of around(at)) {
      const cell = this.city.cellAt(x, z)
      if (cell) yield { cell, patches: this.dressing?.patches(x, z) ?? [] }
    }
  }
}

/** A position in every cell that shows on a sheet. */
function around({ x, z }: { x: number; z: number }): [x: number, z: number][] {
  const rings = Math.ceil(SIZE / 2 / CELL)
  const steps = Array.from({ length: rings * 2 + 1 }, (_, i) => (i - rings) * CELL)
  return steps.flatMap((v) => steps.map((u): [number, number] => [x + u, z + v]))
}

interface Plan { cell: Cell; patches: Patch[] }

function* draw(canvas: HTMLCanvasElement, centre: THREE.Vector2, tiles: Set<Tile>, tileSize: number, cells: Generator<Plan>,
  stops: Standing[], zebras: Zebra[]): Generator<void> {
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
    // Gardens in the middle of roundabouts, with a paved edge and paths across the larger ones.
    for (const [x, z, r] of tile.islands()) {
      const disc = (radius: number, surface: string) => {
        g.beginPath()
        g.arc((x - tile.x) * 10, (z - tile.z) * 10, radius * 10, 0, Math.PI * 2)
        g.fillStyle = surface
        g.fill()
      }
      disc(r, SURFACE.paving)
      disc(r - 1.2, SURFACE.grass(LAWN))
      if (r < CROSSED_FROM) continue
      g.fillStyle = SURFACE.paving
      for (const turn of [Math.PI / 4, -Math.PI / 4]) {
        g.save()
        g.transform(Math.cos(turn), Math.sin(turn), -Math.sin(turn), Math.cos(turn), (x - tile.x) * 10, (z - tile.z) * 10)
        g.fillRect(-r * 10 + 5, -10, r * 20 - 10, 20)
        g.restore()
      }
      disc(r * 0.2, SURFACE.paving)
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
    // Lines along both edges of the main roads, and then the roads again without their edges,
    // which opens the lines wherever another road comes in.
    for (const line of visible) {
      const { kind, width, points } = line
      if (kind > 1 || width === BUSWAY || tile.hilly(line)) continue
      for (const side of [-1, 1]) stroke(points, SURFACE.edge, LINE, side * (width * 5 - EDGE))
      yield
    }
    for (const [i, { kind, width, points }] of visible.entries()) {
      if (kind < 3) stroke(points, SURFACE.asphalt, width * 10 - (kind < 2 ? EDGE * 2 + LINE : 0))
      if (i % 20 === 0) yield
    }
    g.setLineDash(DASH)
    for (const { kind, width, points } of visible) {
      if (kind > 1) continue
      const lanes = Math.round(width / LANE)
      for (let n = 1; n < lanes; n++) stroke(points, SURFACE.marking, LINE, (n / lanes - 0.5) * width * 10)
      yield
    }
    g.setLineDash([])
    // Where cars stop, and where people cross, over the lines between lanes. Along the road is +x, and its left is -y.
    const across = ({ x, z, ux, uz, width }: Zebra, paint: (half: number) => void) => {
      g.save()
      g.transform(ux, uz, -uz, ux, (x - tile.x) * 10, (z - tile.z) * 10)
      paint(width * 5 - EDGE - LINE)
      g.restore()
    }
    const bars = (from: number, half: number) => {
      const { long, bar, gap } = ZEBRA
      g.fillStyle = SURFACE.asphalt
      g.fillRect(from - 5, -half, long + 10, half * 2)
      g.fillStyle = SURFACE.marking
      const count = Math.floor((half * 2 + gap) / (bar + gap))
      const first = -(count * (bar + gap) - gap) / 2
      for (let k = 0; k < count; k++) g.fillRect(from, first + k * (bar + gap), long, bar)
    }
    for (const stop of stops) {
      across(stop, (half) => {
        bars(ZEBRA.beyond, half)
        g.fillRect(-2, -half, 5, stop.oneWay ? half * 2 : half - 1)
      })
    }
    for (const zebra of zebras) across(zebra, (half) => bars(-ZEBRA.long / 2, half))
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
