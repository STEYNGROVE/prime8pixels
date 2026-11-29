// These checks describe the rendered source. Browser behavior requires a separate test.
export function assessWebsiteArtifact({html,language,bytes}) {
 const checks = {
  documentType: /^<!doctype html>/i.test(html),
  documentLanguage: html.includes(`<html lang="${language === 'af' ? 'af-ZA' : 'en-ZA'}">`),
  viewport: html.includes('<meta name="viewport"'),
  title: /<title>[^<]+<\/title>/i.test(html),
  description: /<meta name="description" content="[^"]+"/i.test(html),
  onePrimaryHeading: [...html.matchAll(/<h1(?:\s|>)/gi)].length === 1,
  landmarks: ['header','main','footer'].every(tag => html.includes(`<${tag}>`)),
  scriptFree: !/<(?:script|iframe|object|embed)\b|\son\w+\s*=/i.test(html),
  passiveContent: !/<form\b|\b(?:href|src)\s*=\s*["'](?:https?:|\/\/|mailto:|tel:)/i.test(html),
  payloadBudget: Number.isInteger(bytes) && bytes > 0 && bytes <= 65536
 };
 return {
  scope:'static-source',
  passed:Object.values(checks).every(Boolean),
  checks,
  bytes
 };
}
