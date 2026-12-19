import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import Rail from "./Rail";
import { consumeRailClick } from "@/lib/railDrag";

describe("Rail drag", () => {
  it("opens a card on a stationary click", () => {
    const click = vi.fn();
    render(
      <Rail itemCount={1}>
        <button onClick={click}>Poster</button>
      </Rail>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Poster" }));
    expect(click).toHaveBeenCalledTimes(1);
  });

  it("does not open a card after a short horizontal drag", () => {
    const click = vi.fn();
    render(
      <Rail itemCount={1}>
        <button onClick={click}>Poster</button>
      </Rail>,
    );

    const button = screen.getByRole("button", { name: "Poster" });
    fireEvent.pointerDown(button, { button: 0, clientX: 100 });
    fireEvent.pointerMove(window, { clientX: 82 });
    fireEvent.pointerUp(window, { clientX: 82 });
    fireEvent.click(button);

    expect(click).not.toHaveBeenCalled();
  });

  it("publishes the drag flag that an earlier document interceptor can consume", () => {
    const click = vi.fn();
    render(
      <Rail itemCount={1}>
        <button onClick={click}>Poster</button>
      </Rail>,
    );

    const button = screen.getByRole("button", { name: "Poster" });
    fireEvent.pointerDown(button, { button: 0, clientX: 100 });
    fireEvent.pointerMove(window, { clientX: 60 });
    fireEvent.pointerUp(window, { clientX: 60 });

    // The document-level capture listener sees the flag before Rail does.
    expect(consumeRailClick(button)).toBe(true);
    // And it is one-shot: the next real click is not suppressed.
    expect(consumeRailClick(button)).toBe(false);
  });
});
