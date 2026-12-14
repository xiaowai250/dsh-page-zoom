/**
 * Locate the DSH market-index validator, or fall back to a structural check.
 *
 * DSH 0.3 ships inside `resources/app.asar`, and plain Node cannot import a
 * module out of an asar archive (`ERR_MODULE_NOT_FOUND`). The release scripts
 * therefore try the unpacked locations first and, when neither exists, validate
 * the index structure themselves instead of failing the release.
 *
 *   const { loadValidator, structuralCheck } = await import('./market-validator.mjs')
 */
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const PACKAGE = '@deepseek-ai/dsh-plugin-market-index'
const ENTRY = 'lib/index.js'

/** Installed locations that can be imported from plain Node, best first. */
function importableCandidates() {
  const appData = process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local')
  const resources = join(appData, 'Programs', 'DeepSeek Harness', 'resources')
  const roots = [
    process.env.DSH_DIR,
    join(resources, 'app.asar.unpacked', 'dsh'),
    join(resources, 'app', 'dsh'),
  ].filter((value) => typeof value === 'string' && value.length > 0)
  return roots.map((root) => join(root, 'node_modules', PACKAGE, ENTRY))
}

/**
 * @returns the real validator module, or undefined when only an asar copy exists.
 */
export async function loadValidator() {
  for (const entry of importableCandidates()) {
    if (!existsSync(entry)) continue
    try {
      return await import(pathToFileURL(entry).href)
    } catch {
      continue
    }
  }
  return undefined
}

const SOURCE_TYPES = new Set(['npm', 'git'])

/**
 * Validate the fields `parseMarketIndex` enforces, for the release scripts to use
 * when the real validator cannot be imported. Throws on the first problem.
 * @param index - parsed market/index.json.
 */
export function structuralCheck(index) {
  const fail = (where, reason) => {
    throw new Error(`${where}: ${reason}`)
  }
  if (index === null || typeof index !== 'object') fail('index', 'must be an object')
  if (index.format !== 1) fail('format', 'must be 1')
  for (const key of ['title', 'description']) {
    const value = index[key]
    if (value === null || typeof value !== 'object') fail(key, 'must be an object of locales')
    if (typeof value.en !== 'string' || typeof value.zh !== 'string') fail(key, 'needs en and zh strings')
  }
  if (!Array.isArray(index.plugins) || index.plugins.length === 0) fail('plugins', 'must be a non-empty array')
  for (const plugin of index.plugins) {
    if (typeof plugin.name !== 'string' || plugin.name.length === 0) fail('plugin.name', 'must be a string')
    if (!Array.isArray(plugin.versions) || plugin.versions.length === 0) fail(`${plugin.name}.versions`, 'must be non-empty')
    let previous = Number.POSITIVE_INFINITY
    for (const version of plugin.versions) {
      const where = `${plugin.name}@${version.version}`
      if (typeof version.version !== 'string' || !/^\d+\.\d+\.\d+/u.test(version.version)) {
        fail(`${where}.version`, 'must be semver')
      }
      if (!Number.isInteger(version.publishTimestamp) || version.publishTimestamp <= 0) {
        fail(`${where}.publishTimestamp`, 'must be a positive integer')
      }
      if (version.publishTimestamp > previous) fail(`${where}.publishTimestamp`, 'versions must be newest first')
      previous = version.publishTimestamp
      const source = version.source
      if (source === null || typeof source !== 'object') fail(`${where}.source`, 'must be an object')
      if (!SOURCE_TYPES.has(source.type)) fail(`${where}.source.type`, 'must be npm or git')
      if (source.type === 'git') {
        if (typeof source.url !== 'string') fail(`${where}.source.url`, 'git source needs a url')
        if (!/^[0-9a-f]{40}$/u.test(source.commit ?? '')) fail(`${where}.source.commit`, 'git source needs a full commit')
      }
    }
  }
}
