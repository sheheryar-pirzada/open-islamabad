/** Footsteps, trees, rain, crickets, the road and a calm music bed, mixed from the way the player is moving. */
import type { Footing } from './footing.ts'
import type { Mode } from './player.ts'
import { served } from './served.ts'

export interface Hear {
  mode: Mode
  /** Metres a second, always positive. */
  speed: number
  altitude: number
  grounded: boolean
  moving: boolean
  running: boolean
  /** Which foot is about to land: -1 for the left, 1 for the right, or neither. */
  tread: -1 | 0 | 1
  barefoot?: boolean
  /** What it will land on. Only asked when it does. */
  footing?: () => Footing
  /** How many trees are about, from 0 to 1. */
  leaves: number
  /** On a motorbike, in the open: how hard its engine works, from 0 to 1. */
  bike?: { effort: number }
  /** The engine of the jet, from 0 to 1, whether they are in the seat, and how many metres off it is. */
  jet?: { power: number; burner: number; inside: boolean; away: number }
}

export interface Sky {
  /** From 0 to 1. */
  rain: number
  /** Metres a second. */
  breeze: number
  /** From 0 to 24. */
  hour: number
}

const VOLUME = 0.72
const FADE = 0.38
/** Where the steps are in steps.wav, and how long each is. They match STEPS and SLOT in tools/build_sounds.py. */
const STEPS: Record<Footing, [first: number, count: number]> = { hard: [0, 10], grass: [10, 10], gravel: [20, 12] }
const SLOT = 0.5
/** Seconds a recording goes on before coming round, and where in it to begin. They match LOOP and SPARE there. */
const [LOOP, SPARE] = [24, 0.25]
const QUICKEST = 0.18 // seconds between steps, at least
/** Metres a second at which the gears change. */
const GEARS = [0, 5, 10, 16, 24, 40]

/** The same for the four of a motorbike, and how many times a second its one cylinder fires: standing, changing gear and flat out. */
const SHIFTS = [0, 5.5, 10, 15.5, 23.5]
const BEATS = [12.5, 27, 60]

/** The pads, lowest note first: D, B minor, G and A, all sharing notes with the next. */
const CHORDS: number[][] = [
  [146.83, 220.0, 329.63, 369.99],
  [123.47, 220.0, 293.66, 369.99],
  [98.0, 196.0, 293.66, 369.99],
  [110.0, 220.0, 293.66, 329.63],
]
const CHORD = 11 // seconds
const SCALE = [220.0, 246.94, 293.66, 329.63, 369.99, 440.0, 493.88, 587.33]
/** Chords before the music stops for a while, and how long it leaves to the birds. */
const [PLAYS, RESTS] = [10, 40]

function clamp(value: number, low: number, high: number) {
  return Math.min(high, Math.max(low, value))
}

const between = (low: number, high: number) => low + Math.random() * (high - low)

/** Pink noise, different in each ear. */
function noise(ctx: AudioContext, seconds: number) {
  const n = Math.floor(ctx.sampleRate * seconds)
  const buffer = ctx.createBuffer(2, n, ctx.sampleRate)
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c)
    let b0 = 0, b1 = 0, b2 = 0
    for (let i = 0; i < n; i++) {
      const white = Math.random() * 2 - 1
      b0 = 0.99765 * b0 + white * 0.099046
      b1 = 0.963 * b1 + white * 0.2965164
      b2 = 0.57 * b2 + white * 1.0526913
      data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.11
    }
  }
  return buffer
}

/** A large, soft room, which loses its brightness first. */
function impulse(ctx: AudioContext) {
  const seconds = 3.2
  const n = Math.floor(ctx.sampleRate * seconds)
  const buffer = ctx.createBuffer(2, n, ctx.sampleRate)
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c)
    let low = 0
    for (let i = 0; i < n; i++) {
      const t = i / n
      low += (Math.random() * 2 - 1 - low) * (0.35 * (1 - t) ** 2 + 0.03)
      data[i] = low * Math.min(1, t * 60) * Math.exp(-5 * t) * (1 - t)
    }
  }
  return buffer
}

function gain(ctx: AudioContext, value = 0) {
  const node = ctx.createGain()
  node.gain.value = value
  return node
}

function filter(ctx: AudioContext, type: BiquadFilterType, freq: number, q = 0.7) {
  const node = ctx.createBiquadFilter()
  node.type = type
  node.frequency.value = freq
  node.Q.value = q
  return node
}

function fade(param: AudioParam, value: number, now: number, seconds = FADE) {
  param.setTargetAtTime(value, now, seconds / 3)
}

/** Something that goes on and on, with its own filter and gain. */
interface Bed {
  gain: GainNode
  filter: BiquadFilterNode
}

/** A roar low down, a hiss above it, and the whine of the fan. */
interface Turbine { roar: Bed; hiss: Bed; whine: GainNode; notes: [OscillatorNode, number][] }

/** One cylinder: a beat with all its overtones, which the exhaust and the engine ring to. */
interface Single extends Bed { beat: OscillatorNode }

interface Engine extends Bed {
  /** Each with how many times the speed of the engine it turns. */
  parts: [OscillatorNode, number][]
}

export class Soundscape {
  muted: boolean
  private onMute: (muted: boolean) => void
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private music: GainNode | null = null
  private wind: Bed | null = null
  private road: Bed | null = null
  private engine: Engine | null = null
  private single: Single | null = null
  private shift = 1
  private turbine: Turbine | null = null
  private pink: AudioBuffer | null = null
  /** Recordings, which come a little after the rest. */
  private rain: Bed | null = null
  private trees: Bed | null = null
  private night: Bed | null = null
  private steps: AudioBuffer | null = null
  private lately: number[] = []
  private lastStep = 0
  private aloft = 0
  private gust = 1
  private nextGust = 0
  private chord = 0
  private nextChord = 0
  private nextNote = 0
  private note = 4
  private phrase = 0
  private started = false
  private button: HTMLButtonElement | null = null

  constructor(muted: boolean, onMute: (muted: boolean) => void) {
    this.muted = muted
    this.onMute = onMute
    const unlock = () => this.unlock()
    addEventListener('pointerdown', unlock)
    addEventListener('keydown', unlock)
    addEventListener('visibilitychange', () => {
      if (!this.ctx) return
      if (document.visibilityState === 'hidden') void this.ctx.suspend()
      else if (!this.muted) void this.ctx.resume()
    })
  }

  mount(host: HTMLElement) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'sound'
    button.onclick = () => {
      button.blur()
      this.setMuted(!this.muted)
    }
    host.append(button)
    this.button = button
    this.paint()
  }

  setMuted(muted: boolean) {
    this.muted = muted
    this.onMute(muted)
    this.paint()
    if (!this.ctx || !this.master) return
    fade(this.master.gain, muted ? 0 : VOLUME, this.ctx.currentTime, 0.25)
    if (muted) return
    void this.ctx.resume()
  }

  unlock() {
    if (this.started) {
      if (this.ctx?.state === 'suspended' && document.visibilityState === 'visible') void this.ctx.resume()
      return
    }
    this.started = true
    const ctx = this.ctx = new AudioContext()
    const master = this.master = gain(ctx, 0)
    // Only there to catch the loudest moments. Any more and the music would dip at every step.
    const compress = ctx.createDynamicsCompressor()
    compress.threshold.value = -12
    compress.knee.value = 12
    compress.ratio.value = 2.5
    compress.attack.value = 0.02
    compress.release.value = 0.3
    master.connect(compress).connect(ctx.destination)
    fade(master.gain, this.muted ? 0 : VOLUME, ctx.currentTime, 1.4)

    const pink = this.pink = noise(ctx, 9)
    this.wind = this.bed(ctx, pink, master, 300)
    this.road = this.bed(ctx, pink, master, 180)
    this.engine = this.motor(ctx, master)
    this.single = this.thumper(ctx, master)
    this.turbine = this.jet(ctx, pink, master)
    this.music = this.score(ctx, master)
    this.nextChord = ctx.currentTime + 0.4
    this.nextNote = ctx.currentTime + 5
    void ctx.resume()
    void this.fetch(ctx, master)
  }

  /** The recordings. Without them it is only quieter. */
  private async fetch(ctx: AudioContext, master: GainNode) {
    const get = async (name: string) => {
      const res = await fetch(served(`sounds/${name}`))
      if (!res.ok) throw new Error(`${name}: ${res.status}`)
      return ctx.decodeAudioData(await res.arrayBuffer())
    }
    const bed = (name: string, freq: number) => get(name).then((buffer) => this.bed(ctx, buffer, master, freq, true))
    const problem = (error: unknown) => console.warn('A sound is missing:', error)
    await Promise.all([
      get('steps.wav').then((it) => { this.steps = it }).catch(problem),
      bed('trees.mp3', 5000).then((it) => { this.trees = it }).catch(problem),
      bed('rain.mp3', 6000).then((it) => { this.rain = it }).catch(problem),
      bed('night.mp3', 4500).then((it) => { this.night = it }).catch(problem),
    ])
  }

  update(dt: number, hear: Hear, { rain, breeze, hour }: Sky) {
    const { ctx, wind, road, engine, music } = this
    if (!ctx || !wind || !road || !engine || !music) return
    const now = ctx.currentTime
    const flying = hear.mode === 'glide' || hear.mode === 'drone' || hear.mode === 'fly'
    const { bike } = hear
    const driving = (hear.mode === 'drive' || hear.mode === 'ride') && !bike // behind glass, that is
    const walking = hear.mode === 'walk'
    const pace = hear.speed

    // The air comes and goes, and never whistles.
    if (now >= this.nextGust) {
      this.gust = between(0.65, 1.15)
      this.nextGust = now + between(2, 5)
    }
    const air = flying ? clamp(0.1 + pace / 110 + hear.altitude / 5000, 0.1, 0.34) : driving ? clamp(pace / 300, 0, 0.06) : bike ? clamp(0.02 + pace / 120, 0.02, 0.2) : clamp((breeze - 2) / 80, 0, 0.1)
    fade(wind.gain.gain, air * this.gust, now, 2.4)
    fade(wind.filter.frequency, (flying ? clamp(240 + pace * 9, 240, 620) : 260) * (0.8 + 0.2 * this.gust), now, 2.4)

    // What is around them fades with height, and is shut out by the windows of a car.
    const near = flying ? clamp(1 - hear.altitude / 220, 0, 1) * 0.6 : driving ? 0 : bike ? 1 - 0.6 * clamp(pace / 12, 0, 1) : 1
    const dark = hour > 12 ? clamp((hour - 18.3) / 1.4, 0, 1) : clamp((6 - hour) / 1.2, 0, 1)
    if (this.trees) fade(this.trees.gain.gain, near * (0.08 + 0.34 * hear.leaves) * clamp(0.75 + breeze / 14, 0.75, 1.3) * (1 - 0.4 * dark), now, 2)
    if (this.night) fade(this.night.gain.gain, near * dark * (1 - rain) * (0.05 + 0.13 * hear.leaves), now, 2.5)
    if (this.rain) {
      fade(this.rain.gain.gain, rain * (driving ? 0.5 : flying ? 0.35 : 0.6), now, 1.6)
      fade(this.rain.filter.frequency, driving ? 700 : 6000, now, 0.8)
    }

    const wheels = driving ? Math.min(pace, 60) : 0
    fade(road.gain.gain, driving ? clamp(0.05 + wheels / 130, 0.05, 0.22) : walking ? 0.035 : bike ? clamp(0.02 + pace / 260, 0.02, 0.1) : 0.012, now, 0.7)
    fade(road.filter.frequency, driving ? 150 + wheels * 7 : 170, now, 0.8)

    let gear = 1
    while (gear < GEARS.length - 1 && wheels > GEARS[gear]) gear++
    const effort = clamp((wheels - GEARS[gear - 1]) / (GEARS[gear] - GEARS[gear - 1]), 0, 1)
    const turning = wheels < 0.3 ? 42 : (gear === 1 ? 46 : 58) + 34 * effort
    fade(engine.gain.gain, driving ? clamp(0.045 + wheels / 500, 0.045, 0.09) * (hear.mode === 'ride' ? 0.7 : 1) : 0, now, 0.5)
    fade(engine.filter.frequency, 210 + wheels * 5, now, 0.5)
    for (const [part, times] of engine.parts) fade(part.frequency, turning * times, now, 0.55)

    if (this.single) this.thump(this.single, bike, pace, now)
    if (this.turbine) this.spin(this.turbine, hear, now)

    fade(music.gain, hear.jet ? 0.08 : flying ? 0.17 : driving || bike ? 0.14 : 0.15, now, 1.5)
    if (now >= this.nextChord) this.shiftChord(now)
    if (now >= this.nextNote) this.melody(now)

    // Bare feet are softer and duller.
    const [soft, dull] = hear.barefoot ? [0.5, 0.8] : [1, 1]
    // Coming down from a jump, with both feet at once.
    const down = walking && hear.grounded
    if (down && this.aloft > 0.3 && hear.footing) {
      const footing = hear.footing()
      this.foot(footing, -1, 0.62 * soft, 0.86 * dull)
      this.foot(footing, 1, 0.5 * soft, 0.92 * dull, 0.03)
      this.lastStep = now
    }
    this.aloft = walking && !hear.grounded ? this.aloft + dt : 0
    if (hear.tread && hear.moving && walking && this.aloft < 0.12 && now - this.lastStep > QUICKEST && hear.footing) {
      this.lastStep = now
      // Faster feet are only a little louder, and quicker to leave the ground.
      this.foot(hear.footing(), hear.tread, (0.36 + 0.022 * Math.min(pace, 7)) * soft, (0.97 + 0.012 * pace) * dull)
    }
  }

  /** Up through the gears as it gathers pace, and down again a little later, so as not to hunt between two. */
  private thump({ gain: level, filter: tone, beat }: Single, bike: Hear['bike'], pace: number, now: number) {
    fade(level.gain, bike ? 0.05 + 0.045 * bike.effort + Math.min(pace, 24) / 1100 : 0, now, bike ? 0.18 : 0.4)
    if (!bike) return
    if (this.shift < SHIFTS.length - 1 && pace > SHIFTS[this.shift]) this.shift++
    else if (this.shift > 1 && pace < SHIFTS[this.shift - 1] * 0.8) this.shift--
    const [idle, , most] = BEATS
    const turning = most * (pace / SHIFTS[this.shift])
    // Pulling away, the clutch slips.
    const slip = this.shift === 1 ? idle + (BEATS[1] - idle) * bike.effort : 0
    fade(beat.frequency, clamp(Math.max(turning, slip), idle, most * 1.05), now, 0.22)
    fade(tone.frequency, 1300 + 1900 * bike.effort + 30 * pace, now, 0.2)
  }

  private spin({ roar, hiss, whine, notes }: Turbine, { jet, speed }: Hear, now: number) {
    const { power, burner, inside, away } = jet ?? { power: 0, burner: 0, inside: false, away: 0 }
    // Loudest close by, and through the canopy only the low part comes.
    const near = jet ? 1 / (1 + Math.max(away - 20, 0) / 90) : 0
    fade(roar.gain.gain, near * (0.16 + 0.24 * power + 0.42 * burner) * (inside ? 0.6 : 1), now, 0.3)
    fade(roar.filter.frequency, (130 + 260 * power + 380 * burner) * (inside ? 0.6 : 1), now, 0.3)
    fade(hiss.gain.gain, near * (0.03 + 0.05 * power + 0.07 * burner + Math.min(speed, 450) / 9000) * (inside ? 0.45 : 1), now, 0.3)
    fade(hiss.filter.frequency, (1500 + 2200 * power) * (inside ? 0.5 : 1), now, 0.3)
    fade(whine.gain, near * (0.006 + 0.007 * power) * (inside ? 1.2 : 1), now, 0.4)
    for (const [note, times] of notes) fade(note.frequency, (620 + 780 * power) * times, now, 0.9)
  }

  /** The double thump of passing the speed of sound. */
  boom() {
    const { ctx, master, pink } = this
    if (!ctx || !master || !pink) return
    for (const [after, loud] of [[0.05, 1], [0.19, 0.75]]) {
      const from = ctx.currentTime + after
      const source = ctx.createBufferSource()
      source.buffer = pink
      const tone = filter(ctx, 'lowpass', 210, 0.6)
      const level = gain(ctx, 0)
      level.gain.setValueAtTime(0, from)
      level.gain.linearRampToValueAtTime(loud * 1.6, from + 0.012)
      level.gain.setTargetAtTime(0, from + 0.02, 0.16)
      source.connect(tone).connect(level).connect(master)
      source.start(from, between(0, 6), 1.4)
    }
  }

  /** One footstep, to its own side. It is never the same as the last few. */
  private foot(footing: Footing, side: number, loud: number, rate: number, after = 0) {
    const { ctx, master, steps } = this
    if (!ctx || !master || !steps) return
    const [first, count] = STEPS[footing]
    let pick: number
    do pick = first + Math.floor(Math.random() * count)
    while (this.lately.includes(pick))
    this.lately = [pick, ...this.lately].slice(0, 5)
    const source = ctx.createBufferSource()
    source.buffer = steps
    source.playbackRate.value = rate * between(0.95, 1.05)
    const tone = filter(ctx, 'lowpass', between(2600, 4200), 0.5)
    const level = gain(ctx, loud * between(0.82, 1.08))
    const pan = ctx.createStereoPanner()
    pan.pan.value = side * between(0.14, 0.26)
    source.connect(tone).connect(level).connect(pan).connect(master)
    source.start(ctx.currentTime + after, pick * SLOT, SLOT)
  }

  private paint() {
    if (!this.button) return
    this.button.setAttribute('aria-pressed', String(!this.muted))
    this.button.setAttribute('aria-label', this.muted ? 'Unmute sound' : 'Mute sound')
    this.button.title = this.muted ? 'Sound off (M)' : 'Sound on (M)'
    this.button.innerHTML = this.muted
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10v4h3.2L12 18.5V5.5L7.2 10H4Z"/><path d="m16 9 5 6M21 9l-5 6"/></svg>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10v4h3.2L12 18.5V5.5L7.2 10H4Z"/><path d="M15.2 9.2a4 4 0 0 1 0 5.6"/><path d="M17.6 7a7 7 0 0 1 0 10"/></svg>'
  }

  private bed(ctx: AudioContext, buffer: AudioBuffer, dest: AudioNode, freq: number, recorded = false): Bed {
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.loop = true
    if (recorded) {
      source.loopStart = SPARE
      source.loopEnd = SPARE + LOOP
    }
    source.start(0, recorded ? between(SPARE, SPARE + LOOP) : 0)
    const tone = filter(ctx, 'lowpass', freq, 0.5)
    const level = gain(ctx, 0)
    source.connect(tone).connect(level).connect(dest)
    return { gain: level, filter: tone }
  }

  /** A hum rather than a buzz, as it is from inside. */
  private motor(ctx: AudioContext, dest: AudioNode): Engine {
    const tone = filter(ctx, 'lowpass', 240, 0.5)
    const level = gain(ctx, 0)
    tone.connect(level).connect(dest)
    const parts = ([['triangle', 1, 0.8], ['sine', 2, 0.4], ['sine', 2.01, 0.25], ['sine', 3, 0.12]] as const).map(([type, times, loud]): [OscillatorNode, number] => {
      const osc = ctx.createOscillator()
      osc.type = type
      osc.frequency.value = 42 * times
      osc.connect(gain(ctx, loud)).connect(tone)
      osc.start()
      return [osc, times]
    })
    return { gain: level, filter: tone, parts }
  }

  private thumper(ctx: AudioContext, dest: AudioNode): Single {
    const beat = ctx.createOscillator()
    // Every overtone of a sharp knock, each starting at its own time so that it is a bark and not a click.
    const count = 90
    const [real, imag] = [new Float32Array(count), new Float32Array(count)]
    for (let n = 1; n < count; n++) {
      const [size, phase] = [1 / n ** 0.35, 0.035 * n * n]
      real[n] = size * Math.cos(phase)
      imag[n] = size * Math.sin(phase)
    }
    beat.setPeriodicWave(ctx.createPeriodicWave(real, imag))
    beat.frequency.value = BEATS[0]
    const tone = filter(ctx, 'lowpass', 900, 0.5)
    const level = gain(ctx, 0)
    for (const [freq, q, loud] of [[105, 1.1, 1.7], [310, 1.5, 1.9], [900, 1.3, 2.4], [2100, 1.2, 1.2]]) beat.connect(filter(ctx, 'bandpass', freq, q)).connect(gain(ctx, loud)).connect(tone)
    tone.connect(level).connect(dest)
    beat.start()
    return { gain: level, filter: tone, beat }
  }

  private jet(ctx: AudioContext, pink: AudioBuffer, dest: AudioNode): Turbine {
    const whine = gain(ctx, 0)
    whine.connect(dest)
    const notes = [1, 1.503, 2.01].map((times): [OscillatorNode, number] => {
      const osc = ctx.createOscillator()
      osc.type = 'sine'
      osc.frequency.value = 620 * times
      osc.connect(gain(ctx, 1 / times)).connect(whine)
      osc.start()
      return [osc, times]
    })
    return { roar: this.bed(ctx, pink, dest, 130), hiss: this.bed(ctx, pink, dest, 1500), whine, notes }
  }

  private score(ctx: AudioContext, dest: AudioNode) {
    const music = gain(ctx, 0)
    const wet = gain(ctx, 0.9)
    const reverb = ctx.createConvolver()
    reverb.buffer = impulse(ctx)
    const air = filter(ctx, 'lowpass', 2200, 0.5)
    music.connect(gain(ctx, 0.7)).connect(air).connect(dest)
    music.connect(reverb).connect(wet).connect(air)
    return music
  }

  /** Each chord swells and dies away under the next, and none of them slides. */
  private shiftChord(now: number) {
    const { ctx, music } = this
    if (!ctx || !music) return
    const notes = CHORDS[this.chord % CHORDS.length]
    this.chord++
    const rest = this.chord % PLAYS === 0
    this.nextChord = now + CHORD + (rest ? RESTS : 0)
    const tone = filter(ctx, 'lowpass', 650, 0.4)
    const swell = gain(ctx, 0)
    tone.connect(swell).connect(music)
    swell.gain.setValueAtTime(0, now)
    swell.gain.linearRampToValueAtTime(1, now + 4.5)
    swell.gain.setValueAtTime(1, now + CHORD - 1)
    swell.gain.linearRampToValueAtTime(0, now + CHORD + 5)
    notes.forEach((freq, i) => {
      for (const cents of [-3, 3]) {
        const osc = ctx.createOscillator()
        osc.type = 'sine'
        osc.frequency.value = freq
        osc.detune.value = cents
        osc.connect(gain(ctx, [0.07, 0.05, 0.035, 0.025][i])).connect(tone)
        osc.start(now)
        osc.stop(now + CHORD + 5.1)
      }
    })
    if (rest) this.nextNote = this.nextChord + 5
  }

  /** A few notes on a soft piano, wandering up and down the scale, and then a pause. */
  private melody(now: number) {
    const { ctx, music } = this
    if (!ctx || !music) return
    if (!this.phrase) this.phrase = 3 + Math.floor(Math.random() * 3)
    const step = Math.random() < 0.75 ? 1 : 2
    const way = this.note <= 1 ? 1 : this.note >= SCALE.length - 2 ? -1 : Math.random() < 0.5 ? 1 : -1
    this.note += way * step
    const loud = between(0.1, 0.15)
    for (const [times, share, seconds] of [[1, 1, 3.4], [2, 0.22, 1.7], [3, 0.06, 0.8]]) {
      const osc = ctx.createOscillator()
      osc.frequency.value = SCALE[this.note] * times
      const level = gain(ctx, 0)
      osc.connect(level).connect(music)
      level.gain.setValueAtTime(0, now)
      level.gain.linearRampToValueAtTime(loud * share, now + 0.025)
      level.gain.setTargetAtTime(0, now + 0.025, seconds / 4)
      osc.start(now)
      osc.stop(now + seconds * 1.6)
    }
    this.phrase--
    this.nextNote = now + (this.phrase ? between(0.8, 1.7) : between(5, 10))
  }
}
