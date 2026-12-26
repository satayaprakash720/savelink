"use client";

import Link from "next/link";
import {
  AlertCircle,
  Bookmark,
  Filter,
  RefreshCw,
  Search,
  Sparkles,
  Tag,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ItemCard } from "@/components/ItemCard";
import { truncate } from "@/lib/format";
import type { Group, Item, SearchResponse } from "@/lib/types";

type LibraryViewProps = {
  groups: Group[];
  initialItems: Item[];
  initialQuery?: string;
  initialScope?: string;
  initialPlatform?: string;
  initialKind?: string;
  lockedGroupId?: string;
  /** When set, browses this accepted friend's read-only personal library. */
  friendId?: string;
  friendName?: string;
  heading?: string;
  subheading?: string;
  compact?: boolean;
  showHeader?: boolean;
};

const PLATFORMS = [
  { value: "all", label: "All platforms" },
  { value: "youtube", label: "YouTube" },
  { value: "tiktok", label: "TikTok" },
  { value: "instagram", label: "Instagram" },
  { value: "facebook", label: "Facebook" },
  { value: "x", label: "X" },
  { value: "linkedin", label: "LinkedIn" },
  { value: "reddit", label: "Reddit" },
  { value: "spotify", label: "Spotify" },
  { value: "website", label: "Websites" },
];

const KINDS = [
  { value: "all", label: "All types" },
  { value: "video", label: "Videos" },
  { value: "article", label: "Articles" },
  { value: "page", label: "Web pages" },
];

function validInitialScope(scope: string | undefined, groups: Group[], lockedGroupId?: string): string {
  if (lockedGroupId) return `group:${lockedGroupId}`;
  if (scope === "all" || scope === "personal") return scope;
  if (scope?.startsWith("group:")) {
    const id = scope.slice("group:".length);
    if (groups.some((group) => group.id === id)) return scope;
  }
  return "all";
}

export function LibraryView({
  groups,
  initialItems,
  initialQuery = "",
  initialScope = "all",
  initialPlatform = "all",
  initialKind = "all",
  lockedGroupId,
  friendId,
  friendName,
  heading = "Everything you meant to remember.",
  subheading = "Search by title, keyword, transcript, your notes — or simply describe what you remember.",
  compact = false,
  showHeader = true,
}: LibraryViewProps) {
  const defaultScope = validInitialScope(initialScope, groups, lockedGroupId);
  const defaultPlatform = PLATFORMS.some((entry) => entry.value === initialPlatform) ? initialPlatform : "all";
  const defaultKind = KINDS.some((entry) => entry.value === initialKind) ? initialKind : "all";

  const [items, setItems] = useState<Item[]>(initialItems);
  const [query, setQuery] = useState(initialQuery);
  const [scope, setScope] = useState(lockedGroupId ? `group:${lockedGroupId}` : defaultScope);
  const [platform, setPlatform] = useState(defaultPlatform);
  const [kind, setKind] = useState(defaultKind);
  const [tag, setTag] = useState<string | null>(null);
  const [mode, setMode] = useState<SearchResponse["mode"]>("browse");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const skipInitialFetch = useRef(true);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      const params = new URLSearchParams();
      const trimmed = query.trim();
      if (trimmed) params.set("q", trimmed);
      if (!friendId) {
        if (lockedGroupId) {
          params.set("groupId", lockedGroupId);
        } else if (scope === "personal") {
          params.set("personal", "true");
        } else if (scope.startsWith("group:")) {
          params.set("groupId", scope.slice("group:".length));
        }
      }
      if (platform !== "all") params.set("platform", platform);
      if (kind !== "all") params.set("kind", kind);
      if (tag) params.set("tag", tag);
      params.set("limit", "120");

      const requestUrl = friendId
        ? `/api/friends/${friendId}/items?${params.toString()}`
        : `/api/items?${params.toString()}`;

      setLoading(true);
      setError(null);
      try {
        const response = await fetch(requestUrl, {
          signal,
          headers: { Accept: "application/json" },
        });
        type LibraryResponse = Partial<SearchResponse> & { error?: string };
        let data: LibraryResponse | null = null;
        try {
          data = (await response.json()) as LibraryResponse;
        } catch {
          // handled below
        }
        if (!response.ok || !data || !Array.isArray(data.items)) {
          throw new Error(
            data?.error ||
              (friendId
                ? "We couldn't load this friend's library. Please try again."
                : "We couldn't load your library. Please try again."),
          );
        }
        setItems(data.items);
        setMode(data.mode ?? "keyword");
        setLoading(false);
      } catch (fetchError) {
        if ((fetchError as Error).name === "AbortError") return;
        setError(
          fetchError instanceof Error
            ? fetchError.message
            : friendId
              ? "We couldn't load this friend's library. Please try again."
              : "We couldn't load your library. Please try again.",
        );
        setLoading(false);
      }
    },
    [query, scope, platform, kind, tag, lockedGroupId, friendId],
  );

  useEffect(() => {
    if (skipInitialFetch.current) {
      skipInitialFetch.current = false;
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void load(controller.signal);
    }, 280);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [load, reloadKey]);

  const filtersActive = useMemo(() => {
    return (
      query.trim() !== "" ||
      (!lockedGroupId && !friendId && scope !== "all") ||
      platform !== "all" ||
      kind !== "all" ||
      tag !== null
    );
  }, [query, scope, platform, kind, tag, lockedGroupId, friendId]);

  function clearFilters() {
    setQuery("");
    if (!lockedGroupId && !friendId) setScope("all");
    setPlatform("all");
    setKind("all");
    setTag(null);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Trigger an immediate refresh; the effect is debounced, so call directly.
    if (skipInitialFetch.current) skipInitialFetch.current = false;
    setReloadKey((value) => value + 1);
  }

  const resultLabel = `${items.length} ${items.length === 1 ? "link" : "links"}`;

  return (
    <section className={`library-view${compact ? " library-view-compact" : ""}`} aria-label="Link library">
      {showHeader && (
        <header className="page-head library-head">
          <div>
            <p className="eyebrow">Library</p>
            <h1>{heading}</h1>
            <p className="page-sub">{subheading}</p>
          </div>
        </header>
      )}

      <div className="library-toolbar">
        <form className="library-search" onSubmit={handleSubmit} role="search">
          <Search size={20} aria-hidden="true" />
          <input
            type="search"
            data-testid="library-search-input"
            aria-label={friendId ? `Search ${friendName ?? "friend"}'s library` : "Search your library"}
            placeholder={
              friendId
                ? "Try “the video about habits” or a keyword…"
                : "Try “the video about habits I saved” or a keyword…"
            }
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            maxLength={200}
            autoComplete="off"
          />
          {loading && <span className="search-spinner" aria-hidden="true" />}
          {query && !loading && (
            <button
              type="button"
              className="search-clear"
              onClick={() => setQuery("")}
              aria-label="Clear search"
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </form>

        <div className="library-filters">
          {!lockedGroupId && !friendId && (
            <div className="scope-pills" role="group" aria-label="Filter by library">
              <button
                type="button"
                className={`filter-pill${scope === "all" ? " is-active" : ""}`}
                onClick={() => setScope("all")}
                aria-pressed={scope === "all"}
              >
                All links
              </button>
              <button
                type="button"
                className={`filter-pill${scope === "personal" ? " is-active" : ""}`}
                onClick={() => setScope("personal")}
                aria-pressed={scope === "personal"}
              >
                Just me
              </button>
              {groups.map((group) => {
                const value = `group:${group.id}`;
                return (
                  <button
                    key={group.id}
                    type="button"
                    className={`filter-pill${scope === value ? " is-active" : ""}`}
                    onClick={() => setScope(value)}
                    aria-pressed={scope === value}
                  >
                    {group.name}
                  </button>
                );
              })}
            </div>
          )}

          <div className="select-filters">
            <label className="select-wrap">
              <Filter size={15} aria-hidden="true" />
              <span className="sr-only">Platform</span>
              <select
                value={platform}
                onChange={(event) => setPlatform(event.target.value)}
                aria-label="Filter by platform"
              >
                {PLATFORMS.map((entry) => (
                  <option key={entry.value} value={entry.value}>
                    {entry.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="select-wrap">
              <span className="sr-only">Content type</span>
              <select
                value={kind}
                onChange={(event) => setKind(event.target.value)}
                aria-label="Filter by content type"
              >
                {KINDS.map((entry) => (
                  <option key={entry.value} value={entry.value}>
                    {entry.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {(tag || filtersActive) && (
          <div className="active-filters">
            {tag && (
              <button type="button" className="active-tag" onClick={() => setTag(null)}>
                <Tag size={13} aria-hidden="true" />
                {tag}
                <X size={13} aria-hidden="true" />
              </button>
            )}
            {filtersActive && (
              <button type="button" className="clear-filters" onClick={clearFilters}>
                Clear filters
              </button>
            )}
          </div>
        )}
      </div>

      <div className="library-meta" aria-live="polite">
        <p className="library-count">
          {loading ? (
            friendId ? `Searching ${friendName ?? "their"}'s library…` : "Searching your library…"
          ) : (
            <>
              <strong>{resultLabel}</strong>
              {query.trim() ? ` for “${truncate(query.trim(), 70)}”` : ""}
              {platform !== "all" ? ` · ${PLATFORMS.find((p) => p.value === platform)?.label}` : ""}
              {kind !== "all" ? ` · ${KINDS.find((k) => k.value === kind)?.label}` : ""}
            </>
          )}
        </p>
        {!loading && query.trim() && items.length > 0 && (
          <span className={`search-mode${mode === "semantic" ? " is-semantic" : ""}`}>
            {mode === "semantic" ? (
              <>
                <Sparkles size={13} aria-hidden="true" /> Smart search: keywords + meaning
              </>
            ) : (
              <>
                <Search size={13} aria-hidden="true" /> Keyword search
              </>
            )}
          </span>
        )}
      </div>

      {error ? (
        <div className="empty-card library-error" role="alert">
          <AlertCircle size={28} aria-hidden="true" />
          <h3>We couldn&apos;t load your library</h3>
          <p>{error}</p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setReloadKey((v) => v + 1)}>
            <RefreshCw size={15} aria-hidden="true" />
            Try again
          </button>
        </div>
      ) : loading ? (
        <div className="items-grid" aria-hidden="true">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="skeleton-card">
              <div className="skeleton-thumb" />
              <div className="skeleton-body">
                <span className="skeleton-line skeleton-line-sm" />
                <span className="skeleton-line skeleton-line-lg" />
                <span className="skeleton-line" />
                <span className="skeleton-line skeleton-line-md" />
              </div>
            </div>
          ))}
        </div>
      ) : items.length > 0 ? (
        <div className="items-grid">
          {items.map((item) => (
            <ItemCard key={item.id} item={item} onTagClick={(clicked) => setTag(clicked)} />
          ))}
        </div>
      ) : filtersActive ? (
        <div className="empty-card" data-testid="library-empty-results">
          <span className="empty-round-icon">
            <Search size={26} aria-hidden="true" />
          </span>
          <h3>No links match that yet</h3>
          <p>
            Try fewer words, another keyword, or a different filter. As your library grows, searches
            get better too.
          </p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={clearFilters}>
            Clear search &amp; filters
          </button>
        </div>
      ) : (
        <div className="empty-card">
          <span className="empty-round-icon">
            <Bookmark size={26} aria-hidden="true" />
          </span>
          <h3>Nothing saved here yet</h3>
          <p>
            {friendId
              ? `${friendName ?? "This friend"} hasn't saved any personal links yet.`
              : "Save a YouTube video, TikTok, Instagram reel, article or any other link, and it will show up here with a summary you can search."}
          </p>
          {!friendId && (
            <Link href="/app?add=1" className="btn btn-primary btn-sm">
              Save your first link
            </Link>
          )}
        </div>
      )}
    </section>
  );
}
