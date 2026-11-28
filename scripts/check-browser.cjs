const assert = require('node:assert/strict');
const { chromium } = require('playwright');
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
