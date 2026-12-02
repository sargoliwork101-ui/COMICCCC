// مدیریت دسترسی به سایت‌ها (۳.۴۰): نمایش وضعیت، روشن/خاموش‌کردن اجازهٔ کلی و لغو اجازهٔ هر سایت.
(function () {
  const $ = (id) => document.getElementById(id);
  const status = (text, isError) => {
    const el = $('status');
    el.textContent = text;
    el.classList.toggle('error', !!isError);
  };
  const hostOf = (pattern) => String(pattern).replace(/^https?:\/\//, '').replace(/\/\*$/, '');

  async function render() {
    const all = await HostAccess.hasAll();
    $('blanketState').textContent = all
      ? 'روشن است: برای هیچ سایتی پرسیده نمی‌شود.'
      : 'خاموش است: هر سایت تازه یک‌بار پرسیده می‌شود.';
    const toggle = $('blanketToggle');
    toggle.textContent = all ? 'خاموش کن؛ دوباره بپرس' : 'روشن کن؛ دیگر نپرس';
    toggle.classList.toggle('danger', all);

    const sites = await HostAccess.grantedSites();
    const list = $('siteList');
    list.replaceChildren();
    $('emptySites').classList.toggle('hidden', sites.length > 0);
    $('revokeAll').disabled = sites.length === 0;
    sites.forEach((pattern) => {
      const row = document.createElement('div');
      row.className = 'site-row';
      const name = document.createElement('code');
      name.dir = 'ltr';
      name.textContent = hostOf(pattern);
      const revoke = document.createElement('button');
      revoke.type = 'button';
      revoke.className = 'btn small';
      revoke.textContent = 'لغو اجازه';
      revoke.addEventListener('click', async () => {
        revoke.disabled = true;
        const ok = await HostAccess.revoke([pattern]);
        status(ok ? `اجازهٔ ${hostOf(pattern)} لغو شد.` : 'لغو اجازه انجام نشد.', !ok);
        await render();
      });
      row.append(name, revoke);
      list.append(row);
    });
  }

  $('blanketToggle').addEventListener('click', async () => {
    const button = $('blanketToggle');
    button.disabled = true;
    try {
      if (await HostAccess.hasAll()) {
        const ok = await HostAccess.revoke(HostAccess.ALL.origins);
        status(ok ? 'دسترسی همیشگی خاموش شد؛ از این به بعد برای هر سایت تازه می‌پرسیم.' : 'خاموش‌کردن دسترسی همیشگی انجام نشد.', !ok);
      } else {
        const ok = await HostAccess.requestAll();
        status(ok ? 'دسترسی همیشگی روشن شد؛ دیگر پرسیده نمی‌شود.' : 'اجازه داده نشد.', !ok);
      }
    } finally {
      button.disabled = false;
      await render();
    }
  });

  $('revokeAll').addEventListener('click', async () => {
    const button = $('revokeAll');
    button.disabled = true;
    try {
      const ok = await HostAccess.revokeAllSites();
      status(ok ? 'همهٔ اجازه‌های سایتی لغو شد.' : 'لغو اجازه‌ها انجام نشد.', !ok);
    } finally {
      await render();
    }
  });

  $('closePage').addEventListener('click', () => { try { window.close(); } catch { /* تب را کاربر می‌بندد */ } });

  HostAccess.onChange(() => { render().catch(() => {}); });
  render().catch((error) => status('خواندن وضعیت دسترسی ناموفق بود: ' + (error && error.message ? error.message : error), true));
})();
