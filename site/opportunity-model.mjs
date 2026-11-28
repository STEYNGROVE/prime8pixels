export const kinds = [
  'website-unknown', 'outdated', 'mobile', 'booking', 'catalogue', 'seo', 'enquiry', 'automation',
];
const packages = {
  'website-unknown': 0, outdated: 0, mobile: 0, booking: 1,
  catalogue: 1, seo: 1, enquiry: 0, automation: 2,
};
export function qualify(kind) {
  if (!kinds.includes(kind)) throw new Error('Unknown finding');
  return { packageIndex: packages[kind], needsShop: kind === 'catalogue' };
}

export function fromAudit(report, now = Date.now()) {
  if (report?.source !== 'edge' || report.status !== 200 || report.truncated || !report.html) return [];
  const { html } = report;
  const findings = [];
  if (!html.viewport) findings.push({ kind: 'mobile', indicator: 'viewport' });
  if (!html.titles || !html.description) findings.push({ kind: 'seo', indicator: !html.titles ? 'title' : 'description' });
  if (html.signals) {
    const { booking, catalogue, enquiry, forms, modified } = html.signals;
    if (!booking) findings.push({ kind: 'booking', indicator: 'booking-links' });
    if (!catalogue) findings.push({ kind: 'catalogue', indicator: 'catalogue-links' });
    if (!enquiry && !forms) findings.push({ kind: 'enquiry', indicator: 'enquiry-links' });
    if (forms) findings.push({ kind: 'automation', indicator: 'forms', detail: forms });
    if (modified && now - Date.parse(modified) > 365 * 86400 * 1000) {
      findings.push({ kind: 'outdated', indicator: 'modified', detail: modified.slice(0, 10) });
    }
  }
  return findings;
}

export function reviewCsv(text) {
  if (text.length > 100000) throw new Error('size');
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  let closed = false;
  const push = () => { row.push(field); field = ''; closed = false; };
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (char === '"') { quoted = false; closed = true; }
      else field += char;
    } else if (char === ',' || char === '\n' || char === '\r') {
      push();
      if (char !== ',') {
        if (char === '\r' && text[i + 1] === '\n') i++;
        if (row.some(Boolean)) rows.push(row);
        row = [];
      }
    } else if (char === '"' && !field && !closed) quoted = true;
    else if (char === '"' || closed) throw new Error('invalid quoting');
    else field += char;
    if (rows.length > 50) throw new Error('row limit');
  }
  if (quoted) throw new Error('unclosed quote');
  push();
  if (row.some(Boolean)) rows.push(row);
  const header = rows.shift()?.map(value => value.trim().replace(/^\uFEFF/, ''));
  if (header?.join(',') !== 'name,source,evidence,opportunity') throw new Error('header');
  const seen = new Set();
  return rows.flatMap(([rawName, rawSource, rawEvidence, rawOpportunity, ...rest]) => {
    if (rest.length || [rawName, rawSource, rawEvidence, rawOpportunity].some(value => typeof value !== 'string')) throw new Error('columns');
    const [name, source, evidence, opportunity] = [rawName, rawSource, rawEvidence, rawOpportunity].map(value => value.trim());
    let url;
    try { url = new URL(source); } catch { return []; }
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.port ||
        !name || name.length > 100 || !evidence || evidence.length > 600 || !opportunity || opportunity.length > 600) return [];
    url.pathname = url.pathname.replace(/\/+$/, '') || '/';
    if (seen.has(url.href)) return [];
    seen.add(url.href);
    return [{ name, source: url.href, evidence, opportunity }];
  });
}
