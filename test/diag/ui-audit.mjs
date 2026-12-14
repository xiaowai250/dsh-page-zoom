/**
 * Audit every DSH surface at several page-zoom factors through CDP.
 *
 * The plugin drives the zoom: the audit presses the real chords (Ctrl+Alt+= / - / 0)
 * and reads the factor back from `document.documentElement.style.zoom`. If the
 * chords do not move the factor (a blocked modal, a lost binding), the run falls
 * back to writing the same attributes the plugin writes, and records that in the
 * report so a layout result is never mistaken for a working binding.
 *
 *   node test/diag/ui-audit.mjs --url "http://127.0.0.1:PORT/?token=..." [--cdp 9444] [--out DIR]
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const argv = process.argv.slice(2)
const option = (name, fallback) => {
  const at = argv.indexOf(`--${name}`)
  return at === -1 ? fallback : argv[at + 1]
}
const URL_TO_OPEN = option('url')
const CDP_PORT = option('cdp', '9444')
const STAMP = new Date().toISOString().replace(/[:.]/gu, '-').slice(0, 19)
const OUT = resolve(option('out', join('test', 'desktop', 'audit', STAMP)))
if (URL_TO_OPEN === undefined) {
  console.error('usage: node test/diag/ui-audit.mjs --url <dsh web url>')
  process.exit(2)
}
mkdirSync(OUT, { recursive: true })

class Cdp {
  constructor(ws) {
    this.ws = ws
    this.id = 0
    this.pending = new Map()
    ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data)
      if (message.id === undefined) return
      const entry = this.pending.get(message.id)
      if (entry === undefined) return
      this.pending.delete(message.id)
      if (message.error === undefined) entry.resolve(message.result)
      else entry.reject(new Error(`${message.error.message} (${entry.method})`))
    })
  }

  static async open(wsUrl) {
    const ws = new WebSocket(wsUrl)
    await new Promise((resolvePromise, reject) => {
      ws.addEventListener('open', resolvePromise, { once: true })
      ws.addEventListener('error', () => reject(new Error('cdp socket error')), { once: true })
    })
    return new Cdp(ws)
  }

  send(method, params = {}) {
    this.id += 1
    const id = this.id
    return new Promise((resolvePromise, reject) => {
      this.pending.set(id, { resolve: resolvePromise, reject, method })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (result.exceptionDetails !== undefined) {
      throw new Error(`evaluate failed: ${result.exceptionDetails.text} ${result.exceptionDetails.exception?.description ?? ''}`)
    }
    return result.result.value
  }

  async screenshot(file) {
    const shot = await this.send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(file, Buffer.from(shot.data, 'base64'))
  }

  close() {
    try {
      this.ws.close()
    } catch {}
  }
}

const sleep = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms))

async function waitFor(cdp, expression, label, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs
  let last
  while (Date.now() < deadline) {
    try {
      last = await cdp.evaluate(expression)
      if (last) return last
    } catch (error) {
      last = String(error.message)
    }
    await sleep(250)
  }
  throw new Error(`timeout waiting for ${label} (last=${JSON.stringify(last)})`)
}

const MODIFIERS = [
  { key: 'Control', code: 'ControlLeft', vk: 17, flag: 2 },
  { key: 'Alt', code: 'AltLeft', vk: 18, flag: 3 },
]

/**
 * A real press sequence: hold modifiers, press the key, release in reverse.
 * `modifierFlags` picks which modifiers to hold (2 = Ctrl, 3 = Ctrl+Alt).
 */
async function pressChord(cdp, { key, code, vk }, modifierFlags = 3) {
  const held = MODIFIERS.filter((modifier) => (modifierFlags & modifier.flag) === modifier.flag)
    .map((modifier) => ({ ...modifier, flag: modifierFlags }))
  for (const modifier of held) {
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'rawKeyDown',
      key: modifier.key,
      code: modifier.code,
      windowsVirtualKeyCode: modifier.vk,
      nativeVirtualKeyCode: modifier.vk,
      modifiers: modifier.flag,
    })
  }
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'rawKeyDown', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: modifierFlags,
  })
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: modifierFlags,
  })
  for (const modifier of [...held].reverse()) {
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: modifier.key,
      code: modifier.code,
      windowsVirtualKeyCode: modifier.vk,
      nativeVirtualKeyCode: modifier.vk,
      modifiers: 0,
    })
  }
  await sleep(260)
}

const CHORDS = {
  in: { key: '=', code: 'Equal', vk: 187 },
  out: { key: '-', code: 'Minus', vk: 189 },
  reset: { key: '0', code: 'Digit0', vk: 48 },
}

const readFactor = (cdp) => cdp.evaluate(`(() => {
  const raw = document.documentElement.style.zoom
  return raw === '' ? 1 : Number(raw)
})()`)

/** Try the plugin's own shortcuts first; report which route produced the factor. */
async function setFactor(cdp, factor) {
  await pressChord(cdp, CHORDS.reset)
  let current = await readFactor(cdp)
  let guard = 0
  while (Math.abs(current - factor) > 0.001 && guard < 14) {
    await pressChord(cdp, factor > current ? CHORDS.in : CHORDS.out)
    const next = await readFactor(cdp)
    if (Math.abs(next - current) < 0.001) break
    current = next
    guard += 1
  }
  if (Math.abs(current - factor) <= 0.001) return { factor: current, route: 'shortcut' }

  // Fallback: write exactly what the plugin writes, so layout can still be judged.
  await cdp.evaluate(`(() => {
    const root = document.documentElement
    if (${factor} === 1) {
      root.style.removeProperty('zoom')
      root.removeAttribute('data-page-zoom')
      return
    }
    root.style.setProperty('zoom', '${factor}')
    root.setAttribute('data-page-zoom', '')
  })()`)
  await sleep(300)
  return { factor: await readFactor(cdp), route: 'fallback', shortcutReached: current }
}

/** Dismiss first-run notices and stray dialogs until none are left. */
async function dismissOverlays(cdp) {
  for (let round = 0; round < 4; round += 1) {
    const open = await cdp.evaluate(`document.querySelectorAll('[role="dialog"]').length`)
    if (open === 0) return
    const clicked = await cdp.evaluate(`(() => {
      const dialog = [...document.querySelectorAll('[role="dialog"]')].at(-1)
      if (dialog === undefined) return false
      const nodes = [...dialog.querySelectorAll('button, [role="button"]')]
      const hit = nodes.find((node) => /继续|知道了|关闭|取消|好的|开始/.test((node.textContent ?? '').trim()))
        ?? nodes.at(-1)
      if (hit === undefined) return false
      hit.click()
      return true
    })()`)
    if (!clicked) return
    await sleep(700)
  }
}

const clickText = (cdp, text) => cdp.evaluate(`(() => {
  const wanted = ${JSON.stringify(text)}
  const nodes = [...document.querySelectorAll('button, a, li, [role="button"], [role="tab"], [role="menuitem"]')]
  const hit = nodes.find((node) => (node.textContent ?? '').trim() === wanted || node.getAttribute('aria-label') === wanted)
  if (hit === undefined) return false
  hit.click()
  return true
})()`)

const MEASURE = `(() => {
  const doc = document.documentElement
  const visible = (el) => el.offsetParent !== null || getComputedStyle(el).position === 'fixed'
  const buttons = [...document.querySelectorAll('button')].filter(visible)
  const clipped = buttons
    .map((b) => {
      const r = b.getBoundingClientRect()
      return {
        label: (b.textContent ?? '').trim().slice(0, 20) || b.getAttribute('aria-label') || '(icon)',
        w: Math.round(r.width), h: Math.round(r.height),
        scroll: b.scrollWidth - b.clientWidth,
      }
    })
    .filter((b) => b.scroll > 2 || b.w < 16 || b.h < 12)
  const parts = [...document.querySelectorAll('[data-plugin-header-part]')].map((el) => {
    const r = el.getBoundingClientRect()
    const host = el.closest('[data-plugin-bar], header, section')?.getBoundingClientRect()
    return {
      name: el.getAttribute('data-plugin-header-part'),
      w: Math.round(r.width), h: Math.round(r.height),
      insideHost: host === undefined ? null : (r.left >= host.left - 1 && r.right <= host.right + 1),
    }
  })
  const overflowers = [...document.querySelectorAll('main *, [class*="page"] *')]
    .filter((el) => {
      if (!visible(el)) return false
      const cs = getComputedStyle(el)
      if (cs.position === 'fixed' || cs.position === 'absolute') return false
      return el.getBoundingClientRect().right > doc.clientWidth + 2
    })
    .slice(0, 6)
    .map((el) => (el.tagName + '.' + String(el.className).split(' ')[0]).slice(0, 50))
  const headerBar = document.querySelector('[data-natural]')
  const barStyle = headerBar === null ? null : (() => {
    const cs = getComputedStyle(headerBar)
    return { position: cs.position, height: cs.height, pointerEvents: cs.pointerEvents }
  })()
  return {
    factor: doc.style.zoom === '' ? 1 : Number(doc.style.zoom),
    marked: doc.hasAttribute('data-page-zoom'),
    scrollX: doc.scrollWidth - doc.clientWidth,
    bodyScrollX: document.body.scrollWidth - document.body.clientWidth,
    buttons: buttons.length,
    dialogs: document.querySelectorAll('[role="dialog"]').length,
    clipped,
    headerParts: parts,
    headerBar: barStyle,
    overflowers,
  }
})()`

const SURFACES = [
  {
    name: 'new-session',
    async open(cdp) {
      await dismissOverlays(cdp)
      await cdp.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))`)
      await sleep(400)
      await clickText(cdp, '新会话')
      await waitFor(cdp, `!!document.querySelector('textarea, [contenteditable="true"]')`, 'composer')
    },
  },
  {
    name: 'session-trajectory',
    async open(cdp) {
      const ok = await clickText(cdp, '轨迹')
      await sleep(700)
      return ok
    },
  },
  {
    name: 'plugins-installed',
    async open(cdp) {
      await clickText(cdp, '插件')
      await waitFor(cdp, `!!document.querySelector('[data-plugin-bar]')`, 'plugins bar')
      await sleep(600)
    },
  },
  {
    name: 'plugins-detail',
    async open(cdp) {
      const opened = await cdp.evaluate(`(() => {
        const card = document.querySelector('[data-plugin-bar] ~ * [class*="cardLink"], [class*="cardLink"]')
        if (card === null) return false
        card.click()
        return true
      })()`)
      await sleep(900)
      return opened
    },
  },
  {
    name: 'plugins-market-tab',
    async open(cdp) {
      await clickText(cdp, '插件')
      await sleep(500)
      const ok = await clickText(cdp, '插件市场')
      await sleep(800)
      return ok
    },
  },
  {
    name: 'plugins-add-dialog',
    async open(cdp) {
      await clickText(cdp, '已安装')
      await sleep(400)
      const ok = await clickText(cdp, '添加插件')
      await sleep(800)
      return ok
    },
  },
  {
    name: 'settings-account',
    async open(cdp) {
      await dismissOverlays(cdp)
      // Both shells bind the product command "打开设置" to Ctrl+, — reachable
      // without knowing where the entry lives in this shell's chrome.
      await pressChord(cdp, { key: ',', code: 'Comma', vk: 188 }, 2)
      await sleep(1400)
      const open = await cdp.evaluate(`document.querySelectorAll('[role="dialog"]').length > 0`)
      if (!open) {
        const openedMore = await clickText(cdp, '更多')
        await sleep(700)
        const clicked = await clickText(cdp, '设置')
        await sleep(1200)
        return openedMore && clicked
      }
      return true
    },
  },
  { name: 'settings-general', async open(cdp) { const ok = await clickText(cdp, '通用设置'); await sleep(800); return ok } },
  { name: 'settings-models', async open(cdp) { const ok = await clickText(cdp, '模型'); await sleep(800); return ok } },
  { name: 'settings-computer-use', async open(cdp) { const ok = await clickText(cdp, '电脑操控'); await sleep(800); return ok } },
  { name: 'settings-agent-preset', async open(cdp) { const ok = await clickText(cdp, 'Agent 预设'); await sleep(800); return ok } },
  {
    name: 'shortcut-panel',
    async open(cdp) {
      await clickText(cdp, '通用设置')
      await sleep(600)
      const ok = await clickText(cdp, '编辑快捷键')
      await sleep(1000)
      return ok
    },
  },
  {
    name: 'schedule',
    async open(cdp) {
      await cdp.evaluate(`document.querySelectorAll('[role="dialog"] button[aria-label*="关闭"], [role="dialog"] button').forEach((b) => { if ((b.getAttribute('aria-label') ?? '').includes('关闭')) b.click() })`)
      await sleep(500)
      await dismissOverlays(cdp)
      await clickText(cdp, '自动化任务')
      await sleep(900)
    },
  },
  {
    name: 'more-menu',
    async open(cdp) {
      const ok = await clickText(cdp, '更多')
      await sleep(800)
      return ok
    },
  },
]

const FACTORS = [1, 0.7, 1.2, 1.5]

const response = await fetch(`http://127.0.0.1:${CDP_PORT}/json/new?${encodeURI(URL_TO_OPEN)}`, { method: 'PUT' })
const target = await response.json()
const cdp = await Cdp.open(target.webSocketDebuggerUrl)
await cdp.send('Page.enable')
await cdp.send('Runtime.enable')
await cdp.send('Page.bringToFront')
await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })

const report = { url: URL_TO_OPEN, startedAt: new Date().toISOString(), factors: FACTORS, runs: [] }

try {
  await waitFor(cdp, `!!window.__ModuleLoader__ && document.body.childElementCount > 0`, 'app shell', 40_000)
  await sleep(3000)
  report.headerFix = await cdp.evaluate(`!!document.getElementById('dsh-page-zoom-header-fix')`)
  await dismissOverlays(cdp)
  report.dialogsAfterDismiss = await cdp.evaluate(`document.querySelectorAll('[role="dialog"]').length`)

  for (const requested of FACTORS) {
    const reached = await setFactor(cdp, requested)
    const run = { requested, ...reached, surfaces: [] }
    report.runs.push(run)

    for (const surface of SURFACES) {
      let opened = true
      try {
        opened = (await surface.open(cdp)) !== false
      } catch (error) {
        run.surfaces.push({ name: surface.name, opened: false, error: String(error.message).slice(0, 180) })
        continue
      }
      await sleep(350)
      let metrics
      try {
        metrics = await cdp.evaluate(MEASURE)
      } catch (error) {
        metrics = { error: String(error.message).slice(0, 180) }
      }
      await cdp.screenshot(join(OUT, `${requested}-${surface.name}.png`))
      run.surfaces.push({ name: surface.name, opened, ...metrics })
    }

    await dismissOverlays(cdp)
  }
} finally {
  report.finishedAt = new Date().toISOString()
  writeFileSync(join(OUT, 'audit.json'), `${JSON.stringify(report, null, 2)}\n`)
  cdp.close()
  await fetch(`http://127.0.0.1:${CDP_PORT}/json/close/${target.id}`).catch(() => {})
  console.log(`report: ${join(OUT, 'audit.json')}`)
}
