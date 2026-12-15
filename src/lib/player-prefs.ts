// Playback preferences that must survive navigation to the next episode or a
// different anime. The player remounts on every source change, so these live
// in localStorage rather than React state.
//
// Quality and captions are stored by a stable key (resolution label / language
// code) instead of an index: every stream exposes a different set of levels
// and tracks, so an index from the previous episode would point somewhere else.

const PREF_KEY = "rw:player-prefs";

export interface PlayerPrefs {
  /** Playback rate. */
  speed: number;
  /** Level label such as "1080p" or "1500k"; null means adaptive. */
  quality: string | null;
  /** Subtitle language code or label; null means "let the player auto-pick". */
  captionLang: string | null;
  /** Cue timing correction in seconds (positive = subtitles later). */
  captionOffset: number;
  volume: number;
  muted: boolean;
}

const DEFAULTS: PlayerPrefs = {
  speed: 1,
  quality: null,
  captionLang: null,
  captionOffset: 0,
  volume: 1,
  muted: false,
};

const clamp = (n: number, lo: number, hi: number) => Math.min(Math.max(n, lo), hi);

export function getPlayerPrefs(): PlayerPrefs {
  if (typeof window === "undefined") return { ...DEFAULTS };
  try {
    const raw = localStorage.getItem(PREF_KEY);
    if (!raw) return { ...DEFAULTS };
    const p = JSON.parse(raw) as Partial<PlayerPrefs>;
    return {
      speed: typeof p.speed === "number" && Number.isFinite(p.speed) ? clamp(p.speed, 0.25, 2) : DEFAULTS.speed,
      quality: typeof p.quality === "string" ? p.quality : DEFAULTS.quality,
      captionLang: typeof p.captionLang === "string" ? p.captionLang : DEFAULTS.captionLang,
      captionOffset:
        typeof p.captionOffset === "number" && Number.isFinite(p.captionOffset)
          ? clamp(p.captionOffset, -60, 60)
          : DEFAULTS.captionOffset,
      volume: typeof p.volume === "number" && Number.isFinite(p.volume) ? clamp(p.volume, 0, 1) : DEFAULTS.volume,
      muted: typeof p.muted === "boolean" ? p.muted : DEFAULTS.muted,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

/** Merge a patch into the stored preferences. Never throws (quota / private mode). */
export function setPlayerPrefs(patch: Partial<PlayerPrefs>): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify({ ...getPlayerPrefs(), ...patch }));
  } catch {
    /* quota exceeded or storage disabled */
  }
}

/** Stable identity for a subtitle track across episodes. */
export function captionKey(track: { label: string; srclang?: string }): string {
  return (track.srclang?.trim() || track.label.trim()).toLowerCase();
}
