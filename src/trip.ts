/** The card under the street sign, for the way somewhere, a taxi ride or a fare. */

export interface Choice { label: string; key?: string; pick: () => void }
export interface Card {
  /** Which way to point, in radians leftwards from straight ahead, or null for none. */
  pointer: number | null
  title: string
  note: string
  choices: Choice[]
}

export class Trip {
  private element = document.querySelector<HTMLElement>('#trip')!
  private arrow = this.element.querySelector<SVGElement>('.trip-arrow')!
  private title = this.element.querySelector<HTMLElement>('strong')!
  private note = this.element.querySelector<HTMLElement>('p')!
  private buttons = this.element.querySelector<HTMLElement>('.trip-choices')!
  private choices: Choice[] = []
  private shown = ''
  private news: { title: string; note: string; until: number } | null = null

  constructor() {
    addEventListener('keydown', (event) => {
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey || document.body.classList.contains('welcoming')) return
      this.choices.find(({ key }) => key && event.code === `Key${key}`)?.pick()
    })
  }

  /** Say something for a few seconds, over whatever else the card has to say. */
  tell(title: string, note = '', seconds = 6) {
    this.news = { title, note, until: performance.now() + seconds * 1000 }
  }

  show(card: Card | null) {
    if (this.news && performance.now() > this.news.until) this.news = null
    const { news } = this
    const { pointer, title, note } = news ? { pointer: null, ...news } : card ?? { pointer: null, title: '', note: '' }
    this.choices = card?.choices ?? []
    this.set(this.title, title)
    this.set(this.note, note)
    if (this.element.hidden !== !title) this.element.hidden = !title
    this.arrow.toggleAttribute('hidden', pointer === null)
    if (pointer !== null) this.arrow.style.transform = `rotate(${Math.round((-pointer * 180) / Math.PI)}deg)`
    const labels = this.choices.map(({ label, key }) => `${label} ${key}`).join('|')
    if (labels === this.shown) return
    this.shown = labels
    this.buttons.replaceChildren(...this.choices.map(({ label, key }, i) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = label
      if (key) {
        const hint = document.createElement('kbd')
        hint.textContent = key
        button.append(hint)
      }
      button.onclick = () => {
        button.blur()
        this.choices[i]?.pick()
      }
      return button
    }))
  }

  private set(element: HTMLElement, text: string) {
    if (element.textContent !== text) element.textContent = text
  }
}
