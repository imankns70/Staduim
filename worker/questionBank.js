import reserve from '../data/questions/reserve.json' with { type: 'json' };
import { matchCard, fa } from '../tgcloud/lib/questionFactory.js';
import { publishCards, promptKey } from '../tgcloud/lib/questionBank.js';
import { DAY, tehranDayStart } from '../tgcloud/lib/tehranTime.js';
import { fixtureFeed } from './fixtures.js';
import { ownsLease } from './lease.js';

const date = new Intl.DateTimeFormat('fa-IR', { timeZone:'Asia/Tehran', dateStyle:'long' });

export function scheduledCards(now) {
  const day = Math.floor(tehranDayStart(now)/DAY);
  const cards = [];
  for (const category of ['iran_football','europe_football']) {
    const pool = reserve[category];
    for (let i=0; i<2; i++) {
      const [id,home,away,h,a] = pool[(day*2+i)%pool.length];
      const { source,year,teams,league } = reserve.seasons[id];
      cards.push(matchCard({ key:id+':game:'+home+':'+away,category,source },
        'در فصل '+fa(year)+' تا '+fa(year+1)+' '+league,teams[home],teams[away],h,a));
    }
  }
  return cards;
}

export async function refreshQuestions(db, policies, now, lease) {
  const guard = { sql: ownsLease, bindings: lease };
  const added = await publishCards(db, scheduledCards(now), now, guard);
  const matches = await db.all(`SELECT m.provider_fixture_id AS id, m.region, m.home_team, m.away_team,
      m.scheduled_kickoff_at AS kickoff, m.competition, o.competition_id, o.home_goals, o.away_goals,
      m.fixture_state, m.provider_status, o.issue, o.last_seen_at, o.candidate_since
    FROM worker_fixture_observations o JOIN prediction_matches m ON m.match_id=o.match_id
    WHERE m.provider='varzesh3' AND m.scheduled_kickoff_at >= :since AND m.scheduled_kickoff_at < :before
    ORDER BY m.provider_fixture_id`, { ':since':now-7*DAY, ':before':now-3*3600000 });
  const cards = [], seen = new Set(), stale = [];
  for (const m of matches) {
    const policy = policies.get(m.competition_id);
    const key = 'varzesh3:'+m.id;
    if (!policy?.regulationOnly || m.region!==policy.region) continue;
    if (m.issue || m.fixture_state!=='finished' || m.provider_status!=='7' ||
        !Number.isSafeInteger(m.candidate_since) || !Number.isSafeInteger(m.last_seen_at) ||
        m.last_seen_at-m.candidate_since < 15*60000 ||
        ![m.home_goals,m.away_goals].every(g=>Number.isSafeInteger(g) && g>=0 && g<=30) ||
        ![m.home_team,m.away_team,m.competition].every(s=>typeof s==='string' && promptKey(s) && s.length<=90 && !/undefined|NaN|[<>\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(s)) ||
        promptKey(m.home_team)===promptKey(m.away_team)) {
      stale.push(key);
      continue;
    }
    const card = matchCard({ key, source:fixtureFeed+'#'+m.id, category:m.region },
      'در '+m.competition+' در '+date.format(m.kickoff),m.home_team,m.away_team,m.home_goals,m.away_goals);
    const prompt = promptKey(card.questionText);
    if (!seen.has(prompt)) cards.push(card);
    seen.add(prompt);
  }
  // Withhold unstable results. A later stable correction publishes a new immutable version.
  if (stale.length) await db.run(`UPDATE questions SET status='draft', approved_version_id=NULL, updated_at=:now
    WHERE bank_key IN (SELECT jsonb_array_elements_text(CAST(:keys AS JSONB))) AND status='approved' AND `+ownsLease,
    {...lease, ':keys':JSON.stringify(stale), ':now':now});
  return added + await publishCards(db,cards,now,guard);
}
