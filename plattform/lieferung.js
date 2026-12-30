// Was im Azure des Kunden entsteht. Ownrun schreibt den Plan, der Browser des Menschen reicht ihn mit dessen eigener
// Anmeldung bei Azure ein. Der Server von Ownrun hat dort keine Rechte und bekommt den Azure-Ausweis nie zu sehen.
import { createHash } from 'node:crypto';

const BILD = 'mcr.microsoft.com/azurelinux/base/nodejs:24';

// Holt App und Datenbank-Motor einmal, prüft die Prüfsummen und legt sie im Azure des Kunden ab. Danach startet die App ohne Ownrun.
export const STARTER = `
const { createHash } = require('node:crypto'), fs = require('node:fs'), { gunzipSync } = require('node:zlib'), { join, dirname } = require('node:path');
(async () => {
  const e = process.env, ordner = e.OWNRUN_PAKETE || '/pakete', ziel = e.OWNRUN_ZIEL || '/tmp/ownrun';
  const hole = async (v, von, kopf) => {
    const datei = join(ordner, v + '.gz'), oeffne = b => { try { const t = gunzipSync(b); return createHash('sha256').update(t).digest('hex') === v ? JSON.parse(t) : null; } catch { return null; } };
    let t = fs.existsSync(datei) ? oeffne(fs.readFileSync(datei)) : null;
    for (let i = 0; !t && i < 20; i++) {
      try {
        const r = await fetch(von + v, { headers: kopf });
        if (!r.ok) throw new Error('Status ' + r.status);
        const b = Buffer.from(await r.arrayBuffer());
        t = oeffne(b);
        if (!t) throw new Error('Pruefsumme falsch');
        fs.writeFileSync(datei + '.neu', b); fs.renameSync(datei + '.neu', datei);
      } catch (x) { console.error('Paket noch nicht da:', x.message); await new Promise(r => setTimeout(r, 3000)); }
    }
    if (!t) throw new Error('Das Paket fehlt.');
    return t;
  };
  const lege = (wo, alle, art) => { for (const [n, i] of Object.entries(alle)) { const p = join(ziel, wo, n); fs.mkdirSync(dirname(p), { recursive: true }); fs.writeFileSync(p, i, art); } };
  const [app, motor] = await Promise.all([hole(e.OWNRUN_VERSION, e.OWNRUN_PAKET, { authorization: 'Bearer ' + e.OWNRUN_PAKET_SCHLUESSEL }), hole(e.OWNRUN_MOTOR, e.OWNRUN_MOTOR_ADRESSE)]);
  delete e.OWNRUN_PAKET_SCHLUESSEL;
  lege('app', app, 'utf8'); lege('motor', motor, 'base64');
  e.OWNRUN_PGLITE = 'file://' + join(ziel, 'motor/index.js'); e.OWNRUN_VORLAGE = join(ziel, 'motor/vorlage.tgz');
  await import('file://' + join(ziel, 'app/basis/start.js'));
})().catch(x => { console.error(x); process.exit(1); });`.trim();

// Hält den Speicherbedarf klein, damit der kleinste sinnvolle Container reicht.
export const SPARSAM = ['--liftoff-only', '--max-semi-space-size=8', '--max-old-space-size=400'];
const EINHAENGEN = 'dir_mode=0777,file_mode=0777,uid=1000,gid=1000,nobrl,cache=none';
export const kurzname = t => t.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').replace(/^[^a-z]+/, '').slice(0, 18).replace(/-+$/, '') || 'app';

export function plan({ app, version, nr, paketSchluessel, jwk, server, oberflaeche, erst, motor }) {
  const { gruppe, ort, mandant, kurz } = app.azure;
  const eigen = createHash('sha256').update(app.id).digest('hex').slice(0, 8), ordner = ['pakete', 'daten'];
  const n = { app: `${kurz}-${eigen}`.slice(0, 32), speicher: `ownrun${eigen}pakete`, umgebung: `umgebung-${eigen}` };
  const tags = { ownrun: app.id, app: kurz };

  const grundlage = [
    { type: 'Microsoft.Storage/storageAccounts', apiVersion: '2023-05-01', name: n.speicher, location: ort, tags, sku: { name: 'Standard_LRS' }, kind: 'StorageV2',
      properties: { minimumTlsVersion: 'TLS1_2', allowBlobPublicAccess: false, supportsHttpsTrafficOnly: true } },
    // Gelöschte Ordner lassen sich 30 Tage lang zurückholen.
    { type: 'Microsoft.Storage/storageAccounts/fileServices', apiVersion: '2023-05-01', name: `${n.speicher}/default`, properties: { shareDeleteRetentionPolicy: { enabled: true, days: 30 } },
      dependsOn: [`[resourceId('Microsoft.Storage/storageAccounts', '${n.speicher}')]`] },
    ...ordner.map(o => ({ type: 'Microsoft.Storage/storageAccounts/fileServices/shares', apiVersion: '2023-05-01', name: `${n.speicher}/default/${o}`, properties: { shareQuota: 5 },
      dependsOn: [`[resourceId('Microsoft.Storage/storageAccounts/fileServices', '${n.speicher}', 'default')]`] })),
    { type: 'Microsoft.App/managedEnvironments', apiVersion: '2025-01-01', name: n.umgebung, location: ort, tags,
      properties: { appLogsConfiguration: { destination: null }, workloadProfiles: [{ name: 'Consumption', workloadProfileType: 'Consumption' }] } },
    ...ordner.map(o => ({ type: 'Microsoft.App/managedEnvironments/storages', apiVersion: '2025-01-01', name: `${n.umgebung}/${o}`,
      properties: { azureFile: { accountName: n.speicher, accountKey: `[listKeys(resourceId('Microsoft.Storage/storageAccounts', '${n.speicher}'), '2023-05-01').keys[0].value]`, shareName: o, accessMode: 'ReadWrite' } },
      dependsOn: [`[resourceId('Microsoft.App/managedEnvironments', '${n.umgebung}')]`, `[resourceId('Microsoft.Storage/storageAccounts/fileServices/shares', '${n.speicher}', 'default', '${o}')]`] }))
  ];

  const container = {
    type: 'Microsoft.App/containerApps', apiVersion: '2025-01-01', name: n.app, location: ort, tags,
    properties: {
      environmentId: `[resourceId('Microsoft.App/managedEnvironments', '${n.umgebung}')]`, workloadProfileName: 'Consumption',
      configuration: {
        activeRevisionsMode: 'Single', ingress: { external: true, targetPort: 8080, transport: 'http', allowInsecure: false },
        secrets: [{ name: 'paket-schluessel', value: "[parameters('paketSchluessel')]" }]
      },
      template: {
        containers: [{
          name: 'app', image: BILD, command: ['node', ...SPARSAM, '-e', STARTER], resources: { cpu: 0.5, memory: '1Gi' },
          env: Object.entries({
            PORT: '8080', NODE_ENV: 'production', OWNRUN_VERSION: version, OWNRUN_APP: app.id, OWNRUN_ANMELDUNG: oberflaeche, OWNRUN_PRUEFSCHLUESSEL: jwk, OWNRUN_PAKET: `${server}/pakete/${app.id}/`,
            OWNRUN_MOTOR: motor, OWNRUN_MOTOR_ADRESSE: `${server}/motor/`, OWNRUN_DATEN: '/daten'
          }).map(([name, value]) => ({ name, value })).concat({ name: 'OWNRUN_PAKET_SCHLUESSEL', secretRef: 'paket-schluessel' }),
          volumeMounts: ordner.map(o => ({ volumeName: o, mountPath: '/' + o })),
          probes: [{ type: 'Startup', httpGet: { path: '/ownrun/stand', port: 8080 }, periodSeconds: 5, failureThreshold: 48 }]
        }],
        // Ohne Zwischenspeicher: Was gespeichert ist, liegt wirklich im Azure und ist für das nächste Exemplar sofort sichtbar.
        volumes: ordner.map(o => ({ name: o, storageType: 'AzureFile', storageName: o, mountOptions: EINHAENGEN })),
        // Höchstens ein Exemplar: Nur eins darf die Daten schreiben, und es begrenzt die Kosten nach oben. Ohne Besuch schläft die App und kostet nichts.
        scale: { minReplicas: 0, maxReplicas: 1 }
      }
    },
    ...(erst && { dependsOn: ordner.map(o => `[resourceId('Microsoft.App/managedEnvironments/storages', '${n.umgebung}', '${o}')]`) })
  };

  return {
    gruppe, ort, abo: app.azure.abo, mandant, tags, name: `ownrun-v${nr}-${Date.now().toString(36)}`, erst, version,
    // Nicht jeder Azure-Vertrag kennt Budgets. Deshalb ein eigener Schritt, der das Online-Stellen nicht aufhält.
    // Nach oben begrenzt sind die Kosten ohnehin durch die feste Größe: höchstens ein kleines Exemplar der App.
    ...(erst && { budget: { name: 'ownrun-kostenwarnung', properties: {
      category: 'Cost', amount: app.grenze.betrieb_eur, timeGrain: 'Monthly', timePeriod: { startDate: new Date().toISOString().slice(0, 8) + '01T00:00:00Z' },
      notifications: Object.fromEntries([80, 100].map(p => [`bei${p}`, { enabled: true, operator: 'GreaterThanOrEqualTo', threshold: p, thresholdType: 'Actual', contactEmails: [app.mail], locale: 'de-de' }]))
    } } }),
    parameter: { paketSchluessel: { value: paketSchluessel } },
    vorlage: {
      $schema: 'https://schema.management.azure.com/schemas/2019-04-01/deploymentTemplate.json#', contentVersion: '1.0.0.0',
      parameters: { paketSchluessel: { type: 'securestring' } },
      resources: erst ? [...grundlage, container] : [container],
      outputs: { adresse: { type: 'string', value: `[reference(resourceId('Microsoft.App/containerApps', '${n.app}')).configuration.ingress.fqdn]` } }
    }
  };
}
