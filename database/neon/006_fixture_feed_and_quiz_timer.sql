CREATE TABLE daily_quiz_attempts (
  user_id BIGINT NOT NULL REFERENCES users (user_id),
  contest_date BIGINT NOT NULL,
  contest_id BIGINT NOT NULL REFERENCES daily_contests (contest_id),
  started_at BIGINT NOT NULL,
  deadline_at BIGINT NOT NULL CHECK (deadline_at > started_at AND deadline_at <= contest_date + 86400000),
  answers_json TEXT NOT NULL DEFAULT '{}',
  finalized_at BIGINT,
  PRIMARY KEY (user_id, contest_date)
);

CREATE INDEX idx_daily_quiz_attempts_due ON daily_quiz_attempts (deadline_at) WHERE finalized_at IS NULL;

ALTER TABLE prediction_matches
  ALTER COLUMN scheduled_kickoff_at DROP NOT NULL,
  ADD COLUMN provider TEXT,
  ADD COLUMN provider_fixture_id BIGINT,
  ADD COLUMN competition TEXT,
  ADD COLUMN provider_status TEXT,
  ADD COLUMN fixture_state TEXT NOT NULL DEFAULT 'scheduled'
    CHECK (fixture_state IN ('scheduled', 'unconfirmed', 'postponed', 'canceled', 'in_play', 'finished', 'held')),
  ADD COLUMN has_started BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN provider_observed_at BIGINT,
  ADD COLUMN regulation_home_goals BIGINT,
  ADD COLUMN regulation_away_goals BIGINT,
  ADD CONSTRAINT uq_prediction_provider_fixture UNIQUE (provider, provider_fixture_id),
  ADD CONSTRAINT ck_prediction_provider_identity CHECK ((provider IS NULL) = (provider_fixture_id IS NULL)),
  ADD CONSTRAINT ck_manual_prediction_kickoff CHECK (provider IS NOT NULL OR scheduled_kickoff_at IS NOT NULL);

ALTER TABLE prediction_results ADD COLUMN imported_from TEXT;

DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stadium_app') THEN GRANT SELECT, INSERT, UPDATE ON daily_quiz_attempts TO stadium_app; END IF; END $$;
DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stadium_app') THEN GRANT UPDATE (home_team, away_team, scheduled_kickoff_at, competition, provider_status, fixture_state, has_started, provider_observed_at, regulation_home_goals, regulation_away_goals) ON prediction_matches TO stadium_app; END IF; END $$;
DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stadium_app') THEN GRANT UPDATE (scheduled_kickoff_at, deadline_at, week_start) ON prediction_rounds TO stadium_app; END IF; END $$;
