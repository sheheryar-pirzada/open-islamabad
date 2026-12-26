/** Browser storage for the last visit and a few player preferences. */
import type { Mode } from './player.ts'

const KEY = 'islamabad.save'
const MODES: Mode[] = ['walk', 'drive', 'glide', 'drone', 'fly']

export type TimeChoice = 'live' | 'morning' | 'afternoon' | 'evening' | 'night'
const TIMES: TimeChoice[] = ['live', 'morning', 'afternoon', 'evening', 'night']

export interface Prefs {
  labels: boolean
  muted: boolean
  /** The small map, which the drone goes without. */
  map: boolean
  /** Whether speed blurs the view. */
  blur: boolean
  /** Follow the clock in Islamabad, or keep to one time of day. */
  time: TimeChoice
}

export interface SavedPlace {
  mode: Mode
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
}

export interface SaveData {
  prefs: Prefs
  last: SavedPlace | null
  /** Rupees taken in fares. */
  earned: number
}

export const DEFAULT_PREFS: Prefs = { labels: true, muted: false, map: true, blur: true, time: 'live' }

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

function prefsFrom(value: unknown): Prefs {
  const prefs = { ...DEFAULT_PREFS }
  if (!value || typeof value !== 'object') return prefs
  const raw = value as Record<string, unknown>
  if (typeof raw.labels === 'boolean') prefs.labels = raw.labels
  if (typeof raw.muted === 'boolean') prefs.muted = raw.muted
  if (typeof raw.map === 'boolean') prefs.map = raw.map
  if (typeof raw.blur === 'boolean') prefs.blur = raw.blur
  if (TIMES.includes(raw.time as TimeChoice)) prefs.time = raw.time as TimeChoice
  return prefs
}

function lastFrom(value: unknown): SavedPlace | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  if (!MODES.includes(raw.mode as Mode)) return null
  if (![raw.x, raw.y, raw.z, raw.yaw, raw.pitch].every(finite)) return null
  return {
    mode: raw.mode as Mode,
    x: raw.x as number,
    y: raw.y as number,
    z: raw.z as number,
    yaw: raw.yaw as number,
    pitch: raw.pitch as number,
  }
}

function read(): SaveData {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return { prefs: { ...DEFAULT_PREFS }, last: null, earned: 0 }
    const data = JSON.parse(raw) as Record<string, unknown>
    return { prefs: prefsFrom(data.prefs), last: lastFrom(data.last), earned: finite(data.earned) && data.earned > 0 ? Math.round(data.earned) : 0 }
  } catch {
    return { prefs: { ...DEFAULT_PREFS }, last: null, earned: 0 }
  }
}

function write(data: SaveData) {
  try {
    localStorage.setItem(KEY, JSON.stringify(data))
  } catch {
    // Private mode or a full disk should not stop the game.
  }
}

export const store = {
  load: read,
  savePrefs(prefs: Prefs) {
    const data = read()
    data.prefs = prefsFrom(prefs)
    write(data)
  },
  saveEarned(earned: number) {
    write({ ...read(), earned })
  },
  saveLast(last: SavedPlace) {
    const data = read()
    data.last = lastFrom(last)
    write(data)
  },
}
