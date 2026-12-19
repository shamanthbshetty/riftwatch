"use client";

// The control bar: the seek bar with its hover thumbnails and skip markers,
// plus the row of transport buttons.

import { ArrowDownToLine, Check } from "lucide-react";

import { fmtTime } from "./format";
import { Icon } from "./icons";

export interface PlayerControlsProps {
  /* ---- seek bar ---- */
  durationSafe: number;
  progressFrac: number;
  bufferedFrac: number;
  scrub: number | null;
  currentTime: number;
  barRef: React.RefObject<HTMLDivElement | null>;
  onBarPointerDown: (e: React.PointerEvent<HTMLDivElement>) => void;
  onBarPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onBarPointerUp: (e: React.PointerEvent<HTMLDivElement>) => void;
  onBarPointerLeave: () => void;
  /* ---- hover preview ---- */
  preview: number | null;
  previewTime: number | null;
  previewFrame: string | null;
  /* ---- transport ---- */
  playing: boolean;
  controlsVisible: boolean;
  togglePlay: () => void;
  skip: (delta: number) => void;
  /* ---- volume ---- */
  volume: number;
  muted: boolean;
  onToggleMute: () => void;
  onVolumeChange: (value: number) => void;
  /* ---- captions ---- */
  captionLabels: { label: string; url: string; srclang?: string }[];
  activeCaptionIdx: number;
  autoCaptionIdx: number;
  setCaptionTrack: (idx: number) => void;
  /* ---- menu / pip / fullscreen ---- */
  menuOpen: boolean;
  setMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  pipAvailable: boolean;
  togglePip: () => void;
  onDownload?: () => void;
  /** The episode is already saved offline: the button says so and does nothing. */
  downloadDone?: boolean;
  isFullscreen: boolean;
  toggleFullscreen: () => void;
  /* ---- skip markers ---- */
  skipIntro?: { start: number; end: number } | null;
  skipOutro?: { start: number; end: number } | null;
}

export default function PlayerControls({
  durationSafe,
  progressFrac,
  bufferedFrac,
  scrub,
  currentTime,
  barRef,
  onBarPointerDown,
  onBarPointerMove,
  onBarPointerUp,
  onBarPointerLeave,
  preview,
  previewTime,
  previewFrame,
  playing,
  controlsVisible,
  togglePlay,
  skip,
  volume,
  muted,
  onToggleMute,
  onVolumeChange,
  captionLabels,
  activeCaptionIdx,
  autoCaptionIdx,
  setCaptionTrack,
  menuOpen,
  setMenuOpen,
  pipAvailable,
  togglePip,
  onDownload,
  downloadDone,
  isFullscreen,
  toggleFullscreen,
  skipIntro,
  skipOutro,
}: PlayerControlsProps) {
  const volIcon = muted || volume === 0 ? Icon.muted : volume < 0.5 ? Icon.volLow : Icon.volHigh;

  return (
    <div
      className={`absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/90 via-black/60 to-transparent px-3 pb-2 pt-8 transition-opacity duration-200 ${
        controlsVisible ? "opacity-100" : "pointer-events-none opacity-0"
      }`}
    >
      {/* progress bar */}
      <div
        ref={barRef}
        role="slider"
        aria-label="Seek"
        aria-valuemin={0}
        aria-valuemax={Math.floor(durationSafe)}
        aria-valuenow={Math.floor(progressFrac * durationSafe)}
        onPointerDown={onBarPointerDown}
        onPointerMove={onBarPointerMove}
        onPointerUp={onBarPointerUp}
        onPointerLeave={onBarPointerLeave}
        className="group/bar relative -mx-1 flex h-5 cursor-pointer items-center px-1 touch-none"
      >
        <div className="relative h-1 w-full rounded-full bg-white/20 transition-[height] group-hover/bar:h-1.5">
          {/* buffered */}
          <div
            className="absolute inset-y-0 left-0 rounded-full bg-white/30"
            style={{ width: `${bufferedFrac * 100}%` }}
          />
          {/* played */}
          <div
            className="absolute inset-y-0 left-0 rounded-full bg-red-500"
            style={{ width: `${progressFrac * 100}%` }}
          >
            {/* scrubber knob */}
            <span
              className={`absolute -right-1.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 rounded-full bg-red-500 shadow transition-transform ${
                scrub !== null ? "scale-125" : "scale-0 group-hover/bar:scale-100"
              }`}
            />
          </div>
          {/* skip-interval markers (intro / outro) */}
          {durationSafe > 0 && (
            <>
              {skipIntro && skipIntro.start >= 0 && skipIntro.end > skipIntro.start && (
                <div
                  className="absolute inset-y-0 rounded-full bg-amber-400/45 ring-1 ring-amber-400/70 pointer-events-none"
                  style={{
                    left: `${(skipIntro.start / durationSafe) * 100}%`,
                    width: `${((skipIntro.end - skipIntro.start) / durationSafe) * 100}%`,
                  }}
                  title={`Intro: ${fmtTime(skipIntro.start)}–${fmtTime(skipIntro.end)}`}
                />
              )}
              {skipOutro && skipOutro.start >= 0 && skipOutro.end > skipOutro.start && (
                <div
                  className="absolute inset-y-0 rounded-full bg-violet-400/45 ring-1 ring-violet-400/70 pointer-events-none"
                  style={{
                    left: `${(skipOutro.start / durationSafe) * 100}%`,
                    width: `${((skipOutro.end - skipOutro.start) / durationSafe) * 100}%`,
                  }}
                  title={`Outro: ${fmtTime(skipOutro.start)}–${fmtTime(skipOutro.end)}`}
                />
              )}
            </>
          )}
        </div>

        {/* hover/drag thumbnail + time tooltip */}
        {previewTime !== null && (
          <div
            className="pointer-events-none absolute -top-[118px] z-20 -translate-x-1/2"
            style={{ left: `${Math.min(Math.max(preview ?? 0, 0.1), 0.9) * 100}%` }}
          >
            <div className="w-48 overflow-hidden rounded-md border border-white/25 bg-black shadow-2xl">
              {previewFrame ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={previewFrame} alt="" className="block h-[94px] w-full object-cover" />
              ) : (
                <div className="h-[94px] w-full bg-neutral-800" />
              )}
              <div className="bg-white py-0.5 text-center text-[11px] font-bold text-black tabular-nums">
                {fmtTime(previewTime)}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* buttons row */}
      <div className="mt-1 flex items-center gap-1.5 text-white">
        <button
          onClick={togglePlay}
          className="rounded p-1.5 transition hover:bg-white/10"
          aria-label={playing ? "Pause" : "Play"}
        >
          {playing ? Icon.pause : Icon.play}
        </button>
        <button
          onClick={() => skip(-10)}
          className="rounded p-1.5 transition hover:bg-white/10"
          aria-label="Back 10 seconds"
        >
          {Icon.skipBack}
        </button>
        <button
          onClick={() => skip(10)}
          className="rounded p-1.5 transition hover:bg-white/10"
          aria-label="Forward 10 seconds"
        >
          {Icon.skipFwd}
        </button>

        {/* volume */}
        <div className="group/vol flex items-center">
          <button
            onClick={onToggleMute}
            className="rounded p-1.5 transition hover:bg-white/10"
            aria-label={muted ? "Unmute" : "Mute"}
          >
            {volIcon}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={muted ? 0 : volume}
            onChange={(e) => onVolumeChange(Number(e.target.value))}
            className="h-1 w-0 cursor-pointer accent-red-500 opacity-0 transition-all duration-200 group-hover/vol:w-20 group-hover/vol:opacity-100 group-hover/vol:mr-2"
            aria-label="Volume"
          />
        </div>

        <span className="ml-1.5 whitespace-nowrap font-mono text-[13px] tabular-nums text-white/90">
          {fmtTime(scrub !== null ? scrub * durationSafe : currentTime)}{" "}
          <span className="text-white/50">/ {fmtTime(durationSafe)}</span>
        </span>

        <div className="flex-1" />

        <button
          onClick={() => setCaptionTrack(activeCaptionIdx >= 0 ? -1 : autoCaptionIdx)}
          disabled={captionLabels.length === 0}
          className={`rounded p-1.5 transition disabled:cursor-not-allowed disabled:text-white/30 ${captionLabels.length === 0 ? "" : activeCaptionIdx >= 0 ? "text-red-500 hover:bg-white/10" : "hover:bg-white/10"}`}
          aria-label="Toggle subtitles"
        >
          {Icon.cc}
        </button>
        <button
          onClick={() => setMenuOpen((o) => !o)}
          className={`rounded p-1.5 transition hover:bg-white/10 ${menuOpen ? "text-red-500" : ""}`}
          aria-label="Settings"
        >
          {Icon.gear}
        </button>
        {pipAvailable && (
          <button
            onClick={() => void togglePip()}
            className="rounded p-1.5 transition hover:bg-white/10"
            aria-label="Picture in picture"
          >
            {Icon.pip}
          </button>
        )}
        {(onDownload || downloadDone) && (
          <button
            onClick={downloadDone ? undefined : onDownload}
            disabled={downloadDone}
            className="rounded p-1.5 transition hover:bg-white/10 disabled:cursor-default disabled:opacity-60 disabled:hover:bg-transparent"
            aria-label={downloadDone ? "Already downloaded" : "Download episode"}
            title={downloadDone ? "Already downloaded" : "Save offline"}
          >
            {downloadDone ? (
              // A tick instead of the save arrow: the episode is on disk, so
              // there is nothing left to download.
              <Check className="h-5 w-5 text-accent" aria-hidden />
            ) : (
              // Save-to-disk glyph: an arrow dropping onto a line. The update
              // prompt uses a refresh glyph, so the two never look alike.
              <ArrowDownToLine className="h-5 w-5" aria-hidden />
            )}
          </button>
        )}
        <button
          onClick={() => void toggleFullscreen()}
          className="rounded p-1.5 transition hover:bg-white/10"
          aria-label="Fullscreen"
        >
          {isFullscreen ? Icon.fsExit : Icon.fs}
        </button>
      </div>
    </div>
  );
}
