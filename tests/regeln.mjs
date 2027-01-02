// Die Leitplanken, einzeln geprüft: Kette, eingefrorene Versionen, Verlauf, Abschottung des Agenten, Kostenlimit.
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hash, laeufe } from '../plattform/ausweise.js';
import { kette } from '../plattform/kette.js';
import { modell } from '../plattform/modell.js';
import { packe, vorlage } from '../plattform/pakete.js';
import { speicher } from '../plattform/speicher.js';
import { wache } from '../werkstatt/bauen.js';

const db = await speicher({ OWNRUN_DATEN: 'ausprobieren' }), k = kette(db);
const mensch = { art: 'mensch', name: 'lucas' }, agent = { art: 'agent', name: 'Coding-Agent' }, pruefstand = { art: 'pruefstand', name: 'Prüfstand' }, ownrun = { art: 'ownrun', name: 'Ownrun' };
const V = 'a'.repeat(64), W = 'b'.repeat(64), gruen = version => ({ bericht: { gruen: true, version, punkte: [] } });
await db.frage(`INSERT INTO app (id, besitzer, mandant, mail, name, grenze) VALUES ('a', 'x', 'm', 'a@example.org', 'CRM', '{"ki_eur": 1}')`);
let nr = 0;
const neue = async () => { const id = 'w' + ++nr; await db.frage(`INSERT INTO aenderung (id, app, nr, wunsch, vorschlag) VALUES ($1, 'a', $2, 'Test', '{"regel":"R","beispiel":"B"}')`, [id, nr]); return id; };
const halt = (p, status) => assert.rejects(p, e => e.status === status || assert.fail(`${status} erwartet, bekam ${e.status}: ${e.message}`));
let geprueft = 0; const pruefe = async (name, f) => { await f(); geprueft++; console.log('ok  ' + name); };

await pruefe('Keine Station lässt sich überspringen, von keiner Rolle', async () => {
  const ziele = ['verstanden', 'gebaut', 'geprueft', 'bestaetigt', 'online'], rollen = { verstanden: mensch, gebaut: agent, geprueft: pruefstand, bestaetigt: mensch, online: ownrun }, id = await neue();
  const beleg = { gebaut: { version: V }, geprueft: gruen(V), online: { gesehen: V } };
  for (const [i, ziel] of ziele.entries()) {
    for (const spaeter of ziele.slice(i + 1)) await halt(k.weiter(id, spaeter, rollen[spaeter], beleg[spaeter]), 409);
    for (const falsch of [mensch, agent, pruefstand, ownrun].filter(r => r !== rollen[ziel])) await halt(k.weiter(id, ziel, falsch, beleg[ziel]), 403);
    await k.weiter(id, ziel, rollen[ziel], beleg[ziel]);
  }
  assert.equal((await db.eins('SELECT status FROM aenderung WHERE id = $1', [id])).status, 'online');
});
await pruefe('Rot oder für eine andere Version geprüft geht nicht weiter', async () => {
  const id = await neue();
  await k.weiter(id, 'verstanden', mensch); await k.weiter(id, 'gebaut', agent, { version: V });
  await halt(k.weiter(id, 'geprueft', pruefstand, { bericht: { gruen: false, version: V, punkte: [] } }), 409);
  await halt(k.weiter(id, 'geprueft', pruefstand, gruen(W)), 409);
  await k.weiter(id, 'geprueft', pruefstand, gruen(V)); await k.weiter(id, 'bestaetigt', mensch);
  await halt(k.weiter(id, 'online', ownrun, { gesehen: W }), 409);
});
await pruefe('Auch an der Kette vorbei lässt die Datenbank nichts überspringen', async () => {
  const id = await neue();
  for (const s of ['gebaut', 'geprueft', 'bestaetigt', 'online']) await assert.rejects(db.frage('UPDATE aenderung SET status = $2 WHERE id = $1', [id, s]), /übersprungen/);
});
await pruefe('Versionen sind eingefroren, der Verlauf lässt sich nicht ändern', async () => {
  const p = await packe(await vorlage());
  await db.frage(`INSERT INTO version (app, hash, aenderung, paket, vertrag) VALUES ('a', $1, 'w1', $2, '{}')`, [p.hash, p.paket]);
  await assert.rejects(db.frage(`UPDATE version SET paket = '\\x00'`), /eingefroren/); await assert.rejects(db.frage('DELETE FROM version'), /eingefroren/);
  await assert.rejects(db.frage('DELETE FROM ereignis'), /Verlauf/); await assert.rejects(db.frage(`UPDATE ereignis SET wer = 'x'`), /Verlauf/);
  assert.equal((await packe(await vorlage())).hash, p.hash, 'Gleicher Inhalt muss dieselbe Version ergeben');
});
await pruefe('Der Agent kann weder Login noch Prüfung mitliefern', async () => {
  const gut = await vorlage();
  for (const n of ['basis/anmeldung.js', 'app/../basis/start.js', 'werkstatt/pruefen.js', 'package.json', 'app/oberflaeche/../../x.js', '/etc/x.js']) await halt(packe({ ...gut, [n]: 'x' }), 422);
});
await pruefe('Der Agent bleibt in seinem Ordner, auch über Umwege', async () => {
  const wurzel = await realpath(await mkdtemp(join(tmpdir(), 'wache-'))), ordner = join(wurzel, 'arbeit'); await mkdir(join(ordner, 'app'), { recursive: true });
  await writeFile(join(wurzel, 'geheim.txt'), 'x'); await symlink(wurzel, join(ordner, 'app', 'raus'));
  const w = wache(ordner), darf = async (tool_name, tool_input) => (await w({ tool_name, tool_input })).hookSpecificOutput?.permissionDecision !== 'deny';
  for (const [n, e] of [['Bash', { command: 'ls' }], ['WebFetch', { url: 'https://example.org' }], ['Read', { file_path: '/etc/hosts' }], ['Read', { file_path: join(ordner, '..', 'geheim.txt') }], ['Read', { file_path: 'app/raus/geheim.txt' }], ['Read', { file_path: '~/x' }],
    ['Glob', { pattern: '../**' }], ['Grep', { pattern: 'x', path: '/' }], ['Write', { file_path: 'basis/start.js' }], ['Write', { file_path: 'app/app.json' }], ['Edit', { file_path: 'app/raus/neu.js' }]]) assert.equal(await darf(n, e), false, `${n} ${JSON.stringify(e)} war erlaubt`);
  for (const [n, e] of [['Read', { file_path: 'app/server.js' }], ['Write', { file_path: join(ordner, 'app/server.js') }], ['Glob', { pattern: 'app/**' }]]) assert.equal(await darf(n, e), true, `${n} war verboten`);
  await rm(wurzel, { recursive: true });
});
await pruefe('Der Schlüssel eines Laufs gilt nur für seine Aufgabe und nur bis zum Ende', async () => {
  const l = laeufe(db), { id, schluessel } = await l.anlegen({ app: 'a', aenderung: 'w1', art: 'bauen', minuten: 5 });
  assert.equal((await l.wer(schluessel, 'bauen')).app, 'a'); await halt(l.wer(schluessel, 'pruefen'), 401); await halt(l.wer('falsch', 'bauen'), 401);
  assert.equal(await db.eins('SELECT 1 FROM lauf WHERE schluessel_hash = $1', [schluessel]), undefined, 'Der Schlüssel steht im Klartext'); assert.ok(await db.eins('SELECT 1 FROM lauf WHERE schluessel_hash = $1', [hash(schluessel)]));
  await l.schliesse(id); await halt(l.wer(schluessel, 'bauen'), 401);
});
await pruefe('Das Kostenlimit hält, auch bei gleichzeitigen Anfragen, und warnt vorher', async () => {
  const m = modell(db, { OWNRUN_MODELL: 'claude-opus-5-5' }), gib = await m.reserviere('a', 1000, 32_000);
  await halt(m.reserviere('a', 1000, 32_000), 402); gib(); (await m.reserviere('a', 1000, 32_000))();
  assert.equal((await m.stand('a')).warnung, false);
  await m.buche({ app: 'a', aenderung: 'w1', zweck: 'bauen' }, { output_tokens: 42_000 });
  const s = await m.stand('a'); assert.equal(s.summe, 0.84); assert.equal(s.warnung, true); assert.equal(s.voll, false); await halt(m.reserviere('a', 1000, 32_000), 402);
});
await pruefe('Ohne Angabe baut Haiku, und lange Anfragen zählen mit dem höheren Preis', async () => {
  const m = modell(db, {}), eur = async u => { await m.buche({ app: 'a', aenderung: 'w1', zweck: 'preis' }, u); return Number((await db.eins(`DELETE FROM kosten WHERE zweck = 'preis' RETURNING eur`)).eur); };
  assert.equal(m.name, 'claude-haiku-5-5');
  assert.equal(await eur({ input_tokens: 20_000, cache_read_input_tokens: 80_000, output_tokens: 10_000 }), 0.0078);
  assert.equal(await eur({ input_tokens: 20_001, cache_read_input_tokens: 80_000, output_tokens: 10_000 }), 0.039001);
});
await pruefe('Das Modell geht über Azure ohne Schlüssel und auch mit eigenem. Der bleibt im Server, und ohne Zugang sagt Ownrun es klar', async () => {
  const gesehen = [], falsch = http.createServer((a, w) => { gesehen.push(a.headers); w.writeHead(200, { 'content-type': 'application/json' }); w.end('{"usage":{"input_tokens":1,"output_tokens":1}}'); });
  await new Promise(f => falsch.listen(0, '127.0.0.1', f));
  const raus = {  kopf: null, text: '', on() {}, writeHead(s, k) { this.kopf = k; }, write(t) { this.text += t; }, end() {} };
  const frage = m => m.vermittle({ method: 'POST', headers: { authorization: 'Bearer lauf', 'x-api-key': 'lauf', 'anthropic-version': '2023-06-01' } }, raus, '/v1/messages/count_tokens', '{"messages":[]}', { app: 'a', aenderung: 'w1' });
  await frage(modell(db, { OWNRUN_MODELL_SCHLUESSEL: 'geheim', OWNRUN_MODELL_ADRESSE: 'http://127.0.0.1:' + falsch.address().port }));
  assert.equal(gesehen[0]['x-api-key'], 'geheim'); assert.equal(gesehen[0].authorization, undefined); assert.ok(!(raus.text + JSON.stringify(raus.kopf)).includes('geheim'));
  await frage(modell(db, { OWNRUN_ENTWICKLUNG: '1', OWNRUN_TEST_AUSWEIS: 'azure', OWNRUN_MODELL_ADRESSE: 'http://127.0.0.1:' + falsch.address().port }));
  assert.equal(gesehen[1].authorization, 'Bearer azure'); assert.equal(gesehen[1]['x-api-key'], undefined, 'Über Azure geht es ohne Schlüssel');
  await halt(frage(modell(db, {})), 503); falsch.close();
});
await db.schliesse();
console.log(`Regeln bestanden: ${geprueft} von ${geprueft}.`); process.exit();
