"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  AtSign,
  Check,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  Sparkles,
  UserRound,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { Logo } from "@/components/Logo";
import {
  OAUTH_PROVIDER_LABELS,
  type OAuthProvider,
} from "@/lib/oauth-shared";
import { safeNextPath } from "@/lib/share";
import {
  isValidUsername,
  normalizeUsernameInput,
  USERNAME_RULES,
} from "@/lib/username";

type AuthFormProps = {
  mode: "login" | "signup";
  demoEnabled?: boolean;
  nextPath?: string;
  /** Providers whose client id + secret are configured on the server. */
  oauthProviders?: OAuthProvider[];
  /** Message derived from a `?oauthError=` code after a failed provider redirect. */
  initialError?: string | null;
};

const DEMO_EMAIL = "demo@linknest.app";
const DEMO_PASSWORD = "demo1234";

function oauthStartHref(provider: OAuthProvider, nextPath: string | undefined): string {
  const safeNext = safeNextPath(nextPath);
  const query = safeNext ? `?next=${encodeURIComponent(safeNext)}` : "";
  return `/api/auth/oauth/${provider}/start${query}`;
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        fill="#4285F4"
        d="M21.6 12.23c0-.68-.06-1.36-.19-2.02H12v3.81h5.38a4.6 4.6 0 0 1-2 3.02v2.5h3.24c1.9-1.75 2.98-4.33 2.98-7.31Z"
      />
      <path
        fill="#34A853"
        d="M12 22c2.7 0 4.97-.9 6.63-2.43l-3.24-2.5c-.9.6-2.05.96-3.39.96-2.6 0-4.81-1.76-5.6-4.12H3.05v2.59A10 10 0 0 0 12 22Z"
      />
      <path
        fill="#FBBC05"
        d="M6.4 13.9a6 6 0 0 1 0-3.82V7.5H3.05a10 10 0 0 0 0 9l3.35-2.6Z"
      />
      <path
        fill="#EA4335"
        d="M12 5.98c1.47 0 2.79.5 3.82 1.5l2.87-2.87A9.6 9.6 0 0 0 12 2a10 10 0 0 0-8.95 5.5l3.35 2.59C7.19 7.72 9.4 5.98 12 5.98Z"
      />
    </svg>
  );
}

function GitHubMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M12 .5C5.65.5.5 5.65.5 12a11.5 11.5 0 0 0 7.86 10.92c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.53-1.34-1.29-1.7-1.29-1.7-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.2 1.77 1.2 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.7 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11 11 0 0 1 5.79 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.43-2.7 5.4-5.26 5.69.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z"
      />
    </svg>
  );
}

export function AuthForm({
  mode,
  demoEnabled = false,
  nextPath,
  oauthProviders = [],
  initialError = null,
}: AuthFormProps) {
  const router = useRouter();
  const isSignup = mode === "signup";
  const destination = safeNextPath(nextPath) ?? "/app";
  const nextQuery = nextPath ? `?next=${encodeURIComponent(nextPath)}` : "";
  const providers = oauthProviders.filter((provider) => provider === "google" || provider === "github");
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialError);

  async function submitLogin(loginIdentifier: string, loginPassword: string) {
    const response = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: loginIdentifier, password: loginPassword }),
    });
    let data: { error?: string } = {};
    try {
      data = (await response.json()) as typeof data;
    } catch {
      // ignore parse errors
    }
    return { ok: response.ok, error: data.error };
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;
    setError(null);

    const chosenUsername = isSignup ? normalizeUsernameInput(username) : "";
    if (isSignup) {
      if (name.trim().length < 2) {
        setError("Tell us your name (at least 2 characters).");
        return;
      }
      if (username.trim() && !isValidUsername(chosenUsername)) {
        setError(`Choose a username with ${USERNAME_RULES}, like @harry.`);
        return;
      }
      if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
        setError("Enter a valid email address.");
        return;
      }
      if (password.length < 8) {
        setError("Your password must be at least 8 characters.");
        return;
      }
      if (password !== confirmPassword) {
        setError("Those passwords don't match. Please check and try again.");
        return;
      }
    }

    setLoading(true);
    try {
      const response = await fetch(isSignup ? "/api/auth/signup" : "/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isSignup
            ? {
                name: name.trim(),
                ...(chosenUsername ? { username: chosenUsername } : {}),
                email: email.trim(),
                password,
              }
            : { email: email.trim(), password },
        ),
      });
      let data: { error?: string } = {};
      try {
        data = (await response.json()) as typeof data;
      } catch {
        // ignore parse errors
      }
      if (!response.ok) {
        throw new Error(
          data.error ||
            (isSignup
              ? "We couldn't create your account. Please try again."
              : "Email or password is incorrect."),
        );
      }
      router.push(destination);
      router.refresh();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Something went wrong. Please try again.");
      setLoading(false);
    }
  }

  async function handleDemoLogin() {
    if (loading) return;
    setError(null);
    setEmail(DEMO_EMAIL);
    setPassword(DEMO_PASSWORD);
    setLoading(true);
    try {
      const result = await submitLogin(DEMO_EMAIL, DEMO_PASSWORD);
      if (!result.ok) {
        setError("The demo account isn't ready yet. Run `npm run seed` first, or create a free account.");
        setLoading(false);
        return;
      }
      router.push(destination);
      router.refresh();
    } catch {
      setError("The demo account isn't ready yet. Run `npm run seed` first, or create a free account.");
      setLoading(false);
    }
  }

  return (
    <div className="auth-page">
      <aside className="auth-showcase">
        <div className="auth-showcase-top">
          <Logo variant="light" href="/" />
        </div>
        <div className="auth-showcase-copy">
          <span className="pill pill-lime">
            <Sparkles size={14} aria-hidden="true" />
            Your internet memory
          </span>
          <h1>
            Remember what matters.
            <br />
            Find it when you need it.
          </h1>
          <p>
            Turn the videos, reels, and articles you save into clear summaries you can search and
            share with friends.
          </p>
          <ul className="auth-benefits">
            <li>
              <Check size={16} aria-hidden="true" /> Any link — YouTube, TikTok, LinkedIn, Reddit, Spotify, websites
            </li>
            <li>
              <Check size={16} aria-hidden="true" /> Key ideas and keywords, not just bookmarks
            </li>
            <li>
              <Check size={16} aria-hidden="true" /> Shared libraries for you and your friends
            </li>
            <li>
              <Check size={16} aria-hidden="true" /> Your own @username, easy to share
            </li>
          </ul>
        </div>

        <div className="auth-mock" aria-hidden="true">
          <div className="auth-mock-card auth-mock-back" />
          <div className="auth-mock-card">
            <div className="auth-mock-thumb">
              <span className="auth-mock-dot" />
              <span className="auth-mock-lines">
                <i />
                <i />
              </span>
            </div>
            <div className="auth-mock-content">
              <span className="auth-mock-tag">Summary ready</span>
              <strong>5 habits that changed how I study</strong>
              <p>Focus grows when you protect your attention and review what you learned.</p>
              <div className="auth-mock-chips">
                <span>habits</span>
                <span>focus</span>
                <span>study</span>
              </div>
            </div>
          </div>
        </div>
      </aside>

      <section className="auth-panel">
        <div className="auth-mobile-logo">
          <Logo href="/" />
        </div>
        <div className="auth-card">
          <p className="eyebrow">{isSignup ? "Start your library" : "Welcome back"}</p>
          <h2>{isSignup ? "Create your account" : "Log in to SaveLink"}</h2>
          <p className="auth-sub">
            {isSignup
              ? "One home for everything worth remembering."
              : "Your saved links, summaries and groups are waiting."}
          </p>

          {error && (
            <div className="form-alert" role="alert">
              <AlertCircle size={17} aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {providers.length > 0 && (
            <>
              <div className="oauth-buttons">
                {providers.map((provider) => (
                  <a
                    key={provider}
                    className="oauth-button"
                    href={oauthStartHref(provider, nextPath)}
                    data-testid={`oauth-${provider}`}
                    data-provider={provider}
                  >
                    {provider === "google" ? <GoogleMark /> : <GitHubMark />}
                    Continue with {OAUTH_PROVIDER_LABELS[provider]}
                  </a>
                ))}
              </div>
              <div className="auth-divider">
                <span>or continue with email</span>
              </div>
            </>
          )}

          <form className="auth-form" onSubmit={handleSubmit} noValidate>
            {isSignup && (
              <div className="field">
                <label htmlFor="auth-name">Your name</label>
                <div className="field-control">
                  <UserRound size={18} aria-hidden="true" />
                  <input
                    id="auth-name"
                    data-testid="name-input"
                    type="text"
                    name="name"
                    autoComplete="name"
                    placeholder="e.g. Aung Myat"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    disabled={loading}
                    maxLength={60}
                  />
                </div>
              </div>
            )}

            {isSignup && (
              <div className="field">
                <label htmlFor="auth-username">
                  Username <span className="field-optional">optional</span>
                </label>
                <div className="field-control auth-username-control">
                  <AtSign size={18} aria-hidden="true" />
                  <input
                    id="auth-username"
                    data-testid="username-input"
                    type="text"
                    name="username"
                    autoComplete="username"
                    placeholder="harry"
                    value={username}
                    onChange={(event) => setUsername(event.target.value)}
                    disabled={loading}
                    maxLength={31}
                    autoCapitalize="none"
                    spellCheck={false}
                  />
                </div>
                <p className="field-hint">
                  Pick your own handle, like <strong>@harry</strong>. Leave blank and we&apos;ll
                  make one from your name — a number is added if it&apos;s already taken.
                </p>
              </div>
            )}

            <div className="field">
              <label htmlFor="auth-email">{isSignup ? "Email address" : "Email or username"}</label>
              <div className="field-control">
                <Mail size={18} aria-hidden="true" />
                <input
                  id="auth-email"
                  data-testid="email-input"
                  type={isSignup ? "email" : "text"}
                  name={isSignup ? "email" : "identifier"}
                  autoComplete={isSignup ? "email" : "username"}
                  placeholder={isSignup ? "you@example.com" : "you@example.com or username"}
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  disabled={loading}
                  maxLength={254}
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor="auth-password">Password</label>
              <div className="field-control">
                <Lock size={18} aria-hidden="true" />
                <input
                  id="auth-password"
                  data-testid="password-input"
                  type={showPassword ? "text" : "password"}
                  name="password"
                  autoComplete={isSignup ? "new-password" : "current-password"}
                  placeholder={isSignup ? "At least 8 characters" : "Your password"}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  disabled={loading}
                  maxLength={200}
                />
                <button
                  type="button"
                  className="field-eye"
                  onClick={() => setShowPassword((value) => !value)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
                </button>
              </div>
            </div>

            {isSignup && (
              <div className="field">
                <label htmlFor="auth-confirm">Confirm password</label>
                <div className="field-control">
                  <Lock size={18} aria-hidden="true" />
                  <input
                    id="auth-confirm"
                    data-testid="confirm-password-input"
                    type={showPassword ? "text" : "password"}
                    name="confirmPassword"
                    autoComplete="new-password"
                    placeholder="Type your password again"
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    disabled={loading}
                    maxLength={200}
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              className="btn btn-primary btn-full btn-lg"
              disabled={loading}
              data-testid="auth-submit"
            >
              {loading ? (
                <Loader2 size={18} className="spin" aria-hidden="true" />
              ) : (
                <ArrowRight size={18} aria-hidden="true" />
              )}
              {loading
                ? isSignup
                  ? "Creating your account…"
                  : "Logging in…"
                : isSignup
                  ? "Create my free account"
                  : "Log in"}
            </button>
          </form>

          {demoEnabled && (
            <>
              <div className="auth-divider">
                <span>or try it without signing up</span>
              </div>
              <button
                type="button"
                className="btn btn-demo btn-full"
                onClick={handleDemoLogin}
                disabled={loading}
                data-testid="demo-login-button"
              >
                <Sparkles size={17} aria-hidden="true" />
                Try the demo account
              </button>
              <p className="auth-demo-hint">
                Demo: <code>demo@linknest.app</code> / <code>demo1234</code>
              </p>
            </>
          )}

          <p className="auth-switch">
            {isSignup ? (
              <>
                Already have an account? <Link href={`/login${nextQuery}`}>Log in</Link>
              </>
            ) : (
              <>
                New to SaveLink? <Link href={`/signup${nextQuery}`}>Create a free account</Link>
              </>
            )}
          </p>
        </div>
        <p className="auth-footnote">
          Tip: save any link from YouTube, TikTok, Instagram, Facebook, LinkedIn, X, or a regular website.
        </p>
      </section>
    </div>
  );
}
