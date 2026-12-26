import { fa } from './digestCopy.js';

function escape(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}
function line(x, y, text, size, width, color = '#fff', weight = 700) {
  const chars = Array.from(text);
  const length = Math.floor(width / 17);
  const clipped = chars.length > length ? chars.slice(0, length - 1).join('') + '…' : text;
  const units = Array.from(clipped).reduce((sum, c) => sum + (/[a-zA-Z]/.test(c) ? 1 : 0.68), 0);
  const fit = Math.min(size, Math.floor(width / Math.max(1, units)));
  return `<text x="${x}" y="${y}" text-anchor="middle" font-size="${fit}" font-family="Vazirmatn, Tahoma, sans-serif" font-weight="${weight}" fill="${color}">\u200f${escape(clipped)}\u200f</text>`;
}

export const posterHeight = count => 490 + count * 99;

export function digestPoster({ heading, title, subtitle, board, positions, asOf }) {
  const lime = '#c4ff69';
  const rows = positions.map(({ rank, alias, score, total }, i) => `
    <g transform="translate(0 ${455 + i * 99})">
      <rect x="48" y="-61" width="984" height="89" rx="20" fill="#f0ffff" opacity=".06"/>
      ${line(958, 0, fa(rank), 47, 86, lime, 900)}
      ${line(612, 0, total > 1 && Array.from(alias).length > 26 ? fa(total) + ' نفر هم‌امتیاز' : alias, 45, 560)}
      ${line(187, 0, fa(score), 44, 260)}
    </g>`).join('');
  const height = posterHeight(positions.length);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="${height}" viewBox="0 0 1080 ${height}">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="1" y2=".75"><stop stop-color="#216879"/><stop offset="1" stop-color="#071729"/></linearGradient>
      <pattern id="stripes" patternUnits="userSpaceOnUse" width="140" height="140" patternTransform="rotate(34)"><rect width="70" height="140" fill="#fff" opacity=".024"/></pattern>
      <radialGradient id="leather" cx=".65" cy=".22" r=".78"><stop stop-color="#fff"/><stop offset=".6" stop-color="#dcf4ed"/><stop offset="1" stop-color="#74aaa9"/></radialGradient>
      <clipPath id="ball"><circle cx="70" cy="70" r="48"/></clipPath>
    </defs>
    <rect width="1080" height="100%" fill="url(#sky)"/><rect width="1080" height="100%" fill="url(#stripes)"/>
    <g transform="translate(30 12) scale(2) rotate(-16 70 70)">
      <circle cx="70" cy="70" r="62" fill="none" stroke="${lime}" stroke-width="1.4" stroke-dasharray="28 6 3 5"/>
      <circle cx="70" cy="70" r="55" fill="none" stroke="#ffffff" opacity=".4"/>
      <circle cx="70" cy="70" r="48" fill="url(#leather)"/>
      <g clip-path="url(#ball)" fill="#0b2b3b" stroke="#0b2b3b" stroke-width="1.5">
        <path d="M70 49 89 63 82 85 58 85 51 63Z M52 22 70 34 88 22Z M22 43 41 45 36 65 19 72Z M118 43 99 45 104 65 121 72Z M25 105 43 92 60 105 54 122Z M115 105 97 92 80 105 86 122Z"/>
        <path d="M70 49V34 M51 63 41 45 M89 63 99 45 M58 85 43 92 M82 85 97 92 M60 105H80 M36 65 30 87 43 92 M104 65 110 87 97 92 M41 45 50 29 70 34 90 29 99 45" fill="none"/>
      </g>
    </g>
    ${line(675, 78, heading, 37, 700, '#d6edf2')}
    ${line(675, 184, title, 84, 700, lime, 900)}
    ${line(675, 253, subtitle, 45, 700)}
    <path d="M52 302H1028" stroke="#acd7ed" opacity=".4" stroke-width="2"/>
    ${line(685, 365, positions.length ? board : 'ستاره‌های استادیوم', 38, 657, '#cbe4ef')}
    ${positions.length ? line(187, 365, 'امتیاز', 35, 200, '#cbe4ef') : ''}
    ${rows}
    ${line(540, height - 34, 'گزارش استادیوم  |  تاریخ انتشار: ' + asOf, 30, 920, '#b6d1dd')}
  </svg>`;
}
