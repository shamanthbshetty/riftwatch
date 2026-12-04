"use client";

// Small external store shared by the startup popup and the Settings page.
import { invoke } from "@tauri-apps/api/core";

export interface UpdateInfo {
  version: string;
  currentVersion: string;
  notes?: string | null;
  date?: string | null;
}

export type UpdateStatus =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "available"; info: UpdateInfo }
  | { kind: "none" }
  | { kind: "installing" }
  | { kind: "error"; message: string };

let state: UpdateStatus = { kind: "idle" };
let dismissed = false;
const listeners = new Set<() => void>();

function set(next: UpdateStatus) {
  state = next;
  listeners.forEach((fn) => fn());
}

/**
 * True when we are running inside the Tauri desktop shell.
 *
 * The web build (GitHub Pages) has no updater — calling `invoke` there throws,
 * so every entry point checks this first.
 */
export function isTauriApp(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

const RELEASES_API =
  "https://api.github.com/repos/shamanthbshetty/riftwatch/releases/latest";

/**
 * Fetch the published changelog for a release.
 *
 * Older release feeds were published with an empty `notes` field, so the
 * updater had nothing to show in the prompt. Fall back to the GitHub release
 * body in that case. Returns null on any failure — the prompt then simply
 * shows the version without notes.
 */
async function fetchReleaseNotes(version: string): Promise<string | null> {
  try {
    const res = await fetch(RELEASES_API, {
      headers: { Accept: "application/vnd.github+json" },
    });
    if (!res.ok) return null;
    const data = await res.json();
    const body = typeof data?.body === "string" ? data.body : "";
    if (!body.trim()) return null;
    // Only use the body when it belongs to the release we are offering —
    // /releases/latest can move on between the check and the fetch.
    const tag = typeof data?.tag_name === "string" ? data.tag_name : "";
    if (tag && tag.replace(/^v/, "") !== version) return null;
    return body;
  } catch {
    return null;
  }
}

export function subscribeUpdate(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function getUpdateSnapshot(): UpdateStatus {
  return state;
}

export function dismissUpdate() {
  dismissed = true;
  set({ kind: "idle" });
}

export function isUpdateDismissed() {
  return dismissed;
}

/**
 * Ask GitHub whether a newer release exists.
 *
 * `manual` marks a check the user explicitly asked for (Settings). It clears
 * an earlier "Later", so the prompt can come back once the user goes looking
 * for it.
 */
export async function checkForUpdate(options?: { manual?: boolean }) {
  if (!isTauriApp()) return;
  if (state.kind === "checking" || state.kind === "installing") return;
  if (options?.manual) dismissed = false;
  set({ kind: "checking" });
  try {
    const result = await invoke<UpdateInfo | null>("check_update");
    if (result) {
      // The updater feed does not always carry the changelog.
      if (!result.notes) {
        const notes = await fetchReleaseNotes(result.version);
        if (notes) result.notes = notes;
      }
      set({ kind: "available", info: result });
    } else {
      set({ kind: "none" });
    }
  } catch (e) {
    set({ kind: "error", message: e instanceof Error ? e.message : String(e) });
  }
}

export async function installUpdate() {
  if (!isTauriApp()) return;
  if (state.kind === "installing") return;
  set({ kind: "installing" });
  try {
    await invoke("install_update");
    // The installer relaunches the app; keep the installing state until then.
  } catch (e) {
    set({ kind: "error", message: e instanceof Error ? e.message : String(e) });
  }
}
