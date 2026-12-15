"use client";

// The scrub-thumbnail pipeline.
//
// A strip of thumbnails is captured once, in the background, as soon as the
// stream reports its duration. Hovering the bar then only picks the nearest
// cached frame — no extra seeks and no new segment downloads while the pointer
// moves. While the strip is being built, an active hover takes priority and the
// original on-demand path serves the frame. If the strip cannot be built at
// all, hover keeps using that on-demand path.

import { useCallback, useEffect, useRef, useState } from "react";

const THUMB_COUNT = 40;
const THUMB_W = 168;
const THUMB_H = 94;
const SEEK_TIMEOUT_MS = 5000;
const YIELD_MS = 120;

export function useScrubPreview(src: string) {
  const [preview, setPreview] = useState<number | null>(null);
  const [previewFrame, setPreviewFrame] = useState<string | null>(null);
  /** Null until every slot has a usable frame (gaps are filled from neighbours). */
  const [strip, setStrip] = useState<string[] | null>(null);

  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewSeekTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previewBucket = useRef<number | null>(null);
  const pendingSeek = useRef<number | null>(null);

  const durationRef = useRef(0);
  const hoveringRef = useRef(false);
  const stripReadyRef = useRef(false);

  /** Pull the decoder's current frame into a small JPEG data URL. */
  const captureFrame = useCallback((pv: HTMLVideoElement): string | null => {
    if (!pv.videoWidth || !pv.videoHeight) return null;
    try {
      const canvas = document.createElement("canvas");
      canvas.width = THUMB_W;
      canvas.height = THUMB_H;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.drawImage(pv, 0, 0, THUMB_W, THUMB_H);
      return canvas.toDataURL("image/jpeg", 0.6);
    } catch {
      // tainted canvas or not ready — keep the plain time tooltip
      return null;
    }
  }, []);

  /** Seek the decoder and resolve once the new frame is painted (or we time out). */
  const seekAndWait = useCallback(
    (pv: HTMLVideoElement, t: number) =>
      new Promise<boolean>((resolve) => {
        let settled = false;
        const finish = (ok: boolean) => {
          if (settled) return;
          settled = true;
          pv.removeEventListener("seeked", onSeeked);
          clearTimeout(timer);
          resolve(ok);
        };
        const onSeeked = () => finish(true);
        const timer = setTimeout(() => finish(false), SEEK_TIMEOUT_MS);
        pv.addEventListener("seeked", onSeeked);
        try {
          pv.currentTime = t;
        } catch {
          finish(false);
        }
      }),
    [],
  );

  /** Apply the latest pending on-demand hover position to the decoder. */
  const flushSeek = useCallback(() => {
    const pv = previewVideoRef.current;
    if (!pv || pendingSeek.current === null) return;
    const t = pendingSeek.current;
    pendingSeek.current = null;
    // Metadata may not have arrived yet; clamping only when it has avoids
    // swallowing the first hover while the HLS manifest loads.
    const target =
      Number.isFinite(pv.duration) && pv.duration > 0 ? Math.min(Math.max(0, t), pv.duration - 0.1) : Math.max(0, t);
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

    setStrip(null);
    stripReadyRef.current = false;
    durationRef.current = 0;

    const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

    const buildStrip = async () => {
      const duration = durationRef.current;
      const frames: (string | null)[] = new Array(THUMB_COUNT).fill(null);
      for (let i = 0; i < THUMB_COUNT; i++) {
        if (cancelled) return;
        // An active hover owns the decoder. Pause and let the on-demand path
        // serve that frame, then carry on once the pointer leaves the bar.
        if (hoveringRef.current) {
          i -= 1;
          await sleep(YIELD_MS);
          continue;
        }
        const target = Math.min(((i + 0.5) / THUMB_COUNT) * duration, Math.max(0, duration - 0.1));
        const ok = await seekAndWait(pv, target);
        if (cancelled) return;
        if (hoveringRef.current) {
          // The hover may have re-seeked while we waited; don't store its frame.
          i -= 1;
          await sleep(YIELD_MS);
          continue;
        }
        frames[i] = ok ? captureFrame(pv) : null;
        await sleep(0);
      }
      if (cancelled) return;

      const valid = frames.map((f, idx) => (f ? idx : -1)).filter((idx) => idx >= 0);
      if (!valid.length) return; // no preview at all — leave the on-demand path alone
      for (let i = 0; i < frames.length; i++) {
        if (frames[i]) continue;
        let nearest = valid[0];
        for (const v of valid) if (Math.abs(v - i) < Math.abs(nearest - i)) nearest = v;
        frames[i] = frames[nearest];
      }
      stripReadyRef.current = true;
      setStrip(frames as string[]);
    };

    const onSourceReady = () => {
      if (cancelled || stripReadyRef.current) return;
      const d = pv.duration;
      if (!Number.isFinite(d) || d <= 0) return;
      durationRef.current = d;
      void buildStrip();
    };

    // A fatal preview-stream error must never leave hover blocked on a strip
    // that will never arrive — fall back to seeking the decoder directly.
    const onPreviewError = () => {
      stripReadyRef.current = false;
      setStrip(null);
    };

    // Replay a hover that landed before metadata existed.
    pv.addEventListener("loadedmetadata", flushSeek);
    pv.addEventListener("loadedmetadata", onSourceReady);
    pv.addEventListener("durationchange", onSourceReady);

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
          if (data.fatal) onPreviewError();
        });
        phls.loadSource(src);
        phls.attachMedia(pv);
      });
    } else {
      pv.src = src;
    }

    return () => {
      cancelled = true;
      pv.removeEventListener("loadedmetadata", flushSeek);
      pv.removeEventListener("loadedmetadata", onSourceReady);
      pv.removeEventListener("durationchange", onSourceReady);
      if (previewSeekTimer.current) clearTimeout(previewSeekTimer.current);
      previewSeekTimer.current = null;
      pendingSeek.current = null;
      previewBucket.current = null;
      try {
        phls?.destroy();
      } catch {
        /* already gone */
      }
      stripReadyRef.current = false;
      setStrip(null);
      pv.removeAttribute("src");
      pv.load();
    };
  }, [src, flushSeek, captureFrame, seekAndWait]);

  /**
   * Hover position `t` (seconds). With a ready strip this only looks up a
   * cached frame — the decoder is not touched, so no segment is downloaded.
   */
  const seekPreview = useCallback(
    (t: number) => {
      hoveringRef.current = true;
      const d = durationRef.current;
      if (strip && d > 0) {
        const f = Math.min(Math.max(t / d, 0), 0.9999);
        const idx = Math.min(strip.length - 1, Math.floor(f * strip.length));
        previewBucket.current = idx;
        setPreviewFrame(strip[idx] ?? null);
        return;
      }
      const bucket = Math.floor(t);
      if (bucket === previewBucket.current) return;
      previewBucket.current = bucket;
      pendingSeek.current = t;
      // Throttled, not debounced: a fast sweep always lands on the latest
      // position rather than being pushed further away.
      if (previewSeekTimer.current) return;
      previewSeekTimer.current = setTimeout(() => {
        previewSeekTimer.current = null;
        flushSeek();
      }, 60);
    },
    [strip, flushSeek],
  );

  /** Drop the hover preview and cancel any pending seek. */
  const clearPreview = useCallback(() => {
    hoveringRef.current = false;
    setPreview(null);
    previewBucket.current = null;
    pendingSeek.current = null;
    if (previewSeekTimer.current) clearTimeout(previewSeekTimer.current);
    previewSeekTimer.current = null;
  }, []);

  return { preview, setPreview, previewFrame, previewVideoRef, seekPreview, clearPreview };
}
