-- online-safe
ALTER TABLE questions DROP CONSTRAINT questions_category_check;
ALTER TABLE questions ADD CONSTRAINT questions_category_check
  CHECK (category = ANY (ARRAY['iran_football'::text, 'europe_football'::text, 'football_knowledge'::text]));

ALTER TABLE daily_contests DROP CONSTRAINT daily_contests_category_check;
ALTER TABLE daily_contests ADD CONSTRAINT daily_contests_category_check
  CHECK (category = ANY (ARRAY['legacy'::text, 'iran_football'::text, 'europe_football'::text, 'football_knowledge'::text]));
