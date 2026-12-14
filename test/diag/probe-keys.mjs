/**
 * Diagnose two things the audit depends on: whether the page-zoom plugin is
 * mounted in this profile, and whether CDP key injection reaches the shortcut
 * service.
 *
 *   node test/diag/probe-keys.mjs --url "<url>" [--cdp 9444]
 */
const argv = process.argv.slice(2)
const option = (name, fallback) => {
  const at = argv.indexOf(`--${name}`)
  return at === -1 ? fallback : argv[at + 1]
}
const url = option('url')
const port = option('cdp', '9444')
if (url === undefined) {
  console.error('usage: node test/diag/probe-keys.mjs --url <url>')
  process.exit(2)
}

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
await new Promise((resolve) => setTimeout(resolve, 9000))

console.log('--- loader shape ---')
console.log('keys      :', await evaluate('Object.keys(window.__ModuleLoader__).join(",")'))
console.log('module ids:', String(await evaluate(`(() => {
  const l = window.__ModuleLoader__
  const out = []
  for (const key of ['modules', 'registry', 'loaded', 'entries']) {
    const value = l?.[key]
    if (value && typeof value === 'object') out.push(key + ':' + Object.keys(value).length + ':' + Object.keys(value).slice(0, 5).join('|'))
  }
  return out.join(' ;; ') || '(none)'
})()`)))
console.log('pageZoom registered:', await evaluate(`(() => {
  const html = document.documentElement
  return JSON.stringify({ zoom: html.style.zoom, marked: html.hasAttribute('data-page-zoom'), styleFix: !!document.getElementById('dsh-page-zoom-header-fix') })
})()`))

console.log('--- key injection ---')
await evaluate(`(() => {
  window.__probeKeys = []
  window.addEventListener('keydown', (event) => window.__probeKeys.push({
    key: event.key, code: event.code, ctrl: event.ctrlKey, alt: event.altKey, target: event.target?.tagName,
  }), true)
  return true
})()`)

const chords = [
  { label: 'rawKeyDown ctrl+alt+=', type: 'rawKeyDown', key: '=', code: 'Equal', vk: 187, modifiers: 3 },
  { label: 'keyDown ctrl+alt+=', type: 'keyDown', key: '=', code: 'Equal', vk: 187, modifiers: 3, text: '=' },
]
for (const chord of chords) {
  await send('Input.dispatchKeyEvent', {
    type: chord.type,
    key: chord.key,
    code: chord.code,
    windowsVirtualKeyCode: chord.vk,
    nativeVirtualKeyCode: chord.vk,
    modifiers: chord.modifiers,
    ...(chord.text === undefined ? {} : { text: chord.text, unmodifiedText: chord.text }),
  })
  await send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: chord.key,
    code: chord.code,
    windowsVirtualKeyCode: chord.vk,
    nativeVirtualKeyCode: chord.vk,
    modifiers: chord.modifiers,
  })
  await new Promise((resolve) => setTimeout(resolve, 400))
  const seen = await evaluate('JSON.stringify(window.__probeKeys)')
  const zoom = await evaluate(`document.documentElement.style.zoom`)
  console.log(`${chord.label}: keys=${seen} zoom=${JSON.stringify(zoom)}`)
  await evaluate('window.__probeKeys = []')
}

// A real user holds Ctrl and Alt before the letter arrives; the shortcut service
// tracks held modifiers itself, so a lone key event with modifier flags is not
// enough. Send the whole press/release sequence.
const MODIFIERS = [
  { key: 'Control', code: 'ControlLeft', vk: 17 },
  { key: 'Alt', code: 'AltLeft', vk: 18 },
]
async function pressChord(key, code, vk) {
  for (const modifier of MODIFIERS) {
    await send('Input.dispatchKeyEvent', {
      type: 'rawKeyDown',
      key: modifier.key,
      code: modifier.code,
      windowsVirtualKeyCode: modifier.vk,
      nativeVirtualKeyCode: modifier.vk,
      modifiers: modifier.vk === 17 ? 2 : 3,
    })
  }
  await send('Input.dispatchKeyEvent', {
    type: 'rawKeyDown',
    key,
    code,
    windowsVirtualKeyCode: vk,
    nativeVirtualKeyCode: vk,
    modifiers: 3,
  })
  await send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key,
    code,
    windowsVirtualKeyCode: vk,
    nativeVirtualKeyCode: vk,
    modifiers: 3,
  })
  for (const modifier of [...MODIFIERS].reverse()) {
    await send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: modifier.key,
      code: modifier.code,
      windowsVirtualKeyCode: modifier.vk,
      nativeVirtualKeyCode: modifier.vk,
      modifiers: 0,
    })
  }
  await new Promise((resolve) => setTimeout(resolve, 450))
}

await evaluate('window.__probeKeys = []')
await pressChord('=', 'Equal', 187)
console.log('full sequence ctrl+alt+=: keys=' + (await evaluate('JSON.stringify(window.__probeKeys)')) +
  ' zoom=' + JSON.stringify(await evaluate('document.documentElement.style.zoom')) +
  ' marked=' + (await evaluate(`document.documentElement.hasAttribute('data-page-zoom')`)))

await evaluate('window.__probeKeys = []')
await pressChord('-', 'Minus', 189)
console.log('full sequence ctrl+alt+-: zoom=' + JSON.stringify(await evaluate('document.documentElement.style.zoom')))

await evaluate('window.__probeKeys = []')
await pressChord('0', 'Digit0', 48)
console.log('full sequence ctrl+alt+0: zoom=' + JSON.stringify(await evaluate('document.documentElement.style.zoom')) +
  ' marked=' + (await evaluate(`document.documentElement.hasAttribute('data-page-zoom')`)))

ws.close()
await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`).catch(() => {})
