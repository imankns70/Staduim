CREATE TABLE prize_finals (
  month_start BIGINT PRIMARY KEY REFERENCES monthly_prizes(month_start),
  finalized_at BIGINT NOT NULL,
  finalized_by BIGINT NOT NULL REFERENCES users(user_id),
  unallocated BIGINT NOT NULL CHECK (unallocated >= 0)
);
CREATE TABLE prize_awards (
  award_id TEXT PRIMARY KEY,
  month_start BIGINT NOT NULL REFERENCES prize_finals(month_start),
  user_id BIGINT NOT NULL REFERENCES users(user_id),
  alias TEXT NOT NULL,
  place_rank BIGINT NOT NULL,
  score BIGINT NOT NULL,
  amount BIGINT NOT NULL CHECK (amount > 0),
  UNIQUE (user_id, month_start)
);
CREATE INDEX idx_awards_month ON prize_awards(month_start);
CREATE TABLE prize_payments (
  award_id TEXT PRIMARY KEY REFERENCES prize_awards(award_id),
  tracking_code TEXT NOT NULL,
  recorded_at BIGINT NOT NULL,
  recorded_by BIGINT NOT NULL REFERENCES users(user_id)
);
DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stadium_app') THEN GRANT SELECT, INSERT ON prize_finals, prize_awards, prize_payments TO stadium_app; END IF; END $$;
