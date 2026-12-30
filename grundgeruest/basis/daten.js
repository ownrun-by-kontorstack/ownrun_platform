// Datenbank der App. Felder kommen aus app/app.json. Es wird nur ergänzt, nie gelöscht:
// Deshalb läuft auch eine ältere Version mit denselben Daten weiter.
import { readFile } from 'node:fs/promises';
import { ablage } from './ablage.js';

const TYPEN = {
  text: 'text', langtext: 'text', email: 'text', telefon: 'text', link: 'text', auswahl: 'text',
  zahl: 'numeric', geld: 'numeric', datum: 'date', ja_nein: 'boolean', verweis: 'bigint'
};
const NAME = /^[a-z][a-z0-9_]{0,40}$/;
const FEST = new Set(['id', 'erstellt', 'geaendert', 'geloescht']);

/** Ein Verstoß gegen eine Regel der App. Der Text wird Menschen gezeigt. */
export class Regel extends Error {
  constructor(text, status = 422) { super(text); this.status = status; }
}

export function pruefeBeschreibung(app) {
  const fehler = [];
  const alle = app?.sammlungen;
  if (!alle || typeof alle !== 'object' || !Object.keys(alle).length) return ['app.json: „sammlungen“ fehlt.'];
  for (const [s, def] of Object.entries(alle)) {
    if (!NAME.test(s)) fehler.push(`Sammlung „${s}“: Name nur aus a-z, 0-9 und _.`);
    if (!def?.felder || !Object.keys(def.felder).length) { fehler.push(`Sammlung „${s}“ hat keine Felder.`); continue; }
    for (const [f, d] of Object.entries(def.felder)) {
      const wo = `${s}.${f}`;
      if (!NAME.test(f) || FEST.has(f) || f.endsWith('_text')) fehler.push(`${wo}: Dieser Feldname ist nicht erlaubt.`);
      if (!Object.hasOwn(TYPEN, d?.typ)) fehler.push(`${wo}: Unbekannter Typ „${d?.typ}“.`);
      if (d?.typ === 'verweis' && !Object.hasOwn(alle, d.auf)) fehler.push(`${wo}: „auf“ zeigt auf keine Sammlung.`);
      if (d?.typ === 'auswahl' && !(Array.isArray(d.optionen) && d.optionen.length)) fehler.push(`${wo}: „optionen“ fehlt.`);
    }
  }
  return fehler;
}

/** OWNRUN_DATEN ist der Ordner für die Daten. „ausprobieren“ behält nichts, das ist für Vorschau und Prüfung. */
export async function verbinde(env) {
  if (!env.OWNRUN_DATEN) throw new Error('OWNRUN_DATEN fehlt: In welchem Ordner sollen die Daten liegen?');
  const { PGlite } = await import(env.OWNRUN_PGLITE || '@electric-sql/pglite');
  // Mit einer fertig eingerichteten Vorlage startet die Datenbank schneller und sparsamer.
  const vorlage = env.OWNRUN_VORLAGE && { loadDataDir: new Blob([await readFile(env.OWNRUN_VORLAGE)], { type: 'application/x-gzip' }) };
  const create = () => PGlite.create(vorlage || {});
  if (env.OWNRUN_DATEN !== 'ausprobieren') return ablage({ ordner: env.OWNRUN_DATEN, PGlite: { create } });
  const db = await create();
  return { zusammen: fn => db.transaction(t => fn(async (sql, werte = []) => (await t.query(sql, werte)).rows)), schliesse: () => db.close() };
}

export async function oeffne(app, env = process.env) {
  const fehler = pruefeBeschreibung(app);
  if (fehler.length) throw new Error(fehler.join('\n'));
  const db = await verbinde(env);
  const S = app.sammlungen;
  const vorHaken = {}, rechnen = {};

  // ---------- Aufbau: nur ergänzen ----------
  await db.zusammen(async q => {
    await q('SELECT pg_advisory_xact_lock(710815)');
    await q('CREATE SCHEMA IF NOT EXISTS app');
    await q('CREATE SCHEMA IF NOT EXISTS ownrun');
    await q('CREATE TABLE IF NOT EXISTS ownrun.sitzung (schluessel text PRIMARY KEY, mail text NOT NULL, name text NOT NULL, ablauf timestamptz NOT NULL)');
    for (const s of Object.keys(S)) {
      await q(`CREATE TABLE IF NOT EXISTS app."${s}" (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        erstellt timestamptz NOT NULL DEFAULT now(), geaendert timestamptz NOT NULL DEFAULT now(), geloescht timestamptz)`);
    }
    const da = {};
    for (const z of await q("SELECT table_name t, column_name c, data_type d FROM information_schema.columns WHERE table_schema = 'app'")) (da[z.t] ??= {})[z.c] = z.d;
    for (const [s, def] of Object.entries(S)) for (const [f, d] of Object.entries(def.felder)) {
      if (d.berechnet) continue;
      const alt = da[s]?.[f], neu = TYPEN[d.typ];
      if (alt && alt !== neu) throw new Error(`${s}.${f} gibt es schon mit einer anderen Art von Inhalt (${alt} statt ${neu}). Lege dafür ein neues Feld an.`);
      if (!alt) await q(`ALTER TABLE app."${s}" ADD COLUMN "${f}" ${neu}${d.typ === 'verweis' ? ` REFERENCES app."${d.auf}"(id)` : ''}`);
    }
    // Der Code der App darf lesen, anlegen und ändern. Endgültig löschen darf er nichts.
    if (!(await q("SELECT 1 FROM pg_roles WHERE rolname = 'app_nutzer'")).length) {
      await q('CREATE ROLE app_nutzer NOLOGIN');
      await q('GRANT app_nutzer TO CURRENT_USER');
    }
    await q('GRANT USAGE ON SCHEMA app TO app_nutzer');
    await q('GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA app TO app_nutzer');
  });

  const alsApp = fn => db.zusammen(async q => { await q('SET LOCAL ROLE app_nutzer'); return fn(q); });

  // ---------- Werte prüfen ----------
  const titel = (s, f) => S[s].felder[f].titel || f;
  function lies(s, f, wert) {
    const d = S[s].felder[f], n = titel(s, f);
    if (wert === '' || wert === undefined || wert === null) return null;
    switch (d.typ) {
      case 'zahl': case 'geld': {
        const z = typeof wert === 'number' ? wert : Number(String(wert).trim().replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
        if (!Number.isFinite(z)) throw new Regel(`„${n}“ muss eine Zahl sein.`);
        return z;
      }
      case 'datum':
        if (!/^\d{4}-\d{2}-\d{2}$/.test(wert) || Number.isNaN(Date.parse(wert))) throw new Regel(`„${n}“ muss ein Datum sein.`);
        return wert;
      case 'ja_nein': return wert === true || wert === 'true' || wert === 'ja' || wert === 1;
      case 'verweis': {
        const id = Number(wert);
        if (!Number.isSafeInteger(id) || id < 1) throw new Regel(`„${n}“ passt nicht.`);
        return id;
      }
      case 'auswahl':
        if (!d.optionen.includes(String(wert))) throw new Regel(`„${n}“ muss eins davon sein: ${d.optionen.join(', ')}.`);
        return String(wert);
      case 'email':
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(wert).trim())) throw new Regel(`„${n}“ ist keine gültige Mail-Adresse.`);
        return String(wert).trim();
      case 'link':
        if (!/^https?:\/\//i.test(wert)) wert = 'https://' + wert;
        return String(wert);
      default: return String(wert).slice(0, 20_000);
    }
  }
  const sammlung = s => { if (!Object.hasOwn(S, s)) throw new Regel('Das gibt es hier nicht.', 404); return S[s]; };
  const felder = s => Object.entries(sammlung(s).felder).filter(([, d]) => !d.berechnet);
  const spalten = s => ['id', 'erstellt', 'geaendert', ...felder(s).map(([f, d]) =>
    d.typ === 'datum' ? `to_char("${f}", 'YYYY-MM-DD') AS "${f}"` : `"${f}"`)].join(', ');
  const anzeige = s => S[s].anzeige || felder(s).find(([, d]) => TYPEN[d.typ] === 'text')?.[0];

  async function fertig(q, s, zeilen) {
    const f = felder(s);
    const liste = zeilen.map(z => {
      const e = { ...z, id: Number(z.id) };
      for (const [n, d] of f) if (e[n] !== null && (d.typ === 'zahl' || d.typ === 'geld' || d.typ === 'verweis')) e[n] = Number(e[n]);
      return e;
    });
    for (const [n, d] of f.filter(([, d]) => d.typ === 'verweis')) {
      const ids = [...new Set(liste.map(e => e[n]).filter(Boolean))], a = anzeige(d.auf);
      const namen = ids.length && a ? new Map((await q(`SELECT id, "${a}" AS t FROM app."${d.auf}" WHERE id = ANY($1::bigint[])`, [ids])).map(z => [Number(z.id), z.t])) : new Map();
      for (const e of liste) e[n + '_text'] = namen.get(e[n]) ?? null;
    }
    for (const r of rechnen[s] || []) await r(liste, werkzeug(q));
    return liste;
  }

  async function speichere(q, s, werte, alt) {
    let neu = {};
    for (const [f] of felder(s)) if (Object.hasOwn(werte, f)) neu[f] = lies(s, f, werte[f]);
    const w = werkzeug(q);
    for (const h of vorHaken[s] || []) neu = (await h({ ...neu }, { alt, ...w })) || neu;
    const voll = { ...alt, ...neu };
    for (const [f, d] of felder(s)) {
      if (d.pflicht && (voll[f] === null || voll[f] === undefined)) throw new Regel(`„${titel(s, f)}“ fehlt.`);
      if (d.typ === 'verweis' && neu[f] && !(await q(`SELECT 1 FROM app."${d.auf}" WHERE id = $1 AND geloescht IS NULL`, [neu[f]])).length) throw new Regel(`„${titel(s, f)}“ gibt es nicht mehr.`);
    }
    const namen = Object.keys(neu).filter(f => felder(s).some(([n]) => n === f)), v = namen.map(f => lies(s, f, neu[f]));
    let zeile;
    if (alt) {
      if (!namen.length) return hole(q, s, alt.id);
      [zeile] = await q(`UPDATE app."${s}" SET ${namen.map((f, i) => `"${f}" = $${i + 2}`).join(', ')}, geaendert = now() WHERE id = $1 RETURNING id`, [alt.id, ...v]);
    } else {
      [zeile] = namen.length
        ? await q(`INSERT INTO app."${s}" (${namen.map(f => `"${f}"`).join(', ')}) VALUES (${namen.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`, v)
        : await q(`INSERT INTO app."${s}" DEFAULT VALUES RETURNING id`);
    }
    return hole(q, s, zeile.id);
  }

  async function hole(q, s, id) {
    if (!/^\d{1,15}$/.test(String(id))) throw new Regel('Diesen Eintrag gibt es nicht.', 404);
    const z = await q(`SELECT ${spalten(s)} FROM app."${s}" WHERE id = $1 AND geloescht IS NULL`, [id]);
    if (!z.length) throw new Regel('Diesen Eintrag gibt es nicht.', 404);
    return (await fertig(q, s, z))[0];
  }

  async function liste(q, s, wo = {}) {
    const bed = ['geloescht IS NULL'], v = [];
    for (const [f, wert] of Object.entries(wo)) if (felder(s).some(([n]) => n === f)) { v.push(lies(s, f, wert)); bed.push(`"${f}" = $${v.length}`); }
    return fertig(q, s, await q(`SELECT ${spalten(s)} FROM app."${s}" WHERE ${bed.join(' AND ')} ORDER BY id DESC LIMIT 5000`, v));
  }

  // Das bekommt der Code der App in die Hand.
  const werkzeug = q => ({
    // Nur lesen: Als Unterabfrage lässt die Datenbank nichts anderes zu.
    frage: (sql, werte) => q(`SELECT * FROM (${String(sql).trim().replace(/;$/, '')}\n) AS abfrage`, werte),
    liste: (s, wo) => { sammlung(s); return liste(q, s, wo); },
    hole: (s, id) => { sammlung(s); return hole(q, s, id); },
    anlegen: (s, werte) => { sammlung(s); return speichere(q, s, werte); },
    aendern: async (s, id, werte) => { sammlung(s); return speichere(q, s, werte, await hole(q, s, id)); }
  });

  return {
    vor: (s, fn) => { sammlung(s); (vorHaken[s] ??= []).push(fn); },
    berechne: (s, fn) => { sammlung(s); (rechnen[s] ??= []).push(fn); },
    mit: fn => alsApp(q => fn(werkzeug(q))),
    async loesche(s, id) {
      sammlung(s);
      return alsApp(async q => { const e = await hole(q, s, id); await q(`UPDATE app."${s}" SET geloescht = now() WHERE id = $1`, [e.id]); return e; });
    },
    async holeZurueck(s, id) {
      sammlung(s);
      return alsApp(async q => { await q(`UPDATE app."${s}" SET geloescht = NULL WHERE id = $1`, [Number(id) || 0]); return hole(q, s, id); });
    },
    intern: fn => db.zusammen(fn),
    schliesse: () => db.schliesse()
  };
}
