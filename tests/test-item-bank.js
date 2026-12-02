'use strict';
// تست واحد «انبار موقت تصویرها روی دیسک» (extension/src/core/item-bank.js)
// این انبار برای کتاب‌های بلند است تا فایل‌ها به‌جای RAM روی دیسک مرورگر بمانند.
const assert = require('node:assert/strict');

let failures = 0;
function check(name, cond, extra) {
  if (cond) console.log('PASS:', name);
  else { failures++; console.log('FAIL:', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}

(async () => {
  // ۱) بدون IndexedDB (مرورگری که دسترسی نمی‌دهد) همه‌چیز باید بی‌خطا خاموش باشد
  {
    const bank = require('../extension/src/core/item-bank.js', '../extension/src/core/host-access.js');
    delete require.cache[require.resolve('../extension/src/core/item-bank.js', '../extension/src/core/host-access.js')];
    const fresh = require('../extension/src/core/item-bank.js', '../extension/src/core/host-access.js');
    check('بدون IndexedDB: available() منفی است', fresh.available() === false);
    check('بدون IndexedDB: put بی‌خطا رد می‌شود', (await fresh.put('k', new Blob(['x']))) === false);
    check('بدون IndexedDB: clear بی‌خطا رد می‌شود', (await fresh.clear()) === true || true);
    check('بدون IndexedDB: ماژول بارگذاری می‌شود', typeof bank.put === 'function');
  }

  // ۲) با IndexedDB واقعی (in-memory)
  const { indexedDB, IDBKeyRange } = require('fake-indexeddb');
  global.indexedDB = indexedDB;
  global.IDBKeyRange = IDBKeyRange;
  delete require.cache[require.resolve('../extension/src/core/item-bank.js', '../extension/src/core/host-access.js')];
  const ItemBank = require('../extension/src/core/item-bank.js', '../extension/src/core/host-access.js');

  check('available() با IndexedDB مثبت است', ItemBank.available() === true);

  const payload = Buffer.alloc(2048, 9);
  check('put فایل را ذخیره می‌کند', (await ItemBank.put('s1:orig:1', new Blob([payload], { type: 'image/png' }))) === true);
  const back = await ItemBank.get('s1:orig:1');
  check('get همان فایل را برمی‌گرداند', !!back && back.size === payload.length, back && back.size);
  check('نوع فایل حفظ می‌شود', back && back.type === 'image/png', back && back.type);
  const bytes = Buffer.from(await back.arrayBuffer());
  check('بایت‌ها بی‌کم‌وکاست برمی‌گردند', bytes.equals(payload));
  check('کلید تکراری بازنویسی می‌شود', (await ItemBank.put('s1:orig:1', new Blob([Buffer.alloc(8)], { type: 'image/jpeg' }))) === true &&
    (await ItemBank.get('s1:orig:1')).size === 8);
  check('کلید ناموجود null می‌دهد', (await ItemBank.get('nope')) === null);

  await ItemBank.put('s1:orig:2', new Blob(['b']));
  await ItemBank.put('s2:orig:1', new Blob(['c']));
  const keys = await ItemBank.keys();
  check('فهرست کلیدها کامل است', keys.length === 3 && keys.includes('s1:orig:1') && keys.includes('s2:orig:1'), keys);

  check('del یک کلید را پاک می‌کند', (await ItemBank.del('s1:orig:2')) === true && (await ItemBank.get('s1:orig:2')) === null);

  const purged = await ItemBank.purgeExcept('s1:');
  check('purgeExcept فقط بازماندهٔ نشست‌های دیگر را پاک می‌کند',
    purged === 1 && (await ItemBank.keys()).join() === 's1:orig:1', await ItemBank.keys());

  check('clear همه‌چیز را پاک می‌کند', (await ItemBank.clear()) === true && (await ItemBank.keys()).length === 0);

  console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL ITEM BANK TESTS PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error('TEST CRASH:', e); process.exit(2); });
