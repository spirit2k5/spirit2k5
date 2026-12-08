(() => {
'use strict';
// Publish only centre-approved professional profiles. Photos must be approved local assets.
const profiles = [];
const container=document.getElementById('practitioner-directory');
if(!container||!profiles.length)return;
const el=(tag,value,cls)=>{const n=document.createElement(tag);if(value)n.textContent=value;if(cls)n.className=cls;return n;};
container.replaceChildren();
for(const p of profiles){
 if(!p.approved||!p.name||!p.profession||!p.credentials||!p.bio||!Array.isArray(p.services))continue;
 const card=el('article',null,'card practitioner-profile');
 if(typeof p.photo==='string'&&/^assets\/[a-zA-Z0-9._-]+\.(webp|png|jpe?g)$/i.test(p.photo)){const img=el('img',null,'practitioner-photo');img.src=p.photo;img.alt=p.name+' — professional photograph';img.loading='lazy';card.append(img);}
 card.append(el('p',p.profession,'kicker'),el('h2',p.name),el('p',p.credentials,'small'),el('p',p.bio),el('h3','Services'));
 const list=el('ul',null,'feature-list');for(const service of p.services)list.append(el('li',service));card.append(list);
 const a=el('a','Request a consultation','btn');a.href='consultation.html';card.append(a);container.append(card);
}
if(!container.childElementCount)container.append(el('p','Approved practitioner profiles will appear here.'));
})();