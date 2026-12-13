CREATE TABLE prediction_results (
  round_id BIGINT NOT NULL REFERENCES prediction_rounds (round_id),
  revision BIGINT NOT NULL CHECK (revision > 0),
  outcome TEXT NOT NULL CHECK (outcome IN ('confirmed', 'voided')),
  home_goals BIGINT CHECK (home_goals >= 0),
  away_goals BIGINT CHECK (away_goals >= 0),
  actual_kickoff_at BIGINT,
  source_url TEXT,
  reason TEXT,
  recorded_at BIGINT NOT NULL,
  counts_for_week BIGINT NOT NULL CHECK (counts_for_week IN (0, 1)),
  PRIMARY KEY (round_id, revision),
  CHECK (outcome <> 'confirmed' OR (home_goals IS NOT NULL AND away_goals IS NOT NULL AND source_url IS NOT NULL)),
  CHECK (outcome <> 'voided' OR (reason IS NOT NULL AND counts_for_week = 0))
);

DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stadium_app') THEN GRANT SELECT, INSERT ON prediction_results TO stadium_app; END IF; END $$;
