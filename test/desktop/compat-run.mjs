/**
 * Real-application compatibility run for DSH 0.3.0-rc.3 at 200% page zoom.
 *
 * Attach-only: start an isolated Desktop instance with a debugging port, then
 * run `node test/desktop/compat-run.mjs --port 9341`. The runner never
 * restarts the app. It drives the plugin through real CDP keyboard events
 * (Ctrl+Alt+= / - / 0), opens the actual settings, plugin and right-sidebar
 * surfaces, measures rendered rectangles and hit-tests visible controls.
 *
 * It intentionally assumes the disposable compatibility instance: it changes
 * zoom, opens/closes dialogs and terminals are not exercised. Reports and PNGs
 * are written beneath test/desktop/results/ (gitignored).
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
const OUT = option('out', join(HERE, 'results', `compat-${STAMP}`))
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
    const result = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (result.exceptionDetails !== undefined) {
      throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text ?? 'evaluate threw')
    }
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

async function waitFor(cdp, expression, label, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs
  let last
  while (Date.now() < deadline) {
    try {
      last = await cdp.evaluate(expression)
      if (last) return last
    } catch (error) {
      last = String(error.message)
    }
    await sleep(180)
  }
  throw new Error(`timeout waiting for ${label} (last=${JSON.stringify(last)})`)
}

const KEY = {
  '=': { key: '=', code: 'Equal', vk: 187 },
  '-': { key: '-', code: 'Minus', vk: 189 },
  '0': { key: '0', code: 'Digit0', vk: 48 },
  Escape: { key: 'Escape', code: 'Escape', vk: 27 },
}
const MOD = {
  ctrl: { key: 'Control', code: 'ControlLeft', vk: 17, flag: 2 },
  alt: { key: 'Alt', code: 'AltLeft', vk: 18, flag: 1 },
}

/** A complete chord, mirroring the key sequence a person produces. */
async function press(cdp, token, mods = ['ctrl', 'alt']) {
  const k = KEY[token]
  if (k === undefined) throw new Error(`unknown key ${token}`)
  const held = mods.map((name) => MOD[name]).filter(Boolean)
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
  await sleep(230)
}

const STATE = `(() => {
  const root = document.documentElement;
  const style = getComputedStyle(root);
  return {
    href: location.href, protocol: location.protocol, title: document.title,
    zoom: style.zoom, inline: root.style.getPropertyValue('zoom'),
    factor: root.style.getPropertyValue('--dsh-page-zoom-factor'),
    marker: root.hasAttribute('data-page-zoom'),
    stored: localStorage.getItem('dsh.pageZoom.v1'),
    cookieHasZoom: document.cookie.includes('dsh.pageZoom='),
    styleInjected: document.getElementById('dsh-page-zoom-header-fix') !== null,
    innerWidth, innerHeight,
    documentWidth: root.scrollWidth, documentHeight: root.scrollHeight,
  };
})()`
const state = (cdp) => cdp.evaluate(STATE)

/** Click a visible button by its accessible label. */
async function clickAria(cdp, label) {
  return cdp.evaluate(`(() => {
    const wanted = ${JSON.stringify(label)};
    const hit = [...document.querySelectorAll('button')].find((button) => {
      if (button.getAttribute('aria-label') !== wanted) return false;
      const r = button.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
    });
    if (hit === undefined) return false;
    hit.click();
    return true;
  })()`)
}

/** Some entries remount once asynchronously (for example after an update check). */
async function clickAriaUntil(cdp, label, ready) {
  for (let attempt = 0; attempt < 15; attempt += 1) {
    if (await cdp.evaluate(ready)) return true
    // The plugin page briefly disables its actions while a registry refresh is
    // settling (the refresh itself may time out on an offline test machine).
    // A synthetic click on a disabled button is silently ignored, so wait for
    // the control to become actionable and poll longer than one refresh.
    const clicked = await cdp.evaluate(`(() => {
      const wanted = ${JSON.stringify(label)};
      const hit = [...document.querySelectorAll('button')].find((button) => {
        if (button.disabled || button.getAttribute('aria-label') !== wanted) return false;
        const r = button.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
      });
      if (hit === undefined) return false;
      hit.click();
      return true;
    })()`)
    if (clicked) {
      for (let poll = 0; poll < 30; poll += 1) {
        await sleep(180)
        if (await cdp.evaluate(ready)) return true
      }
    } else {
      await sleep(300)
    }
  }
  return false
}

const NEW_SESSION = `(() => {
  const hit = [...document.querySelectorAll('button[aria-label="新建会话"]')]
    .filter((button) => button.getBoundingClientRect().width > 100).at(-1);
  if (hit === undefined) return false;
  hit.click();
  return true;
})()`
const HAS_COMPOSER = `(() => {
  const input = document.querySelector('[role="textbox"]');
  if (input === null) return false;
  const r = input.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
})()`

const COMPOSER = `(() => {
  const input = document.querySelector('[role="textbox"]');
  if (input === null) return null;
  const r = input.getBoundingClientRect();
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
})()`

/** A fixed-size host control: its visual rectangle should scale exactly with zoom. */
const FIXED_PROBE = `(() => {
  const button = [...document.querySelectorAll('button[aria-label="收起侧边栏"]')].find((node) => node.getBoundingClientRect().width > 0);
  if (button === undefined) return null;
  const r = button.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height,
    cssWidth: parseFloat(getComputedStyle(button).width), cssHeight: parseFloat(getComputedStyle(button).height) };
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
  } catch { /* informational only */ }
  const pluginVersion = JSON.parse(readFileSync(join(HERE, '..', '..', 'package.json'), 'utf8')).version
  const report = {
    startedAt: new Date().toISOString(), cdpPort: PORT, installedVersion, pluginVersion,
    userAgent: await cdp.evaluate('navigator.userAgent'), results, screenshots, evidence: {},
  }

  try {
    await cdp.send('Runtime.enable')
    await cdp.send('Page.enable')
    await waitFor(cdp, `!!window.__ModuleLoader__ && document.body.childElementCount > 0`, 'app shell', 20000)
    await sleep(500)

    let s = await state(cdp)
    report.evidence.initial = s
    check('DSH 0.3.0-rc.3 隔离实例已连接', s.protocol === 'dsh-app:' && (installedVersion === undefined || installedVersion === '0.3.0-rc.3'),
      `version=${installedVersion} plugin=${pluginVersion} window=${s.innerWidth}x${s.innerHeight}`)
    check('插件 Client 半已加载（样式表就绪）', s.styleInjected === true)

    await press(cdp, '0')
    s = await state(cdp)
    // A pristine profile has no saved preference yet; at 100% reset is a
    // deliberate no-op, so both "absent" and "1" are valid normalized states.
    check('真实快捷键 Ctrl+Alt+0 从任意状态归一到 100%', s.zoom === '1' && s.inline === '' && s.factor === '' && s.marker === false && (s.stored === null || s.stored === '1'),
      `zoom=${s.zoom} stored=${s.stored}`)

    if (!(await cdp.evaluate(NEW_SESSION))) throw new Error('cannot open new session')
    await waitFor(cdp, HAS_COMPOSER, 'composer')
    await sleep(700)
    const baseInput = await cdp.evaluate(COMPOSER)
    const baseProbe = await cdp.evaluate(FIXED_PROBE)
    report.evidence.at100 = { state: s, input: baseInput, fixedProbe: baseProbe }
    check('100% 时输入区完整位于视口内', baseInput.left >= 0 && baseInput.top >= 0 && baseInput.right <= s.innerWidth + 1 && baseInput.bottom <= s.innerHeight + 1,
      `input=${JSON.stringify(baseInput)}`)
    check('100% 基准：找到宿主固定尺寸控件', baseProbe !== null && baseProbe.width > 0 && baseProbe.height > 0,
      baseProbe === null ? 'missing' : `rect=${baseProbe.width}x${baseProbe.height}`)

    // Ten real keypresses: 100 -> 200%. No direct style writes.
    const pathTo200 = []
    for (let step = 0; step < 10; step += 1) {
      await press(cdp, '=')
      pathTo200.push((await state(cdp)).zoom)
    }
    s = await state(cdp)
    const at200 = { state: s, input: await cdp.evaluate(COMPOSER), fixedProbe: await cdp.evaluate(FIXED_PROBE) }
    report.evidence.at200 = at200
    check('真实 Ctrl+Alt+= 逐级 110%…200%', pathTo200.join(',') === '1.1,1.2,1.3,1.4,1.5,1.6,1.7,1.8,1.9,2', pathTo200.join(' → '))
    check('200% 写入 zoom / 数值因子 / 标记 / localStorage', s.zoom === '2' && s.inline === '2' && s.factor === '2' && s.marker === true && s.stored === '2',
      `zoom=${s.zoom} inline=${s.inline} factor=${s.factor} stored=${s.stored}`)
    check('桌面 dsh-app 源不写 cookie', s.cookieHasZoom === false)
    check('根布局真实放大到 2 倍（固定尺寸控件的视觉矩形翻倍）', baseProbe !== null && at200.fixedProbe !== null &&
      Math.abs(at200.fixedProbe.width / baseProbe.width - 2) < 0.02 && Math.abs(at200.fixedProbe.height / baseProbe.height - 2) < 0.02,
      `fixed control ${baseProbe.width}x${baseProbe.height}px → ${at200.fixedProbe.width}x${at200.fixedProbe.height}px; responsive composer ${Math.round(baseInput.width)}px → ${Math.round(at200.input.width)}px`)
    check('200% 输入区仍完整位于视口内', at200.input.left >= 0 && at200.input.top >= 0 && at200.input.right <= s.innerWidth + 1 && at200.input.bottom <= s.innerHeight + 1,
      `input=${JSON.stringify(at200.input)}`)
    check('200% 页面无横向或纵向溢出', s.documentWidth <= s.innerWidth + 1 && s.documentHeight <= s.innerHeight + 1,
      `scroll=${s.documentWidth}x${s.documentHeight} viewport=${s.innerWidth}x${s.innerHeight}`)
    await press(cdp, '=')
    const capped = await state(cdp)
    check('200% 为硬上限，继续按放大键不越界', capped.zoom === '2' && capped.stored === '2')

    // ── Plugins list: measured header must be switched back to flow ────────
    if (!(await clickAria(cdp, '插件'))) throw new Error('cannot open plugins page')
    await waitFor(cdp, `document.querySelector('[data-natural]') !== null`, 'measured plugin header')
    await sleep(900)
    const pluginPage = await cdp.evaluate(`(() => {
      const bar = document.querySelector('[data-natural]');
      const header = bar.querySelector('header');
      const rr = (node) => { const r = node.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
      const parts = [...bar.querySelectorAll('[data-plugin-header-part]')].map((node) => ({
        name: node.dataset.pluginHeaderPart, position: getComputedStyle(node).position, clip: getComputedStyle(node).clipPath,
      }));
      const buttons = [...header.querySelectorAll('button')].map((button) => {
        const r = rr(button); const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
        return { label: button.getAttribute('aria-label') || button.textContent.trim(), ...r,
          hit: hit !== null && (hit === button || button.contains(hit)) };
      });
      return { bar: rr(bar), barPosition: getComputedStyle(bar).position, header: rr(header), clip: getComputedStyle(header).clipPath,
        parts, buttons, docWidth: document.documentElement.scrollWidth, innerWidth, innerHeight };
    })()`)
    report.evidence.pluginPageAt200 = pluginPage
    check('插件页：页头退回普通流且解除裁切', pluginPage.barPosition === 'static' && pluginPage.clip === 'none' &&
      pluginPage.parts.length >= 3 && pluginPage.parts.every((part) => part.position === 'static' && part.clip === 'none'),
      `bar=${pluginPage.barPosition} header.clip=${pluginPage.clip} parts=${pluginPage.parts.map((part) => `${part.name}:${part.position}`).join(',')}`)
    check('插件页：页头全部操作按钮都在页头框和视口内且可命中', pluginPage.buttons.length >= 3 && pluginPage.buttons.every((button) =>
      button.width > 0 && button.height > 0 && button.left >= pluginPage.header.left - 1 && button.right <= pluginPage.header.right + 1 &&
      button.bottom <= pluginPage.header.bottom + 1 && button.right <= pluginPage.innerWidth + 1 && button.hit),
      pluginPage.buttons.map((button) => `${button.label}:${Math.round(button.width)}x${Math.round(button.height)}@${Math.round(button.left)}..${Math.round(button.right)}`).join(' | '))
    check('插件页：200% 无横向溢出', pluginPage.docWidth <= pluginPage.innerWidth + 1, `scrollWidth=${pluginPage.docWidth}`)
    await cdp.screenshot('200-plugins.png')

    // ── Add-plugin modal stays bounded ────────────────────────────────────
    if (!(await clickAriaUntil(cdp, '添加插件', `document.querySelector('[role="dialog"]') !== null`))) throw new Error('cannot open add-plugin dialog')
    await sleep(450)
    const addDialog = await cdp.evaluate(`(() => {
      const dialog = document.querySelector('[role="dialog"]'); const r = dialog.getBoundingClientRect();
      const close = [...dialog.querySelectorAll('button')].find((button) => button.getAttribute('aria-label') === '关闭');
      const c = close?.getBoundingClientRect(); const hit = c ? document.elementFromPoint((c.left + c.right) / 2, (c.top + c.bottom) / 2) : null;
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height,
        close: c ? { left: c.left, top: c.top, right: c.right, bottom: c.bottom, hit: hit !== null && (hit === close || close.contains(hit)) } : null,
        innerWidth, innerHeight };
    })()`)
    report.evidence.addDialogAt200 = addDialog
    check('添加插件弹窗在 200% 视口内且关闭按钮可命中', addDialog.left >= 0 && addDialog.top >= 0 && addDialog.right <= addDialog.innerWidth + 1 &&
      addDialog.bottom <= addDialog.innerHeight + 1 && addDialog.close?.hit === true, `rect=${Math.round(addDialog.left)},${Math.round(addDialog.top)} ${Math.round(addDialog.width)}x${Math.round(addDialog.height)}`)
    await cdp.screenshot('200-add-plugin.png')
    await cdp.evaluate(`(() => { const d = document.querySelector('[role="dialog"]'); [...d.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === '关闭').click(); })()`)
    await waitFor(cdp, `document.querySelector('[role="dialog"]') === null`, 'add dialog closed')

    // ── Settings: the old 100vh sizing overflowed here; nested shortcuts fits ─
    if (!(await clickAria(cdp, '账号菜单'))) throw new Error('cannot open account menu')
    await waitFor(cdp, `[...document.querySelectorAll('[role="menuitem"]')].some((node) => node.innerText.trim().startsWith('设置'))`, 'settings menu item')
    await cdp.evaluate(`(() => { [...document.querySelectorAll('[role="menuitem"]')].find((node) => node.innerText.trim().startsWith('设置')).click(); })()`)
    await waitFor(cdp, `document.querySelector('[role="presentation"] > [role="dialog"]') !== null`, 'settings dialog')
    await sleep(500)
    const settings = await cdp.evaluate(`(() => {
      const dialog = document.querySelector('[role="presentation"] > [role="dialog"]'); const r = dialog.getBoundingClientRect();
      const close = [...dialog.querySelectorAll('button')].find((button) => button.textContent.trim() === '关闭');
      const c = close?.getBoundingClientRect(); const hit = c ? document.elementFromPoint((c.left + c.right) / 2, (c.top + c.bottom) / 2) : null;
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height,
        maxHeight: getComputedStyle(dialog).maxHeight, innerWidth, innerHeight,
        close: c ? { left: c.left, top: c.top, right: c.right, bottom: c.bottom, hit: hit !== null && (hit === close || close.contains(hit)) } : null };
    })()`)
    report.evidence.settingsAt200 = settings
    check('设置面板上下左右均不越界（不再被 100vh 撑出屏幕）', settings.left >= 0 && settings.top >= 0 && settings.right <= settings.innerWidth + 1 &&
      settings.bottom <= settings.innerHeight + 1, `rect=[${[settings.left, settings.top, settings.right, settings.bottom].map(Math.round).join(', ')}] max-height=${settings.maxHeight}`)
    check('设置面板标题栏关闭按钮可见且可命中', settings.close !== null && settings.close.top >= 0 && settings.close.bottom <= settings.innerHeight &&
      settings.close.left >= 0 && settings.close.right <= settings.innerWidth && settings.close.hit === true, `close=${JSON.stringify(settings.close)}`)
    await cdp.screenshot('200-settings.png')

    await cdp.evaluate(`(() => { [...document.querySelectorAll('button')].find((button) => button.getAttribute('aria-label') === '编辑快捷键').click(); })()`)
    await waitFor(cdp, `document.querySelectorAll('[role="dialog"]').length >= 2`, 'shortcut editor')
    await sleep(450)
    const shortcuts = await cdp.evaluate(`(() => {
      const dialog = [...document.querySelectorAll('[role="dialog"]')].at(-1); const r = dialog.getBoundingClientRect();
      const close = dialog.querySelector('button[aria-label="关闭快捷键"]'); const c = close?.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, innerWidth, innerHeight,
        rows: dialog.querySelectorAll('button[aria-label^="修改"]').length,
        closeHit: c ? document.elementFromPoint((c.left + c.right) / 2, (c.top + c.bottom) / 2)?.closest('button') === close : false };
    })()`)
    report.evidence.shortcutsAt200 = shortcuts
    check('快捷键面板仍完整位于 200% 视口内且可滚动操作', shortcuts.left >= 0 && shortcuts.top >= 0 && shortcuts.right <= shortcuts.innerWidth + 1 &&
      shortcuts.bottom <= shortcuts.innerHeight + 1 && shortcuts.rows >= 3 && shortcuts.closeHit, `rect=${[shortcuts.left, shortcuts.top, shortcuts.right, shortcuts.bottom].map(Math.round).join(',')} rows=${shortcuts.rows}`)
    await cdp.screenshot('200-shortcuts.png')
    await cdp.evaluate(`document.querySelector('button[aria-label="关闭快捷键"]').click()`)
    await waitFor(cdp, `document.querySelectorAll('[role="dialog"]').length === 1`, 'shortcut editor closed')
    await cdp.evaluate(`(() => { const d = document.querySelector('[role="presentation"] > [role="dialog"]'); [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === '关闭').click(); })()`)
    await waitFor(cdp, `document.querySelector('[role="dialog"]') === null`, 'settings closed')

    // ── Right sidebar: push and fullscreen widths at the top zoom levels ───
    if (!(await cdp.evaluate(NEW_SESSION))) throw new Error('cannot return to new session')
    await waitFor(cdp, HAS_COMPOSER, 'composer for sidebar test')
    await sleep(700)
    if (!(await clickAria(cdp, '打开右侧边栏'))) throw new Error('cannot open right sidebar')
    await waitFor(cdp, `document.querySelector('[data-sidebar-right-panel][data-sidebar-right-open]') !== null`, 'right sidebar open')
    await sleep(900)
    const READ_RIGHTBAR = `(() => {
      const panel = document.querySelector('[data-sidebar-right-panel]'); const pr = panel.getBoundingClientRect();
      const input = document.querySelector('[role="textbox"]'); const ir = input?.getBoundingClientRect();
      const nav = [...document.querySelectorAll('button[aria-label="插件"]')].find((button) => { const r = button.getBoundingClientRect(); return r.width > 100 && r.left < innerWidth / 2; });
      const nr = nav?.getBoundingClientRect(); const navHit = nr ? document.elementFromPoint((nr.left + nr.right) / 2, (nr.top + nr.bottom) / 2) : null;
      const panelHit = document.elementFromPoint(pr.left + pr.width * 0.82, pr.top + pr.height / 2);
      return {
        mode: panel.dataset.sidebarRightPanel, open: panel.hasAttribute('data-sidebar-right-open'), zoom: getComputedStyle(document.documentElement).zoom,
        panel: { left: pr.left, top: pr.top, right: pr.right, bottom: pr.bottom, width: pr.width, height: pr.height },
        input: ir ? { left: ir.left, top: ir.top, right: ir.right, bottom: ir.bottom, width: ir.width, height: ir.height } : null,
        sidebarButton: nr ? { left: nr.left, top: nr.top, right: nr.right, bottom: nr.bottom } : null,
        sidebarHit: navHit !== null && nr !== undefined && nr !== null && (navHit === nav || nav.contains(navHit)),
        panelHit: panelHit !== null && panelHit.closest('[data-sidebar-right-panel]') === panel,
        docWidth: document.documentElement.scrollWidth, docHeight: document.documentElement.scrollHeight, innerWidth, innerHeight,
      };
    })()`
    let bar = await cdp.evaluate(READ_RIGHTBAR)
    report.evidence.rightPushAt200 = bar
    check('右侧栏 push 模式在 200% 贴合真实网格轨道，不越出视口', bar.mode === 'push' && bar.open && bar.panel.left >= 0 && bar.panel.right <= bar.innerWidth + 1 && bar.panel.right >= bar.innerWidth - 1 && bar.panel.width >= 800,
      `rect=${[bar.panel.left, bar.panel.top, bar.panel.right, bar.panel.bottom].map(Math.round).join(',')}`)
    check('右侧栏不再盖住左侧栏和对话输入区', bar.sidebarButton !== null && bar.panel.left >= bar.sidebarButton.right && bar.sidebarHit && bar.panelHit && bar.input !== null &&
      bar.input.width > 300 && bar.input.right <= bar.panel.left + 1 && bar.input.left >= bar.sidebarButton.right - 1,
      `sidebarButton.right=${Math.round(bar.sidebarButton?.right)} input=${bar.input ? `${Math.round(bar.input.left)}..${Math.round(bar.input.right)}` : 'missing'} panel.left=${Math.round(bar.panel.left)}`)
    await cdp.screenshot('200-right-push.png')

    // The same inline width is wrong for DSH above ~140%; verify a mid-high step too.
    for (let step = 0; step < 5; step += 1) await press(cdp, '-')
    await sleep(550)
    const bar150 = await cdp.evaluate(READ_RIGHTBAR)
    report.evidence.rightPushAt150 = bar150
    check('右侧栏在 150% 也已适配（高倍率并非只修 200%）', bar150.zoom === '1.5' && bar150.mode === 'push' && bar150.panel.left >= bar150.sidebarButton.right && bar150.panel.right <= bar150.innerWidth + 1 &&
      bar150.input !== null && bar150.input.right <= bar150.panel.left + 1 && bar150.panelHit && bar150.sidebarHit,
      `panel=${Math.round(bar150.panel.left)}..${Math.round(bar150.panel.right)} input=${Math.round(bar150.input?.left)}..${Math.round(bar150.input?.right)} sidebar.right=${Math.round(bar150.sidebarButton?.right)}`)
    for (let step = 0; step < 5; step += 1) await press(cdp, '=')
    await sleep(300)
    check('右侧栏开启时仍可用快捷键回到 200%', (await state(cdp)).zoom === '2')

    if (!(await clickAria(cdp, '全屏'))) throw new Error('cannot enter right sidebar fullscreen')
    await waitFor(cdp, `document.querySelector('[data-sidebar-right-panel]')?.dataset.sidebarRightPanel === 'fullscreen'`, 'right sidebar fullscreen')
    await sleep(600)
    const full = await cdp.evaluate(READ_RIGHTBAR)
    report.evidence.rightFullscreenAt200 = full
    check('右侧栏全屏在 200% 铺满侧栏以右的整个视口', full.mode === 'fullscreen' && full.open && full.panel.left >= full.sidebarButton.right && full.panel.right >= full.innerWidth - 1 &&
      full.panel.width >= full.innerWidth * 0.7 && full.panel.width <= full.innerWidth + 1 && full.panel.top >= 0 && full.panel.bottom <= full.innerHeight + 1,
      `panel=${Math.round(full.panel.left)}..${Math.round(full.panel.right)} width=${Math.round(full.panel.width)} sidebarButton.right=${Math.round(full.sidebarButton?.right)}`)
    check('右侧栏全屏不遮挡左栏，内容可命中且无滚动溢出', full.sidebarHit && full.panelHit && full.docWidth <= full.innerWidth + 1 && full.docHeight <= full.innerHeight + 1,
      `scroll=${full.docWidth}x${full.docHeight} sidebarHit=${full.sidebarHit} panelHit=${full.panelHit}`)
    await cdp.screenshot('200-right-fullscreen.png')

    if (!(await clickAria(cdp, '退出全屏'))) throw new Error('cannot leave right sidebar fullscreen')
    await waitFor(cdp, `document.querySelector('[data-sidebar-right-panel]')?.dataset.sidebarRightPanel === 'push'`, 'right sidebar back to push')
    await sleep(550)
    bar = await cdp.evaluate(READ_RIGHTBAR)
    check('退出全屏后回到正常分栏且宽度仍正确', bar.mode === 'push' && bar.panel.left >= bar.sidebarButton.right && bar.input !== null && bar.input.right <= bar.panel.left + 1,
      `panel=${Math.round(bar.panel.left)}..${Math.round(bar.panel.right)} input.right=${Math.round(bar.input?.right)}`)
    if (!(await clickAria(cdp, '收起右侧边栏'))) throw new Error('cannot close right sidebar')
    await waitFor(cdp, `document.querySelector('[data-sidebar-right-panel][data-sidebar-right-open]') === null`, 'right sidebar closed')
    await sleep(800)
    const afterClose = await cdp.evaluate(`(() => { const input = document.querySelector('[role="textbox"]'); const r = input.getBoundingClientRect();
      const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
      return { input: { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width }, hitOwnedByPanel: hit?.closest('[data-sidebar-right-panel]') !== null }; })()`)
    report.evidence.rightClosedAt200 = afterClose
    check('收起右侧栏后主界面恢复且不被残留面板遮挡', afterClose.hitOwnedByPanel === false && afterClose.input.left >= 560 && afterClose.input.right >= 2200,
      `input=${Math.round(afterClose.input.left)}..${Math.round(afterClose.input.right)}`)
    await cdp.screenshot('200-new-session.png')

    // ── Persistence across a same-origin reload ────────────────────────────
    await cdp.send('Page.reload', { ignoreCache: true })
    let reloaded
    for (let attempt = 0; attempt < 80; attempt += 1) {
      await sleep(250)
      try {
        reloaded = await state(cdp)
        if (reloaded.styleInjected && reloaded.zoom === '2' && reloaded.stored === '2') break
      } catch { /* execution context is being replaced */ }
    }
    report.evidence.afterReload = reloaded
    check('重载后从 localStorage 恢复 200%，无需重新按键', reloaded?.styleInjected === true && reloaded.zoom === '2' && reloaded.inline === '2' && reloaded.factor === '2' && reloaded.marker === true && reloaded.stored === '2',
      `zoom=${reloaded?.zoom} stored=${reloaded?.stored} factor=${reloaded?.factor}`)
    await waitFor(cdp, HAS_COMPOSER, 'composer after reload')
    await sleep(500)
    const afterReload = { state: await state(cdp), input: await cdp.evaluate(COMPOSER), barOpen: await cdp.evaluate(`document.querySelector('[data-sidebar-right-panel][data-sidebar-right-open]') !== null`) }
    report.evidence.at200AfterReload = afterReload
    check('重载后 200% 输入区仍完整且页面无溢出', afterReload.input !== null && afterReload.input.left >= 0 && afterReload.input.right <= afterReload.state.innerWidth + 1 &&
      afterReload.state.documentWidth <= afterReload.state.innerWidth + 1 && afterReload.state.documentHeight <= afterReload.state.innerHeight + 1 && afterReload.barOpen === false)

    // ── Restore and check lower bound plus host sticky header at 100% ─────
    await press(cdp, '0')
    const restored = await state(cdp)
    check('Ctrl+Alt+0 清除 zoom / 因子 / 标记并回到 100%', restored.zoom === '1' && restored.inline === '' && restored.factor === '' && restored.marker === false && restored.stored === '1',
      `zoom=${restored.zoom} inline=${JSON.stringify(restored.inline)} factor=${JSON.stringify(restored.factor)}`)
    const low = []
    for (let step = 0; step < 5; step += 1) { await press(cdp, '-'); low.push((await state(cdp)).zoom) }
    check('真实 Ctrl+Alt+- 保持 70% 下限', low.join(',') === '0.9,0.8,0.7,0.7,0.7', low.join(' → '))
    await press(cdp, '0')
    if (!(await clickAria(cdp, '插件'))) throw new Error('cannot return to plugins at 100%')
    await waitFor(cdp, `document.querySelector('[data-natural]') !== null`, 'header at 100%')
    await sleep(650)
    const nativeHeader = await cdp.evaluate(`(() => { const bar = document.querySelector('[data-natural]'); const head = bar.querySelector('header');
      return { zoom: getComputedStyle(document.documentElement).zoom, marker: document.documentElement.hasAttribute('data-page-zoom'),
        barPosition: getComputedStyle(bar).position, headerClip: getComputedStyle(head).clipPath }; })()`)
    report.evidence.restoredAt100 = nativeHeader
    check('100% 时宿主原生吸附页头恢复（插件不残留布局改动）', nativeHeader.zoom === '1' && nativeHeader.marker === false && nativeHeader.barPosition === 'sticky' && nativeHeader.headerClip !== 'none',
      JSON.stringify(nativeHeader))
    await cdp.screenshot('100-host-restored.png')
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
