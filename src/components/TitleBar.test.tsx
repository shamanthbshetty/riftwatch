import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const win = vi.hoisted(() => ({
  minimize: vi.fn().mockResolvedValue(undefined),
  toggleMaximize: vi.fn().mockResolvedValue(undefined),
  close: vi.fn().mockResolvedValue(undefined),
  isMaximized: vi.fn().mockResolvedValue(false),
  isFocused: vi.fn().mockResolvedValue(true),
  onResized: vi.fn().mockResolvedValue(() => {}),
  onFocusChanged: vi.fn().mockResolvedValue(() => {}),
}));
const routerBack = vi.fn();
let pathname = "/";

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => win,
}));
vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  useRouter: () => ({ back: routerBack }),
}));

import TitleBar, { isWindowsDesktop } from "./TitleBar";

const WINDOWS_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36";

function setWindowsTauri() {
  Object.defineProperty(navigator, "userAgent", { value: WINDOWS_UA, configurable: true });
  (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
}

describe("TitleBar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    pathname = "/";
    win.isMaximized.mockResolvedValue(false);
    win.isFocused.mockResolvedValue(true);
    win.onResized.mockResolvedValue(() => {});
    win.onFocusChanged.mockResolvedValue(() => {});
  });

  afterEach(() => {
    delete (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    delete document.documentElement.dataset.customTitlebar;
  });

  it("stays hidden outside the Windows desktop app", () => {
    Object.defineProperty(navigator, "userAgent", { value: "Mozilla/5.0 (Macintosh)", configurable: true });
    expect(isWindowsDesktop()).toBe(false);
    const { container } = render(<TitleBar />);
    expect(container).toBeEmptyDOMElement();
    expect(document.documentElement.dataset.customTitlebar).toBeUndefined();
  });

  it("renders a pinned draggable bar with working window controls on Windows", async () => {
    setWindowsTauri();
    expect(isWindowsDesktop()).toBe(true);
    render(<TitleBar />);

    const bar = screen.getByLabelText("Window title bar");
    expect(bar).toHaveAttribute("data-tauri-drag-region", "deep");
    expect(bar).toHaveClass("fixed");
    expect(document.documentElement.dataset.customTitlebar).toBe("true");

    fireEvent.click(screen.getByLabelText("Minimize"));
    expect(win.minimize).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByLabelText("Maximize"));
    expect(win.toggleMaximize).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByLabelText("Close"));
    expect(win.close).toHaveBeenCalledTimes(1);

    await waitFor(() => expect(win.onResized).toHaveBeenCalledTimes(1));
  });

  it("shows Restore instead of Maximize when the window is maximized", async () => {
    setWindowsTauri();
    win.isMaximized.mockResolvedValue(true);
    render(<TitleBar />);

    await waitFor(() => expect(screen.getByLabelText("Restore")).toBeInTheDocument());
    fireEvent.click(screen.getByLabelText("Restore"));
    expect(win.toggleMaximize).toHaveBeenCalledTimes(1);
  });

  it("shows the current section in the bar", () => {
    pathname = "/library";
    setWindowsTauri();
    render(<TitleBar />);
    expect(screen.getByText("Library")).toBeInTheDocument();
  });

  it("opens a right-click window menu with all actions", () => {
    setWindowsTauri();
    render(<TitleBar />);

    fireEvent.contextMenu(screen.getByLabelText("Window title bar"));
    const menu = screen.getByRole("menu", { name: "Window menu" });
    expect(menu).toBeInTheDocument();

    fireEvent.click(screen.getByRole("menuitem", { name: "Minimize" }));
    expect(win.minimize).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("menu", { name: "Window menu" })).not.toBeInTheDocument();
  });

  it("navigates back on the Back button", async () => {
    setWindowsTauri();
    render(<TitleBar />);
    fireEvent.click(screen.getByLabelText("Back"));
    expect(routerBack).toHaveBeenCalledTimes(1);
  });
});
