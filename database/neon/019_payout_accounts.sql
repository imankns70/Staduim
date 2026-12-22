CREATE TABLE payout_accounts (
  user_id BIGINT NOT NULL REFERENCES users(user_id),
  kind TEXT NOT NULL CHECK (kind IN ('card','sheba')),
  encrypted_value TEXT NOT NULL,
  nonce TEXT NOT NULL,
  last_four TEXT NOT NULL,
  PRIMARY KEY (user_id, kind)
);
ALTER TABLE prize_payments ADD COLUMN destination_kind TEXT;
ALTER TABLE prize_payments ADD COLUMN destination_last_four TEXT;
ALTER TABLE prize_payments ADD COLUMN destination_nonce TEXT;
DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stadium_app') THEN GRANT SELECT, INSERT, UPDATE, DELETE ON payout_accounts TO stadium_app; END IF; END $$;
