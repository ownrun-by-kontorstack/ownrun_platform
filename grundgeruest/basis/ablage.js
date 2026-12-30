// Hält die Datenbank der App dauerhaft in einem Ordner, ohne eigenen Datenbank-Server.
//
// Gerechnet wird mit PostgreSQL im Arbeitsspeicher. Jede Änderung steht zuerst sicher in einer Datei (dem Journal)
// und gilt erst dann als gespeichert. Beim Start wird das Journal wieder eingelesen.
// Das Journal wird nur ergänzt. Alles, was je drinstand, bleibt darin nachvollziehbar.
//
// Jeder Start beginnt eine eigene Datei: 00000001.jsonl, 00000002.jsonl, … Die höchste Nummer hat das Sagen.
// Läuft beim Wechsel der Version kurz noch das alte Exemplar, merkt es das und nimmt nichts mehr an.
import { createHash } from 'node:crypto';
import { constants as c } from 'node:fs';
import { mkdir, open, readFile, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

// Nur anlegen, nie überschreiben, nur anhängen. O_SYNC: Schreiben ist erst fertig, wenn es sicher liegt.
const NEU = c.O_WRONLY | c.O_CREAT | c.O_EXCL | c.O_APPEND | c.O_SYNC;
const DATEI = /^(\d{8})\.jsonl$/, BAU = /^(CREATE|ALTER|DROP|GRANT|REVOKE)\b/i;
// Was sich aus dem Journal nicht sicher wiederherstellen lässt, wird gar nicht erst ausgeführt.
const UNSICHER = /^(TRUNCATE|DROP\s+TABLE|CREATE\s+(TEMP|TEMPORARY|UNLOGGED)\b)|\bRENAME\s+(COLUMN|TO)\b|\bDROP\s+COLUMN\b|\bALTER\s+COLUMN\b[\s\S]*\bTYPE\b|\bGENERATED\s+ALWAYS\s+AS\s*\(/i;
const kern = sql => sql.replace(/^(\s|--[^\n]*\n|\/\*[\s\S]*?\*\/)+/, '');
const summe = t => createHash('sha256').update(t).digest('hex').slice(0, 16);
const zeile = o => { const t = JSON.stringify(o); return summe(t) + ' ' + t + '\n'; };

export class Abgeloest extends Error { constructor() { super('Hier wird gerade etwas aktualisiert. Versuch es in einer Minute noch einmal.'); this.status = 503; } }

const nummern = async ordner => (await readdir(ordner)).map(n => DATEI.exec(n)?.[1]).filter(Boolean).map(Number).sort((a, b) => a - b);
const pfad = (ordner, n) => join(ordner, String(n).padStart(8, '0') + '.jsonl');

/** Liest eine Datei. Eine halbe letzte Zeile stammt von einem Absturz und wurde nie bestätigt. Alles andere Kaputte ist ein Fehler. */
async function lies(ordner, n) {
  const teile = (await readFile(pfad(ordner, n), 'utf8')).split('\n'), da = [];
  for (const [i, t] of teile.entries()) {
    if (!t) continue;
    if (t.slice(0, 16) === summe(t.slice(17))) { da.push(JSON.parse(t.slice(17))); continue; }
    if (teile.slice(i + 1).some(Boolean)) throw new Error(`Journal ${n}, Zeile ${i + 1} ist beschädigt.`);
  }
  return da;
}

/** Gibt alles, was gilt, der Reihe nach an „nimm“. Der neueste Kopf sagt, welche Dateien dazugehören und bis zu welcher Zeile. */
async function sammle(ordner, eigene, nimm) {
  for (const n of (await nummern(ordner)).filter(n => n < eigene).reverse()) {
    const z = await lies(ordner, n), kopf = z.find(o => o.kopf)?.kopf;
    if (!kopf) continue; // Dieses Exemplar ist nie fertig gestartet und hat nichts bestätigt.
    const davor = kopf.abbild ? {} : kopf.gelesen;
    for (const m of Object.keys(davor).map(Number).sort((a, b) => a - b)) {
      const alte = await lies(ordner, m);
      if (alte.length < davor[m]) throw new Error(`Journal ${m} ist unvollständig: ${alte.length} statt ${davor[m]} Zeilen.`);
      alte.slice(0, davor[m]).forEach(nimm);
    }
    z.forEach(nimm);
    return { ...davor, [n]: z.length };
  }
  return {};
}
/** Wurde das vorige Exemplar sauber beendet, schreibt es sicher nicht mehr. Dann muss niemand warten. */
const sauberBeendet = async (ordner, nr) => !!(await lies(ordner, nr).catch(() => [])).at(-1)?.zu;

const MERKER = [
  'CREATE SCHEMA IF NOT EXISTS merker',
  'CREATE UNLOGGED TABLE IF NOT EXISTS merker.zeile (nr bigint GENERATED ALWAYS AS IDENTITY, tabelle text, schluessel text, inhalt text)',
  `CREATE OR REPLACE FUNCTION merker.merke() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$
   DECLARE r jsonb := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END; k text := ''; alt text := ''; s text;
   BEGIN
     FOREACH s IN ARRAY TG_ARGV LOOP k := k || (r->>s) || chr(31); IF TG_OP = 'UPDATE' THEN alt := alt || (to_jsonb(OLD)->>s) || chr(31); END IF; END LOOP;
     IF TG_OP = 'UPDATE' AND alt <> k THEN INSERT INTO merker.zeile (tabelle, schluessel, inhalt) VALUES (format('%I.%I', TG_TABLE_SCHEMA, TG_TABLE_NAME), alt, NULL); END IF;
     INSERT INTO merker.zeile (tabelle, schluessel, inhalt) VALUES (format('%I.%I', TG_TABLE_SCHEMA, TG_TABLE_NAME), k, CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE row_to_json(NEW)::text END);
     RETURN NULL;
   END $$`,
  `CREATE OR REPLACE FUNCTION merker.haenge_an() RETURNS void LANGUAGE plpgsql AS $$
   DECLARE t record;
   BEGIN
     FOR t IN SELECT c.oid, format('%I.%I', n.nspname, c.relname) AS name, (SELECT string_agg(quote_literal(a.attname), ', ' ORDER BY array_position(i.indkey::int[], a.attnum::int)) FROM pg_index i JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = ANY (i.indkey) WHERE i.indrelid = c.oid AND i.indisprimary) AS pk
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE c.relkind = 'r' AND n.nspname NOT IN ('merker', 'information_schema') AND n.nspname NOT LIKE 'pg\\_%' AND NOT EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = c.oid AND g.tgname = 'zz_merker')
     LOOP
       IF t.pk IS NULL THEN RAISE EXCEPTION 'Tabelle % braucht einen Primärschlüssel', t.name; END IF;
       EXECUTE format('CREATE TRIGGER zz_merker AFTER INSERT OR UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION merker.merke(%s)', t.name, t.pk);
     END LOOP;
   END $$`,
  // Ändert sich der Aufbau, kommen alle Zeilen neu ins Journal. So sind auch Werte dabei, die eine neue Spalte von selbst bekommen hat.
  `CREATE OR REPLACE FUNCTION merker.alles() RETURNS void LANGUAGE plpgsql AS $$
   DECLARE t record; k text;
   BEGIN
     FOR t IN SELECT c.oid, format('%I.%I', n.nspname, c.relname) AS name FROM pg_trigger g JOIN pg_class c ON c.oid = g.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE g.tgname = 'zz_merker' LOOP
       SELECT string_agg(format('(to_jsonb(t)->>%L) || chr(31)', a.attname), ' || ' ORDER BY array_position(i.indkey::int[], a.attnum::int)) INTO k
         FROM pg_index i JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY (i.indkey) WHERE i.indrelid = t.oid AND i.indisprimary;
       EXECUTE format('INSERT INTO merker.zeile (tabelle, schluessel, inhalt) SELECT %L, %s, row_to_json(t)::text FROM %s t', t.name, k, t.name);
     END LOOP;
   END $$`
];

/** @returns {{ zusammen, schliesse }} dieselbe Schnittstelle wie eine Verbindung zu einem Datenbank-Server */
export async function ablage({ ordner, PGlite, ruhe = 2500, neuesAbbild = 4_000_000, hoechstensDateien = 50 }) {
  await mkdir(ordner, { recursive: true });
  // Zuerst anmelden, dann warten, dann lesen: So ist alles sichtbar, was ein altes Exemplar noch bestätigt hat.
  let nr, datei;
  for (nr = ((await nummern(ordner)).at(-1) ?? 0) + 1; ; nr++) try { datei = await open(pfad(ordner, nr), NEU); break; } catch (e) { if (e.code !== 'EEXIST') throw e; }
  try { return await uebernimm({ ordner, PGlite, ruhe, neuesAbbild, hoechstensDateien, nr, datei }); } catch (e) { await datei.close().catch(() => {}); throw e; }
}

async function uebernimm({ ordner, PGlite, ruhe, neuesAbbild, hoechstensDateien, nr, datei }) {
  const seit = Date.now(), [db, sauber] = await Promise.all([PGlite.create(), nr === 1 || sauberBeendet(ordner, nr - 1)]);
  if (!sauber) await new Promise(f => setTimeout(f, Math.max(0, ruhe - (Date.now() - seit))));
  const reihe = [], stand = new Map(); let gross = 0; // „reihe“ sind alle Bau-Schritte in der Reihenfolge, in der sie liefen
  const gelesen = await sammle(ordner, nr, e => {
    reihe.push(...e.bau || []);
    for (const [t, k, inhalt] of e.zeilen || []) { const m = stand.get(t) ?? stand.set(t, new Map()).get(t); gross += k.length + (inhalt?.length ?? 0); if (inhalt === null) m.delete(k); else m.set(k, inhalt); }
  });
  let lebt = 0; for (const m of stand.values()) for (const [k, w] of m) lebt += k.length + w.length;
  // Steht mehr Altes als Gültiges im Journal, beginnt diese Datei mit einem frischen Abbild. Die alten Dateien bleiben liegen.
  const abbild = gross > Math.max(neuesAbbild, 2 * lebt) || Object.keys(gelesen).length > hoechstensDateien, bekannt = new Set(reihe);
  await db.transaction(async t => {
    for (const s of MERKER) await t.query(s);
    // Jeder Bau-Schritt läuft wieder in dem Bereich, in dem er zuerst lief.
    for (const b of reihe) { const [bereich, sql] = JSON.parse(b); await t.query('SET LOCAL search_path TO ' + bereich); await t.query(sql); }
    await t.query('SET LOCAL search_path TO DEFAULT');
    await t.query('SET LOCAL session_replication_role = replica');
    for (const [tabelle, m] of stand) {
      const alle = [...m.values()];
      for (let i = 0; i < alle.length; i += 500) await t.query(`INSERT INTO ${tabelle} OVERRIDING SYSTEM VALUE SELECT r.* FROM unnest($1::text[]) AS x(j), json_populate_record(NULL::${tabelle}, x.j::json) AS r`, [alle.slice(i, i + 500)]);
      if (!abbild) stand.delete(tabelle);
    }
    for (const z of (await t.query(`SELECT format('%I.%I', n.nspname, c.relname) AS t, a.attname AS s FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE a.attidentity <> '' AND c.relkind = 'r' AND n.nspname <> 'merker'`)).rows)
      await t.query(`SELECT setval(pg_get_serial_sequence('${z.t}', '${z.s}'), greatest(coalesce(max("${z.s}"), 0), 1), max("${z.s}") IS NOT NULL) FROM ${z.t}`);
    await t.query('SELECT merker.haenge_an()');
  });

  let kaputt = null;
  // Die nächste Nummer gibt es genau dann, wenn jemand übernommen hat. Sieht dieses Exemplar das bis zu zwei Sekunden zu spät, ist es unschädlich: So lange wartet der Nachfolger mit dem Lesen.
  const abgeloest = () => stat(pfad(ordner, nr + 1)).then(() => true, e => { if (e.code === 'ENOENT') return false; throw e; });
  async function schreibe(...eintraege) {
    if (kaputt) throw kaputt;
    try {
      if (await abgeloest()) throw new Abgeloest(); // Zuerst nachsehen: Was abgelehnt wird, soll möglichst auch nirgends stehen.
      await datei.appendFile(eintraege.map(zeile).join(''));
      if (await abgeloest()) throw new Abgeloest(); // Der Nachfolger hat diese Zeile vielleicht nicht mehr gelesen. Also gilt sie nicht.
    } catch (e) {
      kaputt = e;
      // Ab hier nimmt dieses Exemplar nichts mehr an. Normalerweise beendet Azure es gleich. Bleibt es doch übrig, startet es nach zehn Minuten neu und übernimmt wieder.
      if (!(e instanceof Abgeloest)) console.error('Das Journal lässt sich nicht schreiben:', e);
      setTimeout(() => process.exit(1), e instanceof Abgeloest ? 600_000 : 1000).unref();
      throw e;
    }
  }
  if (abbild) {
    await schreibe({ bau: reihe });
    for (const [tabelle, m] of stand) { const alle = [...m]; for (let i = 0; i < alle.length; i += 500) await schreibe({ zeilen: alle.slice(i, i + 500).map(([k, inhalt]) => [tabelle, k, inhalt]) }); }
  }
  await schreibe({ kopf: { gelesen, abbild, seit: new Date().toISOString() } });

  return {
    zusammen: fn => db.transaction(async t => {
      if (kaputt) await t.query('SET TRANSACTION READ ONLY');
      const bau = [];
      let umbau = false;
      const wert = await fn(async (sql, werte = []) => {
        const k = kern(sql), baut = BAU.test(k);
        if (UNSICHER.test(k)) throw new Error('Das kann die Ablage nicht sicher aufbewahren: ' + k.slice(0, 80));
        if (baut && (await t.query('SELECT current_user <> session_user AS fremd')).rows[0].fremd) throw new Error('Der Aufbau der Datenbank steht fest.');
        const { rows } = await t.query(sql, werte);
        if (baut) { bau.push(JSON.stringify([(await t.query('SHOW search_path')).rows[0].search_path, sql])); umbau ||= /^ALTER\s+TABLE/i.test(k); }
        if (/^CREATE\s+TABLE/i.test(k)) await t.query('SELECT merker.haenge_an()');
        return rows;
      });
      if (kaputt) return wert;
      await t.query('RESET ROLE'); await t.query('SET CONSTRAINTS ALL IMMEDIATE');
      // Ist ein Schritt neu, zählt die ganze Folge: Ein neuer Auslöser braucht auch das Entfernen des alten davor.
      if (!bau.some(b => !bekannt.has(b))) bau.length = 0;
      if (bau.length && umbau) await t.query('SELECT merker.alles()');
      const { rows } = await t.query('DELETE FROM merker.zeile RETURNING nr, tabelle, schluessel, inhalt');
      if (bau.length || rows.length) {
        await schreibe({ zeit: new Date().toISOString(), ...(bau.length && { bau }), ...(rows.length && { zeilen: rows.sort((a, b) => Number(a.nr) - Number(b.nr)).map(z => [z.tabelle, z.schluessel, z.inhalt]) }) });
        for (const b of bau) { bekannt.add(b); reihe.push(b); }
      }
      return wert;
    }).catch(e => { throw kaputt instanceof Abgeloest && /read-only transaction/.test(e.message) ? new Abgeloest() : e; }),
    async schliesse() {
      await db.transaction(async () => { if (!kaputt) { await schreibe({ zu: true }); kaputt = new Error('Die Ablage ist geschlossen.'); } }).catch(() => {});
      await db.close().catch(() => {}); await datei.close().catch(() => {});
    }
  };
}
