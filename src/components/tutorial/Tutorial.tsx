"use client";

import { useCallback, useEffect, useState } from "react";
import { isTutorialDone, markTutorialDone, TUTORIAL_EVENT } from "@/lib/tutorial";
import SpotlightCoach, { type SpotlightRect } from "./SpotlightCoach";
import { TUTORIAL_STEPS } from "./tutorial-steps";

export default function Tutorial() {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<SpotlightRect | null>(null);

  const finish = useCallback(() => {
    markTutorialDone();
    setOpen(false);
    setIndex(0);
  }, []);

  const next = useCallback(() => {
    setIndex((i) => (i + 1 < TUTORIAL_STEPS.length ? i + 1 : i));
  }, []);
  const prev = useCallback(() => setIndex((i) => Math.max(0, i - 1)), []);

  useEffect(() => {
    // Deferred so the client snapshot matches SSR before opening on first run.
    const t = window.setTimeout(() => {
      if (!isTutorialDone()) {
        setIndex(0);
        setOpen(true);
      }
    }, 0);
    const onOpen = () => {
      setIndex(0);
      setOpen(true);
    };
    window.addEventListener(TUTORIAL_EVENT, onOpen);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener(TUTORIAL_EVENT, onOpen);
    };
  }, []);

  // Measure the target for the current step, and keep it in sync if the window
  // resizes or the layout settles after fonts/images load.
  useEffect(() => {
    if (!open) return;
    const selector = TUTORIAL_STEPS[index]?.target;
    if (!selector) {
      const raf = requestAnimationFrame(() => setRect(null));
      return () => cancelAnimationFrame(raf);
    }

    let raf = 0;
    const measure = () => {
      const el = document.querySelector(selector);
      if (!el) {
        setRect(null);
        return;
      }
      const r = el.getBoundingClientRect();
      // Skip hidden/zero-size targets so the spotlight never collapses to a dot.
      if (r.width < 1 || r.height < 1) {
        setRect(null);
        return;
      }
      setRect({ x: r.x, y: r.y, width: r.width, height: r.height });
    };

    const schedule = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(measure);
    };
    schedule();
    const t = window.setTimeout(schedule, 120); // layout settle
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(t);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
    };
  }, [open, index]);

  if (!open) return null;

  return (
    <SpotlightCoach
      rect={rect}
      step={TUTORIAL_STEPS[index]}
      index={index}
      total={TUTORIAL_STEPS.length}
      onNext={next}
      onPrev={prev}
      onFinish={finish}
    />
  );
}
