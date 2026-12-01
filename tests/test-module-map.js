'use strict';
// تست نگهبان «نقشهٔ ماژول‌ها» — قانون ۱۱ در AGENTS.md را اجرا می‌کند.
// چرا: راهنما (MODULES.md) و فهرست ماشینی (module-map.json) فقط وقتی به درد می‌خورند که
// با کد هم‌خوان بمانند. این تست جلوی «فایل تازه بدون توضیح» و «توضیح دست‌کاری‌شده» را می‌گیرد.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const MAP_PATH = path.join(ROOT, 'module-map.json');

let failures = 0;
function check(name, cond, extra) {
  if (cond) console.log('PASS:', name);
  else { failures++; console.log('FAIL:', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}

// ---------- ابزار: تبدیل الگوی ساده (فقط * و **) به regex ----------
function globToRegExp(pattern) {
  let out = '';
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === '*') {
      if (pattern[i + 1] === '*') { out += '.*'; i++; } else out += '[^/]*';
    } else if ('\\^$.|?+()[]{}'.includes(ch)) out += '\\' + ch;
    else out += ch;
  }
  return new RegExp('^' + out + '$');
}

function buildMatcher(patterns) {
  const regexes = (patterns || []).map(globToRegExp);
  return {
    file(rel) { return regexes.some((re) => re.test(rel)); },
    dir(rel) { const probe = rel.replace(/\/$/, '') + '/__probe__'; return regexes.some((re) => re.test(probe)); },
  };
}

// ---------- ابزار: پیمایش مخزن و فهرست فایل‌های تحت نظر ----------
function watchedFiles(map) {
  const exts = map.watchedExtensions || [];
  const skip = buildMatcher(map.ignore || []);
  const found = [];
  const walk = (rel) => {
    const abs = rel ? path.join(ROOT, rel) : ROOT;
    let entries;
    try { entries = fs.readdirSync(abs, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (skip.dir(childRel)) continue;
        walk(childRel);
      } else if (entry.isFile()) {
        if (skip.file(childRel)) continue;
        if (!exts.some((ext) => childRel.endsWith(ext))) continue;
        found.push(childRel);
      }
    }
  };
  walk('');
  // پوشه‌های ساخت‌شده در زمان اجرا (مثل .cache گزارش‌های تست) در .gitignore هستند
  // و نباید نقشه را قرمز کنند؛ پس همان فهرست را از خودِ git می‌پرسیم.
  const ignored = gitIgnored(found);
  return found.filter((file) => !ignored.has(file)).sort();
}

function gitIgnored(files) {
  if (!files.length) return new Set();
  const { execFileSync } = require('node:child_process');
  try {
    const out = execFileSync('git', ['check-ignore', '--stdin'], {
      cwd: ROOT, input: files.join('\n'), encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'],
    });
    return new Set(out.split('\n').map((line) => line.trim()).filter(Boolean));
  } catch (error) {
    // git با کد ۱ برمی‌گردد وقتی هیچ مسیری نادیده گرفته نشده باشد
    const out = error && error.stdout ? String(error.stdout) : '';
    return new Set(out.split('\n').map((line) => line.trim()).filter(Boolean));
  }
}

// ---------- ۱) ساختار فهرست ماشینی ----------
console.log('— ساختار module-map.json —');
const rawMap = fs.readFileSync(MAP_PATH, 'utf8');
const map = JSON.parse(rawMap);
check('module-map.json معتبر و خوانا است', map && typeof map === 'object');
check('schema نسخهٔ ۱ است', map.schema === 1, map.schema);
check('guide به MODULES.md اشاره می‌کند', map.guide === 'MODULES.md', map.guide);
check('تاریخ به‌روزرسانی قالب YYYY-MM-DD دارد', /^\d{4}-\d{2}-\d{2}$/.test(map.updated || ''), map.updated);
check('فهرست پسوندهای تحت نظر کامل است (.js/.cjs/.py/.html/.css/.json/.bat)',
  ['.js', '.cjs', '.py', '.html', '.css', '.json', '.bat'].every((ext) => (map.watchedExtensions || []).includes(ext)),
  map.watchedExtensions);
check('فهرست مستثنی‌ها پوشه‌های سنگین را رد می‌کند',
  ['node_modules/**', 'extension/vendor/**', 'extension/assets/**'].every((p) => (map.ignore || []).includes(p)),
  map.ignore);

const modules = Array.isArray(map.modules) ? map.modules : [];
check('حداقل یک ماژول تعریف شده است', modules.length >= 1, modules.length);
const ids = modules.map((m) => m.id);
check('شناسهٔ ماژول‌ها یکتا و انگلیسی/خط‌تیره است',
  new Set(ids).size === ids.length && ids.every((id) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(String(id))),
  ids.filter((id, i) => ids.indexOf(id) !== i));

const engineBad = modules.filter((m) => !m.title || String(m.title).trim().length < 3 ||
  !m.purpose || String(m.purpose).trim().length < 20 || !m.files || !Object.keys(m.files).length);
check('هر ماژول عنوان، هدف (دست‌کم ۲۰ نویسه) و دست‌کم یک فایل دارد', engineBad.length === 0,
  engineBad.map((m) => m.id));

// ---------- ۲) هر فایل دقیقاً یک‌جا، با توضیح ----------
console.log('\n— کامل‌بودن توضیح فایل‌ها —');
const owner = new Map();
const duplicates = [];
for (const module of modules) {
  for (const [file, desc] of Object.entries(module.files || {})) {
    if (owner.has(file)) duplicates.push(`${file} (${owner.get(file)} + ${module.id})`);
    else owner.set(file, module.id);
  }
}
check('هیچ فایلی در دو ماژول ثبت نشده است', duplicates.length === 0, duplicates);

const knownFiles = [...owner.keys()];
check('کلید هر ورودی یک مسیر نسبی سالم است (بدون ./ و ..)',
  knownFiles.every((file) => !file.startsWith('/') && !file.startsWith('./') && !file.includes('..')),
  knownFiles.filter((file) => file.startsWith('/') || file.startsWith('./') || file.includes('..')));

const missingOnDisk = knownFiles.filter((file) => !fs.existsSync(path.join(ROOT, file)));
check('هر فایلِ ثبت‌شده واقعاً روی دیسک هست (فایل حذف‌شده از نقشه پاک شود)', missingOnDisk.length === 0, missingOnDisk);

const descriptions = new Map();
for (const module of modules) {
  for (const [file, desc] of Object.entries(module.files || {})) descriptions.set(file, desc);
}
const badDesc = knownFiles.filter((file) => {
  const desc = descriptions.get(file);
  return typeof desc !== 'string' || desc.trim().length < 8 || /[\r\n\t]/.test(desc);
});
check('هر فایل یک توضیح فارسی یک‌خطی (دست‌کم ۸ نویسه) دارد', badDesc.length === 0, badDesc);

// ---------- ۳) پیمایش واقعی: فایل تحت نظر بدون توضیح نماند ----------
console.log('\n— پیمایش مخزن در برابر نقشه —');
const found = watchedFiles(map);
const foundSet = new Set(found);
const notInMap = found.filter((file) => !owner.has(file));
const notOnDisk = knownFiles.filter((file) => !foundSet.has(file));
check('هیچ فایل تحت نظری بدون ثبت در نقشه نیست', notInMap.length === 0,
  notInMap.length ? `${notInMap.length} فایل تازه: ${notInMap.slice(0, 10).join(' , ')}` : undefined);
check('هر ورودی نقشه فایلی تحت نظر است (نه فایل مستثنی)', notOnDisk.length === 0, notOnDisk.slice(0, 10));
check('تعداد فایل‌های نقشه با پیمایش می‌خواند', knownFiles.length === found.length,
  { map: knownFiles.length, disk: found.length });

// ---------- ۴) MODULES.md با نقشه هم‌خوان است ----------
console.log('\n— هم‌خوانی MODULES.md —');
const { build, BEGIN, END } = require('../scripts/build-modules-doc.cjs');
const guidePath = path.join(ROOT, map.guide);
check('فایل راهنما وجود دارد', fs.existsSync(guidePath), map.guide);
const guideText = fs.readFileSync(guidePath, 'utf8');
check('نشانه‌های بخش خودکار در راهنما هست', guideText.includes(BEGIN) && guideText.includes(END));

let built = null;
try { built = build(); } catch (error) { check('ساخت بخش خودکار بی‌خطا انجام می‌شود', false, String(error.message || error)); }
if (built) {
  check('بخش خودکار راهنما با module-map.json یکی است (ویرایش دستی ممنوع)',
    built.content === built.doc,
    'دستور رفع: npm run docs:modules');
  check('عنوان همهٔ ماژول‌ها در راهنما آمده است',
    modules.every((m) => guideText.includes(m.title)), modules.filter((m) => !guideText.includes(m.title)).map((m) => m.id));
}

// ---------- ۵) قانون در AGENTS.md و اتصال در package.json ----------
console.log('\n— اجرای قانون —');
const agents = fs.readFileSync(path.join(ROOT, 'AGENTS.md'), 'utf8');
check('AGENTS.md به MODULES.md اشاره می‌کند', agents.includes('MODULES.md'));
check('AGENTS.md به فهرست ماشینی اشاره می‌کند', agents.includes('module-map.json'));
check('AGENTS.md دستور بازسازی راهنما را نام می‌برد', agents.includes('docs:modules'));

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
check('دستور npm run docs:modules تعریف شده است',
  !!(pkg.scripts && pkg.scripts['docs:modules']) && pkg.scripts['docs:modules'].includes('build-modules-doc.cjs'),
  pkg.scripts && pkg.scripts['docs:modules']);
check('این تست داخل npm test اجرا می‌شود',
  !!(pkg.scripts && pkg.scripts.test) && pkg.scripts.test.includes('test-module-map.js'),
  pkg.scripts && pkg.scripts.test);
check('راهنمای ریشه به نقشه لینک می‌دهد',
  fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8').includes('MODULES.md'));

// ---------- نتیجه ----------
console.log('');
if (failures) {
  console.log(`${failures} FAILURE(S) — نقشه یا راهنما با کد هم‌خوان نیست (AGENTS.md، قانون ۱۱).`);
  process.exit(1);
}
assert.ok(true);
console.log(`ALL MODULE MAP TESTS PASSED (${modules.length} ماژول، ${knownFiles.length} فایل)`);
