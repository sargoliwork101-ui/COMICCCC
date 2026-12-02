'use strict';
// تست نگهبان «دسترسی به سایت‌ها» (نسخهٔ ۳.۴۰).
// چرا: افزونه دیگر در زمان نصب اجازهٔ «همهٔ سایت‌ها» نمی‌گیرد. هر سایت تازه یک‌بار پرسیده می‌شود،
// «همیشه اجازه بده» آن را قطع می‌کند، و کاربر می‌تواند از تنظیمات هر اجازه‌ای را پس بگیرد.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'extension/src');
let failures = 0;
const check = (name, cond, extra) => {
  if (cond) console.log('PASS:', name);
  else { failures++; console.log('FAIL:', name, extra !== undefined ? JSON.stringify(extra) : ''); }
};
const pause = () => new Promise((resolve) => setTimeout(resolve, 0));

// ---------- ۱) manifest: مجوز اجباری سراسری حذف شده، اختیاری شده ----------
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'extension/manifest.json'), 'utf8'));
const requiredHosts = manifest.host_permissions || [];
check('no required host permission for all sites',
  !requiredHosts.some((pattern) => pattern.includes('<all_urls>') || pattern === '*://*/*'), requiredHosts);
check('required host permissions name only the fixed services',
  JSON.stringify(requiredHosts) === JSON.stringify([
    'https://translate.googleapis.com/*', 'https://api.mymemory.translated.net/*',
    'https://generativelanguage.googleapis.com/*', 'https://api.openai.com/*',
    'https://openrouter.ai/*', 'https://api.avalai.ir/*',
    'https://api.github.com/*', 'https://codeload.github.com/*'
  ]), requiredHosts);

// هر نشانی‌ای که کدِ افزونه مستقیم صدا می‌زند باید یا در مجوز محدود باشد یا سایت کاربر (با پرسش).
const LINK_ONLY_HOSTS = new Set(['aistudio.google.com', 'platform.openai.com', 'docs.avalai.ir', 'openrouter.ai/docs', 'books.google.com']);
const requiredHostSet = new Set(requiredHosts.map((pattern) => String(pattern).replace(/^https:\/\//, '').replace(/\/\*$/, '')));
const codeHosts = new Map();
(function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { if (!['vendor', 'assets'].includes(entry.name)) walk(full); }
    else if (entry.name.endsWith('.js')) {
      const text = fs.readFileSync(full, 'utf8');
      for (const match of text.matchAll(/https:\/\/([a-z0-9.-]+\.[a-z]{2,})/gi)) {
        const host = match[1].toLowerCase();
        if (!codeHosts.has(host)) codeHosts.set(host, path.relative(ROOT, full));
      }
    }
  }
})(SRC);
const uncovered = [...codeHosts.keys()].filter((host) => !requiredHostSet.has(host) && !LINK_ONLY_HOSTS.has(host));
check('every fixed service host the code calls has a narrow host permission',
  uncovered.length === 0, uncovered.map((host) => `${host} (${codeHosts.get(host)})`));
check('all-sites access is optional now',
  Array.isArray(manifest.optional_host_permissions) && manifest.optional_host_permissions.includes('<all_urls>'),
  manifest.optional_host_permissions);
check('tool permissions are unchanged',
  ['activeTab', 'scripting', 'storage', 'declarativeNetRequest', 'downloads', 'clipboardWrite']
    .every((name) => manifest.permissions.includes(name)), manifest.permissions);
check('extension options page opens the site-access page',
  manifest.options_ui && manifest.options_ui.page === 'src/permissions/permissions.html' && manifest.options_ui.open_in_tab === true,
  manifest.options_ui);

// ---------- ۲) هستهٔ مجوز ----------
const hostAccess = require('../extension/src/core/host-access.js');
check('origin helpers drop non-web URLs and de-duplicate',
  JSON.stringify(hostAccess.originsFor([
    'https://a.com/x', 'https://a.com/y', 'http://b.com/z', 'chrome://settings', 'not a url'
  ])) === JSON.stringify(['https://a.com/*', 'http://b.com/*']),
  hostAccess.originsFor(['https://a.com/x', 'https://a.com/y', 'http://b.com/z', 'chrome://settings', 'not a url']));
check('hosts are shown without scheme and wildcard',
  JSON.stringify(hostAccess.hostsOf(['https://cdn.example.com/*'])) === JSON.stringify(['cdn.example.com']));

// chrome.permissions جعلی برای سنجش منطق
const granted = new Set();
const requests = [];
function installFakeChrome(options = {}) {
  const chrome = {
    permissions: {
      contains: async ({ origins }) => origins.every((origin) => origin === '<all_urls>' ? granted.has('<all_urls>') : granted.has(origin)),
      request: async ({ origins }) => {
        requests.push([...origins]);
        if (options.deny) return false;
        origins.forEach((origin) => granted.add(origin));
        return true;
      },
      remove: async ({ origins }) => {
        origins.forEach((origin) => granted.delete(origin));
        return true;
      },
      getAll: async () => ({ origins: [...granted] }),
      onAdded: { addListener() {}, removeListener() {} },
      onRemoved: { addListener() {}, removeListener() {} }
    }
  };
  globalThis.chrome = chrome;
  return chrome;
}

(async () => {
  installFakeChrome();
  granted.clear();
  check('missing reports every site while nothing is granted',
    JSON.stringify(await hostAccess.missing(['https://a.com/1', 'https://b.com/2', 'https://a.com/3'])) ===
      JSON.stringify(['https://a.com/*', 'https://b.com/*']));
  check('request stores exactly the asked origins and returns true',
    (await hostAccess.request(['https://a.com/*'])) === true && granted.has('https://a.com/*'));
  check('missing drops the site after granting',
    JSON.stringify(await hostAccess.missing(['https://a.com/1', 'https://b.com/2'])) === JSON.stringify(['https://b.com/*']));
  check('blanket grant silences every site prompt',
    (await hostAccess.requestAll()) === true && (await hostAccess.missing(['https://cdn.example.net/x'])).length === 0);
  check('granted sites list hides the blanket all-sites entry',
    JSON.stringify(await hostAccess.grantedSites()) === JSON.stringify(['https://a.com/*']),
    await hostAccess.grantedSites());
  check('revoke removes one site only',
    (await hostAccess.revoke(['https://a.com/*'])) === true && (await hostAccess.grantedSites()).length === 0);
  check('revoking the blanket makes the next prompt come back',
    (await hostAccess.revoke(hostAccess.ALL.origins)) === true &&
      (await hostAccess.hasAll()) === false &&
      (await hostAccess.missing(['https://new.site/x'])).length === 1);
  granted.add('https://a.com/*');
  granted.add('https://b.com/*');
  check('revokeAllSites clears site grants but keeps the blanket switch untouched',
    (await hostAccess.revokeAllSites()) === true && (await hostAccess.grantedSites()).length === 0);

  installFakeChrome({ deny: true });
  granted.clear();
  check('a denied prompt is not remembered',
    (await hostAccess.request(['https://denied.example/*'])) === false && granted.size === 0);

  // بدون API (مثلاً محیط تست) افزونه نباید کار را متوقف کند
  delete globalThis.chrome;
  check('without the permissions API nothing blocks the user',
    (await hostAccess.missing(['https://a.com/x'])).length === 0 && (await hostAccess.hasAll()) === true);

  // ---------- ۳) نوار اجازه در صفحهٔ پیش‌نمایش ----------
  const viewerHtml = fs.readFileSync(path.join(SRC, 'viewer/viewer.html'), 'utf8');
  const viewerJs = fs.readFileSync(path.join(SRC, 'viewer/viewer.js'), 'utf8');
  const viewerDom = new JSDOM(viewerHtml);
  const vdoc = viewerDom.window.document;
  check('viewer ships the permission bar with grant, blanket and skip buttons',
    ['hostAccessBar', 'hostAccessText', 'hostAccessGrant', 'hostAccessAll', 'hostAccessSkip']
      .every((id) => !!vdoc.getElementById(id)),
    [...vdoc.querySelectorAll('[id^=hostAccess]')].map((el) => el.id));
  check('viewer loads the shared permission helper before its own script',
    viewerHtml.indexOf('../core/host-access.js') > -1 &&
      viewerHtml.indexOf('../core/host-access.js') < viewerHtml.indexOf('viewer.js'));
  check('image loading waits for the permission answer',
    /if \(await ensureHostAccess\(/.test(viewerJs) &&
      /askHostAccess\(missing\)/.test(viewerJs) &&
      /HostAccess\.requestAll\(\)/.test(viewerJs));
  check('the bar lists at most three hosts and summarizes the rest',
    /slice\(0, 3\)/.test(viewerJs) && /سایت دیگر/.test(viewerJs));

  // ---------- ۴) popup: پرسش پیش از کار ----------
  const popupHtml = fs.readFileSync(path.join(SRC, 'popup/popup.html'), 'utf8');
  const popupJs = fs.readFileSync(path.join(SRC, 'popup/popup.js'), 'utf8');
  const pdoc = new JSDOM(popupHtml).window.document;
  const popupIds = ['siteAccessBar', 'siteAccessText', 'siteAccessGrant', 'siteAccessAll', 'sitesBtn'];
  check('popup ships the permission bar and the shield button',
    popupIds.every((id) => !!pdoc.getElementById(id)),
    popupIds.filter((id) => !pdoc.getElementById(id)));
  check('popup asks for access before scanning and before translating',
    (popupJs.match(/requirePageAccess\(tab\.url,/g) || []).length >= 2);
  check('popup opens the site-access page from the shield button',
    popupJs.includes("src/permissions/permissions.html"));
  check('popup never asks for permission without a click',
    !/chrome\.permissions\.request/.test(popupJs));

  // ---------- ۵) صفحهٔ تنظیمات دسترسی ----------
  const permHtml = fs.readFileSync(path.join(SRC, 'permissions/permissions.html'), 'utf8');
  const permDom = new JSDOM(permHtml, { runScripts: 'outside-only', url: 'chrome-extension://test/src/permissions/permissions.html' });
  const { window } = permDom;
  const state = { all: false, sites: ['https://comic-a.com/*', 'https://cdn-b.net/*'] };
  const revokes = [];
  window.HostAccess = {
    ALL: { origins: ['<all_urls>'] },
    hasAll: async () => state.all,
    requestAll: async () => { state.all = true; return true; },
    grantedSites: async () => [...state.sites],
    revoke: async (patterns) => {
      revokes.push(...patterns);
      if (patterns.includes('<all_urls>')) state.all = false;
      state.sites = state.sites.filter((site) => !patterns.includes(site));
      return true;
    },
    revokeAllSites: async () => { revokes.push('ALL'); state.sites = []; return true; },
    onChange: () => {}
  };
  const runPermPage = async () => {
    const dom = new JSDOM(permHtml, { runScripts: 'outside-only', url: 'chrome-extension://test/src/permissions/permissions.html' });
    dom.window.HostAccess = window.HostAccess;
    vm.runInContext(fs.readFileSync(path.join(SRC, 'permissions/permissions.js'), 'utf8'), dom.getInternalVMContext(), { filename: 'permissions.js' });
    await pause();
    return dom;
  };

  const page1 = await runPermPage();
  const doc1 = page1.window.document;
  check('settings page lists every granted site',
    doc1.querySelectorAll('#siteList .site-row').length === 2 &&
      /comic-a\.com/.test(doc1.getElementById('siteList').textContent) &&
      /cdn-b\.net/.test(doc1.getElementById('siteList').textContent),
    doc1.getElementById('siteList').textContent);
  check('settings page reports the blanket switch as off',
    /خاموش/.test(doc1.getElementById('blanketState').textContent) && /روشن کن/.test(doc1.getElementById('blanketToggle').textContent));

  doc1.getElementById('blanketToggle').click();
  await pause(); await pause();
  check('turning the blanket on requests all-sites access',
    state.all === true && /روشن/.test(doc1.getElementById('blanketState').textContent),
    doc1.getElementById('blanketState').textContent);
  check('blanket button flips to the off action', /خاموش کن/.test(doc1.getElementById('blanketToggle').textContent));

  const rows = doc1.querySelectorAll('#siteList .site-row');
  rows[0].querySelector('button').click();
  await pause(); await pause();
  check('revoking one site only drops that site',
    revokes.includes('https://comic-a.com/*') && state.sites.length === 1 &&
      doc1.querySelectorAll('#siteList .site-row').length === 1,
    { revokes, sites: state.sites });

  doc1.getElementById('blanketToggle').click();
  await pause(); await pause();
  check('turning the blanket off brings the per-site prompt back', state.all === false);

  doc1.getElementById('revokeAll').click();
  await pause(); await pause();
  check('revoke-all clears the remaining site grants',
    state.sites.length === 0 && !!doc1.getElementById('emptySites') &&
      !doc1.getElementById('emptySites').classList.contains('hidden'));

  state.all = true;
  const page2 = await runPermPage();
  check('settings page reflects an already granted blanket',
    /روشن/.test(page2.window.document.getElementById('blanketState').textContent));

  // ---------- ۶) راهنما و نقشهٔ ماژول ----------
  const help = fs.readFileSync(path.join(SRC, 'help/help.html'), 'utf8');
  check('extension help explains the per-site permission',
    /هر سایت تازه/.test(help) && /دسترسی به سایت/.test(help));
  const map = JSON.parse(fs.readFileSync(path.join(ROOT, 'module-map.json'), 'utf8'));
  const files = map.modules.flatMap((module) => Object.keys(module.files || {}));
  check('new permission page and helper are registered in the module map',
    files.includes('extension/src/permissions/permissions.js') &&
      files.includes('extension/src/core/host-access.js') &&
      files.includes('tests/test-extension-permissions.js'),
    files.filter((file) => /permissions|host-access/.test(file)));

  console.log('');
  if (failures) {
    console.log(`${failures} FAILURE(S) — دسترسی به سایت‌ها یا صفحهٔ تنظیماتش خراب شده است.`);
    process.exit(1);
  }
  assert.ok(true);
  console.log('ALL SITE ACCESS TESTS PASSED');
})().catch((error) => { console.error('TEST CRASH:', error); process.exit(2); });
