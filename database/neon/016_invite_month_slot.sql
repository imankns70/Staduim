ALTER TABLE score_ledger ADD COLUMN invite_slot BIGINT;
CREATE UNIQUE INDEX uq_invite_month_slot ON score_ledger (user_id, period_start, invite_slot)
  WHERE invite_slot IS NOT NULL;
