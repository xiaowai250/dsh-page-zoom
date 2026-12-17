/**
 * Real-Chromium harness for dsh-page-zoom.
 *
 * Loads the real `client.js` with a stub cordis context, then checks what a DOM
 * stub cannot: computed `zoom`, scaled `getBoundingClientRect()` values, cookie
 * round-trips across reloads on an empty `localStorage`, and the header-fix
 * stylesheet against a header that carries the same "measured, absolutely
 * positioned, clipped" inline styles the plugin page writes back.
 *
 * Phases run in sequence, each in a fresh page load:
 *   ?p=1  core behaviour through 200%, persistence write, drop localStorage
 *   ?p=2  the cookie alone restores the factor (browser restart on a new port)
 *   ?p=3  localStorage restores the factor, header-fix CSS, final summary
 */
const STORAGE_KEY = 'dsh.pageZoom.v1'
const COOKIE_NAME = 'dsh.pageZoom'
const PHASE_DELAY_MS = 5000
const results = []

function report(name, ok, detail = '') {
  results.push({ name, ok, detail })
  const item = document.createElement('li')
  item.className = ok ? 'pass' : 'fail'
  item.textContent = `${ok ? 'PASS' : 'FAIL'} ${name}${detail === '' ? '' : ` — ${detail}`}`
  document.getElementById('results').append(item)
}

function check(name, actual, expected) {
  const ok = Object.is(actual, expected)
  report(name, ok, ok ? `= ${JSON.stringify(actual)}` : `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`)
  return ok
}

function checkTrue(name, value, detail = '') {
  report(name, value === true, detail)
  return value === true
}

/** Boot a plugin instance against a recording stub context. */
function boot() {
  const commands = new Map()
  const disposers = []
  const dictionaries = []
  const ctx = {
    locale: {
      register: (namespace, locales) => {
        dictionaries.push({ namespace, locales })
        return () => {}
      },
      bind: (namespace) => (key) => {
        const entry = dictionaries.find((row) => row.namespace === namespace)
        return entry?.locales.zh?.[key] ?? key
      },
    },
    shortcuts: {
      register(command) {
        if (commands.has(command.id)) throw new Error(`duplicate ${command.id}`)
        commands.set(command.id, command)
        const dispose = () => commands.delete(command.id)
        disposers.push(dispose)
        return dispose
      },
    },
    effect(factory) {
      const dispose = factory()
      if (typeof dispose === 'function') disposers.push(dispose)
      return dispose
    },
    dispose() {
      while (disposers.length > 0) disposers.pop()()
    },
  }
  window.__zoomPlugin.apply(ctx)
  return { ctx, commands }
}

const run = (commands, id) => {
  const resolution = commands.get(id).resolve({ region: 'page', modal: null, target: null })
  if (resolution.status !== 'handled') throw new Error(`${id}: ${resolution.status}`)
  resolution.run()
}

const root = () => document.documentElement
const rect = (selector) => document.querySelector(selector).getBoundingClientRect()
const zoom = () => getComputedStyle(root()).zoom
const factorProperty = () => root().style.getPropertyValue('--dsh-page-zoom-factor')
const stored = () => localStorage.getItem(STORAGE_KEY)
const cookieValue = () => {
  const match = new RegExp(`(?:^|;\\s*)${COOKIE_NAME}=([^;]*)`).exec(document.cookie)
  return match === null ? null : decodeURIComponent(match[1])
}

/**
 * Write the inline styles the plugin page's measurement pass leaves behind.
 *
 * `header-scroll.ts` measures each part with `getBoundingClientRect()` and writes
 * the result back as absolute `top` offsets plus a fixed header height and a
 * clip. With a root zoom below 1 those offsets get scaled a second time, so the
 * parts drift past the fixed header box and the clip swallows them — the "add
 * plugin" button disappears. The offsets here are that failure: the toolbar and
 * the tabs sit below the 52px header box.
 */
function emulateMeasuredHeader() {
  const bar = document.getElementById('bar')
  const header = bar.querySelector('header')
  header.style.height = '52px'
  header.style.clipPath = 'inset(0px)'
  header.style.overflow = 'hidden'
  const offsets = { title: 0, intro: 26, toolbar: 78, tabs: 104 }
  for (const part of bar.querySelectorAll('[data-plugin-header-part]')) {
    part.style.position = 'absolute'
    part.style.left = '12px'
    part.style.top = `${offsets[part.dataset.pluginHeaderPart] ?? 0}px`
    part.style.width = '120px'
    part.style.clipPath = 'inset(0 0 0 0)'
  }
  bar.setAttribute('data-natural', '')
}

/** Remove those writes and the attribute the plugin watches. */
function clearMeasuredHeader() {
  const bar = document.getElementById('bar')
  bar.removeAttribute('data-natural')
  bar.querySelector('header').removeAttribute('style')
  for (const part of bar.querySelectorAll('[data-plugin-header-part]')) part.removeAttribute('style')
}

const noHorizontalOverflow = () => root().scrollWidth <= window.innerWidth + 1

function finish() {
  const phase = new URLSearchParams(location.search).get('p') ?? '1'
  const failed = results.filter((row) => !row.ok).length
  const summary = `${failed === 0 ? 'ALL PASS' : `${failed} FAILED`} · ${results.length} checks · phase ${phase}`
  document.getElementById('summary').textContent = summary
  document.title = `harness ${summary}`
  window.__ZOOM_HARNESS__ = { phase, failed, results }
  return failed
}

function phase1() {
  // Deterministic start: an earlier run leaves both stores behind.
  localStorage.clear()
  document.cookie = `${COOKIE_NAME}=; path=/; max-age=0`

  const { ctx, commands } = boot()
  check('注册三个命令', [...commands.keys()].sort().join(','), 'pageZoom.decrease,pageZoom.increase,pageZoom.reset')
  check('文案取中文', commands.get('pageZoom.increase').label(), '放大界面')
  check('桌面默认键位', JSON.stringify(commands.get('pageZoom.increase').defaults['desktop:windows']),
    '{"code":"Equal","modifiers":["primary","alt"]}')
  checkTrue('浏览器默认键位存在', commands.get('pageZoom.increase').defaults['web:windows'] !== undefined)
  check('Linux 浏览器不声明默认键位', commands.get('pageZoom.increase').defaults['web:linux'], undefined)

  check('启动即 100%', zoom(), '1')
  check('启动无 data-page-zoom', root().hasAttribute('data-page-zoom'), false)

  run(commands, 'pageZoom.increase')
  check('放大后计算值', zoom(), '1.1')
  check('根元素内联 zoom', root().style.getPropertyValue('zoom'), '1.1')

  run(commands, 'pageZoom.increase')
  run(commands, 'pageZoom.increase')
  check('三级放大到 130%', zoom(), '1.3')
  // Real Chromium: the layout really scales, so a 100px box measures 130px.
  checkTrue('元素矩形按 zoom 放大', Math.abs(rect('#probe').width - 130) < 0.6, `width=${rect('#probe').width}`)
  checkTrue('130% 时无横向滚动', noHorizontalOverflow())

  const injected = document.getElementById('dsh-page-zoom-header-fix')
  checkTrue('注入页头修复样式表', injected !== null && injected.tagName === 'STYLE')
  check('非 100% 打上 data-page-zoom', root().hasAttribute('data-page-zoom'), true)

  for (let step = 0; step < 10; step += 1) run(commands, 'pageZoom.increase')
  check('上限 200%', zoom(), '2')
  check('200% 时暴露数值缩放因子', factorProperty(), '2')
  checkTrue('200% 时元素矩形', Math.abs(rect('#probe').width - 200) < 0.6, `width=${rect('#probe').width}`)
  checkTrue('200% 时无横向滚动', noHorizontalOverflow())

  for (let step = 0; step < 20; step += 1) run(commands, 'pageZoom.decrease')
  check('下限 70%', zoom(), '0.7')
  checkTrue('70% 时元素矩形', Math.abs(rect('#probe').width - 70) < 0.6, `width=${rect('#probe').width}`)
  checkTrue('70% 时无横向滚动', noHorizontalOverflow())

  run(commands, 'pageZoom.reset')
  check('重置回 100%', zoom(), '1')
  check('重置后移除内联 zoom', root().style.getPropertyValue('zoom'), '')
  check('重置后移除缩放因子', factorProperty(), '')
  check('重置后移除标记', root().hasAttribute('data-page-zoom'), false)

  // Blank / junk preferences must not collapse the UI to 70%.
  const bad = []
  for (const raw of ['', ' ', '0', 'abc', 'null', '-2']) {
    ctx.dispose()
    localStorage.setItem(STORAGE_KEY, raw)
    const next = boot()
    if (zoom() !== '1') bad.push(`${JSON.stringify(raw)}->${zoom()}`)
    next.ctx.dispose()
  }
  check('空白/非法值不缩放', bad.join(','), '')
  localStorage.removeItem(STORAGE_KEY)

  const fresh = boot()
  for (let step = 0; step < 10; step += 1) run(fresh.commands, 'pageZoom.increase')
  check('200% 写入 localStorage', stored(), '2')
  check('200% 在 HTTP 页面同时写 cookie', cookieValue(), '2')
  // Simulate the browser surface losing its origin (the Host picks a new port).
  localStorage.removeItem(STORAGE_KEY)
  check('模拟换端口后 localStorage 为空', stored(), null)
  setTimeout(() => {
    location.href = '?p=2'
  }, PHASE_DELAY_MS)
  return finish()
}

function phase2() {
  boot()
  check('仅凭 cookie 恢复 200%', zoom(), '2')
  check('本阶段 localStorage 仍为空', stored(), null)
  checkTrue('元素矩形随 cookie 比例缩放', Math.abs(rect('#probe').width - 200) < 0.6, `width=${rect('#probe').width}`)
  check('没有 cookie 时不打标记', root().hasAttribute('data-page-zoom'), true)
  localStorage.setItem(STORAGE_KEY, '1.95')
  document.cookie = `${COOKIE_NAME}=1.95; path=/; max-age=31536000; SameSite=Lax`
  // Phase 2 is the one a human usually wants to read: hold it, then open ?p=3.
  setTimeout(() => {
    location.href = '?p=3'
  }, 60000)
  return finish()
}

function phase3() {
  // Order-independent: boot must apply whatever the stores hold right now.
  const seeded = stored() ?? cookieValue() ?? '1'
  const expected = Number(seeded) === 1 ? '1' : String(seeded)
  const { commands } = boot()
  check('按存储值恢复缩放', zoom(), expected)

  // Header fix: with a measured header, the fix must return it to normal flow.
  run(commands, 'pageZoom.reset')
  run(commands, 'pageZoom.decrease')
  run(commands, 'pageZoom.decrease')
  emulateMeasuredHeader()
  check('页头测试用 80%', zoom(), '0.8')

  const bar = document.getElementById('bar')
  const header = bar.querySelector('header')
  const toolbar = document.getElementById('toolbar')
  const button = document.getElementById('addPlugin')
  check('修复后页头 position', getComputedStyle(bar).position, 'static')
  check('修复后页头 clip-path', getComputedStyle(header).clipPath, 'none')
  check('修复后工具条 position', getComputedStyle(toolbar).position, 'static')
  check('修复后工具条 clip-path', getComputedStyle(toolbar).clipPath, 'none')
  const headerBox = header.getBoundingClientRect()
  const buttonBox = button.getBoundingClientRect()
  checkTrue('「添加插件」按钮在页头框内（未被裁掉）',
    buttonBox.width > 0 && buttonBox.right <= headerBox.right + 0.6 && buttonBox.bottom <= headerBox.bottom + 0.6,
    `button=${Math.round(buttonBox.left)}..${Math.round(buttonBox.right)} header=${Math.round(headerBox.left)}..${Math.round(headerBox.right)}`)

  // Without the marker the same CSS must not apply: prove the fix is what did it.
  root().removeAttribute('data-page-zoom')
  check('去掉标记后页头回到吸附态', getComputedStyle(bar).position, 'sticky')
  check('去掉标记后 clip-path 生效', getComputedStyle(header).clipPath === 'none', false)
  const brokenHeader = header.getBoundingClientRect()
  const brokenButton = button.getBoundingClientRect()
  checkTrue('去掉标记后按钮被裁出页头框',
    brokenButton.bottom > brokenHeader.bottom + 1 || brokenButton.top > brokenHeader.bottom,
    `button=${Math.round(brokenButton.top)}..${Math.round(brokenButton.bottom)} header.bottom=${Math.round(brokenHeader.bottom)}`)
  root().setAttribute('data-page-zoom', '')
  clearMeasuredHeader()

  run(commands, 'pageZoom.reset')
  check('重置回 100%', zoom(), '1')
  return finish()
}

/**
 * Visual pair for the header fix: identical measured header at 80%, once with
 * the plugin's marker (fixed) and once without it (clipped). No assertions; the
 * two screenshots are the evidence.
 */
function demo(fixed) {
  const { commands } = boot()
  run(commands, 'pageZoom.reset')
  run(commands, 'pageZoom.decrease')
  run(commands, 'pageZoom.decrease')
  emulateMeasuredHeader()
  if (!fixed) root().removeAttribute('data-page-zoom')
  report(`演示页：${fixed ? '修复生效' : '修复关闭'}`, zoom() === '0.8', `zoom=${zoom()}`)
  document.getElementById('summary').textContent = fixed ? 'demo: fixed' : 'demo: broken'
  document.title = `harness ${fixed ? 'demo fixed' : 'demo broken'}`
  return finish()
}

const phase = new URLSearchParams(location.search).get('p') ?? '1'
const entry = { 1: phase1, 2: phase2, 3: phase3, 4: () => demo(true), 5: () => demo(false) }[phase]
try {
  if (entry === undefined) report(`未知阶段 ${phase}`, false)
  else entry()
} catch (error) {
  report(`脚本异常：${error.message}`, false, String(error.stack ?? '').split('\n')[1] ?? '')
  finish()
}
