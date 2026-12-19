"use client";

// Idle housekeeping.
//
// A desktop app that sits in the background should cost nothing: no repaints,
// no timers, and no pages held hostage in physical RAM. This module watches
// the window and takes care of both:
//
//  - every CSS animation is paused while the window is hidden, so the browser
//    stops compositing frames nobody can see, and
//  - the webview processes are asked to hand their unused pages back to
//    Windows, so the app stops holding hundreds of megabytes for a picture
//    that has not changed since this morning.
//
// WebView2 does NOT update `document.visibilityState` when the native window
// is minimized or hidden, so the DOM signal alone would leave the app painting
// frames forever. The native window state is authoritative on the desktop.

import { invoke } from "@tauri-apps/api/core";
import { isTauriApp } from "@/lib/library";

/** How long the window may stay hidden before the memory is released. */
const HIDDEN_GRACE_MS = 8_000;
/** How long the window may stay unfocused before the memory is released. */
const BLUR_GRACE_MS = 3 * 60_000;
/** How often the watchdog looks at the window. */
const CHECK_MS = 20_000;
/** The shortest gap between two memory releases. */
const TRIM_COOLDOWN_MS = 2 * 60_000;

/** True while a video is playing - the renderer must not be trimmed then. */
function isPlaying(): boolean {
  for (const video of document.querySelectorAll("video")) {
    if (!video.paused && !video.ended) return true;
  }
  return false;
}

/**
 * Start the idle watchdog. Returns a function that stops it again.
 */
export function startIdleWatchdog(): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return () => {};
  }

  let hiddenSince = 0;
  let blurredSince = document.hasFocus() ? 0 : Date.now();
  let lastTrim = 0;
  // Native window state, only meaningful in the desktop shell.
  let minimized = false;
  let stopNative = () => {};

  const isHidden = () => document.visibilityState === "hidden" || minimized;

  const applyVisibility = () => {
    const hidden = isHidden();
    // The class pauses every animation in the app: an invisible window has
    // nothing to animate, and the compositor can go back to sleep.
    document.documentElement.classList.toggle("rw-idle", hidden);
    if (hidden) {
      if (!hiddenSince) hiddenSince = Date.now();
    } else {
      hiddenSince = 0;
      blurredSince = document.hasFocus() ? 0 : Date.now();
    }
  };

  const onFocus = () => {
    blurredSince = 0;
  };

  const onBlur = () => {
    if (!blurredSince) blurredSince = Date.now();
  };

  const trim = () => {
    if (!isTauriApp()) return;
    const now = Date.now();
    if (now - lastTrim < TRIM_COOLDOWN_MS) return;
    lastTrim = now;
    void invoke("trim_memory").catch(() => {});
  };

  const check = () => {
    const now = Date.now();
    const hidden = isHidden();
    if (hidden) {
      if (!hiddenSince) hiddenSince = now;
      if (now - hiddenSince >= HIDDEN_GRACE_MS) trim();
      return;
    }
    hiddenSince = 0;
    if (!document.hasFocus()) {
      if (!blurredSince) blurredSince = now;
      // A background window that nobody is looking at can give its memory
      // back - unless it is busy playing something.
      if (now - blurredSince >= BLUR_GRACE_MS && !isPlaying()) trim();
    } else {
      blurredSince = 0;
    }
  };

  applyVisibility();
  document.addEventListener("visibilitychange", applyVisibility);
  window.addEventListener("focus", onFocus);
  window.addEventListener("blur", onBlur);
  const timer = window.setInterval(check, CHECK_MS);

  // The desktop window is the source of truth: WebView2 keeps the page
  // "visible" even while the native window is minimized or hidden.
  let stopped = false;
  if (isTauriApp()) {
    void import("@tauri-apps/api/window")
      .then(async ({ getCurrentWindow }) => {
        const win = getCurrentWindow();
        const sync = async () => {
          const wasMinimized = minimized;
          minimized = await win.isMinimized().catch(() => false);
          if (minimized !== wasMinimized) applyVisibility();
        };
        await sync();
        const [unFocus, unResize] = await Promise.all([
          win.onFocusChanged(() => void sync()),
          win.onResized(() => void sync()),
        ]);
        if (stopped) {
          unFocus();
          unResize();
          return;
        }
        stopNative = () => {
          unFocus();
          unResize();
        };
      })
      .catch(() => {});
  }

  return () => {
    stopped = true;
    stopNative();
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", applyVisibility);
    window.removeEventListener("focus", onFocus);
    window.removeEventListener("blur", onBlur);
    document.documentElement.classList.remove("rw-idle");
  };
}
