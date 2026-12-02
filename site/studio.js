const byId = id => document.getElementById(id);
let af = isAfrikaans;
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
const demoOptions = {
  salon: [['Morning appointment', 'Oggendafspraak'], ['Afternoon appointment', 'Middagafspraak']],
  hospitality: [['Friday night', 'Vrydagaand'], ['Saturday night', 'Saterdagaand']],
  service: [['New website', 'Nuwe webwerf'], ['Website refresh', 'Webwerfvernuwing']],
};
let cartCount = 0;
const conceptFields = ['name', 'title', 'copy', 'cta'];
const conceptValues = () => conceptFields.map(key => byId('concept-' + key).value.trim());
function renderConcept() {
  const [name, title, copy, cta] = conceptValues();
  byId('preview-name').textContent = name;
  byId('preview-title').textContent = title;
  byId('preview-copy').textContent = copy;
  byId('preview-cta').textContent = cta || message('Preview action', 'Voorbeeldaksie');
  byId('preview-status').textContent = '';
  byId('demo-steps').replaceChildren();
  byId('demo-steps').hidden = true;
  cartCount = 0;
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
  const industry = byId('industry').value;
  const status = byId('preview-status');
  const steps = byId('demo-steps');
  steps.hidden = false;
  if (industry === 'retail') {
    const showCart = () => {
      status.textContent = message('Demo cart quantity: ', 'Demo-mandjiehoeveelheid: ') + cartCount;
    };
    if (!steps.childElementCount) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = message('Remove one', 'Verwyder een');
      remove.addEventListener('click', () => {
        cartCount = Math.max(0, cartCount - 1);
        showCart();
      });
      steps.append(remove);
    }
    cartCount++;
    showCart();
    return;
  }
  if (steps.childElementCount) {
    steps.firstElementChild.focus();
    return;
  }
  for (const option of demoOptions[industry]) {
    const choice = document.createElement('button');
    choice.type = 'button';
    choice.textContent = message(...option);
    choice.addEventListener('click', () => {
      status.textContent = message('Demo selection: ', 'Demokeuse: ') + message(...option);
    });
    steps.append(choice);
  }
  status.textContent = message('Choose an option in this demo.', 'Kies ’n opsie in hierdie demonstrasie.');
  steps.firstElementChild.focus();
});
byId('concept-download').addEventListener('click', () => saveText('prime8pixels-concept.txt', conceptText()));
byId('concept-quote').addEventListener('click', () => {
  try {
    sessionStorage.setItem('prime8pixels-concept', conceptText());
  } catch {
    byId('preview-status').textContent = message('Tab storage is unavailable. Download the concept to keep it.', 'Oortjieberging is onbeskikbaar. Laai die konsep af om dit te behou.');
    return;
  }
  location.href = (af ? '/af/' : '/') + '#quote';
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
  byId('growth-export').disabled=true;
  const fields = ['visitors', 'conversion', 'sale', 'cost'].map(byId);
  if (fields.some(field => !field.validity.valid)) {
    byId('growth-output').textContent = message('Enter all four assumptions within the input ranges.', 'Vul al vier aannames binne die aangeduide perke in.');
    return;
  }
  const [visitors, conversion, sale, cost] = fields.map(field => field.valueAsNumber);
  byId('growth-export').disabled=false;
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
  byId('automation-export').disabled=false;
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

const translations = [...document.querySelectorAll('[data-af]')].map(node => [node, node.dataset.en || node.textContent]);
const mascot = document.querySelector('.mascot');
const mascotAlt = 'prime8pixels neon monkey mascot';
byId('language').addEventListener('click', event => {
  const preset = presets[byId('industry').value];
  const prior = af ? [preset[0], ...preset.slice(4)] : preset.slice(0, 4);
  const isPreset = conceptValues().every((value, index) => value === prior[index]);
  af = !af;
  storeLanguage(af ? 'af' : 'en');
  document.documentElement.lang = af ? 'af-ZA' : 'en-ZA';
  document.querySelector('header nav').setAttribute('aria-label', message('Studio', 'Ateljee'));
  for (const link of document.querySelectorAll('[data-home]')) {
    link.href = (af ? '/af/' : '/') + (link.dataset.home || '');
  }
  for (const link of document.querySelectorAll('[data-local-route]')) {
    link.href = (af ? '/af' : '') + link.dataset.localRoute;
  }
  const pathname = location.pathname.endsWith('.html') ? 'studio.html' : 'studio';
  history.replaceState(null, '', (af ? '/af/' : '/') + pathname + location.hash);
  event.currentTarget.textContent = af ? 'English' : 'Afrikaans';
  event.currentTarget.lang = af ? 'en' : 'af';
  translations.forEach(([node, en]) => { node.textContent = message(en, node.dataset.af); });
  mascot.alt = message(mascotAlt, mascot.dataset.afAlt);
  if (isPreset) setPreset();
  else renderConcept();
  updatePalette();
  updateGrowth();
  if (byId('findings').children.length) diagnose();
  if (byId('workflow').children.length) showWorkflow();
});
setPreset();
updatePalette();
updateGrowth();

function bindLocalSpeech(button, getText) {
  if (!('speechSynthesis' in window)) return;
  function voice() {
    return speechSynthesis.getVoices().find(item => item.localService &&
      item.lang.toLowerCase().startsWith(af ? 'af' : 'en'));
  }
  const update = () => { button.hidden = !voice(); };
  speechSynthesis.addEventListener('voiceschanged', update);
  byId('language').addEventListener('click', update);
  update();
  button.addEventListener('click', () => {
    const text = getText().trim();
    const selectedVoice = voice();
    if (!text || !selectedVoice) return;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = document.documentElement.lang;
    utterance.voice = selectedVoice;
    speechSynthesis.cancel();
    speechSynthesis.speak(utterance);
  });
}
bindLocalSpeech(byId('concept-speak'), conceptText);

async function setupPrime() {
  try {
    const response = await fetch('/api/prime');
    if (!response.ok || !(await response.json()).enabled) return;
  } catch {
    return;
  }
  byId('prime').hidden = false;
  bindLocalSpeech(byId('prime-speak'), () => byId('prime-result').textContent);
  byId('prime-form').addEventListener('submit', async event => {
    event.preventDefault();
    const button = event.currentTarget.querySelector('[type=submit]');
    button.disabled = true;
    const result = byId('prime-result');
    result.textContent = message('Contacting PRIME…', 'Koppel aan PRIME…');
    try {
      const response = await fetch('/api/prime', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ task: byId('prime-task').value, prompt: byId('prime-question').value, consent: byId('prime-consent').checked, lang: af ? 'af' : 'en', format: 'structured' }),
      });
      if (response.status === 429) {
        result.textContent = message('Usage limit reached. Try later or use the studio tools.', 'Gebruikslimiet bereik. Probeer later of gebruik die ateljeegereedskap.');
        return;
      }
      if (!response.ok) throw new Error();
      const { draft } = await response.json();
      const text = [draft.headline, draft.draft, ...draft.recommendations.map(item => '• ' + item)];
      if (draft.assumptions.length) text.push(message('Assumptions to verify','Aannames om te bevestig') + ': ' + draft.assumptions.join(' · '));
      result.textContent = text.join('\n\n');
    } catch {
      result.textContent = message('PRIME is unavailable. The studio tools still work locally.', 'PRIME is onbeskikbaar. Die ateljeegereedskap werk steeds plaaslik.');
    } finally {
      button.disabled = false;
    }
  });
}
setupPrime();

let prospectOwnerSession = false;
async function setupAccountFeatures() {
  let features;
  try {
    const response = await fetch('/api/features');
    if (!response.ok) return;
    features = await response.json();
  } catch {
    return;
  }
  byId('portal').hidden = !features.portal;
  byId('updates').hidden = !features.crm;
  if (!features.prospects) return;
  const { getOwnerStatus, ownerWorkspace } = await import('/owner-browser.js');
  const owner = await getOwnerStatus();
  prospectOwnerSession = owner.signedIn === true;
  byId('prospect-save').hidden = byId('prospect-list').hidden = !owner.legacy && !prospectOwnerSession;
  byId('prospect-auth').hidden = !owner.legacy;
  const link = byId('prospect-owner-link');
  link.hidden = owner.legacy || prospectOwnerSession || owner.unavailable;
  link.href = ownerWorkspace(owner);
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
    const response = await fetch('/api/projects', {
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
    const response = await fetch('/api/leads', {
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

function bindDictation(button, field, status) {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition || !window.isSecureContext) return;
  button.hidden = false;
  let active;
  button.addEventListener('click', () => {
    if (active) {
      active.stop();
      return;
    }
    const approved = window.confirm(message(
      'Allow one short microphone session? Your browser may use its speech provider. prime8pixels receives only editable text when you choose to submit a question.',
      'Laat een kort mikrofoonsessie toe? Jou blaaier kan sy spraakdiens gebruik. prime8pixels ontvang slegs redigeerbare teks as jy ’n vraag indien.'
    ));
    if (!approved) return;
    const recognition = new Recognition();
    let error = false;
    recognition.lang = af ? 'af-ZA' : 'en-ZA';
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    const timer = setTimeout(() => recognition.abort(), 12000);
    const reset = () => {
      clearTimeout(timer);
      active = undefined;
      button.textContent = field.id === 'prime-question'
        ? message('Dictate question', 'Dikteer vraag') : message('Dictate headline', 'Dikteer opskrif');
    };
    recognition.onresult = event => {
      const transcript = event.results[0]?.[0]?.transcript?.trim();
      if (!transcript) return;
      field.value = transcript.slice(0, field.maxLength);
      field.dispatchEvent(new Event('input', { bubbles: true }));
      status.textContent = message('Review the transcribed text before using it.', 'Hersien die getranskribeerde teks voordat jy dit gebruik.');
    };
    recognition.onerror = () => {
      error = true;
      status.textContent = message('Speech input is unavailable. Type instead.', 'Spraakinvoer is onbeskikbaar. Tik eerder.');
    };
    recognition.onend = () => {
      if (!error && status.textContent === message('Listening…', 'Luister…')) {
        status.textContent = message('Listening ended. You can type instead.', 'Die luistersessie het geëindig. Jy kan eerder tik.');
      }
      reset();
    };
    active = recognition;
    try {
      recognition.start();
      button.textContent = message('Stop listening', 'Hou op luister');
      status.textContent = message('Listening…', 'Luister…');
    } catch {
      reset();
      status.textContent = message('Speech input is unavailable. Type instead.', 'Spraakinvoer is onbeskikbaar. Tik eerder.');
    }
  });
  window.addEventListener('pagehide', () => active?.abort());
}
bindDictation(byId('concept-mic'), byId('concept-title'), byId('concept-mic-status'));
bindDictation(byId('prime-mic'), byId('prime-question'), byId('prime-mic-status'));

function renderAudit(report) {
  const yn = value => value ? message('present', 'teenwoordig') : message('absent', 'afwesig');
  const lines = [report.url];
  if (report.source === 'edge') {
    if (report.labFailure) lines.push(message(
      'PageSpeed did not return a measured lab report. The results below are direct edge measurements.',
      'PageSpeed het geen gemete laboratoriumverslag teruggestuur nie. Die uitslae hieronder is direkte randmetings.'));
    lines.push(
      message('HTTP status: ', 'HTTP-status: ') + report.status,
      message('Edge request to response headers: ', 'Randversoek tot antwoordkoppe: ') + report.headerMs + ' ms',
      message('Redirects followed: ', 'Herverwysings gevolg: ') + report.redirects,
      ...Object.entries(report.headers).map(([name, present]) => name + ': ' + yn(present))
    );
    if (report.html) {
      const h = report.html;
      lines.push(
        message('HTML bytes inspected: ', 'HTML-grepe ondersoek: ') + report.bytes +
          (report.truncated ? message(' (partial)', ' (gedeeltelik)') : ''),
        message('Title elements: ', 'Titelelemente: ') + h.titles,
        message('Meta description: ', 'Metabeskrywing: ') + yn(h.description),
        message('Canonical link: ', 'Kanonieke skakel: ') + yn(h.canonical),
        message('H1 elements: ', 'H1-elemente: ') + h.headings,
        message('Images missing alt: ', 'Prente sonder alt: ') + h.missingAlt + ' / ' + h.images,
        message('HTML language: ', 'HTML-taal: ') + yn(h.language),
        message('Device-width viewport: ', 'Toestelwydte-viewport: ') + yn(h.viewport)
      );
    }
    for (const link of report.links || []) {
      lines.push(message('Internal link sample: ', 'Interne skakelsteekproef: ') + link.url + ' · ' +
        (link.status === null ? message('unavailable', 'onbeskikbaar') : 'HTTP ' + link.status));
    }
    lines.push(message('Page edge request. Timing and viewport checks do not measure browser rendering or field performance.', 'Randversoek vir bladsy. Tyd en viewportkontroles meet nie blaaierweergawe of werklike gebruikersprestasie nie.'));
  } else {
    const labels = {
      performance: message('Performance', 'Werkverrigting'), seo: 'SEO',
      accessibility: message('Accessibility', 'Toeganklikheid'), 'best-practices': message('Best practices', 'Beste praktyke'),
    };
    lines.push(message('PageSpeed Insights mobile lab run', 'PageSpeed Insights se mobiele laboratoriumtoets'));
    for (const [label, value] of Object.entries(report.scores)) lines.push(labels[label] + ': ' + value + '/100');
    for (const [label, value] of Object.entries(report.metrics)) lines.push(label + ': ' + value.toFixed(2) + (label.endsWith('shift') ? '' : ' ms'));
  }
  byId('audit-result').textContent = lines.join('\n');
}
let auditReport;
async function setupAudit() {
  let features;
  try {
    const response = await fetch('/api/audit');
    if (!response.ok) return;
    features = await response.json();
  } catch { return; }
  if (!features.enabled) return;
  const audit = byId('live-audit');
  audit.hidden = false;
  byId('audit-provider').hidden = !features.external;
  function updateScope() {
    byId('audit-scope').textContent = features.external
      ? message('prime8pixels and PIXELPUNK are checked directly. Other public URLs go to Google PageSpeed Insights.', 'prime8pixels en PIXELPUNK word direk getoets. Ander openbare URL’s gaan na Google PageSpeed Insights.')
      : message('Live checks are available for prime8pixels.pages.dev and pixelpunk.pages.dev. For other sites, paste authorised HTML below.', 'Lewendige kontroles is beskikbaar vir prime8pixels.pages.dev en pixelpunk.pages.dev. Plak gemagtigde HTML hieronder vir ander webwerwe.');
    if (auditReport) renderAudit(auditReport);
  }
  updateScope();
  byId('language').addEventListener('click', updateScope);
  audit.addEventListener('submit', async event => {
    event.preventDefault();
    const button = audit.querySelector('button');
    const output = byId('audit-result');
    auditReport = null;
    dispatchEvent(new CustomEvent('studio:audit', { detail: null }));
    button.disabled = true;
    output.textContent = message('Measuring…', 'Meet tans…');
    try {
      const response = await fetch('/api/audit', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: byId('audit-url').value, permission: byId('audit-permission').checked, mode: byId('audit-mode').value }),
      });
      if (response.status === 429) output.textContent = message('Daily audit limit reached.', 'Daaglikse toetslimiet bereik.');
      else if (response.status === 422) output.textContent = message('This host is outside the currently supported live scope.', 'Hierdie gasheer val buite die huidige omvang van lewendige kontroles.');
      else if (response.status === 400) output.textContent = message('Use an HTTPS page URL without credentials, a query or a fragment.', 'Gebruik ’n HTTPS-bladsy-URL sonder aanmeldbesonderhede, ’n navraag of ’n fragment.');
      else if (!response.ok) throw new Error();
      else {
        auditReport = await response.json();
        renderAudit(auditReport);
        dispatchEvent(new CustomEvent('studio:audit', { detail: auditReport }));
      }
    } catch {
      output.textContent = message('The page could not be measured. No audit result was recorded.', 'Die bladsy kon nie gemeet word nie. Geen toetsuitslag is aangeteken nie.');
    } finally {
      button.disabled = false;
    }
  });
}
setupAudit();

function reviewFields() {
  return Object.fromEntries(['name', 'source', 'evidence', 'opportunity'].map(key => [key, byId('research-' + key).value.trim()]));
}
byId('qualify').addEventListener('submit', event => {
  event.preventDefault();
  const { name, source, evidence, opportunity } = reviewFields();
  let url;
  try { url = new URL(source); } catch { return; }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || !name || !evidence || !opportunity) {
    byId('prospect-status').textContent = message('Enter a public HTTPS source and fill in each field.', 'Gee ’n openbare HTTPS-bron en voltooi elke veld.');
    return;
  }
  byId('concept-name').value = name.slice(0, 60);
  byId('concept-copy').value = opportunity.slice(0, 280);
  renderConcept();
  byId('outreach').value = message(
    `For review and approval only\n\nHello ${name},\n\nWhile reviewing ${url.href}, I noted: ${evidence}\n\nOne idea to consider: ${opportunity}\n\nWould you be interested in reviewing a sample concept?\n\nprime8pixels`,
    `Slegs vir hersiening en goedkeuring\n\nHallo ${name},\n\nToe ek ${url.href} nagegaan het, het ek die volgende opgemerk: ${evidence}\n\nEen idee om te oorweeg: ${opportunity}\n\nStel julle belang om ’n voorbeeldkonsep te sien?\n\nprime8pixels`
  );
  byId('outreach-label').hidden = false;
  byId('prospect-status').textContent = message('The editable concept and outreach draft are ready for review.', 'Die redigeerbare konsep en konsepboodskap is gereed vir hersiening.');
  dispatchEvent(new CustomEvent('studio:review', { detail: { name, source: url.href, evidence, opportunity } }));
});

async function setupDiscovery() {
  const form = byId('discover');
  try {
    const response = await fetch('/api/discover');
    if (!response.ok || !(await response.json()).enabled) return;
  } catch { return; }
  form.hidden = false;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = form.querySelector('button');
    const status = byId('discover-status');
    const results = byId('discover-results');
    results.replaceChildren();
    button.disabled = true;
    status.textContent = message('Checking OpenStreetMap…', 'Gaan OpenStreetMap na…');
    try {
      const response = await fetch('/api/discover', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category: byId('discover-category').value }),
      });
      if (response.status === 429) {
        status.textContent = message('Daily lookup limit reached.', 'Daaglikse soeklimiet bereik.');
        return;
      }
      if (!response.ok) throw new Error();
      const { entries, mode, verifiedAt } = await response.json();
      status.textContent = entries.length ? message('OpenStreetMap matches. Verify each listing independently.', 'OpenStreetMap-resultate. Bevestig elke inskrywing onafhanklik.')
        : message('No listings returned in this category and area.', 'Geen inskrywings in hierdie kategorie en gebied teruggestuur nie.');
      const sourceLabel = mode === 'regional' ? message('Central Bethlehem OSM extract', 'OSM-uittreksel vir sentraal-Bethlehem') :
        mode === 'live' ? message('Live provider', 'Lewendige verskaffer') : message('Cached provider results', 'Gebergde verskafferresultate');
      status.textContent += ' · ' + sourceLabel + ' · ' + new Date(verifiedAt * 1000).toISOString().slice(0, 10);
      for (const entry of entries) {
        const row = document.createElement('li');
        const select = document.createElement('button');
        select.type = 'button';
        select.textContent = entry.name;
        select.addEventListener('click', () => {
          byId('research-name').value = entry.name;
          byId('research-source').value = entry.source;
          byId('research-evidence').value = '';
          byId('research-opportunity').value = '';
          byId('research-reviewed').checked = false;
          dispatchEvent(new CustomEvent('studio:directory', { detail: { entry, verifiedAt } }));
          byId('research-evidence').focus();
        });
        const source = document.createElement('a');
        source.href = entry.source;
        source.textContent = message('Source', 'Bron');
        const finding = document.createTextNode(entry.websiteListed
          ? message(' · Website tag recorded · ', ' · Webwerfetiket aangeteken · ')
          : message(' · Listing has no website tag · ', ' · Inskrywing het geen webwerfetiket nie · '));
        row.append(select, finding, source);
        results.append(row);
      }
    } catch {
      status.textContent = message('The public source is unavailable. You can still record a verified source manually.', 'Die openbare bron is onbeskikbaar. Jy kan steeds ’n geverifieerde bron self aanteken.');
    } finally {
      button.disabled = false;
    }
  });
}
setupDiscovery();

const prospectHeaders = token => prospectOwnerSession ? {} : { Authorization: 'Bearer ' + token };
byId('prospect-save').addEventListener('click', async () => {
  if (!byId('qualify').reportValidity()) return;
  const status = byId('prospect-status');
  const token = byId('prospect-token').value.trim();
  byId('prospect-token').value = '';
  try {
    const response = await fetch('/api/prospects', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...prospectHeaders(token) },
      body: JSON.stringify({ ...reviewFields(), reviewed: byId('research-reviewed').checked,
        kind: byId('research-kind').value, observedAt: byId('research-date').value,
        confidence: byId('research-confidence').value === 'measured' ? 'observed' : byId('research-confidence').value }),
    });
    if (response.status === 409) status.textContent = message('This source is already in your CRM.', 'Hierdie bron is reeds in jou CRM.');
    else if (response.status === 401) status.textContent = message('Sign in to access the CRM.', 'Meld aan vir CRM-toegang.');
    else if (!response.ok) throw new Error();
    else status.textContent = message('Reviewed prospect saved in your CRM.', 'Hersiene vooruitsig is in jou CRM gestoor.');
  } catch {
    status.textContent = message('The prospect could not be saved.', 'Die vooruitsig kon nie gestoor word nie.');
  }
});

byId('prospect-list').addEventListener('click', async () => {
  const status = byId('prospect-status');
  const token = byId('prospect-token').value.trim();
  byId('prospect-token').value = '';
  byId('prospect-records').replaceChildren();
  try {
    const response = await fetch('/api/prospects', { headers: prospectHeaders(token) });
    if (!response.ok) throw new Error();
    const { prospects } = await response.json();
    list(byId('prospect-records'), prospects.map(row => [row.business_name, row.source_url, row.evidence, row.opportunity, row.observed_at, row.confidence].filter(Boolean).join(' · ')));
    status.textContent = prospects.length ? message('Saved prospects loaded.', 'Gestoorde vooruitsigte is gelaai.')
      : message('There are no saved prospects for this operator.', 'Daar is geen gestoorde vooruitsigte vir hierdie operateur nie.');
  } catch {
    status.textContent = message('Could not load records. Check your sign-in.', 'Kon nie inskrywings laai nie. Gaan jou aanmelding na.');
  }
});

byId('concept-factory').addEventListener('click',()=>{
  const [business,headline,summary]=conceptValues();
  const industry={service:'services',salon:'wellness',retail:'retail',hospitality:'hospitality'}[byId('industry').value];
  try {
    sessionStorage.setItem('prime8pixels-industry-draft',JSON.stringify({business,headline,summary,industry,accent:
      getComputedStyle(byId('preview-name').closest('.preview')).getPropertyValue('--preview-accent').trim()}));
    location.href=message('/factory','/af/factory');
  } catch {
    byId('preview-status').textContent=message('Tab storage is unavailable. Download the concept to keep it.','Oortjieberging is onbeskikbaar. Laai die konsep af om dit te behou.');
  }
});
byId('growth-export').addEventListener('click',()=>saveText('prime8pixels-growth-scenario.txt',[
  message('Scenario only, based on entered assumptions.','Slegs ’n scenario volgens ingevoerde aannames.'),
  ...['visitors','conversion','sale','cost'].map(id=>byId(id).parentElement.querySelector('span').textContent+': '+byId(id).value),
  byId('growth-output').textContent,
].join('\n')));
byId('automation-export').addEventListener('click',()=>saveText('prime8pixels-automation-review.txt',[
  message('Simulation review plan. No messages were sent.','Hersieningsplan vir simulasie. Geen boodskappe is gestuur nie.'),
  ...[...byId('workflow').querySelectorAll('li')].map(item=>item.textContent),
].join('\n')));
