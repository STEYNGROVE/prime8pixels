const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { chromium, devices } = require('playwright');

async function run() {
  const { createOwnerFixture, fixturePin } = await import('./owner-test-fixture.mjs');
  const fixture = await createOwnerFixture();
  const browser = process.env.OWNER_TEST_CDP
    ? await chromium.connectOverCDP(process.env.OWNER_TEST_CDP)
    : await chromium.launch();
  const config = await readFile(join(__dirname, '../cloudflare/_headers'), 'utf8');
  const csp = config.match(/^  Content-Security-Policy: (.+)$/m)[1];
  const route = async intercepted => {
    const request = intercepted.request();
    const { pathname } = new URL(request.url());
    if (pathname.startsWith('/api/')) {
      const headers = await request.allHeaders();
      headers['Cf-Access-Jwt-Assertion'] = fixture.assertion;
      const data = request.postData();
      const response = await fixture.dispatch(new Request(request.url(), {
        method: request.method(), headers, body: data ?? undefined,
      }));
      return intercepted.fulfill({
        status: response.status, headers: Object.fromEntries(response.headers), body: await response.text(),
      });
    }
    const page = pathname === '/command' ? 'command.html' : pathname.slice(1);
    if (!/^[a-z0-9-]+\.(?:html|js|mjs|css|ico|webp)$/.test(page)) return intercepted.fulfill({ status: 404 });
    try {
      const body = await readFile(join(__dirname, '../cloudflare-dist', page));
      const type = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css' }[page.split('.').pop()];
      return intercepted.fulfill({ contentType: type, headers: { 'Content-Security-Policy': csp }, body });
    } catch {
      return intercepted.fulfill({ status: 404 });
    }
  };
  const open = async storageState => {
    const context = await browser.newContext({ ...devices['Pixel 7'], storageState });
    await context.route(fixture.origin + '/**', route);
    const page = await context.newPage();
    await page.goto(fixture.origin + '/command');
    return { page, context };
  };

  try {
    let { page, context } = await open();
    const pin = fixturePin();
    const ownerRecord = () => page.locator('#workspace-list').getByText(/Owner record/);
    const status = () => page.locator('#owner-status');
    const enterPin = async value => {
      await page.locator('#owner-pin').fill(value);
      await page.locator('#owner-pin-form button').tap();
    };
    async function setPin(value, recovery) {
      if (recovery) await page.locator('#owner-recovery').fill(recovery);
      await page.locator('#owner-new-pin').fill(value);
      await page.locator('#owner-confirm-pin').fill(value);
      await page.locator('#owner-reset-form button').tap();
      await status().getByText(/PIN saved/).waitFor();
    }

    fixture.sql.prepare('UPDATE owner_auth SET enrollment_expires=? WHERE id=1').run(fixture.now() + 120);
    await page.reload();
    await page.locator('#owner-reset[open]').waitFor();
    assert.equal(await page.locator('#owner-new-pin').getAttribute('inputmode'), 'numeric');
    assert.equal(await page.locator('#owner-recovery').isVisible(), false);
    await setPin(pin);
    assert.equal(await page.locator('#owner-pin').getAttribute('inputmode'), 'numeric');

    const wrong = String((Number(pin) + 1) % 10000).padStart(4, '0');
    for (let attempt = 0; attempt < 4; attempt++) {
      await enterPin(wrong);
      await status().getByText('Incorrect PIN.').waitFor();
    }
    await enterPin(wrong);
    await status().getByText(/PIN locked/).waitFor();
    await enterPin(pin);
    await status().getByText(/PIN locked/).waitFor();
    fixture.sql.prepare('UPDATE owner_auth SET locked_until=? WHERE id=1').run(fixture.now() - 1);

    await enterPin(pin);
    await ownerRecord().waitFor();
    const cdp = await context.newCDPSession(page);
    await cdp.send('WebAuthn.enable');
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: {
      protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true,
      isUserVerified: true, automaticPresenceSimulation: true,
    } });
    await page.locator('#owner-add-passkey').tap();
    await status().getByText('Passkey added.').waitFor();

    await page.locator('#owner-logout').tap();
    await page.locator('#owner-pin').waitFor();
    assert.equal(await page.locator('#workspace-records').isVisible(), false);
    await page.locator('#owner-passkey').tap();
    await ownerRecord().waitFor();
    await page.reload();
    await ownerRecord().waitFor();
    const cookies = await context.cookies();
    const cookie = cookies.find(value => value.name === '__Host-prime8pixels-owner');
    assert.ok(cookie?.httpOnly && cookie.secure && cookie.sameSite === 'Strict' && cookie.expires > fixture.now() + 86400);
    assert.equal(await page.evaluate(() => document.cookie.includes('__Host-prime8pixels-owner')), false);

    const savedSession = await context.storageState();
    await context.close();
    ({ page, context } = await open(savedSession));
    await ownerRecord().waitFor();
    await page.locator('#owner-logout').tap();
    await page.locator('#owner-pin').waitFor();
    await page.locator('#owner-reset summary').tap();
    const nextPIN = String((Number(pin) + 2) % 10000).padStart(4, '0');
    await setPin(nextPIN, await fixture.issueRecovery());
    assert.equal(await page.locator('#owner-passkey').isVisible(), false);
    await enterPin(pin);
    await status().getByText('Incorrect PIN.').waitFor();
    await enterPin(nextPIN);
    await ownerRecord().waitFor();
    await context.close();
    console.log('Mobile Chromium passed PIN setup, five-attempt lockout, passkey registration and sign-in, persistent session, logout and PIN recovery');
  } finally {
    await browser.close();
    fixture.close();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
