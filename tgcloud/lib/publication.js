export const boards = [
  { title: 'قهرمانی هفتگی', period: 'weekly', accent: '#b6fa50', icon: '🟢' },
  { title: 'قهرمانی ماهانه', period: 'monthly', accent: '#ffcf59', icon: '🟡' },
];

const calendar = new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran', dateStyle: 'medium' });
export const formatDate = (value) => calendar.format(value);
const number = new Intl.NumberFormat('fa-IR');

export function publicTable({ start, end, leaderboard }) {
  const rows = leaderboard.map(({ rank, alias, score }) => ({
    rank,
    score,
    alias: alias.replace(/[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/g, ' ').trim() || 'بازیکن',
  }));
  return { start, end, rows };
}

export function entryLink({ botName }) {
  return botName ? '\n\n🎮 ورود به استادیوم\nhttps://t.me/' + botName + '?startapp' : '';
}

export function renderPublication(snapshot) {
  const { date, tables } = snapshot;
  const lines = ['🏆 جدول قهرمانان استادیوم · ' + formatDate(date), 'مجموع امتیاز مسابقه، پیش‌بینی و دعوت دوستان', 'سه رتبهٔ اول هر جدول برندهٔ دوره هستند.'];
  tables.forEach(({ start, end, rows }, index) => {
    const { icon, title } = boards[index];
    lines.push('', icon + ' ' + title + ' · ' + formatDate(start) + ' تا ' + formatDate(end - 1));
    if (!rows.length) lines.push('هنوز امتیازی ثبت نشده است.');
    for (const { rank, alias, score } of rows) {
      const prefix = ['🥇', '🥈', '🥉'][rank - 1] ?? number.format(rank) + '.';
      lines.push(prefix + ' ' + alias + ' — ' + number.format(score) + ' امتیاز');
    }
  });
  return lines.join('\n') + entryLink(snapshot);
}
