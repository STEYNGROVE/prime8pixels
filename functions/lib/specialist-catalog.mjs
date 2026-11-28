export const specialists = {
  business_discovery: ['radar','discovery','Check the bounded current directory snapshot.'],
  lead_verification: ['radar','verification','Check the evidence record and flag items requiring independent human confirmation.'],
  opportunity_scoring: ['radar','qualification','Return the stored reviewed score and stage from a tenant workflow.'],
  website_diagnostics: ['doctor','audit','Measure an approved prime8pixels or PIXELPUNK page.'],
  competitor_research: ['radar','groq','Compare only the operator supplied public observations and source. State unknowns and prohibit fabricated competitor claims.'],
  website_architecture: ['launchpad','groq','Draft a sitemap, page responsibilities and acceptance criteria for a small website.'],
  ui_ux_design: ['industry','groq','Propose two mobile and desktop design decisions and list accessibility assumptions.'],
  frontend_engineering: ['launchpad','groq','Outline a static implementation and browser acceptance tests. Output a review plan, without executable code.'],
  backend_engineering: ['automation','groq','Propose a minimal integration contract and privacy requirements. Do not execute code or provision any system.'],
  brand_development: ['social','groq','Propose a brand voice, colour direction and language guardrails.'],
  copywriting: ['social','groq','Draft concise web copy using only supplied facts. Identify unsupported claims.'],
  seo_optimization: ['doctor','groq','Draft metadata and a search checklist from supplied evidence. Do not claim measured rankings or search volume.'],
  accessibility: ['doctor','audit','Report measured accessibility indicators from an approved page.'],
  performance_optimization: ['doctor','audit','Report measured edge timing and document size from an approved page.'],
  security_review: ['doctor','audit','Report passive HTTP security header presence. Do not probe vulnerabilities.'],
  marketing_content: ['social','groq','Draft a neutral content plan or captions from public context. Do not send or publish.'],
  sales_proposals: ['quote','groq','Draft scope and assumptions. Pricing comes exclusively from the existing quote calculation.'],
  customer_support: ['portal','groq','Draft troubleshooting steps and handoff questions using only public context. No messages are sent.'],
  project_management: ['launchpad','groq','Draft deliverables, sequencing and review gates; no dates or commitments unless supplied.'],
  quality_assurance: ['launchpad','audit','Record measured status, metadata and link results from an approved page.'],
  growth_strategy: ['growth','groq','Propose verifiable growth experiments and assumptions. Never invent results or calculate quoted fees.'],
};

const publicPaths = new Set(['/','/af/','/studio','/af/studio','/factory','/af/factory',
  '/modules','/af/modules','/regions','/af/regions']);
export const robotOwnUrl = url => Boolean(url && (
  (url.hostname==='prime8pixels.pages.dev' && publicPaths.has(url.pathname)) ||
  (url.hostname==='pixelpunk.pages.dev' && url.pathname==='/')
));

export function certificationActive(env,tenant,now) {
  return typeof tenant==='string' && tenant.startsWith('qa-certification-') && tenant===env.SPECIALIST_CERT_TENANT &&
    Number.isSafeInteger(Number(env.SPECIALIST_CERT_UNTIL)) && Number(env.SPECIALIST_CERT_UNTIL)>now;
}
