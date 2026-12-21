import { Resvg } from '@resvg/resvg-js';
import { createRequire } from 'node:module';
import { boards, formatDate } from '../tgcloud/lib/publication.js';

const resolve = createRequire(import.meta.url).resolve;
const fontFiles = ['500Medium', '700Bold', '900Black'].map((weight) =>
  resolve('@expo-google-fonts/vazirmatn/' + weight + '/Vazirmatn_' + weight + '.ttf'),
);

function escapeXml(text) {
  return String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function label(name, limit) {
  const chars = Array.from(name);
  return chars.length > limit ? chars.slice(0, limit - 1).join('') + '…' : name;
}

export function posterSvg({ date: published, tables }, index) {
  const { title, accent } = boards[index];
  const { start, end, rows } = tables[index];
  // Short tables have room to show the podium names again at a larger width.
  const list = rows.length <= 7 ? rows : rows.slice(3);
  const spacing = Math.min(115, Math.floor(504 / Math.max(1, list.length)));
  const date = '\u200f' + formatDate(start) + ' تا ' + formatDate(end - 1);

  const fa = (n) => String(n).replace(/\d/g, (c) => '۰۱۲۳۴۵۶۷۸۹'[c]);
  const txt = (x, y, t, size, color = '#fff', weight = 700, anchor = 'middle') =>
    `<text x="${x}" y="${y}" fill="${color}" font-size="${size}" font-weight="${weight}" font-family="Vazirmatn" text-anchor="${anchor}">${escapeXml(t)}</text>`;
  const rep = (count, fn) => Array.from({ length: count }, (_, i) => fn(i)).join('');
  const light = `<g transform="translate(22 134) rotate(17)"><rect width="210" height="65" rx="8" fill="#172439" stroke="#64788a" stroke-width="3"/>${rep(24, (i) => `<rect x="${9 + (i % 8) * 24.5}" y="${8 + Math.floor(i / 8) * 17}" width="19" height="12" rx="3" fill="#eeffff"/>`)}<path d="M0 64H210L550 420H190Z" fill="url(#beam)"/><ellipse cx="106" cy="33" rx="200" ry="104" fill="url(#shine)"/></g>`;
  const medal = (i, x, y) => {
    if (!rows[i]) return '';
    const { rank, score, alias } = rows[i];
    const tone = ['#ffd76c', '#e2edff', '#ffa675'][rank - 1];
    return `<g transform="translate(${x} ${y})">
 <rect x="-151" width="302" height="${650 - y}" rx="30" fill="#101c2c" stroke="${tone}" stroke-opacity=".48" stroke-width="2"/>
 <rect x="-151" width="302" height="${650 - y}" rx="30" fill="url(#tint${rank - 1})"/>
 <path d="M-47 -1H47" stroke="${tone}" stroke-width="6" stroke-linecap="round"/>
 <g transform="translate(0 ${rank === 1 ? 77 : 44})">
 ${rank === 1 ? `<path d="M-36 -64L-46 -100 -18 -85 0 -111 18 -85 46 -100 36 -64Z" fill="url(#metal0)"/><path d="M-32 -57H32" stroke="#ffda79" stroke-width="5"/>` : ''}
 ${[1, -1].map((d) => `<g transform="scale(${d} 1)" fill="${tone}">${rep(6, (j) => `<g transform="rotate(${j * 16 - 14}) translate(65 0)"><path d="M0 10Q-13 3 -8 -9Q0 -5 0 10M1 10Q2 -4 13 -7Q13 4 1 10"/></g>`)}</g>`).join('')}
 <circle r="49" fill="url(#metal${rank - 1})"/><circle r="41" fill="none" stroke="#111827" stroke-opacity=".4" stroke-width="2"/>
 ${txt(0, 19, fa(rank), 56, '#182031', 900)}</g>
 ${txt(0, rank === 1 ? 181 : 147, label(alias, 12), Array.from(alias).length > 8 ? 26 : 38, 'white', 850)}
 ${txt(0, rank === 1 ? 237 : 203, fa(score), score > 999999 ? 26 : 44, tone, 900)}
 </g>`;
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350">
<defs>

<radialGradient id="sky" cx="50%" cy="36%" r="62%"><stop stop-color="${accent}" stop-opacity=".46"/><stop offset="1" stop-color="${accent}" stop-opacity="0"/></radialGradient>
<linearGradient id="beam" x2="0" y2="1"><stop stop-color="#fff" stop-opacity=".23"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
<radialGradient id="shine"><stop stop-color="white" stop-opacity=".76"/><stop offset="1" stop-color="white" stop-opacity="0"/></radialGradient>
${['#ffcb49', '#bbd5ed', '#e78759'].map((c, i) => `<linearGradient id="metal${i}" x2=".8" y2="1"><stop stop-color="#fffcf0"/><stop offset=".45" stop-color="${c}"/><stop offset=".72" stop-color="#fff" stop-opacity=".85"/><stop offset="1" stop-color="${c}"/></linearGradient><linearGradient id="tint${i}" x2="0" y2="1"><stop stop-color="${c}" stop-opacity=".25"/><stop offset="1" stop-color="${c}" stop-opacity=".02"/></linearGradient>`).join('')}
</defs>
<rect width="1080" height="1350" fill="#09121f"/>
<rect width="1080" height="780" fill="url(#sky)"/>
<path d="M0 270Q540 475 1080 270V650H0Z" fill="#071325" opacity=".65"/>
${rep(11, (i) => `<path d="M-20 ${272 + i * 16}Q540 ${484 + i * 11} 1100 ${272 + i * 16}" fill="none" stroke="${i % 4 ? '#cedcfb' : accent}" stroke-width="${i % 4 ? 4 : 6}" stroke-dasharray="${i % 4 ? '3 7' : '160 5'}" opacity="${i % 4 ? 0.25 : 0.63}"/>`)}
${light}<g transform="translate(1080 0) scale(-1 1)">${light}</g>
<rect x="52" y="41" width="206" height="51" rx="25" fill="${accent}" fill-opacity=".12" stroke="${accent}" stroke-opacity=".5"/>
${txt(155, 76, 'رتبه‌بندی', 27, accent)}
<g transform="translate(970 36)"><path d="M28 0L56 11V33Q55 52 28 65Q1 52 0 33V11Z" fill="${accent}"/><path d="M38 15L17 23 38 38 18 46" fill="none" stroke="#09121f" stroke-width="7"/></g>
${txt(952, 83, 'استادیوم', 42, '#fff', 900, 'end')}
${txt(540, 198, title, 68, '#fff', 900)}
${txt(540, 260, date, 28, accent, 700)}
<path d="M215 248H275M805 248H865" stroke="${accent}" stroke-width="3"/>

${
  rows.length
    ? `
${medal(1, rows.length === 2 ? 708 : 870, rows[1]?.rank === 1 ? 374 : 414)}
${medal(2, 210, rows[2]?.rank === 1 ? 374 : 414)}
${medal(0, rows.length === 2 ? 372 : 540, 374)}
${txt(942, 710, 'رتبه', 29, accent)}${txt(824, 710, 'بازیکن', 29, accent, 700, 'end')}${txt(148, 710, 'امتیاز', 29, accent)}
${rep(
  list.length,
  (
    j,
  ) => `<g transform="translate(0 ${736 + spacing * j})"><rect x="52" width="976" height="${spacing - 9}" rx="15" fill="${j % 2 ? '#111e2e' : '#192738'}"/>
<g transform="translate(0 ${(spacing - 72) / 2})">${txt(942, 46, fa(list[j].rank), 34, list[j].rank <= 3 ? '#ffd76c' : '#c7d6e8', 700)}<path d="M871 15V50" stroke="#354254" stroke-width="2"/>
${txt(824, 46, label(list[j].alias, 25), list[j].alias.length > 18 ? 25 : 34, '#f3f6ff', 650, 'end')}${txt(148, 46, fa(list[j].score), list[j].score > 999999 ? 24 : 35, 'white', 850)}</g></g>`,
)}
`
    : `
<g stroke="${accent}" stroke-width="5" fill="none" opacity=".8">
 <rect x="295" y="498" width="490" height="300" rx="14"/>
 <circle cx="540" cy="648" r="67"/><circle cx="540" cy="648" r="5"/>
 <path d="M540 498V798M295 564H380V732H295M785 564H700V732H785"/>
</g>
${txt(540, 924, 'هنوز امتیازی ثبت نشده است', 46)}
${txt(540, 998, 'اولین امتیاز این دوره را بگیر!', 36, accent)}
`
}
<path d="M53 1256H1027" stroke="${accent}" opacity=".36" stroke-width="2"/>
${txt(1027, 1311, 'آخرین به‌روزرسانی  •  ' + formatDate(published), 26, '#b3c5d9', 500, 'end')}
${txt(52, 1311, 'فوتبال ایران و اروپا', 27, accent, 800, 'start')}
</svg>`;
}

export function renderPoster(snapshot, index) {
  const svg = posterSvg(snapshot, index);
  return new Resvg(svg, { font: { fontFiles, loadSystemFonts: false, defaultFontFamily: 'Vazirmatn' } })
    .render()
    .asPng();
}
