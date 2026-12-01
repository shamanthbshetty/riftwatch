// Desktop-only: there is no Next.js server in production, so every "/api/..."
// request is rewritten to the bundled sidecar's port.
//
// The sidecar starts with PORT=0, so the OS picks a free port (no clashes with
// a stale backend). It prints the port on stdout, Tauri stores it, and the
// frontend reads it through `get_backend_port`.

const FALLBACK_PORT = 3001;
// Keep discovery short: a hung invoke must never freeze every /api call.
const PORT_TIMEOUT_MS = 3_000;

// Port injected by the Tauri host into every HTML page. When present we never
// need IPC, which avoids the hangs seen during early load.
function injectedPort(): number | null {
  if (typeof window === "undefined") return null;
  const p = (window as unknown as { __RIFTWATCH_PORT__?: number }).__RIFTWATCH_PORT__;
  return typeof p === "number" && p > 0 ? p : null;
}

let cachedPort: number | null = null;
let portPromise: Promise<number> | null = null;

async function discoverPort(): Promise<number> {
  const deadline = Date.now() + PORT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const port = await Promise.race([
        invoke<number | null>("get_backend_port"),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 500)),
      ]);
      if (port) return port;
    } catch {
      // The command/plugin may not be ready yet; retry until the deadline.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return FALLBACK_PORT;
}

export function getBackendPort(): Promise<number> {
  const injected = injectedPort();
  if (injected) {
    cachedPort = injected;
    return Promise.resolve(injected);
  }
  if (cachedPort) return Promise.resolve(cachedPort);
  if (!portPromise) {
    portPromise = discoverPort().then((port) => {
      if (port && port !== FALLBACK_PORT) {
        cachedPort = port;
      } else {
        // Allow retry if discovery only found the fallback.
        portPromise = null;
      }
      return port;
    });
  }
  return portPromise;
}

export async function apiUrl(path: string): Promise<string> {
  return `http://127.0.0.1:${await getBackendPort()}${path}`;
}

// Synchronous variant for values rendered directly (e.g. `<video src>`). The
// port is cached by the first API fetch, which always runs before media sources.
export function backendUrl(path: string): string {
  return `http://127.0.0.1:${cachedPort ?? FALLBACK_PORT}${path}`;
}

// Backend scrapers return relative `/api/...` proxy URLs for video/subtitle
// tracks. Used as <video src>/<track src> they bypass the fetch patch, so they
// must be pointed at the sidecar explicitly. Absolute URLs are left untouched.
/**
 * Remote anime posters are fetched through the sidecar: the webview's
 * `riftwatch://` origin makes some CDNs reject the request, which used to
 * leave cards showing raw alt text instead of artwork.
 */
export function posterUrl(url?: string | null): string {
  if (!url) return "";
  if (url.startsWith("/api/")) return backendMediaUrl(url);
  if (!/^https?:\/\//i.test(url)) return url;
  if (!/anilist\.co|kitsu\.app|anipixcdn\.co/i.test(url)) return url;
  return backendMediaUrl(`/api/proxy?url=${encodeURIComponent(url)}`);
}

export function backendMediaUrl(url: string): string {
  if (!url.startsWith("/api/")) return url;
  return `http://127.0.0.1:${cachedPort ?? FALLBACK_PORT}${url}`;
}

// XHR-based fetch for sidecar calls. Tauri overrides window.fetch for its IPC
// transport, which can hang on cross-origin http://127.0.0.1 requests; XHR
// bypasses that and reliably reaches the sidecar.
function nativeFetch(url: string, init?: RequestInit): Promise<Response> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    // Guard against a hung sidecar: never let a request sit forever.
    xhr.timeout = 15000;
    xhr.open((init?.method || "GET").toUpperCase(), url, true);
    if (init?.headers) {
      const h = init.headers as Record<string, string> | Array<[string, string]> | Headers;
      if (h instanceof Headers) {
        h.forEach((v, k) => xhr.setRequestHeader(k, v));
      } else if (Array.isArray(h)) {
        (h as Array<[string, string]>).forEach(([k, v]) => xhr.setRequestHeader(k, v));
      } else {
        Object.keys(h).forEach((k) => xhr.setRequestHeader(k, (h as Record<string, string>)[k]));
      }
    }
    xhr.responseType = "text";
    xhr.onload = () => {
      try {
        const headers = new Headers();
        xhr.getAllResponseHeaders().split("\\r\\n").forEach((line) => {
          const idx = line.indexOf(": ");
          if (idx > 0) {
            const name = line.slice(0, idx).trim();
            const value = line.slice(idx + 2).trim();
            if (name && value) {
              try { headers.set(name, value); } catch { /* skip invalid header */ }
            }
          }
        });
        resolve(new Response(xhr.responseText, { status: xhr.status, statusText: xhr.statusText, headers }));
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    };
    xhr.onerror = () => reject(new TypeError("Failed to fetch"));
    xhr.ontimeout = () => reject(new TypeError("Failed to fetch"));
    if (init?.signal) {
      if (init.signal.aborted) { xhr.abort(); reject(new DOMException("Aborted", "AbortError")); return; }
      init.signal.addEventListener("abort", () => { try { xhr.abort(); } catch { /* ignore */ } reject(new DOMException("Aborted", "AbortError")); }, { once: true });
    }
    xhr.send((init?.body as XMLHttpRequestBodyInit | null) ?? null);
  });
}

// Installed once at module load so every fetch("/api/...") call site keeps
// working unchanged. The window guard is for Next's static prerender pass.
export function installFetchPatch(): void {
  if (typeof window === "undefined") return;
  // Start discovery immediately so `backendUrl()` is ready for media srcs.
  void getBackendPort();
  const originalFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    let url: string;
    if (typeof input === "string") url = input;
    else if (input instanceof URL) url = input.href;
    else url = input.url;

    if (url.startsWith("/api/")) {
      const port = await getBackendPort();
      return nativeFetch(`http://127.0.0.1:${port}${url}`, init);
    }
    return originalFetch(input, init);
  };
}
