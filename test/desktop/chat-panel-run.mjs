/**
 * Real active-conversation regression for the DSH 0.3.0-rc.3 Session panel
 * (the docked "环境" card beside the chat) and the composer's centering.
 *
 * Attach-only to a DISPOSABLE Desktop instance that is already showing an
 * active conversation (a sent message with an error is sufficient; no model
 * response is needed). It never creates a conversation or uses the real
 * profile. Start the instance as described in docs/CHAT-PANEL-1.1.1.md, then:
 *
 *   node test/desktop/chat-panel-run.mjs --port 9344
 *
 * The runner resets to 100%, walks real shortcut chords to 200%, then back
 * down through the low range. At each step it checks the docked panel is
 * rendered, its dock probe is at least 1 CSS px, the composer stays separated
 * from the panel and remains centred inside its own composer seat.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'

const argv = process.argv.slice(2)
const option = (name, fallback) => {
  const at = argv.indexOf(`--${name}`)
  return at === -1 ? fallback : argv[at + 1]
}
const PORT = Number(option('port', '9344'))
const HERE = fileURLToPath(new URL('.', import.meta.url))
const STAMP = new Date().toISOString().replace(/[:.]/gu, '-').slice(0, 19)
const OUT = option('out', join(HERE, 'results', `chat-panel-${STAMP}`))
mkdirSync(OUT, { recursive: true })

const results = []
const screenshots = []
function check(name, ok, detail = '') {
  results.push({ name, ok: ok === true, detail })
  console.log(`${ok === true ? 'PASS' : 'FAIL'} ${name}${detail === '' ? '' : ` — ${detail}`}`)
  return ok === true
}

class Cdp {
  constructor(ws) {
    this.ws = ws
    this.next = 1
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

  static async open(url) {
    const ws = new WebSocket(url)
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true })
      ws.addEventListener('error', () => reject(new Error('CDP socket error')), { once: true })
    })
    return new Cdp(ws)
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
        resolve: (value) => { clearTimeout(timer); resolve(value) },
        reject: (error) => { clearTimeout(timer); reject(error) },
      })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (result.exceptionDetails !== undefined) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text)
    return result.result.value
  }

  async screenshot(name) {
    const shot = await this.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
    const file = join(OUT, name)
    writeFileSync(file, Buffer.from(shot.data, 'base64'))
    screenshots.push(file)
  }

  close() { this.ws.close() }
}

const KEY = {
  '=': { key: '=', code: 'Equal', vk: 187 },
  '-': { key: '-', code: 'Minus', vk: 189 },
  '0': { key: '0', code: 'Digit0', vk: 48 },
}
const MOD = {
  ctrl: { key: 'Control', code: 'ControlLeft', vk: 17, flag: 2 },
  alt: { key: 'Alt', code: 'AltLeft', vk: 18, flag: 1 },
}

/** A complete real chord: Ctrl+Alt down, key down/up, modifiers up. */
async function press(cdp, token) {
  const k = KEY[token]
  const held = [MOD.ctrl, MOD.alt]
  const flags = held.reduce((value, modifier) => value | modifier.flag, 0)
  for (const modifier of held) {
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'rawKeyDown', key: modifier.key, code: modifier.code,
      windowsVirtualKeyCode: modifier.vk, nativeVirtualKeyCode: modifier.vk, modifiers: flags,
    })
  }
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'rawKeyDown', key: k.key, code: k.code,
    windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk, modifiers: flags,
  })
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'keyUp', key: k.key, code: k.code,
    windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk, modifiers: flags,
  })
  for (const modifier of [...held].reverse()) {
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'keyUp', key: modifier.key, code: modifier.code,
      windowsVirtualKeyCode: modifier.vk, nativeVirtualKeyCode: modifier.vk, modifiers: 0,
    })
  }
  await sleep(260)
}

const MEASURE = `(() => {
  const root = document.documentElement;
  const box = (node) => { if (node === null || node === undefined) return null; const r = node.getBoundingClientRect();
    return { left: +r.left.toFixed(2), top: +r.top.toFixed(2), right: +r.right.toFixed(2), bottom: +r.bottom.toFixed(2), width: +r.width.toFixed(2), height: +r.height.toFixed(2) }; };
  const panel = document.querySelector('[data-session-panel]');
  const probe = document.querySelector('[data-session-panel-probe]');
  const input = document.querySelector('[role="textbox"]');
  const seat = document.querySelector('[data-composer-seat]');
  const frame = document.querySelector('[data-rightbar-col]')?.parentElement;
  const content = document.querySelector('[data-conversation-content]');
  const scroll = document.querySelector('[data-conversation-scroll]');
  const sidebarCol = frame?.children[0];
  const centerCol = frame?.children[1];
  return {
    zoom: getComputedStyle(root).zoom,
    inlineZoom: root.style.getPropertyValue('zoom'),
    marker: root.hasAttribute('data-page-zoom'),
    dockMode: root.getAttribute('data-page-zoom-dock'),
    factorProperty: root.style.getPropertyValue('--dsh-page-zoom-factor'),
    stored: localStorage.getItem('dsh.pageZoom.v1'),
    markerPresent: root.hasAttribute('data-page-zoom'),
    viewport: { width: innerWidth, height: innerHeight },
    document: { width: root.scrollWidth, height: root.scrollHeight },
    panel: panel === null ? null : { presentation: panel.dataset.sessionPanel, rect: box(panel), text: panel.innerText.slice(0, 100) },
    probe: probe === null ? null : {
      rect: box(probe), cssWidth: getComputedStyle(probe).width, maxWidth: getComputedStyle(probe).maxWidth,
      minWidth: getComputedStyle(probe).minWidth, reserve: probe.hasAttribute('data-session-panel-reserve'),
    },
    input: box(input), seat: box(seat),
    frame: {
      rect: box(frame), grid: frame === null ? null : getComputedStyle(frame).gridTemplateColumns,
      sidebar: box(sidebarCol), center: box(centerCol),
    },
    layout: content === null || scroll === null ? null : {
      contentWidth: getComputedStyle(content).getPropertyValue('--dsh-chat-content-width').trim(),
      reserveMax: getComputedStyle(content).getPropertyValue('--dsh-chat-end-reserve-max').trim(),
      endInset: getComputedStyle(content).getPropertyValue('--dsh-chat-end-inset').trim(),
      scrollPaddingRight: getComputedStyle(scroll).paddingInlineEnd,
      scrollClientWidth: scroll.clientWidth,
      publishedViewportWidth: content.style.getPropertyValue('--dsh-conversation-viewport-width').trim(),
    },
  };
})()`

async function main() {
  const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  const target = targets.find((row) => row.type === 'page' && row.url.startsWith('dsh-app://app'))
  if (target === undefined) throw new Error(`no dsh-app://app target on CDP port ${PORT}`)
  const cdp = await Cdp.open(target.webSocketDebuggerUrl)
  let installedVersion
  try {
    const local = process.env.LOCALAPPDATA ?? join(process.env.USERPROFILE ?? '', 'AppData', 'Local')
    installedVersion = JSON.parse(readFileSync(join(local, 'Programs', 'DeepSeek Harness', 'resources', 'app', 'package.json'), 'utf8')).version
  } catch { /* informational */ }
  const pluginVersion = JSON.parse(readFileSync(join(HERE, '..', '..', 'package.json'), 'utf8')).version
  const report = {
    startedAt: new Date().toISOString(), installedVersion, pluginVersion,
    fixture: option('fixture', 'existing active conversation'), results, screenshots, steps: [],
  }
  const measure = () => cdp.evaluate(MEASURE)
  const measureFor = async (expected) => {
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const value = await measure()
      // The shortcut changes `zoom` synchronously, while DSH publishes its
      // layout variables from ResizeObserver callbacks on following frames.
      // Wait until the scrollport width has been republished so geometry is
      // measured after the host finishes reacting to the zoom change.
      const widthSettled = value.layout === null
        || Math.abs(Number.parseFloat(value.layout.publishedViewportWidth) - value.layout.scrollClientWidth) <= 1
      if (Math.abs(Number(value.zoom) - Number(expected)) < 0.001 && widthSettled) {
        await sleep(160)
        return measure()
      }
      await sleep(120)
    }
    return measure()
  }
  const inspect = (label, value, expectedDock) => {
    const detail = `zoom=${value.zoom} panel=${value.panel?.presentation ?? 'absent'} panelLR=${value.panel ? `${Math.round(value.panel.rect.left)}..${Math.round(value.panel.rect.right)}` : '-'} inputLR=${value.input ? `${Math.round(value.input.left)}..${Math.round(value.input.right)}` : '-'}`
    check(`${label}：环境面板保持 docked 且位于视口内`, value.zoom === String(Math.round(Number(value.zoom) * 100) / 100) &&
      value.panel !== null && value.panel.presentation === 'docked' && value.panel.rect.left >= 0 && value.panel.rect.top >= 0 &&
      value.panel.rect.right <= value.viewport.width + 1 && value.panel.rect.bottom <= value.viewport.height + 1 && value.panel.rect.width > 0 &&
      value.panel.text.includes('环境'), detail)
    const cssProbe = value.probe === null ? 0 : Number.parseFloat(value.probe.cssWidth)
    // ResizeObserver decides on the CSS width. Its physical rect is smaller
    // when zoom<1 and larger when zoom>1, so only require the physical helper
    // at >=100% where the historical rounding failed.
    check(`${label}：dock probe 达到 1px 检测门槛`, value.probe !== null && cssProbe >= 1 &&
      (Number(value.zoom) < 1 || value.probe.rect.width >= 1) && value.probe.reserve === true,
      `css=${value.probe?.cssWidth} rect=${value.probe?.rect.width}px`)
    const gap = value.panel !== null && value.input !== null ? value.panel.rect.left - value.input.right : null
    check(`${label}：输入区与右侧环境面板不重叠`, gap !== null && gap >= 20, `gap=${gap?.toFixed(1)}px`)
    const seatBox = value.seat
    const inputCenter = value.input === null ? null : (value.input.left + value.input.right) / 2
    const seatCenter = seatBox === null ? null : (seatBox.left + seatBox.right) / 2
    const offset = inputCenter === null || seatCenter === null ? null : inputCenter - seatCenter
    check(`${label}：输入区在自身 composer seat 内居中`, offset !== null && Math.abs(offset) <= 12,
      `input.center=${inputCenter?.toFixed(1)} seat.center=${seatCenter?.toFixed(1)} offset=${offset?.toFixed(1)}px`)
    check(`${label}：无页面滚动溢出`, value.document.width <= value.viewport.width + 1 && value.document.height <= value.viewport.height + 1,
      `scroll=${value.document.width}x${value.document.height} viewport=${value.viewport.width}x${value.viewport.height}`)
    check(`${label}：packed 标记与缩放档位一致`, value.dockMode === expectedDock,
      `expected=${expectedDock ?? 'null'} actual=${value.dockMode ?? 'null'}`)
    report.steps.push({ label, expectedDock, value })
  }

  try {
    await cdp.send('Page.enable')
    await cdp.send('Runtime.enable')
    const initial = await measure()
    if (initial.input === null) throw new Error('disposable instance has no composer')
    await press(cdp, '0')
    let value = await measureFor(1)
    report.baseline = value
    check('100% 原生基线：环境面板 docked', value.marker === false && value.dockMode === null && value.panel?.presentation === 'docked' && value.probe?.reserve === true,
      `panel=${JSON.stringify(value.panel?.rect)} probe=${value.probe?.cssWidth}`)
    await cdp.screenshot('100-active-chat.png')

    for (const expected of [1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2]) {
      await press(cdp, '=')
      value = await measureFor(expected)
      check(`${Math.round(expected * 100)}% 已由真实快捷键生效`, value.zoom === String(expected) && value.stored === String(expected) && value.marker === true)
      inspect(`${Math.round(expected * 100)}%`, value, expected >= 1.9 ? 'packed' : null)
      if ([1.5, 1.8, 1.9, 2].includes(expected)) await cdp.screenshot(`${Math.round(expected * 100)}-active-chat.png`)
      if (expected === 2) {
        report.at200 = value
        check('200% packed 模式确实放开宿主预留上限', value.layout?.reserveMax === '9999px' && Number.parseFloat(value.layout?.scrollPaddingRight) > 300 &&
          value.layout?.endInset === value.layout?.scrollPaddingRight, `reserveMax=${value.layout?.reserveMax} padR=${value.layout?.scrollPaddingRight} endInset=${value.layout?.endInset}`)
        const width = value.panel === null ? 0 : value.panel.rect.width
        check('200% 环境面板有可用的实际宽度', width >= 500, `panel.width=${width.toFixed(1)}px`)
      }
    }

    for (const expected of [1.9, 1.8, 1.7, 1.6, 1.5, 1.4, 1.3, 1.2, 1.1]) {
      await press(cdp, '-')
      value = await measureFor(expected)
      check(`${Math.round(expected * 100)}%（下行）由真实快捷键生效`, value.zoom === String(expected))
      inspect(`${Math.round(expected * 100)}% 下行`, value, expected >= 1.9 ? 'packed' : null)
    }
    await press(cdp, '0')
    value = await measureFor(1)
    check('复位 100% 清除 packed 状态并恢复宿主原生布局', value.zoom === '1' && value.marker === false && value.dockMode === null &&
      value.factorProperty === '' && value.inlineZoom === '' && value.panel?.presentation === 'docked' && value.probe?.cssWidth === '1px',
      `probe=${value.probe?.cssWidth} dock=${value.dockMode} marker=${value.marker}`)
    for (const expected of [0.9, 0.8, 0.7]) {
      await press(cdp, '-')
      value = await measureFor(expected)
      inspect(`${Math.round(expected * 100)}% 下行`, value, null)
    }
    await press(cdp, '0')
    value = await measureFor(1)
    check('测试收尾回到 100%', value.zoom === '1' && value.marker === false && value.dockMode === null)
  } finally {
    report.finishedAt = new Date().toISOString()
    const failed = results.filter((row) => !row.ok).length
    report.passed = results.length - failed
    report.total = results.length
    report.failed = failed
    writeFileSync(join(OUT, 'report.json'), `${JSON.stringify(report, null, 2)}\n`)
    cdp.close()
    console.log(`\n${report.passed}/${report.total} passed · report: ${join(OUT, 'report.json')}`)
    process.exitCode = failed === 0 ? 0 : 1
  }
}

main().catch((error) => {
  console.error(`fatal: ${error.stack ?? error.message}`)
  process.exitCode = 1
})
