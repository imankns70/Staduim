import { fa } from './digestCopy.js';

function escape(text) {
  return String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}
function line(x, y, text, size, width, color = '#fff', weight = 700) {
  const chars = Array.from(text);
  const length = Math.floor(width / 17);
  const clipped = chars.length > length ? chars.slice(0, length - 1).join('') + '…' : text;
  const units = Array.from(clipped).reduce((sum, c) => sum + (/[a-zA-Z]/.test(c) ? 1 : 0.68), 0);
  const fit = Math.min(size, Math.floor(width / Math.max(1, units)));
  return `<text x="${x}" y="${y}" text-anchor="middle" font-size="${fit}" font-family="Vazirmatn, Tahoma, sans-serif" font-weight="${weight}" fill="${color}">\\u200f${escape(clipped)}\\u200f</text>`;
}

export const posterHeight = count => 190 + Math.max(1, count) * 99;

export function digestPoster({ positions = [] }) {
  const lime = '#c4ff69';
  const rows = positions.map(({ rank, alias, score, total }, i) => `
    <g transform="translate(0 ${215 + i * 99})">
      <rect x="48" y="-61" width="984" height="89" rx="20" fill="#f0ffff" opacity=".06"/>
      ${line(958, 0, fa(rank), 47, 86, lime, 900)}
      ${line(612, 0, total > 1 && Array.from(alias).length > 26 ? fa(total) + ' نفر هم‌امتیاز' : alias, 45, 560)}
      ${line(187, 0, fa(score), 44, 260)}
    </g>`).join('');
  const height = posterHeight(positions.length);
  const emptyRow = positions.length ? '' : `
    <rect x="48" y="145" width="984" height="70" rx="18" fill="#f0ffff" opacity=".06"/>
    ${line(540, 190, 'هنوز امتیازی ثبت نشده', 34, 900, '#cbe4ef')}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="${height}" viewBox="0 0 1080 ${height}">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="1" y2=".75"><stop stop-color="#216879"/><stop offset="1" stop-color="#071729"/></linearGradient>
      <pattern id="stripes" patternUnits="userSpaceOnUse" width="140" height="140" patternTransform="rotate(34)"><rect width="70" height="140" fill="#fff" opacity=".024"/></pattern>
    </defs>
    <rect width="1080" height="100%" fill="url(#sky)"/>
    <rect width="1080" height="100%" fill="url(#stripes)"/>
    ${line(958, 116, 'رتبه', 34, 150, '#cbe4ef')}
    ${line(612, 116, 'شرکت‌کننده', 34, 560, '#cbe4ef')}
    ${line(187, 116, 'امتیاز', 34, 260, '#cbe4ef')}
    <path d="M52 145H1028" stroke="#acd7ed" opacity=".4" stroke-width="2"/>
    ${rows}
    ${emptyRow}
  </svg>`;
}
