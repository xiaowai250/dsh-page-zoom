/**
 * Check whether the shortcut service ignores CDP keys because the page lacks
 * focus, and re-test with focus emulation enabled.
 *
 *   node test/diag/probe-focus.mjs --url "<url>" [--cdp 9444]
 */
const argv = process.argv.slice(2)
const option = (name, fallback) => {
  const at = argv.indexOf(`--${name}`)
  return at === -1 ? fallback : argv[at + 1]
}
const url = option('url')
const port = option('cdp', '9444')

const target = await (await fetch(`http://127.0.0.1:${port}/json/new?${encodeURI(url)}`, { method: 'PUT' })).json()
const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve) => ws.addEventListener('open', resolve, { once: true }))
let id = 0
const pending = new Map()
ws.addEventListener('message', (event) => {
  const message = JSON.parse(event.data)
  if (message.id !== undefined) {
    pending.get(message.id)?.(message)
    pending.delete(message.id)
  }
})
const send = (method, params = {}) => {
  id += 1
  const current = id
  return new Promise((resolve) => {
    pending.set(current, resolve)
    ws.send(JSON.stringify({ id: current, method, params }))
  })
}
const evaluate = async (expression) => {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (result.result?.exceptionDetails) return `ERR ${result.result.exceptionDetails.text}`
  return result.result?.result?.value
}

await send('Runtime.enable')
await send('Page.enable')
await send('Page.bringToFront')
await new Promise((resolve) => setTimeout(resolve, 9000))

console.log('hasFocus      :', await evaluate('document.hasFocus()'))
console.log('visibility    :', await evaluate('document.visibilityState'))
console.log('activeElement :', await evaluate('document.activeElement?.tagName'))

await send('Emulation.setFocusEmulationEnabled', { enabled: true })
await new Promise((resolve) => setTimeout(resolve, 500))
console.log('hasFocus(after):', await evaluate('document.hasFocus()'))

async function pressChord(key, code, vk) {
  for (const modifier of [{ key: 'Control', code: 'ControlLeft', vk: 17 }, { key: 'Alt', code: 'AltLeft', vk: 18 }]) {
    await send('Input.dispatchKeyEvent', {
      type: 'rawKeyDown', key: modifier.key, code: modifier.code,
      windowsVirtualKeyCode: modifier.vk, nativeVirtualKeyCode: modifier.vk,
      modifiers: modifier.vk === 17 ? 2 : 3,
    })
  }
  await send('Input.dispatchKeyEvent', {
    type: 'rawKeyDown', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: 3,
  })
  await send('Input.dispatchKeyEvent', {
    type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: 3,
  })
  for (const modifier of [{ key: 'Alt', code: 'AltLeft', vk: 18 }, { key: 'Control', code: 'ControlLeft', vk: 17 }]) {
    await send('Input.dispatchKeyEvent', {
      type: 'keyUp', key: modifier.key, code: modifier.code,
      windowsVirtualKeyCode: modifier.vk, nativeVirtualKeyCode: modifier.vk, modifiers: 0,
    })
  }
  await new Promise((resolve) => setTimeout(resolve, 500))
}

for (const [label, key, code, vk] of [['in', '=', 'Equal', 187], ['in', '=', 'Equal', 187], ['out', '-', 'Minus', 189], ['reset', '0', 'Digit0', 48]]) {
  await pressChord(key, code, vk)
  console.log(`after ${label}:`, JSON.stringify(await evaluate(`({ zoom: document.documentElement.style.zoom, marked: document.documentElement.hasAttribute('data-page-zoom') })`)))
}

// Does the shortcut panel list the plugin commands at all?
console.log('--- shortcut registry probe ---')
console.log('modal count:', await evaluate(`document.querySelectorAll('[data-shortcut-modal]').length`))
ws.close()
await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`).catch(() => {})
