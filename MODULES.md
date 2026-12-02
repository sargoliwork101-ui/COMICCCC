# راهنمای بخش‌های برنامه (نقشهٔ ماژول‌ها)

این فایل «نقشهٔ» برنامه است: می‌گوید هر بخش چیست، چه کاری می‌کند، از کجا اجرا می‌شود و
کدام فایل‌ها داخلش هستند. هدفش این است که هر کسی — حتی کسی که برنامه‌نویسی بلد نیست —
بفهمد هر قسمت چه نقشی دارد و برای یک تغییر مشخص باید کجا را ببیند.

- **منبع ماشینی:** `module-map.json` (فهرست همهٔ فایل‌های کد با یک خط توضیح)
- **سازندهٔ جدول‌های این فایل:** `npm run docs:modules` (فایل `scripts/build-modules-doc.cjs`)
- **نگهبان:** `tests/test-module-map.js` که داخل `npm test` اجرا می‌شود

---

## ۱) قانون: هر تغییری باید همین فایل را به‌روز کند

> **قانون ۱۱ (مصوب ۱۴۰۴/۰۹/۱۰ — 2026-12-01):** هر کسی — انسان یا هوش مصنوعی — که
> برنامه را تغییر می‌دهد، **باید** همان نوبت این فایل (`MODULES.md`) و فهرست ماشینی
> (`module-map.json`) را با تغییر خودش هم‌خوان کند؛ فایل تازه، فایل حذف‌شده، تغییر نقش
> یک فایل و قابلیت تازه باید اینجا نوشته شود. تغییر بدون به‌روزکردن این فایل ناتمام است.

این قانون با تست اجرا می‌شود، نه با حافظهٔ آدم‌ها. اگر فایلی از نوع کد اضافه یا حذف شود و
نقشه به‌روز نشود، `npm test` شکست می‌خورد و کار تمام‌شده حساب نمی‌شود.

### سه قدم برای هر تغییر

1. فایل را در `module-map.json`، داخل ماژول مربوطه، با یک خط توضیح فارسی اضافه/حذف کنید.
2. `npm run docs:modules` را اجرا کنید تا جدول‌های پایین این فایل بازسازی شوند.
3. `npm test` بگیرید (نگهبان نقشه + تست‌های معمول).

اگر فقط رفتار یک فایل عوض شد و فایل تازه‌ای اضافه نشد، همان یک خط توضیح (یا «قواعد این ماژول»)
را در `module-map.json` اصلاح کنید و قدم ۲ و ۳ را تکرار کنید.

---

## ۲) نقشهٔ کلی در یک نگاه

برنامه دو محصول جدا دارد که فقط «راهنما» و «ظاهر» را بین هم تقسیم می‌کنند:

| لایه | چیست | زبان | کجا |
|---|---|---|---|
| **افزونهٔ Chrome (HASAYA)** | جمع‌آوری تصویرهای کمیک/وب‌تون از صفحهٔ باز، مرتب‌سازی، برش، OCR، ترجمه و خروجی PDF/تصویر | JavaScript | `extension/` |
| **HaSaYa Studio** | برنامهٔ محلی OCR و ویرایش متن روی تصویر برای کتاب، مقاله، جدول و کمیک؛ خروجی PDF/ZIP/DOCX/PPTX/TXT | Python (سرور محلی) + رابط مرورگر | `python_app/` |
| **ابزارهای فروشنده** | صدور مجوز و ساخت بستهٔ نصب آفلاین ویندوز | Python | `python_app/license_tool/`، `python_app/offline_packaging/` |
| **تست و کیفیت** | تست‌های افزونه، تست‌های Studio و اجراکنندهٔ تجمیعی | JS + Python | `tests/`، `python_app/tests/`، `scripts/` |

هیچ‌کدام از این چهار بخش به سرور بیرونی نیاز ندارد، جز سرویس‌های ترجمهٔ آنلاین که خودِ
کاربر انتخاب می‌کند.

---

## ۳) جریان کار (از کلیک کاربر تا فایل خروجی)

**الف) افزونه — یک مسیر کامل**

1. آیکون افزونه → `src/popup/popup.js` روش جمع‌آوری و تنظیم‌ها را می‌خواند و یک «job» در `chrome.storage.local` می‌گذارد.
2. `src/background.js` آن job را برمی‌دارد: اسکرول می‌کند یا دکمهٔ بعدی را می‌زند و نشانی تصویرها را جمع می‌کند.
3. تب پیش‌نمایش (`src/viewer/viewer.html` + `viewer.js`) تصویرها را می‌گیرد، کارت می‌سازد و اگر کتاب بلند باشد فایل‌ها را با `src/core/item-bank.js` روی دیسک مرورگر نگه می‌دارد.
4. ویرایش‌ها (ترتیب، گروه، برش) در همان تب است؛ OCR و ترجمهٔ تصویر با `src/core/ocr.js`، `src/core/translate.js`، `src/core/ai-translate.js` و `src/viewer/trans.js` انجام می‌شود.
5. دکمهٔ «خروجی» → پنجرهٔ تنظیمات → `src/core/pdfbuilder.js` فایل PDF یا تصویرهای جدا را می‌سازد.

**ب) Studio — یک مسیر کامل**

1. `run.py` / `start_windows.bat` → `comic_studio/__main__.py` سرور محلی را روی `127.0.0.1` بالا می‌آورد و مرورگر را باز می‌کند.
2. `static/index.html` + `static/app.js` رابط را می‌سازند؛ درخواست‌ها به مسیرهای `comic_studio/main.py` می‌روند.
3. پروژه و تصویرها در `store.py` و `paths.py` روی دیسک ذخیره می‌شوند (نوشتن اتمیک).
4. OCR: `ocr.py` با موتورهای `ocr_worker.py` / `rapid_process.py`؛ پیش‌پردازش با `ocr_filters.py` و `document_enhancement.py`؛ گروه‌بندی با `ocr_grouping.py`؛ اصلاح فارسی با `persian_ocr_post.py`.
5. ترجمه: `translation.py` (+ `translation_plan.py`، `context_*.py`، `local_nmt.py`).
6. خروجی: `exporter.py` فایل PDF/ZIP/DOCX/PPTX/TXT را می‌سازد؛ واترمارک با `watermark_render.py`.

---

## ۴) «می‌خواهم این را عوض کنم» → کجا را ببینم؟

| می‌خواهم… | برو سراغ |
|---|---|
| رفتار جمع‌آوری تصویر از صفحه (اسکرول/ورق‌زدن، Google Books) | `extension/src/background.js` |
| کنترل‌ها و پیام‌های پنجرهٔ کوچک افزونه | `extension/src/popup/popup.js` و `popup.html` |
| ظاهر کارت‌ها، پنجرهٔ خروجی، لایه‌های پیش‌نمایش | `extension/src/viewer/viewer.js` و `viewer.css` |
| ساختار فایل PDF (صفحه، چسبیده، دو تصویر در یک صفحه) | `extension/src/core/pdfbuilder.js` |
| مصرف حافظه در کتاب‌های بلند | `extension/src/viewer/viewer.js` (بخش «بودجهٔ حافظه») و `extension/src/core/item-bank.js` |
| خواندن متن تصویر در افزونه | `extension/src/core/ocr.js` |
| ترجمه در افزونه (سرویس‌ها، کلیدها، مهلت) | `extension/src/core/translate.js`، `ai-translate.js`، `*ai-settings/settings.js` |
| ترجمهٔ صفحهٔ وب (کپی صفحه) | `extension/src/page-translator/content.js` |
| متن راهنمای افزونه | `extension/src/help/help.html` |
| مسیرهای API برنامهٔ Studio | `python_app/comic_studio/main.py` |
| محل ذخیرهٔ پروژه‌ها و نوشتن اتمیک | `python_app/comic_studio/store.py`، `paths.py` |
| موتور و مدل OCR، زبان‌ها و دقت | `python_app/comic_studio/ocr.py` و `ocr_worker.py` |
| ترجمه (Gemini/OpenAI/OpenRouter/AvalAI/آفلاین) | `python_app/comic_studio/translation.py`، `local_nmt.py` |
| خروجی PDF/DOCX/PPTX/TXT/ZIP | `python_app/comic_studio/exporter.py` |
| مجوز، آزمایش ۲۴ ساعته، رمز ورود | `python_app/comic_studio/license_guard.py` |
| ظاهر و رفتار رابط Studio | `python_app/comic_studio/static/app.js` و `style.css` |
| متن راهنمای داخل Studio | `python_app/comic_studio/static/help-guide.js` |
| ساخت بستهٔ نصب ویندوز | `python_app/offline_packaging/build_offline_package.py` |
| اجرای همهٔ تست‌ها با هم | `scripts/studio-checks.cjs` |

---

## ۵) فهرست ماژول‌ها

<!-- modules:begin -->

> این بخش خودکار ساخته می‌شود (23 ماژول، 168 فایل).
> برای تغییر متن آن، `module-map.json` را ویرایش و `npm run docs:modules` را اجرا کنید؛
> ویرایش دستی این بخش با تست نگهبان رد می‌شود.

### پیکربندی ریشهٔ مخزن

- **شناسه:** `root-config`
- **چه می‌کند:** فرمان‌های npm و قواعد ایستای کد. هر ابزار تازه‌ای که به اجرای تست یا lint اضافه می‌شود اینجا ثبت می‌شود و فهرست نام‌های سراسری مشترک اسکریپت‌های افزونه در eslint.config.mjs نگه داشته می‌شود.
- **از کجا اجرا/باز می‌شود:** `npm test` · `npm run lint` · `npm run test:studio`

**قواعد این ماژول**

- نام‌های سراسری مشترک اسکریپت‌ها فقط در eslint.config.mjs اضافه شوند، نه با کامنت disable.

**فایل‌ها (3)**

| فایل | کارش |
|---|---|
| `eslint.config.mjs` | قواعد باگ‌یاب ESLint و فهرست نام‌های سراسری مشترک بین اسکریپت‌های کلاسیک افزونه |
| `module-map.json` | همین فهرست ماشینی ماژول‌ها؛ تست نگهبان آن را با فایل‌های واقعی می‌سنجد |
| `package.json` | فرمان‌های npm، نسخهٔ بستهٔ افزونه و ابزارهای dev (jsdom، eslint، puppeteer) |

### پوستهٔ افزونهٔ Chrome

- **شناسه:** `extension-shell`
- **چه می‌کند:** نقطهٔ ورود افزونه: مجوزها، نسخه، service worker و مسیر صفحه‌ها. background.js مغز پس‌زمینه است: تشخیص صفحه، اجرای روش‌های جمع‌آوری (اسکرول / ورق‌زدن خودکار / دستی)، مسیر اختصاصی Google Books و ردوبدل پیام بین popup و تب پیش‌نمایش.
- **از کجا اجرا/باز می‌شود:** `chrome://extensions → Load unpacked` · `popup → شروع و پیش‌نمایش`

**قواعد این ماژول**

- افزودن مجوز تازه به manifest باید در MODULES.md و راهنمای داخل برنامه هم توضیح داده شود.
- background.js نباید به DOM صفحه وابسته شود؛ کارهای صفحه با scripting/content انجام می‌شود.

**فایل‌ها (2)**

| فایل | کارش |
|---|---|
| `extension/manifest.json` | مجوزها، نسخه (۳.۳۶)، service worker، آیکون‌ها و CSP |
| `extension/src/background.js` | پس‌زمینه: ناوبری/ورق‌زدن، جمع‌آوری تصویر، مسیر Google Books، پیام‌ها و ذخیرهٔ job |

### هستهٔ مشترک افزونه

- **شناسه:** `extension-core`
- **چه می‌کند:** منطق خالص و قابل‌تست افزونه که به ظاهر وابسته نیست: ساخت PDF، خواندن متن تصویر (Tesseract)، جای‌گذاری متن فارسی روی تصویر، ترجمهٔ آنلاین، ترجمهٔ AI، دستکاری ایمن متن صفحه، انبار IndexedDB تبدیل PDF و انبار موقت تصویرها.
- **از کجا اجرا/باز می‌شود:** `از viewer/popup با نام‌های سراسری PdfBuilder، OcrTools، Typeset، TranslateTools، AiTranslateTools، PDFImportStore، ItemBank`

**قواعد این ماژول**

- این فایل‌ها نباید به DOM یا chrome.* وابسته شوند (به‌جز ذخیره‌سازها) تا در node/jsdom تست‌پذیر بمانند.
- API هر ماژول با نام سراسری همان فایل منتشر می‌شود؛ نام تابع‌ها را بدون به‌روزکردن مصرف‌کننده‌ها عوض نکن.

**فایل‌ها (9)**

| فایل | کارش |
|---|---|
| `extension/src/core/ai-translate.js` | ترجمه با سرویس AI انتخابی کاربر (Gemini/OpenAI/OpenRouter/AvalAI) |
| `extension/src/core/host-access.js` | مجوز اختیاری دسترسی به سایت‌ها: پرسیدن، ثبت و پس‌گرفتن اجازه |
| `extension/src/core/item-bank.js` | انبار موقت تصویرها روی دیسک برای کتاب‌های بلند (IndexedDB) |
| `extension/src/core/ocr.js` | OCR محلی با Tesseract و گروه‌بندی خط‌ها به حباب/بلوک |
| `extension/src/core/page-translation.js` | کمکی‌های ایمن متن صفحه برای کپی ترجمه‌شده (بدون بازنویسی HTML) |
| `extension/src/core/pdf-import-store.js` | انبار IndexedDB بین تب پیش‌نمایش و تب تبدیل PDF |
| `extension/src/core/pdfbuilder.js` | ساخت PDF از تصویرها (هر تصویر یک صفحه، چسبیده یا اندازهٔ یکسان) |
| `extension/src/core/translate.js` | ترجمهٔ آنلاین (Google با جایگزین MyMemory) |
| `extension/src/core/typeset.js` | پاک‌کردن متن قدیمی و نوشتن ترجمهٔ فارسی روی تصویر |

### پنجرهٔ popup افزونه

- **شناسه:** `extension-popup`
- **چه می‌کند:** پنجرهٔ کوچک روی آیکون افزونه: انتخاب روش جمع‌آوری، حداکثر صفحه، جستجوی عمیق، انتخابگر دستی، شروع کار، بررسی به‌روزرسانی و ورود به «تبدیل PDF به تصویر».
- **از کجا اجرا/باز می‌شود:** `کلیک روی آیکون افزونه`

**قواعد این ماژول**

- popup فقط تنظیم می‌کند و job را در chrome.storage.local می‌گذارد؛ جمع‌آوری واقعی در background.js و تب پیش‌نمایش است.
- متن دکمه‌ها و پیام‌ها باید با راهنمای افزونه هم‌خوان بماند.

**فایل‌ها (5)**

| فایل | کارش |
|---|---|
| `extension/src/popup/popup.css` | ظاهر popup در تم روشن/تیره |
| `extension/src/popup/popup.html` | ساختار پنجرهٔ popup و همهٔ کنترل‌های شروع |
| `extension/src/popup/popup.js` | منطق popup: ساخت job، انتخاب روش، بررسی صفحه و پیام‌ها |
| `extension/src/popup/update-channel.js` | شاخهٔ مبنای بررسی به‌روزرسانی (main یا شاخهٔ ساخت) |
| `extension/src/popup/update.js` | بررسی نسخهٔ تازه از GitHub و دانلود ZIP با تأیید کاربر |

### تب پیش‌نمایش و ویرایش

- **شناسه:** `extension-viewer`
- **چه می‌کند:** قلب تجربهٔ کاربر: کارت‌های تصویر، انتخاب و ترتیب، گروه‌بندی، برش، بزرگ‌نمایی، ساخت PDF/تصاویر جدا، OCR و ترجمهٔ تصویرها، ویرایشگر متن روی تصویر و مدیریت حافظه برای کتاب‌های بلند.
- **از کجا اجرا/باز می‌شود:** `viewer.html?job=... از popup`

**قواعد این ماژول**

- منطق مشترک را در core بگذار، نه اینجا؛ این فایل‌ها فقط چیدمان و جریان رابط‌اند.
- برای کتاب بلند، فایل تصویر را هرگز بی‌دلیل در RAM نگه ندار: از ensureItemBlob/loadFromDisk و releaseItemMemory استفاده کن.
- هر رفتار تازه در viewer باید یک بررسی در tests/test-dom.js یا تست مرورگر داشته باشد.

**فایل‌ها (6)**

| فایل | کارش |
|---|---|
| `extension/src/viewer/output-dialog.js` | پنجرهٔ تنظیمات خروجی (نوع، گزینه‌ها، نام فایل) |
| `extension/src/viewer/result-dialog.js` | پنجرهٔ گزارش پایان کار و دکمهٔ دانلود (فقط نمایش) |
| `extension/src/viewer/trans.js` | OCR/ترجمهٔ تصویرها و ویرایشگر متن روی تصویر |
| `extension/src/viewer/viewer.css` | ظاهر شبکهٔ کارت‌ها و پنجره‌های پیش‌نمایش |
| `extension/src/viewer/viewer.html` | ساختار صفحهٔ پیش‌نمایش، کارت‌ها، پنجرهٔ خروجی، کراپ و لایت‌باکس |
| `extension/src/viewer/viewer.js` | جریان اصلی پیش‌نمایش: دریافت، کارت، ترتیب، گروه، کراپ، خروجی، بودجهٔ حافظه |

### ترجمهٔ صفحهٔ وب

- **شناسه:** `extension-page-translator`
- **چه می‌کند:** اسکریپتی که فقط در «کپی» صفحه تزریق می‌شود: انتخاب پاراگراف با کلیک، ترجمهٔ انتخاب‌شده‌ها، نگه‌داشتن نسخه‌های قبلی و نوار پایین صفحه. صفحهٔ اصلی هرگز دست نمی‌خورد.
- **از کجا اجرا/باز می‌شود:** `popup → ترجمهٔ همین صفحه (تب کپی)`

**قواعد این ماژول**

- هیچ چیز در صفحهٔ اصلی تغییر نمی‌کند؛ فقط کپی.
- کد، فرم، دکمه و صفحه‌های داخلی مرورگر ترجمه نمی‌شوند.

**فایل‌ها (1)**

| فایل | کارش |
|---|---|
| `extension/src/page-translator/content.js` | انتخاب و ترجمهٔ پاراگراف‌ها در کپی صفحه + نوار ترجمه |

### تبدیل PDF به تصویر

- **شناسه:** `extension-pdf-import`
- **چه می‌کند:** تب مستقل تبدیل PDF: هر صفحه با PDF.js به PNG می‌شود و از طریق IndexedDB به تب پیش‌نمایش برمی‌گردد تا انتخاب، ترتیب، برش، OCR و خروجی معمول روی آن کار کند. فایل به هیچ سروری نمی‌رود.
- **از کجا اجرا/باز می‌شود:** `popup → تبدیل PDF به تصویر`

**قواعد این ماژول**

- تبدیل در مرورگر انجام می‌شود؛ آپلود ممنوع.
- سقف ابعاد/حافظهٔ صفحه‌های بزرگ حفظ شود.

**فایل‌ها (3)**

| فایل | کارش |
|---|---|
| `extension/src/pdf-import/pdf-import.css` | ظاهر صفحهٔ تبدیل PDF |
| `extension/src/pdf-import/pdf-import.html` | ساختار صفحهٔ تبدیل PDF |
| `extension/src/pdf-import/pdf-import.js` | خواندن PDF با PDF.js، رندر صفحه‌ها و تحویل به پیش‌نمایش |

### تنظیمات API هوش مصنوعی

- **شناسه:** `extension-ai-settings`
- **چه می‌کند:** صفحهٔ افزونه برای واردکردن مدل و کلید هر سرویس، افزودن چند کلید، تست اتصال و ذخیره در حافظهٔ محلی مرورگر. متن کمیک یا صفحه هرگز برای «تست» فرستاده نمی‌شود.
- **از کجا اجرا/باز می‌شود:** `popup → آیکون چرخ‌دنده`

**قواعد این ماژول**

- کلیدها فقط در chrome.storage.local و هرگز در کد یا خروجی‌ها.
- تست اتصال باید با جملهٔ ثابت باشد، نه متن کاربر.

**فایل‌ها (3)**

| فایل | کارش |
|---|---|
| `extension/src/ai-settings/settings.css` | ظاهر صفحهٔ تنظیمات API |
| `extension/src/ai-settings/settings.html` | ساختار صفحهٔ تنظیمات API |
| `extension/src/ai-settings/settings.js` | ذخیره/حذف کلیدها، انتخاب مدل و تست اتصال هر سرویس |

### دسترسی به سایت‌ها (تنظیمات افزونه)

- **شناسه:** `extension-permissions`
- **چه می‌کند:** صفحه‌ای که از دکمهٔ سپر پنجرهٔ popup یا «تنظیمات افزونه» باز می‌شود: نمایش سایت‌های مجاز، روشن و خاموش‌کردن اجازهٔ همیشگی، و لغو اجازهٔ هر سایت. مجوز همهٔ سایت‌ها اختیاری است و در زمان نصب پرسیده نمی‌شود.
- **از کجا اجرا/باز می‌شود:** `دکمهٔ سپر در popup` · `تنظیمات افزونه (chrome://extensions → Options)`

**قواعد این ماژول**

- هیچ مجوز اجباری برای خواندن دادهٔ سایت‌ها در manifest اضافه نمی‌شود.
- هر درخواست اجازه از یک کلیک کاربر شروع می‌شود.

**فایل‌ها (3)**

| فایل | کارش |
|---|---|
| `extension/src/permissions/permissions.css` | ظاهر صفحهٔ دسترسی |
| `extension/src/permissions/permissions.html` | ساختار صفحهٔ دسترسی |
| `extension/src/permissions/permissions.js` | منطق فهرست سایت‌ها، کلید همیشگی و لغو اجازه |

### راهنمای داخلی افزونه

- **شناسه:** `extension-help`
- **چه می‌کند:** راهنمای کامل و جست‌وجوپذیر افزونه (۸ فصل) که از منوی همهٔ صفحه‌ها باز می‌شود. هر قابلیت تازه باید هم‌زمان اینجا ثبت شود.
- **از کجا اجرا/باز می‌شود:** `آیکون راهنما در هر صفحهٔ افزونه`

**قواعد این ماژول**

- هیچ قابلیتی بدون مدخل در این راهنما منتشر نمی‌شود.

**فایل‌ها (3)**

| فایل | کارش |
|---|---|
| `extension/src/help/help.css` | ظاهر راهنما |
| `extension/src/help/help.html` | متن ۸ فصل راهنما (جمع‌آوری، مرتب‌سازی، خروجی، OCR، ترجمهٔ وب، PDF، حریم خصوصی، رفع اشکال) |
| `extension/src/help/help.js` | فصل‌بندی، جست‌وجو و ناوبری راهنما |

### ظاهر مشترک صفحه‌های افزونه

- **شناسه:** `extension-shared`
- **چه می‌کند:** استایل و اسکریپت مشترک صفحه‌های افزونه: تم روشن/تیره، سربرگ، دکمه‌ها و لینک راهنما؛ هیچ داده‌ای از کاربر نمی‌خواند.
- **از کجا اجرا/باز می‌شود:** `همهٔ صفحه‌های افزونه`

**قواعد این ماژول**

- تغییر ظاهر باید هر پنج صفحه را با هم هماهنگ نگه دارد (تست ظاهری دارد).

**فایل‌ها (3)**

| فایل | کارش |
|---|---|
| `extension/src/shared/studio-ui.css` | هم‌شکلی صفحه‌های افزونه با ظاهر Studio |
| `extension/src/shared/studio-ui.js` | اسکریپت مشترک ظاهر (انتخاب تم و لینک راهنما) |
| `extension/src/shared/style.css` | پایهٔ ظاهر: رنگ‌ها، تایپوگرافی و اجزای مشترک |

### ورود و اجرای Studio

- **شناسه:** `studio-entry`
- **چه می‌کند:** نقطهٔ ورود برنامهٔ دسکتاپ: run.py، __main__.py، ساختار بستهٔ پایتون، نسخهٔ برنامه و فایل‌های اجرای ویندوز. اینجا فقط راه‌اندازی و انتخاب مرورگر/پورت است، نه منطق کار.
- **از کجا اجرا/باز می‌شود:** `run.py` · `start_windows.bat` · `hasaya-studio (pyproject)`

**قواعد این ماژول**

- نسخهٔ APP_VERSION و __version__ باید هم‌خوان بمانند (تست دارد).
- هیچ منطق کاری در این فایل‌ها اضافه نشود؛ فقط راه‌اندازی.

**فایل‌ها (9)**

| فایل | کارش |
|---|---|
| `python_app/build_windows_offline.bat` | ساخت بستهٔ نصب آفلاین ویندوز |
| `python_app/comic_studio/__init__.py` | نام و نسخهٔ برنامه (APP_VERSION و __version__) |
| `python_app/comic_studio/__main__.py` | راه‌اندازی سرور، انتخاب پورت، باز کردن مرورگر و آرگومان‌ها |
| `python_app/pyproject.toml` | بسته، نسخه، وابستگی‌ها و تنظیمات pytest |
| `python_app/run.py` | اجرای برنامه از سورس، مدیریت مسیر import و حالت worker |
| `python_app/start_license_manager.bat` | اجرای پنل مدیریت مجوز برای فروشنده |
| `python_app/start_windows.bat` | اجرای برنامه در ویندوز |
| `python_app/start_windows_admin.bat` | اجرای برنامه با دسترسی مدیر در ویندوز |
| `python_app/vendor_contact.json` | اطلاعات تماس پشتیبانی که در برنامه نمایش داده می‌شود |

### سرور و API برنامهٔ Studio

- **شناسه:** `studio-api`
- **چه می‌کند:** لایهٔ HTTP برنامهٔ محلی: همهٔ مسیرهای /api، اعتبارسنجی ورودی، رویدادهای پیشرفت (SSE)، ردیابی تب‌ها و انتخاب مرورگر. هیچ کار سنگینی اینجا انجام نمی‌شود؛ فراخوانی ماژول‌های تخصصی است.
- **از کجا اجرا/باز می‌شود:** `127.0.0.1:8765 (فقط localhost)`

**قواعد این ماژول**

- هر مسیر تازه باید اعتبارسنجی ورودی و پیام خطای فارسی داشته باشد.
- هیچ پاسخ ۵۰۰ ناخواسته؛ خطاها به ۴۰۰/۴۰۳/۴۰۴ با پیام روشن تبدیل شوند.
- فقط به localhost گوش بده و Host را بررسی کن (DNS rebinding).

**فایل‌ها (5)**

| فایل | کارش |
|---|---|
| `python_app/comic_studio/activity.py` | فید فعالیت، پیشرفت و لغو کار (context-local) |
| `python_app/comic_studio/browser.py` | انتخاب و باز کردن مرورگر دلخواه کاربر |
| `python_app/comic_studio/main.py` | تعریف همهٔ مسیرهای API (پروژه، آپلود، OCR، ترجمه، خروجی، بک‌آپ، مجوز) |
| `python_app/comic_studio/schemas.py` | مدل‌های ورودی/خروجی و پیش‌فرض‌های پیکربندی |
| `python_app/comic_studio/sessions.py` | ردیابی تب‌های مرورگر و بستن تمیز برنامه |

### ذخیره‌سازی و مسیرها

- **شناسه:** `studio-storage`
- **چه می‌کند:** همهٔ چیزهایی که روی دیسک می‌نشیند: محل داده (پیش‌فرض یا انتخابی کاربر)، نوشتن اتمیک پروژه، بک‌آپ/بازیابی بسته‌بندی‌شده، نتایج منتظر بررسی و بودجهٔ منبع سیستم.
- **از کجا اجرا/باز می‌شود:** `از main.py و ماژول‌های دیگر`

**قواعد این ماژول**

- نوشتن فایل فقط اتمیک (atomic_json/atomic_bytes)؛ نوشتن مستقیم ممنوع.
- نام کاربر هرگز بی‌بررسی به مسیر تبدیل نشود (خروج از پوشهٔ پروژه).
- بک‌آپ باید کران‌دار باشد (سقف حجم/تعداد) و مسیر بیرونی را رد کند.

**فایل‌ها (5)**

| فایل | کارش |
|---|---|
| `python_app/comic_studio/backup.py` | ساخت و بازیابی بک‌آپ ZIP با سقف حجم و بررسی مسیر |
| `python_app/comic_studio/paths.py` | محل داده، مسیر پروژه‌ها، جابه‌جایی پوشهٔ داده و انتخاب پوشه |
| `python_app/comic_studio/pending_results.py` | نتایج ذخیره‌شده که منتظر تصمیم کاربرند |
| `python_app/comic_studio/resources.py` | بودجهٔ CPU و RAM انتخابی کاربر |
| `python_app/comic_studio/store.py` | خواندن/نوشتن پروژه، نوشتن اتمیک، import تصویر/PDF و ساختار داده |

### موتور OCR

- **شناسه:** `studio-ocr`
- **چه می‌کند:** خواندن متن از تصویر: موتورهای سبک و سنگین، پروسهٔ جداگانهٔ PP-OCR، فیلترهای تصویری، گروه‌بندی خطوط به حباب/بند، پروفایل‌های OCR، اصلاح فارسی پس از OCR، OCR جدول و پیش‌پردازش کتاب/مقاله.
- **از کجا اجرا/باز می‌شود:** `main.py → /api/ocr، پنل OCR رابط`

**قواعد این ماژول**

- مدل بدون کلیک کاربر دانلود نشود.
- اصل تصویر کاربر تغییر نکند؛ فیلترها فقط روی نسخهٔ موقت اجرا شوند.
- کار سنگین در پروسهٔ جدا انجام شود تا رابط قفل نشود.

**فایل‌ها (10)**

| فایل | کارش |
|---|---|
| `python_app/comic_studio/document_enhancement.py` | پیش‌پردازش اختیاری کتاب و مقاله |
| `python_app/comic_studio/ocr.py` | هستهٔ OCR: موتورها، زبان‌ها، خواندن و ادغام خط‌ها |
| `python_app/comic_studio/ocr_filters.py` | فیلترهای اختیاری پیش از OCR (کنتراست، شارپ، بزرگ‌نمایی) |
| `python_app/comic_studio/ocr_grouping.py` | گروه‌بندی خطوط به حباب کمیک یا بند کتاب |
| `python_app/comic_studio/ocr_managed.py` | پروسه‌های موازی، شمارش worker و آزادکردن حافظه |
| `python_app/comic_studio/ocr_profiles.py` | پروفایل‌های نام‌دار تنظیمات OCR |
| `python_app/comic_studio/ocr_worker.py` | worker مستقل OCR و مدیریت مدل‌ها |
| `python_app/comic_studio/persian_ocr_post.py` | اصلاح واژگانی و نیم‌فاصلهٔ متن فارسی پس از OCR |
| `python_app/comic_studio/rapid_process.py` | پروسهٔ پایدار PP-OCR برای خواندن پشت‌سرهم |
| `python_app/comic_studio/table_ocr.py` | OCR جدول‌های فارسی/عربی سلول‌به‌سلول |

### ترجمه

- **شناسه:** `studio-translation`
- **چه می‌کند:** ترجمهٔ متن OCR: انتخاب سرویس (رایگان یا AI)، برنامه‌ریزی درخواست، بودجه و خلاصهٔ متن برای صفحه‌های طولانی، آماده‌سازی متن و ترجمهٔ آفلاین با NLLB.
- **از کجا اجرا/باز می‌شود:** `main.py → /api/translate، پنل ترجمه`

**قواعد این ماژول**

- کلیدها فقط محلی؛ در خروجی و لاگ نیایند.
- متن صفحه بدون اقدام کاربر به سرویس خارجی نرود.
- شکست ترجمه نباید متن اصلی یا ترجمه‌های قبلی را پاک کند.

**فایل‌ها (6)**

| فایل | کارش |
|---|---|
| `python_app/comic_studio/context_budget.py` | سنجش و محدودکردن حجم درخواست ترجمهٔ حافظه‌دار |
| `python_app/comic_studio/context_run.py` | ترجمهٔ مرحله‌ای صفحه‌ها با خلاصهٔ غلتان |
| `python_app/comic_studio/local_nmt.py` | ترجمهٔ آفلاین NLLB با CTranslate2 |
| `python_app/comic_studio/text_preparation.py` | آماده‌سازی واحدهای ترجمه (بند، جمله) |
| `python_app/comic_studio/translation.py` | همهٔ موتورهای ترجمه (رایگان، Gemini، OpenAI، OpenRouter، AvalAI) |
| `python_app/comic_studio/translation_plan.py` | برنامه‌ریزی درخواست‌ها، پیش‌نمایش دقیق و امضای تأیید |

### خروجی‌ها

- **شناسه:** `studio-export`
- **چه می‌کند:** ساخت فایل نهایی: PDF، ZIP تصویر، TXT، DOCX و PPTX با حفظ قالب‌بندی، کراپ، واترمارک و چیدمان صفحه.
- **از کجا اجرا/باز می‌شود:** `main.py → /api/export، پنجرهٔ خروجی`

**قواعد این ماژول**

- فایل نیمه‌کاره هرگز به کاربر داده نشود (نوشتن اتمیک + بررسی حجم).
- نام فایل/پوشه پاک‌سازی شود (نویسه‌های ممنوع ویندوز و نام‌های رزرو).
- تغییر در خروجی باید با تست امضای فایل (PDF/zip/docx) سنجیده شود.

**فایل‌ها (2)**

| فایل | کارش |
|---|---|
| `python_app/comic_studio/exporter.py` | ساخت PDF/ZIP/TXT/DOCX/PPTX از صفحه‌ها و کادرهای ترجمه |
| `python_app/comic_studio/watermark_render.py` | واترمارک متنی/لوگو روی خروجی‌ها |

### مجوز و کنترل دسترسی

- **شناسه:** `studio-license`
- **چه می‌کند:** مجوز آفلاین وابسته به سخت‌افزار: آزمایش ۲۴ ساعته، اشتراک زمانی، امضای Ed25519، مقاومت در برابر عقب‌کشیدن ساعت و رمز ورود محلی. کلید خصوصی فروشنده در مخزن نیست.
- **از کجا اجرا/باز می‌شود:** `__main__.py و main.py → بررسی وضعیت مجوز`

**قواعد این ماژول**

- کلید خصوصی یا فایل مجوز ساخته‌شده هرگز commit نشود.
- هر خطای مجوز باید پیام فارسی روشن بدهد، نه کرش.
- تغییر در این ماژول حتماً تست امنیتی بگیرد.

**فایل‌ها (3)**

| فایل | کارش |
|---|---|
| `python_app/comic_studio/_public_key.py` | کلید عمومی تأیید امضای مجوز (بدون کلید خصوصی) |
| `python_app/comic_studio/_vendor_config.py` | اطلاعات تماس فروشنده برای نمایش در برنامه |
| `python_app/comic_studio/license_guard.py` | منطق مجوز، آزمایش ۲۴ ساعته و ضد دستکاری ساعت |

### رابط کاربری Studio (مرورگر)

- **شناسه:** `studio-ui`
- **چه می‌کند:** کل صفحهٔ برنامه در مرورگر: شبکهٔ صفحه‌ها، پنل OCR/ترجمه، ویرایشگر متن روی تصویر، ریبون ابزارها، پنجره‌های خروجی و راهنمای داخلی برنامه.
- **از کجا اجرا/باز می‌شود:** `python_app/comic_studio/static/index.html`

**قواعد این ماژول**

- متن تمام‌فارسی هرگز dir="ltr" نگیرد؛ برچسب لاتین بماند.
- هر دکمه/کنترل تازه در help-guide.js هم توضیح داده شود.
- HTML ایمن از rich-sanitize.js رد شود؛ innerHTML خام ممنوع.
- کش‌شکنی (?v=) همهٔ اسکریپت‌ها با APP_VERSION هم‌خوان بماند (تست دارد).

**فایل‌ها (12)**

| فایل | کارش |
|---|---|
| `python_app/comic_studio/static/app.js` | منطق اصلی رابط: شبکهٔ صفحه‌ها، OCR، ترجمه، ویرایش و خروجی |
| `python_app/comic_studio/static/document-enhancement.js` | رابط پیش‌پردازش کتاب و مقاله |
| `python_app/comic_studio/static/groups.js` | قواعد خالص گروه‌بندی صفحه‌ها |
| `python_app/comic_studio/static/help-guide.js` | متن و ساختار راهنمای داخلی Studio (مرجع قابلیت‌ها) |
| `python_app/comic_studio/static/index.html` | ساختار کل صفحهٔ برنامه (نوارها، پنل‌ها، پنجره‌ها) |
| `python_app/comic_studio/static/inline-edit-session.js` | وضعیت تراکنشی ویرایش مستقیم روی تصویر |
| `python_app/comic_studio/static/ocr-profiles.js` | رابط پروفایل‌های OCR |
| `python_app/comic_studio/static/rich-editor.css` | ظاهر ویرایشگر متن |
| `python_app/comic_studio/static/rich-editor.js` | ویرایشگر متن کلاسیک (بولد/ایتالیک/اندازه/رنگ) |
| `python_app/comic_studio/static/rich-sanitize.js` | پاک‌سازی HTML ایمن مشترک ویرایشگر و رندر |
| `python_app/comic_studio/static/style.css` | ظاهر برنامه و تم روشن/تیره |
| `python_app/comic_studio/static/typeset.js` | جای‌گذاری متن روی تصویر در رابط |

### ابزارهای فروشنده و بسته‌بندی

- **شناسه:** `seller-tools`
- **چه می‌کند:** ابزارهایی که کاربر عادی اجرا نمی‌کند: پنل صدور/مدیریت مجوز و سازندهٔ بستهٔ نصب آفلاین ویندوز.
- **از کجا اجرا/باز می‌شود:** `license_tool/manager.py` · `offline_packaging/build_offline_package.py`

**قواعد این ماژول**

- هیچ کلید خصوصی در این پوشه‌ها commit نشود (gitignore دارد).
- سازندهٔ بسته نباید بدون مدل‌های OCR بسته بسازد.

**فایل‌ها (5)**

| فایل | کارش |
|---|---|
| `python_app/license_tool/__init__.py` | شناسهٔ بستهٔ ابزار فروشنده |
| `python_app/license_tool/manager.py` | پنل محلی صدور و مدیریت مجوز سخت‌افزاری |
| `python_app/license_tool/start_license_manager.bat` | اجرای پنل مجوز در ویندوز |
| `python_app/offline_packaging/__init__.py` | شناسهٔ بستهٔ بسته‌بندی |
| `python_app/offline_packaging/build_offline_package.py` | ساخت بستهٔ آفلاین (PyInstaller + نصب‌کننده) با بررسی مدل‌ها |

### اسکریپت‌های کیفیت

- **شناسه:** `quality-scripts`
- **چه می‌کند:** اجراکنندهٔ تست تجمیعی و ابزارهای تولید مستندات. این‌ها هیچ‌وقت برنامهٔ نصب‌شدهٔ کاربر را اجرا نمی‌کنند و فقط تست و مستند می‌سازند.
- **از کجا اجرا/باز می‌شود:** `npm run test:studio` · `npm run docs:modules`

**قواعد این ماژول**

- ترتیب و فهرست مجموعه‌های تست را از اینجا حذف نکن؛ فقط اضافه کن.
- تولید مستندات باید فقط بین نشانه‌های modules:begin/end بنویسد.

**فایل‌ها (2)**

| فایل | کارش |
|---|---|
| `scripts/build-modules-doc.cjs` | تولید جدول ماژول‌ها در MODULES.md از module-map.json (حالت --check هم دارد) |
| `scripts/studio-checks.cjs` | اجراکنندهٔ همهٔ مجموعه‌های تست و جمع‌بندی نتیجه |

### تست‌های افزونه

- **شناسه:** `extension-tests`
- **چه می‌کند:** تست‌های Node/jsdom/کرومیوم برای افزونه. هر فایل رفتار یک بخش را می‌سنجد و همه باید در npm test ثبت شده باشند (نگهبان دارد).
- **از کجا اجرا/باز می‌شود:** `npm test` · `npm run test:extension-browser`

**قواعد این ماژول**

- هر باگ رفع‌شده یک بررسی تازه در همین پوشه می‌گیرد.
- فایل تست یتیم (ثبت‌نشده در npm test) مجاز نیست.

**فایل‌ها (28)**

| فایل | کارش |
|---|---|
| `tests/test-ai-keys.js` | نگهبان امنیت کلیدهای API: نرفتن کلید به فرم، لاگ و نشانی درخواست، و پاک‌کردن دومرحله‌ای کلیدها |
| `tests/test-ai-settings.js` | صفحهٔ تنظیمات AI: ذخیره، حذف و تست کلید |
| `tests/test-ai-translate.js` | ترجمهٔ AI: انتخاب مدل، کلید جایگزین و مهلت ۶۰ ثانیه |
| `tests/test-background.js` | پس‌زمینه: جمع‌آوری، پیام‌ها، لغو |
| `tests/test-dom.js` | jsdom کامل پیش‌نمایش: کارت‌ها، خروجی، کراپ، ویرایش و انبار دیسکی کتاب بلند |
| `tests/test-errors.js` | حالت‌های خطا و پیام‌های فارسی |
| `tests/test-extension-browser.cjs` | کرومیوم واقعی: پنج صفحهٔ افزونه و Tesseract واقعی |
| `tests/test-extension-help.cjs` | راهنمای افزونه: فصل‌ها، لینک‌ها و کنترل‌های آیکونی |
| `tests/test-extension-permissions.js` | نگهبان دسترسی به سایت‌ها: نبود مجوز اجباری، منطق اجازه و صفحهٔ مدیریت آن |
| `tests/test-extension-studio-ui.cjs` | هم‌شکلی ظاهری صفحه‌های افزونه با Studio |
| `tests/test-gbooks-background.js` | مسیر Google Books در پس‌زمینه |
| `tests/test-gbooks-popup.js` | مسیر Google Books در popup (ورق‌زدن و شناسهٔ صفحه) |
| `tests/test-interact.js` | تعامل‌های پیش‌نمایش: کلیک، منو، حذف، کراپ |
| `tests/test-item-bank.js` | انبار موقت تصویرها روی دیسک (کتاب بلند) |
| `tests/test-module-map.js` | نگهبان نقشهٔ ماژول‌ها: هر فایل واقعی باید در نقشه و راهنما باشد |
| `tests/test-navigation.js` | ناوبری و تغییر مسیر صفحه‌های افزونه |
| `tests/test-page-translation-content.js` | محتوا و انتخاب پاراگراف در کپی ترجمه‌شده |
| `tests/test-page-translation-image-pick.js` | کلیک روی تصویر و اتصالش به متن نزدیک |
| `tests/test-page-translation.js` | ترجمهٔ صفحهٔ وب: نوار، نسخه‌ها و انتخاب |
| `tests/test-paths.js` | بررسی وجود و درستی مسیر فایل‌ها و ارجاع‌ها |
| `tests/test-pdf-import-store.js` | انبار IndexedDB تبدیل PDF |
| `tests/test-pdf-import.js` | تبدیل PDF به تصویر در تب مستقل |
| `tests/test-popup-confirmation.cjs` | تأیید پیش از شروع کار در popup |
| `tests/test-popup.js` | popup: روش‌ها، گزینه‌ها، پیام‌ها و پلاک نسخه |
| `tests/test-python-help-sync.cjs` | هم‌خوانی نسخهٔ افزونه با راهنمای Studio |
| `tests/test-smoke.js` | تست دودی منطق خالص: PdfBuilder، OCR، Typeset، ترجمه |
| `tests/test-studio-checks.cjs` | تست خودِ اجراکنندهٔ تست تجمیعی |
| `tests/test-update.js` | به‌روزرسانی افزونه از شاخهٔ GitHub |

### تست‌های Studio

- **شناسه:** `studio-tests`
- **چه می‌کند:** تست‌های pytest و تست‌های مرورگر برای برنامهٔ پایتون. هر ماژول یک فایل تست هم‌نام دارد؛ تست‌های مرورگر با کرومیوم واقعی چیدمان و گردش‌کار را می‌سنجند.
- **از کجا اجرا/باز می‌شود:** `npm run test:studio` · `python -m pytest python_app/tests`

**قواعد این ماژول**

- هر باگ رفع‌شده یک تست رگرسیون می‌گیرد.
- تست نباید به مسیر پایتون یا venv یک ماشین خاص وابسته باشد.

**فایل‌ها (40)**

| فایل | کارش |
|---|---|
| `python_app/tests/app_browser.test.cjs` | گردش‌کار کامل رابط Studio در کرومیوم واقعی |
| `python_app/tests/app_ui.test.js` | بررسی‌های DOM رابط Studio (منوها، ریبون، پنجره‌ها، ذخیره) |
| `python_app/tests/conftest.py` | تنظیمات مشترک pytest (محل دادهٔ موقت) |
| `python_app/tests/editor_header_browser.test.cjs` | چیدمان سربرگ ویرایشگر در عرض‌های مختلف |
| `python_app/tests/font_size_controls.test.cjs` | کنترل‌های اندازهٔ فونت در ویرایشگر |
| `python_app/tests/grid_memory_browser.test.cjs` | مصرف حافظهٔ شبکهٔ صفحه‌ها در کرومیوم |
| `python_app/tests/groups.test.js` | قواعد گروه‌بندی صفحه‌ها |
| `python_app/tests/inline_edit_session.test.cjs` | نشست ویرایش مستقیم روی تصویر |
| `python_app/tests/main_toolbar_browser.test.cjs` | نوار ابزار اصلی: دیده‌شدن و کلیک‌پذیری در عرض‌های مختلف |
| `python_app/tests/rich_editor.test.js` | ویرایشگر متن غنی: HTML ایمن، تب‌ها و ذخیره |
| `python_app/tests/support_client.py` | کمکی تست: کلاینت سادهٔ HTTP برای سرور |
| `python_app/tests/test_activity.py` | تست فید فعالیت، پیشرفت و لغو کار |
| `python_app/tests/test_app.py` | تست مسیرهای HTTP، اعتبارسنجی ورودی‌ها و خطاها |
| `python_app/tests/test_branding.py` | تست نام و نسخهٔ برنامه و هم‌خوانی نسخه‌ها |
| `python_app/tests/test_browser.py` | تست انتخاب مرورگر و باز کردن تب |
| `python_app/tests/test_context_budget.py` | تست بودجهٔ درخواست ترجمهٔ حافظه‌دار |
| `python_app/tests/test_context_run.py` | تست ترجمهٔ مرحله‌ای با خلاصهٔ غلتان |
| `python_app/tests/test_document_enhancement.py` | تست پیش‌پردازش کتاب و مقاله |
| `python_app/tests/test_free_workflow.py` | تست مسیر کار در دورهٔ آزمایشی |
| `python_app/tests/test_launcher_startup.py` | تست راه‌اندازی، انتخاب پورت و اجرای دوباره |
| `python_app/tests/test_license_guard.py` | تست مجوز سخت‌افزاری، آزمایش ۲۴ ساعته و ضد دستکاری |
| `python_app/tests/test_local_nmt.py` | تست ترجمهٔ آفلاین NLLB |
| `python_app/tests/test_ocr.py` | تست موتور OCR: زبان‌ها، خواندن و ادغام خطوط |
| `python_app/tests/test_ocr_filters.py` | تست فیلترهای تصویری پیش از OCR |
| `python_app/tests/test_ocr_grouping.py` | تست گروه‌بندی خطوط به حباب و بند |
| `python_app/tests/test_ocr_memory.py` | تست مصرف حافظهٔ پردازش OCR |
| `python_app/tests/test_rapid_process.py` | تست پروسهٔ پایدار PP-OCR |
| `python_app/tests/test_real_ocr_memory.py` | تست اختیاری حافظه با مدل واقعی OCR |
| `python_app/tests/test_rendered_stream.py` | تست استریم تصویر رندرشده به مرورگر |
| `python_app/tests/test_resources.py` | تست بودجهٔ CPU و RAM |
| `python_app/tests/test_response_recovery.py` | تست بازیابی از خطا در پاسخ‌ها |
| `python_app/tests/test_security.py` | تست امنیت: مسیرها، ZIP، هدرها و DNS rebinding |
| `python_app/tests/test_sessions.py` | تست ردیابی تب‌های مرورگر |
| `python_app/tests/test_storage_paths.py` | تست مسیر داده و جابه‌جایی پوشه |
| `python_app/tests/test_studio_element_ids.py` | نگهبان شناسه‌های عناصر رابط: هر شناسه یا در HTML هست یا کد می‌سازد یا با دلیل در فهرست مجاز است |
| `python_app/tests/test_table_ocr.py` | تست OCR جدول‌ها |
| `python_app/tests/test_text_preparation.py` | تست آماده‌سازی متن برای ترجمه |
| `python_app/tests/test_translation.py` | تست موتورهای ترجمه، کلیدها و خطاها |
| `python_app/tests/test_windows_launcher.py` | تست بسته‌بندی آفلاین ویندوز و نصب‌کننده |
| `python_app/tests/typeset_overlay.test.js` | تست جای‌گذاری متن فارسی روی تصویر (Typeset) |

<!-- modules:end -->

---

## ۶) چه چیزهایی در این نقشه نمی‌آیند؟

| مسیر | چرا |
|---|---|
| `extension/vendor/**` | کتابخانه‌های آماده (jsPDF، Tesseract، PDF.js) و مدل‌های زبانی؛ کد ما نیستند و دست‌کاری نمی‌شوند. |
| `extension/assets/**` | آیکون و فونت بسته‌بندی‌شده. |
| `node_modules/**`، `package-lock.json` | نصب خودکار ابزارهای تست. |
| مدل‌های OCR و واترمارک (`python_app/.data/`، پوشهٔ مدل‌ها) | دادهٔ حجیم و محلی؛ در مخزن نگه‌داری نمی‌شوند. |
| `.cache/**`، `__pycache__/`، `.pytest_cache/` | خروجی زمان اجرا؛ مثل `.gitignore` کنار گذاشته می‌شوند. |

اگر روزی فایلی از این دست واقعاً بخشی از منطق برنامه شد، از فهرست `ignore` در
`module-map.json` بیرونش بیاورید تا نگهبان آن را هم بپاید.
