ALTER TABLE messages ADD COLUMN attachment_file_id TEXT;
ALTER TABLE messages ADD COLUMN attachment_name TEXT;
ALTER TABLE messages ADD COLUMN attachment_mime TEXT;
ALTER TABLE messages ADD COLUMN attachment_size INTEGER;
CREATE TABLE telegram_active_sessions (chat_id TEXT NOT NULL, agent_id TEXT NOT NULL, session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL, PRIMARY KEY(chat_id,agent_id));
CREATE INDEX telegram_active_expiry ON telegram_active_sessions(expires_at);
CREATE TABLE attachment_uploads (session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE, client_id TEXT NOT NULL, owner TEXT NOT NULL, expires_at INTEGER NOT NULL, PRIMARY KEY(session_id,client_id));
