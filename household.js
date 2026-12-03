(() => {
  'use strict';

  // Vlad's monthly bills: fixed ones (the same every month) and variable ones
  // (a different amount each month; a credit card can list its charges).
  // Saved on this device and synced like the other pages (lib/sync.js).
  //
  // state = {
  //   bills:   [{ id, name, kind: 'fixed' | 'variable', amount, startMonth }],
  //   months:  { 'billId:YYYY-MM': { amount?, paid?, paidOn? } },
  //   charges: [{ id, billId, month, date, name, amount }],
  // }
  const KEY = 'household-bills:v1';
  const EXPENSES_KEY = 'expense-tracker:v1';
  const $ = (id) => document.getElementById(id);
  const pad = (n) => String(n).padStart(2, '0');
  const round = (n) => Math.round(n * 100) / 100;
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  function thisMonth() {
    const d = new Date();
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  }
  function addMonths(month, n) {
    const [y, m] = month.split('-').map(Number);
    const d = new Date(y, m - 1 + n, 1);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  }
  function monthLabel(key, short = false) {
    const [y, m] = key.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: short ? 'short' : 'long', year: 'numeric' });
  }
  const shortMonth = (key) => new Date(...key.split('-').map((x, i) => Number(x) - i), 1).toLocaleDateString(undefined, { month: 'short' });

  function money(n) {
    let currency = 'PHP';
    try { currency = (JSON.parse(localStorage.getItem(EXPENSES_KEY) || '{}').currency) || 'PHP'; } catch { /* default */ }
    try {
      return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(n);
    } catch {
      return n.toFixed(2);
    }
  }

  function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    Object.assign(node, props);
    for (const c of children) if (c) node.append(c);
    return node;
  }

  // ---- Storage ----------------------------------------------------------

  // The first time, start from the "Monthly Bills" spreadsheet.
  function starter() {
    const s = { v: 1, bills: [], months: {}, charges: [] };
    const bill = (name, kind, amount, paid = [], amounts = {}) => {
      const id = newId() + s.bills.length;
      s.bills.push({ id, name, kind, amount, startMonth: '2026-09' });
      for (const m of paid) s.months[`${id}:${m}`] = { ...(s.months[`${id}:${m}`] || {}), paid: true };
      for (const [m, a] of Object.entries(amounts)) s.months[`${id}:${m}`] = { ...(s.months[`${id}:${m}`] || {}), amount: a };
      return id;
    };
    bill('House', 'fixed', 25000, ['2026-09', '2026-10']);
    bill('Wifi', 'fixed', 1700, ['2026-09', '2026-10', '2026-11']);
    bill('Association Dues', 'fixed', 400, ['2026-09', '2026-10', '2026-11']);
    bill('Water', 'variable', null, [], { '2026-09': 234.47, '2026-10': 253.4 });
    bill('Electricity', 'variable', null, ['2026-09', '2026-10', '2026-11'], { '2026-09': 8799.66, '2026-10': 8799.66, '2026-11': 8799.66 });
    const cc = bill('Credit card: Grocery', 'variable', null);
    for (const [date, name, amount] of [['2026-09-01', 'Gaisano', 3649.77], ['2026-09-08', 'MrDIY', 445], ['2026-09-09', 'Dali', 159.75], ['2026-09-10', '3 months association dues', 1200], ['2026-09-10', 'Cotton bedsheets', 1356]]) {
      s.charges.push({ id: newId() + s.charges.length, billId: cc, month: '2026-09', date, name, amount });
    }
    return s;
  }

  // Variable bills used to carry a "usual amount" shown as an estimate. Now a
  // month with nothing entered is ₱0 (some months have no bill). Months already
  // marked paid keep that usual amount as what was paid.
  function withoutEstimates(s) {
    let changed = false;
    for (const b of s.bills) {
      if (b.kind !== 'variable' || b.amount == null) continue;
      for (const [k, e] of Object.entries(s.months)) {
        const [id, month] = k.split(':');
        if (id !== b.id || !e.paid || e.amount != null) continue;
        if (s.charges.some((c) => c.billId === b.id && c.month === month)) continue;
        s.months[k] = { ...e, amount: b.amount };
      }
      b.amount = null;
      changed = true;
    }
    if (changed) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* not saved */ } }
    return s;
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) return withoutEstimates({ v: 1, bills: [], months: {}, charges: [], ...JSON.parse(raw) });
    } catch { /* fall through */ }
    const s = starter();
    try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* not saved */ }
    return s;
  }

  let state = load();

  function save(message) {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
      window.BalanceSync?.changed();
    } catch {
      alert('Couldn’t save on this device (storage is full or blocked).');
      return;
    }
    if (message) toast(message);
  }

  let toastTimer = null;
  function toast(text) {
    let bar = $('hhStatus');
    if (!bar) { bar = el('p', { id: 'hhStatus', className: 'save-status saved' }); bar.setAttribute('role', 'status'); document.body.append(bar); }
    clearTimeout(toastTimer);
    bar.className = 'save-status saved';
    bar.textContent = text;
    toastTimer = setTimeout(() => bar.classList.add('is-faded'), 2500);
  }

  // ---- Amounts ----------------------------------------------------------

  const entry = (bill, month) => state.months[`${bill.id}:${month}`] || {};
  const chargesFor = (bill, month) => state.charges.filter((c) => c.billId === bill.id && c.month === month);
  const isDue = (bill, month) => month >= bill.startMonth && (!bill.endMonth || month <= bill.endMonth);

  // { amount }: a fixed bill's amount; a variable bill's charges, or the
  // amount entered for the month, or ₱0 when nothing's entered.
  function amountFor(bill, month) {
    const e = entry(bill, month);
    if (bill.kind === 'fixed') return { amount: e.amount ?? bill.amount ?? 0, estimated: false };
    const ch = chargesFor(bill, month);
    if (ch.length) return { amount: round(ch.reduce((t, c) => t + c.amount, 0)), estimated: false };
    if (e.amount != null) return { amount: e.amount, estimated: false };
    return { amount: 0, estimated: false };
  }

  function setEntry(bill, month, changes) {
    const k = `${bill.id}:${month}`;
    const next = { ...(state.months[k] || {}), ...changes };
    for (const f of Object.keys(next)) if (next[f] === undefined || next[f] === null || next[f] === false) delete next[f];
    if (Object.keys(next).length) state.months[k] = next;
    else delete state.months[k];
  }

  function togglePaid(bill, month) {
    const paid = !entry(bill, month).paid;
    setEntry(bill, month, { paid: paid || undefined, paidOn: paid ? new Date().toISOString().slice(0, 10) : undefined });
    save(`${bill.name}, ${monthLabel(month, true)}: ${paid ? 'paid' : 'not paid'}`);
    render();
  }

  // ---- Rendering --------------------------------------------------------

  let viewMonth = thisMonth();
  const openCharges = new Set();
  let editingId = null;

  function paidBox(bill, month) {
    const paid = Boolean(entry(bill, month).paid);
    const b = el('button', { type: 'button', className: `paid-box${paid ? ' is-paid' : ''}`, textContent: paid ? '✓' : '', onclick: () => togglePaid(bill, month) });
    b.setAttribute('aria-label', `${bill.name}, ${monthLabel(month)}: ${paid ? 'paid (tap to undo)' : 'not paid (tap to mark paid)'}`);
    b.setAttribute('aria-pressed', String(paid));
    return b;
  }

  function billMenu(bill) {
    const list = el('div', { className: 'row-menu-list', hidden: true }, [
      el('button', { type: 'button', textContent: 'Edit', onclick: () => { list.hidden = true; startEdit(bill); } }),
      el('button', { type: 'button', className: 'danger-text', textContent: 'Delete', onclick: () => { list.hidden = true; removeBill(bill); } }),
    ]);
    const btn = el('button', { type: 'button', className: 'icon-btn row-menu-btn', textContent: '⋯', title: `More for ${bill.name}` });
    btn.setAttribute('aria-label', `More for ${bill.name}`);
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const was = !list.hidden;
      document.querySelectorAll('.row-menu-list').forEach((x) => { x.hidden = true; });
      list.hidden = was;
    });
    return el('span', { className: 'row-menu' }, [btn, list]);
  }
  document.addEventListener('click', (ev) => { if (!ev.target.closest('.row-menu')) document.querySelectorAll('.row-menu-list').forEach((x) => { x.hidden = true; }); });

  function fixedRow(bill) {
    const { amount } = amountFor(bill, viewMonth);
    const paid = entry(bill, viewMonth).paid;
    return el('div', { className: `bill-item hh-row status-${paid ? 'paid' : 'upcoming'}` }, [
      paidBox(bill, viewMonth),
      el('div', { className: 'bill-main' }, [el('div', { className: 'bill-name', textContent: bill.name }), el('div', { className: 'sub', textContent: paid ? 'Paid' : 'Not paid yet' })]),
      el('div', { className: 'bill-side' }, [el('div', { className: 'amt', textContent: money(amount) })]),
      billMenu(bill),
    ]);
  }

  function variableRow(bill) {
    const { amount, estimated } = amountFor(bill, viewMonth);
    const paid = entry(bill, viewMonth).paid;
    const ch = chargesFor(bill, viewMonth);
    const key = `${bill.id}:${viewMonth}`;
    const open = openCharges.has(key);
    // The month's amount: typed in, unless it's the sum of listed charges.
    const input = el('input', { type: 'number', min: '0', step: '0.01', inputMode: 'decimal', className: 'hh-amount', value: !estimated && !ch.length ? String(amount) : '', placeholder: '0.00' });
    input.setAttribute('aria-label', `${bill.name} amount for ${monthLabel(viewMonth)}`);
    input.addEventListener('change', () => {
      const v = input.value === '' ? undefined : round(Number(input.value));
      if (v !== undefined && !(v >= 0)) return;
      setEntry(bill, viewMonth, { amount: v });
      save(`${bill.name}, ${monthLabel(viewMonth, true)}: ${v === undefined ? 'amount cleared' : money(v)}`);
      render();
    });
    const sub = [paid ? 'Paid' : (amount > 0 ? 'Not paid yet' : 'No bill yet'), ch.length ? `${ch.length} charge${ch.length === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ');
    const row = el('div', { className: `bill-item hh-row status-${paid ? 'paid' : 'upcoming'}${!paid && !(amount > 0) ? ' is-empty' : ''}` }, [
      paidBox(bill, viewMonth),
      el('div', { className: 'bill-main' }, [
        el('div', { className: 'bill-name', textContent: bill.name }),
        el('div', { className: 'sub', textContent: sub }),
        el('button', { type: 'button', className: 'linkish hh-charges-btn', textContent: open ? 'Hide charges' : (ch.length ? 'Charges' : 'Add charges'), onclick: () => { if (open) openCharges.delete(key); else openCharges.add(key); render(); } }),
      ]),
      el('div', { className: 'bill-side' }, [ch.length ? el('div', { className: 'amt', textContent: money(amount) }) : input]),
      billMenu(bill),
    ]);
    if (!open) return row;
    return el('div', { className: 'hh-group' }, [row, chargesPanel(bill, ch)]);
  }

  // A list of charges (e.g. a credit card's purchases); the bill is their total.
  function chargesPanel(bill, ch) {
    const date = el('input', { type: 'date', required: true, value: `${viewMonth}-01` });
    const name = el('input', { maxLength: 80, required: true, placeholder: 'e.g. Gaisano' });
    const amount = el('input', { type: 'number', min: '0.01', step: '0.01', inputMode: 'decimal', required: true, placeholder: 'Amount' });
    const form = el('form', { className: 'inline-form hh-charge-form', autocomplete: 'off' }, [
      el('label', {}, [document.createTextNode('Date'), date]),
      el('label', {}, [document.createTextNode('What'), name]),
      el('label', {}, [document.createTextNode('Amount'), amount]),
      el('button', { type: 'submit', className: 'primary', textContent: 'Add charge' }),
    ]);
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const a = round(Number(amount.value));
      if (!(a > 0) || !name.value.trim()) return;
      state.charges.push({ id: newId(), billId: bill.id, month: viewMonth, date: date.value, name: name.value.trim().slice(0, 80), amount: a });
      save(`Added ${money(a)} to ${bill.name}`);
      render();
    });
    const rows = ch.sort((a, b) => a.date.localeCompare(b.date)).map((c) => el('li', {}, [
      el('span', { className: 'hh-charge-date', textContent: new Date(c.date + 'T00:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) }),
      el('span', { className: 'hh-charge-name', textContent: c.name }),
      el('span', { className: 'amt', textContent: money(c.amount) }),
      el('button', { type: 'button', className: 'icon-btn danger', textContent: '✕', title: `Remove ${c.name}`, onclick: () => {
        if (!confirm(`Remove ${c.name} (${money(c.amount)})?`)) return;
        state.charges = state.charges.filter((x) => x.id !== c.id);
        save(`Removed ${c.name}`);
        render();
      } }),
    ]));
    return el('div', { className: 'hh-charges' }, [
      rows.length ? el('ul', { className: 'hh-charge-list' }, rows) : el('p', { className: 'hint', textContent: `No charges in ${monthLabel(viewMonth)} yet.` }),
      form,
    ]);
  }

  // Rows are bills, columns are 12 months; each box marks that month paid.
  function yearTable() {
    const first = state.bills.reduce((m, b) => (b.startMonth < m ? b.startMonth : m), viewMonth);
    const start = first < addMonths(viewMonth, -11) ? addMonths(viewMonth, -5) : first;
    const months = Array.from({ length: 12 }, (_, k) => addMonths(start, k));
    const head = el('tr', {}, [el('th', { textContent: '' }), ...months.map((m) => el('th', { className: m === viewMonth ? 'is-now' : '', textContent: shortMonth(m) }))]);
    const group = (title, bills) => bills.length ? [
      el('tr', { className: 'year-group' }, [el('th', { colSpan: months.length + 1, textContent: title })]),
      ...bills.map((b) => el('tr', {}, [
        el('th', { scope: 'row', textContent: b.name }),
        ...months.map((m) => el('td', { className: m === viewMonth ? 'is-now' : '' }, [isDue(b, m) ? paidBox(b, m) : ''])),
      ])),
    ] : [];
    const outstanding = el('tr', { className: 'year-total' }, [
      el('th', { scope: 'row', textContent: 'Outstanding' }),
      ...months.map((m) => {
        const left = state.bills.filter((b) => isDue(b, m) && !entry(b, m).paid).reduce((t, b) => t + amountFor(b, m).amount, 0);
        return el('td', { className: m === viewMonth ? 'is-now' : '', textContent: left > 0 ? money(left) : '—' });
      }),
    ]);
    return el('table', { className: 'year-table' }, [el('thead', {}, [head]), el('tbody', {}, [
      ...group('Fixed', state.bills.filter((b) => b.kind === 'fixed')),
      ...group('Variable', state.bills.filter((b) => b.kind === 'variable')),
      outstanding,
    ])]);
  }

  function render() {
    $('monthLabel').textContent = monthLabel(viewMonth);
    const listed = state.bills.filter((b) => isDue(b, viewMonth));
    // A variable bill with nothing entered and not ticked has no bill this month.
    const due = listed.filter((b) => b.kind === 'fixed' || entry(b, viewMonth).paid || amountFor(b, viewMonth).amount > 0);
    const fixed = due.filter((b) => b.kind === 'fixed');
    const variable = due.filter((b) => b.kind === 'variable');
    const sum = (list) => round(list.reduce((t, b) => t + amountFor(b, viewMonth).amount, 0));
    const paid = due.filter((b) => entry(b, viewMonth).paid);
    const unpaid = due.filter((b) => !entry(b, viewMonth).paid);

    $('sTotalLabel').textContent = viewMonth === thisMonth() ? 'Bills this month' : `Bills in ${monthLabel(viewMonth, true).split(' ')[0]}`;
    $('sTotal').textContent = money(sum(due));
    $('sTotalSub').textContent = `${money(sum(fixed))} fixed · ${money(sum(variable))} variable`;
    $('sPaid').textContent = money(sum(paid));
    $('sPaidSub').textContent = `${paid.length} of ${due.length} bills`;
    $('sLeft').textContent = money(sum(unpaid));
    $('sLeft').classList.toggle('danger', unpaid.length > 0 && viewMonth < thisMonth());
    $('sLeftSub').textContent = unpaid.length ? `${unpaid.length} to pay` : 'All paid';
    // Everything not paid from the first month up to the one shown.
    // Bills with no amount yet (nothing entered, no usual amount) don't count.
    let all = 0;
    const owed = new Map(); // bill name -> months unpaid
    const firstMonth = state.bills.reduce((m, b) => (b.startMonth < m ? b.startMonth : m), viewMonth);
    for (let m = firstMonth; m <= viewMonth; m = addMonths(m, 1)) {
      for (const b of state.bills) {
        if (!isDue(b, m) || entry(b, m).paid) continue;
        const amount = amountFor(b, m).amount;
        if (!(amount > 0)) continue;
        all += amount;
        if (!owed.has(b.name)) owed.set(b.name, []);
        owed.get(b.name).push(shortMonth(m));
      }
    }
    $('sAll').textContent = money(round(all));
    $('sAll').classList.toggle('danger', all > 0);
    $('sAllSub').textContent = owed.size
      ? [...owed].map(([name, months]) => `${name}: ${months.join(', ')}`).join(' · ')
      : 'Nothing outstanding';

    $('fixedTotal').textContent = fixed.length ? `(${fixed.length}) · ${money(sum(fixed))}` : '';
    $('fixedList').replaceChildren(...fixed.map(fixedRow));
    $('fixedEmpty').hidden = fixed.length > 0;
    // Every variable bill is listed so its amount can be typed in, even at ₱0.
    const allVariable = listed.filter((b) => b.kind === 'variable');
    $('variableTotal').textContent = allVariable.length ? `(${allVariable.length}) · ${money(sum(variable))}` : '';
    $('variableList').replaceChildren(...allVariable.map(variableRow));
    $('variableEmpty').hidden = allVariable.length > 0;
    $('yearWrap').replaceChildren(yearTable());
  }

  // ---- Adding and editing bills ----------------------------------------

  let formKind = 'fixed';
  function setKind(kind) {
    formKind = kind;
    for (const b of document.querySelectorAll('#kindToggle button')) b.classList.toggle('active', b.dataset.kind === kind);
    // Variable bills start each month at ₱0: the amount is typed in per month.
    $('billAmount').closest('label').hidden = kind !== 'fixed';
    $('billAmount').required = kind === 'fixed';
    $('billName').placeholder = kind === 'fixed' ? 'e.g. House' : 'e.g. Water';
  }
  for (const b of document.querySelectorAll('#kindToggle button')) b.addEventListener('click', () => setKind(b.dataset.kind));

  function resetForm() {
    $('addForm').reset();
    editingId = null;
    $('billStart').value = viewMonth;
    $('addTitle').textContent = 'Add a bill';
    $('addSubmit').textContent = 'Add bill';
    $('addCancel').hidden = true;
    setKind(formKind);
  }

  function startEdit(bill) {
    editingId = bill.id;
    setKind(bill.kind);
    $('billName').value = bill.name;
    $('billAmount').value = bill.amount ?? '';
    $('billStart').value = bill.startMonth;
    $('addTitle').textContent = `Edit ${bill.name}`;
    $('addSubmit').textContent = 'Save changes';
    $('addCancel').hidden = false;
    $('addWrap').open = true;
    $('addWrap').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function removeBill(bill) {
    if (!confirm(`Delete ${bill.name} and all its months and charges?`)) return;
    state.bills = state.bills.filter((b) => b.id !== bill.id);
    for (const k of Object.keys(state.months)) if (k.startsWith(`${bill.id}:`)) delete state.months[k];
    state.charges = state.charges.filter((c) => c.billId !== bill.id);
    save(`${bill.name} deleted`);
    render();
  }

  $('addForm').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const name = $('billName').value.trim().slice(0, 60);
    const amount = formKind !== 'fixed' || $('billAmount').value === '' ? null : round(Number($('billAmount').value));
    if (!name) return;
    if (formKind === 'fixed' && !(amount > 0)) { alert('Enter the amount per month.'); return; }
    if (!/^\d{4}-\d{2}$/.test($('billStart').value)) { alert('Pick the first month.'); return; }
    const data = { name, kind: formKind, amount, startMonth: $('billStart').value };
    if (editingId) {
      const b = state.bills.find((x) => x.id === editingId);
      if (b) Object.assign(b, data);
    } else {
      state.bills.push({ id: newId(), ...data });
    }
    const msg = editingId ? `${name} updated` : `${name} added`;
    resetForm();
    $('addWrap').open = false;
    save(msg);
    render();
  });
  $('addCancel').addEventListener('click', () => { resetForm(); $('addWrap').open = false; });

  $('prevMonth').addEventListener('click', () => { viewMonth = addMonths(viewMonth, -1); render(); });
  $('nextMonth').addEventListener('click', () => { viewMonth = addMonths(viewMonth, 1); render(); });
  window.addEventListener('balance:amounts', () => render());
  window.addEventListener('storage', (ev) => {
    if (ev.key === KEY) { state = load(); render(); }
    if (ev.key === EXPENSES_KEY) render();
  });

  resetForm();
  render();
})();
