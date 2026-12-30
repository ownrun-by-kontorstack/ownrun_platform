// Ausweis der eigenen Azure-Identität. Ohne Passwort, nur innerhalb von Azure verfügbar.
const merke = new Map();
export async function ausweis(ressource, env = process.env) {
  if (env.OWNRUN_ENTWICKLUNG === '1') return env.OWNRUN_TEST_AUSWEIS || 'lokal';
  const da = merke.get(ressource);
  if (da && da.bis - Date.now() > 300_000) return da.wert;
  const u = new URL(env.IDENTITY_ENDPOINT);
  u.searchParams.set('api-version', '2019-08-01');
  u.searchParams.set('resource', ressource);
  u.searchParams.set('client_id', env.AZURE_CLIENT_ID);
  const r = await fetch(u, { headers: { 'X-IDENTITY-HEADER': env.IDENTITY_HEADER }, signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new Error('Kein Azure-Ausweis: ' + r.status);
  const j = await r.json();
  merke.set(ressource, { wert: j.access_token, bis: Number(j.expires_on) * 1000 });
  return j.access_token;
}
