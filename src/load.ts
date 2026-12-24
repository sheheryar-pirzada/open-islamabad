/** Fetches models and the map, and unpacks them if they were packed for the web. */
import type { Texture } from 'three'
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { PACKED } from './packed.ts'
import { served } from './served.ts'

export async function loadBuffer(path: string, missing = `Could not load ${path}.`): Promise<ArrayBuffer> {
  const res = await fetch(served(path))
  // Vite answers a missing file with the index page, so check the type too.
  if (!res.ok || res.headers.get('content-type')?.includes('text/html')) throw new Error(missing)
  const found = await res.arrayBuffer()
  // Some hosts have the browser unpack them, so look at how the file begins.
  const [first, second] = new Uint8Array(found)
  if (!import.meta.env.PROD || !PACKED.test(path) || first !== 0x1f || second !== 0x8b) return found
  return new Response(new Blob([found]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
}

/** One of the models in public/models. */
export async function loadModel(name: string): Promise<GLTF> {
  return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(await loadBuffer(`models/${name}.glb`), '')
}

/** Let go of a picture from a model once the graphics card has it. No other texture may share it. */
export function spend(texture: Texture) {
  const { image } = texture
  if (typeof ImageBitmap === 'undefined' || !(image instanceof ImageBitmap)) return
  texture.onUpdate = () => {
    image.close()
    texture.onUpdate = null
  }
}
