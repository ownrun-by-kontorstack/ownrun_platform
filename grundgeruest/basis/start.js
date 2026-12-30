// Startet die App: node basis/start.js
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Abgeloest } from './ablage.js';
import { Regel, oeffne } from './daten.js';
import { anmeldung } from './anmeldung.js';

const env = process.env;
const WURZEL = fileURLToPath(new URL('..', import.meta.url));
const SEITEN = join(WURZEL, 'app', 'oberflaeche');
const ARTEN = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };

const app = JSON.parse(await readFile(join(WURZEL, 'app', 'app.json'), 'utf8'));
const daten = await oeffne(app, env);
const login = anmeldung(daten, env);

const eigene = [];
const { default: richteEin } = await import(pathToFileURL(join(WURZEL, 'app', 'server.js')).href);
await richteEin?.({
  Regel, vor: daten.vor, berechne: daten.berechne,
  route(methode, pfad, fn) {
    if (!/^\/api\/[a-z0-9_\-/]+$/.test(pfad)) throw new Error(`Adresse „${pfad}“ muss mit /api/ beginnen.`);
    eigene.push({ methode, pfad, fn });
  }
});

const json = (a, status, wert) => a.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(JSON.stringify(wert));

async function koerper(anfrage) {
  if (anfrage.method === 'GET' || anfrage.method === 'HEAD') return undefined;
  let groesse = 0; const teile = [];
  for await (const t of anfrage) { if ((groesse += t.length) > 1_000_000) throw new Regel('Das ist zu groß.', 413); teile.push(t); }
  if (!groesse) return {};
  try { return JSON.parse(Buffer.concat(teile)); } catch { throw new Regel('Das konnte nicht gelesen werden.', 400); }
}

async function api(anfrage, antwort, pfad, frage, inhalt, person) {
  if (pfad === '/api/_app') return json(antwort, 200, { ...app, person });
  const treffer = eigene.find(r => r.methode === anfrage.method && r.pfad === pfad);
  if (treffer) return json(antwort, 200, await daten.mit(db => treffer.fn({ db, person, werte: inhalt, frage: Object.fromEntries(frage) })) ?? {});
  const [, , s, id, tat, zuviel] = pfad.split('/');
  if (zuviel !== undefined || !s) throw new Regel('Das gibt es hier nicht.', 404);
  const m = anfrage.method;
  if (!id && m === 'GET') return json(antwort, 200, { eintraege: await daten.mit(db => db.liste(s, Object.fromEntries(frage))) });
  if (!id && m === 'POST') return json(antwort, 201, await daten.mit(db => db.anlegen(s, inhalt)));
  if (id && !tat && m === 'GET') return json(antwort, 200, await daten.mit(db => db.hole(s, id)));
  if (id && !tat && m === 'PUT') return json(antwort, 200, await daten.mit(db => db.aendern(s, id, inhalt)));
  if (id && !tat && m === 'DELETE') return json(antwort, 200, await daten.loesche(s, id));
  if (id && tat === 'wiederherstellen' && m === 'POST') return json(antwort, 200, await daten.holeZurueck(s, id));
  throw new Regel('Das gibt es hier nicht.', 404);
}

const server = http.createServer(async (anfrage, antwort) => {
  try {
    const u = new URL(anfrage.url, 'http://app'), pfad = decodeURIComponent(u.pathname);
    antwort.setHeader('X-Content-Type-Options', 'nosniff');
    antwort.setHeader('Referrer-Policy', 'no-referrer');
    antwort.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    if (pfad === '/ownrun/stand') return json(antwort, 200, { app: env.OWNRUN_APP || null, version: env.OWNRUN_VERSION || null, bereit: true });
    // Änderungen nur von der eigenen Seite aus, nicht von fremden Seiten im selben Browser.
    if (!['GET', 'HEAD'].includes(anfrage.method) && !['same-origin', undefined].includes(anfrage.headers['sec-fetch-site'])) return json(antwort, 403, { fehler: 'Das geht nur in der App selbst.' });
    const inhalt = await koerper(anfrage);
    if (pfad.startsWith('/ownrun/') && await login.behandle(anfrage, antwort, pfad, inhalt)) return;
    const person = await login.wer(anfrage);
    if (!person) {
      if (pfad.startsWith('/api/')) return json(antwort, 401, { fehler: 'Bitte melde dich an.' });
      return antwort.writeHead(302, { Location: '/ownrun/anmelden', 'Cache-Control': 'no-store' }).end();
    }
    if (pfad.startsWith('/api/')) return await api(anfrage, antwort, pfad, u.searchParams, inhalt, person);
    const datei = normalize(join(SEITEN, pfad === '/' ? 'index.html' : pfad));
    if (!datei.startsWith(SEITEN + sep)) return antwort.writeHead(404).end();
    const daten_ = await readFile(datei).catch(() => null);
    if (!daten_) return antwort.writeHead(404).end();
    antwort.writeHead(200, { 'Content-Type': (ARTEN[extname(datei)] || 'application/octet-stream') + '; charset=utf-8', 'Cache-Control': 'no-cache' }).end(daten_);
  } catch (e) {
    const status = e instanceof Regel || e instanceof Abgeloest ? e.status : e instanceof URIError ? 400 : 500;
    if (status === 500) console.error(e);
    if (!antwort.headersSent) json(antwort, status, { fehler: status === 500 ? 'Da ist etwas schiefgegangen. Deine Daten sind sicher.' : e.message });
    else antwort.end();
  }
});
server.listen(Number(env.PORT) || 8080, env.OWNRUN_HOST || '0.0.0.0', () => console.log('App bereit auf ' + server.address().port));
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { server.close(); server.closeAllConnections(); daten.schliesse().finally(() => process.exit(0)); });
