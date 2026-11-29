"use client";

import { useEffect, useState } from "react";
import { cachedFetch } from "@/lib/cache";
import AnimeCard from "./AnimeCard";
import Rail from "./Rail";
import RailSkeleton from "./RailSkeleton";
import SectionHeader from "./SectionHeader";

interface TopItem {
  _id: string;
  name: string;
  englishName?: string;
  thumbnail: string;
  score?: number | null;
}

type Range = "day" | "week" | "month";

const RANGES: { value: Range; label: string }[] = [
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
];

export default function TopAnime() {
  const [range, setRange] = useState<Range>("week");
  const [items, setItems] = useState<TopItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    cachedFetch<TopItem[]>(`/api/top?range=${range}`)
      .then((d) => { if (!cancelled && Array.isArray(d)) setItems(d); })
      .catch(() => { if (!cancelled) setItems([]); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [range]);

  function selectRange(next: Range) {
    if (next === range) return;
    setLoading(true);
    setRange(next);
  }

  if (loading) return <RailSkeleton />;
  if (items.length === 0) return null;

  return (
    <section>
      <div className="mb-3 flex items-center justify-between gap-3">
        <SectionHeader title="Top Anime" />
        <div className="flex rounded-control border border-border bg-surface p-0.5 text-2xs font-semibold">
          {RANGES.map((r) => (
            <button
              key={r.value}
              onClick={() => selectRange(r.value)}
              className={`rounded px-2.5 py-1 transition-colors ${
                range === r.value ? "bg-accent text-white" : "text-text-muted hover:text-foreground"
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>
      <Rail itemCount={items.length}>
        {items.slice(0, 12).map((a, i) => (
          <AnimeCard
            key={a._id}
            id={a._id}
            title={a.name}
            englishName={a.englishName}
            thumbnail={a.thumbnail}
            score={a.score ?? null}
            rank={i + 1}
            className="rail-card"
          />
        ))}
      </Rail>
    </section>
  );
}
