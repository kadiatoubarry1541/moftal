import crypto from 'crypto';
import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { config } from '../../config.js';

/**
 * Double authentification des administrateurs : après le mot de passe, un code à
 * 6 chiffres qui change toutes les 30 secondes (norme TOTP, RFC 6238), ou un code
 * de secours à usage unique. Un mot de passe volé ne suffit plus pour entrer.
 *
 * La clé partagée est chiffrée en base ; les codes de secours n'y sont que sous
 * forme d'empreinte. Ces empreintes ne dépendent pas de JWT_SECRET : si cette clé
 * est changée, la clé partagée devient illisible, mais les codes de secours
 * marchent toujours.
 */
const PAS_SECONDES = 30;
const NB_CODES_SECOURS = 10;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

let tablePrete = null;
export function ensureTableDoubleAuth() {
  tablePrete ||= sequelize.query(`
    CREATE TABLE IF NOT EXISTS double_auth (
      numero_h     VARCHAR(80) PRIMARY KEY,
      secret       TEXT NOT NULL,
      actif        BOOLEAN NOT NULL DEFAULT false,
      codes        JSONB NOT NULL DEFAULT '[]',
      dernier_pas  BIGINT NOT NULL DEFAULT 0,
      cree_le      TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`).catch((e) => { tablePrete = null; throw e; });
  return tablePrete;
}

// ─── Code à 6 chiffres ───────────────────────────────────────────────────────
export function enBase32(octets) {
  let bits = '', sortie = '';
  for (const o of octets) bits += o.toString(2).padStart(8, '0');
  for (let i = 0; i < bits.length; i += 5) sortie += ALPHABET[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)];
  return sortie;
}
export function depuisBase32(texte) {
  let bits = '';
  for (const c of texte) bits += ALPHABET.indexOf(c).toString(2).padStart(5, '0');
  return Buffer.from((bits.match(/.{8}/g) || []).map((b) => parseInt(b, 2)));
}
export const pasActuel = (ms = Date.now()) => Math.floor(ms / 1000 / PAS_SECONDES);
export function codePour(secret, pas) {
  const compteur = Buffer.alloc(8);
  compteur.writeBigUInt64BE(BigInt(pas));
  const h = crypto.createHmac('sha1', depuisBase32(secret)).update(compteur).digest();
  const d = h[h.length - 1] & 15;
  return String((h.readUInt32BE(d) & 0x7fffffff) % 1e6).padStart(6, '0');
}

// ─── Chiffrement de la clé partagée ──────────────────────────────────────────
const cleChiffrement = () => crypto.createHash('sha256').update(`double-auth|${config.JWT_SECRET}`).digest();
function chiffrer(texte) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', cleChiffrement(), iv);
  const contenu = Buffer.concat([c.update(texte, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), contenu].map((b) => b.toString('base64')).join('.');
}
function dechiffrer(texte) {
  try {
    const [iv, etiquette, contenu] = String(texte).split('.').map((b) => Buffer.from(b, 'base64'));
    const d = crypto.createDecipheriv('aes-256-gcm', cleChiffrement(), iv, { authTagLength: 16 });
    d.setAuthTag(etiquette);
    return Buffer.concat([d.update(contenu), d.final()]).toString('utf8');
  } catch { return null; }
}

// ─── Codes de secours ────────────────────────────────────────────────────────
const normaliser = (code) => String(code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const empreinte = (numeroH, code) => crypto.createHash('sha256').update(`${numeroH}|${normaliser(code)}`).digest('hex');
function nouveauxCodes(numeroH) {
  // 10 caractères tirés parmi 32 (50 bits) : impossible à deviner
  const codes = Array.from({ length: NB_CODES_SECOURS }, () => {
    const c = Array.from({ length: 10 }, () => ALPHABET[crypto.randomInt(32)]).join('');
    return `${c.slice(0, 5)}-${c.slice(5)}`;
  });
  return { codes, empreintes: codes.map((c) => empreinte(numeroH, c)) };
}

async function lire(numeroH) {
  await ensureTableDoubleAuth();
  const [l] = await sequelize.query('SELECT * FROM double_auth WHERE numero_h = :n', { replacements: { n: numeroH }, type: QueryTypes.SELECT });
  return l || null;
}

export async function etatDoubleAuth(numeroH) {
  const l = await lire(numeroH);
  return { active: !!l?.actif, codesRestants: l?.actif ? l.codes.length : 0 };
}

/** Nouvelle clé, pas encore active : elle le devient avec un premier code juste. */
export async function preparer(numeroH) {
  await ensureTableDoubleAuth();
  const secret = enBase32(crypto.randomBytes(20));
  const [lignes] = await sequelize.query(
    `INSERT INTO double_auth (numero_h, secret) VALUES (:n, :s)
     ON CONFLICT (numero_h) DO UPDATE SET secret = EXCLUDED.secret, dernier_pas = 0 WHERE double_auth.actif = false
     RETURNING numero_h`, { replacements: { n: numeroH, s: chiffrer(secret) } });
  if (!lignes.length) return null; // déjà active : à désactiver d'abord
  const uri = `otpauth://totp/${encodeURIComponent(`Moftal:${numeroH}`)}?secret=${secret}&issuer=Moftal&algorithm=SHA1&digits=6&period=${PAS_SECONDES}`;
  return { secret, uri };
}

// Essais ratés par compte : 5 en 15 minutes
const essais = new Map();
const FENETRE = 15 * 60 * 1000;
setInterval(() => { for (const [k, v] of essais) if (Date.now() - v.t > FENETRE) essais.delete(k); }, FENETRE).unref();
export const tropDEssais = (numeroH) => { const e = essais.get(numeroH); return !!e && Date.now() - e.t < FENETRE && e.n >= 5; };
export function noterEchec(numeroH) {
  const e = essais.get(numeroH);
  if (e && Date.now() - e.t < FENETRE) e.n += 1; else essais.set(numeroH, { n: 1, t: Date.now() });
}

async function codeDuTelephoneJuste(ligne, code) {
  const secret = dechiffrer(ligne.secret);
  if (!secret) { console.error('🚨 Double authentification : clé illisible (JWT_SECRET changé ?). Utiliser un code de secours.'); return false; }
  const maintenant = pasActuel();
  // Une période d'avance ou de retard : téléphone pas exactement à l'heure
  for (const pas of [maintenant, maintenant - 1, maintenant + 1]) {
    if (!crypto.timingSafeEqual(Buffer.from(codePour(secret, pas)), Buffer.from(code))) continue;
    // Un code ne sert qu'une fois, même envoyé deux fois au même instant
    const [ok] = await sequelize.query('UPDATE double_auth SET dernier_pas = :p WHERE numero_h = :n AND dernier_pas < :p RETURNING numero_h',
      { replacements: { p: pas, n: ligne.numero_h } });
    return ok.length > 0;
  }
  return false;
}

/** Vérifie un code (téléphone ou secours) et le consomme : 'ok', 'faux' ou 'bloque'. */
export async function verifierCode(numeroH, saisie, { secoursPermis = true } = {}) {
  if (tropDEssais(numeroH)) return 'bloque';
  const ligne = await lire(numeroH);
  const code = normaliser(saisie);
  let juste = false;
  if (ligne && /^\d{6}$/.test(code)) juste = await codeDuTelephoneJuste(ligne, code);
  else if (ligne?.actif && secoursPermis && code.length === 10) {
    const [ok] = await sequelize.query(
      'UPDATE double_auth SET codes = codes - CAST(:h AS text) WHERE numero_h = :n AND jsonb_exists(codes, :h) RETURNING numero_h',
      { replacements: { h: empreinte(numeroH, code), n: numeroH } });
    juste = ok.length > 0;
  }
  if (!juste) { noterEchec(numeroH); return 'faux'; }
  essais.delete(numeroH);
  return 'ok';
}

/** Met en service (ou garde en service) avec 10 nouveaux codes de secours, montrés une seule fois. */
export async function activerAvecCodes(numeroH) {
  const { codes, empreintes } = nouveauxCodes(numeroH);
  await sequelize.query('UPDATE double_auth SET actif = true, codes = CAST(:c AS jsonb) WHERE numero_h = :n',
    { replacements: { c: JSON.stringify(empreintes), n: numeroH } });
  return codes;
}

export async function desactiver(numeroH) {
  await ensureTableDoubleAuth();
  await sequelize.query('DELETE FROM double_auth WHERE numero_h = :n', { replacements: { n: numeroH } });
}
