export function createBusinessFactEditor(root,t) {
 const add = (parent,key,label,{type='text',required=false,choices,maxLength}={}) => {
  const outer=document.createElement('label');
  const caption=document.createElement('span');
  caption.textContent=label;
  const field=document.createElement(choices?'select':type==='textarea'?'textarea':'input');
  if (choices) field.replaceChildren(...choices.map(([value,name])=>new Option(name,value)));
  else if (type!=='textarea') field.type=type;
  field.name=key;
  field.required=required;
  if (maxLength) field.maxLength=maxLength;
  if (type==='textarea') field.rows=3;
  outer.append(caption,field);
  parent.append(outer);
  return field;
 };
 const choices=(list)=>list.map(key=>[key,key]);
 add(root,'name',t('Business name','Besigheidsnaam'),{required:true,maxLength:100});
 add(root,'industry',t('Industry','Bedryf'),{choices:choices(['hospitality','restaurant','beauty','retail','agriculture','logistics','professional'])});
 add(root,'location',t('Public location','Openbare ligging'),{maxLength:160});
 add(root,'domain',t('Website origin (HTTPS)','Webwerfoorsprong (HTTPS)'),{type:'url'});
 add(root,'email',t('Public email','Openbare e-pos'),{type:'email'});
 add(root,'whatsapp',t('Public WhatsApp number with country code, digits only','Openbare WhatsApp-nommer met landkode, slegs syfers'),{type:'tel',maxLength:15});
 add(root,'source',t('Evidence URL','Bewys-URL'),{type:'url',required:true});
 add(root,'verifiedOn',t('Verification date','Verifikasiedatum'),{type:'date',required:true});
 add(root,'confidence',t('Confidence','Vertroue'),{choices:[
  ['observed',t('Observed','Waargeneem')],['corroborated',t('Corroborated','Bevestig deur meerdere bronne')],
  ['owner-confirmed',t('Owner confirmed','Deur eienaar bevestig')]
 ]});
 add(root,'shareWithAI',t('Allow the industry and item counts in the AI prompt','Laat bedryf en itemtellings in die KI-opdrag toe'),{type:'checkbox'});
 const translated=[
  ['headline',t('Headline','Opskrif'),110,true],
  ['introduction',t('Introduction','Inleiding'),500,true],
  ['about',t('About','Oor ons'),1800,true],
  ['services',t('Services, one name | description per line','Dienste, een naam | beskrywing per reël'),6100],
  ['products',t('Products, one name | description per line','Produkte, een naam | beskrywing per reël'),6100],
  ['faq',t('FAQ, one question | answer per line','Vrae, een vraag | antwoord per reël'),9800],
  ['privacy',t('Privacy information','Privaatheidsinligting'),1200]
 ];
 for (const [lang,name] of [['en','English'],['af','Afrikaans']]) {
  const group=document.createElement('fieldset');
  group.lang=lang;
  const legend=document.createElement('legend');
  legend.textContent=name;
  group.append(legend);
  for (const [key,label,maxLength,required] of translated) {
   add(group,lang+'-'+key,label,{type:key==='headline'?'text':'textarea',maxLength,required});
  }
  root.append(group);
 }
 const gallery=add(root,'gallery',t('Replace gallery with up to four images, 11 KB per image','Vervang galery met hoogstens vier beelde, 11 KB elk'),{type:'file'});
 gallery.accept='image/jpeg,image/png,image/webp';
 gallery.multiple=true;
 add(root,'altEn',t('English alt text, one line per new image','Engelse alt-teks, een reël per nuwe beeld'),{type:'textarea',maxLength:724});
 add(root,'altAf',t('Afrikaans alt text, one line per new image','Afrikaanse alt-teks, een reël per nuwe beeld'),{type:'textarea',maxLength:724});
 add(root,'clearGallery',t('Remove existing gallery images in this revision','Verwyder bestaande galerybeelde in hierdie weergawe'),{type:'checkbox'});
 const form=root.closest('form');
 let retainedGallery=[];
 const pairs={services:['name','description'],products:['name','description'],faq:['question','answer']};
 const lines=value=>value.split('\n').map(line=>line.trim()).filter(Boolean);
 function readPairs(value,[first,second]) {
  return lines(value).map(line=>{
   const index=line.indexOf('|');
   if (index<1) throw Error(t('Separate items with a vertical bar','Skei items met ’n vertikale streep'));
   return {[first]:line.slice(0,index).trim(),[second]:line.slice(index+1).trim()};
  });
 }
 const dataURL=file=>new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve(reader.result);
  reader.onerror=()=>reject(Error(t('Image could not be read','Beeld kon nie gelees word nie')));
  reader.readAsDataURL(file);
 });
 return {
  load(record) {
   form.reset();
   const profile=record?.profile;
   retainedGallery=profile?.gallery ?? [];
   for (const key of ['name','industry','location','domain','email','whatsapp']) {
    if (profile?.[key]) form.elements[key].value=profile[key];
   }
   form.elements.shareWithAI.checked=profile?.shareWithAI===true;
   form.elements.source.value=record?.source ?? '';
   form.elements.verifiedOn.value=record?.verified_on ?? new Date().toISOString().slice(0,10);
   form.elements.confidence.value=record?.confidence ?? 'observed';
   for (const lang of ['en','af']) for (const [key] of translated) {
    const value=profile?.translations?.[lang]?.[key];
    if (pairs[key] && value) form.elements[lang+'-'+key].value=value.map(item=>pairs[key].map(part=>item[part]).join(' | ')).join('\n');
    else if (value) form.elements[lang+'-'+key].value=value;
   }
  },
  async read() {
   const fields=form.elements;
   const profile=Object.fromEntries(['name','industry','location','domain','email','whatsapp'].map(key=>[key,fields[key].value]));
   profile.shareWithAI=fields.shareWithAI.checked;
   profile.translations=Object.fromEntries(['en','af'].map(lang=>[lang,Object.fromEntries(translated.map(([key])=>{
    const value=fields[lang+'-'+key].value;
    return [key,pairs[key]?readPairs(value,pairs[key]):value];
   }))]));
   const images=[...gallery.files];
   if (images.length>4 || images.some(file=>file.size>11250)) throw Error(t('Choose up to four images of 11 KB each','Kies tot vier beelde van 11 KB elk'));
   if (images.length) {
    const en=lines(fields.altEn.value), af=lines(fields.altAf.value);
    if (en.length!==images.length || af.length!==images.length) throw Error(t('Enter alt text for every image in both languages','Voer alt-teks vir elke beeld in albei tale in'));
    profile.gallery=await Promise.all(images.map(async (image,index)=>({data:await dataURL(image),en:en[index],af:af[index]})));
   } else profile.gallery=fields.clearGallery.checked?[]:retainedGallery;
   return {profile,source:fields.source.value,confidence:fields.confidence.value,verifiedOn:fields.verifiedOn.value};
  }
 };
}
