/**
 * Real Desktop regression for the live zoom readout introduced in 1.2.0.
 *
 * Start a disposable DSH 0.3 instance with a debugging port (see
 * docs/INDICATOR-1.2.0.md), then attach:
 *
 *   node test/desktop/indicator-run.mjs --port 9341
 *
 * Drives the real shortcut chords and checks the DSH 0.3 sidebar footer slot,
 * the Windows collapsed-sidebar title-bar fallback, live updates from
 * 70%–200%, reset styling, keyboard semantics and reload persistence.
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
const PORT = Number(option('port', '9341'))
const HERE = fileURLToPath(new URL('.', import.meta.url))
const STAMP = new Date().toISOString().replace(/[:.]/gu, '-').slice(0, 19)
const OUT = option('out', join(HERE, 'results', `indicator-${STAMP}`))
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
      clearTimeout(entry.timer)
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
      this.pending.set(id, { resolve, reject, timer, method })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (result.exceptionDetails !== undefined) {
      throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text ?? 'evaluate threw')
    }
    return result.result.value
  }

  async screenshot(name) {
    try {
      const shot = await this.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }, 15000)
      const file = join(OUT, name)
      writeFileSync(file, Buffer.from(shot.data, 'base64'))
      screenshots.push(file)
    } catch (error) {
      console.log(`WARN screenshot ${name}: ${error.message}`)
    }
  }

  close() { this.ws.close() }
}

const KEY = {
  '=': { key: '=', code: 'Equal', vk: 187 },
  '-': { key: '-', code: 'Minus', vk: 189 },
  '0': { key: '0', code: 'Digit0', vk: 48 },
}

/** Complete Ctrl+Alt chord through Chromium's real input pipeline. */
async function press(cdp, token) {
  const k = KEY[token]
  const held = [
    { key: 'Control', code: 'ControlLeft', vk: 17, flag: 2 },
    { key: 'Alt', code: 'AltLeft', vk: 18, flag: 1 },
  ]
  const flags = held.reduce((value, item) => value | item.flag, 0)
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
  await sleep(180)
}

const READ = `(() => {
  const root = document.documentElement;
  const box = (node) => {
    const r = node.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height,
      cx: (r.left + r.right) / 2, cy: (r.top + r.bottom) / 2 };
  };
  const rows = [...document.querySelectorAll('[data-page-zoom-indicator]')].map((node) => {
    const style = getComputedStyle(node);
    const valueNode = node.querySelector('.dsh-page-zoom-indicator-value');
    const valueStyle = getComputedStyle(valueNode);
    const labelNode = node.querySelector('.dsh-page-zoom-indicator-label');
    const r = box(node);
    const hit = r.width > 0 && r.height > 0 ? document.elementFromPoint(r.cx, r.cy) : null;
    return {
      placement: node.getAttribute('data-page-zoom-indicator-placement'),
      display: style.display,
      pointerEvents: style.pointerEvents,
      visible: style.display !== 'none' && style.visibility !== 'hidden' && r.width > 0 && r.height > 0,
      value: node.getAttribute('data-page-zoom-indicator'),
      text: node.innerText.replace(/\\s+/gu, ' ').trim(),
      label: labelNode?.textContent ?? null,
      hasGlyph: node.querySelector('svg.dsh-page-zoom-indicator-glyph') !== null,
      ariaLabel: node.getAttribute('aria-label'),
      title: node.getAttribute('title'),
      role: node.getAttribute('role'),
      ariaLive: node.getAttribute('aria-live'),
      ariaAtomic: node.getAttribute('aria-atomic'),
      tabIndex: node.tabIndex,
      interactiveDescendants: node.querySelectorAll('button,a,input,select,textarea,[tabindex]').length,
      rect: r,
      color: style.color,
      background: style.backgroundColor,
      borderColor: style.borderColor,
      valueColor: valueStyle.color,
      valueBackground: valueStyle.backgroundColor,
      hitTag: hit?.tagName ?? null,
      hitClass: hit?.className?.toString().slice(0, 80) ?? null,
      hitIsIndicator: hit?.closest('[data-page-zoom-indicator]') !== null,
    };
  });
  const visibleButton = (label) => {
    const button = [...document.querySelectorAll('button')].find((candidate) =>
      candidate.getAttribute('aria-label') === label && candidate.getBoundingClientRect().width > 0);
    return button === undefined ? null : box(button);
  };
  return {
    viewport: { width: innerWidth, height: innerHeight },
    document: { width: root.scrollWidth, height: root.scrollHeight },
    zoom: getComputedStyle(root).zoom,
    inlineZoom: root.style.getPropertyValue('zoom'),
    factor: root.style.getPropertyValue('--dsh-page-zoom-factor'),
    marker: root.hasAttribute('data-page-zoom'),
    stored: localStorage.getItem('dsh.pageZoom.v1'),
    collapsed: document.querySelector('[data-sidebar-collapsed="true"]') !== null,
    rows,
    visible: rows.filter((row) => row.visible),
    accountButton: visibleButton('账号菜单'),
    sidebarToggle: visibleButton('收起侧边栏') ?? visibleButton('打开侧边栏'),
  };
})()`

async function settle(cdp, predicate, label, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs
  let last
  while (Date.now() < deadline) {
    try {
      last = await cdp.evaluate(READ)
      if (predicate(last)) return last
    } catch (error) {
      last = { error: error.message }
    }
    await sleep(140)
  }
  throw new Error(`timeout waiting for ${label}; last=${JSON.stringify(last)?.slice(0, 1200)}`)
}

async function clickAria(cdp, label) {
  return cdp.evaluate(`(() => {
    const button = [...document.querySelectorAll('button')].find((node) =>
      node.getAttribute('aria-label') === ${JSON.stringify(label)} && node.getBoundingClientRect().width > 0);
    if (button === undefined) return false;
    button.click();
    return true;
  })()`)
}

async function waitFor(cdp, expression, label, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs
  let last
  while (Date.now() < deadline) {
    try {
      last = await cdp.evaluate(expression)
      if (last) return last
    } catch (error) {
      last = error.message
    }
    await sleep(180)
  }
  throw new Error(`timeout waiting for ${label}; last=${JSON.stringify(last)}`)
}

const pctOf = (value) => `${Math.round(Number(value) * 100)}%`
const expectedZoom = (value) => String(Math.round(Number(value) * 100) / 100)

/** A caller can be blocked by DSH's delayed first-launch window, so dismiss it if present. */
async function dismissWelcome() {
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  const welcome = list.find((row) => row.type === 'page' && row.url.includes('welcome.html'))
  if (welcome === undefined) return false
  const cdp = await Cdp.open(welcome.webSocketDebuggerUrl)
  try {
    const clicked = await cdp.evaluate(`(() => {
      const button = [...document.querySelectorAll('button')].find((node) => node.innerText.trim() === '稍后配置');
      if (button === undefined) return false;
      button.click();
      return true;
    })()`)
    await sleep(1800)
    return clicked
  } finally {
    cdp.close()
  }
}

async function main() {
  const report = {
    startedAt: new Date().toISOString(), port: PORT, results, screenshots,
    fixture: 'disposable Desktop instance, first-run page dismissed, real CDP key chords', evidence: {},
  }
  let cdp
  try {
    report.welcomeDismissed = await dismissWelcome()
    await sleep(700)
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
    const target = list.find((row) => row.type === 'page' && row.url.startsWith('dsh-app://app'))
    if (target === undefined) throw new Error(`no dsh-app://app target on CDP port ${PORT}`)
    cdp = await Cdp.open(target.webSocketDebuggerUrl)
    await cdp.send('Page.enable')
    await cdp.send('Runtime.enable')
    await waitFor(cdp, `document.body.innerText.includes('探索未至之境') && document.querySelectorAll('[data-page-zoom-indicator]').length === 2`, 'ready app with two indicator registrations', 35000)
    // Startup finishes with a few asynchronous layout/style passes; begin from
    // one settled readout instead of racing the first slot commit.
    await sleep(1400)

    let initial = await settle(cdp, (v) => v.visible.length === 1, 'stable initial indicator', 25000)
    if (initial.collapsed) {
      await clickAria(cdp, '打开侧边栏')
      await sleep(800)
    }
    await press(cdp, '0')
    let m = await settle(cdp, (v) => v.visible.length === 1 && v.visible[0].value === '100%' && v.visible[0].placement === 'sidebar', 'expanded 100% sidebar readout')
    report.evidence.at100Expanded = m
    const baseline100 = m.visible[0]
    check('100% 时侧边栏底部实时显示 100%', m.zoom === '1' && !m.marker && baseline100.value === '100%' && baseline100.text.replace(/ /gu, '').includes('界面缩放100%'), JSON.stringify(baseline100.text))
    check('状态读数由原生 status 语义提供且不是按钮', baseline100.role === 'status' && baseline100.ariaLive === 'polite' && baseline100.ariaAtomic === 'true' && baseline100.ariaLabel === '当前界面缩放：100%' && baseline100.interactiveDescendants === 0, `role=${baseline100.role} live=${baseline100.ariaLive} atomic=${baseline100.ariaAtomic} label=${baseline100.ariaLabel}`)
    check('展开态含完整标签、放大镜图标和 100% 数值', baseline100.label === '界面缩放' && baseline100.hasGlyph && baseline100.text.includes('界面缩放') && baseline100.text.includes('100%'), baseline100.text)
    check('展开态读数完整位于视口和侧边栏脚内，与设置入口不重叠', baseline100.rect.left >= 0 && baseline100.rect.right <= m.viewport.width && baseline100.rect.width >= 160 && baseline100.rect.height >= 30 && m.accountButton !== null && baseline100.rect.bottom <= m.accountButton.top + 1, `rect=${Math.round(baseline100.rect.left)}..${Math.round(baseline100.rect.right)} × ${Math.round(baseline100.rect.height)} accountTop=${m.accountButton?.top.toFixed(1)}`)
    check('展开态标题栏备用读数被 CSS 隐藏', m.rows.length === 2 && m.rows.find((row) => row.placement === 'titlebar').display === 'none')
    await cdp.screenshot('100-sidebar.png')

    // ── Collapsed Windows sidebar: the slot is hidden by the host, fallback is visible ──
    report.collapseClicked = await clickAria(cdp, '收起侧边栏')
    m = await settle(cdp, (v) => v.collapsed && v.visible.length === 1 && v.visible[0].placement === 'titlebar', 'collapsed title-bar fallback')
    report.evidence.at100Collapsed = m
    const fallback100 = m.visible[0]
    const hostFooterRow = m.rows.find((row) => row.placement === 'rail')
    check('收起 Windows 侧栏后自动改由标题栏显示 100%', hostFooterRow !== undefined && hostFooterRow.rect.width === 0 && fallback100.value === '100%' && fallback100.label === '界面缩放' && fallback100.hasGlyph, `visible=${m.visible.length} fallback=${fallback100.text}`)
    check('标题栏胶囊完整在顶部空白带内并水平居中', fallback100.rect.top >= 0 && fallback100.rect.bottom <= 40 && Math.abs(fallback100.rect.cx - m.viewport.width / 2) <= 1 && fallback100.rect.width > 100 && fallback100.rect.width < 220, `rect=${Math.round(fallback100.rect.left)}..${Math.round(fallback100.rect.right)} × ${Math.round(fallback100.rect.top)}..${Math.round(fallback100.rect.bottom)} center=${fallback100.rect.cx}`)
    check('标题栏读数不拦截鼠标也不进入 Tab 焦点', fallback100.pointerEvents === 'none' && fallback100.tabIndex === -1 && fallback100.interactiveDescendants === 0 && fallback100.hitIsIndicator === false, `pointer=${fallback100.pointerEvents} hit=${fallback100.hitTag}.${fallback100.hitClass} isIndicator=${fallback100.hitIsIndicator}`)
    await cdp.screenshot('100-collapsed-fallback.png')
    // Let the host finish its sidebar collapse animation before sending chords.
    await sleep(850)

    // ── Real chords while collapsed: every value must flow to the visible copy ──
    const expectedSteps = ['110%', '120%', '130%', '140%', '150%', '160%', '170%', '180%', '190%', '200%']
    for (let index = 0; index < expectedSteps.length; index += 1) {
      const pct = expectedSteps[index]
      const factor = (index + 11) / 10
      await press(cdp, '=')
      m = await settle(cdp, (v) => v.visible.length === 1 && v.visible[0].value === pct && v.visible[0].placement === 'titlebar', `collapsed readout ${pct}`)
      const row = m.visible[0]
      check(`${pct}：标题栏读数随真实快捷键同步更新`, row.value === pct && row.text.replace(/ /gu, '').endsWith(pct) && row.ariaLabel === `当前界面缩放：${pct}` && row.title.includes(`界面缩放 ${pct}`) && m.marker && m.stored === String(factor) && m.zoom === expectedZoom(factor), `value=${row.value} aria=${row.ariaLabel} zoom=${m.zoom} stored=${m.stored}`)
      check(`${pct}：读数完整在视口内、保持居中且页面无溢出`, row.rect.left >= 0 && row.rect.right <= m.viewport.width && row.rect.top >= 0 && row.rect.bottom <= m.viewport.height && Math.abs(row.rect.cx - m.viewport.width / 2) <= 1.5 && m.document.width <= m.viewport.width + 1 && m.document.height <= m.viewport.height + 1, `rect=${row.rect.left.toFixed(1)}..${row.rect.right.toFixed(1)} y=${row.rect.top.toFixed(1)}..${row.rect.bottom.toFixed(1)} center=${row.rect.cx.toFixed(1)} doc=${m.document.width}x${m.document.height}`)
      if ([110, 150, 190, 200].includes(Math.round(factor * 100))) {
        report.evidence[`at${Math.round(factor * 100)}Collapsed`] = m
        if ([150, 200].includes(Math.round(factor * 100))) await cdp.screenshot(`${Math.round(factor * 100)}-collapsed-fallback.png`)
      }
    }
    const at200 = await settle(cdp, (v) => v.visible.some((row) => row.value === '200%'), '200% settled')
    check('200% 时数值胶囊反色强调，明确区别于 100% 的静默态', fallback100.valueColor !== at200.visible[0].valueColor && fallback100.valueBackground !== at200.visible[0].valueBackground && fallback100.borderColor !== at200.visible[0].borderColor && at200.visible[0].valueColor !== 'rgba(0, 0, 0, 0)', `100% text/bg/border=${fallback100.valueColor}/${fallback100.valueBackground}/${fallback100.borderColor} · 200%=${at200.visible[0].valueColor}/${at200.visible[0].valueBackground}/${at200.visible[0].borderColor}`)
    await press(cdp, '=')
    m = await settle(cdp, (v) => v.visible.length === 1, 'hard upper bound')
    check('200% 再按放大仍为 200%，读数不漂移', m.visible[0].value === '200%' && m.stored === '2' && m.zoom === '2')
    await press(cdp, '-')
    m = await settle(cdp, (v) => v.visible.some((row) => row.value === '190%'), '190% descending')
    check('200%→190% 读数同步下降', m.visible[0].value === '190%' && m.stored === '1.9' && m.zoom === '1.9')

    await press(cdp, '0')
    m = await settle(cdp, (v) => v.visible.length === 1 && v.visible[0].value === '100%' && !v.marker && v.stored === '1', 'reset to 100 while collapsed')
    check('Ctrl+Alt+0 复位后读数回到 100% 且清除补偿/强调色', m.visible[0].value === '100%' && m.zoom === '1' && m.inlineZoom === '' && m.factor === '' && !m.marker && m.visible[0].valueColor === fallback100.valueColor && m.visible[0].valueBackground === fallback100.valueBackground && m.visible[0].borderColor === fallback100.borderColor, `value=${m.visible[0].value} zoom=${m.zoom} marker=${m.marker} text/bg/border=${m.visible[0].valueColor}/${m.visible[0].valueBackground}/${m.visible[0].borderColor}`)

    for (const pct of ['90%', '80%', '70%']) {
      await press(cdp, '-')
      m = await settle(cdp, (v) => v.visible.some((row) => row.value === pct), `lower range ${pct}`)
      check(`缩小到 ${pct}：标题栏读数同步且完整可见`, m.visible.length === 1 && m.visible[0].value === pct && m.visible[0].ariaLabel === `当前界面缩放：${pct}` && m.visible[0].rect.width > 0 && m.visible[0].rect.left >= 0 && m.visible[0].rect.right <= m.viewport.width && m.marker && m.document.width <= m.viewport.width + 1, `value=${m.visible[0].value} rect=${m.visible[0].rect.left.toFixed(1)}..${m.visible[0].rect.right.toFixed(1)} zoom=${m.zoom}`)
    }
    await press(cdp, '-')
    m = await settle(cdp, (v) => v.visible.some((row) => row.value === '70%'), 'hard lower bound')
    check('70% 再按缩小仍为 70%，读数不越界', m.visible[0].value === '70%' && m.stored === '0.7' && m.zoom === '0.7')
    await press(cdp, '0')

    // ── Expand again: sidebar copy returns, fallback hides, accent follows live state ──
    await clickAria(cdp, '打开侧边栏')
    m = await settle(cdp, (v) => !v.collapsed && v.visible.length === 1 && v.visible[0].placement === 'sidebar' && v.visible[0].value === '100%', 'expanded again')
    check('重新展开侧栏：底部读数回归，标题栏副本隐藏', m.rows.find((row) => row.placement === 'titlebar').display === 'none' && m.visible[0].placement === 'sidebar')
    for (let step = 0; step < 5; step += 1) await press(cdp, '=')
    m = await settle(cdp, (v) => v.visible.length === 1 && v.visible[0].value === '150%' && v.visible[0].placement === 'sidebar', 'expanded 150%')
    report.evidence.at150Expanded = m
    check('展开态 150%：数值、反色强调胶囊和原生布局同时成立', m.visible[0].value === '150%' && m.visible[0].valueColor !== baseline100.valueColor && m.visible[0].valueBackground !== baseline100.valueBackground && m.visible[0].rect.right <= m.viewport.width && m.accountButton !== null && m.visible[0].rect.bottom <= m.accountButton.top + 1 && m.document.width <= m.viewport.width + 1 && m.document.height <= m.viewport.height + 1, `value=${m.visible[0].value} text/bg=${m.visible[0].valueColor}/${m.visible[0].valueBackground} rect=${m.visible[0].rect.left.toFixed(1)}..${m.visible[0].rect.right.toFixed(1)}×${m.visible[0].rect.top.toFixed(1)}..${m.visible[0].rect.bottom.toFixed(1)} doc=${m.document.width}x${m.document.height}`)
    await cdp.screenshot('150-sidebar.png')

    // ── Reload: the readout must come back from persisted 150%, not just update on keypress ──
    await cdp.send('Page.reload', { ignoreCache: true })
    m = await settle(cdp, (v) => v.marker && v.stored === '1.5' && v.visible.length === 1 && v.visible[0].value === '150%', 'restored 150% readout after reload', 30000)
    report.evidence.afterReload = m
    check('刷新后自动恢复 150% 且显示的一直是同一实时值', m.visible.length === 1 && m.visible[0].value === '150%' && m.visible[0].ariaLabel === '当前界面缩放：150%' && Math.abs(Number(m.zoom) - 1.5) < 0.001 && m.stored === '1.5' && m.factor === '1.5', `placement=${m.visible[0].placement} value=${m.visible[0].value} zoom=${m.zoom} stored=${m.stored}`)
    await press(cdp, '0')
    m = await settle(cdp, (v) => v.visible.length === 1 && v.visible[0].value === '100%' && !v.marker, 'final reset')
    check('收尾回到 100%：展开侧栏底部显示 100%，无残留强调', m.visible[0].value === '100%' && m.visible[0].placement === 'sidebar' && m.visible[0].valueColor === baseline100.valueColor && m.visible[0].valueBackground === baseline100.valueBackground && m.stored === '1', `placement=${m.visible[0].placement} value=${m.visible[0].value} text/bg=${m.visible[0].valueColor}/${m.visible[0].valueBackground}`)
    await cdp.screenshot('100-sidebar-final.png')
  } finally {
    report.finishedAt = new Date().toISOString()
    const failed = results.filter((row) => !row.ok).length
    report.passed = results.length - failed
    report.total = results.length
    report.failed = failed
    writeFileSync(join(OUT, 'report.json'), `${JSON.stringify(report, null, 2)}\n`)
    cdp?.close()
    console.log(`\n${report.passed}/${report.total} passed · report: ${join(OUT, 'report.json')}`)
    console.log(`screenshots: ${screenshots.length}`)
    process.exitCode = failed === 0 ? 0 : 1
  }
}

main().catch((error) => {
  console.error(`fatal: ${error.stack ?? error.message}`)
  process.exitCode = 1
})
