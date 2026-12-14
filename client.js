/**
 * Page zoom for the DeepSeek Harness interface.
 *
 * Applies Chromium's CSS `zoom` to the document root. Root zoom divides the
 * layout viewport by the factor, so the page keeps filling the window while the
 * layout gets more room at 0.8 and less at 1.25 — the same behavior as a browser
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
 */
window.__ModuleLoader__.load({
  id: 'dsh-page-zoom',
  factory(require) {
    const NAMESPACE = 'pageZoom';
    const STORAGE_KEY = 'dsh.pageZoom.v1';
    const COOKIE_NAME = 'dsh.pageZoom';
    const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
    const MIN = 0.7;
    const MAX = 1.5;
    const STEP = 0.1;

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
        root.removeAttribute('data-page-zoom');
        return;
      }
      // `zoom` on the root already divides the layout viewport by the factor, so
      // the page still fills the window exactly; adding a width/height override
      // on top of that shrinks the whole UI into a corner.
      root.style.setProperty('zoom', String(factor));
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
            },
            en: {
              increase: 'Zoom in interface',
              decrease: 'Zoom out interface',
              reset: 'Reset interface zoom',
            },
          }),
          'page-zoom: dictionary',
        );

        const t = ctx.locale.bind(NAMESPACE);
        let factor = readFactor();

        ctx.effect(() => {
          applyFactor(factor);
          return () => applyFactor(1);
        }, 'page-zoom: apply');

        const setFactor = (value) => {
          const next = clamp(value);
          if (Math.abs(next - factor) < 0.001) return;
          factor = next;
          writeFactor(next);
          applyFactor(next);
        };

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
