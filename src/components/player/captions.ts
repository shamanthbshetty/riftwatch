// Subtitle track selection rules.
//
// Providers do not order their tracks by language — the first entry is often
// Arabic or a Forced variant — so "just use index 0" regularly picked a
// non-English track. These helpers prefer a plain English track, then a
// forced/SDH English one, and only fall back to the provider's first track
// when there is no English at all.

import type { SubtitleTrack } from "./types";

/**
 * Rank a subtitle track for auto-selection.
 *
 * 0 = plain English, 1 = English but forced/SDH, 2 = anything else.
 *
 * The `eng` fallback covers older cached provider payloads that still carry
 * the invalid three-letter code; `und` (unknown) deliberately does not count
 * as English.
 */
export function subtitleRank(s: SubtitleTrack): number {
  const lang = (s.srclang || "").trim().toLowerCase();
  const label = (s.label || "").trim().toLowerCase();
  const english = lang === "en" || lang.startsWith("en-") || lang.startsWith("eng") || label.includes("english");
  if (!english) return 2;
  if (label.includes("forced") || label.includes("sdh") || label.includes("dubtitle")) {
    return 1;
  }
  return 0;
}

/**
 * Pick the subtitle track to show when the user has not chosen one.
 */
export function pickAutoCaption(subs: SubtitleTrack[]): number {
  if (subs.length === 0) return -1;
  let best = -1;
  let bestRank = Number.POSITIVE_INFINITY;
  for (let i = 0; i < subs.length; i++) {
    const rank = subtitleRank(subs[i]);
    if (rank < bestRank) {
      best = i;
      bestRank = rank;
    }
  }
  return best >= 0 ? best : 0;
}
