import assert from 'node:assert/strict';
import { test } from 'node:test';
import { displayNameSql } from '../tgcloud/lib/displayName.js';
import { publicName } from '../tgcloud/lib/digestCopy.js';

test('leaderboard display-name fallback keeps the agreed priority', () => {
  const sql = displayNameSql();
  const profile = sql.indexOf('u.display_name');
  const username = sql.indexOf('u.username');
  const firstName = sql.indexOf('u.first_name');
  const lastName = sql.indexOf('u.last_name');
  const shortId = sql.indexOf('u.user_id');
  assert.ok(profile >= 0 && profile < username);
  assert.ok(username < firstName && firstName < lastName && lastName < shortId);
  assert.match(sql, /بازیکن-/);
  assert.match(sql, /CAST\\(u\\.user_id AS TEXT\\)/);
  assert.doesNotMatch(sql, /::text|BTRIM|CONCAT_WS|RIGHT\\(/);
});

test('Telegram usernames remain visible with the @ prefix in channel posters', () => {
  assert.equal(publicName('@stadium_user'), '@stadium_user');
  assert.equal(publicName('بازیکن-1234'), 'بازیکن-1234');
  assert.equal(publicName('invalid@name'), '');
});
