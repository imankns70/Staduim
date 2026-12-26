import { DAY } from './tehranTime.js';

const date = new Intl.DateTimeFormat('fa-IR', { day: 'numeric', month: 'long', timeZone: 'Asia/Tehran' });
const month = new Intl.DateTimeFormat('fa-IR', { month: 'long', year: 'numeric', timeZone: 'Asia/Tehran' });
const number = new Intl.NumberFormat('fa-IR');
export const fa = n => number.format(n);
const join = names => names.length > 1 ? names.slice(0, -1).join('، ') + ' و ' + names.at(-1) : names[0];
const clean = text => (text ?? '').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, c => c === '‌' ? c : ' ').replace(/\s+/g, ' ').trim();
export function publicName(alias) {
  const name = clean(alias);
  if (/^@[A-Za-z0-9_]{5,32}$/.test(name)) return name;
  if (!/[\p{L}]/u.test(name) || /[@.:/\\#]|[\p{N}]{6}/u.test(name)) return '';
  const chars = Array.from(name);
  return chars.length > 20 ? chars.slice(0, 19).join('') + '…' : name;
}

function podium(rows) {
  return rows.map(({ rank, score, total, first_name, second_name }) => {
    const names = [first_name, second_name].map(publicName).filter(Boolean);
    const count = total - names.length;
    const alias = !names.length ? (total === 1 ? 'بازیکن' : fa(total) + ' نفر هم‌امتیاز')
      : join(names) + (count ? ' و ' + fa(count) + ' نفر دیگه' : '');
    return { rank, score, total, alias };
  });
}

function football(m, pick) {
  const home = Array.from(clean(m.home_team)).slice(0, 32).join('');
  const away = Array.from(clean(m.away_team)).slice(0, 32).join('');
  const score = fa(m.home_goals) + ' به ' + fa(m.away_goals);
  const result = home + ' ' + fa(m.home_goals) + '، ' + away + ' ' + fa(m.away_goals);
  const rare = m.hits * 20 < m.votes;
  const names = m.names;
  const who = join(names);
  const lead = m.hits === 1 ? 'فقط یه نفر' : (rare ? 'فقط ' : '') + fa(m.hits) + ' نفر';
  const title = m.votes === 1 ? 'پیش‌بینی کاملاً دقیق' : rare || m.hits === 1 ? lead + '!' : fa(m.hits) + ' حدس دقیق';
  let text;
  if (m.hits === 1 && who) {
    text = m.votes === 1 ? who + '، نتیجهٔ بازی ' + home + ' و ' + away + ' رو درست زدی. دقیقِ دقیق، ' + score + '!'
      : pick([
        'از ' + fa(m.votes) + ' نفر فقط ' + who + ' نوشته بود ' + result + '. دمت گرم ' + who + '!',
        who + '، بین ' + fa(m.votes) + ' نفر فقط تو بودی که بازی ' + home + ' و ' + away + ' رو ' + score + ' زدی!',
      ]);
  } else {
    const game = 'بازی ' + home + ' و ' + away;
    if (m.hits === m.votes && m.votes > 1) {
      text = game + ' رو هر ' + fa(m.votes) + ' نفر ' + score + ' زده بودن. بازی هم دقیقاً همین شد!';
      if (who) text += ' دمتون گرم ' + who + '!';
    } else if (names.length === m.hits) {
      text = pick([
        'از بین ' + fa(m.votes) + ' نفری که ' + game + ' رو پیش‌بینی کردن، ' + (rare ? 'فقط ' : '') +
          who + ' نتیجه رو ' + score + ' زده بودن. دمتون گرم!',
        'کی گفته بود ' + game + ' ' + score + ' می‌شه؟ ' + who + '! از بین ' + fa(m.votes) +
          ' نفر، همین ' + fa(m.hits) + ' نفر هر دو تا عدد رو درست زده بودن.',
      ]);
    } else {
      text = game + ' ' + score + ' شد. ' + (m.votes === 1 ? 'نتیجه رو هم درست حدس زده بودن!' :
        'از ' + fa(m.votes) + ' نفر ' + lead + (m.hits === 1 ? ' دقیق زده بود.' : ' دقیق زده بودن.'));
      if (who) text += ' ' + who + (names.length === 1 ? ' هم بینشون بود.' : ' هم بینشون بودن.');
    }
  }
  const leader = publicName(m.leader);
  const top = m.top_hits > 1 && m.tied === 1 && leader;
  if (top) text += '\n' + leader + ' نتیجهٔ ' + fa(m.top_hits) + ' بازی رو دقیق زد. کسی بهش نرسید!';
  return { title, subtitle: result, text: '🎯 ' + text, featured: top ? [...names, leader] : names,
    matchKey: [m.home_team, m.away_team, m.home_goals, m.away_goals].join('|') };
}

function challenge(q, pick) {
  const names = q.names;
  const who = join(names);
  const single = names.length === 1;
  const title = q.streak ? 'هفت روز، هفت صدتایی!' : q.total === 1 ? 'پنج از پنج!' : fa(q.total) + ' نفر پنج‌ستاره شدن';
  let text;
  if (who && q.streak) text = who + '، هفت روز پشت سر هم هر پنج‌تا رو درست ' + (single ? 'زدی!' : 'زدین!');
  else if (q.comeback) {
    const round = ['','','دوم','سوم','چهارم','پنجم'][q.comeback.win];
    text = who + ' دور اول ' + fa(q.comeback.initial / 20) + ' تا رو درست زد. دور ' + round + ' چی؟ هر پنج‌تا رو!';
  }
  else if (who && q.debut) text = pick([
    who + (single ? '، اولین پنج‌ستاره‌ات مبارک!' : '، اولین باره که کنار اسمتون پنج تا ستاره می‌بینیم!'),
    who + (single ? ' برای اولین بار هر پنج‌تا رو درست زد!' : ' برای اولین بار هر پنج‌تا رو درست زدن!'),
  ]);
  else if (who) text = pick([
    who + (single ? ' هر پنج‌تا رو درست زد.' : ' هر پنج‌تا رو درست زدن.'),
    'اینم از صد امتیازِ ' + who + '. پنج تا سؤال، پنج تا جواب درست!',
  ]);
  else text = q.total === 1 ? 'یه نفر هر پنج‌تا رو درست زد!' : fa(q.total) + ' نفر هر پنج‌تا رو درست زدن.';
  if (who && q.total > names.length) {
    text = q.debut && !q.streak && !q.comeback
      ? 'از ' + fa(q.total) + ' نفری که هر پنج‌تا رو درست زدن، ' + who +
        (single ? ' اولین بارش بود. مبارکه!' : ' اولین بارشون بود. مبارکتون باشه!')
      : text + ' این بار ' + fa(q.total) + ' نفر پنج‌ستاره شدن.';
  }
  return { title, subtitle: 'چالش روزانه', text: '⭐ ' + text, featured: names };
}

export function composeDigest({ now, start, boardStart, rows, match, stars, climb, weekly, final, last }) {
  const positions = podium(rows);
  const pick = list => list[Math.floor(start / DAY) % list.length];
  const game = match && football(match, pick);
  const quiz = stars && challenge(stars, pick);
  const [first, second] = positions;
  const gap = second && first.score - second.score;
  const board = final ? 'برنده‌های ' + month.format(boardStart) : weekly ? 'جدول کل استادیوم' :
    'صدر جدول ' + month.format(boardStart);
  const jump = climb && { title: fa(climb.before_rank - climb.after_rank) + ' پله بالاتر!',
    subtitle: climb.alias, text: '🚀 ' + climb.alias + ' روز رو از رتبهٔ ' + fa(climb.before_rank) +
      ' شروع کرد و تا آخر شب توی جدول ماه رسید به رتبهٔ ' + fa(climb.after_rank) + '!' };
  const news = game || quiz || jump;
  const same = last?.board === board && JSON.stringify(last.positions) === JSON.stringify(positions);
  if (!news && (!first || same)) return null;
  const heading = final ? 'نتیجهٔ نهایی ' + month.format(boardStart) : weekly
    ? 'هفتهٔ استادیوم  ·  ' + date.format(start) + ' تا ' + date.format(start + 6 * DAY)
    : 'ستاره‌های استادیوم  ·  ' + date.format(start);
  const race = gap && gap <= 30 && first.total === 1 && second.total === 1 && first.alias !== 'بازیکن' && second.alias !== 'بازیکن'
    ? second.alias + ' فقط ' + fa(gap) + ' امتیاز با ' + first.alias + ' فاصله داره.' +
      (gap === 20 && !weekly ? ' یعنی اندازهٔ یه جواب درست!' : '') :
    gap && gap <= 30 ? 'فقط ' + fa(gap) + ' امتیاز بین رتبهٔ اول و دوم فاصله‌ست.'
    : first?.total > 1 ? fa(first.total) + ' نفر با ' + fa(first.score) + ' امتیاز شریکی صدر جدولن.' : '';
  const title = final ? 'برنده‌ها مشخص شدن!' : news?.title ?? (gap && gap <= 30 ? 'چه رقابت نزدیکی!' : 'بالای جدول چه خبره؟');
  const subtitle = final ? board : news?.subtitle ?? board;
  const lines = [heading, game?.text, quiz?.text, jump?.text, final ? '🏆 اسامی برنده‌ها قطعی شد. اگه اسمت توی فهرسته، یه سر به پروفایلت بزن.' :
    race || (!news ? '🏆 جای تو توی جدول کجاست؟' : '')].filter(Boolean);
  const caption = lines.join('\n\n');
  const list = positions.map(r => ['🥇','🥈','🥉'][r.rank - 1] + ' ' + r.alias + '  ·  ' + fa(r.score));
  const text = [caption, ...(list.length ? ['', board + ' تا صبح ' + date.format(now), ...list] : [])].join('\n');
  return { version: 4, heading, title, subtitle, positions, board, asOf: date.format(now),
    featured: [...new Set([...(game?.featured ?? []), ...(quiz?.featured ?? []), ...(climb ? [climb.alias] : [])])],
    featuredMatches: game?.matchKey ? [game.matchKey] : [], caption, text };
}
