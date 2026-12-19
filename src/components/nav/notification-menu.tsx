"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "@/lib/tauri-router";
import {
  markAllMovieRead,
  markAllRead,
  markMovieNotificationRead,
  markNotificationRead,
  removeMovieNotification,
  removeNotification,
  type AppNotification,
} from "@/lib/storage";
import { releaseLine } from "./format";

// The bell and its dropdown. Reads notifications straight from the store, so
// it stays in sync with the poller in the Nav.
export default function NotificationMenu({
  notifs,
  unread,
  isMovies,
}: {
  notifs: AppNotification[];
  unread: number;
  isMovies: boolean;
}) {
  const router = useRouter();
  const [notifOpen, setNotifOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!notifOpen) return;
    function onClick(e: MouseEvent) {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) setNotifOpen(false);
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [notifOpen]);

  function handleMarkAllRead() {
    if (isMovies) markAllMovieRead();
    else markAllRead();
  }

  function handleRemoveNotif(id: string, e: React.MouseEvent) {
    e.stopPropagation();
    if (isMovies) removeMovieNotification(id);
    else removeNotification(id);
  }

  function handleNotifClick(n: AppNotification) {
    if (isMovies) markMovieNotificationRead(n.id);
    else markNotificationRead(n.id);
    setNotifOpen(false);
    router.push(n.href);
  }

  return (
    <div className="relative" ref={notifRef}>
      <button
        onClick={() => setNotifOpen(!notifOpen)}
        className="relative p-2 rounded-full text-text-muted hover:text-foreground hover:bg-surface-hover transition-colors btn-tap"
      >
        <svg
          className={`w-4 h-4 ${unread > 0 ? "text-accent" : ""}`}
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"
          />
        </svg>
        {unread > 0 && (
          // The key makes the badge remount whenever the count changes, so the
          // glow plays once instead of looping forever in the background.
          <span
            key={unread}
            className="absolute -top-0.5 -right-0.5 bg-accent text-white text-[8px] font-bold w-3.5 h-3.5 flex items-center justify-center rounded-full animate-pulse-glow"
          >
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {notifOpen && (
        <div className="absolute right-0 top-full mt-2 w-80 bg-surface border border-border rounded-2xl shadow-xl shadow-black/40 overflow-hidden z-50 animate-menu-in origin-top-right">
          <div className="flex items-center justify-between px-4 py-2.5 border-b border-border">
            <span className="text-xs font-semibold text-text-muted uppercase tracking-wide">Notifications</span>
            {unread > 0 && (
              <button
                onClick={handleMarkAllRead}
                className="text-[10px] text-accent hover:text-accent-hover font-medium transition-colors"
              >
                Mark all read
              </button>
            )}
          </div>
          {notifs.length === 0 ? (
            <div className="px-4 py-6 text-center text-text-secondary text-sm">No notifications yet</div>
          ) : (
            <div className="max-h-80 overflow-y-auto divide-y divide-border">
              {notifs.map((n) => (
                <div
                  key={n.id}
                  className={`group px-4 py-2.5 hover:bg-surface-hover transition-colors ${!n.read ? "bg-accent/5" : ""}`}
                >
                  <div className="flex items-start gap-3">
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => handleNotifClick(n)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          handleNotifClick(n);
                        }
                      }}
                      className="flex items-start gap-3 flex-1 min-w-0 cursor-pointer rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                    >
                      <div className="relative w-10 h-14 rounded-lg overflow-hidden shrink-0 bg-surface">
                        {n.thumbnail ? (
                          <Image src={n.thumbnail} alt="" fill className="object-cover" unoptimized />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-text-muted text-[8px]">
                            N/A
                          </div>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-semibold text-foreground truncate">{n.title}</p>
                        {releaseLine(n) && (
                          <p className="text-[10px] text-text-muted mt-0.5 truncate">{releaseLine(n)}</p>
                        )}
                        <p className="text-[11px] text-text-muted mt-0.5">{n.body}</p>
                      </div>
                      {!n.read && <span className="w-2 h-2 rounded-full bg-accent shrink-0 mt-1" />}
                    </div>
                    <button
                      type="button"
                      onClick={(e) => handleRemoveNotif(n.id, e)}
                      aria-label="Remove notification"
                      className="shrink-0 mt-0.5 w-5 h-5 flex items-center justify-center rounded-full text-text-muted hover:text-red-500 hover:bg-red-500/10 opacity-0 group-hover:opacity-100 transition-[opacity,color,background-color] z-10"
                    >
                      <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    </button>
                  </div>
                  {(n.hrefSub || n.hrefDub) && (
                    <div className="flex gap-1.5 mt-1.5 ml-[52px]">
                      {n.hrefSub && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            markNotificationRead(n.id);
                            setNotifOpen(false);
                            router.push(n.hrefSub!);
                          }}
                          className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-badge-sub/20 text-badge-sub hover:bg-badge-sub/30 transition-colors"
                        >
                          SUB {n.hrefSub!.match(/ep=(\d+)/)?.[1] ?? ""}
                        </button>
                      )}
                      {n.hrefDub && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            markNotificationRead(n.id);
                            setNotifOpen(false);
                            router.push(n.hrefDub!);
                          }}
                          className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-badge-dub/20 text-badge-dub hover:bg-badge-dub/30 transition-colors"
                        >
                          DUB {n.hrefDub!.match(/ep=(\d+)/)?.[1] ?? ""}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
