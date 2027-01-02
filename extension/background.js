/*
 * SaveLink Saver — background service worker / event page.
 * Handles the keyboard shortcut, right-click menus, notifications and badge.
 */
(function () {
  "use strict";

  const ext = (globalThis.SaveLinkExt = globalThis.SaveLinkExt || {});
  if (typeof importScripts === "function" && (!ext.shared || !ext.api)) {
    importScripts("api.js", "shared.js");
  }

  const BADGE_HOLD_MS = 2000;
  const SAVE_COMMAND = "save-current-page";

  function createBackground(chromeApi, deps) {
    const options = deps || {};
    const S = ext.shared;
    const A = ext.api;
    const adapter = ext.createAdapter(chromeApi);
    const fetcher =
      options.fetch ||
      function () {
        return globalThis.fetch.apply(globalThis, arguments);
      };
    const setTimer = options.setTimeout || ((fn, ms) => setTimeout(fn, ms));
    const clearTimer = options.clearTimeout || ((id) => clearTimeout(id));
    const logger = options.console || console;
    let badgeTimer = null;

    async function flashBadge(kind) {
      await A.showBadge(adapter, kind);
      if (badgeTimer !== null) clearTimer(badgeTimer);
      badgeTimer = setTimer(() => {
        badgeTimer = null;
        A.clearBadge(adapter).catch(() => {});
      }, BADGE_HOLD_MS);
    }

    function notificationIcon() {
      try {
        return adapter.getUrl("icons/icon128.png");
      } catch {
        return "icons/icon128.png";
      }
    }

    async function notify(id, title, message) {
      try {
        await adapter.notificationsCreate(id, {
          type: "basic",
          iconUrl: notificationIcon(),
          title,
          message: S.truncate(message, 240),
        });
      } catch (error) {
        if (logger && typeof logger.warn === "function") {
          logger.warn("[savelink] notification failed:", error);
        }
      }
    }

    async function resolveSite() {
      const baseUrl = await A.loadBaseUrl(adapter);
      if (!baseUrl) return { ok: false, reason: "setup", baseUrl: null };
      const permission = await A.hasSitePermission(adapter, baseUrl);
      if (!permission) return { ok: false, reason: "permission", baseUrl };
      return { ok: true, baseUrl };
    }

    /** Saves one link and gives badge + notification feedback. Never throws. */
    async function performSave(input) {
      const data = input || {};
      const checked = S.validateSavableUrl(data.url);
      if (!checked.ok) {
        await flashBadge("error");
        await notify("savelink:error", "Can't save this page", checked.error);
        return { ok: false, reason: "invalid", error: checked.error };
      }

      const site = await resolveSite();
      if (!site.ok) {
        if (site.reason === "setup") {
          await flashBadge("setup");
          await notify(
            "savelink:setup",
            "Connect SaveLink",
            "Open SaveLink Saver's settings and enter your SaveLink address to start saving.",
          );
        } else {
          await flashBadge("permission");
          await notify(
            "savelink:permission",
            "Reconnect SaveLink",
            "SaveLink needs permission to access this site. Open settings and click Connect again.",
          );
        }
        return { ok: false, reason: site.reason };
      }

      const built = S.buildSavePayload({
        url: checked.url,
        title: data.title || "",
        tags: data.tags || [],
        note: data.note || "",
        groupId: data.groupId || null,
      });
      if (!built.ok) {
        await flashBadge("error");
        await notify("savelink:error", "Can't save this page", built.error);
        return { ok: false, reason: "invalid", error: built.error };
      }

      let response;
      try {
        response = await A.fetchJson(
          S.apiUrl(site.baseUrl, "/api/items"),
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(built.payload),
          },
          fetcher,
        );
      } catch (error) {
        await flashBadge("error");
        await notify(
          "savelink:error",
          "Couldn't save to SaveLink",
          "Couldn't reach SaveLink. Check that the site is online and the address is right.",
        );
        return { ok: false, reason: "network", error: String((error && error.message) || error) };
      }

      const outcome = S.interpretSaveResponse(response);
      if (outcome.ok) {
        const item = outcome.item || {};
        const itemId = typeof item.id === "string" ? item.id : "";
        const title = String(item.title || data.title || checked.url);
        if (outcome.alreadyExists) {
          await flashBadge("already");
          await notify(
            "savelink:already" + (itemId ? ":" + itemId : ""),
            "Already saved",
            '"' + S.truncate(title, 140) + '" is already in your SaveLink library.',
          );
        } else {
          await flashBadge("saved");
          await notify(
            "savelink:saved" + (itemId ? ":" + itemId : ""),
            "Saved to SaveLink",
            title,
          );
        }
        return { ok: true, alreadyExists: outcome.alreadyExists, item: outcome.item };
      }

      if (outcome.kind === "auth") {
        await flashBadge("signin");
        await notify(
          "savelink:signin",
          "Sign in to SaveLink",
          "Open SaveLink to sign in, then save this page again.",
        );
        return { ok: false, reason: "auth", error: outcome.error };
      }

      await flashBadge("error");
      await notify("savelink:error", "Couldn't save to SaveLink", outcome.error);
      return { ok: false, reason: outcome.kind || "error", error: outcome.error };
    }

    async function handleCommand(command) {
      if (command !== SAVE_COMMAND) return { ok: false, reason: "ignored" };
      const tab = await A.getActiveTab(adapter);
      if (!tab || !tab.url) {
        await flashBadge("error");
        await notify(
          "savelink:error",
          "Can't save this page",
          "Open a normal website (http or https) and try again.",
        );
        return { ok: false, reason: "invalid" };
      }
      return performSave({ url: tab.url, title: tab.title || "" });
    }

    async function handleContextMenuClick(info, tab) {
      const menuId = info && info.menuItemId;
      if (menuId === "savelink-save-link") {
        const url = info.linkUrl || info.pageUrl || (tab && tab.url) || "";
        return performSave({ url, title: "" });
      }
      if (menuId === "savelink-save-page") {
        const url = info.pageUrl || (tab && tab.url) || "";
        return performSave({ url, title: (tab && tab.title) || "" });
      }
      return { ok: false, reason: "ignored" };
    }

    async function handleNotificationClick(notificationId) {
      if (typeof notificationId !== "string" || !notificationId.startsWith("savelink:")) return;
      try {
        await adapter.notificationsClear(notificationId);
      } catch {
        // Notification may already be gone.
      }
      const rest = notificationId.slice("savelink:".length);
      const separator = rest.indexOf(":");
      const kind = separator >= 0 ? rest.slice(0, separator) : rest;
      const detail = separator >= 0 ? rest.slice(separator + 1) : "";

      if (kind === "setup" || kind === "permission") {
        try {
          await adapter.openOptions();
        } catch (error) {
          if (logger && typeof logger.warn === "function") {
            logger.warn("[savelink] could not open options:", error);
          }
        }
        return;
      }

      const baseUrl = await A.loadBaseUrl(adapter);
      if (!baseUrl) {
        try {
          await adapter.openOptions();
        } catch {
          // Nothing else to open.
        }
        return;
      }

      let target;
      if (kind === "signin") target = S.buildLoginUrl(baseUrl, "/app");
      else if ((kind === "saved" || kind === "already") && detail) target = S.buildItemUrl(baseUrl, detail);
      else target = S.buildItemUrl(baseUrl, "");

      try {
        await adapter.tabsCreate({ url: target });
      } catch (error) {
        if (logger && typeof logger.warn === "function") {
          logger.warn("[savelink] could not open tab:", error);
        }
      }
    }

    async function setupContextMenus() {
      try {
        await adapter.contextMenusRemoveAll();
      } catch (error) {
        if (logger && typeof logger.warn === "function") {
          logger.warn("[savelink] menu reset failed:", error);
        }
      }
      const create = (menu) =>
        adapter.contextMenusCreate(menu).catch((error) => {
          if (logger && typeof logger.warn === "function") {
            logger.warn("[savelink] menu create failed:", error);
          }
        });
      await create({
        id: "savelink-save-page",
        title: "Save page to SaveLink",
        contexts: ["page"],
      });
      await create({
        id: "savelink-save-link",
        title: "Save link to SaveLink",
        contexts: ["link"],
      });
    }

    function register() {
      chromeApi.runtime.onInstalled.addListener(() => {
        void setupContextMenus();
      });
      if (chromeApi.runtime.onStartup && chromeApi.runtime.onStartup.addListener) {
        chromeApi.runtime.onStartup.addListener(() => {
          void setupContextMenus();
        });
      }
      chromeApi.commands.onCommand.addListener((command) => {
        void handleCommand(command);
      });
      const menuApi = chromeApi.contextMenus || chromeApi.menus;
      if (menuApi && menuApi.onClicked && typeof menuApi.onClicked.addListener === "function") {
        menuApi.onClicked.addListener((info, tab) => {
          void handleContextMenuClick(info, tab);
        });
      }
      chromeApi.notifications.onClicked.addListener((notificationId) => {
        void handleNotificationClick(notificationId);
      });
    }

    return {
      adapter,
      resolveSite,
      performSave,
      handleCommand,
      handleContextMenuClick,
      handleNotificationClick,
      setupContextMenus,
      register,
      flashBadge,
    };
  }

  ext.createBackground = createBackground;

  if (!globalThis.__SAVELINK_TEST__) {
    const runtimeApi = globalThis.chrome || globalThis.browser;
    if (runtimeApi && runtimeApi.runtime && runtimeApi.runtime.id) {
      const instance = createBackground(runtimeApi);
      instance.register();
      ext.background = instance;
    }
  }
})();
