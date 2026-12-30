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
const DATEI = /^(\d{8})\.jsonl$/, BAU = /^\s*(CREATE|ALTER|DROP|GRANT|REVOKE)\b/i;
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

/** Alles, was gilt, in der richtigen Reihenfolge. Der neueste Kopf sagt, welche Dateien dazugehören und bis zu welcher Zeile. */
async function sammle(ordner, eigene) {
  for (const n of (await nummern(ordner)).filter(n => n < eigene).reverse()) {
    const z = await lies(ordner, n), kopf = z.find(o => o.kopf)?.kopf;
    if (!kopf) continue; // Dieses Exemplar ist nie fertig gestartet und hat nichts bestätigt.
    const davor = kopf.abbild ? {} : kopf.gelesen, nr = Object.keys(davor).map(Number).sort((a, b) => a - b);
    const teile = await Promise.all(nr.map(async m => (await lies(ordner, m)).slice(0, davor[m])));
    return { eintraege: [...teile, z].flat().filter(o => !o.kopf && !o.zu), gelesen: { ...davor, [n]: z.length } };
  }
  return { eintraege: [], gelesen: {} };
}
/** Wurde das vorige Exemplar sauber beendet, schreibt es sicher nicht mehr. Dann muss niemand warten. */
const sauberBeendet = async (ordner, nr) => !!(await lies(ordner, nr).catch(() => [])).at(-1)?.zu;

const MERKER = [
  'CREATE SCHEMA IF NOT EXISTS merker',
  'CREATE UNLOGGED TABLE IF NOT EXISTS merker.zeile (nr bigint GENERATED ALWAYS AS IDENTITY, tabelle text, schluessel text, inhalt text)',
  `CREATE OR REPLACE FUNCTION merker.merke() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$
   DECLARE r jsonb := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END; k text := ''; s text;
   BEGIN
     FOREACH s IN ARRAY TG_ARGV LOOP k := k || (r->>s) || chr(31); END LOOP;
     INSERT INTO merker.zeile (tabelle, schluessel, inhalt) VALUES (format('%I.%I', TG_TABLE_SCHEMA, TG_TABLE_NAME), k, CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE row_to_json(NEW)::text END);
     RETURN NULL;
   END $$`,
  `CREATE OR REPLACE FUNCTION merker.haenge_an() RETURNS void LANGUAGE plpgsql AS $$
   DECLARE t record;
   BEGIN
     FOR t IN SELECT c.oid, format('%I.%I', n.nspname, c.relname) AS name, (SELECT string_agg(quote_literal(a.attname), ', ' ORDER BY array_position(i.indkey::int[], a.attnum::int)) FROM pg_index i JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = ANY (i.indkey) WHERE i.indrelid = c.oid AND i.indisprimary) AS pk
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE c.relkind = 'r' AND n.nspname NOT IN ('merker', 'pg_catalog', 'information_schema') AND NOT EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = c.oid AND g.tgname = 'zz_merker')
     LOOP
       IF t.pk IS NULL THEN RAISE EXCEPTION 'Tabelle % braucht einen Primärschlüssel', t.name; END IF;
       EXECUTE format('CREATE TRIGGER zz_merker AFTER INSERT OR UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION merker.merke(%s)', t.name, t.pk);
     END LOOP;
   END $$`
];

/** @returns {{ zusammen, schliesse }} dieselbe Schnittstelle wie eine Verbindung zu einem Datenbank-Server */
export async function ablage({ ordner, PGlite, ruhe = 2500, neuesAbbild = 20_000, hoechstensDateien = 50 }) {
  await mkdir(ordner, { recursive: true });
  // Zuerst anmelden, dann warten, dann lesen: So ist alles sichtbar, was ein altes Exemplar noch bestätigt hat.
  let nr, datei;
  for (nr = ((await nummern(ordner)).at(-1) ?? 0) + 1; ; nr++) try { datei = await open(pfad(ordner, nr), NEU); break; } catch (e) { if (e.code !== 'EEXIST') throw e; }
  try { return await uebernimm({ ordner, PGlite, ruhe, neuesAbbild, hoechstensDateien, nr, datei }); } catch (e) { await datei.close().catch(() => {}); throw e; }
}

async function uebernimm({ ordner, PGlite, ruhe, neuesAbbild, hoechstensDateien, nr, datei }) {
  const seit = Date.now(), [db, sauber] = await Promise.all([PGlite.create(), nr === 1 || sauberBeendet(ordner, nr - 1)]);
  if (!sauber) await new Promise(f => setTimeout(f, Math.max(0, ruhe - (Date.now() - seit))));
  const { eintraege, gelesen } = await sammle(ordner, nr);

  const bekannt = new Set(), stand = new Map();
  for (const e of eintraege) { for (const s of e.bau || []) bekannt.add(s); for (const [t, k, inhalt] of e.zeilen || []) { const m = stand.get(t) ?? stand.set(t, new Map()).get(t); if (inhalt === null) m.delete(k); else m.set(k, inhalt); } }
  await db.transaction(async t => {
    for (const s of MERKER) await t.query(s);
    // Jeder Bau-Schritt läuft wieder in dem Bereich, in dem er zuerst lief.
    for (const b of bekannt) { const [bereich, sql] = JSON.parse(b); await t.query('SET LOCAL search_path TO ' + bereich); await t.query(sql); }
    await t.query('SET LOCAL search_path TO DEFAULT');
    await t.query('SET LOCAL session_replication_role = replica');
    for (const [tabelle, m] of stand) {
      const alle = [...m.values()];
      for (let i = 0; i < alle.length; i += 500) await t.query(`INSERT INTO ${tabelle} OVERRIDING SYSTEM VALUE SELECT r.* FROM unnest($1::text[]) AS x(j), json_populate_record(NULL::${tabelle}, x.j::json) AS r`, [alle.slice(i, i + 500)]);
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
      await datei.appendFile(eintraege.map(zeile).join(''));
      if (await abgeloest()) throw new Abgeloest();
    } catch (e) {
      kaputt = e;
      // Ab hier nimmt dieses Exemplar nichts mehr an. Normalerweise beendet Azure es gleich. Bleibt es doch übrig, startet es nach zehn Minuten neu und übernimmt wieder.
      if (!(e instanceof Abgeloest)) console.error('Das Journal lässt sich nicht schreiben:', e);
      setTimeout(() => process.exit(1), e instanceof Abgeloest ? 600_000 : 1000).unref();
      throw e;
    }
  }
  const abbild = eintraege.length > neuesAbbild || Object.keys(gelesen).length > hoechstensDateien;
  if (abbild) {
    await schreibe({ bau: [...bekannt] });
    for (const [tabelle, m] of stand) { const alle = [...m]; for (let i = 0; i < alle.length; i += 500) await schreibe({ zeilen: alle.slice(i, i + 500).map(([k, inhalt]) => [tabelle, k, inhalt]) }); }
  }
  await schreibe({ kopf: { gelesen, abbild, seit: new Date().toISOString() } });

  return {
    zusammen: fn => db.transaction(async t => {
      if (kaputt) await t.query('SET TRANSACTION READ ONLY');
      const bau = [];
      const wert = await fn(async (sql, werte = []) => {
        const { rows } = await t.query(sql, werte);
        if (BAU.test(sql)) { const b = JSON.stringify([(await t.query('SHOW search_path')).rows[0].search_path, sql]); if (!bekannt.has(b) && !bau.includes(b)) bau.push(b); }
        if (/^\s*CREATE\s+TABLE/i.test(sql)) await t.query('SELECT merker.haenge_an()');
        return rows;
      });
      if (kaputt) return wert;
      await t.query('RESET ROLE');
      const { rows } = await t.query('DELETE FROM merker.zeile RETURNING nr, tabelle, schluessel, inhalt');
      if (bau.length || rows.length) {
        await schreibe({ zeit: new Date().toISOString(), ...(bau.length && { bau }), ...(rows.length && { zeilen: rows.sort((a, b) => Number(a.nr) - Number(b.nr)).map(z => [z.tabelle, z.schluessel, z.inhalt]) }) });
        for (const s of bau) bekannt.add(s);
      }
      return wert;
    }).catch(e => { throw kaputt instanceof Abgeloest && /read-only transaction/.test(e.message) ? new Abgeloest() : e; }),
    async schliesse() {
      await db.transaction(async () => { if (!kaputt) { await schreibe({ zu: true }); kaputt = new Error('Die Ablage ist geschlossen.'); } }).catch(() => {});
      await db.close().catch(() => {}); await datei.close().catch(() => {});
    }
  };
}
