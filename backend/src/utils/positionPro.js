/**
 * Position de l'établissement d'un professionnel.
 *
 *  - Posée par le pro sur place (« Je suis dans mon établissement ») ou sur la carte,
 *    avec un repère écrit et une photo de la façade : en Guinée, ce sont eux qui
 *    amènent le client à la bonne porte.
 *  - Jamais montrée au public (seulement le quartier, déjà dans l'adresse) : le point
 *    exact est donné au client dont le rendez-vous est accepté (règle 5 du projet).
 *  - Le quartier trouvé par le GPS est comparé au quartier déclaré : s'ils diffèrent,
 *    la position est signalée à l'administrateur.
 */

/** Champs de position : retirés des réponses publiques. */
export const CHAMPS_POSITION = ['latitude', 'longitude', 'repere', 'photoFacade', 'quartierGps', 'positionAVerifier', 'positionLe'];

export function sansPosition(objet) {
  if (!objet) return objet;
  const o = { ...objet };
  for (const c of CHAMPS_POSITION) delete o[c];
  return o;
}

/** Position à donner à un client autorisé (rendez-vous accepté). */
export function positionDe(compte) {
  if (!compte || compte.latitude == null || compte.longitude == null) return null;
  return {
    latitude: Number(compte.latitude),
    longitude: Number(compte.longitude),
    repere: compte.repere || null,
    photoFacade: compte.photoFacade || null,
  };
}

const MOTS_VIDES = new Set(['commune', 'quartier', 'secteur', 'de', 'du', 'des', 'la', 'le', 'les', 'l', 'rue', 'avenue', 'pres', 'face', 'en', 'et', 'a', 'au', 'guinee', 'republique']);

function mots(texte) {
  return String(texte || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().split(/[^a-z0-9]+/)
    .filter((m) => m.length >= 3 && !MOTS_VIDES.has(m));
}

/**
 * Le quartier donné par le GPS correspond-il à l'adresse déclarée ?
 * Vrai si un mot significatif est commun (« Kipé » dans « Kipé, Ratoma »).
 * Sans quartier GPS ou sans adresse déclarée, on ne peut pas conclure : vrai.
 */
export function quartierCorrespond(quartierGps, ...adresseDeclaree) {
  const gps = mots(quartierGps);
  const declare = new Set(mots(adresseDeclaree.join(' ')));
  if (!gps.length || !declare.size) return true;
  return gps.some((m) => declare.has(m));
}

/** Coordonnées valides (nombres dans les bornes de la Terre). */
export function coordonneesValides(lat, lng) {
  const a = Number(lat);
  const o = Number(lng);
  return Number.isFinite(a) && Number.isFinite(o) && a >= -90 && a <= 90 && o >= -180 && o <= 180 && !(a === 0 && o === 0);
}

/** Distance à vol d'oiseau entre deux points, en mètres. */
export function distanceMetres(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const rad = (d) => (Number(d) * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * Distance montrée au public (« Autour de moi ») : arrondie vers le haut,
 * par 200 m sous 1 km, puis par 500 m. Assez précise pour choisir, trop
 * grossière pour retrouver le point exact de l'établissement (règle 5).
 */
export function distancePublique(metres) {
  const m = Math.max(0, Number(metres) || 0);
  if (m < 1000) return Math.max(200, Math.ceil(m / 200) * 200);
  return Math.ceil(m / 500) * 500;
}
