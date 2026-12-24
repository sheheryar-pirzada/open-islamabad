/** The picture of the ground on each tile, for seeing it from further off than detail.ts reaches. */
import { FAR_GRAVEL, FAR_PAVING, FAR_VERGE, roadside } from './ground.ts'
import { WATER, type Area, type Parcel } from './survey.ts'

/** Ground picture sizes, in pixels per tile side. */
export const PAINT = [
  { pixels: 2048, within: 1200 },
  { pixels: 1024, within: 3500 },
  { pixels: 512, within: 9000 },
  { pixels: 256, within: Infinity },
]

export const LINE_COLOURS = ['#6c6860', '#726e65', '#78746b', '#a39e92', '#57504a', '#5d7f8e']
export const AREA_COLOURS = ['#979a80', '#9b9a96', '#97938d', '#818d60', '#6f8450', '#617549', '#b9b09a', '#839a6b', '#5d7f8e']

/** Draw roads, parks, water and building plots, over a square of `size` pixels for `tile` metres. */
export function paintGround(g: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, parcel: Parcel, tile: number, level: number, size: number) {
  const data = parcel.data!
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
        const hilly = parcel.hilly(line)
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
  g.fillStyle = AREA_COLOURS[4]
  for (const [x, z, r] of parcel.islands()) {
    g.beginPath()
    g.arc((x - parcel.x) * 10, (z - parcel.z) * 10, r * 10, 0, Math.PI * 2)
    g.fill()
  }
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
}
