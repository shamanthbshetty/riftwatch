"use client";

// Shared drag suppression for poster rails.
//
// A drag ends with a click event that the browser dispatches to the card under
// the pointer. Rail's own capture listener sits on the scroll container, but
// TauriBootstrap's document-level capture listener runs earlier and would turn
// that click into a navigation before Rail can stop it. This module holds the
// "a drag just ended" state where both listeners can see it.

let suppressed: { until: number; root: HTMLElement } | null = null;

/** Mark clicks inside `root` as drag leftovers for a short window. */
export function suppressRailClick(root: HTMLElement, ms = 500): void {
  suppressed = { until: Date.now() + ms, root };
}

/**
 * Consume a drag-leftover click. Returns true (and clears the flag) when the
 * click belongs to a rail that was just dragged; any other click also clears
 * the stale flag so it cannot suppress a later, real click.
 */
export function consumeRailClick(target: EventTarget | null): boolean {
  if (!suppressed) return false;
  const flag = suppressed;
  suppressed = null;
  if (Date.now() >= flag.until) return false;
  const node = target instanceof Element ? target : null;
  return !!node && flag.root.contains(node);
}
