// Regeln und Berechnungen der App.
//   vor('deals', async (werte, { alt, liste, hole, anlegen, aendern }) => werte)
//       läuft vor jedem Speichern. Verstößt etwas gegen eine Regel: throw new Regel('Text für Menschen')
//   berechne('firmen', async (eintraege, { liste }) => { for (const e of eintraege) e.feld = ... })
//       ergänzt berechnete Felder ("berechnet": true in app.json)
//   route('GET', '/api/auswertung/umsatz', async ({ db, person, werte, frage }) => ({ ... }))
export default function app({ vor, berechne, route, Regel }) {
}
