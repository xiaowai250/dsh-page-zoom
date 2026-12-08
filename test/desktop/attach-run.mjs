/**
 * Attach-only desktop test for dsh-page-zoom over CDP.
 *
 *   node test/desktop/attach-run.mjs [port]
 *
 * Unlike cdp-run.mjs this never restarts anything: it talks to an app that was
 * already launched with `--remote-debugging-port`, so the calling session and the
 * user's window survive. It answers three questions the earlier rounds could not:
 *
 *   1. did the plugin's client half actually apply (header-fix stylesheet)?
 *   2. does a real Ctrl+Alt chord reach the command, and through which path?
 *   3. does the real plugins page header lose its sticky clip below 100%?
 *
 * Results land in `test/desktop/results/attach-<stamp>.json`.
 */
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'

const PORT = Number(process.argv[2] ?? 9333)
const HERE = dirname(fileURLToPath(import.meta.url))
const RESULTS = join(HERE, 'results')
const SEND_KEY = join(HERE, 'send-key.ps1')
const stamp = new Date().toISOString().replace(/[:.]/gu, '-').slice(0, 19)
const JSON_FILE = join(RESULTS, `attach-${stamp}.json`)
const LOG_FILE = join(RESULTS, `attach-${stamp}.log`)

const VK = { Equal: 187, Minus: 189, Digit0: 0x30 }
const KEY = {
  Equal: { key: '=', code: 'Equal' },
  Minus: { key: '-', code: 'Minus' },
  Digit0: { key: '0', code: 'Digit0' },
}

const results = []
const log = (message) => {
  const line = `[${new Date().toISOString().slice(11, 19)}] ${message}`
  console.log(line)
  appendFileSync(LOG_FILE, `${line}\n`)
}
const assert = (name, ok, detail = '') => {
  results.push({ name, ok: ok === true, detail })
  log(`${ok === true ? 'PASS' : 'FAIL'} ${name}${detail === '' ? '' : ` — ${detail}`}`)
  return ok === true
}

const sh = (command, args) => {
  try {
    return execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return ''
  }
}

/** Open a WebSocket, preferring the global one and falling back to the app's `ws`. */
async function openSocket(url, timeoutMs = 8000) {
  const attempt = async (factory) => {
    const socket = await factory()
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('websocket open timeout')), timeoutMs)
      socket.addEventListener('open', () => {
        clearTimeout(timer)
        resolve()
      })
      socket.addEventListener('error', (event) => {
        clearTimeout(timer)
        reject(new Error(`websocket error ${event?.message ?? ''}`))
      })
    })
    return socket
  }

  try {
    return { socket: await attempt(() => Promise.resolve(new WebSocket(url))), kind: 'global' }
  } catch (error) {
    log(`global WebSocket failed (${error.message}); falling back to ws`)
  }
  const wsModule = await import(pathToFileURL(
    'C:/Users/test1/AppData/Local/Programs/DeepSeek Harness/resources/app/node_modules/ws/index.js').href)
  const Ws = wsModule.default ?? wsModule.WebSocket
  return { socket: await attempt(() => Promise.resolve(new Ws(url))), kind: 'ws' }
}

class Cdp {
  constructor(socket, kind) {
    this.socket = socket
    this.kind = kind
    this.next = 1
    this.pending = new Map()
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data)
      if (message.id === undefined) return
      const waiter = this.pending.get(message.id)
      if (waiter === undefined) return
      this.pending.delete(message.id)
      if (message.error !== undefined) waiter.reject(new Error(message.error.message))
      else waiter.resolve(message.result)
    })
  }

  send(method, params = {}, timeoutMs = 15000) {
    const id = this.next
    this.next += 1
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`${method} timed out`))
      }, timeoutMs)
      this.pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer)
          resolve(value)
        },
        reject: (error) => {
          clearTimeout(timer)
          reject(error)
        },
      })
      this.socket.send(JSON.stringify({ id, method, params }))
    })
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (result.exceptionDetails !== undefined) throw new Error(result.exceptionDetails.text ?? 'evaluate threw')
    return result.result?.value
  }

  close() {
    this.socket.close()
  }
}

const STATE_EXPRESSION = `(() => {
  const root = document.documentElement;
  const button = document.querySelector('button');
  return JSON.stringify({
    protocol: location.protocol,
    href: location.href,
    platform: root.dataset.platform ?? null,
    zoom: getComputedStyle(root).zoom,
    inlineZoom: root.style.zoom,
    marker: root.hasAttribute('data-page-zoom'),
    probeWidth: button === null ? null : Math.round(button.getBoundingClientRect().width * 100) / 100,
    stored: localStorage.getItem('dsh.pageZoom.v1'),
    cookie: document.cookie,
    headerFix: document.getElementById('dsh-page-zoom-header-fix') !== null,
    desktopBridge: typeof window.dshDesktop,
    innerWidth: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
  });
})()`

const state = async (cdp) => JSON.parse(await cdp.evaluate(STATE_EXPRESSION))

async function pressUser32(name) {
  const output = sh('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', SEND_KEY,
    '-Vk', String(VK[name]), '-Modifiers', 'Ctrl+Alt'])
  const sent = output.includes('sent vk=')
  if (!sent) log(`key ${name} user32 delivery: ${output || '(no output)'}`)
  await sleep(260)
  return sent
}

async function pressCdp(cdp, name) {
  const base = {
    modifiers: 3,
    key: KEY[name].key,
    code: KEY[name].code,
    windowsVirtualKeyCode: VK[name],
    nativeVirtualKeyCode: VK[name],
  }
  await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base })
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base })
  await sleep(260)
}

async function press(cdp, name) {
  const before = await state(cdp)
  const signature = (row) => `${row.zoom}|${row.marker}`
  await pressUser32(name)
  const afterNative = await state(cdp)
  if (signature(afterNative) !== signature(before)) return { mechanism: 'user32', state: afterNative }
  await pressCdp(cdp, name)
  const afterCdp = await state(cdp)
  if (signature(afterCdp) !== signature(before)) return { mechanism: 'cdp', state: afterCdp }
  return { mechanism: 'none', state: afterCdp }
}

async function screenshot(cdp, name) {
  try {
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' })
    const path = join(RESULTS, `attach-${stamp}-${name}.png`)
    writeFileSync(path, Buffer.from(shot.data, 'base64'))
    log(`screenshot ${path}`)
    return path
  } catch (error) {
    log(`screenshot ${name} failed: ${error.message}`)
    return undefined
  }
}

async function main() {
  mkdirSync(RESULTS, { recursive: true })
  log(`attach run on port ${PORT}`)

  const response = await fetch(`http://127.0.0.1:${PORT}/json/list`)
  const targets = await response.json()
  const target = targets.find((row) => row.type === 'page' && row.url.startsWith('dsh-app://app'))
  if (target === undefined) {
    assert('找到 dsh-app://app 目标', false, `targets=${targets.map((row) => row.url).join(',')}`)
    return
  }
  assert('找到 dsh-app://app 目标', true, target.url)

  const { socket, kind } = await openSocket(target.webSocketDebuggerUrl)
  log(`websocket open via ${kind}`)
  const cdp = new Cdp(socket, kind)
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')

  const initial = await state(cdp)
  assert('桌面运行时（dsh-app 源 + data-platform）',
    initial.protocol === 'dsh-app:' && typeof initial.platform === 'string',
    `protocol=${initial.protocol} platform=${initial.platform} bridge=${initial.desktopBridge}`)
  assert('插件 Client 半已应用（页头修复样式表已注入）', initial.headerFix === true,
    `headerFix=${initial.headerFix} zoom=${initial.zoom} stored=${initial.stored}`)

  const resetFirst = await press(cdp, 'Digit0')
  const base = resetFirst.state
  assert('Ctrl+Alt+0 归一到 100%', base.zoom === '1' && base.marker === false,
    `zoom=${base.zoom} marker=${base.marker} via=${resetFirst.mechanism}`)

  const steps = []
  for (let index = 0; index < 3; index += 1) steps.push(await press(cdp, 'Equal'))
  const zoomed = steps[steps.length - 1].state
  const mechanisms = [...new Set(steps.map((row) => row.mechanism))].join('/')
  assert('Ctrl+Alt+= 三级放大到 130%', zoomed.zoom === '1.3', `zoom=${zoomed.zoom} 送达=${mechanisms}`)
  assert('内联 zoom 生效', zoomed.inlineZoom === '1.3', `inline=${zoomed.inlineZoom}`)
  assert('打上 data-page-zoom 标记', zoomed.marker === true)
  assert('布局真实缩放（按钮矩形变宽）',
    base.probeWidth !== null && zoomed.probeWidth !== null && zoomed.probeWidth / base.probeWidth > 1.25,
    `100%=${base.probeWidth}px 130%=${zoomed.probeWidth}px`)
  assert('写入 localStorage', zoomed.stored === '1.3', `stored=${zoomed.stored}`)
  assert('桌面自定义源不写 cookie', zoomed.cookie.includes('dsh.pageZoom') === false, `cookie="${zoomed.cookie}"`)
  assert('放大时无横向溢出', zoomed.scrollWidth <= zoomed.innerWidth + 1,
    `scrollWidth=${zoomed.scrollWidth} innerWidth=${zoomed.innerWidth}`)
  await screenshot(cdp, 'zoom-130')

  for (let index = 0; index < 5; index += 1) await press(cdp, 'Equal')
  const maxed = await state(cdp)
  assert('上限 150%', maxed.zoom === '1.5', `zoom=${maxed.zoom}`)

  for (let index = 0; index < 12; index += 1) await press(cdp, 'Minus')
  const minned = await state(cdp)
  assert('下限 70%', minned.zoom === '0.7', `zoom=${minned.zoom}`)
  assert('缩小时无横向溢出', minned.scrollWidth <= minned.innerWidth + 1,
    `scrollWidth=${minned.scrollWidth} innerWidth=${minned.innerWidth}`)

  await press(cdp, 'Digit0')
  const reset = await state(cdp)
  assert('Ctrl+Alt+0 恢复 100% 并清标记', reset.zoom === '1' && reset.marker === false && reset.inlineZoom === '',
    `zoom=${reset.zoom} marker=${reset.marker}`)

  // Real plugins page at 80%: is the measured header actually unclipped?
  await press(cdp, 'Minus')
  await press(cdp, 'Minus')
  const beforeNav = await state(cdp)
  assert('导航前 80%', beforeNav.zoom === '0.8', `zoom=${beforeNav.zoom}`)

  const openPlugins = `(() => {
    const exact = [...document.querySelectorAll('button')].find((node) => node.textContent.trim() === '插件');
    if (exact !== undefined) { exact.click(); return 'clicked'; }
    const toggle = [...document.querySelectorAll('button')].find((node) =>
      /侧边栏|sidebar|展开/iu.test(node.getAttribute('aria-label') ?? ''));
    if (toggle === undefined) return 'not-found';
    toggle.click();
    return 'expanded';
  })()`
  const navigation = await cdp.evaluate(openPlugins)
  if (navigation === 'expanded') {
    await sleep(700)
    await cdp.evaluate(`(() => {
      const exact = [...document.querySelectorAll('button')].find((node) => node.textContent.trim() === '插件');
      if (exact !== undefined) exact.click();
    })()`)
  }
  await sleep(1800)

  const header = JSON.parse(await cdp.evaluate(`(() => {
    const bar = document.querySelector('[data-natural]');
    const header = bar === null ? null : bar.querySelector('header');
    const parts = bar === null ? [] : [...bar.querySelectorAll('[data-plugin-header-part]')];
    const buttons = header === null ? [] : [...header.querySelectorAll('button')];
    const box = header === null ? null : header.getBoundingClientRect();
    return JSON.stringify({
      found: bar !== null,
      barPosition: bar === null ? null : getComputedStyle(bar).position,
      headerClip: header === null ? null : getComputedStyle(header).clipPath,
      headerHeight: box === null ? null : Math.round(box.height),
      partPositions: parts.map((part) => getComputedStyle(part).position),
      partClips: parts.map((part) => getComputedStyle(part).clipPath),
      headerRight: box === null ? null : Math.round(box.right),
      buttons: buttons.map((button) => {
        const rect = button.getBoundingClientRect();
        return { text: button.textContent.trim(), width: Math.round(rect.width), right: Math.round(rect.right), bottom: Math.round(rect.bottom) };
      }),
    });
  })()`))

  assert('打开「插件」页', navigation === 'clicked' || navigation === 'expanded', navigation)
  assert('真实页头带 data-natural', header.found === true)
  if (header.found === true) {
    assert('修复后页头不再吸附（position: static）', header.barPosition === 'static', `bar=${header.barPosition}`)
    assert('修复后页头不被裁切（clip-path: none）', header.headerClip === 'none', `clip=${header.headerClip}`)
    assert('修复后各分块回到文档流',
      header.partPositions.every((value) => value === 'static') && header.partClips.every((value) => value === 'none'),
      `positions=${header.partPositions.join('/')} clips=${header.partClips.join('/')}`)
    const visible = header.buttons.filter((button) => button.width > 0 && button.right <= header.headerRight + 1)
    assert('页头按钮都在页头框内（未被 clip 吞掉）',
      header.buttons.length > 0 && visible.length === header.buttons.length,
      `buttons=${JSON.stringify(header.buttons)} headerRight=${header.headerRight}`)
  }
  await screenshot(cdp, 'plugins-80')

  // Returning to 100% must restore the sticky header.
  await press(cdp, 'Digit0')
  const backAt100 = await state(cdp)
  const restoredHeader = JSON.parse(await cdp.evaluate(`(() => {
    const bar = document.querySelector('[data-natural]');
    return JSON.stringify({ barPosition: bar === null ? null : getComputedStyle(bar).position });
  })()`))
  assert('回到 100% 后页头恢复吸附', backAt100.zoom === '1' &&
    (restoredHeader.barPosition === null || restoredHeader.barPosition !== 'static'),
    `zoom=${backAt100.zoom} bar=${restoredHeader.barPosition}`)

  // Same-origin reload must restore the stored factor (desktop origin is fixed).
  await press(cdp, 'Minus')
  const beforeReload = await state(cdp)
  assert('重载前 90%', beforeReload.zoom === '0.9', `zoom=${beforeReload.zoom} stored=${beforeReload.stored}`)
  await cdp.send('Page.reload')
  // The plugin only reapplies once the client module has loaded again, so poll
  // instead of guessing a boot duration. The first reads may land on a destroying
  // execution context and throw, which is expected during a reload.
  let afterReload = beforeReload
  for (let attempt = 0; attempt < 40; attempt += 1) {
    await sleep(500)
    try {
      afterReload = await state(cdp)
    } catch {
      continue
    }
    if (afterReload.headerFix === true && afterReload.zoom === '0.9') break
  }
  assert('重载后仍为 90%（偏好保留）', afterReload.zoom === '0.9' && afterReload.marker === true,
    `zoom=${afterReload.zoom} stored=${afterReload.stored} headerFix=${afterReload.headerFix}`)
  await screenshot(cdp, 'after-reload-90')

  await press(cdp, 'Digit0')
  const cleaned = await state(cdp)
  assert('收尾回到 100%', cleaned.zoom === '1' && cleaned.marker === false, `zoom=${cleaned.zoom}`)

  cdp.close()
  const failed = results.filter((row) => row.ok !== true).length
  log(`done: ${results.length - failed}/${results.length} passed`)
  writeFileSync(JSON_FILE, `${JSON.stringify({ stamp, passed: results.length - failed, total: results.length, results }, null, 2)}\n`)
  spawn('powershell', ['-NoProfile', '-Command',
    `(New-Object -ComObject WScript.Shell).Popup('dsh-page-zoom attach run finished: ${results.length - failed}/${results.length}', 5, 'CDP test', 64)`],
  { detached: true, stdio: 'ignore' }).unref()
}

main().catch((error) => {
  log(`fatal: ${error.stack ?? error.message}`)
  const failed = results.filter((row) => row.ok !== true).length
  try {
    writeFileSync(JSON_FILE, `${JSON.stringify({ stamp, fatal: String(error.stack ?? error.message), passed: results.length - failed, total: results.length, results }, null, 2)}\n`)
  } catch {
    /* nothing else to do */
  }
  // The live WebSocket would keep the event loop alive forever otherwise.
  setTimeout(() => process.exit(1), 200).unref()
  process.exit(1)
})
