import assert from 'node:assert/strict';
import { test } from 'node:test';
import { questionFamily } from '../tgcloud/lib/questionSelection.js';
import { DAILY_QUIZ_CATEGORIES } from '../tgcloud/lib/dailyQuiz.js';
import { startDailyQuiz } from '../tgcloud/lib/dailyQuizAttempts.js';

test('question templates are grouped by their actual subject, not wording alone', () => {
  assert.equal(questionFamily('compare-wins'), 'league_stats');
  assert.equal(questionFamily('which-away-draws'), 'league_stats');
  assert.equal(questionFamily('pair-scorers'), 'head_to_head');
  assert.equal(questionFamily('player'), 'players');
  assert.equal(questionFamily('scorer-goals'), 'players');
  assert.equal(questionFamily('manager'), 'coaches');
  assert.equal(questionFamily('coach-player'), 'coaches');
  assert.equal(questionFamily('club-stadium'), 'clubs');
  assert.equal(questionFamily('national-honours'), 'national_teams');
  assert.equal(questionFamily('tournament-format'), 'tournaments');
  assert.equal(questionFamily('history-milestone'), 'football_history');
  assert.equal(questionFamily('law-offside'), 'football_laws');
  assert.equal(questionFamily('law-rules'), 'football_laws');
  assert.equal(questionFamily('law-tactics'), 'football_laws');
  assert.equal(questionFamily('national-worldcup'), 'national_teams');
  assert.equal(questionFamily('national-tournaments'), 'national_teams');
  assert.equal(questionFamily('club-competitions'), 'clubs');
  assert.equal(questionFamily('history-records'), 'football_history');
  assert.equal(questionFamily('outcome'), 'match_results');
  assert.equal(questionFamily('score'), 'match_results');
});

test('daily quiz selection ranks one question from each available family before taking repeats', async () => {
  let selectionSql;
  let calls = 0;
  const db = {
    async transaction(statements) {
      calls++;
      if (calls === 1) return [{}, { rowsAffected: 0 }];
      selectionSql = statements[3].sql;
      return [{}, {}, { rows: [] }];
    },
  };

  await startDailyQuiz(db, 17, 23, 'request-key-123');

  assert.match(selectionSql, /ROW_NUMBER\(\) OVER \(\s*PARTITION BY family ORDER BY/);
  assert.match(selectionSql, /ORDER BY\s+family_pos,/);
  assert.match(selectionSql, /q\.bank_template/);
  for (const family of ['league_stats','head_to_head','players','coaches','clubs','national_teams','tournaments','football_history','football_laws','match_results']) {
    assert.ok(selectionSql.includes("'" + family + "'"), 'missing family ' + family);
  }
  assert.match(selectionSql, /q\.bank_template IS NULL OR q\.bank_template NOT LIKE 'pair-%'/);
  assert.match(selectionSql, /difficulty <> 'hard' OR difficulty_pos = 1/);
  assert.match(selectionSql, /CASE difficulty WHEN 'easy' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END/);
});


test('daily quiz exposes the three supported categories including football knowledge', () => {
  assert.deepEqual(DAILY_QUIZ_CATEGORIES, ['iran_football', 'europe_football', 'football_knowledge']);
});
