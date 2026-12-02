import { getOwnerStatus, ownerWorkspace } from '/owner-browser.js';

export async function setupOwnerLogin({ signedIn, signedOut }) {
  const get = id => document.getElementById(id);
  const t = (en, af) => document.documentElement.lang === 'af-ZA' ? af : en;
  const status = await getOwnerStatus();
  if (status.legacy) return;

  const infinity = get('infinity-dashboard');
  const infinityToken = get('infinity-token');
  infinity.hidden = true;
  infinityToken.required = false;
  infinityToken.closest('label').hidden = true;
  const output = get('owner-status');
  get('owner-login').hidden = false;
  if (status.ownerHost || status.unavailable) {
    const link = get('owner-sign-in-link');
    link.href = ownerWorkspace(status);
    link.hidden = false;
    return;
  }

  const customer = get('workspace-auth');
  customer.hidden = true;
  const login = get('owner-pin-form');
  const reset = get('owner-reset');
  const session = get('owner-session');
  const usePasskey = get('owner-passkey');
  const addPasskey = get('owner-add-passkey');
  const supportsPasskeys = Boolean(window.PublicKeyCredential && navigator.credentials);
  let enrolled = status.enrolled;
  let enrollmentOpen = status.enrollmentOpen === true;
  let passkey = status.passkey;
  let busy = false;

  async function api(action, fields) {
    const response = await fetch('/api/owner-auth', {
      method: 'POST', cache: 'no-store', redirect: 'error', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...fields }),
    });
    if (response.status === 429) {
      const minutes = Math.max(1, Math.ceil(Number(response.headers.get('Retry-After')) / 60));
      throw Error(t(`PIN locked. Try again in ${minutes} min.`, `PIN gesluit. Probeer weer oor ${minutes} min.`));
    }
    if (response.status === 401 && action === 'pin') throw Error(t('Incorrect PIN.','Verkeerde PIN.'));
    if (response.status === 403 && action === 'enroll') throw Error(t('Enrollment is closed. Contact your Cloudflare administrator.','Registrasie is gesluit. Kontak jou Cloudflare-administrateur.'));
    if (response.status === 403 && action === 'reset') throw Error(t('Recovery code is invalid or expired.','Die herstelkode is ongeldig of het verval.'));
    if (!response.ok) throw Error(t('The owner request could not be completed.','Die eienaarversoek kon nie voltooi word nie.'));
    return response.json();
  }

  async function act(operation) {
    if (busy) return;
    busy = true;
    get('owner-login').setAttribute('aria-busy', 'true');
    output.textContent = '';
    try {
      await operation();
    } catch (error) {
      output.textContent = error.name === 'NotAllowedError'
        ? t('Passkey request cancelled.','Wagsleutelversoek gekanselleer.') : error.message;
    } finally {
      busy = false;
      get('owner-login').removeAttribute('aria-busy');
    }
  }

  function show(active, freshPin = false) {
    login.hidden = active || !enrolled;
    reset.hidden = active;
    reset.open = !enrolled;
    get('owner-recovery').required = !enrollmentOpen;
    get('owner-recovery-label').hidden = enrollmentOpen;
    get('owner-recovery-help').hidden = enrollmentOpen;
    session.hidden = !active;
    usePasskey.hidden = active || !passkey || !supportsPasskeys;
    addPasskey.hidden = !active || !freshPin || !supportsPasskeys;
    infinity.hidden = !active;
  }

  async function enter(freshPin = false) {
    show(true, freshPin);
    try {
      await signedIn();
    } catch {
      output.textContent = t('Workspace unavailable. Reload to try again.','Die werkruimte is onbeskikbaar. Herlaai om weer te probeer.');
    }
  }

  async function webauthn(action) {
    await import('/webauthn.js');
    const optionsJSON = await api(action + '-options');
    const response = await (action === 'register' ? window.SimpleWebAuthnBrowser.startRegistration
      : window.SimpleWebAuthnBrowser.startAuthentication)({ optionsJSON });
    await api(action, { response });
  }

  login.addEventListener('submit', event => {
    event.preventDefault();
    const pin = get('owner-pin').value;
    login.reset();
    void act(async () => {
      await api('pin', { pin });
      await enter(true);
    });
  });

  const resetForm = get('owner-reset-form');
  resetForm.addEventListener('submit', event => {
    event.preventDefault();
    const pin = get('owner-new-pin').value;
    const confirmed = get('owner-confirm-pin').value;
    const code = get('owner-recovery').value.trim();
    resetForm.reset();
    void act(async () => {
      if (pin !== confirmed) throw Error(t('PINs must match.','PIN’s moet ooreenstem.'));
      if (enrollmentOpen) await api('enroll', { pin });
      else await api('reset', { pin, code });
      enrolled = true;
      enrollmentOpen = false;
      passkey = false;
      signedOut();
      show(false);
      output.textContent = t('PIN saved. Sign in with your new PIN.','PIN gestoor. Meld aan met jou nuwe PIN.');
      get('owner-pin').focus();
    });
  });

  usePasskey.addEventListener('click', () => void act(async () => {
    await webauthn('passkey');
    await enter();
  }));
  addPasskey.addEventListener('click', () => void act(async () => {
    await webauthn('register');
    passkey = true;
    output.textContent = t('Passkey added.','Wagsleutel bygevoeg.');
  }));
  get('owner-logout').addEventListener('click', () => void act(async () => {
    await api('logout');
    signedOut();
    show(false);
    get('owner-pin').focus();
  }));

  window.addEventListener('pagehide', () => {
    login.reset();
    resetForm.reset();
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted) location.reload();
  });
  show(false);
  if (status.signedIn) await enter();
}
