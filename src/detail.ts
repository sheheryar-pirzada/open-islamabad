/**
 * Sharp ground close to the player. The picture on each tile is about a metre
 * per pixel, which is fine from the air but a blur at walking height. This draws
 * a finer square around the player, a little at a time so no frame is held up.
 */
import * as THREE from 'three'
import { AREA_COLOURS, LINE_COLOURS, type City, type Tile } from './tiles.ts'

const SIZE = 420 // metres
const MOVE = 70 // redraw when the player is this far from the centre
const CEILING = 450 // no use above this height
const LANE = 3.5

/** Shared by every terrain material. */
export const detailUniforms = {
  detailMap: { value: null as THREE.Texture | null },
  detailCentre: { value: new THREE.Vector2() },
  detailOn: { value: 0 },
}

export const GROUND_PARS = `varying vec2 groundAt;
  uniform sampler2D detailMap; uniform vec2 detailCentre; uniform float detailOn;
  float grainHash( vec2 p ) { p = fract( p * vec2( 0.1031, 0.1030 ) ); p += dot( p, p.yx + 33.33 ); return fract( ( p.x + p.y ) * p.x ); }
  float grain( vec2 p ) {
    vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
    return mix( mix( grainHash( i ), grainHash( i + vec2( 1, 0 ) ), f.x ),
      mix( grainHash( i + vec2( 0, 1 ) ), grainHash( i + vec2( 1, 1 ) ), f.x ), f.y ) - 0.5;
  }`

export const GROUND_FRAGMENT = `diffuseColor.rgb *= vColor.rgb;
  vec3 natural = diffuseColor.rgb;
  #ifdef USE_MAP
    vec4 paint = texture2D( map, vMapUv );
    diffuseColor.rgb = natural * ( 1.0 - paint.a ) + paint.rgb;
  #endif
  vec2 detailAt = ( groundAt - detailCentre ) / ${SIZE.toFixed(1)};
  vec4 fine = texture2D( detailMap, vec2( detailAt.x + 0.5, 0.5 - detailAt.y ) );
  float edge = max( abs( detailAt.x ), abs( detailAt.y ) );
  diffuseColor.rgb = mix( diffuseColor.rgb, natural * ( 1.0 - fine.a ) + fine.rgb,
    detailOn * ( 1.0 - smoothstep( 0.42, 0.49, edge ) ) );
  // Seen from afar, greenery breaks up into tree tops, where single trees are no longer drawn.
  float grainFar = length( vViewPosition );
  float leafy = smoothstep( 1.06, 1.3, diffuseColor.g / max( diffuseColor.r, 0.01 ) ) * smoothstep( 500.0, 2200.0, grainFar );
  float tops = grain( groundAt * 0.07 ) + 0.6 * grain( groundAt * 0.031 );
  diffuseColor.rgb *= 1.0 - leafy * ( 0.2 - 0.75 * tops * ( 1.0 - 0.6 * smoothstep( 5000.0, 14000.0, grainFar ) ) );
  // Fine unevenness, so that movement can be felt over plain ground.
  diffuseColor.rgb *= 1.0 + 0.16 * grain( groundAt * 2.3 ) * ( 1.0 - smoothstep( 15.0, 60.0, grainFar ) )
    + 0.12 * grain( groundAt * 0.35 ) * ( 1.0 - smoothstep( 80.0, 350.0, grainFar ) );`

interface Sheet { canvas: HTMLCanvasElement; texture: THREE.CanvasTexture }

export class Detail {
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
      texture.colorSpace = THREE.SRGBColorSpace
      texture.premultiplyAlpha = true
      texture.anisotropy = anisotropy
      return { canvas, texture }
    })
    detailUniforms.detailMap.value = this.sheets[0].texture
  }

  /** `ahead` is where the player will be shortly, so the sharp area leads them. */
  update(ahead: THREE.Vector3, altitude: number, dt: number, budget: number) {
    const { detailOn } = detailUniforms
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
      detailUniforms.detailMap.value = this.sheets[sheet].texture
      detailUniforms.detailCentre.value.copy(centre)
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
    this.job = { steps: draw(this.sheets[sheet].canvas, centre, tiles, this.city.tileSize), sheet, centre }
  }
}

function* draw(canvas: HTMLCanvasElement, centre: THREE.Vector2, tiles: Set<Tile>, tileSize: number): Generator<void> {
  const g = canvas.getContext('2d')!
  const size = canvas.width
  const scale = size / (SIZE * 10) // map coordinates are decimetres
  g.setTransform(1, 0, 0, 1, 0, 0)
  g.clearRect(0, 0, size, size)
  g.lineCap = g.lineJoin = 'round'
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
    for (const { kind, rings } of areas) {
      if (!near(rings[0])) continue
      g.beginPath()
      for (const ring of rings) {
        trace(g, ring)
        g.closePath()
      }
      g.fillStyle = AREA_COLOURS[kind]
      g.globalAlpha = kind === 0 ? 0.6 : 1
      g.fill('evenodd')
      yield
    }
    g.globalAlpha = 1
    const visible = []
    for (let i = 0; i < lines.length; i++) {
      if (near(lines[i].points)) visible.push(lines[i])
      if (i % 200 === 0) yield
    }
    const stroke = (points: Int16Array, colour: string, width: number, offset = 0) => {
      g.beginPath()
      trace(g, points, offset)
      g.strokeStyle = colour
      g.lineWidth = width
      g.stroke()
    }
    // All the kerbs first, so they never cut across a junction.
    for (const [i, { kind, width, points }] of visible.entries()) {
      if (kind < 3) stroke(points, '#b3afa2', width * 10 + (kind < 2 ? 9 : 6))
      if (i % 20 === 0) yield
    }
    for (const [i, { kind, width, points }] of visible.entries()) {
      stroke(points, LINE_COLOURS[kind], width * 10)
      if (i % 20 === 0) yield
    }
    g.lineCap = 'butt'
    g.setLineDash([30, 60])
    for (const { kind, width, points } of visible) {
      if (kind > 1) continue
      const lanes = Math.round(width / LANE)
      for (let n = 1; n < lanes; n++) stroke(points, '#b9b8b0', 1.8, (n / lanes - 0.5) * width * 10)
      yield
    }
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
