import { useState, type ReactNode } from 'react';
import { Shirt } from 'lucide-react';
import type { ScheduledPrediction } from '../api/contracts';

export function TeamLogo({ url }: { url: string | null }) {
  const [failed, setFailed] = useState<string>();
  if (!url || failed === url) return <Shirt aria-hidden="true"/>;
  return <img className="team-logo" alt="" src={url} loading="lazy" width={46} height={46}
    referrerPolicy="no-referrer" onError={() => setFailed(url)}/>;
}

export function MatchTeams({ match, children = 'مقابل' }: {
  match: Pick<ScheduledPrediction, 'homeTeam' | 'awayTeam' | 'homeLogo' | 'awayLogo'>; children?: ReactNode;
}) {
  return <strong className="teams">
    <span><TeamLogo url={match.homeLogo}/>{match.homeTeam}</span>
    {children}
    <span><TeamLogo url={match.awayLogo}/>{match.awayTeam}</span>
  </strong>;
}
