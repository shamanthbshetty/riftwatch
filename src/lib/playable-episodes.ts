// Episode numbers the stream providers can actually serve.
//
// The catalogue (AllAnime) lists special episodes as `0` or with a fractional
// number (`13.5`, `1061.5`). The stream providers index regular episodes by
// whole number, so those specials have no playable source — they only ever
// open a "No sources found" page. They are dropped from every episode list
// the app renders.
//
// The backend filters the same numbers out of `/api/episodes`; this is the
// client-side half, so a cached catalogue (localStorage) and the movies
// catalogue cannot offer a button that can never play either.

/** Episode numbers that a stream provider can resolve, sorted ascending. */
export function playableEpisodeNumbers(list: readonly (string | number)[] | null | undefined): number[] {
  if (!list) return [];
  const seen = new Set<number>();
  for (const item of list) {
    const n = typeof item === "number" ? item : Number(item);
    // Whole numbers only, starting at 1: `0` and `13.5` are catalogue-only
    // specials with no playable source.
    if (!Number.isInteger(n) || n < 1) continue;
    seen.add(n);
  }
  return [...seen].sort((a, b) => a - b);
}
