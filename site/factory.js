import { demoValues } from '/demos.mjs';
import { renderWebsite, styles, colorInk } from '/factory-model.mjs';

const get = id => document.getElementById(id);
const af = document.documentElement.lang === 'af-ZA';
const t = (en, other) => af ? other : en;
const form = get('factory-form');
const frame = get('factory-preview');
const status = get('factory-status');
const history = get('factory-history');
const versions = [];
let active;
let logo = '';
let gallery = [];
let plain = false;

if (af) frame.title = frame.dataset.afTitle;
function description() {
  return Object.fromEntries(new FormData(form));
}
function show() {
  frame.srcdoc = renderWebsite(active ?? {}, { plain, af, preview: true });
}
frame.addEventListener('load', () => {
  if (plain) return;
  const doc = frame.contentDocument;
  const color = /^#[0-9a-f]{6}$/i.test(active?.accent) ? active.accent : '#f3ff21';
  if (!doc || !frame.contentWindow.CSSStyleSheet) return;
  const sheet = new frame.contentWindow.CSSStyleSheet();
  sheet.replaceSync(':root{--accent:'+color+';--button-ink:'+colorInk(color)+'}'+styles);
  doc.adoptedStyleSheets = [sheet];
});
show();
function download(name, value, mime) {
  const url = URL.createObjectURL(new Blob([value], { type: mime }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function update() {
  active = { ...description(), logo, gallery: [...gallery] };
  show();
  for (const id of ['factory-source', 'factory-save', 'factory-quote']) get(id).disabled = false;
  status.textContent = t('Preview updated.', 'Voorskou opgedateer.');
}
form.addEventListener('submit', event => { event.preventDefault(); update(); });
get('factory-template').addEventListener('click', () => {
  const copy = {
    services: t('Describe your main service and how customers can get started.', 'Beskryf jou hoofdienst en hoe kliënte kan begin.'),
    retail: t('Describe the products you actually stock and how customers can enquire.', 'Beskryf die produkte wat jy werklik aanhou en hoe kliënte kan navraag doen.'),
    hospitality: t('Describe the stay and how guests can ask about dates.', 'Beskryf die verblyf en hoe gaste oor datums kan navraag doen.'),
    wellness: t('List the treatments you offer and how to request an appointment.', 'Lys die behandelings wat jy aanbied en hoe om ’n afspraak aan te vra.'),
  };
  form.elements.summary.value = copy[form.elements.industry.value];
  if (!form.elements.headline.value) form.elements.headline.value = form.elements.business.value;
  if (form.reportValidity()) update();
});
async function resize(file) {
  if (!file || file.size > 2 * 1024 * 1024 || !/^image\/(png|jpeg|webp)$/.test(file.type)) throw Error();
  const img = await createImageBitmap(file);
  try {
    if (img.width * img.height > 16000000) throw Error();
    const canvas = document.createElement('canvas');
    const factor = Math.min(1, 720 / Math.max(img.width, img.height));
    canvas.width = Math.max(1, Math.round(img.width * factor));
    canvas.height = Math.max(1, Math.round(img.height * factor));
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/webp', .78);
  } finally { img.close(); }
}
let imageChange = 0;
for (const id of ['factory-logo', 'factory-gallery']) {
  get(id).addEventListener('change', async event => {
    const files = Array.from(event.currentTarget.files);
    const revision = ++imageChange;
    try {
      if (files.length > (id === 'factory-logo' ? 1 : 3)) throw Error();
      const images = await Promise.all(files.map(resize));
      if (revision !== imageChange) return;
      if (id === 'factory-logo') logo = images[0] ?? '';
      else gallery = images;
      if (active) update();
    } catch {
      if (revision === imageChange) status.textContent = t('Choose supported images within the size and count limits.', 'Kies ondersteunde beelde binne die grootte- en aantalperke.');
    }
  });
}
for (const [id, value] of [['preview-mobile', true], ['preview-desktop', false]]) {
  get(id).addEventListener('click', () => {
    frame.classList.toggle('phone', value);
    get('preview-mobile').setAttribute('aria-pressed', String(value));
    get('preview-desktop').setAttribute('aria-pressed', String(!value));
  });
}
get('preview-before').addEventListener('click', event => {
  plain = !plain;
  event.currentTarget.setAttribute('aria-pressed', String(plain));
  show();
});
get('factory-save').addEventListener('click', () => {
  if (!active) return;
  versions.unshift(structuredClone(active));
  versions.splice(8);
  history.replaceChildren(...versions.map((version, i) => new Option(
    (i + 1) + ' · ' + version.business + ' · ' + version.layout, String(i))));
  history.disabled = false;
  get('factory-restore').disabled = false;
});
get('factory-restore').addEventListener('click', () => {
  const snapshot = versions[Number(history.value)];
  if (!snapshot) return;
  imageChange++;
  for (const [key, value] of Object.entries(snapshot)) {
    if (key !== 'logo' && key !== 'gallery') form.elements[key].value = value;
  }
  logo = snapshot.logo;
  gallery = [...snapshot.gallery];
  get('factory-logo').value = '';
  get('factory-gallery').value = '';
  update();
});
get('factory-source').addEventListener('click', () => {
  if (active) download('index.html', renderWebsite(active, { af }), 'text/html;charset=utf-8');
});
get('factory-quote').addEventListener('click', async () => {
  if (!active) return;
  try {
    const project = JSON.parse(sessionStorage.getItem('prime8pixels-delivery-draft') || '{}');
    const source = renderWebsite(active, { af });
    const buffer = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source));
    const sourceHash = Array.from(new Uint8Array(buffer), byte=>byte.toString(16).padStart(2,'0')).join('');
    sessionStorage.setItem('prime8pixels-delivery-artifact', sourceHash);
    sessionStorage.setItem('prime8pixels-delivery-draft', JSON.stringify({ ...project, title: active.business }));
    sessionStorage.setItem('prime8pixels-concept', [active.business, active.headline, active.summary, active.items].filter(Boolean).join('\n'));
  } catch {
    status.textContent = t('Tab storage is unavailable. Download the source to retain it.', 'Oortjieberging is onbeskikbaar. Laai die bron af om dit te behou.');
    return;
  }
  location.href = t('/#quote', '/af/#quote');
});
get('marketing-build').addEventListener('click', () => {
  const { business, summary, items } = description();
  if (!business.trim()) { form.elements.business.focus(); return; }
  const opening = business.trim() + '\n' + summary.trim();
  const action = t('Contact us for details.', 'Kontak ons vir besonderhede.');
  const drafts = {
    facebook: [opening, action],
    instagram: [opening, items.split('\n').filter(Boolean).slice(0, 3).join(' · '), action],
    short: [t('[Opening shot] Introduce the business.', '[Openingskoot] Stel die onderneming bekend.'), opening, t('[Closing shot] Show how to enquire.', '[Slotskoot] Wys hoe om navraag te doen.')],
    poster: [business.trim().toUpperCase(), summary.trim(), action],
    launch: [t('Website launch announcement', 'Webwerf-bekendstelling'), opening, t('[Insert approved launch date and live URL]', '[Voeg goedgekeurde datum en lewendige URL in]')],
    seo: [opening, t('Outline: customer question, verified answer, practical next step, contact details.', 'Raamwerk: kliëntevraag, geverifieerde antwoord, praktiese volgende stap, kontakbesonderhede.')],
    calendar: [opening, t('Week 1: Introduce the business.\nWeek 2: Explain a service.\nWeek 3: Answer a frequent question.\nWeek 4: Share an approved example.', 'Week 1: Stel die onderneming bekend.\nWeek 2: Verduidelik ’n diens.\nWeek 3: Beantwoord ’n algemene vraag.\nWeek 4: Deel ’n goedgekeurde voorbeeld.')],
    description: [opening],
  };
  get('marketing-copy').value = drafts[get('marketing-format').value].filter(Boolean).join('\n\n');
});
get('marketing-export').addEventListener('click', () => {
  if (get('marketing-copy').value.trim()) download('prime8pixels-marketing-draft.txt', get('marketing-copy').value, 'text/plain;charset=utf-8');
});

async function setupPrimeDraft() {
  try {
    const statusResponse = await fetch('/api/prime');
    if (!statusResponse.ok || !(await statusResponse.json()).enabled) return;
  } catch { return; }
  get('factory-ai').hidden = false;
  get('factory-prime-link').hidden = false;
  const button = get('factory-ai-draft');
  button.addEventListener('click', async () => {
    const { business, industry, summary } = description();
    if (!get('factory-ai-consent').checked || !business.trim() || summary.trim().length < 8) {
      status.textContent = t('Enter a public description and explicitly allow a PRIME draft.', 'Gee ’n openbare beskrywing en laat ’n PRIME-konsep uitdruklik toe.');
      return;
    }
    button.disabled = true;
    try {
      const response = await fetch('/api/prime', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({task:'concept',lang:af?'af':'en',format:'structured',consent:true,
          prompt:`Business: ${business}. Industry: ${industry}. Public description: ${summary}`}),
      });
      if (!response.ok) throw Error();
      const { draft } = await response.json();
      form.elements.headline.value = draft.headline;
      form.elements.summary.value = draft.draft.slice(0,320);
      update();
      status.textContent = t('PRIME draft. Review it and confirm these assumptions before use: ', 'PRIME-konsep. Hersien dit en bevestig dié aannames voor gebruik: ') +
        (draft.assumptions.join(' · ') || t('Verify the facts in the draft.', 'Bevestig die feite in die konsep.'));
    } catch {
      status.textContent = t('PRIME is unavailable. The local template and export still work.', 'PRIME is onbeskikbaar. Die plaaslike sjabloon en aflaai werk steeds.');
    } finally { button.disabled = false; }
  });
}
setupPrimeDraft();

try {
  const transfer=JSON.parse(sessionStorage.getItem('prime8pixels-industry-draft')||'null');
  if (transfer) {
    sessionStorage.removeItem('prime8pixels-industry-draft');
    for (const [key,limit] of [['business',70],['headline',100],['summary',320]]) {
      if (typeof transfer[key]==='string') form.elements[key].value=transfer[key].slice(0,limit);
    }
    if (['services','retail','hospitality','wellness'].includes(transfer.industry)) form.elements.industry.value=transfer.industry;
    if (/^#[0-9a-f]{6}$/i.test(transfer.accent)) form.elements.accent.value=transfer.accent;
    if (form.checkValidity()) update();
  }
} catch {}

const templateId=new URLSearchParams(location.search).get('demo');
if (templateId) {
  let privateName='';
  try {
    const transfer=JSON.parse(sessionStorage.getItem('prime8pixels-commercial-demo')||'null');
    if (transfer?.template===templateId && typeof transfer.name==='string') privateName=transfer.name;
    sessionStorage.removeItem('prime8pixels-commercial-demo');
  } catch {}
  const values=demoValues(templateId,af,privateName);
  if (values) {
    for (const [field,value] of Object.entries(values)) form.elements[field].value=value;
    update();
  }
}
