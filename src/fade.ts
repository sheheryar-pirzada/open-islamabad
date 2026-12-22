/** Goes dark for a moment, while time is skipped. */

const DARK = 0.35 // seconds to go dark
const LEAST = 0.5 // seconds to stay dark
const MOST = 5 // and at most, if the city there is slow to come

export class Fade {
  private element = document.createElement('div')
  private settled: () => boolean
  busy = false

  /** `settled` says whether what there is to see has been drawn. */
  constructor(settled: () => boolean) {
    this.settled = settled
    this.element.id = 'fade'
    this.element.style.transitionDuration = `${DARK}s`
    document.body.append(this.element)
  }

  /** Do something unseen. */
  through(act: () => void) {
    if (this.busy) return
    this.busy = true
    this.element.classList.add('dark')
    setTimeout(() => {
      act()
      const from = performance.now()
      const wait = () => {
        const seconds = (performance.now() - from) / 1000
        if (seconds < MOST && (seconds < LEAST || !this.settled())) {
          setTimeout(wait, 50)
          return
        }
        this.element.classList.remove('dark')
        this.busy = false
      }
      wait()
    }, DARK * 1000)
  }
}
