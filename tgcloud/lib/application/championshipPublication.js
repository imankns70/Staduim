const tehranClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Tehran', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const tehranDate = new Intl.DateTimeFormat('fa-IR', {
  timeZone: 'Asia/Tehran', dateStyle: 'medium',
});
const number = new Intl.NumberFormat('fa-IR');

export function clockParts(now) {
  const parts = Object.fromEntries(tehranClock.formatToParts(now)
    .filter(part => part.type !== 'literal').map(part => [part.type, Number(part.value)]));
  return parts;
}

function formatBoard(title, board) {
  const range = tehranDate.format(board.start) + ' تا ' + tehranDate.format(board.end - 1);
  const lines = [title + ' (' + range + ')'];
  if (!board.leaderboard.length) {
    lines.push('هنوز امتیازی ثبت نشده است.');
    return lines;
  }
  for (const row of board.leaderboard) {
    const winner = row.isWinner ? ' 🏆' : '';
    lines.push(number.format(row.place) + '. ' + row.alias + ' — ' +
      number.format(row.score) + ' امتیاز' + winner);
  }
  return lines;
}

export function renderPublication(boards, now) {
  const date = tehranDate.format(now);
  const parts = [
    'رتبه‌بندی روزانه استادیوم · ' + date,
    'سه رتبهٔ اول هر جدول برندهٔ دوره هستند.',
    '',
    ...formatBoard('مسابقه عمومی · هفتگی', boards.contestWeekly),
    '',
    ...formatBoard('مسابقه عمومی · ماهانه شمسی', boards.contestMonthly),
    '',
    ...formatBoard('پیش‌بینی فوتبال · هفتگی', boards.predictionWeekly),
    '',
    ...formatBoard('پیش‌بینی فوتبال · ماهانه شمسی', boards.predictionMonthly),
  ];
  return parts.join('\n');
}
