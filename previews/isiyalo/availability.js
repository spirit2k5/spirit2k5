(() => {
  'use strict';
  const config=window.ISIYALO_CALENDAR,core=window.IsiyaloCalendarCore;
  const $=id=>document.getElementById(id);if(!$('availability-results'))return;
  let revision=0;
  $('availability-date').value=core.dateKey();
  async function rpc(name,body){const response=await fetch(config.url+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:config.publishableKey,'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store',signal:AbortSignal.timeout(15000),credentials:'omit'});if(!response.ok)throw Error('unavailable');const data=await response.json();if(!Array.isArray(data))throw Error('unavailable');return data;}
  function render(roomSlots){
    const merged=new Map();for(const slot of roomSlots){const key=slot.starts_at+'|'+slot.ends_at;const existing=merged.get(key);if(!existing||slot.status==='Available')merged.set(key,slot);}const slots=[...merged.values()].sort((a,b)=>a.starts_at.localeCompare(b.starts_at));
    const container=$('availability-results');container.replaceChildren();
    for(let i=0;i<7;i++){
      const day=core.addDays($('availability-date').value,i),section=document.createElement('section'),heading=document.createElement('h3');section.className='public-day';heading.textContent=core.dayLabel(day);section.append(heading);
      const today=slots.filter(s=>core.dateKey(s.starts_at)===day&&new Date(s.ends_at)>new Date());
      if(!today.length){const p=document.createElement('p');p.className='small';p.textContent='No published times';section.append(p);}
      for(const slot of today){const row=document.createElement('div'),time=document.createElement('span'),status=document.createElement('strong');row.className='public-slot '+(slot.status==='Available'?'available':'booked');time.textContent=core.clock(slot.starts_at)+'–'+core.clock(slot.ends_at);status.textContent=slot.status==='Available'?'Available':'Booked';row.append(time,status);section.append(row);}
      container.append(section);
    }
  }
  async function refresh(){
    const current=++revision;$('availability-results').replaceChildren();
    if(!$('availability-practitioner').value)return;
    $('availability-status').textContent='Refreshing published availability…';
    try{const start=$('availability-date').value;const slots=await rpc('isiyalo_public_availability',{practitioner_id:$('availability-practitioner').value,date_from:core.dayStart(start),date_to:core.dayStart(core.addDays(start,7))});if(current!==revision)return;render(slots);$('availability-status').textContent='Updated '+core.clock(new Date())+' SAST. Times are shown in South African time; appointments are confirmed separately by the centre.';}
    catch(_){if(current===revision)$('availability-status').textContent='Availability could not be refreshed. Please call 081 346 8914 to check a time.';}
  }
  async function init(){
    try{if(!config?.enabled)throw Error('unavailable');const people=await rpc('isiyalo_public_practitioners',{});$('availability-practitioner').replaceChildren();
      if(!people.length){$('availability-practitioner').disabled=true;$('availability-refresh').disabled=true;$('availability-status').textContent='Practitioner calendars will appear here once the centre publishes them. Please call 081 346 8914 to arrange care.';return;}
      for(const person of people){const option=document.createElement('option');option.value=person.id;option.textContent=person.display_name+(person.profession?' · '+person.profession:'');$('availability-practitioner').append(option);}await refresh();
    }catch(_){$('availability-status').textContent='Online availability is temporarily unavailable. Please call 081 346 8914.';}
  }
  $('availability-refresh').addEventListener('click',refresh);$('availability-practitioner').addEventListener('change',refresh);$('availability-date').addEventListener('change',refresh);
  setInterval(()=>{if(!document.hidden&&$('availability-practitioner').value)refresh();},60000);
  init();
})();
