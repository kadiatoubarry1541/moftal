/**
 * Règle 5 du projet : le public ne voit ni le téléphone ni l'e-mail d'un pro.
 * Un pro ne doit donc pas les écrire dans ses textes publics (description,
 * services, publications, produits…) pour contourner Moftal.
 *
 * Détecte :
 *  - une adresse e-mail ;
 *  - un numéro guinéen (9 chiffres commençant par 6, ou fixe 30…), avec ou sans
 *    +224 / 00224, espaces, points ou tirets ;
 *  - un numéro international (+… ou 00… suivi de 8 à 15 chiffres).
 *  - un lien qui ouvre une discussion dans une autre messagerie (les autres liens,
 *    comme le site du professionnel, sont permis).
 * Un montant (« 600 000 000 FG ») n'est pas un numéro.
 */

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
// Suite de chiffres pouvant être séparés par un espace, un point, un tiret ou une barre
const SUITE = /(\+|00)?\d(?:[\s.\-/]?\d){7,16}/g;
const DEVISE_APRES = /^\s*(fg|gnf|f\b|francs?|fcfa|cfa|\$|€|usd|eur|xof|dollars?|euros?)/i;

// Adresses qui ouvrent une messagerie extérieure (mêmes que frontend/src/utils/lienMessagerie.ts)
const MESSAGERIE = /(^|[^a-z0-9-])((wa\.me|m\.me|t\.me|line\.me|signal\.(me|group)|imo\.im|ig\.me|discord\.gg|msng\.link|whatsapp\.com|messenger\.com|telegram\.(me|org|dog)|viber\.(com|me)|wechat\.com|facebook\.com\/messages|instagram\.com\/direct)(?![a-z0-9.-]*[a-z0-9])|(whatsapp|fb-messenger|tg|viber|sgnl):\/\/)/i;
export const estLienMessagerie = (texte) => MESSAGERIE.test(String(texte ?? ''));
export const REFUS_LIEN_MESSAGERIE = "Ce lien ouvre une autre messagerie. Sur Moftal, on se parle dans la messagerie Moftal. Retirez-le, puis réessayez.";

/** Les morceaux du texte qui sont un e-mail ou un numéro (jamais un prix). */
function morceauxContact(t) {
  const trouves = [...t.matchAll(new RegExp(EMAIL.source, 'gi'))].map((m) => ({ quoi: 'une adresse e-mail', debut: m.index, texte: m[0] }));
  for (const m of t.matchAll(SUITE)) {
    const brut = m[0];
    if (DEVISE_APRES.test(t.slice(m.index + brut.length))) continue; // un prix, pas un numéro
    const chiffres = brut.replace(/\D/g, '');
    const international = brut.startsWith('+') || brut.startsWith('00');
    const local = chiffres.replace(/^(00)?224/, '');
    if (/^6\d{8}$/.test(local) || /^30\d{6}$/.test(local) || (international && chiffres.replace(/^00/, '').length >= 8)) {
      trouves.push({ quoi: 'un numéro de téléphone', debut: m.index, texte: brut });
    }
  }
  return trouves;
}

export function trouverContact(texte) {
  return morceauxContact(String(texte ?? ''))[0]?.quoi || null;
}

// Textes libres des gestions (annonces, articles, produits…) repris sur le site public
const CHAMPS_TEXTE = new Set(['titre', 'title', 'nom', 'name', 'contenu', 'content', 'description', 'resume', 'texte', 'bio', 'commentaire', 'notes']);

/** Copie de la réponse où chaque contact écrit dans un texte est remplacé par « … ». */
export function masquerContacts(valeur, cle = null) {
  if (typeof valeur === 'string') {
    if (!CHAMPS_TEXTE.has(cle) || valeur.startsWith('data:')) return valeur;
    return morceauxContact(valeur).reduce((t, m) => t.replace(m.texte, '…'), valeur);
  }
  if (Array.isArray(valeur)) return valeur.map((v) => masquerContacts(v, cle));
  if (valeur && typeof valeur === 'object' && Object.getPrototypeOf(valeur) === Object.prototype) {
    return Object.fromEntries(Object.entries(valeur).map(([k, v]) => [k, masquerContacts(v, k)]));
  }
  return valeur;
}

/**
 * Vérifie plusieurs champs (textes, listes, objets). Renvoie le message d'erreur
 * à afficher, ou null si tout va bien.
 */
export function refusContact(...valeurs) {
  const textes = [];
  const collecter = (v) => {
    if (v == null) return;
    if (typeof v === 'string' || typeof v === 'number') textes.push(String(v));
    else if (Array.isArray(v)) v.forEach(collecter);
    else if (typeof v === 'object') Object.values(v).forEach(collecter);
  };
  valeurs.forEach(collecter);
  for (const t of textes) {
    if (estLienMessagerie(t)) return REFUS_LIEN_MESSAGERIE;
    const trouve = trouverContact(t);
    if (trouve) {
      return `Votre texte contient ${trouve}. Sur Moftal, vos clients vous contactent par rendez-vous ou commande : ils reçoivent vos coordonnées dès que vous acceptez. Retirez-le, puis réessayez.`;
    }
  }
  return null;
}
