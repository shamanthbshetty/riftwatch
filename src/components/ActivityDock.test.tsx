import { act, render, screen } from "@testing-library/react";
import { fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ActivityDock from "@/components/ActivityDock";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn(), back: vi.fn() }),
}));

function progressEvent(status: string, downloaded = 50, id = "anime:dark:0:1:sub", title = "Dark") {
  return new CustomEvent("riftwatch-download-progress", {
    detail: {
      id,
      kind: "anime",
      titleId: id,
      title,
      poster: null,
      season: null,
      episode: 1,
      label: "EP01",
      downloaded,
      total: 100,
      status,
    },
  });
}

describe("ActivityDock", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    push.mockReset();
  });

  afterEach(() => {
    // The progress store is a module singleton; finish every id so the next
    // test starts with an empty dock.
    for (const id of ["anime:dark:0:1:sub", "anime:other:0:2:sub"]) {
      window.dispatchEvent(progressEvent("complete", 100, id));
    }
    vi.advanceTimersByTime(2000);
    vi.useRealTimers();
  });

  it("stays out of the way while nothing is downloading", () => {
    render(<ActivityDock />);
    expect(screen.queryByLabelText(/Downloads in progress/)).not.toBeInTheDocument();
  });

  it("shows the percentage in the ring while a download runs", async () => {
    render(<ActivityDock />);
    await act(async () => {
      window.dispatchEvent(progressEvent("downloading", 20));
    });

    const dock = screen.getByLabelText("Downloads in progress: 1");
    expect(dock).toBeInTheDocument();
    expect(dock.textContent).toContain("20%");
    // No native tooltip or hover text lingers on the button itself.
    expect(dock.getAttribute("title")).toBeNull();
  });

  it("opens the list with a bar on click, and goes to the Library on double click", async () => {
    render(<ActivityDock />);
    await act(async () => {
      window.dispatchEvent(progressEvent("downloading", 20));
      window.dispatchEvent(progressEvent("downloading", 40, "anime:other:0:2:sub", "Other"));
    });

    const dock = screen.getByLabelText("Downloads in progress: 2");

    // Closed until clicked.
    expect(screen.queryByText("Downloading")).not.toBeInTheDocument();
    fireEvent.click(dock);
    expect(screen.getByText("Downloading")).toBeInTheDocument();
    expect(screen.getByText("Dark")).toBeInTheDocument();
    expect(screen.getByText("Other")).toBeInTheDocument();
    // One filled bar per active download.
    expect(document.querySelectorAll(".bg-accent").length).toBeGreaterThanOrEqual(2);

    fireEvent.doubleClick(dock);
    expect(push).toHaveBeenCalledWith("/library");
  });

  it("leaves once the download is finished", async () => {
    render(<ActivityDock />);
    await act(async () => {
      window.dispatchEvent(progressEvent("downloading"));
    });
    expect(screen.getByLabelText("Downloads in progress: 1")).toBeInTheDocument();

    await act(async () => {
      window.dispatchEvent(progressEvent("complete"));
      vi.advanceTimersByTime(2000);
    });

    expect(screen.queryByLabelText(/Downloads in progress/)).not.toBeInTheDocument();
  });
});
