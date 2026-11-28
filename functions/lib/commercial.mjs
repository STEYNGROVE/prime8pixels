import { suggestedDemo } from '../../site/demos.mjs';

const DAY=86400;
const SOURCE=/^https:\/\/www\.openstreetmap\.org\/(?:node|way|relation)\/[1-9][0-9]{0,19}$/;
export async function importOpportunities(db,tenant,now) {
  const [bethlehem, regional, existing]=await db.batch([
    db.prepare(`SELECT 'Bethlehem' town,category,fetched_at captured_at,payload
      FROM discovery_snapshots WHERE (kind='provider' AND fetched_at>=?) OR (kind='regional' AND fetched_at>=?)
      ORDER BY kind,fetched_at DESC`).bind(now-7*DAY,now-30*DAY),
    db.prepare(`SELECT town,category,captured_at,payload FROM commercial_source_snapshots
      WHERE captured_at>=? AND town IN ('Clarens','Fouriesburg') ORDER BY town,category`).bind(now-30*DAY),
    db.prepare('SELECT source FROM commercial_candidates WHERE tenant_id=? LIMIT 400').bind(tenant),
  ]);
  if (existing.results.length>=400) return {added:0,capped:true};
  const selected=[];
  const seen=new Set(existing.results.map(row=>row.source));
  for (const row of [...bethlehem.results,...regional.results]) {
    if (!Object.hasOwn(suggestedDemo,row.category)) continue;
    const records=JSON.parse(row.payload);
    for (const candidate of records.entries.slice(0,20)) {
      if (typeof candidate.name!=='string'||!candidate.name.trim()||!SOURCE.test(candidate.source)||seen.has(candidate.source)) continue;
      seen.add(candidate.source);
      selected.push({row,candidate,provider:records.provider});
      if (selected.length>=Math.min(12,400-existing.results.length)) break;
    }
    if (selected.length>=Math.min(12,400-existing.results.length)) break;
  }
  let added=0;
  for (const {row,candidate,provider} of selected) {
    const id=crypto.randomUUID();
    const writes=await db.batch([
      db.prepare(`INSERT INTO commercial_candidates
        (id,tenant_id,source,town,category,title,provider,captured_at,website_listed,template,created_at)
        SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM commercial_candidates WHERE tenant_id=?)<400
        ON CONFLICT(tenant_id,source) DO NOTHING RETURNING id`).bind(
        id,tenant,candidate.source,row.town,row.category,candidate.name.trim().slice(0,100),
        typeof provider==='string'?provider.slice(0,40):'regional',row.captured_at,candidate.websiteListed?1:0,suggestedDemo[row.category],now,tenant),
      db.prepare("INSERT INTO commercial_events SELECT ?,?,'import',? WHERE changes()=1").bind(crypto.randomUUID(),id,now),
    ]);
    added+=writes[0].results.length;
  }
  return {added,capped:false};
}

export async function prepareFollowUps(db,tenant,now) {
  const {results}=await db.prepare(`INSERT INTO workspace_records
    (id,tenant_id,kind,title,state,description,customer_visible,updated_at)
    SELECT c.id,c.tenant_id,'support',substr('Review opportunity: ' || c.title,1,100),'open',
      'Internal follow-up. Check the evidence, quotation and contact permission before proceeding.',0,?
    FROM commercial_candidates c JOIN delivery_workflows w ON w.id=c.workflow_id AND w.tenant_id=c.tenant_id
    WHERE c.tenant_id=? AND w.stage IN ('qualified','designed','quoted','approved','onboarded')
      AND NOT EXISTS (SELECT 1 FROM workspace_records existing WHERE existing.id=c.id)
    ORDER BY w.updated_at DESC,c.id LIMIT 10 ON CONFLICT(id) DO NOTHING RETURNING id`).bind(now,tenant).all();
  return results.length;
}
