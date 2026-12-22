/** How long the heavy jobs take, while developing. See them with `game.timings()` in the console. */
const taken = new Map<string, number[]>()

/** Run a job. In development, note how long it held up the frame. */
export function timed<T>(name: string, job: () => T): T {
  if (!import.meta.env.DEV) return job()
  const start = performance.now()
  try {
    return job()
  } finally {
    const end = performance.now()
    if (!taken.has(name)) taken.set(name, [])
    taken.get(name)!.push(end - start)
    performance.measure(name, { start, end }) // shows in the browser's performance panel
  }
}

/** Milliseconds for each kind of job so far. */
export function timings() {
  return Object.fromEntries([...taken].map(([name, all]) => {
    const sorted = all.toSorted((a, b) => a - b)
    const at = (share: number) => +sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))].toFixed(2)
    return [name, { count: all.length, median: at(0.5), p95: at(0.95), max: at(1), total: +all.reduce((sum, ms) => sum + ms, 0).toFixed(1) }]
  }))
}
