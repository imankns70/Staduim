import { readFileSync, writeFileSync } from 'node:fs';
import { leagueCards } from './league.js';
import { cupCards, scorerCards } from './people.js';
import { shuffled } from '../../tgcloud/lib/questionFactory.js';

const dir = new URL('../../data/questions/',import.meta.url);
const read = name=>JSON.parse(readFileSync(new URL(name+'.json',dir),'utf8'));
const seasons = [...read('iran'),...read('europe')];
const pools = [...cupCards(read('worldcup')), ...scorerCards(read('scorers'))];
for(const season of seasons) pools.push(...leagueCards(season));
const selected = [];
const prompts = new Set(), keys = new Set();
const categories = ['iran_football','europe_football'];
const bank = new Map();
for(const q of shuffled(pools,'stadium-v1')){
  const prompt = q.questionText.replace(/[\s\u200c]/g,'');
  if(prompts.has(prompt))continue;
  prompts.add(prompt);
  if(keys.has(q.key))throw Error(q.key);
  keys.add(q.key);
  const k = [q.category,q.difficulty,q.template].join('/');
  if(!bank.has(k))bank.set(k,[]);
  bank.get(k).push(q);
}
for (const category of categories) {
  for(const [difficulty,count] of [['easy',2000],['medium',2000],['hard',1000]]){
    const groups = [...bank].filter(([k])=>k.startsWith(category+'/'+difficulty+'/')).map(([,rows])=>rows);
    let remaining = count;
    while(remaining>0){
      const before = remaining;
      for(const rows of groups)if(remaining && rows.length){selected.push(rows.pop());remaining--;}
      if(remaining===before)throw Error(category+'/'+difficulty+' short '+remaining);
    }
  }
}
const totals = {};
for(const q of selected) totals[q.template]=(totals[q.template]??0)+1;
if(Object.keys(totals).length!==100) throw Error('Expected 100 templates, found '+Object.keys(totals).length);
// Compact reserve of matches not used in the initial bank. Only facts, no answers in the client.
const used = new Set(selected.map(q=>q.key));
const reserve = { seasons: {}, iran_football: [], europe_football: [] };
for (const {id,league,year,teams,games,source} of seasons) {
  reserve.seasons[id] = { league,year,teams,source };
  const rows = reserve[id.startsWith('ir')?'iran_football':'europe_football'];
  for(const [i,j,h,a] of games) if (!used.has(id+':game:'+i+':'+j)) rows.push([id,i,j,h,a]);
}
for(const cat of categories) {
  reserve[cat] = shuffled(reserve[cat],cat).slice(0,1200);
  if(reserve[cat].length!==1200) throw Error('Insufficient reserve');
}
const files = {
  'reserve.json':JSON.stringify(reserve)+'\n',
  'bank.jsonl':shuffled(selected,'bank').map(row=>JSON.stringify(row)+'\n').join(''),
  'templates.json':JSON.stringify(Object.keys(totals).sort().map(id=>({
    id, count:totals[id], example:selected.find(q=>q.template===id).questionText,
  })),null,2)+'\n',
};
for (const [file,body] of Object.entries(files)) {
  const url = new URL(file,dir);
  if(process.argv.includes('--check')){
    if(body!==readFileSync(url,'utf8').replaceAll('\r\n','\n'))throw Error(file+' needs a rebuild');
  } else writeFileSync(url,body);
}
console.log(selected.length,'questions,',Object.keys(totals).length,'templates');
