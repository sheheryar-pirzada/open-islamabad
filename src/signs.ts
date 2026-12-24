/**
 * The boards beside main roads that name the sector an exit leads to: blue on white in a blue frame, in Urdu and
 * then English, hung from a tall post. Also the small plates on low posts: speed limits, give way and so on. Modelled
 * on those along 7th Avenue. Along other main roads the signs are larger, on two posts. Every one is drawn once on one picture, and an instance picks its own by its colour,
 * whose red says which it is.
 */
import * as THREE from 'three'
import { LAMPS } from './daylight.ts'
import { SECTOR } from './sectors.ts'
import { PLAZAS } from './markaz.ts'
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
export const PLATES = ['80', '60', 'merge', 'yield', 'parking', 'hazard', 'either', 'walk']
/** The larger signs beside other main roads, on two posts: white on blue, with sectors in black on amber. In metres. */
export const GUIDE = { wide: 2.4, tall: 1.8, low: 2.1 }
const SPECIAL = ['uturn', 'capital', 'lodges', 'city', 'care']
const [BROAD, HIGH] = [256, 192] // pixels for each
const [SKY, GOLD, GREEN, PALE] = ['#0f5fb4', '#f2b01e', '#0c6a47', '#f3f4f1']
const URDU = '"Noto Nastaliq Urdu", "Urdu Typesetting", "Noto Naskh Arabic", "Geeza Pro", Tahoma, sans-serif'
/** Signs over shops, which facade.ts picks from: the trade, in Urdu too, and the colours of the board and the letters. */
export const SHOPFRONTS = { across: 4, down: 8, wide: 320, tall: 72 }
const TRADES: [english: string, urdu: string, board: string, letters: string][] = [
  ['PHARMACY', 'فارمیسی', '#0b7a43', '#fff'], ['BAKERS', 'بیکرز', '#b3161c', '#fff'], ['KARAHI TIKKA', 'کڑاہی تکہ', '#8e1417', '#ffd23c'], ['CASH & CARRY', 'کیش اینڈ کیری', '#c01a20', '#fff'],
  ['SALON', 'سیلون', '#17171a', '#f0c46a'], ['OPTICS', 'عینک ساز', '#f2f2ee', '#123f8c'], ['BOOKS', 'کتابیں', '#1d4f8f', '#fff'], ['MOBILES', 'موبائل', '#f3f3f0', '#d1191f'],
  ['FABRICS', 'کپڑا', '#5a1f4e', '#f3e3c2'], ['SHOES', 'جوتے', '#1a1a1c', '#fff'], ['JEWELLERS', 'جیولرز', '#5d0f1c', '#eac267'], ['TAILORS', 'درزی', '#23314a', '#fff'],
  ['ICE CREAM', 'آئس کریم', '#e6489a', '#fff'], ['PIZZA', 'پیزا', '#d9471c', '#fff'], ['BURGERS', 'برگر', '#ef9a12', '#1a1a1a'], ['CHAI', 'چائے', '#3b2417', '#f5d9a0'],
  ['COFFEE', 'کافی', '#20382f', '#fff'], ['SWEETS', 'مٹھائی', '#f1b61b', '#a3141a'], ['ELECTRONICS', 'الیکٹرونکس', '#0e5fb0', '#fff'], ['TRAVELS', 'ٹریولز', '#0c87a0', '#fff'],
  ['PROPERTY', 'پراپرٹی', '#f4f4f1', '#157044'], ['BANK', 'بینک', '#0d6f63', '#fff'], ['DENTIST', 'ڈینٹسٹ', '#f4f6f7', '#0f79b4'], ['CLINIC', 'کلینک', '#e9eef0', '#c2181f'],
  ['GIFTS', 'تحفے', '#8c2f8f', '#fff'], ['TOYS', 'کھلونے', '#1f78c8', '#ffe14a'], ['SPORTS', 'اسپورٹس', '#141d3c', '#ffb11f'], ['GROCERY', 'کریانہ', '#3a8a2c', '#fff'],
  ['FRUIT & VEG', 'پھل سبزی', '#b51d22', '#fff'], ['PHOTO STUDIO', 'فوٹو', '#1b1b20', '#ff6a3a'], ['BIRYANI', 'بریانی', '#c4611a', '#fff'], ['NAAN SHOP', 'نان', '#e9e2cf', '#7a2a16'],
]
/** Letters that stand on the roofs of plazas. The plazas with names come first. Heights are in metres before they are scaled. */
const ROOFTOP = [...PLAZAS.map(({ name }) => name), 'PHARMACY', 'SHOPPING MALL', 'BAKERS', 'CASH & CARRY', 'KARAHI · TIKKA', 'FOOD COURT', 'BANQUET HALL', 'FITNESS GYM', 'کڑاہی تکہ', 'بیکرز']
export const ROOF_TRADES = { first: PLAZAS.length, count: ROOFTOP.length - PLAZAS.length }
const NEON = ['#f7f8ff', '#ff3a26', '#ffb01c', '#f7f8ff', '#35e07a', '#ff5a1f']
const SHARP = 128 // pixels along each side of a plate
const LETTERS: Record<string, string> = { B: 'بی', C: 'سی', D: 'ڈی', E: 'ای', F: 'ایف', G: 'جی', H: 'ایچ', I: 'آئی' }

/** Every sector on the map, in an order that never changes. */
export function sectorNames({ sectors }: MapInfo): string[] {
  const names = sectors.map(([name]) => name.split('/')[0].replace(' ', '-')).filter((name) => SECTOR.test(name))
  return [...new Set(names)].sort()
}

/** What the larger signs show: the exit to each sector, in the same order, and then the rest. */
export const guideNames = (info: MapInfo) => [...sectorNames(info), ...SPECIAL]

/** The colour that has an instance show a board. */
export const boardColour = (index: number) => new THREE.Color(index / 256, 0, 0)

/** The board, facing +z, with the post at the origin and the board over the road, towards +x. */
export function makeBoard(): THREE.BufferGeometry {
  const { wide, tall, foot, low } = BOARD
  return new THREE.PlaneGeometry(wide, tall).translate(foot + wide / 2, low + tall / 2, 0.07)
}

/** One of the larger signs, facing +z, with its middle over the origin. */
export function makeGuide(): THREE.BufferGeometry {
  const { wide, tall, low } = GUIDE
  return new THREE.PlaneGeometry(wide, tall).translate(0, low + tall / 2, 0.06)
}

/** A plate, facing +z, with the middle of its bottom edge at the origin. */
export function makePlate(): THREE.BufferGeometry {
  return new THREE.PlaneGeometry(PLATE.side, PLATE.side).translate(0, PLATE.side / 2, 0.05)
}

export const boardMaterial = (names: string[]) => chosen(names, ACROSS, WIDE, TALL, draw)

export function guideMaterial(names: string[]): THREE.Material {
  const material = chosen(names, ACROSS, BROAD, HIGH, drawGuide)
  material.side = THREE.DoubleSide
  return material
}

/** Letters on a frame, 8 metres by 1, facing +z and standing on the origin. */
export const makeRoofSign = () => new THREE.PlaneGeometry(8, 1).translate(0, 0.5, 0)

export function roofSignMaterial(): THREE.Material {
  const [wide, tall] = [768, 96]
  const material = chosen(ROOFTOP, 2, wide, tall, (g, name, x, y) => {
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    const latin = name.charCodeAt(0) < 128
    g.font = latin ? 'bold 74px Arial, Helvetica, sans-serif' : `bold 52px ${URDU}`
    const across = Math.min(g.measureText(name).width, wide - 30)
    // The frame behind.
    g.fillStyle = '#4a4d50'
    g.fillRect(x + (wide - across) / 2 - 6, y + 78, across + 12, 5)
    for (let k = 0; k <= 4; k++) g.fillRect(x + (wide - across) / 2 + (across * k) / 4 - 3, y + 78, 6, 18)
    g.fillStyle = NEON[ROOFTOP.indexOf(name) % NEON.length]
    g.fillText(name, x + wide / 2, y + (latin ? 44 : 40), wide - 30)
  }, 1.7)
  material.alphaTest = 0.4
  material.side = THREE.DoubleSide
  return material
}

let fronts: THREE.Texture | null = null
/** All the signs over shops, in one picture. */
export function shopSigns(): THREE.Texture {
  if (fronts) return fronts
  const { across, down, wide, tall } = SHOPFRONTS
  const canvas = document.createElement('canvas')
  canvas.width = across * wide
  canvas.height = down * tall
  const g = canvas.getContext('2d')!
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  TRADES.forEach(([english, urdu, board, letters], i) => {
    const [x, y] = [(i % across) * wide, Math.floor(i / across) * tall]
    g.fillStyle = board
    g.fillRect(x, y, wide, tall)
    g.fillStyle = letters
    g.font = 'bold 40px Arial, Helvetica, sans-serif'
    g.fillText(english, x + wide * 0.37, y + tall / 2 + 2, wide * 0.64)
    g.font = `28px ${URDU}`
    g.fillText(urdu, x + wide * 0.85, y + tall / 2 - 2, wide * 0.26)
  })
  fronts = new THREE.CanvasTexture(canvas)
  fronts.colorSpace = THREE.SRGBColorSpace
  fronts.anisotropy = 8
  return fronts
}

/** Plates are cut to shape, and bare metal behind. */
export function plateMaterial(): THREE.Material {
  const material = chosen(PLATES, PLATES.length, SHARP, SHARP, drawPlate)
  material.alphaTest = 0.5
  material.side = THREE.DoubleSide
  return material
}

/** A surface that shows one of many drawings, each `wide` by `tall` pixels and `across` of them to a row. */
function chosen(names: string[], across: number, wide: number, tall: number,
  put: (g: CanvasRenderingContext2D, name: string, x: number, y: number) => void, glow = 0): THREE.MeshLambertMaterial {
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
  material.customProgramCacheKey = () => `chosen ${across} ${rows} ${glow}`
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
        totalEmissiveRadiance += diffuseColor.rgb * lamps * ${glow ? `( gl_FrontFacing ? ${glow.toFixed(2)} : 0.0 )` : '0.3'};`)
  }
  return material
}

function draw(g: CanvasRenderingContext2D, name: string, x: number, y: number) {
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
  g.font = `44px ${URDU}`
  g.fillText(urduSector(name), x + 156, y + 52, 168)
  g.direction = 'ltr'
  g.font = 'bold 46px Arial, Helvetica, sans-serif'
  g.fillText(`Sector ${name}`, x + WIDE / 2, y + 122, WIDE - 30)
}

const urduSector = (name: string) =>
  `سیکٹر ${LETTERS[name[0]]} ${[...name.split('-')[1]].map((digit) => String.fromCharCode(0x06f0 + Number(digit))).join('')}`

function drawGuide(g: CanvasRenderingContext2D, name: string, x: number, y: number) {
  g.save()
  g.translate(x, y)
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  const panel = (colour: string, top = 0, tall = HIGH, edge = PALE) => {
    g.fillStyle = edge
    g.fillRect(0, top, BROAD, tall)
    g.fillStyle = colour
    g.fillRect(5, top + 5, BROAD - 10, tall - 10)
  }
  const words = (text: string, px: number, py: number, size: number, colour = PALE, most = BROAD - 24) => {
    g.direction = 'ltr'
    g.fillStyle = colour
    g.font = `bold ${size}px Arial, Helvetica, sans-serif`
    g.fillText(text, px, py, most)
  }
  const urdu = (text: string, px: number, py: number, size: number, most = BROAD - 24) => {
    g.direction = 'rtl'
    g.fillStyle = PALE
    g.font = `${size}px ${URDU}`
    g.fillText(text, px, py, most)
  }
  const arrow = (px: number, py: number, turn: number, long: number) => {
    g.save()
    g.translate(px, py)
    g.rotate(turn)
    g.fillStyle = PALE
    g.beginPath()
    for (const [u, v] of [[0, -long / 2], [15, -long / 2 + 19], [5, -long / 2 + 16], [5, long / 2], [-5, long / 2], [-5, -long / 2 + 16], [-15, -long / 2 + 19]]) g.lineTo(u, v)
    g.fill()
    g.restore()
  }
  if (name === 'uturn') {
    panel(SKY, 0, 128)
    words('PROTECTED', 128, 42, 38)
    words('U-TURN', 128, 88, 38)
    panel(GOLD, 128, 64)
    words('400 METER AHEAD', 128, 161, 26, '#1c1c1e')
  } else if (name === 'capital') {
    for (const [top, text, script] of [[0, 'Pak Secretariat', 'پاک سیکریٹریٹ'], [96, 'Blue Area', 'بلیو ایریا']] as const) {
      panel(SKY, top, 96)
      arrow(32, top + 48, 0, 56)
      urdu(script, 150, top + 32, 30, 180)
      words(text, 152, top + 70, 25, PALE, 186)
    }
  } else if (name === 'lodges') {
    panel(GREEN)
    urdu('پارلیمنٹ لاجز', 128, 42, 34)
    words('PARLIAMENT', 128, 88, 32)
    words('LODGES', 128, 122, 32)
    arrow(128, 160, -Math.PI / 2, 90)
  } else if (name === 'city') {
    panel(GREEN)
    g.fillStyle = PALE
    g.beginPath()
    g.arc(128, 52, 27, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = GREEN
    g.beginPath()
    g.arc(136, 45, 23, 0, Math.PI * 2)
    g.fill()
    urdu('اسلام آباد', 128, 112, 42)
    words('ISLAMABAD', 128, 160, 28)
  } else if (name === 'care') {
    panel(SKY)
    urdu('احتیاط سے چلائیں', 128, 64, 38)
    words('DRIVE WITH', 128, 122, 28)
    words('CARE', 128, 156, 32, GOLD)
  } else {
    // The exit is on the left, so the arrow points up and to the left.
    panel(SKY)
    arrow(46, 50, -Math.PI / 4, 66)
    g.fillStyle = GOLD
    g.beginPath()
    g.roundRect(92, 18, 146, 82, 5)
    g.fill()
    words('Sector', 165, 41, 30, '#1c1c1e', 136)
    words(name, 165, 76, 38, '#1c1c1e', 136)
    urdu(urduSector(name), 128, 142, 42)
  }
  g.restore()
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
    g.fillStyle = '#1c1c1e'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.font = 'bold 19px Arial, Helvetica, sans-serif'
    g.fillText('GIVE', 64, 40)
    g.fillText('WAY', 64, 60)
  } else if (name === 'hazard') {
    // A narrow board in amber and black, for the end of a median.
    g.beginPath()
    g.rect(38, 0, 52, 128)
    g.clip()
    g.fillStyle = GOLD
    g.fillRect(38, 0, 52, 128)
    g.strokeStyle = '#1c1c1e'
    g.lineWidth = 11
    for (let k = -1; k < 7; k++) {
      g.beginPath()
      g.moveTo(30, k * 31 + 52)
      g.lineTo(98, k * 31 - 16)
      g.stroke()
    }
  } else if (name === 'either') {
    // Pass on either side.
    for (const [colour, r] of [[RED, 62], [PALE, 51]] as const) {
      g.fillStyle = colour
      g.beginPath()
      g.arc(64, 64, r, 0, Math.PI * 2)
      g.fill()
    }
    g.fillStyle = '#1c1c1e'
    for (const side of [-1, 1]) {
      g.save()
      g.translate(64 + side * 17, 66)
      g.rotate(side * -0.42)
      g.beginPath()
      for (const [u, v] of [[0, 32], [11, 14], [4, 16], [3, -30], [-3, -30], [-4, 16], [-11, 14]]) g.lineTo(u, v)
      g.fill()
      g.restore()
    }
  } else if (name === 'walk') {
    // Someone crossing.
    for (const [colour, inset] of [[RED, 0], [PALE, 13]] as const) {
      g.fillStyle = colour
      g.beginPath()
      g.moveTo(64, 8 + inset * 1.7)
      g.lineTo(124 - inset * 1.6, 114 - inset)
      g.lineTo(4 + inset * 1.6, 114 - inset)
      g.fill()
    }
    g.fillStyle = g.strokeStyle = '#1c1c1e'
    g.beginPath()
    g.arc(65, 46, 6, 0, Math.PI * 2)
    g.fill()
    g.lineCap = 'round'
    g.lineWidth = 7
    for (const line of [[[64, 56], [62, 74]], [[62, 74], [72, 93]], [[62, 74], [51, 93]], [[64, 58], [76, 70]], [[64, 58], [52, 69]]]) {
      g.beginPath()
      for (const [px, py] of line) g.lineTo(px, py)
      g.stroke()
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
