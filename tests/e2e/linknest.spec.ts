import { expect, test, type Locator, type Page } from "@playwright/test";

const PORT = process.env.E2E_PORT ?? "3100";
const BASE_URL = process.env.E2E_BASE_URL ?? `http://127.0.0.1:${PORT}`;
const PASSWORD = "testpass1234";

let counter = 0;
function uid(prefix: string): string {
  counter += 1;
  return `${prefix}-${Date.now().toString(36)}-${counter}`;
}

function emailFor(prefix: string): string {
  return `${uid(prefix)}@example.test`;
}

function fixtureUrl(kind: "article" | "video" | "burmese", query = ""): string {
  return `${BASE_URL}/api/test-fixtures/${kind}${query ? `?${query}` : ""}`;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function itemUrlPattern(itemId: string): RegExp {
  return new RegExp(`/app/item/${escapeRegExp(itemId)}$`);
}

async function signup(
  page: Page,
  name: string,
  email: string,
  username?: string,
): Promise<{ username: string }> {
  await page.goto("/signup");
  await page.getByTestId("name-input").fill(name);
  if (username) await page.getByTestId("username-input").fill(username);
  await page.getByTestId("email-input").fill(email);
  await page.getByTestId("password-input").fill(PASSWORD);
  await page.getByTestId("confirm-password-input").fill(PASSWORD);
  const [response] = await Promise.all([
    page.waitForResponse(
      (candidate) =>
        candidate.url().endsWith("/api/auth/signup") &&
        candidate.request().method() === "POST",
    ),
    page.getByTestId("auth-submit").click(),
  ]);
  expect(response.status()).toBe(201);
  const data = (await response.json()) as { user?: { username?: string } };
  const createdUsername = data.user?.username ?? "";
  expect(createdUsername).toMatch(/^[a-z0-9][a-z0-9_.-]{2,29}$/);
  await page.waitForURL(/\/app\/?$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(name.split(" ")[0]);
  return { username: createdUsername };
}

/** Fills the QuickAdd form on the current page and waits for the item page. */
async function quickAdd(page: Page, url: string, note?: string): Promise<string> {
  const form = page.locator(".quick-add").first();
  await form.getByTestId("link-url-input").fill(url);
  if (note) {
    const toggle = form.getByRole("button", { name: /Add a note/i });
    if (await toggle.isVisible().catch(() => false)) {
      await toggle.click();
    }
    await form.getByTestId("link-note-input").fill(note);
  }
  const [response] = await Promise.all([
    page.waitForResponse(
      (candidate) =>
        candidate.url().endsWith("/api/items") && candidate.request().method() === "POST",
      { timeout: 45_000 },
    ),
    form.getByTestId("save-link-button").click(),
  ]);
  if (!response.ok()) {
    throw new Error(`Saving the link failed (${response.status()}): ${await response.text()}`);
  }
  await page.waitForURL(/\/app\/item\/[0-9a-f-]+$/i, { timeout: 45_000 });
  return page.url().split("/").pop() as string;
}

/** Fills the library search box and waits for the corresponding API response. */
async function searchLibrary(page: Page, query: string): Promise<void> {
  await Promise.all([
    page.waitForResponse((candidate) => {
      if (!candidate.url().includes("/api/items?")) return false;
      if (candidate.request().method() !== "GET") return false;
      return new URL(candidate.url()).searchParams.get("q") === query;
    }),
    page.getByTestId("library-search-input").fill(query),
  ]);
}

function detailStatus(page: Page) {
  return page.locator(".detail-badges .status-pill");
}

async function dismissToasts(page: Page): Promise<void> {
  const closeButtons = page.locator(".toast-close");
  while ((await closeButtons.count()) > 0) {
    await closeButtons.first().click();
  }
  await expect(page.getByTestId("toast")).toHaveCount(0);
}

/** Sends a message in the Nest assistant panel and waits for the API reply. */
async function askNest(page: Page, message: string, trigger?: Locator): Promise<void> {
  if (trigger) {
    const [response] = await Promise.all([
      page.waitForResponse(
        (candidate) =>
          candidate.url().endsWith("/api/chat") && candidate.request().method() === "POST",
        { timeout: 45_000 },
      ),
      trigger.click(),
    ]);
    if (!response.ok()) {
      throw new Error(`Assistant request failed (${response.status()}): ${await response.text()}`);
    }
  } else {
    await page.getByTestId("assistant-input").fill(message);
    const [response] = await Promise.all([
      page.waitForResponse(
        (candidate) =>
          candidate.url().endsWith("/api/chat") && candidate.request().method() === "POST",
        { timeout: 45_000 },
      ),
      page.getByTestId("assistant-send").click(),
    ]);
    if (!response.ok()) {
      throw new Error(`Assistant request failed (${response.status()}): ${await response.text()}`);
    }
  }
  await expect(page.getByTestId("assistant-loading")).toHaveCount(0);
}

/** Asserts a toast sits in the top-right corner of the current viewport. */
async function expectToastAtTopRight(page: Page, text: string | RegExp): Promise<Locator> {
  const toast = page.getByTestId("toast").filter({ hasText: text }).last();
  await expect(toast).toBeVisible();
  const viewport = page.viewportSize();
  if (!viewport) throw new Error("Playwright viewport is not set");

  await expect(async () => {
    const box = await toast.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.y).toBeLessThan(110);
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeGreaterThan(viewport.width - 32);
    expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width);
    expect(box!.y + box!.height).toBeLessThan(viewport.height / 2);
  }).toPass({ timeout: 5_000 });

  return toast;
}

test("landing page loads and private pages redirect to login", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(/SaveLink/);
  await expect(page.getByRole("link", { name: "SaveLink home" }).first()).toBeVisible();
  const hero = page.getByRole("heading", { level: 1 });
  await expect(hero).toContainText("Save the link.");
  await expect(hero).toContainText("Keep the idea.");
  await expect(page.getByRole("link", { name: /Start saving links/i })).toBeVisible();

  // The production E2E server has no public demo flag, so the shortcut is hidden.
  await page.goto("/app/library");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByTestId("auth-submit")).toBeVisible();
  await expect(page.getByTestId("demo-login-button")).toHaveCount(0);

  await page.goto("/app");
  await expect(page).toHaveURL(/\/login$/);
});

test("account: choose an @username at signup and change it from Friends", async ({
  page,
  browser,
}) => {
  const { username } = await signup(page, "Harry Potter", emailFor("handle"), "@Harry");
  expect(username).toBe("harry");

  await page.goto("/app/friends");
  await expect(page.getByTestId("own-username")).toContainText("@harry");
  await page.getByTestId("edit-username-button").click();
  await page.getByTestId("own-username-input").fill("@Harry_Wizard");
  const [patchResponse] = await Promise.all([
    page.waitForResponse(
      (candidate) =>
        candidate.url().endsWith("/api/account/username") &&
        candidate.request().method() === "PATCH",
    ),
    page.getByTestId("save-username-button").click(),
  ]);
  expect(patchResponse.status()).toBe(200);
  await expect(page.getByTestId("own-username")).toContainText("@harry_wizard");
  await page.reload();
  await expect(page.getByTestId("own-username")).toContainText("@harry_wizard");

  // The chosen username also works for login, with or without the @.
  const loginResponse = await page.request.post("/api/auth/login", {
    data: { email: "@harry_wizard", password: PASSWORD },
  });
  expect(loginResponse.status()).toBe(200);

  // A second account cannot claim a username that is already taken.
  const otherContext = await browser.newContext({ baseURL: BASE_URL });
  try {
    const otherPage = await otherContext.newPage();
    await otherPage.goto("/signup");
    await otherPage.getByTestId("name-input").fill("Other Wizard");
    await otherPage.getByTestId("username-input").fill("@harry_wizard");
    await otherPage.getByTestId("email-input").fill(emailFor("handle-taken"));
    await otherPage.getByTestId("password-input").fill(PASSWORD);
    await otherPage.getByTestId("confirm-password-input").fill(PASSWORD);
    await otherPage.getByTestId("auth-submit").click();
    await expect(otherPage.locator(".form-alert")).toContainText(/already taken/i);
    await expect(otherPage).toHaveURL(/\/signup$/);
  } finally {
    await otherContext.close();
  }
});

test("article: save, summarize, edit, note, refresh, search and delete", async ({ page }) => {
  const address = emailFor("reader");
  await signup(page, "Reader One", address);

  const itemId = await quickAdd(page, fixtureUrl("article"), "Read before the next study week");

  await expect(page.getByTestId("item-title")).toHaveText("Deep Work: How Focus Builds Better Results");
  await expect(detailStatus(page)).toContainText("Summary ready");
  await expect(page.getByTestId("summary-text")).toContainText("Deep work is the ability to focus");
  await expect(page.getByTestId("key-points").locator("li").first()).toBeVisible();
  await expect(page.getByTestId("note-input")).toHaveValue("Read before the next study week");
  await expect(page.locator(".detail-badges")).toContainText("Just me");

  // Edit title and keywords.
  await page.getByTestId("edit-item-button").click();
  await page.getByTestId("edit-title-input").fill("My deep work checklist");
  await page.getByTestId("edit-keywords-input").fill("focus routine, attention, notebook, study");
  const [editResponse] = await Promise.all([
    page.waitForResponse(
      (candidate) =>
        candidate.url().endsWith(`/api/items/${itemId}`) && candidate.request().method() === "PATCH",
    ),
    page.getByTestId("save-edit-button").click(),
  ]);
  expect(editResponse.ok()).toBe(true);
  await expect(page.getByTestId("item-title")).toHaveText("My deep work checklist");
  await expect(page.locator(".keywords-panel .tag-cloud")).toContainText("notebook");
  await expect(page.getByTestId("edit-title-input")).toHaveCount(0);

  // Save a note.
  await page.getByTestId("note-input").fill("Re-read on Sunday morning.");
  const [noteResponse] = await Promise.all([
    page.waitForResponse(
      (candidate) =>
        candidate.url().endsWith(`/api/items/${itemId}`) && candidate.request().method() === "PATCH",
    ),
    page.getByTestId("save-note-button").click(),
  ]);
  expect(noteResponse.ok()).toBe(true);

  // Everything survives a reload.
  await page.reload();
  await expect(page.getByTestId("item-title")).toHaveText("My deep work checklist");
  await expect(page.getByTestId("note-input")).toHaveValue("Re-read on Sunday morning.");
  await expect(page.locator(".keywords-panel .tag-cloud")).toContainText("focus routine");

  // Refresh re-runs extraction without clobbering custom title, keywords or note.
  const [refreshResponse] = await Promise.all([
    page.waitForResponse(
      (candidate) =>
        candidate.url().endsWith(`/api/items/${itemId}/reprocess`) &&
        candidate.request().method() === "POST",
    ),
    page.getByTestId("refresh-item-button").click(),
  ]);
  expect(refreshResponse.ok()).toBe(true);
  await expect(detailStatus(page)).toContainText("Summary ready");
  await expect(page.getByTestId("item-title")).toHaveText("My deep work checklist");
  await expect(page.locator(".keywords-panel .tag-cloud")).toContainText("focus routine");
  await expect(page.getByTestId("note-input")).toHaveValue("Re-read on Sunday morning.");

  // Search the library.
  await page.goto("/app/library");
  await expect(page.getByTestId("item-card")).toHaveCount(1);

  await searchLibrary(page, "notebook");
  await expect(page.locator(".library-count")).toContainText("1 link");
  await expect(page.getByTestId("item-card")).toContainText("My deep work checklist");

  await searchLibrary(page, "zzzznothingmatches");
  await expect(page.getByTestId("library-empty-results")).toBeVisible();
  await expect(page.getByTestId("item-card")).toHaveCount(0);

  await searchLibrary(page, "attention");
  await expect(page.getByTestId("item-card")).toContainText("My deep work checklist");
  await expect(page.locator(".search-mode")).toContainText("Keyword search");

  // Delete the link and confirm it is gone.
  await page.goto(`/app/item/${itemId}`);
  await page.getByTestId("delete-item-button").click();
  const [deleteResponse] = await Promise.all([
    page.waitForResponse(
      (candidate) =>
        candidate.url().endsWith(`/api/items/${itemId}`) &&
        candidate.request().method() === "DELETE",
    ),
    page.getByTestId("confirm-delete-item").click(),
  ]);
  expect(deleteResponse.ok()).toBe(true);
  await page.waitForURL(/\/app\/library$/);

  await page.goto("/app/library");
  await expect(page.getByTestId("item-card")).toHaveCount(0);
  await expect(page.getByText("Nothing saved here yet")).toBeVisible();
  const missing = await page.goto(`/app/item/${itemId}`);
  expect(missing?.status()).toBe(404);
});

test("video: partial summary is completed with a pasted transcript and becomes searchable", async ({
  page,
}) => {
  await signup(page, "Video Learner", emailFor("video"));
  const itemId = await quickAdd(page, fixtureUrl("video"));

  await expect(page.getByTestId("item-title")).toHaveText("Simple Sourdough Bread at Home");
  await expect(detailStatus(page)).toContainText("Basic summary");
  await expect(page.getByTestId("summary-text")).toContainText("sourdough");
  await expect(page.locator(".help-head")).toContainText("title and description");
  await expect(page.getByTestId("toggle-transcript-form")).toBeVisible();
  await expect(page.getByTestId("transcript-input")).toHaveCount(0);
  await expect(page.getByTestId("recap-panel")).toHaveCount(0);

  // The transcript form is collapsed for a partial summary until requested.
  await page.getByTestId("toggle-transcript-form").click();
  const transcript = [
    "Today we bake a country sourdough loaf using a bubbly levain starter and a hot Dutch oven.",
    "First, feed the starter in the morning so it rises and smells mildly tangy before mixing the dough.",
    "Mix flour, water, and salt, then let the dough rest so the gluten relaxes.",
    "Shape the loaf gently, place it in a floured basket, and chill it overnight.",
    "Bake it covered for twenty minutes, then uncover it until the crust is deep brown and crisp.",
    "Let the loaf cool on a wire rack for an hour before slicing it with a bread knife.",
    "Store any leftover slices cut-side down so the sourdough crust stays crisp for breakfast.",
  ].join(" ");
  await page.getByTestId("transcript-input").fill(transcript);
  const [transcriptResponse] = await Promise.all([
    page.waitForResponse(
      (candidate) =>
        candidate.url().endsWith(`/api/items/${itemId}/transcript`) &&
        candidate.request().method() === "POST",
    ),
    page.getByTestId("summarize-transcript-button").click(),
  ]);
  expect(transcriptResponse.ok()).toBe(true);

  await expect(detailStatus(page)).toContainText("Summary ready");
  await expect(page.getByTestId("summary-text")).toContainText("levain");
  await expect(page.getByTestId("toggle-transcript-form")).toHaveCount(0);
  await expect(page.locator(".detail-status-note")).toHaveCount(0);

  // Open the transcript disclosure and verify it is stored.
  await page.locator(".transcript-panel summary").click();
  await expect(page.getByTestId("transcript-text")).toBeVisible();
  await expect(page.getByTestId("transcript-text")).toContainText("chill it overnight");
  await expect(page.locator(".transcript-summary-title")).toContainText("Pasted transcript");

  // Summary and transcript persist across reloads.
  await page.reload();
  await expect(detailStatus(page)).toContainText("Summary ready");
  await expect(page.getByTestId("summary-text")).toContainText("levain");

  // Long-video recap is generated on demand, in detailed or short form.
  await expect(page.getByTestId("recap-panel")).toBeVisible();
  await expect(page.getByTestId("recap-result")).toHaveCount(0);
  const [detailedRecapResponse] = await Promise.all([
    page.waitForResponse(
      (candidate) =>
        candidate.url().endsWith(`/api/items/${itemId}/brief`) &&
        candidate.request().method() === "POST",
    ),
    page.getByTestId("recap-detailed-button").click(),
  ]);
  expect(detailedRecapResponse.ok()).toBe(true);
  const detailedResult = page.getByTestId("recap-result");
  await expect(detailedResult).toHaveAttribute("data-recap-length", "detailed");
  await expect(detailedResult).toHaveAttribute("data-recap-source", "local");
  await expect(page.getByTestId("recap-tldr")).toContainText("country sourdough loaf");
  await expect(page.getByTestId("recap-points").locator("li")).toHaveCount(5);
  await expect(detailedResult).toContainText("Built-in recap");

  const [shortRecapResponse] = await Promise.all([
    page.waitForResponse(
      (candidate) =>
        candidate.url().endsWith(`/api/items/${itemId}/brief`) &&
        candidate.request().method() === "POST",
    ),
    page.getByTestId("recap-short-button").click(),
  ]);
  expect(shortRecapResponse.ok()).toBe(true);
  await expect(page.getByTestId("recap-result")).toHaveAttribute("data-recap-length", "short");
  await expect(page.getByTestId("recap-points").locator("li")).toHaveCount(3);
  await expect(page.getByTestId("recap-short-button")).toHaveAttribute("aria-pressed", "true");

  // A phrase that only appears in the later transcript is searchable.
  await page.goto("/app/library");
  await searchLibrary(page, "overnight");
  await expect(page.locator(".library-count")).toContainText("1 link");
  await expect(page.getByTestId("item-card")).toHaveCount(1);
  await expect(page.getByTestId("item-card")).toContainText("Simple Sourdough Bread at Home");
});

test("direct video: plays inline with the original link kept as fallback", async ({ page }) => {
  await signup(page, "Inline Viewer", emailFor("inline"));
  const directUrl = `${BASE_URL}/api/test-fixtures/sample.mp4`;
  await quickAdd(page, directUrl);

  const player = page.getByTestId("inline-video");
  await expect(player).toBeVisible();
  await expect(player).toHaveAttribute("src", directUrl);
  await expect(player).toHaveJSProperty("controls", true);
  await expect(page.getByTestId("inline-player")).toHaveCount(0);
  await expect(page.getByTestId("open-original-link")).toHaveAttribute("href", directUrl);
  await expect(page.locator(".media-fallback a")).toHaveAttribute("href", directUrl);
});

test("Nest assistant: library answers, picks, recaps and saving a link in chat", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await signup(page, "Nest Tester", emailFor("nest"));
  await page.goto("/app");

  // Empty-library greeting and starter suggestions.
  await page.getByTestId("assistant-launcher").click();
  await expect(page.getByTestId("assistant-panel")).toBeVisible();
  await expect(page.getByTestId("assistant-reply").first()).toContainText("I'm Nest");
  await expect(page.getByTestId("assistant-suggestion").first()).toBeVisible();
  await askNest(page, "Hello");
  await expect(page.getByTestId("assistant-reply").last()).toContainText("I'm Nest");
  await page.getByTestId("assistant-close").click();
  await expect(page.getByTestId("assistant-panel")).toHaveCount(0);

  // Save one article, then ask for high-value picks from the library.
  const articleId = await quickAdd(page, fixtureUrl("article"));
  await expect(detailStatus(page)).toContainText("Summary ready");
  await dismissToasts(page);

  await page.getByTestId("assistant-launcher").click();
  await askNest(page, "Premium picks for focus");
  const picksReply = page.getByTestId("assistant-reply").last();
  await expect(picksReply).toContainText("Premium picks for “focus” from your library.");
  await expect(picksReply.getByTestId("assistant-item-link")).toHaveCount(1);
  await expect(picksReply.getByTestId("assistant-item-link")).toContainText(
    "Deep Work: How Focus Builds Better Results",
  );
  await expect(picksReply.getByTestId("assistant-item-link")).toHaveAttribute(
    "href",
    `/app/item/${articleId}`,
  );

  // A suggestion chip asks for a recap of that saved item.
  const recapChip = picksReply.getByTestId("assistant-suggestion").filter({ hasText: "Summarize focus" });
  await askNest(page, "", recapChip);
  const recapReply = page.getByTestId("assistant-reply").last();
  await expect(recapReply).toContainText("Deep work is the ability to focus");
  await expect(recapReply.getByTestId("assistant-item-link")).toHaveCount(1);

  // Pasting a URL with "save" saves the link straight from chat.
  await askNest(page, `save ${fixtureUrl("video")}`);
  const savedReply = page.getByTestId("assistant-reply").last();
  await expect(savedReply).toContainText("Saved “Simple Sourdough Bread at Home” to your library.");
  await expect(savedReply.getByTestId("assistant-item-link")).toContainText(
    "Simple Sourdough Bread at Home",
  );
  await page.getByTestId("assistant-close").click();

  await page.goto("/app/library");
  await expect(page.getByTestId("item-card")).toHaveCount(2);

  // On a phone the panel fits above the bottom navigation and inside the viewport.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId("assistant-launcher").click();
  const panel = page.getByTestId("assistant-panel");
  await expect(panel).toBeVisible();
  const panelBox = await panel.boundingBox();
  const navBox = await page.locator(".bottom-nav").boundingBox();
  expect(panelBox).not.toBeNull();
  expect(navBox).not.toBeNull();
  expect(panelBox!.x).toBeGreaterThanOrEqual(0);
  expect(panelBox!.y).toBeGreaterThanOrEqual(0);
  expect(panelBox!.x + panelBox!.width).toBeLessThanOrEqual(390);
  expect(panelBox!.y + panelBox!.height).toBeLessThanOrEqual(navBox!.y);
  await expect(page.getByTestId("assistant-input")).toBeVisible();
});

test("Nest learning coach: builds a knowledge check-in from Home and the library", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await signup(page, "Coach Tester", emailFor("coach"));
  await page.goto("/app");

  // The Home callout opens Nest and sends the UI design prompt.
  const callout = page.getByTestId("home-coach-callout");
  await expect(callout).toBeVisible();
  await askNest(page, "", callout.getByTestId("coach-callout-cta"));

  // With an empty library the check-in stays honest and maps a starter path.
  const emptyCoach = page.getByTestId("assistant-reply").last().getByTestId("assistant-coach");
  await expect(emptyCoach).toBeVisible();
  await expect(emptyCoach).toContainText("UI design");
  await expect(emptyCoach.getByTestId("assistant-coach-level")).toHaveText("Starting out");
  await expect(emptyCoach.getByTestId("assistant-coach-stats")).toContainText("0");
  await expect(emptyCoach.getByTestId("assistant-coach-next-steps")).toContainText(
    "Save one trusted beginner guide on UI design",
  );
  await expect(page.getByTestId("assistant-reply").last()).toContainText(
    "nothing on it is saved yet",
  );
  // E2E runs with ASSISTANT_WEB_SEARCH=false, so no web picks are shown.
  await expect(page.getByTestId("assistant-reply").last().getByTestId("assistant-picks")).toHaveCount(
    0,
  );
  await expect(emptyCoach.getByTestId("assistant-coach-notes")).toHaveCount(0);
  await page.getByTestId("assistant-close").click();

  // Save a matching link with a personal note, then ask Nest from chat.
  const articleId = await quickAdd(
    page,
    fixtureUrl("article"),
    "My focus notes: deep work and attention are the core ideas. I still need to practise a daily routine.",
  );
  await expect(detailStatus(page)).toContainText("Summary ready");
  await dismissToasts(page);
  await page.goto("/app");
  await page.getByTestId("assistant-launcher").click();
  await askNest(page, "I want to improve my knowledge in focus");

  const reply = page.getByTestId("assistant-reply").last();
  const coach = reply.getByTestId("assistant-coach");
  await expect(coach).toBeVisible();
  await expect(coach).toContainText("Focus");
  await expect(coach).toContainText("Building momentum");
  await expect(coach.getByTestId("assistant-coach-stats")).toContainText("Saved items");
  await expect(coach.getByTestId("assistant-coach-stats")).toContainText("Your notes");
  await expect(coach.getByTestId("assistant-coach-notes")).toContainText("deep work and attention");
  await expect(coach.getByTestId("assistant-coach-strengths")).toContainText("you wrote about this");
  await expect(reply.getByTestId("assistant-item-link")).toContainText(
    "Deep Work: How Focus Builds Better Results",
  );
  await expect(reply.getByTestId("assistant-item-link")).toHaveAttribute(
    "href",
    `/app/item/${articleId}`,
  );
});

test("Ask Your Nest: answers from saved links with clickable sources and stays honest on misses", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await signup(page, "Ask Link Owner", emailFor("asklinks"));
  const itemId = await quickAdd(
    page,
    fixtureUrl("article"),
    "My note: attention residue makes work feel harder. Protect attention with one ninety minute focus block.",
  );
  await expect(detailStatus(page)).toContainText("Summary ready");

  await page.getByTestId("assistant-launcher").click();
  await expect(page.getByTestId("assistant-panel")).toBeVisible();
  await expect(page.getByTestId("assistant-panel")).toContainText("Links & videos");
  await expect(page.getByTestId("assistant-input")).toHaveAttribute(
    "placeholder",
    /Ask about your saved links and videos/,
  );

  // Local extractive answer grounded in the saved link's note (no API key in E2E).
  await askNest(page, "What is attention residue?");
  const reply = page.getByTestId("assistant-reply").last();
  await expect(reply).toContainText("attention residue");
  await expect(reply).toContainText("[S1]");
  const sources = reply.getByTestId("assistant-sources");
  await expect(sources).toBeVisible();
  const source = sources.getByTestId("assistant-source").first();
  await expect(source).toHaveAttribute("data-source-kind", "item");
  const sourceLink = source.getByTestId("assistant-source-item");
  await expect(sourceLink).toContainText("Deep Work: How Focus Builds Better Results");
  await expect(sourceLink).toHaveAttribute("href", `/app/item/${itemId}`);

  // A question nothing in the library answers stays honest and shows no sources.
  await askNest(page, "What is the recipe for chocolate cake?");
  const missReply = page.getByTestId("assistant-reply").last();
  await expect(missReply).toContainText("couldn't find anything");
  await expect(missReply.getByTestId("assistant-source")).toHaveCount(0);
  await page.getByTestId("assistant-close").click();
  await expect(page.getByTestId("assistant-panel")).toHaveCount(0);
});

test("Myanmar article: Burmese summary and Myanmar-language search work", async ({ page }) => {
  await signup(page, "Myanmar Reader", emailFor("myanmar"));
  await quickAdd(page, fixtureUrl("burmese"));

  await expect(page.getByTestId("item-title")).toHaveText("အောင်မြင်မှုအတွက် စာအုပ်ဖတ်ခြင်း");
  await expect(detailStatus(page)).toContainText("Summary ready");
  await expect(page.getByTestId("summary-text")).toContainText("စာအုပ်ဖတ်ခြင်း");
  await expect(page.getByTestId("key-points").locator("li").first()).toBeVisible();

  await page.goto("/app/library");
  await expect(page.getByTestId("item-card")).toContainText("စာအုပ်ဖတ်ခြင်း");

  await searchLibrary(page, "စာအုပ်");
  await expect(page.locator(".library-count")).toContainText("1 link");
  await expect(page.getByTestId("item-card")).toHaveCount(1);
  await expect(page.getByTestId("item-card")).toContainText("အောင်မြင်မှုအတွက် စာအုပ်ဖတ်ခြင်း");

  await searchLibrary(page, "မှတ်စုစာအုပ်");
  await expect(page.locator(".library-count")).toContainText("1 link");
  await expect(page.getByTestId("item-card")).toHaveCount(1);

  await searchLibrary(page, "sourdough bread recipe");
  await expect(page.getByTestId("library-empty-results")).toBeVisible();

  // PWA share-target style query string pre-fills the QuickAdd form.
  const shared = fixtureUrl("article", "shared=1");
  await page.goto(`/app?url=${encodeURIComponent(shared)}&title=Shared%20link`);
  await expect(page.locator(".share-banner")).toContainText("We caught this link");
  await expect(page.getByTestId("link-url-input")).toHaveValue(shared);
});

test("groups: invite codes, shared visibility, permissions, removal and deletion", async ({
  browser,
}) => {
  const ownerContext = await browser.newContext({ baseURL: BASE_URL });
  const friendContext = await browser.newContext({ baseURL: BASE_URL });
  const ownerPage = await ownerContext.newPage();
  const friendPage = await friendContext.newPage();

  try {
    const suffix = uid("grp");
    const groupName = `Study Circle ${suffix}`;
    const renamedGroup = `${groupName} Club`;
    const cohort = uid("cohort");

    // Owner signs up and creates a group.
    await signup(ownerPage, "Owner Ada", emailFor("owner"));
    await ownerPage.goto("/app/groups");
    await ownerPage.getByTestId("group-name-input").fill(groupName);
    await ownerPage.getByTestId("create-group-button").click();
    await ownerPage.waitForURL(/\/app\/groups\/[0-9a-f-]+$/i);
    const groupId = ownerPage.url().split("/").pop() as string;
    const inviteCode = (await ownerPage.getByTestId("group-invite-code").innerText()).trim();
    expect(inviteCode).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);

    // Owner renames the group.
    await ownerPage.getByRole("button", { name: "Rename group" }).click();
    await ownerPage.getByTestId("group-rename-input").fill(renamedGroup);
    const [renameResponse] = await Promise.all([
      ownerPage.waitForResponse(
        (candidate) =>
          candidate.url().endsWith(`/api/groups/${groupId}`) &&
          candidate.request().method() === "PATCH",
      ),
      ownerPage.getByTestId("save-group-name").click(),
    ]);
    expect(renameResponse.ok()).toBe(true);
    await expect(ownerPage.locator(".group-hero h1")).toHaveText(renamedGroup);

    // Owner adds a shared link to the group.
    const ownerItemId = await quickAdd(ownerPage, fixtureUrl("article", `cohort=${cohort}`));
    await expect(ownerPage.locator(".detail-badges")).toContainText(renamedGroup);
    await expect(detailStatus(ownerPage)).toContainText("Summary ready");
    await expect(ownerPage.getByTestId("summary-text")).toContainText("Deep work is the ability");

    // Owner also saves a private link on their home page.
    await ownerPage.goto("/app");
    const ownerPrivateId = await quickAdd(
      ownerPage,
      fixtureUrl("article", `cohort=${cohort}&owner=private`),
      "Just for me",
    );
    await expect(ownerPage.locator(".detail-badges")).toContainText("Just me");

    // Friend signs up and joins with the invite code (typed in lowercase).
    await signup(friendPage, "Friend Maya", emailFor("friend"));
    await friendPage.goto("/app/groups");
    await expect(friendPage.getByText("No groups yet")).toBeVisible();
    await friendPage.getByTestId("invite-code-input").fill(inviteCode.toLowerCase());
    const [joinResponse] = await Promise.all([
      friendPage.waitForResponse(
        (candidate) =>
          candidate.url().endsWith("/api/groups/join") && candidate.request().method() === "POST",
      ),
      friendPage.getByTestId("join-group-button").click(),
    ]);
    expect(joinResponse.ok()).toBe(true);
    await friendPage.waitForURL(new RegExp(`/app/groups/${escapeRegExp(groupId)}$`));
    await expect(friendPage.locator(".group-hero h1")).toHaveText(renamedGroup);
    await expect(friendPage.getByTestId("item-card")).toHaveCount(1);
    await expect(friendPage.getByTestId("item-card")).toContainText(
      "Deep Work: How Focus Builds Better Results",
    );

    // Friend can read the owner's group link but cannot edit, delete, refresh or note it.
    await friendPage.getByTestId("item-card").locator("a.item-card-main").click();
    await friendPage.waitForURL(itemUrlPattern(ownerItemId));
    await expect(friendPage.getByTestId("summary-text")).toContainText("Deep work is the ability");
    await expect(friendPage.getByTestId("edit-item-button")).toHaveCount(0);
    await expect(friendPage.getByTestId("delete-item-button")).toHaveCount(0);
    await expect(friendPage.getByTestId("refresh-item-button")).toHaveCount(0);
    await expect(friendPage.getByTestId("note-input")).toHaveCount(0);
    await expect(friendPage.locator(".note-readonly")).toBeVisible();

    // The owner's private link stays invisible: page and API both return 404.
    const privatePageResponse = await friendPage.goto(`/app/item/${ownerPrivateId}`);
    expect(privatePageResponse?.status()).toBe(404);
    const privateApiResponse = await friendPage.request.get(`/api/items/${ownerPrivateId}`);
    expect(privateApiResponse.status()).toBe(404);

    // Friend adds a group link and can edit it because they added it.
    await friendPage.goto(`/app/groups/${groupId}`);
    const friendItemId = await quickAdd(
      friendPage,
      fixtureUrl("article", `cohort=${cohort}&from=friend`),
      "Maya's weekend pick",
    );
    await expect(friendPage.locator(".detail-badges")).toContainText(renamedGroup);
    await expect(friendPage.getByTestId("edit-item-button")).toBeVisible();
    await friendPage.getByTestId("edit-item-button").click();
    await friendPage.getByTestId("edit-title-input").fill("Friend's deep work pick");
    await friendPage.getByTestId("edit-keywords-input").fill("weekend, planning");
    const [friendEditResponse] = await Promise.all([
      friendPage.waitForResponse(
        (candidate) =>
          candidate.url().endsWith(`/api/items/${friendItemId}`) &&
          candidate.request().method() === "PATCH",
      ),
      friendPage.getByTestId("save-edit-button").click(),
    ]);
    expect(friendEditResponse.ok()).toBe(true);
    await expect(friendPage.getByTestId("item-title")).toHaveText("Friend's deep work pick");

    // Group owner sees both shared links and can edit the link the friend added.
    await ownerPage.goto(`/app/groups/${groupId}`);
    await expect(ownerPage.getByTestId("item-card")).toHaveCount(2);
    await ownerPage
      .getByTestId("item-card")
      .filter({ hasText: "Friend's deep work pick" })
      .locator("a.item-card-main")
      .click();
    await ownerPage.waitForURL(itemUrlPattern(friendItemId));
    await expect(ownerPage.getByTestId("edit-item-button")).toBeVisible();
    await ownerPage.getByTestId("edit-item-button").click();
    await ownerPage.getByTestId("edit-title-input").fill("Owner-edited group pick");
    const [ownerEditResponse] = await Promise.all([
      ownerPage.waitForResponse(
        (candidate) =>
          candidate.url().endsWith(`/api/items/${friendItemId}`) &&
          candidate.request().method() === "PATCH",
      ),
      ownerPage.getByTestId("save-edit-button").click(),
    ]);
    expect(ownerEditResponse.ok()).toBe(true);
    await expect(ownerPage.getByTestId("item-title")).toHaveText("Owner-edited group pick");

    // The friend sees the owner's edit on their next visit.
    await friendPage.goto(`/app/item/${friendItemId}`);
    await expect(friendPage.getByTestId("item-title")).toHaveText("Owner-edited group pick");

    // Owner removes the friend from the group.
    await ownerPage.goto(`/app/groups/${groupId}`);
    const friendRow = ownerPage.getByTestId("group-member-row").filter({ hasText: "Friend Maya" });
    await expect(friendRow).toHaveCount(1);
    const [removeResponse] = await Promise.all([
      ownerPage.waitForResponse(
        (candidate) =>
          candidate.url().includes(`/api/groups/${groupId}/members/`) &&
          candidate.request().method() === "DELETE",
      ),
      friendRow.getByRole("button", { name: /Remove Friend Maya from the group/i }).click(),
    ]);
    expect(removeResponse.ok()).toBe(true);
    await expect(ownerPage.getByTestId("group-member-row")).toHaveCount(1);
    await expect(ownerPage.getByTestId("group-member-row")).toContainText("Owner Ada");

    // Removed member immediately loses access to the group and its links.
    const removedGroup = await friendPage.goto(`/app/groups/${groupId}`);
    expect(removedGroup?.status()).toBe(404);
    const removedItem = await friendPage.goto(`/app/item/${ownerItemId}`);
    expect(removedItem?.status()).toBe(404);
    const removedOwnItem = await friendPage.goto(`/app/item/${friendItemId}`);
    expect(removedOwnItem?.status()).toBe(404);
    await friendPage.goto("/app/library");
    await expect(friendPage.getByTestId("item-card")).toHaveCount(0);
    await expect(friendPage.getByText("Nothing saved here yet")).toBeVisible();

    // Owner deletes the group; its links disappear for everyone.
    await ownerPage.goto(`/app/groups/${groupId}`);
    await ownerPage.getByTestId("delete-group-button").click();
    const [deleteGroupResponse] = await Promise.all([
      ownerPage.waitForResponse(
        (candidate) =>
          candidate.url().endsWith(`/api/groups/${groupId}`) &&
          candidate.request().method() === "DELETE",
      ),
      ownerPage.getByTestId("confirm-delete-group").click(),
    ]);
    expect(deleteGroupResponse.ok()).toBe(true);
    await ownerPage.waitForURL(/\/app\/groups\/?$/);
    await expect(ownerPage.getByTestId("group-card")).toHaveCount(0);
    const deletedGroupItem = await ownerPage.goto(`/app/item/${ownerItemId}`);
    expect(deletedGroupItem?.status()).toBe(404);
    const deletedFriendItem = await ownerPage.goto(`/app/item/${friendItemId}`);
    expect(deletedFriendItem?.status()).toBe(404);

    // The owner's private link is untouched by deleting the group.
    await ownerPage.goto(`/app/item/${ownerPrivateId}`);
    await expect(ownerPage.getByTestId("item-title")).toHaveText(
      "Deep Work: How Focus Builds Better Results",
    );
    await expect(ownerPage.getByTestId("note-input")).toHaveValue("Just for me");
  } finally {
    await ownerContext.close();
    await friendContext.close();
  }
});

test("friends: requests, read-only mutual library links and notes, and revocation", async ({
  browser,
}) => {
  const ownerContext = await browser.newContext({ baseURL: BASE_URL });
  const friendContext = await browser.newContext({ baseURL: BASE_URL });
  const ownerPage = await ownerContext.newPage();
  const friendPage = await friendContext.newPage();

  try {
    const ownerNote = "Friend-visible note: northstar reminder.";
    const friendNote = "Bob's note for Alice: bake on Sunday.";

    // Owner signs up and saves a personal link with a private note.
    const owner = await signup(ownerPage, "Owner Ada", emailFor("friend-owner"));
    const ownerItemId = await quickAdd(ownerPage, fixtureUrl("article"), ownerNote);
    await expect(detailStatus(ownerPage)).toContainText("Summary ready");

    // Friend signs up and sends a request by the auto-generated username.
    const friend = await signup(friendPage, "Friend Maya", emailFor("friend-maya"));
    await friendPage.goto("/app/friends");
    await expect(friendPage.getByTestId("friends-empty")).toBeVisible();
    await expect(friendPage.getByTestId("own-username")).toContainText(`@${friend.username}`);
    await friendPage.getByTestId("friend-username-input").fill(`@${owner.username}`);
    const [sendResponse] = await Promise.all([
      friendPage.waitForResponse(
        (candidate) =>
          candidate.url().endsWith("/api/friends") && candidate.request().method() === "POST",
      ),
      friendPage.getByTestId("add-friend-button").click(),
    ]);
    expect(sendResponse.status()).toBe(201);
    const outgoingRow = friendPage.getByTestId("outgoing-request-row");
    await expect(outgoingRow).toHaveCount(1);
    await expect(outgoingRow).toContainText("Owner Ada");
    const cancelButton = outgoingRow.locator('[data-testid^="cancel-request-"]');
    const ownerId = ((await cancelButton.getAttribute("data-testid")) ?? "").replace(
      "cancel-request-",
      "",
    );
    expect(ownerId).toBeTruthy();

    // While the request is still pending, nothing is shared.
    const pendingPage = await friendPage.goto(`/app/friends/${ownerId}`);
    expect(pendingPage?.status()).toBe(404);
    expect((await friendPage.request.get(`/api/friends/${ownerId}/items`)).status()).toBe(404);
    expect((await friendPage.request.get(`/api/items/${ownerItemId}`)).status()).toBe(404);

    // Owner sees the incoming request and accepts it.
    await ownerPage.goto("/app/friends");
    const incomingRow = ownerPage.getByTestId("incoming-request-row");
    await expect(incomingRow).toHaveCount(1);
    await expect(incomingRow).toContainText("Friend Maya");
    const acceptButton = incomingRow.locator('[data-testid^="accept-request-"]');
    const friendId = ((await acceptButton.getAttribute("data-testid")) ?? "").replace(
      "accept-request-",
      "",
    );
    expect(friendId).toBeTruthy();
    const [acceptResponse] = await Promise.all([
      ownerPage.waitForResponse(
        (candidate) =>
          candidate.url().endsWith(`/api/friends/requests/${friendId}`) &&
          candidate.request().method() === "PATCH",
      ),
      acceptButton.click(),
    ]);
    expect(acceptResponse.ok()).toBe(true);
    const friendCard = ownerPage.locator(`[data-testid="friend-card"][data-friend-id="${friendId}"]`);
    await expect(friendCard).toHaveCount(1);
    await expect(friendCard).toContainText("Friend Maya");
    await expect(friendCard).toContainText(`@${friend.username}`);
    await expect(ownerPage.getByTestId("own-username")).toContainText(`@${owner.username}`);

    // Friend can now browse the owner's read-only library: links and notes.
    const friendLibraryResponse = await friendPage.goto(`/app/friends/${ownerId}`);
    expect(friendLibraryResponse?.status()).toBe(200);
    await expect(friendPage.locator(".group-hero h1")).toHaveText("Owner Ada");
    await expect(friendPage.locator(".friend-readonly-note")).toContainText(
      "only Owner Ada can edit or delete",
    );
    await expect(friendPage.getByTestId("item-card")).toHaveCount(1);
    await expect(friendPage.getByTestId("item-card")).toContainText(
      "Deep Work: How Focus Builds Better Results",
    );

    // Searching the friend's library matches the owner's private note.
    const [friendSearchResponse] = await Promise.all([
      friendPage.waitForResponse((candidate) => {
        if (!candidate.url().includes(`/api/friends/${ownerId}/items?`)) return false;
        if (candidate.request().method() !== "GET") return false;
        return new URL(candidate.url()).searchParams.get("q") === "northstar";
      }),
      friendPage.getByTestId("library-search-input").fill("northstar"),
    ]);
    expect(friendSearchResponse.ok()).toBe(true);
    await expect(friendPage.locator(".library-count")).toContainText("1 link");
    await expect(friendPage.getByTestId("item-card")).toHaveCount(1);

    // Opening the link shows the full note but no editing controls.
    await friendPage.getByTestId("item-card").locator("a.item-card-main").click();
    await friendPage.waitForURL(itemUrlPattern(ownerItemId));
    await expect(friendPage.getByTestId("summary-text")).toContainText("Deep work is the ability");
    await expect(friendPage.locator(".note-readonly")).toContainText(ownerNote);
    await expect(friendPage.locator(".aside-badge")).toContainText("Visible to friends");
    await expect(friendPage.getByTestId("note-input")).toHaveCount(0);
    await expect(friendPage.getByTestId("edit-item-button")).toHaveCount(0);
    await expect(friendPage.getByTestId("delete-item-button")).toHaveCount(0);
    await expect(friendPage.getByTestId("refresh-item-button")).toHaveCount(0);
    await expect(friendPage.getByRole("link", { name: /Back to friend's library/i })).toHaveAttribute(
      "href",
      `/app/friends/${ownerId}`,
    );

    // Friends remain read-only at the API.
    expect(
      (
        await friendPage.request.patch(`/api/items/${ownerItemId}`, {
          data: { title: "Hijacked title" },
        })
      ).status(),
    ).toBe(403);
    expect((await friendPage.request.delete(`/api/items/${ownerItemId}`)).status()).toBe(403);
    expect(
      (await friendPage.request.post(`/api/items/${ownerItemId}/reprocess`)).status(),
    ).toBe(403);

    // Friend-owned saves stay out of the owner's own library, then appear in the friend's library.
    await friendPage.goto("/app/library");
    await expect(friendPage.getByTestId("item-card")).toHaveCount(0);
    await friendPage.goto("/app");
    const friendItemId = await quickAdd(friendPage, fixtureUrl("video"), friendNote);
    await expect(friendPage.getByTestId("summary-text")).toBeVisible();

    await ownerPage.goto("/app/friends");
    await friendCard.getByTestId("open-friend-library").click();
    await ownerPage.waitForURL(new RegExp(`/app/friends/${escapeRegExp(friendId)}$`));
    await expect(ownerPage.locator(".group-hero h1")).toHaveText("Friend Maya");
    await expect(ownerPage.getByTestId("item-card")).toHaveCount(1);
    await expect(ownerPage.getByTestId("item-card")).toContainText(
      "Simple Sourdough Bread at Home",
    );
    await ownerPage.getByTestId("item-card").locator("a.item-card-main").click();
    await ownerPage.waitForURL(itemUrlPattern(friendItemId));
    await expect(ownerPage.locator(".note-readonly")).toContainText(friendNote);
    await expect(ownerPage.getByTestId("edit-item-button")).toHaveCount(0);

    // Removing the friend revokes access to links immediately.
    await ownerPage.goto("/app/friends");
    const removeButton = ownerPage.locator(
      `[data-testid="friend-card"][data-friend-id="${friendId}"] [data-testid="remove-friend-${friendId}"]`,
    );
    const [removeResponse] = await Promise.all([
      ownerPage.waitForResponse(
        (candidate) =>
          candidate.url().endsWith(`/api/friends/${friendId}`) &&
          candidate.request().method() === "DELETE",
      ),
      removeButton.click(),
    ]);
    expect(removeResponse.ok()).toBe(true);
    await expect(ownerPage.getByTestId("friend-card")).toHaveCount(0);
    await expect(ownerPage.getByTestId("friends-empty")).toBeVisible();

    expect((await friendPage.goto(`/app/friends/${ownerId}`))?.status()).toBe(404);
    expect((await friendPage.request.get(`/api/friends/${ownerId}/items`)).status()).toBe(404);
    expect((await friendPage.goto(`/app/item/${ownerItemId}`))?.status()).toBe(404);
    expect((await ownerPage.goto(`/app/item/${friendItemId}`))?.status()).toBe(404);

    // Outgoing requests can be cancelled and incoming requests declined from the UI.
    await friendPage.goto("/app/friends");
    await friendPage.getByTestId("friend-username-input").fill(owner.username);
    await Promise.all([
      friendPage.waitForResponse(
        (candidate) =>
          candidate.url().endsWith("/api/friends") && candidate.request().method() === "POST",
      ),
      friendPage.getByTestId("add-friend-button").click(),
    ]);
    const retryOutgoing = friendPage.getByTestId("outgoing-request-row");
    await expect(retryOutgoing).toHaveCount(1);
    const [cancelResponse] = await Promise.all([
      friendPage.waitForResponse(
        (candidate) =>
          candidate.url().endsWith(`/api/friends/requests/${ownerId}`) &&
          candidate.request().method() === "DELETE",
      ),
      retryOutgoing.locator('[data-testid^="cancel-request-"]').click(),
    ]);
    expect(cancelResponse.ok()).toBe(true);
    await expect(friendPage.getByTestId("outgoing-request-row")).toHaveCount(0);

    await ownerPage.goto("/app/friends");
    await ownerPage.getByTestId("friend-username-input").fill(friend.username);
    await Promise.all([
      ownerPage.waitForResponse(
        (candidate) =>
          candidate.url().endsWith("/api/friends") && candidate.request().method() === "POST",
      ),
      ownerPage.getByTestId("add-friend-button").click(),
    ]);
    await friendPage.goto("/app/friends");
    const incomingAgain = friendPage.getByTestId("incoming-request-row");
    await expect(incomingAgain).toHaveCount(1);
    const [declineResponse] = await Promise.all([
      friendPage.waitForResponse(
        (candidate) =>
          candidate.url().endsWith(`/api/friends/requests/${ownerId}`) &&
          candidate.request().method() === "PATCH",
      ),
      incomingAgain.locator('[data-testid^="decline-request-"]').click(),
    ]);
    expect(declineResponse.ok()).toBe(true);
    await expect(friendPage.getByTestId("incoming-request-row")).toHaveCount(0);
  } finally {
    await ownerContext.close();
    await friendContext.close();
  }
});

test("toasts pop in the top-right corner on desktop and mobile", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await signup(page, "Toast Tester", emailFor("toast"));
  const itemId = await quickAdd(page, fixtureUrl("article"));
  await expect(detailStatus(page)).toContainText("Summary ready");

  // Desktop: trigger a toast by editing the title.
  await dismissToasts(page);
  await page.getByTestId("edit-item-button").click();
  await page.getByTestId("edit-title-input").fill("Top-right toast check");
  const [editResponse] = await Promise.all([
    page.waitForResponse(
      (candidate) =>
        candidate.url().endsWith(`/api/items/${itemId}`) &&
        candidate.request().method() === "PATCH",
    ),
    page.getByTestId("save-edit-button").click(),
  ]);
  expect(editResponse.ok()).toBe(true);
  await expectToastAtTopRight(page, "Details updated.");
  await dismissToasts(page);

  // Mobile: the toast must still pop at the top-right, not at the bottom.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId("note-input").fill("Pop-up check on a phone.");
  const [noteResponse] = await Promise.all([
    page.waitForResponse(
      (candidate) =>
        candidate.url().endsWith(`/api/items/${itemId}`) &&
        candidate.request().method() === "PATCH",
    ),
    page.getByTestId("save-note-button").click(),
  ]);
  expect(noteResponse.ok()).toBe(true);
  await expectToastAtTopRight(page, "Note saved.");

  // Closing the pop-up removes it immediately.
  await dismissToasts(page);
});

test("recall: flash cards, reveal, again, keyboard shortcuts and completion", async ({
  page,
}) => {
  await signup(page, "Recall Learner", emailFor("recall"));

  // A brand-new account has nothing to review yet.
  await page.goto("/app/recall");
  await expect(page.getByTestId("recall-empty")).toBeVisible();
  await expect(page.getByTestId("recall-start-button")).toHaveCount(0);

  await page.goto("/app");
  await quickAdd(page, fixtureUrl("article"));
  await expect(detailStatus(page)).toContainText("Summary ready");
  await dismissToasts(page);

  await page.goto("/app/recall");
  await expect(page.getByTestId("recall-idle")).toBeVisible();
  await expect(page.getByTestId("recall-start-button")).toBeVisible();
  await page.getByTestId("recall-start-button").click();

  await expect(page.getByTestId("recall-active")).toBeVisible();
  await expect(page.getByTestId("recall-card-title")).toHaveText(
    "Deep Work: How Focus Builds Better Results",
  );
  await expect(page.getByTestId("recall-answer")).toHaveCount(0);

  // Reveal the answer.
  await page.getByTestId("recall-reveal-button").click();
  await expect(page.getByTestId("recall-answer")).toBeVisible();
  await expect(page.getByTestId("recall-answer")).toContainText("Deep work is the ability to focus");
  await expect(page.getByTestId("recall-got-button")).toBeVisible();
  await expect(page.getByTestId("recall-again-button")).toBeVisible();

  // "Again" sends the card to the back and keeps progress at zero.
  await page.getByTestId("recall-again-button").click();
  await expect(page.getByTestId("recall-answer")).toHaveCount(0);
  await expect(page.getByTestId("recall-card-title")).toHaveText(
    "Deep Work: How Focus Builds Better Results",
  );
  await expect(page.getByTestId("recall-progress")).toHaveAttribute("aria-valuenow", "0");

  // Keyboard: Space reveals, G marks it as mastered.
  await page.keyboard.press("Space");
  await expect(page.getByTestId("recall-answer")).toBeVisible();
  await page.keyboard.press("g");

  await expect(page.getByTestId("recall-done")).toBeVisible();
  await expect(page.getByTestId("recall-complete-title")).toHaveText("Deck cleared.");
  await expect(page.getByTestId("recall-mastered-count")).toContainText("1 / 1");
  await expectToastAtTopRight(page, "Recall complete — 1 of 1 mastered.");

  // Shuffle again starts a fresh session; ending early shows the wrap-up screen.
  await page.getByTestId("recall-restart-button").click();
  await expect(page.getByTestId("recall-active")).toBeVisible();
  await page.getByTestId("recall-end-button").click();
  await expect(page.getByTestId("recall-done")).toBeVisible();
  await expect(page.getByTestId("recall-complete-title")).toHaveText("Good start.");
});

test("logout clears the session and login rejects wrong passwords", async ({ page }) => {
  const name = "Account Tester";
  const address = emailFor("account");
  await signup(page, name, address);

  await page.getByRole("button", { name: "Log out" }).first().click();
  await page.waitForURL(/\/login$/);
  await expect(page.getByTestId("auth-submit")).toBeVisible();

  // Session is gone: private pages redirect back to login.
  await page.goto("/app");
  await expect(page).toHaveURL(/\/login$/);

  await page.getByTestId("email-input").fill(address);
  await page.getByTestId("password-input").fill("wrong-password");
  await page.getByTestId("auth-submit").click();
  await expect(page.getByRole("alert").first()).toContainText(/Email or password is incorrect/i);
  await expect(page).toHaveURL(/\/login$/);

  await page.getByTestId("password-input").fill(PASSWORD);
  await page.getByTestId("auth-submit").click();
  await page.waitForURL(/\/app\/?$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Account");
  await expect(page.locator(".user-card")).toContainText(address);
});

test("quick save: title/tags, permanent badge, bookmarklet, PWA share target and login return", async ({
  page,
  browser,
}) => {
  const email = emailFor("quicksave");
  await signup(page, "Quick Saver", email);

  // Dashboard shows the drag-and-drop bookmarklet.
  const bookmarklet = page.getByTestId("bookmarklet-link");
  await expect(bookmarklet).toHaveAttribute("href", /^javascript:/);
  expect(await bookmarklet.getAttribute("href")).toContain("/save?autosave=1&url=");
  const bookmarkletText = await bookmarklet.innerText();
  expect(bookmarkletText).toContain("Save to SaveLink");

  // The PWA manifest points the share target at the dedicated /save page.
  const manifestResponse = await page.request.get(`${BASE_URL}/manifest.webmanifest`);
  expect(manifestResponse.status()).toBe(200);
  const manifest = (await manifestResponse.json()) as {
    share_target: { action: string; method: string; params: Record<string, string> };
    shortcuts: Array<{ url: string }>;
  };
  expect(manifest.share_target.action).toBe("/save");
  expect(manifest.share_target.method).toBe("GET");
  expect(manifest.share_target.params).toEqual({ title: "title", text: "text", url: "url" });
  expect(manifest.shortcuts.some((shortcut) => shortcut.url === "/app/files")).toBe(false);
  expect(manifest.shortcuts.some((shortcut) => shortcut.url === "/save")).toBe(true);
  expect(manifest.shortcuts.some((shortcut) => shortcut.url === "/app/library")).toBe(true);

  // Manual quick-save with a custom title and tags.
  await page.goto(`${BASE_URL}/save`);
  await expect(page.getByTestId("quick-save-url")).toBeVisible();
  await page.getByTestId("quick-save-url").fill(fixtureUrl("article", "edition=quick-save"));
  await page.getByTestId("quick-save-title").fill("My Bookmarklet Title");
  await page.getByTestId("quick-save-tags").fill("Study, ai, study");
  const [saveResponse] = await Promise.all([
    page.waitForResponse(
      (candidate) =>
        candidate.url().endsWith("/api/items") && candidate.request().method() === "POST",
      { timeout: 45_000 },
    ),
    page.getByTestId("quick-save-submit").click(),
  ]);
  expect(saveResponse.ok()).toBe(true);
  await expect(page.getByTestId("quick-save-success")).toBeVisible();
  await expect(page.getByTestId("quick-save-saved-title")).toHaveText("My Bookmarklet Title");
  await expect(page.getByTestId("quick-save-permanent")).toContainText("Permanent");

  await page.getByTestId("quick-save-open-item").click();
  await page.waitForURL(/\/app\/item\/[0-9a-f-]+$/i, { timeout: 45_000 });
  await expect(page.getByTestId("item-title")).toHaveText("My Bookmarklet Title");
  await expect(page.getByTestId("item-permanent")).toHaveText("Permanent");
  await expect(page.locator(".keywords-panel .tag-cloud")).toContainText("study");
  await expect(page.locator(".keywords-panel .tag-cloud")).toContainText("ai");

  // Saved links/videos show a Permanent badge in the library.
  await page.goto(`${BASE_URL}/app/library`);
  const savedCard = page.locator('[data-testid="item-card"]', { hasText: "My Bookmarklet Title" });
  await expect(savedCard.getByTestId("item-permanent")).toHaveText("Permanent");

  // A bookmarklet/share-target arrival auto-saves in one click.
  const sharedTarget = `${BASE_URL}/save?autosave=1&url=${encodeURIComponent(
    fixtureUrl("article", "edition=shared-target"),
  )}&title=${encodeURIComponent("Shared Tab Title")}`;
  await page.goto(sharedTarget);
  await expect(page.getByTestId("quick-save-success")).toBeVisible({ timeout: 45_000 });
  await expect(page.getByTestId("quick-save-saved-title")).toHaveText("Shared Tab Title");
  await expect(page.getByTestId("quick-save-permanent")).toBeVisible();

  // A logged-out bookmarklet/share arrival goes through login and auto-saves.
  const freshContext = await browser.newContext();
  const freshPage = await freshContext.newPage();
  const loginTarget = `${BASE_URL}/save?autosave=1&url=${encodeURIComponent(
    fixtureUrl("video", "edition=login-return"),
  )}&title=${encodeURIComponent("Saved After Login")}`;
  await freshPage.goto(loginTarget);
  await expect(freshPage).toHaveURL(/\/login\?next=/);
  await freshPage.getByTestId("email-input").fill(email);
  await freshPage.getByTestId("password-input").fill(PASSWORD);
  await freshPage.getByTestId("auth-submit").click();
  await expect(freshPage.getByTestId("quick-save-success")).toBeVisible({ timeout: 45_000 });
  await expect(freshPage.getByTestId("quick-save-saved-title")).toHaveText("Saved After Login");
  await expect(freshPage.getByTestId("quick-save-permanent")).toBeVisible();
  await freshContext.close();
});

test("quick add: optional title and tags fields save with the dashboard form", async ({ page }) => {
  await signup(page, "Title Tagger", emailFor("titletags"));
  const form = page.locator(".quick-add").first();
  await form.getByTestId("link-url-input").fill(fixtureUrl("article", "edition=custom-title-tags"));
  await form.getByTestId("title-tags-toggle").click();
  await form.getByTestId("link-title-input").fill("My Custom Dashboard Title");
  await form.getByTestId("link-tags-input").fill("focus, notes");
  const [response] = await Promise.all([
    page.waitForResponse(
      (candidate) =>
        candidate.url().endsWith("/api/items") && candidate.request().method() === "POST",
      { timeout: 45_000 },
    ),
    form.getByTestId("save-link-button").click(),
  ]);
  expect(response.ok()).toBe(true);
  await page.waitForURL(/\/app\/item\/[0-9a-f-]+$/i, { timeout: 45_000 });
  await expect(page.getByTestId("item-title")).toHaveText("My Custom Dashboard Title");
  await expect(page.locator(".keywords-panel .tag-cloud")).toContainText("notes");
});
