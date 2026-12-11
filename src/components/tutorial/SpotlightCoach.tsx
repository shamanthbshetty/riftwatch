"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { TutorialStep } from "./tutorial-steps";

export interface SpotlightRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SpotlightCoachProps {
  rect: SpotlightRect | null;
  step: TutorialStep;
  index: number;
  total: number;
  onNext: () => void;
  onPrev: () => void;
  onFinish: () => void;
}

const CARD_W = 340;
const CARD_H_EST = 210;
const PAD = 10;
const GAP = 76;
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/**
 * A single coach-mark step: dims the page, cuts a rounded spotlight around the
 * target, draws a curved arrow from a floating caption card, and handles
 * keyboard navigation. All geometry is measured from the live DOM rect, so it
 * survives layout changes instead of hardcoding positions.
 */
export default function SpotlightCoach({ rect, step, index, total, onNext, onPrev, onFinish }: SpotlightCoachProps) {
  const [viewport, setViewport] = useState({ w: 0, h: 0 });
  const [reduced, setReduced] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const lastIndex = index === total - 1;
  const Icon = step.icon;

  useLayoutEffect(() => {
    const measure = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    measure();
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const motion = () => setReduced(mq.matches);
    motion();
    window.addEventListener("resize", measure);
    mq.addEventListener("change", motion);
    return () => {
      window.removeEventListener("resize", measure);
      mq.removeEventListener("change", motion);
    };
  }, []);

  useEffect(() => {
    primaryRef.current?.focus({ preventScroll: true });
  }, [index]);

  // Where the caption card sits, and where the arrow attaches on each end.
  const spot = rect
    ? { x: rect.x - PAD, y: rect.y - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2 }
    : null;

  let cardX = (viewport.w - CARD_W) / 2;
  let cardY = (viewport.h - CARD_H_EST) / 2;
  let arrow: { d: string; ex: number; ey: number } | null = null;

  if (spot && viewport.w) {
    const targetCx = spot.x + spot.width / 2;
    // Shift the card away from screen centre so the arrow arrives diagonally
    // and sweeps instead of dropping straight down (which reads as a stub).
    const sideShift = step.place === "below" ? (targetCx > viewport.w / 2 ? -110 : 110) : 0;
    cardX = clamp(targetCx - CARD_W / 2 + sideShift, 20, Math.max(20, viewport.w - CARD_W - 20));

    const wantsBelow = step.place !== "above";
    const belowY = spot.y + spot.height + GAP;
    const aboveY = spot.y - CARD_H_EST - GAP;
    const canGoBelow = belowY + CARD_H_EST < viewport.h - 20;
    const canGoAbove = aboveY > 20;
    const isBelow = wantsBelow ? canGoBelow || !canGoAbove : !canGoAbove && canGoBelow;

    cardY = isBelow ? belowY : canGoAbove ? aboveY : 20;

    const sx = cardX + CARD_W / 2;
    const sy = isBelow ? cardY : cardY + CARD_H_EST;
    const ex = targetCx;
    const ey = isBelow ? spot.y + spot.height : spot.y;

    // Quadratic arc: control point pushed perpendicular to the straight line,
    // so the arrow bows into a graceful sweep. The bow is generous — a short
    // connector with a tiny bow reads as a stub, not an arrow.
    const dx = ex - sx;
    const dy = ey - sy;
    const len = Math.hypot(dx, dy) || 1;
    const bow = clamp(len * 0.5, 60, 140) * (index % 2 === 0 ? 1 : -1);
    const cpx = (sx + ex) / 2 + (-dy / len) * bow;
    const cpy = (sy + ey) / 2 + (dx / len) * bow;
    arrow = { d: `M ${sx} ${sy} Q ${cpx} ${cpy} ${ex} ${ey}`, ex, ey };
  }

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "ArrowRight") {
        e.preventDefault();
        onNext();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        onPrev();
      } else if (e.key === "Escape") {
        e.preventDefault();
        onFinish();
      } else if (e.key === "Tab") {
        // Keep focus inside the card — a modal that leaks focus to the dimmed
        // page behind it is confusing for keyboard users.
        const focusable = cardRef.current?.querySelectorAll<HTMLElement>("button");
        if (!focusable?.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    },
    [onNext, onPrev, onFinish],
  );

  const motion = reduced ? "none" : undefined;
  const ease = "cubic-bezier(0.22, 1, 0.36, 1)";

  return (
    <div
      className="fixed inset-0 z-[9997] touch-none"
      onKeyDown={onKeyDown}
      role="dialog"
      aria-modal="true"
      aria-label="RiftWatch quick tour"
    >
      {/* Click blocker — transparent, sits under the visuals. */}
      <div className="absolute inset-0" aria-hidden />

      {/* Dim layer with the rounded cutout. The ring is listed before the
          dim so it paints on top (box-shadows render first-to-last). */}
      <div
        aria-hidden
        className="pointer-events-none absolute rounded-[14px]"
        style={{
          left: spot ? spot.x : 0,
          top: spot ? spot.y : 0,
          width: spot ? spot.width : viewport.w,
          height: spot ? spot.height : viewport.h,
          boxShadow: spot
            ? "0 0 0 2px rgba(225,29,72,0.9), 0 0 26px 6px rgba(225,29,72,0.35), 0 0 0 9999px rgba(6,8,14,0.88)"
            : "0 0 0 9999px rgba(6,8,14,0.88)",
          transition: motion
            ? "none"
            : "left 520ms cubic-bezier(.22,1,.36,1), top 520ms cubic-bezier(.22,1,.36,1), width 520ms cubic-bezier(.22,1,.36,1), height 520ms cubic-bezier(.22,1,.36,1)",
        }}
      />

      {/* Curved arrow. key=index remounts the path so its draw animation
          replays on every step change. */}
      {arrow && (
        <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
          <defs>
            <marker id="rw-tour-arrow" markerWidth="9" markerHeight="9" refX="6" refY="4.5" orient="auto">
              <path d="M0 0 L9 4.5 L0 9 z" fill="#E11D48" />
            </marker>
          </defs>
          <path
            key={index}
            d={arrow.d}
            fill="none"
            stroke="#E11D48"
            strokeWidth="2.5"
            strokeLinecap="round"
            markerEnd="url(#rw-tour-arrow)"
            pathLength={1}
            strokeDasharray="1"
            style={{
              strokeDashoffset: 0,
              animation: reduced ? "none" : `rw-tour-draw 620ms ${ease} both`,
            }}
          />
        </svg>
      )}

      {/* Caption card */}
      <div
        ref={cardRef}
        className="absolute rounded-2xl border border-border bg-surface p-5 shadow-[0_24px_70px_rgba(0,0,0,0.55)]"
        style={{
          left: cardX,
          top: cardY,
          width: CARD_W,
          transition: motion ? "none" : `left 520ms ${ease}, top 520ms ${ease}`,
        }}
      >
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent">
            <Icon className="h-[18px] w-[18px]" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="text-[0.68rem] font-semibold tabular-nums text-text-secondary">
              {index + 1} of {total}
            </p>
            <h2 className="font-display text-xl font-bold leading-tight text-foreground">{step.title}</h2>
          </div>
        </div>
        <p className="mt-3 text-sm leading-relaxed text-text-secondary">{step.body}</p>

        <div className="mt-5 flex items-center justify-between gap-3 border-t border-border pt-4">
          <div className="flex items-center gap-1.5" aria-hidden>
            {Array.from({ length: total }, (_, i) => (
              <span
                key={i}
                className={`h-1.5 rounded-full transition-all duration-300 ${
                  i === index ? "w-5 bg-accent" : "w-1.5 bg-border"
                }`}
              />
            ))}
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onFinish}
              className="rounded-lg px-2.5 py-1.5 text-xs text-text-secondary transition-colors hover:text-foreground"
            >
              Skip
            </button>
            {index > 0 && (
              <button
                type="button"
                onClick={onPrev}
                className="rounded-lg px-2.5 py-1.5 text-xs text-text-secondary transition-colors hover:text-foreground"
              >
                Back
              </button>
            )}
            <button
              ref={primaryRef}
              type="button"
              onClick={lastIndex ? onFinish : onNext}
              className="rounded-lg bg-accent px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-accent-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            >
              {lastIndex ? "Done" : "Next"}
            </button>
          </div>
        </div>
      </div>

      <style jsx global>{`
        @keyframes rw-tour-draw {
          from {
            stroke-dashoffset: 1;
            opacity: 0.4;
          }
          to {
            stroke-dashoffset: 0;
            opacity: 1;
          }
        }
      `}</style>
    </div>
  );
}
