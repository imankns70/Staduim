CREATE UNIQUE INDEX "uq_topic_attempt_user_challenge_question" ON "topic_attempts"("user_id", "challenge_id", "question_id");
DROP INDEX "uq_topic_attempt_user_question";

-- Automatic publication can replace unpublished, unused items left in a draft.
DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stadium_app') THEN GRANT DELETE ON TABLE topic_challenge_items TO stadium_app; END IF; END $$;
