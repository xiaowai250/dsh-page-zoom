/**
 * Add the current package version to market/index.json as an npm-sourced entry.
 *
 *   node scripts/add-market-version.mjs [--dry-run]
 *
 * The release script asks the DSH validator for this, but the validator lives in
 * the installed app (inside app.asar on DSH 0.3) and is not importable from a
 * plain Node process. This tool therefore only edits the index and takes the
 * publish timestamp from the registry, which is what the validator checks for.
 * Run `scripts/validate-market.mjs` afterwards when the validator is reachable.
 */
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const dryRun = process.argv.includes('--dry-run')
const manifest = JSON.parse(await readFile('package.json', 'utf8'))
const file = resolve('market/index.json')
const index = JSON.parse(await readFile(file, 'utf8'))
const plugin = index.plugins.find((entry) => entry.name === manifest.name)
if (plugin === undefined) throw new Error(`${manifest.name} is not listed in ${file}`)

if (plugin.versions.some((entry) => entry.version === manifest.version)) {
  console.log(`${manifest.version} is already listed in ${file}`)
  process.exit(0)
}

const response = await fetch(`https://registry.npmjs.org/${manifest.name}`, {
  headers: { accept: 'application/json' },
})
if (!response.ok) throw new Error(`registry lookup failed: ${response.status}`)
const packument = await response.json()
const published = packument.time?.[manifest.version]
if (published === undefined) {
  throw new Error(`${manifest.name}@${manifest.version} is not on the registry yet; publish it first`)
}
const publishTimestamp = Math.floor(new Date(published).getTime() / 1000)

const template = plugin.versions[0]
const entry = {
  version: manifest.version,
  publishTimestamp,
  source: { type: 'npm' },
  ...(template?.engines === undefined ? {} : { engines: template.engines }),
}

plugin.versions.unshift(entry)
plugin.versions.sort((a, b) => b.publishTimestamp - a.publishTimestamp)

if (dryRun) {
  console.log(`[dry-run] would add ${manifest.version} (published ${published})`)
} else {
  await writeFile(file, `${JSON.stringify(index, null, 2)}\n`)
  console.log(`added ${manifest.version} (published ${published}) to ${file}`)
}
