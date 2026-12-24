/** The other end of crew.ts. It has its own copy of the map, and does one job at a time, the most urgent first. */
import { Packer } from './bc7.ts'
import type { Job, Post, Reply } from './crew.ts'
import { keptClear, within, type Plot } from './keepout.ts'
import { Levels } from './levels.ts'
import { PAINT, paintGround } from './paint.ts'
import { Planting } from './planting.ts'
import type { Block, Packed } from './planted.ts'
import { RoadNet } from './roads.ts'
import { Parcel, Survey } from './survey.ts'
import { World } from './world.ts'

const ORDER: Job['type'][] = ['plant', 'scrub', 'roads', 'picture']
const SLICE = 8 // milliseconds of joining roads or packing a picture before looking for anything more urgent
const SORTED = 24 // tiles to keep sorted into cells

let world: World
let survey: Survey
let planting: Planting
let plots: Plot[] = []
let joining: { net: RoadNet; steps: Generator<void> } | null = null
let packer: Packer
let packing: ReturnType<Packer['pack']> | null = null
let brush: OffscreenCanvasRenderingContext2D | null = null
const jobs: { id: number; job: Job }[] = []
const recent: Parcel[] = []
let busy = false

// Between jobs, messages that have come meanwhile get their turn.
const turn = new MessageChannel()
turn.port1.onmessage = work

onmessage = ({ data }: MessageEvent<Post>) => {
  if ('job' in data) {
    jobs.push(data)
    if (busy) return
    busy = true
    turn.port2.postMessage(null)
    return
  }
  const { news } = data
  if (news.type === 'world') {
    world = new World(news.info, news.heights, new Uint16Array(0))
    survey = new Survey(world, (ix, iz) => new Parcel(world, ix, iz))
    new Levels(world, survey) // which the world takes on
  } else if (news.type === 'tile') survey.all[news.tile].read(news.map)
  else if (news.type === 'packer') packer = new Packer(news.module)
  else {
    plots = news.plots
    planting = new Planting(world, survey, keptClear(world, plots, news.lanes), news.planted)
  }
}

function reply(message: Reply, transfer: Transferable[] = []) {
  ;(postMessage as (message: Reply, transfer: Transferable[]) => void)(message, transfer)
}

function work() {
  const next = ORDER.flatMap((type) => jobs.find(({ job }) => job.type === type) ?? [])[0]
  if (!next) {
    busy = false
    return
  }
  try {
    const done = perform(next.job)
    if (done) {
      jobs.splice(jobs.indexOf(next), 1)
      reply({ id: next.id, answer: done.answer }, done.transfer)
    }
    turn.port2.postMessage(null)
  } catch (error) {
    reply({ id: next.id, error: error instanceof Error ? error.stack ?? error.message : String(error) })
  }
}

/** Null if there is more of it to do. */
function perform(job: Job): { answer: unknown; transfer: Transferable[] } | null {
  switch (job.type) {
    case 'plant': {
      const block = planting.block(job.bi, job.bj)
      tidy()
      return { answer: block satisfies Block | null, transfer: block ? [block.places.data.buffer as ArrayBuffer, ...block.plots.map(({ solids }) => solids.buffer as ArrayBuffer)] : [] }
    }
    case 'scrub': {
      const cover = planting.scrub(job.bi, job.bj)
      tidy()
      return { answer: cover satisfies Packed | null, transfer: cover ? [cover.data.buffer as ArrayBuffer] : [] }
    }
    case 'picture': {
      packing ??= packer.pack(draw(job.tile, job.level), PAINT[job.level].pixels)
      const end = performance.now() + SLICE
      while (performance.now() < end) {
        const { done, value } = packing.next()
        if (!done) continue
        packing = null
        return { answer: value, transfer: [value.buffer] }
      }
      return null
    }
    case 'roads': {
      if (!joining) {
        const net = new RoadNet()
        const tiles = survey.all.map(({ x, z, data }) => ({ x, z, data: data! }))
        joining = { net, steps: net.build(tiles, world.info.tile, (x, z) => !within(plots, x, z), job.posts) }
      }
      const end = performance.now() + SLICE
      while (performance.now() < end) {
        if (!joining.steps.next().done) continue
        const answer = joining.net.pack()
        joining = null
        const { edges, lengths, oneWay, shut, a, b, first, at, main, squares } = answer
        const lists = [edges.ax, edges.az, edges.bx, edges.bz, edges.style, lengths, oneWay, shut, a, b, first, at, main, squares.first, squares.items]
        return { answer, transfer: lists.map((it) => it.buffer as ArrayBuffer) }
      }
      return null
    }
  }
}

/** The ground picture of a tile. */
function draw(tile: number, level: number): Uint8ClampedArray {
  const side = PAINT[level].pixels
  // Not `willReadFrequently`: that would smooth the edges of lines another way than on the page.
  brush ??= new OffscreenCanvas(side, side).getContext('2d')!
  // Setting the size also clears it.
  brush.canvas.width = brush.canvas.height = side
  paintGround(brush, survey.all[tile], world.info.tile, level, side)
  brush.setTransform(1, 0, 0, 1, 0, 0)
  const { data } = brush.getImageData(0, 0, side, side)
  brush.canvas.width = brush.canvas.height = 1 // which gives its memory back
  return data
}

/** Let go of the tiles that were sorted into cells longest ago. */
function tidy() {
  for (const parcel of survey.all) if (parcel.sorted && !recent.includes(parcel)) recent.push(parcel)
  while (recent.length > SORTED) recent.shift()!.forget()
}
