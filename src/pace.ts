/** Draws fewer pixels where the graphics card cannot keep up. */
const FRAMES = 90 // looked at together
const SLOW = 1 / 42 // seconds a frame

export class Pace {
  /** Share of the full sharpness, 1 at best. */
  scale = 1
  private times: number[] = []
  private before = 0
  private given = false
  private change: () => void

  constructor(change: () => void) {
    this.change = change
  }

  /** Count a frame. `steady` is false while the city is loading, which is slow for other reasons. */
  frame(seconds: number, steady: boolean) {
    if (this.given) return
    if (!steady || seconds > 0.25) {
      this.times.length = 0
      return
    }
    if (this.times.push(seconds) < FRAMES) return
    const middle = this.times.sort((a, b) => a - b)[FRAMES >> 1]
    this.times.length = 0
    if (this.before && middle > this.before * 0.92) {
      // Fewer pixels did not help, as when a laptop is saving power, so have them back.
      this.scale = Math.min(1, this.scale / 0.8)
      this.given = true
      this.change()
      return
    }
    this.before = 0
    if (middle < SLOW || this.scale < 0.55) return
    this.before = middle
    this.scale *= 0.8
    this.change()
  }
}
