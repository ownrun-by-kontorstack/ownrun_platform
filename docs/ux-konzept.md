# UI/UX-Konzept

Stand 29.12.2026. Vorschlag, noch nicht entschieden. Zum Anklicken: [prototyp/index.html](../prototyp/index.html) im Browser öffnen.

## Leitidee

**Jede App hat einen Schalter. Alles andere ist eine Frage mit einer Antwort und höchstens einem Knopf.**

Der Schalter ist das Logo, das Versprechen der Website („Schalter an. App läuft.“) und zugleich die Bedienung. Wer ihn einmal umgelegt hat, hat Ownrun verstanden.

Daneben gibt es nur ein Muster. Es sieht überall gleich aus:

> Wer darf rein?
> **Alle im Team** · Ändern

## Der Mail-Test

Jedes Feature muss diese Frage bestehen, bevor es gebaut wird und bevor es live geht:

> **Ist das so leicht wie eine Mail zu schicken oder Shopify zu bedienen?**

Gemeint ist: Mindestens drei von vier Menschen schaffen es beim ersten Mal allein. Eine Mail braucht 5 Handgriffe und 3 Entscheidungen (An, Betreff, Text). Daran messen wir uns.

Alle Antworten müssen Ja sein:

1. Geht es auf dem Bildschirm nur um eine Sache?
2. Sind es höchstens 5 Handgriffe und 3 Entscheidungen?
3. Gibt es höchstens einen grünen Knopf?
4. Versteht man jedes Wort, ohne es nachzuschlagen?
5. Ist die Vorauswahl richtig, wenn man einfach weiterklickt?
6. Sieht man sofort, dass es geklappt hat?
7. Lässt es sich rückgängig machen?

**Bestätigt ist ein Feature erst mit echten Menschen:** Fünf Personen aus Fachabteilungen bekommen die Aufgabe ohne Erklärung. Mindestens vier schaffen sie allein. Sonst vereinfachen wir und testen neu.

### Stand der Aufgaben

Gezählt im Prototyp ab der Startseite. Eingaben und das Anmelden bei einem anderen Dienst zählen als je ein Handgriff. Der Test mit echten Menschen steht bei allen noch aus.

| Aufgabe | Handgriffe | Entscheidungen | Höchstens 5 und 3? |
|---|---|---|---|
| *Zum Vergleich: eine Mail schicken* | *5* | *3* | |
| Erste App online bringen | 8 | 3 | **Nein** |
| Weitere App online bringen | 4 | 2 | Ja |
| Neue Version veröffentlichen | 1 | 1 | Ja |
| App ausschalten | 2 | 1 | Ja |
| App wieder einschalten | 1 | 1 | Ja |
| Festlegen, wer rein darf | 4 | 1 | Ja |
| Zur alten Version zurück | 4 | 2 | Ja |
| Daten von gestern holen | 4 | 2 | Ja |
| Mail-Konto neu anmelden | 3 | 1 | Ja |
| Fehler von der KI beheben lassen | 3 | 0 | Ja |
| Person einladen | 3 | 1 | Ja |
| Person entfernen | 3 | 1 | Ja |
| Kostenwarnung ändern | 4 | 1 | Ja |
| Mail-Adresse für Nachrichten ändern | 4 | 1 | Ja |

Die erste App liegt über der Grenze, weil sie die KI und das Mail-Konto einmalig verbindet. Das ist die wichtigste Stelle zum Vereinfachen.

## Was wir von Shopify übernehmen

| Shopify | Ownrun | Warum |
|---|---|---|
| [Start zeigt, was dringend ist](https://help.shopify.com/en/manual/shopify-admin/shopify-admin-overview) | „Alles läuft.“ oder „Eine App braucht dich.“, darunter die offenen Aufgaben | Man weiß in einer Sekunde, ob man etwas tun muss |
| Produktliste, Status aktiv oder Entwurf | App-Liste mit Schalter | Eine Liste, ein Zustand |
| [Produktseite mit zwei Spalten](https://shopify.dev/docs/api/app-home/patterns/templates/details.md) | App-Seite: links Fragen, rechts der Schalter | Alles zu einer App auf einer Seite |
| Theme veröffentlichen | Neue Version veröffentlichen | Neues geht erst live, wenn ein Mensch es will |
| Einstellungen unten im Menü | Genauso | Bekannter Ort |

**Was wir anders machen:** Shopify hat ein langes Menü. Ownrun hat vier Punkte: Apps, Team, Kosten, Einstellungen.

## Fünf Regeln für jeden Bildschirm

1. **Rückgängig statt „Bist du sicher?“** Jede Änderung lässt sich mit einem Klick zurücknehmen. Nachgefragt wird nur, wenn andere Menschen betroffen sind, zum Beispiel beim Ausschalten einer genutzten App.
2. **Ein Einstieg, wenn etwas schiefgeht.** Der Knopf heißt „Etwas stimmt nicht“. Ownrun fragt, was los ist, und wählt selbst zwischen alter Version und alten Daten. Den Unterschied muss niemand kennen.
3. **Fehler im Code gehen an die KI.** Ownrun schreibt den fertigen Text, der Mensch kopiert ihn. Er muss ihn nicht verstehen.
4. **Der sichere Weg ist vorausgewählt.** Eine neue App sieht zuerst nur, wer sie gebaut hat.
5. **Technik steht an genau einer Stelle.** Die Seite „Für deine IT“ ist die einzige mit Fachwörtern.

## Wörter

| Nie | Sondern |
|---|---|
| Deployment, Release | Einschalten, Veröffentlichen |
| Rollback | Zur alten Version zurück |
| Backup, Restore | Daten von gestern holen |
| Domain, URL | Adresse |
| Rollen, Berechtigungen | Wer darf rein? |
| API-Schlüssel, Token, Integration | Mit deinem Konto anmelden |
| Logs, Monitoring | Alles in Ordnung, Braucht dich |
| Budget-Alert | Wann sollen wir dich warnen? |

## Gestaltung

Farben und Schrift kommen von [ownrun.org](https://ownrun.org).

| Zweck | Wert |
|---|---|
| Online, Hauptknopf | `#0A7A4B`, beim Darüberfahren `#075C38` |
| Text | `#10201A`, `#3B4A44`, `#4A5A53` |
| Aus | `#66756E` |
| Flächen und Linien | `#F1F6F3`, `#E3F2EA`, `#D5DFDA` |
| Braucht dich (**neu**, gibt es auf der Website nicht) | `#A8480B` auf `#FCEFE4` |

- Schrift: Figtree. Die Überschrift beantwortet die Frage der Seite: „Alles läuft.“, „23 € im Dezember.“
- Zustände stehen immer auch als Wort da, nie nur als Farbe.
- Jeder Knopf ist mindestens 44 Pixel hoch. Alles funktioniert auf dem Handy.

## Offen

1. **Wie kommt die App von der KI zu Ownrun?** Der Prototyp nutzt einen Satz mit persönlichem Link, den man in die KI kopiert. Ob das mit Claude und anderen KIs zuverlässig klappt, ist nicht geprüft.
2. **Wie kommen 80 Mitarbeitende ins Team?** Einzeln einladen ist dafür zu viel Arbeit. Idee: Team aus dem Firmenkonto übernehmen, zum Beispiel von Microsoft.
3. **Was passiert bei zu hohen Kosten?** Im Prototyp kommt nur eine Warnung. Die Website verspricht Limits.
4. **Wer prüft, bevor eine App für jeden im Internet offen ist?** Im Prototyp reicht ein Klick.
5. **Jeden alten Stand wiederherstellen können** ist eine Zusage an die Technik: Vor jeder Wiederherstellung muss der jetzige Stand gesichert werden.
