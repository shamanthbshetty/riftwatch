import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UpdateStatus } from "@/lib/updateStore";

const fake = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const state = {
    status: { kind: "idle" } as UpdateStatus,
    dismissed: false,
    checkForUpdate: vi.fn(),
    dismissUpdate: vi.fn(),
    requestInstall: vi.fn(),
    cancelInstall: vi.fn(),
    installUpdate: vi.fn(),
  };
  return { listeners, state };
});

const route = vi.hoisted(() => ({ current: "/" }));

vi.mock("next/navigation", () => ({ usePathname: () => route.current }));

vi.mock("@/lib/updateStore", () => ({
  isTauriApp: () => true,
  subscribeUpdate: (fn: () => void) => {
    fake.listeners.add(fn);
    return () => fake.listeners.delete(fn);
  },
  getUpdateSnapshot: () => fake.state.status,
  checkForUpdate: fake.state.checkForUpdate,
  dismissUpdate: fake.state.dismissUpdate,
  isUpdateDismissed: () => fake.state.dismissed,
  requestInstall: fake.state.requestInstall,
  cancelInstall: fake.state.cancelInstall,
  installUpdate: fake.state.installUpdate,
}));

import UpdatePopup from "./UpdatePopup";

/** Put an update on offer, the way `checkForUpdate` would. */
function offerUpdate() {
  fake.state.status = {
    kind: "available",
    info: { version: "0.3.18", currentVersion: "0.3.17", size: 24_117_248 },
    confirm: false,
  };
}

/** A `<video>` that reports itself as mid-playback. */
function playingVideo(): HTMLVideoElement {
  const video = document.createElement("video");
  Object.defineProperty(video, "paused", { get: () => false });
  Object.defineProperty(video, "currentTime", { get: () => 12 });
  document.body.appendChild(video);
  return video;
}

beforeEach(() => {
  route.current = "/";
  fake.state.status = { kind: "idle" };
  fake.state.dismissed = false;
  vi.clearAllMocks();
});

describe("UpdatePopup", () => {
  it("shows the card outright when nothing is being watched", () => {
    offerUpdate();
    render(<UpdatePopup />);

    expect(screen.getByTestId("update-card")).toBeInTheDocument();
    expect(screen.queryByTestId("update-bullet")).not.toBeInTheDocument();
  });

  it("stays out of the way on a watch page, offering only a corner icon", () => {
    route.current = "/watch/steins-gate-1";
    offerUpdate();
    render(<UpdatePopup />);

    expect(screen.getByTestId("update-bullet")).toBeInTheDocument();
    expect(screen.queryByTestId("update-card")).not.toBeInTheDocument();
  });

  it("stays out of the way while a video is actually playing", () => {
    const video = playingVideo();
    offerUpdate();
    render(<UpdatePopup />);

    expect(screen.getByTestId("update-bullet")).toBeInTheDocument();
    expect(screen.queryByTestId("update-card")).not.toBeInTheDocument();
    video.remove();
  });

  it("opens the card when the corner icon is clicked", () => {
    route.current = "/movies/550/watch";
    offerUpdate();
    render(<UpdatePopup />);

    fireEvent.click(screen.getByTestId("update-bullet"));

    expect(screen.getByTestId("update-card")).toBeInTheDocument();
    expect(screen.queryByTestId("update-bullet")).not.toBeInTheDocument();
  });

  it("folds the card back into the icon on Later while watching", () => {
    route.current = "/watch/abc";
    offerUpdate();
    render(<UpdatePopup />);

    fireEvent.click(screen.getByTestId("update-bullet"));
    fireEvent.click(screen.getByRole("button", { name: "Later" }));

    expect(screen.getByTestId("update-bullet")).toBeInTheDocument();
    expect(screen.queryByTestId("update-card")).not.toBeInTheDocument();
    // The offer survives — it is still reachable from the icon.
    expect(fake.state.dismissUpdate).not.toHaveBeenCalled();
  });

  it("dismisses the offer for the session when nothing is being watched", () => {
    offerUpdate();
    render(<UpdatePopup />);

    fireEvent.click(screen.getByRole("button", { name: "Later" }));

    expect(fake.state.dismissUpdate).toHaveBeenCalledTimes(1);
  });

  it("shows the update size before the one-click install", () => {
    offerUpdate();
    fake.state.status = {
      ...fake.state.status,
      info: { version: "0.3.18", currentVersion: "0.3.17", size: 24_117_248 },
    } as UpdateStatus;
    render(<UpdatePopup />);

    expect(screen.getByText("23.0 MB download")).toBeInTheDocument();
  });

  it("installs in one click from the card even while watching", () => {
    route.current = "/watch/abc";
    offerUpdate();
    render(<UpdatePopup />);

    fireEvent.click(screen.getByTestId("update-bullet"));
    fireEvent.click(screen.getByRole("button", { name: "Download & install" }));

    expect(fake.state.installUpdate).toHaveBeenCalledTimes(1);
  });
});
