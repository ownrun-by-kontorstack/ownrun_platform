#!/usr/bin/env bash
# Einmal ausführen, in der Azure Cloud Shell (https://shell.azure.com). Ein zweiter Lauf schadet nicht.
#   ABO="<Abo nur für Ownrun>" ENTRA_APP="<Anwendungs-ID der Anmeldung>" bash infra/einrichten.sh
# Alles landet in diesem einen Abo. Nur das Sprachmodell darf mit KI_ABO in einem anderen liegen, siehe infra/modell.sh.
# Danach darf GitHub in genau einer Ressourcengruppe arbeiten. Es entsteht kein Passwort und kein Schlüssel.
# Alle Rechte vergibt dieses Skript, die Pipeline selbst kann keine vergeben.
set -euo pipefail

REPO="ownrun-by-kontorstack/ownrun_platform"
# Repos, die nach dem 15.07.2026 angelegt wurden, weisen sich mit Namen und fester Nummer aus.
AUSWEIS="repo:ownrun-by-kontorstack@375350172/ownrun_platform@1517285080:ref:refs/heads/main"
ORT="westeurope"
GRUPPE="rg-ownrun"            # hier arbeitet die Pipeline
ZUGANG="rg-ownrun-zugang"     # hier liegen die Ausweise, die Pipeline kann sie nur benutzen, nicht ändern
ABO="${ABO:?Es fehlt ABO: Kennung des Azure-Abos, das nur Ownrun gehört}"
ENTRA_APP="${ENTRA_APP:?Es fehlt ENTRA_APP: Anwendungs-ID der Anmeldung}"
az account set --subscription "$ABO"

echo "Abo: $(az account show --query name -o tsv)"
for n in Web ManagedIdentity App Storage KeyVault OperationalInsights CognitiveServices Consumption; do az provider register --namespace "Microsoft.$n" --wait & done; wait
for g in "$GRUPPE" "$ZUGANG"; do az group create --name "$g" --location "$ORT" --tags projekt=ownrun --output none; done
for i in id-ownrun-github id-ownrun-server; do az identity create --resource-group "$ZUGANG" --name "$i" --location "$ORT" --output none; done
az identity federated-credential create --resource-group "$ZUGANG" --identity-name id-ownrun-github --name github-main \
  --issuer https://token.actions.githubusercontent.com --subject "$AUSWEIS" --audiences api://AzureADTokenExchange --output none

# Mail an die Besitzer des Abos, bevor es teuer wird.
az rest --method PUT --url "https://management.azure.com/subscriptions/$ABO/providers/Microsoft.Consumption/budgets/ownrun?api-version=2023-11-01" --output none --body "{\"properties\":{
  \"category\":\"Cost\",\"amount\":${BUDGET:-30},\"timeGrain\":\"Monthly\",\"timePeriod\":{\"startDate\":\"$(date -u +%Y-%m)-01T00:00:00Z\"},
  \"notifications\":{\"bei50\":{\"enabled\":true,\"operator\":\"GreaterThanOrEqualTo\",\"threshold\":50,\"contactEmails\":[],\"contactRoles\":[\"Owner\"]},\"bei100\":{\"enabled\":true,\"operator\":\"GreaterThanOrEqualTo\",\"threshold\":100,\"contactEmails\":[],\"contactRoles\":[\"Owner\"]}}}}" ||
  echo "Hinweis: Die Kostenwarnung ließ sich nicht anlegen. Ownrun läuft trotzdem."

rolle() { # Name, Beschreibung, actions, dataActions
  if [ "$(az role definition list --custom-role-only true --name "$1" --query 'length(@)' -o tsv)" = 0 ]; then
    az role definition create --output none --role-definition "{\"Name\":\"$1\",\"Description\":\"$2\",\"Actions\":$3,\"DataActions\":$4,\"AssignableScopes\":[\"/subscriptions/$ABO\"]}"
    sleep 20
  fi
}
rolle "Ownrun Läufe starten" "Startet Läufe der Werkstatt, liest und ändert sonst nichts." '["Microsoft.App/jobs/read","Microsoft.App/jobs/start/action"]' '[]'

gib() { # Identität, Rolle, wofür
  az role assignment create --assignee-principal-type ServicePrincipal --role "$2" --scope "$3" --output none \
    --assignee-object-id "$(az identity show --resource-group "$ZUGANG" --name "$1" --query principalId -o tsv)"
}
ARBEIT="/subscriptions/$ABO/resourceGroups/$GRUPPE"
AUSWEISE="/subscriptions/$ABO/resourceGroups/$ZUGANG/providers/Microsoft.ManagedIdentity/userAssignedIdentities"
gib id-ownrun-github "Contributor" "$ARBEIT"
gib id-ownrun-github "Managed Identity Operator" "$AUSWEISE/id-ownrun-server"
gib id-ownrun-server "Key Vault Crypto User" "$ARBEIT"
gib id-ownrun-server "Ownrun Läufe starten" "$ARBEIT"

# Die Anmeldung muss die Adresse von Ownrun kennen. Dafür entsteht die leere Seite schon hier, die Pipeline füllt sie.
az staticwebapp create --resource-group "$GRUPPE" --name ownrun-dashboard --location "$ORT" --sku Free --tags projekt=ownrun --output none
SEITE="https://$(az staticwebapp show --resource-group "$GRUPPE" --name ownrun-dashboard --query defaultHostname -o tsv)/"
az ad app show --id "$ENTRA_APP" --query spa.redirectUris -o json | SEITE="$SEITE" python3 -c 'import json,os,sys; print(json.dumps({"spa":{"redirectUris":sorted(set(json.load(sys.stdin)+[os.environ["SEITE"]]))}}))' > /tmp/ownrun-spa.json
az rest --method PATCH --url "https://graph.microsoft.com/v1.0/applications(appId='$ENTRA_APP')" --headers Content-Type=application/json --body @/tmp/ownrun-spa.json --output none
rm /tmp/ownrun-spa.json

echo
echo "Fertig: $SEITE"
echo "Trage diese Werte als Secrets ein, weil Protokolle dieses Repos öffentlich sind: https://github.com/$REPO/settings/secrets/actions"
echo "AZURE_CLIENT_ID        $(az identity show --resource-group "$ZUGANG" --name id-ownrun-github --query clientId -o tsv)"
echo "AZURE_TENANT_ID        $(az account show --query tenantId -o tsv)"
echo "AZURE_SUBSCRIPTION_ID  $ABO"
echo
echo "Und als Variable: https://github.com/$REPO/settings/variables/actions"
echo "OWNRUN_CLIENT_ID       $ENTRA_APP"

# Das Sprachmodell, zuletzt. Es kostet nur, was es arbeitet.
echo
bash "$(dirname "$0")/modell.sh"
