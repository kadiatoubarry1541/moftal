// ═══════════════════════════════════════════════════════════════
//  Système de tri par proximité géographique — Moftal
//  Principe : ce qui est près de toi apparaît EN PREMIER
//  Niveau 1 : même quartier/ville → Niveau 2 : même région
//  Niveau 3 : même pays         → Niveau 4 : reste du monde
// ═══════════════════════════════════════════════════════════════

import { WORLD_GEOGRAPHY } from './worldGeography';

// ─── Liste de pays pour le filtre manuel des pages service ──────
export const PAYS_LISTE = [
  'Guinée', 'Sénégal', 'Mali', 'Côte d\'Ivoire', 'Burkina Faso',
  'Niger', 'Mauritanie', 'Guinée-Bissau', 'Sierra Leone', 'Liberia',
  'Ghana', 'Bénin', 'Togo', 'Cameroun', 'Congo', 'Gabon',
  'France', 'Belgique', 'Canada', 'États-Unis', 'Maroc', 'Algérie',
  'Tunisie', 'Égypte', 'Afrique du Sud', 'Autre'
];

const normalizeText = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

// Cache des noms de villes/régions par pays (calculé depuis WORLD_GEOGRAPHY)
const countryPlaceNamesCache = new Map<string, Set<string>>();

function placeNamesForCountry(country: string): Set<string> {
  const key = normalizeText(country);
  const cached = countryPlaceNamesCache.get(key);
  if (cached) return cached;

  const names = new Set<string>();
  type Noeud = { name: string; children?: Noeud[] };
  const collect = (node: Noeud) => {
    names.add(normalizeText(node.name));
    (node.children || []).forEach(collect);
  };
  for (const continent of WORLD_GEOGRAPHY) {
    for (const pays of continent.children || []) {
      if (normalizeText(pays.name) === key) {
        collect(pays);
        break;
      }
    }
  }
  countryPlaceNamesCache.set(key, names);
  return names;
}

// ─── Filtre strict par pays pour les pages service ──────────────
// Un élément correspond au pays choisi si :
//  - son champ pays/country explicite correspond, OU
//  - sa localisation (ville/quartier en texte libre) appartient à ce pays, OU
//  - il n'a aucune info de localisation et le pays choisi est la Guinée (pays par défaut de la plateforme)
// Fiche quelconque (produit, fournisseur…) : ses champs de lieu sont lus en texte
type FicheLieu = Record<string, unknown>;
const texte = (o: FicheLieu, ...cles: string[]): string => {
  for (const c of cles) { const v = o[c]; if (typeof v === 'string' && v) return v; }
  return '';
};

export function matchesCountryFilter(item: FicheLieu, pays: string): boolean {
  if (!pays) return true;
  const target = normalizeText(pays);

  const adresse = item.address && typeof item.address === 'object' ? item.address as FicheLieu : {};
  const explicitCountry = texte(item, 'country', 'pays') || texte(adresse, 'country');
  if (explicitCountry && normalizeText(explicitCountry) !== 'pays') {
    return normalizeText(explicitCountry) === target;
  }

  const loc = texte(item, 'location', 'city', 'ville', 'localisation');
  if (loc) {
    const locNorm = normalizeText(loc);
    const places = placeNamesForCountry(pays);
    for (const place of places) {
      if (place && (locNorm.includes(place) || place.includes(locNorm))) return true;
    }
    return false;
  }

  return target === normalizeText('Guinée');
}

export interface GeoCoords {
  lat: number;
  lng: number;
}

export interface UserGeoContext {
  coords?: GeoCoords;       // GPS si accordé
  city?: string;            // ville actuelle (lieuResidence3 ou 2)
  region?: string;          // région (lieuResidence2 ou 1)
  country?: string;         // pays
}

// ─── Distance Haversine (km) entre deux coordonnées GPS ─────────
export function haversineKm(a: GeoCoords, b: GeoCoords): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) *
    Math.cos((b.lat * Math.PI) / 180) *
    Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.asin(Math.sqrt(h));
}

// ─── Récupère le contexte géographique de l'utilisateur connecté ─
export function getUserGeoContext(): UserGeoContext {
  try {
    const raw = localStorage.getItem("session_user") || localStorage.getItem("user");
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    const u = parsed.userData || parsed;

    // lieuResidence3 = plus précis (ville/quartier actuel)
    // lieuResidence2 = région
    // lieuResidence1 = pays/continent
    const city    = u.lieuResidence3 || u.lieuResidence2 || u.ville || "";
    const region  = u.lieuResidence2 || u.lieuResidence1 || u.regionOrigine || "";
    const country = u.lieuResidence1 || u.pays || u.country || "";

    return {
      city:    city?.toLowerCase().trim(),
      region:  region?.toLowerCase().trim(),
      country: country?.toLowerCase().trim(),
    };
  } catch {
    return {};
  }
}

// Une fiche peut porter sa distance : coordonnées GPS (agents, hôpitaux) ou
// distance approchée donnée par le serveur (pros : « moins de X km »).
type FicheProche = { city?: string; country?: string; coordinates?: GeoCoords; distanceKm?: number | null };

/** Distance (km) d'une fiche à l'utilisateur, si on la connaît. */
export function distanceFiche(item: FicheProche, user: UserGeoContext): number | null {
  if (!user.coords) return null;
  if (typeof item.distanceKm === 'number' && Number.isFinite(item.distanceKm)) return item.distanceKm;
  const c = item.coordinates;
  if (c && Number.isFinite(Number(c.lat)) && Number.isFinite(Number(c.lng))) {
    return haversineKm(user.coords, { lat: Number(c.lat), lng: Number(c.lng) });
  }
  return null;
}

/** Distance → même échelle que le tri par ville / région / pays :
 *  ≤ 5 km « près de vous » (0–1), ≤ 50 km « votre région » (1–10),
 *  ≤ 500 km « même pays » (10–150), au-delà : loin. */
function scoreDistance(km: number): number {
  if (km <= 5) return km / 5;
  if (km <= 50) return 1 + ((km - 5) / 45) * 9;
  if (km <= 500) return 10 + ((km - 50) / 450) * 140;
  return 999;
}

// ─── Score de proximité (0 = très proche, 999 = très loin) ──────
export function proximityScore(
  item: FicheProche,
  user: UserGeoContext
): number {
  // Priorité GPS si disponible
  const km = distanceFiche(item, user);
  if (km != null) return scoreDistance(km);

  const itemCity    = (item.city    || "").toLowerCase().trim();
  const itemCountry = (item.country || "").toLowerCase().trim();

  if (!itemCity && !itemCountry) return 500;

  // Même ville / quartier → score très faible (proche)
  if (user.city && itemCity && (
    itemCity.includes(user.city) || user.city.includes(itemCity)
  )) return 1;

  // Même région (lieuResidence2 contient souvent la ville)
  if (user.region && itemCity && (
    itemCity.includes(user.region) || user.region.includes(itemCity)
  )) return 10;

  // Même pays
  if (user.country && itemCountry && (
    itemCountry.includes(user.country) || user.country.includes(itemCountry)
  )) return 100;

  // Même pays via ville (ex: "Conakry" → Guinée), d'après la liste des lieux de chaque pays
  if (user.country && itemCity) {
    if (itemCity.includes(user.country) || user.country.includes(itemCity)) return 150;
    const cityNorm = normalizeText(itemCity);
    const morceaux = cityNorm.split(/[^a-z0-9'-]+/).filter((m) => m.length >= 3);
    const lieux = placeNamesForCountry(user.country);
    if (morceaux.some((m) => lieux.has(m)) || lieux.has(cityNorm)) return 150;
  }

  return 999;
}

// ─── Tri d'un tableau par proximité ─────────────────────────────
export function sortByProximity<T extends FicheProche>(
  items: T[],
  user: UserGeoContext
): T[] {
  if (!user.city && !user.region && !user.country && !user.coords) {
    return items; // pas de contexte → ordre original
  }
  return [...items].sort(
    (a, b) => proximityScore(a, user) - proximityScore(b, user)
  );
}

// ─── Tri universel : accepte n'importe quel champ de localisation ─
// Normalise location / address / ville → city avant de trier
export function sortAnyByProximity<T extends object>(
  items: T[],
  user: UserGeoContext
): T[] {
  if (!user.city && !user.region && !user.country && !user.coords) {
    return items;
  }
  const normalize = (item: T) => {
    const f = item as FicheLieu;
    const coords = (f.coordinates || f.coords) as GeoCoords | undefined;
    return {
      city:    texte(f, 'city', 'location', 'ville', 'localisation'),
      country: texte(f, 'country', 'pays'),
      coordinates: coords || undefined,
      distanceKm: typeof f.distanceKm === 'number' ? f.distanceKm : undefined,
    };
  };
  return [...items].sort(
    (a, b) => proximityScore(normalize(a), user) - proximityScore(normalize(b), user)
  );
}

// ─── Badge universel (même logique, champ flexible) ─────────────
export function anyProximityLabel(
  item: FicheLieu,
  user: UserGeoContext
): { text: string; color: string } | null {
  return proximityLabel(
    {
      city:    texte(item, 'city', 'location', 'ville'),
      country: texte(item, 'country', 'pays'),
      coordinates: (item.coordinates || item.coords) as GeoCoords | undefined,
      distanceKm: typeof item.distanceKm === 'number' ? item.distanceKm : undefined,
    },
    user
  );
}

// ─── Hook : demande la position GPS au navigateur ────────────────
export function requestGPS(): Promise<GeoCoords | null> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) { resolve(null); return; }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => resolve(null),
      // Position récente acceptée (10 min) : réponse rapide, pas de GPS allumé à chaque page
      { timeout: 10000, maximumAge: 10 * 60 * 1000 }
    );
  });
}

// ─── Badge de proximité affiché sur chaque carte ────────────────
export function proximityLabel(
  item: FicheProche,
  user: UserGeoContext
): { text: string; color: string } | null {
  const km = distanceFiche(item, user);
  if (km != null && km <= 50) {
    // Distance du serveur = palier (« moins de 2 km ») ; sinon distance calculée
    // Distance du serveur déjà arrondie (« 600 m », « 1,5 km ») ; sinon arrondie ici
    const texteKm = km < 1
      ? `${Math.max(100, Math.round(km * 10) * 100)} m`
      : `${(Math.round(km * 10) / 10).toFixed(km < 10 ? 1 : 0).replace('.', ',').replace(',0', '')} km`;
    return { text: `📍 À ${texteKm}`, color: km <= 5 ? "#1a8f1a" : "#2563eb" };
  }
  const score = proximityScore(item, user);
  if (score <= 1)   return { text: "📍 Près de vous",      color: "#1a8f1a" };
  if (score <= 10)  return { text: "🗺️ Dans votre région", color: "#2563eb" };
  if (score <= 150) return { text: "🌍 Même pays",         color: "#d97706" };
  return null;
}

// ─── Distances des professionnels (« près de vous » par GPS) ────
// Le point exact d'un établissement reste privé : le serveur (« Autour de moi »)
// ne donne qu'une distance arrondie (« 600 m », « 1,5 km »). Les pros sans
// position gardent le tri par ville / région / pays.
const API_DISTANCES = import.meta.env.VITE_API_URL || "http://localhost:5002";
export async function chargerDistancesPros(coords: GeoCoords, type?: string): Promise<Record<string, number>> {
  try {
    const params = new URLSearchParams({ lat: String(coords.lat), lng: String(coords.lng), rayonKm: '100' });
    if (type) params.set('type', type);
    const r = await fetch(`${API_DISTANCES}/api/professionals/autour?${params}`);
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.success || !Array.isArray(d.accounts)) return {};
    const distances: Record<string, number> = {};
    for (const a of d.accounts as { id: string; distanceM: number }[]) distances[a.id] = a.distanceM / 1000;
    return distances;
  } catch {
    return {};
  }
}

/** Ajoute la distance (km, arrondie par le serveur) à chaque fiche pro qui en a une. */
export function avecDistances<T extends { id: string }>(liste: T[], distances: Record<string, number>): (T & { distanceKm?: number })[] {
  if (!Object.keys(distances).length) return liste;
  return liste.map((p) => (distances[p.id] != null ? { ...p, distanceKm: distances[p.id] } : p));
}
