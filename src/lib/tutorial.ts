"use client";

// First-run state for the interactive tutorial. Kept as plain localStorage —
// the tutorial is a single self-contained overlay, so a full external store
// would be more machinery than the feature needs.

const SEEN_KEY = "rw:tutorial-seen";
export const TUTORIAL_EVENT = "riftwatch:open-tutorial";

// Shown once, ever: the flag is set the moment the tour opens on first run,
// so a user who updates into a build that introduces it sees it once and no
// later update shows it again. Manual replay from Nav/Settings still works.
export function isTutorialSeen(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return true;
  }
}

export function markTutorialSeen(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SEEN_KEY, "1");
  } catch {
    /* private mode — it may reappear, which is harmless */
  }
}

export function resetTutorial(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(SEEN_KEY);
  } catch {
    /* ignore */
  }
}

/** Open the tutorial from anywhere (Nav help button, Settings, keyboard). */
export function openTutorial(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(TUTORIAL_EVENT));
}
