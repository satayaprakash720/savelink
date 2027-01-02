import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { detectBrowser, isMobileUserAgent } from "@/lib/browser-detect";

const root = process.cwd();
const publicDir = path.join(root, "public", "extension");
const zips = ["savelink-saver-chrome-1.0.0.zip", "savelink-saver-firefox-1.0.0.zip"];

describe("free extension install page", () => {
  it("detects desktop browsers and mobile devices from the user agent", () => {
    expect(
      detectBrowser(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/161.0.0.0 Safari/537.36",
      ),
    ).toBe("chrome");
    expect(
      detectBrowser(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/161.0.0.0 Safari/537.36 Edg/159.0.0.0",
      ),
    ).toBe("edge");
    expect(
      detectBrowser(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:162.0) Gecko/20100101 Firefox/162.0",
      ),
    ).toBe("firefox");
    expect(
      detectBrowser(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
      ),
    ).toBeNull();

    expect(
      isMobileUserAgent(
        "Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/161.0.0.0 Mobile Safari/537.36",
      ),
    ).toBe(true);
    expect(
      isMobileUserAgent(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
      ),
    ).toBe(true);
    expect(
      isMobileUserAgent(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/161.0.0.0 Safari/537.36",
      ),
    ).toBe(false);
  });

  it("publishes fresh Chrome and Firefox ZIP downloads for the /install page", () => {
    execFileSync(process.execPath, [path.join(root, "scripts", "build-extension.mjs"), "--zip"], {
      stdio: "pipe",
    });
    for (const name of zips) {
      const published = path.join(publicDir, name);
      const dist = path.join(root, "extension", "dist", name);
      expect(existsSync(published)).toBe(true);
      expect(statSync(published).size).toBeGreaterThan(1000);
      expect(readFileSync(published).subarray(0, 2).toString("utf8")).toBe("PK");
      expect(readFileSync(published).equals(readFileSync(dist))).toBe(true);
    }
  });

  it("links the free install page from the landing page and dashboard", () => {
    const landing = readFileSync(path.join(root, "src", "app", "page.tsx"), "utf8");
    const dashboard = readFileSync(path.join(root, "src", "app", "app", "page.tsx"), "utf8");
    const installPage = readFileSync(path.join(root, "src", "app", "install", "page.tsx"), "utf8");
    expect(landing).toContain('href="/install"');
    expect(dashboard).toContain('href="/install"');
    expect(installPage).toContain("<InstallGuide />");
    expect(installPage).toContain("Other free ways to save");
  });
});
