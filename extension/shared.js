/*
 * SaveLink Saver — pure shared helpers (no browser extension APIs).
 * Loaded by the background worker, popup, options page and unit tests.
 */
(function () {
  "use strict";

  const ext = (globalThis.SaveLinkExt = globalThis.SaveLinkExt || {});

  const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);
  const MAX_TITLE_LENGTH = 200;
  const MAX_NOTE_LENGTH = 2000;
  const MAX_TAGS = 12;
  const MAX_TAG_LENGTH = 40;

  /** Validates and normalizes the SaveLink site origin entered in settings. */
  function normalizeSiteUrl(raw) {
    let value = String(raw == null ? "" : raw).trim();
    if (!value) return { ok: false, error: "Enter your SaveLink address." };
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) value = "https://" + value;
    let url;
    try {
      url = new URL(value);
    } catch {
      return { ok: false, error: "That doesn't look like a web address. Try https://your-site.ts.net." };
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      return { ok: false, error: "Use an https:// address (plain http is only allowed for localhost)." };
    }
    if (url.username || url.password) {
      return { ok: false, error: "Remove the username and password from the address." };
    }
    if (url.protocol === "http:" && !LOCAL_HOSTS.has(url.hostname.toLowerCase())) {
      return {
        ok: false,
        error: "Use https:// for remote addresses. Plain http only works for localhost.",
      };
    }
    return { ok: true, origin: url.origin };
  }

  /** Firefox is the only target browser whose user agent contains "Firefox/". */
  function isFirefoxRuntime() {
    try {
      return (
        typeof navigator !== "undefined" &&
        /\bFirefox\//.test(String((navigator && navigator.userAgent) || ""))
      );
    } catch {
      return false;
    }
  }

  /**
   * Match pattern that grants access to one origin only.
   * Chrome/Edge include a non-default port (localhost:8000). Firefox does not
   * match host permissions that include a port, so it gets the host name only.
   */
  function permissionPatternFor(origin, options) {
    const value = String(origin || "").replace(/\/+$/, "");
    const omitPort =
      options && typeof options.omitPort === "boolean" ? options.omitPort : isFirefoxRuntime();
    try {
      const url = new URL(value);
      if ((url.protocol === "http:" || url.protocol === "https:") && url.hostname) {
        const host = omitPort ? url.hostname : url.host;
        return url.protocol + "//" + host + "/*";
      }
    } catch {
      // Fall back to the plain string form below.
    }
    return value + "/*";
  }

  function apiUrl(baseUrl, path) {
    const base = String(baseUrl || "").replace(/\/+$/, "");
    const suffix = String(path || "");
    return base + (suffix.startsWith("/") ? suffix : "/" + suffix);
  }

  /** Rejects browser-internal pages and extension stores that can't be saved. */
  function validateSavableUrl(raw) {
    const value = String(raw == null ? "" : raw).trim();
    if (!value) return { ok: false, error: "Enter a link to save." };
    let url;
    try {
      url = new URL(value);
    } catch {
      return { ok: false, error: "Enter a full link starting with http:// or https://." };
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return { ok: false, error: "Only http and https pages can be saved." };
    }
    const host = url.hostname.toLowerCase();
    const path = url.pathname.toLowerCase();
    const blockedHost =
      host === "chromewebstore.google.com" ||
      host === "addons.mozilla.org" ||
      (host === "microsoftedge.microsoft.com" && path.startsWith("/addons")) ||
      (host === "chrome.google.com" && path.startsWith("/webstore"));
    if (blockedHost) {
      return { ok: false, error: "Browser store pages can't be saved. Open a normal website instead." };
    }
    return { ok: true, url: value };
  }

  /** Turns "study, #focus; study" into ["study", "focus"] (max 12, 40 chars each). */
  function parseTags(input) {
    const pieces = Array.isArray(input)
      ? input
      : String(input == null ? "" : input).split(/[,;\n]+/);
    const seen = new Set();
    const tags = [];
    for (const raw of pieces) {
      const tag = String(raw == null ? "" : raw)
        .trim()
        .replace(/^#+/, "")
        .trim()
        .replace(/\s+/g, " ")
        .slice(0, MAX_TAG_LENGTH);
      if (!tag) continue;
      const key = tag.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      tags.push(tag);
      if (tags.length >= MAX_TAGS) break;
    }
    return tags;
  }

  /** Builds the exact JSON body POST /api/items expects, or a friendly error. */
  function buildSavePayload(input) {
    const data = input || {};
    const checked = validateSavableUrl(data.url);
    if (!checked.ok) return { ok: false, error: checked.error };
    const payload = { url: checked.url };
    const title = String(data.title == null ? "" : data.title).trim().slice(0, MAX_TITLE_LENGTH);
    if (title) payload.title = title;
    const tags = parseTags(data.tags);
    if (tags.length > 0) payload.tags = tags;
    const note = String(data.note == null ? "" : data.note).trim().slice(0, MAX_NOTE_LENGTH);
    if (note) payload.note = note;
    payload.groupId = typeof data.groupId === "string" && data.groupId.trim() ? data.groupId.trim() : null;
    return { ok: true, payload };
  }

  function readError(data, fallback) {
    return data && typeof data.error === "string" && data.error.trim() ? data.error.trim() : fallback;
  }

  function responseData(response) {
    return response && response.data && typeof response.data === "object" ? response.data : {};
  }

  /** Interprets {ok,status,data} from POST /api/items. */
  function interpretSaveResponse(response) {
    const status = Number(response && response.status) || 0;
    const ok = Boolean(response && response.ok);
    const data = responseData(response);
    if (ok && data.item && typeof data.item === "object") {
      return { ok: true, alreadyExists: Boolean(data.alreadyExists), item: data.item };
    }
    if (status === 401) {
      return {
        ok: false,
        kind: "auth",
        error: readError(data, "Sign in to SaveLink to start saving."),
      };
    }
    if (status === 404) {
      return {
        ok: false,
        kind: "wrong-site",
        error: "That address doesn't look like SaveLink. Check the extension settings.",
      };
    }
    return {
      ok: false,
      kind: "error",
      error: readError(data, "Couldn't save that link. Please try again."),
    };
  }

  /** Interprets {ok,status,data} from GET /api/me. */
  function interpretMeResponse(response) {
    const status = Number(response && response.status) || 0;
    const ok = Boolean(response && response.ok);
    const data = responseData(response);
    if (ok && data.user && typeof data.user === "object" && typeof data.user.id === "string") {
      return { connected: true, user: data.user };
    }
    if (status === 401) {
      return { connected: false, reason: "signed-out" };
    }
    if (status === 404 || (ok && (!data.user || typeof data.user !== "object" || typeof data.user.id !== "string"))) {
      return {
        connected: false,
        reason: "wrong-site",
        error: "That address doesn't look like SaveLink. Check the URL.",
      };
    }
    return {
      connected: false,
      reason: "error",
      error: readError(data, "SaveLink returned an unexpected response."),
    };
  }

  /** Interprets {ok,status,data} from GET /api/groups for the destination picker. */
  function interpretGroupsResponse(response) {
    const data = responseData(response);
    if (!response || !response.ok || !Array.isArray(data.groups)) {
      return { ok: false, groups: [] };
    }
    const groups = data.groups
      .filter(
        (group) =>
          group &&
          typeof group === "object" &&
          typeof group.id === "string" &&
          typeof group.name === "string",
      )
      .map((group) => ({ id: group.id, name: group.name }));
    return { ok: true, groups };
  }

  function buildLoginUrl(baseUrl, nextPath) {
    const next = typeof nextPath === "string" && nextPath.startsWith("/") ? nextPath : "/app";
    return apiUrl(baseUrl, "/login") + "?next=" + encodeURIComponent(next);
  }

  function buildItemUrl(baseUrl, itemId) {
    if (itemId) return apiUrl(baseUrl, "/app/item/" + encodeURIComponent(String(itemId)));
    return apiUrl(baseUrl, "/app");
  }

  function formatUserLabel(user) {
    if (!user) return "";
    const name = typeof user.name === "string" && user.name.trim() ? user.name.trim() : "SaveLink user";
    const username = typeof user.username === "string" && user.username.trim() ? user.username.trim() : "";
    return username ? name + " (@" + username + ")" : name;
  }

  const BADGES = {
    saved: { text: "✓", color: "#1e7a52", title: "Saved to SaveLink" },
    already: { text: "✓", color: "#22574a", title: "Already saved in SaveLink" },
    signin: { text: "!", color: "#b45309", title: "Sign in to SaveLink" },
    error: { text: "!", color: "#c0392b", title: "Couldn't save to SaveLink" },
    setup: { text: "!", color: "#c0392b", title: "Connect SaveLink Saver" },
    permission: { text: "!", color: "#c0392b", title: "Reconnect SaveLink Saver" },
    idle: { text: "", color: "#173f35", title: "SaveLink Saver" },
  };

  function badgeForStatus(kind) {
    const badge = BADGES[kind] || BADGES.idle;
    return { text: badge.text, color: badge.color, title: badge.title };
  }

  function truncate(text, max) {
    const value = String(text == null ? "" : text).trim();
    const limit = typeof max === "number" && max > 0 ? max : 180;
    return value.length > limit ? value.slice(0, limit - 1).trimEnd() + "…" : value;
  }

  ext.shared = {
    LOCAL_HOSTS,
    MAX_TITLE_LENGTH,
    MAX_NOTE_LENGTH,
    MAX_TAGS,
    MAX_TAG_LENGTH,
    normalizeSiteUrl,
    permissionPatternFor,
    apiUrl,
    validateSavableUrl,
    parseTags,
    buildSavePayload,
    interpretSaveResponse,
    interpretMeResponse,
    interpretGroupsResponse,
    buildLoginUrl,
    buildItemUrl,
    formatUserLabel,
    badgeForStatus,
    truncate,
  };
})();
