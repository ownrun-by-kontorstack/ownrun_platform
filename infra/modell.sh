#!/usr/bin/env bash
# Claude in Azure für Ownrun. Läuft am Ende von infra/einrichten.sh mit, geht aber auch allein. Ein zweiter Lauf schadet nicht.
#   ABO="<Abo von Ownrun>" KI_ABO="<Abo mit Claude-Kontingent>" bash infra/modell.sh
# Ohne KI_ABO landet Claude im Abo von Ownrun. Neue Abos haben dort oft noch kein Kontingent, dann hilft ein anderes Abo im selben Verzeichnis.
# Das Modell selbst entsteht erst mit FIRMA, LAND und BRANCHE: Azure nimmt damit die Bedingungen von Anthropic im Namen der Firma an.
# Das entscheidet ein Mensch: https://www.anthropic.com/legal/commercial-terms und https://www.anthropic.com/legal/aup
#   FIRMA="<Name laut Handelsregister>" LAND="DE" BRANCHE="technology"
set -euo pipefail

REPO="ownrun-by-kontorstack/ownrun_platform"
ABO="${ABO:?Es fehlt ABO: Kennung des Azure-Abos, das nur Ownrun gehört}"
KI_ABO="${KI_ABO:-$ABO}"
KI_ORT="swedencentral"            # hier bietet Azure Claude in Europa an
KI_NAME="claude-sonnet-5-5"       # muss zu „modell“ in infra/server.bicep passen
KI_FASSUNG="2"                    # 2 läuft bei Azure selbst, 1 bei Anthropic
MENGE="${KI_MENGE:-80}"           # in Tausend Tokens pro Minute
ZUGANG="rg-ownrun-zugang"
# In einem fremden Abo bekommt Claude eine eigene Gruppe. So bleiben die Kosten dort getrennt sichtbar.
if [ "$KI_ABO" = "$ABO" ]; then GRUPPE="$ZUGANG"; else GRUPPE="rg-ownrun-ki"; fi

FREI=$(az cognitiveservices usage list --subscription "$KI_ABO" --location "$KI_ORT" --query "[?name.value=='AIServices.GlobalStandard.$KI_NAME.Azure'].limit | [0]" -o tsv | cut -d. -f1)
if [ "${FREI:-0}" -lt "$MENGE" ]; then
  echo "Dieses Abo hat zu wenig Kontingent für $KI_NAME (${FREI:-0}, nötig $MENGE). Zwei Auswege:"
  echo "  KI_ABO auf ein Abo mit Kontingent setzen und infra/modell.sh noch einmal ausführen"
  echo "  oder einen Schlüssel von https://platform.claude.com eintragen: gh secret set OWNRUN_MODELL_SCHLUESSEL --repo $REPO"
  exit 0
fi

# Der Zugang, ohne Schlüssel. Herein kommt nur der Ausweis des Servers.
KI="ownrun-ki-$(printf %s "$KI_ABO" | { sha256sum 2>/dev/null || shasum -a 256; } | cut -c1-8)"
[ "$GRUPPE" = "$ZUGANG" ] || az group create --subscription "$KI_ABO" --name "$GRUPPE" --location "$KI_ORT" --tags projekt=ownrun --output none
if ! az cognitiveservices account show --subscription "$KI_ABO" --resource-group "$GRUPPE" --name "$KI" --output none 2>/dev/null; then
  az cognitiveservices account create --subscription "$KI_ABO" --resource-group "$GRUPPE" --name "$KI" --location "$KI_ORT" --kind AIServices --sku S0 --custom-domain "$KI" --tags projekt=ownrun --yes --output none
fi
KONTO="/subscriptions/$KI_ABO/resourceGroups/$GRUPPE/providers/Microsoft.CognitiveServices/accounts/$KI"
az resource update --ids "$KONTO" --set properties.disableLocalAuth=true --output none

# Die Rolle gibt es im ganzen Verzeichnis nur einmal. Kommt ein Abo dazu, muss sie es kennen.
ROLLE="Ownrun Modell nutzen"
DA=$(az role definition list --subscription "$ABO" --custom-role-only true --name "$ROLLE" --query '[0]' -o json)
NEU=$(DA="$DA" ROLLE="$ROLLE" ABOS="$ABO $KI_ABO" python3 - <<'PY'
import json, os
da = json.loads(os.environ['DA'] or 'null')
orte = {f'/subscriptions/{a}' for a in os.environ['ABOS'].split()}
if da and orte <= set(da['assignableScopes']): raise SystemExit
r = {'Name': os.environ['ROLLE'], 'Description': 'Ruft das Sprachmodell auf, sieht weder Schlüssel noch Einstellungen.', 'Actions': [],
     'DataActions': ['Microsoft.CognitiveServices/accounts/AIServices/providers/action'], 'AssignableScopes': sorted(orte | set(da['assignableScopes'] if da else []))}
if da: r['Id'] = da['name']
print(json.dumps(r))
PY
)
if [ -n "$NEU" ]; then
  if [ "$DA" = null ] || [ -z "$DA" ]; then tat=create; else tat=update; fi
  az role definition "$tat" --subscription "$ABO" --role-definition "$NEU" --output none
  sleep 20
fi
WER=$(az identity show --subscription "$ABO" --resource-group "$ZUGANG" --name id-ownrun-server --query principalId -o tsv)
for i in 1 2 3 4 5; do # Eine geänderte Rolle ist nicht überall sofort bekannt.
  az role assignment create --subscription "$KI_ABO" --assignee-principal-type ServicePrincipal --assignee-object-id "$WER" --role "$ROLLE" --scope "$KONTO" --output none && break
  [ "$i" = 5 ] && exit 1; sleep $((i * 10))
done

if [ -z "${FIRMA:-}" ] || [ -z "${LAND:-}" ] || [ -z "${BRANCHE:-}" ]; then
  echo "Zugang und Recht stehen: $KI in $GRUPPE"
  echo "Das Modell fehlt noch. Dafür braucht es FIRMA, LAND und BRANCHE, siehe oben in diesem Skript."
  exit 0
fi

# Mail an die Besitzer, bevor es teuer wird. Im Abo von Ownrun macht das schon infra/einrichten.sh.
if [ "$KI_ABO" != "$ABO" ]; then
  az rest --method PUT --url "https://management.azure.com/subscriptions/$KI_ABO/resourceGroups/$GRUPPE/providers/Microsoft.Consumption/budgets/ownrun-ki?api-version=2023-11-01" --output none --body "{\"properties\":{
    \"category\":\"Cost\",\"amount\":${BUDGET:-30},\"timeGrain\":\"Monthly\",\"timePeriod\":{\"startDate\":\"$(date -u +%Y-%m)-01T00:00:00Z\"},
    \"notifications\":{\"bei50\":{\"enabled\":true,\"operator\":\"GreaterThanOrEqualTo\",\"threshold\":50,\"contactEmails\":[],\"contactRoles\":[\"Owner\"]},\"bei100\":{\"enabled\":true,\"operator\":\"GreaterThanOrEqualTo\",\"threshold\":100,\"contactEmails\":[],\"contactRoles\":[\"Owner\"]}}}}" ||
    echo "Hinweis: Die Kostenwarnung für Claude ließ sich nicht anlegen."
fi

# Nur über diese Schnittstelle lassen sich die Angaben zur Firma mitgeben. Der Befehl „deployment create“ kennt sie nicht.
MODELL="https://management.azure.com$KONTO/deployments/$KI_NAME?api-version=2025-10-01-preview"
az rest --method PUT --url "$MODELL" --output none --body "$(KI_NAME="$KI_NAME" KI_FASSUNG="$KI_FASSUNG" MENGE="$MENGE" FIRMA="$FIRMA" LAND="$LAND" BRANCHE="$BRANCHE" python3 -c '
import json, os
e = os.environ
print(json.dumps({"sku": {"name": "GlobalStandard", "capacity": int(e["MENGE"])}, "properties": {
  "model": {"format": "Anthropic", "name": e["KI_NAME"], "version": e["KI_FASSUNG"]},
  "modelProviderData": {"organizationName": e["FIRMA"], "countryCode": e["LAND"], "industry": e["BRANCHE"]},
  "versionUpgradeOption": "NoAutoUpgrade"}}))')"
for i in $(seq 1 120); do # Microsoft nennt bis zu 20 Minuten, meist geht es schneller.
  STAND=$(az rest --method GET --url "$MODELL" --query properties.provisioningState -o tsv)
  case "$STAND" in Succeeded) break;; Failed|Canceled) echo "Azure hat das Modell nicht angelegt: $STAND"; exit 1;; esac
  sleep 10
done
[ "$STAND" = Succeeded ] || { echo "Das Modell ist nach 20 Minuten noch nicht fertig: $STAND"; exit 1; }

echo "Claude steht bereit. Als Secret eintragen: https://github.com/$REPO/settings/secrets/actions"
echo "OWNRUN_MODELL_ADRESSE  https://$KI.services.ai.azure.com/anthropic"
