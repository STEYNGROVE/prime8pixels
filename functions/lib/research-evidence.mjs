const DAY = 86400000;

export function validSource(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' &&
      url.hostname === 'www.openstreetmap.org' &&
      !url.username && !url.password &&
      !url.port && !url.search && !url.hash &&
      /^\/(node|way|relation)\/\d+$/.test(url.pathname);
  } catch {
    return false;
  }
}

export function normalizeEvidence(record, now = Date.now()) {
  if (!record || typeof record !== 'object') return null;

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(record.id || '')) {
    return null;
  }

  if (!validSource(record.source)) return null;

  const checked = Date.parse(record.checked_at);

  if (!Number.isFinite(checked) ||
      checked > now ||
      now - checked > 30 * DAY) return null;

  const business = String(record.business || '').trim();
  const town = String(record.town || '').trim();

  if (!business || business.length > 200 ||
      !town || town.length > 100) return null;

  const available = record.source_status === 'available';
  const matched = available && record.name_matches === true;

  let website = null;

  if (record.website) {
    try {
      const url = new URL(record.website);
      if (['http:', 'https:'].includes(url.protocol) &&
          !url.username && !url.password) {
        website = url.href;
      }
    } catch {}
  }

  return {
    id: record.id,
    business,
    town,
    category: String(record.category || 'unknown').slice(0, 80),
    source: record.source,
    checkedAt: new Date(checked).toISOString(),
    sourceAvailable: available,
    nameMatched: matched,
    inactiveIndicator: record.inactive_indicator === true,
    website,
    websiteStatus: website
      ? 'reference-found'
      : 'unknown',
    operatingStatus: 'unknown',
    independentVerification: false,
    confidence: 'directory',
    attribution: 'OpenStreetMap contributors'
  };
}

export function researchPriority(record) {
  if (!record) return 0;
  if (record.inactiveIndicator) return 0;

  let score = 0;

  if (record.sourceAvailable) score += 20;
  if (record.nameMatched) score += 20;

  if (record.category === 'accommodation') score += 15;
  if (record.category === 'beauty') score += 15;
  if (record.category === 'food') score += 10;

  return Math.min(score, 100);
}

export function researchRoute(record) {
  if (!record || !record.sourceAvailable ||
      !record.nameMatched ||
      record.inactiveIndicator) {
    return 'manual-review';
  }

  return record.website
    ? 'confirm-website-ownership'
    : 'independent-website-discovery';
}

export function prepareResearchQueue(records, now = Date.now()) {
  const seen = new Set();
  const queue = [];

  for (const raw of records) {
    const record = normalizeEvidence(raw, now);

    if (!record || seen.has(record.id)) continue;

    seen.add(record.id);

    queue.push({
      ...record,
      researchPriority: researchPriority(record),
      nextAction: researchRoute(record),
      commercialApproval: false,
      outboundEnabled: false
    });
  }

  return queue.sort((a, b) =>
    b.researchPriority - a.researchPriority ||
    a.business.localeCompare(b.business)
  );
}
