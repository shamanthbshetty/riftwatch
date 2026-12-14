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
  /** Most recent hovered position, in seconds, still waiting to be applied. */
  const pendingSeek = useRef<number | null>(null);

  /** Apply the latest pending position to the offscreen decoder. */
  const flushSeek = useCallback(() => {
    const pv = previewVideoRef.current;
    if (!pv || pendingSeek.current === null) return;
    const t = pendingSeek.current;
    pendingSeek.current = null;
    // The caller already converted the hover fraction into seconds using the
    // visible player's duration. The preview's own metadata may not have
    // arrived yet — clamping only when it has avoids swallowing the first
    // hover while the manifest loads.
    const target =
      Number.isFinite(pv.duration) && pv.duration > 0 ? Math.min(Math.max(0, t), pv.duration - 0.1) : Math.max(0, t);
    // A different position is on its way: never leave the previous thumbnail
    // on screen while the decoder catches up with the new one.
    setPreviewFrame(null);
    try {
      pv.currentTime = target;
    } catch {
      /* not seekable yet */
    }
  }, []);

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
    // A hover that landed before metadata existed is replayed as soon as the
    // preview player knows its duration.
    pv.addEventListener("loadedmetadata", flushSeek);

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
      pv.removeEventListener("loadedmetadata", flushSeek);
      if (previewSeekTimer.current) clearTimeout(previewSeekTimer.current);
      previewSeekTimer.current = null;
      pendingSeek.current = null;
      previewBucket.current = null;
      try {
        phls?.destroy();
      } catch {
        /* already gone */
      }
      setPreviewFrame(null);
      pv.removeAttribute("src");
      pv.load();
    };
  }, [src, flushSeek]);

  /**
   * Seek the hidden player to `t` seconds.
   *
   * Throttled, not debounced: sweeping the bar must not keep pushing the seek
   * further away, and the timer always fires with the *latest* position.
   */
  const seekPreview = useCallback(
    (t: number) => {
      const bucket = Math.floor(t);
      if (bucket === previewBucket.current) return;
      previewBucket.current = bucket;
      pendingSeek.current = t;
      // A timer is already pending — it will pick up the new value. This is
      // what kept a fast sweep showing the thumbnail from the first hover.
      if (previewSeekTimer.current) return;
      previewSeekTimer.current = setTimeout(() => {
        previewSeekTimer.current = null;
        flushSeek();
      }, 60);
    },
    [flushSeek],
  );

  /** Drop the hover preview and cancel any pending seek. */
  const clearPreview = useCallback(() => {
    setPreview(null);
    previewBucket.current = null;
    pendingSeek.current = null;
    if (previewSeekTimer.current) clearTimeout(previewSeekTimer.current);
    previewSeekTimer.current = null;
  }, []);

  return { preview, setPreview, previewFrame, previewVideoRef, seekPreview, clearPreview };
}
