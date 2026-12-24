/** Has slow work done by a worker, so that no frame has to wait for it. The other end is crew.worker.ts. */
import type { Lanes, Plot } from './keepout.ts'
import type { Block, Packed, Planted } from './planted.ts'
import type { Network } from './roads.ts'
import type { MapInfo, World } from './world.ts'

/** Work to do, and what comes back for each kind. */
export type Job =
  | { type: 'plant'; bi: number; bj: number }
  | { type: 'scrub'; bi: number; bj: number }
  | { type: 'picture'; tile: number; level: number }
  | { type: 'roads'; posts: { x: number; z: number }[] }
export interface Answers { plant: Block | null; scrub: Packed | null; picture: Uint8Array<ArrayBuffer>; roads: Network }

/** Things to know, which need no answer. */
export type News =
  | { type: 'world'; info: MapInfo; heights: Uint16Array }
  | { type: 'tile'; tile: number; map: ArrayBuffer }
  | { type: 'packer'; module: WebAssembly.Module }
  | { type: 'grounds'; plots: Plot[]; lanes: Lanes; planted: Planted[] }

export type Post = { news: News } | { id: number; job: Job }
export type Reply = { id: number; answer: unknown } | { id: number; error: string }

export class Crew {
  /** Once true, everything has to be done here instead. */
  failed = false
  private worker: Worker
  private waiting = new Map<number, { done: (answer: never) => void; fail: (error: Error) => void }>()
  private last = 0

  /** Null in browsers where a worker cannot draw. */
  static start(world: World): Crew | null {
    if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' || !new OffscreenCanvas(1, 1).getContext('2d')) return null
    return new Crew(world)
  }

  private constructor({ info, heights }: World) {
    this.worker = new Worker(new URL('./crew.worker.ts', import.meta.url), { type: 'module' })
    this.worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      const one = this.waiting.get(data.id)
      this.waiting.delete(data.id)
      if ('error' in data) {
        this.fail(data.error)
        one?.fail(new Error(data.error))
      } else one?.done(data.answer as never)
    }
    this.worker.onerror = (event) => this.fail(event.message)
    this.tell({ type: 'world', info, heights })
  }

  /** `news` is copied, so the worker's is its own. */
  tell(news: News) {
    if (!this.failed) this.worker.postMessage({ news } satisfies Post)
  }

  ask<J extends Job>(job: J): Promise<Answers[J['type']]> {
    return new Promise((done, fail) => {
      if (this.failed) return fail(new Error('The worker has stopped.'))
      this.waiting.set(++this.last, { done, fail })
      this.worker.postMessage({ id: this.last, job } satisfies Post)
    })
  }

  private fail(why: string) {
    if (this.failed) return
    console.error(`The worker stopped, so its work is done on the page: ${why}`)
    this.failed = true
    this.worker.terminate()
    for (const { fail } of this.waiting.values()) fail(new Error(why))
    this.waiting.clear()
  }
}
