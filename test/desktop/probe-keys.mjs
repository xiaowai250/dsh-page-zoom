/**
 * Why does a real Ctrl+Alt chord do nothing while an injected one works?
 *
 *   node test/desktop/probe-keys.mjs [port]
 *
 * Installs a capture-phase keydown recorder in the renderer, fires the chord
 * through user32 and through CDP, then prints what actually arrived: key, code,
 * modifier flags, AltGraph state, and whether something already consumed it.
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
  if (result.exceptionDetails !== undefined) throw new Error(result.exceptionDetails.text)
  return result.result?.value
}
await send('Runtime.enable')

await evaluate(`(() => {
  window.__keyProbe = [];
  if (window.__keyProbeInstalled !== true) {
    window.__keyProbeInstalled = true;
    // Capture phase: read the event before any app handler can preventDefault it.
    document.addEventListener('keydown', (event) => {
      window.__keyProbe.push({
        key: event.key, code: event.code,
        ctrl: event.ctrlKey, alt: event.altKey, shift: event.shiftKey, meta: event.metaKey,
        altGraph: event.getModifierState('AltGraph'),
        repeat: event.repeat, isTrusted: event.isTrusted,
        prevented: event.defaultPrevented,
      });
    }, true);
    document.addEventListener('keyup', (event) => {
      window.__keyProbe.push({ up: true, key: event.key, code: event.code, altGraph: event.getModifierState('AltGraph'), isTrusted: event.isTrusted });
    }, true);
  }
  return 'installed';
})()`)

const readProbe = async () => JSON.parse(await evaluate('JSON.stringify(window.__keyProbe)'))
const clearProbe = () => evaluate('window.__keyProbe.length = 0')

const state = async () => JSON.parse(await evaluate(`(() => {
  const root = document.documentElement;
  return JSON.stringify({ zoom: getComputedStyle(root).zoom, stored: localStorage.getItem('dsh.pageZoom.v1') });
})()`))

console.log('baseline', JSON.stringify(await state()))
await clearProbe()
console.log('user32:', sh('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', SEND_KEY,
  '-Vk', '187', '-Modifiers', 'Ctrl+Alt']))
await sleep(500)
console.log('after user32 events:', JSON.stringify(await readProbe(), null, 2))
console.log('after user32 state :', JSON.stringify(await state()))

await clearProbe()
const base = { modifiers: 3, key: '=', code: 'Equal', windowsVirtualKeyCode: 187, nativeVirtualKeyCode: 187 }
await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base })
await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base })
await sleep(400)
console.log('after cdp events   :', JSON.stringify(await readProbe(), null, 2))
console.log('after cdp state    :', JSON.stringify(await state()))

// Control: does a real single-modifier chord arrive at all?
await clearProbe()
const zoomBefore = (await state()).zoom
console.log('user32 ctrl+= :', sh('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', SEND_KEY,
  '-Vk', '189', '-Modifiers', 'Ctrl']))
await sleep(400)
console.log('after ctrl- events :', JSON.stringify(await readProbe()))
console.log('after ctrl- state  :', JSON.stringify(await state()), 'zoomBefore=', zoomBefore)

socket.close()
