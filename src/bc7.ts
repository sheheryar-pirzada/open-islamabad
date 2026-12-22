/**
 * Packs pictures into BC7, which graphics cards read as it is, in a quarter of the memory. Each block of
 * 4 by 4 pixels is stored in one of eight ways, of which this uses four. Mode 6 has 16 steps along the
 * line between two colours, which is exact for one colour and very close for two with a soft edge. The
 * others split the block in two, each with a line of its own, for where a road, its verge and the ground meet.
 */

interface Mode {
  /** How many bits each end has for each channel, and which channels. */
  bits: number; channels: number
  /** One more bit, the lowest, is common to the channels of an end, or of both ends. */
  shared: boolean
  /** How far along the line each step is, of 64. */
  steps: number[]; fine: number
}
const WHOLE: Mode = { bits: 7, channels: 4, shared: false, steps: [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64], fine: 4 }
const SPLIT: [mode: Mode, start: number, length: number][] = [
  [{ bits: 6, channels: 3, shared: true, steps: [0, 9, 18, 27, 37, 46, 55, 64], fine: 3 }, 2, 2],
  [{ bits: 7, channels: 3, shared: false, steps: [0, 21, 43, 64], fine: 2 }, 8, 4],
]
const SPLIT_CLEAR: typeof SPLIT = [[{ bits: 5, channels: 4, shared: false, steps: [0, 21, 43, 64], fine: 2 }, 128, 8]]

/** The ways to split a block, with a bit for each pixel that is in the second part. */
const PARTS = [
  0xcccc, 0x8888, 0xeeee, 0xecc8, 0xc880, 0xfeec, 0xfec8, 0xec80, 0xc800, 0xffec, 0xfe80, 0xe800, 0xffe8, 0xff00, 0xfff0, 0xf000,
  0xf710, 0x008e, 0x7100, 0x08ce, 0x008c, 0x7310, 0x3100, 0x8cce, 0x088c, 0x3110, 0x6666, 0x366c, 0x17e8, 0x0ff0, 0x718e, 0x399c,
  0xaaaa, 0xf0f0, 0x5a5a, 0x33cc, 0x3c3c, 0x55aa, 0x9696, 0xa55a, 0x73ce, 0x13c8, 0x324c, 0x3bdc, 0x6996, 0xc33c, 0x9966, 0x0660,
  0x0272, 0x04e4, 0x4e40, 0x2720, 0xc936, 0x936c, 0x39c6, 0x639c, 0x9336, 0x9cc6, 0x817e, 0xe718, 0xccf0, 0x0fcc, 0x7744, 0xee22]
/** The pixel of the second part whose step is stored with a bit less, for each. In the first it is always pixel 0. */
const ANCHORS = [
  15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 2, 8, 2, 2, 8, 8, 15, 2, 8, 2, 2, 8, 8, 2, 2,
  15, 15, 6, 8, 2, 8, 15, 15, 2, 8, 2, 2, 2, 15, 15, 6, 6, 2, 6, 8, 15, 15, 2, 2, 15, 15, 15, 15, 15, 2, 2, 15]
const TRIED = 4 // ways of splitting to try in full, of those that look best
const FINE_ENOUGH = 16 * 4 * 2 ** 2 // squared error of a block that is not worth improving: 2 of 255 off, or so

/** Brightness of each sRGB value, and back again in fine steps. */
const LINEAR = Float32Array.from({ length: 256 }, (_, i) => (i <= 10 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4))
const FINE = 65535
const ENCODED = Uint8Array.from({ length: FINE + 1 }, (_, i) => {
  const v = i / FINE
  return Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055))
})

/** Bytes for a square picture and all its smaller versions. */
export function sizes(side: number): number[] {
  const out: number[] = []
  for (let s = side; ; s >>= 1) {
    out.push(Math.max(1, Math.ceil(s / 4)) ** 2 * 16)
    if (s === 1) return out
  }
}

/**
 * Pack a square picture as it comes from a canvas, turned the right way up for a texture, with its smaller
 * versions after it. It takes a good part of a second, so it pauses after each row.
 */
export function* compress(picture: Uint8ClampedArray, side: number): Generator<void, Uint8Array<ArrayBuffer>> {
  const lengths = sizes(side)
  const out = new Uint8Array(lengths.reduce((a, b) => a + b))
  let bytes = new Uint8Array(side * side * 4)
  for (let y = 0; y < side; y++) {
    let from = (side - 1 - y) * side * 4
    for (let k = y * side * 4, end = k + side * 4; k < end; k += 4, from += 4) {
      const a = picture[from + 3]
      for (let c = 0; c < 3; c++) bytes[k + c] = a === 255 ? picture[from + c] : Math.round((picture[from + c] * a) / 255)
      bytes[k + 3] = a
    }
  }
  let light = new Float32Array(bytes.length)
  for (let k = 0; k < bytes.length; k++) light[k] = k % 4 === 3 ? bytes[k] / 255 : LINEAR[bytes[k]]
  let at = 0
  for (const [level, length] of lengths.entries()) {
    const s = side >> level
    if (level) [bytes, light] = halve(light, s)
    yield* pack(bytes, s, out.subarray(at, at + length))
    at += length
  }
  return out
}

/** Average each four pixels, as light rather than as numbers. */
function halve(from: Float32Array, s: number): [Uint8Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const light = new Float32Array(s * s * 4)
  const bytes = new Uint8Array(s * s * 4)
  const row = s * 8
  for (let y = 0, k = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const i = y * 2 * row + x * 8
      for (let c = 0; c < 4; c++, k++) {
        const v = (from[i + c] + from[i + 4 + c] + from[i + row + c] + from[i + row + 4 + c]) / 4
        light[k] = v
        bytes[k] = c === 3 ? Math.round(v * 255) : ENCODED[Math.round(v * FINE)]
      }
    }
  }
  return [bytes, light]
}

const block = new Uint8Array(64)
const words = new Uint32Array(4)
const ALL = Array.from({ length: 16 }, (_, i) => i)
const TWO = PARTS.map((part) => [ALL.filter((i) => !((part >> i) & 1)), ALL.filter((i) => (part >> i) & 1)])

/** Two ends of a line, as stored, with the lowest bit in place, and a step for each pixel. */
interface Fit { from: Uint8Array; to: Uint8Array; steps: Uint8Array; error: number }
const fitted = (): Fit => ({ from: new Uint8Array(4), to: new Uint8Array(4), steps: new Uint8Array(16), error: Infinity })
const copy = (from: Fit, to: Fit) => {
  to.from.set(from.from)
  to.to.set(from.to)
  to.steps.set(from.steps)
  to.error = from.error
}
const whole = fitted()
const pair = [fitted(), fitted()]
const chosen = [fitted(), fitted()]
const attempt = fitted()

function* pack(bytes: Uint8Array, s: number, out: Uint8Array): Generator<void> {
  const across = Math.max(1, Math.ceil(s / 4))
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength)
  for (let v = 0; v < across; v++) {
    for (let u = 0; u < across; u++) {
      let flat = true
      for (let j = 0, k = 0; j < 4; j++) {
        const y = Math.min(v * 4 + j, s - 1)
        for (let i = 0; i < 4; i++, k += 4) {
          const from = (y * s + Math.min(u * 4 + i, s - 1)) * 4
          for (let c = 0; c < 4; c++) {
            block[k + c] = bytes[from + c]
            if (block[k + c] !== block[c]) flat = false
          }
        }
      }
      words.fill(0)
      filled = 0
      if (flat) even()
      else fit(ALL, WHOLE, whole)
      if (flat || whole.error <= FINE_ENOUGH || !split()) {
        put(64, 7)
        write([whole], WHOLE, [0])
      }
      for (let w = 0; w < 4; w++) view.setUint32((v * across + u) * 16 + w * 4, words[w], true)
    }
    yield
  }
}

/** One colour. The ends either side of it meet it exactly at the seventh step, unless it has both a 0 and a 255. */
function even() {
  const odd = block[0] && block[1] && block[2] && block[3] ? 1 : 0
  for (let c = 0; c < 4; c++) {
    const v = block[c]
    const on = (v & 1) === odd
    whole.from[c] = on ? v : v ? v - 1 : 1
    whole.to[c] = on ? v : v < 255 ? v + 1 : 254
  }
  whole.steps.fill(7)
}

/** Store the block in two parts, if that comes closer. */
function split(): boolean {
  let clear = false
  for (let k = 3; k < 64; k += 4) if (block[k] !== 255) clear = true
  const likely = PARTS.map((_, p): [number, number] => [scatter(p), p]).sort((a, b) => a[0] - b[0]).slice(0, TRIED)
  let least = whole.error
  let best: { mode: typeof SPLIT[number]; part: number } | null = null
  for (const [rough, part] of likely) {
    if (rough >= least) break
    for (const mode of clear ? SPLIT_CLEAR : SPLIT) {
      fit(TWO[part][0], mode[0], pair[0])
      if (pair[0].error >= least) continue
      fit(TWO[part][1], mode[0], pair[1])
      const error = pair[0].error + pair[1].error
      if (error >= least) continue
      least = error
      best = { mode, part }
      copy(pair[0], chosen[0])
      copy(pair[1], chosen[1])
    }
  }
  if (!best) return false
  const { mode: [mode, start, length], part } = best
  put(start, length)
  put(part, 6)
  write(chosen, mode, [0, ANCHORS[part]], part)
  return true
}

const mean = new Float64Array(4)
const spread = new Float64Array(16)
const axis = new Float64Array(4)
const turned = new Float64Array(4)

/** Find the middle of some pixels and the line they are nearest to. Returns how far off it they are in all. */
function line(pixels: number[], turns = 6): number {
  mean.fill(0)
  spread.fill(0)
  const n = pixels.length
  for (const i of pixels) for (let c = 0; c < 4; c++) mean[c] += block[i * 4 + c] / n
  for (const i of pixels) {
    for (let c = 0; c < 4; c++) {
      const v = block[i * 4 + c] - mean[c]
      for (let d = c; d < 4; d++) spread[c * 4 + d] += v * (block[i * 4 + d] - mean[d])
    }
  }
  let most = 0
  for (let c = 0; c < 4; c++) {
    for (let d = 0; d < c; d++) spread[c * 4 + d] = spread[d * 4 + c]
    if (spread[c * 5] > spread[most * 5]) most = c
  }
  const all = spread[0] + spread[5] + spread[10] + spread[15]
  if (all < 1e-9) {
    axis.fill(0)
    return 0
  }
  for (let c = 0; c < 4; c++) axis[c] = spread[most * 4 + c]
  let along = 0
  for (let turn = 0; turn < turns; turn++) {
    const size = Math.hypot(axis[0], axis[1], axis[2], axis[3])
    for (let c = 0; c < 4; c++) axis[c] /= size
    along = 0
    for (let c = 0; c < 4; c++) {
      turned[c] = 0
      for (let d = 0; d < 4; d++) turned[c] += spread[c * 4 + d] * axis[d]
      along += turned[c] * axis[c]
    }
    if (turn < turns - 1) axis.set(turned)
  }
  return Math.max(all - along, 0)
}

const scatter = (part: number) => line(TWO[part][0], 2) + line(TWO[part][1], 2)

const a = new Float64Array(4)
const b = new Float64Array(4)

/** Fit a line to some of the pixels, and move its ends to suit the steps along it. */
function fit(pixels: number[], mode: Mode, best: Fit) {
  best.error = Infinity
  line(pixels)
  let [low, high] = [Infinity, -Infinity]
  for (const i of pixels) {
    let t = 0
    for (let c = 0; c < 4; c++) t += (block[i * 4 + c] - mean[c]) * axis[c]
    low = Math.min(low, t)
    high = Math.max(high, t)
  }
  for (let c = 0; c < 4; c++) {
    a[c] = Math.min(Math.max(mean[c] + axis[c] * low, 0), 255)
    b[c] = Math.min(Math.max(mean[c] + axis[c] * high, 0), 255)
  }
  for (let round = 0; round < 4; round++) {
    // Every choice of the shared bits.
    let least = Infinity
    for (let low = 0; low < 4; low++) {
      const [p, q] = [low & 1, low >> 1]
      if (mode.shared && p !== q) continue
      settle(a, p, mode, attempt.from)
      settle(b, q, mode, attempt.to)
      measure(pixels, mode, attempt)
      least = Math.min(least, attempt.error)
      if (attempt.error < best.error) copy(attempt, best)
    }
    if (!best.error || least > best.error) return
    // The ends that would do best for the steps just chosen.
    let [aa, ab, bb] = [0, 0, 0]
    for (const i of pixels) {
      const t = mode.steps[best.steps[i]] / 64
      aa += (1 - t) * (1 - t)
      ab += t * (1 - t)
      bb += t * t
    }
    const size = aa * bb - ab * ab
    if (size < 1e-6) return
    for (let c = 0; c < 4; c++) {
      let [p, q] = [0, 0]
      for (const i of pixels) {
        const t = mode.steps[best.steps[i]] / 64
        p += (1 - t) * block[i * 4 + c]
        q += t * block[i * 4 + c]
      }
      a[c] = Math.min(Math.max((p * bb - q * ab) / size, 0), 255)
      b[c] = Math.min(Math.max((q * aa - p * ab) / size, 0), 255)
    }
  }
}

/** The nearest that can be stored to an end, given its lowest bit. */
function settle(end: Float64Array, low: number, { bits, channels }: Mode, out: Uint8Array) {
  const most = (1 << bits) - 1
  for (let c = 0; c < 4; c++) {
    if (c >= channels) out[c] = 255
    else out[c] = (Math.min(Math.max(Math.round(((end[c] / 255) * ((2 << bits) - 1) - low) / 2), 0), most) << 1) | low
  }
}

/** What is made of a stored value when it is read. */
const read = (value: number, bits: number) => (bits === 7 ? value : (value << (7 - bits)) | (value >> (2 * bits - 6)))

const colours = new Int32Array(64)

/** Choose the nearest step for each pixel, and add up how far off they are. */
function measure(pixels: number[], { bits, channels, steps }: Mode, it: Fit) {
  for (let c = 0; c < 4; c++) {
    const from = c < channels ? read(it.from[c], bits) : 255
    const to = c < channels ? read(it.to[c], bits) : 255
    for (let k = 0; k < steps.length; k++) colours[k * 4 + c] = ((64 - steps[k]) * from + steps[k] * to + 32) >> 6
  }
  const last = steps.length - 1
  const [r, g, b, a] = [colours[last * 4] - colours[0], colours[last * 4 + 1] - colours[1], colours[last * 4 + 2] - colours[2], colours[last * 4 + 3] - colours[3]]
  const long = r * r + g * g + b * b + a * a
  it.error = 0
  for (const i of pixels) {
    let least = Infinity
    // The steps are all but even, so it is one of those either side of how far along the line this is.
    const o = i * 4
    const along = (block[o] - colours[0]) * r + (block[o + 1] - colours[1]) * g + (block[o + 2] - colours[2]) * b + (block[o + 3] - colours[3]) * a
    const near = long ? Math.min(Math.max(Math.round((along / long) * last), 0), last) : 0
    for (let k = Math.max(near - 1, 0); k <= Math.min(near + 1, last); k++) {
      let off = 0
      for (let c = 0; c < 4; c++) off += (colours[k * 4 + c] - block[i * 4 + c]) ** 2
      if (off < least) {
        least = off
        it.steps[i] = k
      }
    }
    it.error += least
  }
}

let filled = 0
function put(value: number, bits: number) {
  const word = filled >> 5
  const shift = filled & 31
  words[word] |= value << shift
  if (shift + bits > 32) words[word + 1] |= value >>> (32 - shift)
  filled += bits
}

/** Write out the ends and the steps. The step of each anchor lacks its highest bit, so has to be in the lower half. */
function write(fits: Fit[], { bits, channels, shared, fine }: Mode, anchors: number[], part = 0) {
  const last = (1 << fine) - 1
  const turn = fits.map(({ steps }, k) => steps[anchors[k]] > last >> 1)
  const ends = fits.flatMap(({ from, to }, k) => (turn[k] ? [to, from] : [from, to]))
  for (let c = 0; c < channels; c++) for (const end of ends) put(end[c] >> 1, bits)
  ends.forEach((end, k) => { if (!shared || !(k & 1)) put(end[0] & 1, 1) })
  for (let i = 0; i < 16; i++) {
    const k = fits.length > 1 ? (PARTS[part] >> i) & 1 : 0
    put(turn[k] ? last - fits[k].steps[i] : fits[k].steps[i], anchors[k] === i ? fine - 1 : fine)
  }
}
