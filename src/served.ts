/** Where the files in public are, once the game is on the web. */

/** A few letters for each file, or for a whole folder, that change when it does. vite.config.ts fills them in. */
declare const VERSIONS: Record<string, string>
const versions = VERSIONS

/** The address of a file in public. Browsers keep it for weeks, so a changed file has to have a new address. */
export function served(path: string): string {
  const version = versions[path] ?? versions[path.slice(0, path.indexOf('/') + 1)]
  return `${import.meta.env.BASE_URL}${path}${version ? `?v=${version}` : ''}`
}
