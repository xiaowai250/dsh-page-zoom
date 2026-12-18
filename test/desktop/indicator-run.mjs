/**
 * Real Desktop regression for the percentage-only header readout (1.2.1).
 *
 * Start a disposable DSH 0.3 instance with a debugging port (see
 * docs/INDICATOR-1.2.1.md), then attach:
 *
 *   node test/desktop/indicator-run.mjs --port 9341
 *
 * Drives real Ctrl+Alt chords and checks that exactly one tiny, bare-percentage
 * status badge is mounted in the frame-wide title-bar overlay, immediately
 * after the upper-left application/edit menu. Covers 70%–200%, sidebar
 * collapse/expand without duplication, title-bar menu alignment, neutral
 * colors, reset, accessible semantics and reload persistence.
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
    const r = box(node);
    const layer = node.closest('[data-shell-overlay]');
    const hit = document.elementFromPoint(r.cx, r.cy);
    return {
      tag: node.tagName,
      className: node.getAttribute('class'),
      visible: style.display !== 'none' && style.visibility !== 'hidden' && r.width > 0 && r.height > 0,
      value: node.getAttribute('data-page-zoom-indicator'),
      textContent: node.textContent,
      innerText: node.innerText.trim(),
      childElements: node.children.length,
      svgDescendants: node.querySelectorAll('svg,img').length,
      ariaLabel: node.getAttribute('aria-label'),
      title: node.getAttribute('title'),
      role: node.getAttribute('role'),
      ariaLive: node.getAttribute('aria-live'),
      ariaAtomic: node.getAttribute('aria-atomic'),
      tabIndex: node.tabIndex,
      rect: r,
      display: style.display,
      color: style.color,
      background: style.backgroundColor,
      borderColor: style.borderColor,
      borderRadius: style.borderRadius,
      fontSize: style.fontSize,
      fontWeight: style.fontWeight,
      fontVariantNumeric: style.fontVariantNumeric,
      letterSpacing: style.letterSpacing,
      inOverlayLayer: layer !== null,
      layerBox: layer === null ? null : box(layer),
      pointerEvents: style.pointerEvents,
      hitInsideReadout: hit?.closest('[data-page-zoom-indicator]') !== null && hit !== null,
      hitButtonAria: hit?.closest('button')?.getAttribute('aria-label') ?? null,
    };
  });
  const visibleButton = (label) => {
    const button = [...document.querySelectorAll('button')].find((candidate) =>
      candidate.getAttribute('aria-label') === label && candidate.getBoundingClientRect().width > 0);
    return button === undefined ? null : box(button);
  };
  const titleChrome = [];
  const visit = (scope) => {
    for (const el of scope.querySelectorAll('*')) {
      if (el.shadowRoot) visit(el.shadowRoot);
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0 || r.top >= 50 || r.left >= 420) continue;
      const ownText = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join('');
      const aria = el.getAttribute('aria-label');
      if (!ownText && !aria && !el.hasAttribute('role')) continue;
      titleChrome.push({ tag: el.tagName, text: ownText, aria, role: el.getAttribute('role'),
        cls: String(el.className).slice(0, 60), rect: Object.values(box(el)).slice(0, 4) });
    }
  };
  visit(document);
  const bottomButtons = [...document.querySelectorAll('button')].filter((node) => {
    const r = node.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.top > innerHeight * 0.55 && r.left < innerWidth * 0.4;
  }).map((node) => ({
    aria: node.getAttribute('aria-label'),
    text: node.innerText.replace(/\s+/gu, ' ').trim(),
    rect: box(node),
    display: getComputedStyle(node).display,
  }));
  const more = [...document.querySelectorAll('button')].find((node) =>
    node.getAttribute('aria-label') === '账号菜单' && node.getBoundingClientRect().width > 0);
  const moreParent = more?.parentElement ?? null;
  const moreRow = moreParent === null ? null : {
    tag: moreParent.tagName,
    cls: String(moreParent.className),
    rect: box(moreParent),
    children: [...moreParent.children].map((child) => ({
      tag: child.tagName,
      cls: String(child.className).slice(0, 80),
      aria: child.getAttribute('aria-label'),
      text: child.textContent.trim().slice(0, 30),
      rect: box(child),
      display: getComputedStyle(child).display,
    })),
    parentTag: moreParent.parentElement?.tagName ?? null,
    parentCls: String(moreParent.parentElement?.className ?? '').slice(0, 80),
    accountRoot: moreParent.parentElement === null ? null : box(moreParent.parentElement),
    container: moreParent.parentElement?.parentElement?.parentElement == null ? null : {
      tag: moreParent.parentElement.parentElement.parentElement.tagName,
      cls: String(moreParent.parentElement.parentElement.parentElement.className).slice(0, 80),
      rect: box(moreParent.parentElement.parentElement.parentElement),
      children: [...moreParent.parentElement.parentElement.parentElement.children].map((child) => ({
        tag: child.tagName,
        cls: String(child.className).slice(0, 80),
        aria: child.getAttribute('aria-label'),
        text: child.textContent.trim().slice(0, 30),
        rect: box(child),
        display: getComputedStyle(child).display,
      })),
    },
  };
  const frame = document.querySelector('[data-sidebar-collapsed], [data-rightbar-collapsed]');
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
    sidebarToggle: visibleButton('收起侧边栏') ?? visibleButton('打开侧边栏'),
    titleChrome,
    bottomButtons,
    moreRow,
    moreRightVar: root.style.getPropertyValue('--dsh-page-zoom-more-right'),
    moreBottomVar: root.style.getPropertyValue('--dsh-page-zoom-more-bottom'),
    moreSelectorMatches: document.querySelectorAll('button[data-signed-out]').length,
    moreButtonAttributes: more?.getAttributeNames().map((name) => name + '=' + more.getAttribute(name)) ?? [],
    diagnostics: {
      resizeObserver: typeof ResizeObserver,
      mutationObserver: typeof MutationObserver,
      querySelector: typeof document.querySelector,
      layer: document.querySelector('[data-shell-overlay]') !== null,
    },
    frame: frame === null ? null : {
      cls: String(frame.className).slice(0, 80),
      sidebarWidthVar: getComputedStyle(frame).getPropertyValue('--dsh-windows-sidebar-width').trim(),
      inlineStyle: frame.getAttribute('style'),
      rect: box(frame),
    },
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
  throw new Error(`timeout waiting for ${label}; last=${JSON.stringify(last)?.slice(0, 1600)}`)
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

const expectedZoom = (value) => String(Math.round(Number(value) * 100) / 100)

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
    fixture: 'disposable Desktop instance, welcome dismissed, real CDP key chords', evidence: {},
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
    await waitFor(cdp, `document.body.innerText.includes('探索未至之境') && document.querySelectorAll('[data-page-zoom-indicator]').length === 1`, 'ready blank session with one readout', 35000)
    await sleep(1400)

    if ((await cdp.evaluate(READ)).collapsed) {
      await clickAria(cdp, '打开侧边栏')
      await sleep(800)
    }
    await press(cdp, '0')
    let m = await settle(cdp, (v) => v.rows.length === 1 && v.visible.length === 1 && v.visible[0].value === '100%', 'expanded baseline 100%')
    report.evidence.at100Expanded = m
    const baseline = m.visible[0]
    check('页面只有一个读数节点，内容严格只有「100%」', m.rows.length === 1 && baseline.innerText === '100%' && baseline.textContent === '100%', `nodes=${m.rows.length} text=${JSON.stringify(baseline.innerText)}`)
    check('没有放大镜、图标、标题文字或额外子元素', baseline.childElements === 0 && baseline.svgDescendants === 0 && baseline.tag === 'SPAN', `tag=${baseline.tag} children=${baseline.childElements} svg=${baseline.svgDescendants}`)
    const baselineMore = moreButtonOf(m)
    check('侧栏展开时徽标落在左下角「更多」按钮内部、距按钮右缘 12px', baseline.inOverlayLayer && baselineMore !== null && Math.abs(baseline.rect.right - (baselineMore.right - 12)) <= 0.6 && baseline.rect.left > baselineMore.left && baseline.rect.right < baselineMore.right && baseline.rect.top > baselineMore.top && baseline.rect.bottom < baselineMore.bottom, `badge=${baseline.rect.left.toFixed(1)}..${baseline.rect.right.toFixed(1)} × ${baseline.rect.top.toFixed(1)}..${baseline.rect.bottom.toFixed(1)} more=${baselineMore?.left.toFixed(1)}..${baselineMore?.right.toFixed(1)} × ${baselineMore?.top.toFixed(1)}..${baselineMore?.bottom.toFixed(1)} rightInset=${baselineMore === null ? '-' : (baselineMore.right - baseline.rect.right).toFixed(1)}`)
    check('徽标在「更多」按钮内垂直居中，且点击穿透仍命中该按钮', baselineMore !== null && Math.abs((baseline.rect.top + baseline.rect.bottom) / 2 - (baselineMore.top + baselineMore.bottom) / 2) <= 0.6 && baseline.hitInsideReadout === false && baseline.hitButtonAria === '账号菜单' && baseline.pointerEvents === 'none', `badgeCenterY=${((baseline.rect.top + baseline.rect.bottom) / 2).toFixed(2)} moreCenterY=${baselineMore === null ? '-' : ((baselineMore.top + baselineMore.bottom) / 2).toFixed(2)} hit=${baseline.hitButtonAria} through=${!baseline.hitInsideReadout} vars=${m.moreRightVar}/${m.moreBottomVar}`)
    check('小徽标为 24px 高、紧凑圆角、克制的中性主题色', Math.abs(baseline.rect.height - 24) <= 0.6 && baseline.rect.width >= 44 && baseline.rect.width <= 56 && baseline.borderRadius === '8px' && baseline.fontSize === '12px' && baseline.fontWeight === '500' && baseline.fontVariantNumeric === 'tabular-nums', `size=${baseline.rect.width.toFixed(1)}×${baseline.rect.height.toFixed(1)} radius=${baseline.borderRadius} font=${baseline.fontSize}/${baseline.fontWeight} color=${baseline.color} bg=${baseline.background} border=${baseline.borderColor}`)
    check('原生 status 语义和无障碍名称完整，但视觉上不加描述', baseline.role === 'status' && baseline.ariaLive === 'polite' && baseline.ariaAtomic === 'true' && baseline.ariaLabel === '当前界面缩放：100%' && baseline.title.includes('界面缩放 100%') && baseline.title.includes('Ctrl+Alt+0') && baseline.tabIndex === -1 && baseline.pointerEvents === 'none', `role=${baseline.role} aria=${baseline.ariaLabel} pe=${baseline.pointerEvents}`)
    await cdp.screenshot('100-header.png')

    // ── Sidebar collapse: the readout lives in the header, so it neither duplicates nor moves away ──
    report.collapseClicked = await clickAria(cdp, '收起侧边栏')
    m = await settle(cdp, (v) => v.collapsed, 'sidebar collapsed')
    await sleep(800)
    m = await settle(cdp, (v) => v.collapsed && v.rows.length === 1 && v.visible.length === 1 && v.visible[0].value === '100%', 'collapsed 100%, still exactly one')
    report.evidence.at100Collapsed = m
    const collapsedMenu = menuBarOf(m)
    check('收起侧栏后仍是同一个「100%」，改贴标题栏应用/编辑菜单之后 10px', m.rows.length === 1 && m.visible.length === 1 && m.visible[0].innerText === '100%' && m.visible[0].inOverlayLayer && collapsedMenu !== null && Math.abs(m.visible[0].rect.left - collapsedMenu.right - 10) <= 0.6 && Math.abs(m.visible[0].rect.left - 192) <= 0.6 && Math.abs(m.visible[0].rect.top - 8) <= 0.6, `visible=${m.visible.length} rect=${m.visible[0]?.rect.left.toFixed(1)}..${m.visible[0]?.rect.right.toFixed(1)} top=${m.visible[0]?.rect.top.toFixed(1)} menuRight=${collapsedMenu?.right.toFixed(1)}`)
    check('收起/展开切换不创建第二份读数节点', documentCountIsOne(m) && m.rows[0].childElements === 0)

    // ── Real chords while collapsed: the single badge follows every value ──
    const expectedSteps = ['110%', '120%', '130%', '140%', '150%', '160%', '170%', '180%', '190%', '200%']
    for (let index = 0; index < expectedSteps.length; index += 1) {
      const pct = expectedSteps[index]
      const factor = (index + 11) / 10
      await press(cdp, '=')
      m = await settle(cdp, (v) => v.rows.length === 1 && v.visible.length === 1 && v.visible[0].value === pct, `single collapsed readout ${pct}`)
      const row = m.visible[0]
      check(`${pct}：唯一徽标的纯文本、可访问名称、存储与根 zoom 同步`, row.innerText === pct && row.textContent === pct && row.ariaLabel === `当前界面缩放：${pct}` && row.title.includes(`界面缩放 ${pct}`) && m.marker && m.stored === String(factor) && m.zoom === expectedZoom(factor), `text=${row.innerText} aria=${row.ariaLabel} zoom=${m.zoom} stored=${m.stored}`)
      const menu = menuBarOf(m)
      const zoom = Number(m.zoom)
      check(`${pct}：徽标仍在应用/编辑之后，间距随同一倍率缩放`, row.rect.left < m.viewport.width * 0.5 && row.rect.right <= m.viewport.width && row.rect.top >= 0 && row.rect.bottom <= m.viewport.height && menu !== null && Math.abs(row.rect.left - menu.right - 10 * zoom) <= 1 && Math.abs((row.rect.top + row.rect.bottom) / 2 - (menu.top + menu.bottom) / 2) <= 0.8 && m.document.width <= m.viewport.width + 1 && m.document.height <= m.viewport.height + 1, `rect=${row.rect.left.toFixed(1)}..${row.rect.right.toFixed(1)} × ${row.rect.top.toFixed(1)}..${row.rect.bottom.toFixed(1)} menuRight=${menu?.right.toFixed(1)} gap=${menu === null ? '-' : (row.rect.left - menu.right).toFixed(1)} doc=${m.document.width}x${m.document.height}`)
      if ([100, 160, 200].includes(Math.round(factor * 100))) report.evidence[`at${Math.round(factor * 100)}Collapsed`] = m
      if ([160, 200].includes(Math.round(factor * 100))) await cdp.screenshot(`${Math.round(factor * 100)}-collapsed-header.png`)
    }
    const at200 = await settle(cdp, (v) => v.visible.length === 1 && v.visible[0].value === '200%', '200% settled')
    check('非 100% 只提亮文字与细边框，不做反白填充或夸张放大', at200.visible[0].background === baseline.background && at200.visible[0].color !== baseline.color && at200.visible[0].borderColor !== baseline.borderColor && !at200.visible[0].background.includes('249, 250, 251'), `100%=${baseline.color}/${baseline.background}/${baseline.borderColor} · 200%=${at200.visible[0].color}/${at200.visible[0].background}/${at200.visible[0].borderColor}`)
    await press(cdp, '=')
    m = await settle(cdp, (v) => v.visible.length === 1, 'upper bound')
    check('200% 再按放大仍只有「200%」，不漂移也不重复', m.visible.length === 1 && m.visible[0].value === '200%' && m.visible[0].innerText === '200%' && m.stored === '2' && m.zoom === '2')
    await press(cdp, '-')
    m = await settle(cdp, (v) => v.visible.length === 1 && v.visible[0].value === '190%', 'descending 190%')
    check('200%→190% 同一徽标同步下降', m.visible[0].innerText === '190%' && m.stored === '1.9' && m.zoom === '1.9')

    await press(cdp, '0')
    m = await settle(cdp, (v) => v.rows.length === 1 && v.visible.length === 1 && v.visible[0].value === '100%' && !v.marker && v.stored === '1', 'reset while collapsed')
    check('Ctrl+Alt+0 复位到「100%」并恢复中性静默色', m.visible[0].innerText === '100%' && m.zoom === '1' && m.inlineZoom === '' && m.factor === '' && m.visible[0].color === baseline.color && m.visible[0].background === baseline.background && m.visible[0].borderColor === baseline.borderColor, `text=${m.visible[0].innerText} color=${m.visible[0].color}`)

    for (const pct of ['90%', '80%', '70%']) {
      await press(cdp, '-')
      m = await settle(cdp, (v) => v.rows.length === 1 && v.visible.length === 1 && v.visible[0].value === pct, `lower range ${pct}`)
      const menu = menuBarOf(m)
      const zoom = Number(m.zoom)
      check(`缩小到 ${pct}：单个徽标同步且仍贴在应用/编辑菜单之后`, m.visible[0].innerText === pct && m.visible[0].ariaLabel === `当前界面缩放：${pct}` && m.visible[0].inOverlayLayer && m.visible[0].rect.left < m.viewport.width * 0.5 && m.visible[0].rect.right <= m.viewport.width && menu !== null && Math.abs(m.visible[0].rect.left - menu.right - 10 * zoom) <= 1 && m.marker && m.document.width <= m.viewport.width + 1, `text=${m.visible[0].innerText} rect=${m.visible[0].rect.left.toFixed(1)}..${m.visible[0].rect.right.toFixed(1)} menuRight=${menu?.right.toFixed(1)} gap=${menu === null ? '-' : (m.visible[0].rect.left - menu.right).toFixed(1)}`)
    }
    await press(cdp, '-')
    m = await settle(cdp, (v) => v.visible.length === 1 && v.visible[0].value === '70%', 'lower bound')
    check('70% 再按缩小仍只有「70%」，不越界', m.visible.length === 1 && m.visible[0].value === '70%' && m.stored === '0.7' && m.zoom === '0.7')
    await press(cdp, '0')

    // ── Expand at 160% (the user's screenshot value): still one readout, no sidebar footer copy ──
    await clickAria(cdp, '打开侧边栏')
    m = await settle(cdp, (v) => !v.collapsed && v.rows.length === 1 && v.visible.length === 1 && v.visible[0].value === '100%', 'expanded again')
    // The disposable instance happens to advertise an optional desktop update
    // control in the same row. Hide it to exercise the user's full-width More
    // row: ResizeObserver must widen the measured anchor and keep the badge at
    // the row's trailing edge, while still not blocking the button.
    report.updateControlHiddenForFullRow = await cdp.evaluate(`(() => {
      const button = document.querySelector('button[aria-label="新版本"]');
      if (button === null) return false;
      button.style.display = 'none';
      return true;
    })()`)
    m = await settle(cdp, (v) => {
      if (v.collapsed || v.rows.length !== 1 || v.visible.length !== 1 || v.visible[0].value !== '100%') return false;
      const more = moreButtonOf(v);
      return more !== null && Math.abs(v.visible[0].rect.right - (more.right - 12)) <= 0.6 && v.visible[0].rect.left > more.left;
    }, 'full-width More row anchor')
    const fullMore = moreButtonOf(m)
    check('可选更新按钮隐藏后「更多」铺满整行，徽标自动移到整行右端 12px', m.rows.length === 1 && m.visible.length === 1 && m.visible[0].inOverlayLayer && fullMore !== null && Math.abs(m.visible[0].rect.right - (fullMore.right - 12)) <= 0.6 && m.visible[0].rect.left > fullMore.left && Math.abs((m.visible[0].rect.top + m.visible[0].rect.bottom) / 2 - (fullMore.top + fullMore.bottom) / 2) <= 0.6 && m.visible[0].hitButtonAria === '账号菜单' && m.visible[0].hitInsideReadout === false, `badge=${m.visible[0].rect.left.toFixed(1)}..${m.visible[0].rect.right.toFixed(1)} more=${fullMore?.left.toFixed(1)}..${fullMore?.right.toFixed(1)} rightInset=${fullMore === null ? '-' : (fullMore.right - m.visible[0].rect.right).toFixed(1)} hit=${m.visible[0].hitButtonAria} vars=${m.moreRightVar}/${m.moreBottomVar}`)
    report.evidence.at100FullMore = m
    await cdp.screenshot('100-more-row.png')
    for (let step = 0; step < 6; step += 1) await press(cdp, '=')
    m = await settle(cdp, (v) => v.marker && v.stored === '1.6' && v.rows.length === 1 && v.visible.length === 1 && v.visible[0].value === '160%', '160% expanded, one readout')
    report.evidence.at160Expanded = m
    const more160 = moreButtonOf(m)
    check('160% 展开侧栏时仍只有「更多」按钮右端的一个「160%」徽标', m.rows.length === 1 && m.visible.length === 1 && m.visible[0].innerText === '160%' && m.visible[0].childElements === 0 && m.visible[0].inOverlayLayer && more160 !== null && Math.abs(m.visible[0].rect.right - (more160.right - 12 * 1.6)) <= 1 && m.visible[0].rect.left > more160.left && m.visible[0].rect.right < more160.right && Math.abs((m.visible[0].rect.top + m.visible[0].rect.bottom) / 2 - (more160.top + more160.bottom) / 2) <= 0.8 && m.visible[0].hitButtonAria === '账号菜单' && m.visible[0].hitInsideReadout === false && m.visible[0].rect.top >= 0 && m.visible[0].rect.bottom <= m.viewport.height && m.document.width <= m.viewport.width + 1 && m.document.height <= m.viewport.height + 1, `text=${m.visible[0].innerText} rect=${m.visible[0].rect.left.toFixed(1)}..${m.visible[0].rect.right.toFixed(1)} × ${m.visible[0].rect.top.toFixed(1)}..${m.visible[0].rect.bottom.toFixed(1)} more=${more160?.left.toFixed(1)}..${more160?.right.toFixed(1)}×${more160?.top.toFixed(1)}..${more160?.bottom.toFixed(1)} rightInset=${more160 === null ? '-' : (more160.right - m.visible[0].rect.right).toFixed(1)} hit=${m.visible[0].hitButtonAria} vars=${m.moreRightVar}/${m.moreBottomVar}`)
    await cdp.screenshot('160-header.png')

    // Collapse and expand once more at 160%; transient rendering must still contain one node.
    await clickAria(cdp, '收起侧边栏')
    await settle(cdp, (v) => v.collapsed, '160 collapsed')
    for (let sample = 0; sample < 5; sample += 1) {
      await sleep(70)
      m = await settle(cdp, (v) => v.rows.length === 1 && v.visible.length === 1 && v.visible[0].value === '160%', `160 collapse transition sample ${sample + 1}`)
    }
    check('160% 侧栏收起动画过程中采样 5 次，始终只有 1 个可见节点', m.rows.length === 1 && m.visible.length === 1 && m.visible[0].value === '160%')
    await clickAria(cdp, '打开侧边栏')
    m = await settle(cdp, (v) => !v.collapsed && v.rows.length === 1 && v.visible.length === 1 && v.visible[0].value === '160%', '160 re-expanded')
    const more160Again = moreButtonOf(m)
    check('160% 重新展开后没有残留重复徽标，并重新贴回「更多」右端', m.rows.length === 1 && m.visible.length === 1 && m.visible[0].innerText === '160%' && more160Again !== null && Math.abs(m.visible[0].rect.right - (more160Again.right - 12 * 1.6)) <= 1 && m.visible[0].hitButtonAria === '账号菜单' && m.visible[0].hitInsideReadout === false, `badgeRight=${m.visible[0].rect.right.toFixed(1)} moreRight=${more160Again?.right.toFixed(1)} inset=${more160Again === null ? '-' : (more160Again.right - m.visible[0].rect.right).toFixed(1)} hit=${m.visible[0].hitButtonAria}`)

    // ── Reload persistence through the same single slot ──
    await cdp.send('Page.reload', { ignoreCache: true })
    m = await settle(cdp, (v) => v.marker && v.stored === '1.6' && v.rows.length === 1 && v.visible.length === 1 && v.visible[0].value === '160%', 'restored 160% after reload', 30000)
    report.evidence.afterReload = m
    const moreReload = moreButtonOf(m)
    check('刷新后直接恢复唯一的「160%」徽标，并重新测量「更多」右端锚点', m.rows.length === 1 && m.visible.length === 1 && m.visible[0].innerText === '160%' && m.visible[0].ariaLabel === '当前界面缩放：160%' && Math.abs(Number(m.zoom) - 1.6) < 0.001 && m.stored === '1.6' && m.factor === '1.6' && moreReload !== null && !m.collapsed && Math.abs(m.visible[0].rect.right - (moreReload.right - 12 * 1.6)) <= 1 && m.visible[0].hitInsideReadout === false, `text=${m.visible[0].innerText} zoom=${m.zoom} stored=${m.stored} badgeRight=${m.visible[0].rect.right.toFixed(1)} moreRight=${moreReload?.right.toFixed(1)} vars=${m.moreRightVar}/${m.moreBottomVar}`)
    await press(cdp, '0')
    m = await settle(cdp, (v) => v.visible.length === 1 && v.visible[0].value === '100%' && !v.marker, 'final reset')
    check('收尾复位：唯一徽标回到「100%」，恢复基线颜色', m.rows.length === 1 && m.visible[0].innerText === '100%' && m.visible[0].color === baseline.color && m.visible[0].background === baseline.background && m.stored === '1', `text=${m.visible[0].innerText} color=${m.visible[0].color}`)
    await cdp.screenshot('100-header-final.png')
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

function menuBarOf(measurement) {
  const row = measurement.titleChrome.find((item) => item.role === 'menubar')
  if (row === undefined) return null
  const [left, top, right, bottom] = row.rect
  return { left, top, right, bottom }
}

function moreButtonOf(measurement) {
  const button = measurement.moreRow?.children.find((child) => child.aria === '账号菜单')
  return button?.rect ?? null
}

function documentCountIsOne(measurement) {
  return measurement.visible.length === 1 && measurement.visible[0].innerText === '100%'
}

main().catch((error) => {
  console.error(`fatal: ${error.stack ?? error.message}`)
  process.exitCode = 1
})
