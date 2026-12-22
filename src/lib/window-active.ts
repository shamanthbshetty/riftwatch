"use client";

// Whether the app window is actually being looked at.
//
// WebView2 keeps `document.visibilityState === "visible"` even when the native
// window is minimized, so the DOM signals alone are not enough. The Tauri
// window reports focus/resize changes; combine those with the page's own state.
// Used by anything that repeats on a timer (spotlight auto-rotation) so an
// idle, hidden app stops waking the renderer.

import { useSyncExternalStore } from "react";

const listeners = new Set<() => void>();
let visible = typeof document === "undefined" || document.visibilityState !== "hidden";
let focused = typeof document === "undefined" || document.hasFocus();
let minimized = false;
let wired = false;

function publish() {
  const next = visible && focused && !minimized;
  if (next === current) return;
  current = next;
  listeners.forEach((fn) => fn());
}

let current = visible && focused;

function onVisibility() {
  visible = document.visibilityState !== "hidden";
  publish();
}
function onFocus() {
  focused = true;
  publish();
}
function onBlur() {
  focused = false;
  publish();
}

async function wireNative() {
  if (wired || typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return;
  wired = true;
  try {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    const win = getCurrentWindow();
    const sync = async () => {
      minimized = await win.isMinimized().catch(() => false);
      publish();
    };
    await sync();
    await win.onResized(sync);
    await win.onFocusChanged(({ payload }) => {
      focused = payload;
      publish();
    });
  } catch {
    /* not a desktop shell — DOM signals still work */
  }
}

export function subscribeWindowActive(fn: () => void): () => void {
  if (listeners.size === 0 && typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    void wireNative();
  }
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
    if (listeners.size === 0 && typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
    }
  };
}

export function getWindowActive(): boolean {
  return current;
}

export function getServerWindowActive(): boolean {
  return true;
}

/** Non-hook form for imperative code. */
export function isWindowActive(): boolean {
  return current;
}

export function useWindowActive(): boolean {
  return useSyncExternalStore(subscribeWindowActive, getWindowActive, getServerWindowActive);
}
