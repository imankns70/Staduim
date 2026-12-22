import { DAY, tehranDayStart, tehranWeekStart } from '../tgcloud/lib/tehranTime.js';
import { interruption, persistFixtures, teamLogo } from './fixtures.js';
import { databaseClock, ownsLease, withLease } from './lease.js';

const leagues = 'https://web-api.varzesh3.ir/v2.0/football/leagues';
const persian = new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn', {
  timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit',
});
const positive = id => Number.isSafeInteger(id) && id > 0;

// Match the provider's Jalali dates without assuming Gregorian month lengths.
function dateKey(ms) {
  const parts = Object.fromEntries(persian.formatToParts(ms).map(p => [p.type, p.value]));
  return [parts.year, parts.month, parts.day].join('/');
}

async function read(url, fetchImpl) {
  const response = await fetchImpl(url, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(6500) });
  if (!response.ok) throw new Error('League calendar unavailable');
  return response.json();
}

function teamId(team) {
  // Some fixture records use zero until match day. The team link often has the real ID.
  const id = positive(team.id) ? team.id : Number(team.link?.match(/^\/football\/team\/(\d+)\//)?.[1]);
  return positive(id) ? id : 0;
}

export async function leagueCalendar(id, policy, today, fetchImpl = fetch) {
  const base = leagues + '/' + id;
  const archive = await read(base + '/archive', fetchImpl);
  const season = archive.seasons.find(s => positive(s.id) && [1, 2].includes(s.status));
  if (!season) return null;
  const title = policy.title || season.link?.split('/')[4]?.replaceAll('-', ' ') || 'فوتبال';
  const endpoint = base + '/seasons/' + season.id + '/fixtures?skip=';
  const days = new Map(Array.from({ length: 30 }, (_, i) => [dateKey(today + i * DAY), today + i * DAY]));
  const end = dateKey(today + 30 * DAY);
  const rows = new Map();
  let skip = 0;
  for (let page = 0; page < 8; page++) {
    const source = endpoint + skip;
    const data = await read(source, fetchImpl);
    let beyond = false;
    for (const round of data.items) for (const group of round.dates) {
      if (group.date >= end) beyond = true;
      const day = days.get(group.date);
      if (!day || day === today) continue; // Today's live feed takes precedence.
      for (const match of group.matches) {
        const { host, guest, time, status, isLive } = match;
        const stopped = interruption(match.statusTitle);
        if (!positive(match.id) || !host?.name?.trim() || !guest?.name?.trim() || host.name === guest.name ||
            !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) || isLive !== false ||
            (!stopped && (![0, 1].includes(status) || match.goals != null || (status === 0 && match.statusTitle)))) continue;
        const [hour, minute] = time.split(':').map(Number);
        const kickoff = day + (hour * 60 + minute) * 60000;
        const home_id = teamId(host), away_id = teamId(guest);
        if (home_id && home_id === away_id) continue;
        const row = {
          id: match.id, home_id, away_id, competition_id: id, region: policy.region, eligible: true,
          competition: [title, round.round].filter(Boolean).join(' - '),
          home: host.name.trim(), away: guest.name.trim(), kickoff, week: tehranWeekStart(kickoff),
          home_logo: teamLogo(host.logo), away_logo: teamLogo(guest.logo),
          provider_status: String(status), state: stopped ?? 'scheduled', started: false, source,
        };
        const previous = rows.get(row.id);
        if (previous && (previous.home !== row.home || previous.away !== row.away || previous.kickoff !== kickoff)) {
          throw new Error('Conflicting league calendar');
        }
        rows.set(row.id, row);
      }
    }
    if (beyond || !data.hasMore) break;
    if (page === 7) throw new Error('Incomplete league calendar');
    const next = data._links?.find(link => link.rel === 'next')?.href;
    const offset = Number(next?.slice(endpoint.length));
    if (!next?.startsWith(endpoint) || !positive(offset) || offset <= skip) throw new Error('Invalid calendar page');
    skip = offset;
  }
  return [...rows.values()];
}

export async function refreshCalendar(db, policies, fetchImpl = fetch) {
  if (!policies.size) return;
  // Bound the number of external requests per invocation. Each slice has its own six-hour clock.
  const done = await db.all("SELECT job FROM worker_job_leases WHERE job LIKE 'fixture_calendar%' AND retry_at > " + databaseClock);
  const waiting = new Set(done.map(row => row.job));
  const entries = [...policies];
  const size = 5;
  let job, queue;
  for (let i = 0; i < entries.length; i += size) {
    const part = entries.slice(i, i + size);
    const key = 'fixture_calendar:' + part.map(([id]) => id).join(',');
    if (!waiting.has(key)) { job = key; queue = part; break; }
  }
  if (!queue) return;
  await withLease(db, job, async lease => {
    const clock = await db.get('SELECT ' + databaseClock + ' AS ms FROM worker_job_leases WHERE job = :job AND retry_at <= ' +
      databaseClock + ' AND ' + ownsLease, lease);
    if (!clock) return;
    const today = tehranDayStart(clock.ms);
    const rows = new Map();
    const completed = [];
    let failed = false;
    await Promise.all(Array.from({ length: Math.min(4, queue.length) }, async () => {
      while (queue.length) {
        const [id, policy] = queue.shift();
        try {
          const fixtures = await leagueCalendar(id, policy, today, fetchImpl);
          if (!fixtures) continue;
          for (const row of fixtures) {
            if (rows.has(row.id)) throw new Error('Conflicting fixture leagues');
            rows.set(row.id, row);
          }
          completed.push(id);
        } catch {
          failed = true;
          console.error('Calendar unavailable for league', id);
        }
      }
    }));
    if (completed.length) await persistFixtures(db, [...rows.values()], clock.ms, lease, completed);
    await db.run('UPDATE worker_job_leases SET retry_at = :next WHERE job = :job AND owner = :owner',
      { ...lease, ':next': clock.ms + (failed ? 15 * 60000 : 6 * 3600000) });
  });
}
