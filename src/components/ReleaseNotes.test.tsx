import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import ReleaseNotes, { briefNotes, formatNotes } from "./ReleaseNotes";

describe("briefNotes", () => {
  it("uses the bold lead of the first bullet", () => {
    const body =
      "## What's new in 0.3.18\n\n### Fixed\n- **Seeking no longer lags**: a long explanation that goes on and on.\n- Another fix";
    expect(briefNotes(body)).toBe("Seeking no longer lags");
  });

  it("falls back to the first non-heading line", () => {
    expect(briefNotes("# Release\n\nA smaller update this time.\n\nMore text")).toBe("A smaller update this time");
  });

  it("caps long summaries", () => {
    const body = `- **${"A very long headline that should be shortened ".repeat(6)}**: detail`;
    expect(briefNotes(body, 40).length).toBeLessThanOrEqual(40);
    expect(briefNotes(body, 40)).toMatch(/…$/);
  });
});

describe("formatNotes", () => {
  it("removes heading markers", () => {
    expect(formatNotes("### Improvements\nA faster start")).toBe("Improvements\nA faster start");
  });

  it("removes bold and underline emphasis markers", () => {
    expect(formatNotes("**Fixed** crashes and __faster__ loading")).toBe("Fixed crashes and faster loading");
  });

  it("converts dash bullets to visible bullet characters", () => {
    expect(formatNotes("- Fixed playback\n- Added subtitles")).toBe("• Fixed playback\n• Added subtitles");
  });

  it("converts star bullets to visible bullet characters", () => {
    expect(formatNotes("* New library view")).toBe("• New library view");
  });

  it("normalizes CRLF line endings", () => {
    expect(formatNotes("### Changes\r\n- One\r\n- Two")).toBe("Changes\n• One\n• Two");
  });

  it("trims surrounding blank lines", () => {
    expect(formatNotes("\n\nRelease notes\n\n")).toBe("Release notes");
  });

  it("keeps inline code text intact", () => {
    expect(formatNotes("Run `npm test` before shipping")).toBe("Run `npm test` before shipping");
  });
});

describe("ReleaseNotes", () => {
  it("renders section headings at level three and above", () => {
    render(<ReleaseNotes body={"### Improvements\nA faster start"} />);
    expect(screen.getByText("Improvements")).toBeInTheDocument();
  });

  it("skips the release title and level-two summary headings", () => {
    render(<ReleaseNotes body={"# RiftWatch 0.3\n## Highlights\n### Improvements\nDetails"} />);
    expect(screen.queryByText("RiftWatch 0.3")).not.toBeInTheDocument();
    expect(screen.queryByText("Highlights")).not.toBeInTheDocument();
    expect(screen.getByText("Improvements")).toBeInTheDocument();
  });

  it("renders bullet items as list elements", () => {
    render(<ReleaseNotes body={"- Fixed playback\n- Added subtitles"} />);
    expect(screen.getByRole("list")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByText("Fixed playback")).toBeInTheDocument();
    expect(screen.getByText("Added subtitles")).toBeInTheDocument();
  });

  it("renders bold lead-ins as strong elements", () => {
    render(<ReleaseNotes body={"- **Fixed:** playback resumes correctly"} />);
    expect(screen.getByText("Fixed:").tagName).toBe("STRONG");
  });

  it("renders inline code as code elements", () => {
    render(<ReleaseNotes body={"Run `npm test` before shipping"} />);
    expect(screen.getByText("npm test").tagName).toBe("CODE");
  });

  it("does not leave raw markdown markers in the output", () => {
    const { container } = render(<ReleaseNotes body={"### Changes\n- **Fixed:** a `bug`"} />);
    expect(container.textContent).not.toContain("**");
    expect(container.textContent).not.toContain("#");
  });

  it("renders ordinary paragraphs", () => {
    render(<ReleaseNotes body={"This release improves offline playback."} />);
    expect(screen.getByText("This release improves offline playback.")).toBeInTheDocument();
  });

  it("keeps consecutive bullets in one list", () => {
    render(<ReleaseNotes body={"- First\n- Second\n- Third"} />);
    expect(screen.getAllByRole("list")).toHaveLength(1);
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
  });
});
