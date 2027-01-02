// Server und Werkstatt. Läuft nach infra/main.bicep, sobald die Bilder hochgeladen sind.
targetScope = 'resourceGroup'

param ort string = 'westeurope'
param bilder string = 'ghcr.io/ownrun-by-kontorstack'
param fassung string
param server string
param oberflaeche string
param tresor string
param clientId string
// Einer von beiden Wegen zum Sprachmodell: die Adresse in Azure oder ein eigener Schlüssel von Anthropic. Fehlen beide, läuft Ownrun, baut aber nichts.
@secure()
param modellAdresse string = ''
@secure()
param modellSchluessel string = ''
// Muss zu KI_NAME in infra/modell.sh passen.
param modell string = 'claude-sonnet-5-5'
param serverIdentitaet { id: string, name: string, clientId: string }

var tags = { projekt: 'ownrun' }
var werkstattBild = '${bilder}/ownrun-werkstatt:${fassung}'

// Die Werkstatt hat keinen Ausweis in Azure. Es gibt dort also nichts, was ein Lauf missbrauchen könnte.
resource werkstatt 'Microsoft.App/jobs@2025-01-01' = {
  name: 'ownrun-werkstatt'
  location: ort
  tags: tags
  properties: {
    environmentId: resourceId('Microsoft.App/managedEnvironments', 'ownrun-werkstatt')
    workloadProfileName: 'Consumption'
    configuration: {
      triggerType: 'Manual'
      replicaTimeout: 1800
      replicaRetryLimit: 0
      manualTriggerConfig: { parallelism: 1, replicaCompletionCount: 1 }
    }
    template: { containers: [{ name: 'werkstatt', image: werkstattBild, resources: { cpu: 1, memory: '2Gi' } }] }
  }
}

resource app 'Microsoft.App/containerApps@2025-01-01' = {
  name: 'ownrun-server'
  location: ort
  tags: tags
  identity: { type: 'UserAssigned', userAssignedIdentities: { '${serverIdentitaet.id}': {} } }
  properties: {
    environmentId: resourceId('Microsoft.App/managedEnvironments', 'ownrun-server')
    workloadProfileName: 'Consumption'
    configuration: {
      activeRevisionsMode: 'Single'
      ingress: { external: true, targetPort: 8080, transport: 'http', allowInsecure: false }
      secrets: concat(empty(modellAdresse) ? [] : [{ name: 'modell-adresse', value: modellAdresse }], empty(modellSchluessel) ? [] : [{ name: 'modell-schluessel', value: modellSchluessel }])
    }
    template: {
      containers: [{
        name: 'server'
        image: '${bilder}/ownrun-server:${fassung}'
        resources: { cpu: json('0.5'), memory: '1Gi' }
        env: concat([
          { name: 'PORT', value: '8080' }
          { name: 'NODE_ENV', value: 'production' }
          { name: 'OWNRUN_FASSUNG', value: fassung }
          { name: 'OWNRUN_ADRESSE', value: 'https://${server}' }
          { name: 'OWNRUN_OBERFLAECHE', value: 'https://${oberflaeche}' }
          { name: 'OWNRUN_CLIENT_ID', value: clientId }
          { name: 'OWNRUN_KEYVAULT', value: tresor }
          { name: 'OWNRUN_MODELL', value: modell }
          { name: 'OWNRUN_WERKSTATT_JOB', value: werkstatt.id }
          { name: 'OWNRUN_BILD', value: werkstattBild }
          { name: 'OWNRUN_DATEN', value: '/daten' }
          { name: 'AZURE_CLIENT_ID', value: serverIdentitaet.clientId }
        ], empty(modellAdresse) ? [] : [{ name: 'OWNRUN_MODELL_ADRESSE', secretRef: 'modell-adresse' }], empty(modellSchluessel) ? [] : [{ name: 'OWNRUN_MODELL_SCHLUESSEL', secretRef: 'modell-schluessel' }])
        volumeMounts: [{ volumeName: 'daten', mountPath: '/daten' }]
        probes: [
          { type: 'Startup', httpGet: { path: '/gesund', port: 8080 }, periodSeconds: 5, failureThreshold: 30 }
          { type: 'Liveness', httpGet: { path: '/gesund', port: 8080 }, periodSeconds: 30, failureThreshold: 4 }
        ]
      }]
      // Ohne Zwischenspeicher, siehe plattform/lieferung.js.
      volumes: [{ name: 'daten', storageType: 'AzureFile', storageName: 'daten', mountOptions: 'dir_mode=0700,file_mode=0600,uid=1000,gid=1000,nobrl,cache=none' }]
      // Höchstens einer: Er schreibt die Daten, und die Leitungen zu den Vorschauen hängen an ihm. Ohne Nutzung schläft er und kostet nichts.
      scale: { minReplicas: 0, maxReplicas: 1 }
    }
  }
}
output adresse string = app.properties.configuration.ingress.fqdn
