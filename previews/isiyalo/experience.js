(() => {
  'use strict';

  const root = document.documentElement;
  if (root.dataset.experienceReady === 'true') return;

  function enhance() {
    if (root.dataset.experienceReady === 'true' || !document.body) return;
    root.dataset.experienceReady = 'true';

    const body = document.body;
    const page = body.dataset.experiencePage || location.pathname.split('/').pop().replace(/\.html$/, '') || 'index';
    const workspace = body.dataset.experience === 'workspace' || page === 'client' || page === 'staff';
    const documentPage = body.dataset.experience === 'document' || body.classList.contains('document-page');
    const publicPage = !workspace && !documentPage;
    const media = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    const svgNS = 'http://www.w3.org/2000/svg';
    let pageHidden = document.hidden;
    let frame = 0;
    let disposed = false;
    let revealObserver = null;
    let heroObserver = null;
    const pendingReveals = new Set();
    const heroes = publicPage ? [...document.querySelectorAll('.hero, .service-page-hero, .mediation-section')] : [];

    // Original, deliberately simple symbols. Only this fixed markup enters SVGs.
    const symbols = {
      heart: '<path d="M20.8 4.9a5.4 5.4 0 0 0-7.6 0L12 6.1l-1.2-1.2a5.4 5.4 0 0 0-7.6 7.6L12 21l8.8-8.5a5.4 5.4 0 0 0 0-7.6Z"/>',
      chat: '<path d="M20 11a7 7 0 0 1-7 7H7l-4 3V11a8 8 0 0 1 8-8h1a8 8 0 0 1 8 8Z"/><path d="M7 9h9M7 13h6"/>',
      mind: '<path d="M9 21v-4a7 7 0 1 1 10-6v3l-3 1v6M8 9a2 2 0 0 1 4 0v4M12 8a2 2 0 0 1 4 0v4M8 12h8"/>',
      people: '<circle cx="12" cy="7" r="3"/><path d="M6 21v-3a6 6 0 0 1 12 0v3M5 7a2.5 2.5 0 0 0 0 5M19 7a2.5 2.5 0 0 1 0 5M2 20v-2a4 4 0 0 1 3-4M22 20v-2a4 4 0 0 0-3-4"/>',
      family: '<circle cx="6" cy="7" r="3"/><circle cx="18" cy="7" r="3"/><circle cx="12" cy="13" r="2.5"/><path d="M1 21v-6a5 5 0 0 1 8-4M23 21v-6a5 5 0 0 0-8-4M8 22v-2a4 4 0 0 1 8 0v2"/>',
      case: '<rect x="3" y="7" width="18" height="14" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12a20 20 0 0 0 18 0M10 12v4h4v-4"/>',
      room: '<path d="M3 21h18M6 21V3h12v18M10 21V7h5v14M12 14h.01"/>',
      leaf: '<path d="M20 3C10 3 4 6 4 13a7 7 0 0 0 7 7c7 0 9-7 9-17ZM4 21 15 10"/>',
      calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18M7 14h2M13 14h2M7 18h2"/>',
      clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
      pin: '<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.5"/>',
      phone: '<path d="m7 3 3 5-3 3a17 17 0 0 0 6 6l3-3 5 3-1 4C10 23 1 14 3 4Z"/>',
      mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
      user: '<circle cx="12" cy="7" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
      shield: '<path d="m12 3 8 3v6c0 4-4 7-8 9-4-2-8-5-8-9V6Z"/><path d="m8 12 3 3 5-6"/>',
      lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0v3M12 14v3"/>',
      document: '<path d="M14 3H5v18h14V8Z"/><path d="M14 3v5h5M8 12h8M8 16h6"/>',
      check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
      arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
      back: '<path d="M20 12H4m6-6-6 6 6 6"/>',
      external: '<path d="M14 3h7v7M21 3 10 14M10 3H4v17h17v-6"/>',
      home: '<path d="m3 10 9-7 9 7M5 9v12h14V9M9 21v-7h6v7"/>',
      menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
      refresh: '<path d="M20 8a8 8 0 1 0 0 8M20 3v5h-5"/>',
      plus: '<path d="M12 4v16M4 12h16"/>',
      logout: '<path d="M9 3H4v18h5M10 12h11m-5-5 5 5-5 5"/>',
      spark: '<path d="m12 2 2.7 7.3L22 12l-7.3 2.7L12 22l-2.7-7.3L2 12l7.3-2.7Z"/>'
    };

    function icon(name) {
      const svg = document.createElementNS(svgNS, 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '1.65');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');
      svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('focusable', 'false');
      svg.setAttribute('class', 'experience-icon');
      svg.innerHTML = symbols[name] || symbols.heart;
      return svg;
    }

    function decorate(element, name, heading = false) {
      if (!element || element.dataset.experienceIcon || element.querySelector('svg, img') || element.closest('[contenteditable], .form-trap')) return;
      const wrapper = document.createElement('span');
      wrapper.className = heading ? 'experience-heading-icon' : 'experience-icon-wrap';
      wrapper.setAttribute('aria-hidden', 'true');
      wrapper.append(icon(name));
      element.prepend(wrapper);
      element.classList.add('experience-icon-label');
      element.dataset.experienceIcon = name;
    }

    function serviceIcon(value) {
      if (/clinical|psychology/.test(value)) return 'mind';
      if (/counselling/.test(value)) return 'chat';
      if (/mediation|parent|family|child/.test(value)) return 'family';
      if (/community|workshop|training|provider|practitioner/.test(value)) return 'people';
      if (/practicecare|practice|billing|admin/.test(value)) return 'case';
      if (/consulting|room/.test(value)) return 'room';
      if (/availab|appointment|consultation|book|schedule|date/.test(value)) return 'calendar';
      if (/privacy|confidential|security|consent|ethical|rights/.test(value)) return 'shield';
      if (/policy|purpose|information|terms|document/.test(value)) return 'document';
      if (/mission|vision|grow|values|wellbeing|care/.test(value)) return 'leaf';
      if (/contact|conversation|talk/.test(value)) return 'chat';
      return 'heart';
    }

    function linkIcon(link) {
      const href = (link.getAttribute('href') || '').toLowerCase();
      if (href.startsWith('tel:')) return 'phone';
      if (href.startsWith('mailto:')) return 'mail';
      if (/wa\.me|whatsapp/.test(href)) return 'chat';
      if (/maps|directions|#contact/.test(href)) return 'pin';
      if (/client\.html|staff\.html/.test(href)) return 'user';
      if (/privacy|policy/.test(href)) return 'shield';
      if (/^https?:/.test(href)) return 'external';
      if (/index\.html$|#home$/.test(href)) return 'home';
      return serviceIcon(href);
    }

    // Account pages use an explicit inventory of static controls and headings.
    // No field values, appointment labels, generated records, or profile copy are read.
    const staticControls = {
      'show-signup': 'user', 'show-login': 'lock', 'client-logout': 'logout',
      'login-submit': 'lock', 'password-submit': 'shield', 'demo-open': 'external',
      refresh: 'refresh', logout: 'logout', 'previous-week': 'back', 'next-week': 'arrow'
    };
    const staticHeadings = {
      'welcome-heading': 'heart', 'account-heading': 'user', 'login-heading': 'lock',
      'password-heading': 'shield', 'workspace-heading': 'leaf', 'calendar-heading': 'calendar',
      'availability-heading': 'calendar', 'event-heading': 'shield', 'requests-heading': 'document',
      'practitioners-heading': 'people', 'rooms-heading': 'room'
    };

    if (workspace) {
      Object.entries(staticControls).forEach(([id, name]) => decorate(document.getElementById(id), name));
      Object.entries(staticHeadings).forEach(([id, name]) => decorate(document.getElementById(id), name, true));
      document.querySelectorAll('.back-link, .client-footer a').forEach(link => decorate(link, linkIcon(link)));
      document.querySelectorAll('.client-shell form button[type="submit"]').forEach(button => decorate(button, 'lock'));
    } else {
      document.querySelectorAll('.nav a, .btn, .footer a, footer a, .document-header a, .service-breadcrumb a, .care-paths a, .card a, .contactbox a, .contact-actions a, .map a, .service-page-actions a').forEach(element => {
        if (element.id === 'wellness-theme-toggle') return;
        let name = element.tagName === 'A' ? linkIcon(element) : 'arrow';
        if (element.matches('[data-back]')) name = 'back';
        if (element.id === 'menu') name = 'menu';
        if (element.id === 'submit-request') name = 'document';
        decorate(element, name);
      });
      document.querySelectorAll('main h2, main h3').forEach(heading => {
        if (heading.closest('form, [aria-live], #request-review')) return;
        const card = heading.closest('.card');
        if (card && card.querySelector('.illustrated-icon, svg:not(.experience-icon)')) return;
        decorate(heading, serviceIcon(heading.textContent.toLowerCase()), true);
      });
      document.querySelectorAll('.feature-list > li').forEach(item => decorate(item, 'check'));
      document.querySelectorAll('.values > span').forEach((item, index) => {
        decorate(item, ['heart', 'spark', 'shield', 'home', 'leaf', 'people', 'user', 'check'][index % 8]);
      });
      document.querySelectorAll('.hero .kicker, .service-page-hero > .wrap > .kicker').forEach(item => decorate(item, serviceIcon(page)));

      // Explicit label IDs keep the native label association and all form listeners.
      // Checkbox labels and free-text clinical questions retain their original layout.
      const fieldIcons = {
        service: 'heart', 'practitioner-discipline': 'case', 'other-discipline': 'case', 'full-name': 'user', 'date-of-birth': 'calendar', method: 'chat',
        phone: 'phone', email: 'mail', 'home-address': 'pin', 'emergency-name': 'user',
        'emergency-phone': 'phone', signature: 'document', 'signature-date': 'calendar'
      };
      Object.entries(fieldIcons).forEach(([id, name]) => decorate(document.querySelector(`label[for="${id}"]`), name));
    }

    heroes.forEach(hero => {
      const atmosphere = document.createElement('div');
      atmosphere.className = 'experience-atmosphere';
      atmosphere.setAttribute('aria-hidden', 'true');
      for (let index = 0; index < 3; index += 1) {
        const orb = document.createElement('span');
        orb.className = 'experience-orb';
        orb.style.setProperty('--experience-orb-index', index);
        atmosphere.append(orb);
      }
      // Small, non-interactive points of light: no emoji, image download or canvas loop.
      const sky=document.createElement('div');
      sky.className='experience-starfield';
      sky.setAttribute('aria-hidden','true');
      let seed=2166136261;
      for(const ch of page) seed=Math.imul(seed^ch.charCodeAt(0),16777619)>>>0;
      function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}
      const compact=window.matchMedia && window.matchMedia('(max-width: 600px)').matches;
      const count=hero.classList.contains('hero')?(compact?32:48):(compact?20:28);
      for(let index=0;index<count;index++){
        const star=document.createElement('i');
        star.className='experience-star'+(index%13===0?' experience-star-bright':'');
        const depth=random(),size=index%13===0?2.5:0.75+depth*1.6;
        star.style.setProperty('--star-x',(3+random()*94).toFixed(2)+'%');
        star.style.setProperty('--star-y',(3+random()*94).toFixed(2)+'%');
        star.style.setProperty('--star-size',size.toFixed(2)+'px');
        star.style.setProperty('--star-alpha',(0.22+depth*0.58).toFixed(2));
        star.style.setProperty('--star-duration',(4+random()*9).toFixed(2)+'s');
        star.style.setProperty('--star-delay',(-random()*13).toFixed(2)+'s');
        star.style.setProperty('--star-drift',(8+random()*18).toFixed(1)+'px');
        sky.append(star);
      }
      atmosphere.append(sky);
      hero.prepend(atmosphere);
      if (hero.classList.contains('service-page-hero') && !hero.querySelector('.mediation-art')) {
        const art = document.createElement('div');
        art.className = 'experience-service-art';
        art.setAttribute('aria-hidden', 'true');
        art.append(icon(serviceIcon(page)));
        const wrap = hero.querySelector('.wrap');
        if (wrap) wrap.append(art);
      }
    });

    const progress = document.createElement('div');
    progress.id = 'experience-progress';
    progress.setAttribute('aria-hidden', 'true');
    progress.style.transform = 'scaleX(0)';
    body.prepend(progress);

    // Decorative motion is on by default; respect the visitor's OS accessibility preference.
    function motionPaused() {
      return Boolean(media && media.matches);
    }

    function finishReveals() {
      if (revealObserver) revealObserver.disconnect();
      pendingReveals.forEach(element => {
        element.classList.remove('experience-reveal');
        element.style.removeProperty('--experience-delay');
      });
      pendingReveals.clear();
    }

    function updateMotion() {
      const paused = motionPaused();
      root.dataset.motion = paused ? 'paused' : 'running';
      if (paused) finishReveals();
    }

    function updateProgress() {
      frame = 0;
      if (disposed || pageHidden) return;
      const max = Math.max(0, root.scrollHeight - window.innerHeight);
      const position = max ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      progress.style.transform = `scaleX(${position})`;
    }

    function requestProgress() {
      if (!disposed && !pageHidden && !frame) frame = window.requestAnimationFrame(updateProgress);
    }

    function prepareReveals() {
      if (!publicPage || motionPaused() || !('IntersectionObserver' in window)) return;
      revealObserver = new IntersectionObserver(entries => {
        entries.forEach(entry => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add('is-in-view');
          pendingReveals.delete(entry.target);
          revealObserver.unobserve(entry.target);
        });
      }, { threshold: 0.01, rootMargin: '0px 0px -20px 0px' });
      const candidates = document.querySelectorAll('.card, .feature-list > li, .fee-grid > div, .contactbox, .values > span, .mediation-art, .section > .wrap > h2, .split > div > h2');
      candidates.forEach((element, index) => {
        if (element.closest('form, [hidden], .hidden, [aria-hidden="true"], [aria-live], #request-review, .record-list, .week-calendar, .availability-shell') || element.querySelector('form')) return;
        if (!element.getClientRects().length || element.getBoundingClientRect().top < window.innerHeight + 24) return;
        element.classList.add('experience-reveal');
        element.style.setProperty('--experience-delay', `${index % 4 * 65}ms`);
        pendingReveals.add(element);
        revealObserver.observe(element);
      });
    }

    function observeHeroes() {
      if (!heroes.length) return;
      if (!('IntersectionObserver' in window)) {
        heroes.forEach(hero => hero.classList.add('experience-motion-visible'));
        return;
      }
      heroObserver = new IntersectionObserver(entries => {
        entries.forEach(entry => entry.target.classList.toggle('experience-motion-visible', entry.isIntersecting));
      }, { rootMargin: '80px 0px', threshold: 0 });
      heroes.forEach(hero => heroObserver.observe(hero));
    }

    function setVisibility(hidden) {
      pageHidden = hidden;
      root.toggleAttribute('data-page-hidden', hidden);
      if (hidden) {
        if (frame) window.cancelAnimationFrame(frame);
        frame = 0;
        if (heroObserver) heroObserver.disconnect();
        if (revealObserver) revealObserver.disconnect();
      } else {
        if (heroObserver) heroes.forEach(hero => heroObserver.observe(hero));
        if (revealObserver) pendingReveals.forEach(element => revealObserver.observe(element));
        requestProgress();
      }
    }

    function onVisibilityChange() { setVisibility(document.hidden); }
    function onPageShow(event) { if (event.persisted) setVisibility(document.hidden); }
    function onPageHide(event) {
      setVisibility(true);
      if (event.persisted) return;
      disposed = true;
      window.removeEventListener('scroll', requestProgress);
      window.removeEventListener('resize', requestProgress);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (media && media.removeEventListener) media.removeEventListener('change', updateMotion);
      else if (media && media.removeListener) media.removeListener(updateMotion);
    }

    window.addEventListener('scroll', requestProgress, { passive: true });
    window.addEventListener('resize', requestProgress, { passive: true });
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    if (media && media.addEventListener) media.addEventListener('change', updateMotion);
    else if (media && media.addListener) media.addListener(updateMotion);
    updateMotion();
    prepareReveals();
    observeHeroes();
    setVisibility(document.hidden);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', enhance, { once: true });
  else enhance();
})();
