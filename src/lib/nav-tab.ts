"use client";

// The pill nav lives in the root layout. useSearchParams() there makes the
// whole nav suspend on every route change, so it disappeared and snapped back
// while pages switched. Reading the URL from an external store keeps the nav
// mounted; the home page publishes the tab whenever its query changes.

const listeners = new Set<() => void>();
let current = "anime";

function readLocation(): string {
  if (typeof window === "undefined") return current;
  const sp = new URLSearchParams(window.location.search);
  const tab = sp.get("tab");
  if (tab === "movies") return "movies";
  if (tab === "anime") return "anime";
  return window.location.pathname.startsWith("/movies") ? "movies" : current;
}

/** Publish the tab from the home page, or refresh it from the URL on a route change. */
export function setNavTab(tab?: string): void {
  const next = tab === "movies" || tab === "anime" ? tab : readLocation();
  if (next === current) return;
  current = next;
  listeners.forEach((fn) => fn());
}

export function subscribeNavTab(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getNavTab(): string {
  return current;
}

/** Server snapshot: never read window during hydration. */
export function getServerNavTab(): string {
  return "anime";
}
