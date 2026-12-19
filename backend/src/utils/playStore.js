import crypto from 'crypto';

/**
 * Téléchargements de l'application Moftal sur le Play Store, pour l'espace admin.
 *
 * Deux sources, la plus précise d'abord :
 *  1. Rapports officiels de la Play Console (chiffres exacts) : la Play Console
 *     dépose chaque mois un fichier « installs_<paquet>_<AAAAMM>_overview.csv »
 *     dans son espace de stockage (pubsite_prod_rev_…). Il faut, sur le serveur :
 *       PLAY_CONSOLE_BUCKET        = pubsite_prod_rev_0123456789 (Play Console → Télécharger les rapports → Statistiques)
 *       PLAY_SERVICE_ACCOUNT_JSON  = clé JSON du compte de service invité dans la Play Console
 *                                    (le contenu JSON, ou ce contenu encodé en base64)
 *  2. Sinon, la page publique de l'application sur le Play Store (palier « 10+ »
 *     et nombre approché que la page contient).
 * Le résultat est gardé 6 heures en mémoire.
 */

export const PAQUET_PLAY = 'com.moftal.twa';
const DUREE_CACHE_MS = 6 * 3600 * 1000;
let cache = null; // { at, valeur }

function compteDeService() {
  const brut = process.env.PLAY_SERVICE_ACCOUNT_JSON;
  if (!brut) return null;
  try {
    const texte = brut.trim().startsWith('{') ? brut : Buffer.from(brut, 'base64').toString('utf8');
    const c = JSON.parse(texte);
    return c.client_email && c.private_key ? c : null;
  } catch { return null; }
}

async function jetonGoogle(compte) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const maintenant = Math.floor(Date.now() / 1000);
  const entete = b64({ alg: 'RS256', typ: 'JWT' });
  const charge = b64({
    iss: compte.client_email,
    scope: 'https://www.googleapis.com/auth/devstorage.read_only',
    aud: 'https://oauth2.googleapis.com/token',
    iat: maintenant, exp: maintenant + 3600,
  });
  const signature = crypto.createSign('RSA-SHA256').update(`${entete}.${charge}`).sign(compte.private_key, 'base64url');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${entete}.${charge}.${signature}` }),
  });
  const d = await r.json().catch(() => null);
  if (!r.ok || !d?.access_token) throw new Error(`jeton refusé (${r.status})`);
  return d.access_token;
}

// Les rapports de la Play Console sont en UTF-16 (avec BOM) ; parfois en UTF-8.
function decoderCsv(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.slice(2).toString('utf16le');
  if (buf.length > 1 && buf[1] === 0x00) return buf.toString('utf16le');
  return buf.toString('utf8').replace(/^\uFEFF/, '');
}

function lireCsv(texte) {
  const lignes = texte.split(/\r?\n/).filter((l) => l.trim());
  const cols = (l) => l.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
  const entete = cols(lignes[0] || '').map((c) => c.toLowerCase());
  return { entete, lignes: lignes.slice(1).map(cols) };
}

async function depuisPlayConsole() {
  const bucket = process.env.PLAY_CONSOLE_BUCKET;
  const compte = compteDeService();
  if (!bucket || !compte) return null;
  const jeton = await jetonGoogle(compte);
  // Mois en cours, sinon le précédent (le fichier du mois apparaît après quelques jours)
  const mois = [0, 1].map((n) => {
    const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - n);
    return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  });
  for (const m of mois) {
    const objet = encodeURIComponent(`stats/installs/installs_${PAQUET_PLAY}_${m}_overview.csv`);
    const r = await fetch(`https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket)}/o/${objet}?alt=media`, {
      headers: { Authorization: `Bearer ${jeton}` },
    });
    if (r.status === 404) continue;
    if (!r.ok) throw new Error(`rapport illisible (${r.status})`);
    const { entete, lignes } = lireCsv(decoderCsv(Buffer.from(await r.arrayBuffer())));
    const col = (...noms) => entete.findIndex((h) => noms.some((n) => h === n));
    const iTotal = col('total user installs');
    const iActifs = col('active device installs');
    const iInstallsJour = col('daily user installs', 'install events');
    const derniere = [...lignes].reverse().find((l) => l.length >= entete.length - 1);
    if (!derniere) continue;
    const nombre = (i) => (i >= 0 && derniere[i] !== '' && !Number.isNaN(Number(derniere[i])) ? Number(derniere[i]) : null);
    let telechargements = nombre(iTotal);
    // Nouveau format de rapport sans total : on additionne les installations du mois
    if (telechargements == null && iInstallsJour >= 0) {
      telechargements = lignes.reduce((s, l) => s + (Number(l[iInstallsJour]) || 0), 0);
    }
    return {
      source: 'console',
      telechargements,
      appareilsActifs: nombre(iActifs),
      palier: null,
      date: derniere[entete.indexOf('date')] || null,
    };
  }
  return null;
}

async function depuisPagePublique() {
  const r = await fetch(`https://play.google.com/store/apps/details?id=${PAQUET_PLAY}&hl=en&gl=US`, {
    headers: { 'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'en' },
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw new Error(`page Play Store (${r.status})`);
  const html = await r.text();
  // Les données de la page contiennent ["10+",10,42,"10+"] : palier, minimum, nombre approché
  const m = html.match(/\["(\d[\d,]*\+)",(\d+),(\d+)(?:,"[^"]*")?\]/);
  if (m) return { source: 'page', telechargements: Number(m[3]), appareilsActifs: null, palier: m[1], date: null };
  const p = html.match(/>(\d[\d,.]*\+)<\/div><div[^>]*>Downloads</i);
  if (p) return { source: 'page', telechargements: null, appareilsActifs: null, palier: p[1], date: null };
  return { source: 'page', telechargements: null, appareilsActifs: null, palier: null, date: null };
}

/** { source, telechargements, appareilsActifs, palier, date, maj } — ou null si rien n'est lisible. */
export async function telechargementsPlayStore() {
  if (cache && Date.now() - cache.at < DUREE_CACHE_MS) return cache.valeur;
  let valeur = null;
  try { valeur = await depuisPlayConsole(); } catch (e) { console.error('Play Console :', e.message); }
  if (!valeur) {
    try { valeur = await depuisPagePublique(); } catch (e) { console.error('Play Store :', e.message); }
  }
  if (valeur) valeur.maj = new Date().toISOString();
  cache = { at: valeur ? Date.now() : Date.now() - DUREE_CACHE_MS + 10 * 60 * 1000, valeur };
  return valeur;
}
