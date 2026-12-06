import { describe, expect, it } from "vitest";

import { pickAutoCaption, subtitleRank } from "./subtitles";

describe("subtitleRank", () => {
  it("ranks a plain English track first", () => {
    expect(subtitleRank({ label: "English", url: "a.vtt", srclang: "en" })).toBe(0);
  });

  it("accepts the three-letter 'eng' code used by older cached payloads", () => {
    expect(subtitleRank({ label: "English", url: "a.vtt", srclang: "eng" })).toBe(0);
  });

  it("accepts regional English codes", () => {
    expect(subtitleRank({ label: "English (US)", url: "a.vtt", srclang: "en-US" })).toBe(0);
  });

  it("recognises English by label when the code is missing", () => {
    expect(subtitleRank({ label: "English", url: "a.vtt" })).toBe(0);
  });

  it("ranks forced and SDH English below plain English", () => {
    expect(subtitleRank({ label: "English (Forced)", url: "a.vtt", srclang: "en" })).toBe(1);
    expect(subtitleRank({ label: "English SDH", url: "a.vtt", srclang: "en" })).toBe(1);
    expect(subtitleRank({ label: "English Dubtitle", url: "a.vtt", srclang: "en" })).toBe(1);
  });

  it("ranks a non-English track last", () => {
    expect(subtitleRank({ label: "Arabic", url: "a.vtt", srclang: "ar" })).toBe(2);
  });

  it("does not treat the unknown code as English", () => {
    expect(subtitleRank({ label: "Unknown", url: "a.vtt", srclang: "und" })).toBe(2);
  });
});

describe("pickAutoCaption", () => {
  it("returns -1 when there are no tracks", () => {
    expect(pickAutoCaption([])).toBe(-1);
  });

  it("prefers English over the provider's first track", () => {
    expect(
      pickAutoCaption([
        { label: "Arabic", url: "ar.vtt", srclang: "ar" },
        { label: "English", url: "en.vtt", srclang: "en" },
      ]),
    ).toBe(1);
  });

  it("prefers plain English over forced English", () => {
    expect(
      pickAutoCaption([
        { label: "English (Forced)", url: "f.vtt", srclang: "en" },
        { label: "English", url: "en.vtt", srclang: "en" },
      ]),
    ).toBe(1);
  });

  it("falls back to the first track when nothing is English", () => {
    expect(
      pickAutoCaption([
        { label: "Arabic", url: "ar.vtt", srclang: "ar" },
        { label: "Japanese", url: "ja.vtt", srclang: "ja" },
      ]),
    ).toBe(0);
  });
});
