export function questionFamily(template) {
  if (typeof template !== 'string') return 'match_results';
  if (/^(compare|count|which)-/.test(template)) return 'league_stats';
  if (template.startsWith('pair-')) return 'head_to_head';
  if (/^(player|position|shirt|squad|scorer-)/.test(template) || template === 'scorers') return 'players';
  if (['coach-player', 'manager', 'national'].includes(template)) return 'coaches';
  if (/^club-/.test(template)) return 'clubs';
  if (/^national-/.test(template)) return 'national_teams';
  if (/^tournament-/.test(template)) return 'tournaments';
  if (/^history-/.test(template)) return 'football_history';
  if (/^law-/.test(template)) return 'football_laws';
  return 'match_results';
}

export function questionFamilySql(alias = 'q') {
  return `CASE
    WHEN ${alias}.bank_template LIKE 'compare-%'
      OR ${alias}.bank_template LIKE 'count-%'
      OR ${alias}.bank_template LIKE 'which-%' THEN 'league_stats'
    WHEN ${alias}.bank_template LIKE 'pair-%' THEN 'head_to_head'
    WHEN ${alias}.bank_template IN ('player', 'position', 'shirt', 'squad', 'scorers')
      OR ${alias}.bank_template LIKE 'scorer-%' THEN 'players'
    WHEN ${alias}.bank_template IN ('coach-player', 'manager', 'national') THEN 'coaches'
    WHEN ${alias}.bank_template LIKE 'club-%' THEN 'clubs'
    WHEN ${alias}.bank_template LIKE 'national-%' THEN 'national_teams'
    WHEN ${alias}.bank_template LIKE 'tournament-%' THEN 'tournaments'
    WHEN ${alias}.bank_template LIKE 'history-%' THEN 'football_history'
    WHEN ${alias}.bank_template LIKE 'law-%' THEN 'football_laws'
    ELSE 'match_results'
  END`;
}
