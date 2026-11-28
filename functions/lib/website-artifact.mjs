import { renderWebsite } from '../../site/factory-model.mjs';

export const ARTIFACT_VERSION = '1.0.0';

const clean = (value, limit) =>
  typeof value === 'string'
    ? value.trim().slice(0, limit)
    : '';

export async function generateWebsiteArtifact(input) {
  if (!input || typeof input !== 'object') {
    throw new Error('invalid-specification');
  }

  const business = clean(input.business, 70);
  const headline = clean(input.headline, 100);
  const summary = clean(input.summary, 320);

  if (!business || !headline || !summary) {
    throw new Error('incomplete-specification');
  }

  if (!['en','af'].includes(input.language)) {
    throw new Error('invalid-language');
  }

  const contactApproved =
    input.contactApproved === true;

  const values = {
    business,
    headline,
    summary,
    items: clean(input.items, 1000),
    industry: clean(input.industry, 30),
    layout: clean(input.layout, 20),
    accent: clean(input.accent, 7),
    enquiry: clean(input.enquiry, 20),
    email: contactApproved
      ? clean(input.email, 120) : '',
    phone: contactApproved
      ? clean(input.phone, 18) : ''
  };

  const html = renderWebsite(values, {
    af: input.language === 'af',
    plain: false,
    preview: false
  });

  const bytes = new TextEncoder().encode(html);

  if (bytes.length > 65536) {
    throw new Error('artifact-size-exceeded');
  }

  const hash = await crypto.subtle.digest(
    'SHA-256', bytes
  );

  const sha256 = Array.from(
    new Uint8Array(hash),
    byte => byte.toString(16).padStart(2,'0')
  ).join('');

  return {
    version: ARTIFACT_VERSION,
    mediaType: 'text/html',
    language: input.language,
    filename: 'index.html',
    bytes: bytes.length,
    sha256,
    html,
    state: 'private-draft',
    requiresReview: true,
    publicationEnabled: false,
    outboundEnabled: false,
    financialTransactions: false
  };
}
