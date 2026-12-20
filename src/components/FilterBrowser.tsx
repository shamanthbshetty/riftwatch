"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import AnimeCard from "./AnimeCard";
import EmptyState, { CardGridSkeleton } from "./Skeleton";
import { useWatchlistItems, useTitleLang } from "@/lib/useWatchlists";
import { setTitleLang } from "@/lib/storage";

interface BrowseItem {
  _id: string;
  name: string;
  englishName?: string;
  romajiName?: string;
  thumbnail: string;
  score?: number | null;
  status?: string;
  malId?: string;
  genres?: string[];
  format?: string;
  year?: number;
}

interface BrowseResponse {
  items: BrowseItem[];
  hasMore: boolean;
  page: number;
  total?: number;
}

const COLUMNS_KEY = "riftwatch:filter-columns";
const DEFAULT_COLUMNS = 3;
const PAGE_SIZE = 20;

// A tiny external store: the grid choice survives visits without a setState
// inside an effect (which React's lint rules rightly flag).
const columnListeners = new Set<() => void>();
let savedColumns = DEFAULT_COLUMNS;
if (typeof window !== "undefined") {
  try {
    const value = Number(window.localStorage.getItem(COLUMNS_KEY));
    if (value === 2 || value === 4) savedColumns = value;
  } catch {
    /* storage disabled — keep the default */
  }
}
function chooseColumns(n: number) {
  savedColumns = n;
  try {
    window.localStorage.setItem(COLUMNS_KEY, String(n));
  } catch {
    /* storage disabled — the choice still applies for this visit */
  }
  columnListeners.forEach((fn) => fn());
}
function subscribeColumns(fn: () => void) {
  columnListeners.add(fn);
  return () => columnListeners.delete(fn);
}
function getColumns() {
  return savedColumns;
}

type Option = { value: string; label: string };

const GENRES: Option[] = [
  "Action",
  "Action & Adventure",
  "Adventure",
  "Animation",
  "Award Winning",
  "Boys Love",
  "Comedy",
  "Drama",
  "Ecchi",
  "Fantasy",
  "Girls Love",
  "Gourmet",
  "Harem",
  "Historical",
  "Horror",
  "Isekai",
  "Josei",
  "Magic",
  "Martial Arts",
  "Mecha",
  "Military",
  "Music",
  "Mystery",
  "Psychological",
  "Romance",
  "Samurai",
  "School",
  "Sci-Fi",
  "Seinen",
  "Shoujo",
  "Shounen",
  "Slice of Life",
  "Space",
  "Sports",
  "Super Power",
  "Supernatural",
  "Suspense",
  "Thriller",
  "Vampire",
].map((g) => ({ value: g, label: g }));

const SEASONS: Option[] = [
  { value: "WINTER", label: "Winter" },
  { value: "SPRING", label: "Spring" },
  { value: "SUMMER", label: "Summer" },
  { value: "FALL", label: "Fall" },
];
const FORMATS: Option[] = [
  { value: "TV", label: "TV" },
  { value: "MOVIE", label: "Movie" },
  { value: "ONA", label: "ONA" },
  { value: "OVA", label: "OVA" },
  { value: "SPECIAL", label: "Special" },
];
const STATUSES: Option[] = [
  { value: "RELEASING", label: "Airing" },
  { value: "FINISHED", label: "Finished" },
  { value: "NOT_YET_RELEASED", label: "Upcoming" },
];
const SOURCES: Option[] = [
  { value: "MANGA", label: "Manga" },
  { value: "ORIGINAL", label: "Original" },
  { value: "LIGHT_NOVEL", label: "Light Novel" },
  { value: "VISUAL_NOVEL", label: "Visual Novel" },
  { value: "VIDEO_GAME", label: "Video Game" },
  { value: "WEB_NOVEL", label: "Web Novel" },
  { value: "OTHER", label: "Other" },
];
const RATINGS: Option[] = [6, 7, 8, 9].map((r) => ({ value: String(r), label: `${r}+ / 10` }));
const SORTS: Option[] = [
  { value: "POPULARITY_DESC", label: "Popularity" },
  { value: "TRENDING_DESC", label: "Trending" },
  { value: "SCORE_DESC", label: "Score" },
  { value: "START_DATE_DESC", label: "Newest" },
  { value: "TITLE_ROMAJI", label: "A–Z" },
  { value: "EPISODES_DESC", label: "Most episodes" },
];
const YEARS: Option[] = Array.from({ length: 27 }, (_, i) => ({
  value: String(2026 - i),
  label: String(2026 - i),
}));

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
  excludeList: boolean;
};

const EMPTY_DRAFT: Draft = {
  genres: [],
  season: "",
  year: "",
  formats: [],
  status: "",
  sources: [],
  rating: "",
  minEpisodes: "",
  maxEpisodes: "",
  sort: "POPULARITY_DESC",
  excludeList: false,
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
    excludeList: p.get("excludeList") === "1",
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
  if (d.excludeList) p.set("excludeList", "1");
  return p;
}

/** Custom-styled dropdown — no native <select>. */
function Dropdown({
  label,
  options,
  value,
  onChange,
  multiple = false,
  search = false,
  width = "w-44",
  defaultValue = "",
}: {
  label: string;
  options: Option[];
  value: string | string[];
  onChange: (v: string | string[]) => void;
  multiple?: boolean;
  search?: boolean;
  width?: string;
  /** The built-in value: it must not look like an active filter. */
  defaultValue?: string;
}) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);
  const shown = filter ? options.filter((o) => o.label.toLowerCase().includes(filter.toLowerCase())) : options;
  const current = Array.isArray(value) ? value : [value];
  const summary = Array.isArray(value)
    ? value.length
      ? `${options.find((o) => o.value === value[0])?.label ?? value[0]}${value.length > 1 ? ` +${value.length - 1}` : ""}`
      : label
    : (options.find((o) => o.value === value)?.label ?? label);

  return (
    <div ref={ref} className={`relative ${width}`}>
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          setFilter("");
        }}
        className={`w-full flex items-center justify-between gap-2 rounded-md bg-surface border px-3 py-2.5 text-xs font-medium transition-colors ${
          current.some((v) => v && v !== defaultValue)
            ? "border-accent/60 text-foreground"
            : "border-border text-text-muted hover:border-accent/40"
        }`}
      >
        <span className="truncate">{summary}</span>
        <svg
          className="w-3.5 h-3.5 shrink-0 opacity-60"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div className="absolute z-40 mt-1 w-full min-w-[180px] rounded-md border border-border bg-surface shadow-2xl">
          {search && (
            <div className="p-1.5 border-b border-border">
              <input
                autoFocus
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Search..."
                className="w-full rounded bg-background border border-border px-2 py-1.5 text-xs text-foreground placeholder:text-text-secondary focus:border-accent/50 focus:outline-none"
              />
            </div>
          )}
          <div className="max-h-64 overflow-y-auto p-1">
            {shown.length === 0 && <p className="px-2 py-3 text-xs text-text-secondary">No matches</p>}
            {shown.map((o) => {
              const active = current.includes(o.value);
              return (
                <button
                  key={o.value}
                  type="button"
                  onClick={() => {
                    if (multiple) {
                      const next = active ? current.filter((v) => v !== o.value) : [...current, o.value];
                      onChange(next);
                    } else {
                      onChange(active ? "" : o.value);
                      setOpen(false);
                    }
                  }}
                  className={`w-full flex items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-xs transition-colors ${
                    active
                      ? "bg-accent/15 text-foreground"
                      : "text-text-muted hover:bg-surface-hover hover:text-foreground"
                  }`}
                >
                  <span className="truncate">{o.label}</span>
                  {active && <span className="text-accent">✓</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function EpisodeRange({ draft, setDraft }: { draft: Draft; setDraft: (f: (d: Draft) => Draft) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);
  const active = Boolean(draft.minEpisodes || draft.maxEpisodes);
  return (
    <div ref={ref} className="relative w-36">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`w-full flex items-center justify-between gap-2 rounded-md bg-surface border px-3 py-2.5 text-xs font-medium ${
          active ? "border-accent/60 text-foreground" : "border-border text-text-muted hover:border-accent/40"
        }`}
      >
        <span className="truncate">
          {active ? `${draft.minEpisodes || "0"}–${draft.maxEpisodes || "∞"}` : "Episode range"}
        </span>
        <svg className="w-3.5 h-3.5 opacity-60" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div className="absolute z-40 mt-1 w-52 rounded-md border border-border bg-surface p-3 shadow-2xl">
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={0}
              value={draft.minEpisodes}
              placeholder="Min"
              onChange={(e) => setDraft((d) => ({ ...d, minEpisodes: e.target.value }))}
              className="w-full rounded bg-background border border-border px-2 py-1.5 text-xs text-foreground placeholder:text-text-secondary focus:border-accent/50 focus:outline-none"
            />
            <span className="text-text-secondary text-xs">–</span>
            <input
              type="number"
              min={0}
              value={draft.maxEpisodes}
              placeholder="Max"
              onChange={(e) => setDraft((d) => ({ ...d, maxEpisodes: e.target.value }))}
              className="w-full rounded bg-background border border-border px-2 py-1.5 text-xs text-foreground placeholder:text-text-secondary focus:border-accent/50 focus:outline-none"
            />
          </div>
        </div>
      )}
    </div>
  );
}

/** Compact numbered pager with a distinct, quiet treatment. */
function Pagination({
  page,
  totalPages,
  disabled,
  onSelect,
}: {
  page: number;
  totalPages: number;
  disabled: boolean;
  onSelect: (page: number) => void;
}) {
  if (totalPages <= 1) return null;
  const entries: (number | "gap")[] = [1];
  const start = Math.max(2, page - 1);
  const end = Math.min(totalPages - 1, page + 1);
  if (start > 2) entries.push("gap");
  for (let i = start; i <= end; i++) entries.push(i);
  if (end < totalPages - 1) entries.push("gap");
  if (totalPages > 1) entries.push(totalPages);

  const arrow =
    "flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-surface text-sm text-text-muted transition-colors hover:text-foreground disabled:pointer-events-none disabled:opacity-40";

  return (
    <nav aria-label="Result pages" className="flex flex-wrap items-center justify-center gap-1.5 pt-2">
      <button
        type="button"
        className={arrow}
        aria-label="Previous page"
        disabled={disabled || page <= 1}
        onClick={() => onSelect(page - 1)}
      >
        ‹
      </button>
      {entries.map((entry, index) =>
        entry === "gap" ? (
          <span key={`gap-${index}`} className="px-1 text-xs text-text-secondary">
            ···
          </span>
        ) : (
          <button
            key={entry}
            type="button"
            aria-label={`Page ${entry}`}
            aria-current={entry === page ? "page" : undefined}
            disabled={disabled || entry === page}
            onClick={() => onSelect(entry)}
            className={`min-w-8 rounded-lg px-2.5 py-1.5 text-xs font-semibold tabular-nums transition-colors ${
              entry === page
                ? "bg-accent text-white"
                : "border border-border bg-surface text-text-muted hover:text-foreground"
            }`}
          >
            {entry}
          </button>
        ),
      )}
      <button
        type="button"
        className={arrow}
        aria-label="Next page"
        disabled={disabled || page >= totalPages}
        onClick={() => onSelect(page + 1)}
      >
        ›
      </button>
    </nav>
  );
}

export default function FilterBrowser() {
  // No useSearchParams: in a static Tauri export the App Router search-params
  // context can suspend the component forever (leaving the skeleton grid up
  // indefinitely). Instead we read the query from window.location on mount.
  const [searchDraft, setSearchDraft] = useState("");
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [activeQuery, setActiveQuery] = useState("");
  const [items, setItems] = useState<BrowseItem[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(1);
  const [loadingMore, setLoadingMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  // A new filtered search always resets the view to the default column count.
  const columns = useSyncExternalStore(subscribeColumns, getColumns, () => DEFAULT_COLUMNS);
  const [total, setTotal] = useState(0);
  const watchlist = useWatchlistItems();
  const titleLang = useTitleLang();

  // Read the initial query from the URL on mount (and on browser back/forward).
  // Done in an effect so the component never suspends on useSearchParams.
  useEffect(() => {
    function syncFromUrl() {
      const qs = window.location.search.replace(/^\?/, "");
      const sp = new URLSearchParams(qs);
      setSearchDraft(sp.get("q") ?? "");
      setDraft(draftFromParams(sp));
      setActiveQuery(qs);
    }
    syncFromUrl();
    window.addEventListener("popstate", syncFromUrl);
    return () => window.removeEventListener("popstate", syncFromUrl);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    // Never sit on skeletons forever: a hung upstream or unreachable sidecar
    // surfaces as a retryable error panel instead of an endless shimmer.
    const timer = setTimeout(() => controller.abort(), 20000);
    fetch(`/api/browse${activeQuery ? `?${activeQuery}&page=1` : "?page=1"}`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((data: BrowseResponse) => {
        if (!data || !Array.isArray(data.items)) throw new Error("bad response");
        if (cancelled) return;
        setItems(data.items);
        setHasMore(Boolean(data.hasMore));
        setTotal(Number(data.total) || 0);
        setPage(1);
      })
      .catch(() => {
        if (!cancelled) {
          setItems([]);
          setFailed(true);
        }
      })
      .finally(() => clearTimeout(timer));
    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, [activeQuery, retryKey]);

  const visible = useMemo(() => {
    if (!draft.excludeList || !items) return items ?? [];
    const ids = new Set(watchlist.flatMap((w) => [w.id, w.malId].filter(Boolean)) as string[]);
    const titles = new Set(
      watchlist.flatMap((w) =>
        [w.title, (w as { englishName?: string }).englishName]
          .filter(Boolean)
          .map((t) => (t as string).trim().toLowerCase()),
      ),
    );
    return items.filter(
      (i) =>
        !(i.malId && ids.has(i.malId)) &&
        !ids.has(i._id) &&
        !titles.has((i.name || "").trim().toLowerCase()) &&
        !titles.has((i.englishName || "").trim().toLowerCase()),
    );
  }, [items, draft.excludeList, watchlist]);

  function apply() {
    const p = paramsFromDraft(draft);
    if (searchDraft.trim()) p.set("q", searchDraft.trim());
    const qs = p.toString();
    setItems(null);
    setPage(1);
    setTotal(0);
    setFailed(false);
    chooseColumns(DEFAULT_COLUMNS);
    setActiveQuery(qs);
    window.history.replaceState(null, "", `/browse/filter${qs ? `?${qs}` : ""}`);
  }

  function goToPage(next: number) {
    if (next < 1 || next === page || loadingMore) return;
    setLoadingMore(true);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    fetch(`/api/browse${activeQuery ? `?${activeQuery}&page=${next}` : `?page=${next}`}`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((data: BrowseResponse) => {
        setItems(Array.isArray(data.items) ? data.items : []);
        setHasMore(Boolean(data.hasMore));
        setTotal(Number(data.total) || 0);
        setPage(next);
        window.scrollTo({ top: 0, behavior: "smooth" });
      })
      .catch(() => {})
      .finally(() => {
        clearTimeout(timer);
        setLoadingMore(false);
      });
  }

  return (
    <div className="max-w-7xl mx-auto page-top pb-6 space-y-6">
      <h1 className="text-2xl font-bold tracking-tight">Browse &amp; Filter</h1>

      <div className="space-y-3">
        <div className="flex flex-wrap gap-2 items-center">
          <input
            value={searchDraft}
            onChange={(e) => setSearchDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") apply();
            }}
            placeholder="Search..."
            className="w-44 rounded-md bg-surface border border-border px-3 py-2.5 text-xs text-foreground placeholder:text-text-secondary focus:border-accent/50 focus:outline-none"
          />
          <Dropdown
            label="Select genre"
            options={GENRES}
            multiple
            search
            width="w-44"
            value={draft.genres}
            onChange={(v) => setDraft((d) => ({ ...d, genres: v as string[] }))}
          />
          <Dropdown
            label="Select season"
            options={SEASONS}
            width="w-36"
            value={draft.season}
            onChange={(v) => setDraft((d) => ({ ...d, season: v as string }))}
          />
          <Dropdown
            label="Select year"
            options={YEARS}
            width="w-32"
            value={draft.year}
            onChange={(v) => setDraft((d) => ({ ...d, year: v as string }))}
          />
          <Dropdown
            label="Select type"
            options={FORMATS}
            width="w-32"
            value={draft.formats.length ? draft.formats[0] : ""}
            onChange={(v) => setDraft((d) => ({ ...d, formats: v ? [v as string] : [] }))}
          />
          <Dropdown
            label="Select status"
            options={STATUSES}
            width="w-36"
            value={draft.status}
            onChange={(v) => setDraft((d) => ({ ...d, status: v as string }))}
          />
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <Dropdown
            label="Select language"
            options={[
              { value: "en", label: "English" },
              { value: "jp", label: "Romaji" },
            ]}
            width="w-36"
            value={titleLang}
            defaultValue="en"
            onChange={(v) => setTitleLang(v as "en" | "jp")}
          />
          <Dropdown
            label="Select rating"
            options={RATINGS}
            width="w-32"
            value={draft.rating}
            onChange={(v) => setDraft((d) => ({ ...d, rating: v as string }))}
          />
          <Dropdown
            label="Select source"
            options={SOURCES}
            width="w-36"
            value={draft.sources.length ? draft.sources[0] : ""}
            onChange={(v) => setDraft((d) => ({ ...d, sources: v ? [v as string] : [] }))}
          />
          <EpisodeRange draft={draft} setDraft={setDraft} />
          <Dropdown
            label="Default"
            options={SORTS}
            width="w-32"
            value={draft.sort}
            defaultValue="POPULARITY_DESC"
            onChange={(v) => setDraft((d) => ({ ...d, sort: v as string }))}
          />
          <Dropdown
            label="Exclude list"
            options={[
              { value: "1", label: "Exclude my list" },
              { value: "0", label: "Include all" },
            ]}
            width="w-36"
            value={draft.excludeList ? "1" : "0"}
            defaultValue="0"
            onChange={(v) => setDraft((d) => ({ ...d, excludeList: v === "1" }))}
          />
          <button
            type="button"
            onClick={apply}
            className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-accent-hover"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
              <path d="M3 5h18M6 12h12M10 19h4" />
            </svg>
            Filter
          </button>
          <button
            type="button"
            onClick={() => {
              setDraft(EMPTY_DRAFT);
              setSearchDraft("");
              setItems(null);
              setFailed(false);
              setPage(1);
              setTotal(0);
              chooseColumns(DEFAULT_COLUMNS);
              setActiveQuery("");
              window.history.replaceState(null, "", "/browse/filter");
            }}
            className="rounded-md border border-border bg-surface px-4 py-2.5 text-xs font-medium text-text-muted transition-colors hover:bg-surface-hover hover:text-foreground"
          >
            Clear
          </button>
        </div>
      </div>

      {items === null && <CardGridSkeleton count={10} />}
      {items !== null && visible.length === 0 && (
        <EmptyState
          title={failed ? "Couldn't load the catalogue." : "No titles match those filters."}
          description={
            failed ? "The provider didn't respond. Try again." : "Try widening the genre, year or episode range."
          }
          action={
            failed ? (
              <button
                type="button"
                onClick={() => {
                  setItems(null);
                  setFailed(false);
                  setRetryKey((k) => k + 1);
                }}
                className="rounded-md bg-accent px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-accent-hover"
              >
                Retry
              </button>
            ) : undefined
          }
        />
      )}
      {items !== null && visible.length > 0 && (
        <>
          {/* Flex instead of a fixed grid: the last row grows to fill the
              available width instead of leaving empty slots. */}
          <div className="flex flex-wrap gap-4">
            {visible.slice(0, 100).map((s, i) => (
              <div
                key={s._id}
                className="flex-grow"
                style={{
                  flexBasis: `calc((100% - ${(columns - 1) * 16}px) / ${columns})`,
                  minWidth: columns === 4 ? 150 : columns === 3 ? 200 : 260,
                }}
              >
                <AnimeCard
                  id={s._id}
                  title={s.name}
                  englishName={s.englishName}
                  romajiName={s.romajiName}
                  thumbnail={s.thumbnail}
                  score={s.score ?? null}
                  status={s.status}
                  rank={i + 1}
                  meta={[s.format ?? "", s.year ? String(s.year) : ""].filter(Boolean)}
                />
              </div>
            ))}
          </div>
          <Pagination
            page={page}
            totalPages={Math.max(page, Math.ceil(total / PAGE_SIZE))}
            disabled={loadingMore}
            onSelect={goToPage}
          />
          <div className="flex justify-end gap-1 pt-2">
            {[2, 3, 4].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => chooseColumns(n)}
                aria-label={`${n} column view`}
                className={`flex h-8 w-8 items-center justify-center rounded border transition-colors ${
                  columns === n
                    ? "border-accent/60 bg-surface text-foreground"
                    : "border-border bg-surface text-text-muted hover:text-foreground"
                }`}
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
                  {Array.from({ length: n }, (_, k) => (
                    <rect key={k} x={2 + k * (20 / n)} y="4" width={16 / n - 1} height="16" rx="1" />
                  ))}
                </svg>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
