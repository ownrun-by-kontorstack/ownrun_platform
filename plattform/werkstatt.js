// Startet Läufe: bauen, prüfen, Vorschau. Jeder Lauf ist ein eigener, leerer Container.
// Er bekommt nur einen Einmal-Schlüssel für Ownrun. Keine Azure-Identität, keine echten Daten.
import { spawn } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ausweis } from './azure-ausweis.js';

export function werkstatt(env) {
  if (env.OWNRUN_WERKSTATT_JOB) {
    const url = `https://management.azure.com${env.OWNRUN_WERKSTATT_JOB}/start?api-version=2025-01-01`;
    return async ({ art, schluessel }) => {
      const r = await fetch(url, {
        method: 'POST', headers: { Authorization: 'Bearer ' + await ausweis('https://management.azure.com'), 'Content-Type': 'application/json' },
        body: JSON.stringify({ containers: [{
          name: 'werkstatt', image: env.OWNRUN_BILD, command: ['node', 'werkstatt/lauf.js'], resources: { cpu: 1, memory: '2Gi' },
          env: [{ name: 'OWNRUN_SERVER', value: env.OWNRUN_ADRESSE }, { name: 'OWNRUN_ART', value: art }, { name: 'OWNRUN_LAUF', value: schluessel }]
        }] }), signal: AbortSignal.timeout(60_000)
      });
      if (!r.ok) throw new Error(`Werkstatt startet nicht: ${r.status} ${(await r.text()).slice(0, 300)}`);
    };
  }
  if (env.OWNRUN_ENTWICKLUNG !== '1') throw new Error('OWNRUN_WERKSTATT_JOB fehlt.');
  // Mit OWNRUN_BILD läuft auch lokal jeder Lauf im echten Container. So prüft die Pipeline das Bild, bevor es online geht.
  const bild = env.OWNRUN_BILD;
  // Auf dem Mac erreicht ein Container den Rechner nur unter diesem Namen.
  const vonDrinnen = bild && process.platform === 'darwin' ? env.OWNRUN_ADRESSE.replace(/localhost|127\.0\.0\.1/, 'host.docker.internal') : env.OWNRUN_ADRESSE;
  return async ({ art, schluessel }) => {
    const heim = await mkdtemp(join(tmpdir(), 'ownrun-lauf-'));
    const [programm, werte] = bild
      ? ['docker', ['run', '--rm', '--init', '--network', 'host', '--memory', '2g', '--cpus', '1', '-e', 'OWNRUN_SERVER', '-e', 'OWNRUN_ART', '-e', 'OWNRUN_LAUF', bild]]
      : [process.execPath, [fileURLToPath(new URL('../werkstatt/lauf.js', import.meta.url))]];
    const kind = spawn(programm, werte, {
      cwd: heim, stdio: ['ignore', 'inherit', 'inherit'],
      env: { PATH: env.PATH, HOME: heim, TMPDIR: heim, OWNRUN_SERVER: vonDrinnen, OWNRUN_ART: art, OWNRUN_LAUF: schluessel, ...(env.PLAYWRIGHT_BROWSERS_PATH || env.HOME ? { PLAYWRIGHT_BROWSERS_PATH: env.PLAYWRIGHT_BROWSERS_PATH || join(env.HOME, process.platform === 'darwin' ? 'Library/Caches/ms-playwright' : '.cache/ms-playwright') } : {}) }
    });
    const weg = () => kind.kill();
    process.once('exit', weg); kind.once('close', () => process.off('exit', weg));
  };
}
