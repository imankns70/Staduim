ALTER TABLE daily_contests ADD COLUMN category TEXT NOT NULL DEFAULT 'legacy'
  CHECK (category IN ('legacy', 'iran_football', 'europe_football'));
DROP INDEX uq_daily_contest_date;
CREATE UNIQUE INDEX uq_daily_contest_date_category ON daily_contests (contest_date, category);

ALTER TABLE final_submissions ADD COLUMN contest_date BIGINT;
UPDATE final_submissions s SET contest_date = c.contest_date FROM daily_contests c WHERE c.contest_id = s.contest_id;
CREATE UNIQUE INDEX uq_final_submission_user_day ON final_submissions (user_id, contest_date);

ALTER TABLE prediction_matches ADD COLUMN region TEXT CHECK (region IN ('iran_football', 'europe_football'));
ALTER TABLE prediction_matches ADD COLUMN fixture_key TEXT UNIQUE;
ALTER TABLE prediction_matches ADD COLUMN schedule_source TEXT;

CREATE TABLE channel_invite_links (
  user_id BIGINT NOT NULL REFERENCES users (user_id),
  channel_id BIGINT NOT NULL,
  url TEXT NOT NULL UNIQUE,
  PRIMARY KEY (user_id, channel_id)
);

CREATE TABLE channel_acquisitions (
  member_id BIGINT PRIMARY KEY,
  channel_id BIGINT NOT NULL,
  inviter_id BIGINT REFERENCES users (user_id),
  joined_at BIGINT NOT NULL,
  CHECK (inviter_id IS NULL OR inviter_id <> member_id)
);
CREATE INDEX idx_channel_acquisition_inviter ON channel_acquisitions (inviter_id);

DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stadium_app') THEN GRANT SELECT, INSERT ON channel_invite_links, channel_acquisitions TO stadium_app; END IF; END $$;
DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stadium_app') THEN GRANT INSERT ON prediction_matches, prediction_rounds TO stadium_app; END IF; END $$;
DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stadium_app') THEN GRANT USAGE ON SEQUENCE prediction_matches_match_id_seq, prediction_rounds_round_id_seq TO stadium_app; END IF; END $$;
