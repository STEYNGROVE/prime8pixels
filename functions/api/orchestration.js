import { prepareCertificationTask } from '../lib/orchestration-certification.mjs';
import { certificationActive } from '../lib/specialist-catalog.mjs';
import { renewApproval } from '../lib/orchestration-renewal.mjs';
import {
  digest,json,readJson,takeQuota
} from '../lib/http.mjs';

import {
  createRun,loadRun
} from '../lib/orchestration-store.mjs';

import {
  validateHandoff
} from '../lib/orchestration-handoff.mjs';

const enabled = env => Boolean(
  env.ORCHESTRATION_ENABLED==='true' &&
  env.STUDIO_DB &&
  env.QUOTA_SECRET
);

const uid = value =>
  typeof value==='string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    .test(value);

async function operator(request,db,now) {
  const token = request.headers
    .get('Authorization')
    ?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];

  if (!token) return null;

  return db.prepare(`
    SELECT tenant_id
    FROM credentials
    WHERE token_sha256=?
      AND role='operator'
      AND expires_at>?
  `).bind(
    await digest(token),now
  ).first();
}

export async function onRequestGet({
  request,env
}) {
  if (!enabled(env)) {
    return json({error:'unavailable'},503);
  }

  try {
    const db = env.STUDIO_DB;
    const now = Math.floor(Date.now()/1000);

    const actor = await operator(
      request,db,now
    );

    if (!actor) {
      return json({
        error:'operator required'
      },401);
    }

    const tenant = actor.tenant_id;

    const id = new URL(request.url)
      .searchParams.get('id');

    if (id) {
      if (!uid(id)) {
        return json({error:'invalid id'},400);
      }

      const result = await loadRun(
        db,tenant,id
      );

      if (!result) {
        return json({
          error:'run unavailable'
        },404);
      }

      const evidence = await db.prepare(`
        SELECT id,specialist,notes,source,
          public_consent,state,
          approved_at,expires_at
        FROM orchestration_evidence
        WHERE tenant_id=? AND run_id=?
        ORDER BY specialist
      `).bind(tenant,id).all();

      return json({
        ...result,
        evidence:evidence.results,
        outboundEnabled:false
      });
    }

    const rows = await db.prepare(`
      SELECT r.id,r.candidate_id,r.workflow_id,
        r.state,r.language,r.created_at,r.updated_at,c.title
      FROM orchestration_runs r
      LEFT JOIN commercial_candidates c ON c.id=r.candidate_id AND c.tenant_id=r.tenant_id
      WHERE r.tenant_id=?
      ORDER BY r.updated_at DESC,r.id
      LIMIT 60
    `).bind(tenant).all();

    return json({
      runs:rows.results,
      outboundEnabled:false,
      automaticPublication:false,
      financialTransactions:false
    });

  } catch {
    return json({error:'unavailable'},503);
  }
}

export async function onRequestPost({
  request,env
}) {
  if (!enabled(env)) {
    return json({error:'unavailable'},503);
  }

  if (request.headers.get('origin') !==
      new URL(request.url).origin) {
    return json({error:'origin denied'},403);
  }

  try {
    const db = env.STUDIO_DB;
    const now = Math.floor(Date.now()/1000);

    const actor = await operator(
      request,db,now
    );

    if (!actor) {
      return json({
        error:'operator required'
      },401);
    }

    const data = await readJson(
      request,6000
    );

    if (!data || ![
      'create','submit-evidence',
      'approve-evidence','revoke-evidence','renew-evidence',
      'pause','resume','prepare-certification'
    ].includes(data.action)) {
      return json({error:'invalid action'},400);
    }

    const tenant = actor.tenant_id;

    if (data.action==='prepare-certification') {
      if (!uid(data.run) || data.confirmed!==true) return json({error:'confirmation required'},400);
      if (!certificationActive(env,tenant,now)) return json({error:'certification window unavailable'},403);
      const target=await db.prepare('SELECT id FROM orchestration_runs WHERE tenant_id=? AND id=?').bind(tenant,data.run).first();
      if (!target) return json({error:'run unavailable'},404);
      if (!await takeQuota(db,'certification-prepare',now,48,86400,tenant,env.QUOTA_SECRET,48)) {
        return json({error:'quota'},429);
      }
      return json(await prepareCertificationTask(env,tenant,data.run,now));
    }

    if (!await takeQuota(
      db,'orchestration-control',
      now,120,86400,
      'orchestration:'+tenant,
      env.QUOTA_SECRET,60
    )) {
      return json({error:'quota'},429);
    }

    if (data.action==='create') {
      if (!uid(data.candidate) ||
          !uid(data.workflow) ||
          data.confirmed!==true ||
          !['en','af'].includes(data.language) ||
          typeof data.key!=='string' ||
          data.key.length<8 ||
          data.key.length>120) {
        return json({error:'invalid input'},400);
      }

      const result = await createRun(
        db,tenant,data.candidate,
        data.workflow,data.language,
        data.key,now
      );

      return json(
        result,result.duplicate?200:201
      );
    }

    if (!uid(data.run)) {
      return json({error:'invalid run'},400);
    }

    const run = await db.prepare(`
      SELECT id,state
      FROM orchestration_runs
      WHERE id=? AND tenant_id=?
    `).bind(data.run,tenant).first();

    if (!run) {
      return json({error:'run unavailable'},404);
    }

    if (['completed','failed','cancelled']
        .includes(run.state)) {
      return json({error:'terminal run'},409);
    }

    if (['pause','resume'].includes(data.action)) {
      if (data.confirmed!==true) {
        return json({
          error:'confirmation required'
        },400);
      }

      const pause = data.action==='pause';

      const result = await db.batch([
        db.prepare(`
          UPDATE orchestration_runs
          SET state=?,updated_at=?
          WHERE id=? AND tenant_id=?
            AND state=?
          RETURNING id,state
        `).bind(
          pause?'paused':'running',
          now,run.id,tenant,run.state
        ),

        db.prepare(`
          INSERT INTO orchestration_events (
            id,tenant_id,run_id,action,
            actor,detail,occurred_at
          )
          SELECT ?,?,?,?,
            'operator',?,?
          WHERE changes()=1
        `).bind(
          crypto.randomUUID(),tenant,
          run.id,data.action,
          'Operator workflow control',now
        )
      ]);

      return result[0].results.length
        ? json(result[0].results[0])
        : json({error:'state changed'},409);
    }

    if (data.action==='submit-evidence') {
      const evidence = validateHandoff(
        data.specialist,data
      );

      if (!evidence) {
        return json({
          error:'invalid evidence'
        },400);
      }

      const id = crypto.randomUUID();

      const result = await db.batch([
        db.prepare(`
          INSERT INTO orchestration_evidence (
            id,tenant_id,run_id,specialist,
            notes,source,public_consent,
            state,expires_at,
            created_at,updated_at
          )
          SELECT ?,tenant_id,run_id,specialist,
            ?,?,?,'review',?,?,?
          FROM orchestration_tasks
          WHERE tenant_id=? AND run_id=?
            AND specialist=?
            AND state='pending'
          ON CONFLICT(
            tenant_id,run_id,specialist
          ) DO NOTHING
          RETURNING id
        `).bind(
          id,evidence.notes,evidence.source,
          data.publicConsent===true?1:0,
          now+7*86400,now,now,
          tenant,run.id,data.specialist
        ),

        db.prepare(`
          INSERT INTO orchestration_events (
            id,tenant_id,run_id,action,
            actor,detail,occurred_at
          )
          SELECT ?,?,?,'evidence-submitted',
            'operator',?,?
          WHERE changes()=1
        `).bind(
          crypto.randomUUID(),tenant,run.id,
          data.specialist,now
        )
      ]);

      return result[0].results.length
        ? json({id,state:'review'},201)
        : json({
            error:'evidence or task unavailable'
          },409);
    }

    if (!uid(data.evidence) ||
        data.confirmed!==true) {
      return json({
        error:'confirmation required'
      },400);
    }


    if(data.action==='renew-evidence'){

      if(
        typeof data.evidence!=='string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
          .test(data.evidence)
      ){
        return json({
          error:'invalid evidence identifier'
        },400);
      }

      const renewal=await renewApproval(
        env,
        tenant,
        run.id,
        data.evidence,
        {
          confirmed:data.confirmed===true,
          evidenceReconfirmed:
            data.evidenceReconfirmed===true,
          publicConsent:data.publicConsent===true
        },
        now
      );

      const statuses={
        renewed:200,
        'already-valid':200,
        'not-found':404,
        'confirmation-required':400,
        'consent-required':403,
        disabled:503,
        conflict:409,
        'approval-not-renewable':409,
        'invalid-original-approval':409,
        'task-not-renewable':409,
        'invalid-evidence':400
      };

      return json(
        renewal,
        statuses[renewal.state]??503
      );
    }

    const approve =
      data.action==='approve-evidence';

    const result = await db.batch([
      db.prepare(`
        UPDATE orchestration_evidence AS e
        SET state=?,
          approved_by=CASE
            WHEN ?=1 THEN 'operator'
            ELSE approved_by
          END,
          approved_at=CASE
            WHEN ?=1 THEN ?
            ELSE approved_at
          END,
          updated_at=?
        WHERE id=? AND tenant_id=?
          AND run_id=?
          AND state IN ('review','approved')
          AND (?=0 OR (
            state='review'
            AND expires_at>?
            AND EXISTS (
              SELECT 1
              FROM orchestration_tasks t
              WHERE t.tenant_id=e.tenant_id
                AND t.run_id=e.run_id
                AND t.specialist=e.specialist
                AND t.state='pending'
            )
          ))
        RETURNING id,state
      `).bind(
        approve?'approved':'revoked',
        approve?1:0,approve?1:0,
        now,now,data.evidence,
        tenant,run.id,approve?1:0,now
      ),

      db.prepare(`
        INSERT INTO orchestration_events (
          id,tenant_id,run_id,action,
          actor,detail,occurred_at
        )
        SELECT ?,?,?,?,
          'operator',?,?
        WHERE changes()=1
      `).bind(
        crypto.randomUUID(),tenant,run.id,
        data.action,data.evidence,now
      )
    ]);

    return result[0].results.length
      ? json(result[0].results[0])
      : json({
          error:'evidence unavailable'
        },409);

  } catch {
    return json({error:'unavailable'},503);
  }
}
