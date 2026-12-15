// Veera TV Admin — movie details CMS on admin.veeraplay.in.
// Access is enforced by Supabase row-level security: only verified Firebase
// accounts listed in private.admins can insert, update or delete titles.
import { mountLinkManager, unmountLinkManager, describeExpiry } from '/link-manager.js';
import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js';
import {
  getAuth, onAuthStateChanged, signOut,
  GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult,
  signInWithEmailAndPassword, sendPasswordResetEmail
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';

if (window.top !== window.self) {
  document.documentElement.style.display = 'none';
  throw new Error('framed');
}

/* ========== Config ========== */
const SUPABASE_URL = 'https://jpbgfzslmntmtzvfebiw.supabase.co';
const SUPABASE_KEY = 'sb_publishable_OtV3sstVzcZzA75BEEyFxw_80kJIzDG';
const COLUMNS = [
  'id', 'title', 'video_url', 'banner_url', 'poster_url', 'title_png_url', 'category', 'badge', 'rating', 'year',
  'duration', 'certification', 'languages', 'genres', 'description', 'is_featured', 'sort_order',
  'is_published', 'created_at', 'updated_at'
].join(',');
let trailerColumnAvailable = false;
const selectedColumns = () => COLUMNS + (trailerColumnAvailable ? ',trailer_url' : '');

// Firebase web config is public by design. Sign-in pages run on
// veeraplay.in (its Worker proxies /__/auth), so Google shows that name.
const firebaseConfig = {
  apiKey: 'AIzaSyDhDJH_dedmaJ4dGna4r7ptfEONa-m3IrI',
  authDomain: /(^|\.)veeraplay\.in$/.test(location.hostname) ? 'veeraplay.in' : 'veeratv.firebaseapp.com',
  projectId: 'veeratv',
  storageBucket: 'veeratv.firebasestorage.app',
  messagingSenderId: '239559609890',
  appId: '1:239559609890:web:afee5184919e720b71847b'
};
const auth = getAuth(initializeApp(firebaseConfig));
const google = new GoogleAuthProvider();
google.setCustomParameters({ prompt: 'select_account' });

/* ========== Helpers ========== */
const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = (v) => String(v ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
const icon = (name) => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;

// "BIOGRAPHY" -> "Biography"; short acronyms such as MCU stay as they are.
function catLabel(c) {
  const str = String(c || '').trim();
  if (/[a-z]/.test(str) || str.replace(/[^A-Z]/g, '').length <= 3) return str;
  return str.replace(/[A-Z][A-Z']+/g, (w) => w.charAt(0) + w.slice(1).toLowerCase());
}
function splitCats(value) {
  return [...new Set(String(value || '').split(',').map((c) => c.trim().toUpperCase()).filter(Boolean))];
}
const categoriesOf = (t) => splitCats(t.category);

function isHttpsUrl(value) {
  if (/\s/.test(value)) return false;
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && !u.username && !u.password && !!u.hostname;
  } catch { return false; }
}

/* ========== Screens ========== */
const screens = { boot: $('boot-screen'), signin: $('signin-screen'), denied: $('denied-screen'), app: $('app') };
function show(name) {
  Object.entries(screens).forEach(([key, el]) => { el.hidden = key !== name; });
}
function showBoot(text, retry = false) {
  $('boot-text').textContent = text;
  $('boot-retry').hidden = !retry;
  show('boot');
}

/* ========== Toasts ========== */
function toast(message, kind = 'ok') {
  const el = document.createElement('div');
  el.className = 'toast' + (kind === 'error' ? ' error' : '');
  el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  el.textContent = message;
  $('toasts').appendChild(el);
  setTimeout(() => {
    el.classList.add('leaving');
    setTimeout(() => el.remove(), 220);
  }, kind === 'error' ? 5200 : 3200);
}

/* ========== Supabase Data API ========== */
class ApiError extends Error {
  constructor(message, status = 0, code = '') { super(message); this.status = status; this.code = code; }
}
function friendlyError(status, data) {
  const code = data && data.code;
  if (status === 401 || code === 'PGRST301' || code === 'PGRST303') return 'Your session expired. Sign in again.';
  if (status === 403 || code === '42501') return "This account isn't allowed to change movies.";
  if (code === '23514') return 'Some details are not in the right format. Check the links and the title.';
  if (code === '23505') return 'Another movie already uses these details.';
  if (status >= 500) return 'The database had a problem. Try again in a minute.';
  return 'Something went wrong. Try again.';
}
async function api(path, { method = 'GET', body, prefer } = {}, attempt = 0) {
  const user = auth.currentUser;
  if (!user) throw new ApiError('Your session ended. Sign in again.', 401);
  const token = await user.getIdToken(attempt > 0);
  const headers = { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + token, Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (prefer) headers.Prefer = prefer;
  let res;
  try {
    res = await fetch(SUPABASE_URL + path, {
      method, headers, cache: 'no-store',
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  } catch {
    throw new ApiError("Can't reach the database. Check your internet connection and try again.");
  }
  if (res.status === 401 && attempt === 0) return api(path, { method, body, prefer }, 1);
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) throw new ApiError(friendlyError(res.status, data), res.status, data && data.code);
  return data;
}

/* ========== Sign-in ========== */
const AUTH_ERRORS = {
  'auth/invalid-email': 'That email address is not valid.',
  'auth/invalid-credential': 'Wrong email or password.',
  'auth/wrong-password': 'Wrong email or password.',
  'auth/user-not-found': 'No account with this email.',
  'auth/too-many-requests': 'Too many attempts. Wait a moment and try again.',
  'auth/network-request-failed': 'Network error. Check your connection and try again.',
  'auth/popup-closed-by-user': 'Google sign-in was closed before it finished.',
  'auth/cancelled-popup-request': 'Google sign-in was cancelled.',
  'auth/unauthorized-domain': 'admin.veeraplay.in is not authorised in Firebase yet. Add it under Authentication → Settings → Authorized domains.',
  'auth/operation-not-allowed': 'This sign-in method is not turned on in Firebase.'
};
const authError = (err) => AUTH_ERRORS[err && err.code] || 'Sign-in failed. Please try again.';
const signinStatus = $('signin-status');
function setSigninStatus(text, ok = false) {
  signinStatus.textContent = text;
  signinStatus.classList.toggle('ok', ok);
}
function setSigninBusy(on) {
  ['google-btn', 'email-btn', 'forgot-btn'].forEach((id) => { $(id).disabled = on; });
}

$('google-btn').addEventListener('click', async () => {
  setSigninStatus('');
  setSigninBusy(true);
  try {
    await signInWithPopup(auth, google);
  } catch (err) {
    if (err.code === 'auth/popup-blocked' || err.code === 'auth/operation-not-supported-in-this-environment') {
      await signInWithRedirect(auth, google);
      return;
    }
    setSigninStatus(authError(err));
  }
  setSigninBusy(false);
});

$('email-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = $('email');
  const password = $('password');
  email.value = email.value.trim();
  if (!email.checkValidity() || !password.value) {
    setSigninStatus('Enter your email address and password.');
    return;
  }
  setSigninStatus('');
  setSigninBusy(true);
  try {
    await signInWithEmailAndPassword(auth, email.value, password.value);
  } catch (err) {
    setSigninStatus(authError(err));
  }
  setSigninBusy(false);
});

$('forgot-btn').addEventListener('click', async () => {
  const email = $('email');
  email.value = email.value.trim();
  if (!email.value || !email.checkValidity()) {
    setSigninStatus('Type your email address first, then choose "Forgot password?".');
    email.focus();
    return;
  }
  setSigninBusy(true);
  try {
    await sendPasswordResetEmail(auth, email.value);
    setSigninStatus('Reset link sent. Check your inbox.', true);
  } catch (err) {
    setSigninStatus(authError(err));
  }
  setSigninBusy(false);
});

$('switch-account-btn').addEventListener('click', () => signOut(auth));
$('boot-retry').addEventListener('click', () => checkAccess(auth.currentUser));

getRedirectResult(auth).catch((err) => setSigninStatus(authError(err)));

async function checkAccess(user) {
  if (!user) {
    stopApp();
    setSigninStatus('');
    show('signin');
    return;
  }
  showBoot('Checking your access…');
  try {
    const allowed = await api('/rest/v1/rpc/am_i_admin', { method: 'POST', body: {} });
    if (allowed === true) startApp(user);
    else {
      stopApp();
      $('denied-email').textContent = user.email || 'this account';
      show('denied');
    }
  } catch (err) {
    showBoot(err.message, true);
  }
}
onAuthStateChanged(auth, checkAccess);

/* ========== App state ========== */
const state = {
  titles: [],
  filter: 'all',
  category: '',
  sort: 'order',
  query: '',
  loadedAt: 0,
  loading: false,
  started: false
};
const listEl = $('list');
const byId = (id) => state.titles.find((t) => t.id === id);

function startApp(user) {
  const email = user.email || '';
  $('account-btn').textContent = (email || user.displayName || 'A').trim().charAt(0).toUpperCase();
  $('account-email').textContent = email ? `Signed in as ${email}` : 'Signed in';
  show('app');
  const linkRoute = location.pathname === '/link-manager' || location.pathname === '/link-manager/';
  $('movies-main').hidden = linkRoute;
  $('link-manager').hidden = !linkRoute;
  $('search').closest('label').hidden = linkRoute;
  $('add-btn').hidden = linkRoute;
  if (linkRoute) {
    mountLinkManager(async () => {
      const rows = [];
      // Read all rows in stable ID order, respecting the server's row limit.
      for (let offset = 0;;) {
        if (auth.currentUser?.uid !== user.uid) throw new Error('Session ended.');
        const page = await api('/rest/v1/titles?select=id,title,video_url&order=id.asc&limit=500&offset=' + offset);
        if (!Array.isArray(page)) throw new Error('Could not read video links.');
        if (!page.length) break;
        rows.push(...page);
        offset += page.length;
      }
      return rows;
    });
    return;
  }
  if (!state.started) {
    state.started = true;
    loadTitles();
  }
}
function stopApp() {
  unmountLinkManager();
  state.started = false;
  state.titles = [];
  state.loadedAt = 0;
  if ($('editor').open) $('editor').close();
  if ($('confirm').open) $('confirm').close();
}

async function loadTitles() {
  if (state.loading) return;
  state.loading = true;
  $('refresh-btn').disabled = true;
  if (!state.titles.length) renderSkeleton();
  try {
    let rows;
    try {
      rows = await api(`/rest/v1/titles?select=${COLUMNS},trailer_url&order=sort_order.asc,id.asc`);
      trailerColumnAvailable = true;
    } catch (err) {
      if (!['42703','PGRST204'].includes(err.code)) throw err;
      // The admin CMS remains usable before the optional migration is applied.
      rows = await api(`/rest/v1/titles?select=${COLUMNS}&order=sort_order.asc,id.asc`);
      trailerColumnAvailable = false;
    }
    state.titles = Array.isArray(rows) ? rows : [];
    state.loadedAt = Date.now();
    renderCategoryFilter();
    render();
  } catch (err) {
    if (state.titles.length) toast(err.message, 'error');
    else renderLoadError(err.message);
  } finally {
    state.loading = false;
    $('refresh-btn').disabled = false;
  }
}

/* ========== Rendering ========== */
function renderSkeleton() {
  listEl.innerHTML = Array.from({ length: 6 }, () => '<div class="skeleton-row"></div>').join('');
}
function renderLoadError(message) {
  listEl.innerHTML = `
    <div class="empty load-error">
      <h2>Movies didn't load</h2>
      <p>${esc(message)}</p>
      <button class="btn btn-ghost" type="button" data-retry>${icon('refresh')}<span>Try again</span></button>
    </div>`;
}

function counts() {
  const c = { all: 0, published: 0, hidden: 0, featured: 0, noposter: 0 };
  state.titles.forEach((t) => {
    c.all += 1;
    if (t.is_published) c.published += 1; else c.hidden += 1;
    if (t.is_featured) c.featured += 1;
    if (!t.poster_url) c.noposter += 1;
  });
  return c;
}

function visibleTitles() {
  const words = norm(state.query).split(/\s+/).filter(Boolean);
  const list = state.titles.filter((t) => {
    if (state.filter === 'published' && !t.is_published) return false;
    if (state.filter === 'hidden' && t.is_published) return false;
    if (state.filter === 'featured' && !t.is_featured) return false;
    if (state.filter === 'noposter' && t.poster_url) return false;
    if (state.category && !categoriesOf(t).includes(state.category)) return false;
    if (words.length) {
      const hay = norm([t.title, t.category, t.genres, t.languages, t.year].join(' '));
      if (!words.every((w) => hay.includes(w))) return false;
    }
    return true;
  });
  const byOrder = (a, b) => (a.sort_order - b.sort_order) || (a.id - b.id);
  const sorters = {
    order: byOrder,
    title: (a, b) => a.title.localeCompare(b.title, 'en', { sensitivity: 'base' }),
    year: (a, b) => (Number(b.year) || 0) - (Number(a.year) || 0) || byOrder(a, b),
    updated: (a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || ''))
  };
  return list.sort(sorters[state.sort] || byOrder);
}

function rowHTML(t) {
  const title = esc(t.title);
  const thumb = t.poster_url
    ? `<img src="${esc(t.poster_url)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`
    : icon('image');
  const meta = [
    categoriesOf(t).map(catLabel).join(', '),
    t.languages ? catLabel(t.languages) : '',
    t.duration || ''
  ].filter(Boolean).map((m) => `<span>${esc(m)}</span>`).join('');
  return `
    <div class="row" data-id="${t.id}">
      <div class="thumb">${thumb}</div>
      <div class="row-main">
        <div class="row-title"><span>${title}</span>${t.is_published ? '' : '<b class="pill">Hidden</b>'}${t.poster_url ? '' : '<b class="pill warn">No poster</b>'}</div>
        <div class="row-meta">${meta || '<span>No category yet</span>'}</div>
      </div>
      <div class="cell year${t.year ? '' : ' muted'}">${esc(t.year || '—')}</div>
      <div class="cell rating${t.rating ? '' : ' muted'}">${esc(t.rating || '—')}</div>
      <div class="cell order">${esc(t.sort_order)}</div>
      <div class="toggles">
        <label><span class="cell-label">Banner</span><input type="checkbox" class="switch" data-toggle="is_featured" ${t.is_featured ? 'checked' : ''} aria-label="Show ${title} in the home banner"></label>
        <label><span class="cell-label">On site</span><input type="checkbox" class="switch" data-toggle="is_published" ${t.is_published ? 'checked' : ''} aria-label="Show ${title} on veeraplay.in"></label>
      </div>
      <div class="actions">
        <button class="icon-btn" type="button" data-edit aria-label="Edit ${title}">${icon('edit')}</button>
        <button class="icon-btn danger" type="button" data-delete aria-label="Delete ${title}">${icon('trash')}</button>
      </div>
    </div>`;
}

function render() {
  const c = counts();
  document.querySelectorAll('[data-count]').forEach((el) => { el.textContent = c[el.dataset.count]; });
  const list = visibleTitles();
  if (!state.titles.length) {
    listEl.innerHTML = `
      <div class="empty">
        <h2>No movies yet</h2>
        <p>Add the first movie and it shows up on veeraplay.in.</p>
        <button class="btn btn-primary" type="button" data-new>${icon('plus')}<span>Add movie</span></button>
      </div>`;
    return;
  }
  if (!list.length) {
    listEl.innerHTML = `
      <div class="empty">
        <h2>No movies match</h2>
        <p>Try another search, category or tab.</p>
        <button class="btn btn-ghost" type="button" data-clear-filters>Show all movies</button>
      </div>`;
    return;
  }
  listEl.innerHTML = list.map(rowHTML).join('');
}

function renderCategoryFilter() {
  const select = $('category-filter');
  const current = state.category;
  const freq = new Map();
  state.titles.forEach((t) => categoriesOf(t).forEach((c) => freq.set(c, (freq.get(c) || 0) + 1)));
  const cats = [...freq.keys()].sort((a, b) => catLabel(a).localeCompare(catLabel(b)));
  select.innerHTML = '<option value="">All categories</option>' +
    cats.map((c) => `<option value="${esc(c)}">${esc(catLabel(c))} (${freq.get(c)})</option>`).join('');
  state.category = cats.includes(current) ? current : '';
  select.value = state.category;
}

/* ========== List interactions ========== */
document.querySelectorAll('#filter-tabs [data-filter]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.filter = btn.dataset.filter;
    document.querySelectorAll('#filter-tabs [data-filter]').forEach((b) => b.setAttribute('aria-selected', String(b === btn)));
    render();
  });
});
$('category-filter').addEventListener('change', (e) => { state.category = e.target.value; render(); });
$('sort').addEventListener('change', (e) => { state.sort = e.target.value; render(); });
let searchTimer = 0;
$('search').addEventListener('input', (e) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { state.query = e.target.value.slice(0, 80); render(); }, 120);
});
$('search').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (e.target.value) { e.target.value = ''; state.query = ''; render(); }
    else e.target.blur();
  }
});
$('refresh-btn').addEventListener('click', () => loadTitles());
$('add-btn').addEventListener('click', () => openEditor(null));

// Broken poster links show the placeholder instead of a broken image.
listEl.addEventListener('error', (e) => {
  if (e.target.tagName === 'IMG' && e.target.parentElement.classList.contains('thumb')) {
    e.target.parentElement.innerHTML = icon('image');
  }
}, true);

listEl.addEventListener('click', (e) => {
  if (e.target.closest('[data-retry]')) { loadTitles(); return; }
  if (e.target.closest('[data-new]')) { openEditor(null); return; }
  if (e.target.closest('[data-clear-filters]')) { clearFilters(); return; }
  const row = e.target.closest('.row');
  if (!row) return;
  const item = byId(Number(row.dataset.id));
  if (!item) return;
  if (e.target.closest('[data-edit]')) openEditor(item);
  else if (e.target.closest('[data-delete]')) deleteTitle(item);
});

listEl.addEventListener('change', async (e) => {
  const input = e.target.closest('input[data-toggle]');
  if (!input) return;
  const row = input.closest('.row');
  const item = byId(Number(row.dataset.id));
  if (!item) return;
  const field = input.dataset.toggle;
  const value = input.checked;
  input.disabled = true;
  row.classList.add('saving');
  try {
    const saved = await patchTitle(item.id, { [field]: value });
    Object.assign(item, saved);
    const name = `"${item.title}"`;
    toast(field === 'is_published'
      ? (value ? `${name} is on veeraplay.in now` : `${name} is hidden from viewers`)
      : (value ? `${name} added to the home banner` : `${name} removed from the home banner`));
    render();
    const again = listEl.querySelector(`.row[data-id="${item.id}"] input[data-toggle="${field}"]`);
    if (again) again.focus();
  } catch (err) {
    input.checked = !value;
    input.disabled = false;
    row.classList.remove('saving');
    toast(err.message, 'error');
  }
});

function clearFilters() {
  state.filter = 'all';
  state.category = '';
  state.query = '';
  $('search').value = '';
  $('category-filter').value = '';
  document.querySelectorAll('#filter-tabs [data-filter]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.filter === 'all')));
  render();
}

/* ========== Data writes ========== */
async function patchTitle(id, changes) {
  const rows = await api(`/rest/v1/titles?id=eq.${encodeURIComponent(id)}&select=${selectedColumns()}`, {
    method: 'PATCH', body: changes, prefer: 'return=representation'
  });
  if (!Array.isArray(rows) || !rows.length) throw new ApiError("That movie wasn't changed. It may have been deleted — refresh the list.", 404);
  return rows[0];
}
async function insertTitle(values) {
  const rows = await api(`/rest/v1/titles?select=${selectedColumns()}`, { method: 'POST', body: values, prefer: 'return=representation' });
  if (!Array.isArray(rows) || !rows.length) throw new ApiError("The movie wasn't added. Try again.");
  return rows[0];
}
async function removeTitle(id) {
  const rows = await api(`/rest/v1/titles?id=eq.${encodeURIComponent(id)}&select=id`, { method: 'DELETE', prefer: 'return=representation' });
  if (!Array.isArray(rows) || !rows.length) throw new ApiError("That movie wasn't deleted. It may already be gone — refresh the list.", 404);
}

async function deleteTitle(item) {
  const ok = await confirmDialog({
    title: `Delete "${item.title}"?`,
    text: 'It disappears from veeraplay.in for everyone. This cannot be undone.',
    yes: 'Delete movie',
    no: 'Keep movie'
  });
  if (!ok) return false;
  try {
    await removeTitle(item.id);
    state.titles = state.titles.filter((t) => t.id !== item.id);
    renderCategoryFilter();
    render();
    toast(`"${item.title}" deleted`);
    return true;
  } catch (err) {
    toast(err.message, 'error');
    return false;
  }
}

/* ========== Confirm dialog ========== */
function confirmDialog({ title, text, yes, no = 'Cancel' }) {
  const dlg = $('confirm');
  $('confirm-title').textContent = title;
  $('confirm-text').textContent = text;
  $('confirm-yes').textContent = yes;
  $('confirm-no').textContent = no;
  return new Promise((resolve) => {
    const done = (value) => {
      $('confirm-yes').removeEventListener('click', onYes);
      $('confirm-no').removeEventListener('click', onNo);
      dlg.removeEventListener('cancel', onNo);
      if (dlg.open) dlg.close();
      resolve(value);
    };
    const onYes = () => done(true);
    const onNo = (e) => { if (e) e.preventDefault(); done(false); };
    $('confirm-yes').addEventListener('click', onYes);
    $('confirm-no').addEventListener('click', onNo);
    dlg.addEventListener('cancel', onNo);
    dlg.showModal();
    $('confirm-no').focus();
  });
}

/* ========== Editor ========== */
const editor = $('editor');
const form = $('editor-form');
const F = form.elements;
const TEXT_FIELDS = ['title', 'year', 'duration', 'rating', 'certification', 'languages', 'badge', 'category', 'genres', 'description', 'poster_url', 'banner_url', 'title_png_url', 'video_url', 'trailer_url'];
const URL_FIELDS = ['poster_url', 'banner_url', 'title_png_url'];
let editing = null;
let dirty = false;
let saving = false;

function openEditor(item) {
  editing = item;
  dirty = false;
  form.reset();
  clearErrors();
  $('form-error').textContent = '';
  TEXT_FIELDS.forEach((name) => { F[name].value = item ? (item[name] ?? '') : ''; });
  updateVideoExpiry();
  $('trailer-help').textContent = trailerColumnAvailable
    ? 'Use a separate authorized direct HTTPS trailer. Featured movies preview it muted on the home banner. Leave empty for the image fallback.'
    : 'Trailer storage is not ready. Apply the Supabase trailer_url migration and refresh the movie list before saving a trailer.';
  F.is_published.checked = item ? !!item.is_published : true;
  F.is_featured.checked = item ? !!item.is_featured : false;
  const nextOrder = state.titles.reduce((m, t) => Math.max(m, Number(t.sort_order) || 0), 0) + 1;
  F.sort_order.value = item ? item.sort_order : nextOrder;
  $('editor-title').textContent = item ? `Edit ${item.title}` : 'Add movie';
  $('save-btn').textContent = item ? 'Save changes' : 'Add movie';
  $('delete-btn').hidden = !item;
  $('rename-hint').hidden = true;
  updateDescCount();
  renderCatSuggestions();
  URL_FIELDS.forEach(updatePreview);
  editor.showModal();
  editor.querySelector('.drawer-body').scrollTop = 0;
  F.title.focus();
}

async function closeEditor() {
  if (saving) return;
  if (dirty) {
    const discard = await confirmDialog({
      title: 'Discard your changes?',
      text: "The changes you made to this movie haven't been saved.",
      yes: 'Discard changes',
      no: 'Keep editing'
    });
    if (!discard) return;
  }
  dirty = false;
  editor.close();
}
$('editor-close').addEventListener('click', closeEditor);
$('cancel-btn').addEventListener('click', closeEditor);
editor.addEventListener('cancel', (e) => { e.preventDefault(); closeEditor(); });

const previewTimers = {};
form.addEventListener('input', (e) => {
  const name = e.target.name;
  if (!name) return;
  dirty = true;
  const field = e.target.closest('.field');
  if (field) clearFieldError(field);
  if (name === 'video_url') updateVideoExpiry();
  if (name === 'description') updateDescCount();
  if (name === 'category') syncCatPressed();
  if (name === 'title' && editing) $('rename-hint').hidden = F.title.value.trim() === editing.title;
  if (URL_FIELDS.includes(name)) {
    clearTimeout(previewTimers[name]);
    previewTimers[name] = setTimeout(() => updatePreview(name), 350);
  }
});
form.addEventListener('change', (e) => { if (e.target.name) dirty = true; });

function updateVideoExpiry() {
  $('video-expiry-preview').textContent = describeExpiry(F.video_url.value);
}

function updateDescCount() {
  $('desc-count').textContent = `${F.description.value.length} / 2000`;
}

function updatePreview(name) {
  const box = form.querySelector(`[data-art="${name}"] .art-frame`);
  const img = box.querySelector('img');
  const label = box.querySelector('.art-empty');
  const value = F[name].value.trim();
  box.classList.remove('failed');
  img.onload = null;
  img.onerror = null;
  if (!value || !isHttpsUrl(value)) {
    img.hidden = true;
    img.removeAttribute('src');
    label.hidden = false;
    if (value) {
      box.classList.add('failed');
      label.lastChild.textContent = 'Needs an https:// link';
    } else {
      label.lastChild.textContent = label.dataset.text || label.lastChild.textContent;
    }
    return;
  }
  if (!label.dataset.text) label.dataset.text = label.lastChild.textContent;
  img.referrerPolicy = 'no-referrer';
  img.onload = () => { img.hidden = false; label.hidden = true; };
  img.onerror = () => {
    img.hidden = true;
    label.hidden = false;
    box.classList.add('failed');
    label.lastChild.textContent = "Image didn't load";
  };
  label.lastChild.textContent = 'Loading…';
  img.src = value;
}
// Remember each preview's empty-state text before it changes.
form.querySelectorAll('.art-empty').forEach((label) => { label.dataset.text = label.lastChild.textContent; });

function allCategories() {
  const freq = new Map();
  state.titles.forEach((t) => categoriesOf(t).forEach((c) => freq.set(c, (freq.get(c) || 0) + 1)));
  return [...freq.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([c]) => c).slice(0, 24);
}
function renderCatSuggestions() {
  $('cat-suggest').innerHTML = allCategories()
    .map((c) => `<button type="button" data-cat="${esc(c)}" aria-pressed="false">${esc(catLabel(c))}</button>`).join('');
  syncCatPressed();
}
function syncCatPressed() {
  const chosen = splitCats(F.category.value);
  $('cat-suggest').querySelectorAll('[data-cat]').forEach((b) => b.setAttribute('aria-pressed', String(chosen.includes(b.dataset.cat))));
}
$('cat-suggest').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-cat]');
  if (!btn) return;
  const chosen = splitCats(F.category.value);
  const cat = btn.dataset.cat;
  const next = chosen.includes(cat) ? chosen.filter((c) => c !== cat) : [...chosen, cat];
  F.category.value = next.join(', ');
  dirty = true;
  syncCatPressed();
});

function clearErrors() {
  form.querySelectorAll('.field.invalid').forEach(clearFieldError);
}
function clearFieldError(field) {
  field.classList.remove('invalid');
  const err = field.querySelector('.err');
  if (err) err.remove();
  const input = field.querySelector('input, textarea');
  if (input) input.removeAttribute('aria-invalid');
}
function setFieldError(name, message) {
  const input = F[name];
  const field = input.closest('.field');
  field.classList.add('invalid');
  input.setAttribute('aria-invalid', 'true');
  const err = document.createElement('span');
  err.className = 'err';
  err.textContent = message;
  field.appendChild(err);
}

function collectForm() {
  const errors = {};
  const text = (name) => F[name].value.trim();
  const orNull = (v) => (v === '' ? null : v);
  const values = {};

  values.title = text('title').replace(/\s+/g, ' ');
  if (!values.title) errors.title = 'Add a title.';
  else {
    const clash = state.titles.find((t) => t.title.toLowerCase() === values.title.toLowerCase() && (!editing || t.id !== editing.id));
    if (clash) errors.title = 'Another movie already has this title.';
  }

  const year = text('year');
  if (year && !(/^\d{4}$/.test(year) && +year >= 1900 && +year <= 2100)) errors.year = 'Use a 4-digit year, like 2024.';
  values.year = orNull(year);

  const rating = text('rating');
  if (rating && !(/^\d{1,2}(\.\d)?$/.test(rating) && +rating <= 10)) errors.rating = 'Use a number from 0 to 10, like 8.4.';
  values.rating = orNull(rating);

  values.duration = orNull(text('duration'));
  values.certification = orNull(text('certification').toUpperCase());
  values.languages = orNull(splitCats(text('languages')).join(', '));
  values.badge = orNull(text('badge'));
  values.category = orNull(splitCats(text('category')).join(', '));
  values.genres = orNull(text('genres'));
  values.description = orNull(text('description'));
  if (values.description && values.description.length > 2000) errors.description = 'Keep the description under 2000 characters.';

  URL_FIELDS.forEach((name) => {
    const v = text(name);
    if (v && !isHttpsUrl(v)) errors[name] = 'Use a full https:// link.';
    values[name] = orNull(v);
  });

  const video = text('video_url');
  // Preserve an existing URL unless the admin explicitly changes it.
  if (!editing || video !== String(editing.video_url ?? '').trim()) {
    if (video && (video.length > 16000 || !isHttpsUrl(video))) errors.video_url = 'Use a full HTTPS video link (up to 16000 characters).';
    values.video_url = orNull(video);
  }

  const trailer = text('trailer_url');
  if (!trailerColumnAvailable) {
    if (trailer) errors.trailer_url = 'Create the trailer_url column in Supabase, then refresh the movie list.';
  } else if (!editing || trailer !== String(editing.trailer_url ?? '').trim()) {
    if (trailer && (trailer.length > 16000 || !isHttpsUrl(trailer))) errors.trailer_url = 'Use a full HTTPS trailer link (up to 16000 characters).';
    else if (trailer && trailer === video) errors.trailer_url = 'Use a separate trailer video, not the main video URL.';
    else values.trailer_url = orNull(trailer);
  }

  const order = text('sort_order');
  if (!/^-?\d{1,6}$/.test(order)) errors.sort_order = 'Use a whole number.';
  values.sort_order = Number(order);

  values.is_published = F.is_published.checked;
  values.is_featured = F.is_featured.checked;
  return { values, errors };
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (saving) return;
  clearErrors();
  $('form-error').textContent = '';
  const { values, errors } = collectForm();
  const names = Object.keys(errors);
  if (names.length) {
    names.forEach((n) => setFieldError(n, errors[n]));
    F[names[0]].focus();
    $('form-error').textContent = names.length === 1 ? 'Fix the highlighted field to save.' : `Fix the ${names.length} highlighted fields to save.`;
    return;
  }
  saving = true;
  const saveBtn = $('save-btn');
  const label = saveBtn.textContent;
  saveBtn.disabled = true;
  saveBtn.textContent = 'Saving…';
  try {
    let saved;
    if (editing) {
      saved = await patchTitle(editing.id, values);
      Object.assign(byId(editing.id) || editing, saved);
      toast('Changes saved');
    } else {
      saved = await insertTitle(values);
      state.titles.push(saved);
      toast(`"${saved.title}" added`);
    }
    dirty = false;
    saving = false;
    editor.close();
    renderCategoryFilter();
    render();
  } catch (err) {
    $('form-error').textContent = err.message;
  } finally {
    saving = false;
    saveBtn.disabled = false;
    saveBtn.textContent = label;
  }
});

$('delete-btn').addEventListener('click', async () => {
  if (!editing) return;
  const deleted = await deleteTitle(editing);
  if (deleted) { dirty = false; editor.close(); }
});

/* ========== Account menu ========== */
const accountBtn = $('account-btn');
const accountMenu = $('account-menu');
function setMenu(open) {
  accountMenu.hidden = !open;
  accountBtn.setAttribute('aria-expanded', String(open));
  if (open) accountMenu.querySelector('.menu-item').focus();
}
accountBtn.addEventListener('click', () => setMenu(accountMenu.hidden));
document.addEventListener('click', (e) => {
  if (!accountMenu.hidden && !e.target.closest('.account')) setMenu(false);
});
accountMenu.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { setMenu(false); accountBtn.focus(); }
});
$('signout-btn').addEventListener('click', async () => {
  setMenu(false);
  await signOut(auth);
});

/* ========== Keyboard ========== */
document.addEventListener('keydown', (e) => {
  if (screens.app.hidden || !$('link-manager').hidden || editor.open || $('confirm').open) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const typing = e.target.closest('input, textarea, select, [contenteditable="true"]');
  if (typing) return;
  if (e.key === '/') { e.preventDefault(); $('search').focus(); }
  else if (e.key === 'n' || e.key === 'N') { e.preventDefault(); openEditor(null); }
});

// Pick up edits made elsewhere (another device, Supabase dashboard).
window.addEventListener('focus', () => {
  if (state.started && !editor.open && Date.now() - state.loadedAt > 60000) loadTitles();
});
