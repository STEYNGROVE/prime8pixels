import { authHeaders } from '/owner-browser.js';
import { createBusinessFactEditor } from '/business-fact-editor.js';

export function setupWebsiteVault(getToken,t) {
 const get = id => document.getElementById('vault-' + id);
 const run = get('run');
 const spec = get('spec');
 const artifact = get('artifact');
 const hash = get('hash');
 const details = get('details');
 const frame = get('frame');
 const qualityDetails = get('quality-details');
 const status = get('status');
 const business = get('business');
 const fact = get('fact');
 const packageFact = get('package-fact');
 const factHash = get('fact-hash');
 const factLog = get('fact-log');
 const factForm = get('fact-form');
 const factEditor = createBusinessFactEditor(get('fact-fields'),t);
 const reviews = [...document.querySelectorAll('[data-fact-review]')];
 const compareWith=get('compare-with');
 const artifactRecords=new Map();
 const runRecords=new Map();
 let factSelection;
 let privacyRequests=[];
 const privacyChoice=get('privacy-choice'),privacyHash=get('privacy-hash'),replacement=get('privacy-replacement');
 const privacyDetail=get('privacy-detail');
 const privacyActions=[...document.querySelectorAll('[data-privacy-action]')];
 const privacySelection=()=>privacyRequests.find(row=>row.id===privacyChoice.value);

 const pageNames={
  home:t('Home','Tuis'),about:t('About','Oor ons'),services:t('Services','Dienste'),
  products:t('Products','Produkte'),gallery:t('Gallery','Galery'),faq:t('FAQ','Vrae'),contact:t('Contact','Kontak')
 };
 get('page').replaceChildren(...Object.entries(pageNames).map(([id,name])=>new Option(name,id)));

 const actions = [...document.querySelectorAll('[data-vault-action]')];
 let selection;
 let revision = 0;
 let busy = false;

 function clearPreview() {
  frame.removeAttribute('srcdoc');
  frame.hidden = true;
  qualityDetails.hidden = true;
  qualityDetails.textContent = '';
 }

 function controls() {
  run.disabled = busy || run.options.length < 2;
  spec.disabled = busy || spec.options.length < 2;
  artifact.disabled = busy || artifact.options.length < 2;
  get('refresh').disabled = busy;
  get('create').disabled = busy || !run.value;
  business.disabled = busy || business.options.length<2;
  fact.disabled = busy || fact.options.length<2;
  packageFact.disabled = busy || packageFact.options.length<2;
  factHash.disabled = busy || !factSelection;
  factForm.querySelector('button').disabled=busy;
  get('privacy-impact').disabled=busy||!factSelection;
  get('privacy-request').disabled=busy||!factSelection;
  get('privacy-correct').disabled=busy||!factSelection||!replacement.value||replacement.value===fact.value;
  const selectedPrivacy=privacySelection();
  for (const button of privacyActions) {
   const action=button.dataset.privacyAction;
   const matched=selectedPrivacy && privacyHash.value===selectedPrivacy.sha256;
   const allowed=action==='verify'?selectedPrivacy?.state==='erased':
    action==='erase'?matched&&selectedPrivacy.state==='approved'&&selectedPrivacy.execute_after*1000<=Date.now():
     matched&&selectedPrivacy.state==='requested';
   button.disabled=busy||!allowed;
  }

  get('businesses').disabled=busy;
  const reviewStates={review:['approved','rejected'],approved:['revoked']};
  for (const button of reviews) {
   button.disabled=busy || !factSelection || factHash.value!==factSelection.sha256 ||
    !reviewStates[factSelection.state]?.includes(button.dataset.factReview);
  }
  const selected=artifactRecords.get(artifact.value);
  const visible=selected && selected.state!=='archived';
  get('page-picker').hidden=!visible || !selected.package_sha256;
  get('download').textContent=visible && selected.package_sha256?t('Download ZIP','Laai ZIP af'):t('Download HTML','Laai HTML af');
  get('archive').disabled=busy || !visible;
  get('delete').disabled=busy || !selected?.purge_after || selected.purge_after*1000>Date.now() || selected.state!=='archived';
  compareWith.disabled=busy || !visible || compareWith.options.length<2;
  get('compare').disabled=busy || !visible || !compareWith.value;

  hash.disabled = busy || !selection;
  get('preview').disabled = get('download').disabled = get('quality').disabled = busy || !visible;
  const allowed = {review:['approved','rejected'],approved:['revoked','generate']};
  for (const button of actions) {
   button.disabled = busy || !selection || hash.value !== selection.sha256 ||
    !allowed[selection.state]?.includes(button.dataset.vaultAction);
  }
 }

 function clearSpecification() {
  selection = null;
  hash.value = '';
  details.textContent = '';
  details.hidden = true;
 }

 function options(select, rows, label, selected) {
  select.replaceChildren(new Option(t('Select…','Kies…'),''),...rows.map(row => new Option(label(row),row.id)));
  if (selected && rows.some(row => row.id === selected)) select.value = selected;
 }

 async function invoke(params,body,endpoint='website-vault') {
  const token = getToken();
  const requestRevision = revision;
  const headers = {...authHeaders(token)};
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch('/api/'+endpoint+'?' + new URLSearchParams(params),{
   method:body ? 'POST' : 'GET', headers, body:body && JSON.stringify(body), cache:'no-store'
  });
  if (revision !== requestRevision || token !== getToken()) throw Error();
  if (!response.ok) throw Error(String(response.status));
  return response;
 }

 function task(operation) {
  return async () => {
   if (busy || !getToken()) return;
   busy = true;
   const current = revision;
   controls();
   status.textContent = t('Loading…','Laai tans…');
   try {
    await operation(current);
    if (current === revision) status.textContent = '';
   } catch (error) {
    if (current === revision) status.textContent = t('Vault request failed','Kluisversoek het misluk') +
     (error.message ? ' (' + error.message + ')' : '');
   } finally {
    if (current === revision) {
     busy = false;
     controls();
    }
   }
  };
 }

 async function loadSpecification(current) {
  clearSpecification();
  if (!spec.value) return;
  const record = await (await invoke({id:spec.value})).json();
  if (current !== revision) return;
  selection = record;
  details.textContent = JSON.stringify({
   sha256:record.sha256,state:record.state,plan:record.plan,events:record.events
  },null,2);
  details.hidden = false;
 }

 async function loadRun(current, selectedSpec, selectedArtifact) {
  clearPreview();
  clearSpecification();
  options(spec,[]);
  fillArtifacts([]);
  options(packageFact,[]);
  if (!run.value) return;
  const data = await (await invoke({run:run.value})).json();
  if (current !== revision) return;
  options(spec,data.specifications,row => 'v' + row.version + ' · ' + row.state,selectedSpec);
  fillArtifacts(data.artifacts.filter(row=>row.specification_id),selectedArtifact);
  const candidate=runRecords.get(run.value)?.candidate_id;
  if (candidate) {
   const profiles=await (await invoke({view:'facts',candidate})).json();
   if (current !== revision) return;
   options(packageFact,profiles.facts.filter(row=>row.state==='approved'),factLabel);
  }
  await loadSpecification(current);
 }

 get('refresh').addEventListener('click',task(async current => {
  const data = await (await invoke({view:'runs'})).json();
  if (current !== revision) return;
  runRecords.clear();
  for (const row of data.runs) runRecords.set(row.id,row);
  options(run,data.runs,row => row.title + ' · ' + new Date(row.created_at * 1000).toLocaleDateString(),run.value);
  await loadRun(current);
 }));
 run.addEventListener('change',task(current => loadRun(current)));
 spec.addEventListener('change',task(loadSpecification));
 artifact.addEventListener('change',()=>{clearPreview();fillComparison();});
 compareWith.addEventListener('change',controls);
 artifact.addEventListener('change',controls);
 hash.addEventListener('input',controls);
 get('create').addEventListener('click',task(async current => {
  const record = await (await invoke({},{action:'create',run:run.value,fact:packageFact.value || undefined,parent:selection?.id})).json();
  if (current === revision) await loadRun(current,record.id);
 }));
 for (const button of actions) {
  button.addEventListener('click',task(async current => {
   const action = button.dataset.vaultAction;
   const id = selection.id;
   const record = await (await invoke({},{action,id,sha256:hash.value})).json();
   if (current === revision) await loadRun(current,id,action === 'generate' ? record.id : undefined);
  }));
 }
 get('preview').addEventListener('click',task(async current => {
  clearPreview();
  const html = await (await invoke({id:artifact.value,view:'preview',lang:get('language').value,page:get('page').value})).text();
  if (current === revision) {
   frame.srcdoc = html;
   frame.hidden = false;
  }
 }));
 get('quality').addEventListener('click',task(async current => {
  clearPreview();
  const report = await (await invoke({id:artifact.value,view:'quality'})).json();
  if (current === revision) {
   qualityDetails.textContent = JSON.stringify(report.quality,null,2);
   qualityDetails.hidden = false;
  }
 }));
 get('download').addEventListener('click',task(async current => {
  const zip=Boolean(artifactRecords.get(artifact.value)?.package_sha256);
  const blob = await (await invoke({id:artifact.value,view:zip?'package':'download'})).blob();
  if (current !== revision) return;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = zip?'website.zip':'index.html';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),1000);
 }));

 const factLabel=row=>'v'+row.version+' · '+row.state+' · '+row.verified_on;

 function fillComparison() {
  options(compareWith,[...artifactRecords.values()].filter(row=>row.id!==artifact.value && row.state!=='archived'),
   row=>'v'+row.version);
 }

 function fillArtifacts(rows,selected) {
  artifactRecords.clear();
  for (const row of rows) artifactRecords.set(row.id,row);
  options(artifact,rows,row=>'v'+row.version+' · '+row.state+' · '+(row.package_sha256?'ZIP':row.language),selected);
  fillComparison();
 }

 async function loadFact(current) {
  const record=fact.value?await (await invoke({view:'fact',id:fact.value})).json():null;
  if (current!==revision) return;
  factSelection=record;
  factHash.value='';
  factLog.textContent=record?JSON.stringify({
   sha256:record.sha256,state:record.state,reviewedAt:record.reviewed_at,parent:record.parent_id,events:record.events
  },null,2):'';
  factLog.hidden=!record;
  factEditor.load(record);
 }

 async function loadFacts(current,selected) {
  options(fact,[]);
  options(replacement,[]);
  factForm.hidden=!business.value;
  if (business.value) {
   const {facts}=await (await invoke({view:'facts',candidate:business.value})).json();
   if (current!==revision) return;
   options(fact,facts,factLabel,selected);
   options(replacement,facts.filter(row=>row.state==='approved'),factLabel);
  }
  await loadFact(current);
 }

 async function refreshPackageFacts(current) {
  const candidate=runRecords.get(run.value)?.candidate_id;
  if (!candidate || candidate!==business.value) return;
  const {facts}=await (await invoke({view:'facts',candidate})).json();
  if (current===revision) options(packageFact,facts.filter(row=>row.state==='approved'),factLabel);
 }

 get('businesses').addEventListener('click',task(async current=>{
  const {businesses}=await (await invoke({view:'businesses'})).json();
  if (current!==revision) return;
  options(business,businesses,row=>[row.title,row.town].filter(Boolean).join(' · '),business.value);
  await loadFacts(current);
 }));
 business.addEventListener('change',task(current=>loadFacts(current)));
 fact.addEventListener('change',task(loadFact));
 factHash.addEventListener('input',controls);
 factForm.addEventListener('submit',event=>{
  event.preventDefault();
  task(async current=>{
   const payload=await factEditor.read();
   if (current!==revision) return;
   const record=await (await invoke({},{action:'save-facts',candidate:business.value,parent:fact.value || undefined,...payload})).json();
   if (current===revision) await loadFacts(current,record.id);
  })();
 });
 for (const button of reviews) button.addEventListener('click',task(async current=>{
  const id=factSelection.id;
  await invoke({},{action:'review-facts',id,sha256:factHash.value,state:button.dataset.factReview});
  if (current!==revision) return;
  await loadFacts(current,id);
  await refreshPackageFacts(current);
 }));
 get('compare').addEventListener('click',task(async current=>{
  clearPreview();
  const report=await (await invoke({id:artifact.value,view:'compare',against:compareWith.value})).json();
  if (current!==revision) return;
  qualityDetails.textContent=JSON.stringify(report,null,2);
  qualityDetails.hidden=false;
 }));
 for (const [id,action] of [['archive','archive'],['delete','delete-artifact']]) {
  get(id).addEventListener('click',task(async current=>{
   if (!window.confirm(id==='archive'?t('Archive this artifact?','Argiveer hierdie artefak?'):
    t('Permanently delete this archived artifact?','Verwyder hierdie argief permanent?'))) return;
   const selected=artifactRecords.get(artifact.value);
   await invoke({},{action,id:selected.id,sha256:selected.sha256});
   if (current===revision) await loadRun(current,selection?.id);
  }));
 }

 async function privacy(params,body) {
  return (await invoke(params,body,'privacy')).json();
 }

 function displayPrivacy(value) {
  privacyDetail.textContent=JSON.stringify(value,null,2);
  privacyDetail.hidden=false;
 }

 async function loadPrivacy(current,selected) {
  const {requests}=await privacy({view:'requests'});
  if (current!==revision) return;
  privacyRequests=requests;
  options(privacyChoice,requests,row=>row.kind+' · v'+row.fact_version+' · '+row.state,selected);
  privacyHash.value='';
 }

 privacyChoice.addEventListener('change',()=>{
  privacyHash.value='';
  const entry=privacySelection();
  if (entry) displayPrivacy(entry);
  else {privacyDetail.textContent='';privacyDetail.hidden=true;}
  controls();
 });
 for(const field of [privacyHash,replacement]) field.addEventListener('input',controls);
 get('privacy-load').addEventListener('click',task(current=>loadPrivacy(current)));
 get('privacy-impact').addEventListener('click',task(async current=>{
  const result=await privacy({fact:factSelection.id});
  if (current===revision) displayPrivacy(result);
 }));
 for(const [control,kind] of [['privacy-request','erasure'],['privacy-correct','correction']]) {
  get(control).addEventListener('click',task(async current=>{
   if (!window.confirm(t('Submit this privacy request for review?','Dien hierdie privaatheidsversoek vir hersiening in?'))) return;
   const record=await privacy({},{action:'request',confirmed:true,fact:factSelection.id,
    sha256:factSelection.sha256,kind,...(kind==='correction'&&{replacement:replacement.value})});
   if (current!==revision) return;
   get('privacy-panel').open=true;
   await loadPrivacy(current,record.id);
   if (current===revision) displayPrivacy(privacySelection());
  }));
 }
 for(const button of privacyActions) button.addEventListener('click',task(async current=>{
  const action=button.dataset.privacyAction;
  const record=privacySelection();
  if (action!=='verify' && !window.confirm(t('Confirm this privacy operation?','Bevestig hierdie privaatheidshandeling?'))) return;
  const result=action==='verify'?await privacy({view:'verify',fact:record.fact_id})
   : await privacy({},{action,confirmed:true,id:record.id,fact:record.fact_id,sha256:privacyHash.value});
  if (current!==revision) return;
  await loadPrivacy(current,record.id);
  if (current!==revision) return;
  displayPrivacy(result);
  if (action==='approve'||action==='erase') {
   await loadFacts(current);
   if (current===revision) await refreshPackageFacts(current);
  }
 }));
 get('privacy-ledger').addEventListener('click',task(async current=>{
  const result=await privacy({view:'ledger'});
  if (current!==revision) return;
  const url=URL.createObjectURL(new Blob([result.ledger],{type:'application/json'}));
  const link=document.createElement('a');
  link.href=url;
  link.download='erasure-ledger.json';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  displayPrivacy({sha256:result.sha256});
 }));

 return {
  openBusiness(candidate) {
   get('fact-panel').open=true;
   get('fact-panel').scrollIntoView();
   task(async current=>{
    const {businesses}=await (await invoke({view:'businesses'})).json();
    if (current!==revision) return;
    options(business,businesses,row=>[row.title,row.town].filter(Boolean).join(' · '),candidate);
    await loadFacts(current);
   })();
  },
  reset() {
   revision++;
   busy = false;
   clearPreview();
   clearSpecification();
   options(run,[]);
   options(spec,[]);
   fillArtifacts([]);
   runRecords.clear();
   options(business,[]);
   options(fact,[]);
   options(packageFact,[]);
   options(privacyChoice,[]);
   options(replacement,[]);
   privacyRequests=[];
   privacyHash.value='';
   privacyDetail.textContent='';
   privacyDetail.hidden=true;
   get('privacy-panel').open=false;
   factSelection=null;
   factHash.value='';
   factLog.textContent='';
   factLog.hidden=true;
   factEditor.load(null);
   factForm.hidden=true;
   get('fact-panel').open=false;
   status.textContent = '';
   document.getElementById('website-vault').hidden = true;
   controls();
  }
 };
}
