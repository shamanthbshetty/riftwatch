import { Compass, Languages, Bookmark, Subtitles, Settings2, Sparkles } from "lucide-react";
import type { LucideIcon } from "lucide-react";

export interface TutorialStep {
  /** Short label shown on the caption card. */
  title: string;
  /** One sentence of plain copy — what the user can do, not how it's built. */
  body: string;
  icon: LucideIcon;
  /** CSS selector for the element to spotlight. Null = centred card, no arrow. */
  target: string | null;
  /** Which side of the target the caption card should sit on. */
  place: "above" | "below" | "center";
}

export const TUTORIAL_STEPS: TutorialStep[] = [
  {
    title: "Welcome to RiftWatch",
    body: "Free anime, movies and TV — no account, no sign-up. Here's a quick tour of what you can do.",
    icon: Sparkles,
    target: null,
    place: "center",
  },
  {
    title: "Find something to watch",
    body: "Switch between Anime and Movies up top, or hit the search icon. Ctrl+K opens search from anywhere.",
    icon: Compass,
    target: '[title="Search (Ctrl+K)"]',
    place: "below",
  },
  {
    title: "Titles your way",
    body: "Prefer the original names? Tap JP. Switch back to EN any time — the choice sticks.",
    icon: Languages,
    target: '[title="English titles"]',
    place: "below",
  },
  {
    title: "Never lose your place",
    body: "Add shows to your Watchlist. Continue Watching picks up right where you left off, even after a restart.",
    icon: Bookmark,
    target: 'a[href^="/watchlist"]',
    place: "below",
  },
  {
    title: "The player is yours",
    body: "In the player you can switch subtitles, pick a quality, skip intros, and save episodes for offline viewing.",
    icon: Subtitles,
    target: null,
    place: "center",
  },
  {
    title: "Make it yours",
    body: "Themes, downloads, the current version and updates all live in Settings. Replay this tour there anytime.",
    icon: Settings2,
    target: '[title="Settings"]',
    place: "below",
  },
];
