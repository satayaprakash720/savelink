"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Copy, Download, ShieldCheck } from "lucide-react";
import { detectBrowser, isMobileUserAgent, type BrowserKey } from "@/lib/browser-detect";

const TABS: Array<{ key: BrowserKey; label: string }> = [
  { key: "chrome", label: "Chrome" },
  { key: "edge", label: "Edge" },
  { key: "firefox", label: "Firefox" },
];

const DEFAULT_ORIGIN = "https://savelink-production.up.railway.app";
const CHROME_ZIP = "/extension/savelink-saver-chrome-1.0.0.zip";
const FIREFOX_ZIP = "/extension/savelink-saver-firefox-1.0.0.zip";

function labelFor(key: BrowserKey | null): string {
  return TABS.find((tab) => tab.key === key)?.label || "Chrome";
}

function Step({
  n,
  title,
  children,
}: {
  n: number;
  title: ReactNode;
  children?: ReactNode;
}) {
  return (
    <li className="install-step">
      <span className="install-step-num" aria-hidden="true">
        {n}
      </span>
      <div className="install-step-body">
        <strong>{title}</strong>
        {children ? <div className="install-step-extra">{children}</div> : null}
      </div>
    </li>
  );
}

function Code({ children }: { children: ReactNode }) {
  return <code className="install-code">{children}</code>;
}

function OriginBox({
  origin,
  copied,
  onCopy,
}: {
  origin: string;
  copied: boolean;
  onCopy: () => void;
}) {
  return (
    <div className="install-origin-box">
      <div className="install-origin-copy">
        <span className="install-origin-label">SaveLink address to enter in Settings</span>
        <code className="install-origin-value">{origin}</code>
      </div>
      <button type="button" className="btn btn-secondary btn-sm install-copy" onClick={onCopy}>
        {copied ? (
          <Check size={15} aria-hidden="true" />
        ) : (
          <Copy size={15} aria-hidden="true" />
        )}
        <span aria-live="polite">{copied ? "Copied" : "Copy address"}</span>
      </button>
    </div>
  );
}

function SignInStep({ origin }: { origin: string }) {
  return (
    <Step n={7} title="Sign in and start saving.">
      <p>
        <a href={origin} target="_blank" rel="noreferrer">
          Open SaveLink
        </a>{" "}
        and sign in, or{" "}
        <a href={`${origin}/signup`} target="_blank" rel="noreferrer">
          create a free account
        </a>{" "}
        in this browser. Then click <strong>SaveLink Saver</strong> on any page, or press{" "}
        <Code>Ctrl+Shift+S</Code> (<Code>Cmd+Shift+S</Code> on Mac).
      </p>
    </Step>
  );
}

function ChromiumSteps({ browser, origin }: { browser: "chrome" | "edge"; origin: string }) {
  const isEdge = browser === "edge";
  return (
    <ol className="install-steps">
      <Step n={1} title="Download the ZIP file and unzip it.">
        <p>
          Right-click the downloaded file and choose <strong>Extract All</strong> (Windows) or
          double-click it (Mac).
        </p>
      </Step>
      <Step
        n={2}
        title={
          <>
            Open <Code>{isEdge ? "edge://extensions" : "chrome://extensions"}</Code> in a new tab.
          </>
        }
      >
        <p>Type it in the address bar and press Enter.</p>
      </Step>
      <Step n={3} title="Turn on Developer mode.">
        <p>
          Use the switch {isEdge ? "on the left side" : "in the top-right corner"} of the Extensions
          page.
        </p>
      </Step>
      <Step
        n={4}
        title={
          <>
            Click <strong>Load unpacked</strong>.
          </>
        }
      >
        <p>
          Choose the unzipped folder that contains the file <Code>manifest.json</Code>.
        </p>
      </Step>
      <Step n={5} title="Pin SaveLink Saver to your toolbar.">
        <p>
          Click the puzzle-piece Extensions icon in the toolbar, then pin{" "}
          <strong>SaveLink Saver</strong>.
        </p>
      </Step>
      <Step n={6} title="Connect your SaveLink address.">
        <p>
          Click the SaveLink Saver icon, then click <strong>Settings</strong>. Paste the SaveLink
          address shown above, click <strong>Connect</strong>, and allow access.
        </p>
      </Step>
      <SignInStep origin={origin} />
    </ol>
  );
}

export function InstallGuide() {
  const [browser, setBrowser] = useState<BrowserKey>("chrome");
  const [detected, setDetected] = useState<BrowserKey | null>(null);
  const [isMobile, setIsMobile] = useState(false);
  const [origin, setOrigin] = useState(DEFAULT_ORIGIN);
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const userAgent = window.navigator.userAgent;
    const found = detectBrowser(userAgent);
    const mobile = isMobileUserAgent(userAgent);
    setDetected(found);
    setIsMobile(mobile);
    if (found) setBrowser(found);
    setOrigin(window.location.origin);
    return () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    };
  }, []);

  async function copyOrigin() {
    try {
      await navigator.clipboard.writeText(origin);
      setCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard access can fail on plain http or older browsers; the address stays visible to copy by hand.
    }
  }

  return (
    <section className="install-guide" aria-label="Install SaveLink Saver">
      {isMobile ? (
        <p className="install-mobile-note">
          <strong>On a phone or tablet?</strong> The browser extension works on desktop browsers
          only. You can still use SaveLink for free on this device — see{" "}
          <a href="#other-ways">other free ways to save</a> below.
        </p>
      ) : null}

      {detected ? (
        <p className="install-detected">
          We detected {labelFor(detected)} on this device — its steps are shown below.
        </p>
      ) : (
        <p className="install-detected">Choose your browser below.</p>
      )}

      <div className="install-tabs" role="group" aria-label="Choose your browser">
        {TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            aria-pressed={browser === tab.key}
            aria-controls={`install-panel-${tab.key}`}
            className={`install-tab${browser === tab.key ? " is-active" : ""}`}
            onClick={() => setBrowser(tab.key)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="install-panel" id={`install-panel-${browser}`}>
        {browser === "chrome" ? (
          <>
            <div className="install-panel-head">
              <div>
                <span className="install-free-badge">Free · no store fee</span>
                <h2>Chrome on desktop</h2>
                <p>
                  Install in about one minute. Google charges a fee for Chrome Web Store listings,
                  so SaveLink Saver is offered here as a free direct download instead.
                </p>
              </div>
              <a className="btn btn-primary install-download" href={CHROME_ZIP} download>
                <Download size={17} aria-hidden="true" />
                Download for Chrome
              </a>
            </div>

            <OriginBox origin={origin} copied={copied} onCopy={() => void copyOrigin()} />
            <ChromiumSteps browser="chrome" origin={origin} />
          </>
        ) : null}

        {browser === "edge" ? (
          <>
            <div className="install-panel-head">
              <div>
                <span className="install-free-badge">Free</span>
                <h2>Microsoft Edge on desktop</h2>
                <p>
                  Install in about one minute with the free download below. No account or payment
                  is needed to install.
                </p>
              </div>
              <a className="btn btn-primary install-download" href={CHROME_ZIP} download>
                <Download size={17} aria-hidden="true" />
                Download for Edge
              </a>
            </div>

            <OriginBox origin={origin} copied={copied} onCopy={() => void copyOrigin()} />
            <ChromiumSteps browser="edge" origin={origin} />
          </>
        ) : null}

        {browser === "firefox" ? (
          <>
            <div className="install-panel-head">
              <div>
                <span className="install-free-badge">Free · Firefox 140+ desktop</span>
                <h2>Firefox on desktop</h2>
                <p>
                  Try it right now with a temporary install. It works the same as the Chrome and
                  Edge version.
                </p>
              </div>
              <a className="btn btn-primary install-download" href={FIREFOX_ZIP} download>
                <Download size={17} aria-hidden="true" />
                Download for Firefox
              </a>
            </div>

            <OriginBox origin={origin} copied={copied} onCopy={() => void copyOrigin()} />

            <ol className="install-steps">
              <Step n={1} title="Download the Firefox file.">
                <p>Keep it in your Downloads folder so you can find it in step 4.</p>
              </Step>
              <Step
                n={2}
                title={
                  <>
                    Open <Code>about:debugging#/runtime/this-firefox</Code> in a new tab.
                  </>
                }
              >
                <p>Type it in the address bar and press Enter.</p>
              </Step>
              <Step
                n={3}
                title={
                  <>
                    Click <strong>Load Temporary Add-on&hellip;</strong>.
                  </>
                }
              />
              <Step n={4} title="Choose the downloaded savelink-saver-firefox-1.0.0.zip file.">
                <p>
                  If Firefox asks for a file inside the add-on instead, unzip the download and
                  choose <Code>manifest.json</Code>.
                </p>
              </Step>
              <Step n={5} title="Connect your SaveLink address.">
                <p>
                  Go to <Code>about:addons</Code> → <strong>SaveLink Saver</strong> →{" "}
                  <strong>Preferences</strong> (sometimes labeled <strong>Options</strong>). Paste
                  the SaveLink address shown above, click <strong>Connect</strong>, and allow
                  access.
                </p>
              </Step>
              <Step n={6} title="Sign in and start saving.">
                <p>
                  <a href={origin} target="_blank" rel="noreferrer">
                    Open SaveLink
                  </a>{" "}
                  and sign in, or{" "}
                  <a href={`${origin}/signup`} target="_blank" rel="noreferrer">
                    create a free account
                  </a>{" "}
                  in this Firefox window. Then open the extensions menu and click{" "}
                  <strong>SaveLink Saver</strong> on any page, or press <Code>Ctrl+Shift+S</Code>{" "}
                  (<Code>Cmd+Shift+S</Code> on Mac).
                </p>
              </Step>
            </ol>

            <p className="install-note">
              <strong>Good to know:</strong> Firefox removes temporary add-ons when the browser
              closes, so repeat these steps after a restart. A permanent one-click install can be
              offered once the free Firefox Add-ons listing is published.
            </p>
          </>
        ) : null}

        <p className="install-trust">
          <ShieldCheck size={16} aria-hidden="true" />
          Free to install · No ads · No tracking · Talks only to the SaveLink site you connect.
        </p>
      </div>
    </section>
  );
}
