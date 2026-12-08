/**
 * Desktop end-to-end test for dsh-page-zoom, driven over CDP on the real app.
 *
 * Run by a scheduled task, because the run has to restart DeepSeek Harness and
 * takes the calling session's host down with it:
 *
 *   node test/desktop/cdp-run.mjs
 *
 * Sequence: kill the app -> relaunch with `--remote-debugging-port` -> attach on
 * the `dsh-app://app` renderer -> press the real chords through user32 (see
 * send-key.ps1) -> read state over CDP -> screenshot -> restart once more to
 * prove the preference survives -> relaunch normally.
 *
 * Each chord is delivered twice when the first attempt changes nothing: user32
 * first (the real keyboard path), then the DevTools input pipeline. The result
 * records which mechanism reached the command, which is what tells a broken
 * binding apart from a broken input path.
 *
 * Everything is appended to `test/desktop/results/<stamp>.log`, and the outcome
 * to `<stamp>.json`.
 */
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'

const EXE = 'C:\\Users\\test1\\AppData\\Local\\Programs\\DeepSeek Harness\\DeepSeek Harness.exe'
const DEBUG_PORT = 9333
const HERE = dirname(fileURLToPath(import.meta.url))
const RESULTS = join(HERE, 'results')
const SEND_KEY = join(HERE, 'send-key.ps1')
const stamp = new Date().toISOString().replace(/[:.]/gu, '-').slice(0, 19)
const LOG_FILE = join(RESULTS, `${stamp}.log`)
const JSON_FILE = join(RESULTS, `${stamp}.json`)

/** Virtual-key codes for the physical keys the plugin binds. */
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

const appPids = () => sh('powershell', ['-NoProfile', '-Command',
  "(Get-Process -Name 'DeepSeek Harness' -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id) -join ','"])
  .split(',')
  .map((value) => Number(value.trim()))
  .filter((value) => Number.isInteger(value) && value > 0)

async function stopApp() {
  const pids = appPids()
  log(`stopping app pids=${pids.join(',') || 'none'}`)
  for (const pid of pids) sh('taskkill', ['/F', '/T', '/PID', String(pid)])
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (appPids().length === 0) {
      await sleep(1500)
      return
    }
    await sleep(500)
  }
  log('warning: app processes still alive')
}

function startApp({ debug }) {
  const args = debug ? [`--remote-debugging-port=${DEBUG_PORT}`] : []
  log(`starting app ${args.join(' ') || '(no args)'}`)
  const child = spawn(EXE, args, { cwd: dirname(EXE), detached: true, stdio: 'ignore' })
  child.unref()
}

async function targets() {
  try {
    const response = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)
    return await response.json()
  } catch {
    return []
  }
}

async function waitForAppTarget(timeoutMs = 180000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    for (const target of await targets()) {
      if (target.type === 'page' && target.url.startsWith('dsh-app://app')) return target
    }
    await sleep(1000)
  }
  return undefined
}

/** Minimal CDP client over the renderer WebSocket. */
class Cdp {
  static async connect(url) {
    const socket = new WebSocket(url)
    await new Promise((resolve, reject) => {
      socket.onopen = resolve
      socket.onerror = () => reject(new Error('cdp socket error'))
    })
    return new Cdp(socket)
  }

  constructor(socket) {
    this.socket = socket
    this.next = 1
    this.pending = new Map()
    socket.onmessage = (event) => {
      const message = JSON.parse(event.data)
      if (message.id === undefined) return
      const waiter = this.pending.get(message.id)
      if (waiter === undefined) return
      this.pending.delete(message.id)
      if (message.error !== undefined) waiter.reject(new Error(message.error.message))
      else waiter.resolve(message.result)
    }
  }

  send(method, params = {}) {
    const id = this.next
    this.next += 1
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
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
    platform: root.dataset.platform ?? null,
    zoom: getComputedStyle(root).zoom,
    inlineZoom: root.style.zoom,
    marker: root.hasAttribute('data-page-zoom'),
    probeWidth: button === null ? null : Math.round(button.getBoundingClientRect().width * 100) / 100,
    stored: localStorage.getItem('dsh.pageZoom.v1'),
    cookie: document.cookie,
    headerFix: document.getElementById('dsh-page-zoom-header-fix') !== null,
    desktopBridge: typeof window.dshDesktop,
  });
})()`

const state = async (cdp) => JSON.parse(await cdp.evaluate(STATE_EXPRESSION))

/** Press one chord on the real app window through user32. */
async function pressUser32(name) {
  const output = sh('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', SEND_KEY,
    '-Vk', String(VK[name]), '-Modifiers', 'Ctrl+Alt'])
  const sent = output.includes('sent vk=')
  if (!sent) log(`key ${name} not delivered via user32: ${output || '(no output)'}`)
  await sleep(220)
  return sent
}

/** Same chord injected through the DevTools input pipeline (no user32 involved). */
async function pressCdp(cdp, name) {
  const base = {
    modifiers: 3, // Alt | Ctrl
    key: KEY[name].key,
    code: KEY[name].code,
    windowsVirtualKeyCode: VK[name],
    nativeVirtualKeyCode: VK[name],
  }
  await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base })
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base })
  await sleep(220)
}

/**
 * Press a chord and report which delivery mechanism actually reached the command.
 * user32 is the real keyboard path; CDP injection is the fallback probe, and its
 * silence says the native shortcut bridge is the only listener.
 */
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

async function waitForBoot(cdp, timeoutMs = 120000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const ready = await cdp.evaluate(`document.readyState === 'complete' && document.querySelectorAll('button').length > 0`)
      if (ready === true) {
        await sleep(1200)
        return true
      }
    } catch {
      /* renderer still navigating */
    }
    await sleep(500)
  }
  return false
}

async function screenshot(cdp, name) {
  try {
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' })
    const path = join(RESULTS, `${stamp}-${name}.png`)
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
  log('dsh-page-zoom desktop CDP run')
  await stopApp()
  startApp({ debug: true })

  const target = await waitForAppTarget()
  if (target === undefined) {
    assert('CDP 目标出现', false, 'dsh-app://app target never appeared')
    writeFileSync(JSON_FILE, `${JSON.stringify({ stamp, results }, null, 2)}\n`)
    return
  }
  assert('CDP 目标出现', true, target.url)
  const cdp = await Cdp.connect(target.webSocketDebuggerUrl)
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')
  assert('应用就绪', await waitForBoot(cdp))

  const initial = await state(cdp)
  assert('桌面运行时（dsh-app 源 + data-platform）',
    initial.protocol === 'dsh-app:' && typeof initial.platform === 'string',
    `protocol=${initial.protocol} platform=${initial.platform} bridge=${initial.desktopBridge}`)
  assert('插件 Client 半已应用（页头修复样式表已注入）', initial.headerFix === true)

  const resetFirst = await press(cdp, 'Digit0')
  const base = resetFirst.state
  assert('Ctrl+Alt+0 归一到 100%', base.zoom === '1' && base.marker === false,
    `zoom=${base.zoom} marker=${base.marker} via=${resetFirst.mechanism}`)

  const one = await press(cdp, 'Equal')
  const two = await press(cdp, 'Equal')
  const three = await press(cdp, 'Equal')
  const zoomed = three.state
  const mechanisms = [...new Set([one.mechanism, two.mechanism, three.mechanism])].join('/')
  assert('真按键 Ctrl+Alt+= 三级放大到 130%', zoomed.zoom === '1.3',
    `zoom=${zoomed.zoom} 送达机制=${mechanisms}`)
  assert('内联 zoom 生效', zoomed.inlineZoom === '1.3', `inline=${zoomed.inlineZoom}`)
  assert('打上 data-page-zoom 标记', zoomed.marker === true)
  assert('布局真实缩放（按钮矩形变宽）',
    base.probeWidth !== null && zoomed.probeWidth !== null && zoomed.probeWidth / base.probeWidth > 1.25,
    `100%=${base.probeWidth}px 130%=${zoomed.probeWidth}px`)
  assert('写入 localStorage', zoomed.stored === '1.3', `stored=${zoomed.stored}`)
  assert('桌面自定义源不写 cookie', zoomed.cookie.includes('dsh.pageZoom') === false, `cookie="${zoomed.cookie}"`)
  await screenshot(cdp, 'zoom-130')

  for (let step = 0; step < 5; step += 1) await press(cdp, 'Equal')
  const maxed = await state(cdp)
  assert('上限 150%', maxed.zoom === '1.5', `zoom=${maxed.zoom}`)

  for (let step = 0; step < 12; step += 1) await press(cdp, 'Minus')
  const minned = await state(cdp)
  assert('下限 70%', minned.zoom === '0.7', `zoom=${minned.zoom}`)

  await press(cdp, 'Digit0')
  const reset = await state(cdp)
  assert('Ctrl+Alt+0 恢复 100% 并清标记', reset.zoom === '1' && reset.marker === false && reset.inlineZoom === '',
    `zoom=${reset.zoom} marker=${reset.marker}`)

  // Real plugins page: does the header fix actually unclip the actions?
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
  await sleep(1500)

  const headerReport = await cdp.evaluate(`(() => {
    const bar = document.querySelector('[data-natural]');
    const header = bar === null ? null : bar.querySelector('header');
    const parts = bar === null ? [] : [...bar.querySelectorAll('[data-plugin-header-part]')];
    const buttons = header === null ? [] : [...header.querySelectorAll('button')];
    const headerBox = header === null ? null : header.getBoundingClientRect();
    return JSON.stringify({
      found: bar !== null,
      barPosition: bar === null ? null : getComputedStyle(bar).position,
      headerClip: header === null ? null : getComputedStyle(header).clipPath,
      partPositions: parts.map((part) => getComputedStyle(part).position),
      partClips: parts.map((part) => getComputedStyle(part).clipPath),
      headerRight: headerBox === null ? null : Math.round(headerBox.right),
      buttons: buttons.map((button) => {
        const box = button.getBoundingClientRect();
        return { text: button.textContent.trim(), width: Math.round(box.width), right: Math.round(box.right), bottom: Math.round(box.bottom) };
      }),
    });
  })()`)
  const header = JSON.parse(headerReport)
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
  await screenshot(cdp, 'plugins-page-80')

  await cdp.evaluate(`(() => {
    const button = [...document.querySelectorAll('button')].find((node) => node.textContent.trim() === '对话');
    if (button !== undefined) button.click();
  })()`)
  await sleep(800)

  // The preference must survive a full app restart (the desktop source is fixed).
  await press(cdp, 'Digit0')
  await press(cdp, 'Minus')
  const beforeRestart = await state(cdp)
  assert('重启前 90%', beforeRestart.zoom === '0.9' && beforeRestart.stored === '0.9',
    `zoom=${beforeRestart.zoom} stored=${beforeRestart.stored}`)
  cdp.close()

  await stopApp()
  startApp({ debug: true })
  const again = await waitForAppTarget()
  if (again === undefined) {
    assert('重启后 CDP 目标出现', false)
  } else {
    const cdp2 = await Cdp.connect(again.webSocketDebuggerUrl)
    await cdp2.send('Page.enable')
    await cdp2.send('Runtime.enable')
    assert('重启后就绪', await waitForBoot(cdp2))
    const afterRestart = await state(cdp2)
    assert('重启后仍为 90%（偏好保留）', afterRestart.zoom === '0.9' && afterRestart.marker === true,
      `zoom=${afterRestart.zoom} stored=${afterRestart.stored}`)
    await screenshot(cdp2, 'after-restart-90')
    await press(cdp2, 'Digit0')
    const cleaned = await state(cdp2)
    assert('复原到 100%', cleaned.zoom === '1' && cleaned.marker === false, `zoom=${cleaned.zoom}`)
    cdp2.close()
  }

  // Leave the user with a normal launch (no debugging port).
  await stopApp()
  startApp({ debug: false })
  await sleep(5000)
  assert('以正常参数重新启动', appPids().length > 0, `pids=${appPids().join(',')}`)

  const failed = results.filter((row) => row.ok !== true).length
  log(`done: ${results.length - failed}/${results.length} passed`)
  writeFileSync(JSON_FILE, `${JSON.stringify({ stamp, passed: results.length - failed, total: results.length, results }, null, 2)}\n`)
}

main().catch((error) => {
  log(`fatal: ${error.stack ?? error.message}`)
  try {
    writeFileSync(JSON_FILE, `${JSON.stringify({ stamp, fatal: String(error.stack ?? error.message), results }, null, 2)}\n`)
  } catch {
    /* nothing else to do */
  }
  process.exitCode = 1
})
