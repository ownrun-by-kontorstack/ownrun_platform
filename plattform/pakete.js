// Eine Version ist ein eingefrorenes Paket: das Grundgerüst von Ownrun plus der Code des Agenten.
// Der Name der Version ist die Prüfsumme des Inhalts. Dasselbe Paket wird geprüft, gezeigt und ausgeliefert.
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { crc32, deflateRawSync, gunzipSync, gzipSync } from 'node:zlib';
import { Halt } from './kette.js';

const WURZEL = new URL('../grundgeruest/', import.meta.url);
const ERLAUBT = /^app\/(app\.json|server\.js|beispiele\.json|[a-z0-9-]+\.js|oberflaeche\/[a-z0-9-]+\.(html|js|css|svg))$/;

async function liesOrdner(ordner) {
  const da = {};
  for (const e of await readdir(new URL(ordner, WURZEL), { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue;
    const voll = `${e.parentPath}/${e.name}`, name = ordner + voll.slice(new URL(ordner, WURZEL).pathname.length).replace(/^\/+/, '');
    da[name] = await readFile(voll, 'utf8');
  }
  return da;
}
export const vorlage = () => liesOrdner('app/');

export function pruefeDateien(dateien) {
  const namen = Object.keys(dateien || {});
  if (!namen.length || namen.length > 60) throw new Halt('Der Code ist leer oder hat zu viele Dateien.', 422);
  let groesse = 0;
  for (const n of namen) {
    if (!ERLAUBT.test(n) || typeof dateien[n] !== 'string') throw new Halt(`Die Datei „${n}“ ist nicht erlaubt.`, 422);
    groesse += dateien[n].length;
  }
  if (groesse > 1_500_000) throw new Halt('Der Code ist zu groß.', 422);
  for (const n of ['app/app.json', 'app/server.js', 'app/oberflaeche/index.html']) if (!dateien[n]) throw new Halt(`Die Datei „${n}“ fehlt.`, 422);
}

/** Baut das Paket. Das Grundgerüst kommt immer von hier, nie vom Agenten. */
export async function packe(dateien) {
  pruefeDateien(dateien);
  const alle = {
    ...dateien, ...await liesOrdner('basis/'),
    'package.json': JSON.stringify({ name: 'app', private: true, type: 'module', engines: { node: '>=22' }, scripts: { start: 'OWNRUN_DATEN=./daten node basis/start.js' }, dependencies: { '@electric-sql/pglite': '0.6.4' } }, null, 2) + '\n',
    'LIESMICH.md': LIESMICH
  };
  const inhalt = Buffer.from(JSON.stringify(Object.fromEntries(Object.keys(alle).sort().map(n => [n, alle[n]]))));
  return { hash: createHash('sha256').update(inhalt).digest('hex'), paket: gzipSync(inhalt, { level: 9 }) };
}
export const entpacke = paket => JSON.parse(gunzipSync(paket));
export const nurApp = alle => Object.fromEntries(Object.entries(alle).filter(([n]) => n.startsWith('app/')));

/** ZIP zum Mitnehmen: der ganze Code, ohne Haken. */
export function alsZip(alle) {
  const teile = [], verzeichnis = []; let ort = 0;
  for (const [name, text] of Object.entries(alle)) {
    const n = Buffer.from(name), roh = Buffer.from(text), klein = deflateRawSync(roh), k = Buffer.alloc(30), v = Buffer.alloc(46);
    k.writeUInt32LE(0x04034b50, 0); k.writeUInt16LE(20, 4); k.writeUInt16LE(0x0800, 6); k.writeUInt16LE(8, 8); k.writeUInt16LE(0x21, 12);
    k.writeUInt32LE(crc32(roh), 14); k.writeUInt32LE(klein.length, 18); k.writeUInt32LE(roh.length, 22); k.writeUInt16LE(n.length, 26);
    v.writeUInt32LE(0x02014b50, 0); v.writeUInt16LE(20, 4); k.copy(v, 6, 4, 30); v.writeUInt32LE(ort, 42);
    teile.push(k, n, klein); verzeichnis.push(v, n); ort += 30 + n.length + klein.length;
  }
  const verz = Buffer.concat(verzeichnis), ende = Buffer.alloc(22), zahl = Object.keys(alle).length;
  ende.writeUInt32LE(0x06054b50, 0); ende.writeUInt16LE(zahl, 8); ende.writeUInt16LE(zahl, 10); ende.writeUInt32LE(verz.length, 12); ende.writeUInt32LE(ort, 16);
  return Buffer.concat([...teile, verz, ende]);
}

const LIESMICH = `# Deine App

Das ist der ganze Code deiner App. Er gehört dir und läuft auch ohne Ownrun.

- \`app/\` ist das, was deine App ausmacht: Felder, Regeln und Seiten.
- \`basis/\` ist das Grundgerüst: Server, Login und Datenbank (PostgreSQL, eingebettet).

Starten mit Node 22 oder neuer: \`npm install\`, dann \`npm start\`. Die Daten liegen im Ordner aus \`OWNRUN_DATEN\`.
Die nötigen Einstellungen stehen in \`basis/start.js\`, \`basis/daten.js\` und \`basis/anmeldung.js\`.
Der Login läuft über Ownrun. Ohne Ownrun ersetzt du \`basis/anmeldung.js\` durch euren eigenen.
`;
