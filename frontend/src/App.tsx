import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Routes, Route, Navigate, useLocation, Link, useNavigate, useParams } from "react-router-dom";
import { Toaster } from "react-hot-toast";
import { useI18n } from "./i18n/useI18n";
import { InfosMoftal } from "./components/InfosMoftal";
import ActiviteLogos from "./components/ActiviteLogos";
import { useGlisserEntrePages } from "./utils/glisserEntrePages";
import { useOngletVisible } from "./utils/ongletVisible";
import { LANG_LABELS } from "./i18n/strings";
import { getSessionUser, isAdmin, isMasterAdmin, getPhotoUrl, getNumeroHForDisplay } from "./utils/auth";
import { Connecte, AdminSeulement } from "./components/GardeAcces";
import { config } from "./config/api";
import { recupererPhotosAnciennes } from "./utils/recuperationPhoto";
import DefaultAvatar from "./assets/default-avatar.svg";
import NotificationBell, { InvitationNotifications } from "./components/NotificationBell";
import GestionPaymentGate from "./components/GestionPaymentGate";
import OfflineStatusBar from "./components/OfflineStatusBar";
import ProfileCompletionPrompt from "./components/ProfileCompletionPrompt";
import BandeauConsultation from "./components/BandeauConsultation";
import { useProBrand } from "./components/proBrand";
import { TenantLogo } from "./components/GestionBrand";
import { FitText } from "./components/FitText";
import { cheminAppEcole, type ModeEcole, type PageMembre } from "./utils/appEcole";
import { cheminVitrineDepuisGestion, lireRetourGestion, ecrireRetourGestion } from "./utils/gestionVitrines";
import { InvitationInstallerMoftal, AvertissementDoubleInstallation } from "./components/InstallAppButton";
import { LangButton } from "./components/LangButton";
import BoutonRendezVous from "./components/BoutonRendezVous";
import { PayerService } from "./components/PayerEtablissement";
import { useLienSite } from "./utils/liensEtablissement";
import { useTraduction } from "./i18n/traduction";
import { useEntetePage } from "./utils/entetePage";
import DemandeAccordSuivi from "./components/DemandeAccordSuivi";

// Page d'accueil — chargée immédiatement (première vue de l'utilisateur)
import { Home } from "./pages/Home";
import Pastille from "./components/Pastille";
import { useNouveautes } from "./utils/nouveautes";

// Toutes les autres pages — lazy (chargées à la demande)
const Login = lazy(() => import("./pages/Login").then(m => ({ default: m.Login })));
const LoginMembre = lazy(() => import("./pages/LoginMembre").then(m => ({ default: m.LoginMembre })));
const ForgotPassword = lazy(() => import("./pages/ForgotPassword").then(m => ({ default: m.ForgotPassword })));
const Account = lazy(() => import("./pages/Account").then(m => ({ default: m.Account })));
const RegistrationChoice = lazy(() => import("./pages/RegistrationChoice").then(m => ({ default: m.RegistrationChoice })));
const FloatingGuideIA = lazy(() => import("./components/FloatingGuideIA").then(m => ({ default: m.FloatingGuideIA })));
const ReceptionAppels = lazy(() => import("./components/ReceptionAppels").then(m => ({ default: m.ReceptionAppels })));
const FloatingMessenger = lazy(() => import("./components/FloatingMessenger").then(m => ({ default: m.FloatingMessenger })));

// Pages secondaires — lazy loaded (chargées à la demande)
const AnnoncesMoftal = lazy(() => import("./pages/AnnoncesMoftal"));
const MesAchats = lazy(() => import("./pages/MesAchats"));
const AdminCommandes = lazy(() => import("./pages/AdminCommandes"));
const OuvrirGestion = lazy(() => import("./pages/OuvrirGestion"));
const LienIntrouvable = lazy(() => import("./pages/OuvrirGestion").then(m => ({ default: m.LienIntrouvable })));
const LivingWizard = lazy(() => import("./pages/living/LivingWizard").then(m => ({ default: m.LivingWizard })));
const DeceasedWizard = lazy(() => import("./pages/deceased/DeceasedWizard").then(m => ({ default: m.DeceasedWizard })));
const Moi = lazy(() => import("./pages/Moi").then(m => ({ default: m.Moi })));
const MonProfil = lazy(() => import("./pages/MonProfil"));
const Famille = lazy(() => import("./pages/famille/Famille"));
const Parents = lazy(() => import("./pages/famille/Parents"));
const Partenaire = lazy(() => import("./pages/famille/Partenaire"));
const Arbre = lazy(() => import("./pages/famille/Arbre"));
const Membres = lazy(() => import("./pages/famille/Membres"));
const Enfants = lazy(() => import("./pages/famille/Enfants"));
const MesAmours = lazy(() => import("./pages/famille/MesAmours"));
const FamilleAdmin = lazy(() => import("./pages/famille/FamilleAdmin"));
const FamilleAdminArbres = lazy(() => import("./pages/famille/FamilleAdminArbres"));
const Inspir = lazy(() => import("./pages/famille/Inspir"));
const Noyau = lazy(() => import("./pages/famille/Noyau"));
const Probleme = lazy(() => import("./pages/Probleme"));
const Journalistes = lazy(() => import("./pages/Journalistes"));
const Transport = lazy(() => import("./pages/Transport"));
const Mosquee = lazy(() => import("./pages/Mosquee"));
const Beaute = lazy(() => import("./pages/Beaute"));
const Juridique = lazy(() => import("./pages/Juridique"));
const Artisans = lazy(() => import("./pages/Artisans"));
const Sante = lazy(() => import("./pages/Sante"));
const Securite = lazy(() => import("./pages/Securite"));
const Services = lazy(() => import("./pages/Services"));
const Solidarite = lazy(() => import("./pages/Solidarite"));
const Identite = lazy(() => import("./pages/Identite"));
const Activite = lazy(() => import("./pages/Activite"));
const Education = lazy(() => import("./pages/Education"));
const Ecoles = lazy(() => import("./pages/Ecoles"));
const AdminDashboard = lazy(() => import("./pages/AdminDashboard"));
const AdminBadges = lazy(() => import("./pages/AdminBadges"));
const AdminAvis = lazy(() => import("./pages/AdminAvis"));
const AdminModeration = lazy(() => import("./pages/AdminModeration"));
const AdminPoints = lazy(() => import("./pages/AdminPoints"));
const AdminRetraits = lazy(() => import("./pages/AdminRetraits"));
const AdminReseaux = lazy(() => import("./pages/AdminReseaux"));
const AdminProfesseurs = lazy(() => import("./pages/AdminProfesseurs"));
const PersonnesAAider = lazy(() => import("./pages/PersonnesAAider"));
const AdminVerification = lazy(() => import("./pages/AdminVerification"));
const AdminAmitieMessages = lazy(() => import("./pages/AdminAmitieMessages"));
const AcheterPoints = lazy(() => import("./pages/AcheterPoints"));
const TerreAdam = lazy(() => import("./pages/TerreAdam"));
const ARetenir = lazy(() => import("./pages/ARetenir"));
const HistoireHumanite = lazy(() => import("./pages/HistoireHumanite"));
const Racines = lazy(() => import("./pages/Racines"));
const EchangePrimaire = lazy(() => import("./pages/EchangePrimaire"));
const EchangeNourriture = lazy(() => import("./pages/EchangeNourriture"));
const EchangeSecondaire = lazy(() => import("./pages/EchangeSecondaire"));
const EchangeTertiaire = lazy(() => import("./pages/EchangeTertiaire"));
const EchangeQuaternaire = lazy(() => import("./pages/EchangeQuaternaire"));
const EchangePublier = lazy(() => import("./pages/EchangePublier"));
const Science = lazy(() => import("./pages/Science"));
const Zaka = lazy(() => import("./pages/Zaka"));
const ProfesseurIA = lazy(() => import("./pages/ProfesseurIA"));
const InscriptionPro = lazy(() => import("./pages/InscriptionPro"));
const ListeProfessionnels = lazy(() => import("./pages/ListeProfessionnels"));
const PanneauEspacePro = lazy(() => import("./components/PanneauEspacePro"));
const MesComptesPro = lazy(() => import("./pages/MesComptesPro"));
const EspacePro = lazy(() => import("./pages/EspacePro"));
const MonEspacePro = lazy(() => import("./pages/MonEspacePro"));
const PrendreRendezVous = lazy(() => import("./pages/PrendreRendezVous"))
const MesRendezVous = lazy(() => import("./pages/MesRendezVous"))
const InstallClientApp = lazy(() => import("./pages/InstallClientApp"))
const MesCours = lazy(() => import("./pages/MesCours"))
const GalerieFamily = lazy(() => import("./pages/GalerieFamily"));
const CompteFamille = lazy(() => import("./pages/CompteFamille"));
const MoftalPayPro = lazy(() => import("./pages/WalletPro"));
const PublierFormation = lazy(() => import("./pages/PublierFormation"));
const Publicite = lazy(() => import("./pages/Publicite"));
const AdminPublicites = lazy(() => import("./pages/AdminPublicites"));
const AdminDiagnostic = lazy(() => import("./pages/AdminDiagnostic"));
const InfoWallou = lazy(() => import("./pages/InfoWallou"));
const ConditionsUtilisation = lazy(() => import("./pages/ConditionsUtilisation"));
const PolitiqueConfidentialite = lazy(() => import("./pages/PolitiqueConfidentialite"));
const PaiementResultat = lazy(() => import("./pages/PaiementResultat"));
const GestionInterne = lazy(() => import("./pages/GestionInterne"));
const GestionClinique = lazy(() => import("./pages/GestionClinique"));
const GestionMairie   = lazy(() => import("./pages/GestionMairie"));
const MaireVitrine    = lazy(() => import("./pages/MaireVitrine"));
const CliniqueVitrine = lazy(() => import("./pages/CliniqueVitrine"));
const CommerceVitrine = lazy(() => import("./pages/CommerceVitrine"));
const EspacePatientClinique = lazy(() => import("./pages/EspacePatientClinique"));
const GestionCommerce = lazy(() => import("./pages/GestionCommerce"));
const GestionVendeur  = lazy(() => import("./pages/GestionVendeur"));
const GestionBeauty   = lazy(() => import("./pages/GestionBeauty"));
const GestionJuridique = lazy(() => import("./pages/GestionJuridique"));
const GestionArtisan  = lazy(() => import("./pages/GestionArtisan"));
const GestionProducer = lazy(() => import("./pages/GestionProducer"));
const GestionMosquee = lazy(() => import("./pages/GestionMosquee"));
const GestionReseau  = lazy(() => import("./pages/GestionReseau"));
const GestionEnseignement = lazy(() => import("./pages/GestionEnseignement"));
const EspaceParentEcole   = lazy(() => import("./pages/EspaceParentEcole"));
const EspaceEnseignantEcole = lazy(() => import("./pages/EspaceEnseignantEcole"));
const NotificationsMembreEcole = lazy(() => import("./pages/NotificationsMembreEcole"));
const ParametresMembreEcole = lazy(() => import("./pages/ParametresMembreEcole"));
const BibliothequeEcole    = lazy(() => import("./pages/BibliothequeEcole"));
const GestionEntreprise   = lazy(() => import("./pages/GestionEntreprise"));
const GestionNgo          = lazy(() => import("./pages/GestionNgo"));
const GestionJournaliste  = lazy(() => import("./pages/GestionJournaliste"));
const GestionScientifique = lazy(() => import("./pages/GestionScientifique"));
const GestionFournisseur  = lazy(() => import("./pages/GestionFournisseur"));
const FournisseurVitrine  = lazy(() => import("./pages/FournisseurVitrine"));
const VendeurVitrine      = lazy(() => import("./pages/VendeurVitrine"));
const BeauteVitrine       = lazy(() => import("./pages/BeauteVitrine"));
const JuridiqueVitrine    = lazy(() => import("./pages/JuridiqueVitrine"));
const ArtisanVitrine      = lazy(() => import("./pages/ArtisanVitrine"));
const ProducteurVitrine   = lazy(() => import("./pages/ProducteurVitrine"));
const GestionSecurite     = lazy(() => import("./pages/GestionSecurite"));
const GestionImmobilier   = lazy(() => import("./pages/GestionImmobilier"));
const GestionRestaurant   = lazy(() => import("./pages/GestionRestaurant"));
const Immobilier          = lazy(() => import("./pages/Immobilier"));
const Restaurants         = lazy(() => import("./pages/Restaurants"));
const GestionTransport    = lazy(() => import("./pages/GestionTransport"));
const EcoleVitrine        = lazy(() => import("./pages/EcoleVitrine"));
const MadrasaVitrine      = lazy(() => import("./pages/MadrasaVitrine"));
const MosqueeVitrine      = lazy(() => import("./pages/MosqueeVitrine"));
const NgoVitrine          = lazy(() => import("./pages/NgoVitrine"));
const EntrepriseVitrine   = lazy(() => import("./pages/EntrepriseVitrine"));
const JournalisteVitrine  = lazy(() => import("./pages/JournalisteVitrine"));
const ScientifiqueVitrine = lazy(() => import("./pages/ScientifiqueVitrine"));
const SecuriteVitrine     = lazy(() => import("./pages/SecuriteVitrine"));
const ImmobilierVitrine   = lazy(() => import("./pages/ImmobilierVitrine"));
const RestaurantVitrine   = lazy(() => import("./pages/RestaurantVitrine"));
const TransportVitrine    = lazy(() => import("./pages/TransportVitrine"));
const ReseauVitrine       = lazy(() => import("./pages/ReseauVitrine"));
const ReseauImam = lazy(() => import("./pages/ReseauImam"));
const Confreres = lazy(() => import("./pages/Confreres"));
const MoftalPay = lazy(() => import("./pages/MoftalPay"));
const Quartier = lazy(() => import("./pages/Quartier"));
const Info = lazy(() => import("./pages/Info"));
const Developpement = lazy(() => import("./pages/Developpement"));
const Guinee = lazy(() => import("./pages/Guinee"));
const BasseGuinee = lazy(() => import("./pages/BasseGuinee"));
const HauteGuinee = lazy(() => import("./pages/HauteGuinee"));
const FoutaDjallon = lazy(() => import("./pages/FoutaDjallon"));
const GuineeForestiere = lazy(() => import("./pages/GuineeForestiere"));
const GuideEntrepreneur = lazy(() => import("./pages/GuideEntrepreneur"));
const Reflechissons = lazy(() => import("./pages/Reflechissons"));
const InscriptionFormation = lazy(() => import("./pages/InscriptionFormation"));
const Pays = lazy(() => import("./pages/Pays"));
const AdminGovernments = lazy(() => import("./pages/AdminGovernments"));
const GestionImam = lazy(() => import("./pages/GestionImam"));
const Commerce = lazy(() => import("./pages/Commerce"));
const Entreprise = lazy(() => import("./pages/Entreprise"));
const Fournisseurs = lazy(() => import("./pages/Fournisseurs"));
const Reseau = lazy(() => import("./pages/Reseau"));
const Vendeurs = lazy(() => import("./pages/Vendeurs"));
const Producteurs = lazy(() => import("./pages/Producteurs"));
const PageIntrouvable = lazy(() => import("./pages/PageIntrouvable"));

const LoadingBar = () => (
  <div className="fixed top-0 left-0 w-full h-1 z-[9999] bg-gray-200">
    <div className="h-full bg-blue-500" style={{ animation: 'loadingBar 1.2s ease-in-out infinite' }} />
  </div>
);

/** Page Zaka : réservée aux profils Islam (ou administrateurs), comme l'onglet Solidarité. */
// Ancien lien sur le site de l'école (…/espace-parent, …/enseignant) : vers son application
function VersAppEcole({ mode, page }: { mode: ModeEcole; page: PageMembre }) {
  const { tenantCode = "" } = useParams<{ tenantCode: string }>();
  return <Navigate to={cheminAppEcole(mode, tenantCode, page)} replace />;
}

// Échange est maintenant un filtre de Services : les anciens liens (/echange, publicités
// « /echange?q=… ») y mènent, avec leur recherche.
/** Secteur de Services : le visiteur sans compte voit la liste des établissements, jamais la page de connexion. */
function SecteurOuListe({ cat, children }: { cat: string; children: ReactNode }) {
  return getSessionUser() ? <>{children}</> : <Navigate to={`/services?cat=${cat}`} replace />;
}
function ZakaMuslimOnly() {
  const user = getSessionUser();
  if (!user) return <Navigate to="/login" replace />;
  if (!isAdmin(user) && user.religion !== "Islam") {
    return <Navigate to="/solidarite" replace />;
  }
  return <Zaka />;
}

/** Notification « Demande de lien de couple » : la page du partenaire, selon la personne connectée. */
function VersPartenaire() {
  return <Navigate to={getSessionUser()?.genre === "FEMME" ? "/famille/mari" : "/famille/femmes"} replace />;
}

function App() {
  const { lang, setLang, t } = useI18n();
  const { tr } = useTraduction();
  // Lien court d'un établissement (/clinique/cliniqueespoir) : la page de son site
  // s'affiche, l'adresse courte reste dans la barre du navigateur
  const adresse = useLocation();
  const lienSite = useLienSite(adresse);
  const location = lienSite.location;
  const { pathname } = location;
  const [guideReady, setGuideReady] = useState(false);
  const [langOpen, setLangOpen] = useState(false);
  // Ouvert par défaut : la page Famille est la page d'accueil.
  const [familyMenuOpen, setFamilyMenuOpen] = useState(true);
  // Pastilles « nouveautés » (publications des autres depuis la dernière visite)
  const nouveautes = useNouveautes();
  const langRef = useRef<HTMLDivElement>(null);
  const mastheadRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!langOpen) return;
    const handle = (e: MouseEvent) => {
      if (langRef.current && !langRef.current.contains(e.target as Node)) setLangOpen(false);
    };
    document.addEventListener("mousedown", handle);
    return () => document.removeEventListener("mousedown", handle);
  }, [langOpen]);

  // Le sous-menu Famille doit toujours être ouvert quand on arrive sur
  // l'Accueil (c'est la page d'accueil), et fermé sur les autres pages.
  useEffect(() => {
    setFamilyMenuOpen(pathname === "/" || pathname === "/compte");
  }, [pathname]);

  // Différer le FloatingGuideIA après le premier rendu pour réduire le TBT initial
  useEffect(() => {
    const timer = setTimeout(() => setGuideReady(true), 1500);
    return () => clearTimeout(timer);
  }, []);

  // Mesurer la hauteur du masthead dès qu'il est visible et à chaque redimensionnement
  useLayoutEffect(() => {
    const el = mastheadRef.current;
    if (!el) return;
    const update = () => {
      const h = el.offsetHeight;
      if (h > 0) document.documentElement.style.setProperty('--masthead-h', h + 'px');
    };
    update();
    const obs = new ResizeObserver(update);
    obs.observe(el);
    return () => obs.disconnect();
  }); // pas de [] : re-mesure à chaque render (masthead peut apparaître/disparaître)

  const navigate = useNavigate();
  const [currentUser, setCurrentUser] = useState(getSessionUser);
  const isLoggedIn = currentUser !== null;
  const [profileLogos, setProfileLogos] = useState<{ id: string; logo: { icon: string; name: string; color: string } }[]>([]);

  const profilLu = useRef({ token: "", quand: 0 });
  // Charger le profil depuis la base de données à chaque connexion
  useEffect(() => {
    const token = localStorage.getItem("token");
    if (!token) return;
    // « navigate » change à chaque page : le même compte n'est relu qu'une fois par minute
    if (profilLu.current.token === token && Date.now() - profilLu.current.quand < 60_000) return;
    profilLu.current = { token, quand: Date.now() };
    fetch(`${config.API_BASE_URL}/auth/me`, {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then(res => {
        // Session plus reconnue par le serveur (jeton expiré, ou ancien identifiant
        // provisoire d'un profil complété sur un autre appareil) : on ne garde pas un
        // profil périmé à l'écran, on redemande la connexion.
        if (res.status === 401) {
          localStorage.removeItem("token");
          localStorage.removeItem("session_user");
          setCurrentUser(null);
          navigate("/login", { replace: true });
          return null;
        }
        return res.ok ? res.json() : null;
      })
      .then(data => {
        if (data?.success && data.user) {
          const local = getSessionUser();
          const merged = { ...local, ...data.user };
          setCurrentUser(merged);
          // Ancienne photo restée sur le disque du serveur : on la met en base (copie du téléphone)
          recupererPhotosAnciennes(data.user);
          // Sauvegarder le nouveau token renouvelé si le backend en fournit un
          if (data.token) {
            localStorage.setItem("token", data.token);
            profilLu.current.token = data.token;
          }
          try {
            const raw = localStorage.getItem("session_user");
            if (raw) {
              const parsed = JSON.parse(raw);
              if (parsed.userData) parsed.userData = { ...parsed.userData, ...data.user };
              else Object.assign(parsed, data.user);
              // Le NuméroH peut avoir changé (profil provisoire complété ailleurs)
              if (data.user.numeroH) parsed.numeroH = data.user.numeroH;
              if (data.token) parsed.token = data.token;
              localStorage.setItem("session_user", JSON.stringify(parsed));
            }
          } catch {}
        }
      })
      .catch(() => { profilLu.current.quand = 0; });
  }, [navigate]);

  // Recharger le profil dès que la session change (ex: après modification dans EditProfileModal)
  useEffect(() => {
    const refresh = () => setCurrentUser(getSessionUser());
    window.addEventListener("session-updated", refresh);
    return () => window.removeEventListener("session-updated", refresh);
  }, []);

  // Recharger aussi à chaque changement de page (gère le logout, la première connexion…)
  useEffect(() => {
    setCurrentUser(getSessionUser());
  }, [pathname]);

  // Logos attribués par les admins (limite de 3) — affichés sur la carte de profil
  useEffect(() => {
    const token = localStorage.getItem("token");
    if (!token || !currentUser?.numeroH) { setProfileLogos([]); return; }
    fetch(`${config.API_BASE_URL}/logos/my-logos`, {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then(res => res.ok ? res.json() : null)
      .then(data => { if (data?.success) setProfileLogos(data.logos || []); })
      .catch(() => {});
  }, [currentUser?.numeroH]);

  useEntetePage(pathname);
  const isGestionMode = pathname.startsWith("/gestion");
  // Espace d'un professionnel ouvert (/gestion-xxx/CODE) : son logo remplace celui de Moftal
  const proBrand = useProBrand();
  const isEspaceTenant = /^\/gestion-[^/]+\/[^/]+/.test(pathname);
  // Parents et enseignants dans l'application de l'école : ni barre ni « Espace Pro »
  const isEspaceMembreEcole = /^\/gestion-(ecole|madrasa)\/[^/]+\/(parent|enseignant|bibliotheque|notifications|parametres)/.test(pathname);
  // Panneau « Espace Pro » (site client, publications, profil, clients, formules)
  const [panneauProOuvert, setPanneauProOuvert] = useState(false);
  useEffect(() => { setPanneauProOuvert(false); }, [pathname]);
  // Notification « Nouveau message du site » (?demandes=1) : l'Espace Pro s'ouvre sur les messages
  const [panneauVue, setPanneauVue] = useState<"messages" | "paiements" | undefined>(undefined);
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const vue = params.get("paiements") === "1" ? "paiements" : params.get("demandes") === "1" ? "messages" : null;
    if (!vue || !/^\/gestion-[^/]+\/[^/]+/.test(pathname)) return;
    params.delete("demandes");
    params.delete("paiements");
    const q = params.toString();
    navigate(pathname + (q ? `?${q}` : ""), { replace: true });
    setPanneauVue(vue);
    setPanneauProOuvert(true);
  }, [pathname, location.search, navigate]);
  // Dans l'espace du pro : icône d'onglet et titre à son nom, pas ceux de Moftal
  useEffect(() => {
    if (!isEspaceTenant || !proBrand) return;
    const icone = proBrand.logoUrl || `data:image/svg+xml;utf8,${encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${proBrand.color || "#1a8f1a"}"/><text x="32" y="43" font-family="Arial,sans-serif" font-size="32" font-weight="700" fill="white" text-anchor="middle">${(proBrand.name?.trim()?.[0] || "").toUpperCase().replace(/[<&>]/g, "")}</text></svg>`
    )}`;
    const liens = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="icon"], link[rel="apple-touch-icon"]'));
    const anciens = liens.map(l => ({ l, href: l.getAttribute("href"), type: l.getAttribute("type") }));
    liens.forEach(l => { l.setAttribute("href", icone); l.removeAttribute("type"); });
    const ancienTitre = document.title;
    if (proBrand.name) document.title = proBrand.name;
    return () => {
      anciens.forEach(({ l, href, type }) => { if (href) l.setAttribute("href", href); if (type) l.setAttribute("type", type); });
      document.title = ancienTitre;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [isEspaceTenant, proBrand?.logoUrl, proBrand?.name, proBrand?.color]);
  const isMoftalPayMode =
    pathname === "/compte-famille" ||
    pathname === "/moftal-pay-pro";
  const isVitrineMode =
    pathname.startsWith("/clinique/") ||
    pathname.startsWith("/commerce/") ||
    pathname.startsWith("/ecole/") ||
    pathname.startsWith("/madrasa/") ||
    pathname.startsWith("/mosquee/") ||
    pathname.startsWith("/imam/") ||
    pathname.startsWith("/ngo/") ||
    pathname.startsWith("/entreprise/") ||
    pathname.startsWith("/journaliste/") ||
    pathname.startsWith("/scientifique/") ||
    pathname.startsWith("/securite/") ||
    pathname.startsWith("/immobilier/") ||
    pathname.startsWith("/restaurant/") ||
    pathname.startsWith("/transport/") ||
    pathname.startsWith("/reseau-vitrine/") ||
    pathname.startsWith("/mairie/") ||
    pathname.startsWith("/fournisseur/") ||
    pathname.startsWith("/vendeur/") ||
    pathname.startsWith("/beaute-vitrine/") ||
    pathname.startsWith("/juridique-vitrine/") ||
    pathname.startsWith("/artisan/") ||
    pathname.startsWith("/producteur/");
  // Site vitrine de l'établissement, ouvert depuis la barre de sa gestion interne
  const vitrineDeLaGestion = isEspaceTenant ? cheminVitrineDepuisGestion(pathname) : null;
  // Site vitrine visité depuis la gestion : bouton « Retour à la gestion » sur le site,
  // sinon l'administrateur ou l'employé (surtout dans l'application installée) restait bloqué.
  const pagePrecedente = useRef(pathname + location.search);
  const [retourGestion, setRetourGestion] = useState(() => lireRetourGestion());
  useEffect(() => {
    const avant = pagePrecedente.current;
    pagePrecedente.current = pathname + location.search;
    if (isVitrineMode) {
      if ((location.state as { sansRetourGestion?: boolean } | null)?.sansRetourGestion) {
        // Client renvoyé sur le site : il n'a pas accès à la gestion
        ecrireRetourGestion(null);
        setRetourGestion(null);
      } else if (/^\/gestion-[^/]+\/[^/]+/.test(avant)) {
        const v = { gestion: avant, vitrine: pathname };
        ecrireRetourGestion(v);
        setRetourGestion(v);
      }
    } else if (!isGestionMode) {
      ecrireRetourGestion(null);
      setRetourGestion(null);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- relancé seulement quand ces valeurs changent (voulu)
  }, [pathname]);
  const isProfilPage = pathname === '/moi/profil';
  // Applis autonomes avec leur propre écran, logo et bouton d'installation —
  // le header/nav de l'app principale ne doit pas se superposer (pas de double
  // bouton "Installer", chacune reste une app à part).
  const isStandaloneAppPage = pathname.startsWith('/professeur-ia') || pathname.startsWith('/info-wallou');
  const isFullscreenPage = isGestionMode || isVitrineMode || isProfilPage || isMoftalPayMode || isStandaloneAppPage;
  const isHome = pathname === "/";
  // Après connexion, "/" redirige aussitôt vers "/compte" (voir Home.tsx) — c'est donc
  // "/compte" qui est la vraie page d'accueil vue par les utilisateurs connectés.
  const isAccueilConnecte = isLoggedIn && (pathname === "/" || pathname === "/compte");
  const showFullHeader = !isLoggedIn || isHome;
  // Glisser le doigt de côté : passer d'un des 6 espaces à l'autre
  useGlisserEntrePages(isLoggedIn);
  useOngletVisible();
  // min-h-dvh (pas min-h-screen) : sur mobile, 100vh ne suit pas la barre
  // d'adresse qui apparaît/disparaît, ce qui laissait un grand vide entre
  // le pied de page et le vrai bas de l'écran. dvh suit la hauteur réelle visible.
  return (
    <div className={!isFullscreenPage ? "bg-gray-900 min-h-dvh" : (isGestionMode || isVitrineMode ? "pro-page" : "")}>
    <GestionPaymentGate />
    <OfflineStatusBar />
    <BandeauConsultation />
    <ProfileCompletionPrompt />
    {isLoggedIn && !isFullscreenPage && <InvitationInstallerMoftal />}
    {isLoggedIn && !isFullscreenPage && <InvitationNotifications />}
    {!isFullscreenPage && <AvertissementDoubleInstallation />}
    {!isFullscreenPage && <DemandeAccordSuivi avecBarre={isLoggedIn} />}
    {/* Accueil connecté : une seule page, sans défiler, sur ordinateur comme sur
        téléphone — hauteur de l'écran ; les cartes Famille se resserrent si la place manque. */}
    <div className={`flex flex-col bg-stone-50 dark:bg-gray-900${!isFullscreenPage ? ' w-full min-h-dvh' : ''}${isHome ? ' h-dvh overflow-hidden' : ''}${isAccueilConnecte && !isFullscreenPage ? ' accueil-ecran' : ''}`} style={{ overflowX: isHome ? undefined : 'clip' }}>
      {/* Header site principal — masqué en mode Espace Gestion ou Vitrine, et sur les
          pages qui n'ont rien à y afficher (Famille/Terre ADAM/Échanges/Services ont
          leur propre en-tête) : sinon la barre restait affichée vide, blanche. */}
      {/* ══ MASTHEAD STICKY — Logo + Carte Profil + Navigation (reste collé en haut) ══ */}
      {!isFullscreenPage && (isAccueilConnecte || showFullHeader) && (
        <div ref={mastheadRef} className={`${isAccueilConnecte ? 'accueil-entete ' : ''}sticky top-0 z-50 bg-white dark:bg-gray-900 safe-area-inset-top${familyMenuOpen ? '' : ' shadow-sm'}${isAccueilConnecte ? ' shrink-0 flex flex-col' : ''}`}>

          {/* Ligne 1 : Logo + Carte profil (compacte) + Cloche */}
          {/* Accueil connecté sur ordinateur : toute la largeur de l'écran */}
          <div className={`${isAccueilConnecte ? "lg:pl-5" : "max-w-7xl"} mx-auto pl-1.5 shrink-0 w-full pr-3 xs:pr-4 sm:pr-6 pt-0 pb-1`}>
            <div className="flex items-center justify-between gap-2">
              {/* Gauche : Logo — même taille et même place qu'avant (mt-1 compense
                  le carreau profil agrandi vers le haut) */}
              <div className="flex items-center gap-2 flex-shrink-0 mt-1">
                {isAccueilConnecte && (
                  <Link to="/" className="flex-shrink-0 hover:opacity-80 transition-opacity" aria-label={tr("Accueil")}>
                    <img src="/logo-moftal.svg" alt="Moftal" width="66" height="66" className="block w-[50px] h-[50px] min-[360px]:w-[66px] min-[360px]:h-[66px]"/>
                  </Link>
                )}
              </div>

              {/* Milieu : Carte profil compacte — entre le logo et la cloche */}
              {isAccueilConnecte && currentUser && (
                <button
                  onClick={() => navigate("/moi/profil")}
                  className="flex-1 min-w-0 h-[96px] overflow-hidden flex items-center gap-2 pl-0 pr-2 py-0 rounded-2xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors text-left"
                >
                  {/* Même carte pour tous les comptes (modèle = ce que voit l'admin) :
                      photo ronde 94px qui remplit toute la hauteur du carreau (96px avec la bordure), nom sur une ligne chacun en entier
                      (écrit plus petit s'il est long, jamais coupé) — un nom long ou des
                      logos attribués ne grandissent jamais la carte. */}
                  {(() => {
                    const photoUrl = getPhotoUrl(
                      currentUser.photo || currentUser.manPhoto || currentUser.familyPhoto
                    );
                    return (
                      <span className="w-[58px] h-[58px] min-[360px]:w-[94px] min-[360px]:h-[94px] rounded-full overflow-hidden flex-shrink-0 block">
                        <img
                          src={photoUrl || DefaultAvatar}
                          alt={tr("Photo de profil")}
                          className="w-full h-full object-cover block"
                          onError={(e) => { (e.target as HTMLImageElement).src = DefaultAvatar; }}
                        />
                      </span>
                    );
                  })()}
                  <div className="min-w-0 flex-1 self-start pt-0.5">
                    <FitText maxSize={14} className="font-bold text-gray-900 dark:text-gray-100 leading-tight">
                      {currentUser.prenom}
                    </FitText>
                    <FitText maxSize={14} className="font-bold text-gray-900 dark:text-gray-100 leading-tight">
                      {currentUser.nomFamille}
                    </FitText>
                    <FitText maxSize={10} className="text-gray-500 dark:text-gray-400 font-mono">
                      {getNumeroHForDisplay(currentUser.numeroH, true, false)}
                    </FitText>
                    {/* Activité : l'espace où chacun entre dans son établissement. Hauteur fixe
                        (no-touch-target : jamais les 44px des boutons tactiles) : quel que soit
                        le nombre d'activités, il ne touche jamais le bord de la carte. */}
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={(e) => { e.stopPropagation(); navigate("/gestion-interne?tab=activite"); }}
                      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); navigate("/gestion-interne?tab=activite"); } }}
                      className="no-touch-target mt-1 flex w-fit h-[22px] max-w-full items-center overflow-hidden px-1.5 rounded-full border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-[10px] leading-[1.4] font-bold text-gray-900 dark:text-gray-100 hover:bg-gray-100 whitespace-nowrap"
                    >
                      <ActiviteLogos />
                      <span className="flex-shrink-0">{t('header.manage_pro') || "Activité"}</span>
                    </span>
                  </div>
                  {/* Logos attribués par l'admin : des renseignements de la personne, sur sa carte */}
                  {profileLogos.length > 0 && (
                    <div className="flex flex-col items-center gap-0.5 flex-shrink-0" title={tr("Logos attribués")}>
                      {profileLogos.slice(0, 3).map(ul => (
                        <span
                          key={ul.id}
                          title={ul.logo.name}
                          className="w-6 h-6 flex items-center justify-center rounded-full text-xs flex-shrink-0"
                          style={{ background: `${ul.logo.color}22`, border: `1.5px solid ${ul.logo.color}` }}
                        >
                          {ul.logo.icon}
                        </span>
                      ))}
                    </div>
                  )}
                  {isMasterAdmin(currentUser) && (
                    <span
                      role="button"
                      onClick={(e) => { e.stopPropagation(); navigate("/admin"); }}
                      className="w-8 h-8 flex items-center justify-center rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm transition-colors flex-shrink-0"
                      aria-label={tr("Administration")}
                    >
                      👑
                    </span>
                  )}
                </button>
              )}

              {/* Droite : Cloche + Langue */}
              <div className="flex items-center gap-2 justify-end min-h-[44px] flex-shrink-0">
                {isAccueilConnecte && <NotificationBell />}
                {/* Choix de la langue : visiteurs seulement. Connecté, il est dans les Paramètres. */}
                {!isLoggedIn && (
                  <div ref={langRef} className="relative mr-3 sm:mr-0">{/* loin du bord : jamais coupé sur un téléphone */}
                    <button
                      type="button"
                      onClick={() => setLangOpen((o) => !o)}
                      className="min-h-[36px] flex items-center px-2.5 sm:px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold border border-blue-300 dark:border-blue-700 bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors whitespace-nowrap"
                      aria-label={t('header.language')}
                      aria-haspopup="listbox"
                      aria-expanded={langOpen}
                    >
                      <span>{t('header.language')}</span>
                    </button>
                    {langOpen && (
                      <div
                        role="listbox"
                        style={{ maxWidth: "none" }}
                        className="absolute right-0 top-11 w-40 bg-white dark:bg-gray-800 rounded-xl shadow-2xl ring-1 ring-gray-200 dark:ring-gray-700 z-50 overflow-hidden py-1"
                      >
                        <div className="px-3 py-2 text-xs font-semibold text-gray-500 dark:text-gray-400 border-b border-gray-100 dark:border-gray-700">
                          {t('header.language')}
                        </div>
                        <div className="max-h-60 overflow-y-auto">
                          {Object.entries(LANG_LABELS).map(([code, label]) => (
                            <button
                              key={code}
                              type="button"
                              role="option"
                              aria-selected={lang === code}
                              onClick={() => { setLang(code as "fr" | "en" | "ar" | "man" | "pul"); setLangOpen(false); }}
                              className={`w-full flex items-center gap-2 px-3 py-2 text-sm text-left transition-colors ${
                                lang === code
                                  ? "bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 font-semibold"
                                  : "text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700/50"
                              }`}
                            >
                              <span className="flex-1 ecriture-locale">{label}</span>
                              {lang === code && <span className="text-blue-600 dark:text-blue-400">✓</span>}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

        </div>
      )}

      {/* ── Barre Espace Gestion (séparée du site principal) ── */}
      {isGestionMode && !isEspaceMembreEcole && (
        <header style={{ background: "#0f172a", position: "sticky", top: 0, zIndex: 50, borderBottom: "2px solid #1e293b", boxShadow: "0 2px 12px rgba(0,0,0,0.3)" }}>
          <div style={{ width: "100%", padding: "6px 12px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            {/* Gauche : logo + Professionnel. Pas de flèche retour dans l'application
                d'un établissement : c'est son application (retour sur Moftal par son bouton) */}
            <div style={{ display: "flex", alignItems: "center", gap: 4, flexShrink: 1, minWidth: 0 }}>
              {!isEspaceTenant && (
                <button
                  onClick={() => navigate(-1)}
                  style={{ background: "none", color: "white", border: "none", padding: "2px 2px", cursor: "pointer", fontSize: 34, fontWeight: 700, lineHeight: 1, flexShrink: 0, opacity: 1 }}
                  onMouseEnter={e => { (e.currentTarget as HTMLElement).style.opacity = "1"; }}
                  onMouseLeave={e => { (e.currentTarget as HTMLElement).style.opacity = "0.9"; }}
                >
                  ‹
                </button>
              )}
              <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, cursor: isEspaceTenant ? "default" : "pointer" }} onClick={() => { if (!isEspaceTenant) navigate("/gestion-interne"); }}>
                {isEspaceTenant ? (
                  // Même logo que partout dans la gestion (TenantLogo)
                  <TenantLogo
                    tenantCode={pathname.split("/")[2]}
                    logoUrl={proBrand?.logoUrl}
                    fallback={(proBrand?.name?.trim()?.[0] || "").toUpperCase()}
                    size={28}
                    radius={8}
                    style={{ background: proBrand?.color || "#1a8f1a", color: "white", fontWeight: 800 }}
                  />
                ) : (
                  <div style={{ background: "white", borderRadius: 8, padding: 2, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                    <img src="/logo-moftal.svg" alt="Moftal" style={{ height: 24, width: 24, objectFit: "contain", display: "block" }} />
                  </div>
                )}
                <span style={{ color: "white", fontWeight: 800, fontSize: 17, letterSpacing: "-0.2px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 }}>{t('header.pro_mode')}</span>
              </div>
            </div>
            {/* Droite : profil + Espace Pro */}
            <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
              {currentUser && (
                <Link
                  to="/moi/profil"
                  style={{ display: "flex", alignItems: "center", gap: 5, background: "rgba(255,255,255,0.08)", border: "1px solid rgba(255,255,255,0.15)", borderRadius: 10, padding: "3px 7px 3px 3px", textDecoration: "none", minWidth: 0 }}
                >
                  {getPhotoUrl(currentUser.photo) ? (
                    <img src={getPhotoUrl(currentUser.photo)!} alt="" style={{ width: 28, height: 28, borderRadius: "50%", objectFit: "cover", border: "2px solid #34d399", flexShrink: 0 }} />
                  ) : (
                    <div style={{ width: 28, height: 28, borderRadius: "50%", background: "#059669", display: "flex", alignItems: "center", justifyContent: "center", color: "white", fontSize: 12, fontWeight: 700, border: "2px solid #34d399", flexShrink: 0 }}>
                      {(currentUser.prenom?.[0] || currentUser.nom?.[0] || '?').toUpperCase()}
                    </div>
                  )}
                  <div style={{ minWidth: 0 }}>
                    <div style={{ color: "rgba(255,255,255,0.95)", fontSize: 11, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 70 }}>
                      {currentUser.prenom || currentUser.nom || "Profil"}
                    </div>
                    <div style={{ color: "#34d399", fontSize: 10, fontFamily: "monospace", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 70 }}>
                      {getNumeroHForDisplay(currentUser.numeroH, true, false)}
                    </div>
                  </div>
                </Link>
              )}
              {vitrineDeLaGestion && (
                <button
                  onClick={() => navigate(vitrineDeLaGestion)}
                  title={tr("Voir le site vitrine")}
                  style={{ background: "rgba(255,255,255,0.12)", color: "white", border: "1px solid rgba(255,255,255,0.3)", borderRadius: 8, padding: "6px 8px", cursor: "pointer", fontSize: 12, fontWeight: 700, whiteSpace: "nowrap", flexShrink: 0 }}
                >
                  {tr("🌐 Site")}
                </button>
              )}
              <button
                onClick={() => isEspaceTenant ? setPanneauProOuvert(true) : navigate("/gestion-interne?tab=pro")}
                style={{ background: "#1a8f1a", color: "white", border: "none", borderRadius: 8, padding: "6px 10px", cursor: "pointer", fontSize: 12, fontWeight: 700, whiteSpace: "nowrap", flexShrink: 0 }}
              >
                {tr("Espace Pro")}
              </button>
            </div>
          </div>
        </header>
      )}
      {isGestionMode && isEspaceTenant && panneauProOuvert && (
        <Suspense fallback={null}>
          <PanneauEspacePro tenantCode={pathname.split("/")[2]} vueInitiale={panneauVue} onClose={() => { setPanneauProOuvert(false); setPanneauVue(undefined); }} />
        </Suspense>
      )}

      {/* Main content - plein écran, chaque page gère son propre container.
          flex-1 colle le pied de page en bas de l'écran quand le contenu est
          court (pas de grand vide à traverser en scrollant pour l'atteindre). */}
      {/* Sites publics : un seul bouton « Langue », en haut à droite */}
      {isVitrineMode && (
        <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", flexWrap: "wrap", gap: 8, padding: "6px 28px 6px 12px", background: "white", borderBottom: "1px solid #f1f5f9" }}>
          <PayerService tenantCode={pathname.split("/")[2] || ""} />
          <BoutonRendezVous tenantCode={pathname.split("/")[2] || ""} />
          <LangButton />
        </div>
      )}
      <main className={`page-moftal w-full flex-1 flex flex-col${isAccueilConnecte && !isFullscreenPage ? " min-h-0" : ""}`} style={{ overflowX: 'clip' }}>
        <Suspense fallback={<LoadingBar />}>
        {lienSite.etat === "chargement" ? <LoadingBar /> : lienSite.etat === "introuvable" ? <LienIntrouvable /> : (
        <Routes location={location}>
          <Route path="/" element={<Home />} />
          <Route path="/inscription" element={<Navigate to="/vivant" replace />} />
          <Route path="/choix" element={<RegistrationChoice />} />
          <Route path="/vivant/*" element={<LivingWizard />} />
          <Route path="/defunt/*" element={<DeceasedWizard />} />
          <Route path="/login" element={<Login />} />
          <Route path="/login-membre" element={<LoginMembre />} />
          <Route path="/mot-de-passe-oublie" element={<ForgotPassword />} />
          <Route path="/compte" element={<Account />} />
          <Route path="/moi" element={<Navigate to="/compte" replace />} />
          <Route path="/moi/profil" element={<MonProfil />} />
          <Route path="/moi/arbre" element={<Navigate to="/famille/moi/arbre" replace />} />
          <Route path="/moi/arbre/membres" element={<Navigate to="/famille/moi/arbre/membres" replace />} />
          <Route path="/probleme" element={<Probleme />} />
          <Route path="/services" element={<Services key="services" />} />
          <Route path="/mairie" element={<Services key="mairie" espace="mairie" />} />
          <Route path="/journalistes" element={<Journalistes />} />
          <Route path="/transport" element={<Transport />} />
          <Route path="/immobilier" element={<Immobilier />} />
          <Route path="/restaurants" element={<Restaurants />} />
          <Route path="/mosquee" element={<Mosquee />} />
          <Route path="/madrasa" element={<Navigate to="/services?cat=education" replace />} />
          <Route path="/beaute" element={<Beaute />} />
          <Route path="/juridique" element={<Juridique />} />
          <Route path="/artisans" element={<Artisans />} />
          <Route path="/sante" element={<SecteurOuListe cat="sante"><Sante /></SecteurOuListe>} />
          <Route path="/securite" element={<SecteurOuListe cat="securite"><Securite /></SecteurOuListe>} />
          <Route path="/mes-amours" element={<Navigate to="/famille/mes-amours" replace />} />
          <Route path="/mes-amis" element={<Navigate to="/famille/mes-amours?tab=requests" replace />} />
          <Route path="/identite" element={<Identite />} />
          <Route path="/activite" element={<Activite />} />
          <Route path="/education" element={<SecteurOuListe cat="education"><Education /></SecteurOuListe>} />
          <Route path="/ecoles" element={<Ecoles />} />
          <Route path="/dokal" element={<Navigate to="/" replace />} />
          <Route path="/foi" element={<Navigate to="/" replace />} />
          <Route path="/solidarite" element={<Solidarite />} />
          <Route path="/dons" element={<Navigate to="/" replace />} />
          {/* Ancienne page de dons (gardée seulement dans le téléphone) : retirée, comme /dons */}
          <Route path="/donations" element={<Navigate to="/" replace />} />
          <Route path="/zaka" element={<ZakaMuslimOnly />} />
          <Route path="/admin" element={<AdminDashboard />} />
          <Route path="/admin/badges" element={<AdminBadges />} />
          <Route path="/admin/avis" element={<AdminSeulement><AdminAvis /></AdminSeulement>} />
          <Route path="/admin/moderation" element={<AdminSeulement><AdminModeration /></AdminSeulement>} />
          <Route path="/admin/amitie-messages" element={<AdminSeulement><AdminAmitieMessages /></AdminSeulement>} />
          <Route path="/admin/logos" element={<Navigate to="/admin/badges?tab=logos" replace />} />
          <Route path="/admin/governments" element={<AdminGovernments />} />
          <Route path="/admin/points" element={<AdminPoints />} />
          <Route path="/admin/commandes" element={<AdminCommandes />} />
          <Route path="/annonces-moftal" element={<AnnoncesMoftal />} />
          <Route path="/mes-achats" element={<MesAchats />} />
          <Route path="/admin/retraits" element={<AdminRetraits />} />
          <Route path="/admin/reseaux" element={<AdminSeulement><AdminReseaux /></AdminSeulement>} />
          <Route path="/admin/professeurs" element={<AdminSeulement><AdminProfesseurs /></AdminSeulement>} />
          <Route path="/admin/zakat" element={<AdminSeulement><PersonnesAAider admin /></AdminSeulement>} />
          <Route path="/personnes-a-aider" element={<Connecte><PersonnesAAider /></Connecte>} />
          <Route path="/admin/verification" element={<AdminVerification />} />
          <Route path="/acheter-points" element={<AcheterPoints />} />
          <Route path="/famille" element={<Famille />} />
          <Route path="/famille/parents" element={<Connecte><Parents /></Connecte>} />
          <Route path="/famille/femmes" element={<Connecte><Partenaire /></Connecte>} />
          <Route path="/couple" element={<Connecte><VersPartenaire /></Connecte>} />
          <Route path="/famille/mari" element={<Connecte><Partenaire /></Connecte>} />
          <Route path="/famille/enfants" element={<Connecte><Enfants /></Connecte>} />
          <Route path="/famille/moi" element={<Connecte><Moi /></Connecte>}>
            <Route index element={<Navigate to="/famille/moi/arbre" replace />} />
            <Route path="arbre" element={<Arbre />} />
            <Route path="arbre/membres" element={<Membres />} />
          </Route>
          <Route path="/famille/arbre" element={<Navigate to="/famille/moi/arbre" replace />} />
          <Route path="/famille/arbre/membres" element={<Navigate to="/famille/moi/arbre/membres" replace />} />
          <Route path="/famille/mes-amours" element={<Connecte><MesAmours /></Connecte>} />
          <Route path="/famille/admin" element={<FamilleAdmin />} />
          <Route path="/famille/admin/arbres" element={<FamilleAdminArbres />} />
          <Route path="/famille/inspir" element={<Inspir />} />
          <Route path="/famille/noyau" element={<Connecte><Noyau /></Connecte>} />
          {/* Foyer fusionné dans le Noyau */}
          <Route path="/famille/foyer" element={<Navigate to="/famille/noyau" replace />} />
          <Route path="/lieux-residence" element={<Navigate to="/terre-adam" replace />} />
          <Route path="/pays" element={<Pays />} />
          <Route path="/terre-adam" element={<TerreAdam />} />
          <Route path="/organisation" element={<Navigate to="/activite" replace />} />
          <Route path="/histoire" element={<Navigate to="/famille/histoire" replace />} />
          <Route path="/histoire-humanite" element={<Navigate to="/famille/histoire" replace />} />
          <Route path="/famille/histoire" element={<HistoireHumanite />} />
          <Route path="/recit" element={<HistoireHumanite />} />
          <Route path="/recit/ma-tribu" element={<Racines />} />
          <Route path="/recit/mon-peuple" element={<Navigate to="/recit/ma-tribu" replace />} />
          <Route path="/a-retenir" element={<ARetenir />} />
          <Route path="/science" element={<SecteurOuListe cat="science"><Science /></SecteurOuListe>} />
            <Route path="/echange" element={<Services key="echanges" espace="echanges" />} />
          <Route path="/echange/primaire" element={<EchangePrimaire />} />
            <Route path="/echange/nourriture" element={<EchangeNourriture />} />
          <Route path="/echange/secondaire" element={<EchangeSecondaire />} />
          <Route path="/echange/tertiaire" element={<EchangeTertiaire />} />
          <Route path="/echange/quaternaire" element={<EchangeQuaternaire />} />
          <Route path="/echange/publier" element={<EchangePublier />} />
          <Route path="/ia-sc" element={<Navigate to="/professeur-ia" replace />} />
          <Route path="/professeur-ia" element={<ProfesseurIA />} />
          <Route path="/inscription-pro" element={<InscriptionPro />} />
          <Route path="/professionnels" element={<ListeProfessionnels />} />
          <Route path="/liste-professionnels" element={<Navigate to="/professionnels" replace />} />
          <Route path="/mes-comptes-pro" element={<Connecte><MesComptesPro /></Connecte>} />
          <Route path="/espace-pro/:id" element={<EspacePro />} />
          <Route path="/confreres/:id" element={<Connecte><Confreres /></Connecte>} />
          <Route path="/mon-espace-pro" element={<MonEspacePro />} />
          <Route path="/rendez-vous/:id" element={<PrendreRendezVous />} />
          <Route path="/mes-rendez-vous" element={<MesRendezVous />} />
          <Route path="/installer-app/:id" element={<InstallClientApp />} />
          <Route path="/mes-cours" element={<MesCours />} />
          <Route path="/galerie-famille" element={<GalerieFamily />} />
          <Route path="/moftal-pay" element={<MoftalPay />} />
          <Route path="/compte-famille" element={<Connecte><CompteFamille /></Connecte>} />
          <Route path="/moftal-pay-pro" element={<MoftalPayPro />} />
          <Route path="/publier-formation" element={<PublierFormation />} />
          <Route path="/publicite" element={<Publicite />} />
          <Route path="/admin/publicites" element={<AdminSeulement><AdminPublicites /></AdminSeulement>} />
          <Route path="/admin/diagnostic" element={<AdminSeulement><AdminDiagnostic /></AdminSeulement>} />
          <Route path="/info-wallou" element={<InfoWallou />} />
          <Route path="/conditions-utilisation" element={<ConditionsUtilisation />} />
          <Route path="/politique-confidentialite" element={<PolitiqueConfidentialite />} />
          <Route path="/paiement/resultat" element={<PaiementResultat />} />
          <Route path="/gestion-interne" element={<GestionInterne />} />
          <Route path="/gestion-clinique/:tenantCode" element={<GestionClinique />} />
          <Route path="/gestion-mairie/:tenantCode"   element={<GestionMairie />} />
          <Route path="/clinique/:tenantCode" element={<CliniqueVitrine />} />
          <Route path="/clinique/:tenantCode/espace-patient" element={<EspacePatientClinique />} />
          <Route path="/gestion-ecole/:tenantCode" element={<GestionEnseignement mode="school" />} />
          <Route path="/gestion-commerce/:tenantCode" element={<GestionCommerce />} />
          <Route path="/commerce/:tenantCode" element={<CommerceVitrine />} />
          <Route path="/ecole/:tenantCode"         element={<EcoleVitrine />} />
          {/* Parents, enseignants et bibliothèque : dans l'application de l'école,
              pas sur son site (anciens liens redirigés) */}
          <Route path="/gestion-ecole/:tenantCode/parent"         element={<EspaceParentEcole mode="school" />} />
          <Route path="/gestion-ecole/:tenantCode/enseignant"     element={<EspaceEnseignantEcole />} />
          <Route path="/gestion-ecole/:tenantCode/bibliotheque"   element={<BibliothequeEcole />} />
          <Route path="/gestion-madrasa/:tenantCode/parent"       element={<EspaceParentEcole mode="madrasa" />} />
          <Route path="/gestion-madrasa/:tenantCode/enseignant"   element={<EspaceEnseignantEcole mode="madrasa" />} />
          <Route path="/gestion-madrasa/:tenantCode/bibliotheque" element={<BibliothequeEcole mode="madrasa" />} />
          <Route path="/gestion-ecole/:tenantCode/notifications"   element={<NotificationsMembreEcole mode="school" />} />
          <Route path="/gestion-madrasa/:tenantCode/notifications" element={<NotificationsMembreEcole mode="madrasa" />} />
          <Route path="/gestion-ecole/:tenantCode/parametres"      element={<ParametresMembreEcole mode="school" />} />
          <Route path="/gestion-madrasa/:tenantCode/parametres"    element={<ParametresMembreEcole mode="madrasa" />} />
          <Route path="/ecole/:tenantCode/espace-parent"   element={<VersAppEcole mode="school" page="parent" />} />
          <Route path="/ecole/:tenantCode/enseignant"      element={<VersAppEcole mode="school" page="enseignant" />} />
          <Route path="/ecole/:tenantCode/bibliotheque"    element={<VersAppEcole mode="school" page="bibliotheque" />} />
          <Route path="/madrasa/:tenantCode/espace-parent" element={<VersAppEcole mode="madrasa" page="parent" />} />
          <Route path="/madrasa/:tenantCode/enseignant"    element={<VersAppEcole mode="madrasa" page="enseignant" />} />
          <Route path="/madrasa/:tenantCode/bibliotheque"  element={<VersAppEcole mode="madrasa" page="bibliotheque" />} />
          <Route path="/madrasa/:tenantCode"       element={<MadrasaVitrine />} />
          <Route path="/mosquee/:tenantCode"       element={<MosqueeVitrine />} />
          <Route path="/imam/:tenantCode"          element={<MosqueeVitrine />} />
          <Route path="/ngo/:tenantCode"           element={<NgoVitrine />} />
          <Route path="/entreprise/:tenantCode"    element={<EntrepriseVitrine />} />
          <Route path="/journaliste/:tenantCode"   element={<JournalisteVitrine />} />
          <Route path="/scientifique/:tenantCode"  element={<ScientifiqueVitrine />} />
          <Route path="/securite/:tenantCode"      element={<SecuriteVitrine />} />
          <Route path="/immobilier/:tenantCode"    element={<ImmobilierVitrine />} />
          <Route path="/restaurant/:tenantCode"    element={<RestaurantVitrine />} />
          <Route path="/transport/:tenantCode"     element={<TransportVitrine />} />
          <Route path="/mairie/:tenantCode"           element={<MaireVitrine />} />
          <Route path="/reseau-vitrine/:tenantCode" element={<ReseauVitrine />} />
          <Route path="/gestion-mosquee/:tenantCode" element={<GestionMosquee />} />
          <Route path="/gestion-madrasa/:tenantCode" element={<GestionEnseignement mode="madrasa" />} />
          <Route path="/gestion-imam/:tenantCode"    element={<GestionImam />} />
          <Route path="/gestion-reseau/:tenantCode"   element={<GestionReseau />} />
          <Route path="/gestion-ngo/:tenantCode"          element={<GestionNgo />} />
          <Route path="/gestion-entreprise/:tenantCode"    element={<GestionEntreprise />} />
          <Route path="/gestion-journaliste/:tenantCode"  element={<GestionJournaliste />} />
          <Route path="/gestion-scientifique/:tenantCode" element={<GestionScientifique />} />
          <Route path="/gestion-fournisseur/:tenantCode"  element={<GestionFournisseur />} />
          <Route path="/fournisseur/:tenantCode"         element={<FournisseurVitrine />} />
          <Route path="/vendeur/:tenantCode"            element={<VendeurVitrine />} />
          <Route path="/beaute-vitrine/:tenantCode"     element={<BeauteVitrine />} />
          <Route path="/juridique-vitrine/:tenantCode"  element={<JuridiqueVitrine />} />
          <Route path="/artisan/:tenantCode"            element={<ArtisanVitrine />} />
          <Route path="/producteur/:tenantCode"         element={<ProducteurVitrine />} />
          <Route path="/gestion-securite/:tenantCode"     element={<GestionSecurite />} />
          <Route path="/gestion-immobilier/:tenantCode"  element={<GestionImmobilier />} />
          <Route path="/gestion-restaurant/:tenantCode"  element={<GestionRestaurant />} />
          <Route path="/gestion-transport/:tenantCode"   element={<GestionTransport />} />
          <Route path="/gestion-vendeur/:tenantCode"   element={<GestionVendeur />} />
          <Route path="/gestion-beauty/:tenantCode"    element={<GestionBeauty />} />
          <Route path="/gestion-juridique/:tenantCode" element={<GestionJuridique />} />
          <Route path="/gestion-artisan/:tenantCode"   element={<GestionArtisan />} />
          <Route path="/gestion-producer/:tenantCode"  element={<GestionProducer />} />
          <Route path="/commerce" element={<Commerce />} />
          <Route path="/entreprise" element={<Entreprise />} />
          <Route path="/fournisseurs" element={<Fournisseurs />} />
          <Route path="/reseau" element={<Reseau />} />
          <Route path="/vendeurs" element={<Vendeurs />} />
          <Route path="/producteurs" element={<Producteurs />} />
          <Route path="/reseau-imam" element={<ReseauImam />} />
          <Route path="/reseau/imam" element={<Navigate to="/reseau-imam" replace />} />
          <Route path="/reseau/:type" element={<Navigate to="/mes-comptes-pro" replace />} />
          <Route path="/quartier" element={<Quartier />} />
          <Route path="/info" element={<Info />} />
          <Route path="/developpement" element={<Developpement />} />
          <Route path="/solidarite/racines" element={<Navigate to="/recit/ma-tribu" replace />} />
          {/* Histoire & civilisations */}
          <Route path="/prehistoire"       element={<Navigate to="/recit#prehistoire" replace />} />
          <Route path="/antiquite"         element={<Navigate to="/recit" replace />} />
          {/* Géographie Guinée */}
          <Route path="/guinee"            element={<Guinee />} />
          <Route path="/basse-guinee"      element={<BasseGuinee />} />
          <Route path="/haute-guinee"      element={<HauteGuinee />} />
          <Route path="/fouta-djallon"     element={<FoutaDjallon />} />
          <Route path="/guinee-forestiere" element={<GuineeForestiere />} />
          {/* Communauté */}
          <Route path="/reflechissons"     element={<Reflechissons />} />
          {/* Services professionnels */}
          <Route path="/trouver-professeur"  element={<Navigate to="/services?cat=education&onglet=professeurs" replace />} />
          <Route path="/guide-entrepreneur"  element={<GuideEntrepreneur />} />
          <Route path="/tableau-de-bord"     element={<Navigate to="/compte" replace />} />
          {/* Activités (sous-pages) */}
          <Route path="/activite/primaire" element={<Navigate to="/activite" replace />} />
          <Route path="/activite/secondaire" element={<Navigate to="/activite" replace />} />
          <Route path="/activite/tertiaire" element={<Navigate to="/activite" replace />} />
          {/* Inscription formation */}
          <Route path="/inscription-formation" element={<InscriptionFormation />} />
          {/* Lieux de résidence */}
          {/* Alias legacy conservés pour rétrocompatibilité */}
          <Route path="/gestion-imam-pro/:tenantCode"   element={<GestionImam />} />
          <Route path="/gestion-madrasa-v2/:tenantCode" element={<GestionEnseignement mode="madrasa" />} />
          <Route path="/gestion-ecole-v1/:tenantCode"   element={<GestionEnseignement mode="school" />} />
          <Route path="/gestion/:secteur/:nom/:jeton" element={<OuvrirGestion />} />
          <Route path="*" element={<PageIntrouvable />} />
        </Routes>
        )}
        </Suspense>
      </main>

      {/* Bouton messagerie flottant — global, sur tout le site, dès qu'on est
          connecté (toutes les conversations : famille, couple, parents,
          enfants, amis... y sont centralisées, une seule fois ici). */}
      {isLoggedIn && !isGestionMode && !isStandaloneAppPage && (
        <Suspense fallback={null}>
          <FloatingMessenger />
          {currentUser?.numeroH && (
            <ReceptionAppels numeroH={currentUser.numeroH} prenom={currentUser.prenom} nomFamille={currentUser.nomFamille} />
          )}
        </Suspense>
      )}

      {/* Retour à la gestion interne depuis son site vitrine */}
      {isVitrineMode && retourGestion?.vitrine === pathname && (
        <button
          onClick={() => navigate(retourGestion.gestion)}
          style={{ position: "fixed", left: "max(16px, env(safe-area-inset-left, 0px))", bottom: "max(16px, env(safe-area-inset-bottom, 0px))", zIndex: 60, background: "#0f172a", color: "white", border: "2px solid rgba(255,255,255,0.85)", borderRadius: 999, padding: "10px 16px", cursor: "pointer", fontSize: 14, fontWeight: 700, boxShadow: "0 4px 16px rgba(0,0,0,0.35)", whiteSpace: "nowrap" }}
        >
          ‹ {tr("Retour à la gestion")}
        </button>
      )}

      {/* Footer minimal Espace Gestion — pas dans l'espace d'un établissement
          (c'est son application : jamais « Moftal » dedans) */}
      {isGestionMode && !isEspaceTenant && (
        <div style={{ textAlign: "center", padding: "12px 16px", fontSize: 11, color: "#94a3b8", borderTop: "1px solid #f1f5f9", background: "white" }}>
          {t('footer.pro_space')}
        </div>
      )}

      {/* Footer site principal — masqué en mode Espace Gestion et sur les applis autonomes.
          Compact, chaque information sur sa propre ligne. Le bouton "Guide IA"
          vit ici, dans le footer — il ne flotte plus sur le reste du site. */}
      {/* Accueil connecté : les 6 boutons en barre tout en bas (le pied de page est dans
          « Aide », sur la page du profil ; le Guide IA est au-dessus de l'annonce). */}
      {isAccueilConnecte && !isFullscreenPage && (
        <nav aria-label={tr("Menu principal")} className="accueil-menu shrink-0 bg-white dark:bg-gray-900" style={{ paddingBottom: 'max(0.25rem, env(safe-area-inset-bottom, 0px))' }}>
          <div className="grid grid-cols-6 gap-0.5 px-1 pt-1 pb-1">
            {([
              { id: "heritage",   label: t('famille.menu.heritage'),                path: "/famille",    pastille: nouveautes.galerie },
              { id: "terre-adam", label: t('nav.terre_adam') || "Terre ADAM",       path: "/terre-adam", pastille: nouveautes.terreAdam },
              { id: "amitie",     label: t('famille.menu.amitie'),                  path: "/famille",    pastille: nouveautes.amitie },
              { id: "echanges",   label: t('nav.echanges') || "Échanges",           path: "/echange",    pastille: 0 },
              { id: "services",   label: t('nav.services') || "Services",           path: "/services",   pastille: 0 },
              { id: "solidarite", label: t('famille.menu.solidarite'),              path: "/famille",    pastille: 0 },
            ] as { id: string; label: string; path: string; pastille: number }[]).map((item) => {
              const actif = item.id === "heritage";
              return (
                <button
                  key={item.id}
                  onClick={() => item.path === "/famille"
                    ? navigate("/famille", { state: { tab: item.id } })
                    : navigate(item.path)}
                  aria-current={actif ? "page" : undefined}
                  // Le bouton actif : le même cadre vert (vert du logo) que la carte de l'arbre, sans fond
                  className={`relative min-w-0 flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-2xl transition-colors active:scale-95 ${
                    actif ? "ring-[1.5px] ring-inset ring-[#22a722]" : "hover:bg-gray-50 dark:hover:bg-gray-800"
                  }`}
                >
                  <Pastille className="absolute top-0 right-1" n={item.pastille} />
                  {item.id === "terre-adam"
                    ? <img src="/icones/terre-adam.webp" alt="" width={40} height={40} className="h-[34px] w-[34px] min-[350px]:h-10 min-[350px]:w-10 lg:h-11 lg:w-11 object-contain" />
                    : item.id === "heritage"
                      ? <img src="/icones/famille-arbre.svg" alt="" width={46} height={46} className="h-10 w-10 min-[350px]:h-[46px] min-[350px]:w-[46px] lg:h-[50px] lg:w-[50px] -my-[3px] object-contain" />
                      : item.id === "amitie"
                        ? <span aria-hidden="true" className="h-[34px] w-[34px] min-[350px]:h-10 min-[350px]:w-10 lg:h-11 lg:w-11 flex items-center justify-center text-[28px] min-[350px]:text-[33px] lg:text-[36px] leading-none">💞</span>
                        : <img src={`/icones/${item.id}.svg`} alt="" width={40} height={40} className="h-[34px] w-[34px] min-[350px]:h-10 min-[350px]:w-10 lg:h-11 lg:w-11 object-contain" />
                  }
                  <span className={`max-w-full whitespace-nowrap text-center leading-tight text-gray-900 dark:text-gray-100 ${
                    item.id === "terre-adam" ? "text-[8px] tracking-tight min-[350px]:tracking-[-0.06em] min-[350px]:text-[10px] min-[380px]:text-[10.5px] min-[400px]:text-[11px] lg:text-[13px] lg:tracking-normal" : "text-[9.5px] min-[350px]:text-[10px] min-[380px]:text-[10.5px] min-[400px]:text-[11px] lg:text-[13px]"
                  } ${actif ? "font-extrabold" : "font-semibold"}`}
                    // Autres langues : un nom plus long rétrécit (ou passe sur deux lignes) pour tenir sous son dessin, sans toucher le voisin
                    style={lang === "fr" ? undefined : item.label.includes(" ") ? { whiteSpace: "normal" }
                      : item.label.length > 8 ? { fontSize: `min(13px, ${Math.max(24.5 / item.label.length, 2.28).toFixed(2)}vw)` } : undefined}>
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* Footer site principal — masqué en mode Espace Gestion, sur les applis autonomes
          et sur l'accueil connecté (barre des 6 boutons). Le bouton "Guide IA" vit ici. */}
      {!isGestionMode && !isStandaloneAppPage && !isAccueilConnecte && <footer className="bg-gray-900 text-white pt-0.5" style={{ paddingBottom: 'max(0.1rem, env(safe-area-inset-bottom, 0px))' }}>
        <InfosMoftal extra={guideReady && (
          <div className="absolute right-0 bottom-0">
            <Suspense fallback={null}>
              <FloatingGuideIA />
            </Suspense>
          </div>
        )} />
      </footer>}

      {/* Toast Notifications */}
      <Toaster
        position="top-right"
        toastOptions={{
          duration: 4000,
          style: {
            background: "var(--toast-bg, #fff)",
            color: "var(--toast-color, #1f2937)",
            borderRadius: "0.75rem",
            padding: "1rem",
            boxShadow: "0 10px 15px -3px rgba(0, 0, 0, 0.1)",
          },
          success: {
            iconTheme: {
              primary: "#22a722",
              secondary: "#fff",
            },
          },
          error: {
            iconTheme: {
              primary: "#ef4444",
              secondary: "#fff",
            },
          },
          className: "dark:bg-gray-800 dark:text-gray-100",
        }}
      />

    </div>
    </div>
  );
}

export default App;
