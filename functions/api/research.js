import {
  digest, json, readJson, takeQuota
} from '../lib/http.mjs';

import {
  normalizeEvidence,
  researchPriority,
  researchRoute
} from '../lib/research-evidence.mjs';

const enabled = env =>
  env.RESEARCH_ENABLED === 'true' &&
  env.STUDIO_DB &&
  env.QUOTA_SECRET;

async function operator(request, db, now) {
  const token = request.headers
    .get('Authorization')
    ?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];

  if (!token) return null;

  return db.prepare(`
    SELECT tenant_id FROM credentials
    WHERE token_sha256=?
      AND role='operator'
      AND expires_at>?
  `).bind(await digest(token), now).first();
}

export async function onRequestGet({request, env}) {
  if (!enabled(env)) {
    return json({error:'unavailable'},503);
  }

  const db = env.STUDIO_DB;
  const now = Math.floor(Date.now()/1000);

  try {
    const actor = await operator(request,db,now);

    if (!actor) {
      return json({error:'operator required'},401);
    }

    const tenant = actor.tenant_id;

    const metrics = await db.prepare(`
      SELECT next_action, COUNT(*) count
      FROM research_evidence
      WHERE tenant_id=?
      GROUP BY next_action
    `).bind(tenant).all();

    const rows = await db.prepare(`
      SELECT r.candidate_id,r.source,r.checked_at,
        r.evidence_json,r.research_priority,
        r.next_action,c.title,c.town
      FROM research_evidence r
      JOIN commercial_candidates c
        ON c.id=r.candidate_id
        AND c.tenant_id=r.tenant_id
      WHERE r.tenant_id=?
      ORDER BY r.research_priority DESC,c.title
      LIMIT 100
    `).bind(tenant).all();

    return json({
      metrics:metrics.results,
      records:rows.results,
      outboundEnabled:false
    });

  } catch {
    return json({error:'unavailable'},503);
  }
}

export async function onRequestPost({request,env}) {
  if (!enabled(env)) {
    return json({error:'unavailable'},503);
  }

  if (request.headers.get('Origin') !==
      new URL(request.url).origin) {
    return json({error:'invalid origin'},403);
  }

  const db = env.STUDIO_DB;
  const now = Math.floor(Date.now()/1000);

  try {
    const actor = await operator(request,db,now);

    if (!actor) {
      return json({error:'operator required'},401);
    }

    const tenant = actor.tenant_id;
    const data = await readJson(request,16000);

    if (data?.action !== 'import' ||
        !Array.isArray(data.records) ||
        data.records.length < 1 ||
        data.records.length > 10) {
      return json({error:'invalid batch'},400);
    }

    if (!await takeQuota(
      db,'research-import',now,40,86400,
      tenant,env.QUOTA_SECRET,10
    )) {
      return json({error:'daily limit'},429);
    }

    const seen = new Set();
    const statements = [];

    for (const raw of data.records) {
      const record = normalizeEvidence(raw,Date.now());

      if (!record || seen.has(record.id)) {
        return json({error:'invalid evidence'},400);
      }

      seen.add(record.id);

      const candidate = await db.prepare(`
        SELECT id,title,town,source,category
        FROM commercial_candidates
        WHERE id=? AND tenant_id=?
      `).bind(record.id,tenant).first();

      if (!candidate ||
          candidate.source !== record.source ||
          candidate.title !== record.business ||
          candidate.town !== record.town ||
          candidate.category !== record.category) {
        return json({error:'candidate mismatch'},409);
      }

      statements.push(db.prepare(`
        INSERT INTO research_evidence (
          tenant_id,candidate_id,source,
          checked_at,evidence_json,
          research_priority,next_action,updated_at
        ) VALUES (?,?,?,?,?,?,?,?)
        ON CONFLICT(tenant_id,candidate_id)
        DO UPDATE SET
          source=excluded.source,
          checked_at=excluded.checked_at,
          evidence_json=excluded.evidence_json,
          research_priority=excluded.research_priority,
          next_action=excluded.next_action,
          updated_at=excluded.updated_at
        WHERE excluded.checked_at >
          research_evidence.checked_at
      `).bind(
        tenant,record.id,record.source,
        record.checkedAt,JSON.stringify(record),
        researchPriority(record),
        researchRoute(record),now
      ));
    }

    const results = await db.batch(statements);

    return json({
      processed:statements.length,
      changed:results.reduce(
        (n,r)=>n+(r.meta?.changes??0),0
      ),
      independentlyVerified:0,
      outboundEnabled:false
    });

  } catch {
    return json({error:'unavailable'},503);
  }
}
