const assert = require('node:assert/strict');
const { chromium, devices } = require('playwright');
const { text } = require('node:stream/consumers');

const base = process.env.SITE_URL || 'http://127.0.0.1:8080/';
const prices = [[2500, 250], [4500, 450], [7500, 750]];
const extras = [['shop', 3500], ['copy', 1200], ['brand', 1800]];
const rand = amount => 'R' + amount.toLocaleString('en-US');

async function verify() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ acceptDownloads: true });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base);

    const demo = new URL(await page.locator('.hero a').last().getAttribute('href'));
    assert.equal(demo.pathname, '/27822835465');
    assert.match(demo.searchParams.get('text'), /free website demo/);

    for (const [plan, [setup, monthly]] of prices.entries()) {
      for (let mask = 0; mask < 8; mask++) {
        await page.locator('#package').selectOption(String(plan));
        let total = setup;
        for (const [index, [id, price]] of extras.entries()) {
          const checked = Boolean(mask & (1 << index));
          await page.locator('#' + id).setChecked(checked);
          if (checked) total += price;
        }
        assert.equal(await page.locator('#setup').textContent(), rand(total));
        assert.equal(await page.locator('#monthly').textContent(), rand(monthly));
        const quote = new URL(await page.locator('#whatsapp-quote').getAttribute('href'));
        assert.equal(quote.origin, 'https://wa.me');
        assert.equal(quote.pathname, '/27822835465');
        const draft = quote.searchParams.get('text').split('\n');
        assert.equal(draft[0], 'Hi prime8pixels! I’d like a written quote for this project.');
        assert.equal(draft[2], 'Package: ' + ['Starter', 'Business', 'Infinity'][plan]);
        assert.equal(draft[4], 'Estimated once-off setup: ' + rand(total));
        assert.equal(draft[5], 'Estimated monthly: ' + rand(monthly));
        const email = new URL(await page.locator('#email-quote').getAttribute('href'));
        assert.equal(email.protocol, 'mailto:');
        assert.equal(email.pathname, 'prim8pixels777@gmail.com');
        assert.equal(email.searchParams.get('subject'), 'Written quote request');
        assert.equal(email.searchParams.get('body'), draft.join('\r\n'));
      }
    }
    console.log('24 calculator and WhatsApp quote combinations passed');

    await page.locator('[data-package="1"]').click();
    assert.equal(await page.locator('#package').inputValue(), '1');
    await page.locator('[name="name"]').fill('Example Customer');
    await page.locator('[name="email"]').fill('example@example.com');
    await page.locator('[name="business"]').fill('Example Business');
    await page.locator('[name="details"]').fill('A booking site for our studio.');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#lead button').click(),
    ]);
    assert.equal(download.suggestedFilename(), 'prime8pixels-project-brief.txt');
    const brief = await text(await download.createReadStream());
    assert.match(brief, /prime8pixels project brief/);
    assert.match(brief, /Package: Business/);
    assert.match(brief, /Estimated once-off setup: R11,000/);
    assert.match(brief, /example@example\.com/);
    assert.match(brief, /A booking site for our studio\./);
    console.log('Free demo draft, pricing CTA and project brief download passed');

    for (const width of [320, 390, 768, 820, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => document.fonts.ready);
      assert.equal(await page.locator('.mobile-actions').isVisible(), width <= 800);
      assert.equal(await page.locator('header nav').isVisible(), true);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width,
        'Page overflow at width ' + width);
      assert.ok(await page.locator('.mascot').evaluate(img => img.complete && img.naturalWidth > 0));
    }
    const studioPath = process.env.SITE_URL ? 'studio' : 'studio.html';
    await page.goto(new URL(studioPath, base).href);
    assert.equal(await page.locator('#prime').isVisible(), false);
    assert.equal(await page.locator('#portal').isVisible(), false);
    assert.equal(await page.locator('#updates').isVisible(), false);
    await page.locator('#industry').selectOption('salon');
    await page.locator('#preview-cta').click();
    await page.locator('#demo-steps button').first().click();
    assert.match(await page.locator('#preview-status').textContent(), /Morning appointment/);
    await page.locator('#industry').selectOption('retail');
    await page.locator('#preview-cta').click();
    assert.match(await page.locator('#preview-status').textContent(), /quantity: 1/);
    await page.locator('#demo-steps button').click();
    assert.match(await page.locator('#preview-status').textContent(), /quantity: 0/);
    await page.locator('#concept-title').fill('<b>New concept</b>');
    assert.equal(await page.locator('#preview-title').textContent(), '<b>New concept</b>');
    assert.equal(await page.locator('#preview-title b').count(), 0);
    await page.locator('#palette').selectOption('ocean');
    assert.equal(await page.locator('.preview').getAttribute('data-palette'), 'ocean');
    const [conceptFile] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#concept-download').click(),
    ]);
    assert.match(await text(await conceptFile.createReadStream()), /New concept/);
    await page.locator('#language').click();
    assert.equal(await page.locator('html').getAttribute('lang'), 'af-ZA');
    assert.equal(await page.locator('#preview-title').textContent(), '<b>New concept</b>');
    await page.locator('#language').click();
    for (const [id, value] of Object.entries({ visitors: 1000, conversion: 2, sale: 120, cost: 200 })) {
      await page.locator('#' + id).fill(String(value));
    }
    assert.match(await page.locator('#growth-output').textContent(), /Expected sales: 20/);
    assert.match(await page.locator('#growth-output').textContent(), /Revenue less stated costs: R2\s?200/);
    const resourceRequests = [];
    page.on('request', request => {
      if (request.url().includes('diagnostics.invalid')) resourceRequests.push(request.url());
    });
    await page.locator('#source').fill('<title>Example</title><h1>Hello</h1><img src="https://diagnostics.invalid/image"><iframe src="https://diagnostics.invalid/frame"></iframe>');
    await page.locator('#diagnostics button').click();
    assert.match(await page.locator('#findings').textContent(), /Images missing an alt attribute: 1/);
    await page.locator('#automation-run').click();
    assert.match(await page.locator('#workflow').textContent(), /Skip marketing/);
    await page.locator('#consent').check();
    await page.locator('#automation-run').click();
    assert.match(await page.locator('#workflow').textContent(), /allow marketing/);
    assert.deepEqual(resourceRequests, []);
    for (const width of [320, 390, 768, 820, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => document.fonts.ready);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, 'Studio overflow at ' + width);
      assert.ok(await page.locator('.mascot').evaluate(img => img.complete && img.naturalWidth > 0));
    }
    await page.reload();
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Skip to content');
    await page.locator('#concept-title').fill('Concept carried into quote');
    await page.locator('#concept-quote').click();
    await page.waitForURL(url => url.pathname === '/' && url.hash === '#quote');
    assert.match(await page.locator('#lead textarea').inputValue(), /Concept carried into quote/);
    console.log('Studio concepts, text injection, download, palette, language, growth, inert diagnostics, automation, keyboard and quote handoff passed');
    await page.locator('#conversion-consent').check();
    const [proposal] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#proposal').click(),
    ]);
    const proposalText = await text(await proposal.createReadStream());
    assert.match(proposalText, /preliminary website proposal/);
    assert.match(proposalText, /Concept carried into quote/);
    assert.match(await page.evaluate(() => localStorage.getItem('prime8pixels-conversion-counts')), /"proposal":1/);
    await page.locator('#conversion-consent').uncheck();
    assert.equal(await page.evaluate(() => localStorage.getItem('prime8pixels-conversion-counts')), null);
    await page.locator('[data-language=af]').click();
    await page.waitForURL(url => url.pathname === '/af/');
    assert.equal(await page.locator('html').getAttribute('lang'), 'af-ZA');
    assert.equal(await page.locator('[hreflang=en-ZA]').getAttribute('href'), 'https://prime8pixels.pages.dev/');
    for (const [plan, [setup, monthly]] of prices.entries()) {
      for (let mask = 0; mask < 8; mask++) {
        await page.locator('#package').selectOption(String(plan));
        let total = setup;
        for (const [index, [id, price]] of extras.entries()) {
          const checked = Boolean(mask & (1 << index));
          await page.locator('#' + id).setChecked(checked);
          if (checked) total += price;
        }
        const href = await page.locator('#whatsapp-quote').getAttribute('href');
        const draft = new URL(href).searchParams.get('text');
        assert.ok(draft.includes('Pakket: '));
        assert.ok(draft.includes('Geskatte eenmalige opstelling: ' + rand(total)));
        assert.ok(draft.includes('Geskat per maand: ' + rand(monthly)));
        const email = new URL(await page.locator('#email-quote').getAttribute('href'));
        assert.equal(email.searchParams.get('subject'), 'Versoek om skriftelike kwotasie');
        assert.equal(email.searchParams.get('body'), draft.replaceAll('\n', '\r\n'));
      }
    }
    for (const width of [320, 390, 768, 820, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => document.fonts.ready);
      const widthCheck = await page.evaluate(() => {
        const view = document.documentElement.clientWidth;
        const issues = [...document.querySelectorAll('main *, header *, footer *')]
          .filter(node => node.getBoundingClientRect().right > view + 3).slice(0, 10)
          .map(node => node.tagName + '.' + (node.id || node.className));
        return [document.documentElement.scrollWidth, issues];
      });
      assert.equal(widthCheck[0], width, 'Afrikaans landing page overflow at ' + width + ': ' + widthCheck[1]);
    }
    const afStudio = new URL('af/' + studioPath, base).href;
    await page.goto(afStudio);
    await page.locator('#research-name').fill('Fixture business');
    await page.locator('#research-source').fill('https://www.openstreetmap.org/node/1');
    await page.locator('#research-evidence').fill('Fixture observation');
    await page.locator('#research-opportunity').fill('Fixture improvement');
    await page.locator('#research-kind').selectOption('catalogue');
    await page.locator('#research-reviewed').check();
    await page.locator('#qualify button[type=submit]').click();
    assert.match(await page.locator('#outreach').inputValue(), /Slegs vir hersiening en goedkeuring/);
    assert.equal(await page.locator('#concept-name').inputValue(), 'Fixture business');
    assert.equal(await page.locator('#concept-copy').inputValue(), 'Fixture improvement');
    assert.match(await page.locator('#improvement-report').textContent(), /Aanbevole pakket: Business/);
    const [report] = await Promise.all([page.waitForEvent('download'), page.locator('#download-report').click()]);
    assert.match(await text(await report.createReadStream()), /Verifikasiedatum:/);
    await page.locator('#report-quote').click();
    await page.waitForURL(url => url.pathname === '/af/' && url.hash === '#quote');
    assert.equal(await page.locator('#package').inputValue(), '1');
    assert.equal(await page.locator('#shop').isChecked(), true);
    assert.equal(await page.locator('#setup').textContent(), 'R8,000');
    console.log('24 Afrikaans quotes, multilingual SEO, local consent, proposals and reviewed outreach passed');

    const voice = await browser.newPage();
    await voice.addInitScript(() => {
      window.SpeechRecognition = class {
        start() {
          if (this.continuous || this.interimResults || this.lang !== 'af-ZA') throw Error('Invalid recognition options');
          this.onresult({ results: [[{ transcript: 'Voorbeeld uit mikrofoon' }]] });
          setTimeout(() => this.onend(), 0);
        }
        stop() { this.onend(); }
        abort() { this.onend(); }
      };
    });
    voice.on('dialog', dialog => dialog.accept());
    await voice.goto(afStudio);
    await voice.locator('#concept-mic').click();
    assert.equal(await voice.locator('#concept-title').inputValue(), 'Voorbeeld uit mikrofoon');
    console.log('Permission-confirmed single-session browser speech fixture passed');
    const factory = new URL('/factory', base).href;
    await page.goto(factory);
    await page.locator('[name=business]').fill('Sample Company');
    await page.locator('[name=headline]').fill('<script>sample</script>');
    await page.locator('[name=summary]').fill('A verified sample description.');
    await page.locator('[name=email]').fill('prim8pixels777@gmail.com');
    await page.locator('#factory-form [type=submit]').click();
    const preview = page.frameLocator('#factory-preview');
    await preview.getByRole('heading', { name: '<script>sample</script>' }).waitFor();
    await page.waitForFunction(() => document.querySelector('#factory-preview').contentDocument.adoptedStyleSheets.length > 0);
    await page.locator('#preview-mobile').click();
    assert.equal(await page.locator('#preview-mobile').getAttribute('aria-pressed'), 'true');
    await page.locator('#factory-save').click();
    await page.locator('[name=headline]').fill('New revision');
    await page.locator('#factory-form [type=submit]').click();
    await page.locator('#factory-restore').click();
    assert.equal(await page.locator('[name=headline]').inputValue(), '<script>sample</script>');
    const [website] = await Promise.all([page.waitForEvent('download'), page.locator('#factory-source').click()]);
    assert.match(await text(await website.createReadStream()), /mailto:prim8pixels777@gmail.com/);
    await page.locator('#marketing-build').click();
    assert.match(await page.locator('#marketing-copy').inputValue(), /Sample Company/);
    await page.locator('[data-data-mode]').click();
    assert.equal(await page.locator('html').getAttribute('class'), 'low-data');
    await page.evaluate(async () => {
      await Promise.race([navigator.serviceWorker.ready, new Promise((_, reject) => setTimeout(() => reject(Error('Offline cache did not install')), 10000))]);
    });
    await page.context().setOffline(true);
    await page.goto(new URL('/af/factory', base).href);
    assert.equal(await page.locator('html').getAttribute('lang'), 'af-ZA');
    await page.locator('[name=business]').fill('Plaaslike konsep');
    await page.locator('#factory-form [type=submit]').click();
    assert.equal(await page.frameLocator('#factory-preview').locator('h1').textContent(), 'Plaaslike konsep');
    await page.context().setOffline(false);
    await page.goto(new URL('/', base).href);
    assert.ok(await page.locator('a[href="mailto:prim8pixels777@gmail.com"]').count() >= 2);
    const [downloadedQuote] = await Promise.all([page.waitForEvent('download'),page.locator('#quote-download').click()]);
    assert.match(await text(await downloadedQuote.createReadStream()), /prim8pixels777@gmail.com/);
    console.log('Factory preview and source export, versions, offline Afrikaans, marketing and official email links passed');
    const handoffPage = await browser.newPage();
    await handoffPage.route('**/api/prime', route => route.fulfill({json: route.request().method()==='GET' ?
      {enabled:true} : {draft:{headline:'PRIME integration fixture',draft:'A local fixture draft from public details.',recommendations:[],assumptions:[]}}}));
    await handoffPage.goto(new URL('/factory',base).href);
    await handoffPage.locator('[name=business]').fill('Integration workshop');
    await handoffPage.locator('[name=summary]').fill('Public description for the integration test.');
    await handoffPage.locator('#factory-ai-consent').check();
    await handoffPage.locator('#factory-ai-draft').click();
    await handoffPage.frameLocator('#factory-preview').getByRole('heading',{name:'PRIME integration fixture'}).waitFor();
    await handoffPage.locator('#factory-quote').click();
    await handoffPage.waitForURL(url=>url.pathname==='/' && url.hash==='#quote');
    await handoffPage.locator('#package').selectOption('2');
    await handoffPage.locator('#copy').check();
    await handoffPage.route('**/api/workspace',route=>route.fulfill({json:{
      role:'operator',records:[],events:[],totals:{},prospects:0,projects:0,conversion:[],workflow:[],providers:[],snapshots:[],usage:[],
    }}));
    await handoffPage.route('**/api/delivery',route=>route.fulfill({json:{
      role:'operator',workflows:[{id:'fixture',title:'Integration workshop',stage:'designed',version:4,score:75,quote:null}],events:[],
    }}));
    await handoffPage.locator('#delivery-handoff').click();
    await handoffPage.locator('#workspace-token').fill('a'.repeat(64));
    await handoffPage.locator('#workspace-auth button[type=submit]').click();
    await handoffPage.locator('#delivery-pricing').waitFor();
    assert.equal(await handoffPage.locator('#delivery-pricing select').inputValue(),'2');
    assert.equal(await handoffPage.locator('#delivery-pricing [value=copy]').isChecked(),true);
    assert.equal(await handoffPage.locator('#delivery-create [name=title]').inputValue(),'Integration workshop');
    console.log('Factory to quotation to protected workspace handoff passed');
    const android = await browser.newContext(devices['Pixel 7']);
    const phonePage = await android.newPage();
    await phonePage.goto(new URL('/af/',base).href);
    assert.match(await phonePage.evaluate(() => navigator.userAgent), /Android/);
    assert.equal(await phonePage.evaluate(() => navigator.maxTouchPoints > 0), true);
    await phonePage.locator('header a[href="/af/factory"]').tap();
    await phonePage.locator('[name=business]').fill('Android-konsep');
    await phonePage.locator('#factory-form [type=submit]').tap();
    await phonePage.frameLocator('#factory-preview').getByRole('heading',{name:'Android-konsep'}).waitFor();
    await phonePage.locator('#preview-mobile').tap();
    assert.equal(await phonePage.locator('#preview-mobile').getAttribute('aria-pressed'),'true');
    await phonePage.locator('#factory-quote').tap();
    await phonePage.waitForURL(url=>url.pathname==='/af/' && url.hash==='#quote');
    assert.equal(await phonePage.evaluate(()=>document.documentElement.scrollWidth===document.documentElement.clientWidth),true);
    await android.close();
    console.log('Android Pixel 7 Chromium emulation: Afrikaans touch navigation, Factory and quote passed');
    const toolsPage=await browser.newPage();
    for (const prefix of ['', '/af']) {
      await toolsPage.goto(new URL(prefix+'/modules',base).href);
      assert.equal(await toolsPage.locator('.module-grid section').count(),9);
      const entries=await toolsPage.locator('.module-grid h2 a').evaluateAll(links=>links.map(link=>link.href));
      for (const entry of entries) {
        const path=new URL(entry);
        assert.ok(path.pathname.startsWith(prefix+'/'));
        const response=await toolsPage.goto(entry);
        if (response) assert.equal(response.status(),200);
        assert.equal(toolsPage.url(),entry);
        assert.equal(await toolsPage.locator(path.hash).count(),1);
      }
    }
    await toolsPage.goto(new URL('/studio#concept',base).href);
    await toolsPage.locator('#industry').selectOption('salon');
    await toolsPage.locator('#concept-name').fill('Module test salon');
    await toolsPage.locator('#concept-factory').click();
    await toolsPage.waitForURL(url=>url.pathname==='/factory');
    assert.equal(await toolsPage.locator('[name=business]').inputValue(),'Module test salon');
    assert.equal(await toolsPage.locator('[name=industry]').inputValue(),'wellness');
    for (const format of ['facebook','instagram','short','poster','launch','seo','calendar','description']) {
      await toolsPage.locator('#marketing-format').selectOption(format);
      await toolsPage.locator('#marketing-build').click();
      assert.ok((await toolsPage.locator('#marketing-copy').inputValue()).length>5);
    }
    const [post]=await Promise.all([toolsPage.waitForEvent('download'),toolsPage.locator('#marketing-export').click()]);
    assert.match(await text(await post.createReadStream()),/Module test salon/);
    await toolsPage.goto(new URL('/studio#growth',base).href);
    assert.equal(await toolsPage.locator('#growth-export').isDisabled(),true);
    for (const [id,input] of Object.entries({visitors:'100',conversion:'2',sale:'500',cost:'100'})) await toolsPage.locator('#'+id).fill(input);
    const [scenario]=await Promise.all([toolsPage.waitForEvent('download'),toolsPage.locator('#growth-export').click()]);
    assert.match(await text(await scenario.createReadStream()),/Scenario only/);
    await toolsPage.locator('#automation-run').click();
    const [plan]=await Promise.all([toolsPage.waitForEvent('download'),toolsPage.locator('#automation-export').click()]);
    assert.match(await text(await plan.createReadStream()),/Simulation review plan/);
    console.log('Nine bilingual module destinations, industry transfer, all social formats and bounded exports passed');
    const queuePage=await browser.newPage();
    let jobs=[];
    await queuePage.route('**/api/workspace',route=>route.fulfill({json:{
      role:'operator',records:[],events:[],totals:{},prospects:0,projects:0,conversion:[],workflow:[],providers:[],snapshots:[],usage:[],
    }}));
    await queuePage.route('**/api/delivery',route=>route.fulfill({json:{role:'operator',workflows:[],events:[]}}));
    await queuePage.route('**/api/specialists',route=>{
      if (route.request().method()==='GET') return route.fulfill({json:{
        specialists:{brand_development:{module:'social',mode:'groq'}},jobs,events:[],
      }});
      const data=route.request().postDataJSON();
      if (data.action==='queue') {
        assert.equal(data.publicConsent,true);
        jobs=[{id:'fixture-'+jobs.length,specialist:'brand_development',state:'queued'},...jobs];
        return route.fulfill({json:{id:jobs[0].id,state:'queued'},status:201});
      }
      const job=data.action==='run'?jobs.find(row=>row.state==='queued'):jobs.find(row=>row.id===data.id);
      job.state={run:'review',accept:'accepted',cancel:'cancelled'}[data.action];
      if (data.action==='run') job.result=JSON.stringify({type:'groq-draft',draft:{headline:'UI contract fixture'}});
      return route.fulfill({json:{id:job.id,state:job.state}});
    });
    await queuePage.goto(new URL('/command?module=social#specialists',base).href);
    await queuePage.locator('#workspace-token').fill('a'.repeat(64));
    await queuePage.locator('#workspace-auth button[type=submit]').click();
    await queuePage.locator('#specialists').waitFor();
    const queueDraft=async ()=>{
      await queuePage.locator('#specialist-form [name=notes]').fill('Public browser fixture for a workshop');
      await queuePage.locator('#specialist-form [name=consent]').check();
      await queuePage.locator('#specialist-form button[type=submit]').click();
    };
    await queueDraft();
    await queuePage.locator('#specialist-cancel').waitFor();
    await queuePage.locator('#specialist-run').click();
    await queuePage.locator('#specialist-accept').waitFor();
    await queuePage.locator('#specialist-accept').click();
    await queuePage.waitForFunction(()=>document.querySelector('#specialist-status').textContent==='Accepted');
    await queuePage.locator('#specialist-refresh').click();
    await queueDraft();
    await queuePage.locator('#specialist-cancel').click();
    await queuePage.waitForFunction(()=>document.querySelector('#specialist-status').textContent==='Cancelled');
    console.log('Specialist Command Centre queue, run, refresh, review and cancel controls passed');
    const demoPage=await browser.newPage();
    for (const prefix of ['', '/af']) {
      await demoPage.goto(new URL(prefix+'/demos',base).href);
      const links=await demoPage.locator('#industry-demos a').evaluateAll(nodes=>nodes.map(node=>[node.href,node.textContent]));
      assert.equal(links.length,20);
      assert.equal(new Set(links.map(([link])=>link)).size,20);
      for (const [link,label] of links) {
        await demoPage.goto(link);
        await demoPage.frameLocator('#factory-preview').getByRole('heading',{name:label,exact:true}).waitFor();
        assert.equal((await demoPage.locator('[name=items]').inputValue()).split('\n').length,3);
        assert.equal(await demoPage.locator('#factory-source').isEnabled(),true);
      }
    }
    console.log('Twenty editable industry demonstrations in both languages passed');
    assert.deepEqual(errors, []);
    console.log('Browser layout and mascot checks passed at six viewport widths');
  } finally {
    await browser.close();
  }
}

verify().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
