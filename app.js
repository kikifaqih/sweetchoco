const state = { menus: [], ingredients: [], bundles: [], settings: null, expanded: new Set(), lastPriceChange: null };
const $ = (q, root = document) => root.querySelector(q);
const $$ = (q, root = document) => [...root.querySelectorAll(q)];
const rupiah = value => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(Number(value || 0));
const number = value => new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(Number(value || 0));
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const unitLabel = u => ({ g: 'gram (g)', ml: 'mililiter (ml)', pcs: 'pcs' }[u] || u);

// Local-first data layer: all records live in IndexedDB on this device.
const DB_NAME = 'usahakalku-local-v1';
const DB_STORE = 'app';
let dbPromise;
let dataPromise;
let writeQueue = Promise.resolve();
let indexedDbUnavailable = false;

function defaultData() {
  const ingredients = [
    { id: 1, name: 'Bubuk cokelat premium', purchase_price: 60000, purchase_quantity: 1000, unit: 'g' },
    { id: 2, name: 'Susu UHT full cream', purchase_price: 20000, purchase_quantity: 1000, unit: 'ml' },
    { id: 3, name: 'Gula pasir', purchase_price: 18000, purchase_quantity: 1000, unit: 'g' },
    { id: 4, name: 'Sirup cokelat', purchase_price: 35000, purchase_quantity: 1000, unit: 'ml' },
    { id: 5, name: 'Cup 16 oz + tutup', purchase_price: 900, purchase_quantity: 1, unit: 'pcs' },
    { id: 6, name: 'Whipped cream', purchase_price: 35000, purchase_quantity: 500, unit: 'g' },
    { id: 7, name: 'Es batu', purchase_price: 5000, purchase_quantity: 1000, unit: 'g' },
    { id: 8, name: 'Brownies siap saji', purchase_price: 6000, purchase_quantity: 1, unit: 'pcs' }
  ];
  const menus = [
    { id: 1, name: 'Es Coklat Special', selling_price: 15000, packaging_cost: 300, notes: 'Contoh menu Sweet Choco. Silakan sesuaikan takaran dan harga.', ingredients: [{ingredient_id:1,quantity:30},{ingredient_id:2,quantity:120},{ingredient_id:3,quantity:15},{ingredient_id:4,quantity:25},{ingredient_id:5,quantity:1},{ingredient_id:6,quantity:15},{ingredient_id:7,quantity:80}] },
    { id: 2, name: 'Choco Latte', selling_price: 20000, packaging_cost: 300, notes: 'Contoh menu Sweet Choco. Silakan sesuaikan takaran dan harga.', ingredients: [{ingredient_id:1,quantity:22},{ingredient_id:2,quantity:170},{ingredient_id:3,quantity:10},{ingredient_id:4,quantity:15},{ingredient_id:5,quantity:1},{ingredient_id:7,quantity:70}] },
    { id: 3, name: 'Brownies Cokelat', selling_price: 16000, packaging_cost: 500, notes: 'Contoh menu Sweet Choco. Silakan sesuaikan takaran dan harga.', ingredients: [{ingredient_id:8,quantity:1},{ingredient_id:1,quantity:5},{ingredient_id:6,quantity:20}] }
  ];
  return {
    version: 1,
    nextIds: { ingredients: 9, menus: 4, bundles: 1 },
    settings: { id: 1, operational_pct: 15, target_margin: 30, round_to: 500, gofood_fee: 20, grabfood_fee: 23, shopeefood_fee: 25 },
    ingredients, menus, bundles: []
  };
}
function openLocalDb() {
  if (indexedDbUnavailable || !('indexedDB' in window)) return Promise.reject(new Error('IndexedDB tidak tersedia'));
  if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains(DB_STORE)) request.result.createObjectStore(DB_STORE, { keyPath: 'key' }); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Gagal membuka penyimpanan lokal'));
    request.onblocked = () => reject(new Error('Penyimpanan lokal sedang digunakan tab lain'));
  }).catch(error => { indexedDbUnavailable = true; throw error; });
  return dbPromise;
}
async function storageGet() {
  try {
    const db = await openLocalDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, 'readonly');
      const req = tx.objectStore(DB_STORE).get('main');
      req.onsuccess = () => resolve(req.result?.value || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    try { const raw = localStorage.getItem('usahakalku-data-v1'); return raw ? JSON.parse(raw) : null; }
    catch { return null; }
  }
}
async function storageSet(value) {
  try {
    const db = await openLocalDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, 'readwrite');
      tx.objectStore(DB_STORE).put({ key: 'main', value });
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Gagal menyimpan data'));
    });
  } catch {
    try { localStorage.setItem('usahakalku-data-v1', JSON.stringify(value)); }
    catch { throw new Error('Penyimpanan iPhone penuh atau tidak tersedia. Ekspor cadangan data, lalu kosongkan ruang penyimpanan.'); }
  }
}
async function getData() {
  if (!dataPromise) dataPromise = (async () => {
    const stored = await storageGet();
    if (stored && stored.version === 1 && Array.isArray(stored.ingredients) && Array.isArray(stored.menus)) return stored;
    const initial = defaultData();
    await storageSet(initial);
    return initial;
  })();
  return dataPromise;
}
function updateData(mutator) {
  const task = writeQueue.then(async () => {
    const data = await getData();
    const result = mutator(data);
    await storageSet(data);
    return result;
  });
  writeQueue = task.catch(() => {});
  return task;
}
const num = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const clean = (value, max = 120) => String(value ?? '').trim().slice(0, max);
const roundUp = (value, step) => step > 0 ? Math.ceil(value / step) * step : Math.ceil(value);
function getIngredients(data) {
  return data.ingredients.map(i => ({ ...i, unit_cost: i.purchase_price / i.purchase_quantity })).sort((a,b) => a.name.localeCompare(b.name, 'id'));
}
function calculateMenu(menu, data) {
  const ingredients = new Map(getIngredients(data).map(i => [i.id, i]));
  const recipe = (menu.ingredients || []).map(line => {
    const i = ingredients.get(Number(line.ingredient_id));
    return i ? { ingredient_id: i.id, quantity: Number(line.quantity), name: i.name, unit: i.unit, purchase_price: i.purchase_price, purchase_quantity: i.purchase_quantity, unit_cost: i.unit_cost, line_cost: i.unit_cost * Number(line.quantity) } : null;
  }).filter(Boolean).sort((a,b) => a.name.localeCompare(b.name, 'id'));
  const ingredientCost = recipe.reduce((sum, row) => sum + row.line_cost, 0);
  const baseHpp = ingredientCost + num(menu.packaging_cost);
  const settings = data.settings;
  const realHpp = baseHpp * (1 + num(settings.operational_pct) / 100);
  const sellingPrice = num(menu.selling_price);
  const profit = sellingPrice - realHpp;
  const margin = sellingPrice > 0 ? profit / sellingPrice * 100 : 0;
  const marketplaces = [
    { key: 'gofood', label: 'GoFood', fee: num(settings.gofood_fee) },
    { key: 'grabfood', label: 'GrabFood', fee: num(settings.grabfood_fee) },
    { key: 'shopeefood', label: 'ShopeeFood', fee: num(settings.shopeefood_fee) }
  ].map(p => {
    const denominator = 1 - p.fee / 100 - num(settings.target_margin) / 100;
    const recommended = denominator > 0 ? roundUp(realHpp / denominator, num(settings.round_to)) : null;
    const netProfit = recommended == null ? null : recommended * (1 - p.fee / 100) - realHpp;
    return { ...p, recommended, netProfit, netMargin: recommended ? netProfit / recommended * 100 : null };
  });
  const safeDenominator = 1 - num(settings.target_margin) / 100;
  const breakEvenPrice = roundUp(realHpp, num(settings.round_to));
  const safePrice = safeDenominator > 0 ? roundUp(realHpp / safeDenominator, num(settings.round_to)) : null;
  const optimalDenominator = 1 - Math.min(80, num(settings.target_margin) + 20) / 100;
  const optimalPrice = optimalDenominator > 0 ? roundUp(realHpp / optimalDenominator, num(settings.round_to)) : null;
  return { ...menu, recipe, ingredient_cost: Math.round(ingredientCost), base_hpp: Math.round(baseHpp), operational_cost: Math.round(realHpp - baseHpp), real_hpp: Math.round(realHpp), profit: Math.round(profit), margin: Number(margin.toFixed(1)), break_even_price: breakEvenPrice, safe_price: safePrice, optimal_price: optimalPrice, marketplaces };
}
function allMenus(data) { return data.menus.map(m => calculateMenu(m, data)).sort((a,b) => a.name.localeCompare(b.name, 'id')); }
function getBundles(data) {
  const menuMap = new Map(allMenus(data).map(m => [m.id, m]));
  return data.bundles.slice().sort((a,b) => b.id - a.id).map(bundle => {
    const items = bundle.items.map(it => {
      const menu = menuMap.get(Number(it.menu_id));
      return menu ? { menu_id: menu.id, quantity: Number(it.quantity), name: menu.name, selling_price: menu.selling_price, real_hpp: menu.real_hpp } : null;
    }).filter(Boolean);
    const totalPrice = items.reduce((sum, it) => sum + num(it.selling_price) * it.quantity, 0);
    const totalHpp = items.reduce((sum, it) => sum + num(it.real_hpp) * it.quantity, 0);
    const bundlePrice = totalPrice * (1 - num(bundle.discount_pct) / 100);
    const profit = bundlePrice - totalHpp;
    return { ...bundle, items, total_price: Math.round(totalPrice), bundle_price: Math.round(bundlePrice), total_hpp: Math.round(totalHpp), profit: Math.round(profit), margin: bundlePrice ? Number((profit / bundlePrice * 100).toFixed(1)) : 0 };
  });
}
async function api(url, options = {}) {
  const method = String(options.method || 'GET').toUpperCase();
  const path = new URL(url, location.href).pathname;
  let body = {};
  if (options.body) { try { body = JSON.parse(options.body); } catch { throw new Error('Format data tidak valid.'); } }
  const getId = prefix => { const match = path.match(new RegExp(`^${prefix}/(\\d+)$`)); return match ? Number(match[1]) : null; };
  if (method === 'GET' && path === '/api/menus') return allMenus(await getData());
  if (method === 'GET' && path === '/api/ingredients') return getIngredients(await getData());
  if (method === 'GET' && path === '/api/settings') return { ...(await getData()).settings };
  if (method === 'GET' && path === '/api/bundles') return getBundles(await getData());
  if (method === 'PUT' && path === '/api/settings') return updateData(data => {
    const s = body || {};
    data.settings = { id: 1, operational_pct: Math.max(0, Math.min(500, num(s.operational_pct))), target_margin: Math.max(0, Math.min(90, num(s.target_margin, 30))), round_to: Math.max(1, Math.min(100000, num(s.round_to, 500))), gofood_fee: Math.max(0, Math.min(95, num(s.gofood_fee, 20))), grabfood_fee: Math.max(0, Math.min(95, num(s.grabfood_fee, 20))), shopeefood_fee: Math.max(0, Math.min(95, num(s.shopeefood_fee, 20))) };
    return { ...data.settings };
  });
  if (method === 'POST' && path === '/api/ingredients') return updateData(data => {
    const name = clean(body.name), price = num(body.purchase_price, -1), quantity = num(body.purchase_quantity, -1), unit = ['g','ml','pcs'].includes(body.unit) ? body.unit : 'g';
    if (!name || price < 0 || quantity <= 0) throw new Error('Nama, harga beli, dan jumlah pembelian harus diisi dengan benar.');
    if (data.ingredients.some(i => i.name.toLowerCase() === name.toLowerCase())) throw new Error('Nama bahan sudah digunakan.');
    const item = { id: data.nextIds.ingredients++, name, purchase_price: price, purchase_quantity: quantity, unit };
    data.ingredients.push(item); return { ...item, unit_cost: price / quantity };
  });
  const ingredientId = getId('/api/ingredients');
  if (ingredientId && method === 'PUT') return updateData(data => {
    const item = data.ingredients.find(i => i.id === ingredientId);
    const name = clean(body.name), price = num(body.purchase_price, -1), quantity = num(body.purchase_quantity, -1), unit = ['g','ml','pcs'].includes(body.unit) ? body.unit : 'g';
    if (!item) throw new Error('Bahan tidak ditemukan.');
    if (!name || price < 0 || quantity <= 0) throw new Error('Periksa kembali data bahan.');
    if (data.ingredients.some(i => i.id !== ingredientId && i.name.toLowerCase() === name.toLowerCase())) throw new Error('Nama bahan sudah digunakan.');
    Object.assign(item, { name, purchase_price: price, purchase_quantity: quantity, unit });
    return { ...item, unit_cost: price / quantity };
  });
  if (ingredientId && method === 'DELETE') return updateData(data => {
    if (!data.ingredients.some(i => i.id === ingredientId)) throw new Error('Bahan tidak ditemukan.');
    if (data.menus.some(m => (m.ingredients || []).some(r => Number(r.ingredient_id) === ingredientId))) throw new Error('Bahan masih dipakai dalam resep. Hapus dari resep terlebih dahulu.');
    data.ingredients = data.ingredients.filter(i => i.id !== ingredientId); return { ok: true };
  });
  if (method === 'POST' && path === '/api/menus') return updateData(data => {
    const name = clean(body.name), selling = num(body.selling_price, -1), packaging = num(body.packaging_cost, -1);
    if (!name || selling < 0 || packaging < 0) throw new Error('Nama menu, harga jual, dan biaya kemasan wajib valid.');
    const item = { id: data.nextIds.menus++, name, selling_price: selling, packaging_cost: packaging, notes: clean(body.notes, 500), ingredients: Array.isArray(body.ingredients) ? body.ingredients.filter(i => data.ingredients.some(g => g.id === num(i.ingredient_id)) && num(i.quantity) > 0).map(i => ({ ingredient_id: num(i.ingredient_id), quantity: num(i.quantity) })) : [] };
    data.menus.push(item); return calculateMenu(item, data);
  });
  const menuId = getId('/api/menus');
  if (menuId && method === 'PUT') return updateData(data => {
    const item = data.menus.find(m => m.id === menuId);
    const name = clean(body.name), selling = num(body.selling_price, -1), packaging = num(body.packaging_cost, -1);
    if (!item) throw new Error('Menu tidak ditemukan.');
    if (!name || selling < 0 || packaging < 0) throw new Error('Periksa kembali nama menu, harga jual, dan kemasan.');
    Object.assign(item, { name, selling_price: selling, packaging_cost: packaging, notes: clean(body.notes, 500), ingredients: Array.isArray(body.ingredients) ? body.ingredients.filter(i => data.ingredients.some(g => g.id === num(i.ingredient_id)) && num(i.quantity) > 0).map(i => ({ ingredient_id: num(i.ingredient_id), quantity: num(i.quantity) })) : [] });
    return calculateMenu(item, data);
  });
  if (menuId && method === 'DELETE') return updateData(data => {
    if (!data.menus.some(m => m.id === menuId)) throw new Error('Menu tidak ditemukan.');
    data.menus = data.menus.filter(m => m.id !== menuId);
    data.bundles = data.bundles.map(b => ({ ...b, items: b.items.filter(it => Number(it.menu_id) !== menuId) })).filter(b => b.items.length);
    return { ok: true };
  });
  if (method === 'POST' && path === '/api/bundles') return updateData(data => {
    const name = clean(body.name), items = Array.isArray(body.items) ? body.items.filter(i => num(i.menu_id) > 0 && num(i.quantity) > 0) : [];
    if (!name || !items.length) throw new Error('Nama bundling dan minimal satu menu harus diisi.');
    if (items.some(it => !data.menus.some(m => m.id === num(it.menu_id)))) throw new Error('Menu tidak ditemukan.');
    const bundle = { id: data.nextIds.bundles++, name, discount_pct: Math.max(0, Math.min(90, num(body.discount_pct))), items: items.map(i => ({ menu_id: num(i.menu_id), quantity: num(i.quantity) })) };
    data.bundles.push(bundle); return { ok: true };
  });
  const bundleId = getId('/api/bundles');
  if (bundleId && method === 'DELETE') return updateData(data => {
    if (!data.bundles.some(b => b.id === bundleId)) throw new Error('Bundling tidak ditemukan.');
    data.bundles = data.bundles.filter(b => b.id !== bundleId); return { ok: true };
  });
  throw new Error('Permintaan tidak dikenal.');
}
function toast(message) {
  const el = $('#toast'); el.textContent = message; el.classList.add('show');
  clearTimeout(toast.timer); toast.timer = setTimeout(() => el.classList.remove('show'), 2800);
}
function showView(name) {
  $$('.view').forEach(v => v.classList.toggle('active', v.id === `view-${name}`));
  $$('[data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === name));
  const labels = { dashboard: 'Dashboard', menus: 'Daftar Menu', ingredients: 'Bahan Baku', calculator: 'Harga Jual', bundles: 'Bundling', settings: 'Pengaturan' };
  $('#breadcrumbCurrent').textContent = labels[name] || 'Dashboard';
  $('#sidebar').classList.remove('open');
  window.scrollTo({ top: 0, behavior: 'smooth' });
  if (name === 'menus') renderMenus();
  if (name === 'ingredients') renderIngredients();
  if (name === 'calculator') renderCalculator();
  if (name === 'bundles') renderBundles();
}
function openModal(title, eyebrow, html) {
  $('#modalTitle').textContent = title; $('#modalEyebrow').textContent = eyebrow;
  $('#modalBody').innerHTML = html; $('#modalBackdrop').classList.add('open'); $('#modalBackdrop').setAttribute('aria-hidden', 'false');
  setTimeout(() => $('#modalBody input, #modalBody select')?.focus(), 40);
}
function closeModal() {
  $('#modalBackdrop').classList.remove('open'); $('#modalBackdrop').setAttribute('aria-hidden', 'true'); $('#modalBody').innerHTML = '';
}
function emptyState(title, description, action, buttonText) {
  return `<div class="empty-state"><div style="font-size:25px;color:#b8743b">✦</div><b>${esc(title)}</b><p>${esc(description)}</p>${action ? `<button class="btn btn-primary" data-action="${action}">${esc(buttonText || 'Tambah data')}</button>` : ''}</div>`;
}
async function loadAll() {
  try {
    const [menus, ingredients, settings, bundles] = await Promise.all([
      api('/api/menus'), api('/api/ingredients'), api('/api/settings'), api('/api/bundles')
    ]);
    state.menus = menus; state.ingredients = ingredients; state.settings = settings; state.bundles = bundles;
    renderDashboard(); renderMenus(); renderIngredients(); renderCalculator(); renderBundles(); renderSettings();
  } catch (err) { toast(err.message); }
}
function renderDashboard() {
  const menus = state.menus;
  const avg = key => menus.length ? menus.reduce((sum, m) => sum + Number(m[key] || 0), 0) / menus.length : 0;
  $('#metricMenus').textContent = menus.length;
  $('#metricMargin').textContent = `${number(avg('margin'))}%`;
  $('#metricHpp').textContent = rupiah(avg('real_hpp'));
  $('#metricPrice').textContent = rupiah(avg('selling_price'));
  $('#menuCount').textContent = menus.length;
  const alertEl = $('#priceChangeAlert');
  if (alertEl && state.lastPriceChange) {
    const change = state.lastPriceChange;
    const rows = change.changes.length ? change.changes.slice(0, 3).map(row => `<div class="price-change-row"><span>${esc(row.name)} · HPP</span><del>${rupiah(row.oldHpp)}</del><b>→ ${rupiah(row.newHpp)}</b><small>Harga aman ${row.safePrice == null ? '—' : rupiah(row.safePrice)}</small></div>`).join('') : '<p class="price-change-none">Belum ada menu yang memakai bahan ini.</p>';
    alertEl.hidden = false;
    alertEl.innerHTML = `<div class="price-change-head"><div><strong>↗ Harga bahan diperbarui</strong><p>${esc(change.name)}: ${rupiah(change.oldPrice)} → <b>${rupiah(change.newPrice)}</b> per kemasan</p></div><button class="price-change-close" type="button" data-action="dismiss-price-alert" aria-label="Tutup pemberitahuan">×</button></div><div class="price-change-rows">${rows}</div><div class="price-change-foot"><span>${change.changes.length} menu dihitung ulang otomatis</span><button type="button" data-action="go-menus">Lihat menu →</button></div>`;
  } else if (alertEl) { alertEl.hidden = true; alertEl.innerHTML = ''; }
  const list = [...menus].sort((a, b) => b.profit - a.profit).slice(0, 5);
  $('#dashboardMenuList').innerHTML = list.length ? list.map(m => {
    const positive = m.profit >= 0;
    const width = Math.max(3, Math.min(100, m.margin));
    return `<div class="performance-row"><div class="performance-name">${esc(m.name)}<span class="performance-sub">HPP ${rupiah(m.real_hpp)}</span></div><div class="progress-track"><div class="progress-fill" style="width:${width}%"></div></div><div class="performance-profit ${positive ? 'profit-good' : 'profit-bad'}">${rupiah(m.profit)}<small>${number(m.margin)}% margin</small></div></div>`;
  }).join('') : emptyState('Belum ada menu', 'Tambahkan menu dan resep untuk mulai menghitung HPP.', 'new-menu', 'Tambah menu');
}
function marketplaceMini(menu) {
  return menu.marketplaces.map(p => `<div class="market-price"><span>${esc(p.label)} <small>fee ${number(p.fee)}%</small></span><strong>${p.recommended == null ? '—' : rupiah(p.recommended)}</strong></div>`).join('');
}
function renderMenus() {
  const term = ($('#menuSearch')?.value || '').toLowerCase().trim();
  const list = state.menus.filter(m => m.name.toLowerCase().includes(term));
  $('#menuSummary').textContent = `${list.length} dari ${state.menus.length} menu`;
  $('#menuCards').innerHTML = list.length ? list.map(m => {
    const expanded = state.expanded.has(m.id);
    const positive = m.profit >= 0;
    const recipeText = m.recipe.length ? m.recipe.map(r => `<span class="chip">${esc(r.name)} · ${number(r.quantity)} ${esc(r.unit)}</span>`).join('') : '<span class="chip">Belum ada bahan resep</span>';
    const market = m.marketplaces.map(p => `<div class="market-price"><span>${esc(p.label)} <small>fee ${number(p.fee)}%</small></span><strong>${p.recommended == null ? 'Tidak tersedia' : rupiah(p.recommended)}</strong><em>Estimasi harga untuk margin target</em></div>`).join('');
    return `<article class="menu-card"><div class="menu-card-main"><div class="menu-primary"><div class="menu-title">${esc(m.name)}</div><div class="menu-notes">${esc(m.notes || 'Belum ada catatan')}</div></div><div class="data-cell"><small>HPP real</small><strong>${rupiah(m.real_hpp)}</strong><em>Dasar ${rupiah(m.base_hpp)}</em></div><div class="data-cell"><small>Harga jual</small><strong>${rupiah(m.selling_price)}</strong><em>Offline</em></div><div class="data-cell"><small>Profit / porsi</small><strong class="${positive ? 'profit-good' : 'profit-bad'}">${rupiah(m.profit)}</strong><em>${number(m.margin)}% margin</em></div><div class="data-cell"><small>Harga aman</small><strong>${m.safe_price == null ? '—' : rupiah(m.safe_price)}</strong><em>Target ${number(state.settings.target_margin)}%</em></div><div class="menu-actions"><button class="icon-btn" title="Edit menu" data-action="edit-menu" data-id="${m.id}">✎</button><button class="icon-btn" title="Hapus menu" data-action="delete-menu" data-id="${m.id}">⌫</button></div></div><div class="menu-card-details"><div class="recipe-chips">${recipeText}</div><button class="expand-link" data-action="toggle-menu" data-id="${m.id}">${expanded ? 'Tutup rincian ↑' : 'Lihat rincian HPP ↓'}</button></div>${expanded ? `<div class="detail-panel"><div class="detail-columns"><div><h4>Rincian biaya per porsi</h4><div class="detail-line"><span>Biaya bahan</span><b>${rupiah(m.ingredient_cost)}</b></div><div class="detail-line"><span>Kemasan</span><b>${rupiah(m.packaging_cost)}</b></div><div class="detail-line"><span>HPP dasar</span><b>${rupiah(m.base_hpp)}</b></div><div class="detail-line"><span>Biaya operasional (${number(state.settings.operational_pct)}%)</span><b>${rupiah(m.operational_cost)}</b></div><div class="detail-line total"><span>HPP real</span><b>${rupiah(m.real_hpp)}</b></div><div class="detail-line"><span>Harga impas (pembulatan)</span><b>${rupiah(m.break_even_price)}</b></div><div class="detail-line"><span>Harga aman</span><b>${m.safe_price == null ? '—' : rupiah(m.safe_price)}</b></div><div class="detail-line"><span>Harga optimal (+20 poin margin)</span><b>${m.optimal_price == null ? '—' : rupiah(m.optimal_price)}</b></div></div><div><h4>Simulasi harga marketplace</h4><div class="market-list">${market}</div><p class="detail-disclaimer">Harga di atas adalah estimasi berdasarkan fee dan target margin pada pengaturan. Periksa ketentuan biaya aktual masing-masing platform.</p></div></div></div>` : ''}</article>`;
  }).join('') : emptyState(term ? 'Menu tidak ditemukan' : 'Belum ada menu', term ? 'Coba kata kunci lain.' : 'Tambahkan produk pertama untuk menghitung biaya dan harga jual.', term ? '' : 'new-menu', 'Tambah menu');
}
function renderIngredients() {
  const term = ($('#ingredientSearch')?.value || '').toLowerCase().trim();
  const list = state.ingredients.filter(i => i.name.toLowerCase().includes(term));
  $('#ingredientSummary').textContent = `${state.ingredients.length} bahan terdaftar`;
  $('#ingredientRows').innerHTML = list.length ? list.map(i => `<tr><td><strong>${esc(i.name)}</strong></td><td>${rupiah(i.purchase_price)}</td><td>${number(i.purchase_quantity)} <span class="unit-badge">${esc(i.unit)}</span></td><td><strong>${rupiah(i.unit_cost)}</strong> <span class="muted-text">/ ${esc(i.unit)}</span></td><td><div class="table-actions"><button class="icon-btn" title="Edit bahan" data-action="edit-ingredient" data-id="${i.id}">✎</button><button class="icon-btn" title="Hapus bahan" data-action="delete-ingredient" data-id="${i.id}">⌫</button></div></td></tr>`).join('') : `<tr><td colspan="5">${term ? 'Bahan tidak ditemukan.' : 'Belum ada data bahan.'}</td></tr>`;
}
function renderBundles() {
  const list = state.bundles;
  $('#bundleList').innerHTML = list.length ? list.map(b => `<article class="bundle-card"><div class="bundle-title"><div><h3>${esc(b.name)}</h3><p>Diskon ${number(b.discount_pct)}% · ${b.items.length} jenis menu</p></div><span class="bundle-badge">${b.margin >= 25 ? 'Margin sehat' : b.margin >= 0 ? 'Perlu dicermati' : 'Rugi'}</span></div><div class="bundle-items">${b.items.map(i => `<div class="bundle-item"><span>${esc(i.name)} × ${i.quantity}</span><strong>${rupiah(i.real_hpp * i.quantity)}</strong></div>`).join('')}</div><div class="bundle-totals"><div><small>Harga normal</small><strong>${rupiah(b.total_price)}</strong></div><div><small>Harga bundle</small><strong>${rupiah(b.bundle_price)}</strong></div><div><small>HPP total</small><strong>${rupiah(b.total_hpp)}</strong></div></div><div class="bundle-bottom"><div><span>Profit paket</span><strong class="${b.profit >= 0 ? 'bundle-profit' : 'bundle-danger'}">${rupiah(b.profit)}</strong><small>Margin ${number(b.margin)}%</small></div><button class="icon-btn" data-action="delete-bundle" data-id="${b.id}" title="Hapus bundling">⌫</button></div></article>`).join('') : emptyState('Belum ada bundling', 'Buat paket dari beberapa menu dan simulasikan diskonnya.', 'new-bundle', 'Buat bundling');
}
function renderCalculator() {
  const select = $('#calculatorMenuSelect');
  if (!select) return;
  const previous = select.value;
  select.innerHTML = state.menus.length
    ? state.menus.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('')
    : '<option value="">Belum ada menu</option>';
  if (state.menus.some(m => String(m.id) === previous)) select.value = previous;
  const menu = state.menus.find(m => String(m.id) === select.value) || state.menus[0];
  if (!menu) {
    $('#calculatorSummary').innerHTML = emptyState('Belum ada menu untuk dihitung', 'Tambahkan menu dan resep terlebih dahulu agar rekomendasi harga dapat dibuat.', 'new-menu', 'Tambah menu');
    $('#calculatorRecommendations').innerHTML = '';
    $('#calculatorPlatforms').innerHTML = '';
    return;
  }
  const summary = [
    ['HPP real', rupiah(menu.real_hpp)],
    ['Harga offline', rupiah(menu.selling_price)],
    ['Profit / porsi', rupiah(menu.profit)],
    ['Margin sekarang', `${number(menu.margin)}%`]
  ];
  $('#calculatorSummary').innerHTML = summary.map(([label, value]) => `<div class="calc-stat"><small>${label}</small><strong>${value}</strong></div>`).join('');
  $('#calculatorRecommendations').innerHTML = `
    <article class="recommendation-card warning"><small>⚠ Harga minimal (impas)</small><strong>${rupiah(menu.break_even_price)}</strong><p>Menutup HPP real, belum memberi target keuntungan.</p></article>
    <article class="recommendation-card safe"><small>● Harga aman · margin ${number(state.settings.target_margin)}%</small><strong>${menu.safe_price == null ? '—' : rupiah(menu.safe_price)}</strong><p>Rekomendasi untuk penjualan offline.</p></article>
    <article class="recommendation-card optimal"><small>↗ Harga optimal · margin lebih tinggi</small><strong>${menu.optimal_price == null ? '—' : rupiah(menu.optimal_price)}</strong><p>Simulasi target margin +20 poin.</p></article>`;
  const classes = { GoFood: 'go', GrabFood: 'grab', ShopeeFood: 'shopee' };
  const initials = { GoFood: 'G', GrabFood: 'g', ShopeeFood: 'S' };
  $('#calculatorPlatforms').innerHTML = menu.marketplaces.map(p => `<article class="market-platform-card"><span class="platform-brand ${classes[p.label] || ''}">${initials[p.label] || '•'}</span><small>${esc(p.label)} · Fee ${number(p.fee)}%</small><strong>${p.recommended == null ? '—' : rupiah(p.recommended)}</strong><em>Profit bersih estimasi ${p.netProfit == null ? '—' : rupiah(p.netProfit)}</em></article>`).join('');
}
function renderSettings() {
  if (!state.settings) return;
  $('#operationalPct').value = state.settings.operational_pct;
  $('#targetMargin').value = state.settings.target_margin;
  $('#roundTo').value = state.settings.round_to;
  $('#gofoodFee').value = state.settings.gofood_fee;
  $('#grabfoodFee').value = state.settings.grabfood_fee;
  $('#shopeefoodFee').value = state.settings.shopeefood_fee;
}
function ingredientOptions(selected = '') {
  return `<option value="">Pilih bahan</option>` + state.ingredients.map(i => `<option value="${i.id}" ${String(i.id) === String(selected) ? 'selected' : ''}>${esc(i.name)} (${esc(i.unit)})</option>`).join('');
}
function recipeLine(item = {}) {
  return `<div class="recipe-line"><select class="recipe-ingredient" aria-label="Bahan resep">${ingredientOptions(item.ingredient_id || '')}</select><input class="recipe-quantity" type="number" min="0.001" step="any" placeholder="Qty" value="${item.quantity ?? ''}" aria-label="Jumlah bahan" /><button type="button" class="remove-recipe" aria-label="Hapus bahan">×</button></div>`;
}
function openIngredientForm(item = null) {
  const editing = !!item;
  openModal(editing ? 'Edit bahan baku' : 'Tambah bahan baku', 'MASTER BAHAN', `<form id="ingredientForm"><div class="form-grid"><div class="form-field full"><label for="ingredientName">Nama bahan</label><input id="ingredientName" name="name" required maxlength="120" placeholder="Contoh: Ayam fillet" value="${esc(item?.name || '')}" /></div><div class="form-field"><label for="purchasePrice">Harga beli (Rp)</label><input id="purchasePrice" name="purchase_price" type="number" min="0" step="1" required placeholder="45000" value="${item?.purchase_price ?? ''}" /></div><div class="form-field"><label for="purchaseQuantity">Jumlah dalam kemasan</label><input id="purchaseQuantity" name="purchase_quantity" type="number" min="0.001" step="any" required placeholder="1000" value="${item?.purchase_quantity ?? ''}" /></div><div class="form-field"><label for="ingredientUnit">Satuan</label><select id="ingredientUnit" name="unit"><option value="g" ${item?.unit === 'g' ? 'selected' : ''}>Gram (g)</option><option value="ml" ${item?.unit === 'ml' ? 'selected' : ''}>Mililiter (ml)</option><option value="pcs" ${item?.unit === 'pcs' ? 'selected' : ''}>Pieces (pcs)</option></select><div class="form-help">Satuan ini dipakai saat memasukkan jumlah bahan ke resep.</div></div></div><div class="modal-actions"><button type="button" class="btn btn-outline" data-action="close-modal">Batal</button><button class="btn btn-primary" type="submit">${editing ? 'Simpan perubahan' : 'Simpan bahan'}</button></div></form>`);
  $('#ingredientForm').addEventListener('submit', async e => {
    e.preventDefault(); const form = Object.fromEntries(new FormData(e.currentTarget).entries());
    form.purchase_price = Number(form.purchase_price); form.purchase_quantity = Number(form.purchase_quantity);
    try {
      const oldUnitCost = editing ? Number(item.unit_cost) : null;
      const previousMenus = editing ? new Map(state.menus.filter(m => m.recipe.some(r => r.ingredient_id === item.id)).map(m => [m.id, { name: m.name, real_hpp: m.real_hpp }])) : new Map();
      await api(editing ? `/api/ingredients/${item.id}` : '/api/ingredients', { method: editing ? 'PUT' : 'POST', body: JSON.stringify(form) });
      closeModal(); await loadAll();
      if (editing && oldUnitCost !== null && oldUnitCost !== form.purchase_price / form.purchase_quantity) {
        const newUnitCost = form.purchase_price / form.purchase_quantity;
        const changes = state.menus.filter(m => previousMenus.has(m.id)).map(m => ({ name: m.name, oldHpp: previousMenus.get(m.id).real_hpp, newHpp: m.real_hpp, safePrice: m.safe_price }));
        state.lastPriceChange = { name: form.name, oldPrice: Number(item.purchase_price), newPrice: form.purchase_price, unit: form.unit, changes };
        renderDashboard();
        toast(`Harga ${form.name} diperbarui. ${changes.length} menu dihitung ulang otomatis.`);
      } else {
        toast(editing ? 'Data bahan diperbarui.' : 'Bahan berhasil ditambahkan.');
      }
    } catch (err) { toast(err.message); }
  });
}
function openMenuForm(menu = null) {
  if (!state.ingredients.length) { toast('Tambahkan data bahan terlebih dahulu.'); openIngredientForm(); return; }
  const editing = !!menu;
  const initialRows = menu?.recipe?.length ? menu.recipe.map(r => ({ ingredient_id: r.ingredient_id, quantity: r.quantity })) : [{}, {}];
  openModal(editing ? 'Edit menu & resep' : 'Tambah menu baru', 'PRODUK & HPP', `<form id="menuForm"><div class="form-grid"><div class="form-field full"><label for="menuName">Nama menu</label><input id="menuName" name="name" maxlength="120" required placeholder="Contoh: Rice bowl ayam" value="${esc(menu?.name || '')}" /></div><div class="form-field"><label for="menuPrice">Harga jual offline (Rp)</label><input id="menuPrice" name="selling_price" type="number" min="0" step="1" required placeholder="18000" value="${menu?.selling_price ?? ''}" /></div><div class="form-field"><label for="menuPackaging">Biaya kemasan / porsi (Rp)</label><input id="menuPackaging" name="packaging_cost" type="number" min="0" step="1" required placeholder="1200" value="${menu?.packaging_cost ?? 0}" /></div><div class="form-field full"><label for="menuNotes">Catatan (opsional)</label><textarea id="menuNotes" name="notes" maxlength="500" placeholder="Catatan menu atau resep...">${esc(menu?.notes || '')}</textarea></div></div><div class="recipe-editor"><div class="recipe-editor-head"><strong>Komposisi resep per porsi</strong><span class="muted-text">${initialRows.length} baris</span></div><div id="recipeLines">${initialRows.map(recipeLine).join('')}</div><button class="add-line" type="button" id="addRecipeLine">＋ Tambah bahan resep</button><div class="recipe-summary"><span>Biaya bahan terpilih (estimasi)</span><strong id="recipeCostPreview">Rp0</strong></div><p class="form-help">Jumlah resep harus memakai satuan bahan yang sama. Contoh: ayam dibeli per 1.000 g dan resep memakai 120 g.</p></div><div class="modal-actions"><button type="button" class="btn btn-outline" data-action="close-modal">Batal</button><button class="btn btn-primary" type="submit">${editing ? 'Simpan perubahan' : 'Simpan menu'}</button></div></form>`);
  const lines = $('#recipeLines');
  const updatePreview = () => {
    let total = 0;
    $$('.recipe-line', lines).forEach(row => {
      const id = Number($('.recipe-ingredient', row).value), qty = Number($('.recipe-quantity', row).value || 0);
      const ing = state.ingredients.find(i => i.id === id); if (ing && qty > 0) total += Number(ing.unit_cost) * qty;
    });
    $('#recipeCostPreview').textContent = rupiah(total);
  };
  $('#addRecipeLine').addEventListener('click', () => { lines.insertAdjacentHTML('beforeend', recipeLine()); updatePreview(); });
  lines.addEventListener('input', updatePreview); lines.addEventListener('change', updatePreview);
  lines.addEventListener('click', e => { if (e.target.classList.contains('remove-recipe')) { e.target.closest('.recipe-line').remove(); updatePreview(); } });
  updatePreview();
  $('#menuForm').addEventListener('submit', async e => {
    e.preventDefault();
    const form = Object.fromEntries(new FormData(e.currentTarget).entries());
    form.selling_price = Number(form.selling_price); form.packaging_cost = Number(form.packaging_cost);
    const recipeTotals = new Map();
    $$('.recipe-line', lines).forEach(row => { const ingredient_id = Number($('.recipe-ingredient', row).value), quantity = Number($('.recipe-quantity', row).value); if (ingredient_id && quantity > 0) recipeTotals.set(ingredient_id, (recipeTotals.get(ingredient_id) || 0) + quantity); });
    form.ingredients = [...recipeTotals].map(([ingredient_id, quantity]) => ({ ingredient_id, quantity }));
    try {
      await api(editing ? `/api/menus/${menu.id}` : '/api/menus', { method: editing ? 'PUT' : 'POST', body: JSON.stringify(form) });
      closeModal(); await loadAll(); toast(editing ? 'Menu berhasil diperbarui.' : 'Menu berhasil ditambahkan.');
    } catch (err) { toast(err.message); }
  });
}
function openBundleForm() {
  if (!state.menus.length) { toast('Tambahkan menu terlebih dahulu sebelum membuat bundling.'); showView('menus'); return; }
  openModal('Buat bundling baru', 'PAKET & PROMO', `<form id="bundleForm"><div class="form-grid"><div class="form-field full"><label for="bundleName">Nama bundling</label><input id="bundleName" name="name" required maxlength="120" placeholder="Contoh: Paket Hemat Berdua" /></div><div class="form-field"><label for="bundleDiscount">Diskon (%)</label><input id="bundleDiscount" name="discount_pct" type="number" min="0" max="90" step="0.1" value="10" required /></div></div><div class="recipe-editor"><div class="recipe-editor-head"><strong>Menu dalam paket</strong><span class="muted-text">Jumlah per menu</span></div><div id="bundleLines"><div class="bundle-line"><select class="bundle-menu">${state.menus.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}</select><input class="bundle-quantity" type="number" min="1" step="1" value="1" aria-label="Jumlah menu"/><button type="button" class="remove-bundle" aria-label="Hapus menu">×</button></div></div><button class="add-line" type="button" id="addBundleLine">＋ Tambah menu</button></div><div class="modal-actions"><button type="button" class="btn btn-outline" data-action="close-modal">Batal</button><button class="btn btn-primary" type="submit">Simpan bundling</button></div></form>`);
  const lines = $('#bundleLines');
  const options = state.menus.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('');
  $('#addBundleLine').addEventListener('click', () => lines.insertAdjacentHTML('beforeend', `<div class="bundle-line"><select class="bundle-menu">${options}</select><input class="bundle-quantity" type="number" min="1" step="1" value="1" aria-label="Jumlah menu"/><button type="button" class="remove-bundle" aria-label="Hapus menu">×</button></div>`));
  lines.addEventListener('click', e => { if (e.target.classList.contains('remove-bundle')) e.target.closest('.bundle-line').remove(); });
  $('#bundleForm').addEventListener('submit', async e => {
    e.preventDefault(); const form = new FormData(e.currentTarget);
    const bundleTotals = new Map();
    $$('.bundle-line', lines).forEach(row => { const menu_id = Number($('.bundle-menu', row).value), quantity = Number($('.bundle-quantity', row).value); if (menu_id && quantity > 0) bundleTotals.set(menu_id, (bundleTotals.get(menu_id) || 0) + quantity); });
    const items = [...bundleTotals].map(([menu_id, quantity]) => ({ menu_id, quantity }));
    try {
      await api('/api/bundles', { method: 'POST', body: JSON.stringify({ name: $('#bundleName').value, discount_pct: Number($('#bundleDiscount').value), items }) });
      closeModal(); await loadAll(); toast('Bundling berhasil dibuat.');
    } catch (err) { toast(err.message); }
  });
}

async function handleAction(action, id) {
  const itemId = Number(id);
  if (action === 'new-menu') return openMenuForm();
  if (action === 'new-ingredient') return openIngredientForm();
  if (action === 'new-bundle') return openBundleForm();
  if (action === 'close-modal') return closeModal();
  if (action === 'go-menus') return showView('menus');
  if (action === 'go-calculator') return showView('calculator');
  if (action === 'go-bundles') return showView('bundles');
  if (action === 'dismiss-price-alert') { state.lastPriceChange = null; return renderDashboard(); }
  if (action === 'toggle-menu') { state.expanded.has(itemId) ? state.expanded.delete(itemId) : state.expanded.add(itemId); return renderMenus(); }
  if (action === 'edit-menu') return openMenuForm(state.menus.find(m => m.id === itemId));
  if (action === 'edit-ingredient') return openIngredientForm(state.ingredients.find(i => i.id === itemId));
  if (action === 'delete-menu') {
    const m = state.menus.find(x => x.id === itemId); if (!m || !confirm(`Hapus menu "${m.name}"?`)) return;
    try { await api(`/api/menus/${itemId}`, { method: 'DELETE' }); await loadAll(); toast('Menu dihapus.'); } catch (err) { toast(err.message); }
  }
  if (action === 'delete-ingredient') {
    const i = state.ingredients.find(x => x.id === itemId); if (!i || !confirm(`Hapus bahan "${i.name}"? Bahan yang masih dipakai resep tidak dapat dihapus.`)) return;
    try { await api(`/api/ingredients/${itemId}`, { method: 'DELETE' }); await loadAll(); toast('Bahan dihapus.'); } catch (err) { toast(err.message); }
  }
  if (action === 'delete-bundle') {
    const b = state.bundles.find(x => x.id === itemId); if (!b || !confirm(`Hapus bundling "${b.name}"?`)) return;
    try { await api(`/api/bundles/${itemId}`, { method: 'DELETE' }); await loadAll(); toast('Bundling dihapus.'); } catch (err) { toast(err.message); }
  }
}

document.addEventListener('click', e => {
  const nav = e.target.closest('[data-view]');
  if (nav) return showView(nav.dataset.view);
  const actionEl = e.target.closest('[data-action]');
  if (actionEl) handleAction(actionEl.dataset.action, actionEl.dataset.id);
});
$('#modalClose').addEventListener('click', closeModal);
$('#modalBackdrop').addEventListener('click', e => { if (e.target === $('#modalBackdrop')) closeModal(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });
$('#mobileMenu').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
$('#menuSearch').addEventListener('input', renderMenus);
$('#ingredientSearch').addEventListener('input', renderIngredients);
$('#calculatorMenuSelect')?.addEventListener('change', renderCalculator);
const todayLabel = $('#todayLabel'); if (todayLabel) todayLabel.textContent = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
$('#settingsForm').addEventListener('submit', async e => {
  e.preventDefault(); const form = Object.fromEntries(new FormData(e.currentTarget).entries());
  for (const key of Object.keys(form)) form[key] = Number(form[key]);
  try { state.settings = await api('/api/settings', { method: 'PUT', body: JSON.stringify(form) }); await loadAll(); $('#settingsStatus').textContent = 'Pengaturan berhasil disimpan.'; toast('Pengaturan diperbarui.'); }
  catch (err) { toast(err.message); }
});

// Download a portable backup. Keep a copy outside the app in case Safari data is cleared.
function downloadFile(filename, contents, mime) {
  const blob = new Blob([contents], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = filename; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
async function exportBackup() {
  const data = await getData();
  const backup = { app: 'Sweet Choco', version: 1, exported_at: new Date().toISOString(), data };
  downloadFile(`cadangan-sweet-choco-${new Date().toISOString().slice(0,10)}.json`, JSON.stringify(backup, null, 2), 'application/json');
  toast('Cadangan data berhasil dibuat. Simpan file JSON di tempat aman.');
}
async function importBackup(file) {
  const text = await file.text();
  const parsed = JSON.parse(text);
  const data = ['Sweet Choco', 'UsahaKalku'].includes(parsed?.app) ? parsed.data : parsed;
  if (!data || data.version !== 1 || !Array.isArray(data.ingredients) || !Array.isArray(data.menus) || !data.settings || !Array.isArray(data.bundles)) {
    throw new Error('File cadangan tidak dikenali atau formatnya tidak sesuai.');
  }
  if (!confirm('Pulihkan cadangan? Semua data Sweet Choco yang saat ini ada di perangkat akan diganti dengan data dari file ini.')) return;
  const normalized = {
    version: 1,
    nextIds: data.nextIds || {
      ingredients: Math.max(0, ...data.ingredients.map(x => Number(x.id) || 0)) + 1,
      menus: Math.max(0, ...data.menus.map(x => Number(x.id) || 0)) + 1,
      bundles: Math.max(0, ...data.bundles.map(x => Number(x.id) || 0)) + 1
    },
    settings: data.settings,
    ingredients: data.ingredients,
    menus: data.menus,
    bundles: data.bundles
  };
  await storageSet(normalized);
  dataPromise = Promise.resolve(normalized);
  await loadAll();
  toast('Cadangan berhasil dipulihkan.');
}
function exportCsv() {
  const fields = ['Nama Menu','HPP Bahan','Kemasan','Biaya Operasional','HPP Real','Harga Offline','Profit','Margin (%)','Harga GoFood','Harga GrabFood','Harga ShopeeFood'];
  const quote = value => `"${String(value ?? '').replace(/"/g, '""')}"`;
  const rows = state.menus.map(m => [m.name,m.ingredient_cost,m.packaging_cost,m.operational_cost,m.real_hpp,m.selling_price,m.profit,m.margin,...m.marketplaces.map(p => p.recommended ?? '')]);
  downloadFile('sweet-choco-laporan.csv', '\uFEFF' + [fields,...rows].map(row => row.map(quote).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
}
$('#exportCsv')?.addEventListener('click', exportCsv);
$('#backupExport')?.addEventListener('click', exportBackup);
$('#backupImport')?.addEventListener('click', () => $('#backupFile')?.click());
$('#backupFile')?.addEventListener('change', async e => {
  const file = e.target.files?.[0]; if (!file) return;
  try { await importBackup(file); } catch (error) { toast(error.message || 'Gagal membaca file cadangan.'); }
  e.target.value = '';
});

loadAll();

// Cache the app shell so the PWA can start without a network connection after first visit.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
(function setupInstallHelp() {
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  const dismissed = sessionStorage.getItem('sweet-choco-install-dismissed') === '1';
  const panel = document.getElementById('installHelp');
  if (!panel || !isIOS || isStandalone || dismissed) return;
  panel.hidden = false;
  document.getElementById('installHowTo')?.addEventListener('click', () => {
    alert('Untuk memasang Sweet Choco di iPhone:\n\n1. Buka halaman ini melalui Safari.\n2. Tekan tombol Bagikan (ikon kotak dengan panah ke atas).\n3. Pilih “Tambahkan ke Layar Utama” / “Add to Home Screen”.\n4. Tekan “Tambah”.\n\nIkon Sweet Choco akan muncul di Home Screen.');
  });
  document.getElementById('dismissInstall')?.addEventListener('click', () => { panel.hidden = true; sessionStorage.setItem('sweet-choco-install-dismissed', '1'); });
})();
