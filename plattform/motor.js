// Der Datenbank-Motor (PGlite, PostgreSQL ohne eigenen Server) als ein Paket. Jede App holt ihn einmal ab und prüft die Prüfsumme.
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { vorlage } from '../grundgeruest/vorlage.js';

const ORT = new URL('.', import.meta.resolve('@electric-sql/pglite')), DABEI = /^((index|initdb|pglite|chunk-[A-Z0-9]+)\.js|(pglite|initdb)\.wasm|pglite\.data|fs\/[a-z0-9-]+\.js|fs\/chunk-[A-Z0-9]+\.js)$/;
let fertig;
/** @returns {Promise<{ hash: string, paket: Buffer }>} */
export const motor = () => fertig ??= (async () => {
  const namen = (await readdir(ORT, { recursive: true })).filter(n => DABEI.test(n)).sort(), da = { 'package.json': Buffer.from('{"type":"module"}'), LICENSE: await readFile(new URL('../LICENSE', ORT)) };
  for (const n of namen) da[n] = await readFile(new URL(n, ORT));
  // Im Bild von Ownrun liegt die Vorlage fertig dabei. So bleibt die Prüfsumme nach jedem Aufwachen dieselbe.
  da['vorlage.tgz'] = process.env.OWNRUN_VORLAGE ? await readFile(process.env.OWNRUN_VORLAGE) : await vorlage();
  const inhalt = Buffer.from(JSON.stringify(Object.fromEntries(Object.entries(da).map(([n, b]) => [n, b.toString('base64')]))));
  return { hash: createHash('sha256').update(inhalt).digest('hex'), paket: gzipSync(inhalt) };
})();
