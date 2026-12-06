// Anime notifications: the bell in the top bar and the unread badge.

import { cachedSnapshot, get, invalidate, set, type AppNotification } from "./store-core";

// ponytail: anime notifications
const TWO_WEEKS = 14 * 24 * 60 * 60 * 1000;

export function pruneNotifications(list: AppNotification[]): AppNotification[] {
  const now = Date.now();
  // Keep every UNREAD notification indefinitely (dropping them silently loses
  // alerts the user never saw); read ones expire after two weeks.
  return list.filter((n) => !n.read || now - n.timestamp < TWO_WEEKS);
}

function migrateNotifications(list: AppNotification[]): AppNotification[] {
  let out = list;
  if (!get<boolean>("notif-migrated-v5")) {
    set("notif-migrated-v5", true);
    out = [];
  }
  // One-shot cleanup of bogus "New: N dub" alerts produced when synthetic
  // episode lists were diffed against real provider counts.
  if (!get<boolean>("notif-migrated-v6")) {
    set("notif-migrated-v6", true);
    out = out.filter((n) => !/^New: \d+ (sub|dub)(, \d+ (sub|dub))?$/.test(n.body));
  }
  return out;
}

export function getNotifications(): AppNotification[] {
  const list = get<AppNotification[]>("notifications") ?? [];
  const migrated = migrateNotifications(list);
  const pruned = pruneNotifications(migrated);
  if (pruned.length < list.length) set("notifications", pruned);
  return pruned;
}

export function addNotification(n: Omit<AppNotification, "read" | "timestamp">) {
  const list = getNotifications();
  if (list.some((x) => x.id === n.id)) return;
  list.unshift({ ...n, read: false, timestamp: Date.now() });
  while (list.length > 14) {
    const lastRead = list.findLastIndex((x) => x.read);
    if (lastRead === -1) break;
    list.splice(lastRead, 1);
  }
  set("notifications", list);
  invalidate("notifications");
}

export function markAllRead() {
  set(
    "notifications",
    getNotifications().map((n) => ({ ...n, read: true })),
  );
  invalidate("notifications");
}

export function markNotificationRead(id: string) {
  set(
    "notifications",
    getNotifications().map((n) => (n.id === id ? { ...n, read: true } : n)),
  );
  invalidate("notifications");
}

export function removeNotification(id: string) {
  set(
    "notifications",
    getNotifications().filter((n) => n.id !== id),
  );
  invalidate("notifications");
}

export function unreadCount(): number {
  return getNotifications().filter((n) => !n.read).length;
}

export const getNotificationsSnapshot = (): AppNotification[] => cachedSnapshot("notifications", getNotifications);
