const get = id => document.getElementById(id);
const af = document.documentElement.lang === 'af-ZA';
const t = (en, other) => af ? other : en;
const money = cents => new Intl.NumberFormat(af ? 'af-ZA' : 'en-ZA', { style: 'currency', currency: 'ZAR' }).format(cents / 100);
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
  get('workspace-logout').hidden = false;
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
  const response = await fetch('/api/workspace', { headers: { Authorization: 'Bearer ' + identity } });
  if (!response.ok) throw Error();
  const data = await response.json();
  if (revision === sequence) render(data);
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
  clearEditor();
  for (const id of ['workspace-overview','workspace-edit','workspace-records','workspace-logout']) get(id).hidden = true;
  for (const id of ['workspace-list','workspace-audit','workspace-health','workspace-totals','workspace-status','workspace-save-status','forecast']) get(id).textContent = '';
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
      method:'POST', headers:{Authorization:'Bearer '+identity,'Content-Type':'application/json'}, body:JSON.stringify(body),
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
