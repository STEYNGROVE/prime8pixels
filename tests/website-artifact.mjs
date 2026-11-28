import assert from 'node:assert/strict';
import {
  generateWebsiteArtifact
} from '../functions/lib/website-artifact.mjs';

const specification = {
  business: 'Synthetic Business',
  headline: 'Professional local services',
  summary: 'Synthetic certification content.',
  items: 'Service one\nService two',
  language: 'en',
  industry: 'services',
  accent: '#123456',
  email: 'fixture@example.com',
  phone: '+27820000000'
};

const artifact =
  await generateWebsiteArtifact(specification);

assert.equal(artifact.state, 'private-draft');
assert.equal(artifact.requiresReview, true);
assert.equal(artifact.publicationEnabled, false);
assert.equal(artifact.outboundEnabled, false);
assert.equal(artifact.financialTransactions, false);
assert.match(artifact.sha256, /^[a-f0-9]{64}$/);
assert.ok(artifact.html.includes('Synthetic Business'));
assert.ok(artifact.html.includes('Content-Security-Policy'));
assert.ok(!artifact.html.includes('fixture@example.com'));
assert.ok(!artifact.html.includes('wa.me'));

const repeated =
  await generateWebsiteArtifact(specification);

assert.equal(repeated.sha256, artifact.sha256);

const af = await generateWebsiteArtifact({
  ...specification,
  language: 'af'
});

assert.ok(af.html.includes('af-ZA'));
assert.ok(af.html.includes('Dienste'));

const injection = await generateWebsiteArtifact({
  ...specification,
  headline: '<script>alert(1)</script>',
  accent: 'invalid'
});

assert.ok(!injection.html.includes('<script>'));
assert.ok(injection.html.includes('&lt;script&gt;'));

const approved = await generateWebsiteArtifact({
  ...specification,
  contactApproved: true
});

assert.ok(approved.html.includes('fixture@example.com'));
assert.ok(approved.html.includes('wa.me/27820000000'));

await assert.rejects(
  generateWebsiteArtifact({}),
  /incomplete-specification/
);

await assert.rejects(
  generateWebsiteArtifact({
    ...specification,
    language: 'invalid'
  }),
  /invalid-language/
);

console.log('WEBSITE ARTIFACT GENERATION: PASS');
console.log('DETERMINISTIC SHA256: PASS');
console.log('BILINGUAL GENERATION: PASS');
console.log('HTML ESCAPING: PASS');
console.log('CONTACT APPROVAL CONTROL: PASS');
console.log('PUBLICATION DISABLED: PASS');
