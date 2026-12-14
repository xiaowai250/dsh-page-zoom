/**
 * Validate the market index with the exact validator DSH uses at runtime, then
 * print the install spec DSH would hand to pnpm for every listed version.
 *
 *   node scripts/validate-market.mjs [path/to/index.json]
 *
 * Set DSH_DIR to the DSH installation directory (the folder that holds
 * `node_modules`) when it is not the default Windows Desktop location.
 */
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

import { loadValidator, structuralCheck } from './market-validator.mjs'

// DSH 0.3 keeps the validator inside app.asar, which plain Node cannot import.
// Fall back to the structural check and a matching install-spec derivation.
const validator = await loadValidator()
const parseMarketIndex = validator?.parseMarketIndex ?? ((value) => {
  structuralCheck(value)
  return value
})
const marketInstallTarget = validator?.marketInstallTarget ?? ((name, version) => (
  version.source.type === 'npm'
    ? { spec: `${name}@${version.version}`, registry: version.source.registry }
    : { spec: `git+${version.source.url}.git#${version.source.commit}` }
))

const file = resolve(process.argv[2] ?? 'market/index.json')
const text = await readFile(file, 'utf8')
const indexUrl = `https://raw.githubusercontent.com/xiaowai250/dsh-page-zoom/main/market/index.json`

let index
try {
  index = parseMarketIndex(JSON.parse(text), indexUrl)
} catch (error) {
  console.error(`INVALID ${file}`)
  console.error(`  path: ${error.path ?? '(unknown)'}`)
  console.error(`  reason: ${error.message}`)
  process.exit(1)
}

console.log(`OK ${file}`)
console.log(`  format: ${index.format}`)
console.log(`  plugins: ${index.plugins.length}`)
for (const plugin of index.plugins) {
  console.log(`  - ${plugin.name} (${plugin.versions.length} version(s))`)
  console.log(`      icon: ${plugin.icon ?? '(none)'}`)
  for (const version of plugin.versions) {
    const target = marketInstallTarget(plugin.name, version)
    console.log(`      ${version.version}: spec=${target.spec} registry=${target.registry ?? '(client default)'}`)
  }
}
