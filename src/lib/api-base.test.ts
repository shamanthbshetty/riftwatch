import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async () => 4321),
}));

async function loadApiBase() {
  vi.resetModules();
  return import("./api-base");
}

beforeEach(() => {
  delete (window as unknown as { __RIFTWATCH_PORT__?: number }).__RIFTWATCH_PORT__;
});

describe("posterUrl", () => {
  it("returns an empty string for a missing poster", async () => {
    const { posterUrl } = await loadApiBase();
    expect(posterUrl()).toBe("");
    expect(posterUrl(null)).toBe("");
  });

  it("leaves relative non-API image paths untouched", async () => {
    const { posterUrl } = await loadApiBase();
    expect(posterUrl("/local/poster.jpg")).toBe("/local/poster.jpg");
  });

  it("leaves remote images from unrelated CDNs untouched", async () => {
    const { posterUrl } = await loadApiBase();
    expect(posterUrl("https://example.com/poster.jpg")).toBe("https://example.com/poster.jpg");
  });

  it("proxies AniList images through the sidecar", async () => {
    const { posterUrl } = await loadApiBase();
    expect(posterUrl("https://s4.anilist.co/file/anilistcdn/media/anime/cover.jpg")).toBe(
      "http://127.0.0.1:3001/api/proxy?url=https%3A%2F%2Fs4.anilist.co%2Ffile%2Fanilistcdn%2Fmedia%2Fanime%2Fcover.jpg",
    );
  });

  it("proxies Kitsu images through the sidecar", async () => {
    const { posterUrl } = await loadApiBase();
    expect(posterUrl("https://media.kitsu.app/anime/cover.jpg")).toContain("http://127.0.0.1:3001/api/proxy?url=");
  });

  it("points relative API images at the sidecar", async () => {
    const { posterUrl } = await loadApiBase();
    expect(posterUrl("/api/proxy?url=abc")).toBe("http://127.0.0.1:3001/api/proxy?url=abc");
  });
});

describe("backend media URLs", () => {
  it("does not rewrite a URL outside the API namespace", async () => {
    const { backendMediaUrl } = await loadApiBase();
    expect(backendMediaUrl("https://cdn.example.com/video.m3u8")).toBe("https://cdn.example.com/video.m3u8");
  });

  it("rewrites an API URL to the fallback sidecar port", async () => {
    const { backendMediaUrl } = await loadApiBase();
    expect(backendMediaUrl("/api/video/episode/1")).toBe("http://127.0.0.1:3001/api/video/episode/1");
  });

  it("builds synchronous backend URLs", async () => {
    const { backendUrl } = await loadApiBase();
    expect(backendUrl("/api/library")).toBe("http://127.0.0.1:3001/api/library");
  });
});

describe("backend port discovery", () => {
  it("uses the port injected by the Tauri host", async () => {
    (window as unknown as { __RIFTWATCH_PORT__?: number }).__RIFTWATCH_PORT__ = 4321;
    const { getBackendPort, apiUrl } = await loadApiBase();

    await expect(getBackendPort()).resolves.toBe(4321);
    await expect(apiUrl("/api/library")).resolves.toBe("http://127.0.0.1:4321/api/library");
  });

  it("ignores a non-positive injected port", async () => {
    (window as unknown as { __RIFTWATCH_PORT__?: number }).__RIFTWATCH_PORT__ = 0;
    const { getBackendPort } = await loadApiBase();

    await expect(getBackendPort()).resolves.toBe(4321);
  });
});
