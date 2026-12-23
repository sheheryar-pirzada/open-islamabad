import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { defineConfig } from 'vite'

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

// https://vite.dev/config/
export default defineConfig(({ command }) => ({
  // While developing, files are always checked for changes instead.
  define: { VERSIONS: JSON.stringify(command === 'build' ? versions() : {}) },
  devtools: {
    // Remove this `apply` property to enable devtools for build as well
    apply: 'serve',
  },
}))
