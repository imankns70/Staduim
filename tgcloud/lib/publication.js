import { tehranWeekStart } from './tehranTime.js';

export const boards = [
  { title: 'جدول کل استادیوم', period: 'lifetime', accent: '#b6fa50', icon: '🏆' },
];

const calendar = new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran', dateStyle: 'medium' });
export const formatDate = (value) => calendar.format(value);
const number = new Intl.NumberFormat('fa-IR');

export function publicTable({ start, end, leaderboard }) {
  const rows = leaderboard.map(({ rank, alias, score, weekPoints = 0, change = null }) => ({
    weekPoints, change,
    rank,
    score,
    alias: alias.replace(/[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/g, ' ').trim() || 'بازیکن',
  }));
  return { start: start || tehranWeekStart(end - 1), end, rows };
}

export function entryLink({ botName }) {
  return botName ? '\n\n🎮 ورود به استادیوم\nhttps://t.me/' + botName + '?startapp' : '';
}

export function renderPublication(snapshot) {
  const { date, tables } = snapshot;
  const lines = ['🏆 جدول کل استادیوم · ' + formatDate(date), 'مجموع مسابقه، پیش‌بینی و دعوت دوستان'];
  tables.forEach(({ start, end, rows }) => {
    lines.push('', 'تغییر رتبه و امتیاز این هفته · ' + formatDate(start) + ' تا ' + formatDate(end - 1));
    if (!rows.length) lines.push('هنوز امتیازی ثبت نشده است.');
    for (const { rank, alias, score, weekPoints, change } of rows) {
      const prefix = ['🥇', '🥈', '🥉'][rank - 1] ?? number.format(rank) + '.';
      const movement = change == null ? 'تازه' : !change ? '—' : (change > 0 ? '↑' : '↓') + number.format(Math.abs(change));
      lines.push(prefix + ' ' + alias + ' · کل ' + number.format(score) +
        ' · این هفته ' + number.format(weekPoints) + ' · ' + movement);
    }
  });
  return lines.join('\n') + entryLink(snapshot);
}
