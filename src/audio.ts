/** Wind, rain, traffic, footsteps and a calm music bed, mixed from the way the player is moving. */
import type { Mode } from './player.ts'

export interface Hear {
  mode: Mode
  /** Metres a second, always positive. */
  speed: number
  altitude: number
  grounded: boolean
  moving: boolean
  running: boolean
}

const FADE = 0.38
const STEP_WALK = 0.78
const STEP_RUN = 1.28
const CHORDS: number[][] = [
  [146.83, 220.0, 261.63, 329.63],
  [130.81, 196.0, 246.94, 329.63],
  [116.54, 174.61, 220.0, 293.66],
  [110.0, 164.81, 220.0, 261.63],
]
const SCALE = [220.0, 246.94, 261.63, 293.66, 329.63, 349.23, 392.0, 440.0]

function clamp(value: number, low: number, high: number) {
  return Math.min(high, Math.max(low, value))
}

function noise(ctx: AudioContext, seconds: number, pink: boolean) {
  const n = Math.floor(ctx.sampleRate * seconds)
  const buffer = ctx.createBuffer(1, n, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0
  for (let i = 0; i < n; i++) {
    const white = Math.random() * 2 - 1
    if (!pink) {
      data[i] = white
      continue
    }
    b0 = 0.99886 * b0 + white * 0.0555179
    b1 = 0.99332 * b1 + white * 0.0750759
    b2 = 0.969 * b2 + white * 0.153852
    b3 = 0.8665 * b3 + white * 0.3104856
    b4 = 0.55 * b4 + white * 0.5329522
    b5 = -0.7616 * b5 - white * 0.016898
    data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11
    b6 = white * 0.115926
  }
  return buffer
}

function impulse(ctx: AudioContext) {
  const seconds = 2.6
  const n = Math.floor(ctx.sampleRate * seconds)
  const buffer = ctx.createBuffer(2, n, ctx.sampleRate)
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c)
    for (let i = 0; i < n; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2.3
  }
  return buffer
}

function loop(ctx: AudioContext, buffer: AudioBuffer) {
  const source = ctx.createBufferSource()
  source.buffer = buffer
  source.loop = true
  source.start()
  return source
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

/** A looping noise bed with its own filter and gain. */
interface Bed {
  gain: GainNode
  filter: BiquadFilterNode
}

export class Soundscape {
  muted: boolean
  private onMute: (muted: boolean) => void
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private music: GainNode | null = null
  private wind: Bed | null = null
  private traffic: Bed | null = null
  private rain: Bed | null = null
  private engine: { gain: GainNode; filter: BiquadFilterNode; osc: OscillatorNode; rumble: OscillatorNode } | null = null
  private stride: GainNode | null = null
  private cloth: Bed | null = null
  private walkStep: AudioBuffer | null = null
  private runStep: AudioBuffer | null = null
  private pads: { osc: OscillatorNode; detune: OscillatorNode; gain: GainNode }[] = []
  private chord = 0
  private nextChord = 0
  private nextNote = 0
  private nextPass = 0
  private travelled = 0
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
    fade(this.master.gain, muted ? 0 : 0.72, this.ctx.currentTime, 0.25)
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
    const compress = ctx.createDynamicsCompressor()
    compress.threshold.value = -18
    compress.knee.value = 12
    compress.ratio.value = 3
    compress.attack.value = 0.01
    compress.release.value = 0.18
    master.connect(compress).connect(ctx.destination)
    fade(master.gain, this.muted ? 0 : 0.72, ctx.currentTime, 1.4)

    const pink = noise(ctx, 3.2, true)
    const white = noise(ctx, 2.4, false)
    this.wind = this.bed(ctx, pink, master, 'bandpass', 700, 0.55)
    this.traffic = this.bed(ctx, pink, master, 'lowpass', 280, 0.6)
    this.rain = this.bed(ctx, white, master, 'bandpass', 2600, 0.3)
    this.cloth = this.bed(ctx, white, master, 'highpass', 1800, 0.5)
    this.stride = gain(ctx, 0)
    this.stride.connect(master)
    this.walkStep = this.step(ctx, false)
    this.runStep = this.step(ctx, true)
    this.engine = this.motor(ctx, master)
    this.music = this.score(ctx, master)
    this.nextChord = ctx.currentTime + 0.2
    this.nextNote = ctx.currentTime + 2.4
    this.nextPass = ctx.currentTime + 1.2
    void ctx.resume()
  }

  /** `rain` goes from 0 to 1, and `breeze` is the wind in metres a second. */
  update(dt: number, hear: Hear, rain = 0, breeze = 0) {
    const ctx = this.ctx
    if (!ctx || !this.wind || !this.traffic || !this.rain || !this.engine || !this.stride || !this.cloth || !this.music) return
    const now = ctx.currentTime
    const flying = hear.mode === 'glide' || hear.mode === 'drone'
    const driving = hear.mode === 'drive' || hear.mode === 'ride'
    const walking = hear.mode === 'walk'
    const pace = hear.speed

    const wind = flying
      ? clamp(0.08 + pace / 90 + hear.altitude / 5000, 0.08, 0.34)
      : walking ? clamp(pace / 80, 0, 0.04) : driving ? clamp(pace / 220, 0, 0.05) : 0
    fade(this.wind.gain.gain, clamp(wind + clamp((breeze - 4) / 90, 0, 0.12), 0, 0.36), now)
    fade(this.rain.gain.gain, rain * (driving ? 0.075 : 0.1), now, 1.2)
    fade(this.wind.filter.frequency, flying ? 480 + pace * 28 + hear.altitude * 0.08 : 900, now, 0.5)

    const traffic = driving ? clamp(0.07 + pace / 90, 0.07, 0.22) : walking ? 0.035 : flying ? 0.012 : 0.02
    fade(this.traffic.gain.gain, traffic, now, 0.55)
    fade(this.traffic.filter.frequency, driving ? 220 + pace * 8 : 180, now, 0.6)

    const engine = driving ? clamp(0.035 + pace / 140, 0.04, 0.16) : 0
    fade(this.engine.gain.gain, engine, now)
    fade(this.engine.filter.frequency, 280 + pace * 18, now, 0.25)
    this.engine.osc.frequency.setTargetAtTime(52 + pace * 2.6, now, 0.12)
    this.engine.rumble.frequency.setTargetAtTime(28 + pace * 1.1, now, 0.12)

    fade(this.stride.gain, walking && hear.moving && hear.grounded ? 1 : 0, now, 0.18)
    fade(this.cloth.gain.gain, walking && hear.running && hear.grounded ? 0.045 : 0, now, 0.22)

    const music = flying ? 0.13 : driving ? 0.15 : 0.2
    fade(this.music.gain, music, now, 0.8)

    if (walking && hear.moving && hear.grounded) {
      this.travelled += pace * dt
      const stride = hear.running ? STEP_RUN : STEP_WALK
      if (this.travelled >= stride) {
        this.travelled %= stride
        this.foot(hear.running)
      }
    } else this.travelled = hear.running ? STEP_RUN * 0.4 : STEP_WALK * 0.35

    if (now >= this.nextChord) this.shiftChord(now)
    if (now >= this.nextNote) this.melody(now)
    if (driving && pace > 4 && now >= this.nextPass) this.pass(now, pace)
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

  private bed(ctx: AudioContext, buffer: AudioBuffer, dest: AudioNode, type: BiquadFilterType, freq: number, q: number): Bed {
    const source = loop(ctx, buffer)
    const tone = filter(ctx, type, freq, q)
    const level = gain(ctx, 0)
    source.connect(tone).connect(level).connect(dest)
    return { gain: level, filter: tone }
  }

  private motor(ctx: AudioContext, dest: AudioNode) {
    const osc = ctx.createOscillator()
    const rumble = ctx.createOscillator()
    osc.type = 'sawtooth'
    rumble.type = 'triangle'
    osc.frequency.value = 52
    rumble.frequency.value = 28
    const mix = gain(ctx, 0.55)
    const low = gain(ctx, 0.7)
    const tone = filter(ctx, 'lowpass', 320, 0.8)
    const level = gain(ctx, 0)
    osc.connect(mix)
    rumble.connect(low).connect(mix)
    mix.connect(tone).connect(level).connect(dest)
    osc.start()
    rumble.start()
    return { gain: level, filter: tone, osc, rumble }
  }

  private score(ctx: AudioContext, dest: AudioNode) {
    const music = gain(ctx, 0)
    const dry = gain(ctx, 0.72)
    const wet = gain(ctx, 0.38)
    const reverb = ctx.createConvolver()
    reverb.buffer = impulse(ctx)
    const air = filter(ctx, 'lowpass', 1800, 0.5)
    music.connect(dry).connect(air).connect(dest)
    music.connect(reverb).connect(wet).connect(air)
    for (let i = 0; i < 4; i++) {
      const osc = ctx.createOscillator()
      const detune = ctx.createOscillator()
      osc.type = 'sine'
      detune.type = 'triangle'
      osc.frequency.value = CHORDS[0][i]
      detune.frequency.value = CHORDS[0][i]
      detune.detune.value = 7
      const voice = gain(ctx, 0.045)
      const tone = filter(ctx, 'lowpass', 900, 0.6)
      osc.connect(voice)
      detune.connect(voice)
      voice.connect(tone).connect(music)
      osc.start()
      detune.start()
      this.pads.push({ osc, detune, gain: voice })
    }
    return music
  }

  private step(ctx: AudioContext, run: boolean) {
    const dur = run ? 0.12 : 0.15
    const n = Math.floor(ctx.sampleRate * dur)
    const buffer = ctx.createBuffer(1, n, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < n; i++) {
      const t = i / ctx.sampleRate
      const thump = Math.sin(2 * Math.PI * (run ? 92 : 74) * t) * Math.exp(-t * 40)
      const grit = (Math.random() * 2 - 1) * Math.exp(-t * (run ? 52 : 36))
      data[i] = thump * (run ? 0.62 : 0.48) + grit * (run ? 0.34 : 0.2)
    }
    return buffer
  }

  private foot(run: boolean) {
    const ctx = this.ctx
    const buffer = run ? this.runStep : this.walkStep
    if (!ctx || !buffer || !this.stride) return
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.playbackRate.value = 0.92 + Math.random() * 0.16
    const level = gain(ctx, (run ? 0.22 : 0.14) * (0.86 + Math.random() * 0.22))
    source.connect(level).connect(this.stride)
    source.start()
  }

  private shiftChord(now: number) {
    this.chord = (this.chord + 1) % CHORDS.length
    const notes = CHORDS[this.chord]
    this.pads.forEach((pad, i) => {
      pad.osc.frequency.setTargetAtTime(notes[i], now, 1.6)
      pad.detune.frequency.setTargetAtTime(notes[i], now, 1.6)
    })
    this.nextChord = now + 8.5
  }

  private melody(now: number) {
    const ctx = this.ctx
    if (!ctx || !this.music) return
    const osc = ctx.createOscillator()
    osc.type = 'sine'
    osc.frequency.value = SCALE[Math.floor(Math.random() * SCALE.length)] * (Math.random() < 0.35 ? 0.5 : 1)
    const level = gain(ctx, 0)
    const tone = filter(ctx, 'lowpass', 1400, 0.7)
    osc.connect(tone).connect(level).connect(this.music)
    level.gain.setValueAtTime(0, now)
    level.gain.linearRampToValueAtTime(0.035, now + 0.8)
    level.gain.linearRampToValueAtTime(0, now + 3.6)
    osc.start(now)
    osc.stop(now + 3.8)
    this.nextNote = now + 3.2 + Math.random() * 3.4
  }

  private pass(now: number, pace: number) {
    const ctx = this.ctx
    if (!ctx || !this.master) return
    const source = ctx.createBufferSource()
    source.buffer = noise(ctx, 0.9, true)
    const tone = filter(ctx, 'bandpass', 420 + pace * 10, 1.4)
    const level = gain(ctx, 0)
    const pan = ctx.createStereoPanner()
    pan.pan.value = Math.random() < 0.5 ? -0.7 : 0.7
    source.connect(tone).connect(level).connect(pan).connect(this.master)
    const peak = 0.05 + Math.min(pace, 30) * 0.002
    level.gain.setValueAtTime(0, now)
    level.gain.linearRampToValueAtTime(peak, now + 0.18)
    level.gain.linearRampToValueAtTime(0, now + 0.85)
    tone.frequency.setValueAtTime(700 + pace * 8, now)
    tone.frequency.exponentialRampToValueAtTime(180, now + 0.85)
    source.start(now)
    source.stop(now + 0.9)
    this.nextPass = now + 1.4 + Math.random() * 2.6
  }
}
