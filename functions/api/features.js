import { json } from '../lib/http.mjs';

export function onRequestGet({ env }) {
  return json({
    portal: Boolean(env.PORTAL_ENABLED === 'true' && env.STUDIO_DB),
    prospects: Boolean(env.PROSPECTS_ENABLED === "true" && env.STUDIO_DB),
    crm: Boolean(env.CRM_ENABLED === 'true' && env.STUDIO_DB && env.LEADS_TENANT_ID && env.QUOTA_SECRET),
  });
}
