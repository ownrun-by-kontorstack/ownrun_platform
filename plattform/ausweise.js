// Wer spricht da? Menschen weisen sich mit ihrem Firmenkonto aus, Läufe mit einem Einmal-Schlüssel.
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { ausweis } from './azure-ausweis.js';
import { Halt } from './kette.js';

export const neu = (n = 32) => randomBytes(n).toString('base64url');
export const hash = t => createHash('sha256').update(t).digest('hex');

export function menschen(env) {
  if (env.OWNRUN_ENTWICKLUNG === '1') {
    // Nur für die lokale Probe. Der Server bindet dann ausschließlich an 127.0.0.1, siehe server.js.
    return async t => {
      const m = /^lokal:([a-z]+)$/.exec(t || '');
      return m ? { art: 'mensch', id: 'lokal:' + m[1], mandant: 'lokal', mail: m[1] + '@example.org', name: m[1] } : null;
    };
  }
  const schluessel = createRemoteJWKSet(new URL('https://login.microsoftonline.com/common/discovery/v2.0/keys'));
  return async t => {
    if (!t) return null;
    try {
      const { payload: p } = await jwtVerify(t, schluessel, { audience: env.OWNRUN_CLIENT_ID, algorithms: ['RS256'] });
      if (!/^[0-9a-f-]{36}$/.test(p.tid) || p.iss !== `https://login.microsoftonline.com/${p.tid}/v2.0` || !p.oid) return null;
      const mail = String(p.preferred_username || p.email || '').toLowerCase();
      return { art: 'mensch', id: `${p.tid}:${p.oid}`, mandant: p.tid, mail, name: p.name || mail };
    } catch { return null; }
  };
}

/** Unterschreibt den Eintritt in eine App. In Azure liegt der Schlüssel im Key Vault und verlässt ihn nie. */
export async function unterschrift(env) {
  let jwk, unterschreibe;
  if (env.OWNRUN_KEYVAULT) {
    const kv = async (pfad, daten) => {
      const r = await fetch(`${env.OWNRUN_KEYVAULT}/keys/eintritt${pfad}?api-version=7.4`, {
        method: daten ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + await ausweis('https://vault.azure.net'), 'Content-Type': 'application/json' }, body: daten && JSON.stringify(daten)
      });
      if (!r.ok) throw new Error('Key Vault: ' + r.status);
      return r.json();
    };
    const { key } = await kv('');
    jwk = { kty: 'EC', crv: 'P-256', x: key.x, y: key.y };
    const fassung = '/' + key.kid.split('/').pop();
    unterschreibe = async t => (await kv(fassung + '/sign', { alg: 'ES256', value: createHash('sha256').update(t).digest('base64url') })).value;
  } else {
    if (env.OWNRUN_ENTWICKLUNG !== '1') throw new Error('OWNRUN_KEYVAULT fehlt.');
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const k = publicKey.export({ format: 'jwk' });
    jwk = { kty: 'EC', crv: 'P-256', x: k.x, y: k.y };
    unterschreibe = async t => sign('sha256', Buffer.from(t), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  }
  const b = w => Buffer.from(JSON.stringify(w)).toString('base64url');
  return {
    jwk: JSON.stringify(jwk),
    async ticket({ app, nonce, person }) {
      const t = `${b({ alg: 'ES256', typ: 'JWT' })}.${b({ iss: 'ownrun', aud: app, nonce, mail: person.mail, name: person.name, exp: Math.floor(Date.now() / 1000) + 60 })}`;
      return `${t}.${await unterschreibe(t)}`;
    }
  };
}

export function laeufe(db) {
  return {
    async anlegen({ app, aenderung, art, version = null, minuten }) {
      const id = neu(9), schluessel = neu();
      await db.frage(`INSERT INTO lauf (id, app, aenderung, art, version, schluessel_hash, ablauf) VALUES ($1, $2, $3, $4, $5, $6, now() + make_interval(mins => $7))`,
        [id, app, aenderung, art, version, hash(schluessel), minuten]);
      return { id, schluessel };
    },
    async wer(schluessel, ...arten) {
      const l = schluessel && await db.eins('SELECT * FROM lauf WHERE schluessel_hash = $1 AND offen AND ablauf > now()', [hash(schluessel)]);
      if (!l || !arten.includes(l.art)) throw new Halt('Dieser Schlüssel gilt nicht (mehr).', 401);
      return l;
    },
    schliesse: id => db.frage('UPDATE lauf SET offen = false WHERE id = $1', [id]),
    fortschritt: (id, text) => db.frage('UPDATE lauf SET fortschritt = $2 WHERE id = $1 AND offen', [id, String(text).slice(0, 200)])
  };
}
