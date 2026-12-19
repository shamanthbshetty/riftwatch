// The hero carousel has its own drag handling, separate from the poster
// rails. Dragging across the hero must not open the "Watch now" link that
// sits under the pointer - but a plain click still has to work.

import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { consumeRailClick } from "@/lib/railDrag";

vi.mock("@/lib/cache", () => ({
  cachedFetch: vi.fn(async () => [
    {
      _id: "dark",
      name: "Dark",
      englishName: "Dark",
      thumbnail: "https://example.test/dark.jpg",
      description: "A show.",
      genres: ["Mystery"],
      status: "RELEASING",
      availableEpisodes: { sub: 12, dub: 6 },
    },
  ]),
}));

vi.mock("next/image", () => ({
  default: () => null,
}));

async function renderHero() {
  const { default: SpotlightCarousel } = await import("./SpotlightCarousel");
  render(<SpotlightCarousel />);
  await waitFor(() => expect(screen.getByText("Watch now")).toBeInTheDocument());
  return screen.getByText("Watch now").closest("a") as HTMLAnchorElement;
}

describe("SpotlightCarousel drag", () => {
  it("keeps a plain click on the hero working", async () => {
    const link = await renderHero();
    // A click without any movement must not publish a drag flag, or the
    // document interceptor would swallow the click that follows it.
    fireEvent.mouseDown(link, { clientX: 100, clientY: 100 });
    fireEvent.mouseUp(link, { clientX: 100, clientY: 100 });
    expect(consumeRailClick(link)).toBe(false);
    expect(link).toHaveAttribute("href", expect.stringContaining("/watch/dark"));
  });

  it("swallows the click that follows a drag across the hero", async () => {
    const link = await renderHero();
    fireEvent.mouseDown(link, { clientX: 100, clientY: 100 });
    fireEvent.mouseMove(link, { clientX: 40, clientY: 100 });
    fireEvent.mouseUp(link, { clientX: 40, clientY: 100 });

    // The flag is published for the document-level interceptor, which runs
    // before the hero's own handlers.
    expect(consumeRailClick(link)).toBe(true);
    // And it is one-shot: the next real click is not suppressed.
    expect(consumeRailClick(link)).toBe(false);
  });
});
