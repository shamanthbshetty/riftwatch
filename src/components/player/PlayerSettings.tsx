"use client";

// The settings panel that drops out of the control bar: quality, speed and
// subtitle selection (including the subtitle sync offset).

import { Captions, Check, Gauge, MonitorPlay, SlidersHorizontal, X } from "lucide-react";
import { useState } from "react";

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

type PlayerSettingsSection = "quality" | "speed" | "subtitles";

const SPEED_MIN = 0.25;
const SPEED_MAX = 2;
const SPEED_STEP = 0.25;

const TABS = [
  { id: "quality" as const, label: "Quality", icon: MonitorPlay },
  { id: "speed" as const, label: "Speed", icon: Gauge },
  { id: "subtitles" as const, label: "Subtitles", icon: Captions },
];

function formatSpeed(rate: number) {
  return rate === 1 ? "Normal" : `${rate}×`;
}

function captionCode(label: string, srclang?: string) {
  const code = srclang?.trim();
  if (code) return code.toUpperCase().slice(0, 3);
  return label
    .trim()
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 3)
    .toUpperCase();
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
  const [activeSection, setActiveSection] = useState<PlayerSettingsSection>("quality");
  const activeQuality = levels.find((level) => level.index === activeLevel);
  const syncLabel =
    captionOffset === 0
      ? "In sync"
      : captionOffset > 0
        ? `${captionOffset}s late`
        : `${Math.abs(captionOffset)}s early`;

  return (
    <div
      role="dialog"
      aria-label="Playback settings"
      className="absolute bottom-12 right-2 z-20 flex max-h-[min(13.5rem,calc(100cqh_-_4rem))] w-[min(17rem,calc(100cqw_-_1rem))] animate-menu-in origin-bottom-right flex-col overflow-hidden rounded-xl border border-white/10 bg-black/90 text-white shadow-[0_18px_50px_-16px_rgba(0,0,0,0.9)] backdrop-blur-xl"
    >
      <header className="flex h-9 shrink-0 items-center justify-between border-b border-white/8 px-3">
        <div className="flex min-w-0 items-center gap-2">
          <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-red-400" aria-hidden />
          <h2 className="truncate text-xs font-semibold tracking-[-0.01em]">Playback settings</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="-mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-white/40 transition hover:bg-white/8 hover:text-white active:scale-95"
          aria-label="Close settings"
        >
          <X className="h-3.5 w-3.5" aria-hidden />
        </button>
      </header>

      <div
        role="tablist"
        aria-label="Playback setting categories"
        className="grid shrink-0 grid-cols-3 border-b border-white/8 px-1"
      >
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const selected = activeSection === tab.id;
          return (
            <button
              type="button"
              key={tab.id}
              role="tab"
              id={`player-settings-tab-${tab.id}`}
              aria-selected={selected}
              aria-controls={`player-settings-panel-${tab.id}`}
              onClick={() => setActiveSection(tab.id)}
              className={`relative flex h-8 items-center justify-center gap-1 text-[10px] font-medium transition ${
                selected ? "text-white" : "text-white/40 hover:text-white/75"
              }`}
            >
              <Icon className={`h-3 w-3 ${selected ? "text-red-400" : "text-white/30"}`} aria-hidden />
              {tab.label}
              {selected && <span className="absolute inset-x-2 bottom-0 h-px bg-red-500" aria-hidden />}
            </button>
          );
        })}
      </div>

      <div ref={menuScrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain md:scrollbar-thin">
        <section
          role="tabpanel"
          id="player-settings-panel-quality"
          aria-labelledby="player-settings-tab-quality"
          hidden={activeSection !== "quality"}
          className="p-3"
        >
          <div className="mb-2.5 flex items-center justify-between gap-3">
            <span className="text-[11px] font-medium text-white/65">Stream quality</span>
            <span className="text-[10px] text-white/35">{levelPicked === -1 ? "Adaptive" : "Manual"}</span>
          </div>

          {levels.length > 0 ? (
            <div className="grid grid-cols-3 gap-1">
              <button
                type="button"
                onClick={() => pickLevel(-1)}
                aria-pressed={levelPicked === -1}
                className={`col-span-3 flex h-8 items-center justify-between rounded-md border px-2.5 text-left transition ${
                  levelPicked === -1
                    ? "border-red-500/55 bg-red-500/12 text-white"
                    : "border-white/8 bg-white/[0.035] text-white/60 hover:border-white/15 hover:bg-white/[0.06] hover:text-white"
                }`}
              >
                <span className="text-[11px] font-medium">Auto</span>
                <span className="text-[10px] text-white/40">{activeQuality?.label ?? "Original"}</span>
              </button>
              {levels.map((level) => (
                <button
                  type="button"
                  key={level.index}
                  onClick={() => pickLevel(level.index)}
                  aria-pressed={levelPicked === level.index}
                  className={`relative flex h-8 items-center justify-center rounded-md border text-[11px] font-medium transition ${
                    levelPicked === level.index
                      ? "border-red-500/55 bg-red-500/12 text-white"
                      : "border-white/8 bg-white/[0.035] text-white/55 hover:border-white/15 hover:bg-white/[0.06] hover:text-white"
                  }`}
                >
                  {level.label}
                  {levelPicked === level.index && (
                    <Check className="absolute right-1 top-1 h-2.5 w-2.5 text-red-400" strokeWidth={2.5} aria-hidden />
                  )}
                </button>
              ))}
            </div>
          ) : (
            /* Direct-file sources play at original quality — shown so the
               option set stays consistent across all sources. */
            <div className="flex h-8 items-center justify-between rounded-md border border-white/8 bg-white/[0.035] px-2.5">
              <span className="text-[11px] font-medium text-white/60">Auto (Original)</span>
              <span className="text-[9px] text-white/30">Source quality</span>
            </div>
          )}
        </section>

        <section
          role="tabpanel"
          id="player-settings-panel-speed"
          aria-labelledby="player-settings-tab-speed"
          hidden={activeSection !== "speed"}
          className="p-3"
        >
          <div className="mb-3 flex items-center justify-between gap-3">
            <label htmlFor="player-speed" className="text-[11px] font-medium text-white/65">
              Playback speed
            </label>
            <span className="text-[10px] font-semibold tabular-nums text-red-300">{formatSpeed(speed)}</span>
          </div>

          <input
            id="player-speed"
            type="range"
            min={SPEED_MIN}
            max={SPEED_MAX}
            step={SPEED_STEP}
            value={speed}
            onChange={(event) => pickSpeed(Number(event.target.value))}
            aria-label="Playback speed"
            aria-valuetext={formatSpeed(speed)}
            className="h-1.5 w-full cursor-pointer accent-red-500"
          />
          <div className="relative mt-2 h-3 text-[9px] font-medium tabular-nums text-white/30">
            <span className="absolute left-0">{SPEED_MIN}×</span>
            <span className="absolute left-[42.857%] -translate-x-1/2">1×</span>
            <span className="absolute right-0">{SPEED_MAX}×</span>
          </div>
          <p className="mt-2 text-[9px] leading-tight text-white/25">Drag the bar or click to set the speed.</p>
        </section>

        <section
          role="tabpanel"
          id="player-settings-panel-subtitles"
          aria-labelledby="player-settings-tab-subtitles"
          hidden={activeSection !== "subtitles"}
          className="p-3"
        >
          <div className="mb-2.5 flex items-center justify-between gap-3">
            <span className="text-[11px] font-medium text-white/65">Caption track</span>
            {captionLabels.length > 0 && (
              <span className="max-w-[55%] truncate text-[10px] text-white/35">
                {activeCaptionIdx < 0 ? "Off" : captionLabels[activeCaptionIdx]?.label}
              </span>
            )}
          </div>

          {captionLabels.length > 0 ? (
            <>
              <div className="space-y-0.5">
                <button
                  type="button"
                  onClick={() => setCaptionTrack(-1)}
                  aria-label="Off"
                  aria-pressed={activeCaptionIdx === -1}
                  className={`flex h-8 w-full items-center gap-2 rounded-md border px-2 text-left transition ${
                    activeCaptionIdx === -1
                      ? "border-red-500/45 bg-red-500/10"
                      : "border-transparent hover:bg-white/[0.045]"
                  }`}
                >
                  <span
                    className={`flex h-5 w-7 shrink-0 items-center justify-center rounded text-[8px] font-bold tracking-wide ${
                      activeCaptionIdx === -1 ? "bg-red-500/15 text-red-300" : "bg-white/6 text-white/35"
                    }`}
                  >
                    OFF
                  </span>
                  <span
                    className={`min-w-0 flex-1 truncate text-[11px] ${
                      activeCaptionIdx === -1 ? "text-white" : "text-white/60"
                    }`}
                  >
                    Off
                  </span>
                  {activeCaptionIdx === -1 && <Check className="h-3 w-3 shrink-0 text-red-400" aria-hidden />}
                </button>

                {captionLabels.map((subtitle, index) => (
                  <button
                    type="button"
                    key={subtitle.url || index}
                    onClick={() => setCaptionTrack(index)}
                    aria-label={subtitle.label}
                    aria-pressed={activeCaptionIdx === index}
                    className={`group flex h-8 w-full items-center gap-2 rounded-md border px-2 text-left transition ${
                      activeCaptionIdx === index
                        ? "border-red-500/45 bg-red-500/10"
                        : "border-transparent hover:bg-white/[0.045]"
                    }`}
                  >
                    <span
                      className={`flex h-5 w-7 shrink-0 items-center justify-center rounded text-[8px] font-bold tracking-wide ${
                        activeCaptionIdx === index ? "bg-red-500/15 text-red-300" : "bg-white/6 text-white/35"
                      }`}
                    >
                      {captionCode(subtitle.label, subtitle.srclang)}
                    </span>
                    <span
                      className={`min-w-0 flex-1 truncate text-[11px] ${
                        activeCaptionIdx === index ? "text-white" : "text-white/60 group-hover:text-white/85"
                      }`}
                    >
                      {subtitle.label}
                    </span>
                    {activeCaptionIdx === index && <Check className="h-3 w-3 shrink-0 text-red-400" aria-hidden />}
                  </button>
                ))}
              </div>

              {activeCaptionIdx >= 0 && (
                <div className="mt-2.5 rounded-lg border border-white/8 bg-black/20 p-2.5">
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <label htmlFor="caption-sync-offset" className="text-[10px] font-medium text-white/55">
                      Timing correction
                    </label>
                    <span className="text-[9px] font-medium tabular-nums text-red-300">{syncLabel}</span>
                  </div>
                  <input
                    id="caption-sync-offset"
                    type="range"
                    min={-1}
                    max={1}
                    step={0.25}
                    value={captionOffset}
                    onChange={(event) => setCaptionOffset(Number(event.target.value))}
                    aria-valuetext={syncLabel}
                    className="h-1.5 w-full cursor-pointer accent-red-500"
                  />
                  <div className="mt-1.5 flex items-center justify-between text-[8px] font-medium text-white/25">
                    <span>Earlier</span>
                    <span>Later</span>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="rounded-lg border border-dashed border-white/10 bg-black/15 px-3 py-3">
              <p className="text-[11px] font-medium text-white/60">No subtitle tracks</p>
              <p className="mt-1 text-[10px] leading-relaxed text-white/35">
                Try another server to find available tracks.
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
