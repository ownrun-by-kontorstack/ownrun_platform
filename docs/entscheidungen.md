# Entscheidungen zum MVP „Bauen in Ownrun“

Stand: 30. Dezember 2026. Kurz, was entschieden ist und warum.

## Der Weg einer Änderung

```
Gewünscht → Verstanden → Gebaut → Geprüft → Bestätigt → Online
  Mensch      Mensch      Agent   Prüfstand   Mensch     Ownrun
```

`plattform/kette.js` ist der einzige Ort, an dem eine Änderung weiterkommt. Jeder Schritt gehört genau einer Rolle und braucht seinen Beleg. Die Datenbank sichert dieselbe Reihenfolge ein zweites Mal. Die Oberfläche spricht nur über `/api/v1` mit Ownrun. MCP bekommt später genau diese Schnittstelle, mit der Rolle „Agent“: Es kann wünschen und lesen, aber nicht bestätigen.

| Thema | Entscheidung | Warum |
|---|---|---|
| Version | Paket aus Grundgerüst und App-Code, benannt nach seiner Prüfsumme | Geprüft, gezeigt und online ist nachweislich dasselbe |
| Beispiel | Wird beim Bestätigen zum Test | Der Mensch legt fest, was richtig ist, nicht der Agent |
| Coding-Agent | Claude Agent SDK in einem leeren Container pro Lauf. Er darf nur Dateien in `app/` ändern und hat keine Befehlszeile | Er sieht weder Azure noch echte Daten |
| Prüfstand | Eigener Lauf, eigener Container. Der Agent kann ihn weder sehen noch ändern | Wer baut, prüft nicht |
| Rot | Geht zurück an den Agenten, höchstens drei Versuche | Rotes erreicht den Menschen nicht als „fertig“ |
| Zugang zum Modell | Nur über Ownrun, mit Einmal-Schlüssel pro Lauf | Der Agent hat keinen echten Schlüssel, und jede Anfrage zählt ins Limit |
| Sprachmodell | Claude Haiku 5.5 in Azure, ohne Schlüssel. Es darf in einem anderen Abo liegen als Ownrun | Neue Abos haben für Claude oft kein Kontingent. Haiku ist das günstigste Modell und reicht für den Anfang. Ein größeres ist eine Zeile in `infra/modell.sh` und `infra/server.bicep` |
| Kosten beim Bauen | 15 € pro App und Monat, Hinweis ab 80 %. Vor jeder Anfrage wird der schlimmste Fall reserviert | Das Limit hält, auch bei gleichzeitigen Anfragen |
| Kosten im Betrieb | Höchstens ein kleines Exemplar, dazu ein Budget mit Mail | Azure kennt keinen harten Kostenstopp. Die festen Größen begrenzen nach oben |
| Azure des Kunden | Der Browser legt alles mit dem Konto des Menschen an, eine Ressourcengruppe pro App | Ownrun braucht und bekommt dort kein Recht |
| Datenbank | PostgreSQL, eingebettet in die App (PGlite). Jede Änderung steht erst sicher in einer Datei im Azure des Kunden, dann gilt sie als gespeichert. Ownrun selbst nutzt dieselbe Ablage | Ein eigener Datenbank-Server kostet etwa 17 € im Monat, auch wenn niemand die App nutzt. Es gibt auch kein Passwort, das jemand verlieren kann. Dafür nimmt die Ablage nur an, was sie nach einem Neustart sicher wiederherstellen kann: Tabellen leeren, löschen oder Spalten umbenennen lehnt sie ab |
| Ein Exemplar | Von jeder App läuft höchstens eins. Startet ein neues, nimmt das alte keine Änderungen mehr an | So kann nie ein altes Exemplar neuere Daten überschreiben |
| Schlafen | Ownrun und die Apps schlafen ohne Besuch | Ohne Nutzung entstehen fast keine Kosten |
| „Online“ | Gilt erst, wenn Ownrun unter der Adresse genau diese Version sieht | Azure meldet manchmal zu früh Erfolg |
| Zurück | Stellt die ältere Version wieder her. Tabellen werden nur erweitert, Gelöschtes nur ausgeblendet | Alte Versionen laufen mit neuen Daten weiter |
| Login der Apps | Über Ownrun mit einem Beleg, der 60 Sekunden gilt. Danach 12 Stunden Sitzung in der App | Der Mensch muss in Azure nichts einrichten |

## Was der MVP nicht kann

- Neue Anmeldungen in Apps brauchen Ownrun. Ist Ownrun nicht erreichbar, laufen nur bestehende Sitzungen weiter.
- Das Budget im Betrieb warnt, es schaltet nicht ab.
- Nach einer Pause dauert das erste Öffnen länger, weil App und Ownrun erst aufwachen.
- Alle Daten einer App müssen in den Arbeitsspeicher passen. Das reicht für viele tausend Einträge, nicht für sehr große Datenmengen. Dann braucht die App einen eigenen Datenbank-Server.
- Eine App lässt sich noch nicht aus Ownrun heraus ausschalten oder löschen.
- MCP, weitere Clouds, SAP und Rollen gehören nicht zum MVP.

## Aufbau

| Ordner | Inhalt |
|---|---|
| `grundgeruest/` | Das steckt in jeder App: Login, Datenbank, Server (`basis/`) und eine Vorlage (`app/`) |
| `plattform/` | Server von Ownrun: Kette, Schnittstelle, Kosten, Lieferung |
| `werkstatt/` | Läuft im Container: bauen, prüfen, Vorschau |
| `oberflaeche/` | Was der Mensch sieht |
| `tests/` | `npm test`. `npm run lokal` startet alles ohne Azure und ohne Modellkosten |
