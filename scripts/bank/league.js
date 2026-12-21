import { card, fa, hash, matchCard, numeric, shuffled } from '../../tgcloud/lib/questionFactory.js';

export const season = year => 'فصل ' + fa(year) + ' تا ' + fa(year+1);
const win = (x,y) => +(x > y);
const draw = (x,y) => +(x === y);
const points = (x,y) => 3 * win(x,y) + draw(x,y);

function pairCard(ctx,title,home,away,h,a,x,y) {
  // Reverse fixture has away as host.
  const metrics = [
    ['goals','در مجموع چند گل به ثمر رسید',h+a+x+y],
    ['scored','تیم ' + home + ' چند گل زد',h+y],
    ['margin','اختلاف مجموع گل‌های دو تیم چند بود',Math.abs(h+y-a-x)],
    ['points','تیم ' + home + ' از این دو بازی چند امتیاز گرفت',points(h,a)+points(y,x)],
    ['hosts','میزبان‌ها در مجموع چند گل زدند',h+x],
    ['guests','تیم‌های مهمان در مجموع چند گل زدند',a+y],
    ['results','نوع نتایج',6-draw(h,a)-draw(x,y)],
    ['scorers','تیم‌های گلزن',null],
  ];
  const i = hash(ctx.key) % metrics.length;
  const [id,q,n] = metrics[i];
  const explain = 'نتایج دو دیدار به ترتیب میزبان و مهمان، ' + home + ' ' + fa(h) + ' – ' + fa(a) +
    ' ' + away + ' و ' + away + ' ' + fa(x) + ' – ' + fa(y) + ' ' + home + '.';
  const prompt = title + '، در دو بازی رفت و برگشت ' + home + ' و ' + away + '، ' + q + '؟';
  if (i===7) {
    const choices = ['فقط '+home+' گل زد','فقط '+away+' گل زد','هر دو تیم گل زدند','هیچ‌کدام گل نزدند'];
    return card(ctx,'pair-scorers','easy',title+'، در مجموع دو بازی '+home+' و '+away+' کدام تیم‌ها گل زدند؟',
      choices[h+y ? (a+x ? 2 : 0) : (a+x ? 1 : 3)],choices,explain);
  }
  if (i===6) {
    const choices = ['دو برد میزبان‌ها','دو برد مهمان‌ها','دو تساوی','یک تساوی و یک برد','یک برد خانگی و یک برد خارج از خانه'];
    const answer = n===4?2:n===5?3:h>a&&x>y?0:h<a&&x<y?1:4;
    return card(ctx,'pair-results','medium',title+'، دو بازی '+home+' و '+away+' چطور تمام شد؟',choices[answer],choices,explain);
  }
  return card(ctx,'pair-'+id,i===3?'medium':'hard',prompt,fa(n),
    i===3 ? ['۰','۱','۲','۳','۴','۶'] : numeric(n,ctx.key),explain);
}

// Each metric supports three tasks: count, identify from value, compare four teams.
export const metrics = [
  ['wins','برد',win], ['losses','شکست',(x,y)=>win(y,x)], ['draws','تساوی',draw],
  ['for','گل زده',x=>x], ['against','گل خورده',(_,y)=>y],
  ['clean','کلین‌شیت',(_,y)=>+(y===0)], ['blank','بازی بدون گل زده',x=>+(x===0)],
  ['scoreless','تساوی بدون گل',(x,y)=>+(x+y===0)],
  ['both','بازی با گلزنی هر دو تیم',(x,y)=>+(x>0&&y>0)],
  ['big','برد با اختلاف حداقل سه گل',(x,y)=>+(x-y>=3)],
  ['close','برد با اختلاف یک گل',(x,y)=>+(x-y===1)],
  ['narrow','شکست با اختلاف یک گل',(x,y)=>+(y-x===1)],
  ['shut','برد بدون گل خورده',(x,y)=>+(x>0&&y===0)],
  ['thriller','بازی با مجموع حداقل چهار گل',(x,y)=>+(x+y>=4)],
  ['three','بازی با حداقل سه گل زده',(x)=>+(x>=3)],
  ['unbeaten','بازی بدون شکست',(x,y)=>+(x>=y)],
  ...['home','away'].flatMap((side,i)=>[
    ['wins','برد',win],['draws','تساوی',draw],['for','گل زده',x=>x],['against','گل خورده',(_,y)=>y],
  ].map(([id,label,fn])=>[side+'-'+id,label,fn,i?'خارج از خانه':'خانگی'])),
];

export function* leagueCards({ id,year,league,teams,games,source }) {
  const title = 'در '+season(year)+' '+league;
  const category = id.startsWith('ir') ? 'iran_football' : 'europe_football';
  const ctx = key => ({key:id+':'+key,source,category});
  const all = new Map();
  if (new Set(teams).size !== teams.length || games.length !== teams.length*(teams.length-1)) throw Error(id);
  for (const [i,j,h,a] of games) {
    const key = i+':'+j;
    if (i===j || all.has(key) || !teams[i] || !teams[j]) throw Error(id+key);
    all.set(key,[h,a]);
    yield matchCard(ctx('game:'+key), title,teams[i],teams[j],h,a);
  }
  for(const [i,j,h,a] of games) if(i<j) yield pairCard(ctx('pair:'+i+':'+j),title,teams[i],teams[j],h,a,...all.get(j+':'+i));
  for (const [metric,label,fn,venue] of metrics) {
    const prefix = title + (venue ? '، فقط در بازی‌های '+venue : '') + '، ';
    const values = teams.map((team,index) => {
      let value = 0;
      for(const [i,j,h,a] of games) {
        if(i===index && venue!=='خارج از خانه') value+=fn(h,a);
        if(j===index && venue!=='خانگی') value+=fn(a,h);
      }
      return {team,value};
    });
    for (const [index,{team,value}] of values.entries()) {
      const key = ctx(metric+':'+index);
      const explain = prefix+team+' '+fa(value)+' '+label+' داشت.';
      const counts = [...new Set(values.map(v=>v.value))];
      if(counts.length>=4) yield card(key,'count-'+metric,'hard',prefix+team+' چند '+label+' داشت؟',
        fa(value),counts.map(fa),explain);
      const others = values.filter(v=>v.value!==value).map(v=>v.team);
      if(others.length>=3) yield card(ctx('which:'+metric+':'+index),'which-'+metric,'medium',
        prefix+'کدام یک از این تیم‌ها '+fa(value)+' '+label+' داشت؟',team,others,explain);
    }
    for (const direction of [1,-1]) {
      const sorted = shuffled(values,id+metric).sort((a,b)=>direction*(b.value-a.value));
      const [best] = sorted;
      const others = sorted.filter(r=>r.value!==best.value);
      if (others.length<3) continue;
      const selected = [best,...shuffled(others,id+metric+direction).slice(0,3)];
      yield card(ctx('compare:'+metric+':'+(direction>0?'max':'min')),'compare-'+metric,'easy',
        prefix+'کدام تیم از بین این چهار تیم '+(direction>0?'بیشترین':'کمترین')+' تعداد '+label+' را داشت؟',
        best.team, selected.map(x=>x.team),label+' در این مقایسه، '+selected.map(x=>x.team+' '+fa(x.value)).join('، ')+'.');
    }
  }
}
