/**
 * Print how the installed shortcut service decides whether a command may run
 * inside a modal, so a plugin's `modals` list can be matched to the real rule.
 *
 *   $env:ELECTRON_RUN_AS_NODE=1
 *   & "C:\...\DeepSeek Harness.exe" test/diag/shortcut-modals.mjs
 */
import fs from 'node:fs'

const file = process.argv[2]
  ?? 'C:\\Users\\test1\\AppData\\Local\\Programs\\DeepSeek Harness\\resources\\app.asar\\dsh\\node_modules\\@deepseek-ai\\dsh-client-shortcuts\\lib\\client.js'
const text = fs.readFileSync(file, 'utf8')
const needles = ['modals', 'shortcutModal', 'modalSelector', 'region']

for (const needle of needles) {
  let index = -1
  let count = 0
  while ((index = text.indexOf(needle, index + 1)) !== -1 && count < 6) {
    count += 1
    const from = Math.max(0, index - 220)
    const to = Math.min(text.length, index + 260)
    console.log(`\n--- ${needle} #${count} @${index} ---`)
    console.log(text.slice(from, to).replace(/\s+/gu, ' '))
  }
}
