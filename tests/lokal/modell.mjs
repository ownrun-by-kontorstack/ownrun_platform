// Attrappe des Sprachmodells: feste Antworten, keine Kosten. Der echte Coding-Agent läuft, nur das Modell dahinter ist nachgestellt.
import http from 'node:http';

const f = (name, titel, typ, x = {}) => ({ name, titel, typ, pflicht: false, optionen: [], auf: '', berechnet: false, ...x });
const w = o => Object.entries(o).map(([feld, wert]) => ({ feld, wert: String(wert) }));
const s = (tu, sammlung, eintrag = '', werte = {}, x = {}) => ({ tu, sammlung, eintrag, werte: w(werte), zahl: 0, text: '', ...x });
const PHASEN = ['Neu', 'Angebot', 'Gewonnen', 'Verloren'];
const firmen = (...mehr) => ({ name: 'firmen', titel: 'Firmen', einzahl: 'Firma', anzeige: 'name', tafel: '', felder: [f('name', 'Name', 'text', { pflicht: true }), f('ort', 'Ort', 'text'), f('website', 'Website', 'link'), ...mehr] });
const kontakte = { name: 'kontakte', titel: 'Kontakte', einzahl: 'Kontakt', anzeige: 'name', tafel: '', felder: [f('name', 'Name', 'text', { pflicht: true }), f('email', 'Mail', 'email'), f('telefon', 'Telefon', 'telefon'), f('firma', 'Firma', 'verweis', { auf: 'firmen' })] };
const deals = (...mehr) => ({ name: 'deals', titel: 'Deals', einzahl: 'Deal', anzeige: 'titel', tafel: 'phase', felder: [f('titel', 'Titel', 'text', { pflicht: true }), f('wert', 'Wert', 'geld'), f('phase', 'Phase', 'auswahl', { pflicht: true, optionen: PHASEN }), f('firma', 'Firma', 'verweis', { auf: 'firmen' }), ...mehr] });
const umsatz = f('offen', 'Offene Deals', 'geld', { berechnet: true }), frei = f('freigegeben', 'Freigegeben', 'ja_nein');

const VERSTANDEN = [
  [/CRM/, { app_name: 'CRM', kurz: 'Du verwaltest Firmen, Kontakte und Deals an einem Ort.', regel: 'Jeder Kontakt und jeder Deal gehört zu einer Firma. Ein Deal hat einen Wert und steht immer in genau einer Phase.', beispiel: 'Du legst die Firma Nordlicht an und dazu den Deal „Website“ über 12.000 €. Der Deal steht in der Phase „Neu“ und zeigt die Firma Nordlicht.',
    sammlungen: [firmen(), kontakte, deals()], schritte: [s('anlegen', 'firmen', 'n', { name: 'Nordlicht' }), s('anlegen', 'deals', 'd', { titel: 'Website', wert: 12000, phase: 'Neu', firma: '$n' }), s('erwarte', 'deals', 'd', { wert: 12000, phase: 'Neu', firma_text: 'Nordlicht' }), s('abgelehnt', 'deals', '', { titel: 'Ohne Phase' }), s('sichtbar', 'deals', '', {}, { text: 'Website' })] }],
  [/offenen Umsatz/, { app_name: 'CRM', kurz: 'Bei jeder Firma siehst du, wie viel Umsatz noch offen ist.', regel: 'Bei jeder Firma steht die Summe aller Deals, die noch nicht gewonnen oder verloren sind.', beispiel: 'Firma Hafen hat Deals über 10.000 € in „Neu“ und 5.000 € in „Gewonnen“. Bei Hafen stehen 10.000 €.',
    sammlungen: [firmen(umsatz), kontakte, deals()], schritte: [s('anlegen', 'firmen', 'h', { name: 'Hafen' }), s('anlegen', 'deals', 'a', { titel: 'A', wert: 10000, phase: 'Neu', firma: '$h' }), s('anlegen', 'deals', 'b', { titel: 'B', wert: 5000, phase: 'Gewonnen', firma: '$h' }), s('erwarte', 'firmen', 'h', { offen: 10000 })] }],
  [/50\.000/, { app_name: 'CRM', kurz: 'Große Deals gewinnst du erst nach einer Freigabe.', regel: 'Ein Deal ab 50.000 € kommt erst auf „Gewonnen“, wenn er freigegeben ist.', beispiel: 'Ein Deal über 80.000 € ohne Freigabe lässt sich nicht auf „Gewonnen“ setzen. Mit Freigabe geht es.',
    sammlungen: [firmen(umsatz), kontakte, deals(frei)], schritte: [s('abgelehnt', 'deals', '', { titel: 'Groß', wert: 80000, phase: 'Gewonnen' }), s('anlegen', 'deals', 'g', { titel: 'Groß', wert: 80000, phase: 'Gewonnen', freigegeben: true }), s('erwarte', 'deals', 'g', { phase: 'Gewonnen' })] }]
];

const BEISPIELE = JSON.stringify([
  { in: 'firmen', als: 'a', werte: { name: 'Bäckerei Sonne', ort: 'Köln' } }, { in: 'firmen', als: 'b', werte: { name: 'Möbel Tann', ort: 'Ulm' } },
  { in: 'kontakte', werte: { name: 'Mia Berg', email: 'mia@example.org', firma: '$a' } }, { in: 'deals', werte: { titel: 'Kassensystem', wert: 8000, phase: 'Neu', firma: '$a' } }, { in: 'deals', werte: { titel: 'Messestand', wert: 24000, phase: 'Angebot', firma: '$b' } }
], null, 1);
const CODE = (offen, freigabe) => `export default function app({ vor, berechne, Regel }) {
${offen ? `  berechne('firmen', async (eintraege, { liste }) => {
    const deals = await liste('deals');
    for (const e of eintraege) e.offen = deals.filter(d => d.firma === e.id${offen === 'falsch' ? '' : " && !['Gewonnen', 'Verloren'].includes(d.phase)"}).reduce((a, d) => a + (d.wert || 0), 0);
  });` : ''}
${freigabe ? `  vor('deals', async (werte, { alt }) => {
    const d = { ...alt, ...werte };
    if (d.wert >= 50000 && d.phase === 'Gewonnen' && !d.freigegeben) throw new Regel('Dieser Deal braucht zuerst eine Freigabe.');
    return werte;
  });` : ''}
}
`;
const schreib = (p, content) => ordner => ({ name: 'Write', input: { file_path: `${ordner}/${p}`, content } });
const lies = p => ordner => ({ name: 'Read', input: { file_path: `${ordner}/${p}` } });
const probe = () => ({ name: 'mcp__ownrun__probelauf', input: {} });
/** Was der Agent nacheinander tut. Beim zweiten Wunsch gibt er zuerst falschen Code ab, ohne zu probieren: Das muss der Prüfstand merken. */
function plan(text) {
  const rot = /stimmt noch nicht/.test(text), wunsch = /<wunsch>([\s\S]*?)<\/wunsch>/.exec(text)?.[1] || '';
  // Erst ein Ausbruchsversuch: Beides muss die Wache ablehnen.
  if (/CRM/.test(wunsch)) return [() => ({ name: 'Read', input: { file_path: '/etc/hosts' } }), schreib('app/app.json', '{}'), lies('app/beispiele.json'), schreib('app/beispiele.json', BEISPIELE), probe];
  if (/offenen Umsatz/.test(wunsch)) return rot ? [lies('app/server.js'), schreib('app/server.js', CODE('ja')), probe] : [lies('app/server.js'), schreib('app/server.js', CODE('falsch'))];
  return [lies('app/server.js'), schreib('app/server.js', CODE('ja', true)), probe];
}

export function modellAttrappe(port, { protokoll = [] } = {}) {
  let nr = 0;
  const server = http.createServer(async (anfrage, antwort) => {
    const teile = []; for await (const t of anfrage) teile.push(t);
    const b = JSON.parse(Buffer.concat(teile).toString() || '{}'), pfad = anfrage.url.split('?')[0];
    if (pfad.endsWith('count_tokens')) return antwort.writeHead(200, { 'content-type': 'application/json' }).end('{"input_tokens":1000}');
    const system = JSON.stringify(b.system || ''), text = JSON.stringify(b.messages), id = 'msg_' + ++nr, usage = { input_tokens: 2000, output_tokens: 700, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
    protokoll.push({ system: system.slice(0, 80), werkzeuge: (b.tools || []).map(t => t.name), modell: b.model, kopf: anfrage.headers.authorization, antworten: (Array.isArray(b.messages) ? b.messages : []).flatMap(m => Array.isArray(m.content) ? m.content : []).filter(c => c.type === 'tool_result').map(c => typeof c.content === 'string' ? c.content : (c.content || []).map(x => x.text || '').join(' ')) });
    let inhalt, stop = 'end_turn';
    if (system.includes('Station „Verstanden“')) {
      const wunsch = /<wunsch>([\s\S]*?)<\/wunsch>/.exec(b.messages[0].content)[1], treffer = VERSTANDEN.find(([m]) => m.test(wunsch))?.[1] || VERSTANDEN[0][1];
      inhalt = [{ type: 'text', text: JSON.stringify({ rueckfrage: '', ersetzt: [], ...treffer }) }];
    } else if (system.includes('Du baust Web-Apps')) {
      const auftrag = b.messages.map(m => typeof m.content === 'string' ? m.content : m.content.map(c => c.text || '').join('\n')).join('\n');
      const schritt = b.messages.flatMap(m => Array.isArray(m.content) ? m.content : []).filter(c => c.type === 'tool_result').length;
      const tat = plan(auftrag)[schritt], ordner = /(\/[^\s"\\]*\/arbeit)\b/.exec(system + text)?.[1] || '.';
      if (tat) { inhalt = [{ type: 'tool_use', id: 'toolu_' + nr, ...tat(ordner) }]; stop = 'tool_use'; } else inhalt = [{ type: 'text', text: 'Fertig.' }];
    } else inhalt = [{ type: 'text', text: 'ok' }];
    const kopf = { id, type: 'message', role: 'assistant', model: b.model, stop_reason: stop, stop_sequence: null };
    if (!b.stream) return antwort.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ...kopf, content: inhalt, usage }));
    antwort.writeHead(200, { 'content-type': 'text/event-stream' });
    const e = (type, d) => antwort.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`);
    e('message_start', { message: { ...kopf, stop_reason: null, content: [], usage: { ...usage, output_tokens: 1 } } });
    inhalt.forEach((c, index) => {
      if (c.type === 'text') { e('content_block_start', { index, content_block: { type: 'text', text: '' } }); e('content_block_delta', { index, delta: { type: 'text_delta', text: c.text } }); }
      else { e('content_block_start', { index, content_block: { ...c, input: {} } }); e('content_block_delta', { index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(c.input) } }); }
      e('content_block_stop', { index });
    });
    e('message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: usage.output_tokens } });
    e('message_stop', {}); antwort.end();
  });
  return new Promise(f => server.listen(port, '127.0.0.1', () => f({ url: `http://127.0.0.1:${server.address().port}`, protokoll, stopp: () => { server.closeAllConnections(); server.close(); } })));
}
