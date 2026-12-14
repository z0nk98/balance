(() => {
  'use strict';

  // Loans you took and are paying off, term by term. Stored on this device
  // (lib/sync.js copies them to your other devices, like Bills and Expenses).
  const LOANS_KEY = 'personal-loans:v1';
  const EXPENSES_KEY = 'expense-tracker:v1';
  // Above this many terms the term-by-term boxes are left out.
  const MAX_BOXES = 60;
  const STATUS = {
    behind: 'overdue',
    due: 'upcoming',
    'on-track': 'upcoming',
    ahead: 'paid',
    done: 'paid',
  };

  const $ = (id) => document.getElementById(id);

  // ---- Storage ----------------------------------------------------------

  function readJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
    } catch {
      return fallback;
    }
  }

  let state = readJson(LOANS_KEY, Loans.emptyState());
  // The data as last saved, so the change just made can be undone.
  let lastSaved = JSON.stringify(state);

  function write(json) {
    try {
      localStorage.setItem(LOANS_KEY, json);
      window.BalanceSync?.changed();
      return true;
    } catch {
      alert('Couldn’t save on this device (storage is full or blocked).');
      return false;
    }
  }

  // Saves, then shows `message` with an Undo button for a few seconds.
  function save(message = 'Saved') {
    const before = lastSaved;
    const json = JSON.stringify(state);
    if (!write(json)) return;
    lastSaved = json;
    showUndo(message, before);
  }

  let undoTimer = null;

  function showUndo(message, before) {
    const bar = $('undoBar');
    clearTimeout(undoTimer);
    bar.className = 'save-status saved';
    bar.replaceChildren(document.createTextNode(message), ' ', el('button', {
      type: 'button',
      textContent: 'Undo',
      onclick: () => {
        clearTimeout(undoTimer);
        state = { ...Loans.emptyState(), ...JSON.parse(before) };
        if (!write(before)) return;
        lastSaved = before;
        openPay.clear();
        if (editingId && !state.loans.some((l) => l.id === editingId)) resetForm();
        render();
        bar.replaceChildren(document.createTextNode('Undone'));
        undoTimer = setTimeout(() => bar.classList.add('is-faded'), 2500);
      },
    }));
    // Long enough to notice and tap.
    undoTimer = setTimeout(() => bar.classList.add('is-faded'), 8000);
  }

  // ---- Helpers ----------------------------------------------------------

  const pad = (n) => String(n).padStart(2, '0');
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  function thisMonth() {
    const d = new Date();
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  }

  function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    Object.assign(node, props);
    for (const c of children) if (c) node.append(c);
    return node;
  }

  function money(n) {
    const currency = readJson(EXPENSES_KEY, { currency: 'PHP' }).currency || 'PHP';
    try {
      return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(n);
    } catch {
      return n.toFixed(2);
    }
  }

  function monthLabel(key, short = false) {
    const [y, m] = key.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: short ? 'short' : 'long', year: 'numeric' });
  }

  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  function ordinal(n) {
    const s = ['th', 'st', 'nd', 'rd'];
    const v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  }

  function iconButton(kind, label, onclick, extra = '') {
    const btn = el('button', { type: 'button', className: `icon-btn ${extra}`.trim(), title: label, onclick });
    btn.setAttribute('aria-label', label);
    btn.append(PayIcons.actionIcon(kind));
    return btn;
  }

  function field(label, input) {
    return el('label', {}, [document.createTextNode(label), input]);
  }

  // ---- Rendering --------------------------------------------------------

  const openPay = new Set(); // loan ids with the payment form open
  const openHistory = new Set(); // loan ids with the history shown
  let editingId = null;

  function statusText(s) {
    if (s.status === 'done') return s.early ? 'Paid off early' : 'Paid off';
    if (s.status === 'behind') return `Behind ${plural(s.late, 'term')}`;
    if (s.status === 'due') return 'Due this month';
    if (s.status === 'ahead') return `Ahead ${plural(s.ahead, 'term')}`;
    return 'On track';
  }

  function termBoxes(loan, s) {
    if (loan.terms > MAX_BOXES) return '';
    const dueByNow = s.termsPaid + s.late; // past their due date
    const boxes = [];
    for (let t = 1; t <= loan.terms; t++) {
      let cls = 'term';
      if (t <= s.termsPaid) cls += ' is-paid';
      else if (t <= dueByNow) cls += ' is-late';
      else if (t === s.nextTerm) cls += ' is-next';
      const box = el('span', { className: cls, textContent: t, title: `Term ${t} · ${monthLabel(Loans.addMonths(loan.firstMonth, t - 1))}` });
      boxes.push(box);
    }
    const wrap = el('div', { className: 'term-boxes' }, boxes);
    wrap.setAttribute('aria-hidden', 'true');
    return wrap;
  }

  function paymentForm(loan, s) {
    const month = el('input', { type: 'month', value: thisMonth(), required: true });
    // When the terms being paid were due in earlier months, ask when they were
    // actually paid: each in its own month (logged later), or all in one month.
    const whenOwn = el('input', { type: 'radio', name: `when-${loan.id}`, value: 'own' });
    const whenOne = el('input', { type: 'radio', name: `when-${loan.id}`, value: 'one' });
    const ownLabel = el('span');
    const when = el('fieldset', { className: 'when-paid wide', hidden: true }, [
      el('legend', { textContent: 'When did you pay?' }),
      el('label', { className: 'check' }, [whenOwn, ownLabel]),
      el('label', { className: 'check' }, [whenOne, document.createTextNode('All in one month (paid late, or together)')]),
    ]);
    const monthField = field('Month paid', month);
    const coveredMonths = () => {
      const n = Number(terms.value) || 0;
      const from = s.termsPaid + 1;
      return Array.from({ length: Math.min(n, s.termsLeft) }, (_, k) => Loans.addMonths(loan.firstMonth, from - 1 + k));
    };
    const updateWhen = () => {
      const months = coveredMonths();
      const past = months.length > 0 && months[0] < thisMonth();
      when.hidden = !past;
      if (past) {
        const range = months.length === 1 ? monthLabel(months[0]) : `${monthLabel(months[0], true)} – ${monthLabel(months[months.length - 1], true)}`;
        ownLabel.textContent = months.length === 1 ? `In ${range}, when it was due` : `Each term in its own month (${range})`;
      }
      monthField.hidden = past && !whenOne.checked;
    };
    whenOwn.addEventListener('change', updateWhen);
    whenOne.addEventListener('change', updateWhen);
    const terms = el('input', { type: 'number', min: '0', max: String(s.termsLeft), step: '1', value: String(Math.min(Math.max(1, s.behind), s.termsLeft)), required: true, inputMode: 'numeric' });
    const amount = el('input', { type: 'number', min: '0.01', step: '0.01', inputMode: 'decimal' });
    const note = el('input', { maxLength: 120, placeholder: 'Optional', className: 'grow' });
    const hint = el('p', { className: 'hint' });
    let amountEdited = false;
    const update = () => {
      const n = Number(terms.value) || 0;
      if (!amountEdited) amount.value = n ? (Math.round(n * loan.termAmount * 100) / 100).toFixed(2) : '';
      const from = s.termsPaid + 1;
      const paysOff = n >= s.termsLeft || Number(amount.value) >= s.remaining - 0.005;
      hint.textContent = paysOff
        ? `This pays off ${loan.name}: it moves to Paid off and stops showing in later months.`
        : (n > 0 ? `Covers term${n === 1 ? '' : 's'} ${from}${n > 1 ? `–${Math.min(from + n - 1, loan.terms)}` : ''} of ${loan.terms}.` : 'Enter 0 terms for a partial payment that doesn’t complete a term.');
    };
    terms.addEventListener('input', () => { update(); updateWhen(); });
    amount.addEventListener('input', () => { amountEdited = amount.value !== ''; update(); });
    // Paying the whole balance in advance, instead of term by term.
    const payOff = el('button', {
      type: 'button',
      className: 'linkish',
      textContent: `Pay off the rest (${money(s.remaining)})`,
      onclick: () => {
        terms.value = String(s.termsLeft);
        amount.value = s.remaining.toFixed(2);
        amountEdited = true;
        if (!note.value) note.value = 'Paid off in advance';
        update();
        amount.focus();
      },
    });
    update();
    const form = el('form', { className: 'inline-form pay-terms-form', autocomplete: 'off' }, [
      field('Terms paid', terms),
      when,
      monthField,
      field('Amount', amount),
      field('Note', note),
      el('button', { type: 'submit', className: 'primary', textContent: 'Save payment' }),
      el('button', { type: 'button', textContent: 'Cancel', onclick: () => { openPay.delete(loan.id); render(); } }),
      s.termsLeft > 1 ? payOff : '',
      hint,
    ]);
    updateWhen();
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      try {
        if (!when.hidden && !whenOwn.checked && !whenOne.checked) throw new Error('Choose when you paid: in each term’s own month, or all in one month.');
        const p = Loans.cleanPayment({ month: month.value, terms: terms.value, amount: amount.value, note: note.value }, loan);
        if (!when.hidden && whenOwn.checked && p.terms >= 1) {
          for (const one of Loans.paymentsPerTerm(loan, s.termsPaid + 1, p.terms, p.amount, p.note)) {
            state.payments.push({ id: newId(), loanId: loan.id, ...one, created: Date.now() });
          }
        } else {
          state.payments.push({ id: newId(), loanId: loan.id, ...p, created: Date.now() });
        }
      } catch (err) {
        alert(err.message);
        return;
      }
      openPay.delete(loan.id);
      const nowDone = Loans.summary(loan, state.payments, thisMonth()).status === 'done';
      save(nowDone ? `${loan.name} paid off · moved to Paid off` : 'Payment saved');
      render();
    });
    return form;
  }

  // Changing a logged payment: its month and amount, or splitting a payment
  // that covered several terms into one per term, each in its own month.
  let editingPayment = null;
  function paymentEditor(loan, p) {
    const month = el('input', { type: 'month', value: p.month, required: true });
    const amount = el('input', { type: 'number', min: '0.01', step: '0.01', inputMode: 'decimal', value: String(p.amount), required: true });
    const form = el('form', { className: 'inline-form pay-terms-form payment-editor', autocomplete: 'off' }, [
      field('Month paid', month),
      field('Amount', amount),
      el('button', { type: 'submit', className: 'primary', textContent: 'Save' }),
      el('button', { type: 'button', textContent: 'Cancel', onclick: () => { editingPayment = null; render(); } }),
      p.terms > 1 ? el('button', {
        type: 'button',
        className: 'linkish',
        textContent: `Split into ${p.terms} payments, one per term in its own month`,
        onclick: () => {
          const parts = Loans.paymentsPerTerm(loan, p.fromTerm, p.terms, p.amount, p.note);
          const i = state.payments.findIndex((x) => x.id === p.id);
          if (i < 0) return;
          state.payments.splice(i, 1, ...parts.map((x) => ({ id: newId(), loanId: loan.id, ...x, created: p.created || Date.now() })));
          editingPayment = null;
          save(`Split into ${p.terms} payments`);
          render();
        },
      }) : '',
    ]);
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const v = Math.round(Number(amount.value) * 100) / 100;
      if (!/^\d{4}-\d{2}$/.test(month.value) || !(v > 0)) { alert('Enter a month and an amount.'); return; }
      const target = state.payments.find((x) => x.id === p.id);
      if (!target) return;
      target.month = month.value;
      target.amount = v;
      editingPayment = null;
      save('Payment changed');
      render();
    });
    return el('li', { className: 'payment-editor-row' }, [form]);
  }

  function historyList(loan, s) {
    if (!s.history.length) return el('p', { className: 'hint', textContent: 'No payments recorded yet.' });
    const rows = [...s.history].reverse().map((p) =>
      el('li', {}, [
        el('div', {}, [
          el('div', { className: 'pay-month', textContent: monthLabel(p.month) }),
          el('div', {
            className: 'sub',
            textContent: (p.terms
              ? `${p.terms === 1 ? `Term ${p.fromTerm}` : `Terms ${p.fromTerm}–${p.toTerm}`} (${plural(p.terms, 'term')})`
              : 'Partial payment') + (p.note ? ` · ${p.note}` : ''),
          }),
        ]),
        el('div', { className: 'amt', textContent: money(p.amount) }),
        iconButton('edit', `Change the ${monthLabel(p.month)} payment`, () => { editingPayment = editingPayment === p.id ? null : p.id; render(); }),
        iconButton('delete', `Delete the ${monthLabel(p.month)} payment`, () => {
          if (!confirm(`Delete the ${money(p.amount)} payment from ${monthLabel(p.month)}?`)) return;
          state.payments = state.payments.filter((x) => x.id !== p.id);
          save('Payment deleted');
          render();
        }, 'danger'),
      ]));
    // The payment being changed gets its editor right under its row.
    const ordered = [...s.history].reverse();
    const at = ordered.findIndex((p) => p.id === editingPayment);
    if (at >= 0) rows.splice(at + 1, 0, paymentEditor(loan, ordered[at]));
    // Months with more than one payment get a total.
    const byMonth = new Map();
    for (const p of s.history) byMonth.set(p.month, (byMonth.get(p.month) || 0) + p.terms);
    const multi = [...byMonth].filter(([, t]) => t > 1);
    const note = multi.length
      ? el('p', { className: 'hint', textContent: `Several terms in one month: ${multi.map(([m, t]) => `${monthLabel(m, true)} (${t})`).join(', ')}.` })
      : '';
    return el('div', {}, [el('ul', { className: 'tracker-history' }, rows), note]);
  }

  function loanCard(loan, s) {
    const meta = [
      `${money(loan.termAmount)} × ${loan.terms} terms = ${money(s.total)}`,
      `${monthLabel(loan.firstMonth, true)} – ${monthLabel(s.lastMonth, true)}`,
      loan.dueDay ? `due on the ${ordinal(loan.dueDay)}` : '',
    ].filter(Boolean).join(' · ');
    const extra = [
      s.interest !== null ? `Borrowed ${money(loan.borrowed)} · interest ${money(s.interest)}` : '',
      loan.note,
    ].filter(Boolean).join(' · ');
    const next = s.nextTerm
      ? `Next: term ${s.nextTerm} · ${monthLabel(s.nextMonth)}${s.late > 0 ? ` · ${money(s.late * loan.termAmount)} overdue` : ''}`
      : `${s.early ? 'Paid off early' : 'Paid off'}${s.paidOffIn ? ` · last payment ${monthLabel(s.paidOffIn)}` : ''}${s.early ? ` (instead of ${monthLabel(s.lastMonth)})` : ''}`;
    const bar = el('div', { className: 'progress' }, [el('div', { className: 'progress-fill' })]);
    bar.querySelector('.progress-fill').style.width = `${Math.round((s.termsPaid / loan.terms) * 100)}%`;
    bar.setAttribute('aria-hidden', 'true');
    const history = el('details', { className: 'tracker-history-wrap', open: openHistory.has(loan.id) }, [
      el('summary', { textContent: `Payment history (${s.history.length})` }),
      historyList(loan, s),
    ]);
    history.addEventListener('toggle', () => {
      if (history.open) openHistory.add(loan.id);
      else openHistory.delete(loan.id);
    });
    return el('article', { className: `tracker-loan${editingId === loan.id ? ' editing' : ''}` }, [
      el('div', { className: 'tracker-head' }, [
        iconFor(loan),
        el('div', {}, [
          el('h3', {}, [document.createTextNode(loan.name), subTag(loan)]),
          loan.lender ? el('div', { className: 'sub', textContent: loan.lender }) : '',
        ]),
        el('span', { className: `badge ${STATUS[s.status]}`, textContent: statusText(s) }),
        el('span', { className: 'loan-actions' }, [collapseButton(loan), actionMenu(loan, s)]),
      ]),
      el('div', { className: 'sub', textContent: meta }),
      extra ? el('div', { className: 'sub', textContent: extra }) : '',
      bar,
      el('div', { className: 'tracker-numbers' }, [
        el('strong', { textContent: `${s.termsPaid} of ${loan.terms} terms paid` }),
        el('span', { textContent: `${money(s.paid)} paid · ${money(s.remaining)} left` }),
      ]),
      termBoxes(loan, s),
      el('div', { className: `tracker-next${s.late ? ' late' : ''}`, textContent: next }),
      s.nextTerm
        ? (openPay.has(loan.id)
          ? paymentForm(loan, s)
          : el('button', { type: 'button', className: 'primary', textContent: 'Record payment', onclick: () => { openPay.add(loan.id); render(); } }))
        : '',
      history,
    ]);
  }

  // ---- Bills that vary each month ------------------------------------------

  function moneyShort(n) {
    const currency = readJson(EXPENSES_KEY, { currency: 'PHP' }).currency || 'PHP';
    try {
      return new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 0 }).format(n);
    } catch {
      return String(Math.round(n));
    }
  }

  function shortMonth(key) {
    const [y, m] = key.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'short' });
  }

  const monthList = (months) => months.map((m) => monthLabel(m, true)).join(', ');

  function variableStatus(s, month) {
    if (s.status === 'done') return { text: 'Paid off', cls: 'paid' };
    if (!s.behind) return { text: 'Up to date', cls: 'paid' };
    if (s.behind === 1 && s.unpaid[0] === month) return { text: 'Due this month', cls: 'upcoming' };
    return { text: `${plural(s.behind, 'month')} unpaid`, cls: 'overdue' };
  }

  // One chip per month: green with the amount when paid, red when unpaid.
  function monthChips(bill, s, month) {
    let from;
    let to;
    if (s.lastMonth && bill.months <= MAX_BOXES) {
      from = bill.firstMonth;
      to = s.lastMonth;
    } else {
      const lastPaid = s.history.length ? s.history[s.history.length - 1].month : month;
      to = [month, lastPaid, s.nextMonth || month].sort().pop();
      if (s.lastMonth && to > s.lastMonth) to = s.lastMonth;
      from = Loans.addMonths(to, -11);
      if (from < bill.firstMonth) from = bill.firstMonth;
    }
    const chips = [];
    for (let m = from; m <= to; m = Loans.addMonths(m, 1)) {
      const amount = s.byMonth.get(m);
      let cls = 'term month-chip';
      if (amount !== undefined) cls += ' is-paid';
      else if (m <= month) cls += ' is-late';
      else if (m === s.nextMonth) cls += ' is-next';
      const chip = el('span', { className: cls, title: `${monthLabel(m)}${amount !== undefined ? ` · paid ${money(amount)}` : ''}` }, [
        el('span', { textContent: shortMonth(m) }),
        amount !== undefined ? el('span', { className: 'chip-amt', textContent: moneyShort(amount) }) : '',
      ]);
      chips.push(chip);
    }
    if (!chips.length) return '';
    const wrap = el('div', { className: 'term-boxes' }, chips);
    wrap.setAttribute('aria-hidden', 'true');
    return wrap;
  }

  function variablePaymentForm(bill, s) {
    const month = el('input', { type: 'month', value: s.nextMonth || thisMonth(), min: bill.firstMonth, required: true });
    if (s.lastMonth) month.max = s.lastMonth;
    const amount = el('input', { type: 'number', min: '0.01', step: '0.01', inputMode: 'decimal', required: true, placeholder: s.guess !== null ? `about ${s.guess}` : 'e.g. 2350' });
    const note = el('input', { maxLength: 120, placeholder: 'Optional', className: 'grow' });
    const form = el('form', { className: 'inline-form pay-terms-form', autocomplete: 'off' }, [
      field('Bill month', month),
      field('Amount paid', amount),
      field('Note', note),
      el('button', { type: 'submit', className: 'primary', textContent: 'Save payment' }),
      el('button', { type: 'button', textContent: 'Cancel', onclick: () => { openPay.delete(bill.id); render(); } }),
      el('p', { className: 'hint', textContent: 'Enter the actual amount on this month’s bill.' }),
    ]);
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      let p;
      try {
        p = Loans.cleanVariablePayment({ month: month.value, amount: amount.value, note: note.value }, bill);
      } catch (err) {
        alert(err.message);
        return;
      }
      const already = s.byMonth.get(p.month);
      if (already !== undefined && !confirm(`${monthLabel(p.month)} already has ${money(already)} paid. Add ${money(p.amount)} more?`)) return;
      state.payments.push({ id: newId(), loanId: bill.id, ...p, created: Date.now() });
      openPay.delete(bill.id);
      save('Payment saved');
      render();
    });
    return form;
  }

  function variableHistory(bill, s) {
    if (!s.history.length) return el('p', { className: 'hint', textContent: 'No payments recorded yet.' });
    const rows = [...s.history].reverse().map((p) =>
      el('li', {}, [
        el('div', {}, [
          el('div', { className: 'pay-month', textContent: monthLabel(p.month) }),
          p.note ? el('div', { className: 'sub', textContent: p.note }) : '',
        ]),
        el('div', { className: 'amt', textContent: money(p.amount) }),
        iconButton('delete', `Delete the ${monthLabel(p.month)} payment`, () => {
          if (!confirm(`Delete the ${money(p.amount)} payment for ${monthLabel(p.month)}?`)) return;
          state.payments = state.payments.filter((x) => x.id !== p.id);
          save('Payment deleted');
          render();
        }, 'danger'),
      ]));
    return el('ul', { className: 'tracker-history' }, rows);
  }

  function variableCard(bill, s) {
    const month = thisMonth();
    const meta = [
      'Varies each month',
      s.lastMonth
        ? `${monthLabel(bill.firstMonth, true)} – ${monthLabel(s.lastMonth, true)} (${plural(bill.months, 'month')})`
        : `since ${monthLabel(bill.firstMonth, true)}, no end`,
      bill.dueDay ? `due on the ${ordinal(bill.dueDay)}` : '',
    ].join(' · ').replace(/ · $/, '');
    const extra = [
      bill.estimate !== null && bill.estimate !== undefined ? `Usually ${money(bill.estimate)}` : '',
      s.average !== null ? `average ${money(s.average)}` : '',
      s.lastAmount !== null ? `last ${money(s.lastAmount)}` : '',
      bill.note,
    ].filter(Boolean).join(' · ');
    const about = (n) => (n === null ? '' : ` · about ${money(n)}`);
    let next;
    if (s.behind && !(s.behind === 1 && s.unpaid[0] === month)) next = `Not paid: ${monthList(s.unpaid)}${about(s.overdueEstimate)}`;
    else if (s.nextMonth) next = `Next: ${monthLabel(s.nextMonth)}${about(s.guess)}`;
    else next = 'Paid off';
    const st = variableStatus(s, month);
    let bar = '';
    if (s.lastMonth) {
      bar = el('div', { className: 'progress' }, [el('div', { className: 'progress-fill' })]);
      bar.querySelector('.progress-fill').style.width = `${Math.round((s.monthsPaid / bill.months) * 100)}%`;
      bar.setAttribute('aria-hidden', 'true');
    }
    const history = el('details', { className: 'tracker-history-wrap', open: openHistory.has(bill.id) }, [
      el('summary', { textContent: `Payment history (${s.history.length})` }),
      variableHistory(bill, s),
    ]);
    history.addEventListener('toggle', () => {
      if (history.open) openHistory.add(bill.id);
      else openHistory.delete(bill.id);
    });
    return el('article', { className: `tracker-loan${editingId === bill.id ? ' editing' : ''}` }, [
      el('div', { className: 'tracker-head' }, [
        iconFor(bill),
        el('div', {}, [
          el('h3', {}, [document.createTextNode(bill.name), subTag(bill)]),
          bill.lender ? el('div', { className: 'sub', textContent: bill.lender }) : '',
        ]),
        el('span', { className: `badge ${st.cls}`, textContent: st.text }),
        el('span', { className: 'loan-actions' }, [collapseButton(bill), actionMenu(bill, s)]),
      ]),
      el('div', { className: 'sub', textContent: meta }),
      extra ? el('div', { className: 'sub', textContent: extra }) : '',
      bar,
      el('div', { className: 'tracker-numbers' }, [
        el('strong', { textContent: s.lastMonth ? `${s.monthsPaid} of ${plural(bill.months, 'month')} paid` : `${plural(s.monthsPaid, 'month')} paid` }),
        el('span', { textContent: `${money(s.paid)} paid${s.remainingEstimate !== null ? ` · about ${money(s.remainingEstimate)} left` : ''}` }),
      ]),
      monthChips(bill, s, month),
      el('div', { className: `tracker-next${st.cls === 'overdue' ? ' late' : ''}`, textContent: next }),
      s.nextMonth || s.behind
        ? (openPay.has(bill.id)
          ? variablePaymentForm(bill, s)
          : el('button', { type: 'button', className: 'primary', textContent: 'Record payment', onclick: () => { openPay.add(bill.id); render(); } }))
        : '',
      history,
    ]);
  }

  // ---- Sorting -------------------------------------------------------------
  // Remembered on this device.
  const SORT_KEY = 'tracker-sort:v1';
  const SORTS = ['due', 'type', 'provider', 'name'];
  // 'loans' and 'bills' were the type sorts before there was one.
  const savedSort = { loans: 'type', bills: 'type' }[localStorage.getItem(SORT_KEY)] || localStorage.getItem(SORT_KEY);
  let sortBy = SORTS.includes(savedSort) ? savedSort : 'due';

  const byName = (a, b) => a.loan.name.localeCompare(b.loan.name, undefined, { sensitivity: 'base', numeric: true });
  const providerOf = (r) => (r.loan.lender || '').trim();

  function groupTitle(text, count) {
    return el('h3', { className: 'bill-group-title' }, [document.createTextNode(text + ' '), el('span', { textContent: `(${count})` })]);
  }

  // Sorted cards, with group headings when sorting by type or provider.
  // `within` orders the items inside the list or each group.
  function arrange(items, within) {
    if (sortBy === 'name') return [...items].sort(byName).map(card);
    if (sortBy === 'type') {
      const groups = [['Bills', 'bill'], ['Loans', 'loan'], ['Other', 'expense']]
        .map(([title, cat]) => [title, items.filter((r) => Loans.categoryOf(r.loan) === cat).sort(within)]);
      return groups.filter(([, list]) => list.length).flatMap(([title, list]) => [groupTitle(title, list.length), ...list.map(card)]);
    }
    if (sortBy === 'provider') {
      const groups = new Map();
      for (const r of items) {
        const name = providerOf(r);
        const key = name.toLowerCase();
        if (!groups.has(key)) groups.set(key, { name, list: [] });
        groups.get(key).list.push(r);
      }
      return [...groups.values()]
        // A–Z, with the ones without a provider last.
        .sort((a, b) => (!a.name) - (!b.name) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
        .flatMap((g) => [groupTitle(g.name || 'No provider', g.list.length), ...g.list.sort(within).map(card)]);
    }
    return [...items].sort(within).map(card);
  }

  $('trackerSort').value = sortBy;
  $('trackerSort').addEventListener('change', (ev) => {
    sortBy = ev.target.value;
    try { localStorage.setItem(SORT_KEY, sortBy); } catch { /* not saved; still applies now */ }
    render();
  });

  // ---- Filtering -----------------------------------------------------------
  // Status, type and provider are remembered on this device; search isn't.
  const FILTER_KEY = 'tracker-filters:v1';
  const NO_PROVIDER = '\u0000none';
  const filters = { status: 'all', type: '', provider: '', search: '', ...readJson(FILTER_KEY, {}) };
  filters.search = '';
  if (!['all', 'unpaid', 'current', 'done'].includes(filters.status)) filters.status = 'all';
  if (!['', 'bill', 'loan', 'expense', 'fixed', 'variable'].includes(filters.type)) filters.type = '';

  function saveFilters() {
    const { status, type, provider } = filters;
    try { localStorage.setItem(FILTER_KEY, JSON.stringify({ status, type, provider })); } catch { /* still applies now */ }
  }

  const filtering = () => filters.status !== 'all' || !!filters.type || !!filters.provider || !!filters.search.trim();

  function matches(r) {
    const done = r.s.status === 'done';
    if (filters.status === 'unpaid' && (done || !r.s.behind)) return false;
    if (filters.status === 'current' && (done || r.s.behind)) return false;
    if (filters.status === 'done' && !done) return false;
    if (['bill', 'loan', 'expense'].includes(filters.type) && Loans.categoryOf(r.loan) !== filters.type) return false;
    if (filters.type === 'variable' && !Loans.isVariable(r.loan)) return false;
    if (filters.type === 'fixed' && Loans.isVariable(r.loan)) return false;
    if (filters.provider) {
      const p = providerOf(r).toLowerCase();
      if (filters.provider === NO_PROVIDER ? p : p !== filters.provider) return false;
    }
    const words = filters.search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length) {
      const text = [r.loan.name, r.loan.lender, r.loan.note].join(' ').toLowerCase();
      if (!words.every((w) => text.includes(w))) return false;
    }
    return true;
  }

  // Provider choices come from what's saved; a stale choice falls back to all.
  function fillProviders(rows) {
    const names = new Map();
    let none = false;
    for (const r of rows) {
      const name = providerOf(r);
      if (!name) none = true;
      else if (!names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
    }
    const sorted = [...names].sort((a, b) => a[1].localeCompare(b[1], undefined, { sensitivity: 'base' }));
    if (filters.provider && !(filters.provider === NO_PROVIDER ? none : names.has(filters.provider))) filters.provider = '';
    const options = [el('option', { value: '', textContent: 'All providers' })];
    for (const [key, name] of sorted) options.push(el('option', { value: key, textContent: name }));
    if (none) options.push(el('option', { value: NO_PROVIDER, textContent: 'No provider' }));
    $('providerFilter').replaceChildren(...options);
    $('providerFilter').value = filters.provider;
  }

  // What's left and due on a set of rows (estimates for bills that vary).
  function amounts(rows) {
    let left = 0;
    let due = 0;
    for (const r of rows) {
      if (Loans.isVariable(r.loan)) {
        if (r.s.status === 'done') continue;
        left += r.s.remainingEstimate || 0;
        due += r.s.overdueEstimate || 0;
      } else {
        left += r.s.remaining;
        if (r.s.status !== 'done') due += r.s.behind * r.loan.termAmount;
      }
    }
    return { left, due };
  }

  for (const b of document.querySelectorAll('#statusFilter .chip')) {
    b.addEventListener('click', () => { filters.status = b.dataset.status; saveFilters(); render(); });
  }
  $('typeFilter').value = filters.type;
  $('typeFilter').addEventListener('change', (ev) => { filters.type = ev.target.value; saveFilters(); render(); });
  $('providerFilter').addEventListener('change', (ev) => { filters.provider = ev.target.value; saveFilters(); render(); });
  $('trackerSearch').addEventListener('input', (ev) => { filters.search = ev.target.value; render(); });
  $('clearFilters').addEventListener('click', () => {
    Object.assign(filters, { status: 'all', type: '', provider: '', search: '' });
    $('typeFilter').value = '';
    $('trackerSearch').value = '';
    saveFilters();
    render();
  });

  // ---- Month view ----------------------------------------------------------
  // Like the Bills page: pick a month and see what's due, paid and left.
  const VIEW_KEY = 'tracker-view:v1';
  let view = localStorage.getItem(VIEW_KEY) === 'all' ? 'all' : 'month';
  let viewMonth = thisMonth();
  let monthStatus = 'all';
  const ITEM_STATUS = { paid: 'Paid', overdue: 'Overdue', 'due-soon': 'Due this month', upcoming: 'Upcoming' };

  const iconFor = (loan) => PayIcons.billIcon(Loans.iconKind(loan));

  // The subcategory (Bill, Loan or Other) as a small tag after the name.
  function subTag(item) {
    return el('span', { className: 'sub-tag', textContent: Loans.categoryLabel(item) });
  }

  const dueDayText = (item) => (item.dueDay ? `Due on the ${ordinal(item.dueDay)}` : 'Due anytime in the month');
  const amountOf = (item) => (item.amount === null ? 'Varies' : (item.estimated ? `~${money(item.amount)}` : money(item.amount)));

  // Fixed: one payment covering the term(s) up to this one.
  // perTerm: record one payment per term, each in its own month.
  function payFixed(loan, cover, firstTerm, paidMonth, perTerm = false) {
    const last = firstTerm + cover - 1;
    const terms = cover === 1 ? `term ${firstTerm}` : `terms ${firstTerm}–${last}`;
    const input = prompt(`Amount paid for ${loan.name}, ${terms} of ${loan.terms}${cover > 1 ? ` (${cover} terms)` : ''}:`, (Math.round(cover * loan.termAmount * 100) / 100).toFixed(2));
    if (input === null) return;
    try {
      const p = Loans.cleanPayment({ month: paidMonth, terms: cover, amount: input, note: '' }, loan);
      if (perTerm) {
        for (const one of Loans.paymentsPerTerm(loan, firstTerm, p.terms, p.amount)) state.payments.push({ id: newId(), loanId: loan.id, ...one, created: Date.now() });
      } else {
        state.payments.push({ id: newId(), loanId: loan.id, ...p, created: Date.now() });
      }
    } catch (err) {
      alert(err.message);
      return;
    }
    save('Payment saved');
    render();
  }

  // Variable: the actual amount for one bill month.
  function payVariable(loan, month, guess) {
    const input = prompt(`How much was ${loan.name} for ${monthLabel(month)}?${guess !== null ? ` Estimate: ${money(guess)}` : ''}`, guess !== null ? guess.toFixed(2) : '');
    if (input === null) return;
    try {
      const p = Loans.cleanVariablePayment({ month, amount: input, note: '' }, loan);
      state.payments.push({ id: newId(), loanId: loan.id, ...p, created: Date.now() });
    } catch (err) {
      alert(err.message);
      return;
    }
    save('Payment saved');
    render();
  }

  // Fixed: removes the payment that covered this term. Terms count in order,
  // so the terms paid drop by however many that payment covered.
  function undoFixed(loan, termNo) {
    const s = Loans.summary(loan, state.payments, thisMonth());
    const h = s.history.find((x) => x.fromTerm && x.fromTerm <= termNo && x.toTerm >= termNo);
    if (!h) return;
    const terms = h.terms === 1 ? `term ${h.fromTerm}` : `terms ${h.fromTerm}–${h.toTerm}`;
    if (!confirm(`Undo the ${money(h.amount)} payment from ${monthLabel(h.month)} that covered ${terms} of ${loan.name}? Terms paid go from ${s.termsPaid} to ${s.termsPaid - h.terms}.`)) return;
    state.payments = state.payments.filter((p) => p.id !== h.id);
    save(`${loan.name} payment undone`);
    render();
  }

  function undoVariable(loan, month) {
    if (!confirm(`Mark ${loan.name} for ${monthLabel(month)} as not paid? Its payment will be deleted.`)) return;
    state.payments = state.payments.filter((p) => !(p.loanId === loan.id && p.month === month));
    save(`${loan.name} marked not paid`);
    render();
  }

  function monthRow(item) {
    const loan = item.loan;
    const name = loan.name + (item.variable ? '' : ` · term ${item.termNo} of ${loan.terms}`);
    const kind = item.variable ? 'Varies each month' : 'Fixed amount';
    const sub2 = [kind, loan.lender, item.paidIn && item.paidIn !== item.month ? `paid in ${monthLabel(item.paidIn, true)}` : ''].filter(Boolean).join(' · ');
    let action = null;
    if (!item.paid) {
      action = el('button', {
        type: 'button', className: 'primary',
        textContent: item.variable ? 'Mark paid' : (item.cover > 1 ? `Pay ${item.cover} terms` : 'Mark paid'),
        title: item.cover > 1 ? `Terms are paid in order, so this also covers ${plural(item.cover - 1, 'earlier unpaid term')}` : '',
        onclick: () => (item.variable
          ? payVariable(loan, item.month, item.amount)
          // Paying a past month's row: each term goes in its own month.
          : payFixed(loan, item.cover, item.termNo - item.cover + 1, item.month < thisMonth() ? item.month : thisMonth(), item.month < thisMonth())),
      });
    } else {
      action = el('button', {
        type: 'button',
        textContent: 'Undo',
        title: 'Mark as not paid',
        onclick: () => (item.variable ? undoVariable(loan, item.month) : undoFixed(loan, item.termNo)),
      });
    }
    return el('div', { className: `bill-item status-${item.status}` }, [
      iconFor(loan),
      el('div', { className: 'bill-main' }, [
        el('div', { className: 'bill-name' }, [document.createTextNode(name), subTag(loan)]),
        el('div', { className: 'sub', textContent: dueDayText(item) }),
        el('div', { className: 'sub', textContent: sub2 }),
      ]),
      el('div', { className: 'bill-side' }, [
        el('div', { className: 'amt', textContent: amountOf(item) }),
        el('span', { className: `badge ${item.status}`, textContent: ITEM_STATUS[item.status] }),
        action,
      ]),
    ]);
  }

  // A payment logged this month that isn't one of this month's rows.
  function otherLoggedRow(o) {
    const loan = o.loan;
    let text;
    if (o.kind === 'partial') text = 'Partial payment';
    else {
      const terms = o.fromTerm === o.toTerm ? `Term ${o.fromTerm} of ${loan.terms}` : `Terms ${o.fromTerm}–${o.toTerm} of ${loan.terms}`;
      const when = o.fromMonth === o.toMonth ? monthLabel(o.fromMonth) : `${monthLabel(o.fromMonth, true)} – ${monthLabel(o.toMonth, true)}`;
      text = `${terms} · for ${when} · ${o.kind === 'earlier' ? 'caught up' : 'paid ahead'}`;
    }
    return el('div', { className: 'bill-item compact status-paid' }, [
      iconFor(loan),
      el('div', { className: 'bill-main' }, [
        el('div', { className: 'bill-name' }, [document.createTextNode(loan.name), subTag(loan)]),
        el('div', { className: 'sub', textContent: [text, o.payment.note].filter(Boolean).join(' · ') }),
      ]),
      el('div', { className: 'bill-side' }, [
        el('div', { className: 'amt', textContent: money(o.payment.amount) }),
        el('span', { className: 'badge paid', textContent: 'Logged' }),
      ]),
    ]);
  }

  function earlierRow(e) {
    const loan = e.loan;
    const months = e.months.length > 4 ? `${monthList(e.months.slice(0, 3))} and ${e.months.length - 3} more` : monthList(e.months);
    const pay = e.variable
      ? el('button', { type: 'button', className: 'primary', textContent: `Pay ${monthLabel(e.months[0], true)}`, onclick: () => payVariable(loan, e.months[0], Loans.variableSummary(loan, state.payments, thisMonth()).guess) })
      : el('button', { type: 'button', className: 'primary', textContent: e.months.length > 1 ? `Pay ${e.months.length} terms` : 'Pay', onclick: () => {
        const range = e.months.length === 1 ? monthLabel(e.months[0]) : `${monthLabel(e.months[0], true)} – ${monthLabel(e.months[e.months.length - 1], true)}`;
        const onTime = confirm(`Did you already pay ${e.months.length === 1 ? 'this' : 'these'} when ${e.months.length === 1 ? 'it was' : 'they were'} due (${range})?\n\nOK: record ${e.months.length === 1 ? 'it in its own month' : 'each in its own month'}.\nCancel: record ${e.months.length === 1 ? 'it' : 'them'} as paid this month (paying late).`);
        payFixed(loan, e.months.length, Loans.summary(loan, state.payments, thisMonth()).termsPaid + 1, thisMonth(), onTime);
      } });
    return el('div', { className: 'bill-item compact status-overdue' }, [
      iconFor(loan),
      el('div', { className: 'bill-main' }, [
        el('div', { className: 'bill-name', textContent: loan.name }),
        el('div', { className: 'sub', textContent: `Not paid: ${months}` }),
      ]),
      el('div', { className: 'bill-side' }, [
        el('div', { className: 'amt', textContent: e.amount === null ? plural(e.months.length, 'month') : `${e.estimated ? '~' : ''}${money(e.amount)}` }),
        pay,
      ]),
    ]);
  }

  function renderMonth() {
    const now = thisMonth();
    const todayDay = new Date().getDate();
    const label = monthLabel(viewMonth);
    $('monthLabel').textContent = label;
    $('monthTitle').textContent = viewMonth === now ? 'This month' : label;
    $('todayBtn').hidden = viewMonth === now;
    $('mDueLabel').textContent = viewMonth === now ? 'Due this month' : `Due in ${label.split(' ')[0]}`;

    const t = Loans.monthTotals(state, viewMonth, now, todayDay);
    const { items, earlier, estimated } = t;
    $('monthCount').textContent = `(${items.length})`;

    $('mDue').textContent = money(t.due);
    $('mDueSub').textContent = items.length ? `${plural(items.length, 'expense')}${estimated ? ' · includes estimates' : ''}` : 'Nothing due';
    $('mPaid').textContent = money(t.paid);
    $('mPaidLabel').textContent = viewMonth === now ? 'Paid this month' : `Paid in ${label.split(' ')[0]}`;
    const otherCount = Loans.loggedForOtherMonths(state, viewMonth, now, todayDay).length;
    $('mPaidSub').textContent = t.payments.length
      ? `${plural(t.payments.length, 'payment')} logged${otherCount ? ` · ${otherCount} for ${otherCount === 1 ? 'another month' : 'other months'}` : ''}`
      : (items.length ? 'Nothing logged yet' : '');
    $('mLeft').textContent = money(t.left);
    $('mLeftSub').textContent = t.unpaidCount ? `${t.unpaidCount} to pay${estimated ? ' · estimated' : ''}` : (items.length ? 'All paid' : '');
    $('mOver').textContent = money(t.overdue);
    $('mOver').classList.toggle('danger', t.overdueCount > 0);
    $('mOverSub').textContent = t.overdueCount ? `${plural(t.overdueCount, 'payment')}${earlier.length ? ' incl. earlier months' : ''}` : 'None';

    for (const c of document.querySelectorAll('#monthStatus .chip')) c.classList.toggle('active', c.dataset.status === monthStatus);
    const shownEarlier = monthStatus === 'paid' ? [] : earlier;
    $('earlierWrap').hidden = shownEarlier.length === 0;
    $('earlierList').replaceChildren(...shownEarlier.map(earlierRow));
    const total = shownEarlier.reduce((t, e) => t + (e.amount || 0), 0);
    $('earlierTotal').textContent = total ? `(${shownEarlier.some((e) => e.estimated) ? '~' : ''}${money(total)})` : '';
    const shown = items.filter((i) => monthStatus === 'all' || (monthStatus === 'paid' ? i.paid : !i.paid));
    $('monthList').replaceChildren(...shown.map(monthRow));
    // Payments logged this month for other months' terms (or partial): listed so the Paid total adds up.
    const other = Loans.loggedForOtherMonths(state, viewMonth, now, todayDay);
    const showOther = monthStatus !== 'unpaid' && other.length > 0;
    $('otherLoggedWrap').hidden = !showOther;
    $('otherLoggedTitle').textContent = `Also logged in ${label.split(' ')[0]}`;
    $('otherLoggedList').replaceChildren(...(showOther ? other.map(otherLoggedRow) : []));
    $('monthEmpty').hidden = shown.length > 0 || showOther;
    $('monthEmpty').textContent = !items.length
      ? `Nothing due in ${label}.`
      : (monthStatus === 'paid' ? 'Nothing paid yet this month.' : 'Everything due this month is paid.');
  }

  function setView(v) {
    view = v;
    try { localStorage.setItem(VIEW_KEY, v); } catch { /* still applies now */ }
    render();
  }

  for (const b of document.querySelectorAll('#viewToggle button')) b.addEventListener('click', () => setView(b.dataset.view));
  for (const c of document.querySelectorAll('#monthStatus .chip')) c.addEventListener('click', () => { monthStatus = c.dataset.status; render(); });
  $('prevMonth').addEventListener('click', () => { viewMonth = Loans.addMonths(viewMonth, -1); render(); });
  $('nextMonth').addEventListener('click', () => { viewMonth = Loans.addMonths(viewMonth, 1); render(); });
  $('todayBtn').addEventListener('click', () => { viewMonth = thisMonth(); render(); });

  // ---- Collapsed sections ----------------------------------------------------
  // Each list starts collapsed every time the page opens (only its name and
  // count show) and opens on its own with Show. Hiding amounts with the eye
  // (lib/privacy.js) folds them all away again.
  const opened = { month: false, all: false, schedule: false };

  function applyCollapsed() {
    for (const [key, body, toggle] of [['month', 'monthBody', 'monthToggle'], ['all', 'allBody', 'allToggle'], ['schedule', 'scheduleBody', 'scheduleToggle']]) {
      $(body).hidden = !opened[key];
      $(toggle).setAttribute('aria-expanded', String(opened[key]));
      $(toggle).querySelector('.section-action').textContent = opened[key] ? 'Hide' : 'Show';
    }
  }

  $('monthToggle').addEventListener('click', () => { opened.month = !opened.month; applyCollapsed(); });
  $('allToggle').addEventListener('click', () => { opened.all = !opened.all; applyCollapsed(); });
  $('scheduleToggle').addEventListener('click', () => { opened.schedule = !opened.schedule; render(); });

  // ---- Upcoming schedule -----------------------------------------------------
  // Bills and loans by month, as dated tiles like the borrower page: anything
  // overdue first, then this month and the months after.
  let scheduleMonths = 6;
  let scheduleShow = 'unpaid';

  function dueDateIn(month, dueDay) {
    const [y, m] = month.split('-').map(Number);
    const last = new Date(y, m, 0).getDate();
    return new Date(y, m - 1, Math.min(dueDay || last, last));
  }

  function scheduleTile(t) {
    const loan = t.loan;
    const due = dueDateIn(t.month, t.dueDay);
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const days = Math.round((due - today) / 864e5);
    const when = t.paid ? 'Paid'
      : !t.dueDay ? `Any day in ${monthLabel(t.month, true).split(' ')[0]}`
      : days < 0 ? `${-days} day${days === -1 ? '' : 's'} overdue`
      : days === 0 ? 'Due today' : `Due in ${days} day${days === 1 ? '' : 's'}`;
    const status = t.paid ? 'paid' : days < 0 && t.dueDay ? 'overdue' : t.status === 'overdue' ? 'overdue' : days <= 7 ? 'due-soon' : 'upcoming';
    const label = { paid: 'Paid', overdue: 'Overdue', 'due-soon': 'Due soon', upcoming: 'Upcoming' }[status];
    const detail = t.variable ? (t.estimated ? 'Varies · estimate' : 'Varies') : `Term ${t.termNo} of ${loan.terms}`;
    const now = thisMonth();
    const canPay = !t.paid && t.month <= now;
    const pay = canPay ? el('button', {
      type: 'button', className: 'linkish tile-pay', textContent: 'Mark paid',
      onclick: () => (t.variable ? payVariable(loan, t.month, t.amount)
        : payFixed(loan, t.cover || 1, t.termNo - (t.cover || 1) + 1, t.month < now ? t.month : now, t.month < now)),
    }) : '';
    const tile = el('article', { className: `pay-tile is-${status}` }, [
      el('div', { className: 'pay-date' }, [
        el('span', { className: 'pay-date-mon', textContent: due.toLocaleDateString(undefined, { month: 'short' }) }),
        el('span', { className: 'pay-date-day', textContent: t.dueDay ? String(due.getDate()) : '—' }),
        el('span', { className: 'pay-date-wd', textContent: t.dueDay ? due.toLocaleDateString(undefined, { weekday: 'short' }) : 'any' }),
      ]),
      el('div', { className: 'pay-info' }, [
        el('div', { className: 'pay-loan' }, [document.createTextNode(loan.name), subTag(loan)]),
        el('div', { className: 'sub pay-due', textContent: when }),
        el('div', { className: 'sub', textContent: [detail, loan.lender].filter(Boolean).join(' · ') }),
      ]),
      el('div', { className: 'pay-side' }, [
        el('div', { className: 'pay-amt', textContent: t.amount === null ? 'Varies' : `${t.estimated ? '~' : ''}${money(t.amount)}` }),
        el('span', { className: `badge ${status}`, textContent: label }),
        pay,
      ]),
    ]);
    tile.title = due.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
    return tile;
  }

  function renderSchedule() {
    const now = thisMonth();
    const todayDay = new Date().getDate();
    const groups = [];
    // Overdue from earlier months: one tile per month still owed.
    const earlier = [];
    for (const e of Loans.unpaidBefore(state, now, now)) {
      const s = Loans.isVariable(e.loan) ? null : Loans.summary(e.loan, state.payments, now);
      e.months.forEach((m, k) => earlier.push({
        loan: e.loan, month: m, dueDay: e.loan.dueDay, variable: Loans.isVariable(e.loan), paid: false, status: 'overdue',
        amount: Loans.isVariable(e.loan) ? Loans.variableSummary(e.loan, state.payments, now).guess : e.loan.termAmount,
        estimated: Loans.isVariable(e.loan), termNo: s ? s.termsPaid + 1 + k : null, cover: s ? k + 1 : 1,
      }));
    }
    if (earlier.length) groups.push({ title: 'Overdue from earlier months', items: earlier });
    let total = earlier.length;
    for (let k = 0; k < scheduleMonths; k++) {
      const m = Loans.addMonths(now, k);
      const items = Loans.monthItems(state, m, now, todayDay)
        .filter((i) => scheduleShow === 'all' || !i.paid)
        .sort((a, b) => (a.dueDay || 32) - (b.dueDay || 32) || a.loan.name.localeCompare(b.loan.name));
      total += items.filter((i) => !i.paid).length;
      if (items.length) groups.push({ title: monthLabel(m), items });
    }
    $('scheduleCount').textContent = `(${total} to pay)`;
    for (const c of $('scheduleFilter').children) c.classList.toggle('active', c.dataset.show === scheduleShow);
    if (!opened.schedule) return;
    $('scheduleMonths').replaceChildren(...groups.map((g) => {
      const left = g.items.filter((i) => !i.paid);
      const sum = left.reduce((t, i) => t + (i.amount || 0), 0);
      const est = left.some((i) => i.estimated);
      return el('section', { className: 'pay-group' }, [
        el('div', { className: 'pay-group-head' }, [
          el('h3', { textContent: g.title }),
          el('span', { className: `pay-group-left${left.length ? '' : ' done'}`, textContent: left.length ? `${est ? '~' : ''}${money(sum)} left` : 'All paid' }),
        ]),
        el('div', { className: 'pay-grid' }, g.items.map(scheduleTile)),
      ]);
    }));
    $('scheduleEmpty').hidden = groups.length > 0;
    $('scheduleEmpty').textContent = scheduleShow === 'unpaid' ? `Nothing to pay in the next ${scheduleMonths} months.` : `Nothing scheduled in the next ${scheduleMonths} months.`;
    $('scheduleMore').textContent = `Show ${scheduleMonths >= 12 ? 'the next 6' : '6 more'} months`;
    $('scheduleMore').hidden = scheduleMonths >= 24;
  }

  for (const c of $('scheduleFilter').children) c.addEventListener('click', () => { scheduleShow = c.dataset.show; render(); });
  $('scheduleMore').addEventListener('click', () => { scheduleMonths += 6; render(); });

  // ---- Compact rows ----------------------------------------------------------
  // Each expense shows as one line (icon, name, what's due, status, Pay, ⋯).
  // Tap a line to open its full card; Pay opens it with the payment form.
  const expandedRows = new Set();

  function collapseButton(loan) {
    // A round button matching ⋯, with an up-arrow.
    const b = el('button', { type: 'button', className: 'icon-btn collapse-btn', textContent: '⌃', title: 'Show less', onclick: () => { expandedRows.delete(loan.id); openPay.delete(loan.id); render(); } });
    b.setAttribute('aria-label', `Show less of ${loan.name}`);
    return b;
  }

  // Edit and Delete live in a small menu, so they're hard to hit by accident.
  let openMenu = null;
  function closeMenu() {
    if (openMenu) openMenu.hidden = true;
    openMenu = null;
  }
  document.addEventListener('click', (ev) => { if (openMenu && !ev.target.closest('.row-menu')) closeMenu(); });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') closeMenu(); });

  function actionMenu(loan, s) {
    const list = el('div', { className: 'row-menu-list', hidden: true }, [
      el('button', { type: 'button', textContent: 'Edit', onclick: () => { closeMenu(); startEdit(loan); } }),
      el('button', { type: 'button', className: 'danger-text', textContent: 'Delete', onclick: () => { closeMenu(); removeLoan(loan, s); } }),
    ]);
    const btn = el('button', { type: 'button', className: 'icon-btn row-menu-btn', textContent: '⋯', title: `More for ${loan.name}` });
    btn.setAttribute('aria-label', `More for ${loan.name}`);
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const wasOpen = openMenu === list;
      closeMenu();
      if (!wasOpen) { list.hidden = false; openMenu = list; }
    });
    return el('span', { className: 'row-menu' }, [btn, list]);
  }

  // "Nov 9", or "Nov 2026" when there's no due day.
  const dueOn = (month, day) => (day ? `${shortMonth(month)} ${day}` : monthLabel(month, true));

  function rowSummary(loan, s) {
    if (s.status === 'done') return { amount: money(s.paid), note: 'Paid off', badge: Loans.isVariable(loan) ? variableStatus(s, thisMonth()) : { text: statusText(s), cls: 'paid' } };
    if (Loans.isVariable(loan)) {
      const st = variableStatus(s, thisMonth());
      const overdue = st.cls === 'overdue';
      const amt = overdue ? s.overdueEstimate : s.guess;
      return {
        amount: amt === null ? 'Varies' : `~${money(amt)}`,
        note: overdue ? `${plural(s.behind, 'month')} unpaid` : `due ${dueOn(s.nextMonth, loan.dueDay)}`,
        badge: st,
      };
    }
    return {
      amount: money(s.behind > 0 ? s.behind * loan.termAmount : loan.termAmount),
      note: s.late > 0 ? `${plural(s.late, 'term')} overdue` : `term ${s.nextTerm} of ${loan.terms} · due ${dueOn(s.nextMonth, loan.dueDay)}`,
      badge: { text: statusText(s), cls: STATUS[s.status] },
    };
  }

  function compactRow(r) {
    const { loan, s } = r;
    const info = rowSummary(loan, s);
    const open = () => { expandedRows.add(loan.id); render(); };
    const pay = s.status === 'done' ? null : el('button', {
      type: 'button', className: 'primary pay-btn', textContent: 'Pay',
      onclick: (ev) => {
        ev.stopPropagation();
        expandedRows.add(loan.id);
        openPay.add(loan.id);
        render();
        document.getElementById(`row-${loan.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      },
    });
    const row = el('article', { className: `expense-row status-${info.badge.cls}`, id: `row-${loan.id}`, tabIndex: 0 }, [
      iconFor(loan),
      el('div', { className: 'row-main' }, [
        el('div', { className: 'row-name' }, [document.createTextNode(loan.name), subTag(loan)]),
        el('div', { className: 'sub', textContent: [info.note, loan.lender].filter(Boolean).join(' · ') }),
      ]),
      el('div', { className: 'row-side' }, [
        el('div', { className: 'amt', textContent: info.amount }),
        el('span', { className: `badge ${info.badge.cls}`, textContent: info.badge.text }),
      ]),
      el('div', { className: 'row-actions' }, [pay, actionMenu(loan, s)]),
      el('span', { className: 'row-chevron', 'aria-hidden': 'true', textContent: '›' }),
    ]);
    row.setAttribute('aria-label', `${loan.name}: ${info.note}. Open details.`);
    row.addEventListener('click', (ev) => { if (!ev.target.closest('button, a, input, select')) open(); });
    row.addEventListener('keydown', (ev) => { if ((ev.key === 'Enter' || ev.key === ' ') && ev.target === row) { ev.preventDefault(); open(); } });
    return row;
  }

  const fullCard = (r) => {
    const c = Loans.isVariable(r.loan) ? variableCard(r.loan, r.s) : loanCard(r.loan, r.s);
    c.id = `row-${r.loan.id}`;
    return c;
  };
  const card = (r) => (expandedRows.has(r.loan.id) || editingId === r.loan.id ? fullCard(r) : compactRow(r));

  function render() {
    const month = thisMonth();
    const rows = state.loans.map((loan) => ({
      loan,
      s: Loans.isVariable(loan) ? Loans.variableSummary(loan, state.payments, month) : Loans.summary(loan, state.payments, month),
    }));
    const active = rows.filter((r) => r.s.status !== 'done');
    const fixed = active.filter((r) => !Loans.isVariable(r.loan));
    const variable = active.filter((r) => Loans.isVariable(r.loan));

    const left = rows.filter((r) => !Loans.isVariable(r.loan)).reduce((t, r) => t + r.s.remaining, 0) +
      variable.reduce((t, r) => t + (r.s.remainingEstimate || 0), 0);
    const leftEstimated = variable.some((r) => r.s.remainingEstimate);
    const due = fixed.reduce((t, r) => t + r.s.behind * r.loan.termAmount, 0) +
      variable.reduce((t, r) => t + (r.s.overdueEstimate || 0), 0);
    const dueEstimated = variable.some((r) => r.s.behind);
    const dueMonths = active.reduce((t, r) => t + r.s.behind, 0);
    const termsToGo = fixed.reduce((t, r) => t + r.s.termsLeft, 0);
    const paid = Loans.paidInMonth(state, month);
    $('sumLeft').textContent = money(left);
    $('sumLeftSub').textContent = [termsToGo ? `${plural(termsToGo, 'term')} to go` : '', leftEstimated ? 'includes estimates' : ''].filter(Boolean).join(' · ');
    $('sumDue').textContent = money(due);
    $('sumDue').classList.toggle('danger', due > 0 || dueMonths > 0);
    $('sumDueSub').textContent = dueMonths ? `${plural(dueMonths, 'payment')} not made yet${dueEstimated ? ' · estimated' : ''}` : 'All caught up';
    $('paidLabel').textContent = `Paid in ${monthLabel(month).split(' ')[0]}`;
    $('sumPaid').textContent = money(paid.amount);
    $('sumPaidSub').textContent = paid.count ? plural(paid.count, 'payment') : '';
    $('sumLoans').textContent = String(active.length);
    $('allCount').textContent = `(${rows.length})`;
    $('sumLoansSub').textContent = `active${rows.length > active.length ? ` · ${rows.length - active.length} paid off` : ''}`;

    // ---- The list, after filters ----
    fillProviders(rows);
    for (const c of document.querySelectorAll('#statusFilter .chip')) c.classList.toggle('active', c.dataset.status === filters.status);
    const picked = rows.filter(matches);
    const dueOrder = (a, b) =>
      // Behind first, then by the next month due.
      ((b.s.late ?? b.s.behind) > 0) - ((a.s.late ?? a.s.behind) > 0) || (b.s.behind > 0) - (a.s.behind > 0) || String(a.s.nextMonth || '9999').localeCompare(String(b.s.nextMonth || '9999')) || byName(a, b);
    // Paid-off ones are kept in a collapsed archive, most recent first,
    // unless the Paid off filter is on: then they're the main list.
    const lastPaid = (r) => (r.s.history.length ? r.s.history[r.s.history.length - 1].month : '');
    const doneOrder = (a, b) => lastPaid(b).localeCompare(lastPaid(a)) || byName(a, b);
    const pickedActive = picked.filter((r) => r.s.status !== 'done');
    const pickedDone = picked.filter((r) => r.s.status === 'done');
    const showDoneInMain = filters.status === 'done';
    const main = showDoneInMain ? pickedDone : pickedActive;
    $('loanList').replaceChildren(...arrange(main, showDoneInMain ? doneOrder : dueOrder));
    const archive = showDoneInMain ? [] : pickedDone;
    $('doneList').replaceChildren(...arrange(archive, doneOrder));
    $('doneWrap').hidden = archive.length === 0;
    $('doneTitle').textContent = `Paid off (${archive.length})`;

    const on = filtering();
    $('clearFilters').hidden = !on;
    $('filterSummary').hidden = !on;
    if (on) {
      const sum = amounts(picked);
      $('filterSummary').textContent = `Showing ${picked.length} of ${rows.length}` +
        (picked.length ? `${sum.left > 0 ? ` · ${money(sum.left)} left` : ''} · ${money(sum.due)} due by this month` : '') +
        (picked.some((r) => Loans.isVariable(r.loan) && r.s.status !== 'done') ? ' (bills that vary are estimated)' : '');
    }

    $('loanEmpty').hidden = main.length > 0;
    if (!rows.length) $('loanEmpty').textContent = 'Nothing here yet. Tap Add expense at the top: a fixed amount over a set number of months, or an amount that varies each month.';
    else if (on && !picked.length) $('loanEmpty').textContent = 'Nothing matches these filters.';
    else if (showDoneInMain) $('loanEmpty').textContent = 'Nothing paid off yet.';
    else if (on) $('loanEmpty').textContent = pickedDone.length ? 'Only paid-off ones match: see Paid off below.' : 'Nothing matches these filters.';
    else $('loanEmpty').textContent = 'Everything here is paid off.';
    if (!rows.length) $('loanFormWrap').open = true;

    // Which view is showing.
    const byMonth = view === 'month';
    for (const b of document.querySelectorAll('#viewToggle button')) b.classList.toggle('active', b.dataset.view === view);
    $('monthNav').hidden = !byMonth;
    $('monthStats').hidden = !byMonth;
    $('monthCard').hidden = !byMonth;
    $('allStats').hidden = byMonth;
    $('allCard').hidden = byMonth;
    if (byMonth) renderMonth();
    renderSchedule();
    applyCollapsed();
  }

  // ---- Adding / editing bills and loans -------------------------------------

  const form = $('loanForm');
  const inputs = {
    name: $('loanName'),
    lender: $('loanLender'),
    termAmount: $('loanTermAmount'),
    terms: $('loanTerms'),
    estimate: $('billEstimate'),
    months: $('billMonths'),
    firstMonth: $('loanFirstMonth'),
    dueDay: $('loanDueDay'),
    borrowed: $('loanBorrowed'),
    note: $('loanNote'),
    icon: $('iconSelect'),
  };

  // Icon choices, and a preview of the one that will show (Auto guesses from the name).
  for (const [value, label] of Object.entries(Loans.ICONS)) inputs.icon.append(el('option', { value, textContent: label }));
  function updateIconPreview() {
    const kind = Loans.iconKind({ name: inputs.name.value, lender: inputs.lender.value, category: formCategory, kind: formKind === 'variable' ? 'variable' : undefined, icon: inputs.icon.value });
    $('iconPreview').replaceChildren(PayIcons.billIcon(kind));
  }
  form.addEventListener('input', updateIconPreview);
  inputs.icon.addEventListener('change', updateIconPreview);
  let formKind = 'fixed';
  let formCategory = 'bill';
  // The subcategory a new expense starts with: the one used last time.
  let addCategory = 'bill';

  function setCategory(category) {
    formCategory = category;
    $('categorySelect').value = category;
    labelFields();
  }

  // Labels and examples follow whether it's a bill or a loan, and its amount type.
  function labelFields() {
    const variable = formKind === 'variable';
    const text = {
      loan: ['Lender (optional)', 'e.g. Home Credit, BPI, SSS', 'e.g. Phone (Home Credit)'],
      bill: ['Provider (optional)', 'e.g. Meralco, Maynilad, PLDT, BPI', variable ? 'e.g. Electricity' : 'e.g. Rent'],
      expense: ['Paid to (optional)', 'e.g. SM, Puregold, school', variable ? 'e.g. Groceries' : 'e.g. Allowance'],
    }[formCategory];
    // Amount borrowed (to show the interest) is only for fixed-amount loans.
    $('borrowedField').hidden = variable || formCategory !== 'loan';
    $('lenderLabel').textContent = text[0];
    inputs.lender.placeholder = text[1];
    inputs.name.placeholder = text[2];
    if (typeof updateIconPreview === 'function') updateIconPreview();
  }

  $('categorySelect').addEventListener('change', (ev) => setCategory(ev.target.value));

  function setKind(kind) {
    formKind = kind;
    const variable = kind === 'variable';
    for (const b of document.querySelectorAll('#kindToggle button')) b.classList.toggle('active', b.dataset.kind === kind);
    for (const lab of form.querySelectorAll('label[data-kind]')) lab.hidden = lab.dataset.kind !== kind;
    inputs.termAmount.required = !variable;
    inputs.terms.required = !variable;
    labelFields();
    updatePreview();
  }

  for (const b of document.querySelectorAll('#kindToggle button')) {
    b.addEventListener('click', () => { if (!b.disabled) setKind(b.dataset.kind); });
  }

  function values() {
    const v = { ...Object.fromEntries(Object.entries(inputs).map(([k, input]) => [k, input.value])), category: formCategory };
    if (formCategory !== 'loan') v.borrowed = '';
    return v;
  }

  function updatePreview() {
    const v = values();
    if (formKind === 'variable') {
      if (!v.firstMonth) { $('loanPreview').textContent = ''; return; }
      const n = Number(v.months);
      const est = v.estimate === '' ? null : Number(v.estimate);
      const span = v.months !== '' && Number.isInteger(n) && n >= 1
        ? `${n} month${n === 1 ? '' : 's'}, from ${monthLabel(v.firstMonth)} to ${monthLabel(Loans.addMonths(v.firstMonth, n - 1))}`
        : `Every month from ${monthLabel(v.firstMonth)}, no end`;
      const total = est !== null && est >= 0 && v.months !== '' && n >= 1 ? `, about ${money(est * n)} in total` : '';
      $('loanPreview').textContent = `${span}.${est !== null && est >= 0 ? ` About ${money(est)} a month${total}.` : ''} You enter the actual amount each month.`;
      return;
    }
    const per = Number(v.termAmount);
    const n = Number(v.terms);
    if (!(per > 0) || !Number.isInteger(n) || n < 1 || !v.firstMonth) {
      $('loanPreview').textContent = '';
      return;
    }
    const total = Math.round(per * n * 100) / 100;
    const borrowed = Number(v.borrowed);
    $('loanPreview').textContent = `${n} months of ${money(per)} = ${money(total)}, from ${monthLabel(v.firstMonth)} to ${monthLabel(Loans.addMonths(v.firstMonth, n - 1))}.` +
      (v.borrowed !== '' && borrowed >= 0 ? ` Interest: ${money(total - borrowed)}.` : '');
  }
  form.addEventListener('input', updatePreview);

  function lockKind(locked) {
    for (const b of document.querySelectorAll('#kindToggle button')) {
      b.disabled = locked && b.dataset.kind !== formKind;
      b.title = b.disabled ? 'Can’t change the type once payments are recorded' : '';
    }
  }

  function resetForm() {
    form.reset();
    editingId = null;
    inputs.firstMonth.value = view === 'month' ? viewMonth : thisMonth();
    $('formTitle').textContent = 'Add expense';
    $('loanSubmit').textContent = 'Add expense';
    $('loanCancel').hidden = true;
    lockKind(false);
    setCategory(addCategory);
    setKind(formKind);
  }

  function startEdit(loan) {
    editingId = loan.id;
    for (const [k, input] of Object.entries(inputs)) input.value = loan[k] ?? '';
    setKind(Loans.isVariable(loan) ? 'variable' : 'fixed');
    setCategory(Loans.categoryOf(loan));
    lockKind(state.payments.some((p) => p.loanId === loan.id));
    $('formTitle').textContent = `Edit ${loan.name}`;
    $('loanSubmit').textContent = 'Save changes';
    $('loanCancel').hidden = false;
    $('loanFormWrap').open = true;
    render();
    $('loanFormWrap').scrollIntoView({ behavior: 'smooth', block: 'start' });
    inputs.name.focus({ preventScroll: true });
  }

  function removeLoan(loan, s) {
    const paidNote = s.history.length ? ` Its ${plural(s.history.length, 'recorded payment')} will be deleted too.` : '';
    if (!confirm(`Delete ${loan.name}?${paidNote}`)) return;
    state.loans = state.loans.filter((l) => l.id !== loan.id);
    state.payments = state.payments.filter((p) => p.loanId !== loan.id);
    if (editingId === loan.id) resetForm();
    save(`${loan.name} deleted`);
    render();
  }

  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    let loan;
    try {
      loan = formKind === 'variable' ? Loans.cleanVariable(values()) : Loans.cleanLoan(values());
    } catch (err) {
      alert(err.message);
      return;
    }
    if (editingId) {
      const i = state.loans.findIndex((l) => l.id === editingId);
      if (i >= 0) {
        const merged = { ...state.loans[i], ...loan };
        if (formKind === 'fixed') delete merged.kind;
        state.loans[i] = merged;
      }
    } else {
      state.loans.push({ id: newId(), ...loan, created: Date.now() });
    }
    const message = editingId ? `${loan.name} updated` : `${loan.name} added`;
    if (!editingId) addCategory = formCategory;
    resetForm();
    $('loanFormWrap').open = false;
    save(message);
    render();
  });

  $('loanCancel').addEventListener('click', () => {
    resetForm();
    render();
  });

  // Another tab, or a sync from another device, changed the data.
  // Amounts shown or hidden (the eye button in the header).
  window.addEventListener('balance:amounts', () => {
    if (window.BalancePrivacy && window.BalancePrivacy.hidden) { opened.month = false; opened.all = false; opened.schedule = false; }
    render();
  });

  window.addEventListener('storage', (ev) => {
    if (ev.key === LOANS_KEY) {
      state = readJson(LOANS_KEY, Loans.emptyState());
      lastSaved = JSON.stringify(state);
    }
    if (ev.key === LOANS_KEY || ev.key === EXPENSES_KEY) render();
  });

  resetForm();
  render();
})();
