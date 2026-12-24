/**
 * Packs pictures into BC7, which graphics cards read as it is, in a quarter of the memory. The work is done
 * in bc7.c, which `npm run packer` turns into bc7.wasm.
 */
import file from './bc7.wasm?url&no-inline'

interface Works {
  memory: WebAssembly.Memory
  brightness(): number
  shades(): number
  room(side: number): number
  begin(): number
  next(): number
}
const FINE = 65535
const LARGE = 1024 // pixels a side. Beyond this it takes tens of megabytes.

/** Bytes for a square picture and all its smaller versions. */
export function sizes(side: number): number[] {
  const out: number[] = []
  for (let s = side; ; s >>= 1) {
    out.push(Math.max(1, Math.ceil(s / 4)) ** 2 * 16)
    if (s === 1) return out
  }
}

/** Fetch what does the work, to be given to a `Packer` anywhere. Fails in browsers that cannot run it. */
export async function loadPacker(): Promise<WebAssembly.Module> {
  const res = await fetch(file)
  if (!res.ok) throw new Error('Could not load the picture packer.')
  return WebAssembly.compile(await res.arrayBuffer())
}

export class Packer {
  private module: WebAssembly.Module
  private works: Works | null = null
  /** Brightness of each sRGB value, and back again in fine steps. */
  private linear = Float32Array.from({ length: 256 }, (_, i) => (i <= 10 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4))
  private encoded = Uint8Array.from({ length: FINE + 1 }, (_, i) => {
    const v = i / FINE
    return Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055))
  })

  constructor(module: WebAssembly.Module) {
    this.module = module
  }

  private start(): Works {
    const works = new WebAssembly.Instance(this.module).exports as unknown as Works
    new Float32Array(works.memory.buffer, works.brightness(), 256).set(this.linear)
    new Uint8Array(works.memory.buffer).set(this.encoded, works.shades())
    return works
  }

  /**
   * Pack a square picture as it comes from a canvas, turned the right way up for a texture, with its smaller
   * versions after it. It pauses after each row of blocks. Only one can be on the go at a time.
   */
  *pack(picture: Uint8ClampedArray, side: number): Generator<void, Uint8Array<ArrayBuffer>> {
    const { memory, room, begin, next } = (this.works ??= this.start())
    const at = room(side)
    if (!at) throw new Error('There is no memory left to pack a picture in.')
    new Uint8Array(memory.buffer).set(picture, at)
    const from = begin()
    while (next()) yield
    // The memory it has taken cannot be given back, but it can be left behind.
    if (side > LARGE) this.works = null
    return new Uint8Array(memory.buffer).slice(from, from + sizes(side).reduce((a, b) => a + b))
  }
}
