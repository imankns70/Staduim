import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DAY, tehranDayStart, tehranSolarMonthStart, tehranSolarMonthEnd } from '../tgcloud/lib/tehranTime.js';

const solarMonthKey = value => {
  const parts = new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn', {
    timeZone: 'Asia/Tehran', year: 'numeric', month: 'numeric',
  }).formatToParts(value);
  const fields = Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
  return fields.year + '-' + fields.month;
};

test('Solar Hijri month boundaries use Tehran midnight and change exactly at month end', () => {
  const sample = Date.parse('2026-12-17T12:00:00Z');
  const start = tehranSolarMonthStart(sample);
  const end = tehranSolarMonthEnd(sample);

  assert.equal(tehranDayStart(start), start);
  assert.equal(tehranSolarMonthStart(start + DAY), start);
  assert.equal(tehranSolarMonthStart(end - 1), start);
  assert.equal(tehranSolarMonthStart(end), end);
  assert.notEqual(solarMonthKey(start), solarMonthKey(end));
  assert.ok([29, 30, 31].includes((end - start) / DAY));
});
