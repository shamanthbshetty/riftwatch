import type { Step } from "react-joyride";

export const TUTORIAL_STEPS: Step[] = [
  {
    target: "body",
    placement: "center",
    title: "Welcome to RiftWatch",
    content: "Free anime, movies and TV — no account, no sign-up. Here's a quick tour of what you can do.",
    skipBeacon: true,
  },
  {
    target: '[title="Search (Ctrl+K)"]',
    placement: "bottom",
    title: "Find something to watch",
    content: "Switch between Anime and Movies up top, or hit the search icon. Ctrl+K opens search from anywhere.",
    skipBeacon: true,
  },
  {
    // The EN/JP pill as a whole, not just the EN button inside it.
    target: () => document.querySelector('[title="English titles"]')?.parentElement ?? null,
    placement: "bottom",
    title: "Titles your way",
    content: "Prefer the original names? Tap JP. Switch back to EN any time — the choice sticks.",
    skipBeacon: true,
  },
  {
    target: 'a[href^="/watchlist"]',
    placement: "bottom",
    title: "Never lose your place",
    content: "Add shows to your Watchlist. Continue Watching picks up right where you left off, even after a restart.",
    skipBeacon: true,
  },
  {
    target: '[title="Settings"]',
    placement: "bottom",
    title: "Make it yours",
    content:
      "Themes, downloads, storage paths, the current version and updates all live in Settings. Your offline titles live in Library. Replay this tour from the ? button anytime.",
    skipBeacon: true,
  },
];
