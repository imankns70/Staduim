// Deterministic output for an immutable fact key. The game independently shuffles choices per run.
export const fa = n => String(n).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]);
export function hash(key) {
  let n = 2166136261;
  for (const c of key) n = Math.imul(n ^ c.codePointAt(0), 16777619);
  return n >>> 0;
}
export function shuffled(values, seed) {
  const copy = [...values];
  let n = hash(seed);
  for (let i = copy.length - 1; i > 0; i--) {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
    const j = Math.floor(n / 4294967296 * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function numeric(value, key, min = 0, max = Infinity) {
  const start = Math.min(max - 3, Math.max(min, value - hash(key) % 4));
  return [0,1,2,3].map(i => fa(start + i));
}

export function validateCard(card) {
  const normalize = s => s.normalize('NFKC').replaceAll('ي','ی').replaceAll('ك','ک').replace(/[\s\u200c]/g,'').toLowerCase();
  const valid = s => typeof s === 'string' && s.trim() && s.length <= 500 &&
    !/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]|undefined|NaN/.test(s);
  if (!card || !Array.isArray(card.options) || !valid(card.key) || !valid(card.template) ||
      !['iran_football','europe_football','football_knowledge'].includes(card.category) ||
      !['easy','medium','hard'].includes(card.difficulty) ||
      !/^[a-z0-9:-]{3,100}$/.test(card.key) || !/^[a-z0-9-]+$/.test(card.template) ||
      ![card.questionText,card.source,card.explanation,...card.options].every(valid) ||
      !card.questionText.endsWith('؟') || !/^https:\/\/[^\s]+$/.test(card.source) ||
      card.options.length !== 4 || new Set(card.options.map(normalize)).size !== 4 ||
      !['A','B','C','D'].includes(card.correctOption)) throw Error('Invalid bank entry ' + card?.key);
  return card;
}

export function card(context, template, difficulty, questionText, answer, choices, explanation) {
  const { key, category, source } = context;
  const alternatives = shuffled(new Set(choices.filter(x => x !== answer)), key + ':other').slice(0, 3);
  const options = shuffled([answer, ...alternatives], key + ':order');
  return validateCard({ key, template, category, difficulty, questionText, options,
    correctOption: 'ABCD'[options.indexOf(answer)], explanation, source });
}

const result = (h,a) => h === a ? 'تساوی ' + fa(h) + ' بر ' + fa(a) :
  'برد ' + fa(Math.max(h,a)) + ' بر ' + fa(Math.min(h,a)) + (h > a ? ' میزبان' : ' مهمان');

export const matchTemplates = ['score','home-goals','away-goals','total-goals','margin','outcome','scorers','shutout'];

export function matchCard(context, title, home, away, h, a, type = hash(context.key) % 8) {
  if (!home || !away || home === away || ![h,a].every(x => Number.isInteger(x) && x >= 0 && x <= 30)) throw Error('Invalid match');
  const label = title + '، در بازی خانگی ' + home + ' مقابل ' + away;
  const score = result(h,a);
  const summary = 'نتیجهٔ نهایی بازی به میزبانی ' + home + '، ' + home + ' ' + fa(h) + ' – ' + fa(a) + ' ' + away + '.';
  const make = (q, answer, choices, difficulty = 'medium') =>
    card(context, matchTemplates[type], difficulty, label + '، ' + q + '؟', answer, choices, summary);
  const count = (q,n) => make(q,fa(n),numeric(n,context.key));
  switch (type) {
    case 0: return make('نتیجه چه بود', score, [result(a,h),result(h+1,a),result(h,a+1),result(h+1,a+1)],'hard');
    case 1: return count('میزبان چند گل زد',h);
    case 2: return count('مهمان چند گل زد',a);
    case 3: return count('در مجموع چند گل به ثمر رسید',h+a);
    case 4: return count('اختلاف گل دو تیم چند بود',Math.abs(h-a));
    case 5: return make('کدام توصیف درست است',
      h===a ? (h ? 'تساوی با گل' : 'تساوی بدون گل') : h>a ? 'برد میزبان' : 'برد مهمان',
      ['تساوی با گل','تساوی بدون گل','برد میزبان','برد مهمان'],'easy');
    case 6: return make('کدام تیم‌ها گل زدند',h&&a?'هر دو تیم':h?'فقط میزبان':a?'فقط مهمان':'هیچ‌کدام',
      ['هر دو تیم','فقط میزبان','فقط مهمان','هیچ‌کدام'],'easy');
    case 7: return make('کدام تیم‌ها گل نخوردند',h&&a?'هیچ‌کدام':h?'فقط میزبان':a?'فقط مهمان':'هر دو تیم',
      ['هر دو تیم','فقط میزبان','فقط مهمان','هیچ‌کدام'],'easy');
    default: throw Error('Unknown template');
  }
}
