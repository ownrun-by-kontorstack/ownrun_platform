// Zeigt die geprüfte Version mit Beispieldaten. Der Container ruft Ownrun an und beantwortet Anfragen über diese Leitung.
import { join } from 'node:path';
import WebSocket from 'ws';
import { fuelle, lege, starte } from './start.js';

export async function zeige({ auftrag, ordner, server, schluessel }) {
  const da = join(ordner, 'app');
  await lege(da, auftrag.dateien);
  const app = await starte({ ordner: da, version: auftrag.version });
  await fuelle(app, JSON.parse(auftrag.dateien['app/beispiele.json'] || '[]'));
  const ws = new WebSocket(server.replace(/^http/, 'ws') + '/werkstatt/tunnel', { headers: { authorization: 'Bearer ' + schluessel }, handshakeTimeout: 20_000 });
  ws.on('message', async roh => {
    const m = JSON.parse(roh);
    let a;
    try {
      const r = await fetch(app.url + m.pfad, { method: m.methode, redirect: 'manual', headers: m.koerper ? { 'content-type': m.art || 'application/json' } : {}, body: m.koerper ? Buffer.from(m.koerper, 'base64') : undefined, signal: AbortSignal.timeout(15_000) });
      a = { id: m.id, status: r.status, art: r.headers.get('content-type'), koerper: Buffer.from(await r.arrayBuffer()).toString('base64') };
    } catch { a = { id: m.id, status: 502 }; }
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(a));
  });
  await new Promise((f, x) => { ws.on('close', f); ws.on('error', x); });
  await app.stopp();
}
