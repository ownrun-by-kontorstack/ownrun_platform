// Startet ganz Ownrun auf diesem Computer, ohne Azure und ohne Modellkosten: npm run lokal
import http from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { starte } from '../../plattform/server.js';
import { azureAttrappe } from './azure.mjs';
import { modellAttrappe } from './modell.mjs';

const SEITEN = fileURLToPath(new URL('../../oberflaeche', import.meta.url));
const ARTEN = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2' };

export async function lokal({ port = 4280, limit } = {}) {
  const ordner = await mkdtemp(join(tmpdir(), 'ownrun-lokal-')), oberflaeche = `http://localhost:${port}`, adresse = `http://127.0.0.1:${port + 1}`;
  const modell = await modellAttrappe(port + 2), azure = await azureAttrappe(port + 3, ordner, oberflaeche);
  const ownrun = await starte({
    PATH: process.env.PATH, HOME: process.env.HOME, PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH,
    OWNRUN_ENTWICKLUNG: '1', OWNRUN_BILD: process.env.OWNRUN_BILD, PORT: String(port + 1), OWNRUN_ADRESSE: adresse, OWNRUN_OBERFLAECHE: oberflaeche, OWNRUN_MODELL_ADRESSE: modell.url, OWNRUN_KI_LIMIT: limit,
    OWNRUN_DATEN: process.env.OWNRUN_DATEN || 'ausprobieren'
  });
  // Dieselben Sicherheitsregeln wie im Betrieb, damit Fehler darin schon hier auffallen.
  const regeln = JSON.parse((await readFile(join(SEITEN, 'staticwebapp.config.json'), 'utf8')).replaceAll('__SERVER__', `${adresse} ${azure.url}`)).globalHeaders;
  const web = http.createServer(async (anfrage, antwort) => {
    const pfad = new URL(anfrage.url, oberflaeche).pathname, datei = normalize(join(SEITEN, pfad === '/' ? 'index.html' : pfad));
    if (pfad === '/einstellungen.json') return antwort.writeHead(200, { ...regeln, 'Content-Type': 'application/json' }).end(JSON.stringify({ server: adresse, azure: azure.url, lokal: true }));
    const inhalt = datei.startsWith(SEITEN) && await readFile(datei).catch(() => null);
    if (!inhalt) return antwort.writeHead(404).end();
    antwort.writeHead(200, { ...regeln, 'Content-Type': ARTEN[extname(datei)] || 'application/octet-stream' }).end(inhalt);
  });
  await new Promise(f => web.listen(port, f));
  return { url: oberflaeche, adresse, modell, azure, db: ownrun.db, async stopp() { web.closeAllConnections(); web.close(); azure.stopp(); modell.stopp(); await ownrun.schliesse(); await rm(ordner, { recursive: true, force: true }); } };
}
if (import.meta.main) {
  const l = await lokal();
  console.log(`Ownrun läuft auf ${l.url}. Modell und Azure sind nachgestellt. Beenden mit Strg+C.`);
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => l.stopp().finally(() => process.exit(0)));
}
