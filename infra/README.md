# So kommt Ownrun online

```
Claude oder Mensch  →  GitHub (Pull Request)  →  Mail-Test  →  Azure  →  Mail-Test gegen die echte Adresse
```

Jeder Merge nach `main` geht von allein online. Dieser Weg gilt für alle, auch für die KI: **Niemand außer der Pipeline schreibt nach Azure.** GitHub meldet sich dort ohne Passwort an, und Azure lässt nur den Branch `main` dieses Repos rein, nur in die Ressourcengruppe `rg-ownrun`.

| Datei | Zweck |
|---|---|
| `infra/einrichten.sh` | Einmal ausführen. Gibt GitHub den Zugang zu Azure |
| `infra/main.bicep` | Beschreibt, was in Azure steht |
| `.github/workflows/online.yml` | Prüfen, einrichten, hochladen, noch einmal prüfen |
| `tests/mail-test.mjs` | Der automatische Teil des Mail-Tests |

## Einmal einrichten

Du brauchst im Azure-Abo die Rolle „Besitzer“.

1. Die [Azure Cloud Shell](https://shell.azure.com) öffnen, „Bash“ wählen und das Skript `infra/einrichten.sh` ausführen.
2. Die drei Werte, die es ausgibt, [bei GitHub als Variablen eintragen](https://github.com/ownrun-by-kontorstack/ownrun_platform/settings/variables/actions). Es sind keine Geheimnisse.
3. Nach `main` mergen. Die Adresse steht danach in der Zusammenfassung des Laufs.

## Eigene Adresse app.ownrun.org

1. Im DNS einen CNAME `app` auf die Azure-Adresse aus dem ersten Lauf anlegen. Bei Cloudflare den Proxy dafür ausschalten („Nur DNS“).
2. Bei GitHub die Variable `OWNRUN_DOMAIN` auf `app.ownrun.org` setzen und den Workflow „Online bringen“ neu starten.

## Zurück zur alten Version

Den Pull Request bei GitHub mit „Revert“ zurücknehmen und mergen. Die alte Version geht auf demselben Weg wieder online.
