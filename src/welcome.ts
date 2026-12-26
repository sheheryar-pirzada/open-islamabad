/**
 * The starting screen: a name, and a figure to go about the city as. It opens at once, over the
 * city as that loads, and again from a button in the corner. Choices are kept in the browser.
 */
import * as THREE from 'three'
import './welcome.css'
import { allowed, CHOICES, DEFAULT_LOOK, matters, mend, Person, randomLook, swapBody, type Look } from './avatar.ts'

const KEY = 'islamabad.me'
const LONGEST = 24

interface Profile { name: string; look: Look }

interface Group { key: keyof Look; label: string | ((look: Look) => string) }

/** The look is chosen under a few tabs. */
const TABS: { id: string; label: string; close: boolean; groups: Group[] }[] = [
  { id: 'face', label: 'Face', close: true, groups: [{ key: 'skin', label: 'Skin' }, { key: 'glasses', label: 'Glasses' }] },
  { id: 'hair', label: 'Hair', close: true, groups: [
    { key: 'hair', label: 'Style' }, { key: 'hairLength', label: 'Length' }, { key: 'hairColour', label: 'Colour' }, { key: 'grey', label: 'Going grey' },
    { key: 'headwear', label: 'On the head' }] },
  { id: 'beard', label: 'Beard', close: true, groups: [
    { key: 'moustache', label: 'Moustache' }, { key: 'beard', label: 'Beard' }, { key: 'beardLength', label: 'Beard length' }, { key: 'beardColour', label: 'Colour' }] },
  { id: 'clothes', label: 'Clothes', close: false, groups: [
    { key: 'outfit', label: 'Clothes' },
    { key: 'top', label: (look) => (['shalwar', 'kurta'].includes(look.outfit) ? 'Kameez colour' : 'Shirt colour') },
    { key: 'bottom', label: (look) => (look.outfit === 'shalwar' ? 'Shalwar colour' : 'Trouser colour') },
    { key: 'over', label: 'Worn over' }] },
]
const EXTRA: Group = { key: 'extra', label: (look) => ({ waistcoat: 'Waistcoat colour', shawl: 'Shawl colour' }[look.over] ?? 'Colour') }
const SWATCHES = new Set<keyof Look>(['skin', 'hairColour', 'beardColour', 'top', 'bottom', 'extra'])

function load(): Profile | null {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Profile> | null
    if (!raw || typeof raw.name !== 'string' || !raw.name.trim()) return null
    return { name: raw.name.trim().slice(0, LONGEST), look: mend(raw.look) }
  } catch {
    return null
  }
}

function save(profile: Profile) {
  try {
    localStorage.setItem(KEY, JSON.stringify(profile))
  } catch {
    // Private mode or a full disk should not stop the game.
  }
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag)
  element.className = className
  element.textContent = text
  return element
}

/** Where the chosen look goes, once there is a city to walk about in. */
interface Game { wear: (look: Look) => void; begin: () => void }

export class Welcome {
  private profile: Profile | null = load()
  private look: Look = this.profile?.look ?? { ...DEFAULT_LOOK }
  /** Nobody has started in this browser before, so the game puts them on their feet. */
  private newcomer = !this.profile
  private game: Game | null = null
  private ready = false
  private started = false
  private tab = TABS.find(({ id }) => id === 'clothes')!
  private dialog = make('dialog')
  private name = make('input')
  private go = make('button', 'go')
  private choices = make('div', 'choices')
  private bodies = make('div', 'bodies')
  private button = make('button', 'me')
  private mirror: Mirror | null = null

  constructor() {
    // Typing a name must not drive the car.
    const quiet = (event: Event) => {
      if (this.dialog.open) event.stopPropagation()
    }
    addEventListener('keydown', quiet, true)

    this.dialog.id = 'welcome'
    this.dialog.setAttribute('aria-labelledby', 'welcome-title')
    this.dialog.innerHTML = `
      <div class="stage"><canvas aria-hidden="true"></canvas><p class="turn">Drag to turn</p></div>
      <form method="dialog" class="board">
        <header><h1 id="welcome-title">Islamabad</h1><span lang="ur" dir="rtl">اسلام آباد</span></header>
        <label class="name"><span>Your name</span></label>
        <div class="row"></div>
        <div class="tabs" role="tablist" aria-label="Your look"></div>
        <footer><p class="loading" role="status"></p></footer>
      </form>`
    const find = <T extends Element>(selector: string) => this.dialog.querySelector<T>(selector)!
    Object.assign(this.name, { type: 'text', maxLength: LONGEST, required: true, autocomplete: 'given-name', spellcheck: false, value: this.profile?.name ?? '' })
    find('.name').append(this.name)
    const shuffle = make('button', 'shuffle', 'Surprise me')
    shuffle.type = 'button'
    shuffle.onclick = () => this.change(randomLook())
    find('.row').append(this.bodies, shuffle)
    for (const tab of TABS) {
      const button = make('button', '', tab.label)
      Object.assign(button, { type: 'button', id: `tab-${tab.id}` })
      button.setAttribute('role', 'tab')
      button.setAttribute('aria-controls', 'welcome-choices')
      button.onclick = () => this.open(tab)
      button.onkeydown = (event) => {
        const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
        if (!by) return
        const shown = TABS.filter(({ id }) => !find<HTMLElement>(`#tab-${id}`).hidden)
        const next = shown[(shown.indexOf(tab) + by + shown.length) % shown.length]
        this.open(next)
        find<HTMLElement>(`#tab-${next.id}`).focus()
      }
      find('.tabs').append(button)
    }
    this.choices.id = 'welcome-choices'
    this.choices.setAttribute('role', 'tabpanel')
    find('.tabs').after(this.choices)
    this.go.type = 'submit'
    find('footer').prepend(this.go)

    // What the page says about loading, or why it could not, is behind the screen, so say it here too.
    const status = document.querySelector('#status')!
    const tell = () => (find('.loading').textContent = status.textContent)
    new MutationObserver(tell).observe(status, { childList: true, characterData: true, subtree: true })
    tell()

    find('form').addEventListener('submit', (event) => {
      event.preventDefault()
      const name = this.name.value.trim()
      this.name.value = name
      if (this.name.reportValidity()) this.start(name)
    })
    this.dialog.addEventListener('cancel', (event) => {
      event.preventDefault()
      if (this.started && this.profile) this.close(this.profile)
    })
    this.button.type = 'button'
    this.button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.2" r="3.7"/><path d="M4.8 20c.5-4 3.4-6.2 7.2-6.2s6.7 2.2 7.2 6.2"/></svg>'
    this.button.onclick = () => this.show()
    document.querySelector('#hud-right')!.append(this.button)
    document.body.append(this.dialog)

    // A link to a particular view goes straight there.
    if (new URLSearchParams(location.search).has('at')) {
      this.started = true
      this.newcomer = false
      this.label()
    } else this.show()
  }

  /** The player exists, though the city may not yet. */
  attach(game: Game) {
    this.game = game
    game.wear(this.look)
  }

  /** The city can be walked about in. */
  arrive() {
    this.ready = true
    this.begin()
  }

  private begin() {
    if (!this.ready || !this.started || !this.newcomer) return
    this.newcomer = false
    this.game?.begin()
  }

  private show() {
    document.exitPointerLock?.()
    this.go.textContent = this.started ? 'Done' : this.profile ? 'Continue' : 'Start exploring'
    document.body.classList.add('welcoming')
    this.dialog.showModal()
    this.mirror = new Mirror(this.dialog.querySelector('.stage canvas')!)
    this.open(this.tab)
    if (!this.name.value) this.name.focus()
    else this.go.focus()
  }

  private start(name: string) {
    const profile = { name, look: this.look }
    save(profile)
    if (!this.started) greet(name)
    this.close(profile)
  }

  private close(profile: Profile) {
    this.profile = profile
    this.look = profile.look
    this.name.value = profile.name
    this.started = true
    this.mirror?.dispose()
    this.mirror = null
    this.dialog.close()
    this.button.blur()
    document.body.classList.remove('welcoming')
    this.label()
    this.game?.wear(this.look)
    this.begin()
  }

  private label() {
    const text = this.profile ? `${this.profile.name}: change name or look` : 'Choose a name and look'
    this.button.setAttribute('aria-label', text)
    this.button.title = text
  }

  private open(tab: (typeof TABS)[number]) {
    this.tab = tab
    for (const { id } of TABS) {
      const button = this.dialog.querySelector<HTMLElement>(`#tab-${id}`)!
      button.setAttribute('aria-selected', String(id === tab.id))
      button.tabIndex = id === tab.id ? 0 : -1
    }
    this.choices.setAttribute('aria-labelledby', `tab-${tab.id}`)
    this.change(this.look)
    this.choices.scrollTop = 0
  }

  private change(look: Look) {
    this.look = mend(look)
    const bearded = matters(this.look, 'beard')
    this.dialog.querySelector<HTMLElement>('#tab-beard')!.hidden = !bearded
    if (!bearded && this.tab.id === 'beard') return this.open(TABS.find(({ id }) => id === 'hair')!)
    this.mirror?.show(this.look, this.tab.close)
    // Put the choices out afresh, as some depend on others, without losing the place of a keyboard.
    const active = document.activeElement
    const focused = active instanceof HTMLInputElement && active.type === 'radio' ? active.id : ''
    this.bodies.replaceChildren(this.options({ key: 'body', label: 'Body' }))
    const groups = this.tab.groups.filter(({ key }) => matters(this.look, key))
    const scarf = this.tab.id === 'hair' && ['cap', 'hijab', 'dupatta'].includes(this.look.headwear)
    if (scarf) groups.push({ key: 'extra', label: this.look.headwear === 'cap' ? 'Cap colour' : 'Scarf colour' })
    if (this.tab.id === 'clothes' && this.look.over !== 'none') groups.push(EXTRA)
    this.choices.replaceChildren(...groups.map((group) => this.options(group)))
    if (focused) document.getElementById(focused)?.focus()
  }

  private options({ key, label }: Group): HTMLFieldSetElement {
    const set = make('fieldset', SWATCHES.has(key) ? 'swatches' : 'chips')
    set.append(make('legend', '', typeof label === 'string' ? label : label(this.look)))
    const list = make('div')
    for (const value of allowed(this.look, key)) {
      const text = (CHOICES[key] as Record<string, string>)[value]
      const option = make('label')
      const radio = make('input')
      Object.assign(radio, { type: 'radio', name: key, value, id: `look-${key}-${value}`, checked: this.look[key] === value })
      radio.onchange = () => this.change(key === 'body' ? swapBody(this.look, value) : { ...this.look, [key]: value })
      const face = make('span')
      if (SWATCHES.has(key)) {
        const same = text === 'match'
        face.style.setProperty('--colour', same ? (key === 'beardColour' ? CHOICES.hairColour[this.look.hairColour as 'black'] : CHOICES.top[this.look.top as 'white']) : text)
        const name = same ? (key === 'beardColour' ? 'same as the hair' : 'same as the kameez') : value
        radio.setAttribute('aria-label', name)
        option.title = name[0].toUpperCase() + name.slice(1)
        if (same) face.textContent = '='
      } else face.textContent = text
      option.append(radio, face)
      list.append(option)
    }
    set.append(list)
    return set
  }
}

/** A few words in Urdu and out of the way. */
function greet(name: string) {
  const note = make('p', 'greeting', `Khush amdeed, ${name}`)
  note.setAttribute('role', 'status')
  document.body.append(note)
  setTimeout(() => note.remove(), 5000)
}

/** The figure on the starting screen. Drawn apart from the city, and put away afterwards. */
class Mirror {
  private person = new Person()
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(26, 1, 0.1, 30)
  private stand = new THREE.Group()
  private floor: THREE.Mesh
  private close = false
  private near = 0 // from the whole figure to the face
  private turn = Math.PI - 0.35 // facing the screen, a little to one side
  private spin = 0
  private canvas: HTMLCanvasElement
  private drop = new AbortController()

  constructor(canvas: HTMLCanvasElement) {
    // A canvas cannot be drawn on again once let go, so take a fresh one each time.
    this.canvas = canvas.cloneNode() as HTMLCanvasElement
    canvas.replaceWith(this.canvas)
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true })
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.shadowMap.enabled = true
    const sun = new THREE.DirectionalLight('#fff1dc', 3.4)
    sun.position.set(-1.6, 3.4, 3)
    sun.castShadow = true
    sun.shadow.mapSize.set(1024, 1024)
    Object.assign(sun.shadow.camera, { left: -1.3, right: 1.3, top: 1.9, bottom: -1.3, near: 0.5, far: 9 })
    sun.shadow.normalBias = 0.012
    const rim = new THREE.DirectionalLight('#bfe3ff', 1.6)
    rim.position.set(2.5, 2.2, -2.5)
    this.floor = new THREE.Mesh(new THREE.CircleGeometry(0.75, 48).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.35 }))
    this.floor.receiveShadow = true
    this.stand.add(this.person.group)
    this.scene.add(new THREE.HemisphereLight('#eaf3ff', '#8d8674', 1.9), sun, rim, this.stand, this.floor)

    let held = 0
    const { signal } = this.drop
    this.canvas.addEventListener('pointerdown', (event) => {
      held = event.clientX
      this.canvas.setPointerCapture(event.pointerId)
    }, { signal })
    this.canvas.addEventListener('pointermove', (event) => {
      if (!this.canvas.hasPointerCapture(event.pointerId)) return
      this.spin = (event.clientX - held) * 0.011
      this.turn += this.spin
      held = event.clientX
    }, { signal })
    let last = performance.now()
    this.renderer.setAnimationLoop((now) => {
      const dt = Math.min((now - last) / 1000, 0.1)
      last = now
      this.draw(dt)
    })
  }

  show(look: Look, close: boolean) {
    this.person.wear(look)
    this.close = close
  }

  private draw(dt: number) {
    const { clientWidth: w, clientHeight: h } = this.canvas
    if (!w || !h) return
    const scale = Math.min(devicePixelRatio, 2)
    const size = this.renderer.getSize(new THREE.Vector2())
    if (size.x !== w || size.y !== h || this.renderer.getPixelRatio() !== scale) {
      this.renderer.setPixelRatio(scale)
      this.renderer.setSize(w, h, false)
      this.camera.aspect = w / h
      this.camera.updateProjectionMatrix()
    }
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    this.near += (Number(this.close) - this.near) * (still ? 1 : 1 - Math.exp(-dt * 6))
    this.spin *= Math.exp(-dt * 5)
    this.stand.rotation.y = this.turn
    this.person.move(still ? 0 : dt, 0, false)
    const { lerp } = THREE.MathUtils
    // Far enough off that the figure fits, however narrow the screen.
    const [tall, wide] = [lerp(2.12, 0.62, this.near), lerp(0.95, 0.5, this.near)]
    const reach = Math.max(tall, wide / this.camera.aspect) / 2 / Math.tan(THREE.MathUtils.degToRad(13))
    const aim = lerp(0.8, 1.55, this.near)
    this.camera.position.set(0, aim + lerp(0.22, 0.03, this.near), reach)
    this.camera.lookAt(0, aim, 0)
    this.renderer.render(this.scene, this.camera)
  }

  dispose() {
    this.drop.abort()
    this.renderer.setAnimationLoop(null)
    this.person.dispose()
    this.scene.traverse((it) => {
      if (!(it instanceof THREE.Mesh)) return
      it.geometry.dispose()
      ;(it.material as THREE.Material).dispose()
    })
    this.renderer.dispose()
    this.renderer.forceContextLoss()
  }
}
