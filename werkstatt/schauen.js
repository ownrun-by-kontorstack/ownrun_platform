// Der Browser der Prüfung. Bekommt über die Eingabe, was er öffnen soll, und schreibt zurück, was nicht stimmt.
import { chromium } from 'playwright';

const teile = []; for await (const t of process.stdin) teile.push(t);
const { url, sammlungen, sichtbar } = JSON.parse(Buffer.concat(teile));
const fehler = new Set();
const browser = await chromium.launch({ chromiumSandbox: false });
try {
  await Promise.all([['Computer', 1360, 860], ['Handy', 360, 740]].map(async ([groesse, width, height]) => {
    const kontext = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' });
    await kontext.route('**/*', r => new URL(r.request().url()).origin === url ? r.continue() : (fehler.add('Die Seite ruft eine fremde Adresse auf: ' + new URL(r.request().url()).host), r.abort()));
    const seite = await kontext.newPage();
    seite.setDefaultTimeout(10_000);
    let wo = 'Start';
    seite.on('pageerror', e => fehler.add(`${wo} (${groesse}): Skriptfehler: ${e.message.split('\n')[0]}`));
    seite.on('response', r => { if (r.status() >= 400 && !r.url().endsWith('favicon.ico')) fehler.add(`${wo} (${groesse}): ${new URL(r.url()).pathname} meldet ${r.status()}`); });
    for (const s of sammlungen) {
      wo = s;
      try {
        await seite.goto(`${url}/#${s}`); await seite.reload();
        await seite.waitForSelector('body[data-bereit="ja"]');
        const text = await seite.evaluate(() => document.body.innerText);
        if (text.trim().length < 10) fehler.add(`${wo} (${groesse}): Die Seite ist leer.`);
        for (const x of sichtbar.filter(x => x.sammlung === s)) if (!text.toLowerCase().includes(x.text.toLowerCase())) fehler.add(`${wo} (${groesse}): „${x.text}“ ist nicht zu sehen.`);
        const raus = await seite.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        if (raus > 1) fehler.add(`${wo} (${groesse}): Die Seite ragt ${raus} Pixel über den Rand.`);
      } catch (e) { fehler.add(`${wo} (${groesse}): ${e.message.split('\n')[0]}. Setzt die Seite am Ende document.body.dataset.bereit = 'ja'?`); }
    }
    await kontext.close();
  }));
} finally { await browser.close(); }
process.stdout.write(JSON.stringify([...fehler]));
