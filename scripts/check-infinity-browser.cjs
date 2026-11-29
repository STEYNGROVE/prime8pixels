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
       ?{run:{id:run},tasks:[],evidence:[]}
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
   if (query.get('view')==='runs') return route.fulfill({json:{runs:[
    {id:run,title:'Synthetic business',created_at:1}
   ]}});
   if (query.has('run')) return route.fulfill({json:{
    specifications:[{id:evidence,version:1,state:'review'}],
    artifacts:[{id:job,version:1,language:'en',bytes:60,specification_id:evidence,state:'private-draft'}]
   }});
   if (query.get('view')==='quality') return route.fulfill({json:{
    quality:{scope:'static-source',passed:true,checks:{onePrimaryHeading:true}}
   }});
   if (query.get('view')==='preview') return route.fulfill({
    contentType:'text/html',body:'<h1>Private preview</h1>'
   });
   return route.fulfill({json:{id:evidence,sha256,state:'review',plan:{},events:[]}});
  });
  await page.locator('#workspace-token').fill(token);
  await page.getByRole('button',{name:'Open workspace',exact:true}).click();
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
  await page.locator('#vault-preview').click();
  await page.frameLocator('#vault-frame').getByRole('heading',{name:'Private preview'}).waitFor();
  assert.equal(await page.locator('#vault-frame').getAttribute('sandbox'),'');
  assert.equal(await page.evaluate(value=>Object.values(localStorage).includes(value),token),false);
  await page.locator('#workspace-logout').click();
  await page.locator('#website-vault').waitFor({state:'hidden'});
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
