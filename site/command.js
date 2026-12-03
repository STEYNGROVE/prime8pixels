import { authHeaders, ownerSession } from '/owner-browser.js';
import { setupOwnerLogin } from '/owner-login.js';
import { setupServiceAdmin } from '/service-admin.js';
import { setupWebsiteVault } from '/website-vault.js';
import { extras as pricedExtras } from '/pricing.mjs';

const get = id => document.getElementById(id);
const af = document.documentElement.lang === 'af-ZA';
const t = (en, other) => af ? other : en;
const money = cents => new Intl.NumberFormat(af ? 'af-ZA' : 'en-ZA', { style: 'currency', currency: 'ZAR' }).format(cents / 100);
const statementMoney = (cents,currency) => new Intl.NumberFormat(af ? 'af-ZA' : 'en-ZA', { style: 'currency', currency }).format(cents / 100);
const types = Object.fromEntries(Object.entries({
  customer: ['Customer','Kliënt'], contact: ['Contact','Kontak'], quote: ['Quote','Kwotasie'], proposal: ['Proposal','Voorstel'],
  requirement: ['Requirement','Vereiste'], milestone: ['Milestone','Mylpaal'], approval: ['Approval','Goedkeuring'],
  revision: ['Revision','Weergawe'], support: ['Support','Ondersteuning'], subscription: ['Subscription','Intekening'],
  renewal: ['Renewal','Hernuwing'], communication: ['Communication','Kommunikasie'], invoice: ['Invoice','Faktuur'],
  revenue: ['Revenue received','Ontvangste'], cost: ['Paid cost','Betaalde koste'], feedback: ['Feedback','Terugvoer'],
}).map(([value, names]) => [value,t(...names)]));
const states = { open: t('Open','Oop'), active: t('Active','Aktief'), closed: t('Closed','Afgehandel') };
const statuses = { quote: t('Quote link clicks','Kwotasieskakelklikke'), enquiry: t('Enquiry link clicks','Navraagskakelklikke'),
  brief: t('Brief downloads','Projekopdragaflaaie'), proposal: t('Proposal downloads','Voorstelaflaaie') };
const edit = get('workspace-form');
get('workspace-kind').replaceChildren(...Object.entries(types).map(([value, title]) => new Option(title,value)));
let token;
let snapshot;
let editing;
let sequence = 0;
const vault = setupWebsiteVault(() => snapshot?.role === 'operator' ? token : null,t);
const services = setupServiceAdmin(() => snapshot?.role === 'operator' ? token : null,t,money);

const providerNames=['gmail','paypal','payfast','paystack','yoco','binance','vast','runpod','groq','salad','salad-ai','lightning'];
function connectionStatus(provider,status) {
  const target=document.querySelector(`[data-provider-status="${provider}"]`);
  if(target) target.textContent=status;
}
async function loadConnections(identity,revision) {
  if(snapshot?.role!=='operator')return;
  try {
    const response=await fetch('/api/account-connections',{cache:'no-store',redirect:'error',headers:authHeaders(identity)});
    if(!response.ok)throw Error();
    const data=await response.json();
    if(revision!==sequence)return;
    for(const item of data.connections??[])connectionStatus(item.provider,item.status);
    if(data.providerOAuthCallback)get('gmail-callback-url').textContent=data.providerOAuthCallback;
    const statementList=get('statement-list');
    statementList.replaceChildren(...(data.statements??[]).map(statement=>{
      const item=document.createElement('li');
      item.append(document.createTextNode(`${statement.institution_label} · ${statement.period_start}–${statement.period_end} · ${statement.status} · cleared ${statementMoney(statement.cleared_net_cents,statement.currency)} · fees ${statementMoney(statement.fees_cents,statement.currency)} · ${statement.transaction_count} cleared, ${statement.pending_count} pending`));
      if(statement.status==='PENDING_OWNER_REVIEW'){
        const button=document.createElement('button');button.type='button';button.textContent='Attest owner review';button.dataset.statementAttest=statement.id;
        button.addEventListener('click',()=>void attestStatement(statement.id,identity,revision));item.append(' ',button);
      }
      return item;
    }));
    get('statement-transactions').textContent=(data.transactions??[]).map(row=>[
      row.transaction_date,'gross '+statementMoney(row.gross_cents,row.currency),'fee '+statementMoney(row.fee_cents,row.currency),'net '+statementMoney(row.net_cents,row.currency),
      row.order_reference?'order '+row.order_reference:'no order reference','reference sha256 '+row.transaction_ref_sha256,
    ].join(' · ')).join('\n');
    get('statement-transactions').hidden=!(data.transactions??[]).length;
    get('connections-status').textContent='Connection status refreshed. Credentials are never returned.';
    get('connections-evidence').textContent=(data.connections??[]).map(item=>[
      item.provider.toUpperCase()+' · '+(item.classification??item.status),
      item.accountLabel??'',
      item.lastCheckedAt?'Checked '+new Date(item.lastCheckedAt*1000).toISOString():'Not verified',
      item.errorCode??'',
      item.evidence&&Object.keys(item.evidence).length?JSON.stringify(item.evidence):'',
    ].filter(Boolean).join(' · ')).join('\n');
    get('connections-evidence').hidden=false;
  } catch {
    if(revision===sequence)get('connections-status').textContent='Connection status unavailable. No provider credentials were returned.';
  }
}
async function attestStatement(id,identity,revision) {
  if(!window.confirm('Confirm you reviewed this statement against the authenticated provider source. This records your attestation; it does not independently verify settlement or record revenue.'))return;
  try{
    const response=await fetch('/api/account-connections',{method:'POST',cache:'no-store',headers:{...authHeaders(identity),'Content-Type':'application/json'},
      body:JSON.stringify({action:'attest-statement',id,confirmed:true})});
    if(!response.ok)throw Error();
    get('connections-status').textContent='Statement review attested. This is still not independent settlement verification.';
    if(revision===sequence)await loadConnections(identity,revision);
  }catch{if(revision===sequence)get('connections-status').textContent='Statement review could not be recorded.';}
}
async function connectionAction(provider,action,credentials) {
  if(!token||snapshot?.role!=='operator')return;
  const identity=token,revision=sequence;
  get('connections-status').textContent=action==='connect'?'Connecting with a read-only verification request…':'Checking provider connection…';
  try {
    const response=await fetch('/api/account-connections',{method:'POST',cache:'no-store',redirect:'error',
      headers:{...authHeaders(identity),'Content-Type':'application/json'},body:JSON.stringify({provider,action,...(credentials?{credentials}:{})})});
    const data=await response.json().catch(()=>null);
    if(revision!==sequence)return;
    if(data?.status)connectionStatus(provider,data.status);
    get('connections-status').textContent=response.ok
      ? `${provider} · ${data?.status??'CONNECTED'}${data?.errorCode?' · '+data.errorCode:''}`
      : `${provider} · ${data?.error??'Connection action failed'}${data?.errorCode?' · '+data.errorCode:''}`;
    if(data?.evidence)get('connections-evidence').textContent=JSON.stringify({provider,status:data.status,accountLabel:data.accountLabel,evidence:data.evidence,errorCode:data.errorCode},null,2);
    get('connections-evidence').hidden=!data?.evidence;
  } catch { if(revision===sequence)get('connections-status').textContent='Connection action unavailable.'; }
}
for(const form of document.querySelectorAll('[data-provider-form]'))form.addEventListener('submit',event=>{
  event.preventDefault();
  const provider=form.dataset.providerForm;
  const credentials=Object.fromEntries(new FormData(form).entries());
  form.reset();
  void connectionAction(provider,'connect',credentials);
  for(const key of Object.keys(credentials))credentials[key]='';
});
for(const button of document.querySelectorAll('[data-provider-verify]'))button.addEventListener('click',()=>void connectionAction(button.dataset.providerVerify,'verify'));
for(const button of document.querySelectorAll('[data-provider-disconnect]'))button.addEventListener('click',()=>void connectionAction(button.dataset.providerDisconnect,'disconnect'));
get('gmail-authorize').addEventListener('click',()=>{location.href='/api/account-connections?action=authorize&provider=gmail';});
get('yoco-authorize').addEventListener('click',()=>{location.href='/api/account-connections?action=authorize&provider=yoco';});
get('statement-import-form').addEventListener('submit',event=>{
  event.preventDefault();
  if(!token||snapshot?.role!=='operator')return;
  const form=event.currentTarget,body=new FormData(form),identity=token,revision=sequence;
  form.reset();get('connections-status').textContent='Importing and validating statement locally…';
  void (async()=>{
    try{
      const response=await fetch('/api/account-connections',{method:'POST',cache:'no-store',redirect:'error',headers:authHeaders(identity),body});
      const result=await response.json().catch(()=>null);
      if(!response.ok)throw Error(result?.error||'statement import failed');
      if(revision!==sequence)return;
      get('connections-status').textContent=`Statement ${result.statement.status} · ${result.statement.currency} · ${result.statement.transactionCount} cleared; ${result.statement.pendingCount} pending. No revenue was recorded.`;
      await loadConnections(identity,revision);
    }catch(error){if(revision===sequence)get('connections-status').textContent=error.message==='Failed to fetch'?'Statement import unavailable.':'Statement import failed validation.';}
  })();
});

function clearEditor() {
  editing = null;
  edit.reset();
  edit.elements.kind.disabled = false;
}
get('workspace-new').addEventListener('click', clearEditor);
function editRecord(record) {
  editing = record;
  const fields = {kind:record.kind,title:record.title,state:record.state,description:record.description,
    amount:(record.amount_cents ?? 0)/100,date:record.due_date ?? ''};
  for (const [key, value] of Object.entries(fields)) edit.elements[key].value = value;
  edit.elements.visible.checked = Boolean(record.customer_visible);
  edit.elements.kind.disabled = true;
  edit.elements.title.focus();
}
function refreshForecast() {
  const fields = ['forecast-months','forecast-cost','forecast-customer'].map(get);
  if (!snapshot?.totals || fields.some(field => !field.validity.valid || !Number.isFinite(field.valueAsNumber))) return;
  const [months,cost,perCustomer] = fields.map(field=>field.valueAsNumber);
  const monthly = snapshot.totals.subscription ?? 0;
  get('forecast').textContent = [
    t('Recurring revenue projection: ','Voorspelde herhalende inkomste: ') + money(monthly * months),
    t('Projected recurring revenue less stated costs: ','Voorspelde herhalende inkomste minus aangeduide koste: ') + money((monthly - cost*100)*months),
    t('Lifetime revenue per customer under stated assumptions: ','Inkomste per kliënt oor die veronderstelde leeftyd: ') + money(perCustomer*100*months),
  ].join('\n');
}
for (const field of ['forecast-months','forecast-cost','forecast-customer']) get(field).addEventListener('input', refreshForecast);
function render(data) {
  snapshot = data;
  const operator = data.role === 'operator';
  get('workspace-records').hidden = false;
  get('workspace-edit').hidden = get('workspace-overview').hidden = !operator;
  get('account-connections').hidden = !operator;
  get('workspace-logout').hidden = token === ownerSession;
  get('website-vault').hidden = !operator;
  if (operator) services.show();
  get('workspace-list').replaceChildren(...data.records.map(row => {
    const li = document.createElement('li');
    li.append(document.createTextNode([types[row.kind], row.title, states[row.state], row.due_date, row.description].filter(Boolean).join(' · ')));
    if (operator) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = t('Edit','Wysig');
      button.addEventListener('click', () => editRecord(row));
      li.append(' ',button);
    }
    return li;
  }));
  get('workspace-status').textContent = data.records.length
    ? t('Workspace loaded.','Werkruimte gelaai.') : t('Workspace is empty.','Werkruimte is leeg.');
  if (!operator) return;
  const totals = data.totals;
  get('workspace-totals').textContent = [
    t('Prospects: ','Vooruitsigte: ') + data.prospects, t('Project records: ','Projekinskrywings: ') + data.projects,
    t('Recorded receipts: ','Aangetekende ontvangste: ') + money(totals.revenue ?? 0),
    t('Recorded paid costs: ','Aangetekende betaalde koste: ') + money(totals.cost ?? 0),
    t('Recorded receipts less paid costs: ','Aangetekende ontvangste minus betaalde koste: ') + money((totals.revenue ?? 0) - (totals.cost ?? 0)),
    t('Active monthly subscriptions: ','Aktiewe maandelikse intekeninge: ') + money(totals.subscription ?? 0),
    t('Open invoices: ','Oop fakture: ') + money(totals.invoice ?? 0),
    ...data.conversion.map(row => statuses[row.event] + ' (30d): ' + row.count),
    ...data.workflow.filter(row => ['proposal','milestone','approval','revision','support'].includes(row.kind))
      .map(row => [types[row.kind],states[row.state],row.count].join(' · ')),
  ].join('\n');
  get('workspace-pipeline').replaceChildren(...(data.pipeline ?? []).map(row=>{
    const entry=document.createElement('li');
    entry.textContent=(stageText[row.stage] ?? row.stage)+' · '+row.count;
    return entry;
  }));
  get('workspace-service-due').replaceChildren(...(data.serviceDue ?? []).map(row=>{
    const entry=document.createElement('li');
    entry.textContent=[row.due_date,types[row.kind],row.title].join(' · ');
    const record=data.records.find(item=>item.id===row.id);
    if (record) {
      const button=document.createElement('button');
      button.type='button';
      button.textContent=t('Review','Hersien');
      button.addEventListener('click',()=>editRecord(record));
      entry.append(' ',button);
    }
    return entry;
  }));
  get('workspace-health').textContent = [
    ...data.usage.map(row => t('Daily quota consumption','Daaglikse kwotaverbruik') + ' · ' + row.scope + ' · ' + row.hits),
    ...data.providers.map(row => [row.provider, row.last_status || t('No HTTP response','Geen HTTP-antwoord'), row.checked_at && new Date(row.checked_at*1000).toISOString()].filter(Boolean).join(' · ')),
    ...data.snapshots.map(row => [
      Math.floor(Date.now()/1000)-row.fetched_at > (row.kind === 'regional' ? 30 : 7)*86400
        ? t('Expired','Verval') : t('Within retention','Binne bewaartydperk'),
      row.kind === 'regional' ? t('Regional snapshot','Streeksnapshot') : t('Provider cache','Verskafferkas'),row.category,new Date(row.fetched_at*1000).toISOString()].join(' · ')),
  ].join('\n');
  get('workspace-audit').textContent = data.events.map(row => [
    new Date(row.performed_at * 1000).toISOString(), types[row.kind], row.operation === 'create' ? t('Created','Geskep') : t('Updated','Opgedateer'), 'v' + row.version
  ].join(' · ')).join('\n');
  refreshForecast();
}
async function load(identity, revision) {
  const response = await fetch('/api/workspace', { headers: authHeaders(identity) });
  if (!response.ok) throw Error();
  const data = await response.json();
  if (revision !== sequence) return;
  render(data);
  await Promise.all([loadDelivery(identity,revision), data.role==='operator' ? Promise.all([loadSpecialists(identity,revision),loadCommercial(identity,revision)]) : Promise.resolve()]);
  if (revision===sequence) {
    if(data.role==='operator')await loadConnections(identity,revision);
    get('customer-support').hidden=data.role!=='customer';
    if (data.role==='operator') syncSpecialistLinks();
  }

}
get('workspace-auth').addEventListener('submit', async event => {
  event.preventDefault();
  const identity = get('workspace-token').value;
  get('workspace-token').value = '';
  signOut();
  const revision = sequence;
  token = identity;
  try { await load(identity, revision); }
  catch { if (revision === sequence) { signOut(); get('workspace-status').textContent = t('Access unavailable. Check your code.','Toegang onbeskikbaar. Gaan jou kode na.'); } }
});
function signOut() {
  sequence++;
  token = null;
  snapshot = null;
  vault.reset();
  services.reset();
  resetDelivery();
  resetSpecialists();
  clearCommercial();
  get('support-form').reset();
  get('support-status').textContent='';
  get('connections-status').textContent='';
  get('connections-evidence').textContent='';
  get('connections-evidence').hidden=true;
  get('statement-list').replaceChildren();get('statement-transactions').textContent='';get('statement-transactions').hidden=true;
  for(const provider of providerNames)connectionStatus(provider,'UNCONFIGURED');
  get('customer-support').hidden=true;
  clearEditor();
  for (const id of ['workspace-overview','account-connections','workspace-edit','workspace-records','workspace-logout']) get(id).hidden = true;
  for (const id of ['workspace-list','workspace-pipeline','workspace-service-due','workspace-audit','workspace-health','workspace-totals','workspace-status','workspace-save-status','forecast']) get(id).textContent = '';
}
get('workspace-logout').addEventListener('click', signOut);
window.addEventListener('pagehide', signOut);
edit.addEventListener('submit', async event => {
  event.preventDefault();
  if (!token || snapshot?.role !== 'operator') return;
  const fields = edit.elements;
  const body = { kind: fields.kind.value, title:fields.title.value, state:fields.state.value, description:fields.description.value,
    amount:Math.round(fields.amount.valueAsNumber * 100), dueDate:fields.date.value, visible:fields.visible.checked,
    ...(editing ? { id:editing.id,version:editing.version } : {}) };
  const revision = sequence;
  const identity = token;
  const button = edit.querySelector('[type=submit]');
  button.disabled = true;
  try {
    const response = await fetch('/api/workspace', {
      method:'POST', headers:{...authHeaders(identity),'Content-Type':'application/json'}, body:JSON.stringify(body),
    });
    if (!response.ok) throw Error();
    if (revision !== sequence) return;
    clearEditor();
    await load(identity, revision);
    if (revision === sequence) get('workspace-save-status').textContent = t('Saved.','Gestoor.');
  } catch {
    if (revision === sequence) get('workspace-save-status').textContent = t('Could not save. Verify the fields or reload the workspace.','Kon nie stoor nie. Gaan die velde na of herlaai die werkruimte.');
  } finally { button.disabled = false; }
});
get('workspace-export').addEventListener('click', () => {
  if (!snapshot) return;
  const url = URL.createObjectURL(new Blob([JSON.stringify(snapshot.records,null,2)],{type:'application/json'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'prime8pixels-workspace-records.json';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
});

const delivery = get('delivery');
const createDelivery = get('delivery-create');
const advanceDelivery = get('delivery-advance');
const deliveryList = get('delivery-list');
const timeline = get('delivery-timeline');
const stageText = {
  discovered:t('Discovered','Ontdek'), verified:t('Verified','Geverifieer'), qualified:t('Qualified','Gekwalifiseer'),
  designed:t('Design reviewed','Ontwerp hersien'), quoted:t('Quote ready','Kwotasie gereed'), approved:t('Customer approved','Kliënt het goedgekeur'),
  onboarded:t('Onboarded','Aangesluit'), 'delivery-ready':t('Delivery prepared','Lewering voorberei'),
};
const actionText = {
  discovered:t('Verify the public source and date.','Verifieer die openbare bron en datum.'),
  verified:t('Record the measured or observed need and service fit.','Teken die gemete of waargenome behoefte en dienspassing aan.'),
  qualified:t('Review the mobile and desktop concept, content and contact pathways.','Hersien die mobiele en rekenaarkonsep, inhoud en kontakroetes.'),
  designed:t('Record the review and calculate the quote from approved pricing. The customer in this tenant can then review it.','Teken die hersiening aan en bereken die kwotasie teen goedgekeurde pryse. Die kliënt in hierdie rekening kan dit dan hersien.'),
  quoted:t('Approve this exact quotation for your project.','Keur hierdie presiese kwotasie vir jou projek goed.'),
  approved:t('Confirm that project requirements and contact permissions were reviewed.','Bevestig dat projekvereistes en kontaktoestemmings hersien is.'),
  onboarded:t('Record delivery readiness, test evidence and the separate publishing approval requirement.','Teken leweringsgereedheid, toetsbewyse en die afsonderlike publikasiegoedkeuring aan.'),
};
let deliveryData;
function resetDelivery() {
  deliveryData = null;
  delivery.hidden = true;
  createDelivery.reset();
  advanceDelivery.reset();
  deliveryList.replaceChildren();
  for (const id of ['delivery-summary','delivery-status','delivery-timeline']) get(id).textContent = '';
}
function selectedWorkflow() {
  return deliveryData?.workflows.find(item=>item.id===deliveryList.value);
}
function renderSelected() {
  const item = selectedWorkflow();
  advanceDelivery.reset();
  get('delivery-artifact-row').hidden=true;
  get('delivery-artifact').replaceChildren();
  advanceDelivery.hidden = true;
  timeline.textContent = '';
  if (!item) {
    get('delivery-summary').textContent = t('No workflows are visible.','Geen werkvloei is sigbaar nie.');
    return;
  }
  const quote = item.quote && JSON.parse(item.quote);
  get('delivery-summary').textContent = [
    stageText[item.stage],
    item.source,
    Number.isInteger(item.score) ? t('Evidence and fit score: ','Bewys- en passingspunt: ') + item.score + '/100' : '',
    quote ? [quote.package, money(quote.setup*100) + t(' setup',' opstelling'), money(quote.monthly*100) + t(' monthly',' maandeliks')].join(' · ') : '',
    quote?.extras?.length ? t('Included extras: ','Ingeslote byvoegings: ') +
      pricedExtras.filter(extra=>quote.extras.includes(extra.id)).map(extra=>t(extra.en,extra.af)).join(' · ') : '',
    item.attention_at ? t('Follow-up review due','Opvolghersiening benodig') : '',
  ].filter(Boolean).join('\n');
  const operator = deliveryData.role === 'operator';
  if (operator) timeline.textContent = deliveryData.events.filter(event=>event.workflow_id===item.id).map(event =>
    [new Date(event.occurred_at*1000).toISOString(),event.task,event.actor,event.evidence].join(' · ')).join('\n');
  const stage = item.stage;
  if (!actionText[stage] || (stage==='quoted' ? operator : !operator)) return;
  advanceDelivery.hidden = false;
  get('delivery-action').textContent = actionText[stage];
  get('delivery-evidence').hidden = !operator;
  advanceDelivery.elements.evidence.required = operator;
  const evidenceStage = ['discovered','verified'].includes(stage);
  get('delivery-source-review').hidden = !evidenceStage;
  advanceDelivery.elements.date.required = evidenceStage;
  advanceDelivery.elements.date.max = new Date().toISOString().slice(0,10);
  advanceDelivery.elements.date.value = advanceDelivery.elements.date.max;
  get('delivery-pricing').hidden = stage!=='designed';
  for (const input of get('delivery-pricing').querySelectorAll('input,select')) input.disabled = stage!=='designed';
  if (stage==='qualified' && operator) loadDeliveryArtifacts(item.id);

  if (stage==='designed') {
    try {
      const price = JSON.parse(sessionStorage.getItem('prime8pixels-delivery-quote') || 'null');
      if (price && [0,1,2].includes(price.plan) && Array.isArray(price.extras)) {
        advanceDelivery.elements.plan.value = String(price.plan);
        for (const input of advanceDelivery.querySelectorAll('[name=extras]')) input.checked = price.extras.includes(input.value);
      }
    } catch {}
  }
}
async function loadDeliveryArtifacts(workflow) {
  const identity=token,revision=sequence;
  try {
    const response=await fetch('/api/delivery?artifacts='+encodeURIComponent(workflow),{headers:authHeaders(identity)});
    if (!response.ok) return;
    const data=await response.json();
    if (revision!==sequence || selectedWorkflow()?.id!==workflow || selectedWorkflow()?.stage!=='qualified' ||
        !Array.isArray(data.artifacts) || !data.artifacts.length) return;
    get('delivery-artifact').replaceChildren(new Option(t('Select…','Kies…'),''),
     ...data.artifacts.map(record=>new Option('v'+record.version+' · '+(record.package_sha256 ?? record.sha256).slice(0,12),record.id)));
    get('delivery-artifact-row').hidden=false;
  } catch {}
}
deliveryList.addEventListener('change',renderSelected);
async function loadDelivery(identity, revision, selected = deliveryList.value) {
  try {
    const response = await fetch('/api/delivery',{headers:authHeaders(identity)});
    if (!response.ok || revision!==sequence) return;
    const data = await response.json();
    if (revision!==sequence) return;
    deliveryData = data;
    if (!selected) {
      try { selected=sessionStorage.getItem('prime8pixels-commercial-workflow')||''; } catch {}
    }
    syncSpecialistLinks();
    delivery.hidden = false;
    createDelivery.hidden = data.role!=='operator';
    if (data.role==='operator' && !createDelivery.elements.title.value) {
      try {
        const draft = JSON.parse(sessionStorage.getItem('prime8pixels-delivery-draft') || 'null');
        if (draft) {
          createDelivery.elements.title.value = String(draft.title || '').slice(0,100);
          createDelivery.elements.source.value = String(draft.source || '').slice(0,1000);
        }
      } catch {}
    }
    deliveryList.replaceChildren(...data.workflows.map(item=>new Option(item.title+' · '+stageText[item.stage],item.id)));
    if (data.workflows.some(item=>item.id===selected)) deliveryList.value = selected;
    renderSelected();
  } catch {
    if (revision===sequence) get('workspace-status').textContent += ' ' + t('Delivery workflow unavailable.','Leweringswerkvloei onbeskikbaar.');
  }
}
async function submitDelivery(form, payload) {
  if (!token || !deliveryData) return;
  const revision = sequence;
  const identity = token;
  const button = form.querySelector('[type=submit]');
  button.disabled = true;
  try {
    const response = await fetch('/api/delivery',{
      method:'POST',headers:{...authHeaders(identity),'Content-Type':'application/json'},body:JSON.stringify(payload),
    });
    if (revision!==sequence) return;
    if (response.status===409) {
      get('delivery-status').textContent = t('The active workflow already exists or changed. Reload before continuing.','Die aktiewe werkvloei bestaan reeds of het verander. Herlaai voordat jy voortgaan.');
      return;
    }
    if (!response.ok) throw Error();
    const result = await response.json();
    if (payload.action === 'create') {
      form.reset();
      try { sessionStorage.removeItem('prime8pixels-delivery-draft'); } catch {}
    }
    if (result.stage==='designed') {
      try { sessionStorage.removeItem('prime8pixels-delivery-artifact'); } catch {}
    }
    if (result.stage==='quoted') {
      try { sessionStorage.removeItem('prime8pixels-delivery-quote'); } catch {}
    }
    await loadDelivery(identity,revision,result.id);
    if (result.stage==='delivery-ready') await load(identity,revision);
    if (revision===sequence) get('delivery-status').textContent = t('Step recorded.','Stap aangeteken.');
  } catch {
    if (revision===sequence) get('delivery-status').textContent = t('Review the required evidence and your role.','Hersien die vereiste bewyse en jou rol.');
  } finally { button.disabled = false; }
}
createDelivery.addEventListener('submit',event=>{
  event.preventDefault();
  submitDelivery(createDelivery,{action:'create',title:createDelivery.elements.title.value,source:createDelivery.elements.source.value});
});
advanceDelivery.addEventListener('submit',event=>{
  event.preventDefault();
  const item = selectedWorkflow();
  if (!item) return;
  const data = new FormData(advanceDelivery);
  const asCents=name=>Math.round(Number(data.get(name))*100);
  let sourceHash;
  if (item.stage==='qualified') {
    try { sourceHash = sessionStorage.getItem('prime8pixels-delivery-artifact'); } catch {}
  }
  submitDelivery(advanceDelivery,{action:'advance',id:item.id,version:item.version,confirmed:data.has('confirm'),
    evidence:data.get('evidence'),observedAt:data.get('date'),confidence:data.get('confidence'),
    serviceFit:data.has('fit'),sourceHash,artifactId:data.get('artifact') || undefined,plan:Number(data.get('plan')),extras:data.getAll('extras'),
    commercialCosts:{labourHours:Number(data.get('labourHours')),paymentFeeBps:Number(data.get('paymentFeeBps')),
      hostingCents:asCents('hostingZar'),computeCents:asCents('computeZar'),overheadCents:asCents('overheadZar'),contingencyCents:asCents('contingencyZar')}});
});

const specialistForm=get('specialist-form');
const jobSelect=get('specialist-jobs');
const names=Object.fromEntries(Object.entries({
  business_discovery:['Business discovery','Besigheidsontdekking'],lead_verification:['Lead verification','Leidraadverifikasie'],
  opportunity_scoring:['Opportunity scoring','Geleentheidspunt'],website_diagnostics:['Website diagnostics','Webtoetse'],
  competitor_research:['Competitor research','Mededingernavorsing'],website_architecture:['Website architecture','Webwerfargitektuur'],
  ui_ux_design:['UI and UX design','UI- en UX-ontwerp'],frontend_engineering:['Frontend engineering','Frontend-ontwikkeling'],
  backend_engineering:['Backend engineering','Backend-ontwikkeling'],brand_development:['Brand development','Handelsmerkontwikkeling'],
  copywriting:['Copywriting','Tekskepping'],seo_optimization:['SEO optimization','SEO-optimering'],accessibility:['Accessibility','Toeganklikheid'],
  performance_optimization:['Performance review','Werkverrigtingshersiening'],security_review:['Passive security review','Passiewe sekuriteitshersiening'],
  marketing_content:['Marketing content','Bemarkingsinhoud'],sales_proposals:['Sales proposals','Verkoopsvoorstelle'],
  customer_support:['Customer support','Kliëntondersteuning'],project_management:['Project management','Projekbestuur'],
  quality_assurance:['Quality assurance','Gehalteversekering'],growth_strategy:['Growth strategy','Groeistrategie'],
}).map(([id,pair])=>[id,t(...pair)]));
const jobStatus={queued:t('Queued','In tou'),running:t('Running','Besig'),review:t('Needs review','Benodig hersiening'),
  accepted:t('Accepted','Aanvaar'),failed:t('Failed','Misluk'),cancelled:t('Cancelled','Gekanselleer')};
let specialistData;
function resetSpecialists() {
  specialistData=null;
  get('specialists').hidden=true;
  specialistForm.reset();
  jobSelect.replaceChildren();
  get('specialist-status').textContent='';
  get('specialist-result').textContent='';
}
function syncSpecialistLinks() {
  const field=specialistForm.elements.workflow;
  const selection=field.value;
  field.replaceChildren(new Option(t('None','Geen'),''),...(deliveryData?.workflows||[]).map(item=>new Option(item.title,item.id)));
  if ([...field.options].some(item=>item.value===selection)) field.value=selection;
}
function specialistHint() {
  const mode=specialistData?.specialists[specialistForm.elements.specialist.value]?.mode;
  get('specialist-hint').textContent={
    audit:t('Enter a prime8pixels or PIXELPUNK public URL you are authorized to check.','Gee ’n gemagtigde openbare prime8pixels- of PIXELPUNK-URL.'),
    discovery:t('Enter a directory category in details: food, beauty or accommodation.','Gee die gidskategorie in besonderhede: food, beauty of accommodation.'),
    qualification:t('Select a workflow with a recorded qualification.','Kies ’n werkvloei met aangetekende kwalifikasie.'),
    verification:t('Select a workflow with verified source evidence.','Kies ’n werkvloei met geverifieerde bronbewyse.'),
    groq:t('Enter only public task details. This creates a Groq draft for review.','Tik slegs openbare taakbesonderhede. Dit skep ’n Groq-konsep vir hersiening.'),
  }[mode] || '';
}
function showSpecialist() {
  const job=specialistData?.jobs.find(row=>row.id===jobSelect.value);
  get('specialist-accept').hidden=job?.state!=='review';
  get('specialist-cancel').hidden=job?.state!=='queued';
  if (!job) { get('specialist-result').textContent='';return; }
  get('specialist-result').textContent=[
    names[job.specialist],jobStatus[job.state],job.source,job.failure,
    job.result?JSON.stringify(JSON.parse(job.result),null,2):'',
    ...specialistData.events.filter(event=>event.job_id===job.id).map(event=>
      new Date(event.occurred_at*1000).toISOString()+' · '+jobStatus[event.state]+' · '+event.actor),
  ].filter(Boolean).join('\n');
}
async function loadSpecialists(identity,revision,selected=jobSelect.value) {
  try {
    const response=await fetch('/api/specialists',{headers:authHeaders(identity)});
    if (!response.ok||revision!==sequence) return;
    const data=await response.json();
    if (revision!==sequence) return;
    const prior=specialistForm.elements.specialist.value;
    specialistData=data;
    get('specialists').hidden=false;
    const module=new URLSearchParams(location.search).get('module');
    const entries=Object.entries(data.specialists).sort((a,b)=>Number(b[1].module===module)-Number(a[1].module===module));
    specialistForm.elements.specialist.replaceChildren(...entries.map(([id])=>new Option(names[id]||id,id)));
    if (data.specialists[prior]) specialistForm.elements.specialist.value=prior;
    jobSelect.replaceChildren(...data.jobs.map(job=>new Option(names[job.specialist]+' · '+jobStatus[job.state],job.id)));
    if (data.jobs.some(job=>job.id===selected)) jobSelect.value=selected;
    syncSpecialistLinks();
    specialistHint();
    showSpecialist();
  } catch {}
}
specialistForm.elements.specialist.addEventListener('change',specialistHint);
jobSelect.addEventListener('change',showSpecialist);
async function specialistAction(button,payload) {
  if (!token) return;
  const identity=token,revision=sequence;
  button.disabled=true;
  try {
    const response=await fetch('/api/specialists',{method:'POST',
      headers:{...authHeaders(identity),'Content-Type':'application/json'},body:JSON.stringify(payload)});
    if (!response.ok) throw Error();
    const data=await response.json();
    if (revision!==sequence) return;
    await loadSpecialists(identity,revision,data.id);
    if (revision===sequence) get('specialist-status').textContent=jobStatus[data.state]||t('No queued tasks.','Geen take in tou nie.');
  } catch {
    if (revision===sequence) get('specialist-status').textContent=t('Check task inputs, authorization or the usage limit.','Gaan taakinsette, magtiging of gebruiksperke na.');
  } finally { button.disabled=false; }
}
specialistForm.addEventListener('submit',event=>{
  event.preventDefault();
  const fields=new FormData(specialistForm);
  specialistAction(specialistForm.querySelector('[type=submit]'),{action:'queue',specialist:fields.get('specialist'),
    source:fields.get('source'),notes:fields.get('notes'),workflow:fields.get('workflow'),publicConsent:fields.has('consent'),language:af?'af':'en'});
});
get('specialist-run').addEventListener('click',event=>specialistAction(event.currentTarget,{action:'run'}));
get('specialist-refresh').addEventListener('click',()=>{if(token)loadSpecialists(token,sequence);});
for (const action of ['accept','cancel']) get('specialist-'+action).addEventListener('click',event=>
  specialistAction(event.currentTarget,{action,id:jobSelect.value}));
get('support-form').addEventListener('submit',async event=>{
  event.preventDefault();
  if (!token || snapshot?.role!=='customer') return;
  const identity=token,revision=sequence;
  const fields=event.currentTarget.elements;
  const button=event.currentTarget.querySelector('[type=submit]');
  button.disabled=true;
  try {
    const response=await fetch('/api/workspace',{method:'POST',headers:{...authHeaders(identity),'Content-Type':'application/json'},
      body:JSON.stringify({action:'request-support',kind:'support',state:'open',visible:true,amount:0,title:fields.subject.value,description:fields.details.value})});
    if (!response.ok) throw Error();
    if (revision!==sequence) return;
    get('support-form').reset();
    await load(identity,revision);
    if (revision===sequence) get('support-status').textContent=t('Support request recorded.','Ondersteuningsversoek aangeteken.');
  } catch {
    if (revision===sequence) get('support-status').textContent=t('Could not record the request.','Kon nie die versoek aanteken nie.');
  } finally { button.disabled=false; }
});

const commercialPicker=get('commercial-candidates');
let commercialData;
let commercialProof=[];
const proofPicker=get('commercial-source-evidence');
const proofForm=get('commercial-corroborate');

function showProof() {
  const proof=commercialProof.find(item=>item.id===proofPicker.value);
  get('commercial-proof-detail').textContent=proof
    ? [proof.state,proof.sourceUrl,proof.observation].join(' · ') : '';
  get('commercial-proof-accept').disabled=get('commercial-proof-reject').disabled=proof?.state!=='review';
}

async function loadProof(row,selected) {
  const identity=token,revision=sequence;
  commercialProof=[];
  proofPicker.replaceChildren();
  showProof();
  if (!row || !identity) return;
  try {
    const response=await fetch('/api/corroboration?candidate='+encodeURIComponent(row.id),{headers:authHeaders(identity)});
    if (revision!==sequence || candidate()?.id!==row.id || !response.ok) return;
    const data=await response.json();
    if (revision!==sequence || candidate()?.id!==row.id) return;
    commercialProof=data.records;
    proofPicker.replaceChildren(new Option(t('Select…','Kies…'),''),...commercialProof.map(proof=>
      new Option(proof.state+' · '+proof.sourceType+' · '+proof.observedAt.slice(0,10),proof.id)));
    if (selected) proofPicker.value=selected;
    showProof();
  } catch {}
}

async function recordProof(action) {
  const row=candidate(),identity=token,revision=sequence;
  if (!row || !identity) return;
  const fields=proofForm.elements;
  const body=action==='submit'?{action,candidate:row.id,sourceUrl:fields.source.value,sourceType:fields.type.value,
    observation:fields.observation.value,observedAt:fields.date.value}
    : {action,candidate:row.id,id:proofPicker.value,confirmed:true};
  try {
    const response=await fetch('/api/corroboration',{method:'POST',headers:{...authHeaders(identity),
      'Content-Type':'application/json'},body:JSON.stringify(body)});
    const result=await response.json();
    if (revision!==sequence || candidate()?.id!==row.id) return;
    if (!response.ok) {
      get('commercial-proof-detail').textContent=t('Evidence action unavailable','Bewyshandeling onbeskikbaar')+' ('+response.status+')';
      return;
    }
    if (action==='submit') { fields.source.value='';fields.observation.value=''; }
    await loadProof(row,result.id);
  } catch {
    if (revision===sequence) get('commercial-proof-detail').textContent=t('Evidence action unavailable','Bewyshandeling onbeskikbaar');
  }
}
proofPicker.addEventListener('change',showProof);
proofForm.addEventListener('submit',event=>{event.preventDefault();recordProof('submit');});
for (const action of ['accept','reject']) get('commercial-proof-'+action).addEventListener('click',()=>{
  if (window.confirm(t('Record this evidence decision?','Teken hierdie bewysbesluit aan?'))) recordProof(action);
});

function clearCommercial() {
  commercialData=null;
  get('commercial').hidden=true;
  commercialPicker.replaceChildren();
  commercialProof=[];
  proofPicker.replaceChildren();
  proofForm.reset();
  get('commercial-corroboration').open=false;
  showProof();
  for (const id of ['commercial-evidence','commercial-url']) get(id).value='';
  for (const id of ['commercial-confirm','commercial-permission']) get(id).checked=false;
  for (const id of ['commercial-metrics','commercial-current','commercial-result','commercial-message']) get(id).textContent='';
}
function candidate() { return commercialData?.candidates.find(row=>row.id===commercialPicker.value); }
function showCandidate() {
  const row=candidate();
  get('commercial-fact-editor').hidden=!row;
  get('commercial-corroboration').hidden=!row;
  proofForm.elements.date.value=new Date().toISOString().slice(0,10);
  loadProof(row);
  get('commercial-actions').hidden=!(row);
  get('commercial-source').hidden=!(row);
  get('commercial-demo').hidden=!(row?.workflow_id);
  get('commercial-workflow').hidden=!(row?.workflow_id);
  get('commercial-verify').disabled=Boolean(row?.workflow_id);
  get('commercial-audit').disabled=!row?.workflow_id;
  get('commercial-draft').disabled=!['designed','quoted','approved','onboarded','delivery-ready'].includes(row?.stage);
  get('commercial-accept').disabled=row?.draft_state!=='review';
  get('commercial-confirm').checked=false;
  get('commercial-permission').checked=false;
  get('commercial-date').value=new Date().toISOString().slice(0,10);
  get('commercial-result').textContent='';
  if (!row) {
    get('commercial-current').textContent=t('No listings are available for this workspace.','Geen inskrywings is vir hierdie werkruimte beskikbaar nie.');
    return;
  }
  get('commercial-source').href=row.source;
  get('commercial-current').textContent=[
    row.title,row.town,row.provider,new Date(row.captured_at*1000).toISOString().slice(0,10),
    row.website_listed?t('A website tag was recorded','’n Webwerfetiket is aangeteken'):t('No website tag in this listing','Geen webwerfetiket in dié inskrywing nie'),
    row.stage?stageText[row.stage]:t('Requires operator verification','Vereis operateurverifikasie'),
  ].join(' · ');
  get('commercial-result').textContent=[
    row.audit_state? t('Audit status: ','Metingstatus: ')+row.audit_state+'\n'+JSON.stringify(JSON.parse(row.audit),null,2):'',
    row.draft_state ? t('Draft status: ','Konsepstatus: ')+row.draft_state+'\n'+row.draft : '',
  ].filter(Boolean).join('\n\n');
}
async function loadCommercial(identity,revision,selected=commercialPicker.value) {
  try {
    const response=await fetch('/api/commercial',{headers:authHeaders(identity)});
    if (!response.ok||revision!==sequence) return;
    const data=await response.json();
    if (revision!==sequence) return;
    commercialData=data;
    get('commercial').hidden=false;
    commercialPicker.replaceChildren(...data.candidates.map(row=>new Option(row.town+' · '+row.title,row.id)));
    if (data.candidates.some(row=>row.id===selected)) commercialPicker.value=selected;
    const labels={discovered:t('Source listings','Broninskrywings'),verified:t('Verified opportunities','Geverifieerde geleenthede'),
      demonstrations:t('Reviewed demonstrations','Hersiene demonstrasies'),pending_quotes:t('Pending quotations','Hangende kwotasies'),
      approved:t('Customer approvals','Kliëntgoedkeurings'),projects:t('Onboarded projects','Aangeslote projekte'),follow_ups:t('Open follow-ups','Oop opvolgaksies')};
    get('commercial-metrics').textContent=[data.utcDate+' UTC',...Object.entries(labels).map(([key,label])=>label+': '+data.metrics[key]),
      t('Projected monthly service value: ','Voorspelde maandelikse dienswaarde: ')+money(data.recurringCents),
      ...data.daily.map(item=>item.action+': '+item.count)].join('\n');
    const policy=data.commercialPolicy;
    get('commercial-policy').textContent=policy ? [
      'Standing owner policy v'+policy.version+' · VAT '+policy.vat_status+' · R'+policy.labour_rate_zar_per_hour+'/hour',
      policy.payment_provider_policy+' · '+policy.market_scope+' · minimum margin '+(policy.minimum_net_margin_bps/100)+'%',
      'Minimum verified unrestricted reserve: $'+(policy.minimum_operating_reserve_usd_cents/100).toFixed(2),
      'Independent settlement verification and actual-cost reconciliation required.',
      'Tax reserve is internal only; VAT registration is unknown. No VAT invoice representation.',
    ].join('\n') : 'Commercial policy unavailable; quotation and outreach actions remain blocked.';
    showCandidate();
  } catch {}
}
commercialPicker.addEventListener('change',()=>{get('commercial-evidence').value='';get('commercial-url').value='';showCandidate();});
async function commercialAction(button,action) {
  if (!token) return;
  const identity=token,revision=sequence,row=candidate();
  button.disabled=true;
  get('commercial-message').textContent='';
  try {
    const response=await fetch('/api/commercial',{method:'POST',
      headers:{...authHeaders(identity),'Content-Type':'application/json'},body:JSON.stringify({
      action,id:row?.id,confirmed:get('commercial-confirm').checked,observedAt:get('commercial-date').value,
      evidence:get('commercial-evidence').value,url:get('commercial-url').value,permission:get('commercial-permission').checked,
      language:af?'af':'en',draft:row?.draft,
      corroborationId:commercialProof.find(item=>item.id===proofPicker.value&&item.state==='accepted')?.id,
    })});
    const data=await response.json();
    if (revision!==sequence) return;
    if (!response.ok) {
      get('commercial-message').textContent=t('Check the candidate evidence, approval or daily limit.','Gaan die kandidaatbewyse, goedkeuring of daaglikse limiet na.');
      return;
    }
    await loadCommercial(identity,revision,row?.id);
    if (data.workflow) await loadDelivery(identity,revision,data.workflow);
    if (revision!==sequence) return;
    get('commercial-message').textContent=Number.isInteger(data.added)?t('Records added: ','Rekords bygevoeg: ')+data.added:
      data.state==='unavailable'?t('Provider measurement is unavailable.','Verskaffermeting is onbeskikbaar.'):t('Recorded.','Aangeteken.');
  } catch { if (revision===sequence) get('commercial-message').textContent=t('Action unavailable.','Handeling onbeskikbaar.'); }
  finally { button.disabled=false;showCandidate(); }
}
for (const [id,action] of Object.entries({import:'import',follow:'follow-ups',verify:'verify',audit:'audit',draft:'draft',accept:'accept-draft'})) {
  get('commercial-'+id).addEventListener('click',event=>commercialAction(event.currentTarget,action));
}
get('commercial-refresh').addEventListener('click',()=>{if (token) loadCommercial(token,sequence);});
get('commercial-demo').addEventListener('click',()=>{
  const row=candidate();
  if (!row?.workflow_id) return;
  try {
    sessionStorage.setItem('prime8pixels-commercial-demo',JSON.stringify({template:row.template,name:row.title}));
    sessionStorage.setItem('prime8pixels-commercial-workflow',row.workflow_id);
    location.href=(af?'/af':'')+'/factory?demo='+encodeURIComponent(row.template)+'#main';
  } catch { get('commercial-message').textContent=t('Tab storage unavailable.','Oortjieberging onbeskikbaar.'); }
});
get('commercial-fact-editor').addEventListener('click',()=>{
  const row=candidate();
  if (row) vault.openBusiness(row.id);
});
get('commercial-workflow').addEventListener('click',()=>{
  const row=candidate();
  if (!row?.workflow_id||!token) return;
  loadDelivery(token,sequence,row.workflow_id);
  get('delivery').scrollIntoView();
});

// Infinity X private intelligence dashboard.
(() => {

 const form=document.getElementById(
  'infinity-access'
 );

 if(!form)return;

 const input=document.getElementById(
  'infinity-token'
 );

 const status=document.getElementById(
  'infinity-status'
 );

 const content=document.getElementById(
  'infinity-content'
 );

 const lock=document.getElementById(
  'infinity-lock'
 );

 let controller=null;
 let generation=0;

 const af=()=>(
  document.documentElement.lang==='af'
 );

 const language=(en,afrikaans)=>
  af()?afrikaans:en;

 const element=(tag,value)=>{

  const node=document.createElement(tag);

  node.textContent=String(value);

  return node;

 };

 const clear=()=>{

  generation++;

  controller?.abort();
  controller=null;

  input.value='';
  content.replaceChildren();
  content.hidden=true;

 };

 lock.addEventListener('click',()=>{

  clear();

  status.textContent=language(
   'Dashboard locked.',
   'Kontrolesentrum gesluit.'
  );

 });

 window.addEventListener('pagehide',clear);
 document.addEventListener('owner:signed-out',clear);

 const sections=[

  ['opportunities',
   'Opportunity Radar',
   'Geleentheidsradar'],

  ['research',
   'Research Intelligence',
   'Navorsingsintelligensie'],

  ['workforce',
   'AI Workforce',
   'KI-werkmag'],

  ['runs',
   'Orchestration Runs',
   'Orkestrasielopies'],

  ['tasks',
   'Specialist Tasks',
   'Spesialistake'],

  ['commercial',
   'Commercial Pipeline',
   'Kommersiële pyplyn'],

  ['drafts',
   'Proposal Drafts',
   'Konsepvoorstelle'],

  ['approvals',
   'Approval Centre',
   'Goedkeuringsentrum'],

  ['recovery',
   'Recovery Centre',
   'Herstelsentrum']

 ];

 function render(report){

  content.replaceChildren();

  const summary=document.createElement(
   'section'
  );

  summary.append(
   element('h3',language(
    'Operational overview',
    'Operasionele oorsig'
   ))
  );

  summary.append(
   element('p',
    language('Updated: ','Opgedateer: ')+
    report.observedAt
   )
  );

  content.append(summary);

  for(const [key,en,afrikaans] of sections){

   const section=document.createElement(
    'section'
   );

   const rows=Array.isArray(report[key])
    ?report[key]:[];

   const total=rows.reduce(
    (sum,row)=>sum+
     (Number(row.count)||0),0
   );

   section.append(
    element('h3',
     language(en,afrikaans)+' — '+total
    )
   );

   if(!rows.length){

    section.append(
     element('p',language(
      'No records available.',
      'Geen rekords beskikbaar nie.'
     ))
    );

   }else{

    const list=document.createElement('ul');

    for(const row of rows){

     const label=Object.entries(row)
      .filter(([key])=>key!=='count')
      .map(([key,value])=>
       key.replaceAll('_',' ')+
       ': '+String(value??'—')
      ).join(' · ');

     list.append(
      element('li',
       label+' — '+Number(row.count||0)
      )
     );

    }

    section.append(list);

   }

   content.append(section);

  }

  const controls=document.createElement(
   'section'
  );

  controls.append(
   element('h3',language(
    'System controls — read only',
    'Stelselbeheer — leesalleen'
   ))
  );

  for(const [key,value] of Object.entries(
   report.controls??{}
  )){

   controls.append(
    element('p',
     key+': '+(
      value===true
       ?language('YES','JA')
       :language('NO','NEE')
     )
    )
   );

  }

  content.append(controls);

  const capacity=document.createElement(
   'section'
  );

  capacity.append(
   element('h3',language(
    'Operational capacity',
    'Operasionele kapasiteit'
   ))
  );

  const capacityLabels=[

   ['scheduledExecutionDailyLimit',
    'Scheduled execution limit per day',
    'Geskeduleerde uitvoerlimiet per dag'],

   ['scheduledAllocationDailyLimit',
    'Allocation limit per day',
    'Toewysingslimiet per dag'],

   ['recoveryDailyLimit',
    'Recovery limit per day',
    'Herstellimiet per dag'],

   ['tenantTaskCount',
    'Account tasks',
    'Rekeningtake'],

   ['tenantJobCount',
    'Account specialist jobs',
    'Rekeningspesialiswerk'],

   ['tenantPendingTasks',
    'Pending account tasks',
    'Hangende rekeningtake']

  ];

  for(const [key,en,afrikaans] of capacityLabels){

   capacity.append(
    element('p',
     language(en,afrikaans)+': '+
     String(report.capacity?.[key]??'—')
    )
   );

  }

  capacity.append(
   element('p',language(
    'Daily limits are configured global ceilings, not remaining quotas or guaranteed throughput.',
    'Daaglikse limiete is globale maksimums, nie oorblywende kwotas of gewaarborgde deurset nie.'
   ))
  );

  content.append(capacity);

  const operations=document.createElement(
   'section'
  );

  operations.append(
   element('h3',language(
    'Workflow control centre',
    'Werkvloeibeheersentrum'
   ))
  );

  const workflowId=document.createElement(
   'input'
  );

  workflowId.type='text';
  workflowId.placeholder=language(
   'Orchestration run UUID',
   'Orkestrasielopie UUID'
  );

  workflowId.setAttribute(
   'aria-label',
   workflowId.placeholder
  );

  workflowId.autocomplete='off';

  const credential=document.createElement(
   'input'
  );

  credential.type='password';
  credential.autocomplete='off';
  credential.maxLength=64;
  credential.hidden=token===ownerSession;

  credential.placeholder=language(
   'Operator access code',
   'Operateurskode'
  );

  credential.setAttribute(
   'aria-label',
   credential.placeholder
  );

  const confirmation=document.createElement(
   'input'
  );

  confirmation.type='checkbox';

  const confirmationLabel=document.createElement(
   'label'
  );

  confirmationLabel.append(
   confirmation,
   document.createTextNode(language(
    ' Confirm workflow state change',
    ' Bevestig werkvloeiverandering'
   ))
  );

  const result=document.createElement('pre');

  result.setAttribute('aria-live','polite');

  operations.append(
   workflowId,
   credential,
   confirmationLabel
  );

  let busy=false;

  async function execute(action){

   if(busy)return;

   const id=workflowId.value.trim();
   const access = token === ownerSession ? ownerSession : credential.value.trim();
   const confirmed=confirmation.checked;

   credential.value='';
   confirmation.checked=false;
   result.textContent='';

   if(
    !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id) ||
    access !== ownerSession && !/^[a-f0-9]{64}$/.test(access)
   ){

    result.textContent=language(
     'A valid run ID and owner access are required.',
     '’n Geldige lopie-ID en eienaartoegang word vereis.'
    );

    return;

   }

   if(action!=='inspect' && !confirmed){

    result.textContent=language(
     'Explicit confirmation required.',
     'Uitdruklike bevestiging vereis.'
    );

    return;

   }

   busy=true;

   const current=generation;

   try{

    const inspect=action==='inspect';

    const response=await fetch(
     inspect
      ?'/api/orchestration?id='+encodeURIComponent(id)
      :'/api/orchestration',
     {
      method:inspect?'GET':'POST',
      cache:'no-store',
      redirect:'error',
      credentials:'same-origin',

      headers:{
       ...authHeaders(access),
       Accept:'application/json',
       'Content-Type':'application/json'
      },

      ...(inspect?{}:{
       body:JSON.stringify({
        action,
        run:id,
        confirmed:true
       })
      })

     }
    );

    if(current!==generation)return;

    const data=await response.json();

    if(!response.ok){

     result.textContent=language(
      'Request rejected: ',
      'Versoek geweier: '
     )+response.status;

     return;

    }

    if (inspect && data.run?.id===id) {
     runInput.value=id;
     populateApprovalChoices(data);
    }

    result.textContent=JSON.stringify(
     data,null,2
    );

    status.textContent=language(
     'Request completed. Reload intelligence for updated totals.',
     'Versoek voltooi. Herlaai intelligensie vir nuwe totale.'
    );

   }catch{

    if(current!==generation)return;

    result.textContent=language(
     'Service unavailable.',
     'Diens onbeskikbaar.'
    );

   }finally{

    busy=false;

   }

  }

  for(const [action,en,afrikaans] of [

   ['inspect','Inspect workflow','Inspekteer werkvloei'],

   ['pause','Pause workflow','Onderbreek werkvloei'],

   ['resume','Resume workflow','Hervat werkvloei'],

   ['prepare-certification','Prepare next certification task','Berei volgende sertifiseringstaak voor']

  ]){

   const button=element(
    'button',
    language(en,afrikaans)
   );

   button.type='button';
   button.className='btn small';

   button.addEventListener(
    'click',
    ()=>execute(action)
   );

   operations.append(button);

  }

  operations.append(result);

  content.append(operations);

  const approval=document.createElement('section');

  approval.append(
   element('h3',language(
    'Specialist approval centre',
    'Spesialisgoedkeuringsentrum'
   ))
  );

  function approvalInput(label,type='text'){

   const wrapper=document.createElement('label');

   const input=document.createElement('input');

   input.type=type;
   input.autocomplete='off';

   wrapper.append(
    element('span',label),
    input
   );

   approval.append(wrapper);

   return input;

  }

  const runInput=approvalInput(
   language('Workflow UUID','Werkvloei UUID')
  );

  const evidenceInput=approvalInput(
   language('Evidence UUID','Bewys UUID')
  );

  const jobInput=approvalInput(
   language('Specialist job UUID','Spesialistaak UUID')
  );

  function approvalPicker(label,input) {
   const wrapper=document.createElement('label');
   const select=document.createElement('select');
   wrapper.hidden=true;
   wrapper.append(element('span',label),select);
   input.closest('label').before(wrapper);
   select.addEventListener('change',()=>{input.value=select.value;});
   return {select,wrapper,input};
  }

  const evidencePicker=approvalPicker(language('Select evidence','Kies bewys'),evidenceInput);
  const jobPicker=approvalPicker(language('Select specialist result','Kies spesialisresultaat'),jobInput);

  function populateApprovalChoices(data={}) {
   const entries=[
    [evidencePicker,data.evidence,'id'],
    [jobPicker,data.tasks,'specialist_job_id']
   ];
   for (const [picker,records,key] of entries) {
    const rows=Array.isArray(records)?records.filter(row=>validUUID(String(row[key]))):[];
    picker.select.replaceChildren(new Option(language('Select…','Kies…'),''),
     ...rows.map(row=>new Option([names[row.specialist] ?? row.specialist,row.state].join(' · '),row[key])));
    picker.select.value=rows.some(row=>row[key]===picker.input.value)?picker.input.value:'';
    picker.wrapper.hidden=!rows.length;
    picker.input.closest('label').hidden=Boolean(rows.length);
   }
  }

  const approvalToken=approvalInput(
   language('Operator code','Operateurskode'),
   'password'
  );

  approvalToken.maxLength=64;
  approvalToken.closest('label').hidden=token===ownerSession;

  const approvalConfirmed=approvalInput(
   language(
    'I explicitly authorize the selected action',
    'Ek magtig die gekose aksie uitdruklik'
   ),
   'checkbox'
  );

  const reconfirmed=approvalInput(
   language(
    'I have reviewed and reconfirmed the evidence',
    'Ek het die bewyse hersien en herbevestig'
   ),
   'checkbox'
  );

  const publicConsent=approvalInput(
   language(
    'I authorize eligible public information for AI processing',
    'Ek magtig geskikte openbare inligting vir KI-verwerking'
   ),
   'checkbox'
  );

  const approvalResult=document.createElement('pre');

  approvalResult.setAttribute(
   'aria-live','polite'
  );

  let approvalBusy=false;

  const validUUID=value=>
   /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);

  async function approvalAction(action){

   if(approvalBusy)return;

   const access = token === ownerSession ? ownerSession : approvalToken.value.trim();
   const run=runInput.value.trim();
   const evidence=evidenceInput.value.trim();
   const id=jobInput.value.trim();

   const confirmed=approvalConfirmed.checked;
   const evidenceReconfirmed=reconfirmed.checked;
   const consent=publicConsent.checked;

   approvalToken.value='';
   approvalConfirmed.checked=false;
   reconfirmed.checked=false;
   publicConsent.checked=false;

   approvalResult.textContent='';

   const specialist=action==='accept';

   if(
    access !== ownerSession && !/^[a-f0-9]{64}$/.test(access) ||
    !confirmed ||
    (specialist
     ?!validUUID(id)
     :!validUUID(run)||!validUUID(evidence))
   ){

    approvalResult.textContent=language(
     'Valid identifiers, owner access and confirmation are required.',
     'Geldige identifiseerders, eienaartoegang en bevestiging word vereis.'
    );

    return;

   }

   if(
    action==='renew-evidence' &&
    !evidenceReconfirmed
   ){

    approvalResult.textContent=language(
     'Evidence must be reviewed again before renewal.',
     'Bewyse moet voor hernuwing weer hersien word.'
    );

    return;

   }

   const body=specialist
    ?{
      action:'accept',
      id,
      confirmed:true
     }
    :{
      action,
      run,
      evidence,
      confirmed:true,
      evidenceReconfirmed,
      publicConsent:consent
     };

   approvalBusy=true;

   const current=generation;

   try{

    const response=await fetch(
     specialist
      ?'/api/specialists'
      :'/api/orchestration',
     {
      method:'POST',
      cache:'no-store',
      redirect:'error',
      credentials:'same-origin',

      headers:{
       ...authHeaders(access),
       Accept:'application/json',
       'Content-Type':'application/json'
      },

      body:JSON.stringify(body)

     }
    );

    const data=await response.json();

    if(current!==generation)return;

    approvalResult.textContent=
     'HTTP '+response.status+'\\n'+
     JSON.stringify(data,null,2);

   }catch{

    if(current!==generation)return;

    approvalResult.textContent=language(
     'Request outcome unknown. Inspect the current state before retrying.',
     'Versoekuitkoms onbekend. Inspekteer die huidige toestand voordat jy weer probeer.'
    );

   }finally{

    approvalBusy=false;

   }

  }

  for(const [action,en,afrikaans] of [

   ['approve-evidence',
    'Approve evidence',
    'Keur bewyse goed'],

   ['revoke-evidence',
    'Revoke evidence',
    'Herroep bewyse'],

   ['renew-evidence',
    'Renew approval',
    'Hernu goedkeuring'],

   ['accept',
    'Accept specialist result',
    'Aanvaar spesialisresultaat']

  ]){

   const button=element(
    'button',
    language(en,afrikaans)
   );

   button.type='button';
   button.className='btn small';

   button.addEventListener(
    'click',
    ()=>approvalAction(action)
   );

   approval.append(button);

  }

  approval.append(approvalResult);

  content.append(approval);

  const submission=document.createElement('section');

  submission.append(
   element('h3',language(
    'Specialist evidence submission',
    'Spesialisbewys indiening'
   ))
  );

  const specialistSelect=document.createElement('select');

  specialistSelect.setAttribute(
   'aria-label',
   language('Specialist','Spesialis')
  );

  const specialists=[
   'business_discovery',
   'lead_verification',
   'opportunity_scoring',
   'website_diagnostics',
   'competitor_research',
   'website_architecture',
   'brand_development',
   'ui_ux_design',
   'copywriting',
   'frontend_engineering',
   'backend_engineering',
   'seo_optimization',
   'accessibility',
   'performance_optimization',
   'security_review',
   'quality_assurance',
   'marketing_content',
   'growth_strategy',
   'sales_proposals',
   'project_management',
   'customer_support'
  ];

  for(const name of specialists){

   const option=element(
    'option',
    name.replaceAll('_',' ')
   );

   option.value=name;
   specialistSelect.append(option);

  }

  const evidenceNotes=document.createElement('textarea');

  evidenceNotes.maxLength=400;
  evidenceNotes.rows=5;

  evidenceNotes.placeholder=language(
   'Verified evidence and task instructions',
   'Geverifieerde bewyse en taakinstruksies'
  );

  evidenceNotes.setAttribute(
   'aria-label',
   evidenceNotes.placeholder
  );

  const evidenceSource=document.createElement('input');

  evidenceSource.type='url';
  evidenceSource.placeholder='https://';

  evidenceSource.setAttribute(
   'aria-label',
   language('Public source URL','Openbare bron URL')
  );

  const submissionStatus=document.createElement('pre');

  submissionStatus.setAttribute(
   'aria-live','polite'
  );

  const submitEvidence=element(
   'button',
   language(
    'Submit evidence for review',
    'Dien bewyse vir hersiening in'
   )
  );

  submitEvidence.type='button';
  submitEvidence.className='btn small';

  let submissionBusy=false;

  submitEvidence.addEventListener(
   'click',
   async()=>{

    if(submissionBusy)return;

    const run=runInput.value.trim();
    const access = token === ownerSession ? ownerSession : approvalToken.value.trim();
    const notes=evidenceNotes.value.trim();
    const source=evidenceSource.value.trim();
    const specialist=specialistSelect.value;
    const consent=publicConsent.checked;
    const confirmed=approvalConfirmed.checked;

    approvalToken.value='';
    approvalConfirmed.checked=false;
    publicConsent.checked=false;
    reconfirmed.checked=false;

    if(
     !validUUID(run) ||
     access !== ownerSession && !/^[a-f0-9]{64}$/.test(access) ||
     !specialists.includes(specialist) ||
     !notes ||
     notes.length>400 ||
     !confirmed
    ){

     submissionStatus.textContent=language(
      'Select a workflow, enter evidence and confirm with owner access.',
      'Kies ’n werkvloei, voer bewyse in en bevestig met eienaartoegang.'
     );

     return;

    }

    if(source){

     try{

      const url=new URL(source);

      if(
       url.protocol!=='https:' ||
       url.username ||
       url.password
      )throw new Error('Invalid source');

     }catch{

      submissionStatus.textContent=language(
       'A valid HTTPS source is required.',
       'Geldige HTTPS-bron word vereis.'
      );

      return;

     }

    }

    submissionBusy=true;
    submitEvidence.disabled=true;

    const current=generation;

    try{

     const response=await fetch(
      '/api/orchestration',
      {
       method:'POST',
       cache:'no-store',
       redirect:'error',
       credentials:'same-origin',

       headers:{
        ...authHeaders(access),
        Accept:'application/json',
        'Content-Type':'application/json'
       },

       body:JSON.stringify({
        action:'submit-evidence',
        run,
        specialist,
        notes,
        ...(source?{source}:{}),
        publicConsent:consent,
        confirmed:true
       })

      }
     );

     const data=await response.json();

     if(current!==generation)return;

     submissionStatus.textContent=
      'HTTP '+response.status+'\\n'+
      JSON.stringify(data,null,2);

     if(response.ok){

      evidenceNotes.value='';
      evidenceSource.value='';

     }

    }catch{

     if(current!==generation)return;

     submissionStatus.textContent=language(
      'Outcome unknown. Inspect workflow before retrying.',
      'Uitkoms onbekend. Inspekteer werkvloei voor herhaling.'
     );

    }finally{

     submissionBusy=false;
     submitEvidence.disabled=false;

    }

   }
  );

  submission.append(
   element('p',language(
    'Select the workflow and confirm the action above. Submission does not approve evidence.',
    'Kies die werkvloei en bevestig die aksie hierbo. Indiening keur nie bewyse goed nie.'
   )),
   specialistSelect,
   evidenceNotes,
   evidenceSource,
   submitEvidence,
   submissionStatus
  );

  content.append(submission);


  const selector=document.createElement('section');

  selector.append(
   element('h3',language(
    'Workflow directory',
    'Werkvloeigids'
   ))
  );

  const directoryToken=document.createElement('input');

  directoryToken.type='password';
  directoryToken.autocomplete='off';
  directoryToken.maxLength=64;
  directoryToken.hidden=token===ownerSession;

  directoryToken.placeholder=language(
   'Operator access code',
   'Operateurskode'
  );

  directoryToken.setAttribute(
   'aria-label',
   directoryToken.placeholder
  );

  const directory=document.createElement('select');

  directory.setAttribute(
   'aria-label',
   language('Select workflow','Kies werkvloei')
  );

  const directoryStatus=document.createElement('output');

  directoryStatus.setAttribute(
   'aria-live','polite'
  );

  const loadDirectory=element(
   'button',
   language('Load workflows','Laai werkvloeie')
  );

  loadDirectory.type='button';
  loadDirectory.className='btn small';

  let directoryBusy=false;

  loadDirectory.addEventListener(
   'click',
   async()=>{

    if(directoryBusy)return;

    const access = token === ownerSession ? ownerSession : directoryToken.value.trim();

    directoryToken.value='';
    directory.replaceChildren();

    if(access !== ownerSession && !/^[a-f0-9]{64}$/.test(access)){

     directoryStatus.textContent=language(
      'Invalid operator code.',
      'Ongeldige operateurskode.'
     );

     return;

    }

    directoryBusy=true;
    loadDirectory.disabled=true;

    const current=generation;

    try{

     const response=await fetch(
      '/api/orchestration',
      {
       method:'GET',
       cache:'no-store',
       redirect:'error',
       credentials:'same-origin',

       headers:{
        ...authHeaders(access),
        Accept:'application/json'
       }

      }
     );

     if(!response.ok){
      throw new Error('Request rejected');
     }

     const data=await response.json();

     if(current!==generation)return;

     if(!Array.isArray(data.runs)){
      throw new Error('Invalid response');
     }

     const placeholder=element(
      'option',
      language(
       'Select a workflow',
       'Kies '+"’"+'n werkvloei'
      )
     );

     placeholder.value='';

     directory.append(placeholder);

     for(const run of data.runs){

      if(!validUUID(String(run.id)))continue;

      const option=element(
       'option',
       String(run.state)+' | '+
       String(run.language)+' | '+
       String(run.title ?? run.id)
      );

      option.value=run.id;

      directory.append(option);

     }

     directoryStatus.textContent=
      language(
       'Workflows loaded: ',
       'Werkvloeie gelaai: '
      )+String(directory.options.length-1);

    }catch{

     if(current!==generation)return;

     directory.replaceChildren();

     directoryStatus.textContent=language(
      'Directory unavailable.',
      'Gids onbeskikbaar.'
     );

    }finally{

     directoryBusy=false;
     loadDirectory.disabled=false;

    }

   }
  );

  directory.addEventListener(
   'change',
   ()=>{

    const id=directory.value;

    if(!validUUID(id))return;

    workflowId.value=id;
    runInput.value=id;

    evidenceInput.value='';
    jobInput.value='';
    populateApprovalChoices();
    evidenceNotes.value='';
    evidenceSource.value='';
    submissionStatus.textContent='';
    specialistSelect.selectedIndex=0;

    generation++;


    confirmation.checked=false;
    approvalConfirmed.checked=false;
    reconfirmed.checked=false;
    publicConsent.checked=false;

    credential.value='';
    approvalToken.value='';

    result.textContent='';
    approvalResult.textContent='';

    directoryStatus.textContent=language(
     'Workflow selected. Inspect before authorizing changes.',
     'Werkvloei gekies. Inspekteer voor veranderinge gemagtig word.'
    );

   }
  );

  selector.append(
   directoryToken,
   loadDirectory,
   directory,
   directoryStatus
  );

  content.insertBefore(
   selector,
   operations
  );





  content.append(
   element('p',language(
    'Outbound messaging, financial transactions and automatic publishing are disabled in this interface.',
    'Uitgaande boodskappe, finansiële transaksies en outomatiese publikasie is in hierdie koppelvlak gedeaktiveer.'
   ))
  );

  content.hidden=false;

 }

 form.addEventListener(
  'submit',
  async event=>{

   event.preventDefault();

   const access = token === ownerSession ? ownerSession : input.value.trim();

   clear();

   if(access !== ownerSession && !/^[a-f0-9]{64}$/.test(access)){

    status.textContent=language(
     'Invalid operator code.',
     'Ongeldige operateurskode.'
    );

    return;

   }

   const current=++generation;

   controller=new AbortController();

   status.textContent=language(
    'Loading intelligence...',
    'Laai intelligensie...'
   );

   try{

    const response=await fetch(
     '/api/infinity',
     {
      method:'GET',
      cache:'no-store',
      credentials:'same-origin',
      redirect:'error',
      signal:controller.signal,
      headers:{
       ...authHeaders(access),
       Accept:'application/json'
      }
     }
    );

    if(!response.ok){

     throw new Error(
      'Request rejected'
     );

    }

    const report=await response.json();

    if(current!==generation)return;

    if(
     report.version!=='infinity-x-v2' ||
     report.boundaries?.readOnly!==true
    ){

     throw new Error(
      'Invalid response'
     );

    }

    render(report);

    status.textContent=language(
     'Intelligence loaded.',
     'Intelligensie gelaai.'
    );

   }catch{

    if(current!==generation)return;

    content.replaceChildren();
    content.hidden=true;

    status.textContent=language(
     'Access denied or service unavailable.',
     'Toegang geweier of diens onbeskikbaar.'
    );

   }finally{

    if(current===generation){

     controller=null;

    }

   }

  }
 );

})();

void setupOwnerLogin({
  async signedIn() {
    signOut();
    token = ownerSession;
    await load(token, sequence);
  },
  signedOut() {
    signOut();
    document.dispatchEvent(new Event('owner:signed-out'));
  },
});
