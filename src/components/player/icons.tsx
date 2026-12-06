"use client";

// The icon set used by the player controls, kept in one place so every
// control row uses the same glyphs at the same size.

import {
  Captions,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  Settings,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";

export const Icon = {
  play: <Play className="h-6 w-6" fill="currentColor" strokeWidth={1} />,
  pause: <Pause className="h-6 w-6" fill="currentColor" strokeWidth={1} />,
  skipBack: (
    <span className="relative inline-flex">
      <RotateCcw className="h-6 w-6" />
      <span className="absolute inset-0 flex items-center justify-center">
        <span className="translate-y-[2px] text-[7.5px] font-bold leading-none tabular-nums">10</span>
      </span>
    </span>
  ),
  skipFwd: (
    <span className="relative inline-flex">
      <RotateCw className="h-6 w-6" />
      <span className="absolute inset-0 flex items-center justify-center">
        <span className="translate-y-[2px] text-[7.5px] font-bold leading-none tabular-nums">10</span>
      </span>
    </span>
  ),
  volHigh: <Volume2 className="h-6 w-6" />,
  volLow: <Volume1 className="h-6 w-6" />,
  muted: <VolumeX className="h-6 w-6" />,
  cc: <Captions className="h-6 w-6" />,
  gear: <Settings className="h-6 w-6" />,
  pip: <PictureInPicture2 className="h-6 w-6" />,
  fs: <Maximize className="h-6 w-6" />,
  fsExit: <Minimize className="h-6 w-6" />,
  close: <X className="h-5 w-5" />,
};
