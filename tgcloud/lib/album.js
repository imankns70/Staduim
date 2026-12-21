import { boards, formatDate, entryLink } from './publication.js';

export const POSTER_CONFIG_KEY = 'stadium:poster-service';

// Serverless fetch exposes text/JSON. Decode the renderer's two base64 PNGs
// without depending on Node Buffer or browser globals.
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const digits = new Uint8Array(128);
for (let i = 0; i < alphabet.length; i++) digits[alphabet.charCodeAt(i)] = i;

function decodePng(data) {
  if (
    typeof data !== 'string' ||
    !data.startsWith('iVBORw0KGgo') ||
    data.length > 4000000 ||
    data.length % 4 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(data)
  )
    throw new Error('Invalid poster');
  const bytes = new Uint8Array((data.length / 4) * 3 - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0));
  for (let i = 0, j = 0; i < data.length; i += 4) {
    const value =
      (digits[data.charCodeAt(i)] << 18) |
      (digits[data.charCodeAt(i + 1)] << 12) |
      (digits[data.charCodeAt(i + 2)] << 6) |
      digits[data.charCodeAt(i + 3)];
    bytes[j++] = value >> 16;
    bytes[j++] = value >> 8;
    bytes[j++] = value;
  }
  return bytes;
}

export async function makeAlbum(config, snapshot, fetch, InputFile) {
  const response = await fetch(config.url, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + config.secret, 'Content-Type': 'application/json' },
    body: JSON.stringify({ date: snapshot.date, tables: snapshot.tables }),
  });
  if (!response.ok) throw new Error('Poster renderer unavailable');
  const images = await response.json();
  if (!Array.isArray(images) || images.length !== boards.length) throw new Error('Incomplete album');
  const media = images.map((data, i) => ({
    type: 'photo',
    media: new InputFile(decodePng(data), 'stadium-' + i + '.png', { type: 'image/png' }),
  }));
  media[0].caption =
    '🏆 قهرمانان استادیوم · ' +
    formatDate(snapshot.date) +
    '\n' +
    boards.map((board) => board.icon + ' ' + board.title).join('\n') +
    entryLink(snapshot);
  return media;
}
