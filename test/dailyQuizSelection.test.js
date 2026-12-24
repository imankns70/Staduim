import assert from 'node:assert/strict';
import { test } from 'node:test';
import { questionFamily } from '../tgcloud/lib/questionSelection.js';
import { startDailyQuiz } from '../tgcloud/lib/dailyQuizAttempts.js';

test('question templates are grouped by their actual subject, not wording alone', () => {
  assert.equal(questionFamily('compare-wins'), 'league_stats');
  assert.equal(questionFamily('which-away-draws'), 'league_stats');
  assert.equal(questionFamily('pair-scorers'), 'head_to_head');
  assert.equal(questionFamily('player'), 'players');
  assert.equal(questionFamily('scorer-goals'), 'players');
  assert.equal(questionFamily('manager'), 'coaches');
  assert.equal(questionFamily('coach-player'), 'coaches');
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
  assert.match(selectionSql, /league_stats/);
  assert.match(selectionSql, /head_to_head/);
  assert.match(selectionSql, /'players'/);
  assert.match(selectionSql, /'coaches'/);
  assert.match(selectionSql, /'match_results'/);
  assert.match(selectionSql, /q\.difficulty IN \('easy', 'medium'\)/);
  assert.match(selectionSql, /difficulty <> 'hard' OR difficulty_pos = 1/);
  assert.match(selectionSql, /CASE difficulty WHEN 'easy' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END/);
  assert.match(selectionSql, /difficulty <> 'hard' OR difficulty_pos = 1/);
});
