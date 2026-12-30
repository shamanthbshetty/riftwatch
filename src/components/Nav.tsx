"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRouter } from "@/lib/tauri-router";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { refreshStore, setTitleLang, storeSignature } from "@/lib/storage";
import { getNavTab, getServerNavTab, setNavTab, subscribeNavTab } from "@/lib/nav-tab";
import { openTutorial } from "@/lib/tutorial";
import { useNotifications, useTheme, useTitleLang } from "@/lib/useWatchlists";
import NotificationMenu from "./nav/notification-menu";
import SearchOverlay from "./nav/search-overlay";
import { useRecentSearches } from "./nav/recent-searches";

export default function Nav() {
  const pathname = usePathname();
  const router = useRouter();
  // No useSearchParams here: it suspends the whole nav on each route change.
  const tab = useSyncExternalStore(subscribeNavTab, getNavTab, getServerNavTab);
  useEffect(() => {
    // Re-read the URL after a client-side navigation to another page.
    setNavTab();
  }, [pathname]);
  const isMovies = tab === "movies";
  const titleLang = useTitleLang();

  // Notification state (read straight from the store, so it stays in sync)
  const { notifs, unread } = useNotifications(isMovies);

  // Recent searches (max 3) — persisted, so they survive a restart.
  const { recentSearches, saveRecentSearch, removeRecentSearch, clearRecentSearches } = useRecentSearches();

  // Search overlay state
  const [searchOpen, setSearchOpenState] = useState(false);
  const setSearchOpen = useCallback((v: boolean) => setSearchOpenState(v), []);

  // Theme state
  const { theme, toggleTheme } = useTheme();

  // Random pick: fetch the destination and push it, so each shuffle is one
  // history entry and Back lands on the previous pick (a server redirect in
  // the stack would re-roll instead). Movies tab shuffles movie/TV titles.
  function shuffleRandom() {
    fetch(isMovies ? "/api/random?type=movie" : "/api/random")
      .then((r) => r.json())
      .then((j) => {
        if (j?.url) router.push(j.url);
      })
      .catch(() => {});
  }

  // Notifications are polled for changes; refreshing the store re-renders
  // subscribers without any setState inside the effect body. Gated on the
  // raw-store signature: if nothing actually changed, subscribers don't get a
  // pointless re-render every 60s.
  useEffect(() => {
    // startsWith, not includes: "/watchlist" must NOT count as a watch page
    // (that bug stopped the notification pollers entirely).
    if (pathname.startsWith("/watch/")) return;
    let lastSeenSig = storeSignature();
    const t = setInterval(() => {
      const sig = storeSignature();
      if (sig === lastSeenSig) return;
      lastSeenSig = sig;
      refreshStore();
    }, 60_000);
    return () => clearInterval(t);
  }, [pathname]);

  // Cmd/Ctrl+K to open search
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setSearchOpen(true);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setSearchOpen]);

  return (
    <>
      {/* Pill Nav */}
      <nav className="nav-top fixed left-1/2 -translate-x-1/2 z-50 w-[calc(100%-2rem)] max-w-3xl">
        <div className="bg-surface/35 backdrop-blur-2xl ring-1 ring-inset ring-white/10 border border-border/50 rounded-full px-1.5 sm:px-2 py-1.5 flex items-center gap-1 shadow-lg shadow-black/20">
          {/* Logo */}
          <Link
            href={`/?tab=${tab}`}
            className="max-[399px]:hidden flex items-center gap-2 shrink-0 pl-2 pr-2 sm:pr-3 group"
          >
            <svg className="w-7 h-7" viewBox="0 0 32 32" fill="none">
              <circle
                cx="16"
                cy="16"
                r="13"
                stroke="currentColor"
                className="text-accent"
                strokeWidth="2"
                fill="none"
              />
              <path
                d="M16 3L14 14L17 16L13 29"
                stroke="currentColor"
                className="text-accent"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
            </svg>
            <span className="text-base font-bold tracking-tight hidden sm:block">
              <span className="text-accent">Rift</span>
              <span className="text-foreground">Watch</span>
            </span>
          </Link>

          {/* Tab links */}
          <Link
            href={`/?tab=anime`}
            className={`px-2 sm:px-3 py-1.5 rounded-full text-sm transition-colors ${tab === "anime" ? "bg-surface-hover text-foreground" : "text-text-muted hover:text-foreground hover:bg-surface-hover"}`}
          >
            Anime
          </Link>
          <Link
            href={`/?tab=movies`}
            className={`px-2 sm:px-3 py-1.5 rounded-full text-sm transition-colors ${tab === "movies" ? "bg-surface-hover text-foreground" : "text-text-muted hover:text-foreground hover:bg-surface-hover"}`}
          >
            Movies
          </Link>
          <Link
            href={`/watchlist?tab=${tab}`}
            className={`px-2 sm:px-3 py-1.5 rounded-full text-sm transition-colors ${pathname === "/watchlist" ? "bg-surface-hover text-foreground" : "text-text-muted hover:text-foreground hover:bg-surface-hover"}`}
          >
            Watchlist
          </Link>
          <Link
            href="/library"
            className={`px-2 sm:px-3 py-1.5 rounded-full text-sm transition-colors ${pathname === "/library" ? "bg-surface-hover text-foreground" : "text-text-muted hover:text-foreground hover:bg-surface-hover"}`}
            title="Offline library"
          >
            Library
          </Link>

          {/* Right side icons */}
          <div className="flex items-center gap-0.5 ml-auto">
            {/* Search icon */}
            <button
              onClick={() => setSearchOpen(true)}
              className="p-2 rounded-full text-text-muted hover:text-foreground hover:bg-surface-hover transition-colors btn-tap"
              title="Search (Ctrl+K)"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                />
              </svg>
            </button>

            {/* Bell */}
            <NotificationMenu notifs={notifs} unread={unread} isMovies={isMovies} />

            {/* Anime title language — English or romaji. Hidden on movies. */}
            {!isMovies && (
              <div className="max-[499px]:hidden flex items-center rounded-full border border-border bg-surface p-0.5 text-2xs font-bold">
                {(["en", "jp"] as const).map((lang) => (
                  <button
                    key={lang}
                    onClick={() => setTitleLang(lang)}
                    className={`rounded-full px-2 py-1 transition-colors ${
                      titleLang === lang ? "bg-accent text-white" : "text-text-muted hover:text-foreground"
                    }`}
                    title={lang === "en" ? "English titles" : "Romaji titles"}
                  >
                    {lang.toUpperCase()}
                  </button>
                ))}
              </div>
            )}

            {/* Theme toggle */}
            <button
              onClick={toggleTheme}
              className="max-[499px]:hidden p-2 rounded-full text-text-muted hover:text-foreground hover:bg-surface-hover transition-colors btn-tap"
              title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            >
              {theme === "dark" ? (
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z"
                  />
                </svg>
              ) : (
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z"
                  />
                </svg>
              )}
            </button>

            {/* Random pick (anime: 7+ incl. hidden gems; movies: rated pool) */}
            <button
              onClick={shuffleRandom}
              className="max-[499px]:hidden p-2 rounded-full text-text-muted hover:text-foreground hover:bg-surface-hover transition-colors btn-tap"
              title={isMovies ? "Random movie or show" : "Random anime"}
              aria-label={isMovies ? "Random movie" : "Random anime"}
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5"
                />
              </svg>
            </button>

            {/* Quick tour */}
            <button
              onClick={openTutorial}
              className="max-[499px]:hidden p-2 rounded-full text-text-muted hover:text-foreground hover:bg-surface-hover transition-colors btn-tap"
              title="Quick tour"
              aria-label="Open quick tour"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M12 21a9 9 0 100-18 9 9 0 000 18z"
                />
              </svg>
            </button>

            {/* Settings */}
            <Link
              href="/settings"
              className={`max-[499px]:hidden p-2 rounded-full transition-colors ${pathname === "/settings" ? "bg-surface-hover text-foreground" : "text-text-muted hover:text-foreground hover:bg-surface-hover"}`}
              title="Settings"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.066 2.573c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.573 1.066c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.066-2.573c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
                />
                <circle cx="12" cy="12" r="3" strokeWidth={2} />
              </svg>
            </Link>
          </div>
        </div>
      </nav>

      {/* Search Overlay */}
      <SearchOverlay
        open={searchOpen}
        onOpenChange={setSearchOpen}
        isMovies={isMovies}
        tab={tab}
        recentSearches={recentSearches}
        onSaveRecentSearch={(query, thumb) => saveRecentSearch(query, tab, thumb)}
        onRemoveRecentSearch={removeRecentSearch}
        onClearRecentSearches={clearRecentSearches}
      />
    </>
  );
}
