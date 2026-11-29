"use client";

import { Suspense } from "react";
import FilterBrowser from "@/components/FilterBrowser";
import { CardGridSkeleton } from "@/components/Skeleton";

export default function FilterPage() {
  return (
    <Suspense fallback={<div className="max-w-7xl mx-auto page-top"><CardGridSkeleton count={10} /></div>}>
      <FilterBrowser />
    </Suspense>
  );
}
