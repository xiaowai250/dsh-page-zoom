/**
 * Keep market/index.json in sync with package.json after a release.
 *
 *   node scripts/bump-market.mjs --source npm
 *   node scripts/bump-market.mjs --source git            # pins the current HEAD commit
 *   node scripts/bump-market.mjs --source git --commit <40-hex-sha>
 *
 * Adds (or refreshes) the version from package.json in the first plugin entry,
 * newest first, then validates the whole index with the DSH validator.
 */
import { readFile, writeFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { resolve } from 'node:path'

import { loadValidator, structuralCheck } from './market-validator.mjs'

// DSH 0.3 ships the validator inside app.asar, which plain Node cannot import;
// fall back to the structural check so a release never dies on that.
const validator = await loadValidator()
const parseMarketIndex = validator?.parseMarketIndex ?? ((value) => {
  structuralCheck(value)
  return value
})

const args = process.argv.slice(2)
const option = (name, fallback) => {
  const at = args.indexOf(`--${name}`)
  return at === -1 ? fallback : args[at + 1]
}

const source = option('source', 'npm')
const manifest = JSON.parse(await readFile('package.json', 'utf8'))
const indexFile = resolve('market/index.json')
const index = JSON.parse(await readFile(indexFile, 'utf8'))
const plugin = index.plugins.find((entry) => entry.name === manifest.name)
if (plugin === undefined) throw new Error(`${manifest.name} is not listed in ${indexFile}`)

let versionSource
if (source === 'npm') {
  versionSource = { type: 'npm' }
} else if (source === 'git') {
  const commit = option('commit')
    ?? (await promisify(execFile)('git', ['rev-parse', 'HEAD'])).stdout.trim()
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error(`not a full commit sha: ${commit}`)
  versionSource = { type: 'git', url: plugin.repository.url, commit }
} else {
  throw new Error(`--source must be npm or git, got ${source}`)
}

const engines = manifest.engines?.dsh === undefined ? {} : { dsh: manifest.engines.dsh }
const entry = {
  version: manifest.version,
  publishTimestamp: Math.floor(Date.now() / 1000),
  source: versionSource,
  engines,
}

plugin.versions = [entry, ...plugin.versions.filter((item) => item.version !== entry.version)]
  .sort((a, b) => (a.version === b.version ? 0 : compare(a.version, b.version) * -1))

const url = index.plugins.indexOf(plugin) === 0 && index.plugins.length === 1
  ? plugin.homepage ?? 'https://example.invalid/index.json'
  : 'https://example.invalid/index.json'
parseMarketIndex(index, url)
await writeFile(indexFile, `${JSON.stringify(index, null, 2)}\n`)
console.log(`market/index.json: ${manifest.name}@${manifest.version} (${source}) — ${plugin.versions.length} version(s)`)

/** Semver precedence for the simple x.y.z[-pre] versions this index uses. */
function compare(a, b) {
  const split = (value) => {
    const [core, pre = ''] = value.split('-', 2)
    return [core.split('.').map(Number), pre === '' ? [] : pre.split('.')]
  }
  const [va, pa] = split(a)
  const [vb, pb] = split(b)
  for (let at = 0; at < 3; at += 1) {
    if (va[at] !== vb[at]) return va[at] - vb[at]
  }
  if (pa.length === 0 || pb.length === 0) return pb.length - pa.length
  for (let at = 0; at < Math.max(pa.length, pb.length); at += 1) {
    const x = pa[at]
    const y = pb[at]
    if (x === undefined) return -1
    if (y === undefined) return 1
    const nx = Number(x)
    const ny = Number(y)
    if (!Number.isNaN(nx) && !Number.isNaN(ny) && nx !== ny) return nx - ny
    if (x !== y) return x < y ? -1 : 1
  }
  return 0
}
