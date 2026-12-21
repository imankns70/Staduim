import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { boards } from '../tgcloud/lib/publication.js';
import { renderPoster } from './posters.js';

function validSnapshot({ date, tables } = {}) {
  const validDate = (n) => Number.isSafeInteger(n) && n > 0 && n < 8640000000000000;
  return (
    validDate(date) &&
    Array.isArray(tables) &&
    tables.length === boards.length &&
    tables.every(
      ({ start, end, rows }) =>
        validDate(start) &&
        validDate(end) &&
        start < end &&
        Array.isArray(rows) &&
        rows.length <= 10 &&
        rows.every(
          ({ alias, rank, score, weekPoints, change }, i) =>
            Number.isSafeInteger(weekPoints) &&
            (change === null || Number.isSafeInteger(change)) &&
            typeof alias === 'string' &&
            alias.length <= 100 &&
            Number.isSafeInteger(score) &&
            score >= 0 &&
            Number.isInteger(rank) &&
            rank >= 1 &&
            rank <= i + 1,
        ),
    )
  );
}

// This process has no access to Telegram credentials or the database.
export function createPosterService(secret) {
  if (!/^[a-zA-Z0-9_-]{32,128}$/.test(secret ?? '')) throw new Error('Set POSTER_SECRET');
  const expected = Buffer.from('Bearer ' + secret);
  return createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const fail = (code) => res.writeHead(code).end();
    if (req.method !== 'POST' || req.url !== '/album') return fail(404);
    const auth = Buffer.from(req.headers.authorization ?? '');
    if (auth.length !== expected.length || !timingSafeEqual(auth, expected)) return fail(401);
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        size += chunk.length;
        if (size > 32768) return fail(413);
        chunks.push(chunk);
      }
      const snapshot = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (!validSnapshot(snapshot)) return fail(400);
      const images = boards.map((_, i) => renderPoster(snapshot, i).toString('base64'));
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(images));
    } catch (error) {
      fail(error instanceof SyntaxError || error instanceof TypeError ? 400 : 500);
    }
  });
}

if (import.meta.main) {
  createPosterService(process.env.POSTER_SECRET).listen(Number(process.env.PORT ?? 3100), '0.0.0.0');
}
