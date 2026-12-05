(() => {
  'use strict';
  if (!('IntersectionObserver' in window) || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.isIntersecting) { entry.target.classList.add('is-revealed'); observer.unobserve(entry.target); }
    }
  }, {threshold: 0.06});
  document.querySelectorAll('.visual-card,.fee-grid>div,#for-practitioners .card,.mediation-art').forEach((element,index) => {
    if (element.getBoundingClientRect().top < window.innerHeight) return;
    element.classList.add('reveal-detail');
    element.style.setProperty('--reveal-delay', `${index % 3 * 70}ms`);
    observer.observe(element);
  });
})();
