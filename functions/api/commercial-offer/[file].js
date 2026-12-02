import { authenticateOperator } from '../../lib/owner-access.mjs';
import { digest } from '../../lib/http.mjs';
import { sha256Bytes, zipWebsite } from '../../lib/website-package.mjs';

const headers = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
};
const files = new Set(['index.html','entry-quotation.html','entry-agreement.html']);
const esc = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

function html(body, status=200) {
  return new Response(body,{status,headers:{...headers,'Content-Type':'text/html; charset=utf-8'}});
}
function screen(offer, body, status=200) {
  return html('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'+
    '<title>'+esc(offer?.title||'Private offer review')+'</title><style>body{font:16px/1.5 system-ui,sans-serif;margin:0;background:#f1eee5;color:#25342c}'+
    'main{max-width:46rem;margin:2rem auto;padding:1.5rem;background:#fffdf6}a{color:inherit}nav{display:flex;flex-wrap:wrap;gap:1rem}'+
    'label{display:block;margin:.85rem 0}input:not([type=checkbox]),textarea{display:block;width:100%;box-sizing:border-box;font:inherit;padding:.45rem}'+
    'textarea{min-height:12rem}button{font:inherit;padding:.55rem 1rem}</style><main><h1>'+esc(offer?.title||'Private offer review')+'</h1>'+body+'</main></html>');
}
async function loadOffer(db, tenant, now) {
  const row=await db.prepare("SELECT id,workflow_id,quote_reference,title,quote_summary,expires_at,default_subject,default_message,documents_json FROM commercial_private_offers WHERE tenant_id=? AND status='active' AND expires_at>? ORDER BY updated_at DESC LIMIT 1").bind(tenant,now).first();
  if (!row || row.title.length>120 || row.quote_reference.length>80 || row.quote_summary.length>600 ||
      row.default_subject.length>140 || row.default_message.length>1500) return null;
  let documents;
  try { documents=JSON.parse(row.documents_json); } catch { return null; }
  if (!documents || Object.keys(documents).length!==files.size ||
      [...files].some(file=>typeof documents[file]!=='string'||documents[file].length>180000)) return null;
  return {...row,documents};
}
function review(offer, saved) {
  return screen(offer,'<p>'+esc(offer.quote_summary)+'</p><nav aria-label="Private customer materials">'+
    '<a href="index.html">Demonstration</a><a href="entry-quotation.html">Quotation</a>'+
    '<a href="entry-agreement.html">Delivery agreement</a><a href="bundle.zip">Download bundle</a></nav>'+
    (saved?'<p role="status">Outreach approval details recorded privately. No message was sent.</p>':'')+
    '<h2>Record an approved contact</h2><p>This record does not send email. Before any contact, verify the recipient, lawful basis or consent, channel permission and opt-out status.</p>'+
    '<form method="post" action="review"><label>Recipient email <input name="recipient" type="email" autocomplete="off" maxlength="254" required></label>'+
    '<label>Subject <input name="subject" maxlength="140" value="'+esc(offer.default_subject)+'" required></label>'+
    '<label>Message <textarea name="message" maxlength="750" required>'+esc(offer.default_message)+'</textarea></label>'+
    '<label><input type="checkbox" name="authorized" value="yes" required> I verified this recipient, the applicable lawful basis or consent, this permitted channel and that the contact is not suppressed.</label>'+
    '<button type="submit">Record approved contact details</button></form><p><a href="/command#commercial">Return to Command Centre</a></p>');
}
async function readApproval(request) {
  if (request.headers.get('Origin')!==new URL(request.url).origin ||
      request.headers.get('Content-Type')?.split(';')[0]!=='application/x-www-form-urlencoded' || !request.body) return null;
  let bytes=0;
  const bounded=request.body.pipeThrough(new TransformStream({transform(chunk,controller){bytes+=chunk.byteLength;if(bytes>6000)controller.error();else controller.enqueue(chunk);}}));
  try {
    const form=new URLSearchParams(await new Response(bounded).text());
    const recipient=form.get('recipient')?.trim(),subject=form.get('subject')?.trim(),message=form.get('message')?.trim();
    if(form.get('authorized')!=='yes'||!recipient||recipient.length>254||!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(recipient)||
       !subject||subject.length>140||/[\r\n]/.test(subject)||!message||message.length>750)return null;
    return {recipient,subject,message};
  } catch { return null; }
}
async function recordApproval(db, tenant, offer, approval) {
  const bundleHash=await sha256Bytes(zipWebsite(offer.documents));
  const description=JSON.stringify({workflowId:offer.workflow_id,quote:offer.quote_reference,bundleSha256:bundleHash,
    channel:'email',status:'approved_for_contact',...approval});
  if(description.length>2500)return false;
  const hash=await digest(JSON.stringify([tenant,description]));
  const id=hash.slice(0,32).replace(/^(........)(....)(....)(....)(............)$/,'$1-$2-$3-$4-$5');
  const now=Math.floor(Date.now()/1000);
  const [insert]=await db.batch([
    db.prepare("INSERT INTO workspace_records (id,tenant_id,kind,title,state,description,amount_cents,due_date,customer_visible,version,updated_at) SELECT ?,?,'approval','Commercial outreach approval','closed',?,0,NULL,0,1,? WHERE EXISTS (SELECT 1 FROM delivery_workflows WHERE id=? AND tenant_id=?) ON CONFLICT(id) DO NOTHING RETURNING id").bind(id,tenant,description,now,offer.workflow_id,tenant),
    db.prepare("INSERT INTO workspace_events SELECT ?,?,?, 'approval','create',1,? WHERE changes()=1").bind(crypto.randomUUID(),tenant,id,now),
  ]);
  return Boolean(insert.results.length||await db.prepare("SELECT 1 FROM workspace_records WHERE id=? AND tenant_id=? AND kind='approval' AND description=?").bind(id,tenant,description).first());
}
export async function onRequest({request,env,params}) {
  const file=params.file;
  if(env.WORKSPACE_ENABLED!=='true'||!env.STUDIO_DB)return html('<p>Offer review is unavailable.</p>',503);
  if(request.method!=='GET'&&!(request.method==='POST'&&file==='review'))return html('<p>Method unavailable.</p>',405);
  try {
    const owner=await authenticateOperator(request,env);
    if(!owner||owner.tenant_id!=='prime8pixels'||!owner.ownerGeneration)return html('<p>Sign in to the owner workspace to review this offer.</p><a href="/api/owner-auth?continue=command">Owner sign-in</a>',403);
    const now=Math.floor(Date.now()/1000),offer=await loadOffer(env.STUDIO_DB,owner.tenant_id,now);
    if(!offer)return html('<p>No active private offer is available.</p>',404);
    if(request.method==='POST'){
      const approval=await readApproval(request);
      if(!approval||!await recordApproval(env.STUDIO_DB,owner.tenant_id,offer,approval))return screen(offer,'<p>Approval could not be recorded. Check the details and try again.</p><a href="review">Return to the offer</a>',400);
      return review(offer,true);
    }
    if(file==='review')return review(offer,false);
    if(Object.hasOwn(offer.documents,file))return html(offer.documents[file]);
    if(file==='bundle.zip')return new Response(zipWebsite(offer.documents),{headers:{...headers,'Content-Type':'application/zip','Content-Disposition':'attachment; filename="private-offer.zip"'}});
    return screen(offer,'<p>Offer file unavailable.</p>',404);
  } catch { return html('<p>Offer review is temporarily unavailable.</p>',503); }
}
