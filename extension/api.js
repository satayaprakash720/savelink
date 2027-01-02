/*
 * SaveLink Saver — cross-browser extension API wrappers.
 * Uses the callback-style `chrome.*` namespace, which works in Chrome, Edge
 * and Firefox (Firefox also exposes `chrome` alongside promise-based `browser`).
 */
(function () {
  "use strict";

  const ext = (globalThis.SaveLinkExt = globalThis.SaveLinkExt || {});

  function currentRuntime() {
    return globalThis.chrome || globalThis.browser || null;
  }

  function createAdapter(api) {
    if (!api) throw new Error("No browser extension API available.");

    function resolveOwner(target) {
      const parts = String(target).split(".");
      let owner = api;
      for (let index = 0; index < parts.length && owner; index += 1) {
        let key = parts[index];
        // Firefox exposes context menus as `menus` (and may not alias
        // `contextMenus` on the callback-style `chrome` namespace).
        if (index === 0 && key === "contextMenus" && !owner.contextMenus && owner.menus) {
          key = "menus";
        }
        owner = owner[key];
      }
      return owner;
    }

    function invoke(target, method, args) {
      return new Promise((resolve, reject) => {
        const owner = resolveOwner(target);
        if (!owner || typeof owner[method] !== "function") {
          reject(new Error("Missing browser API: " + target + "." + method));
          return;
        }
        let settled = false;
        const finish = (fn, value) => {
          if (settled) return;
          settled = true;
          fn(value);
        };
        try {
          const returned = owner[method](...args, (value) => {
            const error = api.runtime && api.runtime.lastError;
            if (error) finish(reject, new Error(error.message || String(error)));
            else finish(resolve, value);
          });
          if (returned && typeof returned.then === "function") {
            returned.then(
              (value) => finish(resolve, value),
              (error) => finish(reject, error),
            );
          }
        } catch (error) {
          finish(reject, error);
        }
      });
    }

    return {
      api,
      storageGet: (keys) => invoke("storage.local", "get", [keys]).then((value) => value || {}),
      storageSet: (items) => invoke("storage.local", "set", [items]),
      storageRemove: (keys) => invoke("storage.local", "remove", [keys]),
      tabsQuery: (queryInfo) => invoke("tabs", "query", [queryInfo]).then((tabs) => tabs || []),
      tabsCreate: (props) => invoke("tabs", "create", [props]),
      permissionsContains: (permissions) => invoke("permissions", "contains", [permissions]),
      permissionsRequest: (permissions) => invoke("permissions", "request", [permissions]),
      permissionsRemove: (permissions) => invoke("permissions", "remove", [permissions]),
      badgeText: (details) => invoke("action", "setBadgeText", [details]),
      badgeColor: (details) => invoke("action", "setBadgeBackgroundColor", [details]),
      badgeTitle: (details) => invoke("action", "setTitle", [details]),
      notificationsCreate: (id, options) => invoke("notifications", "create", [id, options]),
      notificationsClear: (id) => invoke("notifications", "clear", [id]),
      contextMenusRemoveAll: () => invoke("contextMenus", "removeAll", []),
      contextMenusCreate: (options) => invoke("contextMenus", "create", [options]),
      commandsGetAll: () => invoke("commands", "getAll", []).then((commands) => commands || []),
      openOptions: () => invoke("runtime", "openOptionsPage", []),
      getUrl: (relativePath) => api.runtime.getURL(relativePath),
    };
  }

  ext.adapter = null;
  ext.resetAdapter = () => {
    ext.adapter = null;
  };
  ext.getAdapter = () => {
    if (!ext.adapter) ext.adapter = createAdapter(currentRuntime());
    return ext.adapter;
  };
  ext.createAdapter = createAdapter;

  /** fetch() + JSON parsing that sends the site's normal session cookie. */
  async function fetchJson(url, options, fetchImpl) {
    const fetcher = fetchImpl || globalThis.fetch;
    if (typeof fetcher !== "function") throw new Error("fetch is not available.");
    const response = await fetcher(
      url,
      Object.assign({ credentials: "include", cache: "no-store" }, options || {}),
    );
    let data = null;
    let parsed = false;
    try {
      data = await response.json();
      parsed = true;
    } catch {
      data = null;
    }
    return {
      ok: Boolean(response.ok),
      status: Number(response.status) || 0,
      data,
      parsed,
      url: response.url || url,
    };
  }

  async function loadBaseUrl(adapter) {
    try {
      const stored = await adapter.storageGet("baseUrl");
      if (!stored || typeof stored.baseUrl !== "string") return null;
      const checked = ext.shared.normalizeSiteUrl(stored.baseUrl);
      return checked.ok ? checked.origin : null;
    } catch {
      return null;
    }
  }

  async function saveBaseUrl(adapter, origin) {
    await adapter.storageSet({ baseUrl: origin });
  }

  async function clearBaseUrl(adapter) {
    await adapter.storageRemove("baseUrl");
  }

  async function hasSitePermission(adapter, origin) {
    try {
      if (!origin) return false;
      return Boolean(
        await adapter.permissionsContains({
          origins: [ext.shared.permissionPatternFor(origin)],
        }),
      );
    } catch {
      return false;
    }
  }

  async function requestSitePermission(adapter, origin) {
    try {
      return Boolean(
        await adapter.permissionsRequest({
          origins: [ext.shared.permissionPatternFor(origin)],
        }),
      );
    } catch {
      return false;
    }
  }

  async function removeSitePermission(adapter, origin) {
    try {
      if (!origin) return false;
      return Boolean(
        await adapter.permissionsRemove({
          origins: [ext.shared.permissionPatternFor(origin)],
        }),
      );
    } catch {
      return false;
    }
  }

  async function getActiveTab(adapter) {
    try {
      let tabs = await adapter.tabsQuery({ active: true, lastFocusedWindow: true });
      if (!tabs.length) tabs = await adapter.tabsQuery({ active: true, currentWindow: true });
      return tabs[0] || null;
    } catch {
      return null;
    }
  }

  /** Paints the toolbar badge for a status ("saved", "already", "signin", ...). */
  async function showBadge(adapter, kind) {
    const badge = ext.shared.badgeForStatus(kind);
    try {
      await adapter.badgeColor({ color: badge.color });
    } catch {
      // Badge is best-effort feedback only.
    }
    try {
      await adapter.badgeText({ text: badge.text });
    } catch {
      // Badge is best-effort feedback only.
    }
    try {
      await adapter.badgeTitle({ title: badge.title });
    } catch {
      // Badge is best-effort feedback only.
    }
    return badge;
  }

  async function clearBadge(adapter) {
    await showBadge(adapter, "idle");
  }

  ext.api = {
    fetchJson,
    loadBaseUrl,
    saveBaseUrl,
    clearBaseUrl,
    hasSitePermission,
    requestSitePermission,
    removeSitePermission,
    getActiveTab,
    showBadge,
    clearBadge,
  };
})();
