// Vorschau: Die geprüfte Version läuft in einem eigenen Container mit Beispieldaten.
// Der Container ruft Ownrun an, nicht umgekehrt. Ownrun reicht die Seiten nur durch.
import { WebSocketServer } from 'ws';
import { neu } from './ausweise.js';

const RUHE = 10 * 60_000;

export function vorschauen({ oberflaeche }) {
  const nachId = new Map(), nachToken = new Map();
  const wss = new WebSocketServer({ noServer: true, maxPayload: 8_000_000 });

  function verbinde(anfrage, sockel, kopf, lauf, schliesse) {
    wss.handleUpgrade(anfrage, sockel, kopf, ws => {
      nachId.get(lauf.aenderung)?.ws.close();
      const v = { ws, token: neu(24), version: lauf.version, offen: new Map(), nr: 0, zuletzt: Date.now(), lebt: true };
      nachId.set(lauf.aenderung, v); nachToken.set(v.token, v);
      const puls = setInterval(() => { if (!v.lebt || Date.now() - v.zuletzt > RUHE) return ws.close(); v.lebt = false; ws.ping(); }, 30_000);
      ws.on('pong', () => { v.lebt = true; });
      ws.on('message', roh => { try { const m = JSON.parse(roh); v.offen.get(m.id)?.(m); v.offen.delete(m.id); } catch { ws.close(); } });
      ws.on('error', () => ws.close());
      ws.on('close', () => {
        clearInterval(puls); nachToken.delete(v.token); if (nachId.get(lauf.aenderung) === v) nachId.delete(lauf.aenderung);
        for (const f of v.offen.values()) f(null);
        schliesse();
      });
    });
  }

  async function reiche(anfrage, antwort, token, pfad, lies) {
    // Fremder Code: Der Browser behandelt die Seite wie eine Seite ohne Herkunft, ohne Cookies und ohne Speicher.
    const kopf = {
      'Content-Security-Policy': `sandbox allow-scripts allow-forms allow-modals; default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors ${oberflaeche}`,
      'Access-Control-Allow-Origin': '*', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store'
    };
    const v = nachToken.get(token);
    if (!v) return antwort.writeHead(410, { ...kopf, 'Content-Type': 'text/html; charset=utf-8' }).end('<!doctype html><meta charset="utf-8"><body style="font:18px system-ui;padding:40px">Diese Vorschau ist nicht mehr offen. Öffne sie in Ownrun noch einmal.');
    if (anfrage.method === 'OPTIONS') return antwort.writeHead(204, { ...kopf, 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Max-Age': '600' }).end();
    v.zuletzt = Date.now();
    const id = ++v.nr, koerper = await lies();
    const m = await new Promise(f => {
      const uhr = setTimeout(() => { v.offen.delete(id); f(null); }, 20_000);
      v.offen.set(id, x => { clearTimeout(uhr); f(x); });
      v.ws.send(JSON.stringify({ id, methode: anfrage.method, pfad, art: anfrage.headers['content-type'], koerper: koerper?.toString('base64') }));
    });
    if (!m) return antwort.writeHead(504, kopf).end();
    antwort.writeHead(m.status, { ...kopf, 'Content-Type': m.art || 'text/plain' }).end(Buffer.from(m.koerper || '', 'base64'));
  }

  return { verbinde, reiche, offen: id => { const v = nachId.get(id); return v && { version: v.version, pfad: `/vorschau/${v.token}/` }; }, beende: id => nachId.get(id)?.ws.close() };
}
