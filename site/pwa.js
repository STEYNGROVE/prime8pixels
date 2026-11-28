(() => {
  const root = document.documentElement;
  const data = document.querySelector('[data-data-mode]');
  const install = document.querySelector('[data-install]');
  let prompt;
  let low = navigator.connection?.saveData === true;
  try {
    const stored = localStorage.getItem('prime8pixels-low-data');
    if (stored !== null) low = stored === 'true';
  } catch {}
  function render() {
    const af = root.lang === 'af-ZA';
    root.classList.toggle('low-data', low);
    if (data) {
      data.textContent = af ? 'Lae dataverbruik' : 'Low data mode';
      data.setAttribute('aria-pressed', String(low));
    }
    if (install) install.textContent = af ? 'Installeer Infinity X' : 'Install Infinity X';
  }
  render();
  document.querySelector('#language')?.addEventListener('click', () => queueMicrotask(render));
  function setupOffline() {
    if (!low && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
  data?.addEventListener('click', () => {
    low = !low;
    try { localStorage.setItem('prime8pixels-low-data', String(low)); } catch {}
    render();
    setupOffline();
  });
  document.querySelector('[data-switch]')?.addEventListener('click', event => {
    try { localStorage.setItem('prime8pixels-language', event.currentTarget.lang === 'af' ? 'af' : 'en'); } catch {}
  });
  window.addEventListener('beforeinstallprompt', event => {
    if (!install) return;
    event.preventDefault();
    prompt = event;
    install.hidden = false;
  });
  install?.addEventListener('click', async () => {
    if (!prompt) return;
    const pending = prompt;
    prompt = undefined;
    install.hidden = true;
    try { await pending.prompt(); } catch {}
  });
  setupOffline();
})();
