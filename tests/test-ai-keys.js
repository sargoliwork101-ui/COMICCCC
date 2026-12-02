'use strict';
// تست نگهبان «امنیت کلیدهای API» در افزونه (نسخهٔ ۳.۳۹).
// چرا: کلید API پول واقعی کاربر است. کلیدها بدون رمزنگاری در حافظهٔ مرورگر ذخیره می‌شوند، پس
// حداقل باید: در فرم دیده نشوند، به لاگ/گزارش نروند، در نشانی درخواست‌ها نباشند، و با یک دکمه
// قابل پاک‌شدن باشند. این فایل همان چهار ضمانت را می‌سنجد.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'extension/src');

let failures = 0;
function check(name, cond, extra) {
  if (cond) console.log('PASS:', name);
  else { failures++; console.log('FAIL:', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}
const pause = () => new Promise((resolve) => setTimeout(resolve, 0));

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { if (entry.name !== 'vendor' && entry.name !== 'assets') walk(full, out); }
    else if (entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

(async () => {
  const api = require('../extension/src/core/ai-translate.js');
  const SECRET = 'sk-live-9f8e7d6c5b4a3210secret';

  // ---------- ۱) پاک‌سازی راز از متن‌ها ----------
  console.log('— پاک‌سازی کلید از متن خطا —');
  check('کلید سبک OpenAI/OpenRouter پاک می‌شود', !api.redactSecrets(`bad key ${SECRET}`).includes(SECRET),
    api.redactSecrets(`bad key ${SECRET}`));
  check('کلید سبک Google (AIza…) پاک می‌شود',
    !api.redactSecrets('AIzaSyD-abcdefghijklmnop1234').includes('AIzaSyD-abcdefghijklmnop1234'));
  check('هدر Bearer پاک می‌شود', !/Bearer\s+abcd1234efgh/.test(api.redactSecrets('Authorization: Bearer abcd1234efgh')));
  check('کلید داخل نشانی (?key=…) فقط با پیشوند می‌ماند',
    api.redactSecrets('GET https://x/y?key=SUPERSECRET&model=a') === 'GET https://x/y?key=•••&model=a',
    api.redactSecrets('GET https://x/y?key=SUPERSECRET&model=a'));
  check('safeError هرگز کلید را برنمی‌گرداند',
    !api.safeError(new Error(`HTTP 500 while sending ${SECRET}`)).includes(SECRET),
    api.safeError(new Error(`HTTP 500 while sending ${SECRET}`)));
  check('maskTail فقط چهار نویسهٔ آخر را نشان می‌دهد',
    api.maskTail(SECRET) === `••••${SECRET.slice(-4)}` && !api.maskTail(SECRET).includes('9f8e7d'),
    api.maskTail(SECRET));

  // ---------- ۲) کلید در نشانی درخواست‌ها نمی‌رود ----------
  console.log('\n— نشانی درخواست سرویس‌ها —');
  const seen = [];
  globalThis.fetch = async (url, options) => {
    seen.push({ url: String(url), headers: (options && options.headers) || {} });
    return { ok: false, status: 401, json: async () => ({}), text: async () => '' };
  };
  for (const provider of Object.keys(api.PROVIDERS)) {
    try {
      await api.translateBatch({
        provider, apiKey: SECRET, model: api.DEFAULT_MODELS[provider],
        entries: [{ id: 'b1', page: 1, text: 'hi' }]
      });
    } catch { /* خطای ۴۰۱ طبیعی است؛ فقط نشانی مهم است */ }
    try {
      await api.testConnection({ provider, apiKey: SECRET, model: api.DEFAULT_MODELS[provider] });
    } catch { /* همین */ }
  }
  check('برای هر چهار سرویس درخواستی فرستاده شد', seen.length >= 8, seen.length);
  check('هیچ نشانی‌ای کلید را در خود ندارد', seen.every((item) => !item.url.includes(SECRET)),
    seen.map((item) => item.url));
  check('کلید در هدرهای احراز هویت یا بدنه است، نه query',
    seen.every((item) => !/[?&](key|api_key|apikey|token)=/i.test(item.url)));

  // ---------- ۳) کلید در فرم دیده نمی‌شود ----------
  console.log('\n— صفحهٔ تنظیمات —');
  const html = fs.readFileSync(path.join(SRC, 'ai-settings/settings.html'), 'utf8');
  const dom = new JSDOM(html, { url: 'chrome-extension://test/src/ai-settings/settings.html', runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  const storeKey = 'gemini_translation_settings_v1';
  const stored = {
    enabled: true, provider: 'openai',
    providers: {
      openai: { model: 'gpt-4o-mini', profiles: [{ id: 'p1', name: 'کار اصلی', apiKey: SECRET }] },
      gemini: { model: 'gemini-flash-latest', profiles: [] },
      openrouter: { model: 'openai/gpt-4o-mini', profiles: [] },
      avalai: { model: 'gpt-6-luna', profiles: [] }
    },
    skill: 'ترجمهٔ روان'
  };
  const calls = { sets: [] };
  window.chrome = { storage: { local: {
    get: async () => ({ [storeKey]: stored }),
    set: async (value) => { calls.sets.push(JSON.parse(JSON.stringify(value))); }
  } } };
  window.fetch = async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{"translations":[]}' } }] }) });
  vm.runInContext(fs.readFileSync(path.join(SRC, 'core/ai-translate.js'), 'utf8'), dom.getInternalVMContext(), { filename: 'ai-translate.js' });
  vm.runInContext(fs.readFileSync(path.join(SRC, 'ai-settings/settings.js'), 'utf8'), dom.getInternalVMContext(), { filename: 'settings.js' });
  await pause();

  const $ = (id) => window.document.getElementById(id);
  const keyInput = () => $('profiles').querySelector('input[type=password]');
  check('خانهٔ کلید پس از بارگذاری خالی است (کلید ذخیره‌شده داخلش نوشته نمی‌شود)', keyInput().value === '', keyInput().value);
  check('متن راهنمای خانهٔ کلید می‌گوید کلید ذخیره شده است', /ذخیره شده/.test(keyInput().placeholder), keyInput().placeholder);
  check('فقط چهار نویسهٔ آخر کلید به‌صورت نشانه دیده می‌شود',
    $('profiles').querySelector('.profile-key-tag').textContent.trim() === `ذخیره‌شده ••••${SECRET.slice(-4)}`,
    $('profiles').querySelector('.profile-key-tag').textContent);
  check('کلید کامل در هیچ‌جای صفحه نوشته نشده است',
    !$('profiles').textContent.includes(SECRET) && !JSON.stringify($('profiles').innerHTML).includes(SECRET));
  check('هشدار «بدون رمزنگاری» و راهنمای پاک‌کردن در صفحه هست',
    !!$('keySafetyNote') && /بدون رمزنگاری/.test($('keySafetyNote').textContent) && /پاک‌کردن همهٔ کلیدها/.test($('keySafetyNote').textContent));

  // ---------- ۴) پاک‌کردن همهٔ کلیدها با تأیید دومرحله‌ای ----------
  console.log('\n— پاک‌کردن کلیدها —');
  const clearBtn = $('clearAllKeys');
  clearBtn.click();
  await pause();
  check('کلیک اول فقط هشدار می‌دهد و چیزی پاک نمی‌کند',
    /دوباره/.test($('settingsStatus').textContent) && calls.sets.every((value) => value[storeKey].providers.openai.profiles[0].apiKey === SECRET));
  clearBtn.click();
  await pause();
  const cleared = calls.sets.at(-1) && calls.sets.at(-1)[storeKey];
  check('کلیک دوم همهٔ کلیدها را از حافظهٔ مرورگر پاک می‌کند',
    !!cleared && Object.values(cleared.providers).every((provider) => provider.profiles.every((profile) => profile.apiKey === '')),
    cleared && Object.fromEntries(Object.entries(cleared.providers).map(([name, provider]) => [name, provider.profiles])));
  check('نام و مدل پروفایل‌ها پس از پاک‌کردن کلید می‌ماند',
    !!cleared && cleared.providers.openai.profiles[0].name === 'کار اصلی' && cleared.providers.openai.model === 'gpt-4o-mini');
  check('پس از پاک‌کردن، نشانهٔ کلید «بدون کلید» می‌شود',
    /بدون کلید/.test($('profiles').querySelector('.profile-key-tag').textContent));
  check('دکمه پس از پایان به حالت اول برمی‌گردد و aria-pressed خاموش است',
    clearBtn.getAttribute('aria-pressed') === 'false' && !clearBtn.classList.contains('armed'));
  clearBtn.click();
  await pause();
  const setsAfterClear = calls.sets.length;
  check('وقتی کلیدی نمانده، دکمه پیام روشن می‌دهد و چیزی ذخیره نمی‌کند',
    /هیچ کلید/.test($('settingsStatus').textContent) && calls.sets.length === setsAfterClear,
    $('settingsStatus').textContent);

  // ---------- ۵) کلید در لاگ‌های کد نمی‌رود ----------
  console.log('\n— نبود کلید در لاگ‌ها —');
  const logLeaks = [];
  for (const file of walk(SRC)) {
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, index) => {
      const trimmed = line.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
      if (!/console\.(log|warn|error|info|debug)/.test(trimmed)) return;
      if (/apiKey|api_key|profiles?|settings|secret|token/i.test(trimmed)) logLeaks.push(`${path.relative(ROOT, file)}:${index + 1}`);
    });
  }
  check('هیچ console ای تنظیمات/کلیدها را چاپ نمی‌کند', logLeaks.length === 0, logLeaks);

  // ---------- ۶) قاعدهٔ Referer سرویس‌های ترجمه را مستثنی نگه می‌دارد ----------
  console.log('\n— نشانی صفحه برای سرویس‌های ترجمه فرستاده نمی‌شود —');
  const viewer = fs.readFileSync(path.join(SRC, 'viewer/viewer.js'), 'utf8');
  const excluded = (viewer.match(/excludedRequestDomains:\s*\[([\s\S]*?)\]/) || [, ''])[1];
  const providerHosts = ['translate.googleapis.com', 'api.mymemory.translated.net',
    'generativelanguage.googleapis.com', 'api.openai.com', 'openrouter.ai', 'api.avalai.ir'];
  check('قاعدهٔ Referer همهٔ سرویس‌های ترجمه را استثنا می‌کند',
    providerHosts.every((host) => excluded.includes(host)),
    providerHosts.filter((host) => !excluded.includes(host)));
  check('قاعدهٔ Referer فقط برای درخواست‌های تصویر اعمال می‌شود',
    /resourceTypes:\s*\['xmlhttprequest'\]/.test(viewer) && /initiatorDomains:\s*\[chrome\.runtime\.id\]/.test(viewer));

  console.log('');
  if (failures) {
    console.log(`${failures} FAILURE(S) — امنیت کلیدهای API یا قاعدهٔ Referer خراب شده است.`);
    process.exit(1);
  }
  assert.ok(true);
  console.log('ALL API KEY SAFETY TESTS PASSED');
})().catch((error) => { console.error('TEST CRASH:', error); process.exit(2); });
