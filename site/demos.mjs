// Templates describe hypothetical businesses. They contain no client claims or booking data.
const entries = [
  ['guest-house','Guest house','Gastehuis','hospitality','split','#e4bd70','Room information|Check-in details|Ask about available dates','Kamerinligting|Inklokbesonderhede|Vra oor beskikbare datums'],
  ['farm-stay','Farm stay','Plaasverblyf','hospitality','center','#b5d49b','Accommodation types|Directions|Weekend enquiries','Verblyftipes|Aanwysings|Naweeknavrae'],
  ['restaurant','Restaurant','Restaurant','retail','compact','#ffab89','Menu sections|Dietary questions|Table enquiries','Spyskaartafdelings|Dieetnavrae|Tafelnavrae'],
  ['coffee-shop','Coffee shop','Koffiewinkel','retail','center','#e7b07c','Coffee menu|Food options|Find the shop','Koffiespyskaart|Kosopsies|Vind die winkel'],
  ['bakery','Bakery','Bakkery','retail','split','#ffd686','Daily range|Special-order questions|Collection details','Daaglikse reeks|Spesiale bestellings|Afhaalbesonderhede'],
  ['florist','Florist','Bloemiste','retail','center','#ffc5db','Seasonal arrangements|Event enquiries|Collection options','Seisoenale rangskikkings|Geleentheidsnavrae|Afhaalopsies'],
  ['craft-shop','Craft shop','Handwerkwinkel','retail','compact','#95e4e1','Product groups|Maker information|Stock enquiries','Produkgroepe|Makerinligting|Voorraadnavrae'],
  ['salon','Hair salon','Haarsalon','wellness','split','#ff9ad0','Cut and style options|Appointment questions|Visit information','Sny- en stileeropsies|Afspraaknavrae|Besoekbesonderhede'],
  ['wellness','Wellness studio','Welstandateljee','wellness','center','#a7dad0','Session descriptions|How to prepare|Availability enquiries','Sessiebeskrywings|Hoe om voor te berei|Beskikbaarheidsnavrae'],
  ['fitness','Fitness studio','Fiksheidsateljee','wellness','compact','#ebf572','Training formats|Class information|Introductory enquiries','Opleidingsformate|Klasinligting|Inleidende navrae'],
  ['auto-repair','Auto repair','Motorherstel','services','split','#73d7ff','Service categories|Vehicle details checklist|Request an estimate','Dienskategorieë|Kontrolelys vir voertuiginligting|Vra ’n skatting'],
  ['electrician','Electrical services','Elektriese dienste','services','compact','#ffdc71','Work types|Service area|Quote requirements','Werktipes|Diensgebied|Kwotasievereistes'],
  ['plumber','Plumbing services','Loodgieterdienste','services','split','#8cd6fb','Repair categories|Service area|Describe a problem','Herstelkategorieë|Diensgebied|Beskryf ’n probleem'],
  ['landscaping','Landscaping','Landskapdienste','services','center','#a2df80','Garden services|Site visit questions|Request a written scope','Tuindienste|Terreinbesoeknavrae|Vra ’n geskrewe omvang'],
  ['builder','Building contractor','Boukontrakteur','services','split','#ffc28a','Project types|Planning checklist|Request a site visit','Projektipes|Beplanningskontrolelys|Vra ’n terreinbesoek'],
  ['photography','Photography','Fotografie','services','center','#ddbcff','Session types|Portfolio space|Availability enquiries','Sessietipes|Portefeuljeruimte|Beskikbaarheidsnavrae'],
  ['events','Event venue','Geleentheidslokaal','hospitality','split','#f2a9b2','Venue information|Layout options|Date enquiries','Lokaalinligting|Uitlegopsies|Datumnavrae'],
  ['tour-guide','Local tour guide','Plaaslike toergids','services','compact','#8df0bf','Route options|Preparation checklist|Ask about dates','Roete-opsies|Voorbereidingskontrolelys|Vra oor datums'],
  ['tutoring','Tutoring centre','Onderrigsentrum','services','center','#b9b3ff','Subject areas|Session formats|Enrolment enquiries','Vakgebiede|Sessievorme|Inskrywingsnavrae'],
  ['consultant','Business consultant','Besigheidskonsultant','services','compact','#f6bdf4','Service scope|Discovery questions|Request an introductory meeting','Diensomvang|Verkenningsvrae|Vra ’n inleidende vergadering'],
];

export const demoCatalogue = Object.fromEntries(entries.map(([id,en,af,industry,layout,accent,enItems,afItems])=>
  [id,{id,en,af,industry,layout,accent,enItems,afItems}]));
export const suggestedDemo = {food:'restaurant',beauty:'salon',accommodation:'guest-house'};
export const demoValues = (id,af=false,name='') => {
  if (!Object.hasOwn(demoCatalogue,id)) return null;
  const item=demoCatalogue[id];
  const title=af?item.af:item.en;
  const demo=af?'Voorbeeldkonsep':'Sample concept';
  return {
    business:name||title,headline:title,summary:af
      ? demo + ' vir hersiening. Bevestig dienste, besonderhede en publikasietoestemming.'
      : demo + ' for review. Confirm services, details and publishing permission.',
    industry:item.industry,layout:item.layout,accent:item.accent,
    enquiry:item.industry==='hospitality'||item.industry==='wellness'?'booking':'contact',
    items:(af?item.afItems:item.enItems).replaceAll('|','\n'),
  };
};
