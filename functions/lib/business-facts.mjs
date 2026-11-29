import { digest } from './http.mjs';

export const industries = ['hospitality','restaurant','beauty','retail','agriculture','logistics','professional'];
export const pages = ['home','about','services','products','gallery','faq','contact'];

function text(value, max, required = false) {
 if (typeof (value ?? '') !== 'string') throw Error('invalid-facts');
 const clean = (value ?? '').trim();
 if (clean.length > max || (required && !clean) || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(clean)) throw Error('invalid-facts');
 return clean;
}

function list(value, max, map) {
 if (value == null) return [];
 if (!Array.isArray(value) || value.length > max) throw Error('invalid-facts');
 return value.map(map);
}

function https(value, site = false) {
 const raw = text(value,500);
 if (!raw && site) return '';
 let parsed;
 try { parsed = new URL(raw); } catch { throw Error('invalid-facts'); }
 if (parsed.protocol !== 'https:' || parsed.username || parsed.password ||
     (site && (parsed.pathname !== '/' || parsed.search || parsed.hash || parsed.port))) throw Error('invalid-facts');
 return site ? parsed.origin : parsed.href;
}

export function normalizeBusinessProfile(value) {
 if (!value || !industries.includes(value.industry)) throw Error('invalid-facts');
 const email = text(value.email,100);
 const whatsapp = text(value.whatsapp,15);
 if (email && !/^[\w.+-]+@[\w-]+(?:\.[\w-]+)+$/.test(email)) throw Error('invalid-facts');
 if (whatsapp && !/^[1-9][0-9]{7,14}$/.test(whatsapp)) throw Error('invalid-facts');
 const translations = Object.fromEntries(['en','af'].map(lang => {
  const input = value.translations?.[lang];
  if (!input) throw Error('invalid-facts');
  return [lang,{
   headline:text(input.headline,110,true),
   introduction:text(input.introduction,500,true),
   about:text(input.about,1800,true),
   services:list(input.services,12,item=>({name:text(item?.name,100,true),description:text(item?.description,500,true)})),
   products:list(input.products,12,item=>({name:text(item?.name,100,true),description:text(item?.description,500,true)})),
   faq:list(input.faq,12,item=>({question:text(item?.question,160,true),answer:text(item?.answer,650,true)})),
   privacy:text(input.privacy,1200)
  }];
 }));
 const gallery = list(value.gallery,4,item=>{
  const data = text(item?.data,16000,true);
  if (!/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(data)) throw Error('invalid-facts');
  return {data,en:text(item.en,180,true),af:text(item.af,180,true)};
 });
 return {name:text(value.name,100,true),industry:value.industry,location:text(value.location,160),
  domain:https(value.domain,true),email,whatsapp,translations,gallery,shareWithAI:value.shareWithAI === true};
}

export async function saveBusinessFacts(db,tenant,body,actor) {
 const profile = normalizeBusinessProfile(body.profile);
 const source = https(body.source);
 const verified = text(body.verifiedOn,10,true);
 const date = new Date(verified);
 if (!/^\d{4}-\d\d-\d\d$/.test(verified) || !Number.isFinite(date.getTime())
  || date.toISOString().slice(0,10)!==verified || date.getTime()>Date.now()
  || !['observed','corroborated','owner-confirmed'].includes(body.confidence)) throw Error('invalid-facts');
 const payload = JSON.stringify(profile);
 if (new TextEncoder().encode(payload).length>40960) throw Error('invalid-facts');
 const hash = await digest(payload);
 return db.prepare(`
 INSERT INTO business_fact_versions
 (id,tenant_id,candidate_id,version,parent_id,profile_json,sha256,source,confidence,verified_on,created_by)
 SELECT ?,c.tenant_id,c.id,COALESCE((SELECT MAX(version) FROM business_fact_versions
 WHERE tenant_id=c.tenant_id AND candidate_id=c.id),0)+1,?,?,?,?,?,?,?
 FROM commercial_candidates c WHERE c.tenant_id=? AND c.id=?
 RETURNING id,version,sha256,state
 `).bind(crypto.randomUUID(),body.parent ?? null,payload,hash,source,body.confidence,verified,actor,tenant,body.candidate).first();
}

export async function listBusinessFacts(db,tenant,candidate) {
 const {results}=await db.prepare(`
 SELECT id,version,parent_id,sha256,source,confidence,verified_on,state,created_at,reviewed_at
 FROM business_fact_versions f WHERE tenant_id=? AND candidate_id=?
 AND NOT EXISTS (SELECT 1 FROM privacy_hidden_facts p WHERE p.fact_id=f.id) ORDER BY version DESC LIMIT 50
 `).bind(tenant,candidate).all();
 return results ?? [];
}

export async function readBusinessFacts(db,tenant,id) {
 const row=await db.prepare('SELECT * FROM business_fact_versions f WHERE tenant_id=? AND id=? AND NOT EXISTS (SELECT 1 FROM privacy_hidden_facts p WHERE p.fact_id=f.id)').bind(tenant,id).first();
 if (!row) return null;
 const {profile_json,...metadata}=row;
 if (await digest(profile_json)!==row.sha256) throw Error('fact-integrity-failed');
 const {results}=await db.prepare('SELECT state,actor,happened_at FROM business_fact_events WHERE fact_id=? ORDER BY happened_at,rowid').bind(id).all();
 return {...metadata,profile:JSON.parse(profile_json),events:results ?? []};
}

export async function reviewBusinessFacts(db,tenant,id,sha256,state,actor) {
 const record=await readBusinessFacts(db,tenant,id);
 if (!record) return null;
 const expected=state==='revoked'?'approved':'review';
 if (record.sha256!==sha256 || record.state!==expected) throw Error('review-conflict');
 const updated=await db.prepare(`
 UPDATE business_fact_versions SET state=?,reviewed_by=?,reviewed_at=unixepoch()
 WHERE tenant_id=? AND id=? AND state=? AND sha256=? RETURNING id,state,sha256
 `).bind(state,actor,tenant,id,expected,sha256).first();
 if (!updated) throw Error('review-conflict');
 return updated;
}

export async function latestApprovedBusinessFacts(db,tenant,candidate) {
 const row=await db.prepare(`
  SELECT id FROM business_fact_versions f WHERE tenant_id=? AND candidate_id=? AND state='approved'
  AND NOT EXISTS (SELECT 1 FROM privacy_hidden_facts p WHERE p.fact_id=f.id)
  ORDER BY version DESC LIMIT 1
 `).bind(tenant,candidate).first();
 if (!row) return null;
 const fact=await readBusinessFacts(db,tenant,row.id);
 return fact?.state==='approved'?fact:null;
}

export async function loadSpecialistBusinessContext(db,tenant,workflow,language) {
 if (!workflow) return null;
 const candidate=await db.prepare('SELECT id FROM commercial_candidates WHERE tenant_id=? AND workflow_id=? LIMIT 1').bind(tenant,workflow).first();
 if (!candidate) return null;
 const fact=await latestApprovedBusinessFacts(db,tenant,candidate.id);
 if (!fact?.profile.shareWithAI) return null;
 const {industry,translations}=fact.profile;
 const content=translations[language];
 if (!content) return null;
 return {industry,serviceCount:content.services.length,productCount:content.products.length};
}
