import { trHors, localeDate } from "../i18n/traduction";
import { useTraduction } from "../i18n/traduction";
import BoutonRetour from "../components/BoutonRetour";
import { useState, useEffect } from "react";
import AdminPositionsAVerifier from "../components/AdminPositionsAVerifier";
import { useNavigate } from "react-router-dom";
import { AdminPanel } from "../components/AdminPanel";
import { AdminCompteFamille } from "../components/AdminCompteFamille";
import { AdminWalletPro } from "../components/AdminWalletPro";
import { getSessionUser, isAdmin, isMasterAdmin } from "../utils/auth";
import { getStats, getAllUsers, getMySectors, getPageAdmins, addPageAdmin, removePageAdmin, type SectorInfo } from "../utils/adminApi";
import { config } from "../config/api";
import LogoEtablissement from "../components/LogoEtablissement";
import AdminModifierIdentitePro from "../components/AdminModifierIdentitePro";
import AdminDroitsEchange from "../components/AdminDroitsEchange";
import { SECTEURS_ECHANGE, type DroitEchange } from "../utils/secteursEchange";
import BoutonLienAppGestion from "../components/BoutonLienAppGestion";
import AdminCreerComptePro from "../components/AdminCreerComptePro";
import AdminEchecsSynchro from "../components/AdminEchecsSynchro";
import { isSuperAdmin7, isSubAdmin0 } from "../utils/auth";
import { CommandesRecues, MessagesTousLesSites } from "../components/CommanderProduit";
import { QrMoftal } from "../components/LiensEtablissement";
import type { UserData } from "../utils/auth";
import type { ResponsablePage } from "../utils/adminApi";
import AdminResponsables from "../components/AdminResponsables";
import AdminActivitesBloquees from "../components/AdminActivitesBloquees";
import AdminDecesSignales from "../components/AdminDecesSignales";
import LogoArbreFamille from "../components/LogoArbreFamille";

interface ProfessionalAccount {
  id: string;
  type: string;
  name: string;
  photo?: string | null; // logo de l'établissement
  description: string;
  address: string;
  city: string;
  country: string;
  phone: string;
  email: string;
  services: string[];
  specialties: string[];
  ownerNumeroH: string;
  status: string;
  created_at: string;
  /** Secteur précis pour les demandes vendeur Échange (primaire/secondaire/tertiaire/quaternaire/nourriture) */
  subSector?: string | null;
  /** Justificatif d'activité : visible par l'admin uniquement pour accepter/refuser */
  justificatifDocument?: string | null;
  /** Statut d'abonnement côté paiement */
  subscriptionStatus?: "never_paid" | "active" | "overdue" | "blocked";
  subscriptionValidUntil?: string | null;
  /** true = encore en période d'essai gratuit 3 mois ; false = compte payant */
  isTrial?: boolean;
  /** "visibility" = formule 1 (Rendez-vous) ; "full" ou vide (anciens comptes) = Gestion Interne */
  planType?: "visibility" | "full" | null;
  /** Code de la gestion interne (absent tant qu'elle n'a pas été créée) */
  tenant_code?: string | null;
  /** Compte confié à un administrateur de secteur */
  grantedToSubAdmin?: boolean;
}



/** Publication d'une vitrine pro, avec son professionnel (/api/pro-vitrine/admin/all) */
interface PublicationAdmin {
  id: string;
  type: string;
  titre: string;
  contenu?: string | null;
  prix?: string | null;
  is_active?: boolean;
  pro_name?: string | null;
  pro_type?: string | null;
  pro_city?: string | null;
}

/** Produit de la place de marché Échanges (/api/exchange/admin/products) */
interface ProduitEchangeAdmin {
  id: string;
  title: string;
  description?: string;
  category?: string;
  subcategory?: string;
  images?: string[];
  price?: number | string;
  currency?: string;
  location?: string;
  numeroH?: string;
  createdBy?: string;
}

const SECTEURS_ECHANGE_ADMIN = [
  { id: "primaire", label: "Primaire", icone: "🌾" },
  { id: "secondaire", label: "Secondaire", icone: "👗" },
  { id: "tertiaire", label: "Tertiaire", icone: "🛋️" },
  { id: "quaternaire", label: "Quaternaire", icone: "📱" },
] as const;

/** Narrateur des récits (Reci) */
interface Narrateur {
  numeroH: string;
  nom?: string;
  contact?: string;
  pays?: string;
  nbRecits?: number;
}

/** Arbre familial en attente ou activé (/api/admin/arbres-activation) */
interface ArbreActivation {
  id: string;
  familyName: string;
  memberCount: number;
  arbreActive: boolean;
  familyCode?: string | null;
  bloodNumber?: string | null;
  activationRef?: string | null;
  createdAt: string;
}

interface StatsArbres {
  total?: number;
  nbActives?: number;
  nbInactives?: number;
  nbEnAttente?: number;
}

const isFormuleRdv = (p: { planType?: string | null }) => p.planType === "visibility";


interface Stats {
  totalUsers: number;
  activeUsers: number;
  inactiveUsers: number;
  totalVivants: number;
  totalDefunts: number;
  totalAdmins: number;
  totalFamilies: number;
  // Appareils où l'app est installée (ouverte ces 60 derniers jours), enregistrés en base
  installations?: {
    moftal: number; android: number; ios: number; ordinateur: number; personnes: number;
    gestions: number; etablissements: number;
    // Installations de l'app de chaque gestion interne
    parGestion?: {
      cle: string; nom: string; logo: string | null; type: string | null; code: string | null;
      appareils: number; android: number; ios: number; ordinateur: number; personnes: number; derniere: string | null;
    }[];
  } | null;
  // Téléchargements sur le Play Store : « console » = chiffres exacts de la Play Console,
  // « page » = page publique de l'application (nombre approché et palier « 10+ »)
  playStore?: {
    source: "console" | "page"; telechargements: number | null; appareilsActifs: number | null;
    palier: string | null; date: string | null; maj?: string;
  } | null;
  recentUsers?: UserData[];
}

interface CoupleLink {
  id: string;
  numeroH1: string;
  numeroH2: string;
  numeroMariageMairie?: string;
  status: string;
  confirmedAt?: string;
  isActive: boolean;
  created_at: string;
  user1?: { prenom: string; nomFamille: string; numeroH: string };
  user2?: { prenom: string; nomFamille: string; numeroH: string };
}

interface ParentChildLink {
  id: string;
  parentNumeroH: string;
  childNumeroH: string;
  codeLiaison?: string;
  numeroMaternite?: string;
  parentType?: string;
  status: string;
  confirmedAt?: string;
  isActive: boolean;
  created_at: string;
  parent?: { prenom: string; nomFamille: string; numeroH: string };
  child?: { prenom: string; nomFamille: string; numeroH: string };
}

interface FamilyGroup {
  nomFamille: string;
  memberCount: number;
  members: { numeroH: string; prenom: string; nomFamille: string; type?: string }[];
}

export default function AdminDashboard() {
  const { tr } = useTraduction()
  const HIDDEN_MASTER_NUMEROH = "G7C7P7R7E7F7 7";
  const [userData, setUserData] = useState<UserData | null>(null);
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState<Stats | null>(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const [recentUsers, setRecentUsers] = useState<UserData[]>([]);
  const [pendingPros, setPendingPros] = useState<ProfessionalAccount[]>([]);
  const [allPros, setAllPros] = useState<ProfessionalAccount[]>([]);
  // Compte pro dont l'admin modifie le nom et le logo
  const [identiteAModifier, setIdentiteAModifier] = useState<ProfessionalAccount | null>(null);
  // Secteurs d'Échange ouverts à chaque personne : { [NuméroH]: droits (payé ou à payer) }
  const [droitsEchange, setDroitsEchange] = useState<Record<string, DroitEchange[]>>({});
  const [droitsAModifier, setDroitsAModifier] = useState<ProfessionalAccount | null>(null);
  // Créer un compte pro pour un établissement (téléphone ou e-mail seulement)
  const [creerPro, setCreerPro] = useState(false);
  const [proFilter, setProFilter] = useState<string>("pending");
  const [couples, setCouples] = useState<CoupleLink[]>([]);
  const [couplesLoading, setCouplesLoading] = useState(false);
  const [parentChildLinks, setParentChildLinks] = useState<ParentChildLink[]>([]);
  const [pcLoading, setPcLoading] = useState(false);
  const [families, setFamilies] = useState<FamilyGroup[]>([]);
  const [familiesLoading, setFamiliesLoading] = useState(false);
  // ?section=deces (lien d'une notification « Signalement de décès à confirmer »)
  const [adminSection, setAdminSection] = useState<string>(
    () => new URLSearchParams(window.location.search).get("section") || "overview"
  );
  const [searchFamily, setSearchFamily] = useState("");
  const [searchCouple, setSearchCouple] = useState("");
  const [searchPC, setSearchPC] = useState("");
  const [mySectors, setMySectors] = useState<SectorInfo[]>([]);
  const [sectorAdminOnly, setSectorAdminOnly] = useState(false);
  const [pageAdmins, setPageAdmins] = useState<ResponsablePage[]>([]);
  const [pageAdminsLoading, setPageAdminsLoading] = useState(false);
  const [sectorAdminNumeroH, setSectorAdminNumeroH] = useState("");
  const [sectorAdminSector, setSectorAdminSector] = useState<
    | "/sante"
    | "/education"
    | "/echange"
    | "/echange/primaire"
    | "/echange/secondaire"
    | "/echange/tertiaire"
    | "/echange/tertiaire/demarcheurs"
    | "/securite"
    | "/juridique"
    | "/journalisme"
  >("/sante");
  const [publications, setPublications] = useState<PublicationAdmin[]>([]);
  const [publicationsLoading, setPublicationsLoading] = useState(false);
  const [exchangeProducts, setExchangeProducts] = useState<ProduitEchangeAdmin[]>([]);
  const [exchangeProductsLoading, setExchangeProductsLoading] = useState(false);
  const [echangeFiltreSecteur, setEchangeFiltreSecteur] = useState<string>("tous");
  const [echangeRecherche, setEchangeRecherche] = useState("");
  const [echangeDeplacement, setEchangeDeplacement] = useState<string | null>(null);
  const navigate = useNavigate();

  const API_BASE = (config.API_BASE_URL || "").replace(/\/api\/?$/, "") || "http://localhost:5002";

  useEffect(() => {
    // Vérifier la session de manière plus robuste
    const user = getSessionUser();
    const token = localStorage.getItem("token");
    
    if (!user) {
      // Si pas de session mais token existe, l'utilisateur peut être connecté
      // Ne pas rediriger immédiatement, permettre l'accès si admin
      if (!token) {
        navigate("/login");
        setLoading(false);
        return;
      }
      // Si token existe mais pas de session, essayer de continuer
      // L'utilisateur peut être connecté mais la session peut être corrompue
      console.warn("Token trouvé mais session manquante - tentative de récupération");
      // Ne pas rediriger, permettre l'accès si c'est un admin
      // L'utilisateur pourra toujours accéder aux données via le token
      setLoading(false);
      return;
    }
    
    setUserData(user);

    if (isAdmin(user)) {
      setLoading(false);
      loadStats();
      loadRecentUsers();
      loadPendingPros();
      return;
    }

    getMySectors()
      .then((res) => {
        if (res.success && res.sectors && res.sectors.length > 0) {
          setMySectors(res.sectors);
          setSectorAdminOnly(true);
          setAdminSection("pros");
          loadPendingPros();
        } else {
          alert(tr("Accès refusé - Privilèges administrateur ou admin de secteur requis"));
          navigate("/moi");
        }
      })
      .catch(() => {
        alert(tr("Accès refusé - Privilèges administrateur requis"));
        navigate("/moi");
      })
      .finally(() => setLoading(false));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [navigate]);

  const loadStats = async () => {
    try {
      setStatsLoading(true);
      const response = await getStats();
      setStats(response.stats || null);
    } catch (error) {
      console.error('Erreur lors du chargement des statistiques:', error);
    } finally {
      setStatsLoading(false);
    }
  };

  const loadRecentUsers = async () => {
    try {
      const response = await getAllUsers({ limit: 5 });
      const users = (response.users || []).filter(
        (u: UserData) => u.numeroH !== HIDDEN_MASTER_NUMEROH
      );
      setRecentUsers(users);
    } catch (error) {
      console.error('Erreur lors du chargement des utilisateurs récents:', error);
    }
  };

  const loadPendingPros = async () => {
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${API_BASE}/api/professionals/admin/pending`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) setPendingPros(data.accounts || []);
    } catch (error) {
      console.error('Erreur chargement comptes pro:', error);
    }
  };

  const loadCouples = async () => {
    setCouplesLoading(true);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${API_BASE}/api/couple/admin/all-links`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) setCouples(data.links || []);
    } catch (error) {
      console.error("Erreur chargement couples:", error);
    } finally {
      setCouplesLoading(false);
    }
  };

  const loadParentChildLinks = async () => {
    setPcLoading(true);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${API_BASE}/api/parent-child/admin/all-links`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) setParentChildLinks(data.links || []);
    } catch (error) {
      console.error("Erreur chargement liens parent-enfant:", error);
    } finally {
      setPcLoading(false);
    }
  };

  const loadFamilies = async () => {
    setFamiliesLoading(true);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${API_BASE}/api/admin/families`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) setFamilies(data.families || []);
    } catch (error) {
      console.error("Erreur chargement familles:", error);
    } finally {
      setFamiliesLoading(false);
    }
  };

  const loadAllPros = async (filter: string) => {
    try {
      const token = localStorage.getItem("token");
      const url =
        filter === "pending"
          ? `${API_BASE}/api/professionals/admin/pending`
          : filter === "all"
          ? `${API_BASE}/api/professionals/admin/all`
          : `${API_BASE}/api/professionals/admin/all?status=${filter}`;
      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (data.success) setAllPros(data.accounts || []);
      fetch(`${API_BASE}/api/professionals/admin/droits-echange`, { headers: { Authorization: `Bearer ${token}` } })
        .then((r) => r.json()).then((d) => { if (d?.success) setDroitsEchange(d.droits || {}); }).catch(() => {});
    } catch (error) {
      console.error("Erreur:", error);
    }
  };

  const loadPublications = async () => {
    setPublicationsLoading(true);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${API_BASE}/api/pro-vitrine/admin/all`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) setPublications(data.publications || []);
    } catch (error) {
      console.error("Erreur chargement annonces:", error);
    } finally {
      setPublicationsLoading(false);
    }
  };

  const loadExchangeProducts = async () => {
    setExchangeProductsLoading(true);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${API_BASE}/api/exchange/admin/products`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) setExchangeProducts(data.products || []);
    } catch (error) {
      console.error("Erreur chargement publications Échange:", error);
    } finally {
      setExchangeProductsLoading(false);
    }
  };

  const deleteExchangeProduct = async (productId: string) => {
    if (!window.confirm(tr("Supprimer cette publication ? Elle ne sera plus visible dans l'Échange."))) return;
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${API_BASE}/api/exchange/products/${productId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) {
        setExchangeProducts(prev => prev.filter(p => p.id !== productId));
      } else {
        alert(trHors(data.message || "Erreur lors de la suppression."));
      }
    } catch (error) {
      console.error("Erreur:", error);
      alert(tr("Erreur de connexion."));
    }
  };

  // Un vendeur s'est trompé de secteur : l'admin range la publication au bon endroit
  const deplacerProduitEchange = async (productId: string, secteur: string) => {
    setEchangeDeplacement(productId);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${API_BASE}/api/exchange/products/${productId}/secteur`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ secteur }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setExchangeProducts(prev => prev.map(p => (p.id === productId ? { ...p, category: secteur } : p)));
      } else {
        alert(trHors(data.message || "Le changement de secteur n'a pas pu être enregistré."));
      }
    } catch {
      alert(tr("Erreur de connexion."));
    } finally {
      setEchangeDeplacement(null);
    }
  };

  const updateSubscriptionStatus = async (
    id: string,
    status: "never_paid" | "active" | "overdue" | "blocked",
    renew = false
  ) => {
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${API_BASE}/api/professionals/admin/subscription/${id}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ status, renew })
      });
      const data = await res.json();
      if (!data.success) {
        alert(trHors(data.message || "Erreur lors de la mise à jour de l'abonnement"));
        return;
      }
      if (proFilter === "pending") loadPendingPros();
      loadAllPros(proFilter);
    } catch (error) {
      console.error("Erreur abonnement pro:", error);
      alert(tr("Impossible de mettre à jour l'abonnement. Vérifiez votre connexion."));
    }
  };

  // Formule du compte : fixe le contenu de son espace (CLAUDE.md §1).
  // Rien n'est supprimé en passant en Visibilité : les données restent en base.
  const changerFormule = async (pro: ProfessionalAccount) => {
    const versVisibilite = !isFormuleRdv(pro);
    const cible = versVisibilite ? "visibility" : "full";
    const libelle = versVisibilite ? tr("📅 Visibilité + Rendez-vous") : tr("🔧 Visibilité + Gestion interne");
    const detail = versVisibilite
      ? tr("Son espace n'affichera plus que Demandes · Historique · Paramètres (pas de gestion interne, pas d'app installable, pas de Moftal Pay). Ses données de gestion restent enregistrées.")
      : tr("Son espace affichera la gestion interne, l'app installable et Moftal Pay.");
    if (!window.confirm(`${tr("Mettre « {nom} » en formule {formule} ?", { nom: pro.name, formule: libelle })}\n\n${detail}`)) return;
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${API_BASE}/api/professionals/admin/${pro.id}/formule`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ planType: cible }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) { alert(trHors(data.message || "La formule n'a pas pu être changée.")); return; }
      setAllPros((liste) => liste.map((p) => (p.id === pro.id ? { ...p, planType: cible } : p)));
    } catch {
      alert(tr("Impossible de changer la formule. Vérifiez votre connexion."));
    }
  };

  const checkExpiredSubscriptions = async () => {
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${API_BASE}/api/professionals/admin/check-expired`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) {
        alert(`✅ ${data.message}`);
        loadAllPros(proFilter);
      }
    } catch (error) {
      console.error("Erreur check-expired:", error);
    }
  };

  const handleApprove = async (id: string) => {
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${API_BASE}/api/professionals/admin/approve/${id}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }
      });
      const data = await res.json();
      if (data.success) {
        loadPendingPros();
        loadAllPros(proFilter);
      } else {
        alert(trHors(data.message || "Erreur"));
      }
    } catch (error) {
      console.error('Erreur approbation:', error);
      alert(tr("Connexion impossible : rien n'a été enregistré. Réessayez."));
    }
  };

  const handleReject = async (id: string) => {
    const reason = prompt(trHors("Raison du rejet (optionnel):"));
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${API_BASE}/api/professionals/admin/reject/${id}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ reason: reason || "" })
      });
      const data = await res.json();
      if (data.success) {
        loadPendingPros();
        loadAllPros(proFilter);
      } else {
        alert(trHors(data.message || "Erreur"));
      }
    } catch (error) {
      console.error('Erreur rejet:', error);
      alert(tr("Connexion impossible : rien n'a été enregistré. Réessayez."));
    }
  };

  // Supprimer DÉFINITIVEMENT un compte professionnel (admin) : le compte, sa
  // gestion interne et toutes ses données sont effacés de la base, il disparaît
  // de l'espace de la personne et son nom redevient libre. Irréversible : on fait
  // retaper le nom pour éviter une erreur de clic.
  const handleDeletePro = async (id: string, name: string) => {
    const saisi = window.prompt(
      `${tr("SUPPRESSION DÉFINITIVE de « {nom} »", { nom: name })}\n\n` +
      `${tr("Le compte, sa gestion interne, sa vitrine et TOUTES ses données (clients, patients, élèves, ventes, rendez-vous, publications…) seront effacés de la base. Il disparaîtra de l'espace de la personne et le nom redeviendra libre.")}\n\n` +
      `${tr("Cette action est irréversible.")}\n\n${tr("Pour confirmer, tapez le nom du compte :")}`
    );
    if (saisi === null) return;
    if (saisi.trim().toLowerCase() !== (name || "").trim().toLowerCase()) {
      alert(tr("Le nom tapé ne correspond pas : rien n'a été supprimé."));
      return;
    }
    const token = localStorage.getItem("token");
    const supprimer = async (confirmerSolde: boolean) => {
      const res = await fetch(`${API_BASE}/api/professionals/admin/${id}/definitif${confirmerSolde ? "?confirmerSolde=1" : ""}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` }
      });
      return { res, data: await res.json().catch(() => ({})) };
    };
    try {
      let { res, data } = await supprimer(false);
      // Argent encore sur le portefeuille Moftal Pay : deuxième confirmation
      if (res.status === 409 && data.solde) {
        if (!window.confirm(`${data.message}\n\n${tr("Cet argent sera effacé avec le compte. Supprimer quand même ?")}`)) return;
        ({ res, data } = await supprimer(true));
      }
      if (res.ok && data.success) {
        alert(trHors(data.message) || tr("Compte supprimé définitivement."));
        loadPendingPros();
        loadAllPros(proFilter);
      } else {
        alert(trHors(data.message || "La suppression a échoué : rien n'a été effacé."));
      }
    } catch {
      alert(tr("Erreur de connexion : le compte n'a pas été supprimé."));
    }
  };

  const loadPageAdmins = async () => {
    setPageAdminsLoading(true);
    try {
      const res = await getPageAdmins();
      if (res.success && res.pageAdmins) {
        const sectorPaths = [
          "/sante",
          "/education",
          "/echange",
          "/echange/primaire",
          "/echange/secondaire",
          "/echange/tertiaire",
          "/echange/tertiaire/demarcheurs",
          "/securite",
          "/juridique",
          "/journalisme",
        ];
        setPageAdmins(
          res.pageAdmins.filter(
            (pa: ResponsablePage) =>
              sectorPaths.includes(pa.pagePath || pa.page_path) &&
              pa.isActive !== false
          )
        );
      }
    } catch (e) {
      console.error(e);
    } finally {
      setPageAdminsLoading(false);
    }
  };

  const handleAddSectorAdmin = async () => {
    if (!sectorAdminNumeroH.trim()) {
      alert(tr("Indiquez le NuméroH de l'utilisateur."));
      return;
    }
    const names: Record<string, string> = {
      "/sante": "Santé",
      "/education": "Éducation",
      "/echange": "Échanges",
      "/echange/primaire": "Échanges - Primaire",
      "/echange/secondaire": "Échanges - Secondaire",
      "/echange/tertiaire": "Échanges - Tertiaire",
      "/echange/tertiaire/demarcheurs": "Échanges - Tertiaire (Démarcheurs)",
      "/securite": "Sécurité",
      "/juridique": "Juridique",
      "/journalisme": "Journalisme",
    };
    try {
      await addPageAdmin({
        pagePath: sectorAdminSector,
        pageName: names[sectorAdminSector] || sectorAdminSector,
        adminNumeroH: sectorAdminNumeroH.trim(),
      });
      setSectorAdminNumeroH("");
      loadPageAdmins();
    } catch (e) {
      alert(trHors((e as Error)?.message || "Erreur lors de l'ajout."));
    }
  };

  const handleRemoveSectorAdmin = async (id: number) => {
    if (!confirm(tr("Retirer cet admin de secteur ?"))) return;
    try {
      await removePageAdmin(id);
      loadPageAdmins();
    } catch (e) {
      alert(trHors((e as Error)?.message || "Erreur."));
    }
  };

  const handleGrantVisibility = async (id: string, grant: boolean) => {
    try {
      const token = localStorage.getItem("token");
      const action = grant ? "grant-visibility" : "revoke-visibility";
      const res = await fetch(`${API_BASE}/api/professionals/admin/${action}/${id}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) {
        loadPendingPros();
        loadAllPros(proFilter);
      } else {
        alert(trHors(data.message || "Erreur"));
      }
    } catch (error) {
      console.error("Erreur grant/revoke visibility:", error);
      alert(tr("Connexion impossible : rien n'a été enregistré. Réessayez."));
    }
  };

  const typeLabels: Record<string, { label: string; icon: string }> = {
    clinic: { label: "Clinique/Hôpital", icon: "🏥" },
    security_agency: { label: "Agence de sécurité", icon: "🛡️" },
    journalist: { label: "Journaliste", icon: "📰" },
    enterprise: { label: "Entreprise", icon: "🏢" },
    school: { label: "École/Professeur", icon: "🎓" },
    supplier: { label: "Fournisseur / Grossiste", icon: "📦" },
    vendor: { label: "Vendeur", icon: "🛒" },
    producer: { label: "Entreprise de production", icon: "🏭" },
    broker: { label: "Démarcheur / Location", icon: "🏘️" },
    scientist: { label: "Scientifique/Chercheur", icon: "🔬" },
    moftal_vendor: { label: "Vendeur Échange", icon: "🛍️" },
    lawyer: { label: "Avocat / Cabinet", icon: "⚖️" },
    legal_advisor: { label: "Conseil juridique", icon: "📜" },
  };

  const SECTEUR_LABELS: Record<string, string> = {
    primaire: "Primaire",
    secondaire: "Secondaire",
    tertiaire: "Tertiaire",
    quaternaire: "Quaternaire",
    nourriture: "Plats & repas",
  };

  if (loading) {
    return (
      <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <BoutonRetour forme="sombre" className="absolute top-3 left-2" />
        <div className="flex items-center justify-center h-64">
          <div className="text-lg text-gray-600">{tr("Chargement du tableau de bord administrateur...")}</div>
        </div>
      </div>
    );
  }

  if (!userData) return null;

  const allAdminTabs = [
    { id: "overview", label: "Vue d'ensemble", icon: "📊" },
    { id: "families", label: "Familles", icon: "👨‍👩‍👧‍👦" },
    { id: "couples", label: "Couples", icon: "💑" },
    { id: "parent-child", label: "Parent-Enfant", icon: "👶" },
    { id: "deces", label: "Décès signalés", icon: "🕯️" },
    { id: "pros", label: "Professionnels", icon: "📋" },
    { id: "annonces", label: "Annonces", icon: "📢" },
    { id: "echange-produits", label: "Publications Échange", icon: "🔄" },
    { id: "commandes", label: "Commandes", icon: "🛒" },
    { id: "users", label: "Utilisateurs", icon: "👥" },
    { id: "points", label: "Points Galerie", icon: "🪙" },
    { id: "tools", label: "Outils", icon: "🔧" },
    ...(isSuperAdmin7(userData) ? [
      { id: "arbres-activation", label: "Arbres familiaux", icon: "🩸" },
      { id: "narrateurs-reci",   label: "Narrateurs de récits",  icon: "📜" },
      { id: "services",          label: "Rendez-vous",      icon: "📅" },
      { id: "gestion-interne",   label: "Gestion Interne",  icon: "🔧" },
      { id: "sector-admins",     label: "Admins secteurs",  icon: "🏛️" },
      { id: "responsables",      label: "Chefs et maires",   icon: "👑" },
      { id: "activites-bloquees", label: "Bloquer une activité", icon: "🚫" },
      { id: "moftal-pay",        label: "Moftal Pay",       icon: "💰" },
      { id: "echecs-synchro",    label: "Échecs hors ligne", icon: "⚠️" },
    ] : []),
  ];
  // G0 ne voit que la vue d'ensemble et les outils — seul G7 (le chef) voit tout le reste
  const G0_TABS = ["overview", "tools"];
  const adminTabs = sectorAdminOnly
    ? allAdminTabs.filter((t) => t.id === "pros")
    : isSubAdmin0(userData)
    ? allAdminTabs.filter((t) => G0_TABS.includes(t.id))
    : allAdminTabs;



  const filteredFamilies = families.filter(f =>
    !searchFamily || f.nomFamille.toLowerCase().includes(searchFamily.toLowerCase()) ||
    f.members.some(m => m.prenom.toLowerCase().includes(searchFamily.toLowerCase()))
  );

  const filteredCouples = couples.filter(c =>
    !searchCouple ||
    c.user1?.prenom?.toLowerCase().includes(searchCouple.toLowerCase()) ||
    c.user1?.nomFamille?.toLowerCase().includes(searchCouple.toLowerCase()) ||
    c.user2?.prenom?.toLowerCase().includes(searchCouple.toLowerCase()) ||
    c.user2?.nomFamille?.toLowerCase().includes(searchCouple.toLowerCase()) ||
    c.numeroH1.includes(searchCouple) || c.numeroH2.includes(searchCouple)
  );

  const filteredPC = parentChildLinks.filter(pc =>
    !searchPC ||
    pc.parent?.prenom?.toLowerCase().includes(searchPC.toLowerCase()) ||
    pc.parent?.nomFamille?.toLowerCase().includes(searchPC.toLowerCase()) ||
    pc.child?.prenom?.toLowerCase().includes(searchPC.toLowerCase()) ||
    pc.child?.nomFamille?.toLowerCase().includes(searchPC.toLowerCase()) ||
    pc.parentNumeroH.includes(searchPC) || pc.childNumeroH.includes(searchPC)
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      {/* En-tête Administrateur */}
      <div className={`rounded-xl shadow-lg p-6 sm:p-8 mb-6 text-white bg-gradient-to-r ${
        isSuperAdmin7(userData)
          ? "from-yellow-600 to-red-700"
          : isSubAdmin0(userData)
          ? "from-blue-700 to-indigo-800"
          : "from-red-600 to-purple-600"
      }`}>
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div>
            <h1 className="text-2xl sm:text-4xl font-bold mb-2">
              {sectorAdminOnly
                ? tr("✅ Validation des inscriptions professionnelles")
                : isSuperAdmin7(userData)
                ? tr("👑 Administration")
                : isSubAdmin0(userData)
                ? tr("🛡️ Admin")
                : tr("👑 Administration complète")}
            </h1>
            <p className="text-lg opacity-90">
              {userData.prenom} {userData.nomFamille}
            </p>
            <p className="text-sm opacity-75 mt-1">
              {sectorAdminOnly
                ? `Secteur(s): ${mySectors.map((s) => s.pageName).join(", ")}`
                : isSubAdmin0(userData)
                ? tr("Accès complet aux fonctionnalités du site")
                : isSuperAdmin7(userData)
                ? tr("Accès complet")
                : `${tr("Rôle :")} ${userData.role || "admin"}`}
            </p>
          </div>
          <button onClick={() => navigate("/compte")} className="px-4 py-2 bg-white/20 hover:bg-white/30 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0">
            {tr("← Retour")}
          </button>
        </div>
      </div>

      {/* Statistiques en temps réel (masquées pour admin secteur et G0 — données sensibles réservées G7) */}
      {!sectorAdminOnly && !isSubAdmin0(userData) && stats && (
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3 mb-6">
          {[
            { val: stats.totalUsers, label: "Utilisateurs", from: "from-blue-500", to: "to-blue-600" },
            { val: stats.activeUsers, label: "Actifs", from: "from-green-500", to: "to-green-600" },
            { val: stats.inactiveUsers, label: "Inactifs", from: "from-red-500", to: "to-red-600" },
            { val: stats.totalVivants, label: "Vivants", from: "from-purple-500", to: "to-purple-600" },
            { val: stats.totalDefunts, label: "Défunts", from: "from-gray-500", to: "to-gray-600" },
            { val: stats.totalAdmins, label: "Admins", from: "from-yellow-500", to: "to-yellow-600" },
            { val: stats.totalFamilies, label: "Familles", from: "from-indigo-500", to: "to-indigo-600" },
          ].map((s, i) => (
            <div key={i} className={`bg-gradient-to-br ${s.from} ${s.to} rounded-xl p-4 text-white shadow-lg`}>
              <div className="text-2xl font-bold">{s.val || 0}</div>
              <div className="text-xs opacity-90">{tr(s.label)}</div>
            </div>
          ))}
        </div>
      )}

      {/* Applications installées : chaque appareil compte une fois (jamais deux installations sur le même) */}
      {!sectorAdminOnly && !isSubAdmin0(userData) && (stats?.installations || stats?.playStore) && (
        <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 mb-6">
          <div className="flex items-baseline justify-between gap-3 flex-wrap mb-3">
            <h3 className="font-bold text-gray-900">{tr("📲 Applications installées")}</h3>
            <span className="text-xs text-gray-500">{tr("Appareils où l'application s'est ouverte ces 60 derniers jours")}</span>
          </div>
          {stats.playStore && (
            <div className="rounded-xl border border-green-200 bg-green-50 p-3 mb-3 flex items-center justify-between gap-3 flex-wrap">
              <div>
                <div className="text-xs font-semibold text-green-800">{tr("▶️ Téléchargements du magasin d'applications")}</div>
                <div className="text-2xl font-bold text-green-900">
                  {stats.playStore.telechargements != null
                    ? stats.playStore.telechargements.toLocaleString("fr-FR")
                    : stats.playStore.palier || "—"}
                </div>
                {stats.playStore.appareilsActifs != null && (
                  <div className="text-xs text-green-800">{stats.playStore.appareilsActifs.toLocaleString("fr-FR")}{" "}{tr("appareils où elle est encore installée")}</div>
                )}
              </div>
              <div className="text-xs text-green-800 text-end max-w-xs">
                {stats.playStore.source === "console"
                  ? `${tr("Chiffres officiels du magasin d'applications")}${stats.playStore.date ? ` (${stats.playStore.date})` : ""}`
                  : `${tr("Page publique du magasin d'applications (nombre approché)")}${stats.playStore.palier ? ` — ${stats.playStore.palier}` : ""}`}
              </div>
            </div>
          )}
          {stats.installations && (
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
            {[
              { val: stats.installations.moftal, label: "Moftal installée", cls: "bg-emerald-50 text-emerald-800 border-emerald-200" },
              { val: stats.installations.android, label: "dont Android", cls: "bg-gray-50 text-gray-800 border-gray-200" },
              { val: stats.installations.ios, label: "dont iPhone / iPad", cls: "bg-gray-50 text-gray-800 border-gray-200" },
              { val: stats.installations.ordinateur, label: "dont ordinateurs", cls: "bg-gray-50 text-gray-800 border-gray-200" },
              { val: stats.installations.personnes, label: "Personnes", cls: "bg-blue-50 text-blue-800 border-blue-200" },
              { val: stats.installations.gestions, label: tr("Applications de gestion ({n} établissements)", { n: stats.installations.etablissements }), cls: "bg-indigo-50 text-indigo-800 border-indigo-200" },
            ].map((s, i) => (
              <div key={i} className={`rounded-xl border p-3 ${s.cls}`}>
                <div className="text-2xl font-bold">{s.val || 0}</div>
                <div className="text-xs">{tr(s.label)}</div>
              </div>
            ))}
          </div>
          )}
          {stats.installations?.parGestion && stats.installations.parGestion.length > 0 && (
            <details className="mt-4" open={stats.installations.parGestion.length <= 8}>
              <summary className="cursor-pointer text-sm font-bold text-gray-800">
                {tr("Installations par gestion interne (")}{stats.installations.parGestion.length})
              </summary>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-xs text-gray-500 text-start border-b border-gray-200">
                      <th className="py-2 pe-2 text-start font-semibold">{tr("Établissement")}</th>
                      <th className="py-2 px-2 text-end font-semibold">{tr("Appareils")}</th>
                      <th className="py-2 px-2 text-end font-semibold">{tr("Android")}</th>
                      <th className="py-2 px-2 text-end font-semibold">{tr("iPhone / iPad")}</th>
                      <th className="py-2 px-2 text-end font-semibold">{tr("Ordinateurs")}</th>
                      <th className="py-2 px-2 text-end font-semibold">{tr("Personnes")}</th>
                      <th className="py-2 ps-2 text-end font-semibold">{tr("Dernière ouverture")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.installations.parGestion.map((g) => (
                      <tr key={g.cle} className="border-b border-gray-100 last:border-0">
                        <td className="py-2 pe-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <div className="w-8 h-8 rounded-lg overflow-hidden ring-1 ring-gray-200 flex-shrink-0">
                              <LogoEtablissement src={g.logo} name={g.nom} type={g.type || undefined} fontSize={14} />
                            </div>
                            <div className="min-w-0">
                              <div className="font-semibold text-gray-900 truncate">{g.nom}</div>
                              {g.type && <div className="text-xs text-gray-500 truncate">{g.type}</div>}
                            </div>
                          </div>
                        </td>
                        <td className="py-2 px-2 text-end font-bold text-indigo-700">{g.appareils}</td>
                        <td className="py-2 px-2 text-end">{g.android}</td>
                        <td className="py-2 px-2 text-end">{g.ios}</td>
                        <td className="py-2 px-2 text-end">{g.ordinateur}</td>
                        <td className="py-2 px-2 text-end">{g.personnes}</td>
                        <td className="py-2 ps-2 text-end text-xs text-gray-500 whitespace-nowrap">
                          {g.derniere ? new Date(g.derniere).toLocaleDateString(localeDate()) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
          <p className="text-xs text-gray-500 mt-3">{tr("Compté depuis la mise en place du suivi : une installation est enregistrée quand la personne ouvre l'application en étant connectée.")}</p>
        </div>
      )}

      {/* Navigation par onglets */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 mb-6 overflow-hidden">
        <div className="flex overflow-x-auto border-b border-gray-200">
          {adminTabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => {
                setAdminSection(tab.id);
                if (tab.id === "families" && families.length === 0) loadFamilies();
                if (tab.id === "couples" && couples.length === 0) loadCouples();
                if (tab.id === "parent-child" && parentChildLinks.length === 0) loadParentChildLinks();
                if (tab.id === "pros") { loadAllPros("all"); setProFilter("all"); }
                if (tab.id === "annonces") loadPublications();
                if (tab.id === "echange-produits") loadExchangeProducts();
                if (tab.id === "services" || tab.id === "gestion-interne") loadAllPros("all");
                if (tab.id === "sector-admins") loadPageAdmins();
              }}
              className={`flex items-center gap-1.5 px-4 py-3 text-sm font-medium whitespace-nowrap border-b-2 transition-colors ${
                adminSection === tab.id
                  ? "border-blue-600 text-blue-600 bg-blue-50/50"
                  : "border-transparent text-gray-500 hover:text-gray-700 hover:bg-gray-50"
              }`}
            >
              <span>{tab.icon}</span>
              <span>{tr(tab.label)}</span>
              {tab.id === "pros" && pendingPros.length > 0 && (
                <span className="ml-1 w-5 h-5 flex items-center justify-center text-xs font-bold text-white bg-red-500 rounded-full">{pendingPros.length}</span>
              )}
            </button>
          ))}
        </div>

        <div className="p-6">
          {/* ========== VUE D'ENSEMBLE ========== */}
          {adminSection === "overview" && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="bg-gradient-to-br from-blue-50 to-blue-100 rounded-xl p-5 border border-blue-200">
                      <div className="flex items-center gap-3 mb-3">
                        <span className="text-3xl">🎖️</span>
                        <div>
                          <h3 className="font-semibold text-blue-900">{tr("Gestion des badges")}</h3>
                          <p className="text-xs text-blue-700">{tr("Créer et assigner des badges")}</p>
                        </div>
                      </div>
                      <button onClick={() => navigate("/admin/commandes")} className="bg-green-50 hover:bg-green-100 border border-green-200 rounded-xl p-5 text-left transition-colors">
                  <div className="text-2xl mb-2">📦</div>
                  <div className="font-semibold text-green-900">{tr("Commandes")}</div>
                  <div className="text-xs text-green-700">{tr("Aller chercher, livrer, rembourser")}</div>
                </button>
                <button onClick={() => navigate("/admin/retraits")} className="bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-xl p-5 text-left transition-colors">
                  <div className="text-2xl mb-2">💸</div>
                  <div className="font-semibold text-amber-900">{tr("Retraits")}</div>
                  <div className="text-xs text-amber-700">{tr("Payer les professionnels, frais de paiement")}</div>
                </button>
                <button onClick={() => navigate("/annonces-moftal")} className="bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-xl p-5 text-left transition-colors">
                  <div className="text-2xl mb-2">📢</div>
                  <div className="font-semibold text-blue-900">{tr("Annonces aux professionnels")}</div>
                  <div className="text-xs text-blue-700">{tr("Écrire à tous et lire les réponses")}</div>
                </button>
                <button onClick={() => navigate("/admin/badges")} className="w-full px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors text-sm">
                        {tr("Ouvrir")}
                      </button>
                    </div>
                    <div className="bg-gradient-to-br from-purple-50 to-purple-100 rounded-xl p-5 border border-purple-200">
                      <div className="flex items-center gap-3 mb-3">
                        <span className="text-3xl">🎨</span>
                        <div>
                          <h3 className="font-semibold text-purple-900">{tr("Gestion des logos")}</h3>
                          <p className="text-xs text-purple-700">{tr("Créer et assigner des logos")}</p>
                        </div>
                      </div>
                      <button onClick={() => navigate("/admin/logos")} className="w-full px-4 py-2 bg-purple-600 text-white rounded-lg hover:bg-purple-700 transition-colors text-sm">
                        {tr("Ouvrir")}
                      </button>
                    </div>
                    <div className="bg-gradient-to-br from-red-50 to-red-100 rounded-xl p-5 border border-red-200">
                      <div className="flex items-center gap-3 mb-3">
                        <span className="text-3xl">🔍</span>
                        <div>
                          <h3 className="font-semibold text-red-900">{tr("Contrôle IA")}</h3>
                          <p className="text-xs text-red-700">{tr("Détecter les images inappropriées")}</p>
                        </div>
                      </div>
                      <button onClick={() => navigate("/admin/moderation")} className="w-full px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors text-sm">
                        {tr("Lancer le contrôle")}
                      </button>
                    </div>
                    {!isSubAdmin0(userData) && (
                    <>
                    <div className="bg-gradient-to-br from-pink-50 to-rose-100 rounded-xl p-5 border border-pink-200">
                      <div className="flex items-center gap-3 mb-3">
                        <span className="text-3xl">💕</span>
                        <div>
                          <h3 className="font-semibold text-pink-900">{tr("Messagerie d'amitié")}</h3>
                          <p className="text-xs text-pink-700">{tr("Voir tous les couples liés et leurs conversations")}</p>
                        </div>
                      </div>
                      <button onClick={() => navigate("/admin/amitie-messages")} className="w-full px-4 py-2 bg-pink-600 text-white rounded-lg hover:bg-pink-700 transition-colors text-sm">
                        {tr("Ouvrir")}
                      </button>
                    </div>
                    <div className="bg-gradient-to-br from-green-50 to-green-100 rounded-xl p-5 border border-green-200">
                      <div className="flex items-center gap-3 mb-3">
                        <span className="text-3xl">👥</span>
                        <div>
                          <h3 className="font-semibold text-green-900">{tr("Gestion des utilisateurs")}</h3>
                          <p className="text-xs text-green-700">{tr("Voir et gérer tous les comptes")}</p>
                        </div>
                      </div>
                      <button onClick={() => setAdminSection("users")} className="w-full px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors text-sm">
                        {tr("Ouvrir")}
                      </button>
                    </div>
                    </>
                    )}
              </div>

              {/* Aperçu rapide */}
              {!isSubAdmin0(userData) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-gray-50 rounded-xl p-5 border border-gray-200">
                  <h3 className="font-semibold text-gray-800 mb-3">{tr("📊 Statistiques")}</h3>
                  {statsLoading ? <p className="text-sm text-gray-500">{tr("Chargement...")}</p> : stats ? (
                    <div className="space-y-1.5 text-sm">
                      <div className="flex justify-between"><span className="text-gray-600">{tr("Total utilisateurs")}</span><strong>{stats.totalUsers}</strong></div>
                      <div className="flex justify-between"><span className="text-gray-600">{tr("Actifs")}</span><strong className="text-green-600">{stats.activeUsers}</strong></div>
                      <div className="flex justify-between"><span className="text-gray-600">{tr("Familles")}</span><strong className="text-indigo-600">{stats.totalFamilies}</strong></div>
                      <div className="flex justify-between"><span className="text-gray-600">{tr("Vivants / Défunts")}</span><strong>{stats.totalVivants} / {stats.totalDefunts}</strong></div>
                    </div>
                  ) : <p className="text-sm text-gray-500">{tr("Aucune donnée")}</p>}
                  <button onClick={loadStats} className="mt-3 w-full px-3 py-1.5 bg-gray-200 hover:bg-gray-300 text-gray-700 rounded-lg text-xs transition-colors">{tr("Actualiser")}</button>
                </div>
                <div className="bg-gray-50 rounded-xl p-5 border border-gray-200">
                  <h3 className="font-semibold text-gray-800 mb-3">{tr("👥 Utilisateurs récents")}</h3>
                  {recentUsers.length > 0 ? (
                    <div className="space-y-2">
                      {recentUsers.slice(0, 5).map((u) => (
                        <div key={u.numeroH} className="flex items-center gap-2 text-sm">
                          <div className="w-8 h-8 rounded-full bg-blue-100 flex items-center justify-center text-blue-600 font-bold text-xs">
                            {u.prenom?.charAt(0)}
                          </div>
                          <div>
                            <div className="font-medium text-gray-800">{u.prenom} {u.nomFamille}</div>
                            <div className="text-xs text-gray-500">{u.numeroH}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : <p className="text-sm text-gray-500">{tr("Aucun utilisateur récent")}</p>}
                </div>
              </div>
              )}
            </div>
          )}

          {/* ========== FAMILLES ========== */}
          {adminSection === "families" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-3">
                <h2 className="text-xl font-bold text-gray-800">{tr("👨‍👩‍👧‍👦 Toutes les familles (")}{families.length})</h2>
                <div className="flex gap-2 w-full sm:w-auto">
                  <input
                    type="text" value={searchFamily} onChange={e => setSearchFamily(e.target.value)}
                    placeholder={tr("Rechercher une famille...")}
                    className="px-3 py-2 border border-gray-300 rounded-lg text-sm flex-1 min-w-0 sm:min-w-[200px]"
                  />
                  <button onClick={loadFamilies} className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 text-sm">{tr("Actualiser")}</button>
                </div>
              </div>

              {familiesLoading ? (
                <div className="text-center py-12 text-gray-500">{tr("Chargement des familles...")}</div>
              ) : filteredFamilies.length === 0 ? (
                <div className="text-center py-12 text-gray-500">{tr("Aucune famille trouvée")}</div>
              ) : (
                <div className="space-y-3">
                  {filteredFamilies.map((fam, i) => (
                    <div key={i} className="bg-white border border-gray-200 rounded-xl p-4 hover:shadow-md transition-shadow">
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                        <div className="flex min-w-0 max-w-full items-center gap-3">
                          <div className="w-12 h-12 flex-shrink-0 rounded-full bg-indigo-100 flex items-center justify-center text-indigo-600 font-bold text-lg">
                            {fam.nomFamille?.charAt(0) || "?"}
                          </div>
                          <div>
                            <h3 className="font-bold text-gray-900 text-lg">{tr("Famille")}{" "}{fam.nomFamille}</h3>
                            <p className="text-sm text-gray-500">{tr(fam.memberCount > 1 ? "{n} membres" : "{n} membre", { n: fam.memberCount })}</p>
                          </div>
                        </div>
                        <span className="px-3 py-1 bg-indigo-100 text-indigo-700 text-xs font-medium rounded-full">
                          {fam.memberCount}{" "}{tr("membres")}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                        {fam.members.slice(0, 6).map((m) => (
                          <div key={m.numeroH} className="flex items-center gap-2 text-sm p-2 bg-gray-50 rounded-lg">
                            <span className={`w-2 h-2 rounded-full ${m.type === 'defunt' ? 'bg-gray-400' : 'bg-green-400'}`}></span>
                            <span className="text-gray-800">{m.prenom} {m.nomFamille}</span>
                            <span className="text-xs text-gray-400 ml-auto">{m.type === 'defunt' ? '(D)' : ''}</span>
                          </div>
                        ))}
                        {fam.memberCount > 6 && (
                          <div className="text-xs text-gray-500 p-2">+{fam.memberCount - 6}{" "}{tr("autres...")}</div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ========== COUPLES ========== */}
          {adminSection === "couples" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-3">
                <h2 className="text-xl font-bold text-gray-800">{tr("💑 Tous les couples (")}{couples.length})</h2>
                <div className="flex gap-2 w-full sm:w-auto">
                  <input
                    type="text" value={searchCouple} onChange={e => setSearchCouple(e.target.value)}
                    placeholder={tr("Rechercher un couple...")}
                    className="px-3 py-2 border border-gray-300 rounded-lg text-sm flex-1 min-w-0 sm:min-w-[200px]"
                  />
                  <button onClick={loadCouples} className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 text-sm">{tr("Actualiser")}</button>
                </div>
              </div>

              {/* Stats couples */}
              <div className="grid grid-cols-3 gap-3">
                <div className="bg-green-50 border border-green-200 rounded-lg p-3 text-center">
                  <div className="text-2xl font-bold text-green-700">{couples.filter(c => c.status === 'active').length}</div>
                  <div className="text-xs text-green-600">{tr("Actifs")}</div>
                </div>
                <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-3 text-center">
                  <div className="text-2xl font-bold text-yellow-700">{couples.filter(c => c.status === 'pending').length}</div>
                  <div className="text-xs text-yellow-600">{tr("En attente")}</div>
                </div>
                <div className="bg-gray-50 border border-gray-200 rounded-lg p-3 text-center">
                  <div className="text-2xl font-bold text-gray-700">{couples.length}</div>
                  <div className="text-xs text-gray-600">{tr("Total")}</div>
                </div>
              </div>

              {couplesLoading ? (
                <div className="text-center py-12 text-gray-500">{tr("Chargement des couples...")}</div>
              ) : filteredCouples.length === 0 ? (
                <div className="text-center py-12 text-gray-500">{tr("Aucun couple trouvé")}</div>
              ) : (
                <div className="space-y-3">
                  {filteredCouples.map((c) => (
                    <div key={c.id} className="bg-white border border-gray-200 rounded-xl p-4 hover:shadow-md transition-shadow">
                      <div className="flex items-center gap-4 flex-wrap">
                        {/* Partenaire 1 */}
                        <div className="flex items-center gap-2 flex-1 min-w-[150px]">
                          <div className="w-10 h-10 rounded-full bg-pink-100 flex items-center justify-center text-pink-600 font-bold">
                            {c.user1?.prenom?.charAt(0) || "?"}
                          </div>
                          <div>
                            <div className="font-medium text-gray-900 text-sm">{c.user1?.prenom || c.numeroH1} {c.user1?.nomFamille || ""}</div>
                            <div className="text-xs text-gray-500">{c.numeroH1}</div>
                          </div>
                        </div>
                        {/* Coeur */}
                        <div className="text-2xl">💕</div>
                        {/* Partenaire 2 */}
                        <div className="flex items-center gap-2 flex-1 min-w-[150px]">
                          <div className="w-10 h-10 rounded-full bg-blue-100 flex items-center justify-center text-blue-600 font-bold">
                            {c.user2?.prenom?.charAt(0) || "?"}
                          </div>
                          <div>
                            <div className="font-medium text-gray-900 text-sm">{c.user2?.prenom || c.numeroH2} {c.user2?.nomFamille || ""}</div>
                            <div className="text-xs text-gray-500">{c.numeroH2}</div>
                          </div>
                        </div>
                        {/* Status */}
                        <div className="flex flex-col items-end gap-1">
                          <span className={`px-3 py-1 text-xs font-medium rounded-full ${
                            c.status === 'active' ? 'bg-green-100 text-green-700' : 'bg-yellow-100 text-yellow-700'
                          }`}>
                            {c.status === 'active' ? tr("Confirmé") : tr("En attente")}
                          </span>
                          {c.numeroMariageMairie && (
                            <span className="text-xs text-gray-500">{tr("N° de mariage :")}{" "}{c.numeroMariageMairie}</span>
                          )}
                          <span className="text-xs text-gray-400">{new Date(c.created_at).toLocaleDateString(localeDate())}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ========== PARENT-ENFANT ========== */}
          {adminSection === "parent-child" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-3">
                <h2 className="text-xl font-bold text-gray-800">{tr("👶 Liens parent-enfant (")}{parentChildLinks.length})</h2>
                <div className="flex gap-2 w-full sm:w-auto">
                  <input
                    type="text" value={searchPC} onChange={e => setSearchPC(e.target.value)}
                    placeholder={tr("Rechercher...")}
                    className="px-3 py-2 border border-gray-300 rounded-lg text-sm flex-1 min-w-0 sm:min-w-[200px]"
                  />
                  <button onClick={loadParentChildLinks} className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 text-sm">{tr("Actualiser")}</button>
                </div>
              </div>

              {/* Stats parent-enfant */}
              <div className="grid grid-cols-3 gap-3">
                <div className="bg-green-50 border border-green-200 rounded-lg p-3 text-center">
                  <div className="text-2xl font-bold text-green-700">{parentChildLinks.filter(l => l.status === 'active').length}</div>
                  <div className="text-xs text-green-600">{tr("Actifs")}</div>
                </div>
                <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-3 text-center">
                  <div className="text-2xl font-bold text-yellow-700">{parentChildLinks.filter(l => l.status === 'pending').length}</div>
                  <div className="text-xs text-yellow-600">{tr("En attente")}</div>
                </div>
                <div className="bg-gray-50 border border-gray-200 rounded-lg p-3 text-center">
                  <div className="text-2xl font-bold text-gray-700">{parentChildLinks.length}</div>
                  <div className="text-xs text-gray-600">{tr("Total")}</div>
                </div>
              </div>

              {pcLoading ? (
                <div className="text-center py-12 text-gray-500">{tr("Chargement des liens...")}</div>
              ) : filteredPC.length === 0 ? (
                <div className="text-center py-12 text-gray-500">{tr("Aucun lien trouvé")}</div>
              ) : (
                <div className="space-y-3">
                  {filteredPC.map((link) => (
                    <div key={link.id} className="bg-white border border-gray-200 rounded-xl p-4 hover:shadow-md transition-shadow">
                      <div className="flex items-center gap-4 flex-wrap">
                        {/* Parent */}
                        <div className="flex items-center gap-2 flex-1 min-w-[150px]">
                          <div className="w-10 h-10 rounded-full bg-amber-100 flex items-center justify-center text-amber-600 font-bold">
                            {link.parent?.prenom?.charAt(0) || "P"}
                          </div>
                          <div>
                            <div className="text-xs text-gray-500 uppercase font-medium">{link.parentType === 'mere' ? tr("Mère") : tr("Père")}</div>
                            <div className="font-medium text-gray-900 text-sm">{link.parent?.prenom || link.parentNumeroH} {link.parent?.nomFamille || ""}</div>
                            <div className="text-xs text-gray-500">{link.parentNumeroH}</div>
                          </div>
                        </div>
                        {/* Flèche */}
                        <div className="text-xl text-gray-400">→</div>
                        {/* Enfant */}
                        <div className="flex items-center gap-2 flex-1 min-w-[150px]">
                          <div className="w-10 h-10 rounded-full bg-cyan-100 flex items-center justify-center text-cyan-600 font-bold">
                            {link.child?.prenom?.charAt(0) || "E"}
                          </div>
                          <div>
                            <div className="text-xs text-gray-500 uppercase font-medium">{tr("Enfant")}</div>
                            <div className="font-medium text-gray-900 text-sm">{link.child?.prenom || link.childNumeroH} {link.child?.nomFamille || ""}</div>
                            <div className="text-xs text-gray-500">{link.childNumeroH}</div>
                          </div>
                        </div>
                        {/* Status */}
                        <div className="flex flex-col items-end gap-1">
                          <span className={`px-3 py-1 text-xs font-medium rounded-full ${
                            link.status === 'active' ? 'bg-green-100 text-green-700' : 'bg-yellow-100 text-yellow-700'
                          }`}>
                            {link.status === 'active' ? tr("Confirmé") : tr("En attente")}
                          </span>
                          {link.codeLiaison && <span className="text-xs text-gray-500">{tr("Code :")}{" "}{link.codeLiaison}</span>}
                          {link.numeroMaternite && <span className="text-xs text-gray-500">{tr("N° de maternité :")}{" "}{link.numeroMaternite}</span>}
                          <span className="text-xs text-gray-400">{new Date(link.created_at).toLocaleDateString(localeDate())}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ========== PROFESSIONNELS ========== */}
          {adminSection === "pros" && (
            <div className="space-y-4">
              <AdminPositionsAVerifier />

              {/* L'admin crée le compte d'un établissement, même à distance : le pro
                  reçoit le lien de son application, se connecte et installe */}
              <div className="bg-white rounded-2xl border border-teal-200 shadow-sm p-4 flex flex-col sm:flex-row sm:items-center gap-3">
                <div className="flex-1">
                  <div className="font-bold text-gray-900">{tr("➕ Créer un compte pro pour un établissement")}</div>
                  <div className="text-xs text-gray-500">{tr("Nom, secteur et téléphone ou e-mail suffisent. Vous lui envoyez le lien de son application : il se connecte avec ce téléphone / cet e-mail et installe.")}</div>
                </div>
                <button onClick={() => setCreerPro(true)} className="px-4 py-2.5 rounded-xl bg-teal-600 text-white font-bold text-sm">{tr("Créer un compte pro")}</button>
              </div>

              {/* ── PANORAMA DES TYPES DE COMPTES ── */}
              <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
                <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-bold text-gray-900">{tr("🗂️ Panorama des types de comptes professionnels")}</h3>
                    <p className="text-xs text-gray-500 mt-0.5">{tr("15 types disponibles — tous ont un espace pro (rendez-vous / historique / profil)")}</p>
                  </div>
                  <span className="px-3 py-1 bg-indigo-50 text-indigo-700 rounded-full text-xs font-bold border border-indigo-200">
                    {allPros.length}{" "}{tr("comptes au total")}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-0 divide-y divide-gray-100 sm:divide-x sm:divide-y-0" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%,260px),1fr))" }}>
                  {[
                    { type: "clinic",          icon: "🏥", label: "Clinique / Hôpital",          service: "Santé",       dashboard: true,  gestionInterne: true  },
                    { type: "school",           icon: "🎓", label: "École / Professeur",          service: "Éducation",   dashboard: true,  gestionInterne: true  },
                    { type: "enterprise",       icon: "🏢", label: "Entreprise",                  service: "Activité",    dashboard: true,  gestionInterne: false },
                    { type: "security_agency",  icon: "🛡️", label: "Agence de sécurité",          service: "Sécurité",    dashboard: true,  gestionInterne: false },
                    { type: "journalist",       icon: "📰", label: "Journaliste / Média",         service: "Échanges",    dashboard: true,  gestionInterne: false },
                    { type: "scientist",        icon: "🔬", label: "Scientifique / Chercheur",    service: "Science",     dashboard: true,  gestionInterne: false },
                    { type: "ngo",              icon: "🤝", label: "ONG / Association",           service: "Solidarité",  dashboard: true,  gestionInterne: false },
                    { type: "supplier",         icon: "📦", label: "Fournisseur / Grossiste",     service: "Échanges",    dashboard: true,  gestionInterne: false },
                    { type: "vendor",           icon: "🛒", label: "Vendeur / Commerçant",        service: "Échanges",    dashboard: true,  gestionInterne: false },
                    { type: "producer",         icon: "🏭", label: "Entreprise de production",    service: "Échanges",    dashboard: true,  gestionInterne: false },
                    { type: "broker",           icon: "🏘️", label: "Démarcheur / Location",       service: "Échanges",    dashboard: true,  gestionInterne: false },
                    { type: "restaurant",       icon: "🍽️", label: "Restaurant / Restauration",  service: "Échanges",    dashboard: true,  gestionInterne: false },
                    { type: "transport",        icon: "🚗", label: "Transport & Livraison",       service: "Échanges",    dashboard: true,  gestionInterne: false },
                    { type: "beauty",           icon: "💈", label: "Beauté & Bien-être",          service: "Échanges",    dashboard: true,  gestionInterne: false },
                    { type: "artisan",          icon: "🔧", label: "Artisanat & Services",        service: "Échanges",    dashboard: true,  gestionInterne: false },
                    { type: "lawyer",           icon: "⚖️", label: "Avocat / Cabinet d'avocats",  service: "Juridique",   dashboard: true,  gestionInterne: true  },
                    { type: "legal_advisor",    icon: "📜", label: "Cabinet de conseil juridique", service: "Juridique",  dashboard: true,  gestionInterne: true  },
                  ].map(t => {
                    const total    = allPros.filter(p => p.type === t.type).length;
                    const pending  = allPros.filter(p => p.type === t.type && p.status === "pending").length;
                    const approved = allPros.filter(p => p.type === t.type && p.status === "approved").length;
                    const active   = allPros.filter(p => p.type === t.type && p.subscriptionStatus === "active").length;
                    return (
                      <div key={t.type} className="p-4 flex items-start gap-3 hover:bg-gray-50 transition-colors">
                        <span className="text-2xl flex-shrink-0 mt-0.5">{t.icon}</span>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-start justify-between gap-1">
                            <span className="font-semibold text-gray-900 text-sm leading-tight">{tr(t.label)}</span>
                            <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 flex-shrink-0">{total}</span>
                          </div>
                          <div className="text-xs text-gray-400 mt-0.5">{t.service}</div>
                          <div className="flex flex-wrap gap-1 mt-2">
                            {pending > 0 && (
                              <span className="text-xs px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 font-medium">{pending}{" "}{tr("en attente")}</span>
                            )}
                            {approved > 0 && (
                              <span className="text-xs px-2 py-0.5 rounded-full bg-green-50 text-green-700 border border-green-200 font-medium">{approved}{" "}{tr("approuvés")}</span>
                            )}
                            {active > 0 && (
                              <span className="text-xs px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 font-medium">{active}{" "}{tr("actifs")}</span>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-1 mt-2">
                            <span className="text-xs px-2 py-0.5 rounded bg-indigo-50 text-indigo-600 font-medium">{tr("✓ Espace pro")}</span>
                            {t.gestionInterne && (
                              <span className="text-xs px-2 py-0.5 rounded bg-teal-50 text-teal-700 font-medium">{tr("✓ Gestion interne")}</span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="px-5 py-3 bg-blue-50 border-t border-blue-100 flex flex-wrap gap-4 text-xs text-blue-700">
                  <span>✓ <strong>{tr("Espace Pro")}</strong>{" "}{tr(": rendez-vous, historique, profil (les 15 types)")}</span>
                  <span>✓ <strong>{tr("Gestion Interne")}</strong>{" "}{tr(": patients/élèves, personnel, facturation, ordonnances")}{" "}</span>
                  <span>💰 <strong>{tr("Abonnement par mois")}</strong>{tr(", après 3 mois gratuits : Gestion interne 20 000 GNF (écoles 15 000) · Visibilité 10 000 à 20 000 GNF · ONG 1 000")}</span>
                </div>
              </div>

              <div className="flex items-center justify-between flex-wrap gap-3">
                <h2 className="text-xl font-bold text-gray-800">
                  {tr("📋 Comptes professionnels")}
                  {pendingPros.length > 0 && (
                    <span className="ml-2 inline-flex items-center justify-center w-7 h-7 text-sm font-bold text-white bg-red-500 rounded-full">{pendingPros.length}</span>
                  )}
                </h2>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={checkExpiredSubscriptions}
                    className="px-3 py-1.5 bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold rounded-lg"
                    title={tr("Marquer comme 'en retard' les abonnements dont la date est dépassée")}
                  >
                    {tr("🔍 Vérifier les expirations")}
                  </button>
                  {["pending", "approved", "rejected", "all", "desactives"].map((f) => (
                    <button
                      key={f}
                      onClick={() => {
                        setProFilter(f);
                        loadAllPros(f);
                      }}
                      className={`px-3 py-1.5 text-sm rounded-lg font-medium transition-colors ${
                        proFilter === f ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                      }`}
                    >
                      {f === "pending"
                        ? tr("En attente")
                        : f === "approved"
                        ? tr("Approuvés")
                        : f === "rejected"
                        ? tr("Refusés")
                        : f === "desactives"
                        ? tr("Désactivés")
                        : tr("Tous")}
                    </button>
                  ))}
                </div>
              </div>

              {/* ── Section essais expirés — À facturer ── */}
              {(() => {
                const expiredTrials = allPros.filter(p => p.subscriptionStatus === "overdue" && p.isTrial);
                if (expiredTrials.length === 0) return null;
                return (
                  <div className="mb-5 rounded-xl border-2 border-red-400 bg-red-50 p-4">
                    <div className="flex items-center gap-2 mb-3">
                      <span className="text-xl">💰</span>
                      <h3 className="font-bold text-red-800 text-base">
                        {tr("Essais expirés — À facturer")}
                        <span className="ml-2 inline-flex items-center justify-center w-6 h-6 text-xs font-bold text-white bg-red-600 rounded-full">{expiredTrials.length}</span>
                      </h3>
                      <span className="ml-auto text-xs text-red-600 font-medium">{tr("Visibles, mais accès limité jusqu'au paiement. Vous seul décidez de bloquer.")}</span>
                    </div>
                    <div className="space-y-2">
                      {expiredTrials.map(pro => {
                        const expiry = pro.subscriptionValidUntil ? new Date(pro.subscriptionValidUntil) : null;
                        return (
                          <div key={pro.id} className="flex flex-col sm:flex-row items-start sm:items-center gap-3 bg-white rounded-lg border border-red-200 px-4 py-3">
                            <div className="text-2xl">{typeLabels[pro.type]?.icon || "📄"}</div>
                            <div className="flex-1 min-w-0">
                              <div className="font-bold text-gray-900 text-sm">{pro.name}</div>
                              <div className="text-xs text-gray-500">
                                {typeLabels[pro.type]?.label || pro.type}
                                {pro.subSector && ` (${SECTEUR_LABELS[pro.subSector] || pro.subSector})`}
                                {" • "}{pro.city || "?"}
                              </div>
                              <div className="text-xs text-red-600 font-medium mt-0.5">
                                {tr("Propriétaire :")}{" "}{pro.ownerNumeroH}
                                {expiry && <span className="ml-2">{tr("· Expiré le")}{" "}{expiry.toLocaleDateString(localeDate())}</span>}
                              </div>
                            </div>
                            <div className="flex flex-wrap gap-2 flex-shrink-0">
                              <button
                                onClick={() => updateSubscriptionStatus(pro.id, "active", false)}
                                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg"
                              >
                                {tr("✅ Confirmer le paiement")}
                              </button>
                              <button
                                onClick={() => {
                                  if (window.confirm(tr("Suspendre « {nom} » pour impayé ?", { nom: pro.name }))) {
                                    updateSubscriptionStatus(pro.id, "blocked");
                                  }
                                }}
                                className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-lg"
                              >
                                {tr("⛔ Suspendre")}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {(proFilter === "pending" ? pendingPros : allPros).length === 0 ? (
                <div className="text-center py-8 text-gray-500">
                  {proFilter === "pending" ? tr("Aucune demande en attente") : tr("Aucun compte trouvé")}
                </div>
              ) : (
                <div className="space-y-3">
                  {(proFilter === "pending" ? pendingPros : allPros).map((pro) => (
                    <div key={pro.id} className="flex flex-col lg:flex-row items-start lg:items-center gap-3 p-3 sm:p-4 bg-gray-50 rounded-xl border border-gray-200">
                      <div className="flex flex-col items-center gap-1 flex-shrink-0">
                        <div className="w-14 h-14 rounded-2xl overflow-hidden ring-1 ring-gray-200">
                          <LogoEtablissement src={pro.photo} name={pro.name} type={pro.type} fontSize={26} />
                        </div>
                        <button type="button" onClick={() => setIdentiteAModifier(pro)}
                          className="text-[11px] font-semibold text-blue-700 hover:underline whitespace-nowrap">
                          {tr("✏️ Nom / logo")}
                        </button>
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="font-bold text-gray-900 flex items-center gap-2 flex-wrap">
                          {pro.name}
                          {isFormuleRdv(pro)
                            ? <span className="text-[11px] px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 font-semibold">{tr("📅 Rendez-vous")}</span>
                            : <span className="text-[11px] px-2 py-0.5 rounded-full bg-teal-100 text-teal-700 font-semibold">{tr("🔧 Gestion interne")}{!pro.planType ? tr(" (ancien compte)") : ""}</span>}
                          <button type="button" onClick={() => changerFormule(pro)}
                            className="text-[11px] font-semibold text-blue-700 hover:underline whitespace-nowrap">
                            {tr("⇄ Changer la formule")}
                          </button>
                        </div>
                        <div className="text-sm text-gray-600">
                          {typeLabels[pro.type]?.label || pro.type}
                          {pro.subSector && ` (${SECTEUR_LABELS[pro.subSector] || pro.subSector})`}
                          {" • "}{pro.city || "?"}, {pro.country || ""}
                        </div>
                        <div className="text-xs text-gray-400 mt-1">
                          {tr("Propriétaire :")}{" "}{pro.ownerNumeroH} • {new Date(pro.created_at).toLocaleDateString(localeDate())}
                        </div>
                        {pro.status === "approved" && pro.type !== "moftal_vendor" && (() => {
                          const droits = droitsEchange[pro.ownerNumeroH] || [];
                          return (
                            <div className="mt-1 text-xs text-gray-600 flex items-center gap-x-2 gap-y-1 flex-wrap">
                              <span>{tr("🛒 Publier dans Échange :")}</span>
                              {droits.length
                                ? SECTEURS_ECHANGE.filter((s) => droits.some((d) => d.secteur === s.id)).map((s) => {
                                    const d = droits.find((x) => x.secteur === s.id)!;
                                    return <strong key={s.id} className={d.paye ? "text-emerald-700" : "text-amber-700"}>{tr(s.label)} {d.paye ? (d.essai ? tr("✓ 3 mois gratuits") : tr("✓ payé")) : tr("(à payer)")}</strong>;
                                  })
                                : <strong className="text-gray-500">{tr("non autorisé")}</strong>}
                              <button type="button" onClick={() => setDroitsAModifier(pro)}
                                className="text-[11px] font-semibold text-emerald-700 hover:underline whitespace-nowrap">
                                {droits.length ? tr("✏️ Modifier") : tr("✅ Donner le droit")}
                              </button>
                            </div>
                          );
                        })()}
                        {pro.status === "approved" && (() => {
                          const now = new Date();
                          const expiry = pro.subscriptionValidUntil ? new Date(pro.subscriptionValidUntil) : null;
                          const daysLeft = expiry ? Math.ceil((expiry.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)) : null;
                          const expiringSoon = daysLeft !== null && daysLeft >= 0 && daysLeft <= 7;
                          const isExpired = expiry ? expiry < now : false;
                          return (
                            <div className="mt-1 text-xs text-gray-600">
                              {tr("Abonnement :")}{" "}
                              <strong className={
                                pro.subscriptionStatus === "active" ? (expiringSoon ? "text-orange-600" : "text-green-700")
                                : pro.subscriptionStatus === "blocked" ? "text-red-700"
                                : pro.subscriptionStatus === "overdue" ? "text-orange-700"
                                : "text-gray-600"
                              }>
                                {pro.subscriptionStatus === "active"
                                  ? expiringSoon ? pro.isTrial ? tr("⚠️ Essai — fin dans {n} j", { n: daysLeft }) : tr("⚠️ Actif — fin dans {n} j", { n: daysLeft }) : pro.isTrial ? tr("🎁 Essai gratuit") : tr("✅ Actif")
                                  : pro.subscriptionStatus === "blocked" ? tr("⛔ Suspendu (impayé)")
                                  : pro.subscriptionStatus === "overdue" ? (expiry && now.getTime() - expiry.getTime() > 90 * 86400000 ? tr("⏰ Plus de 3 mois d'impayé — à vous de décider") : pro.isTrial ? tr("💰 Essai expiré — À facturer") : tr("⚠️ En retard de paiement"))
                                  : tr("🧾 Jamais payé")}
                              </strong>
                              {expiry && (
                                <span className={`ml-1 ${isExpired ? "text-red-500 font-semibold" : "text-gray-500"}`}>
                                  ({isExpired ? tr("expiré le") : tr("jusqu'au")} {expiry.toLocaleDateString(localeDate())})
                                </span>
                              )}
                            </div>
                          );
                        })()}
                        {pro.description && <div className="text-xs text-gray-500 mt-1 line-clamp-2">{pro.description}</div>}
                        {/* Lien de l'application de gestion, à transmettre au pro ou à ses employés */}
                        {pro.status === "approved" && !isFormuleRdv(pro) && (
                          <div className="mt-2">
                            <BoutonLienAppGestion accountId={pro.id} type={pro.type} tenantCode={pro.tenant_code}
                              className="px-3 py-1.5 bg-white border border-teal-600 text-teal-700 hover:bg-teal-50 text-xs font-semibold rounded-lg" />
                          </div>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2 lg:justify-end lg:max-w-[45%]">
                        {/* Bouton accorder/retirer visibilité — super admin G7 uniquement */}
                        {isSuperAdmin7(userData) && (
                          pro.grantedToSubAdmin ? (
                            <button
                              onClick={() => handleGrantVisibility(pro.id, false)}
                              className="min-h-[36px] px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold rounded-lg transition-colors"
                              title={tr("Retirer la visibilité à l'admin délégué")}
                            >
                              {tr("🔒 Retirer à l'admin délégué")}
                            </button>
                          ) : (
                            <button
                              onClick={() => handleGrantVisibility(pro.id, true)}
                              className="min-h-[36px] px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg transition-colors"
                              title={tr("Accorder la visibilité à l'admin délégué")}
                            >
                              {tr("🔓 Montrer à l'admin délégué")}
                            </button>
                          )
                        )}
                        {/* Badge si visible par l'admin délégué */}
                        {isSuperAdmin7(userData) && pro.grantedToSubAdmin && (
                          <span className="self-center text-xs text-indigo-700 font-medium">{tr("✓ Vu par l'admin délégué")}</span>
                        )}
                        {pro.justificatifDocument && (
                          <button
                            type="button"
                            onClick={() => window.open(pro.justificatifDocument!, "_blank")}
                            className="min-h-[40px] px-4 py-2 bg-slate-600 hover:bg-slate-700 text-white text-sm font-medium rounded-lg transition-colors"
                          >
                            {tr("Voir le justificatif")}
                          </button>
                        )}
                        {pro.status === "pending" && (
                          <>
                            <button onClick={() => handleApprove(pro.id)} className="min-h-[40px] px-4 py-2 bg-green-600 hover:bg-green-700 text-white text-sm font-semibold rounded-lg transition-colors">{tr("Approuver")}</button>
                            <button onClick={() => handleReject(pro.id)} className="min-h-[40px] px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-sm font-semibold rounded-lg transition-colors">{tr("Rejeter")}</button>
                          </>
                        )}
                        {pro.status === "approved" && (() => {
                          const now = new Date();
                          const expiry = pro.subscriptionValidUntil ? new Date(pro.subscriptionValidUntil) : null;
                          const isCurrentlyActive = pro.subscriptionStatus === "active" && expiry && expiry > now;
                          return (
                            <>
                              <span className="px-3 py-1.5 bg-green-100 text-green-700 text-sm font-medium rounded-full">
                                {tr("✓ Approuvé")}
                              </span>
                              <div className="flex flex-wrap gap-1.5">
                                {isCurrentlyActive ? (
                                  <button
                                    onClick={() => updateSubscriptionStatus(pro.id, "active", true)}
                                    className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg"
                                  >
                                    {tr("🔄 Renouveler (+1 mois)")}
                                  </button>
                                ) : (
                                  <button
                                    onClick={() => updateSubscriptionStatus(pro.id, "active", false)}
                                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg"
                                  >
                                    {tr("✅ Activer 1 mois (payé)")}
                                  </button>
                                )}
                                <button
                                  onClick={() => {
                                    if (window.confirm(tr("Suspendre « {nom} » pour impayé ?", { nom: pro.name }))) {
                                      updateSubscriptionStatus(pro.id, "blocked");
                                    }
                                  }}
                                  className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-lg"
                                >
                                  {tr("⛔ Suspendre")}
                                </button>
                              </div>
                            </>
                          );
                        })()}
                        {pro.status === "rejected" && (
                          <>
                            <span className="px-3 py-1.5 bg-red-100 text-red-700 text-sm font-medium rounded-full">{tr("Rejeté")}</span>
                            <button
                              onClick={() => {
                                if (window.confirm(tr("Approuver « {nom} » (refusé par erreur) ?", { nom: pro.name }))) handleApprove(pro.id);
                              }}
                              className="min-h-[40px] px-4 py-2 bg-green-600 hover:bg-green-700 text-white text-sm font-semibold rounded-lg transition-colors"
                            >
                              {tr("✓ Approuver")}
                            </button>
                          </>
                        )}
                        <button
                          onClick={() => handleDeletePro(pro.id, pro.name)}
                          className="min-h-[36px] px-3 py-1.5 bg-white hover:bg-red-50 text-red-700 border border-red-300 text-xs font-semibold rounded-lg transition-colors"
                          title={tr("Supprimer définitivement ce compte professionnel et toutes ses données")}
                        >
                          {tr("🗑️ Supprimer définitivement")}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ========== ANNONCES ========== */}
          {adminSection === "annonces" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-3">
                <h2 className="text-xl font-bold text-gray-800">{tr("📢 Toutes les annonces (")}{publications.length})</h2>
                <button onClick={loadPublications} className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 text-sm">{tr("Actualiser")}</button>
              </div>

              {publicationsLoading ? (
                <div className="text-center py-12 text-gray-500">{tr("Chargement des annonces...")}</div>
              ) : publications.length === 0 ? (
                <div className="text-center py-12 text-gray-500">{tr("Aucune annonce trouvée")}</div>
              ) : (
                <div className="space-y-3">
                  {publications.map((pub) => (
                    <div key={pub.id} className="bg-white border border-gray-200 rounded-xl p-4 hover:shadow-md transition-shadow">
                      <div className="flex items-start justify-between gap-3 flex-wrap">
                        <div className="min-w-0 flex-[1_1_200px] break-words">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-gray-900">{pub.titre}</span>
                            <span className="px-2 py-0.5 text-xs font-medium rounded-full bg-indigo-100 text-indigo-700">{pub.type}</span>
                            {!pub.is_active && (
                              <span className="px-2 py-0.5 text-xs font-medium rounded-full bg-gray-100 text-gray-500">{tr("Inactive")}</span>
                            )}
                          </div>
                          <div className="text-sm text-gray-600 mt-1">{pub.contenu}</div>
                          <div className="text-xs text-gray-400 mt-2">
                            {pub.pro_name} · {pub.pro_type} {pub.pro_city ? `· ${pub.pro_city}` : ""}
                          </div>
                        </div>
                        {pub.prix && (
                          <span className="text-sm font-semibold text-emerald-700 whitespace-nowrap">{pub.prix}</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ========== PUBLICATIONS ÉCHANGE (gérer/supprimer, tous secteurs) ========== */}
          {adminSection === "echange-produits" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-3">
                <h2 className="text-xl font-bold text-gray-800">{tr("🔄 Publications Échange (")}{exchangeProducts.length})</h2>
                <button onClick={loadExchangeProducts} className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 text-sm">{tr("Actualiser")}</button>
              </div>

              {/* Trier par secteur + rechercher par nom */}
              <div className="flex gap-2 flex-wrap">
                {[{ id: "tous", label: "Tous", icone: "🔄" }, ...SECTEURS_ECHANGE_ADMIN].map(sec => {
                  const n = sec.id === "tous" ? exchangeProducts.length : exchangeProducts.filter(p => p.category === sec.id).length;
                  const actif = echangeFiltreSecteur === sec.id;
                  return (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() => setEchangeFiltreSecteur(sec.id)}
                      className={`px-3 py-1.5 rounded-full text-sm font-semibold border transition-colors ${actif ? "bg-cyan-600 text-white border-cyan-600" : "bg-white text-gray-700 border-gray-200 hover:border-gray-400"}`}
                    >
                      {sec.icone} {tr(sec.label)} ({n})
                    </button>
                  );
                })}
              </div>
              <input
                type="search"
                value={echangeRecherche}
                onChange={e => setEchangeRecherche(e.target.value)}
                placeholder={tr("Rechercher un produit (riz, fonio, valise…)")}
                className="w-full px-4 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-cyan-200"
              />

              {(() => {
                const q = echangeRecherche.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
                const liste = exchangeProducts.filter(p =>
                  (echangeFiltreSecteur === "tous" || p.category === echangeFiltreSecteur) &&
                  (!q || [p.title, p.subcategory, p.description].join(" ").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").includes(q))
                );
                if (exchangeProductsLoading) return <div className="text-center py-12 text-gray-500">{tr("Chargement des publications...")}</div>;
                if (liste.length === 0) return <div className="text-center py-12 text-gray-500">{tr("Aucune publication trouvée")}</div>;
                return (
                  <div className="space-y-3">
                    {liste.map((p) => {
                      const image = p.images?.[0];
                      const imageUrl = image ? (/^(https?:|data:)/.test(image) ? image : `${API_BASE}${image.startsWith("/") ? "" : "/"}${image}`) : null;
                      return (
                        <div key={p.id} className="bg-white border border-gray-200 rounded-xl p-4 hover:shadow-md transition-shadow">
                          <div className="flex items-start gap-3">
                            <div className="w-16 h-16 shrink-0 rounded-lg bg-gray-100 overflow-hidden flex items-center justify-center text-2xl">
                              {imageUrl ? <img src={imageUrl} alt="" className="w-full h-full object-cover" /> : "📦"}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-semibold text-gray-900">{p.title}</span>
                                {p.subcategory && <span className="text-xs text-gray-500">{p.subcategory}</span>}
                              </div>
                              <div className="text-sm text-gray-600 mt-1 line-clamp-2">{p.description}</div>
                              <div className="text-xs text-gray-400 mt-1">
                                {p.numeroH || p.createdBy}{p.location ? ` · ${p.location}` : ""}
                              </div>
                              <div className="text-sm font-semibold text-emerald-700 mt-1">
                                {Number(p.price || 0).toLocaleString()} {p.currency}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 flex-wrap mt-3">
                            <label className="text-xs font-semibold text-gray-600" htmlFor={`secteur-${p.id}`}>{tr("Secteur :")}</label>
                            <select
                              id={`secteur-${p.id}`}
                              value={p.category || ""}
                              disabled={echangeDeplacement === p.id}
                              onChange={e => {
                                const nouveau = e.target.value;
                                if (nouveau && nouveau !== p.category) void deplacerProduitEchange(p.id, nouveau);
                              }}
                              className="px-2 py-1.5 border border-gray-300 rounded-lg text-sm bg-white disabled:opacity-50"
                            >
                              {!SECTEURS_ECHANGE_ADMIN.some(sec => sec.id === p.category) && (
                                <option value={p.category || ""}>{p.category || "—"}</option>
                              )}
                              {SECTEURS_ECHANGE_ADMIN.map(sec => (
                                <option key={sec.id} value={sec.id}>{sec.icone} {tr(sec.label)}</option>
                              ))}
                            </select>
                            {echangeDeplacement === p.id && <span className="text-xs text-gray-500">{tr("Enregistrement…")}</span>}
                            <button
                              onClick={() => deleteExchangeProduct(p.id)}
                              className="ml-auto px-3 py-1.5 bg-red-600 text-white rounded-lg hover:bg-red-700 text-sm font-semibold"
                            >
                              {tr("🗑️ Supprimer")}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          )}

          {/* ========== COMMANDES : tout, sans limite ========== */}
          {adminSection === "commandes" && (
            <div className="space-y-6">
              <h2 className="text-xl font-bold text-gray-800">{tr("🛒 Commandes et demandes")}</h2>
              <CommandesRecues tout toujoursVisible />
              <MessagesTousLesSites />
            </div>
          )}

          {/* ========== SERVICES (G7 uniquement) ========== */}
          {adminSection === "services" && isSuperAdmin7(userData) && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-bold text-gray-800">{tr("🌐 Espaces des professionnels")}</h2>
                <p className="text-sm text-gray-500 mt-1">{tr("Ce que chaque professionnel voit dans son espace — onglets, statistiques, actions disponibles.")}</p>
              </div>

              <div className="bg-white rounded-2xl border border-gray-200 p-4">
                <h3 className="font-bold text-gray-900">{tr("📅 Comptes Rendez-vous + Visibilité (")}{allPros.filter(p => isFormuleRdv(p)).length})</h3>
                <div className="mt-3 space-y-2">
                  {allPros.filter(p => isFormuleRdv(p)).length === 0 && <p className="text-sm text-gray-500">{tr("Aucun compte en formule Rendez-vous.")}</p>}
                  {allPros.filter(p => isFormuleRdv(p)).map(pro => (
                    <button key={pro.id} type="button" onClick={() => navigate(`/espace-pro/${pro.id}`)}
                      className="w-full flex flex-wrap items-center gap-3 p-3 rounded-xl border border-gray-100 bg-gray-50 hover:bg-gray-100 text-left">
                      <span className="text-2xl">{typeLabels[pro.type]?.icon || "📄"}</span>
                      <span className="flex-1 min-w-[9rem]">
                        <span className="block font-semibold text-gray-900 break-words">{pro.name}</span>
                        <span className="block text-xs text-gray-500 break-words">{typeLabels[pro.type]?.label || pro.type} • {pro.city || "?"} • <span className="whitespace-nowrap">{pro.phone || ""}</span></span>
                      </span>
                      <span className={`flex-shrink-0 text-[11px] px-2 py-0.5 rounded-full font-semibold ${pro.status === "approved" ? "bg-green-100 text-green-700" : pro.status === "pending" ? "bg-orange-100 text-orange-700" : "bg-gray-200 text-gray-600"}`}>
                        {pro.status === "approved" ? tr("Validé") : pro.status === "pending" ? tr("En attente") : pro.status}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {[
                {
                  icon: "🏥", label: "Santé", subtitle: "Cliniques · Hôpitaux · Médecins",
                  from: "from-emerald-600", to: "to-teal-600", bg: "bg-emerald-50", border: "border-emerald-200",
                  sampleService: "Consultation générale", sampleType: "Rendez-vous écrit",
                  stats: [{ l: "Total RDV", v: "12", c: "text-gray-700" }, { l: "En attente", v: "3", c: "text-orange-500" }, { l: "Acceptés", v: "8", c: "text-green-600" }, { l: "Refusés", v: "1", c: "text-red-500" }],
                },
                {
                  icon: "🛡️", label: "Sécurité", subtitle: "Agences · Gardes · Protection",
                  from: "from-slate-600", to: "to-gray-700", bg: "bg-slate-50", border: "border-slate-200",
                  sampleService: "Gardiennage de locaux", sampleType: "Demande de service",
                  stats: [{ l: "Total", v: "7", c: "text-gray-700" }, { l: "En attente", v: "2", c: "text-orange-500" }, { l: "Acceptés", v: "4", c: "text-green-600" }, { l: "Refusés", v: "1", c: "text-red-500" }],
                },
                {
                  icon: "🎓", label: "Éducation", subtitle: "Écoles · Professeurs · Entreprises",
                  from: "from-amber-500", to: "to-orange-500", bg: "bg-amber-50", border: "border-amber-200",
                  sampleService: "Cours de mathématiques", sampleType: "Rendez-vous écrit",
                  stats: [{ l: "Total", v: "20", c: "text-gray-700" }, { l: "En attente", v: "5", c: "text-orange-500" }, { l: "Acceptés", v: "14", c: "text-green-600" }, { l: "Refusés", v: "1", c: "text-red-500" }],
                },
                {
                  icon: "🔬", label: "Science", subtitle: "Chercheurs · Scientifiques · Labos",
                  from: "from-indigo-600", to: "to-violet-600", bg: "bg-indigo-50", border: "border-indigo-200",
                  sampleService: "Consultation scientifique", sampleType: "Rendez-vous écrit",
                  stats: [{ l: "Total", v: "5", c: "text-gray-700" }, { l: "En attente", v: "1", c: "text-orange-500" }, { l: "Acceptés", v: "4", c: "text-green-600" }, { l: "Refusés", v: "0", c: "text-red-500" }],
                },
                {
                  icon: "🤝", label: "Solidarité et ONG", subtitle: "ONG · Associations · Aide humanitaire · Zakat",
                  from: "from-rose-500", to: "to-pink-600", bg: "bg-rose-50", border: "border-rose-200",
                  sampleService: "Demande d'aide alimentaire", sampleType: "Demande de soutien",
                  stats: [{ l: "Total", v: "9", c: "text-gray-700" }, { l: "En attente", v: "2", c: "text-orange-500" }, { l: "Acceptés", v: "6", c: "text-green-600" }, { l: "Refusés", v: "1", c: "text-red-500" }],
                },
                {
                  icon: "📦", label: "Fournisseurs et grossistes", subtitle: "Grossistes · Importateurs · Distributeurs",
                  from: "from-cyan-600", to: "to-blue-600", bg: "bg-cyan-50", border: "border-cyan-200",
                  sampleService: "Commande en gros de riz", sampleType: "Demande d'approvisionnement",
                  stats: [{ l: "Total", v: "15", c: "text-gray-700" }, { l: "En attente", v: "4", c: "text-orange-500" }, { l: "Acceptés", v: "10", c: "text-green-600" }, { l: "Refusés", v: "1", c: "text-red-500" }],
                },
                {
                  icon: "🍽️", label: "Restauration", subtitle: "Restaurants · Cafés · Fast-food · Traiteurs",
                  from: "from-orange-500", to: "to-red-500", bg: "bg-orange-50", border: "border-orange-200",
                  sampleService: "Réservation de table pour 4 personnes", sampleType: "Demande de réservation",
                  stats: [{ l: "Total", v: "11", c: "text-gray-700" }, { l: "En attente", v: "3", c: "text-orange-500" }, { l: "Acceptés", v: "7", c: "text-green-600" }, { l: "Refusés", v: "1", c: "text-red-500" }],
                },
                {
                  icon: "🛒", label: "Vendeurs et commerce", subtitle: "Boutiques · Marchands · Marchés · Épiceries",
                  from: "from-yellow-500", to: "to-amber-600", bg: "bg-yellow-50", border: "border-yellow-200",
                  sampleService: "Achat de vêtements au marché", sampleType: "Demande commerciale",
                  stats: [{ l: "Total", v: "18", c: "text-gray-700" }, { l: "En attente", v: "5", c: "text-orange-500" }, { l: "Acceptés", v: "12", c: "text-green-600" }, { l: "Refusés", v: "1", c: "text-red-500" }],
                },
                {
                  icon: "🚗", label: "Transport & Livraison", subtitle: "Taxis · Motos · Camions · Livraison à domicile",
                  from: "from-blue-500", to: "to-indigo-500", bg: "bg-blue-50", border: "border-blue-200",
                  sampleService: "Course taxi Kaloum → Ratoma", sampleType: "Demande de course",
                  stats: [{ l: "Total", v: "22", c: "text-gray-700" }, { l: "En attente", v: "6", c: "text-orange-500" }, { l: "Acceptés", v: "15", c: "text-green-600" }, { l: "Refusés", v: "1", c: "text-red-500" }],
                },
                {
                  icon: "💈", label: "Beauté & Bien-être", subtitle: "Salons · Coiffeurs · Spas · Instituts",
                  from: "from-fuchsia-500", to: "to-purple-500", bg: "bg-fuchsia-50", border: "border-fuchsia-200",
                  sampleService: "Coiffure et soin visage", sampleType: "Prise de rendez-vous",
                  stats: [{ l: "Total", v: "8", c: "text-gray-700" }, { l: "En attente", v: "2", c: "text-orange-500" }, { l: "Acceptés", v: "5", c: "text-green-600" }, { l: "Refusés", v: "1", c: "text-red-500" }],
                },
                {
                  icon: "⚖️", label: "Juridique", subtitle: "Avocats · Cabinets de conseil juridique",
                  from: "from-red-900", to: "to-amber-700", bg: "bg-red-50", border: "border-red-200",
                  sampleService: "Consultation pour un litige foncier", sampleType: "Rendez-vous de consultation",
                  stats: [{ l: "Total", v: "6", c: "text-gray-700" }, { l: "En attente", v: "2", c: "text-orange-500" }, { l: "Acceptés", v: "4", c: "text-green-600" }, { l: "Refusés", v: "0", c: "text-red-500" }],
                },
                {
                  icon: "🔧", label: "Artisanat & Services", subtitle: "Plombiers · Électriciens · Menuisiers · Soudeurs",
                  from: "from-stone-500", to: "to-zinc-600", bg: "bg-stone-50", border: "border-stone-200",
                  sampleService: "Réparation fuite d'eau urgente", sampleType: "Demande d'intervention",
                  stats: [{ l: "Total", v: "13", c: "text-gray-700" }, { l: "En attente", v: "4", c: "text-orange-500" }, { l: "Acceptés", v: "8", c: "text-green-600" }, { l: "Refusés", v: "1", c: "text-red-500" }],
                },
                {
                  icon: "🏘️", label: "Immobilier & Location", subtitle: "Agents immobiliers · Démarcheurs · Locations · Ventes",
                  from: "from-lime-600", to: "to-green-600", bg: "bg-lime-50", border: "border-lime-200",
                  sampleService: "Location appartement F4 Conakry", sampleType: "Demande de visite",
                  stats: [{ l: "Total", v: "6", c: "text-gray-700" }, { l: "En attente", v: "1", c: "text-orange-500" }, { l: "Acceptés", v: "4", c: "text-green-600" }, { l: "Refusés", v: "1", c: "text-red-500" }],
                },
                {
                  icon: "📰", label: "Journalisme et médias", subtitle: "Journalistes · Médias · Correspondants",
                  from: "from-gray-600", to: "to-slate-700", bg: "bg-gray-50", border: "border-gray-200",
                  sampleService: "Interview ou reportage communautaire", sampleType: "Demande de contact",
                  stats: [{ l: "Total", v: "4", c: "text-gray-700" }, { l: "En attente", v: "1", c: "text-orange-500" }, { l: "Acceptés", v: "3", c: "text-green-600" }, { l: "Refusés", v: "0", c: "text-red-500" }],
                },
              ].map(svc => (
                <div key={svc.label} className={`border ${svc.border} rounded-2xl overflow-hidden shadow-sm`}>
                  {/* En-tête service */}
                  <div className={`bg-gradient-to-r ${svc.from} ${svc.to} px-5 py-4 flex items-center justify-between`}>
                    <div className="flex items-center gap-3 text-white">
                      <span className="text-4xl">{svc.icon}</span>
                      <div>
                        <h3 className="text-lg font-bold">{tr(svc.label)}</h3>
                        <p className="text-xs opacity-75">{tr(svc.subtitle)}</p>
                      </div>
                    </div>
                    <span className="text-xs text-white/60 italic hidden sm:block">{tr("Espace professionnel")}</span>
                  </div>

                  {/* Statistiques */}
                  <div className={`${svc.bg} px-3 sm:px-5 py-3 grid grid-cols-2 sm:grid-cols-4 gap-3 border-b ${svc.border}`}>
                    {svc.stats.map((s, i) => (
                      <div key={i} className="bg-white rounded-xl p-3 text-center shadow-sm">
                        <div className={`text-2xl font-bold ${s.c}`}>{s.v}</div>
                        <div className="text-xs text-gray-400 mt-0.5">{s.l}</div>
                      </div>
                    ))}
                  </div>

                  {/* Barre d'onglets */}
                  <div className="bg-white border-b border-gray-100 flex overflow-x-auto">
                    {["📋 Demandes", "📜 Historique", "👤 Profil"].map((tab, i) => (
                      <div key={i} className={`px-3 sm:px-5 py-3 whitespace-nowrap text-sm font-medium border-b-2 ${i === 0 ? "border-blue-600 text-blue-600 bg-blue-50/40" : "border-transparent text-gray-400"}`}>
                        {tab}
                      </div>
                    ))}
                  </div>

                  {/* Contenu onglet Demandes — carte exemple */}
                  <div className="bg-white p-5">
                    <div className="border border-gray-200 rounded-xl p-4 bg-gray-50/70">
                      <div className="flex items-start justify-between flex-wrap gap-2 mb-3">
                        <div>
                          <p className="font-semibold text-gray-800 text-sm">{tr("Patient : Exemple Patient")}</p>
                          <p className="text-xs text-gray-500">{tr("NumeroH : H0C1P2R3E4F5 6")}</p>
                          <p className="text-xs text-gray-500 mt-1">{tr("📅 Aujourd'hui à 10 h 00")}</p>
                          <p className="text-xs text-gray-600 mt-0.5">{tr("🩺 Service demandé :")}{" "}<strong>{svc.sampleService}</strong></p>
                          <span className="inline-block mt-1.5 text-xs px-2 py-0.5 bg-blue-100 text-blue-600 rounded-full font-medium">{svc.sampleType}</span>
                        </div>
                        <span className="text-xs px-2.5 py-1 bg-orange-100 text-orange-600 rounded-full font-semibold">{tr("⏳ En attente")}</span>
                      </div>
                      {/* Boutons d'action */}
                      <div className="flex gap-2 flex-wrap">
                        <button type="button" className="px-4 py-2 bg-green-600 text-white rounded-lg text-xs font-semibold cursor-default">{tr("✅ Accepter")}</button>
                        <button type="button" className="px-4 py-2 bg-blue-600 text-white rounded-lg text-xs font-semibold cursor-default">{tr("🎥 Accepter + Vidéo 30s")}</button>
                        <button type="button" className="px-4 py-2 bg-red-100 text-red-600 border border-red-200 rounded-lg text-xs font-semibold cursor-default">{tr("❌ Refuser")}</button>
                      </div>
                    </div>
                    <p className="text-xs text-gray-400 text-center mt-3 italic">
                      {tr("Aperçu — les vraies demandes apparaissent ici quand des clients contactent ce service")}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* ========== GESTION INTERNE — exemples de chaque type (super-admin uniquement) ========== */}
          {adminSection === "gestion-interne" && isSuperAdmin7(userData) && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-bold text-gray-800">{tr("🔧 Exemples de gestion interne")}</h2>
                <p className="text-sm text-gray-500 mt-1">{tr("Un espace fonctionnel complet par type d'établissement — identique à ce que voit un professionnel client, pour vérifier que chaque gestion marche.")}</p>
              </div>

              <div className="bg-white rounded-2xl border border-gray-200 p-4">
                <h3 className="font-bold text-gray-900">{tr("🔧 Comptes gestion interne (")}{allPros.filter(p => !isFormuleRdv(p)).length})</h3>
                <div className="mt-3 space-y-2">
                  {allPros.filter(p => !isFormuleRdv(p)).length === 0 && <p className="text-sm text-gray-500">{tr("Aucun compte en gestion interne.")}</p>}
                  {allPros.filter(p => !isFormuleRdv(p)).map(pro => (
                    <button key={pro.id} type="button" onClick={() => navigate(`/espace-pro/${pro.id}`)}
                      className="w-full flex flex-wrap items-center gap-3 p-3 rounded-xl border border-gray-100 bg-gray-50 hover:bg-gray-100 text-left">
                      <span className="text-2xl">{typeLabels[pro.type]?.icon || "📄"}</span>
                      <span className="flex-1 min-w-[9rem]">
                        <span className="block font-semibold text-gray-900 break-words">{pro.name}</span>
                        <span className="block text-xs text-gray-500 break-words">{typeLabels[pro.type]?.label || pro.type} • {pro.city || "?"} • <span className="whitespace-nowrap">{pro.phone || ""}</span></span>
                      </span>
                      <span className={`flex-shrink-0 text-[11px] px-2 py-0.5 rounded-full font-semibold ${pro.status === "approved" ? "bg-green-100 text-green-700" : pro.status === "pending" ? "bg-orange-100 text-orange-700" : "bg-gray-200 text-gray-600"}`}>
                        {pro.status === "approved" ? tr("Validé") : pro.status === "pending" ? tr("En attente") : pro.status}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                  {/* Référence Clinique */}
                  <div className="border border-emerald-200 rounded-2xl overflow-hidden shadow-sm">
                    <div className="bg-gradient-to-r from-emerald-600 to-teal-600 px-5 py-4 flex items-center gap-3">
                      <span className="text-4xl">🏥</span>
                      <div className="text-white">
                        <h3 className="font-bold text-base">{tr("Clinique Référence Admin")}</h3>
                        <p className="text-xs opacity-75">{tr("Code : DEMO-REF-CLIN")}</p>
                      </div>
                    </div>
                    <div className="bg-emerald-50 px-5 py-3 text-sm text-emerald-800 border-b border-emerald-100">
                      {tr("Patients · Personnel · RDV · Ordonnances · Dossiers · Paiements")}
                    </div>
                    <div className="bg-white p-4">
                      <p className="text-xs text-gray-500 mb-3">{tr("Espace complet, identique à ce que voit un professionnel client.")}</p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          onClick={() => navigate("/gestion-clinique/DEMO-REF-CLIN")}
                          className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-semibold text-sm transition-colors"
                        >
                          {tr("Gestion interne →")}
                        </button>
                        <button
                          onClick={() => navigate("/clinique/DEMO-REF-CLIN")}
                          className="flex-1 py-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl font-semibold text-sm transition-colors"
                        >
                          {tr("Vitrine publique →")}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Référence École */}
                  <div className="border border-amber-200 rounded-2xl overflow-hidden shadow-sm">
                    <div className="bg-gradient-to-r from-amber-500 to-orange-500 px-5 py-4 flex items-center gap-3">
                      <span className="text-4xl">🎓</span>
                      <div className="text-white">
                        <h3 className="font-bold text-base">{tr("École Référence Admin")}</h3>
                        <p className="text-xs opacity-75">{tr("Code : DEMO-REF-ECO")}</p>
                      </div>
                    </div>
                    <div className="bg-amber-50 px-5 py-3 text-sm text-amber-800 border-b border-amber-100">
                      {tr("Élèves · Personnel · Classes · Présences · Notes · Frais scolaires")}
                    </div>
                    <div className="bg-white p-4">
                      <p className="text-xs text-gray-500 mb-3">{tr("Espace complet, identique à ce que voit un professionnel client.")}</p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          onClick={() => navigate("/gestion-ecole/DEMO-REF-ECO")}
                          className="flex-1 py-2.5 bg-amber-500 hover:bg-amber-600 text-white rounded-xl font-semibold text-sm transition-colors"
                        >
                          {tr("Gestion interne →")}
                        </button>
                        <button
                          onClick={() => navigate("/ecole/DEMO-REF-ECO")}
                          className="flex-1 py-2.5 bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 rounded-xl font-semibold text-sm transition-colors"
                        >
                          {tr("Vitrine publique →")}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Référence Mosquée */}
                  <div className="border border-green-200 rounded-2xl overflow-hidden shadow-sm">
                    <div className="bg-gradient-to-r from-green-700 to-emerald-600 px-5 py-4 flex items-center gap-3">
                      <span className="text-4xl">🕌</span>
                      <div className="text-white">
                        <h3 className="font-bold text-base">{tr("Mosquée Référence Admin")}</h3>
                        <p className="text-xs opacity-75">{tr("Code : DEMO-REF-MSQ")}</p>
                      </div>
                    </div>
                    <div className="bg-green-50 px-5 py-3 text-sm text-green-800 border-b border-green-100">
                      {tr("Fidèles · Prières · Annonces · Dons · Imams · Événements")}
                    </div>
                    <div className="bg-white p-4">
                      <p className="text-xs text-gray-500 mb-3">{tr("Espace complet, identique à ce que voit un professionnel client.")}</p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          onClick={() => navigate("/gestion-mosquee/DEMO-REF-MSQ")}
                          className="flex-1 py-2.5 bg-green-700 hover:bg-green-800 text-white rounded-xl font-semibold text-sm transition-colors"
                        >
                          {tr("Gestion interne →")}
                        </button>
                        <button
                          onClick={() => navigate("/mosquee/DEMO-REF-MSQ")}
                          className="flex-1 py-2.5 bg-green-50 hover:bg-green-100 text-green-700 border border-green-200 rounded-xl font-semibold text-sm transition-colors"
                        >
                          {tr("Vitrine publique →")}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Référence Commerce */}
                  <div className="border border-orange-200 rounded-2xl overflow-hidden shadow-sm">
                    <div className="bg-gradient-to-r from-orange-500 to-yellow-500 px-5 py-4 flex items-center gap-3">
                      <span className="text-4xl">🏪</span>
                      <div className="text-white">
                        <h3 className="font-bold text-base">{tr("Commerce Référence Admin")}</h3>
                        <p className="text-xs opacity-75">{tr("Code : DEMO-REF-COM")}</p>
                      </div>
                    </div>
                    <div className="bg-orange-50 px-5 py-3 text-sm text-orange-800 border-b border-orange-100">
                      {tr("Stock · Ventes · Clients · Caisse · Crédits · Fournisseurs")}
                    </div>
                    <div className="bg-white p-4">
                      <p className="text-xs text-gray-500 mb-3">{tr("Espace complet, identique à ce que voit un professionnel client.")}</p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          onClick={() => navigate("/gestion-commerce/DEMO-REF-COM")}
                          className="flex-1 py-2.5 bg-orange-500 hover:bg-orange-600 text-white rounded-xl font-semibold text-sm transition-colors"
                        >
                          {tr("Gestion interne →")}
                        </button>
                        <button
                          onClick={() => navigate("/commerce/DEMO-REF-COM")}
                          className="flex-1 py-2.5 bg-orange-50 hover:bg-orange-100 text-orange-700 border border-orange-200 rounded-xl font-semibold text-sm transition-colors"
                        >
                          {tr("Vitrine publique →")}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Référence Entreprise */}
                  <div className="border border-indigo-200 rounded-2xl overflow-hidden shadow-sm">
                    <div className="bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-4 flex items-center gap-3">
                      <span className="text-4xl">🏢</span>
                      <div className="text-white">
                        <h3 className="font-bold text-base">{tr("Entreprise Référence Admin")}</h3>
                        <p className="text-xs opacity-75">{tr("Code : DEMO-REF-ENT")}</p>
                      </div>
                    </div>
                    <div className="bg-indigo-50 px-5 py-3 text-sm text-indigo-800 border-b border-indigo-100">
                      {tr("Activité · Produits · Équipe · Clients · Facturation · Rapports")}
                    </div>
                    <div className="bg-white p-4">
                      <p className="text-xs text-gray-500 mb-3">{tr("Espace complet, identique à ce que voit un professionnel client.")}</p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          onClick={() => navigate("/gestion-entreprise/DEMO-REF-ENT")}
                          className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-semibold text-sm transition-colors"
                        >
                          {tr("Gestion interne →")}
                        </button>
                        <button
                          onClick={() => navigate("/entreprise/DEMO-REF-ENT")}
                          className="flex-1 py-2.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl font-semibold text-sm transition-colors"
                        >
                          {tr("Vitrine publique →")}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Référence Réseau Imam */}
                  <div className="border border-violet-200 rounded-2xl overflow-hidden shadow-sm">
                    <div className="bg-gradient-to-r from-violet-700 to-purple-700 px-5 py-4 flex items-center gap-3">
                      <span className="text-4xl">🕋</span>
                      <div className="text-white">
                        <h3 className="font-bold text-base">{tr("Réseau Imam Référence Admin")}</h3>
                        <p className="text-xs opacity-75">{tr("Code : DEMO-REF-IMAM")}</p>
                      </div>
                    </div>
                    <div className="bg-violet-50 px-5 py-3 text-sm text-violet-800 border-b border-violet-100">
                      {tr("Imams · Prédications · Mosquées partenaires · Annonces")}
                    </div>
                    <div className="bg-white p-4">
                      <p className="text-xs text-gray-500 mb-3">{tr("Espace complet, identique à ce que voit un professionnel client.")}</p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          onClick={() => navigate("/gestion-imam/DEMO-REF-IMAM")}
                          className="flex-1 py-2.5 bg-violet-700 hover:bg-violet-800 text-white rounded-xl font-semibold text-sm transition-colors"
                        >
                          {tr("Gestion interne →")}
                        </button>
                        <button
                          onClick={() => navigate("/imam/DEMO-REF-IMAM")}
                          className="flex-1 py-2.5 bg-violet-50 hover:bg-violet-100 text-violet-700 border border-violet-200 rounded-xl font-semibold text-sm transition-colors"
                        >
                          {tr("Vitrine publique →")}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Référence ONG */}
                  <div className="border border-rose-200 rounded-2xl overflow-hidden shadow-sm">
                    <div className="bg-gradient-to-r from-rose-700 to-pink-600 px-5 py-4 flex items-center gap-3">
                      <span className="text-4xl">🤝</span>
                      <div className="text-white">
                        <h3 className="font-bold text-base">{tr("ONG Référence Admin")}</h3>
                        <p className="text-xs opacity-75">{tr("Code : DEMO-REF-NGO")}</p>
                      </div>
                    </div>
                    <div className="bg-rose-50 px-5 py-3 text-sm text-rose-800 border-b border-rose-100">
                      {tr("Bénévoles · Projets solidaires · Collectes · Annonces")}
                    </div>
                    <div className="bg-white p-4">
                      <p className="text-xs text-gray-500 mb-3">{tr("Espace complet, identique à ce que voit un professionnel client.")}</p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          onClick={() => navigate("/gestion-ngo/DEMO-REF-NGO")}
                          className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-semibold text-sm transition-colors"
                        >
                          {tr("Gestion interne →")}
                        </button>
                        <button
                          onClick={() => navigate("/ngo/DEMO-REF-NGO")}
                          className="flex-1 py-2.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl font-semibold text-sm transition-colors"
                        >
                          {tr("Vitrine publique →")}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Référence Journalistes */}
                  <div className="border border-red-200 rounded-2xl overflow-hidden shadow-sm">
                    <div className="bg-gradient-to-r from-red-700 to-red-600 px-5 py-4 flex items-center gap-3">
                      <span className="text-4xl">📰</span>
                      <div className="text-white">
                        <h3 className="font-bold text-base">{tr("Journalistes Référence Admin")}</h3>
                        <p className="text-xs opacity-75">{tr("Code : DEMO-REF-JOUR")}</p>
                      </div>
                    </div>
                    <div className="bg-red-50 px-5 py-3 text-sm text-red-800 border-b border-red-100">
                      {tr("Journalistes · Articles · Abonnés · Annonces")}
                    </div>
                    <div className="bg-white p-4">
                      <p className="text-xs text-gray-500 mb-3">{tr("Espace complet, identique à ce que voit un professionnel client.")}</p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          onClick={() => navigate("/gestion-journaliste/DEMO-REF-JOUR")}
                          className="flex-1 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-xl font-semibold text-sm transition-colors"
                        >
                          {tr("Gestion interne →")}
                        </button>
                        <button
                          onClick={() => navigate("/journaliste/DEMO-REF-JOUR")}
                          className="flex-1 py-2.5 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 rounded-xl font-semibold text-sm transition-colors"
                        >
                          {tr("Vitrine publique →")}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Référence Scientifiques */}
                  <div className="border border-indigo-200 rounded-2xl overflow-hidden shadow-sm">
                    <div className="bg-gradient-to-r from-indigo-800 to-indigo-600 px-5 py-4 flex items-center gap-3">
                      <span className="text-4xl">🔬</span>
                      <div className="text-white">
                        <h3 className="font-bold text-base">{tr("Scientifiques Référence Admin")}</h3>
                        <p className="text-xs opacity-75">{tr("Code : DEMO-REF-SCIEN")}</p>
                      </div>
                    </div>
                    <div className="bg-indigo-50 px-5 py-3 text-sm text-indigo-800 border-b border-indigo-100">
                      {tr("Chercheurs · Publications · Projets scientifiques · Annonces")}
                    </div>
                    <div className="bg-white p-4">
                      <p className="text-xs text-gray-500 mb-3">{tr("Espace complet, identique à ce que voit un professionnel client.")}</p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          onClick={() => navigate("/gestion-scientifique/DEMO-REF-SCIEN")}
                          className="flex-1 py-2.5 bg-indigo-700 hover:bg-indigo-800 text-white rounded-xl font-semibold text-sm transition-colors"
                        >
                          {tr("Gestion interne →")}
                        </button>
                        <button
                          onClick={() => navigate("/scientifique/DEMO-REF-SCIEN")}
                          className="flex-1 py-2.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl font-semibold text-sm transition-colors"
                        >
                          {tr("Vitrine publique →")}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Référence Fournisseurs */}
                  <div className="border border-cyan-200 rounded-2xl overflow-hidden shadow-sm">
                    <div className="bg-gradient-to-r from-cyan-700 to-cyan-500 px-5 py-4 flex items-center gap-3">
                      <span className="text-4xl">🚚</span>
                      <div className="text-white">
                        <h3 className="font-bold text-base">{tr("Fournisseurs Référence Admin")}</h3>
                        <p className="text-xs opacity-75">{tr("Code : DEMO-REF-FOUR")}</p>
                      </div>
                    </div>
                    <div className="bg-cyan-50 px-5 py-3 text-sm text-cyan-800 border-b border-cyan-100">
                      {tr("Produits · Clients / Revendeurs · Commandes · Annonces")}
                    </div>
                    <div className="bg-white p-4">
                      <p className="text-xs text-gray-500 mb-3">{tr("Espace complet, identique à ce que voit un professionnel client.")}</p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          onClick={() => navigate("/gestion-fournisseur/DEMO-REF-FOUR")}
                          className="flex-1 py-2.5 bg-cyan-700 hover:bg-cyan-800 text-white rounded-xl font-semibold text-sm transition-colors"
                        >
                          {tr("Gestion interne →")}
                        </button>
                        <button
                          onClick={() => navigate("/fournisseur/DEMO-REF-FOUR")}
                          className="flex-1 py-2.5 bg-cyan-50 hover:bg-cyan-100 text-cyan-700 border border-cyan-200 rounded-xl font-semibold text-sm transition-colors"
                        >
                          {tr("Vitrine publique →")}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Référence Sécurité */}
                  <div className="border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
                    <div className="bg-gradient-to-r from-slate-700 to-slate-500 px-5 py-4 flex items-center gap-3">
                      <span className="text-4xl">🛡️</span>
                      <div className="text-white">
                        <h3 className="font-bold text-base">{tr("Sécurité Référence Admin")}</h3>
                        <p className="text-xs opacity-75">{tr("Code : DEMO-REF-SECU")}</p>
                      </div>
                    </div>
                    <div className="bg-slate-50 px-5 py-3 text-sm text-slate-700 border-b border-slate-200">
                      {tr("Agents · Missions · Clients · Annonces sécurité")}
                    </div>
                    <div className="bg-white p-4">
                      <p className="text-xs text-gray-500 mb-3">{tr("Espace complet, identique à ce que voit un professionnel client.")}</p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          onClick={() => navigate("/gestion-securite/DEMO-REF-SECU")}
                          className="flex-1 py-2.5 bg-slate-600 hover:bg-slate-700 text-white rounded-xl font-semibold text-sm transition-colors"
                        >
                          {tr("Gestion interne →")}
                        </button>
                        <button
                          onClick={() => navigate("/securite/DEMO-REF-SECU")}
                          className="flex-1 py-2.5 bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl font-semibold text-sm transition-colors"
                        >
                          {tr("Vitrine publique →")}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Référence Transport */}
                  <div className="border border-blue-200 rounded-2xl overflow-hidden shadow-sm">
                    <div className="bg-gradient-to-r from-blue-800 to-blue-600 px-5 py-4 flex items-center gap-3">
                      <span className="text-4xl">🚌</span>
                      <div className="text-white">
                        <h3 className="font-bold text-base">{tr("Transport Référence Admin")}</h3>
                        <p className="text-xs opacity-75">{tr("Code : DEMO-REF-TRANS")}</p>
                      </div>
                    </div>
                    <div className="bg-blue-50 px-5 py-3 text-sm text-blue-900 border-b border-blue-100">
                      {tr("Véhicules · Chauffeurs · Trajets · Réservations · Annonces")}
                    </div>
                    <div className="bg-white p-4">
                      <p className="text-xs text-gray-500 mb-3">{tr("Espace complet, identique à ce que voit un professionnel client.")}</p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          onClick={() => navigate("/gestion-transport/DEMO-REF-TRANS")}
                          className="flex-1 py-2.5 bg-blue-700 hover:bg-blue-800 text-white rounded-xl font-semibold text-sm transition-colors"
                        >
                          {tr("Gestion interne →")}
                        </button>
                        <button
                          onClick={() => navigate("/transport/DEMO-REF-TRANS")}
                          className="flex-1 py-2.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-xl font-semibold text-sm transition-colors"
                        >
                          {tr("Vitrine publique →")}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Référence Juridique (avocats, conseil juridique) — remplie d'exemples */}
                  <div className="border border-red-200 rounded-2xl overflow-hidden shadow-sm">
                    <div className="bg-gradient-to-r from-red-900 to-amber-700 px-5 py-4 flex items-center gap-3">
                      <span className="text-4xl">⚖️</span>
                      <div className="text-white">
                        <h3 className="font-bold text-base">{tr("Cabinet juridique Référence Admin")}</h3>
                        <p className="text-xs opacity-75">{tr("Code : DEMO-REF-JURI")}</p>
                      </div>
                    </div>
                    <div className="bg-red-50 px-5 py-3 text-sm text-red-900 border-b border-red-100">
                      {tr("Dossiers · Rendez-vous · Clients · Prestations · Équipe · Annonces")}
                    </div>
                    <div className="bg-white p-4">
                      <p className="text-xs text-gray-500 mb-3">{tr("Rempli d'exemples (dossiers, rendez-vous, clients, équipe) pour voir la gestion et le site d'un cabinet avec des données.")}</p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          onClick={() => navigate("/gestion-juridique/DEMO-REF-JURI")}
                          className="flex-1 py-2.5 bg-red-900 hover:bg-red-950 text-white rounded-xl font-semibold text-sm transition-colors"
                        >
                          {tr("Gestion interne →")}
                        </button>
                        <button
                          onClick={() => navigate("/juridique-vitrine/DEMO-REF-JURI")}
                          className="flex-1 py-2.5 bg-red-50 hover:bg-red-100 text-red-900 border border-red-200 rounded-xl font-semibold text-sm transition-colors"
                        >
                          {tr("Vitrine publique →")}
                        </button>
                      </div>
                    </div>
                  </div>
              </div>
            </div>
          )}

          {/* ========== CHEFS DE QUARTIER, MAIRES… À VALIDER ========== */}
          {adminSection === "deces" && !isSubAdmin0(userData) && <AdminDecesSignales />}
          {adminSection === "responsables" && <AdminResponsables />}
          {adminSection === "activites-bloquees" && <AdminActivitesBloquees />}

          {/* ========== ADMINS DE SECTEURS (super-admin uniquement) ========== */}
          {adminSection === "sector-admins" && (
            <div className="space-y-6">
              <h2 className="text-xl font-bold text-gray-800">{tr("🏛️ Admins de secteurs")}</h2>
              <p className="text-sm text-gray-600">
                {tr("Santé, Éducation, Échanges, Sécurité, Journalisme : ces utilisateurs peuvent uniquement valider ou refuser les inscriptions professionnelles de leur secteur. Seul l'administrateur général peut les ajouter ou les retirer.")}
              </p>
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
                <h3 className="font-semibold text-amber-900 mb-2">{tr("Ajouter un admin de secteur")}</h3>
                <div className="flex flex-wrap gap-3 items-end">
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">{tr("NumeroH de l'utilisateur")}</label>
                    <input
                      type="text"
                      value={sectorAdminNumeroH}
                      onChange={(e) => setSectorAdminNumeroH(e.target.value)}
                      placeholder="Ex: G1C1P1R1E1F1 1"
                      className="px-3 py-2 border border-gray-300 rounded-lg text-sm min-w-[180px]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">{tr("Secteur")}</label>
                    <select
                      value={sectorAdminSector}
                      onChange={(e) =>
                        setSectorAdminSector(
                          e.target
                            .value as
                            | "/sante"
                            | "/education"
                            | "/echange"
                            | "/echange/primaire"
                            | "/echange/secondaire"
                            | "/echange/tertiaire"
                            | "/echange/tertiaire/demarcheurs"
                            | "/securite"
                            | "/juridique"
                            | "/journalisme"
                        )
                      }
                      className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
                    >
                      <option value="/sante">{tr("Santé")}</option>
                      <option value="/education">{tr("Éducation")}</option>
                      <option value="/echange">{tr("Échanges (général)")}</option>
                      <option value="/echange/primaire">{tr("Échanges – Primaire")}</option>
                      <option value="/echange/secondaire">{tr("Échanges – Secondaire")}</option>
                      <option value="/echange/tertiaire">{tr("Échanges – Tertiaire")}</option>
                      <option value="/echange/tertiaire/demarcheurs">{tr("Échanges – Tertiaire (démarcheurs)")}</option>
                      <option value="/securite">{tr("Sécurité")}</option>
                      <option value="/juridique">{tr("Juridique")}</option>
                      <option value="/journalisme">{tr("Journalisme")}</option>
                    </select>
                  </div>
                  <button onClick={handleAddSectorAdmin} className="px-4 py-2 bg-amber-600 text-white rounded-lg hover:bg-amber-700 text-sm font-medium">
                    {tr("Ajouter")}
                  </button>
                </div>
              </div>
              <div>
                <h3 className="font-semibold text-gray-800 mb-2">{tr("Liste des admins de secteurs")}</h3>
                {pageAdminsLoading ? (
                  <p className="text-sm text-gray-500">{tr("Chargement...")}</p>
                ) : pageAdmins.length === 0 ? (
                  <p className="text-sm text-gray-500">{tr("Aucun admin de secteur pour l'instant.")}</p>
                ) : (
                  <ul className="space-y-2">
                    {pageAdmins.map((pa) => {
                      const admin = pa.admin || {};
                      const path = pa.pagePath ?? pa.page_path;
                      const name = pa.pageName ?? pa.page_name ?? path;
                      return (
                        <li key={pa.id} className="flex items-center justify-between gap-4 p-3 bg-gray-50 rounded-lg border border-gray-200">
                          <div>
                            <span className="font-medium text-gray-900">{admin.prenom} {admin.nomFamille}</span>
                            <span className="text-gray-500 text-sm ml-2">({admin.numeroH})</span>
                            <span className="ml-2 px-2 py-0.5 bg-blue-100 text-blue-800 text-xs rounded">{name}</span>
                          </div>
                          <button onClick={() => handleRemoveSectorAdmin(pa.id)} className="px-3 py-1.5 text-sm bg-red-100 text-red-700 rounded-lg hover:bg-red-200">
                            {tr("Retirer")}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          )}

          {/* ========== UTILISATEURS (AdminPanel) ========== */}
          {adminSection === "users" && (
            <div>
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-xl font-bold text-gray-800">{tr("👥 Gestion des utilisateurs")}</h2>
                {isMasterAdmin(userData) && (
                  <span className="inline-flex items-center rounded-full bg-red-100 px-3 py-1 text-sm font-medium text-red-800">{tr("👑 Admin principal")}</span>
                )}
              </div>
              <AdminPanel userData={userData} />
            </div>
          )}

          {/* ========== POINTS GALERIE ========== */}
          {adminSection === "points" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-3">
                <h2 className="text-xl font-bold text-gray-800">{tr("🪙 Gestion des points galerie")}</h2>
              </div>
              <p className="text-sm text-gray-600">
                {tr("Attribuez des points aux familles après réception de leur paiement.")}
                <br />{tr("Tarifs :")}{" "}<strong>{tr("10 000 GNF = 20 pts")}</strong> · <strong>{tr("20 000 GNF = 40 pts")}</strong>{" "}{tr("· 1 point = 1 photo · 2 points = 1 vidéo")}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="bg-gradient-to-br from-indigo-50 to-purple-50 border border-indigo-200 rounded-xl p-5">
                  <div className="flex items-center gap-3 mb-3">
                    <span className="text-3xl">➕</span>
                    <div>
                      <h3 className="font-semibold text-indigo-900">{tr("Attribuer des points")}</h3>
                      <p className="text-xs text-indigo-700">{tr("Après réception d'un paiement")}</p>
                    </div>
                  </div>
                  <button
                    onClick={() => navigate("/admin/points")}
                    className="w-full px-4 py-2.5 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-colors text-sm font-semibold"
                  >
                    {tr("Ouvrir la gestion des points")}
                  </button>
                </div>
                <div className="bg-gradient-to-br from-amber-50 to-yellow-50 border border-amber-200 rounded-xl p-5">
                  <div className="flex items-center gap-3 mb-3">
                    <span className="text-3xl">📋</span>
                    <div>
                      <h3 className="font-semibold text-amber-900">{tr("Historique des transactions")}</h3>
                      <p className="text-xs text-amber-700">{tr("Voir toutes les attributions de points")}</p>
                    </div>
                  </div>
                  <button
                    onClick={() => navigate("/admin/points?tab=history")}
                    className="w-full px-4 py-2.5 bg-amber-600 text-white rounded-lg hover:bg-amber-700 transition-colors text-sm font-semibold"
                  >
                    {tr("Voir l'historique")}
                  </button>
                </div>
              </div>
              <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 text-sm text-blue-800">
                <strong>{tr("Comment ça marche :")}</strong>{" "}{tr("Quand un membre vous contacte pour acheter des points (Orange Money, carte, espèces), notez son NuméroH familial et attribuez-lui les points correspondants. Les points sont débités automatiquement quand il publie au-delà de sa part gratuite.")}
              </div>
            </div>
          )}

          {/* ========== ÉCHECS DES ENVOIS HORS LIGNE ========== */}
          {adminSection === "echecs-synchro" && isSuperAdmin7(userData) && <AdminEchecsSynchro />}

          {/* ========== OUTILS ========== */}
          {adminSection === "tools" && (
            <div className="space-y-4">
              <h2 className="text-xl font-bold text-gray-800">{tr("🔧 Outils d'administration")}</h2>
              <QrMoftal />
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                <button onClick={() => navigate("/admin/badges")} className="bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-xl p-5 text-left transition-colors">
                  <div className="text-2xl mb-2">🎖️</div>
                  <div className="font-semibold text-blue-900">{tr("Badges")}</div>
                  <div className="text-xs text-blue-700">{tr("Créer et assigner des badges aux utilisateurs")}</div>
                </button>
                <button onClick={() => navigate("/admin/logos")} className="bg-purple-50 hover:bg-purple-100 border border-purple-200 rounded-xl p-5 text-left transition-colors">
                  <div className="text-2xl mb-2">🎨</div>
                  <div className="font-semibold text-purple-900">{tr("Logos")}</div>
                  <div className="text-xs text-purple-700">{tr("Créer et assigner des logos professionnels")}</div>
                </button>
                <button onClick={() => navigate("/admin/avis")} className="bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-xl p-5 text-left transition-colors">
                  <div className="text-2xl mb-2">⭐</div>
                  <div className="font-semibold text-amber-900">{tr("Avis clients")}</div>
                  <div className="text-xs text-amber-700">{tr("Lire les avis et retirer ceux qui sont injurieux")}</div>
                </button>
                <button onClick={() => navigate("/admin/moderation")} className="bg-red-50 hover:bg-red-100 border border-red-200 rounded-xl p-5 text-left transition-colors">
                  <div className="text-2xl mb-2">🔍</div>
                  <div className="font-semibold text-red-900">{tr("Contrôle IA")}</div>
                  <div className="text-xs text-red-700">{tr("Détecter et supprimer les images inappropriées (nudité)")}</div>
                </button>
                {!isSubAdmin0(userData) && (
                <>
                <button onClick={() => navigate("/admin/publicites")} className="bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl p-5 text-left transition-colors">
                  <div className="text-2xl mb-2">📣</div>
                  <div className="font-semibold text-emerald-900">{tr("Publicités")}</div>
                  <div className="text-xs text-emerald-700">{tr("Approuver ou refuser les publicités proposées")}</div>
                </button>
                <button onClick={() => navigate("/admin/professeurs")} className="bg-purple-50 hover:bg-purple-100 border border-purple-200 rounded-xl p-5 text-left transition-colors">
                  <div className="text-2xl mb-2">🎓</div>
                  <div className="font-semibold text-purple-900">{tr("Professeurs")}</div>
                  <div className="text-xs text-purple-700">{tr("Approuver ou refuser les professeurs indépendants")}</div>
                </button>
                <button onClick={() => navigate("/admin/reseaux")} className="bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-xl p-5 text-left transition-colors">
                  <div className="text-2xl mb-2">🕌</div>
                  <div className="font-semibold text-indigo-900">{tr("Réseaux : imams et pros")}</div>
                  <div className="text-xs text-indigo-700">{tr("Valider, refuser ou retirer (3 imams maximum par mosquée)")}</div>
                </button>
                <button onClick={() => navigate("/admin/zakat")} className="bg-green-50 hover:bg-green-100 border border-green-200 rounded-xl p-5 text-left transition-colors">
                  <div className="text-2xl mb-2">🤲</div>
                  <div className="font-semibold text-green-900">{tr("Zakat")}</div>
                  <div className="text-xs text-green-700">{tr("Voir, ajouter ou retirer les personnes à aider")}</div>
                </button>
                <button onClick={() => navigate("/admin/verification")} className="bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl p-5 text-left transition-colors">
                  <div className="text-2xl mb-2">✅</div>
                  <div className="font-semibold text-emerald-900">{tr("Comptes vérifiés")}</div>
                  <div className="text-xs text-emerald-700">{tr("Accorder le badge aux comptes complets et dignes de confiance")}</div>
                </button>
                <button onClick={() => navigate("/gestion-fournisseur/RIZ-MOFTAL-ADMIN")} className="bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-xl p-5 text-left transition-colors">
                  <div className="text-2xl mb-2">🌾</div>
                  <div className="font-semibold text-amber-900">{tr("Marché du riz")}</div>
                  <div className="text-xs text-amber-700">{tr("Prix, stock et commandes de riz des familles")}</div>
                </button>
                <button onClick={() => navigate("/admin/diagnostic")} className="bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-xl p-5 text-left transition-colors">
                  <div className="text-2xl mb-2">🗄️</div>
                  <div className="font-semibold text-teal-900">{tr("Vérifier la base de données")}</div>
                  <div className="text-xs text-teal-700">{tr("Preuve en chiffres réels que les données sont bien enregistrées")}</div>
                </button>
                <button onClick={() => navigate("/admin/governments")} className="bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-xl p-5 text-left transition-colors">
                  <div className="text-2xl mb-2">🏛️</div>
                  <div className="font-semibold text-indigo-900">{tr("Gouvernements")}</div>
                  <div className="text-xs text-indigo-700">{tr("Créer et gérer les gouvernements et leurs membres")}</div>
                </button>
                <button onClick={() => navigate("/famille")} className="bg-green-50 hover:bg-green-100 border border-green-200 rounded-xl p-5 text-left transition-colors">
                  <div className="mb-2"><LogoArbreFamille size={36} /></div>
                  <div className="font-semibold text-green-900">{tr("Arbre généalogique")}</div>
                  <div className="text-xs text-green-700">{tr("Voir et gérer les arbres familiaux")}</div>
                </button>
                <button onClick={() => navigate("/sante")} className="bg-red-50 hover:bg-red-100 border border-red-200 rounded-xl p-5 text-left transition-colors">
                  <div className="text-2xl mb-2">🏥</div>
                  <div className="font-semibold text-red-900">{tr("Santé")}</div>
                  <div className="text-xs text-red-700">{tr("Cliniques, hôpitaux, rendez-vous")}</div>
                </button>
                <button onClick={() => navigate("/securite")} className="bg-yellow-50 hover:bg-yellow-100 border border-yellow-200 rounded-xl p-5 text-left transition-colors">
                  <div className="text-2xl mb-2">🛡️</div>
                  <div className="font-semibold text-yellow-900">{tr("Sécurité")}</div>
                  <div className="text-xs text-yellow-700">{tr("Agences de sécurité, agents")}</div>
                </button>
                <button onClick={() => { setAdminSection("pros"); loadAllPros("pending"); }} className="bg-orange-50 hover:bg-orange-100 border border-orange-200 rounded-xl p-5 text-left transition-colors">
                  <div className="text-2xl mb-2">📋</div>
                  <div className="font-semibold text-orange-900">{tr("Comptes pro")}</div>
                  <div className="text-xs text-orange-700">{tr("Approuver et gérer les professionnels")}</div>
                </button>
                </>
                )}
              </div>
            </div>
          )}
          {/* ========== ARBRES FAMILIAUX — ACTIVATION (G7 uniquement) ========== */}
          {adminSection === "arbres-activation" && isSuperAdmin7(userData) && (
            <ArbresActivationSection token={localStorage.getItem('token') || ''} apiBase={API_BASE} />
          )}

          {/* ========== NARRATEURS RECI (G7 uniquement) ========== */}
          {adminSection === "narrateurs-reci" && isSuperAdmin7(userData) && (
            <NarateursReciSection token={localStorage.getItem('token') || ''} apiBase={API_BASE} />
          )}

          {/* ========== MOFTAL PAY (G7 uniquement) ========== */}
          {adminSection === "moftal-pay" && isSuperAdmin7(userData) && (
            <MoftalPayAdminSection token={localStorage.getItem('token') || ''} apiBase={API_BASE} />
          )}

          {creerPro && (
            <AdminCreerComptePro onClose={() => setCreerPro(false)} onCree={() => loadAllPros(proFilter)} />
          )}

          {droitsAModifier && (
            <AdminDroitsEchange
              pro={droitsAModifier}
              droits={droitsEchange[droitsAModifier.ownerNumeroH] || []}
              onClose={() => setDroitsAModifier(null)}
              onSaved={(droits) => setDroitsEchange((d) => ({ ...d, [droitsAModifier.ownerNumeroH]: droits }))}
            />
          )}

          {identiteAModifier && (
            <AdminModifierIdentitePro
              pro={identiteAModifier}
              onClose={() => setIdentiteAModifier(null)}
              onSaved={({ id, name, photo }) => {
                const maj = (l: ProfessionalAccount[]) => l.map(p => (p.id === id ? { ...p, name, photo } : p));
                setAllPros(maj);
                setPendingPros(maj);
              }}
            />
          )}

        </div>
      </div>
    </div>
  );
}

// ─── Sous-section Moftal Pay : deux onglets (Comptes Famille / Moftal Pay Pro) ───
function MoftalPayAdminSection({ token, apiBase }: { token: string; apiBase: string }) {
  const { tr } = useTraduction()
  const [sousOnglet, setSousOnglet] = useState<'famille' | 'pro'>('famille');
  return (
    <div className="space-y-5">
      {/* Titre */}
      <div>
        <h2 className="text-2xl font-black text-gray-900">{tr("💰 Moftal Pay")}</h2>
        <p className="text-blue-600 text-xs font-bold">{tr("Système de paiement interne Moftal — Vue administration")}</p>
      </div>

      {/* Sous-onglets */}
      <div className="flex rounded-2xl overflow-hidden border border-gray-200 bg-white shadow-sm">
        {([
          { key: 'famille' as const, label: "Comptes famille", icon: '🏠' },
          { key: 'pro'     as const, label: 'Moftal Pay Pro',  icon: '💼' },
        ]).map(t => (
          <button
            key={t.key}
            onClick={() => setSousOnglet(t.key)}
            className={`flex-1 py-3 font-bold text-sm flex items-center justify-center gap-2 transition-all ${
              sousOnglet === t.key
                ? 'text-white'
                : 'text-gray-500 hover:text-gray-700 bg-white'
            }`}
            style={sousOnglet === t.key ? { background: 'linear-gradient(135deg,#1e3a5f,#2563eb)' } : {}}
          >
            <span>{t.icon}</span> {tr(t.label)}
          </button>
        ))}
      </div>

      {/* Contenu */}
      {sousOnglet === 'famille' && (
        <AdminCompteFamille token={token} apiBase={apiBase} />
      )}
      {sousOnglet === 'pro' && (
        <AdminWalletPro token={token} apiBase={apiBase} />
      )}
    </div>
  );
}

// ─── Section Narrateurs Reci ─────────────────────────────────────────────────
function NarateursReciSection({ token, apiBase }: { token: string; apiBase: string }) {
  const { tr } = useTraduction()
  const [narrateurs, setNarrateurs] = useState<Narrateur[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const h = { Authorization: `Bearer ${token}` };

  useEffect(() => {
    fetch(`${apiBase}/api/admin/narrateurs-reci`, { headers: h })
      .then(r => r.json())
      .then(d => { if (d.success) setNarrateurs(d.narrateurs || []); })
      .finally(() => setLoading(false));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, []);

  const filtrés = narrateurs.filter(n =>
    !search || (n.nom || '').toLowerCase().includes(search.toLowerCase()) ||
    (n.contact || '').includes(search)
  );

  const avecContact    = narrateurs.filter(n => n.contact);
  const sansContact    = narrateurs.filter(n => !n.contact);

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-gray-800">{tr("📜 Narrateurs de récits — Paiements annuels")}</h2>
        <p className="text-sm text-gray-500 mt-1">
          {tr("Personnes ayant publié un récit. Vous pouvez les payer annuellement via leur numéro Orange Money.")}
        </p>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 min-[360px]:grid-cols-3 gap-2 sm:gap-3">
        {[
          { label: 'Total narrateurs', val: narrateurs.length, cls: 'bg-indigo-50 border-indigo-200 text-indigo-700' },
          { label: 'Avec numéro ✅', val: avecContact.length, cls: 'bg-green-50 border-green-200 text-green-700' },
          { label: 'Sans numéro ⏳', val: sansContact.length, cls: 'bg-amber-50 border-amber-200 text-amber-700' },
        ].map(s => (
          <div key={s.label} className={`rounded-xl border p-3 text-center ${s.cls}`}>
            <p className="font-black text-2xl">{s.val}</p>
            <p className="text-xs font-semibold">{tr(s.label)}</p>
          </div>
        ))}
      </div>

      <input value={search} onChange={e => setSearch(e.target.value)}
        placeholder={tr("Chercher un narrateur ou numéro...")}
        className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-sm outline-none focus:border-indigo-400" />

      {loading ? (
        <div className="text-center py-10 text-gray-400">{tr("Chargement...")}</div>
      ) : filtrés.length === 0 ? (
        <div className="text-center py-10 text-gray-400">{tr("Aucun narrateur trouvé")}</div>
      ) : (
        <div className="space-y-2">
          {filtrés.map(n => (
            <div key={n.numeroH} className={`rounded-2xl border p-4 flex items-center gap-4 ${n.contact ? 'border-green-200 bg-green-50' : 'border-amber-100 bg-white'}`}>
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center text-xl flex-shrink-0 ${n.contact ? 'bg-green-100' : 'bg-amber-100'}`}>
                {n.contact ? '✅' : '📜'}
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-bold text-gray-900">{n.nom || '—'}</p>
                <p className="text-xs text-gray-400">{tr(n.nbRecits > 1 ? "{n} récits" : "{n} récit", { n: n.nbRecits })} · {n.pays || 'Pays non renseigné'}</p>
              </div>
              <div className="text-right flex-shrink-0">
                {n.contact ? (
                  <div>
                    <p className="font-mono font-black text-green-800 text-sm">{n.contact}</p>
                    <p className="text-xs text-green-600">Orange Money</p>
                  </div>
                ) : (
                  <span className="text-xs text-amber-600 italic">{tr("Numéro non renseigné")}</span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Section Arbres Familiaux — Activation ───────────────────────────────────
function ArbresActivationSection({ token, apiBase }: { token: string; apiBase: string }) {
  const { tr } = useTraduction()
  const [arbres, setArbres] = useState<ArbreActivation[]>([]);
  const [stats, setStats] = useState<StatsArbres | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filtre, setFiltre] = useState<'tous' | 'actives' | 'inactifs'>('tous');
  const [actionId, setActionId] = useState<string | null>(null);
  const [msg, setMsg] = useState('');

  const h = { Authorization: `Bearer ${token}` };

  async function charger() {
    setLoading(true);
    try {
      const r = await fetch(`${apiBase}/api/admin/arbres-activation`, { headers: h });
      const d = await r.json();
      if (d.success) { setArbres(d.arbres); setStats(d); }
    } finally { setLoading(false); }
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  useEffect(() => { charger(); }, []);

  async function activer(treeId: string, activer: boolean) {
    setActionId(treeId);
    setMsg('');
    const endpoint = activer ? 'activer-arbre' : 'desactiver-arbre';
    try {
      const r = await fetch(`${apiBase}/api/admin/${endpoint}/${treeId}`, { method: 'POST', headers: h });
      const d = await r.json();
      setMsg(trHors(d.message || (activer ? 'Activé ✓' : 'Désactivé')));
      if (d.success) charger();
    } finally { setActionId(null); }
  }

  const fmt = (d: string | number) => new Date(d).toLocaleDateString(localeDate());

  const filtrés = arbres
    .filter(a => filtre === 'tous' || (filtre === 'actives' ? a.arbreActive : (!a.arbreActive && a.memberCount >= 5)))
    .filter(a => !search || (a.familyName || '').toLowerCase().includes(search.toLowerCase()));

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-gray-800">{tr("🩸 Arbres familiaux — Activations")}</h2>
        <p className="text-sm text-gray-500 mt-1">{tr("Familles qui ont payé pour activer leur arbre généalogique")}</p>
      </div>

      {/* Stats */}
      {stats && (
        <div className="grid grid-cols-1 min-[360px]:grid-cols-3 gap-2 sm:gap-3">
          {[
            { label: 'Arbres activés', val: stats.nbActives, color: 'bg-green-50 border-green-200 text-green-700' },
            { label: 'En attente (≥5 membres)', val: stats.nbInactives, color: 'bg-amber-50 border-amber-200 text-amber-700' },
            { label: 'Pas encore prêts (<5)', val: stats.nbEnAttente, color: 'bg-gray-50 border-gray-200 text-gray-500' },
          ].map(s => (
            <div key={s.label} className={`rounded-xl border p-3 text-center ${s.color}`}>
              <p className="font-black text-2xl">{s.val}</p>
              <p className="text-xs font-semibold">{tr(s.label)}</p>
            </div>
          ))}
        </div>
      )}

      {msg && <div className="rounded-xl bg-green-50 border border-green-200 px-4 py-2 text-sm text-green-700 font-semibold">{msg}</div>}

      {/* Filtres */}
      <div className="flex gap-2 flex-wrap">
        {(['tous', 'actives', 'inactifs'] as const).map(f => (
          <button key={f} onClick={() => setFiltre(f)}
            className={`px-3 py-1.5 rounded-lg text-sm font-semibold transition-colors ${filtre === f ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
            {f === 'tous' ? tr("Tous") : f === 'actives' ? tr("✅ Activés") : tr("⏳ En attente (≥5 membres)")}
          </button>
        ))}
        <input value={search} onChange={e => setSearch(e.target.value)}
          placeholder={tr("Chercher une famille...")}
          className="px-3 py-1.5 rounded-lg border border-gray-200 text-sm outline-none focus:border-indigo-400 flex-1 min-w-[160px]" />
      </div>

      {/* Liste */}
      {loading ? (
        <div className="text-center py-10 text-gray-400">{tr("Chargement...")}</div>
      ) : filtrés.length === 0 ? (
        <div className="text-center py-10 text-gray-400">{tr("Aucune famille trouvée")}</div>
      ) : (
        <div className="space-y-3">
          {filtrés.map(a => (
            <div key={a.id} className={`rounded-2xl border p-4 flex flex-wrap items-center gap-3 sm:gap-4 ${a.arbreActive ? 'border-green-200 bg-green-50' : 'border-amber-200 bg-amber-50'}`}>
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center text-xl flex-shrink-0 ${a.arbreActive ? 'bg-green-100' : 'bg-amber-100'}`}>
                {a.arbreActive ? '✅' : '🔒'}
              </div>
              <div className="flex-[1_1_11rem] min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="font-black text-gray-900 min-w-0 break-words">{tr("Famille")}{" "}{a.familyName}</p>
                  {a.familyCode && (
                    <span className="font-mono text-sm font-bold text-indigo-700 bg-indigo-100 px-2 py-0.5 rounded-full">🩸 {a.familyCode}</span>
                  )}
                </div>
                <p className="text-xs text-gray-500 mt-0.5">
                  {tr(a.memberCount > 1 ? "{n} membres" : "{n} membre", { n: a.memberCount })}{" "}{tr("· Créé le")}{" "}{fmt(a.createdAt)}
                  {a.activationRef && <span className="ml-2 text-green-600">{tr("· Réf. :")}{" "}{a.activationRef}</span>}
                </p>
                {a.memberCount < 5 && !a.arbreActive && (
                  <p className="text-xs text-orange-500 mt-0.5">{tr("⚠️ Pas encore éligible (moins de 5 membres)")}</p>
                )}
              </div>
              <div className="flex-shrink-0 ml-auto">
                {a.arbreActive ? (
                  <button onClick={() => activer(a.id, false)} disabled={actionId === a.id}
                    className="px-3 py-1.5 rounded-lg text-xs font-bold bg-red-100 text-red-600 hover:bg-red-200 disabled:opacity-50">
                    {actionId === a.id ? '...' : tr("Désactiver")}
                  </button>
                ) : (
                  <button onClick={() => activer(a.id, true)} disabled={actionId === a.id}
                    className="px-3 py-2 rounded-xl text-sm font-black bg-green-600 text-white hover:bg-green-700 disabled:opacity-50">
                    {actionId === a.id ? '...' : tr("✅ Activer")}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}















