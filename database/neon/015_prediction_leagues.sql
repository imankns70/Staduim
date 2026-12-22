CREATE TABLE prediction_leagues (
  league_id BIGINT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  country TEXT,
  logo TEXT,
  region TEXT,
  refreshed_at BIGINT NOT NULL
);

CREATE TABLE prediction_favorites (
  user_id BIGINT NOT NULL REFERENCES users(user_id),
  favorite_key TEXT NOT NULL,
  PRIMARY KEY (user_id, favorite_key)
);

DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stadium_app') THEN GRANT SELECT, INSERT, UPDATE ON prediction_leagues TO stadium_app; GRANT SELECT, INSERT, DELETE ON prediction_favorites TO stadium_app; END IF; END $$;
