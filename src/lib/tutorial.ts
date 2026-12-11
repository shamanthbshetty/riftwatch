"use client";

// First-run state for the interactive tutorial. Kept as plain localStorage —
// the tutorial is a single self-contained overlay, so a full external store
// would be more machinery than the feature needs.

const DONE_KEY = "rw:tutorial-done";
export const TUTORIAL_EVENT = "riftwatch:open-tutorial";

export function isTutorialDone(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(DONE_KEY) === "1";
  } catch {
    return true;
  }
}

export function markTutorialDone(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(DONE_KEY, "1");
  } catch {
    /* private mode — the tutorial simply reappears next launch */
  }
}

export function resetTutorial(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(DONE_KEY);
  } catch {
    /* ignore */
  }
}

/** Open the tutorial from anywhere (Nav help button, Settings, keyboard). */
export function openTutorial(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(TUTORIAL_EVENT));
}
