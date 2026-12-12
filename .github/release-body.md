## What's new in 1.1.20

### Changed
- **The tour is built on a battle-tested library**: the hand-drawn coach marks were replaced with [react-joyride](https://github.com/gilbarbara/react-joyride) (MIT, React 19 compatible). The spotlight, the tooltip and the arrowhead are now drawn by the library, so the arrow is properly proportioned and stops short of the highlight ring instead of stabbing into it. Keyboard navigation, screen-reader labels and a focus trap came with the swap.
- **Settings no longer has a Help & Tutorial section**: it was redundant next to the **?** button in the nav bar, which stays the way to replay the tour at any time.

### Fixed
- **The tour still appears exactly once**: it opens the first time you launch the app and never again on later updates. Replay it whenever you like from **?** in the nav bar.
- **Dub-only series no longer report "No sources found"**: some shows are indexed upstream with a dub server block but no sub block (Shin Chan, for example), so a sub request errored out even though episodes were playable. Sub now falls back to the dubbed streams, clearly labelled in the server list.
