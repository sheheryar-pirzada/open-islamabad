import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { gzip } from 'node:zlib'
import { defineConfig, type Plugin } from 'vite'
import { PACKED } from './src/packed.ts'

/** A few letters for each file in public that change when it does, for src/served.ts. The map has one for all its tiles. */
function versions(): Record<string, string> {
  const files = (folder: string) => existsSync(`public/${folder}`)
    ? readdirSync(`public/${folder}`, { recursive: true, withFileTypes: true })
      .filter((it) => it.isFile() && !it.name.startsWith('.'))
      .map((it) => `${it.parentPath}/${it.name}`.replaceAll('\\', '/').replace(/^public\//, '')).sort()
    : []
  const hash = (paths: string[]) => {
    const sum = createHash('sha256')
    for (const path of paths) sum.update(path).update(readFileSync(`public/${path}`))
    return sum.digest('hex').slice(0, 10)
  }
  const each = ['models', 'routes', 'sounds'].flatMap(files).map((path) => [path, hash([path])])
  return Object.fromEntries([...each, ['map/', hash(files('map'))]])
}

/** Packs the models and the map in the finished game, for src/load.ts to unpack. Those in public are left as they are. */
function pack(): Plugin {
  let out = ''
  return {
    name: 'pack',
    apply: 'build',
    configResolved: ({ root, build }) => { out = resolve(root, build.outDir) },
    async closeBundle() {
      const files = (await readdir(out, { recursive: true, withFileTypes: true }))
        .filter((it) => it.isFile() && PACKED.test(it.name)).map((it) => join(it.parentPath, it.name))
      const sizes = await Promise.all(files.map(async (path) => {
        const raw = await readFile(path)
        const packed = await promisify(gzip)(raw, { level: 9 })
        await writeFile(`${path}.gz`, packed)
        await rm(path)
        return [raw.length, packed.length]
      }))
      const [before, after] = [0, 1].map((i) => (sizes.reduce((sum, it) => sum + it[i], 0) / 1e6).toFixed(1))
      console.log(`packed ${files.length} models and pieces of map, ${before} MB to ${after} MB`)
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ command }) => ({
  // While developing, files are always checked for changes instead.
  define: { VERSIONS: JSON.stringify(command === 'build' ? versions() : {}) },
  plugins: [pack()],
  devtools: {
    // Remove this `apply` property to enable devtools for build as well
    apply: 'serve',
  },
}))
