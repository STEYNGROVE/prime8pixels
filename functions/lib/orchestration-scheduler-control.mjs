export const SCHEDULER_LEASE_SECONDS = 300;

export const SCHEDULER_DAILY_LIMIT = 12;

export async function acquireSchedulerLock(
  db,now=Math.floor(Date.now()/1000)
) {
  const token=crypto.randomUUID();

  const row=await db.prepare(`
    INSERT INTO orchestration_scheduler_lock (
      scope,token,expires_at,updated_at
    ) VALUES ('global',?,?,?)
    ON CONFLICT(scope) DO UPDATE SET
      token=excluded.token,
      expires_at=excluded.expires_at,
      updated_at=excluded.updated_at
    WHERE orchestration_scheduler_lock
      .expires_at<=?
    RETURNING token,expires_at
  `).bind(
    token,now+SCHEDULER_LEASE_SECONDS,
    now,now
  ).first();

  return row??null;
}

export async function renewSchedulerLock(
  db,token,now=Math.floor(Date.now()/1000)
) {
  return db.prepare(`
    UPDATE orchestration_scheduler_lock
    SET expires_at=?,updated_at=?
    WHERE scope='global'
      AND token=?
      AND expires_at>?
    RETURNING token,expires_at
  `).bind(
    now+SCHEDULER_LEASE_SECONDS,
    now,token,now
  ).first();
}

export async function releaseSchedulerLock(
  db,token
) {
  const result=await db.prepare(`
    DELETE FROM orchestration_scheduler_lock
    WHERE scope='global' AND token=?
  `).bind(token).run();

  return (result.meta?.changes??0)===1;
}

export async function reserveSchedulerBudget(
  db,token,now=Math.floor(Date.now()/1000)
) {
  const bucket=Math.floor(now/86400)*86400;

  const row=await db.prepare(`
    INSERT INTO orchestration_scheduler_budget (
      scope,bucket,used
    )
    SELECT 'global',?,1
    WHERE EXISTS (
      SELECT 1
      FROM orchestration_scheduler_lock
      WHERE scope='global'
        AND token=?
        AND expires_at>?
    )
    ON CONFLICT(scope,bucket)
    DO UPDATE SET used=used+1
    WHERE used<?
    RETURNING used
  `).bind(
    bucket,token,now,
    SCHEDULER_DAILY_LIMIT
  ).first();

  return Boolean(row);
}
