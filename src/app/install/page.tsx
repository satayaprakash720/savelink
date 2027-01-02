import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Bookmark, Check, Smartphone } from "lucide-react";
import { InstallGuide } from "@/components/InstallGuide";
import { Logo } from "@/components/Logo";
import "./install.css";

export const metadata: Metadata = {
  title: "Install SaveLink Saver",
  description:
    "Install the SaveLink Saver browser extension for Chrome, Edge or Firefox for free. No payment, no subscription, no ads.",
};

export default function InstallPage() {
  return (
    <div className="install-page">
      <header className="install-nav">
        <Logo href="/" />
        <nav className="install-nav-links" aria-label="Install page navigation">
          <Link href="/privacy">Privacy</Link>
          <Link href="/login">Log in</Link>
          <Link href="/signup" className="install-nav-cta">
            Create free account
          </Link>
        </nav>
      </header>

      <main className="install-main">
        <section className="install-hero">
          <p className="install-eyebrow">SaveLink Saver · Free browser extension</p>
          <h1>Install SaveLink Saver for free.</h1>
          <p className="install-lead">
            Save the page you are viewing to your SaveLink library without leaving the page. Works
            in Chrome, Edge and Firefox on desktop. No payment and no subscription.
          </p>
          <ul className="install-benefits">
            <li>
              <Check size={16} aria-hidden="true" /> Free to install and use
            </li>
            <li>
              <Check size={16} aria-hidden="true" /> No ads or tracking
            </li>
            <li>
              <Check size={16} aria-hidden="true" /> Connects only to the SaveLink site you choose
            </li>
          </ul>
        </section>

        <InstallGuide />

        <section className="install-alt" id="other-ways" aria-labelledby="other-ways-title">
          <h2 id="other-ways-title">Other free ways to save</h2>
          <p>No extension? You can still save links to SaveLink for free.</p>
          <div className="install-alt-grid">
            <article className="install-alt-card">
              <span className="install-alt-icon" aria-hidden="true">
                <Bookmark size={18} />
              </span>
              <h3>Use the bookmarklet (any browser)</h3>
              <p>
                Sign in to SaveLink and open your dashboard. Drag the{" "}
                <strong>Save to SaveLink</strong> button to your bookmarks bar, then click it on any
                page to save the link.
              </p>
              <Link href="/app">
                Open your dashboard
                <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </article>
            <article className="install-alt-card">
              <span className="install-alt-icon" aria-hidden="true">
                <Smartphone size={18} />
              </span>
              <h3>On your phone</h3>
              <p>
                The extension is for desktop browsers. On your phone, open SaveLink in your browser
                and paste any link into Quick save. On Android in Chrome, you can also add SaveLink
                to your home screen and share links to it from other apps.
              </p>
              <Link href="/save">
                Open quick save
                <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </article>
          </div>
        </section>
      </main>

      <footer className="install-foot">
        <Link href="/">Back to SaveLink</Link>
        <Link href="/privacy">Privacy policy</Link>
      </footer>
    </div>
  );
}
