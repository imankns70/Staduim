ALTER TABLE questions ADD COLUMN bank_key TEXT;
ALTER TABLE questions ADD COLUMN bank_template TEXT;
ALTER TABLE questions ADD COLUMN bank_prompt TEXT;
CREATE UNIQUE INDEX uq_bank_key ON questions(bank_key);
CREATE UNIQUE INDEX uq_bank_prompt ON questions(bank_prompt);
CREATE INDEX idx_questions_active ON questions(category, status, difficulty);
CREATE INDEX idx_bank_version ON questions(approved_version_id);
