import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cachedFetch } from "./cache";

let requestNumber = 0;

beforeEach(() => {
  vi.useFakeTimers();
  requestNumber += 1;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function mockJsonResponse(data: unknown, status = 200) {
  const fetchMock = vi.fn(
    async () => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("cachedFetch", () => {
  it("caches a successful response within the TTL", async () => {
    const fetchMock = mockJsonResponse({ id: 1 });
    const url = `/api/cache/${requestNumber}`;

    await expect(cachedFetch<{ id: number }>(url)).resolves.toEqual({ id: 1 });
    await expect(cachedFetch<{ id: number }>(url)).resolves.toEqual({ id: 1 });

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("refreshes an entry after the default TTL expires", async () => {
    const fetchMock = mockJsonResponse({ id: 2 });
    const url = `/api/cache/${requestNumber}`;

    await cachedFetch(url);
    vi.advanceTimersByTime(5 * 60 * 1000);
    await cachedFetch(url);

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("honors a custom TTL", async () => {
    const fetchMock = mockJsonResponse({ id: 3 });
    const url = `/api/cache/${requestNumber}`;

    vi.setSystemTime(10_000);
    await cachedFetch(url, 1_000);
    vi.setSystemTime(10_999);
    await cachedFetch(url, 1_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    vi.setSystemTime(11_001);
    await cachedFetch(url, 1_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not cache an empty object", async () => {
    const fetchMock = mockJsonResponse({});
    const url = `/api/cache/${requestNumber}`;

    await cachedFetch(url);
    await cachedFetch(url);

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not cache an error payload", async () => {
    const fetchMock = mockJsonResponse({ error: "provider unavailable" });
    const url = `/api/cache/${requestNumber}`;

    await cachedFetch(url);
    await cachedFetch(url);

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not cache primitive responses", async () => {
    const fetchMock = mockJsonResponse(42);
    const url = `/api/cache/${requestNumber}`;

    await expect(cachedFetch<number>(url)).resolves.toBe(42);
    await expect(cachedFetch<number>(url)).resolves.toBe(42);

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("rejects non-successful HTTP responses", async () => {
    mockJsonResponse({ error: "server error" }, 500);
    const url = `/api/cache/${requestNumber}`;

    await expect(cachedFetch(url)).rejects.toThrow("HTTP 500");
  });

  it("does not cache a failed HTTP response", async () => {
    const fetchMock = mockJsonResponse({ error: "server error" }, 503);
    const url = `/api/cache/${requestNumber}`;

    await expect(cachedFetch(url)).rejects.toThrow("HTTP 503");
    await expect(cachedFetch(url)).rejects.toThrow("HTTP 503");

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
