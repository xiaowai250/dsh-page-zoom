/**
 * Page zoom for the DeepSeek Harness interface.
 *
 * Applies Chromium's CSS `zoom` to the document root. Root zoom divides the
 * layout viewport by the factor, so the page keeps filling the window while the
 * layout gets more room at 0.8 and less at 2 — the same behavior as a browser
 * page zoom. Overlays stay inside the zoomed tree, so their CSS anchors keep
 * working.
 *
 * Sticky-header workaround: some pages (the `plugins` page is one) measure their
 * header with `getBoundingClientRect()` and write the results back as absolute
 * CSS positions and clip heights. Rects are reported in zoomed pixels while CSS
 * positions are scaled again by the zoom factor, so at any factor below 1 the
 * painted header box comes out shorter than its contents and `clip-path`
 * swallows the right-hand actions (the "add plugin" button). While a non-default
 * factor is active the plugin adds `data-page-zoom` on the root and a small
 * stylesheet that turns that measured mode back into a normal, non-sticky
 * header. The header then scrolls with the content instead of collapsing.
 *
 * High-zoom viewport corrections: root CSS zoom does not change what `vw`/`vh`
 * or `getBoundingClientRect()` report to the page's layout code. DSH 0.3's
 * right sidebar computes its width from the measured frame width, which is
 * already multiplied by the zoom factor. Its normal panel is wider than the
 * grid track it lives in and slides left over the conversation and sidebar;
 * fullscreen mode uses an unzoomed `100vw`, so it can extend past the window.
 * Top-level dialogs likewise size themselves from `100vh`: at 200% on a
 * 2560x1400 window DSH 0.3.0-rc.3's 800px settings panel renders 1600px tall
 * in a 1400px viewport, putting its title and close button above the screen.
 *
 * The stylesheet below only acts while `data-page-zoom` is present. The right
 * sidebar's docked panel is pinned to the width of its real grid track. Its
 * fullscreen form gets the zoom-corrected viewport width (minus the measured
 * Windows sidebar track). Top-level dialog panels are bounded by their fixed
 * overlay, whose percentage size is already in zoomed layout pixels. At 100%
 * the marker is absent, so every host rule is left exactly as DSH authored it.
 *
 * Binding profile: the same physical keys are declared for the Desktop shell and
 * for the browser runtime, so the commands also work when the interface is opened
 * on its loopback HTTP address. `web:linux` stays undeclared on purpose — the
 * shortcut service rejects primary+alt combinations in browsers on Linux, and a
 * declared default it refuses would abort registration.
 *
 * Storage: the factor is written to `localStorage`, which is scoped to the page
 * origin. Desktop serves the interface from the fixed `dsh-app://app` origin, so
 * that copy survives a restart. A browser reaches the same Host on a new random
 * loopback port every launch, where the origin — and with it `localStorage` —
 * changes; there the factor is mirrored into a cookie, because cookies ignore
 * the port, and read back from it on the next launch.
 *
 * Live readout: when the host provides its Client `slots` service, a compact
 * percentage sits as a non-interactive status row above Settings in the
 * sidebar foot (`sidebar.footer.action`). It is an external-store subscription
 * rather than a second source of truth: every shortcut change rerenders the
 * readout from the same factor that drives `zoom`, including 100%. The slot is
 * optional so the shortcuts still activate on older DSH builds without slots.
 * Windows hides the whole sidebar foot while its sidebar is collapsed, so a
 * second, CSS-gated copy lives in `shell.overlay` as a compact title-bar pill.
 * Only one is displayed: the overlay appears only with the collapsed Windows
 * sidebar, and otherwise stays display:none outside the accessibility tree.
 */
window.__ModuleLoader__.load({
  id: 'dsh-page-zoom',
  factory(require) {
    const React = require('react');
    const NAMESPACE = 'pageZoom';
    const STORAGE_KEY = 'dsh.pageZoom.v1';
    const COOKIE_NAME = 'dsh.pageZoom';
    const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
    const MIN = 0.7;
    const MAX = 2;
    const STEP = 0.1;
    const ZOOM_FACTOR = '--dsh-page-zoom-factor';
    // At 190%+ on a 2560px physical window the host's native 300px dock no
    // longer has room unless its end-reserve ceiling is relaxed. Keep this
    // opt-in by factor so narrower windows retain the host's overlay fallback.
    const PACKED_DOCK_MIN = 1.85;
    const DOCK_ATTR = 'data-page-zoom-dock';

    const round = (value) => Math.round(value * 100) / 100;
    const clamp = (value) => Math.min(MAX, Math.max(MIN, round(value)));

    const STYLE_ID = 'dsh-page-zoom-header-fix';
    /**
     * DSH >= 0.3 keeps its page header in measured mode: `.pageBar[data-natural]`
     * is sticky and clips `.pageHead` to `--plugin-header-paint-height`, while
     * every `[data-plugin-header-part]` is absolutely placed from rects measured
     * inside the zoomed tree. Those rects already carry the zoom factor and are
     * written back as CSS lengths, so at any factor but 1 they are applied twice
     * and the right-hand actions collapse into icon stubs.
     *
     * While a non-default factor is active the plugin therefore switches that one
     * bar back to normal flow: no sticky height, no paint clip, no part offsets,
     * and the measured variables are neutralised so a re-measure cannot reopen
     * the gap. Descendant selectors are used on purpose — 0.3 moved the bar into
     * `div[data-plugin-bar] > header.pageHead`, and a `> header` child selector
     * would silently stop matching on the next restructure.
     */
    const HEADER_FIX = `
      html[data-page-zoom] [data-natural]{
        position:static !important;
        height:auto !important;
        pointer-events:auto !important;
        --plugin-header-rest-height:auto !important;
        --plugin-header-paint-height:auto !important;
        --plugin-header-compact-height:auto !important;
        --plugin-header-travel:0px !important;
        --plugin-header-scroll-padding:0px !important;
      }
      html[data-page-zoom] [data-natural]::before,
      html[data-page-zoom] [data-natural]::after{content:none !important}
      html[data-page-zoom] [data-natural] header{
        position:static !important;
        height:auto !important;
        clip-path:none !important;
        padding-top:calc(var(--plugin-page-top-inset,28px) + var(--dsh-frame-top-clearance,0px)) !important;
      }
      html[data-page-zoom] [data-natural] header > :first-child{display:block !important}
      html[data-page-zoom] [data-natural] header > :has(> [data-plugin-header-part="title"]){display:block !important}
      html[data-page-zoom] [data-natural] header [data-plugin-header-part]{
        position:static !important;
        inset:auto !important;
        left:auto !important;
        top:auto !important;
        width:auto !important;
        max-width:none !important;
        translate:none !important;
        transform:none !important;
        clip-path:none !important;
      }

      /*
       * DSH 0.3.0-rc.3 right sidebar. A panel is only width-corrected while it
       * is open; scoping by data-sidebar-right-open also leaves the closed
       * slide-out exactly as the host manages it.
       */
      html[data-page-zoom] [data-sidebar-right-panel][data-sidebar-right-open]{
        width:100% !important;
      }
      html[data-page-zoom] [data-sidebar-right-panel="fullscreen"][data-sidebar-right-open]{
        width:calc(100vw / var(--dsh-page-zoom-factor, 1)) !important;
        max-width:none !important;
      }
      html[data-page-zoom][data-windows-titlebar] [data-sidebar-right-panel="fullscreen"][data-sidebar-right-open]{
        width:calc(100vw / var(--dsh-page-zoom-factor, 1) - var(--dsh-windows-sidebar-width, 0px)) !important;
      }

      /*
       * DSH 0.3.0-rc.3 also docks a Session panel ("环境") beside the
       * transcript. Its dock probe is meant to be 1px when the gutter has
       * room, but root CSS zoom can make the measured used width land just
       * below 1px (0.994px at 110%, 0.998px at 180%). ResizeObserver then
       * reports no room, so the pinned panel disappears while the composer
       * can still reserve room for it and look off-centre in the full frame.
       * Keep the host's positive/zero decision, scaling it clear of the 1px
       * threshold only when the native formula reports room.
       */
      html[data-page-zoom] [data-session-panel-probe]{
        width:max(
          0px,
          calc((var(--dsh-chat-aside-gutter, 0px) - 347px) * 1.05),
          calc(var(--dsh-session-panel-reserve-room, 0px) * 1.05)
        ) !important;
        max-width:1.05px !important;
      }

      /*
       * At 190-200% the native minimum gutter (680px content + 348px dock +
       * margins) is slightly wider than the remaining centre column on this
       * class of window, so the host switches the pinned panel off. On wide
       * windows keep the panel docked by allowing the host's own end-reserve
       * calculation to reserve the additional space. The attribute is set
       * only for the packed high-zoom range; narrower physical windows keep
       * the native adaptive fallback instead of overlapping the composer.
       */
      @media (min-width:2400px){
        html[data-page-zoom][data-page-zoom-dock="packed"] [data-conversation-content][data-content-phase="active"] [data-session-panel-probe]{
          width:1.05px !important;
          min-width:1.05px !important;
          max-width:1.05px !important;
        }
        html[data-page-zoom][data-page-zoom-dock="packed"] [data-conversation-content][data-content-phase="active"]{
          --dsh-chat-end-reserve-max:9999px !important;
        }
      }

      /*
       * Top-level dialog panels are centered in a fixed [role=presentation]
       * overlay. Percentages resolve against that overlay's already zoomed
       * layout box, unlike vh, which stays tied to the unzoomed window. This bounds
       * the settings panel without touching dialogs that are already smaller.
       */
      html[data-page-zoom] [role="presentation"] > [role="dialog"]{
        max-height:calc(100% - 2 * max(24px, var(--dsh-frame-overlay-top, 24px))) !important;
        max-width:calc(100% - 48px) !important;
      }

      /*
       * Live zoom readout contributed through the host's allocated
       * sidebar.footer.action seat. The wrapper stays transparent and
       * non-interactive; the percentage uses the active theme's aliases in both
       * light and dark themes. At 100% it stays a quiet outlined pill; while a
       * non-100% factor is applied the pill inverts onto brand-primary with the
       * theme's base background as ink, so the changed state is unmistakable in
       * both monochrome and coloured themes. The rail form fits the host's 36px
       * control box; the wide form lets its label truncate before the value.
       */
      .dsh-page-zoom-indicator{
        box-sizing:border-box;
        flex:1 1 auto;
        min-width:0;
        display:flex;
        align-items:center;
        gap:8px;
        height:34px;
        margin:4px 0;
        padding:0 8px;
        border-radius:10px;
        color:var(--dsw-alias-label-secondary);
        font-family:inherit;
        font-size:13px;
        line-height:18px;
        user-select:none;
        -webkit-user-select:none;
      }
      .dsh-page-zoom-indicator-glyph{
        flex:none;
        display:block;
        opacity:.8;
      }
      .dsh-page-zoom-indicator-label{
        flex:1 1 auto;
        min-width:0;
        overflow:hidden;
        text-overflow:ellipsis;
        white-space:nowrap;
      }
      .dsh-page-zoom-indicator-value{
        box-sizing:border-box;
        flex:none;
        min-width:46px;
        padding:1px 7px;
        border:1px solid var(--dsw-alias-border-l1);
        border-radius:999px;
        background:var(--dsw-alias-bg-layer-1);
        color:var(--dsw-alias-label-primary);
        font-size:12px;
        font-weight:600;
        line-height:18px;
        letter-spacing:.01em;
        text-align:center;
        font-variant-numeric:tabular-nums;
        font-feature-settings:"tnum";
      }
      html[data-page-zoom] .dsh-page-zoom-indicator{color:var(--dsw-alias-label-primary)}
      html[data-page-zoom] .dsh-page-zoom-indicator-value{
        border-color:var(--dsw-alias-brand-primary);
        background:var(--dsw-alias-brand-primary);
        color:var(--dsw-alias-bg-base);
      }
      .dsh-page-zoom-indicator[data-rail]{
        flex:none;
        justify-content:center;
        gap:0;
        width:36px;
        height:36px;
        margin:0;
        padding:0;
      }
      .dsh-page-zoom-indicator[data-rail] .dsh-page-zoom-indicator-value{
        min-width:0;
        padding:0;
        border:0;
        background:transparent;
        font-size:11px;
        line-height:16px;
        letter-spacing:0;
      }

      /*
       * Windows title-bar fallback. DSH 0.3 hides the entire sidebar foot in
       * its collapsed Windows layout, so the footer copy above would vanish.
       * This compact copy shares the same live store and is displayed only
       * while the frame reports the collapsed sidebar; it is click-through and
       * centred in the free title-bar band, clear of the leading menu controls
       * and the conversation's right-side controls below.
       */
      .dsh-page-zoom-indicator-overlay{
        display:none;
        position:absolute;
        z-index:30;
        top:5px;
        left:50%;
        width:auto;
        max-width:calc(100vw - 320px);
        height:30px;
        margin:0;
        padding:0 4px 0 10px;
        gap:7px;
        border:1px solid var(--dsw-alias-border-l1);
        border-radius:999px;
        background:var(--dsw-alias-bg-layer-1);
        pointer-events:none;
        transform:translateX(-50%);
      }
      html[data-windows-titlebar] [data-sidebar-collapsed="true"] .dsh-page-zoom-indicator-overlay{
        display:flex;
      }
      html[data-page-zoom] .dsh-page-zoom-indicator-overlay{
        border-color:var(--dsw-alias-brand-primary);
      }
      .dsh-page-zoom-indicator-overlay .dsh-page-zoom-indicator-value{
        min-width:42px;
        padding:0 7px;
        background:var(--dsw-alias-bg-layer-2);
      }
    `;

    function ensureHeaderFix() {
      if (document.getElementById(STYLE_ID) !== null) return;
      const style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = HEADER_FIX;
      document.head.append(style);
    }

    /**
     * Accept only a positive finite factor. A stored blank, junk or non-positive
     * value means "nothing saved": `Number('')` is `0`, which would otherwise be
     * clamped to 70% and shrink the interface on every start.
     */
    function parseFactor(raw) {
      if (raw === null || raw === undefined) return null;
      const text = String(raw).trim();
      if (text === '') return null;
      const parsed = Number(text);
      return Number.isFinite(parsed) && parsed > 0 ? clamp(parsed) : null;
    }

    function readStoredFactor() {
      try {
        return parseFactor(window.localStorage.getItem(STORAGE_KEY));
      } catch (_error) {
        /* Storage can be denied entirely; the cookie or the default still applies. */
        return null;
      }
    }

    function readCookieFactor() {
      try {
        const match = new RegExp(`(?:^|;\\s*)${COOKIE_NAME}=([^;]*)`).exec(document.cookie);
        return match === null ? null : parseFactor(decodeURIComponent(match[1]));
      } catch (_error) {
        return null;
      }
    }

    function writeCookieFactor(value) {
      try {
        document.cookie = `${COOKIE_NAME}=${encodeURIComponent(String(value))}`
          + `; path=/; max-age=${COOKIE_MAX_AGE}; SameSite=Lax`;
      } catch (_error) {
        /* A blocked cookie only costs the browser-surface persistence. */
      }
    }

    function readFactor() {
      return readStoredFactor() ?? readCookieFactor() ?? 1;
    }

    function writeFactor(value) {
      try {
        window.localStorage.setItem(STORAGE_KEY, String(value));
      } catch (_error) {
        /* A blocked storage write only costs persistence, never the zoom. */
      }
      // Custom-scheme Desktop pages have no cookie jar; only HTTP(S) has one.
      const protocol = window.location?.protocol;
      if (protocol === 'http:' || protocol === 'https:') writeCookieFactor(value);
    }

    function applyFactor(factor) {
      const root = document.documentElement;
      if (root === null) return;
      ensureHeaderFix();
      if (Math.abs(factor - 1) < 0.001) {
        root.style.removeProperty('zoom');
        root.style.removeProperty(ZOOM_FACTOR);
        root.removeAttribute(DOCK_ATTR);
        root.removeAttribute('data-page-zoom');
        return;
      }
      // `zoom` on the root already divides the layout viewport by the factor, so
      // the page still fills the window exactly; adding a width/height override
      // on top of that shrinks the whole UI into a corner.
      root.style.setProperty('zoom', String(factor));
      // Unitless on purpose: the viewport corrections above divide `vw` by
      // this number, and a unitless custom property is also readable by
      // getComputedStyle without px parsing.
      root.style.setProperty(ZOOM_FACTOR, String(factor));
      if (factor >= PACKED_DOCK_MIN) root.setAttribute(DOCK_ATTR, 'packed');
      else root.removeAttribute(DOCK_ATTR);
      root.setAttribute('data-page-zoom', '');
    }

    const defaultBinding = (code) => ({
      'desktop:windows': { code, modifiers: ['primary', 'alt'] },
      'desktop:macos': { code, modifiers: ['primary', 'alt'] },
      'desktop:linux': { code, modifiers: ['primary', 'alt'] },
      'web:windows': { code, modifiers: ['primary', 'alt'] },
      'web:macos': { code, modifiers: ['primary', 'alt'] },
    });

    return {
      inject: ['shortcuts', 'locale'],
      apply(ctx) {
        ctx.effect(
          () => ctx.locale.register(NAMESPACE, {
            zh: {
              increase: '放大界面',
              decrease: '缩小界面',
              reset: '重置界面缩放',
              indicatorLabel: '界面缩放',
              indicatorAria: '当前界面缩放：{value}',
              indicatorTip: '界面缩放 {value}。Ctrl+Alt+= 放大，Ctrl+Alt+- 缩小，Ctrl+Alt+0 恢复 100%。',
            },
            en: {
              increase: 'Zoom in interface',
              decrease: 'Zoom out interface',
              reset: 'Reset interface zoom',
              indicatorLabel: 'Page zoom',
              indicatorAria: 'Current page zoom: {value}',
              indicatorTip: 'Page zoom {value}. Ctrl+Alt+= zoom in, Ctrl+Alt+- zoom out, Ctrl+Alt+0 reset to 100%.',
            },
          }),
          'page-zoom: dictionary',
        );

        const t = ctx.locale.bind(NAMESPACE);
        let factor = readFactor();
        const factorListeners = new Set();
        const subscribeFactor = (listener) => {
          factorListeners.add(listener);
          return () => { factorListeners.delete(listener); };
        };
        const readLiveFactor = () => factor;

        function ZoomIndicator({ wide, t: translateSlot, variant }) {
          const liveFactor = React.useSyncExternalStore(subscribeFactor, readLiveFactor, readLiveFactor);
          const value = `${Math.round(liveFactor * 100)}%`;
          const localize = (key) => String(translateSlot(key, { value })).replaceAll('{value}', value);
          const wideForm = variant === 'titlebar' || wide;
          const parts = [];
          if (wideForm) {
            parts.push(React.createElement('svg', {
              key: 'glyph',
              className: 'dsh-page-zoom-indicator-glyph',
              viewBox: '0 0 16 16',
              width: 16,
              height: 16,
              fill: 'none',
              'aria-hidden': true,
            },
            React.createElement('circle', { cx: 6.75, cy: 6.75, r: 4.25, stroke: 'currentColor', strokeWidth: 1.35 }),
            React.createElement('path', {
              d: 'M10 10l3.25 3.25', stroke: 'currentColor', strokeWidth: 1.35, strokeLinecap: 'round',
            })));
            parts.push(React.createElement('span', {
              key: 'label',
              className: 'dsh-page-zoom-indicator-label',
              'aria-hidden': true,
            }, localize('indicatorLabel')));
          }
          parts.push(React.createElement('span', {
            key: 'value',
            className: 'dsh-page-zoom-indicator-value',
            'aria-hidden': true,
          }, value));
          return React.createElement('div', {
            className: `dsh-page-zoom-indicator${variant === 'titlebar' ? ' dsh-page-zoom-indicator-overlay' : ''}`,
            'data-page-zoom-indicator': value,
            'data-page-zoom-indicator-placement': variant ?? (wide ? 'sidebar' : 'rail'),
            'data-rail': wideForm ? undefined : '',
            role: 'status',
            'aria-live': 'polite',
            'aria-atomic': true,
            'aria-label': localize('indicatorAria'),
            title: localize('indicatorTip'),
          }, ...parts);
        }

        ctx.effect(() => {
          applyFactor(factor);
          return () => applyFactor(1);
        }, 'page-zoom: apply');
        ctx.effect(() => () => { factorListeners.clear(); }, 'page-zoom: indicator listeners');

        const setFactor = (value) => {
          const next = clamp(value);
          if (Math.abs(next - factor) < 0.001) return;
          factor = next;
          writeFactor(next);
          applyFactor(next);
          for (const listener of [...factorListeners]) listener();
        };

        // Slots are the supported additive UI seam in DSH 0.3. Keep this
        // optional: on a build without them, zoom and shortcuts still apply.
        if (typeof ctx.inject === 'function') {
          ctx.inject(['slots'], (scope) => {
            scope.slots.inject('sidebar.footer.action', () => scope.slots.register({
              name: 'sidebar.footer.action',
              id: 'page-zoom-indicator',
              locale: NAMESPACE,
            }, ZoomIndicator));
            scope.slots.inject('shell.overlay', () => scope.slots.register({
              name: 'shell.overlay',
              id: 'page-zoom-titlebar-indicator',
              locale: NAMESPACE,
              inject: () => ({ variant: 'titlebar' }),
            }, ZoomIndicator));
          });
        }

        const register = (id, labelKey, code, run) => ctx.shortcuts.register({
          id,
          label: () => t(labelKey),
          aliases: [],
          defaults: defaultBinding(code),
          regions: ['page', 'editable', 'terminal'],
          // The shortcut service only enforces regions and modals when it does not
          // grant the Desktop shell priority (runtime 'desktop' on Windows/macOS
          // skips both). In a browser every open dialog is checked, and a dialog
          // without `data-shortcut-modal` reports the id `other` — the first-run
          // notice, the add-plugin form, confirmation prompts. Listing the named
          // dialogs alone leaves zoom dead behind any of those, so `other` is
          // included on purpose.
          modals: ['settings', 'shortcuts', 'sidebar', 'other'],
          resolve: () => ({ status: 'handled', run }),
        });

        ctx.effect(
          () => register('pageZoom.increase', 'increase', 'Equal', () => setFactor(factor + STEP)),
          'page-zoom: zoom in command',
        );
        ctx.effect(
          () => register('pageZoom.decrease', 'decrease', 'Minus', () => setFactor(factor - STEP)),
          'page-zoom: zoom out command',
        );
        ctx.effect(
          () => register('pageZoom.reset', 'reset', 'Digit0', () => setFactor(1)),
          'page-zoom: reset command',
        );
      },
    };
  },
});
