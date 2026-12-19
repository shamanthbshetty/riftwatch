"use client";

// Small external store shared by the startup prompt and the Settings page.
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export interface UpdateInfo {
  version: string;
  currentVersion: string;
  notes?: string | null;
  date?: string | null;
  /** Installer byte size from the updater feed, when published. */
  size?: number | null;
}

/** Progress of the installer download, emitted by the Rust side. */
export interface UpdateProgress {
  downloaded: number;
  total: number | null;
}

export type UpdateStatus =
  | { kind: "idle" }
  | { kind: "checking" }
  /** An update is on offer. `confirm` is true once the user asked to install. */
  | { kind: "available"; info: UpdateInfo; confirm: boolean }
  | { kind: "none" }
  | { kind: "installing"; downloaded: number; total: number | null }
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

const RELEASES_API = "/api/releases/latest";

/** Keep raw HTTP errors out of the UI — they leak URLs and look alarming. */
function friendlyError(raw: string): string {
  if (/latest\.json|fetch|request|network|dns|timed?\s?out|unreachable|update server/i.test(raw)) {
    return "Couldn't reach the update server. Check your connection and try again.";
  }
  return raw;
}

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
  return () => {
    listeners.delete(fn);
  };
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
      set({ kind: "available", info: result, confirm: false });
    } else {
      set({ kind: "none" });
    }
  } catch (e) {
    const raw = e instanceof Error ? e.message : String(e);
    if (!options?.manual) {
      // A quiet startup check must never throw a red error card at the user:
      // there may simply be no release published yet, or the machine is
      // offline. Only an explicit "Check now" reports failures.
      set({ kind: "none" });
      return;
    }
    set({ kind: "error", message: friendlyError(raw) });
  }
}

/**
 * Move the prompt into its "are you sure?" state.
 *
 * Installing an update replaces the running application, so it never happens
 * on a single click — the user confirms a second time. Settings calls this so
 * it shares one confirmation UI with the startup prompt.
 */
export function requestInstall() {
  if (state.kind !== "available") return;
  dismissed = false;
  set({ ...state, confirm: true });
}

/** Back out of the confirmation without installing. */
export function cancelInstall() {
  if (state.kind !== "available") return;
  set({ ...state, confirm: false });
}

/**
 * Download and install the update that was offered.
 *
 * The Rust side reports download progress on the `update-progress` event, so
 * the prompt can show a real bar instead of an indefinite spinner.
 */
export async function installUpdate() {
  if (!isTauriApp()) return;
  if (state.kind === "installing") return;
  // A playing video is paused synchronously, which makes VideoPlayer flush the
  // latest resume position before the app is replaced by the installer.
  if (typeof document !== "undefined") {
    document.querySelectorAll("video").forEach((video) => video.pause());
  }
  set({ kind: "installing", downloaded: 0, total: null });
  let unlisten: UnlistenFn | undefined;
  try {
    unlisten = await listen<UpdateProgress>("update-progress", (event) => {
      set({
        kind: "installing",
        downloaded: event.payload.downloaded,
        total: event.payload.total,
      });
    });
    await invoke("install_update");
    // The installer relaunches the app; keep the installing state until then.
  } catch (e) {
    const raw = e instanceof Error ? e.message : String(e);
    set({ kind: "error", message: friendlyError(raw) });
  } finally {
    unlisten?.();
  }
}
