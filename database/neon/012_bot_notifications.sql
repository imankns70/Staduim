CREATE TABLE worker_bot_chats (
  user_id BIGINT PRIMARY KEY REFERENCES users(user_id),
  active_since BIGINT,
  remind_since BIGINT,
  last_update BIGINT NOT NULL,
  last_at BIGINT NOT NULL
);
CREATE TABLE worker_bot_deliveries (
  delivery_key TEXT PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES worker_bot_chats(user_id),
  claimed_at BIGINT NOT NULL,
  retry_at BIGINT,
  status TEXT NOT NULL CHECK (status IN ('sending','sent','retry','failed'))
);
CREATE INDEX worker_bot_chats_remind ON worker_bot_chats(remind_since) WHERE remind_since IS NOT NULL;
CREATE INDEX worker_bot_invite_events ON score_ledger(effective_at, user_id) WHERE source='invite';
DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stadium_app') THEN GRANT SELECT, INSERT, UPDATE ON worker_bot_chats, worker_bot_deliveries TO stadium_app; END IF; END $$;
