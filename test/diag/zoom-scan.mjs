/**
 * Find every place the running DSH front end touches a zoom/scale property, so a
 * page-zoom plugin can tell whether the product now applies its own scaling.
 *
 *   $env:ELECTRON_RUN_AS_NODE=1
 *   & "C:\...\DeepSeek Harness.exe" test/diag/zoom-scan.mjs
 */
import fs from 'node:fs'
import path from 'node:path'

const root = process.argv[2]
  ?? 'C:\\Users\\test1\\AppData\\Local\\Programs\\DeepSeek Harness\\resources\\app.asar\\dsh\\node_modules\\@deepseek-ai'

const patterns = [
  /style\.setProperty\(\s*[`'"]zoom[`'"]/gu,
  /style\.zoom\s*=/gu,
  /setProperty\(\s*[`'"]--[a-z-]*scale[`'"]/gu,
  /documentElement\.style\.zoom/gu,
]

const hits = []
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
    for (const re of patterns) {
      re.lastIndex = 0
      let match
      while ((match = re.exec(text)) !== null) {
        hits.push({
          file: path.basename(path.dirname(full)) + '/' + entry.name,
          pattern: re.source,
          context: text.slice(Math.max(0, match.index - 90), match.index + 90).replace(/\s+/gu, ' '),
        })
      }
    }
  }
}

walk(root, 0)
console.log(`zoom/scale writers: ${hits.length}`)
for (const hit of hits.slice(0, 20)) {
  console.log(`\n[${hit.file}] ${hit.pattern}`)
  console.log('   ' + hit.context)
}
