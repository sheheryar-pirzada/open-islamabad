/** Live and cached weather for Islamabad. Not wired into the scene yet. */
import { PLACE } from './place.ts'

export const WEATHER_CODES: Record<number, string> = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Depositing rime fog',
  51: 'Light drizzle',
  53: 'Moderate drizzle',
  55: 'Dense drizzle',
  56: 'Light freezing drizzle',
  57: 'Dense freezing drizzle',
  61: 'Slight rain',
  63: 'Moderate rain',
  65: 'Heavy rain',
  66: 'Light freezing rain',
  67: 'Heavy freezing rain',
  71: 'Slight snowfall',
  73: 'Moderate snowfall',
  75: 'Heavy snowfall',
  77: 'Snow grains',
  80: 'Slight rain showers',
  81: 'Moderate rain showers',
  82: 'Violent rain showers',
  85: 'Slight snow showers',
  86: 'Heavy snow showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm with slight hail',
  97: 'Heavy thunderstorm',
  99: 'Thunderstorm with heavy hail',
}

export type WeatherKind =
  | 'clear' | 'cloud' | 'fog' | 'drizzle' | 'rain' | 'snow' | 'storm'

export interface WeatherNow {
  time: string
  temperature: number
  humidity: number
  dewPoint: number
  precipitation: number
  rain: number
  weatherCode: number
  weather: string
  kind: WeatherKind
  cloudCover: number
  cloudLow: number
  cloudMid: number
  cloudHigh: number
  visibility: number
  windSpeed: number
  windDirection: number
  windGusts: number
  pressure: number
  isDay: boolean
  radiation: number
  directRadiation: number
  diffuseRadiation: number
}

export interface WeatherHour extends WeatherNow {
  precipitationProbability: number
}

export interface WeatherDay {
  date: string
  weatherCode: number
  weather: string
  kind: WeatherKind
  temperatureMax: number
  temperatureMin: number
  precipitation: number
  rain: number
  precipitationHours: number
  sunrise: string
  sunset: string
  daylight: number
  sunshine: number
  windMax: number
  windDirection: number
  radiation: number
}

export interface WeatherReport {
  source: 'live' | 'cache'
  fetchedAt: string
  latitude: number
  longitude: number
  elevation: number
  timezone: string
  utcOffsetSeconds: number
  current: WeatherNow
  hourly: WeatherHour[]
  daily: WeatherDay[]
}

export interface ClimateMonth {
  month: number
  temperatureMax: number
  temperatureMin: number
  temperatureMean: number
  precipitation: number
  rainDays: number
  sunshineHours: number
  windMax: number
}

export interface ClimateNormals {
  place: string
  latitude: number
  longitude: number
  elevation: number
  period: [number, number]
  source: string
  months: ClimateMonth[]
}

const CURRENT = [
  'temperature_2m', 'relative_humidity_2m', 'dew_point_2m', 'precipitation', 'rain',
  'weather_code', 'cloud_cover', 'cloud_cover_low', 'cloud_cover_mid', 'cloud_cover_high',
  'visibility', 'wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m', 'pressure_msl',
  'is_day', 'shortwave_radiation_instant', 'direct_radiation_instant', 'diffuse_radiation_instant',
]
const HOURLY = [
  ...CURRENT.filter((name) => !name.endsWith('_instant')),
  'precipitation_probability',
  'shortwave_radiation', 'direct_radiation', 'diffuse_radiation',
]
const DAILY = [
  'weather_code', 'temperature_2m_max', 'temperature_2m_min', 'precipitation_sum', 'rain_sum',
  'precipitation_hours', 'sunrise', 'sunset', 'daylight_duration', 'sunshine_duration',
  'wind_speed_10m_max', 'wind_direction_10m_dominant', 'shortwave_radiation_sum',
]

export function weatherKind(code: number): WeatherKind {
  if (code === 45 || code === 48) return 'fog'
  if (code >= 51 && code <= 57) return 'drizzle'
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'rain'
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow'
  if (code >= 95) return 'storm'
  if (code >= 2) return 'cloud'
  return 'clear'
}

export function forecastUrl(): string {
  const q = new URLSearchParams({
    latitude: String(PLACE.latitude),
    longitude: String(PLACE.longitude),
    timezone: PLACE.timezone,
    forecast_days: '7',
    wind_speed_unit: 'kmh',
    current: CURRENT.join(','),
    hourly: HOURLY.join(','),
    daily: DAILY.join(','),
  })
  return `https://api.open-meteo.com/v1/forecast?${q}`
}

function num(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function readNow(row: Record<string, unknown>, instant: boolean): WeatherNow {
  const code = num(row.weather_code)
  return {
    time: String(row.time ?? ''),
    temperature: num(row.temperature_2m),
    humidity: num(row.relative_humidity_2m),
    dewPoint: num(row.dew_point_2m),
    precipitation: num(row.precipitation),
    rain: num(row.rain),
    weatherCode: code,
    weather: WEATHER_CODES[code] ?? `Code ${code}`,
    kind: weatherKind(code),
    cloudCover: num(row.cloud_cover),
    cloudLow: num(row.cloud_cover_low),
    cloudMid: num(row.cloud_cover_mid),
    cloudHigh: num(row.cloud_cover_high),
    visibility: num(row.visibility, 20000),
    windSpeed: num(row.wind_speed_10m),
    windDirection: num(row.wind_direction_10m),
    windGusts: num(row.wind_gusts_10m),
    pressure: num(row.pressure_msl),
    isDay: num(row.is_day) === 1,
    radiation: num(instant ? row.shortwave_radiation_instant : row.shortwave_radiation),
    directRadiation: num(instant ? row.direct_radiation_instant : row.direct_radiation),
    diffuseRadiation: num(instant ? row.diffuse_radiation_instant : row.diffuse_radiation),
  }
}

function series(block: Record<string, unknown>, key: string): unknown[] {
  const value = block[key]
  return Array.isArray(value) ? value : []
}

export function parseForecast(raw: Record<string, unknown>, source: WeatherReport['source']): WeatherReport {
  const current = (raw.current ?? {}) as Record<string, unknown>
  const hourly = (raw.hourly ?? {}) as Record<string, unknown>
  const daily = (raw.daily ?? {}) as Record<string, unknown>
  const hours = series(hourly, 'time').map((time, i) => {
    const row: Record<string, unknown> = { time }
    for (const key of HOURLY) row[key] = series(hourly, key)[i]
    return { ...readNow(row, false), precipitationProbability: num(row.precipitation_probability) }
  })
  const days = series(daily, 'time').map((date, i) => {
    const code = num(series(daily, 'weather_code')[i])
    return {
      date: String(date),
      weatherCode: code,
      weather: WEATHER_CODES[code] ?? `Code ${code}`,
      kind: weatherKind(code),
      temperatureMax: num(series(daily, 'temperature_2m_max')[i]),
      temperatureMin: num(series(daily, 'temperature_2m_min')[i]),
      precipitation: num(series(daily, 'precipitation_sum')[i]),
      rain: num(series(daily, 'rain_sum')[i]),
      precipitationHours: num(series(daily, 'precipitation_hours')[i]),
      sunrise: String(series(daily, 'sunrise')[i] ?? ''),
      sunset: String(series(daily, 'sunset')[i] ?? ''),
      daylight: num(series(daily, 'daylight_duration')[i]),
      sunshine: num(series(daily, 'sunshine_duration')[i]),
      windMax: num(series(daily, 'wind_speed_10m_max')[i]),
      windDirection: num(series(daily, 'wind_direction_10m_dominant')[i]),
      radiation: num(series(daily, 'shortwave_radiation_sum')[i]),
    }
  })
  return {
    source,
    fetchedAt: new Date().toISOString(),
    latitude: num(raw.latitude, PLACE.latitude),
    longitude: num(raw.longitude, PLACE.longitude),
    elevation: num(raw.elevation, PLACE.elevation),
    timezone: String(raw.timezone ?? PLACE.timezone),
    utcOffsetSeconds: num(raw.utc_offset_seconds, 18000),
    current: readNow(current, true),
    hourly: hours,
    daily: days,
  }
}

async function readJson(url: string): Promise<Record<string, unknown>> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Weather request failed (${res.status})`)
  const data = await res.json() as Record<string, unknown>
  if (data.error) throw new Error(String(data.reason ?? 'Weather request failed'))
  return data
}

/** Live Open-Meteo forecast, or the last snapshot from `npm run weather`. */
export async function loadWeather(): Promise<WeatherReport> {
  try {
    return parseForecast(await readJson(forecastUrl()), 'live')
  } catch (liveError) {
    try {
      const cached = await readJson(`${import.meta.env.BASE_URL}weather/forecast.json`)
      return parseForecast(cached, 'cache')
    } catch {
      throw liveError
    }
  }
}

export async function loadClimate(): Promise<ClimateNormals> {
  const res = await fetch(`${import.meta.env.BASE_URL}weather/climate.json`)
  if (!res.ok || res.headers.get('content-type')?.includes('text/html')) {
    throw new Error('Missing climate file. Run "npm run weather" first.')
  }
  return res.json() as Promise<ClimateNormals>
}

/** Hourly sample nearest to `date`, for later day-cycle work. */
export function weatherAt(report: WeatherReport, date = new Date()): WeatherHour | WeatherNow {
  if (!report.hourly.length) return report.current
  const t = date.getTime()
  let best = report.hourly[0]
  let gap = Infinity
  for (const hour of report.hourly) {
    const stamp = Date.parse(hour.time.length === 16 ? `${hour.time}:00+05:00` : hour.time)
    const d = Math.abs(stamp - t)
    if (d < gap) [best, gap] = [hour, d]
  }
  return best
}
