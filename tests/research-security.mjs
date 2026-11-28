import assert from 'node:assert/strict';

import * as research
  from '../functions/api/research.js';

import * as corroboration
  from '../functions/api/corroboration.js';

for (const api of [research,corroboration]) {
  const env = {
    RESEARCH_ENABLED:'true',
    STUDIO_DB:{},
    QUOTA_SECRET:'test-only'
  };

  const url =
    'https://prime8pixels.pages.dev/api/research';

  let response = await api.onRequestGet({
    request:new Request(url),
    env:{}
  });

  assert.equal(response.status,503);

  response = await api.onRequestGet({
    request:new Request(url),
    env
  });

  assert.equal(response.status,401);

  response = await api.onRequestPost({
    request:new Request(url,{
      method:'POST',
      headers:{Origin:'https://invalid.example'},
      body:'{}'
    }),
    env
  });

  assert.equal(response.status,403);

  response = await api.onRequestPost({
    request:new Request(url,{
      method:'POST',
      headers:{
        Origin:'https://prime8pixels.pages.dev',
        'Content-Type':'application/json'
      },
      body:JSON.stringify({
        action:'import',
        records:[{}]
      })
    }),
    env
  });

  assert.equal(response.status,401);
}

console.log('RESEARCH SECURITY SMOKE TESTS: PASS');
