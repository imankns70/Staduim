export function questionFamily(template) {
  if (typeof template !== 'string') return 'match_results';
  if (/^(compare|count|which)-/.test(template)) return 'league_stats';
  if (template.startsWith('pair-')) return 'head_to_head';
  if (/^(player|position|shirt|squad|scorer-)/.test(template) || template === 'scorers') return 'players';
  if (['coach-player', 'manager', 'national'].includes(template)) return 'coaches';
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
    ELSE 'match_results'
  END`;
}
