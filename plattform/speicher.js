// Was Ownrun sich merkt. Eine Datenbank, dieselbe Technik wie in den Apps der Kunden.
import { verbinde } from '../grundgeruest/basis/daten.js';

const AUFBAU = [
  `CREATE TABLE IF NOT EXISTS app (
    id text PRIMARY KEY, besitzer text NOT NULL, mandant text NOT NULL, mail text NOT NULL, name text NOT NULL,
    stand jsonb, azure jsonb, zugang jsonb NOT NULL DEFAULT '{"wer":"ich","mails":[]}', grenze jsonb NOT NULL,
    datenstand jsonb NOT NULL DEFAULT '{}', paket_hash text, lieferung jsonb, erstellt timestamptz NOT NULL DEFAULT now())`,
  // vorschlag und vertrag sind json statt jsonb: Nur so bleibt die Reihenfolge der Felder erhalten.
  `CREATE TABLE IF NOT EXISTS aenderung (
    id text PRIMARY KEY, app text NOT NULL REFERENCES app(id), nr int NOT NULL, wunsch text NOT NULL, basis text,
    status text NOT NULL DEFAULT 'gewuenscht', vorschlag json, version text, bericht jsonb, versuche int NOT NULL DEFAULT 0,
    laeuft text, fehler text, enthalten_in text, erstellt timestamptz NOT NULL DEFAULT now(), geaendert timestamptz NOT NULL DEFAULT now(),
    UNIQUE (app, nr))`,
  `CREATE TABLE IF NOT EXISTS version (
    app text NOT NULL REFERENCES app(id), hash text NOT NULL, aenderung text NOT NULL, paket bytea NOT NULL, vertrag json NOT NULL,
    erstellt timestamptz NOT NULL DEFAULT now(), online_seit timestamptz, PRIMARY KEY (app, hash))`,
  `CREATE TABLE IF NOT EXISTS ereignis (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, app text NOT NULL, aenderung text, akteur text NOT NULL, wer text NOT NULL,
    was text NOT NULL, einzelheiten jsonb, zeit timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS lauf (
    id text PRIMARY KEY, app text NOT NULL, aenderung text NOT NULL, art text NOT NULL, version text, schluessel_hash text NOT NULL UNIQUE,
    fortschritt text, offen boolean NOT NULL DEFAULT true, erstellt timestamptz NOT NULL DEFAULT now(), ablauf timestamptz NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS kosten (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, app text NOT NULL, aenderung text, zweck text NOT NULL, modell text NOT NULL,
    eur numeric NOT NULL, einzelheiten jsonb, zeit timestamptz NOT NULL DEFAULT now())`,

  // Zweite Sicherung neben kette.js: Auch die Datenbank lässt keine Station überspringen.
  `CREATE OR REPLACE FUNCTION kette_wache() RETURNS trigger LANGUAGE plpgsql AS $$
   BEGIN
     IF TG_OP = 'INSERT' AND NEW.status <> 'gewuenscht' THEN RAISE EXCEPTION 'Eine Änderung beginnt immer als Wunsch'; END IF;
     IF TG_OP = 'UPDATE' AND NEW.status <> OLD.status AND NOT (OLD.status || '>' || NEW.status) = ANY (ARRAY[
       'gewuenscht>verstanden','verstanden>gebaut','gebaut>geprueft','gebaut>verstanden','geprueft>bestaetigt','bestaetigt>online','bestaetigt>geprueft',
       'gewuenscht>verworfen','verstanden>verworfen','gebaut>verworfen','geprueft>verworfen'])
     THEN RAISE EXCEPTION 'Station übersprungen: % nach %', OLD.status, NEW.status; END IF;
     RETURN NEW;
   END $$`,
  'DROP TRIGGER IF EXISTS kette_wache ON aenderung',
  'CREATE TRIGGER kette_wache BEFORE INSERT OR UPDATE ON aenderung FOR EACH ROW EXECUTE FUNCTION kette_wache()',
  // Der Verlauf wird nur ergänzt.
  `CREATE OR REPLACE FUNCTION nur_ergaenzen() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Der Verlauf lässt sich nicht ändern'; END $$`,
  'DROP TRIGGER IF EXISTS nur_ergaenzen ON ereignis',
  'CREATE TRIGGER nur_ergaenzen BEFORE UPDATE OR DELETE ON ereignis FOR EACH ROW EXECUTE FUNCTION nur_ergaenzen()',
  'DROP TRIGGER IF EXISTS nur_ergaenzen ON version',
  `CREATE OR REPLACE FUNCTION version_fest() RETURNS trigger LANGUAGE plpgsql AS $$
   BEGIN
     IF TG_OP = 'DELETE' OR NEW.paket <> OLD.paket OR NEW.vertrag::text <> OLD.vertrag::text OR NEW.hash <> OLD.hash THEN RAISE EXCEPTION 'Eine Version ist eingefroren'; END IF;
     RETURN NEW;
   END $$`,
  'DROP TRIGGER IF EXISTS version_fest ON version',
  'CREATE TRIGGER version_fest BEFORE UPDATE OR DELETE ON version FOR EACH ROW EXECUTE FUNCTION version_fest()'
];

export async function speicher(env) {
  const db = await verbinde(env);
  // Eigenes Schema: Auf „public“ darf in neuen Datenbanken nicht jeder etwas anlegen.
  const zusammen = f => db.zusammen(async q => { await q('SET LOCAL search_path TO ownrun'); return f(q); });
  await db.zusammen(async q => { await q('SELECT pg_advisory_xact_lock(710816)'); await q('CREATE SCHEMA IF NOT EXISTS ownrun'); });
  await zusammen(async q => { await q('SELECT pg_advisory_xact_lock(710816)'); for (const s of AUFBAU) await q(s); });
  const frage = (sql, werte) => zusammen(q => q(sql, werte));
  return { frage, eins: async (sql, werte) => (await frage(sql, werte))[0], zusammen, schliesse: db.schliesse };
}
