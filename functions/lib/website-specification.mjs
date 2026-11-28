const clean = (value,limit) =>
 typeof value === 'string'
 ? value.trim().slice(0,limit)
 : '';

const industries = {
 accommodation:'hospitality',
 food:'hospitality',
 beauty:'wellness',
 retail:'retail'
};

export function normalizeSpecialistDraft(result) {
 if (typeof result === 'string') {
  try {
   result=JSON.parse(result);
  } catch {
   return null;
  }
 }

 if (
  !result ||
  result.type !== 'groq-draft' ||
  !result.draft
 ) return null;

 const draft=result.draft;

 const headline=clean(draft.headline,100);
 const content=clean(draft.draft,1800);

 if (!headline || !content) return null;

 const list=value=>Array.isArray(value)
  ? value.filter(x=>typeof x==='string')
    .map(x=>clean(x,220))
    .filter(Boolean).slice(0,6)
  : [];

 return {
  headline,
  content,
  recommendations:list(draft.recommendations),
  assumptions:list(draft.assumptions)
 };
}

export function buildWebsiteSpecification(
 business,results,language
) {
 if (!['en','af'].includes(language)) {
  throw Error('invalid-language');
 }

 const name=clean(business?.title,70);

 if (!name) throw Error('missing-business');

 if (!Array.isArray(results)) {
  throw Error('missing-specialist-results');
 }

 const accepted=new Map();

 for(const result of results) {
  if (
   result.state!=='accepted' ||
   typeof result.specialist!=='string'
  ) continue;

  if(accepted.has(result.specialist)) {
   throw Error('duplicate-specialist');
  }

  accepted.set(
   result.specialist,
   normalizeSpecialistDraft(result.result)
  );
 }

 if(accepted.size!==21) {
  throw Error('incomplete-specialist-results');
 }

 const copy=accepted.get('copywriting');

 if(!copy) {
  throw Error('missing-copywriting-draft');
 }

 const architecture=accepted.get(
  'website_architecture'
 );

 const brand=accepted.get(
  'brand_development'
 );

 const af=language==='af';

 const specification={
  business:name,
  headline:name,
  summary:af
   ? 'Voorgestelde webwerfkonsep. Inhoud moet nog bevestig word.'
   : 'Proposed website concept. Content requires confirmation.',
  items:'',
  language,
  industry:industries[business.category]
   || 'services',
  layout:'split',
  accent:'#123456',
  contactApproved:false
 };

 return {
  specification,
  proposedContent:{
   copywriting:copy,
   architecture:architecture || null,
   branding:brand || null
  },
  specialistCount:accepted.size,
  state:'review-required',
  requiresContentApproval:true,
  requiresFactVerification:true,
  publicationEnabled:false,
  outboundEnabled:false,
  financialTransactions:false
 };
}
