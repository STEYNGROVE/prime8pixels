import assert from 'node:assert/strict';

import {
  validateHandoff,
  handoffTask
} from '../functions/lib/orchestration-handoff.mjs';

assert.ok(validateHandoff(
  'business_discovery',{
    notes:'accommodation'
  }
));

assert.equal(validateHandoff(
  'business_discovery',{
    notes:'invalid-category'
  }
),null);

assert.equal(validateHandoff(
  'unknown-specialist',{}
),null);

assert.ok(validateHandoff(
  'website_diagnostics',{
    source:'https://prime8pixels.pages.dev/'
  }
));

assert.equal(validateHandoff(
  'website_diagnostics',{
    source:'https://example.com/'
  }
),null);

assert.equal(validateHandoff(
  'website_diagnostics',{
    source:'file:///etc/passwd'
  }
),null);

assert.equal(validateHandoff(
  'copywriting',{
    notes:'Draft public website content'
  }
),null);

assert.ok(validateHandoff(
  'copywriting',{
    notes:'Draft public website content',
    publicConsent:true
  }
));

assert.equal(validateHandoff(
  'copywriting',{
    notes:'Contact private@example.com',
    publicConsent:true
  }
),null);

assert.equal(validateHandoff(
  'copywriting',{
    notes:'api_key: example-secret',
    publicConsent:true
  }
),null);

assert.equal(validateHandoff(
  'competitor_research',{
    notes:'Compare supplied public evidence',
    publicConsent:true
  }
),null);

assert.equal(
  (await handoffTask(
    {},'tenant1','run1','task1',
    'token',{},1
  )).state,
  'disabled'
);

console.log('SPECIALIST VALIDATION: PASS');
console.log('DISCOVERY CATEGORY GUARD: PASS');
console.log('OWNED WEBSITE AUDIT GUARD: PASS');
console.log('PUBLIC CONSENT GUARD: PASS');
console.log('SENSITIVE INPUT GUARD: PASS');
console.log('COMPETITOR SOURCE GUARD: PASS');
console.log('DISABLED EXECUTION GUARD: PASS');
console.log('HANDOFF UNIT TESTS: PASS');
