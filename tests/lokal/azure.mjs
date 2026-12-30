// Attrappe von Azure: nimmt denselben Plan an wie das echte Azure und startet die App daraus wirklich, mit dem echten Startprogramm.
import { spawn } from 'node:child_process';
import http from 'node:http';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

export function azureAttrappe(port, ordner, erlaubt) {
  const dienste = {}, gruppen = {}, laeufe = {}, apps = {}, protokoll = [];
  async function stelle(name, vorlage, parameter) {
    const c = vorlage.resources.find(r => r.type === 'Microsoft.App/containerApps'), a = apps[c.name] ??= { port: port + 10 + Object.keys(apps).length }, heim = join(ordner, c.name);
    if (a.kind) { const weg = new Promise(f => a.kind.once('close', f)); a.kind.kill(); await weg; }
    await rm(join(heim, 'ziel'), { recursive: true, force: true }); await mkdir(join(heim, 'pakete'), { recursive: true });
    const k = c.properties.template.containers[0], env = {};
    for (const e of k.env) env[e.name] = e.secretRef ? parameter.paketSchluessel.value : e.value;
    a.kind = spawn(process.execPath, k.command.slice(1), { stdio: ['ignore', 'pipe', 'pipe'], env: { ...env, PATH: process.env.PATH, PORT: String(a.port), OWNRUN_HOST: '127.0.0.1', OWNRUN_DATEN: join(heim, 'daten'), OWNRUN_PAKETE: join(heim, 'pakete'), OWNRUN_ZIEL: join(heim, 'ziel') } });
    a.text = ''; for (const s of [a.kind.stdout, a.kind.stderr]) s.on('data', d => { a.text = (a.text + d).slice(-3000); });
    a.kind.once('close', code => { if (code) console.error(`[azure] ${c.name} beendet:`, a.text); });
    laeufe[name] = { provisioningState: 'Succeeded', outputs: { adresse: { value: `http://127.0.0.1:${a.port}` } } };
  }
  const server = http.createServer(async (anfrage, antwort) => {
    const teile = []; for await (const t of anfrage) teile.push(t);
    const b = teile.length ? JSON.parse(Buffer.concat(teile).toString() || 'null') : null, u = new URL(anfrage.url, 'http://a'), p = u.pathname, m = anfrage.method;
    const kopf = { 'access-control-allow-origin': erlaubt, 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, PUT, POST', 'content-type': 'application/json' };
    const gib = (s, w) => antwort.writeHead(s, kopf).end(JSON.stringify(w));
    if (m === 'OPTIONS') return antwort.writeHead(204, kopf).end();
    if (!anfrage.headers.authorization) return gib(401, { error: { code: 'AuthenticationFailed' } });
    protokoll.push(`${m} ${p}`);
    if (p === '/tenants') return gib(200, { value: [{ tenantId: 'lokal', displayName: 'Probe GmbH' }] });
    if (p === '/subscriptions') return gib(200, { value: ['abo-1', 'abo-2'].map(subscriptionId => ({ subscriptionId, displayName: 'Mein Azure', state: 'Enabled' })) });
    let x;
    if ((x = /^\/subscriptions\/[^/]+\/providers\/([\w.]+)(\/register)?$/.exec(p))) { if (x[2]) dienste[x[1]] = 'Registered'; return gib(200, { registrationState: dienste[x[1]] || 'NotRegistered' }); }
    if ((x = /^\/subscriptions\/[^/]+\/resourcegroups\/([^/]+)$/.exec(p))) { gruppen[x[1]] = b; return gib(201, {}); }
    if ((x = /resourcegroups\/([^/]+)\/providers\/(.+)$/.exec(p))) {
      if (!gruppen[x[1]]) return gib(404, { error: { code: 'ResourceGroupNotFound', message: 'fehlt' } });
      if (x[2].includes('budgets/')) return gib(200, {});
      const n = /deployments\/([^/]+)(\/operations)?$/.exec(x[2]);
      if (n?.[2]) return gib(200, { value: [] });
      if (n && m === 'PUT') { laeufe[n[1]] = { provisioningState: 'Running' }; stelle(n[1], b.properties.template, b.properties.parameters).catch(e => { laeufe[n[1]] = { provisioningState: 'Failed', error: { code: 'Attrappe', message: e.message } }; }); return gib(201, {}); }
      if (n) return gib(200, { properties: laeufe[n[1]] });
    }
    gib(404, { error: { code: 'NotFound', message: p } });
  });
  return new Promise(f => server.listen(port, '127.0.0.1', () => f({ url: `http://127.0.0.1:${port}`, protokoll, apps, stopp: () => { for (const a of Object.values(apps)) a.kind?.kill(); server.closeAllConnections(); server.close(); } })));
}
