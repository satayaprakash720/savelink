"use client";

import { BookOpen, MessageSquareText, Sparkles } from "lucide-react";

const PROMPTS = [
  { label: "UI design", prompt: "I want to improve my knowledge in UI design" },
  { label: "Web development", prompt: "I want to improve my knowledge in web development" },
  { label: "Data science", prompt: "I want to improve my knowledge in data science" },
];

function openCoach(prompt: string) {
  window.dispatchEvent(
    new CustomEvent("linknest:assistant-open", {
      detail: { prompt },
    }),
  );
}

/**
 * Home-page entry point for the learning coach. It opens Nest with a ready
 * prompt so people discover that Nest can check their notes and map a path.
 */
export function CoachCallout() {
  return (
    <section
      className="coach-callout"
      aria-labelledby="coach-callout-title"
      data-testid="home-coach-callout"
    >
      <span className="coach-callout-orbit" aria-hidden="true" />
      <div className="coach-callout-copy">
        <span className="coach-callout-badge">
          <Sparkles size={14} aria-hidden="true" />
          Nest learning coach
        </span>
        <h2 id="coach-callout-title">Turn saved links into a skill plan.</h2>
        <p>
          Nest reads your notes and saved items, shows what you already understand, and gives you
          the next concrete steps. Pick a topic to try it:
        </p>
        <div className="coach-callout-chips">
          {PROMPTS.map((entry, index) => (
            <button
              key={entry.label}
              type="button"
              className={`coach-callout-chip${index === 0 ? " is-primary" : ""}`}
              onClick={() => openCoach(entry.prompt)}
              data-testid={index === 0 ? "coach-callout-cta" : `coach-callout-${entry.label.toLowerCase().replace(/\s+/g, "-")}`}
            >
              {index === 0 ? (
                <BookOpen size={15} aria-hidden="true" />
              ) : (
                <MessageSquareText size={14} aria-hidden="true" />
              )}
              {entry.label}
            </button>
          ))}
        </div>
      </div>
      <div className="coach-callout-preview" aria-hidden="true">
        <div className="coach-preview-head">
          <span className="coach-preview-avatar">
            <Sparkles size={14} />
          </span>
          <div>
            <strong>Learning check-in</strong>
            <small>UI design</small>
          </div>
          <span className="coach-preview-level">Building momentum</span>
        </div>
        <div className="coach-preview-stats">
          <div>
            <strong>3</strong>
            <small>Saved items</small>
          </div>
          <div>
            <strong>2</strong>
            <small>Your notes</small>
          </div>
          <div>
            <strong>4/7</strong>
            <small>Areas covered</small>
          </div>
        </div>
        <div className="coach-preview-step">
          <span>Next step</span>
          <p>Set a 3-step type scale and check spacing on one real screen.</p>
        </div>
      </div>
    </section>
  );
}
