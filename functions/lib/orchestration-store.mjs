import {
  createPlan,
  readyTasks,
  summarizePlan
} from './orchestration.mjs';

export async function createRun(
  db,tenant,candidate,workflow,
  language,key,now
) {
  if (!['en','af'].includes(language)) {
    throw new Error('Invalid language');
  }

  if (typeof key !== 'string' ||
      key.length < 8 || key.length > 120) {
    throw new Error('Invalid idempotency key');
  }

  const existing = await db.prepare(`
    SELECT id,candidate_id,workflow_id,language
    FROM orchestration_runs
    WHERE tenant_id=? AND idempotency_key=?
  `).bind(tenant,key).first();

  if (existing) {
    if (existing.candidate_id !== candidate ||
        existing.workflow_id !== workflow ||
        existing.language !== language) {
      throw new Error('Idempotency conflict');
    }

    return {
      id:existing.id,
      duplicate:true
    };
  }

  const linked = await db.prepare(`
    SELECT c.id
    FROM commercial_candidates c
    JOIN delivery_workflows w
      ON w.id=c.workflow_id
      AND w.tenant_id=c.tenant_id
    WHERE c.id=? AND c.tenant_id=?
      AND w.id=?
      AND w.stage IN (
        'qualified','designed','quoted',
        'approved','onboarded','delivery-ready'
      )
  `).bind(candidate,tenant,workflow).first();

  if (!linked) {
    throw new Error('Qualified workflow required');
  }

  const id = crypto.randomUUID();
  const plan = createPlan();

  const statements = [
    db.prepare(`
      INSERT INTO orchestration_runs (
        id,tenant_id,candidate_id,
        workflow_id,idempotency_key,
        state,language,created_at,updated_at
      ) VALUES (?,?,?,?,?,'pending',?,?,?)
    `).bind(
      id,tenant,candidate,workflow,
      key,language,now,now
    )
  ];

  for (const task of plan) {
    statements.push(db.prepare(`
      INSERT INTO orchestration_tasks (
        id,tenant_id,run_id,specialist,
        module,mode,dependencies_json,
        state,attempts,max_attempts,
        created_at,updated_at
      ) VALUES (
        ?,?,?,?,?,?,?,
        'pending',0,3,?,?
      )
    `).bind(
      crypto.randomUUID(),
      tenant,id,task.specialist,
      task.module,task.mode,
      JSON.stringify(task.dependencies),
      now,now
    ));
  }

  statements.push(db.prepare(`
    INSERT INTO orchestration_events (
      id,tenant_id,run_id,action,
      actor,detail,occurred_at
    ) VALUES (?,?,?,'created','operator',?,?)
  `).bind(
    crypto.randomUUID(),tenant,id,
    '21 specialist tasks initialized',now
  ));

  await db.batch(statements);

  return {
    id,
    duplicate:false,
    tasks:plan.length,
    outboundEnabled:false
  };
}

export async function loadRun(db,tenant,id) {
  const run = await db.prepare(`
    SELECT * FROM orchestration_runs
    WHERE id=? AND tenant_id=?
  `).bind(id,tenant).first();

  if (!run) return null;

  const rows = await db.prepare(`
    SELECT id,specialist,module,mode,
      dependencies_json,state,attempts,
      max_attempts,specialist_job_id,
      next_attempt_at,failure
    FROM orchestration_tasks
    WHERE run_id=? AND tenant_id=?
  `).bind(id,tenant).all();

  const tasks = rows.results.map(row => ({
    ...row,
    dependencies:JSON.parse(
      row.dependencies_json
    ),
    maxAttempts:row.max_attempts
  }));

  return {
    run,
    tasks,
    summary:summarizePlan(tasks),
    outboundEnabled:false
  };
}

export async function loadReadyTasks(
  db,tenant,id,now,limit=3
) {
  const result = await loadRun(db,tenant,id);

  if (!result ||
      !['pending','running','review']
        .includes(result.run.state)) {
    return [];
  }

  return readyTasks(
    result.tasks,12
  ).filter(task =>
    task.next_attempt_at <= now
  ).slice(0,Math.min(limit,3));
}
