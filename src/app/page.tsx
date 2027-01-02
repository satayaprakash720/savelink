import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  Brain,
  Check,
  Clock,
  GraduationCap,
  Link2,
  Play,
  Search,
  Sparkles,
  UsersRound,
} from "lucide-react";
import { Logo } from "@/components/Logo";
import { getSessionUser } from "@/lib/auth-server";

const PLATFORM_CHIPS = [
  { name: "YouTube", className: "chip-red" },
  { name: "TikTok", className: "chip-ink" },
  { name: "Instagram", className: "chip-pink" },
  { name: "Facebook", className: "chip-blue" },
  { name: "X", className: "chip-ink" },
  { name: "LinkedIn", className: "chip-blue" },
  { name: "Reddit", className: "chip-red" },
  { name: "Spotify", className: "chip-green" },
  { name: "Any website", className: "chip-green" },
];

const STEPS = [
  {
    number: "01",
    title: "Save any link",
    icon: Link2,
    text: "Paste it — or share it straight from your phone. YouTube, TikTok, Reels, LinkedIn, Reddit, Spotify, X, long articles, Myanmar sites. One home for all of it.",
  },
  {
    number: "02",
    title: "Get the idea, not the homework",
    icon: Sparkles,
    text: "SaveLink reads the captions, transcript or page text and gives you a short summary, the key points, searchable keywords, and steps you can act on.",
  },
  {
    number: "03",
    title: "Find it or share it",
    icon: Search,
    text: "Search the way you remember it — by topic, keyword or meaning. Then add it to a group library so your friends can find it too.",
  },
];

export default async function LandingPage() {
  const user = await getSessionUser();
  const startHref = user ? "/app" : "/signup";

  return (
    <div className="landing">
      <header className="landing-nav">
        <div className="landing-nav-inner">
          <Logo href="/" />
          <nav className="landing-links" aria-label="Landing page navigation">
            <a href="#how">How it works</a>
            <a href="#features">Features</a>
            <a href="#coach">Nest coach</a>
            <a href="#friends">For friends</a>
            <Link href="/install">Install extension</Link>
          </nav>
          <div className="landing-actions">
            {user ? (
              <Link href="/app" className="btn btn-primary btn-sm">
                Open SaveLink
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
            ) : (
              <>
                <Link href="/login" className="btn btn-ghost btn-sm landing-login">
                  Log in
                </Link>
                <Link href="/signup" className="btn btn-primary btn-sm">
                  Start saving
                  <ArrowRight size={16} aria-hidden="true" />
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="hero">
          <div className="hero-inner">
            <div className="hero-copy">
              <span className="pill pill-soft">
                <Sparkles size={14} aria-hidden="true" />
                Your internet memory
              </span>
              <h1>
                Save the link.
                <br />
                <span className="hl">Keep the idea.</span>
                <br />
                Find it in seconds.
              </h1>
              <p className="hero-lead">
                The videos, reels and articles you save are too good to forget. SaveLink turns
                every link into a clear summary, searchable keywords, and a shared library you can
                actually use.
              </p>
              <div className="hero-cta">
                <Link href={startHref} className="btn btn-primary btn-lg">
                  {user ? "Open your library" : "Start saving links"}
                  <ArrowRight size={18} aria-hidden="true" />
                </Link>
                <a href="#how" className="btn btn-secondary btn-lg">
                  <Play size={17} aria-hidden="true" />
                  See how it works
                </a>
              </div>
              <ul className="hero-points">
                <li>
                  <Check size={16} aria-hidden="true" /> Free to start
                </li>
                <li>
                  <Check size={16} aria-hidden="true" /> Any link, one place
                </li>
                <li>
                  <Check size={16} aria-hidden="true" /> English &amp; မြန်မာ content
                </li>
              </ul>
            </div>

            <div className="hero-visual" aria-hidden="true">
              <div className="hero-blob hero-blob-one" />
              <div className="hero-blob hero-blob-two" />

              <div className="mock-search">
                <Search size={18} />
                <span>the video about building better habits</span>
                <span className="mock-search-spark">
                  <Sparkles size={15} />
                </span>
              </div>

              <div className="mock-card">
                <div className="mock-card-top">
                  <span className="mock-source mock-source-red">
                    <Play size={12} fill="currentColor" /> YouTube
                  </span>
                  <span className="mock-ready">
                    <Check size={12} /> Summary ready
                  </span>
                </div>
                <div className="mock-video">
                  <div className="mock-video-rays" />
                  <span className="mock-play">
                    <Play size={22} fill="currentColor" />
                  </span>
                  <div className="mock-video-caption">
                    <small>Saved 2 minutes ago</small>
                    <strong>5 habits that changed how I study</strong>
                  </div>
                </div>
                <div className="mock-summary">
                  <div className="mock-summary-label">
                    <Sparkles size={13} /> The short version
                  </div>
                  <p>
                    Small changes to your environment make focus easier. Protect one deep-work
                    block each day and review what you learned.
                  </p>
                  <ul>
                    <li>
                      <span>1</span> Put your phone in another room while studying
                    </li>
                    <li>
                      <span>2</span> Write a tiny plan before you open your laptop
                    </li>
                    <li>
                      <span>3</span> Explain the idea in your own words afterwards
                    </li>
                  </ul>
                  <div className="mock-tags">
                    <span>#habits</span>
                    <span>#focus</span>
                    <span>#study</span>
                    <span>#productivity</span>
                  </div>
                </div>
              </div>

              <div className="mock-shared">
                <div className="mock-avatars">
                  <span className="avatar avatar-xs avatar-coral">AM</span>
                  <span className="avatar avatar-xs avatar-sky">ML</span>
                  <span className="avatar avatar-xs avatar-gold">KA</span>
                </div>
                <div>
                  <strong>Shared with Weekend Builders</strong>
                  <small>3 friends can search it too</small>
                </div>
              </div>

              <div className="mock-sticker">
                <Sparkles size={15} />
                <span>
                  <strong>12 links</strong> remembered this week
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Sources strip */}
        <section className="source-strip" aria-label="Supported link sources">
          <div className="source-strip-inner">
            <p>Works with links from</p>
            <div className="source-list">
              {PLATFORM_CHIPS.map((platform) => (
                <span key={platform.name} className={`source-chip ${platform.className}`}>
                  {platform.name}
                </span>
              ))}
            </div>
            <span className="source-note">If it has a link, SaveLink can save it.</span>
          </div>
        </section>

        {/* Problem → how */}
        <section className="section problem-section">
          <div className="section-inner">
            <div className="section-head section-head-center">
              <p className="eyebrow">Sound familiar?</p>
              <h2>Saved somewhere. Forgotten everywhere.</h2>
              <p>
                A useful video here, a bookmark there, a link buried in a group chat. By the time
                you need it, you can&apos;t remember where it went — or what it actually said.
              </p>
            </div>
            <div className="problem-grid">
              <div className="problem-card">
                <span className="problem-icon problem-icon-coral">
                  <Link2 size={21} aria-hidden="true" />
                </span>
                <h3>Five apps, zero system</h3>
                <p>Bookmarks in the browser, saves on TikTok, likes on Instagram, links in chat.</p>
              </div>
              <div className="problem-card">
                <span className="problem-icon problem-icon-sky">
                  <Clock size={21} aria-hidden="true" />
                </span>
                <h3>No time to rewatch</h3>
                <p>A 40-minute video for one useful idea? You need the idea now, not later.</p>
              </div>
              <div className="problem-card">
                <span className="problem-icon problem-icon-lime">
                  <Search size={21} aria-hidden="true" />
                </span>
                <h3>Search only finds titles</h3>
                <p>You remember the topic, not the exact words. Bookmarks can&apos;t help with that.</p>
              </div>
            </div>
          </div>
        </section>

        {/* How it works */}
        <section className="section how-section" id="how">
          <div className="section-inner">
            <div className="section-head">
              <p className="eyebrow">How SaveLink works</p>
              <h2>From “I&apos;ll watch it later” to “I already know.”</h2>
              <p>Three simple steps between finding something great and actually using it.</p>
            </div>
            <div className="steps-grid">
              {STEPS.map((step) => {
                const Icon = step.icon;
                return (
                  <article key={step.number} className="step-card">
                    <div className="step-top">
                      <span className="step-number">{step.number}</span>
                      <span className="step-icon">
                        <Icon size={23} aria-hidden="true" />
                      </span>
                    </div>
                    <h3>{step.title}</h3>
                    <p>{step.text}</p>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        {/* Bento features */}
        <section className="section features-section" id="features">
          <div className="section-inner">
            <div className="section-head">
              <p className="eyebrow">More than a bookmark</p>
              <h2>Not another bookmark graveyard.</h2>
              <p>
                SaveLink remembers what the link is about, so you can find it the way your brain
                works.
              </p>
            </div>

            <div className="bento-grid">
              <article className="bento-card bento-search">
                <span className="bento-icon">
                  <Search size={21} aria-hidden="true" />
                </span>
                <h3>Search that understands you</h3>
                <p>
                  Type what you remember: <em>“the video about habits I saved last week.”</em>{" "}
                  SaveLink searches titles, summaries, keywords, your notes, and meaning — in
                  English and မြန်မာ.
                </p>
                <div className="bento-search-demo" aria-hidden="true">
                  <Search size={16} />
                  <span>how to focus better while studying</span>
                  <kbd>↵</kbd>
                </div>
                <div className="bento-result" aria-hidden="true">
                  <span className="bento-result-dot" />
                  <div>
                    <strong>5 habits that changed how I study</strong>
                    <small>YouTube · matched from the summary &amp; transcript</small>
                  </div>
                </div>
              </article>

              <article className="bento-card bento-nocaptions">
                <span className="bento-icon bento-icon-coral">
                  <Sparkles size={21} aria-hidden="true" />
                </span>
                <h3>Summaries without the rewatch</h3>
                <p>A short version, the key points, and practical steps — before you even press play.</p>
                <div className="bento-lines" aria-hidden="true">
                  <span style={{ width: "94%" }} />
                  <span style={{ width: "82%" }} />
                  <span style={{ width: "64%" }} />
                </div>
              </article>

              <article className="bento-card bento-captions">
                <span className="bento-icon bento-icon-sky">
                  <BookOpen size={21} aria-hidden="true" />
                </span>
                <h3>No captions? No dead end.</h3>
                <p>
                  If a video has no captions, paste the transcript or upload the audio and SaveLink
                  will finish the summary for you.
                </p>
                <div className="bento-transcript" aria-hidden="true">
                  <span className="bento-wave">
                    <i />
                    <i />
                    <i />
                    <i />
                    <i />
                    <i />
                    <i />
                    <i />
                    <i />
                  </span>
                  <small>Upload audio → transcript → summary</small>
                </div>
              </article>

              <article className="bento-card bento-friends" id="friends">
                <div className="bento-friends-copy">
                  <span className="bento-icon bento-icon-lime">
                    <UsersRound size={21} aria-hidden="true" />
                  </span>
                  <h3>Better together with group libraries</h3>
                  <p>
                    Create a group, share one invite code, and build a shared library your friends
                    can search too. Everyone adds links, everyone finds the good stuff.
                  </p>
                  <ul className="bento-checks">
                    <li>
                      <Check size={15} aria-hidden="true" /> Private by default — only group members
                      can see group links
                    </li>
                    <li>
                      <Check size={15} aria-hidden="true" /> You decide what goes in a group and
                      what stays just for you
                    </li>
                  </ul>
                </div>
                <div className="bento-group-mock" aria-hidden="true">
                  <div className="bento-group-head">
                    <span className="avatar avatar-sm avatar-gold">WB</span>
                    <div>
                      <strong>Weekend Builders</strong>
                      <small>4 members · 17 links</small>
                    </div>
                    <span className="bento-invite">ABCD-2345</span>
                  </div>
                  <div className="bento-group-item">
                    <span className="mock-source mock-source-pink">Instagram</span>
                    <strong>3 landing pages that explain a product simply</strong>
                    <div className="mock-tags">
                      <span>#design</span>
                      <span>#copywriting</span>
                    </div>
                  </div>
                  <div className="bento-group-item">
                    <span className="mock-source mock-source-green">Web</span>
                    <strong>How to validate a business idea in one weekend</strong>
                    <div className="mock-tags">
                      <span>#startup</span>
                      <span>#research</span>
                    </div>
                  </div>
                </div>
              </article>

              <article className="bento-card bento-recall">
                <div className="bento-recall-copy">
                  <span className="bento-icon">
                    <Brain size={21} aria-hidden="true" />
                  </span>
                  <h3>Recall mode</h3>
                  <p>Flash cards from your saved links. Guess the idea, reveal it, make it stick.</p>
                  <Link
                    href={user ? "/app/recall" : "/signup"}
                    className="bento-recall-link"
                  >
                    Try Recall
                    <ArrowRight size={15} aria-hidden="true" />
                  </Link>
                </div>
                <div className="bento-recall-visual" aria-hidden="true">
                  <div className="bento-flash-card bento-flash-back">
                    <span className="bento-flash-tag">Got it</span>
                    <strong>Small habits compound.</strong>
                    <span className="bento-flash-line" />
                    <span className="bento-flash-line short" />
                  </div>
                  <div className="bento-flash-card bento-flash-front">
                    <span className="bento-flash-tag bento-flash-tag-dark">Recall</span>
                    <strong>What do you remember?</strong>
                    <div className="bento-flash-tags">
                      <span>#focus</span>
                      <span>#habits</span>
                    </div>
                  </div>
                </div>
              </article>

              <article className="bento-card bento-coach" id="coach">
                <div className="bento-coach-copy">
                  <span className="bento-icon bento-icon-lime">
                    <GraduationCap size={21} aria-hidden="true" />
                  </span>
                  <h3>Nest sees what you know — and what to learn next</h3>
                  <p>
                    Ask <em>&ldquo;I want to improve my knowledge in UI design&rdquo;</em> and Nest
                    reads your saved links and notes, then maps your strengths, the gaps worth
                    closing and one clear next step.
                  </p>
                  <ul className="bento-checks">
                    <li>
                      <Check size={15} aria-hidden="true" /> Grounded in your own library — not
                      generic advice
                    </li>
                    <li>
                      <Check size={15} aria-hidden="true" /> Works locally, with optional web
                      reading when connected
                    </li>
                  </ul>
                </div>
                <div className="bento-coach-visual" aria-hidden="true">
                  <div className="bento-coach-prompt">
                    <Sparkles size={14} />
                    I want to improve my knowledge in UI design
                  </div>
                  <div className="bento-coach-preview">
                    <div className="bento-coach-head">
                      <span className="bento-coach-avatar">
                        <GraduationCap size={16} />
                      </span>
                      <div>
                        <small>Learning check-in</small>
                        <strong>UI design</strong>
                      </div>
                      <span className="bento-coach-level">Building momentum</span>
                    </div>
                    <div className="bento-coach-stats">
                      <div>
                        <strong>6</strong>
                        <small>Saved items</small>
                      </div>
                      <div>
                        <strong>3</strong>
                        <small>Your notes</small>
                      </div>
                      <div>
                        <strong>3/7</strong>
                        <small>Areas covered</small>
                      </div>
                    </div>
                    <div className="bento-coach-step">
                      <span>Next step</span>
                      <p>Redesign one real screen and note why each spacing change helped.</p>
                    </div>
                  </div>
                </div>
              </article>
            </div>
          </div>
        </section>

        {/* Final CTA */}
        <section className="section cta-section">
          <div className="section-inner">
            <div className="cta-panel">
              <div className="cta-orb cta-orb-one" aria-hidden="true" />
              <div className="cta-orb cta-orb-two" aria-hidden="true" />
              <div className="cta-copy">
                <span className="pill pill-lime">
                  <Sparkles size={14} aria-hidden="true" />
                  Start your library today
                </span>
                <h2>Your next great find deserves to be remembered.</h2>
                <p>
                  Stop saving things into the void. Turn every useful link into something you can
                  understand now, find later, and share with the people building alongside you.
                </p>
              </div>
              <div className="cta-actions">
                <Link href={startHref} className="btn btn-lime btn-lg">
                  {user ? "Open SaveLink" : "Create your free library"}
                  <ArrowRight size={18} aria-hidden="true" />
                </Link>
                <span className="cta-small">No credit card · Works on phone &amp; desktop</span>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-footer-inner">
          <div className="footer-brand">
            <Logo href="/" />
            <p>Save any link. Keep the idea. Find it when you need it.</p>
          </div>
          <nav className="footer-links" aria-label="Footer navigation">
            <a href="#how">How it works</a>
            <a href="#features">Features</a>
            <Link href="/install">Install extension</Link>
            <Link href="/privacy">Privacy</Link>
            {user ? (
              <Link href="/app">Open app</Link>
            ) : (
              <>
                <Link href="/login">Log in</Link>
                <Link href="/signup">Create account</Link>
              </>
            )}
          </nav>
          <p className="footer-copy">© 2026 SaveLink. Built for curious people.</p>
        </div>
      </footer>
    </div>
  );
}
