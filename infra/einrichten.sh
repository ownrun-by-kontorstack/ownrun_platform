#!/usr/bin/env bash
# Einmal ausführen, in der Azure Cloud Shell (https://shell.azure.com). Ein zweiter Lauf schadet nicht.
#   ABO="<Abo nur für Ownrun>" ENTRA_APP="<Anwendungs-ID der Anmeldung>" bash infra/einrichten.sh
# Alles landet in diesem einen Abo, auch das Sprachmodell. So stehen Ownruns Kosten auf einer eigenen Rechnung.
# Danach darf GitHub in genau einer Ressourcengruppe arbeiten. Es entsteht kein Passwort und kein Schlüssel.
# Alle Rechte vergibt dieses Skript, die Pipeline selbst kann keine vergeben.
set -euo pipefail

REPO="ownrun-by-kontorstack/ownrun_platform"
# Repos, die nach dem 15.07.2026 angelegt wurden, weisen sich mit Namen und fester Nummer aus.
AUSWEIS="repo:ownrun-by-kontorstack@375350172/ownrun_platform@1517285080:ref:refs/heads/main"
ORT="westeurope"
GRUPPE="rg-ownrun"            # hier arbeitet die Pipeline
ZUGANG="rg-ownrun-zugang"     # hier liegen die Ausweise, die Pipeline kann sie nur benutzen, nicht ändern
KI_ORT="swedencentral"        # hier bietet Azure Claude in Europa an
KI_NAME="claude-opus-5-5"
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
rolle "Ownrun Modell nutzen" "Ruft das Sprachmodell auf, sieht weder Schlüssel noch Einstellungen." '[]' '["Microsoft.CognitiveServices/accounts/AIServices/providers/action"]'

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

# Das Sprachmodell, zuletzt. Es kostet nur, was es arbeitet. Schlüssel sind abgeschaltet, rein kommt nur der Ausweis des Servers.
# Neue Abos dürfen Claude in Azure oft noch nicht nutzen. Dann geht es mit einem eigenen Schlüssel von Anthropic, auch das auf eigener Rechnung.
MENGE="${KI_MENGE:-200}"
FREI=$(az cognitiveservices usage list --location "$KI_ORT" --query "max([?name.value=='AIServices.GlobalStandard.$KI_NAME' || name.value=='AIServices.GlobalStandard.$KI_NAME.Azure'].limit) || \`0\`" -o tsv | cut -d. -f1)
MODELL=""
if [ "${FREI:-0}" -ge "$MENGE" ]; then
  KI="ownrun-ki-$(printf %s "$ABO" | { sha256sum 2>/dev/null || shasum -a 256; } | cut -c1-8)"
  if ! az cognitiveservices account show --resource-group "$ZUGANG" --name "$KI" --output none 2>/dev/null; then
    az cognitiveservices account create --resource-group "$ZUGANG" --name "$KI" --location "$KI_ORT" --kind AIServices --sku S0 --custom-domain "$KI" --tags projekt=ownrun --yes --output none
  fi
  MODELL=$(az cognitiveservices account show --resource-group "$ZUGANG" --name "$KI" --query id -o tsv)
  az resource update --ids "$MODELL" --set properties.disableLocalAuth=true --output none
  az cognitiveservices account deployment create --resource-group "$ZUGANG" --name "$KI" --deployment-name "$KI_NAME" \
    --model-format Anthropic --model-name "$KI_NAME" --model-version 2 --sku-name GlobalStandard --sku-capacity "$MENGE" --output none
  gib id-ownrun-server "Ownrun Modell nutzen" "$MODELL"
fi

echo
echo "Fertig: $SEITE"
echo "Trage diese Werte als Secrets ein, weil Protokolle dieses Repos öffentlich sind: https://github.com/$REPO/settings/secrets/actions"
echo "AZURE_CLIENT_ID        $(az identity show --resource-group "$ZUGANG" --name id-ownrun-github --query clientId -o tsv)"
echo "AZURE_TENANT_ID        $(az account show --query tenantId -o tsv)"
echo "AZURE_SUBSCRIPTION_ID  $ABO"
if [ -n "$MODELL" ]; then
  echo "OWNRUN_MODELL_ADRESSE  https://$(az cognitiveservices account show --ids "$MODELL" --query 'properties.customSubDomainName' -o tsv).services.ai.azure.com/anthropic"
else
  echo "Dieses Abo darf Claude in Azure noch nicht nutzen (Kontingent ${FREI:-0}, nötig $MENGE)."
  echo "Lege stattdessen einen Schlüssel auf https://platform.claude.com an und trage ihn als Secret ein. Er wird dabei nicht angezeigt:"
  echo "  gh secret set OWNRUN_MODELL_SCHLUESSEL --repo $REPO"
fi
echo
echo "Und als Variable: https://github.com/$REPO/settings/variables/actions"
echo "OWNRUN_CLIENT_ID       $ENTRA_APP"
