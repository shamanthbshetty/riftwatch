CREATE TABLE IF NOT EXISTS telemetry_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event TEXT NOT NULL,
  ts INTEGER NOT NULL,
  props TEXT NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS telemetry_events_event_idx ON telemetry_events(event);
CREATE INDEX IF NOT EXISTS telemetry_events_ts_idx ON telemetry_events(ts);
