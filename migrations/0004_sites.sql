CREATE TABLE sites (id TEXT PRIMARY KEY, name TEXT NOT NULL, origins TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, widget TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE INDEX sessions_site ON sessions(site_id);
ALTER TABLE telegram_outbox ADD COLUMN new_chat INTEGER NOT NULL DEFAULT 0;
