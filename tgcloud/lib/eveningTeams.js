// Only complete aliases qualify. In particular, استقلال خوزستان is not استقلال تهران.
const normalize = name => name.normalize('NFKD').toLowerCase().replace(/[\p{M}\s\u200c\u200dـ‐‑–.-]/gu, '')
  .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک');

const featured = {
  'استقلال تهران': ['استقلال', 'Esteghlal', 'Esteghlal Tehran', 'Esteghlal FC'],
  'پرسپولیس': ['پرسپولیس تهران', 'Persepolis', 'Persepolis FC', 'Persepolis Tehran'],
  'تراکتور': ['تراکتور تبریز', 'تراکتورسازی', 'تراکتورسازی تبریز', 'Tractor', 'Tractor FC', 'Tractor Tabriz', 'Tractor Sazi'],
  'سپاهان': ['سپاهان اصفهان', 'فولاد مبارکه سپاهان', 'Sepahan', 'Sepahan SC', 'Sepahan Isfahan'],
  'رئال مادرید': ['Real Madrid', 'Real Madrid CF'],
  'بارسلونا': ['بارسا', 'Barcelona', 'FC Barcelona', 'Barça'],
  'منچستر یونایتد': ['یونایتد', 'Manchester United', 'Manchester Utd', 'Man United', 'Man Utd'],
  'آرسنال': ['Arsenal', 'Arsenal FC'],
  'لیورپول': ['Liverpool', 'Liverpool FC'],
  'چلسی': ['Chelsea', 'Chelsea FC'],
  'تاتنهام': ['تاتنهام هاتسپر', 'Tottenham', 'Tottenham Hotspur'],
  'بایرن مونیخ': ['بایرن', 'Bayern', 'Bayern Munich', 'Bayern München', 'FC Bayern München', 'FC Bayern Munich'],
  'دورتموند': ['بوروسیا دورتموند', 'بروسیا دورتموند', 'Dortmund', 'Borussia Dortmund', 'BVB'],
  'اتلتیکو مادرید': ['اتلتیکو', 'اتلتیک مادرید', 'Atlético Madrid', 'Atlético de Madrid', 'Atletico'],
  'پاری سن ژرمن': ['پی اس جی', 'پی اس جی پاریس', 'PSG', 'Paris SG', 'Paris Saint-Germain'],
};
const saudi = {
  'الهلال': ['الهلال ریاض', 'Al Hilal', 'Al Hilal SFC', 'Al Hilal Riyadh'],
  'النصر': ['النصر ریاض', 'Al Nassr', 'Al Nassr FC', 'Al Nassr Riyadh'],
  'الاتحاد': ['الاتحاد جده', 'Al Ittihad', 'Al Ittihad Jeddah', 'Al Ittihad FC'],
  'الاهلی': ['الاهلی جده', 'Al Ahli', 'Al Ahli Jeddah', 'Al Ahli Saudi', 'Al Ahli SFC'],
};
const derbyOnly = {
  'منچستر سیتی': ['Manchester City', 'Man City'],
  'اینتر': ['اینتر میلان', 'Inter', 'Inter Milan'],
  'میلان': ['آث میلان', 'AC Milan', 'Milan'],
  'ذوب آهن': ['ذوب آهن اصفهان', 'Zob Ahan'],
};
const clubs = new Map();
for (const [club, aliases] of Object.entries({ ...featured, ...saudi, ...derbyOnly })) {
  const names = [club, ...aliases];
  if (Object.hasOwn(saudi, club)) names.push(club + ' عربستان', club + ' السعودي');
  for (const name of names) clubs.set(normalize(name), club);
}
const saudiCountries = new Set(['عربستان', 'عربستان سعودی', 'السعودية', 'Saudi Arabia', 'KSA'].map(normalize));
const rivalries = [
  ['دربی تهران', 'استقلال تهران', 'پرسپولیس'],
  ['ال‌کلاسیکو', 'رئال مادرید', 'بارسلونا'],
  ['دربی منچستر', 'منچستر یونایتد', 'منچستر سیتی'],
  ['دربی میلان', 'اینتر', 'میلان'],
  ['دربی اصفهان', 'سپاهان', 'ذوب آهن'],
];

const nationalTeams = {
  'ایران': ['Iran', 'IR Iran', 'Iran IR', 'Iran Islamic Republic of'],
  'انگلیس': ['انگلستان', 'England'],
  'فرانسه': ['France'],
  'آلمان': ['Germany', 'Deutschland'],
  'اسپانیا': ['Spain', 'España'],
  'ایتالیا': ['Italy', 'Italia'],
  'پرتغال': ['Portugal'],
  'هلند': ['Netherlands', 'The Netherlands', 'Holland'],
  'بلژیک': ['Belgium'],
  'کرواسی': ['Croatia'],
  'دانمارک': ['Denmark'],
  'سوئیس': ['Switzerland'],
  'ترکیه': ['Turkey', 'Türkiye'],
};
const nations = new Map();
for (const [country, aliases] of Object.entries(nationalTeams)) {
  for (const name of [country, ...aliases]) {
    const key = normalize(name);
    nations.set(key, country);
    if (/\p{Script=Arabic}/u.test(name)) {
      nations.set(normalize('تیم ملی ' + name), country);
      nations.set(normalize('تیم ملی فوتبال ' + name), country);
    }
  }
}

export function teamReason({ home, away, country, competition, league }) {
  // Some feeds put the age group in the tournament instead of the team name.
  const tournament = normalize((competition ?? '') + ' ' + (league ?? ''));
  if (/جوانان|نوجوانان|نونهالان|زیر[0-9۰-۹٠-٩]|(?:under|u)\d{2}/u.test(tournament)) return {};
  const names = [home, away].map(normalize);
  const selected = names.map(name => nations.get(name)).filter(Boolean);
  if (selected.length) return { reason: selected.map(name => 'تیم ملی ' + name).join(' و '), national: true };

  // International competitions may have no domestic league country.
  const teams = names.map(name => clubs.get(name)).filter(club =>
    club && (!Object.hasOwn(saudi, club) || !country || saudiCountries.has(normalize(country))));
  const derby = rivalries.find(([, a, b]) => teams.includes(a) && teams.includes(b))?.[0];
  const important = teams.filter(club => !Object.hasOwn(derbyOnly, club));
  return { derby, reason: derby || (important.length ? 'حضور ' + important.join(' و ') + ' از تیم‌های منتخب' : null) };
}
