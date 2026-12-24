/** The graphics on the motorbikes: slashes along the tank and side covers, and the plate behind. They go over the paint. */
import * as THREE from 'three'
import type { Onto } from './shaping.ts'

const [WIDE, TALL] = [1024, 512]
/** Each part of the picture, in pixels, with the part of the motorbike's side it covers: z of its left and right, and its bottom and top. */
const SIDE = { box: [0, 0, 1024, 384], z: [0.5, -0.36], y: [0.44, 0.83] } as const
const PLATE = { box: [0, 392, 192, 116], x: [-0.075, 0.075], y: [0.44, 0.535] } as const

const across = ([x, , w]: readonly number[], t: number) => (x + w * t) / WIDE
const up = ([, y, , h]: readonly number[], t: number) => 1 - (y + h * (1 - t)) / TALL
const part = ([from, to]: readonly number[], at: number) => Math.min(Math.max((at - from) / (to - from), 0.002), 0.998)

/** For the tank and covers, as seen from the right. The left is the same, as in a mirror. */
export const LIVERY: Onto = (_, y, z) => [across(SIDE.box, part(SIDE.z, z)), up(SIDE.box, part(SIDE.y, y))]
export const NUMBER: Onto = (x, y) => [across(PLATE.box, part(PLATE.x, x)), up(PLATE.box, part(PLATE.y, y))]
const SIZE = { box: [208, 392, 160, 88] } as const
/** The size of the engine, by how far across and up it is, as nobody wants to read it in a mirror. */
export const seventy = (t: number, u: number): [number, number] => [across(SIZE.box, t), up(SIZE.box, u)]
/** Where nothing covers the paint. */
export const CLEAR: [number, number] = [1000 / WIDE, 1 - 480 / TALL]

let sheet: THREE.Texture | null = null
/** The pictures, which every motorbike shares. */
export const livery = () => sheet ??= paintMotorbikes()

function paintMotorbikes(): THREE.Texture {
  const canvas = document.createElement('canvas')
  ;[canvas.width, canvas.height] = [WIDE, TALL]
  const g = canvas.getContext('2d')!
  const [[x0, y0, w, h], [z0, z1], [low, high]] = [SIDE.box, SIDE.z, SIDE.y]
  const at = ([z, y]: number[]): [number, number] => [x0 + (w * (z - z0)) / (z1 - z0), y0 + (h * (high - y)) / (high - low)]
  const patch = (points: number[][], colour: string | CanvasGradient, line = 0) => {
    g.beginPath()
    for (const p of points) g.lineTo(...at(p))
    g.closePath()
    g.fillStyle = colour
    g.fill()
    if (!line) return
    g.lineJoin = 'miter'
    g.lineWidth = line
    g.strokeStyle = '#0c0d10'
    g.stroke()
  }
  const fade = (from: number, to: number, ...colours: string[]) => {
    const run = g.createLinearGradient(at([from, 0])[0], 0, at([to, 0])[0], 0)
    colours.forEach((colour, i) => run.addColorStop(i / (colours.length - 1), colour))
    return run
  }
  const sea = fade(0.12, -0.3, '#0fa8b4', '#33d3d0', '#bdf3ee')
  const sun = fade(0.14, -0.3, '#ff9d1c', '#ffc62e', '#ffe989')

  // Along the tank: a dark ground, a long arrow, a hook that turns back over it, and a line below.
  patch([[0.15, 0.632], [0.075, 0.728], [-0.03, 0.745], [-0.21, 0.768], [-0.29, 0.735], [-0.225, 0.645], [-0.12, 0.632]], 'rgba(10,12,16,0.82)')
  patch([[0.146, 0.637], [0.08, 0.712], [-0.03, 0.741], [-0.15, 0.752], [-0.085, 0.718], [-0.205, 0.712], [-0.165, 0.66], [-0.05, 0.645]], sea, 3)
  patch([[0.125, 0.637], [0.066, 0.697], [0.012, 0.706], [0.05, 0.66], [-0.03, 0.65], [-0.09, 0.636]], sun, 3)
  patch([[-0.105, 0.752], [-0.205, 0.763], [-0.282, 0.735], [-0.222, 0.655], [-0.09, 0.64], [-0.2, 0.675], [-0.238, 0.727], [-0.18, 0.737]], sun, 3)
  patch([[-0.2, 0.757], [-0.268, 0.735], [-0.215, 0.668], [-0.13, 0.65], [-0.205, 0.685], [-0.246, 0.733]], sea)
  patch([[0.13, 0.627], [-0.24, 0.62], [-0.225, 0.626], [0.12, 0.634]], '#f4f6f7')

  // The side covers.
  patch([[0.425, 0.608], [0.03, 0.611], [0.075, 0.528], [0.17, 0.57], [0.3, 0.562]], 'rgba(10,12,16,0.82)')
  patch([[0.2, 0.606], [0.032, 0.608], [0.06, 0.585], [0.13, 0.578]], sun, 2.5)
  patch([[0.36, 0.565], [0.17, 0.57], [0.055, 0.578], [0.09, 0.558], [0.06, 0.538], [0.18, 0.547], [0.28, 0.552]], sea, 2.5)
  g.save()
  g.translate(SIZE.box[0] + SIZE.box[2] / 2, SIZE.box[1] + SIZE.box[3] / 2)
  g.transform(1, 0, -0.25, 1, 0, 0)
  g.font = '900 84px "Arial Black", Arial, sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillStyle = '#ffffff'
  g.fillText('70', 0, 4)
  g.restore()

  // The plate, with a number that nobody has.
  const [px, py, pw, ph] = PLATE.box
  g.fillStyle = '#e9e7dd'
  g.fillRect(px, py, pw, ph)
  g.strokeStyle = '#16171a'
  g.lineWidth = 5
  g.strokeRect(px + 6, py + 6, pw - 12, ph - 12)
  g.fillStyle = '#16171a'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = 'bold 38px Arial, sans-serif'
  g.fillText('TKR', px + pw / 2, py + ph * 0.32)
  g.font = 'bold 50px Arial, sans-serif'
  g.fillText('0070', px + pw / 2, py + ph * 0.69)

  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.premultiplyAlpha = true
  map.anisotropy = 8
  map.channel = 1
  return map
}
