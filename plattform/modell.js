// Zugang zum Sprachmodell, mit Kostenlimit pro App.
// Der Coding-Agent bekommt nie einen echten Schlüssel. Er spricht mit diesem Zwischenstück, und das zählt mit.
import Anthropic from '@anthropic-ai/sdk';
import { AnthropicFoundry } from '@anthropic-ai/foundry-sdk';
import { ausweis } from './azure-ausweis.js';
import { Halt } from './kette.js';

// Preise je 1 Mio. Tokens. In US-Dollar gelistet, vorsichtig 1:1 als Euro gerechnet.
const PREISE = {
  'claude-opus-5-5': { ein: 4, aus: 20, lesen: 0.2, schreiben: 5 },
  'claude-sonnet-5-5': { ein: 2, aus: 10, lesen: 0.1, schreiben: 2.5 },
  // Haiku kostet mehr, sobald eine Anfrage über 100.000 Tokens Eingabe hat. Gelesenes aus dem Zwischenspeicher zählt dabei mit.
  'claude-haiku-5-5': { ein: 0.1, aus: 0.5, lesen: 0.01, schreiben: 0.125, lang: { ein: 0.5, aus: 2.5, lesen: 0.05, schreiben: 0.625 } }
};
const LANG = 100_000;
const MAX_AUS = 32_000;
const KOPF = ['anthropic-version', 'anthropic-beta', 'content-type', 'accept'];

export function modell(db, env) {
  const name = env.OWNRUN_MODELL || 'claude-haiku-5-5', preis = PREISE[name], schluessel = env.OWNRUN_MODELL_SCHLUESSEL || '',
    basis = (env.OWNRUN_MODELL_ADRESSE || (schluessel ? 'https://api.anthropic.com' : '')).replace(/\/$/, '');
  if (!preis) throw new Error(`Für das Modell ${name} fehlt der Preis.`);
  // Zwei Wege zum Modell: über Azure mit dem Ausweis des Servers, oder direkt bei Anthropic mit einem eigenen Schlüssel, der nur hier im Server liegt.
  const token = () => ausweis('https://cognitiveservices.azure.com', env);
  const eintritt = async () => schluessel ? { 'x-api-key': schluessel } : { authorization: 'Bearer ' + await token() };
  const bereit = () => { if (!basis) throw new Halt('Ownrun kann gerade nichts bauen: Das Sprachmodell ist noch nicht verbunden.', 503); };
  const reserviert = new Map(); // App → Summe laufender Anfragen, damit parallele Anfragen das Limit nicht gemeinsam reißen

  const preisBei = eingabe => eingabe > LANG && preis.lang || preis;
  const eur = u => {
    const ein = u.input_tokens || 0, gelesen = u.cache_read_input_tokens || 0, geschrieben = u.cache_creation_input_tokens || 0, p = preisBei(ein + gelesen + geschrieben);
    return (ein * p.ein + (u.output_tokens || 0) * p.aus + gelesen * p.lesen + geschrieben * p.schreiben) / 1e6;
  };

  async function stand(app) {
    const z = await db.eins(`SELECT a.grenze, coalesce((SELECT sum(eur) FROM kosten k WHERE k.app = a.id AND k.zeit >= date_trunc('month', now())), 0) AS summe FROM app a WHERE a.id = $1`, [app]);
    const grenze = Number(z.grenze.ki_eur), summe = Number(z.summe);
    return { summe, grenze, warnung: summe >= grenze * 0.8, voll: summe >= grenze };
  }
  /** Reserviert den schlimmsten Fall. So wird das Limit nie überschritten, auch nicht um eine Anfrage. */
  async function reserviere(app, zeichen, maxAus) {
    const ein = zeichen / 2.5, p = preisBei(ein), hoechstens = (ein * p.schreiben + maxAus * p.aus) / 1e6, s = await stand(app), offen = reserviert.get(app) || 0;
    if (s.summe + offen + hoechstens > s.grenze) throw new Halt('Das Kostenlimit dieser App ist erreicht. Du kannst es bei „Kosten“ ändern.', 402);
    reserviert.set(app, offen + hoechstens);
    return () => reserviert.set(app, Math.max(0, (reserviert.get(app) || 0) - hoechstens));
  }
  const buche = ({ app, aenderung, zweck }, u) => db.frage('INSERT INTO kosten (app, aenderung, zweck, modell, eur, einzelheiten) VALUES ($1, $2, $3, $4, $5, $6)',
    [app, aenderung, zweck, name, eur(u).toFixed(6), JSON.stringify({ ein: u.input_tokens || 0, aus: u.output_tokens || 0, gelesen: u.cache_read_input_tokens || 0, geschrieben: u.cache_creation_input_tokens || 0 })]);

  /** Reicht genau zwei Adressen durch und zählt, was sie kosten. */
  async function vermittle(anfrage, antwort, pfad, roh, lauf) {
    if (!['/v1/messages', '/v1/messages/count_tokens'].includes(pfad) || anfrage.method !== 'POST') throw new Halt('Nicht erlaubt.', 404);
    bereit();
    const zaehlen = pfad.endsWith('count_tokens');
    const koerper = JSON.parse(roh);
    koerper.model = name;
    if (!zaehlen) koerper.max_tokens = Math.min(koerper.max_tokens || MAX_AUS, MAX_AUS);
    const gib = zaehlen ? () => {} : await reserviere(lauf.app, roh.length, koerper.max_tokens);
    const abbruch = new AbortController();
    antwort.on('close', () => { if (!antwort.writableFinished) abbruch.abort(); });
    const u = {};
    let gesehen = false;
    try {
      const kopf = Object.fromEntries(KOPF.filter(k => anfrage.headers[k]).map(k => [k, anfrage.headers[k]]));
      const r = await fetch(basis + pfad, { method: 'POST', headers: { ...kopf, ...await eintritt() }, body: JSON.stringify(koerper), signal: abbruch.signal });
      antwort.writeHead(r.status, { 'content-type': r.headers.get('content-type') || 'application/json', ...(r.headers.get('retry-after') ? { 'retry-after': r.headers.get('retry-after') } : {}) });
      const merke = m => { const n = m?.message?.usage || m?.usage; if (n) { gesehen = true; for (const [k, w] of Object.entries(n)) if (typeof w === 'number') u[k] = Math.max(u[k] || 0, w); } };
      const strom = (r.headers.get('content-type') || '').includes('event-stream');
      let rest = '';
      const lesen = new TextDecoder();
      for await (const teil of r.body) {
        antwort.write(teil);
        rest += lesen.decode(teil, { stream: true });
        if (strom) { const zeilen = rest.split('\n'); rest = zeilen.pop(); for (const z of zeilen) if (z.startsWith('data:')) try { merke(JSON.parse(z.slice(5))); } catch { /* unvollständig */ } }
      }
      if (!strom) try { merke(JSON.parse(rest)); } catch { /* keine Zählung */ }
      antwort.end();
    } finally {
      if (gesehen && !zaehlen) await buche({ app: lauf.app, aenderung: lauf.aenderung, zweck: 'bauen' }, u);
      gib();
    }
  }

  /** Der fertige Zugang für Ownruns eigene Fragen an das Modell. */
  function client(einstellungen) {
    bereit();
    return schluessel ? new Anthropic({ baseURL: basis, apiKey: schluessel, authToken: null, ...einstellungen }) : new AnthropicFoundry({ baseURL: basis, azureADTokenProvider: token, ...einstellungen });
  }

  return { name, client, stand, reserviere, buche, vermittle };
}
