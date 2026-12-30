// Prüfstand. Läuft getrennt vom Coding-Agenten in einem frischen Container.
// Was geprüft wird, steht in dem Beispiel, das der Mensch bestätigt hat. Der Agent kann es nicht ändern.
import { spawn } from 'node:child_process';
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { cp, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCHAUER, alsNutzer, fuelle, lege, starte } from './start.js';

const VERBOTEN = [
  [/\bimport\s*\(|\brequire\s*\(|\bfrom\s*['"](?!\.\/)|\bimport\s*['"](?!\.\/)/, 'lädt fremde Bausteine. Erlaubt sind nur eigene Dateien wie „./regeln.js“'],
  [/\b(process|globalThis|global|eval|Function|WebAssembly|Buffer)\b|\bconstructor\b|import\.meta/, 'greift auf den Rechner zu'],
  [/\bfetch\s*\(|\bWebSocket\b|\bXMLHttpRequest\b/, 'ruft fremde Adressen auf'],
  [/\b(drop|truncate|alter|grant|revoke)\s+(table|schema|role|column|database|all|index)\b|\bdelete\s+from\b|\b(set|reset)\s+(local\s+)?role\b|\bownrun\./i, 'löscht Daten oder ändert den Aufbau der Datenbank']
];
const VERBOTEN_SEITE = [
  [/\b(localStorage|sessionStorage|indexedDB)\b|document\.cookie/, 'speichert Daten im Browser'],
  [/(src|href)\s*=\s*["'](https?:)?\/\/|@import|url\(\s*['"]?(https?:)?\/\/|\bfrom\s*['"]https?:/, 'lädt Inhalte von fremden Adressen'],
  [/fetch\(\s*[`'"]\/|(src|href)\s*=\s*["']\/(?!\/)/, 'nutzt eine Adresse mit führendem Schrägstrich. Schreib „api/…“ statt „/api/…“'],
  [/\beval\s*\(|new\s+Function\b/, 'führt Text als Code aus']
];
const ohneKommentare = t => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');

function pruefeCode(dateien) {
  const f = [];
  for (const [n, roh] of Object.entries(dateien)) {
    if (!n.startsWith('app/') || !/\.(js|html|css)$/.test(n)) continue;
    const t = n.endsWith('.css') ? roh : ohneKommentare(roh);
    for (const [muster, text] of n.startsWith('app/oberflaeche/') ? VERBOTEN_SEITE : VERBOTEN) { const m = t.match(muster); if (m) f.push(`${n} ${text} (gefunden: „${m[0].trim()}“).`); }
  }
  return f;
}

// ---------- Beispiele ----------
const wertAus = (def, feld, roh, namen) => {
  const typ = feld.endsWith('_text') ? 'text' : def.felder[feld]?.typ;
  if (roh.startsWith('$')) return namen[roh.slice(1)];
  if (roh === '') return null;
  if (typ === 'zahl' || typ === 'geld') return Number(roh);
  if (typ === 'ja_nein') return roh === 'true';
  return roh;
};
const gleich = (ist, soll) => typeof soll === 'number' && ist !== null && ist !== '' ? Math.abs(Number(ist) - soll) < 0.005 : soll === null ? ist === null || ist === undefined || ist === '' : soll === false ? !ist : ist === soll;
const zeig = w => w === null || w === undefined ? 'leer' : `„${w}“`;

/** Führt die bestätigten Schritte aus. Gibt den ersten Fehler zurück, sonst null. „sichtbar“ prüft später der Browser. */
async function spiele(app, vertrag, beispiel, sichtbar) {
  const namen = {};
  for (const [i, x] of beispiel.schritte.entries()) {
    const def = vertrag.sammlungen[x.sammlung], wo = `Schritt ${i + 1}`;
    const werte = Object.fromEntries(x.werte.map(({ feld, wert }) => [feld, wertAus(def, feld, wert, namen)]));
    const titel = f => def.felder[f]?.titel || f;
    if (x.tu === 'anlegen') {
      const r = await app.ruf('POST', '/api/' + x.sammlung, werte);
      if (!r.ok) return `${wo}: „${def.einzahl}“ ließ sich nicht anlegen: ${r.werte?.fehler || 'Status ' + r.status}`;
      namen[x.eintrag] = r.werte.id;
    } else if (x.tu === 'aendern') {
      const r = await app.ruf('PUT', `/api/${x.sammlung}/${namen[x.eintrag]}`, werte);
      if (!r.ok) return `${wo}: „${def.einzahl}“ ließ sich nicht ändern: ${r.werte?.fehler || 'Status ' + r.status}`;
    } else if (x.tu === 'erwarte') {
      const r = await app.ruf('GET', `/api/${x.sammlung}/${namen[x.eintrag]}`);
      if (!r.ok) return `${wo}: Der Eintrag ist nicht da.`;
      for (const [f, soll] of Object.entries(werte)) if (!gleich(r.werte[f], soll)) return `${wo}: „${titel(f)}“ (${x.sammlung}.${f}) ist ${zeig(r.werte[f])}, erwartet war ${zeig(soll)}.`;
    } else if (x.tu === 'anzahl') {
      const r = await app.ruf('GET', '/api/' + x.sammlung);
      if (!r.ok) return `${wo}: Die Liste „${def.titel}“ lädt nicht.`;
      const n = r.werte.eintraege.filter(e => Object.entries(werte).every(([f, soll]) => gleich(e[f], soll))).length;
      if (n !== x.zahl) return `${wo}: ${n} Einträge in „${def.titel}“ passen, erwartet waren ${x.zahl}.`;
    } else if (x.tu === 'abgelehnt') {
      const r = await app.ruf('POST', '/api/' + x.sammlung, werte);
      if (r.ok) return `${wo}: Das hätte die App ablehnen müssen.`;
      if (r.status !== 422) return `${wo}: Die App lehnt nicht sauber ab, sondern meldet einen Fehler (Status ${r.status}).`;
    } else if (x.tu === 'sichtbar') sichtbar.push({ sammlung: x.sammlung, text: x.text });
  }
  return null;
}

/** Öffnet die Seiten in einem echten Browser, als eigener Nutzer in einem eigenen Programm. */
export function schaue(auftrag) {
  return new Promise((fertig, x) => {
    const kind = spawn(process.execPath, [fileURLToPath(new URL('./schauen.js', import.meta.url))], {
      stdio: ['pipe', 'pipe', 'pipe'], ...alsNutzer(SCHAUER),
      env: { PATH: process.env.PATH, HOME: '/tmp', TMPDIR: '/tmp', ...(process.env.PLAYWRIGHT_BROWSERS_PATH && { PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH }) }
    });
    let aus = '', fehl = '';
    kind.stdout.on('data', d => { aus += d; }); kind.stderr.on('data', d => { fehl = (fehl + d).slice(-2000); });
    const uhr = setTimeout(() => kind.kill('SIGKILL'), 120_000);
    kind.once('error', x);
    kind.once('close', () => { clearTimeout(uhr); try { fertig(JSON.parse(aus)); } catch { x(new Error('Der Browser der Prüfung ist ausgefallen: ' + fehl)); } });
    kind.stdin.end(JSON.stringify(auftrag));
  });
}

/** Meldet sich mit einem selbst unterschriebenen Ausweis an, genau wie später über Ownrun. */
async function pruefeLogin(ordner) {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' }), { x, y } = publicKey.export({ format: 'jwk' });
  const app = await starte({ ordner, login: { OWNRUN_ANMELDUNG: 'https://ownrun.test', OWNRUN_APP: 'probe', OWNRUN_PRUEFSCHLUESSEL: JSON.stringify({ kty: 'EC', crv: 'P-256', x, y }) } });
  try {
    const name = Object.keys(JSON.parse((await import('node:fs')).readFileSync(join(ordner, 'app/app.json'), 'utf8')).sammlungen)[0];
    for (const p of ['/api/_app', '/api/' + name]) if ((await app.ruf('GET', p)).status !== 401) return `Ohne Anmeldung ist ${p} offen.`;
    if ((await app.ruf('POST', '/api/' + name, {})).status !== 401) return 'Ohne Anmeldung lässt sich etwas anlegen.';
    if ((await app.ruf('GET', '/')).status !== 302) return 'Ohne Anmeldung öffnet sich die Seite.';
    const b = w => Buffer.from(JSON.stringify(w)).toString('base64url');
    const ausweis = (nonce, aud = 'probe') => { const t = `${b({ alg: 'ES256' })}.${b({ iss: 'ownrun', aud, nonce, mail: 'a@example.org', name: 'A', exp: Date.now() / 1000 + 60 })}`; return `${t}.${sign('sha256', Buffer.from(t), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`; };
    const start = await app.ruf('GET', '/ownrun/anmelden'), keks = start.kopf.getSetCookie()[0].split(';')[0], nonce = new URL(start.kopf.get('location')).searchParams.get('nonce');
    for (const falsch of [ausweis(createHash('sha256').update(randomBytes(9)).digest('base64url')), ausweis(nonce, 'andere')]) if ((await app.ruf('POST', '/ownrun/fertig', { ticket: falsch }, { cookie: keks })).status !== 401) return 'Ein falscher Ausweis wird angenommen.';
    const rein = await app.ruf('POST', '/ownrun/fertig', { ticket: ausweis(nonce) }, { cookie: keks });
    if (rein.status !== 204) return 'Die Anmeldung klappt nicht.';
    const sitzung = rein.kopf.getSetCookie()[0].split(';')[0];
    return (await app.ruf('GET', '/api/_app', null, { cookie: sitzung })).ok ? null : 'Nach der Anmeldung kommt man nicht rein.';
  } finally { await app.stopp(); }
}

const alleDaten = async (app, sammlungen) => Object.fromEntries(await Promise.all(sammlungen.map(async s => { const r = await app.ruf('GET', '/api/' + s); if (!r.ok) throw new Error(`Die Liste „${s}“ lädt nicht mehr: ${r.werte?.fehler || r.status}`); return [s, r.werte.eintraege]; })));
function vergleiche(vorher, nachher, felder) {
  for (const [s, liste] of Object.entries(vorher)) for (const e of liste) {
    const n = nachher[s]?.find(x => x.id === e.id);
    if (!n) return `Ein Eintrag aus „${s}“ fehlt danach.`;
    for (const f of felder[s]) if (JSON.stringify(e[f]) !== JSON.stringify(n[f])) return `„${s}.${f}“ hat sich verändert: vorher ${zeig(e[f])}, danach ${zeig(n[f])}.`;
  }
  return null;
}
const gespeichert = v => Object.fromEntries(Object.entries(v.sammlungen).map(([s, d]) => [s, Object.entries(d.felder).filter(([, x]) => !x.berechnet).map(([f]) => f)]));

/** Alte Version mit Daten → neue Version → wieder alte Version. Nichts darf fehlen. */
async function pruefeDaten(neuOrdner, vertrag, ordner, dateien, vorher) {
  const daten = join(ordner, 'daten'), altOrdner = vorher ? join(ordner, 'alt') : neuOrdner, alt = vorher || { dateien, vertrag };
  if (vorher) await lege(altOrdner, vorher.dateien);
  const felderAlt = gespeichert(alt.vertrag), gemeinsam = Object.keys(alt.vertrag.sammlungen).filter(s => vertrag.sammlungen[s]);
  let app = await starte({ ordner: altOrdner, datenordner: daten }), stand;
  try { await fuelle(app, JSON.parse(alt.dateien['app/beispiele.json'] || '[]')); stand = await alleDaten(app, Object.keys(alt.vertrag.sammlungen)); } finally { await app.stopp(); }
  app = await starte({ ordner: neuOrdner, datenordner: daten });
  try {
    const nachher = await alleDaten(app, Object.keys(vertrag.sammlungen));
    const f = vergleiche(Object.fromEntries(gemeinsam.map(s => [s, stand[s]])), nachher, Object.fromEntries(gemeinsam.map(s => [s, felderAlt[s].filter(x => vertrag.sammlungen[s].felder[x])])));
    if (f) return 'Beim Wechsel auf die neue Version: ' + f;
    await fuelle(app, JSON.parse(dateien['app/beispiele.json'] || '[]'));
  } finally { await app.stopp(); }
  app = await starte({ ordner: altOrdner, datenordner: daten });
  try { const f = vergleiche(stand, await alleDaten(app, Object.keys(alt.vertrag.sammlungen)), felderAlt); return f && 'Zurück auf die alte Version: ' + f; } finally { await app.stopp(); }
}

async function pruefeLoeschen(app, vertrag) {
  for (const s of Object.keys(vertrag.sammlungen)) {
    const [e] = (await app.ruf('GET', '/api/' + s)).werte?.eintraege || [];
    if (!e) continue;
    if (!(await app.ruf('DELETE', `/api/${s}/${e.id}`)).ok) return `Löschen klappt in „${s}“ nicht.`;
    if ((await app.ruf('GET', `/api/${s}/${e.id}`)).status !== 404) return `Gelöschtes ist in „${s}“ noch da.`;
    if (!(await app.ruf('POST', `/api/${s}/${e.id}/wiederherstellen`, {})).ok) return `Gelöschtes lässt sich in „${s}“ nicht zurückholen.`;
  }
  return null;
}

/** @returns {Promise<{name, ok, text}[]>} Sätze für Menschen. Alles muss ok sein. */
export async function pruefe({ dateien, vertrag, vorher, ordner, melde = () => {}, version }) {
  const punkte = [], neu = join(ordner, 'neu');
  const punkt = async (name, fn) => { let text; try { text = await fn(); } catch (e) { text = e.message; } punkte.push({ name, ok: !text, text: text || '' }); return !text; };
  await lege(neu, dateien);

  await punkt('Der Code enthält nur, was erlaubt ist', () => {
    const f = pruefeCode(dateien), app = JSON.parse(dateien['app/app.json']);
    if (JSON.stringify(app.sammlungen) !== JSON.stringify(vertrag.sammlungen)) f.push('app/app.json weicht von dem ab, was bestätigt wurde.');
    return f.join('\n') || null;
  });
  if (!punkte[0].ok) return punkte; // Verbotener Code wird gar nicht erst gestartet.

  melde('Startet die App und spielt die Beispiele durch');
  let app; const sichtbar = [];
  const laeuft = await punkt('Die App startet mit Beispieldaten', async () => { app = await starte({ ordner: neu, version }); await fuelle(app, JSON.parse(dateien['app/beispiele.json'] || '[]')); });
  if (!laeuft) { await app?.stopp(); return punkte; }
  try {
    for (const b of vertrag.beispiele) await punkt(b.beispiel, () => spiele(app, vertrag, b, sichtbar));
    await punkt('Gelöschtes lässt sich zurückholen', () => pruefeLoeschen(app, vertrag));
    melde('Öffnet jede Seite auf Computer und Handy');
    await punkt('Alle Seiten öffnen sich, am Computer und am Handy', async () => (await schaue({ url: app.url, sammlungen: Object.keys(vertrag.sammlungen), sichtbar })).join('\n') || null);
    await punkt('Im Betrieb gab es keine Fehler', () => /\bat .+:\d+:\d+/.test(app.ausgabe()) ? 'Fehler im Betrieb:\n' + app.ausgabe().slice(-1200) : null);
  } finally { await app.stopp(); }
  melde('Prüft Login und Daten');
  await punkt('Ohne Login kommt niemand rein', () => pruefeLogin(neu));
  await punkt(vorher ? 'Deine Daten bleiben erhalten, auch wenn du zur alten Version zurückgehst' : 'Daten bleiben nach einem Neustart erhalten', () => pruefeDaten(neu, vertrag, ordner, dateien, vorher));
  return punkte;
}
