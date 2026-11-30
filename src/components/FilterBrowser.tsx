"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import AnimeCard from "./AnimeCard";
import EmptyState, { CardGridSkeleton } from "./Skeleton";

interface BrowseItem {
  _id: string;
  name: string;
  englishName?: string;
  thumbnail: string;
  score?: number | null;
  status?: string;
  format?: string;
  genres?: string[];
  episodes?: number | null;
  year?: number;
}

interface BrowseResponse {
  items: BrowseItem[];
  hasMore: boolean;
  page: number;
}

const GENRES = [
  "Action", "Action & Adventure", "Adventure", "Animation", "Award Winning", "Boys Love",
  "Comedy", "Drama", "Ecchi", "Fantasy", "Girls Love", "Gourmet", "Harem", "Historical",
  "Horror", "Isekai", "Josei", "Magic", "Martial Arts", "Mecha", "Military", "Music",
  "Mystery", "Psychological", "Romance", "Samurai", "School", "Sci-Fi", "Seinen", "Shoujo",
  "Shounen", "Slice of Life", "Space", "Sports", "Super Power", "Supernatural", "Suspense",
  "Thriller", "Vampire",
];

const SEASONS = [
  { label: "Winter", value: "WINTER" },
  { label: "Spring", value: "SPRING" },
  { label: "Summer", value: "SUMMER" },
  { label: "Fall", value: "FALL" },
];

const FORMATS = [
  { label: "TV", value: "TV" },
  { label: "TV Short", value: "TV_SHORT" },
  { label: "Movie", value: "MOVIE" },
  { label: "ONA", value: "ONA" },
  { label: "OVA", value: "OVA" },
  { label: "Special", value: "SPECIAL" },
];

const STATUSES = [
  { label: "Airing", value: "RELEASING" },
  { label: "Finished", value: "FINISHED" },
  { label: "Upcoming", value: "NOT_YET_RELEASED" },
];

const SOURCES = [
  { label: "Manga", value: "MANGA" },
  { label: "Original", value: "ORIGINAL" },
  { label: "Light Novel", value: "LIGHT_NOVEL" },
  { label: "Visual Novel", value: "VISUAL_NOVEL" },
  { label: "Video Game", value: "VIDEO_GAME" },
  { label: "Web Novel", value: "WEB_NOVEL" },
  { label: "Other", value: "OTHER" },
];

const SORTS = [
  { label: "Popular", value: "POPULARITY_DESC" },
  { label: "Trending", value: "TRENDING_DESC" },
  { label: "Score", value: "SCORE_DESC" },
  { label: "Newest", value: "START_DATE_DESC" },
  { label: "A–Z", value: "TITLE_ROMAJI" },
  { label: "Most episodes", value: "EPISODES_DESC" },
];

const YEARS = Array.from({ length: 25 }, (_, i) => String(2026 - i));

type Draft = {
  genres: string[];
  season: string;
  year: string;
  formats: string[];
  status: string;
  sources: string[];
  rating: string;
  minEpisodes: string;
  maxEpisodes: string;
  sort: string;
};

const EMPTY_DRAFT: Draft = {
  genres: [], season: "", year: "", formats: [], status: "", sources: [],
  rating: "", minEpisodes: "", maxEpisodes: "", sort: "POPULARITY_DESC",
};

function draftFromParams(p: URLSearchParams): Draft {
  return {
    genres: (p.get("genres") ?? "").split(",").filter(Boolean),
    season: p.get("season") ?? "",
    year: p.get("year") ?? "",
    formats: (p.get("format") ?? "").split(",").filter(Boolean),
    status: p.get("status") ?? "",
    sources: (p.get("source") ?? "").split(",").filter(Boolean),
    rating: p.get("rating") ?? "",
    minEpisodes: p.get("minEpisodes") ?? "",
    maxEpisodes: p.get("maxEpisodes") ?? "",
    sort: p.get("sort") ?? "POPULARITY_DESC",
  };
}

function paramsFromDraft(d: Draft): URLSearchParams {
  const p = new URLSearchParams();
  if (d.genres.length) p.set("genres", d.genres.join(","));
  if (d.season) p.set("season", d.season);
  if (d.year) p.set("year", d.year);
  if (d.formats.length) p.set("format", d.formats.join(","));
  if (d.status) p.set("status", d.status);
  if (d.sources.length) p.set("source", d.sources.join(","));
  if (d.rating) p.set("rating", d.rating);
  if (d.minEpisodes) p.set("minEpisodes", d.minEpisodes);
  if (d.maxEpisodes) p.set("maxEpisodes", d.maxEpisodes);
  if (d.sort) p.set("sort", d.sort);
  return p;
}

function Chip({
  label, active, onClick,
}: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-chip border px-2.5 py-1 text-xs transition-colors ${
        active
          ? "border-accent bg-accent/15 text-foreground"
          : "border-border bg-surface text-text-muted hover:border-accent/40 hover:text-foreground"
      }`}
    >
      {label}
    </button>
  );
}

function toggle(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

export default function FilterBrowser() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const query = searchParams.toString();
  const searchTerm = searchParams.get("q") ?? "";
  const [draft, setDraft] = useState<Draft>(() => draftFromParams(new URLSearchParams(query)));
  const [items, setItems] = useState<BrowseItem[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(1);
  const [loadingMore, setLoadingMore] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/browse${query ? `?${query}&page=1` : "?page=1"}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((data: BrowseResponse) => {
        if (cancelled) return;
        setItems(data.items ?? []);
        setHasMore(Boolean(data.hasMore));
        setPage(1);
        setFailed(false);
      })
      .catch(() => { if (!cancelled) { setItems([]); setFailed(true); } });
    return () => { cancelled = true; };
  }, [query]);

  function apply() {
    const p = paramsFromDraft(draft);
    if (searchTerm) p.set("q", searchTerm);
    setItems(null);
    setPage(1);
    setFailed(false);
    router.replace(`/browse/filter${p.toString() ? `?${p.toString()}` : ""}`);
  }

  function clear() {
    setDraft(EMPTY_DRAFT);
    setItems(null);
    setPage(1);
    setFailed(false);
    router.replace(searchTerm ? `/browse/filter?q=${encodeURIComponent(searchTerm)}` : "/browse/filter");
  }

  function loadMore() {
    const next = page + 1;
    setLoadingMore(true);
    fetch(`/api/browse${query ? `?${query}&page=${next}` : `?page=${next}`}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((data: BrowseResponse) => {
        setItems((prev) => {
          const seen = new Set((prev ?? []).map((i) => i._id));
          return [...(prev ?? []), ...(data.items ?? []).filter((i) => !seen.has(i._id))];
        });
        setHasMore(Boolean(data.hasMore));
        setPage(next);
      })
      .catch(() => {})
      .finally(() => setLoadingMore(false));
  }

  return (
    <div className="max-w-7xl mx-auto page-top pb-6 space-y-6">
      <div className="space-y-1">
        <h1 className="text-xl font-semibold">Browse &amp; Filter</h1>
        <p className="text-xs text-text-secondary">
          {searchTerm
            ? `Narrow results for “${searchTerm}” by genre, season, type, status and more.`
            : "Narrow the catalogue by genre, season, type, status and more."}
        </p>
      </div>

      <div className="rounded-xl border border-border/50 bg-surface p-4 space-y-4">
        <div className="space-y-2">
          <p className="text-2xs font-medium uppercase tracking-wide text-text-muted">Genre</p>
          <div className="flex flex-wrap gap-1.5">
            {GENRES.map((g) => (
              <Chip
                key={g}
                label={g}
                active={draft.genres.includes(g)}
                onClick={() => setDraft((d) => ({ ...d, genres: toggle(d.genres, g) }))}
              />
            ))}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-2">
            <p className="text-2xs font-medium uppercase tracking-wide text-text-muted">Season</p>
            <div className="flex flex-wrap gap-1.5">
              {SEASONS.map((s) => (
                <Chip key={s.value} label={s.label} active={draft.season === s.value}
                  onClick={() => setDraft((d) => ({ ...d, season: d.season === s.value ? "" : s.value }))} />
              ))}
            </div>
          </div>
          <div className="space-y-2">
            <p className="text-2xs font-medium uppercase tracking-wide text-text-muted">Year</p>
            <select value={draft.year} onChange={(e) => setDraft((d) => ({ ...d, year: e.target.value }))}
              className="w-full rounded-control border border-border bg-background px-2 py-1.5 text-xs text-foreground">
              <option value="">Any year</option>
              {YEARS.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </div>
          <div className="space-y-2">
            <p className="text-2xs font-medium uppercase tracking-wide text-text-muted">Minimum score</p>
            <select value={draft.rating} onChange={(e) => setDraft((d) => ({ ...d, rating: e.target.value }))}
              className="w-full rounded-control border border-border bg-background px-2 py-1.5 text-xs text-foreground">
              <option value="">Any score</option>
              {[6, 7, 8, 9].map((r) => <option key={r} value={r}>{r}+ / 10</option>)}
            </select>
          </div>
          <div className="space-y-2">
            <p className="text-2xs font-medium uppercase tracking-wide text-text-muted">Type</p>
            <div className="flex flex-wrap gap-1.5">
              {FORMATS.map((f) => (
                <Chip key={f.value} label={f.label} active={draft.formats.includes(f.value)}
                  onClick={() => setDraft((d) => ({ ...d, formats: toggle(d.formats, f.value) }))} />
              ))}
            </div>
          </div>
          <div className="space-y-2">
            <p className="text-2xs font-medium uppercase tracking-wide text-text-muted">Status</p>
            <div className="flex flex-wrap gap-1.5">
              {STATUSES.map((s) => (
                <Chip key={s.value} label={s.label} active={draft.status === s.value}
                  onClick={() => setDraft((d) => ({ ...d, status: d.status === s.value ? "" : s.value }))} />
              ))}
            </div>
          </div>
          <div className="space-y-2">
            <p className="text-2xs font-medium uppercase tracking-wide text-text-muted">Source</p>
            <div className="flex flex-wrap gap-1.5">
              {SOURCES.map((s) => (
                <Chip key={s.value} label={s.label} active={draft.sources.includes(s.value)}
                  onClick={() => setDraft((d) => ({ ...d, sources: toggle(d.sources, s.value) }))} />
              ))}
            </div>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <label className="space-y-1 text-xs">
            <span className="block text-2xs font-medium uppercase tracking-wide text-text-muted">Min episodes</span>
            <input type="number" min={0} value={draft.minEpisodes} placeholder="Any"
              onChange={(e) => setDraft((d) => ({ ...d, minEpisodes: e.target.value }))}
              className="w-full rounded-control border border-border bg-background px-2 py-1.5 text-xs text-foreground" />
          </label>
          <label className="space-y-1 text-xs">
            <span className="block text-2xs font-medium uppercase tracking-wide text-text-muted">Max episodes</span>
            <input type="number" min={0} value={draft.maxEpisodes} placeholder="Any"
              onChange={(e) => setDraft((d) => ({ ...d, maxEpisodes: e.target.value }))}
              className="w-full rounded-control border border-border bg-background px-2 py-1.5 text-xs text-foreground" />
          </label>
          <label className="space-y-1 text-xs">
            <span className="block text-2xs font-medium uppercase tracking-wide text-text-muted">Sort by</span>
            <select value={draft.sort} onChange={(e) => setDraft((d) => ({ ...d, sort: e.target.value }))}
              className="w-full rounded-control border border-border bg-background px-2 py-1.5 text-xs text-foreground">
              {SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </label>
        </div>

        <div className="flex items-center gap-2">
          <button type="button" onClick={apply}
            className="rounded-control bg-accent px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-accent-hover">
            Apply filters
          </button>
          <button type="button" onClick={clear}
            className="rounded-control border border-border bg-surface px-4 py-2 text-xs font-medium text-text-muted transition-colors hover:bg-surface-hover">
            Clear
          </button>
        </div>
      </div>

      {items === null && <CardGridSkeleton count={10} />}
      {items !== null && items.length === 0 && (
        <EmptyState
          title={failed ? "Couldn't load the catalogue." : "No titles match those filters."}
          description={failed ? "Try again in a moment." : "Try widening the genre, year or episode range."}
        />
      )}
      {items && items.length > 0 && (
        <>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {items.map((s, i) => (
              <AnimeCard
                key={s._id}
                id={s._id}
                title={s.name}
                englishName={s.englishName}
                thumbnail={s.thumbnail}
                score={s.score ?? null}
                status={s.status}
                rank={i + 1}
                meta={[s.format?.replace("_", " ") ?? "", s.year ? String(s.year) : ""].filter(Boolean)}
              />
            ))}
          </div>
          {hasMore && (
            <div className="flex justify-center">
              <button type="button" onClick={loadMore} disabled={loadingMore}
                className="rounded-control border border-border bg-surface px-4 py-2 text-xs font-medium text-text-muted transition-colors hover:bg-surface-hover disabled:opacity-50">
                {loadingMore ? "Loading…" : "Load more"}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
