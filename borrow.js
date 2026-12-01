(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const STATUS_LABEL = { paid: 'Paid', overdue: 'Overdue', 'due-soon': 'Due soon', upcoming: 'Upcoming' };
  // "Due today" reads better than "Due soon" for a payment due today.
  const statusLabel = (i) => (i.status === 'due-soon' && i.daysUntilDue === 0 ? 'Due today' : STATUS_LABEL[i.status]);
  const SESSION_KEY = 'balance:code';
  let me = null;

  function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    Object.assign(node, props);
    for (const c of children) node.append(c);
    return node;
  }

  function money(n) {
    try {
      return new Intl.NumberFormat(undefined, { style: 'currency', currency: me.currency }).format(n);
    } catch {
      return n.toFixed(2);
    }
  }

  function dateLabel(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  }

  function monthLabel(key) {
    const [y, m] = key.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  }

  function dueText(i) {
    if (i.status === 'paid') return 'Paid';
    const d = i.daysUntilDue;
    if (d === 0) return 'Due today';
    if (d > 0) return `Due in ${d} day${d === 1 ? '' : 's'}`;
    return `${-d} day${d === -1 ? '' : 's'} overdue`;
  }

  // The code is kept for this tab only, or on this device if the borrower
  // ticks "Remember my code". Signing out forgets it either way.
  function session(action, value) {
    try {
      if (action === 'get') return localStorage.getItem(SESSION_KEY) || sessionStorage.getItem(SESSION_KEY);
      if (action === 'clear') {
        localStorage.removeItem(SESSION_KEY);
        sessionStorage.removeItem(SESSION_KEY);
      }
      if (action === 'set') {
        const remember = $('rememberCode').checked;
        (remember ? localStorage : sessionStorage).setItem(SESSION_KEY, value);
        (remember ? sessionStorage : localStorage).removeItem(SESSION_KEY);
      }
    } catch {
      // Storage unavailable: the borrower just re-enters the code.
    }
    return null;
  }

  function showLogin() {
    $('loginView').hidden = false;
    $('mainView').hidden = true;
    $('logout').hidden = true;
    $('code').focus();
  }

  async function fetchJson(url) {
    // The query string sidesteps GitHub Pages' CDN cache after updates.
    const res = await fetch(`${url}?v=${Date.now()}`, { cache: 'no-store' });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error('Could not load your balance. Please try again.');
    return res.json();
  }

  // Codes may be exact (case and symbols count) or loose (older and
  // generated codes: case, spaces and dashes ignored). Try exact first.
  async function open(code) {
    const tries = [];
    if (Core.isExactCodeShape(code)) tries.push(true);
    if (Core.isWellFormedCode(code)) tries.push(false);
    if (!tries.length) throw new Error('That code is not valid');
    const config = await fetchJson('config.json');
    if (!config) throw new Error('This site is not set up yet.');
    for (const exact of tries) {
      const { key, fileId } = await Core.deriveBorrower(code, config.siteSalt, exact);
      const file = await fetchJson(`data/b/${fileId}.json`);
      if (file) return Core.decryptJson(key, file);
    }
    throw new Error('That code is not valid. Check capitals, small letters and symbols.');
  }

  async function signIn(code) {
    const data = await open(code);
    const today = Core.todayISO();
    // Late fees that came due since the lender last saved show up straight away.
    // Fees already in the file count first (older files don't say how many were
    // charged), so none is ever shown twice.
    for (const inst of data.installments) {
      if (inst.fee || !(inst.lateFee > 0)) continue;
      const part = (String(inst.note || '').match(/\s+–\s+(\d+\/\d+)/) || [])[1] || '1/1';
      const prefix = `${Core.loanName(inst.note)} – ${part} late fee`;
      const existing = data.installments.filter((f) => f.fee && (f.note === prefix || String(f.note).startsWith(`${prefix} `))).length;
      inst.feesCharged = Math.max(inst.feesCharged || 0, existing);
    }
    Core.chargeLateFees({ installments: data.installments }, today);
    const items = data.installments
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
      .map((i) => Core.withStatus(i, data.reminderDays, today));
    me = { ...data, items, totals: Core.totals(items) };
    filters.status = defaultStatus();
    session('set', code.trim());
    fillFilterOptions();
    $('loginView').hidden = true;
    $('mainView').hidden = false;
    $('logout').hidden = false;
    render();
  }

  // ---- Filters --------------------------------------------------------

  const filters = { status: 'unpaid', loan: '', month: '', text: '' };

  // Open on "Due soon"; if nothing is due soon, show everything unpaid instead.
  // The payment list always starts on Unpaid (overdue, due soon and upcoming).
  function defaultStatus() {
    return 'unpaid';
  }

  function loanName(i) {
    return Core.loanName(i.note);
  }

  function fillFilterOptions() {
    const loans = [...new Set(me.items.map(loanName))].sort();
    $('loanFilter').replaceChildren(
      el('option', { value: '', textContent: 'All loans' }),
      ...loans.map((l) => el('option', { value: l, textContent: l }))
    );
    $('loanFilterWrap').hidden = loans.length < 2;

    const months = [...new Set(me.items.map((i) => i.dueDate.slice(0, 7)))];
    $('monthFilter').replaceChildren(
      el('option', { value: '', textContent: 'All months' }),
      ...months.map((m) => el('option', { value: m, textContent: monthLabel(m) }))
    );

    // Keep choices that still exist after a reload.
    if (!loans.includes(filters.loan)) filters.loan = '';
    if (!months.includes(filters.month)) filters.month = '';
    $('loanFilter').value = filters.loan;
    $('monthFilter').value = filters.month;
  }

  // ---- Sorting ----------------------------------------------------------

  const SORT_KEY = 'balance:sort';
  let sortBy = 'date';
  try {
    sortBy = localStorage.getItem(SORT_KEY) || 'date';
  } catch {
    // Keep the default.
  }
  const byText = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

  // Groups of payments to show: by month (due date order), or by loan/note
  // (A–Z or Z–A), with each loan's payments in due-date order.
  // One payment: a date block, what it's for, and how much.
  function paymentTile(i) {
    const [y, mo, d] = i.dueDate.split('-').map(Number);
    const due = new Date(y, mo - 1, d);
    const sub = dueText(i) + (i.paid > 0 && i.remaining > 0 ? ` · ${money(i.paid)} paid so far` : '');
    const tile = el('article', { className: `pay-tile is-${i.status}${i.fee ? ' is-fee' : ''}` }, [
      el('div', { className: 'pay-date' }, [
        el('span', { className: 'pay-date-mon', textContent: due.toLocaleDateString(undefined, { month: 'short' }) }),
        el('span', { className: 'pay-date-day', textContent: String(d) }),
        el('span', { className: 'pay-date-wd', textContent: due.toLocaleDateString(undefined, { weekday: 'short' }) }),
      ]),
      el('div', { className: 'pay-info' }, [
        el('div', { className: 'pay-loan', textContent: i.note || 'Payment' }),
        el('div', { className: 'sub pay-due', textContent: sub }),
        i.provider ? el('div', { className: 'sub pay-provider', textContent: `via ${i.provider}` }) : '',
        i.interest > 0 ? el('div', { className: 'sub', textContent: `${money(i.amount - i.interest)} + ${money(i.interest)} interest` }) : '',
      ]),
      el('div', { className: 'pay-side' }, [
        el('div', { className: 'pay-amt', textContent: money(i.remaining > 0 ? i.remaining : i.amount) }),
        el('span', { className: `badge ${i.status}`, textContent: i.fee && i.remaining > 0 ? 'Late fee' : statusLabel(i) }),
      ]),
    ]);
    tile.title = dateLabel(i.dueDate);
    return tile;
  }

  function groupPayments(items) {
    const groups = new Map();
    const byNote = sortBy !== 'date';
    for (const i of items) {
      const key = byNote ? loanName(i) : i.dueDate.slice(0, 7);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(i);
    }
    let keys = [...groups.keys()];
    if (byNote) {
      keys.sort(byText.compare);
      if (sortBy === 'note-desc') keys.reverse();
    }
    return keys.map((key) => {
      const list = groups.get(key).sort((a, b) => a.dueDate.localeCompare(b.dueDate) || byText.compare(a.note, b.note));
      return { title: byNote ? key : monthLabel(key), items: list, ...Core.totals(list) };
    });
  }

  function matches(i) {
    return Core.matchesFilter(i, filters);
  }

  async function copy(text, button) {
    try {
      await navigator.clipboard.writeText(text);
      button.textContent = 'Copied!';
      setTimeout(() => { button.textContent = 'Copy'; }, 1500);
    } catch {
      prompt('Copy this:', text);
    }
  }

  const qrUrls = new Map(); // QR file id -> object URL

  async function qrUrl(fileId) {
    if (!qrUrls.has(fileId)) {
      qrUrls.set(fileId, (async () => {
        const file = await fetchJson(`data/pay/${fileId}.json`);
        if (!file || !me.paymentsKey) return null;
        const { type, data } = await Core.decryptJson(await Core.importSharedKey(me.paymentsKey), file);
        return URL.createObjectURL(new Blob([Core.fromB64(data)], { type }));
      })());
    }
    return qrUrls.get(fileId);
  }

  function qrBlock(m) {
    const img = el('img', { className: 'qr-img', alt: `${m.label} QR code` });
    const save = el('a', { className: 'qr-save', textContent: 'Save QR', download: `${m.label.replace(/[^\w-]+/g, '-')}-QR.png` });
    const wrap = el('div', { className: 'qr-wrap' }, [
      el('button', { type: 'button', className: 'qr-open', title: 'Tap to enlarge' }, [img]),
      el('div', { className: 'hint', textContent: 'Tap to enlarge' }),
      save,
    ]);
    save.hidden = true;
    wrap.querySelector('.qr-open').addEventListener('click', () => { if (img.src) openQr(img.src, m.label); });
    qrUrl(m.qrFile)
      .then((url) => {
        if (!url) throw new Error('missing');
        img.src = url;
        save.href = url;
        save.hidden = false;
      })
      .catch(() => { wrap.replaceChildren(el('div', { className: 'hint', textContent: 'QR code couldn’t load. Please refresh.' })); });
    return wrap;
  }

  function openQr(src, label) {
    const overlay = el('div', { className: 'qr-overlay', role: 'dialog', ariaLabel: `${label} QR code` }, [
      el('div', { className: 'qr-overlay-title', textContent: label }),
      el('img', { src, alt: `${label} QR code` }),
      el('button', { type: 'button', className: 'primary', textContent: 'Close' }),
    ]);
    const close = () => overlay.remove();
    overlay.addEventListener('click', (ev) => { if (ev.target === overlay || ev.target.tagName === 'BUTTON') close(); });
    document.addEventListener('keydown', function onKey(ev) {
      if (ev.key === 'Escape') { close(); document.removeEventListener('keydown', onKey); }
    });
    document.body.append(overlay);
  }

  function renderPayMethods() {
    const methods = me.paymentMethods || [];
    $('howToPayBtn').hidden = methods.length === 0;
    if (!methods.length) $('paySection').hidden = true;
    $('payMethods').replaceChildren(
      ...methods.map((m) => {
        const lines = [el('div', { className: 'pay-label', textContent: m.label })];
        if (m.accountName) lines.push(el('div', { className: 'sub', textContent: m.accountName }));
        if (m.accountNumber) {
          const btn = el('button', { type: 'button', className: 'copy-btn', textContent: 'Copy' });
          btn.addEventListener('click', () => copy(m.accountNumber, btn));
          lines.push(el('div', { className: 'pay-number' }, [el('span', { textContent: m.accountNumber }), btn]));
        }
        if (m.details) lines.push(el('div', { className: 'sub', textContent: m.details }));
        if (m.qrFile) lines.push(qrBlock(m));
        return el('div', { className: 'pay-item' }, [PayIcons.paymentIcon(m.kind), el('div', { className: 'pay-body' }, lines)]);
      })
    );
  }

  // ---- Hidden amounts (eye button in the header: lib/privacy.js) -------
  // money() already shows ••••• while amounts are hidden; amountsHidden()
  // keeps warning colours off then.

  const amountsHidden = () => Boolean(window.BalancePrivacy && window.BalancePrivacy.hidden);
  const maskedMoney = (n) => money(n);
  window.addEventListener('balance:amounts', () => {
    if (amountsHidden()) { opened.loans = false; opened.payments = false; }
    if (me) render();
  });

  // One line per loan: what was lent, the interest, and what each payment is.
  // ---- Collapsed sections --------------------------------------------------
  // "My loans" and "My payments" start collapsed every time the page opens and
  // each opens on its own with Show. Hiding amounts with the eye folds both.
  const opened = { loans: false, payments: false };

  function applyCollapsed() {
    for (const key of Object.keys(opened)) {
      $(`${key}Body`).hidden = !opened[key];
      $(`${key}Toggle`).setAttribute('aria-expanded', String(opened[key]));
      $(`${key}Toggle`).querySelector('.section-action').textContent = opened[key] ? 'Hide' : 'Show';
    }
  }

  for (const key of Object.keys(opened)) {
    $(`${key}Toggle`).addEventListener('click', () => { opened[key] = !opened[key]; applyCollapsed(); });
  }

  function renderLoans() {
    const loans = new Map();
    for (const i of me.items) {
      const name = Core.loanName(i.note);
      if (!loans.has(name)) loans.set(name, []);
      loans.get(name).push(i);
    }
    const card = ([name, items]) => {
      const b = Core.loanBreakdown(items);
      const left = items.reduce((s, i) => s + i.remaining, 0);
      const terms = items.filter((i) => !i.fee);
      const amounts = new Set(terms.map((i) => i.amount));
      const per = amounts.size === 1 ? `${maskedMoney(terms[0].amount)} × ${terms.length}` : `${terms.length} payments`;
      const perInterest = b.interest > 0 && terms.length > 1 ? ` (${maskedMoney(b.interest / terms.length)} interest each)` : '';
      const provider = (items.find((i) => i.provider) || {}).provider;
      const rate = (items.find((i) => i.lateFee > 0) || {}).lateFee;
      return el('div', { className: 'loan-summary' }, [
        el('div', { className: 'loan-summary-name', textContent: name }),
        el('dl', {}, [
          ...(provider ? [['Provider', provider]] : []),
          ['Initial amount', maskedMoney(b.principal)],
          ['Interest', b.interest > 0 ? maskedMoney(b.interest) : 'None'],
          ...(rate ? [['Late fee', `${maskedMoney(rate)} per month if a payment is late`]] : []),
          ...(b.fees > 0 ? [['Late fees charged', maskedMoney(b.fees)]] : []),
          ['Total to pay', maskedMoney(b.total)],
          ['Payments', per + perInterest],
          ['Left to pay', left > 0 ? maskedMoney(left) : 'Paid in full'],
        ].map(([k, v]) => el('div', {}, [el('dt', { textContent: k }), el('dd', { textContent: v })]))),
      ]);
    };
    // Loans paid in full go to a collapsed "Paid off" list.
    const paidOff = ([, items]) => items.every((i) => i.remaining <= 0);
    const all = [...loans];
    const done = all.filter(paidOff);
    const open = all.filter((l) => !paidOff(l));
    $('loanList').replaceChildren(...open.map(card));
    $('loanList').hidden = open.length === 0;
    $('loansDone').replaceChildren(...done.map(card));
    $('loansDoneWrap').hidden = done.length === 0;
    $('loansDoneTitle').textContent = `Paid off (${done.length})`;
    $('loansSection').hidden = loans.size === 0;
    $('loansCount').textContent = `(${loans.size})`;
  }

  // ---- Summary card ----------------------------------------------------
  // The next payment, whether anything is overdue, How to pay, and progress.
  function renderHero(t) {
    $('greeting').textContent = `Hi ${me.name}!` + (me.ownerName ? ` Here's where you are with ${me.ownerName}.` : '');
    const today = Core.todayISO();
    const days = (iso) => Math.round((new Date(iso + 'T00:00:00') - new Date(today + 'T00:00:00')) / 864e5);
    // The big number: everything overdue plus everything due in the current pay
    // period (15th–29th, or 30th–14th). The next period's total is shown under it.
    const owed = me.items.filter((i) => i.remaining > 0).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    const period = Core.payPeriod(today);
    const nextP = Core.nextPayPeriod(today);
    const overdue = owed.filter((i) => i.dueDate < today);
    const current = owed.filter((i) => i.dueDate >= today && i.dueDate <= period.end);
    const upcoming = owed.filter((i) => i.dueDate >= nextP.start && i.dueDate <= nextP.end);
    const sum = (list) => list.reduce((s, i) => s + i.remaining, 0);
    const dueNow = sum(overdue) + sum(current);
    const md = (iso) => new Date(iso + 'T00:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    const range = (p) => (p.start.slice(0, 7) === p.end.slice(0, 7) ? `${md(p.start)} – ${Number(p.end.slice(8))}` : `${md(p.start)} – ${md(p.end)}`);

    $('nextLabel').textContent = `Due ${range(period)}${overdue.length ? ' + overdue' : ''}`;
    $('nextDue').textContent = maskedMoney(dueNow);
    $('nextDue').classList.toggle('over', overdue.length > 0 && !amountsHidden());

    // Breakdown by actual due date: "₱1,500 overdue (since Nov 8) + ₱7,861.83 due today".
    const parts = [];
    // Late fees are named on their own so they're never hidden in "overdue".
    const late = [...overdue, ...current].filter((i) => i.fee);
    const missed = overdue.filter((i) => !i.fee);
    if (missed.length) parts.push(`${maskedMoney(sum(missed))} overdue (${missed.length === 1 ? `since ${dateLabel(missed[0].dueDate)}` : `${missed.length} payments, since ${md(missed[0].dueDate)}`})`);
    if (late.length) parts.push(`${maskedMoney(sum(late))} late fee${late.length === 1 ? '' : 's'}`);
    const byDay = new Map();
    for (const i of current) if (!i.fee) byDay.set(i.dueDate, (byDay.get(i.dueDate) || 0) + i.remaining);
    for (const [iso, amt] of byDay) {
      const d = days(iso);
      parts.push(`${maskedMoney(amt)} ${d === 0 ? 'due today' : d === 1 ? 'due tomorrow' : `due ${md(iso)}`}`);
    }
    $('nextDueDate').textContent = parts.length ? parts.join(' + ') : `Nothing due ${range(period)}.`;

    let status = `Next period (${range(nextP)}): ${upcoming.length ? `${maskedMoney(sum(upcoming))} · ${upcoming.length} payment${upcoming.length === 1 ? '' : 's'}` : 'nothing due'}.`;
    const rates = [...new Set(owed.filter((i) => i.lateFee > 0 && !i.fee).map((i) => i.lateFee))];
    const feeNote = rates.length ? ` A late fee of ${rates.map((r) => maskedMoney(r)).join(' / ')} is added for each month a payment remains unpaid.` : '';
    const lender = me.ownerName ? `${me.ownerName}'s` : "your lender's";
    if (overdue.length) status = `Please pay the overdue amount as soon as possible to avoid ${lender} account being frozen.${feeNote} ${status}`;
    else if (!owed.length) status = 'Everything is paid off 🎉';
    $('heroStatus').textContent = status;
    $('heroStatus').classList.toggle('is-over', overdue.length > 0);
    const paidCount = me.items.filter((i) => i.remaining <= 0).length;
    $('heroBar').style.width = `${me.items.length ? Math.round((paidCount / me.items.length) * 100) : 0}%`;
    $('heroTotal').textContent = `${maskedMoney(t.remaining)} left in total · ${paidCount} of ${me.items.length} paid`;
  }

  function setPayOpen(open) {
    $('paySection').hidden = !open;
    $('howToPayBtn').setAttribute('aria-expanded', String(open));
    $('howToPayBtn').textContent = open ? 'Hide how to pay' : 'How to pay';
    if (open) $('paySection').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  $('howToPayBtn').addEventListener('click', () => setPayOpen($('paySection').hidden));
  $('payClose').addEventListener('click', () => { setPayOpen(false); $('heroCard').scrollIntoView({ behavior: 'smooth', block: 'start' }); });

  // Reminders: one line; the form opens with Change (or straight away when off).
  let reminderOpen = null;
  $('reminderChange').addEventListener('click', () => { reminderOpen = $('reminderBody').hidden; render(); });

  function render() {
    renderPayMethods();
    const t = me.totals;
    renderHero(t);

    for (const chip of $('statusFilter').children) {
      chip.classList.toggle('active', chip.dataset.status === filters.status);
      chip.setAttribute('aria-pressed', chip.dataset.status === filters.status);
    }
    $('clearFilters').hidden = filters.status === defaultStatus() && !filters.loan && !filters.month && !filters.text.trim();

    const shown = me.items.filter(matches);
    const st = Core.totals(shown);
    $('filterSummary').textContent = shown.length
      ? `${shown.length} payment${shown.length === 1 ? '' : 's'} · ${maskedMoney(st.owed)} total · ${maskedMoney(st.paid)} paid · ${maskedMoney(st.remaining)} left`
      : '';

    renderLoans();
    $('paymentsCount').textContent = `(${me.items.length})`;
    applyCollapsed();

    const months = groupPayments(shown);
    $('months').replaceChildren(...months.map((m) =>
      el('section', { className: 'pay-group' }, [
        el('div', { className: 'pay-group-head' }, [
          el('h3', { textContent: m.title }),
          el('span', { className: `pay-group-left${m.remaining > 0 ? '' : ' done'}`, textContent: m.remaining > 0 ? `${money(m.remaining)} left` : 'All paid' }),
        ]),
        el('div', { className: 'pay-grid' }, m.items.map(paymentTile)),
      ])
    ));
    $('monthsEmpty').hidden = months.length > 0;

    const who = me.ownerName || 'your lender';
    const canSend = Boolean(me.inbox && me.id);
    const on = me.reminders.length > 0;
    $('reminderStatus').textContent = on
      ? `🔔 Reminders: ${me.reminders.join(' and ')}`
      : canSend
        ? '🔕 Reminders are off. Add your email or mobile number to get them.'
        : `🔕 Reminders are off. To get them, send your email address or phone number to ${who}.`;
    // On: just the line, with Change. Off: the form is open so they can turn them on.
    const open = reminderOpen === null ? (!on && canSend) : reminderOpen;
    $('reminderBody').hidden = !open;
    $('reminderChange').hidden = !(on && canSend);
    $('reminderChange').textContent = open ? 'Done' : 'Change';
    $('reminderChange').setAttribute('aria-expanded', String(open));
    $('reminderHint').textContent =
      `Reminders go out ${me.reminderDays} day${me.reminderDays === 1 ? '' : 's'} before a payment is due, ` +
      `on the due date, and the day after if it's still unpaid.` +
      (canSend ? ` Your details are sent privately to ${who}, who turns the reminders on.` : ` To change where they go, contact ${who}.`);
    $('contactForm').hidden = !canSend;
    $('contactOwner').textContent = me.ownerName || 'lender';
  }

  // ---- Sending contact details ------------------------------------------

  async function sendContact() {
    const contact = Core.cleanContactUpdate({
      email: $('contactEmail').value,
      phone: $('contactPhone').value,
      notifyEmail: $('wantEmail').checked,
      notifySms: $('wantSms').checked,
    });
    const text = await Core.sealForOwner(me.inbox.publicKey, {
      type: 'contact',
      borrowerId: me.id,
      name: me.name,
      ...contact,
      at: new Date().toISOString(),
    });
    // Plain-text body with query options keeps this a "simple" request (no preflight).
    const url = `${Core.NTFY}/${encodeURIComponent(me.inbox.topic)}?title=${encodeURIComponent('New contact details from a borrower')}&tags=bell`;
    const res = await fetch(url, { method: 'POST', body: text, headers: { 'Content-Type': 'text/plain' } });
    if (!res.ok) throw new Error('Couldn’t send right now. Please try again in a minute.');
    return contact;
  }

  $('contactForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const msg = $('contactMsg');
    $('contactSend').disabled = true;
    try {
      const c = await sendContact();
      msg.className = 'ok';
      msg.textContent = `Sent! ${me.ownerName || 'Your lender'} will turn on reminders${c.notifyEmail || c.notifySms ? '' : ' if you ask'} — you’ll see it here once they do.`;
      $('contactForm').reset();
    } catch (err) {
      msg.className = 'error';
      msg.textContent = err.message === 'Failed to fetch' ? 'Couldn’t send. Check your internet connection and try again.' : err.message;
    } finally {
      $('contactSend').disabled = false;
    }
    msg.hidden = false;
  });

  $('loginForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    $('loginError').hidden = true;
    $('loginBtn').disabled = true;
    $('loginBtn').textContent = 'Checking…';
    try {
      await signIn($('code').value);
      $('code').value = '';
    } catch (err) {
      // A decryption failure means the file didn't match this code.
      $('loginError').textContent = err.name === 'OperationError' ? 'That code is not valid' : err.message;
      $('loginError').hidden = false;
    } finally {
      $('loginBtn').disabled = false;
      $('loginBtn').textContent = 'View my balance';
    }
  });

  $('logout').addEventListener('click', () => {
    session('clear');
    me = null;
    showLogin();
  });

  $('statusFilter').addEventListener('click', (ev) => {
    const status = ev.target.closest('[data-status]')?.dataset.status;
    if (!status) return;
    filters.status = status;
    render();
  });
  $('loanFilter').addEventListener('change', (ev) => { filters.loan = ev.target.value; render(); });
  $('monthFilter').addEventListener('change', (ev) => { filters.month = ev.target.value; render(); });
  $('sortBy').value = sortBy;
  $('sortBy').addEventListener('change', (ev) => {
    sortBy = ev.target.value;
    try {
      localStorage.setItem(SORT_KEY, sortBy);
    } catch {
      // Not remembered, but still applied.
    }
    render();
  });
  $('noteSearch').addEventListener('input', (ev) => { filters.text = ev.target.value; render(); });
  $('clearFilters').addEventListener('click', () => {
    Object.assign(filters, { status: defaultStatus(), loan: '', month: '', text: '' });
    $('loanFilter').value = '';
    $('monthFilter').value = '';
    $('noteSearch').value = '';
    render();
  });

  try {
    // Reflect where a saved code lives, so re-saving it keeps it there.
    $('rememberCode').checked = !sessionStorage.getItem(SESSION_KEY);
  } catch {
    // Keep the default.
  }
  const saved = session('get');
  if (saved) signIn(saved).catch(() => { session('clear'); showLogin(); });
  else showLogin();
})();
