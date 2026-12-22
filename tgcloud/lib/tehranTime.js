export const DAY = 24 * 60 * 60 * 1000;
export const WEEK = 7 * DAY;
export const TEHRAN_OFFSET_MS = 210 * 60000;

const tehranDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function tehranDayStart(value = Date.now()) {
  const date = tehranDate.format(value);
  return Date.parse(date + 'T00:00:00Z') - TEHRAN_OFFSET_MS;
}

export function tehranWeekStart(value = Date.now()) {
  const dayStart = tehranDayStart(value);
  const tehranWeekday = new Date(tehranDate.format(value) + 'T00:00:00Z').getUTCDay();
  return dayStart - ((tehranWeekday + 1) % 7) * DAY;
}


const persianDate = new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn', {
  timeZone: 'Asia/Tehran', year: 'numeric', month: 'numeric', day: 'numeric',
});

function tehranSolarMonthKey(value) {
  const parts = Object.fromEntries(persianDate.formatToParts(value)
    .filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
  return parts.year + '-' + parts.month;
}

export function tehranSolarMonthStart(value = Date.now()) {
  const key = tehranSolarMonthKey(value);
  let start = tehranDayStart(value);
  while (tehranSolarMonthKey(start - DAY) === key) start -= DAY;
  return start;
}

export function tehranSolarMonthEnd(value = Date.now()) {
  const start = tehranSolarMonthStart(value);
  const key = tehranSolarMonthKey(start);
  let end = start + DAY;
  while (tehranSolarMonthKey(end) === key) end += DAY;
  return end;
}
