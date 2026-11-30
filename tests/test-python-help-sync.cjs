'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
require('../python_app/comic_studio/static/help-guide.js');
const guide=globalThis.ComicHelpGuide;
const overview=guide.HELP_SECTIONS.find(s=>s.id==='overview');
const text=overview.features.join(' ');
for(const phrase of ['۳.۲۸','راهنمای کامل افزونه','ذخیره و بازیابی چیدمان','OCR و ترجمه حذف نشده‌اند','دکمهٔ جداگانهٔ فقط OCR ندارد','ذخیرهٔ متن‌ها (TXT)','هر سه روش','۳.۲۸ گروه «ورود فایل'])assert.ok(text.includes(phrase),phrase);
// The extension is at 3.28; the guide must not keep advertising an older release.
assert.ok(!text.includes('نسخهٔ ۳.۱۶')&&!text.includes('نسخهٔ ۳.۱۵'));
// Pin the cache-busting query to whatever APP_VERSION currently is, so a version
// bump cannot leave the guide cached at an older revision.
const appVersion = fs.readFileSync('python_app/comic_studio/__init__.py','utf8').match(/APP_VERSION\s*=\s*"([^"]+)"/)[1];
const indexHtml = fs.readFileSync('python_app/comic_studio/static/index.html','utf8');
// Every asset link is cache-busted, and all of them carry the SAME version.
// 4.91 shipped with a bumped APP_VERSION while eight <script> tags still said
// ?v=4.90, so browsers kept serving the previous app.js and a real bug fix
// never reached the user. Assert the whole set, not just help-guide.js.
const assetVersions = [...indexHtml.matchAll(/\?v=([0-9][0-9.]*)/g)].map(m => m[1]);
assert.ok(assetVersions.length >= 10, `expected every static asset to be cache-busted, found ${assetVersions.length}`);
const staleVersions = [...new Set(assetVersions)].filter(v => v !== appVersion);
assert.deepEqual(staleVersions, [], `assets still cached under ${staleVersions.join(', ')} but APP_VERSION is ${appVersion}`);
assert.ok(indexHtml.includes(`/help-guide.js?v=${appVersion}`), `help-guide.js must be cache-busted with ${appVersion}`);
console.log(`PASS: Python help revision ${appVersion} documents extension 3.28 without changing Studio features`);
