"use client";

import { useCallback, useEffect, useState } from "react";
import { Joyride, EVENTS, type EventData, type ButtonType } from "react-joyride";
import { isTutorialSeen, markTutorialSeen, TUTORIAL_EVENT } from "@/lib/tutorial";
import { track } from "@/lib/telemetry";
import { TUTORIAL_STEPS } from "./tutorial-steps";

// The app's cinema-dark tokens, reused verbatim so the tour matches the rest
// of the UI rather than shipping a second visual language.
const options = {
  primaryColor: "#E11D48",
  backgroundColor: "#0D121C",
  textColor: "#F2F4F8",
  arrowColor: "#0D121C",
  overlayColor: "rgba(6, 8, 14, 0.88)",
  spotlightPadding: 8,
  spotlightRadius: 14,
  offset: 24,
  width: 340,
  zIndex: 9997,
  showProgress: true,
  // react-joyride v3 uses `buttons`; the old showSkipButton/hideCloseButton
  // flags are ignored. Replace the X with a real Skip button that ends the tour.
  buttons: ["back", "skip", "primary"] as ButtonType[],
  closeButtonAction: "skip" as const,
  disableOverlayClose: true,
  scrollDuration: 300,
};

const styles = {
  tooltip: {
    borderRadius: 16,
    border: "1px solid #1D2532",
    padding: 20,
    boxShadow: "0 24px 70px rgba(0,0,0,0.55)",
  },
  tooltipTitle: {
    fontFamily: "'Clash Display', 'Satoshi', system-ui, sans-serif",
    fontWeight: 700,
    fontSize: 20,
    lineHeight: 1.2,
    marginBottom: 8,
  },
  tooltipContent: {
    fontFamily: "'Satoshi', system-ui, sans-serif",
    fontSize: 14,
    lineHeight: 1.6,
    color: "#9AA5B8",
  },
  spotlight: {
    stroke: "#E11D48",
    strokeWidth: 2,
  },
  buttonPrimary: {
    borderRadius: 8,
    fontWeight: 600,
    fontSize: 12,
  },
  buttonBack: {
    color: "#9AA5B8",
    fontSize: 12,
  },
  buttonSkip: {
    color: "#C7D0E0",
    fontSize: 12,
    padding: "6px 12px",
    border: "1px solid #2A3444",
    borderRadius: 8,
    background: "transparent",
  },
};

export default function Tutorial() {
  const [run, setRun] = useState(false);

  useEffect(() => {
    // Deferred so the client snapshot matches SSR before opening on first run.
    const t = window.setTimeout(() => {
      if (!isTutorialSeen()) {
        // Mark on open: one appearance per install, never again on updates.
        markTutorialSeen();
        setRun(true);
      }
    }, 0);
    const onOpen = () => setRun(true);
    window.addEventListener(TUTORIAL_EVENT, onOpen);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener(TUTORIAL_EVENT, onOpen);
    };
  }, []);

  const onEvent = useCallback((data: EventData) => {
    if (data.type === EVENTS.TOUR_END || data.type === EVENTS.ERROR || data.type === EVENTS.TARGET_NOT_FOUND) {
      markTutorialSeen();
      if (data.type === EVENTS.TOUR_END) {
        track("tutorial_end", { steps: TUTORIAL_STEPS.length });
      }
      setRun(false);
    }
  }, []);

  return <Joyride steps={TUTORIAL_STEPS} run={run} continuous onEvent={onEvent} options={options} styles={styles} />;
}
