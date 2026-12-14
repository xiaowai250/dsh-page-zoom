/**
 * One-shot documentation refresh for the DSH 0.3 UI names.
 *
 *   node scripts/refresh-docs-0.3.mjs [--check]
 *
 * DSH 0.3 renamed the shortcut panel from 「快捷键速查」 to 「设置 → 通用设置 → 快捷键」,
 * so every install/support document must point at the new path. `--check` only
 * reports leftovers and exits non-zero when any remain.
 */
import { readFileSync, writeFileSync } from 'node:fs'

const FILES = ['README.md', 'SHARE.md', 'docs/DETAIL.md']

const REPLACEMENTS = [
  ['三个动作都出现在「快捷键速查」里，可在设置中改键。',
    '三个动作都出现在「设置 → 通用设置 → 快捷键」里，可改键。'],
  ['三个动作都出现在「快捷键速查」里（分组：应用操作），可以改键。',
    '三个动作都出现在「设置 → 通用设置 → 快捷键」里（分组：应用操作），可以改键。'],
  ['**设置 → 快捷键速查** 里', '**设置 → 通用设置 → 快捷键** 里'],
  ['需要自己在快捷键速查里改', '需要自己在「设置 → 通用设置 → 快捷键」里改'],
  ['（在 0.2.2-rc.5 上开发与验证）', '（在 0.2.2-rc.5 上开发，0.3.0-rc.1 上复验）'],
  ['（本插件在 Desktop 0.2.2-rc.5 上实测）', '（本插件在 Desktop 0.2.2-rc.5 与 0.3.0-rc.1 上实测）'],
  ['`从 1.0.2 更新到 1.0.3`', '`从旧版更新到新版`'],
]

const check = process.argv.includes('--check')
let changed = 0
let leftovers = 0

for (const file of FILES) {
  let text
  try {
    text = readFileSync(file, 'utf8')
  } catch {
    continue
  }
  let next = text
  for (const [from, to] of REPLACEMENTS) {
    if (next.includes(from)) next = next.split(from).join(to)
  }
  if (next !== text) {
    changed += 1
    if (check) {
      console.log(`would update ${file}`)
    } else {
      writeFileSync(file, next)
      console.log(`updated ${file}`)
    }
  }
  for (const line of next.split(/\r?\n/u)) {
    if (line.includes('快捷键速查')) {
      leftovers += 1
      console.log(`leftover in ${file}: ${line.trim()}`)
    }
  }
}

console.log(`files changed: ${changed}, leftover mentions: ${leftovers}`)
if (check && leftovers > 0) process.exit(1)
