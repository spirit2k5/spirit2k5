(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.IsiyaloCalendarCore=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const zone='Africa/Johannesburg';
  function dateKey(value=new Date()){return new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(value));}
  function addDays(day,count){const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+count);return d.toISOString().slice(0,10);}
  function monday(day=dateKey()){const weekday=new Date(day+'T12:00:00Z').getUTCDay();return addDays(day,-((weekday+6)%7));}
  function dayStart(day){if(!/^\d{4}-\d{2}-\d{2}$/.test(day))throw Error('Choose a valid date.');const parsed=new Date(day+'T00:00:00+02:00');if(dateKey(parsed)!==day)throw Error('Choose a valid date.');return parsed.toISOString();}
  function localToISO(value){if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))throw Error('Choose a complete date and time.');const date=new Date(value+':00+02:00');if(!Number.isFinite(date.getTime())||localInput(date)!==value)throw Error('Choose a valid date and time.');return date.toISOString();}
  function localInput(value){const parts=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(value));const p=Object.fromEntries(parts.map(v=>[v.type,v.value]));return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;}
  const clock=value=>new Intl.DateTimeFormat('en-ZA',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(value));
  const dayLabel=day=>new Intl.DateTimeFormat('en-ZA',{timeZone:zone,weekday:'short',day:'numeric',month:'short'}).format(new Date(day+'T12:00:00Z'));
  const overlaps=(a,b)=>new Date(a.starts_at)<new Date(b.ends_at)&&new Date(b.starts_at)<new Date(a.ends_at);
  function validateRange(start,end){if(!Number.isFinite(Date.parse(start))||!Number.isFinite(Date.parse(end))||new Date(end)<=new Date(start))throw Error('End time must be after start time.');if(new Date(end)-new Date(start)>24*3600000)throw Error('Please enter one day at a time.');}
  function conflict(events,candidate){return events.some(event=>(!candidate.id||event.id!==candidate.id)&&event.status!=='cancelled'&&candidate.status!=='cancelled'&&overlaps(event,candidate)&&(event.practitioner_id===candidate.practitioner_id||(candidate.room_id&&event.room_id===candidate.room_id)));}
  function publicSlots(personId,start,end,people,rooms,windows,events){
    if(!people.some(p=>p.id===personId&&p.active&&p.published))return [];
    const result=[];const seen=new Set();
    for(const window of windows){
      if(window.practitioner_id!==personId||!window.published||!rooms.some(r=>r.id===window.room_id&&r.active))continue;
      for(let time=Date.parse(window.starts_at);time+1800000<=Date.parse(window.ends_at);time+=1800000){
        if(time<Date.parse(start)||time+1800000>Date.parse(end))continue;
        const slot={practitioner_id:personId,room_id:window.room_id,room_name:rooms.find(r=>r.id===window.room_id).name,starts_at:new Date(time).toISOString(),ends_at:new Date(time+1800000).toISOString()};
        const key=window.room_id+slot.starts_at;if(seen.has(key))continue;seen.add(key);
        slot.status=conflict(events,{...slot,status:'booked'})?'Booked':'Available';result.push(slot);
      }
    }
    return result.sort((a,b)=>a.starts_at.localeCompare(b.starts_at));
  }
  return {zone,dateKey,addDays,monday,dayStart,localToISO,localInput,clock,dayLabel,overlaps,validateRange,conflict,publicSlots};
});
