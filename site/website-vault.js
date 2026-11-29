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
  hash.disabled = busy || !selection;
  get('preview').disabled = get('download').disabled = get('quality').disabled = busy || !artifact.value;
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

 async function invoke(params,body) {
  const token = getToken();
  const requestRevision = revision;
  const headers = {Authorization:'Bearer ' + token};
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch('/api/website-vault?' + new URLSearchParams(params),{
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
     (/^\d{3}$/.test(error.message) ? ' (' + error.message + ')' : '');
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
  options(artifact,[]);
  if (!run.value) return;
  const data = await (await invoke({run:run.value})).json();
  if (current !== revision) return;
  options(spec,data.specifications,row => 'v' + row.version + ' · ' + row.state,selectedSpec);
  options(artifact,data.artifacts.filter(row => row.specification_id && row.state !== 'archived'),
   row => 'v' + row.version + ' · ' + row.language + ' · ' + row.bytes + ' B',selectedArtifact);
  await loadSpecification(current);
 }

 get('refresh').addEventListener('click',task(async current => {
  const data = await (await invoke({view:'runs'})).json();
  if (current !== revision) return;
  options(run,data.runs,row => row.title + ' · ' + new Date(row.created_at * 1000).toLocaleDateString(),run.value);
  await loadRun(current);
 }));
 run.addEventListener('change',task(current => loadRun(current)));
 spec.addEventListener('change',task(loadSpecification));
 artifact.addEventListener('change',clearPreview);
 artifact.addEventListener('change',controls);
 hash.addEventListener('input',controls);
 get('create').addEventListener('click',task(async current => {
  const record = await (await invoke({},{action:'create',run:run.value})).json();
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
  const html = await (await invoke({id:artifact.value,view:'preview'})).text();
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
  const blob = await (await invoke({id:artifact.value,view:'download'})).blob();
  if (current !== revision) return;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'index.html';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),1000);
 }));

 return {
  reset() {
   revision++;
   busy = false;
   clearPreview();
   clearSpecification();
   options(run,[]);
   options(spec,[]);
   options(artifact,[]);
   status.textContent = '';
   document.getElementById('website-vault').hidden = true;
   controls();
  }
 };
}
