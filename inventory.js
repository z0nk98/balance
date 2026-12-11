(() => {
  'use strict';

  // Inventory for the small business: each item with a photo, what a piece
  // cost, what it sells for, and the profit. Selling a piece records a sale
  // at that moment's price, so later price changes don't rewrite past profit.
  // Saved on this device; lib/shopsync.js shares it (e.g. with your sister).
  // Photos are shrunk on the device first so they stay small enough to sync.
  //
  // state = {
  //   items: [{ id, name, photo (data URL) | null, qty (pieces bought), cost, price, createdAt }],
  //   sales: [{ id, itemId, qty, cost, price, at }],
  // }
  const KEY = 'inventory:v1';
  const EXPENSES_KEY = 'expense-tracker:v1';
  const PHOTO_MAX = 480; // longest side in pixels
  const PHOTO_QUALITY = 0.72;
  const $ = (id) => document.getElementById(id);
  const round = (n) => Math.round(n * 100) / 100;
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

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

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) return { v: 1, items: [], sales: [], ...JSON.parse(raw) };
    } catch { /* fall through */ }
    return { v: 1, items: [], sales: [] };
  }
  let state = load();
  let undo = null; // { label, restore: previous state text }

  function save(message, canUndo = false, before = null) {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
      window.ShopSync?.changed();
    } catch {
      alert('Couldn’t save on this device: storage is full. Try a smaller photo or remove items you no longer sell.');
      state = load();
      render();
      return false;
    }
    undo = canUndo && before ? before : null;
    if (message) toast(message, Boolean(undo));
    return true;
  }

  let toastTimer = null;
  function toast(text, withUndo) {
    let bar = $('invStatus');
    if (!bar) { bar = el('p', { id: 'invStatus', className: 'save-status saved' }); bar.setAttribute('role', 'status'); document.body.append(bar); }
    clearTimeout(toastTimer);
    bar.className = 'save-status saved';
    bar.replaceChildren(text);
    if (withUndo) {
      bar.append(' ', el('button', { type: 'button', className: 'linkish', textContent: 'Undo', onclick: () => {
        if (!undo) return;
        state = JSON.parse(undo);
        undo = null;
        save('Undone');
        render();
      } }));
    }
    toastTimer = setTimeout(() => bar.classList.add('is-faded'), withUndo ? 6000 : 2500);
  }

  // ---- Numbers ------------------------------------------------------------

  const salesOf = (item) => state.sales.filter((s) => s.itemId === item.id);
  const soldOf = (item) => salesOf(item).reduce((t, s) => t + s.qty, 0);
  const leftOf = (item) => Math.max(0, (Number(item.qty) || 0) - soldOf(item));
  const profitOf = (item) => round((Number(item.price) || 0) - (Number(item.cost) || 0));
  // Margin: how much of the selling price is profit.
  const marginOf = (item) => (item.price > 0 ? (profitOf(item) / item.price) * 100 : 0);
  const pct = (n) => `${Math.round(n)}%`;

  // ---- Photos -------------------------------------------------------------

  // Shrinks a picked photo to a small JPEG data URL.
  function shrinkPhoto(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, PHOTO_MAX / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.max(1, Math.round(img.naturalWidth * scale));
        const h = Math.max(1, Math.round(img.naturalHeight * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL('image/jpeg', PHOTO_QUALITY));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That photo couldn’t be opened. Try a JPEG or PNG.')); };
      img.src = url;
    });
  }

  // ---- The form -----------------------------------------------------------

  let editingId = null;
  let formPhoto = null;

  function showPhoto() {
    $('photoPreview').hidden = !formPhoto;
    if (formPhoto) $('photoPreview').src = formPhoto; else $('photoPreview').removeAttribute('src');
    $('photoHint').textContent = formPhoto ? 'Change photo' : 'Add photo';
    $('photoPick').classList.toggle('has-photo', Boolean(formPhoto));
    $('photoRemove').hidden = !formPhoto;
  }

  $('photoInput').addEventListener('change', async () => {
    const file = $('photoInput').files[0];
    $('photoInput').value = '';
    if (!file) return;
    $('photoHint').textContent = 'Loading…';
    try {
      formPhoto = await shrinkPhoto(file);
    } catch (err) {
      alert(err.message);
    }
    showPhoto();
  });
  $('photoRemove').addEventListener('click', () => { formPhoto = null; showPhoto(); });

  const num = (id) => ($(id).value === '' ? null : Number($(id).value));

  // Total paid fills in the cost per piece, and the other way round: the one
  // you typed last is kept and the other is worked out.
  let typed = 'cost';
  function fillCosts() {
    const qty = num('itemQty');
    if (typed === 'total') {
      const total = num('itemTotal');
      $('itemCost').value = total != null && qty > 0 ? String(round(total / qty)) : $('itemCost').value;
    } else {
      const cost = num('itemCost');
      $('itemTotal').value = cost != null && qty != null ? String(round(cost * qty)) : '';
    }
    preview();
  }
  $('itemTotal').addEventListener('input', () => { typed = 'total'; fillCosts(); });
  $('itemCost').addEventListener('input', () => { typed = 'cost'; fillCosts(); });
  $('itemQty').addEventListener('input', fillCosts);
  $('itemPrice').addEventListener('input', preview);

  function preview() {
    const cost = num('itemCost');
    const price = num('itemPrice');
    const qty = num('itemQty');
    const out = $('itemPreview');
    if (cost == null || price == null) { out.textContent = 'Enter the cost and the selling price to see the profit.'; out.className = 'inv-preview wide'; return; }
    const profit = round(price - cost);
    const margin = price > 0 ? (profit / price) * 100 : 0;
    out.className = `inv-preview wide ${profit >= 0 ? 'is-good' : 'is-bad'}`;
    out.textContent = profit >= 0
      ? `Profit ${money(profit)} per piece (${pct(margin)} of the price)${qty > 0 ? ` · ${money(round(profit * qty))} if all ${qty} sell` : ''}`
      : `Loss of ${money(-profit)} per piece: the price is below what it cost.`;
  }

  function resetForm() {
    $('itemForm').reset();
    editingId = null;
    typed = 'cost';
    formPhoto = null;
    showPhoto();
    $('addTitle').textContent = 'Add an item';
    $('itemSubmit').textContent = 'Add item';
    $('itemCancel').hidden = true;
    preview();
  }

  function startEdit(item) {
    resetForm();
    editingId = item.id;
    formPhoto = item.photo || null;
    showPhoto();
    $('itemName').value = item.name;
    $('itemQty').value = item.qty;
    $('itemCost').value = item.cost;
    $('itemTotal').value = String(round(item.cost * item.qty));
    $('itemPrice').value = item.price;
    $('addTitle').textContent = `Edit ${item.name}`;
    $('itemSubmit').textContent = 'Save changes';
    $('itemCancel').hidden = false;
    $('addWrap').open = true;
    preview();
    $('addWrap').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  $('itemForm').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const name = $('itemName').value.trim().slice(0, 80);
    const qty = Math.round(num('itemQty'));
    const cost = round(num('itemCost'));
    const price = round(num('itemPrice'));
    if (!name) return;
    if (!(qty >= 0) || !(cost >= 0) || !(price >= 0)) { alert('Enter the pieces, cost and price.'); return; }
    const before = JSON.stringify(state);
    const data = { name, qty, cost, price, photo: formPhoto };
    if (editingId) {
      const item = state.items.find((i) => i.id === editingId);
      if (item) {
        if (qty < soldOf(item)) { alert(`You've already sold ${soldOf(item)} of these. Pieces bought can't be fewer than that.`); return; }
        Object.assign(item, data);
      }
    } else {
      state.items.unshift({ id: newId(), ...data, createdAt: new Date().toISOString() });
    }
    const msg = editingId ? `${name} saved` : `${name} added`;
    if (!save(msg, true, before)) return;
    resetForm();
    $('addWrap').open = false;
    render();
  });
  $('itemCancel').addEventListener('click', () => { resetForm(); $('addWrap').open = false; });

  // ---- Actions --------------------------------------------------------------

  function sell(item, n = 1) {
    if (leftOf(item) < n) { alert(`Only ${leftOf(item)} left. Add more pieces first (⋯ → Add stock).`); return; }
    const before = JSON.stringify(state);
    state.sales.push({ id: newId(), itemId: item.id, qty: n, cost: item.cost, price: item.price, at: new Date().toISOString() });
    save(`Sold ${n} ${item.name} · +${money(round(profitOf(item) * n))} profit`, true, before);
    render();
  }

  function sellMany(item) {
    const left = leftOf(item);
    const v = prompt(`How many ${item.name} did you sell? (${left} left)`, '1');
    if (v == null) return;
    const n = Math.round(Number(v));
    if (!(n > 0)) return;
    sell(item, n);
  }

  function addStock(item) {
    const v = prompt(`How many more ${item.name} did you buy?`, '');
    if (v == null) return;
    const n = Math.round(Number(v));
    if (!(n > 0)) return;
    const c = prompt(`Cost per piece for these? (it was ${item.cost})`, String(item.cost));
    if (c == null) return;
    const cost = Number(c);
    if (!(cost >= 0)) return;
    const before = JSON.stringify(state);
    // Cost per piece becomes the average over the stock left and the new pieces.
    const left = leftOf(item);
    const avg = left + n > 0 ? round((left * item.cost + n * cost) / (left + n)) : cost;
    item.qty += n;
    item.cost = avg;
    save(`Added ${n} ${item.name}${cost !== avg ? ` · cost now ${money(avg)} each (average)` : ''}`, true, before);
    render();
  }

  function removeItem(item) {
    if (!confirm(`Delete ${item.name}? Its sales are removed from Profit earned too.`)) return;
    const before = JSON.stringify(state);
    state.items = state.items.filter((i) => i.id !== item.id);
    state.sales = state.sales.filter((s) => s.itemId !== item.id);
    save(`${item.name} deleted`, true, before);
    render();
  }

  function itemMenu(item) {
    const list = el('div', { className: 'row-menu-list', hidden: true }, [
      el('button', { type: 'button', textContent: 'Sold several…', onclick: () => { list.hidden = true; sellMany(item); } }),
      el('button', { type: 'button', textContent: 'Add stock…', onclick: () => { list.hidden = true; addStock(item); } }),
      el('button', { type: 'button', textContent: 'Edit', onclick: () => { list.hidden = true; startEdit(item); } }),
      el('button', { type: 'button', className: 'danger-text', textContent: 'Delete', onclick: () => { list.hidden = true; removeItem(item); } }),
    ]);
    const btn = el('button', { type: 'button', className: 'icon-btn row-menu-btn', textContent: '⋯', title: `More for ${item.name}` });
    btn.setAttribute('aria-label', `More for ${item.name}`);
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const was = !list.hidden;
      document.querySelectorAll('.row-menu-list').forEach((x) => { x.hidden = true; });
      list.hidden = was;
    });
    return el('span', { className: 'row-menu' }, [btn, list]);
  }
  document.addEventListener('click', (ev) => { if (!ev.target.closest('.row-menu')) document.querySelectorAll('.row-menu-list').forEach((x) => { x.hidden = true; }); });

  // ---- Drawing --------------------------------------------------------------

  function itemCard(item) {
    const left = leftOf(item);
    const sold = soldOf(item);
    const profit = profitOf(item);
    const photo = item.photo
      ? el('img', { className: 'inv-photo', src: item.photo, alt: item.name, loading: 'lazy' })
      : el('div', { className: 'inv-photo inv-photo-empty', textContent: (item.name[0] || '?').toUpperCase() });
    photo.addEventListener('click', () => startEdit(item));
    return el('article', { className: `inv-card${left === 0 ? ' is-out' : ''}`, id: `item-${item.id}` }, [
      el('div', { className: 'inv-photo-wrap' }, [photo, left === 0 ? el('span', { className: 'inv-badge', textContent: 'Sold out' }) : left <= 3 ? el('span', { className: 'inv-badge low', textContent: `${left} left` }) : null]),
      el('div', { className: 'inv-body' }, [
        el('div', { className: 'inv-head' }, [el('h3', { textContent: item.name }), itemMenu(item)]),
        el('dl', { className: 'inv-nums' }, [
          el('dt', { textContent: 'Cost' }), el('dd', { textContent: money(item.cost) }),
          el('dt', { textContent: 'Price' }), el('dd', { textContent: money(item.price) }),
          el('dt', { textContent: 'Profit' }), el('dd', { className: profit >= 0 ? 'inv-good' : 'inv-bad', textContent: `${profit >= 0 ? '+' : '−'}${money(Math.abs(profit))} · ${pct(marginOf(item))}` }),
        ]),
        el('p', { className: 'inv-stock', textContent: `${left} of ${item.qty} left${sold ? ` · ${sold} sold` : ''}` }),
        el('button', { type: 'button', className: 'primary inv-sell', textContent: left ? 'Sold 1' : 'Sold out', disabled: !left, onclick: () => sell(item, 1) }),
      ]),
    ]);
  }

  function renderStats() {
    const stock = state.items.reduce((t, i) => t + leftOf(i), 0);
    const cost = state.items.reduce((t, i) => t + leftOf(i) * i.cost, 0);
    const sales = state.items.reduce((t, i) => t + leftOf(i) * i.price, 0);
    const potential = state.items.reduce((t, i) => t + leftOf(i) * profitOf(i), 0);
    const earned = state.sales.reduce((t, s) => t + s.qty * (s.price - s.cost), 0);
    const revenue = state.sales.reduce((t, s) => t + s.qty * s.price, 0);
    const soldCount = state.sales.reduce((t, s) => t + s.qty, 0);
    $('sStock').textContent = `${stock} pcs`;
    $('sStockSub').textContent = `${state.items.length} item${state.items.length === 1 ? '' : 's'}`;
    $('sCost').textContent = money(round(cost));
    $('sPotential').textContent = money(round(potential));
    $('sPotentialSub').textContent = `from ${money(round(sales))} in sales`;
    $('sEarned').textContent = money(round(earned));
    $('sEarnedSub').textContent = soldCount ? `${soldCount} sold for ${money(round(revenue))}` : 'Tap Sold 1 when you sell a piece';
  }

  function renderSales() {
    const recent = [...state.sales].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 10);
    $('salesCard').hidden = !recent.length;
    $('salesList').replaceChildren(...recent.map((s) => {
      const item = state.items.find((i) => i.id === s.itemId);
      const when = new Date(s.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
      return el('div', { className: 'inv-sale' }, [
        el('span', { className: 'inv-sale-name', textContent: `${s.qty} × ${item ? item.name : 'Deleted item'}` }),
        el('span', { className: 'muted', textContent: when }),
        el('span', { className: 'inv-good', textContent: `+${money(round(s.qty * (s.price - s.cost)))}` }),
        el('button', { type: 'button', className: 'icon-btn', textContent: '✕', title: 'Remove this sale', onclick: () => {
          const before = JSON.stringify(state);
          state.sales = state.sales.filter((x) => x.id !== s.id);
          save('Sale removed', true, before);
          render();
        } }),
      ]);
    }));
  }

  function render() {
    renderStats();
    const q = $('search').value.trim().toLowerCase();
    let list = state.items.filter((i) => !q || i.name.toLowerCase().includes(q));
    const sort = $('sort').value;
    if (sort === 'name') list = [...list].sort((a, b) => a.name.localeCompare(b.name));
    else if (sort === 'profit') list = [...list].sort((a, b) => profitOf(b) - profitOf(a));
    else if (sort === 'stock') list = [...list].sort((a, b) => leftOf(a) - leftOf(b));
    else list = [...list].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    $('itemCount').textContent = state.items.length ? `(${state.items.length})` : '';
    $('itemGrid').replaceChildren(...list.map(itemCard));
    $('emptyMsg').hidden = state.items.length > 0;
    if (state.items.length && !list.length) $('itemGrid').append(el('p', { className: 'empty', textContent: `Nothing matches “${q}”.` }));
    renderSales();
  }

  $('search').addEventListener('input', render);
  $('sort').addEventListener('change', render);
  window.addEventListener('balance:amounts', () => { render(); preview(); });
  window.addEventListener('storage', (ev) => {
    if (ev.key === KEY) {
      state = load();
      // Items arrived from the shared shop: close the add form if untouched.
      if (state.items.length && !editingId && !$('itemName').value && autoOpened) { $('addWrap').open = false; autoOpened = false; }
      render();
    }
    if (ev.key === EXPENSES_KEY) render();
  });

  resetForm();
  render();
  // An empty shop opens the add form, unless the items are still on their way
  // from a shared shop (her phone, or a shared one on a new device).
  let autoOpened = false;
  try { autoOpened = !state.items.length && !localStorage.getItem('balance:shop-key'); } catch { /* no storage */ }
  if (autoOpened) $('addWrap').open = true;
})();
