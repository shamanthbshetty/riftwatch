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

export async function checkForUpdate() {
  if (state.kind === "checking" || state.kind === "installing") return;
  set({ kind: "checking" });
  try {
    const result = await invoke<UpdateInfo | null>("check_update");
    if (result) set({ kind: "available", info: result });
    else set({ kind: "none" });
  } catch (e) {
    set({ kind: "error", message: e instanceof Error ? e.message : String(e) });
  }
}

export async function installUpdate() {
  if (state.kind === "installing") return;
  set({ kind: "installing" });
  try {
    await invoke("install_update");
    // The installer relaunches the app; keep the installing state until then.
  } catch (e) {
    set({ kind: "error", message: e instanceof Error ? e.message : String(e) });
  }
}
