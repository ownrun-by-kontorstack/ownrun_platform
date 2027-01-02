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
    a = await oeffneAblage(o, { hoechstensDateien: 0 }); const v2 = await alles(a); await a.zusammen(q => q(`UPDATE app.t SET text = 'nach Abbild' WHERE id = 1`)); await a.schliesse();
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
  pruefe('Was abgelehnt wurde, taucht auch später nicht auf', async o => {
    const alt = await oeffneAblage(o); await alt.zusammen(async q => { for (const s of TABELLE) await q(s); });
    const neu = oeffneAblage(o, { ruhe: 600 }); while (!(await readdir(o)).includes('00000002.jsonl')) await new Promise(f => setTimeout(f, 5)); // Erst wenn das neue angemeldet ist, darf vom alten nichts mehr stehen bleiben.
    await assert.rejects(alt.zusammen(q => q(`INSERT INTO app.t (text) VALUES ('Rechnung')`)), e => e.status === 503);
    const n = await neu; await n.zusammen(q => q(`INSERT INTO app.t (text) VALUES ('Rechnung')`)); assert.equal((await alles(n)).length, 1); await alt.schliesse(); await n.schliesse();
  }),
  pruefe('Fehlt am Ende einer alten Datei etwas, fällt das auf', async o => {
    let a = await oeffneAblage(o); await a.zusammen(async q => { for (const s of TABELLE) await q(s); }); for (const x of ['a', 'b']) await a.zusammen(q => q('INSERT INTO app.t (text) VALUES ($1)', [x])); await a.schliesse(); a = await oeffneAblage(o); await a.schliesse();
    const erste = join(o, '00000001.jsonl'); await writeFile(erste, (await readFile(erste, 'utf8')).trimEnd().split('\n').slice(0, -2).join('\n') + '\n'); await assert.rejects(oeffneAblage(o), /unvollständig/);
  }),
  pruefe('Ein Umbau übersteht jeden weiteren Start', async o => {
    const tu = (a, ...sql) => a.zusammen(async q => { let w; for (const s of sql) w = await q(s); return w; }), ausloeser = wort => [`CREATE OR REPLACE FUNCTION app.f() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.text := NEW.text || '${wort}'; RETURN NEW; END $$`, 'DROP TRIGGER IF EXISTS f ON app.t', `CREATE TRIGGER f BEFORE INSERT ON app.t FOR EACH ROW ${wort === '2' ? "WHEN (NEW.text <> 'x') " : ''}EXECUTE FUNCTION app.f()`];
    let a = await oeffneAblage(o); await tu(a, ...TABELLE, ...ausloeser('1')); await tu(a, `INSERT INTO app.t (text) VALUES ('a')`); await a.schliesse();
    a = await oeffneAblage(o); await tu(a, ...TABELLE, ...ausloeser('2')); await tu(a, `ALTER TABLE app.t ADD COLUMN neu int NOT NULL DEFAULT 7`); await tu(a, `INSERT INTO app.t (text) VALUES ('b')`); await tu(a, 'CREATE TABLE app.p (k text PRIMARY KEY, w int UNIQUE)'); await tu(a, `INSERT INTO app.p VALUES ('alt', 1)`); await tu(a, `UPDATE app.p SET k = 'neu'`); await a.schliesse();
    for (let i = 0; i < 3; i++) { a = await oeffneAblage(o, i === 1 ? { hoechstensDateien: 0 } : {}); assert.deepEqual((await tu(a, 'SELECT text, neu FROM app.t ORDER BY id')).map(z => [z.text, z.neu]), [['a1', 7], ['b2', 7]]); assert.deepEqual((await tu(a, 'SELECT k FROM app.p')).map(z => z.k), ['neu']); for (const s of ['TRUNCATE app.t', 'DROP TABLE app.t', 'ALTER TABLE app.t RENAME COLUMN neu TO n', 'CREATE TEMP TABLE z (id int)']) await assert.rejects(tu(a, s), /nicht sicher/); await a.schliesse(); }
  }),
  pruefe('Viele alte Fassungen bremsen den Start nicht', async o => {
    let a = await oeffneAblage(o, { neuesAbbild: 50_000 }); await a.zusammen(async q => { for (const s of TABELLE) await q(s); await q(`INSERT INTO app.t (text) VALUES ('x')`); });
    for (let i = 0; i < 40; i++) await a.zusammen(q => q('UPDATE app.t SET text = $1', [String(i).padStart(5000, '.')])); await a.schliesse(); a = await oeffneAblage(o, { neuesAbbild: 50_000 }); assert.match((await alles(a))[0].text, /39$/); await a.schliesse();
    assert.ok((await readFile(join(o, '00000002.jsonl'), 'utf8')).length < 20_000);
  }),
  pruefe('Nach sauberem Ende geht es ohne Warten weiter, auch nach vielen Starts', async o => {
    const ruhe = 180_000; // Nur wer wirklich wartet, braucht so lange. Ein langsamer Rechner allein nicht.
    for (let i = 0; i < 9; i++) { const seit = Date.now(), a = await oeffneAblage(o, { ruhe, hoechstensDateien: 3 }); await a.zusammen(async q => { for (const s of TABELLE) await q(s); await q(`INSERT INTO app.t (text) VALUES ($1)`, ['s' + i]); }); assert.equal((await alles(a)).length, i + 1); await a.schliesse(); assert.ok(Date.now() - seit < ruhe, 'Der Start hat gewartet'); }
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
    d = await oeffne(v2, env); const z = await d.mit(q => q.hole('deals', 1)); assert.equal(z.titel, 'B'); assert.equal(z.frei, true); for (const boese of ['DELETE FROM app.deals', 'CREATE TEMP TABLE x AS SELECT 1', 'GRANT DELETE ON app.deals TO app_nutzer', '/* x */ DROP TABLE app.deals', 'WITH x AS (DELETE FROM app.deals RETURNING *) SELECT * FROM x', 'SELECT 1) AS a; DELETE FROM app.deals; SELECT * FROM (SELECT 1']) await assert.rejects(d.mit(q => q.frage(boese)), undefined, boese);
    assert.equal((await d.mit(q => q.frage('SELECT titel FROM app.deals WHERE id = $1 ORDER BY id;', [1])))[0].titel, 'B'); await d.schliesse(); d = await oeffne(v2, env); assert.equal((await d.mit(q => q.liste('deals'))).length, 1); await d.schliesse();
  })
]);
await rm(ordner, { recursive: true, force: true }); console.log(`Ablage bestanden: ${n} von ${n}.`); process.exit();
