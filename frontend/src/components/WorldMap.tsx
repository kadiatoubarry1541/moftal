import { trHors } from "../i18n/traduction";
import { useTraduction } from "../i18n/traduction";
import { lazy, Suspense, useCallback, useMemo, useRef, useState } from 'react';

const CarteLibre = lazy(() => import('./CarteLibre'));
const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5002';

export interface MapPosition {
  lat: number;
  lng: number;
}

interface WorldMapProps {
  /** Appelé quand un lieu est choisi (carte touchée, recherche ou « Ma position ») */
  onLocationSelect?: (lat: number, lng: number) => void;
  /** Afficher le bouton "Ma position" */
  showMyPositionButton?: boolean;
  /** Position initiale optionnelle */
  initialPosition?: MapPosition | null;
}

const entetes = () => ({ Authorization: `Bearer ${localStorage.getItem('token')}` });

/** Adresse d'un point, trouvée par le serveur Moftal (vide si introuvable). */
async function adresseDuPoint(lat: number, lng: number): Promise<string> {
  try {
    const r = await fetch(`${API_BASE}/api/geo/adresse?lat=${lat}&lng=${lng}`, { headers: entetes() });
    const d = await r.json().catch(() => ({}));
    return (r.ok && d.adresse) || `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  } catch {
    return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  }
}

/**
 * Choisir un lieu sur la carte de Moftal (la même carte partout dans l'application) :
 * en touchant la carte, en cherchant un nom de lieu ou avec « Ma position ».
 * Le point peut être glissé pour l'ajuster.
 */
export default function WorldMap({
  onLocationSelect,
  showMyPositionButton = true,
  initialPosition = null,
}: WorldMapProps) {
  const { tr } = useTraduction()
  const [mapOpen, setMapOpen] = useState(false);
  const [lieu, setLieu] = useState<MapPosition | null>(initialPosition);
  const [adresse, setAdresse] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [geoLoading, setGeoLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchLoading, setSearchLoading] = useState(false);
  // Seule l'adresse du dernier lieu choisi s'affiche (touchers rapides)
  const dernierChoix = useRef(0);

  const choisir = useCallback(async (lat: number, lng: number, adresseConnue?: string) => {
    setLieu({ lat, lng });
    setErreur(null);
    onLocationSelect?.(lat, lng);
    const numero = ++dernierChoix.current;
    setAdresse(trHors(adresseConnue || 'Recherche de l\'adresse…'));
    if (adresseConnue) return;
    const trouvee = await adresseDuPoint(lat, lng);
    if (numero === dernierChoix.current) setAdresse(trouvee);
  }, [onLocationSelect]);

  const askForMyPosition = useCallback(() => {
    if (!navigator.geolocation) {
      setErreur(tr("Ce téléphone ne permet pas de se localiser. Touchez la carte à l'endroit voulu."));
      return;
    }
    setErreur(null);
    setGeoLoading(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setGeoLoading(false);
        void choisir(p.coords.latitude, p.coords.longitude);
      },
      (e) => {
        setGeoLoading(false);
        setErreur(e.code === 1
          ? trHors('📍 Localisation refusée. Autorisez la position pour Moftal dans les réglages du téléphone, ou touchez la carte.')
          : trHors('Position introuvable pour le moment. Réessayez, ou touchez la carte.'));
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  }, [choisir, tr]);

  const handleSearch = useCallback(async () => {
    const q = searchQuery.trim();
    if (!q) {
      setErreur(tr("Entrez un lieu à rechercher."));
      return;
    }
    setErreur(null);
    setSearchLoading(true);
    try {
      const r = await fetch(`${API_BASE}/api/geo/recherche?q=${encodeURIComponent(q)}`, { headers: entetes() });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.success) throw new Error(trHors(d.message || 'Lieu introuvable. Essayez une autre recherche (ville, quartier).'));
      const nom = d.lieu.quartier ? `${d.lieu.quartier} — ${d.lieu.nom}` : d.lieu.nom;
      await choisir(d.lieu.latitude, d.lieu.longitude, nom);
    } catch (e) {
      setErreur(e instanceof TypeError ? trHors('Recherche impossible. Vérifiez votre connexion.') : (e as Error).message);
    } finally {
      setSearchLoading(false);
    }
  }, [searchQuery, choisir, tr]);

  const points = useMemo(
    () => (lieu ? [{ id: 'lieu', latitude: lieu.lat, longitude: lieu.lng, couleur: '#dc2626', deplacable: true }] : []),
    [lieu],
  );

  return (
    <div className="securite-worldmap-block">
      <button
        type="button"
        onClick={() => setMapOpen((v) => !v)}
        className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-700 hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors"
      >
        🗺️ {mapOpen ? tr("Fermer la carte") : tr("Vérifier sur la carte")}
        <span className="text-xs">{mapOpen ? '▲' : '▼'}</span>
      </button>

      {mapOpen && (
        <div className="mt-3">
          <div className="flex flex-wrap items-center gap-2 sm:gap-3 mb-3">
            <div className="flex-1 min-w-[200px] flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void handleSearch()}
                placeholder={tr("Ville, quartier, rue, adresse...")}
                className="flex-1 min-w-[140px] px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 placeholder-gray-500 focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                aria-label={tr("Rechercher un lieu")}
              />
              <button
                type="button"
                onClick={() => void handleSearch()}
                disabled={searchLoading}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg font-medium bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-60 transition-colors"
              >
                {searchLoading ? <>{tr("⏳ Recherche…")}</> : <>{tr("🔍 Rechercher")}</>}
              </button>
            </div>
            {showMyPositionButton && (
              <button
                type="button"
                onClick={askForMyPosition}
                disabled={geoLoading}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg font-medium bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
              >
                {geoLoading ? <>{tr("⏳ Localisation…")}</> : <>{tr("📍 Ma position")}</>}
              </button>
            )}
          </div>

          {lieu && adresse && (
            <div className="text-sm text-gray-600 dark:text-gray-400 mb-1">
              <span className="font-medium">{tr("Lieu choisi :")}</span> {adresse}
            </div>
          )}
          {erreur && <p className="text-sm text-red-600 dark:text-red-400 mb-2" role="alert">{trHors(erreur)}</p>}
          <p className="text-xs text-gray-400 dark:text-gray-500 mb-2">
            {tr("Touchez la carte pour choisir un lieu, ou faites glisser le point rouge.")}
          </p>

          <Suspense fallback={<div className="h-[400px] rounded-xl bg-gray-100 dark:bg-gray-800 animate-pulse" />}>
            <CarteLibre
              points={points}
              zoom={lieu ? 15 : 12}
              hauteur={400}
              idPointAuToucher="lieu"
              onDeplacer={(_, lat, lng) => void choisir(lat, lng)}
            />
          </Suspense>
        </div>
      )}
    </div>
  );
}
