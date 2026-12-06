"use client";

// The settings panel that drops out of the control bar: quality, speed and
// subtitle selection (including the subtitle sync offset).

import { Icon } from "./icons";
import type { LevelInfo } from "./types";

export interface PlayerSettingsProps {
  levels: LevelInfo[];
  levelPicked: number;
  activeLevel: number;
  pickLevel: (idx: number) => void;
  speed: number;
  pickSpeed: (r: number) => void;
  captionLabels: { label: string; url: string; srclang?: string }[];
  activeCaptionIdx: number;
  setCaptionTrack: (idx: number) => void;
  captionOffset: number;
  setCaptionOffset: (o: number) => void;
  onClose: () => void;
  menuScrollRef: React.RefObject<HTMLDivElement | null>;
}

export default function PlayerSettings({
  levels,
  levelPicked,
  activeLevel,
  pickLevel,
  speed,
  pickSpeed,
  captionLabels,
  activeCaptionIdx,
  setCaptionTrack,
  captionOffset,
  setCaptionOffset,
  onClose,
  menuScrollRef,
}: PlayerSettingsProps) {
  return (
    <div className="absolute bottom-20 right-3 z-20 w-64 overflow-hidden rounded-lg border border-white/10 bg-zinc-900/95 text-sm text-white shadow-2xl backdrop-blur">
      <div className="flex items-center gap-2 border-b border-white/10 px-3 py-2 font-semibold">
        <button onClick={onClose} className="rounded p-1 hover:bg-white/10" aria-label="Close settings">
          {Icon.close}
        </button>
        <span>Settings</span>
      </div>
      <div ref={menuScrollRef} className="max-h-72 overflow-y-auto px-3 py-2 md:scrollbar-thin">
        <div className="mb-3">
          <p className="mb-1.5 text-xs uppercase tracking-wide text-white/50">Quality</p>
          <div className="flex flex-wrap gap-1.5">
            {levels.length > 0 ? (
              <>
                <button
                  onClick={() => pickLevel(-1)}
                  className={`rounded px-2.5 py-1 text-xs ${levelPicked === -1 ? "bg-red-500 text-white" : "bg-white/10 hover:bg-white/20"}`}
                >
                  Auto
                  {levelPicked === -1 && activeLevel >= 0 && levels.find((l) => l.index === activeLevel)
                    ? ` (${levels.find((l) => l.index === activeLevel)!.label})`
                    : ""}
                </button>
                {levels.map((l) => (
                  <button
                    key={l.index}
                    onClick={() => pickLevel(l.index)}
                    className={`rounded px-2.5 py-1 text-xs ${levelPicked === l.index ? "bg-red-500 text-white" : "bg-white/10 hover:bg-white/20"}`}
                  >
                    {l.label}
                  </button>
                ))}
              </>
            ) : (
              /* Direct-file sources play at original quality — shown so
                 the option set stays consistent across all sources. */
              <span className="rounded bg-white/5 px-2.5 py-1 text-xs text-white/40">Auto (Original)</span>
            )}
          </div>
        </div>

        <div className="mb-3">
          <p className="mb-1.5 text-xs uppercase tracking-wide text-white/50">Speed</p>
          <div className="flex flex-wrap gap-1.5">
            {[0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((r) => (
              <button
                key={r}
                onClick={() => pickSpeed(r)}
                className={`rounded px-2.5 py-1 text-xs ${speed === r ? "bg-red-500 text-white" : "bg-white/10 hover:bg-white/20"}`}
              >
                {r === 1 ? "Normal" : `${r}x`}
              </button>
            ))}
          </div>
        </div>

        <div>
          <p className="mb-1.5 text-xs uppercase tracking-wide text-white/50">Subtitles</p>
          <div className="flex flex-wrap gap-1.5">
            {captionLabels.length > 0 ? (
              <>
                <button
                  onClick={() => setCaptionTrack(-1)}
                  className={`rounded px-2.5 py-1 text-xs ${activeCaptionIdx === -1 ? "bg-red-500 text-white" : "bg-white/10 hover:bg-white/20"}`}
                >
                  Off
                </button>
                {captionLabels.map((s, i) => (
                  <button
                    key={s.url || i}
                    onClick={() => setCaptionTrack(i)}
                    className={`rounded px-2.5 py-1 text-xs ${activeCaptionIdx === i ? "bg-red-500 text-white" : "bg-white/10 hover:bg-white/20"}`}
                  >
                    {s.label}
                  </button>
                ))}
              </>
            ) : (
              <div className="flex flex-col gap-1">
                <span className="rounded bg-white/5 px-2.5 py-1 text-xs text-white/40">
                  Not available on this server
                </span>
                <p className="text-[11px] leading-snug text-white/35">
                  Subtitles are served per-source — switch to a server like Megaplay for tracks.
                </p>
              </div>
            )}
            {captionLabels.length > 0 && activeCaptionIdx >= 0 && (
              <div className="mt-2">
                <p className="mb-1.5 text-xs uppercase tracking-wide text-white/50">Sync</p>
                <div className="flex flex-wrap items-center gap-1.5">
                  {[-1, -0.5, -0.25, 0, 0.25, 0.5, 1].map((o) => (
                    <button
                      key={o}
                      onClick={() => setCaptionOffset(o)}
                      className={`rounded px-2 py-1 text-xs ${captionOffset === o ? "bg-red-500 text-white" : "bg-white/10 hover:bg-white/20"}`}
                      title={
                        o > 0 ? `Delay subtitle by ${o}s` : o < 0 ? `Advance subtitle by ${Math.abs(o)}s` : "No offset"
                      }
                    >
                      {o === 0 ? "Default" : `${o > 0 ? "+" : ""}${o}s`}
                    </button>
                  ))}
                  <span className="text-xs text-white/50">
                    {captionOffset === 0 ? "in sync" : captionOffset > 0 ? "subs delayed" : "subs advanced"}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
