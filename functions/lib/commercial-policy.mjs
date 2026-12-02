export const OWNER_COMMERCIAL_POLICY = Object.freeze({
  version: 1,
  vatStatus: 'UNKNOWN',
  vatReserveBps: 1500,
  labourRateZarPerHour: 150,
  paymentProviderPolicy: 'ALL_ELIGIBLE_EXISTING_PROVIDERS',
  lawfulTargetedOutreachAuthorized: true,
  marketScope: 'GLOBAL',
  minimumNetMarginBps: 3000,
  minimumOperatingReserveUsdCents: 100,
  independentSettlementVerificationRequired: true,
  actualCostReconciliationRequired: true,
});

const nonNegativeCents = value => Number.isSafeInteger(value) && value >= 0;

// Costs are provided as conservative estimates in ZAR cents. Fees are bps of
// the setup price. VAT reserve is a tax provision only; it makes no VAT status claim.
export function assessCommercialQuote(quote, input, policy = OWNER_COMMERCIAL_POLICY) {
  if (!quote || quote.currency !== 'ZAR' || !Number.isSafeInteger(quote.setup) || quote.setup <= 0 ||
      !input || !Number.isFinite(input.labourHours) || input.labourHours < 0 || input.labourHours > 1000 ||
      !Number.isInteger(input.paymentFeeBps) || input.paymentFeeBps < 0 || input.paymentFeeBps > 3000 ||
      !['hostingCents','computeCents','overheadCents','contingencyCents'].every(key => nonNegativeCents(input[key]))) return null;
  const revenueCents = quote.setup * 100;
  const labourCents = Math.ceil(input.labourHours * policy.labourRateZarPerHour * 100);
  const paymentFeesCents = Math.ceil(revenueCents * input.paymentFeeBps / 10000);
  const taxReserveCents = Math.ceil(revenueCents * policy.vatReserveBps / 10000);
  const totalCostCents = labourCents + paymentFeesCents + taxReserveCents + input.hostingCents +
    input.computeCents + input.overheadCents + input.contingencyCents;
  if (!Number.isSafeInteger(totalCostCents)) return null;
  const netMarginBps = Math.floor((revenueCents - totalCostCents) * 10000 / revenueCents);
  return {
    currency: 'ZAR', revenueCents, labourRateZarPerHour: policy.labourRateZarPerHour,
    labourHours: input.labourHours, labourCents, paymentFeeBps: input.paymentFeeBps,
    paymentFeesCents, taxReserveBps: policy.vatReserveBps, taxReserveCents,
    hostingCents: input.hostingCents, computeCents: input.computeCents,
    overheadCents: input.overheadCents, contingencyCents: input.contingencyCents,
    totalCostCents, netProfitCents: revenueCents - totalCostCents, netMarginBps,
    eligible: netMarginBps >= policy.minimumNetMarginBps,
    marginFloorBps: policy.minimumNetMarginBps,
  };
}

export function outreachEligibility({ recipientVerified, lawfulBasisVerified, consentVerified, channelPermitted, suppressed }) {
  return Boolean(OWNER_COMMERCIAL_POLICY.lawfulTargetedOutreachAuthorized && recipientVerified === true &&
    lawfulBasisVerified === true && consentVerified === true && channelPermitted === true && suppressed === false);
}
