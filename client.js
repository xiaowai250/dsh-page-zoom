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
 * Live readout: when the host provides its Client `slots` service, the current
 * percentage is the only visible content of one small, read-only badge. With
 * the Windows sidebar expanded it sits at the right edge inside the sidebar's
 * bottom "More" account row; its right/bottom CSS values are measured from that
 * button so update controls or a signed-in account row never overlap it. With
 * the sidebar collapsed it reuses the same element after the upper-left App /
 * Edit menu. It is a single `shell.overlay` registration for the whole frame,
 * never a second copy, so it remains visible on blank and active sessions and
 * through changes without duplicating.
 * React subscribes to the same factor that drives `zoom`; the slot is optional
 * so shortcuts still activate on older DSH builds without slots.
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
    const MORE_RIGHT = '--dsh-page-zoom-more-right';
    const MORE_BOTTOM = '--dsh-page-zoom-more-bottom';
    const MORE_INSET = 12;
    const READOUT_HEIGHT = 24;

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
       * One quiet percentage badge in the frame-wide overlay layer. With the
       * Windows sidebar expanded it overlays the trailing end of the bottom
       * More/account row, pointer-transparent so the row still clicks normally.
       * The runtime measures that button and supplies the right/bottom distances
       * through custom properties; the CSS fallbacks express the normal 280px
       * sidebar (8px inset + 12px visual inset, 10px bottom gutter + 12px half
       * of the 32px row height minus 12px half of this 24px badge). If the row
       * grows update/connection controls or the account is signed in, the button
       * width or height changes and the measured variables keep the badge inside
       * it, right-aligned and vertically centred.
       *
       * When the sidebar is collapsed, the same element moves to the title-bar
       * strip just after the App / Edit menu: the host inserts a 28px New
       * Session control and pushes the menu right edge to x=182, so the badge
       * starts at x=192 on the same y=6..34 line. The percentage is its entire
       * visible content: no icon, caption, second copy or accent-filled pill.
       * Leaving 100% only strengthens the label and hairline border. Other
       * platforms do not share this Windows geometry, so it stays hidden there.
       */
      .dsh-page-zoom-readout{
        display:none;
        position:absolute;
        z-index:30;
        top:8px;
        left:192px;
        box-sizing:border-box;
        flex:none;
        align-items:center;
        justify-content:center;
        min-width:44px;
        height:24px;
        padding:0 7px;
        border:1px solid var(--dsw-alias-border-l1);
        border-radius:8px;
        background:var(--dsw-alias-bg-layer-1);
        color:var(--dsw-alias-label-secondary);
        font-family:inherit;
        font-size:12px;
        font-weight:500;
        line-height:18px;
        letter-spacing:.02em;
        font-variant-numeric:tabular-nums;
        font-feature-settings:"tnum";
        white-space:nowrap;
        user-select:none;
        -webkit-user-select:none;
        pointer-events:none;
      }
      html[data-windows-titlebar] .dsh-page-zoom-readout{
        display:inline-flex;
      }
      html[data-windows-titlebar]:not(:has([data-sidebar-collapsed="true"])) .dsh-page-zoom-readout{
        top:auto;
        left:auto;
        right:var(--dsh-page-zoom-more-right, calc(100% - var(--dsh-windows-sidebar-width, 280px) + 20px));
        bottom:var(--dsh-page-zoom-more-bottom, 14px);
      }
      html[data-page-zoom] .dsh-page-zoom-readout{
        border-color:var(--dsw-alias-border-l2);
        color:var(--dsw-alias-label-primary);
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
              indicatorAria: '当前界面缩放：{value}',
              indicatorTip: '界面缩放 {value}。Ctrl+Alt+= 放大，Ctrl+Alt+- 缩小，Ctrl+Alt+0 恢复 100%。',
            },
            en: {
              increase: 'Zoom in interface',
              decrease: 'Zoom out interface',
              reset: 'Reset interface zoom',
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

        function ZoomReadout({ t: translateSlot }) {
          const liveFactor = React.useSyncExternalStore(subscribeFactor, readLiveFactor, readLiveFactor);
          const value = `${Math.round(liveFactor * 100)}%`;
          const localize = (key) => String(translateSlot(key, { value })).replaceAll('{value}', value);
          return React.createElement('span', {
            className: 'dsh-page-zoom-readout',
            'data-page-zoom-indicator': value,
            role: 'status',
            'aria-live': 'polite',
            'aria-atomic': true,
            'aria-label': localize('indicatorAria'),
            title: localize('indicatorTip'),
          }, value);
        }

        let measureMore = () => {};
        ctx.effect(() => {
          applyFactor(factor);
          return () => applyFactor(1);
        }, 'page-zoom: apply');
        ctx.effect(() => {
          // The optional More-row anchor needs the real host button rectangle:
          // its width shrinks when update/connection controls appear and its
          // height grows for a signed-in account. The CSS fallbacks still work
          // when this seam is absent, and older hosts without slots skip it.
          if (typeof document.querySelector !== 'function'
            || typeof window.addEventListener !== 'function'
            || typeof ResizeObserver !== 'function'
            || typeof MutationObserver !== 'function') return;
          const root = document.documentElement;
          if (root === null) return;
          let button = null;
          let frame = 0;
          const resizeObserver = new ResizeObserver(() => schedule());
          const clear = () => {
            root.style.removeProperty(MORE_RIGHT);
            root.style.removeProperty(MORE_BOTTOM);
          };
          const requestFrame = typeof window.requestAnimationFrame === 'function'
            ? window.requestAnimationFrame.bind(window)
            : (callback) => setTimeout(callback, 16);
          const cancelFrame = typeof window.cancelAnimationFrame === 'function'
            ? window.cancelAnimationFrame.bind(window)
            : clearTimeout;
          const measure = () => {
            if (!root.hasAttribute('data-windows-titlebar')) {
              clear();
              return;
            }
            const candidate = document.querySelector('button[data-signed-out]');
            const layer = document.querySelector('[data-shell-overlay]');
            if (candidate === null || layer === null) {
              clear();
              return;
            }
            if (candidate !== button) {
              resizeObserver.disconnect();
              button = candidate;
              resizeObserver.observe(button);
            }
            const rect = button.getBoundingClientRect();
            const area = layer.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0 || area.width <= 0 || area.height <= 0) return;
            const scale = Number.parseFloat(getComputedStyle(root).zoom) || 1;
            const right = (area.right - rect.right) / scale + MORE_INSET;
            const bottom = (area.bottom - (rect.top + rect.bottom) / 2) / scale - READOUT_HEIGHT / 2;
            if (!Number.isFinite(right) || !Number.isFinite(bottom) || right < 0 || bottom < 0) return;
            root.style.setProperty(MORE_RIGHT, `${right.toFixed(2)}px`);
            root.style.setProperty(MORE_BOTTOM, `${bottom.toFixed(2)}px`);
          };
          const schedule = () => {
            if (frame !== 0) return;
            frame = requestFrame(() => {
              frame = 0;
              measure();
            });
          };
          measureMore = measure;
          const mutationObserver = new MutationObserver(schedule);
          mutationObserver.observe(root, { childList: true, subtree: true });
          window.addEventListener('resize', schedule);
          measure();
          return () => {
            measureMore = () => {};
            mutationObserver.disconnect();
            resizeObserver.disconnect();
            window.removeEventListener('resize', schedule);
            if (frame !== 0) {
              cancelFrame(frame);
              frame = 0;
            }
            clear();
          };
        }, 'page-zoom: sidebar readout anchor');
        ctx.effect(() => () => { factorListeners.clear(); }, 'page-zoom: indicator listeners');

        const setFactor = (value) => {
          const next = clamp(value);
          if (Math.abs(next - factor) < 0.001) return;
          factor = next;
          writeFactor(next);
          applyFactor(next);
          measureMore();
          for (const listener of [...factorListeners]) listener();
        };

        // Slots are the supported additive UI seam in DSH 0.3. Keep this
        // optional: on a build without them, zoom and shortcuts still apply.
        if (typeof ctx.inject === 'function') {
          ctx.inject(['slots'], (scope) => {
            scope.slots.inject('shell.overlay', () => scope.slots.register({
              name: 'shell.overlay',
              id: 'page-zoom-readout',
              order: 100,
              locale: NAMESPACE,
            }, ZoomReadout));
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
