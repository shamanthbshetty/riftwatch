CREATE TABLE IF NOT EXISTS telemetry_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event TEXT NOT NULL,
  ts INTEGER NOT NULL,
  props TEXT NOT NULL DEFAULT '{}',
  install_id TEXT,
  platform TEXT
);

CREATE TABLE IF NOT EXISTS telemetry_installs (
  install_id TEXT PRIMARY KEY,
  platform TEXT NOT NULL,
  first_seen INTEGER NOT NULL,
  last_seen INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS telemetry_events_event_idx ON telemetry_events(event);
CREATE INDEX IF NOT EXISTS telemetry_events_ts_idx ON telemetry_events(ts);
CREATE INDEX IF NOT EXISTS telemetry_events_install_idx ON telemetry_events(install_id);
CREATE INDEX IF NOT EXISTS telemetry_installs_platform_idx ON telemetry_installs(platform);
