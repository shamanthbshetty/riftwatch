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
  /** Go back to the previous episode (N/P keyboard shortcuts). */
  onPrevious?: () => void;
  /** Save the current source offline (shown as a download icon in controls). */
  onDownload?: () => void;
  /** Whether `onEnded` auto-advances (drives the countdown on the up-next card). */
  autoAdvance?: boolean;
  skipIntro?: { start: number; end: number } | null;
  skipOutro?: { start: number; end: number } | null;
  autoSkip?: boolean;
  /** Dub sources often carry English subs; start with captions off. */
  subtitlesDefaultOff?: boolean;
  /** HLS audio rendition to select (e.g. "en" for a real English dub track). */
  audioTrack?: string;
}
