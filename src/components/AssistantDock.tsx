"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowUp,
  BookOpen,
  ChevronRight,
  Globe,
  Loader2,
  Sparkles,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useToast } from "@/components/Toast";
import { formatPlatform, kindLabel } from "@/lib/format";
import type {
  AssistantCoachPlan,
  AssistantResponse,
  AssistantSource,
  Item,
  WebPick,
  WebSearchProvider,
} from "@/lib/types";

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  items?: Item[];
  picks?: WebPick[];
  sources?: AssistantSource[];
  suggestions?: string[];
  coach?: AssistantCoachPlan;
  webProvider?: WebSearchProvider;
  isError?: boolean;
};

const WELCOME: ChatMessage = {
  id: "welcome",
  role: "assistant",
  content:
    "Hi, I'm Nest. Ask about your links, videos, and files — or paste a URL to save.",
  suggestions: [
    "I want to improve my knowledge in UI design",
    "What should I watch next?",
    "Premium picks for focus",
    "How do I use Recall?",
  ],
};

function nextId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function AssistantDock() {
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([WELCOME]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const sendRef = useRef<(raw: string) => void>(() => {});

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 60);
    return () => window.clearTimeout(timer);
  }, [open]);

  // Home-page prompts (and any future "Ask Nest about this" links) open the
  // dock with a ready-to-send message.
  useEffect(() => {
    const handleOpen = (event: Event) => {
      const detail = (event as CustomEvent<{ prompt?: string }>).detail;
      setOpen(true);
      const prompt = typeof detail?.prompt === "string" ? detail.prompt.trim() : "";
      if (prompt) {
        window.setTimeout(() => sendRef.current(prompt), 80);
      }
    };
    window.addEventListener("linknest:assistant-open", handleOpen);
    return () => window.removeEventListener("linknest:assistant-open", handleOpen);
  }, []);

  useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const list = listRef.current;
    if (!list) return;
    const last = messages[messages.length - 1];
    if (last?.coach) {
      // A learning check-in is long: start at the top of its card instead of
      // jumping past it to the tail of the reply.
      const replies = list.querySelectorAll<HTMLElement>('[data-testid="assistant-reply"]');
      const target = replies[replies.length - 1];
      if (target) {
        const top =
          target.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop;
        list.scrollTop = Math.max(0, top - 8);
        return;
      }
    }
    list.scrollTop = list.scrollHeight;
  }, [messages, loading, open]);

  async function sendMessage(raw: string) {
    const message = raw.trim();
    if (!message || loading) return;

    const history = messages
      .filter((entry) => entry.id !== WELCOME.id)
      .slice(-6)
      .map((entry) => ({ role: entry.role, content: entry.content }));

    setMessages((current) => [
      ...current,
      { id: nextId("user"), role: "user", content: message },
    ]);
    setInput("");
    setLoading(true);

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, history }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        response?: AssistantResponse;
        error?: string;
      };
      if (!response.ok || !data.response) {
        throw new Error(data.error || "Nest couldn't answer just now. Please try again.");
      }
      const result = data.response;
      setMessages((current) => [
        ...current,
        {
          id: nextId("nest"),
          role: "assistant",
          content: result.reply,
          items: result.items,
          picks: result.picks,
          sources: result.sources,
          suggestions: result.suggestions,
          coach: result.coach,
          webProvider: result.webProvider,
        },
      ]);
      if (result.saved) router.refresh();
    } catch (error) {
      const text =
        error instanceof Error ? error.message : "Nest couldn't answer just now. Please try again.";
      setMessages((current) => [
        ...current,
        { id: nextId("err"), role: "assistant", content: text, isError: true },
      ]);
      toast(text, "error");
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendMessage(input);
  }

  useEffect(() => {
    sendRef.current = sendMessage;
  });

  if (!open) {
    return (
      <button
        type="button"
        className="assistant-launcher"
        onClick={() => setOpen(true)}
        aria-label="Open Nest assistant"
        aria-expanded={false}
        data-testid="assistant-launcher"
      >
        <span className="assistant-launcher-icon" aria-hidden="true">
          <Sparkles size={17} />
        </span>
        Ask Nest
      </button>
    );
  }

  return (
    <section
      id="nest-assistant-panel"
      className="assistant-panel"
      role="dialog"
      aria-labelledby="assistant-heading"
      data-testid="assistant-panel"
    >
      <header className="assistant-head">
        <span className="assistant-avatar" aria-hidden="true">
          <Sparkles size={17} />
        </span>
        <div className="assistant-head-text">
          <strong id="assistant-heading">Nest</strong>
          <small>Links, videos &amp; files</small>
        </div>
        <button
          type="button"
          className="icon-button assistant-close"
          onClick={() => setOpen(false)}
          aria-label="Close assistant"
          data-testid="assistant-close"
        >
          <X size={18} aria-hidden="true" />
        </button>
      </header>

      <div
        className="assistant-messages"
        ref={listRef}
        aria-live="polite"
        data-testid="assistant-messages"
      >
        {messages.map((message) =>
          message.role === "user" ? (
            <div
              key={message.id}
              className="assistant-bubble assistant-bubble-user"
              data-testid="assistant-user-message"
            >
              <p>{message.content}</p>
            </div>
          ) : (
            <div
              key={message.id}
              className={`assistant-bubble assistant-bubble-bot${message.isError ? " is-error" : ""}`}
              data-testid="assistant-reply"
            >
              <p>{message.content}</p>

              {message.coach && (
                <div className="assistant-coach" data-testid="assistant-coach">
                  <div className="assistant-coach-head">
                    <span className="assistant-coach-icon" aria-hidden="true">
                      <BookOpen size={15} />
                    </span>
                    <div>
                      <span className="assistant-coach-eyebrow">Learning check-in</span>
                      <strong>{message.coach.topic}</strong>
                    </div>
                    <span
                      className={`assistant-coach-level is-${message.coach.level}`}
                      data-testid="assistant-coach-level"
                    >
                      {message.coach.levelLabel}
                    </span>
                  </div>

                  <p className="assistant-coach-snapshot" data-testid="assistant-coach-snapshot">
                    {message.coach.snapshot}
                  </p>

                  <div className="assistant-coach-stats" data-testid="assistant-coach-stats">
                    {message.coach.stats.map((stat) => (
                      <div key={stat.label} className="assistant-coach-stat">
                        <strong>{stat.value}</strong>
                        <small>{stat.label}</small>
                      </div>
                    ))}
                  </div>

                  {message.coach.notes.length > 0 && (
                    <div className="assistant-coach-section" data-testid="assistant-coach-notes">
                      <p className="assistant-coach-label">From your notes</p>
                      {message.coach.notes.map((note) => (
                        <blockquote
                          key={`${note.title}-${note.excerpt}`}
                          className="assistant-coach-note"
                          data-testid="assistant-coach-note"
                        >
                          <strong>{note.title}</strong>
                          <span>{note.excerpt}</span>
                        </blockquote>
                      ))}
                    </div>
                  )}

                  {message.coach.strengths.length > 0 && (
                    <div
                      className="assistant-coach-section"
                      data-testid="assistant-coach-strengths"
                    >
                      <p className="assistant-coach-label">What you already cover</p>
                      <ul className="assistant-coach-list is-strength">
                        {message.coach.strengths.map((strength) => (
                          <li key={strength}>{strength}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {message.coach.gaps.length > 0 && (
                    <div
                      className="assistant-coach-section"
                      data-testid="assistant-coach-gaps"
                    >
                      <p className="assistant-coach-label">Where to grow next</p>
                      <div className="assistant-coach-gaps">
                        {message.coach.gaps.map((gap) => (
                          <span key={gap} className="assistant-coach-gap">
                            {gap}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {message.coach.nextSteps.length > 0 && (
                    <div
                      className="assistant-coach-section"
                      data-testid="assistant-coach-next-steps"
                    >
                      <p className="assistant-coach-label">Your next steps</p>
                      <ol className="assistant-coach-steps">
                        {message.coach.nextSteps.map((step) => (
                          <li key={step}>{step}</li>
                        ))}
                      </ol>
                    </div>
                  )}
                </div>
              )}

              {message.items && message.items.length > 0 && (
                <div className="assistant-results">
                  {message.items.map((item) => (
                    <Link
                      key={item.id}
                      href={`/app/item/${item.id}`}
                      className="assistant-item"
                      onClick={() => setOpen(false)}
                      data-testid="assistant-item-link"
                    >
                      <span className="assistant-item-body">
                        <strong>{item.title}</strong>
                        <small>
                          {formatPlatform(item.platform)} · {kindLabel(item.kind)}
                        </small>
                        <span>{item.summary || item.description || "No summary yet."}</span>
                      </span>
                      <ChevronRight size={16} aria-hidden="true" />
                    </Link>
                  ))}
                </div>
              )}

              {message.sources && message.sources.length > 0 && (
                <div className="assistant-sources" data-testid="assistant-sources">
                  <p className="assistant-sources-label">Sources</p>
                  {message.sources.map((source) => (
                    <div
                      key={`${source.ref}-${source.kind}-${source.itemId ?? source.fileId ?? source.href}`}
                      className="assistant-source"
                      data-testid="assistant-source"
                      data-source-kind={source.kind}
                    >
                      <div className="assistant-source-top">
                        <span className="assistant-source-ref">{source.ref}</span>
                        {source.kind === "item" ? (
                          <Link
                            href={source.href}
                            className="assistant-source-title"
                            onClick={() => setOpen(false)}
                            data-testid="assistant-source-item"
                          >
                            {source.title}
                          </Link>
                        ) : (
                          <a
                            href={source.href}
                            className="assistant-source-title"
                            data-testid="assistant-source-file"
                          >
                            {source.title}
                            {source.page ? ` · p. ${source.page}` : ""}
                          </a>
                        )}
                      </div>
                      {source.snippet && (
                        <p className="assistant-source-snippet">{source.snippet}</p>
                      )}
                      {source.kind === "file" && (
                        <a
                          href={source.href}
                          className="assistant-source-download"
                          data-testid="assistant-source-download"
                        >
                          Download
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {message.picks && message.picks.length > 0 && (
                <div className="assistant-picks" data-testid="assistant-picks">
                  <p className="assistant-picks-label">
                    <Globe size={13} aria-hidden="true" />
                    {message.webProvider === "google" ? "Google picks" : "Extra web picks"}
                  </p>
                  {message.picks.map((pick) => (
                    <a
                      key={pick.url}
                      href={pick.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="assistant-pick"
                      data-testid="assistant-pick"
                    >
                      <span className="assistant-pick-domain">{pick.domain}</span>
                      <strong>{pick.title}</strong>
                      {pick.snippet && <small>{pick.snippet}</small>}
                    </a>
                  ))}
                  <p className="assistant-picks-note">
                    {message.webProvider === "google"
                      ? "Google Programmable Search results · no paywalls bypassed."
                      : "Public search results · no paywalls bypassed."}
                  </p>
                </div>
              )}

              {message.suggestions && message.suggestions.length > 0 && (
                <div className="assistant-suggestions">
                  {message.suggestions.map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      className="assistant-chip"
                      onClick={() => void sendMessage(suggestion)}
                      disabled={loading}
                      data-testid="assistant-suggestion"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ),
        )}

        {loading && (
          <div
            className="assistant-bubble assistant-bubble-bot assistant-thinking"
            role="status"
            data-testid="assistant-loading"
          >
            <Loader2 size={15} className="spin" aria-hidden="true" />
            <span>Looking through your library…</span>
          </div>
        )}
      </div>

      <form className="assistant-composer" onSubmit={handleSubmit}>
        <input
          ref={inputRef}
          type="text"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="Ask about your links, videos, and files, or paste a URL to save…"
          aria-label="Message Nest"
          autoComplete="off"
          maxLength={2000}
          data-testid="assistant-input"
        />
        <button
          type="submit"
          className="assistant-send"
          disabled={loading || !input.trim()}
          aria-label="Send message"
          data-testid="assistant-send"
        >
          {loading ? (
            <Loader2 size={17} className="spin" aria-hidden="true" />
          ) : (
            <ArrowUp size={18} aria-hidden="true" />
          )}
        </button>
      </form>
    </section>
  );
}
