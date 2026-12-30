// Oberfläche der App. Sie baut sich aus app/app.json auf: Listen, Tafeln, Formulare und verknüpfte Einträge.
// Adressen immer ohne führenden Schrägstrich ("api/firmen"), damit auch die Vorschau läuft. Kein localStorage.
const $ = (s, w = document) => w.querySelector(s);
export const text = w => String(w ?? '').replace(/[&<>"']/g, z => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[z]));

export async function hole(adresse, methode = 'GET', werte) {
  const r = await fetch('api/' + adresse, { method: methode, headers: { 'Content-Type': 'application/json' }, body: werte && JSON.stringify(werte) });
  if (r.status === 401) { location.reload(); return new Promise(() => {}); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.fehler || 'Das hat nicht geklappt.');
  return j;
}

let APP, S;
const geld = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2, minimumFractionDigits: 0 });
const zahl = new Intl.NumberFormat('de-DE');

export function zeige(d, e, f) {
  const w = e[f];
  if (w === null || w === undefined || w === '') return '<span class="leer">–</span>';
  switch (d.typ) {
    case 'geld': return geld.format(w);
    case 'zahl': return zahl.format(w);
    case 'datum': return new Date(w + 'T00:00').toLocaleDateString('de-DE');
    case 'ja_nein': return w ? 'Ja' : 'Nein';
    case 'verweis': return `<a href="#${d.auf}/${w}">${text(e[f + '_text'] ?? 'Eintrag ' + w)}</a>`;
    case 'auswahl': return `<span class="marke">${text(w)}</span>`;
    case 'email': return `<a href="mailto:${text(w)}">${text(w)}</a>`;
    case 'telefon': return `<a href="tel:${text(w)}">${text(w)}</a>`;
    case 'link': return `<a href="${text(w)}" target="_blank" rel="noopener">${text(w.replace(/^https?:\/\//, ''))}</a>`;
    default: return text(w);
  }
}
const anzeige = s => S[s].anzeige || Object.entries(S[s].felder).find(([, d]) => ['text', 'langtext', 'email'].includes(d.typ))?.[0] || 'id';
const einzahl = s => S[s].einzahl || S[s].titel;

function melde(t, tat) {
  const m = $('#meldung');
  m.innerHTML = `<span>${text(t)}</span>${tat ? '<button type="button">Rückgängig</button>' : ''}`;
  m.hidden = false;
  if (tat) $('button', m).onclick = async () => { m.hidden = true; await tat(); };
  clearTimeout(m.uhr); m.uhr = setTimeout(() => { m.hidden = true; }, 6000);
}

async function formular(s, e = {}) {
  const felder = Object.entries(S[s].felder).filter(([, d]) => !d.berechnet);
  const wahl = {};
  await Promise.all(felder.filter(([, d]) => d.typ === 'verweis').map(async ([f, d]) => { wahl[f] = (await hole(d.auf)).eintraege; }));
  const eingabe = ([f, d]) => {
    const w = e[f] ?? '', pf = d.pflicht ? ' required' : '', n = `name="${f}" id="f-${f}"`;
    if (d.typ === 'langtext') return `<textarea ${n} rows="4"${pf}>${text(w)}</textarea>`;
    if (d.typ === 'auswahl') return `<select ${n}${pf}><option value=""></option>${d.optionen.map(o => `<option${o === w ? ' selected' : ''}>${text(o)}</option>`).join('')}</select>`;
    if (d.typ === 'verweis') return `<select ${n}${pf}><option value=""></option>${wahl[f].map(o => `<option value="${o.id}"${o.id === Number(w) ? ' selected' : ''}>${text(o[anzeige(d.auf)])}</option>`).join('')}</select>`;
    if (d.typ === 'ja_nein') return `<input type="checkbox" ${n}${w ? ' checked' : ''}>`;
    const art = { datum: 'date', email: 'email', telefon: 'tel' }[d.typ] || 'text';
    const wert = (d.typ === 'zahl' || d.typ === 'geld') && w !== '' ? String(w).replace('.', ',') : w;
    return `<input type="${art}" ${n} value="${text(wert)}"${pf}${d.typ === 'zahl' || d.typ === 'geld' ? ' inputmode="decimal"' : ''}>`;
  };
  const fenster = $('#fenster');
  fenster.innerHTML = `<form method="dialog"><h2>${text(einzahl(s))} ${e.id ? 'ändern' : 'anlegen'}</h2>
    ${felder.map(x => `<label class="${x[1].typ === 'ja_nein' ? 'haken' : ''}" for="f-${x[0]}"><span>${text(x[1].titel)}${x[1].pflicht ? '' : ' <em>(kann leer bleiben)</em>'}</span>${eingabe(x)}</label>`).join('')}
    <p class="fehler" role="alert" hidden></p>
    <div class="knoepfe"><button type="button" class="ruhig" data-zu>Abbrechen</button><button class="haupt">Speichern</button></div></form>`;
  fenster.showModal();
  return new Promise(fertig => {
    $('[data-zu]', fenster).onclick = () => { fenster.close(); fertig(null); };
    fenster.oncancel = () => fertig(null);
    $('form', fenster).onsubmit = async ev => {
      ev.preventDefault();
      const werte = Object.fromEntries(felder.map(([f, d]) => { const el = $('#f-' + f); return [f, d.typ === 'ja_nein' ? el.checked : el.value === '' ? null : el.value]; }));
      try {
        const neu = await hole(e.id ? `${s}/${e.id}` : s, e.id ? 'PUT' : 'POST', werte);
        fenster.close(); melde('Gespeichert.'); fertig(neu);
      } catch (x) { const p = $('.fehler', fenster); p.textContent = x.message; p.hidden = false; }
    };
  });
}

function kopfzeile(s) {
  return `<div class="zeile"><h1>${text(S[s].titel)}</h1><button class="haupt" data-neu>${text(einzahl(s))} anlegen</button></div>`;
}

async function listenseite(s) {
  const { eintraege } = await hole(s), def = S[s], tafel = def.tafel && def.felder[def.tafel];
  const spalten = Object.entries(def.felder).filter(([, d]) => d.typ !== 'langtext').slice(0, 7);
  const male = gesucht => {
    const g = gesucht.trim().toLowerCase();
    const da = eintraege.filter(e => !g || Object.entries(e).some(([k, w]) => k !== 'id' && String(w ?? '').toLowerCase().includes(g)));
    if (!da.length) return `<p class="nichts">${eintraege.length ? 'Nichts gefunden.' : `Noch nichts da. Lege den ersten Eintrag an.`}</p>`;
    if (tafel) {
      const geldfeld = Object.entries(def.felder).find(([, d]) => d.typ === 'geld')?.[0];
      return `<div class="tafel">${tafel.optionen.map(o => {
        const k = da.filter(e => e[def.tafel] === o);
        return `<section data-spalte="${text(o)}"><h2>${text(o)} <span>${geldfeld ? geld.format(k.reduce((a, e) => a + (e[geldfeld] || 0), 0)) : k.length}</span></h2>
          ${k.map(e => `<a class="karte" draggable="true" data-id="${e.id}" href="#${s}/${e.id}"><b>${text(e[anzeige(s)])}</b>${spalten.filter(([f, d]) => f !== anzeige(s) && f !== def.tafel && e[f] != null && d.typ !== 'ja_nein').slice(0, 3).map(([f, d]) => `<span>${d.typ === 'verweis' ? text(e[f + '_text']) : zeige(d, e, f).replace(/<[^>]+>/g, '')}</span>`).join('')}</a>`).join('')}</section>`;
      }).join('')}</div>`;
    }
    return `<div class="tabelle"><table><thead><tr>${spalten.map(([, d]) => `<th${d.typ === 'geld' || d.typ === 'zahl' ? ' class="zahl"' : ''}>${text(d.titel)}</th>`).join('')}</tr></thead>
      <tbody>${da.map(e => `<tr data-id="${e.id}">${spalten.map(([f, d]) => `<td data-titel="${text(d.titel)}"${d.typ === 'geld' || d.typ === 'zahl' ? ' class="zahl"' : ''}>${f === anzeige(s) ? `<a class="name" href="#${s}/${e.id}">${text(e[f])}</a>` : zeige(d, e, f)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  };
  const inhalt = $('#inhalt');
  inhalt.innerHTML = kopfzeile(s) + `${eintraege.length > 5 ? '<input id="suche" type="search" placeholder="Suchen" aria-label="Suchen">' : ''}<div id="liste">${male('')}</div>`;
  const verbinde = () => {
    inhalt.querySelectorAll('tr[data-id]').forEach(z => { z.onclick = ev => { if (!ev.target.closest('a')) location.hash = `${s}/${z.dataset.id}`; }; });
    inhalt.querySelectorAll('.karte').forEach(k => { k.ondragstart = ev => ev.dataTransfer.setData('text', k.dataset.id); });
    inhalt.querySelectorAll('[data-spalte]').forEach(sp => {
      sp.ondragover = ev => ev.preventDefault();
      sp.ondrop = async ev => { ev.preventDefault(); try { await hole(`${s}/${ev.dataTransfer.getData('text')}`, 'PUT', { [def.tafel]: sp.dataset.spalte }); } catch (x) { melde(x.message); } zeichne(); };
    });
  };
  verbinde();
  if ($('#suche')) $('#suche').oninput = ev => { $('#liste').innerHTML = male(ev.target.value); verbinde(); };
  $('[data-neu]').onclick = async () => { if (await formular(s)) zeichne(); };
}

async function einzelseite(s, id) {
  const e = await hole(`${s}/${id}`), def = S[s];
  const dazu = await Promise.all(Object.entries(S).flatMap(([t, d]) => Object.entries(d.felder).filter(([, x]) => x.typ === 'verweis' && x.auf === s).map(async ([f]) => ({ t, f, da: (await hole(`${t}?${f}=${id}`)).eintraege }))));
  $('#inhalt').innerHTML = `<p><a class="zurueck" href="#${s}">‹ ${text(def.titel)}</a></p>
    <div class="zeile"><h1>${text(e[anzeige(s)])}</h1><div class="knoepfe"><button class="ruhig" data-weg>Löschen</button><button class="haupt" data-aendern>Ändern</button></div></div>
    <dl>${Object.entries(def.felder).map(([f, d]) => `<div><dt>${text(d.titel)}</dt><dd>${zeige(d, e, f)}</dd></div>`).join('')}</dl>
    ${dazu.map(({ t, f, da }) => `<section class="dazu"><div class="zeile"><h2>${text(S[t].titel)}</h2><button class="ruhig" data-dazu="${t}" data-feld="${f}">${text(einzahl(t))} anlegen</button></div>
      ${da.length ? `<ul>${da.map(x => `<li><a href="#${t}/${x.id}">${text(x[anzeige(t)])}</a>${S[t].tafel ? ` <span class="marke">${text(x[S[t].tafel])}</span>` : ''}</li>`).join('')}</ul>` : '<p class="nichts">Noch nichts da.</p>'}</section>`).join('')}`;
  $('[data-aendern]').onclick = async () => { if (await formular(s, e)) zeichne(); };
  $('[data-weg]').onclick = async () => {
    await hole(`${s}/${id}`, 'DELETE');
    location.hash = s;
    melde('Gelöscht.', async () => { await hole(`${s}/${id}/wiederherstellen`, 'POST', {}); location.hash = `${s}/${id}`; });
  };
  document.querySelectorAll('[data-dazu]').forEach(k => { k.onclick = async () => { if (await formular(k.dataset.dazu, { [k.dataset.feld]: Number(id) })) zeichne(); }; });
}

async function zeichne() {
  const [s, id] = location.hash.slice(1).split('/'), wo = S[s] ? s : Object.keys(S)[0];
  $('#menue').innerHTML = Object.entries(S).map(([k, d]) => `<a href="#${k}"${k === wo ? ' aria-current="page"' : ''}>${text(d.titel)}</a>`).join('');
  try { await (id && S[s] ? einzelseite(s, id) : listenseite(wo)); } catch (x) { $('#inhalt').innerHTML = `<p class="nichts">${text(x.message)}</p>`; }
  document.body.dataset.bereit = 'ja';
}

APP = await hole('_app'); S = APP.sammlungen;
document.title = APP.name; $('#appname').textContent = APP.name; $('#person').textContent = APP.person?.name || '';
addEventListener('hashchange', zeichne);
await zeichne();
