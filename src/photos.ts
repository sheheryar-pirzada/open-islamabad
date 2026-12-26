/**
 * Photographs of asphalt, paving, soil and gravel, for the shader in ground.ts. They hold only the grain of each: how
 * light it is, how high, and how far it leans. `npm run ground` makes them, and the colours are the game's own.
 */
import * as THREE from 'three'
import { served } from './served.ts'

const KINDS = ['asphalt', 'paving', 'soil', 'gravel']

function layers(data: Uint8Array<ArrayBuffer>, side: number): THREE.DataArrayTexture {
  const texture = new THREE.DataArrayTexture(data, side, side, KINDS.length)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}

/** Even ground, until the photographs are here. */
export const plainPhotos = () => layers(new Uint8Array(KINDS.length * 4).fill(128), 1)

/** All of them in one texture. Red is light, green height, and blue and alpha the lean to the east and south. */
export async function loadPhotos(anisotropy: number): Promise<THREE.DataArrayTexture> {
  const side = matchMedia('(pointer: coarse)').matches ? 512 : 1024
  const data = new Uint8Array(side * side * 4 * KINDS.length)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = side * 2
  const g = canvas.getContext('2d', { willReadFrequently: true })!
  for (const [layer, kind] of KINDS.entries()) {
    const picture = new Image()
    picture.src = served(`models/ground/${kind}.webp`)
    await picture.decode()
    g.drawImage(picture, 0, 0, side * 2, side * 2)
    // The four squares of a picture become the four channels.
    for (const [channel, [x, y]] of [[0, 0], [side, 0], [0, side], [side, side]].entries()) {
      const square = g.getImageData(x, y, side, side).data
      for (let i = 0, to = layer * side * side * 4 + channel; i < square.length; i += 4, to += 4) data[to] = square[i]
      await new Promise((done) => setTimeout(done)) // so that no frame waits for all of it
    }
  }
  const texture = layers(data, side)
  texture.anisotropy = anisotropy
  texture.onUpdate = () => {
    ;(texture.image as { data: unknown }).data = null
    texture.onUpdate = null
  }
  return texture
}
