import { databaseClock, ownsLease, withLease } from './lease.js';

export const leagueFeed = 'https://web-api.varzesh3.ir/v1.0/leagues';
const european = new Set('انگلیس|آلمان|اسپانیا|ایتالیا|فرانسه|روسیه|بلژیک|پرتغال|هلند|ترکیه|اسکاتلند|سوئیس|یونان|اتریش|کرواسی|دانمارک|صربستان|جمهوری چک|لهستان|نروژ|سوئد|فنلاند|ولز|ایرلند|اوکراین|رومانی|مجارستان|بلغارستان|ایسلند'.split('|'));
const clean = value => typeof value === 'string' ? value.replaceAll('ك', 'ک').replaceAll('ي', 'ی').trim() : '';

export function leagueLogo(value) {
  return typeof value === 'string' && /^https:\/\/match-cdn\.varzesh3\.ir\/football-league\/[\w-]+\.(png|webp|jpe?g|svg)$/i.test(value)
    ? value : null;
}

export function parseLeagues(groups) {
  if (!Array.isArray(groups)) throw new Error('Invalid league directory');
  const rows = new Map();
  for (const group of groups) {
    const category = clean(group?.name);
    if (!category.startsWith('فوتبال') || category.includes('ساحلی')) continue;
    for (const country of [...(group.countries ?? []), { leagues: group.leagues }]) {
      const place = clean(country.name);
      for (const item of country.leagues ?? []) {
        const id = Number(item.link?.match(/^\/football\/league\/(\d+)(?:\/|$)/)?.[1]);
        const name = clean(item.name);
        if (!Number.isSafeInteger(id) || id <= 0 || !name) continue;
        const region = place === 'ایران' ? 'iran_football' :
          european.has(place) || name.includes('اروپا') ? 'europe_football' : null;
        rows.set(id, { id, name, category, country: place || null, logo: leagueLogo(item.logo), region });
      }
    }
  }
  if (!rows.size) throw new Error('Empty football directory');
  return [...rows.values()];
}

async function updateDirectory(db, fetchImpl) {
  const job = 'league_directory';
  if (await db.get('SELECT 1 FROM worker_job_leases WHERE job = :job AND retry_at > ' + databaseClock,
    { ':job': job })) return;
  await withLease(db, job, async lease => {
    let delay = 15 * 60000;
    try {
      const response = await fetchImpl(leagueFeed, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(4500) });
      if (!response.ok) throw new Error('League directory unavailable');
      const leagues = parseLeagues(await response.json());
      await db.run(`INSERT INTO prediction_leagues AS l (league_id, name, category, country, logo, region, refreshed_at)
        SELECT id, name, category, country, logo, region, ` + databaseClock + `
        FROM jsonb_to_recordset(CAST(:rows AS JSONB)) AS input(id BIGINT, name TEXT, category TEXT, country TEXT, logo TEXT, region TEXT)
        WHERE ` + ownsLease + `
        ON CONFLICT (league_id) DO UPDATE SET name = EXCLUDED.name, category = EXCLUDED.category,
          country = EXCLUDED.country, logo = COALESCE(EXCLUDED.logo, l.logo), region = EXCLUDED.region,
          refreshed_at = EXCLUDED.refreshed_at`, { ...lease, ':rows': JSON.stringify(leagues) });
      delay = 6 * 3600000;
    } catch {
      console.error('League directory refresh failed, using saved competitions');
    }
    await db.run('UPDATE worker_job_leases SET retry_at = ' + databaseClock +
      ' + :delay WHERE job = :job AND owner = :owner', { ...lease, ':delay': delay });
  });
}

export async function discoverLeagues(db, policies, fetchImpl) {
  await updateDirectory(db, fetchImpl);
  const rows = await db.all('SELECT league_id, name, region FROM prediction_leagues ORDER BY league_id');
  for (const row of rows) {
    // Only configured competitions may treat the reported final as a regulation score.
    const known = policies.get(row.league_id);
    policies.set(row.league_id, { region: known?.region ?? row.region,
      title: row.name, regulationOnly: known?.regulationOnly ?? false });
  }
  return policies;
}

// Cup finals and one-off events can appear in the live API before the directory.
export async function includeLiveLeagues(db, payload, policies, lease) {
  const extra = new Map();
  for (const league of payload) {
    if (league?.sport !== 1 || !Number.isSafeInteger(league.id) || league.id <= 0) continue;
    const name = clean(league.title).split(' - ')[0];
    if (!name) continue;
    const known = policies.get(league.id);
    if (!known) policies.set(league.id, { title: name, region: null, regulationOnly: false });
    extra.set(league.id, { id: league.id, name, region: known?.region, logo: leagueLogo(league.logo) });
  }
  if (!extra.size) return;
  await db.run(`INSERT INTO prediction_leagues AS l (league_id, name, category, logo, region, refreshed_at)
    SELECT id, name, 'سایر رقابت‌ها', logo, region, ` + databaseClock + `
    FROM jsonb_to_recordset(CAST(:rows AS JSONB)) AS input(id BIGINT, name TEXT, logo TEXT, region TEXT)
    WHERE ` + ownsLease + `
    ON CONFLICT (league_id) DO UPDATE SET logo = EXCLUDED.logo WHERE l.logo IS NULL AND EXCLUDED.logo IS NOT NULL`,
  { ...lease, ':rows': JSON.stringify([...extra.values()]) });
}
