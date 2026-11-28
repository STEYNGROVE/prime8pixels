export const json = (data, status = 200) => Response.json(data, {
  status,
  headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
});

export async function readJson(request, limit) {
  if (request.headers.get('origin') !== new URL(request.url).origin ||
      request.headers.get('content-type')?.split(';')[0] !== 'application/json' ||
      !request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let source = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        return null;
      }
      source += decoder.decode(value, { stream: true });
    }
    return JSON.parse(source + decoder.decode());
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export async function digest(value) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function takeQuota(db, key, now, max, windowSeconds, ip, secret, ipMax = max) {
  if (!ip || !secret) return false;
  const bucket = Math.floor(now / windowSeconds) * windowSeconds;
  const insert = db.prepare(`
    INSERT INTO quota (scope, bucket, hits) VALUES (?1, ?2, 1)
    ON CONFLICT (scope, bucket) DO UPDATE SET hits = hits + 1 WHERE hits < ?3
    RETURNING hits
  `);
  const identifier = await digest(JSON.stringify([secret, bucket, ip]));
  const [visitor, global] = await db.batch([
    insert.bind(key + ':' + identifier, bucket, ipMax),
    db.prepare(`
      INSERT INTO quota (scope, bucket, hits)
      SELECT ?1, ?2, 1 WHERE changes() = 1
      ON CONFLICT (scope, bucket) DO UPDATE SET hits = hits + 1 WHERE hits < ?3
      RETURNING hits
    `).bind(key, bucket, max),
    db.prepare('DELETE FROM quota WHERE bucket < ?').bind(now - 86400),
  ]);
  return Boolean(visitor.results?.length && global.results?.length);
}
