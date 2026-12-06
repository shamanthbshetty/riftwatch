"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "@/lib/tauri-router";
import type { SearchResult } from "@/lib/allanime";
import type { MovieResult } from "@/lib/movies";
import type { RecentSearch } from "./recent-searches";

// The Ctrl+K search overlay: live suggestions from the anime/movie search
// endpoints, plus the persisted recent-search list.
export default function SearchOverlay({
  open,
  onOpenChange,
  isMovies,
  tab,
  recentSearches,
  onSaveRecentSearch,
  onRemoveRecentSearch,
  onClearRecentSearches,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isMovies: boolean;
  tab: string;
  recentSearches: RecentSearch[];
  onSaveRecentSearch: (query: string, thumb?: string) => void;
  onRemoveRecentSearch: (idx: number) => void;
  onClearRecentSearches: () => void;
}) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [animeSuggestions, setAnimeSuggestions] = useState<SearchResult[]>([]);
  const [movieSuggestions, setMovieSuggestions] = useState<MovieResult[]>([]);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  const [loading, setLoading] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchWrapRef = useRef<HTMLDivElement>(null);
  const searchListRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout>>(null);
  // Latest suggestions fetch — aborted when a newer keystroke debounce fires
  // or the tab flips, so a slow response can never overwrite fresher results.
  const searchAbortRef = useRef<AbortController | null>(null);

  const suggestions = isMovies
    ? movieSuggestions.map((m) => ({ id: m.id, label: m.title || m.name || "", sub: "", dub: "", img: m.poster_path }))
    : animeSuggestions.map((a) => ({
        id: a._id,
        label: a.englishName || a.name,
        sub: String(a.availableEpisodes?.sub ?? 0),
        dub: String(a.availableEpisodes?.dub ?? 0),
        img: a.thumbnail,
      }));

  function fetchSuggestions(query: string) {
    if (!query.trim()) {
      setAnimeSuggestions([]);
      setMovieSuggestions([]);
      setSuggestionsOpen(false);
      return;
    }
    setLoading(true);
    searchAbortRef.current?.abort();
    const ctrl = new AbortController();
    searchAbortRef.current = ctrl;
    const url = isMovies
      ? `/api/movies/search?q=${encodeURIComponent(query.trim())}`
      : `/api/search?q=${encodeURIComponent(query.trim())}`;
    fetch(url, { signal: ctrl.signal })
      .then((r) => r.json())
      .then((data) => {
        if (searchAbortRef.current !== ctrl) return;
        if (isMovies) {
          if (data.results) {
            setMovieSuggestions(data.results.slice(0, 8));
            setSuggestionsOpen(true);
          }
        } else {
          if (Array.isArray(data)) {
            setAnimeSuggestions(data.slice(0, 8));
            setSuggestionsOpen(true);
          }
        }
      })
      .catch(() => {
        if (searchAbortRef.current !== ctrl) return;
        setAnimeSuggestions([]);
        setMovieSuggestions([]);
        setSuggestionsOpen(false);
      })
      .finally(() => {
        if (searchAbortRef.current === ctrl) setLoading(false);
      });
  }

  function onSearchChange(val: string) {
    setQ(val);
    setActiveIdx(-1);
    clearTimeout(timerRef.current!);
    timerRef.current = setTimeout(() => fetchSuggestions(val), 300);
  }

  // Clear the pending debounce on unmount — otherwise it fires setState after
  // the Nav is gone (search overlay closes → remount cycle). Abort any
  // in-flight suggestions fetch too, and when the tab flips (its endpoint
  // changed under the response).
  useEffect(() => {
    searchAbortRef.current?.abort();
  }, [isMovies]);
  useEffect(
    () => () => {
      clearTimeout(timerRef.current!);
      searchAbortRef.current?.abort();
    },
    [],
  );

  function selectItem(idx: number) {
    setSuggestionsOpen(false);
    setQ("");
    onOpenChange(false);
    if (isMovies) {
      const m = movieSuggestions[idx];
      if (m) {
        onSaveRecentSearch(m.title || m.name || "", m.poster_path || "");
        router.push(`/movies/${m.id}?type=${m.media_type === "tv" ? "tv" : "movie"}`);
      }
    } else {
      const a = animeSuggestions[idx];
      if (a) {
        onSaveRecentSearch(a.englishName || a.name, a.thumbnail || "");
        router.push(`/anime/${a._id}`);
      }
    }
  }

  function onSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!q.trim()) {
      // Index space: recent searches only.
      const ri = activeIdx;
      if (ri >= 0 && ri < recentSearches.length) {
        const r = recentSearches[ri];
        onOpenChange(false);
        setActiveIdx(-1);
        router.push(`/?tab=${r.tab}&q=${encodeURIComponent(r.q)}`);
      }
      return;
    }
    if (activeIdx >= 0 && activeIdx < suggestions.length) {
      selectItem(activeIdx);
      return;
    }
    if (q.trim()) {
      setSuggestionsOpen(false);
      onOpenChange(false);
      onSaveRecentSearch(q);
      router.push(`/?tab=${tab}&q=${encodeURIComponent(q.trim())}`);
    }
  }

  // Empty query: recent searches (keyboard navigable).
  const actionList = !q.trim() && !suggestionsOpen ? recentSearches.map((r) => ({ id: r.q, label: r.q })) : [];

  function onSearchKeyDown(e: React.KeyboardEvent) {
    const list = suggestionsOpen && suggestions.length > 0 ? suggestions : actionList;
    if (list.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIdx((i) => (i + 1) % list.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIdx((i) => (i - 1 + list.length) % list.length);
    } else if (e.key === "Escape") {
      setSuggestionsOpen(false);
    }
  }

  // Scroll active suggestion into view
  useEffect(() => {
    if (activeIdx < 0 || !searchListRef.current) return;
    const el = searchListRef.current.children[activeIdx] as HTMLElement | undefined;
    el?.scrollIntoView({ block: "nearest" });
  }, [activeIdx]);

  // Focus input when overlay opens
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => searchInputRef.current?.focus(), 50);
    return () => clearTimeout(t);
  }, [open]);

  // Reset the query when the overlay closes. Deriving from the open state avoids
  // clearing on the render that opens it, and needs no setState in the effect.
  const wasSearchOpen = useRef(false);
  useEffect(() => {
    if (wasSearchOpen.current && !open) {
      setQ("");
      setSuggestionsOpen(false);
      setAnimeSuggestions([]);
      setMovieSuggestions([]);
      setActiveIdx(-1);
    }
    wasSearchOpen.current = open;
  }, [open]);

  // Close search on Escape
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onOpenChange(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  // Click outside search suggestions to close
  useEffect(() => {
    if (!open) return;
    function onClick(e: MouseEvent) {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) setSuggestionsOpen(false);
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[60] bg-background/80 backdrop-blur-xl flex items-start justify-center pt-[18vh] animate-fade-in">
      <div ref={searchWrapRef} className="w-full max-w-2xl px-4">
        <form onSubmit={onSearchSubmit} className="relative">
          <input
            ref={searchInputRef}
            type="text"
            value={q}
            onChange={(e) => onSearchChange(e.target.value)}
            onKeyDown={onSearchKeyDown}
            onFocus={() => {
              if (suggestions.length > 0) setSuggestionsOpen(true);
              setActiveIdx(-1);
            }}
            placeholder={isMovies ? "Search movies & TV shows..." : "Search anime..."}
            className="w-full bg-surface border border-border rounded-2xl px-6 py-4 pr-28 text-foreground text-lg placeholder:text-text-secondary focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/20 transition-[border-color,box-shadow] shadow-2xl shadow-black/30"
          />
          <button
            type="button"
            onClick={() => {
              onOpenChange(false);
              // Full navigation: a static export has no RSC payload for a
              // query-string route, so a router.push can hang on the
              // loading boundary instead of opening the filter page.
              // eslint-disable-next-line @next/next/no-location-assign-relative-destination
              window.location.assign(`/browse/filter${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ""}`);
            }}
            title="Filter search results"
            aria-label="Filter search results"
            className="absolute right-16 top-1/2 -translate-y-1/2 p-2 rounded-lg text-text-muted hover:text-foreground hover:bg-surface-hover transition-colors"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 5h18M6 12h12M10 19h4" />
            </svg>
          </button>
          <button
            type="submit"
            className="absolute right-4 top-1/2 -translate-y-1/2 bg-accent hover:bg-accent-hover text-white p-2.5 rounded-xl transition-colors"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2.5}
                d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
              />
            </svg>
          </button>

          {suggestionsOpen && suggestions.length > 0 && (
            <div
              ref={searchListRef}
              className="absolute top-full left-0 right-0 mt-2 bg-surface border border-border rounded-2xl overflow-hidden shadow-2xl shadow-black/40 max-h-96 overflow-y-auto z-50 animate-menu-in origin-top"
            >
              {suggestions.map((item, i) => (
                <button
                  key={String(item.id)}
                  type="button"
                  onMouseDown={() => selectItem(i)}
                  onMouseEnter={() => setActiveIdx(i)}
                  className={`w-full flex items-center gap-3 px-4 py-3 text-left transition-colors ${i === activeIdx ? "bg-surface-hover" : "hover:bg-surface-hover"}`}
                >
                  <div className="relative w-10 h-14 rounded-lg overflow-hidden bg-background flex-shrink-0">
                    {item.img ? (
                      <Image
                        src={isMovies ? `https://image.tmdb.org/t/p/w185${item.img}` : item.img}
                        alt=""
                        fill
                        className="object-cover"
                        unoptimized
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-text-muted text-[9px]">
                        N/A
                      </div>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{item.label}</p>
                    {!isMovies && (
                      <div className="flex items-center gap-1.5 mt-0.5">
                        {Number(item.sub) > 0 && (
                          <span className="text-[10px] font-bold bg-badge-sub/90 text-white px-1.5 py-0.5 rounded-full">
                            SUB {item.sub}
                          </span>
                        )}
                        {Number(item.dub) > 0 && (
                          <span className="text-[10px] font-bold bg-badge-dub/90 text-black px-1.5 py-0.5 rounded-full">
                            DUB {item.dub}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                  <svg
                    className="w-4 h-4 text-text-secondary flex-shrink-0"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                  </svg>
                </button>
              ))}
            </div>
          )}

          {suggestionsOpen && loading && (
            <div className="absolute top-full left-0 right-0 mt-2 bg-surface border border-border rounded-2xl p-4 text-center text-text-muted text-sm shadow-2xl z-50 animate-menu-in origin-top">
              Searching...
            </div>
          )}

          {!suggestionsOpen && !q.trim() && recentSearches.length > 0 && (
            <div className="absolute top-full left-0 right-0 mt-2 bg-surface border border-border rounded-2xl overflow-hidden shadow-2xl shadow-black/40 z-50 animate-menu-in origin-top">
              <div className="p-2">
                <div className="flex items-center justify-between px-2 pb-1">
                  <span className="text-[11px] font-medium text-text-secondary uppercase tracking-wide">Recent</span>
                  <button
                    type="button"
                    onClick={onClearRecentSearches}
                    className="text-[11px] text-text-secondary hover:text-accent transition-colors"
                  >
                    Clear
                  </button>
                </div>
                {recentSearches.map((r, i) => (
                  <div
                    key={`${r.tab}-${r.q}-${i}`}
                    onMouseEnter={() => setActiveIdx(i)}
                    className={`w-full flex items-center gap-3 px-2 py-1.5 rounded-lg transition-colors ${i === activeIdx ? "bg-surface-hover" : "hover:bg-surface-hover"}`}
                  >
                    <button
                      type="button"
                      onMouseDown={() => {
                        onOpenChange(false);
                        router.push(`/?tab=${r.tab}&q=${encodeURIComponent(r.q)}`);
                      }}
                      className="flex items-center gap-3 flex-1 min-w-0 text-left"
                    >
                      {r.thumb ? (
                        <div className="relative w-8 h-11 rounded-md overflow-hidden bg-background flex-shrink-0">
                          <Image
                            src={r.tab === "movies" ? `https://image.tmdb.org/t/p/w92${r.thumb}` : r.thumb}
                            alt=""
                            fill
                            className="object-cover"
                            unoptimized
                          />
                        </div>
                      ) : (
                        <svg
                          className="w-4 h-4 text-text-secondary flex-shrink-0"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                          />
                        </svg>
                      )}
                      <span className="text-sm text-foreground truncate">{r.q}</span>
                      <span className="text-[10px] text-text-secondary bg-background px-1.5 py-0.5 rounded-full flex-shrink-0">
                        {r.tab}
                      </span>
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        onRemoveRecentSearch(i);
                      }}
                      className="p-1 rounded-md text-text-secondary hover:text-accent hover:bg-surface transition-colors flex-shrink-0"
                    >
                      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </form>

        <p className="text-center text-text-secondary text-xs mt-4">
          <kbd className="px-1.5 py-0.5 bg-surface border border-border rounded text-[10px] font-mono">ESC</kbd> to
          close
          <span className="mx-2 text-border">|</span>
          <kbd className="px-1.5 py-0.5 bg-surface border border-border rounded text-[10px] font-mono">Ctrl K</kbd> to
          search
          <span className="mx-2 text-border">|</span>
          <kbd className="px-1.5 py-0.5 bg-surface border border-border rounded text-[10px] font-mono">↑ ↓</kbd>
          <span className="mx-1">to move</span>
          <kbd className="px-1.5 py-0.5 bg-surface border border-border rounded text-[10px] font-mono">↵</kbd>
          <span className="ml-1">to run</span>
        </p>
      </div>
    </div>
  );
}
