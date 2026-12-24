CREATE TABLE evening_channel_publications (
  tehran_day BIGINT PRIMARY KEY,
  round_id BIGINT NOT NULL REFERENCES prediction_rounds(round_id),
  status TEXT NOT NULL CHECK (status IN ('sending','pending','sent')),
  snapshot TEXT NOT NULL,
  retry_at BIGINT,
  sent_at BIGINT,
  telegram_message_id BIGINT
);
CREATE INDEX idx_favorite_supporters ON prediction_favorites(favorite_key, user_id);
DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stadium_app') THEN GRANT SELECT, INSERT, UPDATE ON evening_channel_publications TO stadium_app; END IF; END $$;
