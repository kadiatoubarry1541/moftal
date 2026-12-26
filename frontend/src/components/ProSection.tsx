import { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { sortByProximity, getUserGeoContext, proximityLabel, requestGPS, chargerDistancesPros, avecDistances, type UserGeoContext } from "../utils/proximity";
import { GESTION_VITRINE_PATHS } from "../utils/gestionVitrines";
import LogoEtablissement from "./LogoEtablissement";
import { useTraduction } from "../i18n/traduction";
import { avecLibellesServices } from "../utils/libellesServices";
import { useServicesIntegre } from "./ServicesIntegre";

const API_BASE = import.meta.env.VITE_API_URL || "http://localhost:5002";

interface ProAccount {
  id: string;
  type: string;
  name: string;
  description: string;
  address: string;
  city: string;
  country: string;
  phone: string;
  email: string;
  services: string[];
  specialties: string[];
  photo?: string;
  status: string;
  tenant_code?: string | null;
}

interface GestionTenant {
  tenant_code: string;
  type: string;
  name: string;
  logo_url?: string;
  address?: string;
  phone?: string;
  email?: string;
  description?: string;
  city?: string;
}

interface ProSectionProps {
  type: "clinic" | "health_worker" | "security_agency" | "journalist" | "enterprise" | "school" | "supplier" | "scientist" | "ngo" | "broker" | "restaurant" | "transport" | "commerce" | "vendor" | "producer" | "artisan" | "beauty" | "mosque" | "madrasa" | "mairie" | "reseau" | "lawyer" | "legal_advisor";
  title: string;
  icon: string;
  description: string;
  /** Ne pas afficher le message "Aucun X disponible" quand la liste est vide */
  hideEmptyMessage?: boolean;
}

// Les madrasas sont réunies avec les écoles
const typesDe = (type: string) => (type === "school" ? ["school", "madrasa"] : [type]);

export default function ProSection({ type, title, icon, description, hideEmptyMessage }: ProSectionProps) {
  const navigate = useNavigate();
  const { tr } = useTraduction();
  // Dans la page Services, la recherche du haut remplace celle-ci
  const integre = useServicesIntegre();
  const [rawAccounts, setRawAccounts] = useState<ProAccount[]>([]);
  const [tenants, setTenants] = useState<GestionTenant[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [userGeo, setUserGeo] = useState<UserGeoContext>(getUserGeoContext());
  const [gpsActive, setGpsActive] = useState(false);
  const [distances, setDistances] = useState<Record<string, number>>({});

  const accounts = useMemo(() => sortByProximity(avecDistances(rawAccounts, distances), userGeo), [rawAccounts, distances, userGeo]);
  const vitrineDe = (t: GestionTenant) => GESTION_VITRINE_PATHS[t.type] || GESTION_VITRINE_PATHS[type];

  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  useEffect(() => { loadAccounts(); loadTenants(); }, [type]);

  useEffect(() => {
    requestGPS().then(coords => {
      if (coords) {
        setUserGeo(prev => ({ ...prev, coords }));
        setGpsActive(true);
        // Distances approchées des établissements (le point exact reste privé)
        void Promise.all(typesDe(type).map(t => chargerDistancesPros(coords, t))).then(d => setDistances(Object.assign({}, ...d)));
      }
    });
  }, [type]);

  const loadAccounts = async () => {
    setLoading(true);
    try {
      const listes = await Promise.all(typesDe(type).map(t =>
        fetch(`${API_BASE}/api/professionals/approved?type=${t}`).then(r => r.json())));
      if (listes.some(d => d.success)) setRawAccounts(listes.flatMap(d => d.accounts || []).map(avecLibellesServices));
    } catch (error) {
      console.error("Erreur:", error);
    } finally {
      setLoading(false);
    }
  };

  // Espaces Gestion Interne (clinique, école, commerce...) du même type —
  // leur site vitrine, jusqu'ici invisible du public, apparaît ici aussi.
  const loadTenants = async () => {
    try {
      const listes = await Promise.all(typesDe(type).map(t =>
        fetch(`${API_BASE}/api/pro-public/list/${t}`).then(r => r.json())));
      setTenants(listes.flatMap(d => d.tenants || []));
    } catch (error) {
      console.error("Erreur:", error);
    }
  };

  // Un établissement = une seule carte. La gestion complète contient tout : son
  // compte pro (rendez-vous) et sa gestion (site) sont réunis sur la même carte.
  const tenantParCode = useMemo(() => new Map(tenants.map(t => [t.tenant_code, t])), [tenants]);
  const tenantParNom = useMemo(() => new Map(tenants.map(t => [t.name.trim().toLowerCase(), t])), [tenants]);
  const siteDe = (pro: ProAccount): GestionTenant | undefined =>
    (pro.tenant_code ? tenantParCode.get(pro.tenant_code) : undefined) || tenantParNom.get((pro.name || "").trim().toLowerCase());
  const codesLies = useMemo(() => new Set(accounts.map(a => siteDe(a)?.tenant_code).filter(Boolean) as string[]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [accounts, tenantParCode, tenantParNom]);

  const filtered = accounts.filter(a =>
    !search || a.name.toLowerCase().includes(search.toLowerCase()) ||
    a.city.toLowerCase().includes(search.toLowerCase()) ||
    (a.address || '').toLowerCase().includes(search.toLowerCase())
  );

  // Seulement les gestions qui n'ont pas de carte de compte pro (sinon : doublon)
  const filteredTenants = tenants.filter(t => !codesLies.has(t.tenant_code)).filter(t =>
    !search || t.name.toLowerCase().includes(search.toLowerCase()) ||
    (t.city || '').toLowerCase().includes(search.toLowerCase()) ||
    (t.address || '').toLowerCase().includes(search.toLowerCase())
  );

  const buildLocation = (pro: ProAccount) => {
    const parts = [pro.address, pro.city, pro.country].filter(Boolean);
    return parts.join(", ");
  };

  return (
    <div className="mt-8" id={`section-${type}`}>
      {/* Titre section */}
      <div className="mb-4">
        <h2 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-gray-100">
          {icon} {tr(title)}
        </h2>
      </div>
      {description && <p className="text-gray-600 dark:text-gray-400 text-sm mb-4">{tr(description)}</p>}

      {/* Bannière proximité géographique */}
      {(userGeo.city || userGeo.country || gpsActive) && accounts.length > 0 && (
        <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800 rounded-xl px-3 py-2 mb-4">
          <span className="text-base">{gpsActive ? "📡" : "📍"}</span>
          <span>
            {gpsActive
              ? tr("Les résultats les plus proches de vous apparaissent en premier")
              : tr("Résultats personnalisés — ceux de {lieu} apparaissent en premier", { lieu: userGeo.city || userGeo.country })}
          </span>
        </div>
      )}

      {/* Recherche */}
      {accounts.length > 0 && !integre && (
        <input type="text" value={search} onChange={e => setSearch(e.target.value)}
          placeholder={tr("Rechercher par nom, adresse ou ville...")}
          className="w-full min-h-[40px] px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 mb-4 text-sm" />
      )}

      {/* Liste */}
      {loading ? (
        <div className="text-center py-6 text-gray-500 text-sm">{tr("Chargement...")}</div>
      ) : filtered.length === 0 && filteredTenants.length === 0 ? (
        hideEmptyMessage ? null : (
          <div className="flex flex-col items-center justify-center py-12 px-6 text-center bg-gray-50 rounded-2xl border border-dashed border-gray-200 mt-2">
            <div className="text-6xl mb-4">{icon}</div>
            <h3 className="text-base font-bold text-gray-700 mb-2">
              {tr("Aucun {titre} inscrit pour l'instant", { titre: tr(title).toLowerCase() })}
            </h3>
            <p className="text-sm text-gray-500 mb-6 max-w-xs leading-relaxed">
              {tr("Les professionnels rejoignent bientôt la plateforme dans votre région. Vous proposez ce service ? Soyez parmi les premiers à vous inscrire !")}
            </p>
            <button
              onClick={() => navigate('/inscription-pro')}
              className="px-5 py-2.5 bg-orange-600 hover:bg-orange-700 active:bg-orange-800 text-white font-bold text-sm rounded-xl shadow-sm transition-colors"
            >
              {tr("➕ Proposer votre service")}
            </button>
          </div>
        )
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,21rem),1fr))] gap-4">
          {/* Espaces Gestion Interne — entreprises abonnées, leur site vitrine complet */}
          {filteredTenants.filter(vitrineDe).map((t) => (
            <div key={t.tenant_code} className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm ring-1 ring-indigo-200 dark:ring-indigo-800 overflow-hidden hover:shadow-lg transition-shadow flex flex-wrap sm:flex-nowrap content-start">
              <div className="contents sm:flex sm:flex-col sm:items-stretch sm:w-40 bg-gray-50 dark:bg-gray-800 flex-shrink-0">
                <div className="relative w-20 h-20 mt-3 ms-3 rounded-xl overflow-hidden sm:w-full sm:h-32 sm:m-0 sm:rounded-none bg-gray-100 dark:bg-gray-700 flex-shrink-0">
                  <LogoEtablissement src={t.logo_url} name={t.name} type={t.type} fontSize={40} />
                </div>
                <button
                  onClick={() => navigate(`/${vitrineDe(t)}/${t.tenant_code}`)}
                  className="order-last grow mx-2 mb-3 sm:order-none sm:grow-0 sm:mt-2 sm:mx-1 sm:mb-2 flex items-center justify-center gap-1 min-h-[32px] px-2 py-1 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-xl transition-colors"
                >
                  {tr("🌐 Voir le site")}
                </button>
              </div>
              <div className="p-3 sm:p-4 flex flex-col flex-1 basis-[calc(100%-5.75rem)] max-w-[calc(100%-5.75rem)] sm:basis-0 sm:max-w-none min-w-0">
                <div className="flex items-center gap-1.5 mb-1 flex-wrap">
                  <h3 className="font-bold text-sm sm:text-base text-gray-900 dark:text-gray-100 leading-snug break-words">
                    {t.name}
                  </h3>
                </div>
                {t.description && (
                  <p className="text-[11px] text-gray-600 dark:text-gray-300 mb-2 line-clamp-2">{t.description}</p>
                )}
                {(t.address || t.city) && (
                  <div className="flex items-start gap-1.5 text-sm text-gray-600 dark:text-gray-400 mb-2">
                    <span className="mt-0.5 flex-shrink-0">📍</span>
                    <span>{[t.address, t.city].filter(Boolean).join(', ')}</span>
                  </div>
                )}
                {t.phone && (
                  <div className="flex items-center gap-1.5 mb-2">
                    <span className="text-sm flex-shrink-0">📞</span>
                    <span className="text-sm font-semibold text-green-700 dark:text-green-300">{t.phone}</span>
                  </div>
                )}
              </div>
            </div>
          ))}
          {filtered.map((pro) => {
            const isExpanded = expandedId === pro.id;
            const location = buildLocation(pro);
            const prox = proximityLabel(pro, userGeo);
            const site = siteDe(pro);

            return (
              <div key={pro.id} className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm ring-1 ring-gray-200 dark:ring-gray-700 overflow-hidden hover:shadow-lg transition-shadow flex flex-wrap sm:flex-nowrap content-start">

                {/* ── COLONNE GAUCHE : PHOTO + BOUTON RDV ── */}
                <div className="contents sm:flex sm:flex-col sm:items-stretch sm:w-40 bg-gray-50 dark:bg-gray-800 flex-shrink-0">
                  <div className="relative w-20 h-20 mt-3 ms-3 rounded-xl overflow-hidden sm:w-full sm:h-32 sm:m-0 sm:rounded-none bg-gray-100 dark:bg-gray-700 flex-shrink-0">
                    <LogoEtablissement src={pro.photo || site?.logo_url} name={pro.name} type={pro.type || type} fontSize={40} />
                  </div>
                  {site && vitrineDe(site) && (
                    <button
                      onClick={() => navigate(`/${vitrineDe(site)}/${site.tenant_code}`)}
                      className="order-last grow mx-2 mb-3 sm:order-none sm:grow-0 sm:mt-2 sm:mx-1 sm:mb-0 flex items-center justify-center gap-1 min-h-[32px] px-2 py-1 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-xl transition-colors"
                    >
                      {tr("🌐 Voir le site")}
                    </button>
                  )}
                  <button
                    onClick={() => navigate(`/rendez-vous/${pro.id}`)}
                    className="order-last grow mx-2 mb-3 sm:order-none sm:grow-0 sm:mt-2 sm:mx-1 sm:mb-2 flex items-center justify-center gap-1 min-h-[32px] px-2 py-1 bg-green-600 hover:bg-green-700 text-white text-xs font-semibold rounded-xl transition-colors"
                  >
                    {tr("📅 Prendre rendez-vous")}
                  </button>
                </div>

                {/* ── INFOS PRINCIPALES ── */}
                <div className="p-3 sm:p-4 flex flex-col flex-1 basis-[calc(100%-5.75rem)] max-w-[calc(100%-5.75rem)] sm:basis-0 sm:max-w-none min-w-0">

                  {/* Nom */}
                  <div className="flex items-center gap-1.5 mb-1 flex-wrap">
                    <h3 className="font-bold text-sm sm:text-base text-gray-900 dark:text-gray-100 leading-snug break-words">
                      {pro.name}
                    </h3>
                    {prox && (
                      <span
                        className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full flex-shrink-0"
                        style={{ color: prox.color, backgroundColor: `${prox.color}1A`, border: `1px solid ${prox.color}33` }}
                      >
                        {tr(prox.text)}
                      </span>
                    )}
                  </div>

                  {/* Services */}
                  {pro.services?.length > 0 ? (
                    <div className="mb-2">
                      <div className="text-[11px] text-gray-600 dark:text-gray-300 mb-0.5">
                        <span className="font-semibold">{tr("Services principaux :")}</span>{" "}
                        <span>
                          {pro.services.slice(0, 2).join(", ")}
                          {pro.services.length > 2 && " ..."}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5 mt-1">
                        {pro.services.slice(0, 4).map((s, i) => (
                          <span
                            key={i}
                            className="px-2 py-0.5 bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 text-xs font-medium rounded-full border border-blue-100 dark:border-blue-800"
                          >
                            {s}
                          </span>
                        ))}
                        {pro.services.length > 4 && (
                          <span className="px-2 py-0.5 bg-gray-100 dark:bg-gray-700 text-gray-500 text-xs rounded-full">
                            +{pro.services.length - 4}
                          </span>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="mb-2 text-[11px] text-gray-500 dark:text-gray-400">
                      <span className="font-semibold">{tr("Services principaux :")}</span>{" "}
                      <span>{tr("non renseignés pour le moment")}</span>
                    </div>
                  )}

                  {/* Adresse */}
                  {location && (
                    <div className="flex items-start gap-1.5 text-sm text-gray-600 dark:text-gray-400 mb-2">
                      <span className="mt-0.5 flex-shrink-0">📍</span>
                      <span>{location}</span>
                    </div>
                  )}

                  {/* Téléphone (affiché pour information, appel manuel possible) */}
                  {pro.phone && (
                    <div className="flex items-center gap-1.5 mb-2">
                      <span className="text-sm flex-shrink-0">📞</span>
                      <span className="text-sm font-semibold text-green-700 dark:text-green-300">
                        {pro.phone}
                      </span>
                    </div>
                  )}

                  {/* ── BOUTON DÉTAILS (juste sous le téléphone) ── */}
                  <div className="flex gap-2 mt-1 justify-start">
                    <button
                      onClick={() => setExpandedId(isExpanded ? null : pro.id)}
                      className={`flex items-center justify-center gap-1 min-h-[32px] px-3 py-1.5 text-xs font-semibold rounded-xl transition-colors border ${
                        isExpanded
                          ? "bg-gray-200 dark:bg-gray-600 text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-500"
                          : "bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-600"
                      }`}
                    >
                      {isExpanded ? tr("✕ Fermer") : tr("＋ Plus d'infos")}
                    </button>
                  </div>

                  {/* ── SECTION DÉTAILS EXPANDABLE ── */}
                  {isExpanded && (
                    <div className="mt-4 pt-4 border-t border-gray-100 dark:border-gray-700 space-y-3">

                      {/* Description */}
                      {pro.description && (
                        <div>
                          <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-1">{tr("Description")}</p>
                          <p className="text-sm text-gray-700 dark:text-gray-300 leading-relaxed">{pro.description}</p>
                        </div>
                      )}

                      {/* Spécialités */}
                      {pro.specialties?.length > 0 && (
                        <div>
                          <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-1">{tr("Spécialités")}</p>
                          <div className="flex flex-wrap gap-1">
                            {pro.specialties.map((s, i) => (
                              <span key={i} className="px-2 py-0.5 bg-purple-50 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 text-xs rounded-full border border-purple-100 dark:border-purple-800">
                                {s}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Email */}
                      {pro.email && (
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm">✉️</span>
                          <a href={`mailto:${pro.email}`} className="text-sm text-blue-600 dark:text-blue-400 hover:underline break-all">
                            {pro.email}
                          </a>
                        </div>
                      )}

                      {/* Bouton Rendez-vous */}
                      <button
                        onClick={() => navigate(`/rendez-vous/${pro.id}`)}
                        className="w-full min-h-[40px] px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-xl transition-colors mt-2"
                      >
                        {tr("📅 Prendre rendez-vous")}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
