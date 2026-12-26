/** How the finished picture is coloured for the time of day and the weather, as film is graded. */
import * as THREE from 'three'
import { SUN, WET } from './daylight.ts'

const { lerp, smoothstep } = THREE.MathUtils

export const MOOD = {
  /** What the dark and the light parts are multiplied by. */
  low: { value: new THREE.Color(1, 1, 1) },
  high: { value: new THREE.Color(1, 1, 1) },
  /** How strong colours are, and how far apart light and dark. 1 leaves them alone. */
  depth: { value: new THREE.Vector2(1, 1) },
}

type Grade = [low: [number, number, number], high: [number, number, number], strength: number, contrast: number]
const NOON: Grade = [[0.98, 1, 1.03], [1.02, 1.005, 0.975], 1.05, 1.04]
const DAWN: Grade = [[0.93, 0.99, 1.09], [1.04, 1.01, 0.95], 1, 0.98]
const DUSK: Grade = [[0.93, 1, 1.08], [1.07, 1, 0.91], 1.1, 1.05]
const NIGHT: Grade = [[0.92, 0.98, 1.12], [1.03, 1, 0.96], 0.98, 1.05]
const RAIN: Grade = [[0.96, 1, 1.05], [0.98, 1, 1.02], 0.88, 1.03]

export function setMood() {
  const up = Math.asin(THREE.MathUtils.clamp(SUN.y, -1, 1)) * THREE.MathUtils.RAD2DEG
  const night = 1 - smoothstep(up, -9, -2)
  const low = (1 - smoothstep(up, 8, 24)) * (1 - night)
  const parts: [Grade, number][] = [[NOON, 1 - low - night], [SUN.x > 0 ? DAWN : DUSK, low], [NIGHT, night]]
  const rain = WET.value * (1 - night) * 0.8
  const mix = (of: (grade: Grade) => number) => lerp(parts.reduce((sum, [grade, share]) => sum + of(grade) * share, 0), of(RAIN), rain)
  MOOD.low.value.setRGB(mix((it) => it[0][0]), mix((it) => it[0][1]), mix((it) => it[0][2]))
  MOOD.high.value.setRGB(mix((it) => it[1][0]), mix((it) => it[1][1]), mix((it) => it[1][2]))
  MOOD.depth.value.set(mix((it) => it[2]), mix((it) => it[3]))
}
