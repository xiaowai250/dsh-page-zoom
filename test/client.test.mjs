/**
 * Behaviour tests for dsh-page-zoom client half.
 *
 * Run: node --test test/client.test.mjs
 *
 * The binding-legality checks import the real `dsh-client-shortcuts` protocol
 * from the installed DSH, so a default the product would reject fails here.
 */
import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import test from 'node:test'

import { createContext, createDom, createModuleLoader, fire, loadPlugin, renderComponent } from './harness.mjs'

const CLIENT_PATH = fileURLToPath(new URL('../client.js', import.meta.url))
const CLIENT_SOURCE = readFileSync(CLIENT_PATH, 'utf8')

const STORAGE_KEY = 'dsh.pageZoom.v1'
const COOKIE_KEY = 'dsh.pageZoom'
const FACTOR_PROPERTY = '--dsh-page-zoom-factor'
const DOCK_ATTRIBUTE = 'data-page-zoom-dock'

const RUNTIME_PROFILES = ['desktop:macos', 'desktop:windows', 'desktop:linux', 'web:macos', 'web:windows', 'web:linux']

/**
 * Load the product's real binding rules from the installed DSH.
 *
 * Node refuses type stripping inside `node_modules`, so the two protocol modules
 * are copied next to the test first; `configuration.ts` reaches for a runtime
 * helper the copy cannot resolve, so it is rewritten onto a local stub. Returns
 * undefined when DSH is not installed beside this checkout, and those assertions
 * then skip instead of guessing.
 */
function loadProtocol() {
  const candidates = [
    process.env.DSH_CLIENT_SHORTCUTS_SRC,
    // Written by scripts/extract-dsh-src.mjs; DSH 0.3 ships inside app.asar, which
    // plain Node cannot read, so the protocol sources are copied out first.
    join(fileURLToPath(new URL('.', import.meta.url)), '.dsh-src'),
    join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'),
      'Programs', 'DeepSeek Harness', 'resources', 'app.asar', 'dsh', 'node_modules',
      '@deepseek-ai', 'dsh-client-shortcuts', 'src'),
    join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'),
      'Programs', 'DeepSeek Harness', 'resources', 'app', 'dsh', 'node_modules',
      '@deepseek-ai', 'dsh-client-shortcuts', 'src'),
  ].filter((value) => typeof value === 'string' && existsSync(join(value, 'binding.ts')))
  if (candidates.length === 0) return undefined
  const vendor = join(tmpdir(), 'dsh-page-zoom-test')
  mkdirSync(vendor, { recursive: true })
  copyFileSync(join(candidates[0], 'binding.ts'), join(vendor, 'binding.ts'))
  const configuration = readFileSync(join(candidates[0], 'configuration.ts'), 'utf8')
    .replace("from '@deepseek-ai/dsh-util-values'", "from './util-values.ts'")
  writeFileSync(join(vendor, 'configuration.ts'), configuration)
  writeFileSync(join(vendor, 'util-values.ts'),
    'export function assertNever(value, what) { throw new Error(`${what}: ${String(value)}`) }\n')
  return Promise.all([
    import(pathToFileURL(join(vendor, 'binding.ts')).href),
    import(pathToFileURL(join(vendor, 'configuration.ts')).href),
  ]).then(([binding, rules]) => ({ ...binding, ...rules }))
}

const protocol = await loadProtocol()

/** Boot one plugin instance against fresh stubs. */
function boot(options = {}) {
  const dom = createDom(options)
  for (const [key, value] of Object.entries(options.storage ?? {})) dom.storage.set(key, value)
  const loader = createModuleLoader()
  const plugin = loadPlugin(CLIENT_SOURCE, dom, loader)
  const { ctx, commands, dictionaries, slots } = createContext(options)
  plugin.apply(ctx)
  return { dom, plugin, ctx, commands, dictionaries, slots }
}

const textOf = (node) => node.children.map((child) => typeof child === 'string' ? child : textOf(child)).join('')
const renderIndicator = (boot, wide = true, locale = 'zh', placement = 'sidebar') => {
  const slotName = placement === 'titlebar' ? 'shell.overlay' : 'sidebar.footer.action'
  const entry = boot.slots.find((slot) => slot.options.name === slotName)
  assert.ok(entry !== undefined, `missing slot registration ${slotName}`)
  return renderComponent(
    entry.component,
    {
      wide,
      ...(entry.options.inject === undefined ? {} : entry.options.inject()),
      t: (key, params = {}) => {
        const dictionary = boot.dictionaries[0].locales[locale]
        return String(dictionary[key]).replace(/\{(\w+)\}/gu, (match, name) =>
          Object.hasOwn(params, name) ? String(params[name]) : match)
      },
    },
    boot.plugin.hooks,
  )
}

const zoomOf = (dom) => dom.documentElement.style.getPropertyValue('zoom')
const factorPropertyOf = (dom) => dom.documentElement.style.getPropertyValue(FACTOR_PROPERTY)
const dockModeOf = (dom) => dom.documentElement.attributes.get(DOCK_ATTRIBUTE) ?? null
const marked = (dom) => dom.documentElement.hasAttribute('data-page-zoom')

test('registers the three commands and localizes them', () => {
  const { commands } = boot()
  assert.deepEqual([...commands.keys()].sort(), ['pageZoom.decrease', 'pageZoom.increase', 'pageZoom.reset'])
  assert.equal(commands.get('pageZoom.increase').label(), '放大界面')
  assert.deepEqual(commands.get('pageZoom.increase').aliases, [])
})

test('contributes a sidebar status row and a collapsed title-bar fallback', () => {
  const runtime = boot()
  assert.equal(runtime.slots.length, 2)
  const footer = runtime.slots.find((slot) => slot.options.name === 'sidebar.footer.action')
  const overlay = runtime.slots.find((slot) => slot.options.name === 'shell.overlay')
  assert.deepEqual(footer.options, {
    name: 'sidebar.footer.action',
    id: 'page-zoom-indicator',
    locale: 'pageZoom',
  })
  assert.equal(overlay.options.id, 'page-zoom-titlebar-indicator')
  assert.equal(overlay.options.locale, 'pageZoom')
  assert.equal(typeof overlay.options.inject, 'function')
  assert.deepEqual(overlay.options.inject(), { variant: 'titlebar' })
  const { tree, subscribe, getSnapshot } = renderIndicator(runtime)
  assert.equal(tree.type, 'div')
  assert.equal(tree.props.role, 'status')
  assert.equal(tree.props['aria-live'], 'polite')
  assert.equal(tree.props['aria-atomic'], true)
  assert.equal(tree.props['aria-label'], '当前界面缩放：100%')
  assert.match(tree.props.title, /界面缩放 100%/u)
  assert.match(tree.props.title, /Ctrl\+Alt\+0/u)
  assert.equal(tree.props['data-page-zoom-indicator'], '100%')
  assert.equal(tree.props['data-page-zoom-indicator-placement'], 'sidebar')
  assert.equal(tree.props['data-rail'], undefined)
  assert.equal(tree.children[0].type, 'svg')
  assert.equal(textOf(tree.children[1]), '界面缩放')
  assert.equal(textOf(tree.children[2]), '100%')
  assert.equal(getSnapshot(), 1)
  assert.equal(typeof subscribe, 'function')

  const fallback = renderIndicator(runtime, false, 'zh', 'titlebar')
  assert.match(fallback.tree.props.className, /dsh-page-zoom-indicator-overlay/u)
  assert.equal(fallback.tree.props['data-page-zoom-indicator-placement'], 'titlebar')
  assert.equal(fallback.tree.props['data-rail'], undefined)
  assert.equal(fallback.tree.children.length, 3, 'the title-bar form keeps its label in the collapsed sidebar')
  assert.equal(textOf(fallback.tree.children[1]), '界面缩放')
  assert.equal(textOf(fallback.tree.children[2]), '100%')
  assert.equal(fallback.tree.props['aria-label'], '当前界面缩放：100%')
})

test('the readout follows every shortcut change and restores 100% on reset', () => {
  const runtime = boot()
  let notifications = 0
  const first = renderIndicator(runtime)
  const unsubscribe = first.subscribe(() => { notifications += 1 })
  fire(runtime.commands, 'pageZoom.increase')
  assert.equal(notifications, 1)
  let current = renderIndicator(runtime)
  assert.equal(current.getSnapshot(), 1.1)
  assert.equal(current.tree.props['data-page-zoom-indicator'], '110%')
  assert.equal(current.tree.props['aria-label'], '当前界面缩放：110%')
  assert.equal(textOf(current.tree.children.at(-1)), '110%')
  fire(runtime.commands, 'pageZoom.increase')
  assert.equal(renderIndicator(runtime).tree.props['data-page-zoom-indicator'], '120%')
  assert.equal(notifications, 2)
  fire(runtime.commands, 'pageZoom.reset')
  current = renderIndicator(runtime)
  assert.equal(current.getSnapshot(), 1)
  assert.equal(current.tree.props['data-page-zoom-indicator'], '100%')
  assert.equal(notifications, 3)
  unsubscribe()
  fire(runtime.commands, 'pageZoom.decrease')
  assert.equal(notifications, 3, 'an unsubscribed renderer must not be notified')
  assert.equal(renderIndicator(runtime).tree.props['data-page-zoom-indicator'], '90%')
})

test('the rail form is a compact percentage and both forms localize into English', () => {
  const runtime = boot()
  const rail = renderIndicator(runtime, false, 'en')
  assert.equal(rail.tree.props['data-rail'], '')
  assert.equal(rail.tree.children.length, 1)
  assert.deepEqual(rail.tree.children[0].props, {
    key: 'value',
    className: 'dsh-page-zoom-indicator-value',
    'aria-hidden': true,
  })
  assert.equal(textOf(rail.tree.children[0]), '100%')
  assert.equal(rail.tree.props['aria-label'], 'Current page zoom: 100%')
  assert.match(rail.tree.props.title, /Page zoom 100%\. Ctrl\+Alt\+= zoom in/u)
  fire(runtime.commands, 'pageZoom.decrease')
  const wide = renderIndicator(runtime, true, 'en')
  assert.equal(textOf(wide.tree.children[1]), 'Page zoom')
  assert.equal(textOf(wide.tree.children[2]), '90%')
  assert.equal(wide.tree.props['aria-label'], 'Current page zoom: 90%')
})

test('the readout is part of the plugin lifetime and its CSS uses DSH theme tokens', () => {
  const runtime = boot()
  const rendered = renderIndicator(runtime)
  let notifications = 0
  rendered.subscribe(() => { notifications += 1 })
  const increase = runtime.commands.get('pageZoom.increase')
  runtime.ctx.dispose()
  assert.equal(runtime.slots.length, 0, 'the slot registration must be disposed with the plugin')
  const resolution = increase.resolve({ region: 'page', modal: null, target: null })
  assert.equal(resolution.status, 'handled')
  resolution.run()
  assert.equal(notifications, 0, 'disposal also releases external-store listeners')
  const css = runtime.dom.head.children[0].textContent
  assert.match(css, /\.dsh-page-zoom-indicator\{[^}]*var\(--dsw-alias-label-secondary\)/u)
  assert.match(css, /\.dsh-page-zoom-indicator-value\{[^}]*var\(--dsw-alias-bg-layer-1\)/u)
  assert.match(css, /html\[data-page-zoom\] \.dsh-page-zoom-indicator-value\{[^}]*border-color:var\(--dsw-alias-brand-primary\);[^}]*background:var\(--dsw-alias-brand-primary\);[^}]*color:var\(--dsw-alias-bg-base\)/u)
  assert.match(css, /\.dsh-page-zoom-indicator\[data-rail\]\{[^}]*width:36px;[^}]*height:36px/u)
  assert.match(css, /\.dsh-page-zoom-indicator-overlay\{[^}]*display:none;[^}]*pointer-events:none/u)
  assert.match(css, /html\[data-windows-titlebar\] \[data-sidebar-collapsed="true"\] \.dsh-page-zoom-indicator-overlay\{[^}]*display:flex/u)
  assert.match(css, /html\[data-page-zoom\] \.dsh-page-zoom-indicator-overlay\{[^}]*var\(--dsw-alias-brand-primary\)/u)
  assert.match(css, /font-variant-numeric:tabular-nums/u)
})

test('zoom shortcuts still activate on hosts without the optional slots service', () => {
  const runtime = boot({ slots: false, storage: { [STORAGE_KEY]: '1.3' } })
  assert.equal(runtime.slots.length, 0)
  assert.equal(zoomOf(runtime.dom), '1.3')
  fire(runtime.commands, 'pageZoom.increase')
  assert.equal(zoomOf(runtime.dom), '1.4')
  fire(runtime.commands, 'pageZoom.reset')
  assert.equal(zoomOf(runtime.dom), '')
})

test('declares a legal default for every reachable runtime profile', (t) => {
  if (protocol === undefined) return t.skip('DSH installation not found')
  const { commands } = boot()
  const declared = []
  for (const command of commands.values()) {
    for (const profile of RUNTIME_PROFILES) {
      const binding = command.defaults[profile]
      if (binding === undefined) continue
      const [runtime, platform] = profile.split(':')
      const normalized = protocol.normalizeBinding(binding, platform)
      declared.push(`${command.id} ${profile}`)
      // A default the product refuses aborts registration in that shell.
      assert.equal(protocol.bindingIssue(normalized, runtime, platform), null,
        `${command.id} ${profile} must be accepted by the shortcut service`)
      if (runtime === 'web') {
        assert.equal(protocol.isWebBindingAllowed(normalized, platform), true,
          `${command.id} ${profile} must be deliverable in a browser`)
      }
    }
  }
  // Browsers reach the interface on its loopback HTTP address; without a web
  // default the commands would be unbound there and the keys would do nothing.
  for (const command of commands.values()) {
    assert.ok(declared.includes(`${command.id} web:windows`), `${command.id} needs a web:windows default`)
    assert.ok(declared.includes(`${command.id} web:macos`), `${command.id} needs a web:macos default`)
  }
})

test('web:linux stays undeclared because the product blocks primary+alt there', (t) => {
  if (protocol === undefined) return t.skip('DSH installation not found')
  const { commands } = boot()
  const candidate = { code: 'Equal', modifiers: ['primary', 'alt'] }
  assert.equal(protocol.isWebBindingAllowed(protocol.normalizeBinding(candidate, 'linux'), 'linux'), false)
  assert.notEqual(protocol.bindingIssue(protocol.normalizeBinding(candidate, 'linux'), 'web', 'linux'), null)
  assert.equal(commands.get('pageZoom.increase').defaults['web:linux'], undefined)
})

test('the declared default matches the gesture a real keydown produces', (t) => {
  if (protocol === undefined) return t.skip('DSH installation not found')
  const { commands } = boot()
  const declared = (platform) => protocol.normalizeBinding(
    commands.get('pageZoom.increase').defaults[`desktop:${platform}`], platform)
  // `primary` is Control on Windows/Linux and Meta on macOS.
  assert.equal(protocol.bindingKey(declared('windows')), 'control+alt+Equal')
  assert.equal(protocol.bindingKey(declared('linux')), 'control+alt+Equal')
  assert.equal(protocol.bindingKey(declared('macos')), 'alt+meta+Equal')
  // What the browser reports for Ctrl+Alt+= must land on the same index.
  const pressed = protocol.bindingKey(protocol.normalizeBinding(
    { code: 'Equal', modifiers: ['control', 'alt'] }, 'windows'))
  assert.equal(pressed, protocol.bindingKey(declared('windows')))
  assert.deepEqual(protocol.presentBinding(declared('windows'), 'windows').keys,
    ['Ctrl', '+', 'Alt', '+', '='])
  assert.deepEqual(protocol.presentBinding(declared('windows'), 'windows').aria, 'Control+Alt+=')
})

test('startup applies the stored factor and injects the header fix stylesheet', () => {
  const { dom } = boot({ storage: { [STORAGE_KEY]: '1.2' } })
  assert.equal(zoomOf(dom), '1.2')
  assert.equal(factorPropertyOf(dom), '1.2')
  assert.equal(marked(dom), true)
  assert.equal(dom.head.children.length, 1)
  assert.equal(dom.head.children[0].id, 'dsh-page-zoom-header-fix')
})

test('default startup leaves the document untouched at 100%', () => {
  const { dom } = boot()
  assert.equal(zoomOf(dom), '')
  assert.equal(factorPropertyOf(dom), '')
  assert.equal(dockModeOf(dom), null)
  assert.equal(marked(dom), false)
})

test('the active stylesheet covers the DSH 0.3.0-rc.3 zoomed-layout contracts', () => {
  const { dom } = boot({ storage: { [STORAGE_KEY]: '0.8' } })
  const style = dom.head.children.find((child) => child.id === 'dsh-page-zoom-header-fix')
  assert.ok(style !== undefined, 'header fix stylesheet must be injected')
  const css = style.textContent
  // DSH 0.3 writes these from rects measured inside the zoomed tree, so a
  // non-neutralised value is applied twice and collapses the page-bar actions.
  for (const variable of [
    '--plugin-header-rest-height',
    '--plugin-header-paint-height',
    '--plugin-header-compact-height',
    '--plugin-header-travel',
    '--plugin-header-scroll-padding',
  ]) {
    assert.ok(css.includes(variable), `header fix must neutralise ${variable}`)
  }
  // Structure-agnostic matching: 0.3 renders div[data-plugin-bar] > header.pageHead.
  assert.ok(css.includes('[data-natural] header'), 'header fix must match the header as a descendant')
  assert.equal(/\[data-natural\]\s*>\s*header/u.test(css), false,
    'header fix must not depend on the header being a direct child')
  // The parts keep their measured offsets only while the bar is in measured mode.
  assert.ok(css.includes('[data-plugin-header-part]'), 'header fix must normalise the header parts')
  // macOS keeps the native title-bar clearance on top of the page inset.
  assert.ok(css.includes('--dsh-frame-top-clearance'), 'header fix must keep the frame clearance')

  // DSH 0.3.0-rc.3's right column prefers a width measured with
  // getBoundingClientRect(). At root zoom that is already visual pixels, so an
  // open panel is wider than the grid track. Pin only the open docked panel to
  // its actual parent track; the closed slide-out must keep its host geometry.
  assert.ok(css.includes('[data-sidebar-right-panel][data-sidebar-right-open]'),
    'right-panel width correction must be scoped to the open state')
  assert.match(css, /\[data-sidebar-right-panel\]\[data-sidebar-right-open\]\{[^}]*width:100% !important/u)
  assert.match(css, /\[data-sidebar-right-panel="fullscreen"\]\[data-sidebar-right-open\]\{[^}]*width:calc\(100vw \/ var\(--dsh-page-zoom-factor/u,
    'fullscreen right-panel width must divide the unzoomed viewport width by the active factor')
  assert.match(css, /\[data-windows-titlebar\][^{]*\{[^}]*var\(--dsh-windows-sidebar-width/u,
    'Windows fullscreen right-panel must leave the sidebar track clear')

  // Top-level modal panels must be bounded by their fixed overlay (already in
  // zoomed layout units), not by the unzoomed vh unit that caused the settings
  // panel to grow beyond the viewport at 200%.
  assert.match(css, /\[role="presentation"\] > \[role="dialog"\]\{[^}]*max-height:calc\(100% - 2 \* max\(24px, var\(--dsh-frame-overlay-top, 24px\)\)\) !important/u)
  assert.match(css, /\[role="presentation"\] > \[role="dialog"\]\{[^}]*max-width:calc\(100% - 48px\) !important/u)

  // DSH 0.3.0-rc.3 Session panel ("环境") uses a 1px dock probe whose used
  // width can round just below 1px under root zoom. Scale only positive native
  // room (zero must stay zero), then opt in the packed range behind the wide
  // physical-viewport media query.
  assert.match(css, /\[data-session-panel-probe\]\{[^}]*var\(--dsh-chat-aside-gutter, 0px\) - 347px\) \* 1\.05/u,
    'dock probe must scale its positive gutter term clear of the 1px threshold')
  assert.match(css, /\[data-session-panel-probe\]\{[^}]*var\(--dsh-session-panel-reserve-room, 0px\) \* 1\.05/u,
    'dock probe must scale its positive reserve-room term too')
  assert.match(css, /@media \(min-width:2400px\)\{[\s\S]*\[data-page-zoom-dock="packed"\] \[data-conversation-content\]\[data-content-phase="active"\] \[data-session-panel-probe\][\s\S]*width:1\.05px !important/u,
    'wide high-zoom windows need the forced 1.05px probe')
  assert.match(css, /\[data-page-zoom-dock="packed"\] \[data-conversation-content\]\[data-content-phase="active"\]\{[^}]*--dsh-chat-end-reserve-max:9999px !important/u,
    'packed mode must let the host reserve enough space for the docked panel')
})

test('steps by 10% and clamps to 70%..200%', () => {
  const { dom, commands } = boot()
  for (let step = 0; step < 20; step += 1) fire(commands, 'pageZoom.increase')
  assert.equal(zoomOf(dom), '2')
  assert.equal(factorPropertyOf(dom), '2')
  assert.equal(dockModeOf(dom), 'packed')
  for (let step = 0; step < 40; step += 1) fire(commands, 'pageZoom.decrease')
  assert.equal(zoomOf(dom), '0.7')
  assert.equal(dockModeOf(dom), null)
  for (let step = 0; step < 3; step += 1) fire(commands, 'pageZoom.increase')
  // Exactly 100% drops the inline property instead of writing `zoom: 1`.
  assert.equal(zoomOf(dom), '')
  assert.equal(factorPropertyOf(dom), '')
  assert.equal(dockModeOf(dom), null)
  assert.equal(marked(dom), false)
})

test('reaches every intermediate step from 100% to 200% without drift', () => {
  const { dom, commands } = boot()
  for (const expected of ['1.1', '1.2', '1.3', '1.4', '1.5', '1.6', '1.7', '1.8', '1.9', '2']) {
    fire(commands, 'pageZoom.increase')
    assert.equal(zoomOf(dom), expected)
    assert.equal(factorPropertyOf(dom), expected)
  }
  fire(commands, 'pageZoom.increase')
  assert.equal(zoomOf(dom), '2', 'another increase at 200% must be a no-op')
})

test('packed dock compensation activates only at 190%+ and clears when leaving', () => {
  const { dom, commands } = boot()
  for (let step = 0; step < 8; step += 1) fire(commands, 'pageZoom.increase')
  assert.equal(zoomOf(dom), '1.8')
  assert.equal(dockModeOf(dom), null)
  fire(commands, 'pageZoom.increase')
  assert.equal(zoomOf(dom), '1.9')
  assert.equal(dockModeOf(dom), 'packed')
  fire(commands, 'pageZoom.increase')
  assert.equal(zoomOf(dom), '2')
  assert.equal(dockModeOf(dom), 'packed')
  fire(commands, 'pageZoom.reset')
  assert.equal(dockModeOf(dom), null)
  assert.equal(marked(dom), false)
  for (let step = 0; step < 9; step += 1) fire(commands, 'pageZoom.increase')
  assert.equal(zoomOf(dom), '1.9')
  assert.equal(dockModeOf(dom), 'packed')
  fire(commands, 'pageZoom.decrease')
  assert.equal(zoomOf(dom), '1.8')
  assert.equal(dockModeOf(dom), null)
})

test('restores 200% from storage and from the cross-port cookie', () => {
  const stored = boot({ storage: { [STORAGE_KEY]: '2' } })
  assert.equal(zoomOf(stored.dom), '2')
  assert.equal(factorPropertyOf(stored.dom), '2')
  assert.equal(dockModeOf(stored.dom), 'packed')
  assert.equal(marked(stored.dom), true)
  const fromCookie = boot({ cookies: { [COOKIE_KEY]: '2' } })
  assert.equal(zoomOf(fromCookie.dom), '2')
  assert.equal(factorPropertyOf(fromCookie.dom), '2')
  assert.equal(dockModeOf(fromCookie.dom), 'packed')
  assert.equal(marked(fromCookie.dom), true)
})

test('reset returns to 100% and drops the marker', () => {
  const { dom, commands } = boot()
  fire(commands, 'pageZoom.increase')
  assert.equal(zoomOf(dom), '1.1')
  fire(commands, 'pageZoom.reset')
  assert.equal(zoomOf(dom), '')
  assert.equal(marked(dom), false)
  assert.equal(factorPropertyOf(dom), '')
  assert.equal(dockModeOf(dom), null)
})

test('unloading the plugin restores 100% but keeps the preference', () => {
  const { dom, ctx, commands } = boot()
  fire(commands, 'pageZoom.decrease')
  assert.equal(zoomOf(dom), '0.9')
  assert.equal(dom.storage.get(STORAGE_KEY), '0.9')
  ctx.dispose()
  assert.equal(zoomOf(dom), '')
  assert.equal(factorPropertyOf(dom), '')
  assert.equal(dockModeOf(dom), null)
  assert.equal(marked(dom), false)
  assert.equal(dom.storage.get(STORAGE_KEY), '0.9')
})

test('blank and junk preferences fall back to 100% instead of 70%', () => {
  // `Number('')` and `Number(' ')` are 0, which a naive clamp turns into 70%.
  for (const raw of ['', ' ', '\t\n', '0', 'abc', 'null', 'undefined', '-3', 'NaN', 'Infinity']) {
    const { dom } = boot({ storage: { [STORAGE_KEY]: raw } })
    assert.equal(zoomOf(dom), '', `raw=${JSON.stringify(raw)}`)
  }
})

test('out-of-range positive preferences clamp to the new 70%..200% bounds', () => {
  for (const [raw, expected] of [['2.5', '2'], ['999', '2'], ['2.0001', '2'], ['0.1', '0.7']]) {
    const { dom } = boot({ storage: { [STORAGE_KEY]: raw } })
    assert.equal(zoomOf(dom), expected, `raw=${raw}`)
    assert.equal(factorPropertyOf(dom), expected, `raw=${raw}`)
  }
})

test('a blocked storage write still zooms', () => {
  const { dom, commands } = boot()
  dom.localStorage.setItem = () => {
    throw new Error('quota')
  }
  fire(commands, 'pageZoom.increase')
  assert.equal(zoomOf(dom), '1.1')
})

test('the factor is mirrored into a cookie on HTTP pages', () => {
  const { dom, commands } = boot()
  fire(commands, 'pageZoom.increase')
  assert.equal(dom.cookieJar.get(COOKIE_KEY), '1.1')
  assert.equal(dom.storage.get(STORAGE_KEY), '1.1')
})

test('a cookie carries the factor across a browser restart on a new port', () => {
  // The browser surface gets a fresh random loopback port per Host launch, so
  // localStorage is empty while the cookie (host-wide) still holds the factor.
  const { dom, commands } = boot()
  fire(commands, 'pageZoom.decrease')
  fire(commands, 'pageZoom.decrease')
  const cookies = Object.fromEntries(dom.cookieJar)
  const restarted = boot({ cookies })
  assert.equal(zoomOf(restarted.dom), '0.8')
})

test('Desktop custom-scheme pages never touch the cookie jar', () => {
  const { dom, commands } = boot({ protocol: 'dsh-app:' })
  fire(commands, 'pageZoom.increase')
  assert.equal(dom.cookieJar.size, 0)
  assert.equal(dom.storage.get(STORAGE_KEY), '1.1')
  assert.equal(zoomOf(dom), '1.1')
})
