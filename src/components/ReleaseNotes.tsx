"use client";

import { type ReactNode } from "react";

/**
 * Renders the release changelog.
 *
 * The changelog only uses headings, bullet lists, bold and inline code, so a
 * tiny renderer is enough — and it keeps a general-purpose markdown library
 * (and the sanitising that comes with it) out of the app. Everything is built
 * from React elements, so no HTML is ever injected.
 */

type Block =
  | { kind: "heading"; level: number; text: string }
  | { kind: "list"; items: string[] }
  | { kind: "paragraph"; text: string };

function parseBlocks(body: string): Block[] {
  const blocks: Block[] = [];
  let list: string[] | null = null;

  const flush = () => {
    if (list && list.length) blocks.push({ kind: "list", items: list });
    list = null;
  };

  for (const raw of body.replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.trimEnd();
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line);

    if (bullet) {
      if (!list) list = [];
      list.push(bullet[1]);
      continue;
    }

    flush();

    if (heading) {
      blocks.push({ kind: "heading", level: heading[1].length, text: heading[2].trim() });
    } else if (line.trim().length > 0) {
      blocks.push({ kind: "paragraph", text: line.trim() });
    }
  }

  flush();
  return blocks;
}

/** Inline **bold** and `code`. */
function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /\*\*([^*]+)\*\*|`([^`]+)`/g;
  let cursor = 0;
  let match: RegExpExecArray | null;
  let i = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > cursor) nodes.push(text.slice(cursor, match.index));
    const key = `${keyPrefix}-i${i++}`;
    if (match[1] !== undefined) {
      nodes.push(
        <strong key={key} className="font-semibold text-foreground">
          {match[1]}
        </strong>,
      );
    } else {
      nodes.push(
        <code key={key} className="rounded bg-surface-hover px-1 py-0.5 text-[0.68rem] text-accent">
          {match[2]}
        </code>,
      );
    }
    cursor = match.index + match[0].length;
  }

  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
}

/**
 * A one-line summary of a release, for compact surfaces like the "What's New"
 * panel. Prefers the bold lead of the first bullet (release notes are written
 * as `- **Headline**: detail`), falling back to the first sentence of the first
 * non-heading line. Never dumps the whole GitHub body.
 */
export function briefNotes(notes: string, max = 160): string {
  const lines = notes.replace(/\r\n/g, "\n").split("\n");
  const bullet = lines.find((l) => /^\s*[-*]\s+/.test(l));
  const raw = (bullet ? bullet.replace(/^\s*[-*]\s+/, "") : lines.find((l) => l.trim() && !/^#{1,6}\s/.test(l)) || "")
    .replace(/`([^`]+)`/g, "$1")
    .trim();
  const bold = /^\*\*([^*]+)\*\*/.exec(raw);
  let text = (bold ? bold[1] : raw.split(/[.:]/)[0]).trim();
  if (text.length > max) text = `${text.slice(0, max - 1).trimEnd()}…`;
  return text;
}

/**
 * Turn the release body's markdown into plain lines that can be shown without
 * a markdown renderer: strip headings/emphasis, keep bullet order.
 */
export function formatNotes(notes: string): string {
  return notes
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) =>
      line
        .replace(/^\s*#{1,6}\s*/, "")
        .replace(/\*\*/g, "")
        .replace(/__/g, "")
        .replace(/^\s*[-*]\s+/, "• ")
        .trimEnd(),
    )
    .filter((line, i, all) => line.length > 0 || (i > 0 && all[i - 1].length > 0))
    .join("\n")
    .trim();
}

export default function ReleaseNotes({ body, className = "" }: { body: string; className?: string }) {
  const blocks = parseBlocks(body);

  return (
    <div className={`space-y-2 ${className}`}>
      {blocks.map((block, i) => {
        const key = `b${i}`;
        if (block.kind === "heading") {
          // The panel already shows the version and date, so the top-level
          // title is skipped and only the section headings are rendered.
          if (block.level <= 2) return null;
          return (
            <p key={key} className="pt-1 text-[0.68rem] font-semibold uppercase tracking-wider text-accent">
              {renderInline(block.text, key)}
            </p>
          );
        }
        if (block.kind === "list") {
          return (
            <ul key={key} className="space-y-1.5">
              {block.items.map((item, j) => (
                <li key={`${key}-${j}`} className="flex gap-2 text-xs leading-relaxed text-text-secondary">
                  <span aria-hidden className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-accent" />
                  <span>{renderInline(item, `${key}-${j}`)}</span>
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p key={key} className="text-xs leading-relaxed text-text-secondary">
            {renderInline(block.text, key)}
          </p>
        );
      })}
    </div>
  );
}
