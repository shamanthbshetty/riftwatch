// Shared types for the custom video player (anime / movies / TV).

export interface LevelInfo {
  index: number;
  label: string;
}

export interface SubtitleTrack {
  label: string;
  url: string;
  srclang?: string;
}

export interface VideoPlayerProps {
  src: string;
  type?: string;
  /** Cover artwork shown until the first video frame is painted. */
  poster?: string;
  subtitles?: { label: string; url: string; srclang?: string }[];
  onEnded?: () => void;
  onError?: () => void;
  onFirstPlay?: () => void;
  // Legacy props kept for call-site compatibility
  storageKey?: string;
  nextLabel?: string;
  /** Title of the following episode, shown on the up-next card. */
  nextTitle?: string;
  /** Advance to the next episode (up-next card + auto-advance countdown). */
  onNext?: () => void;
  /**
   * Fired once when the up-next card appears, so the caller can warm the next
   * episode's source list before the auto-advance countdown expires.
   */
  onNearEnd?: () => void;
  /** Go back to the previous episode (N/P keyboard shortcuts). */
  onPrevious?: () => void;
  /**
   * Save the current source offline. Receives the chosen quality label ("720p",
   * "1080p") or null for the source default / adaptive stream.
   */
  onDownload?: (quality: string | null) => void;
  /**
   * The episode/movie is already in the offline Library. The download button
   * turns into a "saved" state instead of downloading it a second time.
   */
  downloadDone?: boolean;
  /** Whether `onEnded` auto-advances (drives the countdown on the up-next card). */
  autoAdvance?: boolean;
  skipIntro?: { start: number; end: number } | null;
  skipOutro?: { start: number; end: number } | null;
  autoSkip?: boolean;
  /** HLS audio rendition to select (e.g. "en" for a real English dub track). */
  audioTrack?: string;
}
