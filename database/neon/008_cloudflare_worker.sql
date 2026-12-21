CREATE TABLE worker_job_leases (
  job TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  expires_at BIGINT NOT NULL,
  failures BIGINT NOT NULL DEFAULT 0,
  retry_at BIGINT NOT NULL DEFAULT 0
);

CREATE TABLE worker_telegram_updates (
  update_id BIGINT PRIMARY KEY,
  received_at BIGINT NOT NULL
);

CREATE TABLE worker_fixture_observations (
  match_id BIGINT PRIMARY KEY REFERENCES prediction_matches (match_id),
  home_id BIGINT NOT NULL,
  away_id BIGINT NOT NULL,
  competition_id BIGINT NOT NULL,
  home_goals BIGINT CHECK (home_goals >= 0),
  away_goals BIGINT CHECK (away_goals >= 0),
  candidate_since BIGINT NOT NULL,
  last_seen_at BIGINT NOT NULL,
  missing_since BIGINT,
  next_detail_at BIGINT NOT NULL DEFAULT 0,
  detail_checked_at BIGINT,
  detail_evidence TEXT,
  issue TEXT
);

CREATE INDEX worker_fixture_detail_due ON worker_fixture_observations (next_detail_at) WHERE missing_since IS NOT NULL;

CREATE TABLE worker_shadow_reviews (
  round_id BIGINT PRIMARY KEY REFERENCES prediction_rounds (round_id),
  disposition TEXT NOT NULL CHECK (disposition IN ('candidate', 'review', 'pending')),
  reason TEXT NOT NULL,
  home_goals BIGINT CHECK (home_goals >= 0),
  away_goals BIGINT CHECK (away_goals >= 0),
  observed_at BIGINT NOT NULL,
  evaluated_at BIGINT NOT NULL
);

CREATE TABLE worker_shadow_scores (
  round_id BIGINT NOT NULL REFERENCES worker_shadow_reviews (round_id),
  prediction_id BIGINT NOT NULL REFERENCES predictions (prediction_id),
  proposed_score BIGINT NOT NULL CHECK (proposed_score IN (0, 10, 30)),
  PRIMARY KEY (round_id, prediction_id)
);

ALTER TABLE daily_channel_publications ADD COLUMN telegram_message_id BIGINT, ADD COLUMN retry_at BIGINT;

DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stadium_app') THEN GRANT SELECT, INSERT, UPDATE ON daily_channel_publications, worker_job_leases, worker_fixture_observations, worker_shadow_reviews, worker_shadow_scores TO stadium_app; GRANT UPDATE (region) ON prediction_matches TO stadium_app; GRANT SELECT, INSERT ON worker_telegram_updates TO stadium_app; GRANT DELETE ON worker_telegram_updates, worker_shadow_scores TO stadium_app; END IF; END $$;
