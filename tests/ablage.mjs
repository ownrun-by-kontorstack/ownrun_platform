// Gehen Daten verloren? Absturz mitten im Schreiben, zwei Exemplare zugleich, alte Version auf neuen Daten.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { appendFile, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { ablage } from '../grundgeruest/basis/ablage.js';
import { oeffne } from '../grundgeruest/basis/daten.js';
import { speicher } from '../plattform/speicher.js';

const oeffneAblage = (ordner, mehr) => ablage({ ordner, PGlite, ruhe: 100, ...mehr });
const TABELLE = ['CREATE SCHEMA IF NOT EXISTS app', 'CREATE TABLE IF NOT EXISTS app.t (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, text text, geld numeric, wann timestamptz DEFAULT now(), roh bytea, j json)'];

if (process.argv[2] === 'schreiber') { // Kind, das bestätigt, was gespeichert ist, bis es abgeschossen wird.
  const a = await oeffneAblage(process.argv[3]); await a.zusammen(async q => { for (const s of TABELLE) await q(s); });
  for (let i = 0; ; i++) { const [z] = await a.zusammen(q => q('INSERT INTO app.t (text) VALUES ($1) RETURNING id', ['n' + i])); await new Promise(f => process.stdout.write(z.id + '\n', f)); }
}

const ordner = await mkdtemp(join(tmpdir(), 'ablage-')); let n = 0;
const pruefe = async (name, f) => { const o = join(ordner, String(++n)); await f(o); console.log('ok  ' + name); };
const alles = a => a.zusammen(q => q("SELECT id, text, geld::text, wann::text, encode(roh, 'hex') AS roh, j::text FROM app.t ORDER BY id"));

await Promise.all([
  pruefe('Alles kommt nach einem Neustart genau so zurück, mit weiterlaufenden Nummern', async o => {
    let a = await oeffneAblage(o); await a.zusammen(async q => { for (const s of TABELLE) await q(s); });
    await a.zusammen(q => q(`INSERT INTO app.t (text, geld, roh, j) VALUES ('Ä "ö" \\ 😀', 12345678901234567890.123456789, '\\x00ff10', '{"b":1, "a":2}'), ('zwei', NULL, NULL, NULL), ('weg', 1, NULL, NULL)`));
    await a.zusammen(q => q(`UPDATE app.t SET geld = 0.1 WHERE id = 2`)); await a.zusammen(q => q('DELETE FROM app.t WHERE id = 3'));
    await assert.rejects(a.zusammen(async q => { await q(`INSERT INTO app.t (text) VALUES ('nie')`); throw new Error('Abbruch'); }));
    const vorher = await alles(a); await a.schliesse(); a = await oeffneAblage(o); assert.deepEqual(await alles(a), vorher); assert.equal(vorher.length, 2);
    const [z] = await a.zusammen(q => q(`INSERT INTO app.t (text) VALUES ('neu') RETURNING id`)); assert.ok(Number(z.id) > 2); await a.schliesse();
    a = await oeffneAblage(o, { neuesAbbild: 1 }); const v2 = await alles(a); await a.zusammen(q => q(`UPDATE app.t SET text = 'nach Abbild' WHERE id = 1`)); await a.schliesse();
    a = await oeffneAblage(o); assert.equal((await alles(a))[0].text, 'nach Abbild'); assert.equal(v2.length, (await alles(a)).length); await a.schliesse();
  }),
  pruefe('Nach hartem Abschuss fehlt nichts, was bestätigt war', async o => {
    const bestaetigt = [];
    for (let i = 0; i < 4; i++) {
      const kind = spawn(process.execPath, [fileURLToPath(import.meta.url), 'schreiber', o], { stdio: ['ignore', 'pipe', 'inherit'] }); let t = '';
      kind.stdout.on('data', d => { t += d; }); const weg = new Promise(f => kind.once('close', f));
      while (t.split('\n').length < 40 + i * 17) await new Promise(f => setTimeout(f, 5)); kind.kill('SIGKILL'); await weg; bestaetigt.push(...t.split('\n').slice(0, -1).map(Number));
    }
    const a = await oeffneAblage(o), da = (await alles(a)).map(z => Number(z.id)); await a.schliesse();
    assert.equal(new Set(da).size, da.length); assert.equal(new Set(bestaetigt).size, bestaetigt.length, 'Eine Nummer wurde zweimal vergeben'); for (const id of bestaetigt) assert.ok(da.includes(id), id + ' fehlt'); assert.ok(da.length - bestaetigt.length <= 8);
  }),
  pruefe('Lösen sich Exemplare mitten im Schreiben ab, geht nichts Bestätigtes verloren', async o => {
    const bestaetigt = [], kinder = [];
    for (let i = 0; i < 5; i++) {
      const kind = spawn(process.execPath, [fileURLToPath(import.meta.url), 'schreiber', o], { stdio: ['ignore', 'pipe', 'ignore'] }); let t = '';
      kind.stdout.on('data', d => { t += d; }); kinder.push({ kind, text: () => t, weg: new Promise(f => kind.once('close', f)) });
      while (t.split('\n').length < 30 && kind.exitCode === null) await new Promise(f => setTimeout(f, 5)); // Das nächste startet, während dieses noch schreibt.
    }
    for (const k of kinder) { k.kind.kill('SIGKILL'); await k.weg; const da = k.text().split('\n').slice(0, -1).map(Number); assert.ok(da.length >= 29); bestaetigt.push(...da); }
    const a = await oeffneAblage(o), da = (await alles(a)).map(z => Number(z.id)); await a.schliesse();
    assert.equal(new Set(bestaetigt).size, bestaetigt.length, 'Eine Nummer wurde zweimal vergeben'); for (const id of bestaetigt) assert.ok(da.includes(id), id + ' fehlt'); assert.ok(da.length - bestaetigt.length <= 5);
  }),
  pruefe('Läuft das alte Exemplar noch, nimmt nur das neue etwas an', async o => {
    const alt = await oeffneAblage(o); await alt.zusammen(async q => { for (const s of TABELLE) await q(s); }); await alt.zusammen(q => q(`INSERT INTO app.t (text) VALUES ('alt')`));
    const neu = await oeffneAblage(o);
    await assert.rejects(alt.zusammen(q => q(`INSERT INTO app.t (text) VALUES ('zu spät')`)), e => e.status === 503); await assert.rejects(alt.zusammen(q => q(`INSERT INTO app.t (text) VALUES ('noch später')`)), e => e.status === 503);
    assert.equal((await alles(alt)).length, 1, 'Lesen muss weiter gehen'); await neu.zusammen(q => q(`INSERT INTO app.t (text) VALUES ('neu')`)); await alt.schliesse(); await neu.schliesse();
    const a = await oeffneAblage(o); assert.deepEqual((await alles(a)).map(z => z.text), ['alt', 'neu']); await a.schliesse();
  }),
  pruefe('Eine halbe letzte Zeile zählt nicht, eine kaputte in der Mitte fällt auf', async o => {
    let a = await oeffneAblage(o); await a.zusammen(async q => { for (const s of TABELLE) await q(s); }); await a.zusammen(q => q(`INSERT INTO app.t (text) VALUES ('da')`)); await a.schliesse();
    const erste = join(o, '00000001.jsonl'); await appendFile(erste, '0123456789abcdef {"zeilen":[["app.t"'); a = await oeffneAblage(o); assert.equal((await alles(a)).length, 1); await a.schliesse();
    await writeFile(erste, (await readFile(erste, 'utf8')).replace('da', 'xx')); await assert.rejects(oeffneAblage(o), /beschädigt/);
  }),
  pruefe('Nach sauberem Ende geht es ohne Warten weiter, auch nach vielen Starts', async o => {
    for (let i = 0; i < 9; i++) { const seit = Date.now(), a = await oeffneAblage(o, { ruhe: 60_000, hoechstensDateien: 3 }); await a.zusammen(async q => { for (const s of TABELLE) await q(s); await q(`INSERT INTO app.t (text) VALUES ($1)`, ['s' + i]); }); assert.equal((await alles(a)).length, i + 1); await a.schliesse(); assert.ok(Date.now() - seit < 30_000); }
    const koepfe = []; for (const n of await readdir(o)) koepfe.push(JSON.parse((await readFile(join(o, n), 'utf8')).split('\n').find(z => z.includes('"kopf"')).slice(17)).kopf); assert.ok(koepfe.some(k => k.abbild), 'Es entsteht nie ein Abbild'); assert.ok(koepfe.every(k => Object.keys(k.gelesen).length <= 4));
  }),
  pruefe('Ownruns eigene Daten und Sperren überstehen einen Neustart', async o => {
    const env = { OWNRUN_DATEN: o }; let db = await speicher(env);
    await db.frage(`INSERT INTO app (id, besitzer, mandant, mail, name, grenze) VALUES ('a', 'l', 'm', 'l@example.org', 'CRM', '{"ki_eur":15}')`);
    await db.frage(`INSERT INTO aenderung (id, app, nr, wunsch, vorschlag) VALUES ('x', 'a', 1, 'Wunsch', '{"z":1,"a":2}')`);
    await db.frage(`INSERT INTO version (app, hash, aenderung, paket, vertrag) VALUES ('a', 'h', 'x', $1, '{"z":1,"a":2}')`, [Buffer.from([0, 255, 31, 139, 8])]);
    await db.frage(`INSERT INTO ereignis (app, akteur, wer, was) VALUES ('a', 'mensch', 'l', 'gewuenscht')`);
    const lies = async () => JSON.stringify([await db.frage('SELECT * FROM app'), await db.frage('SELECT *, vorschlag::text AS roh FROM aenderung'), (await db.frage('SELECT * FROM version')).map(v => ({ ...v, paket: Buffer.from(v.paket).toString('hex') })), await db.frage('SELECT * FROM ereignis')]);
    const vorher = await lies();
    for (let i = 0; i < 2; i++) { await db.schliesse(); db = await speicher(env); assert.equal(await lies(), vorher); }
    await assert.rejects(db.frage(`UPDATE aenderung SET status = 'online' WHERE id = 'x'`), /übersprungen/); await assert.rejects(db.frage('DELETE FROM ereignis'), /nicht ändern/); await assert.rejects(db.frage(`UPDATE version SET paket = '\\x00'`), /eingefroren/);
    await db.schliesse();
  }),
  pruefe('Eine alte Version arbeitet mit neuen Daten, ohne neue Felder zu verlieren', async o => {
    const env = { OWNRUN_DATEN: o };
    const v1 = { sammlungen: { deals: { felder: { titel: { typ: 'text' } } } } }, v2 = { sammlungen: { deals: { felder: { titel: { typ: 'text' }, frei: { typ: 'ja_nein' } } } } };
    let d = await oeffne(v1, env); await d.mit(q => q.anlegen('deals', { titel: 'A' })); await d.schliesse();
    d = await oeffne(v2, env); await d.mit(q => q.aendern('deals', 1, { frei: true })); await d.schliesse();
    d = await oeffne(v1, env); await d.mit(q => q.aendern('deals', 1, { titel: 'B' })); assert.equal('frei' in await d.mit(q => q.hole('deals', 1)), false); await d.loesche('deals', 1); await d.holeZurueck('deals', 1); await d.schliesse();
    d = await oeffne(v2, env); const z = await d.mit(q => q.hole('deals', 1)); assert.equal(z.titel, 'B'); assert.equal(z.frei, true); await assert.rejects(d.mit(q => q.frage('DELETE FROM app.deals')), /permission denied/); await d.schliesse();
  })
]);
await rm(ordner, { recursive: true, force: true }); console.log(`Ablage bestanden: ${n} von ${n}.`); process.exit();
