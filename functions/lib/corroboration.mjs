const DAY = 86400000;

const types = new Set([
  'official-business',
  'independent-directory',
  'official-registry',
  'direct-confirmation',
  'derived-directory',
  'unknown'
]);

export function normalizeCorroboration(
  input, now = Date.now()
) {
  if (!input || typeof input !== 'object') {
    return null;
  }

  if (!types.has(input.sourceType)) {
    return null;
  }

  let url;

  try {
    url = new URL(input.sourceUrl);

    if (url.protocol !== 'https:' ||
        url.username || url.password ||
        url.port || url.hash) {
      return null;
    }
  } catch {
    return null;
  }

  const observation = String(
    input.observation || ''
  ).trim();

  if (observation.length < 20 ||
      observation.length > 800) {
    return null;
  }

  const observed = Date.parse(input.observedAt);

  if (!Number.isFinite(observed) ||
      observed > now ||
      now - observed > 30 * DAY) {
    return null;
  }

  return {
    sourceUrl: url.href,
    sourceType: input.sourceType,
    observation,
    observedAt: new Date(observed).toISOString(),
    state: 'review',
    independentVerification: false,
    operatingStatus: 'unknown',
    websiteOwnership: 'unknown',
    outboundEnabled: false
  };
}

export function evidenceWeight(record) {
  if (!record || record.state !== 'accepted') {
    return 0;
  }

  const weights = {
    'official-business': 40,
    'independent-directory': 20,
    'official-registry': 30,
    'direct-confirmation': 50,
    'derived-directory': 0,
    'unknown': 0
  };

  return weights[record.sourceType] || 0;
}

export function summarizeCorroboration(records) {
  const sources = new Map();

  for (const record of records) {
    if (record.state !== 'accepted') continue;

    try {
      const host = new URL(
        record.sourceUrl
      ).hostname.replace(/^www\./, '');

      const weight = evidenceWeight(record);

      if (weight > (sources.get(host) || 0)) {
        sources.set(host, weight);
      }
    } catch {}
  }

  const score = Math.min(
    100,
    [...sources.values()].reduce(
      (a,b) => a+b, 0
    )
  );

  return {
    reviewedSourceHosts: sources.size,
    evidenceScore: score,
    reviewRecommended: score >= 60,
    independentlyVerified: false,
    commercialApproval: false,
    outboundEnabled: false
  };
}
