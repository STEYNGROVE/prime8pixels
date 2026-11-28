const byId = id => document.getElementById(id);
let af = false;
const message = (en, afr) => af ? afr : en;
const presets = {
  service: ['Fieldwork Studio', 'Make your next project happen', 'Tell us what you want to build and we’ll scope the work.', 'Request an estimate',
    'Maak jou volgende projek ’n werklikheid', 'Vertel ons wat jy wil bou en ons bepaal die omvang.', 'Vra vir ’n skatting'],
  salon: ['Glow Room', 'Make time for yourself', 'Explore treatments and find a time that suits you.', 'Try a booking',
    'Maak tyd vir jouself', 'Verken behandelings en kies ’n tyd wat jou pas.', 'Probeer ’n bespreking'],
  retail: ['Market Lane', 'Find something worth keeping', 'Discover a collection of everyday essentials.', 'Preview the cart',
    'Vind iets wat die moeite werd is', 'Ontdek ’n versameling alledaagse noodsaaklikhede.', 'Bekyk die mandjie'],
  hospitality: ['Mountain House', 'Take the scenic route', 'Explore a weekend stay and check sample availability.', 'Check sample dates',
    'Neem die mooi roete', 'Verken ’n naweekverblyf en kyk na voorbeelddatums.', 'Bekyk voorbeelddatums'],
};
const actions = {
  service: ['Demo: your estimate request would go to the project desk.', 'Demo: jou versoek sou na die projekspan gaan.'],
  salon: ['Demo: the next step would show booking times.', 'Demo: die volgende stap sou beskikbare tye wys.'],
  retail: ['Demo: one sample item would be added to the cart.', 'Demo: een voorbeelditem sou by die mandjie gevoeg word.'],
  hospitality: ['Demo: the next step would show available rooms and dates.', 'Demo: die volgende stap sou beskikbare kamers en datums wys.'],
};
const conceptFields = ['name', 'title', 'copy', 'cta'];
const conceptValues = () => conceptFields.map(key => byId('concept-' + key).value.trim());
function renderConcept() {
  const [name, title, copy, cta] = conceptValues();
  byId('preview-name').textContent = name;
  byId('preview-title').textContent = title;
  byId('preview-copy').textContent = copy;
  byId('preview-cta').textContent = cta || message('Preview action', 'Voorbeeldaksie');
  byId('preview-status').textContent = '';
}
function setPreset() {
  const [name, title, copy, cta, afTitle, afCopy, afCta] = presets[byId('industry').value];
  const values = af ? [name, afTitle, afCopy, afCta] : [name, title, copy, cta];
  values.forEach((value, index) => { byId('concept-' + conceptFields[index]).value = value; });
  renderConcept();
}
function saveText(filename, content) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const conceptText = () => conceptValues().join('\n');
byId('industry').addEventListener('change', setPreset);
conceptFields.forEach(key => byId('concept-' + key).addEventListener('input', renderConcept));
byId('preview-cta').addEventListener('click', () => {
  byId('preview-status').textContent = message(...actions[byId('industry').value]);
});
byId('concept-download').addEventListener('click', () => saveText('prime8pixels-concept.txt', conceptText()));
byId('concept-quote').addEventListener('click', () => {
  try {
    sessionStorage.setItem('prime8pixels-concept', conceptText());
  } catch {
    byId('preview-status').textContent = message('Tab storage is unavailable. Download the concept to keep it.', 'Oortjieberging is onbeskikbaar. Laai die konsep af om dit te behou.');
    return;
  }
  location.href = './#quote';
});

function updatePalette() {
  const palette = byId('palette').value;
  const preview = byId('preview-name').closest('.preview');
  preview.dataset.palette = palette;
  byId('swatches').dataset.palette = palette;
  const style = getComputedStyle(preview);
  const values = ['bg', 'ink', 'accent'].map(key => style.getPropertyValue('--preview-' + key).trim());
  const labels = af ? ['Agtergrond', 'Teks', 'Aksent'] : ['Background', 'Text', 'Accent'];
  byId('brand-values').textContent = labels.map((label, i) => label + ' ' + values[i]).join('\n');
}
byId('palette').addEventListener('change', updatePalette);
byId('brand-download').addEventListener('click', () => saveText('prime8pixels-brand.txt', byId('brand-values').textContent));

function updateGrowth() {
  const fields = ['visitors', 'conversion', 'sale', 'cost'].map(byId);
  if (fields.some(field => !field.validity.valid)) {
    byId('growth-output').textContent = message('Enter all four assumptions within the input ranges.', 'Vul al vier aannames binne die aangeduide perke in.');
    return;
  }
  const [visitors, conversion, sale, cost] = fields.map(field => field.valueAsNumber);
  const sales = visitors * conversion / 100;
  const revenue = sales * sale;
  const amount = value => 'R' + value.toLocaleString(af ? 'af-ZA' : 'en-ZA', { maximumFractionDigits: 2 });
  byId('growth-output').textContent = [
    message('Expected sales: ', 'Verwagte verkope: ') + sales.toLocaleString(af ? 'af-ZA' : 'en-ZA'),
    message('Revenue: ', 'Inkomste: ') + amount(revenue),
    message('Revenue less stated costs: ', 'Inkomste minus aangeduide koste: ') + amount(revenue - cost),
  ].join('\n');
}
['visitors', 'conversion', 'sale', 'cost'].forEach(id => byId(id).addEventListener('input', updateGrowth));

function list(container, items) {
  container.replaceChildren(...items.map(item => {
    const li = document.createElement('li');
    li.textContent = item;
    return li;
  }));
}
function diagnose() {
  const source = byId('source').value;
  const template = document.createElement('template');
  // Template content has no browsing context and is never inserted into the page.
  template.innerHTML = source;
  const page = template.content;
  const titles = [...page.querySelectorAll('title')].filter(title => title.textContent.trim());
  const missingAlt = page.querySelectorAll('img:not([alt])').length;
  const headings = page.querySelectorAll('h1').length;
  const viewport = [...page.querySelectorAll('meta[name]')].some(meta => meta.name.toLowerCase() === 'viewport' && /width\s*=\s*device-width/i.test(meta.content));
  list(byId('findings'), [
    message('Non-empty title elements: ', 'Nie-leë titelelemente: ') + titles.length,
    message('H1 elements: ', 'H1-elemente: ') + headings,
    message('Images missing an alt attribute: ', 'Prente sonder ’n alt-eienskap: ') + missingAlt,
    viewport ? message('Found a device-width viewport declaration.', '’n Toestelwydte-viewport is gevind.') : message('No device-width viewport declaration found.', 'Geen toestelwydte-viewport is gevind nie.'),
  ]);
}
byId('diagnostics').addEventListener('submit', event => {
  event.preventDefault();
  diagnose();
});
function showWorkflow() {
  const labels = {
    booking: ['Bookings desk', 'Besprekingspan'],
    pricing: ['Sales desk', 'Verkoopspan'],
    support: ['Support desk', 'Ondersteuningspan'],
  };
  list(byId('workflow'), [
    message('Route the enquiry to: ', 'Stuur die navraag na: ') + message(...labels[byId('enquiry').value]),
    message('Prepare a direct response to the enquiry.', 'Berei ’n regstreekse antwoord op die navraag voor.'),
    byId('consent').checked ? message('Record the opt-in and allow marketing follow-up.', 'Teken toestemming aan en laat opvolgbemarking toe.') : message('Skip marketing follow-up.', 'Slaan opvolgbemarking oor.'),
  ]);
}
byId('automation-run').addEventListener('click', showWorkflow);

const translations = [...document.querySelectorAll('[data-af]')].map(node => [node, node.textContent]);
const mascot = document.querySelector('.mascot');
const mascotAlt = mascot.alt;
byId('language').addEventListener('click', event => {
  af = !af;
  document.documentElement.lang = af ? 'af-ZA' : 'en-ZA';
  event.currentTarget.textContent = af ? 'English' : 'Afrikaans';
  event.currentTarget.lang = af ? 'en' : 'af';
  translations.forEach(([node, en]) => { node.textContent = message(en, node.dataset.af); });
  mascot.alt = message(mascotAlt, mascot.dataset.afAlt);
  renderConcept();
  updatePalette();
  updateGrowth();
  if (byId('findings').children.length) diagnose();
  if (byId('workflow').children.length) showWorkflow();
});
setPreset();
updatePalette();
updateGrowth();

async function setupPrime() {
  try {
    const response = await fetch('./api/prime');
    if (!response.ok || !(await response.json()).enabled) return;
  } catch {
    return;
  }
  byId('prime').hidden = false;
  const speak = byId('prime-speak');
  speak.hidden = !('speechSynthesis' in window);
  speak.addEventListener('click', () => {
    const utterance = new SpeechSynthesisUtterance(byId('prime-result').textContent);
    utterance.lang = document.documentElement.lang;
    const voice = speechSynthesis.getVoices().find(item => item.localService && item.lang.toLowerCase().startsWith(af ? 'af' : 'en'));
    if (!voice) return;
    utterance.voice = voice;
    speechSynthesis.cancel();
    speechSynthesis.speak(utterance);
  });
  byId('prime-form').addEventListener('submit', async event => {
    event.preventDefault();
    const button = event.currentTarget.querySelector('[type=submit]');
    button.disabled = true;
    const result = byId('prime-result');
    result.textContent = message('Contacting PRIME…', 'Koppel aan PRIME…');
    try {
      const response = await fetch('./api/prime', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ task: byId('prime-task').value, prompt: byId('prime-question').value, consent: byId('prime-consent').checked, lang: af ? 'af' : 'en' }),
      });
      if (response.status === 429) {
        result.textContent = message('Usage limit reached. Try later or use the studio tools.', 'Gebruikslimiet bereik. Probeer later of gebruik die ateljeegereedskap.');
        return;
      }
      if (!response.ok) throw new Error();
      result.textContent = (await response.json()).answer;
    } catch {
      result.textContent = message('PRIME is unavailable. The studio tools still work locally.', 'PRIME is onbeskikbaar. Die ateljeegereedskap werk steeds plaaslik.');
    } finally {
      button.disabled = false;
    }
  });
}
setupPrime();

async function setupAccountFeatures() {
  let features;
  try {
    const response = await fetch('./api/features');
    if (!response.ok) return;
    features = await response.json();
  } catch {
    return;
  }
  byId('portal').hidden = !features.portal;
  byId('updates').hidden = !features.crm;
}
let portalRequest;
byId('portal-clear').addEventListener('click', () => {
  portalRequest?.abort();
  byId('portal-form').reset();
  byId('portal-results').replaceChildren();
});
byId('portal-form').addEventListener('submit', async event => {
  event.preventDefault();
  portalRequest?.abort();
  const controller = new AbortController();
  portalRequest = controller;
  const results = byId('portal-results');
  const token = byId('portal-token').value;
  byId('portal-token').value = '';
  results.replaceChildren();
  try {
    const response = await fetch('./api/projects', {
      headers: { Authorization: 'Bearer ' + token },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error();
    const { projects } = await response.json();
    if (controller.signal.aborted) return;
    list(results, projects.length ? projects.map(item => [item.title, item.status, item.next_step].join(' · '))
      : [message('No projects are visible for this access code.', 'Geen projekte is vir dié toegangskode sigbaar nie.')]);
  } catch {
    if (!controller.signal.aborted) list(results, [message('Projects are unavailable. Check your access code.', 'Projekte is onbeskikbaar. Gaan jou toegangskode na.')]);
  }
});
byId('updates-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button');
  button.disabled = true;
  const status = byId('updates-status');
  try {
    const response = await fetch('./api/leads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: byId('updates-email').value, consent: byId('updates-consent').checked, notice: '2026-11-infinity-x-email-opt-in' }),
    });
    if (!response.ok) throw new Error();
    status.textContent = message('Your opt-in was received.', 'Jou toestemming is ontvang.');
    form.reset();
  } catch {
    status.textContent = message('Opt-in could not be saved. Try again later.', 'Toestemming kon nie gestoor word nie. Probeer later weer.');
  } finally {
    button.disabled = false;
  }
});
setupAccountFeatures();
