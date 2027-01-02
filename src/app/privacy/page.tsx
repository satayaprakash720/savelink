import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/Logo";
import "./privacy.css";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "How SaveLink and the SaveLink Saver browser extension handle your data.",
};

const UPDATED = "January 2, 2027";

export default function PrivacyPage() {
  return (
    <div className="privacy-page">
      <header className="privacy-nav">
        <Logo href="/" />
        <nav className="privacy-nav-links" aria-label="Privacy page navigation">
          <Link href="/">Home</Link>
          <Link href="/login">Log in</Link>
        </nav>
      </header>

      <main className="privacy-main">
        <p className="privacy-eyebrow">Legal</p>
        <h1>Privacy Policy</h1>
        <p className="privacy-updated">Last updated: {UPDATED}</p>

        <p className="privacy-lead">
          SaveLink helps you save links and turn them into summaries, key points, notes and
          searchable libraries. This policy explains what the SaveLink website and the SaveLink
          Saver browser extension do with your information. In short: we only use your data to run
          SaveLink for you, and we never sell it.
        </p>

        <section>
          <h2>1. What the SaveLink website stores</h2>
          <ul>
            <li>
              <strong>Account details:</strong> your name, username, email address, and a hashed
              password if you sign up with email. If you sign in with Google or GitHub, we receive
              the basic profile details those services share (such as your name, email address and
              account ID).
            </li>
            <li>
              <strong>Your saved library:</strong> the links you save, their page or video title,
              and the summaries, key points, action steps, recaps, keywords, notes, tags,
              transcripts and translations generated from them, plus the groups you create or join.
            </li>
            <li>
              <strong>Session cookie:</strong> a single sign-in cookie that keeps you logged in.
              SaveLink does not use advertising cookies, tracking pixels or third-party analytics.
            </li>
          </ul>
        </section>

        <section>
          <h2>2. How your saved links are processed</h2>
          <p>
            When you save a link, SaveLink fetches the page text or the video&apos;s captions and
            transcript from the source website, then creates a summary, key points, keywords and
            other study helpers. Depending on how this SaveLink site is configured, that text may be
            sent to the site operator&apos;s configured AI provider to write summaries or recaps,
            and to a translation service to produce English and Burmese versions. Translation is
            automatic for non-English content.
          </p>
          <p>
            Items you add to a group library are visible to that group&apos;s members. Friend
            features show your saved items to mutual friends as described in the app. Nothing in
            your library is shared with anyone else, and your data is never sold.
          </p>
        </section>

        <section>
          <h2>3. SaveLink Saver browser extension</h2>
          <p>
            SaveLink Saver saves the page or link you are viewing to the SaveLink site you
            connect. It works the same way in Chrome, Edge and Firefox.
          </p>
          <ul>
            <li>
              <strong>What it stores:</strong> only the SaveLink site address you enter in its
              settings, kept in your browser&apos;s extension storage.
            </li>
            <li>
              <strong>What it sends:</strong> when you use the toolbar popup, keyboard shortcut or
              right-click menu, the extension sends the page link, its title, and any tags, note or
              group you choose to the SaveLink site address you connected.
            </li>
            <li>
              <strong>Sign-in:</strong> the extension uses your browser&apos;s existing sign-in
              cookie for that SaveLink site. It never asks for, reads or stores your password,
              session token or cookies.
            </li>
            <li>
              <strong>No tracking:</strong> the extension does not collect browsing history, show
              ads, run analytics, or send data anywhere other than the SaveLink site you connected.
              It does not sell or transfer data to third parties.
            </li>
            <li>
              <strong>Permissions:</strong> the extension requests access to only the single
              SaveLink site you connect. Clicking <em>Disconnect site</em> removes that permission
              and forgets the address. Removing the extension also removes its stored address and
              permissions.
            </li>
          </ul>
        </section>

        <section>
          <h2>4. Keeping and deleting your data</h2>
          <p>
            Your data stays in the SaveLink site&apos;s database for as long as your account is
            active. You can delete saved items yourself in the app. To delete your account or ask
            for a copy of your data, contact the site operator using the details below.
          </p>
        </section>

        <section>
          <h2>5. Changes to this policy</h2>
          <p>
            If this policy changes, the updated version will be posted on this page with a new
            &ldquo;last updated&rdquo; date.
          </p>
        </section>

        <section>
          <h2>6. Contact</h2>
          <p>
            SaveLink is run by Satya Prakash. Questions about privacy can be sent on{" "}
            <a href="https://github.com/satayaprakash720" target="_blank" rel="noreferrer">
              GitHub (@satayaprakash720)
            </a>{" "}
            or{" "}
            <a href="https://t.me/Harry_6600" target="_blank" rel="noreferrer">
              Telegram (@Harry_6600)
            </a>
            .
          </p>
        </section>
      </main>

      <footer className="privacy-foot">
        <Link href="/">Back to SaveLink</Link>
      </footer>
    </div>
  );
}
