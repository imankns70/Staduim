import { Stars } from './GameArt';
import { dailyStars } from '../pages/gameplay';

export function DailyRecords({ dailyScore }: { dailyScore: number }) {
  return <div className="row"><strong>رکورد امروز</strong><Stars count={dailyStars(dailyScore)}/></div>;
}
