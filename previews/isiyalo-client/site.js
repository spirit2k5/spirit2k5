(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const menu = $('menu'), nav = $('nav'), root = document.documentElement;
  const closeMenu = () => { nav.classList.remove('open'); menu.setAttribute('aria-expanded', 'false'); menu.setAttribute('aria-label','Open navigation menu'); };
  menu.addEventListener('click', () => { const open = nav.classList.toggle('open'); menu.setAttribute('aria-expanded', String(open)); menu.setAttribute('aria-label',open?'Close navigation menu':'Open navigation menu'); });
  nav.querySelectorAll('a').forEach(a => a.addEventListener('click', closeMenu));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && nav.classList.contains('open')) { closeMenu(); menu.focus(); } });
  menu.setAttribute('aria-label','Open navigation menu');
  let dark = false;
  try { dark = localStorage.getItem('isiyalo-theme') === 'dark'; } catch (_) { /* Theme storage is optional. */ }
  function applyTheme() {
    root.dataset.wellnessTheme = dark ? 'dark' : 'light';
    $('wellness-theme-toggle').setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
    $('wellness-theme-toggle').setAttribute('aria-pressed', String(dark));
    $('wellness-theme-toggle').innerHTML = dark ? '<svg class="polish-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z"/></svg>' : '<svg class="polish-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11Z"/></svg>';
  }
  applyTheme();
  $('wellness-theme-toggle').addEventListener('click', () => { dark = !dark; applyTheme(); try { localStorage.setItem('isiyalo-theme', dark ? 'dark' : 'light'); } catch (_) {} });
  const docks = [...document.querySelectorAll('[data-dock]')];
  function active(id) { docks.forEach(a => { if (a.dataset.dock === id) a.setAttribute('aria-current','location'); else a.removeAttribute('aria-current'); }); }
  docks.forEach(a => a.addEventListener('click', () => active(a.dataset.dock)));
  const currentPage=document.body.dataset.experiencePage||'index';
  const sectionForPage=currentPage==='practitioners'?'practitioners':currentPage==='consultation'?'consultation':currentPage==='index'?'home':'services';
  active(location.hash.slice(1) || sectionForPage);
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => entries.forEach(e => { if (e.isIntersecting) active(e.target.id); }), {rootMargin:'-15% 0px -55% 0px'});
    docks.forEach(a => { const section = $(a.dataset.dock); if (section) observer.observe(section); });
  }

  const form = $('intake-form');
  if (!form) return;
  const params = new URLSearchParams(location.search);
  const requestedService = params.get('service');
  const practiceServices = ['practicecare','room_hire'];
  const practiceMode = practiceServices.includes(requestedService) || params.get('audience')==='practitioner';
  const selectService=$('service');
  [...selectService.options].forEach(option=>{if(practiceServices.includes(option.value)!==practiceMode)option.remove();});
  if(requestedService && [...selectService.options].some(o=>o.value===requestedService))selectService.value=requestedService;
  if($('intake-audience-label'))$('intake-audience-label').textContent=practiceMode?'Practitioner enquiry':'Client and community enquiry';
  if($('intake-switch')){const link=$('intake-switch');link.href=practiceMode?'consultation.html':'consultation.html?service=practicecare';link.textContent=practiceMode?'Looking for personal or family support?':'Looking for PracticeCare or room hire?';}
  if(practiceMode){
    if($('intake-title'))$('intake-title').textContent='Support for your practice.';
    if($('intake-introduction'))$('intake-introduction').textContent='Choose PracticeCare or consulting room hire. Tell us your professional discipline and practice requirements so our team can assist you.';
  }
  const config = window.ISIYALO_INTAKE || {};
  const ready = config.enabled === true && /^https:\/\/[a-z0-9]+\.supabase\.co\/functions\/v1\/submit-isiyalo-intake$/.test(config.functionUrl || '');
  const panels = [...form.querySelectorAll('[data-step]')];
  const labels = ['Your service','Your details','Your support','Review & consent'];
  const counsellingConsent = 'I understand that counselling sessions are confidential within professional and legal limits. I consent to participate in counselling services provided by Isiyalo Wellness Centre.';
  const enquiryConsent = 'I consent to Isiyalo Wellness Centre and the selected provider using the contact details I supply to respond to this enquiry. This is a request for contact, not consent to treatment or a confirmed appointment.';
  const dateZA = () => new Intl.DateTimeFormat('en-CA', {timeZone:'Africa/Johannesburg',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  $('signature-date').value = dateZA();
  $('signature-date').max = dateZA();
  $('date-of-birth').max = dateZA();
  let currentStep = 1, busy = false, requestId = null, completed = false;
  function isCounselling() { return $('service').value === 'counselling'; }
  function isPracticeEnquiry() { return ['practicecare','room_hire'].includes($('service').value); }
  function updateDiscipline() {
    const needed=isPracticeEnquiry(), select=$('practitioner-discipline'), other=$('other-discipline');
    $('practitioner-discipline-fields').hidden=!needed;
    select.disabled=!needed; select.required=needed;
    const custom=needed && select.value==='Other';
    $('other-discipline-fields').hidden=!custom;other.disabled=!custom;other.required=custom;
    if(!custom)other.setCustomValidity('');
  }
  function practiceDiscipline() {
    if(!isPracticeEnquiry()) return '';
    return $('practitioner-discipline').value==='Other' ? $('other-discipline').value.trim() : $('practitioner-discipline').value;
  }
  function provider() { return 'isiyalo'; }
  function value(name) { return String(new FormData(form).get(name) || '').trim(); }
  function updateContact() {
    const email = $('method').value === 'email';
    $('email').required = email; $('phone').required = !email;
    $('email-required').textContent = email ? '*' : ''; $('phone-required').textContent = email ? '' : '*';
  }
  function resetAcceptances() { $('consent-accepted').checked = false; $('terms-accepted').checked = false; }
  function updateClinical() {
    const counselling=isCounselling();
    [['medication-details','medication'],['previous-details','previous-counselling']].forEach(([details,choice])=>{$(details).disabled=!counselling||$(choice).value!=='yes';});
    $('medication-details').required=counselling&&$('medication').value==='yes';
    $('other-challenge').disabled=!counselling||!form.querySelector('input[name="challenges"][value="other"]').checked;
  }
  function updateService() {
    const counselling = isCounselling();
    updateDiscipline();
    $('date-of-birth').required = counselling;
    form.querySelector('label[for="date-of-birth"]').textContent = counselling ? 'Date of birth *' : 'Date of birth';
    $('counselling-fields').hidden = !counselling; $('enquiry-fields').hidden = counselling;
    $('counselling-fields').querySelectorAll('input,select,textarea').forEach(el => el.disabled = !counselling);
    ['date-of-birth','home-address','emergency-name','emergency-phone'].forEach(id=>{const el=$(id);el.disabled=!counselling;});
    $('date-of-birth').parentElement.hidden=!counselling;
    $('home-address').hidden=!counselling;form.querySelector('label[for="home-address"]').hidden=!counselling;
    $('emergency-name').closest('.field-grid').hidden=!counselling;
    updateClinical();
    $('enquiry').disabled = counselling;
    $('support-heading').textContent = counselling ? 'Your counselling intake.' : isPracticeEnquiry() ? 'Tell us about your practice needs.' : 'Tell us about your enquiry.';
    $('provider-note').textContent = counselling ? 'Provider: Isiyalo Wellness Centre. You can complete your counselling intake and consent in the following steps.' : isPracticeEnquiry() ? 'Tell us your practice discipline and requirements. The centre will contact you about PracticeCare or consulting room arrangements.' : 'The Isiyalo team will assign the appropriate practitioner and discuss availability and any additional consent.';
    $('consent-text').textContent = counselling ? counsellingConsent : enquiryConsent;
    $('consent-label').textContent = counselling ? 'I have read and accept the Isiyalo counselling consent above. *' : 'I have read and accept the enquiry consent above. *';
    resetAcceptances();
  }
  function review() {
    const list = $('request-review'); list.replaceChildren();
    const rows = [['Service', $('service').selectedOptions[0].textContent],['Name',value('fullName')],['Contact',value('preferredContact') === 'email' ? value('email') : value('phone')],['Provider','Isiyalo Wellness Centre']];
    if(isPracticeEnquiry()) rows.splice(1,0,['Practice discipline',practiceDiscipline()]);
    rows.forEach(([term,detail]) => { const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=term;dd.textContent=detail;list.append(dt,dd); });
  }
  function step(n) {
    currentStep=n; panels.forEach(el => el.hidden=Number(el.dataset.step)!==n);
    form.querySelectorAll('.step-progress span').forEach((el,i)=>el.classList.toggle('active',i<n));
    $('step-label').textContent=`Step ${n} of 4 · ${labels[n-1]}`;
    $('form-error').hidden=true;
    if(n===4) review();
    const heading=panels[n-1].querySelector('h3'); heading.focus({preventScroll:true}); heading.scrollIntoView({block:'start',behavior:'instant'});
  }
  function validatePanel() {
    if(currentStep===1 && isPracticeEnquiry() && $('practitioner-discipline').value==='Other'){
      $('other-discipline').setCustomValidity(practiceDiscipline().length<2?'Please enter your practice discipline.':'');
    }
    const invalid = [...panels[currentStep-1].querySelectorAll('input,select,textarea')].find(el=>!el.disabled&&!el.checkValidity());
    if(invalid) { step(currentStep);invalid.reportValidity();invalid.focus();return false; }
    if(currentStep===2 && !value('phone') && !value('email')) { error('Please provide a phone number or email address.');return false; }
    if(currentStep===2&&isCounselling()) { const dob=value('dateOfBirth'),today=dateZA();const age=Number(today.slice(0,4))-Number(dob.slice(0,4))-(today.slice(5)<dob.slice(5)?1:0);if(age<18){error('For a client under 18, please call 081 346 8914 so the centre can arrange the appropriate guardian consent.');return false;} }
    if(currentStep===2&&isCounselling()&&Boolean(value('emergencyContactName'))!==Boolean(value('emergencyContactPhone'))){error('Please provide both the emergency contact name and number, or leave both empty.');return false;}
    return true;
  }
  function error(message) { $('form-error').textContent=message;$('form-error').hidden=false; }
  form.querySelectorAll('[data-next]').forEach(b=>b.addEventListener('click',()=>{if(validatePanel())step(Math.min(4,currentStep+1));}));
  form.querySelectorAll('[data-back]').forEach(b=>b.addEventListener('click',()=>step(Math.max(1,currentStep-1))));
  document.querySelectorAll('[data-choice]').forEach(a=>a.addEventListener('click',event=>{if(!a.getAttribute('href')?.startsWith('#'))return;if(busy){event.preventDefault();return;}if(completed)return;if(a.dataset.choice&&[...$('service').options].some(o=>o.value===a.dataset.choice))$('service').value=a.dataset.choice;updateService();currentStep=1;panels.forEach((el,i)=>el.hidden=i!==0);$('step-label').textContent='Step 1 of 4 · Your service';form.querySelectorAll('.step-progress span').forEach((el,i)=>el.classList.toggle('active',i===0));}));
  $('service').addEventListener('change',updateService);
  $('practitioner-discipline').addEventListener('change',updateDiscipline);
  $('other-discipline').addEventListener('input',()=>{$('other-discipline').setCustomValidity('');});
  $('method').addEventListener('change',updateContact);
  $('medication').addEventListener('change',updateClinical);$('previous-counselling').addEventListener('change',updateClinical);
  form.querySelector('input[name="challenges"][value="other"]').addEventListener('change',updateClinical);
  form.addEventListener('input',()=>{if(!busy){requestId=null;} });
  updateService();updateContact();
  $('submit-request').disabled=!ready;
  if(ready) { $('connection-notice').textContent='Your request will be sent to authorised Isiyalo staff for follow-up. An appointment is confirmed separately by the centre.';$('submit-help').textContent='Check your answers and both acceptances before sending. No payment is taken here.'; }
  function payload() {
    const personal={}; ['fullName','dateOfBirth','phone','email','homeAddress','emergencyContactName','emergencyContactPhone','preferredContact'].forEach(key=>personal[key]=value(key));
    const counselling={};
    if(isCounselling()) { ['reason','otherChallenge','previousCounselling','previousCounsellingDetails','goals','emotionalWellbeing','medication','medicationDetails','medicalConditions'].forEach(key=>counselling[key]=value(key)); counselling.challenges=new FormData(form).getAll('challenges'); }
    const challengeLabels={stress:'Stress',anxiety:'Anxiety',relationships:'Relationship difficulties',grief:'Grief/Loss',emotional_overwhelm:'Emotional overwhelm',family:'Family issues',self_esteem:'Self-esteem challenges',spiritual:'Spiritual concerns',other:'Other'};
    if(counselling.challenges)counselling.challenges=counselling.challenges.map(key=>challengeLabels[key]);
    return {submissionId:requestId,service:value('service').replaceAll('_','-'),provider:provider(),...personal,address:personal.homeAddress,homeAddress:undefined,...counselling,...(isPracticeEnquiry()?{practitionerDiscipline:practiceDiscipline()}:{}),enquiry:isCounselling()?'':value('enquiry'),consent:$('consent-accepted').checked,consentVersion:isCounselling()?'isiyalo-counselling-consent-2026-12-06-v2':'contact-request-2026-12-04-v1',termsAccepted:$('terms-accepted').checked,policyVersion:config.policyVersion,signatureName:value('signature'),signatureDate:value('signatureDate'),website:value('website')};
  }
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(!ready||busy||completed)return;
    if(currentStep!==4){if(validatePanel())step(Math.min(4,currentStep+1));return;}
    for(let i=1;i<=4;i++) { currentStep=i;if(!validatePanel()){const message=$('form-error').hidden?'':$('form-error').textContent;step(i);if(message)error(message);return;} }
    if(!$('consent-accepted').checked||!$('terms-accepted').checked){error('Please read and accept the consent and appointment policy.');return;}
    if(value('signature').replace(/\s+/g,' ').toLocaleLowerCase()!==value('fullName').replace(/\s+/g,' ').toLocaleLowerCase()){error('Please type your full name exactly as entered in Your details.');$('signature').focus();return;}
    if(!requestId)requestId=crypto.randomUUID();
    const submittedPayload=payload();
    const controls=[...form.querySelectorAll('input,textarea,select,button')].map(el=>[el,el.disabled]);
    controls.forEach(([el])=>el.disabled=true);
    busy=true;$('submit-request').disabled=true;$('submit-request').textContent='Sending…';$('form-error').hidden=true;
    try {
      const response=await fetch(config.functionUrl,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(submittedPayload),signal:AbortSignal.timeout(25000),credentials:'omit',referrerPolicy:'no-referrer'});
      const result=await response.json().catch(()=>({}));
      if(!response.ok){const failure=new Error('submission');failure.formMessage=typeof result.message==='string'&&result.message.length<250?result.message:'';throw failure;}
      if(typeof result.reference!=='string'||!/^ISI-[A-Z0-9-]{6,50}$/.test(result.reference))throw new Error('submission');
      completed=true;form.reset();form.querySelectorAll('input,textarea,select,button').forEach(el=>el.disabled=true);
      panels.forEach(el=>el.hidden=true);$('step-label').textContent='Request received';$('intake-status').textContent=`Thank you. Your request reference is ${result.reference}. The centre will contact you. This is not an appointment confirmation.`;
      $('intake-status').tabIndex=-1;$('intake-status').focus();
    } catch (failure) {
      error(failure.formMessage||'We could not confirm that your request was received. Please try again with the same answers, or call 081 346 8914. An appointment has not been confirmed.');
    } finally {busy=false;if(!completed){controls.forEach(([el,disabled])=>el.disabled=disabled);$('submit-request').disabled=false;$('submit-request').textContent='Submit request';}}
  });
})();
