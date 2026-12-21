import { card, fa, numeric } from '../../tgcloud/lib/questionFactory.js';
import { season } from './league.js';

const cup = 'https://github.com/jfjelstul/worldcup/blob/35a8667f518b07469182ae16d35574dd0e7a00fb/data-csv/';
const position = {GK:'دروازه‌بان',DF:'مدافع',MF:'هافبک',FW:'مهاجم'};
export function* cupCards({players,bosses}) {
  const category = team => team==='ایران'?'iran_football':'europe_football';
  const world = year => 'جام جهانی '+fa(year);
  for(const [i,[year,team,name,number,role]] of players.entries()) {
    const title = 'در فهرست '+team+' برای '+world(year);
    const roster = players.filter(p=>p[0]===year && p[1]===team);
    if(roster.filter(p=>p[3]===number).length!==1 || !position[role]) throw Error(name);
    const ctx = key=>({key:'wc:'+i+':'+key,source:cup+'squads.csv',category:category(team)});
    const explanation = name+' با شمارهٔ '+fa(number)+' به عنوان '+position[role]+' در فهرست '+team+' ثبت شد.';
    if(i%2) yield card(ctx('shirt'),'shirt','hard',title+'، شمارهٔ پیراهن '+name+' چند بود؟',fa(number),
      numeric(number,name,1,Math.max(...roster.map(p=>p[3]))),explanation);
    else yield card(ctx('player'),'player','medium',title+'، پیراهن شمارهٔ '+fa(number)+' به چه کسی رسید؟',name,
      roster.map(p=>p[2]),explanation);
    yield card(ctx('position'),'position','easy',title+'، پست ثبت‌شدهٔ '+name+' چه بود؟',
      position[role],Object.values(position),explanation);
    if(team!=='ایران') yield card(ctx('country'),'country','easy',name+' در فهرست کدام تیم ملی در '+world(year)+' بود؟',
      team,players.filter(p=>p[0]===year && p[1]!=='ایران').map(p=>p[1]),explanation);
    const absent = players.filter(p=>p[1]===team && !roster.some(r=>r[2]===p[2]));
    // Only the Iranian rosters contain every shirt number.
    if(team==='ایران' && i%4===0) yield card(ctx('squad'),'squad','medium',
      'کدام بازیکن در فهرست ایران برای '+world(year)+' حضور داشت؟',name,absent.map(p=>p[2]),explanation);
  }
  for(const [i,[year,team,boss]] of bosses.entries()){
    const ctx = key=>({key:'coach:'+i+':'+key,source:cup+'manager_appointments.csv',category:category(team)});
    const summary = boss+' در '+world(year)+' هدایت '+team+' را بر عهده داشت.';
    yield card(ctx('manager'),'manager','easy','سرمربی '+team+' در '+world(year)+' چه کسی بود؟',boss,
      bosses.filter(b=>team==='ایران'?b[1]===team:b[0]===year).map(b=>b[2]),summary);
    if(team!=='ایران')yield card(ctx('national'),'national','medium',boss+' در '+world(year)+' سرمربی کدام تیم بود؟',
      team,bosses.filter(b=>b[0]===year).map(b=>b[1]),summary);
    const squad = players.filter(p=>p[0]===year && p[1]===team);
    if(squad.length) yield card(ctx('coach-player'),'coach-player','medium','سرمربی تیم ملی '+squad[0][2]+' در '+world(year)+' چه کسی بود؟',
      boss,bosses.map(b=>b[2]),summary);
  }
}

export function* scorerCards(scorers){
  for(const [i,[edition,name,team,total]] of scorers.entries()){
    const year = 1379+edition;
    const source = 'https://raw.githubusercontent.com/Abbasmo72/PersianGulfLeagueIran-Stats/e182df7e74f7d051bd43c3b619c7bee33604ce7e/PersianGulfLeagueStatistics/'+edition+'-'+year+'-'+(year+1)+'/Persian/TopScorers.csv';
    const ctx = key=>({key:'scorer:'+i+':'+key,source,category:'iran_football'});
    const others = scorers.filter(r=>r[0]===edition);
    const title = 'در '+season(year)+' لیگ برتر ایران، ';
    const summary = title+name+' با پیراهن '+team+' '+fa(total)+' گل زد.';
    yield card(ctx('goals'),'scorer-goals','hard',title+name+' چند گل زد؟',fa(total),numeric(total,name,1),summary);
    yield card(ctx('club'),'scorer-club','easy',title+name+' برای کدام تیم گل زد؟',team,others.map(r=>r[2]),summary);
    const different = others.filter(r=>r[3]!==total);
    if(different.length>=3)yield card(ctx('count'),'scorer-count','medium',
      title+'کدام یک از این بازیکنان '+fa(total)+' گل زد؟',name,different.map(r=>r[1]),summary);
    const fewer = others.filter(r=>r[3]<total);
    if(fewer.length>=3) yield card(ctx('compare'),'scorer-compare','medium',
      title+'کدام یک از این بازیکنان بیشتر گل زد؟',name,fewer.map(r=>r[1]),summary);
  }
}
