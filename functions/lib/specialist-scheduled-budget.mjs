export const SCHEDULED_EXECUTION_LIMIT=12;

export async function reserveScheduledExecution(
 db,now,expanded=false
){

 const bucket=Math.floor(now/86400)*86400;

 const limit=expanded
  ?SCHEDULED_EXECUTION_LIMIT
  :1;

 const row=await db.prepare(`
  INSERT INTO quota VALUES (
   'specialist-schedule',?,1
  )

  ON CONFLICT DO UPDATE
   SET hits=hits+1

  WHERE hits<?

  RETURNING hits
 `).bind(bucket,limit).first();

 return row??null;

}
