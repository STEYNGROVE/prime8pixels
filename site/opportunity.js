import { getOwnerStatus, ownerWorkspace } from '/owner-browser.js';
import { reviewCsv, qualify, fromAudit } from '/opportunity-model.mjs';

const get = id => document.getElementById(id);
const lang = (en, af) => document.documentElement.lang === 'af-ZA' ? af : en;
const today = () => new Date().toISOString().slice(0, 10);
const verification = get('research-date');
verification.value = today();
verification.max = verification.value;
const confidence = get('research-confidence');
const kind = get('research-kind');
let measured;
let prepared;
let liveReport;

function setReview(values) {
  for (const [key, value] of Object.entries(values)) get('research-' + key).value = value;
  get('research-reviewed').checked = false;
}

function resetMeasurement() {
  measured = undefined;
  confidence.querySelector('[value="measured"]').hidden = true;
  if (confidence.value === 'measured') confidence.value = 'observed';
}

get('qualify').addEventListener('input', event => {
  if (['research-source', 'research-evidence', 'research-date', 'research-kind'].includes(event.target.id)) resetMeasurement();
});

function indicators(report) {
  return fromAudit(report).map(({ kind, indicator, detail }) => ({
    kind,
    evidence: {
      viewport: lang('The measured HTML contained no device-width viewport declaration. Browser layout still needs review.', 'Die gemete HTML het geen toestelwydte-viewport nie. Hersien die uitleg nog in ’n blaaier.'),
      title: lang('The measured HTML contained no title element.', 'Die gemete HTML het geen titelelement bevat nie.'),
      description: lang('The measured HTML contained no populated meta description.', 'Die gemete HTML het geen ingevulde metabeskrywing bevat nie.'),
      'booking-links': lang('No booking-related link URL or accessible label matched on this page. Other pages or scripts may offer booking.', 'Geen besprekingskakel-URL of toeganklike etiket het op hierdie bladsy ooreengestem nie. Ander bladsye of skripte kan besprekings bied.'),
      'catalogue-links': lang('No catalogue-related link URL or accessible label matched on this page. Other pages or scripts may offer a catalogue.', 'Geen katalogusskakel-URL of toeganklike etiket het op hierdie bladsy ooreengestem nie. Ander bladsye of skripte kan ’n katalogus bied.'),
      'enquiry-links': lang('The inspected HTML contained no forms or matching customer contact links. Other channels may exist.', 'Die nagegane HTML het geen vorms of ooreenstemmende kliëntekontakskakels bevat nie. Ander kanale kan bestaan.'),
      forms: lang('Forms found: ', 'Vorms gevind: ') + detail + lang('. The current processing workflow was not measured.', '. Die huidige verwerkingsvloei is nie gemeet nie.'),
      modified: lang('The page declares an article modification date older than a year: ', 'Die bladsy verklaar ’n artikelwysigingsdatum ouer as ’n jaar: ') + detail,
    }[indicator],
    opportunity: {
      mobile: lang('Test the layout on a narrow screen and add an appropriate viewport.', 'Toets die uitleg op ’n smal skerm en voeg ’n gepaste viewport by.'),
      seo: lang('Review page metadata and update the title and description as needed.', 'Hersien die bladsy se metadata en werk die titel en beskrywing by soos nodig.'),
      booking: lang('Confirm the current booking process. Trial a booking path if it fits the business.', 'Bevestig die huidige besprekingsproses. Toets ’n besprekingspad indien dit pas.'),
      catalogue: lang('Confirm how customers find products before proposing a catalogue.', 'Bevestig hoe kliënte produkte vind voordat jy ’n katalogus voorstel.'),
      enquiry: lang('Review the full contact journey on a phone before proposing an enquiry channel.', 'Hersien die volledige kontakroete op ’n selfoon voordat jy ’n navraagkanaal voorstel.'),
      automation: lang('Ask where enquiries go and whether routing or follow-up repeats manually.', 'Vra waarheen navrae gaan en of roetering of opvolg handmatig herhaal.'),
      outdated: lang('Confirm which details still apply and refresh information that changed.', 'Bevestig watter besonderhede nog geld en werk veranderde inligting by.'),
    }[kind],
  }));
}

function auditActions() {
  const panel = get('audit-opportunities');
  const findings = indicators(liveReport);
  panel.hidden = !findings.length;
  panel.replaceChildren(...findings.map(finding => {
    const button = document.createElement('button');
    button.type = 'button';
    const label = kind.querySelector(`[value="${finding.kind}"]`).textContent;
    button.textContent = lang('Review: ', 'Hersien: ') + label;
    button.addEventListener('click', () => {
      confidence.querySelector('[value="measured"]').hidden = false;
      measured = { ...finding, source: liveReport.url, date: today() };
      setReview({ source: measured.source, evidence: measured.evidence, opportunity: finding.opportunity,
        kind: finding.kind, date: measured.date, confidence: 'measured' });
      get('research-name').focus();
    });
    return button;
  }));
}
window.addEventListener('studio:audit', event => {
  liveReport = event.detail;
  resetMeasurement();
  auditActions();
});
get('language').addEventListener('click', auditActions);

window.addEventListener('studio:directory', event => {
  resetMeasurement();
  const { entry, verifiedAt } = event.detail;
  setReview({
    date: new Date(verifiedAt * 1000).toISOString().slice(0, 10),
    confidence: 'directory',
    kind: 'website-unknown',
    evidence: entry.websiteListed ? '' :
      lang('This OpenStreetMap record had no website tag at retrieval. This does not prove the business lacks a website.',
        'Hierdie OpenStreetMap-rekord het geen webwerfetiket gehad toe dit verkry is nie. Dit bewys nie dat die onderneming geen webwerf het nie.'),
  });
});

get('research-csv').addEventListener('change', async event => {
  const output = get('csv-rows');
  output.replaceChildren();
  const file = event.target.files[0];
  if (!file) return;
  try {
    if (file.size > 100000) throw Error('size');
    const rows = reviewCsv(await file.text());
    for (const row of rows) {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = row.name;
      button.addEventListener('click', () => {
        resetMeasurement();
        setReview({ ...row, date: today(), confidence: 'observed' });
        get('research-date').focus();
      });
      item.append(button);
      output.append(item);
    }
    get('csv-status').textContent = lang('Rows ready for review: ', 'Rye gereed vir hersiening: ') + rows.length;
  } catch {
    get('csv-status').textContent = lang('Use the listed CSV columns and file limits.', 'Gebruik die aangeduide CSV-kolomme en lêerperke.');
  }
});

window.addEventListener('studio:review', ({ detail }) => {
  const selected = confidence.value === 'measured' && measured ? 'measured' : confidence.value === 'directory' ? 'directory' : 'observed';
  const packageNames = ['Starter', 'Business', 'Infinity'];
  const recommendation = qualify(kind.value);
  const assurance = {
    directory: lang('Directory record only. Verify with the business before using the finding.', 'Slegs ’n gidsinskrywing. Bevestig die bevinding by die onderneming voordat jy dit gebruik.'),
    observed: lang('Operator-reviewed observation. Confirm scope with the business.', 'Waarneming deur ’n operateur hersien. Bevestig die omvang by die onderneming.'),
    measured: lang('Measured HTML indicator. A manual check may still be needed.', 'Gemete HTML-aanwyser. ’n Handmatige kontrole kan steeds nodig wees.'),
  }[selected];
  const report = [
    lang('prime8pixels business improvement report', 'prime8pixels se besigheidsverbeteringsverslag'),
    detail.name,
    "prim8pixels777@gmail.com",
    lang('Source: ', 'Bron: ') + detail.source,
    lang('Verification date: ', 'Verifikasiedatum: ') + verification.value,
    lang('Confidence: ', 'Betroubaarheid: ') + assurance,
    lang('Observed evidence: ', 'Waargenome bewyse: ') + detail.evidence,
    lang('Suggestion: ', 'Voorstel: ') + detail.opportunity,
    lang('Recommended package: ', 'Aanbevole pakket: ') + packageNames[recommendation.packageIndex],
    lang('Follow-up: Verify the source and the recipient’s consent before any outreach. Ask what the business wants to improve first.',
      'Opvolg: Bevestig die bron en die ontvanger se toestemming voor enige uitreik. Vra wat die onderneming eerste wil verbeter.'),
  ].join('\n');
  prepared = { recommendation, report };
  try { sessionStorage.setItem('prime8pixels-delivery-draft',JSON.stringify({title:detail.name,source:detail.source})); } catch {}
  get('improvement-report').textContent = report;
  get('report-tools').hidden = false;
});

get('download-report').addEventListener('click', () => {
  if (!prepared) return;
  const url = URL.createObjectURL(new Blob([prepared.report], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'prime8pixels-improvement-report.txt';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
get('report-quote').addEventListener('click', () => {
  if (!prepared) return;
  try {
    sessionStorage.setItem('prime8pixels-tailoring', JSON.stringify(prepared.recommendation));
    sessionStorage.setItem('prime8pixels-concept', prepared.report);
  } catch {
    get('prospect-status').textContent = lang('Download the report to keep it. Browser storage is unavailable.', 'Laai die verslag af om dit te behou. Blaaierberging is onbeskikbaar.');
    return;
  }
  location.href = lang('/#quote', '/af/#quote');
});

let marketingOwnerSession = false;
async function setupPrivacy() {
  const route = '/api/marketing';
  const form = get('marketing-privacy');
  try {
    const response = await fetch(route);
    if (!response.ok || !(await response.json()).enabled) return;
  } catch { return; }
  form.hidden = false;
  const owner = await getOwnerStatus();
  marketingOwnerSession = owner.signedIn === true;
  get('marketing-ops').hidden = owner.unavailable === true;
  const ownerLink = get('marketing-owner-link');
  ownerLink.href = ownerWorkspace(owner);
  ownerLink.hidden = owner.legacy || marketingOwnerSession;
  get('marketing-admin').hidden = !owner.legacy && !marketingOwnerSession;
  get('marketing-admin-token').required = Boolean(owner.legacy);
  get('marketing-admin-token').closest('label').hidden = !owner.legacy;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const result = get('marketing-result');
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      const response = await fetch(route, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: get('marketing-action').value, code: get('marketing-code').value }),
      });
      if (!response.ok) throw Error();
      result.textContent = (await response.json()).completed
        ? lang('Marketing consent removed.', 'Bemarkingstoestemming verwyder.')
        : lang('No current consent matched. Contact us for assistance.', 'Geen geldige toestemming stem ooreen nie. Kontak ons vir hulp.');
      form.reset();
    } catch {
      result.textContent = lang('Request unavailable. Try again or contact us.', 'Versoek onbeskikbaar. Probeer weer of kontak ons.');
    } finally {
      button.disabled = false;
    }
  });
}
setupPrivacy();

const admin = get('marketing-admin');
const adminAction = get('marketing-admin-action');
adminAction.addEventListener('change', () => {
  get('marketing-admin-review').hidden = adminAction.value === 'audit';
});
get('marketing-ops').addEventListener('toggle', event => {
  if (!event.currentTarget.open) {
    admin.reset();
    get('marketing-admin-review').hidden = false;
    get('marketing-admin-result').textContent = '';
  }
});
admin.addEventListener('submit', async event => {
  event.preventDefault();
  const result = get('marketing-admin-result');
  result.textContent = '';
  const token = get('marketing-admin-token').value;
  get('marketing-admin-token').value = '';
  const action = adminAction.value;
  const headers = marketingOwnerSession ? {} : { Authorization: 'Bearer ' + token };
  const button = admin.querySelector('button');
  button.disabled = true;
  try {
    const options = { headers };
    if (action !== 'audit') {
      options.method = 'POST';
      headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify({ action, notice: '2026-11-marketing-email-verified-v1',
        email: get('marketing-admin-email').value, reference: get('marketing-admin-reference').value,
        verified: get('marketing-admin-verified').checked });
    }
    const response = await fetch('/api/marketing', options);
    if (response.status === 409) {
      result.textContent = lang('Consent is missing, expired, already recorded or suppressed.', 'Toestemming ontbreek, het verval, is reeds aangeteken of word onderdruk.');
      return;
    }
    if (!response.ok) throw Error();
    const data = await response.json();
    if (data.recoveryCode) {
      result.textContent = lang('Private recovery code. Share only through the approved private workflow.', 'Private herstelkode. Deel slegs deur die goedgekeurde private werkvloei.') + '\n' + data.recoveryCode;
    } else if (data.events) {
      const actions = {
        consent: lang('Consent', 'Toestemming'), approve: lang('Approved', 'Goedgekeur'),
        withdraw: lang('Withdrawn', 'Ingetrek'), delete: lang('Deleted', 'Verwyder'),
      };
      result.textContent = data.events.map(row => [new Date(row.created_at * 1000).toISOString(), actions[row.action], row.reference].filter(Boolean).join(' · ')).join('\n') ||
        lang('No audit events for this tenant.', 'Geen ouditgebeure vir hierdie huurder nie.');
    } else {
      result.textContent = lang('Recorded. Email delivery remains disabled.', 'Aangeteken. E-posversending bly afgeskakel.');
    }
    get('marketing-admin-email').value = '';
    get('marketing-admin-reference').value = '';
    get('marketing-admin-verified').checked = false;
  } catch {
    result.textContent = lang('Could not complete the operator action. Check your sign-in and evidence.', 'Kon nie die operateuraksie voltooi nie. Gaan jou aanmelding en bewyse na.');
  } finally {
    button.disabled = false;
  }
});
