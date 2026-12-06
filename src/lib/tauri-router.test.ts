import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({}),
}));

import { isDynamicAppPath } from "./tauri-router";

describe("isDynamicAppPath", () => {
  it("recognizes an anime detail path", () => {
    expect(isDynamicAppPath("/anime/12345")).toBe(true);
  });

  it("recognizes the anime watch path", () => {
    expect(isDynamicAppPath("/watch/12345")).toBe(true);
  });

  it("recognizes a movie path", () => {
    expect(isDynamicAppPath("/movies/550")).toBe(true);
  });

  it("recognizes a dynamic path with a query string", () => {
    expect(isDynamicAppPath("/anime/12345?mode=sub")).toBe(true);
  });

  it("recognizes a dynamic path with nested segments", () => {
    expect(isDynamicAppPath("/movies/550/watch?season=1")).toBe(true);
  });

  it("does not classify a static anime section as dynamic", () => {
    expect(isDynamicAppPath("/anime")).toBe(false);
  });

  it("does not classify an empty dynamic segment as dynamic", () => {
    expect(isDynamicAppPath("/anime/")).toBe(false);
    expect(isDynamicAppPath("/watch/?ep=1")).toBe(false);
  });

  it("does not classify unrelated application paths as dynamic", () => {
    expect(isDynamicAppPath("/library")).toBe(false);
    expect(isDynamicAppPath("/settings/general")).toBe(false);
  });

  it("does not classify the root path as dynamic", () => {
    expect(isDynamicAppPath("/")).toBe(false);
  });
});
