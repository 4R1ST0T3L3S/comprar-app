'use strict';

const STORE_LABELS = { mercadona: 'Mercadona', lidl: 'Lidl', consum: 'Consum', dia: 'Día' };
const KEY_RE = /^[A-Za-z0-9_-]{20,64}$/;
const LONG_PRESS_MS = 500;
const TICK_MS = 220;
const $ = sel => document.querySelector(sel);

// The lists live in Supabase. This key is public by design: with it the database only answers the
// functions in supabase/schema.sql, and each of them needs the list's secret key.
const SUPABASE_URL = 'https://acdpymiioxyqmkjwvvmn.supabase.co';
const SUPABASE_KEY = 'sb_publishable_wwMH_kEa7P0R_WENEtdTww_YinfNcNJ'; // public by design: without a list key it reaches nothing

let newList = false; // true when this phone had no list key and made one up
let switchedFrom = ''; // previous non-empty list key when opening a link to a different list
const listKey = getListKey();
const SAVED = `list:${listKey}`; // this phone's copy of the list, for when there is no connection
const DEMO = listKey.startsWith('demo-'); // example list kept only on this phone (demo.js)

// The server's last list, plus the changes made on this phone that have not reached the server yet.
// Both are kept on the phone, so the list opens and can be ticked without coverage.
const saved = parseJson(storage('get', SAVED)) || {};
let server = { items: saved.items || [], history: saved.history || [], at: saved.at || 0, v: saved.v || 0 };
let outbox = saved.outbox || [];
let connected = null;      // true / false once known, null while (re)connecting

let items = [];            // what the screen shows: server list with the unsent changes applied
let products = new Map();  // product key -> what the list knows about it (last qty and store, uses, category fix)
let qty = 1;
let editing = null;        // item open in the sheet for editing, null when adding
let addStore = '';         // store picked the last time something was added
let addedSomething = false; // something was added since the app opened (for the one-time long-press hint)
let filter = STORE_LABELS[storage('get', 'filter')] ? storage('get', 'filter') : '';
let tickTimer = null;
let lastView = '';

// The list is identified by a secret key in the link (#k=...). Whoever has the link shares the list.
function getListKey() {
  const fromHash = new URLSearchParams(location.hash.slice(1)).get('k');
  const stored = storage('get', 'listKey');
  const validStored = KEY_RE.test(stored || '') && !stored.startsWith('demo-') ? stored : '';
  let key = KEY_RE.test(fromHash || '') ? fromHash : validStored;
  if (!key) {
    const bytes = crypto.getRandomValues(new Uint8Array(18));
    key = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_');
    newList = true;
  }
  if (!key.startsWith('demo-')) {
    const prev = validStored && validStored !== key ? parseJson(storage('get', `list:${validStored}`)) : null;
    if (prev?.items?.length || prev?.history?.length || prev?.outbox?.length) switchedFrom = validStored;
    else storage('set', 'listKey', key);
  }
  if (location.hash !== `#k=${key}`) history.replaceState(null, '', `#k=${key}`);
  return key;
}

function storage(op, name, value) {
  try {
    return op === 'get' ? localStorage.getItem(name) : localStorage.setItem(name, value);
  } catch {
    return null;
  }
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function persist() {
  storage('set', SAVED, JSON.stringify({ ...server, outbox }));
}

// Random id made on the phone, so an item added without connection already has its final id.
function newId() {
  return [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
}

// Rebuild what the screen shows from the server's list and the unsent changes, then draw it.
function rebuild(keepTick = false) {
  items = server.items.map(i => ({ ...i }));
  products = new Map(server.history.map(p => [p.key, { ...p }]));
  for (const change of outbox) apply(change);
  if (!keepTick || !tickTimer) {
    clearTimeout(tickTimer);
    tickTimer = null;
    render();
  }
  if (sheet.open && !editing) suggest();
  showStatus();
}

function apply(change) {
  const item = items.find(i => i.id === change.id);
  if (change.type === 'add' && !item) {
    items.push({ id: change.id, name: change.name, qty: change.qty, store: change.store, createdAt: change.at, boughtAt: null });
  }
  if (change.type === 'edit' && item) {
    const fields = change.fields;
    if ('bought' in fields) item.boughtAt = fields.bought ? item.boughtAt || change.at : null;
    for (const field of ['name', 'qty', 'store']) if (field in fields) item[field] = fields[field];
    if ('category' in fields) {
      const key = normalizeText(item.name);
      products.set(key, { ...products.get(key), key, name: item.name, category: fields.category });
    }
  }
  if (change.type === 'delete') items = items.filter(i => i.id !== change.id);
}

// Every change goes through here: shown at once, kept on the phone, sent when there is connection.
function queue(change, keepTick = false) {
  outbox.push({ ...change, at: Date.now() });
  persist();
  rebuild(keepTick);
  flush();
}

// Sends the unsent changes in order. Without connection they wait and go out when it comes back.
let flushing = false;
let flushTimer;
async function flush() {
  if (flushing) return;
  flushing = true;
  clearTimeout(flushTimer);
  while (outbox.length) {
    const change = outbox[0];
    const res = await send(change).catch(() => null);
    if (!res || (!res.ok && res.status !== 400)) { // no connection or server trouble: try again later
      connected = false;
      break;
    }
    connected = true;
    outbox.shift(); // done, or refused for good (for example a full list)
    const body = await res.json().catch(() => null);
    if (res.ok && body?.ok !== false) accepted(change, body?.v); else refused(body, change);
    persist();
  }
  flushing = false;
  if (outbox.length) flushTimer = setTimeout(flush, 10000);
  showStatus();
}

// Adds an accepted change to the server's copy kept here, so it stays on screen even if the new
// list from the server is slow to arrive. The screen itself already shows it.
// v is the server's copy made with this change; anything older that arrives later is ignored.
function accepted(change, v) {
  if (v < server.v) return; // a newer list already came, with this change in it
  const shown = [items, products];
  items = server.items.map(i => ({ ...i }));
  products = new Map(server.history.map(p => [p.key, { ...p }]));
  apply(change);
  if (change.type === 'add') { // the server remembers each added product for suggestions
    const key = normalizeText(change.name);
    const known = products.get(key);
    products.set(key, { key, name: change.name, qty: change.qty, store: change.store, uses: (known?.uses || 0) + 1, category: known?.category ?? null });
  }
  server = { ...server, items, history: [...products.values()], v: v ?? server.v };
  [items, products] = shown;
}

// The server refused a change for good: the screen goes back to the list without it.
function refused(body, change) {
  if (body?.error === 'not found' && change?.id) {
    server = { ...server, items: server.items.filter(i => i.id !== change.id) };
  }
  rebuild();
  const msg = body?.message === 'list full' ? 'Lista llena: caben 300 productos'
    : body?.error === 'not found' ? 'Ese producto ya se había borrado'
    : 'No se ha podido guardar un cambio';
  toast(msg);
}

function send(change) {
  if (DEMO) return demoSend(change);
  const [fn, args] =
    change.type === 'add' ? ['item_add', { p_id: change.id, p_name: change.name, p_qty: change.qty, p_store: change.store }]
    : change.type === 'edit' ? ['item_edit', { p_id: change.id, p_fields: change.fields }]
    : ['item_delete', { p_id: change.id }];
  return rpc(fn, args);
}

// Calls one of the list functions in the database.
function rpc(fn, args = {}) {
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 10000); // weak coverage can leave a request hanging
  return fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_key: listKey, ...args }),
    signal: stop.signal,
  });
}

// Grey bar under the title when the phone cannot reach the server.
function showStatus() {
  const bar = $('#offline');
  bar.hidden = connected !== false || document.hidden;
  if (bar.hidden) return;
  const pending = outbox.length === 1 ? '1 cambio por enviar' : `${outbox.length} cambios por enviar`;
  bar.textContent = ['Sin conexión', server.at && `lista ${savedWhen(server.at)}`, outbox.length && pending].filter(Boolean).join(' · ');
}

function savedWhen(ms) {
  const d = new Date(ms);
  const time = d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? `de las ${time}` : `del ${d.getDate()}/${d.getMonth() + 1}, ${time}`;
}

// "Leche" and "leches", "Huevo" and "huevos" count as the same product.
function sameProduct(a, b) {
  const na = normalizeText(a), nb = normalizeText(b);
  if (!na || !nb) return false;
  const x = na.split(' ');
  const y = nb.split(' ');
  const sameWord = (p, q) => p === q || p + 's' === q || q + 's' === p || p + 'es' === q || q + 'es' === p;
  return x.length === y.length && x.every((word, i) => sameWord(word, y[i]));
}

// A category picked by hand for this product wins over the keyword guess.
function categoryFor(name) {
  const fixed = products.get(normalizeText(name))?.category;
  return CATEGORY_ORDER.includes(fixed) ? fixed : categoryOf(name);
}

// Pending items grouped by category (supermarket order), A-Z inside each; bought ones last.
function render() {
  const visible = items.filter(i => !filter || !i.store || i.store === filter);
  const pending = visible.filter(i => !i.boughtAt);
  const groups = new Map(CATEGORY_ORDER.map(c => [c, []]));
  for (const item of pending) groups.get(categoryFor(item.name)).push(item);
  for (const list of groups.values()) list.sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const bought = visible.filter(i => i.boughtAt).sort((a, b) => b.boughtAt - a.boughtAt);
  const view = JSON.stringify([filter, [...groups].map(([c, l]) => [c, l.map(i => [i.id, i.name, i.qty, i.store])]), bought.map(i => [i.id, i.name, i.qty, i.store])]);
  if (view === lastView) return;
  lastView = view;
  const rows = [];
  for (const [category, list] of groups) {
    if (list.length) rows.push(sectionTitle(category), ...list.map(row));
  }
  if (bought.length) rows.push(sectionTitle('Comprado'), ...bought.map(row));
  $('#list').replaceChildren(...rows);
  $('#count').textContent = pending.length === 1 ? 'Falta 1' : `Faltan ${pending.length}`;
  $('#count').hidden = !pending.length;
  $('#empty').textContent = filter ? `Nada para ${STORE_LABELS[filter]}` : 'Nada que comprar';
  $('#empty').hidden = visible.length > 0;
  $('#note').hidden = !bought.length;
}

function sectionTitle(text) {
  const li = document.createElement('li');
  li.className = 'section';
  li.setAttribute('role', 'heading');
  li.setAttribute('aria-level', '2');
  li.textContent = text;
  return li;
}

function row(item) {
  const li = document.createElement('li');
  li.className = item.boughtAt ? 'item done' : 'item';
  li.dataset.id = item.id;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.setAttribute('aria-pressed', String(Boolean(item.boughtAt)));
  btn.append(span('check', ''), span(item.qty > 1 ? 'qty' : 'qty one', item.qty), span('name', item.name));
  if (item.store) btn.append(logo(item.store));
  btn.addEventListener('click', () => toggle(item.id));
  pressable(btn, item.id);
  li.append(btn);
  return li;
}

function logo(store) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', 'logo');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', STORE_LABELS[store]);
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', `#logo-${store}`);
  svg.append(use);
  return svg;
}

function span(className, text) {
  const el = document.createElement('span');
  el.className = className;
  el.textContent = text;
  return el;
}

// Holding an item opens Editar / Borrar. The click that ends the hold is swallowed so it does not tick the item.
let swallowClick = false;
document.addEventListener('pointerdown', () => { swallowClick = false; }, true);
document.addEventListener('click', e => {
  if (!swallowClick) return;
  swallowClick = false;
  e.preventDefault();
  e.stopPropagation();
}, true);

function pressable(el, id) {
  let timer = null;
  let start = [0, 0];
  const cancel = () => { clearTimeout(timer); timer = null; };
  el.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    start = [e.clientX, e.clientY];
    cancel();
    timer = setTimeout(() => { timer = null; openActions(id); }, LONG_PRESS_MS);
  });
  el.addEventListener('pointermove', e => {
    if (timer && Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 10) cancel();
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(type, cancel);
  // Android fires this on a long press, computers on right click.
  el.addEventListener('contextmenu', e => {
    e.preventDefault();
    cancel();
    openActions(id);
  });
}

async function openActions(id) {
  const item = items.find(i => i.id === id);
  if (!item || $('#ask').open) return;
  swallowClick = true;
  navigator.vibrate?.(15);
  const choice = await choose(item.name, '', [
    { label: 'Editar', value: 'edit' },
    { label: 'Borrar', value: 'delete', danger: true },
  ]);
  if (choice === 'edit') openSheet(item);
  if (choice === 'delete') remove(id);
}

// Small bottom menu: a title, a line of text, some choices and Cancelar. Resolves with the value picked, '' if cancelled.
const IS_IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));
const IS_FIREFOX = /Firefox\//i.test(navigator.userAgent);
const HAS_CLOSE_WATCHER = typeof CloseWatcher === 'function' && !IS_FIREFOX;
let menuWatcher = null;
let overlayPushed = false;
let handlingPop = false;
function anyOverlayOpen() {
  return Boolean($('#sheet').open || $('#ask').open || !$('#filter-menu').hidden);
}
function syncOverlayHistory() {
  if (HAS_CLOSE_WATCHER) return;
  const open = anyOverlayOpen();
  if (open && !overlayPushed) {
    overlayPushed = true;
    history.pushState({ overlay: true }, '');
  } else if (!open && overlayPushed && !handlingPop) {
    overlayPushed = false;
    history.back();
  }
}
if (!HAS_CLOSE_WATCHER) {
  addEventListener('popstate', () => {
    if (!anyOverlayOpen()) {
      overlayPushed = false;
      return;
    }
    handlingPop = true;
    if ($('#ask').open) reply('');
    else if ($('#sheet').open) $('#sheet').close();
    else showMenu(false);
    handlingPop = false;
    if (anyOverlayOpen()) history.pushState({ overlay: true }, '');
    else overlayPushed = false;
  });
}

let answer = null;
function choose(title, text, options) {
  $('#ask-title').textContent = title;
  $('#ask-text').textContent = text;
  $('#ask-text').hidden = !text;
  $('#ask-options').replaceChildren(...options.map(o => {
    const b = document.createElement('button');
    b.type = 'button';
    b.value = o.value;
    b.textContent = o.label;
    if (o.danger) b.className = 'danger';
    return b;
  }));
  $('#ask').showModal();
  syncOverlayHistory();
  return new Promise(resolve => { answer = resolve; });
}

function reply(value) {
  answer?.(value);
  answer = null;
  $('#ask').close();
}

function toggle(id) {
  const item = items.find(i => i.id === id);
  if (!item) return;
  const bought = !item.boughtAt;
  const el = document.querySelector(`[data-id="${id}"]`);
  const wasTicking = !bought && el?.classList.contains('ticking');
  if (bought) {
    navigator.vibrate?.(10);
    el?.classList.add('ticking');
    el?.querySelector('button')?.setAttribute('aria-pressed', 'true');
    lastView = '';
    clearTimeout(tickTimer);
    tickTimer = setTimeout(() => { tickTimer = null; render(); }, TICK_MS);
  } else if (wasTicking) {
    el.classList.remove('ticking');
    el.querySelector('button')?.setAttribute('aria-pressed', 'false');
    if (!document.querySelector('.ticking')) {
      clearTimeout(tickTimer);
      tickTimer = null;
    }
  }
  queue({ type: 'edit', id, fields: { bought } }, bought || (wasTicking && Boolean(tickTimer))); // let the tick play before the item moves down
}

function remove(id) {
  const item = items.find(i => i.id === id);
  if (!item) return;
  queue({ type: 'delete', id });
  toast(`Borrado: ${item.name}`, { label: 'Deshacer', run: () => restore(item) });
}

// Puts a deleted item back as it was (ticked or not).
function restore(item) {
  const id = newId();
  queue({ type: 'add', id, name: item.name, qty: item.qty, store: item.store });
  if (item.boughtAt) queue({ type: 'edit', id, fields: { bought: true } });
}

let savedScrollY = 0;
let keepNameFocus = false;
function openSheet(item = null) {
  editing = item;
  savedScrollY = window.scrollY || 0;
  sheet.classList.toggle('editing', Boolean(item));
  $('#sheet-title').textContent = item ? 'Editar' : 'Nuevo producto';
  $('#cat-row').hidden = !item;
  $('#save').textContent = item ? 'Guardar' : 'Añadir';
  $('#name').value = item ? item.name : '';
  setQty(item ? item.qty : 1);
  setStore(item ? item.store || '' : addStore);
  if (item) {
    const fixed = products.get(normalizeText(item.name))?.category;
    $('#category').replaceChildren(new Option('', ''), ...CATEGORY_ORDER.map(c => new Option(c, c)));
    $('#category').value = CATEGORY_ORDER.includes(fixed) ? fixed : '';
    $('#category').dataset.shown = $('#category').value;
    autoCategoryLabel();
  }
  suggest();
  syncViewport();
  sheet.showModal();
  $('#sheet-box').scrollTop = 0;
  syncOverlayHistory();
  if (item) document.activeElement?.blur(); // when editing, no keyboard until the name is tapped
  else $('#name').focus({ preventScroll: true });
}

function autoCategoryLabel() {
  $('#category').options[0].text = `Automática (${categoryOf($('#name').value)})`;
}

async function submit(event) {
  event.preventDefault();
  const name = $('#name').value.trim();
  if (!normalizeText(name)) return;
  const store = new FormData($('#form')).get('store') || null;
  if (editing) return saveEdit(name, store);

  const existing = items.find(i => !i.boughtAt && sameProduct(i.name, name));
  if (existing) {
    const total = Math.min(99, existing.qty + qty);
    const where = existing.store ? ` · ${STORE_LABELS[existing.store]}` : '';
    const choice = await choose(`Ya hay ${existing.name}`, `Cantidad en la lista: ${existing.qty}${where}`, [
      { label: `Sumar cantidad (${existing.qty} + ${qty} = ${total})`, value: 'sum' },
      { label: 'Añadir como otro', value: 'new' },
    ]);
    if (choice === 'sum') {
      queue({ type: 'edit', id: existing.id, fields: { qty: total } });
      added(`${existing.name}: ${total}`);
      return;
    }
    if (choice !== 'new') return; // cancelled: leave the sheet as it was
  }

  queue({ type: 'add', id: newId(), name, qty, store });
  addStore = store || '';
  added(`Añadido: ${name}`);
}

// Sends only what was changed in the sheet, so it does not undo what another phone changed meanwhile.
function saveEdit(name, store) {
  if (!items.some(i => i.id === editing.id)) {
    sheet.close();
    toast('Ese producto ya se había borrado');
    return;
  }
  const fields = {};
  if (name !== editing.name) fields.name = name;
  if (qty !== editing.qty) fields.qty = qty;
  if (store !== (editing.store || null)) fields.store = store;
  // The category belongs to the name, so a new name takes the one in the sheet.
  if ($('#category').value !== $('#category').dataset.shown || fields.name) fields.category = $('#category').value || null;
  if (Object.keys(fields).length) queue({ type: 'edit', id: editing.id, fields });
  sheet.close();
  toast('Guardado');
}

function added(message) {
  addedSomething = true;
  $('#name').value = '';
  setQty(1);
  suggest();
  toast(message);
  $('#name').focus({ preventScroll: true });
}

function setQty(n) {
  qty = Math.min(99, Math.max(1, n));
  $('#qty').textContent = qty;
}

function setStore(value) {
  document.querySelector(`input[name="store"][value="${value}"]`).checked = true;
}

// Products used before whose words start with what is being typed (with nothing typed yet, the ones
// bought most often), most used first. Ones already pending are left out.
function suggest() {
  const box = $('#suggest');
  const typed = normalizeText($('#name').value);
  const matches = editing ? [] : [...products.values()]
    .filter(p => p.key && (!typed || ` ${p.key}`.includes(` ${typed}`)) && !items.some(i => !i.boughtAt && sameProduct(i.name, p.name)))
    .sort((a, b) => (b.uses || 0) - (a.uses || 0))
    .slice(0, 5);
  box.replaceChildren(...matches.map(p => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip';
    chip.append(span('chip-name', p.name));
    if (p.store) chip.append(logo(p.store));
    chip.onmousedown = e => e.preventDefault(); // keep the keyboard open
    chip.onclick = () => {
      $('#name').value = p.name;
      setQty(p.qty || 1);
      setStore(p.store || '');
      box.hidden = true;
      if (keepNameFocus) $('#name').focus({ preventScroll: true });
    };
    return chip;
  }));
  box.hidden = !matches.length;
}

function setFilter(value) {
  filter = value;
  storage('set', 'filter', value);
  const btn = $('#filter-btn');
  btn.querySelector('use').setAttribute('href', `#logo-${value || 'any'}`);
  btn.classList.toggle('on', Boolean(value));
  btn.setAttribute('aria-label', `Filtrar por supermercado: ${value ? STORE_LABELS[value] : 'todos'}`);
  for (const b of document.querySelectorAll('#filter-menu [data-store]')) b.setAttribute('aria-checked', String(b.dataset.store === value));
  clearTimeout(tickTimer);
  tickTimer = null;
  render();
}

function showMenu(open) {
  $('#filter-menu').hidden = !open;
  $('#filter-btn').setAttribute('aria-expanded', String(open));
  if (open && HAS_CLOSE_WATCHER && !menuWatcher) {
    menuWatcher = new CloseWatcher();
    menuWatcher.onclose = () => { menuWatcher = null; showMenu(false); };
  } else if (!open && menuWatcher) {
    const w = menuWatcher;
    menuWatcher = null;
    w.destroy();
  }
  syncOverlayHistory();
}

// Short message at the bottom (at the top over an open sheet), optionally with one button such as Deshacer.
let toastTimer;
function toast(text, action = null, ms = action ? 5000 : 1800) {
  const el = $('#toast');
  const dialogs = document.querySelectorAll('dialog[open]');
  (dialogs[dialogs.length - 1] || document.body).append(el); // above any open sheet
  const hide = () => el.classList.remove('show', 'actionable');
  el.textContent = text;
  if (action) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = action.label;
    b.onclick = () => {
      hide();
      action.run();
    };
    el.append(b);
  }
  el.classList.toggle('actionable', Boolean(action));
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hide, ms);
}

// Live updates: the database sends the whole list (and the product history) on the channel
// "list:<key>" every time someone changes it (Supabase Realtime, protocol 1.0.0 over a WebSocket).
let socket = null;
let retryTimer;
let statusTimer;
let heartbeat;
function connect() {
  if (DEMO) return demoConnect();
  clearTimeout(retryTimer);
  clearTimeout(statusTimer);
  clearInterval(heartbeat);
  if (socket) {
    socket.onclose = null;
    socket.close();
  }
  connected = null;
  showStatus();
  statusTimer = setTimeout(() => { // weak coverage may neither connect nor fail: say so after a while
    if (connected !== null) return;
    connected = false;
    showStatus();
  }, 4000);
  const ws = new WebSocket(`${SUPABASE_URL.replace('http', 'ws')}/realtime/v1/websocket?apikey=${SUPABASE_KEY}&vsn=1.0.0`);
  setTimeout(() => ws.readyState === WebSocket.CONNECTING && ws.close(), 10000); // a link that never opens: try again
  const topic = `realtime:list:${listKey}`;
  let ref = 0;
  const push = (to, event, payload) => ws.send(JSON.stringify({ topic: to, event, payload, ref: String(++ref), join_ref: to === topic ? '1' : null }));
  let answered = true; // the server said something since the last heartbeat
  socket = ws;
  ws.onopen = () => {
    push(topic, 'phx_join', { config: { broadcast: { ack: false, self: false }, presence: { enabled: false }, private: false } });
    heartbeat = setInterval(() => {
      if (!answered) return connect(); // the link died without a word (wifi to mobile data, a lift): start again
      answered = false;
      push('phoenix', 'heartbeat', {});
    }, 15000);
  };
  ws.onmessage = e => {
    answered = true;
    const msg = parseJson(e.data);
    if (msg?.topic !== topic) return;
    if (msg.event === 'phx_reply' && msg.ref === '1') { // joined: fetch the list once
      if (msg.payload.status === 'ok') refresh().then(ok => ok || ws.close()); else ws.close();
    }
    if (msg.event === 'broadcast') received(msg.payload.payload);
    if (msg.event === 'phx_close' || msg.event === 'phx_error') ws.close();
  };
  ws.onclose = () => {
    clearInterval(heartbeat);
    if (document.hidden) { // phones drop the link in the background, that is not news
      connected = false;
      return;
    }
    retryTimer = setTimeout(connect, 5000);
    refresh(); // while live updates are down, each retry still fetches the list
  };
}

// Fetches the current list (this also deletes what was ticked more than 24 h ago). Says whether it worked.
async function refresh() {
  const res = await rpc('list_get').catch(() => null);
  const data = res?.ok ? await res.json().catch(() => null) : null;
  if (data) {
    received(data);
  } else {
    connected = false;
    showStatus();
  }
  return Boolean(data);
}

function received(data) {
  if (!Array.isArray(data?.items) || !Array.isArray(data.history)) return;
  connected = true;
  if (data.v < server.v) { // older than the copy this phone has: answers can cross on the way
    showStatus();
  } else {
    server = { items: data.items, history: data.history, at: Date.now(), v: data.v || 0 };
    persist();
    rebuild(true);
  }
  if (outbox.length) flush();
}

// Phones cut the connection when the screen locks or the app goes to the background, and coverage
// comes and goes. Coming back, connect again at once: the server answers with the current list.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) connect();
});
addEventListener('online', () => { if (!document.hidden) connect(); });

const sheet = $('#sheet');
$('#open').onclick = () => openSheet();
$('#sheet-close').onclick = () => sheet.close();
let sheetBackdropDown = false;
sheet.addEventListener('pointerdown', e => { sheetBackdropDown = e.target === sheet; });
sheet.addEventListener('click', e => {
  if (e.target === sheet && sheetBackdropDown) sheet.close(); // only close if tap started on backdrop
  sheetBackdropDown = false;
});
let askBackdropDown = false;
$('#ask').addEventListener('pointerdown', e => { askBackdropDown = e.target === $('#ask'); });
$('#ask').addEventListener('click', e => {
  if (e.target === $('#ask') && askBackdropDown) { askBackdropDown = false; return reply(''); }
  askBackdropDown = false;
  const choice = e.target.closest('button');
  if (choice) reply(choice.value);
});
$('#ask').addEventListener('close', () => { // Escape or the phone's back gesture
  if (!$('#ask').open) reply(''); // a late event after the menu reopened is ignored
  syncOverlayHistory();
});
$('#form').addEventListener('pointerdown', e => {
  keepNameFocus = document.activeElement === $('#name') && Boolean(e.target.closest(IS_IOS ? '[data-step], .chip, .store, #save' : '[data-step], .chip'));
});
$('#form').addEventListener('mousedown', e => {
  if (keepNameFocus && e.target.closest(IS_IOS ? 'button, .store' : '[data-step], .chip')) e.preventDefault(); // keep keyboard open mid-tap
});
$('#form').addEventListener('change', e => {
  if (IS_IOS && e.target.name === 'store' && keepNameFocus) $('#name').focus({ preventScroll: true });
});
let sheetDragStart = null;
let sheetDragDy = 0;
$('#sheet-head').addEventListener('pointerdown', e => {
  if (e.target.closest('button')) return;
  sheetDragStart = e.clientY;
  sheetDragDy = 0;
});
$('#sheet-head').addEventListener('pointermove', e => {
  if (sheetDragStart === null) return;
  sheetDragDy = Math.max(0, e.clientY - sheetDragStart);
  $('#sheet-box').style.transform = sheetDragDy ? `translateY(${sheetDragDy}px)` : '';
});
for (const type of ['pointerup', 'pointercancel']) {
  $('#sheet-head').addEventListener(type, () => {
    if (sheetDragStart === null) return;
    const dy = sheetDragDy;
    sheetDragStart = null;
    sheetDragDy = 0;
    $('#sheet-box').style.transform = '';
    if (dy > 70) sheet.close();
  });
}
$('#form').addEventListener('submit', submit);
$('#name').addEventListener('input', () => (editing ? autoCategoryLabel() : suggest()));
document.querySelectorAll('[data-step]').forEach(b => {
  b.onclick = () => setQty(qty + Number(b.dataset.step));
});

$('#filter-btn').onclick = () => showMenu($('#filter-menu').hidden);
$('#filter-menu').onclick = e => {
  const b = e.target.closest('[data-store]');
  if (!b) return;
  setFilter(b.dataset.store);
  showMenu(false);
};
document.addEventListener('pointerdown', e => {
  if ($('#filter-menu').hidden || e.target.closest('#filter-menu, #filter-btn')) return;
  showMenu(false);
  swallowClick = true; // a tap outside only closes the menu
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !$('#filter-menu').hidden) showMenu(false);
});

// After the first products, say once how to edit or delete: the long press shows nowhere on screen.
sheet.addEventListener('close', () => {
  editing = null;
  $('#sheet-box').style.transform = '';
  syncOverlayHistory();
  syncViewport();
  if (Math.abs((window.scrollY || 0) - savedScrollY) > 2) window.scrollTo?.(0, savedScrollY);
  if (!addedSomething || storage('get', 'hintShown')) return;
  storage('set', 'hintShown', '1');
  toast('Mantén pulsado un producto para editarlo o borrarlo', null, 4000);
});

// Pin dialogs accurately inside visualViewport so iPhone keyboard never clips #sheet or hides "Añadir".
let baseHeight = window.visualViewport?.height || innerHeight;
addEventListener('orientationchange', () => setTimeout(() => {
  baseHeight = window.visualViewport?.height || innerHeight;
  syncViewport();
}, 150));
window.visualViewport?.addEventListener('resize', syncViewport);
window.visualViewport?.addEventListener('scroll', syncViewport);
addEventListener('resize', syncViewport);
function syncViewport() {
  const vv = window.visualViewport;
  const h = vv ? vv.height : innerHeight;
  const top = vv ? vv.offsetTop : 0;
  if (h > baseHeight) baseHeight = h;
  const root = document.documentElement;
  root.style.setProperty('--vvh', `${Math.round(h)}px`);
  root.style.setProperty('--vvt', `${Math.round(top)}px`);
  root.style.setProperty('--vvb', `${Math.round(top + h)}px`);
  root.classList.toggle('kb', baseHeight - h > 100);
  root.classList.toggle('compact', h < 500);
}
syncViewport();

setFilter(filter);
rebuild(); // the copy kept on the phone shows at once, even without connection
connect();
flush();

// An installed app that had to make up a key lost the family link (data cleared, opened without it).
// Say so, or someone would fill a list that nobody else sees.
if (newList && (matchMedia('(display-mode: standalone)').matches || navigator.standalone)) {
  choose('Lista nueva', 'Esta lista está vacía y solo está en este móvil. Si esperabas la lista de casa, ábrela otra vez con el enlace de la familia.', [{ label: 'Entendido', value: 'ok' }]);
} else if (switchedFrom) {
  choose('Otra lista', 'Este enlace abre una lista distinta de la guardada en este móvil.', [
    { label: 'Guardar como mi lista', value: 'save' },
    { label: 'Volver a mi lista anterior', value: 'back' },
  ]).then(choice => {
    if (choice === 'save') storage('set', 'listKey', listKey);
    if (choice === 'back') {
      history.replaceState(null, '', `#k=${switchedFrom}`);
      location.reload();
    }
  });
}

if ('serviceWorker' in navigator) {
  const updating = Boolean(navigator.serviceWorker.controller); // the very first install is not an update
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(registration => {
    registration.update().catch(() => {});
    // An installed app can stay open for days: look for a new version each time it comes back.
    document.addEventListener('visibilitychange', () => { if (!document.hidden) registration.update().catch(() => {}); });
  }).catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (updating) reloadWhenFree(); });
}

// A new version took over: load it, but not while someone is adding or choosing something.
function reloadWhenFree() {
  if (sheet.open || $('#ask').open) return setTimeout(reloadWhenFree, 2000);
  location.reload();
}
