import {
  digest,json,readJson,takeQuota
} from '../lib/http.mjs';

import {
  normalizeCorroboration,
  summarizeCorroboration
} from '../lib/corroboration.mjs';

const enabled = env =>
  env.RESEARCH_ENABLED === 'true' &&
  env.STUDIO_DB &&
  env.QUOTA_SECRET;

const uid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function operator(request,db,now) {
  const token = request.headers
    .get('Authorization')
    ?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];

  if (!token) return null;

  return db.prepare(`
    SELECT tenant_id FROM credentials
    WHERE token_sha256=?
      AND role='operator'
      AND expires_at>?
  `).bind(await digest(token),now).first();
}

export async function onRequestGet({request,env}) {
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

    const candidate = new URL(request.url)
      .searchParams.get('candidate');

    if (!uid.test(candidate || '')) {
      return json({error:'invalid candidate'},400);
    }

    const exists = await db.prepare(`
      SELECT id FROM commercial_candidates
      WHERE id=? AND tenant_id=?
    `).bind(candidate,actor.tenant_id).first();

    if (!exists) {
      return json({error:'candidate unavailable'},404);
    }

    const rows = await db.prepare(`
      SELECT id,source_url AS sourceUrl,
        source_type AS sourceType,
        observation,observed_at AS observedAt,state
      FROM research_corroboration
      WHERE tenant_id=? AND candidate_id=?
      ORDER BY created_at DESC
      LIMIT 100
    `).bind(actor.tenant_id,candidate).all();

    const fresh = rows.results.filter(r => {
      const date = Date.parse(r.observedAt);
      return Number.isFinite(date) &&
        date <= Date.now() &&
        Date.now()-date <= 30*86400000;
    });

    return json({
      records:rows.results,
      summary:summarizeCorroboration(fresh),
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
    const data = await readJson(request,4000);

    if (!['submit','accept','reject']
      .includes(data?.action)) {
      return json({error:'invalid action'},400);
    }

    if (!uid.test(data.candidate || '')) {
      return json({error:'invalid candidate'},400);
    }

    const candidate = await db.prepare(`
      SELECT id FROM commercial_candidates
      WHERE id=? AND tenant_id=?
    `).bind(data.candidate,tenant).first();

    if (!candidate) {
      return json({error:'candidate unavailable'},404);
    }

    if (!await takeQuota(
      db,'corroboration',now,40,86400,
      tenant,env.QUOTA_SECRET,40
    )) {
      return json({error:'daily limit'},429);
    }

    if (data.action === 'submit') {
      const record = normalizeCorroboration(
        data,Date.now()
      );

      if (!record) {
        return json({error:'invalid evidence'},400);
      }

      const id = crypto.randomUUID();

      const result = await db.prepare(`
        INSERT INTO research_corroboration (
          id,tenant_id,candidate_id,source_url,
          source_type,observation,observed_at,
          state,created_at
        ) VALUES (?,?,?,?,?,?,?,'review',?)
        ON CONFLICT DO NOTHING
        RETURNING id
      `).bind(
        id,tenant,candidate.id,
        record.sourceUrl,record.sourceType,
        record.observation,record.observedAt,now
      ).first();

      if (!result) {
        return json({error:'duplicate evidence'},409);
      }

      return json({
        id,state:'review',
        independentlyVerified:false,
        outboundEnabled:false
      },201);
    }

    if (!uid.test(data.id || '') ||
        data.confirmed !== true) {
      return json({error:'confirmation required'},400);
    }

    const state = data.action === 'accept'
      ? 'accepted' : 'rejected';

    const result = await db.prepare(`
      UPDATE research_corroboration
      SET state=?
      WHERE id=? AND tenant_id=?
        AND candidate_id=? AND state='review'
      RETURNING id
    `).bind(
      state,data.id,tenant,candidate.id
    ).first();

    if (!result) {
      return json({error:'evidence unavailable'},409);
    }

    return json({
      id:data.id,state,
      independentlyVerified:false,
      outboundEnabled:false
    });

  } catch {
    return json({error:'unavailable'},503);
  }
}
