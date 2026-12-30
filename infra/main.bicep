// Grundlage von Ownrun in Azure. Die Pipeline spielt diese Datei bei jedem Lauf ein, danach infra/server.bicep.
targetScope = 'resourceGroup'

@description('Name der Web-App. Er muss nur in dieser Ressourcengruppe eindeutig sein.')
param name string = 'ownrun-dashboard'

@description('Ort für alles. Die Seiten selbst liefert Azure weltweit aus.')
param ort string = 'westeurope'

@description('Eigene Adresse, zum Beispiel app.ownrun.org. Erst setzen, wenn der CNAME im DNS steht.')
param domain string = ''

var eigen = uniqueString(resourceGroup().id)
var tags = { projekt: 'ownrun' }

resource dashboard 'Microsoft.Web/staticSites@2024-04-01' = {
  name: name
  location: ort
  sku: { name: 'Free', tier: 'Free' }
  tags: tags
  properties: { allowConfigFileUpdates: true, stagingEnvironmentPolicy: 'Disabled' }
}

resource eigeneAdresse 'Microsoft.Web/staticSites/customDomains@2024-04-01' = if (!empty(domain)) {
  parent: dashboard
  name: empty(domain) ? 'leer' : domain
  properties: { validationMethod: 'cname-delegation' }
}

// Damit unterschreibt Ownrun den Eintritt in Apps. Der Schlüssel verlässt den Tresor nie.
resource tresor 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: 'ownrun-${eigen}'
  location: ort
  tags: tags
  properties: {
    tenantId: subscription().tenantId
    sku: { family: 'A', name: 'standard' }
    enableRbacAuthorization: true
    enableSoftDelete: true
    enablePurgeProtection: true
  }
  resource eintritt 'keys' = {
    name: 'eintritt'
    properties: { kty: 'EC', curveName: 'P-256', keyOps: ['sign', 'verify'] }
  }
}

// Hier liegen Ownruns Daten. Ein eigener Datenbank-Server würde auch ohne Nutzung jeden Monat kosten (grundgeruest/basis/ablage.js).
resource speicher 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: 'ownrun${eigen}'
  location: ort
  tags: tags
  sku: { name: 'Standard_LRS' }
  kind: 'StorageV2'
  properties: { minimumTlsVersion: 'TLS1_2', allowBlobPublicAccess: false, supportsHttpsTrafficOnly: true }
  resource dateien 'fileServices' = {
    name: 'default'
    properties: { shareDeleteRetentionPolicy: { enabled: true, days: 30 } }
    resource daten 'shares' = {
      name: 'daten'
      properties: { shareQuota: 20 }
    }
  }
}

resource protokoll 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: 'ownrun-protokoll'
  location: ort
  tags: tags
  properties: { sku: { name: 'PerGB2018' }, retentionInDays: 30, workspaceCapping: { dailyQuotaGb: json('0.2') } }
}

// Zwei getrennte Umgebungen: Was in der Werkstatt läuft, hat den Server nicht als Nachbarn.
resource umgebungen 'Microsoft.App/managedEnvironments@2025-01-01' = [for n in ['ownrun-server', 'ownrun-werkstatt']: {
  name: n
  location: ort
  tags: tags
  properties: {
    appLogsConfiguration: { destination: 'log-analytics', logAnalyticsConfiguration: { customerId: protokoll.properties.customerId, sharedKey: protokoll.listKeys().primarySharedKey } }
    workloadProfiles: [{ name: 'Consumption', workloadProfileType: 'Consumption' }]
  }
}]

// Nur die Umgebung des Servers kommt an die Daten, die der Werkstatt nicht.
resource ablage 'Microsoft.App/managedEnvironments/storages@2025-01-01' = {
  parent: umgebungen[0]
  name: 'daten'
  properties: { azureFile: { accountName: speicher.name, accountKey: speicher.listKeys().keys[0].value, shareName: speicher::dateien::daten.name, accessMode: 'ReadWrite' } }
}

output name string = dashboard.name
output adresse string = empty(domain) ? dashboard.properties.defaultHostname : domain
output azureAdresse string = dashboard.properties.defaultHostname
output server string = 'ownrun-server.${umgebungen[0].properties.defaultDomain}'
output tresor string = 'https://${tresor.name}${environment().suffixes.keyvaultDns}'
