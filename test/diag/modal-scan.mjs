/**
 * Scan the installed DSH bundles inside app.asar for the shortcut modal ids the
 * product itself declares, so a plugin's `modals` list can be compared against
 * the running release.
 *
 * Run with the Desktop executable in Node mode:
 *   $env:ELECTRON_RUN_AS_NODE=1
 *   & "C:\...\DeepSeek Harness.exe" test/diag/modal-scan.mjs [asarRoot]
 */
import fs from 'node:fs'
import path from 'node:path'

const root = process.argv[2]
  ?? 'C:\\Users\\test1\\AppData\\Local\\Programs\\DeepSeek Harness\\resources\\app.asar\\dsh\\node_modules\\@deepseek-ai'

const found = new Map()
const MAX_DEPTH = 5
const MAX_SIZE = 15_000_000

function walk(dir, depth) {
  if (depth > MAX_DEPTH) return
  let entries
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' && depth > 0) continue
      walk(full, depth + 1)
      continue
    }
    if (!/\.(js|mjs)$/u.test(entry.name)) continue
    let text
    try {
      const stat = fs.statSync(full)
      if (stat.size > MAX_SIZE) continue
      text = fs.readFileSync(full, 'utf8')
    } catch {
      continue
    }
    if (!text.includes('shortcutModal')) continue
    const re = /shortcutModal["'`]?\s*[:=]\s*["'`]([A-Za-z0-9_-]+)["'`]/gu
    let match
    while ((match = re.exec(text)) !== null) {
      const id = match[1]
      const where = path.basename(path.dirname(full)) + '/' + entry.name
      if (!found.has(id)) found.set(id, new Set())
      found.get(id).add(where)
    }
  }
}

walk(root, 0)
console.log(`modal ids: ${found.size}`)
for (const [id, where] of [...found].sort()) {
  console.log(`  ${id.padEnd(22)} ${[...where].join(', ')}`)
}
