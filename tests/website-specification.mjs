import assert from 'node:assert/strict';

import {
 buildWebsiteSpecification,
 normalizeSpecialistDraft
} from '../functions/lib/website-specification.mjs';

import {
 specialists
} from '../functions/lib/specialist-catalog.mjs';

const draft={
 type:'groq-draft',
 draft:{
  headline:'Proposed premium services',
  draft:'Synthetic proposed marketing content.',
  recommendations:['Proposed service section'],
  assumptions:['Service availability unverified']
 }
};

const results=Object.keys(specialists).map(
 specialist=>({
  specialist,
  state:'accepted',
  result:JSON.stringify(draft)
 })
);

assert.equal(results.length,21);

const business={
 title:'Synthetic Guesthouse',
 category:'accommodation'
};

const plan=buildWebsiteSpecification(
 business,results,'en'
);

assert.equal(plan.specialistCount,21);
assert.equal(plan.specification.business,business.title);
assert.equal(plan.specification.industry,'hospitality');
assert.equal(plan.specification.contactApproved,false);
assert.equal(plan.requiresContentApproval,true);
assert.equal(plan.requiresFactVerification,true);
assert.equal(plan.publicationEnabled,false);

assert.equal(
 plan.proposedContent.copywriting.headline,
 draft.draft.headline
);

assert.ok(
 !plan.specification.summary.includes(
  draft.draft.draft
 )
);

console.log('SPECIALIST CONTENT EXTRACTION: PASS');
console.log('UNVERIFIED CONTENT ISOLATION: PASS');

const af=buildWebsiteSpecification(
 business,results,'af'
);

assert.equal(af.specification.language,'af');
assert.match(af.specification.summary,/Voorgestelde/);

console.log('BILINGUAL SPECIFICATION: PASS');

assert.throws(
 ()=>buildWebsiteSpecification(
  business,results.slice(0,20),'en'
 ),
 /incomplete-specialist-results/
);

assert.throws(
 ()=>buildWebsiteSpecification(
  business,[...results,results[0]],'en'
 ),
 /duplicate-specialist/
);

assert.throws(
 ()=>buildWebsiteSpecification(
  business,results.map(x=>
   x.specialist==='copywriting'
    ? {...x,result:'invalid JSON'}
    : x
  ),'en'
 ),
 /missing-copywriting-draft/
);

assert.equal(
 normalizeSpecialistDraft('invalid JSON'),
 null
);

console.log('INCOMPLETE WORKFORCE DENIED: PASS');
console.log('DUPLICATE SPECIALIST DENIED: PASS');
console.log('INVALID AI CONTENT DENIED: PASS');
console.log('WEBSITE SPECIFICATION ENGINE: PASS');
