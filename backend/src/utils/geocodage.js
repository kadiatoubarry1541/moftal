/**
 * Adresses et quartiers à partir de la carte OpenStreetMap (service Nominatim),
 * demandés par le serveur Moftal et non par le téléphone :
 *  - le quartier d'une position d'établissement est trouvé ici, pas envoyé par
 *    le téléphone (qui pouvait l'inventer ou l'omettre pour éviter la vérification) ;
 *  - une seule demande par seconde au plus et un en-tête qui identifie Moftal,
 *    comme l'exige le service public gratuit ;
 *  - les réponses sont gardées en mémoire : la même position ne coûte qu'une demande.
 *
 * NOMINATIM_URL : adresse d'un service à nous (ex. http://nominatim:8080) ;
 * « off » le coupe (tests, ou en cas d'abus).
 */

const UA = 'Moftal/1.0 (https://moftal.com)';
const MAX_CACHE = 2000;
const cache = new Map();
let file = Promise.resolve();
let dernier = 0;

const adresseService = () => (process.env.NOMINATIM_URL || 'https://nominatim.openstreetmap.org').replace(/\/$/, '');
export const geocodageActif = () => adresseService() !== 'off';

/** Attend son tour : une demande par seconde au plus. */
function tour() {
  const p = file.then(async () => {
    const attente = dernier + 1100 - Date.now();
    if (attente > 0) await new Promise((r) => setTimeout(r, attente));
    dernier = Date.now();
  });
  file = p.catch(() => {});
  return p;
}

async function demander(chemin) {
  if (!geocodageActif()) return null;
  if (cache.has(chemin)) return cache.get(chemin);
  await tour();
  const r = await fetch(`${adresseService()}${chemin}`, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'fr' },
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error(`geocodage ${r.status}`);
  const d = await r.json();
  if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value);
  cache.set(chemin, d);
  return d;
}

function quartierDe(a = {}) {
  return a.neighbourhood || a.suburb || a.quarter || a.city_district || a.village || a.town || a.hamlet || '';
}

function adresseLisible(d, lat, lng) {
  const a = d?.address || {};
  const parties = [
    a.road || a.pedestrian || a.footway,
    a.house_number,
    a.neighbourhood || a.suburb || a.quarter || a.hamlet || a.city_district,
    a.city || a.town || a.village || a.municipality,
    a.state,
    a.country,
  ].filter(Boolean);
  return parties.join(', ') || d?.display_name || `${Number(lat).toFixed(5)}, ${Number(lng).toFixed(5)}`;
}

/** Quartier et adresse d'une position ; null si le service ne répond pas. */
export async function adresseDuPoint(lat, lng) {
  try {
    // Arrondi à ~10 m : des positions très proches partagent la même réponse
    const la = Number(lat).toFixed(4);
    const lo = Number(lng).toFixed(4);
    const d = await demander(`/reverse?lat=${la}&lon=${lo}&format=json&addressdetails=1&zoom=18`);
    if (!d || d.error) return null;
    return { quartier: quartierDe(d.address), adresse: adresseLisible(d, lat, lng) };
  } catch {
    return null;
  }
}

/** Recherche d'un lieu écrit (« Kipé, Conakry ») ; null si introuvable. */
export async function rechercherLieu(texte) {
  const q = String(texte || '').trim().slice(0, 200);
  if (q.length < 2) return null;
  try {
    const d = await demander(`/search?q=${encodeURIComponent(q)}&format=json&limit=1&addressdetails=1`);
    const r = Array.isArray(d) ? d[0] : null;
    if (!r) return null;
    return {
      latitude: Number(r.lat),
      longitude: Number(r.lon),
      nom: r.display_name || q,
      quartier: quartierDe(r.address),
    };
  } catch {
    return null;
  }
}
