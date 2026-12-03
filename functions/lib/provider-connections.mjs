const tenant='prime8pixels';
const encoder=new TextEncoder();
const dec=new TextDecoder();
const providers=['gmail','paypal','payfast','paystack','yoco','binance','vast','runpod','groq','salad','salad-ai','lightning'];
const now=()=>Math.floor(Date.now()/1000);
const safeLabel=value=>typeof value==='string'?value.slice(0,180):null;

function keyBytes(env) {
 const value=env?.PROVIDER_CONNECTION_ENCRYPTION_KEY;
 if(typeof value!=='string'||!/^[a-f0-9]{64}$/i.test(value)) throw Error('encryption-unconfigured');
 return Uint8Array.from(value.match(/../g),x=>parseInt(x,16));
}
async function aesKey(env,usages) { return crypto.subtle.importKey('raw',keyBytes(env),{name:'AES-GCM'},false,usages); }
const b64=bytes=>btoa(String.fromCharCode(...bytes));
const unb64=value=>Uint8Array.from(atob(value),c=>c.charCodeAt(0));
export async function encryptProviderData(value,env) {
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const key=await aesKey(env,['encrypt']);
 const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode('prime8pixels-provider-v1')},key,encoder.encode(JSON.stringify(value)));
 return b64(new Uint8Array([...iv,...new Uint8Array(ciphertext)]));
}
export async function decryptProviderData(value,env) {
 try {
  const packed=unb64(value),iv=packed.slice(0,12),ciphertext=packed.slice(12);
  const key=await aesKey(env,['decrypt']);
  const plaintext=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:encoder.encode('prime8pixels-provider-v1')},key,ciphertext);
  return JSON.parse(dec.decode(plaintext));
 } catch { throw Error('credential-decryption-failed'); }
}
export function providerCatalog() {
 return [
  {provider:'gmail',auth:'Google OAuth 2.0',checks:['verified email','Gmail send scope'],financial:false},
  {provider:'paypal',auth:'PayPal OAuth client credentials',checks:['provider API authentication','available balance'],financial:true},
  {provider:'payfast',auth:'Merchant ID and passphrase',checks:['PayFast API authentication'],financial:false},
  {provider:'paystack',auth:'Paystack server API key',checks:['authenticated available balances','read-only balance ledger'],financial:true},
  {provider:'yoco',auth:'Yoco OAuth 2.0',checks:['merchant identity','business/orders:read permission','read-only payments endpoint'],financial:true},
  {provider:'binance',auth:'Read-only API key and secret',checks:['read-only permissions','account balances'],financial:true},
  {provider:'vast',auth:'Vast API key',checks:['account identity','provider credit'],financial:true},
  {provider:'runpod',auth:'Runpod API key',checks:['API authentication','resource inventory'],financial:false},
  {provider:'groq',auth:'Groq API key',checks:['API authentication','available model list'],financial:false},
  {provider:'salad',auth:'SaladCloud Container Management API key',checks:['read-only container inventory'],financial:false},
  {provider:'salad-ai',auth:'Salad AI Gateway bearer key',checks:['live model catalogue','published rates'],financial:false},
  {provider:'lightning',auth:'Not connected',checks:['no supported non-billable balance endpoint configured'],financial:false},
 ];
}
export function publicConnectionRows(rows,at=now()) {
 const byProvider=new Map(rows.map(row=>[row.provider,row]));
 return providerCatalog().map(item=>{
  const row=byProvider.get(item.provider);
  let status=row?.status??(item.provider==='lightning'?'UNAVAILABLE':'UNCONFIGURED');
  if(row?.expires_at&&row.expires_at<=at) status='EXPIRED';
  let evidence={};
  try { evidence=JSON.parse(row?.evidence_json||'{}'); } catch {}
  const classification=item.provider==='lightning'?'UNSUPPORTED':status==='VERIFIED'?'VERIFIED':status==='CONNECTED'?'CONNECTED BUT UNVERIFIED':
   status==='EXPIRED'?'AUTHORIZATION REQUIRED':status==='UNAVAILABLE'?'FAILED':'AUTHORIZATION REQUIRED';
  return {provider:item.provider,status,classification,auth:item.auth,checks:item.checks,financial:item.financial,
   accountLabel:safeLabel(row?.account_label),evidence,verifiedAt:row?.verified_at??null,lastCheckedAt:row?.last_checked_at??null,
   errorCode:row?.error_code??null,scopes:(()=>{try{return JSON.parse(row?.scopes_json||'[]')}catch{return[]}})()};
 });
}

function md5(input) {
 const bytes=encoder.encode(input),bitLength=bytes.length*8;
 const total=Math.ceil((bytes.length+9)/64)*64,padded=new Uint8Array(total);padded.set(bytes);padded[bytes.length]=0x80;
 const view=new DataView(padded.buffer);view.setUint32(total-8,bitLength>>>0,true);view.setUint32(total-4,Math.floor(bitLength/0x100000000),true);
 const shifts=[7,12,17,22,5,9,14,20,4,11,16,23,6,10,15,21];
 const k=Array.from({length:64},(_,i)=>Math.floor(Math.abs(Math.sin(i+1))*0x100000000)>>>0);
 let a0=0x67452301|0,b0=0xefcdab89|0,c0=0x98badcfe|0,d0=0x10325476|0;
 for(let offset=0;offset<total;offset+=64){
  const m=Array.from({length:16},(_,i)=>view.getInt32(offset+i*4,true));let a=a0,b=b0,c=c0,d=d0;
  for(let i=0;i<64;i++){
   let f,g,s;
   if(i<16){f=(b&c)|(~b&d);g=i;s=shifts[i%4]}
   else if(i<32){f=(d&b)|(~d&c);g=(5*i+1)%16;s=shifts[4+i%4]}
   else if(i<48){f=b^c^d;g=(3*i+5)%16;s=shifts[8+i%4]}
   else{f=c^(b|~d);g=(7*i)%16;s=shifts[12+i%4]}
   const sum=(a+f+k[i]+m[g])|0,rot=(sum<<s)|(sum>>>(32-s));
   a=d;d=c;c=b;b=(b+rot)|0;
  }
  a0=(a0+a)|0;b0=(b0+b)|0;c0=(c0+c)|0;d0=(d0+d)|0;
 }
 return [a0,b0,c0,d0].map(x=>[0,8,16,24].map(n=>((x>>>n)&255).toString(16).padStart(2,'0')).join('')).join('');
}
function payfastEncode(value) {
 return encodeURIComponent(String(value)).replace(/[!'()*~]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase()).replace(/%20/g,'+');
}
function payfastSignature(values,passphrase) {
 const body=Object.entries(values).filter(([,v])=>v!==undefined&&v!==null&&v!=='').sort(([a],[b])=>a.localeCompare(b))
  .map(([k,v])=>payfastEncode(k)+'='+payfastEncode(v)).join('&');
 return md5(body+(body?'&':'')+'passphrase='+payfastEncode(passphrase)).toLowerCase();
}
async function readJson(response) { try { return await response.json(); } catch { return null; } }
async function request(url,options={}) {
 const response=await fetch(url,{...options,redirect:'manual',signal:AbortSignal.timeout(8000)});
 if(response.status>=300&&response.status<400) throw Error('provider-redirect-denied');
 return response;
}
const bearer=value=>({Authorization:'Bearer '+value,Accept:'application/json'});
const internalFailure=code=>Object.assign(new Error('provider-check-failed'),{code});

export async function verifyApiProvider(provider,credentials) {
 if(provider==='groq'){
  const r=await request('https://api.groq.com/openai/v1/models',{headers:bearer(credentials.apiKey)});
  const data=await readJson(r);if(!r.ok||!Array.isArray(data?.data))throw internalFailure(r.status===401?'invalid-credential':'provider-unavailable');
  return {accountLabel:'Groq API key',evidence:{authenticated:true,modelsAvailable:data.data.length,financialBalance:'unavailable'}};
 }
 if(provider==='salad-ai'){
  const r=await request('https://ai.salad.cloud/v1/models',{headers:bearer(credentials.apiKey)});
  const data=await readJson(r);if(!r.ok||!Array.isArray(data?.data)||!data.data.every(model=>typeof model?.id==='string'))
   throw internalFailure(r.status===401||r.status===403?'invalid-credential':'provider-unavailable');
  const published={
   'qwen3.6-35b-a3b':{inputUsdPerMillion:0.06,outputUsdPerMillion:0.95,contextTokens:262144,capabilities:['chat','streaming','tools','structured-output','reasoning','text','image']},
   'qwen3.6-27b':{inputUsdPerMillion:0.29,outputUsdPerMillion:1.90,contextTokens:262144,capabilities:['chat','streaming','tools','structured-output','reasoning','text','image']},
   'qwen3.5-35b-a3b':{inputUsdPerMillion:0.06,outputUsdPerMillion:0.90,contextTokens:262144,capabilities:['chat','streaming','tools','structured-output','reasoning','text','image']},
   'qwen3.5-9b':{inputUsdPerMillion:0.07,outputUsdPerMillion:0.23,contextTokens:262144,capabilities:['chat','streaming','tools','structured-output','reasoning','text','image']},
  };
  const models=data.data.slice(0,200).map(model=>({id:model.id,ownedBy:typeof model.owned_by==='string'?model.owned_by.slice(0,80):null,
   ...(published[model.id]??{pricing:'unpublished',contextTokens:null,capabilities:[]})}));
  return {accountLabel:'Salad AI Gateway',evidence:{authenticated:true,modelCatalogue:models,pricingSource:'https://docs.salad.com/ai-gateway/reference/pricing',
   catalogueSource:'https://ai.salad.cloud/v1/models',creditBalance:'not-verified',billableInferenceAuthorized:false}};
 }
 if(provider==='vast'){
  const r=await request('https://cloud.vast.ai/api/v0/users/current/',{headers:bearer(credentials.apiKey)});
  const data=await readJson(r),user=data?.user??data;
  if(!r.ok||!user||(!Number.isFinite(user.id)&&typeof user.email!=='string'))throw internalFailure(r.status===401?'invalid-credential':'provider-unavailable');
  const balance=Number.isFinite(user.balance)?user.balance:null;
  return {accountLabel:typeof user.email==='string'?user.email:'Vast account '+String(user.id),evidence:{authenticated:true,providerCreditUsd:balance,providerCreditIsUnrestrictedCash:false}};
 }
 if(provider==='runpod'){
  const r=await request('https://rest.runpod.io/v1/pods',{headers:bearer(credentials.apiKey)});
  const data=await readJson(r);
  if(!r.ok||!Array.isArray(data))throw internalFailure(r.status===401?'invalid-credential':'provider-unavailable');
  return {accountLabel:'RunPod API key',evidence:{authenticated:true,resourceInventoryCount:data.length,providerBalance:'not-exposed-by-this-read-only-endpoint'}};
 }
 if(provider==='salad'){
  if(!/^[a-z0-9-]{2,80}$/i.test(credentials.organization||'')||!/^[a-z0-9-]{2,80}$/i.test(credentials.project||''))throw internalFailure('invalid-configuration');
  const org=encodeURIComponent(credentials.organization),project=encodeURIComponent(credentials.project);
  const r=await request(`https://api.salad.com/api/public/organizations/${org}/projects/${project}/containers`,{headers:{'Salad-Api-Key':credentials.apiKey,Accept:'application/json'}});
  const data=await readJson(r);const items=data?.items??data?.container_groups;
  if(!r.ok||!Array.isArray(items))throw internalFailure(r.status===401||r.status===403?'invalid-credential':'provider-unavailable');
  return {accountLabel:credentials.organization+'/'+credentials.project,evidence:{authenticated:true,containerGroups:items.length,providerBalance:'unavailable'}};
 }
 if(provider==='paystack'){
  const r=await request('https://api.paystack.co/balance',{headers:bearer(credentials.apiKey)});
  const data=await readJson(r);if(!r.ok||data?.status!==true||!Array.isArray(data.data))throw internalFailure(r.status===401?'invalid-credential':'provider-unavailable');
  const testMode=credentials.apiKey.startsWith('sk_test_');
  const balances=data.data.filter(item=>typeof item.currency==='string'&&Number.isSafeInteger(item.balance)).map(item=>({currency:item.currency,
   balanceMinor:item.balance,available:item.balance/100,providerBalance:true,unrestrictedBankCash:false,liveSettlementFunds:!testMode}));
  return {accountLabel:'Paystack integration',evidence:{authenticated:true,testMode,balances,
   settlementEligible:!testMode,settlementMethod:'provider balance; payout/bank settlement not established'}};
 }
 if(provider==='binance'){
  const timestamp=Date.now(),query=`recvWindow=5000&timestamp=${timestamp}`;
  const key=await crypto.subtle.importKey('raw',encoder.encode(credentials.apiSecret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const sig=new Uint8Array(await crypto.subtle.sign('HMAC',key,encoder.encode(query)));
  const signature=Array.from(sig,b=>b.toString(16).padStart(2,'0')).join('');
  const r=await request('https://api.binance.com/api/v3/account?'+query+'&signature='+signature,{headers:{'X-MBX-APIKEY':credentials.apiKey,Accept:'application/json'}});
  const data=await readJson(r);
  if(!r.ok||typeof data?.canTrade!=='boolean'||typeof data?.canWithdraw!=='boolean')throw internalFailure(r.status===401||r.status===403?'invalid-credential':'provider-unavailable');
  if(data.canTrade||data.canWithdraw)throw internalFailure('api-key-not-read-only');
  const balances=Array.isArray(data.balances)?data.balances.filter(b=>Number(b.free)>0||Number(b.locked)>0).map(b=>({asset:String(b.asset).slice(0,12),free:Number(b.free),locked:Number(b.locked)})):[];
  return {accountLabel:'Binance read-only account',evidence:{authenticated:true,canTrade:data.canTrade,canWithdraw:data.canWithdraw,balances,unrestrictedUsdReserve:0}};
 }
 if(provider==='payfast'){
  const timestamp=new Date().toISOString().replace(/\.\d{3}Z$/,'+00:00');
  const fields={'merchant-id':credentials.merchantId,timestamp,version:'v1'};
  const signature=payfastSignature(fields,credentials.passphrase);
  const r=await request('https://api.payfast.co.za/ping',{headers:{'merchant-id':credentials.merchantId,timestamp,version:'v1',signature,Accept:'application/json'}});
  const text=await r.text();let data=null;try{data=JSON.parse(text);}catch{}
  const body=data?.data??data;
  if(!r.ok||!(data?.status==='success'||body===true||body==='Payfast API'||text.includes('Payfast API')))
   throw internalFailure(r.status===401||r.status===403?'invalid-credential':'provider-unavailable');
  return {accountLabel:'PayFast merchant '+credentials.merchantId,evidence:{authenticated:true,apiReachable:true,balance:'not-exposed-by-ping'}};
 }
 throw internalFailure(provider==='lightning'?'read-only-api-unavailable':'provider-not-supported');
}

export async function verifyYocoIdentity(accessToken) {
 const r=await request('https://iam.yoco.com/userinfo',{headers:bearer(accessToken)});
 const data=await readJson(r);
 if(!r.ok||typeof data?.user_id!=='string'||typeof data?.default_business_id!=='string')
  throw internalFailure(r.status===401?'expired-token':'provider-unavailable');
 return {userId:data.user_id,businessId:data.default_business_id,businessCount:Array.isArray(data.business_ids)?data.business_ids.length:0};
}

export async function verifyYocoPayments(accessToken) {
 const r=await request('https://api.yoco.com/v1/payments/?limit=1',{headers:bearer(accessToken)});
 const data=await readJson(r);
 if(!r.ok||!Array.isArray(data?.data))throw internalFailure(r.status===401?'expired-token':r.status===403?'scope-required':'provider-unavailable');
 return {latestPaymentRecordsReturned:data.data.length,paymentRecordEndpoint:'verified-read-only',bankSettlement:'not-established'};
}

export async function verifyPayPal(credentials) {
 const api=credentials.environment==='sandbox'?'https://api-m.sandbox.paypal.com':'https://api-m.paypal.com';
 const encoded=btoa(credentials.clientId+':'+credentials.clientSecret);
 const tokenResponse=await request(api+'/v1/oauth2/token',{method:'POST',headers:{Authorization:'Basic '+encoded,'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json'},body:'grant_type=client_credentials'});
 const token=await readJson(tokenResponse);
 if(!tokenResponse.ok||typeof token?.access_token!=='string')throw internalFailure(tokenResponse.status===401?'invalid-credential':'provider-unavailable');
 const scopes=typeof token.scope==='string'?token.scope.split(' ').filter(Boolean):[];
 if(scopes.some(scope=>!scope.endsWith('/read')&&!scope.endsWith('.read')&&!scope.includes('openid')))
  throw internalFailure('api-key-not-read-only');
 if(!scopes.some(scope=>scope.includes('/reporting/balances/read')))
  throw internalFailure('reporting-scope-required');
 const balanceResponse=await request(api+'/v1/reporting/balances',{headers:bearer(token.access_token)});
 const balances=await readJson(balanceResponse);
 if(!balanceResponse.ok||!Array.isArray(balances?.balances))throw internalFailure(balanceResponse.status===401||balanceResponse.status===403?'reporting-scope-required':'provider-unavailable');
 return {accountLabel:'PayPal REST application',evidence:{authenticated:true,balances:balances.balances.map(row=>({currency_code:String(row.currency_code||'').slice(0,4),available:Number(row.available_balance?.value||row.primary_currency?.value||0),primary:Boolean(row.primary)})),balanceType:'provider balance; unrestricted bank cash not established'},scopes};
}

export async function verifyGoogleAccessToken(accessToken,expectedEmail='prim8pixels777@gmail.com',fetcher=fetch) {
 const r=await fetcher('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:'Bearer '+accessToken},redirect:'manual',signal:AbortSignal.timeout(8000)});
 const data=await readJson(r);
 if(!r.ok||typeof data?.email!=='string'||data.email_verified!==true||typeof data.sub!=='string')throw internalFailure(r.status===401?'expired-token':'provider-unavailable');
 if(typeof expectedEmail!=='string'||data.email.toLowerCase()!==expectedEmail.toLowerCase())throw internalFailure('business-identity-mismatch');
 return {email:data.email,subject:data.sub};
}

export function randomOAuthValue(bytes=32) {
 return Array.from(crypto.getRandomValues(new Uint8Array(bytes)),b=>b.toString(16).padStart(2,'0')).join('');
}
export async function sha256(value) {
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(value))),b=>b.toString(16).padStart(2,'0')).join('');
}
export async function pkceChallenge(verifier) {
 return b64(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(verifier)))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
export const supportedProvider=provider=>providers.includes(provider);
export const connectionNow=now;
export const safeProviderError=error=>['invalid-credential','provider-unavailable','provider-redirect-denied','api-key-not-read-only','reporting-scope-required','scope-required','business-identity-mismatch','expired-token','read-only-api-unavailable','provider-not-supported','encryption-unconfigured','credential-decryption-failed','invalid-configuration'].includes(error?.code)?error.code:'provider-unavailable';
