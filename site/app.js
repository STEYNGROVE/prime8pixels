import { extras as pricedExtras, calculateQuote } from '/pricing.mjs';

const businessEmail = "prim8pixels777@gmail.com";

const extras = pricedExtras.map(item => ({ ...item, label: localeText(item.en, item.af) }));

const packageSelect = document.querySelector('#package');
const setup = document.querySelector('#setup');
const monthly = document.querySelector('#monthly');
const form = document.querySelector('#lead');
const whatsappQuote = document.querySelector('#whatsapp-quote');
const whatsappContact = whatsappQuote.href;
const emailQuote = document.querySelector('#email-quote');
const money = amount => 'R' + amount.toLocaleString('en-ZA').replace(/\s/g, ',');

function updateQuote() {
  const selectedExtras = extras.filter(extra => document.getElementById(extra.id).checked);
  const price = calculateQuote(Number(packageSelect.value), selectedExtras.map(extra => extra.id));
  setup.textContent = money(price.setup);
  monthly.textContent = money(price.monthly);
  const quote = [
    localeText('Package: ', 'Pakket: ') + packageSelect.selectedOptions[0].textContent,
    localeText('Extras: ', 'Byvoegings: ') + (selectedExtras.map(extra => extra.label + ' (+' + money(extra.price) + ')').join(', ') || localeText('None', 'Geen')),
    localeText('Estimated once-off setup: ', 'Geskatte eenmalige opstelling: ') + setup.textContent,
    localeText('Estimated monthly: ', 'Geskat per maand: ') + monthly.textContent,
  ];
  const requested = [...document.querySelectorAll('[name=scope-service]:checked')].map(input => input.value);
  if (requested.length) quote.push(localeText('Separate scope requested: ', 'Afsonderlike omvang aangevra: ') + requested.join(', '));
  const message = [
    localeText('Hi prime8pixels! I’d like a written quote for this project.', 'Hallo prime8pixels! Ek wil graag ’n skriftelike kwotasie vir hierdie projek aanvra.'),
    '',
    ...quote,
  ].join('\n');
  const subject = localeText('Written quote request', 'Versoek om skriftelike kwotasie');
  emailQuote.href = 'mailto:' + businessEmail + '?subject=' + encodeURIComponent(subject)
    + '&body=' + encodeURIComponent(message.replaceAll('\n', '\r\n'));
  whatsappQuote.href = whatsappContact + '?text=' + encodeURIComponent(message);
  return quote;
}

document.querySelector('#quote').addEventListener('change', updateQuote);
window.addEventListener('pageshow', updateQuote);
updateQuote();

document.querySelectorAll('[data-package]').forEach(link => {
  link.addEventListener('click', () => {
    packageSelect.value = link.dataset.package;
    updateQuote();
  });
});

form.addEventListener('submit', event => {
  event.preventDefault();
  const quote = updateQuote();
  const fields = new FormData(form);
  const brief = [
    localeText('prime8pixels project brief', 'prime8pixels-projekopdrag'),
    '',
    localeText('Name: ', 'Naam: ') + fields.get('name'),
    localeText('Email: ', 'E-pos: ') + fields.get('email'),
    localeText('Business: ', 'Onderneming: ') + fields.get('business'),
    ...quote,
    businessEmail,
    '',
    localeText('Project details', 'Projekbesonderhede'),
    fields.get('details'),
  ].join('\n');

  downloadQuote('prime8pixels-project-brief.txt', brief);
  recordConversion('brief');
});

function downloadQuote(filename, content) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

form.querySelector('button').disabled = false;

// A concept stays in this tab until the visitor chooses to share it.
try {
  const tailoring = sessionStorage.getItem('prime8pixels-tailoring');
  if (tailoring) {
    sessionStorage.removeItem('prime8pixels-tailoring');
    const review = JSON.parse(tailoring);
    if ([0, 1, 2].includes(review.packageIndex)) packageSelect.value = String(review.packageIndex);
    if (review.needsShop === true) document.querySelector('#shop').checked = true;
    updateQuote();
  }
  const concept = sessionStorage.getItem('prime8pixels-concept');
  if (concept) {
    const details = form.elements.namedItem('details');
    if (!details.value) details.value = concept.slice(0, details.maxLength);
    sessionStorage.removeItem('prime8pixels-concept');
  }
} catch {
  // The quote and brief also work with browser storage disabled.
}

const proposal = document.querySelector('#proposal');
proposal.hidden = false;
proposal.addEventListener('click', () => {
  const scope = form.elements.namedItem('details').value.trim();
  const content = [
    localeText('prime8pixels preliminary website proposal', 'prime8pixels se voorlopige webwerfvoorstel'),
    '',
    ...updateQuote(),
    '',
    localeText('Proposed scope', 'Voorgestelde omvang'),
    scope || localeText('Confirm project requirements with prime8pixels.', 'Bevestig projekvereistes met prime8pixels.'),
    '',
    localeText('Indicative estimate. Final scope and fees require written confirmation.', 'Riglynskatting. Finale omvang en fooie vereis skriftelike bevestiging.'),
    businessEmail,
    'https://wa.me/27822835465',
  ].join('\n');
  downloadQuote('prime8pixels-proposal.txt', content);
  recordConversion('proposal');
});

const conversion = document.querySelector('#conversion-consent');
const clearEvents = document.querySelector('#conversion-clear');
const consentKey = 'prime8pixels-conversion-consent';
const countsKey = 'prime8pixels-conversion-counts';
try { conversion.checked = localStorage.getItem(consentKey) === 'yes'; } catch {}
clearEvents.hidden = !conversion.checked;
conversion.addEventListener('change', () => {
  try {
    if (conversion.checked) localStorage.setItem(consentKey, 'yes');
    else {
      localStorage.removeItem(consentKey);
      localStorage.removeItem(countsKey);
    }
  } catch {}
  clearEvents.hidden = !conversion.checked;
});
clearEvents.addEventListener('click', () => {
  try { localStorage.removeItem(countsKey); } catch {}
});
function recordConversion(event) {
  if (!conversion.checked) return;
  try {
    const counts = JSON.parse(localStorage.getItem(countsKey) || '{}');
    counts[event] = Math.min((Number(counts[event]) || 0) + 1, 10000);
    localStorage.setItem(countsKey, JSON.stringify(counts));
  } catch {}
  fetch('/api/conversions', {
    method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event, consent: true }),
  }).catch(() => {});
}
for (const link of document.querySelectorAll('a[href^="https://wa.me/"]')) {
  link.addEventListener('click', () => recordConversion(link === whatsappQuote ? 'quote' : 'enquiry'));
}

const downloadEstimate = document.querySelector('#quote-download');
downloadEstimate.hidden = false;
downloadEstimate.addEventListener('click', () => downloadQuote('prime8pixels-quotation.txt', [
  localeText('prime8pixels indicative quotation', 'prime8pixels se aanduidende kwotasie'),
  ...updateQuote(), '', businessEmail, 'https://wa.me/27822835465',
  localeText('Final scope and fees are confirmed in writing.', 'Finale omvang en fooie word skriftelik bevestig.'),
].join('\n')));

document.querySelector('#delivery-handoff').addEventListener('click', () => {
  try {
    sessionStorage.setItem('prime8pixels-delivery-quote', JSON.stringify({
      plan: Number(packageSelect.value), extras: extras.filter(item=>document.getElementById(item.id).checked).map(item=>item.id),
    }));
  } catch {}
});
