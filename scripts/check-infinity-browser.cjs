const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const base = process.env.SITE_URL ||
 'http://127.0.0.1:8080/';

const token = 'a'.repeat(64);

const run =
 '11111111-1111-4111-8111-111111111111';

const evidence =
 '22222222-2222-4222-8222-222222222222';

const job =
 '33333333-3333-4333-8333-333333333333';

async function verify(){

 const browser=await chromium.launch();

 try{

  const page=await browser.newPage({
   viewport:{width:390,height:844},
   isMobile:true,
   hasTouch:true
  });

  const errors=[];
  const requests=[];

  page.on('pageerror',error=>{
   errors.push(error.message);
  });

  await page.route('**/api/infinity',async route=>{

   assert.equal(
    route.request().headers().authorization,
    'Bearer '+token
   );

   await route.fulfill({
    json:{
     version:'infinity-x-v2',
     observedAt:new Date().toISOString(),
     opportunities:[],
     research:[],
     workforce:[],
     runs:[],
     tasks:[],
     commercial:[],
     drafts:[],
     approvals:[],
     recovery:[],
     controls:{},
     capacity:{},
     boundaries:{
      readOnly:true,
      outboundEnabled:false,
      financialTransactions:false,
      automaticPublication:false
     }
    }
   });

  });

  await page.route(
   '**/api/orchestration**',
   async route=>{

    const request=route.request();

    assert.equal(
     request.headers().authorization,
     'Bearer '+token
    );

    if(request.method()==='GET'){

     const url=new URL(request.url());

     await route.fulfill({
      json:url.searchParams.has('id')
       ?{run:{id:run},tasks:[{specialist:'copywriting',state:'review',specialist_job_id:job}],
         evidence:[{id:evidence,specialist:'copywriting',state:'review'}]}
       :{runs:[{
         id:run,
         state:'running',
         language:'en'
        }]}
     });

     return;

    }

    requests.push(request.postDataJSON());

    await route.fulfill({
     json:{ok:true}
    });

   }
  );

  await page.route(
   '**/api/specialists',
   async route=>{

    if(route.request().method()==='POST'){

     requests.push(
      route.request().postDataJSON()
     );

    }

    await route.fulfill({
     json:{jobs:[],events:[],ok:true}
    });

   }
  );

  await page.goto(
   new URL('/command',base).href
  );

  await page.locator('#infinity-token')
   .fill(token);

  await page.locator(
   '#infinity-access button[type=submit]'
  ).click();

  await page.locator('#infinity-content')
   .waitFor({state:'visible'});

  console.log('DASHBOARD LOADING: PASS');

  const panel=page.locator('#infinity-content');

  const directory=panel.locator('section')
   .filter({has:page.getByRole('heading',{
    name:'Workflow directory',
    exact:true
   })});

  await directory.locator('input[type=password]')
   .fill(token);

  await directory.getByRole('button',{
   name:'Load workflows'
  }).click();

  await directory.locator(
   'option[value="'+run+'"]'
  ).waitFor({state:'attached'});

  await directory.locator('select')
   .selectOption(run);

  console.log('WORKFLOW SELECTION: PASS');

  const operations=panel.locator('section')
   .filter({has:page.getByRole('heading',{
    name:'Workflow control centre',
    exact:true
   })});

  assert.equal(
   await operations.locator('input[type=text]')
    .inputValue(),
   run
  );

  await operations.locator('input[type=password]')
   .fill(token);

  await operations.getByRole('button',{
   name:'Pause workflow'
  }).click();

  assert.equal(requests.length,0);

  console.log('UNCONFIRMED MUTATION BLOCKED: PASS');

  await operations.locator('input[type=password]')
   .fill(token);

  await operations.locator('input[type=checkbox]')
   .check();

  await operations.getByRole('button',{
   name:'Pause workflow'
  }).click();

  await operations.locator('pre')
   .filter({hasText:'"ok": true'})
   .waitFor();

  assert.deepEqual(requests[0],{
   action:'pause',
   run,
   confirmed:true
  });

  console.log('PAUSE REQUEST CONTRACT: PASS');

  const approval=panel.locator('section')
   .filter({has:page.getByRole('heading',{
    name:'Specialist approval centre',
    exact:true
   })});

  const identifiers=approval.locator(
   'input[type=text]'
  );

  assert.equal(
   await identifiers.nth(0).inputValue(),
   run
  );

  await identifiers.nth(1).fill(evidence);
  await identifiers.nth(2).fill(job);

  await approval.locator('input[type=password]')
   .fill(token);

  await approval.locator('input[type=checkbox]')
   .first().check();

  await approval.getByRole('button',{
   name:'Approve evidence',
   exact:true
  }).click();

  await approval.locator('pre')
   .filter({hasText:'HTTP 200'})
   .waitFor();

  assert.equal(requests[1].action,'approve-evidence');
  assert.equal(requests[1].run,run);
  assert.equal(requests[1].evidence,evidence);
  assert.equal(requests[1].confirmed,true);

  console.log('EVIDENCE APPROVAL CONTRACT: PASS');

  await page.locator('#infinity-lock').click();

  await page.locator('#infinity-content')
   .waitFor({state:'hidden'});

  assert.equal(
   await page.locator('#infinity-token').inputValue(),
   ''
  );

  const sha256='d'.repeat(64);
  const profile={
   name:'Certification Shop',industry:'retail',domain:'https://shop.example',
   translations:{
    en:{headline:'Certification Shop',introduction:'Bicycle supplies',about:'Local retailer',services:[],products:[],faq:[]},
    af:{headline:'Sertifiseringswinkel',introduction:'Fietsbenodigdhede',about:'Plaaslike winkel',services:[],products:[],faq:[{question:'Waar?',answer:'In die dorp.'}]}
   }
  };
  const {normalizeBusinessProfile}=await import('../functions/lib/business-facts.mjs');
  const {previewWebsitePage,createWebsiteFiles,zipWebsite}=await import('../functions/lib/website-package.mjs');
  const normalized=normalizeBusinessProfile(profile);
  const files=createWebsiteFiles(normalized);
  let savedFacts, reviewedFacts=false;

  await page.route('**/api/workspace',route=>route.fulfill({json:{
   role:'operator',records:[],totals:{},conversion:[],workflow:[],
   usage:[],providers:[],snapshots:[],events:[]
  }}));
  for (const name of ['delivery','specialists','commercial']) {
   await page.route('**/api/'+name+'**',route=>route.fulfill({status:503}));
  }
  await page.route('**/api/website-vault**',async route=>{
   const request=route.request();
   assert.equal(request.headers().authorization,'Bearer '+token);
   assert(!request.url().includes(token));
   const query=new URL(request.url()).searchParams;
   if (request.method()==='POST') {
    const body=request.postDataJSON();
    if (body.action==='save-facts') savedFacts=body;
    if (body.action==='review-facts') reviewedFacts=body.state==='approved';
    return route.fulfill({json:{id:job,version:1,sha256,state:reviewedFacts?'approved':'review'}});
   }
   if (query.get('view')==='businesses') return route.fulfill({json:{businesses:[{id:evidence,title:'Certification Shop'}]}});
   if (query.get('view')==='facts') return route.fulfill({json:{facts:savedFacts?[
    {id:job,version:1,state:reviewedFacts?'approved':'review',verified_on:'2026-11-29'}
   ]:[]}});
   if (query.get('view')==='fact') return route.fulfill({json:{id:job,sha256,profile,
    source:'https://shop.example/evidence',verified_on:'2026-11-29',confidence:'observed',state:reviewedFacts?'approved':'review',events:[]}});
   if (query.get('view')==='package') return route.fulfill({contentType:'application/zip',body:Buffer.from(zipWebsite(files))});
   if (query.get('view')==='runs') return route.fulfill({json:{runs:[
    {id:run,title:'Synthetic business',created_at:1,candidate_id:evidence}
   ]}});
   if (query.has('run')) return route.fulfill({json:{
    specifications:[{id:evidence,version:1,state:'review'}],
    artifacts:[{id:job,version:1,language:'en',bytes:60,specification_id:evidence,state:'private-draft',package_sha256:sha256}]
   }});
   if (query.get('view')==='quality') return route.fulfill({json:{
    quality:{scope:'static-source',passed:true,checks:{onePrimaryHeading:true}}
   }});
   if (query.get('view')==='preview') return route.fulfill({
    contentType:'text/html',body:previewWebsitePage(normalized,query.get('lang'),query.get('page'))
   });
   return route.fulfill({json:{id:evidence,sha256,state:'review',plan:{},events:[]}});
  });
  let serviceAction;
  await page.route('**/api/service-renewals',async route=>{
   assert.equal(route.request().headers().authorization,'Bearer '+token);
   if (route.request().method()==='POST') serviceAction=route.request().postDataJSON();
   return route.fulfill({json:{
    records:[],schedules:[{id:job,title:'Synthetic monthly service',state:'active',monthly_cents:45000,next_due:'2027-01-31',completed:0,overdue:1,revision:1}],
    periods:[{schedule_id:job,due_on:'2026-11-30',monthly_cents:45000,status:'overdue',quote_state:serviceAction?'approved':'draft'}],
    projectedMonthlyCents:45000,projectedAnnualCents:540000
   }});
  });
  await page.route('**/api/privacy**',async route=>{
   assert.equal(route.request().headers().authorization,'Bearer '+token);
   const params=new URL(route.request().url()).searchParams;
   return route.fulfill({json:params.get('view')==='requests'?{
    requests:[{id:run,fact_id:job,fact_version:1,kind:'erasure',state:'erased',sha256}]
   }:params.get('view')==='verify'?{live_erasure_verified:true,providerWindowElapsed:false}:
    {categories:['email'],linkedQuotes:1,linkedDrafts:0,derived:[]}});
  });
  await page.locator('#workspace-token').fill(token);
  await page.getByRole('button',{name:'Open workspace',exact:true}).click();
  await page.getByRole('button',{name:'Load services'}).click();
  await page.locator('#service-schedule').selectOption(job);
  await page.locator('#service-period').selectOption('2026-11-30');
  await page.locator('#service-period-detail').filter({hasText:'Overdue'}).waitFor();
  page.once('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'Approve internal renewal quote'}).click();
  await page.locator('#service-period-detail').filter({hasText:'Approved'}).waitFor();
  assert.equal(serviceAction.action,'approve-draft');
  assert.equal(serviceAction.monthlyCents,45000);
  assert.equal(serviceAction.confirmed,true);

  await page.locator('#vault-fact-panel summary').click();
  await page.locator('#vault-businesses').click();
  await page.locator('#vault-business').selectOption(evidence);
  const factForm=page.locator('#vault-fact-form');
  await factForm.locator('[name=name]').fill(profile.name);
  await factForm.locator('[name=industry]').selectOption('retail');
  await factForm.locator('[name=source]').fill('https://shop.example/evidence');
  for(const lang of ['en','af']) for(const key of ['headline','introduction','about']) {
   await factForm.locator(`[name="${lang}-${key}"]`).fill(profile.translations[lang][key]);
  }
  await factForm.getByRole('button',{name:'Save new version'}).click();
  await page.locator('#vault-fact-log').waitFor();
  assert.equal(savedFacts.profile.name,profile.name);
  assert.equal(await page.locator('[data-fact-review=approved]').isDisabled(),true);
  await page.locator('#vault-fact-hash').fill(sha256);
  await page.locator('[data-fact-review=approved]').click();
  await page.locator('#vault-fact-log').filter({hasText:'approved'}).waitFor();
  assert.equal(reviewedFacts,true);
  await page.getByRole('button',{name:'Review privacy impact'}).click();
  await page.locator('#vault-privacy-detail').filter({hasText:'linkedQuotes'}).waitFor();
  await page.locator('#vault-privacy-panel summary').click();
  await page.getByRole('button',{name:'Load privacy requests'}).click();
  await page.locator('#vault-privacy-choice').selectOption(run);
  await page.getByRole('button',{name:'Verify erasure'}).click();
  await page.locator('#vault-privacy-detail').filter({hasText:'live_erasure_verified'}).waitFor();

  await page.locator('#vault-fact-panel summary').click();
  await page.locator('#vault-refresh').click();
  await page.locator('#vault-run option[value="'+run+'"]').waitFor({state:'attached'});
  await page.locator('#vault-run').selectOption(run);
  await page.locator('#vault-spec option[value="'+evidence+'"]').waitFor({state:'attached'});
  await page.locator('#vault-spec').selectOption(evidence);
  await page.locator('#vault-details').waitFor();
  assert.equal(await page.locator('[data-vault-action=approved]').isDisabled(),true);
  await page.locator('#vault-hash').fill(sha256);
  assert.equal(await page.locator('[data-vault-action=approved]').isEnabled(),true);
  await page.locator('#vault-artifact').selectOption(job);
  await page.locator('#vault-quality').click();
  await page.locator('#vault-quality-details').filter({hasText:'static-source'}).waitFor();
  await page.locator('#vault-language').selectOption('af');
  await page.locator('#vault-page').selectOption('faq');
  await page.locator('#vault-preview').click();
  const frame=page.frameLocator('#vault-frame');
  await frame.getByRole('heading',{name:'Vrae'}).waitFor();
  await frame.getByText('Waar?',{exact:true}).click();
  await frame.getByText('In die dorp.',{exact:true}).waitFor();
  const downloaded=page.waitForEvent('download');
  await page.getByRole('button',{name:'Download ZIP'}).click();
  assert.equal((await downloaded).suggestedFilename(),'website.zip');
  console.log('MOBILE BUSINESS FACT EDITOR, AFRIKAANS PREVIEW AND ZIP: PASS');
  assert.equal(await page.locator('#vault-frame').getAttribute('sandbox'),'');
  assert.equal(await page.evaluate(value=>Object.values(localStorage).includes(value),token),false);
  await page.locator('#workspace-logout').click();
  await page.locator('#website-vault').waitFor({state:'hidden'});
  await page.locator('#service-admin').waitFor({state:'hidden'});
  assert.equal(await page.locator('#vault-privacy-detail').textContent(),'');
  console.log('MOBILE SERVICE RENEWAL AND PRIVACY VERIFICATION: PASS');
  assert.equal(await page.locator('#vault-frame').getAttribute('srcdoc'),null);
  assert.equal(await page.locator('#vault-hash').inputValue(),'');
  console.log('MOBILE VAULT WORKFLOW, HASH CONFIRMATION AND SIGN-OUT: PASS');

  assert.deepEqual(errors,[]);

  console.log('DASHBOARD LOCK: PASS');
  console.log('BROWSER ERRORS: 0');
  console.log('INFINITY BROWSER SMOKE: PASS');

 }finally{

  await browser.close();

 }

}

verify().catch(error=>{
 console.error(error);
 process.exitCode=1;
});
