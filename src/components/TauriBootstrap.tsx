"use client";

// Ponytail: runs once on the client. In Tauri mode, patches window.fetch so
// relative "/api/..." calls reach the sidecar backend, and forces full page
// loads for dynamic routes (the static export only has `_` placeholders).
// No-op in the browser.
import { invoke } from "@tauri-apps/api/core";
import { installFetchPatch } from "@/lib/api-base";
import { exportData } from "@/lib/storage";
import { isDynamicAppPath } from "@/lib/tauri-router";
import { isTauriApp } from "@/lib/library";
import { startIdleWatchdog } from "@/lib/idle";
import { consumeRailClick } from "@/lib/railDrag";

installFetchPatch();

if (typeof window !== "undefined") {
  // Nothing should burn CPU or hold on to memory while the app sits in the
  // background: this pauses the animations and releases the idle pages.
  startIdleWatchdog();
  // Windows media keys arrive from Rust as Tauri events. Re-dispatch them as
  // keyboard events so the player's existing shortcut handler owns the logic.
  // Import the event module only in the desktop shell: a plain browser preview
  // has no __TAURI_INTERNALS__ and evaluating `listen` there throws.
  if (isTauriApp()) {
    void import("@tauri-apps/api/event").then(({ listen }) => {
      const mediaKey = (key: string, code: string) => () =>
        window.dispatchEvent(new KeyboardEvent("keydown", { key, code, bubbles: true }));
      void listen("rw-media-play-pause", mediaKey(" ", "Space"));
      void listen("rw-media-next", mediaKey("n", "KeyN"));
      void listen("rw-media-prev", mediaKey("p", "KeyP"));
    });
  }

  // Keep rolling local snapshots (Rust keeps the newest five). The browser
  // preview has no Tauri IPC, so only start the timer inside the desktop shell.
  const autoBackup = () => {
    if (!isTauriApp()) return;
    try {
      void Promise.resolve(invoke("save_auto_backup", { contents: exportData() })).catch(() => {});
    } catch {
      /* ignore */
    }
  };
  if (isTauriApp()) {
    window.setInterval(autoBackup, 5 * 60 * 1000);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") autoBackup();
    });
  }
}

if (typeof document !== "undefined") {
  // Suppress the WebView2 browser context menu. Keep native copy/paste inside
  // text fields, but no "Save link as"/"View page source" on a desktop app.
  document.addEventListener("contextmenu", (event) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest("input, textarea, [contenteditable='true']")) return;
    event.preventDefault();
  });

  document.addEventListener(
    "click",
    (event) => {
      // A rail that was just dragged swallows the click the browser fires on
      // the card underneath. This document capture listener runs before the
      // rail's own handler, so the shared drag flag has to be checked here.
      if (consumeRailClick(event.target)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

      const target = event.target as Element | null;
      const anchor = target?.closest("a");
      if (!anchor) return;
      if (anchor.target && anchor.target !== "_self") return;

      const href = anchor.getAttribute("href");
      if (!href || !href.startsWith("/") || !isDynamicAppPath(href)) return;

      event.preventDefault();
      event.stopPropagation();
      window.location.assign(href);
    },
    true,
  );
}

export default function TauriBootstrap() {
  return null;
}
