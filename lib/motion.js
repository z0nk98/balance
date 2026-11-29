// Motion: small animations for things you make appear. Pages redraw their
// lists often (after a payment, a sync, typing in a filter), so animating
// everything drawn would flicker. Instead this only animates:
//  - the page's cards once, as it opens;
//  - sections, panels and menus when they're revealed (their `hidden` goes);
//  - the card or row you just tapped open (found again after the redraw);
//  - colours fading when the theme changes.
// Nothing moves when the device asks for reduced motion.
(function () {
  'use strict';

  const root = document.documentElement;
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
  if (reduce && reduce.matches) return;

  // Panels and sections that animate in when shown.
  const REVEAL = '.section-body, .toolbar-panel, #paySection, #reminderBody, #budgetForm, .when-paid, #otherLoggedWrap, #earlierWrap, .row-menu-list, #addBorrowerPanel, #filterPanel, #activeFilters';
  // Things you tap open that get redrawn: find them again by id or key.
  const OPENERS = '.expense-row, .tracker-loan, .loan-row-head, .borrower-card, .pay-btn, .collapse-btn';

  function play(node, name) {
    if (!node || !node.classList) return;
    node.classList.remove(name);
    void node.offsetWidth; // restart if it was already playing
    node.classList.add(name);
    node.addEventListener('animationend', () => node.classList.remove(name), { once: true });
  }

  // 1. The page's cards rise in once as it opens.
  root.classList.add('motion-enter');
  window.addEventListener('load', () => setTimeout(() => root.classList.remove('motion-enter'), 1400));

  document.addEventListener('DOMContentLoaded', () => {
    // 2. Revealed panels and menus.
    new MutationObserver((records) => {
      for (const r of records) {
        if (r.type !== 'attributes' || r.attributeName !== 'hidden') continue;
        const el = r.target;
        if (r.oldValue !== null && !el.hidden && el.matches && el.matches(REVEAL)) {
          play(el, el.matches('.row-menu-list') ? 'motion-pop' : 'motion-in');
        }
      }
    }).observe(document.body, { attributes: true, attributeOldValue: true, subtree: true, attributeFilter: ['hidden'] });

    // details elements (Payment history, Paid off, add forms): animate their contents when opened by a tap.
    document.addEventListener('click', (ev) => {
      const summary = ev.target.closest && ev.target.closest('summary');
      if (summary && summary.parentElement && !summary.parentElement.open) {
        const details = summary.parentElement;
        requestAnimationFrame(() => { for (const child of details.children) if (child !== summary) play(child, 'motion-in'); });
      }
    }, true);

    // 3. The card or row you tapped: the page redraws it, so find it again afterwards.
    document.addEventListener('click', (ev) => {
      const hit = ev.target.closest && ev.target.closest(OPENERS);
      if (!hit || ev.target.closest('.row-menu, .row-menu-list')) return;
      const card = hit.closest('[id]');
      const id = card && card.id;
      const loanKey = hit.closest('.loan-row') ? hit.closest('.loan-row').dataset.key : null;
      setTimeout(() => {
        const again = loanKey
          ? document.querySelector(`.loan-row[data-key="${CSS.escape(loanKey)}"]`)
          : id && document.getElementById(id);
        if (again && again !== card) play(again, 'motion-open');
      }, 0);
    }, true);
  });

  // 4. Theme changes fade the colours instead of snapping.
  new MutationObserver(() => {
    root.classList.add('motion-theme');
    clearTimeout(root._themeTimer);
    root._themeTimer = setTimeout(() => root.classList.remove('motion-theme'), 450);
  }).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
})();
