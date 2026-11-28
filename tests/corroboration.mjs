import assert from 'node:assert/strict';

import {
  normalizeCorroboration,
  evidenceWeight,
  summarizeCorroboration
} from '../functions/lib/corroboration.mjs';

const now = Date.now();

const fixture = {
  sourceUrl: 'https://example.com/business',
  sourceType: 'official-business',
  observation: 'Business identity requires operator review.',
  observedAt: new Date(now).toISOString()
};

const record = normalizeCorroboration(fixture, now);

assert.ok(record);
assert.equal(record.state, 'review');
assert.equal(record.independentVerification, false);
assert.equal(evidenceWeight(record), 0);

assert.equal(normalizeCorroboration({
  ...fixture,
  sourceUrl: 'file:///etc/passwd'
}, now), null);

assert.equal(normalizeCorroboration({
  ...fixture,
  observedAt: '2020-01-01'
}, now), null);

assert.equal(normalizeCorroboration({
  ...fixture,
  sourceType: 'invalid'
}, now), null);

const accepted = {
  ...record,
  state: 'accepted'
};

assert.equal(evidenceWeight(accepted), 40);

assert.equal(evidenceWeight({
  ...accepted,
  sourceType: 'derived-directory'
}), 0);

const summary = summarizeCorroboration([
  accepted,
  accepted,
  {
    ...accepted,
    sourceUrl: 'https://another.example/listing',
    sourceType: 'independent-directory'
  }
]);

assert.equal(summary.reviewedSourceHosts, 2);
assert.equal(summary.evidenceScore, 60);
assert.equal(summary.reviewRecommended, true);
assert.equal(summary.independentlyVerified, false);
assert.equal(summary.outboundEnabled, false);

console.log('CORROBORATION TESTS: PASS');
