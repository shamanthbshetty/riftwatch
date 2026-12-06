"use client";

import { useEffect, useState } from "react";
import AnimeCard from "./AnimeCard";
import EmptyState, { CardGridSkeleton } from "./Skeleton";

interface AzItem {
  _id: string;
  name: string;
  englishName?: string;
  thumbnail: string;
  score?: number | null;
  status?: string;
  genres?: string[];
  availableEpisodes?: { sub: number; dub: number };
}

interface AzResponse {
  items: AzItem[];
  hasMore: boolean;
  page: number;
}

const LETTERS = ["other", "0-9", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("")];
const LABELS: Record<string, string> = { other: "#", "0-9": "0-9" };

export default function AzBrowser() {
  const [letter, setLetter] = useState("A");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<AzItem[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/az?letter=${letter}&page=1`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((data: AzResponse) => {
        if (cancelled) return;
        setItems(data.items ?? []);
        setHasMore(Boolean(data.hasMore));
        setPage(1);
        setFailed(false);
      })
      .catch(() => {
        if (!cancelled) {
          setItems([]);
          setFailed(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [letter]);

  function selectLetter(next: string) {
    if (next === letter) return;
    setItems(null);
    setFailed(false);
    setLetter(next);
  }

  function loadMore() {
    const next = page + 1;
    setLoadingMore(true);
    fetch(`/api/az?letter=${letter}&page=${next}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((data: AzResponse) => {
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
        <h1 className="text-xl font-semibold">A–Z List</h1>
        <p className="text-xs text-text-secondary">Browse the catalogue alphabetically.</p>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {LETTERS.map((l) => (
          <button
            key={l}
            type="button"
            onClick={() => selectLetter(l)}
            className={`rounded-chip border px-2.5 py-1 text-xs font-medium transition-colors ${
              letter === l
                ? "border-accent bg-accent text-white"
                : "border-border bg-surface text-text-muted hover:border-accent/40 hover:text-foreground"
            }`}
          >
            {LABELS[l] ?? l}
          </button>
        ))}
      </div>

      {items === null && <CardGridSkeleton count={10} />}
      {items !== null && items.length === 0 && (
        <EmptyState
          title={failed ? "Couldn't load the list." : "No titles for this letter."}
          description={failed ? "Try again in a moment." : "Pick a different letter above."}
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
                sub={s.availableEpisodes?.sub}
                rank={(page - 1) * 24 + i + 1}
                meta={s.genres?.slice(0, 2)}
              />
            ))}
          </div>
          {hasMore && (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={loadMore}
                disabled={loadingMore}
                className="rounded-control border border-border bg-surface px-4 py-2 text-xs font-medium text-text-muted transition-colors hover:bg-surface-hover disabled:opacity-50"
              >
                {loadingMore ? "Loading…" : "Load more"}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
