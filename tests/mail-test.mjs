// Der automatische Teil des Mail-Tests: Ein Browser erledigt jede Aufgabe auf drei Bildschirmgrößen.
// Geprüft wird: Handgriffe, höchstens ein grüner Knopf, keine Fachwörter, nichts ragt raus, Knöpfe groß genug.
// Lokal: npm test. Gegen die echte Adresse: URL=https://... npm test
import { chromium } from 'playwright';

const BASIS = process.env.URL || new URL('../prototyp/index.html', import.meta.url).href;
const FACHWORT = /deploy|container|server|backup|rollback|token|\bAPI\b|secret|domain|\blogs?\b|update|repositor|commit|build|hosting|cloud|azure|zertifikat|administr|laufzeit|auslieferung|konfigur|instanz|datenbank|authenti/i;
const GROESSEN = [['Computer', 1360, 860], ['Tablet', 720, 900], ['Handy', 360, 740]];

// Name, Situation, erwartete Handgriffe, davon außerhalb von Ownrun, Schritte, danach sichtbar
const AUFGABEN = [
  ['Erste App online bringen', 'Erster Tag', 8, 2, ['text=App online bringen', 'text=Mit Claude', 'text=Satz kopieren', 'form >> text=Weiter', 'text=Mit deinem Mail-Konto', '.riese'], 'text=Reisekosten läuft.'],
  ['Weitere App online bringen', 'Normal', 4, 0, ['text=Einschalten', 'form >> text=Weiter', 'text=Schon verbunden', '.riese'], 'text=Reisekosten läuft.'],
  ['Neue Version veröffentlichen', 'Normal', 1, 0, ['text=Veröffentlichen'], 'text=Urlaubsplaner: Die neue Version ist online.'],
  ['App ausschalten', 'Normal', 2, 0, ['.liste .sw', 'dialog >> .haupt'], 'text=1 App ist online, 2 sind aus'],
  ['App wieder einschalten', 'Normal', 1, 0, ['.liste .sw >> nth=2'], 'text=3 Apps sind online'],
  ['Festlegen, wer rein darf', 'Normal', 4, 0, ['.liste .name', 'text=Ändern', 'dialog >> text=Nur ich', 'dialog >> text=Speichern'], 'text=Gespeichert.'],
  ['Zur alten Version zurück', 'Normal', 4, 0, ['.liste .name', 'text=Etwas stimmt nicht', 'text=Die App geht nicht richtig', 'dialog >> text=Zurückholen'], 'text=Eine ältere, vom 2. Dezember'],
  ['Daten von gestern holen', 'Normal', 4, 0, ['.liste .name', 'text=Etwas stimmt nicht', 'text=Daten fehlen', 'dialog >> text=Zurückholen'], 'text=ist zurück.'],
  ['Mail-Konto neu anmelden', 'Störung', 3, 1, ['text=Neu anmelden', 'dialog >> .haupt'], 'text=Alles läuft.'],
  ['Fehler von der KI beheben lassen', 'Störung', 3, 1, ['text=Von deiner KI beheben lassen', 'text=Text kopieren'], 'text=wartet auf deine KI'],
  ['Person einladen', 'Normal', 3, 0, ['#menue >> text=Team', ['#einladen', 'lena.hofer@deine-firma.de'], '.an .haupt'], 'text=Lena Hofer'],
  ['Person entfernen', 'Normal', 3, 0, ['#menue >> text=Team', 'text=Entfernen', 'dialog >> .haupt'], 'text=4 Personen im Team.'],
  ['Kostenwarnung ändern', 'Normal', 4, 0, ['#menue >> text=Kosten', 'text=Ändern', ['#f-grenze', '80'], 'dialog >> text=Speichern'], 'text=Bei 80 €'],
  ['Mail-Adresse für Nachrichten ändern', 'Normal', 4, 0, ['#menue >> text=Einstellungen', 'text=Ändern', ['#f-meldungen', 'chef@deine-firma.de'], 'dialog >> text=Speichern'], 'text=chef@deine-firma.de'],
  ['Link für die IT holen', 'Normal', 3, 0, ['#menue >> text=Einstellungen', 'text=Ansehen', 'text=Link für die IT'], 'text=Link kopiert.']
];
const RUECKGAENGIG = ['Neue Version veröffentlichen', 'App ausschalten', 'Festlegen, wer rein darf', 'Zur alten Version zurück', 'Daten von gestern holen', 'Person entfernen', 'Kostenwarnung ändern'];

const bildschirm = seite => seite.evaluate(() => {
  const fenster = document.querySelector('dialog[open]'), inhalt = document.querySelector('#inhalt'), wurzel = fenster || inhalt;
  const da = e => e.getClientRects().length && !e.closest('#kitext');
  return {
    gruen: [...wurzel.querySelectorAll('.haupt')].filter(da).length,
    text: [...wurzel.querySelectorAll('*')].filter(e => da(e) && !e.children.length).map(e => e.textContent).join(' '),
    breite: Math.max(document.documentElement.scrollWidth - innerWidth, inhalt.scrollWidth - inhalt.clientWidth, fenster ? fenster.scrollWidth - fenster.clientWidth : 0),
    klein: [...wurzel.querySelectorAll('button:not(.sw), a')].filter(da).filter(e => e.getBoundingClientRect().height < 44).map(e => e.textContent.trim()),
    it: location.hash === '#it'
  };
});

const browser = await chromium.launch();
const fehler = [];
async function pruefe([groesse, width, height]) {
  const kontext = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' });
  for (const [name, situation, soll, ausserhalb, schritte, danach] of AUFGABEN) {
    const seite = await kontext.newPage();
    seite.setDefaultTimeout(10000);
    const melde = t => fehler.push(`${groesse}, ${name}: ${t}`);
    seite.on('pageerror', e => melde('Skriptfehler: ' + e.message));
    try {
      await seite.goto(BASIS);
      await seite.click(`.szenen >> text=${situation}`);
      let handgriffe = ausserhalb;
      const schauen = async wo => {
        const b = await bildschirm(seite);
        if (b.gruen > 1) melde(`${b.gruen} grüne Knöpfe (${wo})`);
        if (b.breite > 0) melde(`ragt ${b.breite} Pixel raus (${wo})`);
        if (b.klein.length) melde(`zu kleine Knöpfe: ${b.klein.join(', ')} (${wo})`);
        const wort = !b.it && b.text.match(FACHWORT);
        if (wort) melde(`Fachwort „${wort[0]}“ (${wo})`);
      };
      await schauen('Anfang');
      for (const s of schritte) {
        if (Array.isArray(s)) await seite.fill(...s); else await seite.locator(s).first().click();
        handgriffe++;
        await schauen('nach ' + (Array.isArray(s) ? s[0] : s));
      }
      if (handgriffe !== soll) melde(`${handgriffe} Handgriffe statt ${soll}`);
      await seite.locator(danach).first().waitFor();
      await schauen('Ende');
      if (RUECKGAENGIG.includes(name)) { await seite.click('#meldung button'); await seite.locator('text=Rückgängig gemacht.').waitFor(); }
    } catch (e) { melde(e.message.split('\n')[0]); }
    await seite.close();
  }
  await kontext.close();
}
await Promise.all(GROESSEN.map(pruefe));
await browser.close();
if (fehler.length) { console.error(fehler.join('\n')); process.exit(1); }
console.log(`Mail-Test bestanden: ${AUFGABEN.length} Aufgaben auf ${GROESSEN.length} Bildschirmgrößen. ${BASIS}`);
