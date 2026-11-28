import { digest, json, readJson, takeQuota } from '../lib/http.mjs';

const purpose = 'marketing-email';
const consentNotice = '2026-11-marketing-email-verified-v1';
const maximumAge = 90 * 86400;
const auditAge = 365 * 86400;
const enabled = env => env.MARKETING_PRIVACY_ENABLED === 'true' && env.STUDIO_DB &&
  env.MARKETING_SUBJECT_KEY && env.QUOTA_SECRET;
const versioned = code => /^[0-9a-f]{64}$/.test(code);
const generate = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
const subjectId = (key, tenant, email) => digest(JSON.stringify([purpose, key, tenant, email]));

async function operator(request, db, now) {
  const token = request.headers.get('Authorization')?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
  if (!token) return null;
  return db.prepare("SELECT tenant_id FROM credentials WHERE token_sha256=? AND role='operator' AND expires_at>?")
    .bind(await digest(token), now).first();
}

const purge = (db, tenant, now) => [
  db.prepare('DELETE FROM marketing_consent WHERE tenant_id=? AND expires_at<=?').bind(tenant, now),
  db.prepare('DELETE FROM marketing_events WHERE tenant_id=? AND created_at<=?').bind(tenant, now - auditAge),
];

function suppression(db, tenant, subject, now) {
  return db.prepare(`INSERT INTO marketing_suppression VALUES (?,?,?,?)
    ON CONFLICT DO NOTHING`).bind(tenant, subject, purpose, now);
}

function event(db, tenant, subject, action, reference, now) {
  return db.prepare('INSERT INTO marketing_events VALUES (?,?,?,?,?,?)')
    .bind(crypto.randomUUID(), tenant, subject, action, reference, now);
}

export async function onRequestGet({ request, env }) {
  if (!enabled(env)) return json({ enabled: false });
  if (!request.headers.has('Authorization')) return json({ enabled: true, delivery: false });
  try {
    const now = Math.floor(Date.now() / 1000);
    const db = env.STUDIO_DB;
    const credential = await operator(request, db, now);
    if (!credential) return json({ error: 'operator required' }, 401);
    const tenant = credential.tenant_id;
    const results = await db.batch([
      ...purge(db, tenant, now),
      db.prepare('SELECT action,reference,created_at FROM marketing_events WHERE tenant_id=? ORDER BY created_at DESC LIMIT 100').bind(tenant),
    ]);
    return json({ enabled: true, delivery: false, events: results.at(-1).results });
  } catch {
    return json({ error: 'unavailable' }, 503);
  }
}

export async function onRequestPost({ request, env }) {
  if (!enabled(env)) return json({ error: 'unavailable' }, 503);
  const data = await readJson(request, 1400);
  if (!['withdraw', 'delete', 'consent', 'approve', 'operator-delete', 'operator-withdraw'].includes(data?.action)) return json({ error: 'invalid' }, 400);
  try {
    const db = env.STUDIO_DB;
    const now = Math.floor(Date.now() / 1000);
    if (data.action === 'withdraw' || data.action === 'delete') {
      if (typeof data.code !== 'string' || !versioned(data.code)) return json({ error: 'invalid' }, 400);
      if (!await takeQuota(db, 'privacy', now, 500, 86400, request.headers.get('CF-Connecting-IP'), env.QUOTA_SECRET, 10)) {
        return json({ error: 'quota' }, 429);
      }
      const code = await digest(data.code);
      // D1 batches are transactional. The code cannot be used for another purpose.
      const add = await db.batch([
        db.prepare(`INSERT INTO marketing_suppression (tenant_id, subject, purpose, created_at)
          SELECT tenant_id,subject,purpose,? FROM marketing_consent WHERE code_hash=? AND expires_at>?
          ON CONFLICT DO NOTHING`).bind(now, code, now),
        db.prepare(`INSERT INTO marketing_events (id,tenant_id,subject,action,reference,created_at)
          SELECT ?,tenant_id,subject,?,NULL,? FROM marketing_consent WHERE code_hash=? AND expires_at>?
          RETURNING id`).bind(crypto.randomUUID(), data.action, now, code, now),
        db.prepare('DELETE FROM marketing_consent WHERE code_hash=? AND expires_at>?').bind(code, now),
      ]);
      return json({ completed: Boolean(add[1].results?.length) });
    }

    const credential = await operator(request, db, now);
    if (!credential) return json({ error: 'operator required' }, 401);
    const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
    const reference = typeof data.reference === 'string' ? data.reference.trim() : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 ||
        !/^[A-Za-z0-9._-]{3,80}$/.test(reference) || data.verified !== true) return json({ error: 'invalid review' }, 400);
    const tenant = credential.tenant_id;
    const subject = await subjectId(env.MARKETING_SUBJECT_KEY, tenant, email);
    if (data.action === 'operator-delete' || data.action === 'operator-withdraw') {
      await db.batch([
        ...purge(db, tenant, now),
        suppression(db, tenant, subject, now),
        db.prepare('DELETE FROM marketing_consent WHERE tenant_id=? AND subject=? AND purpose=?').bind(tenant, subject, purpose),
        db.prepare('DELETE FROM leads WHERE tenant_id=? AND email=?').bind(tenant, email),
        event(db, tenant, subject, data.action === 'operator-delete' ? 'delete' : 'withdraw', reference, now),
      ]);
      return json({ completed: true });
    }
    if (data.action === 'consent') {
      if (data.notice !== consentNotice) return json({ error: 'invalid notice' }, 400);
      const code = generate();
      const [,, change] = await db.batch([
        ...purge(db, tenant, now),
        db.prepare(`INSERT INTO marketing_consent
          SELECT ?1,?2,?3,?4,?5,?6,?7,?8
          WHERE NOT EXISTS (SELECT 1 FROM marketing_suppression WHERE tenant_id=?1 AND subject=?2 AND purpose=?4)
          ON CONFLICT DO NOTHING RETURNING subject`)
          .bind(tenant, subject, await digest(code), purpose, consentNotice, reference, now, now + maximumAge),
        db.prepare(`INSERT INTO marketing_events
          SELECT ?,?,?,?,?,? WHERE changes()=1`).bind(crypto.randomUUID(), tenant, subject, 'consent', reference, now),
      ]);
      return change.results?.length ? json({ recoveryCode: code, expiresAt: now + maximumAge }, 201) : json({ error: 'already recorded or suppressed' }, 409);
    }
    const [,, approval] = await db.batch([
      ...purge(db, tenant, now),
      db.prepare(`INSERT INTO marketing_events
        SELECT ?1,?2,?3,'approve',?4,?5
        WHERE EXISTS (SELECT 1 FROM marketing_consent WHERE tenant_id=?2 AND subject=?3 AND purpose=?6 AND expires_at>?5)
          AND NOT EXISTS (SELECT 1 FROM marketing_suppression WHERE tenant_id=?2 AND subject=?3 AND purpose=?6)
        RETURNING id`).bind(crypto.randomUUID(), tenant, subject, reference, now, purpose),
    ]);
    return approval.results?.length ? json({ approvedDraft: true, delivery: false }) : json({ error: 'active consent required' }, 409);
  } catch {
    return json({ error: 'unavailable' }, 503);
  }
}
