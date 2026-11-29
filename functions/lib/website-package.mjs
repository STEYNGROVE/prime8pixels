import { pages } from './business-facts.mjs';

// Preview and download regenerate this version from the immutable approved facts.
export const PACKAGE_VERSION='2.0.0';
const encoder=new TextEncoder();
const escape = value => String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const packageStyles = `
*{box-sizing:border-box}body{margin:0;color:#172522;background:#f8faf8;font:1rem/1.65 system-ui,sans-serif;--brand:#19483d;--wash:#deeae3}
.hospitality{--brand:#614024;--wash:#f0e3d1}.restaurant{--brand:#822d28;--wash:#f8e1db}.beauty{--brand:#583454;--wash:#f4e3ed}.retail{--brand:#254783;--wash:#e3edff}.agriculture{--brand:#3d4d1c;--wash:#e9efd9}.logistics{--brand:#163e5c;--wash:#dfeef7}
a{color:var(--brand);text-underline-offset:.18em}a:focus-visible,summary:focus-visible{outline:3px solid currentColor;outline-offset:4px}.skip{position:absolute;left:1rem;top:-10rem}.skip:focus{top:1rem;background:white;padding:.75rem;z-index:1}
.wrap{width:min(100% - 2rem,72rem);margin-inline:auto}.bar{background:white;border-bottom:1px solid #d5dfda;padding-block:1rem}.brand{font-size:1.3rem;font-weight:800}.bar .wrap,nav ul{display:flex;flex-wrap:wrap;gap:.35rem 1.25rem;align-items:center;justify-content:space-between}nav ul{padding:0;margin:0;list-style:none}nav a{display:inline-block;padding:.55rem 0}nav a[aria-current=page]{font-weight:800}
.hero{background:var(--wash);padding:clamp(2rem,7vw,6rem) 0}.hero h1{font-size:clamp(2rem,6vw,4.7rem);line-height:1.05;max-width:20ch;margin:.15em 0 .4em;overflow-wrap:anywhere}.hero p,.prose p{max-width:65ch}.content{padding:clamp(1.5rem,5vw,4rem) 0}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr));gap:1rem}.card,details{background:white;border:1px solid #d5dfda;border-radius:.7rem;padding:1rem}.card h2{margin-top:0}.cta{background:var(--brand);color:white;display:inline-block;border-radius:.45rem;padding:.65rem 1rem;margin-top:.4rem}.card img{display:block;width:100%;height:auto;border-radius:.4rem}figure{margin:0}summary{cursor:pointer;font-weight:700;padding:.3rem}details+details{margin-top:.65rem}footer{background:#e9efec;padding:1.6rem 0}address{font-style:normal}p{overflow-wrap:anywhere;white-space:pre-line}
`.trim();

const labels={
 en:{home:'Home',about:'About',services:'Services',products:'Products',gallery:'Gallery',faq:'FAQ',contact:'Contact',skip:'Skip to content',nav:'Main navigation',empty:'Contact us for more information.',privacy:'Privacy',email:'Email',location:'Location',whatsapp:'Open WhatsApp'},
 af:{home:'Tuis',about:'Oor ons',services:'Dienste',products:'Produkte',gallery:'Galery',faq:'Vrae',contact:'Kontak',skip:'Slaan oor na inhoud',nav:'Hoofnavigasie',empty:'Kontak ons vir meer inligting.',privacy:'Privaatheid',email:'E-pos',location:'Ligging',whatsapp:'Maak WhatsApp oop'}
};
const path=(lang,page)=>`${lang==='af'?'af/':''}${page==='home'?'index':page}.html`;
const schemaTypes={hospitality:'LodgingBusiness',restaurant:'Restaurant',beauty:'BeautySalon',retail:'Store',agriculture:'LocalBusiness',logistics:'LocalBusiness',professional:'ProfessionalService'};

function renderPage(profile,lang,page,preview=false) {
 const words=labels[lang];
 const content=profile.translations[lang];
 const alternate=lang==='en'?'af':'en';
 const root=lang==='af'?'../':'';
 const local=(locale,which)=>root+path(locale,which);
 const current=profile.domain && profile.domain+'/'+path(lang,page);
 const title=page==='home'?profile.name:words[page]+' | '+profile.name;
 const description=(page==='about'?content.about:content.introduction).slice(0,160);
 const heading=page==='home'?content.headline:words[page];
 const cards=rows=>rows.length?'<div class="cards">'+rows.map(item=>
  `<article class="card"><h2>${escape(item.name)}</h2><p>${escape(item.description)}</p></article>`).join('')+'</div>':'<p>'+words.empty+'</p>';
 const sections={
  home:()=>`<p>${escape(content.about.slice(0,300))}</p>${cards(content.services.slice(0,3))}`,
  about:()=>`<p>${escape(content.about)}</p>`,
  services:()=>cards(content.services),
  products:()=>cards(content.products),
  gallery:()=>profile.gallery.length?'<div class="cards">'+profile.gallery.map(image=>
   `<figure class="card"><img src="${escape(image.data)}" alt="${escape(image[lang])}" loading="lazy"></figure>`).join('')+'</div>':'<p>'+words.empty+'</p>',
  faq:()=>content.faq.length?content.faq.map(item=>`<details><summary>${escape(item.question)}</summary><p>${escape(item.answer)}</p></details>`).join(''):'<p>'+words.empty+'</p>',
  contact:()=>`<address>${profile.location?`<p>${words.location}: ${escape(profile.location)}</p>`:''}
   ${profile.email?`<p>${words.email}: ${preview?escape(profile.email):`<a href="mailto:${escape(profile.email)}">${escape(profile.email)}</a>`}</p>`:''}
   ${profile.whatsapp&&!preview?`<a class="cta" href="https://wa.me/${profile.whatsapp}" rel="noopener noreferrer">${words.whatsapp}</a>`:''}</address>
   ${content.privacy?`<h2>${words.privacy}</h2><p>${escape(content.privacy)}</p>`:''}`
 };
 const metadata=current&&!preview?`<link rel="canonical" href="${escape(current)}"><link rel="alternate" hreflang="${alternate}" href="${escape(profile.domain+'/'+path(alternate,page))}"><meta property="og:url" content="${escape(current)}">`:'';
 const structured=page==='home'&&!preview?`<script type="application/ld+json">${JSON.stringify({
  '@context':'https://schema.org','@type':schemaTypes[profile.industry],name:profile.name,
  description,...(profile.domain&&{url:profile.domain}),...(profile.email&&{email:profile.email})
 }).replaceAll('<','\\u003c')}</script>`:'';
 return `<!doctype html><html lang="${lang}-ZA"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
 <title>${escape(title)}</title><meta name="description" content="${escape(description)}"><meta property="og:title" content="${escape(title)}">
 <meta property="og:description" content="${escape(description)}">${metadata}
 ${preview?'<meta name="robots" content="noindex,nofollow"><link rel="stylesheet" href="/website-package.css">':`<link rel="stylesheet" href="${root}assets/site.css">`}${structured}</head>
 <body class="${profile.industry}"><a class="skip" href="#main">${words.skip}</a><header class="bar"><div class="wrap">
 <span class="brand">${escape(profile.name)}</span><nav aria-label="${words.nav}"><ul>${pages.map(key=>
  `<li>${preview?`<span ${key===page?'aria-current="page"':''}>${words[key]}</span>`:`<a href="${local(lang,key)}" ${key===page?'aria-current="page"':''}>${words[key]}</a>`}</li>`).join('')}</ul></nav>
 ${preview?'':`<a href="${local(alternate,page)}" lang="${alternate}">${alternate==='af'?'Afrikaans':'English'}</a>`}</div></header>
 <main id="main" tabindex="-1"><section class="hero"><div class="wrap"><h1>${escape(heading)}</h1>${page==='home'?`<p>${escape(content.introduction)}</p>`+(preview?'':`<a class="cta" href="${local(lang,'contact')}">${words.contact}</a>`):''}</div></section>
 <section class="wrap content prose">${sections[page]()}</section></main><footer><div class="wrap">${escape(profile.name)}${profile.location?' · '+escape(profile.location):''}</div></footer></body></html>`;
}

export function createWebsiteFiles(profile) {
 const files=Object.fromEntries(['en','af'].flatMap(lang=>pages.map(page=>[path(lang,page),renderPage(profile,lang,page)])));
 files['assets/site.css']=packageStyles;
 files['robots.txt']=profile.domain?`User-agent: *\nAllow: /\nSitemap: ${profile.domain}/sitemap.xml\n`:'User-agent: *\nDisallow: /\n';
 files['sitemap.xml']='<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+
  (profile.domain?Object.keys(files).filter(file=>file.endsWith('.html')).map(file=>`<url><loc>${escape(profile.domain+'/'+file)}</loc></url>`).join(''):'')+'</urlset>\n';
 return files;
}

export function previewWebsitePage(profile,lang,page) {
 return ['en','af'].includes(lang)&&pages.includes(page)?renderPage(profile,lang,page,true):null;
}

function crc32(bytes) {
 let crc=0xffffffff;
 for(const byte of bytes) {
  crc^=byte;
  for(let bit=0;bit<8;bit++) crc=crc>>>1^(crc&1?0xedb88320:0);
 }
 return (crc^0xffffffff)>>>0;
}

export function zipWebsite(files) {
 const entries=Object.entries(files).map(([name,source])=>({name:encoder.encode(name),data:encoder.encode(source),offset:0}));
 const length=entries.reduce((sum,{name,data})=>sum+76+name.length*2+data.length,22);
 const bytes=new Uint8Array(length);
 const view=new DataView(bytes.buffer);
 let cursor=0;
 const u16=value=>{view.setUint16(cursor,value,true);cursor+=2;};
 const u32=value=>{view.setUint32(cursor,value,true);cursor+=4;};
 const write=value=>{bytes.set(value,cursor);cursor+=value.length;};
 for(const entry of entries) {
  const {name,data}=entry;
  entry.offset=cursor;
  entry.crc=crc32(data);
  u32(0x04034b50);u16(20);u16(0x800);u16(0);u16(0);u16(33);
  u32(entry.crc);u32(data.length);u32(data.length);u16(name.length);u16(0);
  write(name);write(data);
 }
 const central=cursor;
 for(const {name,data,offset,crc} of entries) {
  u32(0x02014b50);u16(20);u16(20);u16(0x800);u16(0);u16(0);u16(33);
  u32(crc);u32(data.length);u32(data.length);u16(name.length);u16(0);u16(0);u16(0);u16(0);u32(0);u32(offset);
  write(name);
 }
 const centralSize=cursor-central;
 u32(0x06054b50);u16(0);u16(0);u16(entries.length);u16(entries.length);u32(centralSize);u32(central);u16(0);
 return bytes;
}

export async function sha256Bytes(bytes) {
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),byte=>byte.toString(16).padStart(2,'0')).join('');
}

export async function generateWebsitePackage(profile,language) {
 const files=createWebsiteFiles(profile);
 const html=files[path(language,'home')];
 const bytes=encoder.encode(html);
 const zip=zipWebsite(files);
 return {version:PACKAGE_VERSION,mediaType:'text/html',language,html,bytes:bytes.length,
  sha256:await sha256Bytes(bytes),packageSha256:await sha256Bytes(zip),zip,files};
}

export function checkWebsitePackage(files,zipBytes) {
 const html=Object.entries(files).filter(([file])=>file.endsWith('.html'));
 const checks={
  pageCount:html.length===14,
  navigation:html.every(([file,source])=>[...source.matchAll(/href="([^":#]+)"/g)].every(([,target])=>{
   const resolved=new URL(target,'https://example.invalid/'+file);
   return Object.hasOwn(files,resolved.pathname.slice(1));
  })),
  landmarks:html.every(([,source])=>/<main id="main"/.test(source)&&/<nav aria-label=/.test(source)),
  metadata:html.every(([,source])=>/<title>[^<]+<\/title>/.test(source)&&source.includes('<meta name="description"')),
  accessibleImages:html.every(([,source])=>[...source.matchAll(/<img [^>]*>/g)].every(([tag])=>/alt="[^"]+"/.test(tag))),
  passiveHtml:html.every(([,source])=>!/<(?:form|iframe|object|embed)\b|<script(?! type="application\/ld\+json")/i.test(source)),
  size:zipBytes<=256000
 };
 return {scope:'static-package',passed:Object.values(checks).every(Boolean),checks,pages:html.length,bytes:zipBytes};
}
