// دسترسی به سایت‌ها از core/host-access.js می‌آید؛ اگر در دسترس نبود (مثلاً در تست)، مانع کار نشو.
const hostAccess = window.HostAccess || {
  originsFor: () => [], hostsOf: () => [], missing: async () => [],
  request: async () => true, requestAll: async () => true
};

// A shared, keyboard-accessible confirmation for popup tools and updates.
let popupConfirmationPending = false;
window.extConfirm = (message, options = {}) => {
  if (popupConfirmationPending) return Promise.resolve(false);
  popupConfirmationPending = true;
  const root = document.getElementById('extModal');
  const ok = document.getElementById('extModalOk');
  const cancel = document.getElementById('extModalCancel');
  const previous = document.activeElement;
  document.getElementById('extModalTitle').textContent = options.title || 'تأیید انتخاب ابزار';
  document.getElementById('extModalMsg').textContent = message;
  ok.textContent = options.okText || 'بله، ادامه بده';
  cancel.textContent = options.cancelText || 'انصراف';
  cancel.classList.remove('hidden');
  root.classList.remove('hidden');
  cancel.focus();
  return new Promise(resolve => {
    const finish = approved => {
      root.classList.add('hidden');
      ok.removeEventListener('click', approve);
      cancel.removeEventListener('click', reject);
      root.removeEventListener('click', backdrop);
      document.removeEventListener('keydown', keydown, true);
      popupConfirmationPending = false;
      previous?.focus();
      resolve(approved);
    };
    const approve = () => finish(true);
    const reject = () => finish(false);
    const backdrop = event => { if (event.target === root) reject(); };
    const keydown = event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); reject(); }
      if (event.key === 'Tab') {
        event.preventDefault();
        (document.activeElement === cancel ? ok : cancel).focus();
      }
    };
    ok.addEventListener('click', approve);
    cancel.addEventListener('click', reject);
    root.addEventListener('click', backdrop);
    document.addEventListener('keydown', keydown, true);
  });
};

// Intercept only the three tools; existing execution handlers run after approval.
let approvedPopupTool = null;
for (const [id, label] of [['startBtn', 'شروع و پیش‌نمایش تصاویر'], ['pdfConvertBtn', 'تبدیل PDF به تصویر'], ['translatePageBtn', 'ترجمهٔ همین صفحه']]) {
  const button = document.getElementById(id);
  button?.addEventListener('click', async event => {
    if (approvedPopupTool === button) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (button.disabled || popupConfirmationPending) return;
    if (id === 'startBtn') { openCollectionView(); return; }
    const approved = await window.extConfirm(`شما «${label}» را انتخاب کرده‌اید. مطمئن هستید می‌خواهید ادامه دهید؟`);
    if (!approved || button.disabled) return;
    approvedPopupTool = button;
    try { button.click(); } finally { approvedPopupTool = null; }
  }, true);
}

function openCollectionView() {
  document.getElementById('homeView').classList.add('hidden');
  document.getElementById('collectionView').classList.remove('hidden');
  document.querySelector('#modeSeg .mode-btn').focus();
}
document.getElementById('collectionBack').addEventListener('click', () => {
  document.getElementById('collectionView').classList.add('hidden');
  document.getElementById('homeView').classList.remove('hidden');
  document.getElementById('startBtn').focus();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !popupConfirmationPending && !document.getElementById('collectionView').classList.contains('hidden')) {
    document.getElementById('collectionBack').click();
  }
});
document.getElementById('collectionReview').addEventListener('click', async () => {
  const review = document.getElementById('collectionReview');
  if (review.disabled || popupConfirmationPending) return;
  const labels = {scroll:'اسکرول صفحه', auto:'ورق‌زدن خودکار', manual:'ورق‌زدن دستی'};
  const name = document.getElementById('pdfName').value.trim() || 'HASAYA STUDIO';
  const limit = Number.parseInt(document.getElementById('pageLimit').value, 10);
  const detail = 'جستجوی عمیق: ' + (document.getElementById('deepSearch').checked ? 'روشن' : 'خاموش') +
    (collectMode === 'scroll' ? '' : '\nحداکثر صفحات: ' + (limit > 0 ? limit : 'همهٔ صفحات'));
  const approved = await window.extConfirm(`شروع و پیش‌نمایش تصاویر\nروش: ${labels[collectMode]}\nنام خروجی: ${name}\n${detail}\nمطمئن هستید می‌خواهید شروع کنید؟`);
  if (!approved || startBtn.disabled) return;
  approvedPopupTool = startBtn;
  try { startBtn.click(); } finally { approvedPopupTool = null; }
});

const startBtn = document.getElementById('startBtn');
const pdfConvertBtn = document.getElementById('pdfConvertBtn');
if (pdfConvertBtn) {
  pdfConvertBtn.addEventListener('click', async () => {
    pdfConvertBtn.disabled = true;
    try {
      await chrome.tabs.create({ url: chrome.runtime.getURL('src/viewer/viewer.html?pdfWorkspace=1'), active: true });
    } catch (error) {
      showError('بازکردن فضای تبدیل PDF ناموفق بود: ' + (error && error.message ? error.message : error));
      pdfConvertBtn.disabled = false;
    }
  });
}
const statusBox = document.getElementById('statusBox');
const statusText = document.getElementById('statusText');
// کنترل‌های مخصوص حالت‌های ورق‌زدن (سقف صفحه و انتخابگرهای دستی)؛ مستقل از سایت، فقط بر اساس حالت انتخابی باز می‌شوند
const pagedModeFields = document.getElementById('pagedModeFields');
// جستجوی عمیق برای هر سه روش جمع‌آوری مشترک است.
// The legacy scrollModeFields container now holds the common deep-search setting.
// متن وضعیت (پیشرفت) را بدون نمایش باکس به‌روز می‌کند؛ پیشرفت واقعی روی خود صفحه با پوشش تمام‌صفحه دیده می‌شود
const setStatus = (text) => {
  statusText.innerText = text;
};
// خطاهای فنی مرورگر را به پیام فارسی و قابل‌فهم تبدیل می‌کند تا کاربر بداند چه کند.
const friendlyError = (text) => {
  const message = String(text || '');
  if (/Extension context invalidated/i.test(message)) {
    return 'افزونه تازه‌بارگذاری شده است؛ پنجره را ببندید و دوباره باز کنید.';
  }
  if (/Could not establish connection|message port closed|Receiving end does not exist/i.test(message)) {
    return 'ارتباط با افزونه برقرار نشد؛ پنجره را ببندید و دوباره باز کنید.';
  }
  return message;
};
// باکس فقط برای خطاها و هشدارهایی که کاربر باید ببیند نمایش داده می‌شود
const showError = (text) => {
  statusText.innerText = friendlyError(text);
  statusBox.classList.remove('hidden');
};
const hideStatus = () => {
  statusText.innerText = '';
  statusBox.classList.add('hidden');
};

// ---------- اجازهٔ دسترسی به سایت‌ها (۳.۴۰) ----------
// برای هر سایت تازه یک‌بار می‌پرسیم؛ اگر کاربر «همیشه اجازه بده» را بزند، دیگر پرسیده نمی‌شود.
const siteAccessBar = document.getElementById('siteAccessBar');
let siteAccessPending = [];
const hideSiteAccess = () => { if (siteAccessBar) siteAccessBar.classList.add('hidden'); };
const showSiteAccess = (urls, note = '') => {
  if (!siteAccessBar) return;
  const hosts = hostAccess.hostsOf(hostAccess.originsFor(urls));
  if (!hosts.length) { hideSiteAccess(); return; }
  siteAccessPending = urls;
  document.getElementById('siteAccessText').textContent =
    (note ? note + ' ' : '') + `برای کار با ${hosts.slice(0, 2).join(' و ')}` +
    `${hosts.length > 2 ? ` و ${hosts.length - 2} سایت دیگر` : ''} اجازه لازم است.`;
  siteAccessBar.classList.remove('hidden');
};
const refreshSiteAccess = async () => {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.url || !/^https?:/i.test(tab.url)) { hideSiteAccess(); return; }
    const missing = await hostAccess.missing([tab.url]);
    if (missing.length) showSiteAccess([tab.url]); else hideSiteAccess();
  } catch { hideSiteAccess(); }
};
if (siteAccessBar) {
  document.getElementById('siteAccessGrant').addEventListener('click', async () => {
    const ok = await hostAccess.request(await hostAccess.missing(siteAccessPending));
    if (ok) { hideSiteAccess(); setStatus('اجازهٔ این سایت ثبت شد.'); await refreshSiteAccess(); }
    else showError('اجازه داده نشد. بدون اجازه، دریافت تصویر و ترجمهٔ این سایت ممکن نیست.');
  });
  document.getElementById('siteAccessAll').addEventListener('click', async () => {
    const ok = await hostAccess.requestAll();
    if (ok) { hideSiteAccess(); setStatus('دسترسی به همهٔ سایت‌ها ثبت شد؛ از این به بعد پرسیده نمی‌شود.'); }
    else showError('اجازهٔ کلی داده نشد. هر بار برای سایت تازه یک‌بار می‌پرسیم.');
  });
  // هنگام بازشدن پنجره هیچ درخواستی فرستاده نمی‌شود؛ نوار اجازه فقط وقتی لازم شد ظاهر می‌شود.
}

// اگر صفحهٔ جاری اجازه ندارد، به‌جای خطای گنگ، نوار اجازه را نشان بده.
async function requirePageAccess(url, actionLabel) {
  const missing = await hostAccess.missing([url]);
  if (!missing.length) return true;
  showSiteAccess([url], `برای ${actionLabel}،`);
  showError(`${actionLabel} بدون اجازهٔ این سایت ممکن نیست؛ بالای همین پنجره «اجازه بده» را بزن.`);
  return false;
}

const aiSettingsBtn = document.getElementById('aiSettingsBtn');
if (aiSettingsBtn) {
  aiSettingsBtn.addEventListener('click', async () => {
    aiSettingsBtn.disabled = true;
    try {
      await chrome.tabs.create({ url: chrome.runtime.getURL('src/ai-settings/settings.html'), active: true });
    } catch (error) {
      showError('بازکردن تنظیمات هوش مصنوعی ناموفق بود: ' + (error && error.message ? error.message : error));
      aiSettingsBtn.disabled = false;
    }
  });
}

const sitesBtn = document.getElementById('sitesBtn');
if (sitesBtn) {
  sitesBtn.addEventListener('click', async () => {
    sitesBtn.disabled = true;
    try {
      await chrome.tabs.create({ url: chrome.runtime.getURL('src/permissions/permissions.html'), active: true });
    } catch (error) {
      showError('بازکردن صفحهٔ دسترسی به سایت‌ها ناموفق بود: ' + (error && error.message ? error.message : error));
      sitesBtn.disabled = false;
    }
  });
}

const translatePageBtn = document.getElementById('translatePageBtn');
const PAGE_TRANSLATION_ENGINE_KEY = 'wtpdf_page_translation_engine_v1';
const PAGE_TRANSLATION_SETTINGS_KEY = 'gemini_translation_settings_v1';
const PAGE_FREE_TRANSLATION_ENGINES = [
  ['google', 'فقط Google Translate'], ['mymemory', 'فقط MyMemory']
];
const PAGE_AI_PROVIDERS = {
  gemini: { label: 'Google Gemini', model: 'gemini-flash-latest' },
  openai: { label: 'OpenAI', model: 'gpt-4o-mini' },
  openrouter: { label: 'OpenRouter', model: 'openai/gpt-4o-mini' },
  avalai: { label: 'AvalAI', model: 'gpt-6-luna' }
};
let PAGE_TRANSLATION_ENGINES = new Set(PAGE_FREE_TRANSLATION_ENGINES.map(([value]) => value));
let configuredAiEngines = [];
let pageTranslationEngineValue = 'google';
let pageTranslationPreferencesReady = false;
let pageTranslationBusy = false;

const updatePageTranslationButton = () => {
  if (translatePageBtn) translatePageBtn.disabled = !pageTranslationPreferencesReady || pageTranslationBusy;
};

function configuredPageAiOptions(settings) {
  const providers = settings && settings.providers && typeof settings.providers === 'object' ? settings.providers : {};
  return Object.entries(PAGE_AI_PROVIDERS).flatMap(([provider, info]) => {
    const data = providers[provider] || {};
    let profiles = Array.isArray(data.profiles) ? data.profiles : [];
    const useLegacyGemini = provider === 'gemini' && !profiles.length;
    if (useLegacyGemini) {
      // تنظیمات قدیمی کلید را در سطح بالا نگه می‌داشت؛ اگر فرمت جدید پروفایل خالی دارد،
      // کلید سطح بالا را هم بررسی کن تا Gemini از فهرست نیفتد.
      if (Array.isArray(settings.profiles) && settings.profiles.length) profiles = settings.profiles;
      else if (typeof settings.apiKey === 'string' && settings.apiKey.trim()) profiles = [{ apiKey: settings.apiKey }];
    }
    if (!profiles.some((profile) => String(profile && profile.apiKey || '').trim())) return [];
    let model = String(data.model || (useLegacyGemini ? settings.model : '') || info.model).trim() || info.model;
    if (provider === 'gemini') {
      model = model.replace(/^models\//, '');
      if (model === 'gemini-2.5-flash') model = info.model;
    }
    return [{ value: `ai:${provider}`, label: `${info.label} · ${model} (تنظیم‌شده)`, provider, model }];
  });
}

async function loadPageTranslationPreferences() {
  if (!translatePageBtn) return;
  if (!chrome.storage || !chrome.storage.local || typeof chrome.storage.local.get !== 'function') return;
  const stored = await chrome.storage.local.get([
    PAGE_TRANSLATION_ENGINE_KEY, PAGE_TRANSLATION_SETTINGS_KEY
  ]);
  const settings = stored[PAGE_TRANSLATION_SETTINGS_KEY] || {};
  configuredAiEngines = configuredPageAiOptions(settings);
  const options = [
    ...PAGE_FREE_TRANSLATION_ENGINES.map(([value, label]) => ({ value, label })),
    ...configuredAiEngines
  ];
  PAGE_TRANSLATION_ENGINES = new Set(options.map((option) => option.value));
  const preferred = stored[PAGE_TRANSLATION_ENGINE_KEY];
  const savedDefault = settings.engine === 'google' || settings.engine === 'mymemory' ? settings.engine
    : settings.engine === 'ai' && settings.provider ? `ai:${settings.provider}` : 'google';
  const engine = PAGE_TRANSLATION_ENGINES.has(preferred) ? preferred
    : PAGE_TRANSLATION_ENGINES.has(savedDefault) ? savedDefault : 'google';
  pageTranslationEngineValue = engine;
  if (preferred && preferred !== engine) {
    try { await chrome.storage.local.set({ [PAGE_TRANSLATION_ENGINE_KEY]: engine }); } catch { /* انتخاب امنِ پیش‌فرض در همین پنجره باقی می‌ماند */ }
  }
  pageTranslationPreferencesReady = true;
  updatePageTranslationButton();
}
loadPageTranslationPreferences().catch((error) => {
  showError('تنظیمات ترجمه خوانده نشد: ' + (error && error.message ? error.message : error));
});

if (translatePageBtn) {
  translatePageBtn.disabled = true;
  translatePageBtn.addEventListener('click', async () => {
    if (translatePageBtn.disabled || !pageTranslationPreferencesReady) return;
    pageTranslationBusy = true;
    updatePageTranslationButton();
    hideStatus();
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab || !Number.isInteger(tab.id) || !tab.url) throw new Error('صفحهٔ فعالی برای ترجمه پیدا نشد.');
      const pageUrl = new URL(tab.url);
      const isWebStore = pageUrl.hostname === 'chromewebstore.google.com' ||
        (pageUrl.hostname === 'chrome.google.com' && pageUrl.pathname.startsWith('/webstore'));
      if (!['http:', 'https:'].includes(pageUrl.protocol) || isWebStore) {
        throw new Error('ترجمه فقط روی صفحه‌های وب معمولی انجام می‌شود؛ صفحه‌های داخلی مرورگر و فروشگاه افزونه پشتیبانی نمی‌شوند.');
      }
      if (!(await requirePageAccess(tab.url, 'ترجمهٔ صفحه'))) return;
      const engine = PAGE_TRANSLATION_ENGINES.has(pageTranslationEngineValue) ? pageTranslationEngineValue : 'google';
      try {
        const existingCopy = await chrome.tabs.sendMessage(tab.id, {
          type: 'WTPDF_PAGE_TRANSLATE_OPEN_SELECTION', engine, availableAiEngines: configuredAiEngines
        });
        if (existingCopy && existingCopy.translatedCopy) {
          try { window.close(); } catch { /* popup may already be closing */ }
          return;
        }
      } catch { /* regular page: ask the service worker to duplicate and prepare it */ }
      setStatus('در حال آماده‌کردن کپی صفحه...');
      const result = await chrome.runtime.sendMessage({
        type: 'WTPDF_PAGE_TRANSLATE_CREATE_COPY', tabId: tab.id, engine
      });
      if (!result || !result.ok) throw new Error(result && result.error || 'کپی صفحه برای ترجمه آماده نشد.');
      try { window.close(); } catch { /* duplicate tab is active */ }
    } catch (error) {
      showError(error && error.message ? error.message : String(error));
    } finally {
      pageTranslationBusy = false;
      updatePageTranslationButton();
    }
  });
}

// سه روش جمع‌آوری: اسکرول (کمیک تودرتو)، ورق‌زدن خودکار (کلیک روی دکمهٔ بعدی)، ورق‌زدن دستی
let collectMode = 'scroll';
// کادرهای هر حالت فقط در همان حالت نمایش داده می‌شوند و ربطی به سایت ندارند
const applyModeFields = (mode) => {
  if (pagedModeFields) pagedModeFields.classList.toggle('hidden', mode === 'scroll');
};
applyModeFields(collectMode);
const modeSeg = document.getElementById('modeSeg');
if (modeSeg) {
  modeSeg.addEventListener('click', (ev) => {
    const btn = ev.target.closest('.mode-btn');
    if (!btn) return;
    collectMode = btn.dataset.mode || 'scroll';
    modeSeg.querySelectorAll('.mode-btn').forEach((b) => {
      b.classList.toggle('active', b === btn);
      b.setAttribute('aria-pressed', String(b === btn));
    });
    document.getElementById('collectionOptions').classList.remove('hidden');
    document.getElementById('collectionReview').disabled = false;
    applyModeFields(collectMode);
  });
}

const MODE_STATUS = {
  scroll: 'در حال اسکرول صفحه برای لود تصاویر...',
  auto: 'در حال ورق‌زدن خودکار صفحات (کلیک روی مثلث/دکمهٔ بعدی)...',
  manual: 'پنل حالت دستی روی صفحه باز می‌شود؛ خودت صفحه‌ها را ورق بزن و در پایان «تمام شد» را بزن...'
};

startBtn.addEventListener('click', async () => {
  let pdfName = document.getElementById('pdfName').value.trim() || 'HASAYA STUDIO';
  if (!pdfName.toLowerCase().endsWith('.pdf')) pdfName += '.pdf';

  // سقف صفحات Google Books: صفر/خالی یعنی بدون محدودیت
  const isPagedMode = collectMode !== 'scroll';
  const parsedLimit = isPagedMode ? Number.parseInt(document.getElementById('pageLimit').value, 10) : 0;
  const pageLimit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : 0;
  const options = {
    pageLimit,
    nextSelector: isPagedMode ? document.getElementById('nextSelector').value.trim() : '',
    imageSelector: isPagedMode ? document.getElementById('imageSelector').value.trim() : '',
    deepSearch: document.getElementById('deepSearch').checked === true,
    uiTheme: document.documentElement.dataset.theme || (window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark')
  };

  startBtn.disabled = true;
  // خطای اجرای قبلی را پاک کن؛ این بار فقط در صورت بروز خطا باکس ظاهر می‌شود
  hideStatus();
  setStatus((MODE_STATUS[collectMode] || MODE_STATUS.scroll) +
    '\n(می‌توانید popup را ببندید؛ پیشرفت روی خود صفحه نمایش داده می‌شود)');

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || tab.id == null) {
      showError('تب فعالی برای اسکن پیدا نشد. لطفاً ابتدا صفحهٔ موردنظر را باز کنید.');
      return;
    }
    if (!(await requirePageAccess(tab.url, 'شروع کار'))) return;
    // مرحلهٔ ۱: کاوش همهٔ فریم‌ها برای پیدا کردن فریم اصلی reader گوگل‌بوک (در صفحات edition داخل iframe است)
    let injectionTarget = { tabId: tab.id };
    try {
      const probes = await chrome.scripting.executeScript({
        target: { tabId: tab.id, allFrames: true },
        func: probeBookFrame
      });
      const reader = (probes || []).find((r) => r && r.result && r.result.isReader);
      if (reader && typeof reader.frameId === 'number') {
        injectionTarget = { tabId: tab.id, frameIds: [reader.frameId] };
      }
    } catch (probeErr) {
      // بعضی فریم‌ها دسترسی‌ناپذیرند؛ تزریق در فریم بالایی به‌عنوان fallback کافی است
      console.warn('کاوش فریم‌ها ناموفق بود، تزریق در فریم اصلی', probeErr);
    }
    // مرحلهٔ ۲: تزریق اسکریپت کامل فقط در فریم انتخاب‌شده (reader یا فریم بالایی)
    const results = await chrome.scripting.executeScript({
      target: injectionTarget,
      func: scrapeAndSend,
      args: [pdfName, collectMode, options]
    });
    const res = results[0] && results[0].result;
    if (res && res.busy) {
      showError('عملیات روی این صفحه از قبل در حال اجراست.');
    } else if (res && res.cancelled) {
      showError('جمع‌آوری تصاویر با کلید ESC لغو شد.');
    } else if (!res || res.count === 0) {
      showError(res && res.skippedInline
        ? `تصاویر داخلی پیدا شدند، اما ${res.skippedInline} مورد از حد مجاز بزرگ‌تر بودند.`
        : 'هیچ تصویری در این صفحه پیدا نشد!');
    } else {
      // موفقیت: تب پیش‌نمایش خودکار باز می‌شود، پس نیازی به نمایش باکس در popup نیست
      hideStatus();
    }
  } catch (err) {
    console.error(err);
    showError('خطا: ' + (err && err.message ? err.message : err) +
      '\n(روی صفحات chrome:// و فروشگاه کروم اکستنشن کار نمی‌کند)');
  } finally {
    startBtn.disabled = false;
  }
});

// در هر فریم تب اجرا می‌شود و می‌گوید آیا این فریم همان reader گوگل‌بوک است یا نه
async function probeBookFrame() {
  try {
    const u = new URL(location.href);
    const id = u.searchParams.get('id') || u.searchParams.get('nid') || '';
    const isBooksPath = u.pathname.split('/').filter(Boolean)[0] === 'books';
    return { isReader: u.hostname.startsWith('books.google.') && isBooksPath && !!id, href: location.href, id };
  } catch {
    return { isReader: false, href: '', id: '' };
  }
}

// این تابع داخل صفحهٔ وب اجرا می‌شود
// mode: 'scroll' (پیش‌فرض) | 'auto' (ورق‌زدن خودکار) | 'manual' (ورق‌زدن دستی کاربر)
// opts: { pageLimit, nextSelector, imageSelector, deepSearch } — deepSearch applies to every DOM mode.
async function scrapeAndSend(pdfName, mode, opts) {
  mode = mode === 'auto' || mode === 'manual' ? mode : 'scroll';
  opts = opts || {};
  const pageLimit = Number.isFinite(opts.pageLimit) && opts.pageLimit > 0 ? Math.floor(opts.pageLimit) : 0;
  const nextSelector = typeof opts.nextSelector === 'string' ? opts.nextSelector : '';
  const imageSelector = typeof opts.imageSelector === 'string' ? opts.imageSelector : '';
  // جستجوی عمیق فقط در حالت اسکرول معنا دارد: تیک فعال = اسکنر کامل قدیمی (همهٔ تصاویر ریز و درشت)
  const deepSearch = opts.deepSearch === true;
  if (window.__wtpdfRunning) return { busy: true };
  window.__wtpdfRunning = true;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const getH = () => Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0);

  // زمان‌بندی‌ها ثابت‌اند؛ تست‌ها می‌توانند با window.__wtpdfTimings آن‌ها را کوتاه کنند
  const T = Object.assign({
    poll: 250,          // فاصلهٔ بررسی آمدن تصویر تازه پس از هر کلیک
    clickTimeout: 7000, // حداکثر انتظار برای تصویر تازه پس از کلیک روی بعدی
    settle: 500,        // مکث پس از دیدن تصویر تازه برای اطمینان از لود کامل
    stuckLimit: 2,      // چند کلیک پشت‌سرهم بدون تصویر تازه = پایان کار
    maxPages: 1000,     // سقف تعداد صفحه/کلیک در حالت خودکار
    manualRescan: 1500, // اسکن دوره‌ای حالت دستی (پشتیبان MutationObserver)
    scrollStep: 0.7,    // سهم ارتفاع پنجره در هر گام اسکرول
    scrollSleep: 200,   // مکث هر گام اسکرول
    scrollMax: 800,     // سقف تعداد گام‌های اسکرول
    gbookManualPoll: 700, // فاصلهٔ بررسی تغییر صفحه در حالت دستی Google Books
    gbookPause: 450,    // مکث پایه بین درخواست‌های click3 (با jitter) برای جلوگیری از throttle
    gbookBackoff: [700, 2000, 5000], // backoff تلاش‌های مجدد هر صفحه در دورهای بعدی
    gbookRounds: 3,     // هر صفحهٔ خطادار حداکثر در سه دور تلاش می‌شود
    gbookTimeout: 20000 // timeout هر درخواست click3
  }, window.__wtpdfTimings || {});

  // ---------- تشخیص کتاب‌خوان Google Books ----------
  // کتاب‌های گوگل به‌جای تصویر کامل، کاشی‌های ۲۵۶px داخل iframe دارند؛ برای همین مسیر اختصاصی API لازم است.
  // inFrame یعنی اسکریپت داخل خود فریم reader (دامنهٔ books.google.*) اجرا شده: fetch هم‌مبدا و ردیابی ورق‌زدن ممکن است.
  const detectGoogleBooks = (href) => {
    let u;
    try { u = new URL(href); } catch { return null; }
    const inFrame = u.hostname.startsWith('books.google.');
    const isBooksPath = u.pathname.split('/').filter(Boolean)[0] === 'books';
    const byId = u.searchParams.get('id');
    if (byId && /^[\w-]+$/.test(byId) && /(^|\.)google\./i.test(u.hostname) && isBooksPath) {
      return { id: byId, origin: inFrame ? u.origin : 'https://books.google.com', inFrame, embedded: false };
    }
    if (/(^|\.)google\.[a-z.]+$/i.test(u.hostname) && u.pathname.includes('/books/edition/')) {
      const seg = u.pathname.split('/').filter(Boolean).pop();
      if (seg && /^[\w-]{6,}$/.test(seg)) return { id: seg, origin: 'https://books.google.com', inFrame: false, embedded: false };
    }
    // reader جاسازی‌شده در iframe (نشانی books.google.* داخل قاب صفحه)
    const frame = document.querySelector('iframe[src*="books.google."]');
    if (frame && frame.src) {
      try {
        const fu = new URL(frame.src);
        const fid = fu.searchParams.get('id');
        const isBooksPath = fu.pathname.split('/').filter(Boolean)[0] === 'books';
        if (fid && /^[\w-]+$/.test(fid) && isBooksPath) return { id: fid, origin: fu.origin, inFrame: false, embedded: true };
      } catch { /* قاب نامعتبر */ }
    }
    return null;
  };
  const gbook = detectGoogleBooks(location.href);
  // حالت دستی واقعی فقط داخل فریم reader ممکن است (ورق‌زدن، آدرس همان فریم را عوض می‌کند)؛
  // در فریم بالاییِ صفحات edition یا reader جاسازی‌شده، دستی به پیمایش خودکار تبدیل می‌شود
  const effectiveMode = gbook
    ? (mode === 'manual' && gbook.inFrame ? 'manual' : 'auto')
    : mode;

  // «lazy.png» اغلب نام فایل واقعی سایت است، نه placeholder؛ خود کلمهٔ lazy را به‌تنهایی فیلتر نکن.
  const PLACEHOLDER = /(?:^|[/_.-])(blank|loading|placeholder|spacer|pixel|1x1)(?:[/_.-]|$)/i;

  // URL tokens may contain commas (CDN transforms and data URLs). A comma
  // separates descriptors/candidates, not every substring inside a URL token.
  const srcsetEntries = (set) => {
    const input = String(set || '');
    const entries = [];
    let position = 0;
    while (position < input.length) {
      while (position < input.length && /[\s,]/.test(input[position])) position++;
      const start = position;
      while (position < input.length && !/\s/.test(input[position])) position++;
      let url = input.slice(start, position);
      if (!url) break;
      if (url.endsWith(',')) {
        url = url.replace(/,+$/, '');
        if (url) entries.push({url, descriptor: ''});
        continue;
      }
      const descriptorStart = position;
      let parentheses = 0;
      while (position < input.length) {
        const char = input[position];
        if (char === '(') parentheses++;
        if (char === ')') parentheses--;
        if (char === ',' && parentheses <= 0) break;
        position++;
      }
      const descriptor = input.slice(descriptorStart, position).trim();
      position++;
      if (!descriptor || /^(?:\d+w|(?:\d+(?:\.\d+)?|\.\d+)x)$/.test(descriptor)) entries.push({url, descriptor});
    }
    return entries;
  };

  // میان منبعِ بارگذاری‌شده و گزینه‌های با وضوح بالاتر در صفت‌ها و srcset مقایسه کن.
  const bestSrc = (img) => {
    const toAbsolute = (value) => {
      const raw = String(value || '').trim();
      if (!raw || PLACEHOLDER.test(raw)) return '';
      if (/^(?:data:image\/|blob:)/i.test(raw)) return raw;
      try { return new URL(raw, document.baseURI || location.href).href; } catch { return ''; }
    };
    const active = toAbsolute(img.currentSrc || img.src);

    const renderedWidth = img.clientWidth || img.getBoundingClientRect().width || img.naturalWidth || 1000;
    const candidates = [];
    const addCandidate = (value, score = 0, priority = 0) => {
      const url = toAbsolute(value);
      if (!url) return;
      candidates.push({ url, score, priority });
    };
    const urlResolution = (url) => {
      try {
        const u = new URL(url);
        for (const [key, value] of u.searchParams) {
          if (/^(w|width|maxwidth|max_width|imgwidth|image_width)$/i.test(key)) {
            const n = Number.parseFloat(value);
            if (Number.isFinite(n) && n > 0) return n;
          }
        }
      } catch { /* data/blob URL or malformed URL */ }
      const pathMatch = String(url).match(/(?:^|[/_-])(?:w|width)[=_-]?(\d{3,5})(?=[/_,?.-]|$)/i);
      return pathMatch ? Number(pathMatch[1]) : 0;
    };
    // A labelled original without a size hint retains its semantic priority;
    // a size-limited "original" must compete with measured/advertised widths.
    for (const name of ['data-original', 'data-original-src', 'data-full', 'data-full-src', 'data-zoom', 'data-hires', 'data-high-res']) {
      const original = toAbsolute(img.getAttribute(name));
      if (original) addCandidate(original, urlResolution(original) || Number.MAX_SAFE_INTEGER, 8);
    }
    const densityBase = Math.max(renderedWidth, Number(img.naturalWidth) || 0);
    const parseSet = (set, priority = 0) => {
      srcsetEntries(set).forEach(({url, descriptor}) => {
        let score = urlResolution(url);
        if (descriptor?.endsWith('w')) score = Math.max(score, Number.parseFloat(descriptor));
        else if (descriptor?.endsWith('x')) score = Math.max(score, Number.parseFloat(descriptor) * densityBase);
        addCandidate(url, score, priority);
      });
    };

    const picture = img.closest('picture');
    const pictureSources = picture ? [...picture.querySelectorAll('source')].filter((source) => {
      if (!source.media) return true;
      try { return typeof window.matchMedia !== 'function' || window.matchMedia(source.media).matches; }
      catch { return false; }
    }) : [];
    // If the browser selected a <picture><source>, restrict the candidates to that same art direction/format.
    const selectedSource = pictureSources.find((source) =>
      srcsetEntries(source.srcset || source.getAttribute('data-srcset')).some((entry) => toAbsolute(entry.url) === active));
    if (selectedSource) {
      parseSet(selectedSource.srcset || selectedSource.getAttribute('data-srcset'), 3);
    } else {
      parseSet(img.getAttribute('srcset'), 2);
      parseSet(img.getAttribute('data-srcset'), 2);
      pictureSources.forEach((source) => parseSet(source.srcset || source.getAttribute('data-srcset'), 1));
    }

    // آدرس‌های lazy معتبر نباید به thumbnailِ لودشده ببازند. اگر تصویر فعلی واقعاً وضوح بیشتری دارد، همان حفظ می‌شود.
    for (const name of ['data-src', 'data-lazy-src']) {
      const lazy = img.getAttribute(name);
      const lazyUrl = toAbsolute(lazy);
      addCandidate(lazy, urlResolution(lazyUrl) || renderedWidth + 1, 4);
    }
    // data-url روی بعضی سایت‌ها نشانی صفحه است، نه لزوماً تصویر؛ اولویت تشخیصی آن را بالا نمی‌بریم.
    const dataUrl = img.getAttribute('data-url');
    addCandidate(dataUrl, urlResolution(toAbsolute(dataUrl)), 4);
    addCandidate(img.getAttribute('src'), urlResolution(toAbsolute(img.getAttribute('src'))), 2);
    addCandidate(active, Math.max(urlResolution(active), img.complete && img.naturalWidth > 0 ? img.naturalWidth : 0), 5);

    // A thumbnail is often wrapped in a direct link to the original image. Only trust it when it
    // unmistakably points to an image resource; ordinary chapter/navigation links are ignored.
    const anchor = img.closest('a[href]');
    if (anchor) {
      const href = toAbsolute(anchor.getAttribute('href'));
      if (/\.(?:jpe?g|png|webp|avif|gif|bmp|tiff?)(?:[?#]|$)/i.test(href)) {
        const naturalWidth = img.complete && img.naturalWidth > 0 ? img.naturalWidth : renderedWidth;
        addCandidate(href, Math.max(urlResolution(href), naturalWidth + 1), 6);
      }
    }

    candidates.sort((a, b) => b.score - a.score || b.priority - a.priority);
    return candidates.length ? candidates[0].url : active;
  };

  // ---------- مخزن مشترک تصاویر (هر سه حالت از همین استفاده می‌کنند) ----------
  const urls = [];
  const seen = new Set();
  const INLINE_DATA_BUDGET = 4 * 1024 * 1024;
  let inlineDataBytes = 0, skippedInline = 0;
  const add = (src) => {
    if (!src) return;
    // سقف حالت دستی در اسکن نهایی و MutationObserver هم حفظ شود؛ Google Books کنترل جداگانهٔ خودش را دارد.
    if (mode === 'manual' && !gbook && pageLimit > 0 && urls.length >= pageLimit) return;
    let abs;
    if (/^data:image\//i.test(src)) {
      abs = src;
      if (seen.has(abs)) return;
      const bytes = Math.ceil(src.length * 0.75);
      if (inlineDataBytes + bytes > INLINE_DATA_BUDGET) {
        // همان data URI در اسکن‌های بعدی دوباره شمرده نشود.
        seen.add(abs);
        skippedInline++;
        return;
      }
      inlineDataBytes += bytes;
    } else if (/^blob:/i.test(src)) abs = src;
    else {
      if (/^data:/i.test(src)) return;
      try { abs = new URL(src, location.href).href; } catch { return; }
    }
    if (!seen.has(abs)) { seen.add(abs); urls.push(abs); }
  };

  // اسکن محدود به انتخابگر CSS دستی کاربر (کپی‌شده از F12)؛ اگر انتخابگر چیزی نیافت، false یعنی به اسکن عمومی برگرد
  const scanImagesBySelector = () => {
    let nodes;
    try { nodes = Array.from(document.querySelectorAll(imageSelector)); }
    catch { return false; } // انتخابگر نامعتبر؛ اسکن عمومی ادامه می‌کند
    if (!nodes.length) return false;
    nodes.forEach((el) => {
      if (!el || !el.isConnected) return;
      if (el.tagName === 'IMG') { add(bestSrc(el)); return; }
      if (el.tagName === 'SOURCE') {
        const srcset = el.getAttribute('srcset') || el.getAttribute('data-srcset');
        if (srcset) {
          const entries = srcsetEntries(srcset);
          const size = (entry) => Number.parseFloat(entry.descriptor) * (entry.descriptor.endsWith('x') ? 1000 : 1) || 0;
          entries.sort((a, b) => size(b) - size(a));
          if (entries.length) add(entries[0].url);
        }
        return;
      }
      // المان‌های container: هم تصاویر داخلی و هم background-image خودشان
      if (el.querySelectorAll) el.querySelectorAll('img').forEach((img) => add(bestSrc(img)));
      const r = el.getBoundingClientRect();
      if (r.width >= 250 || r.height >= 250) {
        const bg = getComputedStyle(el).backgroundImage;
        const m = bg && bg.match(/url\(["']?(.*?)["']?\)/);
        if (m) add(m[1]);
      }
    });
    return true;
  };

  // یک بار کل DOM را اسکن می‌کند و فقط تعداد تصاویر «تازه» را برمی‌گرداند
  const scanImages = () => {
    const before = urls.length;
    if (imageSelector && scanImagesBySelector()) return urls.length - before;
    if (deepSearch) return scanAllImages();
    document.querySelectorAll('img').forEach((img) => {
      const src = bestSrc(img);
      const rect = img.getBoundingClientRect();
      const w = Math.max(img.naturalWidth || 0, rect.width);
      const h = Math.max(img.naturalHeight || 0, rect.height);
      if (Math.max(w, h) < 250) return;
      if (/logo|icon|avatar|sprite|emoji/i.test(src || '')) return;
      add(src);
    });
    // بعضی سایت‌ها کمیک را با CSS background می‌سازند
    document.querySelectorAll('div, section, span, a').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width < 250 || r.height < 250) return;
      const bg = getComputedStyle(el).backgroundImage;
      const m = bg && bg.match(/url\(["']?(.*?)["']?\)/);
      if (m && !/logo|icon|avatar|sprite|emoji/i.test(m[1])) add(m[1]);
    });
    return urls.length - before;
  };

  // ---------- اسکن اختصاصی حالت اسکرول (تب اول): دروازه‌های سخت‌گیرانه برای نیاوردن بنر/آیکون/تصاویر تزئینی ----------
  // عمداً مستقل از scanImages است تا حالت‌های ورق‌زدن و مسیر کتابخوان رفتار قبلی خود را حفظ کنند.
  const SCROLL_JUNK_URL = /logo|icon|avatar|sprite|emoji|sticker|banner|badge|button|btn[-_.]|pixel|tracker|beacon|spacer|placeholder|blank|loading|advert|\/ads?\/|rating/i;
  const SCROLL_UI_ZONE = 'header, nav, footer, aside, [class*="sidebar"], [class*="comment"], ' +
    '[class*="recommend"], [class*="related"], [class*="banner"], [class*="advert"], [class*="promo"]';
  const isRendered = (el) => {
    const cs = getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0';
  };
  const scanScrollImages = () => {
    const before = urls.length;
    document.querySelectorAll('img').forEach((img) => {
      if (!isRendered(img)) return;
      const src = bestSrc(img);
      if (!src || SCROLL_JUNK_URL.test(src)) return;
      const rect = img.getBoundingClientRect();
      const w = Math.max(img.naturalWidth || 0, rect.width);
      const h = Math.max(img.naturalHeight || 0, rect.height);
      // هر دو بُعد باید قابل‌قبول باشند؛ نوارهای باریک تبلیغاتی (مثل ۷۲۸×۹۰) و تصاویر ریز رد می‌شوند
      if (w < 300 || h < 120) return;
      add(src);
    });
    // background فقط وقتی محتوای اصلی است: المانِ بزرگِ رندرشده خارج از نواحی UI و بدون data-URI تزئینی
    document.querySelectorAll('div, section, span, a').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width < 300 || r.height < 300 || r.width * r.height < 120000) return;
      if (!isRendered(el) || el.closest(SCROLL_UI_ZONE)) return;
      const bg = getComputedStyle(el).backgroundImage;
      const m = bg && bg.match(/url\(["']?(.*?)["']?\)/);
      if (!m) return;
      const raw = m[1];
      if (/^data:/i.test(raw) || SCROLL_JUNK_URL.test(raw)) return;
      add(raw);
    });
    return urls.length - before;
  };

  // جستجوی عمیق (اختیاری، در هر سه روش): هیچ فیلتر اندازه/آدرس/نمودی ندارد؛
  // هر img و هر background-image صفحه جمع می‌شود و فقط مخزن مشترک (تکراری/بودجه data-URI) تصمیم می‌گیرد.
  const scanAllImages = () => {
    const before = urls.length;
    document.querySelectorAll('img').forEach((img) => add(bestSrc(img)));
    document.querySelectorAll('div, section, span, a, li, td, th, figure, p').forEach((el) => {
      const bg = getComputedStyle(el).backgroundImage;
      const m = bg && bg.match(/url\(["']?(.*?)["']?\)/);
      if (m) add(m[1]);
    });
    return urls.length - before;
  };

  // حالت اسکرول: پیش‌فرض سخت‌گیر (فقط تصاویر کمیک)؛ تیک «جستجوی عمیق» همهٔ تصاویر ریز و درشت را می‌آورد
  const scanScrollMode = () => {
    const before = urls.length;
    if (imageSelector && scanImagesBySelector()) return urls.length - before;
    return deepSearch ? scanAllImages() : scanScrollImages();
  };

  // ---------- رابط کاربری روی صفحه ----------
  const styleTag = document.createElement('style');
  const uiTheme = opts.uiTheme === 'light' ? 'light' : 'dark';
  const collectionFont = chrome.runtime.getURL?.('assets/fonts/Vazirmatn.woff2');
  styleTag.textContent = `
    ${collectionFont ? `@font-face{font-family:HasayaCollectionVazirmatn;src:url(${JSON.stringify(collectionFont)}) format('woff2');font-weight:100 900;font-display:swap;}` : ''}
    @keyframes wtpdfSpin{to{transform:rotate(360deg)}}
    .wtpdf-root{--wtpdf-surface:#15242c;--wtpdf-surface2:#1c303a;--wtpdf-line:#29404a;--wtpdf-text:#e1eef2;--wtpdf-muted:#829da8;--wtpdf-accent:#6bd7ce;--wtpdf-action:#218b88;--wtpdf-danger:#fb7185;--wtpdf-scrim:rgba(6,17,24,.82);color-scheme:dark;font-family:HasayaCollectionVazirmatn,Vazirmatn,Tahoma,sans-serif}
    .wtpdf-root[data-wtpdf-theme="light"]{--wtpdf-surface:#e4eceb;--wtpdf-surface2:#ccdcd9;--wtpdf-line:#b8d1d2;--wtpdf-text:#203c41;--wtpdf-muted:#6c898d;--wtpdf-accent:#15817b;--wtpdf-action:#167f79;--wtpdf-danger:#be123c;--wtpdf-scrim:rgba(16,40,45,.28);color-scheme:light}
    .wtpdf-overlay{position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:24px;background:var(--wtpdf-scrim);backdrop-filter:blur(4px);direction:rtl;pointer-events:none}
    .wtpdf-card{max-width:86vw;display:flex;flex-direction:column;align-items:center;gap:18px;background:var(--wtpdf-surface);border:1px solid var(--wtpdf-line);border-radius:18px;padding:30px 38px;box-shadow:0 26px 80px rgba(0,0,0,.3);text-align:center}
    .wtpdf-spinner{width:46px;height:46px;border-radius:50%;border:4px solid var(--wtpdf-line);border-top-color:var(--wtpdf-accent);animation:wtpdfSpin .8s linear infinite}
    .wtpdf-card.wtpdf-cancel .wtpdf-spinner{animation:none;border-top-color:var(--wtpdf-danger)}
    .wtpdf-root .wtpdf-msg{font:700 26px/1.7 HasayaCollectionVazirmatn,Vazirmatn,Tahoma,sans-serif;color:var(--wtpdf-text);white-space:pre-line}
    .wtpdf-root .wtpdf-hint{font:600 16px/1.6 HasayaCollectionVazirmatn,Vazirmatn,Tahoma,sans-serif;color:var(--wtpdf-muted)}
    .wtpdf-manual{position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:2147483647;direction:rtl;max-width:92vw}
    .wtpdf-manual-card{display:flex;flex-direction:column;align-items:center;gap:10px;pointer-events:auto;background:var(--wtpdf-surface);border:1px solid var(--wtpdf-line);border-radius:14px;padding:18px 24px;box-shadow:0 22px 70px rgba(0,0,0,.3);text-align:center}
    .wtpdf-manual .wtpdf-msg{font-size:17px;line-height:1.6;max-width:440px}
    .wtpdf-count{font:800 24px/1.4 HasayaCollectionVazirmatn,Vazirmatn,Tahoma,sans-serif;color:var(--wtpdf-accent)}
    .wtpdf-manual .wtpdf-hint{font-size:12.5px;line-height:1.6}
    .wtpdf-done{border:0;border-radius:9px;padding:11px 30px;cursor:pointer;background:var(--wtpdf-action);color:#fff;font:800 15px/1 HasayaCollectionVazirmatn,Vazirmatn,Tahoma,sans-serif;box-shadow:none;transition:filter .15s,transform .15s}
    .wtpdf-done:hover{filter:brightness(1.08);transform:translateY(-1px)}
    .wtpdf-done:active{transform:scale(.97)}
    .wtpdf-gb-status{font:600 12px/1.6 HasayaCollectionVazirmatn,Vazirmatn,Tahoma,sans-serif;color:var(--wtpdf-accent);direction:ltr;max-width:440px;word-break:break-all}
    .wtpdf-gb-error{font:600 11.5px/1.6 HasayaCollectionVazirmatn,Vazirmatn,Tahoma,sans-serif;color:var(--wtpdf-danger);max-width:440px}
    .wtpdf-btn-row{display:flex;gap:8px;flex-wrap:wrap;justify-content:center}
    .wtpdf-mini-btn{border:1px solid var(--wtpdf-line);background:var(--wtpdf-surface2);color:var(--wtpdf-text);border-radius:9px;padding:8px 14px;cursor:pointer;pointer-events:auto;font:700 12.5px/1 HasayaCollectionVazirmatn,Vazirmatn,Tahoma,sans-serif}
    .wtpdf-mini-btn:hover{border-color:var(--wtpdf-accent)}
    .wtpdf-root button:focus-visible{outline:2px solid var(--wtpdf-accent);outline-offset:3px}
    @media(prefers-reduced-motion:reduce){.wtpdf-spinner{animation:none}.wtpdf-done{transition:none}}
    @media(prefers-reduced-transparency:reduce){.wtpdf-overlay{backdrop-filter:none}}
  `;
  document.documentElement.appendChild(styleTag);

  let uiRoot = null, card = null, say = () => {}, countEl = null;
  let resolveManual = null;
  const manualDone = new Promise((resolve) => { resolveManual = resolve; });

  if (effectiveMode === 'manual') {
    // پنل شناور بالای صفحه؛ بدون پوشش تیره تا کاربر سایت را ببیند و روی مثلث‌های خودش کلیک کند
    uiRoot = document.createElement('div');
    uiRoot.className = 'wtpdf-manual wtpdf-root';
    uiRoot.dataset.wtpdfTheme = uiTheme;
    uiRoot.innerHTML =
      '<div class="wtpdf-manual-card">' +
      '<strong class="wtpdf-msg"></strong>' +
      '<span class="wtpdf-count">0 تصویر</span>' +
      '<span class="wtpdf-hint">روی مثلث یا دکمهٔ صفحهٔ بعدیِ خود سایت بزن؛ تصویر هر صفحه خودکار اضافه می‌شود.</span>' +
      '<button type="button" class="wtpdf-done">تمام شد ✓</button>' +
      '<span class="wtpdf-hint">برای لغو کامل عملیات، کلید ESC را بزنید</span>' +
      '</div>';
    document.documentElement.appendChild(uiRoot);
    const msgEl = uiRoot.querySelector('.wtpdf-msg');
    countEl = uiRoot.querySelector('.wtpdf-count');
    say = (t) => { msgEl.textContent = t; };
    // دکمهٔ «تمام شد» در فاز capture مصرف می‌شود تا کلیک به خود سایت نرسد
    uiRoot.querySelector('.wtpdf-done').addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      resolveManual('done');
    }, true);
  } else {
    // پوشش تمام‌صفحهٔ تیره با کارت وسط‌چین و قلم درشت (اسکرول و ورق‌زدن خودکار)
    uiRoot = document.createElement('div');
    uiRoot.className = 'wtpdf-overlay wtpdf-root';
    uiRoot.dataset.wtpdfTheme = uiTheme;
    card = document.createElement('div');
    card.className = 'wtpdf-card';
    card.innerHTML = '<span class="wtpdf-spinner" aria-hidden="true"></span><span class="wtpdf-msg"></span>' +
      '<span class="wtpdf-hint">برای لغو عملیات، کلید ESC را بزنید</span>';
    uiRoot.appendChild(card);
    document.documentElement.appendChild(uiRoot);
    say = (t) => { card.querySelector('.wtpdf-msg').textContent = t; };
  }
  const removeUi = () => {
    if (uiRoot && uiRoot.parentNode) uiRoot.parentNode.removeChild(uiRoot);
    styleTag.remove();
  };

  // لغو با ESC (این کد داخل خود صفحهٔ وب اجرا می‌شود)؛ در حالت دستی قول انتظار را هم حل می‌کند
  let cancelled = false;
  // فقط وقتی اسکن Google Books واقعاً در جریان است پیام لغو به service worker برود تا پرچم کهنه نماند
  let gbookScanActive = false;
  const onCancelKey = (e) => {
    if (e.key === 'Escape' || e.key === 'Esc') {
      e.preventDefault();
      e.stopPropagation();
      cancelled = true;
      if (effectiveMode === 'manual') resolveManual('cancel');
      if (gbookScanActive) {
        try {
          const cancelMsg = chrome.runtime.sendMessage({ type: 'WTPDF_GBOOKS_CANCEL' });
          if (cancelMsg && typeof cancelMsg.catch === 'function') cancelMsg.catch(() => {});
        } catch { /* افزونه در دسترس نیست */ }
      }
    }
  };
  document.addEventListener('keydown', onCancelKey, true);

  // ---------- مسیر اختصاصی Google Books (API رسمی reader، بدون نیاز به کلیک/DOM) ----------
  const runGoogleBooks = async () => {
    const onProgress = (m) => {
      if (m && m.type === 'WTPDF_GBOOKS_PROGRESS' && m.phase === 'walk') {
        say(`در حال خواندن صفحات کتاب از Google Books...\n${m.resolved || 0} صفحهٔ قابل‌پیش‌نمایش از ${m.total || 0} صفحه پیدا شد`);
      }
    };
    chrome.runtime.onMessage.addListener(onProgress);
    gbookScanActive = true;
    try {
      say('در حال اتصال به کتاب‌خوان Google Books و خواندن فهرست صفحه‌ها...');
      const res = await chrome.runtime.sendMessage({
        type: 'WTPDF_GBOOKS_SCAN', pageUrl: location.href, pageLimit
      });
      if (!res || !res.ok) {
        if (res && res.cancelled) cancelled = true;
        throw new Error(res && res.error ? res.error : 'پاسخی از Google Books دریافت نشد');
      }
      say(`${res.availablePages} صفحهٔ قابل‌پیش‌نمایش از ${res.totalPages} صفحهٔ کتاب پیدا شد.`);
      return res;
    } finally {
      gbookScanActive = false;
      chrome.runtime.onMessage.removeListener(onProgress);
    }
  };

  // ---------- مسیر درون‌قاب Google Books: fetch هم‌مبدا از خود فریم reader (طبیعی‌ترین حالت برای گوگل) ----------
  const gbNormalizeSrc = (src) => {
    let abs = src;
    if (abs.startsWith('//')) abs = 'https:' + abs;
    if (/[?&]w=\d+/.test(abs)) return abs.replace(/([?&]w=)\d+/, '$1' + '10000');
    return abs + (abs.includes('?') ? '&' : '?') + 'w=10000';
  };
  const gbParseJson = (text) => {
    const clean = text.replace(/^\)\]\}'?\s*/, '').replace(/^while\s*\(\s*1\s*\)\s*;?\s*/, '').trim();
    return JSON.parse(clean);
  };
  // یک درخواست تک‌تلاش click3 هم‌مبدا با timeout؛ retry در خود walker مدیریت می‌شود
  // lpgPid: صفحهٔ شروع reader (گوگل در بعضی نسخه‌ها lpg نامعتبر را رد می‌کند)
  const gbFetchClick3 = async (pid, lpgPid = '1') => {
    if (cancelled) { const e = new Error('cancelled'); e.cancelled = true; throw e; }
    const url = `${gbook.origin}/books?id=${encodeURIComponent(gbook.id)}&hl=en&lpg=${encodeURIComponent(lpgPid)}` +
      `&pg=${encodeURIComponent(pid)}&jscmd=click3`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), T.gbookTimeout);
    try {
      const res = await fetch(url, { credentials: 'include', signal: ctrl.signal });
      if (!res.ok) {
        const e = new Error('HTTP ' + res.status);
        if (res.status === 429 || res.status === 503) {
          const retryAfter = parseInt(res.headers.get('Retry-After') || '', 10);
          if (Number.isFinite(retryAfter) && retryAfter > 0) e.retryAfterMs = retryAfter * 1000;
        }
        throw e;
      }
      return gbParseJson(await res.text());
    } catch (e) {
      if (e && e.name === 'AbortError') throw new Error('request timeout');
      throw e;
    } finally {
      clearTimeout(timer);
    }
  };

  // پیمایش کامل کتاب داخل فریم reader؛ همان منطق مقاوم service worker ولی با fetch هم‌مبدا
  const runGoogleBooksWalkInPage = async () => {
    const first = await gbFetchClick3('1');
    if (!first || !Array.isArray(first.page) || !first.page.length) {
      throw new Error('فهرست صفحه‌های کتاب خالی بود یا این کتاب پیش‌نمایش ندارد');
    }
    const order = [];
    const srcByPid = new Map();
    // صفحه‌ای که پاسخ اختصاصی‌اش بدون src برگردد قطعاً قابل‌پیش‌نمایش نیست و دوباره درخواست نمی‌شود
    const definitiveEmpty = new Set();
    const merge = (data) => {
      if (!data || !Array.isArray(data.page)) return;
      data.page.forEach((p) => {
        if (!p || !p.pid) return;
        if (!order.includes(p.pid)) order.push(p.pid);
        if (typeof p.src === 'string' && p.src && !srcByPid.has(p.pid)) srcByPid.set(p.pid, p.src);
      });
    };
    merge(first);

    const attempts = new Map();
    let consecutiveErrors = 0;
    let lastError = null;
    let limited = false;
    let lastAttemptedIndex = -1;
    while (true) {
      if (cancelled) { const e = new Error('cancelled'); e.cancelled = true; throw e; }
      // سقف تعداد صفحه: به محض رسیدن به N صفحهٔ برداشت‌شده پیمایش تمام می‌شود
      if (pageLimit > 0 && srcByPid.size >= pageLimit) { limited = true; break; }
      const pidIndex = order.findIndex((candidate) =>
        !srcByPid.has(candidate) && !definitiveEmpty.has(candidate) && (attempts.get(candidate) || 0) < T.gbookRounds);
      if (pidIndex < 0) break;
      const pid = order[pidIndex];
      lastAttemptedIndex = Math.max(lastAttemptedIndex, pidIndex);
      const round = (attempts.get(pid) || 0) + 1;
      attempts.set(pid, round);
      say(`در حال خواندن صفحات کتاب از Google Books...\n${srcByPid.size} صفحهٔ قابل‌پیش‌نمایش از ${order.length} صفحه` +
        (pageLimit ? ` (سقف: ${pageLimit})` : ''));
      try {
        const data = await gbFetchClick3(pid);
        merge(data);
        if (!srcByPid.has(pid)) definitiveEmpty.add(pid);
        consecutiveErrors = 0;
        lastError = null;
      } catch (e) {
        if (e && e.cancelled) throw e;
        consecutiveErrors += 1;
        lastError = e;
      }
      const stillRetrying = !srcByPid.has(pid) && !definitiveEmpty.has(pid) && round < T.gbookRounds;
      let pause;
      if (stillRetrying) {
        const base = lastError && lastError.retryAfterMs ? lastError.retryAfterMs : (T.gbookBackoff[round - 1] || 5000);
        pause = base * Math.min(4, 1 + consecutiveErrors * 0.5);
      } else {
        // jitter تصادفی الگوی رباتیک درخواست‌ها را می‌شکند
        pause = T.gbookPause + Math.random() * 150;
      }
      await sleep(Math.round(pause));
    }
    // با سقف، پاسخ‌های هدیهٔ مجاور ممکن است چند صفحهٔ اضافه آورده باشند؛ به N صفحهٔ اول برش می‌زنیم
    let picked = order.filter((pid) => srcByPid.has(pid));
    if (pageLimit > 0) { limited = limited || picked.length > pageLimit; picked = picked.slice(0, pageLimit); }
    const urls = picked.map((pid) => gbNormalizeSrc(srcByPid.get(pid)));
    if (!urls.length) throw new Error('هیچ صفحهٔ قابل‌پیش‌نمایشی برای این کتاب پیدا نشد');
    // صفحات ناموفق فقط در محدودهٔ پردازش‌شده شمرده می‌شوند تا با سقف اشتباه گزارش نشوند
    const scope = limited ? order.slice(0, lastAttemptedIndex + 1) : order;
    const failedPages = scope.filter((pid) => !srcByPid.has(pid)).length;
    return {
      ok: true, urls, totalPages: order.length, availablePages: urls.length,
      failedPages, limited: limited || (pageLimit > 0 && urls.length >= pageLimit)
    };
  };

  // حل یک صفحهٔ منفرد برای حالت دستی داخل فریم (یک درخواست سبک هم‌مبدا)
  const resolveGoogleBooksPageInPage = async (pid, lpgPid) => {
    const data = await gbFetchClick3(pid, lpgPid);
    const pages = data.page || [];
    // تطابق دقیق ارجح است؛ اما بعضی پاسخ‌ها pid درخواستی را با شناسهٔ داخلی دیگر برمی‌گردانند
    const entry = pages.find((p) => p && p.pid === pid && typeof p.src === 'string' && p.src) ||
      pages.find((p) => p && typeof p.src === 'string' && p.src);
    if (!entry) return { ok: false, error: 'این صفحه قابل‌پیش‌نمایش نیست' };
    return { ok: true, pid: entry.pid, src: gbNormalizeSrc(entry.src) };
  };

  // ---------- تشخیص شناسهٔ صفحه از DOM ----------
  // بعضی نسخه‌های reader موقع ورق‌زدن نه آدرس را عوض می‌کنند نه pg را در هش می‌گذارند؛
  // در این حالت شناسهٔ صفحه از روی تصویر محتوای کتاب (src شامل pg=) یا attributeهای صفحه خوانده می‌شود.
  const gbPidFromUrlLike = (raw) => {
    if (!raw) return '';
    const m = String(raw).match(/[?&]pg=([^&"' )]+)/);
    return m ? decodeURIComponent(m[1]) : '';
  };
  const gbIsVisible = (el) => {
    const r = el.getBoundingClientRect();
    return r.width >= 120 && r.height >= 120 &&
      r.bottom > 0 && r.right > 0 &&
      r.top < window.innerHeight && r.left < window.innerWidth;
  };
  const detectPidFromDom = () => {
    // ۱) تصاویر/منابع محتوای کتاب: src یا srcset شامل pg= است؛ المان دیده‌شده در viewport اولویت دارد
    const hits = [];
    document.querySelectorAll('img, source').forEach((el) => {
      const raw = el.currentSrc || el.src || el.getAttribute('src') || el.getAttribute('srcset') || '';
      const pid = gbPidFromUrlLike(raw);
      if (pid) hits.push({ pid, score: gbIsVisible(el) ? 1 : 0 });
    });
    // ۲) تصویر پس‌زمینهٔ CSS (فقط اگر تصویر محتوایی پیدا نشد)
    if (!hits.length) {
      const bgEls = document.querySelectorAll('div, section, span, a');
      for (const el of bgEls) {
        const pid = gbPidFromUrlLike(getComputedStyle(el).backgroundImage);
        if (pid) { hits.push({ pid, score: gbIsVisible(el) ? 1 : 0 }); break; }
      }
    }
    if (hits.length) return hits.sort((a, b) => b.score - a.score)[0].pid;
    // ۳) شناسهٔ صفحه به‌صورت attribute روی کانتینر صفحه
    const tagged = document.querySelector('[data-pid], [data-page-id], [data-page-pid]');
    if (tagged) {
      const v = tagged.getAttribute('data-pid') || tagged.getAttribute('data-page-id') || tagged.getAttribute('data-page-pid');
      if (v) return v;
    }
    // ۴) شناسهٔ المان به شکل شناسهٔ صفحهٔ گوگل (مثل PA12، PT3، PP1)
    const byId = document.querySelector('[id^="PA"], [id^="PT"], [id^="PP"]');
    if (byId && /^(PA|PT|PP)[A-Za-z0-9_-]+$/.test(byId.id)) return byId.id;
    return '';
  };

  // ---------- حالت دستی Google Books: کاربر ورق می‌زند، افزونه فقط همان صفحه را از API برمی‌دارد ----------
  const runGoogleBooksManual = async () => {
    // داخل فریم reader درخواست هم‌مبدا مستقیم است؛ در فریم بالایی از service worker کمک می‌گیریم
    const transport = gbook.inFrame ? 'inpage' : 'sw';
    const collectedPids = new Set();
    const inFlight = new Set();
    let limitReached = false;
    let currentPid = '1';
    let lastError = '';
    // زنجیرهٔ تشخیص: پارامتر pg در آدرس (query یا hash) ← شناسه از DOM reader ← آخرین شناسهٔ شناخته‌شده
    const detectPid = () => {
      try {
        const u = new URL(location.href);
        const fromQuery = u.searchParams.get('pg');
        if (fromQuery) return fromQuery;
        const fromHash = u.hash.match(/[#?&]pg=([^&]+)/);
        if (fromHash) return decodeURIComponent(fromHash[1]);
      } catch { /* آدرس نامعتبر؛ سراغ DOM */ }
      return detectPidFromDom() || currentPid || '1';
    };
    const startupPid = detectPid();

    // خط وضعیت و خطا و دکمه‌های کمکی به پنل شناور اضافه می‌شوند
    const cardEl = uiRoot.querySelector('.wtpdf-manual-card');
    const statusEl = document.createElement('div');
    statusEl.className = 'wtpdf-gb-status';
    const errorEl = document.createElement('div');
    errorEl.className = 'wtpdf-gb-error hidden';
    const btnRow = document.createElement('div');
    btnRow.className = 'wtpdf-btn-row';
    const grabNowBtn = document.createElement('button');
    grabNowBtn.type = 'button';
    grabNowBtn.className = 'wtpdf-mini-btn';
    grabNowBtn.textContent = 'برداشتن همین صفحه';
    const diagBtn = document.createElement('button');
    diagBtn.type = 'button';
    diagBtn.className = 'wtpdf-mini-btn';
    diagBtn.textContent = 'کپی اطلاعات عیب‌یابی';
    btnRow.append(grabNowBtn, diagBtn);
    cardEl.insertBefore(btnRow, cardEl.querySelector('.wtpdf-done'));
    cardEl.insertBefore(errorEl, btnRow);
    cardEl.insertBefore(statusEl, errorEl);

    const refreshCount = () => {
      countEl.textContent = limitReached && pageLimit
        ? `${urls.length} تصویر (به سقف ${pageLimit} رسیدی)`
        : `${urls.length} تصویر جمع شد`;
    };
    const updateStatus = () => {
      const fromUrl = /[?#&]pg=/.test(location.href);
      const sourceLabel = fromUrl ? 'آدرس' : 'DOM صفحه';
      statusEl.textContent = `صفحهٔ فعلی: ${currentPid} (از ${sourceLabel}) · مبدا: ${transport === 'inpage' ? 'داخل فریم' : 'service worker'}`;
      if (lastError) { errorEl.textContent = 'آخرین خطا: ' + lastError; errorEl.classList.remove('hidden'); }
      else errorEl.classList.add('hidden');
    };
    const grab = async (pid, force = false) => {
      if (!pid || inFlight.has(pid) || cancelled || limitReached) return;
      if (!force && collectedPids.has(pid)) return;
      inFlight.add(pid);
      lastError = '';
      updateStatus();
      try {
        const res = transport === 'inpage'
          ? await resolveGoogleBooksPageInPage(pid, startupPid)
          : await chrome.runtime.sendMessage({
            type: 'WTPDF_GBOOKS_PAGE', pageUrl: location.href, pid, lpgPid: startupPid
          });
        if (cancelled) return;
        if (res && res.ok && res.src) {
          add(res.src);
          collectedPids.add(pid);
          lastError = '';
          if (pageLimit > 0 && urls.length >= pageLimit) {
            limitReached = true;
            say(`به سقف ${pageLimit} صفحه رسیدی؛ صفحه‌های جدید دیگر برداشته نمی‌شوند. برای پایان «تمام شد ✓» را بزن.`);
          }
        } else {
          lastError = (res && res.error) || 'پاسخی برای این صفحه نیامد';
        }
      } catch (e) {
        // خطای موقت؛ سیگنال بعدی یا دکمهٔ برداشت اجباری دوباره تلاش می‌کند
        lastError = e && e.message ? e.message : String(e);
      } finally {
        inFlight.delete(pid);
        refreshCount();
        updateStatus();
      }
    };

    // هر سیگنال ورق‌زدن (هوک تاریخچه، hash، تغییر DOM، polling) به این تابع واحد می‌رسد
    let signalTimer = 0;
    const onSignal = () => {
      if (cancelled || limitReached) return;
      const pid = detectPid();
      const changed = pid !== currentPid;
      currentPid = pid;
      updateStatus();
      if (changed || !collectedPids.has(pid)) grab(pid);
    };
    const scheduleSignal = () => {
      clearTimeout(signalTimer);
      signalTimer = setTimeout(onSignal, 250);
    };

    // سیگنال ۱: هوک pushState/replaceState (readerهای SPA بدون رفرش)
    const origPush = history.pushState;
    const origReplace = history.replaceState;
    history.pushState = function (...args) { const r = origPush.apply(history, args); scheduleSignal(); return r; };
    history.replaceState = function (...args) { const r = origReplace.apply(history, args); scheduleSignal(); return r; };
    // سیگنال ۲: رویدادهای مرورگر
    window.addEventListener('popstate', scheduleSignal);
    window.addEventListener('hashchange', scheduleSignal);
    // سیگنال ۳: تغییرات DOM reader (تعویض تصویر/کانتینر صفحه) با debounce
    const observer = new MutationObserver((mutations) => {
      if (mutations.every((m) => m.target && m.target.closest && m.target.closest('.wtpdf-root'))) return;
      scheduleSignal();
    });
    observer.observe(document.documentElement, {
      subtree: true, childList: true, attributes: true,
      attributeFilter: ['src', 'srcset', 'style', 'class', 'data-src', 'data-url', 'data-pid']
    });
    // سیگنال ۴: polling پشتیبان برای هر نوع تغییر پوشیده‌مانده
    const timer = setInterval(onSignal, T.gbookManualPoll);

    // برداشت اجباری: اگر هیچ سیگنالی تغییر صفحه را نگرفت، کاربر خودش این دکمه را می‌زند
    grabNowBtn.addEventListener('click', (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      currentPid = detectPid();
      grab(currentPid, true);
    }, true);
    // کپی اطلاعات عیب‌یابی برای گزارش دقیق مشکل
    diagBtn.addEventListener('click', async (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      const payload = JSON.stringify({
        href: location.href,
        detectedPid: currentPid,
        domPid: detectPidFromDom(),
        startupPid,
        transport,
        inFrame: !!gbook.inFrame,
        collectedPids: [...collectedPids],
        imageCount: urls.length,
        readerMedia: [...document.querySelectorAll('img, source')]
          .map((el) => el.currentSrc || el.src || el.getAttribute('src') || el.getAttribute('srcset') || '')
          .filter((s) => s && s.includes('/books/content'))
          .slice(0, 3),
        lastError,
        at: new Date().toISOString()
      }, null, 2);
      try {
        await navigator.clipboard.writeText(payload);
        diagBtn.textContent = 'کپی شد ✓';
      } catch {
        const ta = document.createElement('textarea');
        ta.value = payload; document.body.appendChild(ta); ta.select();
        try { document.execCommand('copy'); diagBtn.textContent = 'کپی شد ✓'; }
        catch { diagBtn.textContent = 'کپی نشد'; }
        ta.remove();
      }
      setTimeout(() => { diagBtn.textContent = 'کپی اطلاعات عیب‌یابی'; }, 1600);
    }, true);

    say('حالت دستی Google Books: با مثلث‌های خود گوگل صفحه‌ها را ورق بزن');
    refreshCount();
    updateStatus();
    await grab(startupPid);

    let outcome;
    try {
      outcome = await manualDone;
    } finally {
      // پاک‌سازی کامل همهٔ هوک‌ها و ناظرها
      clearInterval(timer);
      clearTimeout(signalTimer);
      observer.disconnect();
      window.removeEventListener('popstate', scheduleSignal);
      window.removeEventListener('hashchange', scheduleSignal);
      history.pushState = origPush;
      history.replaceState = origReplace;
    }
    if (outcome === 'cancel') cancelled = true;
  };

  // ---------- حالت ۱: اسکرول تا انتهای صفحه (رفتار پیش‌فرض قبلی) ----------
  const runScroll = async () => {
    say('در حال اسکرول برای لود تصاویر...');
    window.scrollTo(0, 0);
    await sleep(300);

    let stable = 0;
    let last = getH();
    for (let i = 0; i < T.scrollMax; i++) {
      if (cancelled) break;
      window.scrollBy(0, Math.round(window.innerHeight * T.scrollStep));
      const pct = Math.min(100, Math.round(((window.scrollY + window.innerHeight) / getH()) * 100));
      say(`در حال اسکرول برای لود تصاویر... ${pct}٪`);
      await sleep(T.scrollSleep);
      const h = getH();
      const atBottom = window.innerHeight + window.scrollY >= h - 5;
      if (atBottom && h === last) {
        if (++stable >= 4) break;
        await sleep(500);
      } else {
        stable = 0;
      }
      last = h;
    }
    await sleep(800);
    scanScrollMode();
  };

  // ---------- تشخیص دکمهٔ «بعدی» در صفحه ----------
  const classText = (el) => {
    // className المان‌های SVG رشته نیست؛ baseVal آن را می‌خوانیم
    const c = el.className;
    return String(c && c.baseVal !== undefined ? c.baseVal : c || '') + ' ' + (el.id || '');
  };
  const NEXT_WORDS = /next|forward|بعدی|صفحه[ٔ‌\s]?بعد/i;
  const PREV_WORDS = /prev|previous|back|قبل|قبلی|بازگشت/i;
  const CHEVRON_ONLY = /^[›»❯➤▶→⟩\s‌]+$/;

  const isUsableControl = (el) => {
    if (!el || !el.isConnected) return false;
    if (el.closest && el.closest('.wtpdf-root')) return false;
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
    if (/disabled|inactive|is-off/i.test(classText(el))) return false;
    const r = el.getBoundingClientRect();
    if (!r || r.width < 8 || r.height < 8) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return false;
    return true;
  };

  // امتیازدارترین دکمهٔ قابل‌مشاهدهٔ «بعدی» را برمی‌گرداند یا null
  const findNextButton = () => {
    // انتخابگر دستی کاربر (کپی از F12) در اولویت مطلق است؛ اگر نامعتبر/مخفی بود به heuristic عمومی برمی‌گردیم
    if (nextSelector) {
      let manual;
      try { manual = document.querySelector(nextSelector); } catch { manual = null; }
      if (manual && isUsableControl(manual)) return manual;
    }
    const scored = new Map();
    const consider = (el, score) => { if (el && el.isConnected && !scored.has(el)) scored.set(el, score); };

    document.querySelectorAll('[rel~="next"]').forEach((el) => consider(el, 100));

    document.querySelectorAll('button, a, [role="button"], [onclick], [aria-label], [title]').forEach((el) => {
      if (el.tagName === 'IMG' || (el.closest && el.closest('.wtpdf-root'))) return;
      const label = [el.getAttribute('aria-label'), el.title, el.getAttribute('data-title')].filter(Boolean).join(' ');
      const cls = classText(el);
      const text = (el.textContent || '').trim();
      // هر چیزی که بوی «قبلی/بازگشت» بدهد قطعاً هدف نیست
      if (PREV_WORDS.test(label) || /prev|back/i.test(cls)) return;
      if (NEXT_WORDS.test(label)) { consider(el, 85); return; }
      if (/(^|[^a-z])(next|forward|nav-next|page-next)([^a-z]|$)/i.test(cls)) { consider(el, 65); return; }
      if (NEXT_WORDS.test(text) && text.length < 40) { consider(el, 35); return; }
      if (CHEVRON_ONLY.test(text) && text.length <= 3) consider(el, 25);
    });

    let best = null, bestScore = 0;
    scored.forEach((score, el) => {
      // تساوی امتیاز به نفع اولین المان در ترتیب سند است (Map ترتیب درج را حفظ می‌کند)
      if (score > bestScore && isUsableControl(el)) { best = el; bestScore = score; }
    });
    return best;
  };

  // تا آمدن تصویر تازه (یا رسیدن به زمان‌سنج) صبر می‌کند؛ تعداد تصاویر تازه را برمی‌گرداند
  const waitForNewImages = async (baseline) => {
    const deadline = Date.now() + T.clickTimeout;
    while (Date.now() < deadline) {
      if (cancelled) return 0;
      if (scanImages() > 0 || urls.length > baseline) {
        await sleep(T.settle);
        scanImages();
        return urls.length - baseline;
      }
      await sleep(T.poll);
    }
    scanImages();
    return urls.length - baseline;
  };

  // ---------- حالت ۲: ورق‌زدن خودکار ----------
  const runAuto = async () => {
    await sleep(300);
    scanImages();
    let page = 1, stuck = 0;
    say(`ورق‌زدن خودکار — صفحهٔ ${page} — ${urls.length} تصویر`);

    while (page < T.maxPages && !cancelled) {
      if (pageLimit > 0 && page >= pageLimit) {
        say(`به سقف ${pageLimit} صفحه رسیدیم؛ جمع‌آوری متوقف شد.\nدر مجموع ${urls.length} تصویر.`);
        return;
      }
      const btn = findNextButton();
      if (!btn) {
        say(`دکمهٔ «بعدی» پیدا نشد؛ به پایان رسیدیم.\nدر مجموع ${urls.length} تصویر جمع شد.`);
        return;
      }
      try { btn.scrollIntoView({ block: 'center', inline: 'center' }); } catch { /* بعضی المان‌ها scrollIntoView ندارند */ }
      await sleep(60);
      if (cancelled) return;
      btn.click();
      page += 1;

      const gained = await waitForNewImages(urls.length);
      if (cancelled) return;
      if (gained > 0) {
        stuck = 0;
        say(`ورق‌زدن خودکار — صفحهٔ ${page} — ${urls.length} تصویر جمع شد`);
      } else {
        stuck += 1;
        say(`صفحهٔ ${page}: تصویر تازه‌ای نیامد (تلاش ${stuck} از ${T.stuckLimit})`);
        if (stuck >= T.stuckLimit) {
          say(`تصویر تازه‌ای پیدا نشد؛ جمع‌آوری تمام شد.\nدر مجموع ${urls.length} تصویر.`);
          return;
        }
      }
    }
    if (!cancelled) say(`به سقف ${T.maxPages} صفحه رسیدیم؛ جمع‌آوری متوقف شد.\nدر مجموع ${urls.length} تصویر.`);
  };

  // ---------- حالت ۳: ورق‌زدن دستی (کاربر کلیک می‌کند، افزونه برمی‌دارد) ----------
  const runManual = async () => {
    let lastCount = -1;
    const refreshCount = () => {
      if (urls.length !== lastCount) {
        lastCount = urls.length;
        countEl.textContent = pageLimit > 0 && urls.length >= pageLimit
          ? `${urls.length} تصویر (به سقف ${pageLimit} رسیدی)`
          : `${urls.length} تصویر جمع شد`;
      }
    };
    scanImages();
    refreshCount();
    say('حالت دستی فعال است؛ تو صفحه‌ها را ورق بزن');

    // هر تغییر DOM (تعویض src، اضافه‌شدن img جدید و...) بلافاصله یک اسکن می‌خورد
    const observer = new MutationObserver((mutations) => {
      // تغییرات خود پنل افزونه نباید اسکن بی‌مورد بسازد
      if (mutations.every((m) => m.target && m.target.closest && m.target.closest('.wtpdf-root'))) return;
      scanImages();
      refreshCount();
    });
    observer.observe(document.documentElement, {
      subtree: true, childList: true, attributes: true,
      attributeFilter: ['src', 'srcset', 'style', 'class', 'data-src', 'data-url']
    });
    // پشتیبان دوره‌ای برای سایت‌هایی که تغییرشان را observer نمی‌گیرد
    const timer = setInterval(() => { scanImages(); refreshCount(); }, T.manualRescan);

    const outcome = await manualDone;
    observer.disconnect();
    clearInterval(timer);
    if (outcome === 'cancel') cancelled = true;
  };

  const runSelectedMode = async (selectedMode) => {
    if (selectedMode === 'scroll') return runScroll();
    if (selectedMode === 'auto') return runAuto();
    return runManual();
  };

  let usedGoogleBooks = false;
  let gbookResult = null;
  try {
    if (gbook) {
      if (effectiveMode === 'manual') {
        // حالت دستی گوگل‌بوک: پنل شناور، کاربر ورق می‌زند و هر صفحه فقط به اندازهٔ یک درخواست سبک برداشته می‌شود
        await runGoogleBooksManual();
        usedGoogleBooks = true;
      } else {
        // مسیر اختصاصی Google Books: فهرست کامل صفحه‌ها از API رسمی، بدون کلیک و بدون اسکن کاشی‌های DOM
        let gbRes = null;
        try {
          // اولویت با fetch هم‌مبدا داخل فریم reader است (طبیعی‌ترین درخواست، کمترین خطر throttle)
          gbRes = gbook.inFrame ? await runGoogleBooksWalkInPage() : await runGoogleBooks();
        } catch {
          if (cancelled) return { cancelled: true, count: 0, skippedInline: 0 };
          if (gbook.inFrame) {
            say('مسیر درون‌قاب Google Books جواب نداد؛ از service worker تلاش می‌شود...');
            await sleep(1000);
            try { gbRes = await runGoogleBooks(); }
            catch {
              if (cancelled) return { cancelled: true, count: 0, skippedInline: 0 };
            }
          } else {
            say('مسیر اختصاصی Google Books جواب نداد؛ اسکن عادی صفحه امتحان می‌شود...');
            await sleep(1200);
          }
        }
        if (gbRes && gbRes.ok && Array.isArray(gbRes.urls) && gbRes.urls.length) {
          gbRes.urls.forEach(add);
          usedGoogleBooks = true;
          gbookResult = gbRes;
        } else {
          await runSelectedMode(effectiveMode);
        }
      }
    } else {
      await runSelectedMode(effectiveMode);
    }

    if (cancelled) {
      if (card) {
        card.classList.add('wtpdf-cancel');
        say('عملیات با کلید ESC لغو شد.');
      }
      await sleep(effectiveMode === 'manual' ? 0 : 1200);
      return { cancelled: true, count: 0, skippedInline: 0 };
    }

    // اسکن نهایی تضمینی فقط برای مسیرهای DOM؛ در Google Books اسکن صفحه کاشی‌های ۲۵۶px بی‌ربط می‌آورد
    // حالت اسکرول پیش‌فرض اسکنر سخت‌گیر دارد و با تیک جستجوی عمیق اسکنر کامل قدیمی اجرا می‌شود
    if (!usedGoogleBooks) {
      if (effectiveMode === 'scroll') scanScrollMode();
      else scanImages();
    }
    if (urls.length === 0) {
      say(skippedInline ? `تصاویر داخلی پیدا شدند اما ${skippedInline} مورد از حد مجاز بزرگ‌تر بودند.` : 'هیچ تصویری پیدا نشد!');
      await sleep(3000);
      return { count: 0, skippedInline };
    }

    const notes = [];
    if (gbookResult && gbookResult.limited) notes.push('به سقف تعیین‌شده رسیدیم');
    if (gbookResult && gbookResult.failedPages) notes.push(`${gbookResult.failedPages} صفحهٔ غیرقابل‌پیش‌نمایش کنار گذاشته شد`);
    const gbNote = notes.length ? ` (${notes.join('؛ ')})` : '';
    say(effectiveMode === 'manual'
      ? `${urls.length} تصویر آماده است. در حال باز کردن پیش‌نمایش...`
      : `${urls.length} تصویر پیدا شد${gbNote}. در حال باز کردن پیش‌نمایش...`);
    const response = await chrome.runtime.sendMessage({
      type: 'WTPDF_URLS', urls, name: pdfName, pageUrl: location.href, skippedInline
    });
    if (!response || !response.ok) {
      throw new Error(`ذخیرهٔ فهرست تصویرها ناموفق بود${response && response.error ? `: ${response.error}` : ''}`);
    }
    await sleep(1500);
    return { count: urls.length, skippedInline };
  } finally {
    document.removeEventListener('keydown', onCancelKey, true);
    removeUi();
    window.__wtpdfRunning = false;
  }
}
