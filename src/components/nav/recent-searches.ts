"use client";

import { useState } from "react";

export interface RecentSearch {
  q: string;
  tab: string;
  thumb?: string;
}

// Recent searches (max 3) — persisted, so they survive a restart. The list
// lives in localStorage rather than the main store because it is write-heavy
// and read-only for the rest of the app.
export function useRecentSearches() {
  const [recentSearches, setRecentSearches] = useState<RecentSearch[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      return JSON.parse(localStorage.getItem("recentSearches") || "[]");
    } catch {
      return [];
    }
  });

  function saveRecentSearch(query: string, tab: string, thumb?: string) {
    if (!query.trim()) return;
    const entry = { q: query.trim(), tab, thumb: thumb || "" };
    const next = [entry, ...recentSearches.filter((r) => r.q !== entry.q)].slice(0, 3);
    setRecentSearches(next);
    localStorage.setItem("recentSearches", JSON.stringify(next));
  }

  function removeRecentSearch(idx: number) {
    const next = recentSearches.filter((_, i) => i !== idx);
    setRecentSearches(next);
    localStorage.setItem("recentSearches", JSON.stringify(next));
  }

  function clearRecentSearches() {
    setRecentSearches([]);
    localStorage.removeItem("recentSearches");
  }

  return { recentSearches, saveRecentSearch, removeRecentSearch, clearRecentSearches };
}
