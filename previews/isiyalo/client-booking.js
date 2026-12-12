(() => {
 'use strict';
 const $=id=>document.getElementById(id),POLICY='appointment-policy-v1-2026-12-12';
 let client=null,owner=null,revision=0,slots=[],busy=false;
 const text=(tag,value)=>{const n=document.createElement(tag);n.textContent=value;return n;};
 const say=(value,error=false)=>{$('booking-feedback').textContent=value;$('booking-feedback').classList.toggle('error',error);};
 const today=()=>{const p=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Johannesburg',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());return ['year','month','day'].map(k=>p.find(v=>v.type===k).value).join('-');};
 const clock=value=>new Intl.DateTimeFormat('en-ZA',{timeZone:'Africa/Johannesburg',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(value));
 function clearSlots(){slots=[];$('booking-slots').replaceChildren();$('booking-submit').disabled=true;}
 function reset(){revision++;client=null;owner=null;busy=false;clearSlots();$('booking-practitioner').replaceChildren(text('option','Choose a practitioner'));$('booking-practitioner').firstElementChild.value='';$('client-booking-form').reset();$('client-booking-history').replaceChildren();say('');}
 function controls(disabled){$('client-booking-form').querySelectorAll('input,select,button').forEach(n=>n.disabled=disabled);$('booking-submit').disabled=disabled||!$('booking-slots').querySelector('input:checked');$('booking-refresh').disabled=disabled;}
 async function run(action){if(busy||!client)return;busy=true;const current=revision;controls(true);try{await action(current);}catch(error){if(current===revision)say(error.message||'Unable to complete the booking request. Please try again.',true);}finally{if(current===revision){busy=false;controls(false);}}}
 async function rpc(name,args,current){const result=await client.rpc(name,args);if(current!==revision)return null;if(result.error)throw Error(['23P01','23505'].includes(result.error.code)?'That time has just become unavailable. Refresh the available times and choose another.':result.error.code==='54000'?'Please contact the centre before requesting more appointments.':'Unable to load or save appointments. Check your sign-in and try again.');return result;}
 async function history(current){
  const result=await rpc('isiyalo_client_booking_history',{},current);if(!result)return;
  const list=$('client-booking-history');list.replaceChildren();
  if(!result.data?.length){list.append(text('p','Your appointment requests will appear here.'));return;}
  const labels={pending:'Awaiting practitioner acceptance',accepted:'Confirmed',declined:'Declined',cancelled:'Cancelled'};
  for(const item of result.data){const row=document.createElement('article');row.className='client-appointment';const date=new Intl.DateTimeFormat('en-ZA',{timeZone:'Africa/Johannesburg',weekday:'short',day:'numeric',month:'short',year:'numeric'}).format(new Date(item.starts_at));row.append(text('strong',item.practitioner_name),text('p',date+' · '+clock(item.starts_at)+'–'+clock(item.ends_at)+' SAST'),text('span',labels[item.status]||'Contact the centre'),text('small','Reference '+item.request_id.slice(0,8).toUpperCase()));list.append(row);}
 }
 async function findSlots(current){
  clearSlots();const practitioner=$('booking-practitioner').value,date=$('booking-date').value;
  if(!practitioner||!date){say('Choose a practitioner and a date first.');return;}
  const result=await rpc('isiyalo_client_booking_slots',{p_practitioner_id:practitioner,p_date:date},current);if(!result)return;
  slots=result.data||[];const container=$('booking-slots');
  if(!slots.length){container.append(text('p','No available times on this date. Choose another date or contact the centre.'));say('');return;}
  slots.forEach((slot,index)=>{const label=document.createElement('label');label.className='client-slot';const radio=document.createElement('input');radio.type='radio';radio.name='booking-slot';radio.value=String(index);radio.required=true;radio.addEventListener('change',()=>{$('booking-submit').disabled=false;});label.append(radio,text('span',clock(slot.starts_at)+'–'+clock(slot.ends_at)));container.append(label);});say('Choose a time, then read the appointment policy before sending your request.');
 }
 async function connect(options){
  if(client===options.client&&owner===options.userId)return;
  reset();client=options.client;owner=options.userId;
  const date=today();$('booking-date').min=date;$('booking-date').value=date;const max=new Date(date+'T00:00:00Z');max.setUTCDate(max.getUTCDate()+90);$('booking-date').max=max.toISOString().slice(0,10);
  await run(async current=>{const result=await rpc('isiyalo_client_booking_practitioners',{},current);if(!result)return;for(const person of result.data||[]){const option=text('option',person.display_name+' · '+person.profession);option.value=person.id;$('booking-practitioner').append(option);}await history(current);if(current!==revision)return;if(!result.data?.length)say('The centre has not published online appointment times yet. Please contact us to arrange care.');});
 }
 $('booking-find').addEventListener('click',()=>run(findSlots));
 for(const id of ['booking-practitioner','booking-date'])$(id).addEventListener('change',()=>{clearSlots();say('Select Show available times for your updated choice.');});
 $('booking-refresh').addEventListener('click',()=>run(async current=>{await history(current);if(current===revision&&$('booking-practitioner').value)await findSlots(current);}));
 $('client-booking-form').addEventListener('submit',event=>{event.preventDefault();run(async current=>{
  const selected=$('booking-slots').querySelector('input:checked'),slot=selected?slots[Number(selected.value)]:null;
  if(!slot||!$('booking-policy').checked)throw Error('Choose an available time and accept the appointment policy.');
  const result=await rpc('isiyalo_client_request_booking',{p_practitioner_id:$('booking-practitioner').value,p_room_id:slot.room_id,p_starts_at:slot.starts_at,p_accept_policy:true,p_policy_version:POLICY,p_notifications:$('booking-notifications').checked},current);
  if(!result)return;$('booking-policy').checked=false;await history(current);if(current!==revision)return;await findSlots(current);if(current===revision)say('Request sent. It is waiting for practitioner acceptance. Follow its status under Your appointments.');
 });});
 window.IsiyaloClientBooking={connect,reset};
})();
