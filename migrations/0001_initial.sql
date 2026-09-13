PRAGMA foreign_keys = ON;
CREATE TABLE sessions (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL, site_id TEXT NOT NULL, origin TEXT NOT NULL, name TEXT NOT NULL, email TEXT NOT NULL DEFAULT '', page_url TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','pending','resolved')), created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE messages (id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE, role TEXT NOT NULL CHECK(role IN ('visitor','agent')), body TEXT NOT NULL, created_at INTEGER NOT NULL, client_id TEXT NOT NULL, UNIQUE(session_id,client_id));
CREATE INDEX messages_session ON messages(session_id,created_at);
CREATE INDEX sessions_updated ON sessions(updated_at DESC);
CREATE TABLE telegram_outbox (message_id TEXT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE, state TEXT NOT NULL DEFAULT 'pending', lease_until INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0);
CREATE TABLE telegram_routes (telegram_message_id INTEGER PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE);
CREATE TABLE telegram_updates (id INTEGER PRIMARY KEY, created_at INTEGER NOT NULL);
CREATE TABLE rate_limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires_at INTEGER NOT NULL);
