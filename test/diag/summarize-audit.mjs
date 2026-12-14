/**
 * Print an audit.json in a compact table, so a run can be reviewed without a JSON
 * viewer and without PowerShell's encoding pitfalls.
 *
 *   node test/diag/summarize-audit.mjs test/desktop/audit/round2/audit.json
 */
import { readFileSync } from 'node:fs'

const file = process.argv[2]
if (file === undefined) {
  console.error('usage: node test/diag/summarize-audit.mjs <audit.json>')
  process.exit(2)
}
const report = JSON.parse(readFileSync(file, 'utf8'))
console.log(`url        : ${report.url}`)
console.log(`headerFix  : ${report.headerFix}   dialogsAfterDismiss: ${report.dialogsAfterDismiss}`)
console.log('')

for (const run of report.runs) {
  console.log(`=== requested ${run.requested} -> ${run.factor} via ${run.route}${run.shortcutReached === undefined ? '' : ` (shortcut stuck at ${run.shortcutReached})`} ===`)
  for (const surface of run.surfaces) {
    if (surface.error !== undefined) {
      console.log(`  ${surface.name.padEnd(24)} SKIP  ${surface.error}`)
      continue
    }
    const parts = (surface.headerParts ?? [])
      .map((part) => `${part.name}:${part.w}x${part.h}${part.insideHost === false ? '!OUT' : ''}`)
      .join(' ')
    const clipped = (surface.clipped ?? [])
      .filter((entry) => entry.scroll > 2 || entry.w < 12)
      .map((entry) => `${entry.label}(${entry.w}x${entry.h},scroll=${entry.scroll})`)
      .join(' ')
    const bar = surface.headerBar === null || surface.headerBar === undefined
      ? '-'
      : `${surface.headerBar.position}/${surface.headerBar.height}/${surface.headerBar.pointerEvents}`
    const flags = []
    if (surface.scrollX > 0) flags.push(`scrollX=${surface.scrollX}`)
    if ((surface.overflowers ?? []).length > 0) flags.push(`overflow=${surface.overflowers.length}`)
    if (clipped !== '') flags.push(`clip[${clipped}]`)
    console.log(`  ${surface.name.padEnd(24)} ${String(surface.opened).padEnd(5)} bar=${bar.padEnd(26)} parts=[${parts}] ${flags.join(' ')}`)
  }
  console.log('')
}
