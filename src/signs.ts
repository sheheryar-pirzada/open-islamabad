/**
 * The boards beside main roads that name the sector an exit leads to: blue on white in a blue frame, in Urdu and
 * then English, hung from a tall post. Also the small plates on low posts: speed limits, give way and so on. Modelled
 * on those along 7th Avenue. Every one is drawn once on one picture, and an instance picks its own by its colour,
 * whose red says which it is.
 */
import * as THREE from 'three'
import { LAMPS } from './daylight.ts'
import { SECTOR } from './sectors.ts'
import type { MapInfo } from './world.ts'

/** In metres. `foot` is from the post to the near edge of the board, and `low` how high its bottom edge is. */
export const BOARD = { wide: 2.6, tall: 1.7, foot: 0.35, low: 5 }
const ACROSS = 8 // boards on each row of the picture
const [WIDE, TALL] = [256, 168] // pixels for each
const BLUE = '#1f5fae'
const RED = '#b3202c'
/** `side` is in metres, and `low` is how high the bottom edge is. */
export const PLATE = { side: 0.8, low: 2 }
/** The two limits are the ones cars are held to, on the largest roads and on others. */
export const PLATES = ['80', '60', 'merge', 'yield', 'parking']
const SHARP = 128 // pixels along each side of a plate
const LETTERS: Record<string, string> = { B: 'بی', C: 'سی', D: 'ڈی', E: 'ای', F: 'ایف', G: 'جی', H: 'ایچ', I: 'آئی' }

/** Every sector on the map, in an order that never changes. */
export function sectorNames({ sectors }: MapInfo): string[] {
  const names = sectors.map(([name]) => name.split('/')[0].replace(' ', '-')).filter((name) => SECTOR.test(name))
  return [...new Set(names)].sort()
}

/** The colour that has an instance show a board. */
export const boardColour = (index: number) => new THREE.Color(index / 256, 0, 0)

/** The board, facing +z, with the post at the origin and the board over the road, towards +x. */
export function makeBoard(): THREE.BufferGeometry {
  const { wide, tall, foot, low } = BOARD
  return new THREE.PlaneGeometry(wide, tall).translate(foot + wide / 2, low + tall / 2, 0.07)
}

/** A plate, facing +z, with the middle of its bottom edge at the origin. */
export function makePlate(): THREE.BufferGeometry {
  return new THREE.PlaneGeometry(PLATE.side, PLATE.side).translate(0, PLATE.side / 2, 0.05)
}

export const boardMaterial = (names: string[]) => chosen(names, ACROSS, WIDE, TALL, draw)

/** Plates are cut to shape, and bare metal behind. */
export function plateMaterial(): THREE.Material {
  const material = chosen(PLATES, PLATES.length, SHARP, SHARP, drawPlate)
  material.alphaTest = 0.5
  material.side = THREE.DoubleSide
  return material
}

/** A surface that shows one of many drawings, each `wide` by `tall` pixels and `across` of them to a row. */
function chosen(names: string[], across: number, wide: number, tall: number,
  put: (g: CanvasRenderingContext2D, name: string, x: number, y: number) => void): THREE.MeshLambertMaterial {
  const rows = Math.max(1, Math.ceil(names.length / across))
  const canvas = document.createElement('canvas')
  canvas.width = across * wide
  canvas.height = rows * tall
  const g = canvas.getContext('2d')!
  names.forEach((name, i) => put(g, name, (i % across) * wide, Math.floor(i / across) * tall))
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 8
  const material = new THREE.MeshLambertMaterial({ map })
  material.customProgramCacheKey = () => `chosen ${across} ${rows}`
  material.onBeforeCompile = (shader) => {
    shader.uniforms.lamps = LAMPS
    shader.vertexShader = shader.vertexShader
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        #ifdef USE_INSTANCING_COLOR
          float board = floor( instanceColor.r * 256.0 + 0.5 );
          vMapUv = ( vec2( mod( board, ${across}.0 ), ${rows - 1}.0 - floor( board / ${across}.0 ) ) + uv ) / vec2( ${across}.0, ${rows}.0 );
        #endif`)
      .replace('#include <color_vertex>', '#include <color_vertex>\n#ifdef USE_INSTANCING_COLOR\nvColor.rgb = vec3( 1.0 );\n#endif')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float lamps;')
      // They throw headlights back, so they can be read at night.
      .replace('#include <emissivemap_fragment>', `
        if ( ! gl_FrontFacing ) diffuseColor.rgb = vec3( 0.3 );
        totalEmissiveRadiance += diffuseColor.rgb * lamps * 0.3;`)
  }
  return material
}

function draw(g: CanvasRenderingContext2D, name: string, x: number, y: number) {
  const [letter, number] = name.split('-')
  g.fillStyle = BLUE
  g.fillRect(x, y, WIDE, TALL)
  g.fillStyle = '#f3f4f1'
  g.beginPath()
  g.roundRect(x + 7, y + 7, WIDE - 14, TALL - 14, 8)
  g.fill()
  g.fillStyle = g.strokeStyle = BLUE
  // The exit is on the left, so the arrow points up and to the left.
  g.lineWidth = 9
  g.beginPath()
  g.moveTo(x + 62, y + 68)
  g.lineTo(x + 30, y + 36)
  g.stroke()
  g.beginPath()
  g.moveTo(x + 22, y + 28)
  g.lineTo(x + 52, y + 32)
  g.lineTo(x + 26, y + 58)
  g.fill()
  g.textBaseline = 'middle'
  g.textAlign = 'center'
  g.direction = 'rtl'
  g.font = '44px "Noto Nastaliq Urdu", "Urdu Typesetting", "Noto Naskh Arabic", "Geeza Pro", Tahoma, sans-serif'
  const digits = [...number].map((digit) => String.fromCharCode(0x06f0 + Number(digit))).join('')
  g.fillText(`سیکٹر ${LETTERS[letter]} ${digits}`, x + 156, y + 52, 168)
  g.direction = 'ltr'
  g.font = 'bold 46px Arial, Helvetica, sans-serif'
  g.fillText(`Sector ${name}`, x + WIDE / 2, y + 122, WIDE - 30)
}

function drawPlate(g: CanvasRenderingContext2D, name: string, x: number, y: number) {
  g.save()
  g.translate(x, y)
  g.lineCap = 'butt'
  if (name === 'merge') {
    // A slip road coming in from the left.
    g.fillStyle = '#f3f4f1'
    g.fillRect(12, 0, 104, 128)
    g.fillStyle = BLUE
    g.fillRect(15, 3, 98, 122)
    g.strokeStyle = g.fillStyle = '#f3f4f1'
    g.lineWidth = 4
    for (const line of [[[25, 86], [73, 36], [76, 20]], [[43, 106], [80, 66], [80, 104]], [[105, 20], [105, 102]]]) {
      g.beginPath()
      for (const [px, py] of line) g.lineTo(px, py)
      g.stroke()
    }
    for (const [px, py, turn, long] of [[92, 32, 0, 40], [75, 54, 0.72, 40]]) {
      g.save()
      g.translate(px, py)
      g.rotate(turn)
      g.beginPath()
      for (const [u, v] of [[0, 0], [10, 14], [4, 14], [4, long], [-4, long], [-4, 14], [-10, 14]]) g.lineTo(u, v)
      g.fill()
      g.restore()
    }
  } else if (name === 'yield') {
    for (const [colour, inset] of [[RED, 0], ['#f3f4f1', 15]] as const) {
      g.fillStyle = colour
      g.beginPath()
      g.moveTo(4 + inset * 1.7, 10 + inset)
      g.lineTo(124 - inset * 1.7, 10 + inset)
      g.lineTo(64, 114 - inset * 2)
      g.fill()
    }
  } else {
    g.fillStyle = RED
    g.beginPath()
    g.arc(64, 64, 62, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = '#f3f4f1'
    g.beginPath()
    g.arc(64, 64, 50, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = '#1c1c1e'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    const parking = name === 'parking'
    g.font = `bold ${parking ? 80 : 62}px Arial, Helvetica, sans-serif`
    g.fillText(parking ? 'P' : name, 64, 68)
    if (parking) {
      g.strokeStyle = RED
      g.lineWidth = 11
      g.beginPath()
      g.moveTo(28, 100)
      g.lineTo(100, 28)
      g.stroke()
    }
  }
  g.restore()
}
