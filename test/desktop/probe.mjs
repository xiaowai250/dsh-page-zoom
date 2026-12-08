/**
 * Two follow-up probes for the desktop CDP run.
 *
 *   node test/desktop/probe.mjs [port]
 *
 * 1. Focus probe: is the window actually focused when send-key.ps1 fires, and
 *    does a user32 chord change the zoom at all?
 * 2. Reload probe: after `Page.reload`, does the stored factor come back, and
 *    when? Prints a timeline so a slow boot cannot be mistaken for a reset.
 */
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'

const PORT = Number(process.argv[2] ?? 9333)
const HERE = dirname(fileURLToPath(import.meta.url))
const SEND_KEY = join(HERE, 'send-key.ps1')

const sh = (command, args) => {
  try {
    return execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return ''
  }
}

const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
const target = targets.find((row) => row.type === 'page' && row.url.startsWith('dsh-app://app'))
if (target === undefined) throw new Error('no dsh-app://app target')

const { default: Ws } = await import(pathToFileURL(
  'C:/Users/test1/AppData/Local/Programs/DeepSeek Harness/resources/app/node_modules/ws/index.js').href)
const socket = new Ws(target.webSocketDebuggerUrl)
await new Promise((resolve) => socket.once('open', resolve))
let next = 1
const pending = new Map()
socket.on('message', (raw) => {
  const message = JSON.parse(raw.toString())
  if (message.id === undefined) return
  const waiter = pending.get(message.id)
  if (waiter === undefined) return
  pending.delete(message.id)
  message.error === undefined ? waiter.resolve(message.result) : waiter.reject(new Error(message.error.message))
})
const send = (method, params = {}) => {
  const id = next
  next += 1
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    socket.send(JSON.stringify({ id, method, params }))
  })
}
const evaluate = async (expression) => {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  return result.result?.value
}
await send('Page.enable')
await send('Runtime.enable')

const STATE = `(() => {
  const root = document.documentElement;
  return JSON.stringify({
    hasFocus: document.hasFocus(),
    active: document.activeElement === null ? null : document.activeElement.tagName,
    visibility: document.visibilityState,
    zoom: getComputedStyle(root).zoom,
    marker: root.hasAttribute('data-page-zoom'),
    stored: localStorage.getItem('dsh.pageZoom.v1'),
    headerFix: document.getElementById('dsh-page-zoom-header-fix') !== null,
  });
})()`
const state = async () => JSON.parse(await evaluate(STATE))

async function pressCdp(name) {
  const table = {
    Equal: { key: '=', code: 'Equal', vk: 187 },
    Minus: { key: '-', code: 'Minus', vk: 189 },
    Digit0: { key: '0', code: 'Digit0', vk: 0x30 },
  }
  const base = { modifiers: 3, key: table[name].key, code: table[name].code,
    windowsVirtualKeyCode: table[name].vk, nativeVirtualKeyCode: table[name].vk }
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base })
  await sleep(250)
}

const pressUser32 = async (name) => {
  const vk = { Equal: 187, Minus: 189, Digit0: 0x30 }[name]
  const output = sh('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', SEND_KEY,
    '-Vk', String(vk), '-Modifiers', 'Ctrl+Alt'])
  await sleep(300)
  return output
}

console.log('--- focus / input path ---')
await pressCdp('Digit0')
console.log('baseline        ', JSON.stringify(await state()))
console.log('user32 output   ', await pressUser32('Equal'))
console.log('after user32    ', JSON.stringify(await state()))
await sleep(400)
console.log('after settle    ', JSON.stringify(await state()))
await pressCdp('Equal')
console.log('after cdp equal ', JSON.stringify(await state()))

console.log('--- reload persistence timeline ---')
await pressCdp('Digit0')
await pressCdp('Minus')
console.log('before reload   ', JSON.stringify(await state()))
await send('Page.reload')
for (let tick = 0; tick < 24; tick += 1) {
  await sleep(500)
  try {
    const row = await state()
    console.log(`+${((tick + 1) * 0.5).toFixed(1)}s`, JSON.stringify(row))
  } catch (error) {
    console.log(`+${((tick + 1) * 0.5).toFixed(1)}s`, 'evaluate failed:', error.message)
  }
}

socket.close()
