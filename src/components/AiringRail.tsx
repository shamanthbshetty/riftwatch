"use client";

import { useEffect, useState } from "react";
import AnimeCard from "./AnimeCard";
import Rail from "./Rail";
import SectionHeader from "./SectionHeader";
import { Skeleton } from "./Skeleton";
import { cachedFetch } from "@/lib/cache";

interface AiringItem {
  _id: string;
  name: string;
  englishName?: string;
  romajiName?: string;
  thumbnail: string;
  score?: number | null;
  episode: number;
  airingAt: number;
}

function relative(ts: number): string {
  const mins = Math.max(0, Math.floor((Date.now() - ts * 1000) / 60000));
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export default function AiringRail() {
  const [items, setItems] = useState<AiringItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    cachedFetch<AiringItem[]>("/api/anime/airing?kind=recent")
      .then((data) => {
        if (!cancelled && Array.isArray(data)) setItems(data);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) {
    return (
      <section>
        <SectionHeader title="Latest Episodes" />
        <div className="flex gap-4 overflow-hidden">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="rail-card aspect-[3/4]" />
          ))}
        </div>
      </section>
    );
  }

  if (items.length === 0) return null;

  return (
    <section>
      <SectionHeader title="Latest Episodes" />
      <Rail itemCount={items.length}>
        {items.slice(0, 12).map((item, i) => (
          <AnimeCard
            key={`${item._id}-${item.airingAt}`}
            id={item._id}
            title={item.name}
            englishName={item.englishName}
            romajiName={item.romajiName}
            thumbnail={item.thumbnail}
            score={item.score ?? null}
            episode={item.episode > 0 ? item.episode : undefined}
            rank={i + 1}
            meta={[
              item.episode > 0 ? `EP ${item.episode}` : "",
              relative(item.airingAt),
            ].filter(Boolean)}
            className="rail-card"
          />
        ))}
      </Rail>
    </section>
  );
}
