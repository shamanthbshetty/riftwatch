import { describe, expect, it } from "vitest";

import { fmtTime, fracFromEvent } from "./format";

describe("fmtTime", () => {
  it("formats zero", () => {
    expect(fmtTime(0)).toBe("0:00");
  });

  it("formats seconds without padding the minutes", () => {
    expect(fmtTime(9)).toBe("0:09");
    expect(fmtTime(65)).toBe("1:05");
  });

  it("pads the minutes once there is an hour", () => {
    expect(fmtTime(61 * 60)).toBe("1:01:00");
  });

  it("treats negative and non-finite values as zero", () => {
    expect(fmtTime(-5)).toBe("0:00");
    expect(fmtTime(Number.NaN)).toBe("0:00");
    expect(fmtTime(Number.POSITIVE_INFINITY)).toBe("0:00");
  });

  it("truncates fractional seconds", () => {
    expect(fmtTime(59.9)).toBe("0:59");
  });
});

describe("fracFromEvent", () => {
  function bar(left: number, width: number) {
    return {
      getBoundingClientRect: () => ({ left, width }) as DOMRect,
    } as HTMLElement;
  }

  it("maps the left edge to zero", () => {
    expect(fracFromEvent({ clientX: 100 }, bar(100, 200))).toBe(0);
  });

  it("maps the right edge to one", () => {
    expect(fracFromEvent({ clientX: 300 }, bar(100, 200))).toBe(1);
  });

  it("maps the middle to a half", () => {
    expect(fracFromEvent({ clientX: 200 }, bar(100, 200))).toBe(0.5);
  });

  it("clamps positions outside the bar", () => {
    expect(fracFromEvent({ clientX: 20 }, bar(100, 200))).toBe(0);
    expect(fracFromEvent({ clientX: 900 }, bar(100, 200))).toBe(1);
  });

  it("returns zero for a zero-width bar", () => {
    expect(fracFromEvent({ clientX: 150 }, bar(100, 0))).toBe(0);
  });
});
