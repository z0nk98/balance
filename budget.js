(() => {
  'use strict';

  // The 2027 budget goal: split the basic salary into needs, wants and savings
  // (50 / 20 / 30 to start), log what went to each one every month, and see
  // how far along the year's goal each one is.
  // Saved on this device and synced like the other pages (lib/sync.js).
  //
  // state = {
  //   needs, wants, savings:  percentages of the salary,
  //   paychecks: [{ id, from: 'YYYY-MM-1' | 'YYYY-MM-2', amount }]
  //              what you receive per paycheck, from a pay period on (a raise
  //              or a change starts a new one). You're paid twice a month:
  //              period 1 is the 1st–15th, period 2 the 16th–end of month,
  //   salaries:  (older, a monthly salary; turned into paychecks on load)
  //   months:   { 'YYYY-MM': { needs?, wants?, savings? } }   (what you logged),
  // }
  const KEY = 'budget-2027:v1';
  const EXPENSES_KEY = 'expense-tracker:v1';
  const YEAR = 2027;
  const MONTHS = Array.from({ length: 12 }, (_, i) => `${YEAR}-${String(i + 1).padStart(2, '0')}`);
  const GOALS = [
    { key: 'needs', name: 'Needs', kind: 'limit', what: 'bills, food, rent, transport' },
    { key: 'wants', name: 'Wants', kind: 'limit', what: 'eating out, shopping, fun' },
    { key: 'savings', name: 'Savings', kind: 'target', what: 'savings, emergency fund, investments' },
  ];
  const $ = (id) => document.getElementById(id);
  const round = (n) => Math.round(n * 100) / 100;
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const pct = (n) => `${Math.round(n)}%`;

  function money(n) {
    let currency = 'PHP';
    try { currency = (JSON.parse(localStorage.getItem(EXPENSES_KEY) || '{}').currency) || 'PHP'; } catch { /* default */ }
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
  const shortMonth = (key) => monthLabel(key, true).split(' ')[0];

  function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    Object.assign(node, props);
    for (const c of children) if (c) node.append(c);
    return node;
  }

  // ---- Storage ----------------------------------------------------------

  // The starting salary has a fixed id so two devices starting fresh don't
  // each add one when they first sync.
  const starter = () => ({ v: 1, needs: 50, wants: 20, savings: 30, paychecks: [{ id: 'start', from: `${YEAR}-01-1`, amount: 13500 }], months: {} });

  // The 24 pay periods of 2027: 'YYYY-MM-1' (1st–15th), 'YYYY-MM-2' (16th–end).
  const PERIODS = MONTHS.flatMap((m) => [`${m}-1`, `${m}-2`]);
  function periodLabel(p, withYear = true) {
    const [y, m, half] = p.split('-').map(Number);
    const last = new Date(y, m, 0).getDate();
    const mon = new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'short' });
    return `${mon} ${half === 1 ? '1–15' : `16–${last}`}${withYear ? `, ${y}` : ''}`;
  }

  // A monthly salary from before is turned into the same pay per paycheck.
  function withPaychecks(s) {
    if (Array.isArray(s.paychecks) && s.paychecks.length) return s;
    const old = Array.isArray(s.salaries) ? s.salaries : [];
    s.paychecks = old.length
      ? old.map((x) => ({ id: x.id, from: `${x.from}-1`, amount: round(x.amount / 2) }))
      : starter().paychecks;
    try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* not saved */ }
    return s;
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) return withPaychecks({ v: 1, needs: 50, wants: 20, savings: 30, months: {}, ...JSON.parse(raw) });
    } catch { /* fall through */ }
    const s = starter();
    try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* not saved */ }
    return s;
  }

  let state = load();
  $('salaryFrom').replaceChildren(...PERIODS.map((p) => el('option', { value: p, textContent: periodLabel(p) })));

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
    let bar = $('bgStatus');
    if (!bar) { bar = el('p', { id: 'bgStatus', className: 'save-status saved' }); bar.setAttribute('role', 'status'); document.body.append(bar); }
    clearTimeout(toastTimer);
    bar.className = 'save-status saved';
    bar.textContent = text;
    toastTimer = setTimeout(() => bar.classList.add('is-faded'), 2500);
  }

  // ---- Numbers ------------------------------------------------------------

  // The pay for a pay period: the latest paycheck amount that started by then.
  function paycheckFor(period) {
    const list = [...state.paychecks].sort((a, b) => a.from.localeCompare(b.from));
    let s = list[0] ? list[0].amount : 0;
    for (const x of list) if (x.from <= period) s = x.amount;
    return s;
  }
  // A month's salary: its two paychecks.
  const salaryFor = (month) => round(paycheckFor(`${month}-1`) + paycheckFor(`${month}-2`));
  const goalFor = (key, month) => round(salaryFor(month) * (Number(state[key]) || 0) / 100);
  const logged = (key, month) => Number((state.months[month] || {})[key]) || 0;

  // How much of 2027 has gone by, 0..1 (counting days).
  function yearDone(now = new Date()) {
    const start = new Date(YEAR, 0, 1);
    const end = new Date(YEAR + 1, 0, 1);
    return Math.min(1, Math.max(0, (now - start) / (end - start)));
  }
  // Months of 2027 that have ended. You log a month as it goes, so being on
  // track is judged against the months that are over.
  function monthsOver(now = new Date()) {
    if (now.getFullYear() < YEAR) return [];
    if (now.getFullYear() > YEAR) return MONTHS;
    return MONTHS.slice(0, now.getMonth());
  }
  const goalByNow = (key) => round(monthsOver().reduce((t, m) => t + goalFor(key, m), 0));
  // What was logged in those months (the current month isn't judged yet).
  const loggedByNow = (key) => round(monthsOver().reduce((t, m) => t + logged(key, m), 0));

  function currentMonth() {
    const d = new Date();
    if (d.getFullYear() < YEAR) return MONTHS[0];
    if (d.getFullYear() > YEAR) return MONTHS[11];
    return MONTHS[d.getMonth()];
  }
  let viewMonth = currentMonth();

  // ---- Drawing ----------------------------------------------------------

  function bar(fraction, className = '', marker = null) {
    const fill = el('div', { className: `progress-fill ${className}`.trim() });
    fill.style.width = `${Math.min(100, Math.max(0, fraction * 100))}%`;
    const track = el('div', { className: 'progress bg-bar' }, [fill]);
    if (marker != null) {
      const tick = el('span', { className: 'bg-marker', title: 'Where you should be by now' });
      tick.style.left = `${Math.min(100, Math.max(0, marker * 100))}%`;
      track.append(tick);
    }
    track.setAttribute('aria-hidden', 'true');
    return track;
  }

  function renderHero() {
    const done = yearDone();
    const now = new Date();
    $('yearPct').textContent = pct(done * 100);
    if (now.getFullYear() < YEAR) {
      const days = Math.ceil((new Date(YEAR, 0, 1) - now) / 86400000);
      $('yearSub').textContent = `2027 starts in ${days} day${days === 1 ? '' : 's'}`;
    } else if (now.getFullYear() > YEAR) {
      $('yearSub').textContent = '2027 is over';
    } else {
      const left = 12 - now.getMonth() - 1;
      $('yearSub').textContent = `of the year gone · ${left} full month${left === 1 ? '' : 's'} left`;
    }
    $('yearBar').style.width = `${done * 100}%`;
    const p1 = paycheckFor(`${viewMonth}-1`);
    const p2 = paycheckFor(`${viewMonth}-2`);
    $('salaryNow').textContent = money(p1);
    $('salarySub').textContent = p1 === p2
      ? `per paycheck, twice a month · ${money(salaryFor(viewMonth))} in ${shortMonth(viewMonth)}`
      : `${periodLabel(`${viewMonth}-1`, false)}, then ${money(p2)} ${periodLabel(`${viewMonth}-2`, false)} · ${money(salaryFor(viewMonth))} in ${shortMonth(viewMonth)}`;
  }

  function goalCard(g) {
    const yearGoal = round(MONTHS.reduce((t, m) => t + goalFor(g.key, m), 0));
    const so = round(MONTHS.reduce((t, m) => t + logged(g.key, m), 0));
    const byNow = goalByNow(g.key);
    const over = monthsOver();
    const upTo = over.length ? `by the end of ${shortMonth(over[over.length - 1])}` : '';
    const soByNow = loggedByNow(g.key);
    const frac = yearGoal ? so / yearGoal : 0;
    const marker = yearGoal ? byNow / yearGoal : 0;
    let status;
    let tone;
    if (g.kind === 'target') {
      const diff = round(soByNow - byNow);
      if (so >= yearGoal && yearGoal > 0) { status = 'Goal reached'; tone = 'good'; }
      else if (byNow === 0) { status = `${money(yearGoal - so)} to go`; tone = ''; }
      else if (Math.abs(diff) <= byNow * 0.02) { status = `On track ${upTo} · ${money(yearGoal - so)} to go`; tone = 'good'; }
      else if (diff > 0) { status = `Ahead by ${money(diff)} ${upTo}`; tone = 'good'; }
      else { status = `Behind by ${money(-diff)} ${upTo}`; tone = 'bad'; }
    } else {
      const diff = round(byNow - soByNow);
      if (so > yearGoal) { status = `Over the year's budget by ${money(so - yearGoal)}`; tone = 'bad'; }
      else if (byNow === 0) { status = `${money(yearGoal - so)} left for the year`; tone = ''; }
      else if (diff < 1 && diff >= 0) { status = `Right on budget ${upTo} · ${money(yearGoal - so)} left`; tone = 'good'; }
      else if (diff >= 0) { status = `Under by ${money(diff)} ${upTo} · ${money(yearGoal - so)} left`; tone = 'good'; }
      else { status = `Over by ${money(-diff)} ${upTo}`; tone = 'bad'; }
    }
    return el('article', { className: `card bg-goal bg-${g.key}` }, [
      el('div', { className: 'bg-goal-head' }, [
        el('h2', { textContent: `${g.name} · ${state[g.key]}%` }),
        el('strong', { className: 'bg-goal-pct', textContent: pct(frac * 100) }),
      ]),
      el('p', { className: 'bg-goal-nums', textContent: `${money(so)} of ${money(yearGoal)}` }),
      bar(frac, g.kind === 'limit' && so > yearGoal ? 'over' : '', over.length ? marker : null),
      el('p', { className: `bg-goal-status ${tone}`.trim(), textContent: status }),
      el('p', { className: 'hint', textContent: `${g.kind === 'target' ? 'Goal' : 'Budget'} ${money(goalFor(g.key, viewMonth))} a month${over.length ? ` · the line is where you should be ${upTo}` : ''}` }),
    ]);
  }

  function monthRow(g) {
    const goal = goalFor(g.key, viewMonth);
    const value = (state.months[viewMonth] || {})[g.key];
    const input = el('input', { type: 'number', min: '0', step: '0.01', inputMode: 'decimal', className: 'hh-amount', value: value == null ? '' : String(value), placeholder: '0.00' });
    input.setAttribute('aria-label', `${g.name} for ${monthLabel(viewMonth)}`);
    input.addEventListener('change', () => {
      const v = input.value === '' ? undefined : round(Number(input.value));
      if (v !== undefined && !(v >= 0)) return;
      const next = { ...(state.months[viewMonth] || {}) };
      if (v === undefined) delete next[g.key]; else next[g.key] = v;
      if (Object.keys(next).length) state.months[viewMonth] = next; else delete state.months[viewMonth];
      save(`${g.name}, ${monthLabel(viewMonth, true)}: ${v === undefined ? 'cleared' : money(v)}`);
      render();
    });
    const have = logged(g.key, viewMonth);
    const frac = goal ? have / goal : 0;
    const over = g.kind === 'limit' && have > goal;
    const note = g.kind === 'target'
      ? (have >= goal && goal > 0 ? `Goal ${money(goal)} · reached` : `Goal ${money(goal)} · ${money(goal - have)} to go`)
      : (over ? `Budget ${money(goal)} · over by ${money(have - goal)}` : `Budget ${money(goal)} · ${money(goal - have)} left`);
    return el('div', { className: `bg-month-row bg-${g.key}` }, [
      el('div', { className: 'bg-month-main' }, [
        el('div', { className: 'bill-name', textContent: `${g.name} · ${pct(frac * 100)}` }),
        el('div', { className: `sub${over ? ' over' : ''}`, textContent: note }),
        bar(frac, over ? 'over' : ''),
      ]),
      input,
    ]);
  }

  function yearTable() {
    const now = currentMonth();
    const head = el('tr', {}, [el('th', { scope: 'col', textContent: 'Month' }), el('th', { scope: 'col', textContent: 'Salary' }), ...GOALS.map((g) => el('th', { scope: 'col', textContent: g.name }))]);
    const rows = MONTHS.map((m) => {
      const cells = GOALS.map((g) => {
        const have = logged(g.key, m);
        const goal = goalFor(g.key, m);
        const tone = !have ? '' : g.kind === 'target' ? (have >= goal ? 'good' : '') : (have > goal ? 'bad' : 'good');
        return el('td', { className: tone }, [
          el('div', { textContent: have ? money(have) : '—' }),
          el('div', { className: 'bg-cell-goal', textContent: money(goal) }),
        ]);
      });
      const label = el('button', { type: 'button', className: 'linkish', textContent: shortMonth(m), onclick: () => { viewMonth = m; render(); $('monthCard').scrollIntoView({ behavior: 'smooth', block: 'start' }); } });
      return el('tr', { className: `${m === viewMonth ? 'is-now' : ''}${m === now ? ' is-current' : ''}`.trim() }, [el('th', { scope: 'row' }, [label]), el('td', { textContent: money(salaryFor(m)) }), ...cells]);
    });
    const totals = el('tr', { className: 'bg-total' }, [
      el('th', { scope: 'row', textContent: '2027' }),
      el('td', { textContent: money(MONTHS.reduce((t, m) => t + salaryFor(m), 0)) }),
      ...GOALS.map((g) => el('td', {}, [
        el('div', { textContent: money(MONTHS.reduce((t, m) => t + logged(g.key, m), 0)) }),
        el('div', { className: 'bg-cell-goal', textContent: money(MONTHS.reduce((t, m) => t + goalFor(g.key, m), 0)) }),
      ])),
    ]);
    return el('table', { className: 'year-table bg-table' }, [el('thead', {}, [head]), el('tbody', {}, [...rows, totals])]);
  }

  function renderSetup() {
    const list = [...state.paychecks].sort((a, b) => a.from.localeCompare(b.from));
    $('salaryList').replaceChildren(...list.map((s) => el('div', { className: 'bg-salary-item' }, [
      el('span', { textContent: `${money(s.amount)} per paycheck from ${periodLabel(s.from)}` }),
      list.length > 1 ? el('button', { type: 'button', className: 'icon-btn', textContent: '✕', title: 'Remove', onclick: () => {
        if (!confirm(`Remove the ${money(s.amount)} paycheck from ${periodLabel(s.from)}?`)) return;
        state.paychecks = state.paychecks.filter((x) => x.id !== s.id);
        save('Salary removed');
        render();
      } }) : null,
    ])));
    if (document.activeElement?.closest('#splitForm') == null) {
      $('pctNeeds').value = state.needs;
      $('pctWants').value = state.wants;
      $('pctSavings').value = state.savings;
    }
    splitHint();
  }

  function splitHint() {
    const total = ['pctNeeds', 'pctWants', 'pctSavings'].reduce((t, id) => t + (Number($(id).value) || 0), 0);
    $('splitHint').textContent = total === 100 ? `Adds up to 100% of each paycheck (${money(paycheckFor(`${viewMonth}-1`))}).` : `Adds up to ${total}%. It needs to be 100%.`;
    $('splitHint').classList.toggle('over', total !== 100);
  }

  // How the salary was used across some months: % spent (needs + wants),
  // % saved, and what's not logged, next to the goal split.
  function summaryOf(months) {
    const salary = round(months.reduce((t, m) => t + salaryFor(m), 0));
    const amt = Object.fromEntries(GOALS.map((g) => [g.key, round(months.reduce((t, m) => t + logged(g.key, m), 0))]));
    const share = (n) => (salary ? (n / salary) * 100 : 0);
    const spent = amt.needs + amt.wants;
    const unlogged = Math.max(0, salary - spent - amt.savings);
    const fill = (key, n) => { const d = el('div', { className: `bg-seg bg-seg-${key}` }); d.style.width = `${Math.min(100, share(n))}%`; return d; };
    const stack = el('div', { className: 'bg-stack' }, [fill('needs', amt.needs), fill('wants', amt.wants), fill('savings', amt.savings)]);
    stack.setAttribute('aria-hidden', 'true');
    const big = (label, n, sub, cls) => el('div', { className: `bg-big ${cls}` }, [
      el('span', { className: 'stat-label', textContent: label }),
      el('strong', { textContent: n > 0 && share(n) < 0.5 ? '<1%' : `${Math.round(share(n))}%` }),
      el('span', { className: 'stat-sub', textContent: sub }),
    ]);
    const goalSpent = (Number(state.needs) || 0) + (Number(state.wants) || 0);
    const over = spent + amt.savings > salary;
    const items = GOALS.map((g) => {
      const p = share(amt[g.key]);
      const goal = Number(state[g.key]) || 0;
      const off = g.kind === 'target' ? p < goal - 0.5 : p > goal + 0.5;
      return el('li', { className: `bg-legend-${g.key}` }, [
        el('span', { className: 'bg-dot' }),
        el('span', { textContent: `${g.name} ${Math.round(p)}%` }),
        el('span', { className: `bg-legend-goal${off && amt[g.key] ? ' off' : ''}`, textContent: `goal ${goal}%` }),
      ]);
    });
    return el('div', { className: 'bg-summary' }, [
      el('div', { className: 'bg-bigs' }, [
        big('Spent', spent, `${money(spent)} · goal ${goalSpent}%`, spent / (salary || 1) * 100 > goalSpent + 0.5 ? 'is-over' : ''),
        big('Saved', amt.savings, `${money(amt.savings)} · goal ${state.savings}%`, amt.savings && share(amt.savings) >= (Number(state.savings) || 0) - 0.5 ? 'is-good' : ''),
        big(over ? 'Over salary' : 'Not logged', over ? spent + amt.savings - salary : unlogged, money(over ? spent + amt.savings - salary : unlogged), over ? 'is-over' : 'is-muted'),
      ]),
      stack,
      el('ul', { className: 'bg-legend' }, items),
    ]);
  }

  // Months the summary covers: January up to the last month that's over, or
  // the last month with something logged if that's later (so a month that's
  // just started doesn't count until you log it).
  function summaryMonths() {
    let last = monthsOver().length - 1;
    MONTHS.forEach((m, i) => { if (state.months[m] && Object.keys(state.months[m]).length && i > last) last = i; });
    return MONTHS.slice(0, last + 1);
  }

  function render() {
    $('monthLabel').textContent = monthLabel(viewMonth);
    $('prevMonth').disabled = viewMonth === MONTHS[0];
    $('nextMonth').disabled = viewMonth === MONTHS[11];
    renderHero();
    const months = summaryMonths();
    $('summaryOf').textContent = months.length ? `of ${money(months.reduce((t, m) => t + salaryFor(m), 0))} salary, ${months.length === 1 ? shortMonth(months[0]) : `${shortMonth(months[0])}–${shortMonth(months[months.length - 1])}`} 2027` : '';
    $('summary').replaceChildren(months.length ? summaryOf(months) : el('p', { className: 'empty', textContent: 'Nothing logged yet. Once January starts, log what went to needs, wants and savings and the summary shows here.' }));
    $('monthSummary').replaceChildren(summaryOf([viewMonth]));
    $('goals').replaceChildren(...GOALS.map(goalCard));
    $('monthTitle').textContent = monthLabel(viewMonth);
    const a = paycheckFor(`${viewMonth}-1`);
    const b = paycheckFor(`${viewMonth}-2`);
    // The new-paycheck form starts at the month you're looking at.
    if (!$('salaryAmount').value && !document.activeElement?.closest('#salaryForm')) $('salaryFrom').value = `${viewMonth}-1`;
    $('monthSalary').textContent = `${money(a)} + ${money(b)} = ${money(salaryFor(viewMonth))}`;
    const per = (n) => GOALS.map((g) => `${g.name.toLowerCase()} ${money(round(n * (Number(state[g.key]) || 0) / 100))}`).join(' · ');
    $('monthPaychecks').textContent = a === b
      ? `Each paycheck (${periodLabel(`${viewMonth}-1`, false)} and ${periodLabel(`${viewMonth}-2`, false)}): ${per(a)}`
      : `${periodLabel(`${viewMonth}-1`, false)}: ${per(a)}. ${periodLabel(`${viewMonth}-2`, false)}: ${per(b)}`;
    $('monthRows').replaceChildren(...GOALS.map(monthRow));
    const left = round(salaryFor(viewMonth) - GOALS.reduce((t, g) => t + logged(g.key, viewMonth), 0));
    $('monthLeft').textContent = left >= 0 ? `Not logged yet this month: ${money(left)}` : `${money(-left)} more than your salary this month`;
    $('monthLeft').classList.toggle('over', left < 0);
    $('yearWrap').replaceChildren(yearTable());
    renderSetup();
  }

  // ---- Forms ------------------------------------------------------------

  $('salaryForm').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const amount = round(Number($('salaryAmount').value));
    const from = $('salaryFrom').value;
    if (!(amount > 0)) { alert('Enter what you receive per paycheck.'); return; }
    if (!PERIODS.includes(from)) { alert('Pick a pay period in 2027.'); return; }
    const same = state.paychecks.find((s) => s.from === from);
    if (same) same.amount = amount;
    else state.paychecks.push({ id: newId(), from, amount });
    $('salaryAmount').value = '';
    save(`Paycheck ${money(amount)} from ${periodLabel(from, false)}`);
    render();
  });

  for (const id of ['pctNeeds', 'pctWants', 'pctSavings']) $(id).addEventListener('input', splitHint);
  $('splitForm').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const [needs, wants, savings] = ['pctNeeds', 'pctWants', 'pctSavings'].map((id) => Math.round(Number($(id).value) || 0));
    if (needs + wants + savings !== 100) { alert(`The split adds up to ${needs + wants + savings}%. Make it 100%.`); return; }
    Object.assign(state, { needs, wants, savings });
    document.activeElement?.blur();
    save(`Split saved: ${needs}/${wants}/${savings}`);
    render();
  });

  $('prevMonth').addEventListener('click', () => { const i = MONTHS.indexOf(viewMonth); if (i > 0) { viewMonth = MONTHS[i - 1]; render(); } });
  $('nextMonth').addEventListener('click', () => { const i = MONTHS.indexOf(viewMonth); if (i < 11) { viewMonth = MONTHS[i + 1]; render(); } });
  window.addEventListener('balance:amounts', () => render());
  window.addEventListener('storage', (ev) => {
    if (ev.key === KEY) { state = load(); render(); }
    if (ev.key === EXPENSES_KEY) render();
  });

  render();
})();
