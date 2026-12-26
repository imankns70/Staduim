import test from 'node:test';
import assert from 'node:assert/strict';
import { digestPoster, posterHeight } from '../tgcloud/lib/digestPoster.js';

test('daily poster contains only the ranking table', () => {
  const svg = digestPoster({ positions: [
    { rank: 1, alias: 'کاربر نمونه', score: 120, total: 1 },
    { rank: 2, alias: 'بازیکن دوم', score: 95, total: 1 }
  ] });
  assert.match(svg, /رتبه/);
  assert.match(svg, /شرکت‌کننده/);
  assert.match(svg, /امتیاز/);
  assert.match(svg, /کاربر نمونه/);
  assert.doesNotMatch(svg, /پیش‌بینی کاملاً دقیق|گزارش استادیوم|تاریخ انتشار|ستاره‌های استادیوم/);
  assert.equal(posterHeight(2), 388);
});

test('daily poster shows an empty table state without promotional copy', () => {
  const svg = digestPoster({ positions: [] });
  assert.match(svg, /هنوز امتیازی ثبت نشده/);
  assert.doesNotMatch(svg, /پیش‌بینی کاملاً دقیق|گزارش استادیوم|تاریخ انتشار/);
});
