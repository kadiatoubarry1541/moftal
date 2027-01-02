import { trHors, localeDate } from "../i18n/traduction";
import { useState, useEffect } from "react";
import { useTraduction } from "../i18n/traduction";
import { useNavigate, useSearchParams } from "react-router-dom";
import IdentiteModal from "../components/IdentiteModal";
import EditProfileModal from "../components/EditProfileModal";
import { AdminPanel } from "../components/AdminPanel";
import { VerifiedBadge } from "../components/VerifiedBadge";
import { config } from "../config/api";
import { getPhotoUrl, isMasterAdmin, getNumeroHForDisplay } from "../utils/auth";
import { useI18n } from "../i18n/useI18n";
import { FenetreAide } from "../components/AideMoftal";

const MEMBERSHIP_ROLE_LABELS: Record<string, string> = {
  eleve: "🎓 Élève",
  parent: "👨‍👩‍👧 Parent d'élève",
  apprenant: "🎓 Apprenant",
  patient: "🩺 Patient",
  fidele: "🕌 Fidèle",
  membre: "🤝 Membre",
  abonne: "📰 Abonné",
  collaborateur: "🔬 Collaborateur",
  administre: "🏛️ Administré",
  client: "🧑 Client",
};

interface UserLogo {
  id: string;
  logoId: string;
  numeroH: string;
  assignedAt: string;
  logo: {
    id: string;
    name: string;
    description: string;
    icon: string;
    color: string;
    category: string;
  };
}


interface EtablissementMembre {
  id?: number | string;
  /** Compte professionnel de l'établissement */
  professional_account_id?: string;
  name?: string | null;
  photo?: string | null;
  role?: string | null;
}
export default function MonProfil() {
  const { tr } = useTraduction()
  const { t } = useI18n();
  const [userData, setUserData] = useState<{
    prenom?: string;
    nomFamille?: string;
    numeroH?: string;
    role?: string;
    isAdmin?: boolean;
    photo?: string;
    email?: string;
    genre?: string;
    dateNaissance?: string;
    age?: number;
    generation?: string;
    [key: string]: unknown;
  } | null>(null);
  const [userLogos, setUserLogos] = useState<UserLogo[]>([]);
  const [memberships, setMemberships] = useState<EtablissementMembre[]>([]);
  const [open, setOpen] = useState(false);
  // ?modifier=1 : page unique « Mettre à jour mon profil » (bannière, espaces pro…)
  const [searchParams, setSearchParams] = useSearchParams();
  const [showEditProfile, setShowEditProfile] = useState(() => searchParams.get("modifier") === "1");
  const [showAdmin, setShowAdmin] = useState(false);
  const [showActions, setShowActions] = useState(false);
  const [showAide, setShowAide] = useState(false);
  const navigate = useNavigate();

  const loadUserData = () => {
    const raw = localStorage.getItem("session_user");
    if (!raw) {
      navigate("/login");
      return;
    }
    try {
      const parsed = JSON.parse(raw);
      const u = parsed.userData || parsed;
      setUserData(u);
      loadUserLogos(u.numeroH);
      loadMemberships();
      // Charger les données fraîches du serveur pour avoir la vidéo et toutes les infos à jour
      fetchFreshUserData();
    } catch {
      navigate("/login");
    }
  };

  const fetchFreshUserData = async () => {
    try {
      const token = localStorage.getItem("token");
      if (!token) return;
      const API_BASE = config.API_BASE_URL || 'http://localhost:5002/api';
      const res = await fetch(`${API_BASE}/auth/me`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        if (data.user) {
          setUserData(data.user);
        }
      }
    } catch {
      // Silencieux — on garde les données localStorage si le serveur est injoignable
    }
  };

  useEffect(() => {
    if (searchParams.get("modifier") === "1") setShowEditProfile(true);
  }, [searchParams]);

  useEffect(() => {
    loadUserData();

    // Écouter les mises à jour de session (ex: après modification du profil)
    const handleSessionUpdate = () => loadUserData();
    window.addEventListener("session-updated", handleSessionUpdate);
    return () => window.removeEventListener("session-updated", handleSessionUpdate);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [navigate]);

  const loadUserLogos = async (numeroH?: string) => {
    if (!numeroH) return;
    try {
      const token = localStorage.getItem("token");
      const API_BASE = config.API_BASE_URL || 'http://localhost:5002/api';
      const response = await fetch(`${API_BASE}/logos/my-logos`, {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        }
      });
      if (response.ok) {
        const data = await response.json();
        setUserLogos(data.logos || []);
      }
    } catch (error) {
      console.error('Erreur lors du chargement des logos:', error);
    }
  };

  const loadMemberships = async () => {
    try {
      const token = localStorage.getItem("token");
      const API_BASE = config.API_BASE_URL || 'http://localhost:5002/api';
      const response = await fetch(`${API_BASE}/pro-members/my-memberships`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (response.ok) {
        const data = await response.json();
        setMemberships(data.memberships || []);
      }
    } catch (error) {
      console.error('Erreur lors du chargement des établissements liés:', error);
    }
  };

  const quitterEtablissement = async (membership: EtablissementMembre) => {
    if (!window.confirm(`${t('toast.leave_confirm')} "${membership.name}" ?`)) return;
    try {
      const token = localStorage.getItem("token");
      const API_BASE = config.API_BASE_URL || 'http://localhost:5002/api';
      const res = await fetch(`${API_BASE}/pro-members/${membership.professional_account_id}/members/${membership.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json().catch(() => ({}));
      // On ne retire de la liste que si le serveur a bien enregistré la sortie
      if (!res.ok || data.success === false) {
        alert(trHors(data.message || 'Impossible de quitter l\'établissement pour le moment.'));
        return;
      }
      setMemberships(prev => prev.filter(m => m.id !== membership.id));
    } catch (error) {
      console.error('Erreur lors de la sortie de l\'établissement:', error);
      alert(tr("Impossible de quitter l'établissement : vérifiez votre connexion."));
    }
  };


  if (!userData) return null;

  const canSeeAdminPanel = isMasterAdmin(userData as Parameters<typeof isMasterAdmin>[0]);

  return (
    <div className="min-h-screen bg-gray-100">

      {/* Barre de navigation dédiée */}
      <header className="sticky top-0 z-50 bg-white border-b border-gray-200 shadow-sm">
        <div className="max-w-3xl lg:max-w-5xl mx-auto px-4 min-h-14 py-1.5 flex items-center gap-3">
          <button
            onClick={() => navigate(-1)}
            className="w-10 h-10 rounded-full bg-gray-100 hover:bg-gray-200 flex items-center justify-center transition-colors flex-shrink-0"
            aria-label={tr("Retour")}
          >
            <svg className="w-5 h-5 text-gray-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="flex-1 min-w-0">
            <h1 className="text-base sm:text-lg font-bold text-gray-900 leading-tight break-words">
              {userData.prenom} {userData.nomFamille}
            </h1>
            <p className="text-xs text-gray-500 leading-tight">{t('dashboard.my_profile') || 'Mon profil'}</p>
          </div>
        </div>
      </header>

    <div className="w-full max-w-3xl lg:max-w-5xl mx-auto px-4 sm:px-6 py-6">

      {/* Header Principal */}
      <div
        className="bg-white rounded-xl shadow-sm border border-slate-200 p-4 sm:p-6 hover:shadow-md transition-shadow duration-200 mb-8"
        style={{ borderLeftWidth: "4px", borderLeftColor: "#3b82f6" }}
      >
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4 sm:gap-6">
            {/* Avatar avec gradient professionnel */}
            <div className="relative">
            <div className="w-20 h-20 rounded-full bg-gradient-to-br from-blue-500 to-purple-600 text-white flex items-center justify-center text-3xl font-bold shadow-lg border-4 border-white relative overflow-hidden">
              {(() => {
                const photoUrl = getPhotoUrl(userData.photo);
                if (photoUrl) {
                  return (
                    <img
                      key={photoUrl}
                      src={photoUrl}
                      alt={tr("Photo de profil")}
                      className="w-full h-full object-cover absolute inset-0"
                      onError={(e) => {
                        const target = e.target as HTMLImageElement;
                        target.style.display = 'none';
                      }}
                    />
                  );
                }
                return userData.prenom?.charAt(0) || "👤";
              })()}
              </div>
              {/* Logos professionnels en bas de la photo (jusqu'à 3) */}
              {userLogos.slice(0, 3).map((userLogo, index) => {
                if (!userLogo?.logo) return null;
                // Positionnement en cercle autour du bas de l'avatar
                const angle = (index * 120) - 60; // Répartition sur 120 degrés
                const radius = 38;
                const x = Math.cos((angle * Math.PI) / 180) * radius;
                const y = Math.sin((angle * Math.PI) / 180) * radius;
                const size = index === 0 ? 'w-8 h-8 text-lg' : index === 1 ? 'w-7 h-7 text-base' : 'w-6 h-6 text-sm';
                return (
                  <div 
                    key={userLogo.id}
                    className={`absolute ${size} rounded-full bg-white border-2 border-white shadow-lg flex items-center justify-center`}
                    title={userLogo.logo.name}
                    style={{ 
                      borderColor: userLogo.logo.color || '#3B82F6',
                      bottom: `${20 + y}px`,
                      right: `${20 - x}px`,
                      zIndex: 10 + index
                    }}
                  >
                    <span style={{ color: userLogo.logo.color || '#3B82F6' }}>
                      {userLogo.logo.icon}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Informations utilisateur */}
            <div className="space-y-2">
              <h2 className="text-2xl font-bold text-slate-800 flex items-center gap-1.5">
                {userData.prenom} {userData.nomFamille}
                {userData.isVerified && <VerifiedBadge size={20} />}
              </h2>

              <div className="flex items-center gap-3">
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-800">
                  {userData.role === "admin" || userData.isAdmin
                    ? t('profile.role.admin')
                    : t('profile.role.user')}
                </span>
              </div>

              <div className="text-slate-600">
                <span className="font-medium">{t('profile.numeroh')}:</span>{" "}
                <span className="text-blue-600 font-semibold">
                  {getNumeroHForDisplay(userData.numeroH, true, false)}
                </span>
              </div>
              {userData.languesAutre && (
                <div className="text-slate-600">
                  <span className="font-medium">{tr("🌐 Langues :")}</span>{" "}
                  <span className="text-slate-700">
                    {(userData.languesAutre as string).split(";").map(l => l.trim()).filter(Boolean).join(" · ")}
                  </span>
                </div>
              )}
              {userData.handicap && (
                <div className="text-slate-600">
                  <span className="font-medium">{t('profile.handicap')}:</span>{" "}
                  <span className="text-emerald-700 font-semibold">
                    {userData.handicap === "OUI" ? t('profile.handicap.yes') : t('profile.handicap.no')}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Boutons d'action */}
          <div className="flex flex-row flex-wrap sm:flex-col gap-2 sm:gap-3 w-full sm:w-auto">
            <button
              onClick={() => setOpen(true)}
              className="flex-1 sm:flex-none min-w-[100px] sm:min-w-[140px] px-3 sm:px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-medium rounded-lg transition-colors duration-200 text-sm sm:text-base"
            >
              {t('profile.btn.identity')}
            </button>
            {canSeeAdminPanel && (
              <button
                onClick={() => setShowAdmin(!showAdmin)}
                className="flex-1 sm:flex-none min-w-[100px] sm:min-w-[140px] px-3 sm:px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-lg transition-colors duration-200 text-sm sm:text-base"
              >
                {t('profile.btn.admin')}
              </button>
            )}
            <button
              onClick={() => setShowActions(!showActions)}
              className="flex-1 sm:flex-none min-w-[100px] sm:min-w-[140px] px-3 sm:px-4 py-2 bg-orange-500 hover:bg-orange-600 text-white font-semibold rounded-lg transition-colors duration-200 flex items-center justify-center gap-1 text-sm sm:text-base"
            >
              {t('profile.btn.services')}
              <span className="text-xs bg-white/20 rounded px-1">
                {showActions ? '▲' : '▼'}
              </span>
            </button>
            <div className="w-full flex flex-wrap gap-2">
              <button
                onClick={() => navigate('/mes-rendez-vous')}
                className="flex-1 min-w-[140px] px-3 sm:px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-lg transition-colors duration-200 flex items-center justify-center gap-1 text-sm sm:text-base"
              >
                📅 {tr("Mes rendez-vous")}
              </button>
              <button
                onClick={() => navigate('/mes-achats')}
                className="flex-1 min-w-[140px] px-3 sm:px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white font-semibold rounded-lg transition-colors duration-200 flex items-center justify-center gap-1 text-sm sm:text-base"
              >
                🛍️ {tr("Mes achats")}
              </button>
            </div>
            <div className="w-full flex flex-wrap gap-2">
              <button
                onClick={() => navigate('/publicite')}
                className="flex-1 min-w-[100px] px-3 sm:px-4 py-2 text-white font-semibold rounded-lg transition-colors duration-200 flex items-center justify-center gap-1 text-sm sm:text-base"
                style={{ background: 'linear-gradient(135deg,#f59e0b,#ea580c)' }}
              >
                {tr("📣 Publicité")}
              </button>
              {/* Aide : les renseignements de Moftal (e-mail, téléphone, conditions) */}
              <button
                onClick={() => setShowAide(true)}
                className="flex-1 min-w-[100px] px-3 sm:px-4 py-2 bg-slate-700 hover:bg-slate-800 text-white font-semibold rounded-lg transition-colors duration-200 flex items-center justify-center gap-1 text-sm sm:text-base"
              >
                {tr("❓ Aide")}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ── Logos d'activité professionnelle ── */}
      {userLogos.length > 0 && (
        <div
          className="bg-white rounded-xl shadow-sm border border-slate-200 p-5 mt-6"
          style={{ borderLeftWidth: "4px", borderLeftColor: "#6366f1" }}
        >
          <h3 className="text-lg font-bold text-slate-800 mb-1 flex items-center gap-2">
            {t('profile.my_services')}
          </h3>
          <p className="text-xs text-slate-400 mb-4">
            {t('profile.logos_desc')}
          </p>
          <div className="flex flex-wrap gap-4">
            {userLogos.map((userLogo) => {
              if (!userLogo?.logo) return null;
              return (
                <div
                  key={userLogo.id}
                  className="flex flex-col items-center gap-2 p-4 rounded-2xl border-2 min-w-[100px]"
                  style={{ borderColor: userLogo.logo.color || "#6366f1", background: (userLogo.logo.color || "#6366f1") + "11" }}
                >
                  {/* Grand icône */}
                  <div
                    className="w-14 h-14 rounded-full flex items-center justify-center text-3xl shadow-md border-4 border-white"
                    style={{ background: (userLogo.logo.color || "#6366f1") + "22" }}
                  >
                    <span style={{ color: userLogo.logo.color || "#6366f1" }}>
                      {userLogo.logo.icon}
                    </span>
                  </div>
                  {/* Nom du logo */}
                  <span className="text-xs font-bold text-slate-700 text-center leading-tight max-w-[90px]">
                    {userLogo.logo.name}
                  </span>
                  {/* Catégorie / description */}
                  {userLogo.logo.category && (
                    <span
                      className="text-xs px-2 py-0.5 rounded-full font-semibold"
                      style={{ background: (userLogo.logo.color || "#6366f1") + "22", color: userLogo.logo.color || "#6366f1" }}
                    >
                      {userLogo.logo.category}
                    </span>
                  )}
                  {/* Date d'attribution */}
                  <span className="text-xs text-slate-400">
                    {new Date(userLogo.assignedAt).toLocaleDateString(localeDate(), { month: "short", year: "numeric" })}
                  </span>
                </div>
              );
            })}
          </div>
          <p className="text-xs text-slate-400 mt-4 italic">
            {t('profile.logos_note')}
          </p>
        </div>
      )}

      {/* ── Mes établissements liés ── */}
      {memberships.length > 0 && (
        <div
          className="bg-white rounded-xl shadow-sm border border-slate-200 p-5 mt-6"
          style={{ borderLeftWidth: "4px", borderLeftColor: "#1a8f1a" }}
        >
          <h3 className="text-lg font-bold text-slate-800 mb-1 flex items-center gap-2">
            {t('profile.my_institutions')}
          </h3>
          <p className="text-xs text-slate-400 mb-4">
            {t('profile.institutions_desc')}
          </p>
          <div className="space-y-2">
            {memberships.map((m) => (
              <div key={m.id} className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-100 bg-slate-50">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-full bg-teal-100 flex items-center justify-center text-lg font-bold text-teal-700 flex-shrink-0 overflow-hidden">
                    {m.photo ? (
                      <img src={getPhotoUrl(m.photo)} alt={m.name} className="w-full h-full object-cover" />
                    ) : (
                      m.name?.[0]?.toUpperCase() || "?"
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-800 text-sm truncate">{m.name}</p>
                    <p className="text-xs text-slate-400">{MEMBERSHIP_ROLE_LABELS[m.role] || m.role}</p>
                  </div>
                </div>
                <button
                  onClick={() => quitterEtablissement(m)}
                  className="flex-shrink-0 text-xs text-red-500 hover:text-red-700 font-semibold px-3 py-1.5 rounded-lg hover:bg-red-50 transition-colors"
                >
                  {t('profile.leave')}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <IdentiteModal
        open={open}
        onClose={() => setOpen(false)}
        onEditProfile={() => {
          setOpen(false);
          setShowEditProfile(true);
        }}
        freshUserData={userData as React.ComponentProps<typeof IdentiteModal>["freshUserData"]}
      />

      <EditProfileModal
        open={showEditProfile}
        onClose={() => {
          setShowEditProfile(false);
          if (searchParams.has("modifier")) setSearchParams({}, { replace: true });
        }}
        userData={userData as React.ComponentProps<typeof EditProfileModal>["userData"]}
        onUpdate={(updatedData) => {
          // Mettre à jour l'état local immédiatement
          setUserData(updatedData);
          // Aussi recharger depuis localStorage pour être sûr d'avoir les dernières données
          setTimeout(() => loadUserData(), 100);
        }}
      />

      {canSeeAdminPanel && showAdmin && (
        <div
          className="bg-white rounded-xl shadow-sm border border-slate-200 p-6 mt-8"
          style={{ borderLeftWidth: "4px", borderLeftColor: "#3b82f6" }}
        >
          <h3 className="text-xl font-semibold text-slate-700 mb-6 flex items-center gap-2">
            {t('profile.admin_panel')}
          </h3>
          <AdminPanel userData={userData} />
        </div>
      )}

      {/* ── Panneau Actions : inscription professionnelle ── */}
      {showActions && (
        <div
          className="bg-white rounded-xl shadow-sm border border-orange-200 p-6 mt-6"
          style={{ borderLeftWidth: "4px", borderLeftColor: "#f97316" }}
        >
          <div className="flex items-center justify-between mb-2">
            <div>
              <h3 className="text-xl font-bold text-slate-800 flex items-center gap-2">
                {t('profile.offer_service')}
              </h3>
              <p className="text-sm text-slate-500 mt-1">
                {t('profile.offer_service_desc')}
              </p>
            </div>
            <button
              onClick={() => setShowActions(false)}
              className="text-slate-400 hover:text-slate-600 text-2xl leading-none"
              title={t('btn.close')}
            >
              ×
            </button>
          </div>

          {/* Offre 3 mois gratuits */}
          <div className="mt-4 flex items-center gap-3 rounded-xl bg-gradient-to-r from-orange-50 to-amber-50 border border-orange-200 px-4 py-3">
            <span className="text-2xl flex-shrink-0">🎁</span>
            <div>
              <div className="font-bold text-orange-700 text-sm">{t('profile.free_trial')}</div>
              <div className="text-xs text-orange-600 mt-0.5">{t('profile.free_trial_desc')}</div>
            </div>
          </div>

          {/* Types disponibles — aperçu visuel */}
          <div className="mt-5">
            <p className="text-xs text-slate-500 mb-3 font-medium uppercase tracking-wide">{t('profile.available_types')}</p>
            <div className="flex flex-wrap gap-2">
              {[
                { icon: '🏥', label: 'Clinique' },
                { icon: '🛡️', label: 'Sécurité' },
                { icon: '📰', label: 'Journaliste' },
                { icon: '🏢', label: 'Entreprise' },
                { icon: '🎓', label: 'École' },
                { icon: '📦', label: 'Fournisseur' },
                { icon: '🔬', label: 'Chercheur' },
                { icon: '🤝', label: 'ONG' },
                { icon: '🕌', label: 'Mosquée' },
                { icon: '📖', label: 'Madrasa' },
                { icon: '🚗', label: 'Transport' },
                { icon: '💈', label: 'Beauté' },
                { icon: '🔧', label: 'Artisan' },
                { icon: '🍽️', label: 'Restaurant' },
                { icon: '🏪', label: 'Commerce' },
                { icon: '🌾', label: 'Producteur' },
                { icon: '🏛️', label: 'Mairie' },
                { icon: '💇', label: 'Vendeur' },
              ].map(item => (
                <span key={item.label} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-slate-200 text-xs text-slate-600 shadow-sm">
                  {item.icon} {tr(item.label)}
                </span>
              ))}
            </div>
          </div>

          {/* Bouton principal */}
          <div className="mt-6">
            <button
              onClick={() => navigate('/inscription-pro')}
              className="w-full flex items-center justify-center gap-2 px-6 py-3.5 bg-orange-600 hover:bg-orange-700 active:bg-orange-800 text-white font-bold text-base rounded-xl shadow-md transition-colors duration-200"
            >
              {t('profile.create_pro')}
            </button>
            <p className="text-center text-xs text-slate-400 mt-2">{t('profile.create_pro_hint')}</p>
          </div>

        </div>
      )}


      {/* Fenêtre « Aide » : monte du bas, avec le pied de page de Moftal tel qu'il est */}
      {showAide && <FenetreAide onClose={() => setShowAide(false)} />}
    </div>
    </div>
  );
}
