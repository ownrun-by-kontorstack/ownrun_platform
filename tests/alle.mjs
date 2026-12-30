// npm test: alles, was vor einem Commit grün sein muss. Die Teile hängen nicht zusammen und laufen gleichzeitig.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const TEILE = ['regeln', 'ablage', 'mail-test', 'durchstich'];
const rot = (await Promise.all(TEILE.map(t => new Promise(f => {
  const kind = spawn(process.execPath, [fileURLToPath(new URL(t + '.mjs', import.meta.url))], { stdio: ['ignore', 'pipe', 'pipe'] });
  let text = ''; for (const s of [kind.stdout, kind.stderr]) s.on('data', d => { text += d; });
  kind.on('close', code => { console.log(`\n── ${t}: ${code === 0 ? 'grün' : 'ROT'}\n${text.trim()}`); f(code === 0 ? null : t); });
})))).filter(Boolean);
if (rot.length) { console.error('\nRot: ' + rot.join(', ')); process.exit(1); }
