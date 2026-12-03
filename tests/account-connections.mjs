import assert from 'node:assert/strict';
import { createOwnerFixture,fixturePin } from '../scripts/owner-test-fixture.mjs';
import { onRequestGet,onRequestPost } from '../functions/api/account-connections.js';
import { onRequest as googleCallback } from '../functions/api/account-connections/callback.js';
import { decryptProviderData,encryptProviderData,safeProviderError,verifyApiProvider,verifyPayPal } from '../functions/lib/provider-connections.mjs';

const f=await createOwnerFixture();
const originalFetch=globalThis.fetch;
try {
 const {sql,env,origin,request,assertion,now}=f;
 const key=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
 env.PROVIDER_CONNECTION_ENCRYPTION_KEY=key;
 const pin=fixturePin();
 sql.prepare('UPDATE owner_auth SET enrollment_expires=? WHERE id=1').run(now()+300);
 assert.equal((await request('owner-auth',{data:{action:'enroll',pin}})).status,200);
 const signedIn=await request('owner-auth',{data:{action:'pin',pin}});
 const cookie=signedIn.headers.get('Set-Cookie').split(';')[0];
 const endpoint=(handler,path,method='GET',body)=>handler({env,params:{},request:new Request(origin+path,{method,
  headers:{'Cf-Access-Jwt-Assertion':assertion,Cookie:cookie,...(body?{Origin:origin,'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})})});

 const cryptoFixture=await encryptProviderData({privateValue:'fixture'},env);
 assert.deepEqual(await decryptProviderData(cryptoFixture,env),{privateValue:'fixture'});
 await assert.rejects(()=>decryptProviderData(cryptoFixture,{PROVIDER_CONNECTION_ENCRYPTION_KEY:'0'.repeat(64)}));

 let googleGranted=false,yocoGranted=false;
 globalThis.fetch=async (url,options={})=>{
  const href=String(url);
  if(href==='https://api.groq.com/openai/v1/models')return Response.json({data:[{id:'fixture-model'}]});
  if(href.startsWith('https://api.binance.com/api/v3/account?')){
   assert.equal(options.method,undefined);assert.equal(options.body,undefined);assert.equal(options.headers['X-MBX-APIKEY'],'synthetic-readonly-key');
   return Response.json({canTrade:false,canWithdraw:false,balances:[{asset:'USDT',free:'12.50',locked:'0'}]});
  }
  if(href==='https://cloud.vast.ai/api/v0/users/current/')return Response.json({user:{id:7,email:'owner@example.test',balance:4.25}});
  if(href==='https://rest.runpod.io/v1/pods')return Response.json([]);
  if(href==='https://api.salad.com/api/public/organizations/acme/projects/production/containers'){
   assert.equal(options.headers['Salad-Api-Key'],'synthetic-salad-key');assert.equal(options.headers.Authorization,undefined);
   return Response.json({items:[]});
  }
  if(href==='https://ai.salad.cloud/v1/models'){
   assert.equal(options.method,undefined);assert.equal(options.headers.Authorization,'Bearer synthetic-salad-ai-key');
   return Response.json({data:[{id:'qwen3.6-35b-a3b',owned_by:'salad'},{id:'new-live-model',owned_by:'salad'}]});
  }
  if(href==='https://api.paystack.co/balance'){
   assert.equal(options.method,undefined);assert.equal(options.headers.Authorization,'Bearer sk_live_fixture_key');
   return Response.json({status:true,data:[{currency:'ZAR',balance:12500}]});
  }
  if(href==='https://iam.yoco.com/oauth2/token'&&options.method==='POST'){
   assert.equal(new URLSearchParams(options.body).get('grant_type'),'authorization_code');
   return Response.json({access_token:'synthetic-yoco-access',refresh_token:'synthetic-yoco-refresh',expires_in:1209599,scope:'openid offline_access business/orders:read'});
  }
  if(href==='https://iam.yoco.com/userinfo'){
   yocoGranted=true;assert.equal(options.headers.Authorization,'Bearer synthetic-yoco-access');
   return Response.json({user_id:'merchant-1',default_business_id:'business-1',business_ids:['business-1']});
  }
  if(href==='https://api.yoco.com/v1/payments/?limit=1'){
   assert.equal(options.headers.Authorization,'Bearer synthetic-yoco-access');return Response.json({data:[],next_cursor:null});
  }
  if(href==='https://api-m.paypal.com/v1/oauth2/token'){
   assert.equal(options.method,'POST');assert.equal(options.body,'grant_type=client_credentials');
   return Response.json({access_token:'synthetic-paypal-token',scope:'https://uri.paypal.com/services/reporting/balances/read'});
  }
  if(href==='https://api-m.paypal.com/v1/reporting/balances'){
   assert.equal(options.method,undefined);assert.equal(options.headers.Authorization,'Bearer synthetic-paypal-token');
   return Response.json({balances:[{currency_code:'USD',available_balance:{value:'4.00'},primary:true}]});
  }
  if(href==='https://oauth2.googleapis.com/token'&&options.method==='POST')return Response.json({access_token:'synthetic-access-token',refresh_token:'synthetic-refresh-token',expires_in:3600,
   scope:'openid email https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly'});
  if(href==='https://openidconnect.googleapis.com/v1/userinfo'){
   googleGranted=true;assert.equal(options.headers.Authorization,'Bearer synthetic-access-token');
   return Response.json({sub:'fixture-business-sub',email:'prim8pixels777@gmail.com',email_verified:true});
  }
  if(href==='https://prime8pixels-owner.test/api/owner-auth')return originalFetch(url,options);
  if(href==='https://owner-test.cloudflareaccess.com/cdn-cgi/access/certs')return originalFetch(url,options);
  throw Error('Unexpected provider request '+href);
 };

 const saved=await endpoint(onRequestPost,'/api/account-connections','POST',{action:'connect',provider:'groq',credentials:{apiKey:'gsk_synthetic_test_key_1234567890'}});
 assert.equal(saved.status,200);
 const savedBody=await saved.json();assert.equal(savedBody.status,'VERIFIED');
 assert.equal(JSON.stringify(savedBody).includes('gsk_synthetic_test_key'),false);
 const encrypted=sql.prepare("SELECT credentials_ciphertext FROM provider_connections WHERE provider='groq'").get().credentials_ciphertext;
 assert.equal(encrypted.includes('gsk_synthetic_test_key'),false);
 assert.deepEqual(await decryptProviderData(encrypted,env),{apiKey:'gsk_synthetic_test_key_1234567890'});
 assert.throws(()=>sql.exec("UPDATE provider_connection_audit SET details='{}'"),/append-only/);
 assert.throws(()=>sql.exec('DELETE FROM provider_connection_audit'),/append-only/);
 const binance=await verifyApiProvider('binance',{apiKey:'synthetic-readonly-key',apiSecret:'synthetic-readonly-secret'});
 assert.equal(binance.evidence.canTrade,false);assert.equal(binance.evidence.canWithdraw,false);assert.equal(binance.evidence.balances[0].asset,'USDT');
 const vast=await verifyApiProvider('vast',{apiKey:'synthetic-vast-key'});
 assert.equal(vast.evidence.providerCreditIsUnrestrictedCash,false);assert.equal(vast.evidence.providerCreditUsd,4.25);
 assert.equal((await verifyApiProvider('runpod',{apiKey:'synthetic-runpod-key'})).evidence.resourceInventoryCount,0);
 assert.equal((await verifyApiProvider('salad',{apiKey:'synthetic-salad-key',organization:'acme',project:'production'})).evidence.containerGroups,0);
 const saladAi=await verifyApiProvider('salad-ai',{apiKey:'synthetic-salad-ai-key',organization:'gpucompute1'});
 assert.equal(saladAi.evidence.authenticated,true);assert.equal(saladAi.evidence.modelCatalogue.length,2);
 assert.equal(saladAi.evidence.modelCatalogue[0].inputUsdPerMillion,0.06);assert.equal(saladAi.evidence.billableInferenceAuthorized,false);
 const paystack=await verifyApiProvider('paystack',{apiKey:'sk_live_fixture_key'});
 assert.equal(paystack.evidence.balances[0].available,125);assert.equal(paystack.evidence.balances[0].unrestrictedBankCash,false);
 const paypal=await verifyPayPal({clientId:'synthetic-paypal-client',clientSecret:'synthetic-paypal-secret',environment:'live'});
 assert.equal(paypal.evidence.balances[0].available,4);assert.equal(paypal.evidence.balanceType,'provider balance; unrestricted bank cash not established');
 const safeFetch=globalThis.fetch;
 globalThis.fetch=async (url,options={})=>String(url)==='https://api-m.paypal.com/v1/oauth2/token'
  ?Response.json({access_token:'bad-scope',scope:'https://uri.paypal.com/services/payments/payment'}):safeFetch(url,options);
 await assert.rejects(()=>verifyPayPal({clientId:'synthetic',clientSecret:'synthetic',environment:'live'}),error=>safeProviderError(error)==='api-key-not-read-only');
 globalThis.fetch=safeFetch;

 const gmail=await endpoint(onRequestPost,'/api/account-connections','POST',{action:'connect',provider:'gmail',credentials:{
  clientId:'synthetic-client.apps.googleusercontent.com',clientSecret:'synthetic-client-secret-value',expectedEmail:'prim8pixels777@gmail.com'}});
 assert.equal(gmail.status,200);assert.equal((await gmail.json()).status,'CONNECTED');
 const start=await endpoint(onRequestGet,'/api/account-connections?action=authorize&provider=gmail');
 assert.equal(start.status,302);const authorization=new URL(start.headers.get('Location'));
 assert.equal(authorization.hostname,'accounts.google.com');
 assert.equal(authorization.searchParams.get('redirect_uri'),origin+'/api/account-connections/callback');
 assert.equal(authorization.searchParams.get('code_challenge_method'),'S256');
 assert.ok(authorization.searchParams.get('scope').includes('gmail.send'));
 assert.ok(authorization.searchParams.get('scope').includes('gmail.readonly'));
 const callback=await googleCallback({env,params:{},request:new Request(origin+'/api/account-connections/callback?state='+encodeURIComponent(authorization.searchParams.get('state'))+'&code=synthetic-code',
  {headers:{'Cf-Access-Jwt-Assertion':assertion,Cookie:cookie}})});
 assert.equal(callback.status,302);assert.equal(googleGranted,true);
 const gmailRow=sql.prepare("SELECT status,account_label,scopes_json FROM provider_connections WHERE provider='gmail'").get();
 assert.equal(gmailRow.status,'VERIFIED');assert.equal(gmailRow.account_label,'prim8pixels777@gmail.com');assert.ok(gmailRow.scopes_json.includes('gmail.send'));
 const usedState=await googleCallback({env,params:{},request:new Request(origin+'/api/account-connections/callback?state='+encodeURIComponent(authorization.searchParams.get('state'))+'&code=again',
  {headers:{'Cf-Access-Jwt-Assertion':assertion,Cookie:cookie}})});
 assert.equal(usedState.status,400);

 const yoco=await endpoint(onRequestPost,'/api/account-connections','POST',{action:'connect',provider:'yoco',credentials:{clientId:'synthetic-yoco-client',clientSecret:'synthetic-yoco-client-secret'}});
 assert.equal(yoco.status,200);assert.equal((await yoco.json()).oauthRequired,true);
 const yocoStart=await endpoint(onRequestGet,'/api/account-connections?action=authorize&provider=yoco');
 assert.equal(yocoStart.status,302);const yocoAuthorization=new URL(yocoStart.headers.get('Location'));
 assert.equal(yocoAuthorization.origin,'https://iam.yoco.com');assert.equal(yocoAuthorization.pathname,'/oauth2/auth');
 assert.ok(yocoAuthorization.searchParams.get('scope').includes('business/orders:read'));
 const yocoCallback=await googleCallback({env,params:{},request:new Request(origin+'/api/account-connections/callback?state='+encodeURIComponent(yocoAuthorization.searchParams.get('state'))+'&code=synthetic-yoco-code',
  {headers:{'Cf-Access-Jwt-Assertion':assertion,Cookie:cookie}})});
 assert.equal(yocoCallback.status,302);assert.equal(yocoGranted,true);
 const yocoRow=sql.prepare("SELECT status,account_label FROM provider_connections WHERE provider='yoco'").get();
 assert.equal(yocoRow.status,'VERIFIED');assert.equal(yocoRow.account_label,'Yoco business business-1');

 const status=await endpoint(onRequestGet,'/api/account-connections');assert.equal(status.status,200);
 const publicState=await status.json();assert.equal(publicState.connections.find(x=>x.provider==='gmail').status,'VERIFIED');
 assert.equal(JSON.stringify(publicState).includes('synthetic-client-secret-value'),false);
 assert.equal(JSON.stringify(publicState).includes('synthetic-refresh-token'),false);
 const disconnected=await endpoint(onRequestPost,'/api/account-connections','POST',{action:'disconnect',provider:'groq'});
 assert.equal(disconnected.status,200);assert.equal(sql.prepare("SELECT 1 FROM provider_connections WHERE provider='groq'").get(),undefined);
 const statementCsv='transaction_id,date,status,currency,gross,fee,net,order_reference\n'+
  'BANK-TXN-001,2026-12-01,cleared,ZAR,1000.00,25.00,975.00,P8-ORDER-1\n'+
  'BANK-TXN-002,2026-12-02,settled,ZAR,500.00,10.00,490.00,P8-ORDER-2\n'+
  'BANK-PENDING,2026-12-02,pending,ZAR,300.00,0.00,300.00,P8-ORDER-3\n';
 const form=new FormData();form.set('institution','Synthetic bank');form.set('statement',new File([statementCsv],'statement.csv',{type:'text/csv'}));
 const upload=await onRequestPost({env,request:new Request(origin+'/api/account-connections',{method:'POST',headers:{
  'Cf-Access-Jwt-Assertion':assertion,Cookie:cookie,Origin:origin},body:form})});
 assert.equal(upload.status,201);const imported=(await upload.json()).statement;
 assert.equal(imported.status,'PENDING_OWNER_REVIEW');assert.equal(imported.independentVerification,false);
 assert.equal(imported.transactionCount,2);assert.equal(imported.pendingCount,1);assert.equal(imported.clearedGrossCents,150000);
 assert.equal(imported.feesCents,3500);assert.equal(imported.clearedNetCents,146500);
 assert.equal(sql.prepare('SELECT COUNT(*) count FROM workspace_records WHERE kind=\'revenue\'').get().count,0);
 assert.equal(sql.prepare("SELECT COUNT(*) count FROM provider_statement_transactions WHERE transaction_ref_sha256='BANK-TXN-001'").get().count,0);
 const reviewed=await endpoint(onRequestPost,'/api/account-connections','POST',{action:'attest-statement',id:imported.id,confirmed:true});
 assert.equal(reviewed.status,200);assert.equal((await reviewed.json()).independentVerification,false);
 console.log('Owner-only encrypted credentials, read-only Groq check, Google OAuth/PKCE callback, single-use state, manual statement reconciliation, fee/pending separation and zero fabricated revenue: PASS');
} finally {
 globalThis.fetch=originalFetch;
 f.close();
}
