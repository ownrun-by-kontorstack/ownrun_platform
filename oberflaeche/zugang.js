// Anmeldung mit dem Microsoft-Konto und der Draht zu Ownrun.
// Ownrun bekommt nur den Nachweis, wer da ist. Der Zugang zu Azure bleibt in diesem Browser.
const E = await (await fetch('einstellungen.json', { cache: 'no-store' })).json();
const LOKAL = E.lokal === true && ['localhost', '127.0.0.1'].includes(location.hostname);
const AZURE = ['https://management.azure.com/user_impersonation'];
export const ARM = LOKAL ? E.azure : 'https://management.azure.com';
export const SERVER = E.server;

const m = LOKAL ? null : new msal.PublicClientApplication({
  auth: { clientId: E.clientId, authority: 'https://login.microsoftonline.com/organizations', redirectUri: location.origin + '/', postLogoutRedirectUri: location.origin + '/' },
  cache: { cacheLocation: 'localStorage' }
});
let konto = null;

export async function start() {
  // Ownrun schläft, wenn es niemand nutzt. So wacht es schon auf, während du dich anmeldest.
  fetch(SERVER + '/gesund', { mode: 'no-cors' }).catch(() => {});
  if (LOKAL) { const n = sessionStorage.getItem('lokal'); konto = n && { name: n, tenantId: 'lokal' }; return konto; }
  const r = await m.handleRedirectPromise();
  konto = r?.account || m.getActiveAccount() || m.getAllAccounts()[0] || null;
  if (konto) m.setActiveAccount(konto);
  return konto;
}
/** nurLogin: Wer nur eine App öffnet, muss keinen Zugriff auf Azure erlauben. */
export function anmelden({ nurLogin = false, wechseln = false } = {}) {
  if (LOKAL) { sessionStorage.setItem('lokal', wechseln ? 'anna' : 'lucas'); location.reload(); return; }
  return m.loginRedirect({ scopes: nurLogin ? ['openid', 'profile', 'email'] : AZURE, ...(wechseln && { prompt: 'select_account' }) });
}
export function abmelden() {
  if (LOKAL) { sessionStorage.clear(); location.hash = ''; location.reload(); return; }
  return m.logoutRedirect({ account: konto });
}

async function ausweis() {
  if (LOKAL) return 'lokal:' + konto.name;
  const frage = { scopes: ['openid', 'profile', 'email'], account: konto };
  try {
    let r = await m.acquireTokenSilent(frage);
    if (!r.idToken || (r.idTokenClaims?.exp || 0) * 1000 < Date.now() + 60_000) r = await m.acquireTokenSilent({ ...frage, forceRefresh: true });
    return r.idToken;
  } catch (e) { if (e instanceof msal.InteractionRequiredAuthError) { await m.acquireTokenRedirect(frage); return new Promise(() => {}); } throw e; }
}
export async function azureAusweis(mandant, fragen = true) {
  if (LOKAL) return 'lokal';
  const frage = { scopes: AZURE, account: konto, ...(mandant && { authority: 'https://login.microsoftonline.com/' + mandant }) };
  try { return (await m.acquireTokenSilent(frage)).accessToken; } catch (e) {
    if (fragen && e instanceof msal.InteractionRequiredAuthError) { await m.acquireTokenRedirect(frage); return new Promise(() => {}); }
    throw e;
  }
}
export const heimat = () => konto?.tenantId;

export async function ruf(methode, pfad, werte) {
  let r;
  try {
    r = await fetch(SERVER + '/api/v1' + pfad, { method: methode, headers: { authorization: 'Bearer ' + await ausweis(), ...(werte && { 'content-type': 'application/json' }) }, body: werte && JSON.stringify(werte) });
  } catch (e) { throw Object.assign(new Error('Ownrun ist gerade nicht erreichbar. Prüfe dein Internet und versuch es gleich noch einmal.'), { netz: true }); }
  if (r.headers.get('content-type') === 'application/zip') return r.blob();
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.fehler || 'Das hat nicht geklappt.'), { status: r.status });
  return j;
}
