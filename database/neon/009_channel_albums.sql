ALTER TABLE daily_channel_publications
  ADD COLUMN snapshot TEXT,
  ADD COLUMN album_status TEXT NOT NULL DEFAULT 'pending' CHECK (album_status IN ('pending', 'sending', 'sent')),
  ADD COLUMN album_sent_at BIGINT;

DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stadium_app') THEN GRANT SELECT, INSERT, UPDATE ON daily_channel_publications TO stadium_app; END IF; END $$;
