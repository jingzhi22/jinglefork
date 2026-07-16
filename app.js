// jinglefork core app logic:
// - reads ?account_name= from the URL
// - fetches/parses the shared dishes.csv from S3, filtered by account_name
// - writes new dishes back via a read-modify-write PUT of the whole CSV
// - wires up the floating board, list panel, and modals

// ---------------------------------------------------------------------
// CONFIG — replace with your bucket's public object URL before deploying.
// The bucket must allow public GET + PUT and have CORS enabled for your
// GitHub Pages origin. See README.md for setup steps.
const CSV_URL = 'https://jinglefork.s3.ap-southeast-1.amazonaws.com/dishes.csv';
const ACCOUNTS_CSV_URL = 'https://jinglefork.s3.ap-southeast-1.amazonaws.com/accounts.csv';
// ---------------------------------------------------------------------

// When running the app off localhost (e.g. `python -m http.server`), read
// from the bundled mock_data CSVs instead of the real S3 bucket, and skip
// writes (there's no backend to persist them to) so local dev never touches
// production data.
const IS_LOCALHOST = ['localhost', '127.0.0.1', ''].includes(window.location.hostname);
const MOCK_CSV_URL = 'mock_data/dishes.csv';
const MOCK_ACCOUNTS_CSV_URL = 'mock_data/accounts.csv';

const CSV_HEADERS = ['account_name', 'dish_id', 'name', 'recipe', 'created_at', 'icon', 'cooked_before'];
const ACCOUNTS_CSV_HEADERS = ['account_name', 'friends_list'];

// `account_name` in the URL selects which board is displayed (e.g. a
// friend's, via a shared link); it defaults to the logged-in account.
function getAccountName() {
  const params = new URLSearchParams(window.location.search);
  return (params.get('account_name') || '').trim();
}

// The logged-in account persists across visits in localStorage, so browsing
// a friend's board (which changes `account_name` in the URL) doesn't log
// you out of your own.
const ACCOUNT_STORAGE_KEY = 'jinglefork_account_name';

function getStoredAccountName() {
  try {
    return (localStorage.getItem(ACCOUNT_STORAGE_KEY) || '').trim();
  } catch (err) {
    return '';
  }
}

function setStoredAccountName(name) {
  try { localStorage.setItem(ACCOUNT_STORAGE_KEY, name); } catch (err) { /* ignore */ }
}

function clearStoredAccountName() {
  try { localStorage.removeItem(ACCOUNT_STORAGE_KEY); } catch (err) { /* ignore */ }
}

// --- Minimal RFC4180-style CSV parse/stringify (handles quotes/commas/newlines) ---

function parseCSV(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1); // strip BOM

  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];

    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else { inQuotes = false; }
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      row.push(field); field = '';
    } else if (c === '\n') {
      row.push(field); field = '';
      rows.push(row); row = [];
    } else if (c === '\r') {
      // skip, \n handles the row break
    } else {
      field += c;
    }
  }
  if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }

  return rows.filter((r) => r.some((f) => f !== ''));
}

function csvEscape(value) {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) return '"' + str.replace(/"/g, '""') + '"';
  return str;
}

function stringifyCSV(rows) {
  return rows.map((r) => r.map(csvEscape).join(',')).join('\r\n') + '\r\n';
}

function rowsToDishes(rows, accountName) {
  if (rows.length === 0) return [];
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const idx = {
    account_name: header.indexOf('account_name'),
    dish_id: header.indexOf('dish_id'),
    name: header.indexOf('name'),
    recipe: header.indexOf('recipe'),
    created_at: header.indexOf('created_at'),
    icon: header.indexOf('icon'),
    cooked_before: header.indexOf('cooked_before'),
  };

  const dishes = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (idx.account_name === -1 || r[idx.account_name] !== accountName) continue;
    dishes.push({
      id: r[idx.dish_id] || `legacy-${i}`,
      name: r[idx.name] || '(untitled dish)',
      recipe: r[idx.recipe] || '',
      created_at: r[idx.created_at] || '',
      icon: idx.icon !== -1 ? (r[idx.icon] || '') : '',
      cooked_before: idx.cooked_before !== -1 ? r[idx.cooked_before] === 'true' : false,
    });
  }
  return dishes;
}

async function fetchAllRows() {
  if (IS_LOCALHOST) {
    const res = await fetch(MOCK_CSV_URL + '?t=' + Date.now(), { cache: 'no-store' });
    if (res.status === 404) return [CSV_HEADERS];
    if (!res.ok) throw new Error(`Failed to fetch mock dishes (${res.status})`);
    const rows = parseCSV(await res.text());
    return rows.length > 0 ? rows : [CSV_HEADERS];
  }
  const res = await fetch(CSV_URL + '?t=' + Date.now(), { cache: 'no-store' });
  if (res.status === 404) return [CSV_HEADERS];
  if (!res.ok) throw new Error(`Failed to fetch dishes (${res.status})`);
  const text = await res.text();
  const rows = parseCSV(text);
  return rows.length > 0 ? rows : [CSV_HEADERS];
}

async function fetchDishes(accountName) {
  const rows = await fetchAllRows();
  return rowsToDishes(rows, accountName);
}

// The accounts CSV can have multiple rows per account (a simple append log),
// so the last matching row wins, mirroring saveDish's upsert semantics.
function rowsToFriends(rows, accountName) {
  if (rows.length === 0) return [];
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const idxAccount = header.indexOf('account_name');
  const idxFriends = header.indexOf('friends_list');
  if (idxAccount === -1 || idxFriends === -1) return [];

  let friendsField = '';
  for (let i = 1; i < rows.length; i++) {
    if (rows[i][idxAccount] === accountName) friendsField = rows[i][idxFriends] || '';
  }

  return friendsField
    .split(';')
    .map((f) => f.trim())
    .filter((f) => f && f !== accountName);
}

async function fetchAllAccountRows() {
  if (IS_LOCALHOST) {
    const res = await fetch(MOCK_ACCOUNTS_CSV_URL + '?t=' + Date.now(), { cache: 'no-store' });
    if (res.status === 404) return [ACCOUNTS_CSV_HEADERS];
    if (!res.ok) throw new Error(`Failed to fetch mock accounts (${res.status})`);
    const rows = parseCSV(await res.text());
    return rows.length > 0 ? rows : [ACCOUNTS_CSV_HEADERS];
  }
  const res = await fetch(ACCOUNTS_CSV_URL + '?t=' + Date.now(), { cache: 'no-store' });
  if (res.status === 404) return [ACCOUNTS_CSV_HEADERS];
  if (!res.ok) throw new Error(`Failed to fetch accounts (${res.status})`);
  const text = await res.text();
  const rows = parseCSV(text);
  return rows.length > 0 ? rows : [ACCOUNTS_CSV_HEADERS];
}

async function fetchFriends(accountName) {
  const rows = await fetchAllAccountRows();
  return rowsToFriends(rows, accountName);
}

// Upserts the account's friends_list row (replacing the last matching row,
// or appending a new one if the account has none yet).
async function saveFriends(accountName, friends) {
  const rows = await fetchAllAccountRows();

  let header = rows[0].map((h) => h.trim().toLowerCase());
  for (const col of ACCOUNTS_CSV_HEADERS) {
    if (!header.includes(col)) {
      rows[0].push(col);
      header.push(col);
    }
  }

  const idxAccount = header.indexOf('account_name');

  const newRow = [accountName, friends.join(';')];

  let existingIndex = -1;
  for (let i = 1; i < rows.length; i++) {
    if (rows[i][idxAccount] === accountName) existingIndex = i;
  }
  if (existingIndex !== -1) rows[existingIndex] = newRow;
  else rows.push(newRow);

  const body = stringifyCSV(rows);

  const res = await fetch(IS_LOCALHOST ? MOCK_ACCOUNTS_CSV_URL : ACCOUNTS_CSV_URL, {
    method: 'PUT',
    headers: { 'Content-Type': 'text/csv' },
    body,
  });
  if (!res.ok) throw new Error(`Failed to save friends (${res.status})`);
}

// Upserts a dish row (matched by account_name + dish_id) so both new dishes
// and edits to an existing dish (e.g. a new icon photo) can be saved.
async function saveDish(accountName, dish) {
  const rows = await fetchAllRows();

  // Migrate older CSVs whose header predates a column in CSV_HEADERS
  // (e.g. 'icon') so lookups by header name don't silently miss data.
  let header = rows[0].map((h) => h.trim().toLowerCase());
  for (const col of CSV_HEADERS) {
    if (!header.includes(col)) {
      rows[0].push(col);
      header.push(col);
    }
  }

  const idxAccount = header.indexOf('account_name');
  const idxDishId = header.indexOf('dish_id');

  const newRow = [accountName, dish.id, dish.name, dish.recipe, dish.created_at, dish.icon || '', dish.cooked_before ? 'true' : 'false'];

  let existingIndex = -1;
  for (let i = 1; i < rows.length; i++) {
    if (rows[i][idxAccount] === accountName && rows[i][idxDishId] === dish.id) {
      existingIndex = i;
      break;
    }
  }
  if (existingIndex !== -1) rows[existingIndex] = newRow;
  else rows.push(newRow);

  const body = stringifyCSV(rows);

  const res = await fetch(IS_LOCALHOST ? MOCK_CSV_URL : CSV_URL, {
    method: 'PUT',
    headers: { 'Content-Type': 'text/csv' },
    body,
  });
  if (!res.ok) throw new Error(`Failed to save dish (${res.status})`);
}

async function deleteDish(accountName, dishId) {
  const rows = await fetchAllRows();
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const idxAccount = header.indexOf('account_name');
  const idxDishId = header.indexOf('dish_id');

  const newRows = [rows[0]];
  for (let i = 1; i < rows.length; i++) {
    if (rows[i][idxAccount] === accountName && rows[i][idxDishId] === dishId) continue;
    newRows.push(rows[i]);
  }

  const body = stringifyCSV(newRows);

  const res = await fetch(IS_LOCALHOST ? MOCK_CSV_URL : CSV_URL, {
    method: 'PUT',
    headers: { 'Content-Type': 'text/csv' },
    body,
  });
  if (!res.ok) throw new Error(`Failed to delete dish (${res.status})`);
}

function makeDishId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

// ---------------------------------------------------------------------
// UI wiring
// ---------------------------------------------------------------------

document.addEventListener('DOMContentLoaded', () => {
  const viewerName = getStoredAccountName();
  const accountName = getAccountName() || viewerName;
  const isReadOnly = !!viewerName && accountName !== viewerName;

  const loginModal = document.getElementById('login-modal');
  const loginForm = document.getElementById('login-form');
  const loginNameInput = document.getElementById('login-name-input');
  const loadingOverlay = document.getElementById('loading-overlay');

  if (!viewerName) {
    loadingOverlay.classList.add('hidden');
    loginModal.classList.remove('hidden');
    loginForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = loginNameInput.value.trim();
      if (!name) return;
      setStoredAccountName(name);
      window.location.reload();
    });
    return;
  }

  const stageEl = document.getElementById('stage');
  const accountBadge = document.getElementById('account-badge');

  const listToggle = document.getElementById('list-toggle');
  const listPanel = document.getElementById('list-panel');
  const listClose = document.getElementById('list-close');
  const dishListEl = document.getElementById('dish-list');

  const cookBtn = document.getElementById('cook-btn');
  const addModal = document.getElementById('add-modal');
  const addClose = document.getElementById('add-close');
  const addForm = document.getElementById('add-form');
  const addStatus = document.getElementById('add-status');
  const saveDishBtn = document.getElementById('save-dish-btn');
  const addPhotoInput = document.getElementById('dish-photo');
  const addIconPreview = document.getElementById('add-icon-preview');

  const detailModal = document.getElementById('detail-modal');
  const detailClose = document.getElementById('detail-close');
  const detailIcon = document.getElementById('detail-icon');
  const detailName = document.getElementById('detail-name');
  const detailRecipe = document.getElementById('detail-recipe');
  const detailEditBtn = document.getElementById('detail-edit-btn');
  const detailDeleteBtn = document.getElementById('detail-delete-btn');
  const detailCookedCheckbox = document.getElementById('detail-cooked-checkbox');

  const addModalTitle = document.getElementById('add-modal-title');

  const introModal = document.getElementById('intro-modal');
  const introClose = document.getElementById('intro-close');
  const introOk = document.getElementById('intro-ok');

  const accountModal = document.getElementById('account-modal');
  const accountClose = document.getElementById('account-close');
  const friendsListEl = document.getElementById('friends-list');
  const addFriendForm = document.getElementById('add-friend-form');
  const addFriendInput = document.getElementById('add-friend-input');
  const addFriendSubmit = document.getElementById('add-friend-submit');
  const logoutBtn = document.getElementById('logout-btn');
  const viewingFriendBanner = document.getElementById('viewing-friend-banner');
  const viewingFriendText = document.getElementById('viewing-friend-text');
  const backToMyBoardBtn = document.getElementById('back-to-my-board-btn');

  let friends = [];

  // Tracks in-flight saveDish()/saveFriends() calls so we can stop the user
  // from navigating away (which aborts the pending fetch) before a save lands.
  let pendingSaves = 0;
  function trackSave(promise) {
    pendingSaves++;
    return promise.finally(() => { pendingSaves--; });
  }

  accountBadge.textContent = isReadOnly ? `👀 ${accountName}'s dishes` : `👤 ${accountName}`;

  function renderFriendsList() {
    friendsListEl.innerHTML = '';
    if (friends.length === 0) {
      friendsListEl.innerHTML = '<div class="empty-list">No friends yet.</div>';
      return;
    }
    for (const friendName of friends) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'friend-row';
      btn.textContent = friendName;
      btn.addEventListener('click', () => {
        const url = new URL(window.location.href);
        url.searchParams.set('account_name', friendName);
        window.location.href = url.toString();
      });
      friendsListEl.appendChild(btn);
    }
  }

  accountBadge.addEventListener('click', () => {
    renderFriendsList();
    if (isReadOnly) {
      viewingFriendBanner.classList.remove('hidden');
      viewingFriendText.textContent = `You're viewing ${accountName}'s board.`;
    } else {
      viewingFriendBanner.classList.add('hidden');
    }
    accountModal.classList.remove('hidden');
  });

  backToMyBoardBtn.addEventListener('click', () => {
    const url = new URL(window.location.href);
    url.searchParams.delete('account_name');
    window.location.href = url.toString();
  });
  accountClose.addEventListener('click', () => accountModal.classList.add('hidden'));
  accountModal.addEventListener('click', (e) => { if (e.target === accountModal) accountModal.classList.add('hidden'); });

  addFriendForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = addFriendInput.value.trim();
    if (!name || name === viewerName || friends.includes(name)) return;

    const prevFriends = friends;
    friends = [...friends, name];
    renderFriendsList();
    addFriendInput.value = '';

    addFriendSubmit.disabled = true;
    try {
      await trackSave(saveFriends(viewerName, friends));
    } catch (err) {
      console.error(err);
      friends = prevFriends;
      renderFriendsList();
      alert(`Couldn't add friend: ${err.message}`);
    } finally {
      addFriendSubmit.disabled = false;
    }
  });

  logoutBtn.addEventListener('click', () => {
    clearStoredAccountName();
    window.location.href = window.location.pathname;
  });

  if (isReadOnly) {
    cookBtn.style.display = 'none';
    detailEditBtn.style.display = 'none';
    detailDeleteBtn.style.display = 'none';
    detailCookedCheckbox.disabled = true;
  }

  const board = new FloatingBoard(stageEl);
  let dishes = [];
  let addIconDataUrl = '';
  let detailDish = null;
  let editingDish = null;

  function openDetail(dish) {
    detailDish = dish;
    detailIcon.innerHTML = '';
    detailIcon.appendChild(makeDishIconEl(dish));
    detailName.textContent = dish.name;
    detailRecipe.textContent = dish.recipe && dish.recipe.trim()
      ? dish.recipe
      : 'No recipe written yet.';
    detailCookedCheckbox.checked = !!dish.cooked_before;
    detailModal.classList.remove('hidden');
  }

  function closeDetail() { detailModal.classList.add('hidden'); }

  function openAddModal(dish) {
    editingDish = dish || null;
    addForm.reset();
    addStatus.textContent = '';
    addStatus.className = 'status-msg';
    addIconDataUrl = dish ? (dish.icon || '') : '';
    addIconPreview.innerHTML = '';
    if (dish) {
      addModalTitle.textContent = 'Edit dish';
      saveDishBtn.textContent = 'Save Changes';
      document.getElementById('dish-name').value = dish.name;
      document.getElementById('dish-recipe').value = dish.recipe || '';
      if (dish.icon) addIconPreview.appendChild(makeDishIconEl({ name: '', icon: dish.icon }));
    } else {
      addModalTitle.textContent = 'What do you want to cook?';
      saveDishBtn.textContent = 'Save Dish';
    }
    addModal.classList.remove('hidden');
  }

  function renderList() {
    dishListEl.innerHTML = '';
    if (dishes.length === 0) {
      dishListEl.innerHTML = '<div class="empty-list">No dishes yet. Tap "I want to cook…" to add one!</div>';
      return;
    }
    for (const dish of dishes) {
      const row = document.createElement('div');
      row.className = 'dish-row';
      row.tabIndex = 0;
      row.appendChild(makeDishIconEl(dish));
      const span = document.createElement('span');
      span.textContent = dish.name;
      row.appendChild(span);
      row.addEventListener('click', () => openDetail(dish));
      row.addEventListener('keydown', (e) => { if (e.key === 'Enter') openDetail(dish); });
      dishListEl.appendChild(row);
    }
  }

  function addDishToUI(dish) {
    dishes.push(dish);
    board.addDish(dish, openDetail);
    renderList();
  }

  async function init() {
    try {
      dishes = await fetchDishes(accountName);
    } catch (err) {
      console.error(err);
      dishListEl.innerHTML = `<div class="empty-list">Couldn't load your dishes. ${err.message}</div>`;
      loadingOverlay.classList.add('hidden');
      return;
    }

    try {
      friends = await fetchFriends(viewerName);
    } catch (err) {
      console.error(err);
      friends = [];
    }

    for (const dish of dishes) board.addDish(dish, openDetail);
    board.start();
    renderList();
    loadingOverlay.classList.add('hidden');

    if (dishes.length === 0) introModal.classList.remove('hidden');
  }

  // list panel
  listToggle.addEventListener('click', () => listPanel.classList.toggle('hidden'));
  listClose.addEventListener('click', () => listPanel.classList.add('hidden'));

  // add dish modal
  cookBtn.addEventListener('click', () => openAddModal());
  addClose.addEventListener('click', () => addModal.classList.add('hidden'));
  addModal.addEventListener('click', (e) => { if (e.target === addModal) addModal.classList.add('hidden'); });

  addPhotoInput.addEventListener('change', async () => {
    const file = addPhotoInput.files && addPhotoInput.files[0];
    if (!file) return;
    try {
      addIconDataUrl = await fileToDishIcon(file);
      addIconPreview.innerHTML = '';
      addIconPreview.appendChild(makeDishIconEl({ name: '', icon: addIconDataUrl }));
    } catch (err) {
      console.error(err);
      addStatus.textContent = `Couldn't use that photo: ${err.message}`;
      addStatus.className = 'status-msg error';
    }
  });

  addForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('dish-name').value.trim();
    const recipe = document.getElementById('dish-recipe').value.trim();
    if (!name) return;

    saveDishBtn.disabled = true;
    addStatus.textContent = 'Saving…';
    addStatus.className = 'status-msg';

    if (editingDish) {
      const dish = editingDish;
      const prevName = dish.name;
      const prevRecipe = dish.recipe;
      const prevIcon = dish.icon;
      dish.name = name;
      dish.recipe = recipe;
      dish.icon = addIconDataUrl;

      detailIcon.innerHTML = '';
      detailIcon.appendChild(makeDishIconEl(dish));
      detailName.textContent = dish.name;
      detailRecipe.textContent = dish.recipe.trim() ? dish.recipe : 'No recipe written yet.';
      board.updateDishLabel(dish);
      board.updateDishIcon(dish);
      renderList();

      try {
        await trackSave(saveDish(accountName, dish));
        addStatus.textContent = 'Saved!';
        addStatus.className = 'status-msg ok';
        setTimeout(() => { addModal.classList.add('hidden'); }, 500);
      } catch (err) {
        console.error(err);
        dish.name = prevName;
        dish.recipe = prevRecipe;
        dish.icon = prevIcon;
        addStatus.textContent = `Couldn't save: ${err.message}`;
        addStatus.className = 'status-msg error';
      } finally {
        saveDishBtn.disabled = false;
      }
      return;
    }

    const dish = { id: makeDishId(), name, recipe, created_at: new Date().toISOString(), icon: addIconDataUrl, cooked_before: false };

    // optimistic UI: show it floating immediately
    addDishToUI(dish);

    try {
      await trackSave(saveDish(accountName, dish));
      addStatus.textContent = 'Saved!';
      addStatus.className = 'status-msg ok';
      setTimeout(() => { addModal.classList.add('hidden'); }, 500);
    } catch (err) {
      console.error(err);
      addStatus.textContent = `Couldn't save to the cloud, but it's on your screen: ${err.message}`;
      addStatus.className = 'status-msg error';
    } finally {
      saveDishBtn.disabled = false;
    }
  });

  // detail modal
  detailClose.addEventListener('click', closeDetail);
  detailModal.addEventListener('click', (e) => { if (e.target === detailModal) closeDetail(); });

  detailCookedCheckbox.addEventListener('change', async () => {
    if (!detailDish) return;
    const dish = detailDish;
    const prevCookedBefore = dish.cooked_before;
    dish.cooked_before = detailCookedCheckbox.checked;

    detailIcon.innerHTML = '';
    detailIcon.appendChild(makeDishIconEl(dish));
    board.updateDishIcon(dish);
    renderList();

    detailCookedCheckbox.disabled = true;
    try {
      await trackSave(saveDish(accountName, dish));
    } catch (err) {
      console.error(err);
      dish.cooked_before = prevCookedBefore;
      detailCookedCheckbox.checked = prevCookedBefore;
      detailIcon.innerHTML = '';
      detailIcon.appendChild(makeDishIconEl(dish));
      board.updateDishIcon(dish);
      renderList();
      alert(`Couldn't save: ${err.message}`);
    } finally {
      detailCookedCheckbox.disabled = false;
    }
  });

  detailEditBtn.addEventListener('click', () => {
    if (!detailDish) return;
    closeDetail();
    openAddModal(detailDish);
  });

  detailDeleteBtn.addEventListener('click', async () => {
    if (!detailDish) return;
    if (!confirm(`Delete "${detailDish.name}"? This can't be undone.`)) return;

    const dish = detailDish;
    detailDeleteBtn.disabled = true;
    try {
      await trackSave(deleteDish(accountName, dish.id));
      dishes = dishes.filter((d) => d.id !== dish.id);
      board.removeDish(dish.id);
      renderList();
      closeDetail();
    } catch (err) {
      console.error(err);
      alert(`Couldn't delete: ${err.message}`);
    } finally {
      detailDeleteBtn.disabled = false;
    }
  });

  // intro modal
  introClose.addEventListener('click', () => introModal.classList.add('hidden'));
  introOk.addEventListener('click', () => introModal.classList.add('hidden'));
  introModal.addEventListener('click', (e) => { if (e.target === introModal) introModal.classList.add('hidden'); });

  init();
});
