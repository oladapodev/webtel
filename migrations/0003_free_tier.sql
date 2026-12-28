ALTER TABLE sessions ADD COLUMN last_message TEXT NOT NULL DEFAULT '';
UPDATE sessions SET last_message=COALESCE((SELECT substr(COALESCE(NULLIF(body,''),'Attachment: '||attachment_name),1,200) FROM messages WHERE session_id=sessions.id ORDER BY created_at DESC,rowid DESC LIMIT 1),'');
DELETE FROM telegram_outbox WHERE state='sent';
CREATE INDEX telegram_routes_session ON telegram_routes(session_id);
