ALTER TABLE score_ledger DROP CONSTRAINT score_ledger_source_check;

DELETE FROM score_ledger WHERE source = 'topic_challenge';

ALTER TABLE score_ledger ADD CONSTRAINT score_ledger_source_check
  CHECK (source IN ('daily_contest', 'prediction', 'invite'));

DROP TABLE topic_item_voids, topic_attempts, topic_challenge_items, topic_challenges;
