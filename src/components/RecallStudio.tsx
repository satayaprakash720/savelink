"use client";

import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  Brain,
  Check,
  Eye,
  RotateCcw,
  Shuffle,
  Sparkles,
  Trophy,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { PlatformGlyph } from "@/components/ItemCard";
import { useToast } from "@/components/Toast";
import { formatPlatform } from "@/lib/format";
import { shuffleRecallCards, type RecallCard } from "@/lib/recall";

type Phase = "idle" | "active" | "done";

const CONFETTI = [
  { left: "8%", drift: "-18px", rotate: "-220deg", delay: "0ms", color: "#c8f169" },
  { left: "16%", drift: "22px", rotate: "190deg", delay: "90ms", color: "#ff7a59" },
  { left: "25%", drift: "-10px", rotate: "260deg", delay: "30ms", color: "#9bd8f2" },
  { left: "34%", drift: "16px", rotate: "-170deg", delay: "140ms", color: "#f5c55b" },
  { left: "43%", drift: "-24px", rotate: "210deg", delay: "60ms", color: "#ffb7d5" },
  { left: "52%", drift: "12px", rotate: "240deg", delay: "110ms", color: "#c8f169" },
  { left: "61%", drift: "24px", rotate: "-200deg", delay: "20ms", color: "#a8c4ff" },
  { left: "70%", drift: "-16px", rotate: "180deg", delay: "130ms", color: "#ff7a59" },
  { left: "79%", drift: "20px", rotate: "-240deg", delay: "50ms", color: "#f5c55b" },
  { left: "88%", drift: "-12px", rotate: "220deg", delay: "100ms", color: "#9bd8f2" },
];

export function RecallStudio({ cards }: { cards: RecallCard[] }) {
  const { toast } = useToast();
  const [phase, setPhase] = useState<Phase>("idle");
  const [queue, setQueue] = useState<RecallCard[]>([]);
  const [mastered, setMastered] = useState<ReadonlySet<string>>(new Set());
  const [againCount, setAgainCount] = useState(0);
  const [revealed, setRevealed] = useState(false);

  const total = cards.length;
  const current = phase === "active" ? queue[0] ?? null : null;

  const start = useCallback(() => {
    if (cards.length === 0) return;
    setQueue(shuffleRecallCards(cards));
    setMastered(new Set());
    setAgainCount(0);
    setRevealed(false);
    setPhase("active");
  }, [cards]);

  const endSession = useCallback(() => {
    setQueue([]);
    setRevealed(false);
    setPhase("done");
  }, []);

  const handleAgain = useCallback(() => {
    if (!current) return;
    setQueue((previous) => {
      const [first, ...rest] = previous;
      return first ? [...rest, first] : previous;
    });
    setAgainCount((count) => count + 1);
    setRevealed(false);
  }, [current]);

  const handleGot = useCallback(() => {
    if (!current) return;
    const nextMastered = new Set(mastered);
    nextMastered.add(current.id);
    const remaining = queue.slice(1);
    setMastered(nextMastered);
    setQueue(remaining);
    setRevealed(false);
    if (remaining.length === 0) {
      setPhase("done");
      toast(`Recall complete — ${nextMastered.size} of ${total} mastered.`);
    }
  }, [current, mastered, queue, toast, total]);

  // Optional keyboard shortcuts: Space reveals, A = again, G = got it.
  useEffect(() => {
    if (phase !== "active" || !current) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT" ||
          tag === "BUTTON" ||
          tag === "A" ||
          target.isContentEditable
        ) {
          return;
        }
      }

      const key = event.key.toLowerCase();
      if (!revealed && (event.key === " " || event.key === "Spacebar" || event.key === "Enter")) {
        event.preventDefault();
        setRevealed(true);
      } else if (revealed && key === "a") {
        event.preventDefault();
        handleAgain();
      } else if (revealed && key === "g") {
        event.preventDefault();
        handleGot();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [phase, current, revealed, handleAgain, handleGot]);

  if (total === 0) {
    return (
      <section className="recall-empty" data-testid="recall-empty">
        <span className="recall-empty-icon" aria-hidden="true">
          <Brain size={30} />
        </span>
        <h2>No cards yet</h2>
        <p>Save a link first. Its summary becomes your first flash card.</p>
        <Link href="/app" className="btn btn-primary">
          Save a link
          <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </section>
    );
  }

  if (phase === "idle") {
    return (
      <section className="recall-intro" data-testid="recall-idle">
        <div className="recall-intro-copy">
          <span className="pill pill-soft">
            <Brain size={14} aria-hidden="true" />
            {total} card{total === 1 ? "" : "s"} ready
          </span>
          <h2>Five minutes to make it stick.</h2>
          <p>
            Flip each card, answer in your head, then mark Again or Got it. Hard cards come back
            sooner so your memory does the heavy lifting.
          </p>
        </div>
        <div className="recall-intro-actions">
          <button
            type="button"
            className="btn btn-lime"
            onClick={start}
            data-testid="recall-start-button"
          >
            <Shuffle size={17} aria-hidden="true" />
            Start session
          </button>
          <Link href="/app/library" className="btn btn-secondary">
            Library
          </Link>
        </div>
      </section>
    );
  }

  if (phase === "done" || !current) {
    const allMastered = total > 0 && mastered.size === total;
    return (
      <section className="recall-done" data-testid="recall-done">
        <div className="recall-done-card">
          <div className="recall-confetti" aria-hidden="true">
            {CONFETTI.map((piece, index) => (
              <span
                key={index}
                className="recall-confetti-piece"
                style={
                  {
                    background: piece.color,
                    animationDelay: piece.delay,
                    "--confetti-left": piece.left,
                    "--confetti-drift": piece.drift,
                    "--confetti-rotate": piece.rotate,
                  } as CSSProperties
                }
              />
            ))}
          </div>
          <span className="recall-trophy" aria-hidden="true">
            <Trophy size={32} />
          </span>
          <p className="eyebrow">{allMastered ? "Deck cleared" : "Session ended"}</p>
          <h2 data-testid="recall-complete-title">{allMastered ? "Deck cleared." : "Good start."}</h2>
          <div className="recall-done-stats">
            <div className="recall-done-stat">
              <strong data-testid="recall-mastered-count">
                {mastered.size} <small>/ {total}</small>
              </strong>
              <span>mastered</span>
            </div>
            <div className="recall-done-stat">
              <strong>{againCount}</strong>
              <span>revisits</span>
            </div>
          </div>
          <div className="recall-done-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={start}
              data-testid="recall-restart-button"
            >
              <Shuffle size={16} aria-hidden="true" />
              Shuffle again
            </button>
            <Link href="/app/library" className="btn btn-secondary">
              Library
            </Link>
          </div>
        </div>
      </section>
    );
  }

  const progress = Math.round((mastered.size / total) * 100);

  return (
    <section className="recall-stage-active" data-testid="recall-active">
      <div className="recall-topbar">
        <div className="recall-progress-wrap">
          <div className="recall-progress-label">
            <span>
              {mastered.size} of {total} mastered
            </span>
            <span>
              {queue.length} card{queue.length === 1 ? "" : "s"} left
            </span>
          </div>
          <div
            className="recall-progress"
            role="progressbar"
            aria-label="Recall progress"
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={mastered.size}
            data-testid="recall-progress"
          >
            <span style={{ width: `${progress}%` }} />
          </div>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={endSession}
          data-testid="recall-end-button"
        >
          <X size={15} aria-hidden="true" />
          End
        </button>
      </div>

      <div className="recall-deck">
        <article className="recall-card" data-testid="recall-card">
          <div className="recall-card-top">
            <span className="recall-source">
              <PlatformGlyph platform={current.platform} size={14} />
              {formatPlatform(current.platform)}
            </span>
            <span className="recall-library">{current.groupName ?? "Just me"}</span>
          </div>

          <div>
            <p className="recall-prompt">What do you remember?</p>
            <h2 data-testid="recall-card-title">{current.title}</h2>
            {!revealed && current.keywords.length > 0 && (
              <div className="recall-cues" aria-label="Hints">
                {current.keywords.map((keyword) => (
                  <span key={keyword}>#{keyword}</span>
                ))}
              </div>
            )}
          </div>

          {revealed ? (
            <div className="recall-answer" data-testid="recall-answer" aria-live="polite">
              <div>
                <p className="recall-answer-label">
                  <Sparkles size={14} aria-hidden="true" />
                  The idea
                </p>
                <p className="recall-summary">{current.summary}</p>
              </div>
              {current.keyPoints.length > 0 && (
                <ul className="recall-points">
                  {current.keyPoints.map((point, index) => (
                    <li key={index}>{point}</li>
                  ))}
                </ul>
              )}
              <div className="recall-answer-links">
                <Link href={`/app/item/${current.itemId}`}>
                  Details
                  <ArrowUpRight size={14} aria-hidden="true" />
                </Link>
                <a href={current.url} target="_blank" rel="noopener noreferrer">
                  Original
                  <ArrowUpRight size={14} aria-hidden="true" />
                </a>
              </div>
            </div>
          ) : (
            <div className="recall-reveal-row">
              <button
                type="button"
                className="btn btn-primary btn-lg"
                onClick={() => setRevealed(true)}
                data-testid="recall-reveal-button"
                aria-keyshortcuts="Space"
              >
                <Eye size={18} aria-hidden="true" />
                Reveal answer
              </button>
              <span className="recall-keyhint">
                <kbd>Space</kbd>
              </span>
            </div>
          )}
        </article>
      </div>

      {revealed && (
        <div className="recall-actions">
          <button
            type="button"
            className="btn btn-secondary recall-grade"
            onClick={handleAgain}
            data-testid="recall-again-button"
            aria-keyshortcuts="A"
          >
            <RotateCcw size={17} aria-hidden="true" />
            Again
          </button>
          <button
            type="button"
            className="btn btn-lime recall-grade"
            onClick={handleGot}
            data-testid="recall-got-button"
            aria-keyshortcuts="G"
          >
            <Check size={18} aria-hidden="true" />
            Got it
          </button>
        </div>
      )}

      <p className="recall-keys" aria-hidden="true">
        <span>
          <kbd>Space</kbd> reveal
        </span>
        <span>
          <kbd>A</kbd> again
        </span>
        <span>
          <kbd>G</kbd> got it
        </span>
      </p>
    </section>
  );
}
