"use client";

// Caption track state and the authoritative caption application.
//
// The chosen track runs in `hidden` mode (cues still load + fire cuechange)
// while our own overlay renders the text ABOVE the control bar — native
// bottom-docked cues would sit under it.

import { useCallback, useEffect, useMemo, useState } from "react";

import { captionKey, getPlayerPrefs, setPlayerPrefs } from "@/lib/player-prefs";

export interface UseCaptionSyncOptions {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  subtitles?: { label: string; url: string; srclang?: string }[];
  /** Identity of the subtitle list — the effect only re-runs when it changes. */
  subtitlesKey: string;
  /** Index of the track to auto-select when the user has not chosen one. */
  autoCaptionIdx: number;
}

export function useCaptionSync({ videoRef, subtitles, subtitlesKey, autoCaptionIdx }: UseCaptionSyncOptions) {
  // The choice is stored by language, not by index: every episode exposes a
  // different track list. null = auto-pick, the sentinel = turned off.
  const CAPTION_OFF = "__off__";
  const [savedLang, setSavedLang] = useState<string | null>(() => getPlayerPrefs().captionLang);
  // Resolve the stored language against the current episode's tracks. An
  // unknown language falls back to auto so a missing track never breaks subs.
  const captionChoice = useMemo(() => {
    if (savedLang === null) return null;
    if (savedLang === CAPTION_OFF) return -1;
    const idx = (subtitles ?? []).findIndex((track) => captionKey(track) === savedLang);
    return idx >= 0 ? idx : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedLang, subtitlesKey]);

  const [cueText, setCueText] = useState<string | null>(null);
  // Subtitle sync correction in seconds (positive = subs later). Fine-tuned
  // from the settings panel; sources occasionally ship VTTs offset from the
  // video by a constant second or two.
  const [captionOffset, setRawCaptionOffset] = useState(() => getPlayerPrefs().captionOffset);

  const setCaptionOffset = useCallback((o: number) => {
    setRawCaptionOffset(o);
    setPlayerPrefs({ captionOffset: o });
  }, []);

  const setCaptionTrack = useCallback(
    (idx: number) => {
      const track = idx >= 0 ? (subtitles ?? [])[idx] : null;
      const lang = idx < 0 ? CAPTION_OFF : track ? captionKey(track) : null;
      setSavedLang(lang);
      setPlayerPrefs({ captionLang: lang });
    },
    [subtitles],
  );

  /* One effect owns everything so late arrivals replay correctly:
     - applies modes for the current choice,
     - (re)attaches the cuechange listener to the chosen track,
     - re-runs on every `addtrack` — Chrome registers <track>-backed
       TextTracks (and hls.js appends renditions) asynchronously, so tracks
       may surface AFTER this effect has already run. */
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const has = (subtitles ?? []).length > 0;
    const idx = captionChoice ?? (has ? autoCaptionIdx : -1);
    // Compute the active cue text straight from the cue timings instead of
    // trusting `activeCues` alone: Chrome only recalculates the active set on
    // timeupdate ticks, so right after a seek the overlay could briefly show
    // the cue from before the scrub ("subs not matching the timeline").
    // Cheap and derived — identical results to cuechange via the same code.
    const computeActive = () => {
      const track = v.textTracks[idx];
      if (!has || idx < 0 || !track || track.mode !== "hidden") return;
      // Subtitle sync offset: these sources' VTT base and HLS timeline can be
      // shifted by a constant, so tune the cue lookup away from the media
      // clock. Positive ⇒ subtitles appear later.
      const t = v.currentTime - captionOffset;
      let text = "";
      if (track.cues) {
        for (let i = 0; i < track.cues.length; i++) {
          const c = track.cues[i] as VTTCue;
          if (t >= c.startTime && t < c.endTime) {
            text += (c.text ?? "").replace(/<[^>]*>?/gm, "") + "\n";
          }
        }
      }
      setCueText(text.replace(/\n{2,}/g, "\n").trim() || null);
    };
    const onCueChange = () => computeActive();
    let prev: TextTrack | null = null;
    const apply = () => {
      for (let i = 0; i < v.textTracks.length; i++) {
        v.textTracks[i].mode = i === idx && has ? "hidden" : "disabled";
      }
      const want = has && idx >= 0 ? (v.textTracks[idx] ?? null) : null;
      if (want !== prev) {
        if (prev) prev.removeEventListener("cuechange", onCueChange);
        prev = want;
        if (want) want.addEventListener("cuechange", onCueChange);
      }
    };
    apply();
    const onAddTrack = () => apply();
    v.addEventListener("addtrack", onAddTrack);
    // The sync pair: seeks and ordinary playback both re-derive the text.
    v.addEventListener("seeked", computeActive);
    v.addEventListener("timeupdate", computeActive);
    // While a seek is in flight the timings already point at the new spot,
    // so showing the old cue would look like the subs are out of sync.
    const onSeeking = () => setCueText(null);
    v.addEventListener("seeking", onSeeking);
    // Post-frame replay: on a fresh mount the <track> elements land in the
    // same commit but Chrome may register them in textTracks list after this.
    const raf = requestAnimationFrame(() => {
      apply();
      if (has && idx >= 0) computeActive();
      else setCueText(null);
    });
    return () => {
      cancelAnimationFrame(raf);
      v.removeEventListener("addtrack", onAddTrack);
      v.removeEventListener("seeked", computeActive);
      v.removeEventListener("timeupdate", computeActive);
      v.removeEventListener("seeking", onSeeking);
      if (prev) prev.removeEventListener("cuechange", onCueChange);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subtitlesKey, captionChoice, captionOffset, autoCaptionIdx]);

  return { captionChoice, setCaptionTrack, cueText, captionOffset, setCaptionOffset };
}
