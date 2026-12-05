export const STORAGE_KEY = 'personal-projects:shopping-list:v1';
export const MAX_ITEMS = 500;
export const MAX_NAME_LENGTH = 80;

export function normalizeName(value) {
  if (typeof value !== 'string') throw new Error('물건 이름을 입력해 주세요.');
  const name = value.normalize('NFC').trim();
  if (!name) throw new Error('살 물건을 입력해 주세요.');
  if (name.length > MAX_NAME_LENGTH) throw new Error('물건 이름은 최대 80자까지 입력할 수 있어요.');
  if (/[\u0000-\u001f\u007f]/u.test(name)) throw new Error('물건 이름에는 줄바꿈이나 제어 문자를 사용할 수 없어요.');
  return name;
}

export function validateItems(items) {
  if (!Array.isArray(items) || items.length > MAX_ITEMS) throw new Error('목록 형식이 올바르지 않습니다.');
  const ids = new Set();
  return items.map(item => {
    if (!item || typeof item !== 'object' || typeof item.id !== 'string' ||
        !/^[a-zA-Z0-9-]{1,80}$/u.test(item.id) || ids.has(item.id) ||
        typeof item.purchased !== 'boolean' || typeof item.createdAt !== 'string' ||
        !Number.isFinite(Date.parse(item.createdAt))) {
      throw new Error('목록 항목 형식이 올바르지 않습니다.');
    }
    ids.add(item.id);
    return { id:item.id, name:normalizeName(item.name), purchased:item.purchased, createdAt:item.createdAt };
  });
}

export function decodeList(raw) {
  if (raw === null) return [];
  const data = JSON.parse(raw);
  if (!data || data.version !== 1) throw new Error('지원하지 않는 목록 형식입니다.');
  return validateItems(data.items);
}

export function encodeList(items) {
  return JSON.stringify({ version:1, items:validateItems(items) });
}

export function createItem(value, items, id, createdAt) {
  if (items.length >= MAX_ITEMS) throw new Error('목록은 최대 500개까지 저장할 수 있어요. 먼저 필요 없는 항목을 삭제해 주세요.');
  return validateItems([{ id, name:normalizeName(value), purchased:false, createdAt }])[0];
}

export function loadList(storage) {
  let raw;
  try { raw = storage.getItem(STORAGE_KEY); }
  catch { return { items:[], mode:'unavailable', raw:null }; }
  try { return { items:decodeList(raw), mode:'ready', raw }; }
  catch { return { items:[], mode:'corrupt', raw }; }
}

export function saveList(storage, items) {
  try { storage.setItem(STORAGE_KEY, encodeList(items)); return true; }
  catch { return false; }
}
