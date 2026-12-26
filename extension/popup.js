/*
 * SaveLink Saver — toolbar popup.
 * Prefills the active tab, lets you add tags/note/destination, and saves.
 */
(function () {
  "use strict";

  const ext = globalThis.SaveLinkExt;
  const S = ext.shared;
  const A = ext.api;
  const adapter = ext.getAdapter();

  const byId = (id) => document.getElementById(id);
  const STATE_IDS = [
    "state-loading",
    "state-setup",
    "state-permission",
    "state-signedout",
    "state-error",
    "save-form",
  ];

  let baseUrl = null;
  let saving = false;

  function show(stateId) {
    for (const id of STATE_IDS) {
      const el = byId(id);
      if (el) el.hidden = id !== stateId;
    }
  }

  function setConnectionLabel(text, title) {
    const el = byId("connection-label");
    if (!el) return;
    el.textContent = text;
    el.title = title || text;
  }

  function showFormError(message) {
    const el = byId("form-error");
    if (!el) return;
    el.textContent = message;
    el.hidden = !message;
  }

  function showFormSuccess(message) {
    const el = byId("form-success");
    if (!el) return;
    el.textContent = message;
    el.hidden = !message;
  }

  function detectShortcutLabel() {
    const label = byId("shortcut-hint-label");
    if (!label) return;
    const platform = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || "";
    const isMac = /mac/i.test(platform);
    label.textContent = isMac ? "⌘⇧S" : "Ctrl+Shift+S";
  }

  async function loadGroups() {
    const select = byId("group-select");
    if (!select) return;
    // Keep "Just me" (""), reset any previously loaded groups.
    while (select.options.length > 1) select.remove(1);
    select.value = "";
    if (!baseUrl) return;
    try {
      const response = await A.fetchJson(S.apiUrl(baseUrl, "/api/groups"), { method: "GET" });
      const parsed = S.interpretGroupsResponse(response);
      if (!parsed.ok) return;
      for (const group of parsed.groups) {
        const option = document.createElement("option");
        option.value = group.id;
        option.textContent = group.name;
        select.appendChild(option);
      }
    } catch {
      // Groups are optional; saving to "Just me" still works.
    }
  }

  async function prepareForm() {
    showFormError("");
    showFormSuccess("");

    const tab = await A.getActiveTab(adapter);
    const urlInput = byId("url-input");
    const titleInput = byId("title-input");
    const tagsInput = byId("tags-input");
    const noteInput = byId("note-input");
    const tabUrl = tab && typeof tab.url === "string" ? tab.url : "";
    const tabTitle = tab && typeof tab.title === "string" ? tab.title : "";
    const checked = S.validateSavableUrl(tabUrl);

    if (urlInput) urlInput.value = checked.ok ? checked.url : "";
    if (titleInput) titleInput.value = checked.ok ? S.truncate(tabTitle, S.MAX_TITLE_LENGTH) : "";
    if (tagsInput) tagsInput.value = "";
    if (noteInput) noteInput.value = "";

    await loadGroups();
  }

  async function connect() {
    baseUrl = await A.loadBaseUrl(adapter);
    if (!baseUrl) {
      setConnectionLabel("Not connected");
      show("state-setup");
      return;
    }

    const permitted = await A.hasSitePermission(adapter, baseUrl);
    if (!permitted) {
      const originEl = byId("permission-origin");
      if (originEl) originEl.textContent = baseUrl;
      const permissionError = byId("permission-error");
      if (permissionError) permissionError.hidden = true;
      setConnectionLabel("Needs site permission");
      show("state-permission");
      return;
    }

    show("state-loading");
    setConnectionLabel("Checking…");

    let response;
    try {
      response = await A.fetchJson(S.apiUrl(baseUrl, "/api/me"), { method: "GET" });
    } catch {
      const errorText = byId("error-text");
      if (errorText) {
        errorText.textContent =
          "Couldn't reach " + baseUrl + ". Check your connection and that the site is online.";
      }
      setConnectionLabel("Can't reach site");
      show("state-error");
      return;
    }

    const me = S.interpretMeResponse(response);
    if (me.connected) {
      const user = me.user;
      const label = S.formatUserLabel(user);
      setConnectionLabel("Connected as " + (user.name || "SaveLink user"), label);
      await prepareForm();
      show("save-form");
      return;
    }

    if (me.reason === "signed-out") {
      const originEl = byId("signedout-origin");
      if (originEl) originEl.textContent = baseUrl;
      setConnectionLabel("Not signed in");
      show("state-signedout");
      return;
    }

    const errorText = byId("error-text");
    if (errorText) errorText.textContent = me.error || "SaveLink returned an unexpected response.";
    setConnectionLabel("Connection problem");
    show("state-error");
  }

  async function handleSave(event) {
    event.preventDefault();
    if (saving || !baseUrl) return;

    showFormError("");
    showFormSuccess("");

    const built = S.buildSavePayload({
      url: byId("url-input").value,
      title: byId("title-input").value,
      tags: byId("tags-input").value,
      note: byId("note-input").value,
      groupId: byId("group-select").value,
    });
    if (!built.ok) {
      showFormError(built.error);
      return;
    }

    const button = byId("save-button");
    saving = true;
    if (button) {
      button.disabled = true;
      button.textContent = "Saving…";
    }

    try {
      const response = await A.fetchJson(S.apiUrl(baseUrl, "/api/items"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(built.payload),
      });
      const outcome = S.interpretSaveResponse(response);

      if (outcome.ok) {
        const message = outcome.alreadyExists
          ? "Already saved — this link is already in your library."
          : built.payload.groupId
            ? "Saved to SaveLink."
            : "Saved to SaveLink (Just me).";
        showFormSuccess(message);
        A.showBadge(adapter, outcome.alreadyExists ? "already" : "saved").catch(() => {});
        return;
      }

      if (outcome.kind === "auth") {
        const originEl = byId("signedout-origin");
        if (originEl) originEl.textContent = baseUrl;
        setConnectionLabel("Not signed in");
        show("state-signedout");
        return;
      }

      showFormError(outcome.error);
    } catch {
      showFormError("Couldn't reach SaveLink. Check your connection and try again.");
    } finally {
      saving = false;
      if (button) {
        button.disabled = false;
        button.textContent = "Save to SaveLink";
      }
    }
  }

  async function handleSignIn() {
    if (!baseUrl) return;
    const url = S.buildLoginUrl(baseUrl, "/app");
    try {
      await adapter.tabsCreate({ url });
      window.close();
    } catch {
      showFormError("Couldn't open the sign-in page. Open " + baseUrl + " in a new tab instead.");
      const errorText = byId("error-text");
      if (errorText) errorText.textContent = "Couldn't open a new tab. Open " + baseUrl + " to sign in.";
      show("state-error");
    }
  }

  async function handleGrantPermission() {
    const originEl = byId("permission-origin");
    const origin = baseUrl || (originEl && originEl.textContent) || "";
    if (!origin) return;
    const permissionError = byId("permission-error");
    if (permissionError) permissionError.hidden = true;
    // Call the permission request immediately on the click gesture.
    const granted = await A.requestSitePermission(adapter, origin);
    if (!granted) {
      if (permissionError) {
        permissionError.textContent =
          "Permission wasn't granted. Click Connect site and choose Allow to continue.";
        permissionError.hidden = false;
      }
      return;
    }
    await connect();
  }

  async function handleOpenOptions() {
    try {
      await adapter.openOptions();
      window.close();
    } catch {
      // Leaving the popup open is fine if options can't be opened.
    }
  }

  function init() {
    detectShortcutLabel();

    const bind = (id, eventName, handler) => {
      const el = byId(id);
      if (el) el.addEventListener(eventName, handler);
    };

    bind("open-options", "click", handleOpenOptions);
    bind("setup-open-options", "click", handleOpenOptions);
    bind("error-open-options", "click", handleOpenOptions);
    bind("permission-open-options", "click", handleOpenOptions);
    bind("grant-permission", "click", handleGrantPermission);
    bind("signin-button", "click", handleSignIn);
    bind("signedout-check", "click", connect);
    bind("retry-button", "click", connect);
    bind("save-form", "submit", handleSave);

    void connect();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
