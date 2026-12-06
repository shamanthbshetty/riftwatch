"use client";

// The scrub-thumbnail pipeline.
//
// A separate, muted player renders the hover thumbnails without disturbing
// playback. It loads only the lowest variant and seeks on hover.

import { useCallback, useEffect, useRef, useState } from "react";

export function useScrubPreview(src: string) {
  const [preview, setPreview] = useState<number | null>(null);
  const [previewFrame, setPreviewFrame] = useState<string | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewSeekTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previewBucket = useRef<number | null>(null);

  useEffect(() => {
    const pv = previewVideoRef.current;
    if (!pv || !src) return;
    let cancelled = false;
    let phls: import("hls.js").default | null = null;
    setPreviewFrame(null);

    const drawFrame = () => {
      if (cancelled || !pv.videoWidth || !pv.videoHeight) return;
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 168;
        canvas.height = 94;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(pv, 0, 0, canvas.width, canvas.height);
        setPreviewFrame(canvas.toDataURL("image/jpeg", 0.6));
      } catch {
        /* tainted or not ready — keep the plain time tooltip */
      }
    };
    pv.addEventListener("seeked", drawFrame);

    if (src.includes(".m3u8")) {
      void import("hls.js").then(({ default: Hls }) => {
        if (cancelled || !Hls.isSupported()) return;
        phls = new Hls({
          enableWorker: true,
          startLevel: 0,
          maxBufferLength: 4,
          maxMaxBufferLength: 8,
          backBufferLength: 0,
          capLevelToPlayerSize: false,
        });
        phls.on(Hls.Events.MANIFEST_PARSED, () => {
          // Cheapest variant is enough for a 168px thumbnail.
          if (phls) phls.currentLevel = 0;
        });
        phls.on(Hls.Events.ERROR, (_e, data) => {
          if (data.fatal) setPreviewFrame(null);
        });
        phls.loadSource(src);
        phls.attachMedia(pv);
      });
    } else {
      pv.src = src;
    }

    return () => {
      cancelled = true;
      pv.removeEventListener("seeked", drawFrame);
      if (previewSeekTimer.current) clearTimeout(previewSeekTimer.current);
      previewBucket.current = null;
      try {
        phls?.destroy();
      } catch {
        /* already gone */
      }
      if (previewFrame) setPreviewFrame(null);
      pv.removeAttribute("src");
      pv.load();
    };
    // `previewFrame` is intentionally not a dependency: the cleanup resets it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  /**
   * Seek the hidden player to `t` seconds.
   *
   * Only seeks when the hovered second changes, and debounces so sweeping
   * the bar doesn't fire dozens of seeks.
   */
  const seekPreview = useCallback((t: number) => {
    const bucket = Math.floor(t);
    if (bucket === previewBucket.current) return;
    previewBucket.current = bucket;
    if (previewSeekTimer.current) clearTimeout(previewSeekTimer.current);
    previewSeekTimer.current = setTimeout(() => {
      const pv = previewVideoRef.current;
      if (!pv || !Number.isFinite(pv.duration) || pv.duration <= 0) return;
      const target = Math.min(Math.max(0, t), pv.duration - 0.1);
      try {
        pv.currentTime = target;
      } catch {
        /* not seekable yet */
      }
    }, 90);
  }, []);

  /** Drop the hover preview and cancel any pending seek. */
  const clearPreview = useCallback(() => {
    setPreview(null);
    previewBucket.current = null;
    if (previewSeekTimer.current) clearTimeout(previewSeekTimer.current);
  }, []);

  return { preview, setPreview, previewFrame, previewVideoRef, seekPreview, clearPreview };
}
