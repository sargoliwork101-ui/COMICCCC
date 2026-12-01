/* Standalone, build-free classic rich-text editor. Requires rich-sanitize.js. */
(function (root) {
  'use strict';
  const { sanitize, safeURL } = root.ComicSanitize;
  const icons = {
    bold:'M7 4h5a4 4 0 0 1 0 8H7z M7 12h6a4 4 0 0 1 0 8H7z', italic:'M11 4h7M6 20h7M14 4 9 20', strikeThrough:'M18 7c-1-4-9-4-10 0-1 4 9 3 9 8s-9 5-10 1M4 12h16', underline:'M6 4v7a6 6 0 0 0 12 0V4M4 20h16',
    insertUnorderedList:'M4 6h.1M4 12h.1M4 18h.1M8 6h12M8 12h12M8 18h12', insertOrderedList:'M4 5v4M3 5l1-1M3 12h2l-2 3h2M3 18h2l-1 2h1M8 6h12M8 13h12M8 19h12', blockquote:'M9 7H5v5h4v-1c0 4-1 5-4 6M19 7h-4v5h4v-1c0 4-1 5-4 6',
    justifyLeft:'M4 5h16M4 9h10M4 13h16M4 17h10', justifyCenter:'M4 5h16M7 9h10M4 13h16M7 17h10', justifyRight:'M4 5h16M10 9h10M4 13h16M10 17h10', justifyFull:'M4 5h16M4 9h16M4 13h16M4 17h16',
    link:'M10 13a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-2 2M14 11a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l2-2', unlink:'M10 13a4 4 0 0 0 6 0M14 11a4 4 0 0 0-6 0M4 4l16 16', more:'M4 6h16M4 10h16M4 15h16M4 19h16M12 12v1', undo:'M9 7 4 12l5 5M4 12h10a5 5 0 0 1 5 5', redo:'M15 7l5 5-5 5M20 12H10a5 5 0 0 0-5 5', toggle:'M4 6h16M4 11h16M4 16h7M16 15l2 2 2-2',
    removeFormat:'M5 5h14M12 5 8 19M5 19h7M16 15l5 5M21 15l-5 5', indent:'M4 5h16M4 19h16M11 9h9M11 15h9M4 9l4 3-4 3', outdent:'M4 5h16M4 19h16M11 9h9M11 15h9M8 9l-4 3 4 3', horizontal:'M4 12h16', image:'M4 5h16v14H4zM6 16l4-4 3 3 2-2 3 3M15 8h.1', table:'M4 4h16v16H4zM4 9h16M4 15h16M10 4v16M15 4v16', rtl:'M20 5h-6a5 5 0 0 0 0 10h2M16 5v15M12 5v15M4 17h6M4 17l3-3M4 17l3 3', ltr:'M4 5h6a5 5 0 0 1 0 10H8M8 5v15M12 5v15M20 17h-6M20 17l-3-3M20 17l-3 3', fullscreen:'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', plain:'M5 5h14M12 5v14M8 19h8', color:'M5 18l6-14h2l6 14M8 13h8M4 21h16', format:'M4 7h16M4 12h16M4 17h16'
  };
  const icon = (name) => `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path d="${icons[name] || icons.format}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  function createEditor(selector, options = {}) {
    const found = typeof selector === 'string' ? document.querySelector(selector) : selector;
    if (!found) throw new Error('Editor target not found');
    const field = found.getAttribute('contenteditable') != null ? found : document.createElement('div');
    const shell = document.createElement('section'); shell.className = 'classic-editor'; shell.setAttribute('aria-label', 'ویرایشگر متن غنی');
    if (field === found) { found.parentNode.insertBefore(shell, field); shell.appendChild(field); } else { found.appendChild(shell); shell.appendChild(field); }
    field.classList.add('classic-content'); field.contentEditable = 'true'; field.setAttribute('role', 'textbox'); field.setAttribute('aria-multiline', 'true'); field.setAttribute('aria-label', 'متن ویرایشگر');
    const tabs = document.createElement('div'); tabs.className = 'classic-tabs'; tabs.setAttribute('role', 'tablist');
    const visualTab = document.createElement('button'); visualTab.type = 'button'; visualTab.textContent = 'Visual'; visualTab.setAttribute('role', 'tab');
    const textTab = document.createElement('button'); textTab.type = 'button'; textTab.textContent = 'Text'; textTab.setAttribute('role', 'tab'); tabs.append(visualTab, textTab);
    const toolbar = document.createElement('div'); toolbar.className = 'classic-toolbar'; toolbar.setAttribute('role', 'toolbar'); toolbar.setAttribute('aria-label', 'ابزار قالب‌بندی');
    const row1 = document.createElement('div'); row1.className = 'classic-row'; toolbar.append(row1);
    const source = document.createElement('textarea'); source.className = 'classic-source'; source.setAttribute('aria-label', 'کد HTML'); source.hidden = true;
    const status = document.createElement('div'); status.className = 'classic-status'; status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
    // Inside the office ribbon the Visual/Text tabs + formatting buttons belong
    // to the "قالب‌بندی" panel, not to a strip above the text field.
    const ribbonHost = found.closest('#inlineEditor')?.querySelector('[data-ribbon-format]');
    if (ribbonHost) {
      ribbonHost.append(tabs, toolbar);
      tabs.classList.add('in-ribbon'); toolbar.classList.add('in-ribbon');
      // the panel is hidden while empty; the marker makes it visible now
      delete ribbonHost.dataset.empty;
    } else {
      shell.prepend(tabs, toolbar);
    }
    shell.append(source, status);
    let mode = 'visual', savedRange = null, plainPaste = false, plainMode = false, currentKey = options.autosaveKey || '', base = '', dirty = false, timer = null;
    const listeners = new Set(); if (typeof options.onChange === 'function') listeners.add(options.onChange);
    function remember() { const sel = window.getSelection(); if (sel?.rangeCount && field.contains(sel.anchorNode) && field.contains(sel.focusNode)) savedRange = sel.getRangeAt(0).cloneRange(); }
    function restore() { field.focus({ preventScroll: true }); if (savedRange && field.contains(savedRange.startContainer) && field.contains(savedRange.endContainer)) { const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(savedRange); } }
    const rawHtml = () => typeof options.serializeHTML === 'function' ? options.serializeHTML(field) : field.innerHTML;
    function html() { return sanitize(mode === 'text' ? source.value : rawHtml()); }
    function domTextWithBlocks(rootEl) {
      let out = '';
      const isBlock = (el) => /^(DIV|P|H[1-6]|LI|PRE|BLOCKQUOTE|TR|HR)$/i.test(el?.tagName || '');
      const walk = (node) => {
        if (!node) return;
        if (node.nodeType === 3) { out += node.nodeValue || ''; return; }
        if (node.nodeType !== 1) return;
        if (node.tagName === 'BR') { out += '\n'; return; }
        const block = isBlock(node);
        if (block && out.length > 0 && !out.endsWith('\n')) out += '\n';
        for (let ch = node.firstChild; ch; ch = ch.nextSibling) walk(ch);
        if (block && !out.endsWith('\n') && node.nextSibling) out += '\n';
      };
      for (let ch = rootEl.firstChild; ch; ch = ch.nextSibling) walk(ch);
      return out.replace(/\n+$/, '');
    }
    function text() {
      const hidden = field.hidden; if (hidden) { field.innerHTML = html(); field.hidden = false; }
      const useFallback = typeof field.innerText !== 'string' || !field.isConnected || root.getComputedStyle?.(field)?.display === 'none';
      const raw = useFallback ? domTextWithBlocks(field) : field.innerText;
      const value = (raw ?? field.textContent ?? '').replace(/\u00a0/g, ' ');
      if (hidden) field.hidden = true;
      return value;
    }
    let savedAt = '';
    const autosaveMs = Math.max(1000, options.autosaveInterval || 3000);
    function clearDraftTimer() { if (timer) { clearTimeout(timer); timer = null; } }
    function scheduleDraftSave() {
      if (!currentKey || !dirty || timer) return;
      timer = setTimeout(() => { timer = null; saveDraft(); }, autosaveMs);
      timer.unref?.();
    }
    function updateStatus(message = '') { const value = text(); const words = value.trim() ? value.trim().split(/\s+/u).length : 0; status.textContent = `${words.toLocaleString('fa-IR')} واژه · ${Array.from(value).length.toLocaleString('fa-IR')} نویسه · ${savedAt ? `ذخیرهٔ پیش‌نویس: ${savedAt}` : 'پیش‌نویس هنوز ذخیره نشده'}${message ? ` · ${message}` : ''}`; }
    function changed() { dirty = true; scheduleDraftSave(); if (mode === 'text') { field.innerHTML = html(); } updateStatus(); const value = html(); listeners.forEach((fn) => fn(value)); }
    function setMode(next) {
      if (next === mode) return;
      if (next === 'text') {
        if (typeof options.onEnsureTarget === 'function' && options.onEnsureTarget() === false) return;
        closeModal({ restoreFocus: false }); remember(); source.value = sanitize(rawHtml()); field.hidden = true; source.hidden = false; mode = 'text'; source.focus();
      } else {
        field.innerHTML = sanitize(source.value); source.hidden = true; field.hidden = false; mode = 'visual'; field.dispatchEvent(new Event('input', { bubbles: true })); field.focus();
      }
      visualTab.setAttribute('aria-selected', String(mode === 'visual')); textTab.setAttribute('aria-selected', String(mode === 'text'));
      toolbar.querySelectorAll('button,select,input').forEach((control) => { control.disabled = false; }); updateStatus();
    }
    visualTab.addEventListener('click', () => setMode('visual')); textTab.addEventListener('click', () => setMode('text')); visualTab.setAttribute('aria-selected', 'true'); textTab.setAttribute('aria-selected', 'false');
    function exec(command, value = null) {
      if (typeof options.onEnsureTarget === 'function' && options.onEnsureTarget() === false) return;
      if (mode !== 'visual') setMode('visual');
      restore();
      if (!savedRange && field) {
        const r = document.createRange();
        r.selectNodeContents(field);
        r.collapse(false);
        const sel = window.getSelection?.();
        if (sel) { sel.removeAllRanges(); sel.addRange(r); }
        savedRange = r.cloneRange();
      }
      try { document.execCommand('styleWithCSS', false, true); } catch {}
      try { document.execCommand(command, false, value); } catch {}
      remember(); changed();
    }
    // The formatting row is one long wall of identical buttons. `group` lets each
// control declare which family it belongs to; a dashed separator is inserted
// when the family changes, so related tools sit together and stay findable.
const groups = new Map();
let lastGroup = '';
function groupFor(row, name) {
  if (!name) return row;
  let box = groups.get(row)?.get(name);
  if (!box) {
    if (!groups.has(row)) groups.set(row, new Map());
    box = document.createElement('div');
    box.className = 'classic-group';
    box.dataset.group = name;
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', name);
    row.appendChild(box);
    groups.get(row).set(name, box);
    lastGroup = name;
  }
  return box;
}
function button(row, key, title, fn, group) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'classic-button'; b.title = title;
  b.setAttribute('aria-label', title); b.innerHTML = icon(key);
  if (group) b.dataset.group = group;
  b.addEventListener('mousedown', (e) => e.preventDefault());
  b.addEventListener('click', fn);
  const host = group ? groupFor(row, group) : row;
  // a family change gets a visible break so the row reads as sections
  if (group && lastGroup && lastGroup !== group) {
    const sep = document.createElement('span');
    sep.className = 'classic-sep';
    sep.setAttribute('aria-hidden', 'true');
    row.insertBefore(sep, host);
  }
  lastGroup = group || lastGroup;
  host.appendChild(b);
  return b;
}
    const format = document.createElement('select'); format.setAttribute('aria-label', 'قالب بند');
    [['p','Paragraph'],['h1','Heading 1'],['h2','Heading 2'],['h3','Heading 3'],['h4','Heading 4'],['h5','Heading 5'],['h6','Heading 6'],['pre','Preformatted']].forEach(([v,t]) => { const o = document.createElement('option'); o.value=v; o.textContent=t; format.appendChild(o); });
    format.addEventListener('change', () => {
      if (mode !== 'visual') setMode('visual');
      if (typeof options.formatBlock === 'function' && options.formatBlock(format.value)) return;
      exec('formatBlock', `<${format.value}>`);
    });
    [['bold','پررنگ'],['italic','ایتالیک'],['underline','زیرخط'],['strikeThrough','خط‌خورده']].forEach(([cmd,label]) => button(row1,cmd,label,()=>{ if (mode !== 'visual') setMode('visual'); return options.inlineCommand ? options.inlineCommand(cmd, () => exec(cmd)) : exec(cmd); },'قلم'));
    const color=document.createElement('input'); color.type='color';color.value='#000000';color.className='classic-color';color.dataset.group='قلم';color.setAttribute('aria-label','رنگ متن');color.title='رنگ متن (کلمهٔ انتخابی یا خط فعلی)'; color.addEventListener('pointerdown',remember); color.addEventListener('input',()=>{ if (mode !== 'visual') setMode('visual'); if (!options.color || !options.color(color.value)) exec('foreColor',color.value);});groupFor(row1,'قلم').appendChild(color);
    const clearBtn=button(row1,'removeFormat','پاک کردن قالب‌بندی',()=>{ if (mode !== 'visual') setMode('visual'); return options.clearFormat ? options.clearFormat(() => exec('removeFormat')) : exec('removeFormat'); },'قلم');
    if (options.clearFormatId) clearBtn.id = options.clearFormatId;
    [['justifyRight','تراز راست','right'],['justifyCenter','تراز وسط','center'],['justifyLeft','تراز چپ','left'],['justifyFull','جاستیفای','justify']].forEach(([cmd,label,value])=>button(row1,cmd,label,()=>{ if (mode !== 'visual') setMode('visual'); return options.align ? options.align(value) : exec(cmd); },'پاراگراف'));
    function direction(dir){restore();document.execCommand('formatBlock',false,'div');const node=window.getSelection()?.anchorNode;let element=node?.nodeType===1?node:node?.parentElement;while(element&&element!==field&&!['DIV','P','LI','H1','H2','H3','H4','H5','H6','PRE','BLOCKQUOTE'].includes(element.tagName))element=element.parentElement;if(element&&element!==field)element.style.direction=dir;else field.style.direction=dir;remember();field.dispatchEvent(new Event('input',{bubbles:true}));changed();}
    button(row1,'rtl','راست‌به‌چپ',()=>{ if (mode !== 'visual') setMode('visual'); return options.direction ? options.direction('rtl') : direction('rtl'); },'پاراگراف');button(row1,'ltr','چپ‌به‌راست',()=>{ if (mode !== 'visual') setMode('visual'); return options.direction ? options.direction('ltr') : direction('ltr'); },'پاراگراف');
    let modal = null, modalKeyHandler = null;
    function closeModal(opts = {}) {
      if (!modal) return false;
      if (modalKeyHandler) { document.removeEventListener('keydown', modalKeyHandler, true); modalKeyHandler = null; }
      modal.remove(); modal = null;
      if (opts.restoreFocus !== false) restore();
      return true;
    }
    function dialog(title, build) {
      if (typeof options.onEnsureTarget === 'function' && options.onEnsureTarget() === false) return;
      if (mode !== 'visual') setMode('visual');
      if (modal) closeModal({ restoreFocus: false });
      remember();
      modal = document.createElement('div'); modal.className = 'classic-modal'; modal.setAttribute('role','dialog'); modal.setAttribute('aria-modal','true'); modal.setAttribute('aria-label',title);
      const box = document.createElement('div'); box.className = 'classic-modal-box'; const heading = document.createElement('strong'); heading.textContent = title; box.appendChild(heading);
      const err = document.createElement('div'); err.className = 'classic-modal-error'; err.setAttribute('role','alert');
      const footer = document.createElement('div'); footer.className = 'classic-modal-actions'; const cancel = document.createElement('button'); cancel.type='button'; cancel.textContent='لغو'; cancel.addEventListener('click',()=>closeModal());
      const apply = document.createElement('button'); apply.type='button'; apply.textContent='درج'; apply.className='classic-primary'; footer.append(cancel,apply); build(box,apply,err); box.append(err,footer); modal.appendChild(box); shell.appendChild(modal);
      modal.addEventListener('mousedown', (e) => { if (e.target === modal) { e.preventDefault(); closeModal(); } });
      modalKeyHandler = (e) => {
        if (!modal) return;
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation?.(); closeModal(); return; }
        if (e.key === 'Tab') {
          const focusables = [...box.querySelectorAll('input:not([disabled]),select:not([disabled]),textarea:not([disabled]),button:not([disabled]),[tabindex]:not([tabindex="-1"])')];
          if (!focusables.length) { e.preventDefault(); return; }
          const first = focusables[0], last = focusables[focusables.length - 1], active = document.activeElement;
          if (!box.contains(active)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); return; }
          if (e.shiftKey && active === first) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
        }
      };
      document.addEventListener('keydown', modalKeyHandler, true);
      (box.querySelector('input,select,textarea,button') || apply).focus();
    }
    function insertHTML(value) { exec('insertHTML', sanitize(value)); }
    function linkDialog() { dialog('درج پیوند', (box,apply,error) => { const label=document.createElement('label'); label.textContent='نشانی URL'; const input=document.createElement('input'); input.type='url'; input.placeholder='https://example.com'; label.append(input); const line=document.createElement('label'); line.className='classic-check'; const check=document.createElement('input'); check.type='checkbox'; line.append(check,document.createTextNode('باز شدن در تب جدید')); box.append(label,line); apply.addEventListener('click',()=>{ const url=safeURL(input.value); if(!url){error.textContent='نشانی معتبر وارد کنید.';return;} const blank=check.checked; closeModal(); restore(); const sel=window.getSelection(); if (!sel || sel.isCollapsed) insertHTML(`<a href="${url.replace(/&/g,'&amp;').replace(/"/g,'&quot;')}"${blank?' target="_blank"':''}>${url.replace(/&/g,'&amp;').replace(/</g,'&lt;')}</a>`); else { document.execCommand('createLink',false,url); const node=window.getSelection()?.anchorNode; const a=(node?.nodeType===1?node:node?.parentElement)?.closest('a'); if(a&&field.contains(a)){ if(blank){a.target='_blank';a.rel='noopener noreferrer';} else {a.removeAttribute('target');a.removeAttribute('rel');} } remember(); changed(); } }); }); }
    format.dataset.group = 'پاراگراف';
    groupFor(row1,'پاراگراف').appendChild(format);
    [['insertUnorderedList','فهرست نقطه‌ای'],['insertOrderedList','فهرست شماره‌دار']].forEach(([cmd,label]) => button(row1,cmd,label,()=>exec(cmd),'فهرست'));
    button(row1,'blockquote','نقل‌قول',()=>exec('formatBlock','<blockquote>'),'فهرست');
    button(row1,'outdent','کاهش تورفتگی',()=>exec('outdent'),'فهرست'); button(row1,'indent','افزایش تورفتگی',()=>exec('indent'),'فهرست');
    button(row1,'link','درج پیوند (Ctrl+K)',linkDialog,'پیوند');
    button(row1,'unlink','حذف پیوند',()=>exec('unlink'),'پیوند'); button(row1,'more','درج Read More',()=>insertHTML('<hr data-readmore="true">'),'درج'); button(row1,'horizontal','خط افقی',()=>insertHTML('<hr>'),'درج');
    function imageDialog(){dialog('درج تصویر', (box,apply,error)=>{const label=document.createElement('label');label.textContent='نشانی تصویر';const url=document.createElement('input');url.type='url';url.placeholder='https://example.com/image.png';label.appendChild(url);const fileLabel=document.createElement('label');fileLabel.textContent='یا انتخاب فایل تصویر (حداکثر ۲ مگابایت)';const file=document.createElement('input');file.type='file';file.accept='image/png,image/jpeg,image/gif,image/webp';fileLabel.append(file);const altLabel=document.createElement('label');altLabel.textContent='متن جایگزین';const alt=document.createElement('input');altLabel.append(alt);box.append(label,fileLabel,altLabel);apply.addEventListener('click',async()=>{let src='';if(file.files?.length){const f=file.files[0];if(!['image/png','image/jpeg','image/gif','image/webp'].includes(f.type)||f.size>2*1024*1024){error.textContent='فایل باید PNG، JPEG، GIF یا WebP و حداکثر ۲ مگابایت باشد.';return;}const opened=modal;try{src=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.readAsDataURL(f);});}catch{error.textContent='خواندن فایل تصویر ممکن نبود.';return;}if(modal!==opened)return;}else src=safeURL(url.value,true);if(!src){error.textContent='نشانی یا فایل تصویر معتبر انتخاب کنید.';return;}const image=document.createElement('img');image.src=src;image.alt=alt.value;closeModal();insertHTML(image.outerHTML);});});}
    button(row1,'image','درج تصویر',imageDialog,'درج');
    function tableDialog(){dialog('درج جدول',(box,apply,error)=>{const rowLabel=document.createElement('label');rowLabel.textContent='تعداد ردیف (۱ تا ۸)';const rows=document.createElement('input');rows.type='number';rows.min='1';rows.max='8';rows.value='2';rowLabel.append(rows);const colLabel=document.createElement('label');colLabel.textContent='تعداد ستون (۱ تا ۸)';const cols=document.createElement('input');cols.type='number';cols.min='1';cols.max='8';cols.value='2';colLabel.append(cols);box.append(rowLabel,colLabel);apply.addEventListener('click',()=>{const r=+rows.value,c=+cols.value;if(!Number.isInteger(r)||!Number.isInteger(c)||r<1||r>8||c<1||c>8){error.textContent='تعداد سطر و ستون باید بین ۱ تا ۸ باشد.';return;}const table='<table><tbody>'+Array.from({length:r},()=>'<tr>'+Array.from({length:c},()=>'<td>متن</td>').join('')+'</tr>').join('')+'</tbody></table><p><br></p>';closeModal();insertHTML(table);});});}
    button(row1,'table','درج جدول',tableDialog,'درج');
    const undo = () => options.undo ? options.undo() : exec('undo'); const redo = () => options.redo ? options.redo() : exec('redo');
    button(row1,'undo','واگرد',undo,'تاریخچه'); button(row1,'redo','ازنو',redo,'تاریخچه');
    const plain=button(row1,'plain','چسباندن به‌صورت متن ساده',()=>{plainPaste=!plainPaste;plain.setAttribute('aria-pressed',String(plainPaste));},'ابزار');plain.setAttribute('aria-pressed','false');
    const full=button(row1,'fullscreen','تمام‌صفحه',()=>{ if (!shell.classList.contains('classic-fullscreen') && typeof options.onEnsureTarget === 'function' && options.onEnsureTarget() === false) return; shell.classList.toggle('classic-fullscreen'); const enabled=shell.classList.contains('classic-fullscreen'); options.onFullscreen?.(enabled); full.setAttribute('aria-pressed',String(enabled));},'ابزار');full.setAttribute('aria-pressed','false');full.dataset.allowText='1';
    ['focus','keyup','mouseup'].forEach((name)=>field.addEventListener(name,remember));
    field.addEventListener('input',()=>{remember();changed();}); source.addEventListener('input',changed);
    field.addEventListener('paste',(e)=>{e.preventDefault();const data=e.clipboardData; const rich=data?.getData('text/html'); if(!plainMode&&!plainPaste&&rich) insertHTML(rich); else exec('insertText',data?.getData('text/plain')||'');});
    field.addEventListener('keydown',(e)=>{if(!(e.ctrlKey||e.metaKey))return;const key=e.key.toLowerCase();if(plainMode && ['b','i','u','k'].includes(key)){e.preventDefault();return;}if(key==='k'){e.preventDefault();e.stopPropagation();linkDialog();}else if(['b','i','u'].includes(key)){e.preventDefault();e.stopPropagation();const cmd={b:'bold',i:'italic',u:'underline'}[key];if(options.inlineCommand)options.inlineCommand(cmd,()=>exec(cmd));else exec(cmd);}else if(key==='z'||key==='y'){e.preventDefault();e.stopPropagation();(key==='y'||e.shiftKey?redo:undo)();}});
    function saveDraft(){clearDraftTimer();if(!currentKey||!dirty)return;try{const at=new Date();localStorage.setItem(currentKey,JSON.stringify({html:html(),base,time:at.toISOString(),meta:options.getDraftMetadata?.() ?? null}));savedAt=at.toLocaleTimeString('fa-IR');dirty=false;updateStatus();}catch{updateStatus('ذخیرهٔ محلی در دسترس نیست');}}
    const api = {
      getHTML: html, getText: text, focus(){(mode==='visual'?field:source).focus({ preventScroll: true });},
      setHTML(value){field.innerHTML=sanitize(value);source.value=field.innerHTML;savedRange=null;changed();},
      onChange(fn){listeners.add(fn);return()=>listeners.delete(fn);},
      setContext(key,value,revision=''){ closeModal({ restoreFocus: false }); clearDraftTimer(); currentKey=key||'';base=revision; savedAt=''; dirty=false; savedRange=null; mode='visual';source.hidden=true;field.hidden=false;field.innerHTML=sanitize(value);source.value=field.innerHTML;visualTab.setAttribute('aria-selected','true');textTab.setAttribute('aria-selected','false');toolbar.querySelectorAll('button,select,input').forEach((el)=>{el.disabled=false;});let recovered=false;try{const saved=currentKey?JSON.parse(localStorage.getItem(currentKey)||'null'):null;if(typeof saved?.html === 'string'){const differs=saved.html!==field.innerHTML || JSON.stringify(saved.meta ?? null)!==JSON.stringify(options.getDraftMetadata?.() ?? null);if(!differs){if(currentKey)localStorage.removeItem(currentKey);}else{const msg=saved.base===base ? 'پیش‌نویس ذخیره‌شده‌ای پیدا شد. آیا بازیابی شود؟' : 'این پیش‌نویس متعلق به نسخهٔ قدیمی‌تری از کادر است و بازیابی آن متن فعلی را در ویرایشگر جایگزین می‌کند. آیا بازیابی شود؟';const ask=typeof options.confirmDraft==='function'?options.confirmDraft:(typeof root.appConfirm==='function'?root.appConfirm:(typeof root.confirm==='function'?root.confirm:()=>false));const decision=ask(msg);if(decision&&typeof decision.then==='function'){updateStatus();return decision.then((accepted)=>{if(currentKey!==(key||''))return false;if(accepted){field.innerHTML=sanitize(saved.html);source.value=field.innerHTML;options.onRestore?.(saved.meta);dirty=true;changed();return true;}try{if(key)localStorage.removeItem(key);}catch{}updateStatus();return false;});}if(decision){field.innerHTML=sanitize(saved.html);source.value=field.innerHTML;options.onRestore?.(saved.meta);dirty=true;scheduleDraftSave();recovered=true;}else if(currentKey){localStorage.removeItem(currentKey);}}}}catch{}updateStatus();return recovered;},
      saveDraft, clearDraft(){clearDraftTimer();try{if(currentKey)localStorage.removeItem(currentKey);}catch{}dirty=false;},
      setPlainMode(enabled){ plainMode=!!enabled; if(plainMode)closeModal({ restoreFocus: false }); shell.classList.toggle('classic-plain-mode', plainMode); if(enabled&&mode==='text')setMode('visual'); field.contentEditable=enabled?'plaintext-only':'true'; },
      resetToolbar(){ closeModal({ restoreFocus: false }); clearDraftTimer(); mode='visual'; source.hidden=true; field.hidden=false; visualTab.setAttribute('aria-selected','true'); textTab.setAttribute('aria-selected','false'); currentKey=''; dirty=false; },
      syncRange(range){ if(range&&field.contains(range.startContainer)&&field.contains(range.endContainer)) savedRange=range.cloneRange(); },
      notifyChange(){ remember(); changed(); },
      attachField(container){ container.append(field, source); },
      detachField(){ shell.insertBefore(field, status); shell.insertBefore(source, status); },
      hasOpenModal: () => Boolean(modal),
      closeModal,
      exitFullscreen(){ if(shell.classList.contains('classic-fullscreen')) {shell.classList.remove('classic-fullscreen'); full.setAttribute('aria-pressed','false'); options.onFullscreen?.(false);} },
      destroy(){ closeModal({ restoreFocus: false }); clearDraftTimer(); shell.remove(); }, element: shell, field, colorInput: color,
    };
    if (options.autosaveKey) api.setContext(options.autosaveKey, options.initialHTML ?? field.innerHTML, options.revision || '');
    updateStatus(); return api;
  }
  root.createEditor = createEditor;
  root.ComicRichEditor = { createEditor };
})(window);
