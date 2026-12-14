/**
 * Copy the installed DSH shortcut protocol sources into `test/.dsh-src`.
 *
 * DSH 0.3 ships inside `resources/app.asar`, which plain Node cannot read, so the
 * binding-legality tests cannot import the product's real `binding.ts` in place.
 * This script re-runs itself under the Desktop executable in Node mode
 * (`ELECTRON_RUN_AS_NODE=1`), where asar paths resolve, and copies only the
 * protocol modules the tests need.
 *
 *   node scripts/extract-dsh-src.mjs            # extract beside the tests
 *   node scripts/extract-dsh-src.mjs --print    # report the resolved source only
 *
 * A missing installation is not an error: the tests then skip the product checks.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const DEST = join(HERE, '..', 'test', '.dsh-src')
const FILES = ['binding.ts', 'configuration.ts', 'protocol.ts']

function resourcesRoot() {
  const appData = process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local')
  return join(appData, 'Programs', 'DeepSeek Harness', 'resources')
}

/** Installed locations that hold the shortcut protocol, 0.3 asar layout first. */
function candidates() {
  const resources = resourcesRoot()
  return [
    join(resources, 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh-client-shortcuts', 'src'),
    join(resources, 'app.asar.unpacked', 'dsh', 'node_modules', '@deepseek-ai', 'dsh-client-shortcuts', 'src'),
    join(resources, 'app', 'dsh', 'node_modules', '@deepseek-ai', 'dsh-client-shortcuts', 'src'),
  ]
}

function executable() {
  const appData = process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local')
  const exe = join(appData, 'Programs', 'DeepSeek Harness', 'DeepSeek Harness.exe')
  return existsSync(exe) ? exe : undefined
}

const worker = process.argv.includes('--worker')
if (worker) {
  // Inside Electron's Node: asar paths resolve, so probe and copy here.
  const printOnly = process.argv.includes('--print')
  for (const source of candidates()) {
    if (!existsSync(join(source, 'binding.ts'))) continue
    console.log(`source: ${source}`)
    if (printOnly) process.exit(0)
    let copied = 0
    mkdirSync(DEST, { recursive: true })
    for (const name of FILES) {
      const from = join(source, name)
      if (!existsSync(from)) continue
      writeFileSync(join(DEST, name), readFileSync(from, 'utf8'))
      copied += 1
    }
    console.log(`copied ${copied} file(s) to ${DEST}`)
    process.exit(copied > 0 ? 0 : 1)
  }
  console.log('no dsh-client-shortcuts sources found')
  process.exit(1)
}

const exe = executable()
if (!exe) {
  console.log('no DeepSeek Harness installation found; the product checks will skip')
  process.exit(0)
}

const args = [fileURLToPath(import.meta.url), '--worker']
if (process.argv.includes('--print')) args.push('--print')
const result = spawnSync(exe, args, {
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  encoding: 'utf8',
})
process.stdout.write(result.stdout ?? '')
process.stderr.write(result.stderr ?? '')
if (result.status !== 0) {
  console.log('extraction unavailable; the product checks will skip')
  process.exit(0)
}
