CREATE TABLE monthly_prizes (
  month_start BIGINT PRIMARY KEY,
  amount BIGINT NOT NULL,
  winners BIGINT NOT NULL,
  revision BIGINT NOT NULL,
  updated_by BIGINT NOT NULL REFERENCES users(user_id),
  updated_at BIGINT NOT NULL,
  CHECK ((amount = 0 AND winners = 0) OR (winners > 0 AND amount >= winners))
);
DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stadium_app') THEN GRANT SELECT, INSERT, UPDATE ON monthly_prizes TO stadium_app; END IF; END $$;
