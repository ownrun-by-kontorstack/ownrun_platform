// Die Kette: Gewünscht → Verstanden → Gebaut → Geprüft → Bestätigt → Online.
// Das ist der einzige Ort, an dem eine Änderung weiterkommt. Die Oberfläche nutzt ihn heute, MCP später genauso.
export class Halt extends Error {
  constructor(text, status = 409) { super(text); this.status = status; }
}

// wer: Nur diese Rolle darf den Schritt gehen. beleg: Das muss dafür vorliegen.
const SCHRITTE = {
  verstanden: { von: 'gewuenscht', wer: 'mensch', beleg: a => a.vorschlag?.regel && a.vorschlag?.beispiel, fehlt: 'Regel und Beispiel fehlen noch.' },
  gebaut: { von: 'verstanden', wer: 'agent', beleg: (a, b) => /^[0-9a-f]{64}$/.test(b.version), fehlt: 'Der Code fehlt.' },
  geprueft: { von: 'gebaut', wer: 'pruefstand', beleg: (a, b) => b.bericht?.gruen === true && b.bericht.version === a.version, fehlt: 'Die Prüfung ist nicht grün.' },
  bestaetigt: { von: 'geprueft', wer: 'mensch', beleg: a => a.bericht?.gruen === true, fehlt: 'Die Prüfung ist nicht grün.' },
  online: { von: 'bestaetigt', wer: 'ownrun', beleg: (a, b) => b.gesehen === a.version, fehlt: 'Unter der Adresse läuft noch nicht diese Version.' }
};
// Zurück an eine frühere Station geht nur auf diesen Wegen.
const ZURUECK = {
  rot: { von: 'gebaut', nach: 'verstanden', wer: 'pruefstand' },
  liefern_abgebrochen: { von: 'bestaetigt', nach: 'geprueft', wer: 'mensch' }
};
export const STATIONEN = ['gewuenscht', 'verstanden', 'gebaut', 'geprueft', 'bestaetigt', 'online'];

export function kette(db) {
  const notiere = (q, { app, aenderung = null, akteur, was, einzelheiten = null }) =>
    q('INSERT INTO ereignis (app, aenderung, akteur, wer, was, einzelheiten) VALUES ($1, $2, $3, $4, $5, $6)',
      [app, aenderung, akteur.art, akteur.name, was, einzelheiten && JSON.stringify(einzelheiten)]);

  /** Geht genau eine Station weiter. akteur = { art: 'mensch' | 'agent' | 'pruefstand' | 'ownrun', name } */
  async function weiter(id, ziel, akteur, belege = {}) {
    const s = SCHRITTE[ziel];
    if (!s) throw new Halt('Diese Station gibt es nicht.', 400);
    if (akteur.art !== s.wer) throw new Halt(s.wer === 'mensch' ? 'Das darf nur ein Mensch.' : 'Dafür fehlt die Berechtigung.', 403);
    return db.zusammen(async q => {
      const [a] = await q('SELECT * FROM aenderung WHERE id = $1 FOR UPDATE', [id]);
      if (!a) throw new Halt('Diese Änderung gibt es nicht.', 404);
      if (a.status !== s.von) throw new Halt(`Das geht gerade nicht. Diese Änderung steht auf „${a.status}“.`);
      if (!s.beleg(a, belege)) throw new Halt(s.fehlt);
      const [n] = await q(`UPDATE aenderung SET status = $2, version = coalesce($3, version), bericht = coalesce($4, bericht), laeuft = NULL, fehler = NULL, geaendert = now()
        WHERE id = $1 RETURNING *`, [id, ziel, belege.version ?? null, belege.bericht ? JSON.stringify(belege.bericht) : null]);
      await notiere(q, { app: a.app, aenderung: id, akteur, was: ziel, einzelheiten: { version: n.version } });
      return n;
    });
  }

  async function zurueck(id, weg, akteur, { bericht, fehler } = {}) {
    const z = ZURUECK[weg];
    if (akteur.art !== z.wer) throw new Halt('Dafür fehlt die Berechtigung.', 403);
    return db.zusammen(async q => {
      const [a] = await q('SELECT * FROM aenderung WHERE id = $1 FOR UPDATE', [id]);
      if (a?.status !== z.von) throw new Halt('Das geht gerade nicht.');
      const [n] = await q('UPDATE aenderung SET status = $2, bericht = coalesce($3, bericht), laeuft = NULL, fehler = $4, geaendert = now() WHERE id = $1 RETURNING *',
        [id, z.nach, bericht ? JSON.stringify(bericht) : null, fehler ?? null]);
      await notiere(q, { app: a.app, aenderung: id, akteur, was: weg, einzelheiten: bericht ? { offen: bericht.punkte.filter(p => !p.ok).map(p => p.name) } : null });
      return n;
    });
  }

  return { weiter, zurueck, notiere: e => db.zusammen(q => notiere(q, e)) };
}
