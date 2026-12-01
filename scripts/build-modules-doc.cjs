'use strict';
// سازندهٔ بخش «فهرست ماژول‌ها» در MODULES.md از روی module-map.json.
// چرا: توضیح ۱۵۰+ فایل را نمی‌شود دستی در دو جا هم‌خوان نگه داشت؛ فقط یک منبع
// حقیقت (module-map.json) داریم و این فایل جدول‌ها را از آن می‌سازد.
//   node scripts/build-modules-doc.cjs          → بازنویسی بخش خودکار
//   node scripts/build-modules-doc.cjs --check  → فقط بررسی هم‌خوانی (برای تست)
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const MAP = path.join(ROOT, 'module-map.json');
const DOC = path.join(ROOT, 'MODULES.md');
const BEGIN = '<!-- modules:begin -->';
const END = '<!-- modules:end -->';

function esc(text) {
  return String(text == null ? '' : text).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function renderModule(module) {
  const lines = [];
  lines.push(`### ${esc(module.title)}`);
  lines.push('');
  lines.push(`- **شناسه:** \`${module.id}\``);
  lines.push(`- **چه می‌کند:** ${esc(module.purpose)}`);
  const entry = (module.entry || []).map((item) => `\`${item}\``).join(' · ');
  if (entry) lines.push(`- **از کجا اجرا/باز می‌شود:** ${entry}`);
  lines.push('');
  if (Array.isArray(module.rules) && module.rules.length) {
    lines.push('**قواعد این ماژول**');
    lines.push('');
    module.rules.forEach((rule) => lines.push(`- ${esc(rule)}`));
    lines.push('');
  }
  const files = Object.keys(module.files || {}).sort();
  lines.push(`**فایل‌ها (${files.length})**`);
  lines.push('');
  lines.push('| فایل | کارش |');
  lines.push('|---|---|');
  files.forEach((file) => lines.push(`| \`${file}\` | ${esc(module.files[file])} |`));
  lines.push('');
  return lines.join('\n');
}

function renderBody(map) {
  const total = map.modules.reduce((sum, module) => sum + Object.keys(module.files || {}).length, 0);
  const head = [
    `> این بخش خودکار ساخته می‌شود (${map.modules.length} ماژول، ${total} فایل).`,
    '> برای تغییر متن آن، `module-map.json` را ویرایش و `npm run docs:modules` را اجرا کنید؛',
    '> ویرایش دستی این بخش با تست نگهبان رد می‌شود.',
    '',
  ].join('\n');
  return head + '\n' + map.modules.map(renderModule).join('\n');
}

function splitDoc(doc) {
  const begin = doc.indexOf(BEGIN);
  const end = doc.indexOf(END);
  if (begin < 0 || end < 0 || end < begin) {
    throw new Error(`نشانه‌های ${BEGIN} و ${END} در MODULES.md پیدا نشد`);
  }
  return { head: doc.slice(0, begin + BEGIN.length), tail: doc.slice(end) };
}

function build() {
  const map = JSON.parse(fs.readFileSync(MAP, 'utf8'));
  const doc = fs.readFileSync(DOC, 'utf8');
  const { head, tail } = splitDoc(doc);
  const content = `${head}\n\n${renderBody(map)}\n${tail}`;
  return { map, doc, content };
}

function main(argv) {
  const check = argv.includes('--check');
  const { content, doc } = build();
  if (check) {
    if (content !== doc) {
      console.error('MODULES.md با module-map.json هم‌خوان نیست. دستور `npm run docs:modules` را اجرا کنید.');
      return 1;
    }
    console.log('PASS: MODULES.md با module-map.json هم‌خوان است');
    return 0;
  }
  if (content !== doc) fs.writeFileSync(DOC, content);
  console.log(`MODULES.md به‌روز شد (${content.length} نویسه)`);
  return 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));

module.exports = { build, renderBody, renderModule, BEGIN, END };
