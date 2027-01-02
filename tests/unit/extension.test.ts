/* eslint-disable @typescript-eslint/no-explicit-any */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const extensionDir = path.join(root, "extension");
const readExt = (file: string) => readFileSync(path.join(extensionDir, file), "utf8");
const SITE = "https://save.example.ts.net";
const SENTINEL = "linknest_session=secret-cookie";

type Listener = (...args: any[]) => any;

function createMockChrome() {
  const listeners = {
    installed: [] as Listener[],
    startup: [] as Listener[],
    command: [] as Listener[],
    menuClick: [] as Listener[],
    notificationClick: [] as Listener[],
  };
  const state = {
    storage: {} as Record<string, any>,
    permission: false,
    nextPermissionGrant: true,
    permissionRequests: [] as any[],
    permissionRemovals: [] as any[],
    permissionChecks: [] as any[],
    tabCreates: [] as any[],
    notificationsCreated: [] as Array<{ id: string; title?: string; message?: string; iconUrl?: string; type?: string }>,
    notificationsCleared: [] as string[],
    menusRemovedAll: 0,
    menusCreated: [] as any[],
    badgeTexts: [] as string[],
    badgeColors: [] as string[],
    badgeTitles: [] as string[],
    openOptionsCalls: 0,
    activeTab: { url: "https://example.com/article", title: "Example article" } as
      | { url?: string; title?: string }
      | null,
  };

  const chrome = {
    runtime: {
      id: "savelink-test-extension",
      lastError: undefined as { message?: string } | undefined,
      getURL: (relative: string) => "chrome-extension://savelink-test/" + relative,
      openOptionsPage: (cb?: () => void) => {
        state.openOptionsCalls += 1;
        if (cb) cb();
      },
      onInstalled: { addListener: (fn: Listener) => listeners.installed.push(fn) },
      onStartup: { addListener: (fn: Listener) => listeners.startup.push(fn) },
    },
    storage: {
      local: {
        get: (keys: string | string[] | null, cb: (value: Record<string, any>) => void) => {
          const wanted =
            keys == null ? Object.keys(state.storage) : Array.isArray(keys) ? keys : [keys];
          const out: Record<string, any> = {};
          for (const key of wanted) if (key in state.storage) out[key] = state.storage[key];
          cb(out);
        },
        set: (items: Record<string, any>, cb?: () => void) => {
          Object.assign(state.storage, items);
          if (cb) cb();
        },
        remove: (keys: string | string[], cb?: () => void) => {
          for (const key of Array.isArray(keys) ? keys : [keys]) delete state.storage[key];
          if (cb) cb();
        },
      },
    },
    permissions: {
      contains: (request: any, cb: (result: boolean) => void) => {
        state.permissionChecks.push(request);
        cb(Boolean(state.permission));
      },
      request: (request: any, cb: (result: boolean) => void) => {
        state.permissionRequests.push(request);
        const granted = state.nextPermissionGrant;
        if (granted) state.permission = true;
        cb(granted);
      },
      remove: (request: any, cb: (result: boolean) => void) => {
        state.permissionRemovals.push(request);
        state.permission = false;
        cb(true);
      },
    },
    tabs: {
      query: (_query: any, cb: (tabs: any[]) => void) => {
        cb(state.activeTab ? [state.activeTab] : []);
      },
      create: (props: any, cb?: (tab: any) => void) => {
        state.tabCreates.push(props);
        if (cb) cb({ id: state.tabCreates.length });
      },
    },
    action: {
      setBadgeText: (details: { text: string }, cb?: () => void) => {
        state.badgeTexts.push(details.text);
        if (cb) cb();
      },
      setBadgeBackgroundColor: (details: { color: string }, cb?: () => void) => {
        state.badgeColors.push(details.color);
        if (cb) cb();
      },
      setTitle: (details: { title: string }, cb?: () => void) => {
        state.badgeTitles.push(details.title);
        if (cb) cb();
      },
    },
    notifications: {
      create: (id: string, options: any, cb?: (id: string) => void) => {
        state.notificationsCreated.push({ id, ...options });
        if (cb) cb(id);
      },
      clear: (id: string, cb?: (wasCleared: boolean) => void) => {
        state.notificationsCleared.push(id);
        if (cb) cb(true);
      },
      onClicked: { addListener: (fn: Listener) => listeners.notificationClick.push(fn) },
    },
    contextMenus: {
      removeAll: (cb?: () => void) => {
        state.menusRemovedAll += 1;
        if (cb) cb();
      },
      create: (options: any, cb?: () => void) => {
        state.menusCreated.push(options);
        if (cb) cb();
      },
      onClicked: { addListener: (fn: Listener) => listeners.menuClick.push(fn) },
    },
    commands: {
      getAll: (cb: (commands: any[]) => void) =>
        cb([{ name: "save-current-page", shortcut: "Ctrl+Shift+S" }]),
      onCommand: { addListener: (fn: Listener) => listeners.command.push(fn) },
    },
  };

  return { chrome, state, listeners };
}

type MockChrome = ReturnType<typeof createMockChrome>["chrome"];

function loadSandbox(extra: Record<string, unknown> = {}) {
  const sandbox: Record<string, any> = {
    console: { warn: () => {}, log: () => {} },
    URL,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    ...extra,
  };
  vm.createContext(sandbox);
  for (const file of ["shared.js", "api.js"]) {
    vm.runInContext(readExt(file), sandbox, { filename: file });
  }
  return sandbox;
}

function loadExtension(extra: Record<string, unknown> = {}) {
  const sandbox = loadSandbox(extra);
  const ext = sandbox.SaveLinkExt;
  return { sandbox, ext, shared: ext.shared, api: ext.api };
}

function loadBackground(chrome: MockChrome, deps: Record<string, unknown> = {}) {
  const { sandbox, ext, shared, api } = loadExtension({ __SAVELINK_TEST__: true });
  vm.runInContext(readExt("background.js"), sandbox, { filename: "background.js" });
  const background = ext.createBackground(chrome, {
    console: { warn: () => {} },
    ...deps,
  });
  return { ext, shared, api, background };
}

function jsonResponse(data: unknown, status = 200, parsed = true) {
  return {
    ok: status >= 200 && status < 300,
    status,
    data,
    parsed,
    url: "",
    json: async () => data,
  };
}

function createTimers() {
  let nextId = 1;
  const pending = new Map<number, { fn: () => void; ms: number }>();
  return {
    pending,
    setTimeout: (fn: () => void, ms: number) => {
      const id = nextId++;
      pending.set(id, { fn, ms });
      return id;
    },
    clearTimeout: (id: number) => {
      pending.delete(id);
    },
    flush: () => {
      const entries = [...pending.values()];
      pending.clear();
      for (const entry of entries) entry.fn();
    },
  };
}

const flushMicrotasks = () => new Promise<void>((resolve) => setImmediate(resolve));

describe("SaveLink Saver shared helpers", () => {
  const { shared: S, api: A } = loadExtension();

  it("normalizes site URLs: https anywhere, http only for localhost", () => {
    expect(S.normalizeSiteUrl(SITE)).toEqual({ ok: true, origin: SITE });
    expect(S.normalizeSiteUrl(SITE.replace("https://", ""))).toEqual({ ok: true, origin: SITE });
    expect(S.normalizeSiteUrl(SITE + "/some/path?x=1#top")).toEqual({
      ok: true,
      origin: SITE,
    });
    expect(S.normalizeSiteUrl("http://localhost:8000")).toEqual({
      ok: true,
      origin: "http://localhost:8000",
    });
    expect(S.normalizeSiteUrl("http://127.0.0.1:8000/")).toEqual({
      ok: true,
      origin: "http://127.0.0.1:8000",
    });
    expect(S.normalizeSiteUrl("http://192.168.1.20:8000")).toMatchObject({ ok: false });
    expect(S.normalizeSiteUrl("http://savelink.example.com")).toMatchObject({ ok: false });
    expect(S.normalizeSiteUrl("ftp://localhost")).toMatchObject({ ok: false });
    expect(S.normalizeSiteUrl("https://user:pass@savelink.example.com")).toMatchObject({
      ok: false,
    });
    expect(S.normalizeSiteUrl("")).toMatchObject({ ok: false });
    expect(S.normalizeSiteUrl(null)).toMatchObject({ ok: false });
    expect(S.normalizeSiteUrl("http://[::1]:8000")).toMatchObject({ ok: false });
  });

  it("builds one-origin permission patterns and API URLs", () => {
    expect(S.permissionPatternFor(SITE)).toBe(SITE + "/*");
    expect(S.permissionPatternFor(SITE + "/")).toBe(SITE + "/*");
    // Chrome/Edge keep non-default ports in match patterns.
    expect(S.permissionPatternFor("http://localhost:8000")).toBe("http://localhost:8000/*");
    expect(S.permissionPatternFor("http://127.0.0.1:8000/")).toBe("http://127.0.0.1:8000/*");
    expect(S.permissionPatternFor("https://savelink.example.com:8443")).toBe(
      "https://savelink.example.com:8443/*",
    );
    // Firefox does not match host permissions that include a port, so ports are dropped.
    expect(S.permissionPatternFor("http://localhost:8000", { omitPort: true })).toBe(
      "http://localhost/*",
    );
    expect(
      S.permissionPatternFor("https://savelink.example.com:8443", { omitPort: true }),
    ).toBe("https://savelink.example.com/*");
    const firefox = loadExtension({
      navigator: { userAgent: "Mozilla/5.0 (Windows NT 10.0; rv:140.0) Gecko/20100101 Firefox/140.0" },
    });
    expect(firefox.shared.permissionPatternFor("http://127.0.0.1:8000/")).toBe(
      "http://127.0.0.1/*",
    );
    const chrome = loadExtension({
      navigator: {
        userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/161.0.0.0 Safari/537.36",
      },
    });
    expect(chrome.shared.permissionPatternFor("http://localhost:8000")).toBe(
      "http://localhost:8000/*",
    );
    expect(S.apiUrl(SITE, "/api/items")).toBe(SITE + "/api/items");
    expect(S.apiUrl(SITE + "/", "api/groups")).toBe(SITE + "/api/groups");
    expect(S.apiUrl("http://localhost:8000", "/api/me")).toBe("http://localhost:8000/api/me");
  });

  it("rejects browser-internal and store pages", () => {
    expect(S.validateSavableUrl("https://example.com/article?q=1")).toEqual({
      ok: true,
      url: "https://example.com/article?q=1",
    });
    expect(S.validateSavableUrl("http://localhost:8000/app")).toMatchObject({ ok: true });
    for (const bad of [
      "chrome://settings",
      "chrome://extensions",
      "edge://settings",
      "about:config",
      "file:///C:/secret.txt",
      "javascript:alert(1)",
      "ftp://example.com/file",
      "",
    ]) {
      expect(S.validateSavableUrl(bad)).toMatchObject({ ok: false });
    }
    expect(S.validateSavableUrl("https://chromewebstore.google.com/detail/abc")).toMatchObject({
      ok: false,
    });
    expect(S.validateSavableUrl("https://chrome.google.com/webstore/category")).toMatchObject({
      ok: false,
    });
    expect(S.validateSavableUrl("https://addons.mozilla.org/firefox/addon/x")).toMatchObject({
      ok: false,
    });
    expect(S.validateSavableUrl("https://microsoftedge.microsoft.com/addons/detail/x")).toMatchObject(
      { ok: false },
    );
    // Store pages and other hosts: only the store paths are blocked.
    expect(S.validateSavableUrl("https://addons.mozilla.org/firefox/")).toMatchObject({ ok: false });
    expect(S.validateSavableUrl("https://microsoftedge.microsoft.com/other")).toMatchObject({
      ok: true,
    });
  });

  it("parses tags from text and arrays with normalization limits", () => {
    expect(S.parseTags("study, #Focus; study\nfocus, tips")).toEqual(["study", "Focus", "tips"]);
    expect(S.parseTags("study focus, two words")).toEqual(["study focus", "two words"]);
    expect(S.parseTags(["#one", " one ", "two"])).toEqual(["one", "two"]);
    expect(S.parseTags("")).toEqual([]);
    expect(S.parseTags(null)).toEqual([]);
    expect(S.parseTags("x".repeat(60))).toEqual(["x".repeat(40)]);
    const many = Array.from({ length: 20 }, (_, index) => `tag${index}`);
    expect(S.parseTags(many.join(","))).toHaveLength(12);
  });

  it("builds the POST /api/items payload", () => {
    const built = S.buildSavePayload({
      url: " https://example.com/a ",
      title: "  A useful article  ",
      tags: "read, later, read",
      note: "  Check section 3  ",
      groupId: "group-uuid",
    });
    expect(built).toEqual({
      ok: true,
      payload: {
        url: "https://example.com/a",
        title: "A useful article",
        tags: ["read", "later"],
        note: "Check section 3",
        groupId: "group-uuid",
      },
    });

    expect(S.buildSavePayload({ url: "https://example.com/b" })).toEqual({
      ok: true,
      payload: { url: "https://example.com/b", groupId: null },
    });
    expect(S.buildSavePayload({ url: "https://example.com/c", groupId: "   " })).toEqual({
      ok: true,
      payload: { url: "https://example.com/c", groupId: null },
    });
    const long = S.buildSavePayload({
      url: "https://example.com/long",
      title: "T".repeat(500),
      note: "N".repeat(5000),
    });
    expect(long.ok).toBe(true);
    expect(long.payload.title).toHaveLength(200);
    expect(long.payload.note).toHaveLength(2000);
    expect(S.buildSavePayload({ url: "chrome://settings" })).toMatchObject({ ok: false });
  });

  it("interprets /api/items responses", () => {
    const item = { id: "item-1", title: "Saved article" };
    expect(S.interpretSaveResponse(jsonResponse({ item, alreadyExists: false }, 201))).toEqual({
      ok: true,
      alreadyExists: false,
      item,
    });
    expect(S.interpretSaveResponse(jsonResponse({ item, alreadyExists: true }, 200))).toEqual({
      ok: true,
      alreadyExists: true,
      item,
    });
    expect(S.interpretSaveResponse(jsonResponse({ error: "Sign in first" }, 401))).toEqual({
      ok: false,
      kind: "auth",
      error: "Sign in first",
    });
    expect(S.interpretSaveResponse(jsonResponse({ error: "nope" }, 401))).toMatchObject({
      ok: false,
      kind: "auth",
    });
    expect(S.interpretSaveResponse(jsonResponse({}, 404))).toMatchObject({
      ok: false,
      kind: "wrong-site",
    });
    expect(S.interpretSaveResponse(jsonResponse({ error: "URL is invalid." }, 400))).toEqual({
      ok: false,
      kind: "error",
      error: "URL is invalid.",
    });
    expect(S.interpretSaveResponse(jsonResponse({ error: "   " }, 500))).toEqual({
      ok: false,
      kind: "error",
      error: "Couldn't save that link. Please try again.",
    });
    expect(S.interpretSaveResponse(jsonResponse({ alreadyExists: true }, 200))).toMatchObject({
      ok: false,
      kind: "error",
    });
    expect(S.interpretSaveResponse(null)).toMatchObject({ ok: false, kind: "error" });
  });

  it("interprets /api/me and /api/groups responses", () => {
    const user = { id: "user-1", name: "Aung Myat", username: "aung", email: "aung@example.com" };
    expect(S.interpretMeResponse(jsonResponse({ user }))).toEqual({ connected: true, user });
    expect(S.interpretMeResponse(jsonResponse({ error: "Sign in" }, 401))).toEqual({
      connected: false,
      reason: "signed-out",
    });
    expect(S.interpretMeResponse(jsonResponse({}, 404))).toMatchObject({
      connected: false,
      reason: "wrong-site",
    });
    expect(S.interpretMeResponse(jsonResponse({}, 200))).toMatchObject({
      connected: false,
      reason: "wrong-site",
    });
    expect(S.interpretMeResponse(jsonResponse({ user: { name: "no id" } }, 200))).toMatchObject({
      connected: false,
      reason: "wrong-site",
    });
    expect(S.interpretMeResponse(jsonResponse({ error: "boom" }, 500))).toEqual({
      connected: false,
      reason: "error",
      error: "boom",
    });
    expect(S.interpretMeResponse(null)).toMatchObject({ connected: false, reason: "error" });

    expect(
      S.interpretGroupsResponse(
        jsonResponse({
          groups: [
            { id: "g1", name: "Study", ownerId: "u1", extra: true },
            { id: "g2", name: "Family" },
            { id: 3, name: "bad id" },
            { id: "g3" },
            null,
          ],
        }),
      ),
    ).toEqual({
      ok: true,
      groups: [
        { id: "g1", name: "Study" },
        { id: "g2", name: "Family" },
      ],
    });
    expect(S.interpretGroupsResponse(jsonResponse({ groups: [] }))).toEqual({
      ok: true,
      groups: [],
    });
    expect(S.interpretGroupsResponse(jsonResponse({ groups: "nope" }))).toEqual({
      ok: false,
      groups: [],
    });
    expect(S.interpretGroupsResponse(null)).toEqual({ ok: false, groups: [] });
  });

  it("builds login/item links, labels and badges", () => {
    expect(S.buildLoginUrl(SITE, "/app")).toBe(SITE + "/login?next=%2Fapp");
    expect(S.buildLoginUrl(SITE, "/app/friends?tab=1")).toBe(
      SITE + "/login?next=%2Fapp%2Ffriends%3Ftab%3D1",
    );
    expect(S.buildLoginUrl(SITE, "https://evil.test")).toBe(SITE + "/login?next=%2Fapp");
    expect(S.buildLoginUrl(SITE, "")).toBe(SITE + "/login?next=%2Fapp");
    expect(S.buildItemUrl(SITE, "item 1")).toBe(SITE + "/app/item/item%201");
    expect(S.buildItemUrl(SITE, "")).toBe(SITE + "/app");
    expect(S.buildItemUrl(SITE, undefined)).toBe(SITE + "/app");

    expect(S.formatUserLabel({ name: "Aung Myat", username: "aung" })).toBe("Aung Myat (@aung)");
    expect(S.formatUserLabel({ name: "Aung", username: "" })).toBe("Aung");
    expect(S.formatUserLabel({ username: "aung" })).toBe("SaveLink user (@aung)");
    expect(S.formatUserLabel(null)).toBe("");

    expect(S.badgeForStatus("saved")).toEqual({
      text: "✓",
      color: "#1e7a52",
      title: "Saved to SaveLink",
    });
    expect(S.badgeForStatus("already")).toEqual({
      text: "✓",
      color: "#22574a",
      title: "Already saved in SaveLink",
    });
    expect(S.badgeForStatus("signin")).toEqual({
      text: "!",
      color: "#b45309",
      title: "Sign in to SaveLink",
    });
    expect(S.badgeForStatus("error").text).toBe("!");
    expect(S.badgeForStatus("setup").text).toBe("!");
    expect(S.badgeForStatus("permission").text).toBe("!");
    expect(S.badgeForStatus("idle")).toEqual({ text: "", color: "#173f35", title: "SaveLink Saver" });
    expect(S.badgeForStatus("unknown")).toEqual(S.badgeForStatus("idle"));

    expect(S.truncate("  hello world  ", 8)).toBe("hello w…");
    expect(S.truncate("short", 20)).toBe("short");
    expect(S.truncate("abcdef", 0)).toBe("abcdef");
    expect(S.truncate("abcdefghij", 6)).toBe("abcde…");
    expect(S.truncate(null)).toBe("");
  });

  it("fetches JSON with the site session cookie and tolerates bad JSON", async () => {
    const calls: Array<{ url: string; init: any }> = [];
    const fetchImpl = async (url: string, init: any) => {
      calls.push({ url, init });
      return {
        ok: true,
        status: 200,
        url,
        json: async () => ({ hello: "world" }),
      };
    };
    const result = await A.fetchJson(SITE + "/api/me", { method: "GET" }, fetchImpl);
    expect(result).toMatchObject({ ok: true, status: 200, parsed: true, data: { hello: "world" } });
    expect(calls[0].init).toMatchObject({ credentials: "include", cache: "no-store", method: "GET" });

    const htmlFetch = async (url: string) => ({
      ok: true,
      status: 200,
      url,
      json: async () => {
        throw new SyntaxError("Unexpected token <");
      },
    });
    const html = await A.fetchJson(SITE + "/api/me", {}, htmlFetch);
    expect(html).toMatchObject({ ok: true, status: 200, parsed: false, data: null });

    await expect(A.fetchJson(SITE + "/api/me", {}, null as any)).rejects.toThrow(
      /fetch is not available/i,
    );
  });

  it("wraps browser storage and permissions through the cross-browser adapter", async () => {
    const mock = createMockChrome();
    const adapter = A0.createAdapter(mock.chrome);
    expect(await A.loadBaseUrl(adapter)).toBeNull();
    await A.saveBaseUrl(adapter, SITE);
    expect(mock.state.storage).toEqual({ baseUrl: SITE });
    expect(await A.loadBaseUrl(adapter)).toBe(SITE);

    // A corrupt stored URL is ignored.
    mock.state.storage.baseUrl = "http://example.com";
    expect(await A.loadBaseUrl(adapter)).toBeNull();
    await A.clearBaseUrl(adapter);
    expect(mock.state.storage).toEqual({});

    expect(await A.hasSitePermission(adapter, SITE)).toBe(false);
    expect(await A.requestSitePermission(adapter, SITE)).toBe(true);
    expect(mock.state.permissionRequests).toEqual([{ origins: [SITE + "/*"] }]);
    expect(await A.hasSitePermission(adapter, SITE)).toBe(true);
    expect(await A.removeSitePermission(adapter, SITE)).toBe(true);
    expect(mock.state.permissionRemovals).toEqual([{ origins: [SITE + "/*"] }]);
    expect(await A.hasSitePermission(adapter, SITE)).toBe(false);

    mock.state.nextPermissionGrant = false;
    expect(await A.requestSitePermission(adapter, SITE)).toBe(false);
  });

  it("uses the Firefox-style menus namespace when contextMenus is absent", async () => {
    const mock = createMockChrome();
    const firefoxChrome: any = { ...mock.chrome, menus: mock.chrome.contextMenus };
    delete firefoxChrome.contextMenus;

    const adapter = A0.createAdapter(firefoxChrome);
    await adapter.contextMenusRemoveAll();
    await adapter.contextMenusCreate({
      id: "savelink-save-page",
      title: "Save page to SaveLink",
      contexts: ["page"],
    });
    expect(mock.state.menusRemovedAll).toBe(1);
    expect(mock.state.menusCreated).toHaveLength(1);

    const { background } = loadBackground(firefoxChrome);
    background.register();
    expect(mock.listeners.menuClick).toHaveLength(1);
    await background.setupContextMenus();
    expect(mock.state.menusRemovedAll).toBe(2);
    expect(mock.state.menusCreated).toHaveLength(3);
  });

  it("exposes the active tab, badge helpers and rejects missing APIs", async () => {
    const mock = createMockChrome();
    const adapter = A0.createAdapter(mock.chrome);
    expect(await A.getActiveTab(adapter)).toMatchObject({
      url: "https://example.com/article",
      title: "Example article",
    });
    mock.state.activeTab = null;
    expect(await A.getActiveTab(adapter)).toBeNull();

    const badge = await A.showBadge(adapter, "saved");
    expect(badge.text).toBe("✓");
    expect(mock.state.badgeTexts).toContain("✓");
    expect(mock.state.badgeColors).toContain("#1e7a52");
    expect(mock.state.badgeTitles).toContain("Saved to SaveLink");
    await A.clearBadge(adapter);
    expect(mock.state.badgeTexts.at(-1)).toBe("");
    expect(mock.state.badgeTitles.at(-1)).toBe("SaveLink Saver");

    expect(() => A0.createAdapter(null)).toThrow(/No browser extension API/i);
  });
});

// The adapter factory lives on the extension namespace, not on ext.api.
const A0 = loadExtension().ext;

describe("SaveLink Saver background worker", () => {
  let mock: ReturnType<typeof createMockChrome>;
  let timers: ReturnType<typeof createTimers>;
  let fetchCalls: Array<{ url: string; init: any }>;
  let fetchImpl: (url: string, init: any) => Promise<any>;

  beforeEach(() => {
    mock = createMockChrome();
    timers = createTimers();
    fetchCalls = [];
    fetchImpl = async (url, init) => {
      fetchCalls.push({ url, init });
      if (url.endsWith("/api/items")) {
        return {
          ok: true,
          status: 201,
          url,
          json: async () => ({
            item: { id: "item-1", title: "Example article", url: "https://example.com/article" },
            alreadyExists: false,
          }),
        };
      }
      throw new Error("Unexpected URL " + url);
    };
  });

  function setup(overrides: Record<string, unknown> = {}) {
    const loaded = loadBackground(mock.chrome, {
      fetch: (url: string, init: any) => fetchImpl(url, init),
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
      ...overrides,
    });
    return loaded;
  }

  function connectSite() {
    mock.state.storage.baseUrl = SITE;
    mock.state.permission = true;
  }

  it("saves the current tab via keyboard command to Just me without opening tabs", async () => {
    connectSite();
    const { background } = setup();

    const result = await background.handleCommand("save-current-page");
    expect(result.ok).toBe(true);
    expect(fetchCalls).toHaveLength(1);
    expect(fetchCalls[0].url).toBe(SITE + "/api/items");
    expect(fetchCalls[0].init.method).toBe("POST");
    expect(fetchCalls[0].init.credentials).toBe("include");
    expect(fetchCalls[0].init.cache).toBe("no-store");
    expect(fetchCalls[0].init.headers).toEqual({ "Content-Type": "application/json" });
    const body = JSON.parse(fetchCalls[0].init.body);
    expect(body).toEqual({
      url: "https://example.com/article",
      title: "Example article",
      groupId: null,
    });

    expect(mock.state.badgeTexts.at(-1)).toBe("✓");
    expect(mock.state.badgeColors.at(-1)).toBe("#1e7a52");
    expect(mock.state.badgeTitles.at(-1)).toBe("Saved to SaveLink");
    const notification = mock.state.notificationsCreated.at(-1);
    expect(notification).toMatchObject({
      id: "savelink:saved:item-1",
      type: "basic",
      iconUrl: "chrome-extension://savelink-test/icons/icon128.png",
      title: "Saved to SaveLink",
      message: "Example article",
    });
    // No new tab or page reload happens in the background.
    expect(mock.state.tabCreates).toEqual([]);

    // The badge resets after the hold period.
    expect([...timers.pending.values()].map((timer) => timer.ms)).toEqual([2000]);
    timers.flush();
    await flushMicrotasks();
    expect(mock.state.badgeTexts.at(-1)).toBe("");
    expect(mock.state.badgeTitles.at(-1)).toBe("SaveLink Saver");
  });

  it("reports Already saved when the server says the link exists", async () => {
    connectSite();
    const { background } = setup();
    fetchImpl = async (url) => ({
      ok: true,
      status: 200,
      url,
      json: async () => ({
        item: { id: "item-9", title: "Existing link" },
        alreadyExists: true,
      }),
    });

    const result = await background.performSave({
      url: "https://example.com/article",
      title: "Example article",
    });
    expect(result).toMatchObject({ ok: true, alreadyExists: true });
    expect(mock.state.badgeTexts.at(-1)).toBe("✓");
    expect(mock.state.badgeColors.at(-1)).toBe("#22574a");
    expect(mock.state.badgeTitles.at(-1)).toBe("Already saved in SaveLink");
    expect(mock.state.notificationsCreated.at(-1)).toMatchObject({
      id: "savelink:already:item-9",
      title: "Already saved",
      message: '"Existing link" is already in your SaveLink library.',
    });
  });

  it("asks the user to sign in when POST /api/items returns 401", async () => {
    connectSite();
    const { background } = setup();
    fetchImpl = async () => jsonResponse({ error: "Sign in to continue." }, 401);

    const result = await background.handleCommand("save-current-page");
    expect(result).toMatchObject({ ok: false, reason: "auth" });
    expect(mock.state.badgeTexts.at(-1)).toBe("!");
    expect(mock.state.badgeColors.at(-1)).toBe("#b45309");
    expect(mock.state.badgeTitles.at(-1)).toBe("Sign in to SaveLink");
    expect(mock.state.notificationsCreated.at(-1)).toMatchObject({
      id: "savelink:signin",
      title: "Sign in to SaveLink",
    });
    expect(mock.state.tabCreates).toEqual([]);
  });

  it("prompts for setup or site permission before calling the site", async () => {
    const { background } = setup();
    const missing = await background.performSave({ url: "https://example.com/a" });
    expect(missing).toMatchObject({ ok: false, reason: "setup" });
    expect(fetchCalls).toHaveLength(0);
    expect(mock.state.badgeTexts.at(-1)).toBe("!");
    expect(mock.state.notificationsCreated.at(-1)).toMatchObject({
      id: "savelink:setup",
      title: "Connect SaveLink",
    });

    // Site address exists, but the host permission was not granted.
    mock.state.storage.baseUrl = SITE;
    mock.state.permission = false;
    const noPermission = await background.performSave({ url: "https://example.com/a" });
    expect(noPermission).toMatchObject({ ok: false, reason: "permission" });
    expect(fetchCalls).toHaveLength(0);
    expect(mock.state.notificationsCreated.at(-1)).toMatchObject({
      id: "savelink:permission",
      title: "Reconnect SaveLink",
    });
  });

  it("refuses browser-internal pages without contacting SaveLink", async () => {
    connectSite();
    const { background } = setup();

    const result = await background.performSave({
      url: "chrome://extensions/",
      title: "Extensions",
    });
    expect(result).toMatchObject({ ok: false, reason: "invalid" });
    expect(fetchCalls).toHaveLength(0);
    expect(mock.state.badgeTexts.at(-1)).toBe("!");
    expect(mock.state.badgeColors.at(-1)).toBe("#c0392b");
    expect(mock.state.badgeTitles.at(-1)).toBe("Couldn't save to SaveLink");
    expect(mock.state.notificationsCreated.at(-1)).toMatchObject({
      id: "savelink:error",
      title: "Can't save this page",
      message: "Only http and https pages can be saved.",
    });

    mock.state.activeTab = { url: "chrome://settings", title: "Settings" };
    const commandResult = await background.handleCommand("save-current-page");
    expect(commandResult).toMatchObject({ ok: false, reason: "invalid" });
    expect(fetchCalls).toHaveLength(0);

    mock.state.activeTab = null;
    const noTab = await background.handleCommand("save-current-page");
    expect(noTab).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("ignores unrelated commands and handles network or server failures", async () => {
    connectSite();
    const { background } = setup();

    expect(await background.handleCommand("other-command")).toEqual({
      ok: false,
      reason: "ignored",
    });
    expect(fetchCalls).toHaveLength(0);

    fetchImpl = async () => {
      throw new Error("offline");
    };
    const network = await background.performSave({ url: "https://example.com/a" });
    expect(network).toMatchObject({ ok: false, reason: "network" });
    expect(mock.state.badgeTexts.at(-1)).toBe("!");
    expect(mock.state.notificationsCreated.at(-1)).toMatchObject({
      title: "Couldn't save to SaveLink",
    });

    fetchImpl = async () => jsonResponse({ error: "That URL is blocked." }, 400);
    const rejected = await background.performSave({ url: "https://example.com/b" });
    expect(rejected).toMatchObject({ ok: false, reason: "error", error: "That URL is blocked." });
    expect(mock.state.notificationsCreated.at(-1)).toMatchObject({
      title: "Couldn't save to SaveLink",
      message: "That URL is blocked.",
    });
  });

  it("saves right-clicked pages and links with the correct URL and title", async () => {
    connectSite();
    const { background } = setup();

    await background.handleContextMenuClick(
      { menuItemId: "savelink-save-link", linkUrl: "https://example.com/linked", pageUrl: "https://example.com/page" },
      { url: "https://example.com/page", title: "Page title" },
    );
    expect(fetchCalls.at(-1)?.init.body).toBe(
      JSON.stringify({ url: "https://example.com/linked", groupId: null }),
    );

    await background.handleContextMenuClick(
      { menuItemId: "savelink-save-page", pageUrl: "https://example.com/page" },
      { url: "https://example.com/page", title: "Page title" },
    );
    expect(fetchCalls.at(-1)?.init.body).toBe(
      JSON.stringify({ url: "https://example.com/page", title: "Page title", groupId: null }),
    );

    const ignored = await background.handleContextMenuClick({ menuItemId: "other" }, null);
    expect(ignored).toEqual({ ok: false, reason: "ignored" });
    expect(fetchCalls).toHaveLength(2);
  });

  it("creates both context menus and registers all listeners", async () => {
    const { background } = setup();
    await background.setupContextMenus();
    expect(mock.state.menusRemovedAll).toBe(1);
    expect(mock.state.menusCreated).toEqual([
      {
        id: "savelink-save-page",
        title: "Save page to SaveLink",
        contexts: ["page"],
      },
      {
        id: "savelink-save-link",
        title: "Save link to SaveLink",
        contexts: ["link"],
      },
    ]);

    background.register();
    expect(mock.listeners.installed).toHaveLength(1);
    expect(mock.listeners.startup).toHaveLength(1);
    expect(mock.listeners.command).toHaveLength(1);
    expect(mock.listeners.menuClick).toHaveLength(1);
    expect(mock.listeners.notificationClick).toHaveLength(1);

    mock.listeners.installed[0]();
    await flushMicrotasks();
    expect(mock.state.menusRemovedAll).toBe(2);
    expect(mock.state.menusCreated).toHaveLength(4);

    connectSite();
    mock.listeners.command[0]("save-current-page");
    for (let attempt = 0; attempt < 20 && fetchCalls.length === 0; attempt += 1) {
      await flushMicrotasks();
    }
    expect(fetchCalls).toHaveLength(1);
  });

  it("opens the right page when a notification is clicked", async () => {
    connectSite();
    const { background } = setup();

    await background.handleNotificationClick("savelink:signin");
    expect(mock.state.tabCreates.at(-1)).toEqual({ url: SITE + "/login?next=%2Fapp" });
    expect(mock.state.notificationsCleared).toContain("savelink:signin");

    await background.handleNotificationClick("savelink:saved:item-1");
    expect(mock.state.tabCreates.at(-1)).toEqual({ url: SITE + "/app/item/item-1" });

    await background.handleNotificationClick("savelink:already:item-2");
    expect(mock.state.tabCreates.at(-1)).toEqual({ url: SITE + "/app/item/item-2" });

    await background.handleNotificationClick("savelink:error");
    expect(mock.state.tabCreates.at(-1)).toEqual({ url: SITE + "/app" });

    await background.handleNotificationClick("savelink:setup");
    expect(mock.state.openOptionsCalls).toBe(1);
    await background.handleNotificationClick("savelink:permission");
    expect(mock.state.openOptionsCalls).toBe(2);

    const tabCount = mock.state.tabCreates.length;
    await background.handleNotificationClick("other:thing");
    await background.handleNotificationClick(undefined);
    expect(mock.state.tabCreates).toHaveLength(tabCount);

    // Without a stored site, sign-in notifications fall back to settings.
    mock.state.storage = {};
    await background.handleNotificationClick("savelink:signin");
    expect(mock.state.openOptionsCalls).toBe(3);
  });

  it("includes tags and a group when provided through performSave", async () => {
    connectSite();
    const { background } = setup();
    await background.performSave({
      url: "https://example.com/grouped",
      title: "Grouped link",
      tags: ["study", "focus"],
      note: "Review on Sunday",
      groupId: "group-123",
    });
    expect(JSON.parse(fetchCalls[0].init.body)).toEqual({
      url: "https://example.com/grouped",
      title: "Grouped link",
      tags: ["study", "focus"],
      note: "Review on Sunday",
      groupId: "group-123",
    });
  });

  it("shows an error state if the notification API fails", async () => {
    const realWarn = console.warn;
    const warnings: unknown[][] = [];
    const warn = (...args: unknown[]) => warnings.push(args);
    const mockWithBrokenNotifications = createMockChrome();
    (mockWithBrokenNotifications.chrome.notifications as any).create = () => {
      throw new Error("notifications disabled");
    };
    mockWithBrokenNotifications.state.storage.baseUrl = SITE;
    mockWithBrokenNotifications.state.permission = true;
    const loaded = loadBackground(mockWithBrokenNotifications.chrome, {
      fetch: async (url: string) => ({
        ok: true,
        status: 201,
        url,
        json: async () => ({ item: { id: "i1", title: "t" } }),
      }),
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
      console: { warn },
    });
    const result = await loaded.background.performSave({ url: "https://example.com/ok" });
    expect(result.ok).toBe(true);
    expect(warnings.length).toBeGreaterThan(0);
    expect(realWarn).toBeTypeOf("function");
  });
});

describe("SaveLink Saver manifests, packaging and static pages", () => {
  const manifest = JSON.parse(readExt("manifest.json"));

  it("declares a Manifest V3 extension with one-site optional permissions", () => {
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.name).toBe("SaveLink Saver");
    expect(manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(manifest.action).toMatchObject({
      default_popup: "popup.html",
      default_title: "SaveLink Saver",
    });
    expect(manifest.background).toEqual({ service_worker: "background.js" });
    expect(manifest.permissions).toEqual(["storage", "activeTab", "notifications", "contextMenus"]);
    expect(manifest.optional_host_permissions).toEqual([
      "https://*/*",
      "http://localhost/*",
      "http://127.0.0.1/*",
    ]);
    expect(manifest.host_permissions).toBeUndefined();
    expect(manifest.content_scripts).toBeUndefined();
    expect(manifest.options_ui).toEqual({ page: "options.html", open_in_tab: true });
    expect(manifest.commands["save-current-page"].suggested_key).toEqual({
      default: "Ctrl+Shift+S",
      mac: "Command+Shift+S",
    });
    // Every referenced file exists.
    for (const file of ["popup.html", "options.html", "background.js"]) {
      expect(existsSync(path.join(extensionDir, file))).toBe(true);
    }
    for (const icon of Object.values(manifest.icons) as string[]) {
      expect(existsSync(path.join(extensionDir, icon))).toBe(true);
    }
    const popupIcons = Object.values(manifest.action.default_icon) as string[];
    for (const icon of popupIcons) expect(existsSync(path.join(extensionDir, icon))).toBe(true);
  });

  it("builds Chrome and Firefox packages from the single source", () => {
    execFileSync(process.execPath, [path.join(root, "scripts", "build-extension.mjs")], {
      stdio: "pipe",
    });
    const dist = path.join(extensionDir, "dist");
    const chromeManifest = JSON.parse(readFileSync(path.join(dist, "chrome", "manifest.json"), "utf8"));
    const firefoxManifest = JSON.parse(
      readFileSync(path.join(dist, "firefox", "manifest.json"), "utf8"),
    );

    expect(chromeManifest).toEqual(manifest);
    expect(firefoxManifest.manifest_version).toBe(3);
    expect(firefoxManifest.background).toEqual({
      scripts: ["api.js", "shared.js", "background.js"],
    });
    expect(firefoxManifest.permissions).toEqual(["storage", "activeTab", "notifications", "menus"]);
    expect(firefoxManifest.optional_host_permissions).toEqual(manifest.optional_host_permissions);
    expect(firefoxManifest.browser_specific_settings.gecko.id).toBe("savelink-saver@savelink.app");
    expect(firefoxManifest.browser_specific_settings.gecko.strict_min_version).toBe("140.0");
    expect(firefoxManifest.browser_specific_settings.gecko.data_collection_permissions).toEqual({
      required: ["none"],
    });
    expect(firefoxManifest.action).toEqual(manifest.action);

    for (const folder of ["chrome", "firefox"]) {
      for (const file of [
        "manifest.json",
        "background.js",
        "api.js",
        "shared.js",
        "popup.html",
        "popup.css",
        "popup.js",
        "options.html",
        "options.css",
        "options.js",
        "icons/icon128.png",
      ]) {
        expect(existsSync(path.join(dist, folder, file))).toBe(true);
      }
    }
  });

  it("popup and options pages are CSP-safe and wired to the shared scripts", () => {
    const popup = readExt("popup.html");
    const options = readExt("options.html");
    for (const html of [popup, options]) {
      // No inline scripts or inline event handlers (MV3 CSP).
      expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/i);
      expect(html).not.toMatch(/\son[a-z]+\s*=/i);
      expect(html).toContain('<script src="api.js"></script>');
      expect(html).toContain('<script src="shared.js"></script>');
      expect(html).toContain("options");
    }
    expect(popup).toContain('<script src="popup.js"></script>');
    expect(options).toContain('<script src="options.js"></script>');
    expect(popup).toContain("popup.css");
    expect(options).toContain("options.css");

    for (const id of [
      "connection-label",
      "state-loading",
      "state-setup",
      "state-permission",
      "state-signedout",
      "state-error",
      "save-form",
      "url-input",
      "title-input",
      "tags-input",
      "group-select",
      "note-input",
      "save-button",
      "form-error",
      "form-success",
      "open-options",
      "setup-open-options",
      "permission-origin",
      "permission-error",
      "grant-permission",
      "permission-open-options",
      "signedout-origin",
      "signin-button",
      "signedout-check",
      "error-text",
      "retry-button",
      "error-open-options",
      "shortcut-hint-label",
    ]) {
      expect(popup).toContain(`id="${id}"`);
    }
    expect(popup).toContain("Just me");
    expect(popup).toMatch(/Save to SaveLink/);

    for (const id of [
      "shortcut-label",
      "site-form",
      "site-url",
      "connect-button",
      "alert",
      "status",
      "open-site",
      "disconnect-button",
    ]) {
      expect(options).toContain(`id="${id}"`);
    }
    expect(options).toContain("Ctrl+Shift+S");
    expect(options).toContain("SaveLink address");
  });

  it("extension scripts parse cleanly and only shared/api reference browser APIs", () => {
    for (const file of [
      "shared.js",
      "api.js",
      "background.js",
      "popup.js",
      "options.js",
    ]) {
      expect(() => new vm.Script(readExt(file), { filename: file })).not.toThrow();
    }
    // shared.js stays pure: no extension API calls (popup/options use the adapter).
    expect(readExt("shared.js")).not.toMatch(
      /\bchrome\.(?:runtime|storage|tabs|permissions|action|notifications|contextMenus|commands)\b/,
    );
    expect(readExt("shared.js")).not.toMatch(/\bbrowser\.(?:runtime|storage|tabs|permissions|action|notifications|menus)\b/);
    expect(readExt("popup.js")).not.toMatch(/\bchrome\.|\bbrowser\./);
    expect(readExt("options.js")).not.toMatch(/\bchrome\.|\bbrowser\./);
    // All network requests go through the adapter fetch wrapper (cookie included).
    for (const file of ["popup.js", "options.js", "background.js"]) {
      expect(readExt(file)).not.toMatch(/window\.fetch\s*\(/);
    }
    // No hardcoded production host in the extension UI/code.
    for (const file of ["shared.js", "api.js", "background.js", "popup.js", "options.js"]) {
      expect(readExt(file)).not.toMatch(/https:\/\/savelink\./);
    }
    expect(SENTINEL).toContain("linknest_session");
  });
});
