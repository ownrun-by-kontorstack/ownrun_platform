// Klickbarer Prototyp des Ownrun-Dashboards. Kein Produktcode: alle Daten sind Beispiele, nichts wird gespeichert.
{
const $ = s => document.querySelector(s);
const esc = t => String(t).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const FIRMA = 'deine-firma.de';
const WER = {
  ich: ['Nur ich', 'Gut zum Ausprobieren.'],
  personen: ['Bestimmte Personen', 'Du wählst aus, wer.'],
  team: ['Alle im Team', 'Jeder, der unter „Team“ steht.'],
  welt: ['Jeder im Internet', 'Auch Fremde, ohne Anmeldung.']
};
// Die neun Aufgaben aus den Produktprinzipien, so gesagt, dass man nichts nachschlagen muss.
const AUFGABEN = ['Platz reserviert','Weg zurück bereit','Adresse vergeben','Anmeldung an','Passwörter im Tresor','Daten gesichert','Aufpasser wach','Pflege geplant','Kosten im Blick'];

/* ---------- Beispieldaten ---------- */
const TEAM = [
  {name:'Du', mail:'du@'+FIRMA, chef:true},
  {name:'Mara Vogt', mail:'mara.vogt@'+FIRMA},
  {name:'Jonas Petersen', mail:'jonas.petersen@'+FIRMA},
  {name:'Aylin Demir', mail:'aylin.demir@'+FIRMA},
  {name:'Ralf Kunze', mail:'ralf.kunze@'+FIRMA}
];
const leer = () => ({szene:'leer', apps:[], team:[TEAM[0]], grenze:50, konten:[], meldungen:'du@'+FIRMA});
const normal = () => ({
  szene:'normal', grenze:50, meldungen:'du@'+FIRMA, konten:['info@'+FIRMA], team:TEAM.map(p=>({...p})),
  apps:[
    {id:'urlaubsplaner', name:'Urlaubsplaner', adr:'urlaub', an:true, wer:'team', leute:[], nutzer:4, kosten:14, konto:'info@'+FIRMA, akt:0,
      neu:'Man kann jetzt eine Vertretung eintragen.',
      versionen:[{wann:'18. Dezember', was:'Resturlaub wird angezeigt'},{wann:'2. Dezember', was:'Kalender für das ganze Team'},{wann:'14. November', was:'Erste Version'}]},
    {id:'inventarliste', name:'Inventarliste', adr:'inventar', an:true, wer:'personen', leute:['Mara Vogt','Ralf Kunze'], nutzer:2, kosten:9, konto:'info@'+FIRMA, akt:0,
      versionen:[{wann:'9. Dezember', was:'Suche nach Raum'},{wann:'27. November', was:'Erste Version'}]},
    {id:'schichtplan', name:'Schichtplan', adr:'schicht', an:false, wer:'ich', leute:[], nutzer:0, kosten:0, konto:null, akt:0,
      versionen:[{wann:'21. Dezember', was:'Erste Version'}]}
  ],
  bereit:{name:'Reisekosten', adr:'reisekosten'}
});
const kaputt = () => { const s = normal(); s.szene = 'kaputt'; s.bereit = null; s.apps[0].neu = null; s.apps[0].abgelehnt = true; s.apps[1].konto_kaputt = true; return s; };
const SZENEN = {normal, kaputt, leer};

let S = normal();
let weg = null; // Zustand beim Einschalten einer neuen App
let uhren = [];
const app = id => S.apps.find(a => a.id === id);
const adresse = a => a.adr + '.' + FIRMA;
const werText = a => a.wer === 'personen' ? (a.leute.length ? 'Du und ' + (a.leute.length === 1 ? a.leute[0] : a.leute.length + ' andere') : 'Nur ich') : WER[a.wer][0];
const summe = () => S.apps.reduce((n, a) => n + a.kosten, 0);
const plural = (n, eins, viele) => n + ' ' + (n === 1 ? eins : viele);

/* ---------- Bausteine ---------- */
const schalter = (an, name, act, extra='') => `<button type="button" class="sw ${extra}" role="switch" aria-checked="${an}" aria-label="${esc(name)}" data-act="${act}"><i></i></button>`;
// Das eine Muster für alles: Frage, Antwort, höchstens ein Knopf.
const frage = (f, a, knopf='', zusatz='') => `<li><div><div class="f">${f}</div><div class="a">${a}</div>${zusatz ? `<div class="z">${zusatz}</div>` : ''}</div>${knopf}</li>`;
const aendern = (act, was) => `<button type="button" class="k text" data-act="${act}" aria-label="${esc(was)} ändern">Ändern</button>`;

/* ---------- Seiten ---------- */
function seiteApps() {
  if (!S.apps.length) return `<div class="leerbild"><div><h1 tabindex="-1">Welche App liegt noch auf deinem Laptop?</h1>
    <p class="unter">Bring sie online. Drei Fragen, ein Schalter, fertig.</p>
    <div class="reihe" style="margin-top:32px"><a class="k haupt gross" href="#neu">App online bringen</a></div></div>
    ${schalter(false, 'App online bringen', 'neu', 'riese')}</div>`;
  const z = [];
  S.apps.forEach(a => {
    if (a.konto_kaputt) z.push(['rot', a.name + ' kann keine Mails mehr verschicken', `Das Passwort von ${esc(a.konto)} wurde geändert. Melde dich einmal neu an, dann geht es weiter.`, `anmelden:${a.id}`, 'Neu anmelden']);
    if (a.abgelehnt === 'wartet') z.push(['', a.name + ' wartet auf deine KI', 'Sobald die neue Version da ist, siehst du sie hier.', `ki:${a.id}`, 'Text noch einmal ansehen']);
    else if (a.abgelehnt) z.push(['', a.name + ': Neue Version hatte einen Fehler', 'Wir haben sie nicht veröffentlicht. Die alte läuft weiter, niemand hat etwas gemerkt.', `ki:${a.id}`, 'Von deiner KI beheben lassen']);
  });
  if (S.bereit) z.push(['', S.bereit.name + ' ist bereit', 'Deine KI hat die App an Ownrun geschickt. Jetzt fehlst nur noch du.', 'bereit', 'Einschalten']);
  S.apps.forEach(a => { if (a.neu) z.push(['', a.name + ' hat eine neue Version', esc(a.neu), `veroeffentlichen:${a.id}`, 'Veröffentlichen']); });
  const an = S.apps.filter(a => a.an).length, rot = S.apps.filter(a => a.konto_kaputt).length;
  z.sort((x, y) => (y[0] === 'rot') - (x[0] === 'rot'));
  return `<div class="kopf"><div><h1 tabindex="-1">${rot ? 'Eine App braucht dich.' : an ? 'Alles läuft.' : 'Alle Apps sind aus.'}</h1>
    <p class="unter">${plural(an, 'App ist', 'Apps sind')} online${S.apps.length - an ? `, ${plural(S.apps.length - an, 'ist', 'sind')} aus` : ''}.</p></div>
    <a class="k ${z.length ? 'neben' : 'haupt'}" href="#neu">App online bringen</a></div>
    ${z.length ? `<div class="warten">${z.map(([k, t, p, act, b], i) => `<section class="zettel ${k}"><div><h2>${esc(t)}</h2><p>${p}</p></div><button type="button" class="k ${i ? 'neben' : 'haupt'}" data-act="${act}">${b}</button></section>`).join('')}</div>` : ''}
    <ul class="liste" aria-label="Deine Apps">${S.apps.map(a => `<li>
      <a class="name" href="#app-${a.id}"><span class="bild" aria-hidden="true">${esc(a.name[0])}</span><span><strong>${esc(a.name)}</strong><small>${esc(adresse(a))}</small></span></a>
      <span class="mitte leise">${esc(werText(a))}</span>
      <span class="zustand"><b class="${a.an ? '' : 'off'}">${a.an ? 'Online' : 'Aus'}</b>${schalter(a.an, a.name + ' online', 'schalten:' + a.id)}</span></li>`).join('')}</ul>`;
}

function seiteApp(a) {
  const v = a.versionen[a.akt];
  return `<a class="zurueck" href="#apps">‹ Alle Apps</a>
    <h1 tabindex="-1">${esc(a.name)}</h1>
    ${a.konto_kaputt ? `<div class="warten"><section class="zettel rot"><div><h2>Kann keine Mails mehr verschicken</h2><p>Das Passwort von ${esc(a.konto)} wurde geändert.</p></div><button type="button" class="k haupt" data-act="anmelden:${a.id}">Neu anmelden</button></section></div>` : ''}
    ${a.neu ? `<div class="warten"><section class="zettel"><div><h2>Neue Version</h2><p>${esc(a.neu)}</p></div><button type="button" class="k haupt" data-act="veroeffentlichen:${a.id}">Veröffentlichen</button></section></div>` : ''}
    <div class="zwei"><div><ul class="fragen">
      ${frage('Wer darf rein?', esc(werText(a)), aendern('wer:' + a.id, 'Wer rein darf'), a.nutzer ? plural(a.nutzer, 'Person hat', 'Personen haben') + ' sie diese Woche benutzt.' : '')}
      ${frage('Wie ist sie erreichbar?', esc(adresse(a)), aendern('adresse:' + a.id, 'Adresse'))}
      ${a.konto ? frage('Von wem kommen ihre Mails?', esc(a.konto), aendern('konto:' + a.id, 'Mail-Konto')) : ''}
      ${frage('Welche Version läuft?', a.akt ? 'Eine ältere, vom ' + esc(v.wann) : v.wann === 'Heute' ? 'Die neueste, von heute' : 'Die neueste, vom ' + esc(v.wann), '', esc(v.was) + '.')}
      ${frage('Was kostet sie?', a.kosten + ' € im Dezember', '', a.an ? '' : 'Ausgeschaltete Apps kosten nichts.')}
    </ul>
    <div class="hilfe"><button type="button" class="k neben" data-act="hilfe:${a.id}">Etwas stimmt nicht</button></div></div>
    <div class="tafel">${schalter(a.an, a.name + ' online', 'schalten:' + a.id, 'riese')}
      <div class="stand"><strong class="${a.an ? '' : 'off'}">${a.an ? 'Online' : 'Aus'}</strong><span class="leise">${a.an ? (a.konto_kaputt ? 'Braucht dich' : 'Alles in Ordnung') : 'Deine Daten sind sicher'}</span></div>
      <div class="reihe"><button type="button" class="k neben" data-act="oeffnen">App öffnen</button><button type="button" class="k text" data-act="link:${a.id}">Link kopieren</button></div>
    </div></div>`;
}

function seiteTeam() {
  const drin = p => p.chef ? 'Verwaltet alle Apps' : S.apps.filter(a => a.wer === 'team' || a.wer === 'personen' && a.leute.includes(p.name)).map(a => esc(a.name)).join(', ') || 'Noch keine App';
  return `<h1 tabindex="-1">${S.team.length > 1 ? S.team.length + ' Personen im Team.' : 'Noch bist du allein.'}</h1>
    <p class="unter">Wer hier steht, kann deine Apps benutzen. In welche jemand darf, legst du bei der App fest.</p>
    <form class="an" data-form="einladen"><label for="einladen">Wen möchtest du einladen?<input id="einladen" type="email" required autocomplete="off" placeholder="name@${FIRMA}"></label><button class="k haupt" style="min-height:52px">Einladen</button></form>
    <ul class="liste voll" aria-label="Dein Team">${S.team.map((p, i) => `<li><span class="name"><span class="bild" aria-hidden="true">${esc(p.name[0].toUpperCase())}</span><span><strong>${esc(p.name)}</strong><small>${esc(p.mail)}</small></span></span>
      <span></span>${p.chef ? '<span></span>' : `<button type="button" class="k text" data-act="raus:${i}" aria-label="${esc(p.name)} entfernen">Entfernen</button>`}<span class="mitte leise" style="grid-column:1/-1;padding:0 0 16px 64px;margin-top:-12px">${drin(p)}</span></li>`).join('')}</ul>`;
}

function seiteKosten() {
  const m = Math.max(1, ...S.apps.map(a => a.kosten));
  return `<h1 tabindex="-1">${summe()} € im Dezember.</h1>
    <p class="unter">So viel kosten deine Apps bis heute zusammen.</p>
    <ul class="liste" style="border:0;margin-top:28px">${S.apps.map(a => `<li style="border:0;grid-template-columns:minmax(0,1fr) auto;padding:12px 0"><div><strong style="font-weight:600">${esc(a.name)}</strong><div class="balken"><i style="width:${a.kosten / m * 100}%"></i></div></div><span class="betrag" style="min-width:56px;text-align:right;align-self:end;line-height:1">${a.kosten} €</span></li>`).join('')}</ul>
    <ul class="fragen" style="margin-top:36px">${frage('Wann sollen wir dich warnen?', 'Bei ' + S.grenze + ' € im Monat', aendern('grenze', 'Warnung'), 'Du bekommst dann eine Mail. Deine Apps laufen weiter.')}</ul>`;
}

const seiteEinstellungen = () => `<h1 tabindex="-1">Einstellungen</h1>
  <ul class="fragen" style="margin-top:36px">
    ${frage('Unter welchem Namen laufen deine Apps?', FIRMA, '', 'Jede App bekommt davor ihren eigenen Namen, zum Beispiel urlaub.' + FIRMA + '.')}
    ${frage('Wohin schicken wir dir Nachrichten?', esc(S.meldungen), aendern('meldungen', 'Mail-Adresse'), 'Nur, wenn du etwas tun musst.')}
    ${frage('Will deine IT mehr wissen?', 'Alles Technische auf einer Seite', '<a class="k text" href="#it">Ansehen</a>', 'Du selbst brauchst das nicht.')}
  </ul>
  <p class="reihe" style="margin-top:28px"><a class="k text" href="https://www.kontorstack.com/imprint">Impressum</a><a class="k text" href="https://www.kontorstack.com/privacy">Datenschutz</a></p>`;

const IT = [
  ['Laufzeit','Rechenleistung und Skalierung, getrennt pro Kunde und App'],
  ['Auslieferung','Build, unveränderliche Versionen, stufenweiser Rollout, Rollback'],
  ['Netz','Domain, Zertifikat, Firewall, DDoS-Schutz, ausgehende Verbindungen'],
  ['Zugriff','Login der Nutzer, eigene Rolle je Dienst'],
  ['Schlüssel','Secrets ablegen, zuteilen und erneuern'],
  ['Daten','Datenbank und Dateien, Verschlüsselung, Backup, Wiederherstellung'],
  ['Überwachung','Logs, Messwerte, Alarme, Protokoll aller Änderungen'],
  ['Pflege','Updates für System und Laufzeitumgebung'],
  ['Kosten','Verbrauch, Limits, Abschalten bei Leerlauf']
];
const seiteIT = () => `<a class="zurueck" href="#einstellungen">‹ Einstellungen</a><h1 tabindex="-1">Für deine IT</h1>
  <p class="unter">Diese neun Aufgaben übernimmt Ownrun bei jeder App. Der Maßstab sind OWASP und ISO 27001. Das ist die einzige Seite mit Fachwörtern.</p>
  <div class="reihe" style="margin-top:26px"><button type="button" class="k haupt" data-act="itlink">Link für die IT kopieren</button></div>
  <ul class="fragen" style="margin-top:32px">${IT.map(([a, b]) => frage(a, `<span style="font-weight:500;font-size:17px">${b}</span>`)).join('')}</ul>`;

/* ---------- Einschalten: eine Frage pro Bildschirm ---------- */
const SATZ = 'Bring meine App online. So geht es: ownrun.org/start/k7m2';
function seiteNeu() {
  const w = weg;
  const oben = r => `<div class="oben"><span>${r}</span><a class="k text" href="#apps" style="color:inherit">${w.schritt === 'laeuft' || w.schritt === 'startet' ? 'Schließen' : 'Abbrechen'}</a></div>`;
  if (w.schritt === 'woher') return oben('Neue App') + `<h1 tabindex="-1">Womit hast du deine App gebaut?</h1><div class="wahl">
      ${[['claude','Mit Claude','Claude schickt sie direkt hierher.'],['andere','Mit einer anderen KI','Geht genauso.'],['datei','Ich habe eine Datei','Du wählst sie einfach aus.']].map(([k, t, p]) => `<button type="button" class="karte" data-act="woher:${k}"><div><strong>${t}</strong><span>${p}</span></div></button>`).join('')}</div>`;
  if (w.schritt === 'satz') return oben('Neue App') + `<h1 tabindex="-1">Sag deiner KI diesen Satz.</h1><p class="unter">Kopiere ihn und füge ihn dort ein, wo du deine App gebaut hast.</p>
      <div class="satz"><q>${SATZ}</q><button type="button" class="k haupt" data-act="satz">Satz kopieren</button></div>
      <p class="leise" role="status">${w.kopiert ? 'Kopiert. Sobald deine App hier ist, geht es von allein weiter.' : 'Danach geht es hier von allein weiter.'}</p>`;
  if (w.schritt === 'datei') return oben('Neue App') + `<h1 tabindex="-1">Wähle deine Datei aus.</h1><p class="unter">Meistens endet sie auf .zip.</p>
      <div class="satz"><button type="button" class="k haupt" data-act="datei">Datei auswählen</button></div>`;
  if (w.schritt === 'wer') return oben('Noch 2 Fragen') + `<h1 tabindex="-1">Wer darf rein?</h1><p class="unter">In die App ${esc(w.name)}. Du kannst das jederzeit ändern.</p>
      <form data-form="wegwer">${werWahl(w)}<button class="k haupt gross">Weiter</button></form>`;
  if (w.schritt === 'konto') return oben('Noch 1 Frage') + `<h1 tabindex="-1">${esc(w.name)} möchte Mails verschicken. Von wem?</h1>
      <div class="wahl">${S.konten.map(k => `<button type="button" class="karte" data-act="wegkonto:${esc(k)}"><div><strong>${esc(k)}</strong><span>Schon verbunden</span></div></button>`).join('')}
      <button type="button" class="karte" data-act="wegkonto:du@${FIRMA}"><div><strong>${S.konten.length ? 'Anderes Konto' : 'Mit deinem Mail-Konto'}</strong><span>Du meldest dich dort einmal an.</span></div></button>
      <button type="button" class="karte" data-act="wegkonto:"><div><strong>Erst mal keine Mails</strong><span>Alles andere geht trotzdem.</span></div></button></div>`;
  const fertig = w.schritt === 'laeuft', laeuft = w.schritt === 'startet', allein = fertig && werText(app(w.id)) === 'Nur ich';
  return oben(fertig ? 'Geschafft' : 'Letzter Schritt') + `<h1 tabindex="-1" id="startwort">${fertig ? esc(w.name) + ' läuft.' : laeuft ? 'Einen Moment.' : 'Schalter an.'}</h1>
    <p class="unter" id="startsatz">${fertig ? `Unter ${esc(w.adr + '.' + FIRMA)}. ${allein ? 'Bisher kommst nur du rein.' : 'Schick den Link jetzt an dein Team.'}` : laeuft ? 'Ownrun richtet alles ein. Du kannst das Fenster ruhig schließen.' : `Dann ist ${esc(w.name)} online.`}</p>
    <div class="start">${schalter(fertig || laeuft, w.name + ' online', fertig || laeuft ? 'nichts' : 'los', 'riese')}
      ${fertig ? `<div class="reihe"><button type="button" class="k haupt gross" data-act="${allein ? 'wer' : 'link'}:${w.id}">${allein ? 'Andere reinlassen' : 'Link kopieren'}</button><a class="k text" href="#app-${w.id}">Fertig</a></div>` : ''}
      <ul class="punkte" aria-label="Das übernimmt Ownrun" ${w.schritt === 'schalter' ? 'hidden' : ''}>${AUFGABEN.map(t => `<li class="${fertig ? 'da' : ''}">${t}</li>`).join('')}</ul></div>`;
}
const kollegen = () => S.team.filter(p => !p.chef);
const werWahl = a => `<div class="wahl" role="radiogroup" aria-label="Wer darf rein?">${Object.entries(WER).map(([k, [t, p]]) => `<label class="karte"><input type="radio" name="wer" value="${k}" ${a.wer === k ? 'checked' : ''}><div><strong>${t}</strong><span>${p}</span></div></label>`).join('')}</div>
  <div id="leute" ${a.wer === 'personen' ? '' : 'hidden'}>${kollegen().length ? `<div class="leute">${kollegen().map(p => `<label><input type="checkbox" name="leute" value="${esc(p.name)}" ${a.leute.includes(p.name) ? 'checked' : ''}>${esc(p.name)}</label>`).join('')}</div>` : '<p class="leise" style="margin-bottom:20px">Lade zuerst jemanden unter „Team“ ein.</p>'}</div>`;

function starten() {
  const w = weg; w.schritt = 'startet';
  const h = $('#startwort'), sw = $('.riese');
  sw.setAttribute('aria-checked', 'true'); sw.dataset.act = 'nichts';
  h.textContent = 'Einen Moment.';
  $('#startsatz').textContent = 'Ownrun richtet alles ein. Du kannst das Fenster ruhig schließen.';
  $('.punkte').hidden = false; $('.weg .oben a').textContent = 'Schließen';
  document.querySelectorAll('.punkte li').forEach((li, i) => uhren.push(setTimeout(() => li.classList.add('da'), 350 + i * 330)));
  uhren.push(setTimeout(() => { fertigstellen(w); w.schritt = 'laeuft'; zeigen(true); }, 350 + 9 * 330 + 300));
}
function fertigstellen(w) {
  S.apps.push({id:w.id, name:w.name, adr:w.adr, an:true, wer:w.wer, leute:w.leute, nutzer:0, kosten:0, konto:w.konto || null, akt:0, versionen:[{wann:'Heute', was:'Erste Version'}]});
  if (w.konto && !S.konten.includes(w.konto)) S.konten.push(w.konto);
  if (S.bereit && S.bereit.name === w.name) S.bereit = null;
}
const neuerWeg = (name, schritt) => {
  let n = name, i = 2; while (S.apps.some(a => a.name === n)) n = name + ' ' + i++;
  const id = n.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return {schritt, name:n, id, adr:id, wer:'ich', leute:[]};
};

/* ---------- Mail-Test: jede Aufgabe gegen eine Mail gemessen ---------- */
// [Aufgabe, Handgriffe, Entscheidungen, Wenn es schiefgeht, Vorbild bei Shopify]
const T = {
  erste:['Erste App online bringen','8','3','Abbrechen, oder danach wieder ausschalten','Einrichtung des Shops'],
  weitere:['Weitere App online bringen','4','2','Wieder ausschalten','Produkt auf aktiv stellen'],
  neu:['Neue Version veröffentlichen','1','1','Rückgängig in der Meldung','Theme veröffentlichen'],
  aus:['App ausschalten','2','1','Wieder einschalten, Daten bleiben','Produkt auf Entwurf stellen'],
  an:['App wieder einschalten','1','1','Wieder ausschalten','Produkt auf aktiv stellen'],
  wer:['Festlegen, wer rein darf','4','1','Rückgängig in der Meldung','Mitarbeiter und Rechte'],
  zurueck:['Zur alten Version zurück','4','2','Rückgängig in der Meldung','Altes Theme wieder veröffentlichen'],
  daten:['Daten von gestern holen','4','2','Der jetzige Stand wird aufgehoben','Kein Gegenstück'],
  konto:['Mail-Konto neu anmelden','3','1','Noch einmal anmelden','App neu verbinden'],
  ki:['Fehler von der KI beheben lassen','3','0','Die alte Version läuft weiter','Kein Gegenstück'],
  ein:['Person einladen','3','1','Entfernen','Mitarbeiter hinzufügen'],
  raus:['Person entfernen','3','1','Rückgängig in der Meldung','Mitarbeiter entfernen'],
  grenze:['Kostenwarnung ändern','4','1','Rückgängig in der Meldung','Kein Gegenstück'],
  meld:['Mail-Adresse für Nachrichten ändern','4','1','Rückgängig in der Meldung','Benachrichtigungen'],
  it:['Link für die IT holen','3','0','Kann nicht schiefgehen','Kein Gegenstück']
};
const TEST = {
  apps:['weitere','neu','an','aus','konto','ki'], leer:['erste'], app:['wer','zurueck','daten','aus','neu'], neu:['erste','weitere'],
  team:['ein','raus'], kosten:['grenze'], einstellungen:['meld','it'], it:['it']
};
function testZeigen() {
  const s = seite()[0], liste = TEST[s === 'apps' && !S.apps.length ? 'leer' : s] || TEST.apps;
  const kopf = ['Aufgabe','Handgriffe','Entscheidungen','Wenn es schiefgeht','Vorbild Shopify'];
  const zeile = (z, k='') => `<tr class="${k}">${z.map((c, i) => `<td${i ? ` data-l="${kopf[i]}"` : ''}>${c}</td>`).join('')}</tr>`;
  $('#testfeld').innerHTML = `<h2>Geht das so leicht wie eine Mail?</h2><p>Gezählt ab der Startseite. Eingaben und das Anmelden woanders zählen als je ein Handgriff. Ob es wirklich leicht ist, zeigt erst der Test mit echten Menschen.</p>
    <table><thead><tr>${kopf.map(k => `<th scope="col">${k}</th>`).join('')}</tr></thead><tbody>
    ${zeile(['Zum Vergleich: eine Mail schicken','5','3','Lässt sich kaum zurückholen','Der Maßstab'], 'mail')}${liste.map(k => zeile(T[k])).join('')}</tbody></table>`;
}

/* ---------- Anzeigen ---------- */
function seite() {
  const h = decodeURIComponent(location.hash.slice(1)) || 'apps';
  if (h.startsWith('app-') && app(h.slice(4))) return ['app', app(h.slice(4))];
  return ['neu','team','kosten','einstellungen','it'].includes(h) ? [h] : ['apps'];
}
function zeigen(fokus) {
  const [s, a] = seite();
  if (s === 'neu') { if (!weg) weg = neuerWeg('Reisekosten', 'woher'); }
  else if (weg) { if (weg.schritt === 'startet') fertigstellen(weg); weg = null; uhren.forEach(clearTimeout); uhren = []; }
  $('#huelle').classList.toggle('ohne', s === 'neu');
  const m = $('#inhalt'), y = m.scrollTop;
  m.innerHTML = `<div class="${s === 'neu' ? 'weg' : ''}">${({apps:seiteApps, app:() => seiteApp(a), neu:seiteNeu, team:seiteTeam, kosten:seiteKosten, einstellungen:seiteEinstellungen, it:seiteIT})[s]()}</div>`;
  document.querySelectorAll('#menue a').forEach(l => l.hash === '#' + ({app:'apps', it:'einstellungen'}[s] || s) ? l.setAttribute('aria-current', 'page') : l.removeAttribute('aria-current'));
  document.querySelectorAll('[data-szene]').forEach(b => b.setAttribute('aria-pressed', b.dataset.szene === S.szene));
  testZeigen();
  if (fokus) { m.scrollTop = 0; m.querySelector('h1')?.focus({preventScroll:true}); } else m.scrollTop = y;
}

/* ---------- Meldung und Rückgängig ---------- */
let meldeUhr;
function melden(text, vorher) {
  clearTimeout(meldeUhr);
  $('#meldung').innerHTML = `<div><span>${esc(text)}</span>${vorher ? '<button type="button">Rückgängig</button>' : '<span style="width:12px"></span>'}</div>`;
  if (vorher) $('#meldung button').onclick = () => { S = vorher; zeigen(); melden('Rückgängig gemacht.'); };
  meldeUhr = setTimeout(() => $('#meldung').innerHTML = '', vorher ? 12000 : 4000);
}
// Jede Änderung läuft hier durch. So ist automatisch alles rückgängig zu machen.
function tun(text, fn) { const v = structuredClone(S); fn(); blattZu(); zeigen(); melden(text, v); }
function umlegen(id, an) {
  tun(app(id).name + (an ? ' ist online.' : ' ist aus.'), () => app(id).an = an);
  const b = $(`[data-act="schalten:${id}"]`); if (!b) return;
  b.setAttribute('aria-checked', !an); b.offsetWidth; b.setAttribute('aria-checked', an); b.focus({preventScroll:true});
}
const kopieren = t => { try { navigator.clipboard?.writeText(t)?.catch(() => {}); } catch {} };

/* ---------- Fenster: genau eine Frage ---------- */
const blatt = $('#blatt');
const blattAuf = html => { blatt.innerHTML = html; if (!blatt.open) blatt.showModal(); blatt.scrollTop = 0; };
const blattZu = () => blatt.open && blatt.close();
const zu = (t='Abbrechen') => `<button type="button" class="k text" data-act="zu">${t}</button>`;
const eingabe = (form, titel, label, feld, knopf='Speichern', p='') => blattAuf(`<form data-form="${form}"><h2 id="blatt-titel">${titel}</h2>${p ? `<p>${p}</p>` : ''}<label class="feld" style="margin-top:24px">${label}${feld}</label><div class="reihe"><button class="k haupt">${knopf}</button>${zu()}</div></form>`);
const radio = (name, werte) => `<div class="wahl">${werte.map(([v, t, p], i) => `<label class="karte"><input type="radio" name="${name}" value="${v}" ${i ? '' : 'checked'}><div><strong>${t}</strong><span>${p}</span></div></label>`).join('')}</div>`;

const A = {
  nichts() {}, zu: blattZu,
  neu() { location.hash = 'neu'; },
  oeffnen() { melden('Im Prototyp öffnet sich hier keine App.'); },
  bereit() { weg = neuerWeg(S.bereit.name, 'wer'); location.hash = 'neu'; },
  woher(k) { weg.schritt = k === 'datei' ? 'datei' : 'satz'; zeigen(true); },
  satz() { kopieren(SATZ); weg.kopiert = true; zeigen(); uhren.push(setTimeout(() => { if (weg) { weg.schritt = 'wer'; zeigen(true); } }, 2200)); },
  datei() { weg.schritt = 'wer'; zeigen(true); },
  wegkonto(k) { weg.konto = k; weg.schritt = 'schalter'; zeigen(true); },
  los: starten,
  link(id) { const a = app(id); kopieren('https://' + adresse(a)); melden('Link kopiert. Füge ihn in eine Mail ein.'); },
  itlink() { kopieren('https://ownrun.org'); melden('Link kopiert. Schick ihn an deine IT.'); },
  schalten(id) {
    const a = app(id);
    if (!a.an) return umlegen(id, true);
    if (!a.nutzer) return umlegen(id, false);
    blattAuf(`<h2 id="blatt-titel">${esc(a.name)} ausschalten?</h2><p>${plural(a.nutzer, 'Person hat', 'Personen haben')} die App diese Woche benutzt. Sie kommen dann nicht mehr rein. Alle Daten bleiben erhalten.</p><div class="reihe"><button type="button" class="k haupt" data-act="aus:${id}">Ausschalten</button>${zu('Anlassen')}</div>`);
  },
  aus(id) { umlegen(id, false); },
  veroeffentlichen(id) { tun(app(id).name + ': Die neue Version ist online.', () => { const a = app(id); a.versionen.unshift({wann:'Heute', was:a.neu.replace(/\.$/, '')}); a.neu = null; a.akt = 0; }); },
  anmelden(id) { const a = app(id); blattAuf(`<h2 id="blatt-titel">Melde dich mit ${esc(a.konto)} an.</h2><p>Dein Passwort gibst du bei deinem Mail-Anbieter ein. Ownrun sieht es nie.</p><div class="reihe"><button type="button" class="k haupt" data-act="angemeldet:${id}">Anmelden</button>${zu()}</div>`); },
  angemeldet(id) { app(id).konto_kaputt = false; blattZu(); zeigen(); melden(app(id).name + ' verschickt wieder Mails.'); },
  ki(id) {
    const a = app(id);
    blattAuf(`<h2 id="blatt-titel">Schick das an deine KI.</h2><p>Da steht alles drin, was sie wissen muss. Du brauchst es nicht zu lesen.</p><div class="satz" id="kitext">Meine App „${esc(a.name)}“ läuft auf Ownrun. Die neue Version vom 29. Dezember startet nicht: In der Datenbank fehlt die Spalte „vertretung“. Bitte behebe das und schick Ownrun danach eine neue Version.</div><div class="reihe"><button type="button" class="k haupt" data-act="kikopie:${id}">Text kopieren</button>${zu('Schließen')}</div>`);
  },
  kikopie(id) { kopieren($('#kitext').textContent); app(id).abgelehnt = 'wartet'; blattZu(); zeigen(); melden('Text kopiert. Füge ihn bei deiner KI ein.'); },
  wer(id) { const a = app(id); blattAuf(`<form data-form="wer:${id}"><h2 id="blatt-titel">Wer darf rein?</h2><p>In die App ${esc(a.name)}.</p>${werWahl(a)}<div class="reihe" style="margin-top:0"><button class="k haupt">Speichern</button>${zu()}</div></form>`); },
  adresse(id) { eingabe('adresse:' + id, 'Wie soll die Adresse heißen?', 'Name', `<div class="mit"><input id="f-adresse" name="w" required pattern="[a-z0-9][a-z0-9\\-]*" title="Nur kleine Buchstaben, Zahlen und Bindestriche" value="${esc(app(id).adr)}" autocomplete="off"><span>.${FIRMA}</span></div>`, 'Speichern', 'Die alte Adresse führt weiter zur App. Kein Link geht kaputt.'); },
  konto(id) { const a = app(id); blattAuf(`<form data-form="konto:${id}"><h2 id="blatt-titel">Von wem sollen die Mails kommen?</h2>${radio('w', [[a.konto, esc(a.konto), 'So ist es jetzt.'], ...['info@'+FIRMA, 'du@'+FIRMA].filter(k => k !== a.konto).map(k => [k, k, 'Du meldest dich dort einmal an.'])])}<div class="reihe" style="margin-top:0"><button class="k haupt">Speichern</button>${zu()}</div></form>`); },
  grenze() { eingabe('grenze', 'Ab wann sollen wir dich warnen?', 'Betrag im Monat', `<div class="mit"><input id="f-grenze" name="w" type="number" min="1" max="9999" required inputmode="numeric" value="${S.grenze}"><span>€</span></div>`, 'Speichern', 'Du bekommst eine Mail. Deine Apps laufen weiter.'); },
  meldungen() { eingabe('meldungen', 'Wohin schicken wir dir Nachrichten?', 'Mail-Adresse', `<input id="f-meldungen" name="w" type="email" required value="${esc(S.meldungen)}">`); },
  raus(i) { const p = S.team[i]; blattAuf(`<h2 id="blatt-titel">${esc(p.name)} entfernen?</h2><p>${esc(p.name)} kommt dann in keine deiner Apps mehr rein. Alles, was dort eingetragen wurde, bleibt.</p><div class="reihe"><button type="button" class="k haupt" data-act="rausja:${i}">Entfernen</button>${zu()}</div>`); },
  rausja(i) { const n = S.team[i].name; tun(n + ' kommt nicht mehr rein.', () => { S.team.splice(i, 1); S.apps.forEach(a => a.leute = a.leute.filter(x => x !== n)); }); },
  // Ein Einstieg für alles, was schiefgeht. Der Nutzer muss den Unterschied zwischen Version und Daten nicht kennen.
  hilfe(id) {
    blattAuf(`<h2 id="blatt-titel">Was stimmt nicht?</h2><div class="wahl">
      ${[['hversion','Die App geht nicht richtig','Zum Beispiel ein Knopf tut nichts mehr.'],['hdaten','Daten fehlen oder sind falsch','Zum Beispiel wurde etwas gelöscht.'],['hwunsch','Ich möchte etwas anders haben','Zum Beispiel ein neues Feld.']].map(([k, t, p]) => `<button type="button" class="karte" data-act="${k}:${id}"><div><strong>${t}</strong><span>${p}</span></div></button>`).join('')}</div>${zu()}`);
  },
  hversion(id) {
    const a = app(id), alt = a.versionen.map((v, i) => [i, v]).filter(([i]) => i > a.akt);
    if (!alt.length) return blattAuf(`<h2 id="blatt-titel">Es gibt noch keine ältere Version.</h2><p>Beschreib deiner KI, was nicht geht. Sie schickt uns dann eine neue Version.</p><div class="reihe"><button type="button" class="k haupt" data-act="hwunsch:${id}">Weiter</button>${zu()}</div>`);
    blattAuf(`<form data-form="zurueck:${id}"><h2 id="blatt-titel">Welche ging zuletzt?</h2><p>Wir holen diese Version zurück. Deine Daten bleiben, wie sie sind.</p>${radio('w', alt.map(([i, v]) => [i, 'Die vom ' + esc(v.wann), esc(v.was)]))}<div class="reihe" style="margin-top:0"><button class="k haupt">Zurückholen</button>${zu()}</div></form>`);
  },
  hdaten(id) { blattAuf(`<form data-form="daten:${id}"><h2 id="blatt-titel">Wann war noch alles richtig?</h2><p>Was danach eingetragen wurde, fehlt dann. Den jetzigen Stand heben wir für dich auf.</p>${radio('w', [['heute früh','Heute früh','29. Dezember, 3 Uhr'],['gestern','Gestern','28. Dezember, 3 Uhr'],['vorgestern','Vorgestern','27. Dezember, 3 Uhr']])}<div class="reihe" style="margin-top:0"><button class="k haupt">Zurückholen</button>${zu()}</div></form>`); },
  hwunsch(id) { const a = app(id); blattAuf(`<h2 id="blatt-titel">Sag es deiner KI.</h2><p>Kopiere diesen Anfang und schreib dahinter, was du möchtest. Die neue Version siehst du dann hier.</p><div class="satz" id="kitext">Ändere meine App „${esc(a.name)}“ auf Ownrun. Ich möchte, dass </div><div class="reihe"><button type="button" class="k haupt" data-act="wunschkopie">Text kopieren</button>${zu('Schließen')}</div>`); },
  wunschkopie() { kopieren($('#kitext').textContent); blattZu(); melden('Text kopiert. Füge ihn bei deiner KI ein.'); }
};
const F = {
  wegwer(_, d) { weg.wer = d.get('wer'); weg.leute = d.getAll('leute'); weg.schritt = 'konto'; zeigen(true); },
  wer(id, d) { tun('Gespeichert.', () => { const a = app(id); a.wer = d.get('wer'); a.leute = a.wer === 'personen' ? d.getAll('leute') : []; }); },
  adresse(id, d) { tun('Neue Adresse gespeichert.', () => app(id).adr = d.get('w')); },
  konto(id, d) { tun('Gespeichert.', () => { app(id).konto = d.get('w'); app(id).konto_kaputt = false; }); },
  grenze(_, d) { tun('Gespeichert.', () => S.grenze = +d.get('w')); },
  meldungen(_, d) { tun('Gespeichert.', () => S.meldungen = d.get('w')); },
  zurueck(id, d) { tun('Die ältere Version läuft wieder.', () => app(id).akt = +d.get('w')); },
  daten(id, d) { tun('Der Stand von ' + d.get('w') + ' ist zurück.', () => {}); },
  einladen() { const m = $('#einladen').value.trim(), n = m.split('@')[0].split(/[._-]/).map(t => t.charAt(0).toUpperCase() + t.slice(1)).join(' ');
    if (S.team.some(p => p.mail === m)) return melden(n + ' ist schon im Team.');
    tun(n + ' ist eingeladen.', () => S.team.push({name:n, mail:m})); }
};

/* ---------- Ereignisse ---------- */
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (b) { const [n, ...r] = b.dataset.act.split(':'); return A[n](r.join(':')); }
  const s = e.target.closest('[data-szene]');
  if (s) { S = SZENEN[s.dataset.szene](); weg = null; uhren.forEach(clearTimeout); uhren = []; $('#meldung').innerHTML = ''; if (location.hash && location.hash !== '#apps') location.hash = 'apps'; else zeigen(true); }
  if (e.target === blatt) blattZu();
});
document.addEventListener('submit', e => { e.preventDefault(); const [n, r] = e.target.dataset.form.split(':'); F[n](r, new FormData(e.target)); });
document.addEventListener('change', e => { if (e.target.name === 'wer') $('#leute').hidden = e.target.value !== 'personen'; });
$('#testknopf').onclick = e => { const f = $('#testfeld'); f.hidden = !f.hidden; e.currentTarget.setAttribute('aria-expanded', !f.hidden); e.currentTarget.textContent = f.hidden ? 'Mail-Test' : 'Test schließen'; };
addEventListener('hashchange', () => { blattZu(); zeigen(true); });
zeigen();
}
