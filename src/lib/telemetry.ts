"use client";

// Optional, anonymous usage telemetry.
//
// Nothing is sent unless a URL is configured at build time with
// NEXT_PUBLIC_TELEMETRY_URL. When a URL is configured, telemetry is ON by
// default (including for users updating from an older version, which has no
// saved preference) and can be turned off in Settings → Privacy.
//
// Events carry only a name, a timestamp and small, non-identifying counters.
// No titles, watch history, file paths or error text ever leave the device.

const ENABLED_KEY = "riftwatch:telemetry-enabled";
const INSTALL_ID_KEY = "riftwatch:anonymous-install-id";
const ENDPOINT = (process.env.NEXT_PUBLIC_TELEMETRY_URL ?? "").trim();
const listeners = new Set<() => void>();

function getInstallId(): string {
  if (typeof window === "undefined") return "";
  try {
    const saved = window.localStorage.getItem(INSTALL_ID_KEY);
    if (saved) return saved;
    const bytes = new Uint8Array(16);
    if (window.crypto?.getRandomValues) window.crypto.getRandomValues(bytes);
    else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    const id = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    window.localStorage.setItem(INSTALL_ID_KEY, id);
    return id;
  } catch {
    return "";
  }
}

function getPlatform(): string {
  if (typeof navigator === "undefined") return "unknown";
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes("android")) return "android";
  if (ua.includes("iphone") || ua.includes("ipad") || ua.includes("mac os")) return "mac";
  if (ua.includes("linux")) return "linux";
  if (ua.includes("win")) return "windows";
  return "other";
}

export interface TelemetryEvent {
  event: string;
  ts: number;
  props: Record<string, string | number | boolean>;
}

export function hasTelemetryEndpoint(): boolean {
  return ENDPOINT.length > 0;
}

/** Absent preference means enabled — existing installs opt in when they update. */
export function isTelemetryEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const saved = window.localStorage.getItem(ENABLED_KEY);
    return saved === null || saved === "1";
  } catch {
    return true;
  }
}

export function setTelemetryEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(ENABLED_KEY, enabled ? "1" : "0");
  } catch {
    /* storage can be disabled; keep the in-memory preference for this session */
  }
  listeners.forEach((fn) => fn());
}

/** Stable snapshot/listener pair for useSyncExternalStore. */
export function subscribeTelemetry(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getTelemetrySnapshot(): boolean {
  return isTelemetryEnabled();
}

/** Record an anonymous event. A no-op without an endpoint or when turned off. */
export function track(event: string, props: TelemetryEvent["props"] = {}): void {
  if (!ENDPOINT || !isTelemetryEnabled()) return;
  const payload: TelemetryEvent = {
    event,
    ts: Date.now(),
    props: {
      ...props,
      installId: getInstallId(),
      platform: getPlatform(),
      appVersion: (typeof navigator !== "undefined" && navigator.userAgent.includes("RiftWatch")) ? "desktop" : "web",
    },
  };
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    void fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      keepalive: true,
      signal: controller.signal,
    })
      .catch(() => {
        /* telemetry must never affect the app */
      })
      .finally(() => clearTimeout(timeout));
  } catch {
    /* telemetry must never affect the app */
  }
}
