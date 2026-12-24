CREATE TABLE channel_digest_settings (
  channel_id BIGINT PRIMARY KEY CHECK (channel_id < 0),
  revision BIGINT NOT NULL,
  target_minute INTEGER NOT NULL CHECK (target_minute BETWEEN 0 AND 59),
  options TEXT NOT NULL
);
CREATE INDEX quiz_daily_scores ON quiz_runs(contest_date, user_id, score) WHERE finished_at IS NOT NULL;
CREATE INDEX prediction_match_day ON prediction_matches(scheduled_kickoff_at);
CREATE INDEX prediction_round_entries ON predictions(round_id, user_id);

DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stadium_app') THEN GRANT SELECT, INSERT, UPDATE ON channel_digest_settings TO stadium_app; END IF; END $$;
