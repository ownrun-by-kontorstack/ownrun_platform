// Einstieg eines Laufs: node werkstatt/lauf.js
// Der Container kennt nur die Adresse von Ownrun und einen Einmal-Schlüssel für genau diesen Lauf.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { betretbar } from './start.js';

const { OWNRUN_SERVER: server, OWNRUN_LAUF: schluessel, OWNRUN_ART: art } = process.env;
// Nichts davon soll an Programme weitergehen, die dieser Lauf startet.
delete process.env.OWNRUN_LAUF; delete process.env.OWNRUN_SERVER;
// Wird der Lauf beendet, nimmt er alles mit, was er gestartet hat (die Aufräumer hängen an „exit“).
for (const s of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.once(s, () => process.exit(143));

async function ruf(pfad, werte, versuche = 3) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(server + pfad, { method: werte ? 'POST' : 'GET', headers: { authorization: 'Bearer ' + schluessel, 'content-type': 'application/json' }, body: werte && JSON.stringify(werte), signal: AbortSignal.timeout(60_000) });
      const j = await r.json().catch(() => ({}));
      if (r.ok) return j;
      const e = new Error(j.fehler || 'Status ' + r.status); e.endgueltig = r.status < 500; throw e;
    } catch (e) { if (e.endgueltig || i >= versuche) throw e; await new Promise(f => setTimeout(f, 2000 * i)); }
  }
}

const ordner = await mkdtemp(join(tmpdir(), 'lauf-')); await betretbar(ordner);
let status = 0;
try {
  const auftrag = await ruf('/werkstatt/auftrag');
  const melde = text => ruf('/werkstatt/fortschritt', { text }, 1).catch(() => {});
  if (art === 'bauen') await (await import('./bauen.js')).baue({ auftrag, ordner, server, schluessel, melde, ruf });
  else if (art === 'pruefen') await ruf('/werkstatt/bericht', { punkte: await (await import('./pruefen.js')).pruefe({ ...auftrag, ordner, melde }) });
  else if (art === 'vorschau') await (await import('./vorschau.js')).zeige({ auftrag, ordner, server, schluessel });
  else throw new Error('Unbekannter Lauf: ' + art);
} catch (e) {
  status = 1;
  console.error(`Lauf ${art}:`, e);
  await ruf('/werkstatt/abbruch', { text: e.fuerMenschen || (art === 'bauen' ? 'Beim Bauen ist etwas schiefgegangen. Versuch es bitte noch einmal.' : 'Beim Prüfen ist etwas schiefgegangen. Versuch es bitte noch einmal.') }).catch(() => {});
}
await rm(ordner, { recursive: true, force: true }).catch(() => {});
process.exit(status);
