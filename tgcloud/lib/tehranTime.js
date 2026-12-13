export const DAY = 24 * 60 * 60 * 1000;
export const WEEK = 7 * DAY;

const tehranDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function tehranDayStart(value = Date.now()) {
  const date = tehranDate.format(value);
  return Date.parse(date + 'T00:00:00+03:30');
}

export function tehranWeekStart(value = Date.now()) {
  const dayStart = tehranDayStart(value);
  const tehranWeekday = new Date(tehranDate.format(value) + 'T00:00:00Z').getUTCDay();
  return dayStart - ((tehranWeekday + 1) % 7) * DAY;
}

