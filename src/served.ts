/** Where the files in public are, once the game is on the web. */
import { PACKED } from './packed.ts'

/** A few letters for each file, or for a whole folder, that change when it does. vite.config.ts fills them in. */
declare const VERSIONS: Record<string, string>
const versions = VERSIONS

/** The address of a file in public. Browsers keep it for weeks, so a changed file has to have a new address. */
export function served(path: string): string {
  const version = versions[path] ?? versions[path.slice(0, path.indexOf('/') + 1)]
  const packed = import.meta.env.PROD && PACKED.test(path) ? '.gz' : ''
  return `${import.meta.env.BASE_URL}${path}${packed}${version ? `?v=${version}` : ''}`
}
