/**
 * Read the shortcut panel through DOM clicks only (no key injection), to learn
 * whether the plugin's three commands are registered in this profile and which
 * key each one resolved to.
 *
 *   node test/diag/probe-shortcuts.mjs --url "<url>" [--cdp 9444]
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
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

await send('Runtime.enable')
await send('Page.enable')
await sleep(9000)

const clickText = (text) => evaluate(`(() => {
  const wanted = ${JSON.stringify(text)}
  const nodes = [...document.querySelectorAll('button, a, li, [role="button"], [role="tab"], [role="menuitem"], [class*="panelRow"]')]
  const hit = nodes.find((node) => (node.textContent ?? '').trim() === wanted || node.getAttribute('aria-label') === wanted)
  if (hit === undefined) return false
  hit.click()
  return true
})()`)

console.log('sidebar rows:', String(await evaluate(`[...document.querySelectorAll('[class*="panelRow"], nav button')].map((n) => (n.textContent ?? '').trim()).filter(Boolean).slice(0, 12).join(' | ')`)))
console.log('avatar candidates:', String(await evaluate(`[...document.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') || (b.textContent ?? '').trim()).filter(Boolean).slice(-8).join(' | ')`)))

// Open settings through the account menu.
const opened = await evaluate(`(() => {
  const candidates = [...document.querySelectorAll('button, [role="button"]')]
  const hit = candidates.find((b) => /账号|账户|profile|account|设置|settings/i.test((b.getAttribute('aria-label') ?? '') + (b.textContent ?? '')))
  if (hit === undefined) return false
  hit.click()
  return true
})()`)
console.log('clicked account entry:', opened)
await sleep(1200)
console.log('menu items:', String(await evaluate(`[...document.querySelectorAll('[role="menuitem"], [class*="menu"] button, [class*="menuItem"]')].map((n) => (n.textContent ?? '').trim()).filter(Boolean).join(' | ')`)))
console.log('clicked 设置:', await clickText('设置'))
await sleep(1500)
console.log('dialog present:', await evaluate(`!!document.querySelector('[role="dialog"]')`))
console.log('dialog sections:', String(await evaluate(`[...document.querySelectorAll('[role="dialog"] button, [role="dialog"] [class*="row"]')].map((n) => (n.textContent ?? '').trim()).filter(Boolean).slice(0, 12).join(' | ')`)))
console.log('clicked 通用设置:', await clickText('通用设置'))
await sleep(1200)
const rows = await evaluate(`[...document.querySelectorAll('[role="dialog"] *')].map((n) => (n.textContent ?? '').trim()).filter((t) => t.length > 1 && t.length < 20).slice(0, 40).join(' | ')`)
console.log('general rows:', String(rows))
console.log('clicked 编辑快捷键:', await clickText('编辑快捷键'))
await sleep(1500)
const shortcutText = await evaluate(`(() => {
  const dialog = document.querySelector('[role="dialog"]')
  return dialog === null ? '(no dialog)' : dialog.innerText.slice(0, 600)
})()`)
console.log('--- shortcut panel text ---')
console.log(String(shortcutText).replace(/\n+/gu, ' / '))

ws.close()
await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`).catch(() => {})
