// Login. Menschen melden sich mit ihrem Firmenkonto an, Ownrun bestätigt nur, wer da ist.
// Die Sitzung liegt danach in der Datenbank der App.
import { createHash, createPublicKey, randomBytes, verify } from 'node:crypto';

const hash = t => createHash('sha256').update(t).digest('base64url');
const STUNDEN = 12;

const cookies = anfrage => Object.fromEntries((anfrage.headers.cookie || '').split(';').map(t => t.trim().split('=')).filter(t => t.length === 2));
const cookie = (name, wert, sekunden) => `${name}=${wert}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${sekunden}`;

export function anmeldung(daten, env) {
  if (env.OWNRUN_ANMELDUNG === 'vorschau') {
    return { wer: async () => ({ mail: 'du@vorschau', name: 'Du' }), behandle: async () => false };
  }
  const { OWNRUN_ANMELDUNG: ownrun, OWNRUN_APP: app, OWNRUN_PRUEFSCHLUESSEL: jwk } = env;
  if (!/^https?:\/\//.test(ownrun || '') || !app || !jwk) throw new Error('Der Login ist nicht eingerichtet.');
  const schluessel = createPublicKey({ key: JSON.parse(jwk), format: 'jwk' });

  function pruefeTicket(ticket, nonce) {
    const [kopf, inhalt, unterschrift] = String(ticket).split('.');
    if (!unterschrift || !nonce) return null;
    const echt = verify('sha256', Buffer.from(`${kopf}.${inhalt}`), { key: schluessel, dsaEncoding: 'ieee-p1363' }, Buffer.from(unterschrift, 'base64url'));
    if (!echt) return null;
    const t = JSON.parse(Buffer.from(inhalt, 'base64url'));
    const passt = t.iss === 'ownrun' && t.aud === app && t.nonce === hash(nonce) && t.exp * 1000 > Date.now();
    return passt ? t : null;
  }

  return {
    async wer(anfrage) {
      const s = cookies(anfrage).ownrun_sitzung;
      if (!s) return null;
      const [z] = await daten.intern(q => q('SELECT mail, name FROM ownrun.sitzung WHERE schluessel = $1 AND ablauf > now()', [hash(s)]));
      return z || null;
    },
    async behandle(anfrage, antwort, pfad, koerper) {
      if (pfad === '/ownrun/anmelden') {
        const nonce = randomBytes(32).toString('base64url');
        const ziel = new URL(ownrun);
        ziel.searchParams.set('eintritt', app);
        ziel.searchParams.set('nonce', hash(nonce));
        antwort.writeHead(302, { Location: ziel.href, 'Set-Cookie': cookie('ownrun_nonce', nonce, 600), 'Cache-Control': 'no-store' }).end();
        return true;
      }
      if (pfad === '/ownrun/fertig' && anfrage.method === 'GET') {
        antwort.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
          .end('<!doctype html><html lang="de"><meta charset="utf-8"><title>Anmelden</title><p id="t">Einen Moment.</p><script src="fertig.js"></script></html>');
        return true;
      }
      if (pfad === '/ownrun/fertig.js') {
        antwort.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' }).end(`
const t = location.hash.slice(1); history.replaceState(null, '', location.pathname);
fetch('fertig', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ticket: t }) })
  .then(r => { if (!r.ok) throw 0; location.replace('../'); })
  .catch(() => { document.getElementById('t').innerHTML = 'Das hat nicht geklappt. <a href="anmelden">Noch einmal anmelden</a>'; });`);
        return true;
      }
      if (pfad === '/ownrun/fertig' && anfrage.method === 'POST') {
        const t = pruefeTicket(koerper?.ticket, cookies(anfrage).ownrun_nonce);
        if (!t) { antwort.writeHead(401).end(); return true; }
        const s = randomBytes(32).toString('base64url');
        await daten.intern(async q => {
          await q('DELETE FROM ownrun.sitzung WHERE ablauf < now()');
          await q(`INSERT INTO ownrun.sitzung VALUES ($1, $2, $3, now() + interval '${STUNDEN} hours')`, [hash(s), t.mail, t.name]);
        });
        antwort.writeHead(204, { 'Set-Cookie': [cookie('ownrun_sitzung', s, STUNDEN * 3600), cookie('ownrun_nonce', '', 0)] }).end();
        return true;
      }
      if (pfad === '/ownrun/abmelden' && anfrage.method === 'POST') {
        const s = cookies(anfrage).ownrun_sitzung;
        if (s) await daten.intern(q => q('DELETE FROM ownrun.sitzung WHERE schluessel = $1', [hash(s)]));
        antwort.writeHead(204, { 'Set-Cookie': cookie('ownrun_sitzung', '', 0) }).end();
        return true;
      }
      return false;
    }
  };
}
