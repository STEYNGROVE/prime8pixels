import assert from 'node:assert/strict';

import {
  validSource,
  normalizeEvidence,
  researchRoute,
  prepareResearchQueue
} from '../functions/lib/research-evidence.mjs';

const now = Date.now();

const fixture = {
  id: '12345678-1234-1234-1234-123456789012',
  business: 'Example Guesthouse',
  town: 'Bethlehem',
  category: 'accommodation',
  source: 'https://www.openstreetmap.org/node/12345',
  checked_at: new Date(now).toISOString(),
  source_status: 'available',
  name_matches: true
};

assert.equal(validSource(fixture.source), true);

assert.equal(
  validSource('https://localhost/node/123'),
  false
);

assert.equal(
  validSource('https://www.openstreetmap.org.evil.test/node/123'),
  false
);

const record = normalizeEvidence(fixture, now);

assert.equal(record.nameMatched, true);
assert.equal(record.independentVerification, false);
assert.equal(record.websiteStatus, 'unknown');
assert.equal(record.operatingStatus, 'unknown');

assert.equal(
  researchRoute(record),
  'independent-website-discovery'
);

const website = normalizeEvidence({
  ...fixture,
  website: 'https://example.com'
}, now);

assert.equal(
  researchRoute(website),
  'confirm-website-ownership'
);

assert.equal(normalizeEvidence({
  ...fixture,
  checked_at: '2020-01-01T00:00:00Z'
}, now), null);

assert.equal(normalizeEvidence({
  ...fixture,
  checked_at: new Date(now + 60000).toISOString()
}, now), null);

assert.equal(
  prepareResearchQueue([fixture, fixture], now).length,
  1
);

const queue = prepareResearchQueue([fixture], now);

assert.equal(queue[0].outboundEnabled, false);
assert.equal(queue[0].commercialApproval, false);

assert.equal(researchRoute({
  ...record,
  inactiveIndicator: true
}), 'manual-review');

console.log('RESEARCH EVIDENCE TESTS: PASS');
