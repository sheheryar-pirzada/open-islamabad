/** Islamabad clock, seasons, and sun/moon position. The scene follows it in atmosphere.ts. */
import { PLACE } from './place.ts'

const RAD = Math.PI / 180
const DEG = 180 / Math.PI

export type Season = 'winter' | 'spring' | 'summer' | 'monsoon' | 'autumn'
export type SkyPhase = 'night' | 'astronomical' | 'nautical' | 'civil' | 'golden' | 'day'

export interface LocalTime {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
  weekday: string
  iso: string
}

export interface SkyBody {
  /** Degrees above the horizon, with atmospheric refraction. */
  elevation: number
  /** Geometric elevation, without refraction. */
  elevationGeometric: number
  /** Compass degrees, 0 north, 90 east. */
  azimuth: number
  declination: number
  distanceKm: number
}

export interface MoonSky extends SkyBody {
  /** 0 new, 0.5 full, 1 new again. */
  phase: number
  illumination: number
  /** Bright limb angle, radians, 0 = right, clockwise. */
  angle: number
}

export interface DayTimes {
  date: string
  sunrise: Date | null
  sunset: Date | null
  solarNoon: Date
  civilDawn: Date | null
  civilDusk: Date | null
  nauticalDawn: Date | null
  nauticalDusk: Date | null
  astronomicalDawn: Date | null
  astronomicalDusk: Date | null
}

const localFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: PLACE.timezone,
  weekday: 'short',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

function partsOf(date: Date): Record<string, string> {
  const parts: Record<string, string> = {}
  for (const part of localFormat.formatToParts(date)) {
    if (part.type !== 'literal') parts[part.type] = part.value
  }
  return parts
}

/** Wall-clock time in Islamabad, independent of the player's timezone. */
export function localTime(date = new Date()): LocalTime {
  const p = partsOf(date)
  const year = Number(p.year)
  const month = Number(p.month)
  const day = Number(p.day)
  const hour = Number(p.hour)
  const minute = Number(p.minute)
  const second = Number(p.second)
  const pad = (n: number) => String(n).padStart(2, '0')
  return {
    year, month, day, hour, minute, second,
    weekday: p.weekday,
    iso: `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:${pad(second)}`,
  }
}

export function seasonOf(month: number): Season {
  if (month === 12 || month <= 2) return 'winter'
  if (month <= 4) return 'spring'
  if (month <= 6) return 'summer'
  if (month <= 9) return 'monsoon'
  return 'autumn'
}

export function skyPhase(elevation: number): SkyPhase {
  if (elevation >= 6) return 'day'
  if (elevation >= -0.833) return 'golden'
  if (elevation >= -6) return 'civil'
  if (elevation >= -12) return 'nautical'
  if (elevation >= -18) return 'astronomical'
  return 'night'
}

/** World axes: x east, y up, z south. */
export function skyDirection(azimuth: number, elevation: number): [number, number, number] {
  const az = azimuth * RAD
  const el = elevation * RAD
  const c = Math.cos(el)
  return [Math.sin(az) * c, Math.sin(el), -Math.cos(az) * c]
}

function julian(date: Date): number {
  return date.getTime() / 86400000 + 2440587.5
}

function julianCentury(jd: number): number {
  return (jd - 2451545) / 36525
}

function wrap360(deg: number): number {
  return ((deg % 360) + 360) % 360
}

function refraction(elevation: number): number {
  if (elevation > 85) return 0
  const t = Math.tan(elevation * RAD)
  let arcsec: number
  if (elevation > 5) arcsec = 58.1 / t - 0.07 / t ** 3 + 0.000086 / t ** 5
  else if (elevation > -0.575) {
    arcsec = 1735 + elevation * (-518.2 + elevation * (103.4 + elevation * (-12.79 + elevation * 0.711)))
  } else arcsec = -20.774 / t
  return arcsec / 3600
}

interface Solar {
  declination: number
  eqTime: number
  distanceKm: number
}

/** NOAA solar calculator terms. */
function solarTerms(date: Date): Solar {
  const t = julianCentury(julian(date))
  const L0 = wrap360(280.46646 + t * (36000.76983 + t * 0.0003032))
  const M = 357.52911 + t * (35999.05029 - 0.0001537 * t)
  const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t)
  const C = Math.sin(M * RAD) * (1.914602 - t * (0.004817 + 0.000014 * t))
    + Math.sin(2 * M * RAD) * (0.019993 - 0.000101 * t)
    + Math.sin(3 * M * RAD) * 0.000289
  const omega = 125.04 - 1934.136 * t
  const lambda = L0 + C - 0.00569 - 0.00478 * Math.sin(omega * RAD)
  const eps0 = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60
  const eps = eps0 + 0.00256 * Math.cos(omega * RAD)
  const declination = Math.asin(Math.sin(eps * RAD) * Math.sin(lambda * RAD)) * DEG
  const y = Math.tan((eps / 2) * RAD) ** 2
  const eqTime = 4 * DEG * (
    y * Math.sin(2 * L0 * RAD)
    - 2 * e * Math.sin(M * RAD)
    + 4 * e * y * Math.sin(M * RAD) * Math.cos(2 * L0 * RAD)
    - 0.5 * y * y * Math.sin(4 * L0 * RAD)
    - 1.25 * e * e * Math.sin(2 * M * RAD)
  )
  const distanceKm = 149598000 * (1.00014 - e * Math.cos(M * RAD) - 0.00014 * Math.cos(2 * M * RAD))
  return { declination, eqTime, distanceKm }
}

function hourAngle(date: Date, lon: number, eqTime: number): number {
  const utc = date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60 + date.getUTCMilliseconds() / 60000
  const solar = (utc + eqTime + 4 * lon + 1440) % 1440
  const ha = solar / 4 - 180
  return ha < -180 ? ha + 360 : ha
}

export function sunAt(date = new Date(), lat: number = PLACE.latitude, lon: number = PLACE.longitude): SkyBody {
  const { declination, eqTime, distanceKm } = solarTerms(date)
  const ha = hourAngle(date, lon, eqTime)
  const latR = lat * RAD
  const decR = declination * RAD
  const haR = ha * RAD
  const cosZenith = Math.min(1, Math.max(-1,
    Math.sin(latR) * Math.sin(decR) + Math.cos(latR) * Math.cos(decR) * Math.cos(haR)))
  const zenith = Math.acos(cosZenith) * DEG
  const elevationGeometric = 90 - zenith
  const elevation = elevationGeometric + refraction(elevationGeometric)
  const denom = Math.cos(latR) * Math.sin(zenith * RAD)
  let azimuth: number
  if (Math.abs(denom) > 1e-6) {
    const cosine = Math.min(1, Math.max(-1, (Math.sin(latR) * Math.cos(zenith * RAD) - Math.sin(decR)) / denom))
    const az = Math.acos(cosine) * DEG
    azimuth = ha > 0 ? wrap360(az + 180) : wrap360(540 - az)
  } else azimuth = lat > 0 ? 180 : 0
  return { elevation, elevationGeometric, azimuth, declination, distanceKm }
}

function utcFromSolarMinutes(year: number, month: number, day: number, minutes: number, lon: number, eqTime: number): Date {
  const utc = minutes - eqTime - 4 * lon
  return new Date(Date.UTC(year, month - 1, day, 0, 0, 0) + utc * 60000)
}

function solarEvent(
  year: number, month: number, day: number, zenith: number, rising: boolean,
  lat: number, lon: number,
): Date | null {
  const noonGuess = new Date(Date.UTC(year, month - 1, day, 12, 0, 0) - lon * 4 * 60000)
  let { declination, eqTime } = solarTerms(noonGuess)
  const latR = lat * RAD
  const decR = declination * RAD
  const cosHa = Math.cos(zenith * RAD) / (Math.cos(latR) * Math.cos(decR)) - Math.tan(latR) * Math.tan(decR)
  if (cosHa < -1 || cosHa > 1) return null
  const ha = Math.acos(cosHa) * DEG
  const minutes = 720 + (rising ? -4 * ha : 4 * ha)
  let when = utcFromSolarMinutes(year, month, day, minutes, lon, eqTime)
  ;({ declination, eqTime } = solarTerms(when))
  const dec2 = declination * RAD
  const cosHa2 = Math.cos(zenith * RAD) / (Math.cos(latR) * Math.cos(dec2)) - Math.tan(latR) * Math.tan(dec2)
  if (cosHa2 < -1 || cosHa2 > 1) return null
  const ha2 = Math.acos(cosHa2) * DEG
  when = utcFromSolarMinutes(year, month, day, 720 + (rising ? -4 * ha2 : 4 * ha2), lon, eqTime)
  return when
}

/** Sunrise, sunset and twilight for an Islamabad calendar day. */
export function dayTimes(
  date = new Date(),
  lat: number = PLACE.latitude,
  lon: number = PLACE.longitude,
): DayTimes {
  const local = localTime(date)
  const { year, month, day } = local
  const pad = (n: number) => String(n).padStart(2, '0')
  const noonGuess = new Date(Date.UTC(year, month - 1, day, 12, 0, 0) - lon * 4 * 60000)
  const { eqTime } = solarTerms(noonGuess)
  return {
    date: `${year}-${pad(month)}-${pad(day)}`,
    sunrise: solarEvent(year, month, day, 90.833, true, lat, lon),
    sunset: solarEvent(year, month, day, 90.833, false, lat, lon),
    solarNoon: utcFromSolarMinutes(year, month, day, 720, lon, eqTime),
    civilDawn: solarEvent(year, month, day, 96, true, lat, lon),
    civilDusk: solarEvent(year, month, day, 96, false, lat, lon),
    nauticalDawn: solarEvent(year, month, day, 102, true, lat, lon),
    nauticalDusk: solarEvent(year, month, day, 102, false, lat, lon),
    astronomicalDawn: solarEvent(year, month, day, 108, true, lat, lon),
    astronomicalDusk: solarEvent(year, month, day, 108, false, lat, lon),
  }
}

function eclipticToEquatorial(lon: number, lat: number, days: number): { ra: number; dec: number } {
  const e = (23.4397 - 0.0000004 * days) * RAD
  const ra = Math.atan2(Math.sin(lon) * Math.cos(e) - Math.tan(lat) * Math.sin(e), Math.cos(lon))
  const dec = Math.asin(Math.sin(lat) * Math.cos(e) + Math.cos(lat) * Math.sin(e) * Math.sin(lon))
  return { ra, dec }
}

function sidereal(date: Date, lon: number): number {
  const d = julian(date) - 2451545
  return (280.16 + 360.9856235 * d + lon) * RAD
}

/** Moon position and phase, after SunCalc / Meeus, good enough for lighting. */
export function moonAt(date = new Date(), lat: number = PLACE.latitude, lon: number = PLACE.longitude): MoonSky {
  const d = julian(date) - 2451545
  const L = RAD * (218.316 + 13.176396 * d)
  const M = RAD * (134.963 + 13.064993 * d)
  const F = RAD * (93.272 + 13.229350 * d)
  const l = L + RAD * 6.289 * Math.sin(M)
  const b = RAD * 5.128 * Math.sin(F)
  const distanceKm = 385001 - 20905 * Math.cos(M)
  const { ra, dec } = eclipticToEquatorial(l, b, d)
  const H = sidereal(date, lon) - ra
  const latR = lat * RAD
  const elevationGeometric = Math.asin(
    Math.sin(latR) * Math.sin(dec) + Math.cos(latR) * Math.cos(dec) * Math.cos(H),
  ) * DEG
  const azimuth = wrap360(Math.atan2(
    Math.sin(H),
    Math.cos(H) * Math.sin(latR) - Math.tan(dec) * Math.cos(latR),
  ) * DEG + 180)
  const elevation = elevationGeometric + refraction(elevationGeometric)

  const sun = solarTerms(date)
  const sunLon = (() => {
    const t = julianCentury(julian(date))
    const L0 = wrap360(280.46646 + t * (36000.76983 + t * 0.0003032))
    const Msun = 357.52911 + t * (35999.05029 - 0.0001537 * t)
    const C = Math.sin(Msun * RAD) * (1.914602 - t * (0.004817 + 0.000014 * t))
      + Math.sin(2 * Msun * RAD) * (0.019993 - 0.000101 * t)
      + Math.sin(3 * Msun * RAD) * 0.000289
    return (L0 + C) * RAD
  })()
  const phi = Math.acos(
    Math.sin(sun.declination * RAD) * Math.sin(dec)
    + Math.cos(sun.declination * RAD) * Math.cos(dec) * Math.cos(sunLon - ra),
  )
  const inc = Math.atan2(149598000 * Math.sin(phi), distanceKm - 149598000 * Math.cos(phi))
  const angle = Math.atan2(
    Math.cos(sun.declination * RAD) * Math.sin(sunLon - ra),
    Math.sin(sun.declination * RAD) * Math.cos(dec)
      - Math.cos(sun.declination * RAD) * Math.sin(dec) * Math.cos(sunLon - ra),
  )
  const illumination = (1 + Math.cos(inc)) / 2
  const phase = 0.5 + 0.5 * inc * (angle < 0 ? -1 : 1) / Math.PI
  return {
    elevation, elevationGeometric, azimuth, declination: dec * DEG, distanceKm,
    phase, illumination, angle,
  }
}

export function skyNow(date = new Date()) {
  const local = localTime(date)
  const sun = sunAt(date)
  const moon = moonAt(date)
  return {
    local,
    season: seasonOf(local.month),
    phase: skyPhase(sun.elevationGeometric),
    sun,
    moon,
    times: dayTimes(date),
    sunDirection: skyDirection(sun.azimuth, sun.elevation),
    moonDirection: skyDirection(moon.azimuth, moon.elevation),
  }
}
