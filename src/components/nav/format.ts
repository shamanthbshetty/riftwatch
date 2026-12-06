import type { AppNotification } from "@/lib/storage";

// Notification copy helpers. Kept out of the Nav component so they can be
// unit-tested without mounting the whole top bar.

export function formatReleaseDate(iso: string): string {
  const parts = iso.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return iso;
  const [y, m, d] = parts;
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function releaseLine(n: AppNotification): string {
  const bits: string[] = [];
  if (n.episodeLabel) bits.push(n.episodeLabel);
  if (n.releasedAt) bits.push(`Released ${formatReleaseDate(n.releasedAt)}`);
  return bits.join(" · ");
}
