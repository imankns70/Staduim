CREATE TABLE prediction_result_views (
  prediction_id BIGINT NOT NULL REFERENCES predictions(prediction_id),
  revision BIGINT NOT NULL CHECK (revision > 0),
  PRIMARY KEY (prediction_id, revision)
);

DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stadium_app') THEN GRANT SELECT, INSERT ON prediction_result_views TO stadium_app; END IF; END $$;
