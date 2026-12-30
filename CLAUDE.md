# Ownrun

Ownrun bringt Apps, die mit KI gebaut wurden, online und hält sie am Laufen. Warum: [VISION.md](VISION.md). Wie es sich bedient: [docs/ux-konzept.md](docs/ux-konzept.md). Wie es gebaut ist und warum: [docs/entscheidungen.md](docs/entscheidungen.md).

## Regeln

- **Nutzerfreundlichkeit steht an Stelle 1.** Zielgruppe sind Menschen aus Fachabteilungen ohne IT-Kenntnisse.
- **Jedes Feature muss den Mail-Test bestehen**, vor dem Bauen und vor dem Veröffentlichen: Ist es so leicht wie eine Mail zu schicken oder Shopify zu bedienen? Beantworte dazu alle sieben Fragen aus dem UX-Konzept ausdrücklich. Ist eine Antwort Nein, vereinfache zuerst.
- Neue Bildschirme nutzen das Muster Frage, Antwort, höchstens ein Knopf. Erlaubte Wörter stehen im UX-Konzept.
- Texte in der Oberfläche sind deutsch, per Du und ohne Fachwörter.
- Das Repo ist öffentlich. Keine Kundennamen, keine internen Sicherheitsdetails, keine Zugangsdaten.
- **Nach Azure geht es nur über einen Merge nach `main`.** Lege dort nie etwas von Hand an und frage nicht nach Azure-Zugangsdaten. Wie es läuft: [infra/README.md](infra/README.md).
- Vor jedem Commit muss `npm test` grün sein. Kommt eine Aufgabe für Nutzer dazu, kommt sie auch in `tests/mail-test.mjs` (Prototyp) oder `tests/durchstich.mjs` (Ownrun selbst).
