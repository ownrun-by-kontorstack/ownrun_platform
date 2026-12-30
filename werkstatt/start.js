// Startet eine gebaute App zum Ausprobieren. Ihr Code gilt als fremd:
// eigener Nutzer ohne Rechte, leere Umgebung, keine weiteren Programme.
import { spawn } from 'node:child_process';
import { chmod, chown, mkdir, writeFile } from 'node:fs/promises';
import net from 'node:net';
import { dirname, join } from 'node:path';

const PGLITE = import.meta.resolve('@electric-sql/pglite');
const ROOT = process.getuid?.() === 0;
export const FREMD = 10001, SCHAUER = 10002;
/** Ein frischer Ordner gehört nur seinem Anleger. Der Nutzer ohne Rechte muss hindurch, auflisten darf er ihn nicht. */
export const betretbar = ordner => ROOT ? chmod(ordner, 0o711) : null;
export const alsNutzer = uid => ROOT ? { uid, gid: uid } : {};

export async function lege(ordner, dateien) {
  for (const [n, t] of Object.entries(dateien)) {
    const p = join(ordner, n);
    if (!p.startsWith(ordner + '/')) throw new Error('Unerlaubter Pfad: ' + n);
    await mkdir(dirname(p), { recursive: true });
    await writeFile(p, t);
  }
}
const freierPort = () => new Promise((f, x) => { const s = net.createServer().once('error', x).listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => f(port)); }); });

/** @returns {{ url, ruf(methode, pfad, werte, kopf), stopp(), ausgabe() }} */
export async function starte({ ordner, datenordner, version = 'probe', login, uhrzeit = 45_000 }) {
  if (datenordner) { await mkdir(datenordner, { recursive: true }); if (ROOT) await chown(datenordner, FREMD, FREMD); }
  const port = await freierPort();
  const schreiben = datenordner ? [`--allow-fs-write=${datenordner}`, `--allow-fs-write=${datenordner}/*`] : [];
  const kind = spawn(process.execPath, ['--liftoff-only', '--max-semi-space-size=8', '--max-old-space-size=400', '--permission', '--allow-fs-read=*', ...schreiben, '--disable-warning=SecurityWarning', join(ordner, 'basis/start.js')], {
    cwd: ordner, stdio: ['ignore', 'pipe', 'pipe'], ...alsNutzer(FREMD),
    env: {
      PATH: process.env.PATH, HOME: '/nirgends', PORT: String(port), OWNRUN_HOST: '127.0.0.1', OWNRUN_DATEN: datenordner || 'ausprobieren', OWNRUN_PGLITE: PGLITE, OWNRUN_VERSION: version, OWNRUN_ANMELDUNG: 'vorschau',
      ...(process.env.OWNRUN_VORLAGE && { OWNRUN_VORLAGE: process.env.OWNRUN_VORLAGE }),
      ...login
    }
  });
  let text = '', aus = false;
  const merke = d => { text = (text + d).slice(-6000); };
  kind.stdout.on('data', merke); kind.stderr.on('data', merke);
  const ende = new Promise(f => kind.once('close', () => { aus = true; f(); }));
  kind.once('error', e => { merke(e.message); aus = true; });
  const weg = () => kind.kill('SIGKILL');
  process.once('exit', weg);
  const url = `http://127.0.0.1:${port}`;
  const stopp = async () => { process.off('exit', weg); if (aus) return; kind.kill('SIGTERM'); const uhr = setTimeout(weg, 5000); await ende; clearTimeout(uhr); };
  const bis = Date.now() + uhrzeit;
  for (;;) {
    if (aus) throw new Error('Die App startet nicht:\n' + text.slice(-1500));
    try { if ((await fetch(url + '/ownrun/stand', { signal: AbortSignal.timeout(2000) })).ok) break; } catch { /* noch nicht da */ }
    if (Date.now() > bis) { await stopp(); throw new Error('Die App startet zu langsam:\n' + text.slice(-1500)); }
    await new Promise(f => setTimeout(f, 80));
  }
  return {
    url, stopp, ausgabe: () => text,
    async ruf(methode, pfad, werte, kopf = {}) {
      const r = await fetch(url + pfad, { method: methode, redirect: 'manual', headers: { ...(werte && { 'content-type': 'application/json' }), ...kopf }, body: werte && JSON.stringify(werte), signal: AbortSignal.timeout(15_000) });
      const roh = await r.text();
      let j; try { j = JSON.parse(roh); } catch { j = null; }
      return { status: r.status, ok: r.ok, werte: j, kopf: r.headers };
    }
  };
}

/** Legt die Beispieldaten der App an. Verweise stehen als "$name". */
export async function fuelle(app, beispiele) {
  const namen = {};
  for (const [i, b] of beispiele.entries()) {
    const werte = Object.fromEntries(Object.entries(b.werte || {}).map(([k, w]) => [k, typeof w === 'string' && w.startsWith('$') ? namen[w.slice(1)] : w]));
    const r = await app.ruf('POST', '/api/' + b.in, werte);
    if (!r.ok) throw new Error(`beispiele.json, Eintrag ${i + 1} („${b.als || b.in}“): ${r.werte?.fehler || 'Status ' + r.status}`);
    if (b.als) namen[b.als] = r.werte.id;
  }
  return namen;
}
