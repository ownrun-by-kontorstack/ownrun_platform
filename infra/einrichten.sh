#!/usr/bin/env bash
# Einmal ausführen, in der Azure Cloud Shell (https://shell.azure.com).
# Danach darf GitHub in genau einer Ressourcengruppe arbeiten. Es entsteht kein Passwort und kein Schlüssel.
set -euo pipefail

REPO="ownrun-by-kontorstack/ownrun_platform"
# Repos, die nach dem 15.07.2026 angelegt wurden, weisen sich mit Namen und fester Nummer aus.
AUSWEIS="repo:ownrun-by-kontorstack@375350172/ownrun_platform@1517285080:ref:refs/heads/main"
ORT="westeurope"
GRUPPE="rg-ownrun"            # hier arbeitet die Pipeline
ZUGANG="rg-ownrun-zugang"     # hier liegt ihr Ausweis, die Pipeline selbst kommt nicht heran
IDENTITAET="id-ownrun-github"

echo "Abo: $(az account show --query name -o tsv)"

az provider register --namespace Microsoft.Web --wait
az provider register --namespace Microsoft.ManagedIdentity --wait
az group create --name "$GRUPPE" --location "$ORT" --tags projekt=ownrun --output none
az group create --name "$ZUGANG" --location "$ORT" --tags projekt=ownrun --output none
az identity create --resource-group "$ZUGANG" --name "$IDENTITAET" --location "$ORT" --output none
az identity federated-credential create --resource-group "$ZUGANG" --identity-name "$IDENTITAET" --name github-main \
  --issuer https://token.actions.githubusercontent.com --subject "$AUSWEIS" --audiences api://AzureADTokenExchange --output none

WER=$(az identity show --resource-group "$ZUGANG" --name "$IDENTITAET" --query principalId -o tsv)
az role assignment create --assignee-object-id "$WER" --assignee-principal-type ServicePrincipal --role Contributor \
  --scope "$(az group show --name "$GRUPPE" --query id -o tsv)" --output none

echo
echo "Fertig. Trage diese drei Werte ein unter https://github.com/$REPO/settings/variables/actions"
echo "AZURE_CLIENT_ID        $(az identity show --resource-group "$ZUGANG" --name "$IDENTITAET" --query clientId -o tsv)"
echo "AZURE_TENANT_ID        $(az account show --query tenantId -o tsv)"
echo "AZURE_SUBSCRIPTION_ID  $(az account show --query id -o tsv)"
