// Prüft die echte Adresse nach dem Hochladen: URL=https://... node tests/online.mjs
// Weiter als bis zur Anmeldung kommt die Pipeline nicht. Sie hat absichtlich kein Konto.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const URL_ = process.env.URL.replace(/\/$/, ''), { server, clientId } = await (await fetch(URL_ + '/einstellungen.json')).json(), fehler = [];
assert.ok(server?.startsWith('https://') && clientId, 'Einstellungen fehlen');
for (const [methode, pfad] of [['GET', '/ich'], ['GET', '/apps'], ['POST', '/apps']]) assert.equal((await fetch(server + '/api/v1' + pfad, { method: methode, ...(methode === 'POST' && { body: '{}' }) })).status, 401, pfad + ' ist ohne Anmeldung offen');
assert.equal((await fetch(server + '/api/v1/apps', { headers: { authorization: 'Bearer lokal:lucas' } })).status, 401, 'Die lokale Anmeldung gilt auch online');
assert.equal((await fetch(server + '/modell/v1/messages', { method: 'POST', body: '{}' })).status, 401, 'Das Sprachmodell ist offen');
const browser = await chromium.launch();
for (const [groesse, width, height] of [['Computer', 1360, 860], ['Tablet', 720, 900], ['Handy', 360, 740]]) {
  const s = await browser.newPage({ viewport: { width, height } });
  s.on('pageerror', e => fehler.push(`${groesse}: ${e.message}`)); s.on('console', m => m.type() === 'error' && fehler.push(`${groesse}: ${m.text()}`));
  await s.goto(URL_); const knopf = s.getByRole('button', { name: 'Mit Microsoft anmelden' }); await knopf.waitFor();
  if (await s.evaluate(() => document.documentElement.scrollWidth > innerWidth)) fehler.push(groesse + ': ragt über den Rand');
  if (groesse === 'Computer') { await knopf.click(); await s.waitForURL(/login\.microsoftonline\.com/); assert.equal(new URL(s.url()).searchParams.get('client_id'), clientId); if (/AADSTS\d+/.test(await s.textContent('body'))) fehler.push('Microsoft lehnt die Anmeldung ab: ' + (await s.textContent('body')).match(/AADSTS\d+/)[0]); }
}
await browser.close(); assert.deepEqual(fehler, []); console.log('Online geprüft: ' + URL_);
