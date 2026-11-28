const isAfrikaans = document.documentElement.lang === 'af-ZA';
const localeText = (english, afrikaans) => isAfrikaans ? afrikaans : english;
const localeHome = isAfrikaans ? '/af/' : '/';
function storeLanguage(language) {
  try { localStorage.setItem('prime8pixels-language', language); } catch {}
}
function preferredLanguage() {
  try { return localStorage.getItem('prime8pixels-language'); } catch { return null; }
}
for (const link of document.querySelectorAll('[data-language]')) {
  link.addEventListener('click', () => {
    storeLanguage(link.dataset.language);
    link.hash = location.hash;
  });
}
if (isAfrikaans) storeLanguage('af');
else if (preferredLanguage() === 'af' && !location.hash &&
    (location.pathname === '/' || location.pathname === '/studio')) location.replace('/af' + location.pathname);
