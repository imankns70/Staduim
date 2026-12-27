-- online-safe
ALTER TABLE questions DROP CONSTRAINT IF EXISTS questions_status_check;
ALTER TABLE questions ADD CONSTRAINT questions_status_check
  CHECK (status IN ('draft', 'approved', 'rejected', 'retired'));

CREATE TABLE IF NOT EXISTS question_bank_metadata (
  question_id BIGINT PRIMARY KEY REFERENCES questions(question_id),
  generation TEXT NOT NULL CHECK (generation ~ '^[a-z0-9][a-z0-9-]{1,63}$'),
  topic_family TEXT NOT NULL CHECK (topic_family IN (
    'players', 'coaches', 'clubs', 'national_teams', 'tournaments', 'football_history', 'football_laws'
  )),
  fact_key TEXT NOT NULL UNIQUE CHECK (fact_key ~ '^[a-z0-9:_-]{3,160}$'),
  topic_tags TEXT NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(topic_tags::jsonb) = 'array'),
  created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_question_bank_metadata_generation_family
  ON question_bank_metadata(generation, topic_family);

GRANT SELECT ON TABLE question_bank_metadata TO stadium_app;
