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
  thumbnail: string;
  score?: number | null;
  episode: number;
  airingAt: number;
}

function relative(ts: number, upcoming: boolean): string {
  const diff = (upcoming ? ts * 1000 - Date.now() : Date.now() - ts * 1000) / 60000;
  const mins = Math.max(0, Math.floor(diff));
  const suffix = upcoming ? "left" : "ago";
  if (mins < 60) return `${mins}m ${suffix}`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ${suffix}`;
  return `${Math.floor(hours / 24)}d ${suffix}`;
}

export default function AiringRail({ kind }: { kind: "recent" | "upcoming" }) {
  const [items, setItems] = useState<AiringItem[]>([]);
  const [loading, setLoading] = useState(true);
  const upcoming = kind === "upcoming";

  useEffect(() => {
    let cancelled = false;
    cachedFetch<AiringItem[]>(`/api/anime/airing?kind=${kind}`)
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
  }, [kind]);

  if (loading) {
    return (
      <section>
        <SectionHeader
          title={upcoming ? "Upcoming Anime" : "Latest Episodes"}
          note={upcoming ? "New series · next 2 weeks" : undefined}
        />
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
      <SectionHeader
        title={upcoming ? "Upcoming Anime" : "Latest Episodes"}
        note={upcoming ? "New series · next 2 weeks" : undefined}
      />
      <Rail itemCount={items.length}>
        {items.slice(0, 12).map((item, i) => (
          <AnimeCard
            key={`${item._id}-${item.airingAt}`}
            id={item._id}
            title={item.name}
            englishName={item.englishName}
            thumbnail={item.thumbnail}
            score={item.score ?? null}
            status={upcoming ? "NOT_YET_RELEASED" : undefined}
            episode={!upcoming && item.episode > 0 ? item.episode : undefined}
            rank={i + 1}
            meta={[
              item.episode > 0 ? `EP ${item.episode}` : "",
              relative(item.airingAt, upcoming),
            ].filter(Boolean)}
            className="rail-card"
          />
        ))}
      </Rail>
    </section>
  );
}
