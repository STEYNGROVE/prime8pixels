import assert from 'node:assert/strict';

import {
  onRequestGet,onRequestPost
} from '../functions/api/orchestration.js';

const url =
  'https://prime8pixels.pages.dev/api/orchestration';

const env = {
  ORCHESTRATION_ENABLED:'true',
  STUDIO_DB:{},
  QUOTA_SECRET:'test-only'
};

assert.equal(
  (await onRequestGet({
    request:new Request(url),
    env:{}
  })).status,503
);

assert.equal(
  (await onRequestGet({
    request:new Request(url),env
  })).status,401
);

assert.equal(
  (await onRequestPost({
    request:new Request(url,{
      method:'POST',
      headers:{
        Origin:'https://example.com'
      }
    }),env
  })).status,403
);

assert.equal(
  (await onRequestPost({
    request:new Request(url,{
      method:'POST',
      headers:{
        Origin:'https://prime8pixels.pages.dev',
        'Content-Type':'application/json'
      },
      body:JSON.stringify({
        action:'create'
      })
    }),env
  })).status,401
);

console.log('API FEATURE FLAG: PASS');
console.log('UNAUTHENTICATED GET BLOCKED: PASS');
console.log('CROSS-ORIGIN POST BLOCKED: PASS');
console.log('UNAUTHENTICATED POST BLOCKED: PASS');
console.log('ORCHESTRATION API SECURITY SMOKE: PASS');
