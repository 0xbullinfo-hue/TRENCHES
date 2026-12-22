export function createMemoryStorage() {
  const store = new Map();
  return {
    get length() {
      return store.size;
    },
    key(index) {
      const keys = Array.from(store.keys());
      return index >= 0 && index < keys.length ? keys[index] : null;
    },
    getItem(key) {
      const k = String(key);
      return store.has(k) ? store.get(k) : null;
    },
    setItem(key, value) {
      store.set(String(key), String(value));
    },
    removeItem(key) {
      store.delete(String(key));
    },
    clear() {
      store.clear();
    },
    keys() {
      return Array.from(store.keys());
    },
  };
}

export function installBrowserShims(dom, initialUrl = 'http://localhost:3008/dashboard') {
  const localStorage = createMemoryStorage();
  const sessionStorage = createMemoryStorage();

  const updateUrl = (nextUrl) => {
    const u = new URL(nextUrl, 'http://localhost:3008');
    dom.window.location.href = u.toString();
    dom.window.location.pathname = u.pathname;
    dom.window.location.search = u.search;
    dom.window.location.hostname = u.hostname;
  };

  dom.window.localStorage = localStorage;
  dom.window.sessionStorage = sessionStorage;
  globalThis.localStorage = localStorage;
  globalThis.sessionStorage = sessionStorage;

  dom.window.scrollTo = () => undefined;
  globalThis.scrollTo = () => undefined;
  dom.window.history = {
    state: null,
    pushState(state, _title, url) {
      this.state = state;
      if (url) updateUrl(url);
    },
    replaceState(state, _title, url) {
      this.state = state;
      if (url) updateUrl(url);
    },
  };
  globalThis.history = dom.window.history;
  updateUrl(initialUrl);

  const listeners = new Map();
  dom.window.addEventListener = (type, fn) => {
    const arr = listeners.get(type) || [];
    arr.push(fn);
    listeners.set(type, arr);
  };
  dom.window.removeEventListener = (type, fn) => {
    const arr = listeners.get(type) || [];
    listeners.set(
      type,
      arr.filter((item) => item !== fn)
    );
  };
  dom.window.dispatchEvent = (evt) => {
    const arr = listeners.get(evt?.type) || [];
    for (const fn of [...arr]) fn(evt);
  };

  if (!dom.window.Element.prototype.scrollIntoView) {
    dom.window.Element.prototype.scrollIntoView = () => undefined;
  }

  return { localStorage, sessionStorage, updateUrl };
}
