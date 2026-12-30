// Die Schnittstelle von Ownrun. Zwei Dinge: App (lesen) und Änderung (der einzige Weg zu einer neuen Version).
import http from 'node:http';
import { Regel } from '../grundgeruest/basis/daten.js';
import { hash, laeufe, menschen, neu, unterschrift } from './ausweise.js';
import { Abgeloest } from '../grundgeruest/basis/ablage.js';
import { Halt, kette } from './kette.js';
import { kurzname, plan } from './lieferung.js';
import { modell as modellzugang } from './modell.js';
import { motor } from './motor.js';
import { alsZip, entpacke, nurApp, packe, vorlage } from './pakete.js';
import { speicher } from './speicher.js';
import { verstehen as versteher } from './verstehen.js';
import { vorschauen } from './vorschau.js';
import { werkstatt } from './werkstatt.js';

const VERSUCHE = 3;
const OWNRUN = { art: 'ownrun', name: 'Ownrun' }, AGENT = { art: 'agent', name: 'Coding-Agent' }, PRUEFSTAND = { art: 'pruefstand', name: 'Prüfstand' };

export async function starte(env) {
  const lokal = env.OWNRUN_ENTWICKLUNG === '1';
  if (lokal && !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(env.OWNRUN_ADRESSE)) throw new Error('Die lokale Probe läuft nur auf diesem Computer.');
  const db = await speicher(env), k = kette(db), lauf = laeufe(db), wer = menschen(env), stift = await unterschrift(env), modell = modellzugang(db, env);
  const verstehe = versteher(modell), beginne = werkstatt(env), vorschau = vorschauen({ oberflaeche: env.OWNRUN_OBERFLAECHE });

  // ---------- Lesen ----------
  async function meineApp(id, person) {
    const a = await db.eins('SELECT * FROM app WHERE id = $1 AND besitzer = $2', [id, person.id]);
    if (!a) throw new Halt('Diese App gibt es nicht.', 404);
    return a;
  }
  async function meineAenderung(id, person) {
    const a = await db.eins('SELECT * FROM aenderung WHERE id = $1', [id]);
    if (!a) throw new Halt('Diese Änderung gibt es nicht.', 404);
    return { a, app: await meineApp(a.app, person) };
  }
  const version = (app, h) => h ? db.eins('SELECT * FROM version WHERE app = $1 AND hash = $2', [app, h]) : null;
  async function grundlage(a) {
    if (a.basis) { const b = await db.eins('SELECT version FROM aenderung WHERE id = $1 AND app = $2', [a.basis, a.app]); if (b?.version) return version(a.app, b.version); }
    const app = await db.eins('SELECT stand FROM app WHERE id = $1', [a.app]);
    return version(a.app, app.stand?.version);
  }
  async function zeigeAenderung(a) {
    const l = a.laeuft && await db.eins('SELECT fortschritt, erstellt FROM lauf WHERE aenderung = $1 AND offen ORDER BY erstellt DESC LIMIT 1', [a.id]);
    const v = a.vorschlag && { rueckfrage: a.vorschlag.rueckfrage, name: a.vorschlag.name, kurz: a.vorschlag.kurz, regel: a.vorschlag.regel, beispiel: a.vorschlag.beispiel, ersetzt: a.vorschlag.ersetzt_text };
    return { id: a.id, app: a.app, nr: a.nr, wunsch: a.wunsch, status: a.status, basis: a.basis, enthalten_in: a.enthalten_in, vorschlag: v, version: a.version, bericht: a.bericht, laeuft: a.laeuft, fortschritt: l?.fortschritt ?? null, fehler: a.fehler, erstellt: a.erstellt, geaendert: a.geaendert,
      vorschau: vorschau.offen(a.id)?.version === a.version ? env.OWNRUN_ADRESSE + vorschau.offen(a.id).pfad : null };
  }
  async function zeigeApp(a) {
    const [aenderungen, verlauf, versionen, ki] = await Promise.all([
      db.frage("SELECT * FROM aenderung WHERE app = $1 AND status <> 'verworfen' ORDER BY nr DESC LIMIT 50", [a.id]),
      db.frage('SELECT aenderung, akteur, wer, was, einzelheiten, zeit FROM ereignis WHERE app = $1 ORDER BY id DESC LIMIT 200', [a.id]),
      db.frage('SELECT hash, aenderung, online_seit, vertrag FROM version WHERE app = $1 AND online_seit IS NOT NULL ORDER BY online_seit DESC', [a.id]),
      modell.stand(a.id)
    ]);
    const jetzt = versionen.find(v => v.hash === a.stand?.version);
    return { id: a.id, name: a.name, stand: a.stand, azure: a.azure, zugang: a.zugang, grenze: a.grenze, ki, lieferung: a.lieferung && { version: a.lieferung.version, seit: a.lieferung.seit, art: a.lieferung.art },
      regeln: jetzt?.vertrag.beispiele.map(b => ({ regel: b.regel, beispiel: b.beispiel })) ?? [],
      versionen: versionen.map(v => ({ version: v.hash, aenderung: v.aenderung, online_seit: v.online_seit, jetzt: v.hash === a.stand?.version })),
      aenderungen: await Promise.all(aenderungen.map(zeigeAenderung)), verlauf };
  }

  // ---------- Stationen ----------
  const setze = (id, laeuft, fehler = null) => db.frage('UPDATE aenderung SET laeuft = $2, fehler = $3, geaendert = now() WHERE id = $1', [id, laeuft, fehler]);
  const fehlertext = e => e instanceof Halt ? e.message : 'Da ist bei Ownrun etwas schiefgegangen. Versuch es bitte noch einmal.';

  async function verstehen(id) {
    try {
      const a = await db.eins('SELECT * FROM aenderung WHERE id = $1', [id]), app = await db.eins('SELECT * FROM app WHERE id = $1', [a.app]);
      const bisher = (await grundlage(a))?.vertrag;
      const v = await verstehe({ app: a.app, aenderung: id, wunsch: a.wunsch, bisher, datenstand: app.datenstand, nachfragen: a.vorschlag?.nachfragen || [] });
      v.nachfragen = a.vorschlag?.nachfragen || [];
      v.ersetzt_text = (v.ersetzt || []).map(e => bisher.beispiele.find(b => b.id === e)?.regel).filter(Boolean);
      await db.frage("UPDATE aenderung SET vorschlag = $2, laeuft = NULL, fehler = NULL, geaendert = now() WHERE id = $1 AND status = 'gewuenscht'", [id, JSON.stringify(v)]);
      if (v.name && !bisher) await db.frage('UPDATE app SET name = $2 WHERE id = $1 AND stand IS NULL', [a.app, v.name]);
    } catch (e) { if (!(e instanceof Halt)) console.error('verstehen', e); await setze(id, null, fehlertext(e)); }
  }

  async function starteLauf(a, art, minuten, v = null) {
    await db.frage("UPDATE lauf SET offen = false WHERE aenderung = $1 AND art = $2", [a.id, art]);
    const l = await lauf.anlegen({ app: a.app, aenderung: a.id, art, version: v, minuten });
    try { await beginne({ art, schluessel: l.schluessel }); } catch (e) { await lauf.schliesse(l.id); throw e; }
  }
  async function baue(id) {
    const a = await db.eins('UPDATE aenderung SET laeuft = $2, fehler = NULL, versuche = versuche + 1, geaendert = now() WHERE id = $1 RETURNING *', [id, 'bauen']);
    try { await starteLauf(a, 'bauen', 28); } catch (e) { console.error('bauen', e); await setze(id, null, fehlertext(e)); }
  }
  async function pruefe(id) {
    await setze(id, 'pruefen');
    const a = await db.eins('SELECT * FROM aenderung WHERE id = $1', [id]);
    try { await starteLauf(a, 'pruefen', 12, a.version); } catch (e) { console.error('prüfen', e); await setze(id, null, fehlertext(e)); }
  }
  async function zeigeVorschau(a) {
    if (vorschau.offen(a.id)?.version === a.version) return;
    if (await db.eins("SELECT 1 AS da FROM lauf WHERE aenderung = $1 AND art = 'vorschau' AND version = $2 AND offen AND ablauf > now() AND erstellt > now() - interval '2 minutes'", [a.id, a.version])) return;
    await starteLauf(a, 'vorschau', 28, a.version);
  }
  const vertrag = (a, bisher) => ({
    name: bisher?.name || a.vorschlag.name, sammlungen: a.vorschlag.sammlungen,
    beispiele: [...(bisher?.beispiele || []).filter(b => !a.vorschlag.ersetzt.includes(b.id)), { id: a.id, regel: a.vorschlag.regel, beispiel: a.vorschlag.beispiel, schritte: a.vorschlag.schritte }]
  });
  const neueAenderung = (q, app, wunsch, basis) => q(`INSERT INTO aenderung (id, app, nr, wunsch, basis, laeuft)
    VALUES ($1, $2, (SELECT coalesce(max(nr), 0) + 1 FROM aenderung WHERE app = $2), $3, $4, 'verstehen') RETURNING *`, [neu(9), app, wunsch, basis]);
  const wunschtext = t => { t = String(t ?? '').trim(); if (t.length < 3) throw new Halt('Beschreibe kurz, was du brauchst.', 422); if (t.length > 4000) throw new Halt('Das ist zu lang. Beschreibe es bitte kürzer.', 422); return t; };

  async function liefere(app, v, nr, art, a) {
    if (!app.azure?.abo) throw new Halt('Verbinde zuerst dein Azure.', 409);
    const schluessel = neu();
    const p = plan({ app, version: v, nr, paketSchluessel: schluessel, jwk: stift.jwk, server: env.OWNRUN_ADRESSE, oberflaeche: env.OWNRUN_OBERFLAECHE, erst: !app.stand, motor: (await motor()).hash });
    await db.frage('UPDATE app SET paket_hash = $2, lieferung = $3 WHERE id = $1', [app.id, hash(schluessel), JSON.stringify({ version: v, art, aenderung: a?.id ?? null, seit: new Date().toISOString() })]);
    return p;
  }
  /** Schaut selbst nach, was unter der Adresse läuft. Nur das zählt als „online“. */
  async function sieheNach(adresse) {
    const u = new URL(adresse);
    if (!(lokal && u.hostname === '127.0.0.1') && !(u.protocol === 'https:' && !u.port && /^[a-z0-9.-]+\.azurecontainerapps\.io$/.test(u.hostname))) throw new Halt('Diese Adresse passt nicht.', 422);
    try {
      const r = await fetch(u.origin + '/ownrun/stand', { redirect: 'error', signal: AbortSignal.timeout(25_000) });
      return r.ok ? { ...await r.json(), adresse: u.origin } : null;
    } catch { return null; }
  }

  // ---------- Wege für Menschen (und später MCP) ----------
  const wege = [];
  const weg = (methode, muster, fn) => wege.push({ methode, muster: new RegExp('^/api/v1' + muster.replace(/:(\w+)/g, '(?<$1>[\\w-]+)') + '$'), fn });

  weg('GET', '/ich', async ({ person }) => ({ name: person.name, mail: person.mail }));
  weg('GET', '/apps', async ({ person }) => ({ apps: (await db.frage('SELECT id, name, stand, erstellt FROM app WHERE besitzer = $1 ORDER BY erstellt DESC', [person.id])) }));
  weg('POST', '/apps', async ({ person, werte }) => {
    const wunsch = wunschtext(werte.wunsch), id = neu(9);
    const a = await db.zusammen(async q => {
      await q('INSERT INTO app (id, besitzer, mandant, mail, name, grenze) VALUES ($1, $2, $3, $4, $5, $6)', [id, person.id, person.mandant, person.mail, 'Neue App', JSON.stringify({ ki_eur: Number(env.OWNRUN_KI_LIMIT) || 15, betrieb_eur: 10 })]);
      return (await neueAenderung(q, id, wunsch, null))[0];
    });
    await k.notiere({ app: id, aenderung: a.id, akteur: person, was: 'gewuenscht' });
    void verstehen(a.id);
    return { app: id, aenderung: a.id };
  });
  weg('GET', '/apps/:id', async ({ person, id }) => zeigeApp(await meineApp(id, person)));
  weg('POST', '/apps/:id/aenderungen', async ({ person, id, werte }) => {
    const app = await meineApp(id, person), wunsch = wunschtext(werte.wunsch);
    if (await db.eins("SELECT 1 AS da FROM aenderung WHERE app = $1 AND laeuft IS NOT NULL", [id])) throw new Halt('Warte kurz, bis die laufende Änderung fertig ist.');
    let basis = null;
    if (werte.basis) {
      const b = await db.eins("SELECT id FROM aenderung WHERE id = $1 AND app = $2 AND status = 'geprueft'", [werte.basis, id]);
      if (!b) throw new Halt('Auf dieser Version kannst du nicht weiterbauen.');
      basis = b.id;
    }
    const a = (await db.zusammen(q => neueAenderung(q, app.id, wunsch, basis)))[0];
    await k.notiere({ app: id, aenderung: a.id, akteur: person, was: 'gewuenscht' });
    void verstehen(a.id);
    return { aenderung: a.id };
  });
  weg('GET', '/aenderungen/:id', async ({ person, id }) => {
    const { a, app } = await meineAenderung(id, person);
    return { ...await zeigeAenderung(a), appname: app.name, ki: await modell.stand(app.id), kosten: Number((await db.eins('SELECT coalesce(sum(eur), 0) AS s FROM kosten WHERE aenderung = $1', [id])).s) };
  });
  weg('POST', '/aenderungen/:id/praezisieren', async ({ person, id, werte }) => {
    const { a } = await meineAenderung(id, person), t = wunschtext(werte.text);
    if (a.status !== 'gewuenscht' || a.laeuft) throw new Halt('Das geht gerade nicht.');
    const nachfragen = [...(a.vorschlag?.nachfragen || []), t];
    await db.frage("UPDATE aenderung SET vorschlag = $2, laeuft = 'verstehen', fehler = NULL WHERE id = $1", [id, JSON.stringify({ nachfragen })]);
    await k.notiere({ app: a.app, aenderung: id, akteur: person, was: 'praezisiert' });
    void verstehen(id);
    return {};
  });
  weg('POST', '/aenderungen/:id/verstanden', async ({ person, id }) => { await meineAenderung(id, person); await k.weiter(id, 'verstanden', person); void baue(id); return {}; });
  weg('POST', '/aenderungen/:id/nochmal', async ({ person, id }) => {
    const { a } = await meineAenderung(id, person);
    if (a.laeuft) throw new Halt('Das läuft schon.');
    if (a.status === 'gewuenscht') { await setze(id, 'verstehen'); void verstehen(id); }
    else if (a.status === 'verstanden') { await db.frage('UPDATE aenderung SET versuche = 0 WHERE id = $1', [id]); void baue(id); }
    else if (a.status === 'gebaut') void pruefe(id);
    else throw new Halt('Hier gibt es nichts zu wiederholen.');
    return {};
  });
  weg('POST', '/aenderungen/:id/vorschau', async ({ person, id }) => {
    const { a } = await meineAenderung(id, person);
    if (!['geprueft', 'bestaetigt', 'online'].includes(a.status)) throw new Halt('Die Vorschau gibt es, sobald alles geprüft ist.');
    await zeigeVorschau(a);
    return {};
  });
  weg('POST', '/aenderungen/:id/bestaetigen', async ({ person, id }) => {
    const { a, app } = await meineAenderung(id, person);
    if (!app.azure?.abo) throw new Halt('Verbinde zuerst dein Azure.');
    const grund = await grundlage(a);
    if (app.stand && a.status === 'geprueft' && !a.basis && grund && grund.vertrag.beispiele.some(b => !(a.bericht.beispiele || []).includes(b.id) && !a.vorschlag.ersetzt.includes(b.id))) throw new Halt('Seitdem ist eine andere Version online gegangen. Wünsch dir die Änderung bitte noch einmal.');
    if (a.status !== 'bestaetigt') await k.weiter(id, 'bestaetigt', person);
    return liefere(app, a.version, a.nr, 'online', a);
  });
  weg('POST', '/aenderungen/:id/abbrechen', async ({ person, id }) => { const { app } = await meineAenderung(id, person); await k.zurueck(id, 'liefern_abgebrochen', person); await db.frage('UPDATE app SET lieferung = NULL WHERE id = $1', [app.id]); return {}; });
  weg('POST', '/apps/:id/zurueck', async ({ person, id, werte }) => {
    const app = await meineApp(id, person), v = await version(id, String(werte.version || ''));
    if (!v?.online_seit || v.hash === app.stand?.version) throw new Halt('Zurück geht nur zu einer Version, die schon einmal online war.');
    const a = await db.eins('SELECT id, nr FROM aenderung WHERE id = $1', [v.aenderung]);
    await k.notiere({ app: id, aenderung: a.id, akteur: person, was: 'zurueck_bestaetigt', einzelheiten: { version: v.hash } });
    return liefere(app, v.hash, a.nr, 'zurueck', a);
  });
  weg('POST', '/apps/:id/online', async ({ person, id, werte }) => {
    const app = await meineApp(id, person), l = app.lieferung;
    if (!l) throw new Halt('Hier wird gerade nichts online gestellt.');
    const s = await sieheNach(String(werte.adresse || ''));
    if (s?.app !== app.id || s.version !== l.version) return { online: false };
    if (l.art === 'online') await k.weiter(l.aenderung, 'online', OWNRUN, { gesehen: s.version });
    else await k.notiere({ app: id, aenderung: l.aenderung, akteur: OWNRUN, was: 'zurueck_online', einzelheiten: { version: s.version } });
    await db.zusammen(async q => {
      const [v] = await q('UPDATE version SET online_seit = coalesce(online_seit, now()) WHERE app = $1 AND hash = $2 RETURNING vertrag', [id, s.version]);
      const daten = structuredClone(app.datenstand);
      for (const [n, d] of Object.entries(v.vertrag.sammlungen)) for (const [f, x] of Object.entries(d.felder)) if (!x.berechnet) ((daten[n] ??= {})[f] ??= x.typ);
      await q('UPDATE app SET stand = $2, datenstand = $3, lieferung = NULL WHERE id = $1', [id, JSON.stringify({ version: s.version, adresse: s.adresse, seit: new Date().toISOString() }), JSON.stringify(daten)]);
      // Zwischenschritte, auf denen diese Version aufbaut, sind mit online gegangen.
      if (l.art === 'online') await q(`WITH RECURSIVE t AS (SELECT basis FROM aenderung WHERE id = $1 UNION SELECT a.basis FROM aenderung a JOIN t ON a.id = t.basis)
        UPDATE aenderung SET enthalten_in = $1 WHERE id IN (SELECT basis FROM t WHERE basis IS NOT NULL) AND status = 'geprueft'`, [l.aenderung]);
    });
    vorschau.beende(l.aenderung);
    return { online: true, adresse: s.adresse };
  });
  weg('PUT', '/apps/:id/azure', async ({ person, id, werte }) => {
    const app = await meineApp(id, person);
    if (app.stand || app.lieferung) throw new Halt('Diese App ist schon mit deinem Azure verbunden.');
    if (!/^[0-9a-f-]{36}$/.test(werte.abo) && !lokal || !/^[0-9a-f-]{36}$/.test(werte.mandant) && !lokal || !/^[a-z0-9]{3,40}$/.test(werte.ort)) throw new Halt('Diese Angaben passen nicht.', 422);
    await db.frage('UPDATE app SET azure = $2 WHERE id = $1', [id, JSON.stringify({ abo: werte.abo, aboname: String(werte.aboname || '').slice(0, 100), mandant: werte.mandant, ort: werte.ort, kurz: kurzname(app.name), gruppe: `ownrun-${kurzname(app.name)}-${hash(app.id).slice(0, 8)}` })]);
    return {};
  });
  weg('PUT', '/apps/:id/zugang', async ({ person, id, werte }) => {
    await meineApp(id, person);
    const mails = (Array.isArray(werte.mails) ? werte.mails : []).map(m => String(m).trim().toLowerCase()).filter(Boolean);
    if (!['ich', 'firma', 'personen'].includes(werte.wer) || mails.length > 200 || mails.some(m => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m))) throw new Halt('Prüfe bitte die Mail-Adressen.', 422);
    await db.frage('UPDATE app SET zugang = $2 WHERE id = $1', [id, JSON.stringify({ wer: werte.wer, mails })]);
    await k.notiere({ app: id, akteur: person, was: 'zugang', einzelheiten: { wer: werte.wer, anzahl: mails.length } });
    return {};
  });
  weg('PUT', '/apps/:id/grenze', async ({ person, id, werte }) => {
    const app = await meineApp(id, person), ki = Number(werte.ki_eur);
    if (!(ki >= 1 && ki <= 200)) throw new Halt('Wähle einen Betrag zwischen 1 und 200 Euro.', 422);
    await db.frage('UPDATE app SET grenze = $2 WHERE id = $1', [id, JSON.stringify({ ...app.grenze, ki_eur: ki })]);
    await k.notiere({ app: id, akteur: person, was: 'grenze', einzelheiten: { ki_eur: ki } });
    return {};
  });
  weg('POST', '/apps/:id/eintritt', async ({ person, id, werte }) => {
    const app = await db.eins('SELECT * FROM app WHERE id = $1', [id]);
    const adresse = app?.stand?.adresse || (app?.besitzer === person.id && app.lieferung && app.azure?.adresse);
    if (!adresse || !/^[\w-]{43}$/.test(werte.nonce)) throw new Halt('Diese App gibt es nicht.', 404);
    const z = app.zugang, darf = app.besitzer === person.id || (z.wer === 'firma' && app.mandant === person.mandant) || (z.wer === 'personen' && z.mails.includes(person.mail));
    if (!darf) throw new Halt(`Du hast noch keinen Zugang zu „${app.name}“. Frag die Person, die dir den Link geschickt hat.`, 403);
    return { weiter: `${adresse}/ownrun/fertig#${await stift.ticket({ app: id, nonce: werte.nonce, person })}` };
  });

  // ---------- Wege für Läufe ----------
  async function werkstattWege(pfad, anfrage, schluessel, werte) {
    if (pfad === '/werkstatt/auftrag') {
      const l = await lauf.wer(schluessel, 'bauen', 'pruefen', 'vorschau'), a = await db.eins('SELECT * FROM aenderung WHERE id = $1', [l.aenderung]);
      const grund = await grundlage(a), app = await db.eins('SELECT * FROM app WHERE id = $1', [a.app]);
      if (l.art === 'bauen') return {
        vertrag: vertrag(a, grund?.vertrag), neu: a.id, kurz: a.vorschlag.kurz, wunsch: a.wunsch, erste: !grund, modell: modell.name,
        dateien: a.versuche > 1 && a.version ? nurApp(entpacke((await version(a.app, a.version)).paket)) : grund ? nurApp(entpacke(grund.paket)) : await vorlage(),
        fehler: a.bericht && !a.bericht.gruen ? a.bericht.punkte.filter(p => !p.ok) : []
      };
      const v = await version(a.app, l.version), online = await version(a.app, app.stand?.version);
      const auftrag = { version: v.hash, dateien: entpacke(v.paket), vertrag: v.vertrag, neu: a.id, datenstand: app.datenstand };
      return l.art === 'pruefen' && online ? { ...auftrag, vorher: { dateien: entpacke(online.paket), vertrag: online.vertrag } } : auftrag;
    }
    if (pfad === '/werkstatt/fortschritt') { const l = await lauf.wer(schluessel, 'bauen', 'pruefen'); await lauf.fortschritt(l.id, werte.text); return {}; }
    if (pfad === '/werkstatt/code') {
      const l = await lauf.wer(schluessel, 'bauen'), a = await db.eins('SELECT * FROM aenderung WHERE id = $1', [l.aenderung]);
      const { hash: h, paket } = await packe(werte.dateien), grund = await grundlage(a);
      await db.frage('INSERT INTO version (app, hash, aenderung, paket, vertrag) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING', [a.app, h, a.id, paket, JSON.stringify(vertrag(a, grund?.vertrag))]);
      await k.weiter(a.id, 'gebaut', AGENT, { version: h });
      await lauf.schliesse(l.id);
      void pruefe(a.id);
      return { version: h };
    }
    if (pfad === '/werkstatt/bericht') {
      const l = await lauf.wer(schluessel, 'pruefen'), punkte = (werte.punkte || []).map(p => ({ name: String(p.name).slice(0, 200), ok: p.ok === true, text: String(p.text || '').slice(0, 1500) }));
      const v = await version(l.app, l.version);
      const bericht = { version: l.version, gruen: punkte.length >= 5 && punkte.every(p => p.ok), punkte, beispiele: v.vertrag.beispiele.map(b => b.id) };
      await lauf.schliesse(l.id);
      if (bericht.gruen) { const a = await k.weiter(l.aenderung, 'geprueft', PRUEFSTAND, { bericht }); zeigeVorschau(a).catch(e => console.error('vorschau', e)); return {}; }
      const a = await k.zurueck(l.aenderung, 'rot', PRUEFSTAND, { bericht, fehler: 'Die Prüfung hat noch etwas gefunden.' });
      if (a.versuche < VERSUCHE) void baue(a.id);
      return {};
    }
    if (pfad === '/werkstatt/abbruch') {
      const l = await lauf.wer(schluessel, 'bauen', 'pruefen', 'vorschau');
      await lauf.schliesse(l.id);
      if (l.art !== 'vorschau') await setze(l.aenderung, null, String(werte.text || 'Das hat nicht geklappt.').slice(0, 300));
      return {};
    }
    throw new Halt('Nicht gefunden.', 404);
  }

  // Läufe, die sich nicht mehr melden, geben die Änderung wieder frei.
  const wache = setInterval(() => db.frage(`UPDATE aenderung a SET laeuft = NULL, fehler = 'Das hat zu lange gedauert. Versuch es bitte noch einmal.' FROM lauf l
    WHERE l.aenderung = a.id AND l.offen AND l.ablauf < now() AND a.laeuft = CASE l.art WHEN 'bauen' THEN 'bauen' WHEN 'pruefen' THEN 'pruefen' END`)
    .then(() => db.frage('UPDATE lauf SET offen = false WHERE offen AND ablauf < now()')).catch(e => console.error('wache', e.message)), 30_000);
  await db.frage("UPDATE aenderung SET laeuft = NULL, fehler = 'Ownrun wurde neu gestartet. Versuch es bitte noch einmal.' WHERE laeuft = 'verstehen'");

  const lies = async (anfrage, max) => { let n = 0; const t = []; for await (const c of anfrage) { if ((n += c.length) > max) throw new Halt('Das ist zu groß.', 413); t.push(c); } return Buffer.concat(t); };
  const traeger = a => /^Bearer (.+)$/.exec(a.headers.authorization || '')?.[1] || a.headers['x-api-key'];

  const server = http.createServer(async (anfrage, antwort) => {
    const u = new URL(anfrage.url, 'http://ownrun'), pfad = u.pathname;
    const json = (status, wert) => antwort.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(JSON.stringify(wert));
    try {
      const vs = /^\/vorschau\/([\w-]{32})(\/.*)$/.exec(pfad);
      if (vs) return await vorschau.reiche(anfrage, antwort, vs[1], vs[2] + u.search, () => ['GET', 'HEAD'].includes(anfrage.method) ? null : lies(anfrage, 1_000_000));
      antwort.setHeader('X-Content-Type-Options', 'nosniff');
      if (pfad === '/gesund') return json(200, { ok: true, fassung: env.OWNRUN_FASSUNG || 'lokal' });
      if (pfad.startsWith('/modell/')) {
        const l = await lauf.wer(traeger(anfrage), 'bauen');
        return await modell.vermittle(anfrage, antwort, pfad.slice(7), await lies(anfrage, 12_000_000), l);
      }
      if (pfad.startsWith('/werkstatt/')) return json(200, await werkstattWege(pfad, anfrage, traeger(anfrage), anfrage.method === 'POST' ? JSON.parse(await lies(anfrage, 4_000_000)) : {}));
      // Der Datenbank-Motor ist für alle gleich und öffentlich verfügbar.
      if (pfad.startsWith('/motor/') && pfad.slice(7) === (await motor()).hash) return antwort.writeHead(200, { 'Content-Type': 'application/gzip' }).end((await motor()).paket);
      const pk = /^\/pakete\/([\w-]+)\/([0-9a-f]{64})$/.exec(pfad);
      if (pk) {
        const app = await db.eins('SELECT paket_hash FROM app WHERE id = $1', [pk[1]]), t = traeger(anfrage);
        const v = t && app?.paket_hash === hash(t) && await version(pk[1], pk[2]);
        if (!v) throw new Halt('Nicht gefunden.', 404);
        return antwort.writeHead(200, { 'Content-Type': 'application/gzip' }).end(Buffer.from(v.paket));
      }
      if (pfad.startsWith('/api/v1/')) {
        if (anfrage.headers.origin === env.OWNRUN_OBERFLAECHE) { antwort.setHeader('Access-Control-Allow-Origin', env.OWNRUN_OBERFLAECHE); antwort.setHeader('Vary', 'Origin'); }
        if (anfrage.method === 'OPTIONS') return antwort.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, POST, PUT', 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Max-Age': '3600' }).end();
        const person = await wer(traeger(anfrage));
        if (!person) throw new Halt('Bitte melde dich an.', 401);
        const zip = /^\/api\/v1\/apps\/([\w-]+)\/code$/.exec(pfad);
        if (zip) {
          const app = await meineApp(zip[1], person), v = await version(app.id, u.searchParams.get('version') || app.stand?.version);
          if (!v) throw new Halt('Diese Version gibt es nicht.', 404);
          return antwort.writeHead(200, { 'Content-Type': 'application/zip' }).end(alsZip(entpacke(v.paket)));
        }
        for (const w of wege) {
          const m = w.methode === anfrage.method && w.muster.exec(pfad);
          if (m) return json(200, await w.fn({ ...m.groups, person, werte: anfrage.method === 'GET' ? {} : JSON.parse(await lies(anfrage, 100_000) || '{}') }));
        }
      }
      throw new Halt('Nicht gefunden.', 404);
    } catch (e) {
      const status = e instanceof Halt || e instanceof Regel || e instanceof Abgeloest ? e.status : e instanceof SyntaxError ? 400 : 500;
      if (status === 500) console.error(pfad.replace(/\/vorschau\/[\w-]+/, '/vorschau/…'), e);
      if (antwort.headersSent) return antwort.end();
      const text = status === 500 ? 'Da ist bei Ownrun etwas schiefgegangen.' : e.message;
      json(status, pfad.startsWith('/modell/') ? { type: 'error', error: { type: status === 402 ? 'billing_error' : 'invalid_request_error', message: text } } : { fehler: text });
    }
  });
  server.on('upgrade', async (anfrage, sockel, kopf) => {
    try {
      if (anfrage.url !== '/werkstatt/tunnel') throw 0;
      const l = await lauf.wer(traeger(anfrage), 'vorschau');
      vorschau.verbinde(anfrage, sockel, kopf, l, () => void lauf.schliesse(l.id).catch(() => {}));
    } catch { sockel.end('HTTP/1.1 401 Unauthorized\r\n\r\n'); }
  });
  await new Promise(f => server.listen(Number(env.PORT) || 8080, lokal ? '127.0.0.1' : '0.0.0.0', f));
  return { server, db, schliesse: async () => { clearInterval(wache); server.close(); server.closeAllConnections(); await db.schliesse(); } };
}

if (import.meta.main) {
  const o = await starte(process.env);
  console.log('Ownrun bereit');
  for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => o.schliesse().finally(() => process.exit(0)));
}
