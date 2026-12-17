CREATE TABLE "daily_channel_publications" (
  "tehran_day" BIGINT PRIMARY KEY,
  "target_minute" BIGINT NOT NULL CHECK ("target_minute" BETWEEN 0 AND 59),
  "status" TEXT NOT NULL CHECK ("status" IN ('pending', 'sending', 'sent')),
  "created_at" BIGINT NOT NULL,
  "sent_at" BIGINT
);

CREATE INDEX "idx_score_ledger_source_period_effective"
  ON "score_ledger"("source", "voided", "effective_at");
