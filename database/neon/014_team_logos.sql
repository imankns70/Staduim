ALTER TABLE prediction_matches
  ADD COLUMN home_logo TEXT,
  ADD COLUMN away_logo TEXT;

DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stadium_app') THEN GRANT UPDATE (home_logo, away_logo) ON prediction_matches TO stadium_app; END IF; END $$;
