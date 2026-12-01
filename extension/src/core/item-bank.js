// انبار موقت تصویرها روی دیسک مرورگر (IndexedDB).
// چرا: کتاب‌های کمیک می‌توانند صدها یا هزاران صفحه داشته باشند و نگه‌داشتن همهٔ
// فایل‌ها در RAM باعث بسته‌شدن تب پیش‌نمایش می‌شد. این ماژول فقط یک انبار
// کلید/مقدار است؛ سیاست «چه‌وقت روی دیسک برود» در viewer.js است.
(function (root) {
  'use strict';

  const DB_NAME = 'hasaya-item-bank';
  const DB_VERSION = 1;
  const STORE = 'items';
  let dbPromise = null;

  function available() {
    try { return typeof indexedDB !== 'undefined' && !!indexedDB; } catch { return false; }
  }

  function openDatabase() {
    if (!available()) return Promise.reject(new Error('IndexedDB در دسترس نیست'));
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'key' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('IndexedDB باز نشد'));
      request.onblocked = () => reject(new Error('IndexedDB در حال استفاده است'));
    }).catch((error) => { dbPromise = null; throw error; });
    return dbPromise;
  }

  function run(mode, work) {
    return openDatabase().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const store = tx.objectStore(STORE);
      let request;
      try { request = work(store); } catch (error) { reject(error); return; }
      tx.oncomplete = () => resolve(request && 'result' in request ? request.result : undefined);
      tx.onerror = () => reject(tx.error || new Error('ذخیره‌سازی موقت تصویر ناموفق بود'));
      tx.onabort = () => reject(tx.error || new Error('ذخیره‌سازی موقت تصویر لغو شد'));
    }));
  }

  const api = {
    available,
    // هر خطای ذخیره‌سازی «بی‌صدا» به false/null تبدیل می‌شود؛ برنامه در این حالت
    // به رفتار قبلی (نگه‌داشتن فایل در رم) برمی‌گردد و کار کاربر متوقف نمی‌شود.
    put(key, blob) {
      if (!key || !blob) return Promise.resolve(false);
      return run('readwrite', (store) => store.put({ key: String(key), blob, savedAt: Date.now() }))
        .then(() => true)
        .catch(() => false);
    },
    get(key) {
      if (!key) return Promise.resolve(null);
      return run('readonly', (store) => store.get(String(key)))
        .then((row) => (row && row.blob) || null)
        .catch(() => null);
    },
    del(key) {
      if (!key) return Promise.resolve(false);
      return run('readwrite', (store) => store.delete(String(key))).then(() => true).catch(() => false);
    },
    keys() {
      return run('readonly', (store) => store.getAllKeys()).then((keys) => keys || []).catch(() => []);
    },
    // پاک‌کردن همهٔ چیزهایی که به نشست فعلی تعلق ندارند (بازماندهٔ تب‌های قبلی یا بسته‌شده)
    async purgeExcept(sessionPrefix) {
      const prefix = String(sessionPrefix || '');
      const keys = await api.keys();
      let removed = 0;
      for (const key of keys) {
        if (prefix && String(key).startsWith(prefix)) continue;
        if (await api.del(key)) removed++;
      }
      return removed;
    },
    async clear() {
      try { await run('readwrite', (store) => store.clear()); return true; }
      catch { return false; }
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ItemBank = api;
})(typeof window !== 'undefined' ? window : globalThis);
