// Die sechs Schritte der Abnahme, so wie ein Mensch sie geht: im Browser, ohne Terminal.
// Lokal sind nur Sprachmodell und Azure nachgestellt. Coding-Agent, Prüfstand, Vorschau, Login und die App selbst laufen echt.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { lokal } from './lokal/start.mjs';

const BILDER = process.env.BILDER; if (BILDER) await mkdir(BILDER, { recursive: true });
const o = await lokal({ port: 4480 }), browser = await chromium.launch(), beginn = Date.now();
const fehler = [], kontext = await browser.newContext({ viewport: { width: 1360, height: 860 }, reducedMotion: 'reduce' }), s = await kontext.newPage();
s.setDefaultTimeout(25_000);
const DAUERT = { timeout: 120_000 }; // Bauen und Online stellen, auch auf einem langsamen Rechner
s.on('pageerror', e => fehler.push('Skriptfehler: ' + e.message));
s.on('console', m => { if (m.type() === 'error' && !/status of (401|409)/.test(m.text())) fehler.push('Konsole: ' + m.text()); });
// Derselbe Mail-Test wie beim Prototyp, auf jedem Bildschirm in drei Größen. „Azure“ ist hier erlaubt: Der Mensch verbindet ja seins.
const FACHWORT = /deploy|container|server|backup|rollback|token|\bAPI\b|secret|domain|\blogs?\b|update|repositor|commit|\bbuild|hosting|cloud|zertifikat|administr|laufzeit|auslieferung|konfigur|instanz|datenbank|authenti|prompt/i;
const GROESSEN = [['Handy', 360, 740], ['Tablet', 720, 900], ['Computer', 1360, 860]];
const bild = async n => {
  for (const [groesse, width, height] of GROESSEN) {
    await s.setViewportSize({ width, height });
    const b = await s.evaluate(() => {
      const wurzel = document.querySelector('dialog[open]') || document.querySelector('#inhalt'), da = e => e.checkVisibility();
      return { gruen: [...wurzel.querySelectorAll('.haupt')].filter(da).length, text: wurzel.innerText, breite: Math.max(document.documentElement.scrollWidth - innerWidth, wurzel.scrollWidth - wurzel.clientWidth),
        klein: [...wurzel.querySelectorAll('button, a, summary')].filter(da).filter(e => e.getBoundingClientRect().height < 44 && !e.closest('p')).map(e => e.textContent.trim()) };
    });
    const wort = b.text.match(FACHWORT);
    if (b.gruen > 1) fehler.push(`${n} (${groesse}): ${b.gruen} grüne Knöpfe`);
    if (b.breite > 0) fehler.push(`${n} (${groesse}): ragt ${b.breite} Pixel raus`);
    if (b.klein.length) fehler.push(`${n} (${groesse}): zu kleine Knöpfe: ${b.klein.join(', ')}`);
    if (wort) fehler.push(`${n} (${groesse}): Fachwort „${wort[0]}“`);
    if (BILDER && groesse !== 'Tablet') await s.screenshot({ path: `${BILDER}/${n}${groesse === 'Handy' ? '-handy' : ''}.png` });
  }
};
const sage = t => console.log(`${((Date.now() - beginn) / 1000).toFixed(0).padStart(3)} s  ${t}`);
const klick = t => s.getByRole('button', { name: t, exact: true }).click();
const api = async (m, p, w, wer = 'lucas') => { const r = await fetch(o.adresse + '/api/v1' + p, { method: m, headers: { authorization: 'Bearer lokal:' + wer }, body: w && JSON.stringify(w) }); return { status: r.status, ...await r.json() }; };
const id = () => s.url().split('/').pop();

try {
  await s.goto(o.url);
  await klick('Mit Microsoft anmelden');

  // 1. Wunsch
  await s.fill('#wunsch', 'Bau mir ein CRM mit Kontakten, Firmen und Deals.'); await bild('1-wunsch');
  await klick('Los geht’s');
  // 2. Verstanden: Regel und Beispiel
  await s.getByText('So habe ich dich verstanden').waitFor();
  assert.match(await s.textContent('.antwort'), /Jeder Kontakt und jeder Deal gehört zu einer Firma[\s\S]*Zum Beispiel[\s\S]*Nordlicht/); await bild('2-verstanden');
  const erste = id();
  for (const ziel of ['bestaetigen', 'vorschau']) assert.equal((await api('POST', `/aenderungen/${erste}/${ziel}`, {})).status, 409, 'Station übersprungen: ' + ziel);
  assert.equal((await api('GET', `/aenderungen/${erste}`, null, 'anna')).status, 404, 'Fremde sehen die Änderung');
  await klick('Stimmt so'); sage('1 und 2: Wunsch verstanden und bestätigt');

  // 3. Vorschau und Verbesserung per Prompt
  const rahmen = s.frameLocator('iframe');
  await rahmen.getByText('Bäckerei Sonne').first().waitFor(DAUERT); await bild('3-vorschau');
  await rahmen.getByRole('button', { name: 'Firma anlegen' }).click(); await rahmen.locator('#f-name').fill('Vorschau AG'); await rahmen.getByRole('button', { name: 'Speichern' }).click();
  await rahmen.getByText('Vorschau AG').waitFor();
  await s.fill('#wunsch', 'Zeig bei Firmen den offenen Umsatz.'); await klick('Ändern');
  await klick('Stimmt so');
  await rahmen.locator('td[data-titel="Offene Deals"]').first().waitFor(DAUERT); const zweite = id(); assert.notEqual(zweite, erste);
  const verlauf = (await o.db.frage('SELECT was FROM ereignis WHERE aenderung = $1 ORDER BY id', [zweite])).map(z => z.was);
  assert.deepEqual(verlauf, ['gewuenscht', 'verstanden', 'gebaut', 'rot', 'gebaut', 'geprueft'], 'Roter Test hätte zurück zum Bauen führen müssen'); await bild('3-verbessert');
  sage('3: Vorschau gesehen, per Prompt verbessert, ein roter Test wurde aufgehalten');

  // 4. Online stellen im eigenen Azure
  await s.getByRole('link', { name: 'Online stellen' }).click();
  // Zwei Abos heißen gleich: Man muss sie unterscheiden können, und ohne Wahl geht nichts online.
  await s.getByText('Kennung beginnt mit abo-2').waitFor(); assert.ok(await s.getByRole('button', { name: 'Online stellen' }).isDisabled());
  await s.getByText('Kennung beginnt mit abo-1').click(); await bild('4-online-stellen'); await klick('Online stellen');
  await s.getByText('CRM läuft.').waitFor(DAUERT); await bild('4-laeuft');
  const adresse = await s.getByRole('link', { name: 'App öffnen' }).getAttribute('href');
  assert.equal((await fetch(adresse + '/api/firmen')).status, 401, 'Die App ist ohne Login offen');
  const crm = await kontext.newPage(); crm.setDefaultTimeout(20_000); crm.on('pageerror', e => fehler.push('CRM: ' + e.message));
  await crm.goto(adresse); await crm.getByRole('button', { name: 'Mit Microsoft anmelden' }).click(); await crm.getByRole('button', { name: 'Firma anlegen' }).waitFor();
  assert.equal(await crm.textContent('#person'), 'lucas'); sage('4: CRM läuft unter eigener Adresse, Login geht');
  // Anna darf nicht rein.
  const anna = await browser.newContext(), an = await anna.newPage(); await an.addInitScript(() => { if (location.port === '4480') sessionStorage.setItem('lokal', 'anna'); });
  await an.goto(adresse); await an.getByText('Hier kommst du nicht rein').waitFor(); await anna.close();

  // 5. Daten anlegen, per Prompt ändern, erneut online
  await crm.getByRole('button', { name: 'Firma anlegen' }).click(); await crm.fill('#f-name', 'Echte Kundin GmbH'); await crm.getByRole('button', { name: 'Speichern' }).click(); await crm.getByText('Echte Kundin GmbH').waitFor();
  await crm.goto(adresse + '/#deals'); await crm.getByRole('button', { name: 'Deal anlegen' }).click();
  await crm.fill('#f-titel', 'Großauftrag'); await crm.fill('#f-wert', '80.000'); await crm.selectOption('#f-phase', 'Angebot'); await crm.selectOption('#f-firma', { label: 'Echte Kundin GmbH' }); await crm.getByRole('button', { name: 'Speichern' }).click(); await crm.getByText('Großauftrag').waitFor();
  await s.getByRole('link', { name: 'Zur Übersicht' }).click(); await bild('5-app');
  await s.fill('#wunsch', 'Deals ab 50.000 Euro brauchen eine Freigabe. Ab 50.000 € nur mit Freigabe gewonnen.'); await klick('Los geht’s'); await klick('Stimmt so');
  await rahmen.getByText('Bäckerei Sonne').first().waitFor(DAUERT);
  await s.getByRole('link', { name: 'Online stellen' }).click(); await klick('Online stellen'); await s.getByText('CRM läuft.').waitFor(DAUERT);
  await crm.goto(adresse + '/#deals'); await crm.reload(); await crm.getByText('Großauftrag').click(); await crm.getByRole('button', { name: 'Ändern' }).click();
  await crm.selectOption('#f-phase', 'Gewonnen'); await crm.getByRole('button', { name: 'Speichern' }).click(); await crm.getByText('braucht zuerst eine Freigabe').waitFor();
  await crm.check('#f-freigegeben'); await crm.getByRole('button', { name: 'Speichern' }).click(); await crm.locator('dd', { hasText: 'Gewonnen' }).waitFor(); await crm.goto(adresse + '/#firmen'); await crm.locator('a.name', { hasText: 'Echte Kundin GmbH' }).waitFor();
  sage('5: Daten angelegt, per Prompt geändert, erneut online, Daten noch da');

  // 6. Zurück ohne Datenverlust
  await s.getByRole('link', { name: 'Zur Übersicht' }).click(); await klick('Zurück'); await bild('6-zurueck'); await klick('Zurückgehen');
  await s.getByText('Die alte Version ist wieder da').waitFor(DAUERT);
  await crm.goto(adresse + '/#deals'); await crm.reload(); await crm.getByText('Großauftrag').click(); await crm.locator('dd', { hasText: '80.000' }).waitFor();
  assert.equal(await crm.getByText('Freigegeben').count(), 0, 'Es läuft noch die neue Version');
  await s.getByRole('link', { name: 'Zur Übersicht' }).click(); await s.getByText('Zur alten Version zurück').first().waitFor(); await bild('6-akte');
  // Und wieder vor: Auch was in der Zwischenzeit nicht zu sehen war, ist noch da.
  await klick('Zurück'); await klick('Zurückgehen'); await s.getByText('läuft.', { exact: false }).first().waitFor(); await crm.reload(); await crm.locator('dt', { hasText: 'Freigegeben' }).waitFor(); assert.match(await crm.textContent('dl'), /Freigegeben\s*Ja/);
  sage('6: Zurück auf die vorige Version und wieder vor, alle Daten da');

  // Der Agent kam nicht aus seinem Ordner und bekam nur seinen Einmal-Schlüssel.
  const antworten = o.modell.protokoll.flatMap(p => p.antworten);
  assert(antworten.some(t => /Nur Dateien im Arbeitsordner/.test(t)) && antworten.some(t => /Diese Datei steht fest/.test(t)) && !antworten.some(t => /localhost/.test(t)), 'Die Wache hat nicht gegriffen');
  assert.deepEqual(fehler, []);
  console.log('Durchstich bestanden: alle sechs Schritte.');
} catch (e) { console.error(e, fehler, '\nSeite:', s.url(), (await s.textContent('body').catch(() => '')).slice(0, 1200), '\nBericht:', JSON.stringify((await o.db.frage('SELECT status, fehler, bericht FROM aenderung ORDER BY erstellt DESC LIMIT 1').catch(() => []))[0])?.slice(0, 4000)); await bild('fehler'); process.exitCode = 1; } finally { await browser.close(); await o.stopp(); process.exit(); }
