import { STORAGE_KEY, normalizeName, createItem, loadList, saveList } from './model.js';

const $ = selector => document.querySelector(selector);
let storage;
try { storage = window.localStorage; } catch { storage = null; }
let state = loadList(storage);
let items = state.items;
let filter = 'all';
let unsaved = state.mode === 'unavailable';
let dirty = false;
let rawBackup = state.raw;

function announce(message) { $('#announcement').textContent = message; }
function setError(message = '') {
  $('#input-error').textContent = message;
  $('#item-name').setAttribute('aria-invalid', String(Boolean(message)));
}

function renderStorage() {
  const corrupt = state.mode === 'corrupt';
  $('#storage-warning').hidden = !corrupt && !unsaved;
  $('#retry-save').hidden = corrupt || !unsaved;
  $('#backup-raw').hidden = !corrupt;
  $('#reset-storage').hidden = !corrupt;
  $('#item-name').disabled = corrupt;
  $('#add-form button').disabled = corrupt;
  if (corrupt) {
    $('#storage-message').textContent = '저장된 목록을 읽지 못했어요. 기존 데이터는 보존했습니다. 백업한 뒤 새 목록을 시작할 수 있어요.';
    $('#save-status').textContent = '기존 데이터 확인 필요';
  } else if (unsaved) {
    $('#storage-message').textContent = '브라우저에 목록을 저장하지 못했어요. 현재 목록은 이 창에서만 유지됩니다. 새로고침하거나 닫기 전에 다시 저장해 주세요.';
    $('#save-status').textContent = '저장되지 않은 변경이 있어요';
  } else {
    $('#save-status').textContent = items.length ? '이 브라우저에 저장됨' : '추가한 목록은 자동으로 저장돼요';
  }
}

function persist() {
  unsaved = !saveList(storage, items);
  dirty = unsaved;
  renderStorage();
}

function render() {
  const purchased = items.filter(item => item.purchased).length;
  $('#total-count').textContent = String(items.length);
  $('#pending-count').textContent = String(items.length - purchased);
  $('#all-badge').textContent = String(items.length);
  $('#progress-text').textContent = `${purchased} / ${items.length}`;
  $('#purchase-progress').max = items.length || 1;
  $('#purchase-progress').value = purchased;
  $('#progress-note').textContent = items.length ? (purchased === items.length ? '모두 구매했어요. 수고하셨어요!' : `${items.length - purchased}개만 더 담으면 돼요`) : '목록을 추가하면 시작돼요';
  const visible = items.filter(item => filter === 'all' || (filter === 'purchased' ? item.purchased : !item.purchased));
  const list = $('#shopping-items');
  list.replaceChildren();
  for (const item of visible) {
    const row = document.createElement('li');
    row.className = `shopping-item${item.purchased ? ' purchased' : ''}`;
    row.dataset.id = item.id;
    const label = document.createElement('label');
    label.className = 'item-label';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'item-checkbox';
    checkbox.checked = item.purchased;
    checkbox.setAttribute('aria-label', `${item.name} 구매 완료`);
    const name = document.createElement('span');
    name.className = 'item-name';
    name.textContent = item.name;
    label.append(checkbox, name);
    row.append(label);
    if (item.purchased) {
      const badge = document.createElement('span');
      badge.className = 'purchased-label';
      badge.textContent = '구매 완료';
      row.append(badge);
    }
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'delete-button';
    remove.setAttribute('aria-label', `${item.name} 삭제`);
    remove.title = '물건 삭제';
    // This SVG is a fixed application asset; item names only use textContent.
    remove.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6m4-6v6"/></svg>';
    row.append(remove);
    list.append(row);
  }
  $('#empty-state').hidden = visible.length > 0 || state.mode === 'corrupt';
  const emptyTexts = filter === 'pending' && items.length
    ? ['살 물건을 모두 구매했어요!', '완료한 목록은 구매 완료 탭에서 확인할 수 있어요.']
    : filter === 'purchased'
      ? ['아직 구매 완료한 물건이 없어요', '물건을 구매했다면 목록의 체크박스를 눌러 주세요.']
      : ['오늘은 무엇이 필요한가요?', '살 물건을 하나씩 적어 보세요. 구매한 물건은 체크해서 정리할 수 있어요.'];
  $('#empty-title').textContent = emptyTexts[0];
  $('#empty-description').textContent = emptyTexts[1];
  for (const button of document.querySelectorAll('[data-filter]')) button.setAttribute('aria-pressed', String(button.dataset.filter === filter));
  renderStorage();
}

$('#add-form').addEventListener('submit', event => {
  event.preventDefault();
  if (state.mode === 'corrupt') return;
  const input = $('#item-name');
  try {
    const name = normalizeName(input.value);
    const item = createItem(name, items, crypto.randomUUID(), new Date().toISOString());
    items = [...items, item];
    filter = 'all';
    persist();
    input.value = '';
    setError();
    render();
    announce(`${name} 추가. 전체 ${items.length}개.`);
  } catch (error) { setError(error.message); }
  input.focus();
});

$('#item-name').addEventListener('input', () => setError());
$('#shopping-items').addEventListener('change', event => {
  if (!event.target.matches('.item-checkbox')) return;
  const id = event.target.closest('li').dataset.id;
  const item = items.find(item => item.id === id);
  if (!item) return;
  items = items.map(current => current.id === id ? { ...current, purchased:!current.purchased } : current);
  persist();
  render();
  const retained = Array.from(document.querySelectorAll('.shopping-item')).find(row => row.dataset.id === id);
  (retained?.querySelector('input') ?? document.querySelector(`[data-filter="${filter}"]`)).focus();
  announce(`${item.name} ${item.purchased ? '구매 완료 취소' : '구매 완료'}.`);
});
$('#shopping-items').addEventListener('click', event => {
  const button = event.target.closest('.delete-button');
  if (!button) return;
  const rows = Array.from($('#shopping-items').children);
  const row = button.closest('li');
  const index = rows.indexOf(row);
  const item = items.find(item => item.id === row.dataset.id);
  if (!item) return;
  items = items.filter(current => current.id !== item.id);
  persist();
  render();
  const nextRows = $('#shopping-items').children;
  (nextRows[Math.min(index, nextRows.length - 1)]?.querySelector('.delete-button') ?? $('#item-name')).focus();
  announce(`${item.name} 삭제. 전체 ${items.length}개.`);
});
for (const button of document.querySelectorAll('[data-filter]')) button.addEventListener('click', () => {
  filter = button.dataset.filter;
  render();
});
$('#retry-save').addEventListener('click', () => {
  try { storage = window.localStorage; } catch { storage = null; }
  persist();
  announce(unsaved ? '아직 저장할 수 없어요. 브라우저 저장 설정을 확인해 주세요.' : '목록을 저장했어요.');
});
$('#backup-raw').addEventListener('click', () => {
  const url = URL.createObjectURL(new Blob([rawBackup ?? ''], { type:'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'shopping-list-original-backup.txt';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  announce('기존 데이터 백업 다운로드를 요청했어요. 파일이 저장됐는지 확인해 주세요.');
});
$('#reset-storage').addEventListener('click', () => $('#reset-dialog').showModal());
$('#reset-dialog').addEventListener('close', () => {
  if ($('#reset-dialog').returnValue !== 'reset') return;
  if (!saveList(storage, [])) {
    announce('새 목록을 저장할 수 없어 기존 데이터를 유지했어요.');
    return;
  }
  state = { mode:'ready' };
  items = [];
  rawBackup = null;
  unsaved = false;
  dirty = false;
  render();
  $('#item-name').focus();
  announce('새 목록을 시작했어요.');
});
window.addEventListener('storage', event => {
  if (event.key !== STORAGE_KEY && event.key !== null) return;
  if (event.storageArea !== storage) return;
  if (unsaved) {
    announce('다른 탭에서 목록이 바뀌었어요. 이 창에는 저장하지 못한 변경이 남아 있어 자동으로 바꾸지 않았어요.');
    return;
  }
  state = loadList(storage);
  items = state.items;
  rawBackup = state.raw;
  unsaved = state.mode === 'unavailable';
  render();
  announce('다른 탭의 목록 변경을 반영했어요.');
});
window.addEventListener('beforeunload', event => { if (dirty) { event.preventDefault(); event.returnValue = ''; } });
render();
