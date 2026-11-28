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
