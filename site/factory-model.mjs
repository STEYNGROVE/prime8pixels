export const styles = `*{box-sizing:border-box}body{margin:0;font:17px/1.55 system-ui,sans-serif;background:#f5f2ee;color:#1e1828}header,main,footer{padding:clamp(1.2rem,5vw,4rem)}header{font-weight:800;background:#181020;color:white}header img{width:70px;height:auto;vertical-align:middle;margin-right:12px}h1{font-size:clamp(2rem,6vw,4.7rem);line-height:1.02;margin:0 0 1rem}h2{margin-top:0}.intro,.panel{padding:clamp(1.2rem,4vw,3rem);border-radius:1rem;margin-bottom:1.2rem}.intro{background:#211528;color:white;border-bottom:7px solid var(--accent)}.center .intro{text-align:center}.compact .intro{padding:1.2rem}.panel{background:white}a{color:inherit}.cta{display:inline-block;background:var(--accent);color:var(--button-ink);border:1px solid currentColor;border-radius:.5rem;padding:.6rem .9rem;font-weight:800}.gallery{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px}.gallery img{width:100%;height:auto}label{display:grid;gap:4px;margin-bottom:10px}input,textarea,button{font:inherit;padding:8px;max-width:100%}footer{border-top:1px solid #ccc}a:focus-visible,button:focus-visible{outline:3px solid #4a207a}`;
export const escapeHtml = text => String(text ?? '').replace(/[&<>"']/g, ch => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[ch]));
const formats = ['services', 'retail', 'hospitality', 'wellness'];
const layout = ['split', 'center', 'compact'];
const raster = /^data:image\/webp;base64,[A-Za-z0-9+/=]+$/;
const mail = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
const safeText = (value, limit) => String(value ?? '').trim().slice(0, limit);
export function colorInk(hex) {
  const channels = hex.match(/[0-9a-f]{2}/gi).map(value => {
    const linear = parseInt(value, 16) / 255;
    return linear <= .04045 ? linear / 12.92 : ((linear + .055) / 1.055) ** 2.4;
  });
  const luminance = .2126 * channels[0] + .7152 * channels[1] + .0722 * channels[2];
  return luminance > .179 ? '#000' : '#fff';
}
export function renderWebsite(values, { plain = false, af = false, preview = false } = {}) {
  const t = (en, other) => af ? other : en;
  const business = safeText(values.business, 70) || t('Your business', 'Jou onderneming');
  const headline = safeText(values.headline, 100) || business;
  const description = safeText(values.summary, 320);
  const items = safeText(values.items, 1000).split(/\r?\n/).map(line => line.trim()).filter(Boolean).slice(0, 12);
  const emailText = safeText(values.email, 120);
  // Exclude header delimiters and percent characters in an address used in a mailto URL.
  const email = mail.test(emailText) && !/[?%#]/.test(emailText) ? emailText : '';
  const digits = safeText(values.phone, 18).replace(/[+ ()-]/g, '');
  const phone = /^[1-9]\d{7,14}$/.test(digits) ? digits : '';
  const enquiry = values.enquiry === 'booking' ? t('Booking enquiry', 'Besprekingsnavraag') : t('Contact us', 'Kontak ons');
  const color = /^#[0-9a-f]{6}$/i.test(values.accent) ? values.accent : '#f3ff21';
  const logo = typeof values.logo === 'string' && values.logo.length <= 1400000 && raster.test(values.logo)
    ? `<img width="70" alt="" src="${values.logo}">` : '';
  const gallery = (Array.isArray(values.gallery) ? values.gallery : []).slice(0, 3)
    .filter(value => typeof value === 'string' && value.length <= 1400000 && raster.test(value));
  const industry = formats.includes(values.industry) ? values.industry : 'services';
  const section = industry === 'retail' ? t('Products', 'Produkte') : t('Services', 'Dienste');
  const contact = phone ? `<a class="cta" href="https://wa.me/${phone}">WhatsApp</a>` : '';
  const form = email ? `<p><a href="mailto:${escapeHtml(email)}">${escapeHtml(email)}</a></p><form action="mailto:${escapeHtml(email)}" method="post" enctype="text/plain"><label>${t('Your message','Jou boodskap')}<textarea name="message" required maxlength="1400"></textarea></label><button type="submit">${t('Open email draft','Maak e-poskonsep oop')}</button></form>` : '';
  return `<!doctype html><html lang="${af ? 'af-ZA' : 'en-ZA'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${preview ? '' : `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action mailto:; base-uri 'none'">`}<title>${escapeHtml(headline)}</title><meta name="description" content="${escapeHtml(description)}">${plain || preview ? '' : `<style>:root{--accent:${color};--button-ink:${colorInk(color)}}${styles}</style>`}</head>
<body class="${layout.includes(values.layout) ? values.layout : 'split'}"><header>${logo}${escapeHtml(business)}</header><main>
<section class="intro"><h1>${escapeHtml(headline)}</h1><p>${escapeHtml(description)}</p>${contact}</section>
${items.length ? `<section class="panel"><h2>${section}</h2><ul>${items.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul></section>` : ''}
${gallery.length ? `<section class="panel"><h2>${t('Gallery','Galery')}</h2><div class="gallery">${gallery.map(value => `<img src="${value}" alt="" loading="lazy">`).join('')}</div></section>` : ''}
${form || contact ? `<section class="panel"><h2>${enquiry}</h2>${form}${contact}</section>` : ''}
</main><footer>${escapeHtml(business)}</footer></body></html>`;
}
