# So kommt Ownrun online

```
Claude oder Mensch  →  GitHub (Pull Request)  →  Tests  →  Tests im Container  →  Azure  →  Prüfung der echten Adresse
```

Jeder Merge nach `main` geht von allein online. Dieser Weg gilt für alle, auch für die KI: **Niemand außer der Pipeline schreibt nach Azure.** GitHub meldet sich dort ohne Passwort an, und Azure lässt nur den Branch `main` dieses Repos rein, nur in die Ressourcengruppe `rg-ownrun`.

| Datei | Zweck |
|---|---|
| `infra/einrichten.sh` | Einmal ausführen. Legt Ausweise, Sprachmodell und Kostenwarnung an und vergibt alle Rechte |
| `infra/main.bicep` | Grundlage: Seite, Speicher, Tresor |
| `infra/server.bicep` | Server und Werkstatt |
| `Dockerfile` | Die beiden Bilder dazu |
| `.github/workflows/online.yml` | Prüfen, einrichten, hochladen, noch einmal prüfen |
| `tests/` | Leitplanken, Mail-Test und die sechs Schritte der Abnahme |

## Wer darf was

| Ausweis | Darf | Darf nicht |
|---|---|---|
| Pipeline | In `rg-ownrun` arbeiten | Rechte vergeben, andere Gruppen sehen |
| Server | Läufe starten, mit einem Schlüssel unterschreiben, das Sprachmodell aufrufen | Irgendetwas im Azure eines Kunden |
| Werkstatt | Nichts | Sie hat keinen Ausweis in Azure |

## Was es kostet

Ohne Nutzung fast nichts, weit unter 1 € im Monat. Es gibt keinen Server und keine Datenbank, die durchlaufen: Ohne Besuch schläft alles.

| | Kosten |
|---|---|
| Ownrun | Die ersten rund 100 Stunden im Monat, in denen es wach ist, sind bei Azure frei. Danach etwa 5 Cent pro Stunde |
| Sprachmodell | Nach Verbrauch, höchstens 15 € pro App und Monat |
| Jede App | Läuft im Azure ihres Besitzers, meist 0 bis 4 € im Monat, höchstens rund 35 € |

Ownrun hat ein eigenes Azure-Abo, auch für das Sprachmodell. So stehen seine Kosten auf einer eigenen Rechnung. Darf ein neues Abo Claude in Azure noch nicht nutzen, geht es mit einem eigenen Schlüssel von Anthropic (`OWNRUN_MODELL_SCHLUESSEL`). Diese Kosten stehen dann auf der Rechnung von Anthropic, dort gehört ein eigenes Limit hin. Ab 15 € und ab 30 € im Monat kommt eine Mail an die Besitzer des Abos.

Der Preis dafür: Nach einer Pause dauert das erste Öffnen länger, weil Ownrun oder die App erst aufwacht.

## Einmal einrichten

Du brauchst ein eigenes Azure-Abo für Ownrun und darin die Rolle „Besitzer“.

1. Die [Azure Cloud Shell](https://shell.azure.com) öffnen, „Bash“ wählen und `infra/einrichten.sh` ausführen. Die beiden Angaben dazu stehen oben im Skript.
2. Die Werte, die es ausgibt, bei GitHub eintragen: vier [Secrets](https://github.com/ownrun-by-kontorstack/ownrun_platform/settings/secrets/actions) und eine [Variable](https://github.com/ownrun-by-kontorstack/ownrun_platform/settings/variables/actions).
3. Nach `main` mergen. Die Adresse steht danach in der Zusammenfassung des Laufs.
4. Meldet der erste Lauf, dass ein Bild nicht öffentlich ist: den Link in der Meldung öffnen, unter „Change visibility“ auf „Public“ stellen und den Lauf neu starten. Das ist nur einmal nötig.

## Eigene Adresse app.ownrun.org

1. Im DNS einen CNAME `app` auf die Azure-Adresse aus dem ersten Lauf anlegen. Bei Cloudflare den Proxy dafür ausschalten („Nur DNS“).
2. Bei GitHub die Variable `OWNRUN_DOMAIN` auf `app.ownrun.org` setzen und den Workflow „Online bringen“ neu starten.

## Zurück zur alten Version

Den Pull Request bei GitHub mit „Revert“ zurücknehmen und mergen. Die alte Version geht auf demselben Weg wieder online.
