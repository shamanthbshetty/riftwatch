## What's new in 1.2.2

### Fixed

- **Idle CPU spikes are gone**: the featured spotlight carousels used to rotate every 6 seconds even while you were in another app or had RiftWatch minimized, waking the renderer for a crossfade nobody saw. They now pause whenever the window is unfocused, hidden or minimized, and resume as soon as you come back.
