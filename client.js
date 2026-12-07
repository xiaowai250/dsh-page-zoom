/**
 * Page zoom for the DeepSeek Harness web interface.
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
 */
window.__ModuleLoader__.load({
  id: 'dsh-page-zoom',
  factory(require) {
    const NAMESPACE = 'pageZoom';
    const STORAGE_KEY = 'dsh.pageZoom.v1';
    const MIN = 0.7;
    const MAX = 1.5;
    const STEP = 0.1;

    const round = (value) => Math.round(value * 100) / 100;
    const clamp = (value) => Math.min(MAX, Math.max(MIN, round(value)));

    const STYLE_ID = 'dsh-page-zoom-header-fix';
    const HEADER_FIX = `
      html[data-page-zoom] [data-natural]{position:static !important;height:auto !important}
      html[data-page-zoom] [data-natural]::before,
      html[data-page-zoom] [data-natural]::after{content:none !important}
      html[data-page-zoom] [data-natural] > header{height:auto !important;clip-path:none !important;padding-top:var(--plugin-page-top-inset,28px) !important}
      html[data-page-zoom] [data-natural] > header > :has(> [data-plugin-header-part="title"]){display:block !important}
      html[data-page-zoom] [data-natural] > header > :first-child{display:block !important}
      html[data-page-zoom] [data-natural] > header [data-plugin-header-part]{position:static !important;left:auto !important;top:auto !important;width:auto !important;translate:none !important;clip-path:none !important}
    `;

    function ensureHeaderFix() {
      if (document.getElementById(STYLE_ID) !== null) return;
      const style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = HEADER_FIX;
      document.head.append(style);
    }

    function readFactor() {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (raw === null) return 1;
        const parsed = Number(raw);
        return Number.isFinite(parsed) ? clamp(parsed) : 1;
      } catch (_error) {
        return 1;
      }
    }

    function writeFactor(value) {
      try {
        window.localStorage.setItem(STORAGE_KEY, String(value));
      } catch (_error) {
        /* A blocked storage write only costs persistence, never the zoom. */
      }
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
          regions: ['page', 'editable'],
          modals: ['settings', 'shortcuts', 'sidebar'],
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
