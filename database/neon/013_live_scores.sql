ALTER TABLE prediction_matches
  ADD COLUMN live_home_goals BIGINT CHECK (live_home_goals >= 0),
  ADD COLUMN live_away_goals BIGINT CHECK (live_away_goals >= 0);

DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stadium_app') THEN GRANT UPDATE (live_home_goals, live_away_goals) ON prediction_matches TO stadium_app; END IF; END $$;
