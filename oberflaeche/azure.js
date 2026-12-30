// Stellt eine geprüfte Version im Azure des Menschen online. Alles hier läuft mit dessen eigener Anmeldung.
import { ARM, azureAusweis, heimat } from './zugang.js';

const warte = ms => new Promise(f => setTimeout(f, ms));

async function arm(methode, pfad, werte, mandant, fragen) {
  for (let i = 0; ; i++) {
    let r;
    try {
      r = await fetch(ARM + pfad, { method: methode, headers: { authorization: 'Bearer ' + await azureAusweis(mandant, fragen), 'content-type': 'application/json' }, body: werte && JSON.stringify(werte) });
    } catch (e) { if (i < 4 && e instanceof TypeError) { await warte(3000 * (i + 1)); continue; } throw e; }
    if ([429, 502, 503, 504].includes(r.status) && i < 5) { await warte((Number(r.headers.get('retry-after')) || 4 * (i + 1)) * 1000); continue; }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error?.message || 'Status ' + r.status), { status: r.status, code: j.error?.code });
    return j;
  }
}

/** Alle Azure-Abos, die dieses Konto ohne weitere Nachfrage erreicht. */
export async function abos() {
  let mandanten = [{ tenantId: heimat() }];
  try { const l = (await arm('GET', '/tenants?api-version=2022-12-01', null, heimat())).value; if (l?.length) mandanten = l; } catch { /* nur das eigene Verzeichnis */ }
  const listen = await Promise.all(mandanten.map(async m => {
    try { return (await arm('GET', '/subscriptions?api-version=2022-12-01', null, m.tenantId, m.tenantId === heimat())).value.filter(a => a.state === 'Enabled').map(a => ({ abo: a.subscriptionId, name: a.displayName, mandant: m.tenantId, firma: m.displayName })); } catch { return []; }
  }));
  const da = new Map(); for (const a of listen.flat()) if (!da.has(a.abo)) da.set(a.abo, a);
  // Heißen zwei gleich, hilft nur der Anfang ihrer Kennung. Den zeigt auch Azure an.
  const alle = [...da.values()];
  return alle.map(a => ({ ...a, zusatz: alle.some(b => b !== a && b.name === a.name) ? `Kennung beginnt mit ${a.abo.slice(0, 8)}` : '' }));
}

const ANBIETER = ['Microsoft.App', 'Microsoft.Storage'];
/** Schaltet die nötigen Dienste im Abo frei. Kostet nichts, muss einmal pro Abo sein. */
export async function schalteFrei({ abo, mandant }) {
  const stand = async n => (await arm('GET', `/subscriptions/${abo}/providers/${n}?api-version=2021-04-01`, null, mandant)).registrationState;
  await Promise.all(ANBIETER.map(async n => {
    if (await stand(n) === 'Registered') return;
    await arm('POST', `/subscriptions/${abo}/providers/${n}/register?api-version=2021-04-01`, null, mandant);
    for (let i = 0; i < 90; i++) { await warte(4000); if (await stand(n) === 'Registered') return; }
    throw new Error('Azure braucht gerade zu lange, um dein Abo vorzubereiten. Versuch es in ein paar Minuten noch einmal.');
  }));
}
const ORTE = ['germanywestcentral', 'swedencentral', 'northeurope', 'westeurope', 'francecentral', 'switzerlandnorth'];
/** Deutschland zuerst. Nur wenn Azure Apps dort gerade nicht anbietet, der nächste Ort in Europa. */
export async function findeOrt({ abo, mandant }) {
  const { resourceTypes: r } = await arm('GET', `/subscriptions/${abo}/providers/Microsoft.App?api-version=2021-04-01`, null, mandant);
  const da = r?.find(t => t.resourceType === 'managedEnvironments')?.locations?.map(o => o.toLowerCase().replaceAll(' ', ''));
  return ORTE.find(o => !da || da.includes(o)) || ORTE[0];
}

const SCHRITT = { 'Microsoft.Storage/storageAccounts': 0, 'Microsoft.Storage/storageAccounts/fileServices': 1, 'Microsoft.Storage/storageAccounts/fileServices/shares': 1, 'Microsoft.App/managedEnvironments': 1, 'Microsoft.App/managedEnvironments/storages': 1, 'Microsoft.App/containerApps': 2 };
const VERSTAENDLICH = [
  [/AuthorizationFailed|LinkedAuthorizationFailed/i, 'Dein Konto darf in diesem Abo nichts anlegen. Bitte die Person, die euer Azure betreut, um die Rolle „Mitwirkender“.'],
  [/RequestDisallowedByPolicy/i, 'Eine Regel deiner Firma verbietet das in diesem Abo. Sprich mit der Person, die euer Azure betreut.'],
  [/quota|MaxNumberOfRegionalEnvironments|SubscriptionIsOverQuota/i, 'In diesem Abo ist kein Platz mehr frei. Wähle ein anderes Abo oder sprich mit der Person, die euer Azure betreut.'],
  [/ReadOnlyDisabledSubscription|SubscriptionNotRegistered/i, 'Dieses Abo ist gerade nicht aktiv.']
];
const verstaendlich = (code, text) => { const t = VERSTAENDLICH.find(([m]) => m.test(code + ' ' + text)); return Object.assign(new Error(t ? t[1] : 'Azure hat das nicht angenommen.'), { einzelheiten: `${code}: ${text}` }); };

/** @returns {{ adresse, warnung }} melde(schritt) zählt 0 bis 3. */
export async function liefere(plan, melde) {
  const { abo, mandant, gruppe, ort } = plan, wo = `/subscriptions/${abo}/resourcegroups/${gruppe}`;
  let hinweis = null;
  try {
    melde(0);
    if (plan.erst) { await schalteFrei(plan); await arm('PUT', `${wo}?api-version=2022-09-01`, { location: ort, tags: plan.tags }, mandant); }
    if (plan.budget) await arm('PUT', `${wo}/providers/Microsoft.Consumption/budgets/${plan.budget.name}?api-version=2023-11-01`, { properties: plan.budget.properties }, mandant)
      .catch(e => { console.warn('Budget:', e.message); hinweis = 'Die Mail bei zu hohen Kosten konnte in deinem Azure nicht eingerichtet werden.'; });
    const d = `${wo}/providers/Microsoft.Resources/deployments/${plan.name}`;
    await arm('PUT', `${d}?api-version=2022-09-01`, { properties: { mode: 'Incremental', template: plan.vorlage, parameters: plan.parameter } }, mandant);
    for (let i = 0; i < 600; i++) {
      await warte(i < 5 ? 1500 : 5000);
      const { properties: p } = await arm('GET', `${d}?api-version=2022-09-01`, null, mandant);
      if (p.provisioningState === 'Succeeded') { melde(3); const a = p.outputs.adresse.value; return { adresse: /^http/.test(a) ? a : 'https://' + a, hinweis }; }
      if (['Failed', 'Canceled'].includes(p.provisioningState)) {
        const tief = e => e?.details?.length ? tief(e.details[0]) : e, e = tief(p.error) || {};
        throw verstaendlich(e.code || '', e.message || '');
      }
      const ops = (await arm('GET', `${d}/operations?api-version=2022-09-01`, null, mandant).catch(() => ({}))).value || [];
      const offen = ops.filter(o => o.properties.provisioningState !== 'Succeeded' && o.properties.targetResource).map(o => SCHRITT[o.properties.targetResource.resourceType] ?? 0);
      if (ops.length && plan.erst) melde(offen.length ? Math.min(...offen) : 2); else if (!plan.erst) melde(2);
    }
    throw new Error('Azure braucht ungewöhnlich lange. Versuch es gleich noch einmal, Ownrun macht dann dort weiter.');
  } catch (e) { throw e.einzelheiten || !e.code ? e : verstaendlich(e.code, e.message); }
}
