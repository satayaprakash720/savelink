/*
 * SaveLink Saver — options page.
 * Stores only the SaveLink site address and requests permission for that one
 * origin. The login session lives in the browser's cookie for that site.
 */
(function () {
  "use strict";

  const ext = globalThis.SaveLinkExt;
  const S = ext.shared;
  const A = ext.api;
  const adapter = ext.getAdapter();

  const byId = (id) => document.getElementById(id);

  let baseUrl = null;
  let busy = false;

  function setAlert(message) {
    const el = byId("alert");
    if (!el) return;
    el.textContent = message || "";
    el.hidden = !message;
  }

  function setStatus(message, tone) {
    const el = byId("status");
    if (!el) return;
    el.textContent = message || "";
    el.className = "status" + (tone ? " status-" + tone : "");
    el.hidden = !message;
  }

  function setActions() {
    const openButton = byId("open-site");
    const disconnectButton = byId("disconnect-button");
    if (openButton) openButton.hidden = !baseUrl;
    if (disconnectButton) disconnectButton.hidden = !baseUrl;
  }

  function setBusy(value) {
    busy = value;
    const connectButton = byId("connect-button");
    const disconnectButton = byId("disconnect-button");
    if (connectButton) {
      connectButton.disabled = value;
      connectButton.textContent = value ? "Connecting…" : "Connect";
    }
    if (disconnectButton) disconnectButton.disabled = value;
  }

  function detectShortcutLabel() {
    const label = byId("shortcut-label");
    if (!label) return;
    const platform = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || "";
    label.textContent = /mac/i.test(platform) ? "⌘⇧S" : "Ctrl+Shift+S";
  }

  async function refreshStatus(showAlertForMissingPermission) {
    setActions();
    if (!baseUrl) {
      setStatus("Enter your SaveLink address and click Connect to get started.", "");
      return;
    }

    const permitted = await A.hasSitePermission(adapter, baseUrl);
    if (!permitted) {
      setStatus(
        "Permission for " + baseUrl + " is missing. Click Connect to allow access to that site again.",
        "warn",
      );
      if (showAlertForMissingPermission) {
        setAlert("Your browser isn't allowing access to " + baseUrl + " right now.");
      }
      return;
    }

    let response;
    try {
      response = await A.fetchJson(S.apiUrl(baseUrl, "/api/me"), { method: "GET" });
    } catch {
      setStatus(
        "Saved address: " +
          baseUrl +
          ". Couldn't reach the site right now — check your connection; saving will work once it's back online.",
        "warn",
      );
      return;
    }

    const me = S.interpretMeResponse(response);
    if (me.connected) {
      setStatus("Connected as " + S.formatUserLabel(me.user) + " on " + baseUrl + ".", "ok");
      return;
    }
    if (me.reason === "signed-out") {
      setStatus(
        "Connected to " +
          baseUrl +
          ", but you're not signed in yet. Click Open SaveLink and sign in with Google, GitHub, or email — then come back here.",
        "info",
      );
      return;
    }
    if (me.reason === "wrong-site" || response.status === 200) {
      setStatus(
        "That address doesn't look like a SaveLink site. Check the address and click Connect again.",
        "error",
      );
      return;
    }
    setStatus(
      "SaveLink at " + baseUrl + " responded with an error (" + response.status + "). " + (me.error || ""),
      "warn",
    );
  }

  async function handleConnect(event) {
    event.preventDefault();
    if (busy) return;
    setAlert("");

    const input = byId("site-url");
    const checked = S.normalizeSiteUrl(input ? input.value : "");
    if (!checked.ok) {
      setAlert(checked.error);
      setStatus("", "");
      return;
    }
    const origin = checked.origin;
    const previousBase = baseUrl;

    setBusy(true);
    try {
      // Request permission immediately on the click gesture, for this origin only.
      let permitted = await A.hasSitePermission(adapter, origin);
      if (!permitted) {
        permitted = await A.requestSitePermission(adapter, origin);
      }
      if (!permitted) {
        setAlert(
          "Permission for " +
            origin +
            " wasn't granted. Click Connect again and choose Allow so the extension can save links there.",
        );
        setBusy(false);
        return;
      }

      // Verify the site actually looks like a SaveLink server before keeping it.
      let response = null;
      let networkError = false;
      try {
        response = await A.fetchJson(S.apiUrl(origin, "/api/me"), { method: "GET" });
      } catch {
        networkError = true;
      }

      if (response) {
        const me = S.interpretMeResponse(response);
        const wrongSite = me.reason === "wrong-site" || (response.status === 200 && !me.connected);
        if (wrongSite) {
          if (previousBase !== origin) await A.removeSitePermission(adapter, origin);
          setAlert(
            "That address doesn't look like a SaveLink site — /api/me didn't respond like SaveLink. Check the address and try again.",
          );
          setStatus("", "");
          if (!previousBase) {
            if (input) input.value = "";
            await A.clearBaseUrl(adapter);
            baseUrl = null;
            setActions();
          }
          setBusy(false);
          return;
        }
      }

      // Save the address; drop the old site permission if the site changed.
      if (previousBase && previousBase !== origin) {
        await A.removeSitePermission(adapter, previousBase);
      }
      await A.saveBaseUrl(adapter, origin);
      baseUrl = origin;
      if (input) input.value = origin;
      setActions();

      // Reflect the connection result immediately, without probing twice.
      if (networkError) {
        setStatus(
          "Saved address: " +
            origin +
            ". Couldn't reach the site right now — check your connection; saving will work once it's back online.",
          "warn",
        );
      } else {
        const me = S.interpretMeResponse(response);
        if (me.connected) {
          setStatus("Connected as " + S.formatUserLabel(me.user) + " on " + origin + ".", "ok");
        } else if (me.reason === "signed-out") {
          setStatus(
            "Connected to " +
              origin +
              ", but you're not signed in yet. Click Open SaveLink and sign in with Google, GitHub, or email — then come back here.",
            "info",
          );
        } else {
          setStatus(
            "SaveLink at " + origin + " responded with status " + response.status + ". " + (me.error || ""),
            "warn",
          );
        }
      }
    } catch {
      setAlert("Something went wrong while connecting. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDisconnect() {
    if (busy || !baseUrl) return;
    setAlert("");
    setBusy(true);
    try {
      await A.removeSitePermission(adapter, baseUrl);
      await A.clearBaseUrl(adapter);
      baseUrl = null;
      const input = byId("site-url");
      if (input) input.value = "";
      setActions();
      setStatus(
        "Disconnected. The site address was removed and the extension no longer has permission for that site.",
        "info",
      );
    } catch {
      setAlert("Couldn't disconnect cleanly. Remove the site permission from your browser's extension settings.");
    } finally {
      setBusy(false);
    }
  }

  async function handleOpenSite() {
    if (!baseUrl) return;
    setAlert("");
    try {
      await adapter.tabsCreate({ url: baseUrl });
    } catch {
      setAlert("Couldn't open a new tab. Open " + baseUrl + " manually to sign in.");
    }
  }

  async function init() {
    detectShortcutLabel();

    const form = byId("site-form");
    if (form) form.addEventListener("submit", handleConnect);
    const disconnectButton = byId("disconnect-button");
    if (disconnectButton) disconnectButton.addEventListener("click", handleDisconnect);
    const openButton = byId("open-site");
    if (openButton) openButton.addEventListener("click", handleOpenSite);

    baseUrl = await A.loadBaseUrl(adapter);
    const input = byId("site-url");
    if (baseUrl && input) input.value = baseUrl;
    await refreshStatus(false);

    // Re-check when the user comes back from signing in on the site tab.
    window.addEventListener("focus", () => {
      if (!busy && baseUrl) void refreshStatus(false);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    void init();
  }
})();
