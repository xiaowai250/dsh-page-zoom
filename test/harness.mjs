/**
 * Minimal browser-shaped stubs for exercising `client.js` outside a browser.
 *
 * The plugin only touches a handful of DOM/storage calls, so a focused stub keeps
 * the behaviour test dependency-free and lets the test run under plain Node.
 * Binding legality is NOT stubbed: the test imports the real
 * `@deepseek-ai/dsh-client-shortcuts` binding rules from the installed app.
 */

class FakeStyle {
  constructor() {
    this.properties = new Map();
  }

  setProperty(name, value) {
    this.properties.set(name, String(value));
  }

  removeProperty(name) {
    this.properties.delete(name);
  }

  getPropertyValue(name) {
    return this.properties.get(name) ?? '';
  }
}

class FakeElement {
  constructor(tagName) {
    this.tagName = tagName;
    this.id = '';
    this.textContent = '';
    this.style = new FakeStyle();
    this.attributes = new Map();
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }

  removeAttribute(name) {
    this.attributes.delete(name);
  }

  hasAttribute(name) {
    return this.attributes.has(name);
  }
}

/**
 * Build the `window`/`document` pair the client module expects.
 * @param options - `protocol` selects the page origin kind (HTTP has a cookie
 * jar, a custom Desktop scheme does not) and `cookies` seeds the jar.
 */
export function createDom(options = {}) {
  const head = {
    children: [],
    append(child) {
      this.children.push(child);
    },
  };
  const documentElement = new FakeElement('html');
  const cookieJar = new Map(Object.entries(options.cookies ?? {}));
  const document = {
    documentElement,
    head,
    createElement: (tagName) => new FakeElement(tagName),
    getElementById: (id) => head.children.find((child) => child.id === id) ?? null,
  };
  Object.defineProperty(document, 'cookie', {
    get: () => [...cookieJar].map(([name, value]) => `${name}=${value}`).join('; '),
    set: (raw) => {
      // Only `name=value` matters here; attributes are dropped like a real jar does for reads.
      const [pair] = String(raw).split(';');
      const at = pair.indexOf('=');
      if (at <= 0) return;
      cookieJar.set(pair.slice(0, at).trim(), pair.slice(at + 1).trim());
    },
  });
  const storage = new Map();
  const localStorage = {
    getItem: (key) => (storage.has(key) ? storage.get(key) : null),
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: (key) => storage.delete(key),
  };
  return {
    document, documentElement, head, localStorage, storage, cookieJar,
    location: { protocol: options.protocol ?? 'http:' },
  };
}

/** Module loader shim that captures the plugin factory. */
export function createModuleLoader() {
  const captured = { factory: undefined, id: undefined };
  const window = {
    __ModuleLoader__: {
      load: ({ id, factory }) => {
        captured.id = id;
        captured.factory = factory;
      },
    },
  };
  return { window, captured };
}

/**
 * Evaluate one `client.js` source against the stubs.
 * @param source - file contents of client.js.
 * @param dom - result of {@link createDom}.
 * @param loader - result of {@link createModuleLoader}.
 * @returns the plugin object (`{ inject, apply }`) with its test hooks attached.
 */
export function loadPlugin(source, dom, loader) {
  const window = Object.assign(loader.window, {
    localStorage: dom.localStorage,
    document: dom.document,
    location: dom.location,
  });
  const document = Object.assign(dom.document, { defaultView: window });
  const hooks = { rendering: null };
  // The plugin only needs React's element factory and the external-store hook
  // for its read-only sidebar readout. Keep a small hook recorder so Node tests
  // can invoke the real component and observe its subscription.
  const React = {
    createElement(type, props, ...children) {
      return { type, props: props ?? {}, children: children.flat(Infinity) };
    },
    useSyncExternalStore(subscribe, getSnapshot) {
      if (hooks.rendering === null) throw new Error('useSyncExternalStore called outside render');
      hooks.rendering.subscribe = subscribe;
      hooks.rendering.getSnapshot = getSnapshot;
      return getSnapshot();
    },
  };
  globalThis.window = window;
  globalThis.document = document;
  new Function('window', 'document', source)(window, document);
  if (typeof loader.captured.factory !== 'function') throw new Error('client.js did not register a factory');
  loader.React = React;
  loader.hooks = hooks;
  const plugin = loader.captured.factory((id) => {
    if (id === 'react') return React;
    throw new Error(`client.js requested an unexpected module: ${id}`);
  });
  plugin.hooks = hooks;
  return plugin;
}

/** Invoke a slot component with the recorder installed by {@link loadPlugin}. */
export function renderComponent(Component, props, hooks) {
  hooks.rendering = { subscribe: undefined, getSnapshot: undefined };
  try {
    return {
      tree: Component(props),
      subscribe: hooks.rendering.subscribe,
      getSnapshot: hooks.rendering.getSnapshot,
    };
  } finally {
    hooks.rendering = null;
  }
}

/**
 * Cordis-shaped context stub: records registrations and runs effects eagerly.
 * @returns the context plus collected shortcut commands, locale dictionaries and slots.
 */
export function createContext(options = {}) {
  const commands = new Map();
  const disposers = [];
  const dictionaries = [];
  const slots = [];
  const locale = {
    register(namespace, locales) {
      dictionaries.push({ namespace, locales });
      return () => {};
    },
    bind: (namespace) => (key, params = {}) => {
      const entry = dictionaries.find((row) => row.namespace === namespace);
      const dict = entry?.locales.zh ?? entry?.locales.en ?? {};
      return String(dict[key] ?? key).replace(/\{(\w+)\}/gu, (match, name) =>
        Object.hasOwn(params, name) ? String(params[name]) : match);
    },
  };
  const shortcuts = {
    register(command) {
      if (commands.has(command.id)) throw new Error(`Duplicate shortcut command: ${command.id}`);
      commands.set(command.id, command);
      const dispose = () => commands.delete(command.id);
      disposers.push(dispose);
      return dispose;
    },
  };
  const slotService = {
    inject(_name, callback) {
      const dispose = callback();
      if (typeof dispose === 'function') disposers.push(dispose);
      return dispose;
    },
    register(options, component) {
      const entry = { options, component };
      slots.push(entry);
      const dispose = () => {
        const at = slots.indexOf(entry);
        if (at !== -1) slots.splice(at, 1);
      };
      disposers.push(dispose);
      return dispose;
    },
  };
  const runtime = { locale, shortcuts, slots: slotService };
  const ctx = {
    locale,
    shortcuts,
    ...(options.slots === false ? {} : { slots: slotService }),
    inject(names, callback) {
      if (options.slots === false || !names.includes('slots')) return undefined;
      return callback(runtime);
    },
    effect(factory) {
      const dispose = factory();
      if (typeof dispose === 'function') disposers.push(dispose);
      return dispose;
    },
    dispose() {
      while (disposers.length > 0) disposers.pop()();
    },
  };
  return { ctx, commands, dictionaries, slots };
}

/** Invoke a registered command the way the real registry does after a keypress. */
export function fire(commands, id) {
  const command = commands.get(id);
  if (command === undefined) throw new Error(`command not registered: ${id}`);
  const resolution = command.resolve({ region: 'page', modal: null, target: null });
  if (resolution.status !== 'handled') throw new Error(`${id} resolved ${resolution.status}`);
  resolution.run();
}
