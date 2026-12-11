// Shares the Shop (inventory.html) with a helper, e.g. your sister who sells.
//
// The shop lives in its own encrypted file, data/shop.json, locked with a
// random shop key, not your passphrase, so sharing it opens nothing else.
//  - You: the shop key is kept with your other synced data (data/money.json),
//    so all your devices have it; your GitHub key saves the file.
//  - Your sister: opens a link you send her. It holds the shop key and a
//    GitHub key for her (in the part of the link after #, which is never sent
//    to any server). Her phone then shows only the Shop.
// Both sides merge changes (three-way, like lib/sync.js), so sales made on her
// phone and edits on yours both survive. The page checks every minute while open.
(() => {
  'use strict';

  const SHOP_KEY = 'inventory:v1';
  const KEY_KEY = 'balance:shop-key'; // JSON string: the shop key (base64)
  const TOKEN_KEY = 'balance:shop-token'; // her GitHub key (her phone only)
  const BASE_KEY = 'balance:shop-base';
  const FILE = 'data/shop.json';
  const COMMIT_MESSAGE = 'Update encrypted shop';
  const POLL_MS = 60 * 1000;

  const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const write = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* full or blocked */ } };
  const readJson = (k) => { try { return JSON.parse(read(k)); } catch { return null; } };

  // ---- Joining from a link ---------------------------------------------------

  const b64url = (s) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64url = (s) => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));

  let joinedNow = false;
  const m = location.hash.match(/^#shop=([A-Za-z0-9_-]+)$/);
  if (m) {
    try {
      const { k, t } = JSON.parse(unb64url(m[1]));
      if (k && t) {
        write(KEY_KEY, JSON.stringify(k));
        write(TOKEN_KEY, t);
        write(BASE_KEY, null);
        joinedNow = true;
      }
    } catch { /* not a valid link: ignore */ }
    history.replaceState(null, '', location.pathname + location.search);
  }

  const ownerToken = () => (window.Account ? Account.token('get') : null);
  const shopKeyB64 = () => readJson(KEY_KEY);
  // Her phone: joined by link, without your GitHub key.
  const isHelper = () => !ownerToken() && Boolean(read(TOKEN_KEY));
  const token = () => ownerToken() || read(TOKEN_KEY);

  if (isHelper()) document.documentElement.classList.add('shop-helper');

  // ---- Sync --------------------------------------------------------------------

  let gh = null;
  let ghToken = null;
  let key = null;
  let keyFor = null;
  let queue = Promise.resolve();
  let timer = null;
  let last = null;

  async function github() {
    const t = token();
    if (!t) throw new Error('No GitHub key on this device');
    if (gh && ghToken === t) return gh;
    const config = await Account.loadConfig();
    const g = Account.GitHub(config.repo, t);
    await g.connect();
    gh = g;
    ghToken = t;
    return gh;
  }
  async function shopKey() {
    const b64 = shopKeyB64();
    if (!b64) return null;
    if (keyFor !== b64) { key = await Core.importSharedKey(b64); keyFor = b64; }
    return key;
  }

  async function readRemote(g, k) {
    const text = await g.readText(FILE);
    if (!text) return null;
    try {
      return await Core.decryptJson(k, JSON.parse(text));
    } catch {
      const err = new Error(isHelper() ? 'This link no longer works. Ask for a new one.' : 'The shop key on this device doesn’t match. Open Overview once so sync brings the newest key.');
      err.badKey = true;
      throw err;
    }
  }

  // ---- Your own devices: the shop key travels in data/money.json ------------
  //
  // Your devices sync the shop on their own (no sharing needed): the first one
  // to sync makes the shop key and saves it into your encrypted money file, so
  // every other device of yours finds it there with your passphrase.
  const MONEY_FILE = 'data/money.json';

  async function openMoney(g) {
    const pass = Account.passphrase('get');
    if (!pass) throw new Error('Sync is paused on this device. Open Overview, enter your passphrase, then come back.');
    const text = await g.readText(MONEY_FILE);
    if (!text) throw new Error('Turn on sync on the Overview page first.');
    return Core.openOwnerFile(JSON.parse(text), pass); // { data, key, salt }
  }

  // Saves the shop and, with it, the shop key in your money file (one commit).
  async function saveWithKey(g, b64, data) {
    const k = await Core.importSharedKey(b64);
    const files = [[FILE, JSON.stringify(await Core.encryptJson(k, data))]];
    const money = await openMoney(g);
    if (money.data.shopKey !== b64) {
      files.push([MONEY_FILE, JSON.stringify(await Core.sealOwnerFile({ ...money.data, shopKey: b64 }, money.key, money.salt))]);
    }
    await g.commit(COMMIT_MESSAGE, files);
    write(KEY_KEY, JSON.stringify(b64));
  }

  // Your device without the shop key: take it from your money file, or make
  // it if the shop has never been synced.
  async function ensureKey(g) {
    if (isHelper()) return;
    const money = await openMoney(g);
    const known = money.data.shopKey;
    if (known && known !== shopKeyB64()) {
      write(KEY_KEY, JSON.stringify(known));
      write(BASE_KEY, null); // a different shop file: merge it all in
      return;
    }
    if (known || shopKeyB64()) return;
    if (await g.readText(FILE)) throw new Error('The shop was shared from another device that hasn’t synced its key yet. Open the Shop page there once.');
    const data = readJson(SHOP_KEY) || { v: 1, items: [], sales: [] };
    await saveWithKey(g, Core.newSharedKey(), data);
    write(BASE_KEY, JSON.stringify(data));
  }

  async function syncOnce() {
    const g = await github();
    if (!isHelper() && !shopKeyB64()) await ensureKey(g);
    let k = await shopKey();
    if (!k) return;
    // Your device with an old key (it was changed on another device): fetch the new one.
    if (!isHelper()) {
      try { await readRemote(g, k); } catch (err) {
        if (!err.badKey) throw err;
        await ensureKey(g);
        k = await shopKey();
      }
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      const before = read(SHOP_KEY);
      const local = readJson(SHOP_KEY);
      const remote = await readRemote(g, k);
      const merged = MoneyMerge.mergeShop(readJson(BASE_KEY), local, remote) || { v: 1, items: [], sales: [] };
      if (read(SHOP_KEY) !== before) continue; // changed while fetching
      if (!MoneyMerge.same(merged, local)) {
        write(SHOP_KEY, JSON.stringify(merged));
        window.dispatchEvent(new StorageEvent('storage', { key: SHOP_KEY }));
      }
      if (!remote || !MoneyMerge.same(merged, remote)) {
        try {
          await g.commit(COMMIT_MESSAGE, [[FILE, JSON.stringify(await Core.encryptJson(k, merged))]]);
        } catch (err) {
          if (err.conflict) continue;
          throw err;
        }
      }
      write(BASE_KEY, JSON.stringify(merged));
      return;
    }
    throw new Error('Too many changes at once. Try again.');
  }

  function syncSoon(delay = 1200) {
    if (!token() || (isHelper() && !shopKeyB64())) { status(); return Promise.resolve(); }
    clearTimeout(timer);
    return new Promise((resolve) => {
      timer = setTimeout(() => {
        status('syncing');
        queue = queue.then(syncOnce).then(() => { last = new Date(); status('synced'); }).catch((err) => status('error', err)).then(resolve);
      }, delay);
    });
  }

  // ---- Status and the share card -------------------------------------------------

  const $ = (id) => document.getElementById(id);
  function el(tag, props = {}, children = []) {
    const node = Object.assign(document.createElement(tag), props);
    for (const c of [].concat(children)) if (c !== null && c !== undefined && c !== '') node.append(c);
    return node;
  }
  const time = (d) => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

  let bar = null;
  function status(kind, err) {
    if (!bar) return;
    const shared = Boolean(token());
    if (!kind) kind = shared ? 'synced' : 'off';
    bar.className = `sync-bar is-${kind === 'synced' ? 'synced' : kind}`;
    let text;
    if (kind === 'off') text = 'Saved on this device only. Turn on sync (Overview → Sync across devices) to see the shop on all your devices.';
    else if (kind === 'syncing') text = 'Syncing…';
    else if (kind === 'error') text = `Not synced: ${err.message}`;
    else text = last ? `Synced · ${time(last)}` : 'Synced';
    bar.replaceChildren(el('span', { className: 'sync-text', textContent: text }), shared ? el('button', { type: 'button', className: 'linkish', textContent: 'Sync now', onclick: () => syncSoon(0) }) : '');
    renderShare();
  }

  function shareLink(helperToken) {
    return `${location.origin}${location.pathname}#shop=${b64url(JSON.stringify({ k: shopKeyB64(), t: helperToken }))}`;
  }

  // A new shop key: the file is locked again with it, so old links stop working.
  async function newKey() {
    const g = await github();
    const oldK = await shopKey();
    let data = readJson(SHOP_KEY) || { v: 1, items: [], sales: [] };
    if (oldK) {
      const remote = await readRemote(g, oldK).catch(() => null);
      data = MoneyMerge.mergeShop(readJson(BASE_KEY), data, remote) || data;
    } else if (await g.readText(FILE)) {
      throw new Error('The shop is already shared from another of your devices. Open Overview once so sync brings its key here.');
    }
    await saveWithKey(g, Core.newSharedKey(), data);
    write(SHOP_KEY, JSON.stringify(data));
    write(BASE_KEY, JSON.stringify(data));
    window.dispatchEvent(new StorageEvent('storage', { key: SHOP_KEY }));
    last = new Date();
  }

  function renderShare() {
    const card = $('shareCard');
    if (!card) return;
    card.hidden = isHelper();
    if (isHelper()) return;
    const body = $('shareBody');
    const shared = Boolean(shopKeyB64());
    if (!ownerToken()) {
      body.replaceChildren(el('p', { className: 'hint', textContent: 'First turn on sync on the Overview page (Sync across devices) with your GitHub key and passphrase. Then come back here to share the shop.' }));
      return;
    }
    if (body.dataset.state === (shared ? 'shared' : 'new') && body.childElementCount) return; // keep what's being typed
    body.dataset.state = shared ? 'shared' : 'new';

    const tokenIn = el('input', { type: 'password', placeholder: 'Her GitHub key (github_pat_…)', autocomplete: 'off', spellcheck: false });
    tokenIn.setAttribute('aria-label', 'GitHub key for your sister');
    const out = el('div', { className: 'shop-link', hidden: true });
    const error = el('p', { className: 'error', hidden: true });
    const make = el('button', { type: 'submit', className: 'primary', textContent: shared ? 'Make her link' : 'Share the shop' });
    const form = el('form', { className: 'shop-share-form', autocomplete: 'off' }, [tokenIn, make]);
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      error.hidden = true;
      let t = tokenIn.value.trim();
      if (!t) {
        if (!confirm('Use your own GitHub key in her link? A separate key for her is safer: you can cancel it on GitHub without affecting yours.')) return;
        t = ownerToken();
      }
      make.disabled = true;
      make.textContent = 'Setting up…';
      try {
        if (t !== ownerToken()) {
          const config = await Account.loadConfig();
          await Account.GitHub(config.repo, t).connect();
        }
        if (!shopKeyB64()) await ensureKey(await github());
        body.dataset.state = 'shared'; // keep this card (with the link) when the status redraws
        const link = shareLink(t);
        const linkIn = el('input', { type: 'text', readOnly: true, value: link });
        linkIn.setAttribute('aria-label', 'Link for your sister');
        const copy = el('button', { type: 'button', className: 'primary', textContent: 'Copy link', onclick: async () => {
          try { await navigator.clipboard.writeText(link); copy.textContent = 'Copied'; } catch { linkIn.select(); document.execCommand('copy'); copy.textContent = 'Copied'; }
          setTimeout(() => { copy.textContent = 'Copy link'; }, 2000);
        } });
        const send = navigator.share ? el('button', { type: 'button', textContent: 'Send…', onclick: () => navigator.share({ title: 'Shop inventory', text: 'Open this to see and update the shop inventory:', url: link }).catch(() => {}) }) : '';
        out.replaceChildren(
          el('p', { className: 'hint', textContent: 'Send this link to her in a private message. Anyone with it can see and change the shop, so don’t post it anywhere.' }),
          linkIn,
          el('div', { className: 'form-actions' }, [copy, send]),
        );
        out.hidden = false;
        if (!body.querySelector('.shop-stop')) body.append(stopSection());
        tokenIn.value = '';
        status('synced');
      } catch (err) {
        error.textContent = err.message;
        error.hidden = false;
      } finally {
        make.disabled = false;
        make.textContent = 'Make her link';
      }
    });

    const steps = el('ol', { className: 'shop-steps' }, [
      el('li', {}, ['Make a GitHub key for her: on GitHub go to ', el('strong', { textContent: 'Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token' }), '. Repository access: ', el('strong', { textContent: 'Only select repositories → balance' }), '. Permissions: ', el('strong', { textContent: 'Contents → Read and write' }), '.']),
      el('li', { textContent: 'Paste it below and tap the button. You get a link to send her.' }),
      el('li', { textContent: 'She opens the link on her phone. She sees only this Shop page, and her sales show up here within a minute.' }),
    ]);
    const stopSection = () => el('details', { className: 'shop-stop' }, [
      el('summary', { textContent: 'Stop sharing' }),
      el('p', { className: 'hint', textContent: 'Changing the shop key makes every link sent so far stop working. Also delete her key on GitHub (Fine-grained tokens) so it can’t change anything.' }),
      el('button', { type: 'button', className: 'danger-text', textContent: 'Change the shop key', onclick: async (ev) => {
        if (!confirm('Change the shop key? Links you sent stop working until you send a new one.')) return;
        ev.target.disabled = true;
        try { await newKey(); alert('Done. Old links no longer work.'); status('synced'); } catch (err) { alert(err.message); } finally { ev.target.disabled = false; }
      } }),
    ]);
    body.replaceChildren(
      el('p', { className: 'hint', textContent: shared ? 'To set up her phone (again), make her a link.' : 'Let your sister see the items and tap Sold on her phone. She only gets this page, not your other pages.' }),
      steps, form, error, out, shared ? stopSection() : '',
    );
  }

  // ---- Start -------------------------------------------------------------------

  window.ShopSync = { changed: () => syncSoon(), flush: () => syncSoon(0), isHelper };

  document.addEventListener('DOMContentLoaded', () => {
    bar = el('section', { className: 'sync-bar', role: 'status' });
    document.querySelector('main').prepend(bar);
    if (isHelper()) {
      // Her phone: just the shop, with amounts showing.
      document.querySelector('.topbar nav')?.remove();
      if (window.BalancePrivacy && (joinedNow || BalancePrivacy.hidden)) BalancePrivacy.set(false);
    }
    status();
    syncSoon(0);
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncSoon(0); });
  setInterval(() => { if (document.visibilityState === 'visible') syncSoon(0); }, POLL_MS);
  // The shop key arrives from your other synced data (another tab or page).
  window.addEventListener('storage', (ev) => { if (ev.key === KEY_KEY) { status(); syncSoon(0); } });
})();
