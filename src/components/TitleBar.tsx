"use client";

import { getCurrentWindow } from "@tauri-apps/api/window";
import { ArrowLeft, Copy, Minus, Square, X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

const noopSubscribe = () => () => {};

/** Windows is the only platform that gets a custom titlebar; macOS and Linux
 *  keep their native decorations (including macOS traffic lights). */
export function isWindowsDesktop(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  const internals = (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  return Boolean(internals) && /Windows NT/i.test(navigator.userAgent);
}

function sectionLabel(pathname: string): string | null {
  if (pathname === "/") return "Home";
  if (pathname.startsWith("/anime/")) return "Anime";
  if (pathname.startsWith("/movies/")) return "Movies";
  if (pathname.startsWith("/watch/")) return "Now Playing";
  if (pathname.startsWith("/watchlist")) return "Watchlist";
  if (pathname.startsWith("/library")) return "Library";
  if (pathname.startsWith("/history")) return "History";
  if (pathname.startsWith("/settings")) return "Settings";
  if (pathname.startsWith("/browse/")) return "Browse";
  return null;
}

export default function TitleBar() {
  // Server snapshot is false so hydration matches; the client snapshot turns
  // the bar on without a setState-in-effect cascade.
  const active = useSyncExternalStore(noopSubscribe, isWindowsDesktop, () => false);
  const pathname = usePathname();
  const router = useRouter();
  const [maximized, setMaximized] = useState(false);
  const [focused, setFocused] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (!active) return;
    document.documentElement.dataset.customTitlebar = "true";

    let cancelled = false;
    let unlistenResize: (() => void) | undefined;
    let unlistenFocus: (() => void) | undefined;
    void (async () => {
      try {
        const win = getCurrentWindow();
        void win
          .isMaximized()
          .then((value) => {
            if (!cancelled) setMaximized(value);
          })
          .catch(() => {});
        void win
          .isFocused()
          .then((value) => {
            if (!cancelled) setFocused(value);
          })
          .catch(() => {});
        unlistenResize = await win.onResized(() => {
          void win
            .isMaximized()
            .then((value) => {
              if (!cancelled) setMaximized(value);
            })
            .catch(() => {});
        });
        unlistenFocus = await win.onFocusChanged(({ payload }) => {
          if (!cancelled) setFocused(payload);
          if (!payload) setMenuOpen(false);
        });
      } catch {
        /* window API unavailable — controls stay inert rather than crashing */
      }
    })();

    return () => {
      cancelled = true;
      unlistenResize?.();
      unlistenFocus?.();
      delete document.documentElement.dataset.customTitlebar;
    };
  }, [active]);

  // Dismiss the right-click window menu on any outside click or Escape.
  useEffect(() => {
    if (!menuOpen) return;
    const dismiss = () => setMenuOpen(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("pointerdown", dismiss);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", dismiss);
      window.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const back = useCallback(() => {
    try {
      router.back();
    } catch {
      /* ignore */
    }
  }, [router]);

  const minimize = useCallback(() => {
    setMenuOpen(false);
    void getCurrentWindow()
      .minimize()
      .catch(() => {});
  }, []);
  const toggleMaximize = useCallback(() => {
    setMenuOpen(false);
    void getCurrentWindow()
      .toggleMaximize()
      .catch(() => {});
  }, []);
  const close = useCallback(() => {
    setMenuOpen(false);
    void getCurrentWindow()
      .close()
      .catch(() => {});
  }, []);

  if (!active) return null;

  const section = sectionLabel(pathname);
  const btnBase = "flex w-12 items-center justify-center transition-colors focus-visible:outline-none";
  const btnRest = `${btnBase} text-text-secondary hover:bg-surface-hover hover:text-foreground`;
  const menuItem =
    "flex w-full items-center justify-between rounded px-3 py-1.5 text-left text-xs text-foreground hover:bg-surface-hover";

  return (
    <>
      <header
        aria-label="Window title bar"
        data-tauri-drag-region="deep"
        onContextMenu={(e) => {
          e.preventDefault();
          setMenuOpen(true);
        }}
        className="rw-titlebar fixed inset-x-0 top-0 z-[70] flex items-center justify-between border-b border-border/60 bg-background select-none"
        data-focused={focused ? "true" : "false"}
      >
        <div className="pointer-events-none flex min-w-0 items-center gap-2 pl-4">
          <button
            type="button"
            aria-label="Back"
            title="Back"
            data-tauri-drag-region="false"
            onClick={back}
            className="pointer-events-auto flex h-8 w-8 items-center justify-center rounded text-text-secondary hover:bg-surface-hover hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden />
          </button>
          <svg className="h-5 w-5 shrink-0" viewBox="0 0 32 32" fill="none" aria-hidden>
            <circle cx="16" cy="16" r="13" stroke="currentColor" className="text-accent" strokeWidth="2" />
            <path
              d="M16 3L14 14L17 16L13 29"
              stroke="currentColor"
              className="text-accent"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span className="shrink-0 text-sm font-semibold tracking-tight">
            <span className="text-accent">Rift</span>
            <span className="text-foreground">Watch</span>
          </span>
          {section && (
            <span className="ml-1 truncate border-l border-border pl-3 text-xs text-text-secondary">{section}</span>
          )}
        </div>

        {/* `false` keeps the button strip out of Tauri's drag region so clicks
            always reach the window controls instead of starting a window drag. */}
        <div className="flex h-full items-stretch" data-tauri-drag-region="false">
          <button type="button" aria-label="Minimize" title="Minimize" onClick={minimize} className={btnRest}>
            <Minus className="h-4 w-4" aria-hidden />
          </button>
          <button
            type="button"
            aria-label={maximized ? "Restore" : "Maximize"}
            title={maximized ? "Restore" : "Maximize"}
            onClick={toggleMaximize}
            className={btnRest}
          >
            {maximized ? <Copy className="h-3.5 w-3.5" aria-hidden /> : <Square className="h-3.5 w-3.5" aria-hidden />}
          </button>
          <button
            type="button"
            aria-label="Close"
            title="Close"
            onClick={close}
            className={`${btnBase} text-text-secondary hover:bg-red-600 hover:text-white`}
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
      </header>

      {menuOpen && (
        <div
          role="menu"
          aria-label="Window menu"
          data-tauri-drag-region="false"
          onPointerDown={(e) => e.stopPropagation()}
          className="fixed top-[calc(var(--titlebar-h)+2px)] left-2 z-[80] w-52 rounded-lg border border-border bg-surface p-1 shadow-2xl animate-menu-in"
        >
          <button type="button" role="menuitem" className={menuItem} onClick={minimize}>
            <span>Minimize</span>
          </button>
          <button type="button" role="menuitem" className={menuItem} onClick={toggleMaximize}>
            <span>{maximized ? "Restore" : "Maximize"}</span>
          </button>
          <div className="my-1 h-px bg-border" />
          <button type="button" role="menuitem" className={menuItem} onClick={close}>
            <span>Close</span>
          </button>
        </div>
      )}
    </>
  );
}
