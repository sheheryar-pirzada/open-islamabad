/** The time of day and the weather over the city: light, haze, clouds, rain and wind. */
import * as THREE from 'three'
import { Clouds } from './clouds.ts'
import { DAY, GLINT, HAZE, LAMPS, POUR, SUN, TIME, WET, WIND, ZENITH } from './daylight.ts'
import { Rain, type Landing } from './rain.ts'
import { skyUniforms, type Light } from './scenery.ts'
import type { TimeChoice } from './store.ts'
import { dayTimes, localTime, moonAt, skyDirection, sunAt } from './time.ts'
import { loadWeather, WEATHER_CODES, weatherAt, weatherKind, type WeatherNow, type WeatherReport } from './weather.ts'

const { clamp, lerp, smoothstep } = THREE.MathUtils
const MINUTE = 60_000
const REFRESH = 15 * MINUTE
const STALE = 90 * MINUTE

export const TIME_CHOICES: TimeChoice[] = ['live', 'morning', 'afternoon', 'evening', 'night']
const NAMES: Record<TimeChoice, string> = { live: 'Live', morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening', night: 'Night' }
const ICONS: Record<TimeChoice, string> = {
  live: '<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>',
  morning: '<path d="M3 18h18M7 18a5 5 0 0 1 10 0"/><path d="M12 9V4m-2.5 2.5L12 4l2.5 2.5M4.5 11.5 6 13M19.5 11.5 18 13"/>',
  afternoon: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
  evening: '<path d="M3 18h18M7 18a5 5 0 0 1 10 0"/><path d="M12 4v5m-2.5-2.5L12 9l2.5-2.5M4.5 11.5 6 13M19.5 11.5 18 13"/>',
  night: '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10Z"/>',
}

/** Sky colours, sunlight and skylight for the sun's height in degrees, under a clear sky. */
const HOURS = ([
  // height, haze, zenith, sunlight, how strong, skylight, how strong, glow round the sun
  [-18, '#182236', '#0a1020', '#ff8a4a', 0, '#7f95c4', 0.62, '#000000'],
  [-9, '#26334c', '#0d1833', '#ff8a4a', 0, '#7f95c4', 0.66, '#4a2a22'],
  [-4, '#6a6a80', '#22385f', '#ff8a4a', 0, '#92a3c8', 0.85, '#a8552c'],
  [0, '#b19c98', '#41628f', '#ff8a4a', 0.25, '#b3b9cf', 1, '#c06a34'],
  [5, '#cbb9a6', '#527da9', '#ffae6b', 2.1, '#c8cfdc', 1.2, '#8a5428'],
  [14, '#c9c8c4', '#5a88b1', '#ffdcae', 2.4, '#cddcea', 1.4, '#2a1c0e'],
  [28, '#c3ced6', '#5f8db5', '#fff0d8', 2.7, '#cfe0ee', 1.5, '#000000'],
] as [number, string, string, string, number, string, number, string][]).map(([height, haze, zenith, sun, strength, sky, skylight, glow]) => ({
  height, strength, skylight,
  haze: new THREE.Color(haze), zenith: new THREE.Color(zenith), sun: new THREE.Color(sun), sky: new THREE.Color(sky), glow: new THREE.Color(glow),
}))

const RAIN: Record<number, number> = {
  51: 0.2, 53: 0.28, 55: 0.35, 56: 0.2, 57: 0.35, 61: 0.45, 63: 0.7, 65: 1, 66: 0.45, 67: 1,
  71: 0.4, 73: 0.7, 75: 1, 77: 0.4, 80: 0.45, 81: 0.7, 82: 1, 85: 0.45, 86: 1, 95: 0.85, 96: 0.9, 97: 1, 99: 1,
}

/** What the weather looks like, without the numbers that do not show. */
interface Air { cloud: number; visibility: number; rain: number; snow: number; windX: number; windZ: number }

function airOf(now: WeatherNow | null): Air {
  // With no forecast, a clear day with a light breeze.
  if (!now) return { cloud: 0.15, visibility: 50000, rain: 0, snow: 0, windX: 1.5, windZ: 1.5 }
  const { kind } = now
  let cloud = Math.max(now.cloudLow, now.cloudMid * 0.85, now.cloudHigh * 0.4, now.cloudCover * 0.4) / 100
  if (kind === 'fog') cloud = Math.max(cloud, 0.6)
  if (RAIN[now.weatherCode]) cloud = Math.max(cloud, kind === 'drizzle' ? 0.8 : 0.92)
  const visibility = kind === 'fog' ? Math.min(now.visibility, 900) : Math.max(now.visibility, 200)
  const [x, , z] = skyDirection(now.windDirection, 0) // where it blows from
  const speed = now.windSpeed / 3.6
  return { cloud, visibility, rain: RAIN[now.weatherCode] ?? 0, snow: kind === 'snow' ? 1 : 0, windX: -x * speed, windZ: -z * speed }
}

export class Atmosphere {
  readonly clouds = new Clouds()
  readonly rain = new Rain()
  choice: TimeChoice
  /** Whether the whole picture is toned at the end, fog and all, and not surface by surface. */
  finished = false
  /** What the clock over the city says, which sweeps along when another time is chosen. */
  private clock: number
  private target = 0
  private due = 0
  private report: WeatherReport | null = null
  private fetched = 0
  private now: WeatherNow | null = null
  private air = airOf(null)
  private aim = this.air
  private settled = false
  private code: number | null
  private fog: THREE.FogExp2
  private light: Light
  private onChoice: (choice: TimeChoice) => void
  private button: HTMLButtonElement | null = null

  /** `code` shows a kind of weather by its WMO number, whatever the forecast says. */
  constructor(fog: THREE.FogExp2, light: Light, choice: TimeChoice, code: number | null, onChoice: (choice: TimeChoice) => void) {
    this.fog = fog
    this.light = light
    this.choice = choice
    this.code = code !== null && code in WEATHER_CODES ? code : null
    this.onChoice = onChoice
    this.aimAt()
    this.clock = this.target
    void this.fetch()
    setInterval(() => void this.fetch(), REFRESH)
  }

  mount(host: HTMLElement) {
    const button = this.button = document.createElement('button')
    button.type = 'button'
    button.className = 'sound'
    button.onclick = () => {
      button.blur()
      this.next()
    }
    host.append(button)
    this.paint()
  }

  /** On to the next time of day, and round to live again. */
  next() {
    this.choice = TIME_CHOICES[(TIME_CHOICES.indexOf(this.choice) + 1) % TIME_CHOICES.length]
    this.onChoice(this.choice)
    this.aimAt()
    this.paint()
  }

  /** The time, and the weather if it is known. */
  get text(): { time: string; weather: string } {
    const { hour, minute } = localTime(new Date(this.clock))
    const time = `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'am' : 'pm'}`
    const { now } = this
    const kind = this.code !== null ? WEATHER_CODES[this.code] : now?.weather
    return { time, weather: [now && `${Math.round(now.temperature)}°`, kind].filter(Boolean).join(' ') }
  }

  /** `open` is whether there is sky, and not a roof, over the camera, and `land` is what the rain falls on. */
  update(dt: number, camera: THREE.Vector3, open: boolean, land: Landing) {
    this.due -= dt
    if (this.due <= 0) this.aimAt()
    const gap = this.target - this.clock
    this.clock = Math.abs(gap) < 2000 ? this.target : this.clock + gap * (1 - Math.exp(-dt * 2.2))
    const ease = this.settled ? 1 - Math.exp(-dt * 0.9) : 1
    const { air, aim } = this
    for (const key of Object.keys(air) as (keyof Air)[]) {
      // Haze is judged by how much there is of it, not by the distance.
      air[key] = key === 'visibility' ? 1 / lerp(1 / air[key], 1 / aim[key], ease) : lerp(air[key], aim[key], ease)
    }
    const first = !this.settled
    this.settled ||= this.report !== null
    this.clouds.update(dt, camera, air.cloud, clamp(1.2 / air.visibility, 0.000038, 0.006), air.windX, air.windZ)
    this.shine()
    WIND.set(air.windX, air.windZ)
    TIME.value = (TIME.value + dt) % 3600
    // Soaked within half a minute, and dry again a couple of minutes after.
    const soak = clamp(this.wet * 1.6, 0, 1)
    WET.value += (soak - WET.value) * (first ? 1 : 1 - Math.exp(-dt / (soak > WET.value ? 12 : 60)))
    const { drift } = skyUniforms
    drift.value.x += air.windX * dt * 0.0012
    drift.value.y += air.windZ * dt * 0.0012
    POUR.value = this.wet
    this.rain.update(dt, camera, open ? air.rain : 0, air.snow, air.windX, air.windZ, land)
  }

  /** The time of day, from 0 to 24. */
  get hour(): number {
    const { hour, minute } = localTime(new Date(this.clock))
    return hour + minute / 60
  }

  /** Metres a second. */
  get wind() {
    return Math.hypot(this.air.windX, this.air.windZ)
  }

  get wet() {
    return this.air.rain * (1 - this.air.snow)
  }

  /** How far hot roads make the air above them shimmer, 0 to 1. */
  get heat() {
    return smoothstep(this.now?.temperature ?? 20, 31, 41) * smoothstep(SUN.y, 0.25, 0.6) * (1 - WET.value) * (1 - this.air.cloud ** 1.6)
  }

  /** How far fog and rain call for headlights in the daytime, 0 to 1. */
  get dim() {
    return Math.max(smoothstep(1 / this.air.visibility, 1 / 5000, 1 / 1500), smoothstep(this.air.rain, 0.3, 0.8) * 0.8)
  }

  private async fetch() {
    try {
      this.report = await loadWeather()
      this.fetched = Date.now()
      this.aimAt()
    } catch (error) {
      console.warn('No weather, so the sky stays clear.', error)
    }
  }

  private aimAt() {
    this.due = 5
    const today = new Date()
    this.target = this.timeOf(today)
    const { report, target } = this
    this.now = null
    if (report) {
      if (this.choice === 'live' && report.source === 'live' && today.getTime() - this.fetched < STALE) this.now = report.current
      else {
        const hour = weatherAt(report, new Date(target))
        // A forecast saved some days ago says nothing about today.
        const stamp = Date.parse(`${hour.time}:00+05:00`)
        if (Math.abs(stamp - target) < STALE) this.now = hour
      }
    }
    this.aim = airOf(this.code === null ? this.now : {
      ...(this.now ?? BLANK), weatherCode: this.code, kind: weatherKind(this.code),
      cloudCover: 0, cloudLow: [0, 15, 50, 100][this.code] ?? 60, cloudMid: 0, cloudHigh: 0,
      visibility: this.code > 50 ? 9000 : 24000,
    })
  }

  private timeOf(now: Date): number {
    if (this.choice === 'live') return now.getTime()
    const { sunrise, sunset, solarNoon } = dayTimes(now)
    const noon = solarNoon.getTime()
    const rise = sunrise?.getTime() ?? noon - 360 * MINUTE
    const set = sunset?.getTime() ?? noon + 360 * MINUTE
    return { morning: rise + 35 * MINUTE, afternoon: noon + (set - noon) * 0.35, evening: set - 32 * MINUTE, night: set + 150 * MINUTE }[this.choice]
  }

  private shine() {
    const { air, fog, light } = this
    const date = new Date(this.clock)
    const [sun, moon] = [sunAt(date), moonAt(date)]
    const height = sun.elevationGeometric
    SUN.set(...skyDirection(sun.azimuth, sun.elevation))
    skyUniforms.moon.value.set(...skyDirection(moon.azimuth, moon.elevation))

    let i = 0
    while (i < HOURS.length - 2 && height > HOURS[i + 1].height) i++
    const [a, b] = [HOURS[i], HOURS[i + 1]]
    const t = clamp((height - a.height) / (b.height - a.height), 0, 1)
    const day = smoothstep(height, -9, 14)
    const dull = air.cloud ** 1.6
    const { inside, from, lamp: shining } = this.clouds
    const thick = Math.max(smoothstep(1 / air.visibility, 1 / 9000, 1 / 1200), inside) // fog hides the sky itself, as does the inside of a cloud
    const veil = Math.max(dull, thick)
    const direct = (1 - 0.93 * dull) * (1 - 0.85 * thick)

    HAZE.lerpColors(a.haze, b.haze, t)
    ZENITH.lerpColors(a.zenith, b.zenith, t)
    // Cloud takes the colour out, and evens the sky.
    const grey = HAZE.r * 0.3 + HAZE.g * 0.55 + HAZE.b * 0.15
    HAZE.lerp(TINT.setRGB(grey * 0.93, grey * 0.98, grey * 1.04), veil * 0.85).multiplyScalar(1 - 0.28 * air.rain * day)
    ZENITH.lerp(TINT.copy(HAZE).multiplyScalar(lerp(0.72, 1, thick)), veil)

    const strength = lerp(a.strength, b.strength, t)
    GLINT.lerpColors(a.sun, b.sun, t).multiplyScalar(Math.min(strength / 2.2, 1) * direct)
    skyUniforms.glow.value.lerpColors(a.glow, b.glow, t).multiplyScalar(1 - veil)
    skyUniforms.stars.value = smoothstep(-height, 5, 14) * (1 - thick)
    skyUniforms.cloud.value = air.cloud
    skyUniforms.thick.value = thick
    // Clouds are lit by the sun when it is up, and by the sky alone when it is not.
    skyUniforms.bright.value.copy(HAZE).multiplyScalar(lerp(1.15, 0.78, dull)).add(TINT.copy(GLINT).multiplyScalar(0.28))
    skyUniforms.shade.value.copy(HAZE).lerp(ZENITH, 0.35).multiplyScalar(lerp(0.82, 0.55, dull))

    fog.color.copy(HAZE)
    if (!this.finished) filmic(fog.color)
    fog.density = Math.max(clamp(1.2 / air.visibility, 0.000038, 0.006), 0.008 * inside ** 3)
    DAY.value = lerp(0.05, 1, day) * (1 - 0.3 * dull)
    LAMPS.value = 1 - smoothstep(height, -5, 2)

    const { sun: lamp, sky } = light
    sky.color.lerpColors(a.sky, b.sky, t).lerp(TINT.set('#cfd6dc'), veil * 0.6)
    sky.intensity = lerp(a.skylight, b.skylight, t) * (1 - 0.18 * dull)
    // The moon takes over once the sun is well down, while neither gives any light.
    if (height > -3) {
      light.from.copy(SUN)
      lamp.color.lerpColors(a.sun, b.sun, t)
      lamp.intensity = strength * direct
    } else {
      light.from.copy(skyUniforms.moon.value)
      lamp.color.set('#a9bfe8')
      lamp.intensity = 0.55 * moon.illumination * smoothstep(moon.elevation, 0, 15) * smoothstep(-height, 3, 9) * direct
    }
    from.value.copy(light.from)
    // Between them the sun shines on clouds as brightly as ever, until they close.
    const open = (1 - 0.88 * smoothstep(air.cloud, 0.55, 0.95)) * (1 - 0.85 * thick)
    shining.value.copy(lamp.color).multiplyScalar(lamp.intensity / Math.PI / direct * open)
    // Keep it clear of the ground, or its shadows would run on for ever.
    light.from.y = Math.max(light.from.y, 0.07)
    light.from.normalize()
  }

  private paint() {
    if (!this.button) return
    this.button.title = `Time of day: ${NAMES[this.choice].toLowerCase()} (T)`
    this.button.setAttribute('aria-label', this.button.title)
    this.button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[this.choice]}</svg>`
  }
}

/** The renderer's ACES curve. It leaves fog alone but not the sky, so without this the hills never quite fade into it. */
function filmic(colour: THREE.Color) {
  const [r, g, b] = colour.toArray().map((v) => v / 0.6)
  const curve = (v: number) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081)
  const x = curve(0.59719 * r + 0.35458 * g + 0.04823 * b)
  const y = curve(0.076 * r + 0.90834 * g + 0.01566 * b)
  const z = curve(0.0284 * r + 0.13383 * g + 0.83777 * b)
  colour.setRGB(
    clamp(1.60475 * x - 0.53108 * y - 0.07367 * z, 0, 1),
    clamp(-0.10208 * x + 1.10813 * y - 0.00605 * z, 0, 1),
    clamp(-0.00327 * x - 0.07276 * y + 1.07602 * z, 0, 1))
}

const TINT = new THREE.Color()
const BLANK: WeatherNow = {
  time: '', temperature: 20, humidity: 50, dewPoint: 9, precipitation: 0, rain: 0, weatherCode: 0, weather: '', kind: 'clear',
  cloudCover: 0, cloudLow: 0, cloudMid: 0, cloudHigh: 0, visibility: 24000, windSpeed: 12, windDirection: 300, windGusts: 20,
  pressure: 1013, isDay: true, radiation: 0, directRadiation: 0, diffuseRadiation: 0,
}
