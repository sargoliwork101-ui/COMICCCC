// مجوز دسترسی به سایت‌ها (۳.۴۰)
// افزونه از نسخهٔ ۳.۴۰ هیچ دسترسی دائمی به «همهٔ سایت‌ها» نمی‌گیرد؛ هنگام نصب اجازه‌ای برای
// خواندن داده‌های سایت‌ها پرسیده نمی‌شود. هر وقت کاربر بخواهد از سایتی تصویر یا صفحه بگیرد،
// همان‌جا اجازه پرسیده می‌شود و اگر یک‌بار «همهٔ سایت‌ها» را تأیید کند، دیگر پرسیده نمی‌شود.
(function (root) {
  const ALL = { origins: ['<all_urls>'] };
  const hasApi = () => !!(root.chrome && root.chrome.permissions && root.chrome.permissions.request);

  function originPattern(url) {
    try {
      const parsed = new URL(String(url));
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
      return parsed.origin + '/*';
    } catch { return ''; }
  }

  function originsFor(urls) {
    const out = [];
    (Array.isArray(urls) ? urls : [urls]).forEach((url) => {
      const pattern = originPattern(url);
      if (pattern && !out.includes(pattern)) out.push(pattern);
    });
    return out;
  }

  function hostsOf(patterns) {
    return patterns.map((pattern) => String(pattern).replace(/^https?:\/\//, '').replace(/\/\*$/, ''));
  }

  async function hasAll() {
    if (!hasApi()) return true; // بدون API جلوی کار کاربر را نگیر
    try { return await root.chrome.permissions.contains(ALL); } catch { return true; }
  }

  async function contains(patterns) {
    if (!Array.isArray(patterns) || !patterns.length) return true;
    if (!hasApi()) return true;
    if (await hasAll()) return true;
    for (const pattern of patterns) {
      let granted = false;
      try { granted = await root.chrome.permissions.contains({ origins: [pattern] }); } catch { granted = true; }
      if (!granted) return false;
    }
    return true;
  }

  // نشانی‌هایی که هنوز اجازه ندارند؛ اگر «همهٔ سایت‌ها» تأیید شده باشد، فهرست خالی است.
  async function missing(urls) {
    const patterns = originsFor(urls);
    if (!patterns.length) return [];
    if (!hasApi()) return [];
    if (await hasAll()) return [];
    const out = [];
    for (const pattern of patterns) {
      let granted = false;
      try { granted = await root.chrome.permissions.contains({ origins: [pattern] }); } catch { granted = true; }
      if (!granted) out.push(pattern);
    }
    return out;
  }

  // باید از یک کلیک کاربر در صفحهٔ افزونه صدا زده شود.
  async function request(patterns) {
    const origins = (Array.isArray(patterns) ? patterns : [patterns]).filter(Boolean);
    if (!origins.length) return true;
    if (!hasApi()) return true;
    try { return await root.chrome.permissions.request({ origins }); } catch { return false; }
  }

  function requestAll() { return request(ALL.origins); }

  async function grantedSites() {
    if (!hasApi() || !root.chrome.permissions.getAll) return [];
    try {
      const all = await root.chrome.permissions.getAll();
      return (all && all.origins ? all.origins : []).filter((pattern) => !pattern.includes('<all_urls>'));
    } catch { return []; }
  }

  async function revoke(patterns) {
    const origins = (Array.isArray(patterns) ? patterns : [patterns]).filter(Boolean);
    if (!origins.length) return true;
    if (!hasApi()) return false;
    try { return await root.chrome.permissions.remove({ origins }); } catch { return false; }
  }

  async function revokeAllSites() {
    const sites = await grantedSites();
    if (!sites.length) return true;
    return revoke(sites);
  }

  function onChange(listener) {
    if (!root.chrome || !root.chrome.permissions || !root.chrome.permissions.onAdded) return () => {};
    const safe = () => { try { listener(); } catch { /* نمایش بعدی به‌روز می‌شود */ } };
    root.chrome.permissions.onAdded.addListener(safe);
    if (root.chrome.permissions.onRemoved) root.chrome.permissions.onRemoved.addListener(safe);
    return () => {
      try { root.chrome.permissions.onAdded.removeListener(safe); } catch { /* بی‌اهمیت */ }
      try { if (root.chrome.permissions.onRemoved) root.chrome.permissions.onRemoved.removeListener(safe); } catch { /* بی‌اهمیت */ }
    };
  }

  const api = {
    ALL, originPattern, originsFor, hostsOf,
    hasAll, contains, missing, request, requestAll,
    grantedSites, revoke, revokeAllSites, onChange
  };
  root.HostAccess = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
