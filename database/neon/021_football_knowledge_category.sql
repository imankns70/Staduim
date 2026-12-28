ALTER TABLE questions DROP CONSTRAINT questions_category_check;
ALTER TABLE questions ADD CONSTRAINT questions_category_check
  CHECK (category = ANY (ARRAY['iran_football'::text, 'europe_football'::text, 'football_knowledge'::text]));
