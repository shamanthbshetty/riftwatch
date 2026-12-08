// Shared types for the anime watch page.

export interface Source {
  /** Stable provider identity — used by saved preferences, never shown. */
  sourceName: string;
  /** RiftWatch-branded label shown on the Server buttons. */
  displayName?: string;
  sourceUrl: string;
  type: string;
  isEmbed?: boolean;
  streamUrl?: string;
  subtitles?: { label: string; url: string; srclang?: string }[];
  intro?: { start: number; end: number };
  outro?: { start: number; end: number };
  downloads?: { sourceName: string; downloadUrl: string };
  note?: string;
  audioTrack?: string;
}

export interface ShowInfo {
  /** Canonical id (/api/episodes _id) — used for watchlist identity. */
  _id: string;
  name: string;
  englishName?: string;
  thumbnail: string;
  malId: string;
  sub: number;
  dub: number;
  allSubEps: number[];
  allDubEps: number[];
}
