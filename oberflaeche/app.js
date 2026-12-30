// Die Oberfläche von Ownrun: Apps, Bauen, Online stellen, App-Akte. Sie nutzt dieselbe Schnittstelle, die später auch MCP nutzt.
import { SERVER, abmelden, anmelden, ruf, start } from './zugang.js';
import { abos, findeOrt, liefere } from './azure.js';
import { LOGO } from './logo.js';

const $ = (s, w = document) => w.querySelector(s), $$ = (s, w = document) => [...w.querySelectorAll(s)];
const t = w => String(w ?? '').replace(/[&<>"']/g, z => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[z]));
const eur = w => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(w || 0);
const tag = d => new Date(d).toLocaleString('de-DE', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const STATIONEN = [['gewuenscht', 'Gewünscht'], ['verstanden', 'Verstanden'], ['gebaut', 'Gebaut'], ['geprueft', 'Geprüft'], ['bestaetigt', 'Bestätigt'], ['online', 'Online']];
const schalter = (an, extra = '') => `<span class="sw ${extra}" aria-checked="${an}" aria-hidden="true"><i></i></span>`;

let konto, uhr, warte, seite = 0; // seite zählt hoch, damit alte Abfragen nichts mehr zeichnen
const wurzel = $('#wurzel');

function melde(text, tat, name = 'Rückgängig') {
  const m = $('#meldung');
  m.innerHTML = `<div><span>${t(text)}</span>${tat ? `<button type="button">${t(name)}</button>` : ''}</div>`;
  if (tat) $('button', m).onclick = () => { m.innerHTML = ''; tat(); };
  clearTimeout(m.uhr); m.uhr = setTimeout(() => { m.innerHTML = ''; }, 7000);
}
async function versuche(knopf, fn) {
  if (knopf) knopf.disabled = true;
  try { return await fn(); } catch (e) { melde(e.message); } finally { if (knopf) knopf.disabled = false; }
}

function rahmen(inhalt, aktiv = 'apps') {
  clearTimeout(warte);
  if (!$('#inhalt')) {
    wurzel.className = 'huelle';
    wurzel.innerHTML = `<aside class="seite"><a class="logo" href="#apps" aria-label="Ownrun, zu deinen Apps">${LOGO}</a>
      <nav id="menue" aria-label="Hauptmenü">
        <a href="#apps"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="6" width="19" height="12" rx="6"/><circle cx="15.5" cy="12" r="2.6"/></svg>Apps</a>
        <a href="#neu"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>Neue App</a>
        <a href="#konto" class="unten"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.500" r="3.500"/><path d="M5 19.500c.7-3.600 3.300-5.500 7-5.500s6.300 1.900 7 5.500"/></svg>Konto</a>
      </nav></aside><main id="inhalt" tabindex="-1"></main>`;
  }
  $$('#menue a').forEach(a => a.toggleAttribute('aria-current', a.hash === '#' + aktiv));
  $('#inhalt').innerHTML = inhalt;
  $('#inhalt').scrollTop = 0;
}
const wunschfeld = (name, platz, knopf, haupt = true) => `<form class="schreiben" data-wunsch><label class="leise" for="wunsch">${name}</label><textarea id="wunsch" rows="2" maxlength="4000" placeholder="${t(platz)}" required></textarea><div class="reihe"><button class="k ${haupt ? 'haupt' : 'neben'}">${knopf}</button></div></form>`;
function beiWunsch(fn, w = document) {
  const f = $('[data-wunsch]', w); if (!f) return;
  const feld = $('textarea', f);
  feld.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); f.requestSubmit(); } };
  f.onsubmit = e => { e.preventDefault(); const w = feld.value.trim(); if (w) versuche($('button', f), () => fn(w)); };
}

// ---------- Apps ----------
async function apps() {
  const { apps } = await ruf('GET', '/apps');
  if (!apps.length) return neu();
  rahmen(`<div><div class="kopf"><h1>Deine Apps</h1><a class="k haupt gross" href="#neu">Neue App</a></div>
    <ul class="liste">${apps.map(a => `<li><a class="name" href="#app/${a.id}"><span class="bild">${t(a.name[0])}</span><span><strong>${t(a.name)}</strong><small>${a.stand ? t(a.stand.adresse.replace(/^https?:\/\//, '')) : 'Noch nicht online'}</small></span></a>
      <span class="mitte leise">${a.stand ? 'Seit ' + tag(a.stand.seit) : 'Angefangen am ' + tag(a.erstellt)}</span><span class="zustand"><b class="${a.stand ? '' : 'off'}">${a.stand ? 'Online' : 'Aus'}</b>${schalter(!!a.stand)}</span></li>`).join('')}</ul></div>`);
}
function neu() {
  rahmen(`<div class="weg"><h1>Was brauchst du?</h1><p class="unter">Beschreib es so, wie du es einer Kollegin sagen würdest. Ownrun zeigt dir zuerst, was es verstanden hat.</p>
    <div class="block">${wunschfeld('Deine App', 'Bau mir ein CRM mit Kontakten, Firmen und Deals.', 'Los geht’s')}</div></div>`, 'neu');
  beiWunsch(async wunsch => { const a = await ruf('POST', '/apps', { wunsch }); location.hash = 'bauen/' + a.aenderung; });
  $('#wunsch').focus();
}

// ---------- Bauen ----------
function kettenzeile(a) {
  const wo = STATIONEN.findIndex(([s]) => s === a.status), naechste = a.status === 'online' ? wo : wo + 1;
  return `<ol class="kette" aria-label="Wo deine Änderung steht">${STATIONEN.map(([, n], i) => `<li class="${i <= wo ? 'da' : ''} ${i === naechste ? 'jetzt' : ''}"${i === naechste ? ' aria-current="step"' : ''}>${n}</li>`).join('')}</ol>`;
}
const LAEUFT = { verstehen: ['Ownrun liest deinen Wunsch', 'Das dauert meist unter einer Minute.'], bauen: ['Deine App wird gebaut', 'Das dauert meist 3 bis 10 Minuten. Du kannst die Seite schließen und später wiederkommen.'], pruefen: ['Deine App wird geprüft', 'Ein getrenntes Programm spielt dein Beispiel durch.'] };

function antwort(a) {
  const v = a.vorschlag;
  if (a.laeuft) return `<div class="antwort"><h2>${LAEUFT[a.laeuft][0]}</h2><p class="leise">${t(a.fortschritt || LAEUFT[a.laeuft][1])}</p></div>`;
  if (a.fehler) {
    const offen = (a.bericht?.punkte || []).filter(p => !p.ok);
    return `<div class="antwort schlecht"><h2>Das hat nicht geklappt</h2><p>${t(a.fehler)}</p>${a.status === 'verstanden' && offen.length ? `<ul>${offen.map(p => `<li>${t(p.name)}</li>`).join('')}</ul>` : ''}<div class="reihe"><button class="k haupt" data-nochmal>Noch einmal versuchen</button></div></div>`;
  }
  if (a.status === 'gewuenscht' && v?.rueckfrage) return `<div class="antwort"><h2>Eine Frage noch</h2><p>${t(v.rueckfrage)}</p></div>`;
  if (a.status === 'gewuenscht' && v) return `<div class="antwort"><h2>So habe ich dich verstanden</h2><p>${t(v.regel)}</p><p class="beispiel"><b>Zum Beispiel</b>${t(v.beispiel)}</p>
    ${v.ersetzt?.length ? `<p class="leise">Das gilt dann nicht mehr: ${v.ersetzt.map(t).join(' ')}</p>` : ''}
    <div class="reihe"><button class="k haupt" data-stimmt>Stimmt so</button><button class="k neben" data-nichtganz>Nicht ganz</button></div></div>`;
  if (['geprueft', 'bestaetigt'].includes(a.status)) return `<div class="antwort"><h2>Geprüft und bereit</h2><p>${t(v.kurz)}</p><details><summary>${a.bericht.punkte.length} Dinge geprüft</summary><ul class="haken">${a.bericht.punkte.map(p => `<li>${t(p.name)}</li>`).join('')}</ul></details>
    <div class="reihe"><a class="k haupt" href="#online/${a.id}">Online stellen</a></div></div>`;
  if (a.status === 'online') return `<div class="antwort"><h2>Das ist online</h2><p>${t(v.kurz)}</p><div class="reihe"><a class="k haupt" href="#app/${a.app}">Zur App</a></div></div>`;
  return '';
}

async function bauen(id) {
  const ich = seite;
  let a = await ruf('GET', '/aenderungen/' + id), app = await ruf('GET', '/apps/' + a.app), gezeichnet = '', gerahmt = '', vorschauVersuche = 0, praezise = false;
  if (ich !== seite) return;
  const davor = []; for (let b = a.basis; b;) { const x = app.aenderungen.find(y => y.id === b); if (!x) break; davor.unshift(x); b = x.basis; }

  rahmen(`<div class="bauen" data-blick="wunsch"><div class="umschalter" role="group" aria-label="Ansicht"><button data-blick="wunsch" aria-pressed="true">Wunsch</button><button data-blick="vorschau" aria-pressed="false">Vorschau</button></div>
    <section class="gespraech"><h1 id="name"></h1><div id="kette"></div><div class="verlauf" id="verlauf" aria-live="polite"></div><div id="eingabe"></div></section>
    <section class="schau" aria-label="Vorschau"><header><strong>Vorschau</strong><span class="leise" id="schauinfo"></span></header><div id="schau" style="display:contents"></div></section></div>`, '');
  const blick = b => { $('.bauen').dataset.blick = b; $$('.umschalter button').forEach(k => k.setAttribute('aria-pressed', k.dataset.blick === b)); };
  $$('.umschalter button').forEach(k => { k.onclick = () => blick(k.dataset.blick); });

  const zeichne = () => {
    const schluessel = JSON.stringify([a.status, a.laeuft, a.fortschritt, a.fehler, a.vorschlag, praezise]);
    if (schluessel !== gezeichnet) {
      gezeichnet = schluessel;
      $('#name').textContent = a.appname;
      $('#kette').innerHTML = kettenzeile(a);
      $('#verlauf').innerHTML = davor.map(x => `<p class="ich">${t(x.wunsch)}</p><div class="antwort fest"><p>${t(x.vorschlag?.kurz)}</p></div>`).join('') + `<p class="ich">${t(a.wunsch)}</p>` +
        (a.status !== 'gewuenscht' && a.status !== 'online' && !['geprueft', 'bestaetigt'].includes(a.status) ? `<div class="antwort fest"><p><strong>Vereinbart:</strong> ${t(a.vorschlag?.regel)}</p></div>` : '') + antwort(a);
      $('#verlauf').scrollTop = 1e6;
      const frage = a.status === 'gewuenscht' && !a.laeuft && !a.fehler && (a.vorschlag?.rueckfrage || praezise), aendern = a.status === 'geprueft';
      const feldart = frage ? 'frage' : aendern ? 'aendern' : '';
      if ($('#eingabe').dataset.art !== feldart) {
        $('#eingabe').dataset.art = feldart;
        $('#eingabe').innerHTML = frage ? wunschfeld(a.vorschlag?.rueckfrage ? 'Deine Antwort' : 'Was stimmt nicht?', '', 'Senden', !!a.vorschlag?.rueckfrage) : aendern ? wunschfeld('Soll etwas anders sein?', 'Zeig bei Deals auch den Ansprechpartner.', 'Ändern', false) : '';
        beiWunsch(async w => {
          if (frage) { praezise = false; await ruf('POST', `/aenderungen/${id}/praezisieren`, { text: w }); return hole(); }
          const n = await ruf('POST', `/apps/${a.app}/aenderungen`, { wunsch: w, basis: a.id }); location.hash = 'bauen/' + n.aenderung;
        }, $('#eingabe'));
        if (frage) $('#wunsch').focus();
      }
      const auf = (s, fn) => { const k = $(s); if (k) k.onclick = () => versuche(k, fn); };
      auf('[data-stimmt]', async () => { await ruf('POST', `/aenderungen/${id}/verstanden`, {}); await hole(); });
      auf('[data-nochmal]', async () => { await ruf('POST', `/aenderungen/${id}/nochmal`, {}); await hole(); });
      auf('[data-nichtganz]', async () => { praezise = true; zeichne(); });
    }
    // Vorschau: das Fenster nur neu laden, wenn es wirklich ein anderes ist.
    const fertig = ['geprueft', 'bestaetigt'].includes(a.status), bild = fertig && a.vorschau ? a.vorschau : a.status === 'online' ? 'online' : fertig ? 'startet' : a.laeuft || a.fehler ? 'arbeitet' + !!a.fehler : 'leer';
    if (bild !== gerahmt) {
      gerahmt = bild;
      const text = { startet: 'Deine Vorschau startet. Das dauert einen Moment.', leer: 'Hier siehst du deine App, sobald sie gebaut und geprüft ist.', online: 'Diese Version ist online.' }[bild] || (a.fehler ? 'Hier siehst du deine App, sobald alles klappt.' : 'Hier siehst du gleich deine App.');
      $('#schau').innerHTML = a.vorschau && fertig ? `<iframe title="Vorschau von ${t(a.appname)}" sandbox="allow-scripts allow-forms allow-modals" referrerpolicy="no-referrer" src="${t(a.vorschau)}"></iframe>` : `<div class="leer">${schalter(bild === 'online', bild === 'startet' || bild === 'arbeitetfalse' ? 'lauf' : 'lauf still')}<p>${text}</p></div>`;
      $('#schauinfo').textContent = a.vorschau && fertig ? 'mit Beispieldaten' : '';
      if (a.vorschau && fertig) blick('vorschau');
    }
  };
  const hole = async () => {
    clearTimeout(uhr);
    try {
      const n = await ruf('GET', '/aenderungen/' + id);
      if (ich !== seite) return;
      a = n; zeichne();
      if (['geprueft', 'bestaetigt'].includes(a.status) && !a.vorschau && vorschauVersuche++ % 60 === 0) await ruf('POST', `/aenderungen/${id}/vorschau`, {});
    } catch (e) { if (!e.netz) { melde(e.message); return; } }
    if (ich === seite) uhr = setTimeout(hole, a.laeuft || !a.vorschau ? 2000 : 15_000);
  };
  zeichne(); hole();
}

// ---------- Online stellen ----------
const WER = [['ich', 'Nur ich', 'Alle anderen kommen nicht rein.'], ['firma', 'Alle in meiner Firma', 'Jede Person mit einem Microsoft-Konto deiner Firma.'], ['personen', 'Bestimmte Personen', 'Du trägst ihre Mail-Adressen ein.']];
const werwahl = z => `<div class="wahl">${WER.map(([k, n, x]) => `<label class="karte"><input type="radio" name="wer" value="${k}"${z.wer === k ? ' checked' : ''}><span><strong>${n}</strong>${x}</span></label>`).join('')}</div>
  <label class="feld" id="mails"${z.wer === 'personen' ? '' : ' hidden'}>Mail-Adressen, eine pro Zeile<textarea rows="3">${t(z.mails.join('\n'))}</textarea></label>`;
const lieswer = w => ({ wer: $('[name=wer]:checked', w).value, mails: $('#mails textarea', w).value.split(/[\s,;]+/).filter(Boolean) });
const beiwer = w => $$('[name=wer]', w).forEach(r => { r.onchange = () => { $('#mails', w).hidden = lieswer(w).wer !== 'personen'; }; });

async function fuehreAus(app, holePlan, zurueck) {
  // Ab hier arbeitet Azure. Die Seite zeigt nur, was wirklich passiert ist.
  const ich = seite, plan = await holePlan();
  const S = plan.erst ? ['Ein geschützter Platz in deinem Azure', 'Speicher für deine Daten', 'Deine App', 'Ownrun ruft die Adresse auf'] : ['Die geprüfte Version wird übergeben', 'Deine Daten bleiben, wo sie sind', 'Die App startet neu', 'Ownrun ruft die Adresse auf'];
  rahmen(`<div class="weg"><h1>${t(app.name)} geht online</h1><p class="unter">${plan.erst ? 'Beim ersten Mal dauert das meist 8 bis 15 Minuten.' : 'Das dauert meist unter 3 Minuten.'} Lass diese Seite bitte offen.</p>
    <div class="start"><span class="sw riese lauf" aria-hidden="true"><i></i></span><ul class="haken">${S.map(x => `<li class="offen">${x}</li>`).join('')}</ul></div></div>`, '');
  const schritt = n => $$('.haken li').forEach((l, i) => { l.className = i < n ? '' : i === n ? 'jetzt' : 'offen'; });
  const bleib = e => { e.preventDefault(); }; addEventListener('beforeunload', bleib);
  try {
    const { adresse, hinweis } = await liefere(plan, schritt);
    if (ich === seite) schritt(3);
    let da;
    for (let i = 0; i < 60 && !da?.online; i++) { da = await ruf('POST', `/apps/${app.id}/online`, { adresse }).catch(e => { if (e.netz) return null; throw e; }); if (!da?.online) await new Promise(f => setTimeout(f, 4000)); }
    if (!da?.online) throw new Error('Die App antwortet unter ihrer Adresse noch nicht. Versuch es gleich noch einmal.');
    if (ich !== seite) return melde(`${app.name} ist online.`);
    rahmen(`<div class="weg"><h1>${t(app.name)} läuft.</h1><p class="unter">${zurueck ? 'Die alte Version ist wieder da. Deine Daten sind unverändert.' : 'Ownrun hat die Adresse aufgerufen und genau die geprüfte Version gefunden.'}</p>
      <div class="start"><span class="sw riese" aria-checked="true" aria-hidden="true"><i></i></span><p><a href="${t(da.adresse)}" target="_blank" rel="noopener">${t(da.adresse.replace(/^https?:\/\//, ''))}</a></p>${hinweis ? `<p class="weiss">${t(hinweis)}</p>` : ''}
      <div class="reihe"><a class="k haupt gross" href="${t(da.adresse)}" target="_blank" rel="noopener">App öffnen</a><a class="k text" href="#app/${app.id}">Zur Übersicht</a></div></div></div>`, '');
  } catch (e) {
    console.error(e);
    if (ich !== seite) return melde(e.message);
    rahmen(`<div class="weg"><h1>Das hat nicht geklappt</h1><p class="unter">${t(e.message)} ${app.stand ? 'Deine bisherige Version läuft weiter.' : ''}</p>
      ${e.einzelheiten ? `<details class="block"><summary>Für die Person, die euer Azure betreut</summary><p class="weiss" style="overflow-wrap:anywhere">${t(e.einzelheiten)}</p></details>` : ''}
      <div class="reihe block"><button class="k haupt" data-nochmal>Noch einmal versuchen</button><a class="k text" href="#app/${app.id}">Zur App</a></div></div>`, '');
    $('[data-nochmal]').onclick = () => fuehreAus(app, holePlan, zurueck).catch(x => melde(x.message));
  } finally { removeEventListener('beforeunload', bleib); }
}

async function online(id) {
  const ich = seite, a = await ruf('GET', '/aenderungen/' + id), app = await ruf('GET', '/apps/' + a.app);
  if (a.status === 'online') { location.replace('#app/' + a.app); return; }
  if (!['geprueft', 'bestaetigt'].includes(a.status)) { location.replace('#bauen/' + id); return; }
  const verbunden = !!app.azure?.abo;
  rahmen(`<div class="weg"><p><a class="zurueck" href="#bauen/${id}">‹ Zurück zur Vorschau</a></p><h1>${t(app.name)} online stellen</h1>
    ${verbunden ? '' : `<section class="block"><h2>Wo soll die App laufen?</h2><p class="leise">In deinem eigenen Azure. Dort liegen auch deine Daten.</p><div id="abos"><p class="leise">Ownrun sieht nach, welche du hast.</p></div>
      <p class="weiss">Microsoft berechnet dir dafür meist 0 bis 4 € im Monat, höchstens rund 35 €. Ab 8 € bekommst du eine Mail.</p></section>`}
    ${app.stand ? '' : `<section class="block"><h2>Wer darf rein?</h2>${werwahl(app.zugang)}</section>`}
    <section class="block"><h2>Geprüft</h2><ul class="haken">${a.bericht.punkte.map(p => `<li>${t(p.name)}</li>`).join('')}</ul></section>
    <section class="block"><p class="leise">${app.stand ? 'Deine Daten bleiben. Du kannst jederzeit zur jetzigen Version zurück.' : 'Du kannst danach alles weiter ändern.'}</p><div class="reihe"><button class="k haupt gross" id="los"${verbunden ? '' : ' disabled'}>Online stellen</button></div></section></div>`, '');
  if (!app.stand) beiwer($('#inhalt'));
  let liste = [];
  if (!verbunden) {
    try { liste = await abos(); } catch (e) { console.error(e); }
    if (ich !== seite) return;
    $('#abos').innerHTML = liste.length ? `<div class="wahl">${liste.map((x, i) => `<label class="karte"><input type="radio" name="abo" value="${i}"${liste.length === 1 ? ' checked' : ''}><span><strong>${t(x.name)}</strong>${t([x.firma, x.zusatz].filter(Boolean).join(' · '))}</span></label>`).join('')}</div>`
      : '<p class="fehlertext">Zu deinem Konto gehört noch kein Azure. Lege eins an oder melde dich mit einem anderen Konto an.</p><div class="reihe"><a class="k neben" href="https://azure.microsoft.com/de-de/free/" target="_blank" rel="noopener">Azure anlegen</a><button class="k text" data-wechseln>Anderes Konto</button></div>';
    const pruef = () => { $('#los').disabled = !$('[name=abo]:checked'); };
    $$('[name=abo]').forEach(r => { r.onchange = pruef; }); pruef();
    const w = $('[data-wechseln]'); if (w) w.onclick = () => anmelden({ wechseln: true });
  }
  $('#los').onclick = () => versuche($('#los'), async () => {
    if (!app.stand) await ruf('PUT', `/apps/${app.id}/zugang`, lieswer($('#inhalt')));
    if (!verbunden) { const x = liste[Number($('[name=abo]:checked').value)]; await ruf('PUT', `/apps/${app.id}/azure`, { abo: x.abo, aboname: x.name, mandant: x.mandant, ort: await findeOrt(x) }); }
    await fuehreAus(app, () => ruf('POST', `/aenderungen/${id}/bestaetigen`, {}));
  });
}

// ---------- App-Akte ----------
const WAS = { gewuenscht: 'Gewünscht', praezisiert: 'Genauer beschrieben', verstanden: 'Verstanden und bestätigt', gebaut: 'Gebaut', rot: 'Prüfung hat etwas gefunden', geprueft: 'Geprüft', bestaetigt: 'Online stellen bestätigt', online: 'Online', zurueck_bestaetigt: 'Zurück bestätigt', zurueck_online: 'Zur alten Version zurück', liefern_abgebrochen: 'Abgebrochen', zugang: 'Zugang geändert', grenze: 'Kostenlimit geändert' };
function fenster(html) { const d = $('#blatt'); d.innerHTML = html; d.showModal(); $$('[data-zu]', d).forEach(k => { k.onclick = () => d.close(); }); return d; }

async function akte(id) {
  const app = await ruf('GET', '/apps/' + id), jetzt = app.versionen.find(v => v.jetzt), nummer = h => app.aenderungen.find(a => a.version === h);
  const offen = app.aenderungen.find(a => !a.enthalten_in && a.status !== 'online' && !app.aenderungen.some(b => b.basis === a.id));
  const wo = offen && (!app.stand || offen.nr > (nummer(app.stand.version)?.nr || 0)) ? offen : null;
  const alte = app.versionen.filter(v => !v.jetzt);
  rahmen(`<div><p><a class="zurueck" href="#apps">‹ Deine Apps</a></p><div class="kopf"><h1>${t(app.name)}</h1>${app.stand ? `<a class="k haupt gross" href="${t(app.stand.adresse)}" target="_blank" rel="noopener">App öffnen</a>` : ''}</div>
    <p class="unter">${app.stand ? `Online seit ${tag(app.stand.seit)} unter <a href="${t(app.stand.adresse)}" target="_blank" rel="noopener">${t(app.stand.adresse.replace(/^https?:\/\//, ''))}</a>` : 'Noch nicht online.'}</p>
    ${wo ? `<div class="warten"><div class="zettel"><div><h2>${wo.laeuft ? 'Hier wird gerade gearbeitet' : wo.status === 'geprueft' ? 'Eine neue Version ist geprüft' : 'Hier geht es weiter'}</h2><p>${t(wo.vorschlag?.kurz || wo.wunsch)}</p></div><a class="k neben" href="#bauen/${wo.id}">Ansehen</a></div></div>` : ''}
    <div class="zwei"><div>
      <section>${app.stand && !wo ? wunschfeld('Was soll anders werden?', 'Ein Deal über 50.000 € braucht eine Freigabe.', 'Los geht’s', false) : ''}</section>
      <section class="block"><h2>Was gilt</h2>${app.regeln.length ? `<ul class="regeln">${app.regeln.map(r => `<li><strong>${t(r.regel)}</strong><p>Zum Beispiel: ${t(r.beispiel)}</p></li>`).join('')}</ul>` : '<p class="leise">Sobald die App online ist, steht hier, welche Regeln gelten.</p>'}</section>
      <section class="block"><h2>Wie es dazu kam</h2><ul class="chronik">${app.verlauf.slice(0, 40).map(e => { const a = app.aenderungen.find(x => x.id === e.aenderung); return `<li><div><strong>${t(WAS[e.was] || e.was)}</strong>${a ? ` <span class="leise">${t(a.wunsch.slice(0, 90))}</span>` : ''}</div><span class="leise">${t(e.wer)}, ${tag(e.zeit)}</span></li>`; }).join('')}</ul></section>
    </div><div class="tafel" style="border:0"><ul class="fragen">
      ${app.stand ? `<li><div><span class="f">Welche Version läuft?</span><p class="a">Version ${nummer(app.stand.version)?.nr ?? ''}</p></div>${alte.length ? '<button class="k text" data-zurueck>Zurück</button>' : ''}</li>` : ''}
      <li><div><span class="f">Wer darf rein?</span><p class="a">${WER.find(([k]) => k === app.zugang.wer)[1]}</p></div><button class="k text" data-wer>Ändern</button></li>
      <li><div><span class="f">Bauen und Ändern</span><p class="a">${eur(app.ki.summe)} von ${eur(app.ki.grenze)}</p><p class="z${app.ki.warnung ? ' fehlertext' : ''}">${app.ki.voll ? 'Limit erreicht. Es wird nichts mehr gebaut.' : app.ki.warnung ? 'Bald ist dein Limit erreicht.' : 'In diesem Monat'}</p></div><button class="k text" data-grenze>Ändern</button></li>
      ${app.azure ? `<li><div><span class="f">Wo läuft sie?</span><p class="a">${t(app.azure.aboname || 'Dein Azure')}</p></div></li>` : ''}
      ${app.stand ? '<li><div><span class="f">Der Code gehört dir</span></div><button class="k text" data-code>Mitnehmen</button></li>' : ''}
    </ul></div></div></div>`);
  beiWunsch(async wunsch => { const n = await ruf('POST', `/apps/${id}/aenderungen`, { wunsch }); location.hash = 'bauen/' + n.aenderung; });
  const auf = (s, fn) => { const k = $(s); if (k) k.onclick = fn; };
  auf('[data-zurueck]', () => {
    const d = fenster(`<h2 id="blatt-titel">Zur alten Version zurück?</h2><p>Deine Daten bleiben alle erhalten, auch die von heute.</p><form><div class="wahl">${alte.map((v, i) => { const a = nummer(v.version); return `<label class="karte"><input type="radio" name="v" value="${v.version}"${i ? '' : ' checked'}><span><strong>Version ${a?.nr ?? ''}, zuerst online am ${tag(v.online_seit)}</strong>${t(a?.vorschlag?.kurz || '')}</span></label>`; }).join('')}</div>
      <div class="reihe"><button class="k haupt">Zurückgehen</button><button type="button" class="k text" data-zu>Abbrechen</button></div></form>`);
    $('form', d).onsubmit = e => { e.preventDefault(); const v = $('[name=v]:checked', d).value; d.close(); seite++; fuehreAus(app, () => ruf('POST', `/apps/${id}/zurueck`, { version: v }), true).catch(x => melde(x.message)); };
  });
  auf('[data-wer]', () => {
    const d = fenster(`<h2 id="blatt-titel">Wer darf rein?</h2><form>${werwahl(app.zugang)}<div class="reihe"><button class="k haupt">Speichern</button><button type="button" class="k text" data-zu>Abbrechen</button></div></form>`);
    beiwer(d);
    $('form', d).onsubmit = e => { e.preventDefault(); versuche($('.haupt', d), async () => { await ruf('PUT', `/apps/${id}/zugang`, lieswer(d)); d.close(); await akte(id); melde('Gespeichert.', async () => { await ruf('PUT', `/apps/${id}/zugang`, app.zugang); akte(id); }); }); };
  });
  auf('[data-grenze]', () => {
    const d = fenster(`<h2 id="blatt-titel">Wie viel darf das Bauen kosten?</h2><p>Bei 80 % sagt Ownrun Bescheid. Beim Limit hört es auf zu bauen. Deine App läuft weiter.</p><form><label class="feld" style="margin-top:20px">Höchstens im Monat, in Euro<input id="f-grenze" type="number" min="1" max="200" value="${app.ki.grenze}" required></label><div class="reihe"><button class="k haupt">Speichern</button><button type="button" class="k text" data-zu>Abbrechen</button></div></form>`);
    $('form', d).onsubmit = e => { e.preventDefault(); versuche($('.haupt', d), async () => { await ruf('PUT', `/apps/${id}/grenze`, { ki_eur: Number($('#f-grenze').value) }); d.close(); await akte(id); melde('Gespeichert.', async () => { await ruf('PUT', `/apps/${id}/grenze`, { ki_eur: app.ki.grenze }); akte(id); }); }); };
  });
  auf('[data-code]', e => versuche(e.currentTarget, async () => { const b = await ruf('GET', `/apps/${id}/code`), l = document.createElement('a'); l.href = URL.createObjectURL(b); l.download = app.name + '.zip'; l.click(); setTimeout(() => URL.revokeObjectURL(l.href), 10_000); }));
}

function kontoseite() {
  rahmen(`<div><h1>Dein Konto</h1><ul class="fragen" style="margin-top:36px;max-width:680px"><li><div><span class="f">Angemeldet als</span><p class="a">${t(konto.name || konto.username)}</p><p class="z">${t(konto.username || '')}</p></div><button class="k text" data-ab>Abmelden</button></li></ul>
    <p class="leise" style="margin-top:28px;max-width:40em">Ownrun nutzt dein Konto nur, während du etwas online stellst. Dein Zugang bleibt in diesem Browser und wird nicht bei Ownrun gespeichert.</p></div>`, 'konto');
  $('[data-ab]').onclick = () => abmelden();
}

// ---------- Eintritt in eine gebaute App ----------
async function eintritt(app, nonce) {
  wurzel.className = ''; wurzel.innerHTML = `<div class="anmelden"><div>${LOGO}</div><h1>Einen Moment.</h1></div>`;
  if (!konto) {
    wurzel.innerHTML = `<div class="anmelden"><div>${LOGO}</div><h1>Bitte melde dich an</h1><p class="unter">Danach öffnet sich deine App.</p><div class="reihe"><button class="k haupt gross">Mit Microsoft anmelden</button></div></div>`;
    $('button').onclick = () => anmelden({ nurLogin: true });
    return;
  }
  warte = setTimeout(() => { $('h1').insertAdjacentHTML('afterend', '<p class="unter">Deine App wacht gerade auf. Das dauert etwa 20 Sekunden.</p>'); }, 2000);
  try { location.replace((await ruf('POST', `/apps/${app}/eintritt`, { nonce })).weiter); } catch (e) {
    clearTimeout(warte);
    wurzel.innerHTML = `<div class="anmelden"><div>${LOGO}</div><h1>Hier kommst du nicht rein</h1><p class="unter">${t(e.message)}</p><div class="reihe"><button class="k neben">Mit einem anderen Konto anmelden</button></div></div>`;
    $('button').onclick = () => anmelden({ nurLogin: true, wechseln: true });
  }
}

async function route() {
  clearTimeout(uhr); seite++; $('#blatt').open && $('#blatt').close();
  const [wo, id] = location.hash.slice(1).split('/');
  clearTimeout(warte); warte = setTimeout(() => rahmen('<div class="weg"><h1>Einen Moment</h1><p class="unter">Ownrun wacht gerade auf. Das dauert etwa 20 Sekunden.</p></div>', ''), 2000);
  try {
    if (wo === 'neu') neu(); else if (wo === 'konto') kontoseite(); else if (id && wo === 'bauen') await bauen(id); else if (id && wo === 'online') await online(id); else if (id && wo === 'app') await akte(id); else await apps();
  } catch (e) {
    clearTimeout(warte);
    if (e.status === 401) return begruessung();
    rahmen(`<div class="weg"><h1>Das hat nicht geklappt</h1><p class="unter">${t(e.message)}</p><div class="reihe block"><button class="k haupt" data-neuladen>Noch einmal versuchen</button><a class="k text" href="#apps">Zu deinen Apps</a></div></div>`, '');
    $('[data-neuladen]').onclick = route;
  }
}
function begruessung() {
  wurzel.className = '';
  wurzel.innerHTML = `<div class="anmelden"><div>${LOGO}</div><h1>Beschreib, was du brauchst. Schalt es ein.</h1><p class="unter">Ownrun baut deine App, zeigt sie dir und stellt sie in deinem eigenen Azure online. Der Code und die Daten gehören dir.</p>
    <div class="reihe"><button class="k haupt gross">Mit Microsoft anmelden</button></div><p class="leise">Dabei verbindest du dein Azure. Ohne deinen Klick stellt Ownrun dort nichts online.</p></div>`;
  $('button').onclick = () => anmelden();
}

try { konto = await start(); } catch (e) { console.error(e); }
const p = new URLSearchParams(location.search);
if (/^[\w-]+$/.test(p.get('eintritt') || '')) await eintritt(p.get('eintritt'), p.get('nonce'));
else if (!konto) begruessung();
else {
  addEventListener('hashchange', route);
  // Ein Link auf die Seite, auf der man schon ist, soll sie trotzdem neu zeigen.
  addEventListener('click', e => { const a = e.target.closest?.('a[href^="#"]'); if (a && a.hash === location.hash) { e.preventDefault(); route(); } });
  await route();
}
