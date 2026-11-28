import { demoCatalogue } from '/demos.mjs';
const af=document.documentElement.lang==='af-ZA';
const area=document.getElementById('industry-demos');
for (const demo of Object.values(demoCatalogue)) {
  const card=document.createElement('section');
  card.className='launch-panel';
  const heading=document.createElement('h2');
  const link=document.createElement('a');
  link.href=(af?'/af':'')+'/factory?demo='+demo.id+'#main';
  link.textContent=af?demo.af:demo.en;
  heading.append(link);
  const outline=document.createElement('p');
  outline.textContent=(af?demo.afItems:demo.enItems).split('|').join(' · ');
  card.append(heading,outline);
  area.append(card);
}
