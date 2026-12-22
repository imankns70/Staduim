import { ChevronDown, Star, Trophy } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { ScheduledPrediction as Match } from '../api/contracts';

const number = new Intl.NumberFormat('fa-IR');
const titles: Record<string, string> = {
  persian_gulf_pro_league: 'لیگ برتر خلیج فارس', hazfi_cup: 'جام حذفی ایران',
  premier_league: 'لیگ برتر انگلیس', champions_league: 'لیگ قهرمانان اروپا',
};

export function leagueName(match: Match) {
  return match.leagueName || (match.competition && (titles[match.competition] ?? match.competition.split(' - ')[0])) || 'فوتبال';
}

export function category(match: Match) {
  if (match.leagueCategory?.includes('ملی')) return 'مسابقات ملی';
  if (match.leagueCountry) return match.leagueCountry;
  if (match.leagueCategory?.includes('بین')) {
    if (leagueName(match).includes('اروپا')) return 'رقابت‌های اروپایی';
    if (leagueName(match).includes('آسیا')) return 'رقابت‌های آسیایی';
    return 'باشگاهی بین‌المللی';
  }
  return match.region === 'iran_football' ? 'ایران' : match.region === 'europe_football' ? 'سایر رقابت‌های اروپا' : 'سایر رقابت‌ها';
}

const featured = ['ایران', 'رقابت‌های اروپایی', 'رقابت‌های آسیایی', 'انگلیس', 'اسپانیا', 'ایتالیا', 'آلمان', 'فرانسه', 'مسابقات ملی'];
export function compareCategories(a: string, b: string) {
  const rank = (name: string) => featured.includes(name) ? featured.indexOf(name) : featured.length;
  return rank(a) - rank(b) || a.localeCompare(b, 'fa');
}

const normalized = (text: string) => text.normalize('NFKC').replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')
  .replace(/[\s\u200c\u064b-\u065f-]+/g, '').toLowerCase();

export function includesQuery(match: Match, query: string) {
  const term = normalized(query);
  return [match.homeTeam, match.awayTeam, leagueName(match), match.leagueCountry ?? '', category(match)]
    .some(value => normalized(value).includes(term));
}

export function isFavorite(match: Match, favorites: Set<string>) {
  return [match.leagueKey, match.homeKey, match.awayKey].some(key => favorites.has(key));
}

export interface FavoriteControls {
  favorites: Set<string>;
  saving: boolean;
  toggle: (round: number, key: string) => void;
}

export function FavoriteStar({ controls, round, id, name }: {
  controls: FavoriteControls; round: number; id: string; name: string;
}) {
  const selected = controls.favorites.has(id);
  return <button type="button" className="favorite-star" aria-pressed={selected} disabled={controls.saving}
    aria-label={name + ' در علاقه‌مندی‌ها'} onClick={() => controls.toggle(round, id)}>
    <Star size={19} fill={selected ? 'currentColor' : 'none'}/>
  </button>;
}

export function LeagueLogo({ match }: { match: Match }) {
  const [failed, setFailed] = useState<string>();
  const logo = match.leagueLogo;
  return logo && logo !== failed ? <img className="league-logo" width={35} height={35} src={logo} alt=""
    referrerPolicy="no-referrer" loading="lazy" onError={() => setFailed(logo)}/> : <Trophy size={24}/>;
}

export function LeagueGroups({ matches, byLeague, controls, renderMatch, expand }: {
  matches: Match[]; byLeague: boolean; controls: FavoriteControls; renderMatch: (match: Match) => ReactNode; expand: boolean;
}) {
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  const groups = new Map<string, Match[]>();
  for (const match of matches) {
    const group = groups.get(match.leagueKey) ?? [];
    group.push(match);
    groups.set(match.leagueKey, group);
  }
  const favoriteTeam = (m: Match) => controls.favorites.has(m.homeKey) || controls.favorites.has(m.awayKey);
  const ordered = [...groups.values()].map(rows => {
    const first = rows[0];
    return { first, rows, title: category(first), starred: rows.some(row => isFavorite(row, controls.favorites)) };
  }).sort((a, b) => Number(b.starred) - Number(a.starred) ||
    (byLeague ? compareCategories(a.title, b.title) : 0) || a.first.scheduledKickoffAt - b.first.scheduledKickoffAt);

  return <div className="league-groups">{ordered.map(({ rows, first, title, starred }, index) => {
    const key = first.leagueKey;
    const open = opened[key] ?? (!byLeague || expand || starred);
    const done = rows.filter(row => row.prediction).length;
    const previous = ordered[index - 1];
    return <div key={key}>
      {byLeague && (!previous || starred !== previous.starred || (!starred && title !== previous.title)) &&
        <h3 className="league-country">{starred ? 'علاقه‌مندی‌ها' : title}</h3>}
      <div className="league-group">
        <div className="league-heading">
          <button type="button" aria-expanded={open} onClick={() => setOpened(old => ({ ...old, [key]: !open }))}>
            <LeagueLogo match={first}/>
            <span>{leagueName(first)}<small>{title} · {number.format(rows.length)} بازی · {number.format(done)} ثبت‌شده</small></span>
            <ChevronDown size={17}/>
          </button>
          <FavoriteStar controls={controls} round={first.roundId} id={key} name={leagueName(first)}/>
        </div>
        {open && <div className="match-list">{[...rows].sort((a, b) => Number(favoriteTeam(b)) - Number(favoriteTeam(a))).map(renderMatch)}</div>}
      </div>
    </div>;
  })}</div>;
}
