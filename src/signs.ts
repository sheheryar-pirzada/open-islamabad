/**
 * The boards beside main roads that name the sector an exit leads to: blue on white in a blue frame, in Urdu and
 * then English, hung from a tall post. Modelled on those along 7th Avenue. Every board is drawn once on one picture,
 * and an instance picks its own by its colour, whose red says which it is.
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

export function boardMaterial(names: string[]): THREE.Material {
  const rows = Math.max(1, Math.ceil(names.length / ACROSS))
  const canvas = document.createElement('canvas')
  canvas.width = ACROSS * WIDE
  canvas.height = rows * TALL
  const g = canvas.getContext('2d')!
  names.forEach((name, i) => draw(g, name, (i % ACROSS) * WIDE, Math.floor(i / ACROSS) * TALL))
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 8
  const material = new THREE.MeshLambertMaterial({ map })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.lamps = LAMPS
    shader.vertexShader = shader.vertexShader
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        #ifdef USE_INSTANCING_COLOR
          float board = floor( instanceColor.r * 256.0 + 0.5 );
          vMapUv = ( vec2( mod( board, ${ACROSS}.0 ), ${rows - 1}.0 - floor( board / ${ACROSS}.0 ) ) + uv ) / vec2( ${ACROSS}.0, ${rows}.0 );
        #endif`)
      .replace('#include <color_vertex>', '#include <color_vertex>\n#ifdef USE_INSTANCING_COLOR\nvColor.rgb = vec3( 1.0 );\n#endif')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float lamps;')
      // They throw headlights back, so they can be read at night.
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * lamps * 0.3;')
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
