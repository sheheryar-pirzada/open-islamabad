/** The avenues that do not look like the other main roads. */
import { nearest } from './survey.ts'

/** The middle of a road from end to end, and how far from it still counts as beside it. */
export interface Course { points: [x: number, z: number][]; within: number }
/** Which has lamps of its own. */
export const SEVENTH: Course = { points: [[2141, -288], [122, -3471]], within: 45 }
/** Constitution Avenue, which like Jinnah Avenue has pairs of lamps on its median that cross over each other. */
export const CONSTITUTION: Course = {
  points: [[4229, -1785], [3735, -2571], [3409, -3085], [3384, -3116], [3343, -3149], [3282, -3176], [3209, -3195], [3143, -3216], [3083, -3250], [3071, -3309],
    [3076, -3392], [3100, -3527], [3089, -3603], [3009, -3742], [2956, -3843], [2925, -3933], [2913, -4020], [2911, -4300], [2911, -4620], [2905, -5005]],
  within: 26,
}

/** Jinnah Avenue, from F-10 to Constitution Avenue. */
export const JINNAH: Course = {
  points: [[-3877, 1115], [-2324, 128], [-922, -765], [-231, -1192], [1035, -1977], [2027, -2599], [2864, -3128], [3063, -3245]], within: 40,
}

/** The view up Jinnah Avenue to the Presidency, which tall trees keep out of: between the carriageways, then beyond the roundabout. */
export const VIEW: Course[] = [
  { points: [[2563, -2939], [2868, -3127], [3005, -3213]], within: 8 },
  { points: [[3002, -3219], [3278, -3390]], within: 30 },
]

export const beside = ({ points, within }: Course, x: number, z: number) =>
  points.some(([bx, bz], i) => i > 0 && nearest(x, z, ...points[i - 1], bx, bz).distance < within)
