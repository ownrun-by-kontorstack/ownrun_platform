// Alles, was Ownrun selbst in Azure braucht. Die Pipeline spielt diese Datei bei jedem Lauf ein.
targetScope = 'resourceGroup'

@description('Name der Web-App. Er muss nur in dieser Ressourcengruppe eindeutig sein.')
param name string = 'ownrun-dashboard'

@description('Ort für die Verwaltung. Die Seiten selbst liefert Azure weltweit aus.')
param ort string = 'westeurope'

@description('Eigene Adresse, zum Beispiel app.ownrun.org. Erst setzen, wenn der CNAME im DNS steht.')
param domain string = ''

resource dashboard 'Microsoft.Web/staticSites@2024-04-01' = {
  name: name
  location: ort
  sku: {
    name: 'Free'
    tier: 'Free'
  }
  tags: {
    projekt: 'ownrun'
  }
  properties: {
    allowConfigFileUpdates: true
    stagingEnvironmentPolicy: 'Disabled'
  }
}

resource eigeneAdresse 'Microsoft.Web/staticSites/customDomains@2024-04-01' = if (!empty(domain)) {
  parent: dashboard
  name: empty(domain) ? 'leer' : domain
  properties: {
    validationMethod: 'cname-delegation'
  }
}

output name string = dashboard.name
output adresse string = dashboard.properties.defaultHostname
