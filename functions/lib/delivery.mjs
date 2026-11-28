import { calculateQuote } from '../../site/pricing.mjs';

export const steps = {
  discovered: { task: 'verify-source', stage: 'verified' },
  verified: { task: 'qualify-opportunity', stage: 'qualified' },
  qualified: { task: 'review-design', stage: 'designed' },
  designed: { task: 'prepare-quote', stage: 'quoted' },
  quoted: { task: 'approve-quote', stage: 'approved' },
  approved: { task: 'confirm-onboarding', stage: 'onboarded' },
  onboarded: { task: 'prepare-delivery', stage: 'delivery-ready' },
};
const kinds = ['directory', 'observed', 'measured'];
const day = 86400;
function note(value, min = 8, max = 800) {
  return typeof value === 'string' && value.trim().length >= min && value.trim().length <= max ? value.trim() : null;
}

export function reviewDate(value, now) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(+parsed) || parsed.toISOString().slice(0,10) !== value) return null;
  const age = Math.floor((now - (+parsed / 1000)) / day);
  return age >= 0 && age <= 30 ? { value, age } : null;
}

export function prepareStep(row, data, role, now) {
  const step = steps[row.stage];
  if (!step || data.confirmed !== true) return null;
  if (step.task === 'approve-quote') {
    if (role !== 'customer' || !row.visible || !row.quote) return null;
    return { ...step, evidence: 'Customer approved the exact quote at version ' + row.version + '.' };
  }
  if (role !== 'operator') return null;
  const evidence = note(data.evidence);
  if (!evidence) return null;
  if (step.task === 'verify-source' || step.task === 'qualify-opportunity') {
    const date = reviewDate(data.observedAt, now);
    if (!date || !kinds.includes(data.confidence)) return null;
    const result = { ...step, evidence: JSON.stringify({ observation: evidence, date: date.value, confidence: data.confidence }) };
    if (step.task === 'qualify-opportunity') {
      const confidence = { directory: 20, observed: 35, measured: 50 }[data.confidence];
      result.score = Math.min(100, confidence + Math.max(0, 25 - date.age) + (data.serviceFit === true ? 25 : 0));
    }
    return result;
  }
  if (step.task === 'review-design' && data.sourceHash !== undefined && data.sourceHash !== null && data.sourceHash !== '') {
    if (typeof data.sourceHash !== 'string' || !/^[0-9a-f]{64}$/.test(data.sourceHash)) return null;
    return { ...step, evidence: JSON.stringify({ observation: evidence, artifactSha256: data.sourceHash }) };
  }
  if (step.task === 'prepare-quote') {
    const quote = calculateQuote(data.plan, data.extras);
    return quote && { ...step, evidence, quote: JSON.stringify(quote), visible: 1 };
  }
  return { ...step, evidence };
}
