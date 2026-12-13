(() => {
  'use strict';
  const $=id=>document.getElementById(id),core=window.IsiyaloCalendarCore,config=window.ISIYALO_CALENDAR;
  let client=null,epoch=0,busy=false,selectedDay=null,contactRevision=0;
  let state={demo:false,user:null,member:null,people:[],rooms:[],windows:[],events:[]};
  const isAdmin=()=>state.member?.role==='admin';
  const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
  const status=(text,error=false)=>{const box=$('staff-status');box.textContent=text;box.classList.toggle('is-error',error);box.classList.toggle('error',error);};
  const personName=id=>state.people.find(p=>p.id===id)?.display_name||'Practitioner';
  const roomName=id=>state.rooms.find(r=>r.id===id)?.name||'No room';
  function resetView(){clearClientContact();window.IsiyaloEmailAdmin?.reset();selectedDay=null;$('staff-month-grid')?.replaceChildren();$('staff-day-agenda')?.replaceChildren();$('staff-month-agenda')?.replaceChildren();staffTab='overview';$('staff-request-list')?.replaceChildren();$('staff-request-count')?.replaceChildren();$('staff-admin-summary')?.replaceChildren();$('staff-admin-agenda')?.replaceChildren();++epoch;$('staff-week-overview')?.remove();$('staff-cancelled-history')?.remove();state={demo:false,user:null,member:null,people:[],rooms:[],windows:[],events:[]};document.querySelectorAll('form').forEach(form=>{form.reset();delete form.dataset.editId;});for(const id of ['person-filter','room-filter','window-practitioner','window-room','event-practitioner','event-room'])$(id).replaceChildren();$('workspace-view').hidden=true;$('password-view').hidden=true;$('login-view').hidden=false;$('team-admin').hidden=true;$('week-calendar').replaceChildren();$('event-list').replaceChildren();$('window-list').replaceChildren();$('team-list').replaceChildren();$('room-list').replaceChildren();$('user-label').textContent='';$('calendar-summary').textContent='';$('invitation-link').value='';$('invitation-result').hidden=true;$('week-date').value=core.monday();}
  function setupClient(){if(client)return client;if(!config?.enabled||!window.supabase)throw Error('The staff connection is unavailable. Please contact the centre.');client=window.supabase.createClient(config.url,config.publishableKey,{auth:{persistSession:false,autoRefreshToken:true,detectSessionInUrl:false}});const owner=client;client.auth.onAuthStateChange(event=>{if(client===owner&&event==='SIGNED_OUT'&&!state.demo){resetView();}});return client;}
  function monthBounds(day){
    const first=day.slice(0,7)+'-01',d=new Date(first+'T12:00:00Z');d.setUTCMonth(d.getUTCMonth()+1);
    return {day:first,start:core.dayStart(first),end:core.dayStart(d.toISOString().slice(0,10)),next:d.toISOString().slice(0,10)};
  }
  function weekBounds(){const start=core.monday($('week-date').value||core.dateKey());return {day:start,start:core.dayStart(start),end:core.dayStart(core.addDays(start,7))};}
  const range=()=>state.member&&!isAdmin()?monthBounds(selectedDay||core.dateKey()):weekBounds();
  function practitionerRange(member){return member.role==='practitioner'?monthBounds(selectedDay||core.dateKey()):weekBounds();}
  function options(id,items,allLabel){const target=$(id),old=target.value;target.replaceChildren();if(allLabel){const o=el('option',allLabel);o.value='';target.append(o);}for(const item of items){const o=el('option',item.name||item.display_name);o.value=item.id;target.append(o);}if([...target.options].some(o=>o.value===old))target.value=old;}
  function defaultTimes(){const selected=$('week-date').value;const day=state.member&&!isAdmin()?(selectedDay||core.dateKey()):core.monday()===selected?core.dateKey():selected;for(const prefix of ['window','event']){if(!$(`${prefix}-form`).dataset.editId){$(`${prefix}-start`).value=day+'T10:00';$(`${prefix}-end`).value=day+'T11:00';}}}
  function applyDefaultRoom(prefix){
    const form=$(prefix+'-form'),room=$(prefix+'-room');
    if(form.dataset.editId||form.dataset.roomChosen==='true'||(prefix==='event'&&$('event-status').value==='blocked'))return;
    const person=state.people.find(p=>p.id===$(prefix+'-practitioner').value);
    const preferred=state.rooms.find(r=>r.id===person?.default_room_id&&r.active);
    room.value=preferred?.id||room.options[0]?.value||'';
  }
  function bindRoomDefaults(prefix){
    $(prefix+'-room').addEventListener('change',()=>{$(prefix+'-form').dataset.roomChosen='true';});
    $(prefix+'-practitioner').addEventListener('change',()=>applyDefaultRoom(prefix));
    $(prefix+'-form').addEventListener('reset',()=>{delete $(prefix+'-form').dataset.roomChosen;});
  }

  // Progressive presentation layer: existing forms, handlers, permissions and SDK stay intact.
  const staffIcons={
    home:'<path d="M3 10l9-7 9 7v10H3zM9 20v-7h6v7"/>',
    calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-12 5h6"/>',
    booking:'<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 7h8m-8 4h8m-8 4 2 2 5-5"/>',
    clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    people:'<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6m3 9v-2a5 5 0 0 0-3-4"/>',
    room:'<path d="M4 21h16M6 21V3h12v18M14 12h.01"/>',
    plus:'<path d="M12 5v14M5 12h14"/>',check:'<path d="m5 12 4 4L19 6"/>',
    refresh:'<path d="M20 8a8 8 0 1 0 1 8M20 3v5h-5"/>',
    logout:'<path d="M10 4H4v16h6m4-4 5-4-5-4m-5 4h10"/>',
    edit:'<path d="m4 16 12-12 4 4L8 20H4zm10-10 4 4"/>',
    cancel:'<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6m0-6-6 6"/>',
    eye:'<path d="M2 12s3-6 10-6 10 6 10 6-3 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="2.5"/>',
    hide:'<path d="M3 3l18 18M2 12s3-6 10-6 10 6 10 6a15 15 0 0 1-3 3M15 18a12 12 0 0 1-3 0C5 18 2 12 2 12"/>',
    lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
    copy:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V4H4v12h4"/>',
    back:'<path d="m14 6-6 6 6 6"/>',next:'<path d="m10 6 6 6-6 6"/>',
    link:'<path d="M7 17 17 7M7 7h10v10"/>',info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v1"/>',
    mail:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
    filter:'<path d="M3 5h18l-7 8v6l-4 2v-8z"/>',
    history:'<path d="M3 12a9 9 0 1 0 3-7L3 8m0-5v5h5m4-1v5l4 2"/>'
  };
  function staffIcon(key){
    const node=el('span',undefined,'staff-icon');
    node.setAttribute('aria-hidden','true');
    node.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+(staffIcons[key]||staffIcons.info)+'</svg>';
    return node;
  }
  function buttonIcon(label,id){
    const t=(label||'').toLowerCase();
    if(id==='previous-week')return 'back';if(id==='next-week')return 'next';
    if(/sign out/.test(t))return 'logout';if(/refresh/.test(t))return 'refresh';
    if(/cancel|decline|deactivate|clear|start again/.test(t))return 'cancel';if(/edit/.test(t))return 'edit';
    if(/unpublish|hide/.test(t))return 'hide';if(/publish|preview/.test(t))return 'eye';
    if(/copy/.test(t))return 'copy';if(/add|create|invite/.test(t))return 'plus';
    if(/sign in|password/.test(t))return 'lock';if(/week|date/.test(t))return 'calendar';
    if(/activate|save|accept/.test(t))return 'check';return 'next';
  }
  function decorateStaffButtons(root=document){
    if(!root.querySelectorAll)return;
    root.querySelectorAll('button').forEach(b=>{
      if(b.querySelector('.staff-icon'))return;
      const t=b.textContent.trim();const key=buttonIcon(t,b.id);
      // Old arrow symbols are decorative; keep accessible names on icon-only controls.
      b.querySelectorAll('[aria-hidden="true"]').forEach(n=>n.remove());
      if(b.id==='previous-week'||b.id==='next-week')b.textContent='';
      b.prepend(staffIcon(key));
    });
  }
  let staffTab='overview',staffNav=null,staffPanels=null;
  function selectStaffTab(tab,scroll=false){
    if(!staffPanels||!staffNav)return;
    if(!isAdmin()&&(tab==='people'||tab==='rooms'))tab='overview';
    if(!Object.hasOwn(staffPanels,tab))tab='overview';
    const resetFilters=staffTab==='calendar'&&tab!=='calendar';
    staffTab=tab;
    if(resetFilters){if(isAdmin())$('person-filter').value='';$('room-filter').value='';}
    const ws=$('workspace-view');
    ws.dataset.staffTab=tab;
    ws.dataset.staffRole=isAdmin()?'admin':'practitioner';
    for(const [key,panel] of Object.entries(staffPanels))panel.classList.toggle('staff-screen-hidden',key!==tab);
    const calendarTab=isAdmin()&&(tab==='calendar'||tab==='bookings'||tab==='availability');
    $('staff-week-controls').hidden=!calendarTab;
    for(const btn of staffNav.querySelectorAll('[data-staff-tab]')){
      const active=btn.dataset.staffTab===tab;
      btn.setAttribute('aria-current',active?'page':'false');
      btn.hidden=(btn.dataset.staffAudience==='admin'&&!isAdmin())||(btn.dataset.staffAudience==='practitioner'&&isAdmin());
    }
    const heading=$('staff-screen-title');
    const titles={overview:'What would you like to do?',calendar:'Calendar',bookings:'Appointments',availability:'Working hours',people:'Staff members',rooms:'Rooms',requests:'Booking requests'};
    heading.textContent=isAdmin()?({overview:'Manage your centre',calendar:'Centre calendar',bookings:'Centre appointments',availability:'Staff working hours',people:'Practitioners',rooms:'Consulting rooms',requests:'Booking requests'}[tab]):titles[tab];
    $('workspace-heading').textContent=isAdmin()?'Administrator dashboard':'My workspace';
    if($('staff-practitioner-home'))$('staff-practitioner-home').hidden=isAdmin();
    if($('staff-admin-home'))$('staff-admin-home').hidden=!isAdmin();
    if($('staff-home-admin'))$('staff-home-admin').hidden=!isAdmin();
    if($('staff-home-subtitle'))$('staff-home-subtitle').textContent=state.demo?'Demo account · All changes are temporary.':isAdmin()?'Manage staff, rooms and appointments in one place.':'Manage your own appointments and working hours.';
    const hoursHelp=$('window-form').closest('.panel').querySelector('p.muted');if(hoursHelp)hoursHelp.textContent=(isAdmin()?'Select a practitioner, room and available hours.':'Choose your room and available hours.')+' No published hours means unavailable. Add and publish your slots each week; the suggested room can be changed.';
    syncBookingForm();
    const month=$('staff-month-layout');if(month)month.hidden=isAdmin();
    for(const id of ['week-calendar','staff-week-overview','calendar-summary']){const n=$(id);if(n)n.hidden=!isAdmin();}
    const legacy=$('week-calendar').closest('.calendar-panel');for(const n of legacy.querySelectorAll('.section-heading,.calendar-meta'))n.hidden=!isAdmin();
    if(resetFilters)render();
    if(scroll){heading.focus({preventScroll:true});heading.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});}
  }
  function initFriendlyWorkspace(){
    if(staffNav||!document.head||!document.querySelector||!document.createElement)return;
    const ws=$('workspace-view'),calendar=$('week-calendar').closest('.calendar-panel'),booking=$('event-form').closest('.panel'),availability=$('window-form').closest('.panel'),people=$('invite-form').closest('.panel'),rooms=$('room-form').closest('.panel');
    if(!ws||!calendar||!booking||!availability||!people||!rooms)return;
    const toolbar=calendar.querySelector('.calendar-toolbar');
    if(!toolbar)return;
    const shell=el('div',undefined,'staff-app-navigation');
    const nav=el('nav',undefined,'staff-app-nav');nav.setAttribute('aria-label','Staff workspace');
    const links=[['overview','Home','home','all'],['calendar','Calendar','calendar','all'],['bookings','Bookings','booking','all'],['people','Staff','people','admin'],['rooms','Rooms','room','admin'],['requests','Requests','mail','all'],['availability','My hours','clock','practitioner']];
    for(const [key,label,ico,audience] of links){
      const b=el('button',undefined,'staff-nav-button');b.type='button';b.dataset.staffTab=key;b.dataset.staffAudience=audience;
      b.append(staffIcon(ico),el('span',label));b.addEventListener('click',()=>selectStaffTab(key,true));nav.append(b);
    }
    shell.append(nav);const title=el('h2','Your week at a glance','staff-screen-title');title.id='staff-screen-title';title.tabIndex=-1;
    const controls=el('div',undefined,'staff-week-controls');controls.id='staff-week-controls';controls.append(toolbar);
    const privacy=ws.querySelector('.privacy-note');privacy.insertAdjacentElement('afterend',shell);shell.insertAdjacentElement('afterend',title);title.insertAdjacentElement('afterend',controls);
    const home=el('section',undefined,'staff-task-home');home.id='staff-task-home';
    const intro=el('p','Choose an option below to get started.','muted');intro.id='staff-home-subtitle';home.append(intro);
    const tasks=el('div',undefined,'staff-task-grid');tasks.id='staff-practitioner-home';
    function task(tab,title,description,icon){
      const b=el('button',undefined,'staff-task-card');b.type='button';b.append(staffIcon(icon));
      const copy=el('span',undefined,'staff-task-copy');copy.append(el('strong',title),el('small',description));b.append(copy,staffIcon('next'));
      b.addEventListener('click',()=>{selectStaffTab(tab,true);const f=tab==='bookings'?$('event-form'):tab==='availability'?$('window-form'):null;if(f){const details=f.closest('details');if(details)details.open=true;}});
      return b;
    }
    const inboxTask=task('requests','Booking requests','Accept or decline new appointment requests.','mail');inboxTask.id='staff-inbox-task';
    const available=task('availability','Set available','Choose the date and hours you can see clients.','check');
    const unavailable=task('bookings','Set unavailable','Block time when you cannot see clients.','cancel');
    unavailable.addEventListener('click',()=>{const form=$('event-form');delete form.dataset.editId;form.reset();defaultTimes();$('event-status').value='blocked';$('event-room').value='';syncBookingForm();});
    tasks.append(inboxTask,available,unavailable,task('calendar','My calendar','See your own appointments and working hours.','calendar'),task('bookings','My appointments','Add, change or cancel your appointments.','booking'));
    home.append(tasks);
    const adminHome=el('section',undefined,'staff-admin-home');adminHome.id='staff-admin-home';adminHome.hidden=true;
    const summary=el('div',undefined,'staff-admin-summary');summary.id='staff-admin-summary';summary.setAttribute('aria-label','Centre at a glance');
    adminHome.append(summary);
    const admin=el('section',undefined,'staff-home-admin');admin.id='staff-home-admin';admin.append(el('h3','Manage the centre'));
    const more=el('div',undefined,'staff-task-grid');more.append(
      task('people','Practitioners','Invite, view and manage staff accounts and public profiles.','people'),
      task('rooms','Consulting rooms','Add rooms and manage which rooms can be used.','room'),
      task('bookings','Appointments','Send a booking request or manage confirmed appointments.','booking'),
      task('requests','Booking requests','Track pending, accepted and declined requests.','mail'),
      task('calendar','Centre calendar','See the schedules of all staff and rooms.','calendar'),
      task('availability','Staff working hours','Review or set availability for a practitioner.','clock')
    );admin.append(more);adminHome.append(admin);
    const agenda=el('section',undefined,'staff-admin-agenda');agenda.id='staff-admin-agenda';adminHome.append(agenda);home.append(adminHome);
    controls.insertAdjacentElement('afterend',home);
    const requests=el('section',undefined,'panel');requests.id='staff-requests-panel';
    requests.append(el('h2','Booking requests'),el('p','Requests need a practitioner response before the calendar changes to Booked.','muted'));
    const requestCount=el('p',undefined,'staff-request-count');requestCount.id='staff-request-count';requests.append(requestCount);
    const requestRefresh=el('button',undefined,'button button-outline');requestRefresh.type='button';requestRefresh.append(staffIcon('refresh'),el('span','Refresh requests'));requestRefresh.addEventListener('click',()=>run(load));requests.append(requestRefresh);
    const requestList=el('div',undefined,'record-list');requestList.id='staff-request-list';requests.append(requestList);home.insertAdjacentElement('afterend',requests);
    staffPanels={overview:home,calendar,bookings:booking,availability,people,rooms,requests};staffNav=nav;
    booking.parentElement.classList.add('staff-planning');people.parentElement.classList.add('staff-planning');
    // Quick actions open the actual forms, not placeholder pages.
    const quick=el('div',undefined,'staff-quick-actions');
    for(const [key,label,ico] of [['bookings','Add a booking','plus'],['availability','Set working hours','clock']]){
      const b=el('button',undefined,'button button-outline');b.type='button';b.append(staffIcon(ico),el('span',label));b.addEventListener('click',()=>selectStaffTab(key,true));quick.append(b);
    }
    calendar.insertBefore(quick,calendar.firstChild);
    quick.hidden=true;
    initMonthCalendar(calendar);
    const labels={
      'workspace-heading':'Welcome','calendar-heading':'This week','availability-heading':'Add working hours','event-heading':'New appointment','admin-heading':'Centre management','team-heading':'Invite a staff member','rooms-heading':'Add a room',
      'login-heading':'Sign in','password-heading':'Create your password','demo-open':'Try the demo','refresh':'Refresh','logout':'Sign out',
      'invite-submit':'Invite practitioner','copy-invitation':'Copy private link','password-submit':'Save password'
    };
    for(const [id,label] of Object.entries(labels)){const node=$(id);if(node)node.textContent=label;}
    const changeLabel=(id,label)=>{const n=document.querySelector('label[for="'+id+'"]');if(n)n.textContent=label};
    for(const [id,label] of [['week-date','Choose a week'],['window-start','Start date and time'],['window-end','End date and time'],['event-start','Start date and time'],['event-end','End date and time'],['event-status','What are you adding?'],['event-title','Short appointment label (optional)'],['event-note','Note (optional)'],['invite-name','Full name'],['invite-email','Email address'],['invite-profession','Profession'],['room-name','Room name']])changeLabel(id,label);
    const publishLabel=document.querySelector('label[for="window-published"] span');if(publishLabel)publishLabel.textContent='Show these working hours on the public website';
    const texts=[[booking,'Fill in the details below, then select Save appointment.'],[availability,'Choose the room and times you are available.'],[people,'Enter their details. Their invitation email lets them choose a private password.'],[rooms,'Enter a name for the new room.']];
    for(const [p,t] of texts){const n=p.querySelector('p.muted');if(n)n.textContent=t;}
    for(const [id,label] of [['event-form','Save appointment'],['window-form','Save working hours'],['room-form','Save room']]){
      const b=$(id).querySelector('button[type=submit]');if(b)b.textContent=label;
    }
    const type=$('event-status');type.addEventListener('change',()=>{applyDefaultRoom('event');syncBookingForm();});
    const serviceLabel=el('label','What is the appointment for?');serviceLabel.htmlFor='staff-service-label';serviceLabel.id='staff-service-label-text';const serviceSelect=el('select');serviceSelect.id='staff-service-label';for(const value of ['General consultation','Counselling','Clinical psychology','Family mediation','Social work','Occupational therapy','Educational psychology','Other consultation']){const o=el('option',value);o.value=value;serviceSelect.append(o);}type.after(serviceLabel,serviceSelect);for(const o of type.options){if(o.value==='booked')o.textContent='Appointment';if(o.value==='blocked')o.textContent='Time off / unavailable';}
    const note=$('event-note'),noteLabel=document.querySelector('label[for=event-note]');
    const extra=el('details',undefined,'staff-extra');extra.append(el('summary','Add a note (optional)'));noteLabel.before(extra);extra.append(noteLabel,note);extra.append(el('p','Do not include medical or clinical information.','fine-print'));
    // Keep all existing records accessible, but separate them from the new-entry form.
    for(const [id,title] of [['event-list','Appointments in this period'],['window-list','Working hours in this period'],['team-list','Staff members'],['room-list','Existing rooms']]){
      const list=$(id),h=el('h3',title,'staff-record-heading');list.before(h);
    }
    const privacyCopy=privacy.querySelector('p');if(privacyCopy)privacyCopy.textContent='Private staff area. Visitors only see whether a time is available or booked.';
    const css=el('style');css.id='staff-friendly-ui';css.textContent=`
    .staff-icon{width:20px;height:20px;display:inline-flex;align-items:center;justify-content:center;flex:none;vertical-align:middle;color:inherit}.staff-icon svg{width:100%;height:100%;display:block}.staff-app-navigation{position:sticky;top:0;z-index:5;background:var(--cream);padding:10px 0 14px;margin-bottom:8px}.staff-app-nav{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px;padding:8px;border:1px solid var(--line);background:var(--white);border-radius:18px;box-shadow:0 8px 30px #193b2f0b}.staff-nav-button{border:0;background:transparent;color:var(--ink);min-width:0;min-height:64px;border-radius:12px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;font-size:12px;font-weight:650;transition:background .2s,transform .2s}.staff-nav-button .staff-icon{width:24px;height:24px}.staff-nav-button:hover{background:var(--surface)}.staff-nav-button[aria-current=page]{background:var(--green);color:#fff}.staff-nav-button:active{transform:scale(.97)}.staff-screen-title{font:650 clamp(23px,3vw,32px)/1.25 system-ui,sans-serif;letter-spacing:-.03em;margin:22px 0 14px;scroll-margin-top:110px}.staff-week-controls{background:var(--white);border:1px solid var(--line);border-radius:16px;padding:0 18px;margin:0 0 18px}.staff-week-controls .calendar-toolbar{border:0;padding:14px 0}.staff-screen-hidden{display:none!important}.staff-planning{display:block!important}.staff-planning>.panel{max-width:100%;margin-bottom:18px}.staff-quick-actions{display:flex;gap:12px;flex-wrap:wrap;margin:0 0 20px}.staff-quick-actions .button{min-height:46px}.staff-main .panel{border-radius:18px;box-shadow:0 8px 28px #193b2f08}.staff-main .panel h2,.staff-main .panel h3{font:650 clamp(20px,2.7vw,29px)/1.25 system-ui,sans-serif;letter-spacing:-.03em}.staff-main .workspace-intro h1{font:700 clamp(30px,4.4vw,48px)/1.15 system-ui,sans-serif;letter-spacing:-.04em}.staff-main .list-actions button{min-height:44px;gap:6px}.staff-main .list-actions .staff-icon{width:16px;height:16px}.staff-main .button-small{gap:6px}.staff-main .status.error{background:#fff0e8;color:#762e18}.staff-main .admin-section{margin-top:0;border-top:0;padding-top:0}.staff-main .admin-section>.section-heading{display:none}.staff-main #workspace-view:not([data-staff-tab=people]):not([data-staff-tab=rooms]) .admin-section{display:none}.staff-main .calendar-day.today{outline:2px solid #708e61;outline-offset:-2px}.staff-main .calendar-entry{transition:transform .2s,box-shadow .2s}.staff-main .calendar-entry:hover{transform:translateY(-2px);box-shadow:0 5px 12px #193b2f12}.staff-main .week-controls{flex-wrap:wrap}.staff-main .week-controls #staff-this-week{padding:8px 12px;min-height:44px}.staff-main .calendar-day .empty-state{font-size:11px;padding:10px 4px}.staff-main #staff-week-overview>.calendar-day{border-left:3px solid #78936e}.staff-main #staff-week-overview>.calendar-day:nth-child(2){border-left-color:#9b8269}.staff-main #staff-week-overview>.calendar-day:nth-child(3){border-left-color:#648b99}.staff-main #staff-week-overview>.calendar-day:nth-child(4){border-left-color:#9b86a7}.staff-main .privacy-note{margin-bottom:12px}.staff-main .privacy-note p{font-size:13px}.staff-main .field-grid label{font-size:13px}.staff-main .staff-screen-title:focus{outline:none}.staff-main .staff-planning .record-list{margin-top:22px}.staff-main .auth-panel .button{gap:10px}
    @media(max-width:900px){.staff-app-navigation{position:fixed;top:auto;bottom:0;left:0;right:0;z-index:15;background:var(--white);padding:5px 7px calc(5px + env(safe-area-inset-bottom));margin:0;box-shadow:0 -8px 28px #193b2f19}.staff-app-nav{border:0;padding:0;gap:3px;box-shadow:none;border-radius:0}.staff-nav-button{min-height:58px;font-size:10px;gap:4px}.staff-nav-button .staff-icon{width:22px;height:22px}.staff-main:has(#workspace-view:not([hidden])){padding-bottom:100px}.staff-screen-title{scroll-margin-top:15px}.staff-week-controls{padding:0 12px}.staff-quick-actions .button{flex:1;min-width:130px;font-size:12px;padding:10px}.staff-main .calendar-panel{padding:16px}.staff-main .calendar-day{min-height:80px}.staff-main .planning-grid>.panel{padding:20px}.staff-main .week-controls #staff-this-week{width:100%}}
    .staff-task-home{padding:0 0 28px}.staff-task-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}.staff-task-card{display:flex;align-items:center;gap:18px;text-align:left;min-height:116px;padding:22px;border:1px solid var(--line);border-radius:12px;background:var(--white);color:var(--ink);transition:transform .2s,border-color .2s}.staff-task-card:hover{border-color:var(--accent);transform:translateY(-2px)}.staff-task-card:active{transform:scale(.99)}.staff-task-card>.staff-icon:first-child{width:49px;height:49px;padding:12px;border-radius:10px;background:var(--accent);color:var(--accent-ink)}.staff-task-card>.staff-icon:last-child{margin-left:auto;color:var(--muted);width:18px;height:18px}.staff-task-copy{display:grid;gap:5px;min-width:0}.staff-task-copy strong{font-size:18px;font-weight:800;line-height:1.25}.staff-task-copy small{color:var(--muted);font-size:13px;line-height:1.5}.staff-home-admin{margin-top:30px}.staff-home-admin h3{font-size:18px!important;font-weight:800}.staff-main .staff-app-nav{grid-template-columns:repeat(4,minmax(0,1fr))}.staff-main .workspace-intro .eyebrow,.staff-main .panel>.eyebrow,.staff-main .calendar-panel .section-heading .eyebrow{display:none}.staff-main .privacy-note{font-size:11px;padding:10px 14px}.staff-extra{margin:16px 0 8px}.staff-extra summary{cursor:pointer;font-size:13px;font-weight:700;padding:10px 0}.staff-record-heading{margin:30px 0 8px!important;padding-top:18px;border-top:1px solid var(--line);font-size:19px!important}.staff-main .staff-record-heading+.record-list{margin-top:4px;border-top:0}.staff-main .staff-week-controls{margin-bottom:12px}.staff-main #workspace-view:not([data-staff-tab=calendar]) .staff-week-controls .filter-field{display:none}.staff-main .staff-task-home .muted{font-size:14px}.staff-main .staff-week-controls .calendar-toolbar{gap:10px}.staff-main .staff-task-home .staff-task-card:focus-visible{outline:2px solid var(--accent)}
    .staff-main #workspace-view[data-staff-role=admin] .staff-app-nav{grid-template-columns:repeat(5,minmax(0,1fr))}.staff-admin-summary{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-bottom:26px}.staff-admin-stat{display:flex;flex-direction:column;gap:6px;min-width:0;padding:18px;background:var(--surface);border:1px solid var(--line);border-radius:10px}.staff-admin-stat>.staff-icon{color:var(--accent);width:23px;height:23px}.staff-admin-stat strong{font-size:30px;line-height:1.2;letter-spacing:-.04em}.staff-admin-stat small{color:var(--muted);font-size:12px;line-height:1.4}.staff-admin-agenda{margin-top:26px;padding:18px;background:var(--surface);border:1px solid var(--line);border-radius:10px}.staff-admin-agenda h3{font-size:19px;letter-spacing:-.025em;font-weight:800}.staff-admin-agenda .list-actions{width:auto}.staff-admin-agenda .empty-state{padding:14px}.staff-admin-home .staff-home-admin{margin-top:0}
    .staff-request-count{font-weight:800;color:var(--text)}.staff-request-card{display:grid;gap:8px;padding:16px 0;border-bottom:1px solid var(--line)}.staff-request-card .list-actions{width:auto}.staff-request-card .request-status{font-weight:800;font-size:12px}.staff-request-card .request-status.pending{color:var(--lilac)}.staff-request-card .request-status.accepted{color:var(--accent)}.staff-request-card .request-status.declined{color:var(--muted)}.staff-main #workspace-view[data-staff-role=admin] .staff-app-nav{grid-template-columns:repeat(6,minmax(0,1fr))}.staff-main #workspace-view[data-staff-role=practitioner] .staff-app-nav{grid-template-columns:repeat(5,minmax(0,1fr))}
    @media(max-width:640px){.staff-admin-summary{gap:7px}.staff-admin-stat{padding:12px 9px}.staff-admin-stat strong{font-size:25px}.staff-admin-stat small{font-size:10px}.staff-admin-stat>.staff-icon{width:19px;height:19px}}
    .staff-month-layout{display:grid;grid-template-columns:minmax(0,1.45fr) minmax(245px,1fr);gap:18px;align-items:start}.staff-month-heading{display:flex;align-items:center;gap:8px;justify-content:space-between;margin-bottom:12px}.staff-month-heading h3{font-size:22px!important;margin:0}.staff-month-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:5px}.staff-month-weekday{text-align:center;font-size:11px;color:var(--muted);font-weight:700;padding:5px 0}.staff-month-day{min-height:64px;padding:5px;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;gap:4px;background:var(--surface2);color:var(--text);border:1px solid var(--line);border-radius:8px;font-weight:700;min-width:0}.staff-month-day[aria-pressed=true]{outline:2px solid var(--accent);outline-offset:-2px;background:var(--raised)}.staff-month-day.today .staff-date-number{color:var(--lilac)}.staff-day-markers{display:flex;flex-wrap:wrap;gap:3px;justify-content:center}.staff-day-dot{width:8px;height:8px;border-radius:50%;display:inline-block;background:var(--muted)}.staff-day-dot.available{background:#78ad55}.staff-day-dot.booked{background:#d58c82}.staff-day-dot.blocked{background:#a0a2a5}.staff-day-dot.pending{background:#e2b34a}.staff-month-day-label{font-size:9px;color:var(--muted);line-height:1.1}.staff-month-legend{display:flex;flex-wrap:wrap;gap:12px;margin:12px 0;font-size:11px}.staff-month-legend span{display:flex;align-items:center;gap:5px}.staff-month-side{display:grid;gap:12px}.staff-month-side section{padding:16px;border:1px solid var(--line);border-radius:10px;background:var(--surface2)}.staff-month-side h3{font-size:18px!important;letter-spacing:-.02em!important;margin:0 0 10px}.staff-month-side .button{width:100%;margin-top:8px;min-height:42px}.staff-month-side .list-item{padding:10px 0}.staff-month-side .list-actions{width:100%}.staff-month-side .empty-state{padding:12px}.staff-month-time-row{display:grid;grid-template-columns:1fr 1fr;gap:8px}.staff-month-time-row input{min-width:0}.staff-month-side .check-label{margin:12px 0}.staff-month-side .calendar-entry{padding:12px}.staff-month-side .calendar-entry strong{font-size:14px}.staff-month-side .calendar-entry p{font-size:12px;margin:4px 0;color:var(--muted)}
    @media(max-width:900px){.staff-month-layout{grid-template-columns:1fr}.staff-month-day{min-height:55px}.staff-month-side{grid-template-columns:1fr}}
    @media(max-width:420px){.staff-month-grid{gap:3px}.staff-month-day{min-height:48px;padding:3px;font-size:12px}.staff-month-day-label{display:none}.staff-month-heading h3{font-size:17px!important}.staff-month-heading .icon-button{width:36px;min-height:36px}}
    @media(max-width:640px){.staff-task-grid{grid-template-columns:1fr;gap:10px}.staff-task-card{padding:16px;min-height:85px;gap:12px}.staff-task-copy strong{font-size:16px}.staff-task-copy small{font-size:12px}.staff-task-card>.staff-icon:first-child{width:42px;height:42px;padding:10px}.staff-home-admin{margin-top:24px}.staff-main .workspace-intro{margin-bottom:12px}.staff-main .workspace-actions .button,.staff-main .workspace-actions .text-button{min-height:44px}.staff-main .staff-screen-title{margin:18px 0 8px}}
    @media(prefers-reduced-motion:reduce){.staff-task-card{transition:none}.staff-nav-button,.staff-main .calendar-entry{transition:none;transform:none!important}}
    @media print{.staff-app-navigation,.staff-quick-actions,.staff-week-controls,.staff-screen-title{display:none!important}}
    `;document.head.append(css);
    decorateStaffButtons();
  }

  async function emailAdminRequest(record){
    if(state.demo||!isAdmin()||!client)throw Error('An active administrator login is required.');
    const {data,error}=await client.auth.getSession();if(error||!data?.session)throw Error('Please sign in again.');
    const response=await fetch(config.url+'/functions/v1/isiyalo-email-admin',{method:'POST',headers:{'Content-Type':'application/json',apikey:config.publishableKey,Authorization:'Bearer '+data.session.access_token},body:JSON.stringify(record),credentials:'omit',referrerPolicy:'no-referrer'});
    const result=await response.json().catch(()=>({}));if(!response.ok||!result.ok)throw Error(result.message||'Email management is unavailable.');return result;
  }
  function showWorkspace(){
    if(!isAdmin()){clearClientContact();$('booking-client-name').value='';$('booking-client-email').value='';$('booking-client-notifications').checked=false;}
    $('login-view').hidden=true;$('password-view').hidden=true;$('workspace-view').hidden=false;$('team-admin').hidden=!isAdmin();if(isAdmin())window.IsiyaloEmailAdmin?.connect({demo:state.demo,request:emailAdminRequest});else window.IsiyaloEmailAdmin?.reset();
    document.querySelectorAll('.admin-only').forEach(e=>e.hidden=!isAdmin());
    $('user-label').textContent=(isAdmin()?'Centre administrator':'Practitioner')+' · '+(state.demo?'Demo account':state.user.email);
    $('demo-label').hidden=!state.demo;
    options('person-filter',state.people.filter(p=>p.active),isAdmin()?'All practitioners':null);options('room-filter',state.rooms.filter(r=>r.active),'All rooms');
    for(const prefix of ['window','event']){options(prefix+'-practitioner',state.people.filter(p=>p.active));options(prefix+'-room',state.rooms.filter(r=>r.active),prefix==='event'?'No room · absence/block only':null);$(prefix+'-practitioner').disabled=!isAdmin();if(!isAdmin())$(prefix+'-practitioner').value=state.member.practitioner_id;applyDefaultRoom(prefix);}
    if(!isAdmin())$('person-filter').value=state.member.practitioner_id;
    initFriendlyWorkspace();selectStaffTab(staffTab);defaultTimes();render();
  }
  function filtered(rows){const r=range();return rows.filter(item=>core.overlaps(item,{starts_at:r.start,ends_at:r.end})&&(!$('person-filter').value||item.practitioner_id===$('person-filter').value)&&(!$('room-filter').value||item.room_id===$('room-filter').value));}
  function entry(item,kind){const node=el('div',undefined,'calendar-entry '+kind);node.append(el('span',core.clock(item.starts_at)+'–'+core.clock(item.ends_at),'calendar-time'));node.append(el('strong',personName(item.practitioner_id),'calendar-practitioner'));node.append(el('span',roomName(item.room_id),'calendar-room'));node.append(el('span',kind==='available'?'Public availability':kind==='unpublished'?'Private working hours':item.status==='blocked'?'Unavailable / blocked':'Booked','calendar-detail'));return node;}
  function action(label,fn){const b=el('button',label,'button button-small');b.type='button';b.prepend(staffIcon(buttonIcon(label)));b.addEventListener('click',()=>run(fn));return b;}
  function listItem(parent,title,detail,buttons=[]){const row=el('div',undefined,'list-item'),copy=el('div',undefined,'list-copy');copy.append(el('strong',title),el('p',detail));row.append(copy);const actions=el('div',undefined,'list-actions');buttons.forEach(b=>actions.append(b));row.append(actions);parent.append(row);}
  function edit(item,type){const form=$(type+'-form');form.dataset.editId=item.id;$(type+'-practitioner').value=item.practitioner_id;$(type+'-room').value=item.room_id||'';$(type+'-start').value=core.localInput(item.starts_at);$(type+'-end').value=core.localInput(item.ends_at);if(type==='window')$('window-published').checked=item.published;else{$('event-status').value=item.status;$('event-title').value=item.title||'';$('event-note').value=item.private_note||'';const extra=$('event-note').closest('details');if(extra)extra.open=Boolean(item.private_note);}selectStaffTab(type==='window'?'availability':'bookings');form.scrollIntoView({block:'start',behavior:'smooth'});$(type+'-start').focus();status('Editing '+(type==='window'?'offered hours':'calendar entry')+'. Save the form to apply your changes.');}
  // Weekly overview and cancellation history use only the already-authorised in-memory rows.
  // Nothing is persisted or requested from another practitioner's calendar.
  function renderOverview(events,windows,cancelled){
    const parent=$('week-calendar').parentElement;
    let overview=$('staff-week-overview');
    if(!overview){
      overview=el('div',undefined,'calendar-meta');overview.id='staff-week-overview';
      overview.setAttribute('role','region');overview.setAttribute('aria-label','Weekly overview');
      overview.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:10px;padding:12px 0';
      parent.insertBefore(overview,$('week-calendar'));
    }
    overview.replaceChildren();
    for(const [label,count] of [['Bookings',events.filter(e=>e.status==='booked').length],['Blocked times',events.filter(e=>e.status==='blocked').length],['Published windows',windows.filter(w=>w.published).length],['Cancelled entries',cancelled.length]]){
      const tile=el('div',undefined,'calendar-day');tile.style.cssText='min-height:88px;padding:14px;background:var(--surface)';
      const number=el('strong',String(count));number.style.cssText='display:block;font:32px/1.2 Georgia,serif;margin-bottom:5px';
      tile.append(number,el('span',label,'fine-print'));overview.append(tile);
    }
    let history=$('staff-cancelled-history');
    if(!history){
      history=el('details',undefined,'record-list');history.id='staff-cancelled-history';
      $('event-list').insertAdjacentElement('afterend',history);
    }
    history.replaceChildren();
    const summary=el('summary','Cancelled entries ('+cancelled.length+')');summary.style.cssText='cursor:pointer;font-weight:600;padding:16px 0;min-height:44px';history.append(summary);
    history.append(el('p','Retained calendar history for the selected week and filters. Cancelled entries no longer reserve rooms or practitioners.','fine-print'));
    if(!cancelled.length)history.append(el('p','No cancelled entries in this view.','empty-state'));
    for(const item of cancelled){listItem(history,item.title||'Cancelled appointment',personName(item.practitioner_id)+' · '+core.dayLabel(core.dateKey(item.starts_at))+' '+core.clock(item.starts_at)+'–'+core.clock(item.ends_at)+' · '+roomName(item.room_id));}
  }
  function initMonthCalendar(parent){
    const layout=el('div',undefined,'staff-month-layout');layout.id='staff-month-layout';layout.hidden=true;
    const left=el('section');const head=el('div',undefined,'staff-month-heading');
    function monthButton(label,icon,delta){const b=el('button',undefined,'icon-button');b.type='button';b.setAttribute('aria-label',label);b.append(staffIcon(icon));b.addEventListener('click',()=>run(async()=>{const d=new Date((selectedDay||core.dateKey()).slice(0,7)+'-01T12:00:00Z');d.setUTCMonth(d.getUTCMonth()+delta);selectedDay=d.toISOString().slice(0,10);await load();}));return b;}
    const title=el('h3','Month');title.id='staff-month-title';head.append(monthButton('Previous month','back',-1),title,monthButton('Next month','next',1));left.append(head);
    const today=el('button',undefined,'button button-outline');today.type='button';today.append(staffIcon('calendar'),el('span','Today'));today.addEventListener('click',()=>run(async()=>{selectedDay=core.dateKey();await load();}));left.append(today);
    const grid=el('div',undefined,'staff-month-grid');grid.id='staff-month-grid';grid.setAttribute('aria-label','Select a calendar date');left.append(grid);
    const legend=el('div',undefined,'staff-month-legend');for(const [label,key] of [['Available','available'],['Booked','booked'],['Unavailable','blocked'],['Request','pending']]){const n=el('span');n.append(el('i',undefined,'staff-day-dot '+key),el('span',label));legend.append(n);}left.append(legend);
    const side=el('div',undefined,'staff-month-side');
    const controls=el('section');const dayTitle=el('h3','Selected date');dayTitle.id='staff-selected-date';controls.append(dayTitle,el('p','Choose the hours you are available or unavailable.','muted'));
    const roomLabel=el('label','Room');roomLabel.htmlFor='staff-month-room';const room=el('select');room.id='staff-month-room';controls.append(roomLabel,room);
    const times=el('div',undefined,'staff-month-time-row');for(const [key,label,value] of [['start','From','09:00'],['end','Until','17:00']]){const box=el('div'),lab=el('label',label),input=el('input');input.type='time';input.id='staff-month-'+key;lab.htmlFor=input.id;input.value=value;box.append(lab,input);times.append(box);}controls.append(times);
    function dayAction(label,icon,available){const b=el('button',undefined,available?'button':'button button-outline');b.type='button';b.append(staffIcon(icon),el('span',label));b.addEventListener('click',()=>run(async()=>{if(isAdmin()||!state.member?.practitioner_id)throw Error('Practitioner access required.');const day=selectedDay||core.dateKey();if(day<core.dateKey())throw Error('Choose today or a future date.');const start=core.localToISO(day+'T'+$('staff-month-start').value),end=core.localToISO(day+'T'+$('staff-month-end').value);core.validateRange(start,end);const record={practitioner_id:state.member.practitioner_id,room_id:available?room.value||null:null,starts_at:start,ends_at:end};if(available){if(!record.room_id)throw Error('Choose a consulting room.');record.published=true;const existing=state.windows.find(w=>w.practitioner_id===record.practitioner_id&&w.room_id===record.room_id&&w.starts_at===start&&w.ends_at===end);await save('isiyalo_availability_windows',record,existing?.id);}else{record.status='blocked';record.title='Unavailable';record.private_note='';await save('isiyalo_calendar_events',record);}status(available?'Availability saved for '+core.dayLabel(day)+'.':'Unavailable time saved for '+core.dayLabel(day)+'.');}));return b;}
    controls.append(dayAction('Set available','check',true),dayAction('Set unavailable','cancel',false),el('p','Available hours are published. Existing confirmed bookings must be managed before blocking overlapping time.','fine-print'));
    const agenda=el('section');agenda.id='staff-day-agenda';const monthly=el('section');monthly.id='staff-month-agenda';side.append(controls,agenda,monthly);layout.append(left,side);parent.append(layout);
  }
  function renderMonthCalendar(){
    const layout=$('staff-month-layout');if(!layout)return;layout.hidden=isAdmin();if(isAdmin())return;
    selectedDay=selectedDay||core.dateKey();const month=monthBounds(selectedDay),grid=$('staff-month-grid');
    const owner=state.member?.practitioner_id;
    const events=state.events.filter(e=>e.practitioner_id===owner&&e.status!=='cancelled'),windows=state.windows.filter(w=>w.practitioner_id===owner),requests=(state.requests||[]).filter(q=>q.practitioner_id===owner&&q.status==='pending');
    const on=(rows,day)=>rows.filter(e=>core.overlaps(e,{starts_at:core.dayStart(day),ends_at:core.dayStart(core.addDays(day,1))}));
    $('staff-month-title').textContent=new Intl.DateTimeFormat('en-ZA',{month:'long',year:'numeric',timeZone:'Africa/Johannesburg'}).format(new Date(month.day+'T12:00:00Z'));
    grid.replaceChildren();for(const name of ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'])grid.append(el('div',name,'staff-month-weekday'));
    const offset=(new Date(month.day+'T12:00:00Z').getUTCDay()+6)%7;for(let i=0;i<offset;i++)grid.append(el('span'));
    for(let day=month.day;day<month.next;day=core.addDays(day,1)){
      const b=el('button',undefined,'staff-month-day');b.type='button';b.setAttribute('aria-pressed',String(day===selectedDay));b.classList.toggle('today',day===core.dateKey());b.append(el('span',String(Number(day.slice(-2))),'staff-date-number'));
      const dayEvents=on(events,day),dayWindows=on(windows,day),pending=on(requests,day),marks=el('span',undefined,'staff-day-markers'),labels=[];
      for(const [label,key,yes] of [['Available hours','available',dayWindows.some(w=>w.published)],['Booked','booked',dayEvents.some(e=>e.status==='booked')],['Unavailable','blocked',dayEvents.some(e=>e.status==='blocked')],['Request','pending',pending.length]])if(yes){marks.append(el('i',undefined,'staff-day-dot '+key));labels.push(label);}
      b.append(marks,el('span',labels.length?labels[0]:'Not set','staff-month-day-label'));b.setAttribute('aria-label',core.dayLabel(day)+': '+(labels.join(', ')||'No hours set'));
      b.addEventListener('click',()=>{if(busy)return;selectedDay=day;renderMonthCalendar();const target=[...grid.querySelectorAll('button')].find(n=>n.getAttribute('aria-pressed')==='true');target?.focus({preventScroll:true});});grid.append(b);
    }
    $('staff-selected-date').textContent=core.dayLabel(selectedDay);
    options('staff-month-room',state.rooms.filter(r=>r.active),'Choose a room');if(state.rooms.filter(r=>r.active).length===1)$('staff-month-room').value=state.rooms.find(r=>r.active).id;
    const agenda=$('staff-day-agenda');agenda.replaceChildren(el('h3','On '+core.dayLabel(selectedDay)));
    const selectedEvents=on(events,selectedDay),selectedWindows=on(windows,selectedDay),selectedRequests=on(requests,selectedDay);
    function appointmentCard(parent,item,label,kind){const c=el('div',undefined,'calendar-entry '+kind);c.append(el('strong',label),el('p',core.dayLabel(core.dateKey(item.starts_at))+' · '+core.clock(item.starts_at)+'–'+core.clock(item.ends_at)),el('p',roomName(item.room_id)));parent.append(c);return c;}
    for(const item of selectedEvents.sort((a,b)=>a.starts_at.localeCompare(b.starts_at))){const card=appointmentCard(agenda,item,item.status==='blocked'?'Unavailable':item.title||'Appointment',item.status);if(item.status==='blocked'){const undo=action('Remove unavailable time',()=>save('isiyalo_calendar_events',{status:'cancelled'},item.id));card.append(undo);}else card.append(el('span','Booked','fine-print'));}
    for(const w of selectedWindows){const card=appointmentCard(agenda,w,w.published?'Available hours':'Hidden hours','available');card.append(action(w.published?'Hide availability':'Publish availability',()=>save('isiyalo_availability_windows',{published:!w.published},w.id)));}
    for(const req of selectedRequests){const card=appointmentCard(agenda,req,req.service_label||'General consultation','unpublished');card.append(el('p','Waiting for your response'));card.append(action('Accept',()=>answerBookingRequest(req,true)),action('Decline',()=>{if(window.confirm('Decline this appointment?'))return answerBookingRequest(req,false);}));}
    if(!selectedEvents.length&&!selectedWindows.length&&!selectedRequests.length)agenda.append(el('p','Nothing scheduled for this date.','empty-state'));
    const monthly=$('staff-month-agenda');monthly.replaceChildren(el('h3','Appointments this month'));const booked=events.filter(e=>e.status==='booked').sort((a,b)=>a.starts_at.localeCompare(b.starts_at));
    for(const item of booked)appointmentCard(monthly,item,item.title||'Appointment','booked');if(!booked.length)monthly.append(el('p','No confirmed appointments this month.','empty-state'));
  }
  function renderAdminHome(){
    const summary=$('staff-admin-summary'),agenda=$('staff-admin-agenda');if(!summary||!agenda)return;
    summary.replaceChildren();agenda.replaceChildren();if(!isAdmin())return;
    const currentWeek=range().day===core.monday();
    const bookings=state.events.filter(e=>e.status==='booked');
    for(const [label,count,icon] of [['Active practitioners',state.people.filter(p=>p.active).length,'people'],['Active rooms',state.rooms.filter(r=>r.active).length,'room'],['Pending requests',(state.requests||[]).filter(r=>r.status==='pending').length,'mail']]){
      const card=el('div',undefined,'staff-admin-stat');card.append(staffIcon(icon),el('strong',String(count)),el('small',label));summary.append(card);
    }
    agenda.append(el('h3',currentWeek?'Today at the centre':'Selected week'));
    const today=core.dateKey();
    const upcoming=currentWeek?bookings.filter(e=>core.overlaps(e,{starts_at:core.dayStart(today),ends_at:core.dayStart(core.addDays(today,1))})):bookings;
    upcoming.sort((a,b)=>a.starts_at.localeCompare(b.starts_at));
    if(!upcoming.length)agenda.append(el('p',currentWeek?'No appointments scheduled for today.':'No appointments in this week.','empty-state'));
    for(const e of upcoming.slice(0,5))listItem(agenda,personName(e.practitioner_id),core.dayLabel(core.dateKey(e.starts_at))+' · '+core.clock(e.starts_at)+'–'+core.clock(e.ends_at)+' · '+roomName(e.room_id));
    const all=el('button',undefined,'button button-outline');all.type='button';all.append(staffIcon('calendar'),el('span','View centre calendar'));all.addEventListener('click',()=>selectStaffTab('calendar',true));agenda.append(all);
  }
  function syncBookingForm(){
    const form=$('event-form');if(!form)return;
    const request=isAdmin()&&!form.dataset.editId&&$('event-status').value==='booked';
    $('booking-client-fields').hidden=!request;$('booking-client-fields').disabled=!request;
    for(const id of ['staff-service-label','staff-service-label-text']){const n=$(id);if(n)n.hidden=!request;}
    const submit=form.querySelector('button[type=submit]');if(submit){submit.textContent=request?'Send booking request':$('event-status').value==='blocked'?'Save unavailable time':'Save appointment';submit.prepend(staffIcon(request?'mail':'check'));}
    const title=$('event-title'),label=document.querySelector('label[for=event-title]'),help=$('event-title-help'),extra=$('event-note').closest('details');
    [title,label,help,extra].forEach(n=>{if(n)n.hidden=request;});
    const message=form.closest('.panel').querySelector('p.muted');if(message)message.textContent=request?'Choose the practitioner, room and time. They must accept before it becomes booked.':$('event-status').value==='blocked'?'Choose the time you are unavailable. Leave the room blank to block your whole schedule.':'Choose the appointment details, then save.';
    const heading=$('event-heading');if(heading)heading.textContent=request?'Request an appointment':$('event-status').value==='blocked'?'Set unavailable':'Appointment';
  }
  function clientContactValues(prefix){
    const name=$(prefix+'-name').value.trim(),email=$(prefix+'-email').value.trim().toLowerCase(),notifications=$(prefix+'-notifications').checked;
    if((name||email||notifications)&&(name.length<2||name.length>120||!email||!$(prefix+'-email').checkValidity()))throw Error('Enter the client’s full name and a valid email address, or leave the contact fields empty.');
    if(/[\u0000-\u001f\u007f]/.test(name+email))throw Error('Use plain contact details.');
    return {name,email,notifications};
  }
  function clearClientContact(){
    ++contactRevision;const form=$('client-contact-form');if(!form)return;
    form.reset();delete form.dataset.sourceType;delete form.dataset.sourceId;$('client-contact-summary').textContent='';$('client-contact-panel').hidden=true;
  }
  async function openClientContact(sourceType,item){
    if(!isAdmin())throw Error('Administrator access is required.');
    clearClientContact();const revision=contactRevision,current=epoch,owner=state.user?.id;
    let contact=null;
    if(state.demo)contact=state.demoContacts?.[sourceType+'/'+item.id]||null;
    else{const result=await client.rpc('isiyalo_get_booking_contact',{p_source_type:sourceType,p_source_id:item.id});if(current!==epoch||revision!==contactRevision||!isAdmin()||state.user?.id!==owner)return;if(result.error)throw Error('The client email preferences could not be loaded.');contact=result.data;}
    if(current!==epoch||revision!==contactRevision||!isAdmin())return;
    const form=$('client-contact-form');form.dataset.sourceType=sourceType;form.dataset.sourceId=item.id;
    $('client-contact-name').value=contact?.name||'';$('client-contact-email').value=contact?.email||'';$('client-contact-notifications').checked=Boolean(contact?.notifications);
    $('client-contact-summary').textContent=personName(item.practitioner_id)+' · '+core.dayLabel(core.dateKey(item.starts_at))+' '+core.clock(item.starts_at)+(sourceType==='request'?' · '+(item.status==='accepted'?'Accepted request':item.status==='declined'?'Declined request':'Pending request — not confirmed'):' · Confirmed appointment');
    selectStaffTab('bookings');$('client-contact-panel').hidden=false;$('client-contact-panel').scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  }
  async function createBookingRequest(record){
    const req={practitioner_id:record.practitioner_id,room_id:record.room_id,starts_at:record.starts_at,ends_at:record.ends_at,service_label:$('staff-service-label')?.value||'General consultation'};
    const contact=clientContactValues('booking-client');
    if(Date.parse(req.starts_at)<=Date.now())throw Error('Choose a future appointment time.');
    if(state.demo){
      if((state.requests||[]).some(r=>r.status==='pending'&&r.practitioner_id===req.practitioner_id&&r.room_id===req.room_id&&r.starts_at===req.starts_at&&r.ends_at===req.ends_at))throw Error('That request already exists.');
      const id=crypto.randomUUID();(state.requests||=[]).push({...req,id,status:'pending'});if(contact.name||contact.email)(state.demoContacts||={})['request/'+id]=contact;render();
    }else{
      const result=await client.rpc('isiyalo_create_client_booking_request',{p_practitioner_id:req.practitioner_id,p_room_id:req.room_id,p_starts_at:req.starts_at,p_ends_at:req.ends_at,p_service_label:req.service_label,p_name:contact.name,p_email:contact.email,p_notifications:contact.notifications});
      if(result.error)throw Error(result.error.code==='23505'?'That request already exists.':'Unable to send request. Check the details and try again.');
      await load();
    }
    status('Request sent. Waiting for the practitioner to accept.');selectStaffTab('requests',true);
  }
  async function answerBookingRequest(req,accept){
    if(!state.demo&&(isAdmin()||state.member.practitioner_id!==req.practitioner_id))throw Error('Only the assigned practitioner can answer this request.');
    if(accept&&Date.parse(req.starts_at)<=Date.now())throw Error('This time has passed. Decline the request and ask for a new time.');
    if(state.demo){
      if(req.status!=='pending')throw Error('This request has already been answered.');
      if(accept){const event={id:crypto.randomUUID(),practitioner_id:req.practitioner_id,room_id:req.room_id,starts_at:req.starts_at,ends_at:req.ends_at,status:'booked',title:req.service_label||'General consultation',private_note:''};if(core.conflict(state.events,event))throw Error('That practitioner or room is already booked or unavailable.');state.events.push(event);}
      req.status=accept?'accepted':'declined';
    }else{
      const result=await client.rpc('isiyalo_respond_booking_request',{p_id:req.id,p_accept:accept});
      if(result.error)throw Error(result.error.code==='23P01'?'That time is already booked or unavailable. The request is still pending.':'Could not respond. Refresh the requests and try again.');
    }
    if(accept){selectedDay=core.dateKey(req.starts_at);$('week-date').value=core.monday(selectedDay);await load();selectStaffTab('calendar',true);status('Appointment accepted. Your calendar now shows Booked.');}
    else{await load();status('Appointment declined. No time was booked.');}
  }
  function renderRequests(){
    const list=$('staff-request-list'),count=$('staff-request-count');if(!list||!count)return;
    list.replaceChildren();const requests=state.requests||[];
    const pending=requests.filter(r=>r.status==='pending').length;
    count.textContent=pending+' awaiting a response';
    const task=$('staff-inbox-task');if(task){const title=task.querySelector('strong');if(title)title.textContent='Booking requests'+(pending?' ('+pending+')':'');}
    if(!requests.length){list.append(el('p','No booking requests yet.','empty-state'));return;}
    const sorted=[...requests].sort((a,b)=>(a.status==='pending'?0:1)-(b.status==='pending'?0:1)||a.starts_at.localeCompare(b.starts_at));
    for(const req of sorted){const card=el('div',undefined,'staff-request-card');card.append(el('strong',req.service_label||'General consultation'),el('span',personName(req.practitioner_id),'muted'),el('span',core.dayLabel(core.dateKey(req.starts_at))+' · '+core.clock(req.starts_at)+'–'+core.clock(req.ends_at)+' · '+roomName(req.room_id)),el('span',req.status==='pending'?'Waiting for acceptance':req.status==='accepted'?'Accepted':'Declined','request-status '+req.status));
      if(req.status==='pending'&&(!isAdmin()||state.demo)){const buttons=el('div',undefined,'list-actions');const accept=action(state.demo&&isAdmin()?'Accept (demo practitioner)':'Accept',()=>answerBookingRequest(req,true));const decline=action('Decline',()=>{if(window.confirm('Decline this appointment request?'))return answerBookingRequest(req,false);});buttons.append(accept,decline);card.append(buttons);}
      if(isAdmin()){const contacts=el('div',undefined,'list-actions');contacts.append(action('Client emails',()=>openClientContact('request',req)));card.append(contacts);}
      list.append(card);
    }
  }
  function render(){
    const grid=$('week-calendar');grid.replaceChildren();const r=range(),events=filtered(state.events).filter(e=>e.status!=='cancelled'),windows=filtered(state.windows);
    for(let i=0;i<7;i++){const day=core.addDays(r.day,i),section=el('section',undefined,'calendar-day');if(day===core.dateKey())section.classList.add('today');section.append(el('h3',core.dayLabel(day)+(day===core.dateKey()?' · Today':''),'day-heading'));const items=[...windows.map(w=>({...w,kind:w.published?'available':'unpublished'})),...events.map(e=>({...e,kind:e.status}))].filter(e=>core.overlaps(e,{starts_at:core.dayStart(day),ends_at:core.dayStart(core.addDays(day,1))})).sort((a,b)=>a.starts_at.localeCompare(b.starts_at));if(!items.length)section.append(el('p','No calendar entries','empty-state'));items.forEach(item=>section.append(entry(item,item.kind)));grid.append(section);}
    renderOverview(events,windows,filtered(state.events).filter(e=>e.status==='cancelled'));
    $('calendar-summary').textContent=`${events.filter(e=>e.status==='booked').length} bookings · ${windows.length} offered windows · South African time (SAST). Bookings and blocks override offered hours.`;
    const eventList=$('event-list'),windowList=$('window-list');eventList.replaceChildren();windowList.replaceChildren();
    for(const item of events){listItem(eventList,item.title||'Private appointment',`${personName(item.practitioner_id)} · ${core.dayLabel(core.dateKey(item.starts_at))} ${core.clock(item.starts_at)}–${core.clock(item.ends_at)} · ${roomName(item.room_id)}`+(item.private_note?' · '+item.private_note:''),[action('Edit',()=>edit(item,'event')),...(isAdmin()&&item.status==='booked'?[action('Client emails',()=>openClientContact('event',item))]:[]),action('Cancel appointment',()=>{if(window.confirm('Cancel this appointment or blocked time?'))return save('isiyalo_calendar_events',{status:'cancelled'},item.id);})]);}
    for(const item of windows){listItem(windowList,personName(item.practitioner_id),`${core.dayLabel(core.dateKey(item.starts_at))} ${core.clock(item.starts_at)}–${core.clock(item.ends_at)} · ${roomName(item.room_id)} · ${item.published?'Published':'Unpublished'}`,[action('Edit',()=>edit(item,'window')),action(item.published?'Unpublish':'Publish',()=>save('isiyalo_availability_windows',{published:!item.published},item.id))]);}
    if(!events.length)eventList.append(el('p','No bookings or blocked times in this period.','empty-state'));if(!windows.length)windowList.append(el('p','No working hours yet. Add some using the form above.','empty-state'));
    if(isAdmin()){
      const team=$('team-list');team.replaceChildren();state.people.forEach(p=>listItem(team,p.display_name,(p.profession||'Practitioner')+' · '+(p.default_room_id?roomName(p.default_room_id):'No default room')+' · '+(p.active?'Active':'Inactive')+' · '+(p.published?'Public profile':'Unpublished profile'),[action(p.published?'Hide profile':'Publish profile',()=>save('isiyalo_practitioners',{published:!p.published},p.id)),action(p.active?'Deactivate':'Activate',()=>save('isiyalo_practitioners',{active:!p.active,published:p.active?false:p.published},p.id))]));if(!state.people.length)team.append(el('p','No practitioners yet. Use the form above to invite one.','empty-state'));
      const rooms=$('room-list');rooms.replaceChildren();state.rooms.forEach(r=>listItem(rooms,r.name,r.active?'Active room':'Inactive room',[action(r.active?'Deactivate':'Activate',()=>save('isiyalo_rooms',{active:!r.active},r.id))]));
    }
    renderAdminHome();renderRequests();renderMonthCalendar();
    decorateStaffButtons($('workspace-view'));
    if(staffNav)selectStaffTab(staffTab);
  }
  async function loadData(){
    const current=++epoch;if(state.demo){showWorkspace();return;}
    const sdk=setupClient(),{data:userData,error:userError}=await sdk.auth.getUser();if(current!==epoch)return;if(userError||!userData.user?.email_confirmed_at)throw Error('Your verified staff login is required.');
    const user=userData.user;const member=await sdk.from('isiyalo_team_members').select('role,practitioner_id,active').eq('user_id',user.id).eq('active',true).maybeSingle();if(current!==epoch)return;if(member.error||!member.data)throw Error('This account has no active staff access. Contact the centre administrator.');
    const r=practitionerRange(member.data);const results=await Promise.all([sdk.from('isiyalo_practitioners').select('id,display_name,profession,published,active,default_room_id').order('display_name'),sdk.from('isiyalo_rooms').select('id,name,active').order('name'),sdk.from('isiyalo_availability_windows').select('id,practitioner_id,room_id,starts_at,ends_at,published').lt('starts_at',r.end).gt('ends_at',r.start).order('starts_at').limit(1001),sdk.from('isiyalo_calendar_events').select('id,practitioner_id,room_id,starts_at,ends_at,status,title,private_note').lt('starts_at',r.end).gt('ends_at',r.start).order('starts_at').limit(1001),sdk.from('isiyalo_booking_requests').select('id,practitioner_id,room_id,starts_at,ends_at,status,created_at,responded_at,event_id,service_label').order('created_at',{ascending:false}).limit(1000)]);
    if(current!==epoch)return;if(results.some(v=>v.error))throw Error('The calendars could not be loaded. Check your connection and staff access.');if(results.some(v=>v.data.length>1000))throw Error('Too many entries for this view. Please contact the administrator.');
    state={demo:false,user,member:member.data,people:results[0].data,rooms:results[1].data,windows:results[2].data,events:results[3].data,requests:results[4].data};showWorkspace();status('Calendar up to date.');
  }
  async function load(){try{await loadData();}catch(error){if(!state.demo)resetView();throw error;}}
  async function save(table,record,id){
    if(state.demo){const key=table==='isiyalo_calendar_events'?'events':table==='isiyalo_availability_windows'?'windows':table==='isiyalo_rooms'?'rooms':'people';if(key==='events'&&core.conflict(state.events,{...state.events.find(e=>e.id===id),...record,id}))throw Error('That practitioner or room is already booked during these times.');if(id)Object.assign(state[key].find(e=>e.id===id),record);else state[key].push({...record,id:crypto.randomUUID()});showWorkspace();status('Saved in the demo. No real records changed.');return;}
    const request=id?client.from(table).update(record).eq('id',id).select('id'):client.from(table).insert(record).select('id');const result=await request;
    if(result.error){if(result.error.code==='23P01')throw Error('That practitioner or room is already booked during these times. Choose another time or room.');if(result.error.code==='42501')throw Error('You do not have permission to change this calendar.');throw Error('This change was not saved. Check the room, practitioner and time range.');}if(!result.data?.length)throw Error('This change was not saved. Your access may have changed.');await load();status('Changes saved.');
  }
  async function run(fn){if(busy)return;busy=true;const controls=[...document.querySelectorAll('button,input,select,textarea')].map(control=>[control,control.disabled]);controls.forEach(([control])=>control.disabled=true);try{await fn();}catch(error){status(error.message||'The action could not be completed.',true);}finally{controls.forEach(([control,disabled])=>control.disabled=disabled);if(state.member)for(const id of ['window-practitioner','event-practitioner'])$(id).disabled=!isAdmin();busy=false;}}
  function dateRecord(prefix){const record={practitioner_id:$(prefix+'-practitioner').value,room_id:$(prefix+'-room').value||null,starts_at:core.localToISO($(prefix+'-start').value),ends_at:core.localToISO($(prefix+'-end').value)};core.validateRange(record.starts_at,record.ends_at);if(!record.practitioner_id)throw Error('Choose a practitioner.');return record;}
  for(const prefix of ['window','event'])bindRoomDefaults(prefix);
  for(const prefix of ['window','event']){$(prefix+'-form').addEventListener('submit',event=>{event.preventDefault();run(async()=>{const record=dateRecord(prefix),form=$(prefix+'-form');if(prefix==='window'){if(!record.room_id)throw Error('Choose a room for the offered hours.');record.published=$('window-published').checked;}else{record.status=$('event-status').value;record.title=$('event-title').value.trim()||'Private appointment';record.private_note=$('event-note').value.trim();if(record.status==='booked'&&!record.room_id)throw Error('A booked appointment needs a room.');}if(prefix==='event'&&isAdmin()&&!form.dataset.editId&&record.status==='booked'){await createBookingRequest(record);}else{await save(prefix==='window'?'isiyalo_availability_windows':'isiyalo_calendar_events',record,form.dataset.editId);}delete form.dataset.editId;form.reset();showWorkspace();});});const clear=action('Start again',()=>{delete $(prefix+'-form').dataset.editId;$(prefix+'-form').reset();showWorkspace();});$(prefix+'-form').append(clear);}
  $('client-contact-close').addEventListener('click',clearClientContact);
  $('client-contact-form').addEventListener('submit',event=>{event.preventDefault();run(async()=>{
    if(!isAdmin())throw Error('Administrator access is required.');
    const form=$('client-contact-form'),sourceType=form.dataset.sourceType,sourceId=form.dataset.sourceId,contact=clientContactValues('client-contact'),current=epoch,revision=contactRevision,owner=state.user?.id;
    if(!['request','event'].includes(sourceType)||!sourceId)throw Error('Choose an appointment first.');
    if(state.demo){const key=sourceType+'/'+sourceId;if(contact.name||contact.email)(state.demoContacts||={})[key]=contact;else delete state.demoContacts?.[key];}
    else{const result=await client.rpc('isiyalo_set_booking_contact',{p_source_type:sourceType,p_source_id:sourceId,p_name:contact.name,p_email:contact.email,p_notifications:contact.notifications});if(current!==epoch||revision!==contactRevision||!isAdmin()||state.user?.id!==owner)return;if(result.error)throw Error('Client email preferences could not be saved.');}
    if(current!==epoch||revision!==contactRevision||!isAdmin())return;clearClientContact();status(state.demo?'Demo client email preferences updated. No contact details or emails were sent.':contact.notifications?'Client appointment emails enabled. A pending request is still awaiting practitioner acceptance.':'Client contact preferences saved. Future appointment emails are off.');
  });});
  $('login-form').addEventListener('submit',event=>{event.preventDefault();run(async()=>{const sdk=setupClient(),result=await sdk.auth.signInWithPassword({email:$('login-email').value.trim(),password:$('login-password').value});$('login-password').value='';if(result.error)throw Error('Sign-in failed. Check your email, password and account activation.');try{await load();}catch(error){await sdk.auth.signOut({scope:'local'});resetView();throw error;}});});
  $('logout').addEventListener('click',()=>run(async()=>{const sdk=client;client=null;let serverError=false;if(sdk&&!state.demo){try{const result=await sdk.auth.signOut({scope:'local'});serverError=Boolean(result.error);}catch(_){serverError=true;}finally{try{await sdk.auth.stopAutoRefresh();}catch(_){serverError=true;}}}resetView();status(serverError?'Signed out of this tab. The server sign-out could not be confirmed.':'You have signed out.');}));
  $('refresh').addEventListener('click',()=>run(async()=>{try{await load();}catch(error){resetView();throw error;}}));
  const todayButton=el('button','This week','button button-outline');todayButton.type='button';todayButton.id='staff-this-week';todayButton.setAttribute('aria-label','Return to the current week');$('week-date').parentElement.parentElement.append(todayButton);
  todayButton.addEventListener('click',()=>run(async()=>{$('week-date').value=core.monday();await load();}));
  $('week-date').value=core.monday();$('week-date').addEventListener('change',()=>run(async()=>{$('week-date').value=core.monday($('week-date').value||core.dateKey());await load();}));
  $('previous-week').addEventListener('click',()=>run(async()=>{$('week-date').value=core.addDays(core.monday($('week-date').value),-7);await load();}));$('next-week').addEventListener('click',()=>run(async()=>{$('week-date').value=core.addDays(core.monday($('week-date').value),7);await load();}));
  for(const id of ['person-filter','room-filter'])$(id).addEventListener('change',render);
  $('invite-form').addEventListener('submit',event=>{event.preventDefault();run(async()=>{if(!isAdmin())throw Error('Administrator access is required.');const form=$('invite-form'),record={displayName:$('invite-name').value.trim(),email:$('invite-email').value.trim(),profession:$('invite-profession').value.trim(),role:'practitioner'};$('invitation-result').hidden=true;$('invitation-link').value='';if(state.demo){state.people.push({id:crypto.randomUUID(),display_name:record.displayName+' (demo)',profession:record.profession,published:false,active:true});form.reset();showWorkspace();status('Demo practitioner added. No account, email or invitation was created.');return;}const {data:session}=await client.auth.getSession();const response=await fetch(config.url+'/functions/v1/isiyalo-team-admin',{method:'POST',headers:{'Content-Type':'application/json',apikey:config.publishableKey,Authorization:'Bearer '+session.session.access_token},body:JSON.stringify(record),credentials:'omit',referrerPolicy:'no-referrer'});const data=await response.json().catch(()=>({}));if(!response.ok||!data.ok)throw Error(typeof data.message==='string'?data.message:'The invitation could not be created.');const link=new URL(data.activationUrl);if(link.origin!==location.origin||link.pathname!==location.pathname||!link.hash.includes('token_hash='))throw Error('An unexpected invitation link was returned. Contact the administrator.');await load();$('invitation-link').value=link.href;$('invitation-result').hidden=false;form.reset();status(data.emailStatus==='sent'?'Invitation email accepted for delivery. The practitioner can use its private link to create a password.':'Account created. The invitation email was not confirmed. Share the private activation link only with the intended practitioner; do not create the account again.');});});
  $('copy-invitation').addEventListener('click',()=>run(async()=>{if(!$('invitation-link').value)return;try{await navigator.clipboard.writeText($('invitation-link').value);status('Private invitation link copied. Share it only with its intended recipient.');}catch(_){$('invitation-link').select();status('Select and copy the private link.');}}));
  $('room-form').addEventListener('submit',event=>{event.preventDefault();run(async()=>{if(!isAdmin())throw Error('Administrator access is required.');const name=$('room-name').value.trim();if(!name)throw Error('Enter a room name.');await save('isiyalo_rooms',{name,active:true});$('room-form').reset();});});
  $('demo-open').addEventListener('click',()=>{if(busy)return;++epoch;const day=core.monday();state={demo:true,user:{email:'Demo administrator'},member:{role:'admin'},people:[{id:'demo-a',display_name:'Sample practitioner A',profession:'Counselling · demonstration',active:true,published:true},{id:'demo-b',display_name:'Sample practitioner B',profession:'Psychology · demonstration',active:true,published:true}],rooms:[{id:'demo-room-1',name:'Sample room 1',active:true},{id:'demo-room-2',name:'Sample room 2',active:true}],windows:[],events:[]};for(let i=0;i<5;i++){for(const [person,room]of [['demo-a','demo-room-1'],['demo-b','demo-room-2']]){state.windows.push({id:crypto.randomUUID(),practitioner_id:person,room_id:room,starts_at:core.localToISO(core.addDays(day,i)+'T10:00'),ends_at:core.localToISO(core.addDays(day,i)+'T17:00'),published:true});}}state.requests=[{id:crypto.randomUUID(),practitioner_id:'demo-b',room_id:'demo-room-2',starts_at:core.localToISO(core.addDays(core.dateKey(),1)+'T14:00'),ends_at:core.localToISO(core.addDays(core.dateKey(),1)+'T15:00'),status:'pending'}];state.events.push({id:crypto.randomUUID(),practitioner_id:'demo-a',room_id:'demo-room-1',starts_at:core.localToISO(day+'T11:00'),ends_at:core.localToISO(day+'T12:00'),status:'booked',title:'Sample appointment',private_note:'Demonstration only — no client record.'});$('week-date').value=day;showWorkspace();status('');});
  const practitionerDemo=el('button',undefined,'button button-outline full-width');practitionerDemo.id='practitioner-demo-open';practitionerDemo.type='button';practitionerDemo.style.marginTop='10px';practitionerDemo.append(staffIcon('people'),el('span','Try practitioner demo'));$('demo-open').insertAdjacentElement('afterend',practitionerDemo);
  practitionerDemo.addEventListener('click',()=>{
    if(busy)return;
    $('demo-open').click();
    if(!state.demo)return;
    state.member={role:'practitioner',practitioner_id:'demo-b'};state.user={email:'Demo practitioner'};
    state.people=state.people.filter(p=>p.id==='demo-b');state.windows=state.windows.filter(w=>w.practitioner_id==='demo-b');state.events=state.events.filter(e=>e.practitioner_id==='demo-b');state.requests=(state.requests||[]).filter(q=>q.practitioner_id==='demo-b').map(q=>({...q,service_label:'Counselling'}));
    const d=core.dateKey();state.events.push({id:crypto.randomUUID(),practitioner_id:'demo-b',room_id:'demo-room-2',starts_at:core.localToISO(d+'T10:00'),ends_at:core.localToISO(d+'T11:00'),status:'booked',title:'General consultation',private_note:''});selectedDay=d;staffTab='calendar';showWorkspace();status('');
  });
  $('password-form').addEventListener('submit',event=>{event.preventDefault();run(async()=>{const password=$('new-password').value;if(password.length<12||password!==$('confirm-password').value)throw Error('Use matching passwords with at least 12 characters.');const result=await setupClient().auth.updateUser({password});if(result.error)throw Error('Your password could not be set. Request a fresh invitation from the administrator.');$('password-form').reset();await load();});});
  // Use the Xigazeni light/dark theme interaction, without storing staff data.
  function setupStaffTheme(){
    const root=document.documentElement;
    let theme='dark';
    try{const saved=localStorage.getItem('isiyalo-staff-theme');if(saved==='light'||saved==='dark')theme=saved;}catch(_){}
    const toggle=el('button',undefined,'icon-button staff-theme-toggle');
    toggle.id='staff-theme-toggle';toggle.type='button';
    const moon='<path d="M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11Z"/>';
    const sun='<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/>';
    function apply(){
      root.dataset.staffTheme=theme;
      const icon=el('span',undefined,'staff-icon');icon.setAttribute('aria-hidden','true');
      icon.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+(theme==='dark'?sun:moon)+'</svg>';
      toggle.replaceChildren(icon);
      const label=theme==='dark'?'Switch to light mode':'Switch to dark mode';
      toggle.setAttribute('aria-label',label);toggle.title=label;
      const meta=document.querySelector('meta[name="theme-color"]');if(meta)meta.content=theme==='dark'?'#0c0e12':'#f8f8f5';
    }
    toggle.addEventListener('click',()=>{theme=theme==='dark'?'light':'dark';try{localStorage.setItem('isiyalo-staff-theme',theme);}catch(_){}apply();});
    document.querySelector('.header-inner').append(toggle);apply();
    const back=document.querySelector('.back-link');if(back){back.textContent='Website';back.prepend(staffIcon('link'));}
    const lead=$('login-view').querySelector('.lead');if(lead)lead.textContent='Manage appointments, working hours and consulting rooms in one simple workspace.';
    const welcome=$('login-view').querySelector('h1');if(welcome){welcome.replaceChildren(document.createTextNode('Your work.'),document.createElement('br'),el('em','Made simpler.'));}
    $('login-heading').textContent='Sign in';
    $('demo-open').textContent='Try the demo';
  }
  setupStaffTheme();
  decorateStaffButtons();
  const fragment=new URLSearchParams(location.hash.slice(1)),token=fragment.get('token_hash'),type=fragment.get('type');
  if(token){history.replaceState(null,'',location.pathname);run(async()=>{if(type!=='invite')throw Error('Use the invitation supplied by your administrator.');const result=await setupClient().auth.verifyOtp({token_hash:token,type:'invite'});if(result.error)throw Error('This invitation is invalid or has expired. Contact your administrator.');$('login-view').hidden=true;$('password-view').hidden=false;$('new-password').focus();status('Invitation verified. Choose a private password to activate your login.');});}
})();
