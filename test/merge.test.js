'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { merge, mergeShop } = require('../lib/merge.js');

const ex = (...expenses) => ({ expenses, budget: null, currency: 'PHP' });
const bills = (list, payments = {}) => ({ v: 1, bills: list, payments });
const data = (e, b) => ({ v: 1, expenses: e, bills: b });
const ids = (d) => d.expenses.expenses.map((x) => x.id);

test('first sync keeps entries from both devices', () => {
  const ipad = data(ex({ id: 'a', amount: 1 }), bills([{ id: 'b1', name: 'Rent' }]));
  const online = data(ex({ id: 'b', amount: 2 }), bills([{ id: 'b2', name: 'Water' }], { 'b2:2026-10': { amount: 300 } }));
  const m = merge(null, ipad, online);
  assert.deepEqual(ids(m), ['a', 'b']);
  assert.deepEqual(m.bills.bills.map((x) => x.id), ['b1', 'b2']);
  assert.deepEqual(m.bills.payments, { 'b2:2026-10': { amount: 300 } });
});

test('a fresh device takes everything online', () => {
  const online = data(ex({ id: 'a', amount: 1 }), bills([{ id: 'b1' }]));
  const m = merge(null, data(null, null), online);
  assert.deepEqual(m, { v: 1, ...online, loans: undefined, household: undefined, budget: undefined, shopKey: undefined });
});

test('tracker loans and payments merge as lists', () => {
  const base = { ...data(null, null), loans: { v: 1, loans: [{ id: 'L1', name: 'Phone' }], payments: [{ id: 'p1', loanId: 'L1', terms: 1 }] } };
  const local = { ...data(null, null), loans: { v: 1, loans: [{ id: 'L1', name: 'Phone' }], payments: [{ id: 'p1', loanId: 'L1', terms: 1 }, { id: 'p2', loanId: 'L1', terms: 3 }] } };
  const remote = { ...data(null, null), loans: { v: 1, loans: [{ id: 'L1', name: 'Phone' }, { id: 'L2', name: 'Car' }], payments: [] } };
  const m = merge(base, local, remote);
  assert.deepEqual(m.loans.loans.map((l) => l.id), ['L1', 'L2']);
  assert.deepEqual(m.loans.payments.map((p) => p.id), ['p2']);
});

test('adds, edits and deletes on either side all survive', () => {
  const base = data(ex({ id: 'a', amount: 1 }, { id: 'b', amount: 2 }, { id: 'c', amount: 3 }), bills([], { k1: { amount: 5 } }));
  const local = data(ex({ id: 'a', amount: 10 }, { id: 'c', amount: 3 }, { id: 'd', amount: 4 }), bills([], { k1: { amount: 5 }, k2: { amount: 7 } }));
  const remote = data(ex({ id: 'a', amount: 1 }, { id: 'b', amount: 2 }, { id: 'e', amount: 6 }), bills([], {}));
  const m = merge(base, local, remote);
  // a edited here; b deleted here; c deleted online; d added here; e added online
  assert.deepEqual(m.expenses.expenses, [{ id: 'a', amount: 10 }, { id: 'd', amount: 4 }, { id: 'e', amount: 6 }]);
  // k1 deleted online (unpaid on another device), k2 paid here
  assert.deepEqual(m.bills.payments, { k2: { amount: 7 } });
});

test('an edit wins over a delete, and settings follow the side that changed', () => {
  const base = data({ ...ex({ id: 'a', amount: 1 }), budget: 100 }, bills([]));
  const local = data({ ...ex(), budget: 100 }, bills([]));
  const remote = data({ ...ex({ id: 'a', amount: 9 }), budget: 500 }, bills([]));
  const m = merge(base, local, remote);
  assert.deepEqual(m.expenses.expenses, [{ id: 'a', amount: 9 }]);
  assert.equal(m.expenses.budget, 500);
});

test('key order does not count as a change', () => {
  const base = data(ex({ id: 'a', amount: 1, note: 'x' }), bills([]));
  const local = data(ex({ note: 'x', amount: 1, id: 'a' }), bills([]));
  const remote = data(ex({ id: 'a', amount: 2, note: 'x' }), bills([]));
  assert.equal(merge(base, local, remote).expenses.expenses[0].amount, 2);
});

test("Vlad's bills merge bills, charges and months from both devices", () => {
  const hh = (bills, months, charges) => ({ v: 1, bills, months, charges });
  const base = { household: hh([{ id: 'h1', name: 'House' }], {}, []) };
  const local = { household: hh([{ id: 'h1', name: 'House' }], { 'h1:2026-12': { paid: true } }, []) };
  const remote = { household: hh([{ id: 'h1', name: 'House' }, { id: 'h2', name: 'Water' }], {}, [{ id: 'c1', billId: 'h2', amount: 5 }]) };
  const m = merge(base, local, remote);
  assert.deepEqual(m.household.bills.map((b) => b.id), ['h1', 'h2']);
  assert.deepEqual(m.household.months, { 'h1:2026-12': { paid: true } });
  assert.deepEqual(m.household.charges.map((c) => c.id), ['c1']);
});

test('2027 budget merges paychecks, months and the split; a starting salary on both devices stays one', () => {
  const start = { id: 'start', from: '2027-01-1', amount: 13500 };
  const local = { budget: { v: 1, needs: 50, wants: 20, savings: 30, paychecks: [start], months: { '2027-01': { savings: 8100 } } } };
  const remote = { budget: { v: 1, needs: 50, wants: 20, savings: 30, paychecks: [start, { id: 'r', from: '2027-07-2', amount: 15000 }], months: { '2027-02': { needs: 13000 } } } };
  const first = merge(null, local, remote);
  assert.deepEqual(first.budget.paychecks.map((s) => s.id), ['start', 'r']);
  assert.deepEqual(Object.keys(first.budget.months).sort(), ['2027-01', '2027-02']);
  const changed = { budget: { ...first.budget, needs: 60, wants: 10 } };
  const later = merge(first, changed, first);
  assert.equal(later.budget.needs, 60);
  assert.equal(later.budget.wants, 10);
});

test('the shop key travels with your synced data', () => {
  assert.equal(merge(null, { shopKey: 'abc' }, null).shopKey, 'abc');
  assert.equal(merge({ shopKey: 'abc' }, { shopKey: 'abc' }, { shopKey: 'new' }).shopKey, 'new');
});

test('inventory merges items and sales from both devices', () => {
  const item = { id: 'i1', name: 'Candle', qty: 10, cost: 45, price: 89 };
  const base = { inventory: { v: 1, items: [item], sales: [] } };
  const local = { inventory: { v: 1, items: [item], sales: [{ id: 's1', itemId: 'i1', qty: 1, cost: 45, price: 89 }] } };
  const remote = { inventory: { v: 1, items: [item, { id: 'i2', name: 'Soap', qty: 5, cost: 20, price: 50 }], sales: [{ id: 's2', itemId: 'i1', qty: 2, cost: 45, price: 89 }] } };
  const m = { inventory: mergeShop(base.inventory, local.inventory, remote.inventory) };
  assert.deepEqual(m.inventory.items.map((i) => i.id), ['i1', 'i2']);
  assert.deepEqual(m.inventory.sales.map((s) => s.id).sort(), ['s1', 's2']);
});
