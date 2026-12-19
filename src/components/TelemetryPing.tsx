"use client";

// One anonymous launch event per app start. Kept in its own tiny component so
// the root layout can stay a server component.

import { useEffect, useRef } from "react";
import { track } from "@/lib/telemetry";

export default function TelemetryPing() {
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    track("app_open");
  }, []);
  return null;
}
