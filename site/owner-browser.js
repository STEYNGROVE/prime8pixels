export const ownerSession = Symbol('owner session');
export const authHeaders = identity => identity === ownerSession ? {} : { Authorization: 'Bearer ' + identity };

let ownerStatus;
export function getOwnerStatus() {
  ownerStatus ??= fetch('/api/owner-auth', { cache: 'no-store', redirect: 'error' }).then(async response => {
    if (response.status === 404) return { legacy: true };
    if (!response.ok) return { unavailable: true };
    return response.json();
  }).catch(() => ({ unavailable: true }));
  return ownerStatus;
}

export function ownerWorkspace(status) {
  const path = '/api/owner-auth?continue=command' + (document.documentElement.lang === 'af-ZA' ? '&lang=af' : '');
  if (/^[a-z0-9.-]+$/.test(status.ownerHost || '')) return 'https://' + status.ownerHost + path;
  return path;
}
