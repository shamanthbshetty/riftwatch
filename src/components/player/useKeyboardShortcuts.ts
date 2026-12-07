"use client";

// The global keyboard shortcuts: play/pause, seek, volume, PiP/fullscreen,
// episode navigation and percentage jumps.
//
// It lives in its own hook because it is a single self-contained effect whose
// dependency list is unchanged from the original component.

import { useEffect } from "react";

export interface UseKeyboardShortcutsOptions {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  /** Whether the settings panel is open — Escape closes it. */
  menuOpenRef: React.RefObject<boolean>;
  /** Last known duration, read by the percentage-jump shortcut. */
  durationRef: React.RefObject<number>;
  togglePlay: () => void;
  skip: (delta: number) => void;
  seekTo: (t: number) => void;
  toggleFullscreen: () => void;
  onNext?: () => void;
  onPrevious?: () => void;
  setMenuOpen: (v: boolean) => void;
}

export function useKeyboardShortcuts({
  videoRef,
  menuOpenRef,
  durationRef,
  togglePlay,
  skip,
  seekTo,
  toggleFullscreen,
  onNext,
  onPrevious,
  setMenuOpen,
}: UseKeyboardShortcutsOptions) {
  /* ------- global keyboard shortcuts ------- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const key = e.key.toLowerCase();
      const isFormControl =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      // Escape must still close the settings panel when focus is inside one
      // of its controls (for example, the playback-speed slider).
      if (isFormControl && key !== "escape") return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const v = videoRef.current;
      if (!v) return;

      switch (key) {
        case " ":
        case "k":
          e.preventDefault();
          togglePlay();
          break;
        case "arrowleft":
          e.preventDefault();
          skip(-5);
          break;
        case "arrowright":
          e.preventDefault();
          skip(5);
          break;
        case "j":
          skip(-10);
          break;
        case "l":
          skip(10);
          break;
        case "arrowup":
          e.preventDefault();
          v.volume = Math.min(1, v.volume + 0.1);
          v.muted = false;
          break;
        case "arrowdown":
          e.preventDefault();
          v.volume = Math.max(0, v.volume - 0.1);
          break;
        case "m": {
          v.muted = !v.muted;
          break;
        }
        case "f":
          void toggleFullscreen();
          break;
        case "n":
          onNext?.();
          break;
        case "p":
          onPrevious?.();
          break;
        case "escape": {
          if (menuOpenRef.current) setMenuOpen(false);
          break;
        }
        default:
          if (/^[0-9]$/.test(key)) {
            const d = durationRef.current;
            if (d > 0) seekTo((d * Number(key)) / 10);
          }
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // The handlers and refs above are stable, so the listener is intentionally
    // mounted once — the dependency list is unchanged from the original
    // component.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [togglePlay, skip, seekTo, toggleFullscreen, onNext, onPrevious]);
}
