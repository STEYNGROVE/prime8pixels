import { accessOwner, authenticateOperator } from '../lib/owner-access.mjs';
import { decryptProviderData, encryptProviderData, publicConnectionRows, randomOAuthValue,
  safeProviderError, sha256, supportedProvider, verifyApiProvider, verifyGoogleAccessToken, verifyPayPal, verifyYocoIdentity, verifyYocoPayments } from '../lib/provider-connections.mjs';
import { json, readJson } from '../lib/http.mjs';

const tenant='prime8pixels';
const now=()=>Math.floor(Date.now()/1000);
const noStore=response=>{response.headers.set('Cache-Control','private, no-store');response.headers.set('X-Robots-Tag','noindex, nofollow');return response;};
const oauthProviders=new Set(['gmail','yoco']);
const unavailable=code=>noStore(json({error:code},503));
const label=value=>typeof value==='string'?value.slice(0,180):null;
function parseCsv(source) {
 const rows=[];let row=[],field='',quoted=false;
 for(let i=0;i<source.length;i++){
  const char=source[i];
  if(quoted){if(char==='"'&&source[i+1]==='"'){field+='"';i++;}else if(char==='"')quoted=false;else field+=char;continue;}
  if(char==='"'&&field===''){quoted=true;continue;}
  if(char===','){row.push(field);field='';continue;}
  if(char==='\n'||char==='\r'){if(char==='\r'&&source[i+1]==='\n')i++;row.push(field);field='';if(row.some(cell=>cell!==''))rows.push(row);row=[];continue;}
  field+=char;
 }
 if(quoted)throw Error('invalid-csv');
 row.push(field);if(row.some(cell=>cell!==''))rows.push(row);
 if(rows.length<2||rows.length>2001)throw Error('invalid-csv-row-count');
 const headers=rows.shift().map(value=>value.trim().toLowerCase());
 const required=['transaction_id','date','status','currency','gross','fee','net','order_reference'];
 if(new Set(headers).size!==headers.length||required.some(name=>!headers.includes(name)))throw Error('invalid-csv-columns');
 return rows.map(cells=>Object.fromEntries(headers.map((name,index)=>[name,(cells[index]??'').trim()])));
}
function cents(value) {
 if(typeof value!=='string'||!/^\d{1,10}(?:\.\d{1,2})?$/.test(value))return null;
 const [whole,fraction='']=value.split('.');return Number(whole)*100+Number((fraction+'00').slice(0,2));
}
function dateOnly(value) {return /^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(+new Date(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;}
async function importStatement(request,db,owner) {
 const size=Number(request.headers.get('Content-Length')||0);if(size>1_100_000)return noStore(json({error:'statement too large'},413));
 let form;try{form=await request.formData();}catch{return noStore(json({error:'invalid statement upload'},400));}
 const file=form.get('statement'),institution=(form.get('institution')||'').toString().trim();
 if(!file||typeof file.arrayBuffer!=='function'||file.size>1_000_000||!file.name?.toLowerCase().endsWith('.csv')||
   !/^[A-Za-z0-9][A-Za-z0-9 ._-]{1,79}$/.test(institution))return noStore(json({error:'select a CSV statement and institution label'},400));
 let source;try{source=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());}catch{return noStore(json({error:'statement must be UTF-8 CSV'},400));}
 let rows;try{rows=parseCsv(source);}catch(error){return noStore(json({error:error.message},400));}
 const fileHash=await sha256(source),id=crypto.randomUUID(),currencies=new Set(),transactions=[];
 let gross=0,fees=0,net=0,pending=0;const dates=[],seenTransactions=new Set();
 for(const row of rows){
  const transactionId=row.transaction_id,day=row.date,currency=row.currency.toUpperCase(),status=row.status.toLowerCase();
  if(!transactionId||transactionId.length>160||!dateOnly(day)||! /^[A-Z]{3}$/.test(currency))return noStore(json({error:'invalid transaction identity, date or currency'},400));
  const rowGross=cents(row.gross),rowFee=cents(row.fee),rowNet=cents(row.net);
  if(rowGross===null||rowFee===null||rowNet===null||rowFee>rowGross||rowGross-rowFee!==rowNet)return noStore(json({error:'statement gross, fee and net do not reconcile'},400));
  const reference=row.order_reference;
  if(reference.length>120||!/^$|^[A-Za-z0-9._:-]+$/.test(reference))return noStore(json({error:'invalid order reference'},400));
  currencies.add(currency);dates.push(day);
  if(['cleared','settled','completed','booked','posted'].includes(status)){
   const transactionHash=await sha256(transactionId);
   if(seenTransactions.has(transactionHash))return noStore(json({error:'duplicate transaction in statement'},409));
   seenTransactions.add(transactionHash);
   gross+=rowGross;fees+=rowFee;net+=rowNet;
   transactions.push({id:crypto.randomUUID(),transactionHash,reference,date:day,currency,gross:rowGross,fee:rowFee,net:rowNet});
  }else if(['pending','processing','authorized'].includes(status))pending++;
  else if(!['failed','reversed','refunded','cancelled','canceled','voided'].includes(status))return noStore(json({error:'unsupported transaction status'},400));
 }
 if(currencies.size!==1||transactions.length===0||![gross,fees,net].every(Number.isSafeInteger))return noStore(json({error:'statement must contain cleared rows in one currency'},400));
 const currency=[...currencies][0],periodStart=dates.sort()[0],periodEnd=dates.at(-1),when=now();
 try{
  const duplicates=await Promise.all(transactions.map(tx=>db.prepare('SELECT 1 FROM provider_statement_transactions WHERE tenant_id=? AND transaction_ref_sha256=?')
   .bind(tenant,tx.transactionHash).first()));
  if(duplicates.some(Boolean))return noStore(json({error:'statement contains a previously imported transaction'},409));
  const statements=[
   db.prepare(`INSERT INTO provider_statement_imports(id,tenant_id,institution_label,statement_sha256,currency,period_start,period_end,
    transaction_count,pending_count,cleared_gross_cents,fees_cents,cleared_net_cents,status,owner_sub,imported_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,'PENDING_OWNER_REVIEW',?,?) ON CONFLICT(tenant_id,statement_sha256) DO NOTHING RETURNING id`)
    .bind(id,tenant,institution,fileHash,currency,periodStart,periodEnd,transactions.length,pending,gross,fees,net,'owner',when),
   ...transactions.map(tx=>db.prepare(`INSERT INTO provider_statement_transactions(id,tenant_id,statement_id,transaction_ref_sha256,
   order_reference,transaction_date,currency,gross_cents,fee_cents,net_cents,cleared,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,1,?)
   ON CONFLICT(tenant_id,transaction_ref_sha256) DO NOTHING`).bind(tx.id,tenant,id,tx.transactionHash,tx.reference,tx.date,tx.currency,tx.gross,tx.fee,tx.net,when)),
  ];
  const results=await db.batch(statements);
  if(!results[0].results.length)return noStore(json({error:'statement already imported'},409));
  await audit(db,'bank-statement','statement-imported',{statementId:id,sha256:fileHash,transactionCount:transactions.length,pendingCount:pending,currency});
 }catch(error){
  if(String(error?.message||'').includes('UNIQUE'))return noStore(json({error:'statement transaction already imported'},409));
  return unavailable('statement-import-failed');
 }
 return noStore(json({statement:{id,sha256:fileHash,institution,currency,periodStart,periodEnd,transactionCount:transactions.length,pendingCount:pending,
  clearedGrossCents:gross,feesCents:fees,clearedNetCents:net,status:'PENDING_OWNER_REVIEW',independentVerification:false}},201));
}

async function actor(context) {
 try { return await authenticateOperator(context.request,context.env); } catch { return null; }
}
async function row(db,provider) {
 return db.prepare('SELECT * FROM provider_connections WHERE tenant_id=? AND provider=?').bind(tenant,provider).first();
}
async function audit(db,provider,event,details={}) {
 await db.prepare(`INSERT INTO provider_connection_audit(id,tenant_id,provider,event,details,occurred_at)
  VALUES(?,?,?,?,?,?)`).bind(crypto.randomUUID(),tenant,provider,event,JSON.stringify(details),now()).run();
}
async function save(db,provider,authKind,secret,status,metadata={}) {
 const ciphertext=await encryptProviderData(secret,metadata.env);
 await db.prepare(`INSERT INTO provider_connections(tenant_id,provider,auth_kind,credentials_ciphertext,status,account_label,
   evidence_json,scopes_json,expires_at,verified_at,last_checked_at,error_code,credential_version,updated_at)
  VALUES(?,?,?,?,?,?,?,?,?,?,?,?,1,?) ON CONFLICT(tenant_id,provider) DO UPDATE SET
   auth_kind=excluded.auth_kind,credentials_ciphertext=excluded.credentials_ciphertext,status=excluded.status,
   account_label=excluded.account_label,evidence_json=excluded.evidence_json,scopes_json=excluded.scopes_json,
   expires_at=excluded.expires_at,verified_at=excluded.verified_at,last_checked_at=excluded.last_checked_at,
   error_code=excluded.error_code,credential_version=provider_connections.credential_version+1,updated_at=excluded.updated_at`)
  .bind(tenant,provider,authKind,ciphertext,status,metadata.accountLabel??null,JSON.stringify(metadata.evidence??{}),
   JSON.stringify(metadata.scopes??[]),metadata.expiresAt??null,metadata.verifiedAt??null,metadata.lastCheckedAt??null,
   metadata.errorCode??null,now()).run();
}
function credentialSchema(provider,data) {
 const c=data?.credentials;
 if(!c||typeof c!=='object'||Array.isArray(c)) return null;
 const str=(key,min=1,max=500)=>typeof c[key]==='string'&&c[key].trim().length>=min&&c[key].length<=max?c[key].trim():null;
 if(provider==='gmail'){
  const clientId=str('clientId',12,300),clientSecret=str('clientSecret',8,500);
  const expectedEmail=str('expectedEmail',6,120)?.toLowerCase();
  const allowed=['prim8pixels777@gmail.com','prime8pixels777@gmail.com'];
  return clientId&&clientSecret&&clientId.includes('.apps.googleusercontent.com')&&allowed.includes(expectedEmail)
   ?{clientId,clientSecret,expectedEmail}:null;
 }
 if(provider==='yoco'){
  const clientId=str('clientId',8,300),clientSecret=str('clientSecret',8,500);
  return clientId&&clientSecret?{clientId,clientSecret}:null;
 }
 if(provider==='paypal'){
  const clientId=str('clientId',8,300),clientSecret=str('clientSecret',8,500),environment=c.environment;
  return clientId&&clientSecret&&['live','sandbox'].includes(environment)?{clientId,clientSecret,environment}:null;
 }
 if(provider==='payfast'){
  const merchantId=str('merchantId',8,8),passphrase=str('passphrase',1,200);
  return merchantId&&/^\d{8}$/.test(merchantId)&&passphrase?{merchantId,passphrase}:null;
 }
 if(['binance','vast','runpod','groq','salad','salad-ai','paystack'].includes(provider)){
  const apiKey=str('apiKey',8,512);
  const out=apiKey?{apiKey}:null;
  if(provider==='binance'){const apiSecret=str('apiSecret',8,512);if(!out||!apiSecret)return null;out.apiSecret=apiSecret;}
  if(provider==='salad'){const organization=str('organization',2,80),project=str('project',2,80);if(!out||!organization||!project)return null;Object.assign(out,{organization,project});}
  if(provider==='salad-ai'){const organization=str('organization',2,80);if(!out||!organization)return null;Object.assign(out,{organization});}
  if(provider==='paystack'&&!/^sk_(live|test)_[A-Za-z0-9]+$/.test(apiKey))return null;
  if(!out)return null;
  if(provider==='groq'&&!/^gsk_[A-Za-z0-9_-]+$/.test(apiKey))return null;
  return out;
 }
 return null;
}
async function verifyStored(db,env,provider,record) {
 try {
  const credentials=await decryptProviderData(record.credentials_ciphertext,env);
  if(provider==='gmail'){
   if(!credentials.accessToken||!credentials.refreshToken) return {status:'CONNECTED',errorCode:null};
   let accessToken=credentials.accessToken;
   if(credentials.expiresAt<=Date.now()+60000){
    const response=await fetch('https://oauth2.googleapis.com/token',{method:'POST',redirect:'manual',signal:AbortSignal.timeout(8000),
     headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:credentials.clientId,client_secret:credentials.clientSecret,
      refresh_token:credentials.refreshToken,grant_type:'refresh_token'})});
    const token=await response.json().catch(()=>null);
    if(!response.ok||typeof token?.access_token!=='string'){
     const status=token?.error==='invalid_grant'?'EXPIRED':'UNAVAILABLE';
     await db.prepare(`UPDATE provider_connections SET status=?,error_code=?,last_checked_at=?,updated_at=? WHERE tenant_id=? AND provider=?`)
      .bind(status,status==='EXPIRED'?'refresh-token-expired':'provider-unavailable',now(),now(),tenant,provider).run();
     return {status,errorCode:status==='EXPIRED'?'refresh-token-expired':'provider-unavailable'};
    }
    accessToken=token.access_token;credentials.accessToken=accessToken;credentials.expiresAt=Date.now()+Number(token.expires_in||3600)*1000;
    if(typeof token.refresh_token==='string')credentials.refreshToken=token.refresh_token;
    const cipher=await encryptProviderData(credentials,env);
    await db.prepare('UPDATE provider_connections SET credentials_ciphertext=?,expires_at=?,updated_at=? WHERE tenant_id=? AND provider=?')
     .bind(cipher,Math.floor(credentials.expiresAt/1000),now(),tenant,provider).run();
   }
   const identity=await verifyGoogleAccessToken(accessToken,credentials.expectedEmail);
   const scopes=credentials.scope?.split(' ')??[];
   if(!scopes.includes('https://www.googleapis.com/auth/gmail.send')||!scopes.includes('https://www.googleapis.com/auth/gmail.readonly')) return {status:'UNAVAILABLE',errorCode:'gmail-scope-missing'};
   return {status:'VERIFIED',accountLabel:identity.email,evidence:{authenticated:true,emailVerified:true,sendScope:true,readOnlyInboxScope:true},scopes,expiresAt:Math.floor(credentials.expiresAt/1000)};
  }
  if(provider==='yoco'){
   if(!credentials.accessToken||!credentials.refreshToken)return {status:'CONNECTED',errorCode:null};
   if(credentials.expiresAt<=Date.now()+60000){
    const response=await fetch('https://iam.yoco.com/oauth2/token',{method:'POST',redirect:'manual',signal:AbortSignal.timeout(8000),
     headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:credentials.clientId,client_secret:credentials.clientSecret,
      refresh_token:credentials.refreshToken,grant_type:'refresh_token'})});
    const token=await response.json().catch(()=>null);
    if(!response.ok||typeof token?.access_token!=='string'){
     const status=token?.error==='invalid_grant'?'EXPIRED':'UNAVAILABLE';
     await db.prepare(`UPDATE provider_connections SET status=?,error_code=?,last_checked_at=?,updated_at=? WHERE tenant_id=? AND provider=?`)
      .bind(status,status==='EXPIRED'?'refresh-token-expired':'provider-unavailable',now(),now(),tenant,provider).run();
     return {status,errorCode:status==='EXPIRED'?'refresh-token-expired':'provider-unavailable'};
    }
    credentials.accessToken=token.access_token;credentials.expiresAt=Date.now()+Number(token.expires_in||1209599)*1000;
    if(typeof token.refresh_token==='string')credentials.refreshToken=token.refresh_token;
    if(typeof token.scope==='string')credentials.scope=token.scope;
    const cipher=await encryptProviderData(credentials,env);
    await db.prepare('UPDATE provider_connections SET credentials_ciphertext=?,expires_at=?,updated_at=? WHERE tenant_id=? AND provider=?')
     .bind(cipher,Math.floor(credentials.expiresAt/1000),now(),tenant,provider).run();
   }
   const scopes=credentials.scope?.split(' ')??[];
   if(!scopes.includes('business/orders:read'))return {status:'UNAVAILABLE',errorCode:'scope-required'};
   const identity=await verifyYocoIdentity(credentials.accessToken),payments=await verifyYocoPayments(credentials.accessToken);
   return {status:'VERIFIED',accountLabel:'Yoco business '+identity.businessId,evidence:{authenticated:true,merchantIdentity:true,
    businessId:identity.businessId,businessCount:identity.businessCount,...payments},scopes,expiresAt:Math.floor(credentials.expiresAt/1000)};
  }
  if(provider==='paypal'){
   const result=await verifyPayPal(credentials);
   return {status:'VERIFIED',...result};
  }
  const result=await verifyApiProvider(provider,credentials);
  return {status:'VERIFIED',...result};
 } catch(error) {
  const code=safeProviderError(error);
  return {status:code==='expired-token'?'EXPIRED':'UNAVAILABLE',errorCode:code};
 }
}

export async function onRequestGet(context) {
 const owner=await actor(context);if(!owner)return noStore(json({error:'owner authentication required'},401));
 const {request,env}=context,db=env.STUDIO_DB;if(!db)return unavailable('connection-store-unavailable');
 const url=new URL(request.url),action=url.searchParams.get('action'),provider=url.searchParams.get('provider');
 if(action==='authorize'){
  if(!oauthProviders.has(provider))return noStore(json({error:'oauth-provider-unavailable'},404));
  const current=await row(db,provider);if(!current)return noStore(json({error:'oauth-client-not-configured'},409));
  let creds;try{creds=await decryptProviderData(current.credentials_ciphertext,env);}catch{return unavailable('connection-encryption-unavailable');}
  if(!creds.clientId||!creds.clientSecret)return noStore(json({error:'oauth-client-not-configured'},409));
  const state=randomOAuthValue(),verifier=randomOAuthValue(),stateHash=await sha256(state);
  const ownerSub=await accessOwner(request,env,now());
  if(!ownerSub||!Number.isInteger(owner.ownerGeneration))return noStore(json({error:'owner session required'},401));
  const verifierCiphertext=await encryptProviderData({verifier},env);
  await db.batch([
   db.prepare('DELETE FROM provider_oauth_states WHERE expires_at<=?').bind(now()),
   db.prepare('INSERT INTO provider_oauth_states(state_hash,tenant_id,provider,owner_sub,owner_generation,verifier_ciphertext,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?)')
    .bind(stateHash,tenant,provider,ownerSub,owner.ownerGeneration,verifierCiphertext,now(),now()+600),
  ]);
  await audit(db,provider,'oauth-started',{});
  const redirectUri=new URL('/api/account-connections/callback',url.origin).href;
  if(provider==='gmail'&&(!creds.expectedEmail||!['prim8pixels777@gmail.com','prime8pixels777@gmail.com'].includes(creds.expectedEmail)))return noStore(json({error:'business sender must be owner-confirmed'},409));
  const auth=new URL(provider==='gmail'?'https://accounts.google.com/o/oauth2/v2/auth':'https://iam.yoco.com/oauth2/auth');
  const params=provider==='gmail'?{client_id:creds.clientId,redirect_uri:redirectUri,response_type:'code',scope:'openid email https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly',
   access_type:'offline',include_granted_scopes:'true',prompt:'consent',state,code_challenge:await (await import('../lib/provider-connections.mjs')).pkceChallenge(verifier),code_challenge_method:'S256'}:
   {client_id:creds.clientId,redirect_uri:redirectUri,response_type:'code',scope:'openid offline_access business/orders:read',state};
  auth.search=new URLSearchParams(params).toString();
  return new Response(null,{status:302,headers:{Location:auth.href,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
 }
 const {results}=await db.prepare('SELECT provider,status,account_label,evidence_json,scopes_json,expires_at,verified_at,last_checked_at,error_code FROM provider_connections WHERE tenant_id=?').bind(tenant).all();
 // Groq already exists as an approved Pages secret in some environments. Check it
 // in place with the non-billable models endpoint; never copy it into D1.
 const persistedProviders=new Set(results.map(item=>item.provider));
 if(!persistedProviders.has('groq')&&typeof env.GROQ_API_KEY==='string'&&env.GROQ_API_KEY){
  let status='UNAVAILABLE',evidence={},errorCode=null;
  try{const result=await verifyApiProvider('groq',{apiKey:env.GROQ_API_KEY});status='VERIFIED';evidence=result.evidence;}
  catch(error){errorCode=safeProviderError(error);}
  results.push({provider:'groq',status,account_label:'Existing Groq Pages secret',evidence_json:JSON.stringify(evidence),
   scopes_json:'[]',expires_at:null,verified_at:status==='VERIFIED'?now():null,last_checked_at:now(),error_code:errorCode});
 }
 if(!persistedProviders.has('salad-ai')&&typeof env.SALAD_AI_GATEWAY_API_KEY==='string'&&env.SALAD_AI_GATEWAY_API_KEY){
  let status='UNAVAILABLE',evidence={},errorCode=null;
  try{const result=await verifyApiProvider('salad-ai',{apiKey:env.SALAD_AI_GATEWAY_API_KEY,organization:env.SALAD_ORGANIZATION||'gpucompute1'});status='VERIFIED';evidence=result.evidence;}
  catch(error){errorCode=safeProviderError(error);}
  results.push({provider:'salad-ai',status,account_label:'Existing Salad AI Gateway runtime secret',evidence_json:JSON.stringify(evidence),
   scopes_json:'[]',expires_at:null,verified_at:status==='VERIFIED'?now():null,last_checked_at:now(),error_code:errorCode});
 }
 const statements=await db.prepare(`SELECT id,institution_label,currency,period_start,period_end,transaction_count,pending_count,
   cleared_gross_cents,fees_cents,cleared_net_cents,status,imported_at
   FROM provider_statement_imports WHERE tenant_id=? ORDER BY imported_at DESC LIMIT 20`).bind(tenant).all();
 const transactions=statements.results[0]?await db.prepare(`SELECT transaction_ref_sha256,order_reference,transaction_date,currency,
   gross_cents,fee_cents,net_cents,cleared,matched_workflow_id FROM provider_statement_transactions
   WHERE tenant_id=? AND statement_id=? ORDER BY transaction_date DESC LIMIT 300`).bind(tenant,statements.results[0].id).all():{results:[]};
 return noStore(json({connections:publicConnectionRows(results),statements:statements.results,transactions:transactions.results,
  providerOAuthCallback:new URL('/api/account-connections/callback',url.origin).href}));
}

export async function onRequestPost(context) {
 const owner=await actor(context);if(!owner)return noStore(json({error:'owner authentication required'},401));
 const {request,env}=context,db=env.STUDIO_DB;if(!db)return unavailable('connection-store-unavailable');
 if(request.headers.get('content-type')?.toLowerCase().startsWith('multipart/form-data'))return importStatement(request,db,owner);
 let data;try{data=await readJson(request,12000);}catch{return noStore(json({error:'invalid request'},400));}
 if(data?.action==='attest-statement'){
  if(typeof data.id!=='string'||!/^[0-9a-f-]{36}$/.test(data.id)||data.confirmed!==true)return noStore(json({error:'explicit statement review required'},400));
  const changed=await db.prepare(`UPDATE provider_statement_imports SET status='OWNER_ATTESTED'
   WHERE id=? AND tenant_id=? AND status='PENDING_OWNER_REVIEW' RETURNING id,statement_sha256`)
   .bind(data.id,tenant).first();
  if(!changed)return noStore(json({error:'statement unavailable or already reviewed'},409));
  await audit(db,'bank-statement','statement-imported',{statementId:changed.id,sha256:changed.statement_sha256,ownerAttested:true,independentVerification:false});
  return noStore(json({id:changed.id,status:'OWNER_ATTESTED',independentVerification:false}));
 }
 const provider=data?.provider;if(!supportedProvider(provider))return noStore(json({error:'provider unavailable'},404));
 if(data.action==='disconnect'){
  const current=await row(db,provider);let providerRevoked=false;
  if(provider==='gmail'&&current){
   try{
    const credentials=await decryptProviderData(current.credentials_ciphertext,env);
    const token=credentials.refreshToken||credentials.accessToken;
    if(token){const response=await fetch('https://oauth2.googleapis.com/revoke',{method:'POST',redirect:'manual',signal:AbortSignal.timeout(8000),
      headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({token})});providerRevoked=response.ok;}
   }catch{}
  }
  await db.prepare('DELETE FROM provider_connections WHERE tenant_id=? AND provider=?').bind(tenant,provider).run();
  await audit(db,provider,'revoked',{localCredentialRemoved:true,providerCredentialRevoked:providerRevoked,
   providerKeyRevocationRequired:current!==null&&!providerRevoked});
  return noStore(json({provider,status:'UNCONFIGURED',providerCredentialRevoked:providerRevoked,
   providerKeyRevocationRequired:current!==null&&!providerRevoked}));
 }
 if(data.action==='verify'){
  const current=await row(db,provider);
  if(!current&&provider==='groq'&&typeof env.GROQ_API_KEY==='string'&&env.GROQ_API_KEY){
   try{const result=await verifyApiProvider('groq',{apiKey:env.GROQ_API_KEY});
    return noStore(json({provider,status:'VERIFIED',accountLabel:'Existing Groq Pages secret',evidence:result.evidence,errorCode:null,credentialSource:'existing-runtime-secret'}));}
   catch(error){const errorCode=safeProviderError(error);return noStore(json({provider,status:'UNAVAILABLE',errorCode,credentialSource:'existing-runtime-secret'}));}
  }
  if(!current&&provider==='salad-ai'&&typeof env.SALAD_AI_GATEWAY_API_KEY==='string'&&env.SALAD_AI_GATEWAY_API_KEY){
   try{const result=await verifyApiProvider('salad-ai',{apiKey:env.SALAD_AI_GATEWAY_API_KEY,organization:env.SALAD_ORGANIZATION||'gpucompute1'});
    return noStore(json({provider,status:'VERIFIED',accountLabel:'Existing Salad AI Gateway runtime secret',evidence:result.evidence,errorCode:null,credentialSource:'existing-runtime-secret'}));}
   catch(error){const errorCode=safeProviderError(error);return noStore(json({provider,status:'UNAVAILABLE',errorCode,credentialSource:'existing-runtime-secret'}));}
  }
  if(!current)return noStore(json({error:'connection not configured'},409));
  if(provider==='lightning')return noStore(json({provider,status:'UNAVAILABLE',errorCode:'read-only-api-unavailable'}));
  const result=await verifyStored(db,env,provider,current),verifiedAt=result.status==='VERIFIED'?now():null;
  await db.prepare(`UPDATE provider_connections SET status=?,account_label=COALESCE(?,account_label),evidence_json=?,scopes_json=?,
   expires_at=COALESCE(?,expires_at),verified_at=?,last_checked_at=?,error_code=?,updated_at=? WHERE tenant_id=? AND provider=?`)
   .bind(result.status,result.accountLabel??null,JSON.stringify(result.evidence??{}),JSON.stringify(result.scopes??[]),result.expiresAt??null,
    verifiedAt,now(),result.errorCode??null,now(),tenant,provider).run();
  await audit(db,provider,result.status==='VERIFIED'?'verified':result.status==='EXPIRED'?'expired':'verification-failed',{status:result.status,errorCode:result.errorCode??null});
  return noStore(json({provider,status:result.status,accountLabel:label(result.accountLabel??current.account_label),evidence:result.evidence??{},
   scopes:result.scopes??[],errorCode:result.errorCode??null,verifiedAt}));
 }
 if(data.action!=='connect')return noStore(json({error:'invalid action'},400));
 const credentials=credentialSchema(provider,data);if(!credentials)return noStore(json({error:'invalid credentials'},400));
 if(provider==='lightning')return noStore(json({provider,status:'UNAVAILABLE',errorCode:'read-only-api-unavailable'},409));
 let authKind=provider==='payfast'?'merchant-api':(['gmail','paypal','yoco'].includes(provider)?'oauth2':'api-key');
 let status='CONNECTED',verification=null;
 try {
  await save(db,provider,authKind,credentials,status,{env,accountLabel:provider==='paypal'?`PayPal ${credentials.environment}`:null});
 } catch(error) {return unavailable(error?.message==='encryption-unconfigured'?'connection-encryption-unavailable':'connection-store-unavailable');}
 await audit(db,provider,'credentials-saved',{authKind});
 const saved=await row(db,provider);
 if(!oauthProviders.has(provider)){
  verification=await verifyStored(db,env,provider,saved);status=verification.status;
  await db.prepare(`UPDATE provider_connections SET status=?,account_label=COALESCE(?,account_label),evidence_json=?,scopes_json=?,verified_at=?,last_checked_at=?,error_code=?,updated_at=? WHERE tenant_id=? AND provider=?`)
   .bind(status,verification.accountLabel??null,JSON.stringify(verification.evidence??{}),JSON.stringify(verification.scopes??[]),status==='VERIFIED'?now():null,
    now(),verification.errorCode??null,now(),tenant,provider).run();
  await audit(db,provider,status==='VERIFIED'?'verified':'verification-failed',{status,errorCode:verification.errorCode??null});
 }
 return noStore(json({provider,status,accountLabel:label(verification?.accountLabel??null),evidence:verification?.evidence??{},
  errorCode:verification?.errorCode??null,oauthRequired:oauthProviders.has(provider)}));
}

export async function completeGoogleOAuth(context) {
 const {request,env}=context,db=env.STUDIO_DB,url=new URL(request.url),state=url.searchParams.get('state'),code=url.searchParams.get('code');
 const ownerSub=await accessOwner(request,env,now());if(!ownerSub)return noStore(json({error:'Cloudflare Access owner identity required'},401));
 if(url.searchParams.has('error'))return noStore(json({error:'Provider authorization was not completed'},400));
 if(!state||state.length>256||!code||code.length>4096)return noStore(json({error:'invalid OAuth callback'},400));
 const stateHash=await sha256(state),pending=await db.prepare('SELECT provider,owner_sub,owner_generation FROM provider_oauth_states WHERE state_hash=? AND tenant_id=? AND provider IN (\'gmail\',\'yoco\') AND expires_at>?')
  .bind(stateHash,tenant,now()).first();
 if(!pending||pending.owner_sub!==ownerSub)return noStore(json({error:'OAuth state expired, mismatched or already used'},400));
 const provider=pending.provider,google=provider==='gmail';
 const ownerState=await db.prepare('SELECT generation FROM owner_auth WHERE id=1').first();
 if(!ownerState||ownerState.generation!==pending.owner_generation)return noStore(json({error:'owner session changed during OAuth'},401));
 const grant=await db.prepare('DELETE FROM provider_oauth_states WHERE state_hash=? AND tenant_id=? AND owner_sub=? AND owner_generation=? AND provider=? AND expires_at>? RETURNING verifier_ciphertext')
  .bind(stateHash,tenant,ownerSub,pending.owner_generation,provider,now()).first();
 if(!grant)return noStore(json({error:'OAuth state expired or already used'},400));
 const current=await row(db,provider);if(!current)return noStore(json({error:'OAuth client not configured'},409));
 const credentials=await decryptProviderData(current.credentials_ciphertext,env),verifier=(await decryptProviderData(grant.verifier_ciphertext,env)).verifier;
 const redirectUri=new URL('/api/account-connections/callback',url.origin).href;
 const response=await fetch(google?'https://oauth2.googleapis.com/token':'https://iam.yoco.com/oauth2/token',{method:'POST',redirect:'manual',signal:AbortSignal.timeout(10000),headers:{'Content-Type':'application/x-www-form-urlencoded'},
  body:new URLSearchParams({code,client_id:credentials.clientId,client_secret:credentials.clientSecret,redirect_uri:redirectUri,grant_type:'authorization_code',...(google?{code_verifier:verifier}:{})})});
 const token=await response.json().catch(()=>null);
 if(!response.ok||typeof token?.access_token!=='string'||typeof token?.refresh_token!=='string'){
  await audit(db,provider,'verification-failed',{errorCode:'oauth-exchange-failed'});
  return noStore(json({error:provider+' OAuth exchange failed',status:response.status===400?'EXPIRED':'UNAVAILABLE'},502));
 }
 const scopes=token.scope?.split(' ')??[];
 let identity;try{identity=google?await verifyGoogleAccessToken(token.access_token,credentials.expectedEmail):await verifyYocoIdentity(token.access_token);}catch(error){
  const code=safeProviderError(error);await audit(db,provider,'verification-failed',{errorCode:code});
  return noStore(json({error:google&&code==='business-identity-mismatch'?'authorized Google account is not the owner-confirmed business sender':provider+' identity verification failed',status:'UNAVAILABLE'},403));
 }
 const scoped=google?scopes.includes('https://www.googleapis.com/auth/gmail.send')&&scopes.includes('https://www.googleapis.com/auth/gmail.readonly'):scopes.includes('business/orders:read');
 const updated={...credentials,accessToken:token.access_token,refreshToken:token.refresh_token,expiresAt:Date.now()+Number(token.expires_in||(google?3600:1209599))*1000,scope:token.scope||''};
 const evidence=google?{authenticated:true,emailVerified:true,email:identity.email,sendScope:scopes.includes('https://www.googleapis.com/auth/gmail.send'),readOnlyInboxScope:scopes.includes('https://www.googleapis.com/auth/gmail.readonly')}:
  {authenticated:true,merchantIdentity:true,businessId:identity.businessId,businessCount:identity.businessCount,...(scoped?await verifyYocoPayments(token.access_token):{})};
 const accountLabel=google?identity.email:'Yoco business '+identity.businessId,status=scoped?'VERIFIED':'UNAVAILABLE',errorCode=scoped?null:(google?'gmail-scope-missing':'scope-required');
 await db.prepare(`UPDATE provider_connections SET credentials_ciphertext=?,status=?,account_label=?,evidence_json=?,scopes_json=?,expires_at=?,verified_at=?,last_checked_at=?,error_code=?,updated_at=? WHERE tenant_id=? AND provider=?`)
  .bind(await encryptProviderData(updated,env),status,accountLabel,JSON.stringify(evidence),JSON.stringify(scopes),Math.floor(updated.expiresAt/1000),scoped?now():null,now(),errorCode,now(),tenant,provider).run();
 const auditedScopes=scopes.filter(scope=>scope==='business/orders:read'||scope==='offline_access'||scope==='openid'||scope==='https://www.googleapis.com/auth/gmail.send'||scope==='https://www.googleapis.com/auth/gmail.readonly');
 await audit(db,provider,scoped?'oauth-connected':'verification-failed',{accountVerified:true,scopes:auditedScopes,errorCode});
 return new Response(null,{status:302,headers:{Location:'/command#account-connections', 'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
}
