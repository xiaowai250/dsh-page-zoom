/**
 * Open a DSH web URL through CDP and report what the page actually did.
 *
 *   node test/diag/probe-page.mjs --url "<url>" [--cdp 9444] [--wait 8000]
 */
const argv = process.argv.slice(2)
const option = (name, fallback) => {
  const at = argv.indexOf(`--${name}`)
  return at === -1 ? fallback : argv[at + 1]
}
const url = option('url')
const port = option('cdp', '9444')
const wait = Number(option('wait', '8000'))
if (url === undefined) {
  console.error('usage: node test/diag/probe-page.mjs --url <url>')
  process.exit(2)
}

const target = await (await fetch(`http://127.0.0.1:${port}/json/new?${encodeURI(url)}`, { method: 'PUT' })).json()
const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve) => ws.addEventListener('open', resolve, { once: true }))

let id = 0
const pending = new Map()
const logs = []
ws.addEventListener('message', (event) => {
  const message = JSON.parse(event.data)
  if (message.id !== undefined) {
    pending.get(message.id)?.(message)
    pending.delete(message.id)
    return
  }
  if (message.method === 'Runtime.consoleAPICalled') {
    logs.push(`${message.params.type}: ${message.params.args.map((a) => a.value ?? a.description ?? a.type).join(' ')}`.slice(0, 300))
  }
  if (message.method === 'Runtime.exceptionThrown') {
    logs.push(`EXCEPTION: ${message.params.exceptionDetails.text} ${message.params.exceptionDetails.exception?.description ?? ''}`.slice(0, 400))
  }
  if (message.method === 'Log.entryAdded') {
    logs.push(`log(${message.params.entry.level}): ${message.params.entry.text}`.slice(0, 300))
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

await send('Runtime.enable')
await send('Log.enable')
await send('Page.enable')
await new Promise((resolve) => setTimeout(resolve, wait))

const evaluate = async (expression) => {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  return result.result?.result?.value ?? result.result?.exceptionDetails?.text
}

console.log('title      :', await evaluate('document.title'))
console.log('href       :', await evaluate('location.href'))
console.log('readyState :', await evaluate('document.readyState'))
console.log('scripts    :', await evaluate('document.scripts.length'))
console.log('bodyLen    :', await evaluate('document.body.innerHTML.length'))
console.log('hasLoader  :', await evaluate('typeof window.__ModuleLoader__'))
console.log('hasBoot    :', await evaluate('typeof window.__DSH_BOOT__'))
console.log('bodyText   :', String(await evaluate('document.body.innerText.slice(0, 200)')).replace(/\s+/gu, ' '))
console.log('--- console/network ---')
for (const line of logs.slice(0, 30)) console.log(line)

const shot = await send('Page.captureScreenshot', { format: 'png' })
if (shot.result?.data) {
  const { writeFileSync } = await import('node:fs')
  writeFileSync('test/diag/probe-page.png', Buffer.from(shot.result.data, 'base64'))
  console.log('screenshot: test/diag/probe-page.png')
}
ws.close()
await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`).catch(() => {})
